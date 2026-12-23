-- ============================================================================
-- ChoirLog Migration v20.62:
--   パートリーダー（partLeader）の日別練習予定・本番予定作成権限開放
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-23（冪等・再実行可能）
--
-- 【重要：適用順序】
--   フロントエンドでパーリーが予定・本番を保存する前に、
--   Supabase SQL Editor で本SQLを実行してください。
--   （※分岐データ branches は既存の daily_plans.timetable / choir_events.day_schedule
--     JSONB 内に格納。ホール練習等の外部練習日スケジュール用に daily_plans.day_schedule カラムを追加）
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. 本番予定管理権限ヘルパー public.can_manage_events() 新設
--    （顧問・外部スタッフ・現役学指揮・現役パーリー・現役部長/副部長）
--    ※事務タスク管理権限 public.can_manage_admin_tasks() は従来範囲を維持
-- ----------------------------------------------------------------------------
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

REVOKE ALL ON FUNCTION public.can_manage_events() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_events() TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. choir_events RLS 更新（コマンド別単一ポリシーを維持しパーリーを許可）
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS choir_events_insert ON public.choir_events;
CREATE POLICY choir_events_insert
  ON public.choir_events
  FOR INSERT
  TO authenticated
  WITH CHECK (public.can_manage_events());

DROP POLICY IF EXISTS choir_events_update ON public.choir_events;
CREATE POLICY choir_events_update
  ON public.choir_events
  FOR UPDATE
  TO authenticated
  USING (public.can_manage_events())
  WITH CHECK (public.can_manage_events());

DROP POLICY IF EXISTS choir_events_delete ON public.choir_events;
CREATE POLICY choir_events_delete
  ON public.choir_events
  FOR DELETE
  TO authenticated
  USING (public.can_manage_events());

-- ----------------------------------------------------------------------------
-- 3. daily_plans RLS 再保証（現役かつ学指揮・パーリー・部長/副部長・顧問/外部スタッフ）
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS daily_plans_write_leaders ON public.daily_plans;
DROP POLICY IF EXISTS daily_plans_insert ON public.daily_plans;
DROP POLICY IF EXISTS daily_plans_update ON public.daily_plans;
DROP POLICY IF EXISTS daily_plans_delete ON public.daily_plans;

CREATE POLICY daily_plans_insert
  ON public.daily_plans
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_active_approved_member()
    AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks())
  );

CREATE POLICY daily_plans_update
  ON public.daily_plans
  FOR UPDATE
  TO authenticated
  USING (
    public.is_active_approved_member()
    AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks())
  )
  WITH CHECK (
    public.is_active_approved_member()
    AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks())
  );

CREATE POLICY daily_plans_delete
  ON public.daily_plans
  FOR DELETE
  TO authenticated
  USING (
    public.is_active_approved_member()
    AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks())
  );

-- ----------------------------------------------------------------------------
-- 4. save_daily_plan_atomic RPC 更新
--    - partLeader にも全体タイムテーブル・分岐予定の保存（draft / pending）を許可
--    - 即時公開（approved）は顧問・外部指導スタッフのみ許可（生徒は自動で pending へ安全降格）
--    - 既存の part_plans / actual_log / advisor_comment の同時編集保護（v20.42）を完全維持
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_daily_plan_atomic(p_plan jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_date date := (p_plan->>'date')::date;
  v_req_status text := COALESCE(NULLIF(p_plan->>'status', ''), 'draft');
  v_final_status text;
  v_clear_actual_log boolean := COALESCE((p_plan->>'clear_actual_log')::boolean, false);
  v_row public.daily_plans%ROWTYPE;
BEGIN
  IF NOT (
    public.is_active_approved_member()
    AND (
      public.has_role(ARRAY['conductor'::text, 'partLeader'::text])
      OR public.can_manage_admin_tasks()
    )
  ) THEN
    RAISE EXCEPTION '練習計画の編集権限がありません';
  END IF;

  -- 即時公開（approved）は顧問・外部指導スタッフのみ許可（生徒役職は pending へ安全降格）
  v_final_status := CASE
    WHEN v_req_status = 'approved' AND NOT public.is_advisor_or_external_staff() THEN 'pending'
    ELSE v_req_status
  END;

  INSERT INTO public.daily_plans (
    date, status, updated_by, practice_start, practice_end, goal, source_note,
    timetable, part_plans, has_part_practice, part_practice_time_range, part_practice_note,
    part_practice_notified_at, has_exercise_slot, exercise_time_range, exercise_slot_note,
    exercise_notified_at, advisor_comment, actual_log, event_id, venue_id, updated_at
  )
  VALUES (
    v_date,
    v_final_status,
    COALESCE(p_plan->>'updated_by', ''),
    COALESCE(NULLIF(p_plan->>'practice_start', ''), '15:35'),
    COALESCE(NULLIF(p_plan->>'practice_end', ''), '17:00'),
    COALESCE(p_plan->>'goal', ''),
    COALESCE(p_plan->>'source_note', ''),
    CASE WHEN jsonb_typeof(p_plan->'timetable') = 'array' THEN p_plan->'timetable' ELSE '[]'::jsonb END,
    CASE WHEN (p_plan ? 'part_plans') AND jsonb_typeof(p_plan->'part_plans') = 'object' THEN p_plan->'part_plans' ELSE '{}'::jsonb END,
    COALESCE((p_plan->>'has_part_practice')::boolean, false),
    COALESCE(p_plan->>'part_practice_time_range', ''),
    COALESCE(p_plan->>'part_practice_note', ''),
    COALESCE(p_plan->>'part_practice_notified_at', ''),
    COALESCE((p_plan->>'has_exercise_slot')::boolean, false),
    COALESCE(p_plan->>'exercise_time_range', ''),
    COALESCE(p_plan->>'exercise_slot_note', ''),
    COALESCE(p_plan->>'exercise_notified_at', ''),
    CASE WHEN public.is_advisor_or_external_staff() THEN COALESCE(p_plan->>'advisor_comment', '') ELSE '' END,
    COALESCE(p_plan->>'actual_log', ''),
    COALESCE(p_plan->>'event_id', ''),
    NULLIF(btrim(COALESCE(p_plan->>'venue_id', '')), ''),
    now()
  )
  ON CONFLICT (date) DO UPDATE SET
    status = EXCLUDED.status,
    updated_by = EXCLUDED.updated_by,
    practice_start = EXCLUDED.practice_start,
    practice_end = EXCLUDED.practice_end,
    goal = EXCLUDED.goal,
    source_note = EXCLUDED.source_note,
    timetable = EXCLUDED.timetable,
    part_plans = CASE
      WHEN (p_plan ? 'part_plans') AND jsonb_typeof(p_plan->'part_plans') = 'object'
        THEN COALESCE(public.daily_plans.part_plans, '{}'::jsonb) || (p_plan->'part_plans')
      ELSE COALESCE(public.daily_plans.part_plans, '{}'::jsonb)
    END,
    has_part_practice = EXCLUDED.has_part_practice,
    part_practice_time_range = EXCLUDED.part_practice_time_range,
    part_practice_note = EXCLUDED.part_practice_note,
    part_practice_notified_at = CASE WHEN EXCLUDED.part_practice_notified_at <> '' THEN EXCLUDED.part_practice_notified_at ELSE public.daily_plans.part_practice_notified_at END,
    has_exercise_slot = EXCLUDED.has_exercise_slot,
    exercise_time_range = EXCLUDED.exercise_time_range,
    exercise_slot_note = EXCLUDED.exercise_slot_note,
    exercise_notified_at = CASE WHEN EXCLUDED.exercise_notified_at <> '' THEN EXCLUDED.exercise_notified_at ELSE public.daily_plans.exercise_notified_at END,
    advisor_comment = CASE
      WHEN public.is_advisor_or_external_staff() AND (p_plan ? 'advisor_comment') THEN COALESCE(p_plan->>'advisor_comment', '')
      ELSE public.daily_plans.advisor_comment
    END,
    actual_log = CASE
      WHEN v_clear_actual_log THEN ''
      WHEN (p_plan ? 'actual_log') THEN COALESCE(p_plan->>'actual_log', '')
      ELSE public.daily_plans.actual_log
    END,
    event_id = CASE WHEN p_plan ? 'event_id' THEN COALESCE(p_plan->>'event_id', '') ELSE public.daily_plans.event_id END,
    venue_id = CASE WHEN p_plan ? 'venue_id' THEN NULLIF(btrim(COALESCE(p_plan->>'venue_id', '')), '') ELSE public.daily_plans.venue_id END,
    updated_at = now()
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$function$;

REVOKE ALL ON FUNCTION public.save_daily_plan_atomic(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_daily_plan_atomic(jsonb) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. カレンダー由来本番の一括整理 RPC にも can_manage_events() を整合
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.purge_gcal_imported_events(p_event_ids text[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_ids text[];
  v_target_ids text[];
  v_ignored integer := 0;
  v_deleted integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT (
    public.is_active_approved_member()
    AND (public.is_advisor_or_external_staff() OR public.can_manage_events())
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', '本番予定を整理する権限がありません');
  END IF;

  SELECT COALESCE(array_agg(DISTINCT btrim(x)), ARRAY[]::text[])
  INTO v_ids
  FROM unnest(COALESCE(p_event_ids, ARRAY[]::text[])) AS x
  WHERE btrim(COALESCE(x, '')) <> '';

  IF COALESCE(array_length(v_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object('ok', true, 'deletedCount', 0, 'ignoredSyncCount', 0);
  END IF;

  SELECT COALESCE(array_agg(e.id), ARRAY[]::text[])
  INTO v_target_ids
  FROM public.choir_events e
  WHERE e.id = ANY(v_ids)
    AND (
      e.id LIKE 'ev_gcal_%'
      OR COALESCE(e.note, '') LIKE '%[Googleカレンダー連携]%'
      OR EXISTS (SELECT 1 FROM public.calendar_sync_items s WHERE s.linked_event_id = e.id)
    );

  IF COALESCE(array_length(v_target_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object('ok', true, 'deletedCount', 0, 'ignoredSyncCount', 0);
  END IF;

  UPDATE public.calendar_sync_items s
  SET sync_state = 'ignored',
      linked_event_id = '',
      change_summary = '本番予定から一括除外済（再取込しない）',
      updated_at = now()
  FROM public.choir_events e
  WHERE e.id = ANY(v_target_ids)
    AND (
      s.linked_event_id = e.id
      OR (
        s.item_kind = 'event'
        AND s.target_date::text = left(COALESCE(e.date::text, ''), 10)
        AND lower(btrim(s.summary)) = lower(btrim(COALESCE(e.name, '')))
      )
    );
  GET DIAGNOSTICS v_ignored = ROW_COUNT;

  DELETE FROM public.calendar_outbox
  WHERE entity_kind = 'event' AND entity_id = ANY(v_target_ids);

  DELETE FROM public.choir_events
  WHERE id = ANY(v_target_ids);
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  RETURN jsonb_build_object(
    'ok', true,
    'deletedCount', v_deleted,
    'ignoredSyncCount', v_ignored
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.purge_gcal_imported_events(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.purge_gcal_imported_events(text[]) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. 会場データベース（public.venues）への横浜市施設予約・空き状況リンク一括補完
--    - 既存の予約URL（手入力済み）は上書きせず保護（旧ドメイン yoyaku.city.yokohama のみ新URLへ更新）
--    - 横浜市立文化施設（関内ホール・各区民文化センター・公会堂・市民プラザ・地区センター等）へ
--      新「横浜市市民利用施設予約システム」URL を設定
--    - 横浜みなとみらいホール・神奈川県立音楽堂は各専用の空き状況/貸出ページを設定
-- ----------------------------------------------------------------------------
UPDATE public.venues
SET booking_url = 'https://yokohama-minatomiraihall.jp/rent/',
    booking_info = CASE
      WHEN btrim(COALESCE(booking_info, '')) = '' THEN '横浜みなとみらいホール 施設貸出・音楽練習室WEB予約案内'
      ELSE booking_info
    END,
    updated_at = now()
WHERE btrim(COALESCE(booking_url, '')) = ''
  AND name ILIKE '%みなとみらいホール%';

UPDATE public.venues
SET booking_url = 'https://www.kanagawa-ongakudo.com/rent/vacant',
    booking_info = CASE
      WHEN btrim(COALESCE(booking_info, '')) = '' THEN '神奈川県立音楽堂 空き状況カレンダー'
      ELSE booking_info
    END,
    updated_at = now()
WHERE btrim(COALESCE(booking_url, '')) = ''
  AND name ILIKE '%県立音楽堂%';

UPDATE public.venues
SET booking_url = 'https://www.shisetsu.city.yokohama.lg.jp/user/',
    booking_info = CASE
      WHEN btrim(COALESCE(booking_info, '')) = '' THEN '横浜市市民利用施設予約システム（空き状況照会・抽選・随時予約）'
      ELSE booking_info
    END,
    updated_at = now()
WHERE (
    btrim(COALESCE(booking_url, '')) = ''
    OR booking_url ILIKE '%yoyaku.city.yokohama%'
  )
  AND name NOT ILIKE '%県立%'
  AND name NOT ILIKE '%県民ホール%'
  AND name NOT ILIKE '%みなとみらいホール%'
  AND name NOT ILIKE '%芸術劇場%'
  AND (
    address ILIKE '%横浜市%'
    OR name ILIKE '%横浜市%'
    OR name ILIKE '%関内ホール%'
    OR name ILIKE '%さくらプラザ%'
    OR name ILIKE '%リリス%'
    OR name ILIKE '%フィリアホール%'
    OR name ILIKE '%かなっくホール%'
    OR name ILIKE '%サルビアホール%'
    OR name ILIKE '%サンハート%'
    OR name ILIKE '%テアトルフォンテ%'
    OR name ILIKE '%みどりアートパーク%'
    OR name ILIKE '%ひまわりの郷%'
    OR name ILIKE '%杉田劇場%'
    OR name ILIKE '%長浜ホール%'
    OR name ILIKE '%ミズキーホール%'
    OR name ILIKE '%あじさいプラザ%'
    OR name ILIKE '%開港記念会館%'
    OR name ILIKE '%岩間市民プラザ%'
    OR name ILIKE '%吉野町市民プラザ%'
    OR (
      (address ILIKE '%横浜%' OR access_info ILIKE '%横浜%')
      AND (
        name ILIKE '%区民文化センター%'
        OR name ILIKE '%公会堂%'
        OR name ILIKE '%地区センター%'
        OR name ILIKE '%コミュニティハウス%'
        OR name ILIKE '%市民プラザ%'
        OR name ILIKE '%青少年育成センター%'
      )
    )
  );

-- ----------------------------------------------------------------------------
-- 7. Googleカレンダー取込予定の種別拡張（練習 / 本番 / 企画 / 一部部員 / 休み / その他）
--    - item_kind に 'project'（🎉 企画予定）と 'partial'（👥 一部部員の予定）を追加
--    - 手動で種別変更した予定が次回同期で上書きされないよう kind_locked カラムを追加
--    - 既存の取込データ（初詣企画・係会・一部部員練など）も新ルールで自動再分類し、
--      通常練習と誤認して自動生成された未編集 daily_plans プレースホルダを安全に整理
-- ----------------------------------------------------------------------------
ALTER TABLE public.calendar_sync_items
  ADD COLUMN IF NOT EXISTS kind_locked boolean NOT NULL DEFAULT false;

ALTER TABLE public.calendar_sync_items
  DROP CONSTRAINT IF EXISTS calendar_sync_items_kind_check;

ALTER TABLE public.calendar_sync_items
  ADD CONSTRAINT calendar_sync_items_kind_check
  CHECK (
    item_kind = ANY (
      ARRAY[
        'practice'::text,
        'event'::text,
        'project'::text,
        'partial'::text,
        'off'::text,
        'other'::text
      ]
    )
  );

-- 7-1. 既存取込データの再分類①：一部部員の予定（会議・係会・抽選会・学年/男女/パート別・有志・個人合わせ等）
UPDATE public.calendar_sync_items
SET item_kind = 'partial',
    linked_plan_date = NULL,
    updated_at = now()
WHERE NOT kind_locked
  AND item_kind IN ('practice', 'other')
  AND summary !~* '(全体練習|全員)'
  AND (
    summary ~* '(幹部|部長会|副部長|パーリー会|パトリ会|パートリーダー|係会|係会議|選曲|実行委員|代表者会議|顧問会議|抽選会|総会|打合せ|打ち合わせ|ミーティング|会議|面談|引継ぎ|引き継ぎ|買出し|買い出し|チケット係|会計|広報|衣装採寸|採寸|写真撮影|卒アル|卒業アルバム|搬入係|先発|下見|会場見学)'
    OR summary ~* '(一部部員|有志|希望者|自主練|個人練|個人レッスン|ボイトレ個人|伴奏合わせ|指揮合わせ|アンコン練|アンサンブル練|重唱|[1１一]年(生)?(のみ|練)|[2２二]年(生)?(のみ|練)|[3３三]年(生)?(のみ|練)|上級生|下級生|新入生のみ|男声(のみ|練)|女声(のみ|練)|ソプラノ(のみ|練)|アルト(のみ|練)|テノール(のみ|練)|バス(のみ|練)|パート別)'
  );

-- 7-2. 既存取込データの再分類②：企画予定（初詣企画・新歓・三送会・レク・合宿・鑑賞会・打ち上げ等）
UPDATE public.calendar_sync_items
SET item_kind = 'project',
    linked_plan_date = NULL,
    updated_at = now()
WHERE NOT kind_locked
  AND item_kind IN ('practice', 'other')
  AND summary !~* '(会議|ミーティング|係会|打合せ|打ち合わせ)'
  AND summary ~* '(初詣|企画|新歓|歓迎会|三送会|3送会|卒部|お別れ会|送別会|クリスマス|クリパ|ハロウィン|お花見|花見|BBQ|バーベキュー|打ち上げ|打上げ|親睦会|懇親会|交流会|茶話会|忘年会|新年会|レク|レクリエーション|お楽しみ会|合宿|遠足|鑑賞会|芸術鑑賞|映画鑑賞|カラオケ|ボウリング|パーティー|食事会)';

-- 7-3. 企画・一部部員予定へ再分類された結果、同日に通常練習（practice / off）が存在しない日の
--      自動生成のみの空 daily_plans を整理（タイムテーブル・日誌・パート練・当日予定がある日は完全保護）
ALTER TABLE public.daily_plans
  ADD COLUMN IF NOT EXISTS day_schedule jsonb NOT NULL DEFAULT '{}'::jsonb;

DELETE FROM public.daily_plans dp
WHERE dp.updated_by = 'Googleカレンダー連携'
  AND COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(dp.timetable) = 'array' THEN dp.timetable ELSE '[]'::jsonb END), 0) = 0
  AND btrim(COALESCE(dp.actual_log, '')) = ''
  AND (dp.day_schedule IS NULL OR dp.day_schedule = '{}'::jsonb)
  AND (
    dp.part_plans IS NULL
    OR dp.part_plans = '{}'::jsonb
    OR NOT EXISTS (
      SELECT 1 FROM jsonb_each_text(CASE WHEN jsonb_typeof(dp.part_plans) = 'object' THEN dp.part_plans ELSE '{}'::jsonb END) kv
      WHERE btrim(kv.value) <> ''
    )
  )
  AND NOT EXISTS (
    SELECT 1 FROM public.calendar_sync_items s
    WHERE s.target_date = dp.date
      AND s.sync_state NOT IN ('ignored', 'calendar_deleted')
      AND s.item_kind IN ('practice', 'off')
  );

-- ----------------------------------------------------------------------------
-- 8. ホール練習・外部会場練習日の当日スケジュール（集合・乗換経路・持ち物・しおり）保存 RPC
--    - 事務タスクのサブタスク担当になった一般部員を含む、承認済みの現役メンバー・スタッフが保存可能
--    - 既存のタイムテーブル・目標・パート練・振り返り日誌を上書きせず day_schedule のみ安全に更新
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_plan_day_schedule(
  p_date date,
  p_day_schedule jsonb,
  p_default_origin text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_nick text := '';
  v_clean jsonb;
  v_start text := '09:30';
  v_end text := '16:30';
  v_goal text := '';
  v_cal record;
  v_row public.daily_plans%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_approved_member() THEN
    RETURN jsonb_build_object('ok', false, 'error', '承認済みの現役メンバー・スタッフのみ保存できます');
  END IF;

  IF p_date IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象の日付が指定されていません');
  END IF;

  IF p_day_schedule IS NULL OR jsonb_typeof(p_day_schedule) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'スケジュールデータの形式が不正です');
  END IF;

  IF octet_length(p_day_schedule::text) > 120000 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'スケジュールデータが大きすぎます（文字数を減らしてください）');
  END IF;

  SELECT COALESCE(nickname, '部員') INTO v_nick
  FROM public.profiles
  WHERE id = v_uid;

  v_clean := p_day_schedule || jsonb_build_object(
    'updatedByUid', v_uid::text,
    'updatedByName', v_nick,
    'updatedAt', now()
  );

  UPDATE public.daily_plans
  SET day_schedule = v_clean,
      updated_at = now()
  WHERE date = p_date
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    SELECT summary, start_time, end_time, is_all_day
    INTO v_cal
    FROM public.calendar_sync_items
    WHERE target_date = p_date
      AND sync_state NOT IN ('ignored', 'calendar_deleted')
      AND item_kind IN ('practice', 'project', 'partial')
    ORDER BY (CASE WHEN item_kind = 'practice' THEN 0 ELSE 1 END), updated_at DESC
    LIMIT 1;

    IF FOUND THEN
      IF NOT COALESCE(v_cal.is_all_day, false) AND btrim(COALESCE(v_cal.start_time, '')) <> '' THEN
        v_start := btrim(v_cal.start_time);
      END IF;
      IF NOT COALESCE(v_cal.is_all_day, false) AND btrim(COALESCE(v_cal.end_time, '')) <> '' THEN
        v_end := btrim(v_cal.end_time);
      END IF;
      v_goal := btrim(COALESCE(v_cal.summary, ''));
    END IF;

    INSERT INTO public.daily_plans (
      date, status, updated_by, practice_start, practice_end, goal, day_schedule, updated_at
    )
    VALUES (
      p_date, 'draft', v_nick, v_start, v_end, v_goal, v_clean, now()
    )
    ON CONFLICT (date) DO UPDATE SET
      day_schedule = EXCLUDED.day_schedule,
      updated_at = now()
    RETURNING * INTO v_row;
  END IF;

  IF p_default_origin IS NOT NULL AND btrim(p_default_origin) <> '' THEN
    UPDATE public.app_meta
    SET value = COALESCE(value, '{}'::jsonb) || jsonb_build_object('defaultOriginPlace', left(btrim(p_default_origin), 120)),
        updated_at = now()
    WHERE key = 'google_sync_config'
      AND btrim(COALESCE(value ->> 'defaultOriginPlace', '')) = '';
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'date', v_row.date,
    'daySchedule', v_row.day_schedule,
    'plan', to_jsonb(v_row),
    'updatedAt', v_row.updated_at
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.save_plan_day_schedule(date, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_plan_day_schedule(date, jsonb, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
