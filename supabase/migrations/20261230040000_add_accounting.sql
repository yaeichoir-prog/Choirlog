-- ============================================================================
-- ChoirLog v20.120: 顧問専用「マルチ会計管理＆決算書出力」機能
--   1. accounting_books / accounting_categories / accounting_transactions テーブル作成
--   2. インデックス＆updated_at自動更新トリガー
--   3. 顧問専用RLS（public.is_advisor()）＆年度締め（is_closed）書込保護
--   4. 非公開Storageバケット accounting_receipts ＆顧問専用storage.objects RLS
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-30（冪等・再実行可能・非破壊）
-- ============================================================================

-- 既存の public.is_advisor() が無い環境向けの保険定義（既存がある場合は上書きせず維持）
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'is_advisor' AND p.pronargs = 0
  ) THEN
    EXECUTE $fn$
      CREATE FUNCTION public.is_advisor()
      RETURNS boolean
      LANGUAGE sql
      STABLE SECURITY DEFINER
      SET search_path TO 'public'
      AS $inner$
        SELECT EXISTS (
          SELECT 1 FROM public.profiles
          WHERE id = (SELECT auth.uid())
            AND is_approved = TRUE
            AND COALESCE(member_status, 'active'::text) <> 'retired'::text
            AND role = 'advisor'::text
        );
      $inner$;
    $fn$;
    REVOKE ALL ON FUNCTION public.is_advisor() FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.is_advisor() TO authenticated;
  END IF;
END $$;

-- ============================================================================
-- 1. テーブル定義
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.accounting_books (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fiscal_year integer NOT NULL,
  name text NOT NULL,
  short_code text NOT NULL DEFAULT '会計',
  book_type text NOT NULL DEFAULT 'general'
    CHECK (book_type IN ('general', 'parents', 'special_event', 'agency_deposit', 'school_budget')),
  linked_event_id text REFERENCES public.choir_events(id) ON DELETE SET NULL,
  carryover_amount integer NOT NULL DEFAULT 0,
  actual_cash_memo integer,
  actual_bank_memo integer,
  report_org_name text,
  report_period_text text,
  signer_treasurer_label text DEFAULT '会計担当',
  signer_treasurer_name text,
  signer_advisor_label text DEFAULT '顧問',
  signer_advisor_name text,
  auditor_1_label text DEFAULT '会計監査',
  auditor_2_label text DEFAULT '会計監査',
  audit_statement text DEFAULT '上記の通り、帳簿および証憑書類を監査した結果、適正であることを認めます。',
  is_closed boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.accounting_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id uuid NOT NULL REFERENCES public.accounting_books(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('income', 'expense')),
  name text NOT NULL,
  budget_amount integer,
  sort_order integer NOT NULL DEFAULT 0,
  is_archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.accounting_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id uuid NOT NULL REFERENCES public.accounting_books(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES public.accounting_categories(id) ON DELETE RESTRICT,
  transaction_date date NOT NULL,
  voucher_no text,
  type text NOT NULL CHECK (type IN ('income', 'expense')),
  amount integer NOT NULL CHECK (amount >= 0),
  summary text NOT NULL,
  counterparty text,
  payment_method text NOT NULL DEFAULT 'cash'
    CHECK (payment_method IN ('cash', 'bank', 'advisor_advance')),
  reimbursement_status text NOT NULL DEFAULT 'none'
    CHECK (reimbursement_status IN ('none', 'pending', 'settled')),
  reimbursed_at date,
  receipt_path text,
  memo text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 2. インデックス ＆ updated_at 自動更新トリガー
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_accounting_books_fy_sort
  ON public.accounting_books (fiscal_year, sort_order);

CREATE INDEX IF NOT EXISTS idx_accounting_books_linked_event
  ON public.accounting_books (linked_event_id)
  WHERE linked_event_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_accounting_categories_book_type_sort
  ON public.accounting_categories (book_id, type, sort_order);

CREATE INDEX IF NOT EXISTS idx_accounting_transactions_book_date_voucher
  ON public.accounting_transactions (book_id, transaction_date, voucher_no);

CREATE INDEX IF NOT EXISTS idx_accounting_transactions_category
  ON public.accounting_transactions (category_id);

CREATE OR REPLACE FUNCTION public.touch_accounting_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.touch_accounting_updated_at() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_accounting_books_updated_at ON public.accounting_books;
CREATE TRIGGER trg_accounting_books_updated_at
  BEFORE UPDATE ON public.accounting_books
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_accounting_updated_at();

DROP TRIGGER IF EXISTS trg_accounting_transactions_updated_at ON public.accounting_transactions;
CREATE TRIGGER trg_accounting_transactions_updated_at
  BEFORE UPDATE ON public.accounting_transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_accounting_updated_at();

-- ============================================================================
-- 3. テーブル権限 ＆ RLS（顧問ロールのみ全操作許可＋年度締め書込禁止）
-- ============================================================================

REVOKE ALL ON TABLE public.accounting_books FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.accounting_categories FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.accounting_transactions FROM PUBLIC, anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.accounting_books TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.accounting_categories TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.accounting_transactions TO authenticated;

ALTER TABLE public.accounting_books ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_transactions ENABLE ROW LEVEL SECURITY;

-- accounting_books
DROP POLICY IF EXISTS accounting_books_select_advisor ON public.accounting_books;
CREATE POLICY accounting_books_select_advisor ON public.accounting_books
  FOR SELECT TO authenticated
  USING (public.is_advisor());

DROP POLICY IF EXISTS accounting_books_insert_advisor ON public.accounting_books;
CREATE POLICY accounting_books_insert_advisor ON public.accounting_books
  FOR INSERT TO authenticated
  WITH CHECK (public.is_advisor());

DROP POLICY IF EXISTS accounting_books_update_advisor ON public.accounting_books;
CREATE POLICY accounting_books_update_advisor ON public.accounting_books
  FOR UPDATE TO authenticated
  USING (public.is_advisor())
  WITH CHECK (public.is_advisor());

DROP POLICY IF EXISTS accounting_books_delete_advisor ON public.accounting_books;
CREATE POLICY accounting_books_delete_advisor ON public.accounting_books
  FOR DELETE TO authenticated
  USING (public.is_advisor());

-- accounting_categories
DROP POLICY IF EXISTS accounting_categories_select_advisor ON public.accounting_categories;
CREATE POLICY accounting_categories_select_advisor ON public.accounting_categories
  FOR SELECT TO authenticated
  USING (public.is_advisor());

DROP POLICY IF EXISTS accounting_categories_insert_advisor ON public.accounting_categories;
CREATE POLICY accounting_categories_insert_advisor ON public.accounting_categories
  FOR INSERT TO authenticated
  WITH CHECK (public.is_advisor());

DROP POLICY IF EXISTS accounting_categories_update_advisor ON public.accounting_categories;
CREATE POLICY accounting_categories_update_advisor ON public.accounting_categories
  FOR UPDATE TO authenticated
  USING (public.is_advisor())
  WITH CHECK (public.is_advisor());

DROP POLICY IF EXISTS accounting_categories_delete_advisor ON public.accounting_categories;
CREATE POLICY accounting_categories_delete_advisor ON public.accounting_categories
  FOR DELETE TO authenticated
  USING (public.is_advisor());

-- accounting_transactions（顧問のみ＋親ブック is_closed = false のみ書込許可）
DROP POLICY IF EXISTS accounting_transactions_select_advisor ON public.accounting_transactions;
CREATE POLICY accounting_transactions_select_advisor ON public.accounting_transactions
  FOR SELECT TO authenticated
  USING (public.is_advisor());

DROP POLICY IF EXISTS accounting_transactions_insert_advisor ON public.accounting_transactions;
CREATE POLICY accounting_transactions_insert_advisor ON public.accounting_transactions
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_advisor()
    AND EXISTS (
      SELECT 1 FROM public.accounting_books b
      WHERE b.id = book_id AND b.is_closed = false
    )
  );

DROP POLICY IF EXISTS accounting_transactions_update_advisor ON public.accounting_transactions;
CREATE POLICY accounting_transactions_update_advisor ON public.accounting_transactions
  FOR UPDATE TO authenticated
  USING (
    public.is_advisor()
    AND EXISTS (
      SELECT 1 FROM public.accounting_books b
      WHERE b.id = book_id AND b.is_closed = false
    )
  )
  WITH CHECK (
    public.is_advisor()
    AND EXISTS (
      SELECT 1 FROM public.accounting_books b
      WHERE b.id = book_id AND b.is_closed = false
    )
  );

DROP POLICY IF EXISTS accounting_transactions_delete_advisor ON public.accounting_transactions;
CREATE POLICY accounting_transactions_delete_advisor ON public.accounting_transactions
  FOR DELETE TO authenticated
  USING (
    public.is_advisor()
    AND EXISTS (
      SELECT 1 FROM public.accounting_books b
      WHERE b.id = book_id AND b.is_closed = false
    )
  );

-- ============================================================================
-- 4. 非公開 Storage バケット（accounting_receipts）＆ 顧問専用 RLS
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'accounting_receipts',
  'accounting_receipts',
  false,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf']::text[]
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 10485760,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf']::text[];

DROP POLICY IF EXISTS accounting_receipts_select_advisor ON storage.objects;
CREATE POLICY accounting_receipts_select_advisor ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'accounting_receipts' AND public.is_advisor());

DROP POLICY IF EXISTS accounting_receipts_insert_advisor ON storage.objects;
CREATE POLICY accounting_receipts_insert_advisor ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'accounting_receipts' AND public.is_advisor());

DROP POLICY IF EXISTS accounting_receipts_update_advisor ON storage.objects;
CREATE POLICY accounting_receipts_update_advisor ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'accounting_receipts' AND public.is_advisor())
  WITH CHECK (bucket_id = 'accounting_receipts' AND public.is_advisor());

DROP POLICY IF EXISTS accounting_receipts_delete_advisor ON storage.objects;
CREATE POLICY accounting_receipts_delete_advisor ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'accounting_receipts' AND public.is_advisor());

NOTIFY pgrst, 'reload schema';
