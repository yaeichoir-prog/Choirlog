-- ============================================================================
-- ChoirLog Migration v20.24: 事務タスク 提出フォーム＋顧問確認（既読・承認）
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-18（冪等実行可能）
-- ============================================================================

-- 1. admin_tasks に提出フォーム設定・提出内容・顧問確認カラムを追加
ALTER TABLE public.admin_tasks
  ADD COLUMN IF NOT EXISTS require_submission boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS submission_prompt text NOT NULL DEFAULT ''::text,
  ADD COLUMN IF NOT EXISTS submission_note text NOT NULL DEFAULT ''::text,
  ADD COLUMN IF NOT EXISTS submission_url text NOT NULL DEFAULT ''::text,
  ADD COLUMN IF NOT EXISTS verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verified_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS advisor_comment text NOT NULL DEFAULT ''::text;

-- 2. 顧問確認カラムの不正書き換えガード（顧問・トレーナー・伴奏者のみ変更可）
CREATE OR REPLACE FUNCTION public.guard_admin_tasks_verification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_is_staff boolean := public.has_role(ARRAY['advisor'::text, 'trainer'::text, 'accompanist'::text]);
BEGIN
  IF NOT v_is_staff THEN
    IF NEW.status = 'open' AND OLD.status IS DISTINCT FROM 'open' THEN
      -- 未完了に戻す場合のみ確認状態をクリア許可
      NEW.verified_by := NULL;
      NEW.verified_at := NULL;
      NEW.advisor_comment := '';
    ELSE
      NEW.verified_by := OLD.verified_by;
      NEW.verified_at := OLD.verified_at;
      NEW.advisor_comment := OLD.advisor_comment;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_admin_tasks_verification() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_admin_tasks_verification ON public.admin_tasks;
CREATE TRIGGER trg_guard_admin_tasks_verification
BEFORE UPDATE ON public.admin_tasks
FOR EACH ROW EXECUTE FUNCTION public.guard_admin_tasks_verification();

-- 3. 通知トリガー更新（完了・提出時の顧問通知 ＋ 顧問確認・承認時の完了者通知）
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
  v_was_done boolean;
  v_was_verified boolean;
  v_old_subs jsonb;
  v_body text;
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
    -- サブタスク変更検出（完了／顧問確認）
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

        -- (a) 新たに完了したサブタスク → 顧問へ通知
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
            v_body := 'タスク：' || NEW.title
              || CASE WHEN v_sub_note <> '' THEN ' ／ 提出：' || left(v_sub_note, 60) ELSE '' END;
            PERFORM public.emit_activity_notification(
              'advisor', NULL,
              '☑️ ' || v_actor || 'さんがサブタスクを完了：「' || v_sub_title || '」',
              v_body,
              'adminTasks', '', NEW.id
            );
          END IF;
        END IF;

        -- (b) 新たに顧問確認されたサブタスク → 完了者（なければ全体）へ通知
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
            PERFORM public.emit_activity_notification(
              CASE WHEN v_sub_done_by_uuid IS NOT NULL THEN 'user' ELSE 'all' END,
              v_sub_done_by_uuid,
              '👀 ' || v_actor || 'さんが確認・承認：「' || v_sub_title || '」',
              v_body,
              'adminTasks', '', NEW.id
            );
          END IF;
        END IF;
      END LOOP;
    END IF;

    -- 親タスク完了検出：顧問を含む全承認メンバーへ通知
    IF NEW.status = 'done' AND OLD.status IS DISTINCT FROM 'done' THEN
      v_body := CASE
        WHEN btrim(COALESCE(NEW.submission_note, '')) <> '' THEN '提出：' || left(btrim(NEW.submission_note), 70)
        ELSE COALESCE(NULLIF(NEW.category, ''), '')
      END;
      PERFORM public.emit_activity_notification(
        'all', NULL,
        '✅ ' || v_actor || 'さんが事務タスクを完了：「' || NEW.title || '」',
        v_body,
        'adminTasks', '', NEW.id
      );
    END IF;

    -- 親タスク顧問確認検出：完了者（なければ全体）へ通知
    IF NEW.verified_at IS NOT NULL AND OLD.verified_at IS NULL THEN
      v_body := CASE
        WHEN btrim(COALESCE(NEW.advisor_comment, '')) <> '' THEN '💬 ' || left(btrim(NEW.advisor_comment), 70)
        ELSE '顧問が確認・承認しました'
      END;
      PERFORM public.emit_activity_notification(
        CASE WHEN NEW.completed_by IS NOT NULL THEN 'user' ELSE 'all' END,
        NEW.completed_by,
        '👀 ' || v_actor || 'さんがタスクを確認・承認：「' || NEW.title || '」',
        v_body,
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

NOTIFY pgrst, 'reload schema';
