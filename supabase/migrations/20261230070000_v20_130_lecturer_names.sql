-- ============================================================================
-- ChoirLog v20.130: 顧問事務基本設定へ講師氏名候補リスト（lecturer_names）を追加
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-30（冪等・再実行可能・非破壊）
-- ============================================================================

ALTER TABLE public.advisor_office_settings
  ADD COLUMN IF NOT EXISTS lecturer_names jsonb NOT NULL DEFAULT '[]'::jsonb;

NOTIFY pgrst, 'reload schema';
