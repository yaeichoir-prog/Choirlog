-- ============================================================================
-- ChoirLog v20.181: 事前作成RPCの基本パート検証を日本語PARTS準拠＋英語別名正規化へ修正
-- 対象: public.advisor_create_placeholder_member（9引数版・同一シグネチャ）
-- ============================================================================

CREATE OR REPLACE FUNCTION public.advisor_create_placeholder_member(
  p_nickname text,
  p_role text DEFAULT 'member'::text,
  p_cohort integer DEFAULT NULL::integer,
  p_part text DEFAULT ''::text,
  p_class_no integer DEFAULT NULL::integer,
  p_seat_no integer DEFAULT NULL::integer,
  p_is_external_staff boolean DEFAULT false,
  p_member_status text DEFAULT 'active'::text,
  p_leave_date date DEFAULT NULL::date
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_nick text := btrim(COALESCE(p_nickname, ''));
  v_role text := btrim(COALESCE(p_role, 'member'));
  v_part text := btrim(COALESCE(p_part, ''));
  v_status text := btrim(COALESCE(p_member_status, 'active'));
  v_leave_date date := NULL;
  v_cohort integer := p_cohort;
  v_class integer := p_class_no;
  v_seat integer := p_seat_no;
  v_new_id uuid;
  v_created public.profiles%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.is_advisor() THEN
    RETURN jsonb_build_object('ok', false, 'error', '未登録アカウントの事前作成は顧問のみ実行できます');
  END IF;

  IF v_nick = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', '氏名（フルネーム）を入力してください');
  END IF;

  IF char_length(v_nick) > 24 THEN
    RETURN jsonb_build_object('ok', false, 'error', '氏名は24文字以内で入力してください');
  END IF;

  IF v_status NOT IN ('active', 'leave') THEN
    RETURN jsonb_build_object('ok', false, 'error', '在籍状態は現役（active）または休部（leave）のみ指定できます');
  END IF;

  IF v_role = 'advisor' THEN
    v_cohort := NULL;
    v_part := '';
    v_class := NULL;
    v_seat := NULL;
    v_status := 'active';
    v_leave_date := NULL;
  ELSIF COALESCE(p_is_external_staff, false) OR v_role = 'trainer' THEN
    IF v_role NOT IN ('trainer', 'accompanist') THEN
      RETURN jsonb_build_object('ok', false, 'error', '外部スタッフ区分はボイストレーナーまたは伴奏者を選択してください');
    END IF;
    v_cohort := NULL;
    v_part := '';
    v_class := NULL;
    v_seat := NULL;
    v_status := 'active';
    v_leave_date := NULL;
  ELSE
    IF v_role NOT IN ('member', 'conductor', 'partLeader', 'exercise', 'accompanist') THEN
      v_role := 'member';
    END IF;
    IF v_status = 'leave' THEN
      v_role := 'member';
      v_leave_date := p_leave_date;
    ELSE
      v_leave_date := NULL;
    END IF;
    IF v_cohort IS NULL OR v_cohort <= 0 THEN
      RETURN jsonb_build_object('ok', false, 'error', '部員の期生を選択してください');
    END IF;
    v_part := CASE lower(v_part)
      WHEN 'soprano' THEN 'ソプラノ'
      WHEN 'alto' THEN 'アルト'
      WHEN 'tenor' THEN 'テノール'
      WHEN 'bass' THEN 'バス'
      ELSE v_part
    END;
    IF v_part NOT IN ('', 'ソプラノ', 'アルト', 'テノール', 'バス') THEN
      RETURN jsonb_build_object('ok', false, 'error', '基本パートの指定が不正です');
    END IF;
    IF (v_class IS NOT NULL AND v_seat IS NULL) OR (v_class IS NULL AND v_seat IS NOT NULL) THEN
      RETURN jsonb_build_object('ok', false, 'error', '組と出席番号は両方入力してください（未設定の場合は両方空にしてください）');
    END IF;
    IF (v_class IS NOT NULL AND (v_class < 1 OR v_class > 20))
       OR (v_seat IS NOT NULL AND (v_seat < 1 OR v_seat > 60)) THEN
      RETURN jsonb_build_object('ok', false, 'error', '組（1〜20）と出席番号（1〜60）を正しく入力してください');
    END IF;
  END IF;

  v_new_id := gen_random_uuid();

  INSERT INTO public.profiles (
    id, auth_user_id, is_placeholder, email, nickname, part, cohort,
    class_no, seat_no, role, sub_roles, song_parts, member_status, leave_date, is_approved, updated_at
  )
  VALUES (
    v_new_id, NULL, true, '', v_nick, v_part, v_cohort,
    v_class, v_seat, v_role, '[]'::jsonb, '{}'::jsonb, v_status, v_leave_date, true, now()
  )
  RETURNING * INTO v_created;

  IF to_regclass('public.security_audit_logs') IS NOT NULL THEN
    INSERT INTO public.security_audit_logs (actor_id, action, target_user_id, meta)
    VALUES (
      v_uid,
      'advisor_create_placeholder_member',
      NULL,
      jsonb_build_object(
        'placeholder_id', v_new_id,
        'nickname', v_nick,
        'role', v_role,
        'cohort', v_cohort,
        'member_status', v_status,
        'leave_date', v_leave_date
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'profile', to_jsonb(v_created) - 'email'
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.advisor_create_placeholder_member(text, text, integer, text, integer, integer, boolean, text, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.advisor_create_placeholder_member(text, text, integer, text, integer, integer, boolean, text, date) TO authenticated;

NOTIFY pgrst, 'reload schema';
