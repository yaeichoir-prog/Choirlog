-- ============================================================================
-- ChoirLog v20.134 (Phase 0 Security Hardening)
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-31（冪等・再実行可能・非破壊）
-- 収録イシュー:
--   #013 calendar_outbox lease_expires_at / processing 状態拡張
--   #018 muse_requests active 部分ユニークインデックス
--   #028 admin_tasks.subtasks の顧問専用サブタスク直接SELECT/Realtime露出遮断
--   #029 非顧問による顧問専用サブタスク含む親タスクDELETE遮断
--   #030 exercises 直接書込み承認偽装防止トリガー + review_exercise_atomic RPC
--   #031 daily_plans 承認済本体改ざん降格トリガー + review_daily_plan_atomic RPC
--   #032 update_admin_task_status_atomic / update_admin_subtask_atomic 厳格化
--   #033 memos author_id NULL投稿禁止 + author_id 改ざん防止トリガー
--   #037 JST基準日付デフォルト & admin_tasks.fiscal_year 4月始まり年度式統一
--   #042 advisor_messages 旧SELECTポリシーDROP & INSERT retired除外
--   #094 日程シフト時トランザクションローカルGUCによる顧問専用期限同期
--   #102 update_absence_note_atomic & __CLEAR__ クリアプロトコル
--   #138 save_admin_task_atomic 新規サブタスク検証サニタイズ & JST年度デフォルト
--   #149 基本ロール判定ヘルパー群の retired 除外統一
--   #245 app_locks.expires_at 列保証
--   #250 delete_song_atomic JSONB厳密一致
--   #275 storage.objects event_schedules_insert 権限厳格化
--   #279 save_part_plan_atomic / update_my_song_parts retired排除 & 俳優名サーバー決定
--   #280 notify_on_admin_tasks_change INSERT 通知宛先絞り込み
--   #297 retired の profiles / notification_reads / push_subscriptions 書込遮断
--   #298 最後の現役顧問降格・引退・削除ロックアウト防止
--   #300 push_on_notification_insert 本番URLハードコード撤去
--   #398 toggle_day_schedule_task_check 日付パース保護 & 下書きチェック制限
-- ============================================================================

-- ============================================================================
-- 1. 基本ロール・ライフサイクル判定ヘルパーの正本化（#149, #300）
-- ============================================================================
CREATE OR REPLACE FUNCTION public.is_active_approved_member()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (SELECT auth.uid())
      AND is_approved = TRUE
      AND COALESCE(member_status, 'active'::text) <> 'retired'::text
  );
$function$;

CREATE OR REPLACE FUNCTION public.is_advisor()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (SELECT auth.uid())
      AND is_approved = TRUE
      AND COALESCE(member_status, 'active'::text) <> 'retired'::text
      AND role = 'advisor'::text
  );
$function$;

CREATE OR REPLACE FUNCTION public.is_advisor_or_external_staff()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (SELECT auth.uid())
      AND is_approved = TRUE
      AND COALESCE(member_status, 'active'::text) <> 'retired'::text
      AND (
        role IN ('advisor'::text, 'trainer'::text)
        OR (role = 'accompanist'::text AND cohort IS NULL)
      )
  );
$function$;

CREATE OR REPLACE FUNCTION public.my_profile_role()
RETURNS text
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT role FROM public.profiles
  WHERE id = (SELECT auth.uid())
    AND is_approved = TRUE
    AND COALESCE(member_status, 'active'::text) <> 'retired'::text
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.my_profile_sub_roles()
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE(sub_roles, '[]'::jsonb) FROM public.profiles
  WHERE id = (SELECT auth.uid())
    AND is_approved = TRUE
    AND COALESCE(member_status, 'active'::text) <> 'retired'::text
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.my_profile_member_status()
RETURNS text
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE(member_status, 'active'::text) FROM public.profiles
  WHERE id = (SELECT auth.uid())
    AND is_approved = TRUE
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.has_role(target_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (SELECT auth.uid())
      AND is_approved = TRUE
      AND COALESCE(member_status, 'active'::text) <> 'retired'::text
      AND (
        role IN ('advisor'::text, 'trainer'::text)
        OR (role = 'accompanist'::text AND cohort IS NULL)
        OR role = ANY(target_roles)
      )
  );
$function$;

CREATE OR REPLACE FUNCTION public.has_sub_role(target_sub_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (SELECT auth.uid())
      AND is_approved = TRUE
      AND COALESCE(member_status, 'active'::text) <> 'retired'::text
      AND jsonb_typeof(sub_roles) = 'array'
      AND sub_roles ?| target_sub_roles
  );
$function$;

CREATE OR REPLACE FUNCTION public.can_manage_admin_tasks()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (SELECT auth.uid())
      AND is_approved = TRUE
      AND COALESCE(member_status, 'active'::text) <> 'retired'::text
      AND (
        role IN ('advisor'::text, 'trainer'::text, 'conductor'::text)
        OR (role = 'accompanist'::text AND cohort IS NULL)
        OR (jsonb_typeof(sub_roles) = 'array' AND sub_roles ?| ARRAY['president'::text, 'vicePresident'::text])
      )
  );
$function$;

CREATE OR REPLACE FUNCTION public.can_manage_member_roles()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (SELECT auth.uid())
      AND is_approved = TRUE
      AND COALESCE(member_status, 'active'::text) <> 'retired'::text
      AND (
        role IN ('advisor'::text, 'conductor'::text)
        OR (jsonb_typeof(sub_roles) = 'array' AND sub_roles ?| ARRAY['president'::text, 'vicePresident'::text])
      )
  );
$function$;

CREATE OR REPLACE FUNCTION public.can_manage_events()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT (
    public.can_manage_admin_tasks()
    OR (
      public.is_active_approved_member()
      AND public.has_role(ARRAY['partLeader'::text])
    )
  );
$function$;

REVOKE ALL ON FUNCTION public.is_active_approved_member() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_approved_member() TO authenticated;
REVOKE ALL ON FUNCTION public.is_advisor() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_advisor() TO authenticated;
REVOKE ALL ON FUNCTION public.is_advisor_or_external_staff() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_advisor_or_external_staff() TO authenticated;
REVOKE ALL ON FUNCTION public.my_profile_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_profile_role() TO authenticated;
REVOKE ALL ON FUNCTION public.my_profile_sub_roles() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_profile_sub_roles() TO authenticated;
REVOKE ALL ON FUNCTION public.my_profile_member_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_profile_member_status() TO authenticated;
REVOKE ALL ON FUNCTION public.has_role(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(text[]) TO authenticated;
REVOKE ALL ON FUNCTION public.has_sub_role(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_sub_role(text[]) TO authenticated;
REVOKE ALL ON FUNCTION public.can_manage_admin_tasks() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_admin_tasks() TO authenticated;
REVOKE ALL ON FUNCTION public.can_manage_member_roles() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_member_roles() TO authenticated;
REVOKE ALL ON FUNCTION public.can_manage_events() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_events() TO authenticated;

-- ============================================================================
-- 2. 最後の現役顧問ロックアウト防止 ＆ 引退者の自己更新遮断（#298, #297）
-- ============================================================================
CREATE OR REPLACE FUNCTION public.guard_profiles_privilege_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_is_adv boolean;
  v_can_manage boolean;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  -- 最後の現役承認済み顧問の降格・引退・未承認化を全経路（顧問自身含む）で遮断
  IF OLD.role = 'advisor'::text
     AND OLD.is_approved = TRUE
     AND COALESCE(OLD.member_status, 'active'::text) <> 'retired'::text
     AND (
       NEW.role IS DISTINCT FROM 'advisor'::text
       OR NEW.is_approved IS DISTINCT FROM TRUE
       OR COALESCE(NEW.member_status, 'active'::text) = 'retired'::text
     )
  THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id <> OLD.id
        AND p.role = 'advisor'::text
        AND p.is_approved = TRUE
        AND COALESCE(p.member_status, 'active'::text) <> 'retired'::text
    ) THEN
      RAISE EXCEPTION '最後の現役顧問は役職変更・引退できません（先に後任顧問を設定してください）';
    END IF;
  END IF;

  v_is_adv := public.is_advisor();
  IF v_is_adv THEN
    RETURN NEW;
  END IF;

  IF NEW.is_approved IS DISTINCT FROM OLD.is_approved THEN
    RAISE EXCEPTION '承認状態（is_approved）の変更は顧問専用です';
  END IF;

  v_can_manage := public.can_manage_member_roles();

  IF NOT v_can_manage THEN
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION '役職（role）の自己変更はできません';
    END IF;
    IF COALESCE(NEW.sub_roles, '[]'::jsonb) IS DISTINCT FROM COALESCE(OLD.sub_roles, '[]'::jsonb) THEN
      RAISE EXCEPTION '兼任役職（sub_roles）の自己変更はできません';
    END IF;
    IF COALESCE(NEW.member_status, 'active'::text) IS DISTINCT FROM COALESCE(OLD.member_status, 'active'::text) THEN
      RAISE EXCEPTION '在籍状態（member_status）の自己変更はできません';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.role IN ('advisor'::text, 'trainer'::text)
     OR (OLD.role = 'accompanist'::text AND OLD.cohort IS NULL) THEN
    IF NEW.id <> v_uid THEN
      RAISE EXCEPTION '顧問・外部指導スタッフのプロフィールは変更できません';
    END IF;
  END IF;

  IF NEW.role IN ('advisor'::text, 'trainer'::text)
     AND NEW.role IS DISTINCT FROM OLD.role THEN
    RAISE EXCEPTION '顧問・トレーナー権限の付与は顧問専用です';
  END IF;

  IF NEW.role = 'accompanist'::text AND NEW.cohort IS NULL
     AND NOT (OLD.role = 'accompanist'::text AND OLD.cohort IS NULL) THEN
    RAISE EXCEPTION '外部伴奏者権限の付与は顧問専用です';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_profiles_privilege_columns() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.guard_profiles_prevent_last_advisor_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RETURN OLD;
  END IF;

  IF OLD.role = 'advisor'::text
     AND OLD.is_approved = TRUE
     AND COALESCE(OLD.member_status, 'active'::text) <> 'retired'::text
  THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id <> OLD.id
        AND p.role = 'advisor'::text
        AND p.is_approved = TRUE
        AND COALESCE(p.member_status, 'active'::text) <> 'retired'::text
    ) THEN
      RAISE EXCEPTION '最後の現役顧問は削除できません（先に後任顧問を設定してください）';
    END IF;
  END IF;
  RETURN OLD;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_profiles_prevent_last_advisor_delete() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_profiles_prevent_last_advisor_delete ON public.profiles;
CREATE TRIGGER trg_guard_profiles_prevent_last_advisor_delete
  BEFORE DELETE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_profiles_prevent_last_advisor_delete();

-- profiles_update_self_or_leader: 自己更新に retired 除外を追加
DROP POLICY IF EXISTS profiles_update_self_or_leader ON public.profiles;
CREATE POLICY profiles_update_self_or_leader ON public.profiles
  FOR UPDATE TO authenticated
  USING (
    ((id = (SELECT auth.uid())) AND (is_approved = true) AND (COALESCE(member_status, 'active'::text) <> 'retired'::text))
    OR public.is_advisor()
    OR (
      public.can_manage_member_roles()
      AND role <> ALL (ARRAY['advisor'::text, 'trainer'::text])
      AND NOT (role = 'accompanist'::text AND cohort IS NULL)
    )
  )
  WITH CHECK (
    (is_approved = true)
    AND ((role <> 'advisor'::text) OR public.is_advisor())
    AND (
      (role <> 'trainer'::text)
      OR public.is_advisor()
      OR ((id = (SELECT auth.uid())) AND (public.my_profile_role() = 'trainer'::text))
    )
    AND (
      NOT (role = 'accompanist'::text AND cohort IS NULL)
      OR public.is_advisor()
      OR ((id = (SELECT auth.uid())) AND public.is_advisor_or_external_staff())
    )
    AND (
      (role <> 'accompanist'::text)
      OR public.can_manage_member_roles()
      OR ((id = (SELECT auth.uid())) AND (public.my_profile_role() = 'accompanist'::text))
    )
    AND (
      public.is_advisor()
      OR public.can_manage_member_roles()
      OR (COALESCE(member_status, 'active'::text) <> 'retired'::text)
    )
    AND (
      public.can_manage_member_roles()
      OR (
        role = public.my_profile_role()
        AND COALESCE(sub_roles, '[]'::jsonb) = COALESCE(public.my_profile_sub_roles(), '[]'::jsonb)
        AND COALESCE(member_status, 'active'::text) = COALESCE(public.my_profile_member_status(), 'active'::text)
      )
    )
  );

-- notification_reads: 現役承認メンバー限定
DO $$
BEGIN
  IF to_regclass('public.notification_reads') IS NOT NULL THEN
    DROP POLICY IF EXISTS notification_reads_own_select ON public.notification_reads;
    CREATE POLICY notification_reads_own_select ON public.notification_reads
      FOR SELECT TO authenticated
      USING (public.is_active_approved_member() AND user_id = (SELECT auth.uid()));

    DROP POLICY IF EXISTS notification_reads_own_insert ON public.notification_reads;
    CREATE POLICY notification_reads_own_insert ON public.notification_reads
      FOR INSERT TO authenticated
      WITH CHECK (public.is_active_approved_member() AND user_id = (SELECT auth.uid()));

    DROP POLICY IF EXISTS notification_reads_own_delete ON public.notification_reads;
    CREATE POLICY notification_reads_own_delete ON public.notification_reads
      FOR DELETE TO authenticated
      USING (public.is_active_approved_member() AND user_id = (SELECT auth.uid()));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.mark_notifications_read(p_notif_ids text[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_my_role text;
  v_count integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_approved_member() THEN
    RAISE EXCEPTION '権限がありません';
  END IF;

  IF p_notif_ids IS NULL OR COALESCE(array_length(p_notif_ids, 1), 0) = 0 THEN
    RETURN 0;
  END IF;

  v_my_role := COALESCE(public.my_profile_role(), '');

  INSERT INTO public.notification_reads (notification_id, user_id, read_at)
  SELECT n.id, v_uid, now()
  FROM public.notifications n
  WHERE n.id = ANY(p_notif_ids)
    AND (
      n.target_user_id = v_uid
      OR (n.target_user_id IS NULL AND (n.target_role = 'all' OR n.target_role = v_my_role))
    )
  ON CONFLICT (notification_id, user_id) DO NOTHING;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.mark_notifications_read(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_notifications_read(text[]) TO authenticated;

-- push_subscriptions: SELECT/INSERT/UPDATE は現役限定、DELETE はログアウト時の自己解除用に本人のみ維持
DO $$
DECLARE
  v_pol record;
BEGIN
  IF to_regclass('public.push_subscriptions') IS NOT NULL THEN
    FOR v_pol IN
      SELECT policyname FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'push_subscriptions'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.push_subscriptions', v_pol.policyname);
    END LOOP;

    CREATE POLICY push_subscriptions_select_own ON public.push_subscriptions
      FOR SELECT TO authenticated
      USING (public.is_active_approved_member() AND user_id = (SELECT auth.uid()));

    CREATE POLICY push_subscriptions_insert_own ON public.push_subscriptions
      FOR INSERT TO authenticated
      WITH CHECK (public.is_active_approved_member() AND user_id = (SELECT auth.uid()));

    CREATE POLICY push_subscriptions_update_own ON public.push_subscriptions
      FOR UPDATE TO authenticated
      USING (public.is_active_approved_member() AND user_id = (SELECT auth.uid()))
      WITH CHECK (public.is_active_approved_member() AND user_id = (SELECT auth.uid()));

    CREATE POLICY push_subscriptions_delete_own ON public.push_subscriptions
      FOR DELETE TO authenticated
      USING (user_id = (SELECT auth.uid()));
  END IF;
END $$;

-- ============================================================================
-- 3. advisor_messages 旧SELECTポリシー除去 & INSERT retired 除外（#042）
-- ============================================================================
DROP POLICY IF EXISTS advisor_messages_select_strict ON public.advisor_messages;
DROP POLICY IF EXISTS advisor_messages_insert_member ON public.advisor_messages;
CREATE POLICY advisor_messages_insert_member ON public.advisor_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_approved_member()
    AND (author_id = (SELECT auth.uid()))
  );

-- ============================================================================
-- 4. memos author_id NULL投稿禁止 & 改ざん防止トリガー（#033）
-- ============================================================================
DROP POLICY IF EXISTS memos_insert_member ON public.memos;
CREATE POLICY memos_insert_member ON public.memos
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_approved_member()
    AND (author_id = (SELECT auth.uid()))
    AND (scope <> 'advisor_only'::text OR public.is_advisor())
  );

CREATE OR REPLACE FUNCTION public.guard_memos_author_immutable()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.author_id IS NULL OR NOT public.is_advisor() THEN
      NEW.author_id := v_uid;
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.author_id IS DISTINCT FROM OLD.author_id AND NOT public.is_advisor() THEN
      RAISE EXCEPTION '投稿者ID（author_id）は変更できません' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_memos_author_immutable() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_memos_author_immutable ON public.memos;
CREATE TRIGGER trg_guard_memos_author_immutable
  BEFORE INSERT OR UPDATE ON public.memos
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_memos_author_immutable();

-- ============================================================================
-- 5. admin_tasks 顧問専用サブタスク露出遮断・削除保護・日程同期GUC・RPC厳格化
--    （#028, #029, #094, #032, #138, #280）
-- ============================================================================
CREATE OR REPLACE FUNCTION public.has_advisor_only_subtasks(p_subs jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN p_subs IS NULL OR jsonb_typeof(p_subs) <> 'array' THEN false
    ELSE EXISTS (
      SELECT 1
      FROM jsonb_array_elements(p_subs) AS elem
      WHERE lower(COALESCE(elem ->> 'advisor_only', '')) IN ('true', 't', '1')
    )
  END;
$function$;

REVOKE ALL ON FUNCTION public.has_advisor_only_subtasks(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_advisor_only_subtasks(jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.merge_advisor_only_subtasks_on_date_sync(
  p_old_subs jsonb,
  p_new_subs jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_result jsonb := '[]'::jsonb;
  v_old_arr jsonb := CASE WHEN jsonb_typeof(p_old_subs) = 'array' THEN p_old_subs ELSE '[]'::jsonb END;
  v_new_arr jsonb := CASE WHEN jsonb_typeof(p_new_subs) = 'array' THEN p_new_subs ELSE '[]'::jsonb END;
  v_elem jsonb;
  v_match jsonb;
  v_old_id text;
  v_patched jsonb;
BEGIN
  -- 非顧問から渡された公開サブタスクを採用（advisor_only要素は除外）
  SELECT COALESCE(jsonb_agg(e), '[]'::jsonb)
  INTO v_result
  FROM jsonb_array_elements(v_new_arr) AS e
  WHERE lower(COALESCE(e ->> 'advisor_only', '')) NOT IN ('true', 't', '1');

  -- 既存の顧問専用サブタスクは日付系3キーのみ反映し、その他の全項目をOLDのまま保持
  FOR v_elem IN
    SELECT e FROM jsonb_array_elements(v_old_arr) AS e
    WHERE lower(COALESCE(e ->> 'advisor_only', '')) IN ('true', 't', '1')
  LOOP
    v_patched := v_elem;
    v_old_id := NULLIF(btrim(COALESCE(v_elem ->> 'id', '')), '');
    IF v_old_id IS NOT NULL THEN
      SELECT ne INTO v_match
      FROM jsonb_array_elements(v_new_arr) AS ne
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
    v_patched := jsonb_set(v_patched, '{advisor_only}', 'true'::jsonb, true);
    v_result := v_result || jsonb_build_array(v_patched);
  END LOOP;

  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.merge_advisor_only_subtasks_on_date_sync(jsonb, jsonb) FROM PUBLIC, anon, authenticated;

-- admin_tasks SELECT RLS: 直接SELECT/Realtimeでの顧問専用サブタスク露出を完全遮断（非顧問は get_visible_admin_tasks RPC 経由で公開部のみ取得）
DROP POLICY IF EXISTS admin_tasks_select ON public.admin_tasks;
CREATE POLICY admin_tasks_select ON public.admin_tasks
  FOR SELECT TO authenticated
  USING (
    public.is_active_approved_member()
    AND (
      public.is_advisor()
      OR (
        NOT COALESCE(advisor_only, false)
        AND NOT public.has_advisor_only_subtasks(subtasks)
      )
    )
  );

-- guard_admin_tasks_advisor_only: DELETE時の顧問専用サブタスク保護 + 日程同期GUC対応
CREATE OR REPLACE FUNCTION public.guard_admin_tasks_advisor_only()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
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

      -- 顧問専用親タスクの日程同期時はサブタスクの日付系キーのみ更新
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

-- save_admin_task_atomic: JST 4月始まり年度デフォルト & 新規作成時の顧問確認項目サニタイズ（#138, #037）
CREATE OR REPLACE FUNCTION public.save_admin_task_atomic(
  p_task jsonb,
  p_is_new boolean DEFAULT false,
  p_expected_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_can_manage boolean := public.can_manage_admin_tasks();
  v_is_staff boolean := public.is_advisor_or_external_staff();
  v_is_advisor boolean := public.is_advisor();
  v_id text;
  v_title text;
  v_due date := NULL;
  v_due_offset integer := NULL;
  v_ev_ids jsonb := '[]'::jsonb;
  v_first_ev_id text := NULL;
  v_default_fy integer;
  v_existing public.admin_tasks%ROWTYPE;
  v_old_subs jsonb := '[]'::jsonb;
  v_in_subs jsonb := '[]'::jsonb;
  v_new_clean_subs jsonb := '[]'::jsonb;
  v_merged_subs jsonb := '[]'::jsonb;
  v_new_sub jsonb;
  v_old_sub jsonb;
  v_sub_id text;
  v_existing_sub_count integer := 0;
  v_saved public.admin_tasks%ROWTYPE;
  v_saved_json jsonb;
BEGIN
  IF v_uid IS NULL OR NOT v_can_manage THEN
    RETURN jsonb_build_object('ok', false, 'error', '事務タスクの作成・編集権限がありません');
  END IF;

  IF p_task IS NULL OR jsonb_typeof(p_task) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'error', '事務タスクデータの形式が不正です');
  END IF;

  v_id := btrim(COALESCE(p_task ->> 'id', ''));
  v_title := btrim(COALESCE(p_task ->> 'title', ''));
  IF v_id = '' OR v_title = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'タスクIDとタイトルは必須です');
  END IF;

  IF NULLIF(btrim(COALESCE(p_task ->> 'due_date', '')), '') IS NOT NULL THEN
    BEGIN
      v_due := left(btrim(p_task ->> 'due_date'), 10)::date;
    EXCEPTION WHEN OTHERS THEN
      RETURN jsonb_build_object('ok', false, 'error', '期限日の形式が不正です');
    END;
  END IF;

  IF (p_task ? 'due_offset_days') AND COALESCE(p_task ->> 'due_offset_days', '') ~ '^-?[0-9]+$' THEN
    v_due_offset := (p_task ->> 'due_offset_days')::integer;
  END IF;

  IF jsonb_typeof(p_task -> 'event_ids') = 'array' THEN
    SELECT COALESCE(jsonb_agg(to_jsonb(x)), '[]'::jsonb)
    INTO v_ev_ids
    FROM (
      SELECT DISTINCT btrim(val) AS x
      FROM jsonb_array_elements_text(p_task -> 'event_ids') AS val
      WHERE btrim(val) <> ''
    ) sub;
  ELSIF NULLIF(btrim(COALESCE(p_task ->> 'event_id', '')), '') IS NOT NULL THEN
    v_ev_ids := jsonb_build_array(btrim(p_task ->> 'event_id'));
  END IF;

  IF jsonb_array_length(v_ev_ids) > 0 THEN
    v_first_ev_id := v_ev_ids ->> 0;
  END IF;

  v_default_fy := CASE
    WHEN EXTRACT(MONTH FROM timezone('Asia/Tokyo', now()))::integer >= 4
      THEN EXTRACT(YEAR FROM timezone('Asia/Tokyo', now()))::integer
    ELSE EXTRACT(YEAR FROM timezone('Asia/Tokyo', now()))::integer - 1
  END;

  v_in_subs := CASE WHEN jsonb_typeof(p_task -> 'subtasks') = 'array' THEN p_task -> 'subtasks' ELSE '[]'::jsonb END;
  IF NOT v_is_advisor THEN
    v_in_subs := public.preserve_advisor_only_subtasks('[]'::jsonb, v_in_subs);
  END IF;

  IF p_is_new THEN
    FOR v_new_sub IN SELECT elem FROM jsonb_array_elements(v_in_subs) AS elem LOOP
      IF NOT v_is_staff THEN
        v_new_sub := v_new_sub || jsonb_build_object(
          'verified_by', '',
          'verified_at', NULL,
          'advisor_comment', '',
          'advisor_only', false
        );
      ELSIF NOT v_is_advisor THEN
        v_new_sub := v_new_sub || jsonb_build_object('advisor_only', false);
      END IF;
      v_new_clean_subs := v_new_clean_subs || jsonb_build_array(v_new_sub);
    END LOOP;

    INSERT INTO public.admin_tasks (
      id, title, description, category, event_id, event_ids, template_key,
      fiscal_year, due_date, due_offset_days, priority, assignee_ids, subtasks,
      status, completed_by, completed_at,
      require_submission, submission_prompt, submission_note, submission_url,
      verified_by, verified_at, advisor_comment, advisor_only,
      created_by, created_at, updated_at
    )
    VALUES (
      v_id,
      v_title,
      btrim(COALESCE(p_task ->> 'description', '')),
      btrim(COALESCE(p_task ->> 'category', '')),
      v_first_ev_id,
      v_ev_ids,
      NULLIF(btrim(COALESCE(p_task ->> 'template_key', '')), ''),
      CASE
        WHEN COALESCE(p_task ->> 'fiscal_year', '') ~ '^[0-9]{4}$' THEN (p_task ->> 'fiscal_year')::integer
        ELSE v_default_fy
      END,
      v_due,
      v_due_offset,
      CASE WHEN COALESCE(p_task ->> 'priority', 'normal') IN ('high', 'normal', 'low') THEN p_task ->> 'priority' ELSE 'normal' END,
      CASE WHEN jsonb_typeof(p_task -> 'assignee_ids') = 'array' THEN p_task -> 'assignee_ids' ELSE '[]'::jsonb END,
      v_new_clean_subs,
      'open',
      NULL,
      NULL,
      COALESCE((p_task ->> 'require_submission')::boolean, false),
      btrim(COALESCE(p_task ->> 'submission_prompt', '')),
      '',
      '',
      NULL,
      NULL,
      '',
      CASE WHEN v_is_advisor THEN COALESCE((p_task ->> 'advisor_only')::boolean, false) ELSE false END,
      v_uid,
      now(),
      now()
    )
    RETURNING * INTO v_saved;

    v_saved_json := to_jsonb(v_saved);
    IF NOT v_is_advisor THEN
      v_saved_json := jsonb_set(v_saved_json, '{subtasks}', public.strip_advisor_only_subtasks(v_saved.subtasks), true);
    END IF;
    RETURN jsonb_build_object('ok', true, 'task', v_saved_json);
  END IF;

  SELECT * INTO v_existing
  FROM public.admin_tasks
  WHERE id = v_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', '編集対象の事務タスクが見つかりません（削除された可能性があります）');
  END IF;

  IF COALESCE(v_existing.advisor_only, false) AND NOT v_is_advisor THEN
    RETURN jsonb_build_object('ok', false, 'error', '顧問のみ表示の事務タスクは顧問のみ編集できます');
  END IF;

  v_old_subs := CASE WHEN jsonb_typeof(v_existing.subtasks) = 'array' THEN v_existing.subtasks ELSE '[]'::jsonb END;
  v_existing_sub_count := CASE
    WHEN v_is_advisor THEN COALESCE(jsonb_array_length(v_old_subs), 0)
    ELSE COALESCE(jsonb_array_length(public.strip_advisor_only_subtasks(v_old_subs)), 0)
  END;

  IF p_expected_updated_at IS NOT NULL AND v_existing.updated_at IS NOT NULL THEN
    IF date_trunc('milliseconds', v_existing.updated_at) <> date_trunc('milliseconds', p_expected_updated_at) THEN
      IF v_existing.title IS DISTINCT FROM COALESCE(p_task ->> '_base_title', v_existing.title)
         OR v_existing.due_date::text IS DISTINCT FROM COALESCE(NULLIF(p_task ->> '_base_due_date', ''), v_existing.due_date::text)
         OR (
           p_task ? '_base_subtask_count'
           AND v_existing_sub_count <> COALESCE((p_task ->> '_base_subtask_count')::integer, -1)
         )
      THEN
        v_saved_json := to_jsonb(v_existing);
        IF NOT v_is_advisor THEN
          v_saved_json := jsonb_set(v_saved_json, '{subtasks}', public.strip_advisor_only_subtasks(v_existing.subtasks), true);
        END IF;
        RETURN jsonb_build_object(
          'ok', false,
          'code', 'CONFLICT',
          'error', '他のメンバーが直前にこの事務タスクの構成を更新しました。最新状態を読み込みましたので確認して再度保存してください',
          'current', v_saved_json
        );
      END IF;
    END IF;
  END IF;

  FOR v_new_sub IN SELECT elem FROM jsonb_array_elements(v_in_subs) AS elem LOOP
    v_sub_id := btrim(COALESCE(v_new_sub ->> 'id', ''));
    v_old_sub := NULL;
    IF v_sub_id <> '' THEN
      SELECT o INTO v_old_sub
      FROM jsonb_array_elements(v_old_subs) AS o
      WHERE COALESCE(o ->> 'id', '') = v_sub_id
      LIMIT 1;
    END IF;

    IF v_old_sub IS NOT NULL THEN
      IF NOT v_is_advisor AND lower(COALESCE(v_old_sub ->> 'advisor_only', '')) IN ('true', 't', '1') THEN
        CONTINUE;
      END IF;
      v_merged_subs := v_merged_subs || jsonb_build_array(
        v_new_sub || jsonb_build_object(
          'done', COALESCE((v_old_sub ->> 'done')::boolean, false),
          'done_by', COALESCE(v_old_sub ->> 'done_by', ''),
          'done_at', CASE WHEN v_old_sub -> 'done_at' IS NULL THEN 'null'::jsonb ELSE v_old_sub -> 'done_at' END,
          'submission_note', COALESCE(v_old_sub ->> 'submission_note', ''),
          'submission_url', COALESCE(v_old_sub ->> 'submission_url', ''),
          'verified_by', COALESCE(v_old_sub ->> 'verified_by', ''),
          'verified_at', CASE WHEN v_old_sub -> 'verified_at' IS NULL THEN 'null'::jsonb ELSE v_old_sub -> 'verified_at' END,
          'advisor_comment', COALESCE(v_old_sub ->> 'advisor_comment', ''),
          'advisor_only', CASE
            WHEN v_is_advisor AND (v_new_sub ? 'advisor_only') THEN lower(COALESCE(v_new_sub ->> 'advisor_only', '')) IN ('true', 't', '1')
            ELSE lower(COALESCE(v_old_sub ->> 'advisor_only', '')) IN ('true', 't', '1')
          END
        )
      );
    ELSE
      v_merged_subs := v_merged_subs || jsonb_build_array(
        v_new_sub || jsonb_build_object(
          'done', COALESCE((v_new_sub ->> 'done')::boolean, false),
          'verified_by', CASE WHEN v_is_staff THEN COALESCE(v_new_sub ->> 'verified_by', '') ELSE '' END,
          'verified_at', CASE WHEN v_is_staff AND v_new_sub -> 'verified_at' IS NOT NULL THEN v_new_sub -> 'verified_at' ELSE 'null'::jsonb END,
          'advisor_comment', CASE WHEN v_is_staff THEN COALESCE(v_new_sub ->> 'advisor_comment', '') ELSE '' END,
          'advisor_only', CASE WHEN v_is_advisor THEN lower(COALESCE(v_new_sub ->> 'advisor_only', '')) IN ('true', 't', '1') ELSE false END
        )
      );
    END IF;
  END LOOP;

  IF NOT v_is_advisor THEN
    v_merged_subs := public.preserve_advisor_only_subtasks(v_old_subs, v_merged_subs);
  END IF;

  UPDATE public.admin_tasks
  SET title = v_title,
      description = btrim(COALESCE(p_task ->> 'description', '')),
      category = btrim(COALESCE(p_task ->> 'category', '')),
      event_id = v_first_ev_id,
      event_ids = v_ev_ids,
      template_key = NULLIF(btrim(COALESCE(p_task ->> 'template_key', v_existing.template_key, '')), ''),
      fiscal_year = CASE
        WHEN COALESCE(p_task ->> 'fiscal_year', '') ~ '^[0-9]{4}$' THEN (p_task ->> 'fiscal_year')::integer
        ELSE v_existing.fiscal_year
      END,
      due_date = v_due,
      due_offset_days = CASE
        WHEN p_task ? 'due_offset_days' THEN v_due_offset
        ELSE v_existing.due_offset_days
      END,
      priority = CASE WHEN COALESCE(p_task ->> 'priority', 'normal') IN ('high', 'normal', 'low') THEN p_task ->> 'priority' ELSE v_existing.priority END,
      assignee_ids = CASE WHEN jsonb_typeof(p_task -> 'assignee_ids') = 'array' THEN p_task -> 'assignee_ids' ELSE v_existing.assignee_ids END,
      subtasks = v_merged_subs,
      require_submission = COALESCE((p_task ->> 'require_submission')::boolean, v_existing.require_submission),
      submission_prompt = btrim(COALESCE(p_task ->> 'submission_prompt', v_existing.submission_prompt)),
      advisor_only = CASE
        WHEN v_is_advisor AND (p_task ? 'advisor_only') THEN COALESCE((p_task ->> 'advisor_only')::boolean, false)
        ELSE v_existing.advisor_only
      END,
      updated_at = now()
  WHERE id = v_id
  RETURNING * INTO v_saved;

  v_saved_json := to_jsonb(v_saved);
  IF NOT v_is_advisor THEN
    v_saved_json := jsonb_set(v_saved_json, '{subtasks}', public.strip_advisor_only_subtasks(v_saved.subtasks), true);
  END IF;
  RETURN jsonb_build_object('ok', true, 'task', v_saved_json);
END;
$function$;

REVOKE ALL ON FUNCTION public.save_admin_task_atomic(jsonb, boolean, timestamp with time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_admin_task_atomic(jsonb, boolean, timestamp with time zone) TO authenticated;

-- update_admin_task_status_atomic: アーカイブ権限・顧問確認消去防止・completed_by強制・shift_days同期GUC（#032, #094）
CREATE OR REPLACE FUNCTION public.update_admin_task_status_atomic(
  p_task_id text,
  p_patch jsonb,
  p_expected_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_uid_text text;
  v_can_manage boolean := public.can_manage_admin_tasks();
  v_is_staff boolean := public.is_advisor_or_external_staff();
  v_is_advisor boolean := public.is_advisor();
  v_task public.admin_tasks%ROWTYPE;
  v_is_assigned boolean := false;
  v_subs jsonb;
  v_next_status text;
  v_next_ev_ids jsonb;
  v_next_ev_id text;
  v_shift_days integer := 0;
  v_shifted_subs jsonb := '[]'::jsonb;
  v_elem jsonb;
  v_sub_due date;
  v_comp_by uuid;
  v_comp_by_raw text;
  v_ver_by_raw text;
  v_saved public.admin_tasks%ROWTYPE;
  v_saved_json jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_approved_member() THEN
    RETURN jsonb_build_object('ok', false, 'error', '事務タスクを更新する権限がありません');
  END IF;

  IF NULLIF(btrim(COALESCE(p_task_id, '')), '') IS NULL OR p_patch IS NULL OR jsonb_typeof(p_patch) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'error', '更新パラメータが不正です');
  END IF;

  v_uid_text := v_uid::text;

  SELECT * INTO v_task
  FROM public.admin_tasks
  WHERE id = p_task_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象の事務タスクが見つかりません');
  END IF;

  IF COALESCE(v_task.advisor_only, false) AND NOT v_is_advisor THEN
    RETURN jsonb_build_object('ok', false, 'error', '顧問のみ表示の事務タスクは顧問のみ操作できます');
  END IF;

  IF (p_patch ? 'advisor_only') AND NOT v_is_advisor THEN
    RETURN jsonb_build_object('ok', false, 'error', '顧問のみ表示設定は顧問のみ変更できます');
  END IF;

  IF p_expected_updated_at IS NOT NULL
     AND v_task.updated_at IS NOT NULL
     AND (p_patch ?| ARRAY['event_ids', 'shift_days'])
     AND date_trunc('milliseconds', v_task.updated_at) <> date_trunc('milliseconds', p_expected_updated_at)
  THEN
    v_saved_json := to_jsonb(v_task);
    IF NOT v_is_advisor THEN
      v_saved_json := jsonb_set(v_saved_json, '{subtasks}', public.strip_advisor_only_subtasks(v_task.subtasks), true);
    END IF;
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'CONFLICT',
      'error', '他のメンバーが直前にこの事務タスクを更新しました。最新状態を確認してから再度操作してください',
      'current', v_saved_json
    );
  END IF;

  v_is_assigned := jsonb_typeof(v_task.assignee_ids) = 'array' AND (v_task.assignee_ids ? v_uid_text);
  v_subs := CASE WHEN jsonb_typeof(v_task.subtasks) = 'array' THEN v_task.subtasks ELSE '[]'::jsonb END;

  IF (p_patch ?| ARRAY['event_ids', 'event_id', 'due_date', 'fiscal_year', 'description', 'shift_days']) AND NOT v_can_manage THEN
    RETURN jsonb_build_object('ok', false, 'error', '事務タスクの管理項目を更新する権限がありません');
  END IF;

  IF (p_patch ?| ARRAY['status', 'completed_by', 'completed_at', 'submission_note', 'submission_url'])
     AND NOT (v_can_manage OR v_is_assigned) THEN
    RETURN jsonb_build_object('ok', false, 'error', '担当外の事務タスクは完了・提出できません');
  END IF;

  v_next_status := CASE
    WHEN p_patch ? 'status' AND COALESCE(p_patch ->> 'status', '') IN ('open', 'done', 'archived')
      THEN p_patch ->> 'status'
    ELSE v_task.status
  END;

  IF v_next_status = 'archived' AND v_task.status IS DISTINCT FROM 'archived' AND NOT v_can_manage THEN
    RETURN jsonb_build_object('ok', false, 'error', 'タスクのアーカイブは運営幹部・顧問のみ実行できます');
  END IF;

  IF v_next_status = 'open' AND v_task.verified_at IS NOT NULL AND NOT v_is_staff THEN
    RETURN jsonb_build_object('ok', false, 'error', '顧問確認済みのタスクを未完了へ戻せるのは顧問・指導スタッフのみです');
  END IF;

  IF v_next_status = 'done' AND v_task.status <> 'done' AND NOT v_can_manage THEN
    IF jsonb_array_length(v_subs) > 0 AND EXISTS (
      SELECT 1 FROM jsonb_array_elements(v_subs) AS s
      WHERE NOT COALESCE((s ->> 'done')::boolean, false)
        AND (v_is_advisor OR lower(COALESCE(s ->> 'advisor_only', '')) NOT IN ('true', 't', '1'))
    ) THEN
      RETURN jsonb_build_object('ok', false, 'error', '未完了のサブタスクがあるため親タスクを完了にできません');
    END IF;
  END IF;

  IF (p_patch ?| ARRAY['verified_by', 'verified_at', 'advisor_comment'])
     AND v_next_status <> 'open'
     AND NOT v_is_staff THEN
    RETURN jsonb_build_object('ok', false, 'error', '顧問確認は顧問・指導スタッフのみ実行できます');
  END IF;

  v_next_ev_ids := v_task.event_ids;
  v_next_ev_id := v_task.event_id;
  IF p_patch ? 'event_ids' AND jsonb_typeof(p_patch -> 'event_ids') = 'array' THEN
    SELECT COALESCE(jsonb_agg(to_jsonb(x)), '[]'::jsonb)
    INTO v_next_ev_ids
    FROM (
      SELECT DISTINCT btrim(val) AS x
      FROM jsonb_array_elements_text(p_patch -> 'event_ids') AS val
      WHERE btrim(val) <> ''
    ) sub;
    v_next_ev_id := CASE WHEN jsonb_array_length(v_next_ev_ids) > 0 THEN v_next_ev_ids ->> 0 ELSE NULL END;
  END IF;

  v_shifted_subs := v_subs;
  IF p_patch ? 'shift_days' AND (p_patch ->> 'shift_days') ~ '^-?[0-9]+$' THEN
    v_shift_days := (p_patch ->> 'shift_days')::integer;
    IF v_shift_days <> 0 AND jsonb_array_length(v_subs) > 0 THEN
      v_shifted_subs := '[]'::jsonb;
      FOR v_elem IN SELECT elem FROM jsonb_array_elements(v_subs) AS elem LOOP
        IF NULLIF(btrim(COALESCE(v_elem ->> 'due_date', '')), '') IS NOT NULL THEN
          BEGIN
            v_sub_due := left(btrim(v_elem ->> 'due_date'), 10)::date + v_shift_days;
            v_shifted_subs := v_shifted_subs || jsonb_build_array(
              jsonb_set(v_elem, '{due_date}', to_jsonb(v_sub_due::text), true)
            );
          EXCEPTION WHEN OTHERS THEN
            v_shifted_subs := v_shifted_subs || jsonb_build_array(v_elem);
          END;
        ELSE
          v_shifted_subs := v_shifted_subs || jsonb_build_array(v_elem);
        END IF;
      END LOOP;
    END IF;
  END IF;

  IF v_next_status = 'open' THEN
    v_comp_by := NULL;
  ELSIF NOT v_can_manage THEN
    v_comp_by := CASE
      WHEN v_next_status = 'done' AND v_task.status <> 'done' THEN v_uid
      ELSE COALESCE(v_task.completed_by, v_uid)
    END;
  ELSIF p_patch ? 'completed_by' THEN
    v_comp_by_raw := btrim(COALESCE(p_patch ->> 'completed_by', ''));
    IF v_comp_by_raw ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      v_comp_by := v_comp_by_raw::uuid;
    ELSE
      v_comp_by := NULL;
    END IF;
  ELSIF v_next_status = 'done' AND v_task.completed_by IS NULL THEN
    v_comp_by := v_uid;
  ELSE
    v_comp_by := v_task.completed_by;
  END IF;

  v_ver_by_raw := btrim(COALESCE(p_patch ->> 'verified_by', ''));

  IF v_shift_days <> 0 THEN
    PERFORM set_config('app.choirlog_date_sync', '1', true);
  END IF;

  UPDATE public.admin_tasks
  SET status = v_next_status,
      completed_by = v_comp_by,
      completed_at = CASE
        WHEN v_next_status = 'open' THEN NULL
        WHEN NOT v_can_manage THEN
          CASE WHEN v_next_status = 'done' AND v_task.status <> 'done' THEN now() ELSE COALESCE(v_task.completed_at, now()) END
        WHEN p_patch ? 'completed_at' AND NULLIF(btrim(COALESCE(p_patch ->> 'completed_at', '')), '') IS NOT NULL
          THEN (p_patch ->> 'completed_at')::timestamptz
        WHEN v_next_status = 'done' AND v_task.completed_at IS NULL THEN now()
        ELSE v_task.completed_at
      END,
      submission_note = CASE
        WHEN p_patch ? 'submission_note' THEN btrim(COALESCE(p_patch ->> 'submission_note', ''))
        ELSE v_task.submission_note
      END,
      submission_url = CASE
        WHEN p_patch ? 'submission_url' THEN btrim(COALESCE(p_patch ->> 'submission_url', ''))
        ELSE v_task.submission_url
      END,
      verified_by = CASE
        WHEN v_next_status = 'open' THEN NULL
        WHEN v_is_staff AND (p_patch ? 'verified_by') THEN
          CASE WHEN v_ver_by_raw ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN v_ver_by_raw::uuid ELSE NULL END
        ELSE v_task.verified_by
      END,
      verified_at = CASE
        WHEN v_next_status = 'open' THEN NULL
        WHEN v_is_staff AND (p_patch ? 'verified_at') THEN
          CASE WHEN NULLIF(btrim(COALESCE(p_patch ->> 'verified_at', '')), '') IS NULL THEN NULL ELSE (p_patch ->> 'verified_at')::timestamptz END
        ELSE v_task.verified_at
      END,
      advisor_comment = CASE
        WHEN v_next_status = 'open' THEN ''
        WHEN v_is_staff AND (p_patch ? 'advisor_comment') THEN btrim(COALESCE(p_patch ->> 'advisor_comment', ''))
        ELSE v_task.advisor_comment
      END,
      advisor_only = CASE
        WHEN v_is_advisor AND (p_patch ? 'advisor_only') THEN COALESCE((p_patch ->> 'advisor_only')::boolean, false)
        ELSE v_task.advisor_only
      END,
      event_ids = v_next_ev_ids,
      event_id = v_next_ev_id,
      due_date = CASE
        WHEN p_patch ? 'due_date' THEN
          CASE WHEN NULLIF(btrim(COALESCE(p_patch ->> 'due_date', '')), '') IS NULL THEN NULL ELSE left(btrim(p_patch ->> 'due_date'), 10)::date END
        ELSE v_task.due_date
      END,
      fiscal_year = CASE
        WHEN p_patch ? 'fiscal_year' AND (p_patch ->> 'fiscal_year') ~ '^[0-9]+$' THEN (p_patch ->> 'fiscal_year')::integer
        ELSE v_task.fiscal_year
      END,
      description = CASE
        WHEN p_patch ? 'description' THEN btrim(COALESCE(p_patch ->> 'description', ''))
        ELSE v_task.description
      END,
      subtasks = v_shifted_subs,
      updated_at = now()
  WHERE id = p_task_id
  RETURNING * INTO v_saved;

  IF v_shift_days <> 0 THEN
    PERFORM set_config('app.choirlog_date_sync', '', true);
  END IF;

  v_saved_json := to_jsonb(v_saved);
  IF NOT v_is_advisor THEN
    v_saved_json := jsonb_set(v_saved_json, '{subtasks}', public.strip_advisor_only_subtasks(v_saved.subtasks), true);
  END IF;
  RETURN jsonb_build_object('ok', true, 'task', v_saved_json);
END;
$function$;

REVOKE ALL ON FUNCTION public.update_admin_task_status_atomic(text, jsonb, timestamp with time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_admin_task_status_atomic(text, jsonb, timestamp with time zone) TO authenticated;

-- update_admin_subtask_atomic: 顧問確認済サブタスクの非スタッフ差戻防止 & done_by/done_at サーバー強制（#032）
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
  v_was_verified boolean := false;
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

      IF lower(COALESCE(v_elem ->> 'advisor_only', '')) IN ('true', 't', '1') AND NOT v_is_advisor THEN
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

      v_was_verified := COALESCE(NULLIF(btrim(v_elem ->> 'verified_at'), ''), '') <> '';
      IF NOT v_next_done AND v_was_verified AND NOT v_is_staff THEN
        RAISE EXCEPTION '顧問確認済みのサブタスクを未完了へ戻せるのは顧問・指導スタッフのみです';
      END IF;

      IF v_touches_verify AND v_next_done AND NOT v_is_staff THEN
        RAISE EXCEPTION '顧問確認の更新権限がありません';
      END IF;

      v_merged := v_elem;

      IF p_patch ? 'done' THEN
        v_merged := jsonb_set(v_merged, '{done}', to_jsonb(v_next_done), true);
      END IF;

      IF NOT v_can_manage THEN
        IF p_patch ?| ARRAY['done', 'done_by', 'done_at'] THEN
          v_merged := jsonb_set(v_merged, '{done_by}', to_jsonb(CASE WHEN v_next_done THEN v_uid_text ELSE '' END), true);
          v_merged := jsonb_set(
            v_merged,
            '{done_at}',
            CASE WHEN v_next_done THEN to_jsonb(to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')) ELSE 'null'::jsonb END,
            true
          );
        END IF;
      ELSE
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

-- sync_admin_tasks_for_event_date_atomic: 一括日程同期で顧問専用タスク/サブタスクの期限も安全に同期し、非顧問への返却からは除外（#094）
CREATE OR REPLACE FUNCTION public.sync_admin_tasks_for_event_date_atomic(
  p_event_id text,
  p_old_date date,
  p_new_date date,
  p_task_id text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_is_advisor boolean := public.is_advisor();
  v_req_task_id text := NULLIF(btrim(COALESCE(p_task_id, '')), '');
  v_req_event_id text := NULLIF(btrim(COALESCE(p_event_id, '')), '');
  v_target_adv_only boolean;
  v_task public.admin_tasks%ROWTYPE;
  v_parent_offset integer;
  v_next_due date;
  v_next_fy integer;
  v_subs jsonb;
  v_next_subs jsonb;
  v_elem jsonb;
  v_patched jsonb;
  v_sub_offset integer;
  v_sub_due date;
  v_saved public.admin_tasks%ROWTYPE;
  v_saved_json jsonb;
  v_updated_tasks jsonb := '[]'::jsonb;
  v_count integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT public.can_manage_admin_tasks() THEN
    RETURN jsonb_build_object('ok', false, 'error', '事務タスクの日程同期権限がありません');
  END IF;

  IF p_new_date IS NULL OR (v_req_event_id IS NULL AND v_req_task_id IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'error', '同期対象の本番またはタスクが指定されていません');
  END IF;

  IF v_req_task_id IS NOT NULL AND NOT v_is_advisor THEN
    SELECT COALESCE(t.advisor_only, false)
    INTO v_target_adv_only
    FROM public.admin_tasks t
    WHERE t.id = v_req_task_id;
    IF COALESCE(v_target_adv_only, false) THEN
      RETURN jsonb_build_object('ok', false, 'error', '顧問のみ表示の事務タスクは顧問のみ操作できます');
    END IF;
  END IF;

  v_next_fy := CASE
    WHEN EXTRACT(MONTH FROM p_new_date)::integer >= 4 THEN EXTRACT(YEAR FROM p_new_date)::integer
    ELSE EXTRACT(YEAR FROM p_new_date)::integer - 1
  END;

  PERFORM set_config('app.choirlog_date_sync', '1', true);

  FOR v_task IN
    SELECT *
    FROM public.admin_tasks t
    WHERE t.status = 'open'
      AND (v_req_task_id IS NULL OR t.id = v_req_task_id)
      AND (
        v_req_event_id IS NULL
        OR t.event_id = v_req_event_id
        OR (jsonb_typeof(t.event_ids) = 'array' AND (t.event_ids ? v_req_event_id))
      )
    FOR UPDATE
  LOOP
    v_parent_offset := CASE
      WHEN v_task.due_offset_days IS NOT NULL THEN v_task.due_offset_days
      WHEN v_task.due_date IS NOT NULL AND p_old_date IS NOT NULL THEN (v_task.due_date - p_old_date)
      ELSE 0
    END;
    v_next_due := p_new_date + v_parent_offset;

    v_subs := CASE WHEN jsonb_typeof(v_task.subtasks) = 'array' THEN v_task.subtasks ELSE '[]'::jsonb END;
    v_next_subs := '[]'::jsonb;

    FOR v_elem IN SELECT elem FROM jsonb_array_elements(v_subs) AS elem LOOP
      v_patched := v_elem;
      v_sub_offset := NULL;

      IF COALESCE(v_elem ->> 'offset_days', '') ~ '^-?[0-9]+$' THEN
        v_sub_offset := (v_elem ->> 'offset_days')::integer;
      ELSIF NULLIF(btrim(COALESCE(v_elem ->> 'due_date', '')), '') IS NOT NULL AND p_old_date IS NOT NULL THEN
        BEGIN
          v_sub_offset := (left(btrim(v_elem ->> 'due_date'), 10)::date - p_old_date);
        EXCEPTION WHEN OTHERS THEN
          v_sub_offset := NULL;
        END;
      END IF;

      IF v_sub_offset IS NOT NULL THEN
        v_sub_due := p_new_date + v_sub_offset;
        v_patched := v_patched || jsonb_build_object(
          'due_date', v_sub_due::text,
          'offset_days', v_sub_offset
        );
      END IF;

      IF COALESCE(v_elem ->> 'schedule_target_type', '') = 'plan'
         AND p_old_date IS NOT NULL
         AND left(btrim(COALESCE(v_elem ->> 'schedule_target_date', '')), 10) = p_old_date::text
      THEN
        v_patched := jsonb_set(v_patched, '{schedule_target_date}', to_jsonb(p_new_date::text), true);
      END IF;

      v_next_subs := v_next_subs || jsonb_build_array(v_patched);
    END LOOP;

    UPDATE public.admin_tasks
    SET due_date = v_next_due,
        due_offset_days = v_parent_offset,
        fiscal_year = v_next_fy,
        subtasks = v_next_subs,
        updated_at = now()
    WHERE id = v_task.id
    RETURNING * INTO v_saved;

    -- 非顧問には顧問専用親タスクの存在・内容を返却しない
    IF v_is_advisor OR NOT COALESCE(v_saved.advisor_only, false) THEN
      v_saved_json := to_jsonb(v_saved);
      IF NOT v_is_advisor THEN
        v_saved_json := jsonb_set(v_saved_json, '{subtasks}', public.strip_advisor_only_subtasks(v_saved.subtasks), true);
      END IF;
      v_updated_tasks := v_updated_tasks || jsonb_build_array(v_saved_json);
      v_count := v_count + 1;
    END IF;
  END LOOP;

  PERFORM set_config('app.choirlog_date_sync', '', true);

  RETURN jsonb_build_object(
    'ok', true,
    'updated_count', v_count,
    'tasks', v_updated_tasks
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.sync_admin_tasks_for_event_date_atomic(text, date, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_admin_tasks_for_event_date_atomic(text, date, date, text) TO authenticated;

-- notify_on_admin_tasks_change: INSERT時も 'all' 一斉送信を廃止し担当者・管理者のみへ絞り込み（#280）
CREATE OR REPLACE FUNCTION public.notify_on_admin_tasks_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor text := public.actor_display_name();
  v_actor_uid uuid := (SELECT auth.uid());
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
  IF COALESCE(NEW.advisor_only, false) THEN
    RETURN NEW;
  END IF;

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

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_on_admin_tasks_change() FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 6. exercises / daily_plans 承認改ざん防止 & 承認専用RPC（#030, #031）
-- ============================================================================
CREATE OR REPLACE FUNCTION public.guard_exercises_status_and_actor()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_is_staff boolean;
  v_nick text;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  v_is_staff := public.is_advisor_or_external_staff();
  IF v_is_staff THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(NULLIF(btrim(nickname), ''), '部員')
  INTO v_nick
  FROM public.profiles
  WHERE id = v_uid;

  NEW.updated_by := COALESCE(v_nick, '部員');

  IF TG_OP = 'INSERT' THEN
    IF NEW.status IN ('approved', 'revision') THEN
      NEW.status := 'pending';
    END IF;
    NEW.advisor_comment := '';
  ELSIF TG_OP = 'UPDATE' THEN
    NEW.advisor_comment := OLD.advisor_comment;
    IF NEW.status IN ('approved', 'revision') THEN
      IF OLD.status = NEW.status AND NEW.items IS NOT DISTINCT FROM OLD.items THEN
        NULL;
      ELSE
        NEW.status := 'pending';
      END IF;
    ELSIF OLD.status = 'approved' AND (NEW.items IS DISTINCT FROM OLD.items OR NEW.status = 'draft') THEN
      NEW.status := 'pending';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_exercises_status_and_actor() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_exercises_status_and_actor ON public.exercises;
CREATE TRIGGER trg_guard_exercises_status_and_actor
  BEFORE INSERT OR UPDATE ON public.exercises
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_exercises_status_and_actor();

DROP POLICY IF EXISTS exercises_insert ON public.exercises;
DROP POLICY IF EXISTS exercises_update ON public.exercises;
DROP POLICY IF EXISTS exercises_delete ON public.exercises;
CREATE POLICY exercises_insert ON public.exercises
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_approved_member()
    AND (public.has_role(ARRAY['exercise'::text, 'conductor'::text]) OR public.can_manage_admin_tasks())
  );
CREATE POLICY exercises_update ON public.exercises
  FOR UPDATE TO authenticated
  USING (
    public.is_active_approved_member()
    AND (public.has_role(ARRAY['exercise'::text, 'conductor'::text]) OR public.can_manage_admin_tasks())
  )
  WITH CHECK (
    public.is_active_approved_member()
    AND (public.has_role(ARRAY['exercise'::text, 'conductor'::text]) OR public.can_manage_admin_tasks())
  );
CREATE POLICY exercises_delete ON public.exercises
  FOR DELETE TO authenticated
  USING (
    public.is_active_approved_member()
    AND (
      public.is_advisor_or_external_staff()
      OR (
        COALESCE(status, 'draft'::text) <> 'approved'::text
        AND (public.has_role(ARRAY['exercise'::text, 'conductor'::text]) OR public.can_manage_admin_tasks())
      )
    )
  );

CREATE OR REPLACE FUNCTION public.review_exercise_atomic(
  p_date date,
  p_status text,
  p_advisor_comment text DEFAULT ''::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_status text := btrim(COALESCE(p_status, ''));
  v_comment text := btrim(COALESCE(p_advisor_comment, ''));
  v_row public.exercises%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.is_advisor_or_external_staff() THEN
    RETURN jsonb_build_object('ok', false, 'error', '発声・体操メニューの承認・修正依頼は顧問・指導スタッフ専用です');
  END IF;
  IF p_date IS NULL OR v_status NOT IN ('approved', 'revision') THEN
    RETURN jsonb_build_object('ok', false, 'error', '日付または承認ステータスの指定が不正です');
  END IF;

  INSERT INTO public.exercises (date, status, advisor_comment, updated_at)
  VALUES (p_date, v_status, left(v_comment, 1000), now())
  ON CONFLICT (date) DO UPDATE SET
    status = EXCLUDED.status,
    advisor_comment = EXCLUDED.advisor_comment,
    updated_at = now()
  RETURNING * INTO v_row;

  RETURN jsonb_build_object('ok', true, 'exercise', to_jsonb(v_row));
END;
$function$;

REVOKE ALL ON FUNCTION public.review_exercise_atomic(date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_exercise_atomic(date, text, text) TO authenticated;

-- daily_plans: 承認済み本体カラム改ざん時の自動 pending 降格 & DELETE保護
CREATE OR REPLACE FUNCTION public.guard_daily_plans_status_and_actor()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_is_staff boolean;
  v_was_real_approved boolean := false;
  v_body_changed boolean := false;
  v_nick text;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  v_is_staff := public.is_advisor_or_external_staff();

  IF NOT v_is_staff THEN
    IF TG_OP = 'UPDATE' THEN
      v_body_changed := (
        NEW.timetable IS DISTINCT FROM OLD.timetable
        OR NEW.goal IS DISTINCT FROM OLD.goal
        OR NEW.practice_start IS DISTINCT FROM OLD.practice_start
        OR NEW.practice_end IS DISTINCT FROM OLD.practice_end
        OR NEW.source_note IS DISTINCT FROM OLD.source_note
        OR NEW.has_part_practice IS DISTINCT FROM OLD.has_part_practice
        OR NEW.part_practice_time_range IS DISTINCT FROM OLD.part_practice_time_range
        OR NEW.part_practice_note IS DISTINCT FROM OLD.part_practice_note
        OR NEW.has_exercise_slot IS DISTINCT FROM OLD.has_exercise_slot
        OR NEW.exercise_time_range IS DISTINCT FROM OLD.exercise_time_range
        OR NEW.exercise_slot_note IS DISTINCT FROM OLD.exercise_slot_note
      );
    END IF;

    IF NEW.status IN ('approved', 'revision') THEN
      IF TG_OP = 'UPDATE' AND OLD.status = NEW.status AND NOT v_body_changed THEN
        NULL;
      ELSE
        NEW.status := 'pending';
        IF v_body_changed THEN
          SELECT COALESCE(NULLIF(btrim(nickname), ''), '部員')
          INTO v_nick
          FROM public.profiles
          WHERE id = v_uid;
          NEW.updated_by := COALESCE(v_nick, '部員');
        END IF;
      END IF;
    END IF;

    IF TG_OP = 'UPDATE' AND OLD.status = 'approved' AND NEW.status = 'draft' THEN
      v_was_real_approved := (
        COALESCE(OLD.updated_by, '') <> 'Googleカレンダー連携'
        OR COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(OLD.timetable) = 'array' THEN OLD.timetable ELSE '[]'::jsonb END), 0) > 0
      );
      IF v_was_real_approved THEN
        NEW.status := 'pending';
      END IF;
    END IF;

    IF TG_OP = 'INSERT' THEN
      NEW.advisor_comment := '';
    ELSIF TG_OP = 'UPDATE' THEN
      NEW.advisor_comment := OLD.advisor_comment;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_daily_plans_status_and_actor() FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS daily_plans_insert ON public.daily_plans;
DROP POLICY IF EXISTS daily_plans_update ON public.daily_plans;
DROP POLICY IF EXISTS daily_plans_delete ON public.daily_plans;
CREATE POLICY daily_plans_insert ON public.daily_plans
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_approved_member()
    AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks())
  );
CREATE POLICY daily_plans_update ON public.daily_plans
  FOR UPDATE TO authenticated
  USING (
    public.is_active_approved_member()
    AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks())
  )
  WITH CHECK (
    public.is_active_approved_member()
    AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks())
  );
CREATE POLICY daily_plans_delete ON public.daily_plans
  FOR DELETE TO authenticated
  USING (
    public.is_active_approved_member()
    AND (
      public.is_advisor_or_external_staff()
      OR (
        (
          COALESCE(status, 'draft'::text) <> 'approved'::text
          OR COALESCE(updated_by, ''::text) = 'Googleカレンダー連携'::text
        )
        AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_events())
      )
    )
  );

CREATE OR REPLACE FUNCTION public.review_daily_plan_atomic(
  p_date date,
  p_status text,
  p_advisor_comment text DEFAULT ''::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_status text := btrim(COALESCE(p_status, ''));
  v_comment text := btrim(COALESCE(p_advisor_comment, ''));
  v_row public.daily_plans%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.is_advisor_or_external_staff() THEN
    RETURN jsonb_build_object('ok', false, 'error', '練習予定の承認・修正依頼は顧問・指導スタッフ専用です');
  END IF;
  IF p_date IS NULL OR v_status NOT IN ('approved', 'revision') THEN
    RETURN jsonb_build_object('ok', false, 'error', '日付または承認ステータスの指定が不正です');
  END IF;

  INSERT INTO public.daily_plans (date, status, advisor_comment, updated_at)
  VALUES (p_date, v_status, left(v_comment, 1000), now())
  ON CONFLICT (date) DO UPDATE SET
    status = EXCLUDED.status,
    advisor_comment = EXCLUDED.advisor_comment,
    updated_at = now()
  RETURNING * INTO v_row;

  RETURN jsonb_build_object('ok', true, 'plan', to_jsonb(v_row));
END;
$function$;

REVOKE ALL ON FUNCTION public.review_daily_plan_atomic(date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_daily_plan_atomic(date, text, text) TO authenticated;

-- ============================================================================
-- 7. その他RPC・Storage・JSTデフォルト・スキーマ強化
--    （#279, #275, #037, #102, #250, #398, #300, #013, #018, #245）
-- ============================================================================

-- #279: save_part_plan_atomic / update_my_song_parts
CREATE OR REPLACE FUNCTION public.save_part_plan_atomic(
  p_date date,
  p_part text,
  p_content text,
  p_updated_by text DEFAULT ''::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_actor_name text;
  v_row public.daily_plans%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_approved_member()
     OR NOT (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks()) THEN
    RAISE EXCEPTION 'パート練習メニューの編集権限がありません';
  END IF;

  SELECT COALESCE(NULLIF(btrim(nickname), ''), '部員')
  INTO v_actor_name
  FROM public.profiles
  WHERE id = v_uid;

  INSERT INTO public.daily_plans (date, status, updated_by, part_plans, updated_at)
  VALUES (
    p_date,
    'draft',
    COALESCE(v_actor_name, '部員'),
    jsonb_build_object(p_part, COALESCE(p_content, '')),
    now()
  )
  ON CONFLICT (date) DO UPDATE SET
    part_plans = jsonb_set(
      COALESCE(public.daily_plans.part_plans, '{}'::jsonb),
      ARRAY[p_part],
      to_jsonb(COALESCE(p_content, '')),
      true
    ),
    updated_at = now()
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$function$;

REVOKE ALL ON FUNCTION public.save_part_plan_atomic(date, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_part_plan_atomic(date, text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_my_song_parts(p_song_parts jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_next jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_approved_member() THEN
    RAISE EXCEPTION 'ログイン中の現役承認メンバーのみ変更できます';
  END IF;
  IF p_song_parts IS NULL OR jsonb_typeof(p_song_parts) <> 'object' THEN
    RAISE EXCEPTION '担当パートデータの形式が不正です';
  END IF;

  UPDATE public.profiles
  SET song_parts = p_song_parts,
      updated_at = now()
  WHERE id = v_uid
    AND is_approved = true
    AND COALESCE(member_status, 'active'::text) <> 'retired'::text
  RETURNING song_parts INTO v_next;

  IF NOT FOUND THEN
    RAISE EXCEPTION '承認済みの現役プロフィールが見つかりません';
  END IF;

  RETURN v_next;
END;
$function$;

REVOKE ALL ON FUNCTION public.update_my_song_parts(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_song_parts(jsonb) TO authenticated;

-- #275: storage.objects event_schedules_insert を can_manage_events() 限定へ
DROP POLICY IF EXISTS event_schedules_insert ON storage.objects;
CREATE POLICY event_schedules_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'event-schedules'
    AND public.can_manage_events()
  );

-- #037: JST基準日付デフォルト & admin_tasks.fiscal_year 4月始まり年度式
ALTER TABLE public.choir_events ALTER COLUMN date SET DEFAULT (timezone('Asia/Tokyo', now()))::date;
ALTER TABLE public.memos ALTER COLUMN practice_date SET DEFAULT (timezone('Asia/Tokyo', now()))::date;
ALTER TABLE public.absences ALTER COLUMN target_date SET DEFAULT (timezone('Asia/Tokyo', now()))::date;
ALTER TABLE public.songs ALTER COLUMN target_date SET DEFAULT ((timezone('Asia/Tokyo', now()))::date + 30);

DO $$
BEGIN
  IF to_regclass('public.admin_tasks') IS NOT NULL THEN
    ALTER TABLE public.admin_tasks
      ALTER COLUMN fiscal_year SET DEFAULT (
        CASE
          WHEN EXTRACT(MONTH FROM timezone('Asia/Tokyo', now()))::integer >= 4
            THEN EXTRACT(YEAR FROM timezone('Asia/Tokyo', now()))::integer
          ELSE EXTRACT(YEAR FROM timezone('Asia/Tokyo', now()))::integer - 1
        END
      );
  END IF;
END $$;

-- #037: save_choir_event_atomic のフォールバック日付を JST へ統一
DO $$
DECLARE
  v_def text;
  v_new_def text;
BEGIN
  SELECT pg_get_functiondef(p.oid)
  INTO v_def
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'save_choir_event_atomic'
  LIMIT 1;

  IF v_def IS NOT NULL AND v_def LIKE '%CURRENT_DATE%' THEN
    v_new_def := replace(v_def, 'CURRENT_DATE', '(timezone(''Asia/Tokyo'', now()))::date');
    EXECUTE v_new_def;
  END IF;
END $$;

-- #102: 欠席備考のクリア対応（__CLEAR__ プロトコル & 専用RPC）
CREATE OR REPLACE FUNCTION public.protect_absences_note_and_reporter()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_raw_note text := btrim(COALESCE(NEW.note, ''));
BEGIN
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

CREATE OR REPLACE FUNCTION public.update_absence_note_atomic(
  p_absence_id text,
  p_note text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_id text := btrim(COALESCE(p_absence_id, ''));
  v_note text := btrim(COALESCE(p_note, ''));
  v_abs public.absences%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_approved_member() THEN
    RETURN jsonb_build_object('ok', false, 'error', '承認済みの現役メンバーのみ更新できます');
  END IF;
  IF v_id = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象の欠席連絡IDが指定されていません');
  END IF;

  SELECT * INTO v_abs FROM public.absences WHERE id = v_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象の欠席連絡が見つかりません');
  END IF;

  IF NOT (
    v_abs.member_id = v_uid
    OR v_abs.reported_by = v_uid
    OR public.can_proxy_report_absence()
    OR public.is_advisor()
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'この欠席連絡の備考を更新する権限がありません');
  END IF;

  IF v_note = '' THEN
    DELETE FROM public.absence_private_notes WHERE absence_id = v_abs.id;
  ELSE
    INSERT INTO public.absence_private_notes (absence_id, note, updated_at)
    VALUES (v_abs.id, left(v_note, 240), now())
    ON CONFLICT (absence_id) DO UPDATE
      SET note = EXCLUDED.note,
          updated_at = now();
  END IF;

  RETURN jsonb_build_object('ok', true, 'id', v_abs.id, 'note', left(v_note, 240));
END;
$function$;

REVOKE ALL ON FUNCTION public.update_absence_note_atomic(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_absence_note_atomic(text, text) TO authenticated;

-- #250: delete_song_atomic の stages 検索を JSONB 厳密一致へ置換
CREATE OR REPLACE FUNCTION public.delete_song_atomic(p_song_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_sid text := btrim(COALESCE(p_song_id, ''));
  v_ev record;
  v_next_stages jsonb;
  v_next_song_ids jsonb;
  v_st jsonb;
  v_st_songs jsonb;
BEGIN
  IF v_uid IS NULL OR NOT (public.is_active_approved_member() AND public.is_advisor()) THEN
    RETURN jsonb_build_object('ok', false, 'error', '曲の完全削除は顧問専用です（不要な曲は「🗂️ 履歴へ」でアーカイブしてください）');
  END IF;

  IF v_sid = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', '削除対象の曲IDが指定されていません');
  END IF;

  IF to_regclass('public.song_attributes') IS NOT NULL THEN
    DELETE FROM public.song_attributes WHERE song_id = v_sid;
  END IF;

  FOR v_ev IN
    SELECT e.id, e.stages, e.song_ids
    FROM public.choir_events e
    WHERE (jsonb_typeof(e.song_ids) = 'array' AND (e.song_ids ? v_sid))
       OR (
         jsonb_typeof(e.stages) = 'array'
         AND EXISTS (
           SELECT 1
           FROM jsonb_array_elements(e.stages) AS st
           WHERE jsonb_typeof(st) = 'object'
             AND jsonb_typeof(st -> 'songIds') = 'array'
             AND (st -> 'songIds') ? v_sid
         )
       )
    FOR UPDATE
  LOOP
    v_next_stages := '[]'::jsonb;
    IF jsonb_typeof(v_ev.stages) = 'array' AND jsonb_array_length(v_ev.stages) > 0 THEN
      FOR v_st IN SELECT elem FROM jsonb_array_elements(v_ev.stages) AS elem LOOP
        IF jsonb_typeof(v_st -> 'songIds') = 'array' THEN
          SELECT COALESCE(jsonb_agg(to_jsonb(x)), '[]'::jsonb)
          INTO v_st_songs
          FROM jsonb_array_elements_text(v_st -> 'songIds') AS x
          WHERE x <> v_sid;
          v_next_stages := v_next_stages || jsonb_build_array(jsonb_set(v_st, '{songIds}', v_st_songs, true));
        ELSE
          v_next_stages := v_next_stages || jsonb_build_array(v_st);
        END IF;
      END LOOP;
    END IF;

    IF jsonb_typeof(v_ev.song_ids) = 'array' THEN
      SELECT COALESCE(jsonb_agg(to_jsonb(x)), '[]'::jsonb)
      INTO v_next_song_ids
      FROM jsonb_array_elements_text(v_ev.song_ids) AS x
      WHERE x <> v_sid;
    ELSE
      v_next_song_ids := '[]'::jsonb;
    END IF;

    UPDATE public.choir_events
    SET stages = v_next_stages,
        song_ids = v_next_song_ids,
        updated_at = now()
    WHERE id = v_ev.id;
  END LOOP;

  UPDATE public.memos SET song_id = '' WHERE song_id = v_sid;
  UPDATE public.profiles
  SET song_parts = song_parts - v_sid,
      updated_at = now()
  WHERE jsonb_typeof(song_parts) = 'object' AND (song_parts ? v_sid);

  DELETE FROM public.songs WHERE id = v_sid;

  INSERT INTO public.security_audit_logs (actor_id, action, meta)
  VALUES (v_uid, 'delete_song_atomic', jsonb_build_object('song_id', v_sid));

  RETURN jsonb_build_object('ok', true, 'deletedSongId', v_sid);
END;
$function$;

REVOKE ALL ON FUNCTION public.delete_song_atomic(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_song_atomic(text) TO authenticated;

-- #398: toggle_day_schedule_task_check の安全日付パース & 下書きチェック制限
CREATE OR REPLACE FUNCTION public.toggle_day_schedule_task_check(
  p_target_type text,
  p_target_id text,
  p_row_id text,
  p_check_id text,
  p_done boolean,
  p_branch_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_type text := btrim(COALESCE(p_target_type, ''));
  v_tid text := btrim(COALESCE(p_target_id, ''));
  v_rid text := btrim(COALESCE(p_row_id, ''));
  v_cid text := btrim(COALESCE(p_check_id, ''));
  v_bid text := btrim(COALESCE(p_branch_id, ''));
  v_done boolean := COALESCE(p_done, false);
  v_plan_date date;
  v_nick text := '部員';
  v_now_hm text;
  v_ds jsonb;
  v_tl jsonb;
  v_new_tl jsonb := '[]'::jsonb;
  v_row jsonb;
  v_brs jsonb;
  v_new_brs jsonb;
  v_br jsonb;
  v_chks jsonb;
  v_new_chks jsonb;
  v_chk jsonb;
  v_matched boolean := false;
  v_updated_at timestamptz;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_approved_member() THEN
    RETURN jsonb_build_object('ok', false, 'error', '承認済みの現役メンバー・スタッフのみチェックできます');
  END IF;

  IF v_type NOT IN ('event', 'plan') OR v_tid = '' OR v_rid = '' OR v_cid = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'チェック対象の指定が不正です');
  END IF;

  SELECT COALESCE(NULLIF(btrim(nickname), ''), '部員')
  INTO v_nick
  FROM public.profiles
  WHERE id = v_uid;

  v_now_hm := to_char(timezone('Asia/Tokyo', now()), 'HH24:MI');

  IF v_type = 'event' THEN
    SELECT day_schedule INTO v_ds
    FROM public.choir_events
    WHERE id = v_tid
    FOR UPDATE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('ok', false, 'error', '対象の本番データが見つかりません');
    END IF;
  ELSE
    BEGIN
      v_plan_date := left(v_tid, 10)::date;
    EXCEPTION WHEN OTHERS THEN
      RETURN jsonb_build_object('ok', false, 'error', '対象日の日付形式が不正です');
    END;

    SELECT day_schedule INTO v_ds
    FROM public.daily_plans
    WHERE date = v_plan_date
    FOR UPDATE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('ok', false, 'error', '対象日の予定データが見つかりません');
    END IF;
  END IF;

  IF v_ds IS NULL OR jsonb_typeof(v_ds) <> 'object' OR jsonb_typeof(v_ds -> 'timeline') <> 'array' THEN
    RETURN jsonb_build_object('ok', false, 'error', '当日進行表がまだ作成されていません');
  END IF;

  IF COALESCE(v_ds ->> 'status', 'published') <> 'published' AND NOT public.can_manage_events() THEN
    RETURN jsonb_build_object('ok', false, 'error', '下書き中の当日進行表は公開後にチェックできます');
  END IF;

  v_tl := v_ds -> 'timeline';

  FOR v_row IN SELECT value FROM jsonb_array_elements(v_tl)
  LOOP
    IF jsonb_typeof(v_row) = 'object' AND COALESCE(v_row ->> 'id', '') = v_rid THEN
      IF v_bid <> '' AND jsonb_typeof(v_row -> 'branches') = 'array' THEN
        v_brs := v_row -> 'branches';
        v_new_brs := '[]'::jsonb;
        FOR v_br IN SELECT value FROM jsonb_array_elements(v_brs)
        LOOP
          IF jsonb_typeof(v_br) = 'object' AND COALESCE(v_br ->> 'id', '') = v_bid THEN
            IF v_cid = '__row__' THEN
              v_matched := true;
              v_br := v_br || jsonb_build_object(
                'done', v_done,
                'doneBy', CASE WHEN v_done THEN v_nick ELSE '' END,
                'doneAt', CASE WHEN v_done THEN v_now_hm ELSE '' END
              );
            ELSIF jsonb_typeof(v_br -> 'checks') = 'array' THEN
              v_chks := v_br -> 'checks';
              v_new_chks := '[]'::jsonb;
              FOR v_chk IN SELECT value FROM jsonb_array_elements(v_chks)
              LOOP
                IF jsonb_typeof(v_chk) = 'object' AND COALESCE(v_chk ->> 'id', '') = v_cid THEN
                  v_matched := true;
                  v_chk := v_chk || jsonb_build_object(
                    'done', v_done,
                    'doneBy', CASE WHEN v_done THEN v_nick ELSE '' END,
                    'doneAt', CASE WHEN v_done THEN v_now_hm ELSE '' END
                  );
                END IF;
                v_new_chks := v_new_chks || jsonb_build_array(v_chk);
              END LOOP;
              v_br := jsonb_set(v_br, '{checks}', v_new_chks, true);
            END IF;
          END IF;
          v_new_brs := v_new_brs || jsonb_build_array(v_br);
        END LOOP;
        v_row := jsonb_set(v_row, '{branches}', v_new_brs, true);
      ELSE
        IF v_cid = '__row__' THEN
          v_matched := true;
          v_row := v_row || jsonb_build_object(
            'done', v_done,
            'doneBy', CASE WHEN v_done THEN v_nick ELSE '' END,
            'doneAt', CASE WHEN v_done THEN v_now_hm ELSE '' END
          );
        ELSIF jsonb_typeof(v_row -> 'checks') = 'array' THEN
          v_chks := v_row -> 'checks';
          v_new_chks := '[]'::jsonb;
          FOR v_chk IN SELECT value FROM jsonb_array_elements(v_chks)
          LOOP
            IF jsonb_typeof(v_chk) = 'object' AND COALESCE(v_chk ->> 'id', '') = v_cid THEN
              v_matched := true;
              v_chk := v_chk || jsonb_build_object(
                'done', v_done,
                'doneBy', CASE WHEN v_done THEN v_nick ELSE '' END,
                'doneAt', CASE WHEN v_done THEN v_now_hm ELSE '' END
              );
            END IF;
            v_new_chks := v_new_chks || jsonb_build_array(v_chk);
          END LOOP;
          v_row := jsonb_set(v_row, '{checks}', v_new_chks, true);
        END IF;
      END IF;
    END IF;
    v_new_tl := v_new_tl || jsonb_build_array(v_row);
  END LOOP;

  IF NOT v_matched THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象の進行タスクが見つかりませんでした（画面を再読み込みしてください）');
  END IF;

  v_ds := jsonb_set(v_ds, '{timeline}', v_new_tl, true);

  IF v_type = 'event' THEN
    UPDATE public.choir_events
    SET day_schedule = v_ds,
        updated_at = now()
    WHERE id = v_tid
    RETURNING updated_at INTO v_updated_at;
  ELSE
    UPDATE public.daily_plans
    SET day_schedule = v_ds,
        updated_at = now()
    WHERE date = v_plan_date
    RETURNING updated_at INTO v_updated_at;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'targetType', v_type,
    'targetId', v_tid,
    'daySchedule', v_ds,
    'updatedAt', v_updated_at
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.toggle_day_schedule_task_check(text, text, text, text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.toggle_day_schedule_task_check(text, text, text, text, boolean, text) TO authenticated;

-- #300: push_on_notification_insert から本番プロジェクトURLハードコードを除去
CREATE OR REPLACE FUNCTION public.push_on_notification_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_base_url text;
  v_secret text;
BEGIN
  BEGIN
    SELECT NULLIF(btrim(value), '')
    INTO v_base_url
    FROM public.app_secrets
    WHERE key = 'supabase_project_url';

    IF v_base_url IS NULL THEN
      RAISE WARNING '[push_on_notification_insert] supabase_project_url is missing in app_secrets (notification_id=%)', NEW.id;
      RETURN NEW;
    END IF;

    SELECT value INTO v_secret FROM public.app_secrets WHERE key = 'cron_secret';

    IF COALESCE(btrim(v_secret), '') = '' THEN
      RAISE WARNING '[push_on_notification_insert] cron_secret is missing in app_secrets (notification_id=%)', NEW.id;
      RETURN NEW;
    END IF;

    PERFORM net.http_post(
      url := rtrim(v_base_url, '/') || '/functions/v1/send-push',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', v_secret
      ),
      body := jsonb_build_object('id', NEW.id)
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING '[push_on_notification_insert] failed for notification %: % (SQLSTATE=%)', NEW.id, SQLERRM, SQLSTATE;
  END;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.push_on_notification_insert() FROM PUBLIC, anon, authenticated;

-- #013, #018, #245: スキーマ補助列・制約・部分ユニークインデックス
DO $$
BEGIN
  IF to_regclass('public.app_locks') IS NOT NULL THEN
    ALTER TABLE public.app_locks
      ADD COLUMN IF NOT EXISTS expires_at timestamptz;
  END IF;

  IF to_regclass('public.calendar_outbox') IS NOT NULL THEN
    ALTER TABLE public.calendar_outbox
      ADD COLUMN IF NOT EXISTS lease_expires_at timestamptz;
    ALTER TABLE public.calendar_outbox
      DROP CONSTRAINT IF EXISTS calendar_outbox_status_check;
    ALTER TABLE public.calendar_outbox
      ADD CONSTRAINT calendar_outbox_status_check
      CHECK (status = ANY (ARRAY['pending'::text, 'processing'::text, 'applied'::text, 'failed'::text]));
    CREATE INDEX IF NOT EXISTS idx_calendar_outbox_lease
      ON public.calendar_outbox (status, lease_expires_at);
  END IF;

  IF to_regclass('public.muse_requests') IS NOT NULL THEN
    ALTER TABLE public.muse_requests
      DROP CONSTRAINT IF EXISTS muse_requests_idempotency_key_key;
    DROP INDEX IF EXISTS public.muse_requests_idempotency_key_key;
    CREATE UNIQUE INDEX IF NOT EXISTS muse_requests_active_idem_uidx
      ON public.muse_requests (idempotency_key)
      WHERE status IN ('pending'::text, 'processing'::text, 'done'::text);
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
