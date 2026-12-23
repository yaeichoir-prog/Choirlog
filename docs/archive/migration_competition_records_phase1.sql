-- ============================================================================
-- ChoirLog Migration: 大会記録本体 ＋ つぶやき連携（Phase 1）
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-21（前方互換・冪等実行可能）
-- 内容:
--   1. choir_events.series_key 追加（NULL許容）
--   2. memos.scope の advisor_only 対応とプライバシーRLS補強（非破壊）
--   3. 新規7テーブル作成:
--      - competition_records      (大会結果・順位・他校結果メモ・総括)
--      - competition_songs        (演奏曲・区分・指揮/伴奏メモ・楽曲DB連携)
--      - competition_judges       (審査員別点数・評価・講評文字起こし)
--      - competition_notes        (大会記録の直接メモ)
--      - competition_attachments  (大会記録・審査員講評・メモの添付メタ)
--      - post_event_links         (つぶやき⇔本番の結びつけ)
--      - post_attachments         (つぶやき添付PDF/画像メタ)
--   4. 親レコード連動の権限判定ヘルパー関数 ＋ 全テーブルRLS ＋ Realtime追加
--   5. 非公開Storageバケット competition-attachments ＋ storage.objects RLS
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. 既存テーブルの前方互換拡張（既存カラム・既存データは一切変更しない）
-- ----------------------------------------------------------------------------
ALTER TABLE public.choir_events
  ADD COLUMN IF NOT EXISTS series_key text;

CREATE INDEX IF NOT EXISTS idx_choir_events_series_key
  ON public.choir_events (series_key)
  WHERE series_key IS NOT NULL AND series_key <> ''::text;

-- memos.scope に advisor_only を許容（既存 v20.27 未適用環境にも対応）
ALTER TABLE public.memos DROP CONSTRAINT IF EXISTS memos_scope_check;
ALTER TABLE public.memos
  ADD CONSTRAINT memos_scope_check
  CHECK (scope = ANY (ARRAY['all'::text, 'part'::text, 'personal'::text, 'exercise'::text, 'advisor_only'::text]));

-- memos の SELECT RLS: advisor_only は顧問のみ、personal は本人または顧問のみ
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

-- memos の INSERT RLS: advisor_only の作成は顧問のみ
DROP POLICY IF EXISTS memos_insert_member ON public.memos;
CREATE POLICY memos_insert_member ON public.memos
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_approved_member()
    AND ((author_id = (SELECT auth.uid())) OR (author_id IS NULL))
    AND (scope <> 'advisor_only'::text OR public.is_advisor())
  );

-- ----------------------------------------------------------------------------
-- 2. 新規テーブル作成（主キー uuid / 既存テーブル参照は text）
-- ----------------------------------------------------------------------------

-- 2-1. competition_records（大会結果・順位・他校結果・取り組み総括）
CREATE TABLE IF NOT EXISTS public.competition_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id text NOT NULL REFERENCES public.choir_events(id) ON DELETE CASCADE,
  rank_num integer,
  rank_label text NOT NULL DEFAULT ''::text,
  award_label text NOT NULL DEFAULT ''::text,
  total_score numeric(6,2),
  max_score numeric(6,2),
  other_schools_memo text NOT NULL DEFAULT ''::text,
  summary text NOT NULL DEFAULT ''::text,
  visibility text NOT NULL DEFAULT 'all'::text
    CONSTRAINT competition_records_visibility_check CHECK (visibility = ANY (ARRAY['all'::text, 'advisor_only'::text])),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT competition_records_event_id_uniq UNIQUE (event_id)
);

CREATE INDEX IF NOT EXISTS idx_competition_records_event_id
  ON public.competition_records (event_id);

-- 2-2. competition_songs（演奏曲リスト：楽曲DB/現役曲連携 ＋ 未登録時の曲名保持）
CREATE TABLE IF NOT EXISTS public.competition_songs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id text NOT NULL REFERENCES public.choir_events(id) ON DELETE CASCADE,
  song_id text REFERENCES public.songs(id) ON DELETE SET NULL,
  repertoire_id text REFERENCES public.repertoire_items(id) ON DELETE SET NULL,
  song_title_snapshot text NOT NULL DEFAULT ''::text,
  composer_snapshot text NOT NULL DEFAULT ''::text,
  category_label text NOT NULL DEFAULT ''::text,
  conductor_note text NOT NULL DEFAULT ''::text,
  accompanist_note text NOT NULL DEFAULT ''::text,
  effort_note text NOT NULL DEFAULT ''::text,
  sort_order integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_competition_songs_event_order
  ON public.competition_songs (event_id, sort_order, created_at);
CREATE INDEX IF NOT EXISTS idx_competition_songs_repertoire_id
  ON public.competition_songs (repertoire_id)
  WHERE repertoire_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_competition_songs_song_id
  ON public.competition_songs (song_id)
  WHERE song_id IS NOT NULL;

-- 2-3. competition_judges（審査員ごとの点数・評価・講評文字起こし：既定 advisor_only）
CREATE TABLE IF NOT EXISTS public.competition_judges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id text NOT NULL REFERENCES public.choir_events(id) ON DELETE CASCADE,
  judge_name text NOT NULL DEFAULT ''::text,
  judge_role text NOT NULL DEFAULT ''::text,
  score numeric(6,2),
  max_score numeric(6,2),
  grade_label text NOT NULL DEFAULT ''::text,
  critique_text text NOT NULL DEFAULT ''::text,
  visibility text NOT NULL DEFAULT 'advisor_only'::text
    CONSTRAINT competition_judges_visibility_check CHECK (visibility = ANY (ARRAY['all'::text, 'advisor_only'::text])),
  sort_order integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_competition_judges_event_order
  ON public.competition_judges (event_id, sort_order, created_at);
CREATE INDEX IF NOT EXISTS idx_competition_judges_name
  ON public.competition_judges (judge_name);

-- 2-4. competition_notes（大会記録に直接投稿するメモ：全体公開 / 顧問のみ）
CREATE TABLE IF NOT EXISTS public.competition_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id text NOT NULL REFERENCES public.choir_events(id) ON DELETE CASCADE,
  category_tag text NOT NULL DEFAULT ''::text,
  body text NOT NULL DEFAULT ''::text,
  visibility text NOT NULL DEFAULT 'all'::text
    CONSTRAINT competition_notes_visibility_check CHECK (visibility = ANY (ARRAY['all'::text, 'advisor_only'::text])),
  author_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  author_name text NOT NULL DEFAULT ''::text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_competition_notes_event_created
  ON public.competition_notes (event_id, created_at DESC);

-- 2-5. competition_attachments（大会記録・審査員講評・大会メモの添付ファイルメタ）
CREATE TABLE IF NOT EXISTS public.competition_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id text NOT NULL REFERENCES public.choir_events(id) ON DELETE CASCADE,
  parent_type text NOT NULL
    CONSTRAINT competition_attachments_parent_type_check CHECK (parent_type = ANY (ARRAY['record'::text, 'judge'::text, 'note'::text])),
  parent_id uuid NOT NULL,
  storage_bucket text NOT NULL DEFAULT 'competition-attachments'::text,
  storage_path text NOT NULL UNIQUE,
  file_name text NOT NULL DEFAULT ''::text,
  mime_type text NOT NULL DEFAULT ''::text,
  file_size bigint NOT NULL DEFAULT 0
    CONSTRAINT competition_attachments_file_size_check CHECK (file_size >= 0 AND file_size <= 15728640),
  uploaded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_competition_attachments_parent
  ON public.competition_attachments (parent_type, parent_id, created_at);
CREATE INDEX IF NOT EXISTS idx_competition_attachments_event
  ON public.competition_attachments (event_id, created_at DESC);

-- 2-6. post_event_links（つぶやき ⇔ 本番・大会の結びつけ）
CREATE TABLE IF NOT EXISTS public.post_event_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  memo_id text NOT NULL REFERENCES public.memos(id) ON DELETE CASCADE,
  event_id text NOT NULL REFERENCES public.choir_events(id) ON DELETE CASCADE,
  linked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT post_event_links_memo_event_uniq UNIQUE (memo_id, event_id)
);

CREATE INDEX IF NOT EXISTS idx_post_event_links_event_created
  ON public.post_event_links (event_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_post_event_links_memo_id
  ON public.post_event_links (memo_id);

-- 2-7. post_attachments（つぶやき添付PDF・画像メタ）
CREATE TABLE IF NOT EXISTS public.post_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  memo_id text NOT NULL REFERENCES public.memos(id) ON DELETE CASCADE,
  storage_bucket text NOT NULL DEFAULT 'competition-attachments'::text,
  storage_path text NOT NULL UNIQUE,
  file_name text NOT NULL DEFAULT ''::text,
  mime_type text NOT NULL DEFAULT ''::text,
  file_size bigint NOT NULL DEFAULT 0
    CONSTRAINT post_attachments_file_size_check CHECK (file_size >= 0 AND file_size <= 15728640),
  uploaded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_post_attachments_memo_created
  ON public.post_attachments (memo_id, created_at);

-- ----------------------------------------------------------------------------
-- 3. 権限・可視性判定ヘルパー関数（親レコード連動）
-- ----------------------------------------------------------------------------

-- 3-1. 指定つぶやきを現在のユーザーが閲覧可能か
CREATE OR REPLACE FUNCTION public.can_view_memo(p_memo_id text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.memos m
    WHERE m.id = p_memo_id
      AND public.is_approved_member()
      AND (
        (m.scope = 'advisor_only'::text AND public.is_advisor())
        OR (m.scope = 'personal'::text AND (m.author_id = (SELECT auth.uid()) OR public.is_advisor()))
        OR (m.scope <> ALL (ARRAY['personal'::text, 'advisor_only'::text]))
      )
  );
$function$;

-- 3-2. 指定つぶやきの本番リンク操作（結びつけ・付け替え・解除）が可能か
CREATE OR REPLACE FUNCTION public.can_link_memo_to_event(p_memo_id text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.memos m
    WHERE m.id = p_memo_id
      AND public.is_approved_member()
      AND (
        (m.scope = 'advisor_only'::text AND public.is_advisor())
        OR (m.scope = 'personal'::text AND (m.author_id = (SELECT auth.uid()) OR public.is_advisor()))
        OR (
          m.scope <> ALL (ARRAY['personal'::text, 'advisor_only'::text])
          AND (
            m.author_id = (SELECT auth.uid())
            OR public.is_advisor()
            OR public.can_manage_admin_tasks()
          )
        )
      )
  );
$function$;

-- 3-3. 指定つぶやきの添付ファイルを編集（追加・削除）可能か
CREATE OR REPLACE FUNCTION public.can_edit_memo_attachments(p_memo_id text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.memos m
    WHERE m.id = p_memo_id
      AND public.is_approved_member()
      AND (
        (m.scope = 'advisor_only'::text AND public.is_advisor())
        OR (
          m.scope <> 'advisor_only'::text
          AND (m.author_id = (SELECT auth.uid()) OR public.is_advisor())
        )
      )
  );
$function$;

-- 3-4. 大会記録添付の親レコードを閲覧可能か（親の visibility 変更に即時連動）
CREATE OR REPLACE FUNCTION public.can_view_competition_parent(p_parent_type text, p_parent_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT public.is_approved_member() AND (
    (p_parent_type = 'record'::text AND EXISTS (
      SELECT 1 FROM public.competition_records r
      WHERE r.id = p_parent_id AND (r.visibility = 'all'::text OR public.is_advisor())
    ))
    OR (p_parent_type = 'judge'::text AND EXISTS (
      SELECT 1 FROM public.competition_judges j
      WHERE j.id = p_parent_id AND (j.visibility = 'all'::text OR public.is_advisor())
    ))
    OR (p_parent_type = 'note'::text AND EXISTS (
      SELECT 1 FROM public.competition_notes n
      WHERE n.id = p_parent_id AND (n.visibility = 'all'::text OR public.is_advisor())
    ))
  );
$function$;

-- 3-5. 大会記録添付の親レコードへ書込み可能か
CREATE OR REPLACE FUNCTION public.can_write_competition_parent(p_parent_type text, p_parent_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT public.is_approved_member() AND (
    (p_parent_type = 'record'::text AND EXISTS (
      SELECT 1 FROM public.competition_records r
      WHERE r.id = p_parent_id
        AND (
          public.is_advisor()
          OR (r.visibility = 'all'::text AND public.can_manage_admin_tasks())
        )
    ))
    OR (p_parent_type = 'judge'::text AND public.is_advisor() AND EXISTS (
      SELECT 1 FROM public.competition_judges j WHERE j.id = p_parent_id
    ))
    OR (p_parent_type = 'note'::text AND EXISTS (
      SELECT 1 FROM public.competition_notes n
      WHERE n.id = p_parent_id
        AND (
          public.is_advisor()
          OR (n.visibility = 'all'::text AND n.author_id = (SELECT auth.uid()))
        )
    ))
  );
$function$;

-- 3-6. Storageオブジェクトの閲覧可否（親レコードの visibility / scope に完全連動）
CREATE OR REPLACE FUNCTION public.can_view_competition_storage_object(p_path text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT public.is_approved_member() AND (
    public.is_advisor()
    OR EXISTS (
      SELECT 1 FROM public.competition_attachments ca
      WHERE ca.storage_path = p_path
        AND public.can_view_competition_parent(ca.parent_type, ca.parent_id)
    )
    OR EXISTS (
      SELECT 1 FROM public.post_attachments pa
      WHERE pa.storage_path = p_path
        AND public.can_view_memo(pa.memo_id)
    )
  );
$function$;

-- 関数権限の引き締め（authenticated のみ）
REVOKE ALL ON FUNCTION public.can_view_memo(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_memo(text) TO authenticated;

REVOKE ALL ON FUNCTION public.can_link_memo_to_event(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_link_memo_to_event(text) TO authenticated;

REVOKE ALL ON FUNCTION public.can_edit_memo_attachments(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_edit_memo_attachments(text) TO authenticated;

REVOKE ALL ON FUNCTION public.can_view_competition_parent(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_competition_parent(text, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.can_write_competition_parent(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_write_competition_parent(text, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.can_view_competition_storage_object(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_competition_storage_object(text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. RLSポリシー設定（全7テーブル）
-- ----------------------------------------------------------------------------

-- 4-1. competition_records
ALTER TABLE public.competition_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS competition_records_select ON public.competition_records;
CREATE POLICY competition_records_select ON public.competition_records
  FOR SELECT TO authenticated
  USING (
    public.is_approved_member()
    AND (visibility = 'all'::text OR public.is_advisor())
  );

DROP POLICY IF EXISTS competition_records_insert ON public.competition_records;
CREATE POLICY competition_records_insert ON public.competition_records
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_approved_member()
    AND public.can_manage_admin_tasks()
    AND (visibility <> 'advisor_only'::text OR public.is_advisor())
  );

DROP POLICY IF EXISTS competition_records_update ON public.competition_records;
CREATE POLICY competition_records_update ON public.competition_records
  FOR UPDATE TO authenticated
  USING (
    public.is_approved_member()
    AND (
      public.is_advisor()
      OR (visibility = 'all'::text AND public.can_manage_admin_tasks())
    )
  )
  WITH CHECK (
    public.is_approved_member()
    AND (
      public.is_advisor()
      OR (visibility = 'all'::text AND public.can_manage_admin_tasks())
    )
  );

DROP POLICY IF EXISTS competition_records_delete ON public.competition_records;
CREATE POLICY competition_records_delete ON public.competition_records
  FOR DELETE TO authenticated
  USING (
    public.is_approved_member()
    AND (
      public.is_advisor()
      OR (visibility = 'all'::text AND public.can_manage_admin_tasks())
    )
  );

-- 4-2. competition_songs
ALTER TABLE public.competition_songs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS competition_songs_select ON public.competition_songs;
CREATE POLICY competition_songs_select ON public.competition_songs
  FOR SELECT TO authenticated
  USING (public.is_approved_member());

DROP POLICY IF EXISTS competition_songs_insert ON public.competition_songs;
CREATE POLICY competition_songs_insert ON public.competition_songs
  FOR INSERT TO authenticated
  WITH CHECK (public.is_approved_member() AND public.can_manage_admin_tasks());

DROP POLICY IF EXISTS competition_songs_update ON public.competition_songs;
CREATE POLICY competition_songs_update ON public.competition_songs
  FOR UPDATE TO authenticated
  USING (public.is_approved_member() AND public.can_manage_admin_tasks())
  WITH CHECK (public.is_approved_member() AND public.can_manage_admin_tasks());

DROP POLICY IF EXISTS competition_songs_delete ON public.competition_songs;
CREATE POLICY competition_songs_delete ON public.competition_songs
  FOR DELETE TO authenticated
  USING (public.is_approved_member() AND public.can_manage_admin_tasks());

-- 4-3. competition_judges（審査員講評の登録・編集・削除は顧問のみ、閲覧は visibility 準拠）
ALTER TABLE public.competition_judges ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS competition_judges_select ON public.competition_judges;
CREATE POLICY competition_judges_select ON public.competition_judges
  FOR SELECT TO authenticated
  USING (
    public.is_approved_member()
    AND (visibility = 'all'::text OR public.is_advisor())
  );

DROP POLICY IF EXISTS competition_judges_insert ON public.competition_judges;
CREATE POLICY competition_judges_insert ON public.competition_judges
  FOR INSERT TO authenticated
  WITH CHECK (public.is_advisor());

DROP POLICY IF EXISTS competition_judges_update ON public.competition_judges;
CREATE POLICY competition_judges_update ON public.competition_judges
  FOR UPDATE TO authenticated
  USING (public.is_advisor())
  WITH CHECK (public.is_advisor());

DROP POLICY IF EXISTS competition_judges_delete ON public.competition_judges;
CREATE POLICY competition_judges_delete ON public.competition_judges
  FOR DELETE TO authenticated
  USING (public.is_advisor());

-- 4-4. competition_notes
ALTER TABLE public.competition_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS competition_notes_select ON public.competition_notes;
CREATE POLICY competition_notes_select ON public.competition_notes
  FOR SELECT TO authenticated
  USING (
    public.is_approved_member()
    AND (visibility = 'all'::text OR public.is_advisor())
  );

DROP POLICY IF EXISTS competition_notes_insert ON public.competition_notes;
CREATE POLICY competition_notes_insert ON public.competition_notes
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_approved_member()
    AND ((author_id = (SELECT auth.uid())) OR (author_id IS NULL))
    AND (visibility <> 'advisor_only'::text OR public.is_advisor())
  );

DROP POLICY IF EXISTS competition_notes_update ON public.competition_notes;
CREATE POLICY competition_notes_update ON public.competition_notes
  FOR UPDATE TO authenticated
  USING (
    public.is_approved_member()
    AND (
      public.is_advisor()
      OR (visibility = 'all'::text AND author_id = (SELECT auth.uid()))
    )
  )
  WITH CHECK (
    public.is_approved_member()
    AND (
      public.is_advisor()
      OR (visibility = 'all'::text AND author_id = (SELECT auth.uid()))
    )
  );

DROP POLICY IF EXISTS competition_notes_delete ON public.competition_notes;
CREATE POLICY competition_notes_delete ON public.competition_notes
  FOR DELETE TO authenticated
  USING (
    public.is_approved_member()
    AND (
      public.is_advisor()
      OR (visibility = 'all'::text AND author_id = (SELECT auth.uid()))
    )
  );

-- 4-5. competition_attachments（親レコードの権限・可視性に完全連動）
ALTER TABLE public.competition_attachments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS competition_attachments_select ON public.competition_attachments;
CREATE POLICY competition_attachments_select ON public.competition_attachments
  FOR SELECT TO authenticated
  USING (public.can_view_competition_parent(parent_type, parent_id));

DROP POLICY IF EXISTS competition_attachments_insert ON public.competition_attachments;
CREATE POLICY competition_attachments_insert ON public.competition_attachments
  FOR INSERT TO authenticated
  WITH CHECK (
    public.can_write_competition_parent(parent_type, parent_id)
    AND ((uploaded_by = (SELECT auth.uid())) OR (uploaded_by IS NULL))
  );

DROP POLICY IF EXISTS competition_attachments_delete ON public.competition_attachments;
CREATE POLICY competition_attachments_delete ON public.competition_attachments
  FOR DELETE TO authenticated
  USING (
    public.is_advisor()
    OR public.can_write_competition_parent(parent_type, parent_id)
  );

-- 4-6. post_event_links（親 memos の閲覧権限・編集権限に連動）
ALTER TABLE public.post_event_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS post_event_links_select ON public.post_event_links;
CREATE POLICY post_event_links_select ON public.post_event_links
  FOR SELECT TO authenticated
  USING (public.can_view_memo(memo_id));

DROP POLICY IF EXISTS post_event_links_insert ON public.post_event_links;
CREATE POLICY post_event_links_insert ON public.post_event_links
  FOR INSERT TO authenticated
  WITH CHECK (
    public.can_link_memo_to_event(memo_id)
    AND ((linked_by = (SELECT auth.uid())) OR (linked_by IS NULL))
  );

DROP POLICY IF EXISTS post_event_links_update ON public.post_event_links;
CREATE POLICY post_event_links_update ON public.post_event_links
  FOR UPDATE TO authenticated
  USING (public.can_link_memo_to_event(memo_id))
  WITH CHECK (public.can_link_memo_to_event(memo_id));

DROP POLICY IF EXISTS post_event_links_delete ON public.post_event_links;
CREATE POLICY post_event_links_delete ON public.post_event_links
  FOR DELETE TO authenticated
  USING (public.can_link_memo_to_event(memo_id));

-- 4-7. post_attachments（親 memos の閲覧・編集権限に連動）
ALTER TABLE public.post_attachments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS post_attachments_select ON public.post_attachments;
CREATE POLICY post_attachments_select ON public.post_attachments
  FOR SELECT TO authenticated
  USING (public.can_view_memo(memo_id));

DROP POLICY IF EXISTS post_attachments_insert ON public.post_attachments;
CREATE POLICY post_attachments_insert ON public.post_attachments
  FOR INSERT TO authenticated
  WITH CHECK (
    public.can_edit_memo_attachments(memo_id)
    AND ((uploaded_by = (SELECT auth.uid())) OR (uploaded_by IS NULL))
  );

DROP POLICY IF EXISTS post_attachments_delete ON public.post_attachments;
CREATE POLICY post_attachments_delete ON public.post_attachments
  FOR DELETE TO authenticated
  USING (
    public.is_advisor()
    OR uploaded_by = (SELECT auth.uid())
    OR public.can_edit_memo_attachments(memo_id)
  );

-- authenticated へのテーブル権限付与
GRANT SELECT, INSERT, UPDATE, DELETE ON public.competition_records TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.competition_songs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.competition_judges TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.competition_notes TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.competition_attachments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.post_event_links TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.post_attachments TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Realtime 配信対象への追加（冪等）
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_tbl text;
  v_tables text[] := ARRAY[
    'competition_records',
    'competition_songs',
    'competition_judges',
    'competition_notes',
    'competition_attachments',
    'post_event_links',
    'post_attachments'
  ];
BEGIN
  FOREACH v_tbl IN ARRAY v_tables LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = v_tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tbl);
    END IF;
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 6. 非公開 Storage バケット（competition-attachments）＆ RLS
--    ・1ファイル最大15MB / 許可MIME: PDF, JPEG, PNG, WebP
--    ・パス規則: comp/{event_id}/{parent_type}/{parent_id}/... または post/{memo_id}/...
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'competition-attachments',
  'competition-attachments',
  false,
  15728640,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS competition_attachments_storage_select ON storage.objects;
CREATE POLICY competition_attachments_storage_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'competition-attachments'
    AND public.is_approved_member()
    AND public.can_view_competition_storage_object(name)
  );

DROP POLICY IF EXISTS competition_attachments_storage_insert ON storage.objects;
CREATE POLICY competition_attachments_storage_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'competition-attachments'
    AND public.is_approved_member()
    AND (
      name LIKE 'post/%'
      OR name LIKE 'comp/%/note/%'
      OR (name LIKE 'comp/%/record/%' AND public.can_manage_admin_tasks())
      OR (name LIKE 'comp/%/judge/%' AND public.is_advisor())
    )
  );

DROP POLICY IF EXISTS competition_attachments_storage_delete ON storage.objects;
CREATE POLICY competition_attachments_storage_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'competition-attachments'
    AND public.is_approved_member()
    AND (public.is_advisor() OR owner = (SELECT auth.uid()))
  );

-- PostgREST スキーマキャッシュ再読込
NOTIFY pgrst, 'reload schema';
