-- ============================================================================
-- ChoirLog v20.121: 画面・機能の可視性厳格化（生徒向け非公開の整理）
--   1. annual_teaching_plans（年間指導計画・月別予定表）の RLS ＆ save_annual_plan_atomic を顧問専用（public.is_advisor()）に限定
--   2. save_event_day_schedule / save_plan_day_schedule を権限所持者（public.can_manage_events()）限定に強化
--   3. milestone_drafts（未採用AI提案下書き）の SELECT RLS を編集権限者（public.can_manage_events()）限定に強化
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-30（冪等・再実行可能・非破壊）
-- ============================================================================

-- ============================================================================
-- 1. annual_teaching_plans の顧問専用化（RLS ＆ RPC）
-- ============================================================================
DO $$
DECLARE
  v_pol record;
BEGIN
  IF to_regclass('public.annual_teaching_plans') IS NOT NULL THEN
    FOR v_pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'annual_teaching_plans'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.annual_teaching_plans', v_pol.policyname);
    END LOOP;
  END IF;
END $$;

CREATE POLICY annual_teaching_plans_select_advisor ON public.annual_teaching_plans
  FOR SELECT TO authenticated
  USING (public.is_advisor());

CREATE POLICY annual_teaching_plans_insert_advisor ON public.annual_teaching_plans
  FOR INSERT TO authenticated
  WITH CHECK (public.is_advisor());

CREATE POLICY annual_teaching_plans_update_advisor ON public.annual_teaching_plans
  FOR UPDATE TO authenticated
  USING (public.is_advisor())
  WITH CHECK (public.is_advisor());

CREATE POLICY annual_teaching_plans_delete_advisor ON public.annual_teaching_plans
  FOR DELETE TO authenticated
  USING (public.is_advisor());

CREATE OR REPLACE FUNCTION public.save_annual_plan_atomic(
  p_plan jsonb,
  p_expected_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_fy integer;
  v_nick text := '顧問';
  v_existing public.annual_teaching_plans%ROWTYPE;
  v_has_existing boolean := false;
  v_saved public.annual_teaching_plans%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.is_advisor() THEN
    RETURN jsonb_build_object('ok', false, 'error', '年間指導計画の編集・保存は顧問専用です');
  END IF;

  IF p_plan IS NULL OR jsonb_typeof(p_plan) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'error', '年間指導計画データの形式が不正です');
  END IF;

  v_fy := COALESCE((p_plan ->> 'fiscal_year')::integer, 0);
  IF v_fy < 2000 OR v_fy > 2100 THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象年度が不正です');
  END IF;

  SELECT * INTO v_existing
  FROM public.annual_teaching_plans
  WHERE fiscal_year = v_fy
  FOR UPDATE;

  v_has_existing := FOUND;

  IF v_has_existing AND p_expected_updated_at IS NOT NULL AND v_existing.updated_at IS NOT NULL THEN
    IF date_trunc('milliseconds', v_existing.updated_at) <> date_trunc('milliseconds', p_expected_updated_at) THEN
      RETURN jsonb_build_object(
        'ok', false,
        'code', 'CONFLICT',
        'error', '他の担当者が先にこの年度の年間指導計画を保存しました。画面を更新して変更箇所を確認してください',
        'current', to_jsonb(v_existing)
      );
    END IF;
  END IF;

  SELECT COALESCE(NULLIF(btrim(nickname), ''), '顧問') INTO v_nick
  FROM public.profiles
  WHERE id = v_uid;

  INSERT INTO public.annual_teaching_plans (
    fiscal_year, club_name, school_name, advisor_names,
    annual_goal, activity_policy, safety_guidance_note, monthly_plans,
    updated_by, updated_at
  )
  VALUES (
    v_fy,
    COALESCE(NULLIF(btrim(COALESCE(p_plan ->> 'club_name', '')), ''), '合唱部'),
    btrim(COALESCE(p_plan ->> 'school_name', '')),
    btrim(COALESCE(p_plan ->> 'advisor_names', '')),
    btrim(COALESCE(p_plan ->> 'annual_goal', '')),
    btrim(COALESCE(p_plan ->> 'activity_policy', '')),
    btrim(COALESCE(p_plan ->> 'safety_guidance_note', '')),
    CASE WHEN jsonb_typeof(p_plan -> 'monthly_plans') = 'object' THEN p_plan -> 'monthly_plans' ELSE '{}'::jsonb END,
    v_nick,
    now()
  )
  ON CONFLICT (fiscal_year) DO UPDATE SET
    club_name = EXCLUDED.club_name,
    school_name = EXCLUDED.school_name,
    advisor_names = EXCLUDED.advisor_names,
    annual_goal = EXCLUDED.annual_goal,
    activity_policy = EXCLUDED.activity_policy,
    safety_guidance_note = EXCLUDED.safety_guidance_note,
    monthly_plans = EXCLUDED.monthly_plans,
    updated_by = EXCLUDED.updated_by,
    updated_at = now()
  RETURNING * INTO v_saved;

  RETURN jsonb_build_object('ok', true, 'plan', to_jsonb(v_saved));
END;
$function$;

REVOKE ALL ON FUNCTION public.save_annual_plan_atomic(jsonb, timestamp with time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_annual_plan_atomic(jsonb, timestamp with time zone) TO authenticated;

-- ============================================================================
-- 2. 当日予定ビルダー保存 RPC の権限所持者限定化（can_manage_events）
-- ============================================================================
CREATE OR REPLACE FUNCTION public.save_event_day_schedule(
  p_event_id text,
  p_day_schedule jsonb,
  p_default_origin text DEFAULT NULL::text,
  p_expected_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_ev_id text := btrim(COALESCE(p_event_id, ''));
  v_nick text := '';
  v_can_publish boolean := public.can_manage_events();
  v_req_status text;
  v_final_status text;
  v_existing public.choir_events%ROWTYPE;
  v_clean jsonb;
  v_saved record;
BEGIN
  IF v_uid IS NULL OR NOT v_can_publish THEN
    RETURN jsonb_build_object('ok', false, 'error', '当日予定・進行表の作成・編集は顧問または幹部・パートリーダーのみ行えます');
  END IF;

  IF v_ev_id = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象の本番IDが指定されていません');
  END IF;

  IF p_day_schedule IS NULL OR jsonb_typeof(p_day_schedule) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'スケジュールデータの形式が不正です');
  END IF;

  IF octet_length(p_day_schedule::text) > 120000 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'スケジュールデータが大きすぎます（文字数を減らしてください）');
  END IF;

  SELECT * INTO v_existing
  FROM public.choir_events
  WHERE id = v_ev_id
  FOR UPDATE;

  IF v_existing.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象の本番データが見つかりません');
  END IF;

  IF p_expected_updated_at IS NOT NULL
     AND v_existing.updated_at IS NOT NULL
     AND date_trunc('milliseconds', v_existing.updated_at) <> date_trunc('milliseconds', p_expected_updated_at)
  THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'CONFLICT',
      'error', '他のメンバーが直前にこの本番データを更新しました。最新状態を読み込んでから再度保存してください'
    );
  END IF;

  v_req_status := CASE WHEN COALESCE(p_day_schedule ->> 'status', 'draft') = 'published' THEN 'published' ELSE 'draft' END;
  v_final_status := v_req_status;

  SELECT COALESCE(NULLIF(btrim(nickname), ''), '部員') INTO v_nick
  FROM public.profiles
  WHERE id = v_uid;

  v_clean := p_day_schedule || jsonb_build_object(
    'status', v_final_status,
    'updatedByUid', v_uid::text,
    'updatedByName', v_nick,
    'updatedAt', now()
  );

  UPDATE public.choir_events
  SET day_schedule = v_clean,
      updated_at = now()
  WHERE id = v_ev_id
  RETURNING id, day_schedule, updated_at INTO v_saved;

  IF p_default_origin IS NOT NULL AND btrim(p_default_origin) <> '' THEN
    UPDATE public.app_meta
    SET value = COALESCE(value, '{}'::jsonb) || jsonb_build_object('defaultOriginPlace', left(btrim(p_default_origin), 120)),
        updated_at = now()
    WHERE key = 'google_sync_config'
      AND btrim(COALESCE(value ->> 'defaultOriginPlace', '')) = '';
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'eventId', v_saved.id,
    'daySchedule', v_saved.day_schedule,
    'status', v_final_status,
    'updatedAt', v_saved.updated_at
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.save_event_day_schedule(text, jsonb, text, timestamp with time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_event_day_schedule(text, jsonb, text, timestamp with time zone) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_plan_day_schedule(
  p_date date,
  p_day_schedule jsonb,
  p_default_origin text DEFAULT NULL::text,
  p_expected_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_nick text := '';
  v_can_publish boolean := public.can_manage_events();
  v_req_status text;
  v_final_status text;
  v_existing public.daily_plans%ROWTYPE;
  v_clean jsonb;
  v_start text := '09:30';
  v_end text := '16:30';
  v_goal text := '';
  v_cal record;
  v_row public.daily_plans%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT v_can_publish THEN
    RETURN jsonb_build_object('ok', false, 'error', '当日予定・進行表の作成・編集は顧問または幹部・パートリーダーのみ行えます');
  END IF;

  IF p_date IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象の日付が指定されていません');
  END IF;

  IF p_day_schedule IS NULL OR jsonb_typeof(p_day_schedule) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'スケジュールデータの形式が不正です');
  END IF;

  IF octet_length(p_day_schedule::text) > 120000 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'スケジュールデータが大きすぎます（文字数を減らしてください）');
  END IF;

  SELECT * INTO v_existing
  FROM public.daily_plans
  WHERE date = p_date
  FOR UPDATE;

  IF v_existing.date IS NOT NULL THEN
    IF p_expected_updated_at IS NOT NULL
       AND v_existing.updated_at IS NOT NULL
       AND date_trunc('milliseconds', v_existing.updated_at) <> date_trunc('milliseconds', p_expected_updated_at)
    THEN
      RETURN jsonb_build_object(
        'ok', false,
        'code', 'CONFLICT',
        'error', '他のメンバーが直前にこの日の練習計画を更新しました。最新状態を読み込んでから再度保存してください'
      );
    END IF;
  END IF;

  v_req_status := CASE WHEN COALESCE(p_day_schedule ->> 'status', 'draft') = 'published' THEN 'published' ELSE 'draft' END;
  v_final_status := v_req_status;

  SELECT COALESCE(NULLIF(btrim(nickname), ''), '部員') INTO v_nick
  FROM public.profiles
  WHERE id = v_uid;

  v_clean := p_day_schedule || jsonb_build_object(
    'status', v_final_status,
    'updatedByUid', v_uid::text,
    'updatedByName', v_nick,
    'updatedAt', now()
  );

  IF v_existing.date IS NOT NULL THEN
    UPDATE public.daily_plans
    SET day_schedule = v_clean,
        updated_at = now()
    WHERE date = p_date
    RETURNING * INTO v_row;
  ELSE
    SELECT summary, start_time, end_time, is_all_day
    INTO v_cal
    FROM public.calendar_sync_items
    WHERE target_date = p_date
      AND sync_state NOT IN ('ignored', 'calendar_deleted')
      AND item_kind IN ('practice', 'project', 'partial')
    ORDER BY (CASE WHEN item_kind = 'practice' THEN 0 ELSE 1 END), updated_at DESC
    LIMIT 1;

    IF FOUND THEN
      IF NOT COALESCE(v_cal.is_all_day, false) AND btrim(COALESCE(v_cal.start_time, '')) <> '' THEN
        v_start := btrim(v_cal.start_time);
      END IF;
      IF NOT COALESCE(v_cal.is_all_day, false) AND btrim(COALESCE(v_cal.end_time, '')) <> '' THEN
        v_end := btrim(v_cal.end_time);
      END IF;
      v_goal := btrim(COALESCE(v_cal.summary, ''));
    END IF;

    INSERT INTO public.daily_plans (
      date, status, updated_by, practice_start, practice_end, goal, day_schedule, updated_at
    )
    VALUES (
      p_date, 'draft', v_nick, v_start, v_end, v_goal, v_clean, now()
    )
    ON CONFLICT (date) DO UPDATE SET
      day_schedule = EXCLUDED.day_schedule,
      updated_at = now()
    RETURNING * INTO v_row;
  END IF;

  IF p_default_origin IS NOT NULL AND btrim(p_default_origin) <> '' THEN
    UPDATE public.app_meta
    SET value = COALESCE(value, '{}'::jsonb) || jsonb_build_object('defaultOriginPlace', left(btrim(p_default_origin), 120)),
        updated_at = now()
    WHERE key = 'google_sync_config'
      AND btrim(COALESCE(value ->> 'defaultOriginPlace', '')) = '';
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'date', v_row.date,
    'daySchedule', v_row.day_schedule,
    'status', v_final_status,
    'plan', to_jsonb(v_row),
    'updatedAt', v_row.updated_at
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.save_plan_day_schedule(date, jsonb, text, timestamp with time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_plan_day_schedule(date, jsonb, text, timestamp with time zone) TO authenticated;

-- ============================================================================
-- 3. milestone_drafts の SELECT RLS を編集権限者限定へ（can_manage_events）
-- ============================================================================
DROP POLICY IF EXISTS milestone_drafts_select ON public.milestone_drafts;
CREATE POLICY milestone_drafts_select ON public.milestone_drafts
  FOR SELECT TO authenticated
  USING (public.can_manage_events());

-- PostgREST スキーマキャッシュ再読込
NOTIFY pgrst, 'reload schema';
