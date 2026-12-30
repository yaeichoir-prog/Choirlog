-- ============================================================================
-- ChoirLog v20.135 (Phase 1 Integrity, Concurrency & Atomic RPCs)
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-31（冪等・再実行可能・非破壊）
-- 収録イシュー:
--   #141 / #276 exercises / exercise_catalog / voice_library_items 書込RLSの部長・副部長整合
--   #290 accounting_categories / accounting_books の年度締め(is_closed=true)保護 & 取引・科目整合トリガー
--   #020 create_accounting_book_with_categories アトミックRPC
--   #117 renumber_accounting_vouchers アトミックRPC
--   #107 apply_muse_template_proposal_atomic アトミックRPC
--   #277 calendar_sync_items RLS 明文化（SELECT=現役承認済, 書込=顧問専用）
--   #293 venues FK ON DELETE SET NULL 制約保証
-- ============================================================================

-- ============================================================================
-- 1. 発声・参考資料ライブラリ書込RLSの整合（#141, #276）
-- ============================================================================
DO $$
BEGIN
  IF to_regclass('public.exercises') IS NOT NULL THEN
    DROP POLICY IF EXISTS exercises_insert_staff ON public.exercises;
    CREATE POLICY exercises_insert_staff ON public.exercises
      FOR INSERT TO authenticated
      WITH CHECK (
        public.can_manage_admin_tasks()
        OR (public.is_active_approved_member() AND public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
      );

    DROP POLICY IF EXISTS exercises_update_staff ON public.exercises;
    CREATE POLICY exercises_update_staff ON public.exercises
      FOR UPDATE TO authenticated
      USING (
        public.can_manage_admin_tasks()
        OR (public.is_active_approved_member() AND public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
      )
      WITH CHECK (
        public.can_manage_admin_tasks()
        OR (public.is_active_approved_member() AND public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
      );
  END IF;

  IF to_regclass('public.exercise_catalog') IS NOT NULL THEN
    DROP POLICY IF EXISTS exercise_catalog_write_staff ON public.exercise_catalog;
    CREATE POLICY exercise_catalog_write_staff ON public.exercise_catalog
      FOR ALL TO authenticated
      USING (
        public.can_manage_admin_tasks()
        OR (public.is_active_approved_member() AND public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
      )
      WITH CHECK (
        public.can_manage_admin_tasks()
        OR (public.is_active_approved_member() AND public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
      );
  END IF;

  IF to_regclass('public.voice_library_items') IS NOT NULL THEN
    DROP POLICY IF EXISTS voice_library_items_write_staff ON public.voice_library_items;
    CREATE POLICY voice_library_items_write_staff ON public.voice_library_items
      FOR ALL TO authenticated
      USING (
        public.can_manage_admin_tasks()
        OR (public.is_active_approved_member() AND public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
      )
      WITH CHECK (
        public.can_manage_admin_tasks()
        OR (public.is_active_approved_member() AND public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
      );
  END IF;
END $$;

-- ============================================================================
-- 2. 会計の年度締め保護（is_closed=true）＆取引・科目整合性トリガー（#290）
-- ============================================================================
DO $$
BEGIN
  IF to_regclass('public.accounting_books') IS NOT NULL THEN
    DROP POLICY IF EXISTS accounting_books_delete_advisor ON public.accounting_books;
    CREATE POLICY accounting_books_delete_advisor ON public.accounting_books
      FOR DELETE TO authenticated
      USING (public.is_advisor() AND is_closed = false);
  END IF;

  IF to_regclass('public.accounting_categories') IS NOT NULL THEN
    DROP POLICY IF EXISTS accounting_categories_insert_advisor ON public.accounting_categories;
    CREATE POLICY accounting_categories_insert_advisor ON public.accounting_categories
      FOR INSERT TO authenticated
      WITH CHECK (
        public.is_advisor()
        AND EXISTS (
          SELECT 1 FROM public.accounting_books b
          WHERE b.id = book_id AND b.is_closed = false
        )
      );

    DROP POLICY IF EXISTS accounting_categories_update_advisor ON public.accounting_categories;
    CREATE POLICY accounting_categories_update_advisor ON public.accounting_categories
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

    DROP POLICY IF EXISTS accounting_categories_delete_advisor ON public.accounting_categories;
    CREATE POLICY accounting_categories_delete_advisor ON public.accounting_categories
      FOR DELETE TO authenticated
      USING (
        public.is_advisor()
        AND EXISTS (
          SELECT 1 FROM public.accounting_books b
          WHERE b.id = book_id AND b.is_closed = false
        )
      );
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.guard_accounting_tx_category_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_cat_book_id uuid;
  v_cat_type text;
BEGIN
  SELECT book_id, type INTO v_cat_book_id, v_cat_type
  FROM public.accounting_categories
  WHERE id = NEW.category_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION '指定された科目が存在しません';
  END IF;

  IF v_cat_book_id <> NEW.book_id THEN
    RAISE EXCEPTION '取引の会計ブックと科目の会計ブックが一致していません';
  END IF;

  IF v_cat_type <> NEW.type THEN
    RAISE EXCEPTION '取引の収支区分と科目の収支区分が一致していません';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_accounting_tx_category_integrity() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF to_regclass('public.accounting_transactions') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_guard_accounting_tx_category_integrity ON public.accounting_transactions;
    CREATE TRIGGER trg_guard_accounting_tx_category_integrity
      BEFORE INSERT OR UPDATE ON public.accounting_transactions
      FOR EACH ROW
      EXECUTE FUNCTION public.guard_accounting_tx_category_integrity();
  END IF;
END $$;

-- ============================================================================
-- 3. 会計ブック＋初期科目アトミック作成RPC（#020）
-- ============================================================================
CREATE OR REPLACE FUNCTION public.create_accounting_book_with_categories(
  p_book jsonb,
  p_categories jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_book public.accounting_books%ROWTYPE;
  v_cat jsonb;
BEGIN
  IF NOT public.is_advisor() THEN
    RETURN jsonb_build_object('ok', false, 'error', '顧問権限が必要です');
  END IF;
  IF p_book IS NULL OR jsonb_typeof(p_book) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ブック情報が不正です');
  END IF;

  INSERT INTO public.accounting_books (
    fiscal_year, name, short_code, book_type, linked_event_id,
    carryover_amount, report_org_name, report_period_text, note,
    signer_treasurer_label, signer_treasurer_name,
    signer_advisor_label, signer_advisor_name,
    auditor_1_label, auditor_2_label, audit_statement
  )
  VALUES (
    COALESCE((p_book ->> 'fiscal_year')::integer, EXTRACT(YEAR FROM (now() AT TIME ZONE 'Asia/Tokyo'))::integer),
    btrim(COALESCE(p_book ->> 'name', '会計ブック')),
    COALESCE(NULLIF(btrim(COALESCE(p_book ->> 'short_code', '')), ''), '会計'),
    COALESCE(NULLIF(btrim(COALESCE(p_book ->> 'book_type', '')), ''), 'general'),
    NULLIF(btrim(COALESCE(p_book ->> 'linked_event_id', '')), ''),
    COALESCE((p_book ->> 'carryover_amount')::integer, 0),
    NULLIF(btrim(COALESCE(p_book ->> 'report_org_name', '')), ''),
    NULLIF(btrim(COALESCE(p_book ->> 'report_period_text', '')), ''),
    NULLIF(btrim(COALESCE(p_book ->> 'note', '')), ''),
    COALESCE(NULLIF(btrim(COALESCE(p_book ->> 'signer_treasurer_label', '')), ''), '会計担当'),
    NULLIF(btrim(COALESCE(p_book ->> 'signer_treasurer_name', '')), ''),
    COALESCE(NULLIF(btrim(COALESCE(p_book ->> 'signer_advisor_label', '')), ''), '顧問'),
    NULLIF(btrim(COALESCE(p_book ->> 'signer_advisor_name', '')), ''),
    COALESCE(NULLIF(btrim(COALESCE(p_book ->> 'auditor_1_label', '')), ''), '会計監査'),
    COALESCE(NULLIF(btrim(COALESCE(p_book ->> 'auditor_2_label', '')), ''), '会計監査'),
    NULLIF(btrim(COALESCE(p_book ->> 'audit_statement', '')), '')
  )
  RETURNING * INTO v_book;

  IF p_categories IS NOT NULL AND jsonb_typeof(p_categories) = 'array' THEN
    FOR v_cat IN SELECT * FROM jsonb_array_elements(p_categories) LOOP
      INSERT INTO public.accounting_categories (book_id, type, name, budget_amount, sort_order, note)
      VALUES (
        v_book.id,
        COALESCE(v_cat ->> 'type', 'expense'),
        btrim(COALESCE(v_cat ->> 'name', '')),
        CASE WHEN NULLIF(v_cat ->> 'budget_amount', '') IS NULL THEN NULL ELSE (v_cat ->> 'budget_amount')::integer END,
        COALESCE((v_cat ->> 'sort_order')::integer, 0),
        NULLIF(btrim(COALESCE(v_cat ->> 'note', '')), '')
      );
    END LOOP;
  END IF;

  RETURN jsonb_build_object('ok', true, 'book', to_jsonb(v_book));
END;
$function$;

REVOKE ALL ON FUNCTION public.create_accounting_book_with_categories(jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_accounting_book_with_categories(jsonb, jsonb) TO authenticated;

-- ============================================================================
-- 4. 証憑No.一括振り直しアトミックRPC（#117）
-- ============================================================================
CREATE OR REPLACE FUNCTION public.renumber_accounting_vouchers(
  p_book_id uuid,
  p_pairs jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_closed boolean;
  v_pair jsonb;
  v_updated integer := 0;
BEGIN
  IF NOT public.is_advisor() THEN
    RETURN jsonb_build_object('ok', false, 'error', '顧問権限が必要です');
  END IF;

  SELECT is_closed INTO v_closed FROM public.accounting_books WHERE id = p_book_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象の会計ブックが見つかりません');
  END IF;
  IF v_closed THEN
    RETURN jsonb_build_object('ok', false, 'error', '年度締めロック中のため証憑No.を変更できません');
  END IF;
  IF p_pairs IS NULL OR jsonb_typeof(p_pairs) <> 'array' THEN
    RETURN jsonb_build_object('ok', false, 'error', '更新データの形式が不正です');
  END IF;

  FOR v_pair IN SELECT * FROM jsonb_array_elements(p_pairs) LOOP
    UPDATE public.accounting_transactions
    SET voucher_no = NULLIF(btrim(COALESCE(v_pair ->> 'voucher_no', '')), '')
    WHERE id = (v_pair ->> 'id')::uuid
      AND book_id = p_book_id;
    IF FOUND THEN
      v_updated := v_updated + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'updated', v_updated);
END;
$function$;

REVOKE ALL ON FUNCTION public.renumber_accounting_vouchers(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.renumber_accounting_vouchers(uuid, jsonb) TO authenticated;

-- ============================================================================
-- 5. Muse テンプレ更新案アトミック承認RPC（#107）
-- ============================================================================
CREATE OR REPLACE FUNCTION public.apply_muse_template_proposal_atomic(
  p_request_id uuid,
  p_config jsonb,
  p_advisor_only_config jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_now timestamptz := now();
  v_req public.muse_requests%ROWTYPE;
  v_next_result jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_advisor() THEN
    RETURN jsonb_build_object('ok', false, 'error', '顧問権限が必要です');
  END IF;

  SELECT * INTO v_req FROM public.muse_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象のMuse依頼が見つかりません');
  END IF;

  IF p_config IS NOT NULL AND jsonb_typeof(p_config) = 'object' THEN
    INSERT INTO public.app_meta (key, value, updated_at)
    VALUES ('admin_task_templates', p_config, v_now)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = v_now;
  END IF;

  IF p_advisor_only_config IS NOT NULL AND jsonb_typeof(p_advisor_only_config) = 'object' THEN
    INSERT INTO public.app_meta (key, value, updated_at)
    VALUES ('admin_task_templates_advisor', p_advisor_only_config, v_now)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = v_now;
  END IF;

  v_next_result := COALESCE(v_req.result, '{}'::jsonb) || jsonb_build_object(
    'review_status', 'approved',
    'reviewed_by', v_uid,
    'reviewed_at', v_now
  );

  UPDATE public.muse_requests
  SET result = v_next_result, updated_at = v_now
  WHERE id = p_request_id;

  RETURN jsonb_build_object('ok', true, 'result', v_next_result);
END;
$function$;

REVOKE ALL ON FUNCTION public.apply_muse_template_proposal_atomic(uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_muse_template_proposal_atomic(uuid, jsonb, jsonb) TO authenticated;

-- ============================================================================
-- 6. calendar_sync_items RLS 明文化（#277）
-- ============================================================================
DO $$
DECLARE
  v_pol record;
BEGIN
  IF to_regclass('public.calendar_sync_items') IS NOT NULL THEN
    FOR v_pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'calendar_sync_items'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.calendar_sync_items', v_pol.policyname);
    END LOOP;

    CREATE POLICY calendar_sync_items_select_member ON public.calendar_sync_items
      FOR SELECT TO authenticated
      USING (public.is_active_approved_member());

    CREATE POLICY calendar_sync_items_insert_advisor ON public.calendar_sync_items
      FOR INSERT TO authenticated
      WITH CHECK (public.is_advisor());

    CREATE POLICY calendar_sync_items_update_advisor ON public.calendar_sync_items
      FOR UPDATE TO authenticated
      USING (public.is_advisor())
      WITH CHECK (public.is_advisor());

    CREATE POLICY calendar_sync_items_delete_advisor ON public.calendar_sync_items
      FOR DELETE TO authenticated
      USING (public.is_advisor());
  END IF;
END $$;

-- ============================================================================
-- 7. venues FK ON DELETE SET NULL 制約保証（#293）
-- ============================================================================
DO $$
DECLARE
  v_tbl text;
  v_con record;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY['choir_events', 'daily_plans', 'memos'] LOOP
    IF to_regclass('public.' || v_tbl) IS NOT NULL
       AND EXISTS (
         SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = v_tbl AND column_name = 'venue_id'
       ) THEN
      FOR v_con IN
        SELECT c.conname, c.confdeltype
        FROM pg_constraint c
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
        WHERE c.contype = 'f'
          AND c.conrelid = ('public.' || v_tbl)::regclass
          AND c.confrelid = 'public.venues'::regclass
          AND a.attname = 'venue_id'
      LOOP
        IF v_con.confdeltype <> 'n' THEN
          EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', v_tbl, v_con.conname);
          EXECUTE format(
            'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (venue_id) REFERENCES public.venues(id) ON DELETE SET NULL',
            v_tbl, v_tbl || '_venue_id_fkey'
          );
        END IF;
      END LOOP;

      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint c
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
        WHERE c.contype = 'f'
          AND c.conrelid = ('public.' || v_tbl)::regclass
          AND c.confrelid = 'public.venues'::regclass
          AND a.attname = 'venue_id'
      ) THEN
        EXECUTE format(
          'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (venue_id) REFERENCES public.venues(id) ON DELETE SET NULL',
          v_tbl, v_tbl || '_venue_id_fkey'
        );
      END IF;
    END IF;
  END LOOP;
END $$;
