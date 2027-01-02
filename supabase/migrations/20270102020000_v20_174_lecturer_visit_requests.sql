-- ============================================================================
-- ChoirLog v20.174: 特別講師の来校申請フロー
--   1. public.lecturer_visit_requests テーブル新設＋インデックス＋Realtime＋厳格RLS
--      （承認前は生徒に一切見せず、カレンダー・予定・会計・タスクにも反映しない）
--   2. public.save_my_lecturer_calendar_mark(text)
--      （外部講師のカレンダー記号必須設定＋advisor_office_settings.lecturer_profiles 同期）
--   3. public.submit_lecturer_visit_request(...)
--      （記号未設定ガード・重複防止・承認前4箇所非干渉・顧問通知）
--   4. public.cancel_my_lecturer_visit_request(uuid)
--      （申請中の自己取消）
--   5. public.review_lecturer_visit_request_atomic(...)
--      （顧問の承認/却下。承認時に ①カレンダー ②予定 ③会計(選択財布) ④事務タスク を原子的反映）
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2027-01-02（冪等・再実行可能・非破壊）
-- ============================================================================

-- ============================================================================
-- 1. public.lecturer_visit_requests テーブル & RLS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.lecturer_visit_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lecturer_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  lecturer_name text NOT NULL,
  calendar_mark text NOT NULL DEFAULT ''::text,
  target_date date NOT NULL,
  start_time text NOT NULL DEFAULT ''::text,
  end_time text NOT NULL DEFAULT ''::text,
  visit_kind text NOT NULL DEFAULT 'normal'::text
    CONSTRAINT lecturer_visit_requests_kind_check CHECK (visit_kind IN ('normal', 'concert', 'custom')),
  request_note text NOT NULL DEFAULT ''::text,
  status text NOT NULL DEFAULT 'pending'::text
    CONSTRAINT lecturer_visit_requests_status_check CHECK (status IN ('pending', 'approved', 'rejected')),
  advisor_comment text NOT NULL DEFAULT ''::text,
  approved_book_id uuid REFERENCES public.accounting_books(id) ON DELETE SET NULL,
  approved_tx_id uuid REFERENCES public.accounting_transactions(id) ON DELETE SET NULL,
  approved_amount integer,
  linked_task_id text,
  calendar_outbox_id text,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_lecturer_visit_requests_status_date
  ON public.lecturer_visit_requests (status, target_date ASC);

CREATE INDEX IF NOT EXISTS idx_lecturer_visit_requests_user_date
  ON public.lecturer_visit_requests (lecturer_user_id, target_date DESC);

CREATE OR REPLACE FUNCTION public.touch_lecturer_visit_requests_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $function$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.touch_lecturer_visit_requests_updated_at() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_lecturer_visit_requests_updated_at ON public.lecturer_visit_requests;
CREATE TRIGGER trg_lecturer_visit_requests_updated_at
  BEFORE UPDATE ON public.lecturer_visit_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_lecturer_visit_requests_updated_at();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'lecturer_visit_requests'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.lecturer_visit_requests;
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING '[v20_174] realtime publication skipped: %', SQLERRM;
END $$;

ALTER TABLE public.lecturer_visit_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.lecturer_visit_requests FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.lecturer_visit_requests TO authenticated;

DROP POLICY IF EXISTS lecturer_visit_requests_select ON public.lecturer_visit_requests;
CREATE POLICY lecturer_visit_requests_select ON public.lecturer_visit_requests
  FOR SELECT TO authenticated
  USING (
    public.is_advisor()
    OR (
      public.is_advisor_or_external_staff()
      AND lecturer_user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS lecturer_visit_requests_insert ON public.lecturer_visit_requests;
CREATE POLICY lecturer_visit_requests_insert ON public.lecturer_visit_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_advisor()
    OR (
      public.is_advisor_or_external_staff()
      AND lecturer_user_id = (SELECT auth.uid())
      AND status = 'pending'::text
    )
  );

DROP POLICY IF EXISTS lecturer_visit_requests_update ON public.lecturer_visit_requests;
CREATE POLICY lecturer_visit_requests_update ON public.lecturer_visit_requests
  FOR UPDATE TO authenticated
  USING (public.is_advisor())
  WITH CHECK (public.is_advisor());

DROP POLICY IF EXISTS lecturer_visit_requests_delete ON public.lecturer_visit_requests;
CREATE POLICY lecturer_visit_requests_delete ON public.lecturer_visit_requests
  FOR DELETE TO authenticated
  USING (
    public.is_advisor()
    OR (
      public.is_advisor_or_external_staff()
      AND lecturer_user_id = (SELECT auth.uid())
      AND status = 'pending'::text
    )
  );

-- ============================================================================
-- 2. RPC: 外部講師のカレンダー記号保存 & lecturer_profiles 同期
-- ============================================================================
CREATE OR REPLACE FUNCTION public.save_my_lecturer_calendar_mark(
  p_calendar_mark text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_prof public.profiles%ROWTYPE;
  v_mark text := btrim(COALESCE(p_calendar_mark, ''));
  v_norm_name text;
  v_cur_fy integer;
  v_set public.advisor_office_settings%ROWTYPE;
  v_lp_arr jsonb;
  v_next_arr jsonb;
  v_matched boolean;
  v_elem jsonb;
  v_elem_pid text;
  v_elem_name text;
  v_names_arr jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ログイン状態を確認できません');
  END IF;

  SELECT * INTO v_prof
  FROM public.profiles
  WHERE id = v_uid
    AND is_approved = true
    AND COALESCE(member_status, 'active'::text) <> 'retired'::text;

  IF v_prof.id IS NULL OR NOT (
    v_prof.role = 'trainer'::text
    OR (v_prof.role = 'accompanist'::text AND v_prof.cohort IS NULL)
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'この操作は外部講師（ボイストレーナー・外部伴奏者）のみ利用できます');
  END IF;

  IF v_mark = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'カレンダー表示記号を入力してください');
  END IF;

  IF char_length(v_mark) > 16 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'カレンダー表示記号は16文字以内で入力してください');
  END IF;

  UPDATE public.profiles
  SET calendar_mark = v_mark,
      updated_at = now()
  WHERE id = v_uid;

  UPDATE public.lecturer_visit_requests
  SET calendar_mark = v_mark,
      updated_at = now()
  WHERE lecturer_user_id = v_uid
    AND status = 'pending'::text;

  IF to_regclass('public.advisor_office_settings') IS NOT NULL THEN
    v_norm_name := regexp_replace(lower(COALESCE(v_prof.nickname, '')), '[\s　]+', '', 'g');
    v_cur_fy := CASE
      WHEN EXTRACT(MONTH FROM timezone('Asia/Tokyo', now()))::integer >= 4
        THEN EXTRACT(YEAR FROM timezone('Asia/Tokyo', now()))::integer
      ELSE EXTRACT(YEAR FROM timezone('Asia/Tokyo', now()))::integer - 1
    END;

    FOR v_set IN
      SELECT * FROM public.advisor_office_settings FOR UPDATE
    LOOP
      v_lp_arr := CASE WHEN jsonb_typeof(v_set.lecturer_profiles) = 'array' THEN v_set.lecturer_profiles ELSE '[]'::jsonb END;
      v_next_arr := '[]'::jsonb;
      v_matched := false;

      FOR v_elem IN SELECT e FROM jsonb_array_elements(v_lp_arr) AS e LOOP
        IF jsonb_typeof(v_elem) = 'object' THEN
          v_elem_pid := btrim(COALESCE(v_elem ->> 'profileId', ''));
          v_elem_name := regexp_replace(lower(COALESCE(v_elem ->> 'name', '')), '[\s　]+', '', 'g');
          IF v_elem_pid = v_uid::text OR (v_norm_name <> '' AND v_elem_name = v_norm_name) THEN
            v_matched := true;
            v_elem := v_elem || jsonb_build_object(
              'profileId', v_uid::text,
              'calendarMark', v_mark
            );
          END IF;
        END IF;
        v_next_arr := v_next_arr || jsonb_build_array(v_elem);
      END LOOP;

      IF NOT v_matched AND v_set.fiscal_year = v_cur_fy THEN
        v_next_arr := v_next_arr || jsonb_build_array(
          jsonb_build_object(
            'name', COALESCE(NULLIF(btrim(v_prof.nickname), ''), '外部講師'),
            'calendarMark', v_mark,
            'profileId', v_uid::text,
            'normalRate', COALESCE(v_set.default_lecturer_rate, 4500),
            'concertRate', COALESCE(v_set.default_concert_rate, 10000)
          )
        );
        v_matched := true;
      END IF;

      IF v_matched THEN
        v_names_arr := CASE WHEN jsonb_typeof(v_set.lecturer_names) = 'array' THEN v_set.lecturer_names ELSE '[]'::jsonb END;
        IF COALESCE(NULLIF(btrim(v_prof.nickname), ''), '') <> ''
           AND NOT (v_names_arr ? btrim(v_prof.nickname)) THEN
          v_names_arr := v_names_arr || jsonb_build_array(btrim(v_prof.nickname));
        END IF;
        UPDATE public.advisor_office_settings
        SET lecturer_profiles = v_next_arr,
            lecturer_names = v_names_arr,
            updated_at = now()
        WHERE id = v_set.id;
      END IF;
    END LOOP;
  END IF;

  RETURN jsonb_build_object('ok', true, 'calendar_mark', v_mark);
END;
$function$;

REVOKE ALL ON FUNCTION public.save_my_lecturer_calendar_mark(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_my_lecturer_calendar_mark(text) TO authenticated;

-- ============================================================================
-- 3. RPC: 特別講師による来校日申請（承認前は他テーブルに一切反映しない）
-- ============================================================================
CREATE OR REPLACE FUNCTION public.submit_lecturer_visit_request(
  p_target_date date,
  p_start_time text DEFAULT ''::text,
  p_end_time text DEFAULT ''::text,
  p_visit_kind text DEFAULT 'normal'::text,
  p_request_note text DEFAULT ''::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_prof public.profiles%ROWTYPE;
  v_mark text;
  v_name text;
  v_start text := btrim(COALESCE(p_start_time, ''));
  v_end text := btrim(COALESCE(p_end_time, ''));
  v_kind text := CASE WHEN COALESCE(p_visit_kind, 'normal') = 'concert' THEN 'concert' ELSE 'normal' END;
  v_note text := left(btrim(COALESCE(p_request_note, '')), 300);
  v_created public.lecturer_visit_requests%ROWTYPE;
  v_time_lbl text;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ログイン状態を確認できません');
  END IF;

  SELECT * INTO v_prof
  FROM public.profiles
  WHERE id = v_uid
    AND is_approved = true
    AND COALESCE(member_status, 'active'::text) <> 'retired'::text;

  IF v_prof.id IS NULL OR NOT (
    v_prof.role = 'trainer'::text
    OR (v_prof.role = 'accompanist'::text AND v_prof.cohort IS NULL)
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', '来校申請は外部講師アカウントのみ利用できます');
  END IF;

  v_mark := btrim(COALESCE(v_prof.calendar_mark, ''));
  IF v_mark = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', '先にカレンダー記号を設定してください');
  END IF;

  IF p_target_date IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', '来校希望日を選択してください');
  END IF;

  IF (v_start <> '' AND v_end = '') OR (v_start = '' AND v_end <> '') THEN
    RETURN jsonb_build_object('ok', false, 'error', '開始時刻と終了時刻は両方入力してください（終日の場合は両方空欄）');
  END IF;

  IF v_start <> '' AND (v_start !~ '^\d{2}:\d{2}$' OR v_end !~ '^\d{2}:\d{2}$') THEN
    RETURN jsonb_build_object('ok', false, 'error', '時刻は HH:MM 形式で入力してください');
  END IF;

  IF v_start <> '' AND v_end <= v_start THEN
    RETURN jsonb_build_object('ok', false, 'error', '終了時刻は開始時刻より後の時刻を入力してください');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.lecturer_visit_requests r
    WHERE r.lecturer_user_id = v_uid
      AND r.target_date = p_target_date
      AND r.status IN ('pending', 'approved')
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'この日付は既に申請中または承認済みです');
  END IF;

  v_name := COALESCE(NULLIF(btrim(v_prof.nickname), ''), '外部講師');

  INSERT INTO public.lecturer_visit_requests (
    lecturer_user_id, lecturer_name, calendar_mark, target_date,
    start_time, end_time, visit_kind, request_note, status
  )
  VALUES (
    v_uid, v_name, v_mark, p_target_date,
    v_start, v_end, v_kind, v_note, 'pending'
  )
  RETURNING * INTO v_created;

  v_time_lbl := CASE WHEN v_start <> '' AND v_end <> '' THEN v_start || '〜' || v_end ELSE '終日・時間未定' END;

  BEGIN
    PERFORM public.emit_activity_notification(
      'advisor',
      NULL,
      '🎓 来校申請：' || v_mark || ' ' || v_name || '（' || to_char(p_target_date, 'FMMM/FMDD') || '）',
      v_time_lbl || CASE WHEN v_kind = 'concert' THEN ' / 本番' ELSE '' END || CASE WHEN v_note <> '' THEN '・' || left(v_note, 40) ELSE '' END,
      'advisorDocs',
      'lecturer',
      v_created.id::text
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING '[v20_174] submit notification skipped: %', SQLERRM;
  END;

  RETURN jsonb_build_object('ok', true, 'request', to_jsonb(v_created));
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_lecturer_visit_request(date, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_lecturer_visit_request(date, text, text, text, text) TO authenticated;

-- ============================================================================
-- 4. RPC: 申請中の来校申請を取り消す
-- ============================================================================
CREATE OR REPLACE FUNCTION public.cancel_my_lecturer_visit_request(
  p_request_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_req public.lecturer_visit_requests%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ログイン状態を確認できません');
  END IF;

  SELECT * INTO v_req
  FROM public.lecturer_visit_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF v_req.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象の申請が見つかりません');
  END IF;

  IF NOT (public.is_advisor() OR v_req.lecturer_user_id = v_uid) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'この申請を取り消す権限がありません');
  END IF;

  IF v_req.status <> 'pending'::text THEN
    RETURN jsonb_build_object('ok', false, 'error', '処理済みの申請は取り消せません');
  END IF;

  DELETE FROM public.lecturer_visit_requests WHERE id = p_request_id;
  RETURN jsonb_build_object('ok', true, 'deleted_id', p_request_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.cancel_my_lecturer_visit_request(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_my_lecturer_visit_request(uuid) TO authenticated;

-- ============================================================================
-- 5. RPC: 顧問の承認 / 却下（承認時は ①カレンダー ②予定 ③会計 ④タスク を一括反映）
-- ============================================================================
CREATE OR REPLACE FUNCTION public.review_lecturer_visit_request_atomic(
  p_request_id uuid,
  p_decision text,
  p_book_id uuid DEFAULT NULL::uuid,
  p_amount integer DEFAULT NULL::integer,
  p_visit_kind text DEFAULT NULL::text,
  p_start_time text DEFAULT NULL::text,
  p_end_time text DEFAULT NULL::text,
  p_advisor_comment text DEFAULT ''::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_decision text := btrim(COALESCE(p_decision, ''));
  v_comment text := left(btrim(COALESCE(p_advisor_comment, '')), 300);
  v_req public.lecturer_visit_requests%ROWTYPE;
  v_prof public.profiles%ROWTYPE;
  v_book public.accounting_books%ROWTYPE;
  v_cat_id uuid;
  v_lec_name text;
  v_mark text;
  v_kind text;
  v_start text;
  v_end text;
  v_amt integer;
  v_advisor_name text;
  v_cal_title text;
  v_cal_desc text;
  v_outbox_id text;
  v_plan_tag text;
  v_def_start text;
  v_def_end text;
  v_plan_row public.daily_plans%ROWTYPE;
  v_md text;
  v_tx_summary text;
  v_tx_row public.accounting_transactions%ROWTYPE;
  v_unpaid_cnt integer := 0;
  v_unpaid_sum integer := 0;
  v_next_due date;
  v_task_row public.admin_tasks%ROWTYPE;
  v_item_key text;
  v_sub_title text;
  v_sub_desc text;
  v_new_sub jsonb;
  v_subs jsonb;
  v_next_subs jsonb := '[]'::jsonb;
  v_sub_found boolean := false;
  v_elem jsonb;
  v_min_due date;
BEGIN
  IF v_uid IS NULL OR NOT public.is_advisor() THEN
    RETURN jsonb_build_object('ok', false, 'error', '来校申請の承認・却下は顧問のみ実行できます');
  END IF;

  IF v_decision NOT IN ('approved', 'rejected') THEN
    RETURN jsonb_build_object('ok', false, 'error', '処理区分（approved / rejected）が不正です');
  END IF;

  SELECT * INTO v_req
  FROM public.lecturer_visit_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF v_req.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象の来校申請が見つかりません');
  END IF;

  IF v_req.status <> 'pending'::text THEN
    RETURN jsonb_build_object('ok', false, 'error', 'この申請は既に処理済みです');
  END IF;

  IF v_decision = 'rejected' THEN
    UPDATE public.lecturer_visit_requests
    SET status = 'rejected',
        advisor_comment = v_comment,
        reviewed_by = v_uid,
        reviewed_at = now(),
        updated_at = now()
    WHERE id = v_req.id
    RETURNING * INTO v_req;

    BEGIN
      PERFORM public.emit_activity_notification(
        'user',
        v_req.lecturer_user_id,
        '↩️ 来校申請の日程確認（' || to_char(v_req.target_date, 'FMMM/FMDD') || '）',
        CASE WHEN v_comment <> '' THEN v_comment ELSE '顧問からのコメントを確認してください' END,
        'lecturerRequests',
        '',
        v_req.id::text
      );
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING '[v20_174] reject notification skipped: %', SQLERRM;
    END;

    RETURN jsonb_build_object('ok', true, 'status', 'rejected', 'request', to_jsonb(v_req));
  END IF;

  -- === 承認処理 ===
  v_kind := CASE
    WHEN COALESCE(p_visit_kind, v_req.visit_kind) IN ('normal', 'concert', 'custom')
      THEN COALESCE(p_visit_kind, v_req.visit_kind)
    ELSE 'normal'
  END;
  v_start := btrim(COALESCE(p_start_time, v_req.start_time, ''));
  v_end := btrim(COALESCE(p_end_time, v_req.end_time, ''));
  IF (v_start <> '' AND v_end = '') OR (v_start = '' AND v_end <> '') THEN
    RETURN jsonb_build_object('ok', false, 'error', '開始時刻と終了時刻は両方入力してください（終日の場合は両方空欄）');
  END IF;
  IF v_start <> '' AND (v_start !~ '^\d{2}:\d{2}$' OR v_end !~ '^\d{2}:\d{2}$' OR v_end <= v_start) THEN
    RETURN jsonb_build_object('ok', false, 'error', '開始・終了時刻を正しく入力してください');
  END IF;

  v_amt := GREATEST(0, COALESCE(p_amount, 0));

  IF p_book_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', '支払元の会計ブック（財布）を選択してください');
  END IF;

  SELECT * INTO v_book
  FROM public.accounting_books
  WHERE id = p_book_id;

  IF v_book.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', '選択した会計ブックが見つかりません');
  END IF;

  IF COALESCE(v_book.is_closed, false) THEN
    RETURN jsonb_build_object('ok', false, 'error', '年度締めロック中の会計ブックには計上できません');
  END IF;

  SELECT c.id INTO v_cat_id
  FROM public.accounting_categories c
  WHERE c.book_id = v_book.id
    AND c.type = 'expense'
    AND NOT COALESCE(c.is_archived, false)
  ORDER BY (CASE WHEN c.name ~ '謝礼' THEN 0 ELSE 1 END), c.sort_order ASC, c.created_at ASC
  LIMIT 1;

  IF v_cat_id IS NULL THEN
    INSERT INTO public.accounting_categories (book_id, type, name, sort_order)
    VALUES (v_book.id, 'expense', '講師謝礼', 990)
    RETURNING id INTO v_cat_id;
  END IF;

  SELECT * INTO v_prof FROM public.profiles WHERE id = v_req.lecturer_user_id;
  v_lec_name := COALESCE(NULLIF(btrim(v_prof.nickname), ''), NULLIF(btrim(v_req.lecturer_name), ''), '外部講師');
  v_mark := COALESCE(NULLIF(btrim(v_prof.calendar_mark), ''), NULLIF(btrim(v_req.calendar_mark), ''), '');
  v_advisor_name := COALESCE(public.actor_display_name(), '顧問');

  -- ① カレンダー（calendar_outbox）
  v_cal_title := btrim(
    (CASE WHEN v_mark <> '' THEN v_mark || ' ' ELSE '' END)
    || v_lec_name
    || (CASE WHEN v_kind = 'concert' THEN '（本番）' ELSE '' END)
  );
  v_cal_desc := CASE
    WHEN btrim(COALESCE(v_req.request_note, '')) <> '' THEN '[ChoirLog 講師来校] ' || btrim(v_req.request_note)
    ELSE '[ChoirLog 講師来校] 講師来校申請の顧問承認により登録'
  END;
  v_outbox_id := 'lecturer::req_' || v_req.id::text;

  IF to_regclass('public.calendar_outbox') IS NOT NULL THEN
    INSERT INTO public.calendar_outbox (
      id, entity_kind, entity_id, action, target_date, title, description,
      location, is_all_day, start_time, end_time, gcal_event_id,
      status, error_message, updated_by, updated_at
    )
    VALUES (
      v_outbox_id, 'lecturer', 'req_' || v_req.id::text, 'upsert', v_req.target_date,
      v_cal_title, v_cal_desc, '',
      (v_start = '' OR v_end = ''),
      CASE WHEN v_start <> '' AND v_end <> '' THEN v_start ELSE '' END,
      CASE WHEN v_start <> '' AND v_end <> '' THEN v_end ELSE '' END,
      '', 'pending', '', v_advisor_name, now()
    )
    ON CONFLICT (id) DO UPDATE SET
      target_date = EXCLUDED.target_date,
      title = EXCLUDED.title,
      description = EXCLUDED.description,
      is_all_day = EXCLUDED.is_all_day,
      start_time = EXCLUDED.start_time,
      end_time = EXCLUDED.end_time,
      status = 'pending',
      error_message = '',
      updated_by = EXCLUDED.updated_by,
      updated_at = now();
  END IF;

  -- ② 予定（daily_plans）
  v_plan_tag := '🎓 講師来校：' || v_cal_title
    || (CASE WHEN v_start <> '' AND v_end <> '' THEN '（' || v_start || '〜' || v_end || '）' ELSE '' END)
    || (CASE WHEN btrim(COALESCE(v_req.request_note, '')) <> '' THEN ' ' || btrim(v_req.request_note) ELSE '' END);
  v_def_start := CASE
    WHEN v_start <> '' THEN v_start
    WHEN EXTRACT(DOW FROM v_req.target_date) IN (0, 6) THEN '09:30'
    ELSE '15:35'
  END;
  v_def_end := CASE
    WHEN v_end <> '' THEN v_end
    WHEN EXTRACT(DOW FROM v_req.target_date) IN (0, 6) THEN '12:30'
    ELSE '17:00'
  END;

  SELECT * INTO v_plan_row FROM public.daily_plans WHERE date = v_req.target_date FOR UPDATE;
  IF FOUND THEN
    UPDATE public.daily_plans
    SET source_note = CASE
          WHEN COALESCE(source_note, '') LIKE '%' || v_cal_title || '%' THEN source_note
          WHEN btrim(COALESCE(source_note, '')) = '' THEN v_plan_tag
          ELSE source_note || ' ／ ' || v_plan_tag
        END,
        goal = CASE
          WHEN btrim(COALESCE(goal, '')) = '' THEN '🎓 ' || v_cal_title || ' 来校指導'
          ELSE goal
        END,
        updated_at = now()
    WHERE date = v_req.target_date
    RETURNING * INTO v_plan_row;
  ELSE
    INSERT INTO public.daily_plans (
      date, status, updated_by, practice_start, practice_end, goal, source_note, updated_at
    )
    VALUES (
      v_req.target_date, 'approved', v_advisor_name, v_def_start, v_def_end,
      '🎓 ' || v_cal_title || ' 来校指導', v_plan_tag, now()
    )
    RETURNING * INTO v_plan_row;
  END IF;

  -- ③ 会計（選択された財布に planned 支払予定として計上）
  v_md := EXTRACT(MONTH FROM v_req.target_date)::integer::text || '/' || EXTRACT(DAY FROM v_req.target_date)::integer::text;
  v_tx_summary := btrim(
    '特別講師 謝礼 ' || v_lec_name || ' ' || v_md
    || CASE WHEN v_kind = 'concert' THEN '（本番）' WHEN v_kind = 'custom' THEN '（特別金額）' ELSE '' END
  );

  INSERT INTO public.accounting_transactions (
    book_id, category_id, transaction_date, voucher_no, type, status, entry_kind,
    amount, summary, counterparty, payment_method, reimbursement_status, memo
  )
  VALUES (
    v_book.id, v_cat_id, v_req.target_date, NULL, 'expense', 'planned', 'normal',
    v_amt, v_tx_summary, v_lec_name, 'cash', 'none',
    COALESCE(NULLIF(btrim(v_req.request_note), ''), '講師来校申請承認: ' || v_req.target_date::text)
  )
  RETURNING * INTO v_tx_row;

  -- ④ 事務タスク（advisor_auto_docs_ops に講師×財布の未払謝礼タスクを反映）
  SELECT
    count(*)::integer,
    COALESCE(sum(t.amount), 0)::integer,
    COALESCE(
      min(CASE WHEN t.transaction_date >= (timezone('Asia/Tokyo', now()))::date THEN t.transaction_date END),
      min(t.transaction_date)
    )
  INTO v_unpaid_cnt, v_unpaid_sum, v_next_due
  FROM public.accounting_transactions t
  WHERE t.book_id = v_book.id
    AND t.type = 'expense'
    AND t.entry_kind = 'normal'
    AND t.status = 'planned'
    AND COALESCE(btrim(t.counterparty), '') = v_lec_name;

  v_item_key := 'adv_lec_unpaid:' || v_book.id::text || ':' || v_lec_name;
  v_sub_title := '[講師謝礼精算] ' || v_lec_name || '（' || v_book.name || '・未払' || v_unpaid_cnt::text || '件 / 計' || trim(to_char(v_unpaid_sum, '999,999,999')) || '円）';
  v_sub_desc := '会計ブック：' || v_book.name || E'\n未払い：' || v_unpaid_cnt::text || '件 / 計' || trim(to_char(v_unpaid_sum, '999,999,999')) || E'円\n対象日：' || v_req.target_date::text;

  SELECT * INTO v_task_row
  FROM public.admin_tasks
  WHERE template_key = 'advisor_auto_docs_ops'
    AND fiscal_year = v_book.fiscal_year
    AND advisor_only = true
  ORDER BY updated_at DESC
  LIMIT 1
  FOR UPDATE;

  IF v_task_row.id IS NULL THEN
    v_new_sub := jsonb_build_object(
      'id', 'sub_auto_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8),
      'item_key', v_item_key,
      'title', v_sub_title,
      'description', v_sub_desc,
      'due_date', CASE WHEN v_next_due IS NOT NULL THEN v_next_due::text ELSE NULL END,
      'phase', 'lecturer',
      'phase_label', '🎓 講師謝礼・領収書',
      'done', false,
      'assignee_ids', jsonb_build_array(v_uid::text),
      'assignee_id', v_uid::text,
      'done_by', '',
      'done_at', NULL,
      'require_submission', false,
      'submission_prompt', '',
      'submission_note', '',
      'submission_url', '',
      'verified_by', '',
      'verified_at', NULL,
      'advisor_comment', '',
      'advisor_only', true
    );
    INSERT INTO public.admin_tasks (
      id, title, description, category, event_id, event_ids, template_key,
      fiscal_year, due_date, priority, assignee_ids, subtasks,
      status, advisor_only, created_by, created_at, updated_at
    )
    VALUES (
      'atask_auto_docs_' || v_book.fiscal_year::text || '_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6),
      '🔒 【顧問文書】' || v_book.fiscal_year::text || '年度 文書作成・起案・配布・徴収',
      '保護者文書・起案/回覧・講師謝礼領収書・徴収シート・総会資料の要処理項目を自動集約しています。',
      '会計・備品', NULL, '[]'::jsonb, 'advisor_auto_docs_ops',
      v_book.fiscal_year, v_next_due, 'normal', jsonb_build_array(v_uid::text),
      jsonb_build_array(v_new_sub),
      'open', true, v_uid, now(), now()
    )
    RETURNING * INTO v_task_row;
  ELSE
    v_subs := CASE WHEN jsonb_typeof(v_task_row.subtasks) = 'array' THEN v_task_row.subtasks ELSE '[]'::jsonb END;
    FOR v_elem IN SELECT e FROM jsonb_array_elements(v_subs) AS e LOOP
      IF jsonb_typeof(v_elem) = 'object' AND COALESCE(v_elem ->> 'item_key', '') = v_item_key THEN
        v_sub_found := true;
        v_elem := v_elem || jsonb_build_object(
          'title', v_sub_title,
          'description', v_sub_desc,
          'due_date', CASE WHEN v_next_due IS NOT NULL THEN v_next_due::text ELSE NULL END,
          'phase', 'lecturer',
          'phase_label', '🎓 講師謝礼・領収書',
          'done', false,
          'done_by', '',
          'done_at', NULL,
          'advisor_only', true
        );
      END IF;
      v_next_subs := v_next_subs || jsonb_build_array(v_elem);
    END LOOP;

    IF NOT v_sub_found THEN
      v_next_subs := v_next_subs || jsonb_build_array(
        jsonb_build_object(
          'id', 'sub_auto_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8),
          'item_key', v_item_key,
          'title', v_sub_title,
          'description', v_sub_desc,
          'due_date', CASE WHEN v_next_due IS NOT NULL THEN v_next_due::text ELSE NULL END,
          'phase', 'lecturer',
          'phase_label', '🎓 講師謝礼・領収書',
          'done', false,
          'assignee_ids', jsonb_build_array(v_uid::text),
          'assignee_id', v_uid::text,
          'done_by', '',
          'done_at', NULL,
          'require_submission', false,
          'submission_prompt', '',
          'submission_note', '',
          'submission_url', '',
          'verified_by', '',
          'verified_at', NULL,
          'advisor_comment', '',
          'advisor_only', true
        )
      );
    END IF;

    SELECT min(left(btrim(s ->> 'due_date'), 10)::date)
    INTO v_min_due
    FROM jsonb_array_elements(v_next_subs) AS s
    WHERE NOT COALESCE((s ->> 'done')::boolean, false)
      AND COALESCE(s ->> 'due_date', '') ~ '^\d{4}-\d{2}-\d{2}';

    UPDATE public.admin_tasks
    SET subtasks = v_next_subs,
        status = 'open',
        completed_by = NULL,
        completed_at = NULL,
        due_date = v_min_due,
        updated_at = now()
    WHERE id = v_task_row.id
    RETURNING * INTO v_task_row;
  END IF;

  -- 申請ステータスを approved に更新
  UPDATE public.lecturer_visit_requests
  SET status = 'approved',
      visit_kind = v_kind,
      start_time = v_start,
      end_time = v_end,
      calendar_mark = v_mark,
      lecturer_name = v_lec_name,
      advisor_comment = v_comment,
      approved_book_id = v_book.id,
      approved_tx_id = v_tx_row.id,
      approved_amount = v_amt,
      linked_task_id = v_task_row.id,
      calendar_outbox_id = v_outbox_id,
      reviewed_by = v_uid,
      reviewed_at = now(),
      updated_at = now()
  WHERE id = v_req.id
  RETURNING * INTO v_req;

  BEGIN
    PERFORM public.emit_activity_notification(
      'user',
      v_req.lecturer_user_id,
      '✅ 来校申請が承認されました（' || to_char(v_req.target_date, 'FMMM/FMDD') || '）',
      CASE WHEN v_comment <> '' THEN v_comment ELSE '予定・カレンダーへ反映しました' END,
      'lecturerRequests',
      '',
      v_req.id::text
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING '[v20_174] approve notification skipped: %', SQLERRM;
  END;

  RETURN jsonb_build_object(
    'ok', true,
    'status', 'approved',
    'request', to_jsonb(v_req),
    'daily_plan', to_jsonb(v_plan_row),
    'transaction', to_jsonb(v_tx_row),
    'admin_task', to_jsonb(v_task_row)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.review_lecturer_visit_request_atomic(uuid, text, uuid, integer, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_lecturer_visit_request_atomic(uuid, text, uuid, integer, text, text, text, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
