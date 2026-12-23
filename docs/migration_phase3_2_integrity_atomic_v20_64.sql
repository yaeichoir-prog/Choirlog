-- ============================================================================
-- ChoirLog Migration v20.64 (Phase 3-2):
--   データ整合性・丸ごと上書き排除・楽観ロック統一・複数段階更新のアトミックRPC化・Muse冪等化（#31, #32）
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-23（冪等・再実行可能 / DB先行適用互換）
--
-- 前提: docs/migration_phase3_1_security_privacy_v20_64.sql の後に実行してください。
-- 内容:
--   1. [#31] save_choir_event_atomic: 本番1行単位アトミック保存＋expected_updated_at楽観ロック
--      （全行 syncNormalizedTableDiff を廃止し day_schedule / schedule_files の巻き戻りを防止）
--   2. [#31] save_admin_task_atomic / update_admin_task_status_atomic:
--      親タスク保存時の既存 subtasks 実行・確認状態マージ保護（巻き戻り防止）＋expected_updated_at楽観ロック
--   3. [#31] save_annual_plan_atomic / save_exercise_atomic:
--      updated_by サーバー側決定・承認済 status 差し戻り防止・expected_updated_at楽観ロック
--   4. [#32] delete_choir_event_atomic / delete_song_atomic / delete_competition_item_atomic /
--      purge_calendar_deleted_sync_items_atomic: 複数テーブル横断削除・参照解除の単一トランザクション化
--   5. [#32] review_muse_suggestion_atomic & tasks_source_suggestion_uidx:
--      Muse候補レビュー（承認・編集承認・却下）の FOR UPDATE 冪等トランザクション化（二重課題化防止）
-- ============================================================================

-- ============================================================================
-- 1. [#31] 本番（choir_events）単一行アトミック保存 ＆ 楽観ロック RPC
-- ============================================================================
CREATE OR REPLACE FUNCTION public.save_choir_event_atomic(
  p_event jsonb,
  p_expected_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone,
  p_overwrite_schedule_files boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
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
    v_date := COALESCE(NULLIF(left(btrim(COALESCE(p_event ->> 'date', '')), 10), '')::date, CURRENT_DATE);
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
  IF v_event_type NOT IN ('competition', 'festival', 'concert') THEN
    v_event_type := 'concert';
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
        updated_at = now()
    WHERE id = v_id
    RETURNING * INTO v_saved;
  ELSE
    INSERT INTO public.choir_events (
      id, name, date, venue, venue_id, note, stages, song_ids,
      result, conductor, accompanist, recording_url, reflection, manual_songs,
      schedule_files, schedule_url, day_schedule, series_key, event_type, updated_at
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
      v_series_key, v_event_type, now()
    )
    RETURNING * INTO v_saved;
  END IF;

  RETURN jsonb_build_object('ok', true, 'event', to_jsonb(v_saved));
END;
$function$;

REVOKE ALL ON FUNCTION public.save_choir_event_atomic(jsonb, timestamp with time zone, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_choir_event_atomic(jsonb, timestamp with time zone, boolean) TO authenticated;

-- ============================================================================
-- 2. [#31] 事務タスク（admin_tasks）親保存時の subtasks 巻き戻り防止 ＆ 楽観ロック RPC
-- ============================================================================
CREATE OR REPLACE FUNCTION public.save_admin_task_atomic(
  p_task jsonb,
  p_is_new boolean DEFAULT false,
  p_expected_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_can_manage boolean := public.can_manage_admin_tasks();
  v_is_staff boolean := public.is_advisor_or_external_staff();
  v_id text;
  v_title text;
  v_due date := NULL;
  v_ev_ids jsonb := '[]'::jsonb;
  v_first_ev_id text := NULL;
  v_existing public.admin_tasks%ROWTYPE;
  v_old_subs jsonb := '[]'::jsonb;
  v_in_subs jsonb := '[]'::jsonb;
  v_merged_subs jsonb := '[]'::jsonb;
  v_new_sub jsonb;
  v_old_sub jsonb;
  v_sub_id text;
  v_saved public.admin_tasks%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT v_can_manage THEN
    RETURN jsonb_build_object('ok', false, 'error', '事務タスクの作成・編集権限がありません');
  END IF;

  IF p_task IS NULL OR jsonb_typeof(p_task) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'error', '事務タスクデータの形式が不正です');
  END IF;

  v_id := btrim(COALESCE(p_task ->> 'id', ''));
  v_title := btrim(COALESCE(p_task ->> 'title', ''));
  IF v_id = '' OR v_title = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'タスクIDとタイトルは必須です');
  END IF;

  IF NULLIF(btrim(COALESCE(p_task ->> 'due_date', '')), '') IS NOT NULL THEN
    BEGIN
      v_due := left(btrim(p_task ->> 'due_date'), 10)::date;
    EXCEPTION WHEN OTHERS THEN
      RETURN jsonb_build_object('ok', false, 'error', '期限日の形式が不正です');
    END;
  END IF;

  IF jsonb_typeof(p_task -> 'event_ids') = 'array' THEN
    SELECT COALESCE(jsonb_agg(to_jsonb(x)), '[]'::jsonb)
    INTO v_ev_ids
    FROM (
      SELECT DISTINCT btrim(val) AS x
      FROM jsonb_array_elements_text(p_task -> 'event_ids') AS val
      WHERE btrim(val) <> ''
    ) sub;
  ELSIF NULLIF(btrim(COALESCE(p_task ->> 'event_id', '')), '') IS NOT NULL THEN
    v_ev_ids := jsonb_build_array(btrim(p_task ->> 'event_id'));
  END IF;

  IF jsonb_array_length(v_ev_ids) > 0 THEN
    v_first_ev_id := v_ev_ids ->> 0;
  END IF;

  v_in_subs := CASE WHEN jsonb_typeof(p_task -> 'subtasks') = 'array' THEN p_task -> 'subtasks' ELSE '[]'::jsonb END;

  IF p_is_new THEN
    INSERT INTO public.admin_tasks (
      id, title, description, category, event_id, event_ids, template_key,
      fiscal_year, due_date, priority, assignee_ids, subtasks,
      status, completed_by, completed_at,
      require_submission, submission_prompt, submission_note, submission_url,
      verified_by, verified_at, advisor_comment,
      created_by, created_at, updated_at
    )
    VALUES (
      v_id,
      v_title,
      btrim(COALESCE(p_task ->> 'description', '')),
      btrim(COALESCE(p_task ->> 'category', '')),
      v_first_ev_id,
      v_ev_ids,
      NULLIF(btrim(COALESCE(p_task ->> 'template_key', '')), ''),
      COALESCE((p_task ->> 'fiscal_year')::integer, EXTRACT(YEAR FROM CURRENT_DATE)::integer),
      v_due,
      CASE WHEN COALESCE(p_task ->> 'priority', 'normal') IN ('high', 'normal', 'low') THEN p_task ->> 'priority' ELSE 'normal' END,
      CASE WHEN jsonb_typeof(p_task -> 'assignee_ids') = 'array' THEN p_task -> 'assignee_ids' ELSE '[]'::jsonb END,
      v_in_subs,
      'open',
      NULL,
      NULL,
      COALESCE((p_task ->> 'require_submission')::boolean, false),
      btrim(COALESCE(p_task ->> 'submission_prompt', '')),
      '',
      '',
      NULL,
      NULL,
      '',
      v_uid,
      now(),
      now()
    )
    RETURNING * INTO v_saved;

    RETURN jsonb_build_object('ok', true, 'task', to_jsonb(v_saved));
  END IF;

  SELECT * INTO v_existing
  FROM public.admin_tasks
  WHERE id = v_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', '編集対象の事務タスクが見つかりません（削除された可能性があります）');
  END IF;

  -- 親構造カラム（タイトル・期限・カテゴリ・サブタスク構成）を別管理者が同時変更した場合の競合検知
  IF p_expected_updated_at IS NOT NULL AND v_existing.updated_at IS NOT NULL THEN
    IF date_trunc('milliseconds', v_existing.updated_at) <> date_trunc('milliseconds', p_expected_updated_at) THEN
      -- 他メンバーによるサブタスク完了提出・コメント追加のみの場合は実行状態を自動マージして安全に通し、
      -- 親の構造自体（タイトル・期限・説明・サブタスク件数/タイトル）が変わっていた場合は競合エラーを返す
      IF v_existing.title IS DISTINCT FROM COALESCE(p_task ->> '_base_title', v_existing.title)
         OR v_existing.due_date::text IS DISTINCT FROM COALESCE(NULLIF(p_task ->> '_base_due_date', ''), v_existing.due_date::text)
         OR (
           p_task ? '_base_subtask_count'
           AND COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(v_existing.subtasks) = 'array' THEN v_existing.subtasks ELSE '[]'::jsonb END), 0)
               <> COALESCE((p_task ->> '_base_subtask_count')::integer, -1)
         )
      THEN
        RETURN jsonb_build_object(
          'ok', false,
          'code', 'CONFLICT',
          'error', '他のメンバーが直前にこの事務タスクの構成を更新しました。最新状態を読み込みましたので確認して再度保存してください',
          'current', to_jsonb(v_existing)
        );
      END IF;
    END IF;
  END IF;

  -- 既存の同一IDサブタスクについて、編集中に進行した完了・提出・顧問確認フィールドを必ずDB最新値から引き継ぐ（巻き戻り防止）
  v_old_subs := CASE WHEN jsonb_typeof(v_existing.subtasks) = 'array' THEN v_existing.subtasks ELSE '[]'::jsonb END;

  FOR v_new_sub IN SELECT elem FROM jsonb_array_elements(v_in_subs) AS elem LOOP
    v_sub_id := btrim(COALESCE(v_new_sub ->> 'id', ''));
    v_old_sub := NULL;
    IF v_sub_id <> '' THEN
      SELECT o INTO v_old_sub
      FROM jsonb_array_elements(v_old_subs) AS o
      WHERE COALESCE(o ->> 'id', '') = v_sub_id
      LIMIT 1;
    END IF;

    IF v_old_sub IS NOT NULL THEN
      v_merged_subs := v_merged_subs || jsonb_build_array(
        v_new_sub || jsonb_build_object(
          'done', COALESCE((v_old_sub ->> 'done')::boolean, false),
          'done_by', COALESCE(v_old_sub ->> 'done_by', ''),
          'done_at', CASE WHEN v_old_sub -> 'done_at' IS NULL THEN 'null'::jsonb ELSE v_old_sub -> 'done_at' END,
          'submission_note', COALESCE(v_old_sub ->> 'submission_note', ''),
          'submission_url', COALESCE(v_old_sub ->> 'submission_url', ''),
          'verified_by', COALESCE(v_old_sub ->> 'verified_by', ''),
          'verified_at', CASE WHEN v_old_sub -> 'verified_at' IS NULL THEN 'null'::jsonb ELSE v_old_sub -> 'verified_at' END,
          'advisor_comment', COALESCE(v_old_sub ->> 'advisor_comment', '')
        )
      );
    ELSE
      v_merged_subs := v_merged_subs || jsonb_build_array(
        v_new_sub || jsonb_build_object(
          'done', COALESCE((v_new_sub ->> 'done')::boolean, false),
          'verified_by', CASE WHEN v_is_staff THEN COALESCE(v_new_sub ->> 'verified_by', '') ELSE '' END,
          'verified_at', CASE WHEN v_is_staff AND v_new_sub -> 'verified_at' IS NOT NULL THEN v_new_sub -> 'verified_at' ELSE 'null'::jsonb END,
          'advisor_comment', CASE WHEN v_is_staff THEN COALESCE(v_new_sub ->> 'advisor_comment', '') ELSE '' END
        )
      );
    END IF;
  END LOOP;

  UPDATE public.admin_tasks
  SET title = v_title,
      description = btrim(COALESCE(p_task ->> 'description', '')),
      category = btrim(COALESCE(p_task ->> 'category', '')),
      event_id = v_first_ev_id,
      event_ids = v_ev_ids,
      template_key = NULLIF(btrim(COALESCE(p_task ->> 'template_key', v_existing.template_key, '')), ''),
      fiscal_year = COALESCE((p_task ->> 'fiscal_year')::integer, v_existing.fiscal_year),
      due_date = v_due,
      priority = CASE WHEN COALESCE(p_task ->> 'priority', 'normal') IN ('high', 'normal', 'low') THEN p_task ->> 'priority' ELSE v_existing.priority END,
      assignee_ids = CASE WHEN jsonb_typeof(p_task -> 'assignee_ids') = 'array' THEN p_task -> 'assignee_ids' ELSE v_existing.assignee_ids END,
      subtasks = v_merged_subs,
      require_submission = COALESCE((p_task ->> 'require_submission')::boolean, v_existing.require_submission),
      submission_prompt = btrim(COALESCE(p_task ->> 'submission_prompt', v_existing.submission_prompt)),
      updated_at = now()
  WHERE id = v_id
  RETURNING * INTO v_saved;

  RETURN jsonb_build_object('ok', true, 'task', to_jsonb(v_saved));
END;
$function$;

REVOKE ALL ON FUNCTION public.save_admin_task_atomic(jsonb, boolean, timestamp with time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_admin_task_atomic(jsonb, boolean, timestamp with time zone) TO authenticated;

-- 親タスクの完了/差戻し・提出・顧問確認・本番紐づけ・日程シフト専用の部分更新 RPC（subtasks 配列を再送・上書きしない）
CREATE OR REPLACE FUNCTION public.update_admin_task_status_atomic(
  p_task_id text,
  p_patch jsonb,
  p_expected_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_uid_text text;
  v_can_manage boolean := public.can_manage_admin_tasks();
  v_is_staff boolean := public.is_advisor_or_external_staff();
  v_task public.admin_tasks%ROWTYPE;
  v_is_assigned boolean := false;
  v_subs jsonb;
  v_next_status text;
  v_next_ev_ids jsonb;
  v_next_ev_id text;
  v_shift_days integer;
  v_shifted_subs jsonb := '[]'::jsonb;
  v_elem jsonb;
  v_sub_due date;
  v_saved public.admin_tasks%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_approved_member() THEN
    RETURN jsonb_build_object('ok', false, 'error', '事務タスクを更新する権限がありません');
  END IF;

  IF NULLIF(btrim(COALESCE(p_task_id, '')), '') IS NULL OR p_patch IS NULL OR jsonb_typeof(p_patch) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'error', '更新パラメータが不正です');
  END IF;

  v_uid_text := v_uid::text;

  SELECT * INTO v_task
  FROM public.admin_tasks
  WHERE id = p_task_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象の事務タスクが見つかりません');
  END IF;

  IF p_expected_updated_at IS NOT NULL
     AND v_task.updated_at IS NOT NULL
     AND (p_patch ?| ARRAY['event_ids', 'shift_days'])
     AND date_trunc('milliseconds', v_task.updated_at) <> date_trunc('milliseconds', p_expected_updated_at)
  THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'CONFLICT',
      'error', '他のメンバーが直前にこの事務タスクを更新しました。最新状態を確認してから再度操作してください',
      'current', to_jsonb(v_task)
    );
  END IF;

  v_is_assigned := jsonb_typeof(v_task.assignee_ids) = 'array' AND (v_task.assignee_ids ? v_uid_text);
  v_subs := CASE WHEN jsonb_typeof(v_task.subtasks) = 'array' THEN v_task.subtasks ELSE '[]'::jsonb END;

  -- 管理項目（本番紐づけ変更・日程一括シフト）は管理者限定
  IF (p_patch ?| ARRAY['event_ids', 'event_id', 'due_date', 'fiscal_year', 'description', 'shift_days']) AND NOT v_can_manage THEN
    RETURN jsonb_build_object('ok', false, 'error', '事務タスクの管理項目を更新する権限がありません');
  END IF;

  -- 完了・提出変更は管理者または親タスク担当者限定
  IF (p_patch ?| ARRAY['status', 'completed_by', 'completed_at', 'submission_note', 'submission_url'])
     AND NOT (v_can_manage OR v_is_assigned) THEN
    RETURN jsonb_build_object('ok', false, 'error', '担当外の事務タスクは完了・提出できません');
  END IF;

  v_next_status := CASE
    WHEN p_patch ? 'status' AND COALESCE(p_patch ->> 'status', '') IN ('open', 'done', 'archived')
      THEN p_patch ->> 'status'
    ELSE v_task.status
  END;

  -- 一般担当者が未完了サブタスクを残したまま親タスクを完了にすることを防止
  IF v_next_status = 'done' AND v_task.status <> 'done' AND NOT v_can_manage THEN
    IF jsonb_array_length(v_subs) > 0 AND EXISTS (
      SELECT 1 FROM jsonb_array_elements(v_subs) AS s
      WHERE NOT COALESCE((s ->> 'done')::boolean, false)
    ) THEN
      RETURN jsonb_build_object('ok', false, 'error', '未完了のサブタスクがあるため親タスクを完了にできません');
    END IF;
  END IF;

  -- 顧問確認変更は顧問・外部スタッフ限定（未完了へ戻す際の自動クリアを除く）
  IF (p_patch ?| ARRAY['verified_by', 'verified_at', 'advisor_comment'])
     AND v_next_status <> 'open'
     AND NOT v_is_staff THEN
    RETURN jsonb_build_object('ok', false, 'error', '顧問確認は顧問・指導スタッフのみ実行できます');
  END IF;

  v_next_ev_ids := v_task.event_ids;
  v_next_ev_id := v_task.event_id;
  IF p_patch ? 'event_ids' AND jsonb_typeof(p_patch -> 'event_ids') = 'array' THEN
    SELECT COALESCE(jsonb_agg(to_jsonb(x)), '[]'::jsonb)
    INTO v_next_ev_ids
    FROM (
      SELECT DISTINCT btrim(val) AS x
      FROM jsonb_array_elements_text(p_patch -> 'event_ids') AS val
      WHERE btrim(val) <> ''
    ) sub;
    v_next_ev_id := CASE WHEN jsonb_array_length(v_next_ev_ids) > 0 THEN v_next_ev_ids ->> 0 ELSE NULL END;
  END IF;

  -- 本番日変更時のサブタスク期限シフトもDB内の最新 subtasks に対してアトミックに適用（完了状態を一切壊さない）
  v_shifted_subs := v_subs;
  IF p_patch ? 'shift_days' AND (p_patch ->> 'shift_days') ~ '^-?[0-9]+$' THEN
    v_shift_days := (p_patch ->> 'shift_days')::integer;
    IF v_shift_days <> 0 AND jsonb_array_length(v_subs) > 0 THEN
      v_shifted_subs := '[]'::jsonb;
      FOR v_elem IN SELECT elem FROM jsonb_array_elements(v_subs) AS elem LOOP
        IF NULLIF(btrim(COALESCE(v_elem ->> 'due_date', '')), '') IS NOT NULL THEN
          BEGIN
            v_sub_due := left(btrim(v_elem ->> 'due_date'), 10)::date + v_shift_days;
            v_shifted_subs := v_shifted_subs || jsonb_build_array(
              jsonb_set(v_elem, '{due_date}', to_jsonb(v_sub_due::text), true)
            );
          EXCEPTION WHEN OTHERS THEN
            v_shifted_subs := v_shifted_subs || jsonb_build_array(v_elem);
          END;
        ELSE
          v_shifted_subs := v_shifted_subs || jsonb_build_array(v_elem);
        END IF;
      END LOOP;
    END IF;
  END IF;

  UPDATE public.admin_tasks
  SET status = v_next_status,
      completed_by = CASE
        WHEN v_next_status = 'open' THEN NULL
        WHEN p_patch ? 'completed_by' THEN NULLIF(btrim(COALESCE(p_patch ->> 'completed_by', '')), '')::uuid
        WHEN v_next_status = 'done' AND v_task.completed_by IS NULL THEN v_uid
        ELSE v_task.completed_by
      END,
      completed_at = CASE
        WHEN v_next_status = 'open' THEN NULL
        WHEN p_patch ? 'completed_at' AND NULLIF(btrim(COALESCE(p_patch ->> 'completed_at', '')), '') IS NOT NULL
          THEN (p_patch ->> 'completed_at')::timestamptz
        WHEN v_next_status = 'done' AND v_task.completed_at IS NULL THEN now()
        ELSE v_task.completed_at
      END,
      submission_note = CASE
        WHEN p_patch ? 'submission_note' THEN btrim(COALESCE(p_patch ->> 'submission_note', ''))
        ELSE v_task.submission_note
      END,
      submission_url = CASE
        WHEN p_patch ? 'submission_url' THEN btrim(COALESCE(p_patch ->> 'submission_url', ''))
        ELSE v_task.submission_url
      END,
      verified_by = CASE
        WHEN v_next_status = 'open' THEN NULL
        WHEN v_is_staff AND (p_patch ? 'verified_by') THEN NULLIF(btrim(COALESCE(p_patch ->> 'verified_by', '')), '')::uuid
        ELSE v_task.verified_by
      END,
      verified_at = CASE
        WHEN v_next_status = 'open' THEN NULL
        WHEN v_is_staff AND (p_patch ? 'verified_at') THEN
          CASE WHEN NULLIF(btrim(COALESCE(p_patch ->> 'verified_at', '')), '') IS NULL THEN NULL ELSE (p_patch ->> 'verified_at')::timestamptz END
        ELSE v_task.verified_at
      END,
      advisor_comment = CASE
        WHEN v_next_status = 'open' THEN ''
        WHEN v_is_staff AND (p_patch ? 'advisor_comment') THEN btrim(COALESCE(p_patch ->> 'advisor_comment', ''))
        ELSE v_task.advisor_comment
      END,
      event_ids = v_next_ev_ids,
      event_id = v_next_ev_id,
      due_date = CASE
        WHEN p_patch ? 'due_date' THEN
          CASE WHEN NULLIF(btrim(COALESCE(p_patch ->> 'due_date', '')), '') IS NULL THEN NULL ELSE left(btrim(p_patch ->> 'due_date'), 10)::date END
        ELSE v_task.due_date
      END,
      fiscal_year = CASE
        WHEN p_patch ? 'fiscal_year' AND (p_patch ->> 'fiscal_year') ~ '^[0-9]+$' THEN (p_patch ->> 'fiscal_year')::integer
        ELSE v_task.fiscal_year
      END,
      description = CASE
        WHEN p_patch ? 'description' THEN btrim(COALESCE(p_patch ->> 'description', ''))
        ELSE v_task.description
      END,
      subtasks = v_shifted_subs,
      updated_at = now()
  WHERE id = p_task_id
  RETURNING * INTO v_saved;

  RETURN jsonb_build_object('ok', true, 'task', to_jsonb(v_saved));
END;
$function$;

REVOKE ALL ON FUNCTION public.update_admin_task_status_atomic(text, jsonb, timestamp with time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_admin_task_status_atomic(text, jsonb, timestamp with time zone) TO authenticated;

-- ============================================================================
-- 3. [#31] 年間指導計画・発声メニューのアトミック保存 ＆ 楽観ロック RPC
-- ============================================================================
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
  IF v_uid IS NULL OR NOT (
    public.is_active_approved_member()
    AND (public.is_advisor_or_external_staff() OR public.can_manage_admin_tasks())
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', '年間指導計画の編集・保存権限がありません');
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

CREATE OR REPLACE FUNCTION public.save_exercise_atomic(
  p_exercise jsonb,
  p_expected_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_is_staff boolean := public.is_advisor_or_external_staff();
  v_date date;
  v_req_status text;
  v_final_status text;
  v_nick text := '発声担当';
  v_existing public.exercises%ROWTYPE;
  v_has_existing boolean := false;
  v_adv_comment text := '';
  v_saved public.exercises%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT (
    public.is_active_approved_member()
    AND (v_is_staff OR public.has_role(ARRAY['exercise'::text, 'conductor'::text]) OR public.can_manage_admin_tasks())
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', '発声メニューの編集・保存権限がありません');
  END IF;

  IF p_exercise IS NULL OR jsonb_typeof(p_exercise) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'error', '発声メニューデータの形式が不正です');
  END IF;

  BEGIN
    v_date := left(btrim(COALESCE(p_exercise ->> 'date', '')), 10)::date;
  EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象日付が不正です');
  END;

  SELECT * INTO v_existing
  FROM public.exercises
  WHERE date = v_date
  FOR UPDATE;

  v_has_existing := FOUND;

  IF v_has_existing AND p_expected_updated_at IS NOT NULL AND v_existing.updated_at IS NOT NULL THEN
    IF date_trunc('milliseconds', v_existing.updated_at) <> date_trunc('milliseconds', p_expected_updated_at) THEN
      RETURN jsonb_build_object(
        'ok', false,
        'code', 'CONFLICT',
        'error', '他の担当者が直前にこの日の発声メニューを更新しました。最新状態を読み込んでから再度保存してください',
        'current', to_jsonb(v_existing)
      );
    END IF;
  END IF;

  v_req_status := COALESCE(NULLIF(btrim(COALESCE(p_exercise ->> 'status', '')), ''), 'draft');
  IF v_req_status NOT IN ('draft', 'pending', 'approved', 'revision') THEN
    v_req_status := 'draft';
  END IF;

  IF NOT v_is_staff THEN
    IF v_req_status IN ('approved', 'revision') THEN
      v_final_status := 'pending';
    ELSIF v_has_existing AND v_existing.status = 'approved' AND v_req_status = 'draft' THEN
      -- 既に承認・公開済みの発声メニューを生徒が修正した場合は draft に差し戻さず再申請（pending）へ遷移
      v_final_status := 'pending';
    ELSE
      v_final_status := v_req_status;
    END IF;
  ELSE
    v_final_status := v_req_status;
  END IF;

  SELECT COALESCE(NULLIF(btrim(nickname), ''), '発声担当') INTO v_nick
  FROM public.profiles
  WHERE id = v_uid;

  v_adv_comment := CASE
    WHEN v_is_staff AND (p_exercise ? 'advisor_comment') THEN COALESCE(p_exercise ->> 'advisor_comment', '')
    WHEN v_has_existing THEN COALESCE(v_existing.advisor_comment, '')
    ELSE ''
  END;

  INSERT INTO public.exercises (date, status, updated_by, items, advisor_comment, updated_at)
  VALUES (
    v_date,
    v_final_status,
    v_nick,
    CASE WHEN jsonb_typeof(p_exercise -> 'items') = 'array' THEN p_exercise -> 'items' ELSE '[]'::jsonb END,
    v_adv_comment,
    now()
  )
  ON CONFLICT (date) DO UPDATE SET
    status = EXCLUDED.status,
    updated_by = EXCLUDED.updated_by,
    items = EXCLUDED.items,
    advisor_comment = EXCLUDED.advisor_comment,
    updated_at = now()
  RETURNING * INTO v_saved;

  RETURN jsonb_build_object('ok', true, 'exercise', to_jsonb(v_saved));
END;
$function$;

REVOKE ALL ON FUNCTION public.save_exercise_atomic(jsonb, timestamp with time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_exercise_atomic(jsonb, timestamp with time zone) TO authenticated;

-- ============================================================================
-- 4. [#32] 複数テーブル横断削除・参照解除の単一トランザクション RPC 群
-- ============================================================================

-- 4-1. 本番（choir_events）の完全アトミック削除
CREATE OR REPLACE FUNCTION public.delete_choir_event_atomic(p_event_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_ev_id text := btrim(COALESCE(p_event_id, ''));
  v_ev public.choir_events%ROWTYPE;
  v_storage_files jsonb := '[]'::jsonb;
  v_comp_files jsonb := '[]'::jsonb;
  v_sch_files jsonb := '[]'::jsonb;
  v_at record;
  v_filtered_ids jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.can_manage_events() THEN
    RETURN jsonb_build_object('ok', false, 'error', '本番予定を削除する権限がありません');
  END IF;

  IF v_ev_id = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', '削除対象の本番IDが指定されていません');
  END IF;

  SELECT * INTO v_ev
  FROM public.choir_events
  WHERE id = v_ev_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', true, 'alreadyDeleted', true, 'storageFiles', '[]'::jsonb);
  END IF;

  -- Storage後処理用の添付ファイルパス一覧を収集（DBコミット後にクライアント側で安全削除）
  IF to_regclass('public.competition_attachments') IS NOT NULL THEN
    SELECT COALESCE(
      jsonb_agg(jsonb_build_object('bucket', COALESCE(storage_bucket, 'competition-attachments'), 'path', storage_path)),
      '[]'::jsonb
    )
    INTO v_comp_files
    FROM public.competition_attachments
    WHERE event_id = v_ev_id
      AND btrim(COALESCE(storage_path, '')) <> '';
  END IF;

  IF jsonb_typeof(v_ev.schedule_files) = 'array' THEN
    SELECT COALESCE(
      jsonb_agg(jsonb_build_object('bucket', 'event-schedules', 'path', elem ->> 'path')),
      '[]'::jsonb
    )
    INTO v_sch_files
    FROM jsonb_array_elements(v_ev.schedule_files) AS elem
    WHERE COALESCE(elem ->> 'storage', '') = 'supabase'
      AND btrim(COALESCE(elem ->> 'path', '')) <> '';
  END IF;

  v_storage_files := v_comp_files || v_sch_files;

  -- 1) Googleカレンダー同期履歴を再取込ブロック（ignored）へ更新
  IF to_regclass('public.calendar_sync_items') IS NOT NULL THEN
    UPDATE public.calendar_sync_items
    SET sync_state = 'ignored',
        linked_event_id = '',
        change_summary = '本番予定から削除済（再取込しない）',
        updated_at = now()
    WHERE linked_event_id = v_ev_id
       OR (
         item_kind = 'event'
         AND target_date = v_ev.date
         AND lower(btrim(COALESCE(summary, ''))) = lower(btrim(COALESCE(v_ev.name, '')))
       );
  END IF;

  -- 2) 双方向カレンダー送信キューの未適用エントリを整理
  IF to_regclass('public.calendar_outbox') IS NOT NULL THEN
    DELETE FROM public.calendar_outbox
    WHERE entity_kind = 'event' AND entity_id = v_ev_id AND status = 'pending';
  END IF;

  -- 3) 事務タスク（admin_tasks）の event_ids / event_id から該当本番IDを安全に除去
  FOR v_at IN
    SELECT id, event_id, event_ids
    FROM public.admin_tasks
    WHERE event_id = v_ev_id
       OR (jsonb_typeof(event_ids) = 'array' AND (event_ids ? v_ev_id))
    FOR UPDATE
  LOOP
    IF jsonb_typeof(v_at.event_ids) = 'array' THEN
      SELECT COALESCE(jsonb_agg(to_jsonb(val)), '[]'::jsonb)
      INTO v_filtered_ids
      FROM jsonb_array_elements_text(v_at.event_ids) AS val
      WHERE val <> v_ev_id AND btrim(val) <> '';
    ELSE
      v_filtered_ids := '[]'::jsonb;
    END IF;

    UPDATE public.admin_tasks
    SET event_ids = v_filtered_ids,
        event_id = CASE
          WHEN jsonb_array_length(v_filtered_ids) > 0 THEN v_filtered_ids ->> 0
          WHEN v_at.event_id = v_ev_id THEN NULL
          ELSE v_at.event_id
        END,
        updated_at = now()
    WHERE id = v_at.id;
  END LOOP;

  -- 4) つぶやき・日別計画の旧参照列をクリア
  UPDATE public.memos SET event_id = NULL WHERE event_id = v_ev_id;
  UPDATE public.daily_plans SET event_id = '' WHERE event_id = v_ev_id;

  -- 5) 本番本体を削除（competition_* / post_event_links は ON DELETE CASCADE で同一トランザクション削除）
  DELETE FROM public.choir_events WHERE id = v_ev_id;

  RETURN jsonb_build_object(
    'ok', true,
    'deletedId', v_ev_id,
    'storageFiles', v_storage_files
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.delete_choir_event_atomic(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_choir_event_atomic(text) TO authenticated;

-- 4-2. 曲（songs）と関連属性・本番プログラム参照の完全アトミック削除
CREATE OR REPLACE FUNCTION public.delete_song_atomic(p_song_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_sid text := btrim(COALESCE(p_song_id, ''));
  v_ev record;
  v_next_stages jsonb;
  v_next_song_ids jsonb;
  v_st jsonb;
  v_st_songs jsonb;
BEGIN
  IF v_uid IS NULL OR NOT (
    public.is_active_approved_member()
    AND (
      public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'accompanist'::text])
      OR public.can_manage_admin_tasks()
    )
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', '曲を削除する権限がありません');
  END IF;

  IF v_sid = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', '削除対象の曲IDが指定されていません');
  END IF;

  -- 1) 組曲・伴奏属性を削除
  IF to_regclass('public.song_attributes') IS NOT NULL THEN
    DELETE FROM public.song_attributes WHERE song_id = v_sid;
  END IF;

  -- 2) 本番（choir_events）の song_ids および stages 内の songIds から該当曲IDをアトミック除去
  FOR v_ev IN
    SELECT id, stages, song_ids
    FROM public.choir_events
    WHERE (jsonb_typeof(song_ids) = 'array' AND (song_ids ? v_sid))
       OR (jsonb_typeof(stages) = 'array' AND stages::text LIKE '%' || v_sid || '%')
    FOR UPDATE
  LOOP
    v_next_stages := '[]'::jsonb;
    IF jsonb_typeof(v_ev.stages) = 'array' AND jsonb_array_length(v_ev.stages) > 0 THEN
      FOR v_st IN SELECT elem FROM jsonb_array_elements(v_ev.stages) AS elem LOOP
        IF jsonb_typeof(v_st -> 'songIds') = 'array' THEN
          SELECT COALESCE(jsonb_agg(to_jsonb(x)), '[]'::jsonb)
          INTO v_st_songs
          FROM jsonb_array_elements_text(v_st -> 'songIds') AS x
          WHERE x <> v_sid;
          v_next_stages := v_next_stages || jsonb_build_array(jsonb_set(v_st, '{songIds}', v_st_songs, true));
        ELSE
          v_next_stages := v_next_stages || jsonb_build_array(v_st);
        END IF;
      END LOOP;
    END IF;

    IF jsonb_typeof(v_ev.song_ids) = 'array' THEN
      SELECT COALESCE(jsonb_agg(to_jsonb(x)), '[]'::jsonb)
      INTO v_next_song_ids
      FROM jsonb_array_elements_text(v_ev.song_ids) AS x
      WHERE x <> v_sid;
    ELSE
      v_next_song_ids := '[]'::jsonb;
    END IF;

    UPDATE public.choir_events
    SET stages = v_next_stages,
        song_ids = v_next_song_ids,
        updated_at = now()
    WHERE id = v_ev.id;
  END LOOP;

  -- 3) つぶやき履歴の song_id とメンバー曲別パート割キーを孤児化しないよう整理
  UPDATE public.memos SET song_id = '' WHERE song_id = v_sid;
  UPDATE public.profiles
  SET song_parts = song_parts - v_sid,
      updated_at = now()
  WHERE jsonb_typeof(song_parts) = 'object' AND (song_parts ? v_sid);

  -- 4) 曲本体を削除（milestones / tasks / milestone_drafts は ON DELETE CASCADE、competition_songs.song_id は ON DELETE SET NULL）
  DELETE FROM public.songs WHERE id = v_sid;

  RETURN jsonb_build_object('ok', true, 'deletedSongId', v_sid);
END;
$function$;

REVOKE ALL ON FUNCTION public.delete_song_atomic(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_song_atomic(text) TO authenticated;

-- 4-3. 大会記録（record / judge / note）＋添付メタのアトミック削除
CREATE OR REPLACE FUNCTION public.delete_competition_item_atomic(
  p_kind text,
  p_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_kind text := btrim(COALESCE(p_kind, ''));
  v_rec public.competition_records%ROWTYPE;
  v_jdg public.competition_judges%ROWTYPE;
  v_nte public.competition_notes%ROWTYPE;
  v_files jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_approved_member() THEN
    RETURN jsonb_build_object('ok', false, 'error', '削除権限がありません');
  END IF;

  IF p_id IS NULL OR v_kind NOT IN ('record', 'judge', 'note') THEN
    RETURN jsonb_build_object('ok', false, 'error', '削除対象の指定が不正です');
  END IF;

  IF v_kind = 'record' THEN
    SELECT * INTO v_rec FROM public.competition_records WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('ok', true, 'alreadyDeleted', true, 'storageFiles', '[]'::jsonb);
    END IF;
    IF v_rec.visibility = 'advisor_only' AND NOT public.is_advisor() THEN
      RETURN jsonb_build_object('ok', false, 'error', '顧問専用の大会記録は顧問のみ削除できます');
    END IF;
    IF NOT (public.can_manage_events() OR v_rec.created_by = v_uid) THEN
      RETURN jsonb_build_object('ok', false, 'error', '大会結果を削除する権限がありません');
    END IF;
  ELSIF v_kind = 'judge' THEN
    SELECT * INTO v_jdg FROM public.competition_judges WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('ok', true, 'alreadyDeleted', true, 'storageFiles', '[]'::jsonb);
    END IF;
    IF NOT public.is_advisor() THEN
      RETURN jsonb_build_object('ok', false, 'error', '審査員講評の削除は顧問専用です');
    END IF;
  ELSIF v_kind = 'note' THEN
    SELECT * INTO v_nte FROM public.competition_notes WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('ok', true, 'alreadyDeleted', true, 'storageFiles', '[]'::jsonb);
    END IF;
    IF v_nte.visibility = 'advisor_only' AND NOT public.is_advisor() THEN
      RETURN jsonb_build_object('ok', false, 'error', '顧問専用の記録メモは顧問のみ削除できます');
    END IF;
    IF NOT (v_nte.author_id = v_uid OR public.is_advisor() OR public.can_manage_admin_tasks()) THEN
      RETURN jsonb_build_object('ok', false, 'error', '他のメンバーの記録メモを削除する権限がありません');
    END IF;
  END IF;

  SELECT COALESCE(
    jsonb_agg(jsonb_build_object('bucket', COALESCE(storage_bucket, 'competition-attachments'), 'path', storage_path)),
    '[]'::jsonb
  )
  INTO v_files
  FROM public.competition_attachments
  WHERE parent_type = v_kind
    AND parent_id = p_id
    AND btrim(COALESCE(storage_path, '')) <> '';

  DELETE FROM public.competition_attachments
  WHERE parent_type = v_kind AND parent_id = p_id;

  IF v_kind = 'record' THEN
    DELETE FROM public.competition_records WHERE id = p_id;
  ELSIF v_kind = 'judge' THEN
    DELETE FROM public.competition_judges WHERE id = p_id;
  ELSIF v_kind = 'note' THEN
    DELETE FROM public.competition_notes WHERE id = p_id;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'deletedId', p_id,
    'storageFiles', v_files
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.delete_competition_item_atomic(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_competition_item_atomic(text, uuid) TO authenticated;

-- 4-4. Googleカレンダー側削除済み（calendar_deleted）アイテムの一括アトミック整理 RPC
CREATE OR REPLACE FUNCTION public.purge_calendar_deleted_sync_items_atomic(p_sync_ids text[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_it record;
  v_ev public.choir_events%ROWTYPE;
  v_dp public.daily_plans%ROWTYPE;
  v_has_part_content boolean;
  v_is_protected_ev boolean;
  v_del_sync_ids text[] := ARRAY[]::text[];
  v_del_ev_ids text[] := ARRAY[]::text[];
  v_del_plan_dates text[] := ARRAY[]::text[];
BEGIN
  IF v_uid IS NULL OR NOT (
    public.is_active_approved_member()
    AND (public.is_advisor_or_external_staff() OR public.can_manage_admin_tasks())
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'カレンダー削除予定を整理する権限がありません');
  END IF;

  IF p_sync_ids IS NULL OR COALESCE(array_length(p_sync_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object('ok', true, 'deletedSyncIds', '[]'::jsonb, 'deletedEventIds', '[]'::jsonb, 'deletedPlanDates', '[]'::jsonb);
  END IF;

  FOR v_it IN
    SELECT *
    FROM public.calendar_sync_items
    WHERE id = ANY(p_sync_ids)
      AND sync_state = 'calendar_deleted'
    FOR UPDATE
  LOOP
    IF v_it.item_kind = 'event' AND btrim(COALESCE(v_it.linked_event_id, '')) <> '' THEN
      SELECT * INTO v_ev
      FROM public.choir_events
      WHERE id = v_it.linked_event_id
      FOR UPDATE;

      IF FOUND AND (v_ev.id LIKE 'ev_gcal_%' OR COALESCE(v_ev.note, '') LIKE '%[Googleカレンダー連携]%') THEN
        v_is_protected_ev :=
          (jsonb_typeof(v_ev.song_ids) = 'array' AND jsonb_array_length(v_ev.song_ids) > 0)
          OR (jsonb_typeof(v_ev.manual_songs) = 'array' AND jsonb_array_length(v_ev.manual_songs) > 0)
          OR (jsonb_typeof(v_ev.schedule_files) = 'array' AND jsonb_array_length(v_ev.schedule_files) > 0)
          OR btrim(COALESCE(v_ev.schedule_url, '')) <> ''
          OR EXISTS (SELECT 1 FROM public.competition_records r WHERE r.event_id = v_ev.id)
          OR EXISTS (SELECT 1 FROM public.competition_judges j WHERE j.event_id = v_ev.id)
          OR EXISTS (SELECT 1 FROM public.competition_notes n WHERE n.event_id = v_ev.id)
          OR EXISTS (SELECT 1 FROM public.memos m WHERE m.event_id = v_ev.id)
          OR EXISTS (SELECT 1 FROM public.post_event_links l WHERE l.event_id = v_ev.id)
          OR EXISTS (
            SELECT 1 FROM public.admin_tasks t
            WHERE t.event_id = v_ev.id
               OR (jsonb_typeof(t.event_ids) = 'array' AND (t.event_ids ? v_ev.id))
          );

        IF NOT v_is_protected_ev THEN
          DELETE FROM public.choir_events WHERE id = v_ev.id;
          v_del_ev_ids := array_append(v_del_ev_ids, v_ev.id);
        END IF;
      END IF;
    ELSIF v_it.linked_plan_date IS NOT NULL THEN
      SELECT * INTO v_dp
      FROM public.daily_plans
      WHERE date = v_it.linked_plan_date
      FOR UPDATE;

      IF FOUND THEN
        v_has_part_content := false;
        IF jsonb_typeof(v_dp.part_plans) = 'object' THEN
          SELECT EXISTS (
            SELECT 1 FROM jsonb_each_text(v_dp.part_plans) AS kv(k, val)
            WHERE btrim(COALESCE(val, '')) <> ''
          ) INTO v_has_part_content;
        END IF;

        IF NOT (
          (jsonb_typeof(v_dp.timetable) = 'array' AND jsonb_array_length(v_dp.timetable) > 0)
          OR btrim(COALESCE(v_dp.actual_log, '')) <> ''
          OR v_has_part_content
        ) THEN
          DELETE FROM public.daily_plans WHERE date = v_it.linked_plan_date;
          v_del_plan_dates := array_append(v_del_plan_dates, v_it.linked_plan_date::text);
        END IF;
      END IF;
    END IF;

    DELETE FROM public.calendar_sync_items WHERE id = v_it.id;
    v_del_sync_ids := array_append(v_del_sync_ids, v_it.id);
  END LOOP;

  RETURN jsonb_build_object(
    'ok', true,
    'deletedSyncIds', to_jsonb(v_del_sync_ids),
    'deletedEventIds', to_jsonb(v_del_ev_ids),
    'deletedPlanDates', to_jsonb(v_del_plan_dates)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.purge_calendar_deleted_sync_items_atomic(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.purge_calendar_deleted_sync_items_atomic(text[]) TO authenticated;

-- ============================================================================
-- 5. [#32] Muse候補レビュー（承認・編集承認・却下）の冪等トランザクション化
-- ============================================================================

-- 同一 source_suggestion_id から複数の tasks が重複作成されないようユニークインデックスを保証
DO $$
BEGIN
  IF to_regclass('public.tasks') IS NOT NULL THEN
    -- 万一過去の連打で同一 source_suggestion_id の重複行が存在する場合は最古の1件を残して整理
    DELETE FROM public.tasks a
    USING public.tasks b
    WHERE a.source_suggestion_id IS NOT NULL
      AND a.source_suggestion_id = b.source_suggestion_id
      AND a.ctid > b.ctid;

    CREATE UNIQUE INDEX IF NOT EXISTS tasks_source_suggestion_uidx
      ON public.tasks (source_suggestion_id)
      WHERE source_suggestion_id IS NOT NULL;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.review_muse_suggestion_atomic(
  p_suggestion_id uuid,
  p_action text,
  p_create_task boolean DEFAULT false,
  p_category text DEFAULT NULL::text,
  p_song_id text DEFAULT NULL::text,
  p_part text DEFAULT NULL::text,
  p_task_title text DEFAULT NULL::text,
  p_task_detail text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_act text := btrim(COALESCE(p_action, ''));
  v_sugg public.muse_suggestions%ROWTYPE;
  v_memo public.memos%ROWTYPE;
  v_has_memo boolean := false;
  v_cat text;
  v_song_id text;
  v_part text;
  v_title text;
  v_detail text;
  v_measure_num integer := 9999;
  v_tags text[] := ARRAY[]::text[];
  v_next_status text;
  v_task public.tasks%ROWTYPE;
  v_has_other_pending boolean := false;
BEGIN
  IF v_uid IS NULL OR NOT (public.is_active_approved_member() AND public.is_advisor()) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Muse候補のレビューは顧問専用です');
  END IF;

  IF p_suggestion_id IS NULL OR v_act NOT IN ('approve', 'edit', 'reject') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'レビュー操作の指定が不正です');
  END IF;

  SELECT * INTO v_sugg
  FROM public.muse_suggestions
  WHERE id = p_suggestion_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象のMuse候補が見つかりません');
  END IF;

  -- 冪等ガード：すでにレビュー済みの場合は課題の二重作成を行わず正常応答
  IF v_sugg.status <> 'pending_review' THEN
    RETURN jsonb_build_object(
      'ok', true,
      'alreadyReviewed', true,
      'status', v_sugg.status
    );
  END IF;

  IF v_act = 'reject' THEN
    UPDATE public.muse_suggestions
    SET status = 'rejected',
        reviewed_by = v_uid,
        reviewed_at = now()
    WHERE id = p_suggestion_id;

    IF v_sugg.post_id IS NOT NULL AND btrim(v_sugg.post_id) <> '' THEN
      SELECT EXISTS (
        SELECT 1
        FROM public.muse_suggestions s
        WHERE s.post_id = v_sugg.post_id
          AND s.id <> p_suggestion_id
          AND s.status = 'pending_review'
      ) INTO v_has_other_pending;

      IF NOT v_has_other_pending THEN
        UPDATE public.memos
        SET muse_classified_at = now()
        WHERE id = v_sugg.post_id;
      END IF;
    END IF;

    RETURN jsonb_build_object('ok', true, 'alreadyReviewed', false, 'status', 'rejected');
  END IF;

  IF v_sugg.post_id IS NOT NULL AND btrim(v_sugg.post_id) <> '' THEN
    SELECT * INTO v_memo FROM public.memos WHERE id = v_sugg.post_id;
    v_has_memo := FOUND;
  END IF;

  v_cat := COALESCE(NULLIF(btrim(COALESCE(p_category, '')), ''), v_sugg.category);
  v_song_id := COALESCE(
    NULLIF(btrim(COALESCE(p_song_id, '')), ''),
    NULLIF(btrim(COALESCE(v_sugg.song_id, '')), ''),
    CASE WHEN v_has_memo THEN NULLIF(btrim(COALESCE(v_memo.song_id, '')), '') ELSE NULL END
  );
  v_part := NULLIF(btrim(COALESCE(p_part, v_sugg.part, '')), '');
  v_title := NULLIF(btrim(COALESCE(p_task_title, v_sugg.task_title, '')), '');
  v_detail := NULLIF(btrim(COALESCE(p_task_detail, v_sugg.task_detail, '')), '');
  v_next_status := CASE WHEN v_act = 'edit' THEN 'edited' ELSE 'approved' END;

  IF p_create_task THEN
    IF v_title IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'error', '課題タイトルを入力してください');
    END IF;
    IF v_song_id IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'code', 'SONG_REQUIRED', 'error', '課題化する場合は関連曲を選択してください');
    END IF;

    IF v_has_memo THEN
      IF v_memo.measure_num IS NOT NULL AND v_memo.measure_num <> 9999 THEN
        v_measure_num := v_memo.measure_num;
      END IF;
      IF v_memo.tags IS NOT NULL THEN
        v_tags := v_memo.tags;
      END IF;
    END IF;

    INSERT INTO public.tasks (
      song_id, title, detail, part, measure, measure_sort, tags,
      source_post_ids, status, review_status, created_by_mode, source_suggestion_id
    )
    VALUES (
      v_song_id,
      v_title,
      v_detail,
      v_part,
      CASE WHEN v_measure_num <> 9999 THEN v_measure_num::text || '小節' ELSE NULL END,
      v_measure_num,
      COALESCE(v_tags, ARRAY[]::text[]),
      CASE WHEN v_sugg.post_id IS NOT NULL AND btrim(v_sugg.post_id) <> '' THEN ARRAY[v_sugg.post_id] ELSE ARRAY[]::text[] END,
      'open',
      'approved',
      'muse',
      v_sugg.id
    )
    ON CONFLICT (source_suggestion_id) WHERE source_suggestion_id IS NOT NULL
    DO UPDATE SET
      song_id = EXCLUDED.song_id,
      title = EXCLUDED.title,
      detail = EXCLUDED.detail,
      part = EXCLUDED.part,
      updated_at = now()
    RETURNING * INTO v_task;
  END IF;

  UPDATE public.muse_suggestions
  SET category = v_cat,
      song_id = v_song_id,
      part = v_part,
      task_title = v_title,
      task_detail = v_detail,
      is_task_candidate = p_create_task,
      status = v_next_status,
      reviewed_by = v_uid,
      reviewed_at = now()
  WHERE id = p_suggestion_id;

  IF v_sugg.post_id IS NOT NULL AND btrim(v_sugg.post_id) <> '' THEN
    UPDATE public.memos
    SET muse_category = v_cat,
        muse_classified_at = now(),
        is_processed_to_task = CASE WHEN p_create_task THEN true ELSE is_processed_to_task END
    WHERE id = v_sugg.post_id;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'alreadyReviewed', false,
    'status', v_next_status,
    'task', CASE WHEN p_create_task THEN to_jsonb(v_task) ELSE 'null'::jsonb END
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.review_muse_suggestion_atomic(uuid, text, boolean, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_muse_suggestion_atomic(uuid, text, boolean, text, text, text, text, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
