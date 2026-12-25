-- ============================================================================
-- ChoirLog v20.82 Migration: Fix advisor_delete_member_profile RPC table name
--   - public.advisor_box (typo) -> public.advisor_messages (actual table)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.advisor_delete_member_profile(
  p_target_uid uuid,
  p_merge_into_uid uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_target public.profiles%ROWTYPE;
  v_merge public.profiles%ROWTYPE;
  v_target_txt text;
  v_merge_txt text;
  v_task record;
  v_new_assignees jsonb;
  v_new_subs jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_advisor() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'メンバー削除は顧問のみ実行できます');
  END IF;

  IF p_target_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', '削除対象のメンバーが指定されていません');
  END IF;

  IF p_target_uid = v_uid THEN
    RETURN jsonb_build_object('ok', false, 'error', '現在ログイン中のあなた自身のアカウントは削除できません');
  END IF;

  SELECT * INTO v_target
  FROM public.profiles
  WHERE id = p_target_uid
  FOR UPDATE;

  IF v_target.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', '対象のメンバーは既に削除されているか存在しません');
  END IF;

  IF v_target.role = 'advisor' THEN
    RETURN jsonb_build_object('ok', false, 'error', '誤削除防止のため顧問役職のままでは削除できません（先に役職を変更してください）');
  END IF;

  v_target_txt := p_target_uid::text;

  IF p_merge_into_uid IS NOT NULL THEN
    IF p_merge_into_uid = p_target_uid THEN
      RETURN jsonb_build_object('ok', false, 'error', '引継ぎ先に削除対象と同じアカウントは指定できません');
    END IF;
    SELECT * INTO v_merge
    FROM public.profiles
    WHERE id = p_merge_into_uid;
    IF v_merge.id IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'error', '引継ぎ先のメンバーが見つかりません');
    END IF;
    v_merge_txt := p_merge_into_uid::text;

    -- 投稿・欠席連絡・顧問BOX・タスク作成/完了者の紐づけを引き継ぎ
    UPDATE public.memos SET author_id = p_merge_into_uid WHERE author_id = p_target_uid;
    UPDATE public.absences SET member_id = p_merge_into_uid WHERE member_id = p_target_uid;
    UPDATE public.absences SET reported_by = p_merge_into_uid WHERE reported_by = p_target_uid;
    UPDATE public.advisor_messages SET author_id = p_merge_into_uid WHERE author_id = p_target_uid;
    UPDATE public.admin_tasks SET created_by = p_merge_into_uid WHERE created_by = p_target_uid;
    UPDATE public.admin_tasks SET completed_by = p_merge_into_uid WHERE completed_by = p_target_uid;
  END IF;

  -- admin_tasks の assignee_ids / subtasks[].assignee_ids から削除対象IDを除去（引継ぎ先があれば重複なく置換）
  FOR v_task IN
    SELECT id, assignee_ids, subtasks
    FROM public.admin_tasks
    WHERE (jsonb_typeof(assignee_ids) = 'array' AND assignee_ids ? v_target_txt)
       OR (jsonb_typeof(subtasks) = 'array' AND subtasks::text LIKE '%' || v_target_txt || '%')
    FOR UPDATE
  LOOP
    SELECT COALESCE(jsonb_agg(DISTINCT val), '[]'::jsonb)
    INTO v_new_assignees
    FROM (
      SELECT CASE WHEN elem = v_target_txt THEN v_merge_txt ELSE elem END AS val
      FROM jsonb_array_elements_text(
        CASE WHEN jsonb_typeof(v_task.assignee_ids) = 'array' THEN v_task.assignee_ids ELSE '[]'::jsonb END
      ) AS elem
    ) s
    WHERE val IS NOT NULL AND val <> '';

    SELECT COALESCE(
      jsonb_agg(
        CASE
          WHEN jsonb_typeof(sub_elem) = 'object' AND jsonb_typeof(sub_elem -> 'assignee_ids') = 'array' THEN
            jsonb_set(
              sub_elem,
              '{assignee_ids}',
              COALESCE((
                SELECT jsonb_agg(DISTINCT sval)
                FROM (
                  SELECT CASE WHEN a = v_target_txt THEN v_merge_txt ELSE a END AS sval
                  FROM jsonb_array_elements_text(sub_elem -> 'assignee_ids') AS a
                ) sa
                WHERE sval IS NOT NULL AND sval <> ''
              ), '[]'::jsonb),
              true
            )
          ELSE sub_elem
        END
      ),
      '[]'::jsonb
    )
    INTO v_new_subs
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(v_task.subtasks) = 'array' THEN v_task.subtasks ELSE '[]'::jsonb END
    ) AS sub_elem;

    UPDATE public.admin_tasks
    SET assignee_ids = v_new_assignees,
        subtasks = v_new_subs,
        updated_at = now()
    WHERE id = v_task.id;
  END LOOP;

  -- profiles を明示削除し、さらに auth.users を削除（セッション・トークンも CASCADE 失効）
  DELETE FROM public.profiles WHERE id = p_target_uid;
  DELETE FROM auth.users WHERE id = p_target_uid;

  RETURN jsonb_build_object(
    'ok', true,
    'deletedId', v_target_txt,
    'deletedNickname', COALESCE(v_target.nickname, ''),
    'mergedIntoId', v_merge_txt
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.advisor_delete_member_profile(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.advisor_delete_member_profile(uuid, uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
