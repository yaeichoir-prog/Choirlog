-- ============================================================================
-- ChoirLog マイグレーション：事務タスクテンプレート編集権限（顧問・部長・副部長） [v20.54]
-- ============================================================================
-- 実行場所: Supabase Dashboard > SQL Editor
-- 内容:
--   app_meta テーブルの key = 'admin_task_templates' に対して、
--   顧問（is_advisor）に加え、部長・副部長（can_manage_admin_tasks）も
--   INSERT / UPDATE / DELETE できるように RLS ポリシーを更新する。
-- ============================================================================

DROP POLICY IF EXISTS app_meta_insert ON public.app_meta;
DROP POLICY IF EXISTS app_meta_update ON public.app_meta;
DROP POLICY IF EXISTS app_meta_delete ON public.app_meta;

CREATE POLICY app_meta_insert ON public.app_meta FOR INSERT TO authenticated
  WITH CHECK (
    public.is_advisor()
    OR ((key = 'song_attrs'::text) AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks()))
    OR ((key = 'admin_task_templates'::text) AND public.can_manage_admin_tasks())
    OR ((key = ANY (ARRAY['events'::text, 'song_database'::text, 'song_attrs'::text, 'voice_library'::text])) AND public.is_advisor_or_external_staff())
    OR ((key = 'voice_library'::text) AND public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
  );

CREATE POLICY app_meta_update ON public.app_meta FOR UPDATE TO authenticated
  USING (
    public.is_advisor()
    OR ((key = 'song_attrs'::text) AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks()))
    OR ((key = 'admin_task_templates'::text) AND public.can_manage_admin_tasks())
    OR ((key = ANY (ARRAY['events'::text, 'song_database'::text, 'song_attrs'::text, 'voice_library'::text])) AND public.is_advisor_or_external_staff())
    OR ((key = 'voice_library'::text) AND public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
  )
  WITH CHECK (
    public.is_advisor()
    OR ((key = 'song_attrs'::text) AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks()))
    OR ((key = 'admin_task_templates'::text) AND public.can_manage_admin_tasks())
    OR ((key = ANY (ARRAY['events'::text, 'song_database'::text, 'song_attrs'::text, 'voice_library'::text])) AND public.is_advisor_or_external_staff())
    OR ((key = 'voice_library'::text) AND public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
  );

CREATE POLICY app_meta_delete ON public.app_meta FOR DELETE TO authenticated
  USING (
    public.is_advisor()
    OR ((key = 'song_attrs'::text) AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks()))
    OR ((key = 'admin_task_templates'::text) AND public.can_manage_admin_tasks())
    OR ((key = ANY (ARRAY['events'::text, 'song_database'::text, 'song_attrs'::text, 'voice_library'::text])) AND public.is_advisor_or_external_staff())
    OR ((key = 'voice_library'::text) AND public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
  );

NOTIFY pgrst, 'reload schema';
