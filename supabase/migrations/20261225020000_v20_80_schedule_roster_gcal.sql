-- ============================================================================
-- ChoirLog v20.80:
--   1. カレンダー宣伝・チラシ挟み込み等の誤練習判定修正 ＆ 自動生成 daily_plans 整理
--   2. 顧問専用・重複/不要メンバー削除 RPC (advisor_delete_member_profile)
--   3. 当日進行内タスクの1タップ完了チェック専用アトミック RPC (toggle_day_schedule_task_check)
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 備考: 再実行安全（CREATE OR REPLACE / DO ブロック）。最小権限（REVOKE PUBLIC/anon）。
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. カレンダー宣伝・挟み込み等の再分類ヘルパー関数 ＆ 既存データ即時クリーンアップ
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reclassify_promo_calendar_items()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_reclassified int := 0;
  v_cleaned_plans int := 0;
BEGIN
  -- SQLマイグレーション直実行（auth.uid() IS NULL かつ postgres/service_role）またはイベント管理権限者のみ許可
  IF v_uid IS NOT NULL AND NOT public.can_manage_events() THEN
    RETURN jsonb_build_object('ok', false, 'error', '顧問または部長・副部長・学生指揮者のみ実行できます');
  END IF;

  WITH updated_items AS (
    UPDATE public.calendar_sync_items
    SET item_kind = 'partial',
        linked_plan_date = NULL,
        updated_at = now()
    WHERE COALESCE(kind_locked, false) = false
      AND item_kind = 'practice'
      AND COALESCE(summary, '') !~ '(全体練習|全員参加|部員全員)'
      AND (
        COALESCE(summary, '') ~* '(挟み込み|はさみ込み|挟みこみ|はさみこみ|折込|折り込み|折りこみ|宣伝|チラシ|ビラ配り|ビラ撒き|フライヤー|ポスター掲示|ポスティング|広報活動|パンフ折|やえいずむ)'
        OR COALESCE(description, '') ~* '(チラシ挟み込み|パンフレット挟み込み|宣伝活動|広報係のみ)'
      )
    RETURNING id, target_date
  ),
  affected_dates AS (
    SELECT DISTINCT target_date AS d
    FROM updated_items
    WHERE target_date IS NOT NULL
  ),
  deleted_plans AS (
    DELETE FROM public.daily_plans dp
    USING affected_dates ad
    WHERE dp.date = ad.d
      AND COALESCE(dp.updated_by, '') = 'Googleカレンダー連携'
      AND COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(dp.timetable) = 'array' THEN dp.timetable ELSE '[]'::jsonb END), 0) = 0
      AND btrim(COALESCE(dp.actual_log, '')) = ''
      AND (dp.day_schedule IS NULL OR dp.day_schedule = '{}'::jsonb)
      AND NOT EXISTS (
        SELECT 1
        FROM jsonb_each_text(CASE WHEN jsonb_typeof(dp.part_plans) = 'object' THEN dp.part_plans ELSE '{}'::jsonb END) kv
        WHERE btrim(COALESCE(kv.value, '')) <> ''
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.calendar_sync_items c2
        WHERE c2.target_date = ad.d
          AND c2.sync_state NOT IN ('ignored', 'calendar_deleted')
          AND c2.item_kind IN ('practice', 'off')
      )
    RETURNING dp.date
  )
  SELECT
    (SELECT count(*) FROM updated_items),
    (SELECT count(*) FROM deleted_plans)
  INTO v_reclassified, v_cleaned_plans;

  RETURN jsonb_build_object(
    'ok', true,
    'reclassifiedCount', v_reclassified,
    'cleanedPlanCount', v_cleaned_plans
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.reclassify_promo_calendar_items() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reclassify_promo_calendar_items() TO authenticated;

-- マイグレーション適用時に既存の「27日のやえいずむの挟み込み」等の誤分類を即時修正
DO $$
BEGIN
  PERFORM public.reclassify_promo_calendar_items();
END $$;

-- ----------------------------------------------------------------------------
-- 2. 顧問専用：重複登録・不要メンバー削除 RPC（任意で本アカウントへのデータ引継ぎ対応）
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.advisor_delete_member_profile(
  p_target_uid uuid,
  p_merge_into_uid uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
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

    -- 投稿・欠席連絡・顧問BOX・タスク作成/完了者の紐づけを引き継ぎ
    UPDATE public.memos SET author_id = p_merge_into_uid WHERE author_id = p_target_uid;
    UPDATE public.absences SET member_id = p_merge_into_uid WHERE member_id = p_target_uid;
    UPDATE public.absences SET reported_by = p_merge_into_uid WHERE reported_by = p_target_uid;
    UPDATE public.advisor_box SET author_id = p_merge_into_uid WHERE author_id = p_target_uid;
    UPDATE public.admin_tasks SET created_by = p_merge_into_uid WHERE created_by = p_target_uid;
    UPDATE public.admin_tasks SET completed_by = p_merge_into_uid WHERE completed_by = p_target_uid;
  END IF;

  -- admin_tasks の assignee_ids / subtasks[].assignee_ids から削除対象IDを除去（引継ぎ先があれば重複なく置換）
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

  -- profiles を明示削除し、さらに auth.users を削除（セッション・トークンも CASCADE 失効）
  DELETE FROM public.profiles WHERE id = p_target_uid;
  DELETE FROM auth.users WHERE id = p_target_uid;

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

-- ----------------------------------------------------------------------------
-- 3. 当日進行内タスク：1タップ完了チェック専用アトミック RPC
--    現役承認済メンバー全員が、スケジュール本文を競合上書きせずに指定チェック項目のみ安全にトグル可能
-- ----------------------------------------------------------------------------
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
    SELECT day_schedule INTO v_ds
    FROM public.daily_plans
    WHERE date = v_tid::date
    FOR UPDATE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('ok', false, 'error', '対象日の予定データが見つかりません');
    END IF;
  END IF;

  IF v_ds IS NULL OR jsonb_typeof(v_ds) <> 'object' OR jsonb_typeof(v_ds -> 'timeline') <> 'array' THEN
    RETURN jsonb_build_object('ok', false, 'error', '当日進行表がまだ作成されていません');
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
    WHERE date = v_tid::date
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

NOTIFY pgrst, 'reload schema';
