-- ============================================================================
-- ChoirLog Migration v20.179: 企画・外部練習の当日予定（day_schedule）保護
-- ============================================================================
-- ・save_plan_day_schedule で既存行を更新する際、updated_by が空または
--   'Googleカレンダー連携' のままなら編集者名（v_nick）へ更新し、
--   Googleカレンダー同期による自動削除（孤児整理）から保護する。
-- ・他メンバーの編集者名は保持する。
-- ・notify_on_daily_plans_change トリガーは updated_by 変更では発火しない。
-- ============================================================================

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
        updated_by = CASE
          WHEN btrim(COALESCE(v_existing.updated_by, '')) IN ('', 'Googleカレンダー連携') THEN v_nick
          ELSE v_existing.updated_by
        END,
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
      updated_by = CASE
        WHEN btrim(COALESCE(public.daily_plans.updated_by, '')) IN ('', 'Googleカレンダー連携') THEN EXCLUDED.updated_by
        ELSE public.daily_plans.updated_by
      END,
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

NOTIFY pgrst, 'reload schema';
