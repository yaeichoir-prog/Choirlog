-- ============================================================================
-- ChoirLog v20.165: 会計ブック種別拡張（生徒会費（大会登録補助費））
--   1. public.accounting_books の book_type CHECK 制約を更新（既存10種＋新規1種）
--   2. PostgREST スキーマキャッシュ再読込
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2027-01-01（冪等・再実行可能・非破壊）
-- ============================================================================

DO $$
DECLARE
  v_con record;
BEGIN
  IF to_regclass('public.accounting_books') IS NULL THEN
    RAISE NOTICE 'public.accounting_books が存在しないためスキップします';
    RETURN;
  END IF;

  -- book_type カラムを参照する既存の CHECK 制約を安全に削除（制約名差異に両対応）
  FOR v_con IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'accounting_books'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%book_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.accounting_books DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;

  ALTER TABLE public.accounting_books
    ADD CONSTRAINT accounting_books_book_type_check
    CHECK (book_type IN (
      'general',
      'parents',
      'student_council',
      'student_council_lecturer',
      'student_council_concert',
      'student_council_competition',
      'student_council_prefectural',
      'cultural_festival',
      'special_event',
      'agency_deposit',
      'school_budget'
    ));
END $$;

NOTIFY pgrst, 'reload schema';
