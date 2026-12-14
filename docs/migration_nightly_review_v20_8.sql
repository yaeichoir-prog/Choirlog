-- ChoirLog v20.8: 30分毎AI分類バッチ停止 ＋ 深夜3時バッチのマイルストーン提案下書きテーブル
-- Supabase SQL Editor で実行（再実行可）

-- 1. 30分毎の pg_cron ジョブ（choirlog-classify-goals）を停止
DO $$
BEGIN
  PERFORM cron.unschedule('choirlog-classify-goals');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

-- 2. 深夜AIバッチが生成する曲ごとのマイルストーン提案下書き
CREATE TABLE IF NOT EXISTS public.milestone_drafts (
  song_id text PRIMARY KEY REFERENCES public.songs(id) ON DELETE CASCADE,
  proposals jsonb NOT NULL DEFAULT '[]'::jsonb,
  progress_summary text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'applied', 'dismissed')),
  source_task_count integer NOT NULL DEFAULT 0,
  generated_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS milestone_drafts_pending_idx
  ON public.milestone_drafts (status, generated_at DESC)
  WHERE status = 'pending';

-- 3. RLS（閲覧=承認済み全員 / 変更=tasks・milestonesと同一権限）
ALTER TABLE public.milestone_drafts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS milestone_drafts_select ON public.milestone_drafts;
DROP POLICY IF EXISTS milestone_drafts_write ON public.milestone_drafts;

CREATE POLICY milestone_drafts_select ON public.milestone_drafts
  FOR SELECT TO authenticated
  USING (public.is_approved_member());

CREATE POLICY milestone_drafts_write ON public.milestone_drafts
  FOR ALL TO authenticated
  USING (
    public.is_approved_member()
    AND (
      public.is_advisor()
      OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'trainer'::text, 'accompanist'::text])
    )
  )
  WITH CHECK (
    public.is_approved_member()
    AND (
      public.is_advisor()
      OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'trainer'::text, 'accompanist'::text])
    )
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.milestone_drafts TO authenticated;
GRANT ALL ON public.milestone_drafts TO service_role;

-- 4. Realtime 追加
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'milestone_drafts'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.milestone_drafts;
  END IF;
END $$;
