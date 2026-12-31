-- ============================================================================
-- ChoirLog v20.141: 保護者総会資料（advisor_documents.doc_type = 'parent_assembly'）追加
--   1. advisor_documents.doc_type CHECK 制約に 'parent_assembly' を許可
--   2. 既存の顧問限定RLS（public.is_advisor()）および REVOKE ALL FROM PUBLIC, anon を維持
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-31（冪等・再実行可能・非破壊）
-- ============================================================================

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
    'parent_fee',
    'parent_notice',
    'parent_budget',
    'parent_assembly',
    'lecturer_receipt',
    'kian',
    'circulation'
  ));

NOTIFY pgrst, 'reload schema';
