-- ============================================================================
-- ChoirLog Migration v20.31: 顧問BOXの顧問向け通知 ＆ 複数日欠席の通知まとめ
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-21（再実行・冪等実行可能）
-- 内容:
--   1. advisor_messages の INSERT トリガーを追加し、顧問(target_role='advisor')へ
--      通知レコードを登録（🔔通知パネル・未読バッジ・Web Push通知に自動連動／RLSで顧問以外非公開）
--   2. absences の INSERT 通知トリガーを FOR EACH STATEMENT 化し、
--      複数日まとめて欠席登録した際もプッシュ通知が連発せず1通にまとまるよう改善
-- ============================================================================

-- 1. 顧問BOX（個別相談）新着時の顧問向け通知トリガー
CREATE OR REPLACE FUNCTION public.notify_on_advisor_messages_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_author text;
  v_cat text;
  v_title text;
  v_body text;
BEGIN
  SELECT COALESCE(
    (SELECT NULLIF(btrim(p.nickname), '') FROM public.profiles p WHERE p.id = NEW.author_id),
    NULLIF(btrim(NEW.author_name), ''),
    '部員'
  ) INTO v_author;

  v_cat := COALESCE(NULLIF(btrim(NEW.category), ''), '個別相談');
  v_title := '💬 顧問BOX：' || v_author || 'さんから相談（' || v_cat || '）';
  v_body := left(COALESCE(NEW.body, ''), 80);

  PERFORM public.emit_activity_notification(
    'advisor',
    NULL,
    v_title,
    v_body,
    'advisorBox',
    '',
    COALESCE(NEW.id, '')
  );

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_on_advisor_messages_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_notify_on_advisor_messages_insert ON public.advisor_messages;
CREATE TRIGGER trg_notify_on_advisor_messages_insert
  AFTER INSERT ON public.advisor_messages
  FOR EACH ROW EXECUTE FUNCTION public.notify_on_advisor_messages_insert();

-- 2. 欠席・遅刻連絡の通知トリガー（複数日一括登録時は1通にまとめる）
CREATE OR REPLACE FUNCTION public.notify_on_absences_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  rec record;
  v_cnt integer;
  v_date_lbl text;
  v_title text;
  v_tid text;
BEGIN
  FOR rec IN
    SELECT
      COALESCE(NULLIF(btrim(member_name), ''), '部員') AS member_name,
      COALESCE(NULLIF(btrim(absence_type), ''), '欠席') AS absence_type,
      array_agg(DISTINCT target_date ORDER BY target_date) AS dates,
      COALESCE(MAX(NULLIF(btrim(note), '')), '') AS note
    FROM new_rows
    GROUP BY 1, 2
  LOOP
    v_cnt := COALESCE(array_length(rec.dates, 1), 0);
    IF v_cnt = 0 THEN
      CONTINUE;
    END IF;

    IF v_cnt = 1 THEN
      v_date_lbl := to_char(rec.dates[1], 'FMMM/FMDD');
      v_tid := rec.dates[1]::text;
    ELSIF v_cnt <= 3 THEN
      SELECT string_agg(to_char(d, 'FMMM/FMDD'), '・' ORDER BY d)
      INTO v_date_lbl
      FROM unnest(rec.dates) AS d;
      v_date_lbl := v_date_lbl || '・計' || v_cnt::text || '日';
      v_tid := rec.dates[1]::text || ':' || v_cnt::text;
    ELSE
      SELECT string_agg(to_char(d, 'FMMM/FMDD'), '・' ORDER BY d)
      INTO v_date_lbl
      FROM unnest(rec.dates[1:3]) AS d;
      v_date_lbl := v_date_lbl || ' ほか計' || v_cnt::text || '日';
      v_tid := rec.dates[1]::text || ':' || v_cnt::text;
    END IF;

    v_title := '🗓️ ' || rec.member_name || 'さんが' || rec.absence_type || '連絡（' || v_date_lbl || '）';

    PERFORM public.emit_activity_notification(
      'all',
      NULL,
      v_title,
      rec.note,
      'absence',
      '',
      v_tid
    );
  END LOOP;

  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_on_absences_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_notify_on_absences_insert ON public.absences;
CREATE TRIGGER trg_notify_on_absences_insert
  AFTER INSERT ON public.absences
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION public.notify_on_absences_insert();

-- PostgREST スキーマキャッシュ再読込
NOTIFY pgrst, 'reload schema';
