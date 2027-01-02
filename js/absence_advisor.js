/** ChoirLog Absence & Advisor Box Module */
// ============================================================================
// ChoirLog 機能モジュール①：欠席・遅刻連絡 ＆ 顧問BOX（個別相談）[v18]
// ============================================================================
// 配置先：js/absence_advisor.js
// ============================================================================

window.ChoirViews = window.ChoirViews || {};

// ----------------------------------------------------------------------------
// 1. 欠席・遅刻データ取得＆共通サマリーカード（他画面からも利用）
// ----------------------------------------------------------------------------

function getAbsencesByDate(dateIso) {
  const target = String(dateIso || getTodayISO()).slice(0, 10);
  return (db.absences || []).filter(a => String(a.target_date || '').slice(0, 10) === target);
}

function absenceTypeBadgeHTML(type) {
  const map = {
    '欠席': 'bg-rose-100 text-rose-800 border-rose-200',
    '遅刻': 'bg-amber-100 text-amber-900 border-amber-200',
    '早退': 'bg-sky-100 text-sky-800 border-sky-200',
    '途中抜け': 'bg-violet-100 text-violet-800 border-violet-200',
    '見学': 'bg-slate-200 text-slate-700 border-slate-300'
  };
  const cls = map[type] || 'bg-slate-100 text-slate-700 border-slate-200';
  return `<span class="px-2 py-0.5 rounded-lg border text-[10px] font-extrabold shrink-0 ${cls}">${esc(type || '欠席')}</span>`;
}

/**
 * 欠席一覧用に曜日付きの短い日付（例：12/10(木)）を返す
 */
function formatShortDateWithDay(iso) {
  if (!iso) return '未定';
  const clean = String(iso).slice(0, 10);
  const d = new Date(`${clean}T00:00:00`);
  if (Number.isNaN(d.getTime())) return formatShortDate(clean);
  const w = ['日', '月', '火', '水', '木', '金', '土'][d.getDay()];
  return `${d.getMonth() + 1}/${d.getDate()}(${w})`;
}

/**
 * 登録メンバーの期生・基本パートバッジを生成する（同姓部員の識別＆パート欠席把握用）
 */
function getMemberMetaBadgeHTML(memberId) {
  if (!memberId) return '';
  const mem = (db.members || []).find(m => m.id === memberId);
  if (!mem || mem.role === 'advisor') return '';
  if (mem.role === 'trainer') {
    return `<span class="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[9px] font-extrabold shrink-0">ボイトレ</span>`;
  }
  if (mem.role === 'accompanist' && !mem.cohort) {
    return `<span class="px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-800 text-[9px] font-extrabold shrink-0">伴奏者</span>`;
  }
  const label = [mem.cohort ? `${mem.cohort}期` : '', mem.part || ''].filter(Boolean).join('・');
  if (!label) return '';
  return `<span class="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-600 text-[9px] font-extrabold shrink-0">${esc(label)}</span>`;
}

/**
 * 顧問BOXの送信日時ラベル（旧データの時刻のみ保存時も created_at から日付を補完）
 */
function formatAdvisorMsgTime(timeLabel, createdAtIso) {
  const raw = String(timeLabel || '').trim();
  if (raw.includes('/')) return raw;
  if (createdAtIso) {
    const d = new Date(createdAtIso);
    if (!Number.isNaN(d.getTime())) {
      const md = `${d.getMonth() + 1}/${d.getDate()}`;
      if (raw) return `${md} ${raw}`;
      return `${md} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    }
  }
  return raw;
}

function renderDateAbsenceSummaryCard(dateIso, titleLabel = '🗓️ 今日の欠席・遅刻・早退', showLinkBtn = true) {
  const list = getAbsencesByDate(dateIso);
  return `
    <section class="bg-white rounded-3xl border ${list.length ? 'border-rose-200' : 'border-slate-200'} p-3.5 space-y-2 shadow-sm">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 flex-wrap min-w-0">
          <h3 class="text-xs font-extrabold text-slate-900">${esc(titleLabel)}</h3>
          <span class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold shrink-0 whitespace-nowrap ${list.length ? 'bg-rose-100 text-rose-800' : 'bg-emerald-50 text-emerald-700'}">${list.length ? `${list.length}名` : '予定なし'}</span>
        </div>
        ${showLinkBtn ? `<button type="button" data-jump-tab="absence" class="jump-tab-btn px-2.5 py-1 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-800 text-[10px] font-extrabold shrink-0">＋ 連絡・一覧</button>` : ''}
      </div>
      ${list.length ? `
        <div class="space-y-1.5">
          ${list.map(a => {
            const showNote = typeof canViewAbsenceNote === 'function' ? canViewAbsenceNote(a) : false;
            return `
            <div class="p-2 rounded-2xl bg-slate-50 border border-slate-200/80 flex items-start justify-between gap-2">
              <div class="flex items-center gap-1.5 flex-wrap min-w-0">
                ${absenceTypeBadgeHTML(a.absence_type)}
                <span class="text-xs font-extrabold text-slate-900">${esc(typeof resolveMemberDisplayName === 'function' ? resolveMemberDisplayName(a.member_id, a.member_name) : a.member_name)}</span>
                ${getMemberMetaBadgeHTML(a.member_id)}
                ${(showNote && a.note) ? `<span class="text-[11px] text-slate-600 break-words">（${esc(a.note)}）</span>` : ''}
              </div>
            </div>
          `;
          }).join('')}
        </div>
      ` : '<p class="text-[11px] text-slate-400">この日の欠席・遅刻・早退連絡はありません</p>'}
    </section>
  `;
}

// ----------------------------------------------------------------------------
// 2. 画面①：🗓️ 欠席・遅刻を連絡する
// ----------------------------------------------------------------------------

function renderAbsenceView() {
  const today = getTodayISO();
  const f = ui.absenceFilter || 'upcoming';
  const all = [...(db.absences || [])].sort((a, b) => {
    const da = String(a.target_date || '').slice(0, 10);
    const dbDate = String(b.target_date || '').slice(0, 10);
    if (da !== dbDate) return da.localeCompare(dbDate);
    return String(a.member_name || '').localeCompare(String(b.member_name || ''), 'ja');
  });
  const shown = all.filter(a => {
    const d = String(a.target_date || '').slice(0, 10);
    if (f === 'today') return d === today;
    if (f === 'upcoming') return d >= today;
    return true;
  });
  const todayCount = all.filter(a => String(a.target_date || '').slice(0, 10) === today).length;
  const upcomingCount = all.filter(a => String(a.target_date || '').slice(0, 10) >= today).length;
  const defaultMemberName = isAdvisor() ? '' : (profile?.nickname || '');
  const defaultAbsDate = typeof getNextPracticeDateISO === 'function' ? getNextPracticeDateISO(today) : today;
  const todayWd = typeof getWeekdayJP === 'function' ? getWeekdayJP(today) : '';
  const absDraft = (ui.absDraft && ui.absDraft.baseToday === today) ? ui.absDraft : null;
  const isStaffUser = typeof isNonSingingStaffProfile === 'function' ? isNonSingingStaffProfile() : isAdvisor();
  const canProxy = typeof canProxyReportAbsence === 'function'
    ? canProxyReportAbsence()
    : Boolean(isStaffUser || canEditPlan() || canEditPartPlan());
  const canExportCsv = typeof canExportAbsenceCsv === 'function'
    ? canExportAbsenceCsv()
    : canProxy;
  const isProxyMode = canProxy && (absDraft ? Boolean(absDraft.isProxy) : Boolean(isStaffUser));
  const proxyQuery = absDraft ? String(absDraft.proxyQuery || '') : '';
  const activeMembers = (db.members || [])
    .filter(m => m && m.is_approved !== false && !(typeof isRetiredMember === 'function' && isRetiredMember(m)) && !(typeof isOnLeaveMember === 'function' ? isOnLeaveMember(m) : m.member_status === 'leave') && !(typeof isNonSingingStaffProfile === 'function' && isNonSingingStaffProfile(m)))
    .sort((a, b) => {
      const ca = Number(a.cohort) || 999;
      const cb = Number(b.cohort) || 999;
      if (ca !== cb) return ca - cb;
      return String(a.nickname || '').localeCompare(String(b.nickname || ''), 'ja');
    });
  const selectedProxyMember = isProxyMode && absDraft?.memberId
    ? (db.members || []).find(m => m && m.id === absDraft.memberId) || null
    : null;
  const curAbsName = isProxyMode
    ? (selectedProxyMember ? (selectedProxyMember.nickname || '') : (absDraft?.name || ''))
    : defaultMemberName;
  const curAbsMemberId = isProxyMode
    ? (selectedProxyMember?.id || '')
    : (currentUser?.id || '');
  const isMultiMode = Boolean(absDraft?.multiMode);
  const curAbsDate = absDraft ? absDraft.date : defaultAbsDate;
  const rawDates = Array.from(new Set(
    (absDraft && Array.isArray(absDraft.dates) ? absDraft.dates : [curAbsDate])
      .map(d => String(d || '').slice(0, 10))
      .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
  )).sort();
  const curAbsDates = isMultiMode
    ? rawDates
    : (rawDates.includes(curAbsDate) ? [curAbsDate] : (rawDates[0] ? [rawDates[0]] : (/^\d{4}-\d{2}-\d{2}$/.test(curAbsDate) ? [curAbsDate] : [])));
  const curAbsRangeEnd = absDraft?.rangeEnd || '';
  const curAbsSkipOff = absDraft ? absDraft.skipOff !== false : true;
  const curAbsType = absDraft ? absDraft.type : '欠席';
  const curAbsNote = absDraft ? absDraft.note : '';
  const absTypes = ['欠席', '遅刻', '早退', '途中抜け', '見学'];
  const proxyCandidates = isProxyMode
    ? activeMembers.filter(m => {
        if (!proxyQuery.trim()) return true;
        const q = proxyQuery.trim().toLowerCase();
        const hay = `${m.nickname || ''} ${m.part || ''} ${m.cohort ? `${m.cohort}期` : ''}`.toLowerCase();
        return hay.includes(q);
      }).slice(0, 14)
    : [];

  // クイック日付チップ候補（今日・明日・次回練習日・その次の練習日：重複除外）
  const quickDates = [];
  const addQuickDate = (iso, label) => {
    if (!iso || quickDates.some(q => q.iso === iso)) return;
    quickDates.push({ iso, label, short: formatShortDateWithDay(iso) });
  };
  addQuickDate(today, '今日');
  if (typeof offsetDateISO === 'function') addQuickDate(offsetDateISO(1), '明日');
  addQuickDate(defaultAbsDate, '次回練習日');
  if (typeof offsetDateISO === 'function') {
    for (let i = 2; i <= 7 && quickDates.length < 4; i++) {
      const cand = offsetDateISO(i);
      const isOff = typeof isRegularOffDay === 'function' && isRegularOffDay(cand);
      if (!isOff) addQuickDate(cand, '');
    }
  }
  const singleSelectedOff = curAbsDates.length === 1 && typeof isRegularOffDay === 'function' && isRegularOffDay(curAbsDates[0]);
  const selectedBadgeText = curAbsDates.length === 0
    ? '📅 日付未選択'
    : (curAbsDates.length === 1
        ? `📅 ${formatShortDateWithDay(curAbsDates[0])}${singleSelectedOff ? '（定休予定）' : ''}`
        : `📅 ${curAbsDates.length}日選択中`);

  const isAbsFormOpen = Boolean(ui.absFormOpen || absDraft);

  return `
    <div class="space-y-3 lg:space-y-0 lg:grid lg:grid-cols-12 lg:gap-5 items-start animate-fade">
      <!-- スマホ専用：連絡フォーム開閉ボタン（一覧ファーストの2階層UI） -->
      <div class="lg:hidden">
        <button type="button" id="abs-toggle-form-btn" aria-expanded="${isAbsFormOpen ? 'true' : 'false'}"
          class="w-full py-2.5 px-4 rounded-2xl ${isAbsFormOpen ? 'bg-slate-200 text-slate-800' : 'bg-rose-600 hover:bg-rose-700 text-white shadow-sm'} text-xs font-extrabold flex items-center justify-between gap-2 transition">
          <span>${isAbsFormOpen ? '🗓️ 欠席・遅刻の連絡フォームを閉じる' : '＋ 欠席・遅刻・早退を連絡する'}</span>
          <span class="text-[11px] shrink-0">${isAbsFormOpen ? '▲' : '▼'}</span>
        </button>
      </div>

      <section class="${isAbsFormOpen ? 'block' : 'hidden'} lg:block lg:col-span-5 lg:sticky lg:top-20 bg-white rounded-3xl border border-rose-200 p-4 md:p-5 space-y-3 shadow-sm">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <h2 class="text-sm font-extrabold text-slate-900">🗓️ 欠席・遅刻・早退を連絡する</h2>
            <p class="text-[10px] text-slate-500 mt-0.5">単日／複数日まとめ登録対応（備考は本人・顧問・役職のみ表示）</p>
          </div>
          <button type="button" id="abs-close-form-btn" class="lg:hidden px-2 py-1 rounded-lg bg-slate-100 text-slate-600 text-[10px] font-extrabold shrink-0">閉じる</button>
        </div>
        <form id="absence-form" class="space-y-2.5">
          <!-- 対象部員（本人 / 役職者・顧問のみ代理入力の部員サジェスト選択） -->
          <div class="space-y-1.5">
            <div class="flex items-center justify-between gap-2">
              <span class="text-[10px] font-extrabold text-slate-600">対象メンバー</span>
              ${(!isStaffUser && canProxy) ? `
                <button type="button" id="abs-toggle-proxy-btn"
                  class="px-2 py-0.5 rounded-lg border text-[10px] font-extrabold transition ${isProxyMode ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-slate-50 hover:bg-slate-100 text-slate-600 border-slate-200'}">
                  ${isProxyMode ? '↩️ 自分の連絡に戻す' : '👥 他の部員を代理入力'}
                </button>
              ` : (isStaffUser ? '<span class="text-[10px] font-bold text-indigo-700">部員リストから選択</span>' : '')}
            </div>
            <input id="abs-name" type="hidden" value="${esc(curAbsName)}">
            <input id="abs-member-id" type="hidden" value="${esc(curAbsMemberId)}">
            ${!isProxyMode ? `
              <div class="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                <span class="text-xs font-extrabold text-slate-900">👤 ${esc(defaultMemberName || '部員')}</span>
                <span class="text-[10px] font-bold text-emerald-700">本人として登録</span>
              </div>
            ` : `
              <div class="p-2.5 rounded-2xl bg-indigo-50/50 border border-indigo-200 space-y-2">
                ${selectedProxyMember ? `
                  <div class="px-2.5 py-2 rounded-xl bg-white border border-indigo-300 flex items-center justify-between gap-2">
                    <span class="text-xs font-extrabold text-indigo-950 min-w-0 truncate">
                      ✅ ${esc(selectedProxyMember.nickname || '部員')}${selectedProxyMember.cohort ? `（${esc(selectedProxyMember.cohort)}期${selectedProxyMember.part ? `・${esc(selectedProxyMember.part)}` : ''}）` : ''}
                    </span>
                    <button type="button" id="abs-clear-proxy-member" class="min-h-[40px] px-2.5 rounded-lg text-[11px] font-extrabold text-indigo-600 hover:bg-indigo-50 shrink-0">変更</button>
                  </div>
                ` : `
                  <label for="abs-proxy-search" class="sr-only">部員名・パート・期で検索</label>
                  <input id="abs-proxy-search" type="search" value="${esc(proxyQuery)}" placeholder="🔍 部員名・パート・期で検索して選択..."
                    class="w-full min-h-[44px] px-3 py-2 rounded-xl bg-white border border-indigo-200 text-xs font-bold">
                  <div id="abs-proxy-candidates" class="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto pt-0.5">
                    ${proxyCandidates.length ? proxyCandidates.map(m => `
                      <button type="button" data-abs-pick-member="${esc(m.id)}"
                        class="abs-pick-member-btn min-h-[40px] px-3 py-1.5 rounded-xl bg-white hover:bg-indigo-100 border border-indigo-200 text-[11px] font-extrabold text-slate-800">
                        ${esc(m.nickname || '部員')}${m.cohort ? `<span class="text-slate-500 font-normal ml-0.5">(${esc(m.cohort)}期${m.part ? `・${esc(m.part.slice(0, 1))}` : ''})</span>` : ''}
                      </button>
                    `).join('') : '<span class="text-[11px] text-slate-500 px-1 py-2">該当する現役部員が見つかりません</span>'}
                  </div>
                `}
              </div>
            `}
          </div>

          <!-- 日にち：単日連絡（標準・即切替） ⇔ 複数日まとめて選択 トグル -->
          <div class="space-y-1.5">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <label for="abs-date" class="text-[10px] font-extrabold text-slate-600">日にち</label>
              <span id="abs-date-badge" class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold ${singleSelectedOff ? 'bg-amber-100 text-amber-900 border border-amber-200' : (curAbsDates.length > 1 ? 'bg-rose-100 text-rose-800 border border-rose-200' : 'bg-indigo-50 text-indigo-800 border border-indigo-200')}">
                ${esc(selectedBadgeText)}
              </span>
            </div>
            <div class="grid grid-cols-2 gap-1 bg-slate-100 p-1 rounded-xl">
              <button type="button" data-abs-mode="single"
                class="abs-mode-btn py-1.5 rounded-lg text-[10px] font-extrabold transition ${!isMultiMode ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-500'}">
                📅 単日連絡（日付即切替）
              </button>
              <button type="button" data-abs-mode="multi"
                class="abs-mode-btn py-1.5 rounded-lg text-[10px] font-extrabold transition ${isMultiMode ? 'bg-rose-600 text-white shadow-sm' : 'text-slate-500'}">
                🗓️ 複数日まとめて選択
              </button>
            </div>

            <div class="flex gap-1.5 items-center flex-wrap">
              <input id="abs-date" type="date" value="${esc(curAbsDate)}"
                class="flex-1 min-w-[150px] max-w-full min-h-[44px] box-border px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-sm sm:text-xs font-bold text-slate-900">
              ${isMultiMode ? `
                <button type="button" id="abs-add-date-btn" class="min-h-[44px] px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[11px] font-extrabold shrink-0 whitespace-nowrap">＋ 日を追加</button>
              ` : ''}
            </div>
            ${(() => {
              const isPast = Boolean(curAbsDate && curAbsDate < today);
              const curFy = typeof getCurrentFiscalYear === 'function' ? getCurrentFiscalYear() : null;
              const selFy = typeof getFiscalYearFromISO === 'function' ? getFiscalYearFromISO(curAbsDate) : curFy;
              const isOtherFy = Boolean(curFy && selFy && selFy !== curFy);
              if (!isPast && !isOtherFy) return '';
              return `<p class="px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-[10px] font-bold text-amber-950">${isOtherFy ? `⚠️ 今年度（${curFy}年度）以外の日付（${selFy}年度）が選択されています。` : '⚠️ 過去の日付が選択されています（登録後はデフォルトの「今日以降」には表示されません）。'}</p>`;
            })()}
            <div class="flex flex-wrap gap-1.5 pt-0.5">
              ${quickDates.map(q => {
                const active = curAbsDates.includes(q.iso);
                return `
                  <button type="button" data-abs-qdate="${esc(q.iso)}"
                    class="abs-qdate-btn min-h-[40px] px-3 py-1.5 rounded-xl border text-[11px] font-extrabold transition ${active ? 'bg-rose-600 text-white border-rose-600 shadow-sm' : 'bg-slate-50 hover:bg-rose-50 text-slate-700 border-slate-200'}">
                    ${active ? '✓ ' : ''}${q.label ? `${esc(q.label)} ` : ''}${esc(q.short)}
                  </button>
                `;
              }).join('')}
            </div>

            ${isMultiMode ? `
              <div id="abs-selected-dates" class="flex flex-wrap gap-1.5 p-2 rounded-2xl bg-slate-50 border border-slate-200/80 min-h-[44px] items-center">
                ${curAbsDates.length ? curAbsDates.map(d => {
                  const isOff = typeof isRegularOffDay === 'function' && isRegularOffDay(d);
                  return `
                    <button type="button" data-abs-rm="${esc(d)}" aria-label="${esc(d)}を解除"
                      class="abs-rm-date-btn min-h-[40px] inline-flex items-center gap-1.5 pl-3 pr-2.5 py-1.5 rounded-xl border text-[11px] font-extrabold ${isOff ? 'bg-amber-50 border-amber-300 text-amber-900' : 'bg-white border-rose-200 text-slate-800 hover:bg-rose-50'}">
                      <span>${esc(formatShortDateWithDay(d))}${isOff ? '(定休)' : ''}</span>
                      <span class="text-rose-600 font-bold">×</span>
                    </button>
                  `;
                }).join('') : '<span class="text-[10px] text-slate-500 px-1">上のカレンダーやボタンから日付を追加してください</span>'}
              </div>
              <details class="rounded-xl bg-slate-50/80 border border-slate-200/80 px-2.5 py-1.5">
                <summary class="text-[10px] font-extrabold text-slate-600 cursor-pointer select-none">📅 連続期間でまとめて追加（例：〇日〜〇日）</summary>
                <div class="mt-2 space-y-2">
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <label for="abs-range-end" class="text-[10px] font-bold text-slate-500">終了日：</label>
                    <input id="abs-range-end" type="date" value="${esc(curAbsRangeEnd)}"
                      class="flex-1 min-w-[130px] px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold text-slate-900">
                    <button type="button" id="abs-add-range-btn" class="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-extrabold shrink-0">期間を追加</button>
                  </div>
                  <label class="inline-flex items-center gap-1.5 text-[10px] font-bold text-slate-600 cursor-pointer">
                    <input id="abs-skip-off" type="checkbox" ${curAbsSkipOff ? 'checked' : ''} class="rounded border-slate-300 text-rose-600">
                    <span>定休日（木・日）を自動で除く</span>
                  </label>
                </div>
              </details>
            ` : ''}
          </div>
          ${defaultAbsDate !== today ? `
            <p class="text-[10px] font-bold text-amber-800 bg-amber-50/80 border border-amber-200 px-2.5 py-1.5 rounded-xl leading-relaxed">
              💡 本日${todayWd ? `（${esc(todayWd)}）` : ''}は練習休みの予定のため、次回練習日（${esc(formatShortDateWithDay(defaultAbsDate))}）を初期表示しています（例外練習がある日は日付を変更できます）
            </p>
          ` : ''}
          <div class="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <div class="sm:col-span-4">
              <label for="abs-type" class="block text-[10px] font-extrabold text-slate-600 mb-1">種別</label>
              <select id="abs-type" class="w-full min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
                ${absTypes.map(tp => `<option value="${esc(tp)}" ${curAbsType === tp ? 'selected' : ''}>${esc(tp)}</option>`).join('')}
              </select>
            </div>
            <div class="sm:col-span-8">
              <label for="abs-note" class="block text-[10px] font-extrabold text-slate-600 mb-1">備考（理由・時間など 🔒役職・顧問限定）</label>
              <textarea id="abs-note" data-autogrow="1" rows="2" maxlength="80" placeholder="例：7限のため16:35参加 / 16:30早退 / 通院"
                class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">${esc(curAbsNote)}</textarea>
            </div>
          </div>
          <p class="text-[10px] text-slate-500 leading-relaxed">※プライバシー保護のため、住所・電話番号・詳しい病名や医療情報などは入力せず、簡潔に記載してください。</p>
          <button type="submit" id="abs-submit-btn" class="w-full py-3 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shadow-md transition">
            ${curAbsDates.length > 1 ? `📨 ${curAbsDates.length}日分をまとめて登録する` : '📨 欠席・遅刻予定を登録する'}
          </button>
        </form>
      </section>

      <section class="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-3.5 md:p-5 space-y-2.5 shadow-sm">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="min-w-0">
            <h3 class="text-sm font-extrabold text-slate-900">📋 欠席予定一覧</h3>
            <p class="text-[10px] text-slate-400">備考理由は本人・顧問・役職のみ表示</p>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            ${isAdvisor() ? `<button type="button" id="abs-purge-notes-btn" class="px-2.5 py-1 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[10px] font-extrabold shrink-0 whitespace-nowrap">🧹 過去理由を消去</button>` : ''}
            ${canExportCsv ? `<button type="button" id="abs-csv-btn" class="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-extrabold shrink-0 whitespace-nowrap">📥 CSV出力</button>` : ''}
          </div>
        </div>
        <div class="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-2xl">
          <button type="button" data-abs-f="upcoming" class="abs-f-btn min-h-[44px] py-1.5 px-1 rounded-xl text-[11px] font-extrabold leading-tight flex flex-col sm:flex-row items-center justify-center sm:gap-1 ${f === 'upcoming' ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-600'}"><span>今後</span><span class="text-[10px] opacity-85">(${upcomingCount})</span></button>
          <button type="button" data-abs-f="today" class="abs-f-btn min-h-[44px] py-1.5 px-1 rounded-xl text-[11px] font-extrabold leading-tight flex flex-col sm:flex-row items-center justify-center sm:gap-1 ${f === 'today' ? 'bg-rose-600 text-white shadow-sm' : 'text-slate-600'}"><span>今日</span><span class="text-[10px] opacity-85">(${todayCount})</span></button>
          <button type="button" data-abs-f="all" class="abs-f-btn min-h-[44px] py-1.5 px-1 rounded-xl text-[11px] font-extrabold leading-tight flex flex-col sm:flex-row items-center justify-center sm:gap-1 ${f === 'all' ? 'bg-navy-900 text-white shadow-sm' : 'text-slate-600'}"><span>全件</span><span class="text-[10px] opacity-85">(${all.length})</span></button>
        </div>
        <div class="grid grid-cols-1 xl:grid-cols-2 gap-2">
          ${shown.length ? (() => {
            const absLimit = Math.max(50, Number(ui.absenceVisibleLimit) || 50);
            const absSlice = shown.slice(0, absLimit);
            const absRemain = Math.max(0, shown.length - absSlice.length);
            return absSlice.map(a => {
              const canDel = isActiveMemberProfile() && (Boolean(a.member_id && currentUser?.id && a.member_id === currentUser.id) || canEditPlan() || canEditPartPlan() || (typeof canManageAdminTasks === 'function' && canManageAdminTasks()));
              const showNote = typeof canViewAbsenceNote === 'function' ? canViewAbsenceNote(a) : false;
              const isProxyRow = Boolean(a.reported_by && a.member_id && a.reported_by !== a.member_id);
              const proxyReporterName = (isProxyRow && showNote && typeof resolveMemberDisplayName === 'function')
                ? resolveMemberDisplayName(a.reported_by, '')
                : '';
              return `
                <div class="p-2.5 rounded-2xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2">
                  <div class="min-w-0 flex-1 space-y-0.5">
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <span class="px-2 py-0.5 rounded-lg bg-navy-900 text-white text-[10px] font-extrabold shrink-0">${esc(formatShortDateWithDay(a.target_date))}</span>
                      ${absenceTypeBadgeHTML(a.absence_type)}
                      <span class="text-xs font-extrabold text-slate-900 break-words">${esc(typeof resolveMemberDisplayName === 'function' ? resolveMemberDisplayName(a.member_id, a.member_name) : a.member_name)}</span>
                      ${getMemberMetaBadgeHTML(a.member_id)}
                      ${isProxyRow ? `<span class="px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-700 text-[9px] font-extrabold shrink-0">代理${proxyReporterName ? `:${esc(proxyReporterName)}` : ''}</span>` : ''}
                    </div>
                    ${(showNote && a.note) ? `<p class="text-[11px] text-slate-600 break-words">${esc(a.note)}</p>` : ''}
                  </div>
                  ${canDel ? `<button type="button" data-del-abs="${esc(a.id)}" class="del-abs-btn min-h-[40px] px-3 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-extrabold shrink-0 whitespace-nowrap">削除</button>` : ''}
                </div>
              `;
            }).join('') + (absRemain > 0 ? `
              <div class="xl:col-span-2 pt-1 text-center">
                <button type="button" id="abs-show-more-btn" class="min-h-[44px] px-4 py-2 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold transition">
                  ▼ さらに${Math.min(50, absRemain)}件を表示（残り ${absRemain}件）
                </button>
              </div>
            ` : '');
          })() : '<div class="xl:col-span-2 text-center py-5 space-y-2"><p class="text-xs font-bold text-slate-500">該当する欠席・遅刻予定はありません</p><button type="button" id="abs-empty-open-btn" class="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold">＋ 欠席を連絡する</button></div>'}
        </div>
      </section>
    </div>
  `;
}

function bindAbsenceEvents() {
  const today = getTodayISO();
  const defaultAbsDate = typeof getNextPracticeDateISO === 'function' ? getNextPracticeDateISO(today) : today;
  const getDraftDates = () => {
    const raw = (ui.absDraft && ui.absDraft.baseToday === today && Array.isArray(ui.absDraft.dates))
      ? ui.absDraft.dates
      : [document.getElementById('abs-date')?.value || defaultAbsDate];
    return Array.from(new Set(
      raw.map(d => String(d || '').slice(0, 10)).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
    )).sort();
  };

  const syncAbsDraftFromDOM = (overrideDates, extraPatch = {}) => {
    const nameEl = document.getElementById('abs-name');
    const memIdEl = document.getElementById('abs-member-id');
    const proxyQEl = document.getElementById('abs-proxy-search');
    const dateEl = document.getElementById('abs-date');
    const rangeEndEl = document.getElementById('abs-range-end');
    const skipOffEl = document.getElementById('abs-skip-off');
    const typeEl = document.getElementById('abs-type');
    const noteEl = document.getElementById('abs-note');
    if (!nameEl && !dateEl && !typeEl && !noteEl) return;
    const prev = (ui.absDraft && ui.absDraft.baseToday === today) ? ui.absDraft : {};
    const isStaffUser = typeof isNonSingingStaffProfile === 'function' ? isNonSingingStaffProfile() : isAdvisor();
    const nextMultiMode = typeof extraPatch.multiMode === 'boolean' ? extraPatch.multiMode : Boolean(prev.multiMode);
    const dates = Array.isArray(overrideDates)
      ? Array.from(new Set(overrideDates.map(d => String(d || '').slice(0, 10)).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)))).sort()
      : getDraftDates();
    ui.absDraft = {
      baseToday: today,
      isProxy: typeof extraPatch.isProxy === 'boolean' ? extraPatch.isProxy : (typeof prev.isProxy === 'boolean' ? prev.isProxy : Boolean(isStaffUser)),
      memberId: extraPatch.memberId !== undefined ? extraPatch.memberId : (memIdEl ? memIdEl.value : (prev.memberId || '')),
      name: extraPatch.name !== undefined ? extraPatch.name : (nameEl ? nameEl.value : (prev.name || '')),
      proxyQuery: extraPatch.proxyQuery !== undefined ? extraPatch.proxyQuery : (proxyQEl ? proxyQEl.value : (prev.proxyQuery || '')),
      date: extraPatch.date !== undefined ? extraPatch.date : (dateEl ? dateEl.value : defaultAbsDate),
      dates,
      multiMode: nextMultiMode,
      rangeEnd: rangeEndEl ? rangeEndEl.value : (prev.rangeEnd || ''),
      skipOff: skipOffEl ? skipOffEl.checked : (prev.skipOff !== undefined ? prev.skipOff !== false : true),
      type: typeEl ? typeEl.value : '欠席',
      note: noteEl ? noteEl.value : ''
    };
  };

  const confirmDiscardAbsDraft = async () => {
    const hasDraftNote = String(document.getElementById('abs-note')?.value || ui.absDraft?.note || '').trim().length > 0;
    if (!hasDraftNote) return true;
    return openConfirmDialog({
      title: '入力中の内容を破棄しますか？',
      message: '備考欄に入力された内容がまだ送信されていません。フォームを閉じますか？',
      confirmLabel: '破棄して閉じる',
      cancelLabel: '入力を続ける',
      tone: 'danger',
      stackButtons: true
    });
  };

  document.getElementById('abs-toggle-form-btn')?.addEventListener('click', async () => {
    const isOpen = Boolean(ui.absFormOpen || (ui.absDraft && ui.absDraft.baseToday === today));
    if (isOpen && !(await confirmDiscardAbsDraft())) return;
    const nextOpen = !isOpen;
    ui.absFormOpen = nextOpen;
    if (!nextOpen) ui.absDraft = null;
    renderView();
  });

  document.getElementById('abs-close-form-btn')?.addEventListener('click', async () => {
    if (!(await confirmDiscardAbsDraft())) return;
    ui.absFormOpen = false;
    ui.absDraft = null;
    renderView();
  });

  document.getElementById('abs-toggle-proxy-btn')?.addEventListener('click', () => {
    const prev = (ui.absDraft && ui.absDraft.baseToday === today) ? ui.absDraft : {};
    const nextProxy = !prev.isProxy;
    syncAbsDraftFromDOM(undefined, {
      isProxy: nextProxy,
      memberId: nextProxy ? '' : (currentUser?.id || ''),
      name: nextProxy ? '' : (profile?.nickname || ''),
      proxyQuery: ''
    });
    renderView();
  });

  document.getElementById('abs-clear-proxy-member')?.addEventListener('click', () => {
    syncAbsDraftFromDOM(undefined, { memberId: '', name: '', proxyQuery: '' });
    renderView();
  });

  const bindPickMemberButtons = (scopeEl) => {
    (scopeEl || document).querySelectorAll('.abs-pick-member-btn').forEach(b => b.addEventListener('click', () => {
      const mid = b.dataset.absPickMember || '';
      const mem = (db.members || []).find(m => m && m.id === mid);
      if (!mem) return;
      syncAbsDraftFromDOM(undefined, { isProxy: true, memberId: mem.id, name: mem.nickname || '', proxyQuery: '' });
      renderView();
    }));
  };

  const proxySearchIn = document.getElementById('abs-proxy-search');
  if (proxySearchIn) {
    const updateProxyCandidatesOnly = (qRaw) => {
      const q = String(qRaw || '').trim().toLowerCase();
      syncAbsDraftFromDOM(undefined, { proxyQuery: qRaw });
      const wrap = document.getElementById('abs-proxy-candidates');
      if (!wrap) return;
      const pool = (db.members || []).filter(m => m && m.is_approved !== false && (typeof isRetiredMember !== 'function' || !isRetiredMember(m)) && !(typeof isOnLeaveMember === 'function' ? isOnLeaveMember(m) : m.member_status === 'leave') && (!currentUser?.id || m.id !== currentUser.id));
      const matched = pool.filter(m => {
        if (!q) return true;
        const hay = `${m.nickname || ''} ${m.part || ''} ${m.cohort ? `${m.cohort}期` : ''}`.toLowerCase();
        return hay.includes(q);
      });
      wrap.innerHTML = matched.length ? matched.map(m => `
        <button type="button" data-abs-pick-member="${esc(m.id)}"
          class="abs-pick-member-btn min-h-[40px] px-3 py-1.5 rounded-xl bg-white hover:bg-indigo-100 border border-indigo-200 text-[11px] font-extrabold text-slate-800">
          ${esc(m.nickname || '部員')}${m.cohort ? `<span class="text-slate-400 font-normal ml-0.5">(${esc(m.cohort)}期${m.part ? `・${esc(m.part.slice(0, 1))}` : ''})</span>` : ''}
        </button>
      `).join('') : '<span class="text-[11px] text-slate-400 px-1 py-2">該当する現役部員が見つかりません</span>';
      bindPickMemberButtons(wrap);
    };
    if (typeof bindImeSafeSearchInput === 'function') {
      bindImeSafeSearchInput(proxySearchIn, { debounceMs: 80, onSearch: updateProxyCandidatesOnly });
    } else {
      proxySearchIn.addEventListener('input', e => updateProxyCandidatesOnly(e.target.value));
    }
  }

  bindPickMemberButtons(document);

  document.querySelectorAll('.abs-mode-btn').forEach(b => b.addEventListener('click', () => {
    const toMulti = b.dataset.absMode === 'multi';
    const curDateVal = String(document.getElementById('abs-date')?.value || defaultAbsDate).slice(0, 10);
    const curDates = getDraftDates();
    const nextDates = toMulti
      ? (curDates.length ? curDates : [curDateVal])
      : [curDates.includes(curDateVal) ? curDateVal : (curDates[0] || curDateVal)];
    syncAbsDraftFromDOM(nextDates, { multiMode: toMulti, date: nextDates[0] || curDateVal });
    renderView();
  }));

  document.getElementById('abs-date')?.addEventListener('change', e => {
    const clean = String(e.target.value || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) { syncAbsDraftFromDOM(); return; }
    const isMulti = Boolean(ui.absDraft && ui.absDraft.baseToday === today && ui.absDraft.multiMode);
    if (!isMulti) {
      syncAbsDraftFromDOM([clean], { multiMode: false, date: clean });
      renderView();
    } else {
      // 複数日モード時はカレンダー変更だけで勝手に入らず「＋日を追加」またはクイックボタンで明示追加（0件時のみ初期セット）
      const curDates = getDraftDates();
      syncAbsDraftFromDOM(curDates.length ? curDates : [clean], { multiMode: true, date: clean });
      renderView();
    }
  });
  document.getElementById('abs-add-date-btn')?.addEventListener('click', () => {
    const clean = String(document.getElementById('abs-date')?.value || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
      showToast('追加する日付を選択してください', 'warn');
      return;
    }
    const curDates = getDraftDates();
    if (curDates.includes(clean)) {
      showToast(`${formatShortDateWithDay(clean)} はすでに選択中です`, 'info');
      return;
    }
    syncAbsDraftFromDOM([...curDates, clean], { multiMode: true });
    renderView();
  });
  document.querySelectorAll('.abs-qdate-btn').forEach(btn => btn.addEventListener('click', () => {
    const target = String(btn.dataset.absQdate || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(target)) return;
    const isMulti = Boolean(ui.absDraft && ui.absDraft.baseToday === today && ui.absDraft.multiMode);
    const dateEl = document.getElementById('abs-date');
    if (dateEl) dateEl.value = target;
    if (!isMulti) {
      syncAbsDraftFromDOM([target], { multiMode: false, date: target });
      renderView();
      return;
    }
    const curDates = getDraftDates();
    const nextDates = curDates.includes(target)
      ? curDates.filter(d => d !== target)
      : [...curDates, target];
    syncAbsDraftFromDOM(nextDates, { multiMode: true, date: target });
    renderView();
  }));
  document.querySelectorAll('.abs-rm-date-btn').forEach(btn => btn.addEventListener('click', () => {
    const rm = String(btn.dataset.absRm || '').slice(0, 10);
    const nextDates = getDraftDates().filter(d => d !== rm);
    syncAbsDraftFromDOM(nextDates, { multiMode: true });
    renderView();
  }));
  document.getElementById('abs-empty-open-btn')?.addEventListener('click', () => {
    ui.absFormOpen = true;
    renderView();
    requestAnimationFrame(() => document.getElementById('abs-date')?.focus());
  });
  document.getElementById('abs-show-more-btn')?.addEventListener('click', () => {
    ui.absenceVisibleLimit = (Number(ui.absenceVisibleLimit) || 50) + 50;
    renderView();
  });
  document.getElementById('abs-range-end')?.addEventListener('change', () => syncAbsDraftFromDOM());
  document.getElementById('abs-skip-off')?.addEventListener('change', () => syncAbsDraftFromDOM());
  document.getElementById('abs-add-range-btn')?.addEventListener('click', () => {
    const startStr = String(document.getElementById('abs-date')?.value || '').slice(0, 10);
    const endStr = String(document.getElementById('abs-range-end')?.value || '').slice(0, 10);
    const skipOff = document.getElementById('abs-skip-off')?.checked !== false;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startStr) || !/^\d{4}-\d{2}-\d{2}$/.test(endStr)) {
      showToast('開始日（上の日にち）と終了日を入力してください', 'warn');
      return;
    }
    const startD = Date.UTC(Number(startStr.slice(0, 4)), Number(startStr.slice(5, 7)) - 1, Number(startStr.slice(8, 10)));
    const endD = Date.UTC(Number(endStr.slice(0, 4)), Number(endStr.slice(5, 7)) - 1, Number(endStr.slice(8, 10)));
    if (Number.isNaN(startD) || Number.isNaN(endD) || endD < startD) {
      showToast('終了日は開始日以降を指定してください', 'warn');
      return;
    }
    const spanDays = Math.round((endD - startD) / 86400000) + 1;
    if (spanDays > 31) {
      showToast('一度に追加できる期間は最大31日間です', 'warn');
      return;
    }
    const added = [];
    for (let i = 0; i < spanDays; i++) {
      const iso = typeof offsetDateISO === 'function'
        ? offsetDateISO(i, startStr)
        : new Date(startD + i * 86400000).toISOString().slice(0, 10);
      if (skipOff && typeof isRegularOffDay === 'function' && isRegularOffDay(iso)) continue;
      added.push(iso);
    }
    if (!added.length) {
      showToast('指定期間に該当する練習日がありませんでした', 'warn');
      return;
    }
    const curDates = getDraftDates();
    syncAbsDraftFromDOM([...curDates, ...added], { multiMode: true });
    renderView();
    showToast(`📅 ${added.length}日分を選択に追加しました`, 'info');
  });
  document.getElementById('abs-type')?.addEventListener('change', () => syncAbsDraftFromDOM());
  document.getElementById('abs-note')?.addEventListener('input', () => syncAbsDraftFromDOM());

  document.querySelectorAll('.abs-f-btn').forEach(b => b.addEventListener('click', () => {
    syncAbsDraftFromDOM();
    ui.absenceFilter = b.dataset.absF;
    ui.absenceVisibleLimit = 50;
    renderView();
  }));

  document.getElementById('absence-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    if (!sb) { showToast('データベース未接続です', 'error'); return; }
    const btn = document.getElementById('abs-submit-btn');
    const isStaffUser = typeof isNonSingingStaffProfile === 'function' ? isNonSingingStaffProfile() : isAdvisor();
    const canProxy = typeof canProxyReportAbsence === 'function'
      ? canProxyReportAbsence()
      : Boolean(isStaffUser || canEditPlan() || canEditPartPlan());
    const isProxy = canProxy && ((ui.absDraft && ui.absDraft.baseToday === today && typeof ui.absDraft.isProxy === 'boolean')
      ? ui.absDraft.isProxy
      : Boolean(isStaffUser));
    const pickedMemberId = document.getElementById('abs-member-id')?.value.trim() || '';
    let member_name = document.getElementById('abs-name')?.value.trim() || '';
    let member_id = null;

    if (isProxy) {
      if (!canProxy) {
        showToast('代理入力は顧問・幹部・パートリーダーのみ行えます', 'warn');
        return;
      }
      const mem = pickedMemberId ? (db.members || []).find(m => m && m.id === pickedMemberId) : null;
      if (!mem) {
        showToast('代理入力する部員をサジェスト一覧から選択してください', 'warn');
        return;
      }
      member_id = mem.id;
      member_name = String(mem.nickname || '部員').trim();
    } else {
      member_id = currentUser?.id || null;
      member_name = String(profile?.nickname || member_name || '').trim();
    }

    const isMulti = Boolean(ui.absDraft && ui.absDraft.baseToday === today && ui.absDraft.multiMode);
    const hasExplicitDraftDates = Boolean(ui.absDraft && ui.absDraft.baseToday === today && Array.isArray(ui.absDraft.dates));
    const dates = getDraftDates();
    const fallbackDate = String(document.getElementById('abs-date')?.value || '').slice(0, 10);
    const targetDates = !isMulti
      ? (/^\d{4}-\d{2}-\d{2}$/.test(fallbackDate) ? [fallbackDate] : dates.slice(0, 1))
      : (hasExplicitDraftDates ? dates : (dates.length ? dates : (/^\d{4}-\d{2}-\d{2}$/.test(fallbackDate) ? [fallbackDate] : [])));
    const absence_type = document.getElementById('abs-type')?.value || '欠席';
    const note = document.getElementById('abs-note')?.value.trim() || '';
    if (!member_name || !targetDates.length) {
      showToast('対象メンバーと1日以上の日にちを選択してください', 'warn');
      return;
    }

    if (btn) { btn.disabled = true; btn.textContent = '登録中...'; }
    try {
      const existingByDate = new Map();
      (db.absences || []).forEach(a => {
        if (!a) return;
        const sameMember = member_id ? String(a.member_id || '') === String(member_id) : String(a.member_name || '').trim() === member_name;
        if (sameMember && a.target_date) existingByDate.set(String(a.target_date).slice(0, 10), a);
      });
      const dupDates = targetDates.filter(d => existingByDate.has(d));
      let updateDuplicates = false;
      if (dupDates.length > 0) {
        updateDuplicates = await openConfirmDialog({
          title: '重複する連絡の更新確認',
          message: `${dupDates.map(d => formatShortDateWithDay(d)).join('、')} は既に連絡が登録されています。\n既存の予定を新しい内容で上書き更新しますか？\n（キャンセルすると重複日を除いて登録します）`,
          confirmLabel: '上書き更新する',
          cancelLabel: '重複日を除く',
          tone: 'primary'
        });
      }
      const reporterUid = currentUser?.id || null;
      if (typeof markLocalWrite === 'function') markLocalWrite();
      let insertedCount = 0;
      let updatedCount = 0;
      if (updateDuplicates) {
        for (const td of dupDates) {
          const ex = existingByDate.get(td);
          const updRes = await sb.from('absences').update({ absence_type, note, member_name }).eq('id', ex.id).select('id');
          assertAffectedRows(updRes, 1, '既存の欠席予定が見つからないか、更新の権限がありません');
          Object.assign(ex, { absence_type, note, member_name });
          updatedCount++;
        }
      }
      const toInsertDates = targetDates.filter(d => !existingByDate.has(d));
      if (toInsertDates.length === 0 && updatedCount === 0) {
        showToast('選択された日はすでに登録済みのため追加しませんでした', 'info');
        return;
      }
      const insertRows = toInsertDates.map(target_date => ({
        id: genId('abs'),
        target_date,
        member_id,
        member_name,
        absence_type,
        note,
        reported_by: reporterUid
      }));
      let error = null;
      if (insertRows.length) {
        let res = await sb.from('absences').insert(insertRows);
        error = res.error;
        // マイグレーション未適用時のみ reported_by なしで再試行
        if (error && /reported_by|column|schema cache/i.test(String(error.message || ''))) {
          const legacyRows = insertRows.map(({ reported_by: _rb, ...rest }) => rest);
          const retry = await sb.from('absences').insert(legacyRows);
          error = retry.error;
        }
        insertedCount = insertRows.length;
      }
      if (error) {
        showToast(error.message, 'error');
        return;
      }
      db.absences.unshift(...insertRows);
      ui.absDraft = null;
      ui.absFormOpen = false;
      renderView();
      const msg = targetDates.length === 1
        ? `🗓️ ${formatShortDateWithDay(targetDates[0])} の${absence_type}予定を登録しました`
        : `🗓️ ${targetDates.length}日分（${formatShortDateWithDay(targetDates[0])} ほか）の${absence_type}予定をまとめて登録しました`;
      showToast(msg, 'success');
    } catch (err) {
      showToast(`通信エラー：${err?.message || err}`, 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = targetDates.length > 1 ? `📨 ${targetDates.length}日分をまとめて登録する` : '📨 欠席・遅刻予定を登録する';
      }
    }
  });

  // 誤タップ削除を防ぐ2段階確認（4.5秒で自動リセット）
  document.querySelectorAll('.del-abs-btn').forEach(b => b.addEventListener('click', async () => {
    if (!sb) return;
    if (b.dataset.confirmStep !== '1') {
      b.dataset.confirmStep = '1';
      b.textContent = '本当に削除？';
      b.className = 'del-abs-btn min-h-[40px] px-3 py-1.5 rounded-lg bg-rose-600 text-white text-[11px] font-extrabold shrink-0';
      if (b._resetTimer) clearTimeout(b._resetTimer);
      b._resetTimer = setTimeout(() => {
        if (!b.isConnected || b.disabled) return;
        b.dataset.confirmStep = '';
        b.textContent = '削除';
        b.className = 'del-abs-btn min-h-[40px] px-3 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-extrabold shrink-0 whitespace-nowrap';
      }, 4500);
      return;
    }
    if (b._resetTimer) clearTimeout(b._resetTimer);
    const id = b.dataset.delAbs;
    b.disabled = true;
    try {
      const delRes = await sb.from('absences').delete().eq('id', id).select('id');
      if (delRes.error) {
        showToast(delRes.error.message, 'error');
        b.disabled = false;
        return;
      }
      assertAffectedRows(delRes, 1, '欠席予定が見つからないか、削除の権限がありません');
      db.absences = db.absences.filter(a => a.id !== id);
      renderView();
      showToast('欠席予定を削除しました', 'info');
    } catch (err) {
      b.disabled = false;
      showToast(`削除エラー：${err?.message || err}`, 'error');
    }
  }));

  document.getElementById('abs-purge-notes-btn')?.addEventListener('click', () => {
    if (!isAdvisor() || !sb) return;
    const nowJst = new Date(Date.now() + 9 * 3600000);
    const defaultFyEndYear = (nowJst.getUTCMonth() + 1) >= 4 ? nowJst.getUTCFullYear() : (nowJst.getUTCFullYear() - 1);
    const defaultCutoff = `${defaultFyEndYear}-03-31`;
    openModal(`
      <form id="abs-purge-form" class="space-y-3">
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-sm font-extrabold text-rose-800">🧹 年度末プライバシー整理（過去理由の消去）</h3>
          <button type="button" data-close-modal="1" aria-label="閉じる" class="w-11 h-11 rounded-full bg-slate-100 hover:bg-slate-200 font-bold flex items-center justify-center shrink-0">×</button>
        </div>
        <p class="text-xs text-slate-700 leading-relaxed">
          指定日以前の「欠席・遅刻理由（自由記述）」のみを一括消去します。<br>
          （日付・欠席区分などの出欠記録はそのまま残ります／元に戻せません）
        </p>
        <div>
          <label for="abs-purge-date-in" class="block text-[11px] font-extrabold text-slate-700 mb-1">消去する基準日（この日以前を消去）</label>
          <input id="abs-purge-date-in" type="date" required value="${esc(defaultCutoff)}"
            class="w-full min-h-[44px] px-3 py-2 rounded-2xl bg-slate-50 border border-slate-300 text-sm font-bold">
        </div>
        <div class="flex flex-col-reverse gap-2.5 pt-1">
          <button type="button" data-close-modal="1" class="w-full min-h-[44px] py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold">キャンセル</button>
          <button type="submit" id="abs-purge-exec-btn" class="w-full min-h-[44px] py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shadow-sm">🧹 確認へ進む</button>
        </div>
      </form>
    `, mRoot => {
      mRoot.querySelector('#abs-purge-form')?.addEventListener('submit', async ev => {
        ev.preventDefault();
        const cleanDate = String(mRoot.querySelector('#abs-purge-date-in')?.value || '').trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
          showToast('日付を正しく選択してください', 'warn');
          return;
        }
        const ok = await openConfirmDialog({
          title: '最終確認：過去理由の完全消去',
          message: `${cleanDate} 以前の欠席理由テキストを完全に消去します。\n本当に実行しますか？（元に戻せません）`,
          confirmLabel: '🧹 完全に消去する',
          cancelLabel: 'キャンセル',
          tone: 'danger',
          stackButtons: true
        });
        if (!ok) return;
        const execBtn = mRoot.querySelector('#abs-purge-exec-btn');
        if (execBtn) { execBtn.disabled = true; execBtn.textContent = '消去中…'; }
        try {
          if (typeof markLocalWrite === 'function') markLocalWrite();
          const { data, error } = await sb.rpc('purge_sensitive_absence_notes_before', { p_before_date: cleanDate });
          if (error) throw new Error(error.message);
          if (data && data.ok === false) throw new Error(data.error || '消去に失敗しました');
          const cnt = Number(data?.deleted_count || 0);
          (db.absences || []).forEach(a => {
            if (String(a.target_date || '').slice(0, 10) <= cleanDate) a.note = '';
          });
          closeModal(true);
          if (ui.tab === 'absence') renderView();
          showToast(`🧹 ${cleanDate} 以前の欠席理由 ${cnt}件 を消去しました`, 'success');
        } catch (err) {
          if (execBtn && execBtn.isConnected) { execBtn.disabled = false; execBtn.textContent = '🧹 確認へ進む'; }
          showToast(`消去エラー: ${err?.message || err}`, 'error');
        }
      });
    });
  });

  document.getElementById('abs-csv-btn')?.addEventListener('click', () => {
    const canExport = typeof canExportAbsenceCsv === 'function'
      ? canExportAbsenceCsv()
      : (isAdvisor() || canEditPlan() || canEditPartPlan());
    if (!canExport) {
      showToast('CSV出力は顧問・幹部・パートリーダー専用です', 'warn');
      return;
    }
    const rows = [...(db.absences || [])].sort((a, b) => String(a.target_date || '').localeCompare(String(b.target_date || '')));
    if (!rows.length) { showToast('出力するデータがありません', 'warn'); return; }
    const csvEsc = typeof escapeCsvCell === 'function'
      ? escapeCsvCell
      : (v => `"${String(v ?? '').replace(/^([\s]*[=+\-@])/, "'$1").replace(/"/g, '""')}"`);
    const lines = [
      ['名前', '日にち', '種別', '備考'].map(csvEsc).join(','),
      ...rows.map(a => [
        typeof resolveMemberDisplayName === 'function' ? resolveMemberDisplayName(a.member_id, a.member_name) : a.member_name,
        String(a.target_date || '').slice(0, 10).replace(/-/g, '/'),
        a.absence_type,
        (typeof canViewAbsenceNote === 'function' ? (canViewAbsenceNote(a) ? a.note : '') : '')
      ].map(csvEsc).join(','))
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `choirlog_absences_${getTodayISO()}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast('📥 欠席予定一覧をCSV出力しました', 'success');
  });
}

// ----------------------------------------------------------------------------
// 3. 画面②：💬 顧問BOX（個別相談・顧問返信・顧問専用メモ）
// ----------------------------------------------------------------------------

function renderAdvisorBoxView() {
  const allMsgs = db.advisorMessages || [];
  if (isAdvisor()) {
    const f = ui.advisorFilter || 'all';
    const unrepliedCount = allMsgs.filter(m => !m.reply).length;
    const shown = allMsgs.filter(m => f === 'unreplied' ? !m.reply : (f === 'replied' ? Boolean(m.reply) : true));
    const expandedId = ui.advExpandedId || '';
    return `
      <div class="space-y-3 animate-fade">
        <section class="p-3.5 rounded-2xl bg-gradient-to-br from-amber-500 to-orange-500 text-navy-950 shadow-sm flex items-center justify-between gap-2 flex-wrap">
          <p class="text-xs font-extrabold">🏫 顧問BOX（個別相談一覧）</p>
          <p class="text-[11px] font-extrabold opacity-90">未返信 ${unrepliedCount}件 ／ 全 ${allMsgs.length}件</p>
        </section>
        <div class="grid grid-cols-3 gap-1 bg-white p-1 rounded-2xl border border-slate-200">
          <button type="button" data-adv-f="all" class="adv-f-btn py-1.5 rounded-xl text-[11px] font-extrabold whitespace-nowrap ${f === 'all' ? 'bg-navy-900 text-white' : 'text-slate-600'}">すべて(${allMsgs.length})</button>
          <button type="button" data-adv-f="unreplied" class="adv-f-btn py-1.5 rounded-xl text-[11px] font-extrabold whitespace-nowrap ${f === 'unreplied' ? 'bg-amber-500 text-navy-950' : 'text-slate-600'}">未返信(${unrepliedCount})</button>
          <button type="button" data-adv-f="replied" class="adv-f-btn py-1.5 rounded-xl text-[11px] font-extrabold whitespace-nowrap ${f === 'replied' ? 'bg-emerald-600 text-white' : 'text-slate-600'}">返信済(${allMsgs.length - unrepliedCount})</button>
        </div>
        <div class="space-y-2">
          ${shown.length ? (() => {
            const advLimit = Math.max(50, Number(ui.advBoxVisibleLimit) || 50);
            const advSlice = shown.slice(0, advLimit);
            const advRemain = Math.max(0, shown.length - advSlice.length);
            return advSlice.map(m => {
            const isOpen = expandedId === m.id;
            const authorName = typeof resolveMemberDisplayName === 'function' ? resolveMemberDisplayName(m.author_id, m.author_name) : m.author_name;
            const hasInternal = Boolean((db.internalMemos?.[m.id] || '').trim());
            const hasDraft = Boolean((ui.advReplyDrafts?.[m.id] || '').trim() && ui.advReplyDrafts[m.id] !== (m.reply || ''));
            const snippet = String(m.body || '').replace(/\s+/g, ' ').trim();
            return `
              <article data-adv-card="${esc(m.id)}" class="rounded-2xl bg-white border ${m.reply ? 'border-slate-200' : 'border-amber-300 shadow-sm'} overflow-hidden">
                <button type="button" data-adv-toggle="${esc(m.id)}" aria-expanded="${isOpen ? 'true' : 'false'}"
                  class="adv-toggle-btn w-full p-3 text-left flex items-center justify-between gap-2 hover:bg-slate-50/80 transition">
                  <div class="min-w-0 flex-1 space-y-1">
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <span class="px-1.5 py-0.5 rounded-md text-[10px] font-extrabold shrink-0 ${m.reply ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-100 text-amber-900 border border-amber-300'}">${m.reply ? '✅ 返信済' : '⏳ 未返信'}</span>
                      <span class="text-xs font-extrabold text-slate-900 truncate">${esc(authorName)}</span>
                      ${getMemberMetaBadgeHTML(m.author_id)}
                      <span class="text-[10px] font-extrabold text-indigo-700">・${esc(m.category)}</span>
                      <span data-adv-int-badge="${esc(m.id)}" class="${hasInternal ? '' : 'hidden '}px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[9px] font-extrabold">🔒メモ</span>
                      ${hasDraft ? '<span class="px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-700 text-[9px] font-extrabold">✏️下書</span>' : ''}
                    </div>
                    <p class="text-[11px] text-slate-600 truncate">${esc(snippet)}</p>
                  </div>
                  <div class="shrink-0 flex flex-col items-end gap-0.5">
                    <span class="text-[10px] text-slate-500 whitespace-nowrap">${esc(formatAdvisorMsgTime(m.time_label, m.created_at))}</span>
                    <span class="text-xs font-extrabold text-slate-500">${isOpen ? '▴' : '▾'}</span>
                  </div>
                </button>
                ${isOpen ? `
                  <div class="px-3.5 pb-3.5 pt-2.5 border-t border-slate-100 space-y-2.5 bg-slate-50">
                    <p class="text-xs text-slate-800 bg-white border border-slate-200 p-3 rounded-2xl leading-relaxed whitespace-pre-wrap break-words">${esc(m.body)}</p>
                    <div class="space-y-1.5">
                      <div class="flex items-center justify-between">
                        <span class="text-[10px] font-extrabold ${m.reply ? 'text-emerald-700' : 'text-amber-700'}">
                          ${m.reply ? `✅ 返信済${m.reply_time ? `（${esc(m.reply_time)}）` : ''}` : '⏳ 未返信'}
                        </span>
                      </div>
                      <textarea data-adv-reply-in="${esc(m.id)}" aria-label="生徒への返信" rows="2" placeholder="生徒への返信を入力..." class="w-full p-2.5 rounded-xl bg-white border border-indigo-200 text-xs leading-relaxed">${esc(Object.prototype.hasOwnProperty.call(ui.advReplyDrafts || {}, m.id) ? ui.advReplyDrafts[m.id] : (m.reply || ''))}</textarea>
                      <button type="button" data-adv-reply="${esc(m.id)}" class="adv-reply-btn w-full py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold transition">📨 返信を保存</button>
                    </div>
                    <div class="flex gap-1.5 pt-1 border-t border-slate-200/70">
                      <input type="text" data-adv-int-in="${esc(m.id)}" aria-label="顧問専用メモ" value="${esc(Object.prototype.hasOwnProperty.call(ui.advIntDrafts || {}, m.id) ? ui.advIntDrafts[m.id] : (db.internalMemos?.[m.id] || ''))}" placeholder="🔒 顧問専用メモ（生徒非表示）" class="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-amber-50/60 border border-amber-200 text-xs">
                      <button type="button" data-adv-int="${esc(m.id)}" class="adv-int-btn px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-navy-950 text-[10px] font-extrabold shrink-0 whitespace-nowrap">保存</button>
                    </div>
                  </div>
                ` : ''}
              </article>
            `;
          }).join('') + (advRemain > 0 ? `
              <div class="pt-1 text-center">
                <button type="button" id="adv-show-more-btn" class="min-h-[44px] px-4 py-2 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold transition">
                  ▼ さらに${Math.min(50, advRemain)}件を表示（残り ${advRemain}件）
                </button>
              </div>
            ` : '');
          })() : '<div class="text-center py-8 bg-white rounded-3xl border border-slate-200 space-y-2.5"><p class="text-xs font-bold text-slate-500">該当する相談はありません</p><button type="button" id="adv-reset-filter-btn" class="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold">フィルタを解除</button></div>'}
        </div>
      </div>
    `;
  }

  const myMsgs = allMsgs.filter(m => m.author_id === currentUser?.id);
  const stuDraft = (() => {
    if (ui.advStudentDraft) return ui.advStudentDraft;
    try {
      const raw = typeof safeStorageGet === 'function' ? safeStorageGet('session', 'choirlog_adv_box_student_draft', null) : null;
      if (raw) { const parsed = JSON.parse(raw); if (parsed && typeof parsed === 'object') { ui.advStudentDraft = parsed; return parsed; } }
    } catch (_) {}
    return null;
  })();
  const curAdvCat = stuDraft?.category || '発声・体調の相談';
  const curAdvBody = stuDraft?.body || '';
  const stuExpandedId = ui.advStuExpandedId || '';
  const advCategories = [
    { val: '発声・体調の相談', label: '🎤 発声・体調の相談' },
    { val: '練習進行・運営', label: '🎼 練習進行・運営の相談' },
    { val: 'パートの相談', label: '🎵 パート内の相談' },
    { val: 'その他・個別の連絡', label: '✉️ その他・個別の連絡' }
  ];
  return `
    <div class="space-y-3.5 lg:space-y-0 lg:grid lg:grid-cols-12 lg:gap-5 items-start animate-fade">
      <section class="lg:col-span-5 lg:sticky lg:top-20 bg-white rounded-3xl border border-slate-200 p-4 md:p-5 space-y-3 shadow-sm">
        <div>
          <h2 class="text-sm font-extrabold text-slate-900">💬 顧問へ個別相談する</h2>
          <p class="text-[10px] text-slate-500 mt-0.5">他の部員には見えず、顧問の先生だけに届きます</p>
        </div>
        <form id="adv-form" class="space-y-2.5">
          <label for="adv-cat" class="sr-only">相談カテゴリ</label>
          <select id="adv-cat" class="w-full px-3 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-bold">
            ${advCategories.map(c => `<option value="${esc(c.val)}" ${curAdvCat === c.val ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}
          </select>
          <label for="adv-body" class="sr-only">相談内容</label>
          <textarea id="adv-body" rows="4" required placeholder="顧問の先生へ伝えたいことを入力..." class="w-full p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs leading-relaxed">${esc(curAdvBody)}</textarea>
          <p class="text-[10px] text-slate-500 leading-relaxed">※住所・電話番号・詳細な診断名などの機微情報は入力せず、必要に応じて直接顧問へご相談ください。</p>
          <button type="submit" id="adv-submit-btn" class="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-md transition">📨 顧問へ送信する</button>
        </form>
      </section>

      <section class="lg:col-span-7 space-y-2">
        <div class="flex items-center justify-between px-1">
          <h3 class="text-xs font-extrabold text-slate-700">📩 あなたの送信履歴（${myMsgs.length}件）</h3>
          ${myMsgs.length ? '<span class="text-[10px] text-slate-400">タップで詳細・返信を表示</span>' : ''}
        </div>
        ${myMsgs.length ? (() => {
          const stuLimit = Math.max(50, Number(ui.advBoxVisibleLimit) || 50);
          const stuSlice = myMsgs.slice(0, stuLimit);
          const stuRemain = Math.max(0, myMsgs.length - stuSlice.length);
          return stuSlice.map(m => {
          const isOpen = stuExpandedId === m.id;
          const snippet = String(m.body || '').replace(/\s+/g, ' ').trim();
          return `
            <article class="rounded-2xl bg-white border ${m.reply ? 'border-indigo-200' : 'border-slate-200'} overflow-hidden">
              <button type="button" data-adv-stu-toggle="${esc(m.id)}" aria-expanded="${isOpen ? 'true' : 'false'}"
                class="adv-stu-toggle-btn w-full p-3 text-left flex items-center justify-between gap-2 hover:bg-slate-50/80 transition">
                <div class="min-w-0 flex-1 space-y-1">
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <span class="px-1.5 py-0.5 rounded-md text-[10px] font-extrabold shrink-0 ${m.reply ? 'bg-indigo-50 text-indigo-700 border border-indigo-200' : 'bg-slate-100 text-slate-500'}">${m.reply ? '🏫 返信あり' : '⏳ 返信待ち'}</span>
                    <span class="text-xs font-extrabold text-slate-800 truncate">${esc(m.category)}</span>
                  </div>
                  <p class="text-[11px] text-slate-600 line-clamp-1 break-words">${esc(snippet)}</p>
                </div>
                <div class="shrink-0 flex flex-col items-end gap-0.5">
                  <span class="text-[10px] text-slate-400 whitespace-nowrap">${esc(formatAdvisorMsgTime(m.time_label, m.created_at))}</span>
                  <span class="text-xs font-extrabold text-slate-400">${isOpen ? '▴' : '▾'}</span>
                </div>
              </button>
              ${isOpen ? `
                <div class="px-3.5 pb-3.5 pt-2.5 border-t border-slate-100 space-y-2 bg-slate-50">
                  <p class="text-xs text-slate-800 bg-white border border-slate-200 p-3 rounded-2xl leading-relaxed whitespace-pre-wrap break-words">${esc(m.body)}</p>
                  ${m.reply ? `
                    <div class="p-2.5 rounded-2xl bg-indigo-50 border border-indigo-200 space-y-0.5">
                      <div class="flex items-center justify-between text-[10px] font-extrabold text-indigo-800">
                        <span>🏫 顧問より</span>
                        ${m.reply_time ? `<span class="text-indigo-500 font-bold">${esc(m.reply_time)}</span>` : ''}
                      </div>
                      <p class="text-xs font-bold text-indigo-950 leading-relaxed whitespace-pre-wrap break-words">${esc(m.reply)}</p>
                    </div>
                  ` : '<p class="text-[10px] text-slate-400">⏳ 返信待ちです</p>'}
                </div>
              ` : ''}
            </article>
          `;
        }).join('') + (stuRemain > 0 ? `
            <div class="pt-1 text-center">
              <button type="button" id="adv-show-more-btn" class="min-h-[44px] px-4 py-2 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold transition">
                ▼ さらに${Math.min(50, stuRemain)}件を表示（残り ${stuRemain}件）
              </button>
            </div>
          ` : '');
        })() : '<p class="text-center text-xs text-slate-400 py-5 bg-white rounded-3xl border border-slate-200">送信履歴はありません</p>'}
      </section>
    </div>
  `;
}

function bindAdvisorBoxEvents() {
  document.querySelectorAll('.adv-toggle-btn').forEach(b => b.addEventListener('click', () => {
    const id = b.dataset.advToggle || '';
    ui.advExpandedId = (ui.advExpandedId === id) ? '' : id;
    renderView();
  }));

  document.querySelectorAll('.adv-stu-toggle-btn').forEach(b => b.addEventListener('click', () => {
    const id = b.dataset.advStuToggle || '';
    ui.advStuExpandedId = (ui.advStuExpandedId === id) ? '' : id;
    renderView();
  }));
  // フィルター切替やサイドバー移動でも入力途中の返信・専用メモが消えないようリアルタイム保護
  document.querySelectorAll('[data-adv-reply-in]').forEach(el => {
    el.addEventListener('input', () => {
      const mid = el.getAttribute('data-adv-reply-in');
      if (!mid) return;
      ui.advReplyDrafts = ui.advReplyDrafts || {};
      ui.advReplyDrafts[mid] = el.value;
    });
  });
  document.querySelectorAll('[data-adv-int-in]').forEach(el => {
    el.addEventListener('input', () => {
      const mid = el.getAttribute('data-adv-int-in');
      if (!mid) return;
      ui.advIntDrafts = ui.advIntDrafts || {};
      ui.advIntDrafts[mid] = el.value;
    });
  });

  document.querySelectorAll('.adv-f-btn').forEach(b => b.addEventListener('click', () => {
    ui.advisorFilter = b.dataset.advF;
    ui.advBoxVisibleLimit = 50;
    renderView();
  }));
  document.getElementById('adv-show-more-btn')?.addEventListener('click', () => {
    ui.advBoxVisibleLimit = (Number(ui.advBoxVisibleLimit) || 50) + 50;
    renderView();
  });
  document.getElementById('adv-reset-filter-btn')?.addEventListener('click', () => {
    ui.advisorFilter = 'all';
    ui.advBoxVisibleLimit = 50;
    renderView();
  });

  const syncAdvStudentDraftFromDOM = () => {
    const catEl = document.getElementById('adv-cat');
    const bodyEl = document.getElementById('adv-body');
    if (!catEl && !bodyEl) return;
    ui.advStudentDraft = {
      category: catEl ? catEl.value : '発声・体調の相談',
      body: bodyEl ? bodyEl.value : ''
    };
    try {
      if (typeof safeStorageSet === 'function') safeStorageSet('session', 'choirlog_adv_box_student_draft', JSON.stringify(ui.advStudentDraft));
    } catch (_) {}
  };
  document.getElementById('adv-cat')?.addEventListener('change', syncAdvStudentDraftFromDOM);
  document.getElementById('adv-body')?.addEventListener('input', syncAdvStudentDraftFromDOM);

  document.getElementById('adv-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    if (!sb || !currentUser?.id) {
      showToast('ログイン状態を確認できません', 'error');
      return;
    }
    const body = document.getElementById('adv-body')?.value.trim() || '';
    if (!body) {
      showToast('相談内容を入力してください', 'warn');
      return;
    }
    const btn = document.getElementById('adv-submit-btn');
    if (btn) { btn.disabled = true; btn.textContent = '送信中...'; }
    try {
      const row = {
        id: genId('am'),
        author_id: currentUser.id,
        author_email: currentUser.email || '',
        author_role: profile?.role || 'member',
        author_name: profile?.nickname || '部員',
        category: document.getElementById('adv-cat')?.value || 'その他',
        body,
        time_label: `${formatShortDate(getTodayISO())} ${nowTimeStr()}`,
        reply: '',
        reply_time: '',
        created_at: new Date().toISOString()
      };
      const { error } = await sb.from('advisor_messages').insert(row);
      if (error) { showToast(error.message, 'error'); return; }
      db.advisorMessages.unshift(row);
      ui.advStudentDraft = null;
      try { if (typeof safeStorageRemove === 'function') safeStorageRemove('session', 'choirlog_adv_box_student_draft'); } catch (_) {}
      renderView();
      showToast('📨 顧問へ送信しました！', 'success');
    } catch (err) {
      showToast(`送信エラー：${err?.message || err}`, 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '📨 顧問へ送信する'; }
    }
  });

  document.querySelectorAll('.adv-reply-btn').forEach(b => b.addEventListener('click', async () => {
    if (!sb) return;
    if (!(typeof isAdvisor === 'function' && isAdvisor())) { showToast('顧問権限が必要です', 'error'); return; }
    const id = b.dataset.advReply;
    const card = b.closest('article');
    const reply = card?.querySelector('[data-adv-reply-in]')?.value.trim() || '';
    if (!reply) {
      showToast('返信内容を入力してください', 'warn');
      return;
    }

    // 他の相談カードに入力途中の文字があれば再描画後も消えないよう退避
    const unsavedReplies = {};
    document.querySelectorAll('[data-adv-reply-in]').forEach(el => {
      const mid = el.getAttribute('data-adv-reply-in');
      if (mid && mid !== id) unsavedReplies[mid] = el.value;
    });
    const unsavedInts = {};
    document.querySelectorAll('[data-adv-int-in]').forEach(el => {
      const mid = el.getAttribute('data-adv-int-in');
      if (mid) unsavedInts[mid] = el.value;
    });

    const reply_time = `${formatShortDate(getTodayISO())} ${nowTimeStr()}`;
    b.disabled = true;
    b.textContent = '保存中...';
    try {
      const updRes = await sb.from('advisor_messages').update({ reply, reply_time }).eq('id', id).select('id');
      if (updRes.error) { showToast(updRes.error.message, 'error'); return; }
      assertAffectedRows(updRes, 1, '相談メッセージが見つからないか、更新の権限がありません');
      const msg = db.advisorMessages.find(m => m.id === id);
      if (msg) { msg.reply = reply; msg.reply_time = reply_time; }
      if (ui.advReplyDrafts) delete ui.advReplyDrafts[id];
      renderView();
      document.querySelectorAll('[data-adv-reply-in]').forEach(el => {
        const mid = el.getAttribute('data-adv-reply-in');
        if (mid && Object.prototype.hasOwnProperty.call(unsavedReplies, mid)) el.value = unsavedReplies[mid];
      });
      document.querySelectorAll('[data-adv-int-in]').forEach(el => {
        const mid = el.getAttribute('data-adv-int-in');
        if (mid && Object.prototype.hasOwnProperty.call(unsavedInts, mid)) el.value = unsavedInts[mid];
      });
      showToast('✅ 返信を保存しました！', 'success');
    } catch (err) {
      showToast(`保存エラー：${err?.message || err}`, 'error');
    } finally {
      b.disabled = false;
      b.textContent = '📨 返信を保存';
    }
  }));

  document.querySelectorAll('.adv-int-btn').forEach(b => b.addEventListener('click', async () => {
    if (!sb || !isAdvisor()) return;
    const id = b.dataset.advInt;
    const card = b.closest('article');
    const memo = card?.querySelector('[data-adv-int-in]')?.value.trim() || '';
    b.disabled = true;
    b.textContent = '保存中';
    try {
      if (typeof markLocalWrite === 'function') markLocalWrite();
      const { error } = await sb.from('advisor_internal_memos').upsert({
        message_id: id,
        memo,
        updated_at: new Date().toISOString()
      });
      if (error) { showToast(error.message, 'error'); return; }
      db.internalMemos = db.internalMemos || {};
      db.internalMemos[id] = memo;
      if (ui.advIntDrafts) delete ui.advIntDrafts[id];
      const badgeEl = card?.querySelector('[data-adv-int-badge]');
      if (badgeEl) badgeEl.classList.toggle('hidden', !memo);
      if (ui.tab === 'advisorBox') renderView();
      showToast('🔒 顧問専用メモを保存しました', 'success');
    } catch (err) {
      showToast(`保存エラー：${err?.message || err}`, 'error');
    } finally {
      if (b.isConnected) {
        b.disabled = false;
        b.textContent = '保存';
      }
    }
  }));
}

// ----------------------------------------------------------------------------
// 4. 画面レジストリへ登録
// ----------------------------------------------------------------------------
window.ChoirViews.absence = {
  title: '🗓️ 欠席・遅刻を連絡する',
  render: renderAbsenceView,
  bind: bindAbsenceEvents
};

window.ChoirViews.advisorBox = {
  title: '💬 顧問へ個別相談する',
  getTitle: () => (isAdvisor() ? '💬 顧問BOX（相談一覧）' : '💬 顧問へ個別相談する'),
  render: renderAdvisorBoxView,
  bind: bindAdvisorBoxEvents
};
// ============================================================================
// End of js/absence_advisor.js
