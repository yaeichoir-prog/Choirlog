-- ============================================================================
-- ChoirLog Migration v20.33 (Phase B): 会場データベース（venues）＆ 各画面連携
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-21（再実行・冪等実行可能）
-- 内容:
--   1. public.venues テーブル作成（区分: 本番/練習/両方、設備・アクセス・予約情報）
--   2. choir_events / daily_plans / memos に venue_id（外部キー・ON DELETE SET NULL）追加
--   3. save_daily_plan_atomic RPC を venue_id 保存対応へ拡張
--   4. RLS・権限・Realtime 追加
-- ============================================================================

-- 1. venues テーブル作成
CREATE TABLE IF NOT EXISTS public.venues (
  id text PRIMARY KEY,
  name text NOT NULL DEFAULT ''::text,
  venue_type text NOT NULL DEFAULT 'both'::text
    CONSTRAINT venues_venue_type_check CHECK (venue_type = ANY (ARRAY['event'::text, 'practice'::text, 'both'::text])),
  address text NOT NULL DEFAULT ''::text,
  access_info text NOT NULL DEFAULT ''::text,
  map_url text NOT NULL DEFAULT ''::text,
  capacity integer,
  piano_info text NOT NULL DEFAULT ''::text,
  acoustics_note text NOT NULL DEFAULT ''::text,
  equipment_note text NOT NULL DEFAULT ''::text,
  booking_info text NOT NULL DEFAULT ''::text,
  booking_url text NOT NULL DEFAULT ''::text,
  memo text NOT NULL DEFAULT ''::text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_venues_type_name
  ON public.venues USING btree (venue_type, name);

-- 2. 既存テーブルへ venue_id を追加（非破壊・NULL許容）
ALTER TABLE public.choir_events
  ADD COLUMN IF NOT EXISTS venue_id text REFERENCES public.venues(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_choir_events_venue_id
  ON public.choir_events USING btree (venue_id)
  WHERE venue_id IS NOT NULL;

ALTER TABLE public.daily_plans
  ADD COLUMN IF NOT EXISTS venue_id text REFERENCES public.venues(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_daily_plans_venue_id
  ON public.daily_plans USING btree (venue_id)
  WHERE venue_id IS NOT NULL;

ALTER TABLE public.memos
  ADD COLUMN IF NOT EXISTS venue_id text REFERENCES public.venues(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_memos_venue_id
  ON public.memos USING btree (venue_id)
  WHERE venue_id IS NOT NULL;

-- 3. save_daily_plan_atomic RPC 拡張（venue_id 保存対応）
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
    exercise_notified_at, advisor_comment, actual_log, event_id, venue_id, updated_at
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
    venue_id = CASE WHEN p_plan ? 'venue_id' THEN NULLIF(btrim(COALESCE(p_plan->>'venue_id', '')), '') ELSE public.daily_plans.venue_id END,
    updated_at = now()
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$function$;

REVOKE ALL ON FUNCTION public.save_daily_plan_atomic(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_daily_plan_atomic(jsonb) TO authenticated;

-- 4. RLS ＆ 権限設定（閲覧=承認済み全員 / 登録・編集・削除=顧問・指導者・学指揮・パトリ・部長・副部長）
ALTER TABLE public.venues ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS venues_select ON public.venues;
DROP POLICY IF EXISTS venues_write ON public.venues;

CREATE POLICY venues_select ON public.venues
  FOR SELECT TO authenticated
  USING (public.is_approved_member());

CREATE POLICY venues_write ON public.venues
  FOR ALL TO authenticated
  USING (
    public.is_approved_member()
    AND (
      public.is_advisor()
      OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'trainer'::text, 'accompanist'::text])
      OR public.can_manage_admin_tasks()
    )
  )
  WITH CHECK (
    public.is_approved_member()
    AND (
      public.is_advisor()
      OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'trainer'::text, 'accompanist'::text])
      OR public.can_manage_admin_tasks()
    )
  );

REVOKE ALL ON public.venues FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.venues TO authenticated;
GRANT ALL ON public.venues TO service_role;

-- 5. Realtime 追加
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'venues'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.venues;
  END IF;
END $$;

-- PostgREST スキーマキャッシュ再読込
NOTIFY pgrst, 'reload schema';
