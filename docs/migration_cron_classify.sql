-- ChoirLog: つぶやきの目標言い換え・課題グループ分けを30分ごとに自動実行（pg_cron + pg_net）
-- Supabase SQL Editor で実行（再実行可）
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

-- 合言葉（定期実行専用）を自動生成して保存（既にあれば変更しない）
INSERT INTO public.app_secrets (key, value)
VALUES ('cron_secret', encode(extensions.gen_random_bytes(16), 'hex'))
ON CONFLICT (key) DO NOTHING;

-- 既存ジョブがあれば削除してから登録
DO $$
BEGIN
  PERFORM cron.unschedule('choirlog-classify-goals');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'choirlog-classify-goals',
  '*/30 * * * *',
  $job$
  SELECT net.http_post(
    url := 'https://hcqthvfcmbhyrhqacqwx.supabase.co/functions/v1/gemini-assist',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (SELECT value FROM public.app_secrets WHERE key = 'cron_secret')
    ),
    body := '{"mode":"classify_goals"}'::jsonb
  );
  $job$
);

-- 確認用（1行出ればOK）
SELECT jobname, schedule, active FROM cron.job WHERE jobname = 'choirlog-classify-goals';
