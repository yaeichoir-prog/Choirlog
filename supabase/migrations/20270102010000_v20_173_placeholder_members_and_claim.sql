-- ============================================================================
-- ChoirLog v20.173: 未登録メンバーのアカウント事前作成 ＆ 初回登録時の本人紐づけ
--   1. public.profiles に is_placeholder / auth_user_id を追加し、
--      id の auth.users FK を auth_user_id 側へ移行（auth削除CASCADE維持＋事前作成行を許容）
--   2. public.absences.member_id FK を public.profiles(id) ON DELETE SET NULL へ切替
--      （未登録メンバーの欠席代理入力を可能にする）
--   3. 通知安全化: admin_task_stakeholder_ids から is_placeholder を除外し、
--      emit_activity_notification で非 auth.users UUID 宛通知を安全にスキップ
--   4. 紐づけ統合専用 GUC (app.choirlog_claim_merge='1') を各保護/通知トリガーで許容
--   5. 顧問専用 RPC: public.advisor_create_placeholder_member
--   6. public.advisor_delete_member_profile を事前作成アカウント削除・追加参照統合へ対応
--   7. public.activate_member_profile を 9引数版へ拡張（旧7引数版DROP）
--      - 合言葉確認後に事前作成候補があれば needs_claim_confirm=true で確認を返す
--      - p_claim_placeholder_id 指定時に割当済タスク・欠席・投稿・各種JSONB参照を原子的に統合
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2027-01-02（冪等・再実行可能・非破壊）
-- ============================================================================

-- ============================================================================
-- 1. public.profiles スキーマ拡張（is_placeholder / auth_user_id）
-- ============================================================================
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_placeholder boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS auth_user_id uuid;

-- profiles.id -> auth.users(id) の既存FKを動的特定して削除
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.profiles'::regclass
      AND c.contype = 'f'
      AND c.confrelid = 'auth.users'::regclass
      AND EXISTS (
        SELECT 1 FROM pg_attribute a
        WHERE a.attrelid = c.conrelid
          AND a.attnum = ANY(c.conkey)
          AND a.attname = 'id'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

-- 既存行をバックフィル（auth.users に存在する行は実ユーザー、存在しない行は事前作成枠扱い）
UPDATE public.profiles p
SET auth_user_id = p.id,
    is_placeholder = false
WHERE p.auth_user_id IS NULL
  AND EXISTS (SELECT 1 FROM auth.users au WHERE au.id = p.id);

UPDATE public.profiles p
SET is_placeholder = true
WHERE p.auth_user_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM auth.users au WHERE au.id = p.id);

-- auth_user_id UNIQUE・FK(auth.users ON DELETE CASCADE)・整合CHECK・部分インデックス
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_auth_user_id_key'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_auth_user_id_key UNIQUE (auth_user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_auth_user_id_fkey'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_auth_user_id_fkey
      FOREIGN KEY (auth_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_placeholder_auth_check'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_placeholder_auth_check
      CHECK (
        (is_placeholder = true AND auth_user_id IS NULL)
        OR (is_placeholder = false AND auth_user_id IS NOT NULL)
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_profiles_is_placeholder
  ON public.profiles (is_placeholder, role, cohort)
  WHERE is_placeholder = true;

-- ============================================================================
-- 2. public.absences.member_id FK を public.profiles(id) へ切替
-- ============================================================================
DO $$
DECLARE
  r record;
BEGIN
  IF to_regclass('public.absences') IS NULL THEN
    RETURN;
  END IF;

  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.absences'::regclass
      AND c.contype = 'f'
      AND c.confrelid = 'auth.users'::regclass
      AND EXISTS (
        SELECT 1 FROM pg_attribute a
        WHERE a.attrelid = c.conrelid
          AND a.attnum = ANY(c.conkey)
          AND a.attname = 'member_id'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.absences DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;

  UPDATE public.absences a
  SET member_id = NULL
  WHERE a.member_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = a.member_id);

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'absences_member_id_profiles_fkey'
      AND conrelid = 'public.absences'::regclass
  ) THEN
    ALTER TABLE public.absences
      ADD CONSTRAINT absences_member_id_profiles_fkey
      FOREIGN KEY (member_id) REFERENCES public.profiles(id) ON DELETE SET NULL;
  END IF;
END $$;

-- ============================================================================
-- 3. 通知安全化 ＆ 紐づけ統合用 GUC 対応
-- ============================================================================

-- 3-1. admin_task_stakeholder_ids: 事前作成（未登録）アカウントを通知宛先から除外
CREATE OR REPLACE FUNCTION public.admin_task_stakeholder_ids(
  p_task public.admin_tasks,
  p_include_advisors boolean DEFAULT true,
  p_extra_user_id uuid DEFAULT NULL
)
RETURNS uuid[]
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_result uuid[];
BEGIN
  WITH raw_ids AS (
    SELECT p_task.created_by AS uid WHERE p_task.created_by IS NOT NULL
    UNION
    SELECT p_extra_user_id AS uid WHERE p_extra_user_id IS NOT NULL
    UNION
    SELECT btrim(elem)::uuid AS uid
    FROM jsonb_array_elements_text(
      CASE WHEN jsonb_typeof(p_task.assignee_ids) = 'array' THEN p_task.assignee_ids ELSE '[]'::jsonb END
    ) AS elem
    WHERE btrim(elem) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    UNION
    SELECT btrim(st ->> 'assignee_id')::uuid AS uid
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(p_task.subtasks) = 'array' THEN p_task.subtasks ELSE '[]'::jsonb END
    ) AS st
    WHERE btrim(COALESCE(st ->> 'assignee_id', '')) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    UNION
    SELECT btrim(elem)::uuid AS uid
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(p_task.subtasks) = 'array' THEN p_task.subtasks ELSE '[]'::jsonb END
    ) AS st,
    LATERAL jsonb_array_elements_text(
      CASE WHEN jsonb_typeof(st -> 'assignee_ids') = 'array' THEN st -> 'assignee_ids' ELSE '[]'::jsonb END
    ) AS elem
    WHERE btrim(elem) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    UNION
    SELECT p.id AS uid
    FROM public.profiles p
    WHERE p_include_advisors
      AND p.is_approved = true
      AND COALESCE(p.is_placeholder, false) = false
      AND COALESCE(p.member_status, 'active'::text) <> 'retired'::text
      AND p.role = 'advisor'
  )
  SELECT COALESCE(array_agg(DISTINCT r.uid), ARRAY[]::uuid[])
  INTO v_result
  FROM raw_ids r
  JOIN public.profiles p
    ON p.id = r.uid
   AND p.is_approved = true
   AND COALESCE(p.is_placeholder, false) = false
   AND COALESCE(p.member_status, 'active'::text) <> 'retired'::text
  WHERE v_actor IS NULL OR r.uid <> v_actor;

  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_task_stakeholder_ids(public.admin_tasks, boolean, uuid) FROM PUBLIC, anon, authenticated;

-- 3-2. emit_activity_notification: auth.users に存在しないUUID宛通知を安全にスキップ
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
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_role text := COALESCE(NULLIF(p_target_role, ''), 'all');
  v_label text := to_char(now() AT TIME ZONE 'Asia/Tokyo', 'FMMM/FMDD HH24:MI');
  v_read jsonb := CASE WHEN v_actor IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(v_actor::text) END;
  v_nid text := gen_random_uuid()::text;
BEGIN
  IF p_title IS NULL OR btrim(p_title) = '' THEN
    RETURN;
  END IF;

  IF p_target_user_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM auth.users au WHERE au.id = p_target_user_id) THEN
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
    v_nid,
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

  IF v_actor IS NOT NULL THEN
    INSERT INTO public.notification_reads (notification_id, user_id, read_at)
    VALUES (v_nid, v_actor, now())
    ON CONFLICT (notification_id, user_id) DO NOTHING;
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.emit_activity_notification(text, uuid, text, text, text, text, text) FROM PUBLIC, anon, authenticated;

-- 3-3. guard_admin_tasks_advisor_only: app.choirlog_claim_merge='1' を許容
CREATE OR REPLACE FUNCTION public.guard_admin_tasks_advisor_only()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_is_advisor boolean := public.is_advisor();
  v_is_date_sync boolean := (COALESCE(current_setting('app.choirlog_date_sync', true), '') = '1');
  v_old_subs jsonb;
  v_new_subs jsonb;
  v_rebuilt jsonb := '[]'::jsonb;
  v_elem jsonb;
  v_match jsonb;
  v_old_id text;
  v_patched jsonb;
BEGIN
  IF COALESCE(current_setting('app.choirlog_claim_merge', true), '') = '1' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  IF v_uid IS NULL OR v_is_advisor THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF COALESCE(NEW.advisor_only, false) THEN
      RAISE EXCEPTION '顧問のみ表示の事務タスクは顧問のみ作成できます';
    END IF;
    IF NEW.subtasks IS NOT NULL AND jsonb_typeof(NEW.subtasks) = 'array' THEN
      NEW.subtasks := public.preserve_advisor_only_subtasks('[]'::jsonb, NEW.subtasks);
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF COALESCE(OLD.advisor_only, false) THEN
      IF NOT v_is_date_sync THEN
        RAISE EXCEPTION '顧問のみ表示の事務タスクは顧問のみ更新できます';
      END IF;
      IF NEW.title IS DISTINCT FROM OLD.title
         OR NEW.description IS DISTINCT FROM OLD.description
         OR NEW.category IS DISTINCT FROM OLD.category
         OR NEW.status IS DISTINCT FROM OLD.status
         OR NEW.priority IS DISTINCT FROM OLD.priority
         OR NEW.assignee_ids IS DISTINCT FROM OLD.assignee_ids
         OR COALESCE(NEW.advisor_only, false) IS DISTINCT FROM COALESCE(OLD.advisor_only, false)
         OR NEW.require_submission IS DISTINCT FROM OLD.require_submission
         OR NEW.submission_prompt IS DISTINCT FROM OLD.submission_prompt
         OR NEW.submission_note IS DISTINCT FROM OLD.submission_note
         OR NEW.submission_url IS DISTINCT FROM OLD.submission_url
         OR NEW.verified_by IS DISTINCT FROM OLD.verified_by
         OR NEW.verified_at IS DISTINCT FROM OLD.verified_at
         OR NEW.advisor_comment IS DISTINCT FROM OLD.advisor_comment
         OR NEW.completed_by IS DISTINCT FROM OLD.completed_by
         OR NEW.completed_at IS DISTINCT FROM OLD.completed_at
         OR NEW.comments IS DISTINCT FROM OLD.comments
      THEN
        RAISE EXCEPTION '顧問のみ表示の事務タスクは顧問のみ更新できます';
      END IF;

      v_old_subs := CASE WHEN jsonb_typeof(OLD.subtasks) = 'array' THEN OLD.subtasks ELSE '[]'::jsonb END;
      v_new_subs := CASE WHEN jsonb_typeof(NEW.subtasks) = 'array' THEN NEW.subtasks ELSE '[]'::jsonb END;
      FOR v_elem IN SELECT e FROM jsonb_array_elements(v_old_subs) AS e LOOP
        v_patched := v_elem;
        v_old_id := NULLIF(btrim(COALESCE(v_elem ->> 'id', '')), '');
        IF v_old_id IS NOT NULL THEN
          SELECT ne INTO v_match
          FROM jsonb_array_elements(v_new_subs) AS ne
          WHERE COALESCE(ne ->> 'id', '') = v_old_id
          LIMIT 1;
          IF v_match IS NOT NULL THEN
            IF v_match ? 'due_date' THEN
              v_patched := jsonb_set(v_patched, '{due_date}', v_match -> 'due_date', true);
            END IF;
            IF v_match ? 'offset_days' THEN
              v_patched := jsonb_set(v_patched, '{offset_days}', v_match -> 'offset_days', true);
            END IF;
            IF v_match ? 'schedule_target_date' THEN
              v_patched := jsonb_set(v_patched, '{schedule_target_date}', v_match -> 'schedule_target_date', true);
            END IF;
          END IF;
        END IF;
        v_rebuilt := v_rebuilt || jsonb_build_array(v_patched);
      END LOOP;
      NEW.subtasks := v_rebuilt;
      RETURN NEW;
    END IF;

    IF COALESCE(NEW.advisor_only, false) THEN
      RAISE EXCEPTION '顧問のみ表示設定は顧問のみ変更できます';
    END IF;

    IF NEW.subtasks IS DISTINCT FROM OLD.subtasks THEN
      IF v_is_date_sync THEN
        NEW.subtasks := public.merge_advisor_only_subtasks_on_date_sync(OLD.subtasks, NEW.subtasks);
      ELSE
        NEW.subtasks := public.preserve_advisor_only_subtasks(OLD.subtasks, NEW.subtasks);
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF COALESCE(OLD.advisor_only, false) OR public.has_advisor_only_subtasks(OLD.subtasks) THEN
      RAISE EXCEPTION '顧問のみ表示の事務タスク（または顧問専用サブタスクを含むタスク）は顧問のみ削除できます';
    END IF;
    RETURN OLD;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_admin_tasks_advisor_only() FROM PUBLIC, anon, authenticated;

-- 3-4. guard_admin_tasks_verification: app.choirlog_claim_merge='1' を許容
CREATE OR REPLACE FUNCTION public.guard_admin_tasks_verification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_uid_text text := COALESCE((SELECT auth.uid())::text, '');
  v_is_staff boolean := public.is_advisor_or_external_staff();
  v_can_manage boolean := public.can_manage_admin_tasks();
  v_old_subs jsonb := CASE WHEN jsonb_typeof(OLD.subtasks) = 'array' THEN OLD.subtasks ELSE '[]'::jsonb END;
  v_new_subs jsonb := CASE WHEN jsonb_typeof(NEW.subtasks) = 'array' THEN NEW.subtasks ELSE '[]'::jsonb END;
  v_sanitized_subs jsonb := '[]'::jsonb;
  v_old_sub jsonb;
  v_new_sub jsonb;
  v_sub_id text;
  v_sub_title text;
  v_sub_asg jsonb;
  v_has_sub_asg boolean;
  v_is_my_sub boolean;
  v_merged_sub jsonb;
BEGIN
  IF COALESCE(current_setting('app.choirlog_claim_merge', true), '') = '1' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  IF (SELECT auth.uid()) IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT public.is_active_approved_member() THEN
    RAISE EXCEPTION '事務タスクを更新する権限がありません';
  END IF;

  IF NOT v_can_manage THEN
    NEW.title := OLD.title;
    NEW.description := OLD.description;
    NEW.category := OLD.category;
    NEW.event_id := OLD.event_id;
    NEW.event_ids := OLD.event_ids;
    NEW.template_key := OLD.template_key;
    NEW.fiscal_year := OLD.fiscal_year;
    NEW.due_date := OLD.due_date;
    NEW.due_offset_days := OLD.due_offset_days;
    NEW.priority := OLD.priority;
    NEW.assignee_ids := OLD.assignee_ids;
    NEW.comments := OLD.comments;
    NEW.require_submission := OLD.require_submission;
    NEW.submission_prompt := OLD.submission_prompt;
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;

    IF jsonb_array_length(v_old_subs) > 0 THEN
      FOR v_old_sub IN SELECT elem FROM jsonb_array_elements(v_old_subs) AS elem LOOP
        v_sub_id := COALESCE(NULLIF(btrim(v_old_sub ->> 'id'), ''), '');
        v_sub_title := COALESCE(NULLIF(btrim(v_old_sub ->> 'title'), ''), '');

        SELECT n INTO v_new_sub
        FROM jsonb_array_elements(v_new_subs) AS n
        WHERE (v_sub_id <> '' AND COALESCE(n ->> 'id', '') = v_sub_id)
           OR (v_sub_id = '' AND COALESCE(n ->> 'title', '') = v_sub_title)
        LIMIT 1;

        v_sub_asg := CASE WHEN jsonb_typeof(v_old_sub -> 'assignee_ids') = 'array' THEN v_old_sub -> 'assignee_ids' ELSE '[]'::jsonb END;
        v_has_sub_asg := (jsonb_array_length(v_sub_asg) > 0) OR (COALESCE(btrim(v_old_sub ->> 'assignee_id'), '') <> '');
        v_is_my_sub := (v_uid_text <> '') AND (
          (v_sub_asg ? v_uid_text)
          OR (COALESCE(v_old_sub ->> 'assignee_id', '') = v_uid_text)
          OR (NOT v_has_sub_asg AND jsonb_typeof(OLD.assignee_ids) = 'array' AND OLD.assignee_ids ? v_uid_text)
        );

        IF v_new_sub IS NULL OR NOT v_is_my_sub THEN
          v_sanitized_subs := v_sanitized_subs || jsonb_build_array(v_old_sub);
        ELSE
          v_merged_sub := v_old_sub || jsonb_build_object(
            'done', COALESCE((v_new_sub ->> 'done')::boolean, false),
            'done_by', COALESCE(v_new_sub ->> 'done_by', ''),
            'done_at', CASE WHEN v_new_sub -> 'done_at' IS NULL THEN 'null'::jsonb ELSE v_new_sub -> 'done_at' END,
            'submission_note', COALESCE(v_new_sub ->> 'submission_note', ''),
            'submission_url', COALESCE(v_new_sub ->> 'submission_url', '')
          );
          v_sanitized_subs := v_sanitized_subs || jsonb_build_array(v_merged_sub);
        END IF;
      END LOOP;
      NEW.subtasks := v_sanitized_subs;
      v_new_subs := v_sanitized_subs;

      IF NEW.status = 'done' AND OLD.status IS DISTINCT FROM 'done' THEN
        IF EXISTS (
          SELECT 1 FROM jsonb_array_elements(v_new_subs) AS s
          WHERE NOT COALESCE((s ->> 'done')::boolean, false)
        ) THEN
          RAISE EXCEPTION '未完了のサブタスクがあるため親タスクを完了にできません';
        END IF;
      END IF;
    END IF;
  END IF;

  IF NOT v_is_staff THEN
    IF NEW.status = 'open' AND OLD.status IS DISTINCT FROM 'open' THEN
      IF OLD.verified_at IS NOT NULL THEN
        RAISE EXCEPTION '顧問確認済みのタスクを未完了へ戻せるのは顧問・指導スタッフのみです';
      END IF;
      NEW.verified_by := NULL;
      NEW.verified_at := NULL;
      NEW.advisor_comment := '';
    ELSE
      NEW.verified_by := OLD.verified_by;
      NEW.verified_at := OLD.verified_at;
      NEW.advisor_comment := OLD.advisor_comment;
    END IF;

    IF jsonb_typeof(NEW.subtasks) = 'array' AND jsonb_array_length(NEW.subtasks) > 0 THEN
      v_sanitized_subs := '[]'::jsonb;
      FOR v_new_sub IN SELECT elem FROM jsonb_array_elements(NEW.subtasks) AS elem LOOP
        v_sub_id := COALESCE(NULLIF(btrim(v_new_sub ->> 'id'), ''), '');
        v_sub_title := COALESCE(NULLIF(btrim(v_new_sub ->> 'title'), ''), '');

        SELECT o INTO v_old_sub
        FROM jsonb_array_elements(v_old_subs) AS o
        WHERE (v_sub_id <> '' AND COALESCE(o ->> 'id', '') = v_sub_id)
           OR (v_sub_id = '' AND COALESCE(o ->> 'title', '') = v_sub_title)
        LIMIT 1;

        IF NOT COALESCE((v_new_sub ->> 'done')::boolean, false)
           AND COALESCE((v_old_sub ->> 'done')::boolean, false) THEN
          IF COALESCE(NULLIF(btrim(v_old_sub ->> 'verified_at'), ''), '') <> '' THEN
            RAISE EXCEPTION '顧問確認済みのサブタスクを未完了へ戻せるのは顧問・指導スタッフのみです';
          END IF;
          v_merged_sub := v_new_sub || jsonb_build_object(
            'verified_by', '',
            'verified_at', NULL,
            'advisor_comment', ''
          );
        ELSIF v_old_sub IS NOT NULL THEN
          v_merged_sub := v_new_sub || jsonb_build_object(
            'verified_by', COALESCE(v_old_sub ->> 'verified_by', ''),
            'verified_at', CASE WHEN v_old_sub -> 'verified_at' IS NULL THEN 'null'::jsonb ELSE v_old_sub -> 'verified_at' END,
            'advisor_comment', COALESCE(v_old_sub ->> 'advisor_comment', '')
          );
        ELSE
          v_merged_sub := v_new_sub || jsonb_build_object(
            'verified_by', '',
            'verified_at', NULL,
            'advisor_comment', ''
          );
        END IF;
        v_sanitized_subs := v_sanitized_subs || jsonb_build_array(v_merged_sub);
      END LOOP;
      NEW.subtasks := v_sanitized_subs;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_admin_tasks_verification() FROM PUBLIC, anon, authenticated;

-- 3-5. protect_absences_note_and_reporter: app.choirlog_claim_merge='1' を許容
CREATE OR REPLACE FUNCTION public.protect_absences_note_and_reporter()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_raw_note text := btrim(COALESCE(NEW.note, ''));
BEGIN
  IF COALESCE(current_setting('app.choirlog_claim_merge', true), '') = '1' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF v_uid IS NOT NULL THEN
      NEW.reported_by := v_uid;
      IF NOT public.can_proxy_report_absence() THEN
        IF NEW.member_id IS DISTINCT FROM v_uid THEN
          RAISE EXCEPTION '他の部員の欠席代理入力は顧問・幹部・パートリーダーのみ行えます';
        END IF;
        NEW.member_id := v_uid;
      END IF;
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    NEW.reported_by := OLD.reported_by;
    IF v_uid IS NOT NULL AND NOT public.can_proxy_report_absence() THEN
      IF OLD.member_id IS DISTINCT FROM v_uid OR NEW.member_id IS DISTINCT FROM v_uid THEN
        RAISE EXCEPTION '他の部員の欠席データは変更できません';
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' AND v_raw_note = '__CLEAR__' THEN
    DELETE FROM public.absence_private_notes WHERE absence_id = NEW.id;
  ELSIF v_raw_note <> '' AND v_raw_note <> '__CLEAR__' THEN
    INSERT INTO public.absence_private_notes (absence_id, note, updated_at)
    VALUES (NEW.id, left(v_raw_note, 240), now())
    ON CONFLICT (absence_id) DO UPDATE
      SET note = EXCLUDED.note,
          updated_at = now();
  END IF;

  NEW.note := '';
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.protect_absences_note_and_reporter() FROM PUBLIC, anon, authenticated;

-- 3-6. notify_on_admin_tasks_change: app.choirlog_claim_merge='1' 中は通知を抑制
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
  IF COALESCE(current_setting('app.choirlog_claim_merge', true), '') = '1' THEN
    RETURN NEW;
  END IF;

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
          AND COALESCE(p.is_placeholder, false) = false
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

-- ============================================================================
-- 4. 顧問専用: 未登録メンバーアカウントの事前作成 RPC
-- ============================================================================
CREATE OR REPLACE FUNCTION public.advisor_create_placeholder_member(
  p_nickname text,
  p_role text DEFAULT 'member'::text,
  p_cohort integer DEFAULT NULL::integer,
  p_part text DEFAULT ''::text,
  p_class_no integer DEFAULT NULL::integer,
  p_seat_no integer DEFAULT NULL::integer,
  p_is_external_staff boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_nick text := btrim(COALESCE(p_nickname, ''));
  v_role text := btrim(COALESCE(p_role, 'member'));
  v_part text := btrim(COALESCE(p_part, ''));
  v_cohort integer := p_cohort;
  v_class integer := p_class_no;
  v_seat integer := p_seat_no;
  v_new_id uuid;
  v_created public.profiles%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.is_advisor() THEN
    RETURN jsonb_build_object('ok', false, 'error', '未登録アカウントの事前作成は顧問のみ実行できます');
  END IF;

  IF v_nick = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', '氏名（フルネーム）を入力してください');
  END IF;

  IF char_length(v_nick) > 24 THEN
    RETURN jsonb_build_object('ok', false, 'error', '氏名は24文字以内で入力してください');
  END IF;

  IF v_role = 'advisor' THEN
    RETURN jsonb_build_object('ok', false, 'error', '顧問アカウントの事前作成はできません');
  END IF;

  IF COALESCE(p_is_external_staff, false) OR v_role = 'trainer' THEN
    IF v_role NOT IN ('trainer', 'accompanist') THEN
      RETURN jsonb_build_object('ok', false, 'error', '外部スタッフ区分はボイストレーナーまたは伴奏者を選択してください');
    END IF;
    v_cohort := NULL;
    v_part := '';
    v_class := NULL;
    v_seat := NULL;
  ELSE
    IF v_role NOT IN ('member', 'conductor', 'partLeader', 'exercise', 'accompanist') THEN
      v_role := 'member';
    END IF;
    IF v_cohort IS NULL OR v_cohort <= 0 THEN
      RETURN jsonb_build_object('ok', false, 'error', '部員の期生を選択してください');
    END IF;
    IF v_part NOT IN ('', 'Soprano', 'Alto', 'Tenor', 'Bass') THEN
      RETURN jsonb_build_object('ok', false, 'error', '基本パートの指定が不正です');
    END IF;
    IF (v_class IS NOT NULL AND v_seat IS NULL) OR (v_class IS NULL AND v_seat IS NOT NULL) THEN
      RETURN jsonb_build_object('ok', false, 'error', '組と出席番号は両方入力してください（未設定の場合は両方空にしてください）');
    END IF;
    IF (v_class IS NOT NULL AND (v_class < 1 OR v_class > 20))
       OR (v_seat IS NOT NULL AND (v_seat < 1 OR v_seat > 60)) THEN
      RETURN jsonb_build_object('ok', false, 'error', '組（1〜20）と出席番号（1〜60）を正しく入力してください');
    END IF;
  END IF;

  v_new_id := gen_random_uuid();

  INSERT INTO public.profiles (
    id, auth_user_id, is_placeholder, email, nickname, part, cohort,
    class_no, seat_no, role, sub_roles, song_parts, member_status, is_approved, updated_at
  )
  VALUES (
    v_new_id, NULL, true, '', v_nick, v_part, v_cohort,
    v_class, v_seat, v_role, '[]'::jsonb, '{}'::jsonb, 'active', true, now()
  )
  RETURNING * INTO v_created;

  IF to_regclass('public.security_audit_logs') IS NOT NULL THEN
    INSERT INTO public.security_audit_logs (actor_id, action, target_user_id, meta)
    VALUES (
      v_uid,
      'advisor_create_placeholder_member',
      NULL,
      jsonb_build_object(
        'placeholder_id', v_new_id,
        'nickname', v_nick,
        'role', v_role,
        'cohort', v_cohort
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'profile', to_jsonb(v_created) - 'email'
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.advisor_create_placeholder_member(text, text, integer, text, integer, integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.advisor_create_placeholder_member(text, text, integer, text, integer, integer, boolean) TO authenticated;

-- ============================================================================
-- 5. advisor_delete_member_profile 更新（事前作成枠の安全削除・追加JSONB統合）
-- ============================================================================
CREATE OR REPLACE FUNCTION public.advisor_delete_member_profile(
  p_target_uid uuid,
  p_merge_into_uid uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_target public.profiles%ROWTYPE;
  v_merge public.profiles%ROWTYPE;
  v_target_txt text;
  v_merge_txt text;
  v_task record;
  v_new_assignees jsonb;
  v_new_subs jsonb;
  v_target_is_placeholder boolean := false;
BEGIN
  IF v_uid IS NULL OR NOT public.is_advisor() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'メンバー削除は顧問のみ実行できます');
  END IF;

  IF p_target_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', '削除対象のメンバーが指定されていません');
  END IF;

  IF p_target_uid = v_uid THEN
    RETURN jsonb_build_object('ok', false, 'error', '現在ログイン中のあなた自身のアカウントは削除できません');
  END IF;

  SELECT * INTO v_target
  FROM public.profiles
  WHERE id = p_target_uid
  FOR UPDATE;

  IF v_target.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象のメンバーは既に削除されているか存在しません');
  END IF;

  IF v_target.role = 'advisor' THEN
    RETURN jsonb_build_object('ok', false, 'error', '誤削除防止のため顧問役職のままでは削除できません（先に役職を変更してください）');
  END IF;

  v_target_txt := p_target_uid::text;
  v_target_is_placeholder := COALESCE(v_target.is_placeholder, false);

  PERFORM set_config('app.choirlog_claim_merge', '1', true);

  IF p_merge_into_uid IS NOT NULL THEN
    IF p_merge_into_uid = p_target_uid THEN
      RETURN jsonb_build_object('ok', false, 'error', '引継ぎ先に削除対象と同じアカウントは指定できません');
    END IF;
    SELECT * INTO v_merge
    FROM public.profiles
    WHERE id = p_merge_into_uid;
    IF v_merge.id IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'error', '引継ぎ先のメンバーが見つかりません');
    END IF;
    v_merge_txt := p_merge_into_uid::text;

    UPDATE public.memos SET author_id = p_merge_into_uid WHERE author_id = p_target_uid;
    UPDATE public.absences SET member_id = p_merge_into_uid WHERE member_id = p_target_uid;
    UPDATE public.absences SET reported_by = p_merge_into_uid WHERE reported_by = p_target_uid;
    UPDATE public.advisor_messages SET author_id = p_merge_into_uid WHERE author_id = p_target_uid;
    UPDATE public.admin_tasks SET created_by = p_merge_into_uid WHERE created_by = p_target_uid;
    UPDATE public.admin_tasks SET completed_by = p_merge_into_uid WHERE completed_by = p_target_uid;

    IF to_regclass('public.advisor_collections') IS NOT NULL THEN
      UPDATE public.advisor_collections
      SET entries = replace(entries::text, '"' || v_target_txt || '"', '"' || v_merge_txt || '"')::jsonb
      WHERE entries IS NOT NULL AND entries::text LIKE '%' || v_target_txt || '%';
    END IF;

    IF to_regclass('public.choir_events') IS NOT NULL THEN
      UPDATE public.choir_events
      SET day_schedule = replace(day_schedule::text, '"' || v_target_txt || '"', '"' || v_merge_txt || '"')::jsonb
      WHERE day_schedule IS NOT NULL AND day_schedule::text LIKE '%' || v_target_txt || '%';
    END IF;

    IF to_regclass('public.daily_plans') IS NOT NULL THEN
      UPDATE public.daily_plans
      SET day_schedule = replace(day_schedule::text, '"' || v_target_txt || '"', '"' || v_merge_txt || '"')::jsonb
      WHERE day_schedule IS NOT NULL AND day_schedule::text LIKE '%' || v_target_txt || '%';
    END IF;
  END IF;

  FOR v_task IN
    SELECT id, assignee_ids, subtasks
    FROM public.admin_tasks
    WHERE (jsonb_typeof(assignee_ids) = 'array' AND assignee_ids ? v_target_txt)
       OR (jsonb_typeof(subtasks) = 'array' AND subtasks::text LIKE '%' || v_target_txt || '%')
    FOR UPDATE
  LOOP
    SELECT COALESCE(jsonb_agg(DISTINCT val), '[]'::jsonb)
    INTO v_new_assignees
    FROM (
      SELECT CASE WHEN elem = v_target_txt THEN v_merge_txt ELSE elem END AS val
      FROM jsonb_array_elements_text(
        CASE WHEN jsonb_typeof(v_task.assignee_ids) = 'array' THEN v_task.assignee_ids ELSE '[]'::jsonb END
      ) AS elem
    ) s
    WHERE val IS NOT NULL AND val <> '';

    SELECT COALESCE(
      jsonb_agg(
        CASE
          WHEN jsonb_typeof(sub_elem) = 'object' AND jsonb_typeof(sub_elem -> 'assignee_ids') = 'array' THEN
            jsonb_set(
              sub_elem,
              '{assignee_ids}',
              COALESCE((
                SELECT jsonb_agg(DISTINCT sval)
                FROM (
                  SELECT CASE WHEN a = v_target_txt THEN v_merge_txt ELSE a END AS sval
                  FROM jsonb_array_elements_text(sub_elem -> 'assignee_ids') AS a
                ) sa
                WHERE sval IS NOT NULL AND sval <> ''
              ), '[]'::jsonb),
              true
            )
          ELSE sub_elem
        END
      ),
      '[]'::jsonb
    )
    INTO v_new_subs
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(v_task.subtasks) = 'array' THEN v_task.subtasks ELSE '[]'::jsonb END
    ) AS sub_elem;

    UPDATE public.admin_tasks
    SET assignee_ids = v_new_assignees,
        subtasks = v_new_subs,
        updated_at = now()
    WHERE id = v_task.id;
  END LOOP;

  DELETE FROM public.profiles WHERE id = p_target_uid;

  IF NOT v_target_is_placeholder THEN
    DELETE FROM auth.users WHERE id = COALESCE(v_target.auth_user_id, p_target_uid);
  END IF;

  PERFORM set_config('app.choirlog_claim_merge', '', true);

  RETURN jsonb_build_object(
    'ok', true,
    'deletedId', v_target_txt,
    'deletedNickname', COALESCE(v_target.nickname, ''),
    'mergedIntoId', v_merge_txt
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.advisor_delete_member_profile(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.advisor_delete_member_profile(uuid, uuid) TO authenticated;

-- ============================================================================
-- 6. activate_member_profile 拡張（旧7引数版DROP → 9引数版・紐づけ確認＆統合）
-- ============================================================================
DROP FUNCTION IF EXISTS public.activate_member_profile(text, text, text, integer, text, integer, integer);

CREATE OR REPLACE FUNCTION public.activate_member_profile(
  p_passcode text,
  p_nickname text DEFAULT NULL::text,
  p_part text DEFAULT NULL::text,
  p_cohort integer DEFAULT NULL::integer,
  p_role text DEFAULT 'member'::text,
  p_class_no integer DEFAULT NULL::integer,
  p_seat_no integer DEFAULT NULL::integer,
  p_claim_placeholder_id uuid DEFAULT NULL::uuid,
  p_skip_claim boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_email text;
  v_lock public.passcode_attempt_locks%ROWTYPE;
  v_next_fails integer;
  v_final_role text := NULL;
  v_passcode_tier text := NULL;
  v_default_nick text;
  v_is_staff_no_cohort boolean;
  v_existing public.profiles%ROWTYPE;
  v_common_err constant text := '合言葉（または選択した登録区分）が一致しません';
  v_norm_nick text;
  v_candidates jsonb := '[]'::jsonb;
  v_ph public.profiles%ROWTYPE;
  v_old_id uuid;
  v_old_txt text;
  v_uid_txt text;
  v_claim_nick text;
  v_claim_role text;
  v_claim_part text;
  v_claim_cohort integer;
  v_claim_class integer;
  v_claim_seat integer;
  v_task record;
  v_new_assignees jsonb;
  v_new_subs jsonb;
  v_new_comments jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ログイン状態を確認できません');
  END IF;

  SELECT * INTO v_existing
  FROM public.profiles
  WHERE id = v_uid OR auth_user_id = v_uid
  LIMIT 1;

  IF v_existing.id IS NOT NULL THEN
    IF COALESCE(v_existing.member_status, 'active') = 'retired' THEN
      RETURN jsonb_build_object('ok', false, 'error', '引退・退部済みアカウントのため再有効化できません。顧問の先生へ連絡してください');
    END IF;
    IF v_existing.is_approved = TRUE THEN
      RETURN jsonb_build_object('ok', false, 'error', '既に有効化済みのアカウントです。役職・期生の変更は名簿管理またはプロフィール画面から行ってください');
    END IF;
    RETURN jsonb_build_object('ok', false, 'error', 'このアカウントの承認状態は顧問の先生へご確認ください');
  END IF;

  -- ブルートフォース試行ロック判定（5回連続失敗で15分ロック）
  SELECT * INTO v_lock FROM public.passcode_attempt_locks WHERE user_id = v_uid FOR UPDATE;
  IF FOUND AND v_lock.locked_until IS NOT NULL AND v_lock.locked_until > now() THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', '合言葉の入力失敗が続いたため一時ロックされています。15分ほど待ってから再度お試しください'
    );
  END IF;

  IF public.private_verify_passcode_hash(p_passcode, 'advisor_passcode_hash', 'advisor_passcode') THEN
    v_passcode_tier := 'advisor';
    IF p_role IN ('trainer', 'accompanist') THEN
      v_final_role := p_role;
    ELSE
      v_final_role := 'advisor';
    END IF;
  ELSIF public.private_verify_passcode_hash(p_passcode, 'staff_passcode_hash', 'staff_passcode') THEN
    v_passcode_tier := 'staff';
    IF p_role IN ('trainer', 'accompanist') THEN
      v_final_role := p_role;
    END IF;
  ELSIF public.private_verify_passcode_hash(p_passcode, 'member_passcode_hash', 'member_passcode') THEN
    v_passcode_tier := 'member';
    IF p_role NOT IN ('advisor', 'trainer', 'accompanist') THEN
      v_final_role := 'member';
    END IF;
  END IF;

  IF v_final_role IS NULL THEN
    v_next_fails := CASE
      WHEN v_lock.user_id IS NOT NULL AND (v_lock.locked_until IS NULL OR v_lock.locked_until <= now())
        THEN CASE WHEN v_lock.locked_until IS NOT NULL AND v_lock.locked_until <= now() THEN 1 ELSE v_lock.fail_count + 1 END
      ELSE 1
    END;

    INSERT INTO public.passcode_attempt_locks (user_id, fail_count, locked_until, updated_at)
    VALUES (
      v_uid,
      v_next_fails,
      CASE WHEN v_next_fails >= 5 THEN now() + interval '15 minutes' ELSE NULL END,
      now()
    )
    ON CONFLICT (user_id) DO UPDATE SET
      fail_count = EXCLUDED.fail_count,
      locked_until = EXCLUDED.locked_until,
      updated_at = now();

    IF v_next_fails >= 5 THEN
      INSERT INTO public.security_audit_logs (actor_id, action, target_user_id, meta)
      VALUES (v_uid, 'passcode_lockout', v_uid, jsonb_build_object('requested_role', COALESCE(p_role, 'member'), 'fail_count', v_next_fails));
    END IF;

    RETURN jsonb_build_object('ok', false, 'error', v_common_err);
  END IF;

  v_is_staff_no_cohort := (v_final_role IN ('advisor', 'trainer', 'accompanist'));

  IF NOT v_is_staff_no_cohort THEN
    IF (p_class_no IS NOT NULL AND (p_class_no < 1 OR p_class_no > 20))
       OR (p_seat_no IS NOT NULL AND (p_seat_no < 1 OR p_seat_no > 60)) THEN
      RETURN jsonb_build_object('ok', false, 'error', '組・出席番号を正しく入力してください');
    END IF;
  END IF;

  DELETE FROM public.passcode_attempt_locks WHERE user_id = v_uid;

  v_email := COALESCE(auth.jwt() ->> 'email', '');
  v_default_nick := CASE v_final_role
    WHEN 'advisor' THEN '顧問'
    WHEN 'trainer' THEN 'ボイストレーナー'
    WHEN 'accompanist' THEN '伴奏者'
    ELSE '部員'
  END;

  -- Step A: 未紐づけの事前作成アカウント候補を検出（「これあなたですか？」確認）
  IF p_claim_placeholder_id IS NULL AND NOT COALESCE(p_skip_claim, false) AND v_final_role <> 'advisor' THEN
    v_norm_nick := regexp_replace(lower(COALESCE(p_nickname, '')), '[\s　]+', '', 'g');

    IF v_is_staff_no_cohort THEN
      SELECT COALESCE(
        jsonb_agg(to_jsonb(c) ORDER BY c.score DESC, c.updated_at DESC),
        '[]'::jsonb
      )
      INTO v_candidates
      FROM (
        SELECT
          p.id,
          p.nickname,
          p.cohort,
          p.part,
          p.role,
          COALESCE(p.sub_roles, '[]'::jsonb) AS sub_roles,
          p.class_no,
          p.seat_no,
          (
            SELECT count(*)::integer
            FROM public.admin_tasks t
            WHERE (jsonb_typeof(t.assignee_ids) = 'array' AND t.assignee_ids ? p.id::text)
               OR (jsonb_typeof(t.subtasks) = 'array' AND t.subtasks::text LIKE '%' || p.id::text || '%')
          ) AS task_count,
          CASE
            WHEN v_norm_nick <> '' AND regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g') = v_norm_nick THEN 100
            WHEN length(v_norm_nick) >= 2 AND length(regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g')) >= 2
              AND (
                strpos(regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g'), v_norm_nick) > 0
                OR strpos(v_norm_nick, regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g')) > 0
              ) THEN 70
            ELSE 30
          END AS score,
          p.updated_at
        FROM public.profiles p
        WHERE COALESCE(p.is_placeholder, false) = true
          AND p.auth_user_id IS NULL
          AND COALESCE(p.member_status, 'active') <> 'retired'
          AND p.role = v_final_role
          AND p.cohort IS NULL
        ORDER BY score DESC, p.updated_at DESC
        LIMIT 5
      ) c;
    ELSE
      SELECT COALESCE(
        jsonb_agg(to_jsonb(c) ORDER BY c.score DESC, c.updated_at DESC),
        '[]'::jsonb
      )
      INTO v_candidates
      FROM (
        SELECT
          p.id,
          p.nickname,
          p.cohort,
          p.part,
          p.role,
          COALESCE(p.sub_roles, '[]'::jsonb) AS sub_roles,
          p.class_no,
          p.seat_no,
          (
            SELECT count(*)::integer
            FROM public.admin_tasks t
            WHERE (jsonb_typeof(t.assignee_ids) = 'array' AND t.assignee_ids ? p.id::text)
               OR (jsonb_typeof(t.subtasks) = 'array' AND t.subtasks::text LIKE '%' || p.id::text || '%')
          ) AS task_count,
          GREATEST(
            CASE WHEN v_norm_nick <> '' AND regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g') = v_norm_nick THEN 100 ELSE 0 END,
            CASE WHEN p_cohort IS NOT NULL AND p_class_no IS NOT NULL AND p_seat_no IS NOT NULL
                   AND p.cohort = p_cohort AND p.class_no = p_class_no AND p.seat_no = p_seat_no THEN 95 ELSE 0 END,
            CASE WHEN length(v_norm_nick) >= 2 AND length(regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g')) >= 2
                   AND (
                     strpos(regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g'), v_norm_nick) > 0
                     OR strpos(v_norm_nick, regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g')) > 0
                   ) THEN 75 ELSE 0 END,
            CASE WHEN (p.cohort IS NULL OR p_cohort IS NULL OR p.cohort = p_cohort)
                   AND length(v_norm_nick) >= 2 AND length(regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g')) >= 2
                   AND (
                     left(regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g'), 2) = left(v_norm_nick, 2)
                     OR right(regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g'), 2) = right(v_norm_nick, 2)
                   ) THEN 40 ELSE 0 END
          ) AS score,
          p.updated_at
        FROM public.profiles p
        WHERE COALESCE(p.is_placeholder, false) = true
          AND p.auth_user_id IS NULL
          AND COALESCE(p.member_status, 'active') <> 'retired'
          AND p.role NOT IN ('advisor', 'trainer')
          AND NOT (p.role = 'accompanist' AND p.cohort IS NULL)
          AND (
            (v_norm_nick <> '' AND regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g') = v_norm_nick)
            OR (
              p_cohort IS NOT NULL AND p_class_no IS NOT NULL AND p_seat_no IS NOT NULL
              AND p.cohort = p_cohort AND p.class_no = p_class_no AND p.seat_no = p_seat_no
            )
            OR (
              length(v_norm_nick) >= 2 AND length(regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g')) >= 2
              AND (
                strpos(regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g'), v_norm_nick) > 0
                OR strpos(v_norm_nick, regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g')) > 0
              )
            )
            OR (
              (p.cohort IS NULL OR p_cohort IS NULL OR p.cohort = p_cohort)
              AND length(v_norm_nick) >= 2 AND length(regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g')) >= 2
              AND (
                left(regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g'), 2) = left(v_norm_nick, 2)
                OR right(regexp_replace(lower(COALESCE(p.nickname, '')), '[\s　]+', '', 'g'), 2) = right(v_norm_nick, 2)
              )
            )
          )
        ORDER BY score DESC, p.updated_at DESC
        LIMIT 5
      ) c;
    END IF;

    IF jsonb_array_length(v_candidates) > 0 THEN
      RETURN jsonb_build_object(
        'ok', true,
        'needs_claim_confirm', true,
        'candidates', v_candidates
      );
    END IF;
  END IF;

  -- Step B: 事前作成アカウントとの本人紐づけ＆全参照の原子的統合
  IF p_claim_placeholder_id IS NOT NULL THEN
    SELECT * INTO v_ph
    FROM public.profiles
    WHERE id = p_claim_placeholder_id
    FOR UPDATE;

    IF v_ph.id IS NULL
       OR NOT COALESCE(v_ph.is_placeholder, false)
       OR v_ph.auth_user_id IS NOT NULL
       OR COALESCE(v_ph.member_status, 'active') = 'retired' THEN
      RETURN jsonb_build_object('ok', false, 'error', '選択した事前作成アカウントは既に紐づけ済みか存在しません');
    END IF;

    IF v_ph.role = 'advisor' THEN
      RETURN jsonb_build_object('ok', false, 'error', '顧問アカウントへの紐づけはできません');
    END IF;

    IF v_is_staff_no_cohort THEN
      IF NOT (v_ph.role IN ('trainer', 'accompanist') AND v_ph.cohort IS NULL) THEN
        RETURN jsonb_build_object('ok', false, 'error', '選択したアカウント区分と合言葉が一致しません');
      END IF;
      IF v_passcode_tier = 'staff' AND v_ph.role <> v_final_role THEN
        RETURN jsonb_build_object('ok', false, 'error', '選択したスタッフ区分と事前作成アカウントの区分が一致しません');
      END IF;
    ELSE
      IF v_ph.role IN ('advisor', 'trainer') OR (v_ph.role = 'accompanist' AND v_ph.cohort IS NULL) THEN
        RETURN jsonb_build_object('ok', false, 'error', '部員用合言葉では指導・外部スタッフ枠へ紐づけできません');
      END IF;
    END IF;

    v_old_id := v_ph.id;
    v_old_txt := v_old_id::text;
    v_uid_txt := v_uid::text;

    v_claim_nick := COALESCE(NULLIF(TRIM(p_nickname), ''), NULLIF(TRIM(v_ph.nickname), ''), v_default_nick);
    v_claim_role := COALESCE(NULLIF(v_ph.role, ''), v_final_role);
    v_claim_part := CASE WHEN v_is_staff_no_cohort THEN '' ELSE COALESCE(NULLIF(TRIM(p_part), ''), COALESCE(v_ph.part, '')) END;
    v_claim_cohort := CASE WHEN v_is_staff_no_cohort THEN NULL ELSE COALESCE(p_cohort, v_ph.cohort) END;
    v_claim_class := CASE WHEN v_is_staff_no_cohort THEN NULL ELSE COALESCE(p_class_no, v_ph.class_no) END;
    v_claim_seat := CASE WHEN v_is_staff_no_cohort THEN NULL ELSE COALESCE(p_seat_no, v_ph.seat_no) END;

    INSERT INTO public.profiles (
      id, auth_user_id, is_placeholder, email, nickname, part, cohort, class_no, seat_no,
      role, sub_roles, song_parts, birth_month, birth_day, calendar_mark,
      member_status, is_approved, updated_at
    )
    VALUES (
      v_uid, v_uid, false, COALESCE(v_email, ''), v_claim_nick, v_claim_part,
      v_claim_cohort, v_claim_class, v_claim_seat, v_claim_role,
      COALESCE(v_ph.sub_roles, '[]'::jsonb),
      COALESCE(v_ph.song_parts, '{}'::jsonb),
      v_ph.birth_month, v_ph.birth_day, v_ph.calendar_mark,
      'active', true, now()
    )
    RETURNING * INTO v_existing;

    PERFORM set_config('app.choirlog_claim_merge', '1', true);

    -- 1. admin_tasks（作成者・完了者・親担当・サブタスク担当/完了者・コメント投稿者）
    UPDATE public.admin_tasks SET created_by = v_uid WHERE created_by = v_old_id;
    UPDATE public.admin_tasks SET completed_by = v_uid WHERE completed_by = v_old_id;

    FOR v_task IN
      SELECT id, assignee_ids, subtasks, comments
      FROM public.admin_tasks
      WHERE (jsonb_typeof(assignee_ids) = 'array' AND assignee_ids ? v_old_txt)
         OR (subtasks IS NOT NULL AND subtasks::text LIKE '%' || v_old_txt || '%')
         OR (comments IS NOT NULL AND comments::text LIKE '%' || v_old_txt || '%')
      FOR UPDATE
    LOOP
      SELECT COALESCE(jsonb_agg(DISTINCT val), '[]'::jsonb)
      INTO v_new_assignees
      FROM (
        SELECT CASE WHEN elem = v_old_txt THEN v_uid_txt ELSE elem END AS val
        FROM jsonb_array_elements_text(
          CASE WHEN jsonb_typeof(v_task.assignee_ids) = 'array' THEN v_task.assignee_ids ELSE '[]'::jsonb END
        ) AS elem
      ) s
      WHERE val IS NOT NULL AND val <> '';

      SELECT COALESCE(
        jsonb_agg(
          CASE
            WHEN jsonb_typeof(sub_elem) = 'object' THEN
              (
                CASE
                  WHEN jsonb_typeof(sub_elem -> 'assignee_ids') = 'array' THEN
                    jsonb_set(
                      sub_elem,
                      '{assignee_ids}',
                      COALESCE((
                        SELECT jsonb_agg(DISTINCT sval)
                        FROM (
                          SELECT CASE WHEN a = v_old_txt THEN v_uid_txt ELSE a END AS sval
                          FROM jsonb_array_elements_text(sub_elem -> 'assignee_ids') AS a
                        ) sa
                        WHERE sval IS NOT NULL AND sval <> ''
                      ), '[]'::jsonb),
                      true
                    )
                  ELSE sub_elem
                END
              )
              || (CASE WHEN COALESCE(sub_elem ->> 'assignee_id', '') = v_old_txt THEN jsonb_build_object('assignee_id', v_uid_txt) ELSE '{}'::jsonb END)
              || (CASE WHEN COALESCE(sub_elem ->> 'done_by', '') = v_old_txt THEN jsonb_build_object('done_by', v_uid_txt) ELSE '{}'::jsonb END)
            ELSE sub_elem
          END
        ),
        '[]'::jsonb
      )
      INTO v_new_subs
      FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(v_task.subtasks) = 'array' THEN v_task.subtasks ELSE '[]'::jsonb END
      ) AS sub_elem;

      v_new_comments := CASE
        WHEN v_task.comments IS NOT NULL AND v_task.comments::text LIKE '%' || v_old_txt || '%'
          THEN replace(v_task.comments::text, '"' || v_old_txt || '"', '"' || v_uid_txt || '"')::jsonb
        ELSE v_task.comments
      END;

      UPDATE public.admin_tasks
      SET assignee_ids = v_new_assignees,
          subtasks = v_new_subs,
          comments = v_new_comments,
          updated_at = now()
      WHERE id = v_task.id;
    END LOOP;

    -- 2. absences
    IF to_regclass('public.absences') IS NOT NULL THEN
      UPDATE public.absences SET member_id = v_uid, member_name = v_claim_nick WHERE member_id = v_old_id;
      UPDATE public.absences SET reported_by = v_uid WHERE reported_by = v_old_id;
    END IF;

    -- 3. memos & advisor_messages
    IF to_regclass('public.memos') IS NOT NULL THEN
      UPDATE public.memos SET author_id = v_uid WHERE author_id = v_old_id;
    END IF;
    IF to_regclass('public.advisor_messages') IS NOT NULL THEN
      UPDATE public.advisor_messages SET author_id = v_uid WHERE author_id = v_old_id;
    END IF;

    -- 4. advisor_collections.entries
    IF to_regclass('public.advisor_collections') IS NOT NULL THEN
      UPDATE public.advisor_collections
      SET entries = replace(entries::text, '"' || v_old_txt || '"', '"' || v_uid_txt || '"')::jsonb
      WHERE entries IS NOT NULL AND entries::text LIKE '%' || v_old_txt || '%';
    END IF;

    -- 5. choir_events.day_schedule & daily_plans.(day_schedule, part_plans)
    IF to_regclass('public.choir_events') IS NOT NULL THEN
      UPDATE public.choir_events
      SET day_schedule = replace(day_schedule::text, '"' || v_old_txt || '"', '"' || v_uid_txt || '"')::jsonb
      WHERE day_schedule IS NOT NULL AND day_schedule::text LIKE '%' || v_old_txt || '%';
    END IF;
    IF to_regclass('public.daily_plans') IS NOT NULL THEN
      UPDATE public.daily_plans
      SET day_schedule = CASE
            WHEN day_schedule IS NOT NULL AND day_schedule::text LIKE '%' || v_old_txt || '%'
              THEN replace(day_schedule::text, '"' || v_old_txt || '"', '"' || v_uid_txt || '"')::jsonb
            ELSE day_schedule
          END,
          part_plans = CASE
            WHEN part_plans IS NOT NULL AND part_plans::text LIKE '%' || v_old_txt || '%'
              THEN replace(part_plans::text, '"' || v_old_txt || '"', '"' || v_uid_txt || '"')::jsonb
            ELSE part_plans
          END
      WHERE (day_schedule IS NOT NULL AND day_schedule::text LIKE '%' || v_old_txt || '%')
         OR (part_plans IS NOT NULL AND part_plans::text LIKE '%' || v_old_txt || '%');
    END IF;

    -- 6. advisor_office_settings.(lecturer_profiles, circulation_members)
    IF to_regclass('public.advisor_office_settings') IS NOT NULL THEN
      UPDATE public.advisor_office_settings
      SET lecturer_profiles = CASE
            WHEN lecturer_profiles IS NOT NULL AND lecturer_profiles::text LIKE '%' || v_old_txt || '%'
              THEN replace(lecturer_profiles::text, '"' || v_old_txt || '"', '"' || v_uid_txt || '"')::jsonb
            ELSE lecturer_profiles
          END,
          circulation_members = CASE
            WHEN circulation_members IS NOT NULL AND circulation_members::text LIKE '%' || v_old_txt || '%'
              THEN replace(circulation_members::text, '"' || v_old_txt || '"', '"' || v_uid_txt || '"')::jsonb
            ELSE circulation_members
          END
      WHERE (lecturer_profiles IS NOT NULL AND lecturer_profiles::text LIKE '%' || v_old_txt || '%')
         OR (circulation_members IS NOT NULL AND circulation_members::text LIKE '%' || v_old_txt || '%');
    END IF;

    -- 事前作成枠を削除
    DELETE FROM public.profiles WHERE id = v_old_id AND is_placeholder = true;

    PERFORM set_config('app.choirlog_claim_merge', '', true);

    IF to_regclass('public.security_audit_logs') IS NOT NULL THEN
      INSERT INTO public.security_audit_logs (actor_id, action, target_user_id, meta)
      VALUES (
        v_uid,
        'claim_placeholder_profile',
        v_uid,
        jsonb_build_object('claimed_from_id', v_old_id, 'assigned_role', v_claim_role)
      );
    END IF;

    SELECT * INTO v_existing FROM public.profiles WHERE id = v_uid;

    RETURN jsonb_build_object(
      'ok', true,
      'claimed_from_id', v_old_id,
      'profile', to_jsonb(v_existing)
    );
  END IF;

  -- Step C: 通常の新規プロフィール作成
  INSERT INTO public.profiles (
    id, auth_user_id, is_placeholder, email, nickname, part, cohort,
    class_no, seat_no, role, member_status, is_approved, updated_at
  )
  VALUES (
    v_uid,
    v_uid,
    false,
    COALESCE(v_email, ''),
    COALESCE(NULLIF(TRIM(p_nickname), ''), v_default_nick),
    CASE WHEN v_is_staff_no_cohort THEN '' ELSE COALESCE(NULLIF(TRIM(p_part), ''), '') END,
    CASE WHEN v_is_staff_no_cohort THEN NULL ELSE p_cohort END,
    CASE WHEN v_is_staff_no_cohort THEN NULL ELSE p_class_no END,
    CASE WHEN v_is_staff_no_cohort THEN NULL ELSE p_seat_no END,
    v_final_role,
    'active',
    TRUE,
    NOW()
  );

  INSERT INTO public.security_audit_logs (actor_id, action, target_user_id, meta)
  VALUES (v_uid, 'activate_member_profile', v_uid, jsonb_build_object('assigned_role', v_final_role));

  SELECT * INTO v_existing FROM public.profiles WHERE id = v_uid;

  RETURN jsonb_build_object(
    'ok', true,
    'profile', to_jsonb(v_existing)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.activate_member_profile(text, text, text, integer, text, integer, integer, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_member_profile(text, text, text, integer, text, integer, integer, uuid, boolean) TO authenticated;

NOTIFY pgrst, 'reload schema';
