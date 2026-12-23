-- ============================================================================
-- ChoirLog × Muse 連携 第1段階マイグレーション（docs/migration_muse_v1.sql）
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 内容:
--   1. muse_tokens / muse_requests / muse_suggestions / muse_api_logs 作成
--   2. memos (muse_category, muse_classified_at) / tasks (source_suggestion_id, part, created_by_mode) 拡張
--   3. 顧問専用RLS & トークン発行・失効・依頼再試行RPC
-- 再実行可能（冪等）
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ----------------------------------------------------------------------------
-- 1. muse_tokens（Muse APIトークン管理：ハッシュのみ保存）
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.muse_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL DEFAULT 'Muse',
  token_prefix text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  scopes text[] NOT NULL DEFAULT ARRAY[
    'requests:read',
    'requests:write',
    'posts:read',
    'context:read',
    'suggestions:write'
  ]::text[],
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS muse_tokens_active_idx
  ON public.muse_tokens (created_at DESC)
  WHERE revoked_at IS NULL;

-- ----------------------------------------------------------------------------
-- 2. muse_requests（汎用依頼キュー）
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.muse_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type text NOT NULL CHECK (type IN ('classify_posts')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'done', 'failed', 'cancelled')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  result jsonb,
  error text,
  requested_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  idempotency_key text NOT NULL UNIQUE
);

CREATE INDEX IF NOT EXISTS muse_requests_status_created_idx
  ON public.muse_requests (status, created_at ASC);

-- ----------------------------------------------------------------------------
-- 3. muse_suggestions（Museからの分類・課題候補）
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.muse_suggestions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.muse_requests(id) ON DELETE CASCADE,
  post_id text REFERENCES public.memos(id) ON DELETE SET NULL,
  category text NOT NULL CHECK (category IN (
    'practice_report',
    'insight',
    'personal_practice',
    'song_question',
    'part_question',
    'music_talk',
    'daily',
    'gratitude',
    'notice',
    'other'
  )),
  confidence double precision NOT NULL CHECK (confidence >= 0.0 AND confidence <= 1.0),
  is_task_candidate boolean NOT NULL DEFAULT false,
  task_title text,
  task_detail text,
  song_id text REFERENCES public.songs(id) ON DELETE SET NULL,
  part text,
  rationale text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review', 'approved', 'edited', 'rejected')),
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS muse_suggestions_req_post_uidx
  ON public.muse_suggestions (request_id, post_id)
  WHERE post_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS muse_suggestions_status_created_idx
  ON public.muse_suggestions (status, created_at DESC);

CREATE INDEX IF NOT EXISTS muse_suggestions_request_idx
  ON public.muse_suggestions (request_id);

-- ----------------------------------------------------------------------------
-- 4. muse_api_logs（監査ログ＋レート制限カウント）
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.muse_api_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  token_id uuid REFERENCES public.muse_tokens(id) ON DELETE SET NULL,
  method text NOT NULL,
  endpoint text NOT NULL,
  status_code integer NOT NULL,
  error_code text,
  ip_address text,
  duration_ms integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS muse_api_logs_token_created_idx
  ON public.muse_api_logs (token_id, created_at DESC);

CREATE INDEX IF NOT EXISTS muse_api_logs_created_idx
  ON public.muse_api_logs (created_at DESC);

-- ----------------------------------------------------------------------------
-- 5. 既存テーブル拡張（memos / tasks）
-- ----------------------------------------------------------------------------
ALTER TABLE public.memos ADD COLUMN IF NOT EXISTS muse_category text;
ALTER TABLE public.memos ADD COLUMN IF NOT EXISTS muse_classified_at timestamptz;

CREATE INDEX IF NOT EXISTS memos_muse_unclassified_idx
  ON public.memos (created_at ASC)
  WHERE muse_classified_at IS NULL AND scope <> 'personal';

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS source_suggestion_id uuid REFERENCES public.muse_suggestions(id) ON DELETE SET NULL;
ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS part text;

CREATE INDEX IF NOT EXISTS tasks_source_suggestion_idx
  ON public.tasks (source_suggestion_id)
  WHERE source_suggestion_id IS NOT NULL;

-- tasks.created_by_mode の CHECK 制約に 'muse' を追加
DO $$
DECLARE
  v_con text;
BEGIN
  FOR v_con IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'tasks'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%created_by_mode%'
  LOOP
    EXECUTE format('ALTER TABLE public.tasks DROP CONSTRAINT IF EXISTS %I', v_con);
  END LOOP;
END $$;

ALTER TABLE public.tasks
  ADD CONSTRAINT tasks_created_by_mode_check
  CHECK (created_by_mode IN ('manual', 'cron', 'muse'));

-- ----------------------------------------------------------------------------
-- 6. RLS & 権限設定（最小権限：顧問のみアクセス可、APIはservice_role）
-- ----------------------------------------------------------------------------
ALTER TABLE public.muse_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.muse_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.muse_suggestions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.muse_api_logs ENABLE ROW LEVEL SECURITY;

-- muse_tokens: 顧問のみSELECT（作成・失効は専用RPC経由）
DROP POLICY IF EXISTS muse_tokens_advisor_select ON public.muse_tokens;
CREATE POLICY muse_tokens_advisor_select ON public.muse_tokens
  FOR SELECT TO authenticated
  USING (public.is_approved_member() AND public.is_advisor());

-- muse_requests: 顧問のみSELECT/INSERT/UPDATE
DROP POLICY IF EXISTS muse_requests_advisor_all ON public.muse_requests;
CREATE POLICY muse_requests_advisor_all ON public.muse_requests
  FOR ALL TO authenticated
  USING (public.is_approved_member() AND public.is_advisor())
  WITH CHECK (public.is_approved_member() AND public.is_advisor());

-- muse_suggestions: 顧問のみSELECT/UPDATE（作成はEdge Function service_roleのみ）
DROP POLICY IF EXISTS muse_suggestions_advisor_select ON public.muse_suggestions;
DROP POLICY IF EXISTS muse_suggestions_advisor_update ON public.muse_suggestions;
CREATE POLICY muse_suggestions_advisor_select ON public.muse_suggestions
  FOR SELECT TO authenticated
  USING (public.is_approved_member() AND public.is_advisor());
CREATE POLICY muse_suggestions_advisor_update ON public.muse_suggestions
  FOR UPDATE TO authenticated
  USING (public.is_approved_member() AND public.is_advisor())
  WITH CHECK (public.is_approved_member() AND public.is_advisor());

-- muse_api_logs: 顧問のみSELECT
DROP POLICY IF EXISTS muse_api_logs_advisor_select ON public.muse_api_logs;
CREATE POLICY muse_api_logs_advisor_select ON public.muse_api_logs
  FOR SELECT TO authenticated
  USING (public.is_approved_member() AND public.is_advisor());

REVOKE ALL ON public.muse_tokens, public.muse_requests, public.muse_suggestions, public.muse_api_logs FROM PUBLIC, anon;
GRANT SELECT ON public.muse_tokens, public.muse_api_logs TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.muse_requests TO authenticated;
GRANT SELECT, UPDATE ON public.muse_suggestions TO authenticated;
GRANT ALL ON public.muse_tokens, public.muse_requests, public.muse_suggestions, public.muse_api_logs TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.muse_api_logs_id_seq TO service_role;

-- ----------------------------------------------------------------------------
-- 7. 顧問専用RPC（トークン発行・失効・失敗依頼の再試行）
-- ----------------------------------------------------------------------------

-- 7-1. トークン発行（平文は戻り値として1回のみ返し、DBにはSHA-256ハッシュのみ保存）
CREATE OR REPLACE FUNCTION public.create_muse_token(p_name text DEFAULT 'Muse')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_raw text;
  v_hash text;
  v_prefix text;
  v_name text;
  v_row public.muse_tokens;
BEGIN
  IF NOT (public.is_approved_member() AND public.is_advisor()) THEN
    RAISE EXCEPTION 'advisor_only' USING ERRCODE = '42501';
  END IF;

  v_name := COALESCE(NULLIF(trim(p_name), ''), 'Muse');
  IF length(v_name) > 60 THEN
    v_name := left(v_name, 60);
  END IF;

  -- 32バイト以上のランダム値（muse_ + 64文字hex = 69文字）
  v_raw := 'muse_' || encode(extensions.gen_random_bytes(32), 'hex');
  v_hash := encode(extensions.digest(v_raw, 'sha256'), 'hex');
  v_prefix := left(v_raw, 13) || '...';

  INSERT INTO public.muse_tokens (name, token_prefix, token_hash, created_by)
  VALUES (v_name, v_prefix, v_hash, auth.uid())
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'name', v_row.name,
    'token_prefix', v_row.token_prefix,
    'scopes', v_row.scopes,
    'created_at', v_row.created_at,
    'token', v_raw
  );
END;
$$;

-- 7-2. トークン失効
CREATE OR REPLACE FUNCTION public.revoke_muse_token(p_token_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT (public.is_approved_member() AND public.is_advisor()) THEN
    RAISE EXCEPTION 'advisor_only' USING ERRCODE = '42501';
  END IF;

  UPDATE public.muse_tokens
  SET revoked_at = now(),
      revoked_by = auth.uid()
  WHERE id = p_token_id
    AND revoked_at IS NULL;

  RETURN FOUND;
END;
$$;

-- 7-3. 失敗依頼の再試行（failed -> pending）
CREATE OR REPLACE FUNCTION public.retry_muse_request(p_request_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT (public.is_approved_member() AND public.is_advisor()) THEN
    RAISE EXCEPTION 'advisor_only' USING ERRCODE = '42501';
  END IF;

  UPDATE public.muse_requests
  SET status = 'pending',
      error = NULL,
      processed_at = NULL,
      updated_at = now()
  WHERE id = p_request_id
    AND status = 'failed';

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.create_muse_token(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.revoke_muse_token(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.retry_muse_request(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_muse_token(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_muse_token(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.retry_muse_request(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
