-- ============================================================================
-- ChoirLog Migration: 大会・本番ごとの記録＆審査結果 ＋ プッシュ通知重複修正 (v20.27)
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-21（再実行・冪等実行可能）
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. memos テーブル拡張（大会記録・つぶやき統合、本番削除時は紐付け解除）
-- ----------------------------------------------------------------------------
ALTER TABLE public.memos
  ADD COLUMN IF NOT EXISTS event_id text REFERENCES public.choir_events(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS event_tag text NOT NULL DEFAULT ''::text;

ALTER TABLE public.memos DROP CONSTRAINT IF EXISTS memos_kind_check;
ALTER TABLE public.memos
  ADD CONSTRAINT memos_kind_check CHECK (kind = ANY (ARRAY['song'::text, 'exercise'::text, 'event'::text]));

ALTER TABLE public.memos DROP CONSTRAINT IF EXISTS memos_scope_check;
ALTER TABLE public.memos
  ADD CONSTRAINT memos_scope_check CHECK (scope = ANY (ARRAY['all'::text, 'part'::text, 'personal'::text, 'exercise'::text, 'advisor_only'::text]));

CREATE INDEX IF NOT EXISTS memos_event_id_created_idx
  ON public.memos (event_id, created_at DESC)
  WHERE event_id IS NOT NULL;

-- RLS: 顧問のみ(advisor_only)は顧問以外に一覧・件数・検索すべて非表示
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
  );

-- RLS: 大会記録(kind='event' または event_id あり)の編集は投稿者本人または顧問のみ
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
    )
  )
  WITH CHECK (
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
    )
  );

DROP POLICY IF EXISTS memos_delete_owner_or_advisor ON public.memos;
CREATE POLICY memos_delete_owner_or_advisor ON public.memos
  FOR DELETE TO authenticated
  USING (
    public.is_approved_member()
    AND ((author_id = (SELECT auth.uid())) OR public.is_advisor())
  );

-- ----------------------------------------------------------------------------
-- 2. 大会全体の結果テーブル（順位・点数・演奏曲ごとの取り組みと結果）
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.event_results (
  id text PRIMARY KEY,
  event_id text REFERENCES public.choir_events(id) ON DELETE SET NULL,
  event_name_snapshot text NOT NULL DEFAULT ''::text,
  event_date_snapshot date,
  rank_num integer,
  rank_label text NOT NULL DEFAULT ''::text,
  total_score numeric(6,2),
  max_score numeric(6,2),
  top_results text NOT NULL DEFAULT ''::text,
  song_notes jsonb NOT NULL DEFAULT '[]'::jsonb,
  summary text NOT NULL DEFAULT ''::text,
  visibility text NOT NULL DEFAULT 'all'::text
    CONSTRAINT event_results_visibility_check CHECK (visibility = ANY (ARRAY['all'::text, 'advisor_only'::text])),
  author_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  author_name text NOT NULL DEFAULT ''::text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS event_results_event_id_uniq
  ON public.event_results (event_id)
  WHERE event_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS event_results_date_idx
  ON public.event_results (event_date_snapshot DESC NULLS LAST);

ALTER TABLE public.event_results ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS event_results_select ON public.event_results;
CREATE POLICY event_results_select ON public.event_results
  FOR SELECT TO authenticated
  USING (
    public.is_approved_member()
    AND (visibility = 'all'::text OR public.is_advisor())
  );

DROP POLICY IF EXISTS event_results_insert ON public.event_results;
CREATE POLICY event_results_insert ON public.event_results
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_approved_member()
    AND ((author_id = (SELECT auth.uid())) OR (author_id IS NULL))
  );

DROP POLICY IF EXISTS event_results_update ON public.event_results;
CREATE POLICY event_results_update ON public.event_results
  FOR UPDATE TO authenticated
  USING (
    public.is_approved_member()
    AND ((author_id = (SELECT auth.uid())) OR public.is_advisor())
  )
  WITH CHECK (
    public.is_approved_member()
    AND ((author_id = (SELECT auth.uid())) OR public.is_advisor())
  );

DROP POLICY IF EXISTS event_results_delete ON public.event_results;
CREATE POLICY event_results_delete ON public.event_results
  FOR DELETE TO authenticated
  USING (
    public.is_approved_member()
    AND ((author_id = (SELECT auth.uid())) OR public.is_advisor())
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.event_results TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. 審査員別の点数・講評テーブル（スキャン添付＋文字起こし・既定「顧問のみ」）
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.event_judge_scores (
  id text PRIMARY KEY,
  event_id text REFERENCES public.choir_events(id) ON DELETE SET NULL,
  event_name_snapshot text NOT NULL DEFAULT ''::text,
  event_date_snapshot date,
  judge_name text NOT NULL DEFAULT ''::text,
  judge_role text NOT NULL DEFAULT ''::text,
  score numeric(6,2),
  max_score numeric(6,2),
  rank_eval text NOT NULL DEFAULT ''::text,
  comment_text text NOT NULL DEFAULT ''::text,
  scan_files jsonb NOT NULL DEFAULT '[]'::jsonb,
  visibility text NOT NULL DEFAULT 'advisor_only'::text
    CONSTRAINT event_judge_scores_visibility_check CHECK (visibility = ANY (ARRAY['all'::text, 'advisor_only'::text])),
  author_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  author_name text NOT NULL DEFAULT ''::text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS event_judge_scores_event_idx
  ON public.event_judge_scores (event_id, created_at DESC);

CREATE INDEX IF NOT EXISTS event_judge_scores_judge_idx
  ON public.event_judge_scores (judge_name);

ALTER TABLE public.event_judge_scores ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS event_judge_scores_select ON public.event_judge_scores;
CREATE POLICY event_judge_scores_select ON public.event_judge_scores
  FOR SELECT TO authenticated
  USING (
    public.is_approved_member()
    AND (visibility = 'all'::text OR public.is_advisor())
  );

DROP POLICY IF EXISTS event_judge_scores_insert ON public.event_judge_scores;
CREATE POLICY event_judge_scores_insert ON public.event_judge_scores
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_approved_member()
    AND ((author_id = (SELECT auth.uid())) OR (author_id IS NULL))
  );

DROP POLICY IF EXISTS event_judge_scores_update ON public.event_judge_scores;
CREATE POLICY event_judge_scores_update ON public.event_judge_scores
  FOR UPDATE TO authenticated
  USING (
    public.is_approved_member()
    AND ((author_id = (SELECT auth.uid())) OR public.is_advisor())
  )
  WITH CHECK (
    public.is_approved_member()
    AND ((author_id = (SELECT auth.uid())) OR public.is_advisor())
  );

DROP POLICY IF EXISTS event_judge_scores_delete ON public.event_judge_scores;
CREATE POLICY event_judge_scores_delete ON public.event_judge_scores
  FOR DELETE TO authenticated
  USING (
    public.is_approved_member()
    AND ((author_id = (SELECT auth.uid())) OR public.is_advisor())
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.event_judge_scores TO authenticated;

-- Realtime 配信対象に追加
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'event_results') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.event_results;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'event_judge_scores') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.event_judge_scores;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 4. 講評スキャン用 private Storage バケット（judge-scans）
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'judge-scans',
  'judge-scans',
  false,
  15728640,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS judge_scans_select ON storage.objects;
CREATE POLICY judge_scans_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'judge-scans'
    AND public.is_approved_member()
    AND (
      public.is_advisor()
      OR name LIKE 'public/%'
    )
  );

DROP POLICY IF EXISTS judge_scans_insert ON storage.objects;
CREATE POLICY judge_scans_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'judge-scans'
    AND public.is_approved_member()
    AND (name LIKE 'advisor/%' OR name LIKE 'public/%')
  );

DROP POLICY IF EXISTS judge_scans_delete ON storage.objects;
CREATE POLICY judge_scans_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'judge-scans'
    AND (public.is_advisor() OR owner = (SELECT auth.uid()))
  );

-- ----------------------------------------------------------------------------
-- 5. プッシュ通知重複修正（購読の同一端末1件化・冪等送信ログ・トリガー整理）
-- ----------------------------------------------------------------------------

-- 5-1. push_subscriptions へ購読ID(id)と端末識別子(device_key)を追加
ALTER TABLE public.push_subscriptions
  ADD COLUMN IF NOT EXISTS id uuid NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS device_key text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_id_uniq
  ON public.push_subscriptions (id);

CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_user_device_uniq
  ON public.push_subscriptions (user_id, device_key)
  WHERE device_key IS NOT NULL AND device_key <> ''::text;

-- 同一端末の旧endpointを自動的に1件へ寄せる安全RPC
CREATE OR REPLACE FUNCTION public.upsert_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_device_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_dev text := NULLIF(btrim(COALESCE(p_device_key, '')), '');
  v_sub_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.is_approved_member() THEN
    RAISE EXCEPTION 'not allowed';
  END IF;
  IF NULLIF(btrim(COALESCE(p_endpoint, '')), '') IS NULL THEN
    RAISE EXCEPTION 'invalid endpoint';
  END IF;

  -- 同一ユーザーの同一端末(device_key)に紐付く古い endpoint を削除して1件に寄せる
  IF v_dev IS NOT NULL THEN
    DELETE FROM public.push_subscriptions
    WHERE user_id = v_uid
      AND device_key = v_dev
      AND endpoint <> p_endpoint;
  END IF;

  INSERT INTO public.push_subscriptions (endpoint, user_id, p256dh, auth, device_key, updated_at)
  VALUES (p_endpoint, v_uid, p_p256dh, p_auth, v_dev, now())
  ON CONFLICT (endpoint) DO UPDATE SET
    user_id = EXCLUDED.user_id,
    p256dh = EXCLUDED.p256dh,
    auth = EXCLUDED.auth,
    device_key = COALESCE(EXCLUDED.device_key, public.push_subscriptions.device_key),
    updated_at = now()
  RETURNING id INTO v_sub_id;

  RETURN v_sub_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.upsert_push_subscription(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_push_subscription(text, text, text, text) TO authenticated;

-- 5-2. 送信ログ＆冪等キー管理テーブル（同一投稿/通知 × 同一購読への重複送信を防止）
CREATE TABLE IF NOT EXISTS public.push_delivery_logs (
  id bigserial PRIMARY KEY,
  idempotency_key text NOT NULL UNIQUE,
  notification_id text NOT NULL,
  source_id text NOT NULL DEFAULT ''::text,
  subscription_id uuid,
  user_id uuid,
  endpoint text NOT NULL,
  status text NOT NULL DEFAULT 'pending'::text
    CONSTRAINT push_delivery_logs_status_check CHECK (status = ANY (ARRAY['pending'::text, 'sent'::text, 'failed'::text, 'gone'::text, 'skipped'::text])),
  http_status integer,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);

CREATE INDEX IF NOT EXISTS push_delivery_logs_source_idx
  ON public.push_delivery_logs (source_id, created_at DESC);

CREATE INDEX IF NOT EXISTS push_delivery_logs_notif_idx
  ON public.push_delivery_logs (notification_id);

ALTER TABLE public.push_delivery_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS push_delivery_logs_select_advisor ON public.push_delivery_logs;
CREATE POLICY push_delivery_logs_select_advisor ON public.push_delivery_logs
  FOR SELECT TO authenticated
  USING (public.is_advisor());

GRANT SELECT ON public.push_delivery_logs TO authenticated;

-- 5-3. notifications へ元投稿ID(source_memo_id)と重複防止インデックスを追加
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS source_memo_id text;

CREATE UNIQUE INDEX IF NOT EXISTS notifications_source_memo_recipient_uniq
  ON public.notifications (source_memo_id, COALESCE(target_user_id::text, target_role))
  WHERE source_memo_id IS NOT NULL AND source_memo_id <> ''::text;

-- 5-4. memos INSERT 通知トリガー更新（顧問のみ秘匿・本番リンク・同一投稿の二重通知防止）
CREATE OR REPLACE FUNCTION public.notify_on_memo_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_title text;
  v_body text;
  v_page text;
  v_tid text;
  v_ev_name text;
BEGIN
  IF NEW.scope = 'personal' THEN
    RETURN NEW;
  END IF;

  v_page := 'voices';
  v_tid := COALESCE(NEW.id, '');
  IF NEW.event_id IS NOT NULL AND btrim(NEW.event_id) <> '' THEN
    SELECT e.name INTO v_ev_name FROM public.choir_events e WHERE e.id = NEW.event_id;
    v_page := 'events';
    v_tid := NEW.event_id;
  END IF;

  v_title := CASE
    WHEN NEW.scope = 'advisor_only' THEN '🔒 ' || COALESCE(NULLIF(NEW.author_name, ''), '部員') || 'さんの大会記録（顧問のみ）'
    WHEN NEW.event_id IS NOT NULL AND btrim(NEW.event_id) <> '' THEN '🎤 ' || COALESCE(NULLIF(NEW.author_name, ''), '部員') || 'さんの大会記録' || CASE WHEN v_ev_name IS NOT NULL THEN '（' || v_ev_name || '）' ELSE '' END
    ELSE '💬 ' || COALESCE(NULLIF(NEW.author_name, ''), '部員') || 'さんのつぶやき'
         || CASE NEW.scope
              WHEN 'part' THEN '（' || COALESCE(NEW.target_part, 'パート') || '）'
              WHEN 'exercise' THEN '（体操）'
              ELSE ''
            END
  END;
  v_body := left(COALESCE(NULLIF(NEW.summary, ''), NEW.raw_text, ''), 80);

  IF NEW.scope = 'advisor_only' THEN
    INSERT INTO public.notifications (id, target_role, title, body, target_page, sub_tab, target_id, read_by, time_label, source_memo_id)
    VALUES (
      gen_random_uuid()::text,
      'advisor',
      v_title, v_body, v_page, '', v_tid,
      CASE WHEN NEW.author_id IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(NEW.author_id::text) END,
      COALESCE(NEW.time_label, ''),
      NEW.id
    )
    ON CONFLICT DO NOTHING;
  ELSIF NEW.scope = 'part' THEN
    INSERT INTO public.notifications (id, target_role, target_user_id, title, body, target_page, sub_tab, target_id, time_label, source_memo_id)
    SELECT gen_random_uuid()::text, 'user', p.id, v_title, v_body, v_page, '', v_tid, COALESCE(NEW.time_label, ''), NEW.id
    FROM public.profiles p
    WHERE p.is_approved = TRUE
      AND p.part = NEW.target_part
      AND p.id IS DISTINCT FROM NEW.author_id
    ON CONFLICT DO NOTHING;
  ELSE
    INSERT INTO public.notifications (id, target_role, title, body, target_page, sub_tab, target_id, read_by, time_label, source_memo_id)
    VALUES (
      gen_random_uuid()::text,
      CASE WHEN NEW.scope = 'exercise' THEN 'exercise' ELSE 'all' END,
      v_title, v_body, v_page, '', v_tid,
      CASE WHEN NEW.author_id IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(NEW.author_id::text) END,
      COALESCE(NEW.time_label, ''),
      NEW.id
    )
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_on_memo_insert() FROM PUBLIC, anon, authenticated;

-- 5-5. memos / notifications の重複トリガーを整理して1本ずつに統一
DROP TRIGGER IF EXISTS trg_notify_on_memo_insert ON public.memos;
CREATE TRIGGER trg_notify_on_memo_insert
  AFTER INSERT ON public.memos
  FOR EACH ROW EXECUTE FUNCTION public.notify_on_memo_insert();

DROP TRIGGER IF EXISTS trg_push_on_notification_insert ON public.notifications;
CREATE TRIGGER trg_push_on_notification_insert
  AFTER INSERT ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.push_on_notification_insert();

-- PostgREST スキーマキャッシュ再読込
NOTIFY pgrst, 'reload schema';
