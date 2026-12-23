-- ============================================================================
-- ChoirLog Migration v20.64 (Phase 3-4: #7):
--   部員による自パート課題完了チェックRPC ＋ AI課題却下のソフト保持＆Undo対応
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 再実行・冪等実行可能（DB先行デプロイ・旧JSクライアント後方互換）
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. public.tasks.review_status に 'rejected'（Undo可能な却下状態）を追加し、
--    通常の SELECT * からは 'rejected' を除外（既存クライアントへの混入・肥大化防止）
-- ----------------------------------------------------------------------------
ALTER TABLE public.tasks DROP CONSTRAINT IF EXISTS tasks_review_status_check;
ALTER TABLE public.tasks
  ADD CONSTRAINT tasks_review_status_check
  CHECK (review_status = ANY (ARRAY['approved'::text, 'pending_review'::text, 'rejected'::text]));

DROP POLICY IF EXISTS tasks_select ON public.tasks;
CREATE POLICY tasks_select ON public.tasks
  FOR SELECT TO authenticated
  USING (
    public.is_approved_member()
    AND (
      review_status = 'approved'::text
      OR (public.is_advisor() AND review_status = 'pending_review'::text)
    )
  );

-- ----------------------------------------------------------------------------
-- 2. 部員による自パート（および参加曲の全体）課題完了チェック RPC
--    - title / milestone_id / review_status 等の改ざんを防ぎ、status ('open'|'done') のみ更新
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.toggle_musical_task_status(
  p_task_id uuid,
  p_done boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_prof public.profiles%ROWTYPE;
  v_task public.tasks%ROWTYPE;
  v_song_active boolean := true;
  v_is_leader_or_staff boolean := false;
  v_target_part text;
  v_song_part_val text := '';
  v_next_status text := CASE WHEN COALESCE(p_done, false) THEN 'done' ELSE 'open' END;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_approved_member() THEN
    RETURN jsonb_build_object('ok', false, 'error', '現役の承認済みアカウントのみ操作できます');
  END IF;

  SELECT * INTO v_prof
  FROM public.profiles
  WHERE id = v_uid;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'プロフィールが見つかりません');
  END IF;

  SELECT * INTO v_task
  FROM public.tasks
  WHERE id = p_task_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象の課題が見つかりません');
  END IF;

  IF COALESCE(v_task.review_status, 'approved') <> 'approved' THEN
    RETURN jsonb_build_object('ok', false, 'error', '承認済みの課題のみ完了状態を変更できます');
  END IF;

  v_is_leader_or_staff := (
    public.is_advisor()
    OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'accompanist'::text, 'trainer'::text])
    OR public.can_manage_admin_tasks()
  );

  IF NOT v_is_leader_or_staff THEN
    IF v_task.song_id IS NOT NULL AND btrim(v_task.song_id) <> '' THEN
      SELECT COALESCE(s.active, true) INTO v_song_active
      FROM public.songs s
      WHERE s.id = v_task.song_id;

      IF COALESCE(v_song_active, true) = false THEN
        RETURN jsonb_build_object('ok', false, 'error', '過去曲の課題はパートリーダー・学指揮・顧問のみ変更できます');
      END IF;

      IF jsonb_typeof(v_prof.song_parts) = 'object' AND (v_prof.song_parts ? v_task.song_id) THEN
        v_song_part_val := btrim(COALESCE(v_prof.song_parts ->> v_task.song_id, ''));
        IF v_song_part_val = '__none__' THEN
          RETURN jsonb_build_object('ok', false, 'error', '不参加に設定されている曲の課題は変更できません');
        END IF;
      END IF;
    END IF;

    v_target_part := COALESCE(NULLIF(btrim(COALESCE(v_task.part, '')), ''), '全体');
    IF NOT public.member_matches_target_part(
      v_prof.part,
      v_prof.song_parts,
      COALESCE(v_task.song_id, ''),
      v_target_part
    ) THEN
      RETURN jsonb_build_object('ok', false, 'error', '自分の担当パート（または全体）の課題のみ完了チェックできます');
    END IF;
  END IF;

  UPDATE public.tasks
  SET status = v_next_status,
      updated_at = now()
  WHERE id = p_task_id
  RETURNING * INTO v_task;

  RETURN jsonb_build_object(
    'ok', true,
    'task', to_jsonb(v_task)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.toggle_musical_task_status(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.toggle_musical_task_status(uuid, boolean) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. 顧問専用：AI課題候補のソフト却下 ＆ 却下Undo RPC（通知再発火なし・原子的復元）
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reject_ai_task_candidate_atomic(
  p_task_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_task public.tasks%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.is_advisor() THEN
    RETURN jsonb_build_object('ok', false, 'error', '顧問アカウントのみ却下できます');
  END IF;

  SELECT * INTO v_task
  FROM public.tasks
  WHERE id = p_task_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象の課題候補が見つかりません');
  END IF;

  IF v_task.review_status <> 'pending_review' THEN
    RETURN jsonb_build_object('ok', false, 'error', '承認待ちの課題候補のみ却下できます');
  END IF;

  UPDATE public.tasks
  SET review_status = 'rejected',
      reviewed_by = v_uid,
      reviewed_at = now(),
      updated_at = now()
  WHERE id = p_task_id
  RETURNING * INTO v_task;

  RETURN jsonb_build_object('ok', true, 'taskId', v_task.id);
END;
$$;

REVOKE ALL ON FUNCTION public.reject_ai_task_candidate_atomic(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reject_ai_task_candidate_atomic(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.undo_reject_ai_task_candidate_atomic(
  p_task_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_task public.tasks%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.is_advisor() THEN
    RETURN jsonb_build_object('ok', false, 'error', '顧問アカウントのみ操作できます');
  END IF;

  SELECT * INTO v_task
  FROM public.tasks
  WHERE id = p_task_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', '取り消し対象の課題候補が見つかりません');
  END IF;

  IF v_task.review_status <> 'rejected' THEN
    RETURN jsonb_build_object('ok', true, 'alreadyRestored', true, 'task', to_jsonb(v_task));
  END IF;

  UPDATE public.tasks
  SET review_status = 'pending_review',
      reviewed_by = NULL,
      reviewed_at = NULL,
      updated_at = now()
  WHERE id = p_task_id
  RETURNING * INTO v_task;

  RETURN jsonb_build_object('ok', true, 'task', to_jsonb(v_task));
END;
$$;

REVOKE ALL ON FUNCTION public.undo_reject_ai_task_candidate_atomic(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.undo_reject_ai_task_candidate_atomic(uuid) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. milestone_drafts 見送りUndo時に顧問への重複Push通知を再送しないようガード調整
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_on_milestone_drafts_pending()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_song_title text;
  v_cnt integer;
BEGIN
  IF NEW.status <> 'pending'::text THEN
    RETURN NEW;
  END IF;
  -- 同一生成バッチ（generated_at 不変）の更新や見送りUndo（dismissed -> pending）では通知を再発火しない
  IF TG_OP = 'UPDATE'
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
$$;

REVOKE ALL ON FUNCTION public.notify_on_milestone_drafts_pending() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
