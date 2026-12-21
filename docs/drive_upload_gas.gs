/**
 * ChoirLog Googleドライブ自動保存 GAS（録音・本番予定表 統合版）
 *
 * 【フォルダ構成イメージ】
 *  親フォルダ（ROOT_FOLDER_ID：楽曲DBと同じ親フォルダ）
 *   ├── 楽曲DB（既存フォルダ）
 *   ├── 練習録音（自動作成 / 録音・動画アップロード先）
 *   └── 本番予定表（自動作成 / 予定表の画像・PDFアップロード先）
 *
 * 【セットアップ手順】
 *  1. Google Apps Script（https://script.google.com/）で既存プロジェクトを開く（または新規作成）
 *  2. 下の ROOT_FOLDER_ID に「楽曲DBフォルダが入っている親フォルダ」のIDを貼り付け
 *     （親フォルダを開いたときのURL `https://drive.google.com/drive/folders/【ここがID】`）
 *     ※ 既存の録音フォルダをそのまま使い続けたい場合は RECORDING_FOLDER_ID にもIDを指定可
 *  3. 「デプロイ」→「デプロイを管理」（または新しいデプロイ）→ 種類：ウェブアプリ
 *     - 次のユーザーとして実行：自分
 *     - アクセスできるユーザー：全員
 *  4. 発行されたウェブアプリURL（https://script.google.com/macros/s/.../exec）を
 *     ChoirLog サイドバー「📁 Drive保存先（録音・予定表）設定」に保存
 */

// 楽曲DBフォルダと同じ階層の「親フォルダID」（空文字の場合はマイドライブ直下に作成）
const ROOT_FOLDER_ID = '';

// 並列フォルダ名（親フォルダ直下に存在しなければ自動作成されます）
const RECORDING_FOLDER_NAME = '練習録音';
const SCHEDULE_FOLDER_NAME = '本番予定表';

// 既存の録音保存先フォルダIDをそのまま流用したい場合のみ指定（空なら ROOT_FOLDER_ID 配下の RECORDING_FOLDER_NAME を使用）
const RECORDING_FOLDER_ID = '';
// 予定表専用の既存フォルダIDを直接指定したい場合のみ指定（空なら ROOT_FOLDER_ID 配下の SCHEDULE_FOLDER_NAME を使用）
const SCHEDULE_FOLDER_ID = '';

// 任意：不正アップロード防止用の共有シークレットトークン（ChoirLog側「📁 Drive保存先設定」と同じ文字列を設定すると検証有効化。空文字なら後方互換で検証スキップ）
const UPLOAD_SECRET_TOKEN = '';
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

function normalizeAllowedMime_(rawMime, fileName, category) {
  const cleanMime = String(rawMime || '').split(';')[0].trim().toLowerCase();
  const lowerName = String(fileName || '').toLowerCase();
  if (BLOCKED_EXT_REGEX.test(lowerName)) return '';

  if (category === 'schedule') {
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

function resolveTargetFolder_(category) {
  if (category === 'schedule') {
    if (SCHEDULE_FOLDER_ID) return DriveApp.getFolderById(SCHEDULE_FOLDER_ID);
    const root = ROOT_FOLDER_ID ? DriveApp.getFolderById(ROOT_FOLDER_ID) : DriveApp.getRootFolder();
    return getOrCreateChildFolder_(root, SCHEDULE_FOLDER_NAME);
  }
  if (RECORDING_FOLDER_ID) return DriveApp.getFolderById(RECORDING_FOLDER_ID);
  const root = ROOT_FOLDER_ID ? DriveApp.getFolderById(ROOT_FOLDER_ID) : DriveApp.getRootFolder();
  return getOrCreateChildFolder_(root, RECORDING_FOLDER_NAME);
}

function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const data = JSON.parse(raw);

    if (data.action !== 'uploadMedia') {
      return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Unsupported action' }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    if (UPLOAD_SECRET_TOKEN && String(data.token || '') !== UPLOAD_SECRET_TOKEN) {
      return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Unauthorized upload token' }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    const base64Data = String(data.base64Data || '');
    if (!base64Data) {
      return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'base64Data is empty' }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    const category = data.category === 'schedule' ? 'schedule' : 'recording';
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
    const folder = resolveTargetFolder_(category);
    const blob = Utilities.newBlob(bytes, mimeType, fileName);
    const file = folder.createFile(blob);

    // アプリ内からの再生・プレビュー・サムネイル表示のためリンク共有（閲覧可）を設定
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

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
      category: category
    })).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({
      ok: false,
      error: String(err && err.message ? err.message : err)
    })).setMimeType(ContentService.MimeType.JSON);
  }
}
