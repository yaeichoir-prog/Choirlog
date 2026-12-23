-- ============================================================================
-- ChoirLog Migration v20.17: 事務タスク サブタスク複数担当 RLS 対応
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-16（冪等実行可能）
-- ============================================================================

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
               OR (jsonb_typeof(st -> 'assignee_ids') = 'array' AND (st -> 'assignee_ids') ? (SELECT auth.uid())::text)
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
               OR (jsonb_typeof(st -> 'assignee_ids') = 'array' AND (st -> 'assignee_ids') ? (SELECT auth.uid())::text)
          )
        )
      )
    )
  );
