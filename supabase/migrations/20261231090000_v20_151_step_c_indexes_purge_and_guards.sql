-- ============================================================================
-- ChoirLog Migration v20.151 (Step C):
--   1. パフォーマンスインデックス追加（14本・すべて冪等 / テーブル存在確認付き）
--   2. public.cleanup_old_operational_logs() 拡張（notifications 180日超・security_audit_logs 365日超 自動パージ）
--   3. 全通知トリガー関数の EXCEPTION WHEN OTHERS ベストエフォート保護 & search_path = public, pg_temp 統一
--   4. 全 public ユーザー定義関数への SET search_path = public, pg_temp 統一
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-31（再実行・冪等実行可能）
-- ============================================================================

-- ============================================================================
-- 1. 不足パフォーマンスインデックス追加
-- ============================================================================
DO $$
BEGIN
  IF to_regclass('public.push_delivery_logs') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_push_delivery_logs_created_at
      ON public.push_delivery_logs (created_at);
  END IF;

  IF to_regclass('public.notifications') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_notifications_dedup_created
      ON public.notifications (target_page, target_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_notifications_created_at
      ON public.notifications (created_at);
  END IF;

  IF to_regclass('public.security_audit_logs') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_security_audit_logs_actor_created
      ON public.security_audit_logs (actor_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_security_audit_logs_action_created
      ON public.security_audit_logs (action, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_security_audit_logs_created_at
      ON public.security_audit_logs (created_at);
  END IF;

  IF to_regclass('public.admin_tasks') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_admin_tasks_created_at
      ON public.admin_tasks (created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_admin_tasks_assignee_ids_gin
      ON public.admin_tasks USING gin (assignee_ids);
  END IF;

  IF to_regclass('public.tasks') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_tasks_song_review_status_measure
      ON public.tasks (song_id, review_status, status, measure_sort);
  END IF;

  IF to_regclass('public.memos') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_memos_unprocessed_task
      ON public.memos (song_id, created_at DESC)
      WHERE is_processed_to_task = false
        AND status IS DISTINCT FROM 'deleted'
        AND scope NOT IN ('personal', 'advisor_only');
  END IF;

  IF to_regclass('public.accounting_transactions') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_accounting_tx_book_pending_reimb
      ON public.accounting_transactions (book_id, reimbursement_status)
      WHERE reimbursement_status = 'pending';
  END IF;

  IF to_regclass('public.advisor_collections') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_advisor_collections_linked_tx
      ON public.advisor_collections (linked_accounting_tx_id)
      WHERE linked_accounting_tx_id IS NOT NULL;
  END IF;

  IF to_regclass('public.advisor_documents') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_advisor_documents_linked_tx
      ON public.advisor_documents (linked_accounting_tx_id)
      WHERE linked_accounting_tx_id IS NOT NULL;
  END IF;

  IF to_regclass('public.advisor_messages') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_advisor_messages_created_at
      ON public.advisor_messages (created_at DESC);
  END IF;
END $$;

-- ============================================================================
-- 2. cleanup_old_operational_logs() 拡張（自動パージ）
-- ============================================================================
CREATE OR REPLACE FUNCTION public.cleanup_old_operational_logs()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_muse_del integer := 0;
  v_push_del integer := 0;
  v_lock_del integer := 0;
  v_notif_del integer := 0;
  v_audit_del integer := 0;
BEGIN
  IF to_regclass('public.muse_api_logs') IS NOT NULL THEN
    DELETE FROM public.muse_api_logs WHERE created_at < now() - interval '30 days';
    GET DIAGNOSTICS v_muse_del = ROW_COUNT;
  END IF;

  IF to_regclass('public.push_delivery_logs') IS NOT NULL THEN
    DELETE FROM public.push_delivery_logs WHERE created_at < now() - interval '30 days';
    GET DIAGNOSTICS v_push_del = ROW_COUNT;
  END IF;

  IF to_regclass('public.passcode_attempt_locks') IS NOT NULL THEN
    DELETE FROM public.passcode_attempt_locks WHERE updated_at < now() - interval '7 days';
    GET DIAGNOSTICS v_lock_del = ROW_COUNT;
  END IF;

  IF to_regclass('public.notifications') IS NOT NULL THEN
    DELETE FROM public.notifications WHERE created_at < now() - interval '180 days';
    GET DIAGNOSTICS v_notif_del = ROW_COUNT;
    IF to_regclass('public.notification_reads') IS NOT NULL THEN
      DELETE FROM public.notification_reads nr
      WHERE NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n.id = nr.notification_id);
    END IF;
  END IF;

  IF to_regclass('public.security_audit_logs') IS NOT NULL THEN
    DELETE FROM public.security_audit_logs WHERE created_at < now() - interval '365 days';
    GET DIAGNOSTICS v_audit_del = ROW_COUNT;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'deleted_muse_logs', v_muse_del,
    'deleted_push_logs', v_push_del,
    'deleted_locks', v_lock_del,
    'deleted_notifications', v_notif_del,
    'deleted_audit_logs', v_audit_del
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.cleanup_old_operational_logs() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_old_operational_logs() TO service_role;

-- ============================================================================
-- 3. 全通知トリガー関数の EXCEPTION WHEN OTHERS ベストエフォート保護
-- ============================================================================

-- 3-1. daily_plans 更新通知
CREATE OR REPLACE FUNCTION public.notify_on_daily_plans_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_actor text;
  v_date_lbl text;
BEGIN
  BEGIN
    v_actor := public.actor_display_name();
    v_date_lbl := to_char(NEW.date, 'FMMM/FMDD');

    IF TG_OP = 'UPDATE' AND NEW.actual_log IS DISTINCT FROM OLD.actual_log AND btrim(COALESCE(NEW.actual_log, '')) <> '' THEN
      PERFORM public.emit_activity_notification(
        'all', NULL,
        '📖 ' || v_actor || 'さんが練習日誌を記入しました（' || v_date_lbl || '）',
        left(NEW.actual_log, 80),
        'diary', 'diary', NEW.date::text
      );
    END IF;

    IF TG_OP = 'UPDATE' AND NEW.part_plans IS DISTINCT FROM OLD.part_plans THEN
      PERFORM public.emit_activity_notification(
        'all', NULL,
        '🎵 ' || v_actor || 'さんがパート練習を更新しました（' || v_date_lbl || '）',
        COALESCE(NULLIF(NEW.part_practice_note, ''), v_date_lbl || 'のパート練習メニュー'),
        'today', 'part', NEW.date::text
      );
    END IF;

    IF TG_OP = 'UPDATE' AND NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved' THEN
      PERFORM public.emit_activity_notification(
        'all', NULL,
        '✅ 練習計画が承認されました（' || v_date_lbl || '）',
        COALESCE(NULLIF(NEW.goal, ''), v_date_lbl || 'の練習計画を確認してください'),
        'today', 'plan', NEW.date::text
      );
    ELSIF TG_OP = 'INSERT'
       OR NEW.timetable IS DISTINCT FROM OLD.timetable
       OR NEW.goal IS DISTINCT FROM OLD.goal
       OR NEW.status IS DISTINCT FROM OLD.status THEN
      IF NOT (TG_OP = 'INSERT' AND btrim(COALESCE(NEW.goal, '')) = '' AND NEW.timetable = '[]'::jsonb AND btrim(COALESCE(NEW.actual_log, '')) <> '') THEN
        PERFORM public.emit_activity_notification(
          'all', NULL,
          '📝 ' || v_actor || 'さんが練習計画を' || CASE WHEN TG_OP = 'INSERT' THEN '作成' ELSE '更新' END || 'しました（' || v_date_lbl || '）',
          COALESCE(NULLIF(NEW.goal, ''), v_date_lbl || 'の練習予定'),
          'today', 'plan', NEW.date::text
        );
      ELSIF TG_OP = 'INSERT' AND btrim(COALESCE(NEW.actual_log, '')) <> '' THEN
        PERFORM public.emit_activity_notification(
          'all', NULL,
          '📖 ' || v_actor || 'さんが練習日誌を記入しました（' || v_date_lbl || '）',
          left(NEW.actual_log, 80),
          'diary', 'diary', NEW.date::text
        );
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING '[%] notification failed (ignored): %', TG_NAME, SQLERRM;
  END;

  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.notify_on_daily_plans_change() FROM PUBLIC, anon, authenticated;

-- 3-2. exercises 更新通知
CREATE OR REPLACE FUNCTION public.notify_on_exercises_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_actor text;
  v_date_lbl text;
BEGIN
  BEGIN
    v_actor := public.actor_display_name();
    v_date_lbl := to_char(NEW.date, 'FMMM/FMDD');

    IF TG_OP = 'INSERT' OR NEW.items IS DISTINCT FROM OLD.items OR NEW.status IS DISTINCT FROM OLD.status THEN
      PERFORM public.emit_activity_notification(
        'all', NULL,
        '🤸 ' || v_actor || 'さんが発声メニューを' || CASE WHEN TG_OP = 'INSERT' THEN '作成' ELSE '更新' END || 'しました（' || v_date_lbl || '）',
        v_date_lbl || 'の発声メニュー（' || COALESCE(jsonb_array_length(NEW.items), 0)::text || '項目）',
        'today', 'exercise', NEW.date::text
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING '[%] notification failed (ignored): %', TG_NAME, SQLERRM;
  END;

  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.notify_on_exercises_change() FROM PUBLIC, anon, authenticated;

-- 3-3. choir_events 更新通知
CREATE OR REPLACE FUNCTION public.notify_on_choir_events_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_actor text;
  v_old_cnt int;
  v_new_cnt int;
BEGIN
  BEGIN
    v_actor := public.actor_display_name();
    v_old_cnt := CASE WHEN TG_OP = 'UPDATE' THEN COALESCE(jsonb_array_length(OLD.schedule_files), 0) ELSE 0 END;
    v_new_cnt := COALESCE(jsonb_array_length(NEW.schedule_files), 0);

    IF TG_OP = 'UPDATE' AND v_new_cnt > v_old_cnt THEN
      PERFORM public.emit_activity_notification(
        'all', NULL,
        '📎 ' || v_actor || 'さんが「' || NEW.name || '」に予定表を追加しました',
        COALESCE(NEW.schedule_files -> (v_new_cnt - 1) ->> 'name', '予定表ファイル'),
        'events', '', NEW.id
      );
    ELSIF TG_OP = 'INSERT'
       OR NEW.name IS DISTINCT FROM OLD.name
       OR NEW.date IS DISTINCT FROM OLD.date
       OR NEW.venue IS DISTINCT FROM OLD.venue
       OR NEW.note IS DISTINCT FROM OLD.note
       OR NEW.stages IS DISTINCT FROM OLD.stages
       OR NEW.song_ids IS DISTINCT FROM OLD.song_ids
       OR NEW.schedule_url IS DISTINCT FROM OLD.schedule_url
       OR NEW.schedule_files IS DISTINCT FROM OLD.schedule_files THEN
      PERFORM public.emit_activity_notification(
        'all', NULL,
        '🎤 ' || v_actor || 'さんが本番「' || NEW.name || '」を' || CASE WHEN TG_OP = 'INSERT' THEN '登録' ELSE '更新' END || 'しました',
        to_char(NEW.date, 'YYYY/MM/DD') || CASE WHEN btrim(COALESCE(NEW.venue, '')) <> '' THEN '・' || NEW.venue ELSE '' END,
        'events', '', NEW.id
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING '[%] notification failed (ignored): %', TG_NAME, SQLERRM;
  END;

  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.notify_on_choir_events_change() FROM PUBLIC, anon, authenticated;

-- 3-4. milestones 更新通知
CREATE OR REPLACE FUNCTION public.notify_on_milestones_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_actor text;
  v_song_title text;
BEGIN
  BEGIN
    v_actor := public.actor_display_name();
    SELECT s.title INTO v_song_title FROM public.songs s WHERE s.id = NEW.song_id;

    IF TG_OP = 'INSERT' THEN
      PERFORM public.emit_activity_notification(
        'all', NULL,
        '🚩 ' || v_actor || 'さんがマイルストーンを追加：「' || NEW.title || '」',
        COALESCE(v_song_title, ''),
        'songs', 'milestones', COALESCE(NEW.song_id, '')
      );
    ELSIF TG_OP = 'UPDATE' AND NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed' THEN
      PERFORM public.emit_activity_notification(
        'all', NULL,
        '🎉 マイルストーン達成：「' || NEW.title || '」',
        COALESCE(v_song_title, ''),
        'songs', 'milestones', COALESCE(NEW.song_id, '')
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING '[%] notification failed (ignored): %', TG_NAME, SQLERRM;
  END;

  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.notify_on_milestones_change() FROM PUBLIC, anon, authenticated;

-- 3-5. advisor_messages 相談通知
CREATE OR REPLACE FUNCTION public.notify_on_advisor_messages_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_author text;
  v_cat text;
  v_title text;
  v_body text;
BEGIN
  BEGIN
    SELECT COALESCE(
      (SELECT NULLIF(btrim(p.nickname), '') FROM public.profiles p WHERE p.id = NEW.author_id),
      NULLIF(btrim(NEW.author_name), ''),
      '部員'
    ) INTO v_author;

    v_cat := COALESCE(NULLIF(btrim(NEW.category), ''), '個別相談');
    v_title := '💬 顧問BOX：' || v_author || 'さんから相談（' || v_cat || '）';
    v_body := left(COALESCE(NEW.body, ''), 80);

    PERFORM public.emit_activity_notification(
      'advisor',
      NULL,
      v_title,
      v_body,
      'advisorBox',
      '',
      COALESCE(NEW.id, '')
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING '[%] notification failed (ignored): %', TG_NAME, SQLERRM;
  END;

  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.notify_on_advisor_messages_insert() FROM PUBLIC, anon, authenticated;

-- 3-6. absences 欠席連絡通知（STATEMENTトリガー・1通まとめ）
CREATE OR REPLACE FUNCTION public.notify_on_absences_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  rec record;
  v_cnt integer;
  v_date_lbl text;
  v_title text;
  v_tid text;
BEGIN
  BEGIN
    FOR rec IN
      SELECT
        COALESCE(NULLIF(btrim(member_name), ''), '部員') AS member_name,
        COALESCE(NULLIF(btrim(absence_type), ''), '欠席') AS absence_type,
        array_agg(DISTINCT target_date ORDER BY target_date) AS dates,
        COALESCE(MAX(NULLIF(btrim(note), '')), '') AS note
      FROM new_rows
      GROUP BY 1, 2
    LOOP
      v_cnt := COALESCE(array_length(rec.dates, 1), 0);
      IF v_cnt = 0 THEN
        CONTINUE;
      END IF;

      IF v_cnt = 1 THEN
        v_date_lbl := to_char(rec.dates[1], 'FMMM/FMDD');
        v_tid := rec.dates[1]::text;
      ELSIF v_cnt <= 3 THEN
        SELECT string_agg(to_char(d, 'FMMM/FMDD'), '・' ORDER BY d)
        INTO v_date_lbl
        FROM unnest(rec.dates) AS d;
        v_date_lbl := v_date_lbl || '・計' || v_cnt::text || '日';
        v_tid := rec.dates[1]::text || ':' || v_cnt::text;
      ELSE
        SELECT string_agg(to_char(d, 'FMMM/FMDD'), '・' ORDER BY d)
        INTO v_date_lbl
        FROM unnest(rec.dates[1:3]) AS d;
        v_date_lbl := v_date_lbl || ' ほか計' || v_cnt::text || '日';
        v_tid := rec.dates[1]::text || ':' || v_cnt::text;
      END IF;

      v_title := '🗓️ ' || rec.member_name || 'さんが' || rec.absence_type || '連絡（' || v_date_lbl || '）';

      PERFORM public.emit_activity_notification(
        'all',
        NULL,
        v_title,
        rec.note,
        'absence',
        '',
        v_tid
      );
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING '[%] notification failed (ignored): %', TG_NAME, SQLERRM;
  END;

  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.notify_on_absences_insert() FROM PUBLIC, anon, authenticated;

-- 3-7. admin_tasks 通知（v20.134関係者絞り込み維持＋例外保護）
CREATE OR REPLACE FUNCTION public.notify_on_admin_tasks_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_actor text;
  v_actor_uid uuid;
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
  BEGIN
    IF COALESCE(NEW.advisor_only, false) THEN
      RETURN NEW;
    END IF;

    v_actor := public.actor_display_name();
    v_actor_uid := (SELECT auth.uid());

    IF TG_OP = 'INSERT' THEN
      v_recipients := public.admin_task_stakeholder_ids(NEW, false, NULL);
      IF COALESCE(array_length(v_recipients, 1), 0) = 0 THEN
        SELECT COALESCE(array_agg(DISTINCT p.id), ARRAY[]::uuid[])
        INTO v_recipients
        FROM public.profiles p
        WHERE p.is_approved = TRUE
          AND COALESCE(p.member_status, 'active'::text) <> 'retired'::text
          AND p.id IS DISTINCT FROM v_actor_uid
          AND (
            p.role IN ('advisor'::text, 'trainer'::text, 'conductor'::text)
            OR (p.role = 'accompanist'::text AND p.cohort IS NULL)
            OR (jsonb_typeof(p.sub_roles) = 'array' AND p.sub_roles ?| ARRAY['president'::text, 'vicePresident'::text])
          );
      END IF;
      FOREACH v_uid IN ARRAY v_recipients LOOP
        PERFORM public.emit_activity_notification(
          'user', v_uid,
          '📋 ' || v_actor || 'さんが事務タスクを追加：「' || NEW.title || '」',
          COALESCE(NULLIF(NEW.category, ''), left(COALESCE(NEW.description, ''), 60)),
          'adminTasks', '', NEW.id
        );
      END LOOP;
      RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' THEN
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

      IF NEW.subtasks IS DISTINCT FROM OLD.subtasks
         AND jsonb_typeof(COALESCE(NEW.subtasks, '[]'::jsonb)) = 'array' THEN
        v_old_subs := CASE
          WHEN jsonb_typeof(OLD.subtasks) = 'array' THEN OLD.subtasks
          ELSE '[]'::jsonb
        END;

        FOR v_sub IN SELECT elem FROM jsonb_array_elements(NEW.subtasks) AS elem
        LOOP
          IF lower(COALESCE(v_sub ->> 'advisor_only', '')) IN ('true', 't', '1') THEN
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
            'adminTasks', 'comments', NEW.id
          );
        END LOOP;
      END IF;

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
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING '[%] notification failed (ignored): %', TG_NAME, SQLERRM;
  END;

  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.notify_on_admin_tasks_change() FROM PUBLIC, anon, authenticated;

-- 3-8. muse_suggestions 承認待ち通知
CREATE OR REPLACE FUNCTION public.notify_on_muse_suggestions_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_cnt integer;
  v_tid text;
BEGIN
  BEGIN
    SELECT count(*) INTO v_cnt
    FROM new_rows
    WHERE status = 'pending_review'::text;

    IF COALESCE(v_cnt, 0) <= 0 THEN
      RETURN NULL;
    END IF;

    v_tid := 'muse:' || to_char(now() AT TIME ZONE 'Asia/Tokyo', 'YYYYMMDDHH24MI');
    PERFORM public.emit_activity_notification(
      'advisor',
      NULL,
      '🤖 Muse仕分けの顧問承認待ち（' || v_cnt::text || '件）',
      'Muse連携画面から内容を確認して承認・課題化してください',
      'muse',
      'review',
      v_tid
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING '[%] notification failed (ignored): %', TG_NAME, SQLERRM;
  END;

  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.notify_on_muse_suggestions_insert() FROM PUBLIC, anon, authenticated;

-- 3-9. tasks AI仕分け承認待ち通知
CREATE OR REPLACE FUNCTION public.notify_on_pending_ai_tasks_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_cnt integer;
  v_tid text;
BEGIN
  BEGIN
    SELECT count(*) INTO v_cnt
    FROM new_rows
    WHERE review_status = 'pending_review'::text;

    IF COALESCE(v_cnt, 0) <= 0 THEN
      RETURN NULL;
    END IF;

    v_tid := 'aitasks:' || to_char(now() AT TIME ZONE 'Asia/Tokyo', 'YYYYMMDDHH24MI');
    PERFORM public.emit_activity_notification(
      'advisor',
      NULL,
      '🤖 AI課題仕分けの顧問承認待ち（' || v_cnt::text || '件）',
      '課題・マイルストーン整理画面から内容を確認して承認してください',
      'tasks',
      'review',
      v_tid
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING '[%] notification failed (ignored): %', TG_NAME, SQLERRM;
  END;

  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.notify_on_pending_ai_tasks_insert() FROM PUBLIC, anon, authenticated;

-- 3-10. milestone_drafts 夜間AI提案通知（見送りUndo再通知抑止維持＋例外保護）
CREATE OR REPLACE FUNCTION public.notify_on_milestone_drafts_pending()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_song_title text;
  v_cnt integer;
BEGIN
  BEGIN
    IF NEW.status <> 'pending'::text THEN
      RETURN NEW;
    END IF;
    IF TG_OP = 'UPDATE'
       AND NEW.generated_at IS NOT DISTINCT FROM OLD.generated_at THEN
      RETURN NEW;
    END IF;

    v_cnt := CASE WHEN jsonb_typeof(NEW.proposals) = 'array' THEN jsonb_array_length(NEW.proposals) ELSE 0 END;
    IF v_cnt <= 0 THEN
      RETURN NEW;
    END IF;

    SELECT COALESCE(NULLIF(btrim(s.title), ''), '') INTO v_song_title
    FROM public.songs s
    WHERE s.id = NEW.song_id;

    PERFORM public.emit_activity_notification(
      'advisor',
      NULL,
      '🌙 AIマイルストーン提案（' || COALESCE(NULLIF(v_song_title, ''), '曲') || '・' || v_cnt::text || '案）',
      COALESCE(NULLIF(left(COALESCE(NEW.progress_summary, ''), 80), ''), '内容を確認して採用・見送りを選んでください'),
      'tasks',
      '',
      COALESCE(NEW.song_id, '')
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING '[%] notification failed (ignored): %', TG_NAME, SQLERRM;
  END;

  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.notify_on_milestone_drafts_pending() FROM PUBLIC, anon, authenticated;

-- 3-11. muse_requests テンプレ更新提案完了通知
CREATE OR REPLACE FUNCTION public.notify_on_muse_template_proposal_ready()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_title text;
BEGIN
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
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING '[%] notification failed (ignored): %', TG_NAME, SQLERRM;
  END;

  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.notify_on_muse_template_proposal_ready() FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 4. 全 public ユーザー定義関数へ SET search_path = public, pg_temp を統一適用
-- ============================================================================
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND NOT EXISTS (
        SELECT 1 FROM pg_depend d
        WHERE d.objid = p.oid AND d.deptype = 'e'
      )
      AND (
        p.proconfig IS NULL
        OR NOT EXISTS (
          SELECT 1 FROM unnest(p.proconfig) cfg
          WHERE cfg LIKE 'search_path=%pg_temp%'
        )
      )
  LOOP
    BEGIN
      EXECUTE format('ALTER FUNCTION public.%I(%s) SET search_path = public, pg_temp', r.proname, r.args);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING '[v20_151] search_path update skipped for %.%: %', r.proname, r.args, SQLERRM;
    END;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
