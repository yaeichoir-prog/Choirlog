-- ChoirLog: Web Push（アプリを閉じていても通知）
-- Supabase SQL Editor で実行（再実行可）
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

-- 1. 購読テーブル（1端末=1行）
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  endpoint   text PRIMARY KEY,
  user_id    uuid NOT NULL,
  p256dh     text NOT NULL,
  auth       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON public.push_subscriptions (user_id);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS push_sub_select_own ON public.push_subscriptions;
DROP POLICY IF EXISTS push_sub_insert_own ON public.push_subscriptions;
DROP POLICY IF EXISTS push_sub_update_own ON public.push_subscriptions;
DROP POLICY IF EXISTS push_sub_delete_own ON public.push_subscriptions;
CREATE POLICY push_sub_select_own ON public.push_subscriptions FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY push_sub_insert_own ON public.push_subscriptions FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY push_sub_update_own ON public.push_subscriptions FOR UPDATE TO authenticated USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY push_sub_delete_own ON public.push_subscriptions FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_subscriptions TO authenticated;

-- 2. notifications に行が入ったら send-push Edge Function を呼ぶ（失敗してもINSERTは止めない）
CREATE OR REPLACE FUNCTION public.push_on_notification_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  BEGIN
    PERFORM net.http_post(
      url := 'https://hcqthvfcmbhyrhqacqwx.supabase.co/functions/v1/send-push',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', (SELECT value FROM public.app_secrets WHERE key = 'cron_secret')
      ),
      body := jsonb_build_object('id', NEW.id)
    );
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_push_on_notification_insert ON public.notifications;
CREATE TRIGGER trg_push_on_notification_insert
AFTER INSERT ON public.notifications
FOR EACH ROW EXECUTE FUNCTION public.push_on_notification_insert();

-- 確認用（2行出ればOK）
SELECT tablename FROM pg_tables WHERE tablename = 'push_subscriptions'
UNION ALL
SELECT tgname FROM pg_trigger WHERE tgname = 'trg_push_on_notification_insert';
