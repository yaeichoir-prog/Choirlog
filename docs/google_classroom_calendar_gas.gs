/**
 * ChoirLog Google Classroom & Googleカレンダー 読み取り専用連携ブリッジ GAS
 *
 * 【重要：安全設計】
 *  - 本スクリプトは「読み取り専用（Courses.list / CalendarApp.get*）」のみを行います。
 *  - Google Classroom への投稿・課題作成や、Googleカレンダー予定の書き換え・削除は一切行いません。
 *  - 発行されたウェブアプリURLと SYNC_SECRET_TOKEN は ChoirLog の顧問専用設定から
 *    Supabase の非公開領域（app_secrets）に秘匿保存され、画面やログには一切出力されません。
 *
 * 【セットアップ手順（約2分）】
 *  1. 顧問の Google アカウント（Classroom / カレンダーを閲覧できるアカウント）で
 *     https://script.google.com/ を開き、「新しいプロジェクト」を作成
 *  2. 左メニュー「サービス（＋）」から「Google Classroom API」を選んで「追加」
 *     （※未追加のままでも Googleカレンダー連携は動作します）
 *  3. 本ファイル全文を貼り付け、下の SYNC_SECRET_TOKEN に任意の合言葉（ランダム英数字16文字以上推奨）を設定
 *  4. 右上「デプロイ」→「新しいデプロイ」→ 種類：「ウェブアプリ」
 *     - 次のユーザーとして実行：「自分」
 *     - アクセスできるユーザー：「全員」（※SYNC_SECRET_TOKEN で認証保護されます）
 *  5. 発行されたウェブアプリURL（https://script.google.com/macros/s/.../exec）と
 *     SYNC_SECRET_TOKEN を ChoirLog の「📅 Classroom・カレンダー連携設定」に登録
 */

// 必須推奨：不正アクセス防止用のシークレットトークン（ChoirLog側の認証トークン欄と同じ文字列を設定）
const SYNC_SECRET_TOKEN = '';

const TZ = 'Asia/Tokyo';
const MAX_FETCH_DAYS = 800;

function jsonOutput_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * タイミング攻撃を防ぐ定数時間トークン比較
 */
function verifyToken_(provided) {
  const expected = String(SYNC_SECRET_TOKEN || '').trim();
  if (!expected) return true; // 空文字の場合は後方互換でスキップ（設定推奨）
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
 * 例: "R.8年度　合唱部 2026" と "R.8年度 合唱部 2026" を同一候補として照合可能にする
 */
function normalizeNameKey_(name) {
  return String(name || '')
    .replace(/[\u3000\s]+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Classroom 一覧を読み取り専用で取得（投稿・変更系APIは一切呼ばない）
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
      // Googleカレンダーの終日予定終了日は翌日00:00（排他）なので1日戻す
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
      // 終了時刻ちょうど 00:00 の場合は前日扱い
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
