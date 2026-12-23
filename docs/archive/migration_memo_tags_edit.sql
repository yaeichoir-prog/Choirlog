-- ChoirLog: つぶやきの観点タグ列追加 + 編集権限（投稿者・顧問・指揮・パートリーダー）
-- Supabase SQL Editor で実行（再実行可）

ALTER TABLE public.memos ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}'::text[];

DROP POLICY IF EXISTS memos_update_owner_or_leader ON public.memos;
CREATE POLICY memos_update_owner_or_leader ON public.memos FOR UPDATE TO authenticated
  USING (public.is_approved_member() AND (
    (author_id = (SELECT auth.uid()))
    OR public.is_advisor()
    OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text])
  ))
  WITH CHECK (public.is_approved_member() AND (
    (author_id = (SELECT auth.uid()))
    OR public.is_advisor()
    OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text])
  ));
