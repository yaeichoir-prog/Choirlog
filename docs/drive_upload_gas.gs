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

    const base64Data = String(data.base64Data || '');
    if (!base64Data) {
      return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'base64Data is empty' }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    const category = data.category === 'schedule' ? 'schedule' : 'recording';
    const mimeType = String(data.mimeType || 'application/octet-stream');
    const fileName = String(data.fileName || ('choir_' + Date.now())).replace(/[\\/:*?"<>|]/g, '_');

    const folder = resolveTargetFolder_(category);
    const bytes = Utilities.base64Decode(base64Data);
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
