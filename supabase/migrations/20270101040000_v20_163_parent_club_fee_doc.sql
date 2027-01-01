-- ============================================================================
-- ChoirLog v20.163: 保護者会名義「部費・保護者会費徴収案内（振込）」テンプレート対応
--   1. advisor_office_settings に parent_assoc_chair / parent_assoc_bank を追加
--   2. advisor_documents.doc_type CHECK 制約へ 'parent_club_fee' を追加（全12種）
--   3. 既存の顧問限定RLS（public.is_advisor()）および REVOKE ALL FROM PUBLIC, anon を維持
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2027-01-01（冪等・再実行可能・非破壊）
-- ============================================================================

ALTER TABLE public.advisor_office_settings
  ADD COLUMN IF NOT EXISTS parent_assoc_chair text NOT NULL DEFAULT '';

ALTER TABLE public.advisor_office_settings
  ADD COLUMN IF NOT EXISTS parent_assoc_bank jsonb NOT NULL DEFAULT '{}'::jsonb;

DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.advisor_documents'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%doc_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.advisor_documents DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;
END $$;

ALTER TABLE public.advisor_documents
  ADD CONSTRAINT advisor_documents_doc_type_check
  CHECK (doc_type IN (
    'parent_club_fee',
    'parent_fee',
    'parent_notice',
    'parent_budget',
    'parent_assembly',
    'lecturer_receipt',
    'kian',
    'circulation',
    'voucher_7',
    'voucher_8',
    'voucher_8_2',
    'voucher_5'
  ));

NOTIFY pgrst, 'reload schema';
