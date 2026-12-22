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

  // 1. ChoirLog側の連携設定（対象カレンダー名・取得範囲）を確認＆トークン認証チェック
  const pingRes = UrlFetchApp.fetch(CHOIRLOG_SYNC_ENDPOINT, {
    method: 'post',
    contentType: 'application/json; charset=utf-8',
    headers: { 'x-sync-token': token },
    payload: JSON.stringify({ mode: 'push_ping' }),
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
  const pastDays = Math.min(365, Math.max(7, Number(pingData.syncRangePastDays) || 90));
  const futureDays = Math.min(400, Math.max(30, Number(pingData.syncRangeFutureDays) || 370));

  // 2. Classroom（任意）と対象Googleカレンダーを特定
  const clsInfo = listClassroomsReadOnly_();
  const matchedCourse = resolveClassroom_(clsInfo.courses, targetClsId, targetClsName);
  const cal = resolveCalendar_(targetCalId, targetCalName, matchedCourse);

  if (!cal) {
    throw new Error('Googleカレンダー「' + (targetCalName || targetCalId) + '」が見つかりません。カレンダー名またはChoirLog側の連携設定を確認してください。');
  }

  // 3. 取得期間（当年度 4/1〜翌3/31 を完全にカバーしつつ MAX_FETCH_DAYS 以内）を算出
  const todayIso = fmtDateJst_(new Date());
  const y = Number(todayIso.slice(0, 4));
  const m = Number(todayIso.slice(5, 7));
  const fy = m <= 3 ? y - 1 : y;
  const fyStart = fy + '-04-01';
  const fyEnd = (fy + 1) + '-03-31';

  let timeMin = addDaysJst_(todayIso, -pastDays);
  let timeMax = addDaysJst_(todayIso, futureDays);
  if (fyStart < timeMin) timeMin = fyStart;
  if (fyEnd > timeMax) timeMax = fyEnd;

  const events = fetchCalendarEventsExpanded_(cal, timeMin, timeMax);

  // 4. ChoirLog Edge Function へ予定リストをPush送信
  const pushPayload = {
    mode: 'push_events',
    timeMin: timeMin,
    timeMax: timeMax,
    classroomApiEnabled: clsInfo.enabled,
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
    '✅ ChoirLogへの予定送信が完了しました！ カレンダー「' + cal.getName() + '」 ' +
    '期間: ' + timeMin + '〜' + timeMax + ' / ' +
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
 * タイミング攻撃を防ぐ定数時間トークン比較
 */
function verifyToken_(provided) {
  const expected = getSyncSecretToken_();
  if (!expected) return true;
  const a = String(provided || '').trim();
  if (a.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= a.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * 全角・半角スペースや前後空白の揺れを正規化して比較用キーを作る
 */
function normalizeNameKey_(name) {
  return String(name || '')
    .replace(/[\u3000\s]+/g, ' ')
    .trim()
    .toLowerCase();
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
 * 指定された ID または 名前（空白揺れ吸収）から Classroom を特定する
 */
function resolveClassroom_(courses, classroomId, classroomName) {
  const targetId = String(classroomId || '').trim();
  const targetKey = normalizeNameKey_(classroomName);
  if (targetId) {
    for (let i = 0; i < courses.length; i++) {
      if (courses[i].id === targetId) return courses[i];
    }
  }
  if (targetKey) {
    for (let i = 0; i < courses.length; i++) {
      if (normalizeNameKey_(courses[i].name) === targetKey) return courses[i];
    }
    for (let i = 0; i < courses.length; i++) {
      const k = normalizeNameKey_(courses[i].name);
      if (k && (k.indexOf(targetKey) !== -1 || targetKey.indexOf(k) !== -1)) return courses[i];
    }
  }
  return null;
}

/**
 * 指定された calendarId / Classroom連携calendarId / calendarName から対象カレンダーを特定する
 */
function resolveCalendar_(calendarId, calendarName, matchedCourse) {
  const explicitId = String(calendarId || '').trim();
  if (explicitId) {
    const byId = CalendarApp.getCalendarById(explicitId);
    if (byId) return byId;
  }

  const targetCalKey = normalizeNameKey_(calendarName);
  if (targetCalKey) {
    const exactList = CalendarApp.getCalendarsByName(String(calendarName || '').trim()) || [];
    if (exactList.length > 0) return exactList[0];

    const all = CalendarApp.getAllCalendars() || [];
    for (let i = 0; i < all.length; i++) {
      if (normalizeNameKey_(all[i].getName()) === targetCalKey) return all[i];
    }
    for (let i = 0; i < all.length; i++) {
      const k = normalizeNameKey_(all[i].getName());
      if (k && (k.indexOf(targetCalKey) !== -1 || targetCalKey.indexOf(k) !== -1)) return all[i];
    }
  }

  if (matchedCourse && matchedCourse.calendarId) {
    const byCourseCal = CalendarApp.getCalendarById(matchedCourse.calendarId);
    if (byCourseCal) return byCourseCal;
  }

  return null;
}

function parseIsoDateJst_(isoStr, isEnd) {
  const m = String(isoStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  return isEnd
    ? new Date(y, mo, d, 23, 59, 59, 999)
    : new Date(y, mo, d, 0, 0, 0, 0);
}

function fmtDateJst_(dt) {
  return Utilities.formatDate(dt, TZ, 'yyyy-MM-dd');
}

function fmtTimeJst_(dt) {
  return Utilities.formatDate(dt, TZ, 'HH:mm');
}

function addDaysJst_(isoDate, offsetDays) {
  const m = String(isoDate).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + offsetDays, 12, 0, 0);
  return fmtDateJst_(dt);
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
        matchedCourse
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

      const events = fetchCalendarEventsExpanded_(
        cal,
        String(body.timeMin || ''),
        String(body.timeMax || '')
      );

      return jsonOutput_({
        ok: true,
        classroomApiEnabled: clsInfo.enabled,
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
