/**
 * ChoirLog Google Classroom & Googleカレンダー 連携スクリプト（学校アカウントPush方式 / Webアプリ方式 両対応）
 *
 * 【学校アカウント（教育委員会 Google Workspace 等）でのセットアップ手順（推奨・Webアプリ公開不要）】
 *  1. 顧問の学校 Google アカウントで https://script.google.com/ を開く
 *  2. （任意）左メニュー「サービス（＋）」から「Google Classroom API」を追加
 *  3. 本ファイル全文を貼り付け、下の SYNC_SECRET_TOKEN に任意の合言葉（12文字以上のランダム英数字）を設定して保存（Ctrl+S）
 *  4. ChoirLog の「📆 年間指導計画」→「⚙️ 連携設定」を開き、「🏫 学校アカウント用（GAS定期送信）」で
 *     同じ SYNC_SECRET_TOKEN を入力して「🔑 認証情報を秘匿保存」を押す
 *  5. GAS画面上部の関数選択で「pushCalendarToChoirLog」を選んで「▶ 実行」を押し、初回同期を確認
 *  6. 続けて関数選択で「setupAutoSyncTrigger15Min」を選んで「▶ 実行」を1回押すと、15分おきの自動同期が有効になります
 *
 * 【安全設計】
 *  - カレンダーの予定（日時・件名・場所・説明）と Classroom 名のみを読み取ります。
 *  - 生徒名簿・成績・Classroom投稿などの個人情報は一切読み取らず外部送信もしません。
 *  - Webアプリとして「全員に公開」する必要がないため、外部から学校GASへのアクセス窓口はゼロです。
 */

// ① 必須：ChoirLog「⚙️ 連携設定」に登録したものと同じシークレットトークン（12文字以上の英数字）
const SYNC_SECRET_TOKEN = '';

// ② ChoirLog 連携先エンドポイント（変更不要）
const CHOIRLOG_SYNC_ENDPOINT = 'https://hcqthvfcmbhyrhqacqwx.supabase.co/functions/v1/google-sync';

// ③ 対象 Classroom 名・Googleカレンダー名の初期値（ChoirLog側の連携設定で変更した場合はそちらが優先されます）
const DEFAULT_CLASSROOM_NAME = 'R.8年度 合唱部';
const DEFAULT_CALENDAR_NAME = 'R.8年度　合唱部 2026';
const DEFAULT_CALENDAR_ID = '';

const TZ = 'Asia/Tokyo';
const MAX_FETCH_DAYS = 800;

function getSyncSecretToken_() {
  const fromConst = String(SYNC_SECRET_TOKEN || '').trim();
  if (fromConst) return fromConst;
  try {
    return String(PropertiesService.getScriptProperties().getProperty('SYNC_SECRET_TOKEN') || '').trim();
  } catch (_) {
    return '';
  }
}

/**
 * 【メイン関数】学校アカウントのGoogleカレンダー予定をChoirLogへ差分送信する
 * 手動実行 および 定期トリガー（15分おき等）から呼び出されます
 */
function pushCalendarToChoirLog() {
  const token = getSyncSecretToken_();
  if (!token || token.length < 12) {
    throw new Error('SYNC_SECRET_TOKEN に12文字以上のシークレットトークンを設定し、ChoirLog側の「⚙️ 連携設定」にも同じ文字列を秘匿保存してください。');
  }

  // 1. Classroom（任意）とカレンダー一覧を読み取り、push_ping へ同梱（ChoirLog側のプルダウン選択用）
  const clsInfo = listClassroomsReadOnly_();
  const availableCalendars = listCalendarsReadOnly_();

  const pingRes = UrlFetchApp.fetch(CHOIRLOG_SYNC_ENDPOINT, {
    method: 'post',
    contentType: 'application/json; charset=utf-8',
    headers: { 'x-sync-token': token },
    payload: JSON.stringify({
      mode: 'push_ping',
      classroomApiEnabled: clsInfo.enabled,
      availableClassrooms: clsInfo.courses,
      availableCalendars: availableCalendars
    }),
    muteHttpExceptions: true
  });

  const pingStatus = pingRes.getResponseCode();
  let pingData = {};
  try {
    pingData = JSON.parse(pingRes.getContentText() || '{}');
  } catch (_) {
    throw new Error('ChoirLogサーバーからJSON応答を取得できませんでした（HTTP ' + pingStatus + '）');
  }

  if (pingStatus !== 200 || !pingData.ok) {
    throw new Error('ChoirLog認証エラー（HTTP ' + pingStatus + '）: ' + (pingData.error || 'シークレットトークンを確認してください'));
  }

  const targetClsName = String(pingData.classroomName || DEFAULT_CLASSROOM_NAME).trim();
  const targetClsId = String(pingData.classroomId || '').trim();
  const targetCalName = String(pingData.calendarName || DEFAULT_CALENDAR_NAME).trim();
  const targetCalId = String(pingData.calendarId || DEFAULT_CALENDAR_ID).trim();
  const ignorePast = pingData.ignorePastEvents !== false;
  const allowClsFallback = Boolean(pingData.allowClassroomCalendarFallback);
  const pastDays = ignorePast ? 0 : Math.min(365, Math.max(0, Number(pingData.syncRangePastDays) || 90));
  const futureDays = Math.min(400, Math.max(30, Number(pingData.syncRangeFutureDays) || 370));

  // 2. 対象Googleカレンダーを特定（不一致時に別カレンダーやClassroom課題通知カレンダーへ誤爆しない）
  const matchedCourse = resolveClassroom_(clsInfo.courses, targetClsId, targetClsName);
  const cal = resolveCalendar_(targetCalId, targetCalName, matchedCourse, allowClsFallback);

  if (!cal) {
    const calNames = availableCalendars.map(function(c) { return '「' + c.name + '」'; }).slice(0, 15).join(', ');
    throw new Error(
      'Googleカレンダー「' + (targetCalName || targetCalId) + '」が見つかりません。' +
      'ChoirLogの「⚙️ 連携設定」→「🔍 Googleから一覧を取得して選ぶ」から選択できます。' +
      (calNames ? '（検出されたカレンダー: ' + calNames + '）' : '')
    );
  }

  // 3. ChoirLog側で承認・保存された予定変更キュー（双方向書き戻し）を先にGoogleカレンダーへ反映
  const pendingEdits = Array.isArray(pingData.pendingCalendarEdits) ? pingData.pendingCalendarEdits : [];
  const appliedEdits = pendingEdits.length > 0
    ? applyPendingEditsToGoogleCalendar_(cal, pendingEdits)
    : [];

  // 4. 取得期間（ignorePast=true の標準設定では今日以降のみ取得し、過去通知の混入を防ぐ）
  const todayIso = fmtDateJst_(new Date());
  const y = Number(todayIso.slice(0, 4));
  const m = Number(todayIso.slice(5, 7));
  const fy = m <= 3 ? y - 1 : y;
  const fyStart = fy + '-04-01';
  const fyEnd = (fy + 1) + '-03-31';

  let timeMin = ignorePast ? todayIso : addDaysJst_(todayIso, -pastDays);
  let timeMax = addDaysJst_(todayIso, futureDays);
  if (!ignorePast && fyStart < timeMin) timeMin = fyStart;
  if (fyEnd > timeMax) timeMax = fyEnd;

  const events = fetchCalendarEventsExpanded_(cal, timeMin, timeMax);

  // 5. ChoirLog Edge Function へ書き戻し結果＋最新予定リストをPush送信
  const pushPayload = {
    mode: 'push_events',
    timeMin: timeMin,
    timeMax: timeMax,
    classroomApiEnabled: clsInfo.enabled,
    appliedEdits: appliedEdits,
    resolvedClassroom: matchedCourse
      ? { id: matchedCourse.id, name: matchedCourse.name, calendarId: matchedCourse.calendarId || '' }
      : null,
    resolvedCalendar: {
      id: String(cal.getId() || ''),
      name: String(cal.getName() || '')
    },
    events: events
  };

  const pushRes = UrlFetchApp.fetch(CHOIRLOG_SYNC_ENDPOINT, {
    method: 'post',
    contentType: 'application/json; charset=utf-8',
    headers: { 'x-sync-token': token },
    payload: JSON.stringify(pushPayload),
    muteHttpExceptions: true
  });

  const pushStatus = pushRes.getResponseCode();
  let pushData = {};
  try {
    pushData = JSON.parse(pushRes.getContentText() || '{}');
  } catch (_) {
    throw new Error('予定送信時の応答解析に失敗しました（HTTP ' + pushStatus + '）');
  }

  if (pushStatus !== 200 || !pushData.ok) {
    throw new Error('予定送信エラー（HTTP ' + pushStatus + '）: ' + (pushData.error || '不明なエラー'));
  }

  if (pushData.skipped) {
    Logger.log('⏳ 同時実行中のためスキップしました（reason: ' + pushData.reason + '）');
    return;
  }

  const sum = pushData.summary || {};
  Logger.log(
    '✅ ChoirLog双方向同期が完了しました！ カレンダー「' + cal.getName() + '」 ' +
    '期間: ' + timeMin + '〜' + timeMax + ' / ' +
    'カレンダー書込: ' + (sum.pushedToCalendar || 0) + '件 / ' +
    '取得: ' + (sum.totalFetched || 0) + '件（新規: ' + (sum.added || 0) + ' / 更新: ' + (sum.updated || 0) + ' / 削除検知: ' + (sum.deletedDetected || 0) + ' / 変更なし: ' + (sum.unchanged || 0) + '）'
  );
}

/**
 * 【初回1回だけ実行】15分おきの自動同期トリガーを設定する（重複トリガーは自動整理）
 */
function setupAutoSyncTrigger15Min() {
  const triggers = ScriptApp.getProjectTriggers() || [];
  let removed = 0;
  for (let i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'pushCalendarToChoirLog') {
      ScriptApp.deleteTrigger(triggers[i]);
      removed++;
    }
  }
  ScriptApp.newTrigger('pushCalendarToChoirLog')
    .timeBased()
    .everyMinutes(15)
    .create();
  Logger.log('✅ 15分おきの自動同期トリガー（pushCalendarToChoirLog）を設定しました！（旧トリガー削除: ' + removed + '件）');
}

/**
 * 自動同期トリガーを停止したい場合に実行
 */
function removeAutoSyncTriggers() {
  const triggers = ScriptApp.getProjectTriggers() || [];
  let removed = 0;
  for (let i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'pushCalendarToChoirLog') {
      ScriptApp.deleteTrigger(triggers[i]);
      removed++;
    }
  }
  Logger.log('🛑 自動同期トリガーを解除しました（削除: ' + removed + '件）');
}

function jsonOutput_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * タイミング攻撃を防ぐ Fail-Closed 定数時間トークン比較（SHA-256ダイジェスト）
 */
function verifyToken_(provided) {
  const expected = getSyncSecretToken_();
  const prv = String(provided || '').trim();
  if (!expected || expected.length < 12 || prv.length < 12) return false;
  const h1 = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, expected, Utilities.Charset.UTF_8);
  const h2 = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, prv, Utilities.Charset.UTF_8);
  if (h1.length !== h2.length) return false;
  let diff = 0;
  for (let i = 0; i < h1.length; i++) {
    diff |= (h1[i] & 0xff) ^ (h2[i] & 0xff);
  }
  return diff === 0;
}

/**
 * 【確認用】自分のGoogleアカウントで見えているカレンダー名とIDをログに表示する
 */
function listMyGoogleCalendars() {
  const list = listCalendarsReadOnly_();
  for (let i = 0; i < list.length; i++) {
    Logger.log((i + 1) + '. 名前: ' + list[i].name + '  |  ID: ' + list[i].id);
  }
  Logger.log('合計 ' + list.length + ' 件のカレンダーが見つかりました。');
}

/**
 * 全角英数記号・全角半角スペースの揺れを吸収して比較用キーを作る
 */
function normalizeNameKey_(name) {
  const s = String(name || '');
  const half = s.replace(/[！-～]/g, function(ch) {
    return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0);
  });
  return half
    .replace(/[\u3000\s]+/g, ' ')
    .trim()
    .toLowerCase();
}

function stripAllSpaces_(s) {
  return normalizeNameKey_(s).replace(/[\s・._\-]+/g, '');
}

function extractYearTokens_(normStr) {
  const tokens = [];
  const west = normStr.match(/20\d{2}/g) || [];
  for (let i = 0; i < west.length; i++) tokens.push(west[i]);
  const reiwa = normStr.match(/(?:r\.?|令和)\s*(\d{1,2})/g) || [];
  for (let j = 0; j < reiwa.length; j++) {
    const num = reiwa[j].replace(/\D+/g, '');
    if (num) tokens.push('r' + num);
  }
  return tokens;
}

/**
 * Classroom 一覧を読み取り専用で取得（投稿・生徒名簿・変更系APIは一切呼ばない）
 */
function listClassroomsReadOnly_() {
  if (typeof Classroom === 'undefined' || !Classroom.Courses) {
    return {
      enabled: false,
      courses: [],
      note: 'GASエディタ左の「サービス(＋)」で Google Classroom API を追加するとクラス一覧を取得できます'
    };
  }
  const courses = [];
  let pageToken = '';
  do {
    const resp = Classroom.Courses.list({
      courseStates: ['ACTIVE', 'PROVISIONED'],
      pageSize: 100,
      pageToken: pageToken || undefined
    });
    const list = (resp && resp.courses) ? resp.courses : [];
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (!c || !c.id) continue;
      courses.push({
        id: String(c.id),
        name: String(c.name || ''),
        section: String(c.section || ''),
        calendarId: String(c.calendarId || ''),
        courseState: String(c.courseState || '')
      });
    }
    pageToken = (resp && resp.nextPageToken) ? String(resp.nextPageToken) : '';
  } while (pageToken && courses.length < 300);

  return { enabled: true, courses: courses };
}

/**
 * Googleカレンダー一覧を読み取り専用で取得
 */
function listCalendarsReadOnly_() {
  const all = CalendarApp.getAllCalendars() || [];
  const calendars = [];
  for (let i = 0; i < all.length; i++) {
    const cal = all[i];
    if (!cal) continue;
    try {
      calendars.push({
        id: String(cal.getId() || ''),
        name: String(cal.getName() || ''),
        timeZone: String(cal.getTimeZone() || TZ)
      });
    } catch (_) {}
  }
  return calendars;
}

/**
 * 指定された ID または 名前（空白・全角半角揺れ吸収・過年度誤マッチ防止）から Classroom を特定する
 */
function resolveClassroom_(courses, classroomId, classroomName) {
  const targetId = String(classroomId || '').trim();
  const targetKey = normalizeNameKey_(classroomName);
  const targetTight = stripAllSpaces_(classroomName);
  if (targetId) {
    for (let i = 0; i < courses.length; i++) {
      if (courses[i].id === targetId) return courses[i];
    }
  }
  if (targetKey) {
    for (let i = 0; i < courses.length; i++) {
      if (normalizeNameKey_(courses[i].name) === targetKey || stripAllSpaces_(courses[i].name) === targetTight) {
        return courses[i];
      }
    }
    const reqYears = extractYearTokens_(targetKey);
    for (let i = 0; i < courses.length; i++) {
      const k = normalizeNameKey_(courses[i].name);
      const kt = stripAllSpaces_(courses[i].name);
      if (!kt || kt.indexOf(targetTight) === -1) continue;
      if (reqYears.length > 0) {
        const candYears = extractYearTokens_(k);
        if (candYears.length > 0 && !reqYears.some(function(y) { return candYears.indexOf(y) !== -1; })) continue;
      }
      return courses[i];
    }
  }
  return null;
}

/**
 * 指定された calendarId / calendarName から対象カレンダーを安全に特定する
 *  - 逆方向の部分一致（短い過去カレンダー名「合唱部」などへの誤爆）を行わない
 *  - 名前不一致時に勝手に Classroom 課題通知カレンダーへフォールバックしない（明示許可時のみ）
 */
function resolveCalendar_(calendarId, calendarName, matchedCourse, allowClassroomFallback) {
  const explicitId = String(calendarId || '').trim();
  if (explicitId) {
    const byId = CalendarApp.getCalendarById(explicitId);
    if (byId) return byId;
  }

  const targetCalKey = normalizeNameKey_(calendarName);
  const targetTight = stripAllSpaces_(calendarName);
  if (targetCalKey) {
    const exactList = CalendarApp.getCalendarsByName(String(calendarName || '').trim()) || [];
    if (exactList.length > 0) return exactList[0];

    const all = CalendarApp.getAllCalendars() || [];
    // 1. 全角・半角・空白揺れを吸収した一致
    for (let i = 0; i < all.length; i++) {
      const nm = all[i].getName();
      if (normalizeNameKey_(nm) === targetCalKey || (targetTight && stripAllSpaces_(nm) === targetTight)) {
        return all[i];
      }
    }
    // 2. カレンダー名が入力キーワードを含む前方/部分一致（別年度のカレンダーは除外）
    if (targetTight.length >= 2) {
      const reqYears = extractYearTokens_(targetCalKey);
      for (let i = 0; i < all.length; i++) {
        const nm = all[i].getName();
        const k = normalizeNameKey_(nm);
        const kt = stripAllSpaces_(nm);
        if (!kt || kt.indexOf(targetTight) === -1) continue;
        if (reqYears.length > 0) {
          const candYears = extractYearTokens_(k);
          if (candYears.length > 0 && !reqYears.some(function(y) { return candYears.indexOf(y) !== -1; })) continue;
        }
        return all[i];
      }
    }
  }

  // Classroom自動生成カレンダー（課題・通知カレンダー）は明示許可またはカレンダー名空欄時のみ利用
  if ((allowClassroomFallback || (!explicitId && !targetCalKey)) && matchedCourse && matchedCourse.calendarId) {
    const byCourseCal = CalendarApp.getCalendarById(matchedCourse.calendarId);
    if (byCourseCal) return byCourseCal;
  }

  return null;
}

function parseIsoDateJst_(isoStr, isEnd) {
  const clean = String(isoStr || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return null;
  const dt = new Date(clean + (isEnd ? 'T23:59:59.999+09:00' : 'T00:00:00.000+09:00'));
  return isNaN(dt.getTime()) ? null : dt;
}

function fmtDateJst_(dt) {
  return Utilities.formatDate(dt, TZ, 'yyyy-MM-dd');
}

function fmtTimeJst_(dt) {
  return Utilities.formatDate(dt, TZ, 'HH:mm');
}

function addDaysJst_(isoDate, offsetDays) {
  const clean = String(isoDate || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
  const base = new Date(clean + 'T12:00:00+09:00');
  const shifted = new Date(base.getTime() + Number(offsetDays || 0) * 86400000);
  return fmtDateJst_(shifted);
}

function buildDateTimeJst_(isoDate, hmStr) {
  const dm = String(isoDate || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const tm = String(hmStr || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!dm || !tm) return null;
  const hh = ('0' + Number(tm[1])).slice(-2);
  const dt = new Date(dm[1] + '-' + dm[2] + '-' + dm[3] + 'T' + hh + ':' + tm[2] + ':00+09:00');
  return isNaN(dt.getTime()) ? null : dt;
}

/**
 * ChoirLog側で承認・確定された変更キューをGoogleカレンダーへ書き戻す
 * （繰り返し予定の場合は getEventsForDay の単日インスタンスのみ更新し、他の週を壊さない）
 */
function applyPendingEditsToGoogleCalendar_(cal, pendingList) {
  const results = [];
  const cap = Math.min(pendingList.length, 45);

  for (let i = 0; i < cap; i++) {
    const ed = pendingList[i];
    if (!ed || !ed.id) continue;
    const outboxId = String(ed.id);
    const entityKind = String(ed.entity_kind || '');
    const entityId = String(ed.entity_id || '');
    const action = String(ed.action || 'upsert');
    const targetDate = String(ed.target_date || '').slice(0, 10);
    const title = String(ed.title || '部活予定').trim() || '部活予定';
    const description = String(ed.description || '').trim();
    const location = String(ed.location || '').trim();
    const isAllDay = Boolean(ed.is_all_day);
    const startTime = String(ed.start_time || '').trim();
    const endTime = String(ed.end_time || '').trim();
    const prevGcalId = String(ed.gcal_event_id || '').trim();

    try {
      const dayStart = parseIsoDateJst_(targetDate, false);
      if (!dayStart) {
        results.push({ id: outboxId, ok: false, error: '日付形式が不正です: ' + targetDate });
        continue;
      }

      // 1. 既存イベントインスタンスを当日分から安全に検索（繰り返し予定のマスター誤変更・重複作成を防止）
      let hitEv = null;
      const dayEvents = cal.getEventsForDay(dayStart) || [];
      if (prevGcalId) {
        for (let j = 0; j < dayEvents.length; j++) {
          if (String(dayEvents[j].getId() || '') === prevGcalId) {
            hitEv = dayEvents[j];
            break;
          }
        }
      }
      if (!hitEv) {
        for (let k = 0; k < dayEvents.length; k++) {
          try {
            if (String(dayEvents[k].getTag('choirlog_outbox_id') || '') === outboxId) {
              hitEv = dayEvents[k];
              break;
            }
          } catch (_) {}
        }
      }
      if (!hitEv && prevGcalId && entityKind === 'event') {
        try {
          const byId = cal.getEventById(prevGcalId);
          if (byId && !byId.isRecurringEvent()) hitEv = byId;
        } catch (_) {}
      }
      // gcalEventId未紐付けでも同日に同種イベントが1件だけある場合は重複作成を避けて更新
      // ※ entityKind === 'lecturer' は既存練習予定を上書きせず必ず新規イベントとして作成する
      if (!hitEv && entityKind === 'plan' && dayEvents.length === 1) {
        const candTitle = String(dayEvents[0].getTitle() || '').trim();
        if (/^(部活|部活動|合唱部|合唱練習|練習|通常練習|放課後練習|午前練|午後練|練習休み)/.test(candTitle)) {
          hitEv = dayEvents[0];
        }
      }

      if (action === 'delete') {
        if (hitEv) hitEv.deleteEvent();
        results.push({
          id: outboxId,
          entityKind: entityKind,
          entityId: entityId,
          targetDate: targetDate,
          gcalEventId: '',
          ok: true
        });
        continue;
      }

      if (isAllDay) {
        if (hitEv) {
          hitEv.setTitle(title);
          hitEv.setDescription(description);
          if (location) hitEv.setLocation(location);
          hitEv.setAllDayDate(dayStart);
        } else {
          const opts = { description: description };
          if (location) opts.location = location;
          hitEv = cal.createAllDayEvent(title, dayStart, opts);
        }
      } else {
        const stDt = buildDateTimeJst_(targetDate, startTime || '15:35');
        const edDt = buildDateTimeJst_(targetDate, endTime || '17:00');
        if (!stDt || !edDt || edDt <= stDt) {
          results.push({ id: outboxId, ok: false, error: '開始・終了時刻が不正です' });
          continue;
        }
        if (hitEv) {
          hitEv.setTitle(title);
          hitEv.setDescription(description);
          hitEv.setLocation(location);
          hitEv.setTime(stDt, edDt);
        } else {
          hitEv = cal.createEvent(title, stDt, edDt, {
            description: description,
            location: location
          });
        }
      }

      try {
        hitEv.setTag('choirlog_outbox_id', outboxId);
      } catch (_) {}

      results.push({
        id: outboxId,
        entityKind: entityKind,
        entityId: entityId,
        targetDate: targetDate,
        gcalEventId: String(hitEv.getId() || ''),
        ok: true
      });
    } catch (err) {
      results.push({
        id: outboxId,
        entityKind: entityKind,
        entityId: entityId,
        targetDate: targetDate,
        ok: false,
        error: String((err && err.message) ? err.message : err).slice(0, 250)
      });
    }
  }
  return results;
}

/**
 * カレンダー予定を取得し、複数日予定（テスト休み期間・合宿等）は日別インスタンスへ展開して返す
 */
function fetchCalendarEventsExpanded_(cal, timeMinIso, timeMaxIso) {
  const startDt = parseIsoDateJst_(timeMinIso, false);
  const endDt = parseIsoDateJst_(timeMaxIso, true);
  if (!startDt || !endDt || endDt < startDt) {
    throw new Error('取得期間の指定が不正です');
  }
  const diffDays = Math.round((endDt.getTime() - startDt.getTime()) / 86400000);
  if (diffDays > MAX_FETCH_DAYS) {
    throw new Error('一度に取得できる期間は最大800日です');
  }

  const rawEvents = cal.getEvents(startDt, endDt) || [];
  const items = [];

  for (let i = 0; i < rawEvents.length; i++) {
    const ev = rawEvents[i];
    if (!ev) continue;

    const baseId = String(ev.getId() || '');
    const title = String(ev.getTitle() || '').trim();
    const description = String(ev.getDescription() || '').trim().slice(0, 1000);
    const location = String(ev.getLocation() || '').trim().slice(0, 300);
    const isAllDay = Boolean(ev.isAllDayEvent());
    const isRecurring = Boolean(ev.isRecurringEvent());
    const lastUpdated = ev.getLastUpdated() ? Utilities.formatDate(ev.getLastUpdated(), 'UTC', "yyyy-MM-dd'T'HH:mm:ss'Z'") : '';

    if (isAllDay) {
      const sIso = fmtDateJst_(ev.getAllDayStartDate());
      const exclEndIso = fmtDateJst_(ev.getAllDayEndDate());
      let lastDayIso = addDaysJst_(exclEndIso, -1);
      if (lastDayIso < sIso) lastDayIso = sIso;

      let cur = sIso < timeMinIso ? timeMinIso : sIso;
      const capEnd = lastDayIso > timeMaxIso ? timeMaxIso : lastDayIso;
      let safety = 0;
      while (cur <= capEnd && safety < 120) {
        items.push({
          gcalEventId: baseId,
          targetDate: cur,
          title: title,
          description: description,
          location: location,
          isAllDay: true,
          isRecurring: isRecurring,
          startTime: '',
          endTime: '',
          updatedAt: lastUpdated
        });
        cur = addDaysJst_(cur, 1);
        safety++;
      }
    } else {
      const st = ev.getStartTime();
      const et = ev.getEndTime();
      const sDateIso = fmtDateJst_(st);
      let eDateIso = fmtDateJst_(et);
      const sTime = fmtTimeJst_(st);
      const eTime = fmtTimeJst_(et);
      if (eDateIso > sDateIso && eTime === '00:00') {
        eDateIso = addDaysJst_(eDateIso, -1);
      }

      if (sDateIso === eDateIso) {
        if (sDateIso >= timeMinIso && sDateIso <= timeMaxIso) {
          items.push({
            gcalEventId: baseId,
            targetDate: sDateIso,
            title: title,
            description: description,
            location: location,
            isAllDay: false,
            isRecurring: isRecurring,
            startTime: sTime,
            endTime: eTime,
            updatedAt: lastUpdated
          });
        }
      } else {
        let cur = sDateIso < timeMinIso ? timeMinIso : sDateIso;
        const capEnd = eDateIso > timeMaxIso ? timeMaxIso : eDateIso;
        let safety = 0;
        while (cur <= capEnd && safety < 60) {
          items.push({
            gcalEventId: baseId,
            targetDate: cur,
            title: title,
            description: description,
            location: location,
            isAllDay: false,
            isRecurring: isRecurring,
            startTime: cur === sDateIso ? sTime : '09:00',
            endTime: cur === eDateIso ? eTime : '17:00',
            updatedAt: lastUpdated
          });
          cur = addDaysJst_(cur, 1);
          safety++;
        }
      }
    }
  }

  return items;
}

/**
 * 後方互換：Webアプリ（Pull方式）としてデプロイした場合のエンドポイント
 */
function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const body = JSON.parse(raw);

    if (!verifyToken_(body.token)) {
      return jsonOutput_({ ok: false, code: 'UNAUTHORIZED', error: 'シークレットトークンが一致しません' });
    }

    const action = String(body.action || '');

    if (action === 'ping') {
      const clsInfo = listClassroomsReadOnly_();
      const cals = listCalendarsReadOnly_();
      return jsonOutput_({
        ok: true,
        classroomApiEnabled: clsInfo.enabled,
        classroomCount: clsInfo.courses.length,
        calendarCount: cals.length,
        note: clsInfo.note || ''
      });
    }

    if (action === 'listResources') {
      const clsInfo = listClassroomsReadOnly_();
      const cals = listCalendarsReadOnly_();
      return jsonOutput_({
        ok: true,
        classroomApiEnabled: clsInfo.enabled,
        classroomNote: clsInfo.note || '',
        courses: clsInfo.courses,
        calendars: cals
      });
    }

    if (action === 'fetchEvents') {
      const clsInfo = listClassroomsReadOnly_();
      const matchedCourse = resolveClassroom_(
        clsInfo.courses,
        body.classroomId || '',
        body.classroomName || ''
      );
      const cal = resolveCalendar_(
        body.calendarId || '',
        body.calendarName || '',
        matchedCourse,
        Boolean(body.allowClassroomCalendarFallback)
      );

      if (!cal) {
        return jsonOutput_({
          ok: false,
          code: 'CALENDAR_NOT_FOUND',
          error: '指定されたGoogleカレンダーが見つかりません。連携設定画面でカレンダー一覧を取得して選択してください。',
          classroomApiEnabled: clsInfo.enabled,
          matchedClassroom: matchedCourse || null
        });
      }

      const pendingEdits = Array.isArray(body.pendingCalendarEdits) ? body.pendingCalendarEdits : [];
      const appliedEdits = pendingEdits.length > 0
        ? applyPendingEditsToGoogleCalendar_(cal, pendingEdits)
        : [];

      const events = fetchCalendarEventsExpanded_(
        cal,
        String(body.timeMin || ''),
        String(body.timeMax || '')
      );

      return jsonOutput_({
        ok: true,
        classroomApiEnabled: clsInfo.enabled,
        appliedEdits: appliedEdits,
        resolvedClassroom: matchedCourse
          ? { id: matchedCourse.id, name: matchedCourse.name, calendarId: matchedCourse.calendarId || '' }
          : null,
        resolvedCalendar: {
          id: String(cal.getId() || ''),
          name: String(cal.getName() || '')
        },
        events: events
      });
    }

    return jsonOutput_({ ok: false, code: 'BAD_ACTION', error: '未対応のアクションです' });
  } catch (err) {
    return jsonOutput_({
      ok: false,
      code: 'GAS_ERROR',
      error: String((err && err.message) ? err.message : err).slice(0, 300)
    });
  }
}
