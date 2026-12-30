-- ============================================================================
-- ChoirLog v20.122: 顧問専用「会計拡張（支払予定・立替）＆顧問事務・文書作成」
--   1. accounting_categories.note 追加
--   2. accounting_transactions.status（確定/予定）・entry_kind（通常/立替受入/立替返済）追加
--   3. 顧問専用テーブル新設:
--      - advisor_office_settings（学校長・顧問・連絡先・回覧メンバー・単価・会計運用メモ）
--      - advisor_roster（顧問専用 年組番号・氏名・パート・区分名簿）
--      - advisor_collections（徴収・懇談会出欠・大会参加・公欠届チェックリスト）
--      - advisor_documents（保護者文書・講師出勤簿兼領収書・校内起案・回覧表）
--   4. 全テーブル REVOKE ALL FROM PUBLIC, anon ＋ public.is_advisor() 限定RLS
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-30（冪等・再実行可能・非破壊）
-- ============================================================================

-- ============================================================================
-- 1. 既存会計テーブルの拡張
-- ============================================================================

ALTER TABLE public.accounting_categories
  ADD COLUMN IF NOT EXISTS note text;

ALTER TABLE public.accounting_transactions
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'confirmed';

ALTER TABLE public.accounting_transactions
  ADD COLUMN IF NOT EXISTS entry_kind text NOT NULL DEFAULT 'normal';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'accounting_transactions_status_check'
      AND conrelid = 'public.accounting_transactions'::regclass
  ) THEN
    ALTER TABLE public.accounting_transactions
      ADD CONSTRAINT accounting_transactions_status_check
      CHECK (status IN ('confirmed', 'planned'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'accounting_transactions_entry_kind_check'
      AND conrelid = 'public.accounting_transactions'::regclass
  ) THEN
    ALTER TABLE public.accounting_transactions
      ADD CONSTRAINT accounting_transactions_entry_kind_check
      CHECK (entry_kind IN ('normal', 'advance_in', 'advance_repay'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_accounting_transactions_status_kind
  ON public.accounting_transactions (book_id, status, entry_kind);

-- ============================================================================
-- 2. 顧問専用テーブル群の新設
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.advisor_office_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fiscal_year integer NOT NULL UNIQUE,
  school_name text NOT NULL DEFAULT '',
  club_name text NOT NULL DEFAULT '合唱部',
  principal_name text NOT NULL DEFAULT '',
  advisor_name text NOT NULL DEFAULT '',
  advisor_phone text NOT NULL DEFAULT '',
  school_phone text NOT NULL DEFAULT '',
  circulation_members jsonb NOT NULL DEFAULT '[]'::jsonb,
  default_lecturer_rate integer NOT NULL DEFAULT 4500,
  default_concert_rate integer NOT NULL DEFAULT 10000,
  fee_guide_memo text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.advisor_roster (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fiscal_year integer NOT NULL,
  grade integer,
  class_no integer,
  seat_no integer,
  full_name text NOT NULL,
  part text,
  member_group text NOT NULL DEFAULT 'member'
    CHECK (member_group IN ('member', 'helper', 'teacher', 'other')),
  is_active boolean NOT NULL DEFAULT true,
  note text,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.advisor_collections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fiscal_year integer NOT NULL,
  title text NOT NULL,
  kind text NOT NULL DEFAULT 'collection'
    CHECK (kind IN ('collection', 'conference', 'event_list', 'official_absence', 'distribution')),
  event_date date,
  unit_amount integer NOT NULL DEFAULT 0,
  fee_options jsonb NOT NULL DEFAULT '[]'::jsonb,
  columns_config jsonb NOT NULL DEFAULT '[]'::jsonb,
  entries jsonb NOT NULL DEFAULT '[]'::jsonb,
  linked_accounting_tx_id uuid REFERENCES public.accounting_transactions(id) ON DELETE SET NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.advisor_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fiscal_year integer NOT NULL,
  doc_type text NOT NULL
    CHECK (doc_type IN ('parent_fee', 'parent_notice', 'parent_budget', 'lecturer_receipt', 'kian', 'circulation')),
  title text NOT NULL,
  doc_date date,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  linked_accounting_tx_id uuid REFERENCES public.accounting_transactions(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- インデックス
CREATE INDEX IF NOT EXISTS idx_advisor_roster_fy_sort
  ON public.advisor_roster (fiscal_year, grade, class_no, seat_no, sort_order);

CREATE INDEX IF NOT EXISTS idx_advisor_collections_fy_date
  ON public.advisor_collections (fiscal_year, event_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_advisor_documents_fy_type_date
  ON public.advisor_documents (fiscal_year, doc_type, doc_date DESC, created_at DESC);

-- updated_at トリガー（既存の touch_accounting_updated_at を再利用）
DROP TRIGGER IF EXISTS trg_advisor_office_settings_updated_at ON public.advisor_office_settings;
CREATE TRIGGER trg_advisor_office_settings_updated_at
  BEFORE UPDATE ON public.advisor_office_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_accounting_updated_at();

DROP TRIGGER IF EXISTS trg_advisor_roster_updated_at ON public.advisor_roster;
CREATE TRIGGER trg_advisor_roster_updated_at
  BEFORE UPDATE ON public.advisor_roster
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_accounting_updated_at();

DROP TRIGGER IF EXISTS trg_advisor_collections_updated_at ON public.advisor_collections;
CREATE TRIGGER trg_advisor_collections_updated_at
  BEFORE UPDATE ON public.advisor_collections
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_accounting_updated_at();

DROP TRIGGER IF EXISTS trg_advisor_documents_updated_at ON public.advisor_documents;
CREATE TRIGGER trg_advisor_documents_updated_at
  BEFORE UPDATE ON public.advisor_documents
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_accounting_updated_at();

-- ============================================================================
-- 3. 厳格な権限＆顧問限定 RLS（非顧問・anon は SELECT 含め一切不可）
-- ============================================================================

REVOKE ALL ON TABLE public.advisor_office_settings FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.advisor_roster FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.advisor_collections FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.advisor_documents FROM PUBLIC, anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.advisor_office_settings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.advisor_roster TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.advisor_collections TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.advisor_documents TO authenticated;

ALTER TABLE public.advisor_office_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.advisor_roster ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.advisor_collections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.advisor_documents ENABLE ROW LEVEL SECURITY;

-- advisor_office_settings
DROP POLICY IF EXISTS advisor_office_settings_select_advisor ON public.advisor_office_settings;
CREATE POLICY advisor_office_settings_select_advisor ON public.advisor_office_settings
  FOR SELECT TO authenticated USING (public.is_advisor());

DROP POLICY IF EXISTS advisor_office_settings_insert_advisor ON public.advisor_office_settings;
CREATE POLICY advisor_office_settings_insert_advisor ON public.advisor_office_settings
  FOR INSERT TO authenticated WITH CHECK (public.is_advisor());

DROP POLICY IF EXISTS advisor_office_settings_update_advisor ON public.advisor_office_settings;
CREATE POLICY advisor_office_settings_update_advisor ON public.advisor_office_settings
  FOR UPDATE TO authenticated USING (public.is_advisor()) WITH CHECK (public.is_advisor());

DROP POLICY IF EXISTS advisor_office_settings_delete_advisor ON public.advisor_office_settings;
CREATE POLICY advisor_office_settings_delete_advisor ON public.advisor_office_settings
  FOR DELETE TO authenticated USING (public.is_advisor());

-- advisor_roster
DROP POLICY IF EXISTS advisor_roster_select_advisor ON public.advisor_roster;
CREATE POLICY advisor_roster_select_advisor ON public.advisor_roster
  FOR SELECT TO authenticated USING (public.is_advisor());

DROP POLICY IF EXISTS advisor_roster_insert_advisor ON public.advisor_roster;
CREATE POLICY advisor_roster_insert_advisor ON public.advisor_roster
  FOR INSERT TO authenticated WITH CHECK (public.is_advisor());

DROP POLICY IF EXISTS advisor_roster_update_advisor ON public.advisor_roster;
CREATE POLICY advisor_roster_update_advisor ON public.advisor_roster
  FOR UPDATE TO authenticated USING (public.is_advisor()) WITH CHECK (public.is_advisor());

DROP POLICY IF EXISTS advisor_roster_delete_advisor ON public.advisor_roster;
CREATE POLICY advisor_roster_delete_advisor ON public.advisor_roster
  FOR DELETE TO authenticated USING (public.is_advisor());

-- advisor_collections
DROP POLICY IF EXISTS advisor_collections_select_advisor ON public.advisor_collections;
CREATE POLICY advisor_collections_select_advisor ON public.advisor_collections
  FOR SELECT TO authenticated USING (public.is_advisor());

DROP POLICY IF EXISTS advisor_collections_insert_advisor ON public.advisor_collections;
CREATE POLICY advisor_collections_insert_advisor ON public.advisor_collections
  FOR INSERT TO authenticated WITH CHECK (public.is_advisor());

DROP POLICY IF EXISTS advisor_collections_update_advisor ON public.advisor_collections;
CREATE POLICY advisor_collections_update_advisor ON public.advisor_collections
  FOR UPDATE TO authenticated USING (public.is_advisor()) WITH CHECK (public.is_advisor());

DROP POLICY IF EXISTS advisor_collections_delete_advisor ON public.advisor_collections;
CREATE POLICY advisor_collections_delete_advisor ON public.advisor_collections
  FOR DELETE TO authenticated USING (public.is_advisor());

-- advisor_documents
DROP POLICY IF EXISTS advisor_documents_select_advisor ON public.advisor_documents;
CREATE POLICY advisor_documents_select_advisor ON public.advisor_documents
  FOR SELECT TO authenticated USING (public.is_advisor());

DROP POLICY IF EXISTS advisor_documents_insert_advisor ON public.advisor_documents;
CREATE POLICY advisor_documents_insert_advisor ON public.advisor_documents
  FOR INSERT TO authenticated WITH CHECK (public.is_advisor());

DROP POLICY IF EXISTS advisor_documents_update_advisor ON public.advisor_documents;
CREATE POLICY advisor_documents_update_advisor ON public.advisor_documents
  FOR UPDATE TO authenticated USING (public.is_advisor()) WITH CHECK (public.is_advisor());

DROP POLICY IF EXISTS advisor_documents_delete_advisor ON public.advisor_documents;
CREATE POLICY advisor_documents_delete_advisor ON public.advisor_documents
  FOR DELETE TO authenticated USING (public.is_advisor());

NOTIFY pgrst, 'reload schema';
