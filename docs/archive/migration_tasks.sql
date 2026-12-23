-- ChoirLog: 自動課題化 + マイルストーンのテーブル化（songs.milestones JSON から移行）
-- Supabase SQL Editor で実行（再実行可）
-- 注: memos.id / songs.id は text のため、song_id / source_post_ids は text 系で定義

-- 1. memos 拡張
ALTER TABLE public.memos ADD COLUMN IF NOT EXISTS is_processed_to_task boolean NOT NULL DEFAULT false;
ALTER TABLE public.memos ADD COLUMN IF NOT EXISTS processed_at timestamptz;
CREATE INDEX IF NOT EXISTS memos_unprocessed_idx ON public.memos (created_at) WHERE is_processed_to_task = false;

-- 2. milestones
CREATE TABLE IF NOT EXISTS public.milestones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  song_id text REFERENCES public.songs(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  due_date date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'archived')),
  completed_at timestamptz,
  linked_issues jsonb NOT NULL DEFAULT '[]'::jsonb,
  legacy_id text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS milestones_song_idx ON public.milestones (song_id);
CREATE UNIQUE INDEX IF NOT EXISTS milestones_legacy_uidx ON public.milestones (song_id, legacy_id) WHERE legacy_id IS NOT NULL;

-- 3. tasks
CREATE TABLE IF NOT EXISTS public.tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  song_id text REFERENCES public.songs(id) ON DELETE CASCADE,
  milestone_id uuid REFERENCES public.milestones(id) ON DELETE SET NULL,
  title text NOT NULL,
  detail text,
  measure text,
  measure_sort integer NOT NULL DEFAULT 9999,
  tags text[] NOT NULL DEFAULT '{}',
  source_post_ids text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
  created_by_mode text NOT NULL DEFAULT 'manual' CHECK (created_by_mode IN ('manual', 'cron')),
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tasks_song_idx ON public.tasks (song_id, status);
CREATE INDEX IF NOT EXISTS tasks_milestone_idx ON public.tasks (milestone_id);

-- 4. app_locks（service_role のみ操作。RLS有効・ポリシーなし）
CREATE TABLE IF NOT EXISTS public.app_locks (
  lock_key text PRIMARY KEY,
  locked_at timestamptz,
  locked_by text
);
INSERT INTO public.app_locks (lock_key) VALUES ('consolidate_tasks') ON CONFLICT DO NOTHING;
ALTER TABLE public.app_locks ENABLE ROW LEVEL SECURITY;

-- 5. RLS（閲覧=承認済み全員 / 変更=曲・マイルストーン編集権限者 songs_write_leaders と同等+顧問・トレーナー・伴奏）
ALTER TABLE public.milestones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS milestones_select ON public.milestones;
DROP POLICY IF EXISTS milestones_write ON public.milestones;
CREATE POLICY milestones_select ON public.milestones FOR SELECT TO authenticated USING (public.is_approved_member());
CREATE POLICY milestones_write ON public.milestones FOR ALL TO authenticated
  USING (public.is_approved_member() AND (public.is_advisor() OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'trainer'::text, 'accompanist'::text])))
  WITH CHECK (public.is_approved_member() AND (public.is_advisor() OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'trainer'::text, 'accompanist'::text])));

DROP POLICY IF EXISTS tasks_select ON public.tasks;
DROP POLICY IF EXISTS tasks_write ON public.tasks;
CREATE POLICY tasks_select ON public.tasks FOR SELECT TO authenticated USING (public.is_approved_member());
CREATE POLICY tasks_write ON public.tasks FOR ALL TO authenticated
  USING (public.is_approved_member() AND (public.is_advisor() OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'trainer'::text, 'accompanist'::text])))
  WITH CHECK (public.is_approved_member() AND (public.is_advisor() OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text, 'trainer'::text, 'accompanist'::text])));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.milestones, public.tasks TO authenticated;
GRANT ALL ON public.milestones, public.tasks, public.app_locks TO service_role;

-- 6. 既存 songs.milestones(JSON) を milestones テーブルへ移行（再実行しても重複しない）
INSERT INTO public.milestones (song_id, title, due_date, status, completed_at, linked_issues, legacy_id)
SELECT s.id,
       COALESCE(NULLIF(e->>'label', ''), '(無題)'),
       NULLIF(e->>'due', '')::date,
       CASE WHEN COALESCE((e->>'done')::boolean, false) THEN 'completed' ELSE 'active' END,
       NULLIF(e->>'done_at', '')::timestamptz,
       COALESCE(e->'linkedIssues', '[]'::jsonb),
       COALESCE(e->>'id', md5(e::text))
FROM public.songs s, jsonb_array_elements(s.milestones) e
WHERE jsonb_typeof(s.milestones) = 'array'
ON CONFLICT (song_id, legacy_id) WHERE legacy_id IS NOT NULL DO NOTHING;

-- 7. Realtime
DO $$
DECLARE v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY['milestones', 'tasks'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = v_tbl) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tbl);
    END IF;
  END LOOP;
END $$;
