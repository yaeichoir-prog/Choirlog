-- ============================================================================
-- ChoirLog Migration v20.18 (Phase 3):
--   1. daily_plans.event_id 追加（練習日誌・予定と本番日程の紐付け）
--   2. save_daily_plan_atomic / update_actual_log 拡張（event_id保存＋部長/副部長権限）
--   3. choir_events RLS 再確認（部長・副部長の作成・編集・削除許可）
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-16（冪等実行可能）
-- ============================================================================

-- 1. daily_plans に本番紐付けカラム（event_id）を追加
ALTER TABLE public.daily_plans
  ADD COLUMN IF NOT EXISTS event_id text NOT NULL DEFAULT ''::text;

CREATE INDEX IF NOT EXISTS idx_daily_plans_event_id
  ON public.daily_plans USING btree (event_id)
  WHERE event_id <> '';

-- 2. daily_plans の書込みRLSに部長・副部長も含める
DROP POLICY IF EXISTS daily_plans_write_leaders ON public.daily_plans;
CREATE POLICY daily_plans_write_leaders ON public.daily_plans FOR ALL TO authenticated
  USING (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks())
  WITH CHECK (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks());

-- 3. save_daily_plan_atomic を拡張（event_id 保存＋部長・副部長権限対応）
CREATE OR REPLACE FUNCTION public.save_daily_plan_atomic(p_plan jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_date date := (p_plan->>'date')::date;
  v_row public.daily_plans%ROWTYPE;
BEGIN
  IF NOT (public.has_role(ARRAY['conductor']) OR public.can_manage_admin_tasks()) THEN
    RAISE EXCEPTION '練習計画の編集権限がありません';
  END IF;

  INSERT INTO public.daily_plans (
    date, status, updated_by, practice_start, practice_end, goal, source_note,
    timetable, part_plans, has_part_practice, part_practice_time_range, part_practice_note,
    part_practice_notified_at, has_exercise_slot, exercise_time_range, exercise_slot_note,
    exercise_notified_at, advisor_comment, actual_log, event_id, updated_at
  )
  VALUES (
    v_date,
    COALESCE(NULLIF(p_plan->>'status', ''), 'draft'),
    COALESCE(p_plan->>'updated_by', ''),
    COALESCE(NULLIF(p_plan->>'practice_start', ''), '15:35'),
    COALESCE(NULLIF(p_plan->>'practice_end', ''), '17:00'),
    COALESCE(p_plan->>'goal', ''),
    COALESCE(p_plan->>'source_note', ''),
    CASE WHEN jsonb_typeof(p_plan->'timetable') = 'array' THEN p_plan->'timetable' ELSE '[]'::jsonb END,
    CASE WHEN jsonb_typeof(p_plan->'part_plans') = 'object' THEN p_plan->'part_plans' ELSE '{}'::jsonb END,
    COALESCE((p_plan->>'has_part_practice')::boolean, false),
    COALESCE(p_plan->>'part_practice_time_range', ''),
    COALESCE(p_plan->>'part_practice_note', ''),
    COALESCE(p_plan->>'part_practice_notified_at', ''),
    COALESCE((p_plan->>'has_exercise_slot')::boolean, false),
    COALESCE(p_plan->>'exercise_time_range', ''),
    COALESCE(p_plan->>'exercise_slot_note', ''),
    COALESCE(p_plan->>'exercise_notified_at', ''),
    COALESCE(p_plan->>'advisor_comment', ''),
    COALESCE(p_plan->>'actual_log', ''),
    COALESCE(p_plan->>'event_id', ''),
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
    part_plans = COALESCE(EXCLUDED.part_plans, '{}'::jsonb) || COALESCE(public.daily_plans.part_plans, '{}'::jsonb),
    has_part_practice = EXCLUDED.has_part_practice,
    part_practice_time_range = EXCLUDED.part_practice_time_range,
    part_practice_note = EXCLUDED.part_practice_note,
    part_practice_notified_at = CASE WHEN EXCLUDED.part_practice_notified_at <> '' THEN EXCLUDED.part_practice_notified_at ELSE public.daily_plans.part_practice_notified_at END,
    has_exercise_slot = EXCLUDED.has_exercise_slot,
    exercise_time_range = EXCLUDED.exercise_time_range,
    exercise_slot_note = EXCLUDED.exercise_slot_note,
    exercise_notified_at = CASE WHEN EXCLUDED.exercise_notified_at <> '' THEN EXCLUDED.exercise_notified_at ELSE public.daily_plans.exercise_notified_at END,
    advisor_comment = CASE WHEN p_plan ? 'advisor_comment' THEN EXCLUDED.advisor_comment ELSE public.daily_plans.advisor_comment END,
    actual_log = CASE WHEN (p_plan ? 'actual_log') AND COALESCE(p_plan->>'actual_log', '') <> '' THEN EXCLUDED.actual_log ELSE public.daily_plans.actual_log END,
    event_id = CASE WHEN p_plan ? 'event_id' THEN COALESCE(p_plan->>'event_id', '') ELSE public.daily_plans.event_id END,
    updated_at = now()
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$function$;

REVOKE ALL ON FUNCTION public.save_daily_plan_atomic(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_daily_plan_atomic(jsonb) TO authenticated;

-- 4. update_actual_log を拡張（日誌メモ＋任意で本番紐付け event_id を全承認メンバーが保存可能）
DROP FUNCTION IF EXISTS public.update_actual_log(date, text);
DROP FUNCTION IF EXISTS public.update_actual_log(date, text, text);
CREATE OR REPLACE FUNCTION public.update_actual_log(
  p_date date,
  p_actual_log text,
  p_event_id text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.is_approved_member() THEN
    RAISE EXCEPTION 'not allowed';
  END IF;
  INSERT INTO public.daily_plans (date, status, actual_log, event_id, updated_by, updated_at)
  VALUES (p_date, 'draft', COALESCE(p_actual_log, ''), COALESCE(p_event_id, ''), (SELECT auth.uid())::text, now())
  ON CONFLICT (date) DO UPDATE
    SET actual_log = EXCLUDED.actual_log,
        event_id = CASE WHEN p_event_id IS NOT NULL THEN COALESCE(p_event_id, '') ELSE public.daily_plans.event_id END,
        updated_at = now();
END;
$function$;

REVOKE ALL ON FUNCTION public.update_actual_log(date, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_actual_log(date, text, text) TO authenticated;

-- 5. choir_events の部長・副部長書込みRLSを再保証
DROP POLICY IF EXISTS choir_events_insert ON public.choir_events;
CREATE POLICY choir_events_insert ON public.choir_events FOR INSERT TO authenticated
  WITH CHECK (public.can_manage_admin_tasks());

DROP POLICY IF EXISTS choir_events_update ON public.choir_events;
CREATE POLICY choir_events_update ON public.choir_events FOR UPDATE TO authenticated
  USING (public.can_manage_admin_tasks())
  WITH CHECK (public.can_manage_admin_tasks());

DROP POLICY IF EXISTS choir_events_delete ON public.choir_events;
CREATE POLICY choir_events_delete ON public.choir_events FOR DELETE TO authenticated
  USING (public.can_manage_admin_tasks());

NOTIFY pgrst, 'reload schema';
