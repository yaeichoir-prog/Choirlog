-- ============================================================================
-- ChoirLog Migration v20.64 (Phase 3-1):
--   権限・プライバシー・録音保護基盤（#27, #28, #29）
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-23（冪等・再実行可能 / DB先行適用互換）
--
-- 前提: docs/migration_quick_wins_v20_63.sql の後に実行してください。
-- 内容:
--   1. [#27] GAS共有シークレット・URLの app_meta 全端末配布を廃止し app_secrets へ秘匿移行
--      ＋ 顧問専用設定RPC manage_drive_upload_config 新設
--   2. [#28] profiles.email の一般部員からの完全秘匿（profile_private_contacts 分離＋自動スクラブ）
--      ※ DB先行適用中・旧キャッシュ端末の SELECT * もエラーにならない後方互換設計
--   3. [#28, #29] absences.note（健康・家庭理由）の本人・投稿者・顧問・役職者限定化
--      （absence_private_notes 分離＋list_absences_for_member RPC）
--      ＋ 欠席代理入力の reported_by 自動記録＆役職者限定RLS
--   4. [#29] 当日予定（save_event_day_schedule / save_plan_day_schedule）の
--      published 公開権限を役職者（can_manage_events）に限定（一般部員は draft 保存のみ）
--   5. [#29] save_daily_plan_atomic の updated_by サーバー側決定 ＆ 承認済 status 差し戻り防止
-- ============================================================================

-- ============================================================================
-- 1. [#27] Drive GAS 共有シークレット・URL の app_secrets 移行 ＆ 設定管理RPC
-- ============================================================================
DO $$
DECLARE
  v_old_url text := '';
  v_old_tok text := '';
  v_sec_url text := '';
  v_sec_tok text := '';
BEGIN
  -- 既存の app_meta から文字列値を取り出し（JSONB文字列のダブルクォートを解除）
  SELECT COALESCE(value #>> '{}', '') INTO v_old_url
  FROM public.app_meta
  WHERE key = 'drive_gas_url';

  SELECT COALESCE(value #>> '{}', '') INTO v_old_tok
  FROM public.app_meta
  WHERE key = 'drive_gas_token';

  IF btrim(COALESCE(v_old_url, '')) <> '' THEN
    INSERT INTO public.app_secrets (key, value, updated_at)
    VALUES ('drive_gas_url', btrim(v_old_url), now())
    ON CONFLICT (key) DO UPDATE
      SET value = CASE
            WHEN btrim(COALESCE(public.app_secrets.value, '')) = '' THEN EXCLUDED.value
            ELSE public.app_secrets.value
          END,
          updated_at = now();
  END IF;

  IF btrim(COALESCE(v_old_tok, '')) <> '' THEN
    INSERT INTO public.app_secrets (key, value, updated_at)
    VALUES ('drive_gas_token', btrim(v_old_tok), now())
    ON CONFLICT (key) DO UPDATE
      SET value = CASE
            WHEN btrim(COALESCE(public.app_secrets.value, '')) = '' THEN EXCLUDED.value
            ELSE public.app_secrets.value
          END,
          updated_at = now();
  END IF;

  -- 全端末へ配布されていた app_meta 側のトークン・生URLを削除
  DELETE FROM public.app_meta WHERE key IN ('drive_gas_token', 'drive_gas_url');

  SELECT COALESCE(value, '') INTO v_sec_url FROM public.app_secrets WHERE key = 'drive_gas_url';
  SELECT COALESCE(value, '') INTO v_sec_tok FROM public.app_secrets WHERE key = 'drive_gas_token';

  INSERT INTO public.app_meta (key, value, updated_at)
  VALUES (
    'drive_upload_config',
    jsonb_build_object(
      'enabled', (btrim(COALESCE(v_sec_url, '')) <> ''),
      'tokenConfigured', (btrim(COALESCE(v_sec_tok, '')) <> ''),
      'updatedAt', now()
    ),
    now()
  )
  ON CONFLICT (key) DO UPDATE
    SET value = EXCLUDED.value,
        updated_at = now();
END;
$$;

-- app_meta に drive_gas_token / drive_gas_url が今後直接書き込まれないようRLSを再定義
DROP POLICY IF EXISTS app_meta_insert ON public.app_meta;
DROP POLICY IF EXISTS app_meta_update ON public.app_meta;
DROP POLICY IF EXISTS app_meta_delete ON public.app_meta;

CREATE POLICY app_meta_insert ON public.app_meta FOR INSERT TO authenticated
  WITH CHECK (
    key NOT IN ('drive_gas_token'::text, 'drive_gas_url'::text)
    AND (
      public.is_advisor()
      OR ((key = 'admin_task_templates'::text) AND public.can_manage_admin_tasks())
      OR ((key = 'song_attrs'::text) AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks()))
      OR ((key = ANY (ARRAY['events'::text, 'song_database'::text, 'song_attrs'::text, 'voice_library'::text])) AND public.is_advisor_or_external_staff())
      OR ((key = 'voice_library'::text) AND public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
    )
  );

CREATE POLICY app_meta_update ON public.app_meta FOR UPDATE TO authenticated
  USING (
    key NOT IN ('drive_gas_token'::text, 'drive_gas_url'::text)
    AND (
      public.is_advisor()
      OR ((key = 'admin_task_templates'::text) AND public.can_manage_admin_tasks())
      OR ((key = 'song_attrs'::text) AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks()))
      OR ((key = ANY (ARRAY['events'::text, 'song_database'::text, 'song_attrs'::text, 'voice_library'::text])) AND public.is_advisor_or_external_staff())
      OR ((key = 'voice_library'::text) AND public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
    )
  )
  WITH CHECK (
    key NOT IN ('drive_gas_token'::text, 'drive_gas_url'::text)
    AND (
      public.is_advisor()
      OR ((key = 'admin_task_templates'::text) AND public.can_manage_admin_tasks())
      OR ((key = 'song_attrs'::text) AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks()))
      OR ((key = ANY (ARRAY['events'::text, 'song_database'::text, 'song_attrs'::text, 'voice_library'::text])) AND public.is_advisor_or_external_staff())
      OR ((key = 'voice_library'::text) AND public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
    )
  );

CREATE POLICY app_meta_delete ON public.app_meta FOR DELETE TO authenticated
  USING (
    public.is_advisor()
    OR ((key = 'admin_task_templates'::text) AND public.can_manage_admin_tasks())
    OR ((key = 'song_attrs'::text) AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks()))
    OR ((key = ANY (ARRAY['events'::text, 'song_database'::text, 'song_attrs'::text, 'voice_library'::text])) AND public.is_advisor_or_external_staff())
    OR ((key = 'voice_library'::text) AND public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
  );

-- 顧問専用 Drive アップロード設定管理 RPC（トークン平文は絶対に返却しない）
CREATE OR REPLACE FUNCTION public.manage_drive_upload_config(
  p_mode text DEFAULT 'get'::text,
  p_gas_url text DEFAULT NULL::text,
  p_gas_token text DEFAULT NULL::text,
  p_clear_token boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_url text := '';
  v_tok text := '';
  v_clean_url text;
  v_clean_tok text;
  v_public_cfg jsonb;
BEGIN
  IF v_uid IS NULL OR NOT (public.is_active_approved_member() AND public.is_advisor()) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Drive保存先設定は顧問専用です');
  END IF;

  SELECT COALESCE(value, '') INTO v_url FROM public.app_secrets WHERE key = 'drive_gas_url';
  SELECT COALESCE(value, '') INTO v_tok FROM public.app_secrets WHERE key = 'drive_gas_token';

  IF COALESCE(p_mode, 'get') = 'get' THEN
    RETURN jsonb_build_object(
      'ok', true,
      'gasUrl', btrim(COALESCE(v_url, '')),
      'enabled', (btrim(COALESCE(v_url, '')) <> ''),
      'tokenConfigured', (btrim(COALESCE(v_tok, '')) <> '')
    );
  END IF;

  IF p_mode <> 'set' THEN
    RETURN jsonb_build_object('ok', false, 'error', '不正な操作モードです');
  END IF;

  v_clean_url := btrim(COALESCE(p_gas_url, v_url, ''));
  IF v_clean_url <> '' AND v_clean_url !~* '^https://script\.(google|googleusercontent)\.com/macros/s/[A-Za-z0-9_-]+/exec$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'GASウェブアプリURL（https://script.google.com/macros/s/.../exec）の形式が正しくありません');
  END IF;

  IF p_clear_token THEN
    v_clean_tok := '';
  ELSIF p_gas_token IS NOT NULL AND btrim(p_gas_token) <> '' THEN
    IF char_length(btrim(p_gas_token)) < 16 THEN
      RETURN jsonb_build_object('ok', false, 'error', '共有シークレットトークンは16文字以上で設定してください');
    END IF;
    v_clean_tok := btrim(p_gas_token);
  ELSE
    v_clean_tok := btrim(COALESCE(v_tok, ''));
  END IF;

  INSERT INTO public.app_secrets (key, value, updated_at)
  VALUES ('drive_gas_url', v_clean_url, now())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();

  INSERT INTO public.app_secrets (key, value, updated_at)
  VALUES ('drive_gas_token', v_clean_tok, now())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();

  DELETE FROM public.app_meta WHERE key IN ('drive_gas_token', 'drive_gas_url');

  v_public_cfg := jsonb_build_object(
    'enabled', (v_clean_url <> ''),
    'tokenConfigured', (v_clean_tok <> ''),
    'updatedAt', now()
  );

  INSERT INTO public.app_meta (key, value, updated_at)
  VALUES ('drive_upload_config', v_public_cfg, now())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();

  RETURN jsonb_build_object(
    'ok', true,
    'gasUrl', v_clean_url,
    'enabled', (v_clean_url <> ''),
    'tokenConfigured', (v_clean_tok <> ''),
    'config', v_public_cfg
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.manage_drive_upload_config(text, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manage_drive_upload_config(text, text, text, boolean) TO authenticated;

-- ============================================================================
-- 2. [#28] profiles.email の一般部員からの秘匿（分離保管＋自動スクラブトリガー）
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.profile_private_contacts (
  user_id uuid PRIMARY KEY
    REFERENCES public.profiles(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  email text NOT NULL DEFAULT ''::text,
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.profile_private_contacts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.profile_private_contacts FROM PUBLIC, anon;
GRANT SELECT ON public.profile_private_contacts TO authenticated;
GRANT ALL ON public.profile_private_contacts TO service_role;

DROP POLICY IF EXISTS profile_private_contacts_select ON public.profile_private_contacts;
CREATE POLICY profile_private_contacts_select
  ON public.profile_private_contacts
  FOR SELECT
  TO authenticated
  USING (
    (user_id = (SELECT auth.uid()))
    OR public.is_advisor()
  );

-- 既存メールアドレスを秘匿テーブルへ退避し、公開 profiles.email を空文字へスクラブ
INSERT INTO public.profile_private_contacts (user_id, email, updated_at)
SELECT id, btrim(email), now()
FROM public.profiles
WHERE btrim(COALESCE(email, '')) <> ''
ON CONFLICT (user_id) DO UPDATE
  SET email = EXCLUDED.email,
      updated_at = now();

CREATE OR REPLACE FUNCTION public.scrub_profiles_public_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF btrim(COALESCE(NEW.email, '')) <> '' THEN
    INSERT INTO public.profile_private_contacts (user_id, email, updated_at)
    VALUES (NEW.id, btrim(NEW.email), now())
    ON CONFLICT (user_id) DO UPDATE
      SET email = EXCLUDED.email,
          updated_at = now();
  END IF;
  NEW.email := '';
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.scrub_profiles_public_email() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_scrub_profiles_public_email ON public.profiles;
CREATE TRIGGER trg_scrub_profiles_public_email
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.scrub_profiles_public_email();

UPDATE public.profiles
SET email = ''
WHERE COALESCE(email, '') <> '';

-- ============================================================================
-- 3. [#28, #29] absences.note 秘匿分離 ＆ 欠席代理入力 reported_by 記録・権限制限
-- ============================================================================

-- 3-1. 欠席理由閲覧・代理入力の役職者判定ヘルパー（顧問・外部スタッフ・学指揮・パーリー・部長・副部長）
CREATE OR REPLACE FUNCTION public.can_view_absence_details()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT (
    public.is_active_approved_member()
    AND (
      public.is_advisor_or_external_staff()
      OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text])
      OR public.can_manage_admin_tasks()
    )
  );
$function$;

CREATE OR REPLACE FUNCTION public.can_proxy_report_absence()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT public.can_view_absence_details();
$function$;

REVOKE ALL ON FUNCTION public.can_view_absence_details() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_absence_details() TO authenticated;

REVOKE ALL ON FUNCTION public.can_proxy_report_absence() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_proxy_report_absence() TO authenticated;

-- 3-2. absences に reported_by カラムを追加
ALTER TABLE public.absences
  ADD COLUMN IF NOT EXISTS reported_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_absences_reported_by
  ON public.absences USING btree (reported_by);

-- 3-3. 欠席備考（健康・家庭理由等）の秘匿テーブル新設
CREATE TABLE IF NOT EXISTS public.absence_private_notes (
  absence_id text PRIMARY KEY
    REFERENCES public.absences(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  note text NOT NULL DEFAULT ''::text,
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.absence_private_notes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.absence_private_notes FROM PUBLIC, anon;
GRANT SELECT ON public.absence_private_notes TO authenticated;
GRANT ALL ON public.absence_private_notes TO service_role;

DROP POLICY IF EXISTS absence_private_notes_select ON public.absence_private_notes;
CREATE POLICY absence_private_notes_select
  ON public.absence_private_notes
  FOR SELECT
  TO authenticated
  USING (
    public.is_approved_member()
    AND EXISTS (
      SELECT 1
      FROM public.absences a
      WHERE a.id = absence_private_notes.absence_id
        AND (
          a.member_id = (SELECT auth.uid())
          OR a.reported_by = (SELECT auth.uid())
          OR public.can_view_absence_details()
        )
    )
  );

-- 既存の備考データを秘匿テーブルへ退避
INSERT INTO public.absence_private_notes (absence_id, note, updated_at)
SELECT id, btrim(note), now()
FROM public.absences
WHERE btrim(COALESCE(note, '')) <> ''
ON CONFLICT (absence_id) DO UPDATE
  SET note = EXCLUDED.note,
      updated_at = now();

-- BEFORE INSERT OR UPDATE トリガー：reported_by 自動強制・一般部員の他人名義防止・note 自動分離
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

  IF v_raw_note <> '' THEN
    INSERT INTO public.absence_private_notes (absence_id, note, updated_at)
    VALUES (NEW.id, left(v_raw_note, 240), now())
    ON CONFLICT (absence_id) DO UPDATE
      SET note = EXCLUDED.note,
          updated_at = now();
  END IF;

  -- 公開 absences.note は常に空文字に保ち、SELECT * や Realtime での理由漏洩を完全に防ぐ
  NEW.note := '';
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.protect_absences_note_and_reporter() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_absences_protect_note_and_reporter ON public.absences;
CREATE TRIGGER trg_absences_protect_note_and_reporter
  BEFORE INSERT OR UPDATE ON public.absences
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_absences_note_and_reporter();

-- 既存の公開 absences.note を空文字へスクラブ（退避済みの absence_private_notes は保持される）
ALTER TABLE public.absences DISABLE TRIGGER trg_absences_protect_note_and_reporter;
UPDATE public.absences
SET note = ''
WHERE COALESCE(note, '') <> '';
ALTER TABLE public.absences ENABLE TRIGGER trg_absences_protect_note_and_reporter;

-- absences RLS 強化（一般部員は本人分 member_id = auth.uid() のみ INSERT 可、代理入力は役職者限定）
DROP POLICY IF EXISTS absences_insert_member ON public.absences;
CREATE POLICY absences_insert_member
  ON public.absences
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_active_approved_member()
    AND (
      (member_id = (SELECT auth.uid()))
      OR public.can_proxy_report_absence()
    )
  );

DROP POLICY IF EXISTS absences_update_owner_or_leader ON public.absences;
CREATE POLICY absences_update_owner_or_leader
  ON public.absences
  FOR UPDATE
  TO authenticated
  USING (
    public.is_active_approved_member()
    AND (
      (member_id = (SELECT auth.uid()))
      OR public.can_view_absence_details()
    )
  )
  WITH CHECK (
    public.is_active_approved_member()
    AND (
      (member_id = (SELECT auth.uid()))
      OR public.can_view_absence_details()
    )
  );

DROP POLICY IF EXISTS absences_delete_owner_or_leader ON public.absences;
CREATE POLICY absences_delete_owner_or_leader
  ON public.absences
  FOR DELETE
  TO authenticated
  USING (
    public.is_active_approved_member()
    AND (
      (member_id = (SELECT auth.uid()))
      OR public.can_view_absence_details()
    )
  );

-- 権限に応じた note マスク済み欠席一覧取得 RPC
CREATE OR REPLACE FUNCTION public.list_absences_for_member(p_limit integer DEFAULT 120)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_can_all boolean := false;
  v_safe_limit integer := LEAST(1000, GREATEST(1, COALESCE(p_limit, 120)));
  v_rows jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_approved_member() THEN
    RETURN '[]'::jsonb;
  END IF;

  v_can_all := public.can_view_absence_details();

  SELECT COALESCE(jsonb_agg(row_obj), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT jsonb_build_object(
      'id', a.id,
      'target_date', a.target_date,
      'member_id', a.member_id,
      'member_name', a.member_name,
      'absence_type', a.absence_type,
      'reported_by', a.reported_by,
      'created_at', a.created_at,
      'note', CASE
        WHEN v_can_all OR a.member_id = v_uid OR a.reported_by = v_uid
          THEN COALESCE(pn.note, '')
        ELSE ''
      END
    ) AS row_obj
    FROM public.absences a
    LEFT JOIN public.absence_private_notes pn
      ON pn.absence_id = a.id
    ORDER BY a.target_date DESC, a.created_at DESC
    LIMIT v_safe_limit
  ) sub;

  RETURN v_rows;
END;
$function$;

REVOKE ALL ON FUNCTION public.list_absences_for_member(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_absences_for_member(integer) TO authenticated;

-- ============================================================================
-- 4. [#29] 当日予定 published の役職者限定化（save_event_day_schedule / save_plan_day_schedule）
-- ============================================================================
CREATE OR REPLACE FUNCTION public.save_event_day_schedule(
  p_event_id text,
  p_day_schedule jsonb,
  p_default_origin text DEFAULT NULL::text,
  p_expected_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_ev_id text := btrim(COALESCE(p_event_id, ''));
  v_nick text := '';
  v_can_publish boolean := public.can_manage_events();
  v_req_status text;
  v_final_status text;
  v_existing public.choir_events%ROWTYPE;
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

  SELECT * INTO v_existing
  FROM public.choir_events
  WHERE id = v_ev_id
  FOR UPDATE;

  IF v_existing.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象の本番データが見つかりません');
  END IF;

  IF p_expected_updated_at IS NOT NULL
     AND v_existing.updated_at IS NOT NULL
     AND date_trunc('milliseconds', v_existing.updated_at) <> date_trunc('milliseconds', p_expected_updated_at)
  THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'CONFLICT',
      'error', '他のメンバーが直前にこの本番データを更新しました。最新状態を読み込んでから再度保存してください'
    );
  END IF;

  -- 一般部員（役職なし）は既に公開済みの当日予定を上書き不可、かつ保存時は常に draft（下書き）へ制限
  IF NOT v_can_publish THEN
    IF jsonb_typeof(v_existing.day_schedule) = 'object'
       AND COALESCE(v_existing.day_schedule ->> 'status', '') = 'published'
       AND (
         COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(v_existing.day_schedule -> 'timeline') = 'array' THEN v_existing.day_schedule -> 'timeline' ELSE '[]'::jsonb END), 0) > 0
         OR btrim(COALESCE(v_existing.day_schedule ->> 'gatherTime', '')) <> ''
         OR btrim(COALESCE(v_existing.day_schedule ->> 'stageTime', '')) <> ''
       )
    THEN
      RETURN jsonb_build_object('ok', false, 'error', '公開済みの当日予定の変更は顧問または幹部・パートリーダーのみ行えます');
    END IF;
  END IF;

  v_req_status := CASE WHEN COALESCE(p_day_schedule ->> 'status', 'draft') = 'published' THEN 'published' ELSE 'draft' END;
  v_final_status := CASE WHEN v_req_status = 'published' AND v_can_publish THEN 'published' ELSE 'draft' END;

  SELECT COALESCE(NULLIF(btrim(nickname), ''), '部員') INTO v_nick
  FROM public.profiles
  WHERE id = v_uid;

  v_clean := p_day_schedule || jsonb_build_object(
    'status', v_final_status,
    'updatedByUid', v_uid::text,
    'updatedByName', v_nick,
    'updatedAt', now()
  );

  UPDATE public.choir_events
  SET day_schedule = v_clean,
      updated_at = now()
  WHERE id = v_ev_id
  RETURNING id, day_schedule, updated_at INTO v_saved;

  IF v_can_publish AND p_default_origin IS NOT NULL AND btrim(p_default_origin) <> '' THEN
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
    'status', v_final_status,
    'updatedAt', v_saved.updated_at
  );
END;
$function$;

DROP FUNCTION IF EXISTS public.save_event_day_schedule(text, jsonb, text);
REVOKE ALL ON FUNCTION public.save_event_day_schedule(text, jsonb, text, timestamp with time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_event_day_schedule(text, jsonb, text, timestamp with time zone) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_plan_day_schedule(
  p_date date,
  p_day_schedule jsonb,
  p_default_origin text DEFAULT NULL::text,
  p_expected_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_nick text := '';
  v_can_publish boolean := public.can_manage_events();
  v_req_status text;
  v_final_status text;
  v_existing public.daily_plans%ROWTYPE;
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

  SELECT * INTO v_existing
  FROM public.daily_plans
  WHERE date = p_date
  FOR UPDATE;

  IF v_existing.date IS NOT NULL THEN
    IF p_expected_updated_at IS NOT NULL
       AND v_existing.updated_at IS NOT NULL
       AND date_trunc('milliseconds', v_existing.updated_at) <> date_trunc('milliseconds', p_expected_updated_at)
    THEN
      RETURN jsonb_build_object(
        'ok', false,
        'code', 'CONFLICT',
        'error', '他のメンバーが直前にこの日の練習計画を更新しました。最新状態を読み込んでから再度保存してください'
      );
    END IF;

    IF NOT v_can_publish
       AND jsonb_typeof(v_existing.day_schedule) = 'object'
       AND COALESCE(v_existing.day_schedule ->> 'status', '') = 'published'
       AND (
         COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(v_existing.day_schedule -> 'timeline') = 'array' THEN v_existing.day_schedule -> 'timeline' ELSE '[]'::jsonb END), 0) > 0
         OR btrim(COALESCE(v_existing.day_schedule ->> 'gatherTime', '')) <> ''
         OR btrim(COALESCE(v_existing.day_schedule ->> 'stageTime', '')) <> ''
       )
    THEN
      RETURN jsonb_build_object('ok', false, 'error', '公開済みの当日予定の変更は顧問または幹部・パートリーダーのみ行えます');
    END IF;
  END IF;

  v_req_status := CASE WHEN COALESCE(p_day_schedule ->> 'status', 'draft') = 'published' THEN 'published' ELSE 'draft' END;
  v_final_status := CASE WHEN v_req_status = 'published' AND v_can_publish THEN 'published' ELSE 'draft' END;

  SELECT COALESCE(NULLIF(btrim(nickname), ''), '部員') INTO v_nick
  FROM public.profiles
  WHERE id = v_uid;

  v_clean := p_day_schedule || jsonb_build_object(
    'status', v_final_status,
    'updatedByUid', v_uid::text,
    'updatedByName', v_nick,
    'updatedAt', now()
  );

  IF v_existing.date IS NOT NULL THEN
    UPDATE public.daily_plans
    SET day_schedule = v_clean,
        updated_at = now()
    WHERE date = p_date
    RETURNING * INTO v_row;
  ELSE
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

  IF v_can_publish AND p_default_origin IS NOT NULL AND btrim(p_default_origin) <> '' THEN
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
    'status', v_final_status,
    'plan', to_jsonb(v_row),
    'updatedAt', v_row.updated_at
  );
END;
$function$;

DROP FUNCTION IF EXISTS public.save_plan_day_schedule(date, jsonb, text);
REVOKE ALL ON FUNCTION public.save_plan_day_schedule(date, jsonb, text, timestamp with time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_plan_day_schedule(date, jsonb, text, timestamp with time zone) TO authenticated;

-- ============================================================================
-- 5. [#29] daily_plans の updated_by サーバー決定 ＆ 承認済 status 差し戻り防止
-- ============================================================================

-- 5-1. 直接テーブル UPDATE / INSERT 時にも権限外の status 昇格や承認済→draft差し戻りを防ぐトリガー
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
BEGIN
  -- Edge Function (service_role: auth.uid() IS NULL) からの同期書き込みはそのまま許可
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  v_is_staff := public.is_advisor_or_external_staff();

  IF NOT v_is_staff THEN
    -- 生徒役職による approved / revision への直接変更を防止
    IF NEW.status IN ('approved', 'revision') THEN
      IF TG_OP = 'UPDATE' AND OLD.status = NEW.status THEN
        -- 既存の status 維持（パート練や日誌メモ等の部分更新）は許可
        NULL;
      ELSE
        NEW.status := 'pending';
      END IF;
    END IF;

    -- 既に承認公開済み（Googleカレンダー空枠でない実計画）を生徒が draft（非公開下書き）へ差し戻すのを防止
    IF TG_OP = 'UPDATE' AND OLD.status = 'approved' AND NEW.status = 'draft' THEN
      v_was_real_approved := (
        COALESCE(OLD.updated_by, '') <> 'Googleカレンダー連携'
        OR COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(OLD.timetable) = 'array' THEN OLD.timetable ELSE '[]'::jsonb END), 0) > 0
      );
      IF v_was_real_approved THEN
        NEW.status := 'pending';
      END IF;
    END IF;

    -- 顧問コメントの改ざん防止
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

DROP TRIGGER IF EXISTS trg_guard_daily_plans_status_and_actor ON public.daily_plans;
CREATE TRIGGER trg_guard_daily_plans_status_and_actor
  BEFORE INSERT OR UPDATE ON public.daily_plans
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_daily_plans_status_and_actor();

-- 5-2. save_daily_plan_atomic 更新（updated_by サーバー決定・承認済差し戻り防止・expected_updated_at 楽観ロック対応）
CREATE OR REPLACE FUNCTION public.save_daily_plan_atomic(p_plan jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_date date := (p_plan->>'date')::date;
  v_req_status text := COALESCE(NULLIF(btrim(p_plan->>'status'), ''), 'draft');
  v_is_staff boolean := public.is_advisor_or_external_staff();
  v_actor_name text := '部員';
  v_expected_ts timestamp with time zone := NULL;
  v_existing public.daily_plans%ROWTYPE;
  v_was_real_approved boolean := false;
  v_final_status text;
  v_clear_actual_log boolean := COALESCE((p_plan->>'clear_actual_log')::boolean, false);
  v_row public.daily_plans%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT (
    public.is_active_approved_member()
    AND (
      public.has_role(ARRAY['conductor'::text, 'partLeader'::text])
      OR public.can_manage_admin_tasks()
    )
  ) THEN
    RAISE EXCEPTION '練習計画の編集権限がありません';
  END IF;

  IF v_req_status NOT IN ('draft', 'pending', 'approved', 'revision') THEN
    v_req_status := 'draft';
  END IF;

  -- クライアント送信の updated_by を信用せず、ログインユーザーのプロフィール実名をサーバー側で決定
  SELECT COALESCE(NULLIF(btrim(nickname), ''), '部員')
  INTO v_actor_name
  FROM public.profiles
  WHERE id = v_uid;

  IF btrim(COALESCE(p_plan->>'expected_updated_at', '')) <> '' THEN
    BEGIN
      v_expected_ts := (p_plan->>'expected_updated_at')::timestamp with time zone;
    EXCEPTION WHEN OTHERS THEN
      v_expected_ts := NULL;
    END;
  END IF;

  SELECT * INTO v_existing
  FROM public.daily_plans
  WHERE date = v_date
  FOR UPDATE;

  IF v_existing.date IS NOT NULL THEN
    IF v_expected_ts IS NOT NULL
       AND v_existing.updated_at IS NOT NULL
       AND date_trunc('milliseconds', v_existing.updated_at) <> date_trunc('milliseconds', v_expected_ts)
    THEN
      RAISE EXCEPTION 'CONFLICT: 他のメンバー（または顧問）が直前にこの日の練習予定を更新しました。画面を再読み込みして最新状態を確認してください';
    END IF;

    v_was_real_approved := (
      v_existing.status = 'approved'
      AND (
        COALESCE(v_existing.updated_by, '') <> 'Googleカレンダー連携'
        OR COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(v_existing.timetable) = 'array' THEN v_existing.timetable ELSE '[]'::jsonb END), 0) > 0
      )
    );
  END IF;

  v_final_status := CASE
    WHEN v_req_status IN ('approved', 'revision') AND NOT v_is_staff THEN 'pending'
    WHEN v_was_real_approved AND NOT v_is_staff AND v_req_status = 'draft' THEN 'pending'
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
    v_actor_name,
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
    CASE WHEN v_is_staff THEN COALESCE(p_plan->>'advisor_comment', '') ELSE '' END,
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
      WHEN v_is_staff AND (p_plan ? 'advisor_comment') THEN COALESCE(p_plan->>'advisor_comment', '')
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

NOTIFY pgrst, 'reload schema';
