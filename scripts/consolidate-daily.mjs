// 毎日03:00(JST) 夜間AI整理・見直しバッチ（GitHub Actions から実行）
// 必要な環境変数: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// 任意環境変数: GEMINI_API_KEY（未設定時は Supabase public.app_secrets の gemini_api_key から自動取得）
// 任意環境変数: FORCE_ALL ('true' で直近変化がない現役曲も全曲見直し)
// ロジック方針は supabase/functions/gemini-assist/index.ts と統一（変更時は両方更新）
import fs from 'node:fs';

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SERVICE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
let GEMINI_KEY = (process.env.GEMINI_API_KEY || '').trim();
const FORCE_ALL = String(process.env.FORCE_ALL || '').toLowerCase() === 'true';
const GEMINI_MODELS = [
  process.env.GEMINI_MODEL_PRIMARY || 'gemini-flash-latest',
  process.env.GEMINI_MODEL_FALLBACK || 'gemini-flash-lite-latest',
].filter((m, i, arr) => m && arr.indexOf(m) === i);

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY が未設定です');
  process.exit(1);
}

const TAGS = ['発声', '音程', 'リズム', '言葉', '表現', 'その他'];
const LOCK_KEY = 'consolidate_tasks';
const LOCK_TTL_MS = 15 * 60 * 1000; // ジョブ最大実行時間(15分)に合わせて延長
const LOCK_REFRESH_INTERVAL_MS = 2 * 60 * 1000; // 実行中は2分おきにロック時刻を延長
const GEMINI_TIMEOUT_MS = 60_000; // 1リクエスト最大60秒で打ち切り無応答ハングを防止
const MAX_CALLS = 30;
const CHUNK = 40;
const CALL_INTERVAL_MS = 3500; // 無料枠RPM制限(429)回避のための呼び出し間隔
const RECENT_WINDOW_MS = 26 * 60 * 60 * 1000; // 直近26時間以内に動きがあった曲を差分見直し
const MODE = 'cron';

const HEAD = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let lastCallAt = 0;
let lastLockRefreshAt = 0;
const warningLogs = [];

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
  const nowIso = new Date().toISOString();
  const rows = await rest(
    'PATCH',
    `app_locks?lock_key=eq.${LOCK_KEY}&or=(locked_at.is.null,locked_at.lt.${encodeURIComponent(cutoff)})`,
    { locked_at: nowIso, locked_by: MODE },
    'return=representation'
  );
  if (Array.isArray(rows) && rows.length > 0) {
    lastLockRefreshAt = Date.now();
    return true;
  }
  return false;
}

async function refreshLockIfNeeded() {
  if (Date.now() - lastLockRefreshAt < LOCK_REFRESH_INTERVAL_MS) return;
  try {
    await rest(
      'PATCH',
      `app_locks?lock_key=eq.${LOCK_KEY}&locked_by=eq.${MODE}`,
      { locked_at: new Date().toISOString() }
    );
    lastLockRefreshAt = Date.now();
  } catch (e) {
    console.warn('ロック延長失敗:', e.message);
  }
}

async function releaseLock() {
  await rest('PATCH', `app_locks?lock_key=eq.${LOCK_KEY}`, { locked_at: null, locked_by: null });
}

async function resolveGeminiKey() {
  if (GEMINI_KEY) return GEMINI_KEY;
  try {
    const rows = await rest('GET', 'app_secrets?select=value&key=eq.gemini_api_key&limit=1');
    const fetched = Array.isArray(rows) && rows[0]?.value ? String(rows[0].value).trim() : '';
    if (fetched) {
      GEMINI_KEY = fetched;
      console.log('GEMINI_API_KEY を Supabase app_secrets から取得しました');
      return GEMINI_KEY;
    }
  } catch (e) {
    console.warn('app_secrets からの GEMINI_API_KEY 取得に失敗:', e.message);
  }
  return '';
}

async function saveBatchStatus(statusObj) {
  try {
    await rest(
      'POST',
      'app_meta?on_conflict=key',
      {
        key: 'nightly_batch_status',
        value: statusObj,
        updated_at: new Date().toISOString()
      },
      'resolution=merge-duplicates'
    );
  } catch (e) {
    console.warn('nightly_batch_status 保存失敗:', e.message);
  }
}

// ---- Phase A: 新規つぶやき → 課題化 ----
const CONSOLIDATE_SYSTEM = `あなたは合唱部の練習つぶやきを「練習課題」に整理するアシスタントです。
【基本方針】
- 雑談・感想・事務連絡・具体性のない発言は課題にしない。
- 1つのつぶやきに複数の小節や異なる観点がある場合は分解する。
- 複数つぶやき間で同じ小節帯・同じ技術課題は1課題に統合し、source_post_ids に該当する全IDを入れる。
- 既存の未完了課題と実質同じ内容なら必ず action="merge" とし、existing_task_id にそのIDを指定、detail には追記すべき新しい要点のみを書く（重複文は書かない）。新規のみ action="create"、existing_task_id=null。
【形式制約】
- measure: 単一 "45" または範囲 "12-16"。指定がなければ null。拍数・回数・テンポ・ページ数を小節番号と誤認しない。推測で小節番号を作らない。
- measure_sort: 開始小節の整数（指定なしは 9999）。
- tags: 「発声」「音程」「リズム」「言葉」「表現」「その他」から1〜2個。
- title: 25〜30字以内の簡潔な課題要約（1行）。
- detail: 80字以内の具体的な練習ポイント・補足。`;

const CONSOLIDATE_SCHEMA = {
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

// ---- Phase B: 既存未達課題の重複見直し ＋ 進度要約 ＋ マイルストーン下書き（1曲1リクエスト） ----
const NIGHTLY_REVIEW_SYSTEM = `あなたは高校合唱部の練習計画を夜間に見直すアシスタントです。
与えられた1曲分の未完了課題・既存マイルストーン・直近の完了数から、以下3点を1回の出力で返してください。
1. merges（重複課題の統合）:
   - 同じ小節帯かつ同じ趣旨の未完了課題が複数ある場合のみ統合案を出す。無理に統合せず、重複がなければ空配列 []。
   - keep_id に残す課題ID、drop_ids に統合して消す課題ID配列（keep_idは含めない）、merged_title（30字以内）、merged_detail（80字以内）を指定。
   - 与えられた課題IDのみを使用すること。
2. progress_summary（進度と優先ポイント）:
   - 現在の課題状況と次に優先すべき練習ポイントを1〜2文（100字以内）で簡潔にまとめる。
3. proposals（マイルストーン案の下書き）:
   - 未完了課題（mergesのdrop_idsは除外しkeep_idを使う）が1件以上ある場合、練習計画としてまとまりの良い1〜3個のマイルストーン案にまとめる（課題が1件のみの場合も、その1件で1つのマイルストーン案を必ず作成する）。0件なら空配列 []。
   - セクション単位（例：「1〜32小節の音程・リズム固め」）や分野単位（例：「ブレスと発声の統一」）など、課題の偏りに応じて分け方を選ぶ。
   - 各課題は原則1つの案にのみ含める。task_ids には与えられた有効なIDのみを使う。
   - title は20〜25字以内、description は1文（60字以内）、rationale は分け方の理由を1文（60字以内）。`;

const NIGHTLY_REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    merges: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          keep_id: { type: 'string' },
          drop_ids: { type: 'array', items: { type: 'string' } },
          merged_title: { type: 'string' },
          merged_detail: { type: 'string' }
        },
        required: ['keep_id', 'drop_ids', 'merged_title', 'merged_detail']
      }
    },
    progress_summary: { type: 'string' },
    proposals: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          description: { type: 'string' },
          rationale: { type: 'string' },
          task_ids: { type: 'array', items: { type: 'string' } }
        },
        required: ['title', 'description', 'rationale', 'task_ids']
      }
    }
  },
  required: ['merges', 'progress_summary', 'proposals']
};

function recordWarn(msg) {
  console.warn(msg);
  if (warningLogs.length < 25) warningLogs.push(msg);
}

function writeGitHubSummary({ statusCode, statusMsg, result, startedAt, finishedAt }) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  const icon = statusCode === 'ok' ? '✅' : (statusCode === 'partial' || statusCode === 'skipped' ? '⚠️' : '❌');
  const lines = [
    `### ${icon} ChoirLog Nightly AI Review (${statusCode})`,
    '',
    `- **メッセージ**: ${statusMsg}`,
    `- **実行時刻**: ${startedAt} 〜 ${finishedAt}`,
    '',
    '| 指標 | 件数 |',
    '| :--- | ---: |',
    `| Gemini 呼び出し (calls / 成功) | ${result.calls} / ${result.succeededCalls ?? 0} |`,
    `| 失敗件数 (failed) | ${result.failed} |`,
    `| 次回持越し (remaining) | ${result.remaining} |`,
    `| 新規課題作成 (created) | ${result.created} |`,
    `| 既存課題へ追記 (merged) | ${result.merged} |`,
    `| 処理済みつぶやき (processed) | ${result.processed} |`,
    `| 重複課題統合 (deduped) | ${result.deduped} |`,
    `| マイルストーン下書き更新曲数 (draftedSongs) | ${result.draftedSongs} |`,
    ''
  ];
  if (warningLogs.length) {
    lines.push('<details><summary>Gemini リトライ・警告ログ</summary>', '', '```text', ...warningLogs, '```', '</details>', '');
  }
  try {
    fs.appendFileSync(summaryPath, lines.join('\n') + '\n', 'utf8');
  } catch (e) {
    console.warn('GITHUB_STEP_SUMMARY 出力失敗:', e.message);
  }
}

async function callGemini(system, prompt, schema) {
  await refreshLockIfNeeded();
  const wait = CALL_INTERVAL_MS - (Date.now() - lastCallAt);
  if (wait > 0) await sleep(wait);
  lastCallAt = Date.now();

  for (const model of GEMINI_MODELS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(GEMINI_KEY)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: system }] },
              contents: [{ role: 'user', parts: [{ text: prompt }] }],
              generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema: schema }
            })
          }
        );
        const data = await res.json().catch(() => ({}));
        const isTransientHttp = res.status === 429 || res.status === 500 || res.status === 502 || res.status === 503 || res.status === 504;
        if (isTransientHttp && attempt === 0) {
          const backoffMs = res.status === 429 ? 12000 : 6000;
          recordWarn(`Gemini ${model}: HTTP ${res.status} (${data?.error?.message || 'transient'}), waiting ${backoffMs / 1000}s before retry...`);
          await sleep(backoffMs);
          lastCallAt = Date.now();
          continue;
        }
        if (!res.ok) {
          recordWarn(`Gemini ${model}: ${data?.error?.message || res.status}`);
          break;
        }
        const rawText = String(data?.candidates?.[0]?.content?.parts?.[0]?.text || '');
        return JSON.parse(rawText);
      } catch (e) {
        const isTimeout = e?.name === 'TimeoutError' || e?.name === 'AbortError';
        const reason = isTimeout ? `timeout after ${GEMINI_TIMEOUT_MS}ms` : e.message;
        recordWarn(`Gemini ${model} ${isTimeout ? 'timeout' : 'parse/network error'}: ${reason}`);
        if ((isTimeout || /fetch failed|network|socket|ECONNRESET/i.test(String(e?.message || ''))) && attempt === 0) {
          await sleep(5000);
          lastCallAt = Date.now();
          continue;
        }
        break;
      }
    }
  }
  return null;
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
  const startedAt = new Date().toISOString();
  const key = await resolveGeminiKey();
  if (!key) {
    const msg = 'GEMINI_API_KEY が未設定です（GitHub Secrets またはアプリの Gemini AI設定を確認してください）';
    console.error(msg);
    await saveBatchStatus({ ran_at: startedAt, status: 'error', message: msg });
    process.exit(1);
  }

  if (!(await acquireLock())) {
    const msg = '現在整理処理を実行中のためスキップしました';
    console.log(msg);
    await saveBatchStatus({ ran_at: startedAt, status: 'skipped', message: msg });
    return;
  }
  const result = {
    created: 0,
    merged: 0,
    processed: 0,
    deduped: 0,
    draftedSongs: 0,
    calls: 0,
    succeededCalls: 0,
    failed: 0,
    remaining: 0
  };
  let statusCode = 'ok';
  let statusMsg = '';
  try {
    const songs = await rest('GET', 'songs?select=id,title,active');
    const songMap = new Map(songs.map(s => [s.id, s]));
    const touchedSongs = new Set();

    // ---- Phase A: 未整理つぶやきの課題化 ----
    const pend = await rest(
      'GET',
      'memos?select=id,song_id,section,raw_text,summary,tags,created_at&is_processed_to_task=eq.false&kind=eq.song&scope=neq.personal&scope=neq.advisor_only&song_id=neq.&order=created_at.asc&limit=1000'
    );
    const allMemos = (pend || []).filter(m => songMap.has(m.song_id));
    const memoText = m => String(m.summary || m.raw_text || '').trim();
    const blank = allMemos.filter(m => !memoText(m) || /^(🎙️|📎)/.test(String(m.raw_text || '')));
    if (blank.length) {
      await rest('PATCH', `memos?id=${inList(blank.map(m => m.id))}`, { is_processed_to_task: true, processed_at: new Date().toISOString() });
    }
    const targets = allMemos.filter(m => !blank.includes(m));

    const bySong = new Map();
    targets.forEach(m => {
      if (!bySong.has(m.song_id)) bySong.set(m.song_id, []);
      bySong.get(m.song_id).push(m);
    });

    for (const [songId, list] of bySong) {
      for (let off = 0; off < list.length; off += CHUNK) {
        if (result.calls >= MAX_CALLS) { result.remaining += list.length - off; break; }
        const chunk = list.slice(off, off + CHUNK);
        const open = await rest('GET', `tasks?select=id,title,detail,measure,tags,source_post_ids,review_status&song_id=eq.${encodeURIComponent(songId)}&status=eq.open`);
        const prompt = `曲: ${songMap.get(songId).title}\n\n【既存の未完了課題】\n${JSON.stringify(open.map(t => ({ id: t.id, title: t.title, detail: String(t.detail || '').slice(0, 100), measure: t.measure })))}\n\n【未整理のつぶやき（タグ付与済）】\n${JSON.stringify(chunk.map(m => ({ id: m.id, section: m.section || null, tags: Array.isArray(m.tags) ? m.tags : [], text: memoText(m).slice(0, 350) })))}`;
        result.calls++;
        const out = await callGemini(CONSOLIDATE_SYSTEM, prompt, CONSOLIDATE_SCHEMA);
        if (!out || !Array.isArray(out.tasks)) { result.failed += chunk.length; continue; }
        result.succeededCalls++;

        const chunkIds = new Set(chunk.map(m => m.id));
        const openById = new Map(open.map(t => [t.id, t]));
        let ok = true;
        for (const it of out.tasks) {
          const src = [...new Set((Array.isArray(it.source_post_ids) ? it.source_post_ids.map(String) : []).filter(id => chunkIds.has(id)))];
          const ttl = String(it.title || '').trim().slice(0, 60);
          if (!ttl || !src.length) continue;
          const detail = String(it.detail || '').trim().slice(0, 200);
          const { measure, sort } = normalizeMeasure(it);
          const tags = [...new Set((Array.isArray(it.tags) ? it.tags : []).filter(t => TAGS.includes(t)))].slice(0, 2);
          if (!tags.length) tags.push('その他');
          const ex = it.action === 'merge' && it.existing_task_id ? openById.get(String(it.existing_task_id)) : null;
          try {
            if (ex && ex.review_status === 'pending_review') {
              const exDetail = String(ex.detail || '');
              const nextDetail = detail && !exDetail.includes(detail) ? (exDetail ? `${exDetail}\n${detail}` : detail) : exDetail;
              const nextSrc = [...new Set([...(ex.source_post_ids || []), ...src])];
              await rest('PATCH', `tasks?id=eq.${ex.id}`, { detail: nextDetail, source_post_ids: nextSrc, updated_at: new Date().toISOString() });
              ex.detail = nextDetail; ex.source_post_ids = nextSrc;
              result.merged++;
            } else {
              const mergedDetail = ex
                ? (`【既存課題「${String(ex.title || '').slice(0, 30)}」への追記案】\n${detail}`).slice(0, 240)
                : detail;
              await rest('POST', 'tasks', {
                song_id: songId, title: ttl, detail: mergedDetail, measure, measure_sort: sort, tags,
                source_post_ids: src, status: 'open', created_by_mode: MODE, review_status: 'pending_review'
              });
              result.created++;
            }
          } catch (e) { console.error(e.message); ok = false; }
        }
        if (!ok) { result.failed += chunk.length; continue; }
        try {
          await rest('PATCH', `memos?id=${inList([...chunkIds])}`, { is_processed_to_task: true, processed_at: new Date().toISOString() });
          result.processed += chunk.length;
          touchedSongs.add(songId);
        } catch (e) { console.error(e.message); result.failed += chunk.length; }
      }
    }

    // ---- Phase B: 差分見直し（承認済課題のみ対象：重複統合 ＋ 進度要約 ＋ マイルストーン案下書き保存） ----
    const allTasks = await rest('GET', 'tasks?select=id,song_id,milestone_id,title,detail,measure,measure_sort,tags,source_post_ids,status,updated_at&review_status=eq.approved');
    const allMilestones = await rest('GET', 'milestones?select=id,song_id,title,due_date,status');
    let existingDrafts = [];
    try {
      existingDrafts = await rest('GET', 'milestone_drafts?select=song_id,status,generated_at');
    } catch (e) {
      console.warn('milestone_drafts テーブル未作成のため Phase B をスキップします:', e.message);
      return;
    }

    const draftBySong = new Map((existingDrafts || []).map(d => [d.song_id, d]));
    const recentCutoff = Date.now() - RECENT_WINDOW_MS;
    const tasksBySong = new Map();
    (allTasks || []).forEach(t => {
      if (!tasksBySong.has(t.song_id)) tasksBySong.set(t.song_id, []);
      tasksBySong.get(t.song_id).push(t);
    });
    const msBySong = new Map();
    (allMilestones || []).forEach(m => {
      if (m.status === 'archived') return;
      if (!msBySong.has(m.song_id)) msBySong.set(m.song_id, []);
      msBySong.get(m.song_id).push(m);
    });

    const reviewSongs = [];
    for (const s of songs) {
      if (s.active === false) continue;
      const st = tasksBySong.get(s.id) || [];
      const open = st.filter(t => t.status === 'open');
      if (open.length < 1) continue;
      const hasRecentTaskChange = st.some(t => t.updated_at && Date.parse(t.updated_at) >= recentCutoff);
      const hasNeverDrafted = !draftBySong.has(s.id);
      if (FORCE_ALL || touchedSongs.has(s.id) || hasRecentTaskChange || hasNeverDrafted) {
        reviewSongs.push(s);
      }
    }

    if (!reviewSongs.length) {
      if (result.calls === 0 && result.processed === 0 && result.failed === 0) {
        statusMsg = '差分なし（対象0曲）';
      }
      console.log('夜間見直しの対象曲は0曲です（差分なし）。');
      return;
    }

    for (const song of reviewSongs) {
      if (result.calls >= MAX_CALLS) { result.remaining++; break; }
      const st = tasksBySong.get(song.id) || [];
      const open = st.filter(t => t.status === 'open').sort((a, b) => a.measure_sort - b.measure_sort).slice(0, 80);
      const doneCount = st.filter(t => t.status === 'done').length;
      const msList = msBySong.get(song.id) || [];
      const msTitleById = new Map(msList.map(m => [m.id, m.title]));

      const prompt = `曲: ${song.title}
完了済み課題数: ${doneCount}件 / 未完了課題数: ${open.length}件
現在のアクティブマイルストーン: ${JSON.stringify(msList.filter(m => m.status === 'active').map(m => ({ title: m.title, due_date: m.due_date || null })))}

【未完了課題一覧(JSON)】
${JSON.stringify(open.map(t => ({
  id: t.id,
  measure: t.measure || null,
  tags: t.tags || [],
  title: t.title,
  detail: String(t.detail || '').slice(0, 80),
  current_milestone: t.milestone_id ? (msTitleById.get(t.milestone_id) || null) : null
})))}`;

      result.calls++;
      const out = await callGemini(NIGHTLY_REVIEW_SYSTEM, prompt, NIGHTLY_REVIEW_SCHEMA);
      if (!out) { result.failed++; continue; }
      result.succeededCalls++;

      const openById = new Map(open.map(t => [t.id, t]));
      const droppedIds = new Set();
      const stamp = new Date().toISOString();

      // 1. 重複課題の自動統合（安全チェック付き）
      for (const mg of (Array.isArray(out.merges) ? out.merges : [])) {
        const keepId = String(mg?.keep_id || '');
        const keep = openById.get(keepId);
        if (!keep || droppedIds.has(keepId)) continue;
        const drops = [...new Set((Array.isArray(mg?.drop_ids) ? mg.drop_ids.map(String) : [])
          .filter(id => id !== keepId && openById.has(id) && !droppedIds.has(id)))];
        if (!drops.length) continue;

        const mergedSrc = [...new Set([
          ...(Array.isArray(keep.source_post_ids) ? keep.source_post_ids : []),
          ...drops.flatMap(id => Array.isArray(openById.get(id)?.source_post_ids) ? openById.get(id).source_post_ids : [])
        ])];
        const nextTitle = String(mg?.merged_title || '').trim().slice(0, 60) || keep.title;
        const nextDetail = String(mg?.merged_detail || '').trim().slice(0, 200) || keep.detail;
        try {
          await rest('PATCH', `tasks?id=eq.${keepId}`, {
            title: nextTitle,
            detail: nextDetail,
            source_post_ids: mergedSrc,
            updated_at: stamp
          });
          await rest('DELETE', `tasks?id=${inList(drops)}`);
          drops.forEach(id => { droppedIds.add(id); openById.delete(id); });
          keep.title = nextTitle;
          keep.detail = nextDetail;
          keep.source_post_ids = mergedSrc;
          result.deduped += drops.length;
        } catch (e) {
          console.error(`重複統合失敗(${song.title}):`, e.message);
        }
      }

      // 2. マイルストーン案の下書き保存
      const validIds = new Set([...openById.keys()]);
      const used = new Set();
      const proposals = (Array.isArray(out.proposals) ? out.proposals : [])
        .map(p => {
          const tids = (Array.isArray(p?.task_ids) ? p.task_ids.map(String) : [])
            .filter(id => validIds.has(id) && !used.has(id));
          tids.forEach(id => used.add(id));
          return {
            title: String(p?.title || '').trim().slice(0, 60),
            description: String(p?.description || '').trim().slice(0, 160),
            rationale: String(p?.rationale || '').trim().slice(0, 160),
            task_ids: tids
          };
        })
        .filter(p => p.title && p.task_ids.length)
        .slice(0, 3);

      const summary = String(out.progress_summary || '').trim().slice(0, 200);
      if (proposals.length) {
        try {
          await rest(
            'POST',
            'milestone_drafts?on_conflict=song_id',
            {
              song_id: song.id,
              proposals,
              progress_summary: summary || null,
              status: 'pending',
              source_task_count: validIds.size,
              generated_at: stamp,
              updated_at: stamp
            },
            'resolution=merge-duplicates'
          );
          result.draftedSongs++;
        } catch (e) {
          console.error(`下書き保存失敗(${song.title}):`, e.message);
          result.failed++;
        }
      }
    }
  } catch (e) {
    statusCode = 'error';
    statusMsg = e instanceof Error ? e.message : String(e);
    throw e;
  } finally {
    const finishedAt = new Date().toISOString();
    try { await releaseLock(); } catch (e) { console.error('ロック解放失敗:', e.message); }
    const totalFailedRun = statusCode === 'ok' && result.calls > 0 && result.succeededCalls === 0 && result.failed > 0;
    if (statusCode === 'ok' && result.failed > 0) {
      statusCode = totalFailedRun ? 'error' : 'partial';
    }
    const finalMessage = statusMsg || (
      totalFailedRun
        ? `全リクエスト失敗(${result.failed}件)`
        : (result.failed > 0 ? `一部失敗(${result.failed}件・次回再試行)` : '正常終了')
    );
    await saveBatchStatus({
      ran_at: finishedAt,
      status: statusCode,
      ...result,
      message: finalMessage
    });
    console.log('結果:', JSON.stringify(result));
    writeGitHubSummary({ statusCode, statusMsg: finalMessage, result, startedAt, finishedAt });

    if (statusCode === 'partial') {
      console.log(`::warning title=Nightly AI Partial (${result.failed} failed)::${finalMessage} - ${JSON.stringify(result)}`);
    } else if (totalFailedRun) {
      console.error(`::error title=Nightly AI All Calls Failed::${finalMessage} - ${JSON.stringify(result)}`);
      process.exitCode = 1;
    }
  }
}

run().catch(e => { console.error(e); process.exit(1); });
