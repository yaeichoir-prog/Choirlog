-- ============================================================================
-- ChoirLog v20.19 (Phase 4) マイグレーションSQL
-- ⑭ メンバー誕生日記録（月・日のみ、年不要）
-- ============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS birth_month smallint,
  ADD COLUMN IF NOT EXISTS birth_day smallint;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'profiles_birth_month_check'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_birth_month_check
      CHECK (birth_month IS NULL OR (birth_month BETWEEN 1 AND 12));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'profiles_birth_day_check'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_birth_day_check
      CHECK (birth_day IS NULL OR (birth_day BETWEEN 1 AND 31));
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
