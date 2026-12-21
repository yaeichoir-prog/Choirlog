-- ============================================================================
-- ChoirLog Migration v20.49 (緊急修正):
--   notifications.source_memo_id 追加・重複防止インデックス・ベストエフォート通知トリガー
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-22（再実行・冪等実行可能）
-- 内容:
--   1. public.notifications に source_memo_id / target_id / sub_tab を補完
--   2. 同一つぶやき × 同一宛先の二重通知を防ぐユニーク部分インデックスを作成
--   3. Web Push 冪等配信ログ push_delivery_logs を補完（send-push 重複送信防止）
--   4. public.notify_on_memo_insert() をベストエフォート化
--      （通知作成側で例外が発生しても memos 投稿自体はロールバックしない）
--   5. PostgREST スキーマキャッシュを再読み込み（NOTIFY pgrst, 'reload schema'）
-- ============================================================================

-- 1. notifications 不足カラムの補完（非破壊・冪等）
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS sub_tab text NOT NULL DEFAULT ''::text,
  ADD COLUMN IF NOT EXISTS target_id text NOT NULL DEFAULT ''::text,
  ADD COLUMN IF NOT EXISTS source_memo_id text;

-- 2. 同一つぶやきID × 同一宛先（個別ユーザーまたはロール）の重複通知防止インデックス
CREATE UNIQUE INDEX IF NOT EXISTS notifications_source_memo_recipient_uniq
  ON public.notifications (source_memo_id, COALESCE(target_user_id::text, target_role))
  WHERE source_memo_id IS NOT NULL AND source_memo_id <> ''::text;

-- 3. Web Push 送信ログ＆冪等キー管理テーブル（未作成環境の補完）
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

-- 4. memos INSERT 通知トリガー更新（ベストエフォート保護: 通知失敗で投稿を巻き戻さない）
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
  v_is_event_kind boolean;
BEGIN
  IF NEW.scope = 'personal' THEN
    RETURN NEW;
  END IF;

  BEGIN
    v_is_event_kind := (COALESCE(NEW.kind, '') = 'event');
    v_page := 'voices';
    v_tid := COALESCE(NEW.id, '');

    IF NEW.event_id IS NOT NULL AND btrim(NEW.event_id) <> '' THEN
      SELECT e.name INTO v_ev_name FROM public.choir_events e WHERE e.id = NEW.event_id;
      IF v_is_event_kind THEN
        v_page := 'events';
        v_tid := NEW.event_id;
      END IF;
    END IF;

    v_title := CASE
      WHEN NEW.scope = 'advisor_only' AND v_is_event_kind THEN
        '🔒 ' || COALESCE(NULLIF(NEW.author_name, ''), '部員') || 'さんの大会記録（顧問のみ）'
      WHEN NEW.scope = 'advisor_only' THEN
        '🔒 ' || COALESCE(NULLIF(NEW.author_name, ''), '部員') || 'さんのつぶやき（顧問のみ）'
      WHEN v_is_event_kind THEN
        '🎤 ' || COALESCE(NULLIF(NEW.author_name, ''), '部員') || 'さんの大会記録'
        || CASE WHEN v_ev_name IS NOT NULL THEN '（' || v_ev_name || '）' ELSE '' END
      ELSE
        '💬 ' || COALESCE(NULLIF(NEW.author_name, ''), '部員') || 'さんのつぶやき'
        || CASE NEW.scope
             WHEN 'part' THEN '（' || COALESCE(NULLIF(NEW.target_part, ''), 'パート') || '）'
             WHEN 'exercise' THEN '（体操・発声）'
             ELSE CASE WHEN v_ev_name IS NOT NULL THEN '（' || v_ev_name || '）' ELSE '' END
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
        AND COALESCE(p.member_status, 'active'::text) <> 'retired'::text
        AND p.id IS DISTINCT FROM NEW.author_id
        AND public.member_matches_target_part(p.part, p.song_parts, NEW.song_id, NEW.target_part)
      ON CONFLICT DO NOTHING;
    ELSE
      -- scope = 'all' および 'exercise' は全メンバーの通知ベルに表示されるよう target_role = 'all' とする
      INSERT INTO public.notifications (id, target_role, title, body, target_page, sub_tab, target_id, read_by, time_label, source_memo_id)
      VALUES (
        gen_random_uuid()::text,
        'all',
        v_title, v_body, v_page, '', v_tid,
        CASE WHEN NEW.author_id IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(NEW.author_id::text) END,
        COALESCE(NEW.time_label, ''),
        NEW.id
      )
      ON CONFLICT DO NOTHING;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- 通知スキーマ未反映や下流エラー時でもつぶやき投稿自体は失敗させない（ベストエフォート）
    RAISE WARNING '[notify_on_memo_insert] skipped notification for memo %: % (SQLSTATE=%)', NEW.id, SQLERRM, SQLSTATE;
  END;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_on_memo_insert() FROM PUBLIC, anon, authenticated;

-- 5. memos の通知トリガーを1本に統一
DROP TRIGGER IF EXISTS trg_notify_on_memo_insert ON public.memos;
CREATE TRIGGER trg_notify_on_memo_insert
  AFTER INSERT ON public.memos
  FOR EACH ROW EXECUTE FUNCTION public.notify_on_memo_insert();

-- 6. PostgREST スキーマキャッシュ再読込
NOTIFY pgrst, 'reload schema';
