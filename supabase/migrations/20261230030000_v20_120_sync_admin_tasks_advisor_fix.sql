-- ============================================================================
-- ChoirLog v20.120: sync_admin_tasks_for_event_date_atomic 顧問専用タスク保護
--   1. 非顧問が p_task_id で顧問専用タスクを直接指定した場合は明示エラー返却
--   2. 非顧問が本番一括同期を実行した際は顧問専用親タスクをスキップし、
--      通常タスクの日程同期が保護トリガーで巻き添え失敗しないよう修正
--   3. 非顧問への返却JSONから顧問専用サブタスクを strip_advisor_only_subtasks で除外
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-30（冪等・再実行可能・非破壊）
-- ============================================================================

CREATE OR REPLACE FUNCTION public.sync_admin_tasks_for_event_date_atomic(
  p_event_id text,
  p_old_date date,
  p_new_date date,
  p_task_id text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_is_advisor boolean := public.is_advisor();
  v_req_task_id text := NULLIF(btrim(COALESCE(p_task_id, '')), '');
  v_req_event_id text := NULLIF(btrim(COALESCE(p_event_id, '')), '');
  v_target_adv_only boolean;
  v_task public.admin_tasks%ROWTYPE;
  v_parent_offset integer;
  v_next_due date;
  v_next_fy integer;
  v_subs jsonb;
  v_next_subs jsonb;
  v_elem jsonb;
  v_patched jsonb;
  v_sub_offset integer;
  v_sub_due date;
  v_saved public.admin_tasks%ROWTYPE;
  v_saved_json jsonb;
  v_updated_tasks jsonb := '[]'::jsonb;
  v_count integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT public.can_manage_admin_tasks() THEN
    RETURN jsonb_build_object('ok', false, 'error', '事務タスクの日程同期権限がありません');
  END IF;

  IF p_new_date IS NULL OR (v_req_event_id IS NULL AND v_req_task_id IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'error', '同期対象の本番またはタスクが指定されていません');
  END IF;

  -- 単体指定で顧問専用タスクを非顧問が操作しようとした場合は明示拒否
  IF v_req_task_id IS NOT NULL AND NOT v_is_advisor THEN
    SELECT COALESCE(t.advisor_only, false)
    INTO v_target_adv_only
    FROM public.admin_tasks t
    WHERE t.id = v_req_task_id;
    IF COALESCE(v_target_adv_only, false) THEN
      RETURN jsonb_build_object('ok', false, 'error', '顧問のみ表示の事務タスクは顧問のみ操作できます');
    END IF;
  END IF;

  v_next_fy := CASE
    WHEN EXTRACT(MONTH FROM p_new_date)::integer >= 4 THEN EXTRACT(YEAR FROM p_new_date)::integer
    ELSE EXTRACT(YEAR FROM p_new_date)::integer - 1
  END;

  FOR v_task IN
    SELECT *
    FROM public.admin_tasks t
    WHERE t.status = 'open'
      AND (v_is_advisor OR NOT COALESCE(t.advisor_only, false))
      AND (v_req_task_id IS NULL OR t.id = v_req_task_id)
      AND (
        v_req_event_id IS NULL
        OR t.event_id = v_req_event_id
        OR (jsonb_typeof(t.event_ids) = 'array' AND (t.event_ids ? v_req_event_id))
      )
    FOR UPDATE
  LOOP
    v_parent_offset := CASE
      WHEN v_task.due_offset_days IS NOT NULL THEN v_task.due_offset_days
      WHEN v_task.due_date IS NOT NULL AND p_old_date IS NOT NULL THEN (v_task.due_date - p_old_date)
      ELSE 0
    END;
    v_next_due := p_new_date + v_parent_offset;

    v_subs := CASE WHEN jsonb_typeof(v_task.subtasks) = 'array' THEN v_task.subtasks ELSE '[]'::jsonb END;
    v_next_subs := '[]'::jsonb;

    FOR v_elem IN SELECT elem FROM jsonb_array_elements(v_subs) AS elem LOOP
      v_patched := v_elem;
      v_sub_offset := NULL;

      IF COALESCE(v_elem ->> 'offset_days', '') ~ '^-?[0-9]+$' THEN
        v_sub_offset := (v_elem ->> 'offset_days')::integer;
      ELSIF NULLIF(btrim(COALESCE(v_elem ->> 'due_date', '')), '') IS NOT NULL AND p_old_date IS NOT NULL THEN
        BEGIN
          v_sub_offset := (left(btrim(v_elem ->> 'due_date'), 10)::date - p_old_date);
        EXCEPTION WHEN OTHERS THEN
          v_sub_offset := NULL;
        END;
      END IF;

      IF v_sub_offset IS NOT NULL THEN
        v_sub_due := p_new_date + v_sub_offset;
        v_patched := v_patched || jsonb_build_object(
          'due_date', v_sub_due::text,
          'offset_days', v_sub_offset
        );
      END IF;

      IF COALESCE(v_elem ->> 'schedule_target_type', '') = 'plan'
         AND p_old_date IS NOT NULL
         AND left(btrim(COALESCE(v_elem ->> 'schedule_target_date', '')), 10) = p_old_date::text
      THEN
        v_patched := jsonb_set(v_patched, '{schedule_target_date}', to_jsonb(p_new_date::text), true);
      END IF;

      v_next_subs := v_next_subs || jsonb_build_array(v_patched);
    END LOOP;

    UPDATE public.admin_tasks
    SET due_date = v_next_due,
        due_offset_days = v_parent_offset,
        fiscal_year = v_next_fy,
        subtasks = v_next_subs,
        updated_at = now()
    WHERE id = v_task.id
    RETURNING * INTO v_saved;

    v_saved_json := to_jsonb(v_saved);
    IF NOT v_is_advisor THEN
      v_saved_json := jsonb_set(v_saved_json, '{subtasks}', public.strip_advisor_only_subtasks(v_saved.subtasks), true);
    END IF;

    v_updated_tasks := v_updated_tasks || jsonb_build_array(v_saved_json);
    v_count := v_count + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'ok', true,
    'updated_count', v_count,
    'tasks', v_updated_tasks
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.sync_admin_tasks_for_event_date_atomic(text, date, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_admin_tasks_for_event_date_atomic(text, date, date, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
