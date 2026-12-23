-- ============================================================================
-- ChoirLog Migration v20.65 (Phase 4-1 Foundation):
--   合言葉bcryptハッシュ化・試行ロック・監査ログ（#26）、通知既読分離・宛先取得・Push警告（#39）、
--   提出必須タスク限定の顧問確認通知（#6）、Museトークン期限・claimリース・ログ保持（#40）、
--   本番日変更時の構造化オフセット一括同期RPC（#43）
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-23（冪等・再実行可能 / DB先行適用互換）
--
-- 前提: docs/migration_phase3_4_member_tasks_v20_64.sql の後に実行してください。
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ============================================================================
-- 1. [#26] 合言葉ブルートフォース防止ロック・セキュリティ監査ログ・bcryptハッシュ化
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.passcode_attempt_locks (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  fail_count integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.passcode_attempt_locks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.passcode_attempt_locks FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.passcode_attempt_locks TO service_role;

CREATE TABLE IF NOT EXISTS public.security_audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  target_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS security_audit_logs_created_idx
  ON public.security_audit_logs (created_at DESC);

ALTER TABLE public.security_audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.security_audit_logs FROM PUBLIC, anon;
GRANT SELECT ON public.security_audit_logs TO authenticated;
GRANT ALL ON public.security_audit_logs TO service_role;

DROP POLICY IF EXISTS security_audit_logs_advisor_select ON public.security_audit_logs;
CREATE POLICY security_audit_logs_advisor_select ON public.security_audit_logs
  FOR SELECT TO authenticated
  USING (public.is_approved_member() AND public.is_advisor());

-- 既存の平文合言葉を bcrypt ハッシュへ自動移行し、平文キーを削除（冪等）
DO $$
DECLARE
  v_rec record;
  v_hash_key text;
  v_hint_key text;
  v_existing_hash text;
  v_clean text;
BEGIN
  FOR v_rec IN
    SELECT key, value
    FROM public.app_secrets
    WHERE key IN ('member_passcode', 'staff_passcode', 'advisor_passcode')
  LOOP
    v_clean := btrim(COALESCE(v_rec.value, ''));
    IF v_clean <> '' THEN
      v_hash_key := v_rec.key || '_hash';
      v_hint_key := v_rec.key || '_hint';
      SELECT value INTO v_existing_hash FROM public.app_secrets WHERE key = v_hash_key;
      IF COALESCE(btrim(v_existing_hash), '') = '' THEN
        INSERT INTO public.app_secrets (key, value, updated_at)
        VALUES (v_hash_key, extensions.crypt(v_clean, extensions.gen_salt('bf', 10)), now())
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();

        INSERT INTO public.app_secrets (key, value, updated_at)
        VALUES (v_hint_key, char_length(v_clean)::text || '文字', now())
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
      END IF;
    END IF;
    DELETE FROM public.app_secrets WHERE key = v_rec.key;
  END LOOP;
END $$;

-- 内部専用：bcryptハッシュ（または未移行平文フォールバック）検証ヘルパー
CREATE OR REPLACE FUNCTION public.private_verify_passcode_hash(
  p_input text,
  p_hash_key text,
  p_legacy_key text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_in text := btrim(COALESCE(p_input, ''));
  v_hash text;
  v_plain text;
BEGIN
  IF v_in = '' THEN
    RETURN false;
  END IF;

  SELECT value INTO v_hash FROM public.app_secrets WHERE key = p_hash_key;
  IF COALESCE(btrim(v_hash), '') <> '' THEN
    RETURN extensions.crypt(v_in, v_hash) = v_hash;
  END IF;

  IF p_legacy_key IS NOT NULL THEN
    SELECT value INTO v_plain FROM public.app_secrets WHERE key = p_legacy_key;
    IF COALESCE(btrim(v_plain), '') <> '' THEN
      RETURN v_in = btrim(v_plain);
    END IF;
  END IF;

  RETURN false;
END;
$function$;

REVOKE ALL ON FUNCTION public.private_verify_passcode_hash(text, text, text) FROM PUBLIC, anon, authenticated;

-- 1-2. activate_member_profile（bcrypt照合・5回失敗15分ロック・エラー共通化・監査ログ）
CREATE OR REPLACE FUNCTION public.activate_member_profile(
  p_passcode text,
  p_nickname text DEFAULT NULL::text,
  p_part text DEFAULT NULL::text,
  p_cohort integer DEFAULT NULL::integer,
  p_role text DEFAULT 'member'::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_email text;
  v_lock public.passcode_attempt_locks%ROWTYPE;
  v_next_fails integer;
  v_final_role text := NULL;
  v_default_nick text;
  v_is_staff_no_cohort boolean;
  v_existing public.profiles%ROWTYPE;
  v_common_err constant text := '合言葉（または選択した登録区分）が一致しません';
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ログイン状態を確認できません');
  END IF;

  SELECT * INTO v_existing FROM public.profiles WHERE id = v_uid;
  IF v_existing.id IS NOT NULL THEN
    IF COALESCE(v_existing.member_status, 'active') = 'retired' THEN
      RETURN jsonb_build_object('ok', false, 'error', '引退・退部済みアカウントのため再有効化できません。顧問の先生へ連絡してください');
    END IF;
    IF v_existing.is_approved = TRUE THEN
      RETURN jsonb_build_object('ok', false, 'error', '既に有効化済みのアカウントです。役職・期生の変更は名簿管理またはプロフィール画面から行ってください');
    END IF;
    RETURN jsonb_build_object('ok', false, 'error', 'このアカウントの承認状態は顧問の先生へご確認ください');
  END IF;

  -- ブルートフォース試行ロック判定（5回連続失敗で15分ロック）
  SELECT * INTO v_lock FROM public.passcode_attempt_locks WHERE user_id = v_uid FOR UPDATE;
  IF FOUND AND v_lock.locked_until IS NOT NULL AND v_lock.locked_until > now() THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', '合言葉の入力失敗が続いたため一時ロックされています。15分ほど待ってから再度お試しください'
    );
  END IF;

  IF public.private_verify_passcode_hash(p_passcode, 'advisor_passcode_hash', 'advisor_passcode') THEN
    IF p_role IN ('trainer', 'accompanist') THEN
      v_final_role := p_role;
    ELSE
      v_final_role := 'advisor';
    END IF;
  ELSIF public.private_verify_passcode_hash(p_passcode, 'staff_passcode_hash', 'staff_passcode') THEN
    IF p_role IN ('trainer', 'accompanist') THEN
      v_final_role := p_role;
    END IF;
  ELSIF public.private_verify_passcode_hash(p_passcode, 'member_passcode_hash', 'member_passcode') THEN
    IF p_role NOT IN ('advisor', 'trainer', 'accompanist') THEN
      v_final_role := 'member';
    END IF;
  END IF;

  IF v_final_role IS NULL THEN
    v_next_fails := CASE
      WHEN v_lock.user_id IS NOT NULL AND (v_lock.locked_until IS NULL OR v_lock.locked_until <= now())
        THEN CASE WHEN v_lock.locked_until IS NOT NULL AND v_lock.locked_until <= now() THEN 1 ELSE v_lock.fail_count + 1 END
      ELSE 1
    END;

    INSERT INTO public.passcode_attempt_locks (user_id, fail_count, locked_until, updated_at)
    VALUES (
      v_uid,
      v_next_fails,
      CASE WHEN v_next_fails >= 5 THEN now() + interval '15 minutes' ELSE NULL END,
      now()
    )
    ON CONFLICT (user_id) DO UPDATE SET
      fail_count = EXCLUDED.fail_count,
      locked_until = EXCLUDED.locked_until,
      updated_at = now();

    IF v_next_fails >= 5 THEN
      INSERT INTO public.security_audit_logs (actor_id, action, target_user_id, meta)
      VALUES (v_uid, 'passcode_lockout', v_uid, jsonb_build_object('requested_role', COALESCE(p_role, 'member'), 'fail_count', v_next_fails));
    END IF;

    RETURN jsonb_build_object('ok', false, 'error', v_common_err);
  END IF;

  DELETE FROM public.passcode_attempt_locks WHERE user_id = v_uid;

  v_email := COALESCE(auth.jwt() ->> 'email', '');
  v_default_nick := CASE v_final_role
    WHEN 'advisor' THEN '顧問'
    WHEN 'trainer' THEN 'ボイストレーナー'
    WHEN 'accompanist' THEN '伴奏者'
    ELSE '部員'
  END;

  v_is_staff_no_cohort := (v_final_role IN ('advisor', 'trainer', 'accompanist'));

  INSERT INTO public.profiles (id, email, nickname, part, cohort, role, member_status, is_approved, updated_at)
  VALUES (
    v_uid,
    COALESCE(v_email, ''),
    COALESCE(NULLIF(TRIM(p_nickname), ''), v_default_nick),
    CASE WHEN v_is_staff_no_cohort THEN '' ELSE COALESCE(NULLIF(TRIM(p_part), ''), '') END,
    CASE WHEN v_is_staff_no_cohort THEN NULL ELSE p_cohort END,
    v_final_role,
    'active',
    TRUE,
    NOW()
  );

  INSERT INTO public.security_audit_logs (actor_id, action, target_user_id, meta)
  VALUES (v_uid, 'activate_member_profile', v_uid, jsonb_build_object('assigned_role', v_final_role));

  SELECT * INTO v_existing FROM public.profiles WHERE id = v_uid;

  RETURN jsonb_build_object(
    'ok', true,
    'profile', to_jsonb(v_existing)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.activate_member_profile(text, text, text, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_member_profile(text, text, text, integer, text) TO authenticated;

-- 1-3. manage_passcodes_for_advisor（平文返却廃止・部分更新＆bcryptハッシュ保存・長さ強化・監査ログ）
CREATE OR REPLACE FUNCTION public.manage_passcodes_for_advisor(
  p_mode text DEFAULT 'get'::text,
  p_member_code text DEFAULT NULL::text,
  p_staff_code text DEFAULT NULL::text,
  p_advisor_code text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_mem_in text := btrim(COALESCE(p_member_code, ''));
  v_stf_in text := btrim(COALESCE(p_staff_code, ''));
  v_adv_in text := btrim(COALESCE(p_advisor_code, ''));
  v_mem_hash text;
  v_stf_hash text;
  v_adv_hash text;
  v_mem_hint text;
  v_stf_hint text;
  v_adv_hint text;
  v_updated_keys text[] := ARRAY[]::text[];
BEGIN
  IF v_uid IS NULL OR NOT public.is_advisor() THEN
    RETURN jsonb_build_object('ok', false, 'error', '合言葉の確認・変更は顧問専用です');
  END IF;

  SELECT value INTO v_mem_hash FROM public.app_secrets WHERE key = 'member_passcode_hash';
  SELECT value INTO v_stf_hash FROM public.app_secrets WHERE key = 'staff_passcode_hash';
  SELECT value INTO v_adv_hash FROM public.app_secrets WHERE key = 'advisor_passcode_hash';

  IF p_mode = 'set' THEN
    IF v_mem_in = '' AND v_stf_in = '' AND v_adv_in = '' THEN
      RETURN jsonb_build_object('ok', false, 'error', '変更する合言葉・パスコードを1つ以上入力してください');
    END IF;

    IF v_mem_in <> '' AND char_length(v_mem_in) < 6 THEN
      RETURN jsonb_build_object('ok', false, 'error', '部員用合言葉は6文字以上で設定してください');
    END IF;
    IF v_stf_in <> '' AND char_length(v_stf_in) < 8 THEN
      RETURN jsonb_build_object('ok', false, 'error', '指導・伴奏スタッフ用合言葉は8文字以上で設定してください');
    END IF;
    IF v_adv_in <> '' AND char_length(v_adv_in) < 8 THEN
      RETURN jsonb_build_object('ok', false, 'error', '顧問専用パスワードは8文字以上で設定してください');
    END IF;

    -- 新規入力同士および既存他区分ハッシュとの重複チェック
    IF (v_mem_in <> '' AND v_stf_in <> '' AND v_mem_in = v_stf_in)
       OR (v_mem_in <> '' AND v_adv_in <> '' AND v_mem_in = v_adv_in)
       OR (v_stf_in <> '' AND v_adv_in <> '' AND v_stf_in = v_adv_in)
       OR (v_mem_in <> '' AND v_stf_in = '' AND COALESCE(v_stf_hash, '') <> '' AND extensions.crypt(v_mem_in, v_stf_hash) = v_stf_hash)
       OR (v_mem_in <> '' AND v_adv_in = '' AND COALESCE(v_adv_hash, '') <> '' AND extensions.crypt(v_mem_in, v_adv_hash) = v_adv_hash)
       OR (v_stf_in <> '' AND v_mem_in = '' AND COALESCE(v_mem_hash, '') <> '' AND extensions.crypt(v_stf_in, v_mem_hash) = v_mem_hash)
       OR (v_stf_in <> '' AND v_adv_in = '' AND COALESCE(v_adv_hash, '') <> '' AND extensions.crypt(v_stf_in, v_adv_hash) = v_adv_hash)
       OR (v_adv_in <> '' AND v_mem_in = '' AND COALESCE(v_mem_hash, '') <> '' AND extensions.crypt(v_adv_in, v_mem_hash) = v_mem_hash)
       OR (v_adv_in <> '' AND v_stf_in = '' AND COALESCE(v_stf_hash, '') <> '' AND extensions.crypt(v_adv_in, v_stf_hash) = v_stf_hash)
    THEN
      RETURN jsonb_build_object('ok', false, 'error', '権限混同を防ぐため、3種類の合言葉・パスコードはすべて異なる文字列にしてください');
    END IF;

    IF v_mem_in <> '' THEN
      INSERT INTO public.app_secrets (key, value, updated_at)
      VALUES ('member_passcode_hash', extensions.crypt(v_mem_in, extensions.gen_salt('bf', 10)), now())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
      INSERT INTO public.app_secrets (key, value, updated_at)
      VALUES ('member_passcode_hint', char_length(v_mem_in)::text || '文字', now())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
      DELETE FROM public.app_secrets WHERE key = 'member_passcode';
      v_updated_keys := array_append(v_updated_keys, 'member');
    END IF;

    IF v_stf_in <> '' THEN
      INSERT INTO public.app_secrets (key, value, updated_at)
      VALUES ('staff_passcode_hash', extensions.crypt(v_stf_in, extensions.gen_salt('bf', 10)), now())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
      INSERT INTO public.app_secrets (key, value, updated_at)
      VALUES ('staff_passcode_hint', char_length(v_stf_in)::text || '文字', now())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
      DELETE FROM public.app_secrets WHERE key = 'staff_passcode';
      v_updated_keys := array_append(v_updated_keys, 'staff');
    END IF;

    IF v_adv_in <> '' THEN
      INSERT INTO public.app_secrets (key, value, updated_at)
      VALUES ('advisor_passcode_hash', extensions.crypt(v_adv_in, extensions.gen_salt('bf', 10)), now())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
      INSERT INTO public.app_secrets (key, value, updated_at)
      VALUES ('advisor_passcode_hint', char_length(v_adv_in)::text || '文字', now())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
      DELETE FROM public.app_secrets WHERE key = 'advisor_passcode';
      v_updated_keys := array_append(v_updated_keys, 'advisor');
    END IF;

    INSERT INTO public.security_audit_logs (actor_id, action, meta)
    VALUES (v_uid, 'update_passcodes', jsonb_build_object('updated_tiers', to_jsonb(v_updated_keys)));
  END IF;

  SELECT value INTO v_mem_hash FROM public.app_secrets WHERE key = 'member_passcode_hash';
  SELECT value INTO v_stf_hash FROM public.app_secrets WHERE key = 'staff_passcode_hash';
  SELECT value INTO v_adv_hash FROM public.app_secrets WHERE key = 'advisor_passcode_hash';
  SELECT value INTO v_mem_hint FROM public.app_secrets WHERE key = 'member_passcode_hint';
  SELECT value INTO v_stf_hint FROM public.app_secrets WHERE key = 'staff_passcode_hint';
  SELECT value INTO v_adv_hint FROM public.app_secrets WHERE key = 'advisor_passcode_hint';

  RETURN jsonb_build_object(
    'ok', true,
    'hashed', true,
    'member_configured', COALESCE(btrim(v_mem_hash), '') <> '',
    'staff_configured', COALESCE(btrim(v_stf_hash), '') <> '',
    'advisor_configured', COALESCE(btrim(v_adv_hash), '') <> '',
    'member_hint', COALESCE(v_mem_hint, ''),
    'staff_hint', COALESCE(v_stf_hint, ''),
    'advisor_hint', COALESCE(v_adv_hint, ''),
    'member_passcode', '',
    'staff_passcode', '',
    'advisor_passcode', ''
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.manage_passcodes_for_advisor(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manage_passcodes_for_advisor(text, text, text, text) TO authenticated;

-- 1-4. advisor_reset_member_password（監査ログ記録を追加）
CREATE OR REPLACE FUNCTION public.advisor_reset_member_password(
  p_target_user_id uuid,
  p_new_password text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_target public.profiles%ROWTYPE;
  v_clean_pw text := TRIM(COALESCE(p_new_password, ''));
BEGIN
  IF v_uid IS NULL OR NOT public.is_advisor() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'パスワード再設定は顧問専用です');
  END IF;

  IF char_length(v_clean_pw) < 6 THEN
    RETURN jsonb_build_object('ok', false, 'error', '仮パスワードは6文字以上で指定してください');
  END IF;

  SELECT * INTO v_target FROM public.profiles WHERE id = p_target_user_id;
  IF v_target.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象メンバーが見つかりません');
  END IF;

  IF v_target.role = 'advisor' AND v_target.id <> v_uid THEN
    RETURN jsonb_build_object('ok', false, 'error', '他の顧問アカウントのパスワードは変更できません');
  END IF;

  UPDATE auth.users
  SET encrypted_password = extensions.crypt(v_clean_pw, extensions.gen_salt('bf')),
      updated_at = now()
  WHERE id = p_target_user_id;

  INSERT INTO public.security_audit_logs (actor_id, action, target_user_id, meta)
  VALUES (
    v_uid,
    'advisor_reset_member_password',
    p_target_user_id,
    jsonb_build_object('target_nickname', COALESCE(v_target.nickname, ''), 'target_role', COALESCE(v_target.role, ''))
  );

  RETURN jsonb_build_object(
    'ok', true,
    'nickname', COALESCE(v_target.nickname, '部員')
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.advisor_reset_member_password(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.advisor_reset_member_password(uuid, text) TO authenticated;

-- ============================================================================
-- 2. [#39] 通知既読テーブル notification_reads 分離・宛先絞込取得・Push警告ログ
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.notification_reads (
  notification_id text NOT NULL REFERENCES public.notifications(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (notification_id, user_id)
);

CREATE INDEX IF NOT EXISTS notification_reads_user_idx
  ON public.notification_reads (user_id, read_at DESC);

CREATE INDEX IF NOT EXISTS notifications_target_user_created_idx
  ON public.notifications (target_user_id, created_at DESC)
  WHERE target_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS notifications_target_role_created_idx
  ON public.notifications (target_role, created_at DESC)
  WHERE target_user_id IS NULL;

ALTER TABLE public.notification_reads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_reads FROM PUBLIC, anon;
GRANT SELECT, INSERT, DELETE ON public.notification_reads TO authenticated;
GRANT ALL ON public.notification_reads TO service_role;

DROP POLICY IF EXISTS notification_reads_own_select ON public.notification_reads;
CREATE POLICY notification_reads_own_select ON public.notification_reads
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS notification_reads_own_insert ON public.notification_reads;
CREATE POLICY notification_reads_own_insert ON public.notification_reads
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS notification_reads_own_delete ON public.notification_reads;
CREATE POLICY notification_reads_own_delete ON public.notification_reads
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- 既存の notifications.read_by JSONB配列を notification_reads へバックフィル（冪等）
INSERT INTO public.notification_reads (notification_id, user_id, read_at)
SELECT n.id, btrim(u.val)::uuid, COALESCE(n.created_at, now())
FROM public.notifications n,
LATERAL jsonb_array_elements_text(
  CASE WHEN jsonb_typeof(n.read_by) = 'array' THEN n.read_by ELSE '[]'::jsonb END
) AS u(val)
JOIN auth.users au ON au.id = (
  CASE
    WHEN btrim(u.val) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN btrim(u.val)::uuid
    ELSE NULL
  END
)
ON CONFLICT (notification_id, user_id) DO NOTHING;

-- 自分宛ての通知のみを新着順で取得し is_read を付与して返す RPC（他人宛て通知による押し出し解消）
CREATE OR REPLACE FUNCTION public.list_my_notifications(p_limit integer DEFAULT 60)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_uid_text text;
  v_role text;
  v_lim integer := LEAST(GREATEST(COALESCE(p_limit, 60), 1), 150);
  v_rows jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_approved_member() THEN
    RETURN '[]'::jsonb;
  END IF;

  v_uid_text := v_uid::text;
  v_role := COALESCE(public.my_profile_role(), 'member');

  SELECT COALESCE(jsonb_agg(row_to_json(q)::jsonb ORDER BY q.created_at DESC), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT
      n.id,
      n.target_role,
      n.target_user_id,
      n.title,
      n.body,
      n.target_page,
      n.sub_tab,
      n.target_id,
      n.time_label,
      n.source_memo_id,
      n.created_at,
      (
        EXISTS (
          SELECT 1 FROM public.notification_reads nr
          WHERE nr.notification_id = n.id AND nr.user_id = v_uid
        )
        OR (jsonb_typeof(n.read_by) = 'array' AND (n.read_by ? v_uid_text))
      ) AS is_read
    FROM public.notifications n
    WHERE n.target_user_id = v_uid
       OR (n.target_user_id IS NULL AND n.target_role IN ('all', v_role))
    ORDER BY n.created_at DESC
    LIMIT v_lim
  ) q;

  RETURN v_rows;
END;
$function$;

REVOKE ALL ON FUNCTION public.list_my_notifications(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_my_notifications(integer) TO authenticated;

-- 通知既読化RPC（共有行 notifications.read_by のロック競合・Realtime嵐を解消し notification_reads へ記録）
CREATE OR REPLACE FUNCTION public.mark_notifications_read(p_notif_ids text[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_my_role text;
  v_count integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT public.is_approved_member() THEN
    RAISE EXCEPTION '権限がありません';
  END IF;

  IF p_notif_ids IS NULL OR COALESCE(array_length(p_notif_ids, 1), 0) = 0 THEN
    RETURN 0;
  END IF;

  v_my_role := COALESCE(public.my_profile_role(), '');

  INSERT INTO public.notification_reads (notification_id, user_id, read_at)
  SELECT n.id, v_uid, now()
  FROM public.notifications n
  WHERE n.id = ANY(p_notif_ids)
    AND (
      n.target_user_id = v_uid
      OR (n.target_user_id IS NULL AND (n.target_role = 'all' OR n.target_role = v_my_role))
    )
  ON CONFLICT (notification_id, user_id) DO NOTHING;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.mark_notifications_read(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_notifications_read(text[]) TO authenticated;

-- emit_activity_notification: 操作者本人の初期既読を notification_reads にも同時登録
CREATE OR REPLACE FUNCTION public.emit_activity_notification(
  p_target_role text,
  p_target_user_id uuid,
  p_title text,
  p_body text,
  p_target_page text,
  p_sub_tab text DEFAULT '',
  p_target_id text DEFAULT ''
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_role text := COALESCE(NULLIF(p_target_role, ''), 'all');
  v_label text := to_char(now() AT TIME ZONE 'Asia/Tokyo', 'FMMM/FMDD HH24:MI');
  v_read jsonb := CASE WHEN v_actor IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(v_actor::text) END;
  v_nid text := gen_random_uuid()::text;
BEGIN
  IF p_title IS NULL OR btrim(p_title) = '' THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.notifications n
    WHERE n.target_role = v_role
      AND n.target_user_id IS NOT DISTINCT FROM p_target_user_id
      AND n.target_page = COALESCE(p_target_page, 'today')
      AND n.target_id = COALESCE(p_target_id, '')
      AND n.title = left(p_title, 120)
      AND n.created_at > now() - interval '90 seconds'
  ) THEN
    RETURN;
  END IF;

  INSERT INTO public.notifications (
    id, target_role, target_user_id, title, body, target_page, sub_tab, target_id, read_by, time_label
  )
  VALUES (
    v_nid,
    v_role,
    p_target_user_id,
    left(p_title, 120),
    left(COALESCE(p_body, ''), 120),
    COALESCE(NULLIF(p_target_page, ''), 'today'),
    COALESCE(p_sub_tab, ''),
    COALESCE(p_target_id, ''),
    v_read,
    v_label
  );

  IF v_actor IS NOT NULL THEN
    INSERT INTO public.notification_reads (notification_id, user_id, read_at)
    VALUES (v_nid, v_actor, now())
    ON CONFLICT (notification_id, user_id) DO NOTHING;
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.emit_activity_notification(text, uuid, text, text, text, text, text) FROM PUBLIC, anon, authenticated;

-- notify_on_memo_insert: 投稿者本人の初期既読を notification_reads にも記録
CREATE OR REPLACE FUNCTION public.notify_on_memo_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_title text;
  v_body text;
  v_page text;
  v_tid text;
  v_ev_name text;
  v_is_event_kind boolean;
  v_nid text;
BEGIN
  IF NEW.scope = 'personal' THEN
    RETURN NEW;
  END IF;

  BEGIN
    v_is_event_kind := (COALESCE(NEW.kind, '') = 'event');
    v_page := 'voices';
    v_tid := COALESCE(NEW.id, '');

    IF NEW.event_id IS NOT NULL AND btrim(NEW.event_id) <> '' THEN
      SELECT e.name INTO v_ev_name FROM public.choir_events e WHERE e.id = NEW.event_id;
      IF v_is_event_kind THEN
        v_page := 'events';
        v_tid := NEW.event_id;
      END IF;
    END IF;

    v_title := CASE
      WHEN NEW.scope = 'advisor_only' AND v_is_event_kind THEN
        '🔒 ' || COALESCE(NULLIF(NEW.author_name, ''), '部員') || 'さんの大会記録（顧問のみ）'
      WHEN NEW.scope = 'advisor_only' THEN
        '🔒 ' || COALESCE(NULLIF(NEW.author_name, ''), '部員') || 'さんのつぶやき（顧問のみ）'
      WHEN v_is_event_kind THEN
        '🎤 ' || COALESCE(NULLIF(NEW.author_name, ''), '部員') || 'さんの大会記録'
        || CASE WHEN v_ev_name IS NOT NULL THEN '（' || v_ev_name || '）' ELSE '' END
      ELSE
        '💬 ' || COALESCE(NULLIF(NEW.author_name, ''), '部員') || 'さんのつぶやき'
        || CASE NEW.scope
             WHEN 'part' THEN '（' || COALESCE(NULLIF(NEW.target_part, ''), 'パート') || '）'
             WHEN 'exercise' THEN '（体操・発声）'
             ELSE CASE WHEN v_ev_name IS NOT NULL THEN '（' || v_ev_name || '）' ELSE '' END
           END
    END;

    v_body := left(COALESCE(NULLIF(NEW.summary, ''), NEW.raw_text, ''), 80);

    IF NEW.scope = 'advisor_only' THEN
      INSERT INTO public.notifications (id, target_role, title, body, target_page, sub_tab, target_id, read_by, time_label, source_memo_id)
      VALUES (
        gen_random_uuid()::text,
        'advisor',
        v_title, v_body, v_page, '', v_tid,
        CASE WHEN NEW.author_id IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(NEW.author_id::text) END,
        COALESCE(NEW.time_label, ''),
        NEW.id
      )
      ON CONFLICT DO NOTHING
      RETURNING id INTO v_nid;

      IF v_nid IS NOT NULL AND NEW.author_id IS NOT NULL THEN
        INSERT INTO public.notification_reads (notification_id, user_id)
        VALUES (v_nid, NEW.author_id)
        ON CONFLICT DO NOTHING;
      END IF;
    ELSIF NEW.scope = 'part' THEN
      INSERT INTO public.notifications (id, target_role, target_user_id, title, body, target_page, sub_tab, target_id, time_label, source_memo_id)
      SELECT gen_random_uuid()::text, 'user', p.id, v_title, v_body, v_page, '', v_tid, COALESCE(NEW.time_label, ''), NEW.id
      FROM public.profiles p
      WHERE p.is_approved = TRUE
        AND COALESCE(p.member_status, 'active'::text) <> 'retired'::text
        AND p.id IS DISTINCT FROM NEW.author_id
        AND public.member_matches_target_part(p.part, p.song_parts, NEW.song_id, NEW.target_part)
      ON CONFLICT DO NOTHING;
    ELSE
      INSERT INTO public.notifications (id, target_role, title, body, target_page, sub_tab, target_id, read_by, time_label, source_memo_id)
      VALUES (
        gen_random_uuid()::text,
        'all',
        v_title, v_body, v_page, '', v_tid,
        CASE WHEN NEW.author_id IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(NEW.author_id::text) END,
        COALESCE(NEW.time_label, ''),
        NEW.id
      )
      ON CONFLICT DO NOTHING
      RETURNING id INTO v_nid;

      IF v_nid IS NOT NULL AND NEW.author_id IS NOT NULL THEN
        INSERT INTO public.notification_reads (notification_id, user_id)
        VALUES (v_nid, NEW.author_id)
        ON CONFLICT DO NOTHING;
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING '[notify_on_memo_insert] skipped notification for memo %: % (SQLSTATE=%)', NEW.id, SQLERRM, SQLSTATE;
  END;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_on_memo_insert() FROM PUBLIC, anon, authenticated;

-- push_on_notification_insert: 無言握りつぶし（NULL）を廃止し RAISE WARNING 出力＆URL設定参照対応
CREATE OR REPLACE FUNCTION public.push_on_notification_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_base_url text;
  v_secret text;
BEGIN
  BEGIN
    SELECT COALESCE(NULLIF(btrim(value), ''), 'https://hcqthvfcmbhyrhqacqwx.supabase.co')
    INTO v_base_url
    FROM public.app_secrets
    WHERE key = 'supabase_project_url';

    IF COALESCE(v_base_url, '') = '' THEN
      v_base_url := 'https://hcqthvfcmbhyrhqacqwx.supabase.co';
    END IF;

    SELECT value INTO v_secret FROM public.app_secrets WHERE key = 'cron_secret';

    IF COALESCE(btrim(v_secret), '') = '' THEN
      RAISE WARNING '[push_on_notification_insert] cron_secret is missing in app_secrets (notification_id=%)', NEW.id;
      RETURN NEW;
    END IF;

    PERFORM net.http_post(
      url := rtrim(v_base_url, '/') || '/functions/v1/send-push',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', v_secret
      ),
      body := jsonb_build_object('id', NEW.id)
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING '[push_on_notification_insert] failed for notification %: % (SQLSTATE=%)', NEW.id, SQLERRM, SQLSTATE;
  END;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.push_on_notification_insert() FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 3. [#6] 事務タスク完了通知：顧問一斉自動追加は require_submission 付きのみに限定
-- ============================================================================
CREATE OR REPLACE FUNCTION public.notify_on_admin_tasks_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor text := public.actor_display_name();
  v_sub jsonb;
  v_sub_id text;
  v_sub_title text;
  v_sub_note text;
  v_sub_adv_comment text;
  v_sub_done_by_text text;
  v_sub_done_by_uuid uuid;
  v_sub_req_sub boolean;
  v_was_done boolean;
  v_was_verified boolean;
  v_old_subs jsonb;
  v_body text;
  v_recipients uuid[];
  v_uid uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.emit_activity_notification(
      'all', NULL,
      '📋 ' || v_actor || 'さんが事務タスクを追加：「' || NEW.title || '」',
      COALESCE(NULLIF(NEW.category, ''), left(COALESCE(NEW.description, ''), 60)),
      'adminTasks', '', NEW.id
    );
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.subtasks IS DISTINCT FROM OLD.subtasks
       AND jsonb_typeof(COALESCE(NEW.subtasks, '[]'::jsonb)) = 'array' THEN
      v_old_subs := CASE
        WHEN jsonb_typeof(OLD.subtasks) = 'array' THEN OLD.subtasks
        ELSE '[]'::jsonb
      END;

      FOR v_sub IN SELECT elem FROM jsonb_array_elements(NEW.subtasks) AS elem
      LOOP
        v_sub_id := COALESCE(NULLIF(btrim(v_sub ->> 'id'), ''), '');
        v_sub_title := COALESCE(NULLIF(btrim(v_sub ->> 'title'), ''), 'サブタスク');

        IF COALESCE((v_sub ->> 'done')::boolean, false) THEN
          SELECT EXISTS (
            SELECT 1
            FROM jsonb_array_elements(v_old_subs) AS o
            WHERE COALESCE((o ->> 'done')::boolean, false) = true
              AND (
                (v_sub_id <> '' AND COALESCE(o ->> 'id', '') = v_sub_id)
                OR (v_sub_id = '' AND COALESCE(o ->> 'title', '') = v_sub_title)
              )
          ) INTO v_was_done;

          IF NOT v_was_done THEN
            v_sub_note := btrim(COALESCE(v_sub ->> 'submission_note', ''));
            v_sub_req_sub := COALESCE((v_sub ->> 'require_submission')::boolean, false) OR COALESCE(NEW.require_submission, false);
            v_body := 'タスク：' || NEW.title
              || CASE WHEN v_sub_note <> '' THEN ' ／ 提出：' || left(v_sub_note, 60) ELSE '' END;
            -- [#6] 提出必須タスク（require_submission）のみ全顧問を確認対象として自動追加（担当/作成者の顧問は常に含む）
            v_recipients := public.admin_task_stakeholder_ids(NEW, v_sub_req_sub, NULL);
            FOREACH v_uid IN ARRAY v_recipients LOOP
              PERFORM public.emit_activity_notification(
                'user', v_uid,
                '☑️ ' || v_actor || 'さんがサブタスクを完了：「' || v_sub_title || '」',
                v_body,
                'adminTasks', '', NEW.id
              );
            END LOOP;
          END IF;
        END IF;

        IF COALESCE(NULLIF(btrim(v_sub ->> 'verified_at'), ''), '') <> '' THEN
          SELECT EXISTS (
            SELECT 1
            FROM jsonb_array_elements(v_old_subs) AS o
            WHERE COALESCE(NULLIF(btrim(o ->> 'verified_at'), ''), '') <> ''
              AND (
                (v_sub_id <> '' AND COALESCE(o ->> 'id', '') = v_sub_id)
                OR (v_sub_id = '' AND COALESCE(o ->> 'title', '') = v_sub_title)
              )
          ) INTO v_was_verified;

          IF NOT v_was_verified THEN
            v_sub_adv_comment := btrim(COALESCE(v_sub ->> 'advisor_comment', ''));
            v_sub_done_by_text := btrim(COALESCE(v_sub ->> 'done_by', ''));
            v_sub_done_by_uuid := NULL;
            IF v_sub_done_by_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
              v_sub_done_by_uuid := v_sub_done_by_text::uuid;
            END IF;
            v_body := 'タスク：' || NEW.title
              || CASE WHEN v_sub_adv_comment <> '' THEN ' ／ 💬 ' || left(v_sub_adv_comment, 60) ELSE '' END;
            v_recipients := public.admin_task_stakeholder_ids(NEW, false, v_sub_done_by_uuid);
            FOREACH v_uid IN ARRAY v_recipients LOOP
              PERFORM public.emit_activity_notification(
                'user', v_uid,
                '👀 ' || v_actor || 'さんが確認・承認：「' || v_sub_title || '」',
                v_body,
                'adminTasks', '', NEW.id
              );
            END LOOP;
          END IF;
        END IF;
      END LOOP;
    END IF;

    IF NEW.status = 'done' AND OLD.status IS DISTINCT FROM 'done' THEN
      v_body := CASE
        WHEN btrim(COALESCE(NEW.submission_note, '')) <> '' THEN '提出：' || left(btrim(NEW.submission_note), 70)
        ELSE COALESCE(NULLIF(NEW.category, ''), '')
      END;
      v_recipients := public.admin_task_stakeholder_ids(NEW, COALESCE(NEW.require_submission, false), NULL);
      FOREACH v_uid IN ARRAY v_recipients LOOP
        PERFORM public.emit_activity_notification(
          'user', v_uid,
          '✅ ' || v_actor || 'さんが事務タスクを完了：「' || NEW.title || '」',
          v_body,
          'adminTasks', '', NEW.id
        );
      END LOOP;
    END IF;

    IF NEW.verified_at IS NOT NULL AND OLD.verified_at IS NULL THEN
      v_body := CASE
        WHEN btrim(COALESCE(NEW.advisor_comment, '')) <> '' THEN '💬 ' || left(btrim(NEW.advisor_comment), 70)
        ELSE '顧問が確認・承認しました'
      END;
      v_recipients := public.admin_task_stakeholder_ids(NEW, false, NEW.completed_by);
      FOREACH v_uid IN ARRAY v_recipients LOOP
        PERFORM public.emit_activity_notification(
          'user', v_uid,
          '👀 ' || v_actor || 'さんがタスクを確認・承認：「' || NEW.title || '」',
          v_body,
          'adminTasks', '', NEW.id
        );
      END LOOP;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_on_admin_tasks_change() FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 4. [#40] Museトークン有効期限（expires_at）・claimリース期限・運用ログ保持クリーンアップ
-- ============================================================================

ALTER TABLE public.muse_tokens
  ADD COLUMN IF NOT EXISTS expires_at timestamptz DEFAULT (now() + interval '180 days');

-- 既存の稼働中トークンを壊さないよう、未設定行には1年後の有効期限を初期付与
UPDATE public.muse_tokens
SET expires_at = COALESCE(created_at, now()) + interval '365 days'
WHERE expires_at IS NULL;

ALTER TABLE public.muse_requests
  ADD COLUMN IF NOT EXISTS claim_expires_at timestamptz;

CREATE INDEX IF NOT EXISTS muse_requests_lease_idx
  ON public.muse_requests (status, claim_expires_at)
  WHERE status = 'processing';

DROP FUNCTION IF EXISTS public.create_muse_token(text);

CREATE OR REPLACE FUNCTION public.create_muse_token(
  p_name text DEFAULT 'Muse',
  p_expires_in_days integer DEFAULT 180
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_raw text;
  v_hash text;
  v_prefix text;
  v_name text;
  v_days integer := LEAST(GREATEST(COALESCE(p_expires_in_days, 180), 1), 730);
  v_exp timestamptz := now() + make_interval(days => v_days);
  v_row public.muse_tokens;
BEGIN
  IF v_uid IS NULL OR NOT (public.is_approved_member() AND public.is_advisor()) THEN
    RAISE EXCEPTION 'advisor_only' USING ERRCODE = '42501';
  END IF;

  v_name := COALESCE(NULLIF(trim(p_name), ''), 'Muse');
  IF char_length(v_name) > 60 THEN
    v_name := left(v_name, 60);
  END IF;

  v_raw := 'muse_' || encode(extensions.gen_random_bytes(32), 'hex');
  v_hash := encode(extensions.digest(v_raw, 'sha256'), 'hex');
  v_prefix := left(v_raw, 13) || '...';

  INSERT INTO public.muse_tokens (name, token_prefix, token_hash, created_by, expires_at)
  VALUES (v_name, v_prefix, v_hash, v_uid, v_exp)
  RETURNING * INTO v_row;

  INSERT INTO public.security_audit_logs (actor_id, action, meta)
  VALUES (v_uid, 'create_muse_token', jsonb_build_object('token_id', v_row.id, 'name', v_name, 'expires_at', v_exp));

  RETURN jsonb_build_object(
    'id', v_row.id,
    'name', v_row.name,
    'token_prefix', v_row.token_prefix,
    'scopes', v_row.scopes,
    'created_at', v_row.created_at,
    'expires_at', v_row.expires_at,
    'token', v_raw
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.create_muse_token(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_muse_token(text, integer) TO authenticated;

-- 運用ログ保持期限クリーンアップ（30日超の muse_api_logs / push_delivery_logs、7日超の試行ロックを削除）
CREATE OR REPLACE FUNCTION public.cleanup_old_operational_logs()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_muse_del integer := 0;
  v_push_del integer := 0;
  v_lock_del integer := 0;
BEGIN
  DELETE FROM public.muse_api_logs WHERE created_at < now() - interval '30 days';
  GET DIAGNOSTICS v_muse_del = ROW_COUNT;

  DELETE FROM public.push_delivery_logs WHERE created_at < now() - interval '30 days';
  GET DIAGNOSTICS v_push_del = ROW_COUNT;

  DELETE FROM public.passcode_attempt_locks WHERE updated_at < now() - interval '7 days';
  GET DIAGNOSTICS v_lock_del = ROW_COUNT;

  RETURN jsonb_build_object(
    'ok', true,
    'deleted_muse_logs', v_muse_del,
    'deleted_push_logs', v_push_del,
    'deleted_locks', v_lock_del
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.cleanup_old_operational_logs() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_old_operational_logs() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    BEGIN
      PERFORM cron.unschedule('choirlog-cleanup-operational-logs');
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
    BEGIN
      PERFORM cron.schedule(
        'choirlog-cleanup-operational-logs',
        '15 19 * * *', -- 04:15 JST
        'SELECT public.cleanup_old_operational_logs();'
      );
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING '[migration_phase4] pg_cron schedule skipped: %', SQLERRM;
    END;
  END IF;
END $$;

-- ============================================================================
-- 5. [#43] 本番日変更時の事務タスク構造化オフセット保存 ＆ 一括アトミック同期RPC
-- ============================================================================

ALTER TABLE public.admin_tasks
  ADD COLUMN IF NOT EXISTS due_offset_days integer;

-- save_admin_task_atomic を拡張し due_offset_days を保持
CREATE OR REPLACE FUNCTION public.save_admin_task_atomic(
  p_task jsonb,
  p_is_new boolean DEFAULT false,
  p_expected_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_can_manage boolean := public.can_manage_admin_tasks();
  v_is_staff boolean := public.is_advisor_or_external_staff();
  v_id text;
  v_title text;
  v_due date := NULL;
  v_due_offset integer := NULL;
  v_ev_ids jsonb := '[]'::jsonb;
  v_first_ev_id text := NULL;
  v_existing public.admin_tasks%ROWTYPE;
  v_old_subs jsonb := '[]'::jsonb;
  v_in_subs jsonb := '[]'::jsonb;
  v_merged_subs jsonb := '[]'::jsonb;
  v_new_sub jsonb;
  v_old_sub jsonb;
  v_sub_id text;
  v_saved public.admin_tasks%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT v_can_manage THEN
    RETURN jsonb_build_object('ok', false, 'error', '事務タスクの作成・編集権限がありません');
  END IF;

  IF p_task IS NULL OR jsonb_typeof(p_task) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'error', '事務タスクデータの形式が不正です');
  END IF;

  v_id := btrim(COALESCE(p_task ->> 'id', ''));
  v_title := btrim(COALESCE(p_task ->> 'title', ''));
  IF v_id = '' OR v_title = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'タスクIDとタイトルは必須です');
  END IF;

  IF NULLIF(btrim(COALESCE(p_task ->> 'due_date', '')), '') IS NOT NULL THEN
    BEGIN
      v_due := left(btrim(p_task ->> 'due_date'), 10)::date;
    EXCEPTION WHEN OTHERS THEN
      RETURN jsonb_build_object('ok', false, 'error', '期限日の形式が不正です');
    END;
  END IF;

  IF (p_task ? 'due_offset_days') AND COALESCE(p_task ->> 'due_offset_days', '') ~ '^-?[0-9]+$' THEN
    v_due_offset := (p_task ->> 'due_offset_days')::integer;
  END IF;

  IF jsonb_typeof(p_task -> 'event_ids') = 'array' THEN
    SELECT COALESCE(jsonb_agg(to_jsonb(x)), '[]'::jsonb)
    INTO v_ev_ids
    FROM (
      SELECT DISTINCT btrim(val) AS x
      FROM jsonb_array_elements_text(p_task -> 'event_ids') AS val
      WHERE btrim(val) <> ''
    ) sub;
  ELSIF NULLIF(btrim(COALESCE(p_task ->> 'event_id', '')), '') IS NOT NULL THEN
    v_ev_ids := jsonb_build_array(btrim(p_task ->> 'event_id'));
  END IF;

  IF jsonb_array_length(v_ev_ids) > 0 THEN
    v_first_ev_id := v_ev_ids ->> 0;
  END IF;

  v_in_subs := CASE WHEN jsonb_typeof(p_task -> 'subtasks') = 'array' THEN p_task -> 'subtasks' ELSE '[]'::jsonb END;

  IF p_is_new THEN
    INSERT INTO public.admin_tasks (
      id, title, description, category, event_id, event_ids, template_key,
      fiscal_year, due_date, due_offset_days, priority, assignee_ids, subtasks,
      status, completed_by, completed_at,
      require_submission, submission_prompt, submission_note, submission_url,
      verified_by, verified_at, advisor_comment,
      created_by, created_at, updated_at
    )
    VALUES (
      v_id,
      v_title,
      btrim(COALESCE(p_task ->> 'description', '')),
      btrim(COALESCE(p_task ->> 'category', '')),
      v_first_ev_id,
      v_ev_ids,
      NULLIF(btrim(COALESCE(p_task ->> 'template_key', '')), ''),
      COALESCE((p_task ->> 'fiscal_year')::integer, EXTRACT(YEAR FROM CURRENT_DATE)::integer),
      v_due,
      v_due_offset,
      CASE WHEN COALESCE(p_task ->> 'priority', 'normal') IN ('high', 'normal', 'low') THEN p_task ->> 'priority' ELSE 'normal' END,
      CASE WHEN jsonb_typeof(p_task -> 'assignee_ids') = 'array' THEN p_task -> 'assignee_ids' ELSE '[]'::jsonb END,
      v_in_subs,
      'open',
      NULL,
      NULL,
      COALESCE((p_task ->> 'require_submission')::boolean, false),
      btrim(COALESCE(p_task ->> 'submission_prompt', '')),
      '',
      '',
      NULL,
      NULL,
      '',
      v_uid,
      now(),
      now()
    )
    RETURNING * INTO v_saved;

    RETURN jsonb_build_object('ok', true, 'task', to_jsonb(v_saved));
  END IF;

  SELECT * INTO v_existing
  FROM public.admin_tasks
  WHERE id = v_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', '編集対象の事務タスクが見つかりません（削除された可能性があります）');
  END IF;

  IF p_expected_updated_at IS NOT NULL AND v_existing.updated_at IS NOT NULL THEN
    IF date_trunc('milliseconds', v_existing.updated_at) <> date_trunc('milliseconds', p_expected_updated_at) THEN
      IF v_existing.title IS DISTINCT FROM COALESCE(p_task ->> '_base_title', v_existing.title)
         OR v_existing.due_date::text IS DISTINCT FROM COALESCE(NULLIF(p_task ->> '_base_due_date', ''), v_existing.due_date::text)
         OR (
           p_task ? '_base_subtask_count'
           AND COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(v_existing.subtasks) = 'array' THEN v_existing.subtasks ELSE '[]'::jsonb END), 0)
               <> COALESCE((p_task ->> '_base_subtask_count')::integer, -1)
         )
      THEN
        RETURN jsonb_build_object(
          'ok', false,
          'code', 'CONFLICT',
          'error', '他のメンバーが直前にこの事務タスクの構成を更新しました。最新状態を読み込みましたので確認して再度保存してください',
          'current', to_jsonb(v_existing)
        );
      END IF;
    END IF;
  END IF;

  v_old_subs := CASE WHEN jsonb_typeof(v_existing.subtasks) = 'array' THEN v_existing.subtasks ELSE '[]'::jsonb END;

  FOR v_new_sub IN SELECT elem FROM jsonb_array_elements(v_in_subs) AS elem LOOP
    v_sub_id := btrim(COALESCE(v_new_sub ->> 'id', ''));
    v_old_sub := NULL;
    IF v_sub_id <> '' THEN
      SELECT o INTO v_old_sub
      FROM jsonb_array_elements(v_old_subs) AS o
      WHERE COALESCE(o ->> 'id', '') = v_sub_id
      LIMIT 1;
    END IF;

    IF v_old_sub IS NOT NULL THEN
      v_merged_subs := v_merged_subs || jsonb_build_array(
        v_new_sub || jsonb_build_object(
          'done', COALESCE((v_old_sub ->> 'done')::boolean, false),
          'done_by', COALESCE(v_old_sub ->> 'done_by', ''),
          'done_at', CASE WHEN v_old_sub -> 'done_at' IS NULL THEN 'null'::jsonb ELSE v_old_sub -> 'done_at' END,
          'submission_note', COALESCE(v_old_sub ->> 'submission_note', ''),
          'submission_url', COALESCE(v_old_sub ->> 'submission_url', ''),
          'verified_by', COALESCE(v_old_sub ->> 'verified_by', ''),
          'verified_at', CASE WHEN v_old_sub -> 'verified_at' IS NULL THEN 'null'::jsonb ELSE v_old_sub -> 'verified_at' END,
          'advisor_comment', COALESCE(v_old_sub ->> 'advisor_comment', '')
        )
      );
    ELSE
      v_merged_subs := v_merged_subs || jsonb_build_array(
        v_new_sub || jsonb_build_object(
          'done', COALESCE((v_new_sub ->> 'done')::boolean, false),
          'verified_by', CASE WHEN v_is_staff THEN COALESCE(v_new_sub ->> 'verified_by', '') ELSE '' END,
          'verified_at', CASE WHEN v_is_staff AND v_new_sub -> 'verified_at' IS NOT NULL THEN v_new_sub -> 'verified_at' ELSE 'null'::jsonb END,
          'advisor_comment', CASE WHEN v_is_staff THEN COALESCE(v_new_sub ->> 'advisor_comment', '') ELSE '' END
        )
      );
    END IF;
  END LOOP;

  UPDATE public.admin_tasks
  SET title = v_title,
      description = btrim(COALESCE(p_task ->> 'description', '')),
      category = btrim(COALESCE(p_task ->> 'category', '')),
      event_id = v_first_ev_id,
      event_ids = v_ev_ids,
      template_key = NULLIF(btrim(COALESCE(p_task ->> 'template_key', v_existing.template_key, '')), ''),
      fiscal_year = COALESCE((p_task ->> 'fiscal_year')::integer, v_existing.fiscal_year),
      due_date = v_due,
      due_offset_days = CASE
        WHEN p_task ? 'due_offset_days' THEN v_due_offset
        ELSE v_existing.due_offset_days
      END,
      priority = CASE WHEN COALESCE(p_task ->> 'priority', 'normal') IN ('high', 'normal', 'low') THEN p_task ->> 'priority' ELSE v_existing.priority END,
      assignee_ids = CASE WHEN jsonb_typeof(p_task -> 'assignee_ids') = 'array' THEN p_task -> 'assignee_ids' ELSE v_existing.assignee_ids END,
      subtasks = v_merged_subs,
      require_submission = COALESCE((p_task ->> 'require_submission')::boolean, v_existing.require_submission),
      submission_prompt = btrim(COALESCE(p_task ->> 'submission_prompt', v_existing.submission_prompt)),
      updated_at = now()
  WHERE id = v_id
  RETURNING * INTO v_saved;

  RETURN jsonb_build_object('ok', true, 'task', to_jsonb(v_saved));
END;
$function$;

REVOKE ALL ON FUNCTION public.save_admin_task_atomic(jsonb, boolean, timestamp with time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_admin_task_atomic(jsonb, boolean, timestamp with time zone) TO authenticated;

-- 本番日変更時の一括アトミック同期 RPC（本文文字列置換を一切行わず構造化オフセットで単一トランザクション更新）
CREATE OR REPLACE FUNCTION public.sync_admin_tasks_for_event_date_atomic(
  p_event_id text,
  p_old_date date,
  p_new_date date,
  p_task_id text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_task public.admin_tasks%ROWTYPE;
  v_parent_offset integer;
  v_next_due date;
  v_next_fy integer;
  v_subs jsonb;
  v_next_subs jsonb;
  v_elem jsonb;
  v_patched jsonb;
  v_sub_offset integer;
  v_sub_due date;
  v_saved public.admin_tasks%ROWTYPE;
  v_updated_tasks jsonb := '[]'::jsonb;
  v_count integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT public.can_manage_admin_tasks() THEN
    RETURN jsonb_build_object('ok', false, 'error', '事務タスクの日程同期権限がありません');
  END IF;

  IF p_new_date IS NULL OR (NULLIF(btrim(COALESCE(p_event_id, '')), '') IS NULL AND NULLIF(btrim(COALESCE(p_task_id, '')), '') IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'error', '同期対象の本番またはタスクが指定されていません');
  END IF;

  v_next_fy := CASE
    WHEN EXTRACT(MONTH FROM p_new_date)::integer >= 4 THEN EXTRACT(YEAR FROM p_new_date)::integer
    ELSE EXTRACT(YEAR FROM p_new_date)::integer - 1
  END;

  FOR v_task IN
    SELECT *
    FROM public.admin_tasks t
    WHERE t.status = 'open'
      AND (NULLIF(btrim(COALESCE(p_task_id, '')), '') IS NULL OR t.id = btrim(p_task_id))
      AND (
        NULLIF(btrim(COALESCE(p_event_id, '')), '') IS NULL
        OR t.event_id = btrim(p_event_id)
        OR (jsonb_typeof(t.event_ids) = 'array' AND (t.event_ids ? btrim(p_event_id)))
      )
    FOR UPDATE
  LOOP
    v_parent_offset := CASE
      WHEN v_task.due_offset_days IS NOT NULL THEN v_task.due_offset_days
      WHEN v_task.due_date IS NOT NULL AND p_old_date IS NOT NULL THEN (v_task.due_date - p_old_date)
      ELSE 0
    END;
    v_next_due := p_new_date + v_parent_offset;

    v_subs := CASE WHEN jsonb_typeof(v_task.subtasks) = 'array' THEN v_task.subtasks ELSE '[]'::jsonb END;
    v_next_subs := '[]'::jsonb;

    FOR v_elem IN SELECT elem FROM jsonb_array_elements(v_subs) AS elem LOOP
      v_patched := v_elem;
      v_sub_offset := NULL;

      IF COALESCE(v_elem ->> 'offset_days', '') ~ '^-?[0-9]+$' THEN
        v_sub_offset := (v_elem ->> 'offset_days')::integer;
      ELSIF NULLIF(btrim(COALESCE(v_elem ->> 'due_date', '')), '') IS NOT NULL AND p_old_date IS NOT NULL THEN
        BEGIN
          v_sub_offset := (left(btrim(v_elem ->> 'due_date'), 10)::date - p_old_date);
        EXCEPTION WHEN OTHERS THEN
          v_sub_offset := NULL;
        END;
      END IF;

      IF v_sub_offset IS NOT NULL THEN
        v_sub_due := p_new_date + v_sub_offset;
        v_patched := v_patched || jsonb_build_object(
          'due_date', v_sub_due::text,
          'offset_days', v_sub_offset
        );
      END IF;

      IF COALESCE(v_elem ->> 'schedule_target_type', '') = 'plan'
         AND p_old_date IS NOT NULL
         AND left(btrim(COALESCE(v_elem ->> 'schedule_target_date', '')), 10) = p_old_date::text
      THEN
        v_patched := jsonb_set(v_patched, '{schedule_target_date}', to_jsonb(p_new_date::text), true);
      END IF;

      v_next_subs := v_next_subs || jsonb_build_array(v_patched);
    END LOOP;

    UPDATE public.admin_tasks
    SET due_date = v_next_due,
        due_offset_days = v_parent_offset,
        fiscal_year = v_next_fy,
        subtasks = v_next_subs,
        updated_at = now()
    WHERE id = v_task.id
    RETURNING * INTO v_saved;

    v_updated_tasks := v_updated_tasks || jsonb_build_array(to_jsonb(v_saved));
    v_count := v_count + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'ok', true,
    'updated_count', v_count,
    'tasks', v_updated_tasks
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.sync_admin_tasks_for_event_date_atomic(text, date, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_admin_tasks_for_event_date_atomic(text, date, date, text) TO authenticated;

-- ============================================================================
-- 6. [#8] 曲（songs）の完全削除を顧問アカウント専用に限定（アーカイブ操作は運営幹部も維持）
-- ============================================================================

DROP POLICY IF EXISTS songs_delete ON public.songs;
DROP POLICY IF EXISTS songs_delete_leader ON public.songs;
CREATE POLICY songs_delete ON public.songs
  FOR DELETE TO authenticated
  USING (public.is_approved_member() AND public.is_advisor());

CREATE OR REPLACE FUNCTION public.delete_song_atomic(p_song_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_sid text := btrim(COALESCE(p_song_id, ''));
  v_ev record;
  v_next_stages jsonb;
  v_next_song_ids jsonb;
  v_st jsonb;
  v_st_songs jsonb;
BEGIN
  IF v_uid IS NULL OR NOT (public.is_active_approved_member() AND public.is_advisor()) THEN
    RETURN jsonb_build_object('ok', false, 'error', '曲の完全削除は顧問専用です（不要な曲は「🗂️ 履歴へ」でアーカイブしてください）');
  END IF;

  IF v_sid = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', '削除対象の曲IDが指定されていません');
  END IF;

  IF to_regclass('public.song_attributes') IS NOT NULL THEN
    DELETE FROM public.song_attributes WHERE song_id = v_sid;
  END IF;

  FOR v_ev IN
    SELECT id, stages, song_ids
    FROM public.choir_events
    WHERE (jsonb_typeof(song_ids) = 'array' AND (song_ids ? v_sid))
       OR (jsonb_typeof(stages) = 'array' AND stages::text LIKE '%' || v_sid || '%')
    FOR UPDATE
  LOOP
    v_next_stages := '[]'::jsonb;
    IF jsonb_typeof(v_ev.stages) = 'array' AND jsonb_array_length(v_ev.stages) > 0 THEN
      FOR v_st IN SELECT elem FROM jsonb_array_elements(v_ev.stages) AS elem LOOP
        IF jsonb_typeof(v_st -> 'songIds') = 'array' THEN
          SELECT COALESCE(jsonb_agg(to_jsonb(x)), '[]'::jsonb)
          INTO v_st_songs
          FROM jsonb_array_elements_text(v_st -> 'songIds') AS x
          WHERE x <> v_sid;
          v_next_stages := v_next_stages || jsonb_build_array(jsonb_set(v_st, '{songIds}', v_st_songs, true));
        ELSE
          v_next_stages := v_next_stages || jsonb_build_array(v_st);
        END IF;
      END LOOP;
    END IF;

    IF jsonb_typeof(v_ev.song_ids) = 'array' THEN
      SELECT COALESCE(jsonb_agg(to_jsonb(x)), '[]'::jsonb)
      INTO v_next_song_ids
      FROM jsonb_array_elements_text(v_ev.song_ids) AS x
      WHERE x <> v_sid;
    ELSE
      v_next_song_ids := '[]'::jsonb;
    END IF;

    UPDATE public.choir_events
    SET stages = v_next_stages,
        song_ids = v_next_song_ids,
        updated_at = now()
    WHERE id = v_ev.id;
  END LOOP;

  UPDATE public.memos SET song_id = '' WHERE song_id = v_sid;
  UPDATE public.profiles
  SET song_parts = song_parts - v_sid,
      updated_at = now()
  WHERE jsonb_typeof(song_parts) = 'object' AND (song_parts ? v_sid);

  DELETE FROM public.songs WHERE id = v_sid;

  INSERT INTO public.security_audit_logs (actor_id, action, meta)
  VALUES (v_uid, 'delete_song_atomic', jsonb_build_object('song_id', v_sid));

  RETURN jsonb_build_object('ok', true, 'deletedSongId', v_sid);
END;
$function$;

REVOKE ALL ON FUNCTION public.delete_song_atomic(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_song_atomic(text) TO authenticated;

NOTIFY pgrst, 'reload schema';
