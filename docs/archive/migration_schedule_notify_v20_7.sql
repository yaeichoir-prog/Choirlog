-- ChoirLog v20.7: 本番予定表ファイル提出（Storage + choir_events拡張）＆ 活動通知トリガー＋該当箇所ジャンプ
-- Supabase SQL Editor で実行（再実行可）

-- 1. choir_events に予定表ファイル配列・外部URLを追加
ALTER TABLE public.choir_events
  ADD COLUMN IF NOT EXISTS schedule_files jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS schedule_url text NOT NULL DEFAULT ''::text;

-- 2. notifications に遷移先個別ID（日付・本番ID・曲ID・タスクID等）を追加
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS target_id text NOT NULL DEFAULT ''::text;

-- 3. Supabase Storage バケット（本番予定表の画像・PDF提出用）
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'event-schedules',
  'event-schedules',
  true,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS event_schedules_select ON storage.objects;
CREATE POLICY event_schedules_select ON storage.objects
  FOR SELECT TO public
  USING (bucket_id = 'event-schedules');

DROP POLICY IF EXISTS event_schedules_insert ON storage.objects;
CREATE POLICY event_schedules_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'event-schedules' AND public.is_approved_member());

DROP POLICY IF EXISTS event_schedules_delete ON storage.objects;
CREATE POLICY event_schedules_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'event-schedules'
    AND (
      public.has_role(ARRAY['advisor'::text, 'trainer'::text, 'accompanist'::text])
      OR owner = (SELECT auth.uid())
    )
  );

-- 4. 承認済みメンバー（生徒含む）が本番へ予定表ファイルを追記できる安全RPC
CREATE OR REPLACE FUNCTION public.append_event_schedule_file(p_event_id text, p_file jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_next jsonb;
BEGIN
  IF NOT public.is_approved_member() THEN
    RAISE EXCEPTION 'not allowed';
  END IF;
  IF p_event_id IS NULL OR btrim(p_event_id) = '' OR p_file IS NULL OR jsonb_typeof(p_file) <> 'object' THEN
    RAISE EXCEPTION 'invalid payload';
  END IF;

  UPDATE public.choir_events
  SET schedule_files = COALESCE(schedule_files, '[]'::jsonb) || jsonb_build_array(p_file),
      updated_at = now()
  WHERE id = p_event_id
  RETURNING schedule_files INTO v_next;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'event not found';
  END IF;
  RETURN v_next;
END;
$function$;
REVOKE ALL ON FUNCTION public.append_event_schedule_file(text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.append_event_schedule_file(text, jsonb) TO authenticated;

-- 5. 共通活動通知ヘルパー（操作者本人は既読扱い・短時間重複抑止）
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
  v_label text := to_char(now() AT TIME ZONE 'Asia/Tokyo', 'FMMM/FMDD HH24:MI');
  v_read jsonb := CASE WHEN v_actor IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(v_actor::text) END;
BEGIN
  IF p_title IS NULL OR btrim(p_title) = '' THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.notifications n
    WHERE n.target_page = COALESCE(p_target_page, 'today')
      AND n.target_id = COALESCE(p_target_id, '')
      AND n.title = p_title
      AND n.created_at > now() - interval '90 seconds'
  ) THEN
    RETURN;
  END IF;

  INSERT INTO public.notifications (
    id, target_role, target_user_id, title, body, target_page, sub_tab, target_id, read_by, time_label
  )
  VALUES (
    gen_random_uuid()::text,
    COALESCE(NULLIF(p_target_role, ''), 'all'),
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

CREATE OR REPLACE FUNCTION public.actor_display_name()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE(
    (SELECT NULLIF(btrim(p.nickname), '') FROM public.profiles p WHERE p.id = auth.uid()),
    '部員'
  );
$function$;

-- 6. つぶやき通知（target_page='voices'・target_id=song_id へ整備）
CREATE OR REPLACE FUNCTION public.notify_on_memo_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_title text;
  v_body text;
BEGIN
  IF NEW.scope = 'personal' THEN
    RETURN NEW;
  END IF;

  v_title := '💬 ' || COALESCE(NULLIF(NEW.author_name, ''), '部員') || 'さんのつぶやき'
             || CASE NEW.scope
                  WHEN 'part' THEN '（' || COALESCE(NEW.target_part, 'パート') || '）'
                  WHEN 'exercise' THEN '（体操）'
                  ELSE ''
                END;
  v_body := left(COALESCE(NULLIF(NEW.summary, ''), NEW.raw_text, ''), 80);

  IF NEW.scope = 'part' THEN
    INSERT INTO public.notifications (id, target_role, target_user_id, title, body, target_page, sub_tab, target_id, time_label)
    SELECT gen_random_uuid()::text, 'user', p.id, v_title, v_body, 'voices', '', COALESCE(NEW.id, ''), COALESCE(NEW.time_label, '')
    FROM public.profiles p
    WHERE p.is_approved = TRUE
      AND p.part = NEW.target_part
      AND p.id IS DISTINCT FROM NEW.author_id;
  ELSE
    INSERT INTO public.notifications (id, target_role, title, body, target_page, sub_tab, target_id, read_by, time_label)
    VALUES (
      gen_random_uuid()::text,
      CASE WHEN NEW.scope = 'exercise' THEN 'exercise' ELSE 'all' END,
      v_title, v_body, 'voices', '', COALESCE(NEW.id, ''),
      CASE WHEN NEW.author_id IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(NEW.author_id::text) END,
      COALESCE(NEW.time_label, '')
    );
  END IF;
  RETURN NEW;
END;
$function$;

-- 7. 練習計画・パート練習・練習日誌の更新通知
CREATE OR REPLACE FUNCTION public.notify_on_daily_plans_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor text := public.actor_display_name();
  v_date_lbl text := to_char(NEW.date, 'FMMM/FMDD');
BEGIN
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

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_notify_on_daily_plans_change ON public.daily_plans;
CREATE TRIGGER trg_notify_on_daily_plans_change
AFTER INSERT OR UPDATE ON public.daily_plans
FOR EACH ROW EXECUTE FUNCTION public.notify_on_daily_plans_change();

-- 8. 発声メニューの更新通知
CREATE OR REPLACE FUNCTION public.notify_on_exercises_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor text := public.actor_display_name();
  v_date_lbl text := to_char(NEW.date, 'FMMM/FMDD');
BEGIN
  IF TG_OP = 'INSERT' OR NEW.items IS DISTINCT FROM OLD.items OR NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM public.emit_activity_notification(
      'all', NULL,
      '🤸 ' || v_actor || 'さんが発声メニューを' || CASE WHEN TG_OP = 'INSERT' THEN '作成' ELSE '更新' END || 'しました（' || v_date_lbl || '）',
      v_date_lbl || 'の発声メニュー（' || COALESCE(jsonb_array_length(NEW.items), 0)::text || '項目）',
      'today', 'exercise', NEW.date::text
    );
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_notify_on_exercises_change ON public.exercises;
CREATE TRIGGER trg_notify_on_exercises_change
AFTER INSERT OR UPDATE ON public.exercises
FOR EACH ROW EXECUTE FUNCTION public.notify_on_exercises_change();

-- 9. 本番・ステージ予定・予定表ファイル追加の通知
CREATE OR REPLACE FUNCTION public.notify_on_choir_events_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor text := public.actor_display_name();
  v_old_cnt int := CASE WHEN TG_OP = 'UPDATE' THEN COALESCE(jsonb_array_length(OLD.schedule_files), 0) ELSE 0 END;
  v_new_cnt int := COALESCE(jsonb_array_length(NEW.schedule_files), 0);
BEGIN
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
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_notify_on_choir_events_change ON public.choir_events;
CREATE TRIGGER trg_notify_on_choir_events_change
AFTER INSERT OR UPDATE ON public.choir_events
FOR EACH ROW EXECUTE FUNCTION public.notify_on_choir_events_change();

-- 10. 欠席・遅刻連絡の通知
CREATE OR REPLACE FUNCTION public.notify_on_absences_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_date_lbl text := to_char(NEW.target_date, 'FMMM/FMDD');
BEGIN
  PERFORM public.emit_activity_notification(
    'all', NULL,
    '🗓️ ' || COALESCE(NULLIF(NEW.member_name, ''), '部員') || 'さんが' || COALESCE(NEW.absence_type, '欠席') || '連絡（' || v_date_lbl || '）',
    COALESCE(NEW.note, ''),
    'absence', '', NEW.target_date::text
  );
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_notify_on_absences_insert ON public.absences;
CREATE TRIGGER trg_notify_on_absences_insert
AFTER INSERT ON public.absences
FOR EACH ROW EXECUTE FUNCTION public.notify_on_absences_insert();

-- 11. 事務タスクの作成・完了通知
CREATE OR REPLACE FUNCTION public.notify_on_admin_tasks_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor text := public.actor_display_name();
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.emit_activity_notification(
      'all', NULL,
      '📋 ' || v_actor || 'さんが事務タスクを追加：「' || NEW.title || '」',
      COALESCE(NULLIF(NEW.category, ''), left(COALESCE(NEW.description, ''), 60)),
      'adminTasks', '', NEW.id
    );
  ELSIF TG_OP = 'UPDATE' AND NEW.status = 'done' AND OLD.status IS DISTINCT FROM 'done' THEN
    PERFORM public.emit_activity_notification(
      'all', NULL,
      '✅ ' || v_actor || 'さんが事務タスクを完了：「' || NEW.title || '」',
      COALESCE(NULLIF(NEW.category, ''), ''),
      'adminTasks', '', NEW.id
    );
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_notify_on_admin_tasks_change ON public.admin_tasks;
CREATE TRIGGER trg_notify_on_admin_tasks_change
AFTER INSERT OR UPDATE ON public.admin_tasks
FOR EACH ROW EXECUTE FUNCTION public.notify_on_admin_tasks_change();

-- 12. マイルストーンの追加・達成通知
CREATE OR REPLACE FUNCTION public.notify_on_milestones_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor text := public.actor_display_name();
  v_song_title text;
BEGIN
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
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_notify_on_milestones_change ON public.milestones;
CREATE TRIGGER trg_notify_on_milestones_change
AFTER INSERT OR UPDATE ON public.milestones
FOR EACH ROW EXECUTE FUNCTION public.notify_on_milestones_change();
