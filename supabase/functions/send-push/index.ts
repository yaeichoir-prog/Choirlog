// ChoirLog: notifications の行から Web Push を送信（DBトリガー経由・x-cron-secret 認証・冪等ログ対応）
import { createClient } from "npm:@supabase/supabase-js@2";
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

Deno.serve(async (req) => {
  const admin = createClient(Deno.env.get("SUPABASE_URL") || "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "");
  const { data: cs } = await admin.from("app_secrets").select("value").eq("key", "cron_secret").maybeSingle();
  const hdr = req.headers.get("x-cron-secret") || "";
  if (!cs?.value || hdr !== cs.value) return new Response("forbidden", { status: 403 });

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
    const read: string[] = Array.isArray(n.read_by) ? n.read_by : [];
    targets = targets.filter((t) => !read.includes(t.id));
    if (!targets.length) return new Response("no targets", { status: 200 });

    const userIds = targets.map((t) => t.id);
    const roleByUser = new Map(targets.map((t) => [t.id, t.role]));
    const { data: rawSubs } = await admin
      .from("push_subscriptions")
      .select("*")
      .in("user_id", userIds)
      .order("updated_at", { ascending: false });
    if (!rawSubs?.length) return new Response("no subs", { status: 200 });

    // 同一端末(user_id + device_key)または同一endpointの重複を念のため最新1件へ寄せる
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

    // 各ユーザーの未読件数を算出（PWAアプリアイコンバッジ用）
    const { data: recentNotifs } = await admin
      .from("notifications")
      .select("target_user_id, target_role, read_by")
      .order("created_at", { ascending: false })
      .limit(60);
    const unreadCountFor = (uid: string) => {
      const role = roleByUser.get(uid) || "";
      let c = 0;
      for (const item of recentNotifs || []) {
        const visible = item.target_user_id ? item.target_user_id === uid : (item.target_role === "all" || item.target_role === role);
        if (!visible) continue;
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

    // つぶやき投稿通知のみ source_memo_id で重複抑止し、それ以外（タスク更新・コメント・本番・同日複数欠席等）は通知行ID単位で配信
    const memoSourceId = String(n.source_memo_id || "").trim();
    const notifTag = memoSourceId ? `choirlog-memo-${memoSourceId}` : `choirlog-notif-${n.id}`;

    let sent = 0;
    let skipped = 0;
    let failed = 0;

    await Promise.all(subs.map(async (s) => {
      const subId = s.id || null;
      const subKey = subId || s.endpoint;
      // 同一つぶやきID（または通知ID）× 同一購読ID の冪等キーで重複送信を防止
      const idempotencyKey = memoSourceId
        ? `memo:${memoSourceId}:sub:${subKey}`
        : `notif:${n.id}:sub:${subKey}`;

      // 送信前に冪等ログ行を確保（既存なら 23505 で重複送信スキップ）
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
        // push_delivery_logs 未作成環境でも送信自体を止めない（ただしログ出力）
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
    }));

    return new Response(JSON.stringify({ sent, skipped, failed }), { status: 200 });
  } catch (e) {
    return new Response(String((e as Error).message || e), { status: 500 });
  }
});
