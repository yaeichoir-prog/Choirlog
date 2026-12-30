-- ============================================================================
-- ChoirLog v20.117: 事務タスク（親・サブタスク両対応）「顧問のみ表示」機能
--   1. admin_tasks.advisor_only カラム追加＋インデックス
--   2. 親タスクの RLS SELECT ポリシー更新（非顧問から完全遮断）
--   3. サブタスク（subtasks[].advisor_only）保護ヘルパー＆BEFOREトリガー
--      - 非顧問による顧問専用親タスクの操作拒否
--      - 非顧問による更新時の既存顧問専用サブタスク自動温存＆不正作成防止
--   4. 安全取得 RPC: get_visible_admin_tasks（非顧問には顧問専用サブタスクを除外返却）
--   5. 顧問専用切替 RPC: set_admin_task_advisor_only（親・サブタスク両対応）
--   6. save_admin_task_atomic / update_admin_task_status_atomic 更新
--   7. notify_on_admin_tasks_change 更新（顧問専用親・サブタスクの通知遮断）
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-30（冪等・再実行可能・非破壊）
-- ============================================================================

-- 1. カラム＆インデックス追加
ALTER TABLE public.admin_tasks
  ADD COLUMN IF NOT EXISTS advisor_only boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_admin_tasks_advisor_only
  ON public.admin_tasks (advisor_only)
  WHERE advisor_only = true;

-- 2. サブタスク保護ヘルパー関数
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
        SELECT jsonb_agg(elem)
        FROM jsonb_array_elements(p_subtasks) AS elem
        WHERE NOT COALESCE((elem ->> 'advisor_only')::boolean, false)
      ),
      '[]'::jsonb
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.preserve_advisor_only_subtasks(p_old_subs jsonb, p_new_subs jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  WITH normalized_new AS (
    SELECT
      CASE
        WHEN jsonb_typeof(elem) = 'object' THEN elem || jsonb_build_object('advisor_only', false)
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
        FROM jsonb_array_elements(
          CASE WHEN p_old_subs IS NOT NULL AND jsonb_typeof(p_old_subs) = 'array' THEN p_old_subs ELSE '[]'::jsonb END
        ) AS o
        WHERE COALESCE((o ->> 'advisor_only')::boolean, false)
          AND COALESCE(o ->> 'id', '') = COALESCE(elem ->> 'id', '')
      )
    )
  ),
  preserved_old AS (
    SELECT elem, ord
    FROM jsonb_array_elements(
      CASE WHEN p_old_subs IS NOT NULL AND jsonb_typeof(p_old_subs) = 'array' THEN p_old_subs ELSE '[]'::jsonb END
    ) WITH ORDINALITY AS t(elem, ord)
    WHERE jsonb_typeof(elem) = 'object'
      AND COALESCE((elem ->> 'advisor_only')::boolean, false)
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

REVOKE ALL ON FUNCTION public.strip_advisor_only_subtasks(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.strip_advisor_only_subtasks(jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.preserve_advisor_only_subtasks(jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.preserve_advisor_only_subtasks(jsonb, jsonb) TO authenticated;

-- 3. RLS SELECT ポリシー更新（親タスクの顧問のみ保護）
DROP POLICY IF EXISTS admin_tasks_select ON public.admin_tasks;
CREATE POLICY admin_tasks_select ON public.admin_tasks
  FOR SELECT TO authenticated
  USING (
    public.is_active_approved_member()
    AND (NOT COALESCE(advisor_only, false) OR public.is_advisor())
  );

-- 4. BEFORE INSERT/UPDATE/DELETE 保護トリガー（全更新経路で顧問専用データを保護）
CREATE OR REPLACE FUNCTION public.guard_admin_tasks_advisor_only()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_is_advisor boolean := public.is_advisor();
BEGIN
  -- service_role 等（auth.uid() IS NULL）や顧問はそのまま許可
  IF v_uid IS NULL OR v_is_advisor THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF COALESCE(NEW.advisor_only, false) THEN
      RAISE EXCEPTION '顧問のみ表示の事務タスクは顧問のみ作成できます';
    END IF;
    IF NEW.subtasks IS NOT NULL AND jsonb_typeof(NEW.subtasks) = 'array' THEN
      NEW.subtasks := public.preserve_advisor_only_subtasks('[]'::jsonb, NEW.subtasks);
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF COALESCE(OLD.advisor_only, false) THEN
      RAISE EXCEPTION '顧問のみ表示の事務タスクは顧問のみ更新できます';
    END IF;
    IF COALESCE(NEW.advisor_only, false) THEN
      RAISE EXCEPTION '顧問のみ表示設定は顧問のみ変更できます';
    END IF;
    IF NEW.subtasks IS DISTINCT FROM OLD.subtasks THEN
      NEW.subtasks := public.preserve_advisor_only_subtasks(OLD.subtasks, NEW.subtasks);
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF COALESCE(OLD.advisor_only, false) THEN
      RAISE EXCEPTION '顧問のみ表示の事務タスクは顧問のみ削除できます';
    END IF;
    RETURN OLD;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_admin_tasks_advisor_only() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_admin_tasks_advisor_only ON public.admin_tasks;
CREATE TRIGGER trg_guard_admin_tasks_advisor_only
  BEFORE INSERT OR UPDATE OR DELETE ON public.admin_tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_admin_tasks_advisor_only();

-- 5. 安全取得 RPC（非顧問ユーザーには顧問専用サブタスクを除外して返却）
CREATE OR REPLACE FUNCTION public.get_visible_admin_tasks(p_limit integer DEFAULT 300)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_is_advisor boolean := public.is_advisor();
  v_lim integer := LEAST(GREATEST(COALESCE(p_limit, 300), 1), 1000);
  v_rows jsonb := '[]'::jsonb;
BEGIN
  IF NOT public.is_active_approved_member() THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      CASE
        WHEN v_is_advisor THEN to_jsonb(t)
        ELSE jsonb_set(to_jsonb(t), '{subtasks}', public.strip_advisor_only_subtasks(t.subtasks), true)
      END
      ORDER BY t.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM (
    SELECT *
    FROM public.admin_tasks
    WHERE v_is_advisor OR NOT COALESCE(advisor_only, false)
    ORDER BY created_at DESC
    LIMIT v_lim
  ) t;

  RETURN v_rows;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_visible_admin_tasks(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_visible_admin_tasks(integer) TO authenticated;

-- 6. 顧問専用 ON/OFF ワンタップ切替 RPC（親タスク・サブタスク両対応）
CREATE OR REPLACE FUNCTION public.set_admin_task_advisor_only(
  p_task_id text,
  p_subtask_id text DEFAULT NULL::text,
  p_advisor_only boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_task public.admin_tasks%ROWTYPE;
  v_subs jsonb;
  v_next_subs jsonb := '[]'::jsonb;
  v_elem jsonb;
  v_found boolean := false;
  v_saved public.admin_tasks%ROWTYPE;
  v_sub_id text := NULLIF(btrim(COALESCE(p_subtask_id, '')), '');
BEGIN
  IF v_uid IS NULL OR NOT public.is_advisor() THEN
    RETURN jsonb_build_object('ok', false, 'error', '顧問のみ表示の設定は顧問アカウントのみ変更できます');
  END IF;

  IF NULLIF(btrim(COALESCE(p_task_id, '')), '') IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'タスクIDが指定されていません');
  END IF;

  SELECT * INTO v_task
  FROM public.admin_tasks
  WHERE id = p_task_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象の事務タスクが見つかりません');
  END IF;

  IF v_sub_id IS NULL THEN
    UPDATE public.admin_tasks
    SET advisor_only = COALESCE(p_advisor_only, false),
        updated_at = now()
    WHERE id = p_task_id
    RETURNING * INTO v_saved;
    RETURN jsonb_build_object('ok', true, 'task', to_jsonb(v_saved));
  END IF;

  v_subs := CASE WHEN jsonb_typeof(v_task.subtasks) = 'array' THEN v_task.subtasks ELSE '[]'::jsonb END;
  FOR v_elem IN SELECT elem FROM jsonb_array_elements(v_subs) AS elem LOOP
    IF COALESCE(v_elem ->> 'id', '') = v_sub_id THEN
      v_found := true;
      v_next_subs := v_next_subs || jsonb_build_array(
        v_elem || jsonb_build_object('advisor_only', COALESCE(p_advisor_only, false))
      );
    ELSE
      v_next_subs := v_next_subs || jsonb_build_array(v_elem);
    END IF;
  END LOOP;

  IF NOT v_found THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象のサブタスクが見つかりません');
  END IF;

  UPDATE public.admin_tasks
  SET subtasks = v_next_subs,
      updated_at = now()
  WHERE id = p_task_id
  RETURNING * INTO v_saved;

  RETURN jsonb_build_object('ok', true, 'task', to_jsonb(v_saved));
END;
$function$;

REVOKE ALL ON FUNCTION public.set_admin_task_advisor_only(text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_admin_task_advisor_only(text, text, boolean) TO authenticated;

-- 7. save_admin_task_atomic 更新（親・サブタスクの advisor_only 対応＆非顧問時の自動温存）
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
  v_existing public.admin_tasks%ROWTYPE;
  v_old_subs jsonb := '[]'::jsonb;
  v_in_subs jsonb := '[]'::jsonb;
  v_merged_subs jsonb := '[]'::jsonb;
  v_new_sub jsonb;
  v_old_sub jsonb;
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

  v_in_subs := CASE WHEN jsonb_typeof(p_task -> 'subtasks') = 'array' THEN p_task -> 'subtasks' ELSE '[]'::jsonb END;
  IF NOT v_is_advisor THEN
    v_in_subs := public.preserve_advisor_only_subtasks('[]'::jsonb, v_in_subs);
  END IF;

  IF p_is_new THEN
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
      COALESCE((p_task ->> 'fiscal_year')::integer, EXTRACT(YEAR FROM CURRENT_DATE)::integer),
      v_due,
      v_due_offset,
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
      IF NOT v_is_advisor AND COALESCE((v_old_sub ->> 'advisor_only')::boolean, false) THEN
        CONTINUE;
      END IF;
      v_merged_subs := v_merged_subs || jsonb_build_array(
        v_new_sub || jsonb_build_object(
          'done', COALESCE((v_old_sub ->> 'done')::boolean, false),
          'done_by', COALESCE(v_old_sub ->> 'done_by', ''),
          'done_at', CASE WHEN v_old_sub -> 'done_at' IS NULL THEN 'null'::jsonb ELSE v_old_sub -> 'done_at' END,
          'submission_note', COALESCE(v_old_sub ->> 'submission_note', ''),
          'submission_url', COALESCE(v_old_sub ->> 'submission_url', ''),
          'verified_by', COALESCE(v_old_sub ->> 'verified_by', ''),
          'verified_at', CASE WHEN v_old_sub -> 'verified_at' IS NULL THEN 'null'::jsonb ELSE v_old_sub -> 'verified_at' END,
          'advisor_comment', COALESCE(v_old_sub ->> 'advisor_comment', ''),
          'advisor_only', CASE
            WHEN v_is_advisor AND (v_new_sub ? 'advisor_only') THEN COALESCE((v_new_sub ->> 'advisor_only')::boolean, false)
            ELSE COALESCE((v_old_sub ->> 'advisor_only')::boolean, false)
          END
        )
      );
    ELSE
      v_merged_subs := v_merged_subs || jsonb_build_array(
        v_new_sub || jsonb_build_object(
          'done', COALESCE((v_new_sub ->> 'done')::boolean, false),
          'verified_by', CASE WHEN v_is_staff THEN COALESCE(v_new_sub ->> 'verified_by', '') ELSE '' END,
          'verified_at', CASE WHEN v_is_staff AND v_new_sub -> 'verified_at' IS NOT NULL THEN v_new_sub -> 'verified_at' ELSE 'null'::jsonb END,
          'advisor_comment', CASE WHEN v_is_staff THEN COALESCE(v_new_sub ->> 'advisor_comment', '') ELSE '' END,
          'advisor_only', CASE WHEN v_is_advisor THEN COALESCE((v_new_sub ->> 'advisor_only')::boolean, false) ELSE false END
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
      fiscal_year = COALESCE((p_task ->> 'fiscal_year')::integer, v_existing.fiscal_year),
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

-- 8. update_admin_task_status_atomic 更新（顧問専用親の非顧問操作拒否＆非顧問返却サニタイズ）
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
  v_is_advisor boolean := public.is_advisor();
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
  v_saved_json jsonb;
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

  IF COALESCE(v_task.advisor_only, false) AND NOT v_is_advisor THEN
    RETURN jsonb_build_object('ok', false, 'error', '顧問のみ表示の事務タスクは顧問のみ操作できます');
  END IF;

  IF (p_patch ? 'advisor_only') AND NOT v_is_advisor THEN
    RETURN jsonb_build_object('ok', false, 'error', '顧問のみ表示設定は顧問のみ変更できます');
  END IF;

  IF p_expected_updated_at IS NOT NULL
     AND v_task.updated_at IS NOT NULL
     AND (p_patch ?| ARRAY['event_ids', 'shift_days'])
     AND date_trunc('milliseconds', v_task.updated_at) <> date_trunc('milliseconds', p_expected_updated_at)
  THEN
    v_saved_json := to_jsonb(v_task);
    IF NOT v_is_advisor THEN
      v_saved_json := jsonb_set(v_saved_json, '{subtasks}', public.strip_advisor_only_subtasks(v_task.subtasks), true);
    END IF;
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'CONFLICT',
      'error', '他のメンバーが直前にこの事務タスクを更新しました。最新状態を確認してから再度操作してください',
      'current', v_saved_json
    );
  END IF;

  v_is_assigned := jsonb_typeof(v_task.assignee_ids) = 'array' AND (v_task.assignee_ids ? v_uid_text);
  v_subs := CASE WHEN jsonb_typeof(v_task.subtasks) = 'array' THEN v_task.subtasks ELSE '[]'::jsonb END;

  IF (p_patch ?| ARRAY['event_ids', 'event_id', 'due_date', 'fiscal_year', 'description', 'shift_days']) AND NOT v_can_manage THEN
    RETURN jsonb_build_object('ok', false, 'error', '事務タスクの管理項目を更新する権限がありません');
  END IF;

  IF (p_patch ?| ARRAY['status', 'completed_by', 'completed_at', 'submission_note', 'submission_url'])
     AND NOT (v_can_manage OR v_is_assigned) THEN
    RETURN jsonb_build_object('ok', false, 'error', '担当外の事務タスクは完了・提出できません');
  END IF;

  v_next_status := CASE
    WHEN p_patch ? 'status' AND COALESCE(p_patch ->> 'status', '') IN ('open', 'done', 'archived')
      THEN p_patch ->> 'status'
    ELSE v_task.status
  END;

  -- 一般担当者が未完了サブタスクを残したまま親タスクを完了にすることを防止（非顧問には顧問専用サブタスクを除外して判定）
  IF v_next_status = 'done' AND v_task.status <> 'done' AND NOT v_can_manage THEN
    IF jsonb_array_length(v_subs) > 0 AND EXISTS (
      SELECT 1 FROM jsonb_array_elements(v_subs) AS s
      WHERE NOT COALESCE((s ->> 'done')::boolean, false)
        AND (v_is_advisor OR NOT COALESCE((s ->> 'advisor_only')::boolean, false))
    ) THEN
      RETURN jsonb_build_object('ok', false, 'error', '未完了のサブタスクがあるため親タスクを完了にできません');
    END IF;
  END IF;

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
      advisor_only = CASE
        WHEN v_is_advisor AND (p_patch ? 'advisor_only') THEN COALESCE((p_patch ->> 'advisor_only')::boolean, false)
        ELSE v_task.advisor_only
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

  v_saved_json := to_jsonb(v_saved);
  IF NOT v_is_advisor THEN
    v_saved_json := jsonb_set(v_saved_json, '{subtasks}', public.strip_advisor_only_subtasks(v_saved.subtasks), true);
  END IF;
  RETURN jsonb_build_object('ok', true, 'task', v_saved_json);
END;
$function$;

REVOKE ALL ON FUNCTION public.update_admin_task_status_atomic(text, jsonb, timestamp with time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_admin_task_status_atomic(text, jsonb, timestamp with time zone) TO authenticated;

-- 9. 通知トリガー更新（顧問専用親タスク・顧問専用サブタスクの通知を完全抑止）
CREATE OR REPLACE FUNCTION public.notify_on_admin_tasks_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor text := public.actor_display_name();
  v_sub jsonb;
  v_sub_id text;
  v_sub_title text;
  v_sub_note text;
  v_sub_adv_comment text;
  v_sub_done_by_text text;
  v_sub_done_by_uuid uuid;
  v_sub_req_sub boolean;
  v_was_done boolean;
  v_was_verified boolean;
  v_old_subs jsonb;
  v_body text;
  v_recipients uuid[];
  v_uid uuid;
BEGIN
  -- 親タスクが顧問のみ表示の場合は部員・部長へ一切通知しない
  IF COALESCE(NEW.advisor_only, false) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    PERFORM public.emit_activity_notification(
      'all', NULL,
      '📋 ' || v_actor || 'さんが事務タスクを追加：「' || NEW.title || '」',
      COALESCE(NULLIF(NEW.category, ''), left(COALESCE(NEW.description, ''), 60)),
      'adminTasks', '', NEW.id
    );
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.subtasks IS DISTINCT FROM OLD.subtasks
       AND jsonb_typeof(COALESCE(NEW.subtasks, '[]'::jsonb)) = 'array' THEN
      v_old_subs := CASE
        WHEN jsonb_typeof(OLD.subtasks) = 'array' THEN OLD.subtasks
        ELSE '[]'::jsonb
      END;

      FOR v_sub IN SELECT elem FROM jsonb_array_elements(NEW.subtasks) AS elem
      LOOP
        -- 顧問のみサブタスクの変更は通知対象外
        IF COALESCE((v_sub ->> 'advisor_only')::boolean, false) THEN
          CONTINUE;
        END IF;

        v_sub_id := COALESCE(NULLIF(btrim(v_sub ->> 'id'), ''), '');
        v_sub_title := COALESCE(NULLIF(btrim(v_sub ->> 'title'), ''), 'サブタスク');

        IF COALESCE((v_sub ->> 'done')::boolean, false) THEN
          SELECT EXISTS (
            SELECT 1
            FROM jsonb_array_elements(v_old_subs) AS o
            WHERE COALESCE((o ->> 'done')::boolean, false) = true
              AND (
                (v_sub_id <> '' AND COALESCE(o ->> 'id', '') = v_sub_id)
                OR (v_sub_id = '' AND COALESCE(o ->> 'title', '') = v_sub_title)
              )
          ) INTO v_was_done;

          IF NOT v_was_done THEN
            v_sub_note := btrim(COALESCE(v_sub ->> 'submission_note', ''));
            v_sub_req_sub := COALESCE((v_sub ->> 'require_submission')::boolean, false) OR COALESCE(NEW.require_submission, false);
            v_body := 'タスク：' || NEW.title
              || CASE WHEN v_sub_note <> '' THEN ' ／ 提出：' || left(v_sub_note, 60) ELSE '' END;
            v_recipients := public.admin_task_stakeholder_ids(NEW, v_sub_req_sub, NULL);
            FOREACH v_uid IN ARRAY v_recipients LOOP
              PERFORM public.emit_activity_notification(
                'user', v_uid,
                '☑️ ' || v_actor || 'さんがサブタスクを完了：「' || v_sub_title || '」',
                v_body,
                'adminTasks', '', NEW.id
              );
            END LOOP;
          END IF;
        END IF;

        IF COALESCE(NULLIF(btrim(v_sub ->> 'verified_at'), ''), '') <> '' THEN
          SELECT EXISTS (
            SELECT 1
            FROM jsonb_array_elements(v_old_subs) AS o
            WHERE COALESCE(NULLIF(btrim(o ->> 'verified_at'), ''), '') <> ''
              AND (
                (v_sub_id <> '' AND COALESCE(o ->> 'id', '') = v_sub_id)
                OR (v_sub_id = '' AND COALESCE(o ->> 'title', '') = v_sub_title)
              )
          ) INTO v_was_verified;

          IF NOT v_was_verified THEN
            v_sub_adv_comment := btrim(COALESCE(v_sub ->> 'advisor_comment', ''));
            v_sub_done_by_text := btrim(COALESCE(v_sub ->> 'done_by', ''));
            v_sub_done_by_uuid := NULL;
            IF v_sub_done_by_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
              v_sub_done_by_uuid := v_sub_done_by_text::uuid;
            END IF;
            v_body := 'タスク：' || NEW.title
              || CASE WHEN v_sub_adv_comment <> '' THEN ' ／ 💬 ' || left(v_sub_adv_comment, 60) ELSE '' END;
            v_recipients := public.admin_task_stakeholder_ids(NEW, false, v_sub_done_by_uuid);
            FOREACH v_uid IN ARRAY v_recipients LOOP
              PERFORM public.emit_activity_notification(
                'user', v_uid,
                '👀 ' || v_actor || 'さんが確認・承認：「' || v_sub_title || '」',
                v_body,
                'adminTasks', '', NEW.id
              );
            END LOOP;
          END IF;
        END IF;
      END LOOP;
    END IF;

    IF NEW.status = 'done' AND OLD.status IS DISTINCT FROM 'done' THEN
      v_body := CASE
        WHEN btrim(COALESCE(NEW.submission_note, '')) <> '' THEN '提出：' || left(btrim(NEW.submission_note), 70)
        ELSE COALESCE(NULLIF(NEW.category, ''), '')
      END;
      v_recipients := public.admin_task_stakeholder_ids(NEW, COALESCE(NEW.require_submission, false), NULL);
      FOREACH v_uid IN ARRAY v_recipients LOOP
        PERFORM public.emit_activity_notification(
          'user', v_uid,
          '✅ ' || v_actor || 'さんが事務タスクを完了：「' || NEW.title || '」',
          v_body,
          'adminTasks', '', NEW.id
        );
      END LOOP;
    END IF;

    IF NEW.verified_at IS NOT NULL AND OLD.verified_at IS NULL THEN
      v_body := CASE
        WHEN btrim(COALESCE(NEW.advisor_comment, '')) <> '' THEN '💬 ' || left(btrim(NEW.advisor_comment), 70)
        ELSE '顧問が確認・承認しました'
      END;
      v_recipients := public.admin_task_stakeholder_ids(NEW, false, NEW.completed_by);
      FOREACH v_uid IN ARRAY v_recipients LOOP
        PERFORM public.emit_activity_notification(
          'user', v_uid,
          '👀 ' || v_actor || 'さんがタスクを確認・承認：「' || NEW.title || '」',
          v_body,
          'adminTasks', '', NEW.id
        );
      END LOOP;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_on_admin_tasks_change() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
