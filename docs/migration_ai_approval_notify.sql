-- ============================================================================
-- ChoirLog Migration v20.34 (Phase C):
--   AI仕分けの顧問確認（承認制）統一 ＋ 承認待ち発生時の顧問向け🔔/Web Push通知
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-21（再実行・冪等実行可能）
-- 内容:
--   1. public.tasks に review_status ('approved' / 'pending_review')・reviewed_by・reviewed_at を追加
--   2. tasks RLS を更新（pending_review は顧問のみ閲覧・承認可、一般部員・幹部は承認済のみ表示）
--   3. 承認待ち発生時の顧問向け通知トリガー3種を追加（🔔＋Web Push自動連動）
--      - muse_suggestions (status='pending_review')
--      - tasks (review_status='pending_review')
--      - milestone_drafts (status='pending')
-- ============================================================================

-- 1. tasks テーブル拡張（既存データはすべて 'approved' 扱い）
ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS review_status text NOT NULL DEFAULT 'approved'::text,
  ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;

ALTER TABLE public.tasks DROP CONSTRAINT IF EXISTS tasks_review_status_check;
ALTER TABLE public.tasks
  ADD CONSTRAINT tasks_review_status_check
  CHECK (review_status = ANY (ARRAY['approved'::text, 'pending_review'::text]));

CREATE INDEX IF NOT EXISTS idx_tasks_pending_review
  ON public.tasks USING btree (created_at DESC)
  WHERE review_status = 'pending_review'::text;

-- 2. tasks RLS 更新（pending_review は顧問専用）
DROP POLICY IF EXISTS tasks_select ON public.tasks;
DROP POLICY IF EXISTS tasks_write ON public.tasks;

CREATE POLICY tasks_select ON public.tasks
  FOR SELECT TO authenticated
  USING (
    public.is_approved_member()
    AND (review_status = 'approved'::text OR public.is_advisor())
  );

CREATE POLICY tasks_write ON public.tasks
  FOR ALL TO authenticated
  USING (
    public.is_approved_member()
    AND (
      public.is_advisor()
      OR (
        review_status = 'approved'::text
        AND public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'trainer'::text, 'accompanist'::text])
      )
    )
  )
  WITH CHECK (
    public.is_approved_member()
    AND (
      public.is_advisor()
      OR (
        review_status = 'approved'::text
        AND public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'trainer'::text, 'accompanist'::text])
      )
    )
  );

-- 3-1. Muse分類候補（muse_suggestions）登録時の顧問向け通知トリガー（1バッチ1通まとめ）
CREATE OR REPLACE FUNCTION public.notify_on_muse_suggestions_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_cnt integer;
  v_tid text;
BEGIN
  SELECT count(*) INTO v_cnt
  FROM new_rows
  WHERE status = 'pending_review'::text;

  IF COALESCE(v_cnt, 0) <= 0 THEN
    RETURN NULL;
  END IF;

  v_tid := 'muse:' || to_char(now() AT TIME ZONE 'Asia/Tokyo', 'YYYYMMDDHH24MI');
  PERFORM public.emit_activity_notification(
    'advisor',
    NULL,
    '🤖 Muse仕分けの顧問承認待ち（' || v_cnt::text || '件）',
    'Muse連携画面から内容を確認して承認・課題化してください',
    'muse',
    'review',
    v_tid
  );

  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_on_muse_suggestions_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_notify_on_muse_suggestions_insert ON public.muse_suggestions;
CREATE TRIGGER trg_notify_on_muse_suggestions_insert
  AFTER INSERT ON public.muse_suggestions
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION public.notify_on_muse_suggestions_insert();

-- 3-2. AI課題仕分け（tasks.review_status='pending_review'）登録時の顧問向け通知トリガー（1バッチ1通まとめ）
CREATE OR REPLACE FUNCTION public.notify_on_pending_ai_tasks_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_cnt integer;
  v_tid text;
BEGIN
  SELECT count(*) INTO v_cnt
  FROM new_rows
  WHERE review_status = 'pending_review'::text;

  IF COALESCE(v_cnt, 0) <= 0 THEN
    RETURN NULL;
  END IF;

  v_tid := 'aitasks:' || to_char(now() AT TIME ZONE 'Asia/Tokyo', 'YYYYMMDDHH24MI');
  PERFORM public.emit_activity_notification(
    'advisor',
    NULL,
    '🤖 AI課題仕分けの顧問承認待ち（' || v_cnt::text || '件）',
    '課題・マイルストーン整理画面から内容を確認して承認してください',
    'tasks',
    'review',
    v_tid
  );

  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_on_pending_ai_tasks_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_notify_on_pending_ai_tasks_insert ON public.tasks;
CREATE TRIGGER trg_notify_on_pending_ai_tasks_insert
  AFTER INSERT ON public.tasks
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION public.notify_on_pending_ai_tasks_insert();

-- 3-3. 夜間AIマイルストーン提案（milestone_drafts.status='pending'）生成時の顧問向け通知トリガー
CREATE OR REPLACE FUNCTION public.notify_on_milestone_drafts_pending()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_song_title text;
  v_cnt integer;
BEGIN
  IF NEW.status <> 'pending'::text THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE'
     AND OLD.status = 'pending'::text
     AND NEW.generated_at IS NOT DISTINCT FROM OLD.generated_at THEN
    RETURN NEW;
  END IF;

  v_cnt := CASE WHEN jsonb_typeof(NEW.proposals) = 'array' THEN jsonb_array_length(NEW.proposals) ELSE 0 END;
  IF v_cnt <= 0 THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(NULLIF(btrim(s.title), ''), '') INTO v_song_title
  FROM public.songs s
  WHERE s.id = NEW.song_id;

  PERFORM public.emit_activity_notification(
    'advisor',
    NULL,
    '🌙 AIマイルストーン提案（' || COALESCE(NULLIF(v_song_title, ''), '曲') || '・' || v_cnt::text || '案）',
    COALESCE(NULLIF(left(COALESCE(NEW.progress_summary, ''), 80), ''), '内容を確認して採用・見送りを選んでください'),
    'tasks',
    '',
    COALESCE(NEW.song_id, '')
  );

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_on_milestone_drafts_pending() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_notify_on_milestone_drafts_pending ON public.milestone_drafts;
CREATE TRIGGER trg_notify_on_milestone_drafts_pending
  AFTER INSERT OR UPDATE ON public.milestone_drafts
  FOR EACH ROW EXECUTE FUNCTION public.notify_on_milestone_drafts_pending();

-- PostgREST スキーマキャッシュ再読込
NOTIFY pgrst, 'reload schema';
