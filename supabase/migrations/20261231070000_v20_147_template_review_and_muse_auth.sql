-- ============================================================================
-- ChoirLog v20.147: テンプレ見直し機能修正・二重承認防止・提案到着通知・混在親タスク保護
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-31（冪等・再実行可能・非破壊）
-- ============================================================================

-- 1. public.strip_advisor_only_from_public_admin_templates()
--    公開キー 'admin_task_templates' への保存時に、テンプレ単位および
--    common_items / 各テンプレ items 内の advisor_only・機密メタをDB層で完全除去
CREATE OR REPLACE FUNCTION public.strip_advisor_only_from_public_admin_templates()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_clean_common jsonb;
  v_clean_templates jsonb;
  v_tpl jsonb;
  v_clean_items jsonb;
BEGIN
  IF NEW.key = 'admin_task_templates'
     AND NEW.value IS NOT NULL
     AND jsonb_typeof(NEW.value) = 'object' THEN
    IF jsonb_typeof(NEW.value -> 'common_items') = 'array' THEN
      SELECT COALESCE(jsonb_agg((elem - 'accounting_meta') - 'classroom_keywords'), '[]'::jsonb)
      INTO v_clean_common
      FROM jsonb_array_elements(NEW.value -> 'common_items') AS elem
      WHERE NOT (
        lower(COALESCE(elem ->> 'advisor_only', '')) IN ('true', 't', '1')
        OR COALESCE(elem ->> 'visibility', '') = 'advisor_only'
      );
      NEW.value := jsonb_set(NEW.value, '{common_items}', v_clean_common, true);
    END IF;

    IF jsonb_typeof(NEW.value -> 'templates') = 'array' THEN
      v_clean_templates := '[]'::jsonb;
      FOR v_tpl IN SELECT elem FROM jsonb_array_elements(NEW.value -> 'templates') AS elem LOOP
        CONTINUE WHEN (
          lower(COALESCE(v_tpl ->> 'advisor_only', '')) IN ('true', 't', '1')
          OR COALESCE(v_tpl ->> 'group', '') = 'advisor'
          OR COALESCE(v_tpl ->> 'key', '') IN ('advisor_year_end_accounting', 'advisor_parent_meeting')
        );
        IF jsonb_typeof(v_tpl -> 'items') = 'array' THEN
          SELECT COALESCE(jsonb_agg((it - 'accounting_meta') - 'classroom_keywords'), '[]'::jsonb)
          INTO v_clean_items
          FROM jsonb_array_elements(v_tpl -> 'items') AS it
          WHERE NOT (
            lower(COALESCE(it ->> 'advisor_only', '')) IN ('true', 't', '1')
            OR COALESCE(it ->> 'visibility', '') = 'advisor_only'
          );
          v_tpl := jsonb_set(v_tpl, '{items}', v_clean_items, true);
        END IF;
        v_clean_templates := v_clean_templates || jsonb_build_array(v_tpl);
      END LOOP;
      NEW.value := jsonb_set(NEW.value, '{templates}', v_clean_templates, true);
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.strip_advisor_only_from_public_admin_templates() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_strip_advisor_only_from_public_admin_templates ON public.app_meta;
CREATE TRIGGER trg_strip_advisor_only_from_public_admin_templates
  BEFORE INSERT OR UPDATE ON public.app_meta
  FOR EACH ROW
  EXECUTE FUNCTION public.strip_advisor_only_from_public_admin_templates();

-- 2. public.request_muse_template_update()
--    公開サブタスク実績に done_at(日付)・actual_offset_days・item_key・phase_label・
--    doc_status・submit_method・checklist消化数を追加し、current_template 内の
--    template.items / common_items からも advisor_only 項目・機密メタを除去
CREATE OR REPLACE FUNCTION public.request_muse_template_update(
  p_task_id text,
  p_template_key text DEFAULT NULL,
  p_current_template jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_uid_text text;
  v_is_active boolean;
  v_task record;
  v_task_json jsonb;
  v_is_advisor_only_req boolean := false;
  v_can_request boolean := false;
  v_existing_id uuid;
  v_existing_status text;
  v_event_ids text[] := ARRAY[]::text[];
  v_events_json jsonb := '[]'::jsonb;
  v_base_date date;
  v_subs_clean jsonb := '[]'::jsonb;
  v_cmts_clean jsonb := '[]'::jsonb;
  v_elem jsonb;
  v_sub_due date;
  v_offset int;
  v_done_date date;
  v_actual_offset int;
  v_chk_total int;
  v_chk_done int;
  v_tpl_key text;
  v_candidate_keys text[] := ARRAY[]::text[];
  v_tpl_snapshot jsonb;
  v_clean_tpl_arr jsonb;
  v_clean_items jsonb;
  v_clean_common jsonb;
  v_payload jsonb;
  v_idem_key text;
  v_new_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'ログインが必要です' USING ERRCODE = '42501';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = v_uid
      AND p.is_approved = TRUE
      AND COALESCE(p.member_status, 'active') <> 'retired'
  ) INTO v_is_active;

  IF NOT COALESCE(v_is_active, false) THEN
    RAISE EXCEPTION '承認済みの現役メンバーのみ実行できます' USING ERRCODE = '42501';
  END IF;

  IF to_regclass('public.muse_requests') IS NULL THEN
    RETURN jsonb_build_object('skipped', true, 'reason', 'muse_not_initialized');
  END IF;

  IF NULLIF(btrim(COALESCE(p_task_id, '')), '') IS NULL THEN
    RAISE EXCEPTION '対象タスクIDが指定されていません';
  END IF;

  SELECT * INTO v_task
  FROM public.admin_tasks
  WHERE id = p_task_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION '対象の事務タスクが見つかりません';
  END IF;

  v_task_json := to_jsonb(v_task);
  v_uid_text := v_uid::text;

  v_tpl_key := COALESCE(
    NULLIF(btrim(COALESCE(p_template_key, '')), ''),
    NULLIF(btrim(COALESCE(v_task_json ->> 'template_key', '')), '')
  );

  SELECT COALESCE(array_agg(DISTINCT k), ARRAY[]::text[])
  INTO v_candidate_keys
  FROM unnest(ARRAY[
    NULLIF(btrim(COALESCE(p_template_key, '')), ''),
    NULLIF(btrim(COALESCE(v_task_json ->> 'template_key', '')), ''),
    NULLIF(btrim(COALESCE(p_current_template ->> 'template_key', '')), ''),
    NULLIF(btrim(COALESCE(p_current_template -> 'template' ->> 'key', '')), '')
  ]) AS k
  WHERE k IS NOT NULL;

  v_is_advisor_only_req := lower(COALESCE(v_task_json ->> 'advisor_only', '')) IN ('true', 't', '1')
    OR lower(COALESCE(p_current_template -> 'template' ->> 'advisor_only', '')) IN ('true', 't', '1')
    OR COALESCE(p_current_template -> 'template' ->> 'group', '') = 'advisor'
    OR (v_candidate_keys && ARRAY['advisor_year_end_accounting', 'advisor_parent_meeting']::text[])
    OR (
      COALESCE(array_length(v_candidate_keys, 1), 0) > 0
      AND EXISTS (
        SELECT 1
        FROM public.app_meta m,
             jsonb_array_elements(
               CASE
                 WHEN jsonb_typeof(m.value -> 'templates') = 'array' THEN m.value -> 'templates'
                 ELSE '[]'::jsonb
               END
             ) AS tpl_elem
        WHERE m.key IN ('admin_task_templates', 'admin_task_templates_advisor')
          AND (tpl_elem ->> 'key') = ANY(v_candidate_keys)
          AND (
            lower(COALESCE(tpl_elem ->> 'advisor_only', '')) IN ('true', 't', '1')
            OR COALESCE(tpl_elem ->> 'group', '') = 'advisor'
            OR COALESCE(tpl_elem ->> 'key', '') IN ('advisor_year_end_accounting', 'advisor_parent_meeting')
          )
      )
    );

  IF v_is_advisor_only_req THEN
    IF NOT public.is_advisor() THEN
      RAISE EXCEPTION 'この事務タスクからMuse依頼を送信する権限がありません' USING ERRCODE = '42501';
    END IF;
    RETURN jsonb_build_object('skipped', true, 'reason', 'advisor_only');
  END IF;

  v_can_request := public.can_manage_admin_tasks()
    OR (v_task.completed_by = v_uid)
    OR (
      jsonb_typeof(v_task.assignee_ids) = 'array'
      AND (v_task.assignee_ids ? v_uid_text)
    );

  IF NOT v_can_request THEN
    RAISE EXCEPTION 'この事務タスクからMuse依頼を送信する権限がありません' USING ERRCODE = '42501';
  END IF;

  IF jsonb_typeof(v_task_json -> 'event_ids') = 'array' THEN
    SELECT COALESCE(array_agg(DISTINCT x), ARRAY[]::text[])
    INTO v_event_ids
    FROM jsonb_array_elements_text(v_task_json -> 'event_ids') AS x
    WHERE btrim(x) <> '';
  END IF;

  IF v_task.event_id IS NOT NULL AND btrim(v_task.event_id) <> '' AND NOT (v_task.event_id = ANY(v_event_ids)) THEN
    v_event_ids := array_append(v_event_ids, btrim(v_task.event_id));
  END IF;

  IF COALESCE(array_length(v_event_ids, 1), 0) > 0 AND to_regclass('public.choir_events') IS NOT NULL THEN
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', e.id,
          'name', e.name,
          'date', e.date,
          'event_type', COALESCE(to_jsonb(e) ->> 'event_type', '')
        )
        ORDER BY e.date ASC
      ),
      '[]'::jsonb
    )
    INTO v_events_json
    FROM public.choir_events e
    WHERE e.id = ANY(v_event_ids);
  END IF;

  v_base_date := v_task.due_date;
  IF v_base_date IS NULL AND jsonb_array_length(v_events_json) > 0 THEN
    BEGIN
      v_base_date := NULLIF(btrim(COALESCE(v_events_json -> 0 ->> 'date', '')), '')::date;
    EXCEPTION WHEN OTHERS THEN
      v_base_date := NULL;
    END;
  END IF;

  IF jsonb_typeof(v_task.subtasks) = 'array' THEN
    FOR v_elem IN SELECT elem FROM jsonb_array_elements(v_task.subtasks) AS elem LOOP
      CONTINUE WHEN lower(COALESCE(v_elem ->> 'advisor_only', '')) IN ('true', 't', '1');
      CONTINUE WHEN COALESCE(v_elem ->> 'visibility', '') = 'advisor_only';
      v_sub_due := NULL;
      v_offset := NULL;
      v_done_date := NULL;
      v_actual_offset := NULL;
      v_chk_total := 0;
      v_chk_done := 0;

      BEGIN
        IF NULLIF(btrim(COALESCE(v_elem ->> 'due_date', '')), '') IS NOT NULL THEN
          v_sub_due := left(btrim(v_elem ->> 'due_date'), 10)::date;
        END IF;
      EXCEPTION WHEN OTHERS THEN
        v_sub_due := NULL;
      END;

      IF v_base_date IS NOT NULL AND v_sub_due IS NOT NULL THEN
        v_offset := (v_sub_due - v_base_date);
      END IF;

      BEGIN
        IF NULLIF(btrim(COALESCE(v_elem ->> 'done_at', '')), '') IS NOT NULL THEN
          v_done_date := left(btrim(v_elem ->> 'done_at'), 10)::date;
        END IF;
      EXCEPTION WHEN OTHERS THEN
        v_done_date := NULL;
      END;

      IF v_base_date IS NOT NULL AND v_done_date IS NOT NULL THEN
        v_actual_offset := (v_done_date - v_base_date);
      END IF;

      IF jsonb_typeof(v_elem -> 'checklist') = 'array' THEN
        SELECT count(*)::int,
               count(*) FILTER (WHERE lower(COALESCE(c ->> 'done', '')) IN ('true', 't', '1'))::int
        INTO v_chk_total, v_chk_done
        FROM jsonb_array_elements(v_elem -> 'checklist') AS c;
      END IF;

      v_subs_clean := v_subs_clean || jsonb_build_array(
        jsonb_build_object(
          'item_key', COALESCE(v_elem ->> 'item_key', ''),
          'phase_label', COALESCE(v_elem ->> 'phase_label', ''),
          'title', COALESCE(v_elem ->> 'title', ''),
          'description', COALESCE(v_elem ->> 'description', ''),
          'due_date', COALESCE(v_elem ->> 'due_date', ''),
          'offset_days', v_offset,
          'done_at', CASE WHEN v_done_date IS NOT NULL THEN to_jsonb(v_done_date::text) ELSE 'null'::jsonb END,
          'actual_offset_days', v_actual_offset,
          'done', lower(COALESCE(v_elem ->> 'done', '')) IN ('true', 't', '1'),
          'doc_status', COALESCE(v_elem ->> 'doc_status', ''),
          'submit_method', COALESCE(v_elem ->> 'submit_method', ''),
          'checklist_total', v_chk_total,
          'checklist_done', v_chk_done,
          'require_submission', lower(COALESCE(v_elem ->> 'require_submission', '')) IN ('true', 't', '1'),
          'submission_prompt', COALESCE(v_elem ->> 'submission_prompt', ''),
          'submission_note', left(COALESCE(v_elem ->> 'submission_note', ''), 500),
          'advisor_comment', left(COALESCE(v_elem ->> 'advisor_comment', ''), 500)
        )
      );
    END LOOP;
  END IF;

  IF jsonb_typeof(v_task_json -> 'comments') = 'array' THEN
    FOR v_elem IN SELECT elem FROM jsonb_array_elements(v_task_json -> 'comments') AS elem LOOP
      IF NULLIF(btrim(COALESCE(v_elem ->> 'body', v_elem ->> 'text', '')), '') IS NOT NULL THEN
        v_cmts_clean := v_cmts_clean || jsonb_build_array(
          jsonb_build_object(
            'body', left(COALESCE(v_elem ->> 'body', v_elem ->> 'text', ''), 500),
            'created_at', COALESCE(v_elem ->> 'created_at', '')
          )
        );
      END IF;
    END LOOP;
  END IF;

  v_tpl_snapshot := p_current_template;
  IF v_tpl_snapshot IS NULL THEN
    SELECT m.value INTO v_tpl_snapshot
    FROM public.app_meta m
    WHERE m.key = 'admin_task_templates';
  END IF;

  IF v_tpl_snapshot IS NOT NULL AND jsonb_typeof(v_tpl_snapshot) = 'object' THEN
    IF jsonb_typeof(v_tpl_snapshot -> 'common_items') = 'array' THEN
      SELECT COALESCE(jsonb_agg((it - 'accounting_meta') - 'classroom_keywords'), '[]'::jsonb)
      INTO v_clean_common
      FROM jsonb_array_elements(v_tpl_snapshot -> 'common_items') AS it
      WHERE NOT (
        lower(COALESCE(it ->> 'advisor_only', '')) IN ('true', 't', '1')
        OR COALESCE(it ->> 'visibility', '') = 'advisor_only'
      );
      v_tpl_snapshot := jsonb_set(v_tpl_snapshot, '{common_items}', v_clean_common, true);
    END IF;

    IF jsonb_typeof(v_tpl_snapshot -> 'template') = 'object'
       AND jsonb_typeof(v_tpl_snapshot -> 'template' -> 'items') = 'array' THEN
      SELECT COALESCE(jsonb_agg((it - 'accounting_meta') - 'classroom_keywords'), '[]'::jsonb)
      INTO v_clean_items
      FROM jsonb_array_elements(v_tpl_snapshot -> 'template' -> 'items') AS it
      WHERE NOT (
        lower(COALESCE(it ->> 'advisor_only', '')) IN ('true', 't', '1')
        OR COALESCE(it ->> 'visibility', '') = 'advisor_only'
      );
      v_tpl_snapshot := jsonb_set(v_tpl_snapshot, '{template,items}', v_clean_items, true);
    END IF;

    IF jsonb_typeof(v_tpl_snapshot -> 'templates') = 'array' THEN
      SELECT COALESCE(jsonb_agg(elem), '[]'::jsonb)
      INTO v_clean_tpl_arr
      FROM jsonb_array_elements(v_tpl_snapshot -> 'templates') AS elem
      WHERE NOT (
        lower(COALESCE(elem ->> 'advisor_only', '')) IN ('true', 't', '1')
        OR COALESCE(elem ->> 'group', '') = 'advisor'
        OR COALESCE(elem ->> 'key', '') IN ('advisor_year_end_accounting', 'advisor_parent_meeting')
      );
      v_tpl_snapshot := jsonb_set(v_tpl_snapshot, '{templates}', v_clean_tpl_arr, true);
    END IF;
  END IF;

  v_payload := jsonb_build_object(
    'task_id', v_task.id,
    'template_key', v_tpl_key,
    'task', jsonb_build_object(
      'id', v_task.id,
      'title', v_task.title,
      'description', COALESCE(v_task.description, ''),
      'category', COALESCE(v_task.category, ''),
      'fiscal_year', v_task.fiscal_year,
      'due_date', v_task.due_date,
      'base_date', v_base_date,
      'event_ids', to_jsonb(v_event_ids),
      'events', v_events_json,
      'require_submission', lower(COALESCE(v_task_json ->> 'require_submission', '')) IN ('true', 't', '1'),
      'submission_prompt', COALESCE(v_task_json ->> 'submission_prompt', ''),
      'submission_note', left(COALESCE(v_task_json ->> 'submission_note', ''), 500),
      'advisor_comment', left(COALESCE(v_task_json ->> 'advisor_comment', ''), 500),
      'subtasks', v_subs_clean,
      'comments', v_cmts_clean,
      'completed_at', COALESCE(v_task.completed_at, now())
    ),
    'current_template', v_tpl_snapshot
  );

  SELECT r.id, r.status
  INTO v_existing_id, v_existing_status
  FROM public.muse_requests r
  WHERE r.type = 'update_admin_task_template'
    AND r.status IN ('pending', 'processing')
    AND r.payload ->> 'task_id' = v_task.id
  ORDER BY r.created_at DESC
  LIMIT 1;

  IF v_existing_id IS NOT NULL THEN
    IF v_existing_status = 'pending' THEN
      UPDATE public.muse_requests
      SET payload = v_payload,
          updated_at = now()
      WHERE id = v_existing_id;
    END IF;
    RETURN jsonb_build_object(
      'request_id', v_existing_id,
      'status', v_existing_status,
      'reused', true
    );
  END IF;

  v_idem_key := 'update_admin_task_template:' || v_task.id || ':' || (extract(epoch FROM clock_timestamp()) * 1000)::bigint::text;

  INSERT INTO public.muse_requests (
    type,
    status,
    payload,
    requested_by,
    idempotency_key
  )
  VALUES (
    'update_admin_task_template',
    'pending',
    v_payload,
    v_uid,
    v_idem_key
  )
  RETURNING id INTO v_new_id;

  RETURN jsonb_build_object(
    'request_id', v_new_id,
    'status', 'pending',
    'reused', false
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.request_muse_template_update(text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_muse_template_update(text, text, jsonb) TO authenticated;

-- 3. public.apply_muse_template_proposal_atomic()
--    二重承認・処理済上書き防止を追加
CREATE OR REPLACE FUNCTION public.apply_muse_template_proposal_atomic(
  p_request_id uuid,
  p_config jsonb,
  p_advisor_only_config jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_now timestamptz := now();
  v_req public.muse_requests%ROWTYPE;
  v_next_result jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_advisor() THEN
    RETURN jsonb_build_object('ok', false, 'error', '顧問権限が必要です');
  END IF;

  SELECT * INTO v_req FROM public.muse_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象のMuse依頼が見つかりません');
  END IF;

  IF v_req.type <> 'update_admin_task_template' THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象依頼はテンプレート更新提案ではありません');
  END IF;

  IF v_req.status <> 'done' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'まだ完了していない提案は承認できません');
  END IF;

  IF COALESCE(v_req.result ->> 'review_status', '') IN ('approved', 'rejected') THEN
    RETURN jsonb_build_object('ok', true, 'alreadyReviewed', true, 'result', v_req.result);
  END IF;

  IF p_config IS NOT NULL AND jsonb_typeof(p_config) = 'object' THEN
    INSERT INTO public.app_meta (key, value, updated_at)
    VALUES ('admin_task_templates', p_config, v_now)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = v_now;
  END IF;

  IF p_advisor_only_config IS NOT NULL AND jsonb_typeof(p_advisor_only_config) = 'object' THEN
    INSERT INTO public.app_meta (key, value, updated_at)
    VALUES ('admin_task_templates_advisor', p_advisor_only_config, v_now)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = v_now;
  END IF;

  v_next_result := COALESCE(v_req.result, '{}'::jsonb) || jsonb_build_object(
    'review_status', 'approved',
    'reviewed_by', v_uid,
    'reviewed_at', v_now
  );

  UPDATE public.muse_requests
  SET result = v_next_result, updated_at = v_now
  WHERE id = p_request_id;

  RETURN jsonb_build_object('ok', true, 'result', v_next_result);
END;
$function$;

REVOKE ALL ON FUNCTION public.apply_muse_template_proposal_atomic(uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_muse_template_proposal_atomic(uuid, jsonb, jsonb) TO authenticated;

-- 4. テンプレ更新提案完了時の顧問向け通知トリガー
CREATE OR REPLACE FUNCTION public.notify_on_muse_template_proposal_ready()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_title text;
BEGIN
  IF NEW.type = 'update_admin_task_template'
     AND NEW.status = 'done'
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'done') THEN
    v_title := COALESCE(NULLIF(btrim(NEW.payload -> 'task' ->> 'title'), ''), '完了タスク');
    PERFORM public.emit_activity_notification(
      'advisor',
      NULL,
      '🧩 テンプレ見直し案が届きました',
      v_title || ' の実績から更新案が作成されました',
      'muse',
      'review',
      'muse_tpl:' || NEW.id::text
    );
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_on_muse_template_proposal_ready() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF to_regclass('public.muse_requests') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_notify_on_muse_template_proposal_ready ON public.muse_requests;
    CREATE TRIGGER trg_notify_on_muse_template_proposal_ready
      AFTER INSERT OR UPDATE OF status ON public.muse_requests
      FOR EACH ROW
      EXECUTE FUNCTION public.notify_on_muse_template_proposal_ready();
  END IF;
END $$;

-- 5. public.get_visible_admin_tasks()
--    非顧問ユーザーへの返却行に has_undone_advisor_subtasks フラグを付与（中身は引き続き完全除外）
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
        ELSE jsonb_set(
          jsonb_set(to_jsonb(t), '{subtasks}', public.strip_advisor_only_subtasks(t.subtasks), true),
          '{has_undone_advisor_subtasks}',
          to_jsonb(EXISTS (
            SELECT 1
            FROM jsonb_array_elements(
              CASE WHEN jsonb_typeof(t.subtasks) = 'array' THEN t.subtasks ELSE '[]'::jsonb END
            ) AS s
            WHERE lower(COALESCE(s ->> 'advisor_only', '')) IN ('true', 't', '1')
              AND NOT COALESCE((s ->> 'done')::boolean, false)
          )),
          true
        )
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

-- 6. public.update_admin_task_status_atomic()
--    非顧問が未完了 advisor_only サブタスクを含む親タスクを完了にする早計完了をDB層でも拒否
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
  v_shift_days integer := 0;
  v_shifted_subs jsonb := '[]'::jsonb;
  v_elem jsonb;
  v_sub_due date;
  v_comp_by uuid;
  v_comp_by_raw text;
  v_ver_by_raw text;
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

  IF v_next_status = 'archived' AND v_task.status IS DISTINCT FROM 'archived' AND NOT v_can_manage THEN
    RETURN jsonb_build_object('ok', false, 'error', 'タスクのアーカイブは運営幹部・顧問のみ実行できます');
  END IF;

  IF v_next_status = 'open' AND v_task.verified_at IS NOT NULL AND NOT v_is_staff THEN
    RETURN jsonb_build_object('ok', false, 'error', '顧問確認済みのタスクを未完了へ戻せるのは顧問・指導スタッフのみです');
  END IF;

  IF v_next_status = 'done' AND v_task.status <> 'done' AND NOT v_is_advisor THEN
    IF jsonb_array_length(v_subs) > 0 AND EXISTS (
      SELECT 1 FROM jsonb_array_elements(v_subs) AS s
      WHERE lower(COALESCE(s ->> 'advisor_only', '')) IN ('true', 't', '1')
        AND NOT COALESCE((s ->> 'done')::boolean, false)
    ) THEN
      RETURN jsonb_build_object('ok', false, 'error', '顧問専用の事務手続きが残っているため、親タスクの最終完了は顧問が行います');
    END IF;
  END IF;

  IF v_next_status = 'done' AND v_task.status <> 'done' AND NOT v_can_manage THEN
    IF jsonb_array_length(v_subs) > 0 AND EXISTS (
      SELECT 1 FROM jsonb_array_elements(v_subs) AS s
      WHERE NOT COALESCE((s ->> 'done')::boolean, false)
        AND (v_is_advisor OR lower(COALESCE(s ->> 'advisor_only', '')) NOT IN ('true', 't', '1'))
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

  IF v_next_status = 'open' THEN
    v_comp_by := NULL;
  ELSIF NOT v_can_manage THEN
    v_comp_by := CASE
      WHEN v_next_status = 'done' AND v_task.status <> 'done' THEN v_uid
      ELSE COALESCE(v_task.completed_by, v_uid)
    END;
  ELSIF p_patch ? 'completed_by' THEN
    v_comp_by_raw := btrim(COALESCE(p_patch ->> 'completed_by', ''));
    IF v_comp_by_raw ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      v_comp_by := v_comp_by_raw::uuid;
    ELSE
      v_comp_by := NULL;
    END IF;
  ELSIF v_next_status = 'done' AND v_task.completed_by IS NULL THEN
    v_comp_by := v_uid;
  ELSE
    v_comp_by := v_task.completed_by;
  END IF;

  v_ver_by_raw := btrim(COALESCE(p_patch ->> 'verified_by', ''));

  IF v_shift_days <> 0 THEN
    PERFORM set_config('app.choirlog_date_sync', '1', true);
  END IF;

  UPDATE public.admin_tasks
  SET status = v_next_status,
      completed_by = v_comp_by,
      completed_at = CASE
        WHEN v_next_status = 'open' THEN NULL
        WHEN NOT v_can_manage THEN
          CASE WHEN v_next_status = 'done' AND v_task.status <> 'done' THEN now() ELSE COALESCE(v_task.completed_at, now()) END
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
        WHEN v_is_staff AND (p_patch ? 'verified_by') THEN
          CASE WHEN v_ver_by_raw ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN v_ver_by_raw::uuid ELSE NULL END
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

  IF v_shift_days <> 0 THEN
    PERFORM set_config('app.choirlog_date_sync', '', true);
  END IF;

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

REVOKE ALL ON FUNCTION public.update_admin_task_status_atomic(text, jsonb, timestamp with time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_admin_task_status_atomic(text, jsonb, timestamp with time zone) TO authenticated;

NOTIFY pgrst, 'reload schema';
