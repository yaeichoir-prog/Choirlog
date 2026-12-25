-- ============================================================================
-- ChoirLog v20.70: 親マイルストーン最大3枠 ＋ 小マイルストーン（parent_id）階層対応
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 備考: 再実行安全（IF NOT EXISTS / DO ブロック）。既存RLS（milestones_select / milestones_write）を継承。
-- ============================================================================

-- 1. milestones に親マイルストーン参照カラム parent_id を追加（親削除時は ON DELETE SET NULL で孤児化防止）
ALTER TABLE public.milestones
  ADD COLUMN IF NOT EXISTS parent_id uuid REFERENCES public.milestones(id) ON DELETE SET NULL;

-- 2. 自己参照防止制約（自分自身を親にできないようガード）
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'milestones_no_self_parent_chk'
      AND conrelid = 'public.milestones'::regclass
  ) THEN
    ALTER TABLE public.milestones
      ADD CONSTRAINT milestones_no_self_parent_chk
      CHECK (parent_id IS NULL OR parent_id <> id);
  END IF;
END $$;

-- 3. 親子検索・曲別階層取得用インデックス（FK列インデックス）
CREATE INDEX IF NOT EXISTS milestones_parent_idx
  ON public.milestones (parent_id)
  WHERE parent_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS milestones_song_parent_status_idx
  ON public.milestones (song_id, parent_id, status);

-- PostgREST スキーマキャッシュ再読込
NOTIFY pgrst, 'reload schema';
