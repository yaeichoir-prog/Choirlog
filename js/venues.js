/** ChoirLog Venues Database Module（会場DB：本番/練習/両方・設備・アクセス・予約・関連記録連携） */
// ============================================================================
// 配置先：js/venues.js
// 依存：core.js（db, sb, ui, esc, genId, isAdvisor, currentUser, openModal, closeModal, showToast,
//       getVenuesList, getVenueById, canManageVenues, VENUE_TYPE_META, formatShortDate, formatJPDate）
// ============================================================================
window.ChoirViews = window.ChoirViews || {};

const YOKOHAMA_FACILITY_BOOKING_URL = 'https://www.shisetsu.city.yokohama.lg.jp/user/';
const YOKOHAMA_FACILITY_BOOKING_NOTE = '横浜市市民利用施設予約システム（空き状況照会・抽選・随時予約）';

function venueTypeMeta(t) {
  if (typeof VENUE_TYPE_META === 'object' && VENUE_TYPE_META && VENUE_TYPE_META[t]) {
    return VENUE_TYPE_META[t];
  }
  return { label: '本番・練習 両方', icon: '🏛️', cls: 'bg-indigo-100 text-indigo-900 border-indigo-200' };
}

/** 既存の自由記述テキストから会場DBの紐づけ候補を返す（自動確定はせず提示専用） */
function suggestVenuesForText(rawText, filterType = '') {
  const norm = s => String(s || '')
    .toLowerCase()
    .replace(/[\s　・\-_（）()【】「」『』,，.。/／]/g, '')
    .trim();
  const q = norm(rawText);
  if (q.length < 2) return [];
  const list = typeof getVenuesList === 'function' ? getVenuesList(filterType) : (db.venues || []);
  const scored = [];
  list.forEach(v => {
    if (!v || !v.name) return;
    const vn = norm(v.name);
    if (!vn) return;
    let score = 0;
    if (vn === q) score = 100;
    else if (vn.includes(q) || q.includes(vn)) score = 80;
    else {
      // スペース区切りトークン（2文字以上）の部分一致
      const tokens = String(rawText || '').split(/[\s　・/／()（）]+/).map(norm).filter(t => t.length >= 2);
      const hit = tokens.filter(t => vn.includes(t)).length;
      if (hit > 0) score = 40 + hit * 15;
    }
    if (score > 0) scored.push({ venue: v, score });
  });
  return scored
    .sort((a, b) => b.score - a.score || String(a.venue.name).localeCompare(String(b.venue.name), 'ja'))
    .slice(0, 3)
    .map(x => x.venue);
}

/** 会場詳細の本番履歴カードに表示する結果サマリ（公開範囲を守って取得） */
function getEventResultSummaryForVenue(ev) {
  if (!ev) return '';
  if (ev.result && String(ev.result).trim()) return String(ev.result).trim();
  if (typeof getCompRecordForEvent === 'function') {
    const rec = getCompRecordForEvent(ev.id);
    if (rec) {
      const rankText = String(rec.rank_label || '').trim() || (rec.rank_num ? `${rec.rank_num}位` : '');
      const parts = [rec.award_label, rankText, rec.award, rec.rank_text]
        .map(x => String(x || '').trim())
        .filter((x, i, arr) => x && arr.indexOf(x) === i);
      if (parts.length) return parts.join(' / ');
    }
  }
  return '';
}

/**
 * 全会場の関連データ集計を1パス O(E+P+M+N+L) で Map 構築する（一覧描画時の O(V×N) 走査を解消）
 */
function buildAllVenueLinkedStatsMap() {
  const statsByVenue = new Map();
  const ensure = vid => {
    const key = String(vid || '');
    if (!key) return null;
    let st = statsByVenue.get(key);
    if (!st) {
      st = { events: [], plans: [], memos: [], venueRecords: [], _seenRecKeys: new Set() };
      statsByVenue.set(key, st);
    }
    return st;
  };

  const allEvents = typeof getEventsList === 'function' ? getEventsList() : (db.events || []);
  const eventById = new Map();
  allEvents.forEach(ev => {
    if (!ev || !ev.id) return;
    eventById.set(String(ev.id), ev);
    if (ev.venueId) {
      const st = ensure(ev.venueId);
      if (st) st.events.push(ev);
    }
  });

  Object.values(db.dailyPlans || {}).forEach(p => {
    if (!p || !p.venue_id) return;
    const st = ensure(p.venue_id);
    if (st) st.plans.push(p);
  });

  const advisor = isAdvisor();
  const myUid = currentUser?.id || '';

  (db.competitionNotes || []).forEach(n => {
    if (!n || String(n.category_tag || '') !== '会場・音響') return;
    if (n.visibility === 'advisor_only' && !advisor) return;
    const ev = eventById.get(String(n.event_id || ''));
    if (!ev || !ev.venueId) return;
    const st = ensure(ev.venueId);
    if (!st) return;
    const key = `note:${n.id}`;
    if (st._seenRecKeys.has(key)) return;
    st._seenRecKeys.add(key);
    st.venueRecords.push({
      source: 'note',
      id: n.id,
      eventId: ev.id,
      eventName: ev.name || '',
      eventDate: ev.date || '',
      sortKey: String(n.created_at || ev.date || ''),
      body: String(n.body || '').trim(),
      authorName: typeof resolveMemberDisplayName === 'function'
        ? resolveMemberDisplayName(n.author_id, n.author_name || '')
        : (n.author_name || ''),
      isAdvisorOnly: n.visibility === 'advisor_only',
      tag: n.category_tag || '会場・音響'
    });
  });

  const linkedMemoEvMap = new Map();
  (db.postEventLinks || []).forEach(l => {
    if (!l || !l.memo_id || !l.event_id) return;
    const ev = eventById.get(String(l.event_id));
    if (!ev || !ev.venueId) return;
    const mid = String(l.memo_id);
    if (!linkedMemoEvMap.has(mid)) linkedMemoEvMap.set(mid, ev);
  });

  (db.memos || []).forEach(m => {
    if (!m) return;
    const visibleToMe = (m.scope !== 'advisor_only' || advisor) && (m.scope !== 'personal' || m.author_id === myUid);
    if (m.venue_id && visibleToMe) {
      const st = ensure(m.venue_id);
      if (st) st.memos.push(m);
    }
    if (String(m.event_tag || '') === '会場・音響' && m.scope !== 'personal' && (m.scope !== 'advisor_only' || advisor)) {
      const directEv = m.event_id ? eventById.get(String(m.event_id)) : null;
      const ev = (directEv && directEv.venueId) ? directEv : (linkedMemoEvMap.get(String(m.id)) || null);
      if (ev && ev.venueId) {
        const st = ensure(ev.venueId);
        const key = `memo:${m.id}`;
        if (st && !st._seenRecKeys.has(key)) {
          st._seenRecKeys.add(key);
          st.venueRecords.push({
            source: 'memo',
            id: m.id,
            eventId: ev.id,
            eventName: ev.name || '',
            eventDate: ev.date || m.practice_date || '',
            sortKey: String(m.created_at || m.practice_date || ev.date || ''),
            body: String(m.summary || m.raw_text || '').trim(),
            authorName: typeof displayMemoAuthor === 'function' ? displayMemoAuthor(m) : (m.author_name || ''),
            isAdvisorOnly: m.scope === 'advisor_only',
            tag: m.event_tag || '会場・音響'
          });
        }
      }
    }
  });

  statsByVenue.forEach(st => {
    st.events.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    st.plans.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    st.memos.sort((a, b) => String(b.created_at || b.practice_date || '').localeCompare(String(a.created_at || a.practice_date || '')));
    st.venueRecords.sort((a, b) => String(b.sortKey || '').localeCompare(String(a.sortKey || '')));
    delete st._seenRecKeys;
  });

  return statsByVenue;
}

function purgeDeletedVenueReferences(venueId) {
  const sVid = String(venueId || '');
  if (!sVid) return;
  (db.events || []).forEach(ev => { if (ev && String(ev.venueId || '') === sVid) ev.venueId = ''; });
  (db.memos || []).forEach(m => { if (m && String(m.venue_id || '') === sVid) m.venue_id = null; });
  Object.values(db.dailyPlans || {}).forEach(p => { if (p && String(p.venue_id || '') === sVid) p.venue_id = null; });
  if (String(ui.selectedVenueId || '') === sVid) ui.selectedVenueId = '';
  if (String(ui.recVenueId || '') === sVid) ui.recVenueId = '';
  if (ui.planDraft && String(ui.planDraft.venue_id || '') === sVid) ui.planDraft.venue_id = '';
  if (ui.evDraft && String(ui.evDraft.venueId || '') === sVid) ui.evDraft.venueId = '';
}

function getVenueLinkedStats(venueId, prebuiltMap = null) {
  const vid = String(venueId || '');
  if (!vid) return { events: [], plans: [], memos: [], venueRecords: [] };
  const map = prebuiltMap || buildAllVenueLinkedStatsMap();
  return map.get(vid) || { events: [], plans: [], memos: [], venueRecords: [] };
}

function renderVenueCardsGridHTML(filtered, selected, all, canEdit, statsMap) {
  if (!filtered.length) {
    return `
      <div class="p-8 rounded-3xl bg-white border border-slate-200 text-center space-y-1.5">
        <p class="text-xs font-extrabold text-slate-600">${all.length ? '条件に一致する会場はありません' : 'まだ会場が登録されていません'}</p>
        ${(!all.length && canEdit) ? '<p class="text-[11px] text-slate-500">右上の「＋ 会場を登録」からよく使う練習場所や本番ホールを追加できます</p>' : ''}
      </div>
    `;
  }

  const preparedRows = filtered.map((v, rowIdx) => {
    const meta = venueTypeMeta(v.venue_type);
    const stats = getVenueLinkedStats(v.id, statsMap);
    const active = Boolean(selected && selected.id === v.id);
    const accessText = v.access_info || v.address || '';
    const countItems = [
      stats.events.length ? `🎤 本番 ${stats.events.length}` : '',
      stats.venueRecords.length ? `🏛️ 音響 ${stats.venueRecords.length}` : '',
      stats.plans.length ? `📅 練習 ${stats.plans.length}` : '',
      stats.memos.length ? `💭 ${stats.memos.length}` : ''
    ].filter(Boolean);
    const mapHref = safeHttpUrl(v.map_url);
    const bookHref = safeHttpUrl(v.booking_url);
    return { v, rowIdx, meta, active, accessText, countItems, mapHref, bookHref };
  });

  return `
    <!-- PC / タブレット向けテーブル -->
    <div class="hidden md:block bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
      <table class="w-full text-left border-collapse">
        <thead>
          <tr class="bg-slate-50 border-b border-slate-200 text-[11px] font-extrabold text-slate-600">
            <th class="px-3 py-2.5">会場名</th>
            <th class="px-2.5 py-2.5 whitespace-nowrap">区分</th>
            <th class="px-2.5 py-2.5 whitespace-nowrap text-right">定員</th>
            <th class="px-2.5 py-2.5">ピアノ</th>
            <th class="px-2.5 py-2.5">アクセス・所在地</th>
            <th class="px-2.5 py-2.5 whitespace-nowrap">記録</th>
            <th class="px-2.5 py-2.5 whitespace-nowrap text-right">リンク</th>
            <th class="w-6 py-2.5 pr-3"></th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100 text-xs">
          ${preparedRows.map(({ v, rowIdx, meta, active, accessText, countItems, mapHref, bookHref }) => `
            <tr data-ven-select="${esc(v.id)}" role="button" tabindex="0"
              class="ven-card cursor-pointer transition hover:bg-indigo-50/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500 ${active ? 'bg-indigo-50/70' : (rowIdx % 2 === 1 ? 'bg-slate-50/40' : 'bg-white')}">
              <td class="px-3 py-2.5 align-middle font-extrabold text-slate-900 leading-snug break-words">${esc(v.name)}</td>
              <td class="px-2.5 py-2.5 align-middle whitespace-nowrap">
                <span class="inline-block px-2 py-0.5 rounded-md border text-[10px] font-extrabold whitespace-nowrap ${meta.cls}">${meta.icon} ${esc(meta.label)}</span>
              </td>
              <td class="px-2.5 py-2.5 align-middle text-[11px] font-bold text-slate-600 whitespace-nowrap text-right tabular-nums">${v.capacity ? `${esc(String(v.capacity))}名` : '<span class="text-slate-300">—</span>'}</td>
              <td class="px-2.5 py-2.5 align-middle text-[11px] text-slate-700 max-w-[180px] truncate" title="${esc(v.piano_info || '')}">${v.piano_info ? esc(v.piano_info) : '<span class="text-slate-300">—</span>'}</td>
              <td class="px-2.5 py-2.5 align-middle text-[11px] text-slate-600 max-w-[220px] truncate" title="${esc(accessText)}">${accessText ? esc(accessText) : '<span class="text-slate-300">—</span>'}</td>
              <td class="px-2.5 py-2.5 align-middle whitespace-nowrap text-[10px] font-bold text-slate-500">${countItems.length ? countItems.map(c => `<span class="inline-block mr-1.5">${esc(c)}</span>`).join('') : '<span class="text-slate-300">—</span>'}</td>
              <td class="px-2.5 py-2.5 align-middle whitespace-nowrap text-right text-[10px] font-extrabold">
                ${(bookHref || mapHref) ? `
                  <div class="inline-flex items-center gap-1.5">
                    ${bookHref ? `<a href="${esc(bookHref)}" target="_blank" rel="noopener noreferrer" class="ven-card-ext-link px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 whitespace-nowrap">📅 予約 ↗</a>` : ''}
                    ${mapHref ? `<a href="${esc(mapHref)}" target="_blank" rel="noopener noreferrer" class="ven-card-ext-link px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 whitespace-nowrap">📍 地図 ↗</a>` : ''}
                  </div>
                ` : '<span class="text-slate-300">—</span>'}
              </td>
              <td class="w-6 py-2.5 pr-3 align-middle text-right text-xs font-extrabold whitespace-nowrap ${active ? 'text-indigo-700' : 'text-slate-400'}">${active ? '表示中' : '›'}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>

    <!-- モバイル向け罫線テーブル行 -->
    <div class="md:hidden bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div class="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold text-slate-600">
        <span>会場名 / 区分・アクセス</span>
        <span>定員</span>
      </div>
      <div class="divide-y divide-slate-100">
        ${preparedRows.map(({ v, rowIdx, meta, active, accessText, countItems, mapHref, bookHref }) => `
          <div data-ven-select="${esc(v.id)}" role="button" tabindex="0"
            class="ven-card cursor-pointer px-3 py-2.5 transition hover:bg-indigo-50/50 active:bg-indigo-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500 ${active ? 'bg-indigo-50/70 border-l-4 border-l-indigo-500' : (rowIdx % 2 === 1 ? 'bg-slate-50/40' : 'bg-white')} space-y-1">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0 flex-1 flex items-center gap-1.5 flex-wrap">
                <span class="text-xs font-extrabold text-slate-900 leading-snug break-words">${esc(v.name)}</span>
                <span class="px-1.5 py-0.5 rounded border text-[10px] font-extrabold whitespace-nowrap ${meta.cls}">${meta.icon} ${esc(meta.label)}</span>
              </div>
              <div class="flex items-center gap-1 shrink-0">
                ${v.capacity ? `<span class="text-[11px] font-bold text-slate-500 whitespace-nowrap tabular-nums">${esc(String(v.capacity))}名</span>` : ''}
                <span class="text-xs font-extrabold ${active ? 'text-indigo-700' : 'text-slate-400'}">${active ? '表示中' : '›'}</span>
              </div>
            </div>
            ${(v.piano_info || accessText) ? `
              <div class="text-[11px] text-slate-600 space-y-0.5">
                ${v.piano_info ? `<p class="truncate">🎹 ${esc(v.piano_info)}</p>` : ''}
                ${accessText ? `<p class="truncate">${esc(accessText)}</p>` : ''}
              </div>
            ` : ''}
            ${(countItems.length || bookHref || mapHref) ? `
              <div class="flex items-center justify-between gap-2 flex-wrap pt-0.5 text-[10px] font-bold text-slate-500">
                <div class="flex items-center gap-1.5 flex-wrap">
                  ${countItems.map(c => `<span>${esc(c)}</span>`).join('')}
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  ${bookHref ? `<a href="${esc(bookHref)}" target="_blank" rel="noopener noreferrer" class="ven-card-ext-link inline-flex items-center px-2.5 py-1.5 min-h-[36px] text-amber-800 hover:underline font-extrabold">📅 予約 ↗</a>` : ''}
                  ${mapHref ? `<a href="${esc(mapHref)}" target="_blank" rel="noopener noreferrer" class="ven-card-ext-link inline-flex items-center px-2.5 py-1.5 min-h-[36px] text-indigo-600 hover:underline font-extrabold">📍 地図 ↗</a>` : ''}
                </div>
              </div>
            ` : ''}
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

function openVenueFormModal(existing = null, onSaved = null, modalOpts = {}) {
  if (!canManageVenues()) {
    showToast('会場の登録・編集権限がありません', 'warn');
    return;
  }
  const v = existing || {};
  const isEdit = Boolean(v.id);
  const vType = ['event', 'practice', 'both'].includes(v.venue_type) ? v.venue_type : 'both';

  openModal(`
    <div class="space-y-3">
      <div class="flex items-center justify-between gap-2">
        <h3 class="text-sm font-extrabold text-slate-900">${isEdit ? '✏️ 会場情報を編集' : '📍 新しい会場を登録'}</h3>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold">×</button>
      </div>
      <form id="venue-form" class="space-y-2.5 pr-0.5">
        <div>
          <label for="ven-name" class="block text-[11px] font-extrabold text-slate-700 mb-1">会場名 *</label>
          <input id="ven-name" type="text" required maxlength="80" value="${esc(v.name || '')}" placeholder="例：〇〇市民文化会館 大ホール / 〇〇公民館 音楽室"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div class="grid grid-cols-2 gap-2">
          <div>
            <label for="ven-type" class="block text-[11px] font-extrabold text-slate-700 mb-1">利用区分</label>
            <select id="ven-type" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
              <option value="both" ${vType === 'both' ? 'selected' : ''}>🏛️ 本番・練習 両方</option>
              <option value="event" ${vType === 'event' ? 'selected' : ''}>🎤 本番会場</option>
              <option value="practice" ${vType === 'practice' ? 'selected' : ''}>🏫 練習会場</option>
            </select>
          </div>
          <div>
            <label for="ven-cap" class="block text-[11px] font-extrabold text-slate-700 mb-1">収容人数（目安・任意）</label>
            <input id="ven-cap" type="number" min="1" max="99999" inputmode="numeric" value="${v.capacity != null ? esc(String(v.capacity)) : ''}" placeholder="例：500"
              class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          </div>
        </div>

        <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
          <p class="text-[10px] font-extrabold text-slate-600">🗺️ 所在地・アクセス</p>
          <input id="ven-addr" type="text" maxlength="160" value="${esc(v.address || '')}" placeholder="住所（例：〇〇県〇〇市…）"
            class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs">
          <textarea id="ven-access" rows="2" placeholder="最寄駅・バス・集合場所・搬入口の案内など"
            class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs">${esc(v.access_info || '')}</textarea>
          <div class="space-y-1">
            <label for="ven-map-url" class="block text-[10px] font-extrabold text-indigo-800">📍 GoogleマップURL（任意・一覧/詳細からワンタップで開けます）</label>
            <input id="ven-map-url" type="url" value="${esc(v.map_url || '')}" placeholder="Googleマップの共有URLを貼り付け（https://maps.app.goo.gl/... など）"
              class="w-full px-3 py-2 rounded-xl bg-white border border-indigo-200 text-xs">
          </div>
        </div>

        <div class="p-3 rounded-2xl bg-indigo-50/50 border border-indigo-200 space-y-2">
          <p class="text-[10px] font-extrabold text-indigo-900">🎹 設備・ピアノ・響き</p>
          <input id="ven-piano" type="text" maxlength="160" value="${esc(v.piano_info || '')}" placeholder="ピアノ（例：スタインウェイ フルコン / アップライト / 調律要申請）"
            class="w-full px-3 py-2 rounded-xl bg-white border border-indigo-200 text-xs">
          <textarea id="ven-acoustics" rows="2" placeholder="響き・音響の傾向（例：残響長め、客席後ろまでよく飛ぶ、反響板あり等）"
            class="w-full px-3 py-2 rounded-xl bg-white border border-indigo-200 text-xs">${esc(v.acoustics_note || '')}</textarea>
          <textarea id="ven-equip" rows="2" placeholder="その他設備（控室・更衣室・譜面台・ひな壇・Wi-Fi・駐車場など）"
            class="w-full px-3 py-2 rounded-xl bg-white border border-indigo-200 text-xs">${esc(v.equipment_note || '')}</textarea>
        </div>

        <div class="p-3 rounded-2xl bg-amber-50/60 border border-amber-200 space-y-2">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <p class="text-[10px] font-extrabold text-amber-950">📅 予約・空き状況リンク</p>
            <button type="button" id="ven-fill-yokohama-url-btn"
              class="px-2 py-0.5 rounded-lg bg-white hover:bg-amber-100 border border-amber-300 text-amber-900 text-[10px] font-extrabold">
              ＋ 横浜市施設予約URLをセット
            </button>
          </div>
          <input id="ven-booking-url" type="url" value="${esc(v.booking_url || '')}" placeholder="空き状況・予約サイト URL（https://www.shisetsu.city.yokohama.lg.jp/user/ 等）"
            class="w-full px-3 py-2 rounded-xl bg-white border border-amber-200 text-xs">
          <textarea id="ven-booking" rows="2" placeholder="予約開始時期・抽選方法・窓口・利用料目安・キャンセル規定など"
            class="w-full px-3 py-2 rounded-xl bg-white border border-amber-200 text-xs">${esc(v.booking_info || '')}</textarea>
        </div>

        <div>
          <label for="ven-memo" class="block text-[11px] font-extrabold text-slate-700 mb-1">📝 注意事項・自由メモ</label>
          <textarea id="ven-memo" rows="2" placeholder="飲食ルール・ゴミ持ち帰り・鍵の返却方法など"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">${esc(v.memo || '')}</textarea>
        </div>

        <div class="sticky bottom-0 z-20 -mx-4 px-4 sm:-mx-6 sm:px-6 bg-white border-t border-slate-200 flex gap-2 pt-2.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <button type="button" data-close-modal="1" class="flex-1 min-h-[44px] py-2.5 rounded-2xl bg-slate-100 text-slate-700 text-xs font-extrabold">キャンセル</button>
          <button type="submit" id="ven-save-btn" class="flex-1 min-h-[44px] py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">${isEdit ? '更新する' : '登録する'}</button>
        </div>
      </form>
    </div>
  `, null, { mobileFull: true, pushStack: modalOpts.pushStack });

  document.getElementById('ven-fill-yokohama-url-btn')?.addEventListener('click', () => {
    const urlIn = document.getElementById('ven-booking-url');
    const infoIn = document.getElementById('ven-booking');
    if (urlIn) urlIn.value = YOKOHAMA_FACILITY_BOOKING_URL;
    if (infoIn && !infoIn.value.trim()) infoIn.value = YOKOHAMA_FACILITY_BOOKING_NOTE;
    showToast('📅 横浜市市民利用施設予約システムのURLをセットしました', 'info');
  });

  let _venFormSaving = false;
  document.getElementById('venue-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    if (!sb || _venFormSaving) { if (!sb) showToast('データベース未接続です', 'error'); return; }
    const name = document.getElementById('ven-name')?.value.trim() || '';
    if (!name) { showToast('会場名を入力してください', 'warn'); return; }
    const mapUrl = document.getElementById('ven-map-url')?.value.trim() || '';
    const bookingUrl = document.getElementById('ven-booking-url')?.value.trim() || '';
    if (mapUrl && !/^https?:\/\//i.test(mapUrl)) { showToast('地図URLは https:// から入力してください', 'warn'); return; }
    if (bookingUrl && !/^https?:\/\//i.test(bookingUrl)) { showToast('予約URLは https:// から入力してください', 'warn'); return; }

    const rawCap = document.getElementById('ven-cap')?.value.trim() || '';
    const capNum = rawCap ? parseInt(rawCap, 10) : null;
    const nowIso = new Date().toISOString();
    const row = {
      id: isEdit ? v.id : genId('ven'),
      name,
      venue_type: document.getElementById('ven-type')?.value || 'both',
      address: document.getElementById('ven-addr')?.value.trim() || '',
      access_info: document.getElementById('ven-access')?.value.trim() || '',
      map_url: mapUrl,
      capacity: Number.isFinite(capNum) && capNum > 0 ? capNum : null,
      piano_info: document.getElementById('ven-piano')?.value.trim() || '',
      acoustics_note: document.getElementById('ven-acoustics')?.value.trim() || '',
      equipment_note: document.getElementById('ven-equip')?.value.trim() || '',
      booking_info: document.getElementById('ven-booking')?.value.trim() || '',
      booking_url: bookingUrl,
      memo: document.getElementById('ven-memo')?.value.trim() || '',
      updated_by: currentUser?.id || null,
      updated_at: nowIso
    };
    if (!isEdit) row.created_by = currentUser?.id || null;

    _venFormSaving = true;
    const btn = document.getElementById('ven-save-btn');
    if (btn) { btn.disabled = true; btn.textContent = '保存中…'; }
    try {
      if (typeof markLocalWrite === 'function') markLocalWrite();
      const { data, error } = isEdit
        ? await sb.from('venues').update(row).eq('id', row.id).select().single()
        : await sb.from('venues').insert(row).select().single();
      if (error) { showToast(`保存失敗: ${error.message}`, 'error'); return; }
      const saved = data || row;
      db.venues = upsertByIdInArray(db.venues || [], saved, 'id', false)
        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ja'));
      closeModal(true);
      if (typeof onSaved === 'function') {
        onSaved(saved);
      } else {
        ui.selectedVenueId = saved.id;
        renderView();
      }
      showToast(isEdit ? '📍 会場情報を更新しました' : '📍 新しい会場を登録しました', 'success');
    } catch (err) {
      showToast(`保存エラー: ${err?.message || err}`, 'error');
    } finally {
      _venFormSaving = false;
      if (btn) { btn.disabled = false; btn.textContent = isEdit ? '更新する' : '登録する'; }
    }
  });
}

function renderVenueDetailHTML(v) {
  if (!v) return '';
  const meta = venueTypeMeta(v.venue_type);
  const { events, plans, memos, venueRecords } = getVenueLinkedStats(v.id);
  const canEdit = canManageVenues();
  const songsMap = new Map((db.songs || []).map(s => [s.id, s.title || '']));

  return `
    <section class="bg-white rounded-3xl border border-indigo-200 p-4 md:p-5 space-y-3.5 shadow-sm">
      <div class="flex items-start justify-between gap-2 flex-wrap">
        <div class="min-w-0 space-y-1">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="px-2 py-0.5 rounded-lg border text-[10px] font-extrabold ${meta.cls}">${meta.icon} ${esc(meta.label)}</span>
            ${v.capacity ? `<span class="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-extrabold">👥 定員目安 ${esc(String(v.capacity))}名</span>` : ''}
          </div>
          <h3 class="text-base font-extrabold text-slate-900 break-words">📍 ${esc(v.name)}</h3>
        </div>
        <div class="flex items-center justify-between gap-2 w-full sm:w-auto flex-wrap">
          <div class="flex items-center gap-2 flex-wrap">
            <button type="button" data-ven-post="${esc(v.id)}" class="ven-post-btn min-h-[44px] px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">✏️ この会場をつぶやく</button>
            ${canEdit ? `
              <button type="button" data-ven-edit="${esc(v.id)}" class="ven-edit-btn min-h-[44px] px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-xs font-extrabold">✏️ 編集</button>
            ` : ''}
            <button type="button" id="ven-close-detail" class="min-h-[44px] px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-extrabold">閉じる</button>
          </div>
          ${canEdit ? `
            <button type="button" data-ven-del="${esc(v.id)}" class="ven-del-btn ml-auto min-h-[44px] px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-extrabold">🗑️ 削除</button>
          ` : ''}
        </div>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        <!-- 所在地・アクセス -->
        <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
          <p class="text-[11px] font-extrabold text-slate-800">🗺️ 所在地・アクセス</p>
          ${v.address ? `<p class="text-xs font-bold text-slate-800 break-words">${esc(v.address)}</p>` : ''}
          ${v.access_info ? `<p class="text-[11px] text-slate-700 whitespace-pre-wrap break-words leading-relaxed">${esc(v.access_info)}</p>` : ''}
          ${safeHttpUrl(v.map_url) ? `<a href="${esc(safeHttpUrl(v.map_url))}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10px] font-extrabold">📍 Googleマップを開く ↗</a>` : ''}
          ${(!v.address && !v.access_info && !v.map_url) ? '<p class="text-[11px] text-slate-500">未登録</p>' : ''}
        </div>

        <!-- 設備・ピアノ・響き -->
        <div class="p-3 rounded-2xl bg-indigo-50/40 border border-indigo-200/80 space-y-1.5">
          <p class="text-[11px] font-extrabold text-indigo-950">🎹 設備・ピアノ・響き</p>
          ${v.piano_info ? `<p class="text-xs font-bold text-slate-800 break-words">🎹 ${esc(v.piano_info)}</p>` : ''}
          ${v.acoustics_note ? `<p class="text-[11px] text-slate-700 whitespace-pre-wrap break-words leading-relaxed"><span class="font-extrabold text-indigo-800">音響：</span>${esc(v.acoustics_note)}</p>` : ''}
          ${v.equipment_note ? `<p class="text-[11px] text-slate-700 whitespace-pre-wrap break-words leading-relaxed"><span class="font-extrabold text-indigo-800">設備：</span>${esc(v.equipment_note)}</p>` : ''}
          ${(!v.piano_info && !v.acoustics_note && !v.equipment_note) ? '<p class="text-[11px] text-slate-500">未登録</p>' : ''}
        </div>

        <!-- 予約・申請情報 -->
        <div class="p-3 rounded-2xl bg-amber-50/50 border border-amber-200/80 space-y-1.5">
          <p class="text-[11px] font-extrabold text-amber-950">📅 予約・空き状況・申請情報</p>
          ${safeHttpUrl(v.booking_url) ? `<a href="${esc(safeHttpUrl(v.booking_url))}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-navy-950 text-[11px] font-extrabold shadow-sm">📅 空き状況・施設予約ページを開く ↗</a>` : ''}
          ${v.booking_info ? `<p class="text-[11px] text-slate-700 whitespace-pre-wrap break-words leading-relaxed">${esc(v.booking_info)}</p>` : ''}
          ${(!v.booking_info && !v.booking_url) ? '<p class="text-[11px] text-slate-500">未登録</p>' : ''}
        </div>

        <!-- 注意事項・メモ -->
        <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
          <p class="text-[11px] font-extrabold text-slate-800">📝 注意事項・メモ</p>
          ${v.memo ? `<p class="text-[11px] text-slate-700 whitespace-pre-wrap break-words leading-relaxed">${esc(v.memo)}</p>` : '<p class="text-[11px] text-slate-400">未登録</p>'}
        </div>
      </div>

      <!-- 紐づく本番・会場音響記録・練習計画・つぶやき -->
      <div class="space-y-3 pt-2 border-t border-slate-100">
        <div class="space-y-1.5">
          <p class="text-[11px] font-extrabold text-slate-700">🎤 この会場の本番・大会（${events.length}件）</p>
          ${events.length ? `
            <div class="space-y-1.5">
              ${events.map(ev => {
                const resText = getEventResultSummaryForVenue(ev);
                return `
                  <button type="button" data-ven-jump-ev="${esc(ev.id)}" class="ven-jump-ev-btn w-full px-3 py-2 rounded-2xl bg-amber-50/70 hover:bg-amber-100 border border-amber-200 text-left flex items-center justify-between gap-2 transition">
                    <div class="min-w-0 flex items-center gap-1.5 flex-wrap">
                      <span class="px-1.5 py-0.5 rounded bg-white border border-amber-200 text-[10px] font-extrabold text-amber-900 shrink-0">${esc(formatShortDate(ev.date))}</span>
                      <span class="text-xs font-extrabold text-amber-950 break-words">${esc(ev.name)}</span>
                      ${resText ? `<span class="px-1.5 py-0.5 rounded bg-amber-200/80 text-amber-950 text-[10px] font-extrabold">🏆 ${esc(resText)}</span>` : ''}
                    </div>
                    <span class="text-[10px] font-extrabold text-amber-800 shrink-0">詳細 ›</span>
                  </button>
                `;
              }).join('')}
            </div>
          ` : '<p class="text-[11px] text-slate-500">紐づく本番はまだありません</p>'}
        </div>

        <div class="space-y-1.5">
          <p class="text-[11px] font-extrabold text-slate-700">🏛️ 会場・音響に関する大会記録（${venueRecords.length}件）</p>
          ${venueRecords.length ? `
            <div class="space-y-1.5">
              ${venueRecords.slice(0, 15).map(rec => `
                <div class="p-2.5 rounded-2xl bg-violet-50/50 border border-violet-200/80 space-y-1">
                  <div class="flex items-center justify-between gap-2 flex-wrap text-[10px]">
                    <div class="flex items-center gap-1 flex-wrap font-extrabold">
                      <button type="button" data-ven-jump-ev="${esc(rec.eventId)}" class="ven-jump-ev-btn px-1.5 py-0.5 rounded bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900">🎤 ${esc(formatShortDate(rec.eventDate))} ${esc(rec.eventName)} ›</button>
                      <span class="px-1.5 py-0.5 rounded ${rec.source === 'note' ? 'bg-violet-100 text-violet-900' : 'bg-indigo-50 text-indigo-800'}">${rec.source === 'note' ? '大会記録' : 'つぶやき由来'}</span>
                      <span class="px-1.5 py-0.5 rounded bg-white border border-violet-200 text-violet-800">🏷️ ${esc(rec.tag)}</span>
                      ${rec.isAdvisorOnly ? '<span class="px-1.5 py-0.5 rounded bg-amber-700 text-white">🔒 顧問のみ</span>' : ''}
                    </div>
                    <span class="text-slate-500">${esc(rec.authorName)}</span>
                  </div>
                  <p class="text-xs text-slate-800 whitespace-pre-wrap break-words leading-relaxed">${esc(rec.body)}</p>
                </div>
              `).join('')}
            </div>
          ` : '<p class="text-[11px] text-slate-500">この会場に紐づく「会場・音響」タグの大会記録はまだありません</p>'}
        </div>

        <div class="space-y-1.5">
          <p class="text-[11px] font-extrabold text-slate-700">📅 この会場の練習計画（${plans.length}件）</p>
          ${plans.length ? `
            <div class="flex flex-wrap gap-1.5">
              ${plans.slice(0, 10).map(p => `
                <button type="button" data-ven-jump-date="${esc(String(p.date).slice(0, 10))}" class="ven-jump-date-btn px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-950 text-[11px] font-extrabold transition">
                  ${esc(formatShortDate(p.date))}${p.goal ? `：${esc(p.goal.slice(0, 22))}` : ''} ›
                </button>
              `).join('')}
            </div>
          ` : '<p class="text-[11px] text-slate-500">紐づく練習計画はまだありません</p>'}
        </div>

        <div class="space-y-1.5">
          <p class="text-[11px] font-extrabold text-slate-700">💭 この会場に関するつぶやき（${memos.length}件）</p>
          ${memos.length ? `
            <div class="space-y-1.5">
              ${memos.slice(0, 15).map(m => {
                const st = m.song_id ? (songsMap.get(m.song_id) || '') : '';
                return `
                  <div class="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                    <div class="flex items-center justify-between gap-2 text-[10px]">
                      <div class="flex items-center gap-1 flex-wrap font-extrabold">
                        <span class="text-slate-600">${esc(formatShortDate(m.practice_date))}</span>
                        ${st ? `<span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800">🎼 ${esc(st)}</span>` : ''}
                        ${m.scope === 'advisor_only' ? '<span class="px-1.5 py-0.5 rounded bg-amber-700 text-white">🔒 顧問のみ</span>' : ''}
                      </div>
                      <span class="text-slate-400">${esc(typeof displayMemoAuthor === 'function' ? displayMemoAuthor(m) : (m.author_name || ''))}</span>
                    </div>
                    <p class="text-xs text-slate-800 whitespace-pre-wrap break-words leading-relaxed">${esc(m.summary || m.raw_text)}</p>
                  </div>
                `;
              }).join('')}
            </div>
          ` : '<p class="text-[11px] text-slate-500">この会場に紐づくつぶやきはまだありません</p>'}
        </div>
      </div>
    </section>
  `;
}

function openVenueDetailSheetModal(v) {
  if (!v) return;
  openModal(`
    <div class="space-y-2" id="ven-detail-modal-body">
      <div class="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
        <span class="text-sm font-extrabold text-slate-900 truncate">📍 ${esc(v.name)}</span>
        <button type="button" data-close-modal="1" aria-label="閉じる" class="w-11 h-11 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-extrabold flex items-center justify-center shrink-0">×</button>
      </div>
      ${renderVenueDetailHTML(v)}
    </div>
  `, body => {
    body.querySelector('#ven-close-detail')?.addEventListener('click', () => closeModal(true, { skipStack: true }));
    body.querySelectorAll('.ven-edit-btn').forEach(b => b.addEventListener('click', () => {
      const target = getVenueById(b.dataset.venEdit);
      if (target) openVenueFormModal(target, null, { pushStack: () => openVenueDetailSheetModal(getVenueById(target.id) || target) });
    }));
    body.querySelectorAll('.ven-del-btn').forEach(b => b.addEventListener('click', async () => {
      if (!sb || !canManageVenues()) return;
      const vid = b.dataset.venDel;
      const linked = getVenueLinkedStats(vid);
      const venObj = getVenueById(vid);
      const totalLinked = linked.events.length + linked.plans.length + linked.memos.length;
      const parts = [];
      if (linked.events.length) parts.push(`本番 ${linked.events.length}件`);
      if (linked.plans.length) parts.push(`練習計画 ${linked.plans.length}件`);
      if (linked.memos.length) parts.push(`つぶやき ${linked.memos.length}件`);
      const msg = totalLinked > 0
        ? `会場「${venObj?.name || ''}」には ${parts.join('・')} が紐づいています。\n\n削除すると紐づけのみ解除され、本番・練習計画・つぶやき本体は残ります。削除しますか？`
        : `会場「${venObj?.name || ''}」を削除しますか？`;
      const ok = await openConfirmDialog({ title: '🗑️ 会場の削除', message: msg, confirmLabel: '削除する', tone: 'danger' });
      if (!ok) return;
      b.disabled = true;
      try {
        if (typeof markLocalWrite === 'function') markLocalWrite();
        const delRes = await sb.from('venues').delete().eq('id', vid).select('id');
        if (delRes.error) { showToast(`削除失敗: ${delRes.error.message}`, 'error'); b.disabled = false; return; }
        assertAffectedRows(delRes, 1, '会場が見つからないか、削除権限がありません');
        db.venues = (db.venues || []).filter(x => x.id !== vid);
        purgeDeletedVenueReferences(vid);
        closeModal(true, { skipStack: true });
        renderView();
        showToast('🗑️ 会場を削除しました（関連データの紐づけを解除）', 'info');
      } catch (err) {
        b.disabled = false;
        showToast(`削除エラー: ${err?.message || err}`, 'error');
      }
    }));
    body.querySelectorAll('.ven-post-btn').forEach(b => b.addEventListener('click', () => {
      ui.recVenueId = b.dataset.venPost || '';
      closeModal(true, { skipStack: true });
      ui.tab = 'record';
      renderView();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }));
    body.querySelectorAll('.ven-jump-ev-btn').forEach(b => b.addEventListener('click', () => {
      ui.selectedEventId = b.dataset.venJumpEv || '';
      closeModal(true, { skipStack: true });
      ui.tab = 'events';
      renderView();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }));
    body.querySelectorAll('.ven-jump-date-btn').forEach(b => b.addEventListener('click', () => {
      ui.diaryDate = b.dataset.venJumpDate || getTodayISO();
      ui.diarySubTab = 'diary';
      closeModal(true, { skipStack: true });
      ui.tab = 'diary';
      renderView();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }));
  }, {
    wide: true,
    mobileFull: true,
    dirtyGuard: false,
    onClose: () => {
      ui.selectedVenueId = '';
    }
  });
}

window.ChoirViews.venues = {
  title: '📍 会場データベース',
  render() {
    const all = getVenuesList();
    const q = String(ui.venueSearch || '').trim().toLowerCase();
    const tf = String(ui.venueTypeFilter || '');
    const filtered = all.filter(v => {
      if (tf === 'event' && v.venue_type !== 'event' && v.venue_type !== 'both') return false;
      if (tf === 'practice' && v.venue_type !== 'practice' && v.venue_type !== 'both') return false;
      if (tf === 'both' && v.venue_type !== 'both') return false;
      if (q) {
        const hay = `${v.name || ''} ${v.address || ''} ${v.access_info || ''} ${v.piano_info || ''} ${v.acoustics_note || ''} ${v.equipment_note || ''} ${v.booking_info || ''} ${v.memo || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const selected = ui.selectedVenueId ? getVenueById(ui.selectedVenueId) : null;
    const canEdit = canManageVenues();

    return `
      <div class="space-y-3 animate-fade pb-6">
        <section class="bg-white rounded-3xl border border-slate-200 p-4 space-y-2.5 shadow-sm">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-2">
              <h2 class="text-sm font-extrabold text-slate-900">📍 会場データベース</h2>
              <span class="text-xs font-bold text-slate-500">${all.length}件</span>
            </div>
            <div class="flex items-center gap-1.5 flex-wrap">
              <a href="${esc(YOKOHAMA_FACILITY_BOOKING_URL)}" target="_blank" rel="noopener noreferrer"
                class="px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 text-[11px] font-extrabold transition shrink-0">
                📅 横浜市施設予約（空き照会）↗
              </a>
              ${canEdit ? `<button type="button" id="ven-add-btn" class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm shrink-0">＋ 会場を登録</button>` : ''}
            </div>
          </div>
          <div class="flex items-center gap-2 flex-wrap">
            <input id="ven-search-in" type="text" value="${esc(ui.venueSearch || '')}" placeholder="🔍 会場名・最寄駅・ピアノ・設備で検索..."
              class="flex-1 min-w-[180px] px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500">
          </div>
          <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            ${[
              { id: '', label: `すべて (${all.length})` },
              { id: 'event', label: '🎤 本番会場' },
              { id: 'practice', label: '🏫 練習会場' },
              { id: 'both', label: '🏛️ 両方' }
            ].map(ch => `
              <button type="button" data-ven-type="${ch.id}"
                class="ven-type-chip shrink-0 px-3 py-1 rounded-full text-[11px] font-extrabold border transition ${tf === ch.id ? 'bg-navy-900 text-white border-navy-900' : 'bg-white hover:bg-slate-50 text-slate-600 border-slate-200'}">
                ${esc(ch.label)}
              </button>
            `).join('')}
          </div>
        </section>

        <div id="ven-cards-list-wrap">
          ${renderVenueCardsGridHTML(filtered, selected, all, canEdit, buildAllVenueLinkedStatsMap())}
        </div>
      </div>

      <div id="ven-detail-sheet-wrap"></div>
    `;
  },

  bind() {
    document.getElementById('ven-add-btn')?.addEventListener('click', () => openVenueFormModal(null));

    const bindVenueDetailSheetActions = () => {
      const sheetWrap = document.getElementById('ven-detail-sheet-wrap');
      if (!sheetWrap) return;

      const closeSheet = () => {
        ui.selectedVenueId = '';
        sheetWrap.innerHTML = '';
        updateVenueListOnly();
      };

      sheetWrap.querySelector('#ven-close-detail')?.addEventListener('click', closeSheet);
      sheetWrap.querySelector('#ven-sheet-top-close')?.addEventListener('click', closeSheet);
      sheetWrap.querySelector('#ven-sheet-backdrop')?.addEventListener('click', e => {
        if (e.target.id === 'ven-sheet-backdrop') closeSheet();
      });

      sheetWrap.querySelectorAll('.ven-edit-btn').forEach(b => b.addEventListener('click', () => {
        const v = getVenueById(b.dataset.venEdit);
        if (v) openVenueFormModal(v);
      }));

      sheetWrap.querySelectorAll('.ven-del-btn').forEach(b => b.addEventListener('click', async () => {
        if (!sb || !canManageVenues()) return;
        const vid = b.dataset.venDel;
        const linked = getVenueLinkedStats(vid);
        const venObj = getVenueById(vid);
        const totalLinked = linked.events.length + linked.plans.length + linked.memos.length;
        const parts = [];
        if (linked.events.length) parts.push(`本番 ${linked.events.length}件`);
        if (linked.plans.length) parts.push(`練習計画 ${linked.plans.length}件`);
        if (linked.memos.length) parts.push(`つぶやき ${linked.memos.length}件`);
        const msg = totalLinked > 0
          ? `会場「${venObj?.name || ''}」には ${parts.join('・')} が紐づいています。\n\n削除すると紐づけのみ解除され、本番・練習計画・つぶやき本体は残ります。削除しますか？`
          : `会場「${venObj?.name || ''}」を削除しますか？`;
        const ok = await openConfirmDialog({ title: '🗑️ 会場の削除', message: msg, confirmLabel: '削除する', tone: 'danger' });
        if (!ok) return;
        b.disabled = true;
        try {
          if (typeof markLocalWrite === 'function') markLocalWrite();
          const delRes = await sb.from('venues').delete().eq('id', vid).select('id');
          if (delRes.error) { showToast(`削除失敗: ${delRes.error.message}`, 'error'); b.disabled = false; return; }
          assertAffectedRows(delRes, 1, '会場が見つからないか、削除権限がありません');
          db.venues = (db.venues || []).filter(x => x.id !== vid);
          purgeDeletedVenueReferences(vid);
          renderView();
          showToast('🗑️ 会場を削除しました（関連データの紐づけを解除）', 'info');
        } catch (err) {
          b.disabled = false;
          showToast(`削除エラー: ${err?.message || err}`, 'error');
        }
      }));

      sheetWrap.querySelectorAll('.ven-post-btn').forEach(b => b.addEventListener('click', () => {
        ui.recVenueId = b.dataset.venPost || '';
        ui.tab = 'record';
        renderView();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }));

      sheetWrap.querySelectorAll('.ven-jump-ev-btn').forEach(b => b.addEventListener('click', () => {
        ui.selectedEventId = b.dataset.venJumpEv || '';
        ui.tab = 'events';
        renderView();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }));

      sheetWrap.querySelectorAll('.ven-jump-date-btn').forEach(b => b.addEventListener('click', () => {
        ui.diaryDate = b.dataset.venJumpDate || getTodayISO();
        ui.diarySubTab = 'diary';
        ui.tab = 'diary';
        renderView();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }));
    };

    const bindVenueCardsInScope = (scopeRoot = document) => {
      scopeRoot.querySelectorAll('.ven-card-ext-link, .ven-card-map-link').forEach(a => a.addEventListener('click', e => {
        e.stopPropagation();
      }));
      scopeRoot.querySelectorAll('.ven-card').forEach(card => {
        const open = () => {
          const vid = card.dataset.venSelect || '';
          const target = getVenueById(vid);
          if (!target) return;
          ui.selectedVenueId = vid;
          openVenueDetailSheetModal(target);
        };
        card.addEventListener('click', open);
        card.addEventListener('keydown', e => {
          if (e.target !== card) return;
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
        });
      });
    };

    const updateVenueListOnly = () => {
      const wrap = document.getElementById('ven-cards-list-wrap');
      if (!wrap) return;
      const all = getVenuesList();
      const q = String(ui.venueSearch || '').trim().toLowerCase();
      const tf = ui.venueTypeFilter || '';
      const filtered = all.filter(v => {
        if (tf && v.venue_type !== tf && !(tf !== 'both' && v.venue_type === 'both')) return false;
        if (!q) return true;
        const hay = `${v.name || ''} ${v.address || ''} ${v.access_info || ''} ${v.piano_info || ''} ${v.acoustics_note || ''} ${v.equipment_note || ''} ${v.booking_info || ''} ${v.memo || ''}`.toLowerCase();
        return hay.includes(q);
      });
      const selected = ui.selectedVenueId ? getVenueById(ui.selectedVenueId) : null;
      wrap.innerHTML = renderVenueCardsGridHTML(filtered, selected, all, canManageVenues(), buildAllVenueLinkedStatsMap());
      bindVenueCardsInScope(wrap);
    };

    // 検索窓のDOM自体を破棄せず一覧コンテナのみ部分更新することで、スマホ日本語IME変換確定時のキーボード閉じを解消
    const searchIn = document.getElementById('ven-search-in');
    if (searchIn) {
      let composing = false;
      searchIn.addEventListener('compositionstart', () => { composing = true; });
      searchIn.addEventListener('compositionend', () => {
        composing = false;
        ui.venueSearch = searchIn.value;
        updateVenueListOnly();
      });
      searchIn.addEventListener('input', e => {
        ui.venueSearch = searchIn.value;
        if (!composing && !e.isComposing) {
          updateVenueListOnly();
        }
      });
    }

    document.querySelectorAll('.ven-type-chip').forEach(b => b.addEventListener('click', () => {
      ui.venueTypeFilter = b.dataset.venType || '';
      renderView();
    }));

    bindVenueCardsInScope(document);
    if (ui.selectedVenueId) {
      const initialSel = getVenueById(ui.selectedVenueId);
      if (initialSel) openVenueDetailSheetModal(initialSel);
    }
  }
};

// 全画面共通：会場バッジ（data-jump-venue）クリックで会場DB詳細へ遷移
document.addEventListener('click', e => {
  const btn = e.target.closest?.('[data-jump-venue]');
  if (!btn) return;
  const vid = btn.dataset.jumpVenue;
  if (!vid || typeof openVenueDetailTab !== 'function') return;
  e.stopPropagation();
  openVenueDetailTab(vid);
});
