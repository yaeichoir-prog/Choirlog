-- ChoirLog 重複課題整理SQL（2026-12-25）
-- 対象: 『冬の底で』3組（追記案の重複レコード化）、『Salve Regina』1組（同一つぶやき由来の完全重複）
-- べき等設計: 重複側レコードが存在する場合のみ追記・統合し、重複側を削除する。

BEGIN;

-- 1. 冬の底で（1小節）：9bb63624 -> 095b84f6 へ統合
UPDATE public.tasks AS dst
SET
  detail = CASE
    WHEN COALESCE(dst.detail, '') LIKE '%どこまでも、%' THEN dst.detail
    ELSE TRIM(BOTH E'\n' FROM COALESCE(dst.detail, '') || E'\n' || '「どこまでも、」は遠くを見据えて声を遠くに運び、「に」の減衰が早すぎて萎んで聞こえないよう注意する。')
  END,
  tags = (
    SELECT COALESCE(array_agg(DISTINCT x), ARRAY[]::text[])
    FROM unnest(COALESCE(dst.tags, ARRAY[]::text[]) || COALESCE(src.tags, ARRAY[]::text[])) AS x
    WHERE COALESCE(x, '') <> ''
  ),
  source_post_ids = (
    SELECT COALESCE(array_agg(DISTINCT x), ARRAY[]::text[])
    FROM unnest(COALESCE(dst.source_post_ids, ARRAY[]::text[]) || COALESCE(src.source_post_ids, ARRAY[]::text[])) AS x
    WHERE COALESCE(x, '') <> ''
  ),
  updated_at = now()
FROM public.tasks AS src
WHERE dst.id = '095b84f6-0b92-4c70-968e-07ba20c34377'
  AND src.id = '9bb63624-d817-4fe2-8508-9db293cda736';

DELETE FROM public.tasks
WHERE id = '9bb63624-d817-4fe2-8508-9db293cda736'
  AND EXISTS (SELECT 1 FROM public.tasks WHERE id = '095b84f6-0b92-4c70-968e-07ba20c34377');

-- 2. 冬の底で（10小節）：c5e25a5f -> 3735d43b へ統合
UPDATE public.tasks AS dst
SET
  detail = CASE
    WHEN COALESCE(dst.detail, '') LIKE '%1回目はもっと戸惑いの雰囲気%' THEN dst.detail
    ELSE TRIM(BOTH E'\n' FROM COALESCE(dst.detail, '') || E'\n' || '1回目はもっと戸惑いの雰囲気を持ち、雰囲気をしっかり変えられるように歌う。')
  END,
  tags = (
    SELECT COALESCE(array_agg(DISTINCT x), ARRAY[]::text[])
    FROM unnest(COALESCE(dst.tags, ARRAY[]::text[]) || COALESCE(src.tags, ARRAY[]::text[])) AS x
    WHERE COALESCE(x, '') <> ''
  ),
  source_post_ids = (
    SELECT COALESCE(array_agg(DISTINCT x), ARRAY[]::text[])
    FROM unnest(COALESCE(dst.source_post_ids, ARRAY[]::text[]) || COALESCE(src.source_post_ids, ARRAY[]::text[])) AS x
    WHERE COALESCE(x, '') <> ''
  ),
  updated_at = now()
FROM public.tasks AS src
WHERE dst.id = '3735d43b-9fdb-44b2-90be-dd6de7f9a29c'
  AND src.id = 'c5e25a5f-262d-4075-ab97-8149e093f904';

DELETE FROM public.tasks
WHERE id = 'c5e25a5f-262d-4075-ab97-8149e093f904'
  AND EXISTS (SELECT 1 FROM public.tasks WHERE id = '3735d43b-9fdb-44b2-90be-dd6de7f9a29c');

-- 3. 冬の底で（「あなたー」）：68d1c76f -> db31f095 へ統合
UPDATE public.tasks AS dst
SET
  detail = CASE
    WHEN COALESCE(dst.detail, '') LIKE '%参考音源を聞いてみる%' THEN dst.detail
    ELSE TRIM(BOTH E'\n' FROM COALESCE(dst.detail, '') || E'\n' || 'お化けにならないよう参考音源を聞いてみる。')
  END,
  tags = (
    SELECT COALESCE(array_agg(DISTINCT x), ARRAY[]::text[])
    FROM unnest(COALESCE(dst.tags, ARRAY[]::text[]) || COALESCE(src.tags, ARRAY[]::text[])) AS x
    WHERE COALESCE(x, '') <> ''
  ),
  source_post_ids = (
    SELECT COALESCE(array_agg(DISTINCT x), ARRAY[]::text[])
    FROM unnest(COALESCE(dst.source_post_ids, ARRAY[]::text[]) || COALESCE(src.source_post_ids, ARRAY[]::text[])) AS x
    WHERE COALESCE(x, '') <> ''
  ),
  updated_at = now()
FROM public.tasks AS src
WHERE dst.id = 'db31f095-375b-4440-861b-e9d449bdc0b8'
  AND src.id = '68d1c76f-7867-4d91-82ce-2f9ef99c57ee';

DELETE FROM public.tasks
WHERE id = '68d1c76f-7867-4d91-82ce-2f9ef99c57ee'
  AND EXISTS (SELECT 1 FROM public.tasks WHERE id = 'db31f095-375b-4440-861b-e9d449bdc0b8');

-- 4. Salve Regina：41d198fb -> c7488582 へ source_post_ids を統合して削除
UPDATE public.tasks AS dst
SET
  source_post_ids = (
    SELECT COALESCE(array_agg(DISTINCT x), ARRAY[]::text[])
    FROM unnest(COALESCE(dst.source_post_ids, ARRAY[]::text[]) || COALESCE(src.source_post_ids, ARRAY[]::text[])) AS x
    WHERE COALESCE(x, '') <> ''
  ),
  updated_at = now()
FROM public.tasks AS src
WHERE dst.id = 'c7488582-d103-4864-b5ed-c754b7825c49'
  AND src.id = '41d198fb-dc83-4e4b-96b8-07b3d7aa2afa';

DELETE FROM public.tasks
WHERE id = '41d198fb-dc83-4e4b-96b8-07b3d7aa2afa'
  AND EXISTS (SELECT 1 FROM public.tasks WHERE id = 'c7488582-d103-4864-b5ed-c754b7825c49');

COMMIT;

-- 確認クエリ（冬の底で=11件、Salve Regina=2件になることを確認）
SELECT s.title AS song_title, count(*) AS task_count
FROM public.tasks t
JOIN public.songs s ON s.id = t.song_id
WHERE s.title IN ('冬の底で', 'Salve Regina')
GROUP BY s.title
ORDER BY s.title;
