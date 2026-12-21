-- ============================================================================
-- ChoirLog Migration v20.39: 事務タスク コメント欄 ＆ コメント通知
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-21（冪等・再実行可能）
-- 内容:
--   1. public.admin_tasks に comments jsonb カラム追加（非破壊・既定 '[]'）
--   2. add_admin_task_comment RPC 追加（承認済みメンバーが安全にコメント投稿可能）
--   3. notify_on_admin_tasks_change 更新：
--      - コメント欄への新規コメント追加時、担当者・作成者・顧問（本人除外）へ通知
--      - 既存の提出報告コメント(submission_note)・顧問コメント(advisor_comment)の
--        完了後/承認後の追記・更新時にも同様に通知（初回完了/初回承認通知と重複しない）
--      - 通知文は「タスク名＋投稿者名」のみ（本文全文は含めない）
--      - 通知タップで該当タスクのコメント欄へ直接開く（sub_tab = 'comments'）
-- ============================================================================

-- 1. admin_tasks に comments カラム追加
ALTER TABLE public.admin_tasks
  ADD COLUMN IF NOT EXISTS comments jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 2. タスクコメント追加 RPC（RLSを緩めず承認済みメンバー全員がコメント可能）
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
  v_uid uuid := auth.uid();
  v_body text := btrim(COALESCE(p_body, ''));
  v_actor text;
  v_entry jsonb;
  v_row public.admin_tasks%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.is_approved_member() THEN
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

  IF NOT FOUND THEN
    RAISE EXCEPTION '対象のタスクが見つかりません';
  END IF;

  RETURN to_jsonb(v_row);
END;
$function$;

REVOKE ALL ON FUNCTION public.add_admin_task_comment(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_admin_task_comment(text, text) TO authenticated;

-- 3. 事務タスク通知トリガー更新（コメント通知追加・既存重複抑止を維持）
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

    -- (2) サブタスク変更検出（完了／顧問確認／コメント追記）
    IF NEW.subtasks IS DISTINCT FROM OLD.subtasks
       AND jsonb_typeof(COALESCE(NEW.subtasks, '[]'::jsonb)) = 'array' THEN
      v_old_subs := CASE
        WHEN jsonb_typeof(OLD.subtasks) = 'array' THEN OLD.subtasks
        ELSE '[]'::jsonb
      END;

      FOR v_sub IN SELECT elem FROM jsonb_array_elements(NEW.subtasks) AS elem
      LOOP
        v_sub_id := COALESCE(NULLIF(btrim(v_sub ->> 'id'), ''), '');
        v_sub_title := COALESCE(NULLIF(btrim(v_sub ->> 'title'), ''), 'サブタスク');

        SELECT o INTO v_old_sub
        FROM jsonb_array_elements(v_old_subs) AS o
        WHERE (v_sub_id <> '' AND COALESCE(o ->> 'id', '') = v_sub_id)
           OR (v_sub_id = '' AND COALESCE(o ->> 'title', '') = v_sub_title)
        LIMIT 1;

        v_was_done := COALESCE((v_old_sub ->> 'done')::boolean, false);
        v_was_verified := COALESCE(NULLIF(btrim(v_old_sub ->> 'verified_at'), ''), '') <> '';

        -- (a) 新たに完了したサブタスク → 顧問＋タスク関係者へ通知
        IF COALESCE((v_sub ->> 'done')::boolean, false) AND NOT v_was_done THEN
          v_sub_note := btrim(COALESCE(v_sub ->> 'submission_note', ''));
          v_body := 'タスク：' || NEW.title
            || CASE WHEN v_sub_note <> '' THEN ' ／ 提出：' || left(v_sub_note, 60) ELSE '' END;
          v_recipients := public.admin_task_stakeholder_ids(NEW, true, NULL);
          FOREACH v_uid IN ARRAY v_recipients LOOP
            PERFORM public.emit_activity_notification(
              'user', v_uid,
              '☑️ ' || v_actor || 'さんがサブタスクを完了：「' || v_sub_title || '」',
              v_body,
              'adminTasks', '', NEW.id
            );
          END LOOP;
        END IF;

        -- (b) 新たに顧問確認されたサブタスク → 完了者＋タスク関係者へ通知
        IF COALESCE(NULLIF(btrim(v_sub ->> 'verified_at'), ''), '') <> '' AND NOT v_was_verified THEN
          v_sub_adv_comment := btrim(COALESCE(v_sub ->> 'advisor_comment', ''));
          v_sub_done_by_text := btrim(COALESCE(v_sub ->> 'done_by', ''));
          v_sub_done_by_uuid := NULL;
          IF v_sub_done_by_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
            v_sub_done_by_uuid := v_sub_done_by_text::uuid;
          END IF;
          v_body := 'タスク：' || NEW.title
            || CASE WHEN v_sub_adv_comment <> '' THEN ' ／ 💬 コメントあり' ELSE '' END;
          v_recipients := public.admin_task_stakeholder_ids(NEW, true, v_sub_done_by_uuid);
          FOREACH v_uid IN ARRAY v_recipients LOOP
            PERFORM public.emit_activity_notification(
              'user', v_uid,
              '👀 ' || v_actor || 'さんが確認・承認：「' || v_sub_title || '」',
              v_body,
              'adminTasks', 'comments', NEW.id
            );
          END LOOP;
        END IF;

        -- (c) 既存サブタスクへのコメント追記・更新（初回完了/初回承認以外）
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

    -- (3) 親タスク完了検出：顧問＋タスク関係者へ通知
    IF NEW.status = 'done' AND OLD.status IS DISTINCT FROM 'done' THEN
      v_body := CASE
        WHEN btrim(COALESCE(NEW.submission_note, '')) <> '' THEN '提出：' || left(btrim(NEW.submission_note), 70)
        ELSE COALESCE(NULLIF(NEW.category, ''), '')
      END;
      v_recipients := public.admin_task_stakeholder_ids(NEW, true, NULL);
      FOREACH v_uid IN ARRAY v_recipients LOOP
        PERFORM public.emit_activity_notification(
          'user', v_uid,
          '✅ ' || v_actor || 'さんが事務タスクを完了：「' || NEW.title || '」',
          v_body,
          'adminTasks', '', NEW.id
        );
      END LOOP;
    END IF;

    -- (4) 親タスク顧問確認検出：完了者＋タスク関係者（顧問含む・本人除外）へ通知
    IF NEW.verified_at IS NOT NULL AND OLD.verified_at IS NULL THEN
      v_body := CASE
        WHEN btrim(COALESCE(NEW.advisor_comment, '')) <> '' THEN '顧問が確認・承認しました（コメントあり）'
        ELSE '顧問が確認・承認しました'
      END;
      v_recipients := public.admin_task_stakeholder_ids(NEW, true, NEW.completed_by);
      FOREACH v_uid IN ARRAY v_recipients LOOP
        PERFORM public.emit_activity_notification(
          'user', v_uid,
          '👀 ' || v_actor || 'さんがタスクを確認・承認：「' || NEW.title || '」',
          v_body,
          'adminTasks', 'comments', NEW.id
        );
      END LOOP;
    END IF;

    -- (5) 親タスクの提出コメント／顧問コメントの追記・更新（初回完了・初回承認以外）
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

DROP TRIGGER IF EXISTS trg_notify_on_admin_tasks_change ON public.admin_tasks;
CREATE TRIGGER trg_notify_on_admin_tasks_change
AFTER INSERT OR UPDATE ON public.admin_tasks
FOR EACH ROW EXECUTE FUNCTION public.notify_on_admin_tasks_change();

NOTIFY pgrst, 'reload schema';
