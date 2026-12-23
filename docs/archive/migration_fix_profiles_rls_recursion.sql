-- ============================================================================
-- ChoirLog Migration: profiles UPDATE RLS ポリシーの無限再帰解消
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-14（冪等実行可能）
-- ============================================================================

-- 1. 自分の承認済み role のみを返すヘルパー関数（RLS自己参照を回避）
CREATE OR REPLACE FUNCTION public.my_profile_role()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT role
  FROM public.profiles
  WHERE id = (SELECT auth.uid())
    AND is_approved = TRUE
  LIMIT 1;
$function$;

REVOKE ALL ON FUNCTION public.my_profile_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_profile_role() TO authenticated;

-- 2. profiles_update_self_or_leader を自己参照なしに再作成（権限仕様は現行と同一）
DROP POLICY IF EXISTS profiles_update_self_or_leader ON public.profiles;
CREATE POLICY profiles_update_self_or_leader ON public.profiles FOR UPDATE TO authenticated
  USING (
    ((id = (SELECT auth.uid())) AND (is_approved = true))
    OR public.is_advisor()
    OR (
      (role <> ALL (ARRAY['advisor'::text, 'trainer'::text]))
      AND (public.my_profile_role() = 'conductor'::text)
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
      (role <> 'accompanist'::text)
      OR public.is_advisor()
      OR (public.my_profile_role() = ANY (ARRAY['conductor'::text, 'accompanist'::text]))
    )
  );
