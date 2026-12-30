-- ============================================================================
-- ChoirLog v20.131: 講師マスタ・カレンダー記号連携（profiles.calendar_mark / lecturer_profiles）
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-30（冪等・再実行可能・非破壊）
-- ============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS calendar_mark text;

ALTER TABLE public.advisor_office_settings
  ADD COLUMN IF NOT EXISTS lecturer_profiles jsonb NOT NULL DEFAULT '[]'::jsonb;

DO $$
BEGIN
  IF to_regclass('public.calendar_outbox') IS NOT NULL THEN
    ALTER TABLE public.calendar_outbox
      DROP CONSTRAINT IF EXISTS calendar_outbox_kind_check;
    ALTER TABLE public.calendar_outbox
      ADD CONSTRAINT calendar_outbox_kind_check
      CHECK (entity_kind = ANY (ARRAY['plan'::text, 'event'::text, 'lecturer'::text]));
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
