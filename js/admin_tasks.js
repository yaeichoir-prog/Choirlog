/** ChoirLog Admin Tasks Module */
// ============================================================================
// ChoirLog 機能モジュール：事務タスク管理（全体/個人タブ・複数担当・サブタスク・過去複製）[v20.6]
// ============================================================================
// 配置先：js/admin_tasks.js
// ============================================================================

window.ChoirViews = window.ChoirViews || {};

const ADMIN_TASK_CATEGORY_PRESETS = [
  '定期演奏会',
  'コンクール',
  '演奏会・依頼演奏',
  '合宿・行事',
  '広報・SNS',
  '会計・備品',
  '楽譜・資料',
  '日常運営'
];

function getCurrentFiscalYear() {
  const now = new Date();
  return now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
}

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

function normalizeAdminTask(raw) {
  if (!raw) return null;
  return {
    id: String(raw.id || ''),
    title: String(raw.title || ''),
    description: String(raw.description || ''),
    category: String(raw.category || ''),
    event_id: raw.event_id ? String(raw.event_id) : '',
    fiscal_year: Number(raw.fiscal_year) || getCurrentFiscalYear(),
    due_date: raw.due_date ? String(raw.due_date).slice(0, 10) : '',
    priority: ['high', 'normal', 'low'].includes(raw.priority) ? raw.priority : 'normal',
    assignee_ids: Array.isArray(raw.assignee_ids) ? raw.assignee_ids.filter(Boolean).map(String) : [],
    subtasks: Array.isArray(raw.subtasks)
      ? raw.subtasks.filter(s => s && s.title).map((s, idx) => ({
          id: String(s.id || `sub_${idx + 1}`),
          title: String(s.title || ''),
          done: Boolean(s.done),
          assignee_id: s.assignee_id ? String(s.assignee_id) : '',
          done_by: s.done_by ? String(s.done_by) : '',
          done_at: s.done_at || null
        }))
      : [],
    status: ['open', 'done', 'archived'].includes(raw.status) ? raw.status : 'open',
    completed_by: raw.completed_by || null,
    completed_at: raw.completed_at || null,
    created_by: raw.created_by || null,
    created_at: raw.created_at || '',
    updated_at: raw.updated_at || ''
  };
}

function isUserAssignedToAdminTask(task, uid = currentUser?.id) {
  if (!task || !uid) return false;
  if ((task.assignee_ids || []).includes(uid)) return true;
  return (task.subtasks || []).some(s => s.assignee_id === uid);
}

function canToggleAdminTask(task) {
  return canManageAdminTasks() || isUserAssignedToAdminTask(task);
}

function getAdminTaskPriorityBadge(p) {
  if (p === 'high') return { text: '🔥 急ぎ', cls: 'bg-rose-100 text-rose-800 border-rose-200' };
  if (p === 'low') return { text: '🌿 急がない', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
  return { text: '通常', cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' };
}

function getEventNameById(eventId) {
  if (!eventId) return '';
  const ev = (typeof getEventsList === 'function' ? getEventsList() : (db.events || [])).find(e => e.id === eventId);
  return ev ? `${ev.name} (${formatShortDate(ev.date)})` : '';
}

async function saveAdminTaskRow(row, isNew = false) {
  if (!sb) throw new Error('データベース未接続です');
  if (typeof markLocalWrite === 'function') markLocalWrite();
  const payload = {
    id: row.id || genId('atask'),
    title: String(row.title || '').trim(),
    description: String(row.description || '').trim(),
    category: String(row.category || '').trim(),
    event_id: row.event_id ? String(row.event_id) : null,
    fiscal_year: Number(row.fiscal_year) || getCurrentFiscalYear(),
    due_date: row.due_date ? String(row.due_date).slice(0, 10) : null,
    priority: ['high', 'normal', 'low'].includes(row.priority) ? row.priority : 'normal',
    assignee_ids: Array.isArray(row.assignee_ids) ? row.assignee_ids.filter(Boolean) : [],
    subtasks: Array.isArray(row.subtasks) ? row.subtasks : [],
    status: ['open', 'done', 'archived'].includes(row.status) ? row.status : 'open',
    completed_by: row.completed_by || null,
    completed_at: row.completed_at || null,
    updated_at: new Date().toISOString()
  };
  if (isNew) {
    payload.created_by = currentUser?.id || null;
    payload.created_at = payload.updated_at;
    const { data, error } = await sb.from('admin_tasks').insert(payload).select().single();
    if (error) throw error;
    db.adminTasks = upsertByIdInArray(db.adminTasks, data || payload, 'id', true);
    return data || payload;
  } else {
    const { data, error } = await sb.from('admin_tasks').update(payload).eq('id', payload.id).select().single();
    if (error) throw error;
    db.adminTasks = upsertByIdInArray(db.adminTasks, data || payload, 'id', true);
    return data || payload;
  }
}

async function deleteAdminTaskRow(taskId) {
  if (!sb) throw new Error('データベース未接続です');
  if (typeof markLocalWrite === 'function') markLocalWrite();
  const { error } = await sb.from('admin_tasks').delete().eq('id', taskId);
  if (error) throw error;
  db.adminTasks = (db.adminTasks || []).filter(t => t.id !== taskId);
}

function renderAdminTaskCardHTML(t, { isPastMode = false } = {}) {
  const canManage = canManageAdminTasks();
  const canToggle = canToggleAdminTask(t);
  const isDone = t.status === 'done' || t.status === 'archived';
  const prio = getAdminTaskPriorityBadge(t.priority);
  const dueDays = t.due_date ? daysUntil(t.due_date) : null;
  const dueCls = !t.due_date
    ? 'bg-slate-100 text-slate-600'
    : (isDone
        ? 'bg-slate-100 text-slate-500'
        : (dueDays < 0 ? 'bg-rose-600 text-white' : (dueDays <= 3 ? 'bg-amber-400 text-navy-950' : 'bg-slate-100 text-slate-700')));
  const dueText = !t.due_date
    ? ''
    : (isDone ? `期限 ${formatShortDate(t.due_date)}` : (dueDays < 0 ? `期限超過(${formatShortDate(t.due_date)})` : (dueDays === 0 ? '本日期限！' : `期限 ${formatShortDate(t.due_date)} (あと${dueDays}日)`)));
  const evName = getEventNameById(t.event_id);
  const subTotal = t.subtasks.length;
  const subDone = t.subtasks.filter(s => s.done).length;
  const subPct = subTotal ? Math.round((subDone / subTotal) * 100) : 0;
  const myUid = currentUser?.id || '';
  const isMine = isUserAssignedToAdminTask(t, myUid);

  return `
    <article data-atask-card="${esc(t.id)}" class="p-3.5 sm:p-4 rounded-3xl bg-white border ${isDone ? 'border-slate-200 opacity-85' : (isMine ? 'border-indigo-300 shadow-sm' : 'border-slate-200 shadow-sm')} space-y-2.5">
      <div class="flex items-start gap-2.5">
        <button type="button" data-atask-toggle="${esc(t.id)}" ${canToggle ? '' : 'disabled'}
          class="atask-toggle-btn mt-0.5 w-6 h-6 rounded-xl border-2 flex items-center justify-center shrink-0 text-xs font-extrabold transition ${isDone ? 'bg-emerald-500 border-emerald-500 text-white' : (canToggle ? 'bg-white border-indigo-400 hover:bg-indigo-50 text-transparent' : 'bg-slate-100 border-slate-200 text-transparent cursor-not-allowed')}"
          title="${canToggle ? (isDone ? '未完了に戻す' : '完了にする') : '担当者または幹部のみ完了操作できます'}">
          ✓
        </button>

        <div class="min-w-0 flex-1 space-y-1.5">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 text-[10px] font-extrabold">${esc(t.fiscal_year)}年度</span>
            ${t.category ? `<span class="px-2 py-0.5 rounded-lg bg-violet-50 border border-violet-200 text-violet-900 text-[10px] font-extrabold">🏷️ ${esc(t.category)}</span>` : ''}
            ${t.priority !== 'normal' ? `<span class="px-2 py-0.5 rounded-lg border text-[10px] font-extrabold ${prio.cls}">${esc(prio.text)}</span>` : ''}
            ${dueText ? `<span class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold ${dueCls}">📅 ${esc(dueText)}</span>` : ''}
            ${evName ? `<span class="px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 text-[10px] font-extrabold">🎤 ${esc(evName)}</span>` : ''}
          </div>

          <h3 class="text-sm font-extrabold ${isDone ? 'line-through text-slate-400' : 'text-slate-900'} break-words">${esc(t.title)}</h3>
          ${t.description ? `<p class="text-[11px] text-slate-600 whitespace-pre-wrap break-words">${esc(t.description)}</p>` : ''}

          <!-- 担当者バッジ -->
          <div class="flex items-center gap-1 flex-wrap">
            <span class="text-[10px] font-extrabold text-slate-400">担当:</span>
            ${t.assignee_ids.length
              ? t.assignee_ids.map(uid => {
                  const name = resolveMemberDisplayName(uid, '部員');
                  const me = uid === myUid;
                  return `<span class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold ${me ? 'bg-indigo-600 text-white' : 'bg-indigo-50 text-indigo-900 border border-indigo-200'}">${me ? '🙋 ' : '👤 '}${esc(name)}</span>`;
                }).join('')
              : '<span class="text-[10px] font-bold text-slate-400">未割当</span>'}
          </div>

          ${isDone && t.completed_at ? `
            <p class="text-[10px] font-bold text-emerald-700">
              ✅ ${esc(t.completed_by ? resolveMemberDisplayName(t.completed_by, '部員') : 'メンバー')} が完了（${esc(formatShortDate(t.completed_at))}）
            </p>
          ` : ''}
        </div>
      </div>

      <!-- サブタスク一覧 -->
      ${(subTotal > 0 || canManage) ? `
        <div class="pl-8 space-y-1.5">
          ${subTotal > 0 ? `
            <div class="flex items-center gap-2">
              <div class="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                <div class="h-full bg-emerald-500 transition-all" style="width:${subPct}%"></div>
              </div>
              <span class="text-[10px] font-extrabold text-slate-500 shrink-0">サブタスク ${subDone}/${subTotal}</span>
            </div>
            <div class="space-y-1">
              ${t.subtasks.map(st => {
                const stCanToggle = canManage || isUserAssignedToAdminTask(t) || (st.assignee_id && st.assignee_id === myUid);
                const stAssignee = st.assignee_id ? resolveMemberDisplayName(st.assignee_id, '') : '';
                return `
                  <div class="flex items-center gap-2 p-1.5 rounded-xl bg-slate-50 border border-slate-100">
                    <button type="button" data-atask-sub-toggle="${esc(t.id)}" data-sub-id="${esc(st.id)}" ${stCanToggle ? '' : 'disabled'}
                      class="atask-sub-toggle-btn w-4 h-4 rounded-md border flex items-center justify-center text-[10px] font-extrabold shrink-0 ${st.done ? 'bg-emerald-500 border-emerald-500 text-white' : (stCanToggle ? 'bg-white border-slate-300 hover:border-indigo-400 text-transparent' : 'bg-slate-100 border-slate-200 text-transparent')}">
                      ✓
                    </button>
                    <span class="text-[11px] font-bold flex-1 min-w-0 break-words ${st.done ? 'line-through text-slate-400' : 'text-slate-700'}">${esc(st.title)}</span>
                    ${stAssignee ? `<span class="px-1.5 py-0.5 rounded-md text-[9px] font-extrabold shrink-0 ${st.assignee_id === myUid ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-200 text-slate-600'}">${esc(stAssignee)}</span>` : ''}
                  </div>
                `;
              }).join('')}
            </div>
          ` : ''}
        </div>
      ` : ''}

      <!-- アクションボタン -->
      ${canManage ? `
        <div class="pl-8 pt-1 flex items-center gap-1.5 flex-wrap border-t border-slate-100">
          ${isPastMode ? `
            <button type="button" data-atask-clone="${esc(t.id)}"
              class="atask-clone-btn px-2.5 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold shadow-sm">
              📋 今年度へ複製
            </button>
          ` : `
            <button type="button" data-atask-edit="${esc(t.id)}"
              class="atask-edit-btn px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-800 text-[10px] font-extrabold">
              ✏️ 編集・サブタスク
            </button>
            <button type="button" data-atask-clone="${esc(t.id)}"
              class="atask-clone-btn px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-amber-50 text-slate-700 hover:text-amber-900 text-[10px] font-extrabold">
              📋 複製
            </button>
          `}
          <button type="button" data-atask-del="${esc(t.id)}"
            class="atask-del-btn ml-auto px-2 py-1 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-[10px] font-extrabold">
            🗑️ 削除
          </button>
        </div>
      ` : ''}
    </article>
  `;
}

function openAdminTaskEditorModal(existingTask = null, { isClone = false } = {}) {
  if (!canManageAdminTasks()) {
    showToast('事務タスクの作成・編集は顧問・部長・副部長のみ行えます', 'warn');
    return;
  }
  const base = existingTask ? normalizeAdminTask(existingTask) : null;
  const members = getActiveAssignableMembers();
  const events = typeof getEventsList === 'function' ? getEventsList() : (db.events || []);
  const curFY = getCurrentFiscalYear();

  const initialTitle = base ? base.title : '';
  const initialDesc = base ? base.description : '';
  const initialCat = base ? base.category : '';
  const initialEventId = (base && !isClone) ? base.event_id : '';
  const initialFY = isClone ? curFY : (base ? base.fiscal_year : curFY);
  const initialDue = (base && !isClone) ? base.due_date : '';
  const initialPrio = base ? base.priority : 'normal';
  const initialAssignees = new Set((base && !isClone) ? base.assignee_ids : []);
  let draftSubtasks = base
    ? base.subtasks.map(s => ({
        id: isClone ? genId('sub') : s.id,
        title: s.title,
        done: isClone ? false : Boolean(s.done),
        assignee_id: isClone ? '' : (s.assignee_id || '')
      }))
    : [];

  openModal(`
    <form id="atask-form" class="space-y-3">
      <div class="flex items-center justify-between gap-2">
        <h2 class="text-sm font-extrabold text-slate-900">
          ${isClone ? '📋 過去タスクを複製して新規作成' : (base ? '✏️ 事務タスクを編集' : '➕ 新しい事務タスクを作成')}
        </h2>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold">×</button>
      </div>

      <div>
        <label class="block text-[10px] font-extrabold text-slate-700 mb-1">タスク名 *</label>
        <input id="at-title" type="text" required maxlength="100" value="${esc(initialTitle)}"
          placeholder="例：定期演奏会プログラム原稿の回収・入稿"
          class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
      </div>

      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block text-[10px] font-extrabold text-slate-700 mb-1">カテゴリ</label>
          <input id="at-cat" type="text" list="at-cat-presets" maxlength="30" value="${esc(initialCat)}"
            placeholder="例：定期演奏会"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          <datalist id="at-cat-presets">
            ${ADMIN_TASK_CATEGORY_PRESETS.map(c => `<option value="${esc(c)}"></option>`).join('')}
          </datalist>
        </div>
        <div>
          <label class="block text-[10px] font-extrabold text-slate-700 mb-1">年度</label>
          <input id="at-fy" type="number" min="2020" max="2040" value="${esc(initialFY)}"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
      </div>

      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block text-[10px] font-extrabold text-slate-700 mb-1">期限（任意）</label>
          <input id="at-due" type="date" value="${esc(initialDue)}"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-[10px] font-extrabold text-slate-700 mb-1">優先度</label>
          <select id="at-prio" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="high" ${initialPrio === 'high' ? 'selected' : ''}>🔥 急ぎ</option>
            <option value="normal" ${initialPrio === 'normal' ? 'selected' : ''}>通常</option>
            <option value="low" ${initialPrio === 'low' ? 'selected' : ''}>🌿 急がない</option>
          </select>
        </div>
      </div>

      <div>
        <label class="block text-[10px] font-extrabold text-slate-700 mb-1">紐づく本番イベント（任意）</label>
        <select id="at-event" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          <option value="">（なし）</option>
          ${[...events].reverse().map(ev => `<option value="${esc(ev.id)}" ${initialEventId === ev.id ? 'selected' : ''}>${esc(ev.date)} ${esc(ev.name)}</option>`).join('')}
        </select>
      </div>

      <div>
        <label class="block text-[10px] font-extrabold text-slate-700 mb-1">詳細・引き継ぎメモ（任意）</label>
        <textarea id="at-desc" rows="2" placeholder="手順や提出先・注意点など（来年度の引き継ぎにも役立ちます）"
          class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">${esc(initialDesc)}</textarea>
      </div>

      <!-- 担当者複数選択 -->
      <div class="p-3 rounded-2xl bg-indigo-50/60 border border-indigo-200 space-y-1.5">
        <div class="flex items-center justify-between">
          <p class="text-[10px] font-extrabold text-indigo-950">👥 担当者（複数選択可・誰か1人の完了でタスク完了）</p>
          <span id="at-assignee-count" class="text-[10px] font-extrabold text-indigo-700">${initialAssignees.size}名選択</span>
        </div>
        <div id="at-assignee-list" class="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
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

      <!-- サブタスク管理 -->
      <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
        <p class="text-[10px] font-extrabold text-slate-800">☑️ サブタスク（手順・個別担当を設定可能）</p>
        <div id="at-sub-list" class="space-y-1.5"></div>
        <div class="flex gap-1.5">
          <input id="at-sub-new-title" type="text" maxlength="80" placeholder="サブタスク名を入力..."
            class="flex-1 px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
          <select id="at-sub-new-assignee" class="w-28 px-2 py-1.5 rounded-xl bg-white border border-slate-200 text-[10px] font-bold">
            <option value="">担当なし</option>
            ${members.map(m => `<option value="${esc(m.id)}">${esc(m.nickname || '部員')}</option>`).join('')}
          </select>
          <button type="button" id="at-sub-add-btn" class="px-3 py-1.5 rounded-xl bg-navy-900 text-white text-[11px] font-extrabold shrink-0">追加</button>
        </div>
      </div>

      <button type="submit" id="at-save-btn" class="w-full py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">
        💾 ${isClone ? '複製して作成する' : (base ? '変更を保存する' : 'タスクを作成する')}
      </button>
    </form>
  `, root => {
    const form = root.querySelector('#atask-form');
    const subListEl = root.querySelector('#at-sub-list');
    const assigneeCountEl = root.querySelector('#at-assignee-count');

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

    const renderSubList = () => {
      if (!subListEl) return;
      subListEl.innerHTML = draftSubtasks.length ? draftSubtasks.map((s, idx) => `
        <div class="flex items-center gap-1.5 p-1.5 rounded-xl bg-white border border-slate-200">
          <input type="text" data-sub-title-idx="${idx}" value="${esc(s.title)}"
            class="at-sub-title-in flex-1 min-w-0 px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-bold">
          <select data-sub-asg-idx="${idx}" class="at-sub-asg-sel w-24 px-1.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[10px] font-bold">
            <option value="">担当なし</option>
            ${members.map(m => `<option value="${esc(m.id)}" ${s.assignee_id === m.id ? 'selected' : ''}>${esc(m.nickname || '部員')}</option>`).join('')}
          </select>
          <button type="button" data-sub-del-idx="${idx}" class="at-sub-del-btn px-2 py-1 rounded-lg bg-rose-50 text-rose-700 text-[10px] font-extrabold">×</button>
        </div>
      `).join('') : '<p class="text-[10px] text-slate-400">サブタスクはまだありません</p>';

      subListEl.querySelectorAll('.at-sub-title-in').forEach(inp => inp.addEventListener('input', () => {
        const i = Number(inp.dataset.subTitleIdx);
        if (draftSubtasks[i]) draftSubtasks[i].title = inp.value;
      }));
      subListEl.querySelectorAll('.at-sub-asg-sel').forEach(sel => sel.addEventListener('change', () => {
        const i = Number(sel.dataset.subAsgIdx);
        if (draftSubtasks[i]) draftSubtasks[i].assignee_id = sel.value;
      }));
      subListEl.querySelectorAll('.at-sub-del-btn').forEach(b => b.addEventListener('click', () => {
        const i = Number(b.dataset.subDelIdx);
        draftSubtasks.splice(i, 1);
        renderSubList();
      }));
    };
    renderSubList();

    const addSubtask = () => {
      const titleIn = root.querySelector('#at-sub-new-title');
      const asgSel = root.querySelector('#at-sub-new-assignee');
      const tVal = (titleIn?.value || '').trim();
      if (!tVal) return;
      draftSubtasks.push({
        id: genId('sub'),
        title: tVal,
        done: false,
        assignee_id: asgSel?.value || ''
      });
      if (titleIn) titleIn.value = '';
      if (asgSel) asgSel.value = '';
      renderSubList();
    };
    root.querySelector('#at-sub-add-btn')?.addEventListener('click', addSubtask);
    root.querySelector('#at-sub-new-title')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); addSubtask(); }
    });

    form?.addEventListener('submit', async e => {
      e.preventDefault();
      const title = (root.querySelector('#at-title')?.value || '').trim();
      if (!title) return;
      const saveBtn = root.querySelector('#at-save-btn');
      if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = '保存中...'; }
      try {
        const isNew = !base || isClone;
        const cleanedSubs = draftSubtasks
          .map(s => ({ ...s, title: String(s.title || '').trim() }))
          .filter(s => s.title);
        await saveAdminTaskRow({
          id: isNew ? genId('atask') : base.id,
          title,
          description: root.querySelector('#at-desc')?.value || '',
          category: root.querySelector('#at-cat')?.value || '',
          event_id: root.querySelector('#at-event')?.value || null,
          fiscal_year: Number(root.querySelector('#at-fy')?.value) || curFY,
          due_date: root.querySelector('#at-due')?.value || null,
          priority: root.querySelector('#at-prio')?.value || 'normal',
          assignee_ids: [...initialAssignees],
          subtasks: cleanedSubs,
          status: isNew ? 'open' : base.status,
          completed_by: isNew ? null : base.completed_by,
          completed_at: isNew ? null : base.completed_at
        }, isNew);
        closeModal();
        renderView();
        showToast(isClone ? '📋 過去タスクを今年度へ複製しました' : (isNew ? '✅ 事務タスクを作成しました' : '💾 事務タスクを更新しました'), 'success');
      } catch (err) {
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
  const eventIdsWithTasks = new Set(allTasks.map(t => t.event_id).filter(Boolean));
  const sourceEvents = [...events].filter(ev => eventIdsWithTasks.has(ev.id)).reverse();
  const curFY = getCurrentFiscalYear();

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
          ${sourceEvents.map(ev => `<option value="${esc(ev.id)}">${esc(ev.date)} ${esc(ev.name)}（${allTasks.filter(t => t.event_id === ev.id).length}件）</option>`).join('')}
        </select>
      </div>

      <div>
        <label class="block text-[10px] font-extrabold text-slate-700 mb-1">コピー先で紐づける本番イベント（任意）</label>
        <select id="bc-target-ev" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          <option value="">（紐づけない）</option>
          ${[...events].reverse().map(ev => `<option value="${esc(ev.id)}">${esc(ev.date)} ${esc(ev.name)}</option>`).join('')}
        </select>
      </div>

      <div id="bc-preview" class="p-3 rounded-2xl bg-slate-50 border border-slate-200 max-h-44 overflow-y-auto text-[11px] text-slate-600">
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
        matchedTasks = eid ? allTasks.filter(t => t.event_id === eid) : [];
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
      const targetEvId = root.querySelector('#bc-target-ev')?.value || null;
      runBtn.disabled = true;
      runBtn.textContent = `複製中（${targets.length}件）...`;
      try {
        const nowIso = new Date().toISOString();
        const rows = targets.map(t => ({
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
            done: false,
            assignee_id: ''
          })),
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

function renderAdminTasksView() {
  const all = (db.adminTasks || []).map(normalizeAdminTask).filter(Boolean);
  const myUid = currentUser?.id || '';
  const tab = ui.adminTaskTab || 'all'; // 'all' | 'mine' | 'past'
  const catFilter = ui.adminTaskCatFilter || 'all';
  const assigneeFilter = ui.adminTaskAssigneeFilter || 'all';
  const fyFilter = ui.adminTaskFyFilter || 'all';
  const kw = String(ui.adminTaskKw || '').trim().toLowerCase();
  const canManage = canManageAdminTasks();

  const openTasks = all.filter(t => t.status === 'open');
  const myOpenTasks = openTasks.filter(t => isUserAssignedToAdminTask(t, myUid));
  const doneOrArchived = all.filter(t => t.status !== 'open');

  const categories = [...new Set(all.map(t => t.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ja'));
  const fiscalYears = [...new Set(all.map(t => t.fiscal_year).filter(Boolean))].sort((a, b) => b - a);
  const activeMembers = getActiveAssignableMembers();

  let pool = tab === 'mine' ? myOpenTasks : (tab === 'past' ? all : openTasks);
  if (tab === 'past' && ui.adminTaskPastOnlyDone !== false) {
    pool = doneOrArchived;
  }

  const filtered = pool.filter(t => {
    if (catFilter !== 'all' && t.category !== catFilter) return false;
    if (tab === 'all' && assigneeFilter !== 'all') {
      if (assigneeFilter === '__unassigned__') {
        if (t.assignee_ids.length > 0) return false;
      } else if (!isUserAssignedToAdminTask(t, assigneeFilter)) {
        return false;
      }
    }
    if (tab === 'past' && fyFilter !== 'all' && String(t.fiscal_year) !== String(fyFilter)) return false;
    if (kw) {
      const hay = `${t.title} ${t.description} ${t.category} ${t.subtasks.map(s => s.title).join(' ')}`.toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  }).sort((a, b) => {
    if (tab === 'past') {
      return String(b.completed_at || b.updated_at || b.created_at || '').localeCompare(String(a.completed_at || a.updated_at || a.created_at || ''));
    }
    const da = a.due_date || '9999-12-31';
    const db_ = b.due_date || '9999-12-31';
    if (da !== db_) return da.localeCompare(db_);
    const pOrd = { high: 0, normal: 1, low: 2 };
    return (pOrd[a.priority] ?? 1) - (pOrd[b.priority] ?? 1);
  });

  return `
    <div class="space-y-3">
      <!-- ヘッダー・作成ボタン -->
      <section class="p-4 rounded-3xl bg-gradient-to-br from-navy-900 to-indigo-950 text-white shadow-sm space-y-2.5">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <h2 class="text-base font-extrabold">📋 事務タスク管理</h2>
            <p class="text-[11px] text-indigo-200 mt-0.5">運営・係仕事の担当振り分け・サブタスク管理・過去タスクの来年度再利用</p>
          </div>
          ${canManage ? `
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" id="atask-bulk-clone-open"
                class="px-2.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-[11px] font-extrabold transition">
                📦 過去から一括
              </button>
              <button type="button" id="atask-new-btn"
                class="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-navy-950 text-[11px] font-extrabold shadow-sm transition">
                ＋ タスク作成
              </button>
            </div>
          ` : ''}
        </div>

        <!-- 全体 / 個人 / 過去 タブ -->
        <div class="grid grid-cols-3 gap-1 bg-white/10 p-1 rounded-2xl">
          <button type="button" data-atab="all"
            class="atab-btn py-1.5 rounded-xl text-[11px] font-extrabold transition ${tab === 'all' ? 'bg-white text-navy-900 shadow-sm' : 'text-indigo-100 hover:bg-white/10'}">
            📋 全体 (${openTasks.length})
          </button>
          <button type="button" data-atab="mine"
            class="atab-btn py-1.5 rounded-xl text-[11px] font-extrabold transition ${tab === 'mine' ? 'bg-white text-navy-900 shadow-sm' : 'text-indigo-100 hover:bg-white/10'}">
            🙋 自分担当 (${myOpenTasks.length})
          </button>
          <button type="button" data-atab="past"
            class="atab-btn py-1.5 rounded-xl text-[11px] font-extrabold transition ${tab === 'past' ? 'bg-white text-navy-900 shadow-sm' : 'text-indigo-100 hover:bg-white/10'}">
            🗂️ 過去・完了 (${doneOrArchived.length})
          </button>
        </div>
      </section>

      <!-- 絞り込みバー -->
      <section class="p-3 rounded-2xl bg-white border border-slate-200 space-y-2">
        <div class="flex flex-wrap gap-1.5">
          <input id="atask-kw" type="search" value="${esc(ui.adminTaskKw || '')}" placeholder="🔍 タスク名・メモ・サブタスクを検索..."
            class="flex-1 min-w-[160px] px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          <select id="atask-cat-f" class="px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="all">🏷️ 全カテゴリ</option>
            ${categories.map(c => `<option value="${esc(c)}" ${catFilter === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
          </select>
          ${tab === 'all' ? `
            <select id="atask-asg-f" class="px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
              <option value="all">👥 全担当者</option>
              <option value="__unassigned__" ${assigneeFilter === '__unassigned__' ? 'selected' : ''}>未割当のみ</option>
              ${activeMembers.map(m => `<option value="${esc(m.id)}" ${assigneeFilter === m.id ? 'selected' : ''}>${esc(m.nickname || '部員')}</option>`).join('')}
            </select>
          ` : ''}
          ${tab === 'past' ? `
            <select id="atask-fy-f" class="px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
              <option value="all">📅 全年度</option>
              ${fiscalYears.map(y => `<option value="${esc(y)}" ${String(fyFilter) === String(y) ? 'selected' : ''}>${esc(y)}年度</option>`).join('')}
            </select>
          ` : ''}
        </div>
        ${tab === 'past' ? `
          <label class="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 cursor-pointer">
            <input type="checkbox" id="atask-past-only-done" ${ui.adminTaskPastOnlyDone !== false ? 'checked' : ''} class="rounded text-indigo-600">
            <span>完了済みのみ表示（オフにすると過去年度の進行中も含めて参照・複製できます）</span>
          </label>
        ` : ''}
      </section>

      <!-- タスク一覧 -->
      <section class="space-y-2.5">
        ${filtered.length
          ? filtered.map(t => renderAdminTaskCardHTML(t, { isPastMode: tab === 'past' })).join('')
          : `
            <div class="p-8 rounded-3xl bg-white border border-slate-200 text-center space-y-2">
              <p class="text-sm font-extrabold text-slate-600">
                ${tab === 'mine' ? '🎉 現在あなたが担当の未完了タスクはありません' : '該当する事務タスクはありません'}
              </p>
              ${canManage && tab !== 'past' ? '<p class="text-[11px] text-slate-400">右上の「＋ タスク作成」または「📦 過去から一括」から追加できます。</p>' : ''}
            </div>
          `}
      </section>
    </div>
  `;
}

function bindAdminTasksView() {
  document.getElementById('atask-new-btn')?.addEventListener('click', () => openAdminTaskEditorModal(null));
  document.getElementById('atask-bulk-clone-open')?.addEventListener('click', () => openBulkCloneAdminTasksModal());

  document.querySelectorAll('.atab-btn').forEach(b => b.addEventListener('click', () => {
    ui.adminTaskTab = b.dataset.atab || 'all';
    renderView();
  }));

  let kwTimer = null;
  document.getElementById('atask-kw')?.addEventListener('input', e => {
    ui.adminTaskKw = e.target.value;
    clearTimeout(kwTimer);
    kwTimer = setTimeout(() => renderView(), 180);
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

  // タスク完了トグル
  document.querySelectorAll('.atask-toggle-btn').forEach(btn => btn.addEventListener('click', async () => {
    const id = btn.dataset.ataskToggle;
    const raw = (db.adminTasks || []).find(x => x.id === id);
    const t = normalizeAdminTask(raw);
    if (!t || !canToggleAdminTask(t)) return;
    const nextDone = t.status === 'open';
    btn.disabled = true;
    try {
      await saveAdminTaskRow({
        ...t,
        status: nextDone ? 'done' : 'open',
        completed_by: nextDone ? (currentUser?.id || null) : null,
        completed_at: nextDone ? new Date().toISOString() : null
      }, false);
      renderView();
      showToast(nextDone ? `✅「${t.title}」を完了にしました` : `↩️「${t.title}」を進行中に戻しました`, 'success');
    } catch (err) {
      btn.disabled = false;
      showToast(`更新エラー：${err?.message || err}`, 'error');
    }
  }));

  // サブタスク完了トグル
  document.querySelectorAll('.atask-sub-toggle-btn').forEach(btn => btn.addEventListener('click', async () => {
    const taskId = btn.dataset.ataskSubToggle;
    const subId = btn.dataset.subId;
    const raw = (db.adminTasks || []).find(x => x.id === taskId);
    const t = normalizeAdminTask(raw);
    if (!t) return;
    const nextSubs = t.subtasks.map(s => {
      if (s.id !== subId) return s;
      const nextDone = !s.done;
      return {
        ...s,
        done: nextDone,
        done_by: nextDone ? (currentUser?.id || '') : '',
        done_at: nextDone ? new Date().toISOString() : null
      };
    });
    btn.disabled = true;
    try {
      await saveAdminTaskRow({ ...t, subtasks: nextSubs }, false);
      renderView();
    } catch (err) {
      btn.disabled = false;
      showToast(`サブタスク更新エラー：${err?.message || err}`, 'error');
    }
  }));

  // 編集・複製・削除
  document.querySelectorAll('.atask-edit-btn').forEach(btn => btn.addEventListener('click', () => {
    const raw = (db.adminTasks || []).find(x => x.id === btn.dataset.ataskEdit);
    if (raw) openAdminTaskEditorModal(raw, { isClone: false });
  }));
  document.querySelectorAll('.atask-clone-btn').forEach(btn => btn.addEventListener('click', () => {
    const raw = (db.adminTasks || []).find(x => x.id === btn.dataset.ataskClone);
    if (raw) openAdminTaskEditorModal(raw, { isClone: true });
  }));
  document.querySelectorAll('.atask-del-btn').forEach(btn => btn.addEventListener('click', async () => {
    const id = btn.dataset.ataskDel;
    const raw = (db.adminTasks || []).find(x => x.id === id);
    if (!raw) return;
    if (!confirm(`事務タスク「${raw.title}」を削除しますか？`)) return;
    try {
      await deleteAdminTaskRow(id);
      renderView();
      showToast('🗑️ 事務タスクを削除しました', 'success');
    } catch (err) {
      showToast(`削除エラー：${err?.message || err}`, 'error');
    }
  }));
}

window.ChoirViews.adminTasks = {
  title: '📋 事務タスク',
  render: renderAdminTasksView,
  bind: bindAdminTasksView
};
