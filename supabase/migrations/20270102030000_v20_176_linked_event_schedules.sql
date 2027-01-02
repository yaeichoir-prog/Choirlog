-- ============================================================================
-- ChoirLog Migration v20.176: 本番に連動する関連予定（会議・説明会等）
-- ============================================================================
-- ・choir_events に parent_event_id / parent_offset_days を追加
-- ・event_type 制約がある場合は 'meeting' を許可
-- ・save_choir_event_atomic を更新（meeting / 親子連動 / 循環防止 / day_schedule保護 / JST維持）
-- ・sync_child_events_for_parent_date_atomic RPC を新設（親本番の日付変更に子予定を一括追従）
-- ============================================================================

-- 1. choir_events カラム・インデックス・自己参照防止制約
ALTER TABLE public.choir_events
  ADD COLUMN IF NOT EXISTS parent_event_id text REFERENCES public.choir_events(id) ON DELETE SET NULL;

ALTER TABLE public.choir_events
  ADD COLUMN IF NOT EXISTS parent_offset_days integer;

CREATE INDEX IF NOT EXISTS idx_choir_events_parent_event_id
  ON public.choir_events (parent_event_id)
  WHERE parent_event_id IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'choir_events_no_self_parent_chk'
      AND conrelid = 'public.choir_events'::regclass
  ) THEN
    ALTER TABLE public.choir_events
      ADD CONSTRAINT choir_events_no_self_parent_chk
      CHECK (parent_event_id IS NULL OR parent_event_id <> id);
  END IF;
END $$;

-- 既存の event_type CHECK 制約があれば 'meeting' を許可するよう更新
DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.choir_events'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%event_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.choir_events DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;

  ALTER TABLE public.choir_events
    ADD CONSTRAINT choir_events_event_type_check
    CHECK (event_type IS NULL OR event_type IN ('competition', 'festival', 'concert', 'meeting'));
END $$;

-- 2. save_choir_event_atomic 更新
CREATE OR REPLACE FUNCTION public.save_choir_event_atomic(
  p_event jsonb,
  p_expected_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone,
  p_overwrite_schedule_files boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_id text;
  v_name text;
  v_date date;
  v_existing public.choir_events%ROWTYPE;
  v_has_existing boolean := false;
  v_venue text;
  v_venue_id text;
  v_note text;
  v_stages jsonb;
  v_song_ids jsonb;
  v_result text;
  v_conductor text;
  v_accompanist text;
  v_recording_url text;
  v_reflection text;
  v_manual_songs jsonb;
  v_schedule_files jsonb;
  v_schedule_url text;
  v_series_key text;
  v_event_type text;
  v_parent_event_id text;
  v_parent_row public.choir_events%ROWTYPE;
  v_parent_offset_days integer;
  v_raw_offset text;
  v_saved public.choir_events%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.can_manage_events() THEN
    RETURN jsonb_build_object('ok', false, 'error', '本番予定の作成・編集権限がありません');
  END IF;

  IF p_event IS NULL OR jsonb_typeof(p_event) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'error', '本番データの形式が不正です');
  END IF;

  v_id := btrim(COALESCE(p_event ->> 'id', ''));
  v_name := btrim(COALESCE(p_event ->> 'name', ''));
  IF v_id = '' OR v_name = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', '本番IDと本番名は必須です');
  END IF;

  BEGIN
    v_date := COALESCE(NULLIF(left(btrim(COALESCE(p_event ->> 'date', '')), 10), '')::date, (timezone('Asia/Tokyo', now()))::date);
  EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('ok', false, 'error', '本番日の日付形式が不正です');
  END;

  SELECT * INTO v_existing
  FROM public.choir_events
  WHERE id = v_id
  FOR UPDATE;

  v_has_existing := FOUND;

  IF v_has_existing AND p_expected_updated_at IS NOT NULL AND v_existing.updated_at IS NOT NULL THEN
    IF date_trunc('milliseconds', v_existing.updated_at) <> date_trunc('milliseconds', p_expected_updated_at) THEN
      RETURN jsonb_build_object(
        'ok', false,
        'code', 'CONFLICT',
        'error', '他のメンバーが直前にこの本番データを更新しました。画面を最新状態に更新してから再度保存してください',
        'current', to_jsonb(v_existing)
      );
    END IF;
  END IF;

  v_venue := btrim(COALESCE(p_event ->> 'venue', CASE WHEN v_has_existing THEN v_existing.venue ELSE '' END));
  v_venue_id := NULLIF(btrim(COALESCE(p_event ->> 'venue_id', p_event ->> 'venueId', CASE WHEN v_has_existing THEN v_existing.venue_id ELSE '' END)), '');
  v_note := btrim(COALESCE(p_event ->> 'note', CASE WHEN v_has_existing THEN v_existing.note ELSE '' END));
  v_stages := CASE
    WHEN jsonb_typeof(p_event -> 'stages') = 'array' THEN p_event -> 'stages'
    WHEN v_has_existing AND jsonb_typeof(v_existing.stages) = 'array' THEN v_existing.stages
    ELSE '[]'::jsonb
  END;
  v_song_ids := CASE
    WHEN jsonb_typeof(p_event -> 'song_ids') = 'array' THEN p_event -> 'song_ids'
    WHEN jsonb_typeof(p_event -> 'songIds') = 'array' THEN p_event -> 'songIds'
    WHEN v_has_existing AND jsonb_typeof(v_existing.song_ids) = 'array' THEN v_existing.song_ids
    ELSE '[]'::jsonb
  END;
  v_result := btrim(COALESCE(p_event ->> 'result', CASE WHEN v_has_existing THEN v_existing.result ELSE '' END));
  v_conductor := btrim(COALESCE(p_event ->> 'conductor', CASE WHEN v_has_existing THEN v_existing.conductor ELSE '' END));
  v_accompanist := btrim(COALESCE(p_event ->> 'accompanist', CASE WHEN v_has_existing THEN v_existing.accompanist ELSE '' END));
  v_recording_url := btrim(COALESCE(p_event ->> 'recording_url', p_event ->> 'recordingUrl', CASE WHEN v_has_existing THEN v_existing.recording_url ELSE '' END));
  v_reflection := btrim(COALESCE(p_event ->> 'reflection', CASE WHEN v_has_existing THEN v_existing.reflection ELSE '' END));
  v_manual_songs := CASE
    WHEN jsonb_typeof(p_event -> 'manual_songs') = 'array' THEN p_event -> 'manual_songs'
    WHEN jsonb_typeof(p_event -> 'manualSongs') = 'array' THEN p_event -> 'manualSongs'
    WHEN v_has_existing AND jsonb_typeof(v_existing.manual_songs) = 'array' THEN v_existing.manual_songs
    ELSE '[]'::jsonb
  END;
  v_schedule_files := CASE
    WHEN p_overwrite_schedule_files AND jsonb_typeof(p_event -> 'schedule_files') = 'array' THEN p_event -> 'schedule_files'
    WHEN p_overwrite_schedule_files AND jsonb_typeof(p_event -> 'scheduleFiles') = 'array' THEN p_event -> 'scheduleFiles'
    WHEN NOT v_has_existing AND jsonb_typeof(p_event -> 'schedule_files') = 'array' THEN p_event -> 'schedule_files'
    WHEN NOT v_has_existing AND jsonb_typeof(p_event -> 'scheduleFiles') = 'array' THEN p_event -> 'scheduleFiles'
    WHEN v_has_existing AND jsonb_typeof(v_existing.schedule_files) = 'array' THEN v_existing.schedule_files
    ELSE '[]'::jsonb
  END;
  v_schedule_url := CASE
    WHEN p_event ? 'schedule_url' THEN btrim(COALESCE(p_event ->> 'schedule_url', ''))
    WHEN p_event ? 'scheduleUrl' THEN btrim(COALESCE(p_event ->> 'scheduleUrl', ''))
    WHEN v_has_existing THEN COALESCE(v_existing.schedule_url, '')
    ELSE ''
  END;
  v_series_key := NULLIF(btrim(COALESCE(
    CASE
      WHEN p_event ? 'series_key' THEN p_event ->> 'series_key'
      WHEN p_event ? 'seriesKey' THEN p_event ->> 'seriesKey'
      WHEN v_has_existing THEN v_existing.series_key
      ELSE ''
    END,
    ''
  )), '');
  v_event_type := COALESCE(NULLIF(btrim(COALESCE(p_event ->> 'event_type', p_event ->> 'eventType', CASE WHEN v_has_existing THEN v_existing.event_type ELSE '' END)), ''), 'concert');
  IF v_event_type NOT IN ('competition', 'festival', 'concert', 'meeting') THEN
    v_event_type := 'concert';
  END IF;

  -- 親本番リンク解決（空文字はNULL、自己参照はNULL扱い、非NULLは存在・循環チェック）
  v_parent_event_id := NULLIF(btrim(COALESCE(
    CASE
      WHEN p_event ? 'parent_event_id' THEN p_event ->> 'parent_event_id'
      WHEN p_event ? 'parentEventId' THEN p_event ->> 'parentEventId'
      WHEN v_has_existing THEN v_existing.parent_event_id
      ELSE ''
    END,
    ''
  )), '');
  IF v_parent_event_id = v_id THEN
    v_parent_event_id := NULL;
  END IF;

  IF v_parent_event_id IS NULL THEN
    v_parent_offset_days := NULL;
  ELSE
    SELECT * INTO v_parent_row
    FROM public.choir_events
    WHERE id = v_parent_event_id;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('ok', false, 'error', '連動先の親本番が見つかりません');
    END IF;

    IF v_parent_row.parent_event_id = v_id THEN
      RETURN jsonb_build_object('ok', false, 'error', '親子が循環する連動設定はできません');
    END IF;

    v_raw_offset := CASE
      WHEN p_event ? 'parent_offset_days' THEN NULLIF(btrim(COALESCE(p_event ->> 'parent_offset_days', '')), '')
      WHEN p_event ? 'parentOffsetDays' THEN NULLIF(btrim(COALESCE(p_event ->> 'parentOffsetDays', '')), '')
      ELSE NULL
    END;

    IF v_raw_offset IS NOT NULL THEN
      BEGIN
        v_parent_offset_days := v_raw_offset::integer;
      EXCEPTION WHEN OTHERS THEN
        v_parent_offset_days := (v_date - v_parent_row.date);
      END;
    ELSIF v_has_existing
      AND v_existing.parent_event_id = v_parent_event_id
      AND v_existing.date = v_date
      AND v_existing.parent_offset_days IS NOT NULL THEN
      v_parent_offset_days := v_existing.parent_offset_days;
    ELSE
      v_parent_offset_days := (v_date - v_parent_row.date);
    END IF;
  END IF;

  IF v_has_existing THEN
    -- day_schedule は専用 save_event_day_schedule RPC が管理するため既存値を保護して巻き戻りを防ぐ
    UPDATE public.choir_events
    SET name = v_name,
        date = v_date,
        venue = v_venue,
        venue_id = v_venue_id,
        note = v_note,
        stages = v_stages,
        song_ids = v_song_ids,
        result = v_result,
        conductor = v_conductor,
        accompanist = v_accompanist,
        recording_url = v_recording_url,
        reflection = v_reflection,
        manual_songs = v_manual_songs,
        schedule_files = v_schedule_files,
        schedule_url = v_schedule_url,
        series_key = v_series_key,
        event_type = v_event_type,
        parent_event_id = v_parent_event_id,
        parent_offset_days = v_parent_offset_days,
        updated_at = now()
    WHERE id = v_id
    RETURNING * INTO v_saved;
  ELSE
    INSERT INTO public.choir_events (
      id, name, date, venue, venue_id, note, stages, song_ids,
      result, conductor, accompanist, recording_url, reflection, manual_songs,
      schedule_files, schedule_url, day_schedule, series_key, event_type,
      parent_event_id, parent_offset_days, updated_at
    )
    VALUES (
      v_id, v_name, v_date, v_venue, v_venue_id, v_note, v_stages, v_song_ids,
      v_result, v_conductor, v_accompanist, v_recording_url, v_reflection, v_manual_songs,
      v_schedule_files, v_schedule_url,
      CASE
        WHEN jsonb_typeof(p_event -> 'day_schedule') = 'object' THEN p_event -> 'day_schedule'
        WHEN jsonb_typeof(p_event -> 'daySchedule') = 'object' THEN p_event -> 'daySchedule'
        ELSE '{}'::jsonb
      END,
      v_series_key, v_event_type,
      v_parent_event_id, v_parent_offset_days, now()
    )
    RETURNING * INTO v_saved;
  END IF;

  RETURN jsonb_build_object('ok', true, 'event', to_jsonb(v_saved));
END;
$function$;

REVOKE ALL ON FUNCTION public.save_choir_event_atomic(jsonb, timestamp with time zone, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_choir_event_atomic(jsonb, timestamp with time zone, boolean) TO authenticated;

-- 3. 親本番の日付変更に合わせて連動子予定を一括同期するRPC
CREATE OR REPLACE FUNCTION public.sync_child_events_for_parent_date_atomic(
  p_parent_event_id text,
  p_old_date date,
  p_new_date date
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_parent_id text := btrim(COALESCE(p_parent_event_id, ''));
  v_row public.choir_events%ROWTYPE;
  v_updated public.choir_events%ROWTYPE;
  v_next_date date;
  v_diff integer;
  v_events jsonb := '[]'::jsonb;
  v_changes jsonb := '[]'::jsonb;
  v_count integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT public.can_manage_events() THEN
    RETURN jsonb_build_object('ok', false, 'error', '本番予定の編集権限がありません');
  END IF;

  IF v_parent_id = '' OR p_old_date IS NULL OR p_new_date IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', '連動同期のパラメータが不正です');
  END IF;

  IF p_old_date = p_new_date THEN
    RETURN jsonb_build_object('ok', true, 'updated_count', 0, 'events', '[]'::jsonb, 'changes', '[]'::jsonb);
  END IF;

  v_diff := (p_new_date - p_old_date);

  FOR v_row IN
    SELECT *
    FROM public.choir_events
    WHERE parent_event_id = v_parent_id
    ORDER BY date ASC, id ASC
    FOR UPDATE
  LOOP
    v_next_date := CASE
      WHEN v_row.parent_offset_days IS NOT NULL THEN p_new_date + v_row.parent_offset_days
      ELSE v_row.date + v_diff
    END;

    IF v_next_date IS DISTINCT FROM v_row.date THEN
      UPDATE public.choir_events
      SET date = v_next_date,
          updated_at = now()
      WHERE id = v_row.id
      RETURNING * INTO v_updated;

      v_events := v_events || jsonb_build_array(to_jsonb(v_updated));
      v_changes := v_changes || jsonb_build_array(jsonb_build_object(
        'id', v_updated.id,
        'name', v_updated.name,
        'old_date', v_row.date::text,
        'new_date', v_updated.date::text
      ));
      v_count := v_count + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'ok', true,
    'updated_count', v_count,
    'events', v_events,
    'changes', v_changes
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.sync_child_events_for_parent_date_atomic(text, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_child_events_for_parent_date_atomic(text, date, date) TO authenticated;

NOTIFY pgrst, 'reload schema';
