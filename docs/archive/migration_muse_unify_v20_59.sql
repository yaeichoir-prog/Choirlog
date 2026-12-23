-- ============================================================================
-- ChoirLog Migration v20.59: Gemini API廃止・Muse完全一本化
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-22（再実行・冪等実行可能）
--
-- 【概要】
--   1. Gemini APIキー秘匿情報（app_secrets.gemini_api_key / app_meta.gemini_ai_configured / set_gemini_api_key）の廃止・削除
--   2. muse_requests.type の CHECK 制約を拡張
--      ('classify_posts', 'update_admin_task_template', 'consolidate_tasks', 'suggest_milestones', 'analyze_competition')
--   3. 課題整理・マイルストーン提案・過年度大会分析を Muse 依頼キューへ安全に起票する RPC
--      public.enqueue_muse_task_request（PII・個人メモ・顧問専用メモ完全除外、同一対象の重複起票抑止）
--   4. Muse 分析完了時（analyze_competition）の顧問向け通知トリガー追加
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. 旧 Gemini API 設定データのクリーンアップ（冪等）
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.app_secrets') IS NOT NULL THEN
    DELETE FROM public.app_secrets WHERE key = 'gemini_api_key';
  END IF;
  IF to_regclass('public.app_meta') IS NOT NULL THEN
    DELETE FROM public.app_meta WHERE key = 'gemini_ai_configured';
  END IF;
END $$;

DROP FUNCTION IF EXISTS public.set_gemini_api_key(text);

-- ----------------------------------------------------------------------------
-- 2. muse_requests.type の CHECK 制約を拡張
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_con text;
BEGIN
  IF to_regclass('public.muse_requests') IS NOT NULL THEN
    FOR v_con IN
      SELECT c.conname
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = 'public'
        AND t.relname = 'muse_requests'
        AND c.contype = 'c'
        AND pg_get_constraintdef(c.oid) ILIKE '%classify_posts%'
    LOOP
      EXECUTE format('ALTER TABLE public.muse_requests DROP CONSTRAINT IF EXISTS %I', v_con);
    END LOOP;

    ALTER TABLE public.muse_requests
      DROP CONSTRAINT IF EXISTS muse_requests_type_check;

    ALTER TABLE public.muse_requests
      ADD CONSTRAINT muse_requests_type_check
      CHECK (type IN (
        'classify_posts',
        'update_admin_task_template',
        'consolidate_tasks',
        'suggest_milestones',
        'analyze_competition'
      ));
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 3. 課題整理・マイルストーン提案・過年度大会分析の Muse 起票 RPC
--    認可: 承認済みの現役メンバーのうち、顧問またはパート練・課題編集権限者
--    (advisor / conductor / partLeader / trainer / accompanist)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enqueue_muse_task_request(
  p_type text,
  p_song_id text DEFAULT NULL,
  p_event_ids text[] DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_type text := btrim(COALESCE(p_type, ''));
  v_song_id text := NULLIF(btrim(COALESCE(p_song_id, '')), '');
  v_can_edit boolean := false;
  v_existing_id uuid;
  v_existing_status text;
  v_post_ids text[] := ARRAY[]::text[];
  v_tasks_json jsonb := '[]'::jsonb;
  v_song_title text := '';
  v_events_json jsonb := '[]'::jsonb;
  v_payload jsonb := '{}'::jsonb;
  v_idem_key text;
  v_new_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ログインが必要です');
  END IF;

  v_can_edit := public.is_active_approved_member()
    AND (
      public.is_advisor()
      OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'trainer'::text, 'accompanist'::text])
    );

  IF NOT COALESCE(v_can_edit, false) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Museへの整理・提案依頼は顧問・幹部・指導スタッフのみ実行できます');
  END IF;

  IF to_regclass('public.muse_requests') IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Muse連携テーブルが未初期化です');
  END IF;

  IF v_type NOT IN ('consolidate_tasks', 'suggest_milestones', 'analyze_competition') THEN
    RETURN jsonb_build_object('ok', false, 'error', '未対応のMuse依頼種別です');
  END IF;

  -- A. 未整理つぶやきからの課題化・重複整理依頼
  IF v_type = 'consolidate_tasks' THEN
    SELECT r.id, r.status
    INTO v_existing_id, v_existing_status
    FROM public.muse_requests r
    WHERE r.type = 'consolidate_tasks'
      AND r.status IN ('pending', 'processing')
    ORDER BY r.created_at DESC
    LIMIT 1;

    IF v_existing_id IS NOT NULL THEN
      RETURN jsonb_build_object(
        'ok', true,
        'request_id', v_existing_id,
        'status', v_existing_status,
        'reused', true
      );
    END IF;

    SELECT COALESCE(array_agg(m.id ORDER BY m.created_at ASC), ARRAY[]::text[])
    INTO v_post_ids
    FROM (
      SELECT id, created_at
      FROM public.memos
      WHERE is_processed_to_task = false
        AND kind = 'song'
        AND COALESCE(scope, '') NOT IN ('personal', 'advisor_only')
        AND COALESCE(song_id, '') <> ''
        AND (v_song_id IS NULL OR song_id = v_song_id)
      ORDER BY created_at ASC
      LIMIT 80
    ) m;

    IF COALESCE(array_length(v_post_ids, 1), 0) = 0 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'EMPTY', 'error', '未整理の対象つぶやきはありません');
    END IF;

    v_payload := jsonb_build_object(
      'source', 'app',
      'song_id', v_song_id,
      'post_ids', to_jsonb(v_post_ids),
      'count', array_length(v_post_ids, 1)
    );
    v_idem_key := 'consolidate_tasks:' || COALESCE(v_song_id, 'all') || ':' || (extract(epoch FROM clock_timestamp()) * 1000)::bigint::text;

  -- B. 曲別マイルストーン下書き提案依頼
  ELSIF v_type = 'suggest_milestones' THEN
    IF v_song_id IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'error', '対象の曲を選択してください');
    END IF;

    SELECT COALESCE(s.title, v_song_id)
    INTO v_song_title
    FROM public.songs s
    WHERE s.id = v_song_id;

    SELECT r.id, r.status
    INTO v_existing_id, v_existing_status
    FROM public.muse_requests r
    WHERE r.type = 'suggest_milestones'
      AND r.status IN ('pending', 'processing')
      AND r.payload ->> 'song_id' = v_song_id
    ORDER BY r.created_at DESC
    LIMIT 1;

    IF v_existing_id IS NOT NULL THEN
      RETURN jsonb_build_object(
        'ok', true,
        'request_id', v_existing_id,
        'status', v_existing_status,
        'reused', true
      );
    END IF;

    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', t.id,
          'title', t.title,
          'detail', COALESCE(t.detail, ''),
          'measure', COALESCE(t.measure, ''),
          'measure_sort', COALESCE(t.measure_sort, 9999),
          'part', COALESCE(t.part, ''),
          'tags', COALESCE(to_jsonb(t.tags), '[]'::jsonb),
          'milestone_id', t.milestone_id
        )
        ORDER BY COALESCE(t.measure_sort, 9999) ASC, t.created_at ASC
      ),
      '[]'::jsonb
    )
    INTO v_tasks_json
    FROM public.tasks t
    WHERE t.song_id = v_song_id
      AND t.status = 'open'
      AND COALESCE(t.review_status, 'approved') = 'approved';

    IF jsonb_array_length(v_tasks_json) = 0 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'EMPTY', 'error', 'この曲には未完了の承認済み課題がありません');
    END IF;

    v_payload := jsonb_build_object(
      'source', 'app',
      'song_id', v_song_id,
      'song_title', v_song_title,
      'tasks', v_tasks_json,
      'task_count', jsonb_array_length(v_tasks_json)
    );
    v_idem_key := 'suggest_milestones:' || v_song_id || ':' || (extract(epoch FROM clock_timestamp()) * 1000)::bigint::text;

  -- C. 大会・本番シリーズの過年度傾向分析依頼（PII・顧問のみ非公開講評は権限に応じて保護）
  ELSIF v_type = 'analyze_competition' THEN
    IF p_event_ids IS NULL OR COALESCE(array_length(p_event_ids, 1), 0) = 0 THEN
      RETURN jsonb_build_object('ok', false, 'error', '比較対象の本番が指定されていません');
    END IF;

    SELECT r.id, r.status
    INTO v_existing_id, v_existing_status
    FROM public.muse_requests r
    WHERE r.type = 'analyze_competition'
      AND r.status IN ('pending', 'processing')
      AND r.payload -> 'event_ids' = to_jsonb(p_event_ids)
    ORDER BY r.created_at DESC
    LIMIT 1;

    IF v_existing_id IS NOT NULL THEN
      RETURN jsonb_build_object(
        'ok', true,
        'request_id', v_existing_id,
        'status', v_existing_status,
        'reused', true
      );
    END IF;

    IF to_regclass('public.choir_events') IS NOT NULL THEN
      SELECT COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'id', e.id,
            'name', e.name,
            'date', e.date,
            'venue', COALESCE(e.venue, ''),
            'award', COALESCE(cr.award, ''),
            'rank_num', cr.rank_num,
            'total_points', cr.total_points,
            'next_stage_result', COALESCE(cr.next_stage_result, '')
          )
          ORDER BY e.date ASC
        ),
        '[]'::jsonb
      )
      INTO v_events_json
      FROM public.choir_events e
      LEFT JOIN public.competition_records cr
        ON cr.event_id = e.id
       AND (cr.visibility = 'all' OR public.is_advisor())
      WHERE e.id = ANY(p_event_ids);
    END IF;

    v_payload := jsonb_build_object(
      'source', 'app',
      'event_ids', to_jsonb(p_event_ids),
      'events', v_events_json
    );
    v_idem_key := 'analyze_competition:' || array_to_string(p_event_ids, ',') || ':' || (extract(epoch FROM clock_timestamp()) * 1000)::bigint::text;
  END IF;

  INSERT INTO public.muse_requests (
    type,
    status,
    payload,
    requested_by,
    idempotency_key
  )
  VALUES (
    v_type,
    'pending',
    v_payload,
    v_uid,
    v_idem_key
  )
  RETURNING id INTO v_new_id;

  RETURN jsonb_build_object(
    'ok', true,
    'request_id', v_new_id,
    'status', 'pending',
    'reused', false
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.enqueue_muse_task_request(text, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enqueue_muse_task_request(text, text, text[]) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. Muse 大会分析リクエスト完了時の顧問通知トリガー拡張
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_on_muse_template_request_done()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_task_title text;
BEGIN
  IF NEW.status <> 'done' OR (TG_OP = 'UPDATE' AND OLD.status = 'done') THEN
    RETURN NEW;
  END IF;
  IF NEW.result IS NULL THEN
    RETURN NEW;
  END IF;

  BEGIN
    IF NEW.type = 'update_admin_task_template' THEN
      v_task_title := COALESCE(NULLIF(btrim(NEW.payload #>> '{task,title}'), ''), '事務タスク');
      PERFORM public.emit_activity_notification(
        'advisor',
        NULL,
        '🤖 Museテンプレ更新案が届きました',
        '「' || left(v_task_title, 40) || '」の実績をもとにテンプレート更新案が作成されました',
        'muse',
        'review',
        NEW.id::text
      );
    ELSIF NEW.type = 'analyze_competition' THEN
      PERFORM public.emit_activity_notification(
        'advisor',
        NULL,
        '🤖 Muse大会傾向分析が完了しました',
        'Muse連携画面の「依頼」タブまたは大会過年度比較から結果を確認できます',
        'muse',
        'requests',
        NEW.id::text
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_on_muse_template_request_done() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
