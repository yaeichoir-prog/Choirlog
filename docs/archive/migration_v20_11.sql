-- ChoirLog v20.11: 本番予定表ファイルの安全削除RPC ＆ Instagramリンク保存RPC
-- Supabase SQL Editor で実行（再実行可）

-- 1. 本番予定表ファイルの安全削除RPC（アップロード本人 または 顧問・講師・伴奏者・部長・副部長）
CREATE OR REPLACE FUNCTION public.remove_event_schedule_file(
  p_event_id text,
  p_file_id text DEFAULT '',
  p_file_url text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_nick text := '';
  v_role text := '';
  v_sub_roles jsonb := '[]'::jsonb;
  v_is_manager boolean := false;
  v_files jsonb;
  v_target jsonb;
  v_next jsonb := '[]'::jsonb;
  v_elem jsonb;
  v_matched boolean := false;
BEGIN
  IF v_uid IS NULL OR NOT public.is_approved_member() THEN
    RAISE EXCEPTION 'not allowed';
  END IF;
  IF p_event_id IS NULL OR btrim(p_event_id) = '' THEN
    RAISE EXCEPTION 'invalid event_id';
  END IF;
  IF COALESCE(btrim(p_file_id), '') = '' AND COALESCE(btrim(p_file_url), '') = '' THEN
    RAISE EXCEPTION 'file identifier required';
  END IF;

  SELECT COALESCE(nickname, ''), COALESCE(role, ''), COALESCE(sub_roles, '[]'::jsonb)
    INTO v_nick, v_role, v_sub_roles
  FROM public.profiles
  WHERE id = v_uid;

  v_is_manager := (
    v_role IN ('advisor', 'trainer', 'accompanist')
    OR (v_sub_roles ? 'president')
    OR (v_sub_roles ? 'vicePresident')
  );

  SELECT COALESCE(schedule_files, '[]'::jsonb)
    INTO v_files
  FROM public.choir_events
  WHERE id = p_event_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'event not found';
  END IF;

  FOR v_elem IN SELECT value FROM jsonb_array_elements(v_files)
  LOOP
    IF NOT v_matched AND (
      (COALESCE(btrim(p_file_id), '') <> '' AND COALESCE(v_elem->>'id', '') = p_file_id)
      OR (COALESCE(btrim(p_file_url), '') <> '' AND COALESCE(v_elem->>'url', '') = p_file_url)
    ) THEN
      v_target := v_elem;
      v_matched := true;
    ELSE
      v_next := v_next || jsonb_build_array(v_elem);
    END IF;
  END LOOP;

  IF NOT v_matched THEN
    RETURN v_files;
  END IF;

  IF NOT v_is_manager THEN
    IF NOT (
      COALESCE(v_target->>'uploadedByUid', '') = v_uid::text
      OR (
        COALESCE(v_target->>'uploadedByUid', '') = ''
        AND v_nick <> ''
        AND COALESCE(v_target->>'uploadedBy', '') = v_nick
      )
    ) THEN
      RAISE EXCEPTION 'permission denied';
    END IF;
  END IF;

  UPDATE public.choir_events
  SET schedule_files = v_next,
      updated_at = now()
  WHERE id = p_event_id;

  RETURN v_next;
END;
$function$;

REVOKE ALL ON FUNCTION public.remove_event_schedule_file(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.remove_event_schedule_file(text, text, text) TO authenticated;

-- 2. Instagramリンク保存RPC（顧問・講師・伴奏者・学指揮・部長・副部長）
CREATE OR REPLACE FUNCTION public.save_instagram_url(p_url text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := '';
  v_sub_roles jsonb := '[]'::jsonb;
  v_clean text := btrim(COALESCE(p_url, ''));
BEGIN
  IF v_uid IS NULL OR NOT public.is_approved_member() THEN
    RAISE EXCEPTION 'not allowed';
  END IF;

  SELECT COALESCE(role, ''), COALESCE(sub_roles, '[]'::jsonb)
    INTO v_role, v_sub_roles
  FROM public.profiles
  WHERE id = v_uid;

  IF NOT (
    v_role IN ('advisor', 'trainer', 'accompanist', 'conductor')
    OR (v_sub_roles ? 'president')
    OR (v_sub_roles ? 'vicePresident')
  ) THEN
    RAISE EXCEPTION 'permission denied';
  END IF;

  IF v_clean <> '' AND v_clean !~* '^https?://' THEN
    RAISE EXCEPTION 'invalid url';
  END IF;

  INSERT INTO public.app_meta (key, value, updated_at)
  VALUES ('instagram_url', to_jsonb(v_clean), now())
  ON CONFLICT (key) DO UPDATE
    SET value = EXCLUDED.value,
        updated_at = EXCLUDED.updated_at;

  RETURN v_clean;
END;
$function$;

REVOKE ALL ON FUNCTION public.save_instagram_url(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_instagram_url(text) TO authenticated;

-- 3. PostgREST スキーマキャッシュ即時再読込
NOTIFY pgrst, 'reload schema';
