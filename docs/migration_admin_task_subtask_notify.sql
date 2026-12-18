-- ============================================================================
-- ChoirLog Migration v20.23: 事務タスク＆サブタスク完了時の顧問通知
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-18（冪等実行可能）
-- ============================================================================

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
  v_was_done boolean;
  v_old_subs jsonb;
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
    -- サブタスク完了検出：新たに done=true になったサブタスクごとに顧問へ通知
    IF NEW.subtasks IS DISTINCT FROM OLD.subtasks
       AND jsonb_typeof(COALESCE(NEW.subtasks, '[]'::jsonb)) = 'array' THEN
      v_old_subs := CASE
        WHEN jsonb_typeof(OLD.subtasks) = 'array' THEN OLD.subtasks
        ELSE '[]'::jsonb
      END;

      FOR v_sub IN SELECT elem FROM jsonb_array_elements(NEW.subtasks) AS elem
      LOOP
        IF COALESCE((v_sub ->> 'done')::boolean, false) THEN
          v_sub_id := COALESCE(NULLIF(btrim(v_sub ->> 'id'), ''), '');
          v_sub_title := COALESCE(NULLIF(btrim(v_sub ->> 'title'), ''), 'サブタスク');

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
            PERFORM public.emit_activity_notification(
              'advisor', NULL,
              '☑️ ' || v_actor || 'さんがサブタスクを完了：「' || v_sub_title || '」',
              'タスク：' || NEW.title
                || CASE WHEN btrim(COALESCE(NEW.category, '')) <> '' THEN '（' || NEW.category || '）' ELSE '' END,
              'adminTasks', '', NEW.id
            );
          END IF;
        END IF;
      END LOOP;
    END IF;

    -- 親タスク完了検出：顧問を含む全承認メンバーへ通知
    IF NEW.status = 'done' AND OLD.status IS DISTINCT FROM 'done' THEN
      PERFORM public.emit_activity_notification(
        'all', NULL,
        '✅ ' || v_actor || 'さんが事務タスクを完了：「' || NEW.title || '」',
        COALESCE(NULLIF(NEW.category, ''), ''),
        'adminTasks', '', NEW.id
      );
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
