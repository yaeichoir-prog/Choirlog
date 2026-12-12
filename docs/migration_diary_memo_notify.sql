-- ChoirLog: 日誌メモの全員編集RPC + つぶやき通知トリガー
-- Supabase SQL Editor で実行（再実行可）

-- 1. actual_log のみを更新する RPC（承認済み全メンバー可。status/timetable等は触らない）
CREATE OR REPLACE FUNCTION public.update_actual_log(p_date date, p_actual_log text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.is_approved_member() THEN
    RAISE EXCEPTION 'not allowed';
  END IF;
  INSERT INTO public.daily_plans (date, status, actual_log, updated_by, updated_at)
  VALUES (p_date, 'draft', COALESCE(p_actual_log, ''), (SELECT auth.uid())::text, now())
  ON CONFLICT (date) DO UPDATE
    SET actual_log = EXCLUDED.actual_log,
        updated_at = now();
END;
$function$;
REVOKE ALL ON FUNCTION public.update_actual_log(date, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_actual_log(date, text) TO authenticated;

-- 2. memos INSERT 時の通知（scope='personal' は通知しない）
CREATE OR REPLACE FUNCTION public.notify_on_memo_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_title text;
  v_body text;
BEGIN
  IF NEW.scope = 'personal' THEN
    RETURN NEW;
  END IF;

  v_title := '💬 ' || COALESCE(NULLIF(NEW.author_name, ''), '部員') || 'さんのつぶやき'
             || CASE NEW.scope
                  WHEN 'part' THEN '（' || COALESCE(NEW.target_part, 'パート') || '）'
                  WHEN 'exercise' THEN '（体操）'
                  ELSE ''
                END;
  v_body := left(COALESCE(NULLIF(NEW.summary, ''), NEW.raw_text, ''), 80);

  IF NEW.scope = 'part' THEN
    -- パート所属メンバー（投稿者除く）へ個別通知
    INSERT INTO public.notifications (id, target_role, target_user_id, title, body, target_page, time_label)
    SELECT gen_random_uuid()::text, 'user', p.id, v_title, v_body, 'diary', COALESCE(NEW.time_label, '')
    FROM public.profiles p
    WHERE p.is_approved = TRUE
      AND p.part = NEW.target_part
      AND p.id IS DISTINCT FROM NEW.author_id;
  ELSE
    -- 'all' は全体、'exercise' は体操役職宛
    INSERT INTO public.notifications (id, target_role, title, body, target_page, read_by, time_label)
    VALUES (
      gen_random_uuid()::text,
      CASE WHEN NEW.scope = 'exercise' THEN 'exercise' ELSE 'all' END,
      v_title, v_body, 'diary',
      CASE WHEN NEW.author_id IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(NEW.author_id::text) END,
      COALESCE(NEW.time_label, '')
    );
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_notify_on_memo_insert ON public.memos;
CREATE TRIGGER trg_notify_on_memo_insert
AFTER INSERT ON public.memos
FOR EACH ROW EXECUTE FUNCTION public.notify_on_memo_insert();

-- 3. Realtime 配信対象に notifications を追加（未登録の場合のみ）
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND tablename='notifications') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END $$;
