-- ChoirLog: つぶやきの目標言い換え・自動グループ（マイルストーン）列
-- Supabase SQL Editor で実行（再実行可）
ALTER TABLE public.memos ADD COLUMN IF NOT EXISTS goal_text text NOT NULL DEFAULT ''::text;
ALTER TABLE public.memos ADD COLUMN IF NOT EXISTS milestone_group text NOT NULL DEFAULT ''::text;
ALTER TABLE public.memos ADD COLUMN IF NOT EXISTS analyzed_at timestamptz;
CREATE INDEX IF NOT EXISTS idx_memos_song_group ON public.memos USING btree (song_id, milestone_group);
