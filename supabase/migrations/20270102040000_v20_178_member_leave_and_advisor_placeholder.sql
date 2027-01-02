-- ============================================================================
-- ChoirLog v20.178: 休部（leave）ステータス追加 ＆ 顧問アカウント事前作成対応
--   1. public.profiles の member_status CHECK 制約に 'leave'（休部・助っ人等）を追加
--   2. guard_profiles_privilege_columns / guard_profiles_prevent_last_advisor_delete で
--      事前作成（is_placeholder = true）顧問枠を「最後の現役顧問」カウントから除外
--   3. public.advisor_create_placeholder_member を 8引数版へ拡張（旧7引数版DROP）
--      - p_member_status ('active' | 'leave') を追加（生徒で leave 時は role='member' へ正規化）
--      - 顧問（role='advisor'）の事前作成を許可（cohort/part/class/seat=NULL, status='active'）
--   4. public.advisor_delete_member_profile を事前作成顧問の削除可能へ微修正（実顧問保護は維持）
--   5. public.activate_member_profile（9引数版）を拡張
--      - Step A: advisor 合言葉でも未紐づけの顧問事前作成枠を候補検出
--      - Step B: 区分別の厳格一致検証（advisor / trainer / accompanist / student）
--      - Step B: 事前作成生徒の member_status（leave 等）を本人紐づけ後も引き継ぐ
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2027-01-02（冪等・再実行可能・非破壊）
-- ============================================================================

-- ============================================================================
-- 1. profiles.member_status CHECK 制約拡張（active / leave / retired）＆ leave_date 追加
-- ============================================================================
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS leave_date date;

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_member_status_check;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_member_status_check
  CHECK (member_status = ANY (ARRAY['active'::text, 'leave'::text, 'retired'::text]));

-- ============================================================================
-- 2. 最後の現役顧問ガード補強（事前作成顧問枠をカウントから除外）
-- ============================================================================
CREATE OR REPLACE FUNCTION public.guard_profiles_privilege_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_is_adv boolean;
  v_can_manage boolean;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  -- 最後の現役承認済み顧問（実アカウント）の降格・引退・未承認化を全経路で遮断
  IF OLD.role = 'advisor'::text
     AND OLD.is_approved = TRUE
     AND COALESCE(OLD.is_placeholder, false) = false
     AND COALESCE(OLD.member_status, 'active'::text) <> 'retired'::text
     AND (
       NEW.role IS DISTINCT FROM 'advisor'::text
       OR NEW.is_approved IS DISTINCT FROM TRUE
       OR COALESCE(NEW.member_status, 'active'::text) = 'retired'::text
     )
  THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id <> OLD.id
        AND p.role = 'advisor'::text
        AND p.is_approved = TRUE
        AND COALESCE(p.is_placeholder, false) = false
        AND COALESCE(p.member_status, 'active'::text) <> 'retired'::text
    ) THEN
      RAISE EXCEPTION '最後の現役顧問は役職変更・引退できません（先に後任顧問を設定してください）';
    END IF;
  END IF;

  v_is_adv := public.is_advisor();
  IF v_is_adv THEN
    RETURN NEW;
  END IF;

  IF NEW.is_approved IS DISTINCT FROM OLD.is_approved THEN
    RAISE EXCEPTION '承認状態（is_approved）の変更は顧問専用です';
  END IF;

  v_can_manage := public.can_manage_member_roles();

  IF NOT v_can_manage THEN
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION '役職（role）の自己変更はできません';
    END IF;
    IF COALESCE(NEW.sub_roles, '[]'::jsonb) IS DISTINCT FROM COALESCE(OLD.sub_roles, '[]'::jsonb) THEN
      RAISE EXCEPTION '兼任役職（sub_roles）の自己変更はできません';
    END IF;
    IF COALESCE(NEW.member_status, 'active'::text) IS DISTINCT FROM COALESCE(OLD.member_status, 'active'::text) THEN
      RAISE EXCEPTION '在籍状態（member_status）の自己変更はできません';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.role IN ('advisor'::text, 'trainer'::text)
     OR (OLD.role = 'accompanist'::text AND OLD.cohort IS NULL) THEN
    IF NEW.id <> v_uid THEN
      RAISE EXCEPTION '顧問・外部指導スタッフのプロフィールは変更できません';
    END IF;
  END IF;

  IF NEW.role IN ('advisor'::text, 'trainer'::text)
     AND NEW.role IS DISTINCT FROM OLD.role THEN
    RAISE EXCEPTION '顧問・トレーナー権限の付与は顧問専用です';
  END IF;

  IF NEW.role = 'accompanist'::text AND NEW.cohort IS NULL
     AND NOT (OLD.role = 'accompanist'::text AND OLD.cohort IS NULL) THEN
    RAISE EXCEPTION '外部伴奏者権限の付与は顧問専用です';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_profiles_privilege_columns() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.guard_profiles_prevent_last_advisor_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RETURN OLD;
  END IF;

  IF OLD.role = 'advisor'::text
     AND OLD.is_approved = TRUE
     AND COALESCE(OLD.is_placeholder, false) = false
     AND COALESCE(OLD.member_status, 'active'::text) <> 'retired'::text
  THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id <> OLD.id
        AND p.role = 'advisor'::text
        AND p.is_approved = TRUE
        AND COALESCE(p.is_placeholder, false) = false
        AND COALESCE(p.member_status, 'active'::text) <> 'retired'::text
    ) THEN
      RAISE EXCEPTION '最後の現役顧問は削除できません（先に後任顧問を設定してください）';
    END IF;
  END IF;
  RETURN OLD;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_profiles_prevent_last_advisor_delete() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_profiles_prevent_last_advisor_delete ON public.profiles;
CREATE TRIGGER trg_guard_profiles_prevent_last_advisor_delete
  BEFORE DELETE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_profiles_prevent_last_advisor_delete();

-- ============================================================================
-- 3. 顧問専用: 未登録メンバーアカウントの事前作成 RPC（9引数版・休部＆休部日＆顧問対応）
-- ============================================================================
DROP FUNCTION IF EXISTS public.advisor_create_placeholder_member(text, text, integer, text, integer, integer, boolean);
DROP FUNCTION IF EXISTS public.advisor_create_placeholder_member(text, text, integer, text, integer, integer, boolean, text);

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
    IF v_part NOT IN ('', 'Soprano', 'Alto', 'Tenor', 'Bass') THEN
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

-- ============================================================================
-- 4. advisor_delete_member_profile 更新（事前作成顧問の誤作成削除を許可・実顧問保護維持）
-- ============================================================================
CREATE OR REPLACE FUNCTION public.advisor_delete_member_profile(
  p_target_uid uuid,
  p_merge_into_uid uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_target public.profiles%ROWTYPE;
  v_merge public.profiles%ROWTYPE;
  v_target_txt text;
  v_merge_txt text;
  v_task record;
  v_new_assignees jsonb;
  v_new_subs jsonb;
  v_target_is_placeholder boolean := false;
BEGIN
  IF v_uid IS NULL OR NOT public.is_advisor() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'メンバー削除は顧問のみ実行できます');
  END IF;

  IF p_target_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', '削除対象のメンバーが指定されていません');
  END IF;

  IF p_target_uid = v_uid THEN
    RETURN jsonb_build_object('ok', false, 'error', '現在ログイン中のあなた自身のアカウントは削除できません');
  END IF;

  SELECT * INTO v_target
  FROM public.profiles
  WHERE id = p_target_uid
  FOR UPDATE;

  IF v_target.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象のメンバーは既に削除されているか存在しません');
  END IF;

  IF v_target.role = 'advisor' AND NOT COALESCE(v_target.is_placeholder, false) THEN
    RETURN jsonb_build_object('ok', false, 'error', '誤削除防止のため顧問役職のままでは削除できません（先に役職を変更してください）');
  END IF;

  v_target_txt := p_target_uid::text;
  v_target_is_placeholder := COALESCE(v_target.is_placeholder, false);

  PERFORM set_config('app.choirlog_claim_merge', '1', true);

  IF p_merge_into_uid IS NOT NULL THEN
    IF p_merge_into_uid = p_target_uid THEN
      RETURN jsonb_build_object('ok', false, 'error', '引継ぎ先に削除対象と同じアカウントは指定できません');
    END IF;
    SELECT * INTO v_merge
    FROM public.profiles
    WHERE id = p_merge_into_uid;
    IF v_merge.id IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'error', '引継ぎ先のメンバーが見つかりません');
    END IF;
    v_merge_txt := p_merge_into_uid::text;

    UPDATE public.memos SET author_id = p_merge_into_uid WHERE author_id = p_target_uid;
    UPDATE public.absences SET member_id = p_merge_into_uid WHERE member_id = p_target_uid;
    UPDATE public.absences SET reported_by = p_merge_into_uid WHERE reported_by = p_target_uid;
    UPDATE public.advisor_messages SET author_id = p_merge_into_uid WHERE author_id = p_target_uid;
    UPDATE public.admin_tasks SET created_by = p_merge_into_uid WHERE created_by = p_target_uid;
    UPDATE public.admin_tasks SET completed_by = p_merge_into_uid WHERE completed_by = p_target_uid;

    IF to_regclass('public.advisor_collections') IS NOT NULL THEN
      UPDATE public.advisor_collections
      SET entries = replace(entries::text, '"' || v_target_txt || '"', '"' || v_merge_txt || '"')::jsonb
      WHERE entries IS NOT NULL AND entries::text LIKE '%' || v_target_txt || '%';
    END IF;

    IF to_regclass('public.choir_events') IS NOT NULL THEN
      UPDATE public.choir_events
      SET day_schedule = replace(day_schedule::text, '"' || v_target_txt || '"', '"' || v_merge_txt || '"')::jsonb
      WHERE day_schedule IS NOT NULL AND day_schedule::text LIKE '%' || v_target_txt || '%';
    END IF;

    IF to_regclass('public.daily_plans') IS NOT NULL THEN
      UPDATE public.daily_plans
      SET day_schedule = replace(day_schedule::text, '"' || v_target_txt || '"', '"' || v_merge_txt || '"')::jsonb
      WHERE day_schedule IS NOT NULL AND day_schedule::text LIKE '%' || v_target_txt || '%';
    END IF;
  END IF;

  FOR v_task IN
    SELECT id, assignee_ids, subtasks
    FROM public.admin_tasks
    WHERE (jsonb_typeof(assignee_ids) = 'array' AND assignee_ids ? v_target_txt)
       OR (jsonb_typeof(subtasks) = 'array' AND subtasks::text LIKE '%' || v_target_txt || '%')
    FOR UPDATE
  LOOP
    SELECT COALESCE(jsonb_agg(DISTINCT val), '[]'::jsonb)
    INTO v_new_assignees
    FROM (
      SELECT CASE WHEN elem = v_target_txt THEN v_merge_txt ELSE elem END AS val
      FROM jsonb_array_elements_text(
        CASE WHEN jsonb_typeof(v_task.assignee_ids) = 'array' THEN v_task.assignee_ids ELSE '[]'::jsonb END
      ) AS elem
    ) s
    WHERE val IS NOT NULL AND val <> '';

    SELECT COALESCE(
      jsonb_agg(
        CASE
          WHEN jsonb_typeof(sub_elem) = 'object' AND jsonb_typeof(sub_elem -> 'assignee_ids') = 'array' THEN
            jsonb_set(
              sub_elem,
              '{assignee_ids}',
              COALESCE((
                SELECT jsonb_agg(DISTINCT sval)
                FROM (
                  SELECT CASE WHEN a = v_target_txt THEN v_merge_txt ELSE a END AS sval
                  FROM jsonb_array_elements_text(sub_elem -> 'assignee_ids') AS a
                ) sa
                WHERE sval IS NOT NULL AND sval <> ''
              ), '[]'::jsonb),
              true
            )
          ELSE sub_elem
        END
      ),
      '[]'::jsonb
    )
    INTO v_new_subs
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(v_task.subtasks) = 'array' THEN v_task.subtasks ELSE '[]'::jsonb END
    ) AS sub_elem;

    UPDATE public.admin_tasks
    SET assignee_ids = v_new_assignees,
        subtasks = v_new_subs,
        updated_at = now()
    WHERE id = v_task.id;
  END LOOP;

  DELETE FROM public.profiles WHERE id = p_target_uid;

  IF NOT v_target_is_placeholder THEN
    DELETE FROM auth.users WHERE id = COALESCE(v_target.auth_user_id, p_target_uid);
  END IF;

  PERFORM set_config('app.choirlog_claim_merge', '', true);

  RETURN jsonb_build_object(
    'ok', true,
    'deletedId', v_target_txt,
    'deletedNickname', COALESCE(v_target.nickname, ''),
    'mergedIntoId', v_merge_txt
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.advisor_delete_member_profile(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.advisor_delete_member_profile(uuid, uuid) TO authenticated;

-- ============================================================================
-- 5. activate_member_profile（9引数版）拡張（顧問紐づけ対応・休部ステータス継承）
-- ============================================================================
CREATE OR REPLACE FUNCTION public.activate_member_profile(
  p_passcode text,
  p_nickname text DEFAULT NULL::text,
  p_part text DEFAULT NULL::text,
  p_cohort integer DEFAULT NULL::integer,
  p_role text DEFAULT 'member'::text,
  p_class_no integer DEFAULT NULL::integer,
  p_seat_no integer DEFAULT NULL::integer,
  p_claim_placeholder_id uuid DEFAULT NULL::uuid,
  p_skip_claim boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_email text;
  v_lock public.passcode_attempt_locks%ROWTYPE;
  v_next_fails integer;
  v_final_role text := NULL;
  v_passcode_tier text := NULL;
  v_default_nick text;
  v_is_staff_no_cohort boolean;
  v_existing public.profiles%ROWTYPE;
  v_common_err constant text := '合言葉（または選択した登録区分）が一致しません';
  v_norm_nick text;
  v_candidates jsonb := '[]'::jsonb;
  v_ph public.profiles%ROWTYPE;
  v_old_id uuid;
  v_old_txt text;
  v_uid_txt text;
  v_claim_nick text;
  v_claim_role text;
  v_claim_part text;
  v_claim_cohort integer;
  v_claim_class integer;
  v_claim_seat integer;
  v_task record;
  v_new_assignees jsonb;
  v_new_subs jsonb;
  v_new_comments jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ログイン状態を確認できません');
  END IF;

  SELECT * INTO v_existing
  FROM public.profiles
  WHERE id = v_uid OR auth_user_id = v_uid
  LIMIT 1;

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
    v_passcode_tier := 'advisor';
    IF p_role IN ('trainer', 'accompanist') THEN
      v_final_role := p_role;
    ELSE
      v_final_role := 'advisor';
    END IF;
  ELSIF public.private_verify_passcode_hash(p_passcode, 'staff_passcode_hash', 'staff_passcode') THEN
    v_passcode_tier := 'staff';
    IF p_role IN ('trainer', 'accompanist') THEN
      v_final_role := p_role;
    END IF;
  ELSIF public.private_verify_passcode_hash(p_passcode, 'member_passcode_hash', 'member_passcode') THEN
    v_passcode_tier := 'member';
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

  -- Step A: 未紐づけの事前作成アカウント候補を検出（「これあなたですか？」確認）
  IF p_claim_placeholder_id IS NULL AND NOT COALESCE(p_skip_claim, false) THEN
    v_norm_nick := regexp_replace(lower(COALESCE(p_nickname, '')), '[\s　]+', '', 'g');

    IF v_is_staff_no_cohort THEN
      SELECT COALESCE(
        jsonb_agg(to_jsonb(c) ORDER BY c.score DESC, c.updated_at DESC),
        '[]'::jsonb
      )
      INTO v_candidates
      FROM (
        SELECT
          p.id,
          p.nickname,
          p.cohort,
          p.part,
          p.role,
          p.member_status,
          p.leave_date,
          COALESCE(p.sub_roles, '[]'::jsonb) AS sub_roles,
          p.class_no,
          p.seat_no,
          (
            SELECT count(*)::integer
            FROM public.admin_tasks t
            WHERE (jsonb_typeof(t.assignee_ids) = 'array' AND t.assignee_ids ? p.id::text)
               OR (jsonb_typeof(t.subtasks) = 'array' AND t.subtasks::text LIKE '%' || p.id::text || '%')
          ) AS task_count,
          CASE
            WHEN v_norm_nick <> '' AND regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g') = v_norm_nick THEN 100
            WHEN length(v_norm_nick) >= 2 AND length(regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g')) >= 2
              AND (
                strpos(regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g'), v_norm_nick) > 0
                OR strpos(v_norm_nick, regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g')) > 0
              ) THEN 70
            ELSE 30
          END AS score,
          p.updated_at
        FROM public.profiles p
        WHERE COALESCE(p.is_placeholder, false) = true
          AND p.auth_user_id IS NULL
          AND COALESCE(p.member_status, 'active') <> 'retired'
          AND p.role = v_final_role
          AND p.cohort IS NULL
        ORDER BY score DESC, p.updated_at DESC
        LIMIT 5
      ) c;
    ELSE
      SELECT COALESCE(
        jsonb_agg(to_jsonb(c) ORDER BY c.score DESC, c.updated_at DESC),
        '[]'::jsonb
      )
      INTO v_candidates
      FROM (
        SELECT
          p.id,
          p.nickname,
          p.cohort,
          p.part,
          p.role,
          p.member_status,
          p.leave_date,
          COALESCE(p.sub_roles, '[]'::jsonb) AS sub_roles,
          p.class_no,
          p.seat_no,
          (
            SELECT count(*)::integer
            FROM public.admin_tasks t
            WHERE (jsonb_typeof(t.assignee_ids) = 'array' AND t.assignee_ids ? p.id::text)
               OR (jsonb_typeof(t.subtasks) = 'array' AND t.subtasks::text LIKE '%' || p.id::text || '%')
          ) AS task_count,
          GREATEST(
            CASE WHEN v_norm_nick <> '' AND regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g') = v_norm_nick THEN 100 ELSE 0 END,
            CASE WHEN p_cohort IS NOT NULL AND p_class_no IS NOT NULL AND p_seat_no IS NOT NULL
                   AND p.cohort = p_cohort AND p.class_no = p_class_no AND p.seat_no = p_seat_no THEN 95 ELSE 0 END,
            CASE WHEN length(v_norm_nick) >= 2 AND length(regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g')) >= 2
                   AND (
                     strpos(regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g'), v_norm_nick) > 0
                     OR strpos(v_norm_nick, regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g')) > 0
                   ) THEN 75 ELSE 0 END,
            CASE WHEN (p.cohort IS NULL OR p_cohort IS NULL OR p.cohort = p_cohort)
                   AND length(v_norm_nick) >= 2 AND length(regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g')) >= 2
                   AND (
                     left(regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g'), 2) = left(v_norm_nick, 2)
                     OR right(regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g'), 2) = right(v_norm_nick, 2)
                   ) THEN 40 ELSE 0 END
          ) AS score,
          p.updated_at
        FROM public.profiles p
        WHERE COALESCE(p.is_placeholder, false) = true
          AND p.auth_user_id IS NULL
          AND COALESCE(p.member_status, 'active') <> 'retired'
          AND p.role NOT IN ('advisor', 'trainer')
          AND NOT (p.role = 'accompanist' AND p.cohort IS NULL)
          AND (
            (v_norm_nick <> '' AND regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g') = v_norm_nick)
            OR (
              p_cohort IS NOT NULL AND p_class_no IS NOT NULL AND p_seat_no IS NOT NULL
              AND p.cohort = p_cohort AND p.class_no = p_class_no AND p.seat_no = p_seat_no
            )
            OR (
              length(v_norm_nick) >= 2 AND length(regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g')) >= 2
              AND (
                strpos(regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g'), v_norm_nick) > 0
                OR strpos(v_norm_nick, regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g')) > 0
              )
            )
            OR (
              (p.cohort IS NULL OR p_cohort IS NULL OR p.cohort = p_cohort)
              AND length(v_norm_nick) >= 2 AND length(regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g')) >= 2
              AND (
                left(regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g'), 2) = left(v_norm_nick, 2)
                OR right(regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g'), 2) = right(v_norm_nick, 2)
              )
            )
          )
        ORDER BY score DESC, p.updated_at DESC
        LIMIT 5
      ) c;
    END IF;

    IF jsonb_array_length(v_candidates) > 0 THEN
      RETURN jsonb_build_object(
        'ok', true,
        'needs_claim_confirm', true,
        'candidates', v_candidates
      );
    END IF;
  END IF;

  -- Step B: 事前作成アカウントとの本人紐づけ＆全参照の原子的統合
  IF p_claim_placeholder_id IS NOT NULL THEN
    SELECT * INTO v_ph
    FROM public.profiles
    WHERE id = p_claim_placeholder_id
    FOR UPDATE;

    IF v_ph.id IS NULL
       OR NOT COALESCE(v_ph.is_placeholder, false)
       OR v_ph.auth_user_id IS NOT NULL
       OR COALESCE(v_ph.member_status, 'active') = 'retired' THEN
      RETURN jsonb_build_object('ok', false, 'error', '選択した事前作成アカウントは既に紐づけ済みか存在しません');
    END IF;

    IF v_is_staff_no_cohort THEN
      IF v_final_role = 'advisor' THEN
        IF NOT (v_ph.role = 'advisor' AND v_ph.cohort IS NULL) THEN
          RETURN jsonb_build_object('ok', false, 'error', '選択したアカウント区分と合言葉が一致しません');
        END IF;
      ELSE
        IF NOT (v_ph.role IN ('trainer', 'accompanist') AND v_ph.cohort IS NULL) THEN
          RETURN jsonb_build_object('ok', false, 'error', '選択したアカウント区分と合言葉が一致しません');
        END IF;
        IF v_passcode_tier = 'staff' AND v_ph.role <> v_final_role THEN
          RETURN jsonb_build_object('ok', false, 'error', '選択したスタッフ区分と事前作成アカウントの区分が一致しません');
        END IF;
      END IF;
    ELSE
      IF v_ph.role IN ('advisor', 'trainer') OR (v_ph.role = 'accompanist' AND v_ph.cohort IS NULL) THEN
        RETURN jsonb_build_object('ok', false, 'error', '部員用合言葉では指導・外部スタッフ枠へ紐づけできません');
      END IF;
    END IF;

    v_old_id := v_ph.id;
    v_old_txt := v_old_id::text;
    v_uid_txt := v_uid::text;

    v_claim_nick := COALESCE(NULLIF(TRIM(p_nickname), ''), NULLIF(TRIM(v_ph.nickname), ''), v_default_nick);
    v_claim_role := COALESCE(NULLIF(v_ph.role, ''), v_final_role);
    v_claim_part := CASE WHEN v_is_staff_no_cohort THEN '' ELSE COALESCE(NULLIF(TRIM(p_part), ''), COALESCE(v_ph.part, '')) END;
    v_claim_cohort := CASE WHEN v_is_staff_no_cohort THEN NULL ELSE COALESCE(p_cohort, v_ph.cohort) END;
    v_claim_class := CASE WHEN v_is_staff_no_cohort THEN NULL ELSE COALESCE(p_class_no, v_ph.class_no) END;
    v_claim_seat := CASE WHEN v_is_staff_no_cohort THEN NULL ELSE COALESCE(p_seat_no, v_ph.seat_no) END;

    INSERT INTO public.profiles (
      id, auth_user_id, is_placeholder, email, nickname, part, cohort, class_no, seat_no,
      role, sub_roles, song_parts, birth_month, birth_day, calendar_mark,
      member_status, leave_date, is_approved, updated_at
    )
    VALUES (
      v_uid, v_uid, false, COALESCE(v_email, ''), v_claim_nick, v_claim_part,
      v_claim_cohort, v_claim_class, v_claim_seat, v_claim_role,
      COALESCE(v_ph.sub_roles, '[]'::jsonb),
      COALESCE(v_ph.song_parts, '{}'::jsonb),
      v_ph.birth_month, v_ph.birth_day, v_ph.calendar_mark,
      CASE WHEN v_is_staff_no_cohort THEN 'active' ELSE COALESCE(NULLIF(v_ph.member_status, ''), 'active') END,
      CASE WHEN v_is_staff_no_cohort OR COALESCE(v_ph.member_status, 'active') <> 'leave' THEN NULL ELSE v_ph.leave_date END,
      true, now()
    )
    RETURNING * INTO v_existing;

    PERFORM set_config('app.choirlog_claim_merge', '1', true);

    -- 1. admin_tasks（作成者・完了者・親担当・サブタスク担当/完了者・コメント投稿者）
    UPDATE public.admin_tasks SET created_by = v_uid WHERE created_by = v_old_id;
    UPDATE public.admin_tasks SET completed_by = v_uid WHERE completed_by = v_old_id;

    FOR v_task IN
      SELECT id, assignee_ids, subtasks, comments
      FROM public.admin_tasks
      WHERE (jsonb_typeof(assignee_ids) = 'array' AND assignee_ids ? v_old_txt)
         OR (subtasks IS NOT NULL AND subtasks::text LIKE '%' || v_old_txt || '%')
         OR (comments IS NOT NULL AND comments::text LIKE '%' || v_old_txt || '%')
      FOR UPDATE
    LOOP
      SELECT COALESCE(jsonb_agg(DISTINCT val), '[]'::jsonb)
      INTO v_new_assignees
      FROM (
        SELECT CASE WHEN elem = v_old_txt THEN v_uid_txt ELSE elem END AS val
        FROM jsonb_array_elements_text(
          CASE WHEN jsonb_typeof(v_task.assignee_ids) = 'array' THEN v_task.assignee_ids ELSE '[]'::jsonb END
        ) AS elem
      ) s
      WHERE val IS NOT NULL AND val <> '';

      SELECT COALESCE(
        jsonb_agg(
          CASE
            WHEN jsonb_typeof(sub_elem) = 'object' THEN
              (
                CASE
                  WHEN jsonb_typeof(sub_elem -> 'assignee_ids') = 'array' THEN
                    jsonb_set(
                      sub_elem,
                      '{assignee_ids}',
                      COALESCE((
                        SELECT jsonb_agg(DISTINCT sval)
                        FROM (
                          SELECT CASE WHEN a = v_old_txt THEN v_uid_txt ELSE a END AS sval
                          FROM jsonb_array_elements_text(sub_elem -> 'assignee_ids') AS a
                        ) sa
                        WHERE sval IS NOT NULL AND sval <> ''
                      ), '[]'::jsonb),
                      true
                    )
                  ELSE sub_elem
                END
              )
              || (CASE WHEN COALESCE(sub_elem ->> 'assignee_id', '') = v_old_txt THEN jsonb_build_object('assignee_id', v_uid_txt) ELSE '{}'::jsonb END)
              || (CASE WHEN COALESCE(sub_elem ->> 'done_by', '') = v_old_txt THEN jsonb_build_object('done_by', v_uid_txt) ELSE '{}'::jsonb END)
            ELSE sub_elem
          END
        ),
        '[]'::jsonb
      )
      INTO v_new_subs
      FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(v_task.subtasks) = 'array' THEN v_task.subtasks ELSE '[]'::jsonb END
      ) AS sub_elem;

      v_new_comments := CASE
        WHEN v_task.comments IS NOT NULL AND v_task.comments::text LIKE '%' || v_old_txt || '%'
          THEN replace(v_task.comments::text, '"' || v_old_txt || '"', '"' || v_uid_txt || '"')::jsonb
        ELSE v_task.comments
      END;

      UPDATE public.admin_tasks
      SET assignee_ids = v_new_assignees,
          subtasks = v_new_subs,
          comments = v_new_comments,
          updated_at = now()
      WHERE id = v_task.id;
    END LOOP;

    -- 2. absences
    IF to_regclass('public.absences') IS NOT NULL THEN
      UPDATE public.absences SET member_id = v_uid, member_name = v_claim_nick WHERE member_id = v_old_id;
      UPDATE public.absences SET reported_by = v_uid WHERE reported_by = v_old_id;
    END IF;

    -- 3. memos & advisor_messages
    IF to_regclass('public.memos') IS NOT NULL THEN
      UPDATE public.memos SET author_id = v_uid WHERE author_id = v_old_id;
    END IF;
    IF to_regclass('public.advisor_messages') IS NOT NULL THEN
      UPDATE public.advisor_messages SET author_id = v_uid WHERE author_id = v_old_id;
    END IF;

    -- 4. advisor_collections.entries
    IF to_regclass('public.advisor_collections') IS NOT NULL THEN
      UPDATE public.advisor_collections
      SET entries = replace(entries::text, '"' || v_old_txt || '"', '"' || v_uid_txt || '"')::jsonb
      WHERE entries IS NOT NULL AND entries::text LIKE '%' || v_old_txt || '%';
    END IF;

    -- 5. choir_events.day_schedule & daily_plans.(day_schedule, part_plans)
    IF to_regclass('public.choir_events') IS NOT NULL THEN
      UPDATE public.choir_events
      SET day_schedule = replace(day_schedule::text, '"' || v_old_txt || '"', '"' || v_uid_txt || '"')::jsonb
      WHERE day_schedule IS NOT NULL AND day_schedule::text LIKE '%' || v_old_txt || '%';
    END IF;
    IF to_regclass('public.daily_plans') IS NOT NULL THEN
      UPDATE public.daily_plans
      SET day_schedule = CASE
            WHEN day_schedule IS NOT NULL AND day_schedule::text LIKE '%' || v_old_txt || '%'
              THEN replace(day_schedule::text, '"' || v_old_txt || '"', '"' || v_uid_txt || '"')::jsonb
            ELSE day_schedule
          END,
          part_plans = CASE
            WHEN part_plans IS NOT NULL AND part_plans::text LIKE '%' || v_old_txt || '%'
              THEN replace(part_plans::text, '"' || v_old_txt || '"', '"' || v_uid_txt || '"')::jsonb
            ELSE part_plans
          END
      WHERE (day_schedule IS NOT NULL AND day_schedule::text LIKE '%' || v_old_txt || '%')
         OR (part_plans IS NOT NULL AND part_plans::text LIKE '%' || v_old_txt || '%');
    END IF;

    -- 6. advisor_office_settings.(lecturer_profiles, circulation_members)
    IF to_regclass('public.advisor_office_settings') IS NOT NULL THEN
      UPDATE public.advisor_office_settings
      SET lecturer_profiles = CASE
            WHEN lecturer_profiles IS NOT NULL AND lecturer_profiles::text LIKE '%' || v_old_txt || '%'
              THEN replace(lecturer_profiles::text, '"' || v_old_txt || '"', '"' || v_uid_txt || '"')::jsonb
            ELSE lecturer_profiles
          END,
          circulation_members = CASE
            WHEN circulation_members IS NOT NULL AND circulation_members::text LIKE '%' || v_old_txt || '%'
              THEN replace(circulation_members::text, '"' || v_old_txt || '"', '"' || v_uid_txt || '"')::jsonb
            ELSE circulation_members
          END
      WHERE (lecturer_profiles IS NOT NULL AND lecturer_profiles::text LIKE '%' || v_old_txt || '%')
         OR (circulation_members IS NOT NULL AND circulation_members::text LIKE '%' || v_old_txt || '%');
    END IF;

    -- 事前作成枠を削除
    DELETE FROM public.profiles WHERE id = v_old_id AND is_placeholder = true;

    PERFORM set_config('app.choirlog_claim_merge', '', true);

    IF to_regclass('public.security_audit_logs') IS NOT NULL THEN
      INSERT INTO public.security_audit_logs (actor_id, action, target_user_id, meta)
      VALUES (
        v_uid,
        'claim_placeholder_profile',
        v_uid,
        jsonb_build_object('claimed_from_id', v_old_id, 'assigned_role', v_claim_role)
      );
    END IF;

    SELECT * INTO v_existing FROM public.profiles WHERE id = v_uid;

    RETURN jsonb_build_object(
      'ok', true,
      'claimed_from_id', v_old_id,
      'profile', to_jsonb(v_existing)
    );
  END IF;

  -- Step C: 通常の新規プロフィール作成
  INSERT INTO public.profiles (
    id, auth_user_id, is_placeholder, email, nickname, part, cohort,
    class_no, seat_no, role, member_status, is_approved, updated_at
  )
  VALUES (
    v_uid,
    v_uid,
    false,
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

REVOKE ALL ON FUNCTION public.activate_member_profile(text, text, text, integer, text, integer, integer, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_member_profile(text, text, text, integer, text, integer, integer, uuid, boolean) TO authenticated;

NOTIFY pgrst, 'reload schema';
