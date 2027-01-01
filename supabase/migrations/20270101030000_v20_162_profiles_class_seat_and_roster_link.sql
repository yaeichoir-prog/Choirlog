-- ============================================================================
-- ChoirLog v20.162: 顧問事務の名簿(advisor_roster)廃止＆profiles連携対応
--   1. public.profiles に class_no（組）・seat_no（出席番号）を追加
--   2. CHECK制約（NULL可、組 1〜20 / 出席番号 1〜60）を追加
--   3. 旧5引数版 public.activate_member_profile を削除し、7引数版へ更新
--      （オーバーロード曖昧エラー防止）
--   ※ public.advisor_roster テーブルは既存データ保護のため削除・変更しない
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2027-01-01（冪等・再実行可能・非破壊）
-- ============================================================================

-- 1. profiles テーブル拡張
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS class_no integer,
  ADD COLUMN IF NOT EXISTS seat_no integer;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_class_no_check'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_class_no_check
      CHECK (class_no IS NULL OR (class_no >= 1 AND class_no <= 20));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_seat_no_check'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_seat_no_check
      CHECK (seat_no IS NULL OR (seat_no >= 1 AND seat_no <= 60));
  END IF;
END $$;

-- 2. 旧5引数版 activate_member_profile 削除（PostgREST オーバーロード競合防止）
DROP FUNCTION IF EXISTS public.activate_member_profile(text, text, text, integer, text);

-- 3. 7引数版 activate_member_profile（p_class_no / p_seat_no 対応）
CREATE OR REPLACE FUNCTION public.activate_member_profile(
  p_passcode text,
  p_nickname text DEFAULT NULL::text,
  p_part text DEFAULT NULL::text,
  p_cohort integer DEFAULT NULL::integer,
  p_role text DEFAULT 'member'::text,
  p_class_no integer DEFAULT NULL::integer,
  p_seat_no integer DEFAULT NULL::integer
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

  v_is_staff_no_cohort := (v_final_role IN ('advisor', 'trainer', 'accompanist'));

  IF NOT v_is_staff_no_cohort THEN
    IF (p_class_no IS NOT NULL AND (p_class_no < 1 OR p_class_no > 20))
       OR (p_seat_no IS NOT NULL AND (p_seat_no < 1 OR p_seat_no > 60)) THEN
      RETURN jsonb_build_object('ok', false, 'error', '組・出席番号を正しく入力してください');
    END IF;
  END IF;

  DELETE FROM public.passcode_attempt_locks WHERE user_id = v_uid;

  v_email := COALESCE(auth.jwt() ->> 'email', '');
  v_default_nick := CASE v_final_role
    WHEN 'advisor' THEN '顧問'
    WHEN 'trainer' THEN 'ボイストレーナー'
    WHEN 'accompanist' THEN '伴奏者'
    ELSE '部員'
  END;

  INSERT INTO public.profiles (id, email, nickname, part, cohort, class_no, seat_no, role, member_status, is_approved, updated_at)
  VALUES (
    v_uid,
    COALESCE(v_email, ''),
    COALESCE(NULLIF(TRIM(p_nickname), ''), v_default_nick),
    CASE WHEN v_is_staff_no_cohort THEN '' ELSE COALESCE(NULLIF(TRIM(p_part), ''), '') END,
    CASE WHEN v_is_staff_no_cohort THEN NULL ELSE p_cohort END,
    CASE WHEN v_is_staff_no_cohort THEN NULL ELSE p_class_no END,
    CASE WHEN v_is_staff_no_cohort THEN NULL ELSE p_seat_no END,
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

REVOKE ALL ON FUNCTION public.activate_member_profile(text, text, text, integer, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_member_profile(text, text, text, integer, text, integer, integer) TO authenticated;

NOTIFY pgrst, 'reload schema';
