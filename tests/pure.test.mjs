import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function loadChoirPureContext() {
  const storage = new Map();
  const dummyEl = () => ({
    style: {},
    dataset: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {},
    removeEventListener() {},
    setAttribute() {},
    removeAttribute() {},
    getAttribute() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    appendChild() {},
    remove() {},
    focus() {}
  });

  const sandbox = {
    console,
    Date,
    Intl,
    Math,
    JSON,
    Map,
    Set,
    WeakMap,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    Promise,
    Uint8Array,
    ArrayBuffer,
    TextEncoder,
    TextDecoder,
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    encodeURIComponent,
    decodeURIComponent,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    localStorage: {
      getItem: k => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: k => storage.delete(k)
    },
    navigator: { onLine: true, userAgent: 'node-test' },
    location: { href: 'https://example.com/', origin: 'https://example.com', pathname: '/', reload() {} },
    history: { pushState() {}, replaceState() {} },
    addEventListener() {},
    removeEventListener() {},
    scrollTo() {},
    document: {
      title: 'ChoirLog',
      body: dummyEl(),
      documentElement: dummyEl(),
      activeElement: null,
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => dummyEl(),
      addEventListener() {},
      removeEventListener() {}
    },
    ChoirViews: {}
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;

  const ctx = vm.createContext(sandbox);
  for (const rel of ['js/core.js', 'js/memo_tags.js', 'js/record_diary.js', 'js/song_database.js', 'js/tasks.js', 'js/concert_sheet.js', 'js/event_schedule_builder.js', 'js/today_plans.js', 'js/accounting.js', 'js/accounting_vouchers.js', 'js/advisor_docs.js', 'js/parent_assembly.js']) {
    const abs = path.join(ROOT, rel);
    const code = fs.readFileSync(abs, 'utf8');
    vm.runInContext(code, ctx, { filename: rel });
  }
  sandbox.ChoirPure.__setTestDb = patch => {
    sandbox.__dbPatch = patch;
    vm.runInContext('Object.assign(db, globalThis.__dbPatch); db.milestonesLoaded = true; rebuildSongMilestones();', ctx);
  };
  sandbox.ChoirPure.__getSongMilestones = songId => {
    sandbox.__qSongId = songId;
    return vm.runInContext('((db.songs || []).find(s => s.id === globalThis.__qSongId) || {}).milestones || []', ctx);
  };
  sandbox.ChoirPure.__views = sandbox.ChoirViews;
  sandbox.ChoirPure.__window = sandbox;
  return sandbox.ChoirPure;
}

const Pure = loadChoirPureContext();

test('State factories create independent deep state trees (#18)', () => {
  const db1 = Pure.createInitialDb();
  const db2 = Pure.createInitialDb();
  db1.songs.push({ id: 's1' });
  db1.songMemoLoadState.s1 = 'loaded';
  assert.equal(db2.songs.length, 0);
  assert.equal(db2.songMemoLoadState.s1, undefined);
  assert.equal(db2.archiveMemosLoadState, 'idle');
  assert.equal(db2.archiveMemosHitLimit, false);

  const ui1 = Pure.createInitialUi();
  const ui2 = Pure.createInitialUi();
  ui1.recordTargets.push('s1');
  assert.equal(ui1.tab, 'today');
  assert.equal(ui2.recordTargets.length, 0);
});

test('JST date utilities and month-end clamping work independently of host TZ (#21)', () => {
  // 2026-05-01 00:30 JST === 2026-04-30 15:30 UTC
  const lateUtc = new Date('2026-04-30T15:30:00.000Z');
  assert.equal(Pure.getTodayISO(lateUtc), '2026-05-01');
  assert.equal(Pure.nowTimeStr(lateUtc), '00:30');
  assert.equal(Pure.getNowJstMinutes(lateUtc), 30);

  // Month-end overflow guard: Jan 31 + 1 month -> Feb 28 (or Feb 29 in leap year)
  assert.equal(Pure.addMonthsClampedISO('2026-01-31', 1), '2026-02-28');
  assert.equal(Pure.addMonthsClampedISO('2024-01-31', 1), '2024-02-29');
  assert.equal(Pure.addMonthsClampedISO('2026-03-31', -1), '2026-02-28');
  assert.equal(Pure.addMonthsClampedISO('2026-12-31', 2), '2027-02-28');

  assert.equal(Pure.offsetDateISO(1, '2026-02-28'), '2026-03-01');
  assert.equal(Pure.daysUntilFromBase('2026-05-10', '2026-05-01'), 9);
  assert.equal(Pure.getFiscalYearFromISO('2026-03-31'), 2025);
  assert.equal(Pure.getFiscalYearFromISO('2026-04-01'), 2026);
});

test('URL XSS guard and media URL parser handle YouTube, Drive, and malicious schemes (#20)', () => {
  assert.equal(Pure.safeHttpUrl('javascript:alert(1)'), '');
  assert.equal(Pure.safeHttpUrl('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(Pure.safeHttpUrl('  https://example.com/score.pdf  '), 'https://example.com/score.pdf');

  const yt = Pure.parseChoirMediaUrl('https://youtu.be/dQw4w9WgXcQ?t=1m30s');
  assert.equal(yt.valid, true);
  assert.equal(yt.provider, 'youtube');
  assert.equal(yt.startSec, 90);
  assert.match(yt.embedUrl, /youtube\.com\/embed\/dQw4w9WgXcQ\?.*start=90/);

  const gd = Pure.parseChoirMediaUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing');
  assert.equal(gd.valid, true);
  assert.equal(gd.provider, 'drive');
  assert.equal(gd.embedUrl, 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/preview');
});

test('CSV cell escaping neutralizes spreadsheet formula injection (#28/#41)', () => {
  assert.equal(Pure.escapeCsvCell('=CMD()'), `"'=CMD()"`);
  assert.equal(Pure.escapeCsvCell('+1+2'), `"'+1+2"`);
  assert.equal(Pure.escapeCsvCell('-SUM(A1:A2)'), `"'-SUM(A1:A2)"`);
  assert.equal(Pure.escapeCsvCell('@HYPERLINK("http://evil")'), `"'@HYPERLINK(""http://evil"")"`);
  assert.equal(Pure.escapeCsvCell('  =1+1'), `"'  =1+1"`);
  assert.equal(Pure.escapeCsvCell('大地讃頌'), '"大地讃頌"');
});

test('Japanese error formatter translates raw technical messages (#15)', () => {
  assert.match(Pure.formatErrorJP(new Error('Failed to fetch')), /通信できませんでした|オフライン/);
  assert.match(Pure.formatErrorJP({ message: 'JWT expired' }), /ログインの有効期限/);
  assert.match(Pure.formatErrorJP({ message: 'new row violates row-level security policy' }), /権限がありません/);
  assert.match(Pure.formatErrorJP({ message: '合言葉の試行回数が上限に達しました' }), /試行回数が上限/);
});

test('Pure memo submission builder enforces scope and exercise/song routing (#19)', () => {
  // Non-advisor cannot escalate dedicated event memo to advisor_only
  const evBuilt = Pure.buildMemoSubmissionRows({
    raw: 'ホール残響が2秒ほどある',
    practiceDate: '2026-08-10',
    selectEventId: 'ev_concours',
    isDedicatedEventMemo: true,
    eventTag: '会場・音響',
    eventScope: 'advisor_only',
    isAdvisorUser: false,
    authorId: 'u_member',
    authorProfile: { nickname: 'テスト部員', role: 'member' },
    getRowId: (_k, p) => `${p}_1`
  });
  assert.equal(evBuilt.rows.length, 1);
  assert.equal(evBuilt.rows[0].kind, 'event');
  assert.equal(evBuilt.rows[0].scope, 'all');

  // Auto-detect exercise cue when no song target is selected
  const exBuilt = Pure.buildMemoSubmissionRows({
    raw: 'リップロールとハミングで息の支えを確認',
    practiceDate: '2026-08-10',
    authorId: 'u_member',
    authorProfile: { nickname: 'テスト部員', role: 'member' },
    getRowId: (_k, p) => `${p}_2`
  });
  assert.equal(exBuilt.rows.length, 1);
  assert.equal(exBuilt.rows[0].kind, 'exercise');
});

test('CSV auto-decoder handles UTF-8 BOM and Shift_JIS bytes without mojibake (#41)', () => {
  // UTF-8 with BOM: "合唱"
  const utf8Body = new TextEncoder().encode('用途,編成,曲名\nコンクール,混声四部,合唱');
  const utf8WithBom = new Uint8Array(3 + utf8Body.length);
  utf8WithBom.set([0xEF, 0xBB, 0xBF], 0);
  utf8WithBom.set(utf8Body, 3);
  assert.equal(Pure.decodeCsvArrayBufferAuto(utf8WithBom), '用途,編成,曲名\nコンクール,混声四部,合唱');

  // Shift_JIS bytes for "音楽" (0x89 0xB9 0x8A 0x79) - invalid UTF-8 sequence, must fall back to Shift_JIS
  const sjisBytes = new Uint8Array([0x89, 0xB9, 0x8A, 0x79]);
  assert.equal(Pure.decodeCsvArrayBufferAuto(sjisBytes), '音楽');
});

test('Repertoire CSV import preview accurately reports added, updated, and deleted counts (#41)', () => {
  const current = [
    { id: 'rep_1', title: '大地讃頌', voicing: '混声四部', composer: '佐藤眞' },
    { id: 'rep_2', title: '旅立ちの日に', voicing: '混声三部', composer: '坂本浩美' }
  ];
  const incoming = [
    { id: 'tmp_a', title: '大地讃頌', voicing: '混声四部', composer: '佐藤眞', duration: '4:30' },
    { id: 'tmp_b', title: '群青', voicing: '混声四部', composer: '小田美樹' }
  ];

  const mergePreview = { ...Pure.computeRepertoireImportPreview(current, incoming, 'merge') };
  assert.deepEqual(mergePreview, { added: 1, updated: 1, deleted: 0, totalAfter: 3 });

  const replacePreview = { ...Pure.computeRepertoireImportPreview(current, incoming, 'replace') };
  assert.deepEqual(replacePreview, { added: 1, updated: 1, deleted: 1, totalAfter: 2 });
});

test('All JS and MJS scripts pass node --check syntax validation (#23)', () => {
  const jsDir = path.join(ROOT, 'js');
  const jsFiles = fs.readdirSync(jsDir).filter(f => f.endsWith('.js')).map(f => path.join(jsDir, f));
  const scriptFiles = fs.readdirSync(path.join(ROOT, 'scripts'))
    .filter(f => f.endsWith('.js') || f.endsWith('.mjs'))
    .map(f => path.join(ROOT, 'scripts', f));
  const swFile = path.join(ROOT, 'sw.js');

  for (const file of [...jsFiles, ...scriptFiles, swFile]) {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  }
});

test('index.html has zero duplicate id attributes and consistent asset versioning & SRI (#23/#24)', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const swCode = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

  // 1. Duplicate ID check in index.html
  const idRegex = /\bid="([^"]+)"/g;
  const seenIds = new Set();
  const dupIds = [];
  let m;
  while ((m = idRegex.exec(html)) !== null) {
    if (seenIds.has(m[1])) dupIds.push(m[1]);
    seenIds.add(m[1]);
  }
  assert.deepEqual(dupIds, [], `Duplicate IDs in index.html: ${dupIds.join(', ')}`);

  // 2. Version parity across core.js, sw.js, and index.html
  const ver = Pure.CHOIR_APP_VERSION;
  const swVerMatch = swCode.match(/const\s+ASSET_VERSION\s*=\s*'([^']+)'/);
  assert.ok(swVerMatch, 'sw.js must declare ASSET_VERSION');
  assert.equal(swVerMatch[1], ver, 'sw.js ASSET_VERSION must match CHOIR_APP_VERSION');

  const localVerRefs = [...html.matchAll(/(?:href=|src=|register\()['"](?:\.\/)?(?!https?:)[^'"?]+\?v=([^'"]+)['"]/g)].map(x => x[1]);
  assert.ok(localVerRefs.length >= 7, 'index.html should have versioned local asset refs');
  for (const refVer of localVerRefs) {
    assert.equal(refVer, ver, `index.html asset ?v=${refVer} must match CHOIR_APP_VERSION (${ver})`);
  }
  assert.ok(html.includes("navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })"), 'sw.js registration must not include ?v= query');

  // 3. Every js/*.js module is listed in sw.js JS_MODULES precache list
  const jsFiles = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js'));
  for (const f of jsFiles) {
    assert.ok(swCode.includes(`'${f}'`), `sw.js JS_MODULES is missing '${f}'`);
  }

  // 4. Supabase CDN script has SHA-384 SRI and matches sw.js SUPABASE_CDN_URL
  const swCdnMatch = swCode.match(/const\s+SUPABASE_CDN_URL\s*=\s*'([^']+)'/);
  assert.ok(swCdnMatch, 'sw.js must declare SUPABASE_CDN_URL');
  assert.ok(html.includes(swCdnMatch[1]), 'index.html Supabase script URL must match sw.js SUPABASE_CDN_URL');
  assert.match(html, /supabase\.js"[^>]*integrity="sha384-[A-Za-z0-9+/=]+"/, 'Supabase CDN script must include SHA-384 SRI');
});

test('Arbitrary bracket Tailwind utility classes used in HTML/JS exist in compiled CSS (#23)', () => {
  const css = fs.readFileSync(path.join(ROOT, 'css', 'tailwind.css'), 'utf8')
    + '\n'
    + fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

  const sources = [
    path.join(ROOT, 'index.html'),
    ...fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js')).map(f => path.join(ROOT, 'js', f))
  ];

  // Check arbitrary bracket utilities (e.g. text-[11px], min-w-[180px], z-[55], max-h-[85vh])
  // because standard precompiled css/tailwind.css has no runtime JIT in browser.
  const bracketClassRegex = /\b(?:[a-z]+:)*(?:text|bg|border|w|min-w|max-w|h|min-h|max-h|p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|gap|top|bottom|left|right|inset|z|rounded|grid-cols|leading|tracking)-\[[^\s"'`<>]+\]/g;
  const missing = new Set();

  for (const file of sources) {
    const content = fs.readFileSync(file, 'utf8');
    const matches = content.match(bracketClassRegex) || [];
    for (const cls of matches) {
      if (cls.includes('${')) continue;
      // Tailwind escapes special chars in CSS selectors with backslashes; check base bracket literal
      const bracketPart = cls.slice(cls.indexOf('['));
      const escapedBracket = bracketPart.replace(/[[\]%.,()/:#]/g, ch => `\\${ch}`);
      const escapedBracketHexComma = bracketPart.replace(/[[\]%.,()/:+#]/g, ch => ch === ',' ? '\\2c ' : `\\${ch}`);
      if (!css.includes(escapedBracket) && !css.includes(escapedBracketHexComma) && !css.includes(cls)) {
        missing.add(`${path.basename(file)}: ${cls}`);
      }
    }
  }

  assert.deepEqual([...missing], [], `Missing compiled arbitrary Tailwind utilities: ${[...missing].join(', ')}`);
});

test('Supabase migrations and Edge Functions structure are consistent (#8/#17)', () => {
  const migDir = path.join(ROOT, 'supabase', 'migrations');
  const migFiles = fs.readdirSync(migDir).filter(f => f.endsWith('.sql')).sort();
  assert.ok(migFiles.length >= 6, 'Expected baseline + v20.63..v20.65 ordered migrations');
  for (const f of migFiles) {
    assert.match(f, /^\d{14}_[a-z0-9_]+\.sql$/, `Invalid migration filename: ${f}`);
    const sql = fs.readFileSync(path.join(migDir, f), 'utf8');
    assert.ok(sql.trim().length > 100, `Migration ${f} should not be empty`);
  }

  const fnRoot = path.join(ROOT, 'supabase', 'functions');
  assert.equal(fs.existsSync(path.join(fnRoot, 'gemini-assist')), false, 'Deprecated gemini-assist must be removed');
  for (const fnName of ['send-push', 'muse-api', 'google-sync', 'drive-upload']) {
    const entry = path.join(fnRoot, fnName, 'index.ts');
    assert.equal(fs.existsSync(entry), true, `Edge Function ${fnName}/index.ts must exist`);
  }
  const gsync = fs.readFileSync(path.join(fnRoot, 'google-sync', 'index.ts'), 'utf8');
  assert.equal(gsync.includes('fetchBridgeJson'), false, 'google-sync Pull mode fetchBridgeJson must be removed');
});

test('3-pillar parent milestone cap and 2-level sub-milestone consolidation work idempotently (v20.70)', () => {
  assert.equal(Pure.MAX_PARENT_MILESTONES_PER_SONG, 3);
  assert.equal(Pure.TK_MAX_PARENTS, 3);
  assert.equal(Pure.TK_MS_PILLARS.length, 3);

  // 1. Cycle, archived parent, and 3-level flattening safety in buildSongMilestoneHierarchy
  const hier = Pure.buildSongMilestoneHierarchy([
    { id: 'p1', song_id: 's1', title: '音程と響き', status: 'active', parent_id: null },
    { id: 'c1', song_id: 's1', title: '1〜8小節の音程', status: 'active', parent_id: 'p1' },
    { id: 'gc1', song_id: 's1', title: '4小節和音', status: 'active', parent_id: 'c1' }, // flattened to p1
    { id: 'orphan', song_id: 's1', title: 'アーカイブ親の子', status: 'active', parent_id: 'arch_p' },
    { id: 'arch_p', song_id: 's1', title: '旧親', status: 'archived', parent_id: null },
    { id: 'cyc_a', song_id: 's1', title: '循環A', status: 'active', parent_id: 'cyc_b' },
    { id: 'cyc_b', song_id: 's1', title: '循環B', status: 'active', parent_id: 'cyc_a' }
  ], 's1');
  assert.deepEqual(Array.from(hier.parents, m => m.id), ['p1', 'orphan', 'cyc_a', 'cyc_b']);
  assert.deepEqual(Array.from(hier.childrenByParent.get('p1'), m => m.id), ['c1', 'gc1']);

  // 2. Consolidation of 7 cluttered milestones -> <=3 parents + deduplicated sub-milestones + empty cleanup
  Pure.__setTestDb({
    songs: [{ id: 'song_a', title: '大地讃頌', active: true }],
    milestones: [
      { id: 'm1', song_id: 'song_a', title: '1〜8小節の音程を揃える', status: 'active', created_at: '2026-12-01T00:00:00Z' },
      { id: 'm2', song_id: 'song_a', title: '冒頭1〜8小節のピッチ安定', status: 'active', created_at: '2026-12-02T00:00:00Z' },
      { id: 'm3', song_id: 'song_a', title: '32〜40小節 高音ハーモニー', status: 'active', created_at: '2026-12-03T00:00:00Z' },
      { id: 'm4', song_id: 'song_a', title: '16〜24小節のリズム縦揃え', status: 'active', created_at: '2026-12-04T00:00:00Z' },
      { id: 'm5', song_id: 'song_a', title: '40〜48小節の子音とブレス統一', status: 'active', created_at: '2026-12-05T00:00:00Z' },
      { id: 'm6', song_id: 'song_a', title: 'クライマックスの強弱表現', status: 'active', created_at: '2026-12-06T00:00:00Z' },
      { id: 'm_empty', song_id: 'song_a', title: '発声の課題', description: '発声に関わる未達成課題', status: 'active', created_at: '2026-12-07T00:00:00Z' }
    ],
    tasks: [
      { id: 't1', song_id: 'song_a', milestone_id: 'm1', title: '冒頭ソプラノ音程', status: 'open', review_status: 'approved', tags: ['音程'] },
      { id: 't2', song_id: 'song_a', milestone_id: 'm2', title: 'アルト5度ピッチ', status: 'done', review_status: 'approved', tags: ['音程'] },
      { id: 't3', song_id: 'song_a', milestone_id: 'm3', title: '高音div和音', status: 'open', review_status: 'approved', tags: ['発声'] },
      { id: 't4', song_id: 'song_a', milestone_id: 'm4', title: '付点リズムの縦', status: 'open', review_status: 'approved', tags: ['リズム'] },
      { id: 't5', song_id: 'song_a', milestone_id: 'm5', title: '語頭の子音', status: 'open', review_status: 'approved', tags: ['言葉'] },
      { id: 't6', song_id: 'song_a', milestone_id: 'm6', title: 'ffへのクレッシェンド', status: 'open', review_status: 'approved', tags: ['表現'] }
    ]
  });

  const plan = Pure.tkBuildSongConsolidationPlan('song_a', 'pillar', 'hierarchy');
  assert.equal(plan.beforeParentCount, 7);
  assert.ok(plan.afterParentCount <= 3, `Expected <=3 parents, got ${plan.afterParentCount}`);
  assert.equal(plan.afterParentCount, 3);
  assert.equal(plan.emptyOnly.length, 1);
  assert.equal(plan.mergedDupCount, 1); // m1 & m2 merged into 1 sub-milestone
  assert.equal(plan.afterSubCount, 4);  // 2 subs in pitch_voice + 2 subs in rhythm_diction

  // 3. Simulate organized state (3 parents + sub-milestones): idempotency & placement cap check
  Pure.__setTestDb({
    songs: [{ id: 'song_a', title: '大地讃頌', active: true }],
    milestones: [
      { id: 'P1', song_id: 'song_a', title: '発声・音程とハーモニーを揃える', status: 'active', parent_id: null },
      { id: 'S1', song_id: 'song_a', title: '1〜8小節（発声・音程）の仕上げ', status: 'active', parent_id: 'P1' },
      { id: 'S2', song_id: 'song_a', title: '32〜40小節 高音ハーモニー', status: 'completed', parent_id: 'P1' },
      { id: 'P2', song_id: 'song_a', title: 'リズム・言葉と縦の線を揃える', status: 'active', parent_id: null },
      { id: 'P3', song_id: 'song_a', title: '強弱バランスと曲全体の表現を仕上げる', status: 'active', parent_id: null }
    ],
    tasks: [
      { id: 't1', song_id: 'song_a', milestone_id: 'S1', title: '冒頭ソプラノ音程', status: 'open', review_status: 'approved', tags: ['音程'] },
      { id: 't2', song_id: 'song_a', milestone_id: 'S2', title: '高音div和音', status: 'done', review_status: 'approved', tags: ['発声'] }
    ]
  });

  // Derived song.milestones has 3 parents, with P1 holding 2 children
  const derived = Pure.__getSongMilestones('song_a');
  assert.equal(derived.length, 3);
  assert.equal(derived[0].children.length, 2);

  // Parent progress aggregates sub-milestones' tasks & sub completion counts
  const p1Prog = Pure.tkMsProgress('P1');
  assert.equal(p1Prog.subTotal, 2);
  assert.equal(p1Prog.subDone, 1);
  assert.equal(p1Prog.total, 2);
  assert.equal(p1Prog.done, 1);
  assert.equal(p1Prog.pct, 50);

  // Re-running consolidation on already-organized song yields 0 actions
  const secondPlan = Pure.tkBuildSongConsolidationPlan('song_a', 'pillar', 'hierarchy');
  assert.equal(secondPlan.actionCount, 0);
  assert.equal(secondPlan.groups.length, 0);

  // Adding a 4th milestone when 3 active parents already exist routes to 'sub' (or 'merge' if similar), never 'root'
  const placeNew = Pure.tkResolveMilestonePlacement('song_a', '52〜60小節の転調ピッチ安定', []);
  assert.equal(placeNew.mode, 'sub');
  assert.equal(placeNew.parent.id, 'P1');

  const placeDup = Pure.tkResolveMilestonePlacement('song_a', '2〜8小節の音程仕上げ', []);
  assert.equal(placeDup.mode, 'merge');
  assert.equal(placeDup.target.id, 'S1');
});

test('Auto-archive helper detects only truly emptied active source milestones (v20.73)', () => {
  Pure.__setTestDb({
    songs: [{ id: 'song_x', title: '冬の底で', active: true }],
    milestones: [
      { id: 'old_empty', song_id: 'song_x', title: '旧目標（空）', status: 'active', parent_id: null },
      { id: 'old_still_used', song_id: 'song_x', title: '旧目標（残課題あり）', status: 'active', parent_id: null },
      { id: 'old_has_child', song_id: 'song_x', title: '旧親（子あり）', status: 'active', parent_id: null },
      { id: 'child_1', song_id: 'song_x', title: '子目標', status: 'active', parent_id: 'old_has_child' },
      { id: 'old_done', song_id: 'song_x', title: '達成済目標', status: 'completed', parent_id: null },
      { id: 'old_linked', song_id: 'song_x', title: '紐づけ有', status: 'active', parent_id: null, linked_issues: [{ id: 'li1' }] },
      { id: 'new_target', song_id: 'song_x', title: '新反映先', status: 'active', parent_id: null }
    ],
    tasks: [
      { id: 't1', song_id: 'song_x', milestone_id: 'old_still_used', title: '残課題', status: 'open', review_status: 'approved' },
      { id: 't2', song_id: 'song_x', milestone_id: 'new_target', title: '移動済課題', status: 'open', review_status: 'approved' }
    ]
  });

  const emptyIds = Pure.tkFindEmptySourceMilestones(
    'song_x',
    ['old_empty', 'old_still_used', 'old_has_child', 'old_done', 'old_linked', 'new_target'],
    ['new_target']
  );
  assert.deepEqual(Array.from(emptyIds), ['old_empty']);
});

test('tkParseMeasureSort extracts leading positive measure number or falls back to TK_NONE (v20.74)', () => {
  assert.equal(Pure.tkParseMeasureSort('1'), 1);
  assert.equal(Pure.tkParseMeasureSort('12-16'), 12);
  assert.equal(Pure.tkParseMeasureSort('１０〜１５小節'), 10);
  assert.equal(Pure.tkParseMeasureSort('p.3 / 24小節〜'), 3);
  assert.equal(Pure.tkParseMeasureSort('冒頭'), 9999);
  assert.equal(Pure.tkParseMeasureSort(''), 9999);
  assert.equal(Pure.tkParseMeasureSort(null), 9999);
  assert.equal(Pure.tkParseMeasureSort('0'), 9999);
  assert.equal(Pure.tkParseMeasureSort('9999'), 9999);
});

test('Concert program auto-timing, manual pin, part summaries, and timeline sync (v20.75)', () => {
  assert.equal(Pure.parseConcertDurationToSec('4分30秒'), 270);
  assert.equal(Pure.parseConcertDurationToSec('10:00'), 600);
  assert.equal(Pure.fmtConcertDurationSec(270), '4分30秒');

  const calc = Pure.computeConcertProgramSchedule({
    startTime: '13:30',
    items: [
      { id: '1', rowType: 'item', part: '第1部', title: '曲1', durationSec: 300, changeoverSec: 60 },
      { id: '2', rowType: 'item', part: '第1部', title: '曲2', durationSec: 240, changeoverSec: 60 },
      { id: '3', rowType: 'break', part: '全体', title: '休憩', durationSec: 600, changeoverSec: 0 },
      { id: '4', rowType: 'item', part: '第2部', title: '曲3', durationSec: 600, changeoverSec: 0, timeMode: 'manual', manualTime: '14:00' },
      { id: '5', rowType: 'ending', part: '全体', title: '終演', durationSec: 0, changeoverSec: 0 }
    ]
  });

  assert.equal(calc.rows[0].startHm, '13:30');
  assert.equal(calc.rows[1].startHm, '13:36'); // +5m +1m
  assert.equal(calc.rows[2].startHm, '13:41'); // +4m +1m
  assert.equal(calc.rows[3].startHm, '14:00'); // manual pin
  assert.equal(calc.endingHm, '14:10');
  assert.equal(calc.partSummaries.length, 2);
  assert.equal(calc.partSummaries[0].endHm, '13:40');
  assert.equal(calc.partSummaries[0].count, 2);
  assert.equal(calc.partSummaries[1].startHm, '14:00');
  assert.equal(calc.partSummaries[1].endHm, '14:10');

  const tl = Pure.buildConcertTimelineRowsFromProgram({
    startTime: '13:30',
    items: [
      { id: '1', rowType: 'item', part: '第1部', title: '曲1', durationSec: 600, changeoverSec: 0 },
      { id: '2', rowType: 'break', part: '全体', title: '休憩', durationSec: 600, changeoverSec: 0 },
      { id: '3', rowType: 'item', part: '第2部', title: '曲2', durationSec: 600, changeoverSec: 0 }
    ]
  }, '杜のホール');
  assert.equal(tl[0].time, '13:27');
  assert.equal(tl[0].kind, 'bell');
  assert.ok(tl.some(r => r.kind === 'stage' && r.time === '13:30'));
  assert.ok(tl.some(r => r.kind === 'break' && r.time === '13:40'));
  assert.ok(tl.some(r => r.kind === 'bell' && r.time === '13:47'));
  assert.ok(tl.some(r => r.kind === 'stage' && r.time === '13:50'));
  assert.ok(tl.some(r => r.kind === 'gather' && r.time === '14:00'));
});

test('Concert program supports ピアノなし and changeoverMemo normalization (v20.76)', () => {
  const norm = Pure.normalizeConcertProgram({
    startTime: '14:00',
    items: [
      {
        id: 'a',
        rowType: 'item',
        part: '第1部',
        title: '無伴奏曲',
        durationSec: 210,
        changeoverSec: 45,
        changeoverMemo: '  ピアノを上手へ移動・譜面台2本出し  ',
        stageSetup: { pianoLid: 'ピアノなし', pianoStand: false, pageTurnChair: false, riser: 'ひな壇3段' }
      }
    ]
  });
  assert.equal(norm.items[0].stageSetup.pianoLid, 'ピアノなし');
  assert.equal(norm.items[0].changeoverMemo, 'ピアノを上手へ移動・譜面台2本出し');
  const calc = Pure.computeConcertProgramSchedule(norm);
  assert.equal(calc.rows[0].changeoverMemo, 'ピアノを上手へ移動・譜面台2本出し');
  assert.equal(calc.rows[0].stageSetup.pianoLid, 'ピアノなし');
});

test('Concert program supports action rows (actor/moveFrom/moveTo/cue) and stageMaps (v20.77)', () => {
  const norm = Pure.normalizeConcertProgram({
    startTime: '13:30',
    items: [
      { id: 'a1', rowType: 'action', part: '第1部', title: '部員入場', actor: '部員全員', moveFrom: '下手袖', moveTo: 'ひな壇', cue: '影アナ終了後', durationSec: 60 },
      { id: 'a2', rowType: 'action', part: '第1部', title: '指揮者入場', actor: '指揮者', moveFrom: '下手袖', moveTo: '舞台中央', durationSec: 60 },
      { id: 's1', rowType: 'item', part: '第1部', title: '1曲目', durationSec: 240, changeoverSec: 0 },
      { id: 'a3', rowType: 'action', part: '第1部', title: '指揮者退場', actor: '指揮者', moveFrom: '舞台中央', moveTo: '上手袖へ捌ける', durationSec: 60 },
      { id: 'e1', rowType: 'ending', part: '全体', title: '終演', durationSec: 0 }
    ]
  });
  assert.equal(norm.items[0].rowType, 'action');
  assert.equal(norm.items[0].actor, '部員全員');
  assert.equal(norm.items[0].moveFrom, '下手袖');
  assert.equal(norm.items[0].moveTo, 'ひな壇');
  assert.equal(norm.items[0].cue, '影アナ終了後');

  const calc = Pure.computeConcertProgramSchedule(norm);
  assert.equal(calc.rows[0].computedOrder, '進行');
  assert.equal(calc.rows[0].startHm, '13:30');
  assert.equal(calc.rows[1].startHm, '13:31');
  assert.equal(calc.rows[2].computedOrder, '1'); // 曲番はactionを数えない
  assert.equal(calc.rows[2].startHm, '13:32');
  assert.equal(calc.rows[3].startHm, '13:36');
  assert.equal(calc.endingHm, '13:37');
  assert.equal(calc.totalPerfSec, 240); // 演奏合計は曲のみ
  assert.equal(calc.partSummaries.length, 1);
  assert.equal(calc.partSummaries[0].startHm, '13:30'); // 部の先頭actionを含む
  assert.equal(calc.partSummaries[0].endHm, '13:37');   // 部の末尾actionを含む
  assert.equal(calc.partSummaries[0].count, 1);

  const maps = Pure.normalizeConcertStageMaps([
    { id: 'm1', title: '第1部 立ち位置図', part: '第1部', url: 'https://example.com/stage1.png', mime: 'image/png', note: '赤バミリ=S' },
    { id: 'm2', title: '危険URL', url: 'javascript:alert(1)' },
    { id: 'm3', title: 'PDF舞台図', part: '全体', url: 'https://example.com/stage.pdf', mime: 'application/pdf' }
  ]);
  assert.equal(maps.length, 3);
  assert.equal(maps[0].url, 'https://example.com/stage1.png');
  assert.equal(maps[1].url, ''); // XSSスキーム無害化
  assert.equal(Pure.resolveConcertStageMapImageUrl(maps[0]), 'https://example.com/stage1.png');
  assert.equal(Pure.resolveConcertStageMapImageUrl(maps[2]), ''); // PDFはimgにしない

  // 舞台設定の下方引き継ぎ（同部内・全曲）とディープコピー独立性
  const progItems = [
    { id: 'p1', rowType: 'item', part: '第1部', stageSetup: { pianoLid: 'ピアノなし', pianoStand: false, pageTurnChair: false, riser: 'ひな壇2段', soloStand: '1本', mic: '', memo: '無伴奏' } },
    { id: 'a1', rowType: 'action', part: '第1部', stageSetup: {} },
    { id: 'p2', rowType: 'item', part: '第1部', stageSetup: { pianoLid: '半開', pianoStand: true, pageTurnChair: false, riser: 'ひな壇3段', soloStand: '', mic: '', memo: '' } },
    { id: 'p3', rowType: 'item', part: '第2部', stageSetup: { pianoLid: '全開', pianoStand: true, pageTurnChair: true, riser: '平舞台', soloStand: '', mic: 'MC2本', memo: '' } }
  ];
  const samePartCount = Pure.propagateConcertStageSetupDown(progItems, 0, true);
  assert.equal(samePartCount, 1);
  assert.equal(progItems[2].stageSetup.pianoLid, 'ピアノなし');
  assert.equal(progItems[2].stageSetup.riser, 'ひな壇2段');
  assert.equal(progItems[3].stageSetup.pianoLid, '全開'); // 第2部はそのまま
  progItems[2].stageSetup.memo = '変更';
  assert.equal(progItems[0].stageSetup.memo, '無伴奏'); // ディープコピー確認

  const allCount = Pure.propagateConcertStageSetupDown(progItems, 0, false);
  assert.equal(allCount, 2);
  assert.equal(progItems[3].stageSetup.pianoLid, 'ピアノなし');
});

test('Concert program song import (st.label, a cappella), timeline dedupe/replace, +12h shift, and multi-page A4 output (v20.78)', () => {
  // 1. 本番登録曲取込: st.label ステージ区分名・無伴奏判定・ロビー演奏前の休憩抑止＆終演自動挿入
  const ev = {
    name: '定期演奏会',
    date: '2027-03-26',
    venue: 'さくらぷらざ',
    conductor: '成岡想太',
    accompanist: '錦織健太',
    stages: [
      { id: 'st1', label: '第1部', songIds: ['s1', 's2'] },
      { id: 'st2', label: '第2部', songIds: ['s3'] },
      { id: 'st3', label: 'ロビー演奏', songIds: ['s4'] }
    ],
    manualSongs: [{ title: '冬の底で' }] // 重複はスキップされる
  };
  const songPool = [
    { id: 's1', title: '冬の底で', composer: '宮本 正太郎', repertoireId: 'r1' },
    { id: 's2', title: '空', composer: '横山 潤子', repertoireId: 'r2' },
    { id: 's3', title: 'Salve Regina', composer: 'Kocsár Miklós', repertoireId: 'r3' },
    { id: 's4', title: '満開', composer: '上田真樹', accompaniment: '無伴奏' }
  ];
  const repPool = [
    { id: 'r1', title: '冬の底で', duration: '3分00秒', accompaniment: 'ピアノ' },
    { id: 'r2', title: '空', duration: '5:40', accompaniment: 'ピアノ' },
    { id: 'r3', title: 'Salve Regina', duration: '3分20秒', accompaniment: 'ア・カペラ' }
  ];

  const imported = Pure.extractEventSongsForProgram(ev, songPool, repPool);
  const songRows = imported.filter(x => x.rowType === 'item');
  assert.equal(songRows.length, 4);
  assert.equal(songRows[0].part, '第1部');
  assert.equal(songRows[0].stageSetup.pianoLid, '半開');
  assert.equal(songRows[2].part, '第2部');
  assert.equal(songRows[2].stageSetup.pianoLid, 'ピアノなし');
  assert.equal(songRows[2].stageSetup.pianoStand, false);
  assert.equal(songRows[3].part, 'ロビー演奏');
  assert.equal(songRows[3].stageSetup.pianoLid, 'ピアノなし');
  // 第1部と第2部の間にのみ休憩が1つ入り、ロビー演奏の直前に終演が入る
  assert.equal(imported.filter(x => x.rowType === 'break').length, 1);
  const endIdx = imported.findIndex(x => x.rowType === 'ending');
  const lobbyIdx = imported.findIndex(x => x.part === 'ロビー演奏');
  assert.ok(endIdx > 0 && lobbyIdx === endIdx + 1);

  // mergeImportedSongsIntoProgram: append_missing は細かい進行行を維持したまま未追加曲のみ追加
  const withActions = [
    { id: 'act1', rowType: 'action', part: '第1部', title: '部員入場', durationSec: 90, stageSetup: {} },
    { ...songRows[0], durationSec: 195, changeoverMemo: '蓋を全開へ' },
    { id: 'end1', rowType: 'ending', part: '全体', title: '終演・お見送り', durationSec: 0, stageSetup: {} }
  ];
  const appended = Pure.mergeImportedSongsIntoProgram(withActions, imported, 'append_missing');
  assert.equal(appended[0].rowType, 'action');
  assert.equal(appended[1].durationSec, 195);
  assert.equal(appended.filter(x => x.rowType === 'item').length, 4);

  // 2. 1ベル進行行・本ベル開始・複数指揮者・ロビー演奏・+12時間一括補正
  let program = {
    startTime: '05:30',
    items: [
      { id: 'b1', rowType: 'action', part: '第1部', title: '1ベル', durationSec: 20, timeMode: 'manual', manualTime: '05:27' },
      { id: 'b2', rowType: 'action', part: '第1部', title: '本ベル', durationSec: 30, timeMode: 'manual', manualTime: '05:30' },
      { id: 'i1', rowType: 'item', part: '第1部', title: '冬の底で', conductor: '成岡想太', durationSec: 180, changeoverSec: 0 },
      { id: 'br', rowType: 'break', part: '全体', title: '休憩', durationSec: 840 },
      { id: 'b3', rowType: 'action', part: '第2部', title: '1ベル', durationSec: 20, timeMode: 'manual', manualTime: '06:12' },
      { id: 'b4', rowType: 'action', part: '第2部', title: '本ベル', durationSec: 60, timeMode: 'manual', manualTime: '06:15' },
      { id: 'i2', rowType: 'item', part: '第2部', title: 'Salve Regina', conductor: '成岡想太', durationSec: 200 },
      { id: 'i3', rowType: 'item', part: '第2部', title: '鴎', conductor: '9期学生指揮者', durationSec: 240 },
      { id: 'en', rowType: 'ending', part: '全体', title: '終演・お見送り', durationSec: 0 },
      { id: 'lb', rowType: 'item', part: 'ロビー演奏', title: '満開', conductor: '成岡想太', durationSec: 240 }
    ]
  };

  const calcEarly = Pure.computeConcertProgramSchedule(program);
  // 1ベル(05:27)ではなく本ベル(05:30)から第1部サマリーが開始する
  assert.equal(calcEarly.partSummaries[0].startHm, '05:30');
  assert.equal(calcEarly.partSummaries[1].startHm, '06:15');

  // +12時間（午後）一括補正
  program = Pure.shiftConcertProgramHours(program, 12);
  assert.equal(program.startTime, '17:30');
  assert.equal(program.items[0].manualTime, '17:27');
  assert.equal(program.items[4].manualTime, '18:12');

  const tl1 = Pure.buildConcertTimelineRowsFromProgram(program, 'さくらぷらざ');
  assert.equal(tl1[0].time, '17:27'); // 17:24に二重引きされない
  assert.equal(tl1[1].time, '17:30');
  assert.equal(tl1[1].title, '開演・本ベル 【第1部】');
  const part2Row = tl1.find(r => r.title === '本ベル 【第2部】');
  assert.ok(part2Row);
  assert.equal(part2Row.time, '18:15');
  assert.equal(part2Row.staff, '指揮：成岡想太・9期学生指揮者');
  const lobbyRow = tl1.find(r => r.title === '【ロビー演奏】');
  assert.ok(lobbyRow); // 「本ベル 【ロビー演奏】」にならない
  assert.equal(lobbyRow.place, 'さくらぷらざ ホワイエ・ロビー');

  // 3. 進行表反映を何度実行しても重複せず、既存の手動行（集合など）は保持される
  const manualGather = { id: 'dst_m1', time: '09:00', endTime: '09:15', title: '集合・搬入', place: '楽屋口', staff: '全員', note: '', kind: 'gather' };
  const mergedOnce = Pure.mergeProgramIntoConcertTimeline([manualGather], program, 'さくらぷらざ');
  const mergedTwice = Pure.mergeProgramIntoConcertTimeline(mergedOnce, program, 'さくらぷらざ');
  assert.equal(mergedTwice.length, mergedOnce.length);
  assert.equal(mergedTwice[0].title, '集合・搬入');
  assert.equal(Pure.hasDuplicateConcertTimelineRows(mergedTwice), false);

  // 旧バージョンで既にダブってしまった進行表データの自動重複除去
  const legacyDoubled = [
    { id: '1', time: '05:24', endTime: '', title: '1ベル（開演3分前アナウンス）', place: 'さくらぷらざ ホール', kind: 'bell' },
    { id: '2', time: '05:24', endTime: '', title: '1ベル（開演3分前アナウンス）', place: 'さくらぷらざ ホール', kind: 'bell' },
    { id: '3', time: '05:30', endTime: '06:55', title: '開演・本ベル 【第1部】', place: 'さくらぷらざ ホール', kind: 'stage' },
    { id: '4', time: '05:32', endTime: '05:59', title: '開演・本ベル 【第1部】', place: 'さくらぷらざ ホール', kind: 'stage' },
    { id: '5', time: '06:57', endTime: '', title: '終演・お見送り', place: 'ホワイエ', staff: '全員', kind: 'gather' },
    { id: '6', time: '06:57', endTime: '', title: '終演・お見送り', place: 'ホワイエ', staff: '全員', kind: 'gather' }
  ];
  assert.equal(Pure.hasDuplicateConcertTimelineRows(legacyDoubled), true);
  const deduped = Pure.dedupeConcertTimelineRows(legacyDoubled);
  assert.equal(deduped.length, 3);
  assert.equal(deduped[1].time, '05:32');
  assert.equal(deduped[1].endTime, '05:59');

  // 4. A4複数ページ自動分割（長大なプログラムが1枚に圧縮されず複数ページに分かれる）
  const manyItems = [];
  for (let i = 1; i <= 40; i++) {
    manyItems.push({
      id: `m_${i}`,
      rowType: i % 3 === 0 ? 'action' : 'item',
      part: i <= 20 ? '第1部' : '第2部',
      title: `テスト演目 ${i}`,
      durationSec: 180,
      changeoverSec: 20,
      stageSetup: { pianoLid: '半開', pianoStand: true, riser: 'ひな壇3段' }
    });
  }
  const pages = Pure.buildConcertSheetPagesHTML(ev, {
    timeline: legacyDoubled,
    program: { startTime: '17:30', items: manyItems },
    roles: []
  }, { timeline: true, program: true, roles: false, packing: false });
  assert.ok(pages.length >= 3); // 進行表1ページ + 40行プログラムが2ページ以上に分割される
  assert.ok(!pages[0].includes('05:30〜06:55')); // PDF出力側でも旧重複行が排除されている
});

test('v20.80: 定演複数テンプレート・進行内タスクチェックリスト・企画日判定', () => {
  const P = loadChoirPureContext();

  // 1. 定演プログラム4構成テンプレート＆係2種テンプレート
  assert.equal(P.CONCERT_PROGRAM_TEMPLATE_CATALOG.length, 4);
  for (const cat of P.CONCERT_PROGRAM_TEMPLATE_CATALOG) {
    const tpl = P.buildConcertProgramTemplateByKey(cat.key, null);
    assert.ok(Array.isArray(tpl.items) && tpl.items.length >= 5, `${cat.key} should generate items`);
    const calc = P.computeConcertProgramSchedule(tpl);
    assert.ok(calc.rows.length === tpl.items.length);
  }
  const fullTpl = P.buildConcertProgramTemplateByKey('detailed_full', null);
  assert.ok(fullTpl.items.some(it => it.rowType === 'action'), 'detailed_full includes stage actions');

  const roles6 = P.buildDefaultConcertRolesTemplate('standard_6');
  const roles10 = P.buildDefaultConcertRolesTemplate('full_10');
  assert.equal(roles6.length, 6);
  assert.equal(roles10.length, 10);

  // 2. 当日の進行内タスク（checks）の正規化・進捗集計・A4進行表印刷への出力
  const normEvDs = P.normalizeEventDaySchedule({
    id: 'ev_chk',
    name: '定期演奏会',
    venue: '市民文化会館',
    daySchedule: {
      timeline: [
        {
          id: 'r1',
          time: '09:00',
          endTime: '09:30',
          title: '受付・ホワイエ設営',
          checks: [
            { id: 'c1', text: 'ポスター掲示', assignee: '受付係', done: true, doneBy: '佐藤', doneAt: '09:12' },
            { id: 'c2', text: 'プログラム挟み込み最終確認', assignee: '広報係', done: false },
            { id: 'c3', text: '   ' } // 空行は除外される
          ]
        },
        {
          id: 'r2',
          time: '09:30',
          endTime: '10:00',
          title: '並行準備',
          branches: [
            {
              id: 'b1',
              groupLabel: '舞台班',
              title: 'ひな壇設営',
              checks: [{ id: 'bc1', text: 'バミリ貼り', assignee: '舞台係', done: true }]
            },
            {
              id: 'b2',
              groupLabel: '楽屋班',
              title: '楽屋掲示',
              checks: [{ id: 'bc2', text: '案内貼り出し', done: false }]
            }
          ]
        }
      ]
    }
  });
  assert.equal(normEvDs.timeline[0].checks.length, 2);
  const stat = P.summarizeDayTimelineChecks(normEvDs.timeline);
  assert.deepEqual({ ...stat }, { total: 4, done: 2, remaining: 2 });

  const tlPages = P.buildConcertSheetPagesHTML(
    { id: 'ev_chk', name: '定期演奏会', date: '2026-03-28', venue: '市民文化会館' },
    normEvDs,
    { timeline: true, program: false, roles: false, packing: false }
  );
  assert.ok(tlPages[0].includes('ポスター掲示') && tlPages[0].includes('受付係'));
  assert.ok(tlPages[0].includes('プログラム挟み込み最終確認') && tlPages[0].includes('広報係'));
  assert.ok(tlPages[0].includes('バミリ貼り') && tlPages[0].includes('舞台係'));
  assert.ok(tlPages[0].includes('class="cs-chk-row"'));

  // 3. Googleカレンダーの企画日（item_kind === 'project'）でも当日予定対象（isProject: true）として検知される
  P.__setTestDb({
    calendarSyncItems: [
      { id: 'cal_p1', target_date: '2026-12-28', item_kind: 'project', sync_state: 'synced', summary: '年末お楽しみ企画・大掃除' }
    ]
  });
  const extProj = P.getExternalOrHallPracticeInfo('2026-12-28', null);
  assert.equal(extProj.isExternal, true);
  assert.equal(extProj.isProject, true);
  assert.equal(extProj.label, '年末お楽しみ企画・大掃除');
});

test('v20.81: 宣伝・一部部員予定のみ残った日の未編集GCal自動生成 daily_plans を孤児判定して練習扱いから除外', () => {
  const P = loadChoirPureContext();
  // 2026-12-27 は日曜日（定休日）。カレンダー予定が partial（挟み込み・やえいずむ）のみなのに旧自動生成 daily_plans が残っているケース
  P.__setTestDb({
    dailyPlans: {
      '2026-12-27': {
        date: '2026-12-27',
        status: 'approved',
        updated_by: 'Googleカレンダー連携',
        practice_start: '14:30',
        practice_end: '17:30',
        goal: '挟み込み_代表者 ／ やえいずむ',
        source_note: '[Googleカレンダー連携] 挟み込み_代表者 ／ やえいずむ',
        timetable: [],
        part_plans: {},
        actual_log: '',
        day_schedule: {}
      },
      '2026-12-28': {
        date: '2026-12-28',
        status: 'approved',
        updated_by: '成岡 想太',
        practice_start: '09:30',
        practice_end: '12:30',
        goal: '年末臨時練習',
        source_note: '',
        timetable: [{ id: 't1', title: '全体合わせ' }],
        part_plans: {},
        actual_log: '',
        day_schedule: {}
      }
    },
    calendarSyncItems: [
      { id: 'c1', target_date: '2026-12-27', item_kind: 'partial', sync_state: 'synced', summary: '挟み込み_代表者' },
      { id: 'c2', target_date: '2026-12-27', item_kind: 'partial', sync_state: 'synced', summary: 'やえいずむ' },
      { id: 'c3', target_date: '2026-12-28', item_kind: 'partial', sync_state: 'synced', summary: '係打ち合わせ' }
    ]
  });

  assert.equal(P.isOrphanGcalAutoDailyPlan('2026-12-27'), true);
  assert.equal(P.hasActivePracticePlan('2026-12-27'), false);
  assert.equal(P.isEffectiveOffDay('2026-12-27'), true);
  // getPlanByDate も孤児自動枠を返さず初期未設定プランを返す
  assert.equal(P.getPlanByDate('2026-12-27').status, 'draft');

  // 手動編集された練習計画は同日に partial のみでも絶対に除外されない
  assert.equal(P.isOrphanGcalAutoDailyPlan('2026-12-28'), false);
  assert.equal(P.hasActivePracticePlan('2026-12-28'), true);
});

test('v20.82: 定期演奏会の係分担連動（係マッチ・重複/兼任チェック・係別時間割抽出＆A4出力）', () => {
  const P = loadChoirPureContext();
  const roles = [
    {
      id: 'r_rec',
      name: '受付',
      gatherTime: '12:50',
      gatherPlace: 'ホワイエ',
      teacher: '佐藤先生',
      prepTasks: 'プログラム配置',
      showTasks: '遅刻者案内',
      cleanupTasks: '受付机撤収',
      shifts: [{ id: 's1', label: '開場前', members: ['山田花子', '鈴木一郎'] }]
    },
    {
      id: 'r_door',
      name: 'ドアマン',
      gatherTime: '13:00',
      gatherPlace: '客席扉',
      shifts: [{ id: 's2', label: '第1部', members: ['山田花子', '高橋健'] }] // 山田花子が受付と兼任
    },
    {
      id: 'r_ann',
      name: 'アナウンス',
      gatherTime: '13:15',
      gatherPlace: '下手袖',
      shifts: [{ id: 's3', label: '全体', members: ['田中美咲'] }]
    }
  ];

  // 1. 係名リストとマッチ（「係」あり/なし・全員対応）
  assert.deepEqual([...P.getConcertRoleNames(roles)], ['受付', 'ドアマン', 'アナウンス']);
  const m1 = P.matchAssigneeToConcertRoles('アナウンス係', roles);
  assert.equal(m1.isAll, false);
  assert.deepEqual([...m1.matchedRoleNames], ['アナウンス']);
  const m2 = P.matchAssigneeToConcertRoles('全員', roles);
  assert.equal(m2.isAll, true);

  // 2. 同時刻重複チェック（同係の別行重複 ＋ 別係の兼任メンバー重複）
  const timeline = [
    { id: 't1', time: '13:00', endTime: '13:30', title: '開場・受付対応', staff: '受付', kind: 'normal', checks: [{ id: 'c1', text: 'プログラム手渡し', assignee: '受付', done: false }] },
    { id: 't2', time: '13:10', endTime: '13:25', title: '客席扉スタンバイ', staff: 'ドアマン', kind: 'normal', checks: [] },
    {
      id: 't3',
      time: '13:20',
      endTime: '13:30',
      title: '並行作業',
      branches: [
        { id: 'b1', groupLabel: '受付', title: '当日券精算', checks: [] },
        { id: 'b2', groupLabel: 'アナウンス', title: 'マイクテスト', checks: [] }
      ]
    },
    { id: 't4', time: '13:30', endTime: '14:00', title: '開演・本ベル【第1部】', staff: '全員', kind: 'stage', checks: [] }
  ];

  const conflicts = P.detectConcertRoleConflicts(timeline, roles);
  assert.ok(conflicts.some(c => c.type === 'role' && c.label === '受付'), '同一係（受付）の重複を検出');
  assert.ok(conflicts.some(c => c.type === 'member' && c.label.includes('山田花子')), '兼任メンバー（山田花子：受付×ドアマン）の重複を検出');
  assert.ok(!conflicts.some(c => c.label === '全員'), '全員は重複扱いしない');

  // 3. 係別時間割の抽出とA4出力（受付のみ指定）
  const ds = {
    timeline,
    roles,
    program: {
      startTime: '13:30',
      items: [
        { id: 'a1', rowType: 'action', part: '第1部', title: '1ベル影アナ', actor: 'アナウンス係', moveFrom: '下手袖', moveTo: '袖マイク', durationSec: 30, cue: '3分前' },
        { id: 'i1', rowType: 'item', part: '第1部', title: '合唱曲1', durationSec: 240, changeoverSec: 0 }
      ]
    }
  };
  const recEntries = P.buildConcertRoleTimetableEntries(ds, '受付');
  assert.ok(!recEntries.some(e => e.badge === '係集合'), '係分担の手入力集合時刻は差し込まず進行表ベースで生成する');
  assert.ok(recEntries.some(e => e.title === '開場・受付対応' && e.category === 'direct'));
  assert.ok(recEntries.some(e => e.title.includes('当日券精算') && e.category === 'direct'));
  assert.ok(!recEntries.some(e => e.title.includes('マイクテスト')), '他係の分岐は含めない');
  assert.ok(!recEntries.some(e => e.title.includes('1ベル影アナ')), '他係のプログラム進行は含めない');

  const annEntries = P.buildConcertRoleTimetableEntries(ds, 'アナウンス');
  assert.ok(annEntries.some(e => e.title.includes('1ベル影アナ') && e.badge === '舞台進行'), '自係のプログラム進行行が含まれる');

  const pages = P.buildConcertSheetPagesHTML(
    { id: 'ev_rt', name: '第38回定期演奏会', date: '2027-03-26', venue: 'さくらぷらざ' },
    ds,
    { timeline: false, program: false, stageMaps: false, roles: false, packing: false, roleTimetables: true, roleTimetableTargets: ['受付'] }
  );
  assert.equal(pages.length, 1);
  assert.ok(pages[0].includes('係別時間割｜受付'));
  assert.ok(pages[0].includes('山田花子、鈴木一郎'));
  assert.ok(pages[0].includes('プログラム手渡し'));
});

test('v20.84: 係分担の生徒選択(memberIds)互換・進行表当日タスク連携・生徒別個人予定表出力', () => {
  const P = loadChoirPureContext();
  const catalog = [
    { id: 'u1', name: '山田花子', part: 'S', gen: '50期' },
    { id: 'u2', name: '鈴木一郎', part: 'T', gen: '51期' },
    { id: 'u3', name: '佐藤美咲', part: 'A', gen: '50期' }
  ];

  // 1. memberIds と 旧 members の後方互換解決
  const normRoles = P.normalizeConcertRoles([
    {
      id: 'r1',
      name: '受付',
      gatherTime: '12:50',
      gatherPlace: 'ホワイエ',
      prepTasks: '釣銭準備',
      shifts: [{ id: 's1', label: '第1部', memberIds: ['u1', 'u2'], guestMembers: ['OB先輩'] }]
    },
    {
      id: 'r2',
      name: 'ドアマン',
      gatherTime: '13:05',
      gatherPlace: '客席扉',
      shifts: [{ id: 's2', label: '通し', members: ['山田花子', '佐藤美咲'] }]
    }
  ]);
  const res1 = P.resolveConcertShiftMembers(normRoles[0].shifts[0], catalog);
  assert.deepEqual([...res1.memberIds], ['u1', 'u2']);
  assert.deepEqual([...res1.displayNames], ['山田花子', '鈴木一郎', 'OB先輩']);

  const res2 = P.resolveConcertShiftMembers(normRoles[1].shifts[0], catalog);
  assert.deepEqual([...res2.memberIds], ['u1', 'u3']);
  assert.deepEqual([...res2.guestMembers], []);

  // 2. 進行表（単一行＋分岐）からの係別当日タスク抽出
  const timeline = [
    {
      id: 'tl1', time: '13:00', endTime: '13:25', title: '開場準備', staff: '', kind: 'normal',
      checks: [
        { id: 'c1', text: 'プログラム手渡し', assignee: '受付', done: false },
        { id: 'c2', text: '扉ストッパー確認', assignee: 'ドアマン', done: true }
      ]
    },
    {
      id: 'tl2', time: '13:20', endTime: '13:30', title: '直前並行',
      branches: [
        { id: 'b1', groupLabel: '受付', title: '当日券精算', checks: [{ id: 'c3', text: '売上照合', assignee: '', done: false }] },
        { id: 'b2', groupLabel: '舞台転換', title: 'ピアノ確認', checks: [{ id: 'c4', text: '蓋半開', assignee: '舞台転換', done: false }] }
      ]
    },
    { id: 'tl3', time: '13:30', endTime: '14:00', title: '第1部 開演', staff: '全員', kind: 'stage', checks: [] }
  ];

  const recLinked = P.collectConcertRoleLinkedChecks(timeline, normRoles, '受付');
  assert.equal(recLinked.length, 2);
  assert.equal(recLinked[0].text, 'プログラム手渡し');
  assert.equal(recLinked[1].text, '売上照合');

  // 3. 生徒ごとの係割当集計・個人予定表（兼任統合）
  const ds = { gatherTime: '12:30', stageTime: '13:30', timeline, roles: normRoles, program: { startTime: '13:30', items: [] } };
  const assigned = P.getConcertAssignedMembers(ds, catalog);
  const yamada = assigned.find(m => m.memberId === 'u1');
  assert.ok(yamada, '山田花子がID紐づけで集計される');
  assert.equal(yamada.roleAssignments.length, 2, '受付とドアマンの兼任が集計される');

  const mt = P.buildConcertMemberTimetableEntries(ds, 'id:u1', catalog);
  assert.equal(mt.memberName, '山田花子');
  assert.ok(!mt.entries.some(e => e.badge === '係集合'), '係分担の手入力集合時刻は差し込まず進行表ベースで生成する');
  assert.ok(mt.entries.some(e => e.checks.some(c => c.text === 'プログラム手渡し')), '受付の当日タスクが含まれる');
  assert.ok(mt.entries.some(e => e.checks.some(c => c.text === '扉ストッパー確認')), 'ドアマンの当日タスクが含まれる');
  assert.ok(!mt.entries.some(e => e.title.includes('ピアノ確認')), '無関係な他係の分岐は含めない');

  // 4. 生徒別個人予定表A4出力
  const pages = P.buildConcertSheetPagesHTML(
    { id: 'ev_mt', name: '第38回定期演奏会', date: '2027-03-26', venue: 'さくらぷらざ' },
    ds,
    { timeline: false, program: false, stageMaps: false, roles: false, packing: false, memberTimetables: true, memberTimetableTargets: ['name:OB先輩'] }
  );
  assert.equal(pages.length, 1);
  assert.ok(pages[0].includes('個人予定表｜OB先輩'));
  assert.ok(pages[0].includes('プログラム手渡し'));
  assert.ok(!pages[0].includes('釣銭準備'), 'v20.120: 3業務メモ欄（prepTasks等）はPDFから撤去済');

  // 5. 学年（期）グループ選択と個人予定表連動（7期・8期・9期）
  const genCatalog = [
    { id: 'g7a', name: '七期太郎', part: 'T', gen: '7期' },
    { id: 'g8a', name: '八期花子', part: 'S', gen: '8期' },
    { id: 'g9a', name: '九期次郎', part: 'B', gen: '9期' }
  ];
  assert.deepEqual([...P.getConcertSelectableGenerations(genCatalog)], ['7期', '8期', '9期']);

  const pickerHtml = P.renderConcertRolePickerHTML({
    inputCls: 'dsb-chk-asg',
    value: '7期',
    roleNames: ['受付'],
    generationNames: ['7期', '8期', '9期']
  });
  assert.ok(pickerHtml.includes('🎓 学年（期）') && pickerHtml.includes('value="7期" selected'));

  const genDs = {
    timeline: [
      {
        id: 'gtl1', time: '09:00', endTime: '09:15', title: '集合・点呼', staff: '全員', kind: 'gather',
        checks: [
          { id: 'gc1', text: '7期 出欠確認', assignee: '7期', done: false },
          { id: 'gc2', text: '8期 出欠確認', assignee: '8期', done: false },
          { id: 'gc3', text: '9期 出欠確認', assignee: '9期', done: false }
        ]
      }
    ],
    roles: [],
    program: { startTime: '13:30', items: [] }
  };
  const mt7 = P.buildConcertMemberTimetableEntries(genDs, 'id:g7a', genCatalog);
  const mt7Texts = mt7.entries.flatMap(e => (e.checks || []).map(c => c.text));
  assert.ok(mt7Texts.includes('7期 出欠確認'), '7期の生徒の個人予定表に7期タスクが入る');
  assert.ok(!mt7Texts.includes('8期 出欠確認'), '他学年(8期)のタスクは含めない');
  assert.ok(!mt7Texts.includes('9期 出欠確認'), '他学年(9期)のタスクは含めない');

  // 6. 任意の係・外部グループ（卒業生）の即時創出・重複防止・サイト未使用者の個人予定表出力
  const customDraft = { roles: [], timeline: [{ id: 'al1', time: '12:00', endTime: '12:30', title: '会場設営', staff: '卒業生', checks: [{ id: 'ac1', text: '受付案内板設置', assignee: '卒業生', done: false }] }] };
  const c1 = P.ensureConcertRoleInDraft(customDraft, '卒業生');
  assert.equal(c1.created, true);
  assert.equal(customDraft.roles.length, 1);
  const c2 = P.ensureConcertRoleInDraft(customDraft, '卒業生係');
  assert.equal(c2.created, false, '「卒業生」と「卒業生係」の重複作成を防止');
  c1.role.shifts[0].guestMembers = ['卒業生A'];
  c1.role.shifts[0].members = ['卒業生A'];
  const alumniLinked = P.collectConcertRoleLinkedChecks(customDraft.timeline, customDraft.roles, '卒業生');
  assert.equal(alumniLinked.length, 1);
  assert.equal(alumniLinked[0].text, '受付案内板設置');
  const alumniMt = P.buildConcertMemberTimetableEntries(customDraft, 'name:卒業生A', []);
  assert.equal(alumniMt.memberName, '卒業生A');
  assert.ok(alumniMt.entries.some(e => e.checks.some(c => c.text === '受付案内板設置')));
});

test('v20.85: 係選択「その他」分岐連動・m.cohort学年解決・学年/係指定点呼の隔離', () => {
  const P = loadChoirPureContext();

  // 1. 本番DB形式（m.cohort）から学年（期）が正しく生成される
  P.__setTestDb({
    members: [
      { id: 'm7', nickname: '七期太郎', part: 'T', cohort: 7, is_approved: true, member_status: 'active' },
      { id: 'm8', nickname: '八期花子', part: 'S', cohort: 8, is_approved: true, member_status: 'active' },
      { id: 'm9', nickname: '九期次郎', part: 'B', cohort: '9期', is_approved: true, member_status: 'active' },
      { id: 'm_ret', nickname: '引退先輩', part: 'A', cohort: 6, is_approved: true, member_status: 'retired' }
    ]
  });
  const catalog = P.getConcertSelectableMembers();
  assert.equal(catalog.length, 3);
  assert.deepEqual([...P.getConcertSelectableGenerations(catalog)], ['7期', '8期', '9期']);

  // 2. 係プルダウンに「その他」が含まれる
  const pickerHtml = P.renderConcertRolePickerHTML({
    inputCls: 'dsb-br-group',
    value: 'その他',
    roleNames: ['受付'],
    generationNames: ['7期', '8期', '9期'],
    allowAll: false
  });
  assert.ok(pickerHtml.includes('value="その他" selected'), 'その他がプリセット選択状態になる');

  // 3. 分岐（受付 vs その他）と学年指定点呼（8期のみ集合・点呼）の個人予定表・係別時間割連動
  const roles = P.normalizeConcertRoles([
    { id: 'r_rec', name: '受付', shifts: [{ id: 's1', label: '全体', memberIds: ['m7'] }] },
    { id: 'r_stg', name: '舞台', shifts: [{ id: 's2', label: '全体', memberIds: ['m8'] }] }
  ]);
  const ds = {
    roles,
    program: { startTime: '13:30', items: [] },
    timeline: [
      { id: 'tl_g8', time: '09:00', endTime: '09:10', title: '8期 集合・点呼', staff: '8期', kind: 'gather', checks: [] },
      { id: 'tl_gall', time: '09:15', endTime: '09:25', title: '全体集合・点呼', staff: '', kind: 'gather', checks: [] },
      {
        id: 'tl_br', time: '12:30', endTime: '13:00', title: '開場準備',
        branches: [
          { id: 'b1', groupLabel: '受付', title: 'ロビー受付設営', checks: [{ id: 'c1', text: '釣銭確認', assignee: '', done: false }] },
          { id: 'b2', groupLabel: 'その他', title: '楽屋待機・発声', checks: [{ id: 'c2', text: '衣装最終確認', assignee: '', done: false }] }
        ]
      }
    ]
  };

  // 7期（受付担当）：受付分岐のみ出て「その他」分岐や「8期 集合・点呼」は出ない
  const mt7 = P.buildConcertMemberTimetableEntries(ds, 'id:m7', catalog);
  assert.ok(mt7.entries.some(e => e.title.includes('ロビー受付設営')), '受付担当に受付分岐が出る');
  assert.ok(!mt7.entries.some(e => e.title.includes('楽屋待機・発声')), '受付担当にその他分岐は重複しない');
  assert.ok(!mt7.entries.some(e => e.title === '8期 集合・点呼'), '7期に8期限定の集合・点呼は出ない');
  assert.ok(mt7.entries.some(e => e.title === '全体集合・点呼'), '全体集合・点呼は出る');

  // 8期（舞台担当）：受付ではないので「その他」分岐が自動適用され、「8期 集合・点呼」も出る
  const mt8 = P.buildConcertMemberTimetableEntries(ds, 'id:m8', catalog);
  assert.ok(!mt8.entries.some(e => e.title.includes('ロビー受付設営')), '舞台担当に受付分岐は出ない');
  assert.ok(mt8.entries.some(e => e.title.includes('楽屋待機・発声') && e.badge === 'その他'), '舞台担当にその他分岐が自動割当される');
  assert.ok(mt8.entries.some(e => e.checks.some(c => c.text === '衣装最終確認')), 'その他分岐のチェック項目も含まれる');
  assert.ok(mt8.entries.some(e => e.title === '8期 集合・点呼' && e.category === 'direct'), '8期に8期限定の集合・点呼が出る');

  // 9期（係未割当）：「その他」分岐が自動適用される
  const mt9 = P.buildConcertMemberTimetableEntries(ds, 'id:m9', catalog);
  assert.ok(mt9.entries.some(e => e.title.includes('楽屋待機・発声') && e.badge === 'その他'), '係未割当の9期にもその他分岐が自動割当される');

  // 係別時間割：舞台係には「その他」分岐が出て、受付係には出ない
  const recTt = P.buildConcertRoleTimetableEntries(ds, '受付');
  assert.ok(recTt.some(e => e.title.includes('ロビー受付設営')));
  assert.ok(!recTt.some(e => e.title.includes('楽屋待機・発声')));
  const stgTt = P.buildConcertRoleTimetableEntries(ds, '舞台');
  assert.ok(stgTt.some(e => e.title.includes('楽屋待機・発声') && e.badge === 'その他'));
});

test('groupConcertRoleLinkedChecksBySlot: 係分担タスクを進行表の時間帯・行ごとにブロック分けし印刷にも反映する (v20.86)', () => {
  const P = loadChoirPureContext();
  const roles = P.normalizeConcertRoles([
    { id: 'r1', name: '受付', shifts: [{ id: 's1', label: '通し', members: ['山田花子'] }] }
  ]);
  const timeline = [
    {
      id: 't1',
      time: '12:30',
      endTime: '13:00',
      title: '会場準備',
      branches: [
        {
          id: 'b1',
          groupLabel: '受付',
          title: 'ロビー受付設営',
          checks: [
            { id: 'c1', text: '長机・椅子設置', assignee: '受付', done: false },
            { id: 'c2', text: '釣銭・名簿確認', assignee: '受付', done: true }
          ]
        },
        { id: 'b2', groupLabel: 'その他', title: '楽屋待機', checks: [] }
      ]
    },
    {
      id: 't2',
      time: '13:00',
      endTime: '13:30',
      title: '開場・案内',
      staff: '受付',
      checks: [
        { id: 'c3', text: 'プログラム手渡し', assignee: '受付', done: false }
      ],
      branches: []
    }
  ];
  const linked = P.collectConcertRoleLinkedChecks(timeline, roles, '受付');
  const groups = P.groupConcertRoleLinkedChecksBySlot(linked);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].key, 't1::b1');
  assert.equal(groups[0].timeLabel, '12:30〜13:00');
  assert.equal(groups[0].slotTitle, 'ロビー受付設営');
  assert.equal(groups[0].checks.length, 2);
  assert.equal(groups[1].key, 't2::');
  assert.equal(groups[1].timeLabel, '13:00〜13:30');
  assert.equal(groups[1].slotTitle, '開場・案内');
  assert.equal(groups[1].checks.length, 1);

  const pages = P.buildConcertSheetPagesHTML(
    { id: 'ev_grp', name: '第38回定期演奏会', date: '2027-03-26', venue: 'ホール' },
    { timeline, roles, program: { startTime: '13:30', items: [] } },
    { timeline: false, program: false, stageMaps: false, roles: true, packing: false }
  );
  const joined = pages.join('\n');
  assert.ok(joined.includes('12:30〜13:00</span> ｜ ロビー受付設営'), '係分担印刷に時間帯ブロック見出し（自係名重複なし）が含まれる');
  assert.ok(joined.includes('13:00〜13:30</span> ｜ 開場・案内'), '2つ目の時間帯ブロック見出しが含まれる');
  assert.ok(!joined.includes('当日の係別 集合時刻・場所一覧'), '重複する係別集合時刻サマリー表は出力しない');

  // 積込リストの階層（セット中身 subItems）の正規化＆A4印刷出力
  const packed = P.normalizeConcertPacking([
    {
      id: 'pk1',
      category: 'staff',
      name: '受付セット',
      qty: '1式',
      place: '受付',
      subItems: [
        { id: 'pks1', name: '釣銭箱', qty: '1', note: '千円札10枚', checkOut: true, checkBack: false },
        { id: 'pks2', name: '付箋・マジック', qty: '1式', note: '', checkOut: false, checkBack: false }
      ]
    }
  ]);
  assert.equal(packed[0].subItems.length, 2);
  assert.equal(packed[0].subItems[0].name, '釣銭箱');
  const packPages = P.buildConcertSheetPagesHTML(
    { id: 'ev_pk', name: '第38回定期演奏会', date: '2027-03-26', venue: 'ホール' },
    { timeline: [], roles: [], packing: packed, program: { startTime: '13:30', items: [] } },
    { timeline: false, program: false, stageMaps: false, roles: false, packing: true }
  );
  const packJoined = packPages.join('\n');
  assert.ok(packJoined.includes('受付セット'), '親項目が印刷される');
  assert.ok(packJoined.includes('1-1') && packJoined.includes('└</span>釣銭箱'), '子項目が階層番号と余白付きインデント記号で印刷される');
  assert.ok(packJoined.includes('1-2') && packJoined.includes('└</span>付箋・マジック'), '2つ目の子項目も印刷される');
});

test('v20.89: カレンダー連携タイトルの練習ゴール自動混入除外＆企画のみ日の通常練習誤判定防止', () => {
  const P = loadChoirPureContext();
  P.__setTestDb({
    calendarSyncItems: [
      {
        id: 'cal_hatsumode',
        target_date: '2027-01-05',
        item_kind: 'project',
        sync_state: 'synced',
        summary: '初詣企画'
      },
      {
        id: 'cal_practice_mixed',
        target_date: '2027-01-06',
        item_kind: 'practice',
        sync_state: 'synced',
        summary: '午前練習（初詣企画あり）'
      }
    ],
    dailyPlans: {
      '2027-01-05': {
        date: '2027-01-05',
        status: 'approved',
        updated_by: 'Googleカレンダー連携',
        goal: '初詣企画',
        source_note: '[Googleカレンダー連携] 初詣企画',
        timetable: [],
        part_plans: {},
        day_schedule: { timeline: [{ id: 'r1', time: '09:00', title: '集合' }] }
      },
      '2027-01-06': {
        date: '2027-01-06',
        status: 'approved',
        updated_by: 'Googleカレンダー連携',
        goal: '午前練習（初詣企画あり）',
        source_note: '[Googleカレンダー連携] 午前練習（初詣企画あり）',
        timetable: [],
        part_plans: {}
      },
      '2027-01-07': {
        date: '2027-01-07',
        status: 'approved',
        updated_by: '顧問',
        goal: '冬の底で p.12〜18 の音取りを完了する',
        source_note: '[Googleカレンダー連携] 放課後練習',
        timetable: [],
        part_plans: {}
      }
    },
    exercises: {}
  });

  assert.equal(P.isAutoGeneratedCalendarGoal('2027-01-05'), true);
  assert.equal(P.getEffectivePracticeGoal('2027-01-05'), '');
  assert.equal(P.hasActivePracticePlan('2027-01-05'), false, '企画のみの日で day_schedule があっても通常練習あり扱いにならない');

  assert.equal(P.isAutoGeneratedCalendarGoal('2027-01-06'), true);
  assert.equal(P.getEffectivePracticeGoal('2027-01-06'), '', 'カレンダー予定タイトルそのままの自動生成ゴールは除外される');
  assert.equal(P.hasActivePracticePlan('2027-01-06'), true, 'practice カレンダー予定がある日は練習あり扱い');

  assert.equal(P.isAutoGeneratedCalendarGoal('2027-01-07'), false);
  assert.equal(P.getEffectivePracticeGoal('2027-01-07'), '冬の底で p.12〜18 の音取りを完了する', '手動入力した練習ゴールはそのまま残る');
});

test('v20.90: daily_plans 未生成でも practice カレンダー予定がある日は練習日扱い・時間帯補完（手動OFFは優先）', () => {
  const P = loadChoirPureContext();
  P.__setTestDb({
    googleSyncConfig: {
      bridgeConfigured: true,
      lastSyncedAt: '2026-12-26T00:00:00Z',
      treatEmptyCalendarDaysAsOff: true,
      syncedRangeMin: '2026-12-01',
      syncedRangeMax: '2027-03-31'
    },
    calendarSyncItems: [
      {
        id: 'cal_0105_proj',
        target_date: '2027-01-05',
        item_kind: 'project',
        sync_state: 'synced',
        summary: '初詣企画',
        start_time: '09:30',
        end_time: '13:00',
        is_all_day: false
      },
      {
        id: 'cal_0105_prac',
        target_date: '2027-01-05',
        item_kind: 'practice',
        sync_state: 'synced',
        summary: '部活',
        start_time: '14:00',
        end_time: '17:00',
        location: '合唱室',
        is_all_day: false
      },
      {
        id: 'cal_0108_prac',
        target_date: '2027-01-08',
        item_kind: 'practice',
        sync_state: 'synced',
        summary: '放課後練習',
        start_time: '15:35',
        end_time: '17:00',
        is_all_day: false
      }
    ],
    dailyPlans: {
      '2027-01-08': {
        date: '2027-01-08',
        status: 'approved',
        updated_by: '顧問',
        goal: '🌿 臨時休養日（OFF）',
        timetable: []
      }
    },
    exercises: {},
    events: []
  });

  // daily_plans 未生成でも practice 予定がある 2027-01-05 は練習日扱い＆「カレンダー予定なし」にならない
  assert.equal(P.hasActivePracticePlan('2027-01-05'), true);
  assert.equal(P.isCalendarManagedEmptyOffDay('2027-01-05'), false);
  const plan0105 = P.getPlanByDate('2027-01-05');
  assert.equal(plan0105.practice_start, '14:00');
  assert.equal(plan0105.practice_end, '17:00');
  assert.equal(plan0105.goal, '');
  assert.ok(plan0105.source_note.includes('[Googleカレンダー連携]') && plan0105.source_note.includes('部活'));

  // 手動で OFF 設定されている 2027-01-08 は practice 予定があっても手動OFFを優先
  assert.equal(P.hasActivePracticePlan('2027-01-08'), false);
  assert.equal(P.isEffectiveOffDay('2027-01-08'), true);

  // カレンダー予定が無い 2027-01-09 は従来どおり「カレンダー予定なしのお休み」
  assert.equal(P.hasActivePracticePlan('2027-01-09'), false);
  assert.equal(P.isCalendarManagedEmptyOffDay('2027-01-09'), true);
});

test('v20.91: 予定作成タイムテーブルの隙間連結＆所要時間クイック適用', () => {
  const P = loadChoirPureContext();
  const s1 = P.applySlotDurationMinutes({ id: 't1', startTime: '15:35', endTime: '15:50', typeId: 'exercise' }, 20);
  assert.equal(s1.endTime, '15:55');

  const packed = P.packTimetableSlotsSequentially([
    { id: 't1', startTime: '15:35', endTime: '15:50', typeId: 'exercise' },
    { id: 't2', startTime: '16:10', endTime: '16:35', typeId: 'part' },
    { id: 't3', startTime: '16:50', endTime: '17:20', typeId: 'all' }
  ], '15:35', '17:00');
  assert.equal(packed[0].startTime, '15:35');
  assert.equal(packed[0].endTime, '15:50');
  assert.equal(packed[1].startTime, '15:50');
  assert.equal(packed[1].endTime, '16:15');
  assert.equal(packed[2].startTime, '16:15');
  assert.equal(packed[2].endTime, '16:45');
});

test('v20.92: 当日予定ビルダーの専用ページ化（戻り先解決・未保存変更判定）', () => {
  const P = loadChoirPureContext();
  assert.equal(P.resolveBuilderReturnTab('events', false), 'events');
  assert.equal(P.resolveBuilderReturnTab('today', true), 'today');
  assert.equal(P.resolveBuilderReturnTab('dayScheduleBuilder', false), 'events', '自分自身を戻り先にしない');
  assert.equal(P.resolveBuilderReturnTab('dayScheduleBuilder', true), 'today', '企画モードで自分自身ならtodayへ戻す');
  assert.equal(P.resolveBuilderReturnTab('', false), 'events');

  const base = { gatherTime: '09:00', timeline: [{ id: 'r1', time: '09:00', title: '集合' }] };
  const snap = JSON.stringify(base);
  assert.equal(P.isDayScheduleDraftDirty(base, snap), false);
  const edited = { ...base, timeline: [{ id: 'r1', time: '09:15', title: '集合' }] };
  assert.equal(P.isDayScheduleDraftDirty(edited, snap), true);
});

test('v20.93: ChoirViews.dayScheduleBuilder の render（HTML文字列返却）と bind 契約', () => {
  const P = loadChoirPureContext();
  const view = P.__views?.dayScheduleBuilder;
  assert.ok(view && typeof view.render === 'function' && typeof view.bind === 'function');
  const html = view.render();
  assert.equal(typeof html, 'string');
  assert.ok(html.length > 0 && !html.includes('undefined'));
  assert.ok(html.includes('編集中の当日予定・進行表がありません'));
});

test('v20.94: その他の係設定後に別係を追加しても重複判定されず、個人予定表でも重複出力しない', () => {
  const P = loadChoirPureContext();
  assert.equal(P.isConcertOtherAssignee('その他'), true);
  assert.equal(P.isConcertOtherAssignee('その他の係'), true);
  assert.equal(P.isConcertOtherAssignee('そのほかの係'), true);
  assert.equal(P.isConcertOtherAssignee('その他（他の係以外）'), true);
  assert.equal(P.isConcertOtherAssignee('受付'), false);

  P.__setTestDb({
    members: [
      { id: 'u1', nickname: '山田花子', part: 'S', cohort: 8, is_approved: true, member_status: 'active' },
      { id: 'u2', nickname: '鈴木一郎', part: 'T', cohort: 8, is_approved: true, member_status: 'active' },
      { id: 'u3', nickname: '佐藤美咲', part: 'A', cohort: 9, is_approved: true, member_status: 'active' }
    ]
  });
  const catalog = P.getConcertSelectableMembers();
  const roles = P.normalizeConcertRoles([
    { id: 'r_other', name: 'その他の係', shifts: [{ id: 's0', label: '全体', memberIds: ['u1', 'u2', 'u3'] }] },
    { id: 'r_rec', name: '受付', shifts: [{ id: 's1', label: '全体', memberIds: ['u1'] }] },
    { id: 'r_stg', name: '舞台', shifts: [{ id: 's2', label: '全体', memberIds: ['u2'] }] }
  ]);
  const timeline = [
    {
      id: 'tl1',
      time: '12:30',
      endTime: '13:00',
      title: '開場準備',
      branches: [
        { id: 'b1', groupLabel: 'その他の係', title: '楽屋待機', checks: [{ id: 'c1', text: '衣装確認', assignee: 'その他の係', done: false }] },
        { id: 'b2', groupLabel: '受付', title: '受付設営', checks: [] },
        { id: 'b3', groupLabel: '舞台', title: 'ひな壇準備', checks: [] }
      ]
    },
    { id: 'tl2', time: '13:00', endTime: '13:15', title: 'その他移動', staff: 'その他', checks: [] },
    { id: 'tl3', time: '13:00', endTime: '13:15', title: '受付待機', staff: '受付', checks: [] }
  ];

  // 「その他の係」に全員が入っていても、別係（受付・舞台）との重複判定は起きない
  const conflicts = P.detectConcertRoleConflicts(timeline, roles);
  assert.equal(conflicts.length, 0);

  // 通常の別係どうしの兼任重複は引き続き検出される
  const rolesWithRealDup = P.normalizeConcertRoles([
    ...roles,
    { id: 'r_door', name: 'ドアマン', shifts: [{ id: 's3', label: '全体', memberIds: ['u1'] }] }
  ]);
  const tlWithRealDup = [
    ...timeline,
    { id: 'tl4', time: '13:00', endTime: '13:15', title: '扉スタンバイ', staff: 'ドアマン', checks: [] }
  ];
  const realConflicts = P.detectConcertRoleConflicts(tlWithRealDup, rolesWithRealDup);
  assert.equal(realConflicts.length, 1);
  assert.equal(realConflicts[0].type, 'member');
  assert.ok(realConflicts[0].label.includes('山田花子'));

  // 個人予定表: 受付担当(u1)は「受付設営」のみ出て「楽屋待機(その他の係)」は重複しない
  const ds = { timeline, roles, program: { startTime: '13:30', items: [] } };
  const mt1 = P.buildConcertMemberTimetableEntries(ds, 'id:u1', catalog);
  assert.ok(mt1.entries.some(e => e.title.includes('受付設営')));
  assert.ok(!mt1.entries.some(e => e.title.includes('楽屋待機')));

  // 個人予定表: 受付も舞台も担当していないu3には「楽屋待機(その他の係)」が出る
  const mt3 = P.buildConcertMemberTimetableEntries(ds, 'id:u3', catalog);
  assert.ok(mt3.entries.some(e => e.title.includes('楽屋待機') && e.badge === 'その他'));
});

test('PDF/print check list renders each task on its own aligned row without slash joining (v20.95)', () => {
  const P = loadChoirPureContext();
  const html = P.renderConcertPrintCheckListHTML([
    { id: 'c1', text: 'プログラムを手渡し', assignee: '受付', done: false },
    { id: 'c2', text: '来場者アンケート手渡し', assignee: '受付', done: true },
    { id: 'c3', text: '   ', assignee: '', done: false }
  ]);
  assert.ok(html.includes('class="cs-chk-list"'));
  assert.equal((html.match(/class="cs-chk-row"/g) || []).length, 2);
  assert.equal((html.match(/<svg width="11" height="11" viewBox="-1 -1 14 14"/g) || []).length, 2, '印刷用はアプリ上のdone状態に関わらず未チェックSVG四角ボックスで統一');
  assert.ok(!html.includes(' ／ '));

  // buildConcertSheetPagesHTML の進行表・係分担表・係別時間割でも cs-chk-row で1タスク1行出力される
  const ev = { name: '定期演奏会', date: '2027-03-26', venue: 'さくらぷらざ' };
  const ds = {
    timeline: [
      {
        id: 't1',
        time: '17:00',
        endTime: '17:27',
        title: '開場',
        branches: [
          {
            id: 'b1',
            groupLabel: '受付',
            title: '受付',
            checks: [
              { id: 'ck1', text: 'プログラム手渡し', assignee: '受付', done: false },
              { id: 'ck2', text: 'アンケート手渡し', assignee: '受付', done: false }
            ]
          }
        ]
      }
    ],
    roles: [{ id: 'r1', name: '受付', shifts: [{ id: 's1', label: '全体', members: ['山田花子'] }] }],
    program: { startTime: '17:30', items: [] },
    packing: []
  };
  const pages = P.buildConcertSheetPagesHTML(ev, ds, {
    timeline: true,
    program: false,
    roles: true,
    roleTimetables: true,
    memberTimetables: false,
    packing: false
  });
  const joined = pages.join('\n');
  assert.ok(joined.includes('class="cs-chk-row"'));
  assert.ok(!joined.includes('プログラム手渡し(受付) ／ アンケート手渡し(受付)'));
});

test('v20.104: お知らせ・外部演奏会(other)のホームコンパクト枠表示とやえいずむ自動分類', () => {
  const P = loadChoirPureContext();
  const W = P.__window;
  assert.equal(W.CALENDAR_ITEM_KIND_META.other.icon, '📢');
  assert.equal(W.CALENDAR_ITEM_KIND_META.other.label, 'お知らせ・外部演奏会');

  P.__setTestDb({
    calendarSyncItems: [
      {
        id: 'sync_yaeism',
        target_date: '2026-12-27',
        summary: 'やえいずむ',
        item_kind: 'other',
        sync_state: 'synced',
        is_all_day: false,
        start_time: '14:00',
        end_time: '16:00',
        location: '市民ホール',
        description: '外部演奏会のご案内'
      }
    ]
  });
  const noticeHtml = W.renderDateCalendarNoticesHTML('2026-12-27');
  assert.ok(noticeHtml.includes('お知らせ・外部演奏会（1件・練習カウント外）'));
  assert.ok(noticeHtml.includes('やえいずむ'));
  assert.ok(noticeHtml.includes('14:00〜16:00'));
  assert.ok(noticeHtml.includes('市民ホール'));

  // extra（企画・一部部員枠）には other を含めない
  const extraHtml = W.renderDateCalendarExtraActivitiesHTML('2026-12-27');
  assert.equal(extraHtml, '');

  // google-sync/index.ts で やえいずむ / 外部演奏会 が other になることをソース検証
  const gsSrc = fs.readFileSync(path.join(ROOT, 'supabase/functions/google-sync/index.ts'), 'utf8');
  const m = gsSrc.match(/function classifyCalendarItem[\s\S]*?\n\}/);
  assert.ok(m, 'classifyCalendarItem exists');
  assert.ok(/やえいずむ.*[\s\S]*?return "other";/.test(m[0]), 'やえいずむ returns other');
});

test('v20.105: 進行表ベクターPDF出力（空チェック除去・差分バッジ・重複抑止・rowspan廃止・開場時刻・ギャップ検知・会場名省略）', () => {
  const P = loadChoirPureContext();

  // 1. 空チェックボックス・記号のみゴミ行の厳密除外
  const cleaned = P.sanitizeConcertPrintChecks([
    { id: '1', text: '  ' },
    { id: '2', text: '□' },
    { id: '3', text: '☐  \n   ' },
    { id: '4', text: '□ ポスター掲示\n\n  ' },
    { id: '5', text: '受付準備', assignee: '受付', done: true }
  ]);
  assert.equal(cleaned.length, 2);
  assert.equal(cleaned[0].text, 'ポスター掲示');
  assert.equal(cleaned[1].text, '受付準備');

  // 2. タイトル先頭語の重複バッジ抑止
  assert.equal(P.shouldShowConcertKindBadge('集合', '集合・点呼・確認'), false);
  assert.equal(P.shouldShowConcertKindBadge('休憩', 'お昼休憩'), false);
  assert.equal(P.shouldShowConcertKindBadge('受付', '受付設営開始'), false);
  assert.equal(P.shouldShowConcertKindBadge('本番', '第1部 合唱ステージ'), true);

  // 3. サブタスク担当バッジの差分表示（親と同じ担当は省略・全員ブロック内の裏方係は強調）
  assert.equal(P.shouldShowConcertCheckAssignee('受付', '受付'), false);
  assert.equal(P.shouldShowConcertCheckAssignee('受付係', '受付'), false);
  assert.equal(P.shouldShowConcertCheckAssignee('全員', '全員'), false);
  assert.equal(P.shouldShowConcertCheckAssignee('ひな壇・バミリ', '全員'), 'accent');
  assert.equal(P.shouldShowConcertCheckAssignee('アナウンス', '全員'), 'accent');

  // 4. 会場名プレフィックス省略
  assert.equal(P.shortenConcertPlaceName('さくらぷらざ屋内ホール前', '戸塚区民文化センター さくらぷらざ', true), '屋内ホール前');
  assert.equal(P.shortenConcertPlaceName('さくらぷらざ', 'さくらぷらざ', true), 'さくらぷらざ');
  assert.equal(P.shortenConcertPlaceName('さくらぷらざ屋内ホール前', 'さくらぷらざ', false), 'さくらぷらざ屋内ホール前');

  // 5. ベクター印刷HTML：4枠サマリー(開場時刻)・rowspan廃止・ギャップ行・列幅・thead反復・高コントラストCSS
  const ev = { id: 'ev_v105', name: '第38回定期演奏会', date: '2027-03-26', venue: 'さくらぷらざ', eventType: 'concert' };
  const ds = {
    gatherTime: '08:50',
    gatherPlace: 'さくらぷらざ屋内ホール前',
    stageTime: '17:30',
    dismissTime: '20:00',
    timeline: [
      { id: 't1', time: '08:50', endTime: '09:30', title: '集合・点呼・確認', place: 'さくらぷらざ屋内ホール前', staff: '全員', kind: 'gather', checks: [{ id: 'c0', text: '   ' }] },
      { id: 't2', time: '10:00', endTime: '10:45', title: '全体GP', place: 'さくらぷらざホール', staff: '全員', kind: 'rehearsal', checks: [
        { id: 'c1', text: '発声・立ち位置確認', assignee: '全員', done: false },
        { id: 'c2', text: '下手マイクセット', assignee: 'アナウンス', done: false }
      ] },
      {
        id: 't3',
        time: '15:00',
        endTime: '16:30',
        title: '開場準備',
        branches: [
          { id: 'b1', groupLabel: '受付', title: '受付設営開始', place: 'さくらぷらざホワイエ', checks: [
            { id: 'bc1', text: '机配置', assignee: '受付', done: false },
            { id: 'bc2', text: '看板搬入', assignee: '舞台', done: false }
          ] },
          { id: 'b2', groupLabel: 'ドアマン', title: '客席扉確認', place: 'さくらぷらざ客席', checks: [] }
        ]
      },
      { id: 't4', time: '17:00', endTime: '17:30', title: '開場・お客様案内', place: 'さくらぷらざホワイエ', staff: '受付', kind: 'normal', checks: [] }
    ],
    roles: [],
    program: { startTime: '17:30', items: [] },
    packing: []
  };

  assert.equal(P.resolveConcertOpenTime(ds), '17:00');
  const gaps = P.detectConcertTimelineGaps(ds.timeline, 5);
  assert.equal(gaps.get(0)?.gapMin, 30);

  const vecHtml = P.buildConcertVectorPrintHTML(ev, ds, {
    timeline: true,
    program: false,
    stageMaps: false,
    roles: false,
    packing: false,
    showGaps: true,
    omitVenuePrefix: true
  });
  assert.ok(vecHtml.includes('size: A4 portrait;'));
  assert.ok(vecHtml.includes('margin: 10mm 12mm;'));
  assert.ok(vecHtml.includes('display: table-header-group;'));
  assert.ok(vecHtml.includes('width:14%;') && vecHtml.includes('width:52%;') && vecHtml.includes('width:17%;'));
  assert.ok(vecHtml.includes('開場時刻') && vecHtml.includes('17:00'));
  assert.ok(vecHtml.includes('予定未設定 ／ 移動・予備時間（30分）'));
  assert.ok(!vecHtml.includes('rowspan='));
  assert.ok(!vecHtml.includes('cs-time-cont-lbl">続き</span>'), '同一ページ内同時並行に「続き」バッジを出さない');
  assert.ok(vecHtml.includes('cs-tl-parallel-cont') && !vecHtml.includes('cs-time-cont">15:00〜16:30</span>'), '同時並行2行目以降は親と同一時刻を重複表示しない');
  assert.ok(vecHtml.includes('屋内ホール前') && !vecHtml.includes('<td>さくらぷらざ屋内ホール前</td>'));
  assert.ok(vecHtml.includes('cs-chk-who cs-chk-who-accent">アナウンス</span>'));
  assert.ok(!vecHtml.includes('cs-chk-who">受付</span>'));
  assert.ok(vecHtml.includes('cs-chk-who cs-chk-who-accent">舞台</span>'));

  // showGaps: false でギャップ行が非表示になる
  const vecNoGap = P.buildConcertVectorPrintHTML(ev, ds, { timeline: true, program: false, roles: false, packing: false, showGaps: false });
  assert.ok(!vecNoGap.includes('予定未設定 ／ 移動・予備時間'));
});

test('v20.106: 進行表PDF全4パート描画バグ・フォントフォールバック・重複整理・空枠/空行除外', () => {
  const P = loadChoirPureContext();

  // 1. テキスト内担当名の自動重複省略（7期男子点呼に7期バッジを出さない）
  assert.equal(P.shouldShowConcertCheckAssignee('7期', '全員', '7期男子点呼'), false);
  assert.equal(P.shouldShowConcertCheckAssignee('8期', '全員', '7期男子点呼'), 'accent');

  // 2. 3件以上連続する同一担当サブタスクはグループ小見出し1つに集約
  const groupedChkHtml = P.renderConcertPrintCheckListHTML([
    { id: 'g1', text: 'ひな壇配置', assignee: 'ひな壇・バミリ', done: false },
    { id: 'g2', text: 'バミリ確認', assignee: 'ひな壇・バミリ', done: false },
    { id: 'g3', text: 'ピアノ位置確認', assignee: 'ひな壇・バミリ', done: false },
    { id: 'g4', text: 'マイク音量確認', assignee: 'アナウンス', done: false }
  ], { showAssignee: true, parentAssignee: '全員' });
  assert.ok(groupedChkHtml.includes('cs-chk-grp-hd'), '3件以上連続はグループ小見出しにまとめる');
  assert.equal((groupedChkHtml.match(/ひな壇・バミリ/g) || []).length, 1, 'ひな壇・バミリが1回だけ出力される');
  assert.ok(groupedChkHtml.includes('アナウンス'), '単発の別担当は行バッジで維持');

  // 3. 係分担の連動タスク見出し整形（他係連結文字列・別行動・自係名重複を除去）
  assert.equal(P.formatConcertRoleSlotTitle('ドアマン', 'ひな壇・バミリ: ひな壇撤去開始/受付:受付撤去開始/ドアマン:別行動', 'ドアマン'), '');
  assert.equal(P.formatConcertRoleSlotTitle('受付', '受付', '受付'), '');
  assert.equal(P.formatConcertRoleSlotTitle('ドアマン', '客席扉オープン', 'ドアマン'), '客席扉オープン');

  // 4. 長い係名は <wbr> 付きで自然な位置で折り返し、短い係名は nowrap
  const shortStaff = P.formatConcertStaffLabelHTML('受付');
  assert.ok(shortStaff.includes('class="cs-staff-label"') && !shortStaff.includes('cs-staff-label-wrap'));
  const longStaff = P.formatConcertStaffLabelHTML('鍵・楽屋・タイムキーパー');
  assert.ok(longStaff.includes('cs-staff-label-wrap') && longStaff.includes('・<wbr>'));

  // 5. 全4パート統合ベクターPDF出力検証
  const ev = { id: 'ev_v106', name: '第38回定期演奏会', date: '2027-03-26', venue: 'さくらぷらざ', eventType: 'concert' };
  const ds = {
    gatherTime: '08:50',
    gatherPlace: 'さくらぷらざ',
    stageTime: '17:30',
    dismissTime: '20:00',
    timeline: [
      {
        id: 'tl1', time: '17:59', endTime: '18:12', title: '休憩(13分)', place: 'さくらぷらざホワイエ・客席', staff: 'ドアマン・受付', kind: 'break', checks: []
      },
      {
        id: 'tl2', time: '19:30', endTime: '19:50', title: 'ひな壇・バミリ: ひな壇撤去開始/ドアマン:別行動',
        branches: [
          { id: 'b1', groupLabel: 'ドアマン', title: '', place: 'さくらぷらざ客席', checks: [{ id: 'bc1', text: '忘れ物確認', assignee: 'ドアマン', done: false }] },
          { id: 'b2', groupLabel: '受付', title: '受付', place: 'さくらぷらざホワイエ', checks: [{ id: 'bc2', text: 'アンケート回収', assignee: '受付', done: false }] }
        ]
      }
    ],
    program: {
      startTime: '18:15',
      items: [
        { id: 'p1', rowType: 'action', part: '第1部', title: '入場', actor: '全員', moveFrom: '下手袖', moveTo: '', durationSec: 30, cue: '本ベル後' },
        { id: 'p2', rowType: 'item', part: '第1部', title: '影絵', conductor: '成岡想太', accompanist: '纐纈健太', durationSec: 240, changeoverSec: 30, stageSetup: { pianoLid: '半開', pianoStand: true, riser: 'ひな壇3段' } },
        { id: 'p3', rowType: 'item', part: 'ロビー演奏', title: '酒頌', conductor: '成岡想太', accompanist: '', durationSec: 240, changeoverSec: 0, stageSetup: { pianoLid: 'ピアノなし' } }
      ]
    },
    roles: [
      { id: 'r1', name: 'ドアマン', teacher: '', prepTasks: '', showTasks: '', cleanupTasks: '', shifts: [{ id: 's1', label: '担当者', members: ['穴見風乃'] }, { id: 's2', label: '第2部', members: [] }] },
      { id: 'r2', name: 'ステージマネージャー', teacher: '', prepTasks: '', showTasks: '', cleanupTasks: '', shifts: [{ id: 's3', label: '全体', members: [] }] }
    ],
    packing: [
      { id: 'pk_empty', category: 'instruments', name: '', qty: '1', owner: '', place: '', note: '', checkOut: false, checkBack: false, subItems: [] },
      {
        id: 'pk_valid', category: 'carry', name: '受付セット', qty: '1', owner: '', place: '', note: '', checkOut: false, checkBack: false,
        subItems: [{ id: 'sub1', name: '筆記用具', qty: '5', note: '', checkOut: true, checkBack: false }]
      }
    ]
  };

  const fullHtml = P.buildConcertVectorPrintHTML(ev, ds, {
    timeline: true,
    program: true,
    includeActions: true,
    stageMaps: false,
    roles: true,
    packing: true,
    showGaps: false,
    omitVenuePrefix: true,
    includeEmptyRoleNotes: false
  });

  // フォント優先順（Hiragino/Yu Gothic/Meiryoフォールバック・Noto Sans JP除外・font-synthesis:none＆weight:700正規化）
  assert.ok(fullHtml.includes('"Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", sans-serif !important'));
  assert.ok(!fullHtml.includes('BIZ UDPGothic'), 'BIZ UDPGothic を除外している');
  assert.ok(fullHtml.includes('font-synthesis: none !important;'));
  assert.ok(!fullHtml.includes('Noto Sans JP'), '印刷CSSからWebフォント Noto Sans JP を除外している');
  assert.ok(fullHtml.includes('position: static !important;'));
  assert.ok(fullHtml.includes('纐纈健太'));

  // 全体進行表：開場未設定・終演あり時は4枠、重複会場名サブ省略・所要時間は独立ブロック(.cs-time-dur)・colgroup固定
  assert.ok(fullHtml.includes('cs-keybar'), 'サマリーカードが出力される');
  assert.ok(fullHtml.includes('<span class="cs-time-dur">(13分)</span>'));
  assert.ok(fullHtml.includes('<colgroup><col style="width:14%;"><col style="width:52%;"><col style="width:17%;"><col style="width:17%;"></colgroup>'));

  // プログラム進行表：colgroup6列固定(4列目19%)・曲番1,2・配置（→ — なし）・指揮/伴奏チップ分離
  assert.ok(fullHtml.includes('<colgroup><col style="width:7%;"><col style="width:8%;"><col style="width:24%;"><col style="width:19%;"><col style="width:12%;"><col style="width:30%;"></colgroup>'));
  assert.ok(fullHtml.includes('cs-order-num">1</span>') && fullHtml.includes('cs-order-num">2</span>'));
  assert.ok(fullHtml.includes('配置</span>下手袖') && !fullHtml.includes('下手袖 → <strong>—</strong>'));
  assert.ok(fullHtml.includes('class="cs-role-chip" style="flex-shrink:0;display:inline-block;padding:0 3px;border:1px solid #64748b;color:#0f172a !important;">指</span><span class="cs-person-name cs-bold">成岡想太</span>'));
  assert.ok(fullHtml.includes('class="cs-role-chip" style="flex-shrink:0;display:inline-block;padding:0 3px;border:1px solid #64748b;color:#0f172a !important;">伴</span><span class="cs-person-name">纐纈健太</span>'));
  assert.ok(fullHtml.includes('<td colspan="6" style="text-align:left;white-space:nowrap;">■ ロビー演奏'), '部見出しは単一tbody内のcolspan=6 text-align:left nowrapで出力');

  // 係分担表：別行動/他係混入なし・空3カラム非表示・未割当シフト非表示・空係コンパクト化・見出し絵文字なし・ラベル余白
  assert.ok(!fullHtml.includes('別行動'), '別行動が出力されない');
  assert.ok(!fullHtml.includes('事前・当日準備業務'), '空の3カラム表はデフォルト非表示');
  assert.ok(!fullHtml.includes('（未割当）'), '未割当シフトは非表示');
  assert.ok(fullHtml.includes('cs-role-box-compact'), '空係カードはコンパクト表示');
  assert.ok(fullHtml.includes('class="cs-shift-lbl" style="margin-right:6px;">'), '係分担ラベルと氏名の間に余白が入る');

  // 積込リスト：8列colgroup固定(行6%/帰6%)・空ダミー行除外・四辺描画HTMLボックス・空欄下に〃を出さない
  assert.ok(fullHtml.includes('<colgroup><col style="width:7%;"><col style="width:35%;"><col style="width:7%;"><col style="width:13%;"><col style="width:13%;"><col style="width:13%;"><col style="width:6%;"><col style="width:6%;"></colgroup>'));
  assert.ok(!fullHtml.includes('楽器・舞台備品'), '有効行0件のカテゴリは非表示');
  assert.ok(fullHtml.includes('width:11px;height:11px;border:1.4px solid #0f172a;box-sizing:border-box;background:#ffffff;vertical-align:middle;margin:1px auto;'), '積込リストは四辺描画のHTMLチェックボックスを使用');
  assert.ok(!fullHtml.includes('>〃<'), '親の責任者・置き場が空欄なら子行に〃を出さない');
});

test('v20.107: Private Storage 公開URL後方互換抽出・SW supabase.co 除外・Edge認証/CORS設定', () => {
  const P = loadChoirPureContext();
  const extract = P.__window.extractSupabaseStorageRef;
  assert.deepEqual(
    { ...extract({
      storage: 'supabase',
      path: 'ev_1/12345_abc.pdf'
    }) },
    { bucket: 'event-schedules', path: 'ev_1/12345_abc.pdf' }
  );
  assert.deepEqual(
    { ...extract({
      url: 'https://hcqthvfcmbhyrhqacqwx.supabase.co/storage/v1/object/public/event-schedules/ev_1/sample%20file.pdf'
    }) },
    { bucket: 'event-schedules', path: 'ev_1/sample file.pdf' }
  );
  assert.equal(
    extract({
      storage: 'gdrive',
      url: 'https://drive.google.com/file/d/12345/view'
    }),
    null,
    'Google Drive URLはSupabase Storage対象外としてそのまま扱う'
  );

  const swCode = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  assert.ok(swCode.includes("url.hostname.endsWith('.supabase.co')"), 'sw.js が supabase.co を明示的にキャッシュ除外している');

  const museCode = fs.readFileSync(path.join(ROOT, 'supabase', 'functions', 'muse-api', 'index.ts'), 'utf8');
  assert.ok(museCode.includes('MUSE_API_TOKEN') && museCode.includes('MUSE_API_TOKEN_PREVIOUS'), 'muse-api が環境変数トークンと移行用トークンに対応');
  assert.ok(museCode.includes('primaryToken.length < 32'), 'muse-api が32文字未満を Fail-closed で遮断');
  assert.ok(museCode.includes('verifyTokenConstantTime'), 'muse-api が定数時間比較を使用');

  const gsyncCode = fs.readFileSync(path.join(ROOT, 'supabase', 'functions', 'google-sync', 'index.ts'), 'utf8');
  const driveCode = fs.readFileSync(path.join(ROOT, 'supabase', 'functions', 'drive-upload', 'index.ts'), 'utf8');
  assert.ok(!gsyncCode.includes('"Access-Control-Allow-Origin": "*"'), 'google-sync のワイルドカードCORSが廃止されている');
  assert.ok(!driveCode.includes('"Access-Control-Allow-Origin": "*"'), 'drive-upload のワイルドカードCORSが廃止されている');

  // 進行表PDF仕上げ修正5項目：重複見出し省略・空3カラム完全非表示・document.fonts.ready待機
  const pdfEv = { name: '定期演奏会', date: '2027-03-26', venue: 'さくらぷらざ' };
  const pdfDs = {
    timeline: [{
      id: 't1', time: '17:00', endTime: '17:27', title: '開場',
      branches: [{
        id: 'b1', groupLabel: '受付', title: '受付', place: 'ホワイエ・ロビー',
        checks: [{ id: 'c1', text: 'プログラム手渡し', assignee: '受付', done: true }]
      }]
    }],
    roles: [{
      id: 'r1', name: '受付', teacher: '山田', prepTasks: '—', showTasks: '   ', cleanupTasks: '-',
      shifts: [{ id: 's1', label: '全体', memberIds: [], manualMembers: ['佐藤'] }]
    }],
    packing: [{
      id: 'pk1', category: 'staff', name: '受付セット', qty: '1式', owner: '', place: 'ホワイエ', note: '',
      subItems: [{ id: 'sub1', name: '来場者アンケート', qty: '200部', note: '', checkOut: true, checkBack: false }]
    }]
  };
  const pdfHtml = P.buildConcertVectorPrintHTML(pdfEv, pdfDs, { timeline: true, program: false, roles: true, packing: true });
  assert.ok(!pdfHtml.includes('<td><div class="cs-bold">受付</div>'), '同時並行子行で係名と完全一致する中央見出しを省略');
  assert.ok(!pdfHtml.includes('事前・当日準備業務'), '— や空白のみの3カラム業務メモは完全に非表示');
  assert.ok((pdfHtml.match(/<td class="cs-pack-chk-td"><span style="display:inline-block;width:11px;height:11px;border:1\.4px solid #0f172a;/g) || []).length === 4, '親行・子行(2-1)とも行/帰の両セルに四辺HTMLチェック枠を描画');
  assert.ok(pdfHtml.includes('class="cs-head-left" style="display:flex;align-items:baseline;gap:10px;white-space:nowrap;"'), '大見出しが1行横並びで出力される');

  const coreCode = fs.readFileSync(path.join(ROOT, 'js', 'core.js'), 'utf8');
  assert.ok(coreCode.includes('document.fonts.ready'), '印刷実行前に document.fonts.ready を待機する');
  assert.ok(coreCode.includes('print-system-font-override'), '印刷直前にシステムフォント強制styleタグをheadへ注入する');
});

test('v20.114: 進行表PDF 5枠サマリー・同時並行重複時刻非表示・マイルストーン強調・設営差分＆改ページ・係分担連動漏れ防止', () => {
  const P = loadChoirPureContext();
  const ev = { id: 'ev_114', name: '第38回定期演奏会', date: '2027-03-26', venue: 'さくらぷらざ' };
  const ds = {
    gatherTime: '09:00',
    stageTime: '17:30',
    dismissTime: '20:30',
    timeline: [
      {
        id: 't1', time: '09:10', endTime: '09:30', title: '会場設営',
        branches: [
          { id: 'b1', groupLabel: '舞台転換', title: 'ひな壇設置', checks: [{ id: 'c1', text: 'ひな壇組み立て', assignee: '舞台転換', done: false }] },
          { id: 'b2', groupLabel: '受付', title: 'ロビー準備', checks: [{ id: 'c2', text: '長机設置', assignee: '受付', done: false }] },
          { id: 'b3', groupLabel: 'その他', title: '全体確認', checks: [{ id: 'c3', text: '荷物まとめ', assignee: 'その他', done: false }] }
        ]
      },
      { id: 't2', time: '17:00', endTime: '17:27', title: '開場', kind: 'normal', checks: [] },
      { id: 't3', time: '17:30', endTime: '17:59', title: '第1部 開演', kind: 'stage', checks: [] }
    ],
    program: {
      startTime: '17:30',
      items: [
        { id: 'p1', rowType: 'item', part: '第1部', title: '曲A', durationSec: 240, changeoverSec: 0, stageSetup: { riser: 'ひな壇3段', pianoLid: '半開', pianoStand: true } },
        { id: 'p2', rowType: 'action', part: '第1部', title: '曲紹介', actor: '司会', durationSec: 60, moveFrom: '下手袖', moveTo: '舞台中央', cue: '拍手が止んだら' },
        { id: 'p3', rowType: 'item', part: '第1部', title: '曲B', durationSec: 240, changeoverSec: 60, changeoverMemo: 'ピアノ蓋を全開へ', stageSetup: { riser: 'ひな壇3段', pianoLid: '全開', pianoStand: true } },
        { id: 'p4', rowType: 'action', part: '第1部', title: '第1部退場', actor: '全員', durationSec: 60, moveFrom: '舞台', moveTo: '下手袖' },
        { id: 'p5', rowType: 'break', title: '休憩', durationSec: 900 },
        { id: 'p6', rowType: 'item', part: '第2部', title: '曲C', durationSec: 300, changeoverSec: 0, stageSetup: { riser: 'ひな壇なし', pianoLid: '全開', pianoStand: false } }
      ]
    },
    roles: [
      { id: 'r1', name: '舞台転換', teacher: '山田', prepTasks: '', showTasks: '', cleanupTasks: '', shifts: [{ id: 's1', label: '全体', manualMembers: ['佐藤'] }] },
      { id: 'r2', name: '司会', teacher: '', prepTasks: '', showTasks: '', cleanupTasks: '', shifts: [{ id: 's2', label: '全体', manualMembers: ['鈴木'] }] },
      { id: 'r3', name: 'ステージマネージャー', teacher: '', prepTasks: '', showTasks: '', cleanupTasks: '', note: '開演・終演の最終合図を担当', shifts: [] }
    ],
    packing: []
  };

  const html = P.buildConcertVectorPrintHTML(ev, ds, { timeline: true, program: true, roles: true, packing: false });

  // 1. フォント・@pageページ番号・出力日
  assert.ok(html.includes('@bottom-center'), '@page にページ番号出力ルールがある');
  assert.ok(html.includes('出力日 '), '帳票右上に出力日が含まれる');

  // 2. 全体進行表：5枠サマリー・同時並行重複時刻非表示・重複係バッジ省略・主要マイルストーン強調
  assert.ok(html.includes('cs-keybar cs-keybar-5'), '集合/開場/開演/終演/解散の5枠サマリーが表示される');
  assert.ok(html.includes('開場時刻') && html.includes('17:00') && html.includes('終演予定'));
  assert.ok(html.includes('<tr class="cs-tl-parallel-cont">\n                  <td class="cs-time-cell"></td>'), '同時並行2行目以降で同一時刻が重複表示されない');
  assert.ok(!html.includes('<span class="cs-kbadge cs-kb-role">受付</span>'), '同時並行サブブロック見出し横の同一係バッジは右列と重複するため省略される');
  assert.ok(html.includes('cs-tl-milestone'), '開場・第1部などの主要マイルストーン行が強調される');

  // 3. プログラム進行表：設営差分ハイライト・●きっかけ・休憩直後改ページ・曲＋退場行のtbody結合
  assert.ok(html.includes('cs-setup-tag-changed">蓋:全開</span>'), '前曲から変更されたピアノ蓋が太字ハイライトされる');
  assert.ok(html.includes('● きっかけ</span>拍手が止んだら'), 'きっかけラベルが●バッジで表示される');
  assert.ok(html.includes('<tbody class="cs-prog-break-after-page">'), '休憩行の直後で改ページ制御が入る');
  assert.ok(html.includes('<tbody class="cs-song-group-keep">'), '曲行と直後退場行が分断されないtbodyで括られる');

  // 4. 係分担表：舞台転換のプログラム連動・司会のプログラム連動・その他未分類カード・役割メモ表示
  assert.ok(html.includes('プログラム連動（本番中・計2件）'), '舞台転換カードへプログラムの転換・設営変更が時刻付き連動される');
  assert.ok(html.includes('転換：ピアノ蓋を全開へ'), '転換メモが舞台転換カードに表示される');
  assert.ok(html.includes('曲紹介'), '司会カードへプログラムの司会出番が連動される');
  assert.ok(html.includes('その他・全体確認') && html.includes('荷物まとめ'), '担当「その他」のタスクが末尾の「その他・全体確認」枠へ集約される');
  assert.ok(html.includes('役割メモ：</strong>開演・終演の最終合図を担当'), '連動0件のステマネカードに役割メモが表示される');
});

test('v20.115: 進行表PDF 舞台転換タイミング統合・ロビー除外・見出し統一・重複バッジ＆未入力—除去・@pageヘッダー抑止', () => {
  const P = loadChoirPureContext();
  const ev = { id: 'ev_115', name: '第38回定期演奏会', date: '2027-03-26', venue: 'さくらぷらざ' };
  const ds = {
    gatherTime: '09:00',
    stageTime: '17:30',
    dismissTime: '20:30',
    timeline: [
      {
        id: 't1', time: '09:10', endTime: '09:30', title: '会場設営',
        branches: [
          { id: 'b1', groupLabel: '舞台転換', title: 'ひな壇組開始', place: '', checks: [{ id: 'c1', text: 'ひな壇設置', assignee: '舞台転換', done: false }] },
          { id: 'b2', groupLabel: '受付', title: '受付設営開始', place: 'ホワイエ', checks: [] },
          { id: 'b3', groupLabel: 'その他', title: '', place: '', checks: [{ id: 'c3', text: '服装最終チェック', assignee: 'その他', done: false }] }
        ]
      },
      { id: 't2', time: '17:00', endTime: '17:27', title: '開場', place: '', staff: '', checks: [] }
    ],
    program: {
      startTime: '17:27',
      items: [
        { id: 'a_bell1', rowType: 'action', part: '第1部', title: '1ベル', actor: 'アナウンス・影アナ', durationSec: 180, cue: '開演3分前' },
        { id: 's1', rowType: 'item', part: '第1部', title: '影絵', conductor: '成岡想太', accompanist: '纐纈健太', durationSec: 240, stageSetup: { riser: 'ひな壇3段', pianoLid: '半開', pianoStand: true } },
        { id: 'brk1', rowType: 'break', title: '休憩', durationSec: 900 },
        { id: 'a_bell2', rowType: 'action', part: '第2部', title: '本ベル', actor: '女声合唱隊入場', durationSec: 60, cue: 'ステマネ合図' },
        { id: 's2', rowType: 'item', part: '第2部', title: 'Salve Regina', conductor: '成岡想太', accompanist: '', durationSec: 240, stageSetup: { riser: 'ひな壇3段', pianoLid: 'ピアノなし', pianoStand: false } },
        { id: 'a_mc', rowType: 'action', part: '第2部', title: '司会・MC', actor: '', durationSec: 60, cue: '拍手後' },
        { id: 'a_chg', rowType: 'action', part: '第2部', title: '舞台転換', actor: '舞台転換', durationSec: 120, moveFrom: '下手袖', moveTo: '舞台上' },
        { id: 's3', rowType: 'item', part: '第2部', title: '春に', conductor: '成岡想太', accompanist: '纐纈健太', durationSec: 240, stageSetup: { riser: 'ひな壇3段', pianoLid: '全開', pianoStand: true } },
        { id: 's_lobby', rowType: 'item', part: 'ロビー演奏', title: '酒讃', conductor: '成岡想太', accompanist: '', durationSec: 180, stageSetup: { riser: 'ひな壇3段', pianoLid: 'ピアノなし', pianoStand: false } }
      ]
    },
    roles: [
      { id: 'r_chg', name: '舞台転換', shifts: [{ id: 's1', label: '全体', manualMembers: ['佐藤'] }] },
      { id: 'r_ann', name: 'アナウンス・影アナ', shifts: [{ id: 's2', label: '全体', manualMembers: ['鈴木'] }] },
      { id: 'r_sm', name: 'ステージマネージャー', shifts: [{ id: 's3', label: '全体', manualMembers: ['高橋'] }] }
    ],
    packing: [
      {
        id: 'pk1', category: 'staff', name: '受付セット', qty: '1式', owner: '', place: '', note: '',
        subItems: [{ id: 'sub1', name: '筆記用具', qty: '5', note: '', checkOut: false, checkBack: false }]
      }
    ]
  };

  const html = P.buildConcertVectorPrintHTML(ev, ds, { timeline: true, program: true, roles: true, packing: true, showGaps: false });

  // 1. 舞台転換：休憩への紐付け・明示的な舞台転換行への統合・ロビー演奏の設営差分＆デフォルトバッジ除外
  assert.ok(html.includes('休憩中の舞台転換（次：2. Salve Regina）'), '休憩を挟む設営差分は休憩タイミングに紐付く');
  assert.ok(!html.includes('<strong>2. Salve Regina</strong>'), '次曲の開始時刻に別項目として設営変更が重複出力されない');
  assert.ok(html.includes('<strong>舞台転換</strong>') && html.includes('設営変更：蓋:全開 / Pf譜面台あり'), '直前の明示的な舞台転換行へ設営差分が1件に統合される');
  assert.ok(!html.includes('<strong>3. 春に</strong>'), '転換行統合後、次曲開始時刻には二重出力されない');
  assert.ok(!html.includes('酒讃') || !html.match(/酒讃[\s\S]{0,120}設営変更/), 'ロビー演奏の曲に不要な設営変更が抽出されない');
  const lobbyRowMatch = html.match(/<div class="cs-song-title">酒讃<\/div>[\s\S]*?<\/tr>/);
  assert.ok(lobbyRowMatch && !lobbyRowMatch[0].includes('ひな壇3段') && !lobbyRowMatch[0].includes('ピアノなし'), 'ロビー演奏のプログラム行でデフォルトのひな壇3段・ピアノなしバッジを非表示にする');

  // 2. プログラム連動の見出し統一＆[影アナ]/[司会]区別＆ステマネ役割見出し
  assert.ok(html.includes('<strong>1ベル（進行・合図）</strong>'), 'ステマネ側の1ベルは進行・合図見出しになる');
  assert.ok(html.includes('<strong>本ベル（進行・合図）</strong>') && html.includes('対象: 女声合唱隊入場'), '対象は見出しではなくサブ情報「対象: ...」として表示される');
  assert.ok(html.includes('<span class="cs-kbadge">[影アナ]</span><strong>1ベル（アナウンス実施）</strong>'), 'アナウンス・影アナ側の1ベルに[影アナ]ラベルが付く');
  assert.ok(html.includes('<span class="cs-kbadge">[司会]</span><strong>司会・MC</strong>'), 'アナウンス・影アナ内の司会に[司会]ラベルが付く');

  // 3. 重複係バッジ省略・「全体行動・共通確認」改称・自係[その他]バッジ非表示・親タイトルフォールバック
  assert.ok(!html.includes('class="cs-kbadge cs-kb-role"'), '全体進行表の同時並行で見出し横の同一係バッジが省略される');
  assert.ok(html.includes('全体行動・共通確認（計1件）') && !html.includes('未分類・その他タスク'), 'その他・全体確認のサブ見出しが「全体行動・共通確認」に改善される');
  assert.ok(html.includes('09:10〜09:30</span> ｜ 会場設営'), '分岐タイトル空時は親ブロックの進行タイトルを表示する');
  const otherCardMatch = html.match(/その他・全体確認[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/);
  assert.ok(otherCardMatch && !otherCardMatch[0].includes('cs-chk-who">その他</span>'), 'その他・全体確認セクション内で[その他]バッジが重複表示されない');

  // 4. 未入力セルの「—」抑制（空欄化）
  assert.ok(!html.includes('class="cs-empty-dash"'), '印刷表の未入力セルに cs-empty-dash（—）を連続出力しない');

  // 5. @page Chromeブラウザ自動ヘッダー抑止
  assert.ok(html.includes('@top-left { content: " "; }') && html.includes('@top-center { content: " "; }') && html.includes('@top-right { content: " "; }'), '@page でブラウザ自動ヘッダーを空白上書きしている');
  assert.ok(html.includes('@bottom-left { content: " "; }') && html.includes('@bottom-right { content: " "; }'), '@page で下部左右マージンボックスも空白上書きしている');
  assert.ok(html.includes('@bottom-center') && html.includes('counter(page)'), '@bottom-center のページ番号表示は維持されている');
});

test('v20.116: 進行表PDF @page空白上書き・本ベル除外＆[司会]優先・その他全体確認の全員バッジ省略', () => {
  const P = loadChoirPureContext();
  const ev = { id: 'ev_116', name: '第38回定期演奏会', date: '2027-03-26', venue: 'さくらぷらざ' };
  const ds = {
    gatherTime: '09:00',
    stageTime: '17:30',
    dismissTime: '20:30',
    timeline: [
      {
        id: 't1', time: '09:00', endTime: '09:15', title: '集合・朝礼',
        checks: [
          { id: 'c1', text: '服装・楽譜確認', assignee: '全員', done: false },
          { id: 'c2', text: '荷物まとめ', assignee: 'その他', done: false }
        ]
      }
    ],
    program: {
      startTime: '17:27',
      items: [
        { id: 'a1', rowType: 'action', part: '第1部', title: '1ベル', actor: 'アナウンス・影アナ', durationSec: 180, cue: '3分前' },
        { id: 'a2', rowType: 'action', part: '第1部', title: '本ベル', actor: '部員全員', durationSec: 60, cue: '開演' },
        { id: 'a3', rowType: 'action', part: '第1部', title: '休憩アナウンス', actor: '司会', durationSec: 60, cue: '終曲後' },
        { id: 'a4', rowType: 'action', part: '第2部', title: '本ベル', actor: 'アナウンス・影アナ', durationSec: 60, cue: '特別案内あり' }
      ]
    },
    roles: [
      { id: 'r_ann', name: 'アナウンス・影アナ', shifts: [{ id: 's1', label: '全体', manualMembers: ['鈴木'] }] },
      { id: 'r_sm', name: 'ステージマネージャー', shifts: [{ id: 's2', label: '全体', manualMembers: ['高橋'] }] }
    ],
    packing: []
  };

  const html = P.buildConcertVectorPrintHTML(ev, ds, { timeline: false, program: false, roles: true, packing: false });

  // 1. @page マージンボックスの空白上書きと下部中央ページ番号維持
  assert.ok(html.includes('@top-left { content: " "; }') && html.includes('@top-center { content: " "; }') && html.includes('@top-right { content: " "; }'));
  assert.ok(html.includes('@bottom-left { content: " "; }') && html.includes('@bottom-right { content: " "; }'));
  assert.ok(html.includes('@bottom-center') && html.includes('counter(page)'));

  // 2. 係分担表「アナウンス・影アナ」の本ベル除外・1ベル維持・対象「司会」優先
  const annCard = html.match(/<span class="cs-role-name">アナウンス・影アナ<\/span>[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/);
  assert.ok(annCard, 'アナウンス・影アナカードが存在する');
  assert.ok(annCard[0].includes('<span class="cs-kbadge">[影アナ]</span><strong>1ベル（アナウンス実施）</strong>'), '1ベルはアナウンス・影アナに抽出される');
  assert.ok(!annCard[0].includes('対象: 部員全員'), '対象にアナウンス・影アナを含まない本ベルは除外される');
  assert.ok(annCard[0].includes('<span class="cs-kbadge">[影アナ]</span><strong>本ベル（アナウンス実施）</strong>'), '対象にアナウンス・影アナを含む本ベルは抽出される');
  assert.ok(annCard[0].includes('<span class="cs-kbadge">[司会]</span><strong>休憩アナウンス</strong>'), '進行名にアナウンスを含んでも対象が司会なら[司会]を優先付与する');

  const smCard = html.match(/<span class="cs-role-name">ステージマネージャー<\/span>[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/);
  assert.ok(smCard && smCard[0].includes('<strong>本ベル（進行・合図）</strong>') && smCard[0].includes('対象: 部員全員'), 'ステージマネージャー側には本ベルが出力される');

  // 3. 「その他・全体確認」内の「全員」「その他」バッジ省略
  const otherCard = html.match(/<span class="cs-role-name">その他・全体確認<\/span>[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/);
  assert.ok(otherCard, 'その他・全体確認カードが存在する');
  assert.ok(otherCard[0].includes('服装・楽譜確認') && otherCard[0].includes('荷物まとめ'));
  assert.ok(!otherCard[0].includes('cs-chk-who">全員</span>'), 'その他・全体確認セクション内で[全員]バッジが非表示になる');
  assert.ok(!otherCard[0].includes('cs-chk-who">その他</span>'), 'その他・全体確認セクション内で[その他]バッジが非表示になる');
});

test('v20.117: 事務タスク（親・サブタスク）の顧問のみ表示フィルタ＆DBマイグレーション整合性', () => {
  const P = loadChoirPureContext();
  const sampleTasks = [
    {
      id: 'at_public',
      title: '第38回定期演奏会',
      advisor_only: false,
      subtasks: [
        { id: 's_pub', title: 'プログラム原稿回収', advisor_only: false },
        { id: 's_adv', title: '会計予算・謝礼精算', advisor_only: true }
      ]
    },
    {
      id: 'at_adv_parent',
      title: '顧問用・校内決裁メモ',
      advisor_only: true,
      subtasks: [
        { id: 's_inner', title: '校長印取得', advisor_only: false }
      ]
    }
  ];

  const advisorVisible = P.filterVisibleAdminTasks(sampleTasks, true);
  assert.equal(advisorVisible.length, 2, '顧問は親・サブタスクすべて閲覧できる');
  assert.equal(advisorVisible[0].subtasks.length, 2);

  const memberVisible = P.filterVisibleAdminTasks(sampleTasks, false);
  assert.equal(memberVisible.length, 1, '非顧問には顧問専用親タスクが除外される');
  assert.equal(memberVisible[0].id, 'at_public');
  assert.deepEqual(
    memberVisible[0].subtasks.map(s => s.id),
    ['s_pub'],
    '非顧問には公開親タスク内の顧問専用サブタスクのみが除外される'
  );
  assert.equal(sampleTasks[0].subtasks.length, 2, '元配列を破壊しない');
  assert.equal(P.filterVisibleAdminTaskRow(sampleTasks[1], false), null);

  const migSql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261230010000_v20_117_admin_task_advisor_only.sql'), 'utf8');
  assert.ok(migSql.includes('ADD COLUMN IF NOT EXISTS advisor_only boolean NOT NULL DEFAULT false'));
  assert.ok(migSql.includes('FUNCTION public.get_visible_admin_tasks'));
  assert.ok(migSql.includes('FUNCTION public.set_admin_task_advisor_only'));
  assert.ok(migSql.includes('FUNCTION public.guard_admin_tasks_advisor_only'));
  assert.ok(migSql.includes('FUNCTION public.preserve_advisor_only_subtasks'));
});

test('v20.119: 顧問のみ事務タスクのRPC返却サニタイズ・コメント通知復元・一括複製引き継ぎ', () => {
  const migSql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261230020000_v20_119_admin_task_advisor_hardening.sql'), 'utf8');
  assert.ok(migSql.includes('FUNCTION public.update_admin_subtask_atomic'));
  assert.ok(migSql.includes('顧問のみ表示のサブタスクは顧問のみ操作できます'));
  assert.ok(migSql.includes('FUNCTION public.add_admin_task_comment'));
  assert.ok(migSql.includes('顧問のみ表示の事務タスクには顧問のみコメントできます'));
  assert.ok((migSql.match(/strip_advisor_only_subtasks\(/g) || []).length >= 2, 'subtask/comment両RPCで非顧問返却サニタイズを行う');
  assert.ok(migSql.includes('NEW.comments IS DISTINCT FROM OLD.comments'), '通常タスクのコメント通知が復元されている');
  assert.ok(migSql.includes('IF COALESCE(NEW.advisor_only, false) THEN'), '顧問専用親タスクは通知抑止を維持');

  const adminJs = fs.readFileSync(path.join(ROOT, 'js/admin_tasks.js'), 'utf8');
  assert.ok((adminJs.match(/filterVisibleAdminTaskRow\(data\)/g) || []).length >= 2, 'subtask/comment両RPC応答にフロント防御を通す');
  assert.ok((adminJs.match(/advisor_only: isAdvUser \? Boolean\(t\.advisor_only\) : false/g) || []).length >= 2, '昨年度・過去タスク一括複製2箇所で親advisor_onlyを引き継ぐ');
  assert.ok((adminJs.match(/advisor_only: isAdvUser \? Boolean\(s\.advisor_only\) : false/g) || []).length >= 2, '昨年度・過去タスク一括複製2箇所でサブタスクadvisor_onlyを引き継ぐ');
});

test('v20.120: 点検②修正（sync_admin_tasks_for_event_date_atomic顧問保護・nullガード・通知フィルタリセット・印刷後cleanup）', () => {
  const migSql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261230030000_v20_120_sync_admin_tasks_advisor_fix.sql'), 'utf8');
  assert.ok(migSql.includes('FUNCTION public.sync_admin_tasks_for_event_date_atomic'));
  assert.ok(migSql.includes('AND (v_is_advisor OR NOT COALESCE(t.advisor_only, false))'), '非顧問の一括同期で顧問専用親タスクを除外する');
  assert.ok(migSql.includes('strip_advisor_only_subtasks(v_saved.subtasks)'), '非顧問返却JSONのサブタスクをサニタイズする');

  const eventsJs = fs.readFileSync(path.join(ROOT, 'js/events.js'), 'utf8');
  assert.match(eventsJs, /normalizeAdminTask\(rawTask\) : rawTask;\r?\n\s*if \(!t\) return;/, 'events.js に normalizeAdminTask null ガードがある');

  const notifyJs = fs.readFileSync(path.join(ROOT, 'js/notify.js'), 'utf8');
  assert.ok(notifyJs.includes("ui.adminTaskVisibilityFilter = 'all';"), 'notify.js で事務タスク通知タップ時に公開範囲フィルタをリセットする');

  const P = loadChoirPureContext();
  const initUi = P.createInitialUi();
  assert.equal(initUi.adminTaskVisibilityFilter, 'all', 'createInitialUi が adminTaskVisibilityFilter を初期化する');
});

test('v20.120: 顧問専用マルチ会計管理（残高/未精算立替/実残高過不足・証憑採番/振り直し・CSV BOM・帳票HTML・RLS/Storage SQL）', () => {
  const ctx = vm.createContext({
    console, Date, Math, JSON, Number, String, Array, Object, Set, Map, RegExp, Error,
    globalThis: {},
    window: {},
    esc: s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    getTodayISO: () => '2026-05-10',
    getFiscalYearFromISO: () => 2026,
    formatJPDate: d => d
  });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  const accCode = fs.readFileSync(path.join(ROOT, 'js/accounting.js'), 'utf8');
  vm.runInContext(accCode, ctx, { filename: 'js/accounting.js' });
  const A = ctx.ChoirPure;

  assert.equal(A.ACCOUNTING_BOOK_TEMPLATES.length, 7, '7種のブックテンプレートが定義されている（合唱部標準6種＋カスタム）');

  const book = {
    id: 'b1',
    fiscal_year: 2026,
    name: '部費会計',
    short_code: '部費',
    carryover_amount: 10000,
    actual_cash_memo: 12000,
    actual_bank_memo: 5000,
    report_org_name: '〇〇高等学校 合唱部'
  };
  const cats = [
    { id: 'c_inc', book_id: 'b1', type: 'income', name: '部費集金', budget_amount: 20000, sort_order: 10 },
    { id: 'c_exp', book_id: 'b1', type: 'expense', name: '楽譜・教材費', budget_amount: 15000, sort_order: 10 }
  ];
  const txs = [
    { id: 't2', book_id: 'b1', category_id: 'c_exp', transaction_date: '2026-04-20', voucher_no: '26-部費-001', type: 'expense', amount: 3000, summary: '楽譜購入', counterparty: '楽器店', payment_method: 'advisor_advance', reimbursement_status: 'pending', created_at: '2026-04-20T10:00:00Z' },
    { id: 't1', book_id: 'b1', category_id: 'c_inc', transaction_date: '2026-04-10', voucher_no: '26-部費-002', type: 'income', amount: 12000, summary: '4月部費', counterparty: '部員', payment_method: 'cash', reimbursement_status: 'none', created_at: '2026-04-10T10:00:00Z' },
    { id: 't3', book_id: 'b1', category_id: 'c_exp', transaction_date: '2026-04-25', voucher_no: '26-部費-003', type: 'expense', amount: 5000, summary: 'コピー用紙', counterparty: '文具店', payment_method: 'bank', reimbursement_status: 'none', created_at: '2026-04-25T10:00:00Z' }
  ];

  // 帳簿残高 = 10000 + 12000 - 8000 = 14000
  // 未精算立替 = 3000 → 手元にあるべき実資金 = 14000 + 3000 = 17000
  // 実残高 = 12000 + 5000 = 17000 → 過不足 = 0（一致）
  const sum = A.computeAccountingSummary(book, txs);
  assert.equal(sum.bookBalance, 14000);
  assert.equal(sum.pendingAdvanceTotal, 3000);
  assert.equal(sum.expectedActualTotal, 17000);
  assert.equal(sum.actualTotal, 17000);
  assert.equal(sum.discrepancy, 0);

  // 証憑採番と日付順一括振り直し
  assert.equal(A.suggestNextAccountingVoucherNo(book, txs), '26-部費-004');
  const plan = A.buildAccountingRenumberPlan(book, txs);
  assert.deepEqual(
    JSON.parse(JSON.stringify(plan.map(p => [p.id, p.newVoucherNo]))),
    [
      ['t1', '26-部費-001'],
      ['t2', '26-部費-002'],
      ['t3', '26-部費-003']
    ]
  );

  // 出納帳の残高推移
  const ledger = A.buildAccountingLedgerRows(book, cats, txs);
  assert.equal(ledger.length, 4);
  assert.equal(ledger[0].balance, 10000);
  assert.equal(ledger[1].balance, 22000);
  assert.equal(ledger[2].balance, 19000);
  assert.equal(ledger[3].balance, 14000);

  // BOM付きUTF-8 CSV 2種
  const sumCsv = A.buildAccountingSummaryCsv(book, cats, txs);
  const ledCsv = A.buildAccountingLedgerCsv(book, cats, txs);
  assert.ok(sumCsv.startsWith('\uFEFF'), '科目別CSVがBOM付きUTF-8である');
  assert.ok(ledCsv.startsWith('\uFEFF'), '出納帳CSVがBOM付きUTF-8である');
  assert.ok(sumCsv.includes('前年度繰越金') && sumCsv.includes('14000'));
  assert.ok(ledCsv.includes('立替未精算') && ledCsv.includes('楽譜購入'));

  // A4帳票HTML（予算列・監査枠・繰越ボックス）
  const repHtml = A.buildSettlementReportHTML(book, cats, txs, { showBudget: true, showAudit: true });
  assert.ok(repHtml.includes('2026年度 部費会計 収支決算報告書'));
  assert.ok(repHtml.includes('予算額（円）') && repHtml.includes('【会計監査報告】') && repHtml.includes('14,000 円'));
  const ledHtml = A.buildLedgerReportHTML(book, cats, txs);
  assert.ok(ledHtml.includes('会計出納帳') && ledHtml.includes('display: table-header-group'));

  // SQL & ルーター保護の検証
  const accSql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261230040000_add_accounting.sql'), 'utf8');
  assert.ok(accSql.includes('linked_event_id text REFERENCES public.choir_events(id) ON DELETE SET NULL'), 'choir_events.id の text 型と一致');
  assert.ok(accSql.includes('b.is_closed = false'), '年度締めロックがDB RLSで強制されている');
  assert.ok(accSql.includes("'accounting_receipts'") && accSql.includes('public.is_advisor()'), '非公開Storageと顧問専用RLSが定義されている');

  const appJs = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  assert.ok(appJs.includes("(ui.tab === 'accounting' && !isAdvisor())"), '非顧問ユーザーの会計画面アクセスをブロックしている');
});

test('v20.120: 定期演奏会の係分担3業務メモ欄（事前準備・本番中・終演後片付け）をUI・PDF出力から完全撤去', () => {
  const P = loadChoirPureContext();
  const ev = { id: 'ev_nomemo', name: '第38回定期演奏会', date: '2026-08-01', venue: '市民ホール' };
  const ds = {
    timeline: [{ id: 'tl1', time: '09:00', endTime: '09:30', kind: 'gather', title: '集合', assignee: '受付', place: 'ロビー', checks: [{ id: 'c1', text: '受付設営', assignee: '受付', done: false }] }],
    roles: [{
      id: 'r1', name: '受付', teacher: '山田',
      prepTasks: '□事前準備テスト', showTasks: '【持ち物】テスト', cleanupTasks: '□片付けテスト',
      shifts: [{ id: 's1', label: '全体', manualMembers: ['佐藤'] }]
    }],
    program: [],
    packing: []
  };
  const pdfMaster = P.buildConcertVectorPrintHTML(ev, ds, { timeline: false, program: false, roles: true, packing: false, includeEmptyRoleNotes: true });
  const pdfRole = P.buildConcertVectorPrintHTML(ev, ds, { timeline: false, program: false, roles: false, packing: false, roleTimetables: true });
  const pdfMember = P.buildConcertVectorPrintHTML(ev, ds, { timeline: false, program: false, roles: false, packing: false, memberTimetables: true });

  for (const html of [pdfMaster, pdfRole, pdfMember]) {
    assert.ok(!html.includes('事前・当日準備業務') && !html.includes('事前・当日準備'), '事前・当日準備欄が出力されない');
    assert.ok(!html.includes('本番中・持ち物・動き'), '本番中・持ち物欄が出力されない');
    assert.ok(!html.includes('終演後・片付け業務') && !html.includes('終演後・片付け'), '終演後・片付け欄が出力されない');
    assert.ok(!html.includes('□事前準備テスト') && !html.includes('【持ち物】テスト') && !html.includes('□片付けテスト'), '旧データの3業務メモ本文もPDFに出力されない');
  }
  const csCode = fs.readFileSync(path.join(ROOT, 'js/concert_sheet.js'), 'utf8');
  assert.ok(!csCode.includes('cs-cr-prep') && !csCode.includes('csp-empty-role-notes'), 'UIからも3業務メモ欄と印刷チェックボックスが削除されている');
});

test('v20.121: 画面・機能の可視性厳格化（年間指導計画=顧問のみ、当日予定編集=権限所持者のみ、課題システム情報=権限限定）', () => {
  const appCode = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  const annualCode = fs.readFileSync(path.join(ROOT, 'js/annual_plan.js'), 'utf8');
  const builderCode = fs.readFileSync(path.join(ROOT, 'js/event_schedule_builder.js'), 'utf8');
  const adminTasksCode = fs.readFileSync(path.join(ROOT, 'js/admin_tasks.js'), 'utf8');
  const tasksCode = fs.readFileSync(path.join(ROOT, 'js/tasks.js'), 'utf8');
  const coreCode = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
  const migSql = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/20261230050000_v20_121_visibility_hardening.sql'),
    'utf8'
  );

  // ① 年間指導計画・月別予定表・カレンダー連携設定（顧問のみ）
  assert.ok(appCode.includes("ui.tab === 'annualPlan' && !isAdvisor()"), 'renderView に annualPlan の顧問ガードがある');
  assert.ok(appCode.includes("isAdvisor() ? [{ tab: 'annualPlan'"), 'サイドバーの annualPlan が顧問のみ表示');
  assert.ok(appCode.includes('const canEditAnnual = isAdvisor();'), 'googleSync 設定メニューが顧問のみ表示');
  assert.ok(annualCode.includes('return Boolean(profile?.is_approved && isAdvisor());'), 'canEditAnnualPlan が顧問のみ');
  assert.ok(annualCode.includes('if (!sb || !isAdvisor()) return false;'), '年間指導計画データ取得が顧問のみ');
  assert.ok(annualCode.includes('年間指導計画は顧問専用です'), 'renderAnnualPlanView に顧問専用ガードがある');
  assert.ok(coreCode.includes("case 'annual_teaching_plans': {\n      if (!isAdvisor()) return false;") || coreCode.includes("case 'annual_teaching_plans': {\r\n      if (!isAdvisor()) return false;"), 'Realtime でも annual_teaching_plans を非顧問から遮断');

  // ② 当日予定ビルダー（編集は権限所持者のみ）
  assert.ok(appCode.includes("ui.tab === 'dayScheduleBuilder' && !canManageEvents()"), 'renderView に dayScheduleBuilder の権限ガードがある');
  assert.ok(!builderCode.includes('(!isPast && (!hasDs || isDraftOnly))'), '本番当日予定の一般部員下書き編集許可が撤去されている');
  assert.ok(!builderCode.includes("(!isPast && (!hasDs || rawStatus === 'draft'))"), '外部練習当日予定の一般部員下書き編集許可が撤去されている');
  assert.ok(builderCode.includes('当日予定・進行表の作成・編集は顧問または幹部・パートリーダーのみ行えます'), 'ビルダー起動時の権限チェックがある');
  assert.ok(adminTasksCode.includes('if (!canEditDs) return { show: false'), '事務タスクからの当日予定編集ボタンも権限所持者のみ');

  // ③ 課題整理のシステム情報（夜間Muse=顧問のみ、milestone_drafts=幹部・顧問のみ）
  assert.ok(tasksCode.includes('if (!songId || !tkCanEdit()) return null;'), 'tkDraftForSong が編集権限者限定');
  assert.ok(tasksCode.includes('function tkDraftBannerHtml(song, edit) {\n  if (!edit) return \'\';') || tasksCode.includes('function tkDraftBannerHtml(song, edit) {\r\n  if (!edit) return \'\';'), 'tkDraftBannerHtml が編集権限者限定');
  assert.ok(tasksCode.includes('function tkNightlyStatusHtml() {\n  if (!isAdvisor()) return \'\';') || tasksCode.includes('function tkNightlyStatusHtml() {\r\n  if (!isAdvisor()) return \'\';'), 'tkNightlyStatusHtml が顧問のみ表示');
  assert.ok(coreCode.includes("canEditPartPlan() ? sb.from('milestone_drafts')"), 'milestone_drafts の初期/差分取得が編集権限者限定');
  assert.ok(coreCode.includes("case 'milestone_drafts': {\n      if (!canEditPartPlan()) return false;") || coreCode.includes("case 'milestone_drafts': {\r\n      if (!canEditPartPlan()) return false;"), 'Realtime でも milestone_drafts を非権限者から遮断');

  // DBマイグレーション（RLS ＆ RPC）
  assert.ok(migSql.includes('CREATE POLICY annual_teaching_plans_select_advisor ON public.annual_teaching_plans'), 'annual_teaching_plans SELECT 顧問専用RLS');
  assert.ok(migSql.includes('IF v_uid IS NULL OR NOT public.is_advisor() THEN'), 'save_annual_plan_atomic 顧問専用ガード');
  assert.ok(migSql.includes('CREATE OR REPLACE FUNCTION public.save_event_day_schedule'), 'save_event_day_schedule 権限強化');
  assert.ok(migSql.includes('CREATE OR REPLACE FUNCTION public.save_plan_day_schedule'), 'save_plan_day_schedule 権限強化');
  assert.ok(migSql.includes('CREATE POLICY milestone_drafts_select ON public.milestone_drafts'), 'milestone_drafts SELECT 権限所持者限定RLS');
});

test('v20.122: 会計拡張（支払予定・立替補填の分離集計）＆顧問専用文書生成（保護者文書・講師領収書・起案・回覧）＆個人情報非含有', () => {
  const P = loadChoirPureContext();
  const book = { fiscal_year: 2026, name: '保護者会費（学校活動費）', carryover_amount: 22065, actual_cash_memo: 10000, actual_bank_memo: 0 };
  const cats = [
    { id: 'c_inc', type: 'income', name: '学校活動費（保護者会費）', budget_amount: 300000, sort_order: 10 },
    { id: 'c_exp', type: 'expense', name: '謝礼', budget_amount: 210000, note: '外部講師謝礼', sort_order: 10 }
  ];
  const txs = [
    { id: 't1', category_id: 'c_inc', transaction_date: '2026-04-23', type: 'income', status: 'confirmed', entry_kind: 'normal', amount: 100000, summary: '保護者会費より' },
    { id: 't2', category_id: 'c_exp', transaction_date: '2026-05-26', type: 'expense', status: 'confirmed', entry_kind: 'normal', amount: 150000, summary: '講師謝礼' },
    { id: 't3', category_id: 'c_exp', transaction_date: '2026-12-25', type: 'expense', status: 'planned', entry_kind: 'normal', amount: 50000, summary: '定演ホール付帯設備（予定）' },
    { id: 't4', category_id: 'c_inc', transaction_date: '2026-07-01', type: 'income', status: 'confirmed', entry_kind: 'advance_in', amount: 40000, summary: 'EX会計建て替え', counterparty: 'EX会計' }
  ];

  // 1. 確定収支残高には「予定」と「立替受入」を混ぜない／予定込見込と実資金突合には正しく反映
  const sum = P.computeAccountingSummary(book, txs);
  assert.equal(sum.incomeWithCarryover, 122065);
  assert.equal(sum.totalExpense, 150000);
  assert.equal(sum.bookBalance, -27935);
  assert.equal(sum.plannedExpense, 50000);
  assert.equal(sum.projectedBalance, -77935);
  assert.equal(sum.advanceNetBalance, 40000);
  assert.equal(sum.expectedActualTotal, 12065); // -27935 + 40000

  const reportHtml = P.buildSettlementReportHTML(book, cats, txs, { showBudget: true });
  assert.ok(reportHtml.includes('外部講師謝礼'), '科目備考が決算書に出力される');
  assert.ok(reportHtml.includes('立替・借入補填状況'), '立替補填が本来収支と分離して参考出力される');

  // 2. 講師出勤簿兼領収書の自動計算＆HTML生成
  const lecCalc = P.computeLecturerReceiptSummary({
    normalRate: 4500,
    concertRate: 10000,
    travelExtra: 0,
    sessions: [
      { dateLabel: '10/30', kind: 'normal' },
      { dateLabel: '11/6', kind: 'normal' },
      { dateLabel: '11/13', kind: 'normal' },
      { dateLabel: '11/20', kind: 'normal' },
      { dateLabel: '12/11', kind: 'normal' },
      { dateLabel: '12/16', kind: 'normal' },
      { dateLabel: '12/19', kind: 'concert' },
      { dateLabel: '12/20', kind: 'concert' }
    ]
  });
  assert.equal(lecCalc.total, 47000);
  assert.ok(lecCalc.breakdownLines.includes('@4,500×6回分'));
  assert.ok(lecCalc.breakdownLines.includes('@10,000×2回分'));

  // 3. 保護者文書（原符・領収書付き）・起案（○囲み）・回覧表のHTML生成
  const parentHtml = P.buildParentDocumentHTML('parent_fee', { title: 'テスト鑑賞のご案内', amount: 1000, purpose: '鑑賞費用として', docDate: '2026-05-10' }, { school_name: '〇〇高校', club_name: '合唱部' });
  assert.ok(parentHtml.includes('原 符') && parentHtml.includes('領 収 書') && parentHtml.includes('1,000'));
  const kianHtml = P.buildKianDocumentHTML({ subject: '保護者会費徴収文書', actionWord: '配付', docDate: '2026-06-30' }, { school_name: '〇〇高校', club_name: '合唱部' });
  assert.ok(kianHtml.includes('adv-circle-word">配付</span>'));
  const circHtml = P.buildCirculationHTML({ title: '合唱部回覧', members: ['A', 'B'], message: '確認願います' }, {});
  assert.ok(circHtml.includes('戻り') && circHtml.includes('確認願います'));

  // 4. 顧問専用ガード＆公開JSコードに個人情報が含まれないこと
  const appCode = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  const docsCode = fs.readFileSync(path.join(ROOT, 'js/advisor_docs.js'), 'utf8');
  const migSql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261230060000_v20_122_advisor_office_and_accounting.sql'), 'utf8');
  assert.ok(appCode.includes("(ui.tab === 'advisorDocs' && !isAdvisor())"), 'advisorDocs の非顧問ブロック');
  assert.ok(migSql.includes('REVOKE ALL ON TABLE public.advisor_roster FROM PUBLIC, anon;'), '名簿テーブルのanon遮断');
  assert.ok(migSql.includes('USING (public.is_advisor())'), '顧問専用RLSの適用');
  assert.ok(!/0[789]0[-(\s]?\d{4}[-)\s]?\d{4}/.test(docsCode), '公開JSに携帯電話番号を含めない');
  assert.ok(!/(?:県立|市立|都立|府立|道立)(?![^\s<"'`{}]*[〇○])[^\s<"'`{}]{1,10}(?:高校|高等学校)/.test(docsCode), '公開JSに実在学校名を含めない');
});

test('v20.123: 新機能点検修正（出納帳HTML/CSV立替補填合計一致・budgetSnapshot XSS防御・履歴呼出/上書き・二重記帳ガード）', () => {
  const P = loadChoirPureContext();
  const book = { fiscal_year: 2026, name: '保護者会費', carryover_amount: 10000 };
  const cats = [
    { id: 'c1', type: 'income', name: '会費', sort_order: 1 },
    { id: 'c2', type: 'expense', name: '会場費', sort_order: 1 }
  ];
  const txs = [
    { id: 't1', category_id: 'c1', transaction_date: '2026-04-10', type: 'income', status: 'confirmed', entry_kind: 'normal', amount: 50000, summary: '会費' },
    { id: 't2', category_id: 'c2', transaction_date: '2026-05-01', type: 'expense', status: 'confirmed', entry_kind: 'normal', amount: 80000, summary: '会場費' },
    { id: 't3', category_id: 'c1', transaction_date: '2026-06-01', type: 'income', status: 'confirmed', entry_kind: 'advance_in', amount: 30000, summary: 'EX会計立替', counterparty: 'EX会計' },
    { id: 't4', category_id: 'c2', transaction_date: '2026-07-01', type: 'expense', status: 'planned', entry_kind: 'normal', amount: 5000, summary: '予定支出' }
  ];

  // 1. 出納帳最終行残高 = 10000 + 50000 - 80000 + 30000 = 10000（予定5000は残高に影響しない）
  const ledgerRows = P.buildAccountingLedgerRows(book, cats, txs);
  assert.equal(ledgerRows[ledgerRows.length - 1].balance, 10000);

  // 出納帳HTMLに本来収支合計(-20,000)と補填込合計(10,000)の両方が出力され最終残高と一致
  const ledgerHtml = P.buildLedgerReportHTML(book, cats, txs);
  assert.ok(ledgerHtml.includes('本来収支合計'));
  assert.ok(ledgerHtml.includes('立替・借入補填込 合計（最終差引残高）'));
  assert.ok(ledgerHtml.includes('10,000'));

  // 出納帳CSVに「状態」「仕訳区分」列と「補填込合計」行が含まれる
  const ledgerCsv = P.buildAccountingLedgerCsv(book, cats, txs);
  assert.ok(ledgerCsv.includes('状態') && ledgerCsv.includes('仕訳区分'));
  assert.ok(ledgerCsv.includes('支払・入金予定'));
  assert.ok(ledgerCsv.includes('立替・借入受入'));
  assert.ok(ledgerCsv.includes('補填込合計'));

  // 2. parent_budget は生 tableHtml を無視し、budgetSnapshot を XSS エスケープして描画する
  const rawAttemptHtml = P.buildParentDocumentHTML('parent_budget', {
    title: 'テスト',
    tableHtml: '<img src=x onerror=alert(1)>'
  }, {});
  assert.ok(!rawAttemptHtml.includes('onerror=alert(1)'), '生 tableHtml は描画されない');

  const safeBudgetHtml = P.buildParentDocumentHTML('parent_budget', {
    title: '予算報告',
    budgetSnapshot: {
      carryover: 1000,
      incomeWithCarryover: 2000,
      totalExpense: 500,
      bookBalance: 1500,
      incomeRows: [{ name: '<script>x</script>会費', budget: 1000, amount: 1000, note: '<b>注</b>' }],
      expenseRows: [{ name: '雑費', budget: 500, amount: 500, note: '' }]
    }
  }, {});
  assert.ok(!safeBudgetHtml.includes('<script>x</script>'));
  assert.ok(safeBudgetHtml.includes('&lt;script&gt;x&lt;/script&gt;会費'));
  assert.ok(safeBudgetHtml.includes('1,500 円'));

  // 3. フロントコード契約（プリフィル再描画・起案履歴・二重記帳ガード・仕訳連動）
  const docsCode = fs.readFileSync(path.join(ROOT, 'js/advisor_docs.js'), 'utf8');
  const accCode = fs.readFileSync(path.join(ROOT, 'js/accounting.js'), 'utf8');
  assert.ok(docsCode.includes('if (applyAdvisorDocPrefillIfAny()) {'), 'プリフィル適用時に再描画する');
  assert.ok(docsCode.includes('id="adv-kc-history"'), '起案・回覧タブに履歴呼び出しプルダウンがある');
  assert.ok(docsCode.includes('この領収書は既に会計明細と連携済みです'), '講師領収書の二重記帳警告がある');
  assert.ok(docsCode.includes('このシートは既に会計へ記帳済みです'), '徴収シートの二重記帳警告がある');
  assert.ok(accCode.includes("const isPendingAdv = !isPlanned && !isAdvanceTransfer && !isInc && tx.payment_method === 'advisor_advance'"), '予定行・通常支出以外には未精算ボタンを出さない');
});

test('v20.124: 再点検4件修正（未精算フィルタ予定除外・仕訳区分ロック・履歴呼出デフォルトドラフト・チェック失敗ロールバック）', () => {
  const accCode = fs.readFileSync(path.join(ROOT, 'js/accounting.js'), 'utf8');
  const docsCode = fs.readFileSync(path.join(ROOT, 'js/advisor_docs.js'), 'utf8');

  assert.ok(
    accCode.includes("if (!(String(tx.status || 'confirmed') !== 'planned' && String(tx.entry_kind || 'normal') === 'normal' && tx.type === 'expense' && tx.payment_method === 'advisor_advance' && tx.reimbursement_status === 'pending')) return false;"),
    '未精算フィルタから予定行・通常支出以外を除外している'
  );
  assert.ok(accCode.includes('typeSel.disabled = Boolean(expectedType);'), '立替補填仕訳時は収支区分を自動ロックする');
  assert.ok(docsCode.includes('Object.assign(createDefaultParentDraft(s), doc.payload || {})'), '保護者文書履歴呼出がデフォルトドラフトベースである');
  assert.ok(docsCode.includes('Object.assign(createDefaultLecturerDraft(s), doc.payload || {}'), '領収書履歴呼出がデフォルトドラフトベースである');
  assert.ok(docsCode.includes('Object.assign(createDefaultKianDraft(s), doc.payload || {})'), '起案履歴呼出がデフォルトドラフトベースである');
  assert.ok(docsCode.includes('Object.assign(createDefaultCircDraft(s), doc.payload || {})'), '回覧履歴呼出がデフォルトドラフトベースである');
  assert.ok(docsCode.includes('if (!ok) {\n            curCol.entries[idx][key] = prev;\n            chk.checked = prev;') || docsCode.includes('if (!ok) {\r\n            curCol.entries[idx][key] = prev;\r\n            chk.checked = prev;'), 'チェック保存失敗時にUIと状態をロールバックする');
});

test('v20.125: 点検修正6件（異年度誤記帳防止・最新スナップショット・立替整合・年度連動・保護者文書新規化・講師合計即時同期）', () => {
  const accCode = fs.readFileSync(path.join(ROOT, 'js/accounting.js'), 'utf8');
  const docsCode = fs.readFileSync(path.join(ROOT, 'js/advisor_docs.js'), 'utf8');

  assert.ok(
    !accCode.includes("candidates.find(b => b.book_type === 'parents') || candidates[0] || ACC_STATE.books.find(b => !b.is_closed)"),
    '異年度ブックへのフォールバック誤記帳が除去されている'
  );
  assert.ok(accCode.includes("const candidates = ACC_STATE.books.filter(b => Number(b.fiscal_year) === fy && !b.is_closed);") && accCode.includes("candidates.find(b => b.book_type === 'parents')"), '指定年度の未締めブックのみ対象とする');
  assert.ok(
    /window\.getAccountingSnapshotForAdvisorDocs\s*=\s*async\s*\(fy\)\s*=>\s*\{[\s\S]*?from\('accounting_books'\)[\s\S]*?from\('accounting_categories'\)[\s\S]*?from\('accounting_transactions'\)/.test(accCode),
    '保護者文書差込時に会計データを最新取得する（ACC_STATE非汚染の直接取得）'
  );
  assert.ok(accCode.includes("const isNormalExpenseAdv = pm === 'advisor_advance' && entry_kind === 'normal' && normalizedType === 'expense';"), '通常支出以外は立替精算状態をnoneへ正規化する');
  assert.ok(accCode.includes('fiscalYear: Number(book.fiscal_year) || getDefaultAccountingFiscalYear(),'), '会計から講師領収書へ年度を引き継ぐ');
  assert.ok(docsCode.includes('ADV_STATE.parentDocId = \'\';\n      ADV_STATE.parentDocType = \'parent_fee\';\n      ADV_STATE.parentDraft = createDefaultParentDraft(s);') || docsCode.includes('ADV_STATE.parentDocId = \'\';\r\n      ADV_STATE.parentDocType = \'parent_fee\';\r\n      ADV_STATE.parentDraft = createDefaultParentDraft(s);'), '徴収シートから保護者文書作成時は新規ドラフトとして開始する');
  assert.ok(docsCode.includes('id="adv-lec-total-val"') && docsCode.includes('id="adv-lec-count-val"'), '講師領収書の合計・回数バッジが即時同期対象になっている');
});

test('v20.126: 再点検5件修正（領収書記帳後キャッシュ同期・履歴空選択ドラフト初期化・取引日引継ぎ・保護者予算合計・ブック削除フィルタ＆プリフィル初期化）', () => {
  const P = loadChoirPureContext();
  const accCode = fs.readFileSync(path.join(ROOT, 'js/accounting.js'), 'utf8');
  const docsCode = fs.readFileSync(path.join(ROOT, 'js/advisor_docs.js'), 'utf8');

  // 1. 保護者向け予算・決算表の収入計・支出計に予算合計が出力される（予算未設定時は—）
  const htmlWithBudget = P.buildParentDocumentHTML('parent_budget', {
    title: '予算報告',
    budgetSnapshot: {
      carryover: 10000,
      incomeWithCarryover: 60000,
      totalExpense: 25000,
      bookBalance: 35000,
      incomeRows: [{ name: '会費', budget: 50000, amount: 50000, note: '' }],
      expenseRows: [{ name: '会場費', budget: 30000, amount: 25000, note: '' }]
    }
  }, {});
  assert.ok(htmlWithBudget.includes('<td>前年度繰越金</td><td class="adv-num">10,000</td>'), '前年度繰越金の予算額が出力される');
  assert.ok(htmlWithBudget.includes('<td>収入計 (A)</td><td class="adv-num">60,000</td>'), '収入計の予算合計（繰越込）が出力される');
  assert.ok(htmlWithBudget.includes('<td>支出計 (B)</td><td class="adv-num">30,000</td>'), '支出計の予算合計が出力される');

  const htmlNoBudget = P.buildParentDocumentHTML('parent_budget', {
    title: '決算報告',
    budgetSnapshot: {
      carryover: 10000,
      incomeWithCarryover: 60000,
      totalExpense: 25000,
      bookBalance: 35000,
      incomeRows: [{ name: '会費', budget: null, amount: 50000, note: '' }],
      expenseRows: [{ name: '会場費', budget: null, amount: 25000, note: '' }]
    }
  }, {});
  assert.ok(htmlNoBudget.includes('<td>収入計 (A)</td><td class="adv-num">—</td>'), '予算未設定時は収入計予算が—のまま');
  assert.ok(htmlNoBudget.includes('<td>支出計 (B)</td><td class="adv-num">—</td>'), '予算未設定時は支出計予算が—のまま');

  // 2. 講師領収書→会計記帳時の取引日引継ぎ＆記帳後のドキュメント再読込
  assert.ok(docsCode.includes('date: d.docDate || undefined'), '講師領収書から会計記帳時に docDate を引き継ぐ');
  assert.ok(docsCode.includes('if (!linkErr) {\n            await loadAdvisorDocsData(true);') || docsCode.includes('if (!linkErr) {\r\n            await loadAdvisorDocsData(true);'), '記帳後の紐づけ更新成功時にドキュメント一覧を再同期する');

  // 3. 履歴空選択時のドラフト初期化
  assert.ok(docsCode.includes("ADV_STATE.parentDocId = '';\n        ADV_STATE.parentDraft = null;") || docsCode.includes("ADV_STATE.parentDocId = '';\r\n        ADV_STATE.parentDraft = null;"), '保護者文書履歴の空選択でドラフトを初期化する');
  assert.ok(docsCode.includes("ADV_STATE.lecturerDocId = '';\n        ADV_STATE.lecturerDraft = null;") || docsCode.includes("ADV_STATE.lecturerDocId = '';\r\n        ADV_STATE.lecturerDraft = null;"), '講師領収書履歴の空選択でドラフトを初期化する');

  // 4. ログアウト時プリフィル破棄＆ブック削除時フィルタ初期化
  assert.ok(docsCode.includes("delete window.__ADV_DOC_PREFILL__;"), 'resetAdvisorDocsState で __ADV_DOC_PREFILL__ を破棄する');
  assert.match(accCode, /showToast\('会計ブックを削除しました',\s*'success'\);\s*ACC_STATE\.filterMonth\s*=\s*'all';/, 'ブック削除時にフィルタ状態を初期化する');
});

test('v20.127: 会計管理・顧問事務モバイル横はみ出し修正（w-full min-w-0）＆保護者予算表空文字ガード', () => {
  const P = loadChoirPureContext();
  const accCode = fs.readFileSync(path.join(ROOT, 'js/accounting.js'), 'utf8');
  const docsCode = fs.readFileSync(path.join(ROOT, 'js/advisor_docs.js'), 'utf8');

  assert.ok(accCode.includes('id="acc-f-month" class="w-full min-w-0'), '会計月フィルタに w-full min-w-0 がある');
  assert.ok(accCode.includes('id="acc-f-cat" class="w-full min-w-0'), '会計科目フィルタに w-full min-w-0 がある');
  assert.ok(accCode.includes('id="acc-f-pm" class="w-full min-w-0'), '会計支払方法フィルタに w-full min-w-0 がある');
  assert.ok(accCode.includes('id="acc-f-kw"') && accCode.includes('class="w-full min-w-0 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">'), '会計検索入力に w-full min-w-0 がある');
  assert.ok(docsCode.includes('id="adv-pdoc-history" class="flex-1 min-w-0 w-full'), '保護者文書履歴セレクトに min-w-0 がある');
  assert.ok(docsCode.includes('id="adv-lec-history" class="flex-1 min-w-0 w-full'), '講師領収書履歴セレクトに min-w-0 がある');
  assert.ok(docsCode.includes('id="adv-kc-history" class="flex-1 min-w-0 w-full'), '起案・回覧履歴セレクトに min-w-0 がある');

  const htmlEmptyStr = P.buildParentDocumentHTML('parent_budget', {
    title: '予算報告',
    budgetSnapshot: {
      carryover: 10000,
      incomeWithCarryover: 60000,
      totalExpense: 25000,
      bookBalance: 35000,
      incomeRows: [{ name: '会費', budget: '', amount: 50000, note: '' }],
      expenseRows: [{ name: '会場費', budget: '', amount: 25000, note: '' }]
    }
  }, {});
  assert.ok(htmlEmptyStr.includes('<td>会費</td><td class="adv-num">—</td>'), 'budget が空文字の行は 0 ではなく — を出力する');
});

test('v20.128: css/tailwind.css に w-20/w-24/w-28 を補完し顧問事務モバイル崩れを解消', () => {
  const cssCode = fs.readFileSync(path.join(ROOT, 'css/tailwind.css'), 'utf8');
  const docsCode = fs.readFileSync(path.join(ROOT, 'js/advisor_docs.js'), 'utf8');

  assert.ok(cssCode.includes('.w-20{width:5rem}'), 'tailwind.css に .w-20 がある');
  assert.ok(cssCode.includes('.w-24{width:6rem}'), 'tailwind.css に .w-24 がある');
  assert.ok(cssCode.includes('.w-28{width:7rem}'), 'tailwind.css に .w-28 がある');
  assert.ok(docsCode.includes('class="adv-p-it-lbl w-24 shrink-0 min-w-0'), '記書き見出し入力に shrink-0 min-w-0 がある');
  assert.ok(docsCode.includes('class="adv-l-sdate w-24 shrink-0 min-w-0'), '講師活動日入力に shrink-0 min-w-0 がある');
  assert.ok(docsCode.includes('class="flex flex-wrap items-center gap-1.5 bg-white p-1.5 rounded-xl border border-slate-200"'), '講師活動日行に flex-wrap がある');
});

test('v20.129: 証憑No.採番/振り直しの予定・立替除外、出納帳の予定行残高表示、講師個別回数表示', () => {
  const accCode = fs.readFileSync(path.join(ROOT, 'js/accounting.js'), 'utf8');
  const docsCode = fs.readFileSync(path.join(ROOT, 'js/advisor_docs.js'), 'utf8');
  const sandbox = {
    globalThis: {},
    esc: s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    getTodayISO: () => '2026-12-30'
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(accCode, sandbox);
  const A = sandbox.ChoirPure;

  const book = { fiscal_year: 2026, name: '保護者会費（学校活動費）', short_code: '保護', carryover_amount: 0 };
  const cats = [
    { id: 'c1', type: 'income', name: '雑収入', sort_order: 10 },
    { id: 'c2', type: 'expense', name: '謝礼', sort_order: 20 }
  ];
  const txs = [
    { id: 't1', category_id: 'c1', transaction_date: '2026-04-01', voucher_no: '26-保護-001', type: 'income', status: 'confirmed', entry_kind: 'normal', amount: 20000, summary: '繰越' },
    { id: 't2', category_id: 'c2', transaction_date: '2026-05-01', voucher_no: '26-保護-002', type: 'expense', status: 'confirmed', entry_kind: 'normal', amount: 5000, summary: '謝礼' },
    { id: 't3', category_id: 'c1', transaction_date: '2026-07-06', voucher_no: null, type: 'income', status: 'confirmed', entry_kind: 'advance_in', amount: 43000, summary: 'EX会計建て替え' },
    { id: 't4', category_id: 'c2', transaction_date: '2026-12-30', voucher_no: null, type: 'expense', status: 'planned', entry_kind: 'normal', amount: 9000, summary: '支払予定謝礼' }
  ];

  // 予定・立替補填を除外して次番号が 003 になること（005 に飛ばない）
  assert.equal(A.suggestNextAccountingVoucherNo(book, txs), '26-保護-003');
  const plan = A.buildAccountingRenumberPlan(book, txs);
  assert.deepEqual(plan.map(p => p.id), ['t1', 't2'], '振り直し対象は確定通常収支のみ');

  // 出納帳HTML・CSVの予定行差引残高
  const ledgerHtml = A.buildLedgerReportHTML(book, cats, txs);
  assert.ok(ledgerHtml.includes('<td class="acc-num">（予定）</td>'), '出納帳HTMLの予定行は差引残高を（予定）表示にする');
  assert.ok(ledgerHtml.includes('white-space:nowrap;">収入金額</th>'), '収入金額ヘッダーの折り返しを防止する');
  const ledgerCsv = A.buildAccountingLedgerCsv(book, cats, txs);
  const plannedLine = ledgerCsv.split('\r\n').find(l => l.includes('支払予定謝礼'));
  assert.ok(plannedLine && plannedLine.includes(',9000,,現金,'), '出納帳CSVの予定行は差引残高列を空欄にする');

  // モーダル自動連動・予定確定時採番・講師個別回数表示
  assert.ok(accCode.includes('const syncVoucherAuto = () =>'), '新規明細モーダルに証憑No.自動連動がある');
  assert.ok(accCode.includes('patch.voucher_no = suggestNextAccountingVoucherNo(book, txs)'), '予定確定時に空の証憑No.を自動採番する');
  assert.ok(docsCode.includes("calc.customCount ? ` / 個別 ${calc.customCount}回` : ''"), '講師領収書初期描画に個別回数表示がある');
  assert.ok(docsCode.includes("calcNow.customCount ? ` / 個別 ${calcNow.customCount}回` : ''"), '講師領収書リアルタイム更新に個別回数表示がある');
});














test('v20.131: 講師マスタ正規化・カレンダー記号自動検知・未払いまとめ＆領収書セッション生成', () => {
  const docsCode = fs.readFileSync(path.join(ROOT, 'js/advisor_docs.js'), 'utf8');
  const migCode = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261230080000_v20_131_lecturer_calendar_link.sql'), 'utf8');
  const ctx = { window: {}, globalThis: {}, isAdvisor: () => true };
  vm.runInNewContext(docsCode, ctx);
  const D = ctx.globalThis.ChoirPure;

  // 0. calendar_sync_items の実カラム summary を参照し、title を SELECT しないこと
  assert.match(docsCode, /calendar_sync_items['"]\)\.select\(['"][^'"]*\bsummary\b[^'"]*['"]\)/, 'calendar_sync_items は summary を SELECT すること');
  assert.doesNotMatch(docsCode, /calendar_sync_items['"]\)\.select\(['"][^'"]*\btitle\b[^'"]*['"]\)/, 'calendar_sync_items で存在しない title を SELECT しないこと');

  // 0b. calendar_outbox は entity_kind='lecturer' と id を使い、created_at / 'daily_plan' を使わないこと
  const enqMatch = docsCode.match(/async function enqueueLecturerVisitToCalendar[\s\S]*?\n\}/);
  assert.ok(enqMatch, 'enqueueLecturerVisitToCalendar が存在すること');
  assert.match(enqMatch[0], /entity_kind:\s*'lecturer'/);
  assert.match(enqMatch[0], /id:\s*`lecturer::/);
  assert.doesNotMatch(enqMatch[0], /created_at\s*:/);
  assert.doesNotMatch(enqMatch[0], /entity_kind:\s*'daily_plan'/);
  assert.match(migCode, /calendar_outbox_kind_check[\s\S]*'lecturer'::text/, 'マイグレーションに lecturer CHECK 制約拡張があること');

  // 1. アプリ登録メンバー（calendar_mark付き）と設定マスタの正規化マージ＋単価0円保持
  const profiles = D.normalizeLecturerProfiles(
    {
      default_lecturer_rate: 4500,
      default_concert_rate: 10000,
      lecturer_profiles: [
        { name: '講師A', calendarMark: '★', profileId: 'm1', normalRate: 4500, concertRate: 10000 },
        { name: '講師B', calendarMark: '●', normalRate: 5000, concertRate: 10000 },
        { name: '講師D', calendarMark: '☘', normalRate: 0, concertRate: 0 }
      ]
    },
    [
      { id: 'm1', nickname: '講師A', role: 'trainer', calendar_mark: '☆' },
      { id: 'm2', nickname: '講師C', role: 'accompanist', calendar_mark: '◆' }
    ]
  );
  assert.equal(profiles.length, 4);
  assert.equal(profiles.find(p => p.name === '講師A')?.calendarMark, '☆', 'アプリ登録メンバー側の最新calendar_markを優先');
  assert.equal(profiles.find(p => p.name === '講師C')?.calendarMark, '◆', '未登録スタッフも記号付きなら自動取り込み');
  assert.equal(profiles.find(p => p.name === '講師D')?.normalRate, 0, '通常単価0円がデフォルト額で上書きされないこと');
  assert.equal(profiles.find(p => p.name === '講師D')?.concertRate, 0, '本番単価0円がデフォルト額で上書きされないこと');

  // 1b. 同姓部員誤爆防止（山田花子 に対して 山田さん は不一致）
  const yProfiles = D.normalizeLecturerProfiles(
    { default_lecturer_rate: 4500, default_concert_rate: 10000, lecturer_profiles: [{ name: '山田花子', calendarMark: '❤', normalRate: 4500, concertRate: 10000 }] },
    []
  );

  // 2. カレンダー自動検知（summary参照・ignored除外・異体字セレクタ正規化・別月領収書当日支払・同姓誤爆防止）
  const calItems = [
    { id: 'e1', target_date: '2026-11-10', summary: '☆ 発声指導', sync_state: 'synced' },
    { id: 'e2', target_date: '2026-11-15', summary: '◆ 本番コンクール伴奏', sync_state: 'synced' },
    { id: 'e3', target_date: '2026-11-20', summary: '● 通常練習', sync_state: 'synced' },
    { id: 'e4', target_date: '2026-11-25', summary: '● 削除済み予定', sync_state: 'calendar_deleted' },
    { id: 'e5', target_date: '2026-11-26', summary: '● 無視済み予定', sync_state: 'ignored' },
    { id: 'e6', target_date: '2026-11-28', summary: '☘\uFE0F 練習指導', sync_state: 'synced' }
  ];
  const existingTxs = [
    { id: 'tx1', transaction_date: '2026-11-10', status: 'planned', counterparty: '講師A', summary: '特別講師 謝礼 講師A 11/10', amount: 4500 },
    // 当日(11/20)支払だが、別月(10/10)分の確定領収書 → 11/20 来校は検知すべき
    { id: 'tx2', transaction_date: '2026-11-20', status: 'confirmed', counterparty: '講師B', summary: '特別講師 謝礼 講師B 10/10', amount: 5000 }
  ];
  const detected = D.detectLecturerVisitsFromCalendar(calItems, profiles, existingTxs);
  assert.equal(detected.length, 3, '既計上(11/10)・削除済(11/25)・ignored(11/26)を除き、異体字(11/28)と別月領収書同日支払(11/20)を検知');
  assert.equal(detected[0].lecturerName, '講師C');
  assert.equal(detected[0].kind, 'concert');
  assert.equal(detected[0].amount, 10000);
  assert.equal(detected[0].eventTitle, '◆ 本番コンクール伴奏');
  assert.equal(detected[1].lecturerName, '講師B');
  assert.equal(detected[1].date, '2026-11-20');
  assert.equal(detected[1].amount, 5000);
  assert.equal(detected[2].lecturerName, '講師D');
  assert.equal(detected[2].date, '2026-11-28');
  assert.equal(detected[2].amount, 0);

  // 同姓部員誤爆なし＋異体字セレクタ ❤️ 照合
  const yDetected = D.detectLecturerVisitsFromCalendar([
    { id: 'y1', target_date: '2026-12-01', summary: '山田さん 見学', sync_state: 'synced' },
    { id: 'y2', target_date: '2026-12-02', summary: '❤\uFE0F 伴奏合わせ', sync_state: 'synced' }
  ], yProfiles, []);
  assert.equal(yDetected.length, 1, '同姓部員の「山田さん」には誤爆せず、異体字付きハートのみ検知');
  assert.equal(yDetected[0].date, '2026-12-02');

  // 3. 未払いまとめ＆特別金額・複数日混在・割り切れない金額の1円単位整合
  const planned = [
    { id: 'p1', transaction_date: '2026-12-01', status: 'planned', counterparty: '講師A', summary: '特別講師 謝礼 講師A 12/1', amount: 4500 },
    { id: 'p2', transaction_date: '2026-12-19', status: 'planned', counterparty: '講師A', summary: '特別講師 謝礼 講師A 12/19（短縮）', amount: 1100 }
  ];
  const groups = D.groupUnpaidLecturerTransactions(planned);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].total, 5600);
  const sessions = D.buildLecturerSessionsFromTransactions(groups[0].items, 4500, 10000);
  assert.equal(sessions.length, 2);
  assert.equal(sessions[0].kind, 'normal');
  assert.equal(sessions[0].sourceTxId, 'p1');
  assert.equal(sessions[1].kind, 'custom');
  assert.equal(sessions[1].customAmount, 1100);
  assert.equal(sessions[1].sourceTxId, 'p2');
  const sum = D.computeLecturerReceiptSummary({ normalRate: 4500, concertRate: 10000, travelExtra: 0, sessions });
  assert.equal(sum.total, 5600);

  // 3b. 複数日まとめ（通常+本番混在 14,500円）と割り切れない合計（10,000円 / 3日）
  const mixedSessions = D.buildLecturerSessionsFromTransactions([
    { id: 'm1', transaction_date: '2026-12-10', summary: '特別講師 謝礼 講師A 12/5, 12/10(本番)', amount: 14500 }
  ], 4500, 10000);
  assert.equal(D.computeLecturerReceiptSummary({ normalRate: 4500, concertRate: 10000, travelExtra: 0, sessions: mixedSessions }).total, 14500);

  const unevenSessions = D.buildLecturerSessionsFromTransactions([
    { id: 'u1', transaction_date: '2026-12-20', summary: '特別講師 謝礼 講師A 12/10, 12/15, 12/20', amount: 10000 }
  ], 4500, 10000);
  assert.equal(D.computeLecturerReceiptSummary({ normalRate: 4500, concertRate: 10000, travelExtra: 0, sessions: unevenSessions }).total, 10000);

  // 4. getActiveSourcePlannedTxIds: 削除済み行・別講師切替後は対象外IDを除外
  assert.deepEqual(
    Array.from(D.getActiveSourcePlannedTxIds({ lecturerName: '講師A', sourceLecturerName: '講師A', sourcePlannedTxIds: ['p1', 'p2'], sessions })),
    ['p1', 'p2']
  );
  assert.deepEqual(
    Array.from(D.getActiveSourcePlannedTxIds({ lecturerName: '講師A', sourceLecturerName: '講師A', sourcePlannedTxIds: ['p1', 'p2'], sessions: [sessions[0]] })),
    ['p1'],
    '活動日行削除後は残った行の sourceTxId のみ返す'
  );
  assert.deepEqual(
    Array.from(D.getActiveSourcePlannedTxIds({ lecturerName: '講師B', sourceLecturerName: '講師A', sourcePlannedTxIds: ['p1', 'p2'], sessions })),
    [],
    '別講師へ変更後は未払いIDを除外'
  );
  assert.deepEqual(
    Array.from(D.getActiveSourcePlannedTxIds({ lecturerName: '講師A', sourceLecturerName: '講師A', sourcePlannedTxIds: ['p1', 'p2'], sessions: [] })),
    [],
    '全行削除時は空配列を返す'
  );
});

test('v20.132: 講師書き戻しのgoogle-sync隔離・顧問専用会計/保護者総会テンプレート2種', () => {
  // 1. google-sync が entityKind === "lecturer" を item_kind="other" かつ kind_locked:true に隔離すること
  const gsCode = fs.readFileSync(path.join(ROOT, 'supabase/functions/google-sync/index.ts'), 'utf8');
  assert.match(gsCode, /const isPushedLecturer = pushedMeta\?\.entityKind === "lecturer";/);
  assert.match(gsCode, /isPushedLecturer \? "other" : resolveEffectiveItemKind\(ev, prev\)/);
  assert.match(gsCode, /kind_locked: isPushedLecturer \? true : Boolean\(prev\?\.kind_locked\)/);

  // 2. admin_task_templates.js に顧問専用2テンプレが存在し、カスタム設定マージ時も自動補完されること
  const tplCode = fs.readFileSync(path.join(ROOT, 'js/admin_task_templates.js'), 'utf8');
  const ctx = { window: {}, globalThis: {}, isAdvisor: () => true };
  vm.runInNewContext(tplCode, ctx);
  const W = ctx.window;
  const defs = W.getDefaultAdminTaskTemplatesConfig().templates;
  const accTpl = defs.find(t => t.key === 'advisor_year_end_accounting');
  const pmTpl = defs.find(t => t.key === 'advisor_parent_meeting');
  assert.ok(accTpl, 'advisor_year_end_accounting が存在');
  assert.ok(pmTpl, 'advisor_parent_meeting が存在');
  assert.equal(accTpl.advisor_only, true);
  assert.equal(accTpl.group, 'advisor');
  assert.equal(accTpl.category, '会計・備品');
  assert.equal(pmTpl.advisor_only, true);
  assert.equal(pmTpl.group, 'advisor');
  assert.equal(pmTpl.category, '会計・備品');

  const merged = W.normalizeAdminTaskTemplatesConfig({
    version: 1,
    common_items: [],
    templates: [{ key: 'regular_concert', group: 'event', label: '定演', category: '定期演奏会', dateMode: 'event', items: [] }]
  });
  assert.ok(merged.templates.some(t => t.key === 'advisor_year_end_accounting'), 'カスタム設定にも会計締めテンプレを自動補完');
  assert.ok(merged.templates.some(t => t.key === 'advisor_parent_meeting'), 'カスタム設定にも保護者総会テンプレを自動補完');

  // 3. 基準日からの逆算日付と顧問自動割当
  const activeMembers = [{ id: 'adv1', role: 'advisor', nickname: '顧問A' }, { id: 'm1', role: 'member', nickname: '部員B' }];
  const accItems = W.buildAdminTaskTemplateItems('advisor_year_end_accounting', '2027-03-26', { activeMembers });
  assert.equal(accItems.length, 8);
  const draftDocItem = accItems.find(x => x.offset_days === -24);
  assert.equal(draftDocItem?.due_date, '2027-03-02');
  assert.deepEqual(Array.from(draftDocItem?.assignee_ids || []), ['adv1']);
  const pmItems = W.buildAdminTaskTemplateItems('advisor_parent_meeting', '2027-05-08', { activeMembers });
  assert.equal(pmItems.length, 5);
  assert.equal(pmItems.find(x => x.offset_days === -30)?.due_date, '2027-04-08');
  assert.deepEqual(Array.from(pmItems[0]?.assignee_ids || []), ['adv1']);

  // 4. admin_tasks.js が非顧問から advisor_only テンプレを隠し、作成時に親・サブタスク双方へ引き継ぐこと
  const atCode = fs.readFileSync(path.join(ROOT, 'js/admin_tasks.js'), 'utf8');
  assert.match(atCode, /const visibleTemplates = templates\.filter\(t => isAdvUser \|\| !t\.advisor_only\);/);
  assert.match(atCode, /const isAdvOnlyTpl = isAdvUser && Boolean\(tpl\.advisor_only\);/);
  assert.match(atCode, /advisor_only:\s*isAdvOnlyTpl/);
});

test('v20.133: 再点検修正（google-sync講師隔離・Muse advisor_only遮断・app_meta分離・テンプレ正規化/推定・来校登録/planned遷移/0円保持）', async () => {
  // 1. google-sync: 1周目 practiceDayAgg 除外 & 講師マーカー隔離（実実行含む）
  const gsCode = fs.readFileSync(path.join(ROOT, 'supabase/functions/google-sync/index.ts'), 'utf8');
  assert.match(gsCode, /desc\.includes\("\[ChoirLog 講師来校\]"\)/);
  assert.match(gsCode, /const pushedMetaAgg = justPushedMap\?\.get\(itemId\) \|\| null;\s*\n\s*if \(pushedMetaAgg\?\.entityKind === "lecturer"\) continue;/);
  assert.match(gsCode, /kind_locked: isPushedLecturer \? true : Boolean\(prev\?\.kind_locked\)/);

  const clsStart = gsCode.indexOf('function classifyCalendarItem(');
  const clsEnd = gsCode.indexOf('\nfunction normalizeOffPlanGoal(', clsStart);
  assert.ok(clsStart >= 0 && clsEnd > clsStart, 'google-sync に classifyCalendarItem が存在');
  const clsJs = gsCode
    .slice(clsStart, clsEnd)
    .replace(/:\s*string/g, '')
    .replace(/:\s*boolean/g, '')
    .replace(/\):\s*CalendarItemKind/g, ')')
    .replace(/:\s*RawCalEvent/g, '')
    .replace(/:\s*Record<string,\s*unknown>\s*\|\s*null/g, '')
    .replace(/\s+as\s+CalendarItemKind/g, '');
  const gsCtx = { VALID_ITEM_KINDS: new Set(['practice', 'event', 'project', 'partial', 'off', 'other']) };
  vm.runInNewContext(`${clsJs}\n; this.classifyCalendarItem = classifyCalendarItem; this.resolveEffectiveItemKind = resolveEffectiveItemKind;`, gsCtx);
  const longLecturerDesc = `[ChoirLog 講師来校] ${'あ'.repeat(1200)}`.slice(0, 1000);
  assert.equal(gsCtx.classifyCalendarItem('山田 太郎', false, longLecturerDesc), 'other');
  assert.equal(gsCtx.classifyCalendarItem('☘ 山田 太郎', true, 'ChoirLog 顧問事務より講師来校登録'), 'other');
  assert.equal(
    gsCtx.resolveEffectiveItemKind(
      { title: '通常練習', isAllDay: false, description: '' },
      { kind_locked: true, item_kind: 'other' }
    ),
    'other'
  );

  // 2. SQL: app_meta_select 顧問限定・予約キー除去・安全boolean判定・REVOKE ALL・全経路キー照合・既存muse_requests掃除
  const sqlCode = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261230090000_v20_133_muse_advisor_only_guard.sql'), 'utf8');
  assert.match(sqlCode, /key <> 'admin_task_templates_advisor'::text OR public\.is_advisor\(\)/);
  assert.match(sqlCode, /CREATE OR REPLACE FUNCTION public\.strip_advisor_only_from_public_admin_templates\(\)/);
  assert.match(sqlCode, /REVOKE ALL ON FUNCTION public\.strip_advisor_only_from_public_admin_templates\(\) FROM PUBLIC, anon, authenticated;/);
  assert.match(sqlCode, /DROP TRIGGER IF EXISTS trg_strip_advisor_only_from_public_admin_templates ON public\.app_meta;/);
  assert.doesNotMatch(sqlCode, /::boolean\b/, '非boolean JSONB での 22P02 防止のため ::boolean 直接キャストを禁止');
  assert.match(sqlCode, /v_candidate_keys text\[\]/);
  assert.match(sqlCode, /NULLIF\(btrim\(COALESCE\(p_template_key, ''\)\), ''\)/);
  assert.match(sqlCode, /NULLIF\(btrim\(COALESCE\(v_task_json ->> 'template_key', ''\)\), ''\)/);
  assert.match(sqlCode, /NULLIF\(btrim\(COALESCE\(p_current_template ->> 'template_key', ''\)\), ''\)/);
  assert.match(sqlCode, /NULLIF\(btrim\(COALESCE\(p_current_template -> 'template' ->> 'key', ''\)\), ''\)/);
  assert.match(sqlCode, /v_candidate_keys && ARRAY\['advisor_year_end_accounting', 'advisor_parent_meeting'\]::text\[\]/);
  assert.match(sqlCode, /COALESCE\(elem ->> 'key', ''\) IN \('advisor_year_end_accounting', 'advisor_parent_meeting'\)/);
  assert.match(sqlCode, /WHERE m\.key IN \('admin_task_templates', 'admin_task_templates_advisor'\)/);
  assert.match(sqlCode, /v_tpl_snapshot := jsonb_set\(v_tpl_snapshot, '\{templates\}', v_clean_tpl_arr, true\);/);
  assert.match(sqlCode, /RETURN jsonb_build_object\('skipped', true, 'reason', 'advisor_only'\);/);
  assert.match(sqlCode, /CONTINUE WHEN lower\(COALESCE\(v_elem ->> 'advisor_only', ''\)\) IN \('true', 't', '1'\);/);
  assert.match(sqlCode, /error = 'advisor_only_sanitized'/);
  assert.match(sqlCode, /REVOKE ALL ON FUNCTION public\.request_muse_template_update\(text, text, jsonb\) FROM PUBLIC, anon;/);

  // 3. muse-api ヘルパー実実行: GET /context, GET /requests, POST /requests/:id/claim 保護
  const museApiCode = fs.readFileSync(path.join(ROOT, 'supabase/functions/muse-api/index.ts'), 'utf8');
  const helperStart = museApiCode.indexOf('const RESERVED_ADVISOR_TEMPLATE_KEYS =');
  const helperEnd = museApiCode.indexOf('\nfunction corsHeadersFor(', helperStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart, 'muse-api にトップレベルサニタイズヘルパーが存在');
  assert.match(museApiCode, /admin_task_templates: sanitizePublicAdminTaskTemplates\(tplMetaRes\.data\?\.value \?\? null\)/);
  assert.match(museApiCode, /\.filter\(\(r\) => !isAdvisorOnlyTemplateUpdateRequest\(r, advisorTaskIds, advisorTplKeys\)\)/);
  assert.match(museApiCode, /error: "advisor_only_blocked"/);
  assert.match(museApiCode, /return await respond\(200, \{ request: sanitizeMuseRequestForResponse\(claimed as Record<string, unknown>\) \}\);/);
  const helperJs = museApiCode
    .slice(helperStart, helperEnd)
    .replace(/new Set<string>\(\)/g, 'new Set()')
    .replace(/:\s*Set<string>/g, '')
    .replace(/:\s*string\[\]/g, '')
    .replace(/:\s*Record<string,\s*unknown>/g, '')
    .replace(/:\s*unknown\[\]/g, '')
    .replace(/:\s*unknown/g, '')
    .replace(/:\s*boolean/g, '')
    .replace(/\s+as\s+Record<string,\s*unknown>/g, '');
  const museCtx = {};
  vm.runInNewContext(`${helperJs}
    this.isAdvisorOnlyTemplateDef = isAdvisorOnlyTemplateDef;
    this.sanitizePublicAdminTaskTemplates = sanitizePublicAdminTaskTemplates;
    this.isAdvisorOnlyTemplateUpdateRequest = isAdvisorOnlyTemplateUpdateRequest;
    this.sanitizeMuseRequestForResponse = sanitizeMuseRequestForResponse;
  `, museCtx);
  const sanitizedTpl = museCtx.sanitizePublicAdminTaskTemplates({
    version: 1,
    templates: [
      { key: 'pub1', group: 'event', advisor_only: false },
      { key: 'adv1', group: 'advisor', advisor_only: true },
      { key: 'adv2', group: 'advisor', advisor_only: false },
      { key: 'adv3', group: 'event', advisor_only: true },
      { key: 'adv4', group: 'event', advisor_only: 'true' },
      { key: 'pub2', group: 'event', advisor_only: 'false' },
      { key: 'advisor_year_end_accounting', group: 'event', advisor_only: false },
      { key: 'advisor_parent_meeting', group: 'event', advisor_only: false }
    ]
  });
  assert.deepEqual(Array.from(sanitizedTpl.templates.map(t => t.key)), ['pub1', 'pub2']);
  assert.equal(
    museCtx.isAdvisorOnlyTemplateUpdateRequest(
      {
        type: 'update_admin_task_template',
        payload: {
          task_id: 't1',
          template_key: 'regular_concert',
          current_template: { template: { key: 'advisor_parent_meeting', group: 'event', advisor_only: false } }
        }
      },
      new Set(),
      new Set()
    ),
    true
  );
  assert.equal(
    museCtx.isAdvisorOnlyTemplateUpdateRequest(
      { type: 'update_admin_task_template', payload: { task_id: 'adv_task', template_key: 'regular_concert' } },
      new Set(['adv_task']),
      new Set()
    ),
    true
  );
  assert.equal(
    museCtx.isAdvisorOnlyTemplateUpdateRequest(
      { type: 'update_admin_task_template', payload: { task_id: 't2', template_key: 'custom_adv_1' } },
      new Set(),
      new Set(['custom_adv_1'])
    ),
    true
  );
  const sanitizedReq = museCtx.sanitizeMuseRequestForResponse({
    type: 'update_admin_task_template',
    payload: {
      task_id: 'pub_t1',
      task: {
        subtasks: [
          { title: '公開サブ', advisor_only: false },
          { title: '顧問サブ', advisor_only: true },
          { title: '顧問サブ文字列', advisor_only: 'true' }
        ]
      },
      current_template: {
        templates: [
          { key: 'regular_concert', group: 'event', advisor_only: false },
          { key: 'advisor_year_end_accounting', group: 'event', advisor_only: false }
        ]
      }
    }
  });
  assert.deepEqual(Array.from(sanitizedReq.payload.task.subtasks.map(s => s.title)), ['公開サブ']);
  assert.deepEqual(Array.from(sanitizedReq.payload.current_template.templates.map(t => t.key)), ['regular_concert']);

  const atCode = fs.readFileSync(path.join(ROOT, 'js/admin_tasks.js'), 'utf8');
  assert.match(atCode, /if \(Boolean\(task\.advisor_only\)\) return \{ ok: false, skipped: true, reason: 'advisor_only' \};/);
  assert.match(atCode, /if \(Boolean\(snap\.template\?\.advisor_only\)\)/);
  assert.match(atCode, /const tpl = visibleTemplates\.find\(t => t\.key === typeSel\.value\)/);
  assert.doesNotMatch(atCode, /preservedAdvisorTemplates/);
  assert.match(atCode, /RESERVED_ADVISOR_TEMPLATE_KEYS\?\.has\(tpl\.key\)/);

  // 4. admin_task_templates.js 実実行: 正規化統一・予約キー降格防止・fail-closed推定・非顧問非返却・2キー分離/部分失敗
  const tplCode = fs.readFileSync(path.join(ROOT, 'js/admin_task_templates.js'), 'utf8');
  const upserts = [];
  const deletes = [];
  let failSecondUpsert = false;
  let failSecondDelete = false;
  let mockIsAdv = false;
  const mockDb = { adminTaskTemplatesCustom: null, adminTaskTemplatesAdvisorCustom: null, _lazyLoaded: { adminTaskTemplates: true } };
  const mockSb = {
    from: table => ({
      upsert: async row => {
        upserts.push({ table, row });
        if (failSecondUpsert && row.key === 'admin_task_templates_advisor') {
          return { error: new Error('adv upsert failed') };
        }
        return { error: null };
      },
      delete: () => ({
        eq: (col, val) => {
          deletes.push({ table, col, val });
          const res = (failSecondDelete && val === 'admin_task_templates_advisor')
            ? { data: null, error: new Error('adv delete failed') }
            : { data: [{ key: val }], error: null };
          return { select: async () => res };
        }
      })
    })
  };
  const ctx = {
    window: {},
    globalThis: {},
    db: mockDb,
    sb: mockSb,
    currentUser: { id: 'u1' },
    isAdvisor: () => mockIsAdv,
    assertAffectedRows: (res, min = 1) => {
      if (res && res.error) throw res.error;
      const rows = Array.isArray(res?.data) ? res.data : (res?.data ? [res.data] : []);
      if (rows.length < min) throw new Error('ZERO_ROWS_AFFECTED');
      return rows;
    }
  };
  vm.runInNewContext(tplCode, ctx);
  const T = ctx.window;

  const normAdv1 = T.normalizeAdminTaskTemplateDef({ key: 'x', group: 'advisor', advisor_only: false, label: 'A', items: [] });
  assert.equal(normAdv1.advisor_only, true);
  assert.equal(normAdv1.group, 'advisor');
  const normAdv2 = T.normalizeAdminTaskTemplateDef({ key: 'y', group: 'event', advisor_only: true, label: 'B', items: [] });
  assert.equal(normAdv2.advisor_only, true);
  assert.equal(normAdv2.group, 'advisor');
  const normReserved = T.normalizeAdminTaskTemplateDef({ key: 'advisor_year_end_accounting', group: 'event', advisor_only: false, label: '偽装', items: [] });
  assert.equal(normReserved.advisor_only, true);
  assert.equal(normReserved.group, 'advisor');

  // isAdvisor 未定義時も fail-closed で顧問専用テンプレを推定しない
  const isolatedCtx = { window: {}, globalThis: {} };
  vm.runInNewContext(tplCode, isolatedCtx);
  assert.notEqual(isolatedCtx.window.inferAdminTaskTemplateKey('保護者総会'), 'advisor_parent_meeting');
  assert.notEqual(isolatedCtx.window.inferAdminTaskTemplateKey('年度末会計締め'), 'advisor_year_end_accounting');

  assert.notEqual(T.inferAdminTaskTemplateKey('保護者総会'), 'advisor_parent_meeting');
  assert.notEqual(T.inferAdminTaskTemplateKey('保護者総会', { includeAdvisorOnly: false }), 'advisor_parent_meeting');
  assert.notEqual(T.inferAdminTaskTemplateKey('保護者総会', { includeAdvisorOnly: true }), 'advisor_parent_meeting');
  assert.notEqual(T.inferAdminTaskTemplateKey('年度末会計締め', { includeAdvisorOnly: false }), 'advisor_year_end_accounting');
  mockIsAdv = true;
  assert.equal(T.inferAdminTaskTemplateKey('保護者総会', { includeAdvisorOnly: true }), 'advisor_parent_meeting');
  assert.notEqual(T.inferAdminTaskTemplateKey('保護者総会', { includeAdvisorOnly: false }), 'advisor_parent_meeting');
  mockIsAdv = false;

  // 非顧問の getEffectiveAdminTaskTemplatesConfig は顧問テンプレを含まない
  mockIsAdv = false;
  assert.equal(T.getEffectiveAdminTaskTemplatesConfig().templates.some(t => t.advisor_only || t.group === 'advisor'), false);

  // 非顧問の保存・リセットは公開キーのみ操作し、顧問専用キーへは書き込まない/消さない
  await T.saveAdminTaskTemplatesConfig(T.getDefaultAdminTaskTemplatesConfig());
  assert.deepEqual(upserts.map(u => u.row.key), ['admin_task_templates']);
  assert.equal(upserts[0].row.value.templates.some(t => t.advisor_only || t.group === 'advisor'), false);
  await T.resetAdminTaskTemplatesConfig();
  assert.deepEqual(deletes.map(d => d.val), ['admin_task_templates']);

  // 顧問の保存は2キーへ分離保存し、公開キーには advisor_only 要素が0件
  upserts.length = 0;
  deletes.length = 0;
  mockIsAdv = true;
  await T.saveAdminTaskTemplatesConfig(T.getDefaultAdminTaskTemplatesConfig());
  assert.deepEqual(upserts.map(u => u.row.key), ['admin_task_templates', 'admin_task_templates_advisor']);
  assert.equal(upserts[0].row.value.templates.some(t => t.advisor_only || t.group === 'advisor'), false);
  assert.ok(upserts[1].row.value.templates.every(t => t.advisor_only && t.group === 'advisor'));
  await T.resetAdminTaskTemplatesConfig();
  assert.deepEqual(deletes.map(d => d.val), ['admin_task_templates', 'admin_task_templates_advisor']);

  // 2件目失敗時は db キャッシュを片側更新せず _lazyLoaded.adminTaskTemplates を false に落とす
  const sentinelPub = { version: 1, templates: [{ key: 'keep' }] };
  const sentinelAdv = { version: 1, templates: [{ key: 'keep_adv', advisor_only: true, group: 'advisor' }] };
  mockDb.adminTaskTemplatesCustom = sentinelPub;
  mockDb.adminTaskTemplatesAdvisorCustom = sentinelAdv;
  mockDb._lazyLoaded.adminTaskTemplates = true;
  failSecondUpsert = true;
  await assert.rejects(() => T.saveAdminTaskTemplatesConfig(T.getDefaultAdminTaskTemplatesConfig()), /adv upsert failed/);
  assert.equal(mockDb.adminTaskTemplatesCustom, sentinelPub);
  assert.equal(mockDb.adminTaskTemplatesAdvisorCustom, sentinelAdv);
  assert.equal(mockDb._lazyLoaded.adminTaskTemplates, false);
  failSecondUpsert = false;

  mockDb._lazyLoaded.adminTaskTemplates = true;
  failSecondDelete = true;
  await assert.rejects(() => T.resetAdminTaskTemplatesConfig(), /adv delete failed/);
  assert.equal(mockDb.adminTaskTemplatesCustom, sentinelPub);
  assert.equal(mockDb.adminTaskTemplatesAdvisorCustom, sentinelAdv);
  assert.equal(mockDb._lazyLoaded.adminTaskTemplates, false);
  failSecondDelete = false;

  // ensureAdminTaskTemplatesLoaded フォールバック経路（顧問2キー／非顧問1キー）
  const fetchedQueries = [];
  const loadCtx = {
    window: {},
    globalThis: {},
    db: { adminTaskTemplatesCustom: null, adminTaskTemplatesAdvisorCustom: null },
    isAdvisor: () => mockIsAdv,
    sb: {
      from: table => ({
        select: () => ({
          in: async (col, vals) => {
            fetchedQueries.push({ table, op: 'in', col, vals });
            return { data: [{ key: 'admin_task_templates', value: { version: 1, templates: [] } }, { key: 'admin_task_templates_advisor', value: { version: 1, templates: [] } }], error: null };
          },
          eq: (col, val) => ({
            maybeSingle: async () => {
              fetchedQueries.push({ table, op: 'eq', col, val });
              return { data: { key: 'admin_task_templates', value: { version: 1, templates: [] } }, error: null };
            }
          })
        })
      })
    }
  };
  vm.runInNewContext(tplCode, loadCtx);
  mockIsAdv = true;
  await loadCtx.window.ensureAdminTaskTemplatesLoaded(true);
  assert.deepEqual(Array.from(fetchedQueries[0].vals), ['admin_task_templates', 'admin_task_templates_advisor']);
  mockIsAdv = false;
  await loadCtx.window.ensureAdminTaskTemplatesLoaded(true);
  assert.equal(fetchedQueries[1].val, 'admin_task_templates');
  assert.equal(loadCtx.db.adminTaskTemplatesAdvisorCustom, null);

  assert.match(atCode, /const advisorTpls = isAdvUser \? draft\.templates\.filter\(t => t\.group === 'advisor'\) : \[\];/);
  assert.match(atCode, /<option value="advisor"/);
  assert.match(atCode, /inferAdminTaskTemplateKey\(picked\.map\(e => e\.name\)\.join\(' '\), \{ includeAdvisorOnly: isAdvUser \}\)/);

  // 5. advisor_docs.js & accounting.js 実実行テスト
  const advCode = fs.readFileSync(path.join(ROOT, 'js/advisor_docs.js'), 'utf8');
  const accCode = fs.readFileSync(path.join(ROOT, 'js/accounting.js'), 'utf8');
  const calInserts = [];
  const advCtx = {
    window: {},
    globalThis: {},
    db: { members: [] },
    profile: { nickname: '顧問テスト', role: 'advisor' },
    isAdvisor: () => true,
    getTodayISO: () => '2026-12-30',
    sb: {
      from: table => ({
        insert: async row => { calInserts.push({ table, row }); return { error: null }; }
      })
    }
  };
  vm.runInNewContext(advCode, advCtx);
  const D = advCtx.globalThis.ChoirPure;

  // findLecturerProfileByName: 空白差照合
  const sampleProfiles = [{ name: '山田 太郎', calendarMark: '☘', normalRate: 0, concertRate: 12000 }];
  assert.equal(D.findLecturerProfileByName(sampleProfiles, '山田太郎')?.calendarMark, '☘');
  assert.equal(D.findLecturerProfileByName(sampleProfiles, ' 山田 太郎 ')?.concertRate, 12000);
  assert.equal(D.findLecturerProfileByName(sampleProfiles, '別人'), null);

  // getActiveSourcePlannedTxIds: 空白差維持 / 別講師名解除 / sourceSessionLinked全削除解除
  assert.deepEqual(
    Array.from(D.getActiveSourcePlannedTxIds({
      lecturerName: '山田太郎',
      sourceLecturerName: '山田 太郎',
      sourceSessionLinked: true,
      sourcePlannedTxIds: ['p1'],
      sessions: [{ sourceTxId: 'p1' }]
    })),
    ['p1']
  );
  assert.deepEqual(
    Array.from(D.getActiveSourcePlannedTxIds({
      lecturerName: '佐藤 花子',
      sourceLecturerName: '山田 太郎',
      sourceSessionLinked: true,
      sourcePlannedTxIds: ['p1'],
      sessions: [{ sourceTxId: 'p1' }]
    })),
    []
  );
  assert.deepEqual(
    Array.from(D.getActiveSourcePlannedTxIds({
      lecturerName: '',
      sourceLecturerName: '',
      sourceSessionLinked: true,
      sourcePlannedTxIds: ['p1'],
      sessions: []
    })),
    []
  );

  // applyAdvisorDocPrefillIfAny: planned 遷移（空白差講師名 & 0円単価保持）と confirmed 遷移
  vm.runInNewContext(`ADV_STATE.settings = {
    school_name: 'テスト高校',
    club_name: '合唱部',
    default_lecturer_rate: 4500,
    default_concert_rate: 10000,
    lecturer_profiles: [{ name: '山田 太郎', normalRate: 0, concertRate: 12000 }]
  };`, advCtx);
  advCtx.window.__ADV_DOC_PREFILL__ = {
    subTab: 'lecturer',
    linkedTxId: 'tx_p1',
    status: 'planned',
    amount: 0,
    summary: '特別講師 謝礼 山田太郎 12/20',
    counterparty: '山田太郎',
    date: '2026-12-20'
  };
  assert.equal(D.applyAdvisorDocPrefillIfAny(), true);
  const plannedDraft = vm.runInNewContext('ADV_STATE.lecturerDraft', advCtx);
  assert.equal(plannedDraft.linkedTxId, null);
  assert.deepEqual(Array.from(plannedDraft.sourcePlannedTxIds), ['tx_p1']);
  assert.equal(plannedDraft.sourceSessionLinked, true);
  assert.equal(plannedDraft.normalRate, 0);
  assert.equal(plannedDraft.concertRate, 12000);

  advCtx.window.__ADV_DOC_PREFILL__ = {
    subTab: 'lecturer',
    linkedTxId: 'tx_c2',
    status: 'confirmed',
    amount: 4500,
    summary: '特別講師 謝礼 講師X 12/21',
    counterparty: '講師X',
    date: '2026-12-21'
  };
  assert.equal(D.applyAdvisorDocPrefillIfAny(), true);
  const confirmedDraft = vm.runInNewContext('ADV_STATE.lecturerDraft', advCtx);
  assert.equal(confirmedDraft.linkedTxId, 'tx_c2');
  assert.deepEqual(Array.from(confirmedDraft.sourcePlannedTxIds), []);
  assert.equal(confirmedDraft.sourceSessionLinked, false);

  // 長文メモ（1200文字）でも GAS 側 slice(0, 1000) 後に [ChoirLog 講師来校] マーカーが残ること
  const calRes = await D.enqueueLecturerVisitToCalendar({
    date: '2026-12-30',
    lecturerName: '山田 太郎',
    calendarMark: '☘',
    memo: 'あ'.repeat(1200)
  });
  assert.equal(calRes.queued, true);
  assert.ok(calInserts[0].row.description.slice(0, 1000).startsWith('[ChoirLog 講師来校] '));

  assert.match(advCode, /const matchedLp = findLecturerProfileByName\(profiles, lecturerName\);/);
  assert.match(advCode, /const lp = findLecturerProfileByName\(lecProfilesNow, g\.name\);/);
  assert.match(advCode, /if \(startTime && endTime && endTime <= startTime\)/);
  assert.match(advCode, /data-nrate="\$\{parseNonNegRate\(lp\.normalRate, 4500\)\}"/);
  assert.match(advCode, /data-crate="\$\{parseNonNegRate\(lp\.concertRate, 10000\)\}"/);
  assert.match(advCode, /normalRate: parseNonNegRate\(s\.default_lecturer_rate, 4500\)/);
  assert.match(advCode, /Math\.max\(0, parseInt\(e\.target\.value \|\| '0', 10\) \|\| 0\)/);
  assert.match(accCode, /status: String\(tx\.status \|\| 'confirmed'\)/);
});

test('v20.134: Phase 0 セキュリティ・XSS・機密遮断・Edge/GAS・マイグレーション検証', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const swJs = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const coreJs = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  const annualPlanJs = fs.readFileSync(path.join(ROOT, 'js/annual_plan.js'), 'utf8');
  const songsEventsJs = fs.readFileSync(path.join(ROOT, 'js/songs_events.js'), 'utf8');
  const advisorDocsJs = fs.readFileSync(path.join(ROOT, 'js/advisor_docs.js'), 'utf8');
  const todayPlansJs = fs.readFileSync(path.join(ROOT, 'js/today_plans.js'), 'utf8');
  const gasCal = fs.readFileSync(path.join(ROOT, 'docs/google_classroom_calendar_gas.gs'), 'utf8');
  const gasDrive = fs.readFileSync(path.join(ROOT, 'docs/drive_upload_gas.gs'), 'utf8');
  const seedSql = fs.readFileSync(path.join(ROOT, 'docs/supabase_seed_data.sql'), 'utf8');
  const baselineSql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261211000000_baseline_setup.sql'), 'utf8');
  const p0Sql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261231010000_v20_134_phase0_security_hardening.sql'), 'utf8');
  const museApi = fs.readFileSync(path.join(ROOT, 'supabase/functions/muse-api/index.ts'), 'utf8');
  const googleSync = fs.readFileSync(path.join(ROOT, 'supabase/functions/google-sync/index.ts'), 'utf8');
  const driveUpload = fs.readFileSync(path.join(ROOT, 'supabase/functions/drive-upload/index.ts'), 'utf8');
  const sendPush = fs.readFileSync(path.join(ROOT, 'supabase/functions/send-push/index.ts'), 'utf8');
  const nightly = fs.readFileSync(path.join(ROOT, 'scripts/consolidate-daily.mjs'), 'utf8');

  // 1. バージョン同期（20.134以降）
  for (const [name, txt] of [['index.html', indexHtml], ['sw.js', swJs], ['js/core.js', coreJs], ['js/app.js', appJs]]) {
    assert.ok(!txt.includes('20.133'), `${name} に旧版 20.133 が残存しないこと`);
  }
  const coreVerM = coreJs.match(/const CHOIR_APP_VERSION = '([^']+)';/);
  const swVerM = swJs.match(/const ASSET_VERSION = '([^']+)';/);
  assert.ok(coreVerM && swVerM, 'バージョン定数が存在すること');
  assert.equal(coreVerM[1], swVerM[1], 'CHOIR_APP_VERSION と ASSET_VERSION が一致すること');

  // 2. XSS 防御（#040, #041, #402）
  assert.match(appJs, /const safeCurUrl = typeof safeHttpUrl === 'function'/);
  assert.match(annualPlanJs, /\$\{esc\(ev\.name\)\}/);
  // openAdvisorRosterModal は v20.162 で廃止（db.members 連携化）
  assert.match(advisorDocsJs, /\$\{esc\(e\.grade\)\}-\$\{esc\(e\.class_no \|\| '\?'\)\}-\$\{esc\(e\.seat_no \|\| '\?'\)\}/);

  // 3. 機密保護・ログアウト後競合・承認RPC（#030, #031, #035, #039）
  assert.match(songsEventsJs, /m\.scope !== 'advisor_only' \|\| canSeeAdvisorMemo/);
  assert.match(songsEventsJs, /m\.scope !== 'personal' && m\.scope !== 'advisor_only'/);
  assert.match(songsEventsJs, /x\.scope !== 'personal' && x\.scope !== 'advisor_only'/);
  assert.match(songsEventsJs, /🔒 顧問のみ/);
  const advChecks = advisorDocsJs.match(/if \(!ensureAdvisorAccessForDocs\(\)\) return;/g) || [];
  assert.ok(advChecks.length >= 2, 'advisor_docs.js は await 後にも権限再確認すること');
  assert.match(todayPlansJs, /review_daily_plan_atomic/);
  assert.match(todayPlansJs, /review_exercise_atomic/);

  // 4. GAS Fail-Closed & +09:00 JST パース & outbox tag（#013, #034, #038, #397）
  assert.ok(!/if \(!expected\) return true;/.test(gasCal), 'verifyToken_ が Fail-Open でないこと');
  assert.match(gasCal, /Utilities\.computeDigest\(Utilities\.DigestAlgorithm\.SHA_256/);
  assert.match(gasCal, /T23:59:59\.999\+09:00/);
  assert.match(gasCal, /T00:00:00\.000\+09:00/);
  assert.match(gasCal, /choirlog_outbox_id/);
  assert.ok(!gasDrive.includes('pen-kanagawa'), 'drive_upload_gas.gs コメントから実在ドメインを除去');

  // 5. Seed / Baseline / マイグレーション（#136, #137, #028, #029, #030, #031, #094, #102, #250, #298, #300）
  assert.ok(!seedSql.includes('成岡') && !seedSql.includes('弥栄'), 'seed SQL が匿名化済であること');
  assert.ok(!baselineSql.includes("'choir2026'") && !baselineSql.includes("'advisor2026'"), 'baseline から平文合言葉が除去済であること');
  assert.match(baselineSql, /FUNCTION public\.is_advisor_or_external_staff\(\)/);
  for (const sym of [
    'has_advisor_only_subtasks',
    'merge_advisor_only_subtasks_on_date_sync',
    'review_exercise_atomic',
    'review_daily_plan_atomic',
    'update_absence_note_atomic',
    'guard_profiles_prevent_last_advisor_delete',
    'guard_memos_author_immutable',
    'app.choirlog_date_sync',
    'muse_requests_active_idem_uidx'
  ]) {
    assert.ok(p0Sql.includes(sym), `Phase 0 SQL に ${sym} が含まれること`);
  }
  assert.ok(!p0Sql.includes('hcqthvfcmbhyrhqacqwx.supabase.co'), 'push_on_notification_insert に本番URL直書きがないこと');
  assert.ok(!p0Sql.includes("stages::text LIKE '%'"), 'delete_song_atomic に LIKE 部分一致がないこと');

  // 6. Edge Functions & Nightly Batch（#013, #017, #018, #106, #139, #140, #244, #245, #246）
  assert.match(museApi, /GLOBAL_RATE_LIMIT_PER_MIN/);
  assert.match(museApi, /rollbackCompletedRequestToPending/);
  assert.match(museApi, /claim_expires_at\.is\.null/);
  assert.match(museApi, /EdgeRuntime/);
  assert.match(googleSync, /acquireSyncLock/);
  assert.match(googleSync, /lease_expires_at/);
  assert.match(driveUpload, /FORBIDDEN_CATEGORY/);
  assert.match(driveUpload, /UPLOAD_RATE_LIMIT_PER_MIN/);
  assert.match(sendPush, /PUSH_CONCURRENCY/);
  assert.match(sendPush, /timeout:\s*10000/);
  assert.match(nightly, /classify_posts:\$\{dateTag\}:/);
  assert.match(nightly, /consolidate_tasks:nightly:\$\{dateTag\}:/);
  assert.match(nightly, /status=in\.\(pending,processing,done\)/);

  // 7. GitHub Workflows permissions（#247）
  for (const wf of ['ci.yml', 'daily-consolidate.yml', 'keep_alive.yml', 'weekly-db-backup.yml']) {
    const txt = fs.readFileSync(path.join(ROOT, '.github/workflows', wf), 'utf8');
    assert.match(txt, /^permissions:/m, `${wf} に permissions が指定されていること`);
  }
});

test('v20.135: Phase 1 データ整合・楽観ロック・排他制御・権限/JST整合・SQL検証', () => {
  const coreJs = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
  const swJs = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  const tplJs = fs.readFileSync(path.join(ROOT, 'js/admin_task_templates.js'), 'utf8');
  const adminTasksJs = fs.readFileSync(path.join(ROOT, 'js/admin_tasks.js'), 'utf8');
  const concertJs = fs.readFileSync(path.join(ROOT, 'js/concert_sheet.js'), 'utf8');
  const eventsJs = fs.readFileSync(path.join(ROOT, 'js/events.js'), 'utf8');
  const eventRecordsJs = fs.readFileSync(path.join(ROOT, 'js/event_records.js'), 'utf8');
  const p1Sql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261231020000_v20_135_phase1_integrity_and_rpcs.sql'), 'utf8');
  const migReadme = fs.readFileSync(path.join(ROOT, 'supabase/migrations/README.md'), 'utf8');

  // 1. バージョン形式 & 旧版残存なし（現行版は v20.136 テストで厳密検証）
  assert.match(coreJs, /const CHOIR_APP_VERSION = '20\.\d+';/);
  assert.match(swJs, /const ASSET_VERSION = '20\.\d+';/);
  for (const [name, txt] of [['index.html', indexHtml], ['sw.js', swJs], ['js/core.js', coreJs], ['js/app.js', appJs]]) {
    assert.ok(!txt.includes('20.134'), `${name} に旧版 20.134 が残存しないこと`);
  }

  // 2. #005 テンプレキー重複解消が無限ループしないこと & #278 fail-closed
  const tplCtx = { window: {}, globalThis: {} };
  vm.runInNewContext(tplJs, tplCtx);
  const deduped = tplCtx.window.normalizeAdminTaskTemplatesConfig({
    version: 1,
    common_items: [],
    templates: [
      { key: 'a', group: 'event', label: 'A1', category: '定期演奏会', dateMode: 'event', items: [] },
      { key: 'a_3', group: 'event', label: 'A3', category: '定期演奏会', dateMode: 'event', items: [] },
      { key: 'a', group: 'event', label: 'A2', category: '定期演奏会', dateMode: 'event', items: [] }
    ]
  }, { includeAdvisorOnly: false });
  const keys = deduped.templates.map(t => t.key);
  assert.equal(new Set(keys).size, keys.length, '重複キーが一意に解消されること');
  const failClosedCfg = tplCtx.window.getEffectiveAdminTaskTemplatesConfig();
  assert.ok(!failClosedCfg.templates.some(t => t.advisor_only), 'isAdvisor未定義時はadvisor_onlyテンプレを返さないこと');

  // 3. #006 offset_days 保持 & #104 曲完全削除の顧問限定化 & #141 canEditExercise 部長/副部長許可 & #147 卒部生予定表削除禁止
  const songsEventsJs = fs.readFileSync(path.join(ROOT, 'js/songs_events.js'), 'utf8');
  assert.match(songsEventsJs, /\(existingSong && isAdvisor\(\)\)/);
  assert.ok(!songsEventsJs.includes('(existingSong && canEditPartPlan())'), '曲完全削除UIは顧問のみに限定されること');
  assert.match(adminTasksJs, /offset_days:\s*\(s\.offset_days !== undefined/);
  assert.match(coreJs, /function canEditExercise[\s\S]{0,180}isPresidentOrVice\(p\)/);
  assert.match(eventsJs, /function canDeleteEventScheduleFile[\s\S]{0,140}!isActiveMemberProfile\(\)/);

  // 4. #010 同期行 checks 保持・#011 action行/複数休憩保持・#292 氏名トークン完全一致
  assert.match(concertJs, /savedChecksBySlot/);
  assert.match(concertJs, /leadingActionsByPart/);
  assert.match(concertJs, /existingBreaks\[breakCursor\+\+\]/);
  assert.match(concertJs, /tokens\.some\(tk => tk\.replace\(\/\[\\s　\]\+\/g, ''\) === myNameNorm\)/);

  // 5. #036 JST日時フォーマット（0:30 JST が前日にならない & 日付のみに09:00が付かない）
  const erFnMatch = eventRecordsJs.match(/function formatIsoShortDateTime\(iso\) \{[\s\S]*?\n\}/);
  assert.ok(erFnMatch, 'formatIsoShortDateTime が存在すること');
  const erCtx = {
    formatShortDate: s => {
      const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (m && !/T\d{2}:\d{2}/.test(String(s))) return `${Number(m[2])}/${Number(m[3])}`;
      const d = new Date(new Date(s).getTime() + 9 * 3600000);
      return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
    }
  };
  vm.runInNewContext(erFnMatch[0], erCtx);
  assert.equal(erCtx.formatIsoShortDateTime('2026-08-15T15:30:00+00:00'), '8/16 00:30');
  assert.equal(erCtx.formatIsoShortDateTime('2026-08-16'), '8/16');

  // 6. #291 countAdminTaskUnits withinMonths 境界 & #399 UTCベース日付演算
  assert.match(adminTasksJs, /else if \(subs\.every\(s => s\.done\) && \(!cutoffISO \|\| isAdminTaskDueWithinCutoff\(t\.due_date, cutoffISO\)\)\) total \+= 1;/);
  assert.match(coreJs, /const iso = offsetDateISO\(i, baseClean\);/);
  assert.match(coreJs, /const iso = offsetDateISO\(offset, clean\);/);

  // 7. Phase 1 SQL マイグレーション整合 & README 記載
  for (const sym of [
    'guard_accounting_tx_category_integrity',
    'create_accounting_book_with_categories',
    'renumber_accounting_vouchers',
    'apply_muse_template_proposal_atomic',
    'calendar_sync_items_select_member',
    'ON DELETE SET NULL'
  ]) {
    assert.ok(p1Sql.includes(sym), `Phase 1 SQL に ${sym} が含まれること`);
  }
  assert.ok(migReadme.includes('20261231020000_v20_135_phase1_integrity_and_rpcs.sql'));
});

test('v20.136: Phase 2 PWA/SW一元化・Tailwind再ビルド・モーダル/履歴/safe-area基盤', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const swJs = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
  const css = fs.readFileSync(path.join(ROOT, 'css/tailwind.css'), 'utf8');
  const coreJs = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  const notifyJs = fs.readFileSync(path.join(ROOT, 'js/notify.js'), 'utf8');
  const tutorialJs = fs.readFileSync(path.join(ROOT, 'js/tutorial.js'), 'utf8');
  const memoTagsJs = fs.readFileSync(path.join(ROOT, 'js/memo_tags.js'), 'utf8');

  // 1. 版数一元化 & sync-version.mjs
  assert.ok(fs.existsSync(path.join(ROOT, 'scripts/sync-version.mjs')));
  const curVer = pkg.version.replace(/\.0$/, '');
  assert.ok(coreJs.includes(`const CHOIR_APP_VERSION = '${curVer}';`));
  assert.ok(swJs.includes(`const ASSET_VERSION = '${curVer}';`));
  assert.ok(appJs.includes(`'${curVer}'`));
  assert.ok(indexHtml.includes(`ChoirLog Web Application v${curVer}`));
  assert.ok(!indexHtml.includes('20.135') && !swJs.includes('20.135') && !coreJs.includes('20.135') && !appJs.includes('20.135'));

  // 2. manifest.webmanifest & sw.js 強化
  assert.equal(manifest.id, './');
  assert.ok(manifest.icons.every(i => i.purpose === 'any' || i.purpose === 'maskable'), 'purpose が any/maskable に分離されていること');
  assert.ok(manifest.icons.length >= 4);
  assert.ok(swJs.includes('Promise.all('), 'sw.js install は厳格 Promise.all であること');
  assert.ok(!swJs.includes('Promise.allSettled('), 'sw.js install に Promise.allSettled が残っていないこと');
  assert.ok(swJs.includes('./icons/icon-180.png') && swJs.includes('./icons/icon-512.png'));
  assert.ok(!swJs.includes('return undefined;'));
  assert.ok(swJs.includes('self.registration.scope') && swJs.includes('c.url.startsWith(scopeHref)'));

  // 3. index.html viewport / z-indexトークン / safe-area / scroll-lock
  assert.ok(indexHtml.includes('interactive-widget=resizes-content'));
  assert.ok(indexHtml.includes('--z-modal:') && indexHtml.includes('--z-confirm:') && indexHtml.includes('--z-toast:'));
  assert.ok(indexHtml.includes('body.choir-scroll-locked'));
  assert.ok(!indexHtml.includes('pb-safe-main'));
  assert.ok(indexHtml.includes('html.kb-open .dsb-page-savebar'));
  assert.ok(!indexHtml.includes('font-size: 13px;'));

  // 4. css/tailwind.css 再ビルド検証（未生成だったクラス群が実在すること）
  for (const needle of ['grid-cols-12', 'col-span-1', 'col-span-4', 'col-span-5', 'col-span-6', 'w-16', 'line-clamp-1', 'pb-3\\.5', 'min-h-\\[44px\\]', 'max-w-\\[160px\\]']) {
    assert.ok(css.includes(needle), `css/tailwind.css に ${needle} が生成されていること`);
  }

  // 5. core.js / app.js / notify.js / tutorial.js / memo_tags.js 基盤契約
  for (const sym of ['function lockBodyScroll(', 'function openSignedPdfModal(', 'async function handleAppResume(', 'ui.modalStack', 'ui._modalAutoDirty', 'function initViewportAndHeaderObservers(']) {
    assert.ok(coreJs.includes(sym), `js/core.js に ${sym} が含まれること`);
  }
  for (const sym of ['function closeAllOverlaysOnSignOut(', 'confirm-sheet-overlay', 'memo-editor-overlay', 'push-guide-modal', 'window.__choirSwRegistration?.waiting', '{ once: true }']) {
    assert.ok(appJs.includes(sym), `js/app.js に ${sym} が含まれること`);
  }
  assert.ok(notifyJs.includes('safeCssEscape'));
  assert.ok(notifyJs.includes('window.history.state || {}'));
  assert.ok(notifyJs.includes('ensureTabScriptsLoaded(page)'));
  assert.ok(tutorialJs.includes('try { dontShowAgain = localStorage.getItem(getWelcomeTutorialSeenKey())'));
  assert.ok(!tutorialJs.includes('localStorage.setItem(TUTORIAL_SEEN_KEY'));
  assert.ok(memoTagsJs.includes("wrap.id = 'memo-editor-overlay'"));
  assert.ok(memoTagsJs.includes('var(--vvh,92dvh)'));
});

test('v20.137: Phase 3 誤操作防止・44px/16px保護・320pxレスポンシブ・年度動的化・ネイティブconfirm/prompt撤廃', () => {
  const P = loadChoirPureContext();
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const coreJs = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
  const eventsJs = fs.readFileSync(path.join(ROOT, 'js/events.js'), 'utf8');
  const absenceJs = fs.readFileSync(path.join(ROOT, 'js/absence_advisor.js'), 'utf8');
  const concertJs = fs.readFileSync(path.join(ROOT, 'js/concert_sheet.js'), 'utf8');
  const advisorDocsJs = fs.readFileSync(path.join(ROOT, 'js/advisor_docs.js'), 'utf8');
  const annualPlanJs = fs.readFileSync(path.join(ROOT, 'js/annual_plan.js'), 'utf8');
  const accountingJs = fs.readFileSync(path.join(ROOT, 'js/accounting.js'), 'utf8');

  // 1. 版数一致同期（動的チェック）
  const curVer = pkg.version.replace(/\.0$/, '');
  assert.ok(coreJs.includes(`const CHOIR_APP_VERSION = '${curVer}';`));

  // 2. 年度別デフォルト期生算出 & ハードコード撤廃
  assert.deepEqual([...P.computeDefaultCohortsForFiscalYear(2026)], [7, 8, 9, 10]);
  assert.deepEqual([...P.computeDefaultCohortsForFiscalYear(2027)], [8, 9, 10, 11]);
  assert.ok(!/<option[^>]*>\s*(7|10)期生\s*<\/option>/.test(indexHtml), 'index.html に 7期生/10期生 固定 option が残っていないこと');
  assert.ok(!/\[.*2026,\s*2025.*\]/.test(advisorDocsJs), 'advisor_docs.js に [2026, 2025] ハードコードが残っていないこと');

  // 3. iOS 自動ズーム保護・44pxモーダル閉じる×・印刷時のA4スケール解除
  assert.ok(indexHtml.includes('@media (max-width: 767px), (hover: none) and (pointer: coarse)'));
  assert.ok(indexHtml.includes('2.75rem'));
  assert.ok(indexHtml.includes('[data-a4-scale-inner="1"]'));

  // 4. js/*.js 全体でネイティブ prompt() ゼロ、confirm() は同期契約の confirmLeaveDayScheduleBuilder のみ
  const jsFiles = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js'));
  for (const file of jsFiles) {
    const lines = fs.readFileSync(path.join(ROOT, 'js', file), 'utf8').split(/\r?\n/);
    lines.forEach((line, i) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
      assert.ok(!/\b(window\.)?prompt\(/.test(line), `${file}:${i + 1} にネイティブ prompt() が残っています`);
      if (/\b(window\.)?confirm\(/.test(line)) {
        assert.equal(file, 'event_schedule_builder.js', `${file}:${i + 1} にネイティブ confirm() が残っています`);
      }
    });
  }

  // 5. 主要 Phase 3 契約（下書き退避・部分DOM更新・A4縮小フィット・連動disabled）
  assert.ok(eventsJs.includes('choirlog_ev_draft_v1'), 'events.js が sessionStorage 下書き退避を使用');
  assert.ok(eventsJs.includes("ev-move-stg-sel option") || eventsJs.includes('ev-pick-target-btn'), 'events.js がステージ名変更で部分更新する');
  assert.ok(absenceJs.includes('abs-proxy-candidates'), 'absence_advisor.js が代理候補リストを部分更新する');
  assert.ok(concertJs.includes('csp-inc-prog') && concertJs.includes('csp-inc-actions'), 'concert_sheet.js が進行表チェック連動を持つ');
  assert.ok(concertJs.includes('bindResponsiveA4Preview'));
  assert.ok(annualPlanJs.includes('bindResponsiveA4Preview'));
  assert.ok(accountingJs.includes('bindResponsiveA4Preview'));
  assert.ok(advisorDocsJs.includes('bindResponsiveA4Preview'));
});

test('v20.138: Phase 4 視認性(WCAG AA)・a11y・ローディング/空状態・印刷CSS整理', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const twCfg = fs.readFileSync(path.join(ROOT, 'tailwind.config.js'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const coreJs = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  const notifyJs = fs.readFileSync(path.join(ROOT, 'js/notify.js'), 'utf8');
  const recordJs = fs.readFileSync(path.join(ROOT, 'js/record_diary.js'), 'utf8');
  const libraryJs = fs.readFileSync(path.join(ROOT, 'js/library.js'), 'utf8');
  const tasksJs = fs.readFileSync(path.join(ROOT, 'js/tasks.js'), 'utf8');
  const adminTasksJs = fs.readFileSync(path.join(ROOT, 'js/admin_tasks.js'), 'utf8');
  const eventsJs = fs.readFileSync(path.join(ROOT, 'js/events.js'), 'utf8');
  const builderJs = fs.readFileSync(path.join(ROOT, 'js/event_schedule_builder.js'), 'utf8');
  const concertJs = fs.readFileSync(path.join(ROOT, 'js/concert_sheet.js'), 'utf8');
  const absenceJs = fs.readFileSync(path.join(ROOT, 'js/absence_advisor.js'), 'utf8');
  const annualPlanJs = fs.readFileSync(path.join(ROOT, 'js/annual_plan.js'), 'utf8');
  const venuesJs = fs.readFileSync(path.join(ROOT, 'js/venues.js'), 'utf8');
  const songDbJs = fs.readFileSync(path.join(ROOT, 'js/song_database.js'), 'utf8');
  const accountingJs = fs.readFileSync(path.join(ROOT, 'js/accounting.js'), 'utf8');
  const advisorDocsJs = fs.readFileSync(path.join(ROOT, 'js/advisor_docs.js'), 'utf8');

  // 1. 版数同期（20.138以降）& brandカラー
  assert.match(pkg.version, /^20\.(13[89]|1[4-9]\d|[2-9]\d\d)\./);
  assert.ok(twCfg.includes("brand:") && twCfg.includes("#4f46e5"));

  // 2. index.html コントラスト・ARIA・reduced-motion・CSS変数・タイムアウト停止
  assert.ok(indexHtml.includes('--color-brand:'));
  assert.ok(indexHtml.includes('prefers-reduced-motion: reduce'));
  assert.ok(indexHtml.includes('id="drawer-overlay"') && indexHtml.includes('role="dialog" aria-modal="true" aria-label="メニュー"'));
  assert.ok(indexHtml.includes('aria-controls="drawer-overlay"'));
  assert.ok(indexHtml.includes('<nav aria-label="メインナビゲーション"'));
  assert.ok(indexHtml.includes('id="boot-error-banner" role="alert"'));
  assert.ok(indexHtml.includes('id="tab-signup-btn" class="py-2 rounded-xl text-xs font-extrabold text-slate-600"'));
  assert.ok(indexHtml.includes('id="activate-btn" class="w-full py-3 rounded-2xl bg-emerald-700'));
  assert.ok(indexHtml.includes('id="boot-status-badge"'));

  // 3. core.js / app.js / notify.js a11y・二重色解消・動的@page
  assert.ok(coreJs.includes('el.getClientRects().length > 0'));
  assert.ok(coreJs.includes('print-dynamic-page-style'));
  assert.ok(!coreJs.includes('el.style.backgroundColor = bgFallback'));
  assert.ok(coreJs.includes("days <= 7) return { text: `あと${days}日`, cls: 'bg-rose-600 text-white' }"));
  assert.ok(coreJs.includes("return { text: `あと${days}日`, cls: 'bg-indigo-600 text-white' }"));
  assert.ok(appJs.includes("aria-current', 'page'"));
  assert.ok(!appJs.includes("bar.style.backgroundColor = '#4338ca'"));
  assert.ok(notifyJs.includes('notifLoadedOnce') && notifyJs.includes('role="dialog" aria-modal="true"'));

  // 4. 各画面 a11y / sr-only / 入れ子解消 / キーボード対応 / ローディング・エラー表示
  assert.ok(recordJs.includes('id="rec-file-input" type="file" accept="audio/*,video/*" class="sr-only"'));
  assert.ok(recordJs.includes('arch-memo-open-btn') && recordJs.includes('diary-memo-open-btn'));
  assert.ok(libraryJs.includes('data-lib-cta="reset"') && libraryJs.includes('role="button" tabindex="0"'));
  assert.ok(tasksJs.includes('TK.unprocessed = -1') && tasksJs.includes('memoErrors'));
  assert.ok(adminTasksJs.includes('_atTplModalLoading'));
  assert.ok(eventsJs.includes('ev-schedule-file-inp') && eventsJs.includes('class="sr-only"'));
  assert.ok(builderJs.includes('function renderDaySchedulePrintCheckListHTML('));
  assert.ok(concertJs.includes('--cs-ink:'));
  assert.ok(absenceJs.includes('data-adv-int-badge='));
  assert.ok(annualPlanJs.includes('_loadingFiscalYearPromises'));
  assert.ok(!annualPlanJs.includes('data-edit-ap-month="${m}" role="button"'));
  assert.ok(!annualPlanJs.includes('color:#dc2626') && !annualPlanJs.includes('color:#2563eb'));
  assert.ok(venuesJs.includes('data-ven-select="${esc(v.id)}" role="button" tabindex="0"'));
  assert.ok(songDbJs.includes('data-rep-detail="${esc(it.id)}" role="button" tabindex="0"'));

  // 5. 会計・顧問事務のプレビューDOMからグローバル @page が分離されていること
  const accFnMatch = accountingJs.match(/function getAccountingPrintStylesHTML\(options = \{\}\) \{[\s\S]*?\n\}/);
  assert.ok(accFnMatch, 'getAccountingPrintStylesHTML が存在すること');
  const accCtx = { getAccountingPageRuleCSS: () => '@page { size: A4; }' };
  vm.runInNewContext(accFnMatch[0], accCtx);
  assert.ok(!accCtx.getAccountingPrintStylesHTML().includes('@page'), '会計プレビュー用スタイルに @page を直埋めしないこと');
  assert.ok(accCtx.getAccountingPrintStylesHTML({ includePageRule: true }).includes('@page'));
  assert.ok(accountingJs.includes('pageStyle: getAccountingPageRuleCSS()'));

  const advFnMatch = advisorDocsJs.match(/function getAdvisorDocPrintStylesHTML\(options = \{\}\) \{[\s\S]*?\n\}/);
  assert.ok(advFnMatch, 'getAdvisorDocPrintStylesHTML が存在すること');
  const advCtx = { getAdvisorDocPageRuleCSS: () => '@page { size: A4; }' };
  vm.runInNewContext(advFnMatch[0], advCtx);
  assert.ok(!advCtx.getAdvisorDocPrintStylesHTML().includes('@page'), '顧問事務プレビュー用スタイルに @page を直埋めしないこと');
  assert.ok(advCtx.getAdvisorDocPrintStylesHTML({ includePageRule: true }).includes('@page'));
  assert.ok(advisorDocsJs.includes('pageStyle: getAdvisorDocPageRuleCSS()'));
});

test('v20.139: Phase 5 長期スケール・性能最適化・設定外出し・デッドコード整理', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const coreJs = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  const notifyJs = fs.readFileSync(path.join(ROOT, 'js/notify.js'), 'utf8');
  const absenceJs = fs.readFileSync(path.join(ROOT, 'js/absence_advisor.js'), 'utf8');
  const recordJs = fs.readFileSync(path.join(ROOT, 'js/record_diary.js'), 'utf8');
  const libraryJs = fs.readFileSync(path.join(ROOT, 'js/library.js'), 'utf8');
  const tasksJs = fs.readFileSync(path.join(ROOT, 'js/tasks.js'), 'utf8');
  const adminTasksJs = fs.readFileSync(path.join(ROOT, 'js/admin_tasks.js'), 'utf8');
  const eventsJs = fs.readFileSync(path.join(ROOT, 'js/events.js'), 'utf8');
  const eventRecordsJs = fs.readFileSync(path.join(ROOT, 'js/event_records.js'), 'utf8');
  const songsEventsJs = fs.readFileSync(path.join(ROOT, 'js/songs_events.js'), 'utf8');
  const songDbJs = fs.readFileSync(path.join(ROOT, 'js/song_database.js'), 'utf8');
  const stageHistoryJs = fs.readFileSync(path.join(ROOT, 'js/stage_history.js'), 'utf8');
  const concertJs = fs.readFileSync(path.join(ROOT, 'js/concert_sheet.js'), 'utf8');
  const accountingJs = fs.readFileSync(path.join(ROOT, 'js/accounting.js'), 'utf8');
  const advisorDocsJs = fs.readFileSync(path.join(ROOT, 'js/advisor_docs.js'), 'utf8');
  const annualPlanJs = fs.readFileSync(path.join(ROOT, 'js/annual_plan.js'), 'utf8');
  const googleSyncTs = fs.readFileSync(path.join(ROOT, 'supabase/functions/google-sync/index.ts'), 'utf8');
  const gcalGas = fs.readFileSync(path.join(ROOT, 'docs/google_classroom_calendar_gas.gs'), 'utf8');

  // 1. 版数同期（20.139以降）
  assert.match(pkg.version, /^20\.(139|1[4-9]\d|[2-9]\d\d)\./);

  // 2. GPU/CSS軽量化（#383, #422）
  assert.ok(!indexHtml.includes('animation: fadeIn 0.16s ease-out forwards;'));
  assert.ok(indexHtml.includes('prefers-reduced-transparency: reduce'));
  const dsbStyleBlock = indexHtml.slice(indexHtml.indexOf('.dsb-sticky-top'), indexHtml.indexOf('html.kb-open .dsb-page-savebar'));
  assert.ok(!dsbStyleBlock.includes('backdrop-filter'), 'スティッキーバーに backdrop-filter を残さないこと');
  assert.ok(!indexHtml.includes('id="app-header" class="sticky top-0 z-30 bg-navy-900 lg:bg-white/95 lg:backdrop-blur'));
  assert.ok(!indexHtml.includes('<nav aria-label="メインナビゲーション" class="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur'));

  // 3. core.js 差分同期・キャッシュエラー通知・古い履歴ページング・日誌インデックスキャッシュ（#135, #281, #383）
  assert.ok(coreJs.includes('lastFullSyncAt: 0') && coreJs.includes('canIncremental') && coreJs.includes(".gte('updated_at', sinceIso)"));
  assert.ok(coreJs.includes("sb.from('advisor_internal_memos').select('*').order('updated_at', { ascending: false }).limit(300)"));
  assert.ok(coreJs.includes('function loadOlderArchiveMemosPage('));
  assert.ok(coreJs.includes('function getCachedEventDiaryIndex('));
  assert.ok(coreJs.includes("console.warn('[ChoirLog] saveStoredConfig failed'"));
  assert.ok(coreJs.includes("console.warn('[ChoirLog] writeRepertoireLocalCache failed'"));

  // 4. 名簿Map集計・デバウンス / 通知既読スクロール維持 / 各画面ページング（#271〜#274, #282〜#286, #384〜#386, #423）
  assert.ok(appJs.includes('memoCountByUid') && appJs.includes('taskCountByUid') && appJs.includes('rosterSearchComposing'));
  assert.ok(!notifyJs.includes('if (wrap.isConnected) openNotifPanel();'));
  assert.ok(absenceJs.includes('id="abs-show-more-btn"') && absenceJs.includes('id="adv-show-more-btn"'));
  assert.ok(recordJs.includes('memoAttCountMap') && recordJs.includes('id="arch-show-more-btn"') && recordJs.includes('id="arch-load-older-btn"'));
  assert.ok(!recordJs.includes('ui.voicesVisibleLimit = 9999;'));
  assert.ok(libraryJs.includes('id="lib-show-more-btn"'));
  assert.ok(tasksJs.includes('function tkGetApprovedIndex(') && tasksJs.includes('data-tk="showmore"'));
  assert.ok(!tasksJs.includes('style="scrollbar-width:none"'));
  assert.ok(adminTasksJs.includes('function getNormalizedAdminTasks(') && adminTasksJs.includes('function summarizeAdminTasks('));
  assert.ok(adminTasksJs.includes('dataset.ataskListDelegated') && adminTasksJs.includes('id="atask-show-more-btn"'));
  assert.ok(!adminTasksJs.includes('style="overflow-x:hidden"'));
  assert.ok(eventsJs.includes('getEventStagesWithSongs(ev, songsById)') && eventsJs.includes('getEventSongs(ev, songsById)'));
  assert.ok(stageHistoryJs.includes('id="sh-reset-filter-btn"') && stageHistoryJs.includes('sh-toggle-fy-btn'));
  assert.ok(!songDbJs.includes('ui.repVisibleLimit = 9999;'));

  // 5. デッドコード削除（#237, #393, #417）
  assert.ok(!eventRecordsJs.includes('function openCompSongModal(') && !eventRecordsJs.includes('[data-comp-song-add]'));
  assert.ok(!songsEventsJs.includes('.song-clear-memo-btn'));
  assert.ok(!libraryJs.includes(".querySelectorAll('.lib-tag-btn')"));
  assert.ok(!recordJs.includes(".querySelectorAll('.voices-ev-chip')") && !recordJs.includes(".querySelectorAll('.pin-memo-btn')") && !recordJs.includes(".querySelectorAll('.clear-memo-btn')"));
  const repBindMatch = songDbJs.match(/function bindRepertoireResultsEvents[\s\S]*?\n\}/);
  assert.ok(repBindMatch && !repBindMatch[0].includes('.rep-play-btn') && !repBindMatch[0].includes('.rep-adopt-btn') && !repBindMatch[0].includes('.rep-edit-btn'));

  // 6. 会計年度限定取得・差分更新・複数ブック謝礼取得・非同期A4計測（#287, #387, #388）
  assert.ok(accountingJs.includes('loadedYear: null') && accountingJs.includes('function upsertLocalAccountingTx(') && accountingJs.includes(".in('book_id', yearBookIds)"));
  assert.ok(advisorDocsJs.includes(".in('book_id', bookIds)") && advisorDocsJs.includes('skipReload: true'));
  assert.ok(advisorDocsJs.includes('adv-wareki-picker-wrap') && advisorDocsJs.includes('function buildAdvisorRosterFromMembers('));
  assert.equal(advisorDocsJs.includes('id="adv-roster-btn"'), false);
  assert.ok(concertJs.includes('async function paginateConcertSheetsToA4PagesAsync('));

  // 7. Google連携デフォルトの年度ハードコード除去（#296）
  assert.ok(!annualPlanJs.includes("'R.8年度 合唱部'") && !annualPlanJs.includes("'R.8年度　合唱部 2026'") && !annualPlanJs.includes('ChoirLogSync2026'));
  assert.ok(!googleSyncTs.includes('"R.8年度 合唱部"') && !googleSyncTs.includes('"R.8年度　合唱部 2026"') && !googleSyncTs.includes('|| "2026"'));
  assert.ok(!gcalGas.includes("'R.8年度 合唱部'") && !gcalGas.includes("'R.8年度　合唱部 2026'"));

  // 8. 前年同時期サジェスト正規化 & 大規模ダミーデータ性能チェック（#404, #273）
  const normFnMatch = adminTasksJs.match(/function normalizeSeasonalTaskKey\(title\) \{[\s\S]*?\n\}/);
  const sumFnMatch = adminTasksJs.match(/function summarizeAdminTasks\(allTasks, myUid, includePendingVerify\) \{[\s\S]*?\n\}/);
  assert.ok(normFnMatch && sumFnMatch);
  const atCtx = {
    isUserAssignedToAdminTask: (t, uid) => Array.isArray(t.assignee_ids) && t.assignee_ids.includes(uid),
    isUserAssignedToSubtask: (t, st, uid) => Array.isArray(st.assignee_ids) && st.assignee_ids.includes(uid)
  };
  vm.runInNewContext(`${normFnMatch[0]}\n${sumFnMatch[0]}`, atCtx);
  assert.equal(atCtx.normalizeSeasonalTaskKey('第15回定期演奏会 準備'), atCtx.normalizeSeasonalTaskKey('第16回定期演奏会 準備'));
  assert.equal(atCtx.normalizeSeasonalTaskKey('2025年度 合宿'), atCtx.normalizeSeasonalTaskKey('2026年度 合宿'));
  assert.equal(atCtx.normalizeSeasonalTaskKey('R.8年度 保護者総会'), atCtx.normalizeSeasonalTaskKey('R.9年度 保護者総会'));

  const dummyTasks = Array.from({ length: 300 }, (_, i) => ({
    id: `t_${i}`,
    title: `第${10 + (i % 5)}回 テストタスク ${i}`,
    category: `cat_${i % 6}`,
    fiscal_year: 2024 + (i % 3),
    status: i % 3 === 0 ? 'done' : 'open',
    assignee_ids: ['u1'],
    subtasks: Array.from({ length: 5 }, (_, j) => ({
      id: `s_${i}_${j}`,
      done: j % 2 === 0,
      assignee_ids: ['u1'],
      require_submission: j === 0,
      submitted_at: j === 0 && j % 2 === 0 ? '2026-05-01T00:00:00Z' : ''
    }))
  }));
  const t0 = performance.now();
  const s = atCtx.summarizeAdminTasks(dummyTasks, 'u1', true);
  const elapsedMs = performance.now() - t0;
  assert.ok(s.openUnitCount > 0 && s.pastUnitCount > 0 && s.categories.length === 6);
  assert.ok(elapsedMs < 200, `summarizeAdminTasks(300 tasks x 5 subs) took ${elapsedMs.toFixed(1)}ms`);
});

test('v20.141 保護者総会資料（計算・年度送り・HTML出力・XSS防御・DB制約・非顧問隔離）', () => {
  // 1. 和暦年度表記・差額△表記
  assert.equal(Pure.toReiwaYearLabel(2026), '令和8年度');
  assert.equal(Pure.toReiwaYearLabel(2019), '令和元年度');
  assert.equal(Pure.toReiwaYearLabel(2018), '2018年度');
  assert.equal(Pure.formatDiffTriangle(1200), '1,200');
  assert.equal(Pure.formatDiffTriangle(-51380), '△ 51,380');
  assert.equal(Pure.formatDiffTriangle(0), '0');

  // 2. 決算報告の合計・小計・次年度繰越金・差額計算
  const st = {
    prevCarryoverBudget: 100000, prevCarryoverActual: 100000,
    feeIncomeBudget: 200000, feeIncomeActual: 180000,
    miscIncomeBudget: 0, miscIncomeActual: 25000,
    studentCouncilBudget: 0, studentCouncilActual: 50000,
    parentActivityBudget: 40000,
    parentActivityItems: [
      { label: 'お菓子代', amount: 15000, note: '' },
      { label: 'お花代', amount: 5000, note: '' }
    ],
    schoolActivityBudget: 200000,
    schoolActivityItems: [
      { label: '会場費', amount: 120000, note: '' },
      { label: '楽譜費', amount: 30000, note: '' }
    ],
    reserveBudget: 60000, reserveActual: 0
  };
  const stCalc = Pure.computeParentAssemblySettlement(st);
  assert.equal(stCalc.incomeBudgetTotal, 300000);
  assert.equal(stCalc.incomeActualTotal, 355000);
  assert.equal(stCalc.incomeDiff, -55000);
  assert.equal(stCalc.parentActivityActual, 20000);
  assert.equal(stCalc.schoolActivityActual, 150000);
  assert.equal(stCalc.expenseBudgetTotal, 300000);
  assert.equal(stCalc.expenseActualTotal, 170000);
  assert.equal(stCalc.expenseDiff, 130000);
  assert.equal(stCalc.carryOverToNext, 185000);

  // 3. 予算案の学年別会費・備考自動生成・推奨予備費計算
  const bCalc = Pure.computeParentAssemblyBudget({
    carryover: 185000,
    gradeFees: [
      { label: '1年次生', unitPrice: 12000, count: 10 },
      { label: '2年次生', unitPrice: 12000, count: 5 },
      { label: '3年次生', unitPrice: 3000, count: 8 }
    ],
    extraIncomeItems: [{ label: '寄付', amount: 1000, note: '' }],
    expenseItems: [
      { label: '保護者活動費', amount: 30000, note: '' },
      { label: '学校活動費', amount: 250000, note: '' },
      { label: '予備費', amount: 0, note: '', isReserve: true }
    ]
  });
  assert.equal(bCalc.feeTotal, 204000);
  assert.equal(bCalc.incomeTotal, 390000);
  assert.equal(bCalc.nonReserveExpenseTotal, 280000);
  assert.equal(bCalc.recommendedReserve, 110000);
  assert.equal(bCalc.balance, 110000);
  assert.deepEqual([...bCalc.feeNoteLines], [
    '1年次生：12,000円×10名',
    '2年次生：12,000円×5名',
    '3年次生：3,000円×8名'
  ]);

  // 4. 学校活動費まとめ＆予算比較（null 相殺行除外）
  const shCalc = Pure.computeSchoolActivityComparison({
    incomeItems: [
      { label: '保護者会費', prevActual: 400000, nextBudget: 300000 },
      { label: '雑収入', prevActual: 50000, nextBudget: null },
      { label: '生徒会費より', prevActual: 100000, nextBudget: 120000 }
    ],
    expenseItems: [
      { label: '会場費', prevActual: 300000, nextBudget: 150000 },
      { label: '雑費', prevActual: 50000, nextBudget: 0 }
    ]
  });
  assert.equal(shCalc.prevIncomeTotal, 550000);
  assert.equal(shCalc.nextIncomeTotal, 420000);
  assert.equal(shCalc.prevExpenseTotal, 350000);
  assert.equal(shCalc.nextExpenseTotal, 150000);
  assert.equal(shCalc.prevBalance, 200000);
  assert.equal(shCalc.nextBalance, 270000);

  // 5. 名簿からの学年別人数集計
  const gCounts = Pure.computeRosterGradeCounts([
    { grade: 1, member_group: 'member', is_active: true },
    { grade: 1, member_group: 'member', is_active: true },
    { grade: 2, member_group: 'member', is_active: true },
    { grade: 3, member_group: 'member', is_active: false },
    { grade: 3, member_group: 'helper', is_active: true }
  ]);
  assert.deepEqual({ ...gCounts }, { 1: 2, 2: 1, 3: 0 });

  // 6. 年度送り（前年度計画→当年度報告コピー、会則継承、役員氏名・実績金額リセット）
  const prevDraft = Pure.createDefaultParentAssemblyDraft(2025, { school_name: 'テスト高校', club_name: '合唱部' });
  prevDraft.activityPlan = [{ eraLabel: '令和7年', monthText: '6月', content: '総会実施テスト' }];
  prevDraft.officers = [{ role: '代表', parentName: '仮保護者', studentGrade: '2年', studentName: '仮生徒' }];
  prevDraft.settlement.feeIncomeActual = 123456;
  prevDraft.bylawsText = '独自会則 {{SCHOOL_NAME}} {{CLUB_NAME}}';
  const nextDraft = Pure.rolloverParentAssemblyDraft(prevDraft, 2026, { school_name: 'テスト高校', club_name: '合唱部' });
  assert.equal(nextDraft.fiscalYear, 2026);
  assert.equal(nextDraft.activityReport[0].content, '総会実施テスト');
  assert.equal(nextDraft.officers[0].parentName, '');
  assert.equal(nextDraft.officers[0].studentName, '');
  assert.equal(nextDraft.settlement.feeIncomeActual, 0);
  assert.equal(nextDraft.bylawsText, '独自会則 {{SCHOOL_NAME}} {{CLUB_NAME}}');

  // 7. HTML出力・セクションOFF除外・XSS無害化・プレースホルダー置換
  nextDraft.schoolName = 'テスト高校<script>alert(1)</script>';
  nextDraft.meetingTitle = '定期総会<img src=x onerror=alert(1)>';
  const fullHtml = Pure.buildParentAssemblyHTML(nextDraft, { school_name: 'テスト高校', club_name: '合唱部' });
  assert.ok(!fullHtml.includes('<script>alert(1)</script>'), 'XSS scriptタグがエスケープされていること');
  assert.ok(!fullHtml.includes('<img src=x onerror=alert(1)>'), 'XSS imgタグがエスケープされていること');
  assert.ok(fullHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(fullHtml.includes('令和8年度'));
  assert.ok(fullHtml.includes('学校活動費まとめ'));
  assert.ok(fullHtml.includes('独自会則 テスト高校&lt;script&gt;alert(1)&lt;/script&gt; 合唱部'));
  assert.ok(!fullHtml.includes('{{SCHOOL_NAME}}') && !fullHtml.includes('{{CLUB_NAME}}'));

  nextDraft.sections.bylaws = false;
  nextDraft.sections.schoolActivitySheet = false;
  const partialHtml = Pure.buildParentAssemblyHTML(nextDraft, { school_name: 'テスト高校', club_name: '合唱部' });
  assert.ok(!partialHtml.includes('独自会則'));
  assert.ok(!partialHtml.includes('学校活動費まとめ'));

  // 8. 会計スナップショット取込
  const dummyDraft = Pure.createDefaultParentAssemblyDraft(2026, {});
  Pure.applyAccountingSnapshotsToAssemblyDraft(
    dummyDraft,
    {
      summary: { carryover: 50000 },
      breakdown: {
        income: [
          { name: '学校活動費（保護者会費）', amount: 300000 },
          { name: '雑収入', amount: 20000 },
          { name: '生徒会費等補助', amount: 80000 }
        ],
        expense: [
          { name: '楽譜費', amount: 90000, note: '課題曲' }
        ]
      }
    },
    {
      breakdown: {
        income: [{ name: '学校活動費（保護者会費）', budget: 280000 }],
        expense: [{ name: '楽譜費', budget: 100000, note: '予算' }]
      }
    }
  );
  assert.equal(dummyDraft.settlement.prevCarryoverActual, 50000);
  assert.equal(dummyDraft.settlement.feeIncomeActual, 300000);
  assert.equal(dummyDraft.settlement.schoolActivityItems.find(x => x.label === '楽譜費').amount, 90000);
  assert.equal(dummyDraft.schoolActivitySheet.expenseItems.find(x => x.label === '楽譜費').nextBudget, 100000);
  assert.equal(dummyDraft.budget.carryover, 360000);

  // 9. マイグレーションSQL・配線・個人情報非混入チェック
  const paCode = fs.readFileSync(path.join(ROOT, 'js/parent_assembly.js'), 'utf8');
  const advCode = fs.readFileSync(path.join(ROOT, 'js/advisor_docs.js'), 'utf8');
  const appCode = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  const swCode = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const migCode = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261231030000_v20_141_parent_assembly_doc_type.sql'), 'utf8');

  assert.ok(migCode.includes("'parent_assembly'"));
  assert.ok(migCode.includes("NOTIFY pgrst, 'reload schema';"));
  assert.ok(appCode.includes("advisorDocs: ['js/accounting.js', 'js/advisor_docs.js', 'js/parent_assembly.js']"));
  assert.ok(swCode.includes("'parent_assembly.js'"));
  assert.ok(advCode.includes("id: 'assembly'") && advCode.includes('renderParentAssemblySubTab') && advCode.includes('bindParentAssemblySubTab'));
  assert.ok(!/\b(?:alert|confirm|prompt)\s*\(/.test(paCode), 'ネイティブダイアログ不使用');
  assert.ok(!/\[.*2026,\s*2025.*\]/.test(paCode), '固定年度配列なし');
  // 個人情報（実在学校名・携帯電話番号・初期氏名の非混入）を汎用パターンでチェック
  assert.ok(!/0[789]0[-(\s]?\d{4}[-)\s]?\d{4}/.test(paCode), 'js/parent_assembly.js に携帯電話番号を含めないこと');
  assert.ok(!/(?:県立|市立|都立|府立|道立)(?![^\s<"'`{}]*[〇○])[^\s<"'`{}]{1,10}(?:高校|高等学校)/.test(paCode), 'js/parent_assembly.js に実在校名を含めないこと');
  assert.ok(paCode.includes('{{SCHOOL_NAME}}') && paCode.includes('{{CLUB_NAME}}'), '学校名・部名プレースホルダーを使用すること');
  const defPa = Pure.createDefaultParentAssemblyDraft(2026, {});
  assert.equal(defPa.schoolName, '');
  assert.equal(defPa.settlement.treasurerName, '');
  assert.equal(defPa.settlement.auditorName, '');
  assert.ok(defPa.officers.every(o => o.parentName === '' && o.studentName === ''));
});

test('v20.142: 保護者総会資料 点検修正一式（会計取込・年度送り・同期・UI・副作用除去・未保存保護）', () => {
  const Pure = loadChoirPureContext();

  // 1. 出力対象チェックの双方向正規化
  const normFromLegacyOff = Pure.normalizeParentAssemblyDraft(
    { includeSchoolActivitySheet: false, includeBylaws: false },
    2026,
    {}
  );
  assert.equal(normFromLegacyOff.sections.schoolActivitySheet, false);
  assert.equal(normFromLegacyOff.includeSchoolActivitySheet, false);
  assert.equal(normFromLegacyOff.sections.bylaws, false);
  assert.equal(normFromLegacyOff.includeBylaws, false);

  const normFromSecOff = Pure.normalizeParentAssemblyDraft(
    { sections: { schoolActivitySheet: false, bylaws: false }, includeSchoolActivitySheet: true, includeBylaws: true },
    2026,
    {}
  );
  assert.equal(normFromSecOff.includeSchoolActivitySheet, false);
  assert.equal(normFromSecOff.includeBylaws, false);

  // 2. 会計スナップショット取込：0円反映・予算額取込・重複マッチ防止・保護者活動費未入力時の繰越誤上書き防止
  const d1 = Pure.createDefaultParentAssemblyDraft(2026, {});
  d1.settlement.feeIncomeActual = 99999;
  d1.settlement.prevCarryoverActual = 88888;
  d1.budget.carryover = 55000;
  d1.settlement.parentActivityItems = [{ label: 'お菓子代', amount: 0, note: '' }];
  Pure.applyAccountingSnapshotsToAssemblyDraft(
    d1,
    {
      summary: { carryover: 0 },
      breakdown: {
        income: [
          { name: '学校活動費（保護者会費）', amount: 0, budget: 250000 },
          { name: '雑収入', amount: 0, budget: 10000 },
          { name: '生徒会費等補助', amount: 50000, budget: 50000 }
        ],
        expense: [
          { id: 'e1', name: '楽譜費', amount: 30000, budget: 40000 },
          { id: 'e2', name: '謝礼', amount: 0, budget: 20000 }
        ]
      }
    },
    {
      breakdown: {
        income: [{ name: '学校活動費（保護者会費）', budget: 0 }],
        expense: [{ id: 'ce1', name: '楽譜費', budget: 0 }]
      }
    }
  );
  assert.equal(d1.settlement.prevCarryoverActual, 0, '繰越金0円でも上書き反映されること');
  assert.equal(d1.settlement.feeIncomeActual, 0, '収入0円でも上書き反映されること');
  assert.equal(d1.settlement.feeIncomeBudget, 250000, '収入予算額が反映されること');
  assert.equal(d1.settlement.schoolActivityBudget, 60000, '学校活動費の予算額合計が反映されること');
  assert.equal(d1.settlement.schoolActivityItems.find(x => x.label === '謝礼').amount, 0);
  assert.equal(d1.schoolActivitySheet.incomeItems[0].nextBudget, 0, '当年度予算0円も反映されること');
  assert.equal(d1.schoolActivitySheet.expenseItems.find(x => x.label === '楽譜費').nextBudget, 0);
  assert.equal(d1.budget.carryover, 55000, '保護者活動費0かつ既存繰越非0の時は誤上書きしないこと');

  // 保護者活動費入力済みなら自動反映されること
  d1.settlement.parentActivityItems = [{ label: 'お菓子代', amount: 5000, note: '' }];
  Pure.applyAccountingSnapshotsToAssemblyDraft(
    d1,
    { summary: { carryover: 10000 }, breakdown: { income: [], expense: [] } },
    null
  );
  assert.equal(d1.budget.carryover, 25000);

  // 3. 年度送り：支出側相殺(null)・決算内訳構成の継承
  const prev = Pure.createDefaultParentAssemblyDraft(2025, {});
  prev.settlement.parentActivityItems = [{ label: 'カスタム保護者費', amount: 12000, note: '備考A' }];
  prev.settlement.schoolActivityItems = [{ label: 'カスタム学校費', amount: 34000, note: '備考B' }];
  prev.schoolActivitySheet.expenseItems = [{ label: '相殺支出', prevActual: 1000, prevNote: 'p', nextBudget: null, nextNote: '相殺' }];
  const rolled = Pure.rolloverParentAssemblyDraft(prev, 2026, {});
  assert.equal(rolled.settlement.parentActivityItems[0].label, 'カスタム保護者費');
  assert.equal(rolled.settlement.parentActivityItems[0].amount, 0);
  assert.equal(rolled.settlement.parentActivityItems[0].note, '備考A');
  assert.equal(rolled.settlement.schoolActivityItems[0].label, 'カスタム学校費');
  assert.equal(rolled.settlement.schoolActivityItems[0].amount, 0);
  assert.equal(rolled.schoolActivitySheet.expenseItems[0].nextBudget, null, '支出側の相殺(null)も継承されること');

  // 4. HTML出力：役員空括弧抑止・表記統一・コンパクト決算クラス
  const hDraft = Pure.createDefaultParentAssemblyDraft(2026, { school_name: 'サンプル高校', club_name: '合唱部' });
  hDraft.officers = [
    { role: '代表', parentName: '甲', studentGrade: '', studentName: '' },
    { role: '副代表', parentName: '乙', studentGrade: '2年', studentName: '' },
    { role: '会計', parentName: '丙', studentGrade: '2年', studentName: '丁' }
  ];
  const html = Pure.buildParentAssemblyHTML(hDraft, { school_name: 'サンプル高校', club_name: '合唱部' });
  assert.ok(!html.includes('<div>（　）</div>'), '両方空の役員行は空括弧を出さないこと');
  assert.ok(html.includes('<div>（2年）</div>'), '片方のみの役員行は余分な全角空白なし括弧');
  assert.ok(html.includes('<div>（2年　丁）</div>'));
  assert.ok(html.includes('Ⅱ　自己紹介等'));
  assert.ok(html.includes('議事（1）') && html.includes('議事（2）') && html.includes('議事（3）'));
  assert.ok(html.includes('pa-page-compact'));

  // 5. ソース配線チェック
  const accCode = fs.readFileSync(path.join(ROOT, 'js/accounting.js'), 'utf8');
  const advCode = fs.readFileSync(path.join(ROOT, 'js/advisor_docs.js'), 'utf8');
  const paCode = fs.readFileSync(path.join(ROOT, 'js/parent_assembly.js'), 'utf8');

  const snapFnMatch = accCode.match(/window\.getAccountingSnapshotForAdvisorDocs\s*=\s*async[\s\S]*?\n\s*\};/);
  assert.ok(snapFnMatch && !snapFnMatch[0].includes('loadAccountingData('), '会計スナップショット取得はACC_STATEを書き換えないこと');
  assert.ok(advCode.includes('assemblyDirty: false') && advCode.includes('destroyParentAssemblyPreview'));
  assert.ok(paCode.includes('_paPreviewCtrl.refresh') && paCode.includes('destroyParentAssemblyPreview'));
  assert.ok(paCode.includes('pa-attached-label') && paCode.includes('data-field="${noteField}"') && paCode.includes("'parentActivityNote'") && paCode.includes('data-field="auditText"'));
  assert.ok(paCode.includes('pa-b-exinc-add') && paCode.includes('pa-b-grade-add') && paCode.includes('pa-b-bal-val'));
  assert.ok(paCode.includes('0xFEE0') && paCode.includes('total === 0'));
  assert.ok(paCode.includes('ADV_STATE.assemblyDirty'));
});

test('v20.143: 大会・行事テンプレート＆年度変数パック（Nコン/コーラルフェスト/RLS/非顧問遮断/個人情報非混入）', () => {
  const tplJs = fs.readFileSync(path.join(ROOT, 'js/admin_task_templates.js'), 'utf8');
  const eopJs = fs.readFileSync(path.join(ROOT, 'js/event_ops_pack.js'), 'utf8');
  const adminJs = fs.readFileSync(path.join(ROOT, 'js/admin_tasks.js'), 'utf8');
  const migSql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261231040000_v20_143_event_ops_templates.sql'), 'utf8');
  const swJs = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  const coreJs = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
  const eventsJs = fs.readFileSync(path.join(ROOT, 'js/events.js'), 'utf8');

  const ctxObj = {
    window: {},
    globalThis: {},
    console,
    Date,
    Math,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    RegExp,
    isFinite,
    isNaN,
    parseInt,
    parseFloat
  };
  ctxObj.window = ctxObj;
  ctxObj.globalThis = ctxObj;
  vm.runInNewContext(tplJs, ctxObj, { filename: 'js/admin_task_templates.js' });
  vm.runInNewContext(eopJs, ctxObj, { filename: 'js/event_ops_pack.js' });

  const eop = ctxObj.ChoirPure;

  // 1. Nコン12分刻み進行公式（実例：演奏順4番 → 受付13:02 / 集合13:12 開会式中 / リハ13:19〜13:31 / 本番13:41〜13:53）
  const s1 = eop.computeNconScheduleFromOrder(1);
  assert.equal(s1.receptionTime, '12:26');
  assert.equal(s1.moveTimingLabel, '一般開場中');
  const s4 = eop.computeNconScheduleFromOrder(4);
  assert.equal(s4.receptionTime, '13:02');
  assert.equal(s4.assemblyTime, '13:12');
  assert.equal(s4.moveTimingLabel, '開会式中');
  assert.equal(s4.rehearsalStart, '13:19');
  assert.equal(s4.rehearsalEnd, '13:31');
  assert.equal(s4.stageStart, '13:41');
  assert.equal(s4.stageEnd, '13:53');
  const s8 = eop.computeNconScheduleFromOrder(8);
  assert.equal(s8.moveTimingLabel, '4番 終了後');
  const s9 = eop.computeNconScheduleFromOrder(9);
  assert.equal(s9.receptionTime, '14:21');
  assert.equal(s9.moveTimingLabel, '7番 終了後');
  const s10 = eop.computeNconScheduleFromOrder(10);
  assert.equal(s10.moveTimingLabel, '休憩中');
  const s12 = eop.computeNconScheduleFromOrder(12);
  assert.equal(s12.moveTimingLabel, '休憩終了時');
  const s16 = eop.computeNconScheduleFromOrder(16);
  assert.equal(s16.moveTimingLabel, '12番 終了後');

  const customRec = eop.computeNconScheduleFromReception('13:30');
  assert.equal(customRec.assemblyTime, '13:40');
  assert.equal(customRec.rehearsalStart, '13:47');
  assert.equal(customRec.stageStart, '14:09');
  const dsRows = eop.buildNconDayScheduleRows(s4);
  assert.ok(dsRows.length >= 10);
  assert.ok(dsRows.some(r => r.time === '13:02' && r.label.includes('別紙2')));

  // 2. 自由曲コンプライアンス＆動的タスク注入
  assert.equal(eop.evaluateNconCompliance({ free_duration: '4:44' }).durationStatus, 'ok');
  assert.equal(eop.evaluateNconCompliance({ free_duration: '4:50' }).durationStatus, 'warn');
  assert.equal(eop.evaluateNconCompliance({ free_duration: '5:01' }).durationStatus, 'error');
  const dynComp = eop.evaluateNconCompliance({ free_duration: '4:30', arrangement_modified: true, uses_copies: true });
  assert.equal(dynComp.requiredDynamicTasks.length, 2);
  assert.ok(dynComp.requiredDynamicTasks.every(t => t.advisor_only === true));

  // 3. 別紙2バリデーション・予選→本選複製・XSSエスケープ印刷HTML
  assert.equal(eop.validateAnnex2Roster({ comp_singers: 30, exit_count: 5, join_count: 3, free_singers: 28 }).ok, true);
  assert.equal(eop.validateAnnex2Roster({ comp_singers: 41, exit_count: 0, join_count: 0, free_singers: 41 }).ok, false);
  assert.equal(eop.validateAnnex2Roster({ comp_singers: 30, exit_count: 16, join_count: 16, free_singers: 30 }).ok, false);
  assert.equal(eop.validateAnnex2Roster({ comp_singers: 30, exit_count: 2, join_count: 2, free_singers: 29 }).ok, false);
  const duped = eop.duplicateAnnex2PrelimToFinal({ prelim: { order_num: '4', comp_singers: 22, exit_count: 0, join_count: 0, free_singers: 22 } });
  assert.equal(duped.final.division_label, '高等学校の部 本選');
  assert.equal(duped.final.order_num, '');
  assert.equal(duped.final.comp_singers, 22);
  const printHtml = eop.renderAnnex2PrintHTML({ name: 'Nコン', date: '2027-07-27' }, { stage_roster_data: duped }, '<script>alert(1)</script>高校', 'prelim');
  assert.ok(!printHtml.includes('<script>'));
  assert.ok(printHtml.includes('&lt;script&gt;'));

  // 4. コーラルフェスト 聴講券集計＆会場デフォルトメモ
  const cfSum = eop.computeCoralFestTicketSummary({
    tiers: [
      { key: 'adult', label: '保護者', unit_price: 1000, count: 12 },
      { key: 'student', label: '中高生', unit_price: 500, count: 3 },
      { key: 'elem', label: '小学生', unit_price: 0, count: 2 },
      { key: 'pre', label: '未就学児', unit_price: 0, count: 1 }
    ],
    already_paid_yen: 15000
  });
  assert.equal(cfSum.totalTickets, 18);
  assert.equal(cfSum.totalCollectionYen, 13500);
  assert.equal(cfSum.diffYen, 1500);
  assert.equal(cfSum.needsRefund, true);
  assert.ok(eop.CORAL_FEST_DEFAULT_VENUE_MEMO.includes('清泉女学院講堂'));
  assert.ok(eop.CORAL_FEST_DEFAULT_VENUE_MEMO.includes('上履き'));

  // 5. 顧問勤務時間クランプ（通常日は 08:55 未満を 09:00 に丸める／当日は保持）
  assert.equal(eop.clampAdvisorDueTime('07:30', false), '09:00');
  assert.equal(eop.clampAdvisorDueTime('', false), '09:00');
  assert.equal(eop.clampAdvisorDueTime('07:30', true), '07:30');
  assert.equal(ctxObj.normalizeTemplateDueTime('08:00', { isEventDay: false }), '09:00');
  assert.equal(ctxObj.normalizeTemplateDueTime('08:00', { isEventDay: true }), '08:00');

  // 6. テンプレートの非顧問遮断（advisor_only項目 & accounting_meta が返却されないこと）
  const advItems = ctxObj.buildAdminTaskTemplateItems('ncon_kanagawa_prelim', '2027-07-27', { includeAdvisorOnly: true });
  const stuItems = ctxObj.buildAdminTaskTemplateItems('ncon_kanagawa_prelim', '2027-07-27', { includeAdvisorOnly: false });
  assert.ok(advItems.some(it => it.advisor_only === true));
  assert.ok(advItems.some(it => it.accounting_meta !== null));
  assert.ok(stuItems.length > 0 && stuItems.length < advItems.length);
  assert.ok(stuItems.every(it => it.advisor_only === false && it.accounting_meta === null));
  const cfAdvItems = ctxObj.buildAdminTaskTemplateItems('kanagawa_coral_fest', '2027-12-19', { includeAdvisorOnly: true });
  assert.ok(cfAdvItems.some(it => it.offset_days === -105));
  assert.ok(cfAdvItems.some(it => it.offset_days === -23));
  assert.ok(ctxObj.buildAdminTaskTemplateItems('ncon_kanagawa_final', '2027-07-30', { includeAdvisorOnly: true }).length === 4);
  assert.ok(ctxObj.buildAdminTaskTemplateItems('ncon_kanto_block', '2027-09-05', { includeAdvisorOnly: true }).length === 6);

  // 7. DBマイグレーション・配線・セキュリティチェック
  for (const sym of [
    'CREATE TABLE IF NOT EXISTS public.event_operation_packs',
    'CREATE TABLE IF NOT EXISTS public.event_advisor_secrets',
    'public.is_advisor()',
    "elem - 'accounting_meta'",
    "NOTIFY pgrst, 'reload schema';"
  ]) {
    assert.ok(migSql.includes(sym), `v20.143 SQL に ${sym} が含まれること`);
  }
  assert.ok(swJs.includes("'event_ops_pack.js'"));
  assert.ok(appJs.includes("'js/event_ops_pack.js'"));
  assert.ok(coreJs.includes("group === 'eventOps'"));
  assert.ok(eventsJs.includes('renderEventOpsSummaryBarHTML') && eventsJs.includes('bindEventOpsActions'));
  assert.ok(adminJs.includes('injectDynamicAdminSubtasksForEvent') && adminJs.includes('updateEventAccountingSubtaskAmount'));

  // 8. 個人情報・ネイティブダイアログ非混入チェック
  for (const [name, src] of [['js/event_ops_pack.js', eopJs], ['js/admin_task_templates.js', tplJs], ['v20.143.sql', migSql]]) {
    assert.ok(!/0[789]0[-(\s]?\d{4}[-)\s]?\d{4}/.test(src), `${name} に携帯電話番号を含めないこと`);
    assert.ok(!/(?:県立|市立|都立|府立|道立)(?![^\s<"'`{}]*[〇○])[^\s<"'`{}]{1,10}(?:高校|高等学校)/.test(src), `${name} に実在校名を含めないこと`);
    if (name.endsWith('.js')) {
      assert.ok(!/\b(?:alert|confirm|prompt)\s*\(/.test(src), `${name} にネイティブダイアログを含めないこと`);
    }
  }
});

test('v20.144: 高文連合唱（業務テンプレ＆大会記録連携）＋部活動体験（8月末・10月末 広報強化＆サマリーボード）', () => {
  const tplJs = fs.readFileSync(path.join(ROOT, 'js/admin_task_templates.js'), 'utf8');
  const eopJs = fs.readFileSync(path.join(ROOT, 'js/event_ops_pack.js'), 'utf8');
  const adminJs = fs.readFileSync(path.join(ROOT, 'js/admin_tasks.js'), 'utf8');
  const evRecJs = fs.readFileSync(path.join(ROOT, 'js/event_records.js'), 'utf8');
  const todayJs = fs.readFileSync(path.join(ROOT, 'js/today_plans.js'), 'utf8');
  const coreJs = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
  const migSql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261231050000_v20_144_kobunren_and_club_trial.sql'), 'utf8');

  const ctxObj = {
    window: {},
    globalThis: {},
    console,
    Date,
    Math,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    RegExp,
    isFinite,
    isNaN,
    parseInt,
    parseFloat
  };
  ctxObj.window = ctxObj;
  ctxObj.globalThis = ctxObj;
  vm.runInNewContext(tplJs, ctxObj, { filename: 'js/admin_task_templates.js' });
  vm.runInNewContext(eopJs, ctxObj, { filename: 'js/event_ops_pack.js' });
  const P = ctxObj.ChoirPure;

  // 1. 高文連合唱テンプレート（全16項目・条件フラグ・12:00期限・非顧問遮断）
  const kbAdv = ctxObj.buildAdminTaskTemplateItems('kobunren_chorus', '2026-12-20', {
    includeAdvisorOnly: true,
    enabledConditions: { dispatch: true, award: true }
  });
  assert.equal(kbAdv.length, 16, '高文連テンプレートは全16項目');
  const kbKeys = new Set(kbAdv.map(x => x.item_key));
  for (const k of [
    'accompanist_booking', 'original_scores_order', 'entry_confirm', 'stage_form_intro',
    'entry_fee_koushutsu', 'briefing_meeting', 'stage_flow_rehearsal', 'day_schedule_guide',
    'flyer_check', 'dispatch_scores', 'score_ranking_record', 'critique_message_share',
    'song_reflection_post', 'post_accounting_settle', 'award_report', 'award_arrangement'
  ]) {
    assert.ok(kbKeys.has(k), `高文連必須キー ${k} が含まれること`);
  }
  const dispatchItem = kbAdv.find(x => x.item_key === 'dispatch_scores');
  assert.equal(dispatchItem.due_time, '12:00');
  assert.equal(dispatchItem.is_conditional, true);
  assert.equal(dispatchItem.condition_type, 'dispatch');
  const awardArrItem = kbAdv.find(x => x.item_key === 'award_arrangement');
  assert.equal(awardArrItem.advisor_only, true);
  assert.ok(awardArrItem.completion_criteria.includes('7・8・9期生'));

  const kbStu = ctxObj.buildAdminTaskTemplateItems('kobunren_chorus', '2026-12-20', {
    includeAdvisorOnly: false,
    enabledConditions: { dispatch: true, award: true }
  });
  assert.equal(kbStu.length, 10, '非顧問には顧問専用6項目が返らないこと');
  assert.ok(kbStu.every(x => !x.advisor_only && x.visibility === 'all'));

  // 既定（条件未指定）では条件付き項目は checked: false
  const kbDefaultCond = ctxObj.buildAdminTaskTemplateItems('kobunren_chorus', '2026-12-20', { includeAdvisorOnly: true });
  assert.equal(kbDefaultCond.find(x => x.item_key === 'dispatch_scores').checked, false);
  assert.equal(kbDefaultCond.find(x => x.item_key === 'award_report').checked, false);
  assert.equal(kbDefaultCond.find(x => x.item_key === 'entry_confirm').checked, true);

  // 2. 音楽科3学年期生算出＆カスタム上書き
  assert.deepEqual(JSON.parse(JSON.stringify(P.computeMusicDeptCohortsForFiscalYear(2026))), [7, 8, 9]);
  assert.equal(P.formatMusicDeptCohortsLabel(2026), '7・8・9期生');
  assert.equal(P.formatMusicDeptCohortsLabel(2027), '8・9・10期生');
  assert.equal(P.formatMusicDeptCohortsLabel(2026, '特例期生'), '特例期生');

  // 3. 11/1〜12/25 高文連季節提案判定
  assert.equal(P.shouldShowKobunrenSeasonalPrompt({ todayISO: '2026-11-01', fiscalYear: 2026, canManage: true }), true);
  assert.equal(P.shouldShowKobunrenSeasonalPrompt({ todayISO: '2026-12-25', fiscalYear: 2026, canManage: true }), true);
  assert.equal(P.shouldShowKobunrenSeasonalPrompt({ todayISO: '2026-10-31', fiscalYear: 2026, canManage: true }), false);
  assert.equal(P.shouldShowKobunrenSeasonalPrompt({ todayISO: '2026-12-26', fiscalYear: 2026, canManage: true }), false);
  assert.equal(P.shouldShowKobunrenSeasonalPrompt({ todayISO: '2026-11-10', fiscalYear: 2026, canManage: false }), false);
  assert.equal(P.shouldShowKobunrenSeasonalPrompt({ todayISO: '2026-11-10', fiscalYear: 2026, canManage: true, dismissed: true }), false);
  assert.equal(P.shouldShowKobunrenSeasonalPrompt({
    todayISO: '2026-11-10',
    fiscalYear: 2026,
    canManage: true,
    adminTasks: [{ fiscal_year: 2026, template_key: 'kobunren_chorus', status: 'open' }]
  }), false);
  assert.equal(P.shouldShowKobunrenSeasonalPrompt({
    todayISO: '2026-11-10',
    fiscalYear: 2026,
    canManage: true,
    eventOperationPacks: { ev1: { fiscal_year: 2026, pack_type: 'kobunren_chorus' } }
  }), false);

  // 4. イベント形式推論：神奈川県高等学校合唱祭 → competition
  const inferEvMatch = coreJs.match(/function inferEventTypeFromName\([\s\S]*?\n\}/);
  assert.ok(inferEvMatch, 'inferEventTypeFromName が core.js に存在すること');
  const inferEvCtx = {};
  vm.runInNewContext(inferEvMatch[0], inferEvCtx);
  assert.equal(inferEvCtx.inferEventTypeFromName('神奈川県高等学校合唱祭'), 'competition');

  // 5. 重複防止＆未完了のみ期限再計算（planTemplateTaskMerge）
  const atCtx = { ...ctxObj, window: ctxObj, globalThis: ctxObj };
  const mergeFnMatch = adminJs.match(/function getSubtaskDedupKey[\s\S]*?\n\}\n\nfunction canSeeKobunrenSeasonalPrompt/);
  assert.ok(mergeFnMatch, 'planTemplateTaskMerge 定義が存在すること');
  atCtx.sortSubtasksByDueDate = arr => [...arr].sort((a, b) => String(a.due_date || '9999-12-31').localeCompare(String(b.due_date || '9999-12-31')));
  atCtx.shiftDateISOByDays = (iso, delta) => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
  };
  vm.runInNewContext(mergeFnMatch[0].replace(/\n\nfunction canSeeKobunrenSeasonalPrompt$/, ''), atCtx);
  const planRes = atCtx.planTemplateTaskMerge({
    existingTask: {
      subtasks: [
        { item_key: 'entry_confirm', title: '参加申込', done: true, offset_days: -35, due_date: '2026-11-10' },
        { item_key: 'flyer_check', title: 'チラシ確認', done: false, offset_days: -1, due_date: '2026-12-19' }
      ]
    },
    candidateSubtasks: [
      { item_key: 'entry_confirm', title: '参加申込', done: false, offset_days: -35, due_date: '2026-11-15' },
      { item_key: 'dispatch_scores', title: '派遣楽譜3部', done: false, offset_days: 0, due_date: '2026-12-22' }
    ],
    newBaseDate: '2026-12-22',
    recalcUndoneDates: true
  });
  assert.equal(planRes.addedCount, 1);
  assert.equal(planRes.skippedCount, 1);
  assert.equal(planRes.recalculatedCount, 1);
  assert.equal(planRes.mergedSubtasks.find(s => s.item_key === 'entry_confirm').due_date, '2026-11-10', '完了済みサブタスクの期限は変更しない');
  assert.equal(planRes.mergedSubtasks.find(s => s.item_key === 'flyer_check').due_date, '2026-12-21', '未完了サブタスクの期限のみ再計算');
  assert.equal(planRes.mergedSubtasks.find(s => s.item_key === 'dispatch_scores').due_date, '2026-12-22');

  // 6. 部活動体験（8月末12項目 / 10月末11項目・お盆前倒し・印刷部数・非顧問遮断）
  const ctSumAdv = ctxObj.buildAdminTaskTemplateItems('club_trial_summer', '2027-08-29', { includeAdvisorOnly: true, obonShift: true });
  const ctSumStu = ctxObj.buildAdminTaskTemplateItems('club_trial_summer', '2027-08-29', { includeAdvisorOnly: false, obonShift: true });
  assert.equal(ctSumAdv.length, 12, '8月末部活動体験は全12項目');
  assert.equal(ctSumStu.length, 9, '8月末部活動体験の非顧問は顧問専用3項目が除外');
  assert.ok(ctSumStu.every(x => !x.advisor_only && (!x.classroom_keywords || x.classroom_keywords.length === 0)));
  assert.ok(ctSumAdv.find(x => x.item_key === 'ct_s_06_advisor_count1').classroom_keywords.length > 0);
  assert.ok(ctSumAdv.find(x => x.item_key === 'ct_s_06_advisor_count1').obon_shifted === true, '2027-08-15 はお盆前倒し対象');
  assert.equal(ctSumAdv.find(x => x.item_key === 'ct_s_06_advisor_count1').due_date, '2027-08-09');

  const ctAutAdv = ctxObj.buildAdminTaskTemplateItems('club_trial_autumn', '2027-10-31', { includeAdvisorOnly: true });
  const ctAutStu = ctxObj.buildAdminTaskTemplateItems('club_trial_autumn', '2027-10-31', { includeAdvisorOnly: false });
  assert.equal(ctAutAdv.length, 11, '10月末部活動体験は全11項目');
  assert.equal(ctAutStu.length, 8, '10月末部活動体験の非顧問は顧問専用3項目が除外');

  // 旧キー後方互換 & 推論
  assert.equal(P.getAdminTaskTemplateByKey('club_trial').key, 'club_trial_summer');
  assert.equal(P.inferAdminTaskTemplateKey('10月末 第2回部活動体験'), 'club_trial_autumn');
  assert.equal(P.inferAdminTaskTemplateKey('高文連 神奈川県高等学校合唱祭'), 'kobunren_chorus');
  assert.equal(P.inferAdminTaskTemplateKey('もみの木 依頼演奏'), 'regional_kobenren');

  // お盆閉庁前倒し単体
  assert.equal(P.applyObonClosureShiftISO('2027-08-14', true).dueDate, '2027-08-09');
  assert.equal(P.applyObonClosureShiftISO('2027-08-14', false).dueDate, '2027-08-14');
  assert.equal(P.applyObonClosureShiftISO('2027-08-18', true).dueDate, '2027-08-18');

  // 必要印刷部数自動計算（予備10部デフォルト）
  const pSum = P.computeClubTrialPrintSummary({ expected_students_count: 18, expected_parents_count: 12 });
  assert.equal(pSum.spare, 10);
  assert.equal(pSum.requiredCopies, 40);

  // 7. DBマイグレーション・配線・セキュリティチェック
  for (const sym of [
    "'kobunren_chorus', 'club_trial'",
    'guard_event_operation_packs_fields',
    'kobunren_award_qualifying',
    'preserve_advisor_only_subtasks',
    'idx_admin_tasks_fy_tpl',
    "elem - 'accounting_meta' - 'classroom_keywords'",
    'DROP FUNCTION IF EXISTS public.sync_admin_tasks_for_event_date_atomic(text, date, date, text);',
    'p_only_undone boolean DEFAULT true',
    'ADD COLUMN IF NOT EXISTS rank_points numeric(6,2)',
    'ADD COLUMN IF NOT EXISTS tech_score numeric(6,2)',
    'ADD COLUMN IF NOT EXISTS note_type text',
    "NOTIFY pgrst, 'reload schema';"
  ]) {
    assert.ok(migSql.includes(sym), `v20.144 SQL に ${sym} が含まれること`);
  }
  assert.ok(todayJs.includes('renderKobunrenSeasonalPromptCardHTML'));
  assert.ok(evRecJs.includes('isKobunrenEvent') && evRecJs.includes('song_reflection') && evRecJs.includes('rank_points'));
  assert.ok(coreJs.includes("adminTaskPhaseFilter: 'all'"));

  // 7b. 点検回帰チェック（未定義 all.flatMap 除去・遅延読込・イベント遷移キー・空投稿防止）
  const editorFnBody = adminJs.match(/function openAdminTaskEditorModal\([\s\S]*?\nfunction open/);
  const tplFnBody = adminJs.match(/async function openAdminTaskTemplateModal\([\s\S]*?\nwindow\.openAdminTaskTemplateModal/);
  assert.ok(editorFnBody && !editorFnBody[0].includes('all.flatMap'), 'openAdminTaskEditorModal に未定義 all.flatMap が残らないこと');
  assert.ok(tplFnBody && !tplFnBody[0].includes('all.flatMap'), 'openAdminTaskTemplateModal に未定義 all.flatMap が残らないこと');
  assert.ok(adminJs.includes('ui.openEventRecordIds = ui.openEventRecordIds || {};') && !adminJs.includes('ui.evRecordsOpenIds'), '大会記録ジャンプは events.js の実キーを使用すること');
  assert.ok(/async function openClubTrialHandoverModal\([\s\S]*?loadLazyGroupOnce\('competition'\)/.test(eopJs), 'openClubTrialHandoverModal は competition 遅延読込を行うこと');
  assert.ok(/if \(\(isSongRef \? \(!issues && !nextActions\) : !rawBody\) && !files\.length\)/.test(evRecJs), '曲別振り返りは指摘/課題がともに空の場合に送信をブロックすること');
  assert.ok(eopJs.includes('id="eop-ct-req-total"') && eopJs.includes('eop-ct-req-detail'), '人数変更時の印刷部数更新は部分DOM更新であること');
  assert.ok(eopJs.includes('mergedVars.kobunren_award_qualifying') && !eopJs.includes("nextPackType === 'kobunren_chorus'"), '非顧問の kobunren_award_qualifying 上書きを種別に関わらずクライアント側でも防止すること');

  // 8. 個人情報・ネイティブダイアログ非混入チェック
  for (const [name, src] of [
    ['js/admin_task_templates.js', tplJs],
    ['js/event_ops_pack.js', eopJs],
    ['js/event_records.js', evRecJs],
    ['v20.144.sql', migSql]
  ]) {
    assert.ok(!/0[789]0[-(\s]?\d{4}[-)\s]?\d{4}/.test(src), `${name} に携帯電話番号を含めないこと`);
    assert.ok(!/(?:県立|市立|都立|府立|道立)(?![^\s<"'`{}]*[〇○])[^\s<"'`{}]{1,10}(?:高校|高等学校)/.test(src), `${name} に実在校名を含めないこと`);
    if (name.endsWith('.js')) {
      assert.ok(!/\b(?:alert|confirm|prompt)\s*\(/.test(src), `${name} にネイティブダイアログを含めないこと`);
    }
  }
});

test('v20.145: 点検修正一式（機密分離・テンプレ誤マージ・別紙2・手動曲・SQL保護強化）', () => {
  const tplJs = fs.readFileSync(path.join(ROOT, 'js/admin_task_templates.js'), 'utf8');
  const eopJs = fs.readFileSync(path.join(ROOT, 'js/event_ops_pack.js'), 'utf8');
  const adminJs = fs.readFileSync(path.join(ROOT, 'js/admin_tasks.js'), 'utf8');
  const evRecJs = fs.readFileSync(path.join(ROOT, 'js/event_records.js'), 'utf8');
  const coreJs = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
  const museTs = fs.readFileSync(path.join(ROOT, 'supabase/functions/muse-api/index.ts'), 'utf8');
  const migSql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261231060000_v20_145_audit_fixes.sql'), 'utf8');

  const ctxObj = {
    window: {},
    globalThis: {},
    console,
    Date,
    Math,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    RegExp,
    isFinite,
    isNaN,
    parseInt,
    parseFloat
  };
  ctxObj.window = ctxObj;
  ctxObj.globalThis = ctxObj;
  vm.runInNewContext(tplJs, ctxObj, { filename: 'js/admin_task_templates.js' });
  vm.runInNewContext(eopJs, ctxObj, { filename: 'js/event_ops_pack.js' });
  const P = ctxObj.ChoirPure;

  // 1. event_ops_pack: ncon_box_recording_url 隔離・mailto検証・別紙2自由曲欄・段階アンロック保存・上書き確認
  const defPack = ctxObj.createDefaultEventOperationPack ? ctxObj.createDefaultEventOperationPack({ id: 'ev1', name: 'Nコン', date: '2027-07-27' }) : ctxObj.getEventOperationPack({ id: 'ev1', name: 'Nコン', date: '2027-07-27' });
  assert.ok(!Object.prototype.hasOwnProperty.call(defPack.variable_fields, 'ncon_box_recording_url'), '公開 variable_fields に ncon_box_recording_url を持たないこと');
  const defSec = ctxObj.getEventAdvisorSecrets({ id: 'ev1', name: 'Nコン', date: '2027-07-27' });
  assert.ok(Object.prototype.hasOwnProperty.call(defSec.secret_fields, 'ncon_box_recording_url'), '顧問 secret_fields に ncon_box_recording_url を持つこと');
  assert.ok(eopJs.includes('delete mergedVars.ncon_box_recording_url'));
  assert.ok(eopJs.includes("bindVal('#eop-s-box', sec, 'ncon_box_recording_url')"));
  assert.equal(P.sanitizeMailtoEmail('office@example.org'), 'office@example.org');
  assert.equal(P.sanitizeMailtoEmail('bad@example.org?subject=x'), '');
  assert.equal(P.sanitizeMailtoEmail('javascript:alert(1)'), '');
  assert.ok(eopJs.includes('id="a2-f-acc"') && eopJs.includes('id="a2-f-pt"'));
  assert.ok(eopJs.includes("bindAnn('#a2-f-acc', 'free_accompanist_count', true)"));
  assert.ok(eopJs.includes("bindAnn('#a2-f-pt', 'free_pageturner_count', true)"));
  assert.ok(/eop-unlock-final-btn[\s\S]*?await saveEventOperationPack\(ev, draftPack\)/.test(eopJs));
  assert.ok(/eop-unlock-block-btn[\s\S]*?await saveEventOperationPack\(ev, draftPack\)/.test(eopJs));
  assert.ok(/eop-apply-day-sched-btn[\s\S]*?openConfirmDialog/.test(eopJs));
  assert.ok(!/\b(?:alert|confirm|prompt)\s*\(/.test(eopJs));

  // 2. admin_task_templates: stripAdvisorOnlyFromTemplateItems・normalizeAdminTaskTemplatesConfig・save分離
  const stripped = P.stripAdvisorOnlyFromTemplateItems([
    { title: '公開', visibility: 'all', advisor_only: false, accounting_meta: { expected_amount: 1000 }, classroom_keywords: ['kw'] },
    { title: '顧問のみ', visibility: 'advisor_only', advisor_only: true },
    { title: 'vis顧問のみ', visibility: 'advisor_only', advisor_only: false }
  ]);
  assert.equal(stripped.length, 1);
  assert.equal(stripped[0].title, '公開');
  assert.ok(!Object.prototype.hasOwnProperty.call(stripped[0], 'accounting_meta'));
  assert.ok(!Object.prototype.hasOwnProperty.call(stripped[0], 'classroom_keywords'));

  const normStu = P.normalizeAdminTaskTemplatesConfig({
    templates: [{
      key: 'custom_pub',
      group: 'event',
      label: '公開カスタム',
      items: [
        { title: 'A', advisor_only: false, accounting_meta: { expected_amount: 500 }, classroom_keywords: ['secret'] },
        { title: 'B', advisor_only: true }
      ]
    }]
  }, { includeAdvisorOnly: false });
  const cPub = normStu.templates.find(t => t.key === 'custom_pub');
  assert.equal(cPub.items.length, 1);
  assert.ok(!Object.prototype.hasOwnProperty.call(cPub.items[0], 'accounting_meta'));
  assert.ok(!Object.prototype.hasOwnProperty.call(cPub.items[0], 'classroom_keywords'));
  assert.ok(tplJs.includes('public_template_advisor_items'));
  assert.ok(adminJs.includes('deleted_template_keys') && adminJs.includes('deleted_advisor_keys'));

  // 3. core.js: filterVisibleAdminTaskRow の非顧問メタ除去
  const fvMatch = coreJs.match(/function filterVisibleAdminTaskRow\([\s\S]*?\n\}/);
  assert.ok(fvMatch);
  const fvCtx = {};
  vm.runInNewContext(fvMatch[0], fvCtx);
  const maskedTask = fvCtx.filterVisibleAdminTaskRow({
    id: 't1',
    advisor_only: false,
    subtasks: [
      { id: 's1', title: 'pub', advisor_only: false, accounting_meta: { expected_amount: 100 }, classroom_keywords: ['k'] },
      { id: 's2', title: 'adv', advisor_only: true }
    ]
  }, false);
  assert.equal(maskedTask.subtasks.length, 1);
  assert.ok(!Object.prototype.hasOwnProperty.call(maskedTask.subtasks[0], 'accounting_meta'));
  assert.ok(!Object.prototype.hasOwnProperty.call(maskedTask.subtasks[0], 'classroom_keywords'));

  // 4. admin_tasks.js: findExistingTemplateTask 誤マージ防止
  const ftMatch = adminJs.match(/const ANNUAL_SINGLETON_TEMPLATE_KEYS = [\s\S]*?\n\}\n\nif \(typeof window/);
  assert.ok(ftMatch, 'findExistingTemplateTask が定義されていること');
  const ftCtx = { Set, Array, String, Number, Boolean };
  vm.runInNewContext(ftMatch[0].replace(/\n\nif \(typeof window$/, ''), ftCtx);
  const tasksSample = [
    { id: 'hp1', template_key: 'hall_practice', fiscal_year: 2026, status: 'open', event_ids: ['ev_hp1'] },
    { id: 'hp2', template_key: 'hall_practice', fiscal_year: 2026, status: 'open', event_ids: [] },
    { id: 'el1', template_key: 'external_lesson', fiscal_year: 2026, status: 'open', event_ids: [] },
    { id: 'kb1', template_key: 'kobunren_chorus', fiscal_year: 2026, status: 'open', event_ids: ['ev_kb1'] },
    { id: 'kb2', template_key: 'kobunren_chorus', fiscal_year: 2026, status: 'open', event_ids: [] }
  ];
  assert.equal(ftCtx.findExistingTemplateTask(tasksSample, 'hall_practice', 2026, ['ev_hp2']), null, '複数回開催テンプレの別イベントはマージしない');
  assert.equal(ftCtx.findExistingTemplateTask(tasksSample, 'hall_practice', 2026, ['ev_hp1'])?.id, 'hp1', '同一イベントならマージする');
  assert.equal(ftCtx.findExistingTemplateTask(tasksSample, 'hall_practice', 2026, []), null, '複数回開催テンプレの未紐づけは新規作成');
  assert.equal(ftCtx.findExistingTemplateTask(tasksSample, 'external_lesson', 2026, []), null, '外部レッスンは毎回新規作成');
  assert.equal(ftCtx.findExistingTemplateTask(tasksSample, 'kobunren_chorus', 2026, ['ev_kb1'])?.id, 'kb1');
  assert.equal(ftCtx.findExistingTemplateTask(tasksSample, 'kobunren_chorus', 2026, ['ev_kb_other'])?.id, 'kb2', '年1回系で未紐づけ既存があればマージ');
  assert.equal(ftCtx.findExistingTemplateTask(tasksSample.filter(t => t.id !== 'kb2'), 'kobunren_chorus', 2026, ['ev_kb_other']), null, '年1回系でも別イベント紐づけ済タスクは横取りしない');

  // 5. event_records.js: 手動曲 t:: 修正・lastIndexOf(':')・PGRST204 フォールバック
  assert.ok(!evRecJs.includes('`t:::'), 't::: が残っていないこと');
  assert.ok(evRecJs.includes('`t::${s.title}`') && evRecJs.includes("val.startsWith('t::')"));
  assert.ok(evRecJs.includes("rawTypeAttr.lastIndexOf(':')"));
  assert.ok(evRecJs.includes('rank_points/i.test') && evRecJs.includes('tech_score|expr_score|judge_rank') && evRecJs.includes('note_type|song_id|song_title|structured_data'));

  // 6. muse-api: 公開テンプレ内 advisor_only アイテムとメタ除去
  assert.ok(museTs.includes('stripAdvisorFieldsFromTemplateItems'));
  assert.ok(museTs.includes('delete copy.accounting_meta') && museTs.includes('delete copy.classroom_keywords'));

  // 7. v20.145 SQL 保護チェック
  for (const sym of [
    "v_new_vars := v_new_vars - 'ncon_box_recording_url'",
    "(v_old_vars ? 'expected_students_count')",
    "(v_old_vars ? 'kobunren_award_qualifying')",
    "v_old_sub ? 'checklist'",
    "v_old_sub ? 'doc_status'",
    "v_old_sub ? 'ref_url'",
    "NOTIFY pgrst, 'reload schema';"
  ]) {
    assert.ok(migSql.includes(sym), `v20.145 SQL に ${sym} が含まれること`);
  }
});

test('v20.146: Step A フロント緊急パッチ一式', () => {
  const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const coreJs = read('js/core.js');
  const recJs = read('js/record_diary.js');
  const songDbJs = read('js/song_database.js');
  const stageHistJs = read('js/stage_history.js');
  const venuesJs = read('js/venues.js');
  const accJs = read('js/accounting.js');
  const docsJs = read('js/advisor_docs.js');
  const appJs = read('js/app.js');
  const annualJs = read('js/annual_plan.js');
  const absJs = read('js/absence_advisor.js');
  const songsEvJs = read('js/songs_events.js');
  const todayJs = read('js/today_plans.js');
  const eopJs = read('js/event_ops_pack.js');
  const dsbJs = read('js/event_schedule_builder.js');

  // 1. bindImeSafeSearchInput: 位置引数呼び出し残存0件 & 両形式互換
  const jsFiles = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js'));
  for (const f of jsFiles) {
    const src = read(`js/${f}`);
    assert.doesNotMatch(src, /bindImeSafeSearchInput\([^,]+,\s*[a-zA-Z_$][\w$]*\s*,\s*\d+\s*\)/, `${f} に旧位置引数の bindImeSafeSearchInput 呼び出しが残っていないこと`);
  }
  assert.ok(recJs.includes('bindImeSafeSearchInput(archQ, { debounceMs: 120, onSearch: updateResultsOnly })'));
  assert.ok(songDbJs.includes('bindImeSafeSearchInput(searchIn, { debounceMs: 120, onSearch: updateResultsOnly })'));
  assert.ok(stageHistJs.includes('bindImeSafeSearchInput(shKw, { debounceMs: 150, onSearch: updateResultsOnly })'));

  const bindMatch = coreJs.match(/function bindImeSafeSearchInput\([\s\S]*?\n\}/);
  assert.ok(bindMatch);
  const imeCtx = { setTimeout: fn => { fn(); return 1; }, clearTimeout: () => {} };
  vm.runInNewContext(bindMatch[0], imeCtx);
  const makeFakeEl = () => {
    const handlers = {};
    return {
      value: '',
      addEventListener: (ev, fn) => { handlers[ev] = fn; },
      emit: (ev, payload) => handlers[ev]?.(payload),
      getAttribute: () => null,
      setAttribute: () => {},
      focus: () => {}
    };
  };
  const el1 = makeFakeEl();
  const seenObj = [];
  imeCtx.bindImeSafeSearchInput(el1, { debounceMs: 0, onSearch: v => seenObj.push(v) });
  el1.emit('input', { target: { value: 'abc' }, isComposing: false });
  assert.deepEqual(seenObj, ['abc']);
  const el2 = makeFakeEl();
  const seenPos = [];
  imeCtx.bindImeSafeSearchInput(el2, v => seenPos.push(v), 0);
  el2.emit('input', { target: { value: 'xyz' }, isComposing: false });
  assert.deepEqual(seenPos, ['xyz']);

  // 2. planLecturerSourceTxSettlement: 全額削除・部分精算残額更新・共有領収書保護
  const D = loadChoirPureContext();
  const fullPlan = D.planLecturerSourceTxSettlement({
    lecturerName: '講師A',
    sourceLecturerName: '講師A',
    normalRate: 4500,
    concertRate: 10000,
    sourcePlannedTxIds: ['p1'],
    sourceTxMeta: { p1: { sessionCount: 1, amount: 4500, tokens: ['12/1'] } },
    sessions: [{ dateLabel: '12/1', kind: 'normal', sourceTxId: 'p1' }]
  }, [{ id: 'p1', amount: 4500, summary: '特別講師 謝礼 講師A 12/1' }], [], '');
  assert.deepEqual(Array.from(fullPlan.deleteIds), ['p1']);
  assert.equal(fullPlan.partialUpdates.length, 0);
  assert.equal(fullPlan.skippedIds.length, 0);

  const partialPlan = D.planLecturerSourceTxSettlement({
    lecturerName: '講師A',
    sourceLecturerName: '講師A',
    normalRate: 4500,
    concertRate: 10000,
    sourcePlannedTxIds: ['p2'],
    sourceTxMeta: { p2: { sessionCount: 2, amount: 9000, tokens: ['12/1', '12/10'] } },
    sessions: [{ dateLabel: '12/1', kind: 'normal', sourceTxId: 'p2' }]
  }, [{ id: 'p2', amount: 9000, summary: '特別講師 謝礼 講師A 12/1, 12/10' }], [], '');
  assert.equal(partialPlan.deleteIds.length, 0);
  assert.equal(partialPlan.partialUpdates.length, 1);
  assert.equal(partialPlan.partialUpdates[0].id, 'p2');
  assert.equal(partialPlan.partialUpdates[0].amount, 4500);
  assert.ok(partialPlan.partialUpdates[0].summary.includes('12/10'));
  assert.ok(!partialPlan.partialUpdates[0].summary.includes('12/1,'));

  const sharedPlan = D.planLecturerSourceTxSettlement({
    lecturerName: '講師A',
    sourceLecturerName: '講師A',
    normalRate: 4500,
    concertRate: 10000,
    sourcePlannedTxIds: ['p3'],
    sourceTxMeta: { p3: { sessionCount: 2, amount: 9000, tokens: ['12/1', '12/10'] } },
    sessions: [{ dateLabel: '12/1', kind: 'normal', sourceTxId: 'p3' }]
  }, [{ id: 'p3', amount: 9000, summary: '特別講師 謝礼 講師A 12/1, 12/10' }], [
    { id: 'doc_other', doc_type: 'lecturer_receipt', payload: { sourcePlannedTxIds: ['p3'] } }
  ], 'doc_self');
  assert.equal(sharedPlan.deleteIds.length, 0);
  assert.deepEqual(Array.from(sharedPlan.skippedIds), ['p3']);
  assert.ok(accJs.includes('window.updatePlannedAccountingTransactionForAdvisorDocs'));
  assert.ok(docsJs.includes('planLecturerSourceTxSettlement(d, ADV_STATE.plannedLecturerTxs'));

  // 3. isAllowedSupabaseUrl: https:// 及び localhost/127.0.0.1 のみ許可
  const urlFnMatch = coreJs.match(/function isAllowedSupabaseUrl\([\s\S]*?\n\}/);
  assert.ok(urlFnMatch);
  const urlCtx = { URL };
  vm.runInNewContext(urlFnMatch[0], urlCtx);
  assert.equal(urlCtx.isAllowedSupabaseUrl('https://hcqthvfcmbhyrhqacqwx.supabase.co'), true);
  assert.equal(urlCtx.isAllowedSupabaseUrl('http://localhost:54321'), true);
  assert.equal(urlCtx.isAllowedSupabaseUrl('http://127.0.0.1:54321'), true);
  assert.equal(urlCtx.isAllowedSupabaseUrl('http://example.com'), false);
  assert.equal(urlCtx.isAllowedSupabaseUrl('javascript:alert(1)'), false);

  // 4. record_diary.js: TDZ解消・失敗添付保持・全バックアップ消去・venues.js 永久ロック解消
  const recFormSrc = recJs.slice(recJs.indexOf("getElementById('record-form')"));
  assert.ok(recFormSrc.indexOf("let attachWarn = '';") >= 0 && recFormSrc.indexOf("let attachWarn = '';") < recFormSrc.indexOf("from('post_event_links')"), 'attachWarn は record-form 内の post_event_links より前に宣言されること');
  assert.ok(recJs.includes('ui.recPendingFiles = failedPendingDocs;'));
  assert.ok(recJs.includes('window.clearAllPendingRecordingBackups = clearAllPendingRecordingBackups;'));
  assert.ok(venuesJs.indexOf('if (bookingUrl && !/^https?:\\/\\//i.test(bookingUrl))') < venuesJs.indexOf('_venFormSaving = true;'), '_venFormSaving = true はバリデーション通過後に設定されること');

  // 5. ログアウト掃除・#prompt-sheet-overlay・SRI・即効UI修正
  assert.ok(appJs.includes("k.startsWith('choirlog_rep_cache')") && appJs.includes("k.startsWith('choirlog_daily_task_rem')") && appJs.includes("k.startsWith('choirlog_draft_')"));
  assert.ok(appJs.includes('clearAllPendingRecordingBackups') && appJs.includes("document.getElementById('prompt-sheet-overlay')"));
  assert.ok(accJs.includes('delete window.__ADV_DOC_PREFILL__;'));
  assert.ok(coreJs.includes("clearInterval(window._todayNowSlotTicker)") && coreJs.includes("const promptEl = document.getElementById('prompt-sheet-overlay')") && coreJs.includes("const promptBox = document.getElementById('prompt-sheet-box')"));
  assert.ok(annualJs.includes('sha384-ZZ1pncU3bQe8y31yfZdMFdSpttDoPmOZg2wguVK9almUodir1PghgT0eY7Mrty8H') && annualJs.includes('sha384-JcnsjUPPylna1s1fvi1u12X5qjY5OL56iySh75FdtrwhO/SWXgMjoVqcKyIIWOLk'));
  assert.ok(annualJs.includes("script.crossOrigin = 'anonymous'") && annualJs.includes('compRec?.award_label') && annualJs.includes('data?.reclassifiedCount'));
  assert.ok(absJs.includes("if (ui.tab === 'advisorBox') renderView();") && !absJs.includes("canViewAbsenceNote(a) ? a.note : '') : a.note"));
  assert.ok(absJs.indexOf("document.getElementById('adv-reset-filter-btn')") > absJs.indexOf('function bindAdvisorBoxEvents()'));
  assert.ok(songsEvJs.includes("subRoot.querySelector('#song-quick-record-btn')?.addEventListener('click', jumpToRecordForSong);"));
  assert.ok(todayJs.includes("localStorage.removeItem(`choirlog_draft_plan_${curDate}`)"));
  assert.ok(eopJs.includes("gatherTime: rows[0]?.time || '',") && !eopJs.includes("assemblyTime: rows[0]?.time || '',"));
  assert.ok(dsbJs.includes("draft.openTime = kt.openTime || '';"));
});

test('v20.147: テンプレ見直し機能修正・重複統合・不足補完・伴奏半年前・既存期限保持マージ・Muse認証統一', () => {
  const tplJs = fs.readFileSync(path.join(ROOT, 'js/admin_task_templates.js'), 'utf8');
  const museJs = fs.readFileSync(path.join(ROOT, 'js/muse.js'), 'utf8');
  const adminJs = fs.readFileSync(path.join(ROOT, 'js/admin_tasks.js'), 'utf8');
  const coreJs = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
  const museTs = fs.readFileSync(path.join(ROOT, 'supabase/functions/muse-api/index.ts'), 'utf8');
  const migSql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261231070000_v20_147_template_review_and_muse_auth.sql'), 'utf8');

  // 1. admin_task_templates.js 実実行
  const tplCtx = {
    window: {},
    globalThis: {},
    db: { adminTaskTemplatesCustom: null, adminTaskTemplatesAdvisorCustom: null },
    isAdvisor: () => true
  };
  vm.runInNewContext(tplJs, tplCtx, { filename: 'js/admin_task_templates.js' });
  const T = tplCtx.window;

  // splitAdminTaskTemplatesConfigForStorage の公開/顧問分離
  const defCfg = T.getDefaultAdminTaskTemplatesConfig();
  const splitAdv = T.splitAdminTaskTemplatesConfigForStorage(defCfg, { includeAdvisorOnly: true, nowIso: '2026-12-31T00:00:00Z', uid: 'adv1' });
  assert.equal(splitAdv.publicConfig.templates.some(t => t.advisor_only || t.group === 'advisor'), false);
  const pubNcon = splitAdv.publicConfig.templates.find(t => t.key === 'ncon_kanagawa_prelim');
  assert.ok(pubNcon.items.every(it => !it.advisor_only && !Object.prototype.hasOwnProperty.call(it, 'accounting_meta')));
  assert.ok(splitAdv.advisorConfig.public_template_advisor_items.ncon_kanagawa_prelim.length > 0);
  const splitStu = T.splitAdminTaskTemplatesConfigForStorage(defCfg, { includeAdvisorOnly: false });
  assert.equal(splitStu.advisorConfig, null);

  // 重複解消・推定精度・伴奏者半年前 (-180日)
  assert.equal(T.inferAdminTaskTemplateKey('Nコン予選'), 'ncon_kanagawa_prelim');
  assert.equal(T.inferAdminTaskTemplateKey('神奈川県合唱連盟コンクール'), 'concours');
  assert.equal(T.inferAdminTaskTemplateKey('ユースコーラルフェスト'), 'kanagawa_coral_fest');
  assert.equal(T.inferAdminTaskTemplateKey('ふれあいコンサート'), 'fureai_youth');

  const concItems = T.buildAdminTaskTemplateItems('concours', '2027-08-20', { includeAdvisorOnly: true });
  assert.equal(concItems.length, 17, '神奈川県合唱連盟コンクールは17項目');
  assert.equal(concItems.find(x => x.item_key === 'renmei_accompanist')?.offset_days, -180);

  const hallItems = T.buildAdminTaskTemplateItems('hall_practice', '2027-07-20', { includeAdvisorOnly: true });
  assert.equal(hallItems.length, 10, 'ホール練習は10項目');
  assert.equal(hallItems.find(x => x.item_key === 'hall_accompanist')?.offset_days, -180);

  const kbItems = T.buildAdminTaskTemplateItems('kobunren_chorus', '2026-12-20', { includeAdvisorOnly: true });
  assert.equal(kbItems.length, 16, '高文連は16項目');
  assert.equal(kbItems.find(x => x.item_key === 'accompanist_booking')?.offset_days, -180);
  assert.ok(kbItems.some(x => x.action_type === 'day_schedule'));

  const nconItems = T.buildAdminTaskTemplateItems('ncon_kanagawa_prelim', '2027-07-27', { includeAdvisorOnly: true });
  assert.equal(nconItems.find(x => x.item_key === 'ncon_p1_accompanist')?.offset_days, -180);
  const cfItems = T.buildAdminTaskTemplateItems('kanagawa_coral_fest', '2027-12-19', { includeAdvisorOnly: true });
  assert.equal(cfItems.find(x => x.item_key === 'cf_p0_accompanist')?.offset_days, -180);
  assert.equal(T.getDefaultAdminTaskTemplatesConfig().common_items.find(x => x.key === 'common_accompanist_booking')?.offset_days, -180);

  // 旧カスタム保存済み concours / fureai_youth の自動マイグレーション
  const migratedCfg = T.normalizeAdminTaskTemplatesConfig({
    common_items: [],
    templates: [
      { key: 'concours', group: 'event', label: 'Nコン・連盟コンクール', keywords: ['nコン'], items: [{ title: '独自メモ項目', offset_days: -5, owner_role: 'leader' }] },
      { key: 'fureai_youth', group: 'event', label: 'ふれあいコンサート／ユースコーラルフェスタ', keywords: ['ユース'], items: [{ title: '出演順確認', offset_days: -10, owner_role: 'leader' }] }
    ]
  }, { includeAdvisorOnly: true });
  const migConc = migratedCfg.templates.find(t => t.key === 'concours');
  assert.equal(migConc.label, '神奈川県合唱連盟コンクール（全日本合唱コンクール県大会）');
  assert.ok(!migConc.keywords.includes('nコン') && migConc.items.some(x => x.title === '独自メモ項目') && migConc.items.length >= 18);
  const migFureai = migratedCfg.templates.find(t => t.key === 'fureai_youth');
  assert.equal(migFureai.label, 'ふれあいコンサート');
  assert.ok(!migFureai.keywords.includes('ユース'));

  // 2. muse.js: museParseTemplateProposal が顧問専用項目・拡張属性を保護しつつ差分を算出
  const museParseMatch = museJs.match(/function museNormalizeMatchTitle\([\s\S]*?\nfunction museParseTemplateProposal\([\s\S]*?\n\}\n\nasync function museApplyTemplateProposal/);
  assert.ok(museParseMatch);
  const museCtx = {
    getEffectiveAdminTaskTemplates: () => T.getEffectiveAdminTaskTemplates(),
    inferAdminTaskTemplateKey: T.inferAdminTaskTemplateKey,
    normalizeAdminTaskTemplateItem: T.normalizeAdminTaskTemplateItem,
    sortAdminTaskTemplateItemsByOffset: T.sortAdminTaskTemplateItemsByOffset
  };
  vm.runInNewContext(museParseMatch[0].replace(/\n\nasync function museApplyTemplateProposal$/, ''), museCtx);
  const parsedProp = museCtx.museParseTemplateProposal({
    id: 'req_1',
    payload: { template_key: 'kobunren_chorus', task: { title: '高文連準備' } },
    result: {
      template_key: 'kobunren_chorus',
      summary: 'しおり期限を前倒し',
      proposed_items: [
        { item_key: 'day_schedule_guide', title: '当日スケジュール・集合時刻・経路・持ち物しおりの作成と周知', offset_days: -10, owner_role: 'leader', advisor_only: true, accounting_meta: { expected_amount: 99999 } },
        { title: '集合写真撮影の担当決め', offset_days: -2, owner_role: 'member' }
      ]
    }
  });
  assert.equal(parsedProp.diff.keptAdvisorCount, 6, '高文連の顧問専用6項目が保護されること');
  assert.equal(parsedProp.diff.added.length, 1);
  assert.equal(parsedProp.diff.modified.length, 1);
  const dsAfter = parsedProp.nextItems.find(x => x.item_key === 'day_schedule_guide');
  assert.equal(dsAfter.action_type, 'day_schedule', '拡張属性 action_type が保持されること');
  assert.equal(dsAfter.advisor_only, false, '外部入力の advisor_only 注入が無効化されること');
  assert.equal(Object.prototype.hasOwnProperty.call(dsAfter, 'accounting_meta'), false, '外部入力の accounting_meta 注入が無効化されること');
  assert.ok(museJs.includes("splitAdminTaskTemplatesConfigForStorage(cfg,"));
  assert.ok(museJs.includes("MUSE.rejectingTplIds"));

  // 3. planTemplateTaskMerge: 既存期限保持（recalcUndoneDates デフォルト false）と伴奏者重複防止
  const mergeMatch = adminJs.match(/function getSubtaskDedupKey\([\s\S]*?\nfunction planTemplateTaskMerge\([\s\S]*?\n\}\n\nfunction canSeeKobunrenSeasonalPrompt/);
  assert.ok(mergeMatch);
  const mergeCtx = {
    Set, Array, String, Number, Boolean, Math,
    computeTemplateOffsetDate: T.computeTemplateOffsetDate,
    applyObonClosureShiftISO: T.applyObonClosureShiftISO,
    shiftDateISOByDays: (d, n) => T.computeTemplateOffsetDate(d, n),
    sortSubtasksByDueDate: list => list
  };
  vm.runInNewContext(mergeMatch[0].replace(/\n\nfunction canSeeKobunrenSeasonalPrompt$/, ''), mergeCtx);
  const mergedRes = mergeCtx.planTemplateTaskMerge({
    existingTask: {
      id: 't_ex',
      due_date: '2027-07-20',
      subtasks: [
        { id: 's_acc', title: '伴奏者依頼', due_date: '2026-09-15', offset_days: -60, done: false }
      ]
    },
    candidateSubtasks: [
      { item_key: 'hall_accompanist', title: '【顧問】外部伴奏者・外部講師の依頼・日程確保（半年前目安）', due_date: '2027-01-21', offset_days: -180 },
      { item_key: 'hall_lottery_pay', title: '【顧問】ホール抽選申込・本予約確定・施設利用料の納付手続き', due_date: '2027-04-21', offset_days: -90 }
    ],
    newBaseDate: '2027-07-20'
  });
  assert.equal(mergedRes.addedCount, 1, '伴奏者依頼が重複スキップされ抽選納付のみ追加されること');
  assert.equal(mergedRes.recalculatedCount, 0, 'デフォルトで既存未完了タスクの期限を再計算しないこと');
  assert.equal(mergedRes.mergedSubtasks.find(s => s.id === 's_acc').due_date, '2026-09-15', '既に入っている期限が100%保持されること');
  assert.equal(mergedRes.toInsert[0].item_key, 'hall_lottery_pay');

  // 4. filterVisibleAdminTaskRow: has_undone_advisor_subtasks 付与
  const fvMatch = coreJs.match(/function filterVisibleAdminTaskRow\([\s\S]*?\n\}/);
  const fvCtx = {};
  vm.runInNewContext(fvMatch[0], fvCtx);
  const masked = fvCtx.filterVisibleAdminTaskRow({
    id: 't_mix',
    advisor_only: false,
    subtasks: [
      { id: 'p1', title: '公開', advisor_only: false, done: true },
      { id: 'a1', title: '顧問のみ', advisor_only: true, done: false }
    ]
  }, false);
  assert.equal(masked.subtasks.length, 1);
  assert.equal(masked.has_undone_advisor_subtasks, true);

  // 5. SQLマイグレーション・muse-api 認証統一検証
  for (const sym of [
    'notify_on_muse_template_proposal_ready',
    'alreadyReviewed',
    'actual_offset_days',
    'has_undone_advisor_subtasks',
    'app.choirlog_date_sync',
    "NOTIFY pgrst, 'reload schema';"
  ]) {
    assert.ok(migSql.includes(sym), `v20.147 SQL に ${sym} が含まれること`);
  }
  assert.ok(museTs.includes('.from("muse_tokens")') && museTs.includes('.eq("token_hash", tokenHashHex)'));
  assert.ok(adminJs.includes('function openInProgressTasksTemplateAuditModal()'));
});

test('v20.148: Step A-後半 DBセキュリティ・整合性修正10項目と _preserve_sub_exec_fields 契約', () => {
  const sql = fs.readFileSync(
    path.join(ROOT, 'supabase', 'migrations', '20261231080000_v20_148_step_a_db_security_fixes.sql'),
    'utf8'
  );
  const adminJs = fs.readFileSync(path.join(ROOT, 'js', 'admin_tasks.js'), 'utf8');
  const readme = fs.readFileSync(path.join(ROOT, 'supabase', 'migrations', 'README.md'), 'utf8');

  // 1. preserve_advisor_only_subtasks: classroom_keywords と accounting_meta の両方復元
  assert.ok(sql.includes("CASE WHEN o.elem ? 'accounting_meta' THEN jsonb_build_object('accounting_meta', o.elem -> 'accounting_meta')"));
  assert.ok(sql.includes("CASE WHEN o.elem ? 'classroom_keywords' THEN jsonb_build_object('classroom_keywords', o.elem -> 'classroom_keywords')"));

  // 2. save_admin_task_atomic: _preserve_sub_exec_fields と未指定キーのみ保護 + has_undone_advisor_subtasks
  assert.ok(sql.includes("v_preserve_exec boolean := COALESCE((p_task ->> '_preserve_sub_exec_fields')::boolean, false);"));
  assert.ok(sql.includes("IF (v_preserve_exec OR NOT (v_new_sub ? 'checklist')) AND (v_old_sub ? 'checklist') THEN"));
  assert.ok(sql.includes("IF (v_preserve_exec OR NOT (v_new_sub ? 'doc_status')) AND (v_old_sub ? 'doc_status') THEN"));
  assert.ok(sql.includes("IF (v_preserve_exec OR NOT (v_new_sub ? 'ref_url')) AND (v_old_sub ? 'ref_url') THEN"));
  assert.ok(sql.includes("IF NOT (v_new_sub ? 'submit_method') AND (v_old_sub ? 'submit_method') THEN"));
  assert.ok(sql.includes("IF NOT (v_new_sub ? 'due_time') AND (v_old_sub ? 'due_time') THEN"));
  assert.ok(sql.includes("IF NOT (v_new_sub ? 'accounting_meta') AND (v_old_sub ? 'accounting_meta') THEN"));
  assert.ok(sql.includes("IF NOT (v_new_sub ? 'classroom_keywords') AND (v_old_sub ? 'classroom_keywords') THEN"));
  assert.ok(adminJs.includes('_preserve_sub_exec_fields: true'));
  assert.ok(adminJs.includes('preserveSubExecFields: !isNew'));

  // 3. sync_admin_tasks_for_event_date_atomic: p_only_undone 維持 + app.choirlog_date_sync 復元
  assert.ok(sql.includes('p_only_undone boolean DEFAULT true'));
  assert.ok(sql.includes("PERFORM set_config('app.choirlog_date_sync', '1', true);"));
  assert.ok(sql.includes("PERFORM set_config('app.choirlog_date_sync', '', true);"));

  // 4. has_advisor_only_subtasks: accounting_meta / classroom_keywords 検査
  assert.ok(sql.includes("OR (elem ? 'accounting_meta')"));
  assert.ok(sql.includes("OR (elem ? 'classroom_keywords')"));

  // 5. admin_tasks_update 顧問限定 & guard_admin_tasks_verification service_role/後発列/差戻し禁止
  assert.ok(/CREATE POLICY admin_tasks_update ON public\.admin_tasks[\s\S]*?USING \(public\.is_advisor\(\)\)[\s\S]*?WITH CHECK \(public\.is_advisor\(\)\);/.test(sql));
  assert.ok(sql.includes('NEW.event_ids := OLD.event_ids;'));
  assert.ok(sql.includes('NEW.template_key := OLD.template_key;'));
  assert.ok(sql.includes('NEW.due_offset_days := OLD.due_offset_days;'));
  assert.ok(sql.includes('NEW.comments := OLD.comments;'));
  assert.ok(sql.includes('IF (SELECT auth.uid()) IS NULL THEN\n    RETURN NEW;\n  END IF;'));

  // 6. event_operation_packs_delete 顧問限定 & updated_by 強制 & service_role バイパス
  assert.ok(/CREATE POLICY event_operation_packs_delete ON public\.event_operation_packs[\s\S]*?USING \(public\.is_advisor\(\)\);/.test(sql));
  assert.ok(sql.includes('NEW.updated_by := v_uid;'));

  // 7. choir_events BEFORE DELETE 顧問従属保護トリガー
  assert.ok(sql.includes('CREATE TRIGGER trg_guard_choir_events_delete_advisor_records'));
  assert.ok(sql.includes("public.event_advisor_secrets"));
  assert.ok(sql.includes("public.competition_judges"));

  // 8. enqueue_muse_task_request 実カラム修正
  assert.ok(sql.includes("'award_label', COALESCE(cr.award_label, '')"));
  assert.ok(sql.includes("'total_score', cr.total_score"));
  assert.ok(sql.includes("'rank_points', cr.rank_points"));
  assert.ok(!sql.includes('cr.award,') && !sql.includes('cr.total_points') && !sql.includes('cr.next_stage_result'));

  // 9. 旧残骸非破壊閉鎖
  assert.ok(sql.includes('REVOKE ALL ON TABLE public.event_results FROM PUBLIC, anon, authenticated;'));
  assert.ok(sql.includes('REVOKE ALL ON TABLE public.event_judge_scores FROM PUBLIC, anon, authenticated;'));
  assert.ok(sql.includes('DROP POLICY IF EXISTS judge_scans_select ON storage.objects;'));
  assert.ok(sql.includes('DROP POLICY IF EXISTS judge_scans_insert ON storage.objects;'));
  assert.ok(sql.includes('DROP POLICY IF EXISTS judge_scans_delete ON storage.objects;'));

  // 10. is_active_approved_member 統一 & IS NULL 許容削除 & retired 除外
  assert.ok(!/author_id = \(SELECT auth\.uid\(\)\)\)\) OR \(author_id IS NULL\)/.test(sql));
  assert.ok(!sql.includes('uploaded_by IS NULL'));
  assert.ok(!sql.includes('linked_by IS NULL'));
  assert.ok(sql.includes("AND COALESCE(p.member_status, 'active'::text) <> 'retired'::text"));
  assert.ok(sql.includes('IF NOT (public.is_active_approved_member() AND public.can_manage_events()) THEN'));
  assert.ok(sql.includes("NOTIFY pgrst, 'reload schema';"));

  // README 追記確認
  assert.ok(readme.includes('20261231070000_v20_147_template_review_and_muse_auth.sql'));
  assert.ok(readme.includes('20261231080000_v20_148_step_a_db_security_fixes.sql'));
});

test('v20.149: Step B-1 assertAffectedRows・openConfirmDialog統一・契約/ロジック/RBACガード', () => {
  const coreJs = fs.readFileSync(path.join(ROOT, 'js', 'core.js'), 'utf8');
  const tplJs = fs.readFileSync(path.join(ROOT, 'js', 'admin_task_templates.js'), 'utf8');
  const adminJs = fs.readFileSync(path.join(ROOT, 'js', 'admin_tasks.js'), 'utf8');
  const tasksJs = fs.readFileSync(path.join(ROOT, 'js', 'tasks.js'), 'utf8');

  const ctx = {
    window: {},
    globalThis: {},
    console,
    Date,
    Math,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    RegExp,
    isFinite,
    isNaN,
    parseInt,
    parseFloat
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.runInNewContext(coreJs, ctx, { filename: 'js/core.js' });
  vm.runInNewContext(tplJs, ctx, { filename: 'js/admin_task_templates.js' });
  vm.runInNewContext(adminJs, ctx, { filename: 'js/admin_tasks.js' });
  vm.runInNewContext(tasksJs, ctx, { filename: 'js/tasks.js' });
  const P = ctx.ChoirPure;

  // 1. assertAffectedRows 単体検証
  assert.deepEqual(P.assertAffectedRows({ data: [{ id: '1' }], error: null }, 1), [{ id: '1' }]);
  assert.throws(
    () => P.assertAffectedRows({ data: [], error: null }, 1),
    err => err && err.code === 'ZERO_ROWS_AFFECTED'
  );
  assert.deepEqual(P.assertAffectedRows({ data: [], error: null }, 0), []);
  const boom = new Error('rls failed');
  assert.throws(() => P.assertAffectedRows({ data: [{ id: '1' }], error: boom }, 1), err => err === boom);

  // 2. 全 js/*.js 静的検証（okLabel・openConfirmDialog の danger・PK誤指定・.select()漏れ）
  const jsFiles = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js'));
  const nonIdTables = new Set([
    'daily_plans', 'exercises', 'app_meta', 'song_attributes', 'milestone_drafts',
    'push_subscriptions', 'annual_teaching_plans', 'event_operation_packs',
    'event_advisor_secrets', 'advisor_internal_memos'
  ]);
  for (const f of jsFiles) {
    const src = fs.readFileSync(path.join(ROOT, 'js', f), 'utf8');
    assert.ok(!/\bokLabel\s*:/.test(src), `${f} に旧 okLabel が残っていないこと`);
    assert.ok(!/openConfirmDialog\s*\(\s*\{[^}]*\bdanger\s*:/.test(src), `${f} に旧 openConfirmDialog danger が残っていないこと`);
    const badPkMatches = [...src.matchAll(/\.from\(\s*'([^']+)'\s*\)\s*\.(?:update|delete)\([\s\S]{0,180}?\.select\(\s*'id'\s*\)/g)];
    for (const m of badPkMatches) {
      assert.ok(!nonIdTables.has(m[1]), `${f}: id非保持テーブル ${m[1]} に .select('id') が付いている`);
    }
    const rawChains = [...src.matchAll(/sb\s*\.\s*from\s*\(\s*'([^']+)'\s*\)\s*\.\s*(update|delete)\s*\([\s\S]{0,260}?;/g)];
    for (const m of rawChains) {
      if (f === 'app.js' && /const\s+updQuery\s*=/.test(src.slice(Math.max(0, m.index - 25), m.index + m[0].length))) continue;
      if (f === 'app.js' && m[0].trim() === "sb.from('profiles').update(patch);") continue;
      assert.ok(m[0].includes('.select('), `${f}: ${m[1]}.${m[2]}() に .select() が欠落: ${m[0].replace(/\s+/g, ' ').slice(0, 120)}`);
    }
  }

  // 3. inferAdminTaskTemplateKey: 部活動体験（夏／秋・第2回・開催月）判定
  assert.equal(P.inferAdminTaskTemplateKey('10月 部活動体験'), 'club_trial_autumn');
  assert.equal(P.inferAdminTaskTemplateKey('部活動体験（10月）'), 'club_trial_autumn');
  assert.equal(P.inferAdminTaskTemplateKey('秋の部活動体験'), 'club_trial_autumn');
  assert.equal(P.inferAdminTaskTemplateKey('第2回 部活動体験'), 'club_trial_autumn');
  assert.equal(P.inferAdminTaskTemplateKey('部活動体験', { eventDate: '2026-10-25' }), 'club_trial_autumn');
  assert.equal(P.inferAdminTaskTemplateKey('8月 部活動体験'), 'club_trial_summer');
  assert.equal(P.inferAdminTaskTemplateKey('部活動体験'), 'club_trial_summer');

  // 4. tkMeasureNum: null / undefined / 空文字を 9999 として小節1より後に並べる
  assert.equal(P.tkMeasureNum(null), 9999);
  assert.equal(P.tkMeasureNum(undefined), 9999);
  assert.equal(P.tkMeasureNum(''), 9999);
  assert.equal(P.tkMeasureNum(0), 9999);
  assert.equal(P.tkMeasureNum(12), 12);
  const sortedMeasures = [null, 5, undefined, 1, ''].sort((a, b) => P.tkMeasureNum(a) - P.tkMeasureNum(b));
  assert.deepEqual(sortedMeasures.slice(0, 2), [1, 5]);
  assert.ok(sortedMeasures.slice(2).every(v => P.tkMeasureNum(v) === 9999));

  // 5. mergeAccountingSubtaskAutoSummary: 複数回実行しても自動サマリーが重複連結されない
  const m1 = P.mergeAccountingSubtaskAutoSummary({ memo: '手書き備考' }, '聴講券合計 12枚');
  assert.equal(m1.memo, '聴講券合計 12枚 ／ 手書き備考');
  const m2 = P.mergeAccountingSubtaskAutoSummary(m1, '聴講券合計 15枚');
  assert.equal(m2.memo, '聴講券合計 15枚 ／ 手書き備考');
  const m3 = P.mergeAccountingSubtaskAutoSummary({ memo: '聴講券合計 10枚 ／ 振込注意' }, '聴講券合計 15枚');
  assert.equal(m3.memo, '聴講券合計 15枚 ／ 振込注意');

  // 6. sanitizeTemplatePayloadForMuseRequest: advisor_only・accounting_meta・classroom_keywords を事前除去
  const san = P.sanitizeTemplatePayloadForMuseRequest({
    template_key: 'kobunren_chorus',
    template: {
      key: 'kobunren_chorus',
      items: [
        { item_key: 'pub', title: '公開', advisor_only: false, accounting_meta: { expected_amount: 1000 }, classroom_keywords: ['秘密'] },
        { item_key: 'adv', title: '顧問のみ', advisor_only: true },
        { item_key: 'adv2', title: '顧問のみ2', visibility: 'advisor_only' }
      ]
    },
    common_items: [
      { item_key: 'c_pub', title: '共通公開', classroom_keywords: ['secret'] },
      { item_key: 'c_adv', title: '共通顧問', advisor_only: true }
    ]
  });
  assert.equal(san.template.items.length, 1);
  assert.equal(san.template.items[0].item_key, 'pub');
  assert.equal('accounting_meta' in san.template.items[0], false);
  assert.equal('classroom_keywords' in san.template.items[0], false);
  assert.equal(san.common_items.length, 1);
  assert.equal('classroom_keywords' in san.common_items[0], false);
});

test('v20.150 Step B-2: withButtonLock・非同期seq競合防止・CONFLICT保護・事務タスク集計一元化', async () => {
  const P = loadChoirPureContext();
  // 1. withButtonLock: 多重クリック抑止・例外時finally復元・lockKey排他
  const btn = { disabled: false, textContent: '保存する', isConnected: true };
  let callCount = 0;
  let releaseFirst;
  const gate = new Promise(r => { releaseFirst = r; });

  const p1 = P.withButtonLock(btn, async () => {
    callCount += 1;
    assert.equal(btn.disabled, true);
    assert.equal(btn.textContent, '保存中...');
    await gate;
    return 'ok';
  }, { busyText: '保存中...' });
  const p2 = P.withButtonLock(btn, async () => {
    callCount += 1;
    return 'dup';
  }, { busyText: '保存中...' });
  assert.equal(await p2, undefined);
  releaseFirst();
  assert.equal(await p1, 'ok');
  assert.equal(callCount, 1);
  assert.equal(btn.disabled, false);
  assert.equal(btn.textContent, '保存する');

  const errBtn = { disabled: false, textContent: '実行', isConnected: true };
  await assert.rejects(
    () => P.withButtonLock(errBtn, async () => { throw new Error('boom'); }, { busyText: '処理中...' }),
    /boom/
  );
  assert.equal(errBtn.disabled, false);
  assert.equal(errBtn.textContent, '実行');

  let keyRuns = 0;
  let releaseKey;
  const keyGate = new Promise(r => { releaseKey = r; });
  const k1 = P.withButtonLock(null, async () => { keyRuns += 1; await keyGate; return 1; }, { lockKey: 'sync_test' });
  const k2 = P.withButtonLock(null, async () => { keyRuns += 1; return 2; }, { lockKey: 'sync_test' });
  assert.equal(await k2, undefined);
  releaseKey();
  assert.equal(await k1, 1);
  assert.equal(keyRuns, 1);

  // 2. 事務タスク集計・担当判定一元化・WeakMap権限別キャッシュ分離（A4-06）
  const adminTasksJs = fs.readFileSync(path.join(ROOT, 'js/admin_tasks.js'), 'utf8');
  const makeAdminTaskCtx = (advisorFlag) => {
    const ctx = {
      isAdvisor: () => advisorFlag,
      currentUser: { id: 'u_leader' },
      getCurrentFiscalYear: () => 2026,
      getTodayISO: () => '2026-06-01',
      addMonthsClampedISO: (iso, m) => '2026-07-01',
      daysUntil: () => 5,
      console, Date, Math, Array, Object, Set, Map, WeakMap, String, Number, Boolean, RegExp
    };
    const helpers = [
      adminTasksJs.match(/function getSubtaskAssigneeIds\(s\) \{[\s\S]*?\n\}/),
      adminTasksJs.match(/function sortSubtasksByDueDate\(subtasks\) \{[\s\S]*?\n\}/),
      adminTasksJs.match(/function getAdminTaskEventIds\(raw\) \{[\s\S]*?\n\}/),
      adminTasksJs.match(/function preserveExtendedSubtaskFields\([\s\S]*?\n\}/),
      adminTasksJs.match(/function normalizeAdminTask\(raw\) \{[\s\S]*?\n\}/),
      adminTasksJs.match(/function getPendingVerifyItems\(allTasks\) \{[\s\S]*?\n\}/),
      adminTasksJs.match(/function isUserAssignedToAdminTask\([\s\S]*?\n\}/),
      adminTasksJs.match(/function isUserAssignedToSubtask\([\s\S]*?\n\}/),
      adminTasksJs.match(/function getAdminTaskCutoffISO\([\s\S]*?\n\}/),
      adminTasksJs.match(/function isAdminTaskDueWithinCutoff\([\s\S]*?\n\}/),
      adminTasksJs.match(/function countAdminTaskUnits\([\s\S]*?\n\}/),
      adminTasksJs.match(/function summarizeAdminTasks\([\s\S]*?\n\}/)
    ];
    assert.ok(helpers.every(Boolean), 'admin_tasks.js helper extraction failed');
    const code = [
      'const _normAdminTaskWeakCacheAdv = new WeakMap();',
      'const _normAdminTaskWeakCachePub = new WeakMap();',
      'function getSubtaskDocStatusLabel() { return ""; }',
      'function resolveExtendedSubtask() { return {}; }',
      ...helpers.map(m => m[0])
    ].join('\n');
    vm.runInNewContext(code, ctx);
    return ctx;
  };

  // 未割当サブタスクは親assignee_idsにフォールバックしない
  const pubCtx = makeAdminTaskCtx(false);
  assert.equal(pubCtx.isUserAssignedToSubtask({ assignee_ids: ['u_leader'] }, { assignee_ids: [] }, 'u_leader'), false);
  assert.equal(pubCtx.isUserAssignedToSubtask({ assignee_ids: ['u_leader'] }, { assignee_ids: ['u_leader'] }, 'u_leader'), true);

  // 同一rawオブジェクトを非顧問→顧問で呼んでもadvisor_onlyサブタスクが欠落しない（WeakMap分離）
  const sharedRaw = {
    id: 't_mixed',
    title: '混在タスク',
    status: 'open',
    assignee_ids: ['u_leader'],
    subtasks: [
      { id: 's_pub', title: '公開工程', done: true, assignee_ids: ['u_leader'], advisor_only: false },
      { id: 's_adv', title: '顧問工程', done: false, assignee_ids: ['u_adv'], advisor_only: true }
    ]
  };
  assert.equal(pubCtx.normalizeAdminTask(sharedRaw).subtasks.length, 1);
  // 同一コンテキスト内で権限を顧問へ切り替えてもキャッシュ汚染されない
  pubCtx.isAdvisor = () => true;
  assert.equal(pubCtx.normalizeAdminTask(sharedRaw).subtasks.length, 2);

  // summarizeAdminTasks vs countAdminTaskUnits vs getPendingVerifyItems 一致検証
  const tasksSet = [
    {
      id: 't_all_done_open',
      title: '全サブ完了・親open',
      status: 'open',
      due_date: '2026-06-10',
      assignee_ids: ['u_leader'],
      subtasks: [
        { id: 's1', title: '済1', done: true, assignee_ids: ['u_leader'], require_submission: true, verified_at: null }
      ]
    },
    {
      id: 't_hidden_adv',
      title: '非顧問から見えない未完了顧問サブあり',
      status: 'open',
      due_date: '2026-06-10',
      assignee_ids: ['u_leader'],
      has_undone_advisor_subtasks: true,
      subtasks: [
        { id: 's2', title: '公開済', done: true, assignee_ids: ['u_leader'], require_submission: false, verified_at: null }
      ]
    },
    {
      id: 't_archived',
      title: 'アーカイブ済（確認待ち除外）',
      status: 'archived',
      require_submission: true,
      verified_at: null,
      subtasks: [
        { id: 's3', title: '子', done: true, require_submission: true, verified_at: null }
      ]
    },
    {
      id: 't_done_req',
      title: '完了済提出必須',
      status: 'done',
      require_submission: true,
      verified_at: null,
      subtasks: []
    },
    {
      id: 't_done_noreq',
      title: '完了済提出不要',
      status: 'done',
      require_submission: false,
      submitted_at: '2026-06-01T00:00:00Z',
      verified_at: null,
      subtasks: []
    }
  ];
  pubCtx.isAdvisor = () => false;
  const sum = pubCtx.summarizeAdminTasks(tasksSet, 'u_leader', true);
  assert.equal(sum.openUnitCount, 1);
  assert.equal(sum.openUnitCount, pubCtx.countAdminTaskUnits(tasksSet, { mode: 'open' }));
  assert.equal(sum.myOpenUnitCount, 1);
  assert.equal(sum.myOpenUnitCount, pubCtx.countAdminTaskUnits(tasksSet, { mode: 'mine', uid: 'u_leader' }));
  assert.equal(sum.pastUnitCount, 3);
  assert.equal(sum.pastUnitCount, pubCtx.countAdminTaskUnits(tasksSet, { mode: 'past' }));
  assert.equal(sum.pendingVerifyItems.length, 2); // s1 + t_done_req のみ
  assert.equal(sum.pendingVerifyItems.length, pubCtx.getPendingVerifyItems(tasksSet).length);

  // 3. 非同期 seq / forceFull eventOps / CONFLICT 暗黙差し替え防止の静的契約
  const coreJs = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
  const accJs = fs.readFileSync(path.join(ROOT, 'js/accounting.js'), 'utf8');
  const notifyJs = fs.readFileSync(path.join(ROOT, 'js/notify.js'), 'utf8');
  const tasksJs = fs.readFileSync(path.join(ROOT, 'js/tasks.js'), 'utf8');
  const todayJs = fs.readFileSync(path.join(ROOT, 'js/today_plans.js'), 'utf8');
  const annualJs = fs.readFileSync(path.join(ROOT, 'js/annual_plan.js'), 'utf8');

  assert.ok(coreJs.includes('eventOps: false') && coreJs.includes('db.eventOperationPacks = {};'));
  assert.ok(coreJs.includes('_inFlightExtraPlanWindows'));
  assert.ok(accJs.includes('_accLoadSeq') && !accJs.includes('if (ACC_STATE.loading) return;'));
  assert.ok(notifyJs.includes('_notifLoadSeq') && notifyJs.includes('refreshNotifPanelPreservingScroll'));
  assert.ok(tasksJs.includes('_tkUnprocessedSeq'));
  assert.ok(!todayJs.includes('draft.baseUpdatedAt = String(latestRow.updated_at'));
  assert.ok(!annualJs.includes('ui.annualPlanDrafts[String(fy)].updated_at = rpcRes.data.current.updated_at'));
  assert.ok(!adminTasksJs.includes('base.updated_at = fresh.updated_at'));
});

test('v20.151 Step C: 録音増分保存・SW/履歴/チュートリアル・A4/舞台図・うるう年誕生日・JST統一・DBインデックス/パージ/通知保護', () => {
  const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const P = loadChoirPureContext();

  // 1. うるう年（2/29）誕生日の平年判定 & 7日予告 & minToTime(23:59)
  const coreCtx = {
    db: {
      members: [
        { id: 'm_leap', nickname: 'うるうさん', cohort: 8, birth_month: 2, birth_day: 29, member_status: 'active' },
        { id: 'm_ret', nickname: '引退さん', cohort: 5, birth_month: 2, birth_day: 29, member_status: 'retired' }
      ]
    },
    isRetiredMember: m => m?.member_status === 'retired',
    getTodayISO: P.getTodayISO,
    offsetDateISO: P.offsetDateISO,
    Number, String, Boolean, Array, Math, Date, RegExp
  };
  const coreJs = read('js/core.js');
  vm.runInNewContext([
    coreJs.match(/function isLeapYear\(year\) \{[\s\S]*?\n\}/)?.[0],
    coreJs.match(/function getBirthdayMembersOnDate\(dateIso\) \{[\s\S]*?\n\}/)?.[0],
    coreJs.match(/function getUpcomingBirthdayMembers\(baseDateIso, withinDays = 7\) \{[\s\S]*?\n\}/)?.[0]
  ].join('\n'), coreCtx);

  assert.equal(coreCtx.isLeapYear(2026), false);
  assert.equal(coreCtx.isLeapYear(2028), true);
  assert.equal(coreCtx.isLeapYear(1900), false);
  assert.equal(coreCtx.isLeapYear(2000), true);
  assert.deepEqual(Array.from(coreCtx.getBirthdayMembersOnDate('2026-02-28').map(m => m.id)), ['m_leap']);
  assert.deepEqual(Array.from(coreCtx.getBirthdayMembersOnDate('2028-02-29').map(m => m.id)), ['m_leap']);
  assert.equal(coreCtx.getBirthdayMembersOnDate('2028-02-28').length, 0);
  const upcoming = coreCtx.getUpcomingBirthdayMembers('2026-02-25', 7);
  assert.equal(upcoming.length, 1);
  assert.equal(upcoming[0].iso, '2026-02-28');
  assert.equal(upcoming[0].daysUntil, 3);
  assert.equal(P.minToTime(23 * 60 + 59), '23:59');

  // 2. 全 js/*.js でネイティブ confirm() 0件 & UTCフォールバック 0件
  const jsFiles = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js'));
  for (const f of jsFiles) {
    const src = read(`js/${f}`);
    const stripped = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.ok(!/\bconfirm\s*\(/.test(stripped), `${f} にネイティブ confirm() が残っていないこと`);
    assert.ok(!/new Date\(\)\.toISOString\(\)\.slice\(0,\s*10\)/.test(stripped), `${f} に UTC new Date().toISOString().slice(0, 10) が残っていないこと`);
  }

  // 3. 録音増分保存 & タイマー解除
  const recJs = read('js/record_diary.js');
  assert.ok(recJs.includes('REC_BACKUP_CHUNK_STORE') && recJs.includes('REC_BACKUP_DB_VERSION = 2'));
  assert.ok(recJs.includes('flushedChunkCount'));
  assert.ok(!recJs.includes('new Blob(st.chunks'));
  assert.ok(recJs.includes('clearRecordDraftTimer'));
  const exJs = read('js/exercise_part.js');
  assert.ok(exJs.includes('let _partDraftSaveTimer = null;') && exJs.includes('clearTimeout(_exDraftSaveTimer)'));

  // 4. SW更新タイムアウト・ensureScriptsLoaded重複除去・popstate/dayScheduleBuilder
  const appJs = read('js/app.js');
  const dsbJs = read('js/event_schedule_builder.js');
  assert.ok(appJs.includes('_swUpdateFallbackTimer') && appJs.includes('_swUpdateDismissedAt'));
  assert.ok(appJs.includes('const uniq = [...new Set(') && appJs.includes('hasActiveDayScheduleBuilderSession'));
  assert.ok(dsbJs.includes('scrollIntoView({ block: \'center\'') && dsbJs.includes('hasActiveDayScheduleBuilderSession'));

  // 5. チュートリアル dirtyGuard: false & 5画面追加
  const tutJs = read('js/tutorial.js');
  assert.ok(tutJs.includes('{ dirtyGuard: false }'));
  for (const k of ['venues:', 'dayScheduleBuilder:', 'muse:', 'accounting:', 'advisorDocs:']) {
    assert.ok(tutJs.includes(k), `js/tutorial.js に ${k} ミニチュートリアルが追加されていること`);
  }

  // 6. 会計A4フィット修正・顧問事務Sticky背景色同期・舞台図署名URL・プレビュー@page除去
  const accJs = read('js/accounting.js');
  const advJs = read('js/advisor_docs.js');
  const csJs = read('js/concert_sheet.js');
  const todayJs = read('js/today_plans.js');
  const annualJs = read('js/annual_plan.js');
  assert.ok(accJs.includes('if (ACC_STATE.subTab === \'reports\')') && accJs.includes('_accPreviewScaler?.refresh()'));
  assert.ok(advJs.includes("tr.querySelectorAll('td.sticky').forEach") && advJs.includes('destroyParentAssemblyPreview()'));
  assert.ok(csJs.includes('resolveConcertStageMapsSignedUrls') && csJs.includes('stripPrintAtRulesForPreview'));
  assert.ok(csJs.includes('cur.isBanner && i + 1 < rows.length && rows[i + 1].isSong'));
  assert.ok(todayJs.includes('bindAutoGrowTextareas(wrap)'));
  assert.ok(annualJs.includes('day_overrides: {}'));

  // 7. updateSyncStatusBadgeDom / renderNotifBadge / チェックリスト実メール除去
  assert.ok(coreJs.includes('function updateSyncStatusBadgeDom()'));
  assert.ok(!read('js/notify.js').includes('updateNotifBadge'));
  assert.ok(!read('docs/MIGRATION_CHECKLIST.md').includes('Yaeichoir@gmail.com'));

  // 8. stripPrintAtRulesForPreview のネストブレース除去動作検証
  const stripFnMatch = csJs.match(/function stripPrintAtRulesForPreview\(cssHtml\) \{[\s\S]*?\n\}/);
  assert.ok(stripFnMatch);
  const stripCtx = { String };
  vm.runInNewContext(stripFnMatch[0], stripCtx);
  const cleaned = stripCtx.stripPrintAtRulesForPreview(
    '<style>@page { size: A4; @bottom-center { content: "1"; } } @media print { .x { color: red; } } .keep { color: blue; }</style>'
  );
  assert.ok(!cleaned.includes('@page') && !cleaned.includes('@media print') && cleaned.includes('.keep { color: blue; }'));

  // 9. v20.151 DBマイグレーション必須シンボル
  const migSql = read('supabase/migrations/20261231090000_v20_151_step_c_indexes_purge_and_guards.sql');
  for (const sym of [
    'idx_push_delivery_logs_created_at',
    'idx_notifications_dedup_created',
    'idx_notifications_created_at',
    'idx_security_audit_logs_actor_created',
    'idx_security_audit_logs_action_created',
    'idx_admin_tasks_created_at',
    'idx_admin_tasks_assignee_ids_gin',
    'idx_tasks_song_review_status_measure',
    'idx_memos_unprocessed_task',
    'idx_accounting_tx_book_pending_reimb',
    'idx_advisor_collections_linked_tx',
    'idx_advisor_documents_linked_tx',
    'idx_advisor_messages_created_at',
    'deleted_notifications',
    'deleted_audit_logs',
    'EXCEPTION WHEN OTHERS',
    'SET search_path = public, pg_temp',
    "NOTIFY pgrst, 'reload schema';"
  ]) {
    assert.ok(migSql.includes(sym), `v20.151 SQL に ${sym} が含まれること`);
  }
});

test('v20.152: 楽曲DBに組曲名/曲順・演奏実績カラム＆UIを追加し初期147曲・CSV12列/旧9列互換を検証', () => {
  const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const coreJs = read('js/core.js');
  const sdJs = read('js/song_database.js');
  const migSql = read('supabase/migrations/20261231100000_v20_152_repertoire_suite_and_history.sql');
  const P = loadChoirPureContext();

  // 1. パーサー単体テスト
  assert.deepEqual(
    JSON.parse(JSON.stringify(P.extractRepertoireSuiteFromTitle('Ⅳ 花と画家（「そのあと」より）'))),
    { title: '花と画家', suiteName: 'そのあと', suiteOrder: 4 }
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(P.extractRepertoireSuiteFromTitle('Ⅰ.はる（「そのあと」より）'))),
    { title: 'はる', suiteName: 'そのあと', suiteOrder: 1 }
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(P.extractRepertoireSuiteFromTitle('「影絵」たましいのスケジュール'))),
    { title: '影絵', suiteName: 'たましいのスケジュール', suiteOrder: null }
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(P.extractRepertoireSuiteFromTitle('恋の色彩（全曲）'))),
    { title: '恋の色彩（全曲）', suiteName: '', suiteOrder: null }
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(P.splitRepertoireNoteAndHistory('埼玉芸総 2026冬関東\n最大8声、約20人程度は必須\nトロサール国際合唱コンクール課題曲'))),
    {
      performanceHistory: '埼玉芸総 2026冬関東\nトロサール国際合唱コンクール課題曲',
      note: '最大8声、約20人程度は必須'
    }
  );

  // 2. 内蔵147曲の全件分離チェック
  const seedMatch = sdJs.match(/window\.DEFAULT_SONG_DATABASE = (\[[\s\S]*?\n\]);/);
  assert.ok(seedMatch);
  const seedList = JSON.parse(seedMatch[1]);
  assert.equal(seedList.length, 147);
  const byId = new Map(seedList.map(x => [x.id, x]));
  assert.equal(byId.get('rep_007').suiteName, 'そのあと');
  assert.equal(byId.get('rep_007').suiteOrder, 4);
  assert.equal(byId.get('rep_007').title, '花と画家');
  assert.ok(byId.get('rep_007').performanceHistory.includes('2026'));
  assert.equal(byId.get('rep_038').title, '影絵');
  assert.equal(byId.get('rep_038').suiteName, 'たましいのスケジュール');
  assert.equal(byId.get('rep_057').suiteName, '天草雅歌（第二集）');
  assert.equal(byId.get('rep_057').suiteOrder, 1);
  assert.equal(byId.get('rep_057').title, '日ごとに');
  assert.equal(byId.get('rep_074').suiteName, '未確認飛行物体');
  assert.equal(byId.get('rep_074').title, '風');
  assert.equal(byId.get('rep_084').suiteName, '天使のいる構図');
  assert.equal(byId.get('rep_084').suiteOrder, 3);
  assert.ok(byId.get('rep_004').performanceHistory.includes('2026冬関東'));
  assert.ok(byId.get('rep_004').note.includes('最大8声'));
  assert.ok(byId.get('rep_010').performanceHistory.includes('2025武庫川'));
  assert.ok(byId.get('rep_010').note.includes('ボカリーゼ'));

  // 3. CSV新12列＆旧9列互換
  const parsed9 = P.convertSheetRowsToRepertoireItems([
    ['用途', '編成', '曲名', '作曲者', '分数', '備考', '楽譜・音源フォルダ', '音取り音源', '参考音源'],
    ['アンサンブル', '混声', 'Ⅰ.はる（「そのあと」より）', '上田真樹', '2:40', '2026 弥栄校外\n歌いやすい', 'あり', '〇', '']
  ]);
  assert.equal(parsed9.length, 1);
  assert.equal(parsed9[0].suiteName, 'そのあと');
  assert.equal(parsed9[0].suiteOrder, 1);
  assert.equal(parsed9[0].title, 'はる');
  assert.equal(parsed9[0].performanceHistory, '2026 弥栄校外');
  assert.equal(parsed9[0].note, '歌いやすい');

  const parsed12 = P.convertSheetRowsToRepertoireItems([
    ['用途', '編成', '組曲名', '曲順', '曲名', '作曲者', '分数', '実績', '備考', '楽譜・音源フォルダ', '音取り音源', '参考音源'],
    ['コンクール', '女声', 'たましいのスケジュール', '4', '影絵', '横山潤子', '5:40', '2025仁愛女子（全国A）', 'ピアノ難', 'あり', '', '']
  ]);
  assert.equal(parsed12.length, 1);
  assert.equal(parsed12[0].suiteName, 'たましいのスケジュール');
  assert.equal(parsed12[0].suiteOrder, 4);
  assert.equal(parsed12[0].title, '影絵');
  assert.equal(parsed12[0].performanceHistory, '2025仁愛女子（全国A）');
  assert.equal(parsed12[0].note, 'ピアノ難');

  // 4. core.js / UI / マイグレーション契約
  assert.ok(coreJs.includes("suite_name:") && coreJs.includes("performance_history:") && coreJs.includes('choirlog_rep_cache_v2'));
  assert.ok(sdJs.includes('id="rf-suite-name"') && sdJs.includes('id="rf-suite-order"') && sdJs.includes('id="rf-history"'));
  for (const sym of [
    'ADD COLUMN IF NOT EXISTS suite_name',
    'ADD COLUMN IF NOT EXISTS suite_order',
    'ADD COLUMN IF NOT EXISTS performance_history',
    'idx_repertoire_items_suite_name',
    'song_attributes',
    "NOTIFY pgrst, 'reload schema';"
  ]) {
    assert.ok(migSql.includes(sym), `v20.152 SQL に ${sym} が含まれること`);
  }
});

test('v20.153: 楽曲DB点検修正（同名異曲衝突防止・旧9列＋空列判定・英語曲I誤認防止・連携・キャッシュ・CSS）', () => {
  const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const coreJs = read('js/core.js');
  const appJs = read('js/app.js');
  const seJs = read('js/songs_events.js');
  const csJs = read('js/concert_sheet.js');
  const sdJs = read('js/song_database.js');
  const migSql = read('supabase/migrations/20261231100000_v20_152_repertoire_suite_and_history.sql');
  const setupSql = read('docs/supabase_setup.sql');
  const css = read('css/tailwind.css');
  const P = loadChoirPureContext();

  // 1. mergeRepertoireLists: 同名・同編成・別作曲者が衝突しない
  const merged = P.mergeRepertoireLists(
    [{ id: 'rep_a', title: 'Ave Maria', voicing: '混声', composer: 'ストラヴィンスキー', suiteName: '' }],
    [{ id: 'rep_b', title: 'Ave Maria', voicing: '混声', composer: 'F. Biebl', suiteName: '' }]
  );
  assert.equal(merged.added, 1);
  assert.equal(merged.updated, 0);
  assert.equal(merged.merged.length, 2);

  // DEFAULT_SONG_DATABASE 自身のマージ復元で147件・作曲者不変
  const seedMatch = sdJs.match(/window\.DEFAULT_SONG_DATABASE = (\[[\s\S]*?\n\]);/);
  assert.ok(seedMatch);
  const seedList = JSON.parse(seedMatch[1]);
  const selfMerged = P.mergeRepertoireLists(seedList, seedList);
  assert.equal(selfMerged.merged.length, 147);
  assert.equal(selfMerged.added, 0);
  assert.equal(selfMerged.merged.find(x => x.id === 'rep_035').composer, 'ストラヴィンスキー');
  assert.equal(selfMerged.merged.find(x => x.id === 'rep_087').composer, 'F. Biebl');

  // 2. replace モードも同名・同編成・別作曲者を別曲扱い
  const repPrev = P.computeRepertoireImportPreview(
    [{ id: 'rep_a', title: 'Ave Maria', voicing: '混声', composer: 'ストラヴィンスキー' }],
    [{ id: 'tmp_b', title: 'Ave Maria', voicing: '混声', composer: 'F. Biebl' }],
    'replace'
  );
  assert.deepEqual({ ...repPrev }, { added: 1, updated: 0, deleted: 1, totalAfter: 1 });

  // 3. 旧9列ヘッダ＋末尾空列3つ（計12列）でも旧9列としてパース
  const legacyWithBlanks = P.convertSheetRowsToRepertoireItems([
    ['用途', '編成', '曲名', '作曲者', '分数', '備考', '楽譜・音源フォルダ', '音取り音源', '参考音源', '', '', ''],
    ['アンサンブル', '混声', 'Ⅰ.はる（「そのあと」より）', '上田真樹', '2:40', '2026 弥栄校外\n歌いやすい', 'あり', '〇', '', '', '', '']
  ]);
  assert.equal(legacyWithBlanks.length, 1);
  assert.equal(legacyWithBlanks[0].title, 'はる');
  assert.equal(legacyWithBlanks[0].suiteName, 'そのあと');
  assert.equal(legacyWithBlanks[0].composer, '上田真樹');
  assert.equal(legacyWithBlanks[0].performanceHistory, '2026 弥栄校外');

  // 4. 英語曲先頭 I や混声合唱のための「」・（混声4部）を誤分離しない
  assert.deepEqual(
    JSON.parse(JSON.stringify(P.extractRepertoireSuiteFromTitle('I Will Lift Mine Eyes (Suite)'))),
    { title: 'I Will Lift Mine Eyes', suiteName: 'Suite', suiteOrder: null }
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(P.extractRepertoireSuiteFromTitle('混声合唱のための「レクイエム」'))),
    { title: '混声合唱のための「レクイエム」', suiteName: '', suiteOrder: null }
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(P.extractRepertoireSuiteFromTitle('大地讃頌（混声4部）'))),
    { title: '大地讃頌（混声4部）', suiteName: '', suiteOrder: null }
  );

  // 5. 他モジュール連携・モーダル閉鎖・組曲セレクト・キャッシュ件数照合
  assert.ok(csJs.includes('getSongDatabaseList') && !csJs.includes('db?.repertoire'));
  assert.match(appJs, /repertoire:\s*\[[^\]]*'js\/event_records\.js'/);
  assert.match(seJs, /jump-song-rep-btn[\s\S]{0,300}ui\.repSuite\s*=\s*''/);
  assert.ok(sdJs.includes('id="rep-suite-sel"') && /openModal\(buildModalHTML\(\), bindModalBody,[\s\S]{0,80}onClose:/.test(sdJs));
  assert.ok(coreJs.includes("select('updated_at', { count: 'exact' })") && coreJs.includes('cachedRep.count === repHeadRes.count'));

  // 6. SQL updated_at 更新・setup SQL カラム完備
  assert.ok(migSql.includes('updated_at = now()'));
  assert.ok(!/regexp_match\(v_title,[^;]+,\s*'i'\)/.test(migSql));
  for (const col of ['accompaniment text', 'suite_name text', 'suite_order integer', 'performance_history text', 'idx_repertoire_items_suite_name']) {
    assert.ok(setupSql.includes(col), `docs/supabase_setup.sql に ${col} が含まれること`);
  }

  // 7. ビルド済み Tailwind CSS クラス確認
  for (const cls of ['bg-violet-50/40', 'bg-violet-50/50', 'border-violet-200/80', 'bg-amber-50/60', 'bg-amber-50/40', 'sm:grid-cols-[1fr_110px]', 'sm:w-auto']) {
    const escaped = '.' + cls.replace(/([^a-zA-Z0-9_-])/g, '\\$1');
    assert.ok(css.includes(escaped), `css/tailwind.css に ${cls} が含まれること`);
  }

  // 8. 再点検修正：正規化済みDB配列 × DEFAULT_SONG_DATABASE マージ復元で重複0・ID一意
  const dbNormalized = seedList.map(x => {
    const v = String(x.voicing || '');
    const hasPiano = /ピアノ|piano/i.test(v);
    const voicing = v.replace(/[、,\s]*(ピアノ伴奏|ピアノ|piano)/ig, '').replace(/^[、,\s]+|[、,\s]+$/g, '');
    return { ...x, voicing, accompaniment: hasPiano ? 'piano' : (voicing ? 'acapella' : '') };
  });
  const restoreMerged = P.mergeRepertoireLists(dbNormalized, seedList);
  assert.equal(restoreMerged.merged.length, 147);
  assert.equal(restoreMerged.added, 0);
  assert.equal(new Set(restoreMerged.merged.map(x => x.id)).size, 147);

  // 9. 再点検修正：単独ローマ数字 V. の抽出・#rep-suite-sel レスポンシブ・SQL/0件キャッシュ
  assert.deepEqual(
    JSON.parse(JSON.stringify(P.extractRepertoireSuiteFromTitle('V. Finale（「天使のいる構図」より）'))),
    { title: 'Finale', suiteName: '天使のいる構図', suiteOrder: 5 }
  );
  assert.match(sdJs, /id="rep-suite-sel"[\s\S]{0,160}w-full sm:w-auto min-w-0[\s\S]{0,80}min-h-\[44px\]/);
  assert.ok(migSql.includes('VI{0,3}|I{1,3}'));
  assert.ok(coreJs.includes("writeRepertoireLocalCache([], '')"));

  // 10. 楽曲DBテーブル化・曲マイルストーン崩れ修正・新規CSS確認
  assert.ok(sdJs.includes('<table') && sdJs.includes('<thead>') && sdJs.includes('<tbody') && sdJs.includes('data-rep-detail='));
  assert.ok(!seJs.includes('-m-2') && !seJs.includes("milestones.some(m => (m.children || []).length > 0) ? '' : 'md:grid-cols-2'"));
  assert.equal((seJs.match(/class="song-dtab-btn min-h-\[44px\]/g) || []).length, 3);
  for (const cls of ['divide-slate-200/80', 'border-l-amber-400', 'tabular-nums', 'min-h-[36px]']) {
    const escaped = '.' + cls.replace(/([^a-zA-Z0-9_-])/g, '\\$1');
    assert.ok(css.includes(escaped), `css/tailwind.css に ${cls} が含まれること`);
  }
});

test('v20.154: 楽曲DB編成版カラーバッジ（混声版/女声版/男声版/重唱版）＆同曲別編成切替', () => {
  const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const sdJs = read('js/song_database.js');
  const seJs = read('js/songs_events.js');
  const css = read('css/tailwind.css');
  const P = loadChoirPureContext();

  // 1. 編成バッジメタ
  assert.equal(P.getVoicingBadgeMeta('混声').label, '混声版');
  assert.match(P.getVoicingBadgeMeta('混声').cls, /indigo/);
  assert.equal(P.getVoicingBadgeMeta('女声').label, '女声版');
  assert.match(P.getVoicingBadgeMeta('女声').cls, /rose/);
  assert.equal(P.getVoicingBadgeMeta('男声').label, '男声版');
  assert.match(P.getVoicingBadgeMeta('男声').cls, /sky/);
  assert.equal(P.getVoicingBadgeMeta('重唱').label, '重唱版');
  assert.match(P.getVoicingBadgeMeta('重唱').cls, /teal/);
  assert.equal(P.getVoicingBadgeMeta(''), null);

  // 2. 同曲別編成検索（同名異曲は作曲者で除外）
  const seedMatch = sdJs.match(/window\.DEFAULT_SONG_DATABASE = (\[[\s\S]*?\n\]);/);
  assert.ok(seedMatch);
  const seeds = JSON.parse(seedMatch[1]);
  const rep001 = seeds.find(x => x.id === 'rep_001');
  const kamomeSibs = P.findSiblingVoicingRepertoireItems(rep001, seeds);
  assert.deepEqual(kamomeSibs.map(x => x.id), ['rep_002']);

  const rep086 = seeds.find(x => x.id === 'rep_086');
  const bieblSibs = P.findSiblingVoicingRepertoireItems(rep086, seeds).map(x => x.id).sort();
  assert.deepEqual(bieblSibs, ['rep_087', 'rep_088']);

  // 3. UI契約 & CSS
  assert.ok(sdJs.includes('data-rep-open-sibling='));
  assert.ok(seJs.includes('getVoicingBadgeMeta'));
  for (const cls of ['bg-sky-50', 'text-sky-900', 'border-sky-200', 'bg-teal-50', 'text-teal-900', 'border-teal-200']) {
    const escaped = '.' + cls.replace(/([^a-zA-Z0-9_-])/g, '\\$1');
    assert.ok(css.includes(escaped), `css/tailwind.css に ${cls} が含まれること`);
  }
});

test('v20.155: 会計改善5点（モーダル固定・講師2ルート・新ブック種別4種・科目予算増減/削除・表形式出納帳＆会場DB表）', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const coreJs = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
  const accJs = fs.readFileSync(path.join(ROOT, 'js/accounting.js'), 'utf8');
  const docsJs = fs.readFileSync(path.join(ROOT, 'js/advisor_docs.js'), 'utf8');
  const venuesJs = fs.readFileSync(path.join(ROOT, 'js/venues.js'), 'utf8');
  const sql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20270101010000_v20_155_accounting_books_and_wallets.sql'), 'utf8');

  // 1. 新マイグレーションSQLに4種ブック追加
  for (const bt of ['student_council', 'student_council_lecturer', 'student_council_concert', 'cultural_festival']) {
    assert.ok(sql.includes(`'${bt}'`), `SQLに book_type '${bt}' が含まれること`);
  }

  // 2. ポップアップ固定CSS & core.js fixedLayout
  assert.ok(indexHtml.includes('.modal-box-fixed') && indexHtml.includes('.modal-fixed-body'));
  assert.ok(indexHtml.includes('overscroll-behavior: none;'));
  assert.ok(coreJs.includes('options.fixedLayout') && coreJs.includes("'modal-box-fixed'"));
  assert.ok(accJs.includes('fixedLayout: true'));

  // 3. 新ブック種別・テンプレート & ChoirPure検証
  const accBox = { globalThis: {}, esc: s => String(s ?? ''), getTodayISO: () => '2027-01-01' };
  accBox.globalThis = accBox;
  vm.createContext(accBox);
  vm.runInContext(accJs, accBox);
  const typeIds = new Set(accBox.ChoirPure.ACCOUNTING_BOOK_TYPES.map(t => t.id));
  for (const bt of ['student_council', 'student_council_lecturer', 'student_council_concert', 'cultural_festival']) {
    assert.ok(typeIds.has(bt), `ACCOUNTING_BOOK_TYPES に ${bt} があること`);
  }
  const tplKeys = new Set(accBox.ChoirPure.ACCOUNTING_BOOK_TEMPLATES.map(t => t.key));
  for (const bt of ['student_council', 'student_council_lecturer', 'student_council_concert', 'cultural_festival']) {
    assert.ok(tplKeys.has(bt), `ACCOUNTING_BOOK_TEMPLATES に ${bt} があること`);
  }

  // 4. 講師2ルート選択（保護者会費 / 生徒会費（講師用））& 未払いブック別分離
  assert.ok(docsJs.includes('id="adv-qv-book"') && docsJs.includes('id="adv-lec-cal-book"') && docsJs.includes('id="adv-l-book"'));
  const docsBox = { globalThis: {}, esc: s => String(s ?? ''), getTodayISO: () => '2027-01-01' };
  docsBox.globalThis = docsBox;
  vm.createContext(docsBox);
  vm.runInContext(docsJs, docsBox);
  const splitGroups = docsBox.ChoirPure.groupUnpaidLecturerTransactions([
    { id: 't1', book_id: 'b_parents', transaction_date: '2027-01-10', status: 'planned', counterparty: '講師A', amount: 4500 },
    { id: 't2', book_id: 'b_sc_lec', transaction_date: '2027-01-12', status: 'planned', counterparty: '講師A', amount: 5000 }
  ], [
    { id: 'b_parents', name: '保護者会費', book_type: 'parents' },
    { id: 'b_sc_lec', name: '生徒会費（講師用）', book_type: 'student_council_lecturer' }
  ]);
  assert.equal(splitGroups.length, 2, '同一講師でも会計ルート（book_id）が異なれば分離集計される');
  assert.deepEqual(Array.from(splitGroups, g => g.bookId).sort(), ['b_parents', 'b_sc_lec']);

  // 5. 会計出納帳テーブル・科目予算タブ・削除機能・会場DBテーブル
  assert.ok(accJs.includes('data-acc-sub="budget"') && accJs.includes('acc-bcat-add-form') && accJs.includes('acc-bcat-del') && accJs.includes('acc-cat-del'));
  assert.ok(accJs.includes('PC / タブレット向け出納帳テーブル'));
  assert.ok(venuesJs.includes('PC / タブレット向けテーブル'));
});

test('v20.156: サイドメニューのアコーディオン開閉＆スクロール位置保持', () => {
  const P = loadChoirPureContext();
  const appJs = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  const groups = [
    { id: 'daily', items: [] },
    { id: 'tasksContact', items: [] },
    { id: 'archive', items: [] },
    { id: 'settings', items: [] }
  ];

  // 1. resolveAccordionNavGroupId
  assert.equal(P.resolveAccordionNavGroupId(groups, null, 'tasksContact', false), 'tasksContact', '初回はアクティブグループ1つを開く');
  assert.equal(P.resolveAccordionNavGroupId(groups, null, '', false), 'daily', '初回でアクティブがない場合は先頭グループを開く');
  assert.equal(P.resolveAccordionNavGroupId(groups, 'settings', 'tasksContact', false), 'settings', 'tabChanged=false では選択中グループを維持');
  assert.equal(P.resolveAccordionNavGroupId(groups, '', 'tasksContact', false), '', '明示的全閉じは tabChanged=false で維持');
  assert.equal(P.resolveAccordionNavGroupId(groups, 'settings', 'archive', true), 'archive', '別グループタブへ遷移時はその1つを開く');
  assert.equal(P.resolveAccordionNavGroupId(groups, 'removed', 'tasksContact', false), 'tasksContact', '旧グループ消失時はアクティブへフォールバック');
  assert.equal(P.resolveAccordionNavGroupId(groups, 'removed', '', false), 'daily', '旧グループ消失＋アクティブなし時は先頭へフォールバック');

  // 2. toggleAccordionNavGroupId
  assert.equal(P.toggleAccordionNavGroupId('daily', 'settings'), 'settings', '別グループ押下で切替');
  assert.equal(P.toggleAccordionNavGroupId('settings', 'settings'), '', '展開中グループ再押下で全閉じ');
  assert.equal(P.toggleAccordionNavGroupId('', 'archive'), 'archive', '全閉じから押下で展開');

  // 3. app.js の実装契約（スクロール保持・旧個別マップ除去・aria-expanded）
  assert.ok(appJs.includes('id="desk-sidebar-scroll"'));
  assert.ok(appJs.includes("aside.querySelector('#desk-sidebar-scroll')?.scrollTop"));
  assert.ok(appJs.includes('if (nextScrollEl) nextScrollEl.scrollTop = prevScrollTop;'));
  assert.ok(appJs.includes('const prevScrollTop = body.scrollTop || 0;'));
  assert.ok(appJs.includes('body.scrollTop = prevScrollTop;'));
  assert.ok(appJs.includes('resolveAccordionNavGroupId(') && appJs.includes('toggleAccordionNavGroupId('));
  assert.ok(appJs.includes('data-desk-grp="${esc(g.id)}" aria-expanded="${!collapsed}"'));
  assert.ok(!appJs.includes('deskCollapsedGroups') && !appJs.includes('drawerCollapsedGroups'));
  assert.ok(!appJs.includes('function isNavGroupCollapsed'));
});

test('v20.157: Realtime破棄済み旧チャンネルのCLOSED無視による⚠️2秒点滅ループ防止＆hdr-sync同期', () => {
  const coreJs = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');

  // 1. ソース契約検証
  assert.ok(coreJs.includes('let _rtChannelSeq = 0;'));
  assert.ok(coreJs.includes('let _rtStableTimer = null;'));
  assert.ok(coreJs.includes('if (mySeq !== _rtChannelSeq || ch !== ui.realtimeChannel) return;'));
  assert.ok(coreJs.includes('`choirlog-live-sync-${mySeq}`'));
  assert.ok(coreJs.includes('const oldCh = ui.realtimeChannel;\n  ui.realtimeChannel = null;') || coreJs.includes('const oldCh = ui.realtimeChannel;\r\n  ui.realtimeChannel = null;'));
  assert.ok(coreJs.includes("const hdrSync = document.getElementById('hdr-sync');"));
  assert.ok(coreJs.includes("if (isOnline && (ui.syncStatusIcon === '⚠️' || !ui.realtimeChannel))"));

  // 2. 実動作検証（removeChannel 内で旧チャンネル CLOSED が即発火するモック）
  const startIdx = coreJs.indexOf('let _rtReconnectTimer = null;');
  const endIdx = coreJs.indexOf("  if (!visibilitySyncBound && typeof document !== 'undefined'", startIdx);
  assert.ok(startIdx >= 0 && endIdx > startIdx, 'Realtime関数ブロックを抽出できる');
  const snippet = coreJs.slice(startIdx, endIdx) + '\n}';

  const channels = [];
  const scheduled = [];
  const hdrEl = { textContent: '⚡' };
  const deskEl = { textContent: '⚡' };
  const sbMock = {
    channel(name) {
      const ch = {
        name,
        _statusCb: null,
        _pgCb: null,
        on(_type, _filter, cb) { ch._pgCb = cb; return ch; },
        subscribe(cb) { ch._statusCb = cb; return ch; }
      };
      channels.push(ch);
      return ch;
    },
    removeChannel(ch) {
      if (ch && typeof ch._statusCb === 'function') {
        ch._statusCb('CLOSED');
      }
    }
  };
  const sandbox = {
    sb: sbMock,
    ui: { syncStatusIcon: '⚡', realtimeChannel: null, realtimeDebounceTimer: null, lastSyncAt: 0 },
    currentUser: { id: 'u1' },
    profile: { is_approved: true },
    navigator: { onLine: true },
    document: {
      getElementById(id) {
        if (id === 'hdr-sync') return hdrEl;
        if (id === 'desk-sync') return deskEl;
        return null;
      },
      querySelectorAll() { return []; }
    },
    window: {},
    setTimeout(fn, ms) {
      const t = { fn, ms, cleared: false };
      scheduled.push(t);
      return t;
    },
    clearTimeout(t) { if (t) t.cleared = true; },
    applyRealtimePayloadToLocalDb() { return true; },
    scheduleSafeRenderFromRealtime() {},
    runBackgroundSyncSafely() {},
    console
  };
  vm.createContext(sandbox);
  vm.runInContext(snippet, sandbox);

  // 初回接続 → SUBSCRIBED → teardownRealtimeSync（removeChannel で即 CLOSED 発火）
  sandbox.setupRealtimeAndVisibilitySync();
  assert.equal(channels.length, 1);
  channels[0]._statusCb('SUBSCRIBED');
  assert.equal(sandbox.ui.syncStatusIcon, '⚡');
  assert.equal(hdrEl.textContent, '⚡');

  const reconnectBeforeTeardown = scheduled.filter(t => t.ms >= 2000 && t.ms !== 5000).length;
  sandbox.teardownRealtimeSync();
  assert.equal(sandbox.ui.syncStatusIcon, '⚡', '破棄済み旧チャンネルの CLOSED で ⚠️ にならない');
  assert.equal(hdrEl.textContent, '⚡');
  assert.equal(deskEl.textContent, '⚡');
  assert.equal(scheduled.filter(t => t.ms >= 2000 && t.ms !== 5000).length, reconnectBeforeTeardown, '再接続タイマーを新規予約しない');

  // 再接続後も別トピック名になり、旧チャンネル CLOSED 後発でも無視される
  sandbox.setupRealtimeAndVisibilitySync();
  assert.equal(channels.length, 2);
  assert.notEqual(channels[0].name, channels[1].name);
  channels[1]._statusCb('SUBSCRIBED');
  channels[0]._statusCb('CLOSED');
  assert.equal(sandbox.ui.syncStatusIcon, '⚡');
  assert.equal(hdrEl.textContent, '⚡');
  assert.equal(deskEl.textContent, '⚡');

  // 現行チャンネルの実際の切断は ⚠️ になり hdr-sync / desk-sync 両方へ反映され指数バックオフで再接続予約される
  channels[1]._statusCb('CHANNEL_ERROR');
  assert.equal(sandbox.ui.syncStatusIcon, '⚠️');
  assert.equal(hdrEl.textContent, '⚠️');
  assert.equal(deskEl.textContent, '⚠️');
  const activeReconnects = scheduled.filter(t => !t.cleared && t.ms === 2000);
  assert.equal(activeReconnects.length, 1, '初回バックオフ 2000ms で再接続予約される');
});

test('v20.158 会計伝票（7号・8号・8号-2・5号）純粋関数＆HTML出力とDrive証憑参照パーサが正しく動作する', () => {
  const pure = Pure;

  // parseAccountingReceiptRef: Drive形式 / URL形式 / 旧Supabase Storage形式
  const driveRef = pure.parseAccountingReceiptRef('drive:abc_123-XYZ|pdf|receipt_01.pdf');
  assert.equal(driveRef.isDrive, true);
  assert.equal(driveRef.isPdf, true);
  assert.equal(driveRef.fileId, 'abc_123-XYZ');
  assert.equal(driveRef.name, 'receipt_01.pdf');
  assert.ok(driveRef.viewUrl.includes('/d/abc_123-XYZ/view'));

  const driveImgRef = pure.parseAccountingReceiptRef('drive:img999|img|photo.jpg');
  assert.equal(driveImgRef.isDrive, true);
  assert.equal(driveImgRef.isPdf, false);
  assert.ok(driveImgRef.thumbnailUrl.includes('id=img999'));

  const legacyRef = pure.parseAccountingReceiptRef('book-id/123456_abc.jpg');
  assert.equal(legacyRef.isDrive, false);
  assert.equal(legacyRef.isPdf, false);
  assert.equal(legacyRef.storagePath, 'book-id/123456_abc.jpg');

  // formatVoucherDigits: 7桁・8桁右詰め＋直前マス ¥ 自動挿入
  assert.deepEqual(Array.from(pure.formatVoucherDigits(12485, 7)), ['', '¥', '1', '2', '4', '8', '5']);
  assert.deepEqual(Array.from(pure.formatVoucherDigits(25630, 8)), ['', '', '¥', '2', '5', '6', '3', '0']);
  assert.deepEqual(Array.from(pure.formatVoucherDigits(0, 7)), ['', '', '', '', '', '', '']);
  assert.equal(pure.formatVoucherDigits(1234567, 7)[0], '¥1');

  // toVoucherWarekiParts
  const wp = pure.toVoucherWarekiParts('2026-11-06', 2026);
  assert.equal(wp.era, '令和');
  assert.equal(wp.year, '8');
  assert.equal(wp.month, '11');
  assert.equal(wp.day, '6');
  assert.equal(wp.fiscalYearFullWidth, '令和８');

  // computeVoucherAmounts: 内訳合計 + IB手数料 + 精算 A-B=C
  const calc = pure.computeVoucherAmounts({
    items: [{ label: '謝礼', amount: '15000' }, { label: '交通費', amount: '1200' }],
    useIb: true,
    ibFee: '385',
    advanceAmount: '20000',
    actualExpense: '16585'
  });
  assert.equal(calc.baseAmount, 16200);
  assert.equal(calc.ibFee, 385);
  assert.equal(calc.totalAmount, 16585);
  assert.equal(calc.advanceAmount, 20000);
  assert.equal(calc.settlementBalance, 3415);

  // 生徒会費系ブックは既定会計名「生徒会費」
  assert.equal(pure.resolveDefaultVoucherAccountName({ book_type: 'student_council', name: '生徒会費' }), '生徒会費');
  assert.equal(pure.resolveDefaultVoucherAccountName({ book_type: 'student_council_lecturer', name: '生徒会費（講師用）' }), '生徒会費');
  assert.equal(pure.resolveDefaultVoucherAccountName({ book_type: 'student_council_concert', name: '生徒会費（定期演奏会補助費）' }), '生徒会費');

  // 4様式HTML検証（決裁7枠・注記・IB手数料・支払方法○囲み・青印字・固有名詞非混入）
  const baseDraft = pure.buildDefaultVoucherDraft({
    voucherType: 'voucher_8_2',
    book: { id: 'b1', book_type: 'student_council_lecturer', fiscal_year: 2026, name: '生徒会費（講師用）' },
    fiscalYear: 2026,
    lecturerDraft: { lecturerName: 'テスト講師', docDate: '2026-11-06', subject: 'レッスン謝礼', total: 10000 }
  });
  baseDraft.useIb = true;
  baseDraft.ibFee = '385';
  baseDraft.paymentMethod = 'bank';
  baseDraft.advanceAmount = '15000';
  baseDraft.actualExpense = '10385';

  const html82 = pure.buildAccountingVoucherHTML(baseDraft);
  assert.ok(html82.includes('第８号様式の２'));
  assert.ok(html82.includes('資金前渡（概算払）精算報告票'));
  assert.ok(html82.includes('生徒会費'));
  assert.ok(html82.includes('出納責任者'));
  assert.ok(html82.includes('IB'));
  assert.ok(html82.includes('385'));
  assert.ok(html82.includes('4,615'));
  assert.ok(html82.includes('border-radius:9999px'));
  assert.ok(html82.includes('小口現金出納簿'));
  assert.ok(!html82.includes('音楽科学科運営費'), '実固有学科名が混入しない');

  const html8 = pure.buildAccountingVoucherHTML({ ...baseDraft, voucherType: 'voucher_8' });
  assert.ok(html8.includes('第８号様式'));
  assert.ok(html8.includes('立替払いの事前承認の際に使用'));
  assert.ok(html8.includes('領収書等と現物を照合'));

  const html7 = pure.buildAccountingVoucherHTML({ ...baseDraft, voucherType: 'voucher_7' });
  assert.ok(html7.includes('第７号様式'));
  assert.ok(html7.includes('支　出　伺　票'));
  assert.ok(html7.includes('支　出　決　定　票'));
  assert.ok(html7.includes('納品書等と現物を照合'));

  const html5 = pure.buildAccountingVoucherHTML({ ...baseDraft, voucherType: 'voucher_5' });
  assert.ok(html5.includes('第５号様式'));
  assert.ok(html5.includes('収　入　金　調　書'));
  assert.ok(html5.includes('#003399'), '収入5号は青印字');
  assert.ok(html5.includes('窓口徴収'));
  assert.ok(html5.includes('預金口座'));
});

test('v20.159: 点検修正（伝票計算/桁拡張/収-ファイル名/残額0円/GAS・Edgeフェイルクローズ/総会pa-doc・PDF分割/プリフィル年度連動）', () => {
  const pure = Pure;

  // 収入5号は useIb:true でも IB 手数料を加算しない
  const incCalc = pure.computeVoucherAmounts({
    voucherType: 'voucher_5',
    items: [{ label: '徴収金', amount: '5000' }],
    useIb: true,
    ibFee: '385'
  });
  assert.equal(incCalc.useIb, false);
  assert.equal(incCalc.ibFee, 0);
  assert.equal(incCalc.totalAmount, 5000);

  // 内訳行をすべて空/0にしても旧 baseAmount が復活しない
  const zeroCalc = pure.computeVoucherAmounts({
    voucherType: 'voucher_7',
    items: [{ label: '削除済', amount: '' }],
    baseAmount: '12000',
    useIb: false
  });
  assert.equal(zeroCalc.baseAmount, 0);
  assert.equal(zeroCalc.totalAmount, 0);

  // 7マス/8マス超の桁落ち防止（サイレント切り捨てしない）
  assert.deepEqual(Array.from(pure.formatVoucherDigits(10000000, 7)), ['¥1', '0', '0', '0', '0', '0', '0', '0']);
  assert.deepEqual(Array.from(pure.formatVoucherDigits(123456789, 8)), ['¥1', '2', '3', '4', '5', '6', '7', '8', '9']);
  assert.equal(pure.formatVoucherDigits(1234567, 7)[0], '¥1');

  // ファイル名接頭辞：収入5号は 収-、支出系は 支-
  assert.ok(pure.buildAccountingVoucherFileName({
    voucherType: 'voucher_5',
    docDate: '2026-11-06',
    fiscalYear: 2026,
    voucherNo: '03',
    subject: '会費収入'
  }).includes('収-03'));
  assert.ok(pure.buildAccountingVoucherFileName({
    voucherType: 'voucher_7',
    docDate: '2026-11-06',
    fiscalYear: 2026,
    voucherNo: '03',
    subject: '消耗品'
  }).includes('支-03'));

  // 8号-2：前渡金は空欄で totalAmount に自動追従し、残額0円時は返金確認欄を空欄にする
  const d82 = pure.buildDefaultVoucherDraft({
    voucherType: 'voucher_8_2',
    book: { id: 'b1', book_type: 'student_council_lecturer', fiscal_year: 2026, name: '生徒会費（講師用）' },
    fiscalYear: 2026,
    lecturerDraft: { lecturerName: 'テスト講師', docDate: '2026-11-06', subject: 'レッスン', total: 10000 }
  });
  assert.equal(d82.advanceAmount, '');
  d82.useIb = true;
  d82.ibFee = '385';
  assert.equal(pure.computeVoucherAmounts(d82).advanceAmount, 10385);
  d82.actualExpense = '10385';
  const html82Zero = pure.buildAccountingVoucherHTML(d82);
  assert.ok(!html82Zero.includes('残金　<span style="display:inline-block;min-width:68px;text-align:right;border-bottom:1px solid #111827;font-weight:700;">0</span>'));

  // 静的契約検証：GAS / Edge / core / parent_assembly / accounting / advisor_docs / accounting_vouchers
  const gasSrc = fs.readFileSync(path.join(ROOT, 'docs/drive_upload_gas.gs'), 'utf8');
  assert.ok(gasSrc.includes("error: 'Unsupported category'"), 'GAS未知カテゴリは拒否');
  assert.ok(gasSrc.includes('file.setTrashed(true)'), 'GAS非公開設定失敗時はゴミ箱へ戻してフェイルクローズ');
  assert.ok(gasSrc.includes('base.getViewers().length > 0 || base.getEditors().length > 0'), 'GAS親フォルダの共有残存検知');

  const edgeSrc = fs.readFileSync(path.join(ROOT, 'supabase/functions/drive-upload/index.ts'), 'utf8');
  assert.ok(edgeSrc.includes('INVALID_CATEGORY'), 'Edge未知カテゴリは400拒否');

  const coreSrc = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
  assert.ok(coreSrc.includes('sliceHeightPx'), 'PDF複数ページ縦スライス対応');
  assert.ok(coreSrc.includes('marginMm'), 'PDF外周余白対応');

  const paSrc = fs.readFileSync(path.join(ROOT, 'js/parent_assembly.js'), 'utf8');
  assert.ok(!paSrc.includes('class="pa-root"'), 'pa-rootタイポ残存なし');
  assert.ok(paSrc.includes('class="pa-doc"'), 'pa-docスタイル適用');
  assert.ok(paSrc.includes("pa-page-flow"), '会則ページはfitSinglePage:false判定');
  assert.ok(paSrc.includes('ADV_STATE.assemblyDocId') && paSrc.includes('d.drivePdfUrl'), '総会資料Drive URLをDB保存');

  const accSrc = fs.readFileSync(path.join(ROOT, 'js/accounting.js'), 'utf8');
  assert.ok(accSrc.includes('if (!json?.fileId)'), '領収書Drive fileId空チェック');
  assert.ok(accSrc.includes('25 * 1024 * 1024'), '領収書サイズ上限チェック');
  assert.ok(accSrc.includes('fitSinglePage = false;'), '出納帳・領収書シートは複数ページ出力');
  assert.ok(accSrc.includes('hasYearBook && pfYear !== Number(ACC_STATE.loadedYear)'), 'プリフィル時の年度ロード待機');

  const avSrc = fs.readFileSync(path.join(ROOT, 'js/accounting_vouchers.js'), 'utf8');
  assert.ok(avSrc.includes('_avLoadSeq'), '伝票読込seqガード');
  assert.ok(avSrc.includes('assertAffectedRows(updRes'), '伝票更新assertAffectedRows検証');
  assert.ok(avSrc.includes('av-copy-items-btn'), '内訳→内容反映ボタン');

  const migReadme = fs.readFileSync(path.join(ROOT, 'supabase/migrations/README.md'), 'utf8');
  assert.ok(migReadme.includes('20270101020000_v20_158_accounting_vouchers.sql'), 'マイグレーションREADME追記');
});

test('v20.160: AUDIT_REPORT退避＆A10-02デッドコード23関数・未到達ブロック削除と全JS構文整合', () => {
  // 1. 監査レポートが公開ルートに残っていないこと
  assert.equal(fs.existsSync(path.join(ROOT, 'AUDIT_REPORT.md')), false, 'AUDIT_REPORT.md は docs/audit/ へ退避済');

  // 2. 全 js/*.js および sw.js の構文チェック
  const jsDir = path.join(ROOT, 'js');
  const jsFiles = fs.readdirSync(jsDir).filter(f => f.endsWith('.js')).sort();
  const sources = [];
  for (const f of jsFiles) {
    const src = fs.readFileSync(path.join(jsDir, f), 'utf8');
    new vm.Script(src, { filename: `js/${f}` });
    sources.push({ file: `js/${f}`, src });
  }
  const swSrc = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  new vm.Script(swSrc, { filename: 'sw.js' });

  // 3. 削除済みの未使用関数・到達不能識別子が js/*.js に残っていないこと（単語境界一致で parseMinutes 等の誤検知を防止）
  const removedSymbols = [
    'isDayScheduleRelatedTaskItem',
    'getAdminTaskPriorityBadge',
    'formatAssigneeSummaryHTML',
    'formatCompactDueBadgeInfo',
    'buildDefaultConcertProgramTemplate',
    'isInstructorOrStaff',
    'parseMin',
    'parseSlotDuration',
    'buildTimeOptions',
    'buildMinuteOptions',
    'ensureEventMemosLoaded',
    'showUndoToast',
    'COMP_SONG_CATEGORIES',
    'canEditCompSongs',
    'computeReverseDayTimes',
    'buildDayTimeOptions',
    'markNotifRead',
    'toDrivePreviewUrl',
    'findActivePracticeSongForRepertoire',
    'findArchivedPracticeSongForRepertoire',
    'tkDigits',
    'tkFindSimilarMilestone',
    'getDateShortLabel',
    'maybeAutoOpenTutorial',
    'ven-detail-sheet-wrap',
    'bindVenueDetailSheetActions'
  ];
  for (const sym of removedSymbols) {
    const re = new RegExp(`(?<![A-Za-z0-9_$])${sym.replace(/-/g, '\\-')}(?![A-Za-z0-9_$])`);
    for (const { file, src } of sources) {
      assert.equal(re.test(src), false, `${file} に削除済みシンボル ${sym} が残っていないこと`);
    }
  }

  // 4. バージョン同期チェック
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const coreSrc = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
  const curVer = pkg.version.replace(/\.0$/, '');
  assert.ok(coreSrc.includes(`const CHOIR_APP_VERSION = '${curVer}';`));
  assert.ok(swSrc.includes(`const ASSET_VERSION = '${curVer}';`));
});

test('v20.161: 会場DBのPC/タブレット表レイアウト簡素化（table-fixed・4列+矢印・line-clamp-2）', () => {
  const venuesJs = fs.readFileSync(path.join(ROOT, 'js/venues.js'), 'utf8');
  const tailwindCss = fs.readFileSync(path.join(ROOT, 'css/tailwind.css'), 'utf8');

  // 1. 新レイアウト構造
  assert.ok(venuesJs.includes('PC / タブレット向けテーブル'));
  assert.ok(venuesJs.includes('data-ven-select="${esc(v.id)}" role="button" tabindex="0"'));
  assert.ok(venuesJs.includes('table-fixed'));
  assert.ok(venuesJs.includes('<colgroup>'));
  assert.ok(venuesJs.includes('line-clamp-2'));
  assert.ok(venuesJs.includes('id="ven-count-label"'));

  // 2. 旧8列ヘッダー削除
  assert.equal(venuesJs.includes('<th class="px-2.5 py-2.5 whitespace-nowrap text-right">定員</th>'), false);
  assert.equal(venuesJs.includes('<th class="px-2.5 py-2.5 whitespace-nowrap">記録</th>'), false);
  assert.equal(venuesJs.includes('<th class="px-2.5 py-2.5 whitespace-nowrap">区分</th>'), false);

  // 3. Tailwindビルド出力確認
  assert.ok(tailwindCss.includes('table-fixed'));
  assert.ok(tailwindCss.includes('line-clamp-2'));
});

test('v20.162: 顧問事務の名簿(advisor_roster)廃止・profiles連携・初期設定クラス番号入力', () => {
  // 1. 期生→学年変換（2026年度: 7期=3年 / 8期=2年 / 9期=1年）
  assert.equal(Pure.computeGradeFromCohort(7, 2026), 3);
  assert.equal(Pure.computeGradeFromCohort(8, 2026), 2);
  assert.equal(Pure.computeGradeFromCohort(9, 2026), 1);
  assert.equal(Pure.computeGradeFromCohort(6, 2026), null);
  assert.equal(Pure.computeGradeFromCohort(10, 2026), null);
  assert.equal(Pure.computeGradeFromCohort(10, 2027), 1);

  // 2. db.members → 顧問事務名簿の変換・ソート・対象判定・人数集計連携
  const linked = Pure.buildAdvisorRosterFromMembers([
    { id: 'adv1', nickname: '顧問A', role: 'advisor', is_approved: true, member_status: 'active', cohort: null },
    { id: 'tr1', nickname: '講師A', role: 'trainer', is_approved: true, member_status: 'active', cohort: null },
    { id: 'unapp', nickname: '未承認', role: 'member', is_approved: false, member_status: 'active', cohort: 9, class_no: 1, seat_no: 1 },
    { id: 'm3', nickname: '佐藤', role: 'member', is_approved: true, member_status: 'active', cohort: 7, class_no: 2, seat_no: 5, part: 'S' },
    { id: 'm1b', nickname: '高橋', role: 'member', is_approved: true, member_status: 'active', cohort: 9, class_no: 1, seat_no: 12, part: 'A' },
    { id: 'm1a', nickname: '青木', role: 'member', is_approved: true, member_status: 'active', cohort: 9, class_no: 1, seat_no: 3, part: 'S' },
    { id: 'm2ret', nickname: '引退生', role: 'member', is_approved: true, member_status: 'retired', cohort: 8, class_no: 3, seat_no: 10 },
    { id: 'mOut', nickname: '卒業生', role: 'member', is_approved: true, member_status: 'active', cohort: 6, class_no: 1, seat_no: 1 },
    { id: 'hp1', nickname: '外部伴奏', role: 'accompanist', is_approved: true, member_status: 'active', cohort: null }
  ], 2026);
  assert.deepEqual([...linked.map(x => x.id)], ['m1a', 'm1b', 'm2ret', 'm3', 'mOut', 'hp1']);
  assert.equal(linked.find(x => x.id === 'm2ret').is_active, false);
  assert.equal(linked.find(x => x.id === 'mOut').is_active, false);
  assert.equal(linked.find(x => x.id === 'hp1').member_group, 'helper');
  assert.equal(linked.find(x => x.id === 'hp1').is_active, true);
  assert.deepEqual({ ...Pure.computeRosterGradeCounts(linked) }, { 1: 2, 2: 0, 3: 1 });

  // 3. 静的検査（旧名簿廃止・初期設定/プロフィール/名簿管理/SQL整合）
  const advisorDocsJs = fs.readFileSync(path.join(ROOT, 'js/advisor_docs.js'), 'utf8');
  const parentAssemblyJs = fs.readFileSync(path.join(ROOT, 'js/parent_assembly.js'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  const coreJs = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
  const migSql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20270101030000_v20_162_profiles_class_seat_and_roster_link.sql'), 'utf8');

  assert.equal(advisorDocsJs.includes("from('advisor_roster')"), false);
  assert.equal(advisorDocsJs.includes('openAdvisorRosterModal'), false);
  assert.equal(advisorDocsJs.includes('adv-roster-btn'), false);
  assert.ok(parentAssemblyJs.includes('getLinkedAdvisorRoster'));

  for (const id of ['su-class-no', 'su-seat-no', 'act-class-no', 'act-seat-no']) {
    assert.ok(indexHtml.includes(`id="${id}"`), `index.html に ${id} が必要`);
  }
  for (const tok of ['p_class_no', 'p_seat_no', 'pe-class-no', 'pe-seat-no', 'data-ros-class', 'data-ros-seat']) {
    assert.ok(appJs.includes(tok), `js/app.js に ${tok} が必要`);
  }
  assert.equal((coreJs.match(/cohort,\s*class_no,\s*seat_no/g) || []).length, 2, 'core.js の profiles select 2箇所に class_no, seat_no が必要');
  assert.ok(migSql.includes('DROP FUNCTION IF EXISTS public.activate_member_profile(text, text, text, integer, text);'));
  assert.ok(migSql.includes('REVOKE ALL ON FUNCTION public.activate_member_profile(text, text, text, integer, text, integer, integer) FROM PUBLIC, anon;'));
});

test('v20.163: 部費・保護者会費徴収案内(振込)・差出人切替・個別集金案内強化・個人情報非混入', () => {
  const P = loadChoirPureContext();

  // 1. デフォルト差出人モード
  assert.equal(P.getDefaultParentSenderMode('parent_club_fee'), 'parent_assoc');
  assert.equal(P.getDefaultParentSenderMode('parent_budget'), 'parent_assoc');
  assert.equal(P.getDefaultParentSenderMode('parent_fee'), 'school');
  assert.equal(P.getDefaultParentSenderMode('parent_notice'), 'school');

  // 2. 追徴金内訳自動計算（丸数字採番・合計・部員数割・端数切上・手動・0名ガード）
  const c1 = P.computeClubFeeBreakdown({
    breakdownItems: [
      { title: '講師謝礼A', formula: '4,500円×8回、10,000円×4回', amount: 76000 },
      { title: '講師謝礼B', formula: '4,500円×8回', amount: 36000 },
      { title: '', formula: '', amount: 0 },
      { title: '参加費・楽譜費', formula: '18,325円+18,525円', amount: 36850 }
    ],
    memberCount: 17,
    roundUnit: 100
  });
  assert.equal(c1.items.length, 3);
  assert.deepEqual([...c1.items.map(x => x.circledNo)], ['①', '②', '③']);
  assert.equal(c1.total, 148850);
  assert.equal(c1.approxPerPerson, 8756);
  assert.equal(c1.perPerson, 8800);
  assert.equal(c1.sumFormulaText, '①＋②＋③＝148,850円');

  const c500 = P.computeClubFeeBreakdown({
    breakdownItems: [{ title: '項目', formula: '', amount: 10000 }],
    memberCount: 6,
    roundUnit: 500
  });
  assert.equal(c500.perPerson, 2000);

  const c1000 = P.computeClubFeeBreakdown({
    breakdownItems: [{ title: '項目', formula: '', amount: 10000 }],
    memberCount: 6,
    roundUnit: 1000
  });
  assert.equal(c1000.perPerson, 2000);

  const cManual = P.computeClubFeeBreakdown({
    breakdownItems: [{ title: '項目', formula: '', amount: 10000 }],
    memberCount: 6,
    roundUnit: 0,
    manualPerPerson: 1500
  });
  assert.equal(cManual.perPerson, 1500);

  const cZero = P.computeClubFeeBreakdown({
    breakdownItems: [{ title: '項目', formula: '', amount: 10000 }],
    memberCount: 0,
    roundUnit: 100,
    manualPerPerson: 3000
  });
  assert.equal(cZero.approxPerPerson, 0);
  assert.equal(cZero.perPerson, 3000);

  // 3. parent_club_fee HTML生成（保護者会名義・XSSエスケープ・学校長名義への切替）
  const clubHtml = P.buildParentDocumentHTML('parent_club_fee', {
    dateText: '令和8年10月　日',
    recipient: '合唱部 1,2年次保護者の皆様へ',
    title: '合唱部保護者会費の追加徴収について',
    body: 'テスト本文<script>alert(1)</script>',
    breakdownHeading: '追徴金内訳',
    breakdownItems: [
      { title: '講師謝礼A<b>x</b>', formula: '4,500円×8回', amount: 76000 },
      { title: '講師謝礼B', formula: '4,500円×8回', amount: 36000 },
      { title: '参加費', formula: '18,325円+18,525円', amount: 36850 }
    ],
    memberCount: 17,
    roundUnit: 100,
    transferDeadline: '12月18日(金)'
  }, {
    school_name: '〇〇高等学校',
    club_name: '合唱部',
    principal_name: '校長テスト',
    advisor_name: '顧問テスト',
    school_phone: '000(000)0000',
    parent_assoc_chair: '代表テスト',
    parent_assoc_bank: {
      bankName: '〇〇銀行',
      bankCode: '0000',
      branchName: '〇〇支店',
      branchCode: '000',
      accountType: '普通預金',
      accountNumber: '0000000',
      accountHolder: '〇〇高等学校合唱部学校活動費',
      accountHolderRep: ''
    }
  });
  assert.ok(clubHtml.includes('合唱部 保護者会'));
  assert.ok(clubHtml.includes('代表　代表テスト'));
  assert.ok(!clubHtml.includes('校 長　校長テスト'), '既定は保護者会名義');
  assert.ok(clubHtml.includes('追徴金内訳'));
  assert.ok(clubHtml.includes('148,850円'));
  assert.ok(clubHtml.includes('8,800円'));
  assert.ok(clubHtml.includes('12月18日(金)までに、1人当たり'));
  assert.ok(clubHtml.includes('＜お振込み先口座＞'));
  assert.ok(clubHtml.includes('〇〇銀行　（銀行コード：0000）'));
  assert.ok(clubHtml.includes('〇〇高等学校合唱部学校活動費'));
  assert.ok(clubHtml.includes('問合せ先'));
  assert.ok(clubHtml.includes('合唱部顧問　顧問テスト'));
  assert.ok(!clubHtml.includes('<script>alert(1)</script>'));
  assert.ok(!clubHtml.includes('<b>x</b>'));

  const clubSchoolHtml = P.buildParentDocumentHTML('parent_club_fee', {
    senderMode: 'school',
    title: '追加徴収について',
    breakdownItems: [{ title: '項目', formula: '', amount: 1000 }],
    memberCount: 1
  }, { school_name: '〇〇高等学校', principal_name: '校長テスト' });
  assert.ok(clubSchoolHtml.includes('〇〇高等学校') && clubSchoolHtml.includes('校 長　校長テスト'));

  // 4. parent_fee 強化（任意品目・キリトリ・取扱者印・手書き空欄・保護者会名義切替）
  const feeSchoolHtml = P.buildParentDocumentHTML('parent_fee', {
    title: '楽譜購入について',
    deadlineLine: '5月22日(金)までに、お子様を通じて納入をお願いいたします。',
    amountBlank: true,
    purpose: '楽譜購入費用として',
    feeItems: [
      { name: '「課題曲」楽譜', priceLine: '1冊 ￥440円' },
      { name: '「自由曲」楽譜', priceLine: '1冊 ￥660円' }
    ]
  }, { school_name: '〇〇高等学校', club_name: '合唱部', principal_name: '校長テスト', advisor_name: '顧問テスト' });
  assert.ok(feeSchoolHtml.includes('「課題曲」楽譜') && feeSchoolHtml.includes('1冊 ￥440円'));
  assert.ok(feeSchoolHtml.includes('キリトリ') && feeSchoolHtml.includes('取扱者印'));
  assert.ok(feeSchoolHtml.includes('￥　　　　　'));
  assert.ok(feeSchoolHtml.includes('5月22日(金)までに、</span>お子様を通じて'));
  assert.ok(feeSchoolHtml.includes('校 長　校長テスト'));

  const feeParentAssocHtml = P.buildParentDocumentHTML('parent_fee', {
    senderMode: 'parent_assoc',
    title: '集金について',
    amount: 2500
  }, { school_name: '〇〇高等学校', club_name: '合唱部', principal_name: '校長テスト', parent_assoc_chair: '代表テスト' });
  assert.ok(feeParentAssocHtml.includes('合唱部 保護者会'));
  assert.ok(feeParentAssocHtml.includes('代表　代表テスト　㊞'));
  assert.ok(!feeParentAssocHtml.includes('校 長　校長テスト'));

  // 5. parent_notice / parent_budget の差出人切替
  const noticePaHtml = P.buildParentDocumentHTML('parent_notice', {
    senderMode: 'parent_assoc',
    title: '行事案内'
  }, { club_name: '合唱部', parent_assoc_chair: '代表テスト', principal_name: '校長テスト' });
  assert.ok(noticePaHtml.includes('代表　代表テスト') && !noticePaHtml.includes('校 長　校長テスト'));

  const budgetSchoolHtml = P.buildParentDocumentHTML('parent_budget', {
    senderMode: 'school',
    title: '予算報告'
  }, { school_name: '〇〇高等学校', principal_name: '校長テスト', parent_assoc_chair: '代表テスト' });
  assert.ok(budgetSchoolHtml.includes('校 長　校長テスト') && !budgetSchoolHtml.includes('代表　代表テスト'));

  // 6. 個人情報非混入＆マイグレーションSQL契約チェック
  const docsJs = fs.readFileSync(path.join(ROOT, 'js/advisor_docs.js'), 'utf8');
  const migSql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20270101040000_v20_163_parent_club_fee_doc.sql'), 'utf8');
  assert.ok(!/0\d{1,3}[-(\s]\d{2,4}[-)\s]\d{4}/.test(docsJs), 'js/advisor_docs.js に実在電話番号パターンを含めない');
  assert.ok(!/(?:県立|市立|都立|府立|道立)(?![^\s<"'`{}]*[〇○])[^\s<"'`{}]{1,12}(?:高校|高等学校)/.test(docsJs), 'js/advisor_docs.js に実在校名パターンを含めない');
  assert.ok(!/銀行コード[：:]\s*[1-9]\d{3}/.test(docsJs), 'js/advisor_docs.js に実在銀行コードを含めない');
  assert.ok(!/口座番号[\s\S]{0,20}[1-9]\d{6}/.test(docsJs), 'js/advisor_docs.js に実在口座番号を含めない');
  assert.ok(migSql.includes('parent_assoc_chair') && migSql.includes('parent_assoc_bank'));
  assert.ok(migSql.includes("'parent_club_fee'"));
  assert.ok(migSql.includes("NOTIFY pgrst, 'reload schema';"));
});

test('v20.164: 生徒会費（県費支出）ブック種別・備品テンプレート・翌年度選択対応', () => {
  const migSql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20270101050000_v20_164_student_council_prefectural.sql'), 'utf8');
  const migReadme = fs.readFileSync(path.join(ROOT, 'supabase/migrations/README.md'), 'utf8');
  assert.ok(migSql.includes("'student_council_prefectural'"), 'SQLに student_council_prefectural が含まれること');
  assert.ok(migSql.includes("NOTIFY pgrst, 'reload schema';"), 'SQLにスキーマ再読込NOTIFYが含まれること');
  assert.ok(migReadme.includes('20270101050000_v20_164_student_council_prefectural.sql'), 'マイグレーションREADMEに追記されていること');

  const accJs = fs.readFileSync(path.join(ROOT, 'js/accounting.js'), 'utf8');
  const accBox = { globalThis: {}, esc: s => String(s ?? ''), getTodayISO: () => '2027-01-01', getFiscalYearFromISO: () => 2026 };
  accBox.globalThis = accBox;
  vm.createContext(accBox);
  vm.runInContext(accJs, accBox);

  const typeObj = accBox.ChoirPure.ACCOUNTING_BOOK_TYPES.find(t => t.id === 'student_council_prefectural');
  assert.ok(typeObj, 'ACCOUNTING_BOOK_TYPES に student_council_prefectural があること');
  assert.equal(typeObj.label, '生徒会費（県費支出・旧枠）');

  const tplObj = accBox.ChoirPure.ACCOUNTING_BOOK_TEMPLATES.find(t => t.key === 'student_council');
  assert.ok(tplObj, 'ACCOUNTING_BOOK_TEMPLATES に student_council（生徒会費（部費））があること');
  assert.equal(tplObj.bookType, 'student_council');
  for (const cat of ['備品購入費', '楽器・機材購入費', '備品修理・保守費']) {
    assert.ok(tplObj.expense.includes(cat), `生徒会費（部費）テンプレの支出科目に ${cat} が含まれること`);
  }

  const years = Array.from(accBox.ChoirPure.getAvailableAccountingYears());
  assert.deepEqual(years, [2027, 2026], '翌年度(defFy + 1)と当年度(defFy)が降順で返ること');

  const avJs = fs.readFileSync(path.join(ROOT, 'js/accounting_vouchers.js'), 'utf8');
  const avBox = { globalThis: {}, esc: s => String(s ?? ''), getTodayISO: () => '2027-01-01' };
  avBox.globalThis = avBox;
  vm.createContext(avBox);
  vm.runInContext(avJs, avBox);
  assert.equal(
    avBox.ChoirPure.resolveDefaultVoucherAccountName({ book_type: 'student_council_prefectural', name: '生徒会費（県費支出）' }),
    '生徒会費'
  );

  const docsJs = fs.readFileSync(path.join(ROOT, 'js/advisor_docs.js'), 'utf8');
  const docsBox = { globalThis: {}, esc: s => String(s ?? ''), getTodayISO: () => '2027-01-01' };
  docsBox.globalThis = docsBox;
  vm.createContext(docsBox);
  vm.runInContext(docsJs, docsBox);
  assert.equal(docsBox.ChoirPure.getLecturerBookTypeShortLabel('student_council_prefectural'), '県費支出');
});

test('v20.165: 合唱部6テンプレ整理・大会登録補助費・案件起点会計起案フロー', () => {
  const migSql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20270101060000_v20_165_student_council_competition.sql'), 'utf8');
  const migReadme = fs.readFileSync(path.join(ROOT, 'supabase/migrations/README.md'), 'utf8');
  assert.ok(migSql.includes("'student_council_competition'"), 'SQLに student_council_competition が含まれること');
  assert.ok(migSql.includes("NOTIFY pgrst, 'reload schema';"), 'SQLにスキーマ再読込NOTIFYが含まれること');
  assert.ok(migReadme.includes('20270101060000_v20_165_student_council_competition.sql'), 'マイグレーションREADMEに追記されていること');

  const accJs = fs.readFileSync(path.join(ROOT, 'js/accounting.js'), 'utf8');
  assert.ok(accJs.includes('id="acc-proposal-btn"') && accJs.includes('function openAccountingProposalModal'), '会計起案・処理ボタンとモーダルが定義されていること');

  const accBox = { globalThis: {}, esc: s => String(s ?? ''), getTodayISO: () => '2027-01-01', getFiscalYearFromISO: () => 2026 };
  accBox.globalThis = accBox;
  vm.createContext(accBox);
  vm.runInContext(accJs, accBox);
  const P = accBox.ChoirPure;

  assert.equal(P.ACCOUNTING_BOOK_TEMPLATES.length, 7, '合唱部標準6種＋カスタムの計7種');
  const findTpl = k => P.ACCOUNTING_BOOK_TEMPLATES.find(t => t.key === k);
  assert.equal(P.normalizeAccountingTemplateCategory(findTpl('student_council_competition').income[0], 'income', 0).budget_amount, 100000);
  assert.equal(P.normalizeAccountingTemplateCategory(findTpl('student_council_concert').income[0], 'income', 0).budget_amount, 50000);
  assert.equal(P.normalizeAccountingTemplateCategory(findTpl('cultural_festival').income[0], 'income', 0).budget_amount, 15000);

  for (const bt of ['student_council', 'student_council_lecturer', 'student_council_concert', 'student_council_competition', 'student_council_prefectural']) {
    assert.equal(P.requiresAccountingVoucherDocument(bt), true, `${bt} は生徒会伝票が必要`);
  }
  assert.equal(P.requiresAccountingVoucherDocument('parents'), false);
  assert.equal(P.requiresAccountingVoucherDocument('cultural_festival'), false);

  assert.equal(P.resolveAccountingProposalAction({ book: { book_type: 'student_council_competition' }, txType: 'expense', paymentStyle: 'normal' }).voucherType, 'voucher_7');
  assert.equal(P.resolveAccountingProposalAction({ book: { book_type: 'student_council' }, txType: 'expense', paymentStyle: 'advance_request' }).voucherType, 'voucher_8_2');
  assert.equal(P.resolveAccountingProposalAction({ book: { book_type: 'student_council' }, txType: 'expense', paymentStyle: 'advisor_advance' }).voucherType, 'voucher_8');
  assert.equal(P.resolveAccountingProposalAction({ book: { book_type: 'student_council' }, txType: 'income', paymentStyle: 'normal' }).voucherType, 'voucher_5');
  assert.equal(P.resolveAccountingProposalAction({ book: { book_type: 'student_council_lecturer' }, txType: 'expense', paymentStyle: 'normal' }).voucherType, 'voucher_8_2');
  assert.equal(P.resolveAccountingProposalAction({ book: { book_type: 'parents' }, txType: 'expense', paymentStyle: 'normal' }).needsVoucher, false);
  assert.equal(P.resolveAccountingProposalAction({ book: { book_type: 'cultural_festival' }, txType: 'expense', paymentStyle: 'normal' }).needsVoucher, false);

  const wallets = P.buildAccountingProposalWalletOptions(
    [
      { id: 'b1', fiscal_year: 2026, book_type: 'student_council_competition', name: '大会登録補助費', carryover_amount: 100000, is_closed: false },
      { id: 'b2', fiscal_year: 2026, book_type: 'parents', name: '保護者会費', carryover_amount: 50000, is_closed: false },
      { id: 'b3', fiscal_year: 2026, book_type: 'student_council', name: '締済ブック', carryover_amount: 10000, is_closed: true },
      { id: 'b4', fiscal_year: 2025, book_type: 'parents', name: '昨年度ブック', carryover_amount: 20000, is_closed: false }
    ],
    [
      { id: 'c1', book_id: 'b1', type: 'expense', name: '大会参加登録料', budget_amount: 100000, is_archived: false }
    ],
    [
      { id: 't1', book_id: 'b1', category_id: 'c1', type: 'expense', status: 'confirmed', entry_kind: 'normal', amount: 30000 },
      { id: 't2', book_id: 'b1', category_id: 'c1', type: 'expense', status: 'planned', entry_kind: 'normal', amount: 20000 }
    ],
    2026
  );
  assert.equal(wallets.length, 2, '指定年度の未締めブックのみ返す');
  assert.equal(wallets[0].book.id, 'b2');
  assert.equal(wallets[0].balance, 50000);
  assert.equal(wallets[0].expenseBudgetTotal, null);
  assert.equal(wallets[0].needsVoucher, false);
  assert.equal(wallets[1].book.id, 'b1');
  assert.equal(wallets[1].balance, 70000);
  assert.equal(wallets[1].projectedBalance, 50000);
  assert.equal(wallets[1].expenseBudgetTotal, 100000);
  assert.equal(wallets[1].expenseRemaining, 50000);
  assert.equal(wallets[1].needsVoucher, true);

  const avJs = fs.readFileSync(path.join(ROOT, 'js/accounting_vouchers.js'), 'utf8');
  const avBox = { globalThis: {}, esc: s => String(s ?? ''), getTodayISO: () => '2027-01-01' };
  avBox.globalThis = avBox;
  vm.createContext(avBox);
  vm.runInContext(avJs, avBox);
  assert.equal(
    avBox.ChoirPure.resolveDefaultVoucherAccountName({ book_type: 'student_council_competition', name: '生徒会費（大会登録補助費）' }),
    '生徒会費'
  );

  const docsJs = fs.readFileSync(path.join(ROOT, 'js/advisor_docs.js'), 'utf8');
  const docsBox = { globalThis: {}, esc: s => String(s ?? ''), getTodayISO: () => '2027-01-01' };
  docsBox.globalThis = docsBox;
  vm.createContext(docsBox);
  vm.runInContext(docsJs, docsBox);
  assert.equal(docsBox.ChoirPure.getLecturerBookTypeShortLabel('student_council_competition'), '大会登録補助');
});

test('v20.166: 点検修正(CSS/二重送信/伝票ゲート/品名・予算残)・顧問専用自動タスク連動・1年生研修統合テンプレ', () => {
  // 1. CSS再ビルド検証（bg-emerald-400 / hover:bg-emerald-300 が含まれること）
  const css = fs.readFileSync(path.join(ROOT, 'css/tailwind.css'), 'utf8');
  assert.ok(css.includes('.bg-emerald-400'), 'css/tailwind.css に .bg-emerald-400 が含まれること');
  assert.ok(css.includes('hover\\:bg-emerald-300'), 'css/tailwind.css に hover:bg-emerald-300 が含まれること');

  // 2. accounting.js 点検修正 & 顧問専用自動タスク純粋ロジック
  const accJs = fs.readFileSync(path.join(ROOT, 'js/accounting.js'), 'utf8');
  assert.ok(accJs.includes('if (saveBtn?.disabled) return;'), '会計起案モーダルに二重送信ガードがあること');
  assert.ok(accJs.includes('requiresAccountingVoucherDocument(book)'), '出納帳の伝票ボタンが生徒会系ブック限定であること');
  assert.ok(accJs.includes('id="acc-prop-auto-task"'), '会計起案モーダルに自動タスク登録チェックがあること');
  assert.ok(accJs.includes('function reconcileAdvisorAutoWorkflowTask('), '会計管理に差分一括同期 reconcileAdvisorAutoWorkflowTask があること');
  assert.ok(accJs.includes('async function autoSyncAdvisorOpsTasksIfNeeded('), '会計管理に自動同期 autoSyncAdvisorOpsTasksIfNeeded があること');

  const accBox = { globalThis: {}, esc: s => String(s ?? ''), getTodayISO: () => '2027-01-02', getFiscalYearFromISO: () => 2026 };
  accBox.globalThis = accBox;
  vm.createContext(accBox);
  vm.runInContext(accJs, accBox);
  const P = accBox.ChoirPure;

  // 新規作成・常に advisor_only: true
  const created = P.mergeAdvisorAutoSubtaskIntoTask(null, {
    item_key: 'acc_voucher:b1:t1',
    title: '[生徒会伝票] テスト',
    due_date: '2027-01-10',
    phase: 'voucher',
    phase_label: '🧾 生徒会伝票 作成・提出'
  }, { kind: 'accounting', fiscalYear: 2026, advisorUid: 'adv-1', nowIso: '2027-01-02T00:00:00Z', newTaskId: 'at1' });
  assert.equal(created.isNew, true);
  assert.equal(created.changed, true);
  assert.equal(created.task.advisor_only, true);
  assert.equal(created.task.status, 'open');
  assert.equal(created.task.due_date, '2027-01-10');
  assert.equal(created.task.subtasks[0].advisor_only, true);

  // 重複 item_key は増殖せずメモ追記のみ
  const dedup = P.mergeAdvisorAutoSubtaskIntoTask(created.task, {
    item_key: 'acc_voucher:b1:t1',
    title: '[生徒会伝票] テスト',
    due_date: '2027-01-10'
  }, { kind: 'accounting', fiscalYear: 2026, advisorUid: 'adv-1', noteAppend: '✓ Drive PDF保存済' });
  assert.equal(dedup.changed, true);
  assert.equal(dedup.task.subtasks.length, 1);
  assert.ok(dedup.task.subtasks[0].description.includes('Drive PDF保存済'));

  // 完了化すると未完了0件になり親も done
  const completed = P.mergeAdvisorAutoSubtaskIntoTask(dedup.task, {
    item_key: 'acc_voucher:b1:t1'
  }, { kind: 'accounting', fiscalYear: 2026, advisorUid: 'adv-1', complete: true, nowIso: '2027-01-03T00:00:00Z' });
  assert.equal(completed.changed, true);
  assert.equal(completed.task.subtasks[0].done, true);
  assert.equal(completed.task.status, 'done');

  // 未完了サブタスクの removeIfOpen 掃除
  const added2 = P.mergeAdvisorAutoSubtaskIntoTask(completed.task, {
    item_key: 'acc_planned:b1:t2',
    title: '[支払予定] テスト2',
    due_date: '2027-01-05'
  }, { kind: 'accounting', fiscalYear: 2026, advisorUid: 'adv-1' });
  assert.equal(added2.task.status, 'open');
  assert.equal(added2.task.due_date, '2027-01-05');
  const removed2 = P.mergeAdvisorAutoSubtaskIntoTask(added2.task, {
    item_key: 'acc_planned:b1:t2'
  }, { kind: 'accounting', fiscalYear: 2026, advisorUid: 'adv-1', removeIfOpen: true });
  assert.equal(removed2.changed, true);
  assert.equal(removed2.task.subtasks.length, 1);
  assert.equal(removed2.task.status, 'done');

  // 遷移先解決（非顧問は null）
  assert.equal(P.resolveAdvisorAutoTaskLink({ item_key: 'acc_voucher:b1:t1' }, { fiscal_year: 2026 }, { isAdvisorUser: false }), null);
  const vLink = P.resolveAdvisorAutoTaskLink({ item_key: 'acc_voucher:b1:t1' }, { fiscal_year: 2026 }, { isAdvisorUser: true });
  assert.equal(vLink.tab, 'accounting');
  assert.equal(vLink.subTab, 'vouchers');
  assert.equal(vLink.bookId, 'b1');
  assert.equal(vLink.txId, 't1');
  const aLink = P.resolveAdvisorAutoTaskLink({ item_key: 'adv_assembly:2026' }, { fiscal_year: 2026 }, { isAdvisorUser: true });
  assert.equal(aLink.tab, 'advisorDocs');
  assert.equal(aLink.subTab, 'assembly');

  // 3. accounting_vouchers.js 品名自動転記 & budgetRemaining
  const avJs = fs.readFileSync(path.join(ROOT, 'js/accounting_vouchers.js'), 'utf8');
  const avBox = { globalThis: {}, esc: s => String(s ?? ''), getTodayISO: () => '2027-01-02' };
  avBox.globalThis = avBox;
  vm.createContext(avBox);
  vm.runInContext(avJs, avBox);
  const draft = avBox.ChoirPure.buildDefaultVoucherDraft({
    voucherType: 'voucher_7',
    book: { id: 'b1', book_type: 'student_council_competition', fiscal_year: 2026, name: '大会登録補助費' },
    tx: { id: 't1', type: 'expense', amount: 15000, summary: 'Nコン参加登録料', counterparty: 'NHK', transaction_date: '2027-01-02', payment_method: 'cash' },
    categories: [],
    fiscalYear: 2026,
    budgetRemaining: '85000'
  });
  assert.equal(draft.items[0].label, 'Nコン参加登録料');
  assert.equal(draft.items[0].amount, '15000');
  assert.equal(draft.budgetRemaining, '85000');

  // 4. admin_task_templates.js 1年生研修＝次年度引継ぎテンプレート
  const tplJs = fs.readFileSync(path.join(ROOT, 'js/admin_task_templates.js'), 'utf8');
  const tplBox = { window: {}, globalThis: {} };
  vm.runInNewContext(tplJs, tplBox);
  const handover = tplBox.window.getDefaultAdminTaskTemplatesConfig().templates.find(t => t.key === 'next_year_handover');
  assert.ok(handover, 'next_year_handover テンプレートが存在すること');
  assert.equal(handover.category, '次年度引継ぎ');
  assert.equal(handover.items.length, 11, '3フェーズ11項目で構成されていること');
  const phases = new Set(handover.items.map(i => i.phase));
  assert.deepEqual([...phases].sort(), ['p1', 'p2', 'p3']);
  assert.equal(tplBox.window.inferAdminTaskTemplateKey('１年生研修'), 'next_year_handover');
  assert.equal(tplBox.window.inferAdminTaskTemplateKey('次年度引継ぎ'), 'next_year_handover');
});

test('v20.167: カスタムテンプレ環境への next_year_handover 自動補完 & タスクそっくり統合ロジック', () => {
  // 1. カスタム保存済み環境でも next_year_handover が自動補完され、deleted_template_keys 指定時は復活しない
  const tplJs = fs.readFileSync(path.join(ROOT, 'js/admin_task_templates.js'), 'utf8');
  const tplBox = { window: {}, globalThis: {} };
  vm.runInNewContext(tplJs, tplBox);
  const supplemented = tplBox.window.normalizeAdminTaskTemplatesConfig({
    version: 1,
    templates: [{ key: 'custom_1', group: 'spot', label: '１年生研修', items: [{ title: '既存項目' }] }]
  });
  assert.ok(supplemented.templates.some(t => t.key === 'next_year_handover'), 'カスタム保存済でも next_year_handover が自動補完されること');
  const suppressed = tplBox.window.normalizeAdminTaskTemplatesConfig({
    version: 1,
    deleted_template_keys: ['next_year_handover'],
    templates: [{ key: 'custom_1', group: 'spot', label: 'カスタム', items: [] }]
  });
  assert.equal(suppressed.templates.some(t => t.key === 'next_year_handover'), false, '明示削除済みの場合は復活しないこと');

  // 2. buildMergedAdminTaskPayload: 全項目保持・ID衝突回避・①〜③フェーズ付与・顧問専用混入防御
  const atJs = fs.readFileSync(path.join(ROOT, 'js/admin_tasks.js'), 'utf8');
  const atBox = { window: {}, globalThis: {}, db: { members: [] } };
  atBox.globalThis = atBox;
  vm.createContext(atBox);
  vm.runInContext(atJs, atBox);
  const mergeFn = atBox.ChoirPure.buildMergedAdminTaskPayload;
  assert.equal(typeof mergeFn, 'function');

  // 公開タスクへ顧問専用タスクを統合するのは拒否
  assert.throws(() => mergeFn(
    { id: 't_pub', title: '公開', advisor_only: false, subtasks: [] },
    { id: 't_adv', title: '顧問専用', advisor_only: true, subtasks: [] }
  ), /顧問のみ表示/);

  const target = {
    id: 'handover_1',
    title: '次年度引継ぎ',
    category: '次年度引継ぎ',
    description: '元の引継ぎメモ',
    due_date: '2027-04-09',
    assignee_ids: ['u1'],
    advisor_only: false,
    status: 'open',
    subtasks: [
      { id: 's1', title: '春休みの長さを決める。', due_date: '2027-02-05', assignee_ids: ['u2'], require_submission: true, description: '春休み詳細メモ' },
      { id: 's2', title: 'コンクール自由曲 候補選抜', due_date: '2027-04-02', assignee_ids: ['u3'], description: '候補選定メモ' }
    ]
  };
  const source = {
    id: 'fresh_1',
    title: '１年生研修 準備',
    category: '年度更新',
    description: 'イベント別テンプレート「１年生研修」から作成',
    due_date: '2027-01-25',
    assignee_ids: ['u4'],
    advisor_only: false,
    status: 'open',
    subtasks: [
      { id: 's1', title: 'アンケート', due_date: '2027-01-08', assignee_ids: ['u5', 'u6'], require_submission: true, description: 'アンケート詳細' },
      { id: 's_a', title: '次年度役職発表', due_date: '2027-02-05', assignee_ids: ['u1'], require_submission: true, description: '発表メモ' }
    ]
  };

  const { mergedTask, importedSubIds } = mergeFn(target, source, {
    applyHandoverPhases: true,
    templateKey: 'next_year_handover',
    category: '次年度引継ぎ'
  });
  assert.equal(importedSubIds.length, 2);
  assert.equal(mergedTask.subtasks.length, 4);
  assert.equal(new Set(mergedTask.subtasks.map(s => s.id)).size, 4, '重複ID s1 が衝突せず採番されること');
  assert.ok(mergedTask.description.includes('元の引継ぎメモ') && mergedTask.description.includes('１年生研修'));
  assert.deepEqual([...mergedTask.assignee_ids].sort(), ['u1', 'u2', 'u3', 'u4', 'u5', 'u6']);
  assert.equal(mergedTask.template_key, 'next_year_handover');

  const byTitle = Object.fromEntries(mergedTask.subtasks.map(s => [s.title, s]));
  assert.equal(byTitle['アンケート'].phase, 'p1');
  assert.equal(byTitle['アンケート'].description, 'アンケート詳細');
  assert.deepEqual([...byTitle['アンケート'].assignee_ids], ['u5', 'u6']);
  assert.equal(byTitle['アンケート'].require_submission, true);
  assert.equal(byTitle['春休みの長さを決める。'].phase, 'p2');
  assert.equal(byTitle['コンクール自由曲 候補選抜'].phase, 'p3');
});

test('v20.168: 保護者会費シミュレーター・予定込着地見込・来年度部費原案HTML・総会逆算・次年度幹部相談テンプレ', () => {
  const P = loadChoirPureContext();

  // 1. computeParentFeeSimulation（通常・赤字繰越・1/2年0名・切り上げ）
  const sim = P.computeParentFeeSimulation({
    grade1Count: 10,
    grade2Count: 8,
    grade3Count: 5,
    grade12UnitPrice: 12000,
    grade3UnitPrice: 3000,
    plannedExpenseTotal: 300000,
    expectedCarryover: -20000,
    otherIncomeTotal: 50000,
    reserveTarget: 30000,
    currentUnitPrice: 12000
  });
  // requiredExpenseWithReserve = 330,000
  // netNeededFromG12 = 330,000 - (-20,000) - 50,000 - 15,000 = 285,000
  // 285,000 / 18 = 15,833.33 -> 15,834
  assert.equal(sim.g12Count, 18);
  assert.equal(sim.totalStudents, 23);
  assert.equal(sim.feeIncomeTotal, 18 * 12000 + 5 * 3000);
  assert.equal(sim.totalIncome, -20000 + 231000 + 50000);
  assert.equal(sim.balance, 261000 - 330000);
  assert.equal(sim.netNeededFromG12, 285000);
  assert.equal(sim.requiredUnitExact, 15834);
  assert.equal(sim.requiredUnit100, 15900);
  assert.equal(sim.requiredUnit500, 16000);
  assert.equal(sim.requiredUnit1000, 16000);
  assert.equal(sim.diffFromCurrent1000, 4000);

  const simZero = P.computeParentFeeSimulation({ grade1Count: 0, grade2Count: 0, grade3Count: 3, plannedExpenseTotal: 50000 });
  assert.equal(simZero.requiredUnitExact, null);
  assert.equal(simZero.requiredUnit1000, null);

  // 2. buildParentFeeScenarios（−3 / 0 / +3、下限0ガード）
  const scenarios = P.buildParentFeeScenarios({
    grade1Count: 2,
    grade2Count: 8,
    grade3Count: 4,
    grade12UnitPrice: 12000,
    grade3UnitPrice: 3000,
    plannedExpenseTotal: 200000,
    expectedCarryover: 0,
    otherIncomeTotal: 0,
    reserveTarget: 0
  }, [-3, 0, 3]);
  assert.equal(scenarios.length, 3);
  assert.equal(scenarios[0].grade1Count, 0, '下限0名でクランプされる');
  assert.equal(scenarios[1].grade1Count, 2);
  assert.equal(scenarios[2].grade1Count, 5);
  assert.ok(scenarios[2].requiredUnit1000 <= scenarios[0].requiredUnit1000, '人数が増えると1人あたり必要額は下がるか同額');

  // 3. buildParentBudgetTableHTML（includePlanned: true の両列＋着地見込＋XSS防御）
  const projHtml = P.buildParentBudgetTableHTML({
    includePlanned: true,
    carryover: 10000,
    incomeWithCarryover: 60000,
    totalExpense: 40000,
    bookBalance: 20000,
    projectedBalance: -30000,
    incomeRows: [{ name: '<img src=x>会費', budget: 50000, amount: 50000, plannedAmount: 50000, note: '' }],
    expenseRows: [{ name: '定演経費', budget: 50000, amount: 40000, plannedAmount: 90000, note: '予定込' }]
  });
  assert.ok(projHtml.includes('予定込見込'));
  assert.ok(projHtml.includes('90,000'));
  assert.ok(projHtml.includes('年度末着地見込残高（予定込）：-30,000 円'));
  assert.ok(!projHtml.includes('<img src=x>会費'));
  assert.ok(projHtml.includes('&lt;img src=x&gt;会費'));

  // 4. buildParentFeeProposalHTML（XSSエスケープ＆シナリオ表）
  const propHtml = P.buildParentFeeProposalHTML({
    nextFiscalYear: 2027,
    grade1Count: 10,
    grade2Count: 8,
    grade3Count: 5,
    grade12UnitPrice: 12000,
    grade3UnitPrice: 3000,
    plannedExpenseTotal: 300000,
    expectedCarryover: -20000,
    otherIncomeTotal: 50000,
    reserveTarget: 30000,
    balance: -69000,
    requiredUnit500: 16000,
    requiredUnit1000: 16000,
    scenarios: [{ label: '<script>s</script>標準', delta: 0, grade1Count: 10, totalStudents: 23, feeIncomeTotal: 231000, balance: -69000, requiredUnit1000: 16000 }]
  });
  assert.ok(propHtml.includes('2027年度 保護者会費（部費）試算'));
  assert.ok(propHtml.includes('16,000 円'));
  assert.ok(!propHtml.includes('<script>s</script>'));
  assert.ok(propHtml.includes('&lt;script&gt;s&lt;/script&gt;標準'));

  // 5. computeParentAssemblyRequiredFee（総会資料予算案からの逆算）
  const req = P.computeParentAssemblyRequiredFee({
    carryover: 20000,
    gradeFees: [
      { label: '１年次生', unitPrice: 12000, count: 10 },
      { label: '2年次生', unitPrice: 12000, count: 10 },
      { label: '3年次生', unitPrice: 3000, count: 6 }
    ],
    extraIncomeItems: [{ label: '生徒会費', amount: 30000 }],
    expenseItems: [
      { label: '学校活動費', amount: 300000, isReserve: false },
      { label: '予備費', amount: 50000, isReserve: true }
    ]
  });
  // netNeededFromG12 = 300,000 - 20,000 - 30,000 - 18,000 = 232,000 / 20 = 11,600
  assert.equal(req.g12Count, 20);
  assert.equal(req.requiredUnitExact, 11600);
  assert.equal(req.requiredUnit500, 12000);
  assert.equal(req.requiredUnit1000, 12000);
  assert.equal(req.delta3Amount, 36000);

  // 6. admin_task_templates.js（次年度幹部相談＆定演後早期提示）
  const tplJs = fs.readFileSync(path.join(ROOT, 'js/admin_task_templates.js'), 'utf8');
  const tplBox = { window: {}, globalThis: {} };
  vm.runInNewContext(tplJs, tplBox);
  const cfg = tplBox.window.normalizeAdminTaskTemplatesConfig({ version: 1, templates: [] });
  const handover = cfg.templates.find(t => t.key === 'next_year_handover');
  const yearEnd = cfg.templates.find(t => t.key === 'advisor_year_end_accounting');
  assert.ok(handover && handover.items.some(it => it.key === 'nh_p2_budget_consult'), 'next_year_handover に次年度幹部相談があること');
  const consultItem = handover.items.find(it => it.key === 'nh_p2_budget_consult');
  assert.ok(!/口座|追徴|監査/.test(`${consultItem.title} ${consultItem.note}`), '公開テンプレに顧問機密語句が混入していないこと');
  assert.ok(yearEnd && yearEnd.items.some(it => /次年度幹部/.test(it.title)), '顧問専用年度末テンプレに次年度幹部相談があること');
  assert.ok(yearEnd && yearEnd.items.some(it => /定演後の今年度収支確定見込を保護者会へ早期提示/.test(it.title)), '顧問専用年度末テンプレに定演後早期提示があること');
});

test('v20.169: 会計/顧問文書自動タスク同期・講師次回来校日スライド・サブタスク顧問のみ一括仕分け', () => {
  const accJs = fs.readFileSync(path.join(ROOT, 'js/accounting.js'), 'utf8');
  const docsJs = fs.readFileSync(path.join(ROOT, 'js/advisor_docs.js'), 'utf8');
  const atJs = fs.readFileSync(path.join(ROOT, 'js/admin_tasks.js'), 'utf8');

  // 手動一括タスク化ボタンが撤去され、自動同期が組み込まれていること
  assert.ok(!accJs.includes('id="acc-sync-tasks-btn"'), 'accounting.js から手動ボタンが撤去されていること');
  assert.ok(!docsJs.includes('id="adv-sync-tasks-btn"'), 'advisor_docs.js から手動ボタンが撤去されていること');
  assert.ok(accJs.includes("source: 'accounting_load'"), 'accounting読込時に自動同期が走ること');
  assert.ok(docsJs.includes("source: 'advisor_docs_load'"), 'advisorDocs読込時に自動同期が走ること');
  assert.ok(atJs.includes("source: 'admin_tasks_view'"), 'adminTasks表示時に自動同期が走ること');

  // UI: サブタスク単体クイック切替 & 一括仕分け導線
  assert.ok(atJs.includes('at-sub-adv-quick-btn'), 'サブタスク単体クイック鍵ボタンがあること');
  assert.ok(atJs.includes('atask-bulk-adv-btn'), 'タスク展開部に一括仕分けボタンがあること');
  assert.ok(atJs.includes('id="atd-sub-adv-bulk-btn"'), '親詳細モーダルに一括仕分けボタンがあること');

  const accBox = { globalThis: {}, esc: s => String(s ?? ''), getTodayISO: () => '2027-01-10', getFiscalYearFromISO: () => 2026 };
  accBox.globalThis = accBox;
  vm.createContext(accBox);
  vm.runInContext(accJs, accBox);
  const A = accBox.ChoirPure;

  // 1. isLecturerHonorariumPlannedTx
  const bookParents = { id: 'b_par', book_type: 'parents', fiscal_year: 2026, name: '保護者会費', is_closed: false };
  const bookLec = { id: 'b_lec', book_type: 'student_council_lecturer', fiscal_year: 2026, name: '生徒会費（講師）', is_closed: false };
  const catMap = new Map([['c_sharei', '謝礼'], ['c_hall', '会場費']]);
  assert.equal(A.isLecturerHonorariumPlannedTx({ status: 'planned', entry_kind: 'normal', type: 'expense', category_id: 'c_hall', summary: '定演ホール' }, bookParents, catMap), false);
  assert.equal(A.isLecturerHonorariumPlannedTx({ status: 'planned', entry_kind: 'normal', type: 'expense', category_id: 'c_sharei', summary: '指導' }, bookParents, catMap), true);
  assert.equal(A.isLecturerHonorariumPlannedTx({ status: 'planned', entry_kind: 'normal', type: 'expense', category_id: 'c_hall', summary: '小林さん' }, bookLec, catMap), true);
  assert.equal(A.isLecturerHonorariumPlannedTx({ status: 'confirmed', entry_kind: 'normal', type: 'expense', category_id: 'c_sharei', summary: '講師謝礼' }, bookLec, catMap), false);

  // 2. resolveNextLecturerVisitDate（過去＋未来→最短未来、当日採用、カレンダー反映、未来なしフォールバック）
  const v1 = A.resolveNextLecturerVisitDate({
    lecturerName: '山田 太郎',
    plannedDates: ['2027-01-05', '2027-01-18', '2027-01-25'],
    calendarItems: [
      { target_date: '2027-01-14', summary: '山田先生レッスン', sync_state: 'synced' },
      { target_date: '2027-01-12', summary: '山田先生（削除済）', sync_state: 'calendar_deleted' }
    ],
    todayIso: '2027-01-10'
  });
  assert.equal(v1.nextDate, '2027-01-14', '削除済カレンダーを除外し最短未来日を返す');
  assert.equal(v1.isFuture, true);
  assert.equal(v1.lastPastDate, '2027-01-05');

  const vToday = A.resolveNextLecturerVisitDate({
    lecturerName: '山田 太郎',
    plannedDates: ['2027-01-10', '2027-01-20'],
    todayIso: '2027-01-10'
  });
  assert.equal(vToday.nextDate, '2027-01-10', '当日来校日はそのまま採用される');

  const vSlid = A.resolveNextLecturerVisitDate({
    lecturerName: '山田 太郎',
    plannedDates: ['2027-01-10', '2027-01-20'],
    todayIso: '2027-01-11'
  });
  assert.equal(vSlid.nextDate, '2027-01-20', '来校日経過後は次回来校日へスライドする');

  const vPastOnly = A.resolveNextLecturerVisitDate({
    lecturerName: '山田 太郎',
    plannedDates: ['2026-12-20', '2027-01-05'],
    todayIso: '2027-01-10'
  });
  assert.equal(vPastOnly.nextDate, '');
  assert.equal(vPastOnly.isFuture, false);
  assert.equal(vPastOnly.lastPastDate, '2027-01-05');

  // 3. buildPendingAccountingAutoSubtasks & buildPendingDocsAutoSubtasks（重複排除・集約）
  const accBuilt = A.buildPendingAccountingAutoSubtasks({
    books: [bookParents, bookLec],
    categories: [
      { id: 'c_sharei', name: '謝礼' },
      { id: 'c_hall', name: '会場費' }
    ],
    transactions: [
      { id: 'tx_hall', book_id: 'b_par', category_id: 'c_hall', transaction_date: '2027-01-20', type: 'expense', status: 'planned', entry_kind: 'normal', amount: 50000, summary: 'ホール設備' },
      { id: 'tx_adv', book_id: 'b_par', category_id: 'c_hall', transaction_date: '2027-01-08', type: 'expense', status: 'confirmed', entry_kind: 'normal', amount: 3000, summary: '消耗品', payment_method: 'advisor_advance', reimbursement_status: 'pending' },
      { id: 'tx_lec1', book_id: 'b_lec', category_id: 'c_sharei', transaction_date: '2027-01-05', type: 'expense', status: 'planned', entry_kind: 'normal', amount: 4500, summary: '講師謝礼', counterparty: '小林祇龍' },
      { id: 'tx_lec2', book_id: 'b_lec', category_id: 'c_sharei', transaction_date: '2027-01-15', type: 'expense', status: 'planned', entry_kind: 'normal', amount: 4500, summary: '講師謝礼', counterparty: '小林祇龍' }
    ],
    fiscalYear: 2026
  });
  assert.equal(accBuilt.desired.length, 2, '講師謝礼予定は acc_planned に重複生成されない');
  assert.deepEqual([...accBuilt.desired.map(x => x.item_key)].sort(), ['acc_planned:b_par:tx_hall', 'acc_reimb:b_par:tx_adv']);
  assert.equal(accBuilt.lecturerPlannedTxIds.size, 2);

  const docsBuilt = A.buildPendingDocsAutoSubtasks({
    plannedLecturerTxs: [
      { id: 'tx_lec1', book_id: 'b_lec', transaction_date: '2027-01-05', status: 'planned', amount: 4500, counterparty: '小林祇龍' },
      { id: 'tx_lec2', book_id: 'b_lec', transaction_date: '2027-01-15', status: 'planned', amount: 4500, counterparty: '小林祇龍' }
    ],
    books: [bookLec],
    collections: [{ id: 'col_1', title: '楽譜代徴収', event_date: '2027-01-22', linked_accounting_tx_id: null }],
    calendarItems: [],
    todayIso: '2027-01-10'
  });
  assert.equal(docsBuilt.length, 2);
  const lecTask = docsBuilt.find(x => x.item_key === 'adv_lec_unpaid:b_lec:小林祇龍');
  assert.ok(lecTask, '講師×会計ルート単位で1タスクに集約される');
  assert.equal(lecTask.due_date, '2027-01-15', '今日以降の最短来校日が期限になる');
  assert.ok(lecTask.title.includes('未払2件 / 計9,000円'));
  assert.equal(lecTask.reopen, true);

  // 4. reconcileAdvisorAutoWorkflowTask（空スキップ・新規・差分なし・保護・自動完了・旧重複削除・再オープン）
  const emptyRec = A.reconcileAdvisorAutoWorkflowTask(null, [], { kind: 'accounting', fiscalYear: 2026 });
  assert.equal(emptyRec.changed, false);
  assert.equal(emptyRec.task, null);

  const first = A.reconcileAdvisorAutoWorkflowTask(null, accBuilt.desired, {
    kind: 'accounting',
    fiscalYear: 2026,
    advisorUid: 'adv-1',
    nowIso: '2027-01-10T00:00:00Z',
    newTaskId: 'at_acc'
  });
  assert.equal(first.isNew, true);
  assert.equal(first.changed, true);
  assert.equal(first.task.subtasks.length, 2);

  // 差分なし
  const noop = A.reconcileAdvisorAutoWorkflowTask(first.task, accBuilt.desired, {
    kind: 'accounting',
    fiscalYear: 2026,
    advisorUid: 'adv-1'
  });
  assert.equal(noop.changed, false);

  // 保護対象（acc_voucher:）＆旧重複（acc_planned:b_lec:tx_lec1）の掃除＆処理済の自動完了
  const mixedExisting = {
    ...first.task,
    subtasks: [
      ...first.task.subtasks,
      { id: 'sv', item_key: 'acc_voucher:b_lec:v1', title: '[生徒会伝票] 保護対象', done: false, advisor_only: true },
      { id: 'so', item_key: 'acc_planned:b_lec:tx_lec1', title: '[支払予定] 旧講師重複', done: false, advisor_only: true }
    ]
  };
  const reconciled = A.reconcileAdvisorAutoWorkflowTask(mixedExisting, [accBuilt.desired[0]], {
    kind: 'accounting',
    fiscalYear: 2026,
    advisorUid: 'adv-1',
    nowIso: '2027-01-11T00:00:00Z',
    removeObsoleteKeys: sub => String(sub?.item_key || '') === 'acc_planned:b_lec:tx_lec1'
  });
  assert.equal(reconciled.changed, true);
  assert.ok(reconciled.task.subtasks.some(s => s.item_key === 'acc_voucher:b_lec:v1' && !s.done), '管理対象外サブタスクは保持される');
  assert.ok(!reconciled.task.subtasks.some(s => s.item_key === 'acc_planned:b_lec:tx_lec1'), '旧講師重複は削除される');
  const completedReimb = reconciled.task.subtasks.find(s => s.item_key === 'acc_reimb:b_par:tx_adv');
  assert.equal(completedReimb.done, true, '元データが消えた立替精算は自動完了される');
  assert.ok(completedReimb.description.includes('自動同期により完了'));

  // 完了済の講師タスクが再発生（reopen: true）したら未完了へ戻る
  const doneDocs = {
    id: 'at_doc',
    template_key: 'advisor_auto_docs_ops',
    fiscal_year: 2026,
    advisor_only: true,
    status: 'done',
    subtasks: [
      { id: 'sl', item_key: 'adv_lec_unpaid:b_lec:小林祇龍', title: '旧', done: true, done_by: 'adv-1', done_at: '2027-01-01T00:00:00Z', due_date: '2027-01-01', advisor_only: true }
    ]
  };
  const reopened = A.reconcileAdvisorAutoWorkflowTask(doneDocs, [lecTask], {
    kind: 'docs',
    fiscalYear: 2026,
    advisorUid: 'adv-1'
  });
  assert.equal(reopened.changed, true);
  assert.equal(reopened.task.status, 'open');
  assert.equal(reopened.task.subtasks[0].done, false);
  assert.equal(reopened.task.subtasks[0].due_date, '2027-01-15');

  // 5. applySubtaskAdvisorOnlySelection
  const atBox = { window: {}, globalThis: {}, db: { members: [] } };
  atBox.globalThis = atBox;
  vm.createContext(atBox);
  vm.runInContext(atJs, atBox);
  const sampleTask = {
    id: 't1',
    title: '定演準備',
    advisor_only: false,
    subtasks: [
      { id: 's1', title: 'プログラム印刷', assignee_ids: ['u1'], description: '生徒担当', advisor_only: false },
      { id: 's2', title: '外部業者振込', assignee_ids: ['adv1'], description: '請求書確認', advisor_only: false },
      { id: 's3', title: 'ホール契約書押印', assignee_ids: [], description: '校長決裁', advisor_only: true }
    ]
  };
  const selRes = atBox.ChoirPure.applySubtaskAdvisorOnlySelection(sampleTask, ['s2', 's3']);
  assert.equal(selRes.changedCount, 1);
  assert.equal(selRes.task.advisor_only, false, '親タスクの公開状態は維持される');
  assert.equal(selRes.task.subtasks[0].advisor_only, false);
  assert.equal(selRes.task.subtasks[1].advisor_only, true);
  assert.equal(selRes.task.subtasks[1].description, '請求書確認', '他フィールドが維持される');
  assert.equal(selRes.task.subtasks[2].advisor_only, true);
});

test('v20.170: 自動タスク永続化・ジャンプ整合・抽出条件統一・削除掃除・部費シミュレーター部分更新・顧問のみ一括保護', async () => {
  const accJs = fs.readFileSync(path.join(ROOT, 'js/accounting.js'), 'utf8');
  const avJs = fs.readFileSync(path.join(ROOT, 'js/accounting_vouchers.js'), 'utf8');
  const advJs = fs.readFileSync(path.join(ROOT, 'js/advisor_docs.js'), 'utf8');
  const atJs = fs.readFileSync(path.join(ROOT, 'js/admin_tasks.js'), 'utf8');

  const accBox = { window: {}, globalThis: {}, db: { members: [] }, console };
  accBox.globalThis = accBox;
  vm.createContext(accBox);
  vm.runInContext(accJs, accBox);
  const A = accBox.ChoirPure;

  // 1. mergeAdvisorAutoSubtaskIntoTask: 最後の未完了を complete / removeIfOpen で親 status='done' かつ due_date=null
  const baseOpen = {
    id: 'at_acc_1',
    template_key: 'advisor_auto_accounting_ops',
    fiscal_year: 2026,
    advisor_only: true,
    status: 'open',
    due_date: '2027-01-15',
    subtasks: [
      { id: 's1', item_key: 'acc_planned:b1:t1', title: '支払予定', due_date: '2027-01-15', done: false, advisor_only: true }
    ]
  };
  const compRes = A.mergeAdvisorAutoSubtaskIntoTask(baseOpen, {}, {
    kind: 'accounting', fiscalYear: 2026, advisorUid: 'adv-1', itemKey: 'acc_planned:b1:t1', complete: true, nowIso: '2027-01-16T00:00:00Z'
  });
  assert.equal(compRes.changed, true);
  assert.equal(compRes.task.status, 'done');
  assert.equal(compRes.task.due_date, null);
  assert.equal(compRes.task.subtasks[0].done, true);

  const remRes = A.mergeAdvisorAutoSubtaskIntoTask(baseOpen, {}, {
    kind: 'accounting', fiscalYear: 2026, advisorUid: 'adv-1', itemKey: 'acc_planned:b1:t1', removeIfOpen: true, nowIso: '2027-01-16T00:00:00Z'
  });
  assert.equal(remRes.changed, true);
  assert.equal(remRes.task.status, 'done');
  assert.equal(remRes.task.due_date, null);
  assert.equal(remRes.task.subtasks.length, 0);

  // 2. resolveAdvisorAutoTaskLink: adv_lec_unpaid の bookId/lecturerName 抽出、adv_doc / acc_voucher_doc の docId
  const lecLink = A.resolveAdvisorAutoTaskLink({ item_key: 'adv_lec_unpaid:b_lec:小林祇龍' }, { fiscal_year: 2026 }, { isAdvisorUser: true });
  assert.equal(lecLink.bookId, 'b_lec');
  assert.equal(lecLink.lecturerName, '小林祇龍');
  const legacyLecLink = A.resolveAdvisorAutoTaskLink({ item_key: 'adv_lec_unpaid:2027-01:小林祇龍' }, { fiscal_year: 2026 }, { isAdvisorUser: true });
  assert.equal('bookId' in legacyLecLink, false);
  const docLink = A.resolveAdvisorAutoTaskLink({ item_key: 'adv_doc:circulation:doc_9' }, { fiscal_year: 2026 }, { isAdvisorUser: true });
  assert.equal(docLink.subTab, 'kian');
  assert.equal(docLink.docType, 'circulation');
  assert.equal(docLink.docId, 'doc_9');
  const vDocLink = A.resolveAdvisorAutoTaskLink({ item_key: 'acc_voucher_doc:vd_3' }, { fiscal_year: 2026 }, { isAdvisorUser: true });
  assert.equal(vDocLink.docId, 'vd_3');

  // 3. persistAdvisorAutoTaskRow 契約: 既存行更新は updated_at 条件付き直接UPDATEで done/status/reopen を永続化
  assert.ok(accJs.includes('async function persistAdvisorAutoTaskRow('), 'persistAdvisorAutoTaskRow が定義されている');
  assert.ok(accJs.includes("sb.from('admin_tasks').update(updateCols).eq('id', curTask.id).eq('advisor_only', true).eq('updated_at', curTask.updated_at).select('*')"), '楽観ロック条件 updated_at と .select(*) が付与されている');
  assert.ok(accJs.includes('if (bothSynced) {'), '両側同期完了時のみ :all クールダウンを更新する');

  // 4. モック検証: 既存行UPDATEが done=true / status='done' を送信し save_admin_task_atomic を呼ばないこと
  let rpcCalled = 0;
  let updatedPayload = null;
  let eqArgs = [];
  const mockBox = {
    window: {}, globalThis: {}, console,
    db: { members: [], adminTasks: [] },
    markLocalWrite: () => {},
    upsertByIdInArray: (arr, item) => [item],
    renderDesktopSidebar: () => {},
    renderMobileNav: () => {},
    sb: {
      rpc: async () => { rpcCalled += 1; return { data: { ok: true } }; },
      from: () => ({
        update: (cols) => {
          updatedPayload = cols;
          const chain = {
            eq: (k, v) => { eqArgs.push([k, v]); return chain; },
            select: async () => ({ data: [{ id: 'at_acc_1', ...cols }], error: null })
          };
          return chain;
        }
      })
    }
  };
  mockBox.globalThis = mockBox;
  vm.createContext(mockBox);
  vm.runInContext(accJs, mockBox);
  const persistRes = await vm.runInContext(
    `persistAdvisorAutoTaskRow(${JSON.stringify(compRes)}, ${JSON.stringify({ ...baseOpen, updated_at: '2027-01-15T00:00:00Z' })}, 'adv-1')`,
    mockBox
  );
  assert.equal(rpcCalled, 0, '既存自動タスク更新では save_admin_task_atomic を呼ばない');
  assert.equal(updatedPayload.status, 'done');
  assert.equal(updatedPayload.due_date, null);
  assert.equal(updatedPayload.subtasks[0].done, true);
  assert.deepEqual(eqArgs, [['id', 'at_acc_1'], ['advisor_only', true], ['updated_at', '2027-01-15T00:00:00Z']]);
  assert.equal(persistRes.saved.status, 'done');

  // 5. ジャンプ・抽出条件・削除連動・一括保存保護・部費シミュレーター部分更新の契約検査
  assert.ok(atJs.includes('ACC_STATE.filterMonth = \'all\';') && atJs.includes('ACC_STATE.filterKeyword = \'\';'), '会計ジャンプ時に旧フィルタをリセット');
  assert.ok(atJs.includes('jumpFromTask: true'), '顧問文書ジャンプは __ADV_DOC_PREFILL__ 経由で異年度再読込を通す');
  assert.ok(atJs.includes('expectedUpdatedAt: t.updated_at') && atJs.includes('preserveSubExecFields: true'), 'サブタスク顧問のみ一括保存に楽観ロック＋実行値保護');
  assert.ok(avJs.includes('pendingOpenDocId') && avJs.includes('itemKey: `acc_voucher_doc:${deletedDocId}`'), '伝票ジャンプ待機と削除時自動サブタスク除去');
  assert.ok(advJs.includes('openBookIdSet.has(String(t.book_id') && advJs.includes('book_id.in.(${lecBookIds.join(\',\')})'), '講師予定抽出条件が未締め＋student_council_lecturer込みで一致');
  assert.ok(advJs.includes('if (pf.jumpFromTask)'), 'applyAdvisorDocPrefillIfAny が jumpFromTask を処理');
  assert.equal((advJs.match(/removeIfOpen:\s*true/g) || []).length, 4, '顧問文書/徴収シート削除4箇所で removeIfOpen: true を呼ぶ');
  assert.ok(accJs.includes('function renderParentFeeSimResultsHTML(') && accJs.includes('id="acc-fsim-results-area"'), '部費シミュレーター結果領域が部分更新化されている');
  const bindFeeSimMatch = accJs.match(/const bindFeeSimInput = [\s\S]*?\n  \};/);
  assert.ok(bindFeeSimMatch && !bindFeeSimMatch[0].includes('renderView()'), 'bindFeeSimInput は input/change で全体 renderView() を呼ばない');
});

test('v20.171: サイドメニュー3枠分離（部員管理・会計/顧問事務・アプリ設定）、自動タスク遷移フォールバック、固定ポップアップ移動防止', () => {
  const appJs = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  const coreJs = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
  const atJs = fs.readFileSync(path.join(ROOT, 'js/admin_tasks.js'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

  // 1. サイドメニュー分離
  assert.ok(appJs.includes("id: 'members'") && appJs.includes("label: '👥 部員管理'"), '部員管理グループが存在する');
  assert.ok(appJs.includes("id: 'advisorOps'") && appJs.includes("label: '💼 会計・顧問事務'"), '会計・顧問事務グループが分離されている');
  assert.ok(appJs.includes("id: 'settings'") && appJs.includes("label: '⚙️ アプリ設定'"), 'アプリ設定グループが分離されている');
  assert.ok(!appJs.includes("label: '⚙️ 部活管理・設定'"), '旧混合グループ名が解消されている');
  assert.ok(indexHtml.includes('id="drawer-profile-btn"') && indexHtml.includes('>👤 プロフィール</button>'), 'モバイルドロワー下部表記がプロフィールへ整理されている');

  // 2. 事務タスク自動リンク遷移
  assert.ok(atJs.includes('const switchTab = async targetTab =>') && atJs.includes("handleNavMenuAction(targetTab, '', '')"), '自動タスクジャンプが handleNavMenuAction / renderView へ確実に遷移する');

  // 3. 固定ポップアップ（会計追加等）のドラッグ・画面ずれ抑止
  assert.ok(indexHtml.includes('#modal-overlay.modal-overlay-fixed') && indexHtml.includes('top: var(--vv-top, 0px) !important;'), '固定モーダルが visualViewport 座標へロックされている');
  assert.ok(coreJs.includes("rootStyle.setProperty('--vv-top'") && coreJs.includes("modal-overlay-fixed"), 'visualViewport 座標同期と modal-overlay-fixed 切替が実装されている');
  assert.ok(!coreJs.includes("el.scrollIntoView({ block: 'center', behavior: 'smooth' })"), '画面全体のズレを起こす scrollIntoView が撤去されている');
  assert.ok(coreJs.includes("modalOverlay.addEventListener('touchmove'") && coreJs.includes("modalOverlay.addEventListener('dragstart'"), 'ドラッグ・横揺れ・端ゴムバンド抑止リスナーが実装されている');
});

test('v20.172: 会計明細の財布（会計ブック）選択・5候補名標準化・全会計一覧＆表形式出納帳', () => {
  const accJs = fs.readFileSync(path.join(ROOT, 'js/accounting.js'), 'utf8');
  const atJs = fs.readFileSync(path.join(ROOT, 'js/admin_tasks.js'), 'utf8');

  const accBox = { globalThis: {}, esc: s => String(s ?? ''), getTodayISO: () => '2027-01-02' };
  accBox.globalThis = accBox;
  vm.createContext(accBox);
  vm.runInContext(accJs, accBox);
  const defaultNames = accBox.ChoirPure.ACCOUNTING_BOOK_TEMPLATES.map(t => t.defaultName);
  for (const name of ['生徒会費', '生徒会費（講師用）', '生徒会費（定期演奏会補助費）', '文化祭で使えるお金', '保護者会費']) {
    assert.ok(defaultNames.includes(name), `ACCOUNTING_BOOK_TEMPLATES に defaultName「${name}」がある`);
  }

  assert.ok(accJs.includes('id="acc-tx-book"'), '明細追加・編集モーダルに財布（会計ブック）選択がある');
  assert.ok(accJs.includes('id="acc-tx-manage-cats"'), '明細モーダルに科目追加・変更導線がある');
  assert.ok(accJs.includes('id="acc-all-books-tab"') && accJs.includes('📚 全会計一覧'), '全会計一覧タブが存在する');
  assert.ok(accJs.includes('財布（会計ブック）') && accJs.includes('acc-jump-book-btn'), '表形式出納帳に財布列と帳簿ジャンプ導線がある');
  assert.ok(atJs.includes('ACC_STATE.allBooksView = false;'), '自動タスクからの会計ジャンプ時に単一ブック表示へ切り替える');
});

test('v20.173: 未登録アカウントの事前作成＆初回登録時の本人紐づけ確認（これあなたですか？）', () => {
  const migSql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20270102010000_v20_173_placeholder_members_and_claim.sql'), 'utf8');
  const migReadme = fs.readFileSync(path.join(ROOT, 'supabase/migrations/README.md'), 'utf8');
  const coreJs = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');

  // 1. SQLマイグレーション契約
  for (const sym of [
    'is_placeholder',
    'auth_user_id',
    'absences_member_id_profiles_fkey',
    'app.choirlog_claim_merge',
    'advisor_create_placeholder_member',
    'needs_claim_confirm',
    'p_claim_placeholder_id',
    'p_skip_claim',
    'claim_placeholder_profile'
  ]) {
    assert.ok(migSql.includes(sym), `v20.173 SQL に ${sym} が含まれること`);
  }
  assert.ok(migReadme.includes('20270102010000_v20_173_placeholder_members_and_claim.sql'), 'README.md に v20.173 マイグレーションが記載されていること');

  // 2. フロントエンド契約
  assert.ok(coreJs.includes('is_placeholder'), 'js/core.js が profiles.is_placeholder を取得すること');
  assert.ok(appJs.includes('advisor_create_placeholder_member'), 'js/app.js が事前作成RPCを呼び出すこと');
  assert.ok(appJs.includes('⏳ 本人未登録'), 'js/app.js に本人未登録バッジ・フィルタがあること');
  assert.ok(appJs.includes('!m.is_placeholder'), 'パスワード再設定候補から事前作成アカウントを除外すること');
  assert.ok(appJs.includes('function promptPlaceholderClaimDecision(') && appJs.includes('これあなたですか？'), '本人紐づけ確認ダイアログが存在すること');
  assert.equal((appJs.match(/promptPlaceholderClaimDecision\(/g) || []).length, 3, '定義1箇所＋signup/activate両フォームの計3箇所で promptPlaceholderClaimDecision が使われていること');
});

test('v20.174: 特別講師の記号必須ゲート・来校申請・承認時4箇所一括反映（カレンダー/予定/会計財布/タスク）', () => {
  const P = loadChoirPureContext();
  const migSql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20270102020000_v20_174_lecturer_visit_requests.sql'), 'utf8');
  const migReadme = fs.readFileSync(path.join(ROOT, 'supabase/migrations/README.md'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  const advJs = fs.readFileSync(path.join(ROOT, 'js/advisor_docs.js'), 'utf8');
  const todayJs = fs.readFileSync(path.join(ROOT, 'js/today_plans.js'), 'utf8');

  // 1. 純粋判定ロジック（外部講師判定・記号必須ゲート判定）
  assert.equal(P.isExternalLecturerProfile({ role: 'trainer', cohort: null, member_status: 'active' }), true);
  assert.equal(P.needsExternalLecturerSymbolSetup({ role: 'trainer', cohort: null, calendar_mark: '', member_status: 'active' }), true);
  assert.equal(P.needsExternalLecturerSymbolSetup({ role: 'trainer', cohort: null, calendar_mark: '☘', member_status: 'active' }), false);
  assert.equal(P.isExternalLecturerProfile({ role: 'accompanist', cohort: null, member_status: 'active' }), true);
  assert.equal(P.needsExternalLecturerSymbolSetup({ role: 'accompanist', cohort: null, calendar_mark: '', member_status: 'active' }), true);
  assert.equal(P.isExternalLecturerProfile({ role: 'accompanist', cohort: 10, member_status: 'active' }), false);
  assert.equal(P.needsExternalLecturerSymbolSetup({ role: 'accompanist', cohort: 10, calendar_mark: '', member_status: 'active' }), false);
  assert.equal(P.needsExternalLecturerSymbolSetup({ role: 'advisor', cohort: null, calendar_mark: '', member_status: 'active' }), false);
  assert.equal(P.needsExternalLecturerSymbolSetup({ role: 'member', cohort: 10, calendar_mark: '', member_status: 'active' }), false);

  // 2. SQLマイグレーション契約
  for (const sym of [
    'lecturer_visit_requests',
    'save_my_lecturer_calendar_mark',
    'submit_lecturer_visit_request',
    'cancel_my_lecturer_visit_request',
    'review_lecturer_visit_request_atomic',
    'calendar_outbox',
    'daily_plans',
    'accounting_transactions',
    'admin_tasks'
  ]) {
    assert.ok(migSql.includes(sym), `v20.174 SQL に ${sym} が含まれること`);
  }
  assert.ok(migReadme.includes('20270102020000_v20_174_lecturer_visit_requests.sql'), 'README.md に v20.174 が記載されていること');

  // 3. submit RPC が承認前に 4テーブルへ書き込まないこと
  const submitFn = migSql.match(/CREATE OR REPLACE FUNCTION public\.submit_lecturer_visit_request[\s\S]*?\$function\$;/);
  assert.ok(submitFn, 'submit_lecturer_visit_request 定義があること');
  for (const forbidden of ['INSERT INTO public.calendar_outbox', 'INSERT INTO public.daily_plans', 'INSERT INTO public.accounting_transactions', 'INSERT INTO public.admin_tasks']) {
    assert.ok(!submitFn[0].includes(forbidden), `submit_lecturer_visit_request は承認前に ${forbidden} を実行しないこと`);
  }

  // 4. フロントエンド契約
  assert.ok(appJs.includes('function openMandatoryLecturerSymbolGateModal(') && appJs.includes('lockClose: true'), '記号未設定時の必須モーダルが存在すること');
  assert.ok(appJs.includes('calendar_mark: prof.calendar_mark ?? null'), 'キャッシュに calendar_mark が保持されること');
  assert.ok(appJs.includes('window.ChoirViews.lecturerRequests'), '講師来校申請画面が登録されていること');
  assert.ok(advJs.includes('adv-lvr-book') && advJs.includes('review_lecturer_visit_request_atomic'), '顧問承認パネルに財布選択と4箇所一括反映RPCがあること');
  assert.ok(todayJs.includes('today-jump-lec-approval-btn') && todayJs.includes('today-open-lec-req-btn'), 'ホームに顧問向け承認アラートと講師向け申請導線があること');
});

test('v20.175: 事務タスクUIからフェーズ絞込バー・バッジ・見出し/入力欄を全削除し既存DBフィールドを保持', () => {
  const atJs = fs.readFileSync(path.join(ROOT, 'js/admin_tasks.js'), 'utf8');

  // 1. UI要素がすべて削除されていること
  for (const removed of [
    '.atask-phase-chip',
    '全フェーズ',
    'id="at-merge-handover-phases"',
    'id="at-merge-src-phase-label"',
    'const subPhaseBadge',
    'const phaseHeader'
  ]) {
    assert.ok(!atJs.includes(removed), `admin_tasks.js から ${removed} が削除されていること`);
  }
  assert.ok(atJs.includes('applyHandoverPhases: false'), 'タスク統合モーダルが新規フェーズを付与しないこと');

  // 2. 既存DBフィールド（phase / phase_label）が保持されること
  const atBox = { window: {}, globalThis: {}, db: { members: [] } };
  atBox.globalThis = atBox;
  vm.createContext(atBox);
  vm.runInContext(atJs, atBox);
  const res = atBox.ChoirPure.buildMergedAdminTaskPayload(
    { id: 't1', title: '既存', subtasks: [{ id: 's1', title: 'A', phase_label: 'フェーズ1：準備' }] },
    { id: 't2', title: '取込', subtasks: [{ id: 's2', title: 'B', phase_label: 'フェーズ2：本番' }] },
    { applyHandoverPhases: false, sourcePhaseLabel: '' }
  );
  assert.equal(res.mergedTask.subtasks.find(s => s.title === 'A').phase_label, 'フェーズ1：準備');
  assert.equal(res.mergedTask.subtasks.find(s => s.title === 'B').phase_label, 'フェーズ2：本番');
});

test('部員名簿モーダル: 保存・キャンセル・事前作成後に未保存ガードをリセットする', () => {
  const appJs = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  const start = appJs.indexOf('function openMemberRosterModal()');
  assert.ok(start !== -1, 'openMemberRosterModal が存在すること');
  const end = appJs.indexOf('function hideBootStatus()', start);
  assert.ok(end !== -1, 'openMemberRosterModal の終端が特定できること');
  const body = appJs.slice(start, end);

  assert.ok(body.includes('}, { wide: true, dirtyGuard: false });'), 'openModal が dirtyGuard: false で呼ばれていること');
  assert.ok(body.includes('let memberEditDirty = false;'), 'memberEditDirty が定義されていること');
  assert.ok(body.includes('const hasPrecreateInput = () =>'), 'hasPrecreateInput が定義されていること');
  assert.ok(body.includes('ui._modalAutoDirty = Boolean(memberEditDirty || hasPrecreateInput());'), 'syncModalDirty で ui._modalAutoDirty を更新していること');
  assert.ok(body.includes("listEl?.addEventListener('input', markListDirty);"), 'listEl に input リスナーがあること');
  assert.ok(body.includes("listEl?.addEventListener('change', markListDirty);"), 'listEl に change リスナーがあること');
  assert.ok(body.includes("prePanel?.addEventListener('input', syncModalDirty);"), 'prePanel に input リスナーがあること');
  assert.ok(body.includes("prePanel?.addEventListener('change', syncModalDirty);"), 'prePanel に change リスナーがあること');
  assert.ok(/memberEditDirty = false;\s*syncModalDirty\(\);/.test(body), 'drawRoster 末尾で memberEditDirty をリセットして syncModalDirty を呼んでいること');
});

test('v20.176: 本番連動の関連予定（meeting・親子リンク・日付オフセット同期・高文連テンプレ補足）', () => {
  const P = loadChoirPureContext();

  // 1. EVENT_TYPE_META.meeting & inferEventTypeFromName 優先判定
  assert.ok(P.EVENT_TYPE_META.meeting, 'EVENT_TYPE_META.meeting が存在すること');
  assert.equal(P.EVENT_TYPE_META.meeting.isRelatedSchedule, true);
  assert.equal(P.inferEventTypeFromName('高文連 生徒委員会議・説明会（未確定）'), 'meeting', '会議系が competition より先に meeting 判定されること');
  assert.equal(P.inferEventTypeFromName('高文連（未確定）'), 'competition', '通常の高文連本番は competition のまま');

  // 2. inferEventOpsPackType が meeting を generic に除外すること
  const eopJs = fs.readFileSync(path.join(ROOT, 'js/event_ops_pack.js'), 'utf8');
  const eopBox = { window: {}, globalThis: {} };
  eopBox.globalThis = eopBox;
  vm.createContext(eopBox);
  vm.runInContext(eopJs, eopBox);
  assert.equal(eopBox.inferEventOpsPackType('高文連 生徒委員会議・説明会（未確定）', 'meeting'), 'generic');
  assert.equal(eopBox.inferEventOpsPackType('高文連（未確定）', 'competition'), 'kobunren_chorus');

  // 3. 日付オフセット純粋ヘルパー
  assert.equal(P.computeEventDateOffsetDays('2027-12-18', '2027-12-11'), -7);
  assert.equal(P.computeEventDateOffsetDays('2027-12-18', '2027-12-18'), 0);
  assert.equal(P.computeEventDateOffsetDays('invalid', '2027-12-11'), null);
  assert.equal(P.shiftEventDateISO('2027-12-18', -7), '2027-12-11');
  assert.equal(P.shiftEventDateISO('2028-01-03', -7), '2027-12-27');
  assert.equal(P.formatParentEventOffsetLabel(-7), '7日前');
  assert.equal(P.formatParentEventOffsetLabel(0), '当日');
  assert.equal(P.formatParentEventOffsetLabel(2), '2日後');
  assert.equal(P.formatParentEventOffsetLabel(null), '連動');

  // 4. mapEventRowToApp / mapEventAppToRow ラウンドトリップ
  const appEv = P.mapEventRowToApp({
    id: 'ev_child',
    name: '高文連 生徒委員会議・説明会（未確定）',
    date: '2027-12-11',
    venue: '柏陽高校',
    event_type: 'meeting',
    parent_event_id: 'ev_parent',
    parent_offset_days: -7
  });
  assert.equal(appEv.eventType, 'meeting');
  assert.equal(appEv.parentEventId, 'ev_parent');
  assert.equal(appEv.parentOffsetDays, -7);

  const row = P.mapEventAppToRow(appEv, '2027-01-02T00:00:00Z');
  assert.equal(row.event_type, 'meeting');
  assert.equal(row.parent_event_id, 'ev_parent');
  assert.equal(row.parent_offset_days, -7);

  const selfRefRow = P.mapEventAppToRow({ ...appEv, parentEventId: 'ev_child', parentOffsetDays: -7 }, '2027-01-02T00:00:00Z');
  assert.equal(selfRefRow.parent_event_id, null, '自己参照は null にサニタイズされること');
  assert.equal(selfRefRow.parent_offset_days, null);

  // 5. SQL マイグレーション & README 契約
  const migSql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20270102030000_v20_176_linked_event_schedules.sql'), 'utf8');
  for (const sym of [
    'ADD COLUMN IF NOT EXISTS parent_event_id text',
    'ADD COLUMN IF NOT EXISTS parent_offset_days integer',
    'choir_events_no_self_parent_chk',
    "'meeting'",
    'save_choir_event_atomic',
    'sync_child_events_for_parent_date_atomic',
    "timezone('Asia/Tokyo', now())"
  ]) {
    assert.ok(migSql.includes(sym), `v20.176 SQL に ${sym} が含まれること`);
  }
  const readme = fs.readFileSync(path.join(ROOT, 'supabase/migrations/README.md'), 'utf8');
  assert.ok(readme.includes('20270102030000_v20_176_linked_event_schedules.sql'), 'README に v20.176 が追記されていること');

  // 6. 高文連テンプレ補足
  const tplJs = fs.readFileSync(path.join(ROOT, 'js/admin_task_templates.js'), 'utf8');
  assert.ok(tplJs.includes('生徒委員＋顧問1名の出席必須') && tplJs.includes('柏陽高校'), '高文連テンプレに顧問1名必須と柏陽高校が追記されていること');
});

test('今後の本番一覧UI刷新 & meeting の「一部部員の予定」統合', () => {
  const coreJs = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
  const box = {
    console,
    Date,
    Math,
    Object,
    Array,
    Map,
    Set,
    String,
    Number,
    Boolean,
    RegExp,
    JSON,
    Error,
    window: {},
    globalThis: {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    document: { getElementById: () => null, querySelectorAll: () => [], addEventListener: () => {} },
    navigator: {}
  };
  box.globalThis = box;
  box.window = box;
  vm.createContext(box);
  vm.runInContext(coreJs, box);

  const P = box.ChoirPure;
  // meeting メタは一部部員表記で isRelatedSchedule: true を維持
  assert.equal(P.EVENT_TYPE_META.meeting.isRelatedSchedule, true);
  assert.equal(P.EVENT_TYPE_META.meeting.icon, '👥');
  assert.equal(P.EVENT_TYPE_META.meeting.shortLabel, '一部部員');

  const futureBase = P.offsetDateISO(10);
  const futureParent = P.offsetDateISO(17);
  const vmDb = vm.runInContext('db', box);
  vmDb.eventsInitialized = true;
  vmDb.events = [
    {
      id: 'ev_mtg_1',
      name: '高文連 生徒委員会議・説明会（未確定）',
      date: futureBase,
      venue: '柏陽高校',
      note: '[Googleカレンダー連携] 顧問1名必須',
      eventType: 'meeting',
      parentEventId: 'ev_kobu_1',
      parentOffsetDays: -7,
      songIds: [],
      stages: [],
      daySchedule: { gatherTime: '14:00', dismissTime: '16:00' }
    },
    {
      id: 'ev_kobu_1',
      name: '高文連（未確定）',
      date: futureParent,
      venue: '県立音楽堂',
      eventType: 'competition',
      songIds: ['s1'],
      stages: []
    },
    {
      id: 'ev_mtg_dup',
      name: '重複チェック会議',
      date: futureBase,
      venue: '音楽室',
      eventType: 'meeting',
      songIds: [],
      stages: []
    }
  ];
  vmDb.calendarSyncItems = [
    {
      id: 'gcal_1',
      target_date: futureBase,
      item_kind: 'partial',
      summary: '重複チェック会議',
      sync_state: 'synced',
      is_all_day: true,
      start_time: '',
      end_time: ''
    }
  ];

  // 1. isPartialMemberEvent & 本番系ヘルパーからの除外
  assert.equal(P.isPartialMemberEvent(vmDb.events[0]), true);
  assert.equal(P.isPartialMemberEvent(vmDb.events[1]), false);
  assert.equal(P.getNextEvent().id, 'ev_kobu_1', 'meeting は次回本番から除外されること');
  assert.deepEqual(Array.from(P.getNextEvents().map(e => e.id)), ['ev_kobu_1']);
  assert.equal(P.getNextEventForSong('s1').id, 'ev_kobu_1');
  assert.equal(P.getEventsOnDate(futureBase).length, 0, 'meeting は当日イベント判定から除外されること');
  assert.equal(P.getEventsOnDate(futureParent).length, 1);

  // 2. resolvePlanLinkedEvents は自動検出で meeting を除外し、明示 event_id は保持
  assert.equal(P.resolvePlanLinkedEvents({}, futureBase).length, 0);
  assert.equal(P.resolvePlanLinkedEvents({ event_id: 'ev_mtg_1' }, futureBase).length, 1);

  // 3. getCalendarSyncActivitiesOnDate は meeting を partial として合流し、同名重複は除外
  const mergedOnBase = P.getCalendarSyncActivitiesOnDate(futureBase, ['partial']);
  assert.equal(mergedOnBase.length, 2, '既存gcal 1件 + 合成 meeting 1件（重複1件除外）');
  const synth = mergedOnBase.find(x => x._source === 'choir_event_partial');
  assert.ok(synth, '合成 partial アイテムが含まれること');
  assert.equal(synth._eventId, 'ev_mtg_1');
  assert.equal(synth.location, '柏陽高校');
  assert.equal(synth.start_time, '14:00');
  assert.equal(synth.end_time, '16:00');
  assert.equal(synth.is_all_day, false);
  assert.equal(synth.description, '顧問1名必須');
  assert.equal(synth._parentBadge, '高文連（未確定）の7日前');
  assert.equal(P.getCalendarSyncActivitiesOnDate(futureBase, ['practice']).length, 0, 'practice 指定時は合流しないこと');

  // 4. UI / 集計ファイル契約確認
  const eventsJs = fs.readFileSync(path.join(ROOT, 'js/events.js'), 'utf8');
  const mgListStart = eventsJs.indexOf('function buildManageEventsListBodyHTML');
  assert.ok(mgListStart !== -1, 'buildManageEventsListBodyHTML が存在すること');
  const mgListBody = eventsJs.slice(mgListStart, eventsJs.indexOf('function bindManageEventsEvents', mgListStart));
  assert.doesNotMatch(mgListBody, /sm:flex-row/, '管理カードから sm:flex-row の横潰れレイアウトが廃止されていること');
  assert.ok(eventsJs.includes('data-mg-list-tab="stage"') && eventsJs.includes('data-mg-list-tab="partial"'), '管理画面に本番/一部部員タブがあること');
  assert.ok(eventsJs.includes('id="mg-ev-search"') && eventsJs.includes('data-mg-type-filter='), '検索・種別絞込があること');
  assert.ok(eventsJs.includes('lg:overflow-y-auto') && eventsJs.includes('lg:max-h-[calc(100vh-6rem)]'), 'PC右カラム内部スクロールが設定されていること');
  assert.ok(eventsJs.includes('ev-jump-date-btn'), '親本番カードの連動一部部員予定に「その日を見る」導線があること');

  const annualJs = fs.readFileSync(path.join(ROOT, 'js/annual_plan.js'), 'utf8');
  const partialMergeMatches = annualJs.match(/ev_partial::\$\{evIdStr\}/g) || [];
  assert.ok(partialMergeMatches.length >= 2, 'annual_plan.js の年度集計と月別活動計画の両方で meeting を一部部員として合流していること');

  const stageHistJs = fs.readFileSync(path.join(ROOT, 'js/stage_history.js'), 'utf8');
  assert.ok(stageHistJs.includes('isPartialMemberEvent'), 'stage_history.js が一部部員予定を除外していること');
});

test('openModal delegates [data-close-modal="1"] clicks for dynamically rendered modals', () => {
  const coreJs = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
  const annualJs = fs.readFileSync(path.join(ROOT, 'js/annual_plan.js'), 'utf8');

  // Static contracts
  assert.ok(coreJs.includes('body.dataset.closeModalDelegated'), 'openModal が closeModalDelegated フラグで委譲を一度だけ登録すること');
  const openModalStart = coreJs.indexOf('function openModal(');
  const closeModalStart = coreJs.indexOf('function closeModal(', openModalStart);
  assert.ok(openModalStart !== -1 && closeModalStart > openModalStart);
  const openModalSrc = coreJs.slice(openModalStart, closeModalStart);
  const onReadyIdx = openModalSrc.indexOf("onReady(body)");
  const ariaIdx = openModalSrc.indexOf("setAttribute('aria-label', '閉じる')");
  assert.ok(onReadyIdx !== -1 && ariaIdx > onReadyIdx, 'aria-label="閉じる" は onReady(body) の後に付与すること');

  const reviewStart = annualJs.indexOf('function openCalendarSyncReviewModal(');
  const reviewEnd = annualJs.indexOf('window.openCalendarSyncReviewModal =', reviewStart);
  assert.ok(reviewStart !== -1 && reviewEnd > reviewStart);
  const reviewSrc = annualJs.slice(reviewStart, reviewEnd);
  assert.ok(reviewSrc.includes('data-close-modal="1"'), 'openCalendarSyncReviewModal が data-close-modal="1" ボタンを描画すること');

  // Behavior test via isolated VM execution of openModal + closeModal
  const overlayClasses = new Set(['hidden']);
  let listeners = {};
  let currentBtn = null;
  const makeBtn = (opts = {}) => {
    const attrs = new Map(opts.ariaLabel ? [['aria-label', opts.ariaLabel]] : []);
    return {
      disabled: Boolean(opts.disabled),
      getAttribute(k) { return attrs.get(k) ?? null; },
      setAttribute(k, v) { attrs.set(k, v); },
      closest(sel) { return sel === '[data-close-modal="1"]' ? this : null; }
    };
  };
  const body = {
    dataset: {},
    innerHTML: '',
    addEventListener(type, fn) {
      listeners[type] = listeners[type] || [];
      listeners[type].push(fn);
    },
    contains(el) { return el === currentBtn; },
    querySelector() { return null; },
    querySelectorAll(sel) {
      if (sel === '[data-close-modal="1"]') return currentBtn ? [currentBtn] : [];
      return [];
    }
  };
  const box = {
    className: '',
    scrollTop: 0,
    classList: { remove() {}, add() {}, toggle() {} },
    setAttribute() {},
    removeAttribute() {},
    contains() { return false; },
    focus() {}
  };
  const overlay = {
    classList: {
      add(...cs) { cs.forEach(c => overlayClasses.add(c)); },
      remove(...cs) { cs.forEach(c => overlayClasses.delete(c)); },
      toggle(c, force) {
        if (force === true) overlayClasses.add(c);
        else if (force === false) overlayClasses.delete(c);
        else if (overlayClasses.has(c)) overlayClasses.delete(c);
        else overlayClasses.add(c);
      },
      contains(c) { return overlayClasses.has(c); }
    }
  };
  let closeCalls = 0;
  const ctx = {
    console,
    Array,
    Number,
    Boolean,
    AbortController: class { abort() {} },
    ui: {},
    _modalDirtyAbort: null,
    _modalClosingConfirmPending: false,
    ensureModalA11yKeyListener() {},
    lockBodyScroll() {},
    unlockBodyScroll() {},
    requestAnimationFrame() {},
    _markModalAutoDirtyIfEditable() {},
    openConfirmDialog() { return Promise.resolve(true); },
    isSafeForAutoRender() { return false; },
    renderView() {},
    window: { matchMedia: () => ({ matches: false }) },
    document: {
      activeElement: null,
      body: {},
      contains() { return false; },
      getElementById(id) {
        if (id === 'modal-overlay') return overlay;
        if (id === 'modal-box') return box;
        if (id === 'modal-body') return body;
        return null;
      }
    }
  };
  const closeModalFnSrc = coreJs.slice(closeModalStart, coreJs.indexOf('/**\n * クリップボード', closeModalStart) > 0
    ? coreJs.indexOf('/**\n * クリップボード', closeModalStart)
    : coreJs.indexOf('async function copyTextToClipboard', closeModalStart));
  vm.createContext(ctx);
  vm.runInContext(
    `${openModalSrc}\n${closeModalFnSrc}\nconst _origClose = closeModal;\ncloseModal = (...args) => { _closeCount++; return _origClose(...args); };\nvar _closeCount = 0;`,
    ctx
  );

  // 1) Dynamic button inserted in onReady gets aria-label and closes modal on click
  ctx.openModal('<div id="gcal-review-wrap"></div>', root => {
    currentBtn = makeBtn();
    root.innerHTML = '<button type="button" data-close-modal="1">×</button>';
  });
  assert.equal(overlayClasses.has('hidden'), false);
  assert.equal(currentBtn.getAttribute('aria-label'), '閉じる');
  assert.equal((listeners.click || []).length, 1);

  // Simulate re-render replacing button with a new one (no re-bind needed)
  const replacedBtn = makeBtn();
  currentBtn = replacedBtn;
  listeners.click[0]({ defaultPrevented: false, target: replacedBtn });
  closeCalls = ctx._closeCount;
  assert.equal(closeCalls, 1, '再描画後の動的 ✕ ボタンでも closeModal が1回呼ばれること');
  assert.equal(overlayClasses.has('hidden'), true, 'モーダルが閉じること');

  // 2) Re-opening does not register duplicate delegated listeners
  ctx.openModal('<div id="gcal-review-wrap"></div>', () => { currentBtn = makeBtn(); });
  assert.equal((listeners.click || []).length, 1, '委譲リスナーは多重登録されないこと');

  // 3) Detached button does not trigger closeModal
  const detachedBtn = makeBtn();
  listeners.click[0]({ defaultPrevented: false, target: detachedBtn });
  assert.equal(ctx._closeCount, 1, 'detach 済みのボタンでは closeModal を呼ばないこと');

  // 4) Already-hidden overlay does not trigger second closeModal
  overlayClasses.add('hidden');
  listeners.click[0]({ defaultPrevented: false, target: currentBtn });
  assert.equal(ctx._closeCount, 1, '既に閉じているモーダルでは closeModal を呼ばないこと');

  // 5) Active open modal closes again cleanly; disabled/preventDefault do not
  overlayClasses.delete('hidden');
  listeners.click[0]({ defaultPrevented: true, target: currentBtn });
  assert.equal(ctx._closeCount, 1);
  currentBtn.disabled = true;
  listeners.click[0]({ defaultPrevented: false, target: currentBtn });
  assert.equal(ctx._closeCount, 1);
  currentBtn.disabled = false;
  listeners.click[0]({ defaultPrevented: false, target: currentBtn });
  assert.equal(ctx._closeCount, 2);
});

test('会計ブック切替プルダウン＆保護者会費優先ソート', () => {
  const accJs = fs.readFileSync(path.join(ROOT, 'js/accounting.js'), 'utf8');
  const box = { globalThis: {}, esc: s => String(s ?? ''), getTodayISO: () => '2027-01-02' };
  box.globalThis = box;
  vm.createContext(box);
  vm.runInContext(accJs, box);
  const P = box.ChoirPure;

  const input = [
    { id: 'b1', name: '生徒会費', book_type: 'student_council', fiscal_year: 2026, is_closed: false },
    { id: 'b2', name: '文化祭で使えるお金', book_type: 'cultural_festival', fiscal_year: 2026, is_closed: false },
    { id: 'b3', name: '保護者会別枠', book_type: 'general', fiscal_year: 2026, is_closed: false },
    { id: 'b4', name: '保護者会費', book_type: 'parents', fiscal_year: 2026, is_closed: false },
    { id: 'b5', name: '生徒会費（講師用）', book_type: 'student_council_lecturer', fiscal_year: 2026, is_closed: false }
  ];
  const sorted = P.sortAccountingBooksParentsFirst(input);
  assert.deepEqual(sorted.map(b => b.id), ['b4', 'b3', 'b1', 'b2', 'b5'], 'parents→名前に保護者会を含むブック→その他の元順');
  assert.deepEqual(input.map(b => b.id), ['b1', 'b2', 'b3', 'b4', 'b5'], '入力配列を変更しない');

  assert.equal(P.ACCOUNTING_BOOK_TEMPLATES[0].key, 'parents', '新規テンプレート先頭が保護者会費');

  const wallets = P.buildAccountingProposalWalletOptions(input, [], [], 2026);
  assert.equal(wallets[0].book.id, 'b4', '会計起案の財布選択肢先頭が保護者会費');

  assert.ok(accJs.includes('id="acc-book-sel"'), '会計ブック切替プルダウンが存在する');
  assert.ok(!accJs.includes('class="acc-book-tab'), '旧横並びブックタブが残っていない');
  assert.ok(accJs.includes('id="acc-all-books-tab"'), '全会計一覧ボタンが維持されている');
});

test('v20.178: 休部(leave)ステータス追加・各画面除外・顧問事前作成＆紐づけ対応', () => {
  const coreJs = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  const accJs = fs.readFileSync(path.join(ROOT, 'js/accounting.js'), 'utf8');
  const tasksJs = fs.readFileSync(path.join(ROOT, 'js/admin_tasks.js'), 'utf8');
  const absJs = fs.readFileSync(path.join(ROOT, 'js/absence_advisor.js'), 'utf8');
  const songsJs = fs.readFileSync(path.join(ROOT, 'js/songs_events.js'), 'utf8');
  const sql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20270102040000_v20_178_member_leave_and_advisor_placeholder.sql'), 'utf8');

  // 1. core.js isOnLeaveMember 判定
  const coreBox = { globalThis: {} };
  coreBox.globalThis = coreBox;
  vm.createContext(coreBox);
  const fnMatch = coreJs.match(/function isOnLeaveMember\(m\)\s*\{[\s\S]*?\n\}/);
  assert.ok(fnMatch, 'isOnLeaveMember が js/core.js に定義されていること');
  vm.runInContext(fnMatch[0], coreBox);
  assert.equal(coreBox.isOnLeaveMember({ member_status: 'leave' }), true);
  assert.equal(coreBox.isOnLeaveMember({ member_status: 'active' }), false);
  assert.equal(coreBox.isOnLeaveMember({ member_status: 'retired' }), false);

  // 2. accounting.js 部費人数算出で leave が除外されること
  const accBox = {
    globalThis: {},
    esc: s => String(s ?? ''),
    getTodayISO: () => '2027-01-02',
    db: {
      members: [
        { id: 'm1', role: 'member', cohort: 9, member_status: 'active', is_approved: true },
        { id: 'm2', role: 'member', cohort: 9, member_status: 'leave', is_approved: true },
        { id: 'm3', role: 'member', cohort: 8, member_status: 'active', is_approved: true },
        { id: 'm4', role: 'member', cohort: 7, member_status: 'leave', is_approved: true }
      ]
    }
  };
  accBox.globalThis = accBox;
  vm.createContext(accBox);
  vm.runInContext(accJs, accBox);
  const cntMatch = accJs.match(/function computeNextYearGradeCountsFromMembers\([\s\S]*?\n\}/);
  assert.ok(cntMatch && cntMatch[0].includes("'leave'"), 'computeNextYearGradeCountsFromMembers が leave を除外すること');
  const counts = accBox.computeNextYearGradeCountsFromMembers(2026);
  assert.deepEqual({ ...counts.currentCounts }, { 1: 1, 2: 1, 3: 0 });

  // 3. advisor_docs.js buildAdvisorRosterFromMembers で leave が is_active: false になること
  const linked = Pure.buildAdvisorRosterFromMembers([
    { id: 'a1', nickname: '現役生', role: 'member', is_approved: true, member_status: 'active', cohort: 9, class_no: 1, seat_no: 1 },
    { id: 'l1', nickname: '休部生', role: 'member', is_approved: true, member_status: 'leave', cohort: 9, class_no: 1, seat_no: 2 }
  ], 2026);
  assert.equal(linked.find(x => x.id === 'a1').is_active, true);
  assert.equal(linked.find(x => x.id === 'l1').is_active, false);

  // 4. concert_sheet.js getConcertSelectableMembers で leave が除外されること
  const P = loadChoirPureContext();
  P.__setTestDb({
    members: [
      { id: 'm9', nickname: '九期現役', part: 'S', cohort: 9, is_approved: true, member_status: 'active' },
      { id: 'm9l', nickname: '九期休部', part: 'A', cohort: 9, is_approved: true, member_status: 'leave' }
    ]
  });
  assert.deepEqual([...P.getConcertSelectableMembers().map(m => m.id)], ['m9']);

  // 5. 各画面コード検証（app.js 事前作成フォーム＆4タブ / admin_tasks / absence_advisor / songs_events）
  assert.ok(appJs.includes('id="ros-pre-status"'), '事前作成に在籍状態セレクトが存在する');
  assert.ok(appJs.includes('<option value="leave">⏸ 休部（助っ人等）</option>'), '事前作成に休部選択肢が存在する');
  assert.ok(appJs.includes('<option value="advisor">🏫 顧問（未登録）</option>'), '事前作成に顧問選択肢が存在する');
  assert.ok(appJs.includes('id="roster-status-bar" class="grid grid-cols-4'), '名簿ステータスバーが4タブ化されている');
  assert.ok(appJs.includes('p_member_status: preStatus'), '事前作成RPCに p_member_status が渡される');
  assert.ok(tasksJs.includes('isOnLeaveMember') && tasksJs.includes('!isLeave(m)'), '事務タスク担当候補から休部を除外');
  assert.ok(absJs.includes('isOnLeaveMember'), '欠席候補・代理欠席候補から休部を除外');
  assert.ok(songsJs.includes('excludedLeaveCount') && songsJs.includes("'休'"), 'パート割で休部の除外・休バッジ表記に対応');

  // 6. SQLマイグレーション検証
  assert.ok(sql.includes("ARRAY['active'::text, 'leave'::text, 'retired'::text]"), 'CHECK制約に leave が含まれる');
  assert.ok(sql.includes('p_member_status text DEFAULT'), 'advisor_create_placeholder_member が8引数版で p_member_status を受ける');
  assert.ok(sql.includes("v_role = 'advisor'"), '顧問の事前作成を許可');
  assert.ok(sql.includes("COALESCE(p.is_placeholder, false) = false"), '最後の現役顧問チェックで事前作成顧問枠を除外');
  assert.ok(sql.includes("v_target.role = 'advisor' AND NOT COALESCE(v_target.is_placeholder, false)"), '事前作成顧問のみ誤作成削除を許可');
  assert.ok(sql.includes("v_final_role = 'advisor'"), 'activate_member_profile Step B で顧問区分一致を厳格検証');
  assert.ok(sql.includes("COALESCE(NULLIF(v_ph.member_status, ''), 'active')"), '本人紐づけ後も生徒の休部ステータスを引き継ぐ');
  assert.ok(sql.includes('ADD COLUMN IF NOT EXISTS leave_date date'), 'leave_date カラムを追加する');
  assert.ok(sql.includes('p_leave_date date DEFAULT'), 'advisor_create_placeholder_member が9引数版で p_leave_date を受ける');
  assert.ok(sql.includes('v_ph.leave_date'), '本人紐づけ後も生徒の休部日を引き継ぐ');
  assert.ok(coreJs.includes('leave_date') && coreJs.includes('/is_placeholder|leave_date/i'), 'core.js が leave_date の select と未適用フォールバックに対応');
  assert.ok(appJs.includes('id="ros-pre-leave-date"') && appJs.includes('data-ros-leave-date=') && appJs.includes('p_leave_date: preLeaveDate'), 'app.js が事前作成・個別編集の休部日入力とRPC送信に対応');
  assert.ok(appJs.includes('/is_placeholder|leave_date/i'), 'app.js loadOrPromptProfile が leave_date 未適用フォールバックに対応');
  assert.ok(sql.includes("NOTIFY pgrst, 'reload schema';"), 'PostgRESTスキーマ再読込を含む');
});

test('v20.179: 企画日の校内会場/開始時刻誤流用防止・day_schedule保護・createPlan横はみ出し対策', () => {
  const P = loadChoirPureContext();

  const projPlan = {
    date: '2027-01-05',
    practice_start: '14:00',
    practice_end: '17:00',
    venue_id: 'v_school',
    goal: '',
    source_note: '[Googleカレンダー連携] 14:00-17:00 部活（成岡後半✖︎）（@合唱室）',
    timetable: [],
    day_schedule: {}
  };
  const hallPlan = {
    date: '2027-01-16',
    practice_start: '14:00',
    practice_end: '17:00',
    venue_id: 'v_hall',
    goal: 'ホール練習',
    source_note: '',
    timetable: [],
    day_schedule: {}
  };

  // 1. 企画日（初詣企画 09:30-13:00）と校内午後練習（14:00-17:00・合唱室）が同日の場合
  P.__setTestDb({
    venues: [
      { id: 'v_school', name: '相模原弥栄高等学校 合唱室', address: '', access_info: '' },
      { id: 'v_hall', name: '海老名市文化会館', address: '海老名市めぐみ町', access_info: '海老名駅 徒歩5分' }
    ],
    calendarSyncItems: [
      {
        id: 'cal_proj',
        target_date: '2027-01-05',
        item_kind: 'project',
        sync_state: 'synced',
        summary: '初詣企画',
        start_time: '09:30',
        end_time: '13:00',
        is_all_day: false,
        location: ''
      },
      {
        id: 'cal_prac',
        target_date: '2027-01-05',
        item_kind: 'practice',
        sync_state: 'synced',
        summary: '部活（成岡後半✖︎）',
        start_time: '14:00',
        end_time: '17:00',
        is_all_day: false,
        location: '合唱室'
      }
    ],
    dailyPlans: {
      '2027-01-05': projPlan,
      '2027-01-16': hallPlan
    }
  });

  const projExt = P.getExternalOrHallPracticeInfo('2027-01-05');
  assert.equal(projExt.isProject, true);
  assert.equal(projExt.venueObj, null, '企画日に校内練習の会場オブジェクトを誤流用しない');
  assert.equal(projExt.venueName, '', '企画日に校内練習の会場名を誤流用しない');

  const projDs = P.normalizePlanDaySchedule(projPlan, '2027-01-05');
  assert.equal(projDs.stageTime, '09:30', '企画日はカレンダー企画開始時刻を優先する');
  assert.equal(projDs.destinationPlace, '', '企画日の目的地に校内会場が混入しない');
  assert.equal(projDs.transitToStation, '', '企画日の到着駅に校内会場が混入しない');

  // 2. 外部会場（海老名市文化会館）のホール練習日は従来通り会場・時刻を維持
  const hallExt = P.getExternalOrHallPracticeInfo('2027-01-16');
  assert.equal(hallExt.isProject, false);
  assert.equal(hallExt.venueName, '海老名市文化会館');
  const hallDs = P.normalizePlanDaySchedule(hallPlan, '2027-01-16');
  assert.equal(hallDs.stageTime, '14:00');
  assert.ok(hallDs.destinationPlace.includes('海老名市文化会館'));

  // 3. google-sync の hasUserEdits 2箇所で day_schedule 保護が有効であること
  const gsync = fs.readFileSync(path.join(ROOT, 'supabase/functions/google-sync/index.ts'), 'utf8');
  assert.ok(gsync.includes('function hasSavedDaySchedule('), 'hasSavedDaySchedule ヘルパーが存在する');
  assert.equal((gsync.match(/hasSavedDaySchedule\(dp\.day_schedule\)/g) || []).length, 2, 'hasUserEdits 2箇所とも day_schedule を保護する');

  // 4. save_plan_day_schedule マイグレーションの検証
  const sql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20270102050000_v20_179_protect_plan_day_schedule.sql'), 'utf8');
  assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.save_plan_day_schedule('));
  assert.ok(sql.includes("IN ('', 'Googleカレンダー連携') THEN v_nick"), '既存行更新時に Googleカレンダー連携 から編集者名へ脱却する');
  assert.ok(sql.includes("NOTIFY pgrst, 'reload schema';"));

  // 5. today_plans.js の createPlan 横はみ出し対策クラスの検証
  const tpJs = fs.readFileSync(path.join(ROOT, 'js/today_plans.js'), 'utf8');
  assert.ok(tpJs.includes('id="cp-event-id" class="w-full min-w-0 max-w-full'), '#cp-event-id に min-w-0 max-w-full が付いている');
  assert.ok(tpJs.includes('id="cp-venue-id" class="w-full min-w-0 max-w-full'), '#cp-venue-id に min-w-0 max-w-full が付いている');
});

test('v20.180: 企画日のホーム当日予定カード・しおり印刷で校内会場を誤表示せず開始場所を優先表示する', () => {
  const esbJs = fs.readFileSync(path.join(ROOT, 'js/event_schedule_builder.js'), 'utf8');
  // 校内会場フォールバックの無条件参照が完全に解消されていること
  const rawFallbackMatches = esbJs.match(/const vObj = extInfo\.venueObj \|\| \(dp\?\.venue_id/g) || [];
  assert.equal(rawFallbackMatches.length, 0, 'extInfo.venueObj || dp.venue_id の無ガードフォールバックが残っていないこと');

  // printPlanDayScheduleSheet とホームカード描画の両方に dpVenueIsSchoolInternal ガードがあること
  const guardMatches = esbJs.match(/const vObj = extInfo\.venueObj \|\| \(\(!isProj \|\| !dpVenueIsSchoolInternal\) \? dpVenueObj : null\);/g) || [];
  assert.equal(guardMatches.length, 2, 'しおり印刷とホームカードの両方に企画日の校内会場除外ガードがあること');

  // ホームカードの開始枠に stageRow.place 優先の startPlace が使われていること
  assert.ok(esbJs.includes("const startPlace = String((isProj && stageRow?.place) || venueName || '').trim();"));
  assert.ok(esbJs.includes("${startPlace ? `<p class=\"text-[10px] text-slate-500 truncate mt-0.5\">${esc(startPlace)}</p>` : ''}"));
});

test('v20.181: 事前作成RPCの基本パート検証が日本語PARTS準拠＋英語別名正規化になっている', () => {
  const coreJs = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
  const sql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20270102060000_v20_181_fix_placeholder_part_check.sql'), 'utf8');
  const readme = fs.readFileSync(path.join(ROOT, 'supabase/migrations/README.md'), 'utf8');

  const partsMatch = coreJs.match(/const PARTS = \[([^\]]+)\];/);
  assert.ok(partsMatch, 'js/core.js に PARTS 配列が定義されていること');
  const parts = Array.from(partsMatch[1].matchAll(/'([^']+)'/g)).map(m => m[1]);
  assert.deepEqual(parts, ['ソプラノ', 'アルト', 'テノール', 'バス'], 'PARTS が日本語4パートであること');

  assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.advisor_create_placeholder_member('), '事前作成RPCが CREATE OR REPLACE FUNCTION で定義されていること');
  for (const pt of parts) {
    assert.ok(sql.includes(`'${pt}'`), `SQLが日本語パート '${pt}' を許可/正規化先として含むこと`);
  }
  for (const en of ['soprano', 'alto', 'tenor', 'bass']) {
    assert.ok(sql.includes(`WHEN '${en}' THEN`), `SQLが英語別名 '${en}' を正規化すること`);
  }
  assert.ok(sql.includes("IF v_part NOT IN ('', 'ソプラノ', 'アルト', 'テノール', 'バス') THEN"), '検証条件が日本語4パート+空文字であること');
  assert.ok(sql.includes('REVOKE ALL ON FUNCTION public.advisor_create_placeholder_member(text, text, integer, text, integer, integer, boolean, text, date) FROM PUBLIC, anon;'), 'PUBLIC/anon権限が剥奪されていること');
  assert.ok(sql.includes('GRANT EXECUTE ON FUNCTION public.advisor_create_placeholder_member(text, text, integer, text, integer, integer, boolean, text, date) TO authenticated;'), 'authenticated実行権限が付与されていること');
  assert.ok(sql.includes("NOTIFY pgrst, 'reload schema';"), 'PostgRESTスキーマ再読込を含むこと');
  assert.ok(readme.includes('20270102060000_v20_181_fix_placeholder_part_check.sql'), 'README.md に新マイグレーションが記載されていること');
});

test('v20.182: 多区間ルート・経路表示・Googleカレンダー時刻連動・全画面の導線整理', () => {
  const P = loadChoirPureContext();

  // 1. 多区間ルート正規化 & 互換要約生成
  const segs = P.normalizeRouteSegments([
    { id: 's1', label: '行き', from: '海老名駅', to: '町田駅', depTime: '09:40', arrTime: '09:55', transit: '小田急急行', fare: '260円', url: 'javascript:alert(1)' },
    { id: 's2', label: '', from: '', to: '', transit: '', fare: '', note: '', url: '' },
    { id: 's3', label: '帰り', from: '町田駅', to: '海老名駅', depTime: '16:10', arrTime: '16:25', transit: '小田急急行', fare: '260円', url: 'https://maps.google.com/?q=machida' }
  ]);
  assert.equal(segs.length, 2, '空区間は除外される');
  assert.equal(segs[0].url, '', '危険なURLスキームは除去される');
  assert.equal(segs[1].url, 'https://maps.google.com/?q=machida', '安全なhttps URLは保持される');

  const formatted = P.formatRouteSegmentsSummary(segs);
  assert.ok(formatted.summary.includes('【行き】海老名駅 → 町田駅'), '要約に行き区間が入る');
  assert.ok(formatted.summary.includes('【帰り】町田駅 → 海老名駅'), '要約に帰り区間が入る');
  assert.equal(formatted.fare, '計 520円', '全区間の数値運賃から合計目安を生成する');

  // 2. 既存単一行 routeMemo の自動分割
  const legacyLines = P.parseLegacyRouteSummaryLines('【行き】海老名→町田(260円) ／ 【帰り】町田→海老名(260円)');
  assert.equal(legacyLines.length, 2, '【ラベル】区切りで自動分割される');
  assert.equal(legacyLines[0].label, '行き');
  assert.equal(legacyLines[1].label, '帰り');

  const legacyColon = P.parseLegacyRouteSummaryLines('行き：学校→駅 / 帰り：駅→学校');
  assert.equal(legacyColon.length, 2, 'コロン表記の行き/帰りも自動分割される');

  // 3. Googleカレンダー時刻抽出 & getPlanByDate 連動（手動タイムテーブルは保護）
  const tw1 = P.extractTimeWindowFromCalendarText('ホール練習 9:30-12:30');
  assert.equal(tw1?.start, '09:30');
  assert.equal(tw1?.end, '12:30');
  const tw2 = P.extractTimeWindowFromCalendarText('放課後練 15:35〜17:15（音楽室）');
  assert.equal(tw2?.start, '15:35');
  assert.equal(tw2?.end, '17:15');
  assert.equal(P.extractTimeWindowFromCalendarText('17:00-15:00'), null);

  P.__setTestDb({
    calendarSyncItems: [
      { id: 'c1', target_date: '2027-02-01', item_kind: 'practice', sync_state: 'synced', is_all_day: false, start_time: '16:00', end_time: '18:00', summary: '通常練習' },
      { id: 'c2', target_date: '2027-02-02', item_kind: 'practice', sync_state: 'synced', is_all_day: false, start_time: '16:00', end_time: '18:00', summary: '通常練習' },
      { id: 'c3', target_date: '2027-02-03', item_kind: 'project', sync_state: 'synced', is_all_day: false, start_time: '09:30', end_time: '17:00', summary: '新歓企画' }
    ],
    dailyPlans: {
      '2027-02-01': { date: '2027-02-01', status: 'draft', updated_by: 'Googleカレンダー連携', practice_start: '15:35', practice_end: '17:00', timetable: [] },
      '2027-02-02': { date: '2027-02-02', status: 'approved', updated_by: '山田', practice_start: '15:35', practice_end: '17:00', timetable: [{ id: 't1', startTime: '15:35', endTime: '17:00', title: '全体' }] }
    }
  });
  const syncedAuto = P.getPlanByDate('2027-02-01');
  assert.equal(syncedAuto.practice_start, '16:00', 'カレンダー自動生成枠は最新カレンダー開始時刻へ連動');
  assert.equal(syncedAuto.practice_end, '18:00', 'カレンダー自動生成枠は最新カレンダー終了時刻へ連動');
  const preservedManual = P.getPlanByDate('2027-02-02');
  assert.equal(preservedManual.practice_start, '15:35', '手動タイムテーブル保存済の日は勝手に上書きしない');
  const projWin = P.resolveCalendarPracticeWindow('2027-02-03');
  assert.equal(projWin.hasProject, true);
  assert.equal(projWin.hasPractice, false);
  assert.equal(projWin.projectWindow?.start, '09:30');

  // 4. UI文言・導線整理の静的検証
  const accJs = fs.readFileSync(path.join(ROOT, 'js/accounting.js'), 'utf8');
  assert.ok(accJs.includes('🧾 起案・伝票作成'), '会計起案ボタンが役割明示ラベルになっている');
  assert.ok(accJs.includes('＋ かんたん記帳（明細追加）'), '明細追加ボタンが役割明示ラベルになっている');
  assert.ok(!accJs.includes('id="acc-cats-btn"'), '重複する科目ポップアップボタンが削除されている');
  assert.ok(!accJs.includes('<option value="__all__"'), 'プルダウン内の全会計一覧重複オプションが削除されている');

  const advJs = fs.readFileSync(path.join(ROOT, 'js/advisor_docs.js'), 'utf8');
  assert.ok(advJs.includes('📋 徴収・出欠シート'), '顧問事務タブ名が実態に合わせられている');
  assert.ok(!advJs.includes('📋 徴収・名簿'), '旧タブ名「徴収・名簿」が残っていない');
  assert.ok(advJs.includes('① 文書の種類を選ぶ') && advJs.includes('③ 保存・出力：'), '保護者文書バーが作業順の2段構成になっている');

  const tkJs = fs.readFileSync(path.join(ROOT, 'js/tasks.js'), 'utf8');
  assert.ok(tkJs.includes('✨ つぶやきをAI課題化'), 'Muse用語が分かりやすい日本語になっている');
  assert.ok(tkJs.includes('🚩 マイルストーン案を作成'), 'MS略称が日本語表記になっている');
  assert.ok(!tkJs.includes('Museに整理依頼'), '旧ボタン文言が残っていない');

  const appJs = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  assert.ok(appJs.includes("label: '🎤 本番予定を作る・編集'"), '予定・メニュー作成グループに本番作成導線が追加されている');

  const recJs = fs.readFileSync(path.join(ROOT, 'js/record_diary.js'), 'utf8');
  assert.ok(recJs.includes('<span>送信先：'), '送信ボタン直上に送信先確認バーがある');

  const tutJs = fs.readFileSync(path.join(ROOT, 'js/tutorial.js'), 'utf8');
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(tutJs.includes('lecturerRequests:'), '外部講師向けミニガイドが定義されている');
  assert.ok(tutJs.includes('右上のプロフィールから「基本パート」、各曲画面（🎼 曲・マイルストーン）から「曲別パート」を設定できます'), 'チュートリアルのパート案内が統一されている');
  assert.ok(html.includes('右上のプロフィールから「基本パート」、各曲画面（🎼 曲・マイルストーン）から「曲別パート」を設定できます'), '初回登録のパート案内が統一されている');
  assert.ok(!tutJs.includes('運営・作成メニュー'), '旧メニュー表記が残っていない');
  assert.ok(!tutJs.includes('集金・名簿管理'), '旧名簿表記が残っていない');
});
