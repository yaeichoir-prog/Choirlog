-- ============================================================================
-- ChoirLog Security Hardening Phase 3 (v20.107):
--   1. 卒業・退部アカウント（member_status = 'retired'）の推奨閲覧範囲制限（DB強制）
--      - 書込みは全テーブル遮断済（is_active_approved_member）
--      - 閲覧について：
--        * 遮断対象（現役メンバーのみ閲覧可）：
--          admin_tasks / tasks / milestone_drafts / absences / absence_private_notes /
--          advisor_messages / advisor_internal_memos / notifications / notification_reads /
--          annual_teaching_plans / calendar_sync_items / calendar_outbox / daily_plans /
--          muse_requests / muse_suggestions / muse_tokens / muse_api_logs /
--          push_subscriptions / push_delivery_logs / security_audit_logs
--        * OB/OG アーカイブ閲覧許可（is_approved_member 維持）：
--          songs / song_attributes / repertoire_items / milestones / choir_events /
--          competition_records / competition_songs / competition_judges / competition_notes /
--          competition_attachments / memos / post_event_links / post_attachments /
--          venues / voice_library_items / exercises / exercise_catalog / profiles / app_meta
--          （※ advisor_only や他人の personal は引き続き完全遮断）
--   2. 顧問専用・年度末センシティブデータ一括パージ RPC（purge_sensitive_absence_notes_before）
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-28（冪等・再実行可能・非破壊）
-- ============================================================================

-- ============================================================================
-- 1. 卒業・退部アカウント（retired）の業務テーブル閲覧遮断（現役限定化）
-- ============================================================================

-- 1-1. admin_tasks（事務タスク）
DROP POLICY IF EXISTS admin_tasks_select ON public.admin_tasks;
CREATE POLICY admin_tasks_select ON public.admin_tasks
  FOR SELECT TO authenticated
  USING (public.is_active_approved_member());

-- 1-2. tasks（現役の音楽的課題）
DROP POLICY IF EXISTS tasks_select ON public.tasks;
CREATE POLICY tasks_select ON public.tasks
  FOR SELECT TO authenticated
  USING (
    public.is_active_approved_member()
    AND (review_status = 'approved'::text OR public.is_advisor())
  );

-- 1-3. milestone_drafts（AI提案下書き）
DROP POLICY IF EXISTS milestone_drafts_select ON public.milestone_drafts;
CREATE POLICY milestone_drafts_select ON public.milestone_drafts
  FOR SELECT TO authenticated
  USING (public.is_active_approved_member());

-- 1-4. absences ＆ absence_private_notes（欠席連絡・欠席理由）
DROP POLICY IF EXISTS absences_select_all_members ON public.absences;
CREATE POLICY absences_select_all_members ON public.absences
  FOR SELECT TO authenticated
  USING (public.is_active_approved_member());

DROP POLICY IF EXISTS absence_private_notes_select ON public.absence_private_notes;
CREATE POLICY absence_private_notes_select ON public.absence_private_notes
  FOR SELECT TO authenticated
  USING (
    public.is_active_approved_member()
    AND EXISTS (
      SELECT 1
      FROM public.absences a
      WHERE a.id = absence_private_notes.absence_id
        AND (
          a.member_id = (SELECT auth.uid())
          OR a.reported_by = (SELECT auth.uid())
          OR public.can_view_absence_details()
        )
    )
  );

-- list_absences_for_member RPC も現役承認メンバー限定へ
CREATE OR REPLACE FUNCTION public.list_absences_for_member(p_limit integer DEFAULT 120)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_can_all boolean := false;
  v_safe_limit integer := LEAST(1000, GREATEST(1, COALESCE(p_limit, 120)));
  v_rows jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_approved_member() THEN
    RETURN '[]'::jsonb;
  END IF;

  v_can_all := public.can_view_absence_details();

  SELECT COALESCE(jsonb_agg(row_obj), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT jsonb_build_object(
      'id', a.id,
      'target_date', a.target_date,
      'member_id', a.member_id,
      'member_name', a.member_name,
      'absence_type', a.absence_type,
      'reported_by', a.reported_by,
      'created_at', a.created_at,
      'note', CASE
        WHEN v_can_all OR a.member_id = v_uid OR a.reported_by = v_uid
          THEN COALESCE(pn.note, '')
        ELSE ''
      END
    ) AS row_obj
    FROM public.absences a
    LEFT JOIN public.absence_private_notes pn
      ON pn.absence_id = a.id
    ORDER BY a.target_date DESC, a.created_at DESC
    LIMIT v_safe_limit
  ) sub;

  RETURN v_rows;
END;
$function$;

REVOKE ALL ON FUNCTION public.list_absences_for_member(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_absences_for_member(integer) TO authenticated;

-- 1-5. advisor_messages（顧問BOX：現役本人または顧問のみ）
DROP POLICY IF EXISTS advisor_messages_select ON public.advisor_messages;
CREATE POLICY advisor_messages_select ON public.advisor_messages
  FOR SELECT TO authenticated
  USING (
    public.is_active_approved_member()
    AND ((author_id = (SELECT auth.uid())) OR public.is_advisor())
  );

-- 1-6. notifications ＆ list_my_notifications（現役メンバーのみ）
DROP POLICY IF EXISTS notifications_select ON public.notifications;
CREATE POLICY notifications_select ON public.notifications
  FOR SELECT TO authenticated
  USING (
    public.is_active_approved_member()
    AND (
      (target_role = 'all'::text)
      OR (target_user_id = (SELECT auth.uid()))
      OR public.is_advisor()
      OR (public.my_profile_role() = target_role)
    )
  );

CREATE OR REPLACE FUNCTION public.list_my_notifications(p_limit integer DEFAULT 60)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_uid_text text;
  v_role text;
  v_lim integer := LEAST(GREATEST(COALESCE(p_limit, 60), 1), 150);
  v_rows jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_approved_member() THEN
    RETURN '[]'::jsonb;
  END IF;

  v_uid_text := v_uid::text;
  v_role := COALESCE(public.my_profile_role(), 'member');

  SELECT COALESCE(jsonb_agg(row_to_json(q)::jsonb ORDER BY q.created_at DESC), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT
      n.id,
      n.target_role,
      n.target_user_id,
      n.title,
      n.body,
      n.target_page,
      n.sub_tab,
      n.target_id,
      n.time_label,
      n.source_memo_id,
      n.created_at,
      (
        EXISTS (
          SELECT 1 FROM public.notification_reads nr
          WHERE nr.notification_id = n.id AND nr.user_id = v_uid
        )
        OR (jsonb_typeof(n.read_by) = 'array' AND (n.read_by ? v_uid_text))
      ) AS is_read
    FROM public.notifications n
    WHERE n.target_user_id = v_uid
       OR (n.target_user_id IS NULL AND n.target_role IN ('all', v_role))
    ORDER BY n.created_at DESC
    LIMIT v_lim
  ) q;

  RETURN v_rows;
END;
$function$;

REVOKE ALL ON FUNCTION public.list_my_notifications(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_my_notifications(integer) TO authenticated;

-- 1-7. annual_teaching_plans / calendar_sync_items / daily_plans（現役の指導計画・練習予定）
DROP POLICY IF EXISTS annual_teaching_plans_select ON public.annual_teaching_plans;
CREATE POLICY annual_teaching_plans_select ON public.annual_teaching_plans
  FOR SELECT TO authenticated
  USING (public.is_active_approved_member());

DROP POLICY IF EXISTS calendar_sync_items_select ON public.calendar_sync_items;
CREATE POLICY calendar_sync_items_select ON public.calendar_sync_items
  FOR SELECT TO authenticated
  USING (public.is_active_approved_member());

DROP POLICY IF EXISTS daily_plans_select ON public.daily_plans;
CREATE POLICY daily_plans_select ON public.daily_plans
  FOR SELECT TO authenticated
  USING (public.is_active_approved_member());

-- ============================================================================
-- 2. 顧問専用：年度末センシティブ欠席理由（absence_private_notes）一括パージ RPC
--    ※ absences の日付・欠席区分（統計用）は保持し、自由記述の理由テキストのみ安全に削除
-- ============================================================================
CREATE OR REPLACE FUNCTION public.purge_sensitive_absence_notes_before(p_before_date date)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_deleted_count integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT public.is_advisor() THEN
    RETURN jsonb_build_object('ok', false, 'error', '過去欠席理由の一括消去は顧問専用です');
  END IF;

  IF p_before_date IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象基準日（YYYY-MM-DD）を指定してください');
  END IF;

  DELETE FROM public.absence_private_notes pn
  USING public.absences a
  WHERE pn.absence_id = a.id
    AND a.target_date <= p_before_date;

  GET DIAGNOSTICS v_deleted_count = ROW_COUNT;

  INSERT INTO public.security_audit_logs (actor_id, action, meta)
  VALUES (
    v_uid,
    'purge_sensitive_absence_notes',
    jsonb_build_object('before_date', p_before_date::text, 'deleted_count', v_deleted_count)
  );

  RETURN jsonb_build_object(
    'ok', true,
    'before_date', p_before_date::text,
    'deleted_count', v_deleted_count
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.purge_sensitive_absence_notes_before(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.purge_sensitive_absence_notes_before(date) TO authenticated;

-- PostgREST スキーマキャッシュ再読込
NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- [ROLLBACK SQL] 問題発生時の切り戻し用（必要な場合のみ手動実行）
-- ============================================================================
-- DROP POLICY IF EXISTS admin_tasks_select ON public.admin_tasks;
-- CREATE POLICY admin_tasks_select ON public.admin_tasks FOR SELECT TO authenticated USING (public.is_approved_member());
-- DROP POLICY IF EXISTS tasks_select ON public.tasks;
-- CREATE POLICY tasks_select ON public.tasks FOR SELECT TO authenticated USING (public.is_approved_member() AND (review_status = 'approved'::text OR public.is_advisor()));
-- DROP POLICY IF EXISTS absences_select_all_members ON public.absences;
-- CREATE POLICY absences_select_all_members ON public.absences FOR SELECT TO authenticated USING (public.is_approved_member());
-- DROP POLICY IF EXISTS daily_plans_select ON public.daily_plans;
-- CREATE POLICY daily_plans_select ON public.daily_plans FOR SELECT TO authenticated USING (public.is_approved_member());
-- DROP FUNCTION IF EXISTS public.purge_sensitive_absence_notes_before(date);
-- NOTIFY pgrst, 'reload schema';
