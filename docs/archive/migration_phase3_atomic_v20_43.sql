-- ============================================================================
-- ChoirLog Migration v20.43 (Phase 3: 基盤強化):
--   アトミックRPC・既読一括更新・サブタスク部分更新・日誌追記/楽観ロック・
--   共有端末Push購読解除・パート通知トリガー改善・非公開大会記録ID参照
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-21（再実行・冪等実行可能）
-- ※適用順序:
--   1) docs/migration_phase1_security_push_rls_v20_41.sql
--   2) docs/migration_phase2_save_daily_plan_v20_42.sql
--   3) docs/migration_phase3_atomic_v20_43.sql（本ファイル）
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. notifications 直接INSERTポリシー閉鎖の再保証（冪等）
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS notifications_insert ON public.notifications;

-- ----------------------------------------------------------------------------
-- 1. P-1(1): 通知既読のアトミック一括追記 RPC（同時既読ロスト解消＆1回通信化）
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mark_notifications_read(p_notif_ids text[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_uid_text text;
  v_my_role text;
  v_count integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT public.is_approved_member() THEN
    RAISE EXCEPTION '権限がありません';
  END IF;

  IF p_notif_ids IS NULL OR COALESCE(array_length(p_notif_ids, 1), 0) = 0 THEN
    RETURN 0;
  END IF;

  v_uid_text := v_uid::text;
  v_my_role := COALESCE(public.my_profile_role(), '');

  UPDATE public.notifications n
  SET read_by = CASE
    WHEN jsonb_typeof(n.read_by) = 'array' THEN
      CASE
        WHEN n.read_by ? v_uid_text THEN n.read_by
        ELSE n.read_by || jsonb_build_array(v_uid_text)
      END
    ELSE jsonb_build_array(v_uid_text)
  END
  WHERE n.id = ANY(p_notif_ids)
    AND (
      n.target_user_id = v_uid
      OR (
        n.target_user_id IS NULL
        AND (n.target_role = 'all'::text OR n.target_role = v_my_role)
      )
    )
    AND NOT (
      jsonb_typeof(n.read_by) = 'array'
      AND (n.read_by ? v_uid_text)
    );

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.mark_notifications_read(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_notifications_read(text[]) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. P-1(2): 事務タスク サブタスク1件のアトミック部分更新 RPC（同時提出上書き防止）
-- ----------------------------------------------------------------------------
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
  v_uid uuid := auth.uid();
  v_uid_text text;
  v_is_staff boolean := public.is_advisor_or_external_staff();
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

  v_uid_text := v_uid::text;

  SELECT * INTO v_task
  FROM public.admin_tasks
  WHERE id = p_task_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION '対象の事務タスクが見つかりません';
  END IF;

  v_subs := CASE WHEN jsonb_typeof(v_task.subtasks) = 'array' THEN v_task.subtasks ELSE '[]'::jsonb END;

  v_touches_done_or_subm := (p_patch ?| ARRAY['done', 'done_by', 'done_at', 'submission_note', 'submission_url']);
  v_touches_verify := (p_patch ?| ARRAY['verified_by', 'verified_at', 'advisor_comment']);

  FOR v_elem IN SELECT elem FROM jsonb_array_elements(v_subs) AS elem LOOP
    IF COALESCE(v_elem ->> 'id', '') = p_subtask_id THEN
      v_found := true;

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

      -- 完了維持のまま確認欄を変更する場合は顧問・外部スタッフのみ許可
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

      IF NOT v_next_done THEN
        -- 未完了へ戻した場合は顧問確認状態をクリア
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

  RETURN to_jsonb(v_task);
END;
$function$;

REVOKE ALL ON FUNCTION public.update_admin_subtask_atomic(text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_admin_subtask_atomic(text, text, jsonb) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. P-1(3): 練習日誌のアトミック追記 ＆ updated_at 楽観ロック対応 RPC
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.append_daily_actual_log(
  p_date date,
  p_entry text,
  p_mode text DEFAULT 'append',
  p_expected_updated_at timestamptz DEFAULT NULL,
  p_prev_actual_log text DEFAULT NULL,
  p_event_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_mode text := COALESCE(NULLIF(btrim(p_mode), ''), 'append');
  v_text text := COALESCE(p_entry, '');
  v_trimmed text := btrim(v_text);
  v_existing public.daily_plans%ROWTYPE;
  v_has_existing boolean := false;
  v_next_log text;
  v_row public.daily_plans%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_approved_member() THEN
    RAISE EXCEPTION '日誌メモを更新する権限がありません';
  END IF;

  IF p_date IS NULL THEN
    RAISE EXCEPTION '対象日付が指定されていません';
  END IF;

  SELECT * INTO v_existing
  FROM public.daily_plans
  WHERE date = p_date
  FOR UPDATE;

  v_has_existing := FOUND;

  IF v_mode = 'append' THEN
    IF v_trimmed = '' THEN
      IF v_has_existing THEN
        RETURN to_jsonb(v_existing);
      END IF;
      RAISE EXCEPTION '追記する内容を入力してください';
    END IF;

    IF v_has_existing AND btrim(COALESCE(v_existing.actual_log, '')) <> '' THEN
      v_next_log := rtrim(v_existing.actual_log) || E'\n' || v_trimmed;
    ELSE
      v_next_log := v_trimmed;
    END IF;
  ELSE
    -- 全文保存モード（楽観ロック検査：他メンバーが先に actual_log を変更していた場合は上書きを防止）
    IF v_has_existing THEN
      IF p_expected_updated_at IS NOT NULL
         AND v_existing.updated_at > (p_expected_updated_at + interval '500 milliseconds')
         AND (
           p_prev_actual_log IS NULL
           OR btrim(COALESCE(v_existing.actual_log, '')) IS DISTINCT FROM btrim(COALESCE(p_prev_actual_log, ''))
         ) THEN
        RAISE EXCEPTION '他のメンバーが先に日誌メモを更新しました。最新の内容を表示するため一度画面を更新してください'
          USING ERRCODE = '40001';
      ELSIF p_expected_updated_at IS NULL
            AND p_prev_actual_log IS NOT NULL
            AND btrim(COALESCE(v_existing.actual_log, '')) IS DISTINCT FROM btrim(COALESCE(p_prev_actual_log, '')) THEN
        RAISE EXCEPTION '他のメンバーが先に日誌メモを更新しました。最新の内容を表示するため一度画面を更新してください'
          USING ERRCODE = '40001';
      END IF;
    END IF;
    v_next_log := btrim(v_text);
  END IF;

  IF v_has_existing THEN
    UPDATE public.daily_plans
    SET actual_log = v_next_log,
        event_id = CASE WHEN p_event_id IS NOT NULL THEN COALESCE(p_event_id, '') ELSE public.daily_plans.event_id END,
        updated_at = now()
    WHERE date = p_date
    RETURNING * INTO v_row;
  ELSE
    INSERT INTO public.daily_plans (date, status, actual_log, event_id, updated_by, updated_at)
    VALUES (p_date, 'draft', v_next_log, COALESCE(p_event_id, ''), v_uid::text, now())
    RETURNING * INTO v_row;
  END IF;

  RETURN to_jsonb(v_row);
END;
$function$;

REVOKE ALL ON FUNCTION public.append_daily_actual_log(date, text, text, timestamptz, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.append_daily_actual_log(date, text, text, timestamptz, text, text) TO authenticated;

-- 既存互換 update_actual_log も現役メンバー必須に整合
CREATE OR REPLACE FUNCTION public.update_actual_log(
  p_date date,
  p_actual_log text,
  p_event_id text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.is_active_approved_member() THEN
    RAISE EXCEPTION 'not allowed';
  END IF;
  INSERT INTO public.daily_plans (date, status, actual_log, event_id, updated_by, updated_at)
  VALUES (p_date, 'draft', COALESCE(p_actual_log, ''), COALESCE(p_event_id, ''), (SELECT auth.uid())::text, now())
  ON CONFLICT (date) DO UPDATE
    SET actual_log = EXCLUDED.actual_log,
        event_id = CASE WHEN p_event_id IS NOT NULL THEN COALESCE(p_event_id, '') ELSE public.daily_plans.event_id END,
        updated_at = now();
END;
$function$;

REVOKE ALL ON FUNCTION public.update_actual_log(date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_actual_log(date, text, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. 3-1: 共有端末でのWeb Push購読混線防止（ログアウト解除RPC ＆ 端末重複整理）
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.upsert_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_device_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_dev text := NULLIF(btrim(COALESCE(p_device_key, '')), '');
  v_sub_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.is_approved_member() THEN
    RAISE EXCEPTION 'not allowed';
  END IF;
  IF NULLIF(btrim(COALESCE(p_endpoint, '')), '') IS NULL THEN
    RAISE EXCEPTION 'invalid endpoint';
  END IF;

  -- 同一物理端末(device_key)に残っている旧アカウントや古いendpointの購読を整理して混線を防ぐ
  IF v_dev IS NOT NULL THEN
    DELETE FROM public.push_subscriptions
    WHERE device_key = v_dev
      AND (endpoint <> p_endpoint OR user_id <> v_uid);
  END IF;

  INSERT INTO public.push_subscriptions (endpoint, user_id, p256dh, auth, device_key, updated_at)
  VALUES (p_endpoint, v_uid, p_p256dh, p_auth, v_dev, now())
  ON CONFLICT (endpoint) DO UPDATE SET
    user_id = EXCLUDED.user_id,
    p256dh = EXCLUDED.p256dh,
    auth = EXCLUDED.auth,
    device_key = COALESCE(EXCLUDED.device_key, public.push_subscriptions.device_key),
    updated_at = now()
  RETURNING id INTO v_sub_id;

  RETURN v_sub_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.upsert_push_subscription(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_push_subscription(text, text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.unregister_push_subscription(
  p_endpoint text DEFAULT NULL,
  p_device_key text DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_ep text := NULLIF(btrim(COALESCE(p_endpoint, '')), '');
  v_dev text := NULLIF(btrim(COALESCE(p_device_key, '')), '');
  v_deleted integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RETURN 0;
  END IF;
  IF v_ep IS NULL AND v_dev IS NULL THEN
    RETURN 0;
  END IF;

  DELETE FROM public.push_subscriptions
  WHERE user_id = v_uid
    AND (
      (v_ep IS NOT NULL AND endpoint = v_ep)
      OR (v_dev IS NOT NULL AND device_key = v_dev)
    );

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$function$;

REVOKE ALL ON FUNCTION public.unregister_push_subscription(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unregister_push_subscription(text, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. 3-2: つぶやき通知トリガー改善（曲別song_parts・サブパート・退部者除外・exercise全体通知）
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.part_label_matches_target(
  p_member_part text,
  p_target_part text
)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN btrim(COALESCE(p_member_part, '')) IN ('', '__none__') THEN false
    WHEN btrim(COALESCE(p_target_part, '')) IN ('', '全体') THEN true
    WHEN btrim(p_member_part) = btrim(p_target_part) THEN true
    WHEN btrim(p_member_part) LIKE btrim(p_target_part) || '%' THEN true
    WHEN btrim(p_target_part) LIKE btrim(p_member_part) || '%' THEN true
    WHEN btrim(p_target_part) LIKE 'メゾ%' AND (
      btrim(p_member_part) LIKE 'メゾ%'
      OR btrim(p_member_part) LIKE 'ソプラノ%'
      OR btrim(p_member_part) LIKE 'アルト%'
    ) THEN true
    WHEN btrim(p_member_part) LIKE 'メゾ%' AND btrim(p_target_part) IN ('ソプラノ', 'アルト', '女声') THEN true
    WHEN btrim(p_target_part) LIKE 'バリトン%' AND (
      btrim(p_member_part) LIKE 'バリトン%'
      OR btrim(p_member_part) LIKE 'テノール%'
      OR btrim(p_member_part) LIKE 'バス%'
    ) THEN true
    WHEN btrim(p_member_part) LIKE 'バリトン%' AND btrim(p_target_part) IN ('テノール', 'バス', '男声') THEN true
    WHEN btrim(p_target_part) = '女声' AND (
      btrim(p_member_part) LIKE 'ソプラノ%'
      OR btrim(p_member_part) LIKE 'メゾ%'
      OR btrim(p_member_part) LIKE 'アルト%'
    ) THEN true
    WHEN btrim(p_target_part) = '男声' AND (
      btrim(p_member_part) LIKE 'テノール%'
      OR btrim(p_member_part) LIKE 'バリトン%'
      OR btrim(p_member_part) LIKE 'バス%'
    ) THEN true
    ELSE false
  END;
$function$;

CREATE OR REPLACE FUNCTION public.member_matches_target_part(
  p_base_part text,
  p_song_parts jsonb,
  p_song_id text,
  p_target_part text
)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public'
AS $function$
DECLARE
  v_tp text := btrim(COALESCE(p_target_part, ''));
  v_sid text := btrim(COALESCE(p_song_id, ''));
  v_sp text;
  v_bp text := btrim(COALESCE(p_base_part, ''));
BEGIN
  IF v_tp = '' OR v_tp = '全体' THEN
    RETURN true;
  END IF;

  -- 対象曲の曲別パート（song_parts）が設定されている場合は最優先で判定（__none__ は不参加除外）
  IF v_sid <> '' AND jsonb_typeof(p_song_parts) = 'object' AND (p_song_parts ? v_sid) THEN
    v_sp := btrim(COALESCE(p_song_parts ->> v_sid, ''));
    IF v_sp = '__none__' THEN
      RETURN false;
    END IF;
    IF v_sp <> '' THEN
      RETURN public.part_label_matches_target(v_sp, v_tp);
    END IF;
  END IF;

  -- 基本パートが設定されていれば判定
  IF v_bp <> '' THEN
    RETURN public.part_label_matches_target(v_bp, v_tp);
  END IF;

  -- 基本パート未設定で曲別 song_parts のみ設定している部員のフォールバック
  IF jsonb_typeof(p_song_parts) = 'object' THEN
    RETURN EXISTS (
      SELECT 1
      FROM jsonb_each_text(p_song_parts) AS kv(k, val)
      WHERE public.part_label_matches_target(val, v_tp)
    );
  END IF;

  RETURN false;
END;
$function$;

REVOKE ALL ON FUNCTION public.part_label_matches_target(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.part_label_matches_target(text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.member_matches_target_part(text, jsonb, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.member_matches_target_part(text, jsonb, text, text) TO authenticated;

-- notifications の不足カラム＆重複防止インデックスを事前保証（単体適用時の欠落防止）
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS sub_tab text NOT NULL DEFAULT ''::text,
  ADD COLUMN IF NOT EXISTS target_id text NOT NULL DEFAULT ''::text,
  ADD COLUMN IF NOT EXISTS source_memo_id text;

CREATE UNIQUE INDEX IF NOT EXISTS notifications_source_memo_recipient_uniq
  ON public.notifications (source_memo_id, COALESCE(target_user_id::text, target_role))
  WHERE source_memo_id IS NOT NULL AND source_memo_id <> ''::text;

CREATE OR REPLACE FUNCTION public.notify_on_memo_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_title text;
  v_body text;
  v_page text;
  v_tid text;
  v_ev_name text;
  v_is_event_kind boolean;
BEGIN
  IF NEW.scope = 'personal' THEN
    RETURN NEW;
  END IF;

  BEGIN
    v_is_event_kind := (COALESCE(NEW.kind, '') = 'event');
    v_page := 'voices';
    v_tid := COALESCE(NEW.id, '');

    IF NEW.event_id IS NOT NULL AND btrim(NEW.event_id) <> '' THEN
      SELECT e.name INTO v_ev_name FROM public.choir_events e WHERE e.id = NEW.event_id;
      IF v_is_event_kind THEN
        v_page := 'events';
        v_tid := NEW.event_id;
      END IF;
    END IF;

    v_title := CASE
      WHEN NEW.scope = 'advisor_only' AND v_is_event_kind THEN
        '🔒 ' || COALESCE(NULLIF(NEW.author_name, ''), '部員') || 'さんの大会記録（顧問のみ）'
      WHEN NEW.scope = 'advisor_only' THEN
        '🔒 ' || COALESCE(NULLIF(NEW.author_name, ''), '部員') || 'さんのつぶやき（顧問のみ）'
      WHEN v_is_event_kind THEN
        '🎤 ' || COALESCE(NULLIF(NEW.author_name, ''), '部員') || 'さんの大会記録'
        || CASE WHEN v_ev_name IS NOT NULL THEN '（' || v_ev_name || '）' ELSE '' END
      ELSE
        '💬 ' || COALESCE(NULLIF(NEW.author_name, ''), '部員') || 'さんのつぶやき'
        || CASE NEW.scope
             WHEN 'part' THEN '（' || COALESCE(NULLIF(NEW.target_part, ''), 'パート') || '）'
             WHEN 'exercise' THEN '（体操・発声）'
             ELSE CASE WHEN v_ev_name IS NOT NULL THEN '（' || v_ev_name || '）' ELSE '' END
           END
    END;

    v_body := left(COALESCE(NULLIF(NEW.summary, ''), NEW.raw_text, ''), 80);

    IF NEW.scope = 'advisor_only' THEN
      INSERT INTO public.notifications (id, target_role, title, body, target_page, sub_tab, target_id, read_by, time_label, source_memo_id)
      VALUES (
        gen_random_uuid()::text,
        'advisor',
        v_title, v_body, v_page, '', v_tid,
        CASE WHEN NEW.author_id IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(NEW.author_id::text) END,
        COALESCE(NEW.time_label, ''),
        NEW.id
      )
      ON CONFLICT DO NOTHING;
    ELSIF NEW.scope = 'part' THEN
      INSERT INTO public.notifications (id, target_role, target_user_id, title, body, target_page, sub_tab, target_id, time_label, source_memo_id)
      SELECT gen_random_uuid()::text, 'user', p.id, v_title, v_body, v_page, '', v_tid, COALESCE(NEW.time_label, ''), NEW.id
      FROM public.profiles p
      WHERE p.is_approved = TRUE
        AND COALESCE(p.member_status, 'active'::text) <> 'retired'::text
        AND p.id IS DISTINCT FROM NEW.author_id
        AND public.member_matches_target_part(p.part, p.song_parts, NEW.song_id, NEW.target_part)
      ON CONFLICT DO NOTHING;
    ELSE
      -- scope = 'all' および 'exercise' は全メンバーの通知ベルに表示されるよう target_role = 'all' とする
      INSERT INTO public.notifications (id, target_role, title, body, target_page, sub_tab, target_id, read_by, time_label, source_memo_id)
      VALUES (
        gen_random_uuid()::text,
        'all',
        v_title, v_body, v_page, '', v_tid,
        CASE WHEN NEW.author_id IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(NEW.author_id::text) END,
        COALESCE(NEW.time_label, ''),
        NEW.id
      )
      ON CONFLICT DO NOTHING;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING '[notify_on_memo_insert] skipped notification for memo %: % (SQLSTATE=%)', NEW.id, SQLERRM, SQLSTATE;
  END;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_on_memo_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_notify_on_memo_insert ON public.memos;
CREATE TRIGGER trg_notify_on_memo_insert
  AFTER INSERT ON public.memos
  FOR EACH ROW EXECUTE FUNCTION public.notify_on_memo_insert();

-- ----------------------------------------------------------------------------
-- 6. 3-3: 顧問限定（advisor_only）大会結果の存在チェック専用 RPC（内容は返さず23505衝突を防止）
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_advisor_locked_comp_event_ids()
RETURNS text[]
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN public.is_approved_member() THEN
      COALESCE(
        ARRAY(
          SELECT cr.event_id
          FROM public.competition_records cr
          WHERE cr.visibility = 'advisor_only'::text
            AND cr.event_id IS NOT NULL
        ),
        ARRAY[]::text[]
      )
    ELSE ARRAY[]::text[]
  END;
$function$;

REVOKE ALL ON FUNCTION public.get_advisor_locked_comp_event_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_advisor_locked_comp_event_ids() TO authenticated;

NOTIFY pgrst, 'reload schema';
