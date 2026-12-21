-- ============================================================================
-- ChoirLog Migration: 本番形式（コンクール / 合唱祭 / 定期演奏会・コンサート）
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-21（前方互換・冪等実行可能）
-- 内容:
--   1. choir_events.event_type カラム追加（competition / festival / concert）
--   2. 既存イベントの名称・series_key に基づく初期自動分類（未設定行のみ）
--   3. PostgREST スキーマキャッシュ再読込
-- ============================================================================

ALTER TABLE public.choir_events
  ADD COLUMN IF NOT EXISTS event_type text;

ALTER TABLE public.choir_events
  DROP CONSTRAINT IF EXISTS choir_events_event_type_check;

ALTER TABLE public.choir_events
  ADD CONSTRAINT choir_events_event_type_check
  CHECK (event_type IS NULL OR event_type = ANY (ARRAY['competition'::text, 'festival'::text, 'concert'::text]));

-- 既存本番の初期自動分類（すでに明示設定されている行は変更しない）
UPDATE public.choir_events
SET event_type = CASE
  WHEN COALESCE(name, '') || ' ' || COALESCE(series_key, '') ~* '(コンクール|コンテスト|高文連|Nコン|アンサンブル|大会|予選|本選)'
    THEN 'competition'
  WHEN COALESCE(name, '') || ' ' || COALESCE(series_key, '') ~* '(合唱祭|フェスティバル|フェス|講評|音楽祭|交流会)'
    THEN 'festival'
  ELSE 'concert'
END
WHERE event_type IS NULL;

NOTIFY pgrst, 'reload schema';
