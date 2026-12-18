-- ============================================================================
-- ChoirLog Security & RLS Cleanup Migration (v20.21)
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-16（冪等実行可能）
-- 内容:
--   1. SECURITY DEFINER / トリガー専用関数の PUBLIC・anon 実行権限剥奪
--   2. profiles の sub_roles / member_status 自己昇格防止
--   3. absences / notifications の UPDATE WITH CHECK・対象行制限強化
--   4. Multiple Permissive Policies 統合（FOR ALL -> INSERT/UPDATE/DELETE 分離）
--   5. 重複インデックス削除（idx_advisor_messages_author_id）
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. SECURITY DEFINER / トリガー専用関数の実行権限引き締め
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_sig text;
  -- トリガー・内部専用（外部からの直接 RPC 呼び出しを完全禁止）
  v_internal_fns text[] := ARRAY[
    'public.emit_activity_notification(text, uuid, text, text, text, text, text)',
    'public.actor_display_name()',
    'public.notify_on_memo_insert()',
    'public.notify_on_daily_plans_change()',
    'public.notify_on_exercises_change()',
    'public.notify_on_choir_events_change()',
    'public.notify_on_absences_insert()',
    'public.notify_on_admin_tasks_change()',
    'public.notify_on_milestones_change()',
    'public.push_on_notification_insert()'
  ];
  -- 認証済みユーザー専用（PUBLIC / anon を剥奪し authenticated のみ許可）
  v_auth_fns text[] := ARRAY[
    'public.is_approved_member()',
    'public.is_advisor()',
    'public.has_role(text[])',
    'public.my_profile_role()',
    'public.has_sub_role(text[])',
    'public.can_manage_admin_tasks()',
    'public.activate_member_profile(text, text, text, integer, text)',
    'public.manage_passcodes_for_advisor(text, text, text, text)',
    'public.advisor_reset_member_password(uuid, text)',
    'public.set_gemini_api_key(text)',
    'public.save_daily_plan_atomic(jsonb)',
    'public.save_part_plan_atomic(date, text, text, text)',
    'public.update_my_song_parts(jsonb)',
    'public.update_actual_log(date, text, text)',
    'public.append_event_schedule_file(text, jsonb)',
    'public.remove_event_schedule_file(text, text, text)',
    'public.save_instagram_url(text)'
  ];
BEGIN
  FOREACH v_sig IN ARRAY v_internal_fns LOOP
    BEGIN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', v_sig);
    EXCEPTION WHEN undefined_function THEN
      NULL;
    END;
  END LOOP;

  FOREACH v_sig IN ARRAY v_auth_fns LOOP
    BEGIN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', v_sig);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', v_sig);
    EXCEPTION WHEN undefined_function THEN
      NULL;
    END;
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 2. profiles の sub_roles / member_status 自己昇格防止
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.my_profile_sub_roles()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(sub_roles, '[]'::jsonb)
  FROM public.profiles
  WHERE id = (SELECT auth.uid()) AND is_approved = TRUE
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.my_profile_member_status()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(member_status, 'active'::text)
  FROM public.profiles
  WHERE id = (SELECT auth.uid()) AND is_approved = TRUE
  LIMIT 1;
$function$;

REVOKE ALL ON FUNCTION public.my_profile_sub_roles() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_profile_sub_roles() TO authenticated;

REVOKE ALL ON FUNCTION public.my_profile_member_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_profile_member_status() TO authenticated;

DROP POLICY IF EXISTS profiles_update_self_or_leader ON public.profiles;
CREATE POLICY profiles_update_self_or_leader ON public.profiles FOR UPDATE TO authenticated
  USING (
    ((id = (SELECT auth.uid())) AND (is_approved = true))
    OR public.is_advisor()
    OR ((role <> ALL (ARRAY['advisor'::text, 'trainer'::text])) AND (public.my_profile_role() = 'conductor'::text))
  )
  WITH CHECK (
    (is_approved = true)
    AND ((role <> 'advisor'::text) OR public.is_advisor())
    AND ((role <> 'trainer'::text) OR public.is_advisor() OR ((id = (SELECT auth.uid())) AND (public.my_profile_role() = 'trainer'::text)))
    AND ((role <> 'accompanist'::text) OR public.is_advisor() OR (public.my_profile_role() = ANY (ARRAY['conductor'::text, 'accompanist'::text])))
    AND (
      public.is_advisor()
      OR (public.my_profile_role() = 'conductor'::text)
      OR (
        COALESCE(sub_roles, '[]'::jsonb) = COALESCE(public.my_profile_sub_roles(), '[]'::jsonb)
        AND COALESCE(member_status, 'active'::text) = COALESCE(public.my_profile_member_status(), 'active'::text)
      )
    )
  );

-- ----------------------------------------------------------------------------
-- 3. absences / notifications の UPDATE WITH CHECK ＆ 対象行制限強化
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS absences_update_owner_or_leader ON public.absences;
CREATE POLICY absences_update_owner_or_leader ON public.absences FOR UPDATE TO authenticated
  USING (
    public.is_approved_member()
    AND ((member_id = (SELECT auth.uid())) OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text]))
  )
  WITH CHECK (
    public.is_approved_member()
    AND ((member_id = (SELECT auth.uid())) OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text]))
  );

DROP POLICY IF EXISTS notifications_select ON public.notifications;
CREATE POLICY notifications_select ON public.notifications FOR SELECT TO authenticated
  USING (
    public.is_approved_member() AND (
      (target_role = 'all'::text)
      OR (target_user_id = (SELECT auth.uid()))
      OR public.is_advisor()
      OR (public.my_profile_role() = target_role)
    )
  );

DROP POLICY IF EXISTS notifications_update_read ON public.notifications;
CREATE POLICY notifications_update_read ON public.notifications FOR UPDATE TO authenticated
  USING (
    public.is_approved_member() AND (
      (target_role = 'all'::text)
      OR (target_user_id = (SELECT auth.uid()))
      OR public.is_advisor()
      OR (public.my_profile_role() = target_role)
    )
  )
  WITH CHECK (
    public.is_approved_member() AND (
      (target_role = 'all'::text)
      OR (target_user_id = (SELECT auth.uid()))
      OR public.is_advisor()
      OR (public.my_profile_role() = target_role)
    )
  );

-- ----------------------------------------------------------------------------
-- 4. Multiple Permissive Policies 統合（FOR ALL -> INSERT / UPDATE / DELETE）
-- ----------------------------------------------------------------------------

-- 4-1. app_meta
DROP POLICY IF EXISTS app_meta_write_advisor ON public.app_meta;
DROP POLICY IF EXISTS app_meta_write_song_attrs_leaders ON public.app_meta;
DROP POLICY IF EXISTS app_meta_write_staff ON public.app_meta;
DROP POLICY IF EXISTS app_meta_write_voice_library_ex ON public.app_meta;
DROP POLICY IF EXISTS app_meta_insert ON public.app_meta;
DROP POLICY IF EXISTS app_meta_update ON public.app_meta;
DROP POLICY IF EXISTS app_meta_delete ON public.app_meta;

CREATE POLICY app_meta_insert ON public.app_meta FOR INSERT TO authenticated
  WITH CHECK (
    public.is_advisor()
    OR ((key = 'song_attrs'::text) AND public.has_role(ARRAY['conductor'::text, 'partLeader'::text]))
    OR ((key = ANY (ARRAY['events'::text, 'song_database'::text, 'song_attrs'::text, 'voice_library'::text])) AND public.has_role(ARRAY['trainer'::text, 'accompanist'::text]))
    OR ((key = 'voice_library'::text) AND public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
  );

CREATE POLICY app_meta_update ON public.app_meta FOR UPDATE TO authenticated
  USING (
    public.is_advisor()
    OR ((key = 'song_attrs'::text) AND public.has_role(ARRAY['conductor'::text, 'partLeader'::text]))
    OR ((key = ANY (ARRAY['events'::text, 'song_database'::text, 'song_attrs'::text, 'voice_library'::text])) AND public.has_role(ARRAY['trainer'::text, 'accompanist'::text]))
    OR ((key = 'voice_library'::text) AND public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
  )
  WITH CHECK (
    public.is_advisor()
    OR ((key = 'song_attrs'::text) AND public.has_role(ARRAY['conductor'::text, 'partLeader'::text]))
    OR ((key = ANY (ARRAY['events'::text, 'song_database'::text, 'song_attrs'::text, 'voice_library'::text])) AND public.has_role(ARRAY['trainer'::text, 'accompanist'::text]))
    OR ((key = 'voice_library'::text) AND public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
  );

CREATE POLICY app_meta_delete ON public.app_meta FOR DELETE TO authenticated
  USING (
    public.is_advisor()
    OR ((key = 'song_attrs'::text) AND public.has_role(ARRAY['conductor'::text, 'partLeader'::text]))
    OR ((key = ANY (ARRAY['events'::text, 'song_database'::text, 'song_attrs'::text, 'voice_library'::text])) AND public.has_role(ARRAY['trainer'::text, 'accompanist'::text]))
    OR ((key = 'voice_library'::text) AND public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
  );

-- 4-2. daily_plans
DROP POLICY IF EXISTS daily_plans_write_leaders ON public.daily_plans;
DROP POLICY IF EXISTS daily_plans_insert ON public.daily_plans;
DROP POLICY IF EXISTS daily_plans_update ON public.daily_plans;
DROP POLICY IF EXISTS daily_plans_delete ON public.daily_plans;

CREATE POLICY daily_plans_insert ON public.daily_plans FOR INSERT TO authenticated
  WITH CHECK (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks());

CREATE POLICY daily_plans_update ON public.daily_plans FOR UPDATE TO authenticated
  USING (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks())
  WITH CHECK (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks());

CREATE POLICY daily_plans_delete ON public.daily_plans FOR DELETE TO authenticated
  USING (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks());

-- 4-3. exercise_catalog
DROP POLICY IF EXISTS exercise_catalog_write_ex ON public.exercise_catalog;
DROP POLICY IF EXISTS exercise_catalog_insert ON public.exercise_catalog;
DROP POLICY IF EXISTS exercise_catalog_update ON public.exercise_catalog;
DROP POLICY IF EXISTS exercise_catalog_delete ON public.exercise_catalog;

CREATE POLICY exercise_catalog_insert ON public.exercise_catalog FOR INSERT TO authenticated
  WITH CHECK (public.has_role(ARRAY['exercise'::text, 'conductor'::text]));

CREATE POLICY exercise_catalog_update ON public.exercise_catalog FOR UPDATE TO authenticated
  USING (public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
  WITH CHECK (public.has_role(ARRAY['exercise'::text, 'conductor'::text]));

CREATE POLICY exercise_catalog_delete ON public.exercise_catalog FOR DELETE TO authenticated
  USING (public.has_role(ARRAY['exercise'::text, 'conductor'::text]));

-- 4-4. exercises
DROP POLICY IF EXISTS exercises_write_ex ON public.exercises;
DROP POLICY IF EXISTS exercises_insert ON public.exercises;
DROP POLICY IF EXISTS exercises_update ON public.exercises;
DROP POLICY IF EXISTS exercises_delete ON public.exercises;

CREATE POLICY exercises_insert ON public.exercises FOR INSERT TO authenticated
  WITH CHECK (public.has_role(ARRAY['exercise'::text, 'conductor'::text]));

CREATE POLICY exercises_update ON public.exercises FOR UPDATE TO authenticated
  USING (public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
  WITH CHECK (public.has_role(ARRAY['exercise'::text, 'conductor'::text]));

CREATE POLICY exercises_delete ON public.exercises FOR DELETE TO authenticated
  USING (public.has_role(ARRAY['exercise'::text, 'conductor'::text]));

-- 4-5. songs
DROP POLICY IF EXISTS songs_write_leaders ON public.songs;
DROP POLICY IF EXISTS songs_insert ON public.songs;
DROP POLICY IF EXISTS songs_update ON public.songs;
DROP POLICY IF EXISTS songs_delete ON public.songs;

CREATE POLICY songs_insert ON public.songs FOR INSERT TO authenticated
  WITH CHECK (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]));

CREATE POLICY songs_update ON public.songs FOR UPDATE TO authenticated
  USING (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]))
  WITH CHECK (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]));

CREATE POLICY songs_delete ON public.songs FOR DELETE TO authenticated
  USING (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]));

-- 4-6. milestones
DROP POLICY IF EXISTS milestones_write ON public.milestones;
DROP POLICY IF EXISTS milestones_insert ON public.milestones;
DROP POLICY IF EXISTS milestones_update ON public.milestones;
DROP POLICY IF EXISTS milestones_delete ON public.milestones;

CREATE POLICY milestones_insert ON public.milestones FOR INSERT TO authenticated
  WITH CHECK (public.is_approved_member() AND (public.is_advisor() OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'trainer'::text, 'accompanist'::text])));

CREATE POLICY milestones_update ON public.milestones FOR UPDATE TO authenticated
  USING (public.is_approved_member() AND (public.is_advisor() OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'trainer'::text, 'accompanist'::text])))
  WITH CHECK (public.is_approved_member() AND (public.is_advisor() OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'trainer'::text, 'accompanist'::text])));

CREATE POLICY milestones_delete ON public.milestones FOR DELETE TO authenticated
  USING (public.is_approved_member() AND (public.is_advisor() OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'trainer'::text, 'accompanist'::text])));

-- 4-7. tasks
DROP POLICY IF EXISTS tasks_write ON public.tasks;
DROP POLICY IF EXISTS tasks_insert ON public.tasks;
DROP POLICY IF EXISTS tasks_update ON public.tasks;
DROP POLICY IF EXISTS tasks_delete ON public.tasks;

CREATE POLICY tasks_insert ON public.tasks FOR INSERT TO authenticated
  WITH CHECK (public.is_approved_member() AND (public.is_advisor() OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'trainer'::text, 'accompanist'::text])));

CREATE POLICY tasks_update ON public.tasks FOR UPDATE TO authenticated
  USING (public.is_approved_member() AND (public.is_advisor() OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'trainer'::text, 'accompanist'::text])))
  WITH CHECK (public.is_approved_member() AND (public.is_advisor() OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'trainer'::text, 'accompanist'::text])));

CREATE POLICY tasks_delete ON public.tasks FOR DELETE TO authenticated
  USING (public.is_approved_member() AND (public.is_advisor() OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'trainer'::text, 'accompanist'::text])));

-- 4-8. milestone_drafts
DROP POLICY IF EXISTS milestone_drafts_write ON public.milestone_drafts;
DROP POLICY IF EXISTS milestone_drafts_insert ON public.milestone_drafts;
DROP POLICY IF EXISTS milestone_drafts_update ON public.milestone_drafts;
DROP POLICY IF EXISTS milestone_drafts_delete ON public.milestone_drafts;

CREATE POLICY milestone_drafts_insert ON public.milestone_drafts FOR INSERT TO authenticated
  WITH CHECK (public.is_approved_member() AND (public.is_advisor() OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'trainer'::text, 'accompanist'::text])));

CREATE POLICY milestone_drafts_update ON public.milestone_drafts FOR UPDATE TO authenticated
  USING (public.is_approved_member() AND (public.is_advisor() OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'trainer'::text, 'accompanist'::text])))
  WITH CHECK (public.is_approved_member() AND (public.is_advisor() OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'trainer'::text, 'accompanist'::text])));

CREATE POLICY milestone_drafts_delete ON public.milestone_drafts FOR DELETE TO authenticated
  USING (public.is_approved_member() AND (public.is_advisor() OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'trainer'::text, 'accompanist'::text])));

-- ----------------------------------------------------------------------------
-- 5. 重複インデックス削除
-- ----------------------------------------------------------------------------
DROP INDEX IF EXISTS public.idx_advisor_messages_author_id;

NOTIFY pgrst, 'reload schema';

-- ----------------------------------------------------------------------------
-- 6. 実行後チェック（結果が 0 行なら Multiple Permissive Policies 解消済）
-- ----------------------------------------------------------------------------
SELECT tablename, cmd, roles, count(*) AS policy_count
FROM pg_policies
WHERE schemaname = 'public' AND permissive = 'PERMISSIVE'
GROUP BY tablename, cmd, roles
HAVING count(*) > 1;
