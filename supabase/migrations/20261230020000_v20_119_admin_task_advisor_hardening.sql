-- ============================================================================
-- ChoirLog v20.119: 事務タスク「顧問のみ表示」RPC保護強化＆コメント通知復元
--   1. update_admin_subtask_atomic 更新
--      - 顧問専用親/サブタスクへの非顧問操作を明示拒否
--      - 非顧問への返却JSONから顧問専用サブタスクを strip_advisor_only_subtasks で除外
--   2. add_admin_task_comment 更新
--      - is_active_approved_member() へ統一＆顧問専用親への非顧問コメントを拒否
--      - 非顧問への返却JSONから顧問専用サブタスクを strip_advisor_only_subtasks で除外
--   3. notify_on_admin_tasks_change 更新
--      - 顧問専用親・顧問専用サブタスクの通知遮断を維持しつつ、
--        通常タスクのコメント追加・追記通知を復元
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-30（冪等・再実行可能・非破壊）
-- ============================================================================

-- 1. update_admin_subtask_atomic（顧問専用ガード＋非顧問返却サニタイズ）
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
  v_touches_done_or_subm boolean;
  v_touches_verify boolean;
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

  v_touches_done_or_subm := (p_patch ?| ARRAY['done', 'done_by', 'done_at', 'submission_note', 'submission_url']);
  v_touches_verify := (p_patch ?| ARRAY['verified_by', 'verified_at', 'advisor_comment']);

  FOR v_elem IN SELECT elem FROM jsonb_array_elements(v_subs) AS elem LOOP
    IF COALESCE(v_elem ->> 'id', '') = p_subtask_id THEN
      v_found := true;

      IF COALESCE((v_elem ->> 'advisor_only')::boolean, false) AND NOT v_is_advisor THEN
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

      IF v_touches_verify AND v_next_done AND NOT v_is_staff THEN
        RAISE EXCEPTION '顧問確認の更新権限がありません';
      END IF;

      v_merged := v_elem;

      IF p_patch ? 'done' THEN
        v_merged := jsonb_set(v_merged, '{done}', to_jsonb(v_next_done), true);
      END IF;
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
      IF p_patch ? 'submission_note' THEN
        v_merged := jsonb_set(v_merged, '{submission_note}', to_jsonb(COALESCE(p_patch ->> 'submission_note', '')), true);
      END IF;
      IF p_patch ? 'submission_url' THEN
        v_merged := jsonb_set(v_merged, '{submission_url}', to_jsonb(COALESCE(p_patch ->> 'submission_url', '')), true);
      END IF;
      IF v_is_advisor AND (p_patch ? 'advisor_only') THEN
        v_merged := jsonb_set(v_merged, '{advisor_only}', to_jsonb(COALESCE((p_patch ->> 'advisor_only')::boolean, false)), true);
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

-- 2. add_admin_task_comment（現役承認チェック＋顧問専用親ガード＋非顧問返却サニタイズ）
CREATE OR REPLACE FUNCTION public.add_admin_task_comment(
  p_task_id text,
  p_body text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_is_advisor boolean := public.is_advisor();
  v_body text := btrim(COALESCE(p_body, ''));
  v_actor text;
  v_entry jsonb;
  v_existing public.admin_tasks%ROWTYPE;
  v_row public.admin_tasks%ROWTYPE;
  v_saved_json jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_approved_member() THEN
    RAISE EXCEPTION 'コメントを投稿する権限がありません';
  END IF;

  IF p_task_id IS NULL OR btrim(p_task_id) = '' THEN
    RAISE EXCEPTION '対象タスクが指定されていません';
  END IF;

  IF v_body = '' THEN
    RAISE EXCEPTION 'コメント内容を入力してください';
  END IF;

  IF char_length(v_body) > 1000 THEN
    v_body := left(v_body, 1000);
  END IF;

  SELECT * INTO v_existing
  FROM public.admin_tasks
  WHERE id = p_task_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION '対象のタスクが見つかりません';
  END IF;

  IF COALESCE(v_existing.advisor_only, false) AND NOT v_is_advisor THEN
    RAISE EXCEPTION '顧問のみ表示の事務タスクには顧問のみコメントできます';
  END IF;

  v_actor := public.actor_display_name();
  v_entry := jsonb_build_object(
    'id', 'cmt_' || replace(gen_random_uuid()::text, '-', ''),
    'author_id', v_uid::text,
    'author_name', v_actor,
    'body', v_body,
    'created_at', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
  );

  UPDATE public.admin_tasks
  SET
    comments = CASE
      WHEN jsonb_typeof(comments) = 'array' THEN comments || jsonb_build_array(v_entry)
      ELSE jsonb_build_array(v_entry)
    END,
    updated_at = now()
  WHERE id = p_task_id
  RETURNING * INTO v_row;

  v_saved_json := to_jsonb(v_row);
  IF NOT v_is_advisor THEN
    v_saved_json := jsonb_set(v_saved_json, '{subtasks}', public.strip_advisor_only_subtasks(v_row.subtasks), true);
  END IF;
  RETURN v_saved_json;
END;
$function$;

REVOKE ALL ON FUNCTION public.add_admin_task_comment(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_admin_task_comment(text, text) TO authenticated;

-- 3. notify_on_admin_tasks_change（顧問専用遮断を維持しつつコメント追加・追記通知を復元）
CREATE OR REPLACE FUNCTION public.notify_on_admin_tasks_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor text := public.actor_display_name();
  v_sub jsonb;
  v_old_sub jsonb;
  v_sub_id text;
  v_sub_title text;
  v_sub_note text;
  v_old_sub_note text;
  v_sub_adv_comment text;
  v_old_sub_adv_comment text;
  v_sub_done_by_text text;
  v_sub_done_by_uuid uuid;
  v_sub_req_sub boolean;
  v_was_done boolean;
  v_was_verified boolean;
  v_old_subs jsonb;
  v_new_cmt_len integer;
  v_old_cmt_len integer;
  v_body text;
  v_recipients uuid[];
  v_uid uuid;
  v_comment_notified boolean := false;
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
    -- (1) タスクコメント欄への新規コメント追加 → 担当者・作成者・顧問（本人除外）へ通知
    IF NEW.comments IS DISTINCT FROM OLD.comments
       AND jsonb_typeof(COALESCE(NEW.comments, '[]'::jsonb)) = 'array' THEN
      v_new_cmt_len := jsonb_array_length(COALESCE(NEW.comments, '[]'::jsonb));
      v_old_cmt_len := CASE
        WHEN jsonb_typeof(OLD.comments) = 'array' THEN jsonb_array_length(OLD.comments)
        ELSE 0
      END;
      IF v_new_cmt_len > v_old_cmt_len THEN
        v_recipients := public.admin_task_stakeholder_ids(NEW, true, NULL);
        FOREACH v_uid IN ARRAY v_recipients LOOP
          PERFORM public.emit_activity_notification(
            'user', v_uid,
            '💬 ' || v_actor || 'さんがコメント：「' || NEW.title || '」',
            'タップしてタスクのコメント欄を確認してください',
            'adminTasks', 'comments', NEW.id
          );
        END LOOP;
        v_comment_notified := true;
      END IF;
    END IF;

    -- (2) サブタスク変更検出（顧問専用サブタスクは通知対象外）
    IF NEW.subtasks IS DISTINCT FROM OLD.subtasks
       AND jsonb_typeof(COALESCE(NEW.subtasks, '[]'::jsonb)) = 'array' THEN
      v_old_subs := CASE
        WHEN jsonb_typeof(OLD.subtasks) = 'array' THEN OLD.subtasks
        ELSE '[]'::jsonb
      END;

      FOR v_sub IN SELECT elem FROM jsonb_array_elements(NEW.subtasks) AS elem
      LOOP
        IF COALESCE((v_sub ->> 'advisor_only')::boolean, false) THEN
          CONTINUE;
        END IF;

        v_sub_id := COALESCE(NULLIF(btrim(v_sub ->> 'id'), ''), '');
        v_sub_title := COALESCE(NULLIF(btrim(v_sub ->> 'title'), ''), 'サブタスク');

        SELECT o INTO v_old_sub
        FROM jsonb_array_elements(v_old_subs) AS o
        WHERE (v_sub_id <> '' AND COALESCE(o ->> 'id', '') = v_sub_id)
           OR (v_sub_id = '' AND COALESCE(o ->> 'title', '') = v_sub_title)
        LIMIT 1;

        v_was_done := COALESCE((v_old_sub ->> 'done')::boolean, false);
        v_was_verified := COALESCE(NULLIF(btrim(v_old_sub ->> 'verified_at'), ''), '') <> '';

        IF COALESCE((v_sub ->> 'done')::boolean, false) AND NOT v_was_done THEN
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

        IF COALESCE(NULLIF(btrim(v_sub ->> 'verified_at'), ''), '') <> '' AND NOT v_was_verified THEN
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
              'adminTasks', 'comments', NEW.id
            );
          END LOOP;
        END IF;

        IF NOT v_comment_notified THEN
          v_sub_note := btrim(COALESCE(v_sub ->> 'submission_note', ''));
          v_old_sub_note := btrim(COALESCE(v_old_sub ->> 'submission_note', ''));
          v_sub_adv_comment := btrim(COALESCE(v_sub ->> 'advisor_comment', ''));
          v_old_sub_adv_comment := btrim(COALESCE(v_old_sub ->> 'advisor_comment', ''));

          IF (v_was_done AND v_sub_note <> '' AND v_sub_note IS DISTINCT FROM v_old_sub_note)
             OR (v_was_verified AND v_sub_adv_comment <> '' AND v_sub_adv_comment IS DISTINCT FROM v_old_sub_adv_comment) THEN
            v_recipients := public.admin_task_stakeholder_ids(NEW, true, NULL);
            FOREACH v_uid IN ARRAY v_recipients LOOP
              PERFORM public.emit_activity_notification(
                'user', v_uid,
                '💬 ' || v_actor || 'さんがコメント：「' || NEW.title || '」',
                'サブタスク「' || left(v_sub_title, 40) || '」にコメントが追加されました',
                'adminTasks', 'comments', NEW.id
              );
            END LOOP;
            v_comment_notified := true;
          END IF;
        END IF;
      END LOOP;
    END IF;

    -- (3) 親タスク完了検出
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

    -- (4) 親タスク顧問確認検出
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
          'adminTasks', 'comments', NEW.id
        );
      END LOOP;
    END IF;

    -- (5) 親タスク提出コメント／顧問コメントの追記・更新（初回完了・初回承認以外）
    IF NOT v_comment_notified THEN
      IF (
        OLD.status = 'done'
        AND btrim(COALESCE(NEW.submission_note, '')) <> ''
        AND btrim(COALESCE(NEW.submission_note, '')) IS DISTINCT FROM btrim(COALESCE(OLD.submission_note, ''))
      ) OR (
        OLD.verified_at IS NOT NULL
        AND btrim(COALESCE(NEW.advisor_comment, '')) <> ''
        AND btrim(COALESCE(NEW.advisor_comment, '')) IS DISTINCT FROM btrim(COALESCE(OLD.advisor_comment, ''))
      ) THEN
        v_recipients := public.admin_task_stakeholder_ids(NEW, true, NEW.completed_by);
        FOREACH v_uid IN ARRAY v_recipients LOOP
          PERFORM public.emit_activity_notification(
            'user', v_uid,
            '💬 ' || v_actor || 'さんがコメント：「' || NEW.title || '」',
            'タップしてタスクのコメント欄を確認してください',
            'adminTasks', 'comments', NEW.id
          );
        END LOOP;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_on_admin_tasks_change() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
