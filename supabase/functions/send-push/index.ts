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

    // 宛先ユーザー解決
    let userIds: string[] = [];
    if (n.target_user_id) {
      userIds = [n.target_user_id];
    } else {
      let q = admin.from("profiles").select("id").eq("is_approved", true);
      if (n.target_role && n.target_role !== "all") q = q.eq("role", n.target_role);
      const { data: ps } = await q;
      userIds = (ps || []).map((p: { id: string }) => p.id);
    }
    const read: string[] = Array.isArray(n.read_by) ? n.read_by : [];
    userIds = userIds.filter((u) => !read.includes(u));
    if (!userIds.length) return new Response("no targets", { status: 200 });

    const { data: subs } = await admin.from("push_subscriptions").select("*").in("user_id", userIds);
    if (!subs?.length) return new Response("no subs", { status: 200 });

    webpush.setVapidDetails(
      Deno.env.get("VAPID_SUBJECT") || "mailto:admin@example.com",
      Deno.env.get("VAPID_PUBLIC_KEY") || "",
      Deno.env.get("VAPID_PRIVATE_KEY") || "",
    );
    const payload = JSON.stringify({ title: n.title || "ChoirLog", body: n.body || "", page: n.target_page || "" });
    let sent = 0;
    await Promise.all(subs.map(async (s: { endpoint: string; p256dh: string; auth: string }) => {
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
