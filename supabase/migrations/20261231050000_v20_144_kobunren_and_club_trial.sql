-- ============================================================================
-- ChoirLog v20.144: 高文連合唱（業務テンプレ＆大会記録連携）＋ 部活動体験（広報強化＆サマリー）
--   1. public.event_operation_packs: pack_type拡張（kobunren_chorus / club_trial）＋人数確定フィールド顧問保護トリガー
--   2. public.admin_tasks: fiscal_year/template_key インデックス、strip_advisor_only_subtasks 拡張
--   3. public.update_admin_subtask_atomic: checklist（進行チェックリスト配列）のアトミック更新対応
--   4. public.sync_admin_tasks_for_event_date_atomic: p_only_undone（未完了サブタスクのみ期限再計算）対応
--   5. public.competition_records / competition_judges / competition_notes の非破壊カラム拡張
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-31（冪等・再実行可能・非破壊）
-- ============================================================================

-- ============================================================================
-- 1. public.event_operation_packs 拡張・人数フィールド顧問保護トリガー
-- ============================================================================

ALTER TABLE public.event_operation_packs
  DROP CONSTRAINT IF EXISTS event_operation_packs_pack_type_check;

ALTER TABLE public.event_operation_packs
  ADD CONSTRAINT event_operation_packs_pack_type_check
  CHECK (pack_type IN ('ncon', 'coral_fest', 'kobunren_chorus', 'club_trial', 'generic'));

CREATE OR REPLACE FUNCTION public.guard_event_operation_packs_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_old_vars jsonb;
  v_new_vars jsonb;
  v_stu jsonb;
  v_par jsonb;
  v_spr jsonb;
BEGIN
  IF public.is_advisor() THEN
    RETURN NEW;
  END IF;

  IF NEW.pack_type = 'club_trial' THEN
    v_new_vars := CASE WHEN jsonb_typeof(NEW.variable_fields) = 'object' THEN NEW.variable_fields ELSE '{}'::jsonb END;
    IF TG_OP = 'UPDATE' AND OLD.variable_fields IS NOT NULL AND jsonb_typeof(OLD.variable_fields) = 'object' THEN
      v_old_vars := OLD.variable_fields;
      v_stu := CASE WHEN v_old_vars ? 'expected_students_count' THEN v_old_vars -> 'expected_students_count' ELSE to_jsonb(0) END;
      v_par := CASE WHEN v_old_vars ? 'expected_parents_count' THEN v_old_vars -> 'expected_parents_count' ELSE to_jsonb(0) END;
      v_spr := CASE WHEN v_old_vars ? 'spare_copies_count' THEN v_old_vars -> 'spare_copies_count' ELSE to_jsonb(10) END;
    ELSE
      v_stu := to_jsonb(0);
      v_par := to_jsonb(0);
      v_spr := to_jsonb(10);
    END IF;

    NEW.variable_fields := v_new_vars || jsonb_build_object(
      'expected_students_count', v_stu,
      'expected_parents_count', v_par,
      'spare_copies_count', v_spr
    );
  ELSIF NEW.pack_type = 'kobunren_chorus' THEN
    v_new_vars := CASE WHEN jsonb_typeof(NEW.variable_fields) = 'object' THEN NEW.variable_fields ELSE '{}'::jsonb END;
    IF TG_OP = 'UPDATE' AND OLD.variable_fields IS NOT NULL AND jsonb_typeof(OLD.variable_fields) = 'object' AND (OLD.variable_fields ? 'kobunren_award_qualifying') THEN
      NEW.variable_fields := jsonb_set(v_new_vars, '{kobunren_award_qualifying}', OLD.variable_fields -> 'kobunren_award_qualifying', true);
    ELSE
      NEW.variable_fields := jsonb_set(v_new_vars, '{kobunren_award_qualifying}', 'false'::jsonb, true);
    END IF;
  END IF;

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
-- 2. public.admin_tasks インデックス＆サブタスク保護ヘルパー拡張
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_admin_tasks_fy_tpl
  ON public.admin_tasks (fiscal_year, template_key);

CREATE OR REPLACE FUNCTION public.strip_advisor_only_subtasks(p_subtasks jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT CASE
    WHEN p_subtasks IS NULL OR jsonb_typeof(p_subtasks) <> 'array' THEN '[]'::jsonb
    ELSE COALESCE(
      (
        SELECT jsonb_agg(
          CASE
            WHEN jsonb_typeof(elem) = 'object' THEN elem - 'accounting_meta' - 'classroom_keywords'
            ELSE elem
          END
        )
        FROM jsonb_array_elements(p_subtasks) AS elem
        WHERE NOT COALESCE(lower(COALESCE(elem ->> 'advisor_only', '')) IN ('true', 't', '1'), false)
      ),
      '[]'::jsonb
    )
  END;
$$;

REVOKE ALL ON FUNCTION public.strip_advisor_only_subtasks(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.strip_advisor_only_subtasks(jsonb) TO authenticated;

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
          CASE
            WHEN COALESCE(elem ->> 'id', '') <> '' AND EXISTS (
              SELECT 1 FROM old_arr o
              WHERE jsonb_typeof(o.elem) = 'object'
                AND COALESCE(o.elem ->> 'id', '') = COALESCE(elem ->> 'id', '')
                AND (o.elem ? 'accounting_meta')
            ) THEN
              (elem - 'accounting_meta' - 'classroom_keywords') || jsonb_build_object(
                'advisor_only', false,
                'accounting_meta', (
                  SELECT o.elem -> 'accounting_meta'
                  FROM old_arr o
                  WHERE jsonb_typeof(o.elem) = 'object'
                    AND COALESCE(o.elem ->> 'id', '') = COALESCE(elem ->> 'id', '')
                    AND (o.elem ? 'accounting_meta')
                  LIMIT 1
                )
              )
            ELSE
              (elem - 'accounting_meta' - 'classroom_keywords') || jsonb_build_object('advisor_only', false)
          END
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
-- 3. public.update_admin_subtask_atomic 拡張（checklist 対応＋既存保護維持）
-- ============================================================================

CREATE OR REPLACE FUNCTION public.update_admin_subtask_atomic(
  p_task_id text,
  p_subtask_id text,
  p_patch jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_uid_text text;
  v_is_staff boolean := public.is_advisor_or_external_staff();
  v_is_advisor boolean := public.is_advisor();
  v_can_manage boolean := public.can_manage_admin_tasks();
  v_task public.admin_tasks%ROWTYPE;
  v_subs jsonb;
  v_next_subs jsonb := '[]'::jsonb;
  v_elem jsonb;
  v_merged jsonb;
  v_sub_asg jsonb;
  v_has_sub_asg boolean;
  v_is_my_sub boolean;
  v_found boolean := false;
  v_next_done boolean;
  v_was_verified boolean := false;
  v_touches_done_or_subm boolean;
  v_touches_verify boolean;
  v_next_doc_status text;
  v_next_submit_method text;
  v_next_due_time text;
  v_clean_checklist jsonb;
  v_saved_json jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_approved_member() THEN
    RAISE EXCEPTION 'サブタスクを更新する権限がありません';
  END IF;

  IF NULLIF(btrim(COALESCE(p_task_id, '')), '') IS NULL
     OR NULLIF(btrim(COALESCE(p_subtask_id, '')), '') IS NULL THEN
    RAISE EXCEPTION '対象タスクまたはサブタスクが指定されていません';
  END IF;

  IF p_patch IS NULL OR jsonb_typeof(p_patch) <> 'object' THEN
    RAISE EXCEPTION '更新データの形式が不正です';
  END IF;

  IF (p_patch ? 'advisor_only') AND NOT v_is_advisor THEN
    RAISE EXCEPTION '顧問のみ表示設定は顧問のみ変更できます';
  END IF;

  IF (p_patch ? 'accounting_meta') AND NOT v_is_advisor THEN
    RAISE EXCEPTION '会計連動メタデータは顧問のみ変更できます';
  END IF;

  v_uid_text := v_uid::text;

  SELECT * INTO v_task
  FROM public.admin_tasks
  WHERE id = p_task_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION '対象の事務タスクが見つかりません';
  END IF;

  IF COALESCE(v_task.advisor_only, false) AND NOT v_is_advisor THEN
    RAISE EXCEPTION '顧問のみ表示の事務タスクは顧問のみ操作できます';
  END IF;

  v_subs := CASE WHEN jsonb_typeof(v_task.subtasks) = 'array' THEN v_task.subtasks ELSE '[]'::jsonb END;

  v_touches_done_or_subm := (p_patch ?| ARRAY['done', 'done_by', 'done_at', 'submission_note', 'submission_url', 'doc_status', 'submit_method', 'ref_url', 'due_time', 'checklist']);
  v_touches_verify := (p_patch ?| ARRAY['verified_by', 'verified_at', 'advisor_comment']);

  FOR v_elem IN SELECT elem FROM jsonb_array_elements(v_subs) AS elem LOOP
    IF COALESCE(v_elem ->> 'id', '') = p_subtask_id THEN
      v_found := true;

      IF lower(COALESCE(v_elem ->> 'advisor_only', '')) IN ('true', 't', '1') AND NOT v_is_advisor THEN
        RAISE EXCEPTION '顧問のみ表示のサブタスクは顧問のみ操作できます';
      END IF;

      v_sub_asg := CASE WHEN jsonb_typeof(v_elem -> 'assignee_ids') = 'array' THEN v_elem -> 'assignee_ids' ELSE '[]'::jsonb END;
      v_has_sub_asg := (jsonb_array_length(v_sub_asg) > 0) OR (COALESCE(btrim(v_elem ->> 'assignee_id'), '') <> '');
      v_is_my_sub := (v_sub_asg ? v_uid_text)
        OR (COALESCE(v_elem ->> 'assignee_id', '') = v_uid_text)
        OR (NOT v_has_sub_asg AND jsonb_typeof(v_task.assignee_ids) = 'array' AND (v_task.assignee_ids ? v_uid_text));

      IF v_touches_done_or_subm AND NOT (v_can_manage OR v_is_my_sub) THEN
        RAISE EXCEPTION '担当外のサブタスクは更新できません';
      END IF;

      v_next_done := CASE
        WHEN p_patch ? 'done' THEN COALESCE((p_patch ->> 'done')::boolean, false)
        ELSE COALESCE((v_elem ->> 'done')::boolean, false)
      END;

      v_was_verified := COALESCE(NULLIF(btrim(v_elem ->> 'verified_at'), ''), '') <> '';
      IF NOT v_next_done AND v_was_verified AND NOT v_is_staff THEN
        RAISE EXCEPTION '顧問確認済みのサブタスクを未完了へ戻せるのは顧問・指導スタッフのみです';
      END IF;

      IF v_touches_verify AND v_next_done AND NOT v_is_staff THEN
        RAISE EXCEPTION '顧問確認の更新権限がありません';
      END IF;

      v_merged := v_elem;

      IF p_patch ? 'done' THEN
        v_merged := jsonb_set(v_merged, '{done}', to_jsonb(v_next_done), true);
      END IF;

      IF NOT v_can_manage THEN
        IF p_patch ?| ARRAY['done', 'done_by', 'done_at'] THEN
          v_merged := jsonb_set(v_merged, '{done_by}', to_jsonb(CASE WHEN v_next_done THEN v_uid_text ELSE '' END), true);
          v_merged := jsonb_set(
            v_merged,
            '{done_at}',
            CASE WHEN v_next_done THEN to_jsonb(to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')) ELSE 'null'::jsonb END,
            true
          );
        END IF;
      ELSE
        IF p_patch ? 'done_by' THEN
          v_merged := jsonb_set(v_merged, '{done_by}', to_jsonb(COALESCE(p_patch ->> 'done_by', '')), true);
        END IF;
        IF p_patch ? 'done_at' THEN
          v_merged := jsonb_set(
            v_merged,
            '{done_at}',
            CASE WHEN p_patch -> 'done_at' IS NULL OR jsonb_typeof(p_patch -> 'done_at') = 'null'
                 THEN 'null'::jsonb
                 ELSE to_jsonb(p_patch ->> 'done_at')
            END,
            true
          );
        END IF;
      END IF;

      IF p_patch ? 'submission_note' THEN
        v_merged := jsonb_set(v_merged, '{submission_note}', to_jsonb(COALESCE(p_patch ->> 'submission_note', '')), true);
      END IF;
      IF p_patch ? 'submission_url' THEN
        v_merged := jsonb_set(v_merged, '{submission_url}', to_jsonb(COALESCE(p_patch ->> 'submission_url', '')), true);
      END IF;

      IF p_patch ? 'doc_status' THEN
        v_next_doc_status := btrim(COALESCE(p_patch ->> 'doc_status', ''));
        IF v_next_doc_status IN ('', 'not_started', 'in_progress', 'reviewed', 'submitted') THEN
          v_merged := jsonb_set(v_merged, '{doc_status}', to_jsonb(v_next_doc_status), true);
        END IF;
      END IF;

      IF p_patch ? 'submit_method' THEN
        v_next_submit_method := btrim(COALESCE(p_patch ->> 'submit_method', ''));
        IF v_next_submit_method IN ('', 'email', 'mail', 'in_person', 'form') THEN
          v_merged := jsonb_set(v_merged, '{submit_method}', to_jsonb(v_next_submit_method), true);
        END IF;
      END IF;

      IF p_patch ? 'ref_url' THEN
        v_merged := jsonb_set(v_merged, '{ref_url}', to_jsonb(left(btrim(COALESCE(p_patch ->> 'ref_url', '')), 1000)), true);
      END IF;

      IF p_patch ? 'due_time' THEN
        v_next_due_time := btrim(COALESCE(p_patch ->> 'due_time', ''));
        IF v_next_due_time = '' OR v_next_due_time ~ '^\d{2}:\d{2}$' THEN
          v_merged := jsonb_set(v_merged, '{due_time}', to_jsonb(v_next_due_time), true);
        END IF;
      END IF;

      IF p_patch ? 'checklist' AND jsonb_typeof(p_patch -> 'checklist') = 'array' THEN
        SELECT COALESCE(
          jsonb_agg(
            jsonb_build_object(
              'id', COALESCE(NULLIF(btrim(c.elem ->> 'id'), ''), 'chk_' || c.ord::text),
              'label', left(btrim(COALESCE(c.elem ->> 'label', '')), 300),
              'done', COALESCE((c.elem ->> 'done')::boolean, false)
            )
            ORDER BY c.ord
          ),
          '[]'::jsonb
        )
        INTO v_clean_checklist
        FROM (
          SELECT elem, ord
          FROM jsonb_array_elements(p_patch -> 'checklist') WITH ORDINALITY AS t(elem, ord)
          WHERE jsonb_typeof(elem) = 'object'
            AND btrim(COALESCE(elem ->> 'label', '')) <> ''
          ORDER BY ord
          LIMIT 30
        ) AS c;
        v_merged := jsonb_set(v_merged, '{checklist}', v_clean_checklist, true);
      END IF;

      IF v_is_advisor AND (p_patch ? 'advisor_only') THEN
        v_merged := jsonb_set(v_merged, '{advisor_only}', to_jsonb(COALESCE((p_patch ->> 'advisor_only')::boolean, false)), true);
      END IF;

      IF v_is_advisor AND (p_patch ? 'accounting_meta') THEN
        IF p_patch -> 'accounting_meta' IS NULL OR jsonb_typeof(p_patch -> 'accounting_meta') = 'null' THEN
          v_merged := v_merged - 'accounting_meta';
        ELSIF jsonb_typeof(p_patch -> 'accounting_meta') = 'object' THEN
          v_merged := jsonb_set(v_merged, '{accounting_meta}', p_patch -> 'accounting_meta', true);
        END IF;
      END IF;

      IF NOT v_next_done THEN
        v_merged := v_merged || jsonb_build_object(
          'verified_by', '',
          'verified_at', NULL,
          'advisor_comment', ''
        );
      ELSIF v_is_staff THEN
        IF p_patch ? 'verified_by' THEN
          v_merged := jsonb_set(v_merged, '{verified_by}', to_jsonb(COALESCE(p_patch ->> 'verified_by', '')), true);
        END IF;
        IF p_patch ? 'verified_at' THEN
          v_merged := jsonb_set(
            v_merged,
            '{verified_at}',
            CASE WHEN p_patch -> 'verified_at' IS NULL OR jsonb_typeof(p_patch -> 'verified_at') = 'null'
                 THEN 'null'::jsonb
                 ELSE to_jsonb(p_patch ->> 'verified_at')
            END,
            true
          );
        END IF;
        IF p_patch ? 'advisor_comment' THEN
          v_merged := jsonb_set(v_merged, '{advisor_comment}', to_jsonb(COALESCE(p_patch ->> 'advisor_comment', '')), true);
        END IF;
      END IF;

      v_next_subs := v_next_subs || jsonb_build_array(v_merged);
    ELSE
      v_next_subs := v_next_subs || jsonb_build_array(v_elem);
    END IF;
  END LOOP;

  IF NOT v_found THEN
    RAISE EXCEPTION '対象のサブタスクが見つかりません';
  END IF;

  UPDATE public.admin_tasks
  SET subtasks = v_next_subs,
      updated_at = now()
  WHERE id = p_task_id
  RETURNING * INTO v_task;

  v_saved_json := to_jsonb(v_task);
  IF NOT v_is_advisor THEN
    v_saved_json := jsonb_set(v_saved_json, '{subtasks}', public.strip_advisor_only_subtasks(v_task.subtasks), true);
  END IF;
  RETURN v_saved_json;
END;
$function$;

REVOKE ALL ON FUNCTION public.update_admin_subtask_atomic(text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_admin_subtask_atomic(text, text, jsonb) TO authenticated;

-- ============================================================================
-- 4. public.sync_admin_tasks_for_event_date_atomic 更新（オーバーロード防止 + p_only_undone）
-- ============================================================================

DROP FUNCTION IF EXISTS public.sync_admin_tasks_for_event_date_atomic(text, date, date, text);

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
      -- 完了済みサブタスクは p_only_undone=true 時に期限・ターゲット日付を変更せず温存する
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

REVOKE ALL ON FUNCTION public.sync_admin_tasks_for_event_date_atomic(text, date, date, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_admin_tasks_for_event_date_atomic(text, date, date, text, boolean) TO authenticated;

-- ============================================================================
-- 5. 大会記録テーブル群の非破壊拡張（高文連スコア・講評PDF・曲別振り返り）
-- ============================================================================

ALTER TABLE public.competition_records
  ADD COLUMN IF NOT EXISTS rank_points numeric(6,2);

ALTER TABLE public.competition_judges
  ADD COLUMN IF NOT EXISTS tech_score numeric(6,2),
  ADD COLUMN IF NOT EXISTS expr_score numeric(6,2),
  ADD COLUMN IF NOT EXISTS judge_rank integer;

ALTER TABLE public.competition_notes
  ADD COLUMN IF NOT EXISTS note_type text NOT NULL DEFAULT 'general'::text,
  ADD COLUMN IF NOT EXISTS song_id text REFERENCES public.songs(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS song_title text NOT NULL DEFAULT ''::text,
  ADD COLUMN IF NOT EXISTS structured_data jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.competition_notes
  DROP CONSTRAINT IF EXISTS competition_notes_note_type_check;

ALTER TABLE public.competition_notes
  ADD CONSTRAINT competition_notes_note_type_check
  CHECK (note_type IN ('general', 'critique_pdf', 'message_card_pdf', 'song_reflection'));

CREATE INDEX IF NOT EXISTS idx_competition_notes_event_type
  ON public.competition_notes (event_id, note_type, created_at DESC);

NOTIFY pgrst, 'reload schema';
