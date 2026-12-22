-- ============================================================================
-- ChoirLog Migration v20.56:
--   1. 事務タスクの複数本番紐づけ対応（admin_tasks.event_ids / template_key 追加・移行）
--   2. Muse 依頼種別拡張（muse_requests.type に 'update_admin_task_template' を追加）
--   3. 親タスク完了時の Muse テンプレ更新依頼 RPC（request_muse_template_update）
--   4. Muse テンプレ更新案完了時の顧問向け通知トリガー
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-22（再実行・冪等実行可能）
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. admin_tasks に複数本番ID配列（event_ids）とテンプレートキー（template_key）を追加
-- ----------------------------------------------------------------------------
ALTER TABLE public.admin_tasks
  ADD COLUMN IF NOT EXISTS event_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS template_key text;

-- 既存の単一 event_id を event_ids 配列へ初期移行（冪等）
UPDATE public.admin_tasks
SET event_ids = jsonb_build_array(event_id)
WHERE event_id IS NOT NULL
  AND btrim(event_id) <> ''
  AND (jsonb_typeof(event_ids) <> 'array' OR jsonb_array_length(event_ids) = 0);

CREATE INDEX IF NOT EXISTS idx_admin_tasks_event_ids
  ON public.admin_tasks USING gin (event_ids);

-- ----------------------------------------------------------------------------
-- 2. muse_requests.type の CHECK 制約に 'update_admin_task_template' を追加
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_con text;
BEGIN
  IF to_regclass('public.muse_requests') IS NOT NULL THEN
    FOR v_con IN
      SELECT c.conname
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = 'public'
        AND t.relname = 'muse_requests'
        AND c.contype = 'c'
        AND pg_get_constraintdef(c.oid) ILIKE '%classify_posts%'
    LOOP
      EXECUTE format('ALTER TABLE public.muse_requests DROP CONSTRAINT IF EXISTS %I', v_con);
    END LOOP;

    ALTER TABLE public.muse_requests
      DROP CONSTRAINT IF EXISTS muse_requests_type_check;

    ALTER TABLE public.muse_requests
      ADD CONSTRAINT muse_requests_type_check
      CHECK (type IN ('classify_posts', 'update_admin_task_template'));
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 3. 親タスク完了時の Muse テンプレート更新依頼 RPC（PII除外・生徒/幹部完了対応）
-- ----------------------------------------------------------------------------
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
  v_tpl_snapshot jsonb;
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

  -- サブタスクから個人識別情報（担当者UUID等）を除外し、基準日からの実オフセット日数を付与
  IF jsonb_typeof(v_task.subtasks) = 'array' THEN
    FOR v_elem IN SELECT elem FROM jsonb_array_elements(v_task.subtasks) AS elem LOOP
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
          'done', COALESCE((v_elem ->> 'done')::boolean, false),
          'require_submission', COALESCE((v_elem ->> 'require_submission')::boolean, false),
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

  v_tpl_key := COALESCE(
    NULLIF(btrim(COALESCE(p_template_key, '')), ''),
    NULLIF(btrim(COALESCE(v_task_json ->> 'template_key', '')), '')
  );

  v_tpl_snapshot := p_current_template;
  IF v_tpl_snapshot IS NULL THEN
    SELECT m.value INTO v_tpl_snapshot
    FROM public.app_meta m
    WHERE m.key = 'admin_task_templates';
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
      'require_submission', COALESCE((v_task_json ->> 'require_submission')::boolean, false),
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

-- ----------------------------------------------------------------------------
-- 4. Muse テンプレ更新案の生成完了時（status='done'）に顧問へ通知を送るトリガー
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_on_muse_template_request_done()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_task_title text;
BEGIN
  IF NEW.type <> 'update_admin_task_template' THEN
    RETURN NEW;
  END IF;
  IF NEW.status <> 'done' OR (TG_OP = 'UPDATE' AND OLD.status = 'done') THEN
    RETURN NEW;
  END IF;
  IF NEW.result IS NULL THEN
    RETURN NEW;
  END IF;

  BEGIN
    v_task_title := COALESCE(NULLIF(btrim(NEW.payload #>> '{task,title}'), ''), '事務タスク');
    PERFORM public.emit_activity_notification(
      'advisor',
      NULL,
      '🤖 Museテンプレ更新案が届きました',
      '「' || left(v_task_title, 40) || '」の実績をもとにテンプレート更新案が作成されました',
      'muse',
      'review',
      NEW.id::text
    );
  EXCEPTION WHEN OTHERS THEN
    -- 通知関数の有無等でMuseのcomplete応答自体を失敗させない
    NULL;
  END;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_on_muse_template_request_done() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF to_regclass('public.muse_requests') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_notify_on_muse_template_request_done ON public.muse_requests;
    CREATE TRIGGER trg_notify_on_muse_template_request_done
      AFTER INSERT OR UPDATE ON public.muse_requests
      FOR EACH ROW EXECUTE FUNCTION public.notify_on_muse_template_request_done();
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
