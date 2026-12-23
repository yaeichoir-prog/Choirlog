-- ============================================================================
-- ChoirLog Migration v20.63 (Phase 1 Quick Wins):
--   activate_member_profile 自己役職昇格・再承認バイパス防止 ＆ 合言葉オラクル抑止
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-23（再実行・冪等実行可能）
-- ============================================================================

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
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_email TEXT;
  v_member_code TEXT;
  v_staff_code TEXT;
  v_advisor_code TEXT;
  v_final_role TEXT;
  v_default_nick TEXT;
  v_is_staff_no_cohort BOOLEAN;
  v_existing public.profiles%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ログイン状態を確認できません');
  END IF;

  -- 既存プロフィールがある場合は再実行による役職昇格・自己再承認を遮断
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

  v_email := COALESCE(auth.jwt() ->> 'email', '');
  SELECT value INTO v_member_code FROM public.app_secrets WHERE key = 'member_passcode';
  SELECT value INTO v_staff_code FROM public.app_secrets WHERE key = 'staff_passcode';
  SELECT value INTO v_advisor_code FROM public.app_secrets WHERE key = 'advisor_passcode';

  IF v_advisor_code IS NOT NULL AND v_advisor_code <> '' AND p_passcode = v_advisor_code THEN
    IF p_role IN ('trainer', 'accompanist') THEN
      v_final_role := p_role;
    ELSE
      v_final_role := 'advisor';
    END IF;
  ELSIF v_staff_code IS NOT NULL AND v_staff_code <> '' AND p_passcode = v_staff_code THEN
    IF p_role NOT IN ('trainer', 'accompanist') THEN
      RETURN jsonb_build_object('ok', false, 'error', '合言葉（または専用パスコード）が一致しません');
    END IF;
    v_final_role := p_role;
  ELSIF v_member_code IS NOT NULL AND v_member_code <> '' AND p_passcode = v_member_code THEN
    IF p_role IN ('advisor', 'trainer', 'accompanist') THEN
      RETURN jsonb_build_object('ok', false, 'error', '合言葉（または専用パスコード）が一致しません');
    END IF;
    -- 部員合言葉での初回登録は一般部員（member）に固定（学指揮・パーリー等は登録後に名簿管理から付与）
    v_final_role := 'member';
  ELSE
    RETURN jsonb_build_object('ok', false, 'error', '合言葉（または専用パスコード）が一致しません');
  END IF;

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

  SELECT * INTO v_existing FROM public.profiles WHERE id = v_uid;

  RETURN jsonb_build_object(
    'ok', true,
    'profile', to_jsonb(v_existing)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.activate_member_profile(text, text, text, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_member_profile(text, text, text, integer, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
