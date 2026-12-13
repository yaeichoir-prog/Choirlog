// 毎日23:00(JST) 自動課題化バッチ（GitHub Actions から実行）
// 必要な環境変数: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, GEMINI_API_KEY
// ロジックは supabase/functions/gemini-assist/index.ts の consolidateTasks と同等（変更時は両方更新）
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const GEMINI_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI_MODELS = [
  process.env.GEMINI_MODEL_PRIMARY || 'gemini-3.8-flash',
  process.env.GEMINI_MODEL_FALLBACK || 'gemini-flash-latest',
].filter((m, i, arr) => m && arr.indexOf(m) === i);
if (!SUPABASE_URL || !SERVICE_KEY || !GEMINI_KEY) {
  console.error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / GEMINI_API_KEY が未設定です');
  process.exit(1);
}

const TAGS = ['発声', '音程', 'リズム', '言葉', '表現', 'その他'];
const LOCK_KEY = 'consolidate_tasks';
const LOCK_TTL_MS = 3 * 60 * 1000;
const MAX_CALLS = 30;
const CHUNK = 40;
const MODE = 'cron';

const HEAD = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' };

async function rest(method, path, body, prefer) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: { ...HEAD, ...(prefer ? { Prefer: prefer } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const txt = await res.text();
  if (!res.ok) throw new Error(`${method} ${path.split('?')[0]} -> ${res.status} ${txt.slice(0, 200)}`);
  return txt ? JSON.parse(txt) : null;
}

const inList = ids => `in.(${ids.map(i => `"${String(i).replace(/"/g, '')}"`).join(',')})`;

async function acquireLock() {
  await rest('POST', 'app_locks?on_conflict=lock_key', { lock_key: LOCK_KEY }, 'resolution=ignore-duplicates');
  const cutoff = new Date(Date.now() - LOCK_TTL_MS).toISOString();
  const rows = await rest(
    'PATCH',
    `app_locks?lock_key=eq.${LOCK_KEY}&or=(locked_at.is.null,locked_at.lt.${encodeURIComponent(cutoff)})`,
    { locked_at: new Date().toISOString(), locked_by: MODE },
    'return=representation'
  );
  return Array.isArray(rows) && rows.length > 0;
}

async function releaseLock() {
  await rest('PATCH', `app_locks?lock_key=eq.${LOCK_KEY}`, { locked_at: null, locked_by: null });
}

const SYSTEM = `あなたは合唱部の練習つぶやきを「練習課題」に整理するアシスタントです。
- 1つのつぶやきに複数の観点があれば、課題を分解する。雑談・感想のみのつぶやきは課題にしない。
- 複数つぶやき間で同じ小節・同じ趣旨のものは1課題に統合し、source_post_ids に該当する全つぶやきIDを含める。
- 既存の未完了課題と実質同じ内容なら action="merge" とし、existing_task_id にその課題IDを指定、detail には追記したい内容を書く。新規は action="create"、existing_task_id=null。
- measure は小節番号を単一 "45" または範囲 "12-16" の形式で抽出し、measure_sort には開始小節の整数を入れる。小節指定がなければ measure=null, measure_sort=9999。拍数・回数・テンポ・ページ数を小節番号と誤認しない。
- tags は「発声」「音程」「リズム」「言葉」「表現」「その他」から1〜2個のみ。
- title は課題の要約を1行で。detail は具体的な練習ポイント・補足。`;

const SCHEMA = {
  type: 'object',
  properties: {
    tasks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['create', 'merge'] },
          existing_task_id: { type: 'string', nullable: true },
          title: { type: 'string' },
          detail: { type: 'string' },
          measure: { type: 'string', nullable: true },
          measure_sort: { type: 'integer' },
          tags: { type: 'array', items: { type: 'string', enum: TAGS } },
          source_post_ids: { type: 'array', items: { type: 'string' } }
        },
        required: ['action', 'existing_task_id', 'title', 'detail', 'measure', 'measure_sort', 'tags', 'source_post_ids']
      }
    }
  },
  required: ['tasks']
};

async function callGemini(prompt) {
  for (const model of GEMINI_MODELS) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(GEMINI_KEY)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: SYSTEM }] },
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema: SCHEMA }
          })
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { console.warn(`Gemini ${model}: ${data?.error?.message || res.status}`); continue; }
      return JSON.parse(String(data?.candidates?.[0]?.content?.parts?.[0]?.text || ''));
    } catch (e) {
      console.warn(`Gemini ${model} parse/network error: ${e.message}`);
    }
  }
  return null; // 失敗時は未処理のまま残す
}

function normalizeMeasure(it) {
  const mm = String(it.measure ?? '').trim().match(/^(\d{1,4})(?:\s*[-〜~]\s*(\d{1,4}))?$/);
  const measure = mm ? (mm[2] ? `${mm[1]}-${mm[2]}` : mm[1]) : null;
  const start = mm ? parseInt(mm[1], 10) : 9999;
  const raw = Number(it.measure_sort);
  const sort = measure && Number.isInteger(raw) && raw > 0 ? raw : (measure && start > 0 ? start : 9999);
  return { measure, sort };
}

async function run() {
  if (!(await acquireLock())) {
    console.log('現在整理処理を実行中です。スキップします。');
    return;
  }
  const result = { created: 0, merged: 0, processed: 0, failed: 0, remaining: 0 };
  try {
    const pend = await rest(
      'GET',
      'memos?select=id,song_id,section,raw_text,summary,created_at&is_processed_to_task=eq.false&kind=eq.song&scope=neq.personal&song_id=neq.&order=created_at.asc&limit=1000'
    );
    const songs = await rest('GET', 'songs?select=id,title');
    const title = new Map(songs.map(s => [s.id, s.title]));
    const all = pend.filter(m => title.has(m.song_id));
    if (!all.length) { console.log('未整理のつぶやきは0件です。Gemini APIは呼びません。'); return; }

    const text = m => String(m.summary || m.raw_text || '').trim();
    const blank = all.filter(m => !text(m) || /^🎙️/.test(String(m.raw_text || '')));
    if (blank.length) {
      await rest('PATCH', `memos?id=${inList(blank.map(m => m.id))}`, { is_processed_to_task: true, processed_at: new Date().toISOString() });
    }
    const targets = all.filter(m => !blank.includes(m));

    const bySong = new Map();
    targets.forEach(m => { if (!bySong.has(m.song_id)) bySong.set(m.song_id, []); bySong.get(m.song_id).push(m); });

    let calls = 0;
    for (const [songId, list] of bySong) {
      for (let off = 0; off < list.length; off += CHUNK) {
        if (calls >= MAX_CALLS) { result.remaining += list.length - off; break; }
        const chunk = list.slice(off, off + CHUNK);
        const open = await rest('GET', `tasks?select=id,title,detail,measure,tags,source_post_ids&song_id=eq.${encodeURIComponent(songId)}&status=eq.open`);
        const prompt = `曲: ${title.get(songId)}\n\n【既存の未完了課題】\n${JSON.stringify(open.map(t => ({ id: t.id, title: t.title, detail: t.detail, measure: t.measure })))}\n\n【未整理のつぶやき】\n${JSON.stringify(chunk.map(m => ({ id: m.id, section: m.section || null, text: text(m).slice(0, 500) })))}`;
        calls++;
        const out = await callGemini(prompt);
        if (!out || !Array.isArray(out.tasks)) { result.failed += chunk.length; continue; }

        const chunkIds = new Set(chunk.map(m => m.id));
        const openById = new Map(open.map(t => [t.id, t]));
        let ok = true;
        for (const it of out.tasks) {
          const src = [...new Set((Array.isArray(it.source_post_ids) ? it.source_post_ids.map(String) : []).filter(id => chunkIds.has(id)))];
          const ttl = String(it.title || '').trim();
          if (!ttl || !src.length) continue;
          const detail = String(it.detail || '').trim();
          const { measure, sort } = normalizeMeasure(it);
          const tags = [...new Set((Array.isArray(it.tags) ? it.tags : []).filter(t => TAGS.includes(t)))].slice(0, 2);
          if (!tags.length) tags.push('その他');
          const ex = it.action === 'merge' && it.existing_task_id ? openById.get(String(it.existing_task_id)) : null;
          try {
            if (ex) {
              const exDetail = String(ex.detail || '');
              const nextDetail = detail && !exDetail.includes(detail) ? (exDetail ? `${exDetail}\n${detail}` : detail) : exDetail;
              const nextSrc = [...new Set([...(ex.source_post_ids || []), ...src])];
              await rest('PATCH', `tasks?id=eq.${ex.id}`, { detail: nextDetail, source_post_ids: nextSrc, updated_at: new Date().toISOString() });
              ex.detail = nextDetail; ex.source_post_ids = nextSrc;
              result.merged++;
            } else {
              await rest('POST', 'tasks', { song_id: songId, title: ttl, detail, measure, measure_sort: sort, tags, source_post_ids: src, status: 'open', created_by_mode: MODE });
              result.created++;
            }
          } catch (e) { console.error(e.message); ok = false; }
        }
        if (!ok) { result.failed += chunk.length; continue; }
        try {
          await rest('PATCH', `memos?id=${inList([...chunkIds])}`, { is_processed_to_task: true, processed_at: new Date().toISOString() });
          result.processed += chunk.length;
        } catch (e) { console.error(e.message); result.failed += chunk.length; }
      }
    }
  } finally {
    try { await releaseLock(); } catch (e) { console.error('ロック解放失敗:', e.message); }
    console.log('結果:', JSON.stringify(result));
  }
  if (result.failed > 0) process.exitCode = 1;
}

run().catch(e => { console.error(e); process.exit(1); });
