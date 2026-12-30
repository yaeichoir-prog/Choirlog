-- ============================================================================
-- ChoirLog v20.133: app_meta 顧問専用テンプレート分離＆request_muse_template_update 保護強化
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-30（冪等・再実行可能・非破壊）
-- ============================================================================

-- 1. app_meta SELECT RLS: 顧問専用テンプレートキーを顧問のみ閲覧可に制限
-- （INSERT/UPDATE/DELETE は既存ポリシーで非顧問に key='admin_task_templates' のみ許可済）
DROP POLICY IF EXISTS app_meta_select ON public.app_meta;
CREATE POLICY app_meta_select ON public.app_meta FOR SELECT TO authenticated
  USING (
    public.is_approved_member()
    AND (key <> 'admin_task_templates_advisor'::text OR public.is_advisor())
  );

-- 2. 既存 app_meta['admin_task_templates'] に混入している advisor_only 要素を
--    顧問専用キー 'admin_task_templates_advisor' へ冪等移行し、公開キーから除去
DO $$
DECLARE
  v_pub_val jsonb;
  v_adv_existing jsonb;
  v_adv_existing_arr jsonb := '[]'::jsonb;
  v_adv_extracted jsonb := '[]'::jsonb;
  v_pub_remaining jsonb := '[]'::jsonb;
  v_merged_adv jsonb := '[]'::jsonb;
  v_elem jsonb;
  v_elem_key text;
  v_existing_keys text[] := ARRAY[]::text[];
BEGIN
  SELECT m.value INTO v_pub_val
  FROM public.app_meta m
  WHERE m.key = 'admin_task_templates';

  IF v_pub_val IS NULL OR jsonb_typeof(v_pub_val) <> 'object' OR jsonb_typeof(v_pub_val -> 'templates') <> 'array' THEN
    RETURN;
  END IF;

  SELECT
    COALESCE(jsonb_agg(elem) FILTER (
      WHERE lower(COALESCE(elem ->> 'advisor_only', '')) IN ('true', 't', '1')
         OR COALESCE(elem ->> 'group', '') = 'advisor'
         OR COALESCE(elem ->> 'key', '') IN ('advisor_year_end_accounting', 'advisor_parent_meeting')
    ), '[]'::jsonb),
    COALESCE(jsonb_agg(elem) FILTER (
      WHERE NOT (
        lower(COALESCE(elem ->> 'advisor_only', '')) IN ('true', 't', '1')
        OR COALESCE(elem ->> 'group', '') = 'advisor'
        OR COALESCE(elem ->> 'key', '') IN ('advisor_year_end_accounting', 'advisor_parent_meeting')
      )
    ), '[]'::jsonb)
  INTO v_adv_extracted, v_pub_remaining
  FROM jsonb_array_elements(v_pub_val -> 'templates') AS elem;

  IF jsonb_array_length(v_adv_extracted) > 0 THEN
    SELECT m.value INTO v_adv_existing
    FROM public.app_meta m
    WHERE m.key = 'admin_task_templates_advisor';

    IF v_adv_existing IS NOT NULL AND jsonb_typeof(v_adv_existing) = 'object' AND jsonb_typeof(v_adv_existing -> 'templates') = 'array' THEN
      v_adv_existing_arr := v_adv_existing -> 'templates';
      SELECT COALESCE(array_agg(DISTINCT elem ->> 'key'), ARRAY[]::text[])
      INTO v_existing_keys
      FROM jsonb_array_elements(v_adv_existing_arr) AS elem
      WHERE NULLIF(btrim(COALESCE(elem ->> 'key', '')), '') IS NOT NULL;
    END IF;

    v_merged_adv := v_adv_existing_arr;
    FOR v_elem IN SELECT elem FROM jsonb_array_elements(v_adv_extracted) AS elem LOOP
      v_elem_key := NULLIF(btrim(COALESCE(v_elem ->> 'key', '')), '');
      IF v_elem_key IS NULL OR NOT (v_elem_key = ANY(v_existing_keys)) THEN
        v_merged_adv := v_merged_adv || jsonb_build_array(
          jsonb_set(jsonb_set(v_elem, '{advisor_only}', 'true'::jsonb, true), '{group}', '"advisor"'::jsonb, true)
        );
        IF v_elem_key IS NOT NULL THEN
          v_existing_keys := array_append(v_existing_keys, v_elem_key);
        END IF;
      END IF;
    END LOOP;

    INSERT INTO public.app_meta (key, value, updated_at)
    VALUES (
      'admin_task_templates_advisor',
      jsonb_build_object(
        'version', 1,
        'templates', v_merged_adv,
        'updated_at', now()
      ),
      now()
    )
    ON CONFLICT (key) DO UPDATE
    SET value = jsonb_build_object(
          'version', 1,
          'templates', v_merged_adv,
          'updated_at', now()
        ),
        updated_at = now();

    UPDATE public.app_meta
    SET value = jsonb_set(v_pub_val, '{templates}', v_pub_remaining, true),
        updated_at = now()
    WHERE key = 'admin_task_templates';
  END IF;
END;
$$;

-- 3. 公開キー 'admin_task_templates' への advisor_only / group='advisor' / 予約キー混入をDB層で自動除去
CREATE OR REPLACE FUNCTION public.strip_advisor_only_from_public_admin_templates()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_clean_templates jsonb;
BEGIN
  IF NEW.key = 'admin_task_templates'
     AND NEW.value IS NOT NULL
     AND jsonb_typeof(NEW.value) = 'object'
     AND jsonb_typeof(NEW.value -> 'templates') = 'array' THEN
    SELECT COALESCE(jsonb_agg(elem), '[]'::jsonb)
    INTO v_clean_templates
    FROM jsonb_array_elements(NEW.value -> 'templates') AS elem
    WHERE NOT (
      lower(COALESCE(elem ->> 'advisor_only', '')) IN ('true', 't', '1')
      OR COALESCE(elem ->> 'group', '') = 'advisor'
      OR COALESCE(elem ->> 'key', '') IN ('advisor_year_end_accounting', 'advisor_parent_meeting')
    );
    NEW.value := jsonb_set(NEW.value, '{templates}', v_clean_templates, true);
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

-- 4. request_muse_template_update: advisor_only 遮断・template_key 照合・スナップショットサニタイズ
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
  v_tpl_key text;
  v_candidate_keys text[] := ARRAY[]::text[];
  v_tpl_snapshot jsonb;
  v_clean_tpl_arr jsonb;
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

  -- 顧問専用タスク（または顧問専用テンプレート）は外部Museへ送信せず遮断（非顧問の直接RPC呼出も拒否）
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

  -- 認可: 事務タスク管理者（顧問・指導者・部長・副部長）、または対象タスクの担当者・完了実行者
  v_can_request := public.can_manage_admin_tasks()
    OR (v_task.completed_by = v_uid)
    OR (
      jsonb_typeof(v_task.assignee_ids) = 'array'
      AND (v_task.assignee_ids ? v_uid_text)
    );

  IF NOT v_can_request THEN
    RAISE EXCEPTION 'この事務タスクからMuse依頼を送信する権限がありません' USING ERRCODE = '42501';
  END IF;

  -- 紐づく本番ID配列の解決（event_ids + event_id 後方互換）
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

  -- 逆算基準日: 親タスクの due_date を優先し、無ければ紐づく最初の本番日を使用
  v_base_date := v_task.due_date;
  IF v_base_date IS NULL AND jsonb_array_length(v_events_json) > 0 THEN
    BEGIN
      v_base_date := NULLIF(btrim(COALESCE(v_events_json -> 0 ->> 'date', '')), '')::date;
    EXCEPTION WHEN OTHERS THEN
      v_base_date := NULL;
    END;
  END IF;

  -- サブタスクから個人識別情報（担当者UUID等）および顧問専用サブタスクを除外し、基準日からの実オフセット日数を付与
  IF jsonb_typeof(v_task.subtasks) = 'array' THEN
    FOR v_elem IN SELECT elem FROM jsonb_array_elements(v_task.subtasks) AS elem LOOP
      CONTINUE WHEN lower(COALESCE(v_elem ->> 'advisor_only', '')) IN ('true', 't', '1');
      v_sub_due := NULL;
      v_offset := NULL;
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

      v_subs_clean := v_subs_clean || jsonb_build_array(
        jsonb_build_object(
          'title', COALESCE(v_elem ->> 'title', ''),
          'description', COALESCE(v_elem ->> 'description', ''),
          'due_date', COALESCE(v_elem ->> 'due_date', ''),
          'offset_days', v_offset,
          'done', lower(COALESCE(v_elem ->> 'done', '')) IN ('true', 't', '1'),
          'require_submission', lower(COALESCE(v_elem ->> 'require_submission', '')) IN ('true', 't', '1'),
          'submission_prompt', COALESCE(v_elem ->> 'submission_prompt', ''),
          'submission_note', left(COALESCE(v_elem ->> 'submission_note', ''), 500),
          'advisor_comment', left(COALESCE(v_elem ->> 'advisor_comment', ''), 500)
        )
      );
    END LOOP;
  END IF;

  -- コメント欄から投稿者氏名・UUIDを除外して本文のみ抽出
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

  -- p_current_template / app_meta のいずれの経路でも templates 配列内の advisor_only / group='advisor' / 予約キーを除外
  IF v_tpl_snapshot IS NOT NULL
     AND jsonb_typeof(v_tpl_snapshot) = 'object'
     AND jsonb_typeof(v_tpl_snapshot -> 'templates') = 'array' THEN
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

  -- 同一タスクに対する未完了（pending / processing）の依頼が既にあれば重複作成を防ぐ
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

-- 5. 既存の muse_requests（pending / processing）に混入している顧問専用依頼・テンプレートを冪等クリーンアップ
DO $$
DECLARE
  v_req record;
  v_payload jsonb;
  v_task_id text;
  v_keys text[];
  v_is_adv boolean;
  v_clean_tpls jsonb;
  v_clean_subs jsonb;
  v_cur_tpl jsonb;
  v_task_obj jsonb;
  v_adv_tpl_keys text[] := ARRAY['advisor_year_end_accounting', 'advisor_parent_meeting']::text[];
  v_meta_adv_keys text[] := ARRAY[]::text[];
  v_has_claim_exp boolean := false;
BEGIN
  IF to_regclass('public.muse_requests') IS NULL THEN
    RETURN;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'muse_requests'
      AND column_name = 'claim_expires_at'
  ) INTO v_has_claim_exp;

  SELECT COALESCE(array_agg(DISTINCT elem ->> 'key'), ARRAY[]::text[])
  INTO v_meta_adv_keys
  FROM public.app_meta m,
       jsonb_array_elements(
         CASE
           WHEN jsonb_typeof(m.value -> 'templates') = 'array' THEN m.value -> 'templates'
           ELSE '[]'::jsonb
         END
       ) AS elem
  WHERE m.key = 'admin_task_templates_advisor'
    AND NULLIF(btrim(COALESCE(elem ->> 'key', '')), '') IS NOT NULL;

  IF COALESCE(array_length(v_meta_adv_keys, 1), 0) > 0 THEN
    v_adv_tpl_keys := v_adv_tpl_keys || v_meta_adv_keys;
  END IF;

  FOR v_req IN
    SELECT id, payload
    FROM public.muse_requests
    WHERE type = 'update_admin_task_template'
      AND status IN ('pending', 'processing')
  LOOP
    v_payload := COALESCE(v_req.payload, '{}'::jsonb);
    v_task_id := NULLIF(btrim(COALESCE(v_payload ->> 'task_id', v_payload -> 'task' ->> 'id', '')), '');
    v_cur_tpl := v_payload -> 'current_template';
    v_task_obj := v_payload -> 'task';

    SELECT COALESCE(array_agg(DISTINCT k), ARRAY[]::text[])
    INTO v_keys
    FROM unnest(ARRAY[
      NULLIF(btrim(COALESCE(v_payload ->> 'template_key', '')), ''),
      NULLIF(btrim(COALESCE(v_task_obj ->> 'template_key', '')), ''),
      NULLIF(btrim(COALESCE(v_cur_tpl ->> 'template_key', '')), ''),
      NULLIF(btrim(COALESCE(v_cur_tpl -> 'template' ->> 'key', '')), '')
    ]) AS k
    WHERE k IS NOT NULL;

    v_is_adv := lower(COALESCE(v_task_obj ->> 'advisor_only', '')) IN ('true', 't', '1')
      OR lower(COALESCE(v_cur_tpl -> 'template' ->> 'advisor_only', '')) IN ('true', 't', '1')
      OR COALESCE(v_cur_tpl -> 'template' ->> 'group', '') = 'advisor'
      OR (v_keys && v_adv_tpl_keys)
      OR (
        v_task_id IS NOT NULL
        AND to_regclass('public.admin_tasks') IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM public.admin_tasks t
          WHERE t.id = v_task_id
            AND (
              lower(COALESCE(to_jsonb(t) ->> 'advisor_only', '')) IN ('true', 't', '1')
              OR NULLIF(btrim(COALESCE(to_jsonb(t) ->> 'template_key', '')), '') = ANY(v_adv_tpl_keys)
            )
        )
      );

    IF v_is_adv THEN
      IF v_has_claim_exp THEN
        UPDATE public.muse_requests
        SET status = 'cancelled',
            error = 'advisor_only_sanitized',
            claim_expires_at = NULL,
            updated_at = now()
        WHERE id = v_req.id;
      ELSE
        UPDATE public.muse_requests
        SET status = 'cancelled',
            error = 'advisor_only_sanitized',
            updated_at = now()
        WHERE id = v_req.id;
      END IF;
    ELSE
      IF v_cur_tpl IS NOT NULL
         AND jsonb_typeof(v_cur_tpl) = 'object'
         AND jsonb_typeof(v_cur_tpl -> 'templates') = 'array' THEN
        SELECT COALESCE(jsonb_agg(elem), '[]'::jsonb)
        INTO v_clean_tpls
        FROM jsonb_array_elements(v_cur_tpl -> 'templates') AS elem
        WHERE NOT (
          lower(COALESCE(elem ->> 'advisor_only', '')) IN ('true', 't', '1')
          OR COALESCE(elem ->> 'group', '') = 'advisor'
          OR COALESCE(elem ->> 'key', '') = ANY(v_adv_tpl_keys)
        );
        v_payload := jsonb_set(v_payload, '{current_template,templates}', v_clean_tpls, true);
      END IF;

      IF v_task_obj IS NOT NULL
         AND jsonb_typeof(v_task_obj) = 'object'
         AND jsonb_typeof(v_task_obj -> 'subtasks') = 'array' THEN
        SELECT COALESCE(jsonb_agg(elem), '[]'::jsonb)
        INTO v_clean_subs
        FROM jsonb_array_elements(v_task_obj -> 'subtasks') AS elem
        WHERE NOT (lower(COALESCE(elem ->> 'advisor_only', '')) IN ('true', 't', '1'));
        v_payload := jsonb_set(v_payload, '{task,subtasks}', v_clean_subs, true);
      END IF;

      IF v_payload IS DISTINCT FROM v_req.payload THEN
        UPDATE public.muse_requests
        SET payload = v_payload,
            updated_at = now()
        WHERE id = v_req.id;
      END IF;
    END IF;
  END LOOP;
END;
$$;

NOTIFY pgrst, 'reload schema';
