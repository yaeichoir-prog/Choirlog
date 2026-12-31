-- ============================================================================
-- ChoirLog 新Supabase 統合セットアップSQL
-- 対象プロジェクト: https://hcqthvfcmbhyrhqacqwx.supabase.co
-- 構成: 16テーブル / 14インデックス / 10 RPC関数 / 全テーブルRLS / Realtime 11テーブル
-- 使い方: 新Supabase の SQL Editor に全文を貼り付けて Run を実行してください。
--        （冪等に作られているため、再実行も可能です）
-- ============================================================================

-- 1. 必要な拡張機能（advisor_reset_member_password で extensions.crypt を使用）
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ============================================================================
-- 2. テーブル定義（全16テーブル）
-- ============================================================================

-- 2-1. profiles（部員・スタッフ・顧問プロフィール）
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL DEFAULT ''::text,
  nickname text NOT NULL DEFAULT '部員'::text,
  part text NOT NULL DEFAULT ''::text,
  cohort integer,
  role text NOT NULL DEFAULT 'member'::text
    CONSTRAINT profiles_role_check CHECK (role = ANY (ARRAY['member'::text, 'conductor'::text, 'partLeader'::text, 'exercise'::text, 'trainer'::text, 'accompanist'::text, 'advisor'::text])),
  song_parts jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_approved boolean NOT NULL DEFAULT false,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  member_status text NOT NULL DEFAULT 'active'::text
    CONSTRAINT profiles_member_status_check CHECK (member_status = ANY (ARRAY['active'::text, 'retired'::text])),
  sub_roles jsonb NOT NULL DEFAULT '[]'::jsonb
);

-- 2-2. app_meta（アプリ共通設定: cohorts / drive_gas_url / gemini_ai_configured 等）
CREATE TABLE IF NOT EXISTS public.app_meta (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

-- 2-3. app_secrets（合言葉・Gemini APIキー等の秘匿値: RLS有効・直接アクセス不可）
CREATE TABLE IF NOT EXISTS public.app_secrets (
  key text PRIMARY KEY,
  value text NOT NULL,
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

-- 2-4. songs（現役曲・過去曲マスタ）
CREATE TABLE IF NOT EXISTS public.songs (
  id text PRIMARY KEY,
  title text NOT NULL,
  composer text NOT NULL DEFAULT '未設定'::text,
  event_name text NOT NULL DEFAULT '本番ステージ'::text,
  target_date date NOT NULL DEFAULT (CURRENT_DATE + '30 days'::interval),
  active boolean NOT NULL DEFAULT true,
  parts jsonb NOT NULL DEFAULT '["ソプラノ", "アルト", "テノール", "バス"]'::jsonb,
  milestones jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

-- 2-5. song_attributes（曲の追加属性: 組曲・作詞者・伴奏・参考音源リンク）
CREATE TABLE IF NOT EXISTS public.song_attributes (
  song_id text PRIMARY KEY,
  suite_name text NOT NULL DEFAULT ''::text,
  suite_order integer,
  lyricist text NOT NULL DEFAULT ''::text,
  accompaniment text NOT NULL DEFAULT ''::text,
  ref_links jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

-- 2-6. choir_events（本番・演奏会イベント）
CREATE TABLE IF NOT EXISTS public.choir_events (
  id text PRIMARY KEY,
  name text NOT NULL DEFAULT ''::text,
  date date NOT NULL DEFAULT CURRENT_DATE,
  venue text NOT NULL DEFAULT ''::text,
  note text NOT NULL DEFAULT ''::text,
  stages jsonb NOT NULL DEFAULT '[]'::jsonb,
  song_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

-- 2-7. repertoire_items（楽曲データベース）
CREATE TABLE IF NOT EXISTS public.repertoire_items (
  id text PRIMARY KEY,
  sort_index integer NOT NULL DEFAULT 1000,
  usage text NOT NULL DEFAULT ''::text,
  voicing text NOT NULL DEFAULT ''::text,
  accompaniment text NOT NULL DEFAULT ''::text,
  suite_name text NOT NULL DEFAULT ''::text,
  suite_order integer,
  title text NOT NULL DEFAULT ''::text,
  composer text NOT NULL DEFAULT ''::text,
  duration text NOT NULL DEFAULT ''::text,
  performance_history text NOT NULL DEFAULT ''::text,
  note text NOT NULL DEFAULT ''::text,
  folder_url text NOT NULL DEFAULT ''::text,
  sheet_status text NOT NULL DEFAULT ''::text,
  practice_audio text NOT NULL DEFAULT ''::text,
  reference_url text NOT NULL DEFAULT ''::text,
  reference_label text NOT NULL DEFAULT ''::text,
  extra_references jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

-- 2-8. voice_library_items（発声・参考資料ライブラリ）
CREATE TABLE IF NOT EXISTS public.voice_library_items (
  id text PRIMARY KEY,
  title text NOT NULL DEFAULT ''::text,
  categories jsonb NOT NULL DEFAULT '["voice"]'::jsonb,
  url text NOT NULL DEFAULT ''::text,
  media_type text NOT NULL DEFAULT 'note'::text,
  default_min integer,
  tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  summary text NOT NULL DEFAULT ''::text,
  point text NOT NULL DEFAULT ''::text,
  pinned boolean NOT NULL DEFAULT false,
  author text NOT NULL DEFAULT ''::text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

-- 2-9. exercise_catalog（発声・体操メニューテンプレート）
CREATE TABLE IF NOT EXISTS public.exercise_catalog (
  id text PRIMARY KEY,
  label text NOT NULL,
  default_min integer NOT NULL DEFAULT 5,
  sort_order integer NOT NULL DEFAULT 100,
  how_to text NOT NULL DEFAULT ''::text,
  purpose text NOT NULL DEFAULT ''::text
);

-- 2-10. daily_plans（日別練習計画・パート練習・練習日誌）
CREATE TABLE IF NOT EXISTS public.daily_plans (
  date date PRIMARY KEY,
  status text NOT NULL DEFAULT 'draft'::text
    CONSTRAINT daily_plans_status_check CHECK (status = ANY (ARRAY['draft'::text, 'pending'::text, 'approved'::text, 'revision'::text])),
  updated_by text NOT NULL DEFAULT ''::text,
  practice_start text NOT NULL DEFAULT '15:20'::text,
  practice_end text NOT NULL DEFAULT '17:00'::text,
  goal text NOT NULL DEFAULT ''::text,
  source_note text NOT NULL DEFAULT ''::text,
  timetable jsonb NOT NULL DEFAULT '[]'::jsonb,
  part_plans jsonb NOT NULL DEFAULT '{}'::jsonb,
  has_part_practice boolean NOT NULL DEFAULT false,
  part_practice_time_range text NOT NULL DEFAULT ''::text,
  part_practice_note text NOT NULL DEFAULT ''::text,
  part_practice_notified_at text NOT NULL DEFAULT ''::text,
  has_exercise_slot boolean NOT NULL DEFAULT false,
  exercise_time_range text NOT NULL DEFAULT ''::text,
  exercise_slot_note text NOT NULL DEFAULT ''::text,
  exercise_notified_at text NOT NULL DEFAULT ''::text,
  advisor_comment text NOT NULL DEFAULT ''::text,
  actual_log text NOT NULL DEFAULT ''::text,
  ai_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

-- 2-11. exercises（日別発声メニュー）
CREATE TABLE IF NOT EXISTS public.exercises (
  date date PRIMARY KEY,
  status text NOT NULL DEFAULT 'draft'::text
    CONSTRAINT exercises_status_check CHECK (status = ANY (ARRAY['draft'::text, 'pending'::text, 'approved'::text, 'revision'::text])),
  updated_by text NOT NULL DEFAULT ''::text,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  advisor_comment text NOT NULL DEFAULT ''::text,
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

-- 2-12. memos（練習つぶやき・課題・録音URL）
CREATE TABLE IF NOT EXISTS public.memos (
  id text PRIMARY KEY,
  practice_date date NOT NULL DEFAULT CURRENT_DATE,
  kind text NOT NULL DEFAULT 'song'::text
    CONSTRAINT memos_kind_check CHECK (kind = ANY (ARRAY['song'::text, 'exercise'::text])),
  song_id text NOT NULL DEFAULT ''::text,
  section text NOT NULL DEFAULT ''::text,
  measure_num integer NOT NULL DEFAULT 9999,
  scope text NOT NULL DEFAULT 'all'::text
    CONSTRAINT memos_scope_check CHECK (scope = ANY (ARRAY['all'::text, 'part'::text, 'personal'::text, 'exercise'::text])),
  target_part text NOT NULL DEFAULT '全体'::text,
  author_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  author_name text NOT NULL DEFAULT '部員'::text,
  author_role text NOT NULL DEFAULT 'member'::text,
  raw_text text NOT NULL DEFAULT ''::text,
  summary text NOT NULL DEFAULT ''::text,
  status text NOT NULL DEFAULT 'active'::text
    CONSTRAINT memos_status_check CHECK (status = ANY (ARRAY['active'::text, 'cleared'::text])),
  adopted_to_plan boolean NOT NULL DEFAULT false,
  pinned boolean NOT NULL DEFAULT false,
  audio_url text NOT NULL DEFAULT ''::text,
  audio_name text NOT NULL DEFAULT ''::text,
  time_label text NOT NULL DEFAULT ''::text,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

-- 2-13. absences（欠席・遅刻・早退連絡）
CREATE TABLE IF NOT EXISTS public.absences (
  id text PRIMARY KEY,
  target_date date NOT NULL DEFAULT CURRENT_DATE,
  member_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  member_name text NOT NULL,
  absence_type text NOT NULL DEFAULT '欠席'::text,
  note text NOT NULL DEFAULT ''::text,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

-- 2-14. advisor_messages（顧問BOX相談メッセージ）
CREATE TABLE IF NOT EXISTS public.advisor_messages (
  id text PRIMARY KEY,
  author_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  author_email text NOT NULL DEFAULT ''::text,
  author_role text NOT NULL DEFAULT 'member'::text,
  author_name text NOT NULL DEFAULT '部員'::text,
  category text NOT NULL DEFAULT 'その他'::text,
  body text NOT NULL,
  time_label text NOT NULL DEFAULT ''::text,
  reply text NOT NULL DEFAULT ''::text,
  reply_time text NOT NULL DEFAULT ''::text,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

-- 2-15. advisor_internal_memos（顧問専用メモ: 生徒非公開）
CREATE TABLE IF NOT EXISTS public.advisor_internal_memos (
  message_id text PRIMARY KEY REFERENCES public.advisor_messages(id) ON DELETE CASCADE,
  memo text NOT NULL DEFAULT ''::text,
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

-- 2-16. notifications（通知）
CREATE TABLE IF NOT EXISTS public.notifications (
  id text PRIMARY KEY,
  target_role text NOT NULL DEFAULT 'all'::text,
  target_user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  body text NOT NULL DEFAULT ''::text,
  target_page text NOT NULL DEFAULT 'today'::text,
  sub_tab text NOT NULL DEFAULT ''::text,
  target_id text NOT NULL DEFAULT ''::text,
  source_memo_id text,
  read_by jsonb NOT NULL DEFAULT '[]'::jsonb,
  time_label text NOT NULL DEFAULT ''::text,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

-- ============================================================================
-- 3. インデックス定義
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_absences_member_id ON public.absences USING btree (member_id);
CREATE INDEX IF NOT EXISTS idx_absences_target_date ON public.absences USING btree (target_date, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_advisor_messages_author ON public.advisor_messages USING btree (author_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_choir_events_date ON public.choir_events USING btree (date);

CREATE INDEX IF NOT EXISTS idx_memos_audio ON public.memos USING btree (practice_date DESC) WHERE (audio_url <> ''::text);
CREATE INDEX IF NOT EXISTS idx_memos_author_id ON public.memos USING btree (author_id);
CREATE INDEX IF NOT EXISTS idx_memos_practice_date ON public.memos USING btree (practice_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_memos_scope_part ON public.memos USING btree (scope, target_part);
CREATE INDEX IF NOT EXISTS idx_memos_song_id_created ON public.memos USING btree (song_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_memos_song_measure ON public.memos USING btree (song_id, measure_num);

CREATE INDEX IF NOT EXISTS idx_notifications_created ON public.notifications USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_target_user_id ON public.notifications USING btree (target_user_id);

CREATE INDEX IF NOT EXISTS idx_repertoire_items_sort ON public.repertoire_items USING btree (sort_index);
CREATE INDEX IF NOT EXISTS idx_repertoire_items_suite_name ON public.repertoire_items (suite_name) WHERE suite_name <> '';

-- ============================================================================
-- 4. 権限判定ヘルパー & RPC関数（全10関数）
-- ============================================================================

-- 4-1. is_approved_member
CREATE OR REPLACE FUNCTION public.is_approved_member()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (SELECT auth.uid()) AND is_approved = TRUE
  );
$function$;

-- 4-2. is_advisor
CREATE OR REPLACE FUNCTION public.is_advisor()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (SELECT auth.uid()) AND is_approved = TRUE AND role = 'advisor'
  );
$function$;

-- 4-3. has_role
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
      AND (role IN ('advisor', 'trainer', 'accompanist') OR role = ANY(target_roles))
  );
$function$;

-- 4-3b. my_profile_role / my_profile_sub_roles / my_profile_member_status（profiles RLS 自己参照回避用）
CREATE OR REPLACE FUNCTION public.my_profile_role()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT role FROM public.profiles
  WHERE id = (SELECT auth.uid()) AND is_approved = TRUE
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.my_profile_sub_roles()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(sub_roles, '[]'::jsonb) FROM public.profiles
  WHERE id = (SELECT auth.uid()) AND is_approved = TRUE
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.my_profile_member_status()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(member_status, 'active'::text) FROM public.profiles
  WHERE id = (SELECT auth.uid()) AND is_approved = TRUE
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.has_sub_role(target_sub_roles text[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (SELECT auth.uid()) AND is_approved = TRUE
      AND jsonb_typeof(sub_roles) = 'array' AND sub_roles ?| target_sub_roles
  );
$function$;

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

CREATE OR REPLACE FUNCTION public.can_manage_admin_tasks()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (SELECT auth.uid()) AND is_approved = TRUE
      AND (role IN ('advisor', 'trainer', 'accompanist') OR (jsonb_typeof(sub_roles) = 'array' AND sub_roles ?| ARRAY['president', 'vicePresident']))
  );
$function$;

-- 4-4. ping_choirlog（GitHub Actions Keep-Alive 用）
CREATE OR REPLACE FUNCTION public.ping_choirlog()
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object('ok', true, 'server_time', NOW());
$function$;

-- 4-5. activate_member_profile（初回登録時の合言葉検証・プロフィール有効化）
CREATE OR REPLACE FUNCTION public.activate_member_profile(
  p_passcode text,
  p_nickname text DEFAULT NULL::text,
  p_part text DEFAULT NULL::text,
  p_cohort integer DEFAULT NULL::integer,
  p_role text DEFAULT 'member'::text
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_email TEXT;
  v_member_code TEXT;
  v_staff_code TEXT;
  v_advisor_code TEXT;
  v_final_role TEXT;
  v_default_nick TEXT;
  v_is_staff_no_cohort BOOLEAN;
  v_existing public.profiles%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ログイン状態を確認できません');
  END IF;

  SELECT * INTO v_existing FROM public.profiles WHERE id = v_uid;
  IF v_existing.id IS NOT NULL THEN
    IF COALESCE(v_existing.member_status, 'active') = 'retired' THEN
      RETURN jsonb_build_object('ok', false, 'error', '引退・退部済みアカウントのため再有効化できません。顧問の先生へ連絡してください');
    END IF;
    IF v_existing.is_approved = TRUE THEN
      RETURN jsonb_build_object('ok', false, 'error', '既に有効化済みのアカウントです。役職・期生の変更は名簿管理またはプロフィール画面から行ってください');
    END IF;
    RETURN jsonb_build_object('ok', false, 'error', 'このアカウントの承認状態は顧問の先生へご確認ください');
  END IF;

  v_email := COALESCE(auth.jwt() ->> 'email', '');
  SELECT value INTO v_member_code FROM public.app_secrets WHERE key = 'member_passcode';
  SELECT value INTO v_staff_code FROM public.app_secrets WHERE key = 'staff_passcode';
  SELECT value INTO v_advisor_code FROM public.app_secrets WHERE key = 'advisor_passcode';

  IF v_advisor_code IS NOT NULL AND v_advisor_code <> '' AND p_passcode = v_advisor_code THEN
    IF p_role IN ('trainer', 'accompanist') THEN
      v_final_role := p_role;
    ELSE
      v_final_role := 'advisor';
    END IF;
  ELSIF v_staff_code IS NOT NULL AND v_staff_code <> '' AND p_passcode = v_staff_code THEN
    IF p_role NOT IN ('trainer', 'accompanist') THEN
      RETURN jsonb_build_object('ok', false, 'error', '合言葉（または専用パスコード）が一致しません');
    END IF;
    v_final_role := p_role;
  ELSIF v_member_code IS NOT NULL AND v_member_code <> '' AND p_passcode = v_member_code THEN
    IF p_role IN ('advisor', 'trainer', 'accompanist') THEN
      RETURN jsonb_build_object('ok', false, 'error', '合言葉（または専用パスコード）が一致しません');
    END IF;
    v_final_role := 'member';
  ELSE
    RETURN jsonb_build_object('ok', false, 'error', '合言葉（または専用パスコード）が一致しません');
  END IF;

  v_default_nick := CASE v_final_role
    WHEN 'advisor' THEN '顧問'
    WHEN 'trainer' THEN 'ボイストレーナー'
    WHEN 'accompanist' THEN '伴奏者'
    ELSE '部員'
  END;

  v_is_staff_no_cohort := (v_final_role IN ('advisor', 'trainer', 'accompanist'));

  INSERT INTO public.profiles (id, email, nickname, part, cohort, role, member_status, is_approved, updated_at)
  VALUES (
    v_uid,
    COALESCE(v_email, ''),
    COALESCE(NULLIF(TRIM(p_nickname), ''), v_default_nick),
    CASE WHEN v_is_staff_no_cohort THEN '' ELSE COALESCE(NULLIF(TRIM(p_part), ''), '') END,
    CASE WHEN v_is_staff_no_cohort THEN NULL ELSE p_cohort END,
    v_final_role,
    'active',
    TRUE,
    NOW()
  );

  SELECT * INTO v_existing FROM public.profiles WHERE id = v_uid;

  RETURN jsonb_build_object(
    'ok', true,
    'profile', to_jsonb(v_existing)
  );
END;
$function$;

-- 4-6. manage_passcodes_for_advisor（顧問専用：3段階合言葉の取得・変更）
CREATE OR REPLACE FUNCTION public.manage_passcodes_for_advisor(
  p_mode text DEFAULT 'get'::text,
  p_member_code text DEFAULT NULL::text,
  p_staff_code text DEFAULT NULL::text,
  p_advisor_code text DEFAULT NULL::text
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_mem text;
  v_stf text;
  v_adv text;
BEGIN
  IF NOT public.is_advisor() THEN
    RETURN jsonb_build_object('ok', false, 'error', '合言葉の確認・変更は顧問専用です');
  END IF;

  IF p_mode = 'set' THEN
    v_mem := TRIM(COALESCE(p_member_code, ''));
    v_stf := TRIM(COALESCE(p_staff_code, ''));
    v_adv := TRIM(COALESCE(p_advisor_code, ''));

    IF length(v_mem) < 3 OR length(v_stf) < 4 OR length(v_adv) < 4 THEN
      RETURN jsonb_build_object('ok', false, 'error', '部員合言葉は3文字以上、スタッフ合言葉・顧問パスワードは4文字以上で設定してください');
    END IF;
    IF v_mem = v_stf OR v_mem = v_adv THEN
      RETURN jsonb_build_object('ok', false, 'error', '権限混同を防ぐため、部員合言葉とは異なるスタッフ合言葉・顧問パスワードを設定してください');
    END IF;

    INSERT INTO public.app_secrets (key, value, updated_at) VALUES ('member_passcode', v_mem, now())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
    INSERT INTO public.app_secrets (key, value, updated_at) VALUES ('staff_passcode', v_stf, now())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
    INSERT INTO public.app_secrets (key, value, updated_at) VALUES ('advisor_passcode', v_adv, now())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
  END IF;

  SELECT value INTO v_mem FROM public.app_secrets WHERE key = 'member_passcode';
  SELECT value INTO v_stf FROM public.app_secrets WHERE key = 'staff_passcode';
  SELECT value INTO v_adv FROM public.app_secrets WHERE key = 'advisor_passcode';

  RETURN jsonb_build_object(
    'ok', true,
    'member_passcode', COALESCE(v_mem, ''),
    'staff_passcode', COALESCE(v_stf, ''),
    'advisor_passcode', COALESCE(v_adv, '')
  );
END;
$function$;

-- 4-7. advisor_reset_member_password（顧問専用：部員仮パスワード再設定）
CREATE OR REPLACE FUNCTION public.advisor_reset_member_password(
  p_target_user_id uuid,
  p_new_password text
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_target public.profiles%ROWTYPE;
  v_clean_pw text := TRIM(COALESCE(p_new_password, ''));
BEGIN
  IF NOT public.is_advisor() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'パスワード再設定は顧問専用です');
  END IF;

  IF length(v_clean_pw) < 6 THEN
    RETURN jsonb_build_object('ok', false, 'error', '仮パスワードは6文字以上で指定してください');
  END IF;

  SELECT * INTO v_target FROM public.profiles WHERE id = p_target_user_id;
  IF v_target.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象メンバーが見つかりません');
  END IF;

  IF v_target.role = 'advisor' AND v_target.id <> auth.uid() THEN
    RETURN jsonb_build_object('ok', false, 'error', '他の顧問アカウントのパスワードは変更できません');
  END IF;

  UPDATE auth.users
  SET encrypted_password = extensions.crypt(v_clean_pw, extensions.gen_salt('bf')),
      updated_at = now()
  WHERE id = p_target_user_id;

  RETURN jsonb_build_object(
    'ok', true,
    'nickname', COALESCE(v_target.nickname, '部員')
  );
END;
$function$;

-- 4-8. set_gemini_api_key（顧問専用：Gemini APIキーを app_secrets へ保存）
CREATE OR REPLACE FUNCTION public.set_gemini_api_key(p_api_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_clean TEXT := TRIM(COALESCE(p_api_key, ''));
  v_enabled BOOLEAN := (LENGTH(TRIM(COALESCE(p_api_key, ''))) > 0);
BEGIN
  IF v_uid IS NULL OR NOT public.is_advisor() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'この設定は顧問アカウント専用です');
  END IF;

  INSERT INTO public.app_secrets (key, value, updated_at)
  VALUES ('gemini_api_key', v_clean, NOW())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW();

  INSERT INTO public.app_meta (key, value, updated_at)
  VALUES ('gemini_ai_configured', to_jsonb(v_enabled), NOW())
  ON CONFLICT (key) DO UPDATE SET value = to_jsonb(v_enabled), updated_at = NOW();

  RETURN jsonb_build_object('ok', true, 'configured', v_enabled);
END;
$function$;

-- 4-9. save_daily_plan_atomic（練習計画のアトミック保存・part_plans競合保護）
CREATE OR REPLACE FUNCTION public.save_daily_plan_atomic(p_plan jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_date date := (p_plan->>'date')::date;
  v_row public.daily_plans%ROWTYPE;
BEGIN
  IF NOT public.has_role(ARRAY['conductor']) THEN
    RAISE EXCEPTION '練習計画の編集権限がありません';
  END IF;

  INSERT INTO public.daily_plans (
    date, status, updated_by, practice_start, practice_end, goal, source_note,
    timetable, part_plans, has_part_practice, part_practice_time_range, part_practice_note,
    part_practice_notified_at, has_exercise_slot, exercise_time_range, exercise_slot_note,
    exercise_notified_at, advisor_comment, actual_log, updated_at
  )
  VALUES (
    v_date,
    COALESCE(NULLIF(p_plan->>'status', ''), 'draft'),
    COALESCE(p_plan->>'updated_by', ''),
    COALESCE(NULLIF(p_plan->>'practice_start', ''), '15:35'),
    COALESCE(NULLIF(p_plan->>'practice_end', ''), '17:00'),
    COALESCE(p_plan->>'goal', ''),
    COALESCE(p_plan->>'source_note', ''),
    CASE WHEN jsonb_typeof(p_plan->'timetable') = 'array' THEN p_plan->'timetable' ELSE '[]'::jsonb END,
    CASE WHEN jsonb_typeof(p_plan->'part_plans') = 'object' THEN p_plan->'part_plans' ELSE '{}'::jsonb END,
    COALESCE((p_plan->>'has_part_practice')::boolean, false),
    COALESCE(p_plan->>'part_practice_time_range', ''),
    COALESCE(p_plan->>'part_practice_note', ''),
    COALESCE(p_plan->>'part_practice_notified_at', ''),
    COALESCE((p_plan->>'has_exercise_slot')::boolean, false),
    COALESCE(p_plan->>'exercise_time_range', ''),
    COALESCE(p_plan->>'exercise_slot_note', ''),
    COALESCE(p_plan->>'exercise_notified_at', ''),
    COALESCE(p_plan->>'advisor_comment', ''),
    COALESCE(p_plan->>'actual_log', ''),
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
    part_plans = COALESCE(EXCLUDED.part_plans, '{}'::jsonb) || COALESCE(public.daily_plans.part_plans, '{}'::jsonb),
    has_part_practice = EXCLUDED.has_part_practice,
    part_practice_time_range = EXCLUDED.part_practice_time_range,
    part_practice_note = EXCLUDED.part_practice_note,
    part_practice_notified_at = CASE WHEN EXCLUDED.part_practice_notified_at <> '' THEN EXCLUDED.part_practice_notified_at ELSE public.daily_plans.part_practice_notified_at END,
    has_exercise_slot = EXCLUDED.has_exercise_slot,
    exercise_time_range = EXCLUDED.exercise_time_range,
    exercise_slot_note = EXCLUDED.exercise_slot_note,
    exercise_notified_at = CASE WHEN EXCLUDED.exercise_notified_at <> '' THEN EXCLUDED.exercise_notified_at ELSE public.daily_plans.exercise_notified_at END,
    advisor_comment = CASE WHEN p_plan ? 'advisor_comment' THEN EXCLUDED.advisor_comment ELSE public.daily_plans.advisor_comment END,
    actual_log = CASE WHEN (p_plan ? 'actual_log') AND COALESCE(p_plan->>'actual_log', '') <> '' THEN EXCLUDED.actual_log ELSE public.daily_plans.actual_log END,
    updated_at = now()
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$function$;

-- 4-10. save_part_plan_atomic（パート練習計画のアトミック部分更新）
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
  v_row public.daily_plans%ROWTYPE;
BEGIN
  IF NOT public.has_role(ARRAY['conductor', 'partLeader']) THEN
    RAISE EXCEPTION 'パート練習メニューの編集権限がありません';
  END IF;

  INSERT INTO public.daily_plans (date, status, updated_by, part_plans, updated_at)
  VALUES (
    p_date,
    'draft',
    COALESCE(p_updated_by, ''),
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

-- RPC 実行権限の設定
GRANT EXECUTE ON FUNCTION public.ping_choirlog() TO anon, authenticated;
REVOKE ALL ON FUNCTION public.activate_member_profile(text, text, text, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_member_profile(text, text, text, integer, text) TO authenticated;
REVOKE ALL ON FUNCTION public.manage_passcodes_for_advisor(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manage_passcodes_for_advisor(text, text, text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.advisor_reset_member_password(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.advisor_reset_member_password(uuid, text) TO authenticated;
REVOKE ALL ON FUNCTION public.set_gemini_api_key(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_gemini_api_key(text) TO authenticated;
REVOKE ALL ON FUNCTION public.save_daily_plan_atomic(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_daily_plan_atomic(jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.save_part_plan_atomic(date, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_part_plan_atomic(date, text, text, text) TO authenticated;

-- ============================================================================
-- 5. RLS（Row Level Security）有効化 & ポリシー定義
-- ============================================================================

ALTER TABLE public.absences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.advisor_internal_memos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.advisor_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_meta ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_secrets ENABLE ROW LEVEL SECURITY; -- 意図的にポリシーなし（RPC / service_role のみ参照）
ALTER TABLE public.choir_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exercise_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exercises ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.memos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.repertoire_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.song_attributes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.songs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voice_library_items ENABLE ROW LEVEL SECURITY;

-- absences
DROP POLICY IF EXISTS absences_select_all_members ON public.absences;
CREATE POLICY absences_select_all_members ON public.absences FOR SELECT TO authenticated
  USING (public.is_approved_member());

DROP POLICY IF EXISTS absences_insert_member ON public.absences;
CREATE POLICY absences_insert_member ON public.absences FOR INSERT TO authenticated
  WITH CHECK (public.is_approved_member());

DROP POLICY IF EXISTS absences_update_owner_or_leader ON public.absences;
CREATE POLICY absences_update_owner_or_leader ON public.absences FOR UPDATE TO authenticated
  USING (public.is_approved_member() AND ((member_id = (SELECT auth.uid())) OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text])))
  WITH CHECK (public.is_approved_member() AND ((member_id = (SELECT auth.uid())) OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text])));

DROP POLICY IF EXISTS absences_delete_owner_or_leader ON public.absences;
CREATE POLICY absences_delete_owner_or_leader ON public.absences FOR DELETE TO authenticated
  USING (public.is_approved_member() AND ((member_id = (SELECT auth.uid())) OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text])));

-- advisor_internal_memos
DROP POLICY IF EXISTS advisor_internal_memos_advisor_only ON public.advisor_internal_memos;
CREATE POLICY advisor_internal_memos_advisor_only ON public.advisor_internal_memos FOR ALL TO authenticated
  USING (public.is_advisor())
  WITH CHECK (public.is_advisor());

-- advisor_messages
DROP POLICY IF EXISTS advisor_messages_select_strict ON public.advisor_messages;
CREATE POLICY advisor_messages_select_strict ON public.advisor_messages FOR SELECT TO authenticated
  USING (public.is_approved_member() AND ((author_id = (SELECT auth.uid())) OR public.is_advisor()));

DROP POLICY IF EXISTS advisor_messages_insert_member ON public.advisor_messages;
CREATE POLICY advisor_messages_insert_member ON public.advisor_messages FOR INSERT TO authenticated
  WITH CHECK (public.is_approved_member() AND (author_id = (SELECT auth.uid())));

DROP POLICY IF EXISTS advisor_messages_update_advisor ON public.advisor_messages;
CREATE POLICY advisor_messages_update_advisor ON public.advisor_messages FOR UPDATE TO authenticated
  USING (public.is_advisor())
  WITH CHECK (public.is_advisor());

-- app_meta
DROP POLICY IF EXISTS app_meta_select ON public.app_meta;
CREATE POLICY app_meta_select ON public.app_meta FOR SELECT TO authenticated
  USING (public.is_approved_member());

DROP POLICY IF EXISTS app_meta_select_anon_cohorts ON public.app_meta;
CREATE POLICY app_meta_select_anon_cohorts ON public.app_meta FOR SELECT TO anon
  USING (key = 'cohorts'::text);

DROP POLICY IF EXISTS app_meta_write_advisor ON public.app_meta;
DROP POLICY IF EXISTS app_meta_write_song_attrs_leaders ON public.app_meta;
DROP POLICY IF EXISTS app_meta_write_staff ON public.app_meta;
DROP POLICY IF EXISTS app_meta_write_voice_library_ex ON public.app_meta;
DROP POLICY IF EXISTS app_meta_insert ON public.app_meta;
DROP POLICY IF EXISTS app_meta_update ON public.app_meta;
DROP POLICY IF EXISTS app_meta_delete ON public.app_meta;

CREATE POLICY app_meta_insert ON public.app_meta FOR INSERT TO authenticated
  WITH CHECK (
    public.is_advisor()
    OR ((key = 'song_attrs'::text) AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks()))
    OR ((key = 'admin_task_templates'::text) AND public.can_manage_admin_tasks())
    OR ((key = ANY (ARRAY['events'::text, 'song_database'::text, 'song_attrs'::text, 'voice_library'::text])) AND public.is_advisor_or_external_staff())
    OR ((key = 'voice_library'::text) AND public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
  );

CREATE POLICY app_meta_update ON public.app_meta FOR UPDATE TO authenticated
  USING (
    public.is_advisor()
    OR ((key = 'song_attrs'::text) AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks()))
    OR ((key = 'admin_task_templates'::text) AND public.can_manage_admin_tasks())
    OR ((key = ANY (ARRAY['events'::text, 'song_database'::text, 'song_attrs'::text, 'voice_library'::text])) AND public.is_advisor_or_external_staff())
    OR ((key = 'voice_library'::text) AND public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
  )
  WITH CHECK (
    public.is_advisor()
    OR ((key = 'song_attrs'::text) AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks()))
    OR ((key = 'admin_task_templates'::text) AND public.can_manage_admin_tasks())
    OR ((key = ANY (ARRAY['events'::text, 'song_database'::text, 'song_attrs'::text, 'voice_library'::text])) AND public.is_advisor_or_external_staff())
    OR ((key = 'voice_library'::text) AND public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
  );

CREATE POLICY app_meta_delete ON public.app_meta FOR DELETE TO authenticated
  USING (
    public.is_advisor()
    OR ((key = 'song_attrs'::text) AND (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks()))
    OR ((key = 'admin_task_templates'::text) AND public.can_manage_admin_tasks())
    OR ((key = ANY (ARRAY['events'::text, 'song_database'::text, 'song_attrs'::text, 'voice_library'::text])) AND public.is_advisor_or_external_staff())
    OR ((key = 'voice_library'::text) AND public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
  );

-- choir_events
DROP POLICY IF EXISTS choir_events_select ON public.choir_events;
CREATE POLICY choir_events_select ON public.choir_events FOR SELECT TO authenticated
  USING (public.is_approved_member());

DROP POLICY IF EXISTS choir_events_insert ON public.choir_events;
CREATE POLICY choir_events_insert ON public.choir_events FOR INSERT TO authenticated
  WITH CHECK (public.has_role(ARRAY['advisor'::text, 'trainer'::text, 'accompanist'::text]));

DROP POLICY IF EXISTS choir_events_update ON public.choir_events;
CREATE POLICY choir_events_update ON public.choir_events FOR UPDATE TO authenticated
  USING (public.has_role(ARRAY['advisor'::text, 'trainer'::text, 'accompanist'::text]))
  WITH CHECK (public.has_role(ARRAY['advisor'::text, 'trainer'::text, 'accompanist'::text]));

DROP POLICY IF EXISTS choir_events_delete ON public.choir_events;
CREATE POLICY choir_events_delete ON public.choir_events FOR DELETE TO authenticated
  USING (public.has_role(ARRAY['advisor'::text, 'trainer'::text, 'accompanist'::text]));

-- daily_plans
DROP POLICY IF EXISTS daily_plans_select ON public.daily_plans;
CREATE POLICY daily_plans_select ON public.daily_plans FOR SELECT TO authenticated
  USING (public.is_approved_member());

DROP POLICY IF EXISTS daily_plans_write_leaders ON public.daily_plans;
DROP POLICY IF EXISTS daily_plans_insert ON public.daily_plans;
DROP POLICY IF EXISTS daily_plans_update ON public.daily_plans;
DROP POLICY IF EXISTS daily_plans_delete ON public.daily_plans;
CREATE POLICY daily_plans_insert ON public.daily_plans FOR INSERT TO authenticated
  WITH CHECK (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks());
CREATE POLICY daily_plans_update ON public.daily_plans FOR UPDATE TO authenticated
  USING (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks())
  WITH CHECK (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks());
CREATE POLICY daily_plans_delete ON public.daily_plans FOR DELETE TO authenticated
  USING (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]) OR public.can_manage_admin_tasks());

-- exercise_catalog
DROP POLICY IF EXISTS exercise_catalog_select ON public.exercise_catalog;
CREATE POLICY exercise_catalog_select ON public.exercise_catalog FOR SELECT TO authenticated
  USING (public.is_approved_member());

DROP POLICY IF EXISTS exercise_catalog_write_ex ON public.exercise_catalog;
DROP POLICY IF EXISTS exercise_catalog_insert ON public.exercise_catalog;
DROP POLICY IF EXISTS exercise_catalog_update ON public.exercise_catalog;
DROP POLICY IF EXISTS exercise_catalog_delete ON public.exercise_catalog;
CREATE POLICY exercise_catalog_insert ON public.exercise_catalog FOR INSERT TO authenticated
  WITH CHECK (public.has_role(ARRAY['exercise'::text, 'conductor'::text]));
CREATE POLICY exercise_catalog_update ON public.exercise_catalog FOR UPDATE TO authenticated
  USING (public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
  WITH CHECK (public.has_role(ARRAY['exercise'::text, 'conductor'::text]));
CREATE POLICY exercise_catalog_delete ON public.exercise_catalog FOR DELETE TO authenticated
  USING (public.has_role(ARRAY['exercise'::text, 'conductor'::text]));

-- exercises
DROP POLICY IF EXISTS exercises_select ON public.exercises;
CREATE POLICY exercises_select ON public.exercises FOR SELECT TO authenticated
  USING (public.is_approved_member());

DROP POLICY IF EXISTS exercises_write_ex ON public.exercises;
DROP POLICY IF EXISTS exercises_insert ON public.exercises;
DROP POLICY IF EXISTS exercises_update ON public.exercises;
DROP POLICY IF EXISTS exercises_delete ON public.exercises;
CREATE POLICY exercises_insert ON public.exercises FOR INSERT TO authenticated
  WITH CHECK (public.has_role(ARRAY['exercise'::text, 'conductor'::text]));
CREATE POLICY exercises_update ON public.exercises FOR UPDATE TO authenticated
  USING (public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
  WITH CHECK (public.has_role(ARRAY['exercise'::text, 'conductor'::text]));
CREATE POLICY exercises_delete ON public.exercises FOR DELETE TO authenticated
  USING (public.has_role(ARRAY['exercise'::text, 'conductor'::text]));

-- memos
DROP POLICY IF EXISTS memos_select_privacy ON public.memos;
CREATE POLICY memos_select_privacy ON public.memos FOR SELECT TO authenticated
  USING (public.is_approved_member() AND ((scope <> 'personal'::text) OR (author_id = (SELECT auth.uid())) OR public.is_advisor()));

DROP POLICY IF EXISTS memos_insert_member ON public.memos;
CREATE POLICY memos_insert_member ON public.memos FOR INSERT TO authenticated
  WITH CHECK (public.is_approved_member() AND ((author_id = (SELECT auth.uid())) OR (author_id IS NULL)));

DROP POLICY IF EXISTS memos_update_owner_or_leader ON public.memos;
CREATE POLICY memos_update_owner_or_leader ON public.memos FOR UPDATE TO authenticated
  USING (public.is_approved_member() AND ((author_id = (SELECT auth.uid())) OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text])));

DROP POLICY IF EXISTS memos_delete_owner_or_advisor ON public.memos;
CREATE POLICY memos_delete_owner_or_advisor ON public.memos FOR DELETE TO authenticated
  USING (public.is_approved_member() AND ((author_id = (SELECT auth.uid())) OR public.is_advisor()));

-- notifications
DROP POLICY IF EXISTS notifications_select ON public.notifications;
CREATE POLICY notifications_select ON public.notifications FOR SELECT TO authenticated
  USING (public.is_approved_member() AND (
    (target_role = 'all'::text)
    OR (target_user_id = (SELECT auth.uid()))
    OR public.is_advisor()
    OR (public.my_profile_role() = target_role)
  ));

DROP POLICY IF EXISTS notifications_insert ON public.notifications;
CREATE POLICY notifications_insert ON public.notifications FOR INSERT TO authenticated
  WITH CHECK (public.is_approved_member());

DROP POLICY IF EXISTS notifications_update_read ON public.notifications;
CREATE POLICY notifications_update_read ON public.notifications FOR UPDATE TO authenticated
  USING (public.is_approved_member() AND (
    (target_role = 'all'::text)
    OR (target_user_id = (SELECT auth.uid()))
    OR public.is_advisor()
    OR (public.my_profile_role() = target_role)
  ))
  WITH CHECK (public.is_approved_member() AND (
    (target_role = 'all'::text)
    OR (target_user_id = (SELECT auth.uid()))
    OR public.is_advisor()
    OR (public.my_profile_role() = target_role)
  ));

-- profiles
DROP POLICY IF EXISTS profiles_select_approved_members ON public.profiles;
CREATE POLICY profiles_select_approved_members ON public.profiles FOR SELECT TO authenticated
  USING ((id = (SELECT auth.uid())) OR public.is_approved_member());

DROP POLICY IF EXISTS profiles_update_self_or_leader ON public.profiles;
CREATE POLICY profiles_update_self_or_leader ON public.profiles FOR UPDATE TO authenticated
  USING (
    ((id = (SELECT auth.uid())) AND (is_approved = true))
    OR public.is_advisor()
    OR ((role <> ALL (ARRAY['advisor'::text, 'trainer'::text])) AND (public.my_profile_role() = 'conductor'::text))
  )
  WITH CHECK (
    (is_approved = true)
    AND ((role <> 'advisor'::text) OR public.is_advisor())
    AND ((role <> 'trainer'::text) OR public.is_advisor() OR ((id = (SELECT auth.uid())) AND (public.my_profile_role() = 'trainer'::text)))
    AND ((role <> 'accompanist'::text) OR public.is_advisor() OR (public.my_profile_role() = ANY (ARRAY['conductor'::text, 'accompanist'::text])))
    AND (
      public.is_advisor()
      OR (public.my_profile_role() = 'conductor'::text)
      OR (
        COALESCE(sub_roles, '[]'::jsonb) = COALESCE(public.my_profile_sub_roles(), '[]'::jsonb)
        AND COALESCE(member_status, 'active'::text) = COALESCE(public.my_profile_member_status(), 'active'::text)
      )
    )
  );

-- repertoire_items
DROP POLICY IF EXISTS repertoire_items_select ON public.repertoire_items;
CREATE POLICY repertoire_items_select ON public.repertoire_items FOR SELECT TO authenticated
  USING (public.is_approved_member());

DROP POLICY IF EXISTS repertoire_items_insert ON public.repertoire_items;
CREATE POLICY repertoire_items_insert ON public.repertoire_items FOR INSERT TO authenticated
  WITH CHECK (public.has_role(ARRAY['advisor'::text, 'trainer'::text, 'accompanist'::text]));

DROP POLICY IF EXISTS repertoire_items_update ON public.repertoire_items;
CREATE POLICY repertoire_items_update ON public.repertoire_items FOR UPDATE TO authenticated
  USING (public.has_role(ARRAY['advisor'::text, 'trainer'::text, 'accompanist'::text]))
  WITH CHECK (public.has_role(ARRAY['advisor'::text, 'trainer'::text, 'accompanist'::text]));

DROP POLICY IF EXISTS repertoire_items_delete ON public.repertoire_items;
CREATE POLICY repertoire_items_delete ON public.repertoire_items FOR DELETE TO authenticated
  USING (public.has_role(ARRAY['advisor'::text, 'trainer'::text, 'accompanist'::text]));

-- song_attributes
DROP POLICY IF EXISTS song_attributes_select ON public.song_attributes;
CREATE POLICY song_attributes_select ON public.song_attributes FOR SELECT TO authenticated
  USING (public.is_approved_member());

DROP POLICY IF EXISTS song_attributes_insert ON public.song_attributes;
CREATE POLICY song_attributes_insert ON public.song_attributes FOR INSERT TO authenticated
  WITH CHECK (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]));

DROP POLICY IF EXISTS song_attributes_update ON public.song_attributes;
CREATE POLICY song_attributes_update ON public.song_attributes FOR UPDATE TO authenticated
  USING (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]))
  WITH CHECK (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]));

DROP POLICY IF EXISTS song_attributes_delete ON public.song_attributes;
CREATE POLICY song_attributes_delete ON public.song_attributes FOR DELETE TO authenticated
  USING (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]));

-- songs
DROP POLICY IF EXISTS songs_select ON public.songs;
CREATE POLICY songs_select ON public.songs FOR SELECT TO authenticated
  USING (public.is_approved_member());

DROP POLICY IF EXISTS songs_write_leaders ON public.songs;
DROP POLICY IF EXISTS songs_insert ON public.songs;
DROP POLICY IF EXISTS songs_update ON public.songs;
DROP POLICY IF EXISTS songs_delete ON public.songs;
CREATE POLICY songs_insert ON public.songs FOR INSERT TO authenticated
  WITH CHECK (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]));
CREATE POLICY songs_update ON public.songs FOR UPDATE TO authenticated
  USING (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]))
  WITH CHECK (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]));
CREATE POLICY songs_delete ON public.songs FOR DELETE TO authenticated
  USING (public.has_role(ARRAY['conductor'::text, 'partLeader'::text]));

-- voice_library_items
DROP POLICY IF EXISTS voice_library_items_select ON public.voice_library_items;
CREATE POLICY voice_library_items_select ON public.voice_library_items FOR SELECT TO authenticated
  USING (public.is_approved_member());

DROP POLICY IF EXISTS voice_library_items_insert ON public.voice_library_items;
CREATE POLICY voice_library_items_insert ON public.voice_library_items FOR INSERT TO authenticated
  WITH CHECK (public.has_role(ARRAY['exercise'::text, 'conductor'::text]));

DROP POLICY IF EXISTS voice_library_items_update ON public.voice_library_items;
CREATE POLICY voice_library_items_update ON public.voice_library_items FOR UPDATE TO authenticated
  USING (public.has_role(ARRAY['exercise'::text, 'conductor'::text]))
  WITH CHECK (public.has_role(ARRAY['exercise'::text, 'conductor'::text]));

DROP POLICY IF EXISTS voice_library_items_delete ON public.voice_library_items;
CREATE POLICY voice_library_items_delete ON public.voice_library_items FOR DELETE TO authenticated
  USING (public.has_role(ARRAY['exercise'::text, 'conductor'::text]));

-- ============================================================================
-- 6. Supabase Realtime Publication（11テーブル）
-- ============================================================================

DO $$
DECLARE
  v_tbl text;
  v_tables text[] := ARRAY[
    'absences',
    'advisor_messages',
    'choir_events',
    'daily_plans',
    'exercises',
    'memos',
    'profiles',
    'repertoire_items',
    'song_attributes',
    'songs',
    'voice_library_items'
  ];
BEGIN
  FOREACH v_tbl IN ARRAY v_tables LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = v_tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tbl);
    END IF;
  END LOOP;
END $$;

-- ============================================================================
-- 7. Storage バケットについて
-- ============================================================================
-- 現行 ChoirLog は Supabase Storage を使用していません（録音データは Google Drive GAS
-- 連携＋端末ローカル／IndexedDB保存で運用しています）。Storage バケット作成は不要です。

-- ============================================================================
-- 8. 初期設定（合言葉・期リスト）
-- ⚠️ 実行前に以下の初期合言葉を任意の値へ書き換えるか、顧問登録後にアプリ内の
--    「🔑 合言葉管理」モーダルから必ず変更してください。
-- ============================================================================

-- ⚠️ 初期合言葉（member_passcode / staff_passcode / advisor_passcode）はセキュリティのため
--    本ファイルには含めていません。初期構築後にリポジトリ外の手動SQLまたは顧問登録後の
--    「🔑 合言葉管理」モーダル（manage_passcodes_for_advisor）から必ず設定してください。
-- 例（任意の強固な値へ置換して手動実行）:
-- INSERT INTO public.app_secrets (key, value) VALUES
--   ('member_passcode',  '<CHANGE_ME_MEMBER>'),
--   ('staff_passcode',   '<CHANGE_ME_STAFF>'),
--   ('advisor_passcode', '<CHANGE_ME_ADVISOR>')
-- ON CONFLICT (key) DO NOTHING;

INSERT INTO public.app_meta (key, value) VALUES
  ('cohorts', '[7, 8, 9, 10]'::jsonb),
  ('gemini_ai_configured', 'false'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- service_role 権限（新規プロジェクトで未付与のため Edge Function が profiles/app_secrets を読めない問題への対策）
grant usage on schema public to service_role;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables    to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant all on functions to service_role;


-- anon / authenticated 権限（新規プロジェクトで未付与のため部員の直接書き込みが permission denied になる問題への対策）
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke all on public.app_secrets from anon, authenticated;
grant select on public.app_meta to anon;
REVOKE ALL ON FUNCTION public.is_approved_member() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_approved_member() TO authenticated;
REVOKE ALL ON FUNCTION public.is_advisor() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_advisor() TO authenticated;
REVOKE ALL ON FUNCTION public.has_role(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(text[]) TO authenticated;
REVOKE ALL ON FUNCTION public.my_profile_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_profile_role() TO authenticated;
REVOKE ALL ON FUNCTION public.my_profile_sub_roles() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_profile_sub_roles() TO authenticated;
REVOKE ALL ON FUNCTION public.my_profile_member_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_profile_member_status() TO authenticated;

CREATE OR REPLACE FUNCTION public.update_my_song_parts(p_song_parts jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_next jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'ログインが必要です';
  END IF;
  IF p_song_parts IS NULL OR jsonb_typeof(p_song_parts) <> 'object' THEN
    RAISE EXCEPTION '担当パートデータの形式が不正です';
  END IF;

  UPDATE public.profiles
  SET song_parts = p_song_parts,
      updated_at = now()
  WHERE id = v_uid
    AND is_approved = true
  RETURNING song_parts INTO v_next;

  IF NOT FOUND THEN
    RAISE EXCEPTION '承認済みのプロフィールが見つかりません';
  END IF;

  RETURN v_next;
END;
$$;
REVOKE ALL ON FUNCTION public.update_my_song_parts(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_my_song_parts(jsonb) TO authenticated;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;

-- 2026-12-14 追加: 兼任役職(sub_roles)・事務タスク(admin_tasks)・過去ステージ履歴拡張
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS sub_roles jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE OR REPLACE FUNCTION public.has_sub_role(target_sub_roles text[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (SELECT auth.uid()) AND is_approved = TRUE
      AND jsonb_typeof(sub_roles) = 'array' AND sub_roles ?| target_sub_roles
  );
$function$;

REVOKE ALL ON FUNCTION public.has_sub_role(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_sub_role(text[]) TO authenticated;
REVOKE ALL ON FUNCTION public.can_manage_admin_tasks() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_admin_tasks() TO authenticated;

CREATE TABLE IF NOT EXISTS public.admin_tasks (
  id text PRIMARY KEY,
  title text NOT NULL,
  description text NOT NULL DEFAULT ''::text,
  category text NOT NULL DEFAULT ''::text,
  event_id text,
  fiscal_year integer NOT NULL DEFAULT EXTRACT(YEAR FROM CURRENT_DATE)::integer,
  due_date date,
  priority text NOT NULL DEFAULT 'normal'::text
    CONSTRAINT admin_tasks_priority_check CHECK (priority = ANY (ARRAY['high'::text, 'normal'::text, 'low'::text])),
  assignee_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  subtasks jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'open'::text
    CONSTRAINT admin_tasks_status_check CHECK (status = ANY (ARRAY['open'::text, 'done'::text, 'archived'::text])),
  completed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  completed_at timestamp with time zone,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_admin_tasks_status_due ON public.admin_tasks USING btree (status, due_date);
CREATE INDEX IF NOT EXISTS idx_admin_tasks_event_id ON public.admin_tasks USING btree (event_id);
CREATE INDEX IF NOT EXISTS idx_admin_tasks_fiscal_year ON public.admin_tasks USING btree (fiscal_year DESC);
ALTER TABLE public.admin_tasks ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.choir_events
  ADD COLUMN IF NOT EXISTS result text NOT NULL DEFAULT ''::text,
  ADD COLUMN IF NOT EXISTS conductor text NOT NULL DEFAULT ''::text,
  ADD COLUMN IF NOT EXISTS accompanist text NOT NULL DEFAULT ''::text,
  ADD COLUMN IF NOT EXISTS recording_url text NOT NULL DEFAULT ''::text,
  ADD COLUMN IF NOT EXISTS reflection text NOT NULL DEFAULT ''::text,
  ADD COLUMN IF NOT EXISTS manual_songs jsonb NOT NULL DEFAULT '[]'::jsonb;
