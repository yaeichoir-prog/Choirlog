-- ============================================================================
-- ChoirLog Migration: 学校Googleアカウント用 GAS Push連携モード対応 (v20.58)
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-22（冪等・再実行可能）
--
-- 【概要】
--   教育委員会・学校の Google Workspace 制限により GAS ウェブアプリの外部公開（全員）や
--   外部Gmailへのカレンダー詳細共有が制限されている環境に対応するため、
--   ウェブアプリURLを発行せず「シークレットトークンのみ」を秘匿登録し、
--   学校GASの時間主導型トリガーから Edge Function `google-sync` へ安全にPush送信できる
--   Push連携モード（syncMode = 'push'）を追加します。
--
-- 【適用順序】
--   1. Supabase SQL Editor で本SQLを実行
--   2. Edge Function を再デプロイ: supabase functions deploy google-sync --no-verify-jwt
--   3. フロントエンド（GitHub Pages）反映 & 学校GASへスクリプト設定
-- ============================================================================

-- 1. Google連携 認証情報の秘匿保存 RPC 更新（Pull方式 / 学校GAS Push方式 両対応）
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
  RETURN jsonb_build_object(
    'ok', true,
    'bridgeConfigured', v_configured,
    'syncMode', v_sync_mode
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.set_google_sync_credentials(text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_google_sync_credentials(text, text, boolean) TO authenticated;

-- 2. Google Classroom / カレンダー連携先設定の保存 RPC 更新（syncMode 真値維持）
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
