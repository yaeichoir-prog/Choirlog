-- ============================================================================
-- ChoirLog Migration v20.25: 事務タスク完了・承認通知を関係者全員へ配信
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-18（冪等実行可能）
-- 内容:
--   1. emit_activity_notification の90秒重複抑止に target_role / target_user_id を追加
--   2. admin_task_stakeholder_ids ヘルパー追加（親担当・サブタスク担当・作成者・顧問を重複排除）
--   3. notify_on_admin_tasks_change 更新（親/サブタスク完了・顧問確認時に関係者全員へ通知）
-- ============================================================================

-- 1. 共通活動通知ヘルパー（宛先ごとに重複抑止するよう修正）
CREATE OR REPLACE FUNCTION public.emit_activity_notification(
  p_target_role text,
  p_target_user_id uuid,
  p_title text,
  p_body text,
  p_target_page text,
  p_sub_tab text DEFAULT '',
  p_target_id text DEFAULT ''
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_role text := COALESCE(NULLIF(p_target_role, ''), 'all');
  v_label text := to_char(now() AT TIME ZONE 'Asia/Tokyo', 'FMMM/FMDD HH24:MI');
  v_read jsonb := CASE WHEN v_actor IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(v_actor::text) END;
BEGIN
  IF p_title IS NULL OR btrim(p_title) = '' THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.notifications n
    WHERE n.target_role = v_role
      AND n.target_user_id IS NOT DISTINCT FROM p_target_user_id
      AND n.target_page = COALESCE(p_target_page, 'today')
      AND n.target_id = COALESCE(p_target_id, '')
      AND n.title = left(p_title, 120)
      AND n.created_at > now() - interval '90 seconds'
  ) THEN
    RETURN;
  END IF;

  INSERT INTO public.notifications (
    id, target_role, target_user_id, title, body, target_page, sub_tab, target_id, read_by, time_label
  )
  VALUES (
    gen_random_uuid()::text,
    v_role,
    p_target_user_id,
    left(p_title, 120),
    left(COALESCE(p_body, ''), 120),
    COALESCE(NULLIF(p_target_page, ''), 'today'),
    COALESCE(p_sub_tab, ''),
    COALESCE(p_target_id, ''),
    v_read,
    v_label
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.emit_activity_notification(text, uuid, text, text, text, text, text) FROM PUBLIC, anon, authenticated;

-- 2. 事務タスク関係者UUID抽出ヘルパー（親担当・サブタスク担当・作成者・任意で顧問・操作者本人除外）
CREATE OR REPLACE FUNCTION public.admin_task_stakeholder_ids(
  p_task public.admin_tasks,
  p_include_advisors boolean DEFAULT true,
  p_extra_user_id uuid DEFAULT NULL
)
RETURNS uuid[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_result uuid[];
BEGIN
  WITH raw_ids AS (
    -- 作成者
    SELECT p_task.created_by AS uid WHERE p_task.created_by IS NOT NULL
    UNION
    -- 追加指定（完了者など）
    SELECT p_extra_user_id AS uid WHERE p_extra_user_id IS NOT NULL
    UNION
    -- 親タスク担当者（assignee_ids）
    SELECT btrim(elem)::uuid AS uid
    FROM jsonb_array_elements_text(
      CASE WHEN jsonb_typeof(p_task.assignee_ids) = 'array' THEN p_task.assignee_ids ELSE '[]'::jsonb END
    ) AS elem
    WHERE btrim(elem) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    UNION
    -- サブタスク単体担当（assignee_id）
    SELECT btrim(st ->> 'assignee_id')::uuid AS uid
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(p_task.subtasks) = 'array' THEN p_task.subtasks ELSE '[]'::jsonb END
    ) AS st
    WHERE btrim(COALESCE(st ->> 'assignee_id', '')) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    UNION
    -- サブタスク複数担当（assignee_ids）
    SELECT btrim(elem)::uuid AS uid
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(p_task.subtasks) = 'array' THEN p_task.subtasks ELSE '[]'::jsonb END
    ) AS st,
    LATERAL jsonb_array_elements_text(
      CASE WHEN jsonb_typeof(st -> 'assignee_ids') = 'array' THEN st -> 'assignee_ids' ELSE '[]'::jsonb END
    ) AS elem
    WHERE btrim(elem) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    UNION
    -- 顧問（完了通知時など）
    SELECT p.id AS uid
    FROM public.profiles p
    WHERE p_include_advisors
      AND p.is_approved = true
      AND p.role = 'advisor'
  )
  SELECT COALESCE(array_agg(DISTINCT r.uid), ARRAY[]::uuid[])
  INTO v_result
  FROM raw_ids r
  JOIN public.profiles p ON p.id = r.uid AND p.is_approved = true
  WHERE v_actor IS NULL OR r.uid <> v_actor;

  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_task_stakeholder_ids(public.admin_tasks, boolean, uuid) FROM PUBLIC, anon, authenticated;

-- 3. 事務タスク通知トリガー更新（完了・承認をタスク関係者全員へ配信）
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
  v_recipients uuid[];
  v_uid uuid;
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

        -- (a) 新たに完了したサブタスク → 顧問＋タスク関係者へ通知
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
        END IF;

        -- (b) 新たに顧問確認されたサブタスク → 完了者＋タスク関係者へ通知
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

    -- 親タスク完了検出：顧問＋タスク関係者へ通知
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

    -- 親タスク顧問確認検出：完了者＋タスク関係者へ通知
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

DROP TRIGGER IF EXISTS trg_notify_on_admin_tasks_change ON public.admin_tasks;
CREATE TRIGGER trg_notify_on_admin_tasks_change
AFTER INSERT OR UPDATE ON public.admin_tasks
FOR EACH ROW EXECUTE FUNCTION public.notify_on_admin_tasks_change();

NOTIFY pgrst, 'reload schema';
