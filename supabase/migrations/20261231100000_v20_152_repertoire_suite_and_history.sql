-- ============================================================================
-- ChoirLog Migration v20.152:
--   楽曲データベース（repertoire_items）へ「組曲名・曲順」「演奏・コンクール実績」カラムを追加し、
--   既存レコード（初期147曲＋新規追加曲すべて）から組曲情報と実績情報を自動分離・バックフィルする。
--   ※既に suite_name や performance_history に値がある行は上書きせず保護（冪等実行可能）。
-- 対象プロジェクト: hcqthvfcmbhyrhqacqwx
-- 作成日: 2026-12-31
-- ============================================================================

-- 1. カラム追加・インデックス作成（冪等）
ALTER TABLE public.repertoire_items
  ADD COLUMN IF NOT EXISTS suite_name text NOT NULL DEFAULT ''::text,
  ADD COLUMN IF NOT EXISTS suite_order integer,
  ADD COLUMN IF NOT EXISTS performance_history text NOT NULL DEFAULT ''::text;

CREATE INDEX IF NOT EXISTS idx_repertoire_items_suite_name
  ON public.repertoire_items (suite_name)
  WHERE suite_name <> '';

-- 2. 初期収録曲のうちスペース区切り等で誤爆しやすい既知組曲ケースを正確に分離（未設定行のみ）
UPDATE public.repertoire_items SET title = '原文 国破れて山河在り', suite_name = '超訳 恋愛詩集Ⅰ', suite_order = COALESCE(suite_order, 1), updated_at = now()
  WHERE id = 'rep_012' AND suite_name = '';
UPDATE public.repertoire_items SET title = '超訳 国破れて山河あり', suite_name = '超訳 恋愛詩集Ⅰ', suite_order = COALESCE(suite_order, 1), updated_at = now()
  WHERE id = 'rep_013' AND suite_name = '';
UPDATE public.repertoire_items SET title = '原文 夜露のように消え失せろ', suite_name = '超訳 恋愛詩集Ⅰ', updated_at = now()
  WHERE id = 'rep_014' AND suite_name = '';
UPDATE public.repertoire_items SET title = '超訳 夜露のように消え失せろ', suite_name = '超訳 恋愛詩集Ⅰ', updated_at = now()
  WHERE id = 'rep_015' AND suite_name = '';
UPDATE public.repertoire_items SET title = '影絵', suite_name = 'たましいのスケジュール', updated_at = now()
  WHERE id = 'rep_038' AND suite_name = '';
UPDATE public.repertoire_items SET title = 'たましいのスケジュール', suite_name = 'たましいのスケジュール', updated_at = now()
  WHERE id = 'rep_077' AND suite_name = '';
UPDATE public.repertoire_items SET title = '日ごとに', suite_name = '天草雅歌（第二集）', suite_order = COALESCE(suite_order, 1), updated_at = now()
  WHERE id = 'rep_057' AND suite_name = '';
UPDATE public.repertoire_items SET title = '鵠', suite_name = '天草雅歌（第二集）', suite_order = COALESCE(suite_order, 2), updated_at = now()
  WHERE id = 'rep_058' AND suite_name = '';
UPDATE public.repertoire_items SET title = 'さならずば', suite_name = '天草雅歌（第二集）', suite_order = COALESCE(suite_order, 3), updated_at = now()
  WHERE id = 'rep_059' AND suite_name = '';
UPDATE public.repertoire_items SET title = 'あなたのことを', suite_name = '終わりのない歌', updated_at = now()
  WHERE id = 'rep_075' AND suite_name = '';
UPDATE public.repertoire_items SET title = 'Tempestoso', suite_name = '天使のいる構図', suite_order = COALESCE(suite_order, 3), updated_at = now()
  WHERE id = 'rep_084' AND suite_name = '';
UPDATE public.repertoire_items SET title = 'Finale', suite_name = '天使のいる構図', suite_order = COALESCE(suite_order, 5), updated_at = now()
  WHERE id = 'rep_085' AND suite_name = '';
UPDATE public.repertoire_items SET title = '一詩人の最後の歌', suite_name = '新しい歌', updated_at = now()
  WHERE id = 'rep_092' AND suite_name = '';
UPDATE public.repertoire_items SET title = '祝福', suite_name = 'ティオの夜の旅', updated_at = now()
  WHERE id IN ('rep_109', 'rep_110') AND suite_name = '';
UPDATE public.repertoire_items SET title = '子守唄', suite_name = '立原道造の詩による小さなレクイエム', updated_at = now()
  WHERE id = 'rep_144' AND suite_name = '';
UPDATE public.repertoire_items SET title = '相聞', suite_name = '混声合唱のための「レクイエム」―人麻呂と古代歌謡、ミサ典礼文による―', suite_order = COALESCE(suite_order, 3), updated_at = now()
  WHERE id = 'rep_145' AND suite_name = '';

-- 3. song_attributes（練習曲属性）で紐づいている組曲情報をバックフィル（未設定行のみ）
DO $$
BEGIN
  IF to_regclass('public.song_attributes') IS NOT NULL THEN
    UPDATE public.repertoire_items ri
    SET
      suite_name = CASE WHEN ri.suite_name = '' THEN sa.suite_name ELSE ri.suite_name END,
      suite_order = COALESCE(ri.suite_order, sa.suite_order),
      updated_at = now()
    FROM (
      SELECT DISTINCT ON (meta_elem ->> 'repertoireId')
        (meta_elem ->> 'repertoireId') AS rep_id,
        btrim(sa0.suite_name) AS suite_name,
        sa0.suite_order
      FROM public.song_attributes sa0,
           LATERAL jsonb_array_elements(COALESCE(sa0.ref_links, '[]'::jsonb)) AS meta_elem
      WHERE (meta_elem ->> 'kind' = 'meta' OR meta_elem ->> 'id' = '__meta__')
        AND btrim(COALESCE(meta_elem ->> 'repertoireId', '')) <> ''
        AND btrim(COALESCE(sa0.suite_name, '')) <> ''
      ORDER BY (meta_elem ->> 'repertoireId'), sa0.updated_at DESC NULLS LAST
    ) sa
    WHERE ri.id = sa.rep_id
      AND ri.suite_name = '';
  END IF;
END $$;

-- 4. 汎用 PL/pgSQL スイープ（全レコード対象・組曲抽出 & 実績抽出）
DO $$
DECLARE
  rec record;
  v_title text;
  v_suite text;
  v_ord integer;
  v_ord_tok text;
  v_rest text;
  v_m text[];
  v_lines text[];
  v_line text;
  v_trim text;
  v_hist text[];
  v_keep text[];
  v_is_hist boolean;
  v_roman_map jsonb := '{
    "Ⅰ": 1, "Ⅱ": 2, "Ⅲ": 3, "Ⅳ": 4, "Ⅴ": 5, "Ⅵ": 6, "Ⅶ": 7, "Ⅷ": 8, "Ⅸ": 9, "Ⅹ": 10,
    "I": 1, "II": 2, "III": 3, "IV": 4, "V": 5, "VI": 6, "VII": 7, "VIII": 8, "IX": 9, "X": 10
  }'::jsonb;
  v_updated_suite integer := 0;
  v_updated_hist integer := 0;
BEGIN
  -- 4-1. 組曲名・曲順の自動抽出（suite_name = '' の行のみ）
  FOR rec IN
    SELECT id, title, suite_name, suite_order
    FROM public.repertoire_items
    WHERE btrim(COALESCE(suite_name, '')) = ''
      AND btrim(COALESCE(title, '')) <> ''
  LOOP
    v_title := btrim(rec.title);
    v_suite := '';
    v_ord := rec.suite_order;

    -- 先頭曲番（全角Ⅰ〜Ⅹ / 算用数字はスペース可、半角I〜Xは区切り記号必須）を一時抽出
    v_m := regexp_match(v_title, '^(?:([ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]|\d+)[\.\s．・]+|((?:X|IX|IV|VI{0,3}|I{1,3}))[\.．・]\s*)(.+)$');
    v_ord_tok := NULL;
    v_rest := v_title;
    IF v_m IS NOT NULL THEN
      v_ord_tok := COALESCE(v_m[1], v_m[2]);
      v_rest := btrim(v_m[3]);
    END IF;

    -- パターンA: 末尾（「組曲」より）
    v_m := regexp_match(v_rest, '^(.+?)\s*[（(]\s*[「『]([^」』]+)[」』]\s*(?:より)?\s*[）)]$');
    IF v_m IS NOT NULL THEN
      v_rest := btrim(v_m[1]);
      v_suite := btrim(regexp_replace(v_m[2], 'より$', ''));
    END IF;

    -- パターンB: 末尾 「組曲」より / 「組曲」
    IF v_suite = '' AND v_rest !~ '/' THEN
      v_m := regexp_match(v_rest, '^([^「『]+?)\s*[「『]([^」』]+)[」』]\s*(?:より)?$');
      IF v_m IS NOT NULL AND btrim(v_m[1]) !~ '(のための|組曲|曲集|合唱)$' THEN
        v_rest := btrim(v_m[1]);
        v_suite := btrim(regexp_replace(v_m[2], 'より$', ''));
      END IF;
    END IF;

    -- パターンC: 末尾 組曲名 より（例: 〇〇 新しい歌 より）
    IF v_suite = '' THEN
      v_m := regexp_match(v_rest, '^(.+?)\s+([^\s]+)\s*より$');
      IF v_m IS NOT NULL THEN
        v_rest := btrim(v_m[1]);
        v_suite := btrim(v_m[2]);
      END IF;
    END IF;

    -- パターンD: 末尾（組曲名） ※「全曲」「混声」等の注記は除外
    IF v_suite = '' THEN
      v_m := regexp_match(v_rest, '^(.+?)\s*[（(]([^）)]+)[）)]$');
      IF v_m IS NOT NULL AND btrim(v_m[2]) !~ '^(全曲|混声|女声|男声|同声|重唱|(?:混声|女声|男声|同声)[0-9０-９]+部|無伴奏|抜粋|ピアノ|アカペラ|ショート版|短縮版|一部あり|原調|移調|日本語版|原語版|ラテン語|英語版|編曲|再|全国.*|関東.*)$' THEN
        v_rest := btrim(v_m[1]);
        v_suite := btrim(regexp_replace(v_m[2], 'より$', ''));
      END IF;
    END IF;

    -- パターンE: 先頭「曲名」組曲名
    IF v_suite = '' THEN
      v_m := regexp_match(v_rest, '^[「『]([^」』]+)[」』]\s*(.+)$');
      IF v_m IS NOT NULL AND v_m[2] !~ '/' THEN
        v_rest := btrim(v_m[1]);
        v_suite := btrim(regexp_replace(v_m[2], 'より$', ''));
      END IF;
    END IF;

    IF v_suite <> '' AND v_rest <> '' THEN
      IF v_ord IS NULL AND v_ord_tok IS NOT NULL THEN
        IF v_ord_tok ~ '^\d+$' THEN
          v_ord := v_ord_tok::integer;
        ELSIF v_roman_map ? upper(v_ord_tok) THEN
          v_ord := (v_roman_map ->> upper(v_ord_tok))::integer;
        ELSIF v_roman_map ? v_ord_tok THEN
          v_ord := (v_roman_map ->> v_ord_tok)::integer;
        END IF;
      END IF;

      UPDATE public.repertoire_items
      SET title = v_rest,
          suite_name = v_suite,
          suite_order = v_ord,
          updated_at = now()
      WHERE id = rec.id
        AND btrim(COALESCE(suite_name, '')) = '';
      v_updated_suite := v_updated_suite + 1;
    END IF;
  END LOOP;

  -- 4-2. 備考(note)から演奏・コンクール実績行を performance_history へ自動分離（未設定行のみ）
  FOR rec IN
    SELECT id, note
    FROM public.repertoire_items
    WHERE btrim(COALESCE(performance_history, '')) = ''
      AND btrim(COALESCE(note, '')) <> ''
  LOOP
    v_lines := regexp_split_to_array(replace(rec.note, E'\r\n', E'\n'), E'\n');
    v_hist := ARRAY[]::text[];
    v_keep := ARRAY[]::text[];

    FOREACH v_line IN ARRAY v_lines LOOP
      v_trim := btrim(v_line);
      IF v_trim = '' THEN
        CONTINUE;
      END IF;
      v_is_hist := (
        v_trim ~ '^(19|20)\d{2}'
        OR v_trim ~ '(19|20)\d{2}.*(関東|全国|大会|コンクール|アンコン|高文連|Nコン|定演|卒演|演奏会|校外|総体|春|夏|冬|銀|金|銅)'
        OR v_trim ~ '^(弥栄|〇〇高校|合唱部).*(定演|卒演|姉妹校|校外|アンコン|高文連|演奏会|交流)'
        OR v_trim ~ '課題曲$'
      );
      IF v_is_hist THEN
        v_hist := array_append(v_hist, v_trim);
      ELSE
        v_keep := array_append(v_keep, v_trim);
      END IF;
    END LOOP;

    IF array_length(v_hist, 1) > 0 THEN
      UPDATE public.repertoire_items
      SET performance_history = array_to_string(v_hist, E'\n'),
          note = array_to_string(v_keep, E'\n'),
          updated_at = now()
      WHERE id = rec.id
        AND btrim(COALESCE(performance_history, '')) = '';
      v_updated_hist := v_updated_hist + 1;
    END IF;
  END LOOP;

  RAISE NOTICE '[v20_152] repertoire suite updated: %, performance_history updated: %', v_updated_suite, v_updated_hist;
END $$;

NOTIFY pgrst, 'reload schema';
