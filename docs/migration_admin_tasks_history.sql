-- ============================================================================
-- ChoirLog Migration: 兼任役職(部長・副部長) / 事務タスク管理 / 過去ステージ履歴拡張
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-14（冪等実行可能）
-- ============================================================================

-- 1. profiles に兼任役職（sub_roles: ['president', 'vicePresident'] 等）を追加
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS sub_roles jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 2. 兼任役職・事務タスク管理権限の判定ヘルパー関数
CREATE OR REPLACE FUNCTION public.has_sub_role(target_sub_roles text[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = (SELECT auth.uid())
      AND is_approved = TRUE
      AND jsonb_typeof(sub_roles) = 'array'
      AND sub_roles ?| target_sub_roles
  );
$function$;

CREATE OR REPLACE FUNCTION public.can_manage_admin_tasks()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = (SELECT auth.uid())
      AND is_approved = TRUE
      AND (
        role IN ('advisor', 'trainer', 'accompanist')
        OR (jsonb_typeof(sub_roles) = 'array' AND sub_roles ?| ARRAY['president', 'vicePresident'])
      )
  );
$function$;

GRANT EXECUTE ON FUNCTION public.has_sub_role(text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_admin_tasks() TO authenticated;

-- 3. 事務タスク管理テーブル（admin_tasks）
CREATE TABLE IF NOT EXISTS public.admin_tasks (
  id text PRIMARY KEY,
  title text NOT NULL,
  description text NOT NULL DEFAULT ''::text,
  category text NOT NULL DEFAULT ''::text,
  event_id text,
  fiscal_year integer NOT NULL DEFAULT EXTRACT(YEAR FROM CURRENT_DATE)::integer,
  due_date date,
  priority text NOT NULL DEFAULT 'normal'::text
    CONSTRAINT admin_tasks_priority_check CHECK (priority = ANY (ARRAY['high'::text, 'normal'::text, 'low'::text])),
  assignee_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  subtasks jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'open'::text
    CONSTRAINT admin_tasks_status_check CHECK (status = ANY (ARRAY['open'::text, 'done'::text, 'archived'::text])),
  completed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  completed_at timestamp with time zone,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_tasks_status_due ON public.admin_tasks USING btree (status, due_date);
CREATE INDEX IF NOT EXISTS idx_admin_tasks_event_id ON public.admin_tasks USING btree (event_id);
CREATE INDEX IF NOT EXISTS idx_admin_tasks_fiscal_year ON public.admin_tasks USING btree (fiscal_year DESC);

ALTER TABLE public.admin_tasks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS admin_tasks_select ON public.admin_tasks;
CREATE POLICY admin_tasks_select ON public.admin_tasks FOR SELECT TO authenticated
  USING (public.is_approved_member());

DROP POLICY IF EXISTS admin_tasks_insert ON public.admin_tasks;
CREATE POLICY admin_tasks_insert ON public.admin_tasks FOR INSERT TO authenticated
  WITH CHECK (public.can_manage_admin_tasks());

DROP POLICY IF EXISTS admin_tasks_update ON public.admin_tasks;
CREATE POLICY admin_tasks_update ON public.admin_tasks FOR UPDATE TO authenticated
  USING (
    public.can_manage_admin_tasks()
    OR (
      public.is_approved_member()
      AND (
        (jsonb_typeof(assignee_ids) = 'array' AND assignee_ids ? (SELECT auth.uid())::text)
        OR (
          jsonb_typeof(subtasks) = 'array'
          AND EXISTS (
            SELECT 1 FROM jsonb_array_elements(subtasks) st
            WHERE st ->> 'assignee_id' = (SELECT auth.uid())::text
          )
        )
      )
    )
  )
  WITH CHECK (
    public.can_manage_admin_tasks()
    OR (
      public.is_approved_member()
      AND (
        (jsonb_typeof(assignee_ids) = 'array' AND assignee_ids ? (SELECT auth.uid())::text)
        OR (
          jsonb_typeof(subtasks) = 'array'
          AND EXISTS (
            SELECT 1 FROM jsonb_array_elements(subtasks) st
            WHERE st ->> 'assignee_id' = (SELECT auth.uid())::text
          )
        )
      )
    )
  );

DROP POLICY IF EXISTS admin_tasks_delete ON public.admin_tasks;
CREATE POLICY admin_tasks_delete ON public.admin_tasks FOR DELETE TO authenticated
  USING (public.can_manage_admin_tasks());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.admin_tasks TO authenticated;
GRANT ALL ON public.admin_tasks TO service_role;

-- Realtime 購読へ admin_tasks を追加
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'admin_tasks'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.admin_tasks;
  END IF;
END $$;

-- 4. choir_events に過去ステージ履歴用の任意項目を追加
ALTER TABLE public.choir_events
  ADD COLUMN IF NOT EXISTS result text NOT NULL DEFAULT ''::text,
  ADD COLUMN IF NOT EXISTS conductor text NOT NULL DEFAULT ''::text,
  ADD COLUMN IF NOT EXISTS accompanist text NOT NULL DEFAULT ''::text,
  ADD COLUMN IF NOT EXISTS recording_url text NOT NULL DEFAULT ''::text,
  ADD COLUMN IF NOT EXISTS reflection text NOT NULL DEFAULT ''::text,
  ADD COLUMN IF NOT EXISTS manual_songs jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 部長・副部長も過去ステージ履歴の追記・編集ができるよう choir_events の書込みRLSを拡張
DROP POLICY IF EXISTS choir_events_insert ON public.choir_events;
CREATE POLICY choir_events_insert ON public.choir_events FOR INSERT TO authenticated
  WITH CHECK (public.can_manage_admin_tasks());

DROP POLICY IF EXISTS choir_events_update ON public.choir_events;
CREATE POLICY choir_events_update ON public.choir_events FOR UPDATE TO authenticated
  USING (public.can_manage_admin_tasks())
  WITH CHECK (public.can_manage_admin_tasks());

DROP POLICY IF EXISTS choir_events_delete ON public.choir_events;
CREATE POLICY choir_events_delete ON public.choir_events FOR DELETE TO authenticated
  USING (public.can_manage_admin_tasks());
