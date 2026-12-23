-- ============================================================================
-- ChoirLog Migration v20.41 (Phase 1):
--   セキュリティ・秘匿メモ保護・RLS重複解消・役職権限整合・サブタスク検証ガード
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-21（再実行・冪等実行可能）
-- 内容:
--   1. 現役メンバー判定・外部指導スタッフ判定・名簿管理判定ヘルパー新設と役職権限整合
--      - 退部者（member_status = 'retired'）の書込み権限遮断（閲覧は維持）
--      - 生徒伴奏者（cohort IS NOT NULL）と外部指導スタッフ（advisor/trainer/期生なし伴奏者）の分離
--      - 学生指揮者（conductor）・部長/副部長（president/vicePresident）のイベント・運営タスク・名簿管理整合
--   2. profiles RLS 強化（部長・副部長の名簿編集許可、一般部員の自己役職昇格・外部伴奏者化防止）
--   3. absences / notifications / repertoire_items / app_meta RLS 整合（偽造通知INSERT閉鎖）
--   4. tasks / venues / muse_requests / milestones / milestone_drafts の Multiple Permissive Policies 解消
--      （tasks の review_status = 'pending_review' 顧問専用ガードを維持）
--   5. admin_tasks BEFORE UPDATE トリガー強化（トップレベル＋subtasks JSONB 内の顧問確認改ざん防止・他者担当サブタスク保護）
--   6. save_daily_plan_atomic RPC の即時公開（status='approved'）権限ガード強化
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. 権限判定ヘルパー関数の新設・更新
-- ----------------------------------------------------------------------------

-- 1-1. 承認済みかつ現役（引退でない）メンバー判定
CREATE OR REPLACE FUNCTION public.is_active_approved_member()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (SELECT auth.uid())
      AND is_approved = TRUE
      AND COALESCE(member_status, 'active'::text) <> 'retired'::text
  );
$function$;

-- 1-2. 顧問または外部指導スタッフ（advisor / trainer / 期生なし外部伴奏者）判定
CREATE OR REPLACE FUNCTION public.is_advisor_or_external_staff()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (SELECT auth.uid())
      AND is_approved = TRUE
      AND COALESCE(member_status, 'active'::text) <> 'retired'::text
      AND (
        role IN ('advisor'::text, 'trainer'::text)
        OR (role = 'accompanist'::text AND cohort IS NULL)
      )
  );
$function$;

-- 1-3. has_role 更新（現役必須、自動パスは顧問・外部スタッフのみとし生徒伴奏者の過剰権限を解消）
CREATE OR REPLACE FUNCTION public.has_role(target_roles text[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (SELECT auth.uid())
      AND is_approved = TRUE
      AND COALESCE(member_status, 'active'::text) <> 'retired'::text
      AND (
        role IN ('advisor'::text, 'trainer'::text)
        OR (role = 'accompanist'::text AND cohort IS NULL)
        OR role = ANY(target_roles)
      )
  );
$function$;

-- 1-4. has_sub_role 更新（現役必須）
CREATE OR REPLACE FUNCTION public.has_sub_role(target_sub_roles text[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = (SELECT auth.uid())
      AND is_approved = TRUE
      AND COALESCE(member_status, 'active'::text) <> 'retired'::text
      AND jsonb_typeof(sub_roles) = 'array'
      AND sub_roles ?| target_sub_roles
  );
$function$;

-- 1-5. can_manage_admin_tasks 更新（顧問・外部スタッフ・現役学生指揮者・現役部長/副部長）
CREATE OR REPLACE FUNCTION public.can_manage_admin_tasks()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = (SELECT auth.uid())
      AND is_approved = TRUE
      AND COALESCE(member_status, 'active'::text) <> 'retired'::text
      AND (
        role IN ('advisor'::text, 'trainer'::text, 'conductor'::text)
        OR (role = 'accompanist'::text AND cohort IS NULL)
        OR (jsonb_typeof(sub_roles) = 'array' AND sub_roles ?| ARRAY['president'::text, 'vicePresident'::text])
      )
  );
$function$;

-- 1-6. can_manage_member_roles 新設（名簿・代交代管理：顧問・現役学生指揮者・現役部長/副部長）
CREATE OR REPLACE FUNCTION public.can_manage_member_roles()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = (SELECT auth.uid())
      AND is_approved = TRUE
      AND COALESCE(member_status, 'active'::text) <> 'retired'::text
      AND (
        role IN ('advisor'::text, 'conductor'::text)
        OR (jsonb_typeof(sub_roles) = 'array' AND sub_roles ?| ARRAY['president'::text, 'vicePresident'::text])
      )
  );
$function$;

REVOKE ALL ON FUNCTION public.is_active_approved_member() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_approved_member() TO authenticated;

REVOKE ALL ON FUNCTION public.is_advisor_or_external_staff() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_advisor_or_external_staff() TO authenticated;

REVOKE ALL ON FUNCTION public.has_role(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(text[]) TO authenticated;

REVOKE ALL ON FUNCTION public.has_sub_role(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_sub_role(text[]) TO authenticated;

REVOKE ALL ON FUNCTION public.can_manage_admin_tasks() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_admin_tasks() TO authenticated;

REVOKE ALL ON FUNCTION public.can_manage_member_roles() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_member_roles() TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. profiles RLS 更新（部長・副部長の名簿管理許可 ＆ 自己役職昇格・外部スタッフ化防止）
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS profiles_update_self_or_leader ON public.profiles;
CREATE POLICY profiles_update_self_or_leader ON public.profiles FOR UPDATE TO authenticated
  USING (
    ((id = (SELECT auth.uid())) AND (is_approved = true))
    OR public.is_advisor()
    OR (
      public.can_manage_member_roles()
      AND role <> ALL (ARRAY['advisor'::text, 'trainer'::text])
      AND NOT (role = 'accompanist'::text AND cohort IS NULL)
    )
  )
  WITH CHECK (
    (is_approved = true)
    AND ((role <> 'advisor'::text) OR public.is_advisor())
    AND (
      (role <> 'trainer'::text)
      OR public.is_advisor()
      OR ((id = (SELECT auth.uid())) AND (public.my_profile_role() = 'trainer'::text))
    )
    AND (
      NOT (role = 'accompanist'::text AND cohort IS NULL)
      OR public.is_advisor()
      OR ((id = (SELECT auth.uid())) AND public.is_advisor_or_external_staff())
    )
    AND (
      (role <> 'accompanist'::text)
      OR public.can_manage_member_roles()
      OR ((id = (SELECT auth.uid())) AND (public.my_profile_role() = 'accompanist'::text))
    )
    AND (
      public.can_manage_member_roles()
      OR (
        (
          role = public.my_profile_role()
          OR (role = 'member'::text AND public.my_profile_role() <> ALL (ARRAY['advisor'::text, 'trainer'::text]))
        )
        AND COALESCE(sub_roles, '[]'::jsonb) = COALESCE(public.my_profile_sub_roles(), '[]'::jsonb)
        AND COALESCE(member_status, 'active'::text) = COALESCE(public.my_profile_member_status(), 'active'::text)
      )
    )
  );

-- ----------------------------------------------------------------------------
-- 3. absences / notifications / repertoire_items / app_meta RLS 整合
-- ----------------------------------------------------------------------------

-- 3-1. absences（部長・副部長の削除/更新許可・現役チェック）
DROP POLICY IF EXISTS absences_insert_member ON public.absences;
CREATE POLICY absences_insert_member ON public.absences FOR INSERT TO authenticated
  WITH CHECK (public.is_active_approved_member());

DROP POLICY IF EXISTS absences_update_owner_or_leader ON public.absences;
CREATE POLICY absences_update_owner_or_leader ON public.absences FOR UPDATE TO authenticated
  USING (
    public.is_active_approved_member()
    AND (
      (member_id = (SELECT auth.uid()))
      OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text])
      OR public.can_manage_admin_tasks()
    )
  )
  WITH CHECK (
    public.is_active_approved_member()
    AND (
      (member_id = (SELECT auth.uid()))
      OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text])
      OR public.can_manage_admin_tasks()
    )
  );

DROP POLICY IF EXISTS absences_delete_owner_or_leader ON public.absences;
CREATE POLICY absences_delete_owner_or_leader ON public.absences FOR DELETE TO authenticated
  USING (
    public.is_active_approved_member()
    AND (
      (member_id = (SELECT auth.uid()))
      OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text])
      OR public.can_manage_admin_tasks()
    )
  );

-- 3-2. notifications（クライアントからの直接偽造INSERTを閉鎖・SECURITY DEFINERトリガー専用化）
DROP POLICY IF EXISTS notifications_insert ON public.notifications;

-- 3-3. repertoire_items（顧問・外部指導スタッフのみ書込み可）
DROP POLICY IF EXISTS repertoire_items_insert ON public.repertoire_items;
DROP POLICY IF EXISTS repertoire_items_update ON public.repertoire_items;
DROP POLICY IF EXISTS repertoire_items_delete ON public.repertoire_items;

CREATE POLICY repertoire_items_insert ON public.repertoire_items FOR INSERT TO authenticated
  WITH CHECK (public.is_advisor_or_external_staff());

CREATE POLICY repertoire_items_update ON public.repertoire_items FOR UPDATE TO authenticated
  USING (public.is_advisor_or_external_staff())
  WITH CHECK (public.is_advisor_or_external_staff());

CREATE POLICY repertoire_items_delete ON public.repertoire_items FOR DELETE TO authenticated
  USING (public.is_advisor_or_external_staff());

-- 3-4. app_meta（生徒伴奏者への全キー開放を是正し外部スタッフに限定）
DROP POLICY IF EXISTS app_meta_insert ON public.app_meta;
DROP POLICY IF EXISTS app_meta_update ON public.app_meta;
DROP POLICY IF EXISTS app_meta_delete ON public.app_meta;

CREATE POLICY app_meta_insert ON public.app_meta FOR INSERT TO authenticated
  WITH CHECK (
    public.is_advisor()
    OR ((key = 'song_attrs'::text) AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks()))
    OR ((key = ANY (ARRAY['events'::text, 'song_database'::text, 'song_attrs'::text, 'voice_library'::text])) AND public.is_advisor_or_external_staff())
    OR ((key = 'voice_library'::text) AND public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
  );

CREATE POLICY app_meta_update ON public.app_meta FOR UPDATE TO authenticated
  USING (
    public.is_advisor()
    OR ((key = 'song_attrs'::text) AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks()))
    OR ((key = ANY (ARRAY['events'::text, 'song_database'::text, 'song_attrs'::text, 'voice_library'::text])) AND public.is_advisor_or_external_staff())
    OR ((key = 'voice_library'::text) AND public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
  )
  WITH CHECK (
    public.is_advisor()
    OR ((key = 'song_attrs'::text) AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks()))
    OR ((key = ANY (ARRAY['events'::text, 'song_database'::text, 'song_attrs'::text, 'voice_library'::text])) AND public.is_advisor_or_external_staff())
    OR ((key = 'voice_library'::text) AND public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
  );

CREATE POLICY app_meta_delete ON public.app_meta FOR DELETE TO authenticated
  USING (
    public.is_advisor()
    OR ((key = 'song_attrs'::text) AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks()))
    OR ((key = ANY (ARRAY['events'::text, 'song_database'::text, 'song_attrs'::text, 'voice_library'::text])) AND public.is_advisor_or_external_staff())
    OR ((key = 'voice_library'::text) AND public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
  );

-- ----------------------------------------------------------------------------
-- 4. Multiple Permissive Policies 解消 ＆ tasks review_status 保護の完全適用
-- ----------------------------------------------------------------------------

-- 4-1. tasks（v20.21の残存ポリシーとv20.34の FOR ALL を整理しコマンド別1本に統一）
DROP POLICY IF EXISTS tasks_select ON public.tasks;
DROP POLICY IF EXISTS tasks_write ON public.tasks;
DROP POLICY IF EXISTS tasks_insert ON public.tasks;
DROP POLICY IF EXISTS tasks_update ON public.tasks;
DROP POLICY IF EXISTS tasks_delete ON public.tasks;

CREATE POLICY tasks_select ON public.tasks
  FOR SELECT TO authenticated
  USING (
    public.is_approved_member()
    AND (review_status = 'approved'::text OR public.is_advisor())
  );

CREATE POLICY tasks_insert ON public.tasks
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_approved_member()
    AND (
      public.is_advisor()
      OR (
        review_status = 'approved'::text
        AND (
          public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'accompanist'::text])
          OR public.can_manage_admin_tasks()
        )
      )
    )
  );

CREATE POLICY tasks_update ON public.tasks
  FOR UPDATE TO authenticated
  USING (
    public.is_active_approved_member()
    AND (
      public.is_advisor()
      OR (
        review_status = 'approved'::text
        AND (
          public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'accompanist'::text])
          OR public.can_manage_admin_tasks()
        )
      )
    )
  )
  WITH CHECK (
    public.is_active_approved_member()
    AND (
      public.is_advisor()
      OR (
        review_status = 'approved'::text
        AND (
          public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'accompanist'::text])
          OR public.can_manage_admin_tasks()
        )
      )
    )
  );

CREATE POLICY tasks_delete ON public.tasks
  FOR DELETE TO authenticated
  USING (
    public.is_active_approved_member()
    AND (
      public.is_advisor()
      OR (
        review_status = 'approved'::text
        AND (
          public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'accompanist'::text])
          OR public.can_manage_admin_tasks()
        )
      )
    )
  );

-- 4-2. milestones / milestone_drafts（現役チェック＆幹部ロール整合）
DROP POLICY IF EXISTS milestones_write ON public.milestones;
DROP POLICY IF EXISTS milestones_insert ON public.milestones;
DROP POLICY IF EXISTS milestones_update ON public.milestones;
DROP POLICY IF EXISTS milestones_delete ON public.milestones;

CREATE POLICY milestones_insert ON public.milestones FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_approved_member()
    AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'accompanist'::text]) OR public.can_manage_admin_tasks())
  );

CREATE POLICY milestones_update ON public.milestones FOR UPDATE TO authenticated
  USING (
    public.is_active_approved_member()
    AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'accompanist'::text]) OR public.can_manage_admin_tasks())
  )
  WITH CHECK (
    public.is_active_approved_member()
    AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'accompanist'::text]) OR public.can_manage_admin_tasks())
  );

CREATE POLICY milestones_delete ON public.milestones FOR DELETE TO authenticated
  USING (
    public.is_active_approved_member()
    AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'accompanist'::text]) OR public.can_manage_admin_tasks())
  );

DROP POLICY IF EXISTS milestone_drafts_write ON public.milestone_drafts;
DROP POLICY IF EXISTS milestone_drafts_insert ON public.milestone_drafts;
DROP POLICY IF EXISTS milestone_drafts_update ON public.milestone_drafts;
DROP POLICY IF EXISTS milestone_drafts_delete ON public.milestone_drafts;

CREATE POLICY milestone_drafts_insert ON public.milestone_drafts FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_approved_member()
    AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'accompanist'::text]) OR public.can_manage_admin_tasks())
  );

CREATE POLICY milestone_drafts_update ON public.milestone_drafts FOR UPDATE TO authenticated
  USING (
    public.is_active_approved_member()
    AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'accompanist'::text]) OR public.can_manage_admin_tasks())
  )
  WITH CHECK (
    public.is_active_approved_member()
    AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'accompanist'::text]) OR public.can_manage_admin_tasks())
  );

CREATE POLICY milestone_drafts_delete ON public.milestone_drafts FOR DELETE TO authenticated
  USING (
    public.is_active_approved_member()
    AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'accompanist'::text]) OR public.can_manage_admin_tasks())
  );

-- 4-3. venues（FOR ALL による SELECT 重複を解消し INSERT/UPDATE/DELETE に分離）
DROP POLICY IF EXISTS venues_write ON public.venues;
DROP POLICY IF EXISTS venues_insert ON public.venues;
DROP POLICY IF EXISTS venues_update ON public.venues;
DROP POLICY IF EXISTS venues_delete ON public.venues;

CREATE POLICY venues_insert ON public.venues
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_approved_member()
    AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'accompanist'::text]) OR public.can_manage_admin_tasks())
  );

CREATE POLICY venues_update ON public.venues
  FOR UPDATE TO authenticated
  USING (
    public.is_active_approved_member()
    AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'accompanist'::text]) OR public.can_manage_admin_tasks())
  )
  WITH CHECK (
    public.is_active_approved_member()
    AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'accompanist'::text]) OR public.can_manage_admin_tasks())
  );

CREATE POLICY venues_delete ON public.venues
  FOR DELETE TO authenticated
  USING (
    public.is_active_approved_member()
    AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'accompanist'::text]) OR public.can_manage_admin_tasks())
  );

-- 4-4. muse_requests & memos 未分類インデックス（advisor_only 除外整合）
DROP POLICY IF EXISTS muse_requests_advisor_all ON public.muse_requests;
DROP POLICY IF EXISTS muse_requests_advisor_select ON public.muse_requests;
DROP POLICY IF EXISTS muse_requests_advisor_insert ON public.muse_requests;
DROP POLICY IF EXISTS muse_requests_advisor_update ON public.muse_requests;
DROP POLICY IF EXISTS muse_requests_advisor_delete ON public.muse_requests;

CREATE POLICY muse_requests_advisor_select ON public.muse_requests
  FOR SELECT TO authenticated
  USING (public.is_approved_member() AND public.is_advisor());

CREATE POLICY muse_requests_advisor_insert ON public.muse_requests
  FOR INSERT TO authenticated
  WITH CHECK (public.is_active_approved_member() AND public.is_advisor());

CREATE POLICY muse_requests_advisor_update ON public.muse_requests
  FOR UPDATE TO authenticated
  USING (public.is_active_approved_member() AND public.is_advisor())
  WITH CHECK (public.is_active_approved_member() AND public.is_advisor());

DROP INDEX IF EXISTS public.memos_muse_unclassified_idx;
CREATE INDEX IF NOT EXISTS memos_muse_unclassified_idx
  ON public.memos (created_at ASC)
  WHERE muse_classified_at IS NULL AND scope <> ALL (ARRAY['personal'::text, 'advisor_only'::text]);

-- 4-5. daily_plans（v20.18 の FOR ALL 残存があれば削除）
DROP POLICY IF EXISTS daily_plans_write_leaders ON public.daily_plans;

-- ----------------------------------------------------------------------------
-- 5. admin_tasks 検証＆サブタスク権限保護トリガー強化
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_admin_tasks_verification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid_text text := COALESCE((SELECT auth.uid())::text, '');
  v_is_staff boolean := public.is_advisor_or_external_staff();
  v_can_manage boolean := public.can_manage_admin_tasks();
  v_old_subs jsonb := CASE WHEN jsonb_typeof(OLD.subtasks) = 'array' THEN OLD.subtasks ELSE '[]'::jsonb END;
  v_new_subs jsonb := CASE WHEN jsonb_typeof(NEW.subtasks) = 'array' THEN NEW.subtasks ELSE '[]'::jsonb END;
  v_sanitized_subs jsonb := '[]'::jsonb;
  v_old_sub jsonb;
  v_new_sub jsonb;
  v_sub_id text;
  v_sub_title text;
  v_sub_asg jsonb;
  v_has_sub_asg boolean;
  v_is_my_sub boolean;
  v_merged_sub jsonb;
BEGIN
  -- (A) 管理者（顧問・外部スタッフ・現役学指揮・現役部長/副部長）以外は管理項目と他者担当サブタスクの変更を保護
  IF NOT v_can_manage THEN
    NEW.title := OLD.title;
    NEW.description := OLD.description;
    NEW.category := OLD.category;
    NEW.event_id := OLD.event_id;
    NEW.fiscal_year := OLD.fiscal_year;
    NEW.due_date := OLD.due_date;
    NEW.priority := OLD.priority;
    NEW.assignee_ids := OLD.assignee_ids;
    NEW.require_submission := OLD.require_submission;
    NEW.submission_prompt := OLD.submission_prompt;
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;

    IF jsonb_array_length(v_old_subs) > 0 THEN
      FOR v_old_sub IN SELECT elem FROM jsonb_array_elements(v_old_subs) AS elem LOOP
        v_sub_id := COALESCE(NULLIF(btrim(v_old_sub ->> 'id'), ''), '');
        v_sub_title := COALESCE(NULLIF(btrim(v_old_sub ->> 'title'), ''), '');

        SELECT n INTO v_new_sub
        FROM jsonb_array_elements(v_new_subs) AS n
        WHERE (v_sub_id <> '' AND COALESCE(n ->> 'id', '') = v_sub_id)
           OR (v_sub_id = '' AND COALESCE(n ->> 'title', '') = v_sub_title)
        LIMIT 1;

        v_sub_asg := CASE WHEN jsonb_typeof(v_old_sub -> 'assignee_ids') = 'array' THEN v_old_sub -> 'assignee_ids' ELSE '[]'::jsonb END;
        v_has_sub_asg := (jsonb_array_length(v_sub_asg) > 0) OR (COALESCE(btrim(v_old_sub ->> 'assignee_id'), '') <> '');
        v_is_my_sub := (v_uid_text <> '') AND (
          (v_sub_asg ? v_uid_text)
          OR (COALESCE(v_old_sub ->> 'assignee_id', '') = v_uid_text)
          OR (NOT v_has_sub_asg AND jsonb_typeof(OLD.assignee_ids) = 'array' AND OLD.assignee_ids ? v_uid_text)
        );

        IF v_new_sub IS NULL OR NOT v_is_my_sub THEN
          v_sanitized_subs := v_sanitized_subs || jsonb_build_array(v_old_sub);
        ELSE
          v_merged_sub := v_old_sub || jsonb_build_object(
            'done', COALESCE((v_new_sub ->> 'done')::boolean, false),
            'done_by', COALESCE(v_new_sub ->> 'done_by', ''),
            'done_at', CASE WHEN v_new_sub -> 'done_at' IS NULL THEN 'null'::jsonb ELSE v_new_sub -> 'done_at' END,
            'submission_note', COALESCE(v_new_sub ->> 'submission_note', ''),
            'submission_url', COALESCE(v_new_sub ->> 'submission_url', '')
          );
          v_sanitized_subs := v_sanitized_subs || jsonb_build_array(v_merged_sub);
        END IF;
      END LOOP;
      NEW.subtasks := v_sanitized_subs;
      v_new_subs := v_sanitized_subs;

      -- 未完了サブタスクが残っている間は一般担当者による親タスク完了を防止
      IF NEW.status = 'done' AND OLD.status IS DISTINCT FROM 'done' THEN
        IF EXISTS (
          SELECT 1 FROM jsonb_array_elements(v_new_subs) AS s
          WHERE NOT COALESCE((s ->> 'done')::boolean, false)
        ) THEN
          RAISE EXCEPTION '未完了のサブタスクがあるため親タスクを完了にできません';
        END IF;
      END IF;
    END IF;
  END IF;

  -- (B) 顧問・外部指導スタッフ以外は、親タスクおよび各サブタスクの顧問確認（verified_* / advisor_comment）を保護
  IF NOT v_is_staff THEN
    IF NEW.status = 'open' AND OLD.status IS DISTINCT FROM 'open' THEN
      NEW.verified_by := NULL;
      NEW.verified_at := NULL;
      NEW.advisor_comment := '';
    ELSE
      NEW.verified_by := OLD.verified_by;
      NEW.verified_at := OLD.verified_at;
      NEW.advisor_comment := OLD.advisor_comment;
    END IF;

    IF jsonb_typeof(NEW.subtasks) = 'array' AND jsonb_array_length(NEW.subtasks) > 0 THEN
      v_sanitized_subs := '[]'::jsonb;
      FOR v_new_sub IN SELECT elem FROM jsonb_array_elements(NEW.subtasks) AS elem LOOP
        v_sub_id := COALESCE(NULLIF(btrim(v_new_sub ->> 'id'), ''), '');
        v_sub_title := COALESCE(NULLIF(btrim(v_new_sub ->> 'title'), ''), '');

        SELECT o INTO v_old_sub
        FROM jsonb_array_elements(v_old_subs) AS o
        WHERE (v_sub_id <> '' AND COALESCE(o ->> 'id', '') = v_sub_id)
           OR (v_sub_id = '' AND COALESCE(o ->> 'title', '') = v_sub_title)
        LIMIT 1;

        IF NOT COALESCE((v_new_sub ->> 'done')::boolean, false)
           AND COALESCE((v_old_sub ->> 'done')::boolean, false) THEN
          -- 未完了へ戻した場合のみ確認状態をクリア許可
          v_merged_sub := v_new_sub || jsonb_build_object(
            'verified_by', '',
            'verified_at', NULL,
            'advisor_comment', ''
          );
        ELSIF v_old_sub IS NOT NULL THEN
          v_merged_sub := v_new_sub || jsonb_build_object(
            'verified_by', COALESCE(v_old_sub ->> 'verified_by', ''),
            'verified_at', CASE WHEN v_old_sub -> 'verified_at' IS NULL THEN 'null'::jsonb ELSE v_old_sub -> 'verified_at' END,
            'advisor_comment', COALESCE(v_old_sub ->> 'advisor_comment', '')
          );
        ELSE
          v_merged_sub := v_new_sub || jsonb_build_object(
            'verified_by', '',
            'verified_at', NULL,
            'advisor_comment', ''
          );
        END IF;
        v_sanitized_subs := v_sanitized_subs || jsonb_build_array(v_merged_sub);
      END LOOP;
      NEW.subtasks := v_sanitized_subs;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_admin_tasks_verification() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_admin_tasks_verification ON public.admin_tasks;
CREATE TRIGGER trg_guard_admin_tasks_verification
BEFORE UPDATE ON public.admin_tasks
FOR EACH ROW EXECUTE FUNCTION public.guard_admin_tasks_verification();

-- ----------------------------------------------------------------------------
-- 6. save_daily_plan_atomic RPC 更新（即時公開権限ガード＋明示マージ指定対応）
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_daily_plan_atomic(p_plan jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_date date := (p_plan->>'date')::date;
  v_req_status text := COALESCE(NULLIF(p_plan->>'status', ''), 'draft');
  v_final_status text;
  v_overwrite_parts boolean := COALESCE((p_plan->>'overwrite_part_plans')::boolean, false);
  v_clear_actual_log boolean := COALESCE((p_plan->>'clear_actual_log')::boolean, false);
  v_row public.daily_plans%ROWTYPE;
BEGIN
  IF NOT (public.is_active_approved_member() AND (public.has_role(ARRAY['conductor']) OR public.can_manage_admin_tasks())) THEN
    RAISE EXCEPTION '練習計画の編集権限がありません';
  END IF;

  -- 即時公開（approved）は顧問・外部指導スタッフのみ許可（生徒幹部が誤送信した場合は pending へ安全降格）
  v_final_status := CASE
    WHEN v_req_status = 'approved' AND NOT public.is_advisor_or_external_staff() THEN 'pending'
    ELSE v_req_status
  END;

  INSERT INTO public.daily_plans (
    date, status, updated_by, practice_start, practice_end, goal, source_note,
    timetable, part_plans, has_part_practice, part_practice_time_range, part_practice_note,
    part_practice_notified_at, has_exercise_slot, exercise_time_range, exercise_slot_note,
    exercise_notified_at, advisor_comment, actual_log, event_id, venue_id, updated_at
  )
  VALUES (
    v_date,
    v_final_status,
    COALESCE(p_plan->>'updated_by', ''),
    COALESCE(NULLIF(p_plan->>'practice_start', ''), '15:35'),
    COALESCE(NULLIF(p_plan->>'practice_end', ''), '17:00'),
    COALESCE(p_plan->>'goal', ''),
    COALESCE(p_plan->>'source_note', ''),
    CASE WHEN jsonb_typeof(p_plan->'timetable') = 'array' THEN p_plan->'timetable' ELSE '[]'::jsonb END,
    CASE WHEN jsonb_typeof(p_plan->'part_plans') = 'object' THEN p_plan->'part_plans' ELSE '{}'::jsonb END,
    COALESCE((p_plan->>'has_part_practice')::boolean, false),
    COALESCE(p_plan->>'part_practice_time_range', ''),
    COALESCE(p_plan->>'part_practice_note', ''),
    COALESCE(p_plan->>'part_practice_notified_at', ''),
    COALESCE((p_plan->>'has_exercise_slot')::boolean, false),
    COALESCE(p_plan->>'exercise_time_range', ''),
    COALESCE(p_plan->>'exercise_slot_note', ''),
    COALESCE(p_plan->>'exercise_notified_at', ''),
    CASE WHEN public.is_advisor_or_external_staff() THEN COALESCE(p_plan->>'advisor_comment', '') ELSE '' END,
    COALESCE(p_plan->>'actual_log', ''),
    COALESCE(p_plan->>'event_id', ''),
    NULLIF(btrim(COALESCE(p_plan->>'venue_id', '')), ''),
    now()
  )
  ON CONFLICT (date) DO UPDATE SET
    status = EXCLUDED.status,
    updated_by = EXCLUDED.updated_by,
    practice_start = EXCLUDED.practice_start,
    practice_end = EXCLUDED.practice_end,
    goal = EXCLUDED.goal,
    source_note = EXCLUDED.source_note,
    timetable = EXCLUDED.timetable,
    part_plans = CASE
      WHEN v_overwrite_parts THEN COALESCE(public.daily_plans.part_plans, '{}'::jsonb) || COALESCE(EXCLUDED.part_plans, '{}'::jsonb)
      ELSE COALESCE(EXCLUDED.part_plans, '{}'::jsonb) || COALESCE(public.daily_plans.part_plans, '{}'::jsonb)
    END,
    has_part_practice = EXCLUDED.has_part_practice,
    part_practice_time_range = EXCLUDED.part_practice_time_range,
    part_practice_note = EXCLUDED.part_practice_note,
    part_practice_notified_at = CASE WHEN EXCLUDED.part_practice_notified_at <> '' THEN EXCLUDED.part_practice_notified_at ELSE public.daily_plans.part_practice_notified_at END,
    has_exercise_slot = EXCLUDED.has_exercise_slot,
    exercise_time_range = EXCLUDED.exercise_time_range,
    exercise_slot_note = EXCLUDED.exercise_slot_note,
    exercise_notified_at = CASE WHEN EXCLUDED.exercise_notified_at <> '' THEN EXCLUDED.exercise_notified_at ELSE public.daily_plans.exercise_notified_at END,
    advisor_comment = CASE
      WHEN public.is_advisor_or_external_staff() AND (p_plan ? 'advisor_comment') THEN COALESCE(p_plan->>'advisor_comment', '')
      ELSE public.daily_plans.advisor_comment
    END,
    actual_log = CASE
      WHEN v_clear_actual_log THEN ''
      WHEN (p_plan ? 'actual_log') AND COALESCE(p_plan->>'actual_log', '') <> '' THEN EXCLUDED.actual_log
      ELSE public.daily_plans.actual_log
    END,
    event_id = CASE WHEN p_plan ? 'event_id' THEN COALESCE(p_plan->>'event_id', '') ELSE public.daily_plans.event_id END,
    venue_id = CASE WHEN p_plan ? 'venue_id' THEN NULLIF(btrim(COALESCE(p_plan->>'venue_id', '')), '') ELSE public.daily_plans.venue_id END,
    updated_at = now()
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$function$;

REVOKE ALL ON FUNCTION public.save_daily_plan_atomic(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_daily_plan_atomic(jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
