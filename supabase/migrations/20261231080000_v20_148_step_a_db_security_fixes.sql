-- ============================================================================
-- ChoirLog v20.148: Step A-後半 DBセキュリティ・整合性修正（10項目）
--   1. preserve_advisor_only_subtasks: accounting_meta に加え classroom_keywords を OLD から復元 (A5-01)
--   2. save_admin_task_atomic: _preserve_sub_exec_fields / 未指定キーのみ保護で編集消失防止＋has_undone_advisor_subtasks 付与 (A5-01)
--   3. sync_admin_tasks_for_event_date_atomic: p_only_undone 維持＋app.choirlog_date_sync GUC・顧問専用同時同期復元 (A5-02)
--   4. has_advisor_only_subtasks: accounting_meta / classroom_keywords 存在検査を追加し直接SELECT/Realtime露出遮断 (A3-02)
--   5. admin_tasks_update 顧問限定化 ＆ guard_admin_tasks_verification() 強化 (A3-03)
--   6. event_operation_packs_delete 顧問限定化 ＆ guard_event_operation_packs_fields() 強化 (A3-04)
--   7. choir_events BEFORE DELETE 顧問従属保護トリガー新設 (A2-02)
--   8. enqueue_muse_task_request('analyze_competition'): 実カラム名へ修正 (A2-05)
--   9. 旧残骸 event_results / event_judge_scores / judge-scans 非破壊閉鎖 (A3-05)
--  10. 残存RLS/RPC の is_active_approved_member() 統一・IS NULL 除去 (A3-06)
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-31（冪等・再実行可能・非破壊）
-- ============================================================================

-- ============================================================================
-- 1. public.preserve_advisor_only_subtasks() (A5-01)
--    accounting_meta と classroom_keywords の両方を ID 一致で OLD から復元
-- ============================================================================
CREATE OR REPLACE FUNCTION public.preserve_advisor_only_subtasks(p_old_subs jsonb, p_new_subs jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  WITH old_arr AS (
    SELECT elem, ord
    FROM jsonb_array_elements(
      CASE WHEN p_old_subs IS NOT NULL AND jsonb_typeof(p_old_subs) = 'array' THEN p_old_subs ELSE '[]'::jsonb END
    ) WITH ORDINALITY AS t(elem, ord)
  ),
  normalized_new AS (
    SELECT
      CASE
        WHEN jsonb_typeof(elem) = 'object' THEN
          (elem - 'accounting_meta' - 'classroom_keywords')
          || jsonb_build_object('advisor_only', false)
          || COALESCE(
            (
              SELECT (
                CASE WHEN o.elem ? 'accounting_meta' THEN jsonb_build_object('accounting_meta', o.elem -> 'accounting_meta') ELSE '{}'::jsonb END
              ) || (
                CASE WHEN o.elem ? 'classroom_keywords' THEN jsonb_build_object('classroom_keywords', o.elem -> 'classroom_keywords') ELSE '{}'::jsonb END
              )
              FROM old_arr o
              WHERE jsonb_typeof(o.elem) = 'object'
                AND COALESCE(elem ->> 'id', '') <> ''
                AND COALESCE(o.elem ->> 'id', '') = COALESCE(elem ->> 'id', '')
              LIMIT 1
            ),
            '{}'::jsonb
          )
        ELSE elem
      END AS elem,
      ord
    FROM jsonb_array_elements(
      CASE WHEN p_new_subs IS NOT NULL AND jsonb_typeof(p_new_subs) = 'array' THEN p_new_subs ELSE '[]'::jsonb END
    ) WITH ORDINALITY AS t(elem, ord)
    WHERE NOT (
      jsonb_typeof(elem) = 'object'
      AND COALESCE(elem ->> 'id', '') <> ''
      AND EXISTS (
        SELECT 1
        FROM old_arr o
        WHERE lower(COALESCE(o.elem ->> 'advisor_only', '')) IN ('true', 't', '1')
          AND COALESCE(o.elem ->> 'id', '') = COALESCE(elem ->> 'id', '')
      )
    )
  ),
  preserved_old AS (
    SELECT elem, ord
    FROM old_arr
    WHERE jsonb_typeof(elem) = 'object'
      AND lower(COALESCE(elem ->> 'advisor_only', '')) IN ('true', 't', '1')
  ),
  combined AS (
    SELECT elem, 1 AS grp, ord FROM normalized_new
    UNION ALL
    SELECT elem, 2 AS grp, ord FROM preserved_old
  )
  SELECT COALESCE(
    (SELECT jsonb_agg(elem ORDER BY grp, ord) FROM combined),
    '[]'::jsonb
  );
$$;

REVOKE ALL ON FUNCTION public.preserve_advisor_only_subtasks(jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.preserve_advisor_only_subtasks(jsonb, jsonb) TO authenticated;

-- ============================================================================
-- 2. public.save_admin_task_atomic() (A5-01)
--    明示更新された checklist / doc_status / ref_url の上書きロールバックを解消し、
--    未指定キーと _preserve_sub_exec_fields=true 時のみ OLD 値を保護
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
  v_is_advisor boolean := public.is_advisor();
  v_preserve_exec boolean := COALESCE((p_task ->> '_preserve_sub_exec_fields')::boolean, false);
  v_id text;
  v_title text;
  v_due date := NULL;
  v_due_offset integer := NULL;
  v_ev_ids jsonb := '[]'::jsonb;
  v_first_ev_id text := NULL;
  v_default_fy integer;
  v_existing public.admin_tasks%ROWTYPE;
  v_old_subs jsonb := '[]'::jsonb;
  v_in_subs jsonb := '[]'::jsonb;
  v_new_clean_subs jsonb := '[]'::jsonb;
  v_merged_subs jsonb := '[]'::jsonb;
  v_new_sub jsonb;
  v_old_sub jsonb;
  v_preserved_fields jsonb;
  v_sub_id text;
  v_existing_sub_count integer := 0;
  v_saved public.admin_tasks%ROWTYPE;
  v_saved_json jsonb;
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

  IF (p_task ? 'due_offset_days') AND COALESCE(p_task ->> 'due_offset_days', '') ~ '^-?[0-9]+$' THEN
    v_due_offset := (p_task ->> 'due_offset_days')::integer;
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

  v_default_fy := CASE
    WHEN EXTRACT(MONTH FROM timezone('Asia/Tokyo', now()))::integer >= 4
      THEN EXTRACT(YEAR FROM timezone('Asia/Tokyo', now()))::integer
    ELSE EXTRACT(YEAR FROM timezone('Asia/Tokyo', now()))::integer - 1
  END;

  v_in_subs := CASE WHEN jsonb_typeof(p_task -> 'subtasks') = 'array' THEN p_task -> 'subtasks' ELSE '[]'::jsonb END;
  IF NOT v_is_advisor THEN
    v_in_subs := public.preserve_advisor_only_subtasks('[]'::jsonb, v_in_subs);
  END IF;

  IF p_is_new THEN
    FOR v_new_sub IN SELECT elem FROM jsonb_array_elements(v_in_subs) AS elem LOOP
      IF NOT v_is_staff THEN
        v_new_sub := v_new_sub || jsonb_build_object(
          'verified_by', '',
          'verified_at', NULL,
          'advisor_comment', '',
          'advisor_only', false
        );
      ELSIF NOT v_is_advisor THEN
        v_new_sub := v_new_sub || jsonb_build_object('advisor_only', false);
      END IF;
      v_new_clean_subs := v_new_clean_subs || jsonb_build_array(v_new_sub);
    END LOOP;

    INSERT INTO public.admin_tasks (
      id, title, description, category, event_id, event_ids, template_key,
      fiscal_year, due_date, due_offset_days, priority, assignee_ids, subtasks,
      status, completed_by, completed_at,
      require_submission, submission_prompt, submission_note, submission_url,
      verified_by, verified_at, advisor_comment, advisor_only,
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
      CASE
        WHEN COALESCE(p_task ->> 'fiscal_year', '') ~ '^[0-9]{4}$' THEN (p_task ->> 'fiscal_year')::integer
        ELSE v_default_fy
      END,
      v_due,
      v_due_offset,
      CASE WHEN COALESCE(p_task ->> 'priority', 'normal') IN ('high', 'normal', 'low') THEN p_task ->> 'priority' ELSE 'normal' END,
      CASE WHEN jsonb_typeof(p_task -> 'assignee_ids') = 'array' THEN p_task -> 'assignee_ids' ELSE '[]'::jsonb END,
      v_new_clean_subs,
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
      CASE WHEN v_is_advisor THEN COALESCE((p_task ->> 'advisor_only')::boolean, false) ELSE false END,
      v_uid,
      now(),
      now()
    )
    RETURNING * INTO v_saved;

    v_saved_json := to_jsonb(v_saved);
    IF NOT v_is_advisor THEN
      v_saved_json := jsonb_set(
        jsonb_set(v_saved_json, '{subtasks}', public.strip_advisor_only_subtasks(v_saved.subtasks), true),
        '{has_undone_advisor_subtasks}',
        to_jsonb(EXISTS (
          SELECT 1
          FROM jsonb_array_elements(
            CASE WHEN jsonb_typeof(v_saved.subtasks) = 'array' THEN v_saved.subtasks ELSE '[]'::jsonb END
          ) AS s
          WHERE lower(COALESCE(s ->> 'advisor_only', '')) IN ('true', 't', '1')
            AND NOT COALESCE((s ->> 'done')::boolean, false)
        )),
        true
      );
    END IF;
    RETURN jsonb_build_object('ok', true, 'task', v_saved_json);
  END IF;

  SELECT * INTO v_existing
  FROM public.admin_tasks
  WHERE id = v_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', '編集対象の事務タスクが見つかりません（削除された可能性があります）');
  END IF;

  IF COALESCE(v_existing.advisor_only, false) AND NOT v_is_advisor THEN
    RETURN jsonb_build_object('ok', false, 'error', '顧問のみ表示の事務タスクは顧問のみ編集できます');
  END IF;

  v_old_subs := CASE WHEN jsonb_typeof(v_existing.subtasks) = 'array' THEN v_existing.subtasks ELSE '[]'::jsonb END;
  v_existing_sub_count := CASE
    WHEN v_is_advisor THEN COALESCE(jsonb_array_length(v_old_subs), 0)
    ELSE COALESCE(jsonb_array_length(public.strip_advisor_only_subtasks(v_old_subs)), 0)
  END;

  IF p_expected_updated_at IS NOT NULL AND v_existing.updated_at IS NOT NULL THEN
    IF date_trunc('milliseconds', v_existing.updated_at) <> date_trunc('milliseconds', p_expected_updated_at) THEN
      IF v_existing.title IS DISTINCT FROM COALESCE(p_task ->> '_base_title', v_existing.title)
         OR v_existing.due_date::text IS DISTINCT FROM COALESCE(NULLIF(p_task ->> '_base_due_date', ''), v_existing.due_date::text)
         OR (
           p_task ? '_base_subtask_count'
           AND v_existing_sub_count <> COALESCE((p_task ->> '_base_subtask_count')::integer, -1)
         )
      THEN
        v_saved_json := to_jsonb(v_existing);
        IF NOT v_is_advisor THEN
          v_saved_json := jsonb_set(
            jsonb_set(v_saved_json, '{subtasks}', public.strip_advisor_only_subtasks(v_existing.subtasks), true),
            '{has_undone_advisor_subtasks}',
            to_jsonb(EXISTS (
              SELECT 1
              FROM jsonb_array_elements(
                CASE WHEN jsonb_typeof(v_existing.subtasks) = 'array' THEN v_existing.subtasks ELSE '[]'::jsonb END
              ) AS s
              WHERE lower(COALESCE(s ->> 'advisor_only', '')) IN ('true', 't', '1')
                AND NOT COALESCE((s ->> 'done')::boolean, false)
            )),
            true
          );
        END IF;
        RETURN jsonb_build_object(
          'ok', false,
          'code', 'CONFLICT',
          'error', '他のメンバーが直前にこの事務タスクの構成を更新しました。最新状態を読み込みましたので確認して再度保存してください',
          'current', v_saved_json
        );
      END IF;
    END IF;
  END IF;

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
      IF NOT v_is_advisor AND lower(COALESCE(v_old_sub ->> 'advisor_only', '')) IN ('true', 't', '1') THEN
        CONTINUE;
      END IF;
      v_preserved_fields := jsonb_build_object(
        'done', COALESCE((v_old_sub ->> 'done')::boolean, false),
        'done_by', COALESCE(v_old_sub ->> 'done_by', ''),
        'done_at', CASE WHEN v_old_sub -> 'done_at' IS NULL THEN 'null'::jsonb ELSE v_old_sub -> 'done_at' END,
        'submission_note', COALESCE(v_old_sub ->> 'submission_note', ''),
        'submission_url', COALESCE(v_old_sub ->> 'submission_url', ''),
        'verified_by', COALESCE(v_old_sub ->> 'verified_by', ''),
        'verified_at', CASE WHEN v_old_sub -> 'verified_at' IS NULL THEN 'null'::jsonb ELSE v_old_sub -> 'verified_at' END,
        'advisor_comment', COALESCE(v_old_sub ->> 'advisor_comment', ''),
        'advisor_only', CASE
          WHEN v_is_advisor AND (v_new_sub ? 'advisor_only') THEN lower(COALESCE(v_new_sub ->> 'advisor_only', '')) IN ('true', 't', '1')
          ELSE lower(COALESCE(v_old_sub ->> 'advisor_only', '')) IN ('true', 't', '1')
        END
      );
      -- 親編集フォーム(_preserve_sub_exec_fields=true)または未指定キーのみ既存実行値を保持し、明示更新のロールバックを防止
      IF (v_preserve_exec OR NOT (v_new_sub ? 'checklist')) AND (v_old_sub ? 'checklist') THEN
        v_preserved_fields := jsonb_set(v_preserved_fields, '{checklist}', v_old_sub -> 'checklist', true);
      END IF;
      IF (v_preserve_exec OR NOT (v_new_sub ? 'doc_status')) AND (v_old_sub ? 'doc_status') THEN
        v_preserved_fields := jsonb_set(v_preserved_fields, '{doc_status}', v_old_sub -> 'doc_status', true);
      END IF;
      IF (v_preserve_exec OR NOT (v_new_sub ? 'ref_url')) AND (v_old_sub ? 'ref_url') THEN
        v_preserved_fields := jsonb_set(v_preserved_fields, '{ref_url}', v_old_sub -> 'ref_url', true);
      END IF;
      IF NOT (v_new_sub ? 'submit_method') AND (v_old_sub ? 'submit_method') THEN
        v_preserved_fields := jsonb_set(v_preserved_fields, '{submit_method}', v_old_sub -> 'submit_method', true);
      END IF;
      IF NOT (v_new_sub ? 'due_time') AND (v_old_sub ? 'due_time') THEN
        v_preserved_fields := jsonb_set(v_preserved_fields, '{due_time}', v_old_sub -> 'due_time', true);
      END IF;
      IF NOT (v_new_sub ? 'accounting_meta') AND (v_old_sub ? 'accounting_meta') THEN
        v_preserved_fields := jsonb_set(v_preserved_fields, '{accounting_meta}', v_old_sub -> 'accounting_meta', true);
      END IF;
      IF NOT (v_new_sub ? 'classroom_keywords') AND (v_old_sub ? 'classroom_keywords') THEN
        v_preserved_fields := jsonb_set(v_preserved_fields, '{classroom_keywords}', v_old_sub -> 'classroom_keywords', true);
      END IF;
      v_merged_subs := v_merged_subs || jsonb_build_array(v_new_sub || v_preserved_fields);
    ELSE
      v_merged_subs := v_merged_subs || jsonb_build_array(
        v_new_sub || jsonb_build_object(
          'done', COALESCE((v_new_sub ->> 'done')::boolean, false),
          'verified_by', CASE WHEN v_is_staff THEN COALESCE(v_new_sub ->> 'verified_by', '') ELSE '' END,
          'verified_at', CASE WHEN v_is_staff AND v_new_sub -> 'verified_at' IS NOT NULL THEN v_new_sub -> 'verified_at' ELSE 'null'::jsonb END,
          'advisor_comment', CASE WHEN v_is_staff THEN COALESCE(v_new_sub ->> 'advisor_comment', '') ELSE '' END,
          'advisor_only', CASE WHEN v_is_advisor THEN lower(COALESCE(v_new_sub ->> 'advisor_only', '')) IN ('true', 't', '1') ELSE false END
        )
      );
    END IF;
  END LOOP;

  IF NOT v_is_advisor THEN
    v_merged_subs := public.preserve_advisor_only_subtasks(v_old_subs, v_merged_subs);
  END IF;

  UPDATE public.admin_tasks
  SET title = v_title,
      description = btrim(COALESCE(p_task ->> 'description', '')),
      category = btrim(COALESCE(p_task ->> 'category', '')),
      event_id = v_first_ev_id,
      event_ids = v_ev_ids,
      template_key = NULLIF(btrim(COALESCE(p_task ->> 'template_key', v_existing.template_key, '')), ''),
      fiscal_year = CASE
        WHEN COALESCE(p_task ->> 'fiscal_year', '') ~ '^[0-9]{4}$' THEN (p_task ->> 'fiscal_year')::integer
        ELSE v_existing.fiscal_year
      END,
      due_date = v_due,
      due_offset_days = CASE
        WHEN p_task ? 'due_offset_days' THEN v_due_offset
        ELSE v_existing.due_offset_days
      END,
      priority = CASE WHEN COALESCE(p_task ->> 'priority', 'normal') IN ('high', 'normal', 'low') THEN p_task ->> 'priority' ELSE v_existing.priority END,
      assignee_ids = CASE WHEN jsonb_typeof(p_task -> 'assignee_ids') = 'array' THEN p_task -> 'assignee_ids' ELSE v_existing.assignee_ids END,
      subtasks = v_merged_subs,
      require_submission = COALESCE((p_task ->> 'require_submission')::boolean, v_existing.require_submission),
      submission_prompt = btrim(COALESCE(p_task ->> 'submission_prompt', v_existing.submission_prompt)),
      advisor_only = CASE
        WHEN v_is_advisor AND (p_task ? 'advisor_only') THEN COALESCE((p_task ->> 'advisor_only')::boolean, false)
        ELSE v_existing.advisor_only
      END,
      updated_at = now()
  WHERE id = v_id
  RETURNING * INTO v_saved;

  v_saved_json := to_jsonb(v_saved);
  IF NOT v_is_advisor THEN
    v_saved_json := jsonb_set(
      jsonb_set(v_saved_json, '{subtasks}', public.strip_advisor_only_subtasks(v_saved.subtasks), true),
      '{has_undone_advisor_subtasks}',
      to_jsonb(EXISTS (
        SELECT 1
        FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(v_saved.subtasks) = 'array' THEN v_saved.subtasks ELSE '[]'::jsonb END
        ) AS s
        WHERE lower(COALESCE(s ->> 'advisor_only', '')) IN ('true', 't', '1')
          AND NOT COALESCE((s ->> 'done')::boolean, false)
      )),
      true
    );
  END IF;
  RETURN jsonb_build_object('ok', true, 'task', v_saved_json);
END;
$function$;

REVOKE ALL ON FUNCTION public.save_admin_task_atomic(jsonb, boolean, timestamp with time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_admin_task_atomic(jsonb, boolean, timestamp with time zone) TO authenticated;

-- ============================================================================
-- 3. public.sync_admin_tasks_for_event_date_atomic() (A5-02)
--    p_only_undone 維持 ＋ v20_134 #094（app.choirlog_date_sync GUC・顧問専用同時同期）復元
-- ============================================================================
CREATE OR REPLACE FUNCTION public.sync_admin_tasks_for_event_date_atomic(
  p_event_id text,
  p_old_date date,
  p_new_date date,
  p_task_id text DEFAULT NULL::text,
  p_only_undone boolean DEFAULT true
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

  PERFORM set_config('app.choirlog_date_sync', '1', true);

  FOR v_task IN
    SELECT *
    FROM public.admin_tasks t
    WHERE t.status = 'open'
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
      IF COALESCE(p_only_undone, true) AND lower(COALESCE(v_elem ->> 'done', '')) IN ('true', 't', '1') THEN
        v_next_subs := v_next_subs || jsonb_build_array(v_elem);
        CONTINUE;
      END IF;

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

    -- 非顧問には顧問専用親タスクの存在・内容を返却しない
    IF v_is_advisor OR NOT COALESCE(v_saved.advisor_only, false) THEN
      v_saved_json := to_jsonb(v_saved);
      IF NOT v_is_advisor THEN
        v_saved_json := jsonb_set(
          jsonb_set(v_saved_json, '{subtasks}', public.strip_advisor_only_subtasks(v_saved.subtasks), true),
          '{has_undone_advisor_subtasks}',
          to_jsonb(EXISTS (
            SELECT 1
            FROM jsonb_array_elements(
              CASE WHEN jsonb_typeof(v_saved.subtasks) = 'array' THEN v_saved.subtasks ELSE '[]'::jsonb END
            ) AS s
            WHERE lower(COALESCE(s ->> 'advisor_only', '')) IN ('true', 't', '1')
              AND NOT COALESCE((s ->> 'done')::boolean, false)
          )),
          true
        );
      END IF;
      v_updated_tasks := v_updated_tasks || jsonb_build_array(v_saved_json);
      v_count := v_count + 1;
    END IF;
  END LOOP;

  PERFORM set_config('app.choirlog_date_sync', '', true);

  RETURN jsonb_build_object(
    'ok', true,
    'updated_count', v_count,
    'tasks', v_updated_tasks
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.sync_admin_tasks_for_event_date_atomic(text, date, date, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_admin_tasks_for_event_date_atomic(text, date, date, text, boolean) TO authenticated;

-- ============================================================================
-- 4. public.has_advisor_only_subtasks() (A3-02)
--    accounting_meta / classroom_keywords を含むサブタスクも直接SELECT/Realtimeから遮断
-- ============================================================================
CREATE OR REPLACE FUNCTION public.has_advisor_only_subtasks(p_subs jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN p_subs IS NULL OR jsonb_typeof(p_subs) <> 'array' THEN false
    ELSE EXISTS (
      SELECT 1
      FROM jsonb_array_elements(p_subs) AS elem
      WHERE jsonb_typeof(elem) = 'object'
        AND (
          lower(COALESCE(elem ->> 'advisor_only', '')) IN ('true', 't', '1')
          OR (elem ? 'accounting_meta')
          OR (elem ? 'classroom_keywords')
        )
    )
  END;
$function$;

REVOKE ALL ON FUNCTION public.has_advisor_only_subtasks(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_advisor_only_subtasks(jsonb) TO authenticated;

-- ============================================================================
-- 5. admin_tasks_update RLS厳格化 ＆ guard_admin_tasks_verification() 強化 (A3-03)
-- ============================================================================
DROP POLICY IF EXISTS admin_tasks_update ON public.admin_tasks;
CREATE POLICY admin_tasks_update ON public.admin_tasks
  FOR UPDATE TO authenticated
  USING (public.is_advisor())
  WITH CHECK (public.is_advisor());

CREATE OR REPLACE FUNCTION public.guard_admin_tasks_verification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid_text text := COALESCE((SELECT auth.uid())::text, '');
  v_is_staff boolean := public.is_advisor_or_external_staff();
  v_can_manage boolean := public.can_manage_admin_tasks();
  v_old_subs jsonb := CASE WHEN jsonb_typeof(OLD.subtasks) = 'array' THEN OLD.subtasks ELSE '[]'::jsonb END;
  v_new_subs jsonb := CASE WHEN jsonb_typeof(NEW.subtasks) = 'array' THEN NEW.subtasks ELSE '[]'::jsonb END;
  v_sanitized_subs jsonb := '[]'::jsonb;
  v_old_sub jsonb;
  v_new_sub jsonb;
  v_sub_id text;
  v_sub_title text;
  v_sub_asg jsonb;
  v_has_sub_asg boolean;
  v_is_my_sub boolean;
  v_merged_sub jsonb;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT public.is_active_approved_member() THEN
    RAISE EXCEPTION '事務タスクを更新する権限がありません';
  END IF;

  -- (A) 管理者（顧問・外部スタッフ・現役学指揮・現役部長/副部長）以外は管理項目と他者担当サブタスクの変更を保護
  IF NOT v_can_manage THEN
    NEW.title := OLD.title;
    NEW.description := OLD.description;
    NEW.category := OLD.category;
    NEW.event_id := OLD.event_id;
    NEW.event_ids := OLD.event_ids;
    NEW.template_key := OLD.template_key;
    NEW.fiscal_year := OLD.fiscal_year;
    NEW.due_date := OLD.due_date;
    NEW.due_offset_days := OLD.due_offset_days;
    NEW.priority := OLD.priority;
    NEW.assignee_ids := OLD.assignee_ids;
    NEW.comments := OLD.comments;
    NEW.require_submission := OLD.require_submission;
    NEW.submission_prompt := OLD.submission_prompt;
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;

    IF jsonb_array_length(v_old_subs) > 0 THEN
      FOR v_old_sub IN SELECT elem FROM jsonb_array_elements(v_old_subs) AS elem LOOP
        v_sub_id := COALESCE(NULLIF(btrim(v_old_sub ->> 'id'), ''), '');
        v_sub_title := COALESCE(NULLIF(btrim(v_old_sub ->> 'title'), ''), '');

        SELECT n INTO v_new_sub
        FROM jsonb_array_elements(v_new_subs) AS n
        WHERE (v_sub_id <> '' AND COALESCE(n ->> 'id', '') = v_sub_id)
           OR (v_sub_id = '' AND COALESCE(n ->> 'title', '') = v_sub_title)
        LIMIT 1;

        v_sub_asg := CASE WHEN jsonb_typeof(v_old_sub -> 'assignee_ids') = 'array' THEN v_old_sub -> 'assignee_ids' ELSE '[]'::jsonb END;
        v_has_sub_asg := (jsonb_array_length(v_sub_asg) > 0) OR (COALESCE(btrim(v_old_sub ->> 'assignee_id'), '') <> '');
        v_is_my_sub := (v_uid_text <> '') AND (
          (v_sub_asg ? v_uid_text)
          OR (COALESCE(v_old_sub ->> 'assignee_id', '') = v_uid_text)
          OR (NOT v_has_sub_asg AND jsonb_typeof(OLD.assignee_ids) = 'array' AND OLD.assignee_ids ? v_uid_text)
        );

        IF v_new_sub IS NULL OR NOT v_is_my_sub THEN
          v_sanitized_subs := v_sanitized_subs || jsonb_build_array(v_old_sub);
        ELSE
          v_merged_sub := v_old_sub || jsonb_build_object(
            'done', COALESCE((v_new_sub ->> 'done')::boolean, false),
            'done_by', COALESCE(v_new_sub ->> 'done_by', ''),
            'done_at', CASE WHEN v_new_sub -> 'done_at' IS NULL THEN 'null'::jsonb ELSE v_new_sub -> 'done_at' END,
            'submission_note', COALESCE(v_new_sub ->> 'submission_note', ''),
            'submission_url', COALESCE(v_new_sub ->> 'submission_url', '')
          );
          v_sanitized_subs := v_sanitized_subs || jsonb_build_array(v_merged_sub);
        END IF;
      END LOOP;
      NEW.subtasks := v_sanitized_subs;
      v_new_subs := v_sanitized_subs;

      -- 未完了サブタスクが残っている間は一般担当者による親タスク完了を防止
      IF NEW.status = 'done' AND OLD.status IS DISTINCT FROM 'done' THEN
        IF EXISTS (
          SELECT 1 FROM jsonb_array_elements(v_new_subs) AS s
          WHERE NOT COALESCE((s ->> 'done')::boolean, false)
        ) THEN
          RAISE EXCEPTION '未完了のサブタスクがあるため親タスクを完了にできません';
        END IF;
      END IF;
    END IF;
  END IF;

  -- (B) 顧問・外部指導スタッフ以外は、親タスクおよび各サブタスクの顧問確認（verified_* / advisor_comment）を保護
  IF NOT v_is_staff THEN
    IF NEW.status = 'open' AND OLD.status IS DISTINCT FROM 'open' THEN
      IF OLD.verified_at IS NOT NULL THEN
        RAISE EXCEPTION '顧問確認済みのタスクを未完了へ戻せるのは顧問・指導スタッフのみです';
      END IF;
      NEW.verified_by := NULL;
      NEW.verified_at := NULL;
      NEW.advisor_comment := '';
    ELSE
      NEW.verified_by := OLD.verified_by;
      NEW.verified_at := OLD.verified_at;
      NEW.advisor_comment := OLD.advisor_comment;
    END IF;

    IF jsonb_typeof(NEW.subtasks) = 'array' AND jsonb_array_length(NEW.subtasks) > 0 THEN
      v_sanitized_subs := '[]'::jsonb;
      FOR v_new_sub IN SELECT elem FROM jsonb_array_elements(NEW.subtasks) AS elem LOOP
        v_sub_id := COALESCE(NULLIF(btrim(v_new_sub ->> 'id'), ''), '');
        v_sub_title := COALESCE(NULLIF(btrim(v_new_sub ->> 'title'), ''), '');

        SELECT o INTO v_old_sub
        FROM jsonb_array_elements(v_old_subs) AS o
        WHERE (v_sub_id <> '' AND COALESCE(o ->> 'id', '') = v_sub_id)
           OR (v_sub_id = '' AND COALESCE(o ->> 'title', '') = v_sub_title)
        LIMIT 1;

        IF NOT COALESCE((v_new_sub ->> 'done')::boolean, false)
           AND COALESCE((v_old_sub ->> 'done')::boolean, false) THEN
          IF COALESCE(NULLIF(btrim(v_old_sub ->> 'verified_at'), ''), '') <> '' THEN
            RAISE EXCEPTION '顧問確認済みのサブタスクを未完了へ戻せるのは顧問・指導スタッフのみです';
          END IF;
          v_merged_sub := v_new_sub || jsonb_build_object(
            'verified_by', '',
            'verified_at', NULL,
            'advisor_comment', ''
          );
        ELSIF v_old_sub IS NOT NULL THEN
          v_merged_sub := v_new_sub || jsonb_build_object(
            'verified_by', COALESCE(v_old_sub ->> 'verified_by', ''),
            'verified_at', CASE WHEN v_old_sub -> 'verified_at' IS NULL THEN 'null'::jsonb ELSE v_old_sub -> 'verified_at' END,
            'advisor_comment', COALESCE(v_old_sub ->> 'advisor_comment', '')
          );
        ELSE
          v_merged_sub := v_new_sub || jsonb_build_object(
            'verified_by', '',
            'verified_at', NULL,
            'advisor_comment', ''
          );
        END IF;
        v_sanitized_subs := v_sanitized_subs || jsonb_build_array(v_merged_sub);
      END LOOP;
      NEW.subtasks := v_sanitized_subs;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_admin_tasks_verification() FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 6. event_operation_packs_delete 厳格化 ＆ guard_event_operation_packs_fields() 強化 (A3-04)
-- ============================================================================
DROP POLICY IF EXISTS event_operation_packs_delete ON public.event_operation_packs;
CREATE POLICY event_operation_packs_delete ON public.event_operation_packs
  FOR DELETE TO authenticated
  USING (public.is_advisor());

CREATE OR REPLACE FUNCTION public.guard_event_operation_packs_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_old_vars jsonb := '{}'::jsonb;
  v_new_vars jsonb := '{}'::jsonb;
  v_stu jsonb;
  v_par jsonb;
  v_spr jsonb;
  v_award jsonb;
BEGIN
  v_new_vars := CASE WHEN jsonb_typeof(NEW.variable_fields) = 'object' THEN NEW.variable_fields ELSE '{}'::jsonb END;
  -- 説明会録画URLは顧問専用機密（event_advisor_secrets）へ隔離するため公開テーブルでは常に除去
  v_new_vars := v_new_vars - 'ncon_box_recording_url';

  IF v_uid IS NULL THEN
    NEW.variable_fields := v_new_vars;
    RETURN NEW;
  END IF;

  NEW.updated_by := v_uid;

  IF public.is_advisor() THEN
    NEW.variable_fields := v_new_vars;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.variable_fields IS NOT NULL AND jsonb_typeof(OLD.variable_fields) = 'object' THEN
    v_old_vars := OLD.variable_fields;
  END IF;

  -- pack_type 変更経由のバイパスを防ぐため、種別に関わらず常に顧問確定フィールドを保護する
  IF (NEW.pack_type = 'club_trial') OR (v_old_vars ? 'expected_students_count') OR (v_new_vars ? 'expected_students_count') THEN
    v_stu := CASE WHEN v_old_vars ? 'expected_students_count' THEN v_old_vars -> 'expected_students_count' ELSE to_jsonb(0) END;
    v_new_vars := jsonb_set(v_new_vars, '{expected_students_count}', v_stu, true);
  END IF;

  IF (NEW.pack_type = 'club_trial') OR (v_old_vars ? 'expected_parents_count') OR (v_new_vars ? 'expected_parents_count') THEN
    v_par := CASE WHEN v_old_vars ? 'expected_parents_count' THEN v_old_vars -> 'expected_parents_count' ELSE to_jsonb(0) END;
    v_new_vars := jsonb_set(v_new_vars, '{expected_parents_count}', v_par, true);
  END IF;

  IF (NEW.pack_type = 'club_trial') OR (v_old_vars ? 'spare_copies_count') OR (v_new_vars ? 'spare_copies_count') THEN
    v_spr := CASE WHEN v_old_vars ? 'spare_copies_count' THEN v_old_vars -> 'spare_copies_count' ELSE to_jsonb(10) END;
    v_new_vars := jsonb_set(v_new_vars, '{spare_copies_count}', v_spr, true);
  END IF;

  IF (NEW.pack_type = 'kobunren_chorus') OR (v_old_vars ? 'kobunren_award_qualifying') OR (v_new_vars ? 'kobunren_award_qualifying') THEN
    v_award := CASE WHEN v_old_vars ? 'kobunren_award_qualifying' THEN v_old_vars -> 'kobunren_award_qualifying' ELSE 'false'::jsonb END;
    v_new_vars := jsonb_set(v_new_vars, '{kobunren_award_qualifying}', v_award, true);
  END IF;

  NEW.variable_fields := v_new_vars;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_event_operation_packs_fields() FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 7. choir_events BEFORE DELETE 顧問従属保護トリガー (A2-02)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.guard_choir_events_delete_advisor_records()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_has_advisor_data boolean := false;
BEGIN
  IF (SELECT auth.uid()) IS NULL OR public.is_advisor() THEN
    RETURN OLD;
  END IF;

  IF to_regclass('public.event_advisor_secrets') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.event_advisor_secrets WHERE event_id = OLD.id
    ) INTO v_has_advisor_data;
  END IF;

  IF NOT v_has_advisor_data AND to_regclass('public.competition_judges') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.competition_judges WHERE event_id = OLD.id
    ) INTO v_has_advisor_data;
  END IF;

  IF NOT v_has_advisor_data AND to_regclass('public.competition_records') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.competition_records WHERE event_id = OLD.id AND visibility = 'advisor_only'::text
    ) INTO v_has_advisor_data;
  END IF;

  IF NOT v_has_advisor_data AND to_regclass('public.competition_notes') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.competition_notes WHERE event_id = OLD.id AND visibility = 'advisor_only'::text
    ) INTO v_has_advisor_data;
  END IF;

  IF v_has_advisor_data THEN
    RAISE EXCEPTION '顧問専用の機密情報・審査員講評・記録が紐づく本番は顧問のみ削除できます';
  END IF;

  RETURN OLD;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_choir_events_delete_advisor_records() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_choir_events_delete_advisor_records ON public.choir_events;
CREATE TRIGGER trg_guard_choir_events_delete_advisor_records
  BEFORE DELETE ON public.choir_events
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_choir_events_delete_advisor_records();

-- ============================================================================
-- 8. public.enqueue_muse_task_request() (A2-05)
--    analyze_competition の存在しない列参照 (award/total_points/next_stage_result) を実カラムへ修正
-- ============================================================================
CREATE OR REPLACE FUNCTION public.enqueue_muse_task_request(
  p_type text,
  p_song_id text DEFAULT NULL,
  p_event_ids text[] DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_type text := btrim(COALESCE(p_type, ''));
  v_song_id text := NULLIF(btrim(COALESCE(p_song_id, '')), '');
  v_can_edit boolean := false;
  v_existing_id uuid;
  v_existing_status text;
  v_post_ids text[] := ARRAY[]::text[];
  v_tasks_json jsonb := '[]'::jsonb;
  v_song_title text := '';
  v_events_json jsonb := '[]'::jsonb;
  v_payload jsonb := '{}'::jsonb;
  v_idem_key text;
  v_new_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ログインが必要です');
  END IF;

  v_can_edit := public.is_active_approved_member()
    AND (
      public.is_advisor()
      OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'trainer'::text, 'accompanist'::text])
    );

  IF NOT COALESCE(v_can_edit, false) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Museへの整理・提案依頼は顧問・幹部・指導スタッフのみ実行できます');
  END IF;

  IF to_regclass('public.muse_requests') IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Muse連携テーブルが未初期化です');
  END IF;

  IF v_type NOT IN ('consolidate_tasks', 'suggest_milestones', 'analyze_competition') THEN
    RETURN jsonb_build_object('ok', false, 'error', '未対応のMuse依頼種別です');
  END IF;

  IF v_type = 'consolidate_tasks' THEN
    SELECT r.id, r.status
    INTO v_existing_id, v_existing_status
    FROM public.muse_requests r
    WHERE r.type = 'consolidate_tasks'
      AND r.status IN ('pending', 'processing')
    ORDER BY r.created_at DESC
    LIMIT 1;

    IF v_existing_id IS NOT NULL THEN
      RETURN jsonb_build_object(
        'ok', true,
        'request_id', v_existing_id,
        'status', v_existing_status,
        'reused', true
      );
    END IF;

    SELECT COALESCE(array_agg(m.id ORDER BY m.created_at ASC), ARRAY[]::text[])
    INTO v_post_ids
    FROM (
      SELECT id, created_at
      FROM public.memos
      WHERE is_processed_to_task = false
        AND kind = 'song'
        AND COALESCE(scope, '') NOT IN ('personal', 'advisor_only')
        AND COALESCE(song_id, '') <> ''
        AND (v_song_id IS NULL OR song_id = v_song_id)
      ORDER BY created_at ASC
      LIMIT 80
    ) m;

    IF COALESCE(array_length(v_post_ids, 1), 0) = 0 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'EMPTY', 'error', '未整理の対象つぶやきはありません');
    END IF;

    v_payload := jsonb_build_object(
      'source', 'app',
      'song_id', v_song_id,
      'post_ids', to_jsonb(v_post_ids),
      'count', array_length(v_post_ids, 1)
    );
    v_idem_key := 'consolidate_tasks:' || COALESCE(v_song_id, 'all') || ':' || (extract(epoch FROM clock_timestamp()) * 1000)::bigint::text;

  ELSIF v_type = 'suggest_milestones' THEN
    IF v_song_id IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'error', '対象の曲を選択してください');
    END IF;

    SELECT COALESCE(s.title, v_song_id)
    INTO v_song_title
    FROM public.songs s
    WHERE s.id = v_song_id;

    SELECT r.id, r.status
    INTO v_existing_id, v_existing_status
    FROM public.muse_requests r
    WHERE r.type = 'suggest_milestones'
      AND r.status IN ('pending', 'processing')
      AND r.payload ->> 'song_id' = v_song_id
    ORDER BY r.created_at DESC
    LIMIT 1;

    IF v_existing_id IS NOT NULL THEN
      RETURN jsonb_build_object(
        'ok', true,
        'request_id', v_existing_id,
        'status', v_existing_status,
        'reused', true
      );
    END IF;

    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', t.id,
          'title', t.title,
          'detail', COALESCE(t.detail, ''),
          'measure', COALESCE(t.measure, ''),
          'measure_sort', COALESCE(t.measure_sort, 9999),
          'part', COALESCE(t.part, ''),
          'tags', COALESCE(to_jsonb(t.tags), '[]'::jsonb),
          'milestone_id', t.milestone_id
        )
        ORDER BY COALESCE(t.measure_sort, 9999) ASC, t.created_at ASC
      ),
      '[]'::jsonb
    )
    INTO v_tasks_json
    FROM public.tasks t
    WHERE t.song_id = v_song_id
      AND t.status = 'open'
      AND COALESCE(t.review_status, 'approved') = 'approved';

    IF jsonb_array_length(v_tasks_json) = 0 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'EMPTY', 'error', 'この曲には未完了の承認済み課題がありません');
    END IF;

    v_payload := jsonb_build_object(
      'source', 'app',
      'song_id', v_song_id,
      'song_title', v_song_title,
      'tasks', v_tasks_json,
      'task_count', jsonb_array_length(v_tasks_json)
    );
    v_idem_key := 'suggest_milestones:' || v_song_id || ':' || (extract(epoch FROM clock_timestamp()) * 1000)::bigint::text;

  ELSIF v_type = 'analyze_competition' THEN
    IF p_event_ids IS NULL OR COALESCE(array_length(p_event_ids, 1), 0) = 0 THEN
      RETURN jsonb_build_object('ok', false, 'error', '比較対象の本番が指定されていません');
    END IF;

    SELECT r.id, r.status
    INTO v_existing_id, v_existing_status
    FROM public.muse_requests r
    WHERE r.type = 'analyze_competition'
      AND r.status IN ('pending', 'processing')
      AND r.payload -> 'event_ids' = to_jsonb(p_event_ids)
    ORDER BY r.created_at DESC
    LIMIT 1;

    IF v_existing_id IS NOT NULL THEN
      RETURN jsonb_build_object(
        'ok', true,
        'request_id', v_existing_id,
        'status', v_existing_status,
        'reused', true
      );
    END IF;

    IF to_regclass('public.choir_events') IS NOT NULL THEN
      SELECT COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'id', e.id,
            'name', e.name,
            'date', e.date,
            'venue', COALESCE(e.venue, ''),
            'award', COALESCE(cr.award_label, ''),
            'award_label', COALESCE(cr.award_label, ''),
            'rank_label', COALESCE(cr.rank_label, ''),
            'rank_num', cr.rank_num,
            'total_score', cr.total_score,
            'rank_points', cr.rank_points
          )
          ORDER BY e.date ASC
        ),
        '[]'::jsonb
      )
      INTO v_events_json
      FROM public.choir_events e
      LEFT JOIN public.competition_records cr
        ON cr.event_id = e.id
       AND (cr.visibility = 'all' OR public.is_advisor())
      WHERE e.id = ANY(p_event_ids);
    END IF;

    v_payload := jsonb_build_object(
      'source', 'app',
      'event_ids', to_jsonb(p_event_ids),
      'events', v_events_json
    );
    v_idem_key := 'analyze_competition:' || array_to_string(p_event_ids, ',') || ':' || (extract(epoch FROM clock_timestamp()) * 1000)::bigint::text;
  END IF;

  INSERT INTO public.muse_requests (
    type,
    status,
    payload,
    requested_by,
    idempotency_key
  )
  VALUES (
    v_type,
    'pending',
    v_payload,
    v_uid,
    v_idem_key
  )
  RETURNING id INTO v_new_id;

  RETURN jsonb_build_object(
    'ok', true,
    'request_id', v_new_id,
    'status', 'pending',
    'reused', false
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.enqueue_muse_task_request(text, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enqueue_muse_task_request(text, text, text[]) TO authenticated;

-- ============================================================================
-- 9. 旧残骸 event_results / event_judge_scores / judge-scans 非破壊閉鎖 (A3-05)
-- ============================================================================
DO $$
BEGIN
  IF to_regclass('public.event_results') IS NOT NULL THEN
    DROP POLICY IF EXISTS event_results_select ON public.event_results;
    DROP POLICY IF EXISTS event_results_insert ON public.event_results;
    DROP POLICY IF EXISTS event_results_update ON public.event_results;
    DROP POLICY IF EXISTS event_results_delete ON public.event_results;
    REVOKE ALL ON TABLE public.event_results FROM PUBLIC, anon, authenticated;
    IF EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'event_results') THEN
      ALTER PUBLICATION supabase_realtime DROP TABLE public.event_results;
    END IF;
  END IF;

  IF to_regclass('public.event_judge_scores') IS NOT NULL THEN
    DROP POLICY IF EXISTS event_judge_scores_select ON public.event_judge_scores;
    DROP POLICY IF EXISTS event_judge_scores_insert ON public.event_judge_scores;
    DROP POLICY IF EXISTS event_judge_scores_update ON public.event_judge_scores;
    DROP POLICY IF EXISTS event_judge_scores_delete ON public.event_judge_scores;
    REVOKE ALL ON TABLE public.event_judge_scores FROM PUBLIC, anon, authenticated;
    IF EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'event_judge_scores') THEN
      ALTER PUBLICATION supabase_realtime DROP TABLE public.event_judge_scores;
    END IF;
  END IF;
END $$;

DROP POLICY IF EXISTS judge_scans_select ON storage.objects;
DROP POLICY IF EXISTS judge_scans_insert ON storage.objects;
DROP POLICY IF EXISTS judge_scans_delete ON storage.objects;

-- ============================================================================
-- 10. 残存RLS/RPC の is_active_approved_member() 統一・IS NULL 許容削除 (A3-06)
-- ============================================================================

-- 10-1. 大会・メモ関連ヘルパー関数 5本
CREATE OR REPLACE FUNCTION public.can_link_memo_to_event(p_memo_id text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.memos m
    WHERE m.id = p_memo_id
      AND public.is_active_approved_member()
      AND (
        (m.scope = 'advisor_only'::text AND public.is_advisor())
        OR (m.scope = 'personal'::text AND (m.author_id = (SELECT auth.uid()) OR public.is_advisor()))
        OR (
          m.scope <> ALL (ARRAY['personal'::text, 'advisor_only'::text])
          AND (
            m.author_id = (SELECT auth.uid())
            OR public.is_advisor()
            OR public.can_manage_admin_tasks()
          )
        )
      )
  );
$function$;

CREATE OR REPLACE FUNCTION public.can_edit_memo_attachments(p_memo_id text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.memos m
    WHERE m.id = p_memo_id
      AND public.is_active_approved_member()
      AND (
        (m.scope = 'advisor_only'::text AND public.is_advisor())
        OR (
          m.scope <> 'advisor_only'::text
          AND (m.author_id = (SELECT auth.uid()) OR public.is_advisor())
        )
      )
  );
$function$;

CREATE OR REPLACE FUNCTION public.can_view_competition_parent(p_parent_type text, p_parent_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT public.is_active_approved_member() AND (
    (p_parent_type = 'record'::text AND EXISTS (
      SELECT 1 FROM public.competition_records r
      WHERE r.id = p_parent_id AND (r.visibility = 'all'::text OR public.is_advisor())
    ))
    OR (p_parent_type = 'judge'::text AND EXISTS (
      SELECT 1 FROM public.competition_judges j
      WHERE j.id = p_parent_id AND (j.visibility = 'all'::text OR public.is_advisor())
    ))
    OR (p_parent_type = 'note'::text AND EXISTS (
      SELECT 1 FROM public.competition_notes n
      WHERE n.id = p_parent_id AND (n.visibility = 'all'::text OR public.is_advisor())
    ))
  );
$function$;

CREATE OR REPLACE FUNCTION public.can_write_competition_parent(p_parent_type text, p_parent_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT public.is_active_approved_member() AND (
    (p_parent_type = 'record'::text AND EXISTS (
      SELECT 1 FROM public.competition_records r
      WHERE r.id = p_parent_id
        AND (
          public.is_advisor()
          OR (r.visibility = 'all'::text AND public.can_manage_admin_tasks())
        )
    ))
    OR (p_parent_type = 'judge'::text AND public.is_advisor() AND EXISTS (
      SELECT 1 FROM public.competition_judges j WHERE j.id = p_parent_id
    ))
    OR (p_parent_type = 'note'::text AND EXISTS (
      SELECT 1 FROM public.competition_notes n
      WHERE n.id = p_parent_id
        AND (
          public.is_advisor()
          OR (n.visibility = 'all'::text AND n.author_id = (SELECT auth.uid()))
        )
    ))
  );
$function$;

CREATE OR REPLACE FUNCTION public.can_view_competition_storage_object(p_path text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT public.is_active_approved_member() AND (
    public.is_advisor()
    OR EXISTS (
      SELECT 1 FROM public.competition_attachments ca
      WHERE ca.storage_path = p_path
        AND public.can_view_competition_parent(ca.parent_type, ca.parent_id)
    )
    OR EXISTS (
      SELECT 1 FROM public.post_attachments pa
      WHERE pa.storage_path = p_path
        AND public.can_view_memo(pa.memo_id)
    )
  );
$function$;

REVOKE ALL ON FUNCTION public.can_link_memo_to_event(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_link_memo_to_event(text) TO authenticated;
REVOKE ALL ON FUNCTION public.can_edit_memo_attachments(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_edit_memo_attachments(text) TO authenticated;
REVOKE ALL ON FUNCTION public.can_view_competition_parent(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_competition_parent(text, uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.can_write_competition_parent(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_write_competition_parent(text, uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.can_view_competition_storage_object(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_competition_storage_object(text) TO authenticated;

-- 10-2. 大会・メモ関連7テーブル RLS 統一（IS NULL 許容削除）
DROP POLICY IF EXISTS competition_records_select ON public.competition_records;
CREATE POLICY competition_records_select ON public.competition_records
  FOR SELECT TO authenticated
  USING (
    public.is_active_approved_member()
    AND (visibility = 'all'::text OR public.is_advisor())
  );

DROP POLICY IF EXISTS competition_records_insert ON public.competition_records;
CREATE POLICY competition_records_insert ON public.competition_records
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_approved_member()
    AND public.can_manage_admin_tasks()
    AND (visibility <> 'advisor_only'::text OR public.is_advisor())
  );

DROP POLICY IF EXISTS competition_records_update ON public.competition_records;
CREATE POLICY competition_records_update ON public.competition_records
  FOR UPDATE TO authenticated
  USING (
    public.is_active_approved_member()
    AND (
      public.is_advisor()
      OR (visibility = 'all'::text AND public.can_manage_admin_tasks())
    )
  )
  WITH CHECK (
    public.is_active_approved_member()
    AND (
      public.is_advisor()
      OR (visibility = 'all'::text AND public.can_manage_admin_tasks())
    )
  );

DROP POLICY IF EXISTS competition_records_delete ON public.competition_records;
CREATE POLICY competition_records_delete ON public.competition_records
  FOR DELETE TO authenticated
  USING (
    public.is_active_approved_member()
    AND (
      public.is_advisor()
      OR (visibility = 'all'::text AND public.can_manage_admin_tasks())
    )
  );

DROP POLICY IF EXISTS competition_songs_select ON public.competition_songs;
CREATE POLICY competition_songs_select ON public.competition_songs
  FOR SELECT TO authenticated
  USING (public.is_active_approved_member());

DROP POLICY IF EXISTS competition_songs_insert ON public.competition_songs;
CREATE POLICY competition_songs_insert ON public.competition_songs
  FOR INSERT TO authenticated
  WITH CHECK (public.is_active_approved_member() AND public.can_manage_admin_tasks());

DROP POLICY IF EXISTS competition_songs_update ON public.competition_songs;
CREATE POLICY competition_songs_update ON public.competition_songs
  FOR UPDATE TO authenticated
  USING (public.is_active_approved_member() AND public.can_manage_admin_tasks())
  WITH CHECK (public.is_active_approved_member() AND public.can_manage_admin_tasks());

DROP POLICY IF EXISTS competition_songs_delete ON public.competition_songs;
CREATE POLICY competition_songs_delete ON public.competition_songs
  FOR DELETE TO authenticated
  USING (public.is_active_approved_member() AND public.can_manage_admin_tasks());

DROP POLICY IF EXISTS competition_judges_select ON public.competition_judges;
CREATE POLICY competition_judges_select ON public.competition_judges
  FOR SELECT TO authenticated
  USING (
    public.is_active_approved_member()
    AND (visibility = 'all'::text OR public.is_advisor())
  );

DROP POLICY IF EXISTS competition_judges_insert ON public.competition_judges;
CREATE POLICY competition_judges_insert ON public.competition_judges
  FOR INSERT TO authenticated
  WITH CHECK (public.is_advisor());

DROP POLICY IF EXISTS competition_judges_update ON public.competition_judges;
CREATE POLICY competition_judges_update ON public.competition_judges
  FOR UPDATE TO authenticated
  USING (public.is_advisor())
  WITH CHECK (public.is_advisor());

DROP POLICY IF EXISTS competition_judges_delete ON public.competition_judges;
CREATE POLICY competition_judges_delete ON public.competition_judges
  FOR DELETE TO authenticated
  USING (public.is_advisor());

DROP POLICY IF EXISTS competition_notes_select ON public.competition_notes;
CREATE POLICY competition_notes_select ON public.competition_notes
  FOR SELECT TO authenticated
  USING (
    public.is_active_approved_member()
    AND (visibility = 'all'::text OR public.is_advisor())
  );

DROP POLICY IF EXISTS competition_notes_insert ON public.competition_notes;
CREATE POLICY competition_notes_insert ON public.competition_notes
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_approved_member()
    AND author_id = (SELECT auth.uid())
    AND (visibility <> 'advisor_only'::text OR public.is_advisor())
  );

DROP POLICY IF EXISTS competition_notes_update ON public.competition_notes;
CREATE POLICY competition_notes_update ON public.competition_notes
  FOR UPDATE TO authenticated
  USING (
    public.is_active_approved_member()
    AND (
      public.is_advisor()
      OR (visibility = 'all'::text AND author_id = (SELECT auth.uid()))
    )
  )
  WITH CHECK (
    public.is_active_approved_member()
    AND (
      public.is_advisor()
      OR (visibility = 'all'::text AND author_id = (SELECT auth.uid()))
    )
  );

DROP POLICY IF EXISTS competition_notes_delete ON public.competition_notes;
CREATE POLICY competition_notes_delete ON public.competition_notes
  FOR DELETE TO authenticated
  USING (
    public.is_active_approved_member()
    AND (
      public.is_advisor()
      OR (visibility = 'all'::text AND author_id = (SELECT auth.uid()))
    )
  );

DROP POLICY IF EXISTS competition_attachments_select ON public.competition_attachments;
CREATE POLICY competition_attachments_select ON public.competition_attachments
  FOR SELECT TO authenticated
  USING (public.can_view_competition_parent(parent_type, parent_id));

DROP POLICY IF EXISTS competition_attachments_insert ON public.competition_attachments;
CREATE POLICY competition_attachments_insert ON public.competition_attachments
  FOR INSERT TO authenticated
  WITH CHECK (
    public.can_write_competition_parent(parent_type, parent_id)
    AND uploaded_by = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS competition_attachments_delete ON public.competition_attachments;
CREATE POLICY competition_attachments_delete ON public.competition_attachments
  FOR DELETE TO authenticated
  USING (
    public.is_advisor()
    OR public.can_write_competition_parent(parent_type, parent_id)
  );

DROP POLICY IF EXISTS post_event_links_select ON public.post_event_links;
CREATE POLICY post_event_links_select ON public.post_event_links
  FOR SELECT TO authenticated
  USING (public.can_view_memo(memo_id));

DROP POLICY IF EXISTS post_event_links_insert ON public.post_event_links;
CREATE POLICY post_event_links_insert ON public.post_event_links
  FOR INSERT TO authenticated
  WITH CHECK (
    public.can_link_memo_to_event(memo_id)
    AND linked_by = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS post_event_links_update ON public.post_event_links;
CREATE POLICY post_event_links_update ON public.post_event_links
  FOR UPDATE TO authenticated
  USING (public.can_link_memo_to_event(memo_id))
  WITH CHECK (public.can_link_memo_to_event(memo_id));

DROP POLICY IF EXISTS post_event_links_delete ON public.post_event_links;
CREATE POLICY post_event_links_delete ON public.post_event_links
  FOR DELETE TO authenticated
  USING (public.can_link_memo_to_event(memo_id));

DROP POLICY IF EXISTS post_attachments_select ON public.post_attachments;
CREATE POLICY post_attachments_select ON public.post_attachments
  FOR SELECT TO authenticated
  USING (public.can_view_memo(memo_id));

DROP POLICY IF EXISTS post_attachments_insert ON public.post_attachments;
CREATE POLICY post_attachments_insert ON public.post_attachments
  FOR INSERT TO authenticated
  WITH CHECK (
    public.can_edit_memo_attachments(memo_id)
    AND uploaded_by = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS post_attachments_delete ON public.post_attachments;
CREATE POLICY post_attachments_delete ON public.post_attachments
  FOR DELETE TO authenticated
  USING (
    public.is_advisor()
    OR uploaded_by = (SELECT auth.uid())
    OR public.can_edit_memo_attachments(memo_id)
  );

-- 10-3. append_event_schedule_file()
CREATE OR REPLACE FUNCTION public.append_event_schedule_file(p_event_id text, p_file jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_next jsonb;
BEGIN
  IF NOT (public.is_active_approved_member() AND public.can_manage_events()) THEN
    RAISE EXCEPTION '本番予定表の追加権限がありません';
  END IF;
  IF p_event_id IS NULL OR btrim(p_event_id) = '' OR p_file IS NULL OR jsonb_typeof(p_file) <> 'object' THEN
    RAISE EXCEPTION 'invalid payload';
  END IF;

  UPDATE public.choir_events
  SET schedule_files = COALESCE(schedule_files, '[]'::jsonb) || jsonb_build_array(p_file),
      updated_at = now()
  WHERE id = p_event_id
  RETURNING schedule_files INTO v_next;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'event not found';
  END IF;
  RETURN v_next;
END;
$function$;

REVOKE ALL ON FUNCTION public.append_event_schedule_file(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.append_event_schedule_file(text, jsonb) TO authenticated;

-- 10-4. remove_event_schedule_file()
CREATE OR REPLACE FUNCTION public.remove_event_schedule_file(
  p_event_id text,
  p_file_id text DEFAULT '',
  p_file_url text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_nick text := '';
  v_is_manager boolean := false;
  v_files jsonb;
  v_target jsonb;
  v_next jsonb := '[]'::jsonb;
  v_elem jsonb;
  v_matched boolean := false;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_approved_member() THEN
    RAISE EXCEPTION 'not allowed';
  END IF;
  IF p_event_id IS NULL OR btrim(p_event_id) = '' THEN
    RAISE EXCEPTION 'invalid event_id';
  END IF;
  IF COALESCE(btrim(p_file_id), '') = '' AND COALESCE(btrim(p_file_url), '') = '' THEN
    RAISE EXCEPTION 'file identifier required';
  END IF;

  SELECT COALESCE(nickname, '')
    INTO v_nick
  FROM public.profiles
  WHERE id = v_uid;

  v_is_manager := (public.is_advisor_or_external_staff() OR public.can_manage_admin_tasks());

  SELECT COALESCE(schedule_files, '[]'::jsonb)
    INTO v_files
  FROM public.choir_events
  WHERE id = p_event_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'event not found';
  END IF;

  FOR v_elem IN SELECT value FROM jsonb_array_elements(v_files)
  LOOP
    IF NOT v_matched AND (
      (COALESCE(btrim(p_file_id), '') <> '' AND COALESCE(v_elem->>'id', '') = p_file_id)
      OR (COALESCE(btrim(p_file_url), '') <> '' AND COALESCE(v_elem->>'url', '') = p_file_url)
    ) THEN
      v_target := v_elem;
      v_matched := true;
    ELSE
      v_next := v_next || jsonb_build_array(v_elem);
    END IF;
  END LOOP;

  IF NOT v_matched THEN
    RETURN v_files;
  END IF;

  IF NOT v_is_manager THEN
    IF NOT (
      COALESCE(v_target->>'uploadedByUid', '') = v_uid::text
      OR (
        COALESCE(v_target->>'uploadedByUid', '') = ''
        AND v_nick <> ''
        AND COALESCE(v_target->>'uploadedBy', '') = v_nick
      )
    ) THEN
      RAISE EXCEPTION 'permission denied';
    END IF;
  END IF;

  UPDATE public.choir_events
  SET schedule_files = v_next,
      updated_at = now()
  WHERE id = p_event_id;

  RETURN v_next;
END;
$function$;

REVOKE ALL ON FUNCTION public.remove_event_schedule_file(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_event_schedule_file(text, text, text) TO authenticated;

-- 10-5. save_instagram_url()
CREATE OR REPLACE FUNCTION public.save_instagram_url(p_url text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_clean text := btrim(COALESCE(p_url, ''));
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_approved_member() OR NOT public.can_manage_admin_tasks() THEN
    RAISE EXCEPTION 'Instagramリンクの編集権限がありません';
  END IF;

  IF v_clean <> '' AND v_clean !~* '^https?://' THEN
    RAISE EXCEPTION 'invalid url';
  END IF;

  INSERT INTO public.app_meta (key, value, updated_at)
  VALUES ('instagram_url', to_jsonb(v_clean), now())
  ON CONFLICT (key) DO UPDATE
    SET value = EXCLUDED.value,
        updated_at = EXCLUDED.updated_at;

  RETURN v_clean;
END;
$function$;

REVOKE ALL ON FUNCTION public.save_instagram_url(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_instagram_url(text) TO authenticated;

-- 10-6. upsert_push_subscription()
CREATE OR REPLACE FUNCTION public.upsert_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_device_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_dev text := NULLIF(btrim(COALESCE(p_device_key, '')), '');
  v_sub_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_approved_member() THEN
    RAISE EXCEPTION 'not allowed';
  END IF;
  IF NULLIF(btrim(COALESCE(p_endpoint, '')), '') IS NULL THEN
    RAISE EXCEPTION 'invalid endpoint';
  END IF;

  IF v_dev IS NOT NULL THEN
    DELETE FROM public.push_subscriptions
    WHERE device_key = v_dev
      AND (endpoint <> p_endpoint OR user_id <> v_uid);
  END IF;

  INSERT INTO public.push_subscriptions (endpoint, user_id, p256dh, auth, device_key, updated_at)
  VALUES (p_endpoint, v_uid, p_p256dh, p_auth, v_dev, now())
  ON CONFLICT (endpoint) DO UPDATE SET
    user_id = EXCLUDED.user_id,
    p256dh = EXCLUDED.p256dh,
    auth = EXCLUDED.auth,
    device_key = COALESCE(EXCLUDED.device_key, public.push_subscriptions.device_key),
    updated_at = now()
  RETURNING id INTO v_sub_id;

  RETURN v_sub_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.upsert_push_subscription(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_push_subscription(text, text, text, text) TO authenticated;

-- 10-7. calendar_outbox_select RLS
DROP POLICY IF EXISTS calendar_outbox_select ON public.calendar_outbox;
CREATE POLICY calendar_outbox_select
  ON public.calendar_outbox
  FOR SELECT
  TO authenticated
  USING (public.is_active_approved_member());

-- 10-8. get_advisor_locked_comp_event_ids()
CREATE OR REPLACE FUNCTION public.get_advisor_locked_comp_event_ids()
RETURNS text[]
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN public.is_active_approved_member() THEN
      COALESCE(
        ARRAY(
          SELECT cr.event_id
          FROM public.competition_records cr
          WHERE cr.visibility = 'advisor_only'::text
            AND cr.event_id IS NOT NULL
        ),
        ARRAY[]::text[]
      )
    ELSE ARRAY[]::text[]
  END;
$function$;

REVOKE ALL ON FUNCTION public.get_advisor_locked_comp_event_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_advisor_locked_comp_event_ids() TO authenticated;

-- 10-9. admin_task_stakeholder_ids() (retired 除外)
CREATE OR REPLACE FUNCTION public.admin_task_stakeholder_ids(
  p_task public.admin_tasks,
  p_include_advisors boolean DEFAULT true,
  p_extra_user_id uuid DEFAULT NULL
)
RETURNS uuid[]
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_result uuid[];
BEGIN
  WITH raw_ids AS (
    SELECT p_task.created_by AS uid WHERE p_task.created_by IS NOT NULL
    UNION
    SELECT p_extra_user_id AS uid WHERE p_extra_user_id IS NOT NULL
    UNION
    SELECT btrim(elem)::uuid AS uid
    FROM jsonb_array_elements_text(
      CASE WHEN jsonb_typeof(p_task.assignee_ids) = 'array' THEN p_task.assignee_ids ELSE '[]'::jsonb END
    ) AS elem
    WHERE btrim(elem) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    UNION
    SELECT btrim(st ->> 'assignee_id')::uuid AS uid
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(p_task.subtasks) = 'array' THEN p_task.subtasks ELSE '[]'::jsonb END
    ) AS st
    WHERE btrim(COALESCE(st ->> 'assignee_id', '')) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    UNION
    SELECT btrim(elem)::uuid AS uid
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(p_task.subtasks) = 'array' THEN p_task.subtasks ELSE '[]'::jsonb END
    ) AS st,
    LATERAL jsonb_array_elements_text(
      CASE WHEN jsonb_typeof(st -> 'assignee_ids') = 'array' THEN st -> 'assignee_ids' ELSE '[]'::jsonb END
    ) AS elem
    WHERE btrim(elem) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    UNION
    SELECT p.id AS uid
    FROM public.profiles p
    WHERE p_include_advisors
      AND p.is_approved = true
      AND COALESCE(p.member_status, 'active'::text) <> 'retired'::text
      AND p.role = 'advisor'
  )
  SELECT COALESCE(array_agg(DISTINCT r.uid), ARRAY[]::uuid[])
  INTO v_result
  FROM raw_ids r
  JOIN public.profiles p
    ON p.id = r.uid
   AND p.is_approved = true
   AND COALESCE(p.member_status, 'active'::text) <> 'retired'::text
  WHERE v_actor IS NULL OR r.uid <> v_actor;

  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_task_stakeholder_ids(public.admin_tasks, boolean, uuid) FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
