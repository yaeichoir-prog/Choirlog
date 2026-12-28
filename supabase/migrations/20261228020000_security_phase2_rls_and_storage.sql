-- ============================================================================
-- ChoirLog Security Hardening Phase 2 (v20.107):
--   1. 全 public テーブルの RLS 有効化確認（観点1）
--   2. is_advisor() の引退者除外 ＆ profiles 自己昇格防止 BEFORE UPDATE トリガー＋RLS最新化（観点2）
--   3. memos の「顧問のみ（advisor_only）」DB強制（SELECT/INSERT/UPDATE WITH CHECK/DELETE）（観点1・2）
--   4. Storage バケット event-schedules の Private 化＆MIME制限＆storage.objects RLS 厳格化（観点4）
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-28（冪等・再実行可能・非破壊）
-- ============================================================================

-- ============================================================================
-- 1. 全 public テーブルで ROW LEVEL SECURITY が確実に有効であることを保証
-- ============================================================================
DO $$
DECLARE
  v_tbl text;
BEGIN
  FOR v_tbl IN
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND rowsecurity = false
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);
  END LOOP;
END $$;

-- ============================================================================
-- 2. is_advisor() 強化 ＆ profiles 自己昇格防止トリガー＋RLS最新化（観点2）
-- ============================================================================
CREATE OR REPLACE FUNCTION public.is_advisor()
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
      AND role = 'advisor'::text
  );
$function$;

REVOKE ALL ON FUNCTION public.is_advisor() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_advisor() TO authenticated;

-- profiles BEFORE UPDATE トリガー（RLS に加えた多層防御で自己昇格・承認状態改ざんを完全遮断）
CREATE OR REPLACE FUNCTION public.guard_profiles_privilege_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_is_adv boolean;
  v_can_manage boolean;
BEGIN
  -- service_role / マイグレーション / 内部RPC からの更新は透過
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  v_is_adv := public.is_advisor();
  IF v_is_adv THEN
    RETURN NEW;
  END IF;

  -- 顧問以外は is_approved を一切変更不可
  IF NEW.is_approved IS DISTINCT FROM OLD.is_approved THEN
    RAISE EXCEPTION '承認状態（is_approved）の変更は顧問専用です';
  END IF;

  v_can_manage := public.can_manage_member_roles();

  -- 名簿管理権限者（現役学指揮・現役部長/副部長）以外は role / sub_roles / member_status を変更不可
  IF NOT v_can_manage THEN
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION '役職（role）の自己変更はできません';
    END IF;
    IF COALESCE(NEW.sub_roles, '[]'::jsonb) IS DISTINCT FROM COALESCE(OLD.sub_roles, '[]'::jsonb) THEN
      RAISE EXCEPTION '兼任役職（sub_roles）の自己変更はできません';
    END IF;
    IF COALESCE(NEW.member_status, 'active'::text) IS DISTINCT FROM COALESCE(OLD.member_status, 'active'::text) THEN
      RAISE EXCEPTION '在籍状態（member_status）の自己変更はできません';
    END IF;
    RETURN NEW;
  END IF;

  -- 名簿管理権限者（生徒幹部）でも、顧問・トレーナー・外部伴奏者（期生なし）の操作・昇格は不可
  IF OLD.role IN ('advisor'::text, 'trainer'::text)
     OR (OLD.role = 'accompanist'::text AND OLD.cohort IS NULL) THEN
    IF NEW.id <> v_uid THEN
      RAISE EXCEPTION '顧問・外部指導スタッフのプロフィールは変更できません';
    END IF;
  END IF;

  IF NEW.role IN ('advisor'::text, 'trainer'::text)
     AND NEW.role IS DISTINCT FROM OLD.role THEN
    RAISE EXCEPTION '顧問・トレーナー権限の付与は顧問専用です';
  END IF;

  IF NEW.role = 'accompanist'::text AND NEW.cohort IS NULL
     AND NOT (OLD.role = 'accompanist'::text AND OLD.cohort IS NULL) THEN
    RAISE EXCEPTION '外部伴奏者権限の付与は顧問専用です';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_profiles_privilege_columns() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_profiles_privilege_columns ON public.profiles;
CREATE TRIGGER trg_guard_profiles_privilege_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_profiles_privilege_columns();

-- 本番で旧版のままだった profiles_update_self_or_leader を最新・安全版で再適用
DROP POLICY IF EXISTS profiles_update_self_or_leader ON public.profiles;
CREATE POLICY profiles_update_self_or_leader ON public.profiles
  FOR UPDATE TO authenticated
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
        role = public.my_profile_role()
        AND COALESCE(sub_roles, '[]'::jsonb) = COALESCE(public.my_profile_sub_roles(), '[]'::jsonb)
        AND COALESCE(member_status, 'active'::text) = COALESCE(public.my_profile_member_status(), 'active'::text)
      )
    )
  );

-- ============================================================================
-- 3. memos の「顧問のみ（advisor_only）」DB強制（本番の旧版ポリシーを完全是正）
-- ============================================================================
ALTER TABLE public.memos DROP CONSTRAINT IF EXISTS memos_scope_check;
ALTER TABLE public.memos
  ADD CONSTRAINT memos_scope_check
  CHECK (scope = ANY (ARRAY['all'::text, 'part'::text, 'personal'::text, 'exercise'::text, 'advisor_only'::text]));

DROP POLICY IF EXISTS memos_select_privacy ON public.memos;
CREATE POLICY memos_select_privacy ON public.memos
  FOR SELECT TO authenticated
  USING (
    public.is_approved_member()
    AND (
      (scope = 'advisor_only'::text AND public.is_advisor())
      OR (scope = 'personal'::text AND (author_id = (SELECT auth.uid()) OR public.is_advisor()))
      OR (scope <> ALL (ARRAY['personal'::text, 'advisor_only'::text]))
    )
  );

DROP POLICY IF EXISTS memos_insert_member ON public.memos;
CREATE POLICY memos_insert_member ON public.memos
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_approved_member()
    AND ((author_id = (SELECT auth.uid())) OR (author_id IS NULL))
    AND (scope <> 'advisor_only'::text OR public.is_advisor())
  );

DROP POLICY IF EXISTS memos_update_owner_or_leader ON public.memos;
CREATE POLICY memos_update_owner_or_leader ON public.memos
  FOR UPDATE TO authenticated
  USING (
    public.is_active_approved_member()
    AND (
      public.is_advisor()
      OR (
        scope <> 'advisor_only'::text
        AND (
          author_id = (SELECT auth.uid())
          OR (scope <> 'personal'::text AND public.has_role(ARRAY['conductor'::text, 'partLeader'::text]))
        )
      )
    )
  )
  WITH CHECK (
    public.is_active_approved_member()
    AND (
      public.is_advisor()
      OR (
        scope <> 'advisor_only'::text
        AND (
          author_id = (SELECT auth.uid())
          OR (scope <> 'personal'::text AND public.has_role(ARRAY['conductor'::text, 'partLeader'::text]))
        )
      )
    )
  );

DROP POLICY IF EXISTS memos_delete_owner_or_advisor ON public.memos;
CREATE POLICY memos_delete_owner_or_advisor ON public.memos
  FOR DELETE TO authenticated
  USING (
    public.is_active_approved_member()
    AND (
      public.is_advisor()
      OR (scope <> 'advisor_only'::text AND author_id = (SELECT auth.uid()))
    )
  );

-- ============================================================================
-- 4. Storage バケット event-schedules の Private 化 ＆ storage.objects RLS 厳格化
-- ============================================================================
UPDATE storage.buckets
SET
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = ARRAY[
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/heic',
    'image/heif'
  ]
WHERE id = 'event-schedules';

-- 未ログイン公開だった event_schedules_select を認証済みメンバー限定へ変更
DROP POLICY IF EXISTS event_schedules_select ON storage.objects;
CREATE POLICY event_schedules_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'event-schedules'
    AND public.is_approved_member()
  );

DROP POLICY IF EXISTS event_schedules_insert ON storage.objects;
CREATE POLICY event_schedules_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'event-schedules'
    AND public.is_active_approved_member()
  );

DROP POLICY IF EXISTS event_schedules_delete ON storage.objects;
CREATE POLICY event_schedules_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'event-schedules'
    AND public.is_active_approved_member()
    AND (
      public.is_advisor_or_external_staff()
      OR public.can_manage_admin_tasks()
      OR owner = (SELECT auth.uid())
    )
  );

-- competition-attachments の INSERT / DELETE も現役承認メンバー限定へ統一
DROP POLICY IF EXISTS competition_attachments_storage_insert ON storage.objects;
CREATE POLICY competition_attachments_storage_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'competition-attachments'
    AND public.is_active_approved_member()
    AND (
      name LIKE 'post/%'
      OR name LIKE 'comp/%/note/%'
      OR (name LIKE 'comp/%/record/%' AND public.can_manage_admin_tasks())
      OR (name LIKE 'comp/%/judge/%' AND public.is_advisor())
    )
  );

DROP POLICY IF EXISTS competition_attachments_storage_delete ON storage.objects;
CREATE POLICY competition_attachments_storage_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'competition-attachments'
    AND public.is_active_approved_member()
    AND (public.is_advisor() OR owner = (SELECT auth.uid()))
  );

-- PostgREST スキーマキャッシュ再読込
NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- [ROLLBACK SQL] 問題発生時の切り戻し用（必要な場合のみ手動実行）
-- ============================================================================
-- DROP TRIGGER IF EXISTS trg_guard_profiles_privilege_columns ON public.profiles;
-- UPDATE storage.buckets SET public = true WHERE id = 'event-schedules';
-- DROP POLICY IF EXISTS event_schedules_select ON storage.objects;
-- CREATE POLICY event_schedules_select ON storage.objects
--   FOR SELECT TO public USING (bucket_id = 'event-schedules');
-- NOTIFY pgrst, 'reload schema';
