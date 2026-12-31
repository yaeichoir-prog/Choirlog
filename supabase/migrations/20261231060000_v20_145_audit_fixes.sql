-- ============================================================================
-- ChoirLog v20.145: 新機能点検修正（顧問機密隔離・pack_typeバイパス防止・save_admin_task_atomic保護拡張）
--   1. public.guard_event_operation_packs_fields():
--        - 非顧問による pack_type 変更経由の上書きバイパスを防止（全 pack_type で顧問確定項目を常時保護）
--        - 説明会録画URL（ncon_box_recording_url）は顧問機密テーブル（event_advisor_secrets）へ隔離するため
--          公開テーブル（event_operation_packs.variable_fields）から常に除去
--   2. public.save_admin_task_atomic():
--        - UPDATE時の既存サブタスクマージで checklist / doc_status / ref_url の同時更新消失を防止
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-31（冪等・再実行可能・非破壊）
-- ============================================================================

-- ============================================================================
-- 1. public.guard_event_operation_packs_fields() 強化
-- ============================================================================

CREATE OR REPLACE FUNCTION public.guard_event_operation_packs_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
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

DROP TRIGGER IF EXISTS trg_guard_event_operation_packs_fields ON public.event_operation_packs;
CREATE TRIGGER trg_guard_event_operation_packs_fields
  BEFORE INSERT OR UPDATE ON public.event_operation_packs
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_event_operation_packs_fields();

-- ============================================================================
-- 2. public.save_admin_task_atomic() 拡張（checklist / doc_status / ref_url 消失防止）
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
      v_saved_json := jsonb_set(v_saved_json, '{subtasks}', public.strip_advisor_only_subtasks(v_saved.subtasks), true);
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
          v_saved_json := jsonb_set(v_saved_json, '{subtasks}', public.strip_advisor_only_subtasks(v_existing.subtasks), true);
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
      -- 既存サブタスクの進行チェック・提出物ステータス・参照リンクの同時更新消失を防止
      IF v_old_sub ? 'checklist' THEN
        v_preserved_fields := jsonb_set(v_preserved_fields, '{checklist}', v_old_sub -> 'checklist', true);
      END IF;
      IF v_old_sub ? 'doc_status' THEN
        v_preserved_fields := jsonb_set(v_preserved_fields, '{doc_status}', v_old_sub -> 'doc_status', true);
      END IF;
      IF v_old_sub ? 'ref_url' THEN
        v_preserved_fields := jsonb_set(v_preserved_fields, '{ref_url}', v_old_sub -> 'ref_url', true);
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
    v_saved_json := jsonb_set(v_saved_json, '{subtasks}', public.strip_advisor_only_subtasks(v_saved.subtasks), true);
  END IF;
  RETURN jsonb_build_object('ok', true, 'task', v_saved_json);
END;
$function$;

REVOKE ALL ON FUNCTION public.save_admin_task_atomic(jsonb, boolean, timestamp with time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_admin_task_atomic(jsonb, boolean, timestamp with time zone) TO authenticated;

NOTIFY pgrst, 'reload schema';
