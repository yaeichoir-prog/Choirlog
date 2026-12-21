-- ============================================================================
-- ChoirLog Migration v20.35 (緊急修正): memos.event_id / event_tag 追加 ＆ RLS・キャッシュ更新
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-21（再実行・冪等実行可能）
-- 内容:
--   1. memos に event_id (text, nullable, FK -> choir_events.id ON DELETE SET NULL) と event_tag を追加
--   2. memos_kind_check ('event' 許可) / memos_scope_check ('advisor_only' 許可) を保証
--   3. event_id の部分インデックスを作成
--   4. memos の SELECT / INSERT / UPDATE / DELETE RLS を整合（全体/パート/個人/顧問のみ・大会記録対応）
--   5. PostgREST スキーマキャッシュを再読み込み（NOTIFY pgrst, 'reload schema'）
-- ============================================================================

-- 1. memos カラム追加（既存行の event_id は NULL のまま・非破壊）
ALTER TABLE public.memos
  ADD COLUMN IF NOT EXISTS event_id text REFERENCES public.choir_events(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS event_tag text NOT NULL DEFAULT ''::text;

-- 2. CHECK 制約を最新仕様へ整合
ALTER TABLE public.memos DROP CONSTRAINT IF EXISTS memos_kind_check;
ALTER TABLE public.memos
  ADD CONSTRAINT memos_kind_check
  CHECK (kind = ANY (ARRAY['song'::text, 'exercise'::text, 'event'::text]));

ALTER TABLE public.memos DROP CONSTRAINT IF EXISTS memos_scope_check;
ALTER TABLE public.memos
  ADD CONSTRAINT memos_scope_check
  CHECK (scope = ANY (ARRAY['all'::text, 'part'::text, 'personal'::text, 'exercise'::text, 'advisor_only'::text]));

-- 3. インデックス作成（本番詳細のタイムライン取得・絞り込み高速化）
CREATE INDEX IF NOT EXISTS memos_event_id_created_idx
  ON public.memos USING btree (event_id, created_at DESC)
  WHERE event_id IS NOT NULL;

-- 4. RLS ポリシー確認・整合（既存ポリシー仕様と完全一致）
ALTER TABLE public.memos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS memos_select_privacy ON public.memos;
CREATE POLICY memos_select_privacy ON public.memos
  FOR SELECT TO authenticated
  USING (
    public.is_approved_member()
    AND (
      (scope = 'advisor_only'::text AND public.is_advisor())
      OR (scope = 'personal'::text AND (author_id = (SELECT auth.uid()) OR public.is_advisor()))
      OR (scope <> ALL (ARRAY['personal'::text, 'advisor_only'::text]))
    )
  );

DROP POLICY IF EXISTS memos_insert_member ON public.memos;
CREATE POLICY memos_insert_member ON public.memos
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_approved_member()
    AND ((author_id = (SELECT auth.uid())) OR (author_id IS NULL))
    AND (scope <> 'advisor_only'::text OR public.is_advisor())
  );

DROP POLICY IF EXISTS memos_update_owner_or_leader ON public.memos;
CREATE POLICY memos_update_owner_or_leader ON public.memos
  FOR UPDATE TO authenticated
  USING (
    public.is_approved_member()
    AND (
      (
        (kind = 'event'::text OR event_id IS NOT NULL)
        AND ((author_id = (SELECT auth.uid())) OR public.is_advisor())
      )
      OR (
        kind <> 'event'::text
        AND event_id IS NULL
        AND scope <> 'advisor_only'::text
        AND (
          (author_id = (SELECT auth.uid()))
          OR public.is_advisor()
          OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text])
        )
      )
      OR (scope = 'advisor_only'::text AND public.is_advisor())
    )
  )
  WITH CHECK (
    public.is_approved_member()
    AND (scope <> 'advisor_only'::text OR public.is_advisor())
    AND (
      (
        (kind = 'event'::text OR event_id IS NOT NULL)
        AND ((author_id = (SELECT auth.uid())) OR public.is_advisor())
      )
      OR (
        kind <> 'event'::text
        AND event_id IS NULL
        AND scope <> 'advisor_only'::text
        AND (
          (author_id = (SELECT auth.uid()))
          OR public.is_advisor()
          OR public.has_role(ARRAY['conductor'::text, 'partLeader'::text])
        )
      )
      OR (scope = 'advisor_only'::text AND public.is_advisor())
    )
  );

DROP POLICY IF EXISTS memos_delete_owner_or_advisor ON public.memos;
CREATE POLICY memos_delete_owner_or_advisor ON public.memos
  FOR DELETE TO authenticated
  USING (
    public.is_approved_member()
    AND ((author_id = (SELECT auth.uid())) OR public.is_advisor())
  );

-- 5. PostgREST スキーマキャッシュ再読込
NOTIFY pgrst, 'reload schema';
