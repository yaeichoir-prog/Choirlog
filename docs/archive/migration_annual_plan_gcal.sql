-- ============================================================================
-- ChoirLog Migration: 年間指導計画・Google Classroom/カレンダー連携 (v20.57)
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-22（冪等・再実行可能）
--
-- 【重要：適用順序】
--   1. 必ずフロントエンド公開（git push）より先に、Supabase SQL Editor で本SQLを実行してください。
--   2. 続けて Edge Function `google-sync` をデプロイしてください:
--      supabase functions deploy google-sync --no-verify-jwt
--   3. 最後にフロントエンド（GitHub Pages）を反映してください。
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. 年間指導計画テーブル（annual_teaching_plans）
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.annual_teaching_plans (
  fiscal_year integer PRIMARY KEY
    CONSTRAINT annual_teaching_plans_fy_check CHECK (fiscal_year BETWEEN 2000 AND 2100),
  club_name text NOT NULL DEFAULT '合唱部'::text,
  school_name text NOT NULL DEFAULT ''::text,
  advisor_names text NOT NULL DEFAULT ''::text,
  annual_goal text NOT NULL DEFAULT ''::text,
  activity_policy text NOT NULL DEFAULT ''::text,
  safety_guidance_note text NOT NULL DEFAULT ''::text,
  monthly_plans jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by text NOT NULL DEFAULT ''::text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.annual_teaching_plans ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 2. Googleカレンダー同期管理テーブル（calendar_sync_items）
--    - 同一予定の重複登録防止（id = calendar_id::gcal_event_id::target_date）
--    - カレンダー側の変更検知（sync_state = 'updated' + change_summary）
--    - カレンダー側の削除保留検知（sync_state = 'calendar_deleted'：勝手に消さない）
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.calendar_sync_items (
  id text PRIMARY KEY,
  calendar_id text NOT NULL DEFAULT ''::text,
  calendar_name text NOT NULL DEFAULT ''::text,
  classroom_id text NOT NULL DEFAULT ''::text,
  classroom_name text NOT NULL DEFAULT ''::text,
  gcal_event_id text NOT NULL,
  ical_uid text NOT NULL DEFAULT ''::text,
  target_date date NOT NULL,
  item_kind text NOT NULL DEFAULT 'practice'::text
    CONSTRAINT calendar_sync_items_kind_check CHECK (item_kind = ANY (ARRAY['practice'::text, 'event'::text, 'off'::text, 'other'::text])),
  summary text NOT NULL DEFAULT ''::text,
  description text NOT NULL DEFAULT ''::text,
  location text NOT NULL DEFAULT ''::text,
  start_time text NOT NULL DEFAULT ''::text,
  end_time text NOT NULL DEFAULT ''::text,
  is_all_day boolean NOT NULL DEFAULT false,
  gcal_updated_at text NOT NULL DEFAULT ''::text,
  content_hash text NOT NULL DEFAULT ''::text,
  sync_state text NOT NULL DEFAULT 'synced'::text
    CONSTRAINT calendar_sync_items_state_check CHECK (sync_state = ANY (ARRAY['synced'::text, 'updated'::text, 'calendar_deleted'::text, 'ignored'::text, 'unlinked'::text])),
  change_summary text NOT NULL DEFAULT ''::text,
  prev_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  linked_plan_date date,
  linked_event_id text NOT NULL DEFAULT ''::text,
  last_seen_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_calendar_sync_items_target_date
  ON public.calendar_sync_items USING btree (target_date);

CREATE INDEX IF NOT EXISTS idx_calendar_sync_items_cal_date
  ON public.calendar_sync_items USING btree (calendar_id, target_date);

CREATE INDEX IF NOT EXISTS idx_calendar_sync_items_attention
  ON public.calendar_sync_items USING btree (sync_state, target_date)
  WHERE sync_state = ANY (ARRAY['updated'::text, 'calendar_deleted'::text]);

ALTER TABLE public.calendar_sync_items ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 3. テーブル権限（Data API 公開ロールへの明示的 GRANT）
-- ----------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON public.annual_teaching_plans TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.calendar_sync_items TO authenticated;
GRANT ALL ON public.annual_teaching_plans TO service_role;
GRANT ALL ON public.calendar_sync_items TO service_role;
REVOKE ALL ON public.annual_teaching_plans FROM anon;
REVOKE ALL ON public.calendar_sync_items FROM anon;

-- ----------------------------------------------------------------------------
-- 4. RLS ポリシー（各操作1ポリシーに統一し Multiple Permissive Policies を防止）
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS annual_teaching_plans_select ON public.annual_teaching_plans;
CREATE POLICY annual_teaching_plans_select
  ON public.annual_teaching_plans
  FOR SELECT
  TO authenticated
  USING (public.is_approved_member());

DROP POLICY IF EXISTS annual_teaching_plans_insert ON public.annual_teaching_plans;
CREATE POLICY annual_teaching_plans_insert
  ON public.annual_teaching_plans
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_advisor_or_external_staff()
    OR public.can_manage_admin_tasks()
  );

DROP POLICY IF EXISTS annual_teaching_plans_update ON public.annual_teaching_plans;
CREATE POLICY annual_teaching_plans_update
  ON public.annual_teaching_plans
  FOR UPDATE
  TO authenticated
  USING (
    public.is_advisor_or_external_staff()
    OR public.can_manage_admin_tasks()
  )
  WITH CHECK (
    public.is_advisor_or_external_staff()
    OR public.can_manage_admin_tasks()
  );

DROP POLICY IF EXISTS annual_teaching_plans_delete ON public.annual_teaching_plans;
CREATE POLICY annual_teaching_plans_delete
  ON public.annual_teaching_plans
  FOR DELETE
  TO authenticated
  USING (
    public.is_advisor_or_external_staff()
    OR public.can_manage_admin_tasks()
  );

DROP POLICY IF EXISTS calendar_sync_items_select ON public.calendar_sync_items;
CREATE POLICY calendar_sync_items_select
  ON public.calendar_sync_items
  FOR SELECT
  TO authenticated
  USING (public.is_approved_member());

DROP POLICY IF EXISTS calendar_sync_items_insert ON public.calendar_sync_items;
CREATE POLICY calendar_sync_items_insert
  ON public.calendar_sync_items
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_advisor_or_external_staff()
    OR public.can_manage_admin_tasks()
  );

DROP POLICY IF EXISTS calendar_sync_items_update ON public.calendar_sync_items;
CREATE POLICY calendar_sync_items_update
  ON public.calendar_sync_items
  FOR UPDATE
  TO authenticated
  USING (
    public.is_advisor_or_external_staff()
    OR public.can_manage_admin_tasks()
  )
  WITH CHECK (
    public.is_advisor_or_external_staff()
    OR public.can_manage_admin_tasks()
  );

DROP POLICY IF EXISTS calendar_sync_items_delete ON public.calendar_sync_items;
CREATE POLICY calendar_sync_items_delete
  ON public.calendar_sync_items
  FOR DELETE
  TO authenticated
  USING (
    public.is_advisor_or_external_staff()
    OR public.can_manage_admin_tasks()
  );

-- ----------------------------------------------------------------------------
-- 5. Realtime Publication 登録（冪等）
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY['annual_teaching_plans', 'calendar_sync_items']
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = v_tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tbl);
    END IF;
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 6. 初期候補設定（app_meta.google_sync_config：既存値があれば保持）
--    初期候補:
--      Classroom: 「R.8年度 合唱部」
--      Googleカレンダー: 「R.8年度　合唱部 2026」
-- ----------------------------------------------------------------------------
INSERT INTO public.app_meta (key, value, updated_at)
VALUES (
  'google_sync_config',
  jsonb_build_object(
    'classroomName', 'R.8年度 合唱部',
    'classroomId', '',
    'calendarName', 'R.8年度　合唱部 2026',
    'calendarId', '',
    'autoSyncOnOpen', true,
    'syncRangePastDays', 90,
    'syncRangeFutureDays', 370,
    'bridgeConfigured', false,
    'lastSyncedAt', '',
    'lastSyncSummary', jsonb_build_object()
  ),
  now()
)
ON CONFLICT (key) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 7. Google連携 認証情報の秘匿保存 RPC（顧問専用：app_secrets へ保管し画面・クライアントへ一切返さない）
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_google_sync_credentials(
  p_bridge_url text DEFAULT ''::text,
  p_bridge_token text DEFAULT ''::text,
  p_clear boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_url text := btrim(COALESCE(p_bridge_url, ''));
  v_tok text := btrim(COALESCE(p_bridge_token, ''));
  v_existing_url text := '';
  v_existing_tok text := '';
  v_configured boolean := false;
  v_sync_mode text := '';
  v_meta jsonb;
BEGIN
  IF v_uid IS NULL OR NOT (public.is_active_approved_member() AND public.is_advisor()) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Google連携の認証設定は顧問専用です');
  END IF;

  IF COALESCE(p_clear, false) THEN
    DELETE FROM public.app_secrets
    WHERE key IN ('google_sync_bridge_url', 'google_sync_bridge_token');
    v_configured := false;
    v_sync_mode := '';
  ELSE
    IF v_url = '__PUSH_MODE__' THEN
      DELETE FROM public.app_secrets
      WHERE key = 'google_sync_bridge_url';
      v_url := '';
    ELSIF v_url <> '' THEN
      IF v_url !~* '^https://script\.google\.com/macros/s/[A-Za-z0-9_-]+/exec(\?.*)?$' THEN
        RETURN jsonb_build_object(
          'ok', false,
          'error', 'GASウェブアプリURL（https://script.google.com/macros/s/.../exec）の形式で入力してください'
        );
      END IF;
      INSERT INTO public.app_secrets (key, value, updated_at)
      VALUES ('google_sync_bridge_url', v_url, now())
      ON CONFLICT (key) DO UPDATE
        SET value = EXCLUDED.value,
            updated_at = now();
    END IF;

    IF v_tok <> '' THEN
      IF char_length(v_tok) < 12 THEN
        RETURN jsonb_build_object(
          'ok', false,
          'error', 'セキュリティ保護のため、シークレットトークンは12文字以上で設定してください'
        );
      END IF;
      INSERT INTO public.app_secrets (key, value, updated_at)
      VALUES ('google_sync_bridge_token', v_tok, now())
      ON CONFLICT (key) DO UPDATE
        SET value = EXCLUDED.value,
            updated_at = now();
    END IF;

    SELECT COALESCE(value, '') INTO v_existing_url
    FROM public.app_secrets
    WHERE key = 'google_sync_bridge_url';

    SELECT COALESCE(value, '') INTO v_existing_tok
    FROM public.app_secrets
    WHERE key = 'google_sync_bridge_token';

    IF btrim(COALESCE(v_existing_url, '')) <> '' THEN
      v_configured := true;
      v_sync_mode := 'pull';
    ELSIF btrim(COALESCE(v_existing_tok, '')) <> '' THEN
      v_configured := true;
      v_sync_mode := 'push';
    ELSE
      RETURN jsonb_build_object('ok', false, 'error', 'シークレットトークン（12文字以上）を入力してください');
    END IF;
  END IF;

  SELECT COALESCE(value, '{}'::jsonb) INTO v_meta
  FROM public.app_meta
  WHERE key = 'google_sync_config';

  IF v_meta IS NULL OR jsonb_typeof(v_meta) <> 'object' THEN
    v_meta := jsonb_build_object(
      'classroomName', 'R.8年度 合唱部',
      'classroomId', '',
      'calendarName', 'R.8年度　合唱部 2026',
      'calendarId', '',
      'autoSyncOnOpen', true,
      'syncRangePastDays', 90,
      'syncRangeFutureDays', 370
    );
  END IF;

  v_meta := v_meta || jsonb_build_object(
    'bridgeConfigured', v_configured,
    'syncMode', v_sync_mode
  );

  INSERT INTO public.app_meta (key, value, updated_at)
  VALUES ('google_sync_config', v_meta, now())
  ON CONFLICT (key) DO UPDATE
    SET value = EXCLUDED.value,
        updated_at = now();

  -- 認証情報（URL・トークン）はレスポンスに一切含めない
  RETURN jsonb_build_object('ok', true, 'bridgeConfigured', v_configured, 'syncMode', v_sync_mode);
END;
$function$;

REVOKE ALL ON FUNCTION public.set_google_sync_credentials(text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_google_sync_credentials(text, text, boolean) TO authenticated;

-- ----------------------------------------------------------------------------
-- 8. Google Classroom / カレンダー連携先設定の保存 RPC（認証状態フラグはサーバー真値を維持）
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_google_sync_config(p_config jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_prev jsonb;
  v_has_url boolean := false;
  v_has_tok boolean := false;
  v_has_secret boolean := false;
  v_sync_mode text := '';
  v_past integer;
  v_future integer;
  v_next jsonb;
BEGIN
  IF v_uid IS NULL OR NOT (
    public.is_active_approved_member()
    AND (public.is_advisor_or_external_staff() OR public.can_manage_admin_tasks())
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', '連携設定を保存する権限がありません');
  END IF;

  IF p_config IS NULL OR jsonb_typeof(p_config) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'error', '設定データの形式が不正です');
  END IF;

  SELECT COALESCE(value, '{}'::jsonb) INTO v_prev
  FROM public.app_meta
  WHERE key = 'google_sync_config';

  IF v_prev IS NULL OR jsonb_typeof(v_prev) <> 'object' THEN
    v_prev := '{}'::jsonb;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.app_secrets
    WHERE key = 'google_sync_bridge_url'
      AND btrim(value) <> ''
  ) INTO v_has_url;

  SELECT EXISTS (
    SELECT 1 FROM public.app_secrets
    WHERE key = 'google_sync_bridge_token'
      AND btrim(value) <> ''
  ) INTO v_has_tok;

  v_has_secret := (v_has_url OR v_has_tok);
  v_sync_mode := CASE
    WHEN v_has_url THEN 'pull'
    WHEN v_has_tok THEN 'push'
    ELSE ''
  END;

  v_past := LEAST(730, GREATEST(7, COALESCE((p_config ->> 'syncRangePastDays')::integer, (v_prev ->> 'syncRangePastDays')::integer, 90)));
  v_future := LEAST(730, GREATEST(30, COALESCE((p_config ->> 'syncRangeFutureDays')::integer, (v_prev ->> 'syncRangeFutureDays')::integer, 370)));

  v_next := v_prev || jsonb_build_object(
    'classroomName', btrim(COALESCE(p_config ->> 'classroomName', v_prev ->> 'classroomName', 'R.8年度 合唱部')),
    'classroomId', btrim(COALESCE(p_config ->> 'classroomId', v_prev ->> 'classroomId', '')),
    'calendarName', btrim(COALESCE(p_config ->> 'calendarName', v_prev ->> 'calendarName', 'R.8年度　合唱部 2026')),
    'calendarId', btrim(COALESCE(p_config ->> 'calendarId', v_prev ->> 'calendarId', '')),
    'autoSyncOnOpen', COALESCE((p_config ->> 'autoSyncOnOpen')::boolean, (v_prev ->> 'autoSyncOnOpen')::boolean, true),
    'syncRangePastDays', v_past,
    'syncRangeFutureDays', v_future,
    'bridgeConfigured', v_has_secret,
    'syncMode', v_sync_mode
  );

  INSERT INTO public.app_meta (key, value, updated_at)
  VALUES ('google_sync_config', v_next, now())
  ON CONFLICT (key) DO UPDATE
    SET value = EXCLUDED.value,
        updated_at = now();

  RETURN jsonb_build_object('ok', true, 'config', v_next);
END;
$function$;

REVOKE ALL ON FUNCTION public.save_google_sync_config(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_google_sync_config(jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
