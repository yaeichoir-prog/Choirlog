-- ============================================================================
-- ChoirLog Migration v20.60:
--   1. Googleカレンダー過去予定・通知/説明会混入防止 ＆ 削除復活ブロック
--   2. カレンダー活動日・時間の練習計画連動 ＆ アプリ→Googleカレンダー双方向書き戻しキュー
--   3. 本番当日スケジュール（逆算タイムライン・経路検索・持ち物）保存列＆担当者保存RPC
--
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-22（冪等・再実行可能）
--
-- 【重要：適用順序】
--   1. フロント公開より先に Supabase SQL Editor で本SQLを実行
--   2. Edge Function を再デプロイ:
--      npx supabase functions deploy google-sync --project-ref hcqthvfcmbhyrhqacqwx --no-verify-jwt
--   3. フロントエンド（GitHub Pages）反映 ＆ 学校GASスクリプト貼り替え
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. choir_events に当日スケジュール格納列 day_schedule (JSONB) を追加
-- ----------------------------------------------------------------------------
ALTER TABLE public.choir_events
  ADD COLUMN IF NOT EXISTS day_schedule jsonb NOT NULL DEFAULT '{}'::jsonb;

-- ----------------------------------------------------------------------------
-- 2. アプリ → Googleカレンダー 双方向書き戻しキュー（calendar_outbox）
--    自然キー id = 'plan::YYYY-MM-DD' / 'event::<event_id>' で連続編集を自動集約
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.calendar_outbox (
  id text PRIMARY KEY,
  entity_kind text NOT NULL
    CONSTRAINT calendar_outbox_kind_check CHECK (entity_kind = ANY (ARRAY['plan'::text, 'event'::text])),
  entity_id text NOT NULL,
  action text NOT NULL DEFAULT 'upsert'::text
    CONSTRAINT calendar_outbox_action_check CHECK (action = ANY (ARRAY['upsert'::text, 'delete'::text])),
  target_date date NOT NULL,
  title text NOT NULL DEFAULT ''::text,
  description text NOT NULL DEFAULT ''::text,
  location text NOT NULL DEFAULT ''::text,
  is_all_day boolean NOT NULL DEFAULT false,
  start_time text NOT NULL DEFAULT ''::text,
  end_time text NOT NULL DEFAULT ''::text,
  gcal_event_id text NOT NULL DEFAULT ''::text,
  status text NOT NULL DEFAULT 'pending'::text
    CONSTRAINT calendar_outbox_status_check CHECK (status = ANY (ARRAY['pending'::text, 'applied'::text, 'failed'::text])),
  error_message text NOT NULL DEFAULT ''::text,
  updated_by text NOT NULL DEFAULT ''::text,
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_calendar_outbox_pending
  ON public.calendar_outbox USING btree (status, target_date)
  WHERE status = 'pending'::text;

ALTER TABLE public.calendar_outbox ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.calendar_outbox TO authenticated;
GRANT ALL ON public.calendar_outbox TO service_role;
REVOKE ALL ON public.calendar_outbox FROM anon;

DROP POLICY IF EXISTS calendar_outbox_select ON public.calendar_outbox;
CREATE POLICY calendar_outbox_select
  ON public.calendar_outbox
  FOR SELECT
  TO authenticated
  USING (public.is_approved_member());

DROP POLICY IF EXISTS calendar_outbox_write ON public.calendar_outbox;
CREATE POLICY calendar_outbox_write
  ON public.calendar_outbox
  FOR ALL
  TO authenticated
  USING (
    public.is_advisor_or_external_staff()
    OR public.can_manage_admin_tasks()
  )
  WITH CHECK (
    public.is_advisor_or_external_staff()
    OR public.can_manage_admin_tasks()
  );

-- ----------------------------------------------------------------------------
-- 3. 既存の google_sync_config に安全な初期設定を補完
-- ----------------------------------------------------------------------------
UPDATE public.app_meta
SET value = COALESCE(value, '{}'::jsonb) || jsonb_build_object(
      'ignorePastEvents', COALESCE((value ->> 'ignorePastEvents')::boolean, true),
      'autoCreateChoirEvents', COALESCE((value ->> 'autoCreateChoirEvents')::boolean, false),
      'allowClassroomCalendarFallback', COALESCE((value ->> 'allowClassroomCalendarFallback')::boolean, false),
      'treatEmptyCalendarDaysAsOff', COALESCE((value ->> 'treatEmptyCalendarDaysAsOff')::boolean, true),
      'enablePushBackToCalendar', COALESCE((value ->> 'enablePushBackToCalendar')::boolean, true),
      'defaultOriginPlace', COALESCE(value ->> 'defaultOriginPlace', ''),
      'excludeKeywords', COALESCE(
        value ->> 'excludeKeywords',
        '通知,課題,提出,締切,締め切り,アンケート,申込,申し込み,集金,回収,調査票,リマインド'
      )
    ),
    updated_at = now()
WHERE key = 'google_sync_config';

-- ----------------------------------------------------------------------------
-- 4. Google連携設定の保存 RPC 更新（双方向・活動日連動・標準出発地を含む）
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_google_sync_config(p_config jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_prev jsonb;
  v_has_url boolean := false;
  v_has_tok boolean := false;
  v_has_secret boolean := false;
  v_sync_mode text := '';
  v_past integer;
  v_future integer;
  v_excl text;
  v_origin text;
  v_next jsonb;
BEGIN
  IF v_uid IS NULL OR NOT (
    public.is_active_approved_member()
    AND (public.is_advisor_or_external_staff() OR public.can_manage_admin_tasks())
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', '連携設定を保存する権限がありません');
  END IF;

  IF p_config IS NULL OR jsonb_typeof(p_config) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'error', '設定データの形式が不正です');
  END IF;

  SELECT COALESCE(value, '{}'::jsonb) INTO v_prev
  FROM public.app_meta
  WHERE key = 'google_sync_config';

  IF v_prev IS NULL OR jsonb_typeof(v_prev) <> 'object' THEN
    v_prev := '{}'::jsonb;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.app_secrets
    WHERE key = 'google_sync_bridge_url'
      AND btrim(value) <> ''
  ) INTO v_has_url;

  SELECT EXISTS (
    SELECT 1 FROM public.app_secrets
    WHERE key = 'google_sync_bridge_token'
      AND btrim(value) <> ''
  ) INTO v_has_tok;

  v_has_secret := (v_has_url OR v_has_tok);
  v_sync_mode := CASE
    WHEN v_has_url THEN 'pull'
    WHEN v_has_tok THEN 'push'
    ELSE ''
  END;

  v_past := LEAST(730, GREATEST(0, COALESCE((p_config ->> 'syncRangePastDays')::integer, (v_prev ->> 'syncRangePastDays')::integer, 90)));
  v_future := LEAST(730, GREATEST(30, COALESCE((p_config ->> 'syncRangeFutureDays')::integer, (v_prev ->> 'syncRangeFutureDays')::integer, 370)));
  v_excl := left(btrim(COALESCE(
    p_config ->> 'excludeKeywords',
    v_prev ->> 'excludeKeywords',
    '通知,課題,提出,締切,締め切り,アンケート,申込,申し込み,集金,回収,調査票,リマインド'
  )), 500);
  v_origin := left(btrim(COALESCE(
    p_config ->> 'defaultOriginPlace',
    v_prev ->> 'defaultOriginPlace',
    ''
  )), 120);

  v_next := v_prev || jsonb_build_object(
    'classroomName', btrim(COALESCE(p_config ->> 'classroomName', v_prev ->> 'classroomName', 'R.8年度 合唱部')),
    'classroomId', btrim(COALESCE(p_config ->> 'classroomId', v_prev ->> 'classroomId', '')),
    'calendarName', btrim(COALESCE(p_config ->> 'calendarName', v_prev ->> 'calendarName', 'R.8年度　合唱部 2026')),
    'calendarId', btrim(COALESCE(p_config ->> 'calendarId', v_prev ->> 'calendarId', '')),
    'autoSyncOnOpen', COALESCE((p_config ->> 'autoSyncOnOpen')::boolean, (v_prev ->> 'autoSyncOnOpen')::boolean, true),
    'ignorePastEvents', COALESCE((p_config ->> 'ignorePastEvents')::boolean, (v_prev ->> 'ignorePastEvents')::boolean, true),
    'autoCreateChoirEvents', COALESCE((p_config ->> 'autoCreateChoirEvents')::boolean, (v_prev ->> 'autoCreateChoirEvents')::boolean, false),
    'allowClassroomCalendarFallback', COALESCE((p_config ->> 'allowClassroomCalendarFallback')::boolean, (v_prev ->> 'allowClassroomCalendarFallback')::boolean, false),
    'treatEmptyCalendarDaysAsOff', COALESCE((p_config ->> 'treatEmptyCalendarDaysAsOff')::boolean, (v_prev ->> 'treatEmptyCalendarDaysAsOff')::boolean, true),
    'enablePushBackToCalendar', COALESCE((p_config ->> 'enablePushBackToCalendar')::boolean, (v_prev ->> 'enablePushBackToCalendar')::boolean, true),
    'defaultOriginPlace', v_origin,
    'excludeKeywords', v_excl,
    'syncRangePastDays', v_past,
    'syncRangeFutureDays', v_future,
    'bridgeConfigured', v_has_secret,
    'syncMode', v_sync_mode
  );

  INSERT INTO public.app_meta (key, value, updated_at)
  VALUES ('google_sync_config', v_next, now())
  ON CONFLICT (key) DO UPDATE
    SET value = EXCLUDED.value,
        updated_at = now();

  RETURN jsonb_build_object('ok', true, 'config', v_next);
END;
$function$;

REVOKE ALL ON FUNCTION public.save_google_sync_config(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_google_sync_config(jsonb) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. 本番当日スケジュール保存 RPC（事務タスクを割り当てられた現役部員も保存可能）
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_event_day_schedule(
  p_event_id text,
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
  v_ev_id text := btrim(COALESCE(p_event_id, ''));
  v_nick text := '';
  v_clean jsonb;
  v_saved record;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_approved_member() THEN
    RETURN jsonb_build_object('ok', false, 'error', '承認済みの現役メンバー・スタッフのみ保存できます');
  END IF;

  IF v_ev_id = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象の本番IDが指定されていません');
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

  UPDATE public.choir_events
  SET day_schedule = v_clean,
      updated_at = now()
  WHERE id = v_ev_id
  RETURNING id, day_schedule, updated_at INTO v_saved;

  IF v_saved.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象の本番データが見つかりません');
  END IF;

  -- 標準出発地が入力され、まだ未設定なら google_sync_config へ記憶（次回以降の入力省力化）
  IF p_default_origin IS NOT NULL AND btrim(p_default_origin) <> '' THEN
    UPDATE public.app_meta
    SET value = COALESCE(value, '{}'::jsonb) || jsonb_build_object('defaultOriginPlace', left(btrim(p_default_origin), 120)),
        updated_at = now()
    WHERE key = 'google_sync_config'
      AND btrim(COALESCE(value ->> 'defaultOriginPlace', '')) = '';
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'eventId', v_saved.id,
    'daySchedule', v_saved.day_schedule,
    'updatedAt', v_saved.updated_at
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.save_event_day_schedule(text, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_event_day_schedule(text, jsonb, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. choir_events 削除時の自動再取込ブロックトリガー（15分後復活の完全防止）
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.on_choir_event_delete_ignore_gcal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  UPDATE public.calendar_sync_items
  SET sync_state = 'ignored',
      linked_event_id = '',
      change_summary = '本番予定から削除済（自動再取込対象外）',
      updated_at = now()
  WHERE linked_event_id = OLD.id
     OR (
       (OLD.id LIKE 'ev_gcal_%' OR COALESCE(OLD.note, '') LIKE '%[Googleカレンダー連携]%')
       AND item_kind = 'event'
       AND target_date::text = left(COALESCE(OLD.date::text, ''), 10)
       AND lower(btrim(summary)) = lower(btrim(COALESCE(OLD.name, '')))
     );
  RETURN OLD;
END;
$function$;

REVOKE ALL ON FUNCTION public.on_choir_event_delete_ignore_gcal() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_choir_events_ignore_gcal_on_delete ON public.choir_events;
CREATE TRIGGER trg_choir_events_ignore_gcal_on_delete
  BEFORE DELETE ON public.choir_events
  FOR EACH ROW
  EXECUTE FUNCTION public.on_choir_event_delete_ignore_gcal();

-- ----------------------------------------------------------------------------
-- 7. 双方向同期トリガー①：承認済み練習計画（daily_plans）→ calendar_outbox
--    ※ Edge Function (service_role: auth.uid() IS NULL) からの書込では発火せずループゼロ
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.on_daily_plan_queue_gcal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_cfg jsonb;
  v_gcal_id text := '';
  v_prev_summary text := '';
  v_venue_name text := '';
  v_is_off boolean := false;
  v_title text := '';
  v_desc text := '';
  v_tt_lines text := '';
  v_start text := '';
  v_end text := '';
BEGIN
  -- Googleカレンダー取込（service_role）や未承認下書きは書き戻さない
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  IF COALESCE(NEW.status, '') <> 'approved' THEN
    RETURN NEW;
  END IF;

  -- 日誌振り返り(actual_log)やパート練(part_plans)のみの更新時はカレンダープッシュ不要
  IF TG_OP = 'UPDATE'
     AND COALESCE(OLD.status, '') = COALESCE(NEW.status, '')
     AND COALESCE(OLD.practice_start, '') = COALESCE(NEW.practice_start, '')
     AND COALESCE(OLD.practice_end, '') = COALESCE(NEW.practice_end, '')
     AND COALESCE(OLD.goal, '') = COALESCE(NEW.goal, '')
     AND COALESCE(OLD.venue_id, '') = COALESCE(NEW.venue_id, '')
     AND COALESCE(OLD.timetable, '[]'::jsonb) = COALESCE(NEW.timetable, '[]'::jsonb)
  THEN
    RETURN NEW;
  END IF;

  BEGIN
    SELECT COALESCE(value, '{}'::jsonb) INTO v_cfg
    FROM public.app_meta
    WHERE key = 'google_sync_config';

    IF NOT COALESCE((v_cfg ->> 'bridgeConfigured')::boolean, false)
       OR NOT COALESCE((v_cfg ->> 'enablePushBackToCalendar')::boolean, true)
    THEN
      RETURN NEW;
    END IF;

    SELECT COALESCE(s.gcal_event_id, ''), COALESCE(s.summary, '')
    INTO v_gcal_id, v_prev_summary
    FROM public.calendar_sync_items s
    WHERE s.linked_plan_date = NEW.date
      AND s.item_kind IN ('practice', 'off')
      AND s.sync_state NOT IN ('ignored', 'calendar_deleted')
    ORDER BY s.updated_at DESC
    LIMIT 1;

    IF NEW.venue_id IS NOT NULL AND btrim(NEW.venue_id) <> '' THEN
      SELECT COALESCE(name, '') INTO v_venue_name
      FROM public.venues
      WHERE id = NEW.venue_id;
    END IF;

    v_is_off := (
      (NEW.timetable IS NULL OR jsonb_typeof(NEW.timetable) <> 'array' OR jsonb_array_length(NEW.timetable) = 0)
      AND (
        btrim(COALESCE(NEW.goal, '')) LIKE '🌿%'
        OR btrim(COALESCE(NEW.goal, '')) ~* '(練習なし|練習休み|練習お休み|本日は休み|部活なし|部活休み|テスト休み|臨時休|\yOFF\y|オフ)'
      )
    );

    IF v_is_off THEN
      v_title := regexp_replace(btrim(COALESCE(NEW.goal, '練習休み')), '^🌿\s*', '');
      IF v_title = '' THEN v_title := '練習休み（OFF）'; END IF;
      v_desc := btrim(COALESCE(NEW.source_note, ''));
      INSERT INTO public.calendar_outbox (
        id, entity_kind, entity_id, action, target_date, title, description, location,
        is_all_day, start_time, end_time, gcal_event_id, status, error_message, updated_by, updated_at
      ) VALUES (
        'plan::' || NEW.date::text, 'plan', NEW.date::text, 'upsert', NEW.date,
        v_title, v_desc, '', true, '', '', COALESCE(v_gcal_id, ''),
        'pending', '', COALESCE(NEW.updated_by, 'ChoirLog'), now()
      )
      ON CONFLICT (id) DO UPDATE SET
        action = EXCLUDED.action,
        target_date = EXCLUDED.target_date,
        title = EXCLUDED.title,
        description = EXCLUDED.description,
        location = EXCLUDED.location,
        is_all_day = EXCLUDED.is_all_day,
        start_time = EXCLUDED.start_time,
        end_time = EXCLUDED.end_time,
        gcal_event_id = CASE WHEN EXCLUDED.gcal_event_id <> '' THEN EXCLUDED.gcal_event_id ELSE public.calendar_outbox.gcal_event_id END,
        status = 'pending',
        error_message = '',
        updated_by = EXCLUDED.updated_by,
        updated_at = now();
    ELSE
      v_start := COALESCE(NULLIF(btrim(NEW.practice_start), ''), '15:35');
      v_end := COALESCE(NULLIF(btrim(NEW.practice_end), ''), '17:00');
      IF v_prev_summary <> '' AND v_prev_summary !~* '(練習なし|練習休み|部活なし|部活休み|テスト休み|\yOFF\y|オフ)' THEN
        v_title := v_prev_summary;
      ELSE
        v_title := '部活練習';
      END IF;

      IF NEW.timetable IS NOT NULL AND jsonb_typeof(NEW.timetable) = 'array' AND jsonb_array_length(NEW.timetable) > 0 THEN
        SELECT COALESCE(string_agg(
          concat_ws(' ',
            COALESCE(NULLIF(el ->> 'time', ''), concat_ws('-', el ->> 'startTime', el ->> 'endTime')),
            COALESCE(el ->> 'title', ''),
            CASE WHEN btrim(COALESCE(el ->> 'detail', '')) <> '' THEN '（' || btrim(el ->> 'detail') || '）' ELSE NULL END
          ),
          E'\n'
        ), '')
        INTO v_tt_lines
        FROM jsonb_array_elements(NEW.timetable) AS el;
      END IF;

      v_desc := btrim(concat_ws(E'\n\n',
        CASE WHEN btrim(COALESCE(NEW.goal, '')) <> '' THEN '🎯 ゴール: ' || btrim(NEW.goal) ELSE NULL END,
        CASE WHEN v_tt_lines <> '' THEN E'⏱️ タイムテーブル:\n' || v_tt_lines ELSE NULL END
      ));

      INSERT INTO public.calendar_outbox (
        id, entity_kind, entity_id, action, target_date, title, description, location,
        is_all_day, start_time, end_time, gcal_event_id, status, error_message, updated_by, updated_at
      ) VALUES (
        'plan::' || NEW.date::text, 'plan', NEW.date::text, 'upsert', NEW.date,
        v_title, left(v_desc, 950), v_venue_name, false, v_start, v_end, COALESCE(v_gcal_id, ''),
        'pending', '', COALESCE(NEW.updated_by, 'ChoirLog'), now()
      )
      ON CONFLICT (id) DO UPDATE SET
        action = EXCLUDED.action,
        target_date = EXCLUDED.target_date,
        title = EXCLUDED.title,
        description = EXCLUDED.description,
        location = EXCLUDED.location,
        is_all_day = EXCLUDED.is_all_day,
        start_time = EXCLUDED.start_time,
        end_time = EXCLUDED.end_time,
        gcal_event_id = CASE WHEN EXCLUDED.gcal_event_id <> '' THEN EXCLUDED.gcal_event_id ELSE public.calendar_outbox.gcal_event_id END,
        status = 'pending',
        error_message = '',
        updated_by = EXCLUDED.updated_by,
        updated_at = now();
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- カレンダーキュー処理の例外で本体保存を妨げない
    NULL;
  END;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.on_daily_plan_queue_gcal() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_daily_plans_queue_gcal ON public.daily_plans;
CREATE TRIGGER trg_daily_plans_queue_gcal
  AFTER INSERT OR UPDATE ON public.daily_plans
  FOR EACH ROW
  EXECUTE FUNCTION public.on_daily_plan_queue_gcal();

-- ----------------------------------------------------------------------------
-- 8. 双方向同期トリガー②：本番予定・当日スケジュール（choir_events）→ calendar_outbox
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.on_choir_event_queue_gcal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_cfg jsonb;
  v_gcal_id text := '';
  v_ev_date date;
  v_venue_name text := '';
  v_ds jsonb;
  v_tl_lines text := '';
  v_desc text := '';
  v_gather_t text := '';
  v_dismiss_t text := '';
  v_timed boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
     AND COALESCE(OLD.name, '') = COALESCE(NEW.name, '')
     AND COALESCE(OLD.date::text, '') = COALESCE(NEW.date::text, '')
     AND COALESCE(OLD.venue, '') = COALESCE(NEW.venue, '')
     AND COALESCE(OLD.venue_id, '') = COALESCE(NEW.venue_id, '')
     AND COALESCE(OLD.note, '') = COALESCE(NEW.note, '')
     AND COALESCE(OLD.day_schedule, '{}'::jsonb) = COALESCE(NEW.day_schedule, '{}'::jsonb)
  THEN
    RETURN NEW;
  END IF;

  BEGIN
    SELECT COALESCE(value, '{}'::jsonb) INTO v_cfg
    FROM public.app_meta
    WHERE key = 'google_sync_config';

    IF NOT COALESCE((v_cfg ->> 'bridgeConfigured')::boolean, false)
       OR NOT COALESCE((v_cfg ->> 'enablePushBackToCalendar')::boolean, true)
    THEN
      RETURN NEW;
    END IF;

    v_ev_date := left(COALESCE(NEW.date::text, ''), 10)::date;

    SELECT COALESCE(s.gcal_event_id, '')
    INTO v_gcal_id
    FROM public.calendar_sync_items s
    WHERE s.linked_event_id = NEW.id
      AND s.sync_state <> 'calendar_deleted'
    ORDER BY s.updated_at DESC
    LIMIT 1;

    v_venue_name := btrim(COALESCE(NEW.venue, ''));
    IF v_venue_name = '' AND NEW.venue_id IS NOT NULL AND btrim(NEW.venue_id) <> '' THEN
      SELECT COALESCE(name, '') INTO v_venue_name
      FROM public.venues
      WHERE id = NEW.venue_id;
    END IF;

    v_ds := COALESCE(NEW.day_schedule, '{}'::jsonb);
    IF jsonb_typeof(v_ds) = 'object' AND COALESCE(v_ds ->> 'status', 'published') <> 'draft' THEN
      v_gather_t := btrim(COALESCE(v_ds ->> 'gatherTime', ''));
      v_dismiss_t := btrim(COALESCE(v_ds ->> 'dismissTime', ''));
      IF v_gather_t ~ '^\d{2}:\d{2}$' AND v_dismiss_t ~ '^\d{2}:\d{2}$' AND v_dismiss_t > v_gather_t THEN
        v_timed := true;
      END IF;

      IF jsonb_typeof(v_ds -> 'timeline') = 'array' AND jsonb_array_length(v_ds -> 'timeline') > 0 THEN
        SELECT COALESCE(string_agg(
          concat_ws(' ',
            COALESCE(el ->> 'time', ''),
            COALESCE(el ->> 'title', ''),
            CASE WHEN btrim(COALESCE(el ->> 'place', '')) <> '' THEN '@' || btrim(el ->> 'place') ELSE NULL END
          ),
          E'\n'
        ), '')
        INTO v_tl_lines
        FROM jsonb_array_elements(v_ds -> 'timeline') AS el;
      END IF;
    END IF;

    v_desc := btrim(concat_ws(E'\n\n',
      CASE
        WHEN jsonb_typeof(v_ds) = 'object' AND btrim(COALESCE(v_ds ->> 'gatherTime', '')) <> ''
        THEN concat_ws(' / ',
          '⏰ 集合 ' || btrim(v_ds ->> 'gatherTime') || CASE WHEN btrim(COALESCE(v_ds ->> 'gatherPlace', '')) <> '' THEN '（' || btrim(v_ds ->> 'gatherPlace') || '）' ELSE '' END,
          CASE WHEN btrim(COALESCE(v_ds ->> 'stageTime', '')) <> '' THEN '🎤 本番 ' || btrim(v_ds ->> 'stageTime') ELSE NULL END,
          CASE WHEN btrim(COALESCE(v_ds ->> 'dismissTime', '')) <> '' THEN '🏠 解散 ' || btrim(v_ds ->> 'dismissTime') ELSE NULL END
        )
        ELSE NULL
      END,
      CASE WHEN v_tl_lines <> '' THEN E'📋 当日スケジュール:\n' || v_tl_lines ELSE NULL END,
      CASE WHEN btrim(COALESCE(NEW.note, '')) <> '' AND btrim(NEW.note) <> '[Googleカレンダー連携]' THEN btrim(NEW.note) ELSE NULL END
    ));

    INSERT INTO public.calendar_outbox (
      id, entity_kind, entity_id, action, target_date, title, description, location,
      is_all_day, start_time, end_time, gcal_event_id, status, error_message, updated_by, updated_at
    ) VALUES (
      'event::' || NEW.id, 'event', NEW.id, 'upsert', v_ev_date,
      COALESCE(NULLIF(btrim(NEW.name), ''), '本番・行事'),
      left(v_desc, 950),
      v_venue_name,
      NOT v_timed,
      CASE WHEN v_timed THEN v_gather_t ELSE '' END,
      CASE WHEN v_timed THEN v_dismiss_t ELSE '' END,
      COALESCE(v_gcal_id, ''),
      'pending', '', 'ChoirLog', now()
    )
    ON CONFLICT (id) DO UPDATE SET
      action = EXCLUDED.action,
      target_date = EXCLUDED.target_date,
      title = EXCLUDED.title,
      description = EXCLUDED.description,
      location = EXCLUDED.location,
      is_all_day = EXCLUDED.is_all_day,
      start_time = EXCLUDED.start_time,
      end_time = EXCLUDED.end_time,
      gcal_event_id = CASE WHEN EXCLUDED.gcal_event_id <> '' THEN EXCLUDED.gcal_event_id ELSE public.calendar_outbox.gcal_event_id END,
      status = 'pending',
      error_message = '',
      updated_at = now();
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.on_choir_event_queue_gcal() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_choir_events_queue_gcal ON public.choir_events;
CREATE TRIGGER trg_choir_events_queue_gcal
  AFTER INSERT OR UPDATE ON public.choir_events
  FOR EACH ROW
  EXECUTE FUNCTION public.on_choir_event_queue_gcal();

-- ----------------------------------------------------------------------------
-- 9. カレンダー由来本番の一括削除＆再取込ブロック RPC（Googleカレンダー本体は消さない安全設計）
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
    AND (public.is_advisor_or_external_staff() OR public.can_manage_admin_tasks())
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

NOTIFY pgrst, 'reload schema';
