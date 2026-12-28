-- ============================================================================
-- ChoirLog Security Hardening Phase 1 (v20.107):
--   1. anon / PUBLIC からの全テーブル・シーケンス権限の完全剥奪（観点3）
--   2. app_meta の anon 向け cohorts ポリシー廃止（観点3）
--   3. notifications の偽造INSERT / 改ざんUPDATE 旧ポリシーの緊急閉鎖（観点1）
--   4. ping_choirlog() は GitHub Actions Keep-Alive 用のみ anon 実行権限を維持
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-28（冪等・再実行可能・非破壊）
-- ============================================================================

-- 1. 全 public テーブル・シーケンスから anon / PUBLIC の権限を完全剥奪
--    （本番診断で 29 テーブルに残存していた TRUNCATE/TRIGGER/REFERENCES/SELECT 等を一括剥奪）
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, PUBLIC;

-- 今後の新規作成テーブルにも anon / PUBLIC のデフォルト権限が付与されないよう防止
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, PUBLIC;

-- 2. app_meta の anon 向け SELECT ポリシーを削除（期生リストはフロント既定値＋ログイン後取得へ移行）
DROP POLICY IF EXISTS app_meta_select_anon_cohorts ON public.app_meta;

-- 3. Keep-Alive 専用 RPC ping_choirlog() は anon 実行可を維持しつつ PUBLIC からは剥奪
REVOKE ALL ON FUNCTION public.ping_choirlog() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ping_choirlog() TO anon, authenticated;

-- 4. notifications の旧ポリシー（クライアント偽造INSERT / 全体通知改ざんUPDATE）を緊急閉鎖
--    ※通知の作成は SECURITY DEFINER トリガー専用、既読更新は mark_notifications_read() RPC + notification_reads テーブルへ移行済
DROP POLICY IF EXISTS notifications_insert ON public.notifications;
DROP POLICY IF EXISTS notifications_update_read ON public.notifications;

-- PostgREST スキーマキャッシュ再読込
NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- [ROLLBACK SQL] 問題発生時の切り戻し用（必要な場合のみ手動実行）
-- ============================================================================
-- GRANT SELECT ON public.app_meta TO anon;
-- CREATE POLICY app_meta_select_anon_cohorts ON public.app_meta
--   FOR SELECT TO anon USING (key = 'cohorts'::text);
-- CREATE POLICY notifications_update_read ON public.notifications
--   FOR UPDATE TO authenticated
--   USING (public.is_approved_member() AND (
--     (target_role = 'all'::text) OR (target_user_id = (SELECT auth.uid()))
--     OR public.is_advisor() OR (public.my_profile_role() = target_role)
--   ))
--   WITH CHECK (public.is_approved_member() AND (
--     (target_role = 'all'::text) OR (target_user_id = (SELECT auth.uid()))
--     OR public.is_advisor() OR (public.my_profile_role() = target_role)
--   ));
-- NOTIFY pgrst, 'reload schema';
