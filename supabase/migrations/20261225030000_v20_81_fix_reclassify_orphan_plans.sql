-- ============================================================================
-- ChoirLog v20.81:
--   reclassify_promo_calendar_items() の CTE 同一スナップショット不具合修正
--   ＆ 既に partial/project/other 化済みの日に残存した未編集 GCal 自動生成 daily_plans の整理
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 備考: 再実行安全（CREATE OR REPLACE / DO ブロック）。最小権限（REVOKE PUBLIC/anon）。
-- ============================================================================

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

  -- Step 1: 宣伝・挟み込み等の誤練習判定を partial へ更新（後続 DELETE から新状態が見えるよう文を分離）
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
    );
  GET DIAGNOSTICS v_reclassified = ROW_COUNT;

  -- Step 2: 同日に有効な practice/off カレンダー予定が1件もない未編集 GCal 自動生成 daily_plans を整理
  -- （既に partial/project/other/calendar_deleted 等へ変更済だった日の孤児レコードも一括解消）
  DELETE FROM public.daily_plans dp
  WHERE COALESCE(dp.updated_by, '') = 'Googleカレンダー連携'
    AND COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(dp.timetable) = 'array' THEN dp.timetable ELSE '[]'::jsonb END), 0) = 0
    AND btrim(COALESCE(dp.actual_log, '')) = ''
    AND (dp.day_schedule IS NULL OR dp.day_schedule = '{}'::jsonb)
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_each_text(CASE WHEN jsonb_typeof(dp.part_plans) = 'object' THEN dp.part_plans ELSE '{}'::jsonb END) kv
      WHERE btrim(COALESCE(kv.value, '')) <> ''
    )
    AND (
      EXISTS (
        SELECT 1
        FROM public.calendar_sync_items c_any
        WHERE c_any.target_date = dp.date
      )
      OR COALESCE(dp.source_note, '') ~* '(挟み込み|はさみ込み|挟みこみ|はさみこみ|折込|折り込み|折りこみ|宣伝|チラシ|ビラ配り|ビラ撒き|フライヤー|ポスター掲示|ポスティング|広報活動|パンフ折|やえいずむ)'
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.calendar_sync_items c2
      WHERE c2.target_date = dp.date
        AND c2.sync_state NOT IN ('ignored', 'calendar_deleted')
        AND c2.item_kind IN ('practice', 'off')
    );
  GET DIAGNOSTICS v_cleaned_plans = ROW_COUNT;

  RETURN jsonb_build_object(
    'ok', true,
    'reclassifiedCount', v_reclassified,
    'cleanedPlanCount', v_cleaned_plans
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.reclassify_promo_calendar_items() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reclassify_promo_calendar_items() TO authenticated;

-- マイグレーション適用時に既存の孤児自動練習枠（12/27 等）を即時クリーンアップ
DO $$
BEGIN
  PERFORM public.reclassify_promo_calendar_items();
END $$;
