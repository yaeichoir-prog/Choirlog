/**
 * ChoirLog Googleドライブ自動保存 GAS（録音・本番予定表 統合版 / Edge Function JWTプロキシ対応）
 *
 * 【セキュリティ構成（v20.64〜）】
 *  - クライアント（生徒端末）には UPLOAD_SECRET_TOKEN も GAS URL も配布しません。
 *  - 生徒端末 → Supabase Edge Function `drive-upload`（ログインJWT＆現役部員検証）→ 本GAS の経路でのみアップロードを受け付けます。
 *
 * 【共有範囲（SHARING_SCOPE）と生徒個人スマホ再生互換性について】
 *  - 既定値 `'ANYONE_WITH_LINK'`（推奨）:
 *      生徒個人のスマートフォン（iOS Safari / PWAのアプリ内プレイヤー `<iframe src=".../preview">`）では、
 *      ブラウザ側で学校Googleアカウント（`@example.ed.jp`）に未ログインのケースが多いため、
 *      リンクを知っている全員（閲覧のみ・編集者による再共有禁止）に設定することでスマホ再生互換性を確保します。
 *      ※ ファイルURL自体は Supabase RLS により承認済み部員のみが閲覧できます。
 *  - `'DOMAIN_WITH_LINK'`:
 *      学校貸与Chromebook等、全員が同一Workspaceドメインにログイン済みの環境のみで利用する場合に指定可能です。
 *      （教育委員会Workspace制限で `ANYONE_WITH_LINK` が禁止されている場合も、自動で `DOMAIN_WITH_LINK` へフォールバックします）
 *  - `'FOLDER_INHERIT'`:
 *      ファイル個別のリンク共有を行わず、保存先親フォルダの共有メンバーのみに閲覧を限定する場合に指定します。
 *
 * 【セットアップ手順】
 *  1. 下の `UPLOAD_SECRET_TOKEN` に16文字以上のランダムな秘密文字列を設定
 *  2. 「デプロイ」→「デプロイを管理」→ 種類：ウェブアプリ（次のユーザーとして実行：自分 ／ アクセスできるユーザー：全員）
 *  3. 顧問アカウントで ChoirLog「📁 Drive保存先設定」を開き、ウェブアプリURLと上記 `UPLOAD_SECRET_TOKEN` を保存（`app_secrets` に秘匿保管されます）
 */

// 楽曲DBフォルダと同じ階層の「親フォルダID」（空文字の場合はマイドライブ直下に作成）
const ROOT_FOLDER_ID = '';

// 並列フォルダ名（親フォルダ直下に存在しなければ自動作成されます）
const RECORDING_FOLDER_NAME = '練習録音';
const SCHEDULE_FOLDER_NAME = '本番予定表';
const ADVISOR_PRIVATE_FOLDER_NAME = '顧問専用_会計・文書';

// 既存の録音保存先フォルダIDをそのまま流用したい場合のみ指定（空なら ROOT_FOLDER_ID 配下の RECORDING_FOLDER_NAME を使用）
const RECORDING_FOLDER_ID = '';
// 予定表専用の既存フォルダIDを直接指定したい場合のみ指定（空なら ROOT_FOLDER_ID 配下の SCHEDULE_FOLDER_NAME を使用）
const SCHEDULE_FOLDER_ID = '';
// 顧問専用・非公開フォルダIDを直接指定したい場合のみ指定（空ならマイドライブ直下［親フォルダ共有を継承しない非公開領域］に ADVISOR_PRIVATE_FOLDER_NAME を作成）
const ADVISOR_PRIVATE_FOLDER_ID = '';

const ADVISOR_PRIVATE_CATEGORIES = ['accounting_receipt', 'accounting_pdf', 'advisor_doc_pdf'];
const ALLOWED_CATEGORIES = ['recording', 'schedule', 'accounting_receipt', 'accounting_pdf', 'advisor_doc_pdf'];

// Edge Function `drive-upload` と照合する共有シークレットトークン（16文字以上のランダム文字列を設定推奨）
const UPLOAD_SECRET_TOKEN = '';
// トークン未設定時の直叩き拒否フラグ（本番運用時は true 推奨。旧環境からの移行猶予中のみ UPLOAD_SECRET_TOKEN 空欄を許容する場合は false）
const REQUIRE_SECRET_TOKEN = true;

// 共有範囲: 'ANYONE_WITH_LINK' (個人スマホ再生互換・推奨) | 'DOMAIN_WITH_LINK' (同一学校ドメイン限定) | 'FOLDER_INHERIT' (親フォルダ継承のみ)
const SHARING_SCOPE = 'ANYONE_WITH_LINK';

// 安全上限（26MB）
const MAX_UPLOAD_BYTES = 26 * 1024 * 1024;

const ALLOWED_RECORDING_MIMES = [
  'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/mpeg', 'audio/mp3',
  'audio/webm', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'audio/flac',
  'video/mp4', 'video/webm', 'video/quicktime', 'video/ogg'
];
const ALLOWED_SCHEDULE_MIMES = [
  'application/pdf', 'image/jpeg', 'image/png', 'image/webp'
];
const BLOCKED_EXT_REGEX = /\.(html?|xhtml|svg|js|mjs|cjs|ts|exe|dll|bat|cmd|ps1|sh|php|py|rb|jar|apk|msi)$/i;

/**
 * SHA-256 ダイジェストによる定数時間トークン比較（タイミング攻撃・長さ漏洩防止）
 */
function verifyTokenConstantTime_(expected, provided) {
  const exp = String(expected || '').trim();
  const prv = String(provided || '').trim();
  if (exp.length < 16 || prv.length === 0) return false;
  const h1 = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, exp, Utilities.Charset.UTF_8);
  const h2 = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, prv, Utilities.Charset.UTF_8);
  if (h1.length !== h2.length) return false;
  let diff = 0;
  for (let i = 0; i < h1.length; i++) {
    diff |= (h1[i] & 0xff) ^ (h2[i] & 0xff);
  }
  return diff === 0;
}

function normalizeAllowedMime_(rawMime, fileName, category) {
  const cleanMime = String(rawMime || '').split(';')[0].trim().toLowerCase();
  const lowerName = String(fileName || '').toLowerCase();
  if (BLOCKED_EXT_REGEX.test(lowerName)) return '';

  if (category === 'accounting_pdf' || category === 'advisor_doc_pdf') {
    if (cleanMime === 'application/pdf') return 'application/pdf';
    if (/\.pdf$/.test(lowerName)) return 'application/pdf';
    return '';
  }

  if (category === 'schedule' || category === 'accounting_receipt') {
    if (ALLOWED_SCHEDULE_MIMES.indexOf(cleanMime) !== -1) return cleanMime;
    if (/\.pdf$/.test(lowerName)) return 'application/pdf';
    if (/\.jpe?g$/.test(lowerName)) return 'image/jpeg';
    if (/\.png$/.test(lowerName)) return 'image/png';
    if (/\.webp$/.test(lowerName)) return 'image/webp';
    return '';
  }

  if (ALLOWED_RECORDING_MIMES.indexOf(cleanMime) !== -1) return cleanMime;
  if (cleanMime.indexOf('audio/') === 0) return cleanMime;
  if (/\.(m4a|mp4)$/.test(lowerName)) return cleanMime.indexOf('video/') === 0 ? 'video/mp4' : 'audio/mp4';
  if (/\.mp3$/.test(lowerName)) return 'audio/mpeg';
  if (/\.webm$/.test(lowerName)) return cleanMime.indexOf('video/') === 0 ? 'video/webm' : 'audio/webm';
  if (/\.ogg$/.test(lowerName)) return 'audio/ogg';
  if (/\.wav$/.test(lowerName)) return 'audio/wav';
  if (/\.mov$/.test(lowerName)) return 'video/quicktime';
  return '';
}

function getOrCreateChildFolder_(parent, folderName) {
  const it = parent.getFoldersByName(folderName);
  if (it.hasNext()) return it.next();
  return parent.createFolder(folderName);
}

function sanitizeSubFolderParts_(rawSubFolder) {
  const txt = String(rawSubFolder || '').replace(/\\/g, '/').trim();
  if (!txt) return [];
  const rawParts = txt.split('/');
  const out = [];
  for (let i = 0; i < rawParts.length && out.length < 2; i++) {
    const seg = rawParts[i].replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
    if (seg && seg !== '.' && seg !== '..') out.push(seg.slice(0, 40));
  }
  return out;
}

function defaultAdvisorSubFolder_(category) {
  if (category === 'accounting_receipt') return '領収書・証憑';
  if (category === 'accounting_pdf') return '会計帳票PDF';
  if (category === 'advisor_doc_pdf') return '顧問文書PDF';
  return 'その他';
}

function resolveTargetFolder_(category, subFolder) {
  if (ADVISOR_PRIVATE_CATEGORIES.indexOf(category) !== -1) {
    // 共有親フォルダ(ROOT_FOLDER_ID)の共有権限を継承しないよう、未指定時はマイドライブ直下を使用
    const base = ADVISOR_PRIVATE_FOLDER_ID
      ? DriveApp.getFolderById(ADVISOR_PRIVATE_FOLDER_ID)
      : getOrCreateChildFolder_(DriveApp.getRootFolder(), ADVISOR_PRIVATE_FOLDER_NAME);
    base.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
    if (base.getViewers().length > 0 || base.getEditors().length > 0) {
      throw new Error('顧問専用フォルダに他のユーザーとの共有設定が残っています。非公開フォルダを指定してください。');
    }
    const parts = sanitizeSubFolderParts_(subFolder);
    const targetParts = parts.length > 0 ? parts : [defaultAdvisorSubFolder_(category)];
    let cur = base;
    for (let i = 0; i < targetParts.length; i++) {
      cur = getOrCreateChildFolder_(cur, targetParts[i]);
      cur.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
    }
    return cur;
  }
  if (category === 'schedule') {
    if (SCHEDULE_FOLDER_ID) return DriveApp.getFolderById(SCHEDULE_FOLDER_ID);
    const root = ROOT_FOLDER_ID ? DriveApp.getFolderById(ROOT_FOLDER_ID) : DriveApp.getRootFolder();
    return getOrCreateChildFolder_(root, SCHEDULE_FOLDER_NAME);
  }
  if (RECORDING_FOLDER_ID) return DriveApp.getFolderById(RECORDING_FOLDER_ID);
  const root = ROOT_FOLDER_ID ? DriveApp.getFolderById(ROOT_FOLDER_ID) : DriveApp.getRootFolder();
  return getOrCreateChildFolder_(root, RECORDING_FOLDER_NAME);
}

function applyFileSharingPolicy_(file, category) {
  try {
    file.setShareableByEditors(false);
  } catch (_) {}

  // 顧問専用（会計領収書・会計帳票PDF・顧問文書PDF）は必ずリンク共有OFF（完全非公開）
  if (ADVISOR_PRIVATE_CATEGORIES.indexOf(category) !== -1) {
    let privateOk = false;
    try {
      file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
      privateOk = (file.getViewers().length === 0 && file.getEditors().length === 0);
    } catch (_) {
      privateOk = false;
    }
    if (!privateOk) {
      try { file.setTrashed(true); } catch (_) {}
      throw new Error('非公開権限の適用に失敗したため保存を中止しました');
    }
    return 'PRIVATE';
  }

  if (SHARING_SCOPE === 'FOLDER_INHERIT') {
    return 'FOLDER_INHERIT';
  }
  if (SHARING_SCOPE === 'DOMAIN_WITH_LINK') {
    try {
      file.setSharing(DriveApp.Access.DOMAIN_WITH_LINK, DriveApp.Permission.VIEW);
      return 'DOMAIN_WITH_LINK';
    } catch (_) {
      return 'FOLDER_INHERIT';
    }
  }

  // 既定: 生徒個人のスマホ（学校Google未ログインブラウザ/PWA）でも再生・サムネ表示可能なリンク閲覧権限
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return 'ANYONE_WITH_LINK';
  } catch (_) {
    // Workspace管理ポリシーで外部リンク共有が禁止されている場合は自動でドメイン内リンク共有へフォールバック
    try {
      file.setSharing(DriveApp.Access.DOMAIN_WITH_LINK, DriveApp.Permission.VIEW);
      return 'DOMAIN_WITH_LINK';
    } catch (_2) {
      return 'FOLDER_INHERIT';
    }
  }
}

function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const data = JSON.parse(raw);

    if (data.action !== 'uploadMedia') {
      return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Unsupported action' }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    const configuredToken = String(UPLOAD_SECRET_TOKEN || '').trim();
    if (REQUIRE_SECRET_TOKEN && configuredToken.length < 16) {
      return ContentService.createTextOutput(JSON.stringify({
        ok: false,
        error: 'GAS側の UPLOAD_SECRET_TOKEN（16文字以上）が未設定です。スクリプトエディタで設定・再デプロイしてください。'
      })).setMimeType(ContentService.MimeType.JSON);
    }
    if (configuredToken.length > 0 && !verifyTokenConstantTime_(configuredToken, data.token)) {
      return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Unauthorized upload token' }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    const base64Data = String(data.base64Data || '');
    if (!base64Data) {
      return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'base64Data is empty' }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    const rawCategory = String(data.category || '').trim();
    if (rawCategory && ALLOWED_CATEGORIES.indexOf(rawCategory) === -1) {
      return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Unsupported category' }))
        .setMimeType(ContentService.MimeType.JSON);
    }
    const category = rawCategory ? rawCategory : 'recording';
    const subFolder = String(data.subFolder || '').trim();
    const fileName = String(data.fileName || ('choir_' + Date.now())).replace(/[\\/:*?"<>|]/g, '_');
    const mimeType = normalizeAllowedMime_(data.mimeType, fileName, category);
    if (!mimeType) {
      return ContentService.createTextOutput(JSON.stringify({ ok: false, error: '許可されていないファイル形式です' }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    const bytes = Utilities.base64Decode(base64Data);
    if (bytes.length > MAX_UPLOAD_BYTES) {
      return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'ファイルサイズが上限（26MB）を超えています' }))
        .setMimeType(ContentService.MimeType.JSON);
    }
    const folder = resolveTargetFolder_(category, subFolder);
    const blob = Utilities.newBlob(bytes, mimeType, fileName);
    const file = folder.createFile(blob);
    const sharingApplied = applyFileSharingPolicy_(file, category);

    const fileId = file.getId();
    const fileUrl = 'https://drive.google.com/file/d/' + fileId + '/view?usp=drivesdk';
    const thumbnailUrl = mimeType.indexOf('image/') === 0
      ? ('https://drive.google.com/thumbnail?id=' + fileId + '&sz=w1600')
      : '';

    return ContentService.createTextOutput(JSON.stringify({
      ok: true,
      fileId: fileId,
      fileName: file.getName(),
      fileUrl: fileUrl,
      thumbnailUrl: thumbnailUrl,
      sharingApplied: sharingApplied,
      category: category
    })).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({
      ok: false,
      error: String(err && err.message ? err.message : err)
    })).setMimeType(ContentService.MimeType.JSON);
  }
}
