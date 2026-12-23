-- ChoirLog: 楽曲データベースの「編成」と「伴奏」を分離
-- Supabase SQL Editor で実行（再実行可）
ALTER TABLE public.repertoire_items ADD COLUMN IF NOT EXISTS accompaniment text NOT NULL DEFAULT ''::text;

-- 既存データの仕分け（未設定の行のみ）
-- 1) 「ピアノ」を含む → piano
UPDATE public.repertoire_items
SET accompaniment = 'piano'
WHERE accompaniment = '' AND voicing ~* '(ピアノ|piano)';

-- 2) ピアノ表記なしで編成あり → acapella（無伴奏）
UPDATE public.repertoire_items
SET accompaniment = 'acapella'
WHERE accompaniment = '' AND btrim(voicing) <> '';

-- 3) 編成文字列から「、ピアノ」を除去
UPDATE public.repertoire_items
SET voicing = btrim(regexp_replace(voicing, '[、,\s]*(ピアノ伴奏|ピアノ|piano)', '', 'gi'), '、, ')
WHERE voicing ~* '(ピアノ|piano)';

-- 確認用
SELECT voicing, accompaniment, count(*) FROM public.repertoire_items GROUP BY 1, 2 ORDER BY 3 DESC;
