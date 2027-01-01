/** ChoirLog Admin Tasks Module */
// ============================================================================
// ChoirLog 機能モジュール：事務タスク管理（全体/個人タブ・複数担当・サブタスク拡張・昨年度提案）[v20.17]
// ============================================================================
// 配置先：js/admin_tasks.js
// ============================================================================

window.ChoirViews = window.ChoirViews || {};

const ADMIN_TASK_CATEGORY_PRESETS = [
  '定期演奏会',
  'コンクール',
  '演奏会・依頼演奏',
  '合宿・行事',
  '次年度引継ぎ',
  '広報・SNS',
  '会計・備品',
  '楽譜・資料',
  '日常運営'
];

// getCurrentFiscalYear は core.js 共通定義を使用

function getActiveAssignableMembers() {
  const isRet = m => (typeof isRetiredMember === 'function' ? isRetiredMember(m) : m?.member_status === 'retired');
  return [...(db.members || [])]
    .filter(m => m && m.is_approved && !isRet(m))
    .sort((a, b) => {
      const aStaff = isNonSingingStaffProfile(a) ? 0 : 1;
      const bStaff = isNonSingingStaffProfile(b) ? 0 : 1;
      if (aStaff !== bStaff) return aStaff - bStaff;
      const ca = Number(a.cohort) || 999;
      const cb = Number(b.cohort) || 999;
      if (ca !== cb) return ca - cb;
      return String(a.nickname || '').localeCompare(String(b.nickname || ''), 'ja');
    });
}

function getSubtaskAssigneeIds(s) {
  if (!s) return [];
  if (Array.isArray(s.assignee_ids)) {
    return [...new Set(s.assignee_ids.filter(Boolean).map(String))];
  }
  return s.assignee_id ? [String(s.assignee_id)] : [];
}

function sortSubtasksByDueDate(subtasks) {
  return [...(subtasks || [])]
    .map((s, idx) => ({ s, idx }))
    .sort((a, b) => {
      const da = a.s.due_date || '9999-12-31';
      const db_ = b.s.due_date || '9999-12-31';
      if (da !== db_) return da.localeCompare(db_);
      return a.idx - b.idx;
    })
    .map(x => x.s);
}

function canVerifyAdminTask() {
  return typeof canPublishDirectly === 'function' && canPublishDirectly();
}

function sanitizeExternalUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  return '';
}

function getAdminTaskEventIds(raw) {
  if (!raw) return [];
  const list = [];
  if (Array.isArray(raw.event_ids)) {
    raw.event_ids.forEach(id => {
      const s = String(id || '').trim();
      if (s && !list.includes(s)) list.push(s);
    });
  }
  const single = String(raw.event_id || '').trim();
  if (single && !list.includes(single)) list.push(single);
  return list;
}
window.getAdminTaskEventIds = getAdminTaskEventIds;

function isAdminTaskLinkedToEvent(raw, eventId) {
  const target = String(eventId || '').trim();
  if (!target || !raw) return false;
  return getAdminTaskEventIds(raw).includes(target);
}

const DAY_SCHEDULE_TASK_KW_RE = /(スケジュール|予定表|当日予定|しおり|集合|動線|経路|乗換|ルート|アクセス|行程|タイムテーブル|持ち物|移動手段)/i;

function extractTaskBasePracticeDate(task, sub = null) {
  const direct = String(sub?.schedule_target_date || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(direct)) return direct;
  const descMatch = /(?:企画日|行事日|ホール練習日|外部練習日|実施日|レッスン日|本番日)[：:]\s*(\d{4}-\d{2}-\d{2})/.exec(String(task?.description || ''));
  if (descMatch && descMatch[1]) return descMatch[1];
  const parentDue = String(task?.due_date || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(parentDue)) return parentDue;
  const subDue = String(sub?.due_date || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(subDue)) return subDue;
  return '';
}

function resolveDayScheduleTargetForTaskItem(task, sub = null) {
  if (!task) return { linked: false };
  const evIds = getAdminTaskEventIds(task);

  if (sub) {
    const explicitType = sub.schedule_target_type === 'plan'
      ? 'plan'
      : (sub.schedule_target_type === 'event' ? 'event' : '');
    if (explicitType === 'plan') {
      return {
        linked: true,
        kind: 'plan',
        dateIso: extractTaskBasePracticeDate(task, sub),
        explicit: true
      };
    }
    if (explicitType === 'event') {
      const targetEvIds = sub.schedule_target_event_id ? [String(sub.schedule_target_event_id)] : evIds;
      return {
        linked: true,
        kind: 'event',
        eventIds: targetEvIds,
        explicit: true
      };
    }
    if (sub.action_type === 'day_schedule') {
      if (sub.schedule_target_event_id || evIds.length > 0) {
        return {
          linked: true,
          kind: 'event',
          eventIds: sub.schedule_target_event_id ? [String(sub.schedule_target_event_id)] : evIds,
          explicit: true
        };
      }
      return {
        linked: true,
        kind: 'plan',
        dateIso: extractTaskBasePracticeDate(task, sub),
        explicit: true
      };
    }
  }

  const hay = sub
    ? [sub.title, sub.description, sub.submission_prompt].filter(Boolean).join(' ')
    : [task?.title, task?.description, task?.submission_prompt].filter(Boolean).join(' ');
  if (!DAY_SCHEDULE_TASK_KW_RE.test(hay)) return { linked: false };

  if (evIds.length > 0) {
    return { linked: true, kind: 'event', eventIds: evIds, explicit: false };
  }

  const isPlanOrProjectTask = task.template_key === 'hall_practice'
    || /(ホール練|外部練|外部会場|会場練|企画|新歓|三送会|3送会|卒部|お別れ会|送別会|レク|合宿|鑑賞会)/i.test(`${task.title || ''} ${task.description || ''}`);
  if (isPlanOrProjectTask) {
    return {
      linked: true,
      kind: 'plan',
      dateIso: extractTaskBasePracticeDate(task, sub),
      explicit: false
    };
  }

  return { linked: false };
}

function resolveAdvisorAutoTaskJumpLink(st, t) {
  const isAdv = typeof isAdvisor === 'function' && isAdvisor();
  if (!isAdv || !st) return null;
  if (typeof window.resolveAdvisorAutoTaskLink === 'function') {
    return window.resolveAdvisorAutoTaskLink(st, t, { isAdvisorUser: true });
  }
  const ik = String(st.item_key || '').trim();
  if (!ik) return null;
  const fy = Number(t?.fiscal_year) || null;
  const parts = ik.split(':');
  const prefix = parts[0];
  if (prefix === 'acc_voucher') {
    const bookId = parts.length >= 3 ? parts[1] : '';
    const txId = parts.length >= 3 ? parts.slice(2).join(':') : (parts[1] || '');
    return { tab: 'accounting', subTab: 'vouchers', label: '🧾 伝票タブを開く', bookId, txId, fiscalYear: fy };
  }
  if (prefix === 'acc_voucher_doc') return { tab: 'accounting', subTab: 'vouchers', label: '🧾 伝票タブを開く', docId: parts.slice(1).join(':'), fiscalYear: fy };
  if (prefix === 'acc_planned') return { tab: 'accounting', subTab: 'ledger', filterPayment: 'planned', label: '💰 会計（予定）を開く', bookId: parts.length >= 3 ? parts[1] : '', txId: parts.length >= 3 ? parts.slice(2).join(':') : (parts[1] || ''), fiscalYear: fy };
  if (prefix === 'acc_reimb') return { tab: 'accounting', subTab: 'ledger', filterPayment: 'pending_advance', label: '💰 会計（立替）を開く', bookId: parts.length >= 3 ? parts[1] : '', txId: parts.length >= 3 ? parts.slice(2).join(':') : (parts[1] || ''), fiscalYear: fy };
  if (prefix === 'adv_doc') {
    const dt = parts[1] || '';
    return { tab: 'advisorDocs', subTab: (dt === 'kian' || dt === 'circulation') ? 'kian' : (dt === 'lecturer_receipt' ? 'lecturer' : 'parent'), label: '📄 顧問文書を開く', docType: dt, docId: parts.slice(2).join(':'), fiscalYear: fy };
  }
  if (prefix === 'adv_lec_unpaid') return { tab: 'advisorDocs', subTab: 'lecturer', label: '🎓 講師出勤簿を開く', fiscalYear: fy };
  if (prefix === 'adv_col') return { tab: 'advisorDocs', subTab: 'collections', label: '📋 徴収シートを開く', colId: parts.slice(1).join(':'), fiscalYear: fy };
  if (prefix === 'adv_assembly') return { tab: 'advisorDocs', subTab: 'assembly', label: '📑 総会資料を開く', fiscalYear: Number(parts[1]) || fy };
  return null;
}

async function openAdvisorAutoTaskLink(link) {
  if (!link || typeof isAdvisor !== 'function' || !isAdvisor()) return;
  if (link.tab === 'accounting') {
    if (typeof ensureScriptsLoaded === 'function' && typeof TAB_SCRIPT_DEPS !== 'undefined' && TAB_SCRIPT_DEPS.accounting) {
      await ensureScriptsLoaded(TAB_SCRIPT_DEPS.accounting).catch(() => {});
    }
    if (typeof ACC_STATE !== 'undefined') {
      if (link.fiscalYear) ACC_STATE.selectedYear = Number(link.fiscalYear);
      if (link.bookId) ACC_STATE.selectedBookId = link.bookId;
      ACC_STATE.subTab = link.subTab || 'ledger';
      if (link.filterPayment) ACC_STATE.filterPayment = link.filterPayment;
    }
    if (link.subTab === 'vouchers' && link.txId) {
      window.__ACC_VOUCHER_PREFILL__ = { txId: link.txId, bookId: link.bookId || '', fiscalYear: link.fiscalYear || null };
    }
    if (typeof navigate === 'function') navigate('accounting');
    return;
  }
  if (link.tab === 'advisorDocs') {
    if (typeof ensureScriptsLoaded === 'function' && typeof TAB_SCRIPT_DEPS !== 'undefined' && TAB_SCRIPT_DEPS.advisorDocs) {
      await ensureScriptsLoaded(TAB_SCRIPT_DEPS.advisorDocs).catch(() => {});
    }
    if (typeof ADV_STATE !== 'undefined') {
      if (link.fiscalYear) ADV_STATE.selectedYear = Number(link.fiscalYear);
      ADV_STATE.subTab = link.subTab || 'collections';
      if (link.colId) ADV_STATE.selectedCollectionId = link.colId;
    }
    if (typeof navigate === 'function') navigate('advisorDocs');
  }
}

function getDayScheduleButtonMetaForTaskItem(task, sub = null) {
  const canEditDs = typeof canPublishDaySchedule === 'function'
    ? canPublishDaySchedule()
    : (typeof canManageEvents === 'function' && canManageEvents());
  if (!canEditDs) return { show: false, label: '', badgeText: '' };
  const target = resolveDayScheduleTargetForTaskItem(task, sub);
  if (!target.linked) return { show: false, label: '', badgeText: '' };
  let isCreated = false;
  let badgeText = '';
  if (target.kind === 'plan') {
    if (target.dateIso && typeof hasPlanDaySchedule === 'function') {
      isCreated = hasPlanDaySchedule(db.dailyPlans?.[target.dateIso]);
    }
    const isProjHint = /(企画|新歓|三送会|3送会|卒部|お別れ会|送別会|レク|合宿|鑑賞会)/i.test(`${task?.title || ''} ${sub?.title || ''}`);
    const prefix = isProjHint ? '🎉 企画・行事日' : '🗓️ 外部練習・企画日';
    badgeText = target.dateIso ? `${prefix} ${formatShortDate(target.dateIso)}` : `${prefix}`;
  } else if (target.kind === 'event') {
    if (Array.isArray(target.eventIds) && target.eventIds.length === 1 && typeof hasEventDaySchedule === 'function') {
      const evObj = (db.events || []).find(e => String(e.id) === String(target.eventIds[0]));
      isCreated = hasEventDaySchedule(evObj);
    }
  }
  return {
    show: true,
    isCreated,
    badgeText,
    label: isCreated ? '✏️ 当日予定・経路を編集' : '🗓️ 当日予定・経路をつくる'
  };
}

function launchDayScheduleFromAdminTask(task, sub = null) {
  if (!task) return;
  const canEditDs = typeof canPublishDaySchedule === 'function'
    ? canPublishDaySchedule()
    : (typeof canManageEvents === 'function' && canManageEvents());
  if (!canEditDs) {
    showToast('当日予定・進行表の作成・編集は権限所持者のみ行えます', 'warn');
    return;
  }
  const target = resolveDayScheduleTargetForTaskItem(task, sub);
  if (!target.linked) return;

  const titleHint = String(task.title || '').replace(/\s*準備$/, '').trim() || '外部練習・企画';

  if (target.kind === 'plan') {
    if (typeof openPlanDayScheduleBuilderModal !== 'function') return;
    if (/^\d{4}-\d{2}-\d{2}$/.test(target.dateIso)) {
      openPlanDayScheduleBuilderModal(target.dateIso, {
        taskId: task.id,
        subtaskId: sub?.id || '',
        titleHint
      });
      return;
    }
    const defDate = String(task.due_date || sub?.due_date || getTodayISO()).slice(0, 10);
    openModal(`
      <form id="pick-ds-plan-form" class="space-y-3">
        <div class="flex items-center justify-between gap-2">
          <h2 class="text-sm font-extrabold text-slate-900">🗓️ 対象の外部練習・企画日を選択</h2>
          <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 font-bold">×</button>
        </div>
        <p class="text-xs text-slate-600">当日予定（進行・集合時刻・経路・持ち物・当日タスク）を作成する日付を指定してください。</p>
        <input id="pick-ds-plan-date" type="date" required value="${esc(defDate)}"
          class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-extrabold">
        <button type="submit" class="w-full py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">
          🗓️ この日の当日予定・進行をつくる ›
        </button>
      </form>
    `, root => {
      root.querySelector('#pick-ds-plan-form')?.addEventListener('submit', e => {
        e.preventDefault();
        const picked = String(root.querySelector('#pick-ds-plan-date')?.value || '').slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(picked)) return;
        closeModal();
        openPlanDayScheduleBuilderModal(picked, {
          taskId: task.id,
          subtaskId: sub?.id || '',
          titleHint
        });
      });
    });
    return;
  }

  if (typeof openEventDayScheduleBuilderModal !== 'function') return;
  const allEvents = typeof getEventsList === 'function' ? getEventsList() : (db.events || []);
  const evIds = Array.isArray(target.eventIds) ? target.eventIds : [];
  if (evIds.length === 1) {
    openEventDayScheduleBuilderModal(evIds[0], { taskId: task.id, subtaskId: sub?.id || '' });
    return;
  }
  const targets = evIds.length > 1
    ? evIds.map(id => allEvents.find(e => String(e.id) === String(id))).filter(Boolean)
    : allEvents.filter(e => e?.date && daysUntil(e.date) >= -7);
  if (!targets.length) {
    showToast('対象の本番予定が見つかりません（先に本番を登録するか、練習日指定に切り替えてください）', 'warn');
    return;
  }
  if (targets.length === 1 && evIds.length > 0) {
    openEventDayScheduleBuilderModal(targets[0].id, { taskId: task.id, subtaskId: sub?.id || '' });
    return;
  }
  openModal(`
    <div class="space-y-3">
      <div class="flex items-center justify-between gap-2">
        <h2 class="text-sm font-extrabold text-slate-900">🗓️ どの本番の当日予定を作成・編集しますか？</h2>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 font-bold">×</button>
      </div>
      <div class="space-y-2 max-h-72 overflow-y-auto">
        ${targets.map(ev => `
          <button type="button" data-pick-ds-ev="${esc(ev.id)}"
            class="pick-ds-ev-btn w-full p-3 rounded-2xl bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 text-left flex items-center justify-between gap-2">
            <div>
              <p class="text-xs font-extrabold text-slate-900">${esc(ev.name)}</p>
              <p class="text-[11px] font-bold text-slate-500">${esc(formatJPDate(ev.date))}${ev.venue ? ` ／ 📍${esc(ev.venue)}` : ''}</p>
            </div>
            <span class="text-xs font-extrabold text-indigo-600 shrink-0">作成・編集 ›</span>
          </button>
        `).join('')}
      </div>
    </div>
  `, root => {
    root.querySelectorAll('.pick-ds-ev-btn').forEach(b => b.addEventListener('click', () => {
      const eid = b.dataset.pickDsEv;
      closeModal();
      if (eid) openEventDayScheduleBuilderModal(eid, { taskId: task.id, subtaskId: sub?.id || '' });
    }));
  });
}
window.isAdminTaskLinkedToEvent = isAdminTaskLinkedToEvent;

const _normAdminTaskWeakCacheAdv = typeof WeakMap === 'function' ? new WeakMap() : null;
const _normAdminTaskWeakCachePub = typeof WeakMap === 'function' ? new WeakMap() : null;
let _adminTaskKwTimer = null;

function preserveExtendedSubtaskFields(src, { isClone = false, isAdvUser = false } = {}) {
  const s = src || {};
  const submitMethod = ['email', 'mail', 'in_person', 'form'].includes(String(s.submit_method || '')) ? String(s.submit_method) : '';
  const docStatusMode = s.doc_status_mode === 'pr_workflow' ? 'pr_workflow' : '';
  const rawDocStatus = ['not_started', 'in_progress', 'reviewed', 'submitted'].includes(String(s.doc_status || '')) ? String(s.doc_status) : '';
  const docStatus = isClone
    ? ((submitMethod || docStatusMode) ? 'not_started' : '')
    : rawDocStatus;
  const itemKey = String(s.item_key || '').trim();
  const checklistSrc = Array.isArray(s.checklist) ? s.checklist : [];
  const checklist = checklistSrc
    .map((c, ci) => {
      if (!c) return null;
      if (typeof c === 'string') {
        const lbl = c.trim();
        return lbl ? { id: `chk_${ci + 1}`, label: lbl, done: false } : null;
      }
      const lbl = String(c.label || '').trim();
      if (!lbl) return null;
      return {
        id: String(c.id || `chk_${ci + 1}`).trim() || `chk_${ci + 1}`,
        label: lbl,
        done: isClone ? false : Boolean(c.done)
      };
    })
    .filter(Boolean);
  const accountingMeta = (isAdvUser && s.accounting_meta && typeof s.accounting_meta === 'object')
    ? {
        payee_type: ['organizer', 'publisher', 'lecturer'].includes(String(s.accounting_meta.payee_type || '')) ? String(s.accounting_meta.payee_type) : 'organizer',
        expected_amount: (s.accounting_meta.expected_amount !== null && s.accounting_meta.expected_amount !== undefined && s.accounting_meta.expected_amount !== '' && Number.isFinite(Number(s.accounting_meta.expected_amount)))
          ? Math.trunc(Number(s.accounting_meta.expected_amount))
          : null,
        paid: isClone ? false : Boolean(s.accounting_meta.paid),
        refund_check: Boolean(s.accounting_meta.refund_check),
        refund_done: isClone ? false : Boolean(s.accounting_meta.refund_done),
        memo: String(s.accounting_meta.memo || '')
      }
    : null;
  const classroomKeywords = (isAdvUser && Boolean(s.advisor_only) && Array.isArray(s.classroom_keywords))
    ? s.classroom_keywords.map(k => String(k || '').trim()).filter(Boolean)
    : [];
  const assigneeRoles = Array.isArray(s.assignee_roles)
    ? s.assignee_roles.map(r => String(r || '').trim()).filter(Boolean)
    : [];
  return {
    ...(itemKey ? { item_key: itemKey } : {}),
    phase: String(s.phase || ''),
    phase_label: String(s.phase_label || ''),
    due_time: String(s.due_time || ''),
    doc_status: docStatus,
    ...(docStatusMode ? { doc_status_mode: docStatusMode } : {}),
    submit_method: submitMethod,
    ref_url: isClone ? '' : String(s.ref_url || ''),
    ...(accountingMeta ? { accounting_meta: accountingMeta } : {}),
    ...(checklist.length ? { checklist } : {}),
    ...(s.completion_criteria ? { completion_criteria: String(s.completion_criteria).trim() } : {}),
    ...(s.attachment_location ? { attachment_location: String(s.attachment_location).trim() } : {}),
    ...(s.attachment_target && ['event_records', 'event_scores', 'event_timeline', 'event_ops', 'task_memo'].includes(String(s.attachment_target)) ? { attachment_target: String(s.attachment_target) } : {}),
    ...(s.is_conditional ? { is_conditional: true } : {}),
    ...(s.condition_type && ['dispatch', 'award', 'kanto_advance'].includes(String(s.condition_type)) ? { condition_type: String(s.condition_type) } : {}),
    ...(assigneeRoles.length ? { assignee_roles: assigneeRoles } : {}),
    ...(s.recommended_role_label ? { recommended_role_label: String(s.recommended_role_label).trim() } : {}),
    ...(classroomKeywords.length ? { classroom_keywords: classroomKeywords } : {})
  };
}

function getSubtaskDedupKey(s) {
  const ik = String(s?.item_key || '').trim();
  if (ik) return `key:${ik}`;
  return `title:${String(s?.title || '').normalize('NFKC').trim().toLowerCase()}`;
}

function normalizeSubtaskMatchTitle(str) {
  return String(str || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/^(\s*【[^】]+】)+/g, '')
    .replace(/^t[-+]\d+日[〜~]当日[｜|]/i, '')
    .replace(/[\s・／/、,，。()（）［］[\]「」『』:：｜|_-]+/g, '')
    .trim();
}

function getSubtaskSemanticTopicKey(s) {
  if (!s) return '';
  if (s.action_type === 'day_schedule') return 'day_schedule';
  const t = String(s.title || '').normalize('NFKC');
  if (/伴奏/.test(t) && /(依頼|打診|日程確定|日程確保|調整|手配|拘束|決定)/.test(t) && !/(精算|領収書|当日動線)/.test(t)) {
    return 'accompanist_booking';
  }
  if (/伴奏/.test(t) && /(領収書|当日動線)/.test(t) && !/精算完了/.test(t)) {
    return 'accompanist_fee_prep';
  }
  if (/(当日スケジュール|当日のしおり|当日しおり|当日タイムテーブル)/.test(t)) {
    return 'day_schedule';
  }
  return '';
}

function findMatchingExistingSubtask(candidate, existingSubs, usedIds = new Set()) {
  const subs = Array.isArray(existingSubs) ? existingSubs : [];
  if (!candidate || !subs.length) return null;
  const getKey = s => String(s?.id || s?.item_key || s?.title || '');
  const candIk = String(candidate?.item_key || '').trim();
  if (candIk) {
    const byKey = subs.find(s => !usedIds.has(getKey(s)) && String(s?.item_key || '').trim() === candIk);
    if (byKey) return byKey;
  }
  const candNorm = normalizeSubtaskMatchTitle(candidate?.title);
  if (candNorm) {
    const byExact = subs.find(s => !usedIds.has(getKey(s)) && normalizeSubtaskMatchTitle(s?.title) === candNorm);
    if (byExact) return byExact;
    if (candNorm.length >= 8) {
      const bySub = subs.find(s => {
        if (usedIds.has(getKey(s))) return false;
        const exNorm = normalizeSubtaskMatchTitle(s?.title);
        if (exNorm.length < 8) return false;
        return exNorm.includes(candNorm) || candNorm.includes(exNorm);
      });
      if (bySub) return bySub;
    }
  }
  const candTopic = getSubtaskSemanticTopicKey(candidate);
  if (candTopic) {
    const byTopicUnused = subs.find(s => !usedIds.has(getKey(s)) && getSubtaskSemanticTopicKey(s) === candTopic);
    if (byTopicUnused) return byTopicUnused;
  }
  return null;
}

function planTemplateTaskMerge({
  existingTask = null,
  candidateSubtasks = [],
  newBaseDate = '',
  recalcUndoneDates = false,
  obonShift = false
} = {}) {
  const candidates = Array.isArray(candidateSubtasks) ? candidateSubtasks : [];
  if (!existingTask) {
    return {
      mode: 'create',
      toInsert: candidates,
      mergedSubtasks: candidates,
      addedCount: candidates.length,
      skippedKeys: [],
      skippedCount: 0,
      recalculatedCount: 0
    };
  }
  const existingSubs = Array.isArray(existingTask.subtasks) ? existingTask.subtasks : [];
  const hasBase = /^\d{4}-\d{2}-\d{2}$/.test(String(newBaseDate || '').slice(0, 10));
  const baseISO = hasBase ? String(newBaseDate).slice(0, 10) : '';
  let recalculatedCount = 0;

  const updatedExisting = existingSubs.map(s => {
    if (!recalcUndoneDates || !baseISO || Boolean(s?.done)) return s;
    const off = (s?.offset_days !== null && s?.offset_days !== undefined && s?.offset_days !== '' && Number.isFinite(Number(s.offset_days)))
      ? Math.trunc(Number(s.offset_days))
      : null;
    if (off === null) return s;
    let nextDue = typeof computeTemplateOffsetDate === 'function'
      ? computeTemplateOffsetDate(baseISO, off)
      : shiftDateISOByDays(baseISO, off);
    if (obonShift && typeof applyObonClosureShiftISO === 'function') {
      nextDue = applyObonClosureShiftISO(nextDue, true).dueDate;
    }
    if (nextDue && nextDue !== s.due_date) {
      recalculatedCount += 1;
      return { ...s, due_date: nextDue };
    }
    return s;
  });

  const usedExistingIds = new Set();
  const seenCandidateKeys = new Set();
  const toAdd = [];
  const skippedKeys = [];
  for (const c of candidates) {
    const ck = getSubtaskDedupKey(c);
    if (seenCandidateKeys.has(ck)) {
      skippedKeys.push(String(c?.item_key || c?.title || ck));
      continue;
    }
    const matched = findMatchingExistingSubtask(c, updatedExisting, usedExistingIds);
    if (matched) {
      usedExistingIds.add(String(matched?.id || matched?.item_key || matched?.title || ''));
      skippedKeys.push(String(c?.item_key || c?.title || ck));
    } else {
      seenCandidateKeys.add(ck);
      toAdd.push(c);
    }
  }

  return {
    mode: 'merge',
    toInsert: toAdd,
    mergedSubtasks: sortSubtasksByDueDate([...updatedExisting, ...toAdd]),
    addedCount: toAdd.length,
    skippedKeys,
    skippedCount: skippedKeys.length,
    recalculatedCount
  };
}

function canSeeKobunrenSeasonalPrompt() {
  return Boolean(
    typeof isAdvisor === 'function' && (
      isAdvisor() || (typeof isPresidentOrVice === 'function' && isPresidentOrVice())
    )
  );
}
window.canSeeKobunrenSeasonalPrompt = canSeeKobunrenSeasonalPrompt;

function renderKobunrenSeasonalPromptCardHTML() {
  if (typeof shouldShowKobunrenSeasonalPrompt !== 'function') return '';
  if (!canSeeKobunrenSeasonalPrompt()) return '';
  const todayISO = typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const fy = getCurrentFiscalYear();
  const show = shouldShowKobunrenSeasonalPrompt({
    todayISO,
    fiscalYear: fy,
    canManage: true,
    adminTasks: db.adminTasks || [],
    eventOperationPacks: db.eventOperationPacks || {},
    dismissed: Boolean(ui.hideKobunrenSeasonalPrompt)
  });
  if (!show) return '';
  return `
    <div class="p-3 rounded-2xl bg-gradient-to-r from-indigo-50 via-violet-50 to-amber-50 border border-indigo-200 flex items-center justify-between gap-2 flex-wrap">
      <div class="min-w-0 flex-1 space-y-0.5">
        <p class="text-xs font-extrabold text-indigo-950">🎶 高文連合唱の準備時期です</p>
        <p class="text-[11px] font-bold text-slate-600">${esc(fy)}年度の「高文連・県高等学校合唱祭」の本番日を設定してタスクを生成しますか？</p>
      </div>
      <div class="flex items-center gap-1.5 shrink-0">
        <button type="button" data-open-kobunren-prompt="1"
          class="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold shadow-sm">
          📅 本番日を設定してタスク生成
        </button>
        <button type="button" data-dismiss-kobunren-prompt="1" title="閉じる"
          class="min-w-[36px] min-h-[36px] rounded-full bg-white hover:bg-slate-100 border border-slate-200 text-slate-500 text-xs font-extrabold">×</button>
      </div>
    </div>
  `;
}
window.renderKobunrenSeasonalPromptCardHTML = renderKobunrenSeasonalPromptCardHTML;

function getLinkedClubTrialPackForTask(task) {
  if (!task) return null;
  const evIds = getAdminTaskEventIds(task);
  for (const eid of evIds) {
    const pk = db?.eventOperationPacks?.[eid];
    if (pk && pk.pack_type === 'club_trial') {
      const ev = (db.events || []).find(e => String(e.id) === String(eid));
      return { eventId: eid, eventObj: ev || null, pack: pk };
    }
  }
  const tk = String(task.template_key || '');
  if (tk.startsWith('club_trial') && evIds.length) {
    const eid = evIds[0];
    const ev = (db.events || []).find(e => String(e.id) === String(eid));
    if (ev && typeof getEventOperationPack === 'function') {
      return { eventId: eid, eventObj: ev, pack: getEventOperationPack(ev) };
    }
  }
  return null;
}

function getSubtaskDocStatusLabel(st) {
  if (!st || !st.doc_status) return '';
  if (st.doc_status_mode === 'pr_workflow') {
    return (window.ADMIN_TASK_PR_WORKFLOW_STATUS_LABELS || {})[st.doc_status] || st.doc_status;
  }
  return (window.ADMIN_TASK_DOC_STATUS_LABELS || {})[st.doc_status] || st.doc_status;
}

function normalizeAdminTask(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const canSeeAdv = typeof isAdvisor === 'function' ? isAdvisor() : true;
  if (!canSeeAdv && Boolean(raw.advisor_only)) return null;
  const weakCache = canSeeAdv ? _normAdminTaskWeakCacheAdv : _normAdminTaskWeakCachePub;
  if (weakCache && weakCache.has(raw)) {
    return weakCache.get(raw);
  }
  const evIds = getAdminTaskEventIds(raw);
  const rawSubs = Array.isArray(raw.subtasks)
    ? raw.subtasks.filter(s => s && s.title && (canSeeAdv || !s.advisor_only)).map((s, idx) => {
        const asgIds = getSubtaskAssigneeIds(s);
        return {
          id: String(s.id || `sub_${idx + 1}`),
          title: String(s.title || ''),
          description: String(s.description || ''),
          due_date: s.due_date ? String(s.due_date).slice(0, 10) : '',
          offset_days: (s.offset_days !== null && s.offset_days !== undefined && s.offset_days !== '' && Number.isFinite(Number(s.offset_days)))
            ? Math.trunc(Number(s.offset_days))
            : null,
          done: Boolean(s.done),
          assignee_ids: asgIds,
          assignee_id: asgIds[0] || '',
          done_by: s.done_by ? String(s.done_by) : '',
          done_at: s.done_at || null,
          require_submission: Boolean(s.require_submission),
          submission_prompt: String(s.submission_prompt || ''),
          submission_note: String(s.submission_note || ''),
          submission_url: String(s.submission_url || ''),
          verified_by: s.verified_by ? String(s.verified_by) : '',
          verified_at: s.verified_at || null,
          advisor_comment: String(s.advisor_comment || ''),
          advisor_only: Boolean(s.advisor_only),
          ...preserveExtendedSubtaskFields(s, { isClone: false, isAdvUser: canSeeAdv }),
          action_type: s.action_type === 'day_schedule' ? 'day_schedule' : '',
          schedule_target_type: ['event', 'plan'].includes(s.schedule_target_type) ? s.schedule_target_type : '',
          schedule_target_date: s.schedule_target_date ? String(s.schedule_target_date).slice(0, 10) : '',
          schedule_target_event_id: s.schedule_target_event_id ? String(s.schedule_target_event_id) : ''
        };
      })
    : [];
  const rawComments = Array.isArray(raw.comments)
    ? raw.comments.filter(c => c && (c.body || c.text)).map((c, idx) => ({
        id: String(c.id || `cmt_${idx + 1}`),
        author_id: c.author_id ? String(c.author_id) : '',
        author_name: String(c.author_name || ''),
        body: String(c.body || c.text || ''),
        created_at: c.created_at || ''
      }))
    : [];
  const normalizedObj = {
    id: String(raw.id || ''),
    title: String(raw.title || ''),
    description: String(raw.description || ''),
    category: String(raw.category || ''),
    event_ids: evIds,
    event_id: evIds[0] || '',
    template_key: raw.template_key ? String(raw.template_key) : '',
    fiscal_year: Number(raw.fiscal_year) || getCurrentFiscalYear(),
    due_date: raw.due_date ? String(raw.due_date).slice(0, 10) : '',
    due_offset_days: (raw.due_offset_days !== null && raw.due_offset_days !== undefined && raw.due_offset_days !== '' && Number.isFinite(Number(raw.due_offset_days)))
      ? Math.trunc(Number(raw.due_offset_days))
      : null,
    priority: ['high', 'normal', 'low'].includes(raw.priority) ? raw.priority : 'normal',
    assignee_ids: Array.isArray(raw.assignee_ids) ? raw.assignee_ids.filter(Boolean).map(String) : [],
    subtasks: sortSubtasksByDueDate(rawSubs),
    comments: rawComments,
    status: ['open', 'done', 'archived'].includes(raw.status) ? raw.status : 'open',
    completed_by: raw.completed_by || null,
    completed_at: raw.completed_at || null,
    require_submission: Boolean(raw.require_submission),
    submission_prompt: String(raw.submission_prompt || ''),
    submission_note: String(raw.submission_note || ''),
    submission_url: String(raw.submission_url || ''),
    verified_by: raw.verified_by || null,
    verified_at: raw.verified_at || null,
    advisor_comment: String(raw.advisor_comment || ''),
    advisor_only: Boolean(raw.advisor_only),
    has_undone_advisor_subtasks: Boolean(raw.has_undone_advisor_subtasks),
    created_by: raw.created_by || null,
    created_at: raw.created_at || '',
    updated_at: raw.updated_at || ''
  };
  if (weakCache) weakCache.set(raw, normalizedObj);
  return normalizedObj;
}

function getPendingVerifyItems(allTasks) {
  const items = [];
  for (const t of (allTasks || [])) {
    if (!t || t.status === 'archived') continue;
    // [#6] 提出必須（require_submission）が付いたタスク・サブタスクのみ顧問確認待ちに計上
    if (Boolean(t.require_submission) && t.status === 'done' && !t.verified_at) {
      items.push({ kind: 'task', task: t, sub: null, doneAt: t.completed_at || t.updated_at || '' });
    }
    for (const s of (t.subtasks || [])) {
      if (Boolean(s.require_submission) && s.done && !s.verified_at) {
        items.push({ kind: 'sub', task: t, sub: s, doneAt: s.done_at || t.updated_at || '' });
      }
    }
  }
  return items.sort((a, b) => String(b.doneAt).localeCompare(String(a.doneAt)));
}

function isUserAssignedToAdminTask(task, uid = currentUser?.id) {
  if (!task || !uid) return false;
  if ((task.assignee_ids || []).includes(uid)) return true;
  return (task.subtasks || []).some(s => getSubtaskAssigneeIds(s).includes(uid));
}

function isUserAssignedToSubtask(task, sub, uid = currentUser?.id) {
  if (!sub || !uid) return false;
  const subAsg = getSubtaskAssigneeIds(sub);
  return subAsg.includes(uid);
}

function hasActiveAdminTaskUnitForUser(t, uid) {
  if (!t || !uid) return false;
  const subs = Array.isArray(t.subtasks) ? t.subtasks : [];
  if (t.status !== 'open' || subs.length === 0) return isUserAssignedToAdminTask(t, uid);
  if (subs.some(s => !s.done && isUserAssignedToSubtask(t, s, uid))) return true;
  const hasHiddenUndoneAdv = !(typeof isAdvisor === 'function' ? isAdvisor() : true) && Boolean(t.has_undone_advisor_subtasks);
  return !hasHiddenUndoneAdv && subs.every(s => s.done) && isUserAssignedToAdminTask(t, uid);
}

function getAdminTaskCutoffISO(withinMonths) {
  const m = Number(withinMonths);
  if (!Number.isFinite(m) || m <= 0) return '';
  const todayISO = typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  if (typeof addMonthsClampedISO === 'function') {
    return addMonthsClampedISO(todayISO, m);
  }
  const parts = todayISO.split('-').map(Number);
  if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return '';
  const lastDay = new Date(Date.UTC(parts[0], parts[1] + m, 0)).getUTCDate();
  return new Date(Date.UTC(parts[0], parts[1] - 1 + m, Math.min(parts[2], lastDay))).toISOString().slice(0, 10);
}

function isAdminTaskDueWithinCutoff(dueDate, cutoffISO) {
  if (!cutoffISO) return true;
  const iso = String(dueDate || '').trim().slice(0, 10);
  if (!iso) return true; // 期限未設定は対象に含める
  return iso <= cutoffISO;
}

function countAdminTaskUnits(tasks, { mode = 'open', uid = '', withinMonths = null } = {}) {
  let total = 0;
  const cutoffISO = withinMonths ? getAdminTaskCutoffISO(withinMonths) : '';
  const isAdvNow = typeof isAdvisor === 'function' ? isAdvisor() : true;
  for (const raw of (tasks || [])) {
    const t = normalizeAdminTask(raw);
    if (!t) continue;
    const subs = t.subtasks || [];
    const hasHiddenUndoneAdv = !isAdvNow && Boolean(t.has_undone_advisor_subtasks);
    if (mode === 'past') {
      if (t.status === 'open') continue;
      total += subs.length > 0 ? subs.length : 1;
      continue;
    }
    if (t.status !== 'open') continue;
    if (mode === 'mine') {
      if (!uid) continue;
      if (subs.length > 0) {
        const myUndone = subs.filter(s =>
          !s.done &&
          isUserAssignedToSubtask(t, s, uid) &&
          isAdminTaskDueWithinCutoff(s.due_date || t.due_date, cutoffISO)
        ).length;
        if (myUndone > 0) {
          total += myUndone;
        } else if (
          !hasHiddenUndoneAdv &&
          (t.assignee_ids || []).includes(uid) &&
          subs.every(s => s.done) &&
          isAdminTaskDueWithinCutoff(t.due_date, cutoffISO)
        ) {
          total += 1;
        }
      } else if ((t.assignee_ids || []).includes(uid) && isAdminTaskDueWithinCutoff(t.due_date, cutoffISO)) {
        total += 1;
      }
    } else {
      // mode === 'open' (全体)
      if (subs.length > 0) {
        const undone = subs.filter(s => !s.done && isAdminTaskDueWithinCutoff(s.due_date || t.due_date, cutoffISO)).length;
        if (undone > 0) total += undone;
        else if (hasHiddenUndoneAdv) total += 0;
        else if (subs.every(s => s.done) && (!cutoffISO || isAdminTaskDueWithinCutoff(t.due_date, cutoffISO))) total += 1;
      } else if (isAdminTaskDueWithinCutoff(t.due_date, cutoffISO)) {
        total += 1;
      }
    }
  }
  return total;
}
window.countAdminTaskUnits = countAdminTaskUnits;

function getMyUpcomingAdminTaskItems(uid = currentUser?.id, { withinMonths = 1 } = {}) {
  if (!uid) return [];
  const cutoffISO = getAdminTaskCutoffISO(withinMonths);
  const todayISO = typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const items = [];

  for (const raw of (db.adminTasks || [])) {
    const t = normalizeAdminTask(raw);
    if (!t || t.status !== 'open') continue;
    const subs = t.subtasks || [];
    if (subs.length > 0) {
      let addedSub = false;
      for (const s of subs) {
        if (s.done || !isUserAssignedToSubtask(t, s, uid)) continue;
        const due = String(s.due_date || t.due_date || '').slice(0, 10);
        if (!isAdminTaskDueWithinCutoff(due, cutoffISO)) continue;
        const dLeft = due && typeof daysUntil === 'function' ? daysUntil(due) : null;
        items.push({
          taskId: t.id,
          title: s.title || t.title || '（無題）',
          parentTitle: t.title || '',
          dueDate: due,
          isOverdue: Boolean(due && due < todayISO),
          daysLeft: dLeft,
          isSubtask: true
        });
        addedSub = true;
      }
      const hasHiddenUndoneAdv = !(typeof isAdvisor === 'function' ? isAdvisor() : true) && Boolean(t.has_undone_advisor_subtasks);
      if (!addedSub && !hasHiddenUndoneAdv && (t.assignee_ids || []).includes(uid) && subs.every(s => s.done)) {
        const due = String(t.due_date || '').slice(0, 10);
        if (isAdminTaskDueWithinCutoff(due, cutoffISO)) {
          const dLeft = due && typeof daysUntil === 'function' ? daysUntil(due) : null;
          items.push({
            taskId: t.id,
            title: t.title || '（無題）',
            parentTitle: '',
            dueDate: due,
            isOverdue: Boolean(due && due < todayISO),
            daysLeft: dLeft,
            isSubtask: false
          });
        }
      }
    } else if ((t.assignee_ids || []).includes(uid)) {
      const due = String(t.due_date || '').slice(0, 10);
      if (!isAdminTaskDueWithinCutoff(due, cutoffISO)) continue;
      const dLeft = due && typeof daysUntil === 'function' ? daysUntil(due) : null;
      items.push({
        taskId: t.id,
        title: t.title || '（無題）',
        parentTitle: '',
        dueDate: due,
        isOverdue: Boolean(due && due < todayISO),
        daysLeft: dLeft,
        isSubtask: false
      });
    }
  }

  items.sort((a, b) => {
    const da = a.dueDate || '9999-12-31';
    const dbDate = b.dueDate || '9999-12-31';
    if (da !== dbDate) return da.localeCompare(dbDate);
    return String(a.title || '').localeCompare(String(b.title || ''), 'ja');
  });
  return items;
}
window.getMyUpcomingAdminTaskItems = getMyUpcomingAdminTaskItems;

function formatUpcomingAdminTaskDueBadge(it) {
  if (!it.dueDate) return { text: '期限なし', cls: 'bg-slate-100 text-slate-600 border border-slate-200' };
  if (it.isOverdue) return { text: `期限超過 (${formatJPDate(it.dueDate)})`, cls: 'bg-rose-100 text-rose-700 border border-rose-200' };
  if (it.daysLeft === 0) return { text: '今日まで', cls: 'bg-rose-500 text-white' };
  if (it.daysLeft !== null && it.daysLeft <= 3) return { text: `あと${it.daysLeft}日`, cls: 'bg-amber-400 text-navy-950' };
  if (it.daysLeft !== null) return { text: `あと${it.daysLeft}日 (${formatJPDate(it.dueDate)})`, cls: 'bg-amber-100 text-amber-900 border border-amber-200' };
  return { text: formatJPDate(it.dueDate), cls: 'bg-amber-100 text-amber-900 border border-amber-200' };
}
window.formatUpcomingAdminTaskDueBadge = formatUpcomingAdminTaskDueBadge;

function maybeShowDailyAdminTaskReminder() {
  if (!currentUser?.id || typeof openModal !== 'function') return false;
  const modalOverlay = document.getElementById('modal-overlay');
  if (modalOverlay && !modalOverlay.classList.contains('hidden')) return false;
  if (document.getElementById('push-guide-modal')) return false;

  const todayISO = typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const storeKey = `choirlog_daily_task_remind_${currentUser.id}`;
  try {
    if (localStorage.getItem(storeKey) === todayISO) return false;
  } catch (_) {}

  const items = getMyUpcomingAdminTaskItems(currentUser.id, { withinMonths: 1 });
  if (!items.length) return false;

  try { localStorage.setItem(storeKey, todayISO); } catch (_) {}

  const preview = items.slice(0, 6);
  const rest = items.length - preview.length;
  openModal(`
    <div class="p-5 space-y-3.5">
      <div class="flex items-start justify-between gap-2">
        <div>
          <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-extrabold">📋 今日のタスクリマインド</span>
          <h3 class="text-sm sm:text-base font-extrabold text-navy-900 mt-1">残っているあなたのタスク（期限1か月以内・${items.length}件）</h3>
        </div>
        <button type="button" id="daily-task-rem-x" class="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 text-xs font-extrabold shrink-0">✕</button>
      </div>
      <p class="text-[11px] text-slate-600 leading-relaxed">
        期限が近い順に並べています（1日1回表示）。完了・報告は「事務タスク」画面から行えます。
      </p>
      <div class="space-y-1.5 max-h-64 overflow-y-auto pr-0.5">
        ${preview.map(it => {
          const b = formatUpcomingAdminTaskDueBadge(it);
          return `
            <div class="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-0.5">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="px-1.5 py-0.5 rounded-md text-[10px] font-extrabold ${b.cls}">${esc(b.text)}</span>
                ${it.isSubtask && it.parentTitle ? `<span class="text-[10px] font-bold text-slate-500 truncate">${esc(it.parentTitle)}</span>` : ''}
              </div>
              <p class="text-xs font-extrabold text-slate-900 break-words">${esc(it.title)}</p>
            </div>
          `;
        }).join('')}
        ${rest > 0 ? `<p class="text-[11px] font-extrabold text-amber-800 text-center pt-1">＋ 他 ${rest}件あります</p>` : ''}
      </div>
      <div class="flex gap-2 pt-1">
        <button type="button" id="daily-task-rem-close" class="flex-1 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold">
          あとで確認
        </button>
        <button type="button" id="daily-task-rem-open" class="flex-1 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">
          📋 事務タスクを開く
        </button>
      </div>
    </div>
  `, () => {
    document.getElementById('daily-task-rem-x')?.addEventListener('click', closeModal);
    document.getElementById('daily-task-rem-close')?.addEventListener('click', closeModal);
    document.getElementById('daily-task-rem-open')?.addEventListener('click', () => {
      closeModal();
      ui.adminTaskTab = 'mine';
      ui.tab = 'adminTasks';
      renderView();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });
  return true;
}
window.maybeShowDailyAdminTaskReminder = maybeShowDailyAdminTaskReminder;

function getEffectiveAdminTaskDueDate(t, { uid = '' } = {}) {
  const candidates = [];
  const subs = Array.isArray(t?.subtasks) ? t.subtasks : [];
  if (uid && subs.length > 0) {
    subs.forEach(s => {
      if (!s.done && isUserAssignedToSubtask(t, s, uid)) {
        const d = s.due_date || t.due_date;
        if (d) candidates.push(d);
      }
    });
  }
  if (!candidates.length) {
    subs.forEach(s => {
      if (!s.done && s.due_date) candidates.push(s.due_date);
    });
    if (t?.due_date) candidates.push(t.due_date);
  }
  if (!candidates.length) return '9999-12-31';
  candidates.sort();
  return candidates[0];
}

function formatCompactDueWithDow(isoDate) {
  const s = String(isoDate || '').trim().slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return s;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(y, mo - 1, d);
  if (Number.isNaN(dt.getTime())) return `${mo}/${d}`;
  const w = ['日', '月', '火', '水', '木', '金', '土'][dt.getDay()];
  const curY = new Date().getFullYear();
  return y !== curY ? `${y}/${mo}/${d}(${w})` : `${mo}/${d}(${w})`;
}

let _adminTasksNormRef = null;
let _adminTasksNormLen = -1;
let _adminTasksNormAdv = null;
let _adminTasksNormCache = [];

function getNormalizedAdminTasks() {
  const src = db.adminTasks || [];
  const canSeeAdv = typeof isAdvisor === 'function' ? isAdvisor() : true;
  if (_adminTasksNormRef === src && _adminTasksNormLen === src.length && _adminTasksNormAdv === canSeeAdv) {
    return _adminTasksNormCache;
  }
  const out = [];
  for (let i = 0; i < src.length; i++) {
    const nt = normalizeAdminTask(src[i]);
    if (nt) out.push(nt);
  }
  _adminTasksNormRef = src;
  _adminTasksNormLen = src.length;
  _adminTasksNormAdv = canSeeAdv;
  _adminTasksNormCache = out;
  return out;
}

function summarizeAdminTasks(allTasks, myUid, includePendingVerify) {
  let openUnitCount = 0;
  let myOpenUnitCount = 0;
  let pastUnitCount = 0;
  const catSet = new Set();
  const fySet = new Set();
  const pendingVerifyItems = [];
  const isAdvNow = typeof isAdvisor === 'function' ? isAdvisor() : true;

  for (let i = 0; i < allTasks.length; i++) {
    const t = allTasks[i];
    if (!t) continue;
    if (t.category) catSet.add(t.category);
    if (t.fiscal_year) fySet.add(t.fiscal_year);
    const subs = Array.isArray(t.subtasks) ? t.subtasks : [];
    const isTaskOpen = t.status === 'open';
    const isTaskArchived = t.status === 'archived';
    const hasHiddenUndoneAdv = !isAdvNow && Boolean(t.has_undone_advisor_subtasks);

    if (includePendingVerify && !isTaskArchived && t.status === 'done' && Boolean(t.require_submission) && !t.verified_at) {
      pendingVerifyItems.push({ task: t, sub: null, submittedAt: t.completed_at || t.updated_at || '' });
    }

    if (subs.length === 0) {
      if (isTaskOpen) {
        openUnitCount += 1;
        if (myUid && isUserAssignedToAdminTask(t, myUid)) myOpenUnitCount += 1;
      } else {
        pastUnitCount += 1;
      }
      continue;
    }

    let undoneInTask = 0;
    for (let j = 0; j < subs.length; j++) {
      const st = subs[j];
      if (!st) continue;
      if (isTaskOpen && !st.done) {
        undoneInTask += 1;
        openUnitCount += 1;
        if (myUid && isUserAssignedToSubtask(t, st, myUid)) myOpenUnitCount += 1;
      } else if (!isTaskOpen) {
        pastUnitCount += 1;
      }
      if (includePendingVerify && !isTaskArchived && st.done && Boolean(st.require_submission) && !st.verified_at) {
        pendingVerifyItems.push({ task: t, sub: st, submittedAt: st.done_at || t.updated_at || '' });
      }
    }
    if (isTaskOpen && undoneInTask === 0 && !hasHiddenUndoneAdv) {
      openUnitCount += 1;
      if (myUid && isUserAssignedToAdminTask(t, myUid)) myOpenUnitCount += 1;
    }
  }

  pendingVerifyItems.sort((a, b) => String(b.submittedAt || '').localeCompare(String(a.submittedAt || '')));
  return {
    openUnitCount,
    myOpenUnitCount,
    pastUnitCount,
    pendingVerifyItems,
    categories: [...catSet].sort((a, b) => a.localeCompare(b, 'ja')),
    fiscalYears: [...fySet].sort((a, b) => b - a)
  };
}

function normalizeSeasonalTaskKey(title) {
  return String(title || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/第\s*\d+\s*回/g, '')
    .replace(/20\d{2}\s*年度?/g, '')
    .replace(/(?:令和|r\.?)\s*\d+\s*年度?/g, '')
    .replace(/[\s　]+/g, ' ')
    .trim();
}

function getLastYearSeasonalSuggestions(allTasks) {
  const curFY = getCurrentFiscalYear();
  const now = new Date();
  const todayLocal = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  // 3月↔4月の年度境界でも「約1年前の同時期（前後45日）」を実カレンダー日数差で正確に抽出する
  const oneYearAgo = new Date(now.getFullYear() - 1, now.getMonth(), now.getDate());

  const parseRefDateObj = isoDate => {
    if (!isoDate || isoDate.length < 10) return null;
    const y = Number(isoDate.slice(0, 4));
    const m = Number(isoDate.slice(5, 7));
    const d = Number(isoDate.slice(8, 10));
    if (!y || !m || !d) return null;
    const dt = new Date(y, m - 1, d);
    return Number.isNaN(dt.getTime()) ? null : dt;
  };

  const resolveTaskRefIso = t => {
    const subDates = (t.subtasks || []).map(s => s.due_date).filter(Boolean).sort();
    return t.due_date || subDates[0] || (t.created_at ? String(t.created_at).slice(0, 10) : '');
  };

  // 既に直近半年以内に作成済みの同名（回数/年度表記ゆれ正規化）タスク・同一template_key・進行中タスクがあれば重複提案しない
  const existingRecentKeys = new Set();
  const existingRecentTemplateKeys = new Set();
  for (let i = 0; i < allTasks.length; i++) {
    const t = allTasks[i];
    if (!t || !t.title) continue;
    let isRecent = false;
    if (t.status === 'open') isRecent = true;
    else if (Number(t.fiscal_year) > curFY) isRecent = true;
    else {
      const refDt = parseRefDateObj(resolveTaskRefIso(t));
      if (refDt && (todayLocal - refDt) / 86400000 <= 180) isRecent = true;
    }
    if (!isRecent) continue;
    const normKey = normalizeSeasonalTaskKey(t.title);
    if (normKey) existingRecentKeys.add(normKey);
    if (t.template_key) existingRecentTemplateKeys.add(String(t.template_key));
  }

  return allTasks
    .filter(t => {
      if (!t || !t.title) return false;
      const normKey = normalizeSeasonalTaskKey(t.title);
      if (normKey && existingRecentKeys.has(normKey)) return false;
      if (t.template_key && existingRecentTemplateKeys.has(String(t.template_key))) return false;
      const refIso = resolveTaskRefIso(t);
      const refDt = parseRefDateObj(refIso);
      if (!refDt) return false;
      // 直近180日以内のタスク（今年3月に終わったばかりの定演等）は除外し、1年前の同時期（±45日）のみ提案
      if ((todayLocal - refDt) / 86400000 < 200) return false;
      const diffFromYearAgo = Math.abs((refDt - oneYearAgo) / 86400000);
      return diffFromYearAgo <= 45;
    })
    .sort((a, b) => {
      const da = resolveTaskRefIso(a) || '9999-12-31';
      const db_ = resolveTaskRefIso(b) || '9999-12-31';
      return da.localeCompare(db_);
    });
}

function canToggleAdminTask(task) {
  if (canManageAdminTasks()) return true;
  if (typeof isActiveMemberProfile === 'function' && !isActiveMemberProfile()) return false;
  const uid = currentUser?.id || '';
  if (!uid || !task) return false;
  const isAdvNow = typeof isAdvisor === 'function' && isAdvisor();
  if (!isAdvNow && task.status === 'open' && Boolean(task.has_undone_advisor_subtasks)) return false;
  const subs = Array.isArray(task.subtasks) ? task.subtasks : [];
  if (subs.length > 0 && task.status === 'open' && subs.some(s => !s.done)) return false;
  return Array.isArray(task.assignee_ids) && task.assignee_ids.includes(uid);
}

function canToggleAdminSubtask(task, sub, uid = currentUser?.id) {
  if (canManageAdminTasks()) return true;
  if (typeof isActiveMemberProfile === 'function' && !isActiveMemberProfile()) return false;
  return isUserAssignedToSubtask(task, sub, uid);
}

function getEventNameById(eventId) {
  if (!eventId) return '';
  const ev = (typeof getEventsList === 'function' ? getEventsList() : (db.events || [])).find(e => e.id === eventId);
  return ev ? `${ev.name} (${formatShortDate(ev.date)})` : '';
}

function getTaskEventsObjects(task) {
  const ids = getAdminTaskEventIds(task);
  if (!ids.length) return [];
  const evList = typeof getEventsList === 'function' ? getEventsList() : (db.events || []);
  return ids.map(id => evList.find(e => e.id === id)).filter(Boolean);
}

function getTaskEventsLabel(task, { maxShow = 2 } = {}) {
  const evs = getTaskEventsObjects(task);
  if (!evs.length) return '';
  if (evs.length === 1) {
    return `${evs[0].name} (${formatShortDate(evs[0].date)})`;
  }
  const shown = evs.slice(0, maxShow).map(ev => `${ev.name} (${formatShortDate(ev.date)})`);
  const rest = evs.length - shown.length;
  return rest > 0 ? `${shown.join('・')} ほか${rest}件` : shown.join('・');
}

function resolvePrimaryLinkedEventForTask(task, preferredEventId = '') {
  const evs = getTaskEventsObjects(task);
  if (!evs.length) return null;
  if (preferredEventId) {
    const found = evs.find(e => e.id === preferredEventId);
    if (found) return found;
  }
  if (task?.due_date) {
    const dueIso = String(task.due_date).slice(0, 10);
    const exact = evs.find(e => String(e.date || '').slice(0, 10) === dueIso);
    if (exact) return exact;
  }
  return [...evs].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))[0] || evs[0];
}

function renderMultiEventPickerHTML(events, selectedSet, prefix, { emptyLabel = '紐づけなし（複数チェック可）' } = {}) {
  const sorted = [...(events || [])].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const upcoming = sorted.filter(ev => typeof daysUntil === 'function' ? daysUntil(ev.date) >= 0 : true).reverse();
  const past = sorted.filter(ev => typeof daysUntil === 'function' ? daysUntil(ev.date) < 0 : false);
  const ordered = [...upcoming, ...past];
  const selectedList = ordered.filter(ev => selectedSet.has(ev.id));
  const summaryText = selectedList.length
    ? `${selectedList.length}件選択中：${selectedList.slice(0, 2).map(e => e.name).join('・')}${selectedList.length > 2 ? ` ほか${selectedList.length - 2}件` : ''}`
    : emptyLabel;

  return `
    <div id="${prefix}-wrap" class="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5 min-w-0">
      <div class="flex items-center justify-between gap-2 min-w-0">
        <span id="${prefix}-summary" class="text-[11px] font-extrabold ${selectedList.length ? 'text-indigo-900' : 'text-slate-500'} truncate min-w-0 flex-1">${esc(summaryText)}</span>
        <button type="button" id="${prefix}-clear" class="${selectedList.length ? '' : 'hidden '}px-2 py-0.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-[10px] font-extrabold text-slate-600 shrink-0">クリア</button>
      </div>
      ${ordered.length ? `
        <div id="${prefix}-list" class="sm:max-h-36 sm:overflow-y-auto overscroll-contain space-y-1 pr-0.5">
          ${ordered.map(ev => {
            const on = selectedSet.has(ev.id);
            const isPast = typeof daysUntil === 'function' && daysUntil(ev.date) < 0;
            return `
              <label class="flex items-center gap-2 px-2.5 py-1.5 rounded-xl border text-xs font-bold cursor-pointer select-none transition min-w-0 ${on ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm' : 'bg-white hover:bg-indigo-50/50 text-slate-800 border-slate-200'}">
                <input type="checkbox" class="${prefix}-chk rounded text-indigo-600 shrink-0" value="${esc(ev.id)}" ${on ? 'checked' : ''}>
                <span class="text-[10px] font-extrabold ${on ? 'text-indigo-100' : (isPast ? 'text-slate-400' : 'text-indigo-700')} shrink-0">${esc(ev.date || '')}</span>
                <span class="truncate flex-1 min-w-0">${esc(ev.name || '')}</span>
                ${isPast ? `<span class="text-[9px] font-extrabold ${on ? 'text-indigo-200' : 'text-slate-400'} shrink-0">終了</span>` : ''}
              </label>
            `;
          }).join('')}
        </div>
      ` : '<p class="text-[11px] text-slate-400">登録されている本番がありません</p>'}
    </div>
  `;
}

function bindMultiEventPicker(root, prefix, events, selectedSet, onChange, { emptyLabel = '紐づけなし（複数チェック可）' } = {}) {
  const summaryEl = root.querySelector(`#${prefix}-summary`);
  const clearBtn = root.querySelector(`#${prefix}-clear`);
  const chks = [...root.querySelectorAll(`.${prefix}-chk`)];

  const syncUI = (triggerCallback = false) => {
    chks.forEach(chk => {
      const on = selectedSet.has(chk.value);
      chk.checked = on;
      const lbl = chk.closest('label');
      if (lbl) {
        lbl.className = `flex items-center gap-2 px-2.5 py-1.5 rounded-xl border text-xs font-bold cursor-pointer select-none transition ${on ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm' : 'bg-white hover:bg-indigo-50/50 text-slate-800 border-slate-200'}`;
      }
    });
    const picked = (events || []).filter(ev => selectedSet.has(ev.id));
    if (summaryEl) {
      summaryEl.textContent = picked.length
        ? `${picked.length}件選択中：${picked.slice(0, 2).map(e => e.name).join('・')}${picked.length > 2 ? ` ほか${picked.length - 2}件` : ''}`
        : emptyLabel;
      summaryEl.className = `text-[11px] font-extrabold ${picked.length ? 'text-indigo-900' : 'text-slate-500'} truncate`;
    }
    if (clearBtn) clearBtn.classList.toggle('hidden', picked.length === 0);
    if (triggerCallback && typeof onChange === 'function') onChange(picked);
  };

  chks.forEach(chk => chk.addEventListener('change', () => {
    if (chk.checked) selectedSet.add(chk.value);
    else selectedSet.delete(chk.value);
    syncUI(true);
  }));

  clearBtn?.addEventListener('click', () => {
    selectedSet.clear();
    syncUI(true);
  });

  return { syncUI };
}

function diffCalendarDaysISO(fromISO, toISO) {
  const a = String(fromISO || '').slice(0, 10).split('-').map(Number);
  const b = String(toISO || '').slice(0, 10).split('-').map(Number);
  if (a.length !== 3 || b.length !== 3 || a.some(n => !Number.isFinite(n)) || b.some(n => !Number.isFinite(n))) {
    return null;
  }
  return Math.round((Date.UTC(b[0], b[1] - 1, b[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / 86400000);
}

function shiftDateISOByDays(dateISO, deltaDays) {
  const iso = String(dateISO || '').slice(0, 10);
  if (!iso || !Number.isFinite(deltaDays)) return iso;
  const p = iso.split('-').map(Number);
  if (p.length !== 3 || p.some(n => !Number.isFinite(n))) return iso;
  return new Date(Date.UTC(p[0], p[1] - 1, p[2] + deltaDays)).toISOString().slice(0, 10);
}

function calcFiscalYearFromISO(dateISO) {
  if (typeof getFiscalYearFromISO === 'function') return getFiscalYearFromISO(dateISO);
  const p = String(dateISO || '').slice(0, 10).split('-').map(Number);
  if (p.length !== 3 || p.some(n => !Number.isFinite(n))) return getCurrentFiscalYear();
  return p[1] >= 4 ? p[0] : (p[0] - 1);
}

async function syncSingleAdminTaskToEventDate(task, oldDateISO, newDateISO) {
  const t = normalizeAdminTask(task);
  if (!t || !newDateISO) return false;
  const baseOld = String(oldDateISO || t.due_date || '').slice(0, 10);
  const targetNew = String(newDateISO).slice(0, 10);
  if (!baseOld || baseOld === targetNew) return false;

  // [#43] 構造化オフセットを用いてサーバー側1トランザクションで同期（本文中の無関係な日付文字列は一切書き換えない）
  if (sb) {
    const preferredEvId = (ui.adminTaskEventFilter && ui.adminTaskEventFilter !== 'all') ? ui.adminTaskEventFilter : '';
    const linkedEv = resolvePrimaryLinkedEventForTask(t, preferredEvId);
    const rpcRes = await sb.rpc('sync_admin_tasks_for_event_date_atomic', {
      p_event_id: linkedEv?.id || t.event_id || null,
      p_old_date: baseOld,
      p_new_date: targetNew,
      p_task_id: t.id,
      p_only_undone: true
    });
    if (!rpcRes.error && rpcRes.data?.ok) {
      const updatedRows = Array.isArray(rpcRes.data.tasks) ? rpcRes.data.tasks : [];
      for (const r of updatedRows) {
        const safeRow = typeof filterVisibleAdminTaskRow === 'function' ? filterVisibleAdminTaskRow(r) : r;
        if (safeRow) db.adminTasks = upsertByIdInArray(db.adminTasks, safeRow, 'id', true);
      }
      return Number(rpcRes.data.updated_count || 0) > 0;
    }
  }

  const delta = diffCalendarDaysISO(baseOld, targetNew);
  if (delta === null || delta === 0) return false;
  const nextDue = Number.isInteger(t.due_offset_days)
    ? shiftDateISOByDays(targetNew, t.due_offset_days)
    : (t.due_date ? shiftDateISOByDays(t.due_date, delta) : targetNew);
  const nextFy = calcFiscalYearFromISO(targetNew);

  await updateAdminTaskStatusAtomic(t.id, {
    due_date: nextDue,
    fiscal_year: nextFy,
    shift_days: delta
  }, t.updated_at || null);
  return true;
}

async function syncAdminTasksForEventDateChange(eventId, oldDateISO, newDateISO) {
  if (!eventId || !oldDateISO || !newDateISO) return 0;
  const oldIso = String(oldDateISO).slice(0, 10);
  const newIso = String(newDateISO).slice(0, 10);
  if (!oldIso || !newIso || oldIso === newIso) return 0;

  // [#43] サーバーRPCで対象全タスクを1トランザクションで一括更新（途中失敗による部分ズレ・本文誤置換を防止）
  if (sb) {
    const rpcRes = await sb.rpc('sync_admin_tasks_for_event_date_atomic', {
      p_event_id: String(eventId),
      p_old_date: oldIso,
      p_new_date: newIso,
      p_task_id: null,
      p_only_undone: true
    });
    if (!rpcRes.error && rpcRes.data?.ok) {
      const updatedRows = Array.isArray(rpcRes.data.tasks) ? rpcRes.data.tasks : [];
      for (const r of updatedRows) {
        const safeRow = typeof filterVisibleAdminTaskRow === 'function' ? filterVisibleAdminTaskRow(r) : r;
        if (safeRow) db.adminTasks = upsertByIdInArray(db.adminTasks, safeRow, 'id', true);
      }
      return Number(rpcRes.data.updated_count || 0);
    }
  }

  const targets = (db.adminTasks || [])
    .map(normalizeAdminTask)
    .filter(t => t && t.status === 'open' && isAdminTaskLinkedToEvent(t, eventId));
  if (!targets.length) return 0;

  let updated = 0;
  for (const t of targets) {
    const ok = await syncSingleAdminTaskToEventDate(t, oldIso, newIso);
    if (ok) updated += 1;
  }
  return updated;
}
window.syncAdminTasksForEventDateChange = syncAdminTasksForEventDateChange;

async function saveAdminTaskRow(row, isNew = false, opts = {}) {
  if (!sb) throw new Error('データベース未接続です');
  if (typeof markLocalWrite === 'function') markLocalWrite();
  const evIds = getAdminTaskEventIds(row);
  const basePayload = {
    id: row.id || genId('atask'),
    title: String(row.title || '').trim(),
    description: String(row.description || '').trim(),
    category: String(row.category || '').trim(),
    event_id: evIds[0] || null,
    fiscal_year: Number(row.fiscal_year) || getCurrentFiscalYear(),
    due_date: row.due_date ? String(row.due_date).slice(0, 10) : null,
    priority: ['high', 'normal', 'low'].includes(row.priority) ? row.priority : 'normal',
    assignee_ids: Array.isArray(row.assignee_ids) ? row.assignee_ids.filter(Boolean) : [],
    subtasks: Array.isArray(row.subtasks) ? row.subtasks : [],
    status: ['open', 'done', 'archived'].includes(row.status) ? row.status : 'open',
    completed_by: row.completed_by || null,
    completed_at: row.completed_at || null,
    require_submission: Boolean(row.require_submission),
    submission_prompt: String(row.submission_prompt || '').trim(),
    submission_note: String(row.submission_note || '').trim(),
    submission_url: String(row.submission_url || '').trim(),
    verified_by: row.verified_by || null,
    verified_at: row.verified_at || null,
    advisor_comment: String(row.advisor_comment || '').trim(),
    advisor_only: (typeof isAdvisor === 'function' && isAdvisor()) ? Boolean(row.advisor_only) : false,
    updated_at: new Date().toISOString()
  };
  const tplKey = row.template_key ? String(row.template_key).trim() : null;
  const payload = {
    ...basePayload,
    event_ids: evIds,
    template_key: tplKey,
    ...(row.due_offset_days !== undefined ? { due_offset_days: row.due_offset_days } : {})
  };
  const rpcPayload = {
    ...payload,
    ...(opts.baseTitle !== undefined ? { _base_title: String(opts.baseTitle || '') } : {}),
    ...(opts.baseDueDate !== undefined ? { _base_due_date: String(opts.baseDueDate || '') } : {}),
    ...(Number.isInteger(opts.baseSubtaskCount) ? { _base_subtask_count: opts.baseSubtaskCount } : {}),
    ...(opts.preserveSubExecFields ? { _preserve_sub_exec_fields: true } : {})
  };

  // アトミックRPC優先（親編集中の subtasks 完了状態・提出内容・顧問確認の巻き戻り防止＋楽観ロック）
  const rpcRes = await sb.rpc('save_admin_task_atomic', {
    p_task: rpcPayload,
    p_is_new: Boolean(isNew),
    p_expected_updated_at: isNew ? null : (opts.expectedUpdatedAt || row.updated_at || null)
  });
  if (!rpcRes.error && rpcRes.data) {
    if (rpcRes.data.ok === false) {
      if (rpcRes.data.code === 'CONFLICT' && rpcRes.data.current) {
        const safeCur = typeof filterVisibleAdminTaskRow === 'function' ? filterVisibleAdminTaskRow(rpcRes.data.current) : rpcRes.data.current;
        if (safeCur) db.adminTasks = upsertByIdInArray(db.adminTasks, safeCur, 'id', true);
      }
      const err = new Error(rpcRes.data.error || '事務タスクの保存に失敗しました');
      if (rpcRes.data.code) err.code = rpcRes.data.code;
      throw err;
    }
    const rawSaved = rpcRes.data.task || payload;
    const saved = (typeof filterVisibleAdminTaskRow === 'function' ? filterVisibleAdminTaskRow(rawSaved) : rawSaved) || rawSaved;
    db.adminTasks = upsertByIdInArray(db.adminTasks, saved, 'id', true);
    return saved;
  }
  if (rpcRes.error && !/save_admin_task_atomic|PGRST202|42883|schema cache/i.test(String(rpcRes.error.message || rpcRes.error.code || ''))) {
    throw rpcRes.error;
  }

  // [#22] 旧カラム欠落時の死蔵分岐を撤去し、RPC未適用環境のみサブタスク実行状態を保護して単一更新
  if (isNew) {
    payload.created_by = currentUser?.id || null;
    payload.created_at = payload.updated_at;
    const { data, error } = await sb.from('admin_tasks').insert(payload).select().single();
    if (error) throw error;
    const saved = data || payload;
    db.adminTasks = upsertByIdInArray(db.adminTasks, saved, 'id', true);
    return saved;
  }

  const { data: liveRow } = await sb.from('admin_tasks').select('*').eq('id', payload.id).maybeSingle();
  const isAdvSave = typeof isAdvisor === 'function' && isAdvisor();
  if (liveRow && Array.isArray(liveRow.subtasks) && Array.isArray(payload.subtasks)) {
    const liveMap = new Map(liveRow.subtasks.filter(s => s && s.id).map(s => [String(s.id), s]));
    const keptSubIds = new Set();
    payload.subtasks = payload.subtasks.map(st => {
      const liveSub = st?.id ? liveMap.get(String(st.id)) : null;
      if (st?.id) keptSubIds.add(String(st.id));
      if (!liveSub) {
        if (!isAdvSave && st && typeof st === 'object') {
          const clean = { ...st };
          delete clean.accounting_meta;
          delete clean.classroom_keywords;
          clean.advisor_only = false;
          return clean;
        }
        return st;
      }
      const merged = {
        ...st,
        done: Boolean(liveSub.done),
        done_by: liveSub.done_by || '',
        done_at: liveSub.done_at || null,
        submission_note: liveSub.submission_note || '',
        submission_url: liveSub.submission_url || '',
        verified_by: liveSub.verified_by || '',
        verified_at: liveSub.verified_at || null,
        advisor_comment: liveSub.advisor_comment || '',
        ...((opts.preserveSubExecFields || !Object.prototype.hasOwnProperty.call(st, 'checklist')) && Object.prototype.hasOwnProperty.call(liveSub, 'checklist') ? { checklist: liveSub.checklist } : {}),
        ...((opts.preserveSubExecFields || !Object.prototype.hasOwnProperty.call(st, 'doc_status')) && Object.prototype.hasOwnProperty.call(liveSub, 'doc_status') ? { doc_status: liveSub.doc_status } : {}),
        ...((opts.preserveSubExecFields || !Object.prototype.hasOwnProperty.call(st, 'ref_url')) && Object.prototype.hasOwnProperty.call(liveSub, 'ref_url') ? { ref_url: liveSub.ref_url } : {}),
        advisor_only: isAdvSave ? Boolean(st.advisor_only) : Boolean(liveSub.advisor_only)
      };
      if (!isAdvSave) {
        if (Object.prototype.hasOwnProperty.call(liveSub, 'accounting_meta')) {
          merged.accounting_meta = liveSub.accounting_meta;
        } else {
          delete merged.accounting_meta;
        }
        delete merged.classroom_keywords;
      }
      return merged;
    });
    // 非顧問のフォールバック更新時に顧問専用サブタスクが消失しないよう温存マージ
    if (!isAdvSave) {
      liveRow.subtasks.forEach(ls => {
        if (ls && ls.advisor_only && (!ls.id || !keptSubIds.has(String(ls.id)))) {
          payload.subtasks.push(ls);
        }
      });
      payload.advisor_only = Boolean(liveRow.advisor_only);
    }
  } else if (!isAdvSave && liveRow) {
    payload.advisor_only = Boolean(liveRow.advisor_only);
  }
  const { data, error } = await sb.from('admin_tasks').update(payload).eq('id', payload.id).select().single();
  if (error) throw error;
  const rawSavedFb = data || payload;
  const saved = (typeof filterVisibleAdminTaskRow === 'function' ? filterVisibleAdminTaskRow(rawSavedFb) : rawSavedFb) || rawSavedFb;
  db.adminTasks = upsertByIdInArray(db.adminTasks, saved, 'id', true);
  return saved;
}

async function updateAdminTaskStatusAtomic(taskId, patch, expectedUpdatedAt = null) {
  if (!sb) throw new Error('データベース未接続です');
  if (typeof markLocalWrite === 'function') markLocalWrite();
  const rpcRes = await sb.rpc('update_admin_task_status_atomic', {
    p_task_id: taskId,
    p_patch: patch,
    p_expected_updated_at: expectedUpdatedAt || null
  });
  if (!rpcRes.error && rpcRes.data) {
    if (rpcRes.data.ok === false) {
      if (rpcRes.data.code === 'CONFLICT' && rpcRes.data.current) {
        const safeCur = typeof filterVisibleAdminTaskRow === 'function' ? filterVisibleAdminTaskRow(rpcRes.data.current) : rpcRes.data.current;
        if (safeCur) db.adminTasks = upsertByIdInArray(db.adminTasks, safeCur, 'id', true);
      }
      const err = new Error(rpcRes.data.error || '事務タスクの更新に失敗しました');
      if (rpcRes.data.code) err.code = rpcRes.data.code;
      throw err;
    }
    if (rpcRes.data.task) {
      const safeRow = typeof filterVisibleAdminTaskRow === 'function' ? filterVisibleAdminTaskRow(rpcRes.data.task) : rpcRes.data.task;
      if (safeRow) db.adminTasks = upsertByIdInArray(db.adminTasks, safeRow, 'id', true);
      return safeRow || rpcRes.data.task;
    }
  }
  if (rpcRes.error && !/update_admin_task_status_atomic|PGRST202|42883|schema cache/i.test(String(rpcRes.error.message || rpcRes.error.code || ''))) {
    throw rpcRes.error;
  }

  // RPC未適用時のフォールバック：subtasks を再送せず指定カラムのみ部分更新
  const colPatch = { updated_at: new Date().toISOString() };
  ['status', 'completed_by', 'completed_at', 'submission_note', 'submission_url',
   'verified_by', 'verified_at', 'advisor_comment', 'event_ids', 'event_id',
   'due_date', 'fiscal_year', 'description'].forEach(k => {
    if (Object.prototype.hasOwnProperty.call(patch, k)) colPatch[k] = patch[k];
  });
  if (Number.isInteger(patch.shift_days) && patch.shift_days !== 0) {
    const { data: freshRow } = await sb.from('admin_tasks').select('subtasks').eq('id', taskId).maybeSingle();
    if (freshRow && Array.isArray(freshRow.subtasks)) {
      colPatch.subtasks = freshRow.subtasks.map(st => ({
        ...st,
        due_date: st?.due_date ? shiftDateISOByDays(st.due_date, patch.shift_days) : ''
      }));
    }
  }
  const { data, error } = await sb.from('admin_tasks').update(colPatch).eq('id', taskId).select().single();
  if (error) throw error;
  if (data) db.adminTasks = upsertByIdInArray(db.adminTasks, data, 'id', true);
  return data;
}

async function resolveTemplateSnapshotForCompletedTask(task) {
  const t = normalizeAdminTask(task);
  if (!t) return { template_key: '', template: null, common_items: [] };
  if (typeof ensureAdminTaskTemplatesLoaded === 'function') {
    try { await ensureAdminTaskTemplatesLoaded(); } catch (_) {}
  }
  const templates = typeof getEffectiveAdminTaskTemplates === 'function' ? getEffectiveAdminTaskTemplates() : [];
  const commonItems = typeof getEffectiveAdminTaskCommonItems === 'function' ? getEffectiveAdminTaskCommonItems() : [];

  let tpl = null;
  if (t.template_key) {
    tpl = templates.find(x => x.key === t.template_key) || null;
  }
  if (!tpl && t.description) {
    const m = /イベント別テンプレート「([^」]+)」/.exec(t.description);
    if (m && m[1]) {
      tpl = templates.find(x => x.label === m[1].trim()) || null;
    }
  }

  return {
    template_key: tpl?.key || '',
    template: tpl || null,
    common_items: commonItems
  };
}

function sanitizeTemplatePayloadForMuseRequest(payload) {
  const stripItems = arr => (Array.isArray(arr) ? arr : [])
    .filter(it => it && !it.advisor_only && String(it.visibility || '') !== 'advisor_only')
    .map(it => {
      const copy = JSON.parse(JSON.stringify(it));
      delete copy.accounting_meta;
      delete copy.classroom_keywords;
      return copy;
    });
  const src = payload && typeof payload === 'object' ? payload : {};
  const tpl = src.template && typeof src.template === 'object'
    ? (() => {
        const tCopy = JSON.parse(JSON.stringify(src.template));
        if (Array.isArray(tCopy.items)) tCopy.items = stripItems(tCopy.items);
        if (Array.isArray(tCopy.subtasks)) tCopy.subtasks = stripItems(tCopy.subtasks);
        return tCopy;
      })()
    : null;
  return {
    template_key: src.template_key || null,
    template: tpl,
    common_items: stripItems(src.common_items)
  };
}

async function requestMuseTemplateUpdateForCompletedTask(task) {
  if (!sb || !task) return { ok: false, skipped: true };
  if (Boolean(task.advisor_only)) return { ok: false, skipped: true, reason: 'advisor_only' };
  try {
    const snap = await resolveTemplateSnapshotForCompletedTask(task);
    if (Boolean(snap.template?.advisor_only)) {
      return { ok: false, skipped: true, reason: 'advisor_only' };
    }
    if (!snap.template_key || !snap.template) {
      return { ok: false, skipped: true, reason: 'no_explicit_template' };
    }
    const sanitizedTemplatePayload = sanitizeTemplatePayloadForMuseRequest({
      template_key: snap.template_key || null,
      template: snap.template,
      common_items: snap.common_items
    });
    const { data, error } = await sb.rpc('request_muse_template_update', {
      p_task_id: task.id,
      p_template_key: snap.template_key || null,
      p_current_template: sanitizedTemplatePayload
    });
    if (error) {
      console.warn('[ChoirLog Muse template request warning]', error);
      return { ok: false, error, templateLabel: snap.template?.label || '' };
    }
    if (data && data.skipped) {
      return { ok: false, skipped: true, reason: data.reason };
    }
    return {
      ok: true,
      data,
      reused: Boolean(data?.reused),
      templateLabel: snap.template?.label || ''
    };
  } catch (err) {
    console.warn('[ChoirLog Muse template request exception]', err);
    return { ok: false, error: err };
  }
}

async function deleteAdminTaskRow(taskId) {
  if (!sb) throw new Error('データベース未接続です');
  if (typeof markLocalWrite === 'function') markLocalWrite();
  const delRes = await sb.from('admin_tasks').delete().eq('id', taskId).select('id');
  assertAffectedRows(delRes, 1, '事務タスクが見つからないか、削除権限がありません');
  db.adminTasks = (db.adminTasks || []).filter(t => t.id !== taskId);
}

async function updateAdminSubtaskAtomic(taskId, subtaskId, patch) {
  if (!sb) throw new Error('データベース未接続です');
  if (typeof markLocalWrite === 'function') markLocalWrite();
  const { data, error } = await sb.rpc('update_admin_subtask_atomic', {
    p_task_id: taskId,
    p_subtask_id: subtaskId,
    p_patch: patch
  });
  if (!error && data && data.id) {
    const safeRow = typeof filterVisibleAdminTaskRow === 'function' ? filterVisibleAdminTaskRow(data) : data;
    if (safeRow) db.adminTasks = upsertByIdInArray(db.adminTasks, safeRow, 'id', true);
    return safeRow || data;
  }
  if (error && !/update_admin_subtask_atomic|PGRST202|42883/i.test(String(error.message || error.code || ''))) {
    throw error;
  }
  // マイグレーション適用前のフォールバック：最新行を再取得してから対象サブタスク1件のみマージ更新
  const { data: freshRow, error: selErr } = await sb.from('admin_tasks').select('*').eq('id', taskId).single();
  if (selErr || !freshRow) throw (selErr || error || new Error('対象タスクが見つかりません'));
  const freshTask = normalizeAdminTask(freshRow);
  const nextSubs = freshTask.subtasks.map(s => (s.id === subtaskId ? { ...s, ...patch } : s));
  return saveAdminTaskRow({ ...freshTask, subtasks: nextSubs }, false);
}

async function setAdminTaskAdvisorOnly(taskId, subtaskId = '', nextVal = true) {
  if (!sb) throw new Error('データベース未接続です');
  if (typeof isAdvisor !== 'function' || !isAdvisor()) {
    throw new Error('顧問のみ表示の設定は顧問アカウントのみ変更できます');
  }
  if (typeof markLocalWrite === 'function') markLocalWrite();
  const rpcRes = await sb.rpc('set_admin_task_advisor_only', {
    p_task_id: taskId,
    p_subtask_id: subtaskId || null,
    p_advisor_only: Boolean(nextVal)
  });
  if (!rpcRes.error && rpcRes.data) {
    if (rpcRes.data.ok === false) {
      throw new Error(rpcRes.data.error || '顧問のみ設定の変更に失敗しました');
    }
    if (rpcRes.data.task) {
      db.adminTasks = upsertByIdInArray(db.adminTasks, rpcRes.data.task, 'id', true);
      return rpcRes.data.task;
    }
  }
  if (rpcRes.error && !/set_admin_task_advisor_only|PGRST202|42883|schema cache/i.test(String(rpcRes.error.message || rpcRes.error.code || ''))) {
    throw rpcRes.error;
  }
  if (subtaskId) {
    return updateAdminSubtaskAtomic(taskId, subtaskId, { advisor_only: Boolean(nextVal) });
  }
  return updateAdminTaskStatusAtomic(taskId, { advisor_only: Boolean(nextVal) });
}

async function addAdminTaskComment(taskId, body) {
  if (!sb) throw new Error('データベース未接続です');
  const trimmed = String(body || '').trim();
  if (!trimmed) throw new Error('コメントを入力してください');
  if (typeof markLocalWrite === 'function') markLocalWrite();
  const { data, error } = await sb.rpc('add_admin_task_comment', {
    p_task_id: taskId,
    p_body: trimmed
  });
  if (error) throw error;
  if (data && data.id) {
    const safeRow = typeof filterVisibleAdminTaskRow === 'function' ? filterVisibleAdminTaskRow(data) : data;
    if (safeRow) db.adminTasks = upsertByIdInArray(db.adminTasks, safeRow, 'id', true);
    return safeRow || data;
  }
  return data;
}

function renderAdminTaskCommentsHTML(t, { isPastMode = false } = {}) {
  const comments = Array.isArray(t.comments) ? t.comments : [];
  if (!(ui.openAdminTaskCommentIds instanceof Set)) ui.openAdminTaskCommentIds = new Set();
  const isOpen = ui.openAdminTaskCommentIds.has(t.id);
  const count = comments.length;
  return `
    <div data-atask-comments="${esc(t.id)}" class="pl-8 pt-1 space-y-2 border-t border-slate-100">
      <div class="flex items-center justify-between gap-2">
        <button type="button" data-atask-toggle-comments="${esc(t.id)}"
          class="atask-toggle-comments-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-xl ${isOpen ? 'bg-indigo-50 border-indigo-200 text-indigo-900' : 'bg-slate-50 hover:bg-indigo-50 border-slate-200 text-slate-700'} border text-[10px] font-extrabold transition">
          💬 コメント${count ? `（${count}件）` : ''} ${isOpen ? '▲' : '▼'}
        </button>
        ${!isOpen && count ? `<span class="text-[10px] text-slate-400 truncate max-w-[60%]">最新：${esc(comments[count - 1].author_id ? resolveMemberDisplayName(comments[count - 1].author_id, comments[count - 1].author_name || '部員') : (comments[count - 1].author_name || '部員'))}</span>` : ''}
      </div>
      ${isOpen ? `
        <div class="space-y-1.5">
          ${count ? comments.map(c => {
            const name = c.author_id ? resolveMemberDisplayName(c.author_id, c.author_name || '部員') : (c.author_name || '部員');
            const isMe = c.author_id && c.author_id === currentUser?.id;
            return `
              <div class="p-2 rounded-xl ${isMe ? 'bg-indigo-50/70 border-indigo-200/80' : 'bg-slate-50 border-slate-200/80'} border space-y-0.5">
                <div class="flex items-center justify-between gap-2 text-[9px]">
                  <span class="font-extrabold ${isMe ? 'text-indigo-900' : 'text-slate-700'}">${esc(name)}</span>
                  <span class="text-slate-400">${c.created_at ? esc(formatShortDate(c.created_at)) : ''}</span>
                </div>
                <p class="text-[11px] text-slate-800 whitespace-pre-wrap break-words leading-relaxed">${esc(c.body)}</p>
              </div>
            `;
          }).join('') : '<p class="text-[10px] text-slate-400">まだコメントはありません</p>'}
          ${(typeof isActiveMemberProfile !== 'function' || isActiveMemberProfile()) ? `
            <form data-atask-comment-form="${esc(t.id)}" class="atask-comment-form flex items-center gap-1.5 pt-0.5">
              <input type="text" maxlength="1000" placeholder="コメントを入力（担当者・作成者・顧問へ通知）..."
                class="atask-comment-input flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-bold focus:outline-none focus:ring-2 focus:ring-indigo-400">
              <button type="submit" class="atask-comment-send px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold shrink-0">送信</button>
            </form>
          ` : ''}
        </div>
      ` : ''}
    </div>
  `;
}

function renderSubmissionBoxHTML(item, compact = false) {
  const note = String(item?.submission_note || '').trim();
  const safeUrl = sanitizeExternalUrl(item?.submission_url);
  const rawUrl = String(item?.submission_url || '').trim();
  if (!note && !rawUrl) return '';
  return `
    <div class="${compact ? 'p-2 rounded-lg text-[10px]' : 'p-2.5 rounded-xl text-xs'} bg-sky-50/80 border border-sky-200 space-y-1">
      <p class="${compact ? 'text-[9px]' : 'text-[10px]'} font-extrabold text-sky-900">📨 提出・完了報告</p>
      ${note ? `<p class="text-slate-800 whitespace-pre-wrap break-words leading-relaxed">${esc(note)}</p>` : ''}
      ${safeUrl ? `
        <a href="${esc(safeUrl)}" target="_blank" rel="noopener noreferrer"
          class="inline-flex items-center gap-1 font-extrabold text-indigo-700 hover:underline break-all">
          🔗 ${esc(safeUrl)}
        </a>
      ` : (rawUrl ? `<p class="text-slate-600 break-all">🔗 ${esc(rawUrl)}</p>` : '')}
    </div>
  `;
}

function renderVerificationBarHTML(task, sub = null) {
  const isSub = Boolean(sub);
  const target = isSub ? sub : task;
  const isDone = isSub ? Boolean(sub.done) : (task.status === 'done' || task.status === 'archived');
  if (!isDone) return '';
  const canVerify = canVerifyAdminTask();
  const verifiedAt = target.verified_at;
  const verifiedBy = target.verified_by;
  const advComment = String(target.advisor_comment || '').trim();
  const dataAttrs = isSub
    ? `data-verify-task="${esc(task.id)}" data-verify-sub="${esc(sub.id)}"`
    : `data-verify-task="${esc(task.id)}" data-verify-sub=""`;

  if (verifiedAt) {
    return `
      <div class="${isSub ? 'p-1.5 rounded-lg' : 'p-2 rounded-xl'} bg-emerald-50/80 border border-emerald-200 space-y-1">
        <div class="flex items-center justify-between gap-1.5 flex-wrap">
          <span class="${isSub ? 'text-[9px]' : 'text-[10px]'} font-extrabold text-emerald-800">
            ✅ 顧問確認済（${esc(verifiedBy ? resolveMemberDisplayName(verifiedBy, '顧問') : '顧問')}・${esc(formatShortDate(verifiedAt))}）
          </span>
          ${canVerify ? `
            <div class="flex items-center gap-1 shrink-0">
              <button type="button" ${dataAttrs} class="atask-verify-comment-btn px-1.5 py-0.5 rounded-md bg-white hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[9px] font-extrabold">💬 コメント</button>
              <button type="button" ${dataAttrs} class="atask-unverify-btn px-1.5 py-0.5 rounded-md bg-white hover:bg-rose-50 border border-slate-200 text-slate-500 hover:text-rose-700 text-[9px] font-extrabold">取消</button>
            </div>
          ` : ''}
        </div>
        ${advComment ? `<p class="${isSub ? 'text-[10px]' : 'text-[11px]'} font-bold text-emerald-950 whitespace-pre-wrap break-words">🏫 ${esc(advComment)}</p>` : ''}
      </div>
    `;
  }

  // [#6] 未確認状態の確認待ち表示・承認ボタンは require_submission 付きタスク/サブタスクのみに出す
  if (!Boolean(target.require_submission)) {
    return '';
  }

  return `
    <div class="flex items-center justify-between gap-1.5 flex-wrap ${isSub ? 'pt-0.5' : 'pt-1'}">
      <span class="px-2 py-0.5 rounded-lg bg-amber-100 border border-amber-200 text-amber-900 ${isSub ? 'text-[9px]' : 'text-[10px]'} font-extrabold">
        ⏳ 顧問確認待ち
      </span>
      ${canVerify ? `
        <div class="flex items-center gap-1 shrink-0">
          <button type="button" ${dataAttrs}
            class="atask-verify-btn px-2.5 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white ${isSub ? 'text-[9px]' : 'text-[10px]'} font-extrabold shadow-sm">
            👀 確認・承認
          </button>
          <button type="button" ${dataAttrs}
            class="atask-verify-comment-btn px-2 py-1 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 ${isSub ? 'text-[9px]' : 'text-[10px]'} font-extrabold">
            💬 コメント付
          </button>
        </div>
      ` : ''}
    </div>
  `;
}

async function verifyAdminTaskTarget(task, sub = null, comment = null) {
  if (!canVerifyAdminTask()) {
    showToast('確認・承認は顧問・指導者のみ行えます', 'warn');
    return;
  }
  const nowIso = new Date().toISOString();
  const uid = currentUser?.id || null;
  if (sub) {
    await updateAdminSubtaskAtomic(task.id, sub.id, {
      verified_by: uid || '',
      verified_at: sub.verified_at || nowIso,
      advisor_comment: comment !== null ? String(comment).trim() : (sub.advisor_comment || '')
    });
  } else {
    await updateAdminTaskStatusAtomic(task.id, {
      verified_by: uid,
      verified_at: task.verified_at || nowIso,
      advisor_comment: comment !== null ? String(comment).trim() : (task.advisor_comment || '')
    });
  }
}

async function unverifyAdminTaskTarget(task, sub = null) {
  if (!canVerifyAdminTask()) return;
  if (sub) {
    await updateAdminSubtaskAtomic(task.id, sub.id, {
      verified_by: '',
      verified_at: null,
      advisor_comment: ''
    });
  } else {
    await updateAdminTaskStatusAtomic(task.id, {
      verified_by: null,
      verified_at: null,
      advisor_comment: ''
    });
  }
}

function openAdminTaskVerifyModal(task, sub = null) {
  if (!canVerifyAdminTask()) return;
  const target = sub || task;
  const targetTitle = sub ? `${task.title} ／ ${sub.title}` : task.title;
  openModal(`
    <form id="atask-verify-form" class="space-y-3">
      <div class="flex items-center justify-between gap-2">
        <h2 class="text-sm font-extrabold text-slate-900">👀 確認・承認コメント</h2>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold">×</button>
      </div>
      <p class="text-xs font-extrabold text-slate-700 break-words">${esc(targetTitle)}</p>
      ${renderSubmissionBoxHTML(target, false)}
      <div>
        <label class="block text-[10px] font-extrabold text-slate-700 mb-1">顧問コメント（任意）</label>
        <textarea id="at-verify-comment" rows="3" placeholder="例：確認しました！ありがとう！"
          class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs leading-relaxed">${esc(target.advisor_comment || '')}</textarea>
      </div>
      <button type="submit" id="at-verify-save-btn" class="w-full py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm">
        ✅ 確認・承認して保存する
      </button>
    </form>
  `, root => {
    root.querySelector('#atask-verify-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const btn = root.querySelector('#at-verify-save-btn');
      const comment = root.querySelector('#at-verify-comment')?.value || '';
      if (btn) { btn.disabled = true; btn.textContent = '保存中...'; }
      try {
        await verifyAdminTaskTarget(task, sub, comment);
        closeModal(true);
        renderView();
        showToast('✅ 確認・承認を保存しました', 'success');
      } catch (err) {
        if (btn) { btn.disabled = false; btn.textContent = '✅ 確認・承認して保存する'; }
        showToast(`保存エラー：${err?.message || err}`, 'error');
      }
    });
  });
}

function openAdminTaskSubmitModal(task, sub = null) {
  const isSub = Boolean(sub);
  if (isSub ? !canToggleAdminSubtask(task, sub) : !canToggleAdminTask(task)) {
    showToast('担当外のタスク・サブタスクは完了操作できません', 'warn');
    return;
  }
  const target = isSub ? sub : task;
  const isAlreadyDone = isSub ? Boolean(sub.done) : (task.status === 'done' || task.status === 'archived');
  const reqSub = Boolean(target.require_submission);
  const promptText = String(target.submission_prompt || '').trim();
  const targetTitle = isSub ? `${task.title} ／ ${sub.title}` : task.title;

  openModal(`
    <form id="atask-submit-form" class="space-y-3">
      <div class="flex items-center justify-between gap-2">
        <h2 class="text-sm font-extrabold text-slate-900">
          ${isAlreadyDone ? '📝 提出内容・完了報告を編集' : '📨 提出・完了報告'}
        </h2>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold">×</button>
      </div>
      <p class="text-xs font-extrabold text-slate-800 break-words">${esc(targetTitle)}</p>
      ${promptText ? `
        <div class="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-950 whitespace-pre-wrap break-words">
          📌 提出の案内：${esc(promptText)}
        </div>
      ` : ''}
      ${typeof getDayScheduleButtonMetaForTaskItem === 'function' && getDayScheduleButtonMetaForTaskItem(task, sub).show && typeof openEventDayScheduleBuilderModal === 'function' ? `
        <div class="p-2.5 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-between gap-2 flex-wrap">
          <span class="text-[11px] font-extrabold text-indigo-950">🗓️ アプリ上で本番の集合時刻・逆算スケジュール・経路を作れます</span>
          <button type="button" id="at-subm-open-day-builder"
            class="px-2.5 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold shrink-0">
            🗓️ 当日予定・経路をつくる ›
          </button>
        </div>
      ` : ''}
      <div>
        <label class="block text-[10px] font-extrabold text-slate-700 mb-1">
          報告・提出コメント ${reqSub ? '<span class="text-rose-600">（コメントかURLのどちらかを入力）</span>' : '（任意）'}
        </label>
        <textarea id="at-subm-note" rows="4" placeholder="完了した内容や確認してほしい点、提出物のメモなどを入力してください"
          class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs leading-relaxed">${esc(target.submission_note || '')}</textarea>
      </div>
      <div>
        <label class="block text-[10px] font-extrabold text-slate-700 mb-1">提出先URL（Googleドライブ・ドキュメント・フォーム等／任意）</label>
        <input id="at-subm-url" type="url" value="${esc(target.submission_url || '')}"
          placeholder="https://drive.google.com/..."
          class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
      </div>
      <button type="submit" id="at-subm-save-btn" class="w-full py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">
        ${isAlreadyDone ? '💾 提出内容を更新する' : '📨 提出して完了にする'}
      </button>
    </form>
  `, root => {
    const subDraftKey = `choirlog_draft_atask_sub_${task.id}_${isSub ? sub.id : 'root'}`;
    const noteEl = root.querySelector('#at-subm-note');
    const urlEl = root.querySelector('#at-subm-url');
    try {
      const savedDraft = JSON.parse(localStorage.getItem(subDraftKey) || 'null');
      if (savedDraft && typeof savedDraft === 'object') {
        if (noteEl && !noteEl.value && savedDraft.note) noteEl.value = savedDraft.note;
        if (urlEl && !urlEl.value && savedDraft.url) urlEl.value = savedDraft.url;
      }
    } catch (_) {}
    const persistSubDraft = () => {
      try {
        const nVal = noteEl?.value || '';
        const uVal = urlEl?.value || '';
        if (nVal || uVal) localStorage.setItem(subDraftKey, JSON.stringify({ note: nVal, url: uVal }));
        else localStorage.removeItem(subDraftKey);
      } catch (_) {}
    };
    noteEl?.addEventListener('input', persistSubDraft);
    urlEl?.addEventListener('input', persistSubDraft);
    const modalToken = Symbol();
    ui._activeModalToken = modalToken;
    root.querySelector('#at-subm-open-day-builder')?.addEventListener('click', async () => {
      const dirty = (noteEl?.value || '') !== String(target.submission_note || '') || (urlEl?.value || '') !== String(target.submission_url || '');
      if (dirty) {
        const ok = await openConfirmDialog({
          title: '未保存の報告内容',
          message: '入力中のコメント・URLを保存せず当日予定ビルダーを開きますか？',
          confirmLabel: '保存せず開く',
          cancelLabel: '編集を続ける',
          tone: 'danger',
          stackButtons: true
        });
        if (!ok) return;
      }
      closeModal(true, { skipStack: true });
      launchDayScheduleFromAdminTask(task, sub);
    });
    root.querySelector('#atask-submit-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const note = (root.querySelector('#at-subm-note')?.value || '').trim();
      const url = (root.querySelector('#at-subm-url')?.value || '').trim();
      if (reqSub && !note && !url) {
        showToast('報告コメントまたは提出URLのいずれかを入力してください', 'warn');
        return;
      }
      if (url && !sanitizeExternalUrl(url)) {
        showToast('URLは https:// または http:// で始まる形式で入力してください', 'warn');
        return;
      }
      const btn = root.querySelector('#at-subm-save-btn');
      if (btn) { btn.disabled = true; btn.textContent = '送信中...'; }
      try {
        const nowIso = new Date().toISOString();
        const uid = currentUser?.id || null;
        if (isSub) {
          await updateAdminSubtaskAtomic(task.id, sub.id, {
            done: true,
            done_by: sub.done_by || (uid || ''),
            done_at: sub.done_at || nowIso,
            submission_note: note,
            submission_url: url
          });
          if (ui.dismissedParentDonePrompt) delete ui.dismissedParentDonePrompt[task.id];
        } else {
          const savedTask = await updateAdminTaskStatusAtomic(task.id, {
            status: 'done',
            completed_by: task.completed_by || uid,
            completed_at: task.completed_at || nowIso,
            submission_note: note,
            submission_url: url
          });
          let museRes = null;
          if (!isAlreadyDone) {
            museRes = await requestMuseTemplateUpdateForCompletedTask(savedTask);
          }
          try { localStorage.removeItem(subDraftKey); } catch (_) {}
          if (ui._activeModalToken === modalToken) closeModal(true);
          if (ui.tab === 'adminTasks') renderView();
          showToast(
            isAlreadyDone
              ? '💾 提出内容を更新しました'
              : (museRes?.ok
                  ? `🤖「${task.title}」を提出・完了し、Museへテンプレ更新を依頼しました！`
                  : `📨「${task.title}」を提出・完了しました`),
            'success'
          );
          return;
        }
        try { localStorage.removeItem(subDraftKey); } catch (_) {}
        if (ui._activeModalToken === modalToken) closeModal(true);
        if (ui.tab === 'adminTasks') renderView();
        showToast(isAlreadyDone ? '💾 提出内容を更新しました' : `📨「${isSub ? sub.title : task.title}」を提出・完了しました`, 'success');
      } catch (err) {
        if (btn) { btn.disabled = false; btn.textContent = isAlreadyDone ? '💾 提出内容を更新する' : '📨 提出して完了にする'; }
        showToast(`送信エラー：${err?.message || err}`, 'error');
      }
    });
  });
}

function cleanSubtaskNoteForDisplay(desc, hasAssignees) {
  let s = String(desc || '').trim();
  if (!s) return '';
  if (hasAssignees) {
    s = s.replace(/^【担当目安：[^】]+】\s*/, '').trim();
  }
  return s;
}

function formatSimpleDueMeta(dueISO, isDone = false) {
  const iso = String(dueISO || '').trim().slice(0, 10);
  if (!iso) {
    return { text: '期限なし', cls: 'text-slate-400', bucket: 'nodate', days: null };
  }
  const labelDate = formatCompactDueWithDow(iso);
  if (isDone) {
    return { text: labelDate, cls: 'text-slate-400', bucket: 'done', days: null };
  }
  const d = daysUntil(iso);
  if (d < 0) {
    return { text: `超過 ${labelDate}`, cls: 'text-rose-600 font-extrabold', bucket: 'overdue', days: d };
  }
  if (d === 0) {
    return { text: `今日 ${labelDate}`, cls: 'text-rose-600 font-extrabold', bucket: 'soon', days: d };
  }
  if (d <= 3) {
    return { text: `${labelDate}（あと${d}日）`, cls: 'text-amber-700 font-extrabold', bucket: 'soon', days: d };
  }
  if (d <= 7) {
    return { text: `${labelDate}（あと${d}日）`, cls: 'text-amber-800 font-bold', bucket: 'soon', days: d };
  }
  if (d <= 31) {
    return { text: labelDate, cls: 'text-slate-600 font-bold', bucket: 'month', days: d };
  }
  return { text: labelDate, cls: 'text-slate-500', bucket: 'later', days: d };
}

function formatSimpleAssigneeText(assigneeIds, myUid) {
  const ids = Array.isArray(assigneeIds) ? assigneeIds.filter(Boolean) : [];
  if (!ids.length) return '<span class="text-slate-400">未割当</span>';
  const hasMe = Boolean(myUid && ids.includes(myUid));
  const others = ids.filter(id => id !== myUid).map(id => resolveMemberDisplayName(id, '部員'));
  if (hasMe) {
    const rest = others.length;
    return `<span class="text-indigo-700 font-extrabold">自分</span>${rest > 0 ? `<span class="text-slate-500"> ほか${rest}</span>` : ''}`;
  }
  const first = others[0] || '部員';
  const rest = others.length - 1;
  return `<span class="text-slate-600">${esc(first)}${rest > 0 ? ` ほか${rest}` : ''}</span>`;
}

function openAdminTaskAddMenuModal() {
  if (!canManageAdminTasks()) return;
  openModal(`
    <div class="space-y-3">
      <div class="flex items-center justify-between gap-2">
        <h2 class="text-sm font-extrabold text-slate-900">＋ 事務タスクを追加</h2>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold">×</button>
      </div>
      <div class="space-y-2">
        <button type="button" id="atask-menu-new"
          class="w-full p-3.5 rounded-2xl bg-white hover:bg-indigo-50 border border-slate-200 text-left flex items-center justify-between gap-3 transition">
          <div class="min-w-0">
            <p class="text-sm font-extrabold text-slate-900">＋ 新規タスクを作成</p>
            <p class="text-xs text-slate-500 mt-0.5">タイトル・期限・担当者・サブタスクを手動で登録</p>
          </div>
          <span class="text-slate-400 font-bold shrink-0">›</span>
        </button>
        <button type="button" id="atask-menu-tpl"
          class="w-full p-3.5 rounded-2xl bg-white hover:bg-indigo-50 border border-slate-200 text-left flex items-center justify-between gap-3 transition">
          <div class="min-w-0">
            <p class="text-sm font-extrabold text-slate-900">🧩 テンプレートから一括作成</p>
            <p class="text-xs text-slate-500 mt-0.5">本番日・実施日から逆算したタスク一式を自動生成</p>
          </div>
          <span class="text-slate-400 font-bold shrink-0">›</span>
        </button>
        <button type="button" id="atask-menu-audit"
          class="w-full p-3.5 rounded-2xl bg-white hover:bg-emerald-50 border border-emerald-200 text-left flex items-center justify-between gap-3 transition">
          <div class="min-w-0">
            <p class="text-sm font-extrabold text-emerald-950">🔍 進行中タスクとテンプレを一括照合</p>
            <p class="text-xs text-slate-500 mt-0.5">既存の期限はそのまま残し、不足している項目だけを追加</p>
          </div>
          <span class="text-slate-400 font-bold shrink-0">›</span>
        </button>
        <button type="button" id="atask-menu-bulk"
          class="w-full p-3.5 rounded-2xl bg-white hover:bg-indigo-50 border border-slate-200 text-left flex items-center justify-between gap-3 transition">
          <div class="min-w-0">
            <p class="text-sm font-extrabold text-slate-900">📦 過去タスクから一括複製</p>
            <p class="text-xs text-slate-500 mt-0.5">昨年度の行事・カテゴリ単位で今年度へコピー</p>
          </div>
          <span class="text-slate-400 font-bold shrink-0">›</span>
        </button>
      </div>
    </div>
  `, root => {
    root.querySelector('#atask-menu-new')?.addEventListener('click', () => {
      closeModal();
      openAdminTaskEditorModal(null);
    });
    root.querySelector('#atask-menu-tpl')?.addEventListener('click', () => {
      closeModal();
      openAdminTaskTemplateModal();
    });
    root.querySelector('#atask-menu-audit')?.addEventListener('click', () => {
      closeModal();
      openInProgressTasksTemplateAuditModal();
    });
    root.querySelector('#atask-menu-bulk')?.addEventListener('click', () => {
      closeModal();
      openBulkCloneAdminTasksModal();
    });
  });
}

function openAdminTaskPendingVerifyModal() {
  if (!canVerifyAdminTask()) return;
  const all = (db.adminTasks || []).map(normalizeAdminTask).filter(Boolean);
  const items = getPendingVerifyItems(all);
  if (!items.length) {
    closeModal();
    renderView();
    return;
  }
  openModal(`
    <div class="space-y-3">
      <div class="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
        <div>
          <h2 class="text-sm font-extrabold text-slate-900">👀 確認・承認待ち（${items.length}件）</h2>
          <p class="text-[11px] text-slate-500 mt-0.5">承認すると担当生徒へ通知されます</p>
        </div>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
      </div>
      <div class="space-y-2.5">
        ${items.map(item => {
          const isSub = item.kind === 'sub';
          const target = isSub ? item.sub : item.task;
          const who = isSub
            ? (target.done_by ? resolveMemberDisplayName(target.done_by, '部員') : '部員')
            : (target.completed_by ? resolveMemberDisplayName(target.completed_by, '部員') : '部員');
          const dataAttrs = isSub
            ? `data-verify-task="${esc(item.task.id)}" data-verify-sub="${esc(item.sub.id)}"`
            : `data-verify-task="${esc(item.task.id)}" data-verify-sub=""`;
          return `
            <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <div class="min-w-0">
                <p class="text-sm font-extrabold text-slate-900 break-words">${esc(isSub ? item.sub.title : item.task.title)}</p>
                <p class="text-[11px] text-slate-500 mt-0.5">
                  ${isSub ? `${esc(item.task.title)} ・ ` : ''}${esc(who)}${item.doneAt ? `（${esc(formatShortDate(item.doneAt))}）` : ''}
                </p>
              </div>
              ${renderSubmissionBoxHTML(target, true)}
              <div class="flex items-center gap-2 pt-0.5">
                <button type="button" ${dataAttrs}
                  class="pv-verify-btn flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm">
                  ✓ 確認・承認
                </button>
                <button type="button" ${dataAttrs}
                  class="pv-comment-btn px-3 py-2 rounded-xl bg-white hover:bg-amber-50 border border-slate-200 text-slate-700 text-xs font-extrabold">
                  💬 コメント付
                </button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `, root => {
    root.querySelectorAll('.pv-verify-btn').forEach(btn => btn.addEventListener('click', async () => {
      const taskId = btn.dataset.verifyTask;
      const subId = btn.dataset.verifySub || '';
      const raw = (db.adminTasks || []).find(x => x.id === taskId);
      const t = normalizeAdminTask(raw);
      if (!t) return;
      const sub = subId ? t.subtasks.find(s => s.id === subId) : null;
      btn.disabled = true;
      btn.textContent = '処理中...';
      try {
        await verifyAdminTaskTarget(t, sub, null);
        renderView();
        showToast(`👀「${sub ? sub.title : t.title}」を確認・承認しました`, 'success');
        openAdminTaskPendingVerifyModal();
      } catch (err) {
        btn.disabled = false;
        btn.textContent = '✓ 確認・承認';
        showToast(`確認エラー：${err?.message || err}`, 'error');
      }
    }));
    root.querySelectorAll('.pv-comment-btn').forEach(btn => btn.addEventListener('click', () => {
      const taskId = btn.dataset.verifyTask;
      const subId = btn.dataset.verifySub || '';
      const raw = (db.adminTasks || []).find(x => x.id === taskId);
      const t = normalizeAdminTask(raw);
      if (!t) return;
      const sub = subId ? t.subtasks.find(s => s.id === subId) : null;
      openAdminTaskVerifyModal(t, sub);
    }));
  }, { wide: true });
}

function openAdminTaskSeasonalModal() {
  if (!canManageAdminTasks()) return;
  const all = (db.adminTasks || []).map(normalizeAdminTask).filter(Boolean);
  const suggestions = getLastYearSeasonalSuggestions(all);
  if (!suggestions.length) {
    closeModal();
    return;
  }
  const curFY = getCurrentFiscalYear();
  openModal(`
    <div class="space-y-3">
      <div class="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
        <div>
          <h2 class="text-sm font-extrabold text-slate-900">🗓️ 昨年度同時期のタスク候補（${suggestions.length}件）</h2>
          <p class="text-[11px] text-slate-500 mt-0.5">${esc(curFY - 1)}年度の同時期タスクを今年度へ複製できます</p>
        </div>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
      </div>
      <div class="space-y-2">
        ${suggestions.map(st => `
          <div class="flex items-center justify-between gap-2.5 p-3 rounded-2xl bg-slate-50 border border-slate-200">
            <div class="min-w-0 flex-1">
              <p class="text-sm font-bold text-slate-900 break-words">${esc(st.title)}</p>
              <p class="text-[11px] text-slate-500 mt-0.5">
                ${[st.category, st.due_date ? `昨年 ${formatShortDate(st.due_date)}` : '', st.subtasks.length ? `子${st.subtasks.length}件` : ''].filter(Boolean).map(esc).join(' ・ ')}
              </p>
            </div>
            <button type="button" data-sm-clone="${esc(st.id)}"
              class="sm-clone-btn px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shrink-0">
              複製
            </button>
          </div>
        `).join('')}
      </div>
      ${suggestions.length > 1 ? `
        <button type="button" id="sm-clone-all"
          class="w-full py-2.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-navy-950 text-xs font-extrabold shadow-sm">
          📦 すべて今年度へまとめて複製（${suggestions.length}件）
        </button>
      ` : ''}
    </div>
  `, root => {
    root.querySelectorAll('.sm-clone-btn').forEach(btn => btn.addEventListener('click', () => {
      const raw = (db.adminTasks || []).find(x => x.id === btn.dataset.smClone);
      if (raw) openAdminTaskEditorModal(raw, { isClone: true });
    }));
    root.querySelector('#sm-clone-all')?.addEventListener('click', async e => {
      if (!sb) { showToast('データベース未接続です', 'error'); return; }
      const btn = e.currentTarget;
      const okClone = await openConfirmDialog({
        title: '昨年度同時期タスクの一括複製',
        message: `昨年度同時期の候補 ${suggestions.length}件 を ${curFY}年度へ一括複製しますか？（担当・期限・完了状態はリセットされます）`,
        confirmLabel: '一括複製する',
        cancelLabel: 'キャンセル',
        tone: 'primary',
        stackButtons: true
      });
      if (!okClone) return;
      btn.disabled = true;
      btn.textContent = '複製中...';
      try {
        const nowIso = new Date().toISOString();
        const isAdvUser = typeof isAdvisor === 'function' && isAdvisor();
        const rows = suggestions.map(t => ({
          id: genId('atask'),
          title: t.title,
          description: t.description,
          category: t.category,
          event_id: null,
          event_ids: [],
          template_key: t.template_key || null,
          fiscal_year: curFY,
          due_date: null,
          priority: t.priority,
          assignee_ids: [],
          subtasks: t.subtasks.map(s => ({
            id: genId('sub'),
            title: s.title,
            description: s.description || '',
            due_date: '',
            offset_days: (s.offset_days !== undefined && s.offset_days !== null && s.offset_days !== '' && Number.isFinite(Number(s.offset_days))) ? Math.trunc(Number(s.offset_days)) : null,
            done: false,
            assignee_ids: [],
            assignee_id: '',
            require_submission: Boolean(s.require_submission),
            submission_prompt: s.submission_prompt || '',
            advisor_only: isAdvUser ? Boolean(s.advisor_only) : false,
            ...preserveExtendedSubtaskFields(s, { isClone: true, isAdvUser }),
            action_type: s.action_type === 'day_schedule' ? 'day_schedule' : '',
            schedule_target_type: ['event', 'plan'].includes(s.schedule_target_type) ? s.schedule_target_type : '',
            schedule_target_date: '',
            schedule_target_event_id: ''
          })),
          require_submission: Boolean(t.require_submission),
          submission_prompt: t.submission_prompt || '',
          submission_note: '',
          submission_url: '',
          verified_by: null,
          verified_at: null,
          advisor_comment: '',
          advisor_only: isAdvUser ? Boolean(t.advisor_only) : false,
          status: 'open',
          completed_by: null,
          completed_at: null,
          created_by: currentUser?.id || null,
          created_at: nowIso,
          updated_at: nowIso
        }));
        if (typeof markLocalWrite === 'function') markLocalWrite();
        const { data, error } = await sb.from('admin_tasks').insert(rows).select();
        if (error) throw error;
        (data || rows).forEach(r => {
          db.adminTasks = upsertByIdInArray(db.adminTasks, r, 'id', true);
        });
        closeModal();
        renderView();
        showToast(`📦 昨年度同時期のタスク ${rows.length}件 を ${curFY}年度へ複製しました`, 'success');
      } catch (err) {
        btn.disabled = false;
        btn.textContent = `📦 すべて今年度へまとめて複製（${suggestions.length}件）`;
        showToast(`一括複製エラー：${err?.message || err}`, 'error');
      }
    });
  });
}

function openAdminTaskDetailModal(taskId, subId = '', { isPastMode = false } = {}) {
  const raw = (db.adminTasks || []).find(x => x && x.id === taskId);
  const t = normalizeAdminTask(raw);
  if (!t) return;
  const st = subId ? t.subtasks.find(s => s.id === subId) : null;
  const isSub = Boolean(st);
  const targetObj = isSub ? st : t;
  const myUid = currentUser?.id || '';
  const canManage = canManageAdminTasks();
  const canToggle = isSub ? canToggleAdminSubtask(t, st, myUid) : canToggleAdminTask(t);
  const isDone = isSub ? Boolean(st.done) : (t.status === 'done' || t.status === 'archived');
  const isAdvUser = typeof isAdvisor === 'function' && isAdvisor();
  const parentAdvOnly = Boolean(t.advisor_only);
  const targetAdvOnly = isSub ? Boolean(st.advisor_only) : parentAdvOnly;
  const effectiveAdvOnly = Boolean(parentAdvOnly || targetAdvOnly);
  const title = isSub ? st.title : t.title;
  const dueDate = isSub ? (st.due_date || t.due_date || '') : (t.due_date || '');
  const dueMeta = formatSimpleDueMeta(dueDate, isDone);
  const asgIds = isSub ? getSubtaskAssigneeIds(st) : (t.assignee_ids || []);
  const asgNames = asgIds.length ? asgIds.map(id => resolveMemberDisplayName(id, '部員')).join('、') : '未割当';
  const evName = getTaskEventsLabel(t);
  const rawNote = isSub ? cleanSubtaskNoteForDisplay(st.description, asgIds.length > 0) : String(t.description || '').trim();
  const reqSub = isSub ? Boolean(st.require_submission) : Boolean(t.require_submission);
  const subPrompt = isSub ? String(st.submission_prompt || '').trim() : String(t.submission_prompt || '').trim();
  const dsMeta = !isPastMode ? getDayScheduleButtonMetaForTaskItem(t, isSub ? st : null) : { show: false };
  const comments = Array.isArray(t.comments) ? t.comments : [];
  const doneBy = isSub ? st.done_by : t.completed_by;
  const doneAt = isSub ? st.done_at : t.completed_at;
  const linkedTrial = getLinkedClubTrialPackForTask(t);
  const trialPrintSum = (linkedTrial && typeof computeClubTrialPrintSummary === 'function')
    ? computeClubTrialPrintSummary(linkedTrial.pack?.variable_fields || {})
    : null;
  const stChecklist = (isSub && Array.isArray(st.checklist)) ? st.checklist : [];
  const stChecklistDone = stChecklist.filter(c => c.done).length;
  const stCrKeywords = (isSub && isAdvUser && st.advisor_only && Array.isArray(st.classroom_keywords)) ? st.classroom_keywords : [];
  const docStatusLabelsMap = (isSub && st.doc_status_mode === 'pr_workflow')
    ? (window.ADMIN_TASK_PR_WORKFLOW_STATUS_LABELS || {})
    : (window.ADMIN_TASK_DOC_STATUS_LABELS || {});

  openModal(`
    <div class="space-y-4">
      <div class="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-100">
        <div class="min-w-0 flex-1 space-y-1">
          ${isSub ? `<p class="text-xs font-bold text-slate-500 break-words">${esc(t.title)}</p>` : ''}
          <h2 class="text-base font-extrabold leading-snug break-words ${isDone ? 'line-through text-slate-400' : 'text-slate-900'}">${esc(title)}</h2>
        </div>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
      </div>

      <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1.5 text-xs">
        <div class="flex items-center justify-between gap-2">
          <span class="text-slate-500 font-bold shrink-0">期限</span>
          <span class="${dueMeta.cls}">${esc(dueMeta.text)}</span>
        </div>
        <div class="flex items-start justify-between gap-2">
          <span class="text-slate-500 font-bold shrink-0">担当</span>
          <span class="text-slate-800 font-bold text-right break-words">${esc(asgNames)}${(isSub && st.recommended_role_label) ? ` <span class="block text-[10px] text-violet-700 font-extrabold">推奨：${esc(st.recommended_role_label)}</span>` : ''}</span>
        </div>
        ${evName || t.category ? `
          <div class="flex items-start justify-between gap-2">
            <span class="text-slate-500 font-bold shrink-0">${evName ? '本番' : 'カテゴリ'}</span>
            <span class="text-slate-700 font-bold text-right break-words">${esc(evName || t.category)}</span>
          </div>
        ` : ''}
        ${t.priority === 'high' && !isDone ? `
          <div class="flex items-center justify-between gap-2">
            <span class="text-slate-500 font-bold">優先度</span>
            <span class="text-rose-600 font-extrabold">急ぎ</span>
          </div>
        ` : ''}
        ${reqSub ? `
          <div class="flex items-center justify-between gap-2">
            <span class="text-slate-500 font-bold">提出</span>
            <span class="text-sky-800 font-extrabold">提出・報告必須</span>
          </div>
        ` : ''}
        ${isAdvUser ? `
          <div class="flex items-center justify-between gap-2">
            <span class="text-slate-500 font-bold shrink-0">公開範囲</span>
            <span class="${effectiveAdvOnly ? 'text-rose-700 font-extrabold' : 'text-slate-700 font-bold'}">
              ${parentAdvOnly
                ? (isSub ? '🔒 顧問のみ（親タスク設定）' : '🔒 顧問のみ表示')
                : (targetAdvOnly ? '🔒 顧問のみ表示（このサブタスク）' : '👥 部員にも公開中')}
            </span>
          </div>
        ` : ''}
        ${isDone && doneAt ? `
          <div class="flex items-center justify-between gap-2">
            <span class="text-slate-500 font-bold">完了</span>
            <span class="text-emerald-700 font-bold">${esc(doneBy ? resolveMemberDisplayName(doneBy, '部員') : 'メンバー')}（${esc(formatShortDate(doneAt))}）</span>
          </div>
        ` : ''}
      </div>

      ${rawNote ? `
        <div class="space-y-1">
          <p class="text-[11px] font-extrabold text-slate-500">詳細・メモ</p>
          <p class="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap break-words">${esc(rawNote)}</p>
        </div>
      ` : ''}

      ${!isDone && subPrompt ? `
        <div class="p-3 rounded-2xl bg-sky-50 border border-sky-200 text-xs text-sky-900 font-bold whitespace-pre-wrap break-words">
          提出案内：${esc(subPrompt)}
        </div>
      ` : ''}

      ${renderSubmissionBoxHTML(targetObj, false)}
      ${renderVerificationBarHTML(t, isSub ? st : null)}

      ${trialPrintSum ? `
        <div class="p-3 rounded-2xl bg-indigo-50 border border-indigo-200 flex items-center justify-between gap-2 flex-wrap">
          <div class="text-xs font-extrabold text-indigo-950">
            🖨️ 必要印刷部数：計 ${trialPrintSum.requiredCopies} 部
            <span class="block text-[10px] font-bold text-indigo-800">中学生 ${trialPrintSum.students} ＋ 保護者 ${trialPrintSum.parents} ＋ 予備 ${trialPrintSum.spare}${linkedTrial.pack?.variable_fields?.venue_note ? ` ／ 教室: ${esc(linkedTrial.pack.variable_fields.venue_note)}` : ''}</span>
          </div>
          <button type="button" id="atd-open-trial-pack-btn" class="min-h-[36px] px-2.5 py-1 rounded-xl bg-white border border-indigo-300 text-indigo-900 text-[11px] font-extrabold shrink-0">
            📣 サマリーを見る
          </button>
        </div>
      ` : ''}

      ${(isSub && st.completion_criteria) ? `
        <div class="p-3 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-1">
          <p class="text-[11px] font-extrabold text-emerald-950">✅ 完了条件</p>
          <p class="text-xs text-emerald-950 leading-relaxed whitespace-pre-wrap break-words">${esc(st.completion_criteria)}</p>
        </div>
      ` : ''}

      ${(isSub && st.attachment_location) ? `
        <div class="p-3 rounded-2xl bg-sky-50/70 border border-sky-200 space-y-1.5">
          <p class="text-[11px] font-extrabold text-sky-950">📁 添付ファイル・データの置き場所</p>
          <p class="text-xs text-sky-950 leading-relaxed whitespace-pre-wrap break-words">${esc(st.attachment_location)}</p>
          ${(st.attachment_target && st.attachment_target !== 'task_memo' && getAdminTaskEventIds(t).length > 0) ? `
            <button type="button" id="atd-jump-attach-target" data-attach-target="${esc(st.attachment_target)}"
              class="min-h-[38px] px-3 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold">
              ${st.attachment_target === 'event_ops' ? '📋 大会運用パックを開く ›' : '🏆 大会記録の該当欄へ移動 ›'}
            </button>
          ` : ''}
        </div>
      ` : ''}

      ${stChecklist.length ? `
        <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
          <div class="flex items-center justify-between gap-2">
            <p class="text-[11px] font-extrabold text-slate-800">☑️ 進行チェックリスト（${stChecklistDone}/${stChecklist.length}）</p>
          </div>
          <div class="space-y-1.5">
            ${stChecklist.map((chk, ci) => `
              <label class="flex items-start gap-2 p-2 rounded-xl bg-white border border-slate-200 text-xs font-bold ${chk.done ? 'text-slate-400 line-through' : 'text-slate-800'} cursor-pointer">
                <input type="checkbox" class="atd-checklist-chk mt-0.5 w-4 h-4 rounded text-emerald-600 shrink-0" data-chk-idx="${ci}" ${chk.done ? 'checked' : ''} ${(!canToggle || isPastMode) ? 'disabled' : ''}>
                <span class="break-words flex-1 min-w-0">${esc(chk.label)}</span>
              </label>
            `).join('')}
          </div>
        </div>
      ` : ''}

      ${stCrKeywords.length ? `
        <div class="p-3 rounded-2xl bg-rose-50/70 border border-rose-200 space-y-2">
          <p class="text-[11px] font-extrabold text-rose-950">🔎 Classroom検索キーワード（顧問専用・タップでコピー）</p>
          <div class="flex flex-wrap gap-1.5">
            ${stCrKeywords.map(kw => `
              <button type="button" class="atd-copy-cr-kw min-h-[36px] px-2.5 py-1 rounded-full bg-white hover:bg-rose-100 border border-rose-300 text-rose-900 text-[11px] font-extrabold" data-cr-kw="${esc(kw)}">
                📋 ${esc(kw)}
              </button>
            `).join('')}
          </div>
          <div class="flex items-center gap-1.5 pt-1">
            <input id="atd-ref-url-inp" type="url" ${(!canToggle || isPastMode) ? 'disabled' : ''} value="${esc(st.ref_url || '')}" placeholder="Classroom投稿URL / Driveリンクを保存"
              class="flex-1 min-w-0 px-2.5 py-2 rounded-xl bg-white border border-rose-200 text-xs font-bold disabled:opacity-60">
            <button type="button" id="atd-ref-url-save" ${(!canToggle || isPastMode) ? 'disabled' : ''} class="min-h-[38px] px-3 py-1 rounded-xl bg-rose-700 hover:bg-rose-800 disabled:opacity-50 text-white text-[11px] font-extrabold shrink-0">保存</button>
          </div>
        </div>
      ` : ''}

      ${(isSub && (st.phase_label || st.due_time || st.submit_method || st.doc_status || st.doc_status_mode || st.ref_url)) ? `
        <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
          <div class="flex items-center gap-1.5 flex-wrap">
            ${st.phase_label ? `<span class="px-2 py-0.5 rounded-lg bg-indigo-100 text-indigo-900 text-[10px] font-extrabold">${esc(st.phase_label)}</span>` : ''}
            ${st.due_time ? `<span class="px-2 py-0.5 rounded-lg bg-white border border-slate-200 text-slate-700 text-[10px] font-extrabold">🕘 ${esc(st.due_time)}〜</span>` : ''}
            ${st.submit_method ? `<span class="px-2 py-0.5 rounded-lg bg-sky-100 text-sky-900 text-[10px] font-extrabold">${esc((window.ADMIN_TASK_SUBMIT_METHOD_LABELS || {})[st.submit_method] || st.submit_method)}</span>` : ''}
          </div>
          ${(st.submit_method || st.doc_status || st.doc_status_mode) ? `
            <div class="flex items-center gap-2 flex-wrap">
              <label for="atd-doc-status-sel" class="text-[11px] font-extrabold text-slate-600 shrink-0">${st.doc_status_mode === 'pr_workflow' ? '広報制作ステータス' : '提出物ステータス'}</label>
              <select id="atd-doc-status-sel" ${(!canToggle || isPastMode) ? 'disabled' : ''}
                class="min-h-[44px] sm:min-h-[32px] max-w-full px-2.5 py-1 rounded-xl bg-white border border-slate-300 text-xs font-extrabold text-slate-800">
                <option value="" ${!st.doc_status ? 'selected' : ''}>未設定</option>
                <option value="not_started" ${st.doc_status === 'not_started' ? 'selected' : ''}>${esc(docStatusLabelsMap.not_started || '未着手')}</option>
                <option value="in_progress" ${st.doc_status === 'in_progress' ? 'selected' : ''}>${esc(docStatusLabelsMap.in_progress || '作成・準備中')}</option>
                <option value="reviewed" ${st.doc_status === 'reviewed' ? 'selected' : ''}>${esc(docStatusLabelsMap.reviewed || '確認済')}</option>
                <option value="submitted" ${st.doc_status === 'submitted' ? 'selected' : ''}>${esc(docStatusLabelsMap.submitted || '提出・送付完了')}</option>
              </select>
            </div>
          ` : ''}
          ${(typeof safeHttpUrl === 'function' && safeHttpUrl(st.ref_url)) ? `
            <a href="${esc(safeHttpUrl(st.ref_url))}" target="_blank" rel="noopener noreferrer"
              class="inline-flex items-center gap-1 text-[11px] font-extrabold text-indigo-700 underline break-all">
              ↗ 関連URL・フォーム控えを開く
            </a>
          ` : ''}
        </div>
      ` : ''}

      ${(isSub && isAdvUser && st.accounting_meta) ? `
        <div class="p-3 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-2 text-xs">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <span class="font-extrabold text-emerald-950">💴 会計連動メタ（顧問専用）</span>
            <span class="px-2 py-0.5 rounded bg-white border border-emerald-200 text-[10px] font-extrabold text-emerald-900">
              ${esc((window.ADMIN_TASK_PAYEE_TYPE_LABELS || {})[st.accounting_meta.payee_type] || st.accounting_meta.payee_type)}
            </span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label class="block text-[10px] font-bold text-emerald-900 mb-0.5">予定金額（円）</label>
              <input id="atd-acc-amount" type="number" min="0" value="${st.accounting_meta.expected_amount !== null ? st.accounting_meta.expected_amount : ''}"
                class="w-full min-h-[44px] sm:min-h-[34px] px-2.5 py-1 rounded-xl bg-white border border-emerald-300 text-xs font-extrabold">
            </div>
            <div class="flex flex-col justify-center gap-1.5 text-[11px] font-bold text-emerald-950">
              <label class="inline-flex items-center gap-1.5"><input id="atd-acc-paid" type="checkbox" ${st.accounting_meta.paid ? 'checked' : ''} class="rounded text-emerald-600"><span>振込・精算完了</span></label>
              <label class="inline-flex items-center gap-1.5"><input id="atd-acc-refund-done" type="checkbox" ${st.accounting_meta.refund_done ? 'checked' : ''} class="rounded text-rose-600"><span>返金確認済${st.accounting_meta.refund_check ? '（要確認）' : ''}</span></label>
            </div>
          </div>
          ${st.accounting_meta.memo ? `<p class="text-[10px] text-emerald-900">${esc(st.accounting_meta.memo)}</p>` : ''}
          <div class="flex items-center gap-2 flex-wrap">
            <button type="button" id="atd-acc-save-btn" class="min-h-[44px] sm:min-h-[32px] px-3 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold">💾 会計メタ保存</button>
            <button type="button" id="atd-acc-jump-btn" class="min-h-[44px] sm:min-h-[32px] px-3 py-1 rounded-xl bg-white border border-emerald-300 text-emerald-900 text-[11px] font-extrabold">会計管理を開く ›</button>
          </div>
        </div>
      ` : ''}

      <div class="space-y-2 pt-1">
        ${(() => {
          const advLink = isSub ? resolveAdvisorAutoTaskJumpLink(st, t) : null;
          return advLink ? `
            <button type="button" id="atd-adv-link-btn"
              class="w-full py-2.5 px-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm">
              ${esc(advLink.label)} ›
            </button>
          ` : '';
        })()}
        ${dsMeta.show ? `
          <button type="button" id="atd-daybuilder-btn"
            class="w-full py-2.5 px-3 rounded-2xl ${dsMeta.isCreated ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-300' : 'bg-amber-400 hover:bg-amber-300 text-navy-950'} text-xs font-extrabold shadow-sm">
            ${esc(dsMeta.label)}${dsMeta.badgeText ? `（${esc(dsMeta.badgeText)}）` : ''}
          </button>
        ` : ''}
        ${canToggle && !isPastMode ? `
          <div class="flex items-center gap-2">
            <button type="button" id="atd-toggle-btn"
              class="flex-1 py-2.5 px-3 rounded-2xl ${isDone ? 'bg-slate-100 hover:bg-slate-200 text-slate-700' : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm'} text-xs font-extrabold">
              ${isDone ? '↩️ 未完了に戻す' : (reqSub ? '📨 提出して完了にする' : '✓ 完了にする')}
            </button>
            ${(!reqSub || isDone) ? `
              <button type="button" id="atd-submit-btn"
                class="px-3.5 py-2.5 rounded-2xl bg-slate-100 hover:bg-indigo-50 text-slate-700 text-xs font-extrabold shrink-0">
                ${isDone ? ((targetObj.submission_note || targetObj.submission_url) ? '提出編集' : '報告追記') : '📝 報告'}
              </button>
            ` : ''}
          </div>
        ` : ''}
        ${isAdvUser && !isPastMode ? `
          <div class="pt-1 border-t border-slate-100 space-y-1">
            <button type="button" id="atd-advisor-only-btn"
              class="w-full py-2 px-3 rounded-xl border text-xs font-extrabold transition ${targetAdvOnly ? 'bg-slate-800 hover:bg-slate-900 text-white border-slate-800' : 'bg-rose-50 hover:bg-rose-100 text-rose-800 border-rose-200'}">
              ${targetAdvOnly
                ? `🔓 ${isSub ? 'このサブタスクを' : ''}部員にも公開する（顧問のみ解除）`
                : `🔒 ${isSub ? 'このサブタスクを' : ''}顧問のみ表示にする`}
            </button>
            ${!isSub && !parentAdvOnly && t.subtasks.length > 0 ? `
              <button type="button" id="atd-sub-adv-bulk-btn"
                class="w-full py-2 px-3 rounded-xl bg-slate-50 hover:bg-rose-50 border border-slate-200 text-slate-800 text-xs font-extrabold transition">
                🔒 サブタスクの顧問のみを一括仕分け（${t.subtasks.filter(s => Boolean(s.advisor_only)).length}/${t.subtasks.length}件）
              </button>
            ` : ''}
            ${isSub && parentAdvOnly ? '<p class="text-[10px] font-bold text-rose-700 text-center">※ 親タスク自体が「🔒 顧問のみ」のため、部員には表示されません</p>' : ''}
          </div>
        ` : ''}
        ${canManage ? `
          <div class="space-y-2 pt-2 border-t border-slate-100">
            ${!isPastMode && t.status === 'open' ? `
              <button type="button" id="atd-tpl-merge-btn"
                class="w-full min-h-[40px] py-2 px-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-xs font-extrabold">
                🧩 テンプレ照合・不足項目を追加（既存期限保持）
              </button>
              ${!isSub ? `
                <button type="button" id="atd-merge-other-btn"
                  class="w-full min-h-[40px] py-2 px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-xs font-extrabold">
                  🔀 別タスクをここへ統合（そっくり引継ぎ）
                </button>
              ` : ''}
            ` : ''}
            <div class="flex items-center gap-2">
              ${!isPastMode ? `
                <button type="button" id="atd-edit-btn"
                  class="flex-1 min-h-[44px] py-2 rounded-xl bg-slate-100 hover:bg-indigo-50 text-slate-700 text-xs font-extrabold">
                  ✏️ 編集${isSub ? '（親タスク）' : ''}
                </button>
              ` : ''}
              <button type="button" id="atd-clone-btn"
                class="flex-1 min-h-[44px] py-2 rounded-xl ${isPastMode ? 'bg-indigo-600 hover:bg-indigo-700 text-white' : 'bg-slate-100 hover:bg-amber-50 text-slate-700'} text-xs font-extrabold">
                📋 ${isPastMode ? '今年度へ複製' : '複製'}
              </button>
            </div>
            <div class="pt-2 border-t border-slate-100 flex justify-end">
              <button type="button" id="atd-del-btn"
                class="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-extrabold">
                🗑️ この事務タスクを削除
              </button>
            </div>
          </div>
        ` : ''}
      </div>

      <div class="pt-3 border-t border-slate-100 space-y-2">
        <p class="text-xs font-extrabold text-slate-700">💬 コメント（${comments.length}）</p>
        ${comments.length ? `
          <div class="space-y-1.5">
            ${comments.map(c => {
              const name = c.author_id ? resolveMemberDisplayName(c.author_id, c.author_name || '部員') : (c.author_name || '部員');
              const isMe = c.author_id && c.author_id === currentUser?.id;
              return `
                <div class="p-2.5 rounded-xl ${isMe ? 'bg-indigo-50/70 border-indigo-200/80' : 'bg-slate-50 border-slate-200/80'} border space-y-0.5">
                  <div class="flex items-center justify-between gap-2 text-[10px]">
                    <span class="font-extrabold ${isMe ? 'text-indigo-900' : 'text-slate-700'}">${esc(name)}</span>
                    <span class="text-slate-400">${c.created_at ? esc(formatShortDate(c.created_at)) : ''}</span>
                  </div>
                  <p class="text-xs text-slate-800 whitespace-pre-wrap break-words leading-relaxed">${esc(c.body)}</p>
                </div>
              `;
            }).join('')}
          </div>
        ` : '<p class="text-xs text-slate-400">まだコメントはありません</p>'}
        ${(typeof isActiveMemberProfile !== 'function' || isActiveMemberProfile()) ? `
          ${(!t.advisor_only && ((isSub && Boolean(st?.advisor_only)) || ((typeof isAdvisor === 'function' && isAdvisor()) && Array.isArray(t.subtasks) && t.subtasks.some(s => s?.advisor_only)))) ? `
            <div class="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-[11px] font-bold text-amber-950 leading-relaxed">
              ⚠️ このコメント欄は親タスク全体（生徒を含む関係者）に公開・通知されます。顧問専用メモはサブタスク編集または顧問専用タスクへ記入してください。
            </div>
          ` : ''}
          <form id="atd-comment-form" class="flex flex-col sm:flex-row sm:items-end gap-2 pt-1">
            <textarea id="atd-comment-input" data-autogrow="1" rows="2" maxlength="1000" placeholder="コメントを入力..."
              class="w-full sm:flex-1 min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-400"></textarea>
            <button type="submit" id="atd-comment-send" class="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shrink-0">送信</button>
          </form>
        ` : ''}
      </div>
    </div>
  `, root => {
    const reopenDetail = () => openAdminTaskDetailModal(taskId, subId, { isPastMode });

    root.querySelector('#atd-adv-link-btn')?.addEventListener('click', () => {
      const advLink = isSub ? resolveAdvisorAutoTaskJumpLink(st, t) : null;
      if (!advLink) return;
      closeModal();
      openAdvisorAutoTaskLink(advLink);
    });

    root.querySelector('#atd-daybuilder-btn')?.addEventListener('click', () => {
      closeModal();
      launchDayScheduleFromAdminTask(t, isSub ? st : null);
    });

    root.querySelector('#atd-submit-btn')?.addEventListener('click', () => {
      openAdminTaskSubmitModal(t, isSub ? st : null);
    });

    root.querySelector('#atd-open-trial-pack-btn')?.addEventListener('click', () => {
      if (linkedTrial && typeof openEventOpsPackModal === 'function') {
        openEventOpsPackModal(linkedTrial.eventId, 'trial');
      }
    });

    root.querySelector('#atd-jump-attach-target')?.addEventListener('click', e => {
      const targetKind = e.currentTarget.dataset.attachTarget || '';
      const evIds = getAdminTaskEventIds(t);
      const eid = evIds[0] || '';
      if (!eid) return;
      if (targetKind === 'event_ops' && typeof openEventOpsPackModal === 'function') {
        openEventOpsPackModal(eid, 'vars');
        return;
      }
      closeModal(true);
      ui.selectedEventId = eid;
      ui.showPastEvents = true;
      ui.expandedEventIds = ui.expandedEventIds || {};
      ui.expandedEventIds[eid] = true;
      ui.openEventRecordIds = ui.openEventRecordIds || {};
      ui.openEventRecordIds[eid] = true;
      ui.tab = 'events';
      renderView();
      requestAnimationFrame(() => {
        const card = document.querySelector(`[data-event-card="${CSS.escape(eid)}"]`);
        if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });

    root.querySelectorAll('.atd-checklist-chk').forEach(chk => chk.addEventListener('change', async () => {
      if (!isSub) return;
      const idx = Number(chk.dataset.chkIdx);
      const nextList = stChecklist.map((c, ci) => ci === idx ? { ...c, done: chk.checked } : c);
      try {
        await updateAdminSubtaskAtomic(t.id, st.id, { checklist: nextList });
        renderView();
        reopenDetail();
      } catch (err) {
        chk.checked = !chk.checked;
        showToast(`チェック保存エラー：${err?.message || err}`, 'error');
      }
    }));

    root.querySelectorAll('.atd-copy-cr-kw').forEach(btn => btn.addEventListener('click', async () => {
      const kw = btn.dataset.crKw || '';
      if (!kw) return;
      try {
        await navigator.clipboard.writeText(kw);
        showToast(`「${kw}」をコピーしました`, 'success');
      } catch (_) {
        showToast('コピーに失敗しました', 'error');
      }
    }));

    root.querySelector('#atd-ref-url-save')?.addEventListener('click', async () => {
      if (!isSub) return;
      const val = String(root.querySelector('#atd-ref-url-inp')?.value || '').trim();
      if (val && !sanitizeExternalUrl(val)) {
        showToast('URLは https:// または http:// で入力してください', 'warn');
        return;
      }
      try {
        await updateAdminSubtaskAtomic(t.id, st.id, { ref_url: val });
        renderView();
        showToast('🔗 リンクを保存しました', 'success');
        reopenDetail();
      } catch (err) {
        showToast(`リンク保存エラー：${err?.message || err}`, 'error');
      }
    });

    root.querySelector('#atd-doc-status-sel')?.addEventListener('change', async e => {
      if (!isSub) return;
      const nextStatus = e.target.value;
      try {
        await updateAdminSubtaskAtomic(t.id, st.id, { doc_status: nextStatus });
        renderView();
        showToast('提出物ステータスを更新しました', 'success');
      } catch (err) {
        showToast(`更新エラー：${err?.message || err}`, 'error');
      }
    });

    root.querySelector('#atd-acc-save-btn')?.addEventListener('click', async () => {
      if (!isSub || !isAdvUser || !st.accounting_meta) return;
      const amtRaw = root.querySelector('#atd-acc-amount')?.value ?? '';
      const amtVal = amtRaw === '' ? null : Math.max(0, Math.trunc(Number(amtRaw) || 0));
      const nextMeta = {
        ...st.accounting_meta,
        expected_amount: amtVal,
        paid: Boolean(root.querySelector('#atd-acc-paid')?.checked),
        refund_done: Boolean(root.querySelector('#atd-acc-refund-done')?.checked)
      };
      try {
        await updateAdminSubtaskAtomic(t.id, st.id, { accounting_meta: nextMeta });
        renderView();
        showToast('💴 会計連動メタを保存しました', 'success');
      } catch (err) {
        showToast(`保存エラー：${err?.message || err}`, 'error');
      }
    });

    root.querySelector('#atd-acc-jump-btn')?.addEventListener('click', () => {
      closeModal();
      ui.tab = 'accounting';
      renderView();
    });

    root.querySelector('#atd-sub-adv-bulk-btn')?.addEventListener('click', () => {
      openAdminTaskAdvisorVisibilityModal(t.id);
    });

    root.querySelector('#atd-advisor-only-btn')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      const nextAdvOnly = !targetAdvOnly;
      btn.disabled = true;
      btn.textContent = '更新中...';
      try {
        await setAdminTaskAdvisorOnly(t.id, isSub ? st.id : '', nextAdvOnly);
        renderView();
        showToast(
          nextAdvOnly
            ? `🔒「${title}」を顧問のみ表示にしました`
            : `🔓「${title}」を部員にも公開しました`,
          'success'
        );
        reopenDetail();
      } catch (err) {
        btn.disabled = false;
        btn.textContent = targetAdvOnly ? '🔓 部員にも公開する' : '🔒 顧問のみ表示にする';
        showToast(`公開範囲の更新エラー：${err?.message || err}`, 'error');
      }
    });

    root.querySelector('#atd-toggle-btn')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      if (!isDone && reqSub) {
        if (!isSub && !(typeof isAdvisor === 'function' && isAdvisor()) && t.has_undone_advisor_subtasks) {
          showToast('顧問専用の事務手続きが残っているため、親タスクの最終完了は顧問が行います', 'info');
          return;
        }
        openAdminTaskSubmitModal(t, isSub ? st : null);
        return;
      }
      if (!isSub && t.status === 'open' && !(typeof isAdvisor === 'function' && isAdvisor()) && t.has_undone_advisor_subtasks) {
        showToast('顧問専用の事務手続きが残っているため、親タスクの最終完了は顧問が行います', 'info');
        return;
      }
      btn.disabled = true;
      btn.textContent = '更新中...';
      try {
        if (isSub) {
          const nextDone = !st.done;
          await updateAdminSubtaskAtomic(t.id, st.id, {
            done: nextDone,
            done_by: nextDone ? (currentUser?.id || '') : '',
            done_at: nextDone ? new Date().toISOString() : null,
            verified_by: nextDone ? st.verified_by : '',
            verified_at: nextDone ? st.verified_at : null,
            advisor_comment: nextDone ? st.advisor_comment : ''
          });
          if (nextDone && ui.dismissedParentDonePrompt) delete ui.dismissedParentDonePrompt[t.id];
          renderView();
          reopenDetail();
        } else {
          const nextDone = t.status === 'open';
          const savedTask = await updateAdminTaskStatusAtomic(t.id, {
            status: nextDone ? 'done' : 'open',
            completed_by: nextDone ? (currentUser?.id || null) : null,
            completed_at: nextDone ? new Date().toISOString() : null,
            verified_by: nextDone ? t.verified_by : null,
            verified_at: nextDone ? t.verified_at : null,
            advisor_comment: nextDone ? t.advisor_comment : ''
          });
          let museRes = null;
          if (nextDone) museRes = await requestMuseTemplateUpdateForCompletedTask(savedTask);
          closeModal();
          renderView();
          showToast(
            nextDone
              ? (museRes?.ok
                  ? `🤖「${t.title}」を終了し、Museへテンプレ${museRes.templateLabel ? `（${museRes.templateLabel}）` : ''}の更新を依頼しました！`
                  : `✅「${t.title}」を完了にしました`)
              : `↩️「${t.title}」を進行中に戻しました`,
            'success'
          );
        }
      } catch (err) {
        btn.disabled = false;
        btn.textContent = isDone ? '↩️ 未完了に戻す' : '✓ 完了にする';
        showToast(`更新エラー：${err?.message || err}`, 'error');
      }
    });

    root.querySelectorAll('.atask-verify-btn').forEach(btn => btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        await verifyAdminTaskTarget(t, isSub ? st : null, null);
        renderView();
        showToast(`👀「${title}」を確認・承認しました`, 'success');
        reopenDetail();
      } catch (err) {
        btn.disabled = false;
        showToast(`確認エラー：${err?.message || err}`, 'error');
      }
    }));

    root.querySelectorAll('.atask-verify-comment-btn').forEach(btn => btn.addEventListener('click', () => {
      openAdminTaskVerifyModal(t, isSub ? st : null);
    }));

    root.querySelectorAll('.atask-unverify-btn').forEach(btn => btn.addEventListener('click', async () => {
      const okUnv = await openConfirmDialog({
        title: '確認・承認の取り消し',
        message: '顧問の確認・承認を取り消しますか？',
        confirmLabel: '取り消す',
        cancelLabel: 'キャンセル',
        tone: 'danger',
        stackButtons: true
      });
      if (!okUnv) return;
      btn.disabled = true;
      try {
        await unverifyAdminTaskTarget(t, isSub ? st : null);
        renderView();
        showToast('↩️ 確認・承認を取り消しました', 'success');
        reopenDetail();
      } catch (err) {
        btn.disabled = false;
        showToast(`取消エラー：${err?.message || err}`, 'error');
      }
    }));

    root.querySelector('#atd-tpl-merge-btn')?.addEventListener('click', () => {
      const evIds = getAdminTaskEventIds(t);
      const inferredKey = t.template_key
        || (typeof inferAdminTaskTemplateKey === 'function'
            ? inferAdminTaskTemplateKey(`${t.title || ''} ${t.category || ''}`, { includeAdvisorOnly: isAdvUser })
            : '');
      openAdminTaskTemplateModal({
        targetTaskId: t.id,
        templateKey: inferredKey,
        eventIds: evIds,
        eventId: evIds[0] || '',
        baseDate: t.due_date || ''
      });
    });

    root.querySelector('#atd-merge-other-btn')?.addEventListener('click', () => {
      const rawTarget = (db.adminTasks || []).find(x => x && x.id === t.id) || t;
      openMergeAdminTaskModal(rawTarget);
    });
    root.querySelector('#atd-edit-btn')?.addEventListener('click', () => {
      openAdminTaskEditorModal(raw, { isClone: false });
    });
    root.querySelector('#atd-clone-btn')?.addEventListener('click', () => {
      openAdminTaskEditorModal(raw, { isClone: true });
    });
    root.querySelector('#atd-del-btn')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      if (btn.disabled) return;
      const ok = await openConfirmDialog({
        title: '事務タスクの削除',
        message: `事務タスク「${t.title}」を削除しますか？（元に戻せません）`,
        confirmLabel: '🗑️ 削除する',
        cancelLabel: 'キャンセル',
        tone: 'danger',
        stackButtons: true
      });
      if (!ok) return;
      btn.disabled = true;
      try {
        await deleteAdminTaskRow(t.id);
        closeModal();
        renderView();
        showToast('🗑️ 事務タスクを削除しました', 'success');
      } catch (err) {
        if (btn.isConnected) btn.disabled = false;
        showToast(`削除エラー：${err?.message || err}`, 'error');
      }
    });

    root.querySelector('#atd-comment-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const inp = root.querySelector('#atd-comment-input');
      const btn = root.querySelector('#atd-comment-send');
      const text = String(inp?.value || '').trim();
      if (!text) {
        showToast('コメントを入力してください', 'warn');
        return;
      }
      if (btn) { btn.disabled = true; btn.textContent = '送信中…'; }
      try {
        await addAdminTaskComment(t.id, text);
        renderView();
        showToast('💬 コメントを送信しました', 'success');
        reopenDetail();
      } catch (err) {
        if (btn) { btn.disabled = false; btn.textContent = '送信'; }
        showToast(`コメント送信エラー：${err?.message || err}`, 'error');
      }
    });
  });
}

function renderAdminTaskDateUnitCardHTML(unit, { isFirstForParent = false, isPastMode = false } = {}) {
  const t = unit.task;
  const st = unit.sub;
  const isSub = unit.kind === 'sub';
  const isParentFinish = unit.kind === 'parent_finish';
  const myUid = currentUser?.id || '';
  const canManage = canManageAdminTasks();

  if (isParentFinish) {
    const canToggle = canToggleAdminTask(t);
    return `
      <article ${isFirstForParent ? `data-atask-card="${esc(t.id)}"` : ''} class="px-3.5 py-3 rounded-2xl bg-emerald-50 border border-emerald-300 space-y-2">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="min-w-0 flex-1">
            <p class="text-sm font-extrabold text-emerald-950">🎉 全サブタスク完了：${esc(t.title)}</p>
            <p class="text-xs text-emerald-800 mt-0.5">全${t.subtasks.length}件完了。終了するとMuseへテンプレ更新を依頼します。</p>
          </div>
          ${canToggle ? `
            <button type="button" data-atask-toggle="${esc(t.id)}"
              class="atask-toggle-btn px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm shrink-0">
              終了＆Museへ依頼
            </button>
          ` : ''}
        </div>
      </article>
    `;
  }

  const isDone = Boolean(unit.isDone);
  const canToggle = isSub ? canToggleAdminSubtask(t, st, myUid) : canToggleAdminTask(t);
  const dueMeta = formatSimpleDueMeta(unit.dueDate, isDone);
  const asgIds = isSub ? getSubtaskAssigneeIds(st) : (t.assignee_ids || []);
  const isMine = myUid && (isSub ? isUserAssignedToSubtask(t, st, myUid) : isUserAssignedToAdminTask(t, myUid));
  const title = isSub ? st.title : t.title;
  const reqSub = isSub ? Boolean(st.require_submission) : Boolean(t.require_submission);
  const isAdvUser = typeof isAdvisor === 'function' && isAdvisor();
  const isAdvOnlyItem = isAdvUser && Boolean(t.advisor_only || (isSub && st?.advisor_only));
  const targetObj = isSub ? st : t;
  const commentCount = Array.isArray(t.comments) ? t.comments.length : 0;
  if (!(ui.openAdminTaskCommentIds instanceof Set)) ui.openAdminTaskCommentIds = new Set();
  const isCommentOpen = isFirstForParent && ui.openAdminTaskCommentIds.has(t.id);
  const evName = !isSub ? getTaskEventsLabel(t) : '';
  const contextLabel = isSub ? t.title : (evName || t.category || '');
  const preferredEvId = (ui.adminTaskEventFilter && ui.adminTaskEventFilter !== 'all') ? ui.adminTaskEventFilter : '';
  const linkedEvObj = isFirstForParent ? resolvePrimaryLinkedEventForTask(t, preferredEvId) : null;
  const linkedEvDate = String(linkedEvObj?.date || '').slice(0, 10);
  const expectedParentDue = linkedEvDate
    ? shiftDateISOByDays(linkedEvDate, Number.isInteger(t.due_offset_days) ? t.due_offset_days : 0)
    : '';
  const hasEventDateMismatch = isFirstForParent && !isDone && !isPastMode && Boolean(expectedParentDue) && Boolean(t.due_date) && String(t.due_date).slice(0, 10) !== expectedParentDue && canManage;

  const subPhaseBadge = (isSub && st?.phase_label)
    ? `<span class="px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-900 text-[10px] font-bold">${esc(st.phase_label)}</span>`
    : '';
  const subChecklistBadge = (isSub && Array.isArray(st?.checklist) && st.checklist.length > 0)
    ? `<span class="text-slate-600 font-bold">☑${st.checklist.filter(c => c.done).length}/${st.checklist.length}</span>`
    : '';
  const subDocStatusText = isSub ? getSubtaskDocStatusLabel(st) : '';
  const subDocStatusBadge = subDocStatusText
    ? `<span class="px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-900 text-[10px] font-bold">${esc(subDocStatusText)}</span>`
    : '';

  const statusTag = (() => {
    if (isDone && targetObj.verified_at) return '<span class="text-emerald-700 font-bold">確認済</span>';
    if (isDone && reqSub && !targetObj.verified_at) return '<span class="text-amber-700 font-bold">確認待ち</span>';
    if (!isDone && reqSub) return '<span class="text-sky-800 font-bold">要提出</span>';
    return '';
  })();

  const toggleAttrs = isSub
    ? `data-atask-sub-toggle="${esc(t.id)}" data-sub-id="${esc(st.id)}"`
    : `data-atask-toggle="${esc(t.id)}"`;
  const toggleBtnCls = isSub ? 'atask-sub-toggle-btn' : 'atask-toggle-btn';

  return `
    <article ${isFirstForParent ? `data-atask-card="${esc(t.id)}"` : ''}
      class="px-3 py-2.5 rounded-2xl ${isAdvOnlyItem ? 'bg-rose-50/40 border-rose-300' : 'bg-white'} border ${isDone ? 'border-slate-200 opacity-65' : (isAdvOnlyItem ? 'border-rose-300' : (isMine ? 'border-indigo-300' : 'border-slate-200'))} space-y-2 transition">
      ${hasEventDateMismatch ? `
        <div class="px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-2">
          <span class="text-[11px] font-bold text-amber-900 truncate">⚠️ 本番日(${esc(formatShortDate(linkedEvDate))})と期限にズレ</span>
          <button type="button" data-atask-sync-evdate="${esc(t.id)}"
            class="atask-sync-evdate-btn px-2.5 py-0.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-[11px] font-extrabold shrink-0">
            同期
          </button>
        </div>
      ` : ''}

      <div class="flex items-center gap-1.5">
        <button type="button" ${toggleAttrs} ${canToggle ? '' : 'disabled'} aria-label="${isDone ? '未完了に戻す' : '完了にする'}"
          class="${toggleBtnCls} min-w-[44px] min-h-[44px] -ml-1.5 flex items-center justify-center shrink-0 transition ${canToggle ? '' : 'cursor-not-allowed'}">
          <span class="w-6 h-6 rounded-lg border-2 flex items-center justify-center text-xs font-extrabold ${isDone ? 'bg-emerald-700 border-emerald-700 text-white' : (canToggle ? 'bg-white border-slate-300 hover:border-indigo-400 text-transparent' : 'bg-slate-100 border-slate-200 text-transparent')}">✓</span>
        </button>

        <button type="button" data-atask-detail="${esc(t.id)}" data-detail-sub="${isSub ? esc(st.id) : ''}" data-detail-past="${isPastMode ? '1' : ''}"
          class="atask-detail-btn flex-1 min-w-0 min-h-[44px] text-left flex items-center gap-2 py-1">
          <div class="flex-1 min-w-0 space-y-0.5">
            <p class="text-sm font-bold leading-snug break-words ${isDone ? 'line-through text-slate-500' : 'text-slate-900'}">${t.priority === 'high' && !isDone ? '<span class="text-rose-600 mr-1">●</span>' : ''}${esc(title)}</p>
            <div class="flex items-center gap-x-2 gap-y-0.5 flex-wrap text-[11px] leading-snug">
              ${isAdvOnlyItem ? '<span class="px-1.5 py-0.5 rounded-md bg-slate-800 text-white text-[10px] font-extrabold">🔒 顧問のみ</span>' : ''}
              ${subPhaseBadge}
              <span class="${dueMeta.cls}">${esc(dueMeta.text)}</span>
              ${contextLabel ? `<span class="text-slate-500 min-w-0 break-words">${esc(contextLabel)}</span>` : ''}
              ${formatSimpleAssigneeText(asgIds, myUid)}
              ${subChecklistBadge}
              ${subDocStatusBadge}
              ${statusTag}
              ${isFirstForParent && commentCount > 0 ? `<span class="text-slate-500">💬${commentCount}</span>` : ''}
            </div>
          </div>
          <span class="text-slate-400 text-base font-bold shrink-0">›</span>
        </button>
        ${isAdvUser && !isPastMode && isSub && !t.advisor_only ? `
          <button type="button" data-at-sub-adv-toggle="${esc(t.id)}" data-sub-id="${esc(st.id)}" data-next-adv="${st.advisor_only ? '0' : '1'}"
            aria-label="${st.advisor_only ? 'このサブタスクの顧問のみ表示を解除' : 'このサブタスクを顧問のみ表示にする'}"
            title="${st.advisor_only ? '顧問のみ表示中（タップで部員にも公開）' : '部員にも公開中（タップで顧問のみ表示）'}"
            class="at-sub-adv-quick-btn min-w-[36px] min-h-[36px] px-2 py-1 rounded-xl border text-xs font-extrabold shrink-0 transition ${st.advisor_only ? 'bg-slate-800 hover:bg-slate-900 text-white border-slate-800' : 'bg-slate-50 hover:bg-rose-50 text-slate-500 border-slate-200'}">
            ${st.advisor_only ? '🔒' : '🔓'}
          </button>
        ` : ''}
        ${(() => {
          const advLink = isSub ? resolveAdvisorAutoTaskJumpLink(st, t) : null;
          return advLink ? `<button type="button" data-at-adv-link="${esc(t.id)}" data-at-adv-sub="${esc(st.id)}" class="at-adv-link-btn px-2 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-[10px] font-extrabold shrink-0 whitespace-nowrap">${esc(advLink.label)}</button>` : '';
        })()}
      </div>

      ${isCommentOpen ? renderAdminTaskCommentsHTML(t, { isPastMode }) : ''}
    </article>
  `;
}

function renderAdminTaskCardHTML(t, { isPastMode = false, isMineMode = false, visibilityFilter = 'all', phaseFilter = 'all', assigneeFilter = 'all' } = {}) {
  const canManage = canManageAdminTasks();
  const canToggle = canToggleAdminTask(t);
  const isDone = t.status === 'done' || t.status === 'archived';
  const myUid = currentUser?.id || '';
  const isMine = isUserAssignedToAdminTask(t, myUid);
  const isAdvUser = typeof isAdvisor === 'function' && isAdvisor();
  const isParentAdvOnly = isAdvUser && Boolean(t.advisor_only);

  const visibleSubsForCard = (() => {
    let baseSubs = sortSubtasksByDueDate(t.subtasks);
    const allSubsDone = baseSubs.length > 0 && baseSubs.every(s => s.done);
    if (isAdvUser && visibilityFilter !== 'all') {
      if (visibilityFilter === 'advisor_only') {
        baseSubs = t.advisor_only ? baseSubs : baseSubs.filter(st => Boolean(st.advisor_only));
      } else if (visibilityFilter === 'public') {
        baseSubs = t.advisor_only ? [] : baseSubs.filter(st => !st.advisor_only);
      }
    }
    if (phaseFilter && phaseFilter !== 'all') {
      baseSubs = baseSubs.filter(st => String(st.phase_label || '') === phaseFilter);
    }
    if (!isPastMode && isMineMode && myUid && !allSubsDone) {
      baseSubs = baseSubs.filter(st => isUserAssignedToSubtask(t, st, myUid));
    } else if (!isPastMode && assigneeFilter && assigneeFilter !== 'all' && !allSubsDone) {
      if (assigneeFilter === '__unassigned__') {
        baseSubs = baseSubs.filter(st => getSubtaskAssigneeIds(st).length === 0);
      } else {
        baseSubs = baseSubs.filter(st => isUserAssignedToSubtask(t, st, assigneeFilter));
      }
    }
    return baseSubs;
  })();

  const subTotal = visibleSubsForCard.length;
  const subDone = visibleSubsForCard.filter(s => s.done).length;
  const subPct = subTotal ? Math.round((subDone / subTotal) * 100) : 0;

  const effectiveDue = isDone
    ? (t.due_date || '')
    : getEffectiveAdminTaskDueDate(t, { uid: isMineMode ? myUid : '' });
  const displayDueISO = effectiveDue === '9999-12-31' ? '' : effectiveDue;
  const dueMeta = formatSimpleDueMeta(displayDueISO, isDone);

  const evName = getTaskEventsLabel(t);
  const preferredEvId = (ui.adminTaskEventFilter && ui.adminTaskEventFilter !== 'all') ? ui.adminTaskEventFilter : '';
  const linkedEvObj = resolvePrimaryLinkedEventForTask(t, preferredEvId);
  const linkedEvDate = String(linkedEvObj?.date || '').slice(0, 10);
  const expectedParentDue = linkedEvDate
    ? (Number.isInteger(t.due_offset_days) ? shiftDateISOByDays(linkedEvDate, t.due_offset_days) : linkedEvDate)
    : '';
  const hasEventDateMismatch = !isDone && !isPastMode && Boolean(expectedParentDue) && Boolean(t.due_date) && String(t.due_date).slice(0, 10) !== expectedParentDue && canManage;
  const isAdvUserNow = typeof isAdvisor === 'function' && isAdvisor();
  const hasHiddenUndoneAdv = !isAdvUserNow && Boolean(t.has_undone_advisor_subtasks);
  const allSubsDoneNeedsParent = !isDone && !isPastMode && !hasHiddenUndoneAdv && t.subtasks.length > 0 && t.subtasks.every(s => s.done) && !(ui.dismissedParentDonePrompt && ui.dismissedParentDonePrompt[t.id]);
  const linkedTrialInfo = getLinkedClubTrialPackForTask(t);
  const trialSummaryBarHtml = (linkedTrialInfo && typeof computeClubTrialPrintSummary === 'function') ? (() => {
    const pSum = computeClubTrialPrintSummary(linkedTrialInfo.pack?.variable_fields || {});
    const vNote = linkedTrialInfo.pack?.variable_fields?.venue_note || '';
    return `
      <div class="p-2.5 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-between gap-2 flex-wrap">
        <div class="text-[11px] font-extrabold text-indigo-950 min-w-0">
          📣 体験サマリー：中学生${pSum.students}名 ＋ 保護者${pSum.parents}名 ＋ 予備${pSum.spare} ＝ 🖨️ 必要印刷 ${pSum.requiredCopies}部
          ${vNote ? `<span class="ml-1.5 text-[10px] font-bold text-indigo-800">（教室：${esc(vNote)}）</span>` : ''}
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <button type="button" data-atask-open-trial-ops="${esc(linkedTrialInfo.eventId)}" class="atask-open-trial-ops-btn px-2 py-1 rounded-lg bg-white border border-indigo-300 text-indigo-900 text-[10px] font-extrabold">サマリー</button>
          <button type="button" data-atask-open-trial-ho="${esc(linkedTrialInfo.eventId)}" class="atask-open-trial-ho-btn px-2 py-1 rounded-lg bg-indigo-600 text-white text-[10px] font-extrabold">前回参照</button>
        </div>
      </div>
    `;
  })() : '';

  if (!(ui.openAdminTaskGroupIds instanceof Set)) ui.openAdminTaskGroupIds = new Set();
  if (!(ui.openAdminTaskDoneSubIds instanceof Set)) ui.openAdminTaskDoneSubIds = new Set();
  if (!(ui.openAdminTaskCommentIds instanceof Set)) ui.openAdminTaskCommentIds = new Set();

  const hasOpenComments = ui.openAdminTaskCommentIds.has(t.id);
  const isExpanded = subTotal > 0 && (ui.openAdminTaskGroupIds.has(t.id) || hasOpenComments);
  const showDoneSubs = isPastMode || ui.openAdminTaskDoneSubIds.has(t.id);

  const sortedSubs = visibleSubsForCard;
  const myUndoneSubs = isMineMode
    ? sortedSubs.filter(st => !st.done && isUserAssignedToSubtask(t, st, myUid))
    : [];
  const undoneSubs = sortedSubs.filter(st => !st.done);
  const doneSubs = sortedSubs.filter(st => st.done);
  const nextUndoneSub = (isMineMode ? myUndoneSubs[0] : undoneSubs[0]) || null;

  const renderSimpleSubRowHTML = st => {
    const stAsgIds = getSubtaskAssigneeIds(st);
    const stCanToggle = canToggleAdminSubtask(t, st, myUid);
    const stDue = formatSimpleDueMeta(st.due_date || '', st.done);
    const stStatus = st.done && st.verified_at
      ? '<span class="text-emerald-700 font-bold">確認済</span>'
      : (st.done && st.require_submission && !st.verified_at
          ? '<span class="text-amber-700 font-bold">確認待ち</span>'
          : (!st.done && st.require_submission ? '<span class="text-sky-800 font-bold">要提出</span>' : ''));
    const stAdvBadge = (isAdvUser && st.advisor_only)
      ? '<span class="px-1.5 py-0.5 rounded-md bg-slate-800 text-white text-[10px] font-extrabold">🔒 顧問のみ</span>'
      : '';
    return `
      <div class="flex items-center gap-2.5 py-2 border-t border-slate-100">
        <button type="button" data-atask-sub-toggle="${esc(t.id)}" data-sub-id="${esc(st.id)}" ${stCanToggle ? '' : 'disabled'} aria-label="${st.done ? 'サブタスクを未完了に戻す' : 'サブタスクを完了にする'}"
          class="atask-sub-toggle-btn w-5 h-5 rounded-md border-2 flex items-center justify-center text-[10px] font-extrabold shrink-0 ${st.done ? 'bg-emerald-700 border-emerald-700 text-white' : (stCanToggle ? 'bg-white border-slate-300 hover:border-indigo-400 text-transparent' : 'bg-slate-100 border-slate-200 text-transparent')}">
          ✓
        </button>
        <button type="button" data-atask-detail="${esc(t.id)}" data-detail-sub="${esc(st.id)}" data-detail-past="${isPastMode ? '1' : ''}"
          class="atask-detail-btn flex-1 min-w-0 text-left flex items-center gap-2">
          <div class="flex-1 min-w-0 space-y-0.5">
            <p class="text-xs font-bold leading-snug break-words ${st.done ? 'line-through text-slate-500' : 'text-slate-900'}">${esc(st.title)}</p>
            <div class="flex items-center gap-x-2 gap-y-0.5 flex-wrap text-[11px] leading-snug">
              ${stAdvBadge}
              ${st.phase_label ? `<span class="px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-900 text-[10px] font-bold">${esc(st.phase_label)}</span>` : ''}
              ${st.due_date ? `<span class="${stDue.cls}">${esc(stDue.text)}</span>` : ''}
              ${formatSimpleAssigneeText(stAsgIds, myUid)}
              ${(Array.isArray(st.checklist) && st.checklist.length) ? `<span class="text-slate-600 font-bold">☑${st.checklist.filter(c => c.done).length}/${st.checklist.length}</span>` : ''}
              ${getSubtaskDocStatusLabel(st) ? `<span class="px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-900 text-[10px] font-bold">${esc(getSubtaskDocStatusLabel(st))}</span>` : ''}
              ${stStatus}
            </div>
          </div>
          <span class="text-slate-400 text-sm font-bold shrink-0">›</span>
        </button>
        ${isAdvUser && !isPastMode && !t.advisor_only ? `
          <button type="button" data-at-sub-adv-toggle="${esc(t.id)}" data-sub-id="${esc(st.id)}" data-next-adv="${st.advisor_only ? '0' : '1'}"
            aria-label="${st.advisor_only ? 'このサブタスクの顧問のみ表示を解除' : 'このサブタスクを顧問のみ表示にする'}"
            title="${st.advisor_only ? '顧問のみ表示中（タップで部員にも公開）' : '部員にも公開中（タップで顧問のみ表示）'}"
            class="at-sub-adv-quick-btn min-w-[36px] min-h-[36px] px-2 py-1 rounded-xl border text-xs font-extrabold shrink-0 transition ${st.advisor_only ? 'bg-slate-800 hover:bg-slate-900 text-white border-slate-800' : 'bg-slate-50 hover:bg-rose-50 text-slate-500 border-slate-200'}">
            ${st.advisor_only ? '🔒' : '🔓'}
          </button>
        ` : ''}
        ${(() => {
          const advLink = resolveAdvisorAutoTaskJumpLink(st, t);
          return advLink ? `<button type="button" data-at-adv-link="${esc(t.id)}" data-at-adv-sub="${esc(st.id)}" class="at-adv-link-btn px-2 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-[10px] font-extrabold shrink-0 whitespace-nowrap">${esc(advLink.label)}</button>` : '';
        })()}
      </div>
    `;
  };

  // サブタスクなしの単体タスクは日付順と同じシンプル1行カードにする
  if (t.subtasks.length === 0) {
    return renderAdminTaskDateUnitCardHTML({ kind: 'task', task: t, sub: null, dueDate: t.due_date || '', isDone }, { isFirstForParent: true, isPastMode });
  }

  return `
    <article data-atask-card="${esc(t.id)}" class="px-3.5 py-3 rounded-2xl ${isParentAdvOnly ? 'bg-rose-50/40' : 'bg-white'} border ${isDone ? 'border-slate-200 opacity-75' : (isParentAdvOnly ? 'border-rose-300' : (isMine ? 'border-indigo-300' : 'border-slate-200'))} space-y-2">
      ${trialSummaryBarHtml}
      ${allSubsDoneNeedsParent ? `
        <div class="p-2.5 rounded-xl bg-emerald-50 border border-emerald-300 flex items-center justify-between gap-2 flex-wrap">
          <span class="text-xs font-extrabold text-emerald-950">🎉 全${subTotal}件完了</span>
          <div class="flex items-center gap-1.5 shrink-0">
            ${canToggle ? `
              <button type="button" data-atask-toggle="${esc(t.id)}"
                class="atask-toggle-btn px-2.5 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold">
                終了＆Museへ依頼
              </button>
            ` : ''}
            <button type="button" data-dismiss-parent-done="${esc(t.id)}"
              class="atask-dismiss-parent-btn px-2 py-1 rounded-xl bg-white border border-emerald-200 text-emerald-800 text-[11px] font-bold">
              あとで
            </button>
          </div>
        </div>
      ` : ''}

      <div class="flex items-start gap-2">
        <button type="button" data-atask-group-toggle="${esc(t.id)}"
          class="atask-group-toggle-btn flex-1 min-w-0 text-left space-y-1.5">
          <div class="flex items-center justify-between gap-2">
            <h3 class="text-sm font-extrabold leading-snug break-words ${isDone ? 'line-through text-slate-400' : 'text-slate-900'}">${isParentAdvOnly ? '<span class="inline-block align-middle mr-1 px-1.5 py-0.5 rounded-md bg-slate-800 text-white text-[10px] font-extrabold">🔒 顧問のみ</span>' : ''}${t.priority === 'high' && !isDone ? '<span class="text-rose-600 mr-1">●</span>' : ''}${esc(t.title)}</h3>
            <span class="text-xs font-extrabold text-slate-500 shrink-0">${subDone}/${subTotal} ${isExpanded ? '▲' : '▼'}</span>
          </div>
          <div class="flex items-center gap-2">
            <div class="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
              <div class="h-full bg-emerald-700 transition-all" style="width:${subPct}%"></div>
            </div>
            <span class="text-[11px] ${dueMeta.cls} shrink-0">${displayDueISO ? esc(dueMeta.text) : (isPastMode ? `${esc(t.fiscal_year)}年度` : '')}</span>
          </div>
          ${(!isExpanded && nextUndoneSub) ? `
            <p class="text-[11px] text-slate-500 truncate">次：${esc(nextUndoneSub.title)}${nextUndoneSub.due_date ? `（${esc(formatCompactDueWithDow(nextUndoneSub.due_date))}）` : ''}</p>
          ` : ''}
        </button>

        <button type="button" data-atask-detail="${esc(t.id)}" data-detail-sub="" data-detail-past="${isPastMode ? '1' : ''}"
          class="atask-detail-btn px-2 py-1 rounded-xl bg-slate-100 hover:bg-indigo-50 text-slate-600 text-xs font-extrabold shrink-0" title="親タスクの詳細・操作">
          詳細
        </button>
      </div>

      ${hasEventDateMismatch ? `
        <div class="px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-2">
          <span class="text-[11px] font-bold text-amber-900 truncate">⚠️ 本番日(${esc(formatShortDate(linkedEvDate))})と期限にズレ</span>
          <button type="button" data-atask-sync-evdate="${esc(t.id)}"
            class="atask-sync-evdate-btn px-2.5 py-0.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-[11px] font-extrabold shrink-0">
            同期
          </button>
        </div>
      ` : ''}

      ${isExpanded ? `
        <div class="pt-1">
          ${isAdvUser && !isPastMode && !t.advisor_only && t.subtasks.length > 0 ? `
            <div class="pb-1.5 flex items-center justify-between gap-2">
              <span class="text-[10px] font-bold text-slate-500">🔓/🔒 でサブタスク単位に公開切替</span>
              <button type="button" data-atask-bulk-adv="${esc(t.id)}"
                class="atask-bulk-adv-btn px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-rose-50 border border-slate-200 text-slate-800 text-[10px] font-extrabold shrink-0">
                🔒 顧問のみをまとめて仕分け
              </button>
            </div>
          ` : ''}
          ${undoneSubs.map(renderSimpleSubRowHTML).join('')}
          ${doneSubs.length ? `
            <div class="pt-2">
              ${!isPastMode ? `
                <button type="button" data-atask-donesub-toggle="${esc(t.id)}"
                  class="atask-donesub-toggle-btn text-[11px] font-bold text-slate-500 hover:text-indigo-700">
                  完了済み（${doneSubs.length}件）を${showDoneSubs ? '隠す ▲' : '表示 ▼'}
                </button>
              ` : ''}
              ${showDoneSubs ? `<div class="mt-1">${doneSubs.map(renderSimpleSubRowHTML).join('')}</div>` : ''}
            </div>
          ` : ''}
        </div>
      ` : ''}

      ${hasOpenComments ? renderAdminTaskCommentsHTML(t, { isPastMode }) : ''}
    </article>
  `;
}

function scrollModalBoxToReveal(targetEl, bottomReservePx = 76) {
  const overlay = document.getElementById('modal-overlay');
  if (overlay) {
    overlay.scrollTop = 0;
    overlay.scrollLeft = 0;
  }
  const box = document.getElementById('modal-box');
  if (!box || !targetEl) return;
  requestAnimationFrame(() => {
    if (overlay) overlay.scrollTop = 0;
    const boxRect = box.getBoundingClientRect();
    const elRect = targetEl.getBoundingClientRect();
    const visibleBottom = boxRect.bottom - bottomReservePx;
    const visibleTop = boxRect.top + 16;
    if (elRect.bottom > visibleBottom) {
      box.scrollTop += (elRect.bottom - visibleBottom) + 12;
    } else if (elRect.top < visibleTop) {
      box.scrollTop -= (visibleTop - elRect.top) + 12;
    }
  });
}

function openAdminTaskEditorModal(existingTask = null, { isClone = false } = {}) {
  if (!canManageAdminTasks()) {
    showToast('事務タスクの作成・編集は顧問・部長・副部長のみ行えます', 'warn');
    return;
  }
  const base = existingTask ? normalizeAdminTask(existingTask) : null;
  const activeMembers = getActiveAssignableMembers();
  const assignedIdSet = new Set([
    ...((base && !isClone) ? (base.assignee_ids || []) : []),
    ...((base && !isClone && Array.isArray(base.subtasks)) ? base.subtasks.flatMap(s => getSubtaskAssigneeIds(s)) : [])
  ].map(x => String(x || '')).filter(Boolean));
  const activeIdSet = new Set(activeMembers.map(m => String(m.id)));
  const ghostMembers = (Array.isArray(db.members) ? db.members : [])
    .filter(m => m && assignedIdSet.has(String(m.id)) && !activeIdSet.has(String(m.id)))
    .map(m => ({ ...m, nickname: `${m.nickname || '部員'}（卒部）` }));
  const members = [...activeMembers, ...ghostMembers];
  const events = typeof getEventsList === 'function' ? getEventsList() : (db.events || []);
  const curFY = getCurrentFiscalYear();

  const initialTitle = base ? base.title : '';
  const initialDesc = base ? base.description : '';
  const initialCat = base ? base.category : '';
  const initialEventIds = new Set((base && !isClone) ? getAdminTaskEventIds(base) : []);
  const initialFY = isClone ? curFY : (base ? base.fiscal_year : curFY);
  const initialDue = (base && !isClone) ? base.due_date : '';
  const initialPrio = base ? base.priority : 'normal';
  const initialReqSub = base ? Boolean(base.require_submission) : false;
  const initialSubPrompt = base ? String(base.submission_prompt || '') : '';
  const isAdvUser = typeof isAdvisor === 'function' && isAdvisor();
  let draftAdvisorOnly = isAdvUser && base ? Boolean(base.advisor_only) : false;
  let newSubAdvisorOnly = false;
  const initialAssignees = new Set((base && !isClone) ? base.assignee_ids : []);
  let draftSubtasks = base
    ? sortSubtasksByDueDate(base.subtasks).map(s => ({
        id: isClone ? genId('sub') : s.id,
        title: s.title,
        description: s.description || '',
        due_date: isClone ? '' : (s.due_date || ''),
        offset_days: (s.offset_days !== undefined && s.offset_days !== null && s.offset_days !== '' && Number.isFinite(Number(s.offset_days))) ? Math.trunc(Number(s.offset_days)) : null,
        done: isClone ? false : Boolean(s.done),
        assignee_ids: isClone ? [] : getSubtaskAssigneeIds(s),
        assignee_id: isClone ? '' : (getSubtaskAssigneeIds(s)[0] || ''),
        done_by: isClone ? '' : (s.done_by || ''),
        done_at: isClone ? null : (s.done_at || null),
        require_submission: Boolean(s.require_submission),
        submission_prompt: s.submission_prompt || '',
        submission_note: isClone ? '' : (s.submission_note || ''),
        submission_url: isClone ? '' : (s.submission_url || ''),
        verified_by: isClone ? '' : (s.verified_by || ''),
        verified_at: isClone ? null : (s.verified_at || null),
        advisor_comment: isClone ? '' : (s.advisor_comment || ''),
        advisor_only: isAdvUser ? Boolean(s.advisor_only) : false,
        ...preserveExtendedSubtaskFields(s, { isClone, isAdvUser }),
        action_type: s.action_type === 'day_schedule' ? 'day_schedule' : '',
        schedule_target_type: ['event', 'plan'].includes(s.schedule_target_type) ? s.schedule_target_type : '',
        schedule_target_date: isClone ? '' : (s.schedule_target_date || ''),
        schedule_target_event_id: isClone ? '' : (s.schedule_target_event_id || '')
      }))
    : [];
  let newSubAssignees = new Set();
  let expandedSubAsgIdx = -1;
  let showNewSubAsgPicker = false;

  openModal(`
    <form id="atask-form" class="space-y-3 min-w-0 max-w-full overflow-x-hidden">
      <div class="flex items-center justify-between gap-2 min-w-0">
        <h2 class="text-sm font-extrabold text-slate-900 truncate">
          ${isClone ? '📋 過去タスクを複製して新規作成' : (base ? '✏️ 事務タスクを編集' : '➕ 新しい事務タスクを作成')}
        </h2>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
      </div>

      <div class="min-w-0">
        <label class="block text-[10px] font-extrabold text-slate-700 mb-1">タスク名 *</label>
        <input id="at-title" type="text" required maxlength="100" value="${esc(initialTitle)}"
          placeholder="例：定期演奏会プログラム原稿の回収・入稿"
          class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div class="min-w-0">
          <label class="block text-[10px] font-extrabold text-slate-700 mb-1">カテゴリ</label>
          <input id="at-cat" type="text" list="at-cat-presets" maxlength="30" value="${esc(initialCat)}"
            placeholder="例：定期演奏会"
            class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          <datalist id="at-cat-presets">
            ${ADMIN_TASK_CATEGORY_PRESETS.map(c => `<option value="${esc(c)}"></option>`).join('')}
          </datalist>
        </div>
        <div class="min-w-0">
          <label class="block text-[10px] font-extrabold text-slate-700 mb-1">年度</label>
          <input id="at-fy" type="number" min="2020" max="2040" value="${esc(initialFY)}"
            class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div class="min-w-0">
          <label class="block text-[10px] font-extrabold text-slate-700 mb-1">期限（任意）</label>
          <input id="at-due" type="date" value="${esc(initialDue)}"
            class="w-full min-w-0 max-w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div class="min-w-0">
          <label class="block text-[10px] font-extrabold text-slate-700 mb-1">優先度</label>
          <select id="at-prio" class="w-full min-w-0 max-w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="high" ${initialPrio === 'high' ? 'selected' : ''}>🔥 急ぎ</option>
            <option value="normal" ${initialPrio === 'normal' ? 'selected' : ''}>通常</option>
            <option value="low" ${initialPrio === 'low' ? 'selected' : ''}>🌿 急がない</option>
          </select>
        </div>
      </div>

      <div class="min-w-0">
        <label class="block text-[10px] font-extrabold text-slate-700 mb-1">🎤 紐づく本番イベント（任意・複数選択可）</label>
        ${renderMultiEventPickerHTML(events, initialEventIds, 'at-ev')}
      </div>

      <div class="min-w-0">
        <label class="block text-[10px] font-extrabold text-slate-700 mb-1">詳細・引き継ぎメモ（任意）</label>
        <textarea id="at-desc" rows="4" placeholder="手順や提出先・注意点・来年度への引き継ぎ事項などを詳しく書けます"
          class="w-full min-w-0 resize-y px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs leading-relaxed">${esc(initialDesc)}</textarea>
      </div>

      <!-- 提出フォーム設定 -->
      <div class="p-3 rounded-2xl bg-sky-50/70 border border-sky-200 space-y-2 min-w-0">
        <label class="flex items-start gap-2 text-xs font-extrabold text-sky-950 cursor-pointer">
          <input type="checkbox" id="at-req-sub" ${initialReqSub ? 'checked' : ''} class="w-4 h-4 mt-0.5 rounded text-indigo-600 shrink-0">
          <span class="min-w-0 break-words">📝 完了時に提出フォームを求める（報告コメント・URL）</span>
        </label>
        <div id="at-sub-prompt-wrap" class="${initialReqSub ? '' : 'hidden'}">
          <input id="at-sub-prompt" type="text" maxlength="160" value="${esc(initialSubPrompt)}"
            placeholder="提出内容の案内（任意：例 原稿のURLを貼ってください）"
            class="w-full min-w-0 px-3 py-1.5 rounded-xl bg-white border border-sky-200 text-xs font-bold">
        </div>
      </div>

      ${isAdvUser ? `
        <!-- 顧問のみ表示設定（親タスク） -->
        <div class="p-3 rounded-2xl border space-y-1.5 min-w-0 ${draftAdvisorOnly ? 'bg-rose-50 border-rose-300' : 'bg-slate-50 border-slate-200'}" id="at-adv-only-box">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="min-w-0">
              <p class="text-xs font-extrabold text-slate-900">🔒 公開範囲（親タスク全体）</p>
              <p class="text-[10px] text-slate-600">ONにすると部員・部長・副部長からこのタスク全体が非表示になります</p>
            </div>
            <button type="button" id="at-advisor-only-btn"
              class="px-3 py-1.5 rounded-xl border text-xs font-extrabold shrink-0 transition ${draftAdvisorOnly ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-700 border-slate-300 hover:bg-rose-50'}">
              ${draftAdvisorOnly ? '🔒 顧問のみ ON' : '🔓 部員にも公開中'}
            </button>
          </div>
        </div>
      ` : ''}

      <!-- 担当者複数選択 -->
      <div class="p-3 rounded-2xl bg-indigo-50/60 border border-indigo-200 space-y-1.5 min-w-0">
        <div class="flex items-center justify-between gap-2">
          <p class="text-[10px] font-extrabold text-indigo-950">👥 担当者（複数選択可）</p>
          <span id="at-assignee-count" class="text-[10px] font-extrabold text-indigo-700 shrink-0">${initialAssignees.size}名選択</span>
        </div>
        <div id="at-assignee-list" class="flex flex-wrap gap-1.5 sm:max-h-32 sm:overflow-y-auto overscroll-contain">
          ${members.map(m => {
            const checked = initialAssignees.has(m.id);
            const subBadges = getSubRoleLabels(m).length ? `(${getSubRoleLabels(m).map(x => x.replace(/^[^\s]+\s/, '')).join('/')})` : '';
            return `
              <label class="inline-flex items-center gap-1 px-2 py-1 rounded-xl border text-[10px] font-extrabold cursor-pointer select-none ${checked ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-700 border-slate-200'}">
                <input type="checkbox" class="at-assignee-chk sr-only" value="${esc(m.id)}" ${checked ? 'checked' : ''}>
                <span>${esc(m.nickname || '部員')}${m.cohort ? `${m.cohort}期` : ''}${esc(subBadges)}</span>
              </label>
            `;
          }).join('')}
        </div>
      </div>

      <!-- サブタスク管理（長大な既存リストでも即追加＆ピッカー見切れ防止のため追加欄を上部に配置） -->
      <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5 min-w-0">
        <div class="flex items-center justify-between gap-2">
          <p class="text-[10px] font-extrabold text-slate-800">☑️ サブタスク（期限順で自動整列）</p>
          <span id="at-sub-count" class="text-[10px] font-extrabold text-slate-500 shrink-0">${draftSubtasks.length}件</span>
        </div>
        <div id="at-sub-add-box" class="p-2.5 rounded-xl bg-white border border-indigo-200 space-y-2 min-w-0">
          <p class="text-[10px] font-extrabold text-indigo-900">＋ サブタスクを追加</p>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
            <input id="at-sub-new-title" type="text" maxlength="80" placeholder="サブタスク名を入力..."
              class="sm:col-span-2 w-full min-w-0 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <input id="at-sub-new-due" type="date" title="サブタスク期限（任意）"
              class="w-full min-w-0 max-w-full px-2 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          </div>
          <textarea id="at-sub-new-desc" rows="2" placeholder="サブタスクの詳細・手順メモ（任意）"
            class="w-full min-w-0 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs leading-relaxed"></textarea>
          <div class="space-y-1">
            <label class="inline-flex items-center gap-1.5 text-[10px] font-extrabold text-sky-900 cursor-pointer">
              <input type="checkbox" id="at-sub-new-req" class="rounded text-indigo-600">
              <span>📝 提出フォームを求める</span>
            </label>
            <input id="at-sub-new-prompt" type="text" maxlength="120" placeholder="提出案内（任意：例 フォーム回答結果のメモ）"
              class="hidden w-full min-w-0 px-2.5 py-1 rounded-lg bg-sky-50/70 border border-sky-200 text-[10px] font-bold">
          </div>
          <div class="space-y-1.5">
            <label class="block text-[10px] font-extrabold text-amber-900">🗓️ 当日予定作成と紐づけ</label>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              <select id="at-sub-new-ds-mode" class="w-full min-w-0 max-w-full px-2 py-1.5 rounded-lg bg-amber-50/70 border border-amber-200 text-[11px] font-extrabold text-slate-800">
                <option value="">紐づけなし</option>
                <option value="plan">🗓️ 外部練習・企画日</option>
                <option value="event">🎤 本番イベント</option>
              </select>
              <input id="at-sub-new-ds-date" type="date" title="対象の実施日（未指定時は親タスク期限日）"
                class="hidden w-full min-w-0 max-w-full px-2 py-1 rounded-lg bg-white border border-amber-300 text-xs font-bold">
            </div>
          </div>
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-1.5 flex-wrap min-w-0 flex-1">
              <button type="button" id="at-sub-new-asg-toggle"
                class="px-2.5 py-1 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-900 text-[10px] font-extrabold shrink-0">
                👥 担当 (<span id="at-sub-new-asg-count">0</span>名)
              </button>
              ${isAdvUser ? `
                <button type="button" id="at-sub-new-adv-btn"
                  class="px-2.5 py-1 rounded-xl border text-[10px] font-extrabold shrink-0 transition bg-white text-slate-600 border-slate-200 hover:bg-rose-50">
                  🔓 公開
                </button>
              ` : ''}
              <span id="at-sub-new-asg-preview" class="text-[10px] text-slate-500 truncate min-w-0">担当なし</span>
            </div>
            <button type="button" id="at-sub-add-btn" class="px-3 py-1.5 rounded-xl bg-navy-900 hover:bg-navy-800 text-white text-[11px] font-extrabold shrink-0">＋ 追加</button>
          </div>
          <div id="at-sub-new-asg-picker" class="hidden pt-1.5 border-t border-slate-100 flex flex-wrap gap-1 sm:max-h-28 sm:overflow-y-auto overscroll-contain">
            ${members.map(m => `
              <label class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-extrabold cursor-pointer select-none bg-white text-slate-700 border-slate-200">
                <input type="checkbox" class="at-sub-new-asg-chk sr-only" value="${esc(m.id)}">
                <span>${esc(m.nickname || '部員')}</span>
              </label>
            `).join('')}
          </div>
        </div>
        <div id="at-sub-list" class="space-y-2 min-w-0"></div>
      </div>

      <div class="sticky bottom-0 z-20 -mx-4 px-4 sm:-mx-6 sm:px-6 bg-white flex items-center gap-2 pt-2.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] border-t border-slate-200">
        <button type="button" data-close-modal="1" class="px-3 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold shrink-0">キャンセル</button>
        <button type="submit" id="at-save-btn" class="flex-1 min-w-0 py-2.5 px-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm truncate">
          💾 ${isClone ? '複製して作成する' : (base ? '変更を保存する' : 'タスクを作成する')}
        </button>
      </div>
    </form>
  `, root => {
    const form = root.querySelector('#atask-form');
    const subListEl = root.querySelector('#at-sub-list');
    const assigneeCountEl = root.querySelector('#at-assignee-count');
    let isTaskDirty = Boolean(isClone);
    const markTaskDirty = () => { isTaskDirty = true; };
    form?.addEventListener('input', markTaskDirty);
    form?.addEventListener('change', markTaskDirty);
    ui.beforeModalClose = () => {
      if (!isTaskDirty) return true;
      return openConfirmDialog({
        title: '未保存の事務タスク',
        message: '編集中の事務タスクがまだ保存されていません。保存せずに閉じますか？',
        confirmLabel: '保存せず閉じる',
        cancelLabel: '編集を続ける',
        tone: 'danger',
        stackButtons: true
      });
    };
    bindMultiEventPicker(root, 'at-ev', events, initialEventIds, markTaskDirty);

    root.querySelector('#at-req-sub')?.addEventListener('change', e => {
      root.querySelector('#at-sub-prompt-wrap')?.classList.toggle('hidden', !e.target.checked);
    });
    const updateParentAdvBtnUI = () => {
      const btn = root.querySelector('#at-advisor-only-btn');
      const box = root.querySelector('#at-adv-only-box');
      if (btn) {
        btn.textContent = draftAdvisorOnly ? '🔒 顧問のみ ON' : '🔓 部員にも公開中';
        btn.className = `px-3 py-1.5 rounded-xl border text-xs font-extrabold shrink-0 transition ${draftAdvisorOnly ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-700 border-slate-300 hover:bg-rose-50'}`;
      }
      if (box) {
        box.className = `p-3 rounded-2xl border space-y-1.5 min-w-0 ${draftAdvisorOnly ? 'bg-rose-50 border-rose-300' : 'bg-slate-50 border-slate-200'}`;
      }
    };
    root.querySelector('#at-advisor-only-btn')?.addEventListener('click', () => {
      draftAdvisorOnly = !draftAdvisorOnly;
      markTaskDirty();
      updateParentAdvBtnUI();
    });
    const updateNewSubAdvBtnUI = () => {
      const btn = root.querySelector('#at-sub-new-adv-btn');
      if (!btn) return;
      btn.textContent = newSubAdvisorOnly ? '🔒 顧問のみ' : '🔓 公開';
      btn.className = `px-2.5 py-1 rounded-xl border text-[10px] font-extrabold shrink-0 transition ${newSubAdvisorOnly ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-600 border-slate-200 hover:bg-rose-50'}`;
    };
    root.querySelector('#at-sub-new-adv-btn')?.addEventListener('click', () => {
      newSubAdvisorOnly = !newSubAdvisorOnly;
      updateNewSubAdvBtnUI();
    });
    root.querySelector('#at-sub-new-req')?.addEventListener('change', e => {
      const pEl = root.querySelector('#at-sub-new-prompt');
      pEl?.classList.toggle('hidden', !e.target.checked);
      if (e.target.checked && pEl) scrollModalBoxToReveal(pEl);
    });
    root.querySelector('#at-sub-new-ds-mode')?.addEventListener('change', e => {
      const modeVal = e.target.value || '';
      const dEl = root.querySelector('#at-sub-new-ds-date');
      if (dEl) {
        dEl.classList.toggle('hidden', modeVal !== 'plan');
        if (modeVal === 'plan' && !dEl.value) {
          dEl.value = root.querySelector('#at-due')?.value || '';
        }
      }
    });

    root.querySelectorAll('.at-assignee-chk').forEach(chk => {
      chk.addEventListener('change', () => {
        const lbl = chk.closest('label');
        if (chk.checked) {
          initialAssignees.add(chk.value);
          lbl?.classList.remove('bg-white', 'text-slate-700', 'border-slate-200');
          lbl?.classList.add('bg-indigo-600', 'text-white', 'border-indigo-600');
        } else {
          initialAssignees.delete(chk.value);
          lbl?.classList.add('bg-white', 'text-slate-700', 'border-slate-200');
          lbl?.classList.remove('bg-indigo-600', 'text-white', 'border-indigo-600');
        }
        if (assigneeCountEl) assigneeCountEl.textContent = `${initialAssignees.size}名選択`;
      });
    });

    const subCountEl = root.querySelector('#at-sub-count');

    const updateNewSubAsgUI = () => {
      const cntEl = root.querySelector('#at-sub-new-asg-count');
      const prevEl = root.querySelector('#at-sub-new-asg-preview');
      if (cntEl) cntEl.textContent = String(newSubAssignees.size);
      if (prevEl) {
        const names = [...newSubAssignees].map(uid => resolveMemberDisplayName(uid, '部員'));
        prevEl.textContent = names.length ? names.join('・') : '担当なし';
      }
      root.querySelectorAll('.at-sub-new-asg-chk').forEach(chk => {
        const on = newSubAssignees.has(chk.value);
        chk.checked = on;
        const lbl = chk.closest('label');
        if (on) {
          lbl?.classList.remove('bg-white', 'text-slate-700', 'border-slate-200');
          lbl?.classList.add('bg-indigo-600', 'text-white', 'border-indigo-600');
        } else {
          lbl?.classList.add('bg-white', 'text-slate-700', 'border-slate-200');
          lbl?.classList.remove('bg-indigo-600', 'text-white', 'border-indigo-600');
        }
      });
    };

    root.querySelector('#at-sub-new-asg-toggle')?.addEventListener('click', () => {
      showNewSubAsgPicker = !showNewSubAsgPicker;
      const pickerEl = root.querySelector('#at-sub-new-asg-picker');
      pickerEl?.classList.toggle('hidden', !showNewSubAsgPicker);
      if (showNewSubAsgPicker && pickerEl) scrollModalBoxToReveal(pickerEl);
    });
    root.querySelectorAll('.at-sub-new-asg-chk').forEach(chk => {
      chk.addEventListener('change', () => {
        if (chk.checked) newSubAssignees.add(chk.value);
        else newSubAssignees.delete(chk.value);
        updateNewSubAsgUI();
      });
    });

    const renderSubList = () => {
      if (!subListEl) return;
      if (subCountEl) subCountEl.textContent = `${draftSubtasks.length}件`;
      subListEl.innerHTML = draftSubtasks.length ? draftSubtasks.map((s, idx) => {
        const asgIds = getSubtaskAssigneeIds(s);
        const asgNames = asgIds.map(uid => resolveMemberDisplayName(uid, '部員'));
        const isPickerOpen = expandedSubAsgIdx === idx;
        const curDsMode = s.schedule_target_type || (s.action_type === 'day_schedule' ? (initialEventIds.size > 0 ? 'event' : 'plan') : '');
        const optSummary = [
          s.description ? 'メモあり' : '',
          s.require_submission ? '📝提出必須' : '',
          curDsMode === 'plan' ? '🗓️外部・企画' : (curDsMode === 'event' ? '🎤本番予定' : '')
        ].filter(Boolean);
        return `
          <div data-sub-card-idx="${idx}" class="p-2.5 rounded-xl ${isAdvUser && s.advisor_only ? 'bg-rose-50/40 border-rose-300' : 'bg-white border-slate-200'} border space-y-2 min-w-0">
            <div class="flex items-center gap-1.5 min-w-0">
              <input type="text" data-sub-title-idx="${idx}" value="${esc(s.title)}" placeholder="サブタスク名"
                class="at-sub-title-in flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold">
              ${isAdvUser ? `
                <button type="button" data-sub-adv-idx="${idx}"
                  class="at-sub-adv-btn px-2 py-1.5 rounded-lg border text-[10px] font-extrabold shrink-0 transition ${s.advisor_only ? 'bg-slate-800 text-white border-slate-800' : 'bg-slate-100 hover:bg-rose-50 text-slate-600 border-slate-200'}"
                  title="${s.advisor_only ? '顧問のみ表示中（クリックで解除）' : 'クリックで顧問のみ表示にする'}">
                  ${s.advisor_only ? '🔒 顧問のみ' : '🔓'}
                </button>
              ` : ''}
              <button type="button" data-sub-del-idx="${idx}" class="at-sub-del-btn px-2 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-extrabold shrink-0" title="サブタスクを削除">×</button>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5 items-center">
              <div class="flex items-center gap-1.5 min-w-0">
                <span class="text-[10px] font-bold text-slate-500 shrink-0">📅 期限</span>
                <input type="date" data-sub-due-idx="${idx}" value="${esc(s.due_date || '')}" title="期限"
                  class="at-sub-due-in flex-1 min-w-0 max-w-full px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold">
              </div>
              <div class="flex items-center gap-1.5 min-w-0">
                <button type="button" data-sub-asg-toggle="${idx}"
                  class="at-sub-asg-toggle px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-900 text-[10px] font-extrabold shrink-0">
                  👥 担当(${asgIds.length}) ${isPickerOpen ? '▲' : '▼'}
                </button>
                <span class="text-[10px] text-slate-600 truncate min-w-0 flex-1">${asgNames.length ? esc(asgNames.join('・')) : '担当なし'}</span>
              </div>
            </div>
            ${isPickerOpen ? `
              <div class="pt-1.5 border-t border-slate-100 flex flex-wrap gap-1 max-h-28 overflow-y-auto">
                ${members.map(m => {
                  const on = asgIds.includes(m.id);
                  return `
                    <label class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-extrabold cursor-pointer select-none ${on ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-700 border-slate-200'}">
                      <input type="checkbox" class="at-sub-asg-chk sr-only" data-sub-asg-idx="${idx}" value="${esc(m.id)}" ${on ? 'checked' : ''}>
                      <span>${esc(m.nickname || '部員')}</span>
                    </label>
                  `;
                }).join('')}
              </div>
            ` : ''}
            <details class="pt-1 border-t border-slate-100">
              <summary class="cursor-pointer select-none text-[10px] font-bold text-slate-500 flex items-center justify-between gap-2">
                <span>⚙️ 詳細・提出・当日予定設定</span>
                <span class="text-[10px] font-extrabold text-indigo-700 truncate">${optSummary.length ? esc(optSummary.join('・')) : 'なし'}</span>
              </summary>
              <div class="mt-2 space-y-2 min-w-0">
                <textarea data-sub-desc-idx="${idx}" rows="2" placeholder="サブタスク詳細・メモ（任意）"
                  class="at-sub-desc-in w-full min-w-0 px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs leading-relaxed">${esc(s.description || '')}</textarea>
                <div class="space-y-1">
                  <label class="inline-flex items-center gap-1.5 text-[10px] font-extrabold text-sky-900 cursor-pointer">
                    <input type="checkbox" data-sub-req-idx="${idx}" class="at-sub-req-chk rounded text-indigo-600" ${s.require_submission ? 'checked' : ''}>
                    <span>📝 提出を求める</span>
                  </label>
                  <input type="text" data-sub-prompt-idx="${idx}" value="${esc(s.submission_prompt || '')}" maxlength="120" placeholder="提出案内（任意）"
                    class="at-sub-prompt-in ${s.require_submission ? '' : 'hidden'} w-full min-w-0 px-2 py-1 rounded-lg bg-sky-50/70 border border-sky-200 text-[11px] font-bold">
                </div>
                <div class="space-y-1">
                  <span class="block text-[10px] font-extrabold text-amber-900">🗓️ 当日予定紐づけ</span>
                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    <select data-sub-dsmode-idx="${idx}" class="at-sub-dsmode-sel w-full min-w-0 max-w-full px-2 py-1 rounded-lg bg-amber-50/70 border border-amber-200 text-[11px] font-extrabold text-slate-800">
                      <option value="" ${curDsMode === '' ? 'selected' : ''}>なし</option>
                      <option value="plan" ${curDsMode === 'plan' ? 'selected' : ''}>🗓️ 外部練習・企画日</option>
                      <option value="event" ${curDsMode === 'event' ? 'selected' : ''}>🎤 本番イベント</option>
                    </select>
                    <input type="date" data-sub-dsdate-idx="${idx}" value="${esc(s.schedule_target_date || '')}" title="対象の実施日（未指定時は親タスク期限日）"
                      class="at-sub-dsdate-in ${curDsMode === 'plan' ? '' : 'hidden'} w-full min-w-0 max-w-full px-2 py-1 rounded-lg bg-white border border-amber-300 text-xs font-bold">
                  </div>
                </div>
              </div>
            </details>
          </div>
        `;
      }).join('') : '<p class="text-[10px] text-slate-400">サブタスクはまだありません</p>';

      subListEl.querySelectorAll('.at-sub-title-in').forEach(inp => inp.addEventListener('input', () => {
        const i = Number(inp.dataset.subTitleIdx);
        if (draftSubtasks[i]) draftSubtasks[i].title = inp.value;
      }));
      subListEl.querySelectorAll('.at-sub-due-in').forEach(inp => inp.addEventListener('change', () => {
        const i = Number(inp.dataset.subDueIdx);
        if (draftSubtasks[i]) draftSubtasks[i].due_date = inp.value || '';
      }));
      subListEl.querySelectorAll('.at-sub-desc-in').forEach(inp => inp.addEventListener('input', () => {
        const i = Number(inp.dataset.subDescIdx);
        if (draftSubtasks[i]) draftSubtasks[i].description = inp.value;
      }));
      subListEl.querySelectorAll('.at-sub-req-chk').forEach(chk => chk.addEventListener('change', () => {
        const i = Number(chk.dataset.subReqIdx);
        if (draftSubtasks[i]) draftSubtasks[i].require_submission = chk.checked;
        const promptEl = subListEl.querySelector(`.at-sub-prompt-in[data-sub-prompt-idx="${i}"]`);
        if (promptEl) promptEl.classList.toggle('hidden', !chk.checked);
      }));
      subListEl.querySelectorAll('.at-sub-prompt-in').forEach(inp => inp.addEventListener('input', () => {
        const i = Number(inp.dataset.subPromptIdx);
        if (draftSubtasks[i]) draftSubtasks[i].submission_prompt = inp.value;
      }));
      subListEl.querySelectorAll('.at-sub-dsmode-sel').forEach(sel => sel.addEventListener('change', () => {
        const i = Number(sel.dataset.subDsmodeIdx);
        const stObj = draftSubtasks[i];
        if (!stObj) return;
        const v = sel.value || '';
        const dateEl = subListEl.querySelector(`.at-sub-dsdate-in[data-sub-dsdate-idx="${i}"]`);
        if (v === 'plan') {
          stObj.action_type = 'day_schedule';
          stObj.schedule_target_type = 'plan';
          stObj.schedule_target_event_id = '';
          if (!stObj.schedule_target_date) {
            stObj.schedule_target_date = root.querySelector('#at-due')?.value || stObj.due_date || '';
          }
          if (dateEl) {
            dateEl.value = stObj.schedule_target_date;
            dateEl.classList.remove('hidden');
          }
        } else if (v === 'event') {
          stObj.action_type = 'day_schedule';
          stObj.schedule_target_type = 'event';
          stObj.schedule_target_date = '';
          if (dateEl) dateEl.classList.add('hidden');
        } else {
          stObj.action_type = '';
          stObj.schedule_target_type = '';
          stObj.schedule_target_date = '';
          stObj.schedule_target_event_id = '';
          if (dateEl) dateEl.classList.add('hidden');
        }
      }));
      subListEl.querySelectorAll('.at-sub-dsdate-in').forEach(inp => inp.addEventListener('change', () => {
        const i = Number(inp.dataset.subDsdateIdx);
        if (draftSubtasks[i]) draftSubtasks[i].schedule_target_date = inp.value || '';
      }));
      subListEl.querySelectorAll('.at-sub-asg-toggle').forEach(btn => btn.addEventListener('click', () => {
        const i = Number(btn.dataset.subAsgToggle);
        expandedSubAsgIdx = expandedSubAsgIdx === i ? -1 : i;
        renderSubList();
        if (expandedSubAsgIdx === i) {
          const card = subListEl.querySelector(`[data-sub-card-idx="${i}"]`);
          if (card) scrollModalBoxToReveal(card);
        }
      }));
      subListEl.querySelectorAll('.at-sub-asg-chk').forEach(chk => chk.addEventListener('change', () => {
        const i = Number(chk.dataset.subAsgIdx);
        if (!draftSubtasks[i]) return;
        const set = new Set(getSubtaskAssigneeIds(draftSubtasks[i]));
        if (chk.checked) set.add(chk.value);
        else set.delete(chk.value);
        draftSubtasks[i].assignee_ids = [...set];
        draftSubtasks[i].assignee_id = draftSubtasks[i].assignee_ids[0] || '';
        renderSubList();
      }));
      subListEl.querySelectorAll('.at-sub-adv-btn').forEach(b => b.addEventListener('click', () => {
        const i = Number(b.dataset.subAdvIdx);
        if (!draftSubtasks[i]) return;
        draftSubtasks[i].advisor_only = !draftSubtasks[i].advisor_only;
        markTaskDirty();
        renderSubList();
      }));
      subListEl.querySelectorAll('.at-sub-del-btn').forEach(b => b.addEventListener('click', async () => {
        const i = Number(b.dataset.subDelIdx);
        const targetSub = draftSubtasks[i];
        if (targetSub && String(targetSub.title || '').trim()) {
          const okSub = await openConfirmDialog({
            title: 'サブタスクの削除',
            message: `「${targetSub.title}」を削除しますか？`,
            confirmLabel: '削除する',
            cancelLabel: 'キャンセル',
            tone: 'danger',
            stackButtons: true
          });
          if (!okSub) return;
        }
        draftSubtasks.splice(i, 1);
        markTaskDirty();
        if (expandedSubAsgIdx === i) expandedSubAsgIdx = -1;
        else if (expandedSubAsgIdx > i) expandedSubAsgIdx -= 1;
        renderSubList();
      }));
    };
    renderSubList();

    const addSubtask = () => {
      const titleIn = root.querySelector('#at-sub-new-title');
      const dueIn = root.querySelector('#at-sub-new-due');
      const descIn = root.querySelector('#at-sub-new-desc');
      const reqChk = root.querySelector('#at-sub-new-req');
      const promptIn = root.querySelector('#at-sub-new-prompt');
      const dsModeSel = root.querySelector('#at-sub-new-ds-mode');
      const dsDateIn = root.querySelector('#at-sub-new-ds-date');
      const tVal = (titleIn?.value || '').trim();
      if (!tVal) return;
      const asgIds = [...newSubAssignees];
      const dsModeVal = dsModeSel?.value || '';
      draftSubtasks.push({
        id: genId('sub'),
        title: tVal,
        description: (descIn?.value || '').trim(),
        due_date: dueIn?.value || '',
        done: false,
        assignee_ids: asgIds,
        assignee_id: asgIds[0] || '',
        require_submission: Boolean(reqChk?.checked),
        submission_prompt: (promptIn?.value || '').trim(),
        submission_note: '',
        submission_url: '',
        verified_by: '',
        verified_at: null,
        advisor_comment: '',
        advisor_only: isAdvUser ? Boolean(newSubAdvisorOnly) : false,
        action_type: dsModeVal ? 'day_schedule' : '',
        schedule_target_type: dsModeVal,
        schedule_target_date: dsModeVal === 'plan' ? String(dsDateIn?.value || root.querySelector('#at-due')?.value || dueIn?.value || '').slice(0, 10) : '',
        schedule_target_event_id: ''
      });
      draftSubtasks = sortSubtasksByDueDate(draftSubtasks);
      if (titleIn) titleIn.value = '';
      if (dueIn) dueIn.value = '';
      if (descIn) descIn.value = '';
      if (reqChk) reqChk.checked = false;
      if (promptIn) { promptIn.value = ''; promptIn.classList.add('hidden'); }
      if (dsModeSel) dsModeSel.value = '';
      if (dsDateIn) { dsDateIn.value = ''; dsDateIn.classList.add('hidden'); }
      newSubAssignees = new Set();
      newSubAdvisorOnly = false;
      updateNewSubAdvBtnUI();
      showNewSubAsgPicker = false;
      root.querySelector('#at-sub-new-asg-picker')?.classList.add('hidden');
      updateNewSubAsgUI();
      renderSubList();
    };
    root.querySelector('#at-sub-add-btn')?.addEventListener('click', addSubtask);
    root.querySelector('#at-sub-new-title')?.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); addSubtask(); }
    });
    // スマホの決定（Enter）キーで意図せずフォーム全体が保存・送信されるのを防止
    form?.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.isComposing && e.target && e.target.tagName === 'INPUT' && e.target.id !== 'at-sub-new-title') {
        e.preventDefault();
      }
    });

    form?.addEventListener('submit', async e => {
      e.preventDefault();
      const title = (root.querySelector('#at-title')?.value || '').trim();
      if (!title) return;
      const saveBtn = root.querySelector('#at-save-btn');
      if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = '保存中...'; }
      try {
        const isNew = !base || isClone;
        const cleanedSubs = sortSubtasksByDueDate(
          draftSubtasks
            .map(s => {
              const asgIds = getSubtaskAssigneeIds(s);
              return {
                id: s.id || genId('sub'),
                title: String(s.title || '').trim(),
                description: String(s.description || '').trim(),
                due_date: s.due_date ? String(s.due_date).slice(0, 10) : '',
                offset_days: (s.offset_days !== undefined && s.offset_days !== null && s.offset_days !== '' && Number.isFinite(Number(s.offset_days))) ? Math.trunc(Number(s.offset_days)) : null,
                done: Boolean(s.done),
                assignee_ids: asgIds,
                assignee_id: asgIds[0] || '',
                done_by: s.done_by || '',
                done_at: s.done_at || null,
                require_submission: Boolean(s.require_submission),
                submission_prompt: String(s.submission_prompt || '').trim(),
                submission_note: String(s.submission_note || '').trim(),
                submission_url: String(s.submission_url || '').trim(),
                verified_by: s.verified_by || '',
                verified_at: s.verified_at || null,
                advisor_comment: String(s.advisor_comment || '').trim(),
                advisor_only: isAdvUser ? Boolean(s.advisor_only) : false,
                ...preserveExtendedSubtaskFields(s, { isClone: false, isAdvUser }),
                action_type: s.action_type === 'day_schedule' ? 'day_schedule' : '',
                schedule_target_type: ['event', 'plan'].includes(s.schedule_target_type) ? s.schedule_target_type : '',
                schedule_target_date: s.schedule_target_date ? String(s.schedule_target_date).slice(0, 10) : '',
                schedule_target_event_id: s.schedule_target_event_id ? String(s.schedule_target_event_id).trim() : ''
              };
            })
            .filter(s => s.title)
        );
        const pickedEventIds = [...initialEventIds];
        const effectiveParentAssignees = cleanedSubs.length > 0
          ? [...new Set([...initialAssignees, ...cleanedSubs.flatMap(s => s.assignee_ids || [])])]
          : [...initialAssignees];
        await saveAdminTaskRow({
          id: isNew ? genId('atask') : base.id,
          title,
          description: root.querySelector('#at-desc')?.value || '',
          category: root.querySelector('#at-cat')?.value || '',
          event_ids: pickedEventIds,
          event_id: pickedEventIds[0] || null,
          template_key: base?.template_key || null,
          fiscal_year: Number(root.querySelector('#at-fy')?.value) || curFY,
          due_date: root.querySelector('#at-due')?.value || null,
          priority: root.querySelector('#at-prio')?.value || 'normal',
          assignee_ids: effectiveParentAssignees,
          subtasks: cleanedSubs,
          status: isNew ? 'open' : base.status,
          completed_by: isNew ? null : base.completed_by,
          completed_at: isNew ? null : base.completed_at,
          require_submission: Boolean(root.querySelector('#at-req-sub')?.checked),
          submission_prompt: root.querySelector('#at-sub-prompt')?.value || '',
          submission_note: isNew ? '' : base.submission_note,
          submission_url: isNew ? '' : base.submission_url,
          verified_by: isNew ? null : base.verified_by,
          verified_at: isNew ? null : base.verified_at,
          advisor_comment: isNew ? '' : base.advisor_comment,
          advisor_only: isAdvUser ? Boolean(draftAdvisorOnly) : false
        }, isNew, isNew ? {} : {
          expectedUpdatedAt: base?.updated_at || null,
          baseTitle: base?.title || '',
          baseDueDate: base?.due_date || '',
          baseSubtaskCount: Array.isArray(base?.subtasks) ? base.subtasks.length : 0,
          preserveSubExecFields: !isNew
        });
        ui.beforeModalClose = null;
        closeModal(true);
        renderView();
        showToast(isClone ? '📋 過去タスクを今年度へ複製しました' : (isNew ? '✅ 事務タスクを作成しました' : '💾 事務タスクを更新しました'), 'success');
      } catch (err) {
        if (err?.code === 'CONFLICT' && !isNew && base?.id) {
          if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = '保存する'; }
          showActionToast('他の担当者が先にこのタスクを更新しました。最新状態を開き直して確認してください。', {
            actionLabel: '🔄 最新を開き直す',
            type: 'warn',
            durationMs: 9000,
            onAction: () => {
              const latest = (db.adminTasks || []).find(x => x && x.id === base.id);
              ui.beforeModalClose = null;
              closeModal(true);
              renderView();
              if (latest) openAdminTaskEditorModal(latest, { isClone: false });
            }
          });
          return;
        }
        if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = '保存する'; }
        showToast(`保存エラー：${err?.message || err}`, 'error');
      }
    });
  }, { wide: true });
}

/**
 * 過去タスクを「カテゴリ」または「本番イベント」単位で今年度へ一括複製するモーダル
 */
function openBulkCloneAdminTasksModal() {
  if (!canManageAdminTasks()) {
    showToast('一括複製は顧問・部長・副部長のみ行えます', 'warn');
    return;
  }
  const allTasks = (db.adminTasks || []).map(normalizeAdminTask).filter(Boolean);
  const categories = [...new Set(allTasks.map(t => t.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ja'));
  const events = typeof getEventsList === 'function' ? getEventsList() : (db.events || []);
  const eventIdsWithTasks = new Set(allTasks.flatMap(t => getAdminTaskEventIds(t)));
  const sourceEvents = [...events].filter(ev => eventIdsWithTasks.has(ev.id)).reverse();
  const curFY = getCurrentFiscalYear();
  const targetEventIds = new Set();

  openModal(`
    <form id="atask-bulk-clone-form" class="space-y-3">
      <div class="flex items-center justify-between gap-2">
        <h2 class="text-sm font-extrabold text-slate-900">📦 過去タスク一括呼び出し（カテゴリ／本番単位）</h2>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold">×</button>
      </div>
      <p class="text-[11px] text-slate-500">
        過去の定期演奏会やコンクール等のタスク一式を、サブタスク構造ごと新しい年度へまとめて複製します（完了状態・担当者・期日はリセットされます）。
      </p>

      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block text-[10px] font-extrabold text-slate-700 mb-1">コピー元の指定方法</label>
          <select id="bc-mode" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="category">🏷️ カテゴリ単位</option>
            <option value="event">🎤 本番イベント単位</option>
          </select>
        </div>
        <div>
          <label class="block text-[10px] font-extrabold text-slate-700 mb-1">コピー先の年度</label>
          <input id="bc-target-fy" type="number" min="2020" max="2040" value="${esc(curFY)}"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
      </div>

      <div id="bc-cat-wrap">
        <label class="block text-[10px] font-extrabold text-slate-700 mb-1">コピー元カテゴリ</label>
        <select id="bc-src-cat" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          <option value="">選択してください</option>
          ${categories.map(c => `<option value="${esc(c)}">${esc(c)}（${allTasks.filter(t => t.category === c).length}件）</option>`).join('')}
        </select>
      </div>

      <div id="bc-ev-wrap" class="hidden">
        <label class="block text-[10px] font-extrabold text-slate-700 mb-1">コピー元の本番イベント</label>
        <select id="bc-src-ev" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          <option value="">選択してください</option>
          ${sourceEvents.map(ev => `<option value="${esc(ev.id)}">${esc(ev.date)} ${esc(ev.name)}（${allTasks.filter(t => isAdminTaskLinkedToEvent(t, ev.id)).length}件）</option>`).join('')}
        </select>
      </div>

      <div>
        <label class="block text-[10px] font-extrabold text-slate-700 mb-1">コピー先で紐づける本番イベント（任意・複数選択可）</label>
        ${renderMultiEventPickerHTML(events, targetEventIds, 'bc-tev', { emptyLabel: '紐づけない（複数チェック可）' })}
      </div>

      <div id="bc-preview" class="p-3 rounded-2xl bg-slate-50 border border-slate-200 sm:max-h-44 sm:overflow-y-auto overscroll-contain text-[11px] text-slate-600">
        コピー元を選ぶと対象タスクが表示されます。
      </div>

      <button type="submit" id="bc-run-btn" disabled
        class="w-full py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-extrabold shadow-sm">
        📦 選択したタスクを一括複製する
      </button>
    </form>
  `, root => {
    const modeSel = root.querySelector('#bc-mode');
    const catWrap = root.querySelector('#bc-cat-wrap');
    const evWrap = root.querySelector('#bc-ev-wrap');
    const srcCat = root.querySelector('#bc-src-cat');
    const srcEv = root.querySelector('#bc-src-ev');
    const previewEl = root.querySelector('#bc-preview');
    const runBtn = root.querySelector('#bc-run-btn');
    let matchedTasks = [];
    bindMultiEventPicker(root, 'bc-tev', events, targetEventIds, null, { emptyLabel: '紐づけない（複数チェック可）' });

    const updatePreview = () => {
      const mode = modeSel.value;
      if (mode === 'category') {
        catWrap.classList.remove('hidden');
        evWrap.classList.add('hidden');
        const c = srcCat.value;
        matchedTasks = c ? allTasks.filter(t => t.category === c) : [];
      } else {
        catWrap.classList.add('hidden');
        evWrap.classList.remove('hidden');
        const eid = srcEv.value;
        matchedTasks = eid ? allTasks.filter(t => isAdminTaskLinkedToEvent(t, eid)) : [];
      }
      if (!matchedTasks.length) {
        previewEl.innerHTML = '<p class="text-slate-400">対象タスクがありません。</p>';
        runBtn.disabled = true;
        return;
      }
      runBtn.disabled = false;
      previewEl.innerHTML = `
        <p class="font-extrabold text-indigo-900 mb-1.5">対象：${matchedTasks.length}件（チェックを外すと除外できます）</p>
        <div class="space-y-1">
          ${matchedTasks.map(t => `
            <label class="flex items-center gap-2 p-1.5 rounded-xl bg-white border border-slate-200 cursor-pointer">
              <input type="checkbox" class="bc-item-chk rounded text-indigo-600" value="${esc(t.id)}" checked>
              <span class="font-bold text-slate-800 flex-1 truncate">${esc(t.title)}</span>
              ${t.subtasks.length ? `<span class="text-[10px] text-slate-400 shrink-0">子${t.subtasks.length}</span>` : ''}
            </label>
          `).join('')}
        </div>
      `;
    };

    modeSel.addEventListener('change', updatePreview);
    srcCat.addEventListener('change', updatePreview);
    srcEv.addEventListener('change', updatePreview);

    root.querySelector('#atask-bulk-clone-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const pickedIds = new Set([...root.querySelectorAll('.bc-item-chk:checked')].map(c => c.value));
      const targets = matchedTasks.filter(t => pickedIds.has(t.id));
      if (!targets.length) {
        showToast('複製するタスクを1件以上選択してください', 'warn');
        return;
      }
      const targetFY = Number(root.querySelector('#bc-target-fy')?.value) || curFY;
      const pickedTargetEvIds = [...targetEventIds];
      const targetEvId = pickedTargetEvIds[0] || null;
      runBtn.disabled = true;
      runBtn.textContent = `複製中（${targets.length}件）...`;
      try {
        const nowIso = new Date().toISOString();
        const isAdvUser = typeof isAdvisor === 'function' && isAdvisor();
        const buildRows = includeMultiCols => targets.map(t => {
          const r = {
            id: genId('atask'),
            title: t.title,
            description: t.description,
            category: t.category,
            event_id: targetEvId,
            fiscal_year: targetFY,
            due_date: null,
            priority: t.priority,
            assignee_ids: [],
            subtasks: t.subtasks.map(s => ({
              id: genId('sub'),
              title: s.title,
              description: s.description || '',
              due_date: '',
              done: false,
              assignee_ids: [],
              assignee_id: '',
              require_submission: Boolean(s.require_submission),
              submission_prompt: s.submission_prompt || '',
              advisor_only: isAdvUser ? Boolean(s.advisor_only) : false,
              ...preserveExtendedSubtaskFields(s, { isClone: true, isAdvUser }),
              action_type: s.action_type === 'day_schedule' ? 'day_schedule' : '',
              schedule_target_type: ['event', 'plan'].includes(s.schedule_target_type) ? s.schedule_target_type : '',
              schedule_target_date: '',
              schedule_target_event_id: ''
            })),
            require_submission: Boolean(t.require_submission),
            submission_prompt: t.submission_prompt || '',
            submission_note: '',
            submission_url: '',
            verified_by: null,
            verified_at: null,
            advisor_comment: '',
            advisor_only: isAdvUser ? Boolean(t.advisor_only) : false,
            status: 'open',
            completed_by: null,
            completed_at: null,
            created_by: currentUser?.id || null,
            created_at: nowIso,
            updated_at: nowIso
          };
          if (includeMultiCols) {
            r.event_ids = pickedTargetEvIds;
            r.template_key = t.template_key || null;
          }
          return r;
        });
        const rows = buildRows(true);
        if (typeof markLocalWrite === 'function') markLocalWrite();
        let { data, error } = await sb.from('admin_tasks').insert(rows).select();
        if (error && /event_ids|template_key|PGRST204/i.test(String(error.message || error.code || ''))) {
          const fallbackRows = buildRows(false);
          const retry = await sb.from('admin_tasks').insert(fallbackRows).select();
          data = retry.data ? retry.data.map(r => ({ ...r, event_ids: pickedTargetEvIds })) : null;
          error = retry.error;
        }
        if (error) throw error;
        (data || rows).forEach(r => {
          db.adminTasks = upsertByIdInArray(db.adminTasks, r, 'id', true);
        });
        closeModal(true);
        ui.adminTaskTab = 'all';
        renderView();
        showToast(`📦 ${rows.length}件のタスクを ${targetFY}年度へ一括複製しました！`, 'success');
      } catch (err) {
        runBtn.disabled = false;
        runBtn.textContent = '📦 選択したタスクを一括複製する';
        showToast(`一括複製エラー：${err?.message || err}`, 'error');
      }
    });
  }, { wide: true });
}

function getFiscalYearFromDateStr(dateStr) {
  return calcFiscalYearFromISO(dateStr);
}

let _atTplModalLoading = false;
async function openAdminTaskTemplateModal(opts = {}) {
  if (!canManageAdminTasks()) {
    showToast('事務タスクの作成権限がありません（顧問・部長・副部長のみ）', 'error');
    return;
  }
  if (typeof buildAdminTaskTemplateItems !== 'function' || typeof getEffectiveAdminTaskTemplates !== 'function') {
    showToast('テンプレート定義の読み込みに失敗しました', 'error');
    return;
  }
  if (_atTplModalLoading) return;
  if (typeof ensureAdminTaskTemplatesLoaded === 'function' && !db.adminTaskTemplatesLoaded) {
    _atTplModalLoading = true;
    openModal('<div role="status" class="p-6 text-center text-xs font-bold text-slate-600"><span class="inline-block w-4 h-4 rounded-full border-2 border-indigo-200 border-t-indigo-600 animate-spin mr-1.5 align-middle"></span>テンプレートを読み込み中…</div>', null, { dirtyGuard: false });
    try {
      await ensureAdminTaskTemplatesLoaded();
    } catch (err) {
      _atTplModalLoading = false;
      openModal(`<div class="p-5 text-center space-y-3"><p class="text-xs font-bold text-rose-700">テンプレートの読み込みに失敗しました：${esc(err?.message || '通信エラー')}</p><div class="flex justify-center gap-2"><button type="button" data-close-modal="1" class="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-extrabold">閉じる</button><button type="button" id="at-tpl-retry-btn" class="px-3 py-2 rounded-xl bg-indigo-600 text-white text-xs font-extrabold">🔄 再試行</button></div></div>`, body => {
        body.querySelector('#at-tpl-retry-btn')?.addEventListener('click', () => openAdminTaskTemplateModal(opts));
      }, { dirtyGuard: false });
      return;
    } finally {
      _atTplModalLoading = false;
    }
  } else if (typeof ensureAdminTaskTemplatesLoaded === 'function') {
    await ensureAdminTaskTemplatesLoaded();
  }

  const events = typeof getEventsList === 'function' ? getEventsList() : (db.events || []);
  const activeMembers = getActiveAssignableMembers();
  const isAdvUser = typeof isAdvisor === 'function' && isAdvisor();
  const templates = getEffectiveAdminTaskTemplates();
  const visibleTemplates = templates.filter(t => isAdvUser || !t.advisor_only);
  const commonItems = typeof getEffectiveAdminTaskCommonItems === 'function'
    ? getEffectiveAdminTaskCommonItems()
    : (window.ADMIN_TASK_COMMON_ITEMS || []);
  const eventTemplates = visibleTemplates.filter(t => t.group === 'event');
  const spotTemplates = visibleTemplates.filter(t => t.group === 'spot');
  const dailyTemplates = visibleTemplates.filter(t => t.group === 'daily');
  const advisorTemplates = visibleTemplates.filter(t => t.group === 'advisor');
  const isCustomized = typeof hasCustomAdminTaskTemplates === 'function' && hasCustomAdminTaskTemplates();

  const openExistingTasks = (db.adminTasks || [])
    .map(normalizeAdminTask)
    .filter(t => t && t.status === 'open' && (isAdvUser || !t.advisor_only));
  const initTargetTask = opts.targetTaskId
    ? (openExistingTasks.find(t => t.id === opts.targetTaskId) || null)
    : null;

  const initEventIdsArr = Array.isArray(opts.eventIds)
    ? opts.eventIds.map(String).filter(Boolean)
    : (opts.eventId ? [String(opts.eventId)] : (initTargetTask ? getAdminTaskEventIds(initTargetTask) : []));
  const selectedEventIds = new Set(initEventIdsArr);
  const initEv = initEventIdsArr[0] ? events.find(e => e.id === initEventIdsArr[0]) : null;
  const initEventName = String(opts.eventName || initEv?.name || '').trim();
  const rawInitKey = opts.templateKey
    || initTargetTask?.template_key
    || (initTargetTask ? inferAdminTaskTemplateKey(`${initTargetTask.title || ''} ${initTargetTask.category || ''}`, { includeAdvisorOnly: isAdvUser }) : '')
    || (initEventName ? inferAdminTaskTemplateKey(initEventName, { includeAdvisorOnly: isAdvUser }) : 'regular_concert');
  const initTpl = visibleTemplates.find(t => t.key === rawInitKey) || visibleTemplates[0] || getAdminTaskTemplateByKey('regular_concert');
  const initBaseDateRaw = String(opts.baseDate || initTargetTask?.due_date || initEv?.date || '').slice(0, 10);
  const initBaseDate = initBaseDateRaw || (
    initTpl.key === 'kobunren_chorus' && typeof suggestKobunrenDefaultDateISO === 'function'
      ? suggestKobunrenDefaultDateISO(getCurrentFiscalYear())
      : ''
  );
  const initCohortsLabel = typeof formatMusicDeptCohortsLabel === 'function'
    ? formatMusicDeptCohortsLabel(getFiscalYearFromDateStr(initBaseDate))
    : '7・8・9期生';
  const initTitle = initTargetTask
    ? initTargetTask.title
    : (selectedEventIds.size > 1
        ? `${initTpl.label} 準備`
        : (initEventName
            ? `${initEventName} 準備`
            : (initTpl.dateMode === 'none' ? initTpl.label : `${initTpl.label} 準備`)));

  openModal(`
    <form id="atask-tpl-form" class="space-y-3">
      <div class="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
        <div>
          <h3 class="text-sm font-extrabold text-slate-900">🧩 イベント別テンプレートから一括作成・照合追加</h3>
          <p class="text-[10px] font-bold text-slate-500 mt-0.5">新規作成、または進行中タスクと照合して既存期限を残したまま不足項目のみ追加できます</p>
        </div>
        <button type="button" data-close-modal="1" class="w-7 h-7 rounded-full bg-slate-100 text-slate-500 font-bold shrink-0">×</button>
      </div>

      ${openExistingTasks.length ? `
        <div>
          <label class="block text-[10px] font-extrabold text-slate-700 mb-1">🔗 照合・追加先の進行中タスク（任意）</label>
          <select id="tpl-target-task-sel" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="">＋ 新規の親タスクとして作成（自動照合あり）</option>
            <option value="__force_new__">＋ 強制的に新規タスクとして作成</option>
            ${openExistingTasks.map(tk => `<option value="${esc(tk.id)}" ${initTargetTask?.id === tk.id ? 'selected' : ''}>♻️ ${esc(tk.title)}${tk.due_date ? `（基準日: ${esc(tk.due_date)}）` : ''}［子${tk.subtasks.length}件］</option>`).join('')}
          </select>
        </div>
      ` : ''}

      <div id="tpl-existing-banner" class="hidden p-2.5 rounded-2xl bg-amber-50 border border-amber-300 space-y-1.5 text-[11px]">
        <p class="font-extrabold text-amber-950" id="tpl-existing-banner-text"></p>
        <label class="flex items-center gap-2 font-bold text-amber-900 cursor-pointer">
          <input id="tpl-opt-recalc-undone" type="checkbox" class="rounded text-amber-600">
          <span>本番日変更時のみ：既存の「未完了」サブタスクの期限もテンプレ日数で再計算する（通常はOFF＝既に入っている期限をそのまま使う）</span>
        </label>
      </div>

      <div class="space-y-2">
        <div>
          <label class="block text-[10px] font-extrabold text-slate-700 mb-1">🎤 紐づける本番（任意・複数選択可：アンコンの複数チーム・複数日程を1タスクで管理できます）</label>
          ${renderMultiEventPickerHTML(events, selectedEventIds, 'tpl-ev', { emptyLabel: '本番を選ばず手動入力（複数チェックで共通タスク化）' })}
        </div>
        <div>
          <div class="flex items-center justify-between gap-2 mb-1">
            <label class="block text-[10px] font-extrabold text-slate-700">📂 テンプレート種別 *${isCustomized ? ' <span class="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[9px] font-extrabold">編集済</span>' : ''}</label>
            <button type="button" id="tpl-edit-open-btn"
              class="px-2 py-0.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 text-[10px] font-extrabold transition shrink-0">
              ✏️ テンプレ編集
            </button>
          </div>
          <select id="tpl-type-sel" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-indigo-200 text-xs font-bold">
            ${eventTemplates.length ? `<optgroup label="🎤 本番・行事（本番日から逆算）">
              ${eventTemplates.map(t => `<option value="${esc(t.key)}" ${t.key === initTpl.key ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}
            </optgroup>` : ''}
            ${spotTemplates.length ? `<optgroup label="🎓 スポット（実施日から逆算）">
              ${spotTemplates.map(t => `<option value="${esc(t.key)}" ${t.key === initTpl.key ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}
            </optgroup>` : ''}
            ${dailyTemplates.length ? `<optgroup label="📌 通年（期限なしチェックリスト）">
              ${dailyTemplates.map(t => `<option value="${esc(t.key)}" ${t.key === initTpl.key ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}
            </optgroup>` : ''}
            ${(isAdvUser && advisorTemplates.length) ? `<optgroup label="🔒 顧問専用（会計・保護者会・基準日から逆算）">
              ${advisorTemplates.map(t => `<option value="${esc(t.key)}" ${t.key === initTpl.key ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}
            </optgroup>` : ''}
          </select>
        </div>
      </div>

      <div id="tpl-kobunren-opts" class="hidden p-2.5 rounded-2xl bg-violet-50/80 border border-violet-200 space-y-1.5 text-[11px]">
        <p class="font-extrabold text-violet-950">🎶 高文連・県高等学校合唱祭 オプション</p>
        <label id="tpl-kb-autoevent-wrap" class="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
          <input id="tpl-kb-autoevent" type="checkbox" ${opts.autoCreateEventIfEmpty ? 'checked' : ''} class="rounded text-indigo-600">
          <span>本番予定「神奈川県高等学校合唱祭（高文連）」も同時作成して紐づける</span>
        </label>
        <label class="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
          <input id="tpl-kb-dispatch" type="checkbox" class="rounded text-indigo-600">
          <span>全国高総文祭 派遣選考エントリーあり（当日12:00 楽譜原本3部提出）</span>
        </label>
        ${isAdvUser ? `
          <label class="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
            <input id="tpl-kb-award" type="checkbox" class="rounded text-amber-600">
            <span>🔒 上位・全国相当結果の表彰対応を含める（管理職報告・Classroom原本回収）</span>
          </label>
        ` : ''}
        <div class="flex items-center gap-2 flex-wrap pt-0.5">
          <label for="tpl-kb-cohorts" class="text-[10px] font-extrabold text-slate-600 shrink-0">対象 音楽科3学年期生:</label>
          <input id="tpl-kb-cohorts" type="text" value="${esc(initCohortsLabel)}" placeholder="例：7・8・9期生"
            class="flex-1 min-w-[120px] px-2.5 py-1 rounded-lg bg-white border border-violet-200 text-xs font-bold">
        </div>
      </div>

      <div id="tpl-clubtrial-opts" class="hidden p-2.5 rounded-2xl bg-sky-50/80 border border-sky-200 space-y-2 text-[11px]">
        <label id="tpl-opt-obon-wrap" class="flex items-center gap-2 font-bold text-sky-950 cursor-pointer">
          <input id="tpl-opt-obon" type="checkbox" checked class="rounded text-sky-600">
          <span>お盆・閉庁期間（8/10〜8/16）の期限を閉庁日前（8/9）へ自動前倒しする</span>
        </label>
        <button type="button" id="tpl-open-ct-handover" class="min-h-[36px] px-3 py-1 rounded-xl bg-white hover:bg-sky-100 border border-sky-300 text-sky-900 text-[11px] font-extrabold">
          📚 前回（8月回・前年度）の広報資産・振り返りを参照
        </button>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div class="sm:col-span-2">
          <label class="block text-[10px] font-extrabold text-slate-700 mb-1">親タスク名 *</label>
          <input id="tpl-title" type="text" required maxlength="80" value="${esc(initTitle)}"
            placeholder="例：第○回定期演奏会 準備"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div id="tpl-date-wrap">
          <label id="tpl-date-label" class="block text-[10px] font-extrabold text-slate-700 mb-1">本番日（逆算基準日）</label>
          <input id="tpl-base-date" type="date" value="${esc(initBaseDate)}"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
      </div>

      <div class="p-2.5 rounded-2xl bg-indigo-50/70 border border-indigo-200/80 space-y-1.5">
        <label id="tpl-opt-common-wrap" class="flex items-center gap-2 text-[11px] font-bold text-slate-800 cursor-pointer">
          <input id="tpl-opt-common" type="checkbox" ${initTpl.includeCommonDefault ? 'checked' : ''} class="rounded text-indigo-600">
          <span>共通タスク（${commonItems.length}件）を含める</span>
        </label>
        <label class="flex items-center gap-2 text-[11px] font-bold text-slate-800 cursor-pointer">
          <input id="tpl-opt-auto-assign" type="checkbox" checked class="rounded text-indigo-600">
          <span>役職（顧問・部長/副部長・学指揮・パーリー）から初期担当者を自動割当する</span>
        </label>
        <label class="flex items-center gap-2 text-[11px] font-bold text-slate-800 cursor-pointer">
          <input id="tpl-opt-submission" type="checkbox" checked class="rounded text-indigo-600">
          <span>申込確認・校正など重要工程の「提出必須（顧問確認）」を初期ONにする</span>
        </label>
      </div>

      <div class="space-y-1.5">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <p class="text-[11px] font-extrabold text-slate-700">
            📋 生成するサブタスク（<span id="tpl-selected-count">0</span>件選択中）
            <span class="text-[10px] font-normal text-slate-500 ml-1">不要な項目はチェックを外してください</span>
          </p>
          <div class="flex items-center gap-1">
            <button type="button" id="tpl-check-all" class="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-extrabold">全選択</button>
            <button type="button" id="tpl-uncheck-all" class="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-extrabold">全解除</button>
          </div>
        </div>
        <div id="tpl-items-list" class="space-y-1.5"></div>
      </div>

      <div class="sticky bottom-0 z-20 -mx-4 px-4 sm:-mx-6 sm:px-6 bg-white flex items-center gap-2 pt-2.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] border-t border-slate-200">
        <button type="button" data-close-modal="1" class="px-4 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold">
          キャンセル
        </button>
        <button type="submit" id="tpl-submit-btn"
          class="flex-1 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-extrabold shadow-sm">
          🧩 この内容で事務タスクを作成
        </button>
      </div>
    </form>
  `, root => {
    const typeSel = root.querySelector('#tpl-type-sel');
    const targetTaskSel = root.querySelector('#tpl-target-task-sel');
    const titleInp = root.querySelector('#tpl-title');
    const dateWrap = root.querySelector('#tpl-date-wrap');
    const dateLabel = root.querySelector('#tpl-date-label');
    const baseDateInp = root.querySelector('#tpl-base-date');
    const commonWrap = root.querySelector('#tpl-opt-common-wrap');
    const optCommon = root.querySelector('#tpl-opt-common');
    const optAutoAssign = root.querySelector('#tpl-opt-auto-assign');
    const optSubmission = root.querySelector('#tpl-opt-submission');
    const listEl = root.querySelector('#tpl-items-list');
    const countEl = root.querySelector('#tpl-selected-count');
    const submitBtn = root.querySelector('#tpl-submit-btn');
    const existingBanner = root.querySelector('#tpl-existing-banner');
    const existingBannerText = root.querySelector('#tpl-existing-banner-text');
    const optRecalcUndone = root.querySelector('#tpl-opt-recalc-undone');
    const kbOptsWrap = root.querySelector('#tpl-kobunren-opts');
    const kbAutoEventWrap = root.querySelector('#tpl-kb-autoevent-wrap');
    const kbAutoEventChk = root.querySelector('#tpl-kb-autoevent');
    const kbDispatchChk = root.querySelector('#tpl-kb-dispatch');
    const kbAwardChk = root.querySelector('#tpl-kb-award');
    const kbCohortsInp = root.querySelector('#tpl-kb-cohorts');
    const ctOptsWrap = root.querySelector('#tpl-clubtrial-opts');
    const optObonWrap = root.querySelector('#tpl-opt-obon-wrap');
    const optObon = root.querySelector('#tpl-opt-obon');

    let currentItems = [];
    let userEditedTitle = false;
    let userEditedCohorts = false;

    const syncCohortsLabelIfAuto = () => {
      if (!userEditedCohorts && kbCohortsInp && typeof formatMusicDeptCohortsLabel === 'function') {
        kbCohortsInp.value = formatMusicDeptCohortsLabel(getFiscalYearFromDateStr(baseDateInp.value));
      }
    };

    const findExistingTaskForTemplate = (tplKey, baseDate, evIds) => {
      const explicitId = targetTaskSel ? String(targetTaskSel.value || '') : '';
      if (explicitId === '__force_new__') return null;
      if (explicitId) {
        return openExistingTasks.find(t => t.id === explicitId) || null;
      }
      const fy = getFiscalYearFromDateStr(baseDate);
      const list = (db.adminTasks || []).map(normalizeAdminTask).filter(Boolean);
      const byKey = findExistingTemplateTask(list, tplKey, fy, evIds);
      if (byKey) return byKey;
      // template_key 未設定の進行中タスクでもタイトル/カテゴリ推定キーが一致すれば照合候補にする
      if (typeof inferAdminTaskTemplateKey === 'function') {
        const openNoKey = list.filter(t => t && t.status === 'open' && !t.template_key && (isAdvUser || !t.advisor_only));
        const evIdSet = new Set((evIds || []).map(String));
        if (evIdSet.size > 0) {
          const evMatch = openNoKey.find(t => getAdminTaskEventIds(t).some(eid => evIdSet.has(eid)));
          if (evMatch) return evMatch;
        }
        return openNoKey.find(t =>
          Number(t.fiscal_year) === Number(fy) &&
          inferAdminTaskTemplateKey(`${t.title || ''} ${t.category || ''}`, { includeAdvisorOnly: isAdvUser }) === tplKey
        ) || null;
      }
      return null;
    };

    const getMatchMapForExisting = existingTask => {
      const map = new Map();
      if (!existingTask) return map;
      const usedIds = new Set();
      for (const it of currentItems) {
        const matched = findMatchingExistingSubtask(it, existingTask.subtasks || [], usedIds);
        if (matched) {
          map.set(it.idx, matched);
          usedIds.add(String(matched?.id || matched?.item_key || matched?.title || ''));
        }
      }
      return map;
    };

    const updateCount = () => {
      const existingTask = findExistingTaskForTemplate(typeSel.value, baseDateInp.value, [...selectedEventIds]);
      const matchMap = getMatchMapForExisting(existingTask);
      const newCount = currentItems.filter(it => it.checked && !matchMap.has(it.idx)).length;
      if (countEl) countEl.textContent = String(currentItems.filter(it => it.checked && !matchMap.has(it.idx)).length);
      if (submitBtn) {
        if (existingTask) {
          const canRun = newCount > 0 || Boolean(optRecalcUndone?.checked && baseDateInp.value);
          submitBtn.disabled = !canRun;
          submitBtn.textContent = newCount > 0
            ? `♻️ 未登録の ${newCount}件を追加マージ（既存期限保持）`
            : (optRecalcUndone?.checked && baseDateInp.value ? '📅 既存未完了タスクの期限を再計算' : '追加できる未登録項目はありません');
        } else {
          submitBtn.disabled = currentItems.filter(it => it.checked).length === 0;
          submitBtn.textContent = '🧩 この内容で事務タスクを作成';
        }
      }
    };

    const renderPreviewRows = () => {
      const tpl = getAdminTaskTemplateByKey(typeSel.value);
      const isNoneDate = tpl.dateMode === 'none';
      const isKb = tpl.key === 'kobunren_chorus';
      const isCt = tpl.key === 'club_trial_summer' || tpl.key === 'club_trial_autumn';
      if (kbOptsWrap) kbOptsWrap.classList.toggle('hidden', !isKb);
      if (kbAutoEventWrap) kbAutoEventWrap.classList.toggle('hidden', !isKb || selectedEventIds.size > 0);
      if (ctOptsWrap) ctOptsWrap.classList.toggle('hidden', !isCt);
      if (optObonWrap) optObonWrap.classList.toggle('hidden', !tpl.supportsObonShift);

      const existingTask = findExistingTaskForTemplate(tpl.key, baseDateInp.value, [...selectedEventIds]);
      const matchMap = getMatchMapForExisting(existingTask);
      if (existingBanner && existingBannerText) {
        if (existingTask) {
          existingBanner.classList.remove('hidden');
          existingBannerText.textContent = `♻️ 進行中タスク「${existingTask.title}」（${existingTask.fiscal_year}年度）と照合中。登録済み項目は既存期限をそのまま保持し、未登録項目のみ追加します。`;
        } else {
          existingBanner.classList.add('hidden');
        }
      }

      if (dateLabel) {
        dateLabel.textContent = tpl.key === 'hall_practice'
          ? '実施日（ホール練・外部練習・企画日／逆算基準日）'
          : (tpl.dateMode === 'lesson'
              ? '実施日・レッスン日（逆算基準日）'
              : (isNoneDate ? '期限基準日（任意）' : '本番日（逆算基準日）'));
      }
      if (commonWrap) {
        commonWrap.classList.toggle('hidden', tpl.dateMode !== 'event');
      }
      if (dateWrap) {
        dateWrap.classList.toggle('opacity-60', isNoneDate);
      }

      if (!currentItems.length) {
        listEl.innerHTML = '<p class="text-[11px] text-slate-400 p-3 text-center">項目がありません</p>';
        updateCount();
        return;
      }

      let lastPhaseLbl = '';
      const submitLabels = window.ADMIN_TASK_SUBMIT_METHOD_LABELS || {};
      listEl.innerHTML = currentItems.map((it, i) => {
        const matchedSub = matchMap.get(it.idx) || null;
        const isDupExisting = Boolean(matchedSub);
        const matchedDueText = matchedSub ? (matchedSub.due_date || '期限未設定') : '';
        const phaseHeader = (it.phase_label && it.phase_label !== lastPhaseLbl)
          ? `<div class="pt-2 pb-0.5 px-1 text-[10px] font-extrabold text-indigo-800 border-b border-indigo-100">${esc(it.phase_label)}</div>`
          : '';
        if (it.phase_label) lastPhaseLbl = it.phase_label;
        const offsetText = formatTemplateOffsetLabel(it.offset_days);
        const assigneeNames = (it.assignee_ids || [])
          .map(uid => resolveMemberDisplayName(uid, ''))
          .filter(Boolean);
        return `
          ${phaseHeader}
          <div class="p-2.5 rounded-2xl border ${(it.checked && !isDupExisting) ? 'bg-white border-slate-200' : 'bg-slate-50 border-slate-200/60 opacity-60'} space-y-1.5 transition" data-tpl-row="${i}">
            <div class="flex flex-col sm:flex-row sm:items-center gap-2">
              <div class="flex items-start gap-2 min-w-0 flex-1">
                <input type="checkbox" data-tpl-chk="${i}" ${it.checked && !isDupExisting ? 'checked' : ''} ${isDupExisting ? 'disabled' : ''} class="tpl-item-chk mt-1 w-4 h-4 rounded text-indigo-600 shrink-0">
                <div class="min-w-0 flex-1 space-y-1">
                  <div class="flex items-center gap-1 flex-wrap">
                    <span class="px-1.5 py-0.5 rounded text-[9px] font-extrabold ${it.is_common ? 'bg-slate-100 text-slate-700' : 'bg-indigo-100 text-indigo-900'}">${it.is_common ? '共通' : '固有'}</span>
                    ${isDupExisting ? `<span class="px-1.5 py-0.5 rounded bg-amber-200 text-amber-950 text-[9px] font-extrabold">登録済（既存期限: ${esc(matchedDueText)} を保持）</span>` : ''}
                    ${it.is_conditional ? '<span class="px-1.5 py-0.5 rounded bg-purple-100 text-purple-900 text-[9px] font-extrabold">条件付</span>' : ''}
                    ${it.obon_shifted ? `<span class="px-1.5 py-0.5 rounded bg-sky-100 text-sky-900 text-[9px] font-extrabold">📅 閉庁前倒し（元 ${esc(it.original_due_date)}）</span>` : ''}
                    ${(isAdvUser && it.advisor_only) ? '<span class="px-1.5 py-0.5 rounded bg-rose-100 text-rose-900 text-[9px] font-extrabold">🔒 顧問のみ</span>' : ''}
                    <span class="px-1.5 py-0.5 rounded bg-violet-50 text-violet-800 text-[9px] font-extrabold">👤 ${esc(it.owner_role_label)}${assigneeNames.length ? `（${esc(assigneeNames.slice(0, 2).join('・'))}${assigneeNames.length > 2 ? `ほか${assigneeNames.length - 2}` : ''}）` : ''}</span>
                    <span class="px-1.5 py-0.5 rounded bg-amber-50 text-amber-900 text-[9px] font-extrabold">⏱️ ${esc(offsetText)}${it.due_time ? ` ${esc(it.due_time)}` : ''}</span>
                    ${it.submit_method ? `<span class="px-1.5 py-0.5 rounded bg-sky-100 text-sky-900 text-[9px] font-extrabold">${esc(submitLabels[it.submit_method] || it.submit_method)}</span>` : ''}
                    ${(Array.isArray(it.checklist) && it.checklist.length) ? `<span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[9px] font-extrabold">☑️ 子${it.checklist.length}件</span>` : ''}
                    ${(isAdvUser && it.accounting_meta) ? '<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[9px] font-extrabold">💴 会計連動</span>' : ''}
                    ${it.action_type === 'day_schedule' ? '<span class="px-1.5 py-0.5 rounded bg-amber-400 text-navy-950 text-[9px] font-extrabold">🗓️ 当日予定作成と連携</span>' : ''}
                    ${it.require_submission ? '<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[9px] font-extrabold">📝 提出必須</span>' : ''}
                  </div>
                  <p class="text-xs font-extrabold text-slate-900 break-words">${esc(it.title)}</p>
                  ${it.completion_criteria ? `<p class="text-[10px] text-emerald-900 leading-relaxed break-words">✅ ${esc(it.completion_criteria)}</p>` : (it.note ? `<p class="text-[10px] text-slate-500 leading-relaxed break-words">${esc(it.note)}</p>` : '')}
                  ${it.attachment_location ? `<p class="text-[10px] text-sky-800 break-words">📁 ${esc(it.attachment_location)}</p>` : ''}
                </div>
              </div>
              <div class="w-full sm:w-auto sm:shrink-0 pl-6 sm:pl-0">
                <input type="date" data-tpl-date="${i}" value="${esc(it.due_date || '')}" ${isDupExisting ? 'disabled' : ''}
                  class="tpl-item-date w-full sm:w-auto min-h-[44px] sm:min-h-[34px] px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-bold text-slate-700">
              </div>
            </div>
          </div>
        `;
      }).join('');

      listEl.querySelectorAll('.tpl-item-chk').forEach(chk => chk.addEventListener('change', () => {
        const idx = Number(chk.dataset.tplChk);
        if (currentItems[idx]) {
          currentItems[idx].checked = chk.checked;
          const row = listEl.querySelector(`[data-tpl-row="${idx}"]`);
          if (row) {
            row.className = `p-2.5 rounded-2xl border ${chk.checked ? 'bg-white border-slate-200' : 'bg-slate-50 border-slate-200/60 opacity-60'} space-y-1.5 transition`;
          }
          updateCount();
        }
      }));

      listEl.querySelectorAll('.tpl-item-date').forEach(inp => inp.addEventListener('change', () => {
        const idx = Number(inp.dataset.tplDate);
        if (currentItems[idx]) currentItems[idx].due_date = inp.value || '';
      }));

      updateCount();
    };

    const rebuildItems = () => {
      const tpl = getAdminTaskTemplateByKey(typeSel.value);
      currentItems = buildAdminTaskTemplateItems(tpl.key, baseDateInp.value, {
        includeCommon: tpl.dateMode === 'event' ? optCommon.checked : false,
        autoAssignByRole: optAutoAssign.checked,
        presetSubmission: optSubmission.checked,
        includeAdvisorOnly: isAdvUser,
        activeMembers,
        obonShift: Boolean(tpl.supportsObonShift && optObon?.checked),
        enabledConditions: {
          dispatch: Boolean(kbDispatchChk?.checked),
          award: Boolean(isAdvUser && kbAwardChk?.checked)
        },
        musicCohortsText: kbCohortsInp?.value || ''
      });
      renderPreviewRows();
    };

    titleInp.addEventListener('input', () => {
      userEditedTitle = Boolean(titleInp.value.trim());
    });

    bindMultiEventPicker(root, 'tpl-ev', events, selectedEventIds, picked => {
      if (picked.length) {
        const byDate = [...picked].sort((a, b) => String(a.date || '9999-12-31').localeCompare(String(b.date || '9999-12-31')));
        const firstEv = byDate[0];
        const inferred = inferAdminTaskTemplateKey(picked.map(e => e.name).join(' '), { includeAdvisorOnly: isAdvUser });
        const tpl = visibleTemplates.find(t => t.key === inferred) || visibleTemplates[0] || getAdminTaskTemplateByKey('regular_concert');
        typeSel.value = tpl.key;
        optCommon.checked = Boolean(tpl.includeCommonDefault);
        if (firstEv?.date) baseDateInp.value = String(firstEv.date).slice(0, 10);
        if (!userEditedTitle) {
          titleInp.value = picked.length === 1
            ? `${firstEv.name} 準備`
            : `${tpl.label} 準備`;
        }
      }
      syncCohortsLabelIfAuto();
      rebuildItems();
    }, { emptyLabel: '本番を選ばず手動入力（複数チェックで共通タスク化）' });

    typeSel.addEventListener('change', () => {
      const tpl = visibleTemplates.find(t => t.key === typeSel.value) || visibleTemplates[0] || getAdminTaskTemplateByKey('regular_concert');
      optCommon.checked = Boolean(tpl.includeCommonDefault);
      if (tpl.key === 'kobunren_chorus' && !baseDateInp.value && typeof suggestKobunrenDefaultDateISO === 'function') {
        baseDateInp.value = suggestKobunrenDefaultDateISO(getCurrentFiscalYear());
      }
      if (!userEditedTitle) {
        titleInp.value = tpl.dateMode === 'none' ? tpl.label : `${tpl.label} 準備`;
      }
      syncCohortsLabelIfAuto();
      rebuildItems();
    });

    baseDateInp.addEventListener('change', () => {
      syncCohortsLabelIfAuto();
      rebuildItems();
    });
    targetTaskSel?.addEventListener('change', () => {
      const val = String(targetTaskSel.value || '');
      const picked = val && val !== '__force_new__' ? openExistingTasks.find(t => t.id === val) : null;
      if (picked) {
        if (picked.due_date) baseDateInp.value = String(picked.due_date).slice(0, 10);
        const keyGuess = picked.template_key
          || (typeof inferAdminTaskTemplateKey === 'function'
              ? inferAdminTaskTemplateKey(`${picked.title || ''} ${picked.category || ''}`, { includeAdvisorOnly: isAdvUser })
              : '');
        if (keyGuess && visibleTemplates.some(t => t.key === keyGuess)) {
          typeSel.value = keyGuess;
          const tpl = getAdminTaskTemplateByKey(keyGuess);
          optCommon.checked = Boolean(tpl?.includeCommonDefault);
        }
        titleInp.value = picked.title;
        userEditedTitle = true;
      }
      syncCohortsLabelIfAuto();
      rebuildItems();
    });
    optCommon.addEventListener('change', rebuildItems);
    optAutoAssign.addEventListener('change', rebuildItems);
    optSubmission.addEventListener('change', rebuildItems);
    optRecalcUndone?.addEventListener('change', updateCount);
    optObon?.addEventListener('change', rebuildItems);
    kbDispatchChk?.addEventListener('change', rebuildItems);
    kbAwardChk?.addEventListener('change', rebuildItems);
    kbCohortsInp?.addEventListener('input', () => {
      userEditedCohorts = Boolean(kbCohortsInp.value.trim());
      rebuildItems();
    });
    root.querySelector('#tpl-open-ct-handover')?.addEventListener('click', () => {
      if (typeof openClubTrialHandoverModal === 'function') {
        openClubTrialHandoverModal([...selectedEventIds][0] || '');
      }
    });

    root.querySelector('#tpl-check-all')?.addEventListener('click', () => {
      currentItems.forEach(it => { it.checked = true; });
      renderPreviewRows();
    });
    root.querySelector('#tpl-uncheck-all')?.addEventListener('click', () => {
      currentItems.forEach(it => { it.checked = false; });
      renderPreviewRows();
    });

    root.querySelector('#tpl-edit-open-btn')?.addEventListener('click', () => {
      const curEvIds = [...selectedEventIds];
      openAdminTaskTemplateEditorModal({
        selectedKey: typeSel.value,
        returnOpts: {
          ...opts,
          eventIds: curEvIds,
          eventId: curEvIds[0] || '',
          baseDate: baseDateInp.value || '',
          templateKey: typeSel.value
        }
      });
    });

    rebuildItems();

    // スマホの決定（Enter）キーで意図せず一括作成が送信されるのを防止
    root.querySelector('#atask-tpl-form')?.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.isComposing && e.target && e.target.tagName === 'INPUT') {
        e.preventDefault();
      }
    });

    root.querySelector('#atask-tpl-form').addEventListener('submit', async e => {
      e.preventDefault();
      const title = titleInp.value.trim();
      const selected = currentItems.filter(it => it.checked);
      if (!title) {
        showToast('親タスク名を入力してください', 'error');
        return;
      }
      const tpl = getAdminTaskTemplateByKey(typeSel.value);
      const isAdvOnlyTpl = isAdvUser && Boolean(tpl.advisor_only);
      const baseDate = baseDateInp.value ? String(baseDateInp.value).slice(0, 10) : '';
      let pickedEventIds = [...selectedEventIds];
      const fy = getFiscalYearFromDateStr(baseDate);
      const existingTask = findExistingTaskForTemplate(tpl.key, baseDate, pickedEventIds);

      if (!existingTask && !selected.length) {
        showToast('作成するサブタスクを1件以上選択してください', 'error');
        return;
      }

      const buildSubtaskFromTplItem = it => {
        const asgIds = Array.isArray(it.assignee_ids) ? it.assignee_ids : [];
        const rolePrefix = asgIds.length ? '' : `【担当目安：${it.owner_role_label}】`;
        const desc = [rolePrefix, it.note].filter(Boolean).join(' ');
        const isDsAction = it.action_type === 'day_schedule';
        const dsTargetType = isDsAction
          ? (pickedEventIds.length > 0 ? 'event' : 'plan')
          : '';
        return {
          id: genId('sub'),
          title: it.title,
          description: desc,
          due_date: it.due_date || '',
          offset_days: (it.offset_days !== null && it.offset_days !== undefined && it.offset_days !== '' && Number.isFinite(Number(it.offset_days)))
            ? Math.trunc(Number(it.offset_days))
            : null,
          done: false,
          assignee_ids: asgIds,
          assignee_id: asgIds[0] || '',
          done_by: '',
          done_at: null,
          require_submission: Boolean(it.require_submission),
          submission_prompt: it.submission_prompt || '',
          submission_note: '',
          submission_url: '',
          verified_by: '',
          verified_at: null,
          advisor_comment: '',
          advisor_only: isAdvUser ? (isAdvOnlyTpl || Boolean(it.advisor_only)) : false,
          ...preserveExtendedSubtaskFields(it, { isClone: false, isAdvUser }),
          action_type: isDsAction ? 'day_schedule' : '',
          schedule_target_type: dsTargetType,
          schedule_target_date: dsTargetType === 'plan' ? (baseDate || '') : '',
          schedule_target_event_id: (dsTargetType === 'event' && pickedEventIds.length === 1) ? pickedEventIds[0] : ''
        };
      };

      submitBtn.disabled = true;
      submitBtn.textContent = existingTask ? 'マージ中...' : '作成中...';
      try {
        // 高文連：本番予定の同時自動作成
        if (!existingTask && tpl.key === 'kobunren_chorus' && pickedEventIds.length === 0 && kbAutoEventChk?.checked && baseDate && typeof saveSingleEventInSupabase === 'function') {
          const newEvId = genId('ev');
          const evObj = {
            id: newEvId,
            name: `${fy}年度 神奈川県高等学校合唱祭（高文連）`,
            date: baseDate,
            venue: '',
            venueId: '',
            note: '高文連合唱テンプレートから自動作成',
            stages: [],
            songIds: [],
            result: '',
            conductor: '',
            accompanist: '',
            recordingUrl: '',
            reflection: '',
            manualSongs: [],
            scheduleFiles: [],
            scheduleUrl: '',
            daySchedule: {},
            seriesKey: '高文連合唱',
            eventType: 'competition'
          };
          await saveSingleEventInSupabase(evObj, { isNew: true });
          pickedEventIds = [newEvId];
          if (typeof saveEventOperationPack === 'function') {
            try {
              await saveEventOperationPack(evObj, {
                pack_type: 'kobunren_chorus',
                fiscal_year: fy,
                variable_fields: {
                  kobunren_dispatch_entry: Boolean(kbDispatchChk?.checked),
                  kobunren_award_qualifying: Boolean(isAdvUser && kbAwardChk?.checked),
                  kobunren_music_cohorts: kbCohortsInp?.value || ''
                }
              });
            } catch (_) {}
          }
        }

        const eventId = pickedEventIds[0] || null;
        const candidateSubs = selected.map(buildSubtaskFromTplItem);

        if (existingTask) {
          const plan = planTemplateTaskMerge({
            existingTask,
            candidateSubtasks: candidateSubs,
            newBaseDate: baseDate,
            recalcUndoneDates: Boolean(optRecalcUndone?.checked),
            obonShift: Boolean(tpl.supportsObonShift && optObon?.checked)
          });
          if (plan.addedCount === 0 && plan.recalculatedCount === 0) {
            showToast('全項目が既に登録済みのためスキップしました', 'info');
            closeModal(true);
            return;
          }
          const shouldRecalcParent = Boolean(optRecalcUndone?.checked && baseDate && tpl.dateMode !== 'none');
          const nextDueDate = shouldRecalcParent ? baseDate : (existingTask.due_date || null);
          const nextFy = shouldRecalcParent ? fy : (existingTask.fiscal_year || fy);
          const mergedEventIds = [...new Set([...getAdminTaskEventIds(existingTask), ...pickedEventIds])];
          const mergedAssignees = [...new Set([
            ...(existingTask.assignee_ids || []),
            ...plan.toInsert.flatMap(s => s.assignee_ids || [])
          ])];
          await saveAdminTaskRow({
            ...existingTask,
            fiscal_year: nextFy,
            event_ids: mergedEventIds,
            event_id: mergedEventIds[0] || existingTask.event_id || null,
            due_date: nextDueDate,
            assignee_ids: mergedAssignees,
            subtasks: plan.mergedSubtasks
          }, false, {
            expectedUpdatedAt: existingTask.updated_at || null,
            baseTitle: existingTask.title || '',
            baseDueDate: existingTask.due_date || '',
            baseSubtaskCount: Array.isArray(existingTask.subtasks) ? existingTask.subtasks.length : 0
          });
          closeModal(true);
          if (opts.redirectToAdminTasks) {
            ui.tab = 'adminTasks';
            ui.adminTaskTab = 'all';
          }
          renderView();
          showToast(
            `♻️ 「${existingTask.title}」へ新規 ${plan.addedCount}件追加（既存 ${plan.skippedCount}件の期限保持${plan.recalculatedCount ? `・未完了 ${plan.recalculatedCount}件再計算` : ''}）`,
            'success'
          );
          return;
        }

        const subtasks = sortSubtasksByDueDate(candidateSubs);
        const parentAssignees = [...new Set(subtasks.flatMap(s => s.assignee_ids || []))];
        const descParts = [`イベント別テンプレート「${tpl.label}」から作成`];

        await saveAdminTaskRow({
          title,
          description: descParts.join(' ／ '),
          category: tpl.category || '日常運営',
          event_ids: pickedEventIds,
          event_id: eventId,
          template_key: tpl.key,
          fiscal_year: fy,
          due_date: tpl.dateMode === 'none' ? null : (baseDate || null),
          due_offset_days: tpl.dateMode === 'none' ? null : 0,
          priority: 'normal',
          assignee_ids: parentAssignees,
          subtasks,
          advisor_only: isAdvOnlyTpl,
          status: 'open'
        }, true);
        // 部活動体験・高文連で既存イベントがある場合は運用パックを自動設定／同期
        if ((tpl.key === 'club_trial_summer' || tpl.key === 'club_trial_autumn') && eventId && typeof saveEventOperationPack === 'function') {
          const linkedEv = (db.events || []).find(ev => String(ev.id) === String(eventId));
          if (linkedEv && !db.eventOperationPacks?.[eventId]) {
            try { await saveEventOperationPack(linkedEv, { pack_type: 'club_trial', fiscal_year: fy }); } catch (_) {}
          }
        } else if (tpl.key === 'kobunren_chorus' && eventId && typeof saveEventOperationPack === 'function') {
          const linkedEv = (db.events || []).find(ev => String(ev.id) === String(eventId));
          if (linkedEv) {
            try {
              await saveEventOperationPack(linkedEv, {
                pack_type: 'kobunren_chorus',
                fiscal_year: fy,
                variable_fields: {
                  kobunren_dispatch_entry: Boolean(kbDispatchChk?.checked),
                  ...(isAdvUser ? { kobunren_award_qualifying: Boolean(kbAwardChk?.checked) } : {}),
                  kobunren_music_cohorts: kbCohortsInp?.value || ''
                }
              });
            } catch (_) {}
          }
        }
        closeModal(true);
        if (opts.redirectToAdminTasks) {
          ui.tab = 'adminTasks';
          ui.adminTaskTab = 'all';
        } else {
          ui.adminTaskTab = 'all';
        }
        renderView();
        showToast(`🧩 「${title}」（サブタスク${subtasks.length}件）を作成しました！`, 'success');
      } catch (err) {
        submitBtn.disabled = false;
        submitBtn.textContent = existingTask ? '♻️ マージ実行' : '🧩 この内容で事務タスクを作成';
        showToast(`作成エラー：${err?.message || err}`, 'error');
      }
    });
  }, { wide: true });
}
window.openAdminTaskTemplateModal = openAdminTaskTemplateModal;

/**
 * 本番カードから「既存の事務タスク（アンコン共通タスク等）」を複数選択して紐づけ／解除するモーダル
 */
function openLinkExistingAdminTasksModal(eventId) {
  if (!canManageAdminTasks()) {
    showToast('事務タスクの紐づけ操作は顧問・部長・副部長のみ行えます', 'warn');
    return;
  }
  const evList = typeof getEventsList === 'function' ? getEventsList() : (db.events || []);
  const targetEv = evList.find(e => e.id === eventId);
  if (!targetEv) {
    showToast('対象の本番が見つかりません', 'error');
    return;
  }

  const allTasks = (db.adminTasks || []).map(normalizeAdminTask).filter(Boolean);
  const initialLinkedSet = new Set(
    allTasks.filter(t => isAdminTaskLinkedToEvent(t, targetEv.id)).map(t => t.id)
  );
  const draftLinkedSet = new Set(initialLinkedSet);
  let showDoneTasks = false;
  let kw = '';

  openModal(`
    <form id="atask-link-ev-form" class="space-y-3">
      <div class="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
        <div class="min-w-0">
          <h3 class="text-sm font-extrabold text-slate-900">🔗 既存の事務タスクをこの本番に紐づけ</h3>
          <p class="text-[11px] font-bold text-indigo-800 truncate mt-0.5">🎤 ${esc(targetEv.date || '')} ${esc(targetEv.name || '')}</p>
        </div>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
      </div>

      <p class="text-[11px] text-slate-600 leading-relaxed">
        アンコンなど複数チーム・複数日程の本番で、1つの共通準備タスクを共有したいときにチェックを入れて保存してください（チェックを外すと紐づけ解除できます）。
      </p>

      <div class="flex items-center gap-2 flex-wrap">
        <input id="link-atask-kw" type="search" placeholder="🔍 タスク名・カテゴリで検索..."
          class="flex-1 min-w-[160px] px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        <label class="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700 cursor-pointer shrink-0">
          <input type="checkbox" id="link-atask-show-done" class="rounded text-indigo-600">
          <span>完了済みも表示</span>
        </label>
      </div>

      <div id="link-atask-list" class="space-y-1.5 sm:max-h-72 sm:overflow-y-auto overscroll-contain pr-0.5"></div>

      <div class="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 flex-wrap">
        <button type="button" id="link-atask-open-tpl"
          class="px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-[11px] font-extrabold">
          🧩 新しくテンプレから作成
        </button>
        <div class="flex items-center gap-2 ml-auto">
          <button type="button" data-close-modal="1" class="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold">キャンセル</button>
          <button type="submit" id="link-atask-save-btn" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">
            💾 紐づけを保存
          </button>
        </div>
      </div>
    </form>
  `, root => {
    const listEl = root.querySelector('#link-atask-list');
    const kwInp = root.querySelector('#link-atask-kw');
    const doneChk = root.querySelector('#link-atask-show-done');
    const saveBtn = root.querySelector('#link-atask-save-btn');

    const renderCandidates = () => {
      const candidates = allTasks
        .filter(t => {
          if (!showDoneTasks && t.status !== 'open' && !draftLinkedSet.has(t.id)) return false;
          if (kw) {
            const hay = `${t.title} ${t.category} ${getTaskEventsLabel(t)}`.toLowerCase();
            if (!hay.includes(kw)) return false;
          }
          return true;
        })
        .sort((a, b) => {
          const aOn = draftLinkedSet.has(a.id) ? 0 : 1;
          const bOn = draftLinkedSet.has(b.id) ? 0 : 1;
          if (aOn !== bOn) return aOn - bOn;
          if ((a.status === 'open') !== (b.status === 'open')) return a.status === 'open' ? -1 : 1;
          const da = getEffectiveAdminTaskDueDate(a);
          const db_ = getEffectiveAdminTaskDueDate(b);
          return da.localeCompare(db_);
        });

      if (!candidates.length) {
        listEl.innerHTML = '<div class="p-6 rounded-2xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-400">該当する事務タスクがありません</div>';
        return;
      }

      listEl.innerHTML = candidates.map(t => {
        const checked = draftLinkedSet.has(t.id);
        const otherEvs = getTaskEventsObjects(t).filter(e => e.id !== targetEv.id);
        const subTotal = t.subtasks.length;
        const subDone = t.subtasks.filter(s => s.done).length;
        return `
          <label class="flex items-start gap-2.5 p-2.5 rounded-2xl border cursor-pointer select-none transition ${checked ? 'bg-indigo-50/80 border-indigo-400 shadow-sm' : 'bg-white hover:bg-slate-50 border-slate-200'}">
            <input type="checkbox" class="link-atask-chk mt-0.5 rounded text-indigo-600 shrink-0" value="${esc(t.id)}" ${checked ? 'checked' : ''}>
            <div class="min-w-0 flex-1 space-y-0.5">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="px-1.5 py-0.5 rounded text-[9px] font-extrabold ${t.status === 'open' ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-200 text-slate-600'}">${t.status === 'open' ? '進行中' : '完了済'}</span>
                ${t.category ? `<span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[9px] font-extrabold">${esc(t.category)}</span>` : ''}
                ${subTotal ? `<span class="text-[10px] font-bold text-slate-500">工程 ${subDone}/${subTotal}</span>` : ''}
                ${t.due_date ? `<span class="text-[10px] font-bold text-slate-500">期限 ${esc(formatShortDate(t.due_date))}</span>` : ''}
              </div>
              <p class="text-xs font-extrabold text-slate-900 break-words">${esc(t.title)}</p>
              ${otherEvs.length ? `<p class="text-[10px] font-bold text-amber-800 truncate">🎤 他に紐づき中：${esc(otherEvs.map(e => `${e.name} (${formatShortDate(e.date)})`).join('・'))}</p>` : ''}
            </div>
          </label>
        `;
      }).join('');

      listEl.querySelectorAll('.link-atask-chk').forEach(chk => chk.addEventListener('change', () => {
        if (chk.checked) draftLinkedSet.add(chk.value);
        else draftLinkedSet.delete(chk.value);
        renderCandidates();
      }));
    };

    kwInp?.addEventListener('input', e => {
      kw = String(e.target.value || '').trim().toLowerCase();
      renderCandidates();
    });
    doneChk?.addEventListener('change', e => {
      showDoneTasks = Boolean(e.target.checked);
      renderCandidates();
    });
    root.querySelector('#link-atask-open-tpl')?.addEventListener('click', () => {
      openAdminTaskTemplateModal({
        eventId: targetEv.id,
        eventName: targetEv.name,
        baseDate: String(targetEv.date || '').slice(0, 10),
        redirectToAdminTasks: false
      });
    });

    root.querySelector('#atask-link-ev-form')?.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.isComposing && e.target && e.target.tagName === 'INPUT') {
        e.preventDefault();
      }
    });

    root.querySelector('#atask-link-ev-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const changedTasks = allTasks.filter(t => initialLinkedSet.has(t.id) !== draftLinkedSet.has(t.id));
      if (!changedTasks.length) {
        closeModal(true);
        showToast('変更はありませんでした', 'info');
        return;
      }
      if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = '保存中...'; }
      try {
        for (const t of changedTasks) {
          const curIds = getAdminTaskEventIds(t);
          const nextIds = draftLinkedSet.has(t.id)
            ? (curIds.includes(targetEv.id) ? curIds : [...curIds, targetEv.id])
            : curIds.filter(id => id !== targetEv.id);
          await updateAdminTaskStatusAtomic(t.id, {
            event_ids: nextIds,
            event_id: nextIds[0] || null
          }, t.updated_at || null);
        }
        closeModal(true);
        renderView();
        showToast(`🔗 ${changedTasks.length}件のタスク紐づけを更新しました！`, 'success');
      } catch (err) {
        if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = '💾 紐づけを保存'; }
        showToast(`保存エラー：${err?.message || err}`, 'error');
      }
    });

    renderCandidates();
  }, { wide: true });
}
window.openLinkExistingAdminTasksModal = openLinkExistingAdminTasksModal;

async function openAdminTaskTemplateEditorModal(opts = {}) {
  if (!canManageAdminTasks()) {
    showToast('テンプレートの編集権限がありません（顧問・部長・副部長のみ）', 'error');
    return;
  }
  if (typeof getEffectiveAdminTaskTemplatesConfig !== 'function' || typeof saveAdminTaskTemplatesConfig !== 'function') {
    showToast('テンプレート編集機能の読み込みに失敗しました', 'error');
    return;
  }
  if (_atTplModalLoading) return;
  if (typeof ensureAdminTaskTemplatesLoaded === 'function' && !db.adminTaskTemplatesLoaded) {
    _atTplModalLoading = true;
    openModal('<div role="status" class="p-6 text-center text-xs font-bold text-slate-600"><span class="inline-block w-4 h-4 rounded-full border-2 border-indigo-200 border-t-indigo-600 animate-spin mr-1.5 align-middle"></span>テンプレートを読み込み中…</div>', null, { dirtyGuard: false });
    try {
      await ensureAdminTaskTemplatesLoaded();
    } catch (err) {
      _atTplModalLoading = false;
      openModal(`<div class="p-5 text-center space-y-3"><p class="text-xs font-bold text-rose-700">テンプレートの読み込みに失敗しました：${esc(err?.message || '通信エラー')}</p><div class="flex justify-center gap-2"><button type="button" data-close-modal="1" class="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-extrabold">閉じる</button><button type="button" id="at-tple-retry-btn" class="px-3 py-2 rounded-xl bg-indigo-600 text-white text-xs font-extrabold">🔄 再試行</button></div></div>`, body => {
        body.querySelector('#at-tple-retry-btn')?.addEventListener('click', () => openAdminTaskTemplateEditorModal(opts));
      }, { dirtyGuard: false });
      return;
    } finally {
      _atTplModalLoading = false;
    }
  } else if (typeof ensureAdminTaskTemplatesLoaded === 'function') {
    await ensureAdminTaskTemplatesLoaded();
  }

  const isAdvUser = typeof isAdvisor === 'function' && isAdvisor();
  const baseCfg = typeof normalizeAdminTaskTemplatesConfig === 'function'
    ? normalizeAdminTaskTemplatesConfig(getEffectiveAdminTaskTemplatesConfig(), { includeAdvisorOnly: isAdvUser })
    : getEffectiveAdminTaskTemplatesConfig();
  const draft = JSON.parse(JSON.stringify(baseCfg));
  draft.templates = draft.templates.filter(t => isAdvUser || !t.advisor_only);
  let selectedKey = opts.selectedKey || draft.templates[0]?.key || '__common__';
  if (selectedKey !== '__common__' && !draft.templates.some(t => t.key === selectedKey)) {
    selectedKey = draft.templates[0]?.key || '__common__';
  }
  const roleEntries = Object.entries(window.ADMIN_TASK_OWNER_ROLE_LABELS || {
    advisor: '顧問',
    leader: '部長・副部長',
    conductor: '学指揮',
    partLeader: 'パーリー',
    member: '担当者'
  });

  let isDirty = false;
  let metaOpen = false;
  const expandedItemKeys = new Set();

  openModal(`
    <div id="atask-tpl-editor-root" class="space-y-3">
      <div class="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
        <div>
          <h3 class="text-sm font-extrabold text-slate-900">✏️ 事務タスクテンプレート編集</h3>
          <p class="text-[10px] font-bold text-slate-500 mt-0.5">入力中の決定キーでは保存されません。最後に右下の「変更を保存」を押してください。</p>
        </div>
        <button type="button" id="tpled-close-x" aria-label="閉じる" class="min-w-[44px] min-h-[44px] w-11 h-11 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold shrink-0 flex items-center justify-center">×</button>
      </div>

      <div class="flex items-center gap-2 flex-wrap">
        <select id="tpled-target-sel" class="flex-1 min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-indigo-200 text-xs font-bold"></select>
        <button type="button" id="tpled-add-tpl-btn"
          class="px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 text-xs font-extrabold shrink-0">
          ＋ 新規テンプレ
        </button>
      </div>

      <div id="tpled-meta-panel" class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2"></div>

      <div class="space-y-2">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-1.5 flex-wrap">
            <p class="text-[11px] font-extrabold text-slate-700">
              📋 テンプレート項目（<span id="tpled-item-count">0</span>件）
            </p>
            <span id="tpled-sort-hint" class="px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-800 text-[9px] font-extrabold">📅 日数順で自動整列</span>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            <button type="button" id="tpled-import-defaults-btn"
              class="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[10px] font-extrabold">
              📥 標準の不足項目を取り込む
            </button>
            <button type="button" id="tpled-add-item-btn"
              class="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[10px] font-extrabold">
              ＋ 項目を追加
            </button>
          </div>
        </div>
        <div id="tpled-items-list" class="space-y-2"></div>
      </div>

      <div class="sticky bottom-0 z-20 -mx-4 px-4 sm:-mx-6 sm:px-6 bg-white space-y-2 pt-2.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] border-t border-slate-200">
        <div class="flex items-center gap-2">
          <button type="button" id="tpled-cancel-btn"
            class="min-h-[44px] px-4 py-2 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold">
            ${opts.returnOpts ? '戻る' : 'キャンセル'}
          </button>
          <button type="button" id="tpled-save-btn"
            class="flex-1 min-h-[44px] px-4 py-2 rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-extrabold shadow-sm">
            💾 変更を保存
          </button>
        </div>
        <div class="flex justify-end pt-1 border-t border-slate-100">
          <button type="button" id="tpled-reset-btn"
            class="min-h-[40px] px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-extrabold">
            ↺ 初期設定に戻す
          </button>
        </div>
      </div>
    </div>
  `, root => {
    const editorRoot = root.querySelector('#atask-tpl-editor-root');
    const targetSel = root.querySelector('#tpled-target-sel');
    const metaPanel = root.querySelector('#tpled-meta-panel');
    const itemsList = root.querySelector('#tpled-items-list');
    const itemCountEl = root.querySelector('#tpled-item-count');
    const sortHintEl = root.querySelector('#tpled-sort-hint');
    const saveBtn = root.querySelector('#tpled-save-btn');
    const resetBtn = root.querySelector('#tpled-reset-btn');

    ui.beforeModalClose = () => {
      if (!isDirty) return true;
      return openConfirmDialog({
        title: '未保存のテンプレート',
        message: '編集中のテンプレートがまだ保存されていません。保存せずに閉じますか？',
        confirmLabel: '保存せず閉じる',
        cancelLabel: '編集を続ける',
        tone: 'danger',
        stackButtons: true
      });
    };

    // Enter（スマホキーボードの決定キー）での意図しない送信・ジャンプを完全防止
    editorRoot?.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.isComposing && e.target && e.target.tagName === 'INPUT') {
        e.preventDefault();
      }
    });

    const getActiveTpl = () => (
      selectedKey === '__common__' ? null : (draft.templates.find(t => t.key === selectedKey) || null)
    );

    const getActiveDateMode = () => {
      const tpl = getActiveTpl();
      return tpl ? tpl.dateMode : 'event';
    };

    const getActiveList = () => {
      if (selectedKey === '__common__') return draft.common_items;
      const tpl = getActiveTpl();
      return tpl ? tpl.items : [];
    };

    const ensureItemKeys = list => {
      list.forEach((it, i) => {
        if (!it.key) it.key = `item_${Date.now().toString(36)}_${i + 1}`;
      });
    };

    const sortActiveListByDate = () => {
      const list = getActiveList();
      ensureItemKeys(list);
      const dateMode = getActiveDateMode();
      if (dateMode === 'none') return false;
      const prevKeys = list.map(it => it.key).join('|');
      const sorted = typeof window.sortAdminTaskTemplateItemsByOffset === 'function'
        ? window.sortAdminTaskTemplateItemsByOffset(list, dateMode)
        : [...list].sort((a, b) => {
            const oa = (a.offset_days === null || a.offset_days === undefined || a.offset_days === '') ? 99999 : Number(a.offset_days);
            const ob = (b.offset_days === null || b.offset_days === undefined || b.offset_days === '') ? 99999 : Number(b.offset_days);
            return oa - ob;
          });
      list.splice(0, list.length, ...sorted);
      return prevKeys !== list.map(it => it.key).join('|');
    };

    const formatOptionText = tpl => `${tpl.label || '無題テンプレート'}（${(tpl.items || []).length}件）`;

    const updateSingleTargetOptionLabel = key => {
      if (!targetSel) return;
      if (key === '__common__') {
        const opt = targetSel.querySelector('option[value="__common__"]');
        if (opt) opt.textContent = `📌 共通タスク（全イベント共通：${draft.common_items.length}件）`;
        return;
      }
      const tpl = draft.templates.find(t => t.key === key);
      if (!tpl) return;
      const opt = [...targetSel.options].find(o => o.value === key);
      if (opt) opt.textContent = formatOptionText(tpl);
    };

    const renderTargetOptions = () => {
      const eventTpls = draft.templates.filter(t => t.group === 'event');
      const spotTpls = draft.templates.filter(t => t.group === 'spot');
      const dailyTpls = draft.templates.filter(t => t.group === 'daily');
      const advisorTpls = isAdvUser ? draft.templates.filter(t => t.group === 'advisor') : [];
      targetSel.innerHTML = `
        <option value="__common__" ${selectedKey === '__common__' ? 'selected' : ''}>📌 共通タスク（全イベント共通：${draft.common_items.length}件）</option>
        ${eventTpls.length ? `<optgroup label="🎤 本番・行事（本番日から逆算）">
          ${eventTpls.map(t => `<option value="${esc(t.key)}" ${selectedKey === t.key ? 'selected' : ''}>${esc(formatOptionText(t))}</option>`).join('')}
        </optgroup>` : ''}
        ${spotTpls.length ? `<optgroup label="🎓 スポット（実施日から逆算）">
          ${spotTpls.map(t => `<option value="${esc(t.key)}" ${selectedKey === t.key ? 'selected' : ''}>${esc(formatOptionText(t))}</option>`).join('')}
        </optgroup>` : ''}
        ${dailyTpls.length ? `<optgroup label="📌 通年（期限なしチェックリスト）">
          ${dailyTpls.map(t => `<option value="${esc(t.key)}" ${selectedKey === t.key ? 'selected' : ''}>${esc(formatOptionText(t))}</option>`).join('')}
        </optgroup>` : ''}
        ${advisorTpls.length ? `<optgroup label="🔒 顧問専用（会計・保護者会・基準日から逆算）">
          ${advisorTpls.map(t => `<option value="${esc(t.key)}" ${selectedKey === t.key ? 'selected' : ''}>${esc(formatOptionText(t))}</option>`).join('')}
        </optgroup>` : ''}
      `;
    };

    const renderMetaPanel = () => {
      const tpl = getActiveTpl();
      if (!tpl) {
        metaPanel.innerHTML = `
          <div>
            <p class="text-xs font-extrabold text-slate-800">📌 共通タスク（各本番テンプレートに共通追加される項目）</p>
            <p class="text-[10px] text-slate-500 mt-0.5">曲決め・申込確認・印刷物など、すべての本番で共通して使う項目です。</p>
          </div>
        `;
        return;
      }
      metaPanel.innerHTML = `
        <div class="space-y-1">
          <div class="flex items-center justify-between gap-2">
            <label class="block text-[10px] font-extrabold text-slate-600">テンプレート名 *</label>
            <button type="button" id="tpled-meta-toggle"
              class="px-2 py-0.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[10px] font-extrabold shrink-0">
              ⚙️ 詳細設定 ${metaOpen ? '▲' : '▼'}
            </button>
          </div>
          <input type="text" id="tpled-meta-label" maxlength="60" value="${esc(tpl.label)}"
            class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
        </div>
        <div id="tpled-meta-extra" class="${metaOpen ? '' : 'hidden'} pt-2 border-t border-slate-200/80 space-y-2">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label class="block text-[10px] font-extrabold text-slate-600 mb-0.5">種別・日付計算</label>
              <select id="tpled-meta-group" ${window.RESERVED_ADVISOR_TEMPLATE_KEYS?.has(tpl.key) ? 'disabled' : ''} class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 disabled:opacity-60 text-xs font-bold">
                <option value="event" ${tpl.group === 'event' ? 'selected' : ''}>🎤 本番・行事（本番日から逆算）</option>
                <option value="spot" ${tpl.group === 'spot' ? 'selected' : ''}>🎓 スポット（実施日から逆算）</option>
                <option value="daily" ${tpl.group === 'daily' ? 'selected' : ''}>📌 通年（期限なしチェックリスト）</option>
                ${isAdvUser ? `<option value="advisor" ${tpl.group === 'advisor' ? 'selected' : ''}>🔒 顧問専用（基準日から逆算）</option>` : ''}
              </select>
            </div>
            <div>
              <label class="block text-[10px] font-extrabold text-slate-600 mb-0.5">カテゴリ</label>
              <input type="text" id="tpled-meta-cat" list="tpled-cat-list" maxlength="30" value="${esc(tpl.category || '')}"
                class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              <datalist id="tpled-cat-list">
                ${ADMIN_TASK_CATEGORY_PRESETS.map(c => `<option value="${esc(c)}"></option>`).join('')}
              </datalist>
            </div>
          </div>
          <div>
            <label class="block text-[10px] font-extrabold text-slate-600 mb-0.5">本番名からの自動判定キーワード（カンマ区切り）</label>
            <input type="text" id="tpled-meta-kw" maxlength="160" value="${esc((tpl.keywords || []).join(', '))}"
              placeholder="例：定期演奏会, 定演, リサイタル"
              class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
          </div>
          <div class="flex items-center justify-between gap-2 flex-wrap pt-0.5">
            ${tpl.dateMode === 'event' ? `
              <label class="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 cursor-pointer">
                <input type="checkbox" id="tpled-meta-common" ${tpl.includeCommonDefault ? 'checked' : ''} class="rounded text-indigo-600">
                <span>作成時に共通タスクを初期ONにする</span>
              </label>
            ` : '<span class="text-[10px] text-slate-400">※ スポット・通年テンプレートは共通タスク対象外です</span>'}
            ${draft.templates.length > 1 ? `
              <button type="button" id="tpled-del-tpl-btn"
                class="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[10px] font-extrabold ml-auto">
                🗑 このテンプレを削除
              </button>
            ` : ''}
          </div>
        </div>
      `;

      // 文字入力中は他のDOMを再生成しない（カーソルずれ防止）
      metaPanel.querySelector('#tpled-meta-label')?.addEventListener('input', e => {
        tpl.label = e.target.value;
        isDirty = true;
      });
      metaPanel.querySelector('#tpled-meta-label')?.addEventListener('change', () => {
        updateSingleTargetOptionLabel(tpl.key);
      });
      metaPanel.querySelector('#tpled-meta-toggle')?.addEventListener('click', () => {
        metaOpen = !metaOpen;
        metaPanel.querySelector('#tpled-meta-extra')?.classList.toggle('hidden', !metaOpen);
        const tBtn = metaPanel.querySelector('#tpled-meta-toggle');
        if (tBtn) tBtn.textContent = `⚙️ 詳細設定 ${metaOpen ? '▲' : '▼'}`;
      });
      metaPanel.querySelector('#tpled-meta-group')?.addEventListener('change', e => {
        if (window.RESERVED_ADVISOR_TEMPLATE_KEYS?.has(tpl.key)) {
          tpl.group = 'advisor';
          tpl.advisor_only = true;
          tpl.dateMode = 'event';
          tpl.includeCommonDefault = false;
          e.target.value = 'advisor';
          return;
        }
        const g = e.target.value;
        tpl.group = g;
        if (g === 'advisor') {
          tpl.advisor_only = true;
          tpl.dateMode = 'event';
          tpl.includeCommonDefault = false;
        } else {
          tpl.advisor_only = false;
          tpl.dateMode = g === 'daily' ? 'none' : (g === 'spot' ? 'lesson' : 'event');
          if (tpl.dateMode !== 'event') tpl.includeCommonDefault = false;
        }
        isDirty = true;
        sortActiveListByDate();
        renderTargetOptions();
        renderMetaPanel();
        renderItems();
      });
      metaPanel.querySelector('#tpled-meta-cat')?.addEventListener('input', e => {
        tpl.category = e.target.value;
        isDirty = true;
      });
      metaPanel.querySelector('#tpled-meta-kw')?.addEventListener('input', e => {
        tpl.keywords = e.target.value.split(/[,、，\n]+/).map(s => s.trim()).filter(Boolean);
        isDirty = true;
      });
      metaPanel.querySelector('#tpled-meta-common')?.addEventListener('change', e => {
        tpl.includeCommonDefault = e.target.checked;
        isDirty = true;
      });
      metaPanel.querySelector('#tpled-del-tpl-btn')?.addEventListener('click', async () => {
        if (draft.templates.length <= 1) return;
        const ok = await openConfirmDialog({
          title: 'テンプレートの削除',
          message: `テンプレート「${tpl.label}」を削除しますか？（「変更を保存」を押すまで確定しません）`,
          confirmLabel: '削除する',
          cancelLabel: 'キャンセル',
          tone: 'danger',
          stackButtons: true
        });
        if (!ok) return;
        const idx = draft.templates.findIndex(t => t.key === tpl.key);
        if (idx >= 0) draft.templates.splice(idx, 1);
        const isAdvDel = Boolean(tpl.advisor_only || tpl.group === 'advisor' || window.RESERVED_ADVISOR_TEMPLATE_KEYS?.has(tpl.key));
        if (isAdvDel) {
          draft.deleted_advisor_keys = [...new Set([...(Array.isArray(draft.deleted_advisor_keys) ? draft.deleted_advisor_keys : []), tpl.key])];
        } else {
          draft.deleted_template_keys = [...new Set([...(Array.isArray(draft.deleted_template_keys) ? draft.deleted_template_keys : []), tpl.key])];
        }
        isDirty = true;
        selectedKey = draft.templates[Math.max(0, idx - 1)]?.key || '__common__';
        metaOpen = false;
        sortActiveListByDate();
        renderAll();
      });
    };

    const renderItems = (focusRestore = null) => {
      const list = getActiveList();
      ensureItemKeys(list);
      const tpl = getActiveTpl();
      const isNoneDate = Boolean(tpl && tpl.dateMode === 'none');
      if (itemCountEl) itemCountEl.textContent = String(list.length);
      if (sortHintEl) {
        sortHintEl.textContent = isNoneDate ? '↕️ 矢印で並び替え可' : '📅 逆算日数順で自動整列';
      }

      if (!list.length) {
        itemsList.innerHTML = '<p class="text-[11px] text-slate-400 p-4 text-center rounded-2xl bg-slate-50 border border-dashed border-slate-200">項目がありません。「＋ 項目を追加」から追加してください。</p>';
        return;
      }

      itemsList.innerHTML = list.map((it, idx) => {
        const offsetVal = (it.offset_days === null || it.offset_days === undefined) ? '' : String(it.offset_days);
        const offsetPreview = isNoneDate ? '期限なし' : formatTemplateOffsetLabel(it.offset_days);
        const hasDetailText = Boolean((it.note && it.note.trim()) || (it.require_submission && it.submission_prompt && it.submission_prompt.trim()));
        const isDetailOpen = expandedItemKeys.has(it.key);
        return `
          <div class="p-2.5 rounded-2xl bg-white border border-slate-200 space-y-1.5" data-ed-item="${idx}" data-ed-key="${esc(it.key)}">
            <div class="flex items-center gap-1.5">
              <input type="text" data-ed-field="title" data-ed-idx="${idx}" maxlength="100" value="${esc(it.title || '')}"
                placeholder="項目名（例：会場予約の確認）"
                class="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-extrabold text-slate-900">
              <button type="button" data-ed-detail-toggle="${idx}"
                class="px-2 py-1.5 rounded-lg ${isDetailOpen || hasDetailText ? 'bg-indigo-50 text-indigo-800 border border-indigo-200' : 'bg-slate-100 text-slate-600'} text-[10px] font-extrabold shrink-0">
                ${hasDetailText ? 'メモ有' : '詳細'} ${isDetailOpen ? '▲' : '▼'}
              </button>
              ${isNoneDate ? `
                <button type="button" data-ed-move="${idx}" data-ed-dir="-1" ${idx === 0 ? 'disabled' : ''} aria-label="上へ移動"
                  class="min-w-[40px] min-h-[44px] sm:w-8 sm:h-8 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-600 text-xs font-bold shrink-0" title="上へ">↑</button>
                <button type="button" data-ed-move="${idx}" data-ed-dir="1" ${idx === list.length - 1 ? 'disabled' : ''} aria-label="下へ移動"
                  class="min-w-[40px] min-h-[44px] sm:w-8 sm:h-8 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-600 text-xs font-bold shrink-0" title="下へ">↓</button>
              ` : ''}
              <button type="button" data-ed-del="${idx}" aria-label="項目を削除"
                class="min-w-[40px] min-h-[44px] sm:w-8 sm:h-8 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-bold shrink-0" title="削除">×</button>
            </div>

            <div class="flex items-center gap-1.5 flex-wrap">
              ${!isNoneDate ? `
                <div class="inline-flex items-center gap-1.5 flex-wrap">
                  <span class="text-[10px] font-bold text-slate-500">基準日</span>
                  <input type="number" data-ed-field="offset_days" data-ed-idx="${idx}" min="-365" max="180" step="1" value="${esc(offsetVal)}"
                    placeholder="-14"
                    class="min-w-[96px] w-28 sm:w-24 px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800">
                  <span data-ed-offset-lbl="${idx}" class="text-[10px] font-extrabold text-amber-900 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded whitespace-nowrap">${esc(offsetPreview)}</span>
                </div>
              ` : '<span class="text-[10px] font-bold text-slate-400">⏱️ 期限なし</span>'}

              <select data-ed-field="owner_role" data-ed-idx="${idx}"
                class="px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-bold text-slate-700">
                ${roleEntries.map(([rk, rl]) => `<option value="${esc(rk)}" ${it.owner_role === rk ? 'selected' : ''}>👤 ${esc(rl)}</option>`).join('')}
              </select>

              <div class="flex items-center gap-2 ml-auto flex-wrap">
                <label class="inline-flex items-center gap-1 text-[10px] font-extrabold text-amber-900 cursor-pointer">
                  <input type="checkbox" data-ed-field="action_type" data-ed-idx="${idx}" ${it.action_type === 'day_schedule' ? 'checked' : ''} class="rounded text-amber-600">
                  <span>🗓️ 当日予定作成</span>
                </label>
                <label class="inline-flex items-center gap-1 text-[10px] font-extrabold text-slate-700 cursor-pointer">
                  <input type="checkbox" data-ed-field="require_submission" data-ed-idx="${idx}" ${it.require_submission ? 'checked' : ''} class="rounded text-indigo-600">
                  <span>📝 提出必須</span>
                </label>
              </div>
            </div>

            <div data-ed-detail-panel="${idx}" class="${isDetailOpen ? '' : 'hidden'} pt-1.5 border-t border-slate-100 space-y-1.5">
              <input type="text" data-ed-field="note" data-ed-idx="${idx}" maxlength="200" value="${esc(it.note || '')}"
                placeholder="補足メモ（任意：確認ポイントや手順など）"
                class="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-700">
              <div data-ed-prompt-wrap="${idx}" class="${it.require_submission ? '' : 'hidden'}">
                <input type="text" data-ed-field="submission_prompt" data-ed-idx="${idx}" maxlength="160" value="${esc(it.submission_prompt || '')}"
                  placeholder="提出案内文（例：校正済みデータURLを報告してください）"
                  class="w-full px-2.5 py-1.5 rounded-lg bg-emerald-50/70 border border-emerald-200 text-[11px] text-emerald-900">
              </div>
            </div>
          </div>
        `;
      }).join('');

      itemsList.querySelectorAll('[data-ed-detail-toggle]').forEach(btn => btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.edDetailToggle);
        const item = list[idx];
        if (!item) return;
        const panel = itemsList.querySelector(`[data-ed-detail-panel="${idx}"]`);
        const openNow = !expandedItemKeys.has(item.key);
        if (openNow) expandedItemKeys.add(item.key);
        else expandedItemKeys.delete(item.key);
        if (panel) panel.classList.toggle('hidden', !openNow);
        const hasDetailText = Boolean((item.note && item.note.trim()) || (item.require_submission && item.submission_prompt && item.submission_prompt.trim()));
        btn.textContent = `${hasDetailText ? 'メモ有' : '詳細'} ${openNow ? '▲' : '▼'}`;
      }));

      itemsList.querySelectorAll('[data-ed-field]').forEach(el => {
        const idx = Number(el.dataset.edIdx);
        const field = el.dataset.edField;
        const evt = el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input';
        el.addEventListener(evt, () => {
          const item = list[idx];
          if (!item) return;
          isDirty = true;
          if (field === 'offset_days') {
            const raw = String(el.value || '').trim();
            item.offset_days = raw === '' ? null : (Number.isFinite(Number(raw)) ? Math.trunc(Number(raw)) : null);
            const lbl = itemsList.querySelector(`[data-ed-offset-lbl="${idx}"]`);
            if (lbl) lbl.textContent = formatTemplateOffsetLabel(item.offset_days);
          } else if (field === 'action_type') {
            item.action_type = el.checked ? 'day_schedule' : '';
          } else if (field === 'require_submission') {
            item.require_submission = Boolean(el.checked);
            const wrap = itemsList.querySelector(`[data-ed-prompt-wrap="${idx}"]`);
            if (wrap) wrap.classList.toggle('hidden', !item.require_submission);
            if (item.require_submission) {
              expandedItemKeys.add(item.key);
              const panel = itemsList.querySelector(`[data-ed-detail-panel="${idx}"]`);
              if (panel) panel.classList.remove('hidden');
              const tBtn = itemsList.querySelector(`[data-ed-detail-toggle="${idx}"]`);
              if (tBtn) tBtn.textContent = '詳細 ▲';
            }
          } else {
            item[field] = el.value;
          }
        });

        // 日数欄の入力が完了してフォーカスが外れたタイミングで自動日付順ソート（入力中はカーソルを動かさない）
        if (field === 'offset_days') {
          el.addEventListener('change', () => {
            setTimeout(() => {
              const activeEl = document.activeElement;
              let nextFocus = null;
              if (activeEl && itemsList.contains(activeEl) && activeEl.dataset?.edField) {
                const fIdx = Number(activeEl.dataset.edIdx);
                const fItem = list[fIdx];
                if (fItem) {
                  nextFocus = {
                    key: fItem.key,
                    field: activeEl.dataset.edField,
                    selStart: typeof activeEl.selectionStart === 'number' ? activeEl.selectionStart : null,
                    selEnd: typeof activeEl.selectionEnd === 'number' ? activeEl.selectionEnd : null
                  };
                }
              }
              if (sortActiveListByDate()) {
                renderItems(nextFocus);
              }
            }, 0);
          });
        }
      });

      itemsList.querySelectorAll('[data-ed-move]').forEach(btn => btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.edMove);
        const dir = Number(btn.dataset.edDir);
        const nextIdx = idx + dir;
        if (nextIdx < 0 || nextIdx >= list.length) return;
        const [moved] = list.splice(idx, 1);
        list.splice(nextIdx, 0, moved);
        isDirty = true;
        renderItems();
      }));

      itemsList.querySelectorAll('[data-ed-del]').forEach(btn => btn.addEventListener('click', async () => {
        const idx = Number(btn.dataset.edDel);
        if (idx < 0 || idx >= list.length) return;
        const targetIt = list[idx];
        if (targetIt && String(targetIt.title || '').trim()) {
          const ok = await openConfirmDialog({
            title: 'テンプレート項目の削除',
            message: `「${targetIt.title}」をテンプレートから削除しますか？`,
            confirmLabel: '削除する',
            cancelLabel: 'キャンセル',
            tone: 'danger',
            stackButtons: true
          });
          if (!ok) return;
        }
        list.splice(idx, 1);
        isDirty = true;
        updateSingleTargetOptionLabel(selectedKey);
        renderItems();
      }));

      if (focusRestore && focusRestore.key && focusRestore.field) {
        const newIdx = list.findIndex(it => it.key === focusRestore.key);
        if (newIdx >= 0) {
          const targetInput = itemsList.querySelector(`[data-ed-idx="${newIdx}"][data-ed-field="${focusRestore.field}"]`);
          if (targetInput) {
            try {
              targetInput.focus({ preventScroll: true });
              if (focusRestore.selStart !== null && typeof targetInput.setSelectionRange === 'function' && targetInput.type === 'text') {
                targetInput.setSelectionRange(focusRestore.selStart, focusRestore.selEnd ?? focusRestore.selStart);
              }
            } catch (_) {}
          }
        }
      }
    };

    const renderAll = () => {
      sortActiveListByDate();
      renderTargetOptions();
      renderMetaPanel();
      renderItems();
    };

    targetSel.addEventListener('change', () => {
      selectedKey = targetSel.value;
      metaOpen = false;
      sortActiveListByDate();
      renderMetaPanel();
      renderItems();
    });

    root.querySelector('#tpled-add-tpl-btn')?.addEventListener('click', () => {
      const newKey = `custom_${Date.now().toString(36)}`;
      const firstItemKey = `item_${Date.now().toString(36)}`;
      draft.templates.push({
        key: newKey,
        group: 'event',
        monthHint: '',
        label: '新しいテンプレート',
        category: '合宿・行事',
        dateMode: 'event',
        includeCommonDefault: true,
        keywords: [],
        items: [{
          key: firstItemKey,
          title: '',
          offset_days: -14,
          owner_role: 'leader',
          note: '',
          require_submission: false,
          submission_prompt: ''
        }],
        isCustom: true
      });
      isDirty = true;
      selectedKey = newKey;
      metaOpen = true;
      renderAll();
      root.querySelector('#tpled-meta-label')?.focus();
      root.querySelector('#tpled-meta-label')?.select();
    });

    root.querySelector('#tpled-import-defaults-btn')?.addEventListener('click', () => {
      if (typeof getDefaultAdminTaskTemplatesConfig !== 'function') return;
      const defCfg = getDefaultAdminTaskTemplatesConfig();
      const tpl = getActiveTpl();
      const defList = selectedKey === '__common__'
        ? (defCfg.common_items || [])
        : ((defCfg.templates || []).find(t => t.key === tpl?.key)?.items || []);
      const visibleDefList = isAdvUser
        ? defList
        : (typeof stripAdvisorOnlyFromTemplateItems === 'function' ? stripAdvisorOnlyFromTemplateItems(defList) : defList.filter(x => !x.advisor_only));
      if (!visibleDefList.length) {
        showToast('このテンプレートに対応する標準項目はありません', 'info');
        return;
      }
      const list = getActiveList();
      const usedIds = new Set();
      let added = 0;
      for (const dit of visibleDefList) {
        const matched = findMatchingExistingSubtask(dit, list, usedIds);
        if (matched) {
          usedIds.add(String(matched?.id || matched?.item_key || matched?.title || ''));
          continue;
        }
        list.push(JSON.parse(JSON.stringify(dit)));
        added += 1;
      }
      if (added === 0) {
        showToast('すべての標準項目は既に取り込まれています', 'info');
        return;
      }
      isDirty = true;
      sortActiveListByDate();
      updateSingleTargetOptionLabel(selectedKey);
      renderItems();
      showToast(`📥 標準の不足項目を ${added}件取り込みました（「変更を保存」で確定）`, 'success');
    });

    root.querySelector('#tpled-add-item-btn')?.addEventListener('click', () => {
      const list = getActiveList();
      const tpl = getActiveTpl();
      const isNoneDate = Boolean(tpl && tpl.dateMode === 'none');
      const newKey = `item_${Date.now().toString(36)}_${list.length + 1}`;
      // 新規追加直後は入力しやすいよう一旦末尾または該当位置に追加し、その項目のタイトル欄へフォーカスする
      const newItem = {
        key: newKey,
        title: '',
        offset_days: isNoneDate ? null : -14,
        owner_role: 'leader',
        note: '',
        require_submission: false,
        submission_prompt: ''
      };
      list.push(newItem);
      isDirty = true;
      sortActiveListByDate();
      updateSingleTargetOptionLabel(selectedKey);
      renderItems();
      const addedIdx = list.findIndex(it => it.key === newKey);
      const addedCard = itemsList.querySelector(`[data-ed-item="${addedIdx}"]`);
      const addedInput = itemsList.querySelector(`[data-ed-idx="${addedIdx}"][data-ed-field="title"]`);
      if (addedInput) {
        addedInput.focus({ preventScroll: true });
        scrollModalBoxToReveal(addedCard || addedInput, 84);
      }
    });

    const handleBackOrClose = async () => {
      if (isDirty) {
        const ok = await openConfirmDialog({
          title: '未保存のテンプレート',
          message: '編集中のテンプレートがまだ保存されていません。保存せずに閉じますか？',
          confirmLabel: '保存せず閉じる',
          cancelLabel: '編集を続ける',
          tone: 'danger',
          stackButtons: true
        });
        if (!ok) return;
      }
      isDirty = false;
      ui.beforeModalClose = null;
      if (opts.returnOpts) {
        const nextReturn = { ...opts.returnOpts };
        if (selectedKey !== '__common__' && draft.templates.some(t => t.key === selectedKey)) {
          nextReturn.templateKey = selectedKey;
        }
        openAdminTaskTemplateModal(nextReturn);
      } else {
        closeModal(true);
      }
    };

    root.querySelector('#tpled-close-x')?.addEventListener('click', handleBackOrClose);
    root.querySelector('#tpled-cancel-btn')?.addEventListener('click', handleBackOrClose);

    resetBtn?.addEventListener('click', () => withButtonLock(resetBtn, async () => {
      const ok = await openConfirmDialog({
        title: 'テンプレートを初期設定に戻す',
        message: '編集したテンプレートをすべて初期設定（デフォルト）に戻しますか？',
        confirmLabel: '初期設定に戻す',
        cancelLabel: 'キャンセル',
        tone: 'danger',
        stackButtons: true
      });
      if (!ok) return;
      try {
        await resetAdminTaskTemplatesConfig();
        isDirty = false;
        ui.beforeModalClose = null;
        showToast('テンプレートを初期設定に戻しました', 'success');
        if (opts.returnOpts) {
          openAdminTaskTemplateModal({ ...opts.returnOpts, templateKey: undefined });
        } else {
          closeModal(true);
        }
      } catch (err) {
        showToast(`リセットエラー：${err?.message || err}`, 'error');
      }
    }));

    saveBtn?.addEventListener('click', async () => {
      for (const tpl of draft.templates) {
        if (!String(tpl.label || '').trim()) {
          selectedKey = tpl.key;
          metaOpen = true;
          renderAll();
          showToast('テンプレート名を入力してください', 'error');
          return;
        }
      }
      const cleaned = normalizeAdminTaskTemplatesConfig(draft, { includeAdvisorOnly: isAdvUser });
      if (!cleaned.templates.length) {
        showToast('テンプレートを1件以上残してください', 'error');
        return;
      }
      saveBtn.disabled = true;
      saveBtn.textContent = '保存中...';
      try {
        await saveAdminTaskTemplatesConfig(cleaned);
        isDirty = false;
        ui.beforeModalClose = null;
        showToast('💾 事務タスクテンプレートを保存しました！', 'success');
        if (opts.returnOpts) {
          const nextReturn = { ...opts.returnOpts };
          if (selectedKey !== '__common__' && cleaned.templates.some(t => t.key === selectedKey)) {
            nextReturn.templateKey = selectedKey;
          } else {
            nextReturn.templateKey = cleaned.templates[0]?.key;
          }
          openAdminTaskTemplateModal(nextReturn);
        } else {
          closeModal(true);
        }
      } catch (err) {
        saveBtn.disabled = false;
        saveBtn.textContent = '💾 変更を保存';
        showToast(`保存エラー：${err?.message || err}`, 'error');
      }
    });

    renderAll();
  }, { wide: true });
}
window.openAdminTaskTemplateEditorModal = openAdminTaskTemplateEditorModal;

function getEffectiveAdminTaskTab() {
  if (ui.adminTaskTab === 'all' || ui.adminTaskTab === 'mine' || ui.adminTaskTab === 'past') {
    return ui.adminTaskTab;
  }
  return (typeof canManageAdminTasks === 'function' && canManageAdminTasks()) ? 'all' : 'mine';
}

function computeFilteredAdminTasks(all) {
  const myUid = currentUser?.id || '';
  const tab = getEffectiveAdminTaskTab();
  const isAdvUser = typeof isAdvisor === 'function' && isAdvisor();
  const catFilter = ui.adminTaskCatFilter || 'all';
  const eventFilter = ui.adminTaskEventFilter || 'all';
  const assigneeFilter = ui.adminTaskAssigneeFilter || 'all';
  const fyFilter = ui.adminTaskFyFilter || 'all';
  const visibilityFilter = isAdvUser ? (ui.adminTaskVisibilityFilter || 'all') : 'all';
  const phaseFilter = ui.adminTaskPhaseFilter || 'all';
  const kw = String(ui.adminTaskKw || '').trim().toLowerCase();

  const openTasks = all.filter(t => t.status === 'open');
  const myOpenTasks = openTasks.filter(t => hasActiveAdminTaskUnitForUser(t, myUid));
  const doneOrArchived = all.filter(t => t.status !== 'open');

  const includeEventDone = eventFilter !== 'all' && ui.adminTaskEventShowDone !== false;
  let pool = tab === 'mine'
    ? (includeEventDone ? all.filter(t => isUserAssignedToAdminTask(t, myUid)) : myOpenTasks)
    : (tab === 'past' ? all : (includeEventDone ? all : openTasks));
  if (tab === 'past' && ui.adminTaskPastOnlyDone !== false && !includeEventDone) {
    pool = doneOrArchived;
  }

  const filtered = pool.filter(t => {
    if (eventFilter !== 'all' && !isAdminTaskLinkedToEvent(t, eventFilter)) return false;
    if (catFilter !== 'all' && t.category !== catFilter) return false;
    if (tab === 'all' && assigneeFilter !== 'all') {
      if (assigneeFilter === '__unassigned__') {
        const hasHiddenUndoneAdv = !isAdvUser && Boolean(t.has_undone_advisor_subtasks);
        if (t.subtasks.length === 0) {
          if (t.assignee_ids.length > 0) return false;
        } else {
          const hasUnassignedSub = t.subtasks.some(s => (includeEventDone || !s.done) && getSubtaskAssigneeIds(s).length === 0);
          const parentFinishUnassigned = !hasHiddenUndoneAdv && t.subtasks.every(s => s.done) && t.assignee_ids.length === 0;
          if (!hasUnassignedSub && !parentFinishUnassigned) return false;
        }
      } else if (!(includeEventDone ? isUserAssignedToAdminTask(t, assigneeFilter) : hasActiveAdminTaskUnitForUser(t, assigneeFilter))) {
        return false;
      }
    }
    if (tab === 'past' && fyFilter !== 'all' && String(t.fiscal_year) !== String(fyFilter)) return false;
    if (visibilityFilter === 'advisor_only') {
      const hasAdvSub = Array.isArray(t.subtasks) && t.subtasks.some(s => Boolean(s.advisor_only));
      if (!t.advisor_only && !hasAdvSub) return false;
    } else if (visibilityFilter === 'public') {
      if (t.advisor_only) return false;
      if (Array.isArray(t.subtasks) && t.subtasks.length > 0 && t.subtasks.every(s => Boolean(s.advisor_only))) return false;
    }
    if (phaseFilter !== 'all') {
      const hasPhase = Array.isArray(t.subtasks) && t.subtasks.some(s => String(s.phase_label || '') === phaseFilter);
      if (!hasPhase) return false;
    }
    if (kw) {
      const hay = `${t.title} ${t.description} ${t.category} ${t.subtasks.map(s => `${s.title} ${s.description || ''}`).join(' ')}`.toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  }).sort((a, b) => {
    if (tab !== 'past' && (a.status === 'open') !== (b.status === 'open')) {
      return a.status === 'open' ? -1 : 1;
    }
    if (tab === 'past' || a.status !== 'open') {
      const daDone = a.due_date || String(a.completed_at || a.updated_at || a.created_at || '').slice(0, 10);
      const dbDone = b.due_date || String(b.completed_at || b.updated_at || b.created_at || '').slice(0, 10);
      return String(dbDone).localeCompare(String(daDone));
    }
    const da = getEffectiveAdminTaskDueDate(a, { uid: tab === 'mine' ? myUid : '' });
    const db_ = getEffectiveAdminTaskDueDate(b, { uid: tab === 'mine' ? myUid : '' });
    if (da !== db_) return da.localeCompare(db_);
    const pOrd = { high: 0, normal: 1, low: 2 };
    return (pOrd[a.priority] ?? 1) - (pOrd[b.priority] ?? 1);
  });

  return { filtered, tab, myUid, kw, assigneeFilter, includeEventDone, visibilityFilter, phaseFilter };
}

function renderDateOrderedFlatListHTML(filtered, { tab, myUid, kw, assigneeFilter, includeEventDone, visibilityFilter = 'all', phaseFilter = 'all' }) {
  const activeUnits = [];
  const doneSubUnits = [];
  const pOrd = { high: 0, normal: 1, low: 2 };

  for (const t of filtered) {
    const parentMatchesKw = !kw || `${t.title} ${t.description} ${t.category}`.toLowerCase().includes(kw);
    const subs = t.subtasks || [];
    if (subs.length === 0) {
      const isDone = t.status !== 'open';
      const unit = { kind: 'task', task: t, sub: null, dueDate: t.due_date || '', isDone };
      if (isDone) doneSubUnits.push(unit);
      else activeUnits.push(unit);
      continue;
    }

    let hasAnyVisibleUndone = false;
    for (const st of subs) {
      if (visibilityFilter === 'advisor_only' && !t.advisor_only && !st.advisor_only) continue;
      if (visibilityFilter === 'public' && (t.advisor_only || st.advisor_only)) continue;
      if (phaseFilter !== 'all' && String(st.phase_label || '') !== phaseFilter) continue;
      if (tab === 'mine' && !isUserAssignedToSubtask(t, st, myUid)) continue;
      if (tab === 'all' && assigneeFilter && assigneeFilter !== 'all') {
        const stAsg = getSubtaskAssigneeIds(st);
        if (assigneeFilter === '__unassigned__') {
          if (stAsg.length > 0) continue;
        } else if (!isUserAssignedToSubtask(t, st, assigneeFilter)) {
          continue;
        }
      }
      if (kw && !parentMatchesKw) {
        const stHay = `${st.title} ${st.description || ''}`.toLowerCase();
        if (!stHay.includes(kw)) continue;
      }
      const due = st.due_date || t.due_date || '';
      if (st.done) {
        doneSubUnits.push({ kind: 'sub', task: t, sub: st, dueDate: due, isDone: true });
      } else {
        hasAnyVisibleUndone = true;
        activeUnits.push({ kind: 'sub', task: t, sub: st, dueDate: due, isDone: false });
      }
    }

    if (!hasAnyVisibleUndone && t.status === 'open' && subs.every(s => s.done)) {
      const canSeeAdvNow = typeof isAdvisor === 'function' && isAdvisor();
      if (!canSeeAdvNow && t.has_undone_advisor_subtasks) {
        // 顧問専用の未完了サブタスクが残っているため、非顧問への完了促進カードを出さない
      } else if (tab === 'all' && assigneeFilter === '__unassigned__') {
        if (t.assignee_ids.length === 0) activeUnits.push({ kind: 'parent_finish', task: t, sub: null, dueDate: t.due_date || '', isDone: false });
      } else if (tab === 'all' && assigneeFilter && assigneeFilter !== 'all') {
        if (isUserAssignedToAdminTask(t, assigneeFilter)) activeUnits.push({ kind: 'parent_finish', task: t, sub: null, dueDate: t.due_date || '', isDone: false });
      } else if (tab !== 'mine' || (typeof canToggleAdminTask === 'function' ? canToggleAdminTask(t) : isUserAssignedToAdminTask(t, myUid))) {
        activeUnits.push({ kind: 'parent_finish', task: t, sub: null, dueDate: t.due_date || '', isDone: false });
      }
    }
  }

  const sortUnitsAsc = list => list.sort((a, b) => {
    const da = a.dueDate || '9999-12-31';
    const db_ = b.dueDate || '9999-12-31';
    if (da !== db_) return da.localeCompare(db_);
    const pa = pOrd[a.task.priority] ?? 1;
    const pb = pOrd[b.task.priority] ?? 1;
    if (pa !== pb) return pa - pb;
    const ta = a.sub ? a.sub.title : a.task.title;
    const tb = b.sub ? b.sub.title : b.task.title;
    return String(ta || '').localeCompare(String(tb || ''), 'ja');
  });

  sortUnitsAsc(activeUnits);
  sortUnitsAsc(doneSubUnits);

  if (!activeUnits.length && !doneSubUnits.length) {
    const canManage = canManageAdminTasks();
    return `
      <div class="p-8 rounded-3xl bg-white border border-slate-200 text-center space-y-2">
        <p class="text-sm font-extrabold text-slate-600">
          ${tab === 'mine' ? '🎉 現在あなたが担当の未完了タスクはありません' : '該当する事務タスクはありません'}
        </p>
        ${canManage && tab !== 'past' ? '<p class="text-[11px] text-slate-400">右上の「🧩 テンプレから」「＋ タスク作成」「📦 過去から一括」から追加できます。</p>' : ''}
      </div>
    `;
  }

  const bucketDefs = [
    { key: 'overdue', label: '期限超過', cls: 'text-rose-700' },
    { key: 'soon', label: '今日〜7日以内', cls: 'text-amber-800' },
    { key: 'month', label: '1か月以内', cls: 'text-slate-700' },
    { key: 'later', label: '来月以降', cls: 'text-slate-500' },
    { key: 'nodate', label: '期限未設定', cls: 'text-slate-500' }
  ];

  const flatLimit = Math.max(50, Number(ui.adminTaskVisibleLimit) || 50);
  const shownActiveUnits = activeUnits.slice(0, flatLimit);
  const remainActiveUnits = Math.max(0, activeUnits.length - shownActiveUnits.length);

  const bucketMap = new Map(bucketDefs.map(b => [b.key, []]));
  for (const u of shownActiveUnits) {
    const info = formatSimpleDueMeta(u.dueDate, false);
    const bKey = bucketMap.has(info.bucket) ? info.bucket : 'nodate';
    bucketMap.get(bKey).push(u);
  }

  const seenParentIds = new Set();
  const sectionsHtml = [];
  for (const b of bucketDefs) {
    const items = bucketMap.get(b.key) || [];
    if (!items.length) continue;
    sectionsHtml.push(`
      <div class="space-y-1.5">
        <div class="flex items-center justify-between px-1 pt-1">
          <span class="text-xs font-extrabold ${b.cls}">${b.label}（${items.length}）</span>
        </div>
        <div class="space-y-1.5">
          ${items.map(u => {
            const first = !seenParentIds.has(u.task.id);
            if (first) seenParentIds.add(u.task.id);
            return renderAdminTaskDateUnitCardHTML(u, { isFirstForParent: first, isPastMode: false });
          }).join('')}
        </div>
      </div>
    `);
  }

  const moreActiveHtml = remainActiveUnits > 0 ? `
    <div class="pt-1 text-center">
      <button type="button" id="atask-show-more-btn" class="min-h-[44px] px-4 py-2 rounded-2xl bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-extrabold shadow-sm transition">
        ▼ さらに${Math.min(50, remainActiveUnits)}件を表示（残り ${remainActiveUnits}件）
      </button>
    </div>
  ` : '';

  const showDone = Boolean(includeEventDone || ui.adminTaskFlatShowDone);
  const doneHtml = doneSubUnits.length ? `
    <div class="pt-2 space-y-1.5">
      ${!includeEventDone ? `
        <button type="button" id="atask-flat-done-toggle"
          class="w-full py-2 px-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-extrabold text-center transition">
          ✅ 進行中タスク内の完了済み項目（${doneSubUnits.length}件）を${showDone ? '隠す ▲' : '表示 ▼'}
        </button>
      ` : `<span class="inline-block px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-extrabold">✅ 完了済み（${doneSubUnits.length}）</span>`}
      ${showDone ? `
        <div class="space-y-1.5">
          ${doneSubUnits.slice(0, flatLimit).map(u => {
            const first = !seenParentIds.has(u.task.id);
            if (first) seenParentIds.add(u.task.id);
            return renderAdminTaskDateUnitCardHTML(u, { isFirstForParent: first, isPastMode: false });
          }).join('')}
        </div>
      ` : ''}
    </div>
  ` : '';

  return `<div class="space-y-3">${sectionsHtml.join('')}${moreActiveHtml}${doneHtml}</div>`;
}

function renderAdminTasksListRegionHTML(allTasks = null) {
  const all = allTasks || getNormalizedAdminTasks();
  const canManage = canManageAdminTasks();
  const state = computeFilteredAdminTasks(all);
  const { filtered, tab, visibilityFilter, phaseFilter } = state;
  const viewMode = ui.adminTaskViewMode || 'date'; // 'date' | 'group'

  if (!filtered.length) {
    return `
      <div class="p-8 rounded-3xl bg-white border border-slate-200 text-center space-y-2">
        <p class="text-sm font-extrabold text-slate-600">
          ${tab === 'mine' ? '🎉 現在あなたが担当の未完了タスクはありません' : '該当する事務タスクはありません'}
        </p>
        ${canManage && tab !== 'past' ? '<p class="text-[11px] text-slate-400">右上の「🧩 テンプレから」「＋ タスク作成」「📦 過去から一括」から追加できます。</p>' : ''}
      </div>
    `;
  }

  if (tab !== 'past' && viewMode === 'date') {
    return renderDateOrderedFlatListHTML(filtered, state);
  }

  const listLimit = Math.max(50, Number(ui.adminTaskVisibleLimit) || 50);
  const shownFiltered = filtered.slice(0, listLimit);
  const remainFiltered = Math.max(0, filtered.length - shownFiltered.length);
  const withSubs = shownFiltered.filter(t => t.subtasks.length > 0);
  const openSet = ui.openAdminTaskGroupIds instanceof Set ? ui.openAdminTaskGroupIds : new Set();
  const allOpened = withSubs.length > 0 && withSubs.every(t => openSet.has(t.id));

  return `
    <div class="space-y-2">
      ${withSubs.length > 1 ? `
        <div class="flex items-center justify-between px-1">
          <span class="text-[10px] font-bold text-slate-500">${tab === 'past' ? '📅 新しい日付順' : '📅 直近の期限順'}（${filtered.length}件${remainFiltered > 0 ? `中 ${shownFiltered.length}件表示` : ''}）</span>
          <button type="button" id="atask-toggle-all-groups" data-all-open="${allOpened ? '1' : '0'}"
            class="text-[10px] font-extrabold text-indigo-700 hover:underline">
            ${allOpened ? '▲ サブタスクをすべて折りたたむ' : '▼ サブタスクをすべて展開'}
          </button>
        </div>
      ` : ''}
      ${shownFiltered.map(t => renderAdminTaskCardHTML(t, { isPastMode: tab === 'past', isMineMode: tab === 'mine', visibilityFilter, phaseFilter, assigneeFilter: tab === 'all' ? state.assigneeFilter : 'all' })).join('')}
      ${remainFiltered > 0 ? `
        <div class="pt-1 text-center">
          <button type="button" id="atask-show-more-btn" class="min-h-[44px] px-4 py-2 rounded-2xl bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-extrabold shadow-sm transition">
            ▼ さらに${Math.min(50, remainFiltered)}件を表示（残り ${remainFiltered}件）
          </button>
        </div>
      ` : ''}
    </div>
  `;
}

function renderAdminTasksView() {
  const all = getNormalizedAdminTasks();
  const myUid = currentUser?.id || '';
  const canManage = canManageAdminTasks();
  const isAdvUser = typeof isAdvisor === 'function' && isAdvisor();
  const tab = getEffectiveAdminTaskTab();
  const viewMode = ui.adminTaskViewMode || 'date';
  const catFilter = ui.adminTaskCatFilter || 'all';
  const eventFilter = ui.adminTaskEventFilter || 'all';
  const assigneeFilter = ui.adminTaskAssigneeFilter || 'all';
  const fyFilter = ui.adminTaskFyFilter || 'all';
  const visibilityFilter = isAdvUser ? (ui.adminTaskVisibilityFilter || 'all') : 'all';
  const phaseFilter = ui.adminTaskPhaseFilter || 'all';
  const activeFilterCount =
    (catFilter !== 'all' ? 1 : 0) +
    (tab === 'all' && assigneeFilter !== 'all' ? 1 : 0) +
    (tab === 'past' && fyFilter !== 'all' ? 1 : 0) +
    (visibilityFilter !== 'all' ? 1 : 0) +
    (phaseFilter !== 'all' ? 1 : 0) +
    (String(ui.adminTaskKw || '').trim() ? 1 : 0);
  const showFilterBox = Boolean(ui.adminTaskFilterOpen || activeFilterCount > 0);

  const summary = summarizeAdminTasks(all, myUid, canVerifyAdminTask());
  const { openUnitCount, myOpenUnitCount, pastUnitCount, pendingVerifyItems, categories, fiscalYears } = summary;

  const seasonalSuggestions = (canManage && tab === 'all' && !ui.adminTaskHideSeasonal)
    ? getLastYearSeasonalSuggestions(all)
    : [];

  const phaseSourceTasks = tab === 'past'
    ? all.filter(t => t.status !== 'open')
    : all.filter(t => t.status === 'open');
  const availablePhases = [...new Set(
    phaseSourceTasks.flatMap(t => (Array.isArray(t?.subtasks) ? t.subtasks.map(s => String(s?.phase_label || '').trim()) : [])).filter(Boolean)
  )];
  if (phaseFilter !== 'all' && !availablePhases.includes(phaseFilter)) {
    availablePhases.push(phaseFilter);
  }
  const kobunrenPromptHtml = renderKobunrenSeasonalPromptCardHTML();

  const activeMembers = getActiveAssignableMembers();

  return `
    <div class="space-y-2.5">
      <!-- コンパクトヘッダー＆3タブ -->
      <section class="p-3.5 rounded-3xl bg-gradient-to-br from-navy-900 to-indigo-950 text-white shadow-sm space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <h2 class="text-base font-extrabold">📋 事務タスク</h2>
          ${canManage ? `
            <button type="button" id="atask-add-menu-btn"
              class="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-navy-950 text-xs font-extrabold whitespace-nowrap shadow-sm transition">
              ＋ 追加
            </button>
          ` : ''}
        </div>

        <div class="grid grid-cols-3 gap-1 bg-white/10 p-1 rounded-2xl">
          ${!canManage ? `
            <button type="button" data-atab="mine"
              class="atab-btn min-h-[44px] px-1 py-1.5 rounded-xl text-[10px] sm:text-[11px] font-extrabold leading-tight flex flex-col sm:flex-row items-center justify-center sm:gap-1 transition ${tab === 'mine' ? 'bg-white text-navy-900 shadow-sm' : 'text-indigo-100 hover:bg-white/10'}">
              <span>自分担当</span><span class="text-[10px] opacity-90">(${myOpenUnitCount})</span>
            </button>
            <button type="button" data-atab="all"
              class="atab-btn min-h-[44px] px-1 py-1.5 rounded-xl text-[10px] sm:text-[11px] font-extrabold leading-tight flex flex-col sm:flex-row items-center justify-center sm:gap-1 transition ${tab === 'all' ? 'bg-white text-navy-900 shadow-sm' : 'text-indigo-100 hover:bg-white/10'}">
              <span>全体</span><span class="text-[10px] opacity-90">(${openUnitCount})</span>
            </button>
          ` : `
            <button type="button" data-atab="all"
              class="atab-btn min-h-[44px] px-1 py-1.5 rounded-xl text-[10px] sm:text-[11px] font-extrabold leading-tight flex flex-col sm:flex-row items-center justify-center sm:gap-1 transition ${tab === 'all' ? 'bg-white text-navy-900 shadow-sm' : 'text-indigo-100 hover:bg-white/10'}">
              <span>全体</span><span class="text-[10px] opacity-90">(${openUnitCount})</span>
            </button>
            <button type="button" data-atab="mine"
              class="atab-btn min-h-[44px] px-1 py-1.5 rounded-xl text-[10px] sm:text-[11px] font-extrabold leading-tight flex flex-col sm:flex-row items-center justify-center sm:gap-1 transition ${tab === 'mine' ? 'bg-white text-navy-900 shadow-sm' : 'text-indigo-100 hover:bg-white/10'}">
              <span>自分担当</span><span class="text-[10px] opacity-90">(${myOpenUnitCount})</span>
            </button>
          `}
          <button type="button" data-atab="past"
            class="atab-btn min-h-[44px] px-1 py-1.5 rounded-xl text-[10px] sm:text-[11px] font-extrabold leading-tight flex flex-col sm:flex-row items-center justify-center sm:gap-1 transition ${tab === 'past' ? 'bg-white text-navy-900 shadow-sm' : 'text-indigo-100 hover:bg-white/10'}">
            <span>完了・過去</span><span class="text-[10px] opacity-90">(${pastUnitCount})</span>
          </button>
        </div>
      </section>

      ${kobunrenPromptHtml}

      ${pendingVerifyItems.length ? `
        <button type="button" id="atask-open-pending-verify"
          class="w-full px-3.5 py-2.5 rounded-2xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 flex items-center justify-between gap-2 text-left transition">
          <span class="text-xs font-extrabold text-emerald-950">👀 顧問の確認・承認待ち（${pendingVerifyItems.length}件）</span>
          <span class="text-xs font-extrabold text-emerald-700 shrink-0">確認する ›</span>
        </button>
      ` : ''}

      ${seasonalSuggestions.length ? `
        <div class="px-3.5 py-2 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-2">
          <button type="button" id="atask-open-seasonal" class="flex-1 min-w-0 text-left flex items-center justify-between gap-2">
            <span class="text-xs font-extrabold text-amber-950 truncate">🗓️ 昨年度同時期の候補（${seasonalSuggestions.length}件）</span>
            <span class="text-xs font-extrabold text-amber-800 shrink-0">見る ›</span>
          </button>
          <button type="button" id="atask-seasonal-hide" title="今回非表示にする"
            class="w-6 h-6 rounded-full bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-extrabold shrink-0">×</button>
        </div>
      ` : ''}

      ${eventFilter !== 'all' ? `
        <div class="flex items-center justify-between gap-2 flex-wrap px-3 py-2 rounded-2xl bg-amber-50 border border-amber-200 text-xs font-extrabold text-amber-950">
          <span class="truncate">🎤 ${esc(getEventNameById(eventFilter) || '指定本番')}</span>
          <div class="flex items-center gap-2 shrink-0">
            <label class="inline-flex items-center gap-1 text-[11px] font-bold text-amber-900 cursor-pointer">
              <input type="checkbox" id="atask-ev-show-done" ${ui.adminTaskEventShowDone !== false ? 'checked' : ''} class="rounded text-indigo-600">
              <span>完了済も含む</span>
            </label>
            <button type="button" id="atask-clear-ev-f" class="px-2 py-0.5 rounded-lg bg-white hover:bg-amber-100 border border-amber-300 text-[11px]">× 解除</button>
          </div>
        </div>
      ` : ''}

      <!-- 1行ツールバー（表示切替 ＋ 顧問のみクイック切替 ＋ 検索・絞込トグル） -->
      <div class="flex items-center justify-between gap-1.5 flex-wrap">
        <div class="flex items-center gap-1.5">
          ${tab !== 'past' ? `
            <div class="inline-flex items-center gap-1 p-0.5 rounded-xl bg-slate-100 border border-slate-200">
              <button type="button" data-atask-vmode="date"
                class="atask-vmode-btn px-2.5 py-1 rounded-lg text-xs font-extrabold transition ${viewMode === 'date' ? 'bg-white text-indigo-900 shadow-sm' : 'text-slate-600'}">
                日付順
              </button>
              <button type="button" data-atask-vmode="group"
                class="atask-vmode-btn px-2.5 py-1 rounded-lg text-xs font-extrabold transition ${viewMode === 'group' ? 'bg-white text-indigo-900 shadow-sm' : 'text-slate-600'}">
                行事別
              </button>
            </div>
          ` : '<span class="text-xs font-bold text-slate-500 px-1">過去・完了タスク</span>'}
          ${isAdvUser ? `
            <button type="button" id="atask-adv-only-quick"
              class="px-2.5 py-1.5 rounded-xl border text-xs font-extrabold whitespace-nowrap transition ${visibilityFilter === 'advisor_only' ? 'bg-slate-800 border-slate-800 text-white shadow-sm' : 'bg-white border-slate-200 text-slate-700 hover:bg-rose-50'}">
              🔒 顧問のみ
            </button>
          ` : ''}
        </div>
        <button type="button" id="atask-toggle-filters"
          class="px-3 py-1.5 rounded-xl border text-xs font-extrabold transition ${activeFilterCount > 0 ? 'bg-indigo-50 border-indigo-300 text-indigo-800' : 'bg-white border-slate-200 text-slate-600'}">
          🔍 検索・絞込${activeFilterCount > 0 ? ` (${activeFilterCount})` : ''} ${showFilterBox ? '▲' : '▼'}
        </button>
      </div>

      ${availablePhases.length ? `
        <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
          <button type="button" data-atask-phase="all"
            class="atask-phase-chip min-h-[34px] px-2.5 py-1 rounded-full border text-[11px] font-extrabold whitespace-nowrap shrink-0 transition ${phaseFilter === 'all' ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-slate-200 text-slate-600 hover:bg-indigo-50'}">
            全フェーズ
          </button>
          ${availablePhases.map(ph => `
            <button type="button" data-atask-phase="${esc(ph)}"
              class="atask-phase-chip min-h-[34px] px-2.5 py-1 rounded-full border text-[11px] font-extrabold whitespace-nowrap shrink-0 transition ${phaseFilter === ph ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-slate-200 text-slate-600 hover:bg-indigo-50'}">
              ${esc(ph)}
            </button>
          `).join('')}
        </div>
      ` : ''}

      <!-- 折りたたみ検索・絞り込みパネル -->
      <section class="${showFilterBox ? '' : 'hidden '}p-3 rounded-2xl bg-white border border-slate-200 space-y-2">
        <input id="atask-kw" type="search" value="${esc(ui.adminTaskKw || '')}" placeholder="キーワード検索..."
          class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        <div class="flex flex-wrap gap-1.5">
          <select id="atask-cat-f" class="px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="all">全カテゴリ</option>
            ${categories.map(c => `<option value="${esc(c)}" ${catFilter === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
          </select>
          ${tab === 'all' ? `
            <select id="atask-asg-f" class="px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
              <option value="all">全担当者</option>
              <option value="__unassigned__" ${assigneeFilter === '__unassigned__' ? 'selected' : ''}>未割当のみ</option>
              ${activeMembers.map(m => `<option value="${esc(m.id)}" ${assigneeFilter === m.id ? 'selected' : ''}>${esc(m.nickname || '部員')}</option>`).join('')}
            </select>
          ` : ''}
          ${tab === 'past' ? `
            <select id="atask-fy-f" class="px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
              <option value="all">全年度</option>
              ${fiscalYears.map(y => `<option value="${esc(y)}" ${String(fyFilter) === String(y) ? 'selected' : ''}>${esc(y)}年度</option>`).join('')}
            </select>
          ` : ''}
          ${isAdvUser ? `
            <select id="atask-vis-f" class="px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
              <option value="all" ${visibilityFilter === 'all' ? 'selected' : ''}>公開範囲：すべて</option>
              <option value="advisor_only" ${visibilityFilter === 'advisor_only' ? 'selected' : ''}>🔒 顧問のみ</option>
              <option value="public" ${visibilityFilter === 'public' ? 'selected' : ''}>👥 部員にも公開</option>
            </select>
          ` : ''}
          ${activeFilterCount > 0 ? `
            <button type="button" id="atask-reset-filters"
              class="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-extrabold">
              クリア
            </button>
          ` : ''}
        </div>
        ${tab === 'past' ? `
          <label class="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 cursor-pointer">
            <input type="checkbox" id="atask-past-only-done" ${ui.adminTaskPastOnlyDone !== false ? 'checked' : ''} class="rounded text-indigo-600">
            <span>完了済みのみ表示</span>
          </label>
        ` : ''}
      </section>

      <!-- タスク一覧 -->
      <section id="atask-list-region">
        ${renderAdminTasksListRegionHTML(all)}
      </section>
    </div>
  `;
}

function bindAdminTasksListActions(scopeEl) {
  if (!scopeEl) return;
  const targetEl = scopeEl.id === 'atask-list-region'
    ? scopeEl
    : (scopeEl.querySelector?.('#atask-list-region') || scopeEl);
  if (targetEl.dataset?.ataskListDelegated === '1') return;
  if (targetEl.dataset) targetEl.dataset.ataskListDelegated = '1';

  const rerenderKeepScroll = () => {
    const y = window.scrollY;
    renderView();
    window.scrollTo(0, y);
  };

  targetEl.addEventListener('click', async e => {
    const target = e.target;
    if (!target || typeof target.closest !== 'function') return;

    const showMoreBtn = target.closest('#atask-show-more-btn');
    if (showMoreBtn) {
      ui.adminTaskVisibleLimit = (Number(ui.adminTaskVisibleLimit) || 50) + 50;
      const region = document.getElementById('atask-list-region');
      if (region) region.innerHTML = renderAdminTasksListRegionHTML();
      else rerenderKeepScroll();
      return;
    }

    const detailBtn = target.closest('.atask-detail-btn');
    if (detailBtn) {
      const tid = detailBtn.dataset.ataskDetail || '';
      const sid = detailBtn.dataset.detailSub || '';
      const isPastMode = detailBtn.dataset.detailPast === '1';
      if (tid) openAdminTaskDetailModal(tid, sid, { isPastMode });
      return;
    }

    const trialOpsBtn = target.closest('.atask-open-trial-ops-btn');
    if (trialOpsBtn) {
      const eid = trialOpsBtn.dataset.ataskOpenTrialOps || '';
      if (eid && typeof openEventOpsPackModal === 'function') openEventOpsPackModal(eid, 'trial');
      return;
    }

    const trialHoBtn = target.closest('.atask-open-trial-ho-btn');
    if (trialHoBtn) {
      const eid = trialHoBtn.dataset.ataskOpenTrialHo || '';
      if (typeof openClubTrialHandoverModal === 'function') openClubTrialHandoverModal(eid);
      return;
    }

    if (target.closest('#atask-flat-done-toggle')) {
      ui.adminTaskFlatShowDone = !ui.adminTaskFlatShowDone;
      rerenderKeepScroll();
      return;
    }

    const toggleAllBtn = target.closest('#atask-toggle-all-groups');
    if (toggleAllBtn) {
      const allOpen = toggleAllBtn.dataset.allOpen === '1';
      if (!(ui.openAdminTaskGroupIds instanceof Set)) ui.openAdminTaskGroupIds = new Set();
      if (allOpen) {
        ui.openAdminTaskGroupIds.clear();
      } else {
        const all = getNormalizedAdminTasks();
        const { filtered } = computeFilteredAdminTasks(all);
        filtered.forEach(t => {
          if (t.subtasks.length > 0) ui.openAdminTaskGroupIds.add(t.id);
        });
      }
      rerenderKeepScroll();
      return;
    }

    const grpToggle = target.closest('[data-atask-group-toggle]');
    if (grpToggle) {
      const tid = grpToggle.dataset.ataskGroupToggle;
      if (!tid) return;
      if (!(ui.openAdminTaskGroupIds instanceof Set)) ui.openAdminTaskGroupIds = new Set();
      if (ui.openAdminTaskGroupIds.has(tid)) ui.openAdminTaskGroupIds.delete(tid);
      else ui.openAdminTaskGroupIds.add(tid);
      rerenderKeepScroll();
      return;
    }

    const doneSubToggle = target.closest('[data-atask-donesub-toggle]');
    if (doneSubToggle) {
      const tid = doneSubToggle.dataset.ataskDonesubToggle;
      if (!tid) return;
      if (!(ui.openAdminTaskDoneSubIds instanceof Set)) ui.openAdminTaskDoneSubIds = new Set();
      if (ui.openAdminTaskDoneSubIds.has(tid)) ui.openAdminTaskDoneSubIds.delete(tid);
      else ui.openAdminTaskDoneSubIds.add(tid);
      rerenderKeepScroll();
      return;
    }

    const syncBtn = target.closest('.atask-sync-evdate-btn');
    if (syncBtn) {
      await withButtonLock(syncBtn, async () => {
        const tid = syncBtn.dataset.ataskSyncEvdate || '';
        const raw = (db.adminTasks || []).find(x => x && x.id === tid);
        const t = normalizeAdminTask(raw);
        if (!t || !t.due_date) return;
        const preferredEvId = (ui.adminTaskEventFilter && ui.adminTaskEventFilter !== 'all') ? ui.adminTaskEventFilter : '';
        const ev = resolvePrimaryLinkedEventForTask(t, preferredEvId);
        const evDate = String(ev?.date || '').slice(0, 10);
        const expectedDue = evDate ? shiftDateISOByDays(evDate, Number.isInteger(t.due_offset_days) ? t.due_offset_days : 0) : '';
        if (!evDate || expectedDue === String(t.due_date).slice(0, 10)) return;
        const oldAnchorDate = Number.isInteger(t.due_offset_days)
          ? shiftDateISOByDays(t.due_date, -t.due_offset_days)
          : t.due_date;
        const delta = diffCalendarDaysISO(oldAnchorDate, evDate);
        if (delta === null || delta === 0) return;
        const sign = delta > 0 ? `+${delta}日` : `${delta}日`;
        const okSync = await openConfirmDialog({
          title: '本番日に合わせて期限を同期',
          message: `「${t.title}」の親期限・全サブタスク期限を、本番日（${formatShortDate(evDate)}）に合わせて ${sign} 同期しますか？`,
          confirmLabel: '同期する',
          cancelLabel: 'キャンセル',
          tone: 'primary'
        });
        if (!okSync) return;
        try {
          await syncSingleAdminTaskToEventDate(t, oldAnchorDate, evDate);
          rerenderKeepScroll();
          showToast(`🔄 本番日（${formatShortDate(evDate)}）に合わせて期限を同期しました`, 'success');
        } catch (err) {
          showToast(`同期エラー：${err?.message || err}`, 'error');
        }
      });
      return;
    }

    const dismissParentBtn = target.closest('.atask-dismiss-parent-btn');
    if (dismissParentBtn) {
      const tid = dismissParentBtn.dataset.dismissParentDone || '';
      if (!tid) return;
      ui.dismissedParentDonePrompt = ui.dismissedParentDonePrompt || {};
      ui.dismissedParentDonePrompt[tid] = true;
      rerenderKeepScroll();
      return;
    }

    const toggleBtn = target.closest('.atask-toggle-btn');
    if (toggleBtn) {
      if (toggleBtn.disabled) return;
      const id = toggleBtn.dataset.ataskToggle;
      const raw = (db.adminTasks || []).find(x => x.id === id);
      const t = normalizeAdminTask(raw);
      if (!t || !canToggleAdminTask(t)) return;
      const nextDone = t.status === 'open';
      if (nextDone && t.require_submission) {
        if (!(typeof isAdvisor === 'function' && isAdvisor()) && t.has_undone_advisor_subtasks) {
          showToast('顧問専用の事務手続きが残っているため、親タスクの最終完了は顧問が行います', 'info');
          return;
        }
        openAdminTaskSubmitModal(t, null);
        return;
      }
      if (nextDone && !(typeof isAdvisor === 'function' && isAdvisor()) && t.has_undone_advisor_subtasks) {
        showToast('顧問専用の事務手続きが残っているため、親タスクの最終完了は顧問が行います', 'info');
        return;
      }
      toggleBtn.disabled = true;
      try {
        const savedTask = await updateAdminTaskStatusAtomic(t.id, {
          status: nextDone ? 'done' : 'open',
          completed_by: nextDone ? (currentUser?.id || null) : null,
          completed_at: nextDone ? new Date().toISOString() : null,
          verified_by: nextDone ? t.verified_by : null,
          verified_at: nextDone ? t.verified_at : null,
          advisor_comment: nextDone ? t.advisor_comment : ''
        });
        let museRes = null;
        if (nextDone) {
          museRes = await requestMuseTemplateUpdateForCompletedTask(savedTask);
        }
        rerenderKeepScroll();
        if (nextDone) {
          showToast(
            museRes?.ok
              ? `🤖「${t.title}」を終了し、Museへテンプレ${museRes.templateLabel ? `（${museRes.templateLabel}）` : ''}の更新を依頼しました！`
              : `✅「${t.title}」を完了にしました`,
            'success'
          );
        } else {
          showToast(`↩️「${t.title}」を進行中に戻しました`, 'success');
        }
      } catch (err) {
        if (toggleBtn.isConnected) toggleBtn.disabled = false;
        showToast(`更新エラー：${err?.message || err}`, 'error');
      }
      return;
    }

    const subToggleBtn = target.closest('.atask-sub-toggle-btn');
    if (subToggleBtn) {
      if (subToggleBtn.disabled) return;
      const taskId = subToggleBtn.dataset.ataskSubToggle;
      const subId = subToggleBtn.dataset.subId;
      const raw = (db.adminTasks || []).find(x => x.id === taskId);
      const t = normalizeAdminTask(raw);
      if (!t) return;
      const targetSub = t.subtasks.find(s => s.id === subId);
      if (!targetSub || !canToggleAdminSubtask(t, targetSub)) return;
      if (!targetSub.done && targetSub.require_submission) {
        openAdminTaskSubmitModal(t, targetSub);
        return;
      }
      const nextDone = !targetSub.done;
      subToggleBtn.disabled = true;
      try {
        await updateAdminSubtaskAtomic(t.id, subId, {
          done: nextDone,
          done_by: nextDone ? (currentUser?.id || '') : '',
          done_at: nextDone ? new Date().toISOString() : null,
          verified_by: nextDone ? targetSub.verified_by : '',
          verified_at: nextDone ? targetSub.verified_at : null,
          advisor_comment: nextDone ? targetSub.advisor_comment : ''
        });
        if (nextDone && ui.dismissedParentDonePrompt) {
          delete ui.dismissedParentDonePrompt[t.id];
        }
        rerenderKeepScroll();
      } catch (err) {
        if (subToggleBtn.isConnected) subToggleBtn.disabled = false;
        showToast(`サブタスク更新エラー：${err?.message || err}`, 'error');
      }
      return;
    }

    const advQuickBtn = target.closest('.at-sub-adv-quick-btn');
    if (advQuickBtn) {
      await withButtonLock(advQuickBtn, async () => {
        const tid = advQuickBtn.dataset.atSubAdvToggle || '';
        const sid = advQuickBtn.dataset.subId || '';
        const nextAdv = advQuickBtn.dataset.nextAdv === '1';
        if (!tid || !sid) return;
        const raw = (db.adminTasks || []).find(x => x && x.id === tid);
        const t = normalizeAdminTask(raw);
        const st = t?.subtasks?.find(s => s.id === sid);
        try {
          await setAdminTaskAdvisorOnly(tid, sid, nextAdv);
          rerenderKeepScroll();
          showToast(
            nextAdv
              ? `🔒「${st?.title || 'サブタスク'}」を顧問のみ表示にしました`
              : `🔓「${st?.title || 'サブタスク'}」を部員にも公開しました`,
            'success'
          );
        } catch (err) {
          showToast(`公開範囲の更新エラー：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
        }
      });
      return;
    }

    const bulkAdvBtn = target.closest('.atask-bulk-adv-btn');
    if (bulkAdvBtn) {
      const tid = bulkAdvBtn.dataset.ataskBulkAdv || '';
      if (tid) openAdminTaskAdvisorVisibilityModal(tid);
      return;
    }

    const advLinkBtn = target.closest('.at-adv-link-btn');
    if (advLinkBtn) {
      const taskId = advLinkBtn.dataset.atAdvLink;
      const subId = advLinkBtn.dataset.atAdvSub || '';
      const raw = (db.adminTasks || []).find(x => x.id === taskId);
      const t = normalizeAdminTask(raw);
      const sub = t && subId ? t.subtasks.find(s => s.id === subId) : null;
      const advLink = sub ? resolveAdvisorAutoTaskJumpLink(sub, t) : null;
      if (advLink) openAdvisorAutoTaskLink(advLink);
      return;
    }

    const dayBuilderBtn = target.closest('.atask-daybuilder-btn');
    if (dayBuilderBtn) {
      const taskId = dayBuilderBtn.dataset.ataskDaybuilder;
      const subId = dayBuilderBtn.dataset.daybuilderSub || '';
      const raw = (db.adminTasks || []).find(x => x.id === taskId);
      const t = normalizeAdminTask(raw);
      if (!t) return;
      const sub = subId ? t.subtasks.find(s => s.id === subId) : null;
      launchDayScheduleFromAdminTask(t, sub);
      return;
    }

    const submitBtn = target.closest('.atask-submit-btn');
    if (submitBtn) {
      const taskId = submitBtn.dataset.ataskSubmit;
      const subId = submitBtn.dataset.submitSub || '';
      const raw = (db.adminTasks || []).find(x => x.id === taskId);
      const t = normalizeAdminTask(raw);
      if (!t) return;
      const sub = subId ? t.subtasks.find(s => s.id === subId) : null;
      openAdminTaskSubmitModal(t, sub);
      return;
    }

    const verifyBtn = target.closest('.atask-verify-btn');
    if (verifyBtn) {
      if (verifyBtn.disabled) return;
      const taskId = verifyBtn.dataset.verifyTask;
      const subId = verifyBtn.dataset.verifySub || '';
      const raw = (db.adminTasks || []).find(x => x.id === taskId);
      const t = normalizeAdminTask(raw);
      if (!t) return;
      const sub = subId ? t.subtasks.find(s => s.id === subId) : null;
      verifyBtn.disabled = true;
      try {
        await verifyAdminTaskTarget(t, sub, null);
        rerenderKeepScroll();
        showToast(`👀「${sub ? sub.title : t.title}」を確認・承認しました`, 'success');
      } catch (err) {
        if (verifyBtn.isConnected) verifyBtn.disabled = false;
        showToast(`確認エラー：${err?.message || err}`, 'error');
      }
      return;
    }

    const verifyCommentBtn = target.closest('.atask-verify-comment-btn');
    if (verifyCommentBtn) {
      const taskId = verifyCommentBtn.dataset.verifyTask;
      const subId = verifyCommentBtn.dataset.verifySub || '';
      const raw = (db.adminTasks || []).find(x => x.id === taskId);
      const t = normalizeAdminTask(raw);
      if (!t) return;
      const sub = subId ? t.subtasks.find(s => s.id === subId) : null;
      openAdminTaskVerifyModal(t, sub);
      return;
    }

    const unverifyBtn = target.closest('.atask-unverify-btn');
    if (unverifyBtn) {
      await withButtonLock(unverifyBtn, async () => {
        const taskId = unverifyBtn.dataset.verifyTask;
        const subId = unverifyBtn.dataset.verifySub || '';
        const raw = (db.adminTasks || []).find(x => x.id === taskId);
        const t = normalizeAdminTask(raw);
        if (!t) return;
        const sub = subId ? t.subtasks.find(s => s.id === subId) : null;
        const ok = await openConfirmDialog({
          title: '確認・承認を取り消しますか？',
          message: '顧問の確認・承認ステータスを取り消します。',
          confirmLabel: '取り消す',
          tone: 'danger'
        });
        if (!ok) return;
        try {
          await unverifyAdminTaskTarget(t, sub);
          rerenderKeepScroll();
          showToast('↩️ 確認・承認を取り消しました', 'success');
        } catch (err) {
          showToast(`取消エラー：${err?.message || err}`, 'error');
        }
      });
      return;
    }

    const toggleCommentsBtn = target.closest('.atask-toggle-comments-btn');
    if (toggleCommentsBtn) {
      const id = toggleCommentsBtn.dataset.ataskToggleComments;
      if (!id) return;
      if (!(ui.openAdminTaskCommentIds instanceof Set)) ui.openAdminTaskCommentIds = new Set();
      if (ui.openAdminTaskCommentIds.has(id)) {
        ui.openAdminTaskCommentIds.delete(id);
      } else {
        ui.openAdminTaskCommentIds.add(id);
        if ((ui.adminTaskViewMode || 'date') === 'group') {
          if (!(ui.openAdminTaskGroupIds instanceof Set)) ui.openAdminTaskGroupIds = new Set();
          ui.openAdminTaskGroupIds.add(id);
        }
      }
      rerenderKeepScroll();
      return;
    }

    const editBtn = target.closest('.atask-edit-btn');
    if (editBtn) {
      const raw = (db.adminTasks || []).find(x => x.id === editBtn.dataset.ataskEdit);
      if (raw) openAdminTaskEditorModal(raw, { isClone: false });
      return;
    }

    const cloneBtn = target.closest('.atask-clone-btn');
    if (cloneBtn) {
      const raw = (db.adminTasks || []).find(x => x.id === cloneBtn.dataset.ataskClone);
      if (raw) openAdminTaskEditorModal(raw, { isClone: true });
      return;
    }

    const delBtn = target.closest('.atask-del-btn');
    if (delBtn) {
      await withButtonLock(delBtn, async () => {
        const id = delBtn.dataset.ataskDel;
        const raw = (db.adminTasks || []).find(x => x.id === id);
        if (!raw) return;
        const okDel = await openConfirmDialog({
          title: '事務タスクの削除',
          message: `事務タスク「${raw.title}」を削除しますか？`,
          confirmLabel: '🗑️ 削除する',
          cancelLabel: 'キャンセル',
          tone: 'danger',
          stackButtons: true
        });
        if (!okDel) return;
        try {
          await deleteAdminTaskRow(id);
          rerenderKeepScroll();
          showToast('🗑️ 事務タスクを削除しました', 'success');
        } catch (err) {
          showToast(`削除エラー：${err?.message || err}`, 'error');
        }
      });
    }
  });

  targetEl.addEventListener('submit', async e => {
    const form = e.target?.closest?.('.atask-comment-form');
    if (!form) return;
    e.preventDefault();
    const id = form.dataset.ataskCommentForm;
    const inp = form.querySelector('.atask-comment-input');
    const btn = form.querySelector('.atask-comment-send');
    const text = String(inp?.value || '').trim();
    if (!id || !text) {
      showToast('コメントを入力してください', 'warn');
      return;
    }
    if (btn) { btn.disabled = true; btn.textContent = '送信中…'; }
    try {
      await addAdminTaskComment(id, text);
      if (!(ui.openAdminTaskCommentIds instanceof Set)) ui.openAdminTaskCommentIds = new Set();
      ui.openAdminTaskCommentIds.add(id);
      rerenderKeepScroll();
      showToast('💬 コメントを送信しました', 'success');
    } catch (err) {
      if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = '送信'; }
      showToast(`コメント送信エラー：${err?.message || err}`, 'error');
    }
  });
}

function bindAdminTasksView() {
  clearTimeout(_adminTaskKwTimer);
  if (typeof isAdvisor === 'function' && isAdvisor()) {
    Promise.resolve().then(async () => {
      if (typeof window.autoSyncAdvisorOpsTasksIfNeeded !== 'function' && typeof ensureScriptsLoaded === 'function') {
        await ensureScriptsLoaded(['js/accounting.js']).catch(() => {});
      }
      if (typeof window.autoSyncAdvisorOpsTasksIfNeeded === 'function') {
        const syncRes = await window.autoSyncAdvisorOpsTasksIfNeeded({ source: 'admin_tasks_view' });
        if (syncRes?.changed && ui.tab === 'adminTasks') {
          const y = window.scrollY;
          renderView();
          window.scrollTo(0, y);
        }
      }
    }).catch(() => {});
  }
  document.getElementById('atask-add-menu-btn')?.addEventListener('click', () => openAdminTaskAddMenuModal());
  document.getElementById('atask-open-pending-verify')?.addEventListener('click', () => openAdminTaskPendingVerifyModal());
  document.getElementById('atask-open-seasonal')?.addEventListener('click', () => openAdminTaskSeasonalModal());
  document.getElementById('atask-seasonal-hide')?.addEventListener('click', () => {
    ui.adminTaskHideSeasonal = true;
    renderView();
  });

  document.querySelectorAll('[data-open-kobunren-prompt]').forEach(btn => btn.addEventListener('click', () => {
    openAdminTaskTemplateModal({
      templateKey: 'kobunren_chorus',
      baseDate: typeof suggestKobunrenDefaultDateISO === 'function' ? suggestKobunrenDefaultDateISO(getCurrentFiscalYear()) : '',
      autoCreateEventIfEmpty: true,
      redirectToAdminTasks: true
    });
  }));
  document.querySelectorAll('[data-dismiss-kobunren-prompt]').forEach(btn => btn.addEventListener('click', () => {
    ui.hideKobunrenSeasonalPrompt = true;
    renderView();
  }));
  document.querySelectorAll('.atask-phase-chip').forEach(btn => btn.addEventListener('click', () => {
    ui.adminTaskPhaseFilter = btn.dataset.ataskPhase || 'all';
    ui.adminTaskVisibleLimit = 50;
    renderView();
  }));

  document.querySelectorAll('.atab-btn').forEach(b => b.addEventListener('click', () => {
    ui.adminTaskTab = b.dataset.atab || 'all';
    ui.adminTaskPhaseFilter = 'all';
    ui.adminTaskVisibleLimit = 50;
    renderView();
  }));

  document.getElementById('atask-toggle-filters')?.addEventListener('click', () => {
    ui.adminTaskFilterOpen = !ui.adminTaskFilterOpen;
    renderView();
  });

  document.getElementById('atask-reset-filters')?.addEventListener('click', () => {
    clearTimeout(_adminTaskKwTimer);
    ui.adminTaskKw = '';
    ui.adminTaskCatFilter = 'all';
    ui.adminTaskAssigneeFilter = 'all';
    ui.adminTaskFyFilter = 'all';
    ui.adminTaskVisibilityFilter = 'all';
    ui.adminTaskPhaseFilter = 'all';
    ui.adminTaskVisibleLimit = 50;
    renderView();
  });

  document.getElementById('atask-adv-only-quick')?.addEventListener('click', () => {
    ui.adminTaskVisibilityFilter = (ui.adminTaskVisibilityFilter === 'advisor_only') ? 'all' : 'advisor_only';
    ui.adminTaskVisibleLimit = 50;
    renderView();
  });
  document.getElementById('atask-vis-f')?.addEventListener('change', e => {
    ui.adminTaskVisibilityFilter = e.target.value || 'all';
    ui.adminTaskVisibleLimit = 50;
    renderView();
  });

  document.querySelectorAll('.atask-vmode-btn').forEach(b => b.addEventListener('click', () => {
    ui.adminTaskViewMode = b.dataset.ataskVmode || 'date';
    ui.adminTaskVisibleLimit = 50;
    renderView();
  }));

  // 検索欄はIME変換・カーソル位置を壊さないようリスト領域のみ部分再描画する
  const kwInput = document.getElementById('atask-kw');
  const updateListRegionOnly = () => {
    ui.adminTaskVisibleLimit = 50;
    const region = document.getElementById('atask-list-region');
    if (!region) return;
    region.innerHTML = renderAdminTasksListRegionHTML();
    bindAdminTasksListActions(region);
  };
  kwInput?.addEventListener('input', e => {
    ui.adminTaskKw = e.target.value;
    if (e.isComposing) return;
    clearTimeout(_adminTaskKwTimer);
    _adminTaskKwTimer = setTimeout(updateListRegionOnly, 120);
  });
  kwInput?.addEventListener('compositionend', e => {
    ui.adminTaskKw = e.target.value;
    clearTimeout(_adminTaskKwTimer);
    updateListRegionOnly();
  });

  document.getElementById('atask-clear-ev-f')?.addEventListener('click', () => {
    ui.adminTaskEventFilter = 'all';
    renderView();
  });
  document.getElementById('atask-ev-show-done')?.addEventListener('change', e => {
    ui.adminTaskEventShowDone = e.target.checked;
    renderView();
  });
  document.getElementById('atask-cat-f')?.addEventListener('change', e => {
    ui.adminTaskCatFilter = e.target.value;
    renderView();
  });
  document.getElementById('atask-asg-f')?.addEventListener('change', e => {
    ui.adminTaskAssigneeFilter = e.target.value;
    renderView();
  });
  document.getElementById('atask-fy-f')?.addEventListener('change', e => {
    ui.adminTaskFyFilter = e.target.value;
    renderView();
  });
  document.getElementById('atask-past-only-done')?.addEventListener('change', e => {
    ui.adminTaskPastOnlyDone = e.target.checked;
    renderView();
  });

  const mainRoot = document.getElementById('main-root') || document;
  bindAdminTasksListActions(mainRoot);
}

window.ChoirViews.adminTasks = {
  title: '📋 事務タスク',
  render: renderAdminTasksView,
  bind: bindAdminTasksView
};

// 大会運用パックからの動的タスク注入（コンプライアンス許諾・複製シール等）
async function injectDynamicAdminSubtasksForEvent(eventId, items = [], { baseDate = '', eventName = '' } = {}) {
  if (!eventId || !Array.isArray(items) || !items.length) return 0;
  if (!canManageAdminTasks()) {
    showToast('事務タスクの追加権限がありません', 'error');
    return 0;
  }
  const isAdvUser = typeof isAdvisor === 'function' && isAdvisor();
  const existingTask = (db.adminTasks || []).find(t =>
    t && t.status === 'open' && isAdminTaskLinkedToEvent(t, eventId)
  );
  const makeSub = it => {
    const due = (baseDate && typeof computeTemplateOffsetDate === 'function' && it.offset_days !== null && it.offset_days !== undefined)
      ? computeTemplateOffsetDate(baseDate, it.offset_days)
      : '';
    return {
      id: genId('sub'),
      title: String(it.title || '').trim(),
      description: String(it.note || '').trim(),
      due_date: due,
      offset_days: Number.isFinite(Number(it.offset_days)) ? Math.trunc(Number(it.offset_days)) : null,
      due_time: String(it.due_time || '09:00'),
      done: false,
      assignee_ids: [],
      assignee_id: '',
      done_by: '',
      done_at: null,
      require_submission: false,
      submission_prompt: '',
      submission_note: '',
      submission_url: '',
      verified_by: '',
      verified_at: null,
      advisor_comment: '',
      advisor_only: isAdvUser ? Boolean(it.advisor_only) : false,
      submit_method: String(it.submit_method || ''),
      doc_status: it.submit_method ? 'not_started' : ''
    };
  };

  if (existingTask) {
    const curSubs = Array.isArray(existingTask.subtasks) ? existingTask.subtasks : [];
    const existingTitles = new Set(curSubs.map(s => String(s?.title || '').trim()));
    const toAdd = items.filter(it => it.title && !existingTitles.has(String(it.title).trim()) && (isAdvUser || !it.advisor_only)).map(makeSub);
    if (!toAdd.length) {
      showToast('該当の緊急タスクは既に登録されています', 'info');
      return 0;
    }
    const nextSubs = sortSubtasksByDueDate([...curSubs, ...toAdd]);
    await saveAdminTaskRow({ ...existingTask, subtasks: nextSubs }, false);
    if (typeof renderView === 'function') renderView();
    showToast(`🚨 緊急タスク ${toAdd.length}件を「${existingTask.title}」へ追加しました`, 'success');
    return toAdd.length;
  }

  const toAdd = items.filter(it => it.title && (isAdvUser || !it.advisor_only)).map(makeSub);
  if (!toAdd.length) return 0;
  await saveAdminTaskRow({
    title: `${eventName || 'コンクール'} 緊急コンプライアンス対応`,
    description: '自由曲規定チェックから自動追加されたタスク',
    category: 'コンクール',
    event_ids: [eventId],
    event_id: eventId,
    fiscal_year: getFiscalYearFromDateStr(baseDate),
    due_date: baseDate || null,
    priority: 'high',
    assignee_ids: [],
    subtasks: sortSubtasksByDueDate(toAdd),
    advisor_only: isAdvUser && toAdd.every(s => s.advisor_only),
    status: 'open'
  }, true);
  if (typeof renderView === 'function') renderView();
  showToast(`🚨 緊急タスク ${toAdd.length}件を新規作成しました`, 'success');
  return toAdd.length;
}
window.injectDynamicAdminSubtasksForEvent = injectDynamicAdminSubtasksForEvent;

function mergeAccountingSubtaskAutoSummary(prevMeta, summaryText = '') {
  const meta = prevMeta && typeof prevMeta === 'object' ? prevMeta : {};
  const cleanSummary = String(summaryText || '').trim();
  const prevMemo = String(meta.memo || '').trim();
  const prevAuto = String(meta.auto_summary || '').trim();
  const autoPattern = /^聴講(?:券|料)(?:合計)?\s*\d+\s*枚/;
  const manualParts = prevMemo
    ? prevMemo.split(/\s*／\s*/).map(p => p.trim()).filter(p =>
        p &&
        p !== prevAuto &&
        p !== cleanSummary &&
        !autoPattern.test(p)
      )
    : [];
  return {
    memo: [cleanSummary, ...manualParts].filter(Boolean).join(' ／ ').slice(0, 300),
    auto_summary: cleanSummary
  };
}

// 聴講券集金カウンターの合計金額をイベントに紐づく顧問の振込タスクへ反映
async function updateEventAccountingSubtaskAmount(eventId, amountYen, summaryText = '') {
  if (!eventId || !(typeof isAdvisor === 'function' && isAdvisor())) {
    showToast('この操作は顧問アカウントのみ実行できます', 'error');
    return false;
  }
  const tasks = (db.adminTasks || []).filter(t => t && isAdminTaskLinkedToEvent(t, eventId));
  for (const t of tasks) {
    const subs = Array.isArray(t.subtasks) ? t.subtasks : [];
    const targetSub = subs.find(s => s && /聴講料|聴講券/.test(String(s.title || '')) && s.accounting_meta);
    if (targetSub) {
      const mergedSummary = mergeAccountingSubtaskAutoSummary(targetSub.accounting_meta, summaryText);
      const nextMeta = {
        ...targetSub.accounting_meta,
        expected_amount: Math.max(0, Math.trunc(Number(amountYen) || 0)),
        memo: mergedSummary.memo,
        auto_summary: mergedSummary.auto_summary
      };
      await updateAdminSubtaskAtomic(t.id, targetSub.id, { accounting_meta: nextMeta });
      showToast(`📋「${targetSub.title}」へ ¥${nextMeta.expected_amount.toLocaleString()} を反映しました`, 'success');
      return true;
    }
  }
  showToast('反映対象の「聴講料振込」サブタスクが見つかりませんでした（先にテンプレからタスクを作成してください）', 'warn');
  return false;
}
window.updateEventAccountingSubtaskAmount = updateEventAccountingSubtaskAmount;

// 高文連 条件付きタスク（派遣選考・表彰）を重複なしで追加マージ
async function mergeConditionalTemplateSubtasksForEvent(eventId, { dispatch = false, award = false, musicCohortsText = '' } = {}) {
  if (!eventId || !canManageAdminTasks()) {
    showToast('事務タスクの追加権限がありません', 'error');
    return 0;
  }
  const ev = (db.events || []).find(e => String(e.id) === String(eventId));
  if (!ev) return 0;
  const isAdvUser = typeof isAdvisor === 'function' && isAdvisor();
  const baseDate = String(ev.date || '').slice(0, 10);
  const fy = getFiscalYearFromDateStr(baseDate);
  const activeMembers = getActiveAssignableMembers();
  const candidateItems = buildAdminTaskTemplateItems('kobunren_chorus', baseDate, {
    includeAdvisorOnly: isAdvUser,
    activeMembers,
    enabledConditions: { dispatch: Boolean(dispatch), award: Boolean(isAdvUser && award) },
    musicCohortsText
  }).filter(it => it.is_conditional && it.checked);

  if (!candidateItems.length) {
    showToast('追加対象の条件付きタスクはありません', 'info');
    return 0;
  }

  const candidateSubs = candidateItems.map(it => {
    const asgIds = Array.isArray(it.assignee_ids) ? it.assignee_ids : [];
    const rolePrefix = asgIds.length ? '' : `【担当目安：${it.owner_role_label}】`;
    return {
      id: genId('sub'),
      title: it.title,
      description: [rolePrefix, it.note].filter(Boolean).join(' '),
      due_date: it.due_date || '',
      offset_days: (it.offset_days !== null && it.offset_days !== undefined && Number.isFinite(Number(it.offset_days)))
        ? Math.trunc(Number(it.offset_days))
        : null,
      done: false,
      assignee_ids: asgIds,
      assignee_id: asgIds[0] || '',
      done_by: '',
      done_at: null,
      require_submission: Boolean(it.require_submission),
      submission_prompt: it.submission_prompt || '',
      submission_note: '',
      submission_url: '',
      verified_by: '',
      verified_at: null,
      advisor_comment: '',
      advisor_only: isAdvUser ? Boolean(it.advisor_only) : false,
      ...preserveExtendedSubtaskFields(it, { isClone: false, isAdvUser }),
      action_type: '',
      schedule_target_type: '',
      schedule_target_date: '',
      schedule_target_event_id: ''
    };
  });

  const existingTask = (db.adminTasks || []).map(normalizeAdminTask).find(t =>
    t && t.status !== 'archived' && (
      (isAdminTaskLinkedToEvent(t, eventId) && t.template_key === 'kobunren_chorus') ||
      (t.template_key === 'kobunren_chorus' && Number(t.fiscal_year) === fy)
    )
  ) || null;

  if (existingTask) {
    const plan = planTemplateTaskMerge({ existingTask, candidateSubtasks: candidateSubs, newBaseDate: baseDate, recalcUndoneDates: false });
    if (plan.addedCount === 0) {
      showToast('該当する条件付きタスクは既に登録されています', 'info');
      return 0;
    }
    await saveAdminTaskRow({
      ...existingTask,
      subtasks: plan.mergedSubtasks
    }, false);
    if (typeof renderView === 'function') renderView();
    showToast(`🧩 条件付きタスク ${plan.addedCount}件を「${existingTask.title}」へ追加しました`, 'success');
    return plan.addedCount;
  }

  await saveAdminTaskRow({
    title: `${ev.name} 準備`,
    description: '高文連合唱 条件付きタスクから作成',
    category: 'コンクール',
    event_ids: [eventId],
    event_id: eventId,
    template_key: 'kobunren_chorus',
    fiscal_year: fy,
    due_date: baseDate || null,
    due_offset_days: 0,
    priority: 'normal',
    assignee_ids: [...new Set(candidateSubs.flatMap(s => s.assignee_ids || []))],
    subtasks: sortSubtasksByDueDate(candidateSubs),
    advisor_only: isAdvUser && candidateSubs.every(s => s.advisor_only),
    status: 'open'
  }, true);
  if (typeof renderView === 'function') renderView();
  showToast(`🧩 条件付きタスク ${candidateSubs.length}件を新規作成しました`, 'success');
  return candidateSubs.length;
}
window.mergeConditionalTemplateSubtasksForEvent = mergeConditionalTemplateSubtasksForEvent;

async function openInProgressTasksTemplateAuditModal() {
  if (!canManageAdminTasks()) return;
  const isAdvUser = typeof isAdvisor === 'function' && isAdvisor();
  if (typeof ensureAdminTaskTemplatesLoaded === 'function') {
    try { await ensureAdminTaskTemplatesLoaded(); } catch (_) {}
  }
  const templates = (typeof getEffectiveAdminTaskTemplates === 'function' ? getEffectiveAdminTaskTemplates() : [])
    .filter(t => isAdvUser || !t.advisor_only);
  const activeMembers = getActiveAssignableMembers();
  const openTasks = (db.adminTasks || [])
    .map(normalizeAdminTask)
    .filter(t => t && t.status === 'open' && (isAdvUser || !t.advisor_only));

  if (!openTasks.length) {
    showToast('照合対象の進行中タスクはありません', 'info');
    return;
  }

  const guessTplKeyForTask = t => {
    if (t.template_key && templates.some(x => x.key === t.template_key)) return t.template_key;
    if (typeof inferAdminTaskTemplateKey === 'function') {
      const k = inferAdminTaskTemplateKey(`${t.title || ''} ${t.category || ''}`, { includeAdvisorOnly: isAdvUser });
      if (k && templates.some(x => x.key === k)) return k;
    }
    return templates[0]?.key || '';
  };

  const taskSelectedTpl = new Map(openTasks.map(t => [t.id, guessTplKeyForTask(t)]));

  const computeAuditForTask = (t, tplKey) => {
    const tpl = templates.find(x => x.key === tplKey) || templates[0];
    if (!tpl) return { tpl: null, existingCount: t.subtasks.length, missing: [], skippedCount: 0 };
    const baseDate = String(t.due_date || '').slice(0, 10);
    const items = buildAdminTaskTemplateItems(tpl.key, baseDate, {
      includeCommon: Boolean(tpl.includeCommonDefault),
      autoAssignByRole: true,
      presetSubmission: true,
      includeAdvisorOnly: isAdvUser,
      activeMembers
    }).filter(it => !it.is_conditional);
    const plan = planTemplateTaskMerge({
      existingTask: t,
      candidateSubtasks: items,
      newBaseDate: baseDate,
      recalcUndoneDates: false
    });
    return {
      tpl,
      existingCount: t.subtasks.length,
      missing: plan.toInsert,
      skippedCount: plan.skippedCount
    };
  };

  openModal(`
    <div id="atask-audit-root" class="space-y-3">
      <div class="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
        <div>
          <h3 class="text-sm font-extrabold text-slate-900">🔍 進行中タスク × テンプレート一括照合</h3>
          <p class="text-[10px] font-bold text-slate-500 mt-0.5">既に入っている期限（伴奏者手配など）は一切上書きせず、不足項目のみ安全に追加できます</p>
        </div>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
      </div>
      <div id="atask-audit-list" class="space-y-2.5 max-h-[60vh] overflow-y-auto pr-0.5"></div>
      <div class="flex justify-end pt-2 border-t border-slate-100">
        <button type="button" data-close-modal="1" class="px-4 py-2 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold">閉じる</button>
      </div>
    </div>
  `, root => {
    const listEl = root.querySelector('#atask-audit-list');
    const renderAuditList = () => {
      const freshOpen = (db.adminTasks || [])
        .map(normalizeAdminTask)
        .filter(t => t && t.status === 'open' && (isAdvUser || !t.advisor_only));
      listEl.innerHTML = freshOpen.map(t => {
        const curKey = taskSelectedTpl.get(t.id) || guessTplKeyForTask(t);
        const info = computeAuditForTask(t, curKey);
        return `
          <div class="p-3 rounded-2xl bg-white border border-slate-200 space-y-2" data-audit-task="${esc(t.id)}">
            <div class="flex items-start justify-between gap-2 flex-wrap">
              <div class="min-w-0 flex-1">
                <p class="text-xs font-extrabold text-slate-900 break-words">${esc(t.title)}</p>
                <p class="text-[10px] font-bold text-slate-500">基準日: ${esc(t.due_date || '未設定')} ／ 既存サブタスク: ${info.existingCount}件（一致 ${info.skippedCount}件）</p>
              </div>
              <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${info.missing.length ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-900'} shrink-0">
                ${info.missing.length ? `不足 ${info.missing.length}件` : '充足済'}
              </span>
            </div>
            <select data-audit-tpl-sel="${esc(t.id)}" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-bold">
              ${templates.map(tp => `<option value="${esc(tp.key)}" ${tp.key === curKey ? 'selected' : ''}>${esc(tp.label)}</option>`).join('')}
            </select>
            ${info.missing.length ? `
              <ul class="space-y-0.5 pl-2 border-l-2 border-amber-200 max-h-28 overflow-y-auto">
                ${info.missing.slice(0, 6).map(m => `<li class="text-[10px] text-slate-700 break-words">＋ ${esc(m.title)}${m.due_date ? `（${esc(m.due_date)}）` : ''}</li>`).join('')}
                ${info.missing.length > 6 ? `<li class="text-[10px] font-bold text-slate-500">…ほか ${info.missing.length - 6}件</li>` : ''}
              </ul>
            ` : ''}
            <div class="flex items-center gap-1.5 flex-wrap pt-0.5">
              <button type="button" data-audit-open-tpl="${esc(t.id)}"
                class="flex-1 min-h-[38px] px-2.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[11px] font-extrabold">
                📋 照合して選択追加
              </button>
              ${info.missing.length ? `
                <button type="button" data-audit-quick-add="${esc(t.id)}"
                  class="flex-1 min-h-[38px] px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold shadow-sm">
                  ⚡ 不足 ${info.missing.length}件を追加（期限保持）
                </button>
              ` : ''}
            </div>
          </div>
        `;
      }).join('');

      listEl.querySelectorAll('[data-audit-tpl-sel]').forEach(sel => sel.addEventListener('change', () => {
        taskSelectedTpl.set(sel.dataset.auditTplSel, sel.value);
        renderAuditList();
      }));

      listEl.querySelectorAll('[data-audit-open-tpl]').forEach(btn => btn.addEventListener('click', () => {
        const tid = btn.dataset.auditOpenTpl;
        const t = freshOpen.find(x => x.id === tid);
        if (!t) return;
        const curKey = taskSelectedTpl.get(tid) || guessTplKeyForTask(t);
        const evIds = getAdminTaskEventIds(t);
        openAdminTaskTemplateModal({
          targetTaskId: t.id,
          templateKey: curKey,
          eventIds: evIds,
          eventId: evIds[0] || '',
          baseDate: t.due_date || ''
        });
      }));

      listEl.querySelectorAll('[data-audit-quick-add]').forEach(btn => btn.addEventListener('click', async () => {
        if (btn.disabled) return;
        const tid = btn.dataset.auditQuickAdd;
        const t = freshOpen.find(x => x.id === tid);
        if (!t) return;
        const curKey = taskSelectedTpl.get(tid) || guessTplKeyForTask(t);
        const info = computeAuditForTask(t, curKey);
        if (!info.missing.length) return;
        btn.disabled = true;
        btn.textContent = '追加中...';
        try {
          const evIds = getAdminTaskEventIds(t);
          const candidateSubs = info.missing.map(it => {
            const asgIds = Array.isArray(it.assignee_ids) ? it.assignee_ids : [];
            const rolePrefix = asgIds.length ? '' : `【担当目安：${it.owner_role_label}】`;
            const desc = [rolePrefix, it.note].filter(Boolean).join(' ');
            const isDsAction = it.action_type === 'day_schedule';
            const dsTargetType = isDsAction ? (evIds.length > 0 ? 'event' : 'plan') : '';
            return {
              id: genId('sub'),
              title: it.title,
              description: desc,
              due_date: it.due_date || '',
              offset_days: (it.offset_days !== null && it.offset_days !== undefined && it.offset_days !== '' && Number.isFinite(Number(it.offset_days)))
                ? Math.trunc(Number(it.offset_days))
                : null,
              done: false,
              assignee_ids: asgIds,
              assignee_id: asgIds[0] || '',
              done_by: '',
              done_at: null,
              require_submission: Boolean(it.require_submission),
              submission_prompt: it.submission_prompt || '',
              submission_note: '',
              submission_url: '',
              verified_by: '',
              verified_at: null,
              advisor_comment: '',
              advisor_only: isAdvUser ? Boolean(it.advisor_only) : false,
              ...preserveExtendedSubtaskFields(it, { isClone: false, isAdvUser }),
              action_type: isDsAction ? 'day_schedule' : '',
              schedule_target_type: dsTargetType,
              schedule_target_date: dsTargetType === 'plan' ? (t.due_date || '') : '',
              schedule_target_event_id: (dsTargetType === 'event' && evIds.length === 1) ? evIds[0] : ''
            };
          });
          const plan = planTemplateTaskMerge({
            existingTask: t,
            candidateSubtasks: candidateSubs,
            newBaseDate: t.due_date || '',
            recalcUndoneDates: false
          });
          if (plan.addedCount === 0) {
            showToast('追加対象の不足項目はありませんでした', 'info');
            renderAuditList();
            return;
          }
          const mergedAssignees = [...new Set([
            ...(t.assignee_ids || []),
            ...plan.toInsert.flatMap(s => s.assignee_ids || [])
          ])];
          await saveAdminTaskRow({
            ...t,
            assignee_ids: mergedAssignees,
            subtasks: plan.mergedSubtasks
          }, false, {
            expectedUpdatedAt: t.updated_at || null,
            baseTitle: t.title || '',
            baseDueDate: t.due_date || '',
            baseSubtaskCount: Array.isArray(t.subtasks) ? t.subtasks.length : 0
          });
          renderView();
          renderAuditList();
          showToast(`⚡「${t.title}」へ不足 ${plan.addedCount}件を追加しました（既存期限は保持）`, 'success');
        } catch (err) {
          if (btn.isConnected) { btn.disabled = false; btn.textContent = '⚡ 不足を追加（期限保持）'; }
          showToast(`追加エラー：${err?.message || err}`, 'error');
        }
      }));
    };
    renderAuditList();
  }, { wide: true });
}
window.openInProgressTasksTemplateAuditModal = openInProgressTasksTemplateAuditModal;

const ANNUAL_SINGLETON_TEMPLATE_KEYS = new Set([
  'regular_concert',
  'ncon_kanagawa_prelim',
  'ncon_kanagawa_final',
  'ncon_kanto_block',
  'kanagawa_coral_fest',
  'kobunren_chorus',
  'club_trial_summer',
  'club_trial_autumn',
  'shinkan',
  'cultural_festival',
  'ensemble',
  'concours',
  'fureai_youth',
  'internal_concours',
  'advisor_year_end_accounting',
  'advisor_parent_meeting'
]);

function findExistingTemplateTask(adminTasks, tplKey, fiscalYear, evIds = []) {
  const key = String(tplKey || '').trim();
  if (!key) return null;
  const list = (Array.isArray(adminTasks) ? adminTasks : []).filter(t =>
    t && t.status !== 'archived' && String(t.template_key || '') === key
  );
  if (!list.length) return null;
  const targetEvIds = (Array.isArray(evIds) ? evIds : []).map(x => String(x || '').trim()).filter(Boolean);
  const getTaskEvIds = t => (typeof getAdminTaskEventIds === 'function'
    ? getAdminTaskEventIds(t)
    : [...new Set([
        ...(Array.isArray(t?.event_ids) ? t.event_ids : []),
        ...(t?.event_id ? [t.event_id] : [])
      ].map(x => String(x || '').trim()).filter(Boolean))]);
  const isLinkedToEv = (t, eid) => (typeof isAdminTaskLinkedToEvent === 'function'
    ? isAdminTaskLinkedToEvent(t, eid)
    : getTaskEvIds(t).includes(String(eid)));

  if (targetEvIds.length > 0) {
    const exactMatch = list.find(t => targetEvIds.some(eid => isLinkedToEv(t, eid)));
    if (exactMatch) return exactMatch;
    if (ANNUAL_SINGLETON_TEMPLATE_KEYS.has(key)) {
      return list.find(t => getTaskEvIds(t).length === 0 && Number(t.fiscal_year) === Number(fiscalYear)) || null;
    }
    return null;
  }
  if (ANNUAL_SINGLETON_TEMPLATE_KEYS.has(key)) {
    return list.find(t => Number(t.fiscal_year) === Number(fiscalYear)) || null;
  }
  return null;
}

if (typeof window !== 'undefined') {
  window.ANNUAL_SINGLETON_TEMPLATE_KEYS = ANNUAL_SINGLETON_TEMPLATE_KEYS;
  window.findExistingTemplateTask = findExistingTemplateTask;
}

function buildMergedAdminTaskPayload(targetTask, sourceTask, opts = {}) {
  if (!targetTask || !sourceTask) throw new Error('統合先・統合元タスクを指定してください');
  if (String(targetTask.id || '') === String(sourceTask.id || '')) {
    throw new Error('同じタスク同士は統合できません');
  }
  if (!Boolean(targetTask.advisor_only) && Boolean(sourceTask.advisor_only)) {
    throw new Error('公開タスクへ「顧問のみ表示」タスクを統合することはできません');
  }

  const targetRawSubs = Array.isArray(targetTask.subtasks) ? targetTask.subtasks.filter(Boolean) : [];
  const sourceRawSubs = Array.isArray(sourceTask.subtasks) ? sourceTask.subtasks.filter(Boolean) : [];
  const applyHandover = Boolean(opts.applyHandoverPhases);
  const srcPhase = String(opts.sourcePhase || '').trim();
  const srcPhaseLabel = String(opts.sourcePhaseLabel || '').trim();
  const targetDefaultPhase = String(opts.targetPhase || '').trim();
  const targetDefaultPhaseLabel = String(opts.targetPhaseLabel || '').trim();
  const usedIds = new Set();

  const makeUniqueSubId = rawId => {
    const clean = String(rawId || '').trim();
    if (clean && !usedIds.has(clean)) {
      usedIds.add(clean);
      return clean;
    }
    let nextId = '';
    do {
      nextId = `sub_m_${Math.random().toString(36).slice(2, 9)}`;
    } while (usedIds.has(nextId));
    usedIds.add(nextId);
    return nextId;
  };

  const mappedTargetSubs = targetRawSubs.map(s => {
    const copy = { ...s, id: makeUniqueSubId(s.id) };
    if (applyHandover) {
      if (!String(copy.phase_label || '').trim()) {
        const isPhase3 = /コンクール|自由曲|オリエンテーション|新入生|仮入部|代交代/.test(String(copy.title || ''));
        copy.phase = isPhase3 ? 'p3' : 'p2';
        copy.phase_label = isPhase3 ? '③ 新入生準備・選曲・新体制始動' : '② 次年度方針・春休み計画・選曲';
      }
    } else if (targetDefaultPhaseLabel && !String(copy.phase_label || '').trim()) {
      copy.phase = targetDefaultPhase || copy.phase || 'p2';
      copy.phase_label = targetDefaultPhaseLabel;
    }
    return copy;
  });

  const importedSubIds = [];
  const sourceInputs = sourceRawSubs.length > 0
    ? sourceRawSubs
    : (String(sourceTask.title || '').trim()
        ? [{
            id: `sub_from_${String(sourceTask.id || '').slice(0, 12)}`,
            title: String(sourceTask.title || '').trim(),
            description: String(sourceTask.description || ''),
            due_date: sourceTask.due_date ? String(sourceTask.due_date).slice(0, 10) : '',
            done: sourceTask.status === 'done',
            assignee_ids: Array.isArray(sourceTask.assignee_ids) ? [...sourceTask.assignee_ids] : [],
            assignee_id: Array.isArray(sourceTask.assignee_ids) && sourceTask.assignee_ids[0] ? String(sourceTask.assignee_ids[0]) : '',
            require_submission: Boolean(sourceTask.require_submission),
            submission_prompt: String(sourceTask.submission_prompt || ''),
            submission_note: String(sourceTask.submission_note || ''),
            submission_url: String(sourceTask.submission_url || ''),
            done_by: sourceTask.completed_by || '',
            done_at: sourceTask.completed_at || null,
            verified_by: sourceTask.verified_by || '',
            verified_at: sourceTask.verified_at || null,
            advisor_comment: String(sourceTask.advisor_comment || ''),
            advisor_only: Boolean(sourceTask.advisor_only)
          }]
        : []);

  const mappedSourceSubs = sourceInputs.map(s => {
    const newId = makeUniqueSubId(s.id);
    const copy = { ...s, id: newId };
    if (applyHandover) {
      copy.phase = 'p1';
      copy.phase_label = '① 1年生研修・次期役職決定';
    } else if (srcPhaseLabel && !String(copy.phase_label || '').trim()) {
      copy.phase = srcPhase || copy.phase || 'p1';
      copy.phase_label = srcPhaseLabel;
    }
    importedSubIds.push(newId);
    return copy;
  });

  const mergedSubs = sortSubtasksByDueDate([...mappedSourceSubs, ...mappedTargetSubs]);

  const assigneeSet = new Set();
  const addIds = arr => {
    if (!Array.isArray(arr)) return;
    arr.filter(Boolean).forEach(id => assigneeSet.add(String(id)));
  };
  addIds(targetTask.assignee_ids);
  addIds(sourceTask.assignee_ids);
  mergedSubs.forEach(s => {
    addIds(s.assignee_ids);
    if (s.assignee_id) assigneeSet.add(String(s.assignee_id));
  });

  const descParts = [];
  const tDesc = String(targetTask.description || '').trim();
  const sDesc = String(sourceTask.description || '').trim();
  if (tDesc) descParts.push(tDesc);
  if (sDesc && (!tDesc || !tDesc.includes(sDesc))) descParts.push(sDesc);

  const eventIds = [...new Set([...getAdminTaskEventIds(targetTask), ...getAdminTaskEventIds(sourceTask)])];
  const mergedTask = {
    ...targetTask,
    description: descParts.join('\n\n'),
    event_ids: eventIds,
    event_id: eventIds[0] || null,
    assignee_ids: [...assigneeSet],
    subtasks: mergedSubs,
    ...(opts.templateKey !== undefined ? { template_key: opts.templateKey || null } : {}),
    ...(opts.category !== undefined && String(opts.category).trim() ? { category: String(opts.category).trim() } : {})
  };
  if (mergedSubs.some(s => !s.done)) {
    mergedTask.status = 'open';
    mergedTask.completed_by = null;
    mergedTask.completed_at = null;
  }
  return { mergedTask, importedSubIds };
}

function openMergeAdminTaskModal(targetTask) {
  if (!canManageAdminTasks() || !targetTask) return;
  const isAdvUser = typeof isAdvisor === 'function' && isAdvisor();
  const candidates = (db.adminTasks || [])
    .filter(raw => {
      if (!raw || raw.id === targetTask.id || raw.status !== 'open') return false;
      if (!isAdvUser && Boolean(raw.advisor_only)) return false;
      if (!Boolean(targetTask.advisor_only) && Boolean(raw.advisor_only)) return false;
      return true;
    })
    .sort((a, b) => {
      const fyDiff = (Number(b.fiscal_year) || 0) - (Number(a.fiscal_year) || 0);
      if (fyDiff !== 0) return fyDiff;
      return String(a.due_date || '9999-12-31').localeCompare(String(b.due_date || '9999-12-31'));
    });

  if (!candidates.length) {
    showToast('統合元として選択できる進行中タスクがありません', 'info');
    return;
  }

  const isTargetHandover = /引継|引き継/.test(String(targetTask.title || '') + ' ' + String(targetTask.category || ''));
  const defaultSrc = candidates.find(c => isTargetHandover && /1年生|１年生|研修/.test(String(c.title || ''))) || candidates[0];

  openModal(`
    <form id="at-merge-form" class="space-y-3">
      <div class="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
        <div>
          <h2 class="text-sm font-extrabold text-slate-900">🔀 別タスクをここへ統合（そっくり引継ぎ）</h2>
          <p class="text-[11px] text-slate-500">統合先：「${esc(targetTask.title)}」（既存サブタスク ${(targetTask.subtasks || []).length}件）</p>
        </div>
        <button type="button" data-close-modal="1" class="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
      </div>

      <div>
        <label for="at-merge-src-sel" class="block text-xs font-extrabold text-slate-700 mb-1">統合元のタスク（取り込む側）</label>
        <select id="at-merge-src-sel" class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          ${candidates.map(c => {
            const sc = Array.isArray(c.subtasks) ? c.subtasks.length : 0;
            return `<option value="${esc(c.id)}" ${c.id === defaultSrc.id ? 'selected' : ''}>${esc(c.title)}（${c.fiscal_year || ''}年度 / サブ${sc}件）</option>`;
          }).join('')}
        </select>
      </div>

      <div id="at-merge-handover-wrap" class="hidden p-2.5 rounded-xl bg-indigo-50 border border-indigo-200">
        <label class="flex items-start gap-2 text-xs font-bold text-indigo-950 cursor-pointer">
          <input id="at-merge-handover-phases" type="checkbox" class="mt-0.5 accent-indigo-600 shrink-0" checked>
          <span>①〜③ 引継ぎフェーズ（1年生研修→方針/春休み→選曲/新体制）を自動付与し、テンプレート紐づけを「次年度引継ぎ」へ更新する</span>
        </label>
      </div>

      <div id="at-merge-phase-custom-wrap" class="space-y-1">
        <label for="at-merge-src-phase-label" class="block text-[11px] font-bold text-slate-600">取り込み側フェーズ名（任意・未設定項目に付与）</label>
        <input id="at-merge-src-phase-label" type="text" maxlength="40" placeholder="例：① 事前準備"
          class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
      </div>

      <div id="at-merge-preview" class="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1"></div>

      <label class="flex items-start gap-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-950 cursor-pointer">
        <input id="at-merge-del-src" type="checkbox" class="mt-0.5 accent-amber-600 shrink-0" checked>
        <span>DB再取得で全項目の保存を確認した後、統合元タスクを削除する（不一致・エラー時は絶対に削除しません）</span>
      </label>

      <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
        <button type="button" data-close-modal="1" class="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-extrabold">キャンセル</button>
        <button type="submit" id="at-merge-submit-btn" class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold">🔀 統合を実行</button>
      </div>
    </form>
  `, root => {
    const srcSel = root.querySelector('#at-merge-src-sel');
    const handoverWrap = root.querySelector('#at-merge-handover-wrap');
    const handoverChk = root.querySelector('#at-merge-handover-phases');
    const customPhaseWrap = root.querySelector('#at-merge-phase-custom-wrap');
    const customPhaseInp = root.querySelector('#at-merge-src-phase-label');
    const previewEl = root.querySelector('#at-merge-preview');
    const delChk = root.querySelector('#at-merge-del-src');
    const submitBtn = root.querySelector('#at-merge-submit-btn');

    const getSrc = () => candidates.find(c => c.id === srcSel?.value) || null;
    const isHandoverPair = src => Boolean(isTargetHandover && src && /1年生|１年生|研修/.test(String(src.title || '')));

    const refreshPreview = () => {
      const src = getSrc();
      if (!src || !previewEl) return;
      const pairOn = isHandoverPair(src);
      handoverWrap?.classList.toggle('hidden', !pairOn);
      customPhaseWrap?.classList.toggle('hidden', pairOn);
      if (pairOn && handoverChk && handoverChk.dataset.touched !== '1') handoverChk.checked = true;
      const tgtCount = Array.isArray(targetTask.subtasks) ? targetTask.subtasks.length : 0;
      const srcSubs = Array.isArray(src.subtasks) ? src.subtasks : [];
      const addCount = srcSubs.length > 0 ? srcSubs.length : 1;
      previewEl.innerHTML = `
        <div class="font-extrabold text-slate-900">統合プレビュー：合計 ${tgtCount + addCount} 件のサブタスクになります</div>
        <div>・既存（${esc(targetTask.title)}）：${tgtCount}件 ／ 取込（${esc(src.title)}）：${addCount}件</div>
        <div>・担当全員・期限・提出必須フラグ・詳細メモ・親タスク説明を<strong>そっくり保持</strong>します</div>
      `;
    };

    handoverChk?.addEventListener('change', () => { handoverChk.dataset.touched = '1'; });
    srcSel?.addEventListener('change', refreshPreview);
    refreshPreview();

    root.querySelector('#at-merge-form')?.addEventListener('submit', e => {
      e.preventDefault();
      const src = getSrc();
      if (!src) return;
      withButtonLock(submitBtn, async () => {
        try {
          const applyHandover = isHandoverPair(src) && Boolean(handoverChk?.checked);
          const { mergedTask, importedSubIds } = buildMergedAdminTaskPayload(targetTask, src, {
            applyHandoverPhases: applyHandover,
            sourcePhaseLabel: !applyHandover ? String(customPhaseInp?.value || '').trim() : '',
            templateKey: applyHandover ? 'next_year_handover' : undefined,
            category: applyHandover ? '次年度引継ぎ' : undefined
          });

          const saved = await saveAdminTaskRow(mergedTask, false, { expectedUpdatedAt: targetTask.updated_at });
          if (!saved || !saved.id) throw new Error('統合先タスクの保存結果を確認できませんでした');

          // DB再取得して全 importedSubIds の永続化を検証（1件でも欠落があれば統合元は絶対に削除しない）
          const { data: verifyRow, error: verifyErr } = await sb
            .from('admin_tasks')
            .select('id, subtasks')
            .eq('id', targetTask.id)
            .single();
          if (verifyErr || !verifyRow) {
            throw new Error(`保存後のDB検証に失敗したため統合元タスクは削除しませんでした：${verifyErr?.message || ''}`);
          }
          const savedSubIds = new Set((Array.isArray(verifyRow.subtasks) ? verifyRow.subtasks : []).map(s => String(s?.id || '')));
          const missing = importedSubIds.filter(id => !savedSubIds.has(String(id)));
          if (missing.length > 0) {
            throw new Error(`取り込み項目のうち ${missing.length}件 が確認できないため、統合元タスクは削除しませんでした`);
          }

          if (delChk?.checked) {
            const delRes = await sb.from('admin_tasks').delete().eq('id', src.id).select('id');
            assertAffectedRows(delRes, 1, '統合元タスクが見つからないか、削除権限がありません');
            db.adminTasks = (db.adminTasks || []).filter(x => x && x.id !== src.id);
          }

          closeModal(true);
          renderView();
          showToast(
            delChk?.checked
              ? `🔀 「${src.title}」の全 ${importedSubIds.length}件 を「${targetTask.title}」へ統合し、元タスクを削除しました`
              : `🔀 「${src.title}」の全 ${importedSubIds.length}件 を「${targetTask.title}」へ統合しました（元タスクは保持）`,
            'success'
          );
        } catch (err) {
          showToast(`統合エラー：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
        }
      });
    });
  });
}

function applySubtaskAdvisorOnlySelection(task, selectedSubIds = []) {
  if (!task || typeof task !== 'object') {
    return { task: null, changedCount: 0 };
  }
  const selSet = selectedSubIds instanceof Set
    ? new Set([...selectedSubIds].map(id => String(id || '')))
    : new Set((Array.isArray(selectedSubIds) ? selectedSubIds : []).map(id => String(id || '')));
  let changedCount = 0;
  const origSubs = Array.isArray(task.subtasks) ? task.subtasks : [];
  const nextSubs = origSubs.map(sub => {
    if (!sub || typeof sub !== 'object') return sub;
    const nextVal = selSet.has(String(sub.id || ''));
    if (Boolean(sub.advisor_only) !== nextVal) {
      changedCount += 1;
      return { ...sub, advisor_only: nextVal };
    }
    return { ...sub };
  });
  return {
    task: {
      ...task,
      subtasks: nextSubs
    },
    changedCount
  };
}

function openAdminTaskAdvisorVisibilityModal(taskId) {
  if (typeof isAdvisor !== 'function' || !isAdvisor()) {
    showToast('顧問のみ表示の仕分けは顧問アカウントのみ行えます', 'warn');
    return;
  }
  const raw = (db.adminTasks || []).find(x => x && x.id === taskId);
  const t = normalizeAdminTask(raw);
  if (!t || !Array.isArray(t.subtasks) || !t.subtasks.length) {
    showToast('仕分け対象のサブタスクがありません', 'info');
    return;
  }
  if (t.advisor_only) {
    showToast('この親タスクはすでに全体が「🔒 顧問のみ」です', 'info');
    return;
  }

  const advisorIds = new Set(
    (Array.isArray(db?.members) ? db.members : [])
      .filter(m => m && m.role === 'advisor')
      .map(m => String(m.id))
  );
  const initialSelected = new Set(t.subtasks.filter(s => Boolean(s.advisor_only)).map(s => String(s.id)));

  openModal(`
    <div class="space-y-3.5">
      <div class="flex items-start justify-between gap-2 pb-2 border-b border-slate-100">
        <div class="min-w-0 flex-1 space-y-0.5">
          <h2 class="text-base font-extrabold text-slate-900">🔒 サブタスクの顧問のみ一括仕分け</h2>
          <p class="text-xs font-bold text-slate-500 truncate">${esc(t.title)}</p>
        </div>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
      </div>

      <p class="text-xs text-slate-600 leading-relaxed bg-rose-50/70 border border-rose-200 rounded-xl p-2.5">
        チェックしたサブタスクは部員・幹部から非表示（🔒 顧問のみ）になります。親タスク自体は公開のまま維持されます。
      </p>

      <div class="flex flex-wrap items-center gap-1.5">
        <button type="button" id="at-bulk-adv-pick-unassigned"
          class="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-indigo-50 text-slate-700 text-[11px] font-extrabold border border-slate-200">
          担当が顧問のみ/未割当をチェック
        </button>
        <button type="button" id="at-bulk-adv-clear"
          class="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-extrabold border border-slate-200">
          全解除
        </button>
        <span id="at-bulk-adv-count" class="ml-auto text-xs font-extrabold text-rose-700">${initialSelected.size}/${t.subtasks.length}件 選択中</span>
      </div>

      <div id="at-bulk-adv-list" class="space-y-1.5 max-h-[52vh] overflow-y-auto pr-0.5">
        ${t.subtasks.map(st => {
          const checked = initialSelected.has(String(st.id));
          const asgIds = getSubtaskAssigneeIds(st);
          const asgLabel = asgIds.length ? asgIds.map(id => resolveMemberDisplayName(id, '部員')).join('・') : '未割当';
          const isAdvOrUnassigned = asgIds.length === 0 || asgIds.every(id => advisorIds.has(String(id)));
          return `
            <label class="at-bulk-adv-row flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition ${checked ? 'bg-rose-50/60 border-rose-300' : 'bg-white border-slate-200 hover:bg-slate-50'}"
              data-adv-or-unassigned="${isAdvOrUnassigned ? '1' : '0'}">
              <input type="checkbox" class="at-bulk-adv-chk mt-0.5 w-4 h-4 rounded text-slate-800 shrink-0" value="${esc(st.id)}" ${checked ? 'checked' : ''}>
              <div class="min-w-0 flex-1 space-y-0.5">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="text-xs font-bold leading-snug ${st.done ? 'line-through text-slate-500' : 'text-slate-900'}">${esc(st.title)}</span>
                  ${st.advisor_only ? '<span class="px-1.5 py-0.5 rounded bg-slate-800 text-white text-[9px] font-extrabold">現在🔒</span>' : ''}
                </div>
                <div class="flex items-center gap-2 flex-wrap text-[10px] text-slate-500 font-bold">
                  ${st.due_date ? `<span>📅 ${esc(formatCompactDueWithDow(st.due_date))}</span>` : ''}
                  <span>👤 ${esc(asgLabel)}</span>
                </div>
              </div>
            </label>
          `;
        }).join('')}
      </div>

      <div class="flex items-center gap-2 pt-2 border-t border-slate-100">
        <button type="button" data-close-modal="1" class="flex-1 min-h-[44px] py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold">キャンセル</button>
        <button type="button" id="at-bulk-adv-save" class="flex-1 min-h-[44px] py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold">変更を保存</button>
      </div>
    </div>
  `, root => {
    const updateCountUI = () => {
      const chks = [...root.querySelectorAll('.at-bulk-adv-chk')];
      const checkedCount = chks.filter(c => c.checked).length;
      const countEl = root.querySelector('#at-bulk-adv-count');
      if (countEl) countEl.textContent = `${checkedCount}/${chks.length}件 選択中`;
      chks.forEach(c => {
        const row = c.closest('.at-bulk-adv-row');
        if (!row) return;
        row.classList.toggle('bg-rose-50/60', c.checked);
        row.classList.toggle('border-rose-300', c.checked);
        row.classList.toggle('bg-white', !c.checked);
        row.classList.toggle('border-slate-200', !c.checked);
      });
    };

    root.querySelectorAll('.at-bulk-adv-chk').forEach(c => c.addEventListener('change', updateCountUI));

    root.querySelector('#at-bulk-adv-pick-unassigned')?.addEventListener('click', () => {
      root.querySelectorAll('.at-bulk-adv-row').forEach(row => {
        if (row.dataset.advOrUnassigned === '1') {
          const c = row.querySelector('.at-bulk-adv-chk');
          if (c) c.checked = true;
        }
      });
      updateCountUI();
    });

    root.querySelector('#at-bulk-adv-clear')?.addEventListener('click', () => {
      root.querySelectorAll('.at-bulk-adv-chk').forEach(c => { c.checked = false; });
      updateCountUI();
    });

    root.querySelector('#at-bulk-adv-save')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
      const selectedSet = new Set(
        [...root.querySelectorAll('.at-bulk-adv-chk:checked')].map(c => String(c.value || '')).filter(Boolean)
      );
      const { task: nextTask, changedCount } = applySubtaskAdvisorOnlySelection(t, selectedSet);
      if (changedCount === 0) {
        showToast('公開範囲の変更はありませんでした', 'info');
        closeModal(true);
        return;
      }
      try {
        await saveAdminTaskRow(nextTask, false);
        closeModal(true);
        const y = window.scrollY;
        renderView();
        window.scrollTo(0, y);
        showToast(`🔒 ${changedCount}件 のサブタスク公開範囲を更新しました`, 'success');
      } catch (err) {
        showToast(`更新エラー：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
      }
    }));
  }, { wide: true });
}

if (typeof globalThis !== 'undefined') {
  globalThis.ChoirPure = Object.assign(globalThis.ChoirPure || {}, {
    normalizeSeasonalTaskKey,
    normalizeAdminTask,
    buildMergedAdminTaskPayload,
    applySubtaskAdvisorOnlySelection,
    getPendingVerifyItems,
    isUserAssignedToAdminTask,
    isUserAssignedToSubtask,
    countAdminTaskUnits,
    summarizeAdminTasks,
    normalizeSubtaskMatchTitle,
    getSubtaskSemanticTopicKey,
    findMatchingExistingSubtask,
    planTemplateTaskMerge,
    getSubtaskDedupKey,
    mergeAccountingSubtaskAutoSummary,
    sanitizeTemplatePayloadForMuseRequest,
    ANNUAL_SINGLETON_TEMPLATE_KEYS,
    findExistingTemplateTask
  });
}
