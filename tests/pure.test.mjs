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
  for (const rel of ['js/core.js', 'js/memo_tags.js', 'js/record_diary.js', 'js/song_database.js']) {
    const abs = path.join(ROOT, rel);
    const code = fs.readFileSync(abs, 'utf8');
    vm.runInContext(code, ctx, { filename: rel });
  }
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
  assert.ok(localVerRefs.length >= 8, 'index.html should have versioned local asset refs');
  for (const refVer of localVerRefs) {
    assert.equal(refVer, ver, `index.html asset ?v=${refVer} must match CHOIR_APP_VERSION (${ver})`);
  }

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
      if (!css.includes(escapedBracket) && !css.includes(cls)) {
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

