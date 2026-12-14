// ChoirLog: notifications の行から Web Push を送信（DBトリガー経由・x-cron-secret 認証）
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

Deno.serve(async (req) => {
  const admin = createClient(Deno.env.get("SUPABASE_URL") || "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "");
  const { data: cs } = await admin.from("app_secrets").select("value").eq("key", "cron_secret").maybeSingle();
  const hdr = req.headers.get("x-cron-secret") || "";
  if (!cs?.value || hdr !== cs.value) return new Response("forbidden", { status: 403 });

  try {
    const { id } = await req.json();
    const { data: n } = await admin.from("notifications").select("*").eq("id", id).maybeSingle();
    if (!n) return new Response("no notification", { status: 200 });

    // 宛先ユーザー解決（ロールも保持して未読バッジ件数を算出）
    let targets: { id: string; role: string }[] = [];
    if (n.target_user_id) {
      const { data: p } = await admin.from("profiles").select("id, role").eq("id", n.target_user_id).maybeSingle();
      if (p) targets = [{ id: p.id, role: p.role || "" }];
    } else {
      let q = admin.from("profiles").select("id, role").eq("is_approved", true);
      if (n.target_role && n.target_role !== "all") q = q.eq("role", n.target_role);
      const { data: ps } = await q;
      targets = (ps || []).map((p: { id: string; role: string }) => ({ id: p.id, role: p.role || "" }));
    }
    const read: string[] = Array.isArray(n.read_by) ? n.read_by : [];
    targets = targets.filter((t) => !read.includes(t.id));
    if (!targets.length) return new Response("no targets", { status: 200 });

    const userIds = targets.map((t) => t.id);
    const roleByUser = new Map(targets.map((t) => [t.id, t.role]));
    const { data: subs } = await admin.from("push_subscriptions").select("*").in("user_id", userIds);
    if (!subs?.length) return new Response("no subs", { status: 200 });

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
    let sent = 0;
    await Promise.all(subs.map(async (s: { user_id: string; endpoint: string; p256dh: string; auth: string }) => {
      const payload = JSON.stringify({
        title: n.title || "ChoirLog",
        body: n.body || "",
        page: n.target_page || "",
        sub_tab: n.sub_tab || "",
        target_id: n.target_id || "",
        badge: unreadCountFor(s.user_id),
      });
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload);
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await admin.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
      }
    }));
    return new Response(JSON.stringify({ sent }), { status: 200 });
  } catch (e) {
    return new Response(String((e as Error).message || e), { status: 500 });
  }
});
