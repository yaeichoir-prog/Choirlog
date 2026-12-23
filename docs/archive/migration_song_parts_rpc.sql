-- ChoirLog: 曲別担当パート更新用 RPC（生徒のRLS/更新権限エラー対策）
-- Supabase SQL Editor で実行（再実行可）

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
