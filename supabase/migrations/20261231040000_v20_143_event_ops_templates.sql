-- ============================================================================
-- ChoirLog v20.143: 大会・行事テンプレート＆年度変数管理＆顧問機密分離
--   1. public.event_operation_packs テーブル新設（年度変数・要項ウォッチ・コンプライアンス・別紙2・聴講券カウンター）
--   2. public.event_advisor_secrets テーブル新設（顧問専用機密：別紙1連絡先・Teams URL/ID・口座/返金メモ）
--   3. admin_tasks サブタスク保護ヘルパー更新（非顧問からの accounting_meta 除去＆温存）
--   4. update_admin_subtask_atomic 更新（doc_status / submit_method / ref_url / due_time / 顧問限定 accounting_meta）
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-31（冪等・再実行可能・非破壊）
-- ============================================================================

-- ============================================================================
-- 1. public.event_operation_packs（全承認メンバー閲覧可／管理権限者のみ編集可）
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.event_operation_packs (
  event_id text PRIMARY KEY REFERENCES public.choir_events(id) ON DELETE CASCADE,
  fiscal_year integer NOT NULL DEFAULT EXTRACT(YEAR FROM (timezone('Asia/Tokyo', now())))::integer,
  pack_type text NOT NULL DEFAULT 'generic'
    CONSTRAINT event_operation_packs_pack_type_check CHECK (pack_type IN ('ncon', 'coral_fest', 'generic')),
  unlocked_stages jsonb NOT NULL DEFAULT '["prelim"]'::jsonb,
  variable_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  compliance_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  stage_roster_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  ticket_counter_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_event_operation_packs_fy_type
  ON public.event_operation_packs (fiscal_year, pack_type);

DROP TRIGGER IF EXISTS trg_event_operation_packs_updated_at ON public.event_operation_packs;
CREATE TRIGGER trg_event_operation_packs_updated_at
  BEFORE UPDATE ON public.event_operation_packs
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_accounting_updated_at();

REVOKE ALL ON TABLE public.event_operation_packs FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.event_operation_packs TO authenticated;

ALTER TABLE public.event_operation_packs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS event_operation_packs_select ON public.event_operation_packs;
CREATE POLICY event_operation_packs_select ON public.event_operation_packs
  FOR SELECT TO authenticated
  USING (public.is_active_approved_member());

DROP POLICY IF EXISTS event_operation_packs_insert ON public.event_operation_packs;
CREATE POLICY event_operation_packs_insert ON public.event_operation_packs
  FOR INSERT TO authenticated
  WITH CHECK (public.can_manage_admin_tasks());

DROP POLICY IF EXISTS event_operation_packs_update ON public.event_operation_packs;
CREATE POLICY event_operation_packs_update ON public.event_operation_packs
  FOR UPDATE TO authenticated
  USING (public.can_manage_admin_tasks())
  WITH CHECK (public.can_manage_admin_tasks());

DROP POLICY IF EXISTS event_operation_packs_delete ON public.event_operation_packs;
CREATE POLICY event_operation_packs_delete ON public.event_operation_packs
  FOR DELETE TO authenticated
  USING (public.can_manage_admin_tasks());

-- ============================================================================
-- 2. public.event_advisor_secrets（顧問専用：SELECT 含む全操作を public.is_advisor() に限定）
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.event_advisor_secrets (
  event_id text PRIMARY KEY REFERENCES public.choir_events(id) ON DELETE CASCADE,
  fiscal_year integer NOT NULL DEFAULT EXTRACT(YEAR FROM (timezone('Asia/Tokyo', now())))::integer,
  secret_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_event_advisor_secrets_fy
  ON public.event_advisor_secrets (fiscal_year);

DROP TRIGGER IF EXISTS trg_event_advisor_secrets_updated_at ON public.event_advisor_secrets;
CREATE TRIGGER trg_event_advisor_secrets_updated_at
  BEFORE UPDATE ON public.event_advisor_secrets
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_accounting_updated_at();

REVOKE ALL ON TABLE public.event_advisor_secrets FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.event_advisor_secrets TO authenticated;

ALTER TABLE public.event_advisor_secrets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS event_advisor_secrets_select_advisor ON public.event_advisor_secrets;
CREATE POLICY event_advisor_secrets_select_advisor ON public.event_advisor_secrets
  FOR SELECT TO authenticated
  USING (public.is_advisor());

DROP POLICY IF EXISTS event_advisor_secrets_insert_advisor ON public.event_advisor_secrets;
CREATE POLICY event_advisor_secrets_insert_advisor ON public.event_advisor_secrets
  FOR INSERT TO authenticated
  WITH CHECK (public.is_advisor());

DROP POLICY IF EXISTS event_advisor_secrets_update_advisor ON public.event_advisor_secrets;
CREATE POLICY event_advisor_secrets_update_advisor ON public.event_advisor_secrets
  FOR UPDATE TO authenticated
  USING (public.is_advisor())
  WITH CHECK (public.is_advisor());

DROP POLICY IF EXISTS event_advisor_secrets_delete_advisor ON public.event_advisor_secrets;
CREATE POLICY event_advisor_secrets_delete_advisor ON public.event_advisor_secrets
  FOR DELETE TO authenticated
  USING (public.is_advisor());

-- ============================================================================
-- 3. admin_tasks サブタスク保護ヘルパー拡張（accounting_meta 非顧問遮断＆温存）
-- ============================================================================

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
            WHEN jsonb_typeof(elem) = 'object' THEN elem - 'accounting_meta'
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
              (elem - 'accounting_meta') || jsonb_build_object(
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
              (elem - 'accounting_meta') || jsonb_build_object('advisor_only', false)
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

REVOKE ALL ON FUNCTION public.strip_advisor_only_subtasks(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.strip_advisor_only_subtasks(jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.preserve_advisor_only_subtasks(jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.preserve_advisor_only_subtasks(jsonb, jsonb) TO authenticated;

-- ============================================================================
-- 4. update_admin_subtask_atomic 更新（v20.134 #032保護維持 + 提出物ステータス/会計メタ対応）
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

  v_touches_done_or_subm := (p_patch ?| ARRAY['done', 'done_by', 'done_at', 'submission_note', 'submission_url', 'doc_status', 'submit_method', 'ref_url', 'due_time']);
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

NOTIFY pgrst, 'reload schema';
