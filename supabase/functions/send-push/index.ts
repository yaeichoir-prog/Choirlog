// ChoirLog: notifications の行から Web Push を送信（DBトリガー経由・定数時間 x-cron-secret 認証・notification_reads 対応）
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

type SubRow = {
  id?: string | null;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  device_key?: string | null;
  updated_at?: string | null;
  created_at?: string | null;
};

let cachedCronSecret = "";
let cachedCronSecretFetchedAt = 0;
const CRON_SECRET_CACHE_TTL_MS = 5 * 60 * 1000;

async function verifySecretConstantTime(expected: string, provided: string): Promise<boolean> {
  const exp = String(expected || "").trim();
  const prv = String(provided || "").trim();
  if (exp.length < 8 || prv.length === 0) return false;
  const enc = new TextEncoder();
  const [h1, h2] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(exp)),
    crypto.subtle.digest("SHA-256", enc.encode(prv)),
  ]);
  const a = new Uint8Array(h1);
  const b = new Uint8Array(h2);
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ (b[i] ?? 0);
  }
  return diff === 0;
}

async function resolveExpectedCronSecret(admin: SupabaseClient): Promise<string> {
  const envSecret = (Deno.env.get("CRON_SECRET") || "").trim();
  if (envSecret) return envSecret;
  if (cachedCronSecret && Date.now() - cachedCronSecretFetchedAt < CRON_SECRET_CACHE_TTL_MS) {
    return cachedCronSecret;
  }
  const { data: cs } = await admin
    .from("app_secrets")
    .select("value")
    .eq("key", "cron_secret")
    .maybeSingle();
  cachedCronSecret = String(cs?.value || "").trim();
  cachedCronSecretFetchedAt = Date.now();
  return cachedCronSecret;
}

Deno.serve(async (req) => {
  const admin = createClient(
    Deno.env.get("SUPABASE_URL") || "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "",
  );
  const expectedSecret = await resolveExpectedCronSecret(admin);
  const hdr = req.headers.get("x-cron-secret") || "";
  if (!(await verifySecretConstantTime(expectedSecret, hdr))) {
    return new Response("forbidden", { status: 403 });
  }

  try {
    const { id } = await req.json();
    const { data: n } = await admin.from("notifications").select("*").eq("id", id).maybeSingle();
    if (!n) return new Response("no notification", { status: 200 });

    // 宛先ユーザー解決（ロールも保持して未読バッジ件数を算出・退部者は除外）
    let targets: { id: string; role: string }[] = [];
    if (n.target_user_id) {
      const { data: p } = await admin
        .from("profiles")
        .select("id, role, is_approved, member_status")
        .eq("id", n.target_user_id)
        .maybeSingle();
      if (p && p.is_approved && p.member_status !== "retired") {
        targets = [{ id: p.id, role: p.role || "" }];
      }
    } else {
      let q = admin.from("profiles").select("id, role, member_status").eq("is_approved", true);
      if (n.target_role && n.target_role !== "all") q = q.eq("role", n.target_role);
      const { data: ps } = await q;
      targets = (ps || [])
        .filter((p: { member_status?: string | null }) => p.member_status !== "retired")
        .map((p: { id: string; role: string }) => ({ id: p.id, role: p.role || "" }));
    }

    const legacyReadSet = new Set<string>(Array.isArray(n.read_by) ? n.read_by : []);
    if (targets.length > 0) {
      const { data: readRows } = await admin
        .from("notification_reads")
        .select("user_id")
        .eq("notification_id", String(n.id))
        .in("user_id", targets.map((t) => t.id));
      for (const r of readRows || []) {
        if (r?.user_id) legacyReadSet.add(String(r.user_id));
      }
    }
    targets = targets.filter((t) => !legacyReadSet.has(t.id));
    if (!targets.length) return new Response("no targets", { status: 200 });

    const userIds = targets.map((t) => t.id);
    const roleByUser = new Map(targets.map((t) => [t.id, t.role]));
    const { data: rawSubs } = await admin
      .from("push_subscriptions")
      .select("*")
      .in("user_id", userIds)
      .order("updated_at", { ascending: false });
    if (!rawSubs?.length) return new Response("no subs", { status: 200 });

    // 同一端末(user_id + device_key)または同一endpointの重複を最新1件へ寄せる
    const seenEndpoint = new Set<string>();
    const seenDevice = new Set<string>();
    const subs: SubRow[] = [];
    for (const s of rawSubs as SubRow[]) {
      if (!s.endpoint || seenEndpoint.has(s.endpoint)) continue;
      if (s.device_key) {
        const dk = `${s.user_id}:${s.device_key}`;
        if (seenDevice.has(dk)) continue;
        seenDevice.add(dk);
      }
      seenEndpoint.add(s.endpoint);
      subs.push(s);
    }
    if (!subs.length) return new Response("no subs", { status: 200 });

    // 配信対象ユーザーの未読数を宛先条件付きクエリ＋notification_reads で正確に算出
    const subscribedUserIds = [...new Set(subs.map((s) => s.user_id))];
    const distinctRoles = [...new Set(["all", ...subscribedUserIds.map((uid) => roleByUser.get(uid) || "").filter(Boolean)])];
    const cutoffIso = new Date(Date.now() - 30 * 86_400_000).toISOString();

    const [roleNotifsRes, directNotifsRes, readsRes] = await Promise.all([
      admin
        .from("notifications")
        .select("id, target_user_id, target_role, read_by")
        .is("target_user_id", null)
        .in("target_role", distinctRoles)
        .gte("created_at", cutoffIso)
        .order("created_at", { ascending: false })
        .limit(1000),
      admin
        .from("notifications")
        .select("id, target_user_id, target_role, read_by")
        .in("target_user_id", subscribedUserIds)
        .gte("created_at", cutoffIso)
        .order("created_at", { ascending: false })
        .limit(2000),
      admin
        .from("notification_reads")
        .select("notification_id, user_id")
        .in("user_id", subscribedUserIds)
        .gte("read_at", cutoffIso)
        .limit(5000),
    ]);

    const candidateMap = new Map<string, { id: string; target_user_id: string | null; target_role: string; read_by: unknown }>();
    for (const item of [...(roleNotifsRes.data || []), ...(directNotifsRes.data || [])]) {
      if (item?.id) candidateMap.set(String(item.id), item);
    }
    const readPairs = new Set<string>();
    for (const r of readsRes.data || []) {
      if (r?.notification_id && r?.user_id) {
        readPairs.add(`${r.user_id}:${r.notification_id}`);
      }
    }

    const unreadCountFor = (uid: string) => {
      const role = roleByUser.get(uid) || "";
      let c = 0;
      for (const item of candidateMap.values()) {
        const visible = item.target_user_id
          ? item.target_user_id === uid
          : (item.target_role === "all" || item.target_role === role);
        if (!visible) continue;
        if (readPairs.has(`${uid}:${item.id}`)) continue;
        const rb: string[] = Array.isArray(item.read_by) ? item.read_by : [];
        if (!rb.includes(uid)) c++;
      }
      return Math.max(1, c);
    };

    webpush.setVapidDetails(
      Deno.env.get("VAPID_SUBJECT") || "mailto:admin@example.com",
      Deno.env.get("VAPID_PUBLIC_KEY") || "",
      Deno.env.get("VAPID_PRIVATE_KEY") || "",
    );

    const memoSourceId = String(n.source_memo_id || "").trim();
    const notifTag = memoSourceId ? `choirlog-memo-${memoSourceId}` : `choirlog-notif-${n.id}`;

    let sent = 0;
    let skipped = 0;
    let failed = 0;
    const PUSH_CONCURRENCY = 15;

    const sendOne = async (s: SubRow) => {
      const subId = s.id || null;
      const subKey = subId || s.endpoint;
      const idempotencyKey = memoSourceId
        ? `memo:${memoSourceId}:sub:${subKey}`
        : `notif:${n.id}:sub:${subKey}`;

      const { error: lockErr } = await admin.from("push_delivery_logs").insert({
        idempotency_key: idempotencyKey,
        notification_id: String(n.id),
        source_id: memoSourceId || String(n.target_id || "").trim(),
        subscription_id: subId,
        user_id: s.user_id,
        endpoint: s.endpoint,
        status: "pending",
      });
      if (lockErr) {
        if (lockErr.code === "23505") {
          skipped++;
          return;
        }
        console.warn("[send-push] log insert warn:", lockErr.message);
      }

      const payload = JSON.stringify({
        title: n.title || "ChoirLog",
        body: n.body || "",
        page: n.target_page || "",
        sub_tab: n.sub_tab || "",
        target_id: n.target_id || "",
        notification_id: String(n.id),
        source_id: memoSourceId,
        tag: notifTag,
        badge: unreadCountFor(s.user_id),
      });

      try {
        const res = await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          payload,
          { timeout: 10000 },
        );
        sent++;
        await admin
          .from("push_delivery_logs")
          .update({
            status: "sent",
            http_status: Number(res?.statusCode || 201),
            sent_at: new Date().toISOString(),
          })
          .eq("idempotency_key", idempotencyKey);
      } catch (e) {
        failed++;
        const errObj = e as { statusCode?: number; message?: string };
        const code = Number(errObj?.statusCode || 0);
        const isGone = code === 404 || code === 410;
        if (isGone) {
          await admin.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
        }
        await admin
          .from("push_delivery_logs")
          .update({
            status: isGone ? "gone" : "failed",
            http_status: code || null,
            error_message: String(errObj?.message || e).slice(0, 300),
          })
          .eq("idempotency_key", idempotencyKey);
      }
    };

    for (let i = 0; i < subs.length; i += PUSH_CONCURRENCY) {
      await Promise.all(subs.slice(i, i + PUSH_CONCURRENCY).map(sendOne));
    }

    return new Response(JSON.stringify({ sent, skipped, failed }), { status: 200 });
  } catch (e) {
    return new Response(String((e as Error).message || e), { status: 500 });
  }
});
