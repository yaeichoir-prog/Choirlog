-- ============================================================================
-- ChoirLog v20.42 Phase 2: save_daily_plan_atomic RPC 修正マイグレーション
-- ----------------------------------------------------------------------------
-- 目的（監査レポート A-4 対応、Phase 1 v20.41 の権限ガードを維持）:
--   1. part_plans の jsonb || jsonb マージ順序修正
--      - p_plan に 'part_plans' キーが含まれる場合は
--        COALESCE(public.daily_plans.part_plans, '{}') || EXCLUDED.part_plans
--        とし、新規指定側が既存値を正しく上書きするように修正
--      - p_plan に 'part_plans' キーが含まれない場合（全体予定作成画面からの保存）は
--        既存の public.daily_plans.part_plans をそのまま保持し、パートリーダーの同時編集を保護
--   2. actual_log の空文字クリア対応
--      - p_plan に 'actual_log' キーが含まれる場合は空文字（''）でも更新を反映し、
--        全文消去できるように修正（キー未指定時は既存の actual_log を保持）
-- ※注意: docs/migration_phase1_security_push_rls_v20_41.sql 適用後に実行してください。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.save_daily_plan_atomic(p_plan jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_date date := (p_plan->>'date')::date;
  v_req_status text := COALESCE(NULLIF(p_plan->>'status', ''), 'draft');
  v_final_status text;
  v_clear_actual_log boolean := COALESCE((p_plan->>'clear_actual_log')::boolean, false);
  v_row public.daily_plans%ROWTYPE;
BEGIN
  IF NOT (public.is_active_approved_member() AND (public.has_role(ARRAY['conductor']) OR public.can_manage_admin_tasks())) THEN
    RAISE EXCEPTION '練習計画の編集権限がありません';
  END IF;

  -- 即時公開（approved）は顧問・外部指導スタッフのみ許可（生徒幹部が誤送信した場合は pending へ安全降格）
  v_final_status := CASE
    WHEN v_req_status = 'approved' AND NOT public.is_advisor_or_external_staff() THEN 'pending'
    ELSE v_req_status
  END;

  INSERT INTO public.daily_plans (
    date, status, updated_by, practice_start, practice_end, goal, source_note,
    timetable, part_plans, has_part_practice, part_practice_time_range, part_practice_note,
    part_practice_notified_at, has_exercise_slot, exercise_time_range, exercise_slot_note,
    exercise_notified_at, advisor_comment, actual_log, event_id, venue_id, updated_at
  )
  VALUES (
    v_date,
    v_final_status,
    COALESCE(p_plan->>'updated_by', ''),
    COALESCE(NULLIF(p_plan->>'practice_start', ''), '15:35'),
    COALESCE(NULLIF(p_plan->>'practice_end', ''), '17:00'),
    COALESCE(p_plan->>'goal', ''),
    COALESCE(p_plan->>'source_note', ''),
    CASE WHEN jsonb_typeof(p_plan->'timetable') = 'array' THEN p_plan->'timetable' ELSE '[]'::jsonb END,
    CASE WHEN (p_plan ? 'part_plans') AND jsonb_typeof(p_plan->'part_plans') = 'object' THEN p_plan->'part_plans' ELSE '{}'::jsonb END,
    COALESCE((p_plan->>'has_part_practice')::boolean, false),
    COALESCE(p_plan->>'part_practice_time_range', ''),
    COALESCE(p_plan->>'part_practice_note', ''),
    COALESCE(p_plan->>'part_practice_notified_at', ''),
    COALESCE((p_plan->>'has_exercise_slot')::boolean, false),
    COALESCE(p_plan->>'exercise_time_range', ''),
    COALESCE(p_plan->>'exercise_slot_note', ''),
    COALESCE(p_plan->>'exercise_notified_at', ''),
    CASE WHEN public.is_advisor_or_external_staff() THEN COALESCE(p_plan->>'advisor_comment', '') ELSE '' END,
    COALESCE(p_plan->>'actual_log', ''),
    COALESCE(p_plan->>'event_id', ''),
    NULLIF(btrim(COALESCE(p_plan->>'venue_id', '')), ''),
    now()
  )
  ON CONFLICT (date) DO UPDATE SET
    status = EXCLUDED.status,
    updated_by = EXCLUDED.updated_by,
    practice_start = EXCLUDED.practice_start,
    practice_end = EXCLUDED.practice_end,
    goal = EXCLUDED.goal,
    source_note = EXCLUDED.source_note,
    timetable = EXCLUDED.timetable,
    part_plans = CASE
      WHEN (p_plan ? 'part_plans') AND jsonb_typeof(p_plan->'part_plans') = 'object'
        THEN COALESCE(public.daily_plans.part_plans, '{}'::jsonb) || (p_plan->'part_plans')
      ELSE COALESCE(public.daily_plans.part_plans, '{}'::jsonb)
    END,
    has_part_practice = EXCLUDED.has_part_practice,
    part_practice_time_range = EXCLUDED.part_practice_time_range,
    part_practice_note = EXCLUDED.part_practice_note,
    part_practice_notified_at = CASE WHEN EXCLUDED.part_practice_notified_at <> '' THEN EXCLUDED.part_practice_notified_at ELSE public.daily_plans.part_practice_notified_at END,
    has_exercise_slot = EXCLUDED.has_exercise_slot,
    exercise_time_range = EXCLUDED.exercise_time_range,
    exercise_slot_note = EXCLUDED.exercise_slot_note,
    exercise_notified_at = CASE WHEN EXCLUDED.exercise_notified_at <> '' THEN EXCLUDED.exercise_notified_at ELSE public.daily_plans.exercise_notified_at END,
    advisor_comment = CASE
      WHEN public.is_advisor_or_external_staff() AND (p_plan ? 'advisor_comment') THEN COALESCE(p_plan->>'advisor_comment', '')
      ELSE public.daily_plans.advisor_comment
    END,
    actual_log = CASE
      WHEN v_clear_actual_log THEN ''
      WHEN (p_plan ? 'actual_log') THEN COALESCE(p_plan->>'actual_log', '')
      ELSE public.daily_plans.actual_log
    END,
    event_id = CASE WHEN p_plan ? 'event_id' THEN COALESCE(p_plan->>'event_id', '') ELSE public.daily_plans.event_id END,
    venue_id = CASE WHEN p_plan ? 'venue_id' THEN NULLIF(btrim(COALESCE(p_plan->>'venue_id', '')), '') ELSE public.daily_plans.venue_id END,
    updated_at = now()
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$function$;

REVOKE ALL ON FUNCTION public.save_daily_plan_atomic(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_daily_plan_atomic(jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
