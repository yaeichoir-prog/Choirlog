/** ChoirLog Advisor Office & Documents Module */
// ============================================================================
// ChoirLog 顧問専用「顧問事務・徴収・保護者文書作成」モジュール [v20.122]
// ============================================================================
// 配置先：js/advisor_docs.js（TAB_SCRIPT_DEPS.advisorDocs で顧問のみ遅延読込）
// セキュリティ方針：
//   - 本コードには生徒名簿・電話番号・実会計データ等の個人情報を一切含めない
//   - 全データは顧問限定RLS（public.is_advisor()）保護下のSupabaseテーブルのみ利用
//   - ログアウト時・非顧問アクセス時は resetAdvisorDocsState() でメモリを即時破棄
// ============================================================================

const ADV_DOC_KINDS = {
  collection: '集金・徴収',
  conference: '保護者懇談会・出欠',
  event_list: '大会参加・編成名簿',
  official_absence: '公欠届名簿',
  distribution: '文書配布チェック'
};

const ADV_DOC_TYPE_LABELS = {
  parent_fee: '集金案内（原符・領収書付）',
  parent_notice: '行事・練習案内',
  parent_budget: '保護者会費・予算決算案内',
  lecturer_receipt: '講師 出勤簿兼領収書',
  kian: '校内起案用紙',
  circulation: '顧問回覧表'
};

const KIAN_ACTION_WORDS = ['報告', '提出', '回答', '通知', '送付', '申込み', '配付', '掲載', '活用', '企画'];

const ADV_STATE = {
  loaded: false,
  loading: false,
  error: '',
  selectedYear: null,
  subTab: 'collections', // 'collections' | 'parent' | 'lecturer' | 'kian'
  settings: null,
  roster: [],
  collections: [],
  documents: [],
  selectedCollectionId: '',
  // 保護者文書ドラフト
  parentDocId: '',
  parentDocType: 'parent_fee',
  parentDraft: null,
  // 講師出勤簿兼領収書ドラフト
  lecturerDocId: '',
  lecturerDraft: null,
  // 起案・回覧ドラフト
  kianMode: 'kian', // 'kian' | 'circulation'
  kianDocId: '',
  kianDraft: null,
  circDocId: '',
  circDraft: null
};

function resetAdvisorDocsState() {
  ADV_STATE.loaded = false;
  ADV_STATE.loading = false;
  ADV_STATE.error = '';
  ADV_STATE.selectedYear = null;
  ADV_STATE.subTab = 'collections';
  ADV_STATE.settings = null;
  ADV_STATE.roster = [];
  ADV_STATE.collections = [];
  ADV_STATE.documents = [];
  ADV_STATE.selectedCollectionId = '';
  ADV_STATE.parentDocId = '';
  ADV_STATE.parentDraft = null;
  ADV_STATE.lecturerDocId = '';
  ADV_STATE.lecturerDraft = null;
  ADV_STATE.kianDocId = '';
  ADV_STATE.kianDraft = null;
  ADV_STATE.circDocId = '';
  ADV_STATE.circDraft = null;
  if (typeof window !== 'undefined' && '__ADV_DOC_PREFILL__' in window) {
    delete window.__ADV_DOC_PREFILL__;
  }
}

function ensureAdvisorAccessForDocs() {
  if (typeof isAdvisor !== 'function' || !isAdvisor()) {
    resetAdvisorDocsState();
    return false;
  }
  return true;
}

// ----------------------------------------------------------------------------
// 1. 純粋計算・和暦変換・集計・帳票HTML生成（ChoirPure 公開）
// ----------------------------------------------------------------------------

function getDefaultAdvisorFiscalYear() {
  if (typeof getFiscalYearFromISO === 'function' && typeof getTodayISO === 'function') {
    const fy = getFiscalYearFromISO(getTodayISO());
    if (fy) return fy;
  }
  const now = new Date();
  return now.getMonth() + 1 >= 4 ? now.getFullYear() : now.getFullYear() - 1;
}

function toWarekiDateText(isoDate, { blankDay = false } = {}) {
  const s = String(isoDate || '').trim();
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (!m) {
    const fy = getDefaultAdvisorFiscalYear();
    const r = Math.max(1, fy - 2018);
    return `令和 ${r} 年　　月　　日`;
  }
  const y = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  const d = parseInt(m[3], 10);
  const reiwa = y - 2018;
  const era = reiwa >= 1 ? `令和${reiwa === 1 ? '元' : reiwa}年` : `${y}年`;
  if (blankDay) return `${era}${mo}月　日`;
  return `${era}${mo}月${d}日`;
}

function advFmtYen(n) {
  return Math.round(Number(n) || 0).toLocaleString('ja-JP');
}

function computeLecturerReceiptSummary(payload = {}) {
  const sessions = Array.isArray(payload.sessions) ? payload.sessions : [];
  const normalRate = Math.max(0, Math.round(Number(payload.normalRate) || 0));
  const concertRate = Math.max(0, Math.round(Number(payload.concertRate) || 0));
  const travelExtra = Math.max(0, Math.round(Number(payload.travelExtra) || 0));
  let normalCount = 0;
  let concertCount = 0;
  let customSum = 0;
  let customCount = 0;
  for (const s of sessions) {
    if (!s || !String(s.dateLabel || '').trim()) continue;
    const kind = String(s.kind || 'normal');
    if (kind === 'concert') concertCount += 1;
    else if (kind === 'custom') {
      customCount += 1;
      customSum += Math.max(0, Math.round(Number(s.customAmount) || 0));
    } else {
      normalCount += 1;
    }
  }
  const total = normalCount * normalRate + concertCount * concertRate + customSum + travelExtra;
  const lines = [];
  if (normalCount > 0) lines.push(`@${advFmtYen(normalRate)}×${normalCount}回分`);
  if (concertCount > 0) lines.push(`@${advFmtYen(concertRate)}×${concertCount}回分`);
  if (customCount > 0) lines.push(`その他調整 ${advFmtYen(customSum)}円（${customCount}回分）`);
  if (travelExtra > 0) lines.push(`交通費実費 ${advFmtYen(travelExtra)}円`);
  return { normalCount, concertCount, customCount, customSum, travelExtra, total, breakdownLines: lines };
}

function computeCollectionStats(col = {}) {
  const entries = Array.isArray(col.entries) ? col.entries : [];
  const unit = Math.max(0, Math.round(Number(col.unit_amount) || 0));
  const feeOpts = Array.isArray(col.fee_options) ? col.fee_options : [];
  let targetCount = entries.length;
  let paidCount = 0;
  let expectedTotal = 0;
  let collectedTotal = 0;
  let distributedCount = 0;
  let attendedCount = 0;
  let proxyCount = 0;

  for (const e of entries) {
    if (!e) continue;
    let due = 0;
    if (e.amount !== undefined && e.amount !== null && e.amount !== '') {
      due = Math.max(0, Math.round(Number(e.amount) || 0));
    } else if (feeOpts.length > 0 && Array.isArray(e.selectedOptions)) {
      for (const optKey of e.selectedOptions) {
        const found = feeOpts.find(o => o.key === optKey);
        if (found) due += Math.max(0, Math.round(Number(found.amount) || 0));
      }
    } else {
      due = unit;
    }
    expectedTotal += due;
    if (e.paid) {
      paidCount += 1;
      collectedTotal += due;
    }
    if (e.distributed) distributedCount += 1;
    if (e.attend) attendedCount += 1;
    if (e.proxy) proxyCount += 1;
  }

  return {
    targetCount,
    paidCount,
    unpaidCount: Math.max(0, targetCount - paidCount),
    expectedTotal,
    collectedTotal,
    distributedCount,
    attendedCount,
    proxyCount
  };
}

function getAdvisorDocPrintStylesHTML() {
  return `
    <style>
      @page {
        size: A4 portrait;
        margin: 14mm 16mm;
        @top-left { content: " "; }
        @top-center { content: " "; }
        @top-right { content: " "; }
        @bottom-left { content: " "; }
        @bottom-center { content: " "; }
        @bottom-right { content: " "; }
      }
      .adv-doc {
        background: #ffffff;
        color: #000000;
        font-family: "Hiragino Mincho ProN", "Yu Mincho", "MS PMincho", "Hiragino Kaku Gothic ProN", "Yu Gothic", serif;
        font-size: 10.5pt;
        line-height: 1.65;
        box-sizing: border-box;
      }
      .adv-doc-sans {
        font-family: "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", sans-serif;
      }
      .adv-doc * { box-sizing: border-box; }
      .adv-right { text-align: right; }
      .adv-center { text-align: center; }
      .adv-title {
        text-align: center;
        font-size: 12.5pt;
        font-weight: 700;
        margin: 18px 0 14px 0;
      }
      .adv-contact-box {
        display: inline-block;
        border-left: 1.5px solid #000;
        border-right: 1.5px solid #000;
        border-radius: 12px;
        padding: 6px 18px;
        text-align: left;
        font-size: 9.8pt;
        line-height: 1.55;
      }
      .adv-cut-line {
        border-top: 1px dashed #000;
        margin: 18px 0 12px 0;
      }
      .adv-slip-grid {
        display: grid;
        grid-template-columns: 1fr 1px 1fr;
        gap: 12px;
        align-items: start;
        font-size: 9.8pt;
      }
      .adv-slip-divider {
        background: #000;
        height: 100%;
        min-height: 170px;
      }
      .adv-tbl {
        width: 100%;
        border-collapse: collapse;
        font-size: 9.5pt;
      }
      .adv-tbl th, .adv-tbl td {
        border: 1px solid #000;
        padding: 5px 7px;
        vertical-align: middle;
      }
      .adv-tbl th {
        background: #f1f5f9;
        font-weight: 700;
        text-align: center;
      }
      .adv-circle-word {
        display: inline-block;
        border: 1.5px solid #000;
        border-radius: 9999px;
        padding: 0 7px;
        font-weight: 700;
      }
      .adv-num {
        text-align: right;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
    </style>
  `;
}

function buildParentBudgetTableHTML(snap, escFn) {
  if (!snap || typeof snap !== 'object') return '';
  const e = typeof escFn === 'function' ? escFn : (s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const incomeRows = Array.isArray(snap.incomeRows) ? snap.incomeRows : [];
  const expenseRows = Array.isArray(snap.expenseRows) ? snap.expenseRows : [];
  const hasAnyIncBudget = incomeRows.some(r => r.budget !== null && r.budget !== undefined && r.budget !== '');
  const hasAnyExpBudget = expenseRows.some(r => r.budget !== null && r.budget !== undefined && r.budget !== '');
  const incBudgetTotal = incomeRows.reduce((s, r) => s + (Number(r.budget) || 0), 0) + (Number(snap.carryover) || 0);
  const expBudgetTotal = expenseRows.reduce((s, r) => s + (Number(r.budget) || 0), 0);
  const renderRows = (list) => list.map(r => `<tr><td>${e(r.name || '')}</td><td class="adv-num">${r.budget !== null && r.budget !== undefined && r.budget !== '' ? advFmtYen(r.budget) : '—'}</td><td class="adv-num">${advFmtYen(r.amount)}</td><td style="font-size:8.5pt;">${e(r.note || '')}</td></tr>`).join('');
  return `
    <div style="font-weight:700;margin-bottom:4px;">1. 収入の部</div>
    <table class="adv-tbl" style="margin-bottom:10px;">
      <thead><tr><th>項目</th><th style="width:18%;">予算額</th><th style="width:18%;">実績額</th><th>備考</th></tr></thead>
      <tbody>
        <tr><td>前年度繰越金</td><td class="adv-num">${hasAnyIncBudget ? advFmtYen(snap.carryover) : '—'}</td><td class="adv-num">${advFmtYen(snap.carryover)}</td><td></td></tr>
        ${renderRows(incomeRows)}
        <tr style="font-weight:700;background:#f8fafc;"><td>収入計 (A)</td><td class="adv-num">${hasAnyIncBudget ? advFmtYen(incBudgetTotal) : '—'}</td><td class="adv-num">${advFmtYen(snap.incomeWithCarryover)}</td><td></td></tr>
      </tbody>
    </table>
    <div style="font-weight:700;margin-bottom:4px;">2. 支出の部</div>
    <table class="adv-tbl">
      <thead><tr><th>項目</th><th style="width:18%;">予算額</th><th style="width:18%;">実績額</th><th>備考</th></tr></thead>
      <tbody>
        ${renderRows(expenseRows)}
        <tr style="font-weight:700;background:#f8fafc;"><td>支出計 (B)</td><td class="adv-num">${hasAnyExpBudget ? advFmtYen(expBudgetTotal) : '—'}</td><td class="adv-num">${advFmtYen(snap.totalExpense)}</td><td></td></tr>
      </tbody>
    </table>
    <div style="margin-top:8px;font-weight:700;text-align:right;">差引残高 (A−B)：${advFmtYen(snap.bookBalance)} 円</div>
  `;
}

function buildParentDocumentHTML(docType, payload = {}, settings = {}) {
  const escFn = typeof esc === 'function' ? esc : (s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const schoolName = String(payload.schoolName || settings.school_name || '〇〇高等学校').trim();
  const clubName = String(payload.clubName || settings.club_name || '合唱部').trim();
  const principalName = String(payload.principalName || settings.principal_name || '').trim();
  const advisorName = String(payload.advisorName || settings.advisor_name || '').trim();
  const contactPhone = String(payload.contactPhone || settings.school_phone || '').trim();
  const dateText = String(payload.dateText || toWarekiDateText(payload.docDate)).trim();
  const recipient = String(payload.recipient || `${clubName}保護者の皆様へ`).trim();
  const title = String(payload.title || 'ご案内').trim();
  const body = String(payload.body || '').trim();
  const bodyHtml = body.split(/\r?\n/).map(line => line.trim() ? `<p style="margin:0 0 6px 0;text-indent:1em;">${escFn(line)}</p>` : '<div style="height:8px;"></div>').join('');

  if (docType === 'parent_notice') {
    const items = Array.isArray(payload.items) ? payload.items : [];
    return `
      ${getAdvisorDocPrintStylesHTML()}
      <div class="adv-doc" style="padding:4px 2px;">
        <div class="adv-right">${escFn(dateText)}</div>
        <div style="margin-top:8px;">${escFn(recipient)}</div>
        <div class="adv-right" style="margin-top:8px;">
          <div>${escFn(schoolName)}</div>
          ${principalName ? `<div>校 長　${escFn(principalName)}</div>` : ''}
        </div>
        <div class="adv-title">${escFn(title)}</div>
        <div style="margin-top:12px;">${bodyHtml}</div>
        ${items.length ? `
          <div style="margin:18px 0 0 12px;">
            ${items.map((it, idx) => `
              <div style="display:flex;gap:12px;margin-bottom:8px;">
                <div style="min-width:76px;font-weight:700;">${idx + 1}　${escFn(it.label || '')}</div>
                <div style="flex:1;white-space:pre-line;">${escFn(it.value || '')}</div>
              </div>
            `).join('')}
          </div>
        ` : ''}
        <div class="adv-right" style="margin-top:36px;">
          <div class="adv-contact-box">
            <div>問合せ先</div>
            <div style="padding-left:1em;">${escFn(clubName)}顧問　${escFn(advisorName)}</div>
            ${contactPhone ? `<div style="padding-left:1em;">電話　${escFn(contactPhone)}</div>` : ''}
          </div>
        </div>
      </div>
    `;
  }

  if (docType === 'parent_budget') {
    const rowsHtml = payload.budgetSnapshot
      ? buildParentBudgetTableHTML(payload.budgetSnapshot, escFn)
      : '';
    return `
      ${getAdvisorDocPrintStylesHTML()}
      <div class="adv-doc" style="padding:4px 2px;">
        <div class="adv-right">${escFn(dateText)}</div>
        <div style="margin-top:6px;">${escFn(recipient)}</div>
        <div class="adv-right" style="margin-top:6px;">
          <div>${escFn(schoolName)}</div>
          ${principalName ? `<div>校 長　${escFn(principalName)}</div>` : ''}
        </div>
        <div class="adv-title">${escFn(title)}</div>
        <div style="margin-top:10px;">${bodyHtml}</div>
        ${rowsHtml ? `<div style="margin-top:14px;">${rowsHtml}</div>` : ''}
        <div class="adv-right" style="margin-top:24px;">
          <div class="adv-contact-box">
            <div>問合せ先</div>
            <div style="padding-left:1em;">${escFn(clubName)}顧問　${escFn(advisorName)}</div>
            ${contactPhone ? `<div style="padding-left:1em;">電話　${escFn(contactPhone)}</div>` : ''}
          </div>
        </div>
      </div>
    `;
  }

  // parent_fee: 集金案内＋キリトリ線付き原符・領収書
  const deadlineLine = String(payload.deadlineLine || '').trim();
  const amount = Math.max(0, Math.round(Number(payload.amount) || 0));
  const purpose = String(payload.purpose || '参加費用として').trim();
  const receiptDateText = String(payload.receiptDateText || toWarekiDateText(payload.docDate, { blankDay: true })).trim();
  const noteAboveCut = String(payload.noteAboveCut || '※原符の押印はこちらで行います。').trim();

  return `
    ${getAdvisorDocPrintStylesHTML()}
    <div class="adv-doc" style="padding:4px 2px;">
      <div class="adv-right">${escFn(dateText)}</div>
      <div style="margin-top:6px;">${escFn(recipient)}</div>
      <div class="adv-right" style="margin-top:6px;">
        <div>${escFn(schoolName)}</div>
        ${principalName ? `<div>校 長　${escFn(principalName)}</div>` : ''}
      </div>
      <div class="adv-title">${escFn(title)}</div>
      <div style="margin-top:10px;">${bodyHtml}</div>
      ${deadlineLine ? `
        <div style="margin:18px 0 14px 1em;">
          <span style="border-bottom:1px solid #000;padding-bottom:2px;font-weight:700;">${escFn(deadlineLine)}</span>
        </div>
      ` : ''}
      <div class="adv-right" style="margin-top:20px;">
        <div class="adv-contact-box">
          <div>問合せ先</div>
          <div style="padding-left:1em;">${escFn(clubName)}顧問　${escFn(advisorName)}</div>
          ${contactPhone ? `<div style="padding-left:1em;">電 話　${escFn(contactPhone)}</div>` : ''}
        </div>
      </div>
      ${noteAboveCut ? `<div style="margin-top:28px;font-size:9.2pt;">${escFn(noteAboveCut)}</div>` : ''}
      <div class="adv-cut-line"></div>
      <div class="adv-slip-grid">
        <div>
          <div class="adv-right" style="margin-bottom:4px;">№ ＿＿＿＿</div>
          <div style="margin-bottom:8px;">原 符</div>
          <div class="adv-center" style="font-size:11.5pt;font-weight:700;text-decoration:underline;margin-bottom:4px;">
            ￥ ${advFmtYen(amount)}
          </div>
          <div class="adv-center" style="margin-bottom:14px;">${escFn(purpose)}</div>
          <div style="margin-bottom:14px;">生徒氏名　＿＿＿＿＿＿＿＿＿＿　保護者納</div>
          <div class="adv-center" style="margin-bottom:22px;">${escFn(receiptDateText)}</div>
          <div class="adv-right" style="padding-right:10px;">
            <span style="display:inline-block;width:64px;height:14px;border-bottom:1px solid #000;border-left:1px solid #000;border-right:1px solid #000;"></span>
          </div>
        </div>
        <div class="adv-slip-divider"></div>
        <div>
          <div class="adv-center" style="margin-bottom:10px;letter-spacing:0.25em;font-weight:700;">
            領 収 書　　<span style="letter-spacing:0;font-weight:400;">№ ＿＿＿</span>
          </div>
          <div class="adv-center" style="font-size:11.5pt;font-weight:700;text-decoration:underline;margin-bottom:4px;">
            ￥ ${advFmtYen(amount)}
          </div>
          <div class="adv-center" style="margin-bottom:14px;">${escFn(purpose)}</div>
          <div style="margin-bottom:14px;">生徒氏名　＿＿＿＿＿＿＿＿＿＿　保護者様</div>
          <div class="adv-center" style="margin-bottom:8px;">${escFn(receiptDateText)}</div>
          <div class="adv-right" style="line-height:1.6;">
            <div>${escFn(schoolName)}</div>
            ${principalName ? `<div>校 長　${escFn(principalName)}</div>` : ''}
            <div>${escFn(clubName)}顧問　${escFn(advisorName)}　印</div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function buildLecturerReceiptHTML(payload = {}, settings = {}) {
  const escFn = typeof esc === 'function' ? esc : (s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const schoolName = String(payload.schoolName || settings.school_name || '〇〇高等学校').trim();
  const clubName = String(payload.clubName || settings.club_name || '合唱部').trim();
  const lecturerName = String(payload.lecturerName || '').trim();
  const purposeLabel = String(payload.purposeLabel || '特別講習交通費として').trim();
  const dateText = String(payload.dateText || toWarekiDateText(payload.docDate, { blankDay: true })).trim();
  const sessions = Array.isArray(payload.sessions) ? payload.sessions : [];
  const calc = computeLecturerReceiptSummary(payload);

  // 5列×2段（最大10枠、超過時は自動で行を増やす）
  const slots = [];
  const totalSlots = Math.max(10, Math.ceil(sessions.length / 5) * 5);
  for (let i = 0; i < totalSlots; i++) {
    slots.push(sessions[i] || null);
  }
  const rowsHtml = [];
  for (let r = 0; r < totalSlots; r += 5) {
    const chunk = slots.slice(r, r + 5);
    rowsHtml.push(`
      <tr>
        <th style="width:16%;height:56px;">活動日</th>
        ${chunk.map(s => `
          <td class="adv-center" style="width:16.8%;font-size:12pt;font-weight:700;line-height:1.25;">
            ${s ? `${escFn(s.dateLabel || '')}${s.kind === 'concert' ? '<div style="font-size:10pt;margin-top:3px;">本番</div>' : (s.subLabel ? `<div style="font-size:9pt;margin-top:2px;">${escFn(s.subLabel)}</div>` : '')}` : '&nbsp;'}
          </td>
        `).join('')}
      </tr>
      <tr>
        <th style="height:40px;">出勤印</th>
        ${chunk.map(() => '<td>&nbsp;</td>').join('')}
      </tr>
    `);
  }

  return `
    ${getAdvisorDocPrintStylesHTML()}
    <div class="adv-doc adv-doc-sans" style="padding:10px 6px;">
      <table class="adv-tbl" style="margin-bottom:44px;">
        <tbody>${rowsHtml.join('')}</tbody>
      </table>

      <div class="adv-center" style="font-size:16pt;font-weight:700;letter-spacing:0.4em;margin-bottom:22px;">領 収 書</div>

      <div style="display:flex;justify-content:space-between;align-items:baseline;border-bottom:1.5px solid #000;padding:4px 12px;margin:0 28px 18px 28px;font-size:16pt;font-weight:700;">
        <span>金、</span>
        <span class="adv-num">${advFmtYen(calc.total)}</span>
        <span>円</span>
      </div>

      <div class="adv-center" style="font-size:10.5pt;line-height:1.8;margin-bottom:36px;">
        <div>ただし、　${escFn(clubName)}　${escFn(purposeLabel)}</div>
        ${calc.breakdownLines.map(ln => `<div>${escFn(ln)}</div>`).join('')}
      </div>

      <div class="adv-right" style="margin:0 24px 22px 24px;font-size:10.5pt;">${escFn(dateText)}</div>
      <div class="adv-right" style="margin:0 24px 28px 24px;font-size:10.5pt;">${escFn(schoolName)}長殿</div>
      <div style="display:flex;justify-content:flex-end;align-items:center;gap:48px;margin:0 24px;font-size:10.5pt;">
        <span>講師 氏名　<strong style="margin-left:10px;">${escFn(lecturerName)}</strong></span>
        <span>印</span>
      </div>
    </div>
  `;
}

function buildKianDocumentHTML(payload = {}, settings = {}) {
  const escFn = typeof esc === 'function' ? esc : (s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const schoolName = String(payload.schoolName || settings.school_name || '').trim();
  const clubName = String(payload.clubName || settings.club_name || '合唱部').trim();
  const dept = String(payload.department || `${schoolName} ${clubName}`).trim();
  const drafter = String(payload.drafterName || settings.advisor_name || '').trim();
  const phone = String(payload.phone || settings.advisor_phone || settings.school_phone || '').trim();
  const kianDate = String(payload.kianDateText || toWarekiDateText(payload.docDate)).trim();
  const deadlineDate = String(payload.deadlineDateText || (payload.deadlineDate ? toWarekiDateText(payload.deadlineDate) : '令和　年　月　日')).trim();
  const subject = String(payload.subject || '').trim();
  const target = String(payload.target || `${clubName}保護者あてに`).trim();
  const selectedAction = String(payload.actionWord || '配付');
  const submitMethod = String(payload.submitMethod || '');
  const attachments = String(payload.attachments || '').trim();

  const actionsHtml = KIAN_ACTION_WORDS.map(w => (
    w === selectedAction ? `<span class="adv-circle-word">${escFn(w)}</span>` : escFn(w)
  )).join(' ・ ');

  return `
    ${getAdvisorDocPrintStylesHTML()}
    <div class="adv-doc adv-doc-sans" style="border:2px solid #000;">
      <table class="adv-tbl" style="font-size:9pt;">
        <tr>
          <th style="width:20%;">文書管理番号</th>
          <td style="width:28%;">${escFn(payload.docNo || '')}</td>
          <th style="width:14%;">保存対象</th>
          <td class="adv-center" style="width:14%;">紙</td>
          <td rowspan="2" class="adv-center" style="width:24%;font-size:13pt;font-weight:800;letter-spacing:0.25em;">起 案</td>
        </tr>
        <tr>
          <th>第1ガイド№</th>
          <td>${escFn(payload.guide1 || '')}</td>
          <th>第2ガイド№</th>
          <td>${escFn(payload.guide2 || '')}</td>
        </tr>
        <tr>
          <th>起 案</th>
          <td>${escFn(kianDate)}</td>
          <th>記号番号</th>
          <td colspan="2" class="adv-center">第　　　　号</td>
        </tr>
        <tr>
          <th>決 裁</th>
          <td>令和　　年　　月　　日</td>
          <th>処理期限</th>
          <td colspan="2">${escFn(deadlineDate)}</td>
        </tr>
        <tr>
          <th>起案者 所属</th>
          <td colspan="2">${escFn(dept)}</td>
          <th>電話番号</th>
          <td>${escFn(phone)}</td>
        </tr>
        <tr>
          <th>起案者 氏名</th>
          <td colspan="4" style="font-weight:700;">${escFn(drafter)}</td>
        </tr>
        <tr>
          <th>件 名</th>
          <td colspan="4" style="font-weight:700;font-size:10.5pt;">${escFn(subject)}</td>
        </tr>
        <tr>
          <th>決裁方法</th>
          <td colspan="4">紙</td>
        </tr>
      </table>

      <div style="border-top:1px solid #000;padding:8px 10px 34px 10px;">
        <div style="font-size:8.5pt;margin-bottom:8px;">〔決裁〕</div>
        <div style="display:flex;justify-content:space-around;font-size:9.5pt;font-weight:700;">
          <span>校 長</span><span>副校長</span><span>教 頭</span><span>事務長</span><span>代 表</span><span>担 当</span>
        </div>
      </div>

      <div style="border-top:1px dashed #000;padding:18px 16px;min-height:290px;font-size:10pt;">
        <div style="margin-bottom:10px;">別紙を${escFn(target)}</div>
        <div style="margin-bottom:22px;line-height:2;">
          ｛ ${actionsHtml} ｝してよいでしょうか。
        </div>
        <div style="margin-bottom:16px;font-size:9.5pt;">
          【提出方法】　通送 ・ 郵送 ・ Fax ・ Email ・ 教育委員会回答システム ・ 庁内メール ・ その他（${escFn(submitMethod)}）
        </div>
        <div style="margin-bottom:8px;">＊資料を添付いたします。</div>
        <div style="white-space:pre-line;padding-left:0.5em;line-height:1.7;">${escFn(attachments)}</div>
      </div>
    </div>
  `;
}

function buildCirculationHTML(payload = {}, settings = {}) {
  const escFn = typeof esc === 'function' ? esc : (s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const title = String(payload.title || `${settings.club_name || '合唱部'}回覧`).trim();
  const members = Array.isArray(payload.members) && payload.members.length
    ? payload.members
    : (Array.isArray(settings.circulation_members) && settings.circulation_members.length ? settings.circulation_members : ['顧問1', '顧問2', '顧問3']);
  const message = String(payload.message || '').trim();

  return `
    ${getAdvisorDocPrintStylesHTML()}
    <div class="adv-doc adv-doc-sans" style="padding:12px 4px;">
      <div style="font-size:13pt;font-weight:800;margin-bottom:10px;">${escFn(title)}</div>
      <table class="adv-tbl">
        <thead>
          <tr>
            ${members.map(m => `<th style="background:#d9d9d9;font-size:11pt;padding:8px;">${escFn(m)}</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          <tr>
            ${members.map((_, idx) => `<td style="height:68px;vertical-align:top;font-size:9pt;color:#475569;">${idx === 0 ? '戻り' : '&nbsp;'}</td>`).join('')}
          </tr>
          <tr>
            <td colspan="${members.length}" style="padding:14px 12px;min-height:90px;white-space:pre-line;font-size:11pt;line-height:1.7;">${escFn(message)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  `;
}

function buildCollectionPrintHTML(col = {}, settings = {}) {
  const escFn = typeof esc === 'function' ? esc : (s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const entries = Array.isArray(col.entries) ? col.entries : [];
  const cols = Array.isArray(col.columns_config) ? col.columns_config : [];
  const stats = computeCollectionStats(col);
  const clubName = String(settings.club_name || '合唱部');

  return `
    ${getAdvisorDocPrintStylesHTML()}
    <div class="adv-doc adv-doc-sans">
      <div style="display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #000;padding-bottom:4px;margin-bottom:10px;">
        <div style="font-size:13pt;font-weight:800;">${escFn(col.title || '名簿')}</div>
        <div style="font-size:9pt;">${escFn(clubName)} ／ 対象 ${stats.targetCount} 名${col.unit_amount ? ` ／ 単価 ¥${advFmtYen(col.unit_amount)}` : ''}</div>
      </div>
      ${col.note ? `<div style="font-size:9pt;margin-bottom:8px;">備考：${escFn(col.note)}</div>` : ''}
      <table class="adv-tbl" style="font-size:9pt;">
        <thead>
          <tr>
            <th style="width:7%;">年</th>
            <th style="width:7%;">組</th>
            <th style="width:8%;">番号</th>
            <th style="width:22%;">氏名</th>
            ${cols.map(c => `<th>${escFn(c.label)}</th>`).join('')}
            <th style="width:16%;">備考</th>
          </tr>
        </thead>
        <tbody>
          ${entries.map(e => `
            <tr>
              <td class="adv-center">${escFn(e.grade ?? '')}</td>
              <td class="adv-center">${escFn(e.class_no ?? '')}</td>
              <td class="adv-center">${escFn(e.seat_no ?? '')}</td>
              <td style="font-weight:700;">${escFn(e.full_name || '')}</td>
              ${cols.map(c => {
                const v = e[c.key];
                const disp = typeof v === 'boolean' ? (v ? '✓' : '') : String(v ?? '');
                return `<td class="adv-center">${escFn(disp)}</td>`;
              }).join('')}
              <td>${escFn(e.note || '')}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
      ${col.kind === 'collection' ? `
        <div style="margin-top:8px;font-size:9.5pt;text-align:right;font-weight:700;">
          集金済：${stats.paidCount} / ${stats.targetCount} 名（回収済 ¥${advFmtYen(stats.collectedTotal)} ／ 予定合計 ¥${advFmtYen(stats.expectedTotal)}）
        </div>
      ` : ''}
    </div>
  `;
}

// ----------------------------------------------------------------------------
// 2. Supabase CRUD（すべて is_advisor() RLS 保護）
// ----------------------------------------------------------------------------

async function loadAdvisorDocsData(force = false) {
  if (!ensureAdvisorAccessForDocs() || !sb) return;
  if (ADV_STATE.loading) return;
  if (ADV_STATE.loaded && !force) return;

  ADV_STATE.loading = true;
  ADV_STATE.error = '';
  try {
    const pfFy = !ADV_STATE.loaded && window.__ADV_DOC_PREFILL__?.fiscalYear
      ? Number(window.__ADV_DOC_PREFILL__.fiscalYear)
      : null;
    const fy = (Number.isFinite(pfFy) && pfFy > 2000)
      ? pfFy
      : (Number(ADV_STATE.selectedYear) || getDefaultAdvisorFiscalYear());
    ADV_STATE.selectedYear = fy;

    const [setRes, rosRes, colRes, docRes] = await Promise.all([
      sb.from('advisor_office_settings').select('*').eq('fiscal_year', fy).maybeSingle(),
      sb.from('advisor_roster').select('*').eq('fiscal_year', fy).order('grade', { ascending: true, nullsFirst: false }).order('class_no', { ascending: true, nullsFirst: false }).order('seat_no', { ascending: true, nullsFirst: false }).order('sort_order', { ascending: true }),
      sb.from('advisor_collections').select('*').eq('fiscal_year', fy).order('event_date', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }),
      sb.from('advisor_documents').select('*').eq('fiscal_year', fy).order('doc_date', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false })
    ]);
    if (setRes.error) throw setRes.error;
    if (rosRes.error) throw rosRes.error;
    if (colRes.error) throw colRes.error;
    if (docRes.error) throw docRes.error;

    ADV_STATE.settings = setRes.data || {
      fiscal_year: fy,
      school_name: '',
      club_name: '合唱部',
      principal_name: '',
      advisor_name: '',
      advisor_phone: '',
      school_phone: '',
      circulation_members: [],
      default_lecturer_rate: 4500,
      default_concert_rate: 10000,
      fee_guide_memo: ''
    };
    ADV_STATE.roster = Array.isArray(rosRes.data) ? rosRes.data : [];
    ADV_STATE.collections = Array.isArray(colRes.data) ? colRes.data : [];
    ADV_STATE.documents = Array.isArray(docRes.data) ? docRes.data : [];
    if (!ADV_STATE.collections.some(c => c.id === ADV_STATE.selectedCollectionId)) {
      ADV_STATE.selectedCollectionId = ADV_STATE.collections[0]?.id || '';
    }
    ADV_STATE.loaded = true;
    applyAdvisorDocPrefillIfAny();
  } catch (err) {
    ADV_STATE.error = typeof formatErrorJP === 'function' ? formatErrorJP(err) : String(err?.message || err);
  } finally {
    ADV_STATE.loading = false;
  }
}

function applyAdvisorDocPrefillIfAny() {
  const pf = window.__ADV_DOC_PREFILL__;
  if (!pf) return false;
  delete window.__ADV_DOC_PREFILL__;
  const s = ADV_STATE.settings || {};
  if (pf.subTab === 'lecturer') {
    ADV_STATE.subTab = 'lecturer';
    ADV_STATE.lecturerDocId = '';
    const todayIso = typeof getTodayISO === 'function' ? getTodayISO() : new Date().toISOString().slice(0, 10);
    // 摘要から日付パターン（例: 10/30, 12/19（本番））を簡易抽出
    const raw = String(pf.summary || '');
    const tokens = raw.match(/\d{1,2}\/\d{1,2}(?:[（(][^）)]+[）)])?/g) || [];
    const sessions = tokens.length
      ? tokens.map(t => ({
          dateLabel: t.replace(/[（(][^）)]+[）)]/g, ''),
          kind: /本番/.test(t) ? 'concert' : 'normal',
          subLabel: ''
        }))
      : [{ dateLabel: '', kind: 'normal', subLabel: '' }];
    ADV_STATE.lecturerDraft = {
      title: raw || '特別講師 領収書',
      docDate: pf.date || todayIso,
      dateText: toWarekiDateText(pf.date || todayIso, { blankDay: true }),
      schoolName: s.school_name || '',
      clubName: s.club_name || '合唱部',
      lecturerName: pf.counterparty || '',
      purposeLabel: '特別講習交通費として',
      normalRate: Number(s.default_lecturer_rate) || 4500,
      concertRate: Number(s.default_concert_rate) || 10000,
      travelExtra: 0,
      sessions,
      linkedTxId: pf.linkedTxId || null
    };
    return true;
  }
  return false;
}

function createDefaultParentDraft(s = {}) {
  const todayIso = typeof getTodayISO === 'function' ? getTodayISO() : new Date().toISOString().slice(0, 10);
  return {
    docDate: todayIso,
    dateText: toWarekiDateText(todayIso),
    schoolName: s.school_name || '',
    clubName: s.club_name || '合唱部',
    principalName: s.principal_name || '',
    advisorName: s.advisor_name || '',
    contactPhone: s.school_phone || '',
    recipient: `${s.club_name || '合唱部'}保護者の皆様へ`,
    title: '〇〇のご案内',
    body: '時下、保護者の皆様におかれましては益々ご清祥のことと存じます。また、日ごろより本校の教育活動に、ご理解とご協力をいただきありがとうございます。\nさて合唱部において、下記のとおり実施することとなりました。ご理解とご協力をお願いいたします。',
    deadlineLine: '〇月〇日(〇)までに、〇,〇〇〇円を、お子様を通じて顧問までお願いいたします。',
    amount: 1000,
    purpose: '参加費用として',
    receiptDateText: toWarekiDateText(todayIso, { blankDay: true }),
    noteAboveCut: '※原符の押印はこちらで行います。',
    items: [
      { label: '場　所', value: '' },
      { label: '経　路', value: '' },
      { label: '日　程', value: '' }
    ],
    budgetSnapshot: null
  };
}

function createDefaultLecturerDraft(s = {}) {
  const todayIso = typeof getTodayISO === 'function' ? getTodayISO() : new Date().toISOString().slice(0, 10);
  return {
    title: '特別講師 出勤簿兼領収書',
    docDate: todayIso,
    dateText: toWarekiDateText(todayIso, { blankDay: true }),
    schoolName: s.school_name || '',
    clubName: s.club_name || '合唱部',
    lecturerName: '',
    purposeLabel: '特別講習交通費として',
    normalRate: Number(s.default_lecturer_rate) || 4500,
    concertRate: Number(s.default_concert_rate) || 10000,
    travelExtra: 0,
    sessions: [{ dateLabel: '', kind: 'normal', subLabel: '' }],
    linkedTxId: null
  };
}

function createDefaultKianDraft(s = {}) {
  const todayIso = typeof getTodayISO === 'function' ? getTodayISO() : new Date().toISOString().slice(0, 10);
  return {
    docDate: todayIso,
    kianDateText: toWarekiDateText(todayIso),
    deadlineDate: '',
    deadlineDateText: '',
    docNo: '',
    guide1: '',
    guide2: '',
    department: `${s.school_name || ''} ${s.club_name || '合唱部'}`.trim(),
    drafterName: s.advisor_name || '',
    phone: s.advisor_phone || s.school_phone || '',
    subject: '保護者会費徴収文書',
    target: `${s.club_name || '合唱部'}保護者あてに`,
    actionWord: '配付',
    submitMethod: '',
    attachments: '案１：1,2年生向け文書\n案２：3年生向け文書\n資料１：徴収名簿'
  };
}

function createDefaultCircDraft(s = {}) {
  return {
    title: `${s.club_name || '合唱部'}回覧（　/　 START）`,
    members: Array.isArray(s.circulation_members) && s.circulation_members.length ? [...s.circulation_members] : ['顧問1', '顧問2', '顧問3'],
    message: '【お知らせ】\nご確認・ご意見いただけたらと思います。'
  };
}

function ensureDraftsInitialized() {
  const s = ADV_STATE.settings || {};
  if (!ADV_STATE.parentDraft) ADV_STATE.parentDraft = createDefaultParentDraft(s);
  if (!ADV_STATE.lecturerDraft) ADV_STATE.lecturerDraft = createDefaultLecturerDraft(s);
  if (!ADV_STATE.kianDraft) ADV_STATE.kianDraft = createDefaultKianDraft(s);
  if (!ADV_STATE.circDraft) ADV_STATE.circDraft = createDefaultCircDraft(s);
}

// ----------------------------------------------------------------------------
// 3. モーダル群（顧問基本設定 / 顧問専用名簿 / 新規徴収・名簿作成）
// ----------------------------------------------------------------------------

function openAdvisorOfficeSettingsModal() {
  if (!ensureAdvisorAccessForDocs()) return;
  const s = ADV_STATE.settings || {};
  const circStr = Array.isArray(s.circulation_members) ? s.circulation_members.join(', ') : '';
  openModal(`
    <form id="adv-set-form" class="space-y-3">
      <div class="flex items-center justify-between gap-2">
        <h2 class="text-sm font-extrabold text-slate-900">⚙️ 顧問事務 基本設定（${ADV_STATE.selectedYear}年度）</h2>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 font-bold">×</button>
      </div>
      <div class="text-xs text-slate-500">ここで設定した学校名・校長名・顧問名・連絡先は、保護者文書・領収書・起案用紙へ自動差し込みされます（顧問専用DB保存）。</div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">学校名</label>
          <input id="adv-s-school" type="text" value="${esc(s.school_name || '')}" placeholder="例：神奈川県立〇〇高等学校" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">部活動名</label>
          <input id="adv-s-club" type="text" value="${esc(s.club_name || '合唱部')}" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">校長氏名</label>
          <input id="adv-s-principal" type="text" value="${esc(s.principal_name || '')}" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">主顧問氏名</label>
          <input id="adv-s-advisor" type="text" value="${esc(s.advisor_name || '')}" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">学校代表電話（保護者文書問合せ用）</label>
          <input id="adv-s-sphone" type="text" value="${esc(s.school_phone || '')}" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">起案者連絡先（起案用紙用）</label>
          <input id="adv-s-aphone" type="text" value="${esc(s.advisor_phone || '')}" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">講師デフォルト通常単価（円）</label>
          <input id="adv-s-nrate" type="number" min="0" value="${Number(s.default_lecturer_rate) || 4500}" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-right">
        </div>
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">講師デフォルト本番単価（円）</label>
          <input id="adv-s-crate" type="number" min="0" value="${Number(s.default_concert_rate) || 10000}" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-right">
        </div>
      </div>

      <div>
        <label class="block text-xs font-extrabold text-slate-700 mb-1">顧問回覧メンバー（カンマ区切り・先頭が「戻り」）</label>
        <input id="adv-s-circ" type="text" value="${esc(circStr)}" placeholder="例：〇〇, △△, □□" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
      </div>

      <div>
        <label class="block text-xs font-extrabold text-slate-700 mb-1">保護者会費・口座運用メモ（顧問引き継ぎ用）</label>
        <textarea id="adv-s-memo" rows="4" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">${esc(s.fee_guide_memo || '')}</textarea>
      </div>

      <div class="flex justify-end gap-2 pt-2 border-t border-slate-100">
        <button type="button" data-close-modal="1" class="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-extrabold">キャンセル</button>
        <button type="submit" id="adv-set-save" class="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-extrabold">保存する</button>
      </div>
    </form>
  `, root => {
    root.querySelector('#adv-set-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const btn = root.querySelector('#adv-set-save');
      if (btn) btn.disabled = true;
      try {
        const circ = String(root.querySelector('#adv-s-circ')?.value || '').split(/[,、，]/).map(x => x.trim()).filter(Boolean);
        const payload = {
          fiscal_year: ADV_STATE.selectedYear,
          school_name: String(root.querySelector('#adv-s-school')?.value || '').trim(),
          club_name: String(root.querySelector('#adv-s-club')?.value || '合唱部').trim() || '合唱部',
          principal_name: String(root.querySelector('#adv-s-principal')?.value || '').trim(),
          advisor_name: String(root.querySelector('#adv-s-advisor')?.value || '').trim(),
          school_phone: String(root.querySelector('#adv-s-sphone')?.value || '').trim(),
          advisor_phone: String(root.querySelector('#adv-s-aphone')?.value || '').trim(),
          default_lecturer_rate: Math.max(0, parseInt(root.querySelector('#adv-s-nrate')?.value || '4500', 10) || 4500),
          default_concert_rate: Math.max(0, parseInt(root.querySelector('#adv-s-crate')?.value || '10000', 10) || 10000),
          circulation_members: circ,
          fee_guide_memo: String(root.querySelector('#adv-s-memo')?.value || '').trim() || null
        };
        const { error } = await sb.from('advisor_office_settings').upsert(payload, { onConflict: 'fiscal_year' });
        if (error) throw error;
        ADV_STATE.parentDraft = null;
        ADV_STATE.lecturerDraft = null;
        ADV_STATE.kianDraft = null;
        ADV_STATE.circDraft = null;
        closeModal(true);
        await loadAdvisorDocsData(true);
        renderView();
        showToast('顧問事務の基本設定を保存しました', 'success');
      } catch (err) {
        if (btn) btn.disabled = false;
        showToast(`保存失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
      }
    });
  }, { wide: true });
}

function openAdvisorRosterModal() {
  if (!ensureAdvisorAccessForDocs()) return;
  const list = ADV_STATE.roster || [];
  openModal(`
    <div class="space-y-3">
      <div class="flex items-center justify-between gap-2">
        <h2 class="text-sm font-extrabold text-slate-900">👥 顧問専用 生徒・関係者名簿（${ADV_STATE.selectedYear}年度：${list.length}名）</h2>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 font-bold">×</button>
      </div>

      <form id="adv-ros-add" class="p-3 rounded-2xl bg-indigo-50 border border-indigo-200 grid grid-cols-2 sm:grid-cols-6 gap-1.5 items-end">
        <div>
          <label class="block text-[11px] font-bold text-slate-600">年</label>
          <input id="adv-r-grade" type="number" min="1" max="3" placeholder="1" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs">
        </div>
        <div>
          <label class="block text-[11px] font-bold text-slate-600">組</label>
          <input id="adv-r-cls" type="number" min="1" max="20" placeholder="1" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs">
        </div>
        <div>
          <label class="block text-[11px] font-bold text-slate-600">番号</label>
          <input id="adv-r-seat" type="number" min="1" max="60" placeholder="12" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs">
        </div>
        <div class="col-span-2 sm:col-span-1">
          <label class="block text-[11px] font-bold text-slate-600">氏名 *</label>
          <input id="adv-r-name" type="text" required placeholder="氏名" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-[11px] font-bold text-slate-600">区分</label>
          <select id="adv-r-grp" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs">
            <option value="member">部員</option>
            <option value="helper">助っ人</option>
            <option value="teacher">教員</option>
          </select>
        </div>
        <button type="submit" class="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-extrabold">＋ 追加</button>
      </form>

      <details class="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
        <summary class="text-xs font-extrabold text-slate-700 cursor-pointer">📋 Excelから一括貼り付け登録（タブ区切り：年・組・番号・氏名・パート）</summary>
        <div class="mt-2 space-y-2">
          <textarea id="adv-ros-paste" rows="4" placeholder="1	1	12	山田花子	S" class="w-full px-2.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-mono"></textarea>
          <button type="button" id="adv-ros-paste-btn" class="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-extrabold">貼り付けデータを一括登録</button>
        </div>
      </details>

      <div class="max-h-80 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-2xl bg-white">
        ${list.length === 0 ? '<div class="p-4 text-center text-xs text-slate-400">名簿がまだ登録されていません</div>' : list.map(m => `
          <div class="px-3 py-2 flex items-center justify-between gap-2 text-xs">
            <div class="flex items-center gap-2 min-w-0">
              <span class="font-mono text-slate-500 whitespace-nowrap">${m.grade ? `${m.grade}-${m.class_no || '?'}-${m.seat_no || '?'}` : (m.member_group === 'teacher' ? '教員' : '外部')}</span>
              <span class="font-extrabold text-slate-900 truncate">${esc(m.full_name)}</span>
              ${m.part ? `<span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-bold">${esc(m.part)}</span>` : ''}
              ${m.member_group === 'helper' ? '<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-bold">助っ人</span>' : ''}
            </div>
            <button type="button" data-del-ros="${esc(m.id)}" class="adv-ros-del px-2 py-1 rounded-lg bg-rose-50 text-rose-700 font-bold">削除</button>
          </div>
        `).join('')}
      </div>
    </div>
  `, root => {
    root.querySelector('#adv-ros-add')?.addEventListener('submit', async e => {
      e.preventDefault();
      const name = String(root.querySelector('#adv-r-name')?.value || '').trim();
      if (!name) return;
      try {
        const g = parseInt(root.querySelector('#adv-r-grade')?.value || '', 10);
        const c = parseInt(root.querySelector('#adv-r-cls')?.value || '', 10);
        const s = parseInt(root.querySelector('#adv-r-seat')?.value || '', 10);
        const { error } = await sb.from('advisor_roster').insert({
          fiscal_year: ADV_STATE.selectedYear,
          grade: Number.isFinite(g) ? g : null,
          class_no: Number.isFinite(c) ? c : null,
          seat_no: Number.isFinite(s) ? s : null,
          full_name: name,
          member_group: root.querySelector('#adv-r-grp')?.value || 'member'
        });
        if (error) throw error;
        await loadAdvisorDocsData(true);
        openAdvisorRosterModal();
        renderView();
      } catch (err) {
        showToast(`追加失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
      }
    });

    root.querySelector('#adv-ros-paste-btn')?.addEventListener('click', async () => {
      const text = String(root.querySelector('#adv-ros-paste')?.value || '').trim();
      if (!text) return;
      const rows = [];
      for (const line of text.split(/\r?\n/)) {
        const cols = line.split(/\t|,/).map(x => x.trim());
        if (cols.length < 4 || cols[0] === '年') continue;
        const name = cols[3];
        if (!name) continue;
        const g = parseInt(cols[0], 10);
        const c = parseInt(cols[1], 10);
        const s = parseInt(cols[2], 10);
        rows.push({
          fiscal_year: ADV_STATE.selectedYear,
          grade: Number.isFinite(g) ? g : null,
          class_no: Number.isFinite(c) ? c : null,
          seat_no: Number.isFinite(s) ? s : null,
          full_name: name,
          part: cols[4] || null,
          member_group: Number.isFinite(g) ? 'member' : 'teacher'
        });
      }
      if (!rows.length) { showToast('取り込める行がありません', 'warn'); return; }
      try {
        const { error } = await sb.from('advisor_roster').insert(rows);
        if (error) throw error;
        await loadAdvisorDocsData(true);
        openAdvisorRosterModal();
        renderView();
        showToast(`${rows.length}名を名簿登録しました`, 'success');
      } catch (err) {
        showToast(`一括登録失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
      }
    });

    root.querySelectorAll('.adv-ros-del').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('名簿から削除しますか？')) return;
        const { error } = await sb.from('advisor_roster').delete().eq('id', btn.dataset.delRos);
        if (error) {
          showToast(`削除失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(error) : error.message}`, 'error');
          return;
        }
        await loadAdvisorDocsData(true);
        openAdvisorRosterModal();
        renderView();
      });
    });
  }, { wide: true });
}

function openNewCollectionModal() {
  if (!ensureAdvisorAccessForDocs()) return;
  const todayIso = typeof getTodayISO === 'function' ? getTodayISO() : new Date().toISOString().slice(0, 10);
  openModal(`
    <form id="adv-col-new-form" class="space-y-3">
      <div class="flex items-center justify-between gap-2">
        <h2 class="text-sm font-extrabold text-slate-900">➕ 新しい徴収・名簿シートを作成</h2>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 font-bold">×</button>
      </div>
      <div>
        <label class="block text-xs font-extrabold text-slate-700 mb-1">シート名 *</label>
        <input id="adv-cn-title" type="text" required placeholder="例：06徴収_演奏会チケット / 20261103公欠届" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
      </div>
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">種別</label>
          <select id="adv-cn-kind" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="collection">💰 集金・徴収チェック</option>
            <option value="conference">👪 保護者懇談会（出席/見学/委任状）</option>
            <option value="official_absence">📄 公欠届名簿</option>
            <option value="event_list">🎤 大会参加・パート名簿</option>
            <option value="distribution">✉️ 文書配布チェック</option>
          </select>
        </div>
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">単価（集金時・円）</label>
          <input id="adv-cn-unit" type="number" min="0" value="0" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-right">
        </div>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">対象メンバー</label>
          <select id="adv-cn-scope" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="active_members">現役部員（全員）</option>
            <option value="all_with_helpers">部員＋助っ人全員</option>
            <option value="grade1">1年生のみ</option>
            <option value="grade12">1・2年生のみ</option>
            <option value="grade3">3年生のみ</option>
          </select>
        </div>
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">日付</label>
          <input id="adv-cn-date" type="date" value="${esc(todayIso)}" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
      </div>
      <div class="flex justify-end gap-2 pt-2 border-t border-slate-100">
        <button type="button" data-close-modal="1" class="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-extrabold">キャンセル</button>
        <button type="submit" class="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-extrabold">作成する</button>
      </div>
    </form>
  `, root => {
    root.querySelector('#adv-col-new-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const title = String(root.querySelector('#adv-cn-title')?.value || '').trim();
      const kind = root.querySelector('#adv-cn-kind')?.value || 'collection';
      const unit_amount = Math.max(0, parseInt(root.querySelector('#adv-cn-unit')?.value || '0', 10) || 0);
      const scope = root.querySelector('#adv-cn-scope')?.value || 'active_members';
      const event_date = root.querySelector('#adv-cn-date')?.value || null;
      const roster = (ADV_STATE.roster || []).filter(m => {
        if (scope === 'active_members') return m.member_group === 'member' && m.is_active !== false;
        if (scope === 'all_with_helpers') return (m.member_group === 'member' || m.member_group === 'helper') && m.is_active !== false;
        if (scope === 'grade1') return m.member_group === 'member' && Number(m.grade) === 1;
        if (scope === 'grade12') return m.member_group === 'member' && (Number(m.grade) === 1 || Number(m.grade) === 2);
        if (scope === 'grade3') return m.member_group === 'member' && Number(m.grade) === 3;
        return true;
      });
      const columns_config = kind === 'collection'
        ? [{ key: 'distributed', label: '文書配布', type: 'bool' }, { key: 'paid', label: '集金済', type: 'bool' }, { key: 'receipt', label: '領収書', type: 'bool' }, { key: 'delivered', label: '受取済', type: 'bool' }]
        : (kind === 'conference'
          ? [{ key: 'attend', label: '出席票', type: 'bool' }, { key: 'visit', label: '部活見学', type: 'bool' }, { key: 'proxy', label: '委任状', type: 'bool' }]
          : (kind === 'event_list'
            ? [{ key: 'part', label: 'パート', type: 'text' }]
            : (kind === 'distribution'
              ? [{ key: 'distributed', label: '配布済', type: 'bool' }]
              : [])));
      const entries = roster.map(m => ({
        roster_id: m.id,
        grade: m.grade,
        class_no: m.class_no,
        seat_no: m.seat_no,
        full_name: m.full_name,
        part: m.part || '',
        distributed: false,
        paid: false,
        receipt: false,
        delivered: false,
        attend: false,
        visit: false,
        proxy: false,
        note: ''
      }));
      try {
        const { data, error } = await sb.from('advisor_collections').insert({
          fiscal_year: ADV_STATE.selectedYear,
          title,
          kind,
          event_date,
          unit_amount,
          columns_config,
          entries
        }).select().single();
        if (error) throw error;
        ADV_STATE.selectedCollectionId = data.id;
        closeModal(true);
        await loadAdvisorDocsData(true);
        renderView();
        showToast('シートを作成しました', 'success');
      } catch (err) {
        showToast(`作成失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
      }
    });
  });
}

// ----------------------------------------------------------------------------
// 4. メイン画面レンダラー ＆ イベントバインド
// ----------------------------------------------------------------------------

function renderAdvisorDocsView() {
  if (!ensureAdvisorAccessForDocs()) {
    return '<div class="p-6 rounded-3xl bg-white border border-slate-200 text-center text-xs text-slate-500">顧問アカウント専用画面です。</div>';
  }
  if (!ADV_STATE.loaded && !ADV_STATE.error) {
    return `
      <div class="p-6 rounded-3xl bg-white border border-slate-200 text-center space-y-2">
        <div class="text-sm font-extrabold text-slate-700">🔒 顧問事務データを読み込んでいます…</div>
        <div class="text-xs text-slate-400">顧問専用RLSで保護されたデータを取得しています</div>
      </div>
    `;
  }
  if (ADV_STATE.error) {
    return `
      <div class="p-5 rounded-3xl bg-rose-50 border border-rose-200 space-y-2">
        <div class="text-sm font-extrabold text-rose-800">⚠️ データの取得に失敗しました</div>
        <div class="text-xs text-rose-700">${esc(ADV_STATE.error)}</div>
        <div class="text-xs text-slate-600">Supabase SQL Editor で <code>supabase/migrations/20261230060000_v20_122_advisor_office_and_accounting.sql</code> が適用済みかご確認ください。</div>
        <button type="button" id="adv-retry-btn" class="px-3 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-extrabold">再試行</button>
      </div>
    `;
  }

  ensureDraftsInitialized();
  const s = ADV_STATE.settings || {};
  const fy = Number(ADV_STATE.selectedYear) || getDefaultAdvisorFiscalYear();
  const years = [...new Set([fy, getDefaultAdvisorFiscalYear(), 2026, 2025])].sort((a, b) => b - a);

  return `
    <div class="space-y-3">
      <!-- ヘッダー -->
      <section class="p-3.5 rounded-3xl bg-gradient-to-br from-navy-900 to-slate-900 text-white shadow-sm space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <h2 class="text-base font-extrabold">🔒 顧問事務・文書作成</h2>
            <select id="adv-year-sel" class="px-2.5 py-1 rounded-xl bg-white/15 text-white text-xs font-extrabold border border-white/20">
              ${years.map(y => `<option value="${y}" class="text-slate-900" ${y === fy ? 'selected' : ''}>${y}年度</option>`).join('')}
            </select>
          </div>
          <div class="flex items-center gap-1.5">
            <button type="button" id="adv-roster-btn" class="px-2.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-extrabold">👥 名簿 (${ADV_STATE.roster.length})</button>
            <button type="button" id="adv-settings-btn" class="px-2.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-navy-950 text-xs font-extrabold">⚙️ 基本設定</button>
          </div>
        </div>

        <div class="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          ${[
            { id: 'collections', label: `📋 徴収・名簿 (${ADV_STATE.collections.length})` },
            { id: 'parent', label: '✉️ 保護者文書生成' },
            { id: 'lecturer', label: '🎓 講師出勤簿・領収書' },
            { id: 'kian', label: '🏛️ 起案・回覧表' }
          ].map(t => `
            <button type="button" data-adv-sub="${t.id}"
              class="adv-sub-tab px-3 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap transition ${ADV_STATE.subTab === t.id ? 'bg-white text-navy-900 shadow-sm' : 'bg-white/10 text-slate-100 hover:bg-white/20'}">
              ${t.label}
            </button>
          `).join('')}
        </div>
      </section>

      ${ADV_STATE.subTab === 'collections' ? renderCollectionsSubTab() : ''}
      ${ADV_STATE.subTab === 'parent' ? renderParentDocsSubTab(s) : ''}
      ${ADV_STATE.subTab === 'lecturer' ? renderLecturerSubTab(s) : ''}
      ${ADV_STATE.subTab === 'kian' ? renderKianSubTab(s) : ''}
    </div>
  `;
}

function renderCollectionsSubTab() {
  const cols = ADV_STATE.collections || [];
  const cur = cols.find(c => c.id === ADV_STATE.selectedCollectionId) || cols[0] || null;
  const stats = cur ? computeCollectionStats(cur) : null;
  const columns = cur && Array.isArray(cur.columns_config) ? cur.columns_config : [];
  const entries = cur && Array.isArray(cur.entries) ? cur.entries : [];

  return `
    <section class="p-3.5 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 flex-wrap flex-1 min-w-0">
          <select id="adv-col-sel" class="flex-1 min-w-[200px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-extrabold">
            ${cols.length === 0 ? '<option value="">（シートがありません）</option>' : cols.map(c => `<option value="${esc(c.id)}" ${cur && c.id === cur.id ? 'selected' : ''}>[${esc(ADV_DOC_KINDS[c.kind] || c.kind)}] ${esc(c.title)}</option>`).join('')}
          </select>
        </div>
        <button type="button" id="adv-col-new-btn" class="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">＋ 新規シート</button>
      </div>

      ${!cur ? '<div class="p-6 text-center text-xs text-slate-400">「＋ 新規シート」から集金・懇談会・公欠届の名簿を作成してください。</div>' : `
        <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div class="space-y-0.5 text-xs">
            <div class="font-extrabold text-slate-900">${esc(cur.title)} <span class="font-bold text-slate-500">（対象 ${stats.targetCount} 名${cur.unit_amount ? ` ／ 単価 ¥${advFmtYen(cur.unit_amount)}` : ''}）</span>${cur.linked_accounting_tx_id ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">会計記帳済</span>' : ''}</div>
            <div id="adv-col-stats-summary">
            ${cur.kind === 'collection' ? `
              <div class="text-emerald-700 font-extrabold">
                集金済 ${stats.paidCount} / ${stats.targetCount} 名（回収済 ¥${advFmtYen(stats.collectedTotal)} ／ 未納 ${stats.unpaidCount} 名）
              </div>
            ` : (cur.kind === 'conference' ? `
              <div class="text-indigo-700 font-extrabold">出席票 ${stats.attendedCount} 名 ／ 委任状 ${stats.proxyCount} 名</div>
            ` : '')}
            </div>
            ${cur.note ? `<div class="text-slate-500">${esc(cur.note)}</div>` : ''}
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            ${cur.kind === 'collection' ? `
              <button type="button" id="adv-col-to-acc-btn" class="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold">💰 回収額を会計へ記帳</button>
              <button type="button" id="adv-col-to-doc-btn" class="px-2.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-extrabold">✉️ 保護者文書を作成</button>
            ` : ''}
            <button type="button" id="adv-col-print-btn" class="px-2.5 py-1.5 rounded-xl bg-slate-800 text-white text-xs font-extrabold">🖨️ A4印刷</button>
            <button type="button" id="adv-col-del-btn" class="px-2.5 py-1.5 rounded-xl bg-rose-50 text-rose-700 text-xs font-bold">🗑️</button>
          </div>
        </div>

        <div class="overflow-x-auto border border-slate-200 rounded-2xl">
          <table class="w-full text-xs border-collapse">
            <thead class="bg-slate-100 text-slate-700">
              <tr>
                <th class="p-2 text-left whitespace-nowrap">年-組-番</th>
                <th class="p-2 text-left whitespace-nowrap">氏名</th>
                ${columns.map(c => `<th class="p-2 text-center whitespace-nowrap">${esc(c.label)}</th>`).join('')}
                <th class="p-2 text-left">備考</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${entries.map((e, idx) => `
                <tr class="${e.paid ? 'bg-emerald-50/40' : ''}">
                  <td class="p-2 font-mono text-slate-500 whitespace-nowrap">${e.grade ? `${e.grade}-${e.class_no || '?'}-${e.seat_no || '?'}` : '—'}</td>
                  <td class="p-2 font-extrabold text-slate-900 whitespace-nowrap">${esc(e.full_name || '')}</td>
                  ${columns.map(c => {
                    if (c.type === 'bool') {
                      return `<td class="p-2 text-center"><input type="checkbox" class="adv-col-chk w-4 h-4 accent-indigo-600" data-idx="${idx}" data-key="${esc(c.key)}" ${e[c.key] ? 'checked' : ''}></td>`;
                    }
                    return `<td class="p-1.5"><input type="text" class="adv-col-txt w-20 px-1.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs" data-idx="${idx}" data-key="${esc(c.key)}" value="${esc(e[c.key] || '')}"></td>`;
                  }).join('')}
                  <td class="p-1.5"><input type="text" class="adv-col-txt w-28 px-1.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs" data-idx="${idx}" data-key="note" value="${esc(e.note || '')}"></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `}
    </section>
  `;
}

function renderParentDocsSubTab(s) {
  const d = ADV_STATE.parentDraft;
  const savedDocs = (ADV_STATE.documents || []).filter(x => ['parent_fee', 'parent_notice', 'parent_budget'].includes(x.doc_type));
  return `
    <section class="p-3.5 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 flex-wrap">
          ${[
            { id: 'parent_fee', label: '💰 集金案内（原符・領収書付）' },
            { id: 'parent_notice', label: '📢 行事・練習案内' },
            { id: 'parent_budget', label: '📊 保護者会費・予算決算案内' }
          ].map(t => `
            <button type="button" data-pdoc-type="${t.id}" class="adv-pdoc-type px-3 py-1.5 rounded-xl text-xs font-extrabold ${ADV_STATE.parentDocType === t.id ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'}">${t.label}</button>
          `).join('')}
        </div>
        <div class="flex items-center gap-1.5 flex-wrap">
          ${ADV_STATE.parentDocType === 'parent_budget' ? '<button type="button" id="adv-pdoc-load-acc" class="px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-extrabold">📥 会計データを差込</button>' : ''}
          ${ADV_STATE.parentDocId ? '<button type="button" id="adv-pdoc-new" class="px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">＋ 新規</button>' : ''}
          <button type="button" id="adv-pdoc-save" class="px-3 py-1.5 rounded-xl bg-slate-800 text-white text-xs font-extrabold">${ADV_STATE.parentDocId ? '💾 上書き保存' : '💾 履歴保存'}</button>
          <button type="button" id="adv-pdoc-print" class="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">🖨️ A4印刷 / PDF</button>
        </div>
      </div>

      ${savedDocs.length ? `
        <div class="flex items-center gap-2 text-xs">
          <span class="font-bold text-slate-500 whitespace-nowrap">保存済文書：</span>
          <select id="adv-pdoc-history" class="flex-1 min-w-0 w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="">（保存済みから呼び出す…）</option>
            ${savedDocs.map(doc => `<option value="${esc(doc.id)}" ${doc.id === ADV_STATE.parentDocId ? 'selected' : ''}>${esc(doc.doc_date || '')} ${esc(doc.title)}</option>`).join('')}
          </select>
          ${ADV_STATE.parentDocId ? '<button type="button" id="adv-pdoc-del" class="px-2.5 py-1.5 rounded-xl bg-rose-50 text-rose-700 text-xs font-bold">🗑️</button>' : ''}
        </div>
      ` : ''}

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-0.5">日付表記</label>
          <input id="adv-p-date" type="text" value="${esc(d.dateText || '')}" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-0.5">宛名</label>
          <input id="adv-p-recip" type="text" value="${esc(d.recipient || '')}" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-0.5">件名</label>
          <input id="adv-p-title" type="text" value="${esc(d.title || '')}" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
      </div>

      <div>
        <label class="block text-xs font-bold text-slate-600 mb-0.5">本文（改行で段落分け）</label>
        <textarea id="adv-p-body" rows="4" class="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">${esc(d.body || '')}</textarea>
      </div>

      ${ADV_STATE.parentDocType === 'parent_fee' ? `
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 p-3 rounded-2xl bg-indigo-50/60 border border-indigo-200">
          <div class="sm:col-span-3">
            <label class="block text-xs font-bold text-slate-700 mb-0.5">納入案内行（下線強調）</label>
            <input id="adv-p-deadline" type="text" value="${esc(d.deadlineLine || '')}" class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-700 mb-0.5">領収書金額（円）</label>
            <input id="adv-p-amount" type="number" min="0" value="${Number(d.amount) || 0}" class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-right">
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-700 mb-0.5">但し書き</label>
            <input id="adv-p-purpose" type="text" value="${esc(d.purpose || '')}" class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-700 mb-0.5">領収書日付表記</label>
            <input id="adv-p-rdate" type="text" value="${esc(d.receiptDateText || '')}" class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
          </div>
        </div>
      ` : ''}

      ${ADV_STATE.parentDocType === 'parent_notice' ? `
        <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
          <div class="flex items-center justify-between">
            <span class="text-xs font-extrabold text-slate-700">記書き項目（場所・経路・日程など）</span>
            <button type="button" id="adv-p-add-item" class="px-2 py-1 rounded-lg bg-indigo-600 text-white text-xs font-bold">＋ 項目追加</button>
          </div>
          ${(d.items || []).map((it, idx) => `
            <div class="flex items-start gap-1.5">
              <input type="text" class="adv-p-it-lbl w-24 shrink-0 min-w-0 px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold" data-idx="${idx}" value="${esc(it.label || '')}" placeholder="見出し">
              <textarea rows="2" class="adv-p-it-val flex-1 min-w-0 px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs" data-idx="${idx}" placeholder="内容">${esc(it.value || '')}</textarea>
              <button type="button" class="adv-p-it-del shrink-0 px-2 py-1.5 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold" data-idx="${idx}">×</button>
            </div>
          `).join('')}
        </div>
      ` : ''}

      <div class="p-3 sm:p-5 rounded-2xl bg-slate-100 border border-slate-200 overflow-x-auto">
        <div id="adv-parent-preview" class="mx-auto bg-white shadow-sm border border-slate-300 p-6" style="min-width:640px;max-width:794px;">
          ${buildParentDocumentHTML(ADV_STATE.parentDocType, d, s)}
        </div>
      </div>
    </section>
  `;
}

function renderLecturerSubTab(s) {
  const d = ADV_STATE.lecturerDraft;
  const calc = computeLecturerReceiptSummary(d);
  const saved = (ADV_STATE.documents || []).filter(x => x.doc_type === 'lecturer_receipt');

  return `
    <section class="p-3.5 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="text-sm font-extrabold text-slate-900">🎓 特別講師 出勤簿兼領収書（合計：<span id="adv-lec-total-val">${advFmtYen(calc.total)}</span> 円）${d.linkedTxId ? '<span class="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">会計連携済</span>' : ''}</div>
        <div class="flex items-center gap-1.5 flex-wrap">
          <button type="button" id="adv-lec-to-acc" class="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold">💰 会計(謝礼)へ記帳</button>
          ${ADV_STATE.lecturerDocId ? '<button type="button" id="adv-lec-new" class="px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">＋ 新規</button>' : ''}
          <button type="button" id="adv-lec-save" class="px-3 py-1.5 rounded-xl bg-slate-800 text-white text-xs font-extrabold">${ADV_STATE.lecturerDocId ? '💾 上書き保存' : '💾 履歴保存'}</button>
          <button type="button" id="adv-lec-print" class="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">🖨️ A4印刷 / PDF</button>
        </div>
      </div>

      ${saved.length ? `
        <div class="flex items-center gap-2 text-xs">
          <select id="adv-lec-history" class="flex-1 min-w-0 w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="">（保存済み領収書から呼び出す…）</option>
            ${saved.map(doc => `<option value="${esc(doc.id)}" ${doc.id === ADV_STATE.lecturerDocId ? 'selected' : ''}>${esc(doc.doc_date || '')} ${esc(doc.title)}</option>`).join('')}
          </select>
          ${ADV_STATE.lecturerDocId ? '<button type="button" id="adv-lec-del" class="px-2.5 py-1.5 rounded-xl bg-rose-50 text-rose-700 text-xs font-bold">🗑️</button>' : ''}
        </div>
      ` : ''}

      <div class="grid grid-cols-2 sm:grid-cols-5 gap-2">
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-0.5">講師氏名</label>
          <input id="adv-l-name" type="text" value="${esc(d.lecturerName || '')}" placeholder="例：〇〇 〇〇" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-0.5">通常単価（円）</label>
          <input id="adv-l-nrate" type="number" min="0" value="${Number(d.normalRate) || 0}" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-right">
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-0.5">本番単価（円）</label>
          <input id="adv-l-crate" type="number" min="0" value="${Number(d.concertRate) || 0}" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-right">
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-0.5">交通費加算（円）</label>
          <input id="adv-l-travel" type="number" min="0" value="${Number(d.travelExtra) || 0}" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-right">
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-0.5">領収書日付</label>
          <input id="adv-l-date" type="text" value="${esc(d.dateText || '')}" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
      </div>

      <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
        <div class="flex items-center justify-between">
          <span class="text-xs font-extrabold text-slate-700">活動日一覧（<span id="adv-lec-count-val">通常 ${calc.normalCount}回 / 本番 ${calc.concertCount}回${calc.customCount ? ` / 個別 ${calc.customCount}回` : ''}</span>）</span>
          <button type="button" id="adv-l-add-sess" class="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-xs font-bold">＋ 活動日を追加</button>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          ${(d.sessions || []).map((sess, idx) => `
            <div class="flex flex-wrap items-center gap-1.5 bg-white p-1.5 rounded-xl border border-slate-200">
              <input type="text" class="adv-l-sdate w-24 shrink-0 min-w-0 px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold" data-idx="${idx}" value="${esc(sess.dateLabel || '')}" placeholder="例：11/6">
              <select class="adv-l-skind min-w-0 px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold" data-idx="${idx}">
                <option value="normal" ${sess.kind === 'normal' ? 'selected' : ''}>通常</option>
                <option value="concert" ${sess.kind === 'concert' ? 'selected' : ''}>本番</option>
                <option value="custom" ${sess.kind === 'custom' ? 'selected' : ''}>個別金額</option>
              </select>
              ${sess.kind === 'custom' ? `<input type="number" class="adv-l-samt w-20 shrink-0 min-w-0 px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs text-right" data-idx="${idx}" value="${Number(sess.customAmount) || 0}">` : ''}
              <button type="button" class="adv-l-sdel ml-auto shrink-0 px-2 py-1 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold" data-idx="${idx}">×</button>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="p-3 sm:p-5 rounded-2xl bg-slate-100 border border-slate-200 overflow-x-auto">
        <div id="adv-lecturer-preview" class="mx-auto bg-white shadow-sm border border-slate-300 p-6" style="min-width:640px;max-width:794px;">
          ${buildLecturerReceiptHTML(d, s)}
        </div>
      </div>
    </section>
  `;
}

function renderKianSubTab(s) {
  const mode = ADV_STATE.kianMode;
  const k = ADV_STATE.kianDraft;
  const c = ADV_STATE.circDraft;
  const activeId = mode === 'kian' ? ADV_STATE.kianDocId : ADV_STATE.circDocId;
  const savedKc = (ADV_STATE.documents || []).filter(x => x.doc_type === mode);
  return `
    <section class="p-3.5 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-1.5">
          <button type="button" data-kmode="kian" class="adv-kmode-btn px-3 py-1.5 rounded-xl text-xs font-extrabold ${mode === 'kian' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'}">🏛️ 校内起案用紙</button>
          <button type="button" data-kmode="circulation" class="adv-kmode-btn px-3 py-1.5 rounded-xl text-xs font-extrabold ${mode === 'circulation' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'}">🔁 顧問回覧表</button>
        </div>
        <div class="flex items-center gap-1.5 flex-wrap">
          ${activeId ? '<button type="button" id="adv-kc-new" class="px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">＋ 新規</button>' : ''}
          <button type="button" id="adv-kc-save" class="px-3 py-1.5 rounded-xl bg-slate-800 text-white text-xs font-extrabold">${activeId ? '💾 上書き保存' : '💾 履歴保存'}</button>
          <button type="button" id="adv-kc-print" class="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">🖨️ A4印刷 / PDF</button>
        </div>
      </div>

      ${savedKc.length ? `
        <div class="flex items-center gap-2 text-xs">
          <span class="font-bold text-slate-500 whitespace-nowrap">保存済：</span>
          <select id="adv-kc-history" class="flex-1 min-w-0 w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="">（保存済みから呼び出す…）</option>
            ${savedKc.map(doc => `<option value="${esc(doc.id)}" ${doc.id === activeId ? 'selected' : ''}>${esc(doc.doc_date || '')} ${esc(doc.title)}</option>`).join('')}
          </select>
          ${activeId ? '<button type="button" id="adv-kc-del" class="px-2.5 py-1.5 rounded-xl bg-rose-50 text-rose-700 text-xs font-bold">🗑️</button>' : ''}
        </div>
      ` : ''}

      ${mode === 'kian' ? `
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-0.5">件名</label>
            <input id="adv-k-subj" type="text" value="${esc(k.subject || '')}" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-0.5">起案日</label>
            <input id="adv-k-date" type="text" value="${esc(k.kianDateText || '')}" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-0.5">処理期限</label>
            <input id="adv-k-limit" type="text" value="${esc(k.deadlineDateText || '')}" placeholder="例：令和8年7月10日" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-0.5">対象（別紙を〜）</label>
            <input id="adv-k-target" type="text" value="${esc(k.target || '')}" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-0.5">○囲みする動詞</label>
            <select id="adv-k-act" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
              ${KIAN_ACTION_WORDS.map(w => `<option value="${w}" ${k.actionWord === w ? 'selected' : ''}>${w}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-0.5">提出方法（その他）</label>
            <input id="adv-k-method" type="text" value="${esc(k.submitMethod || '')}" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          </div>
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-0.5">添付資料リスト</label>
          <textarea id="adv-k-att" rows="3" class="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">${esc(k.attachments || '')}</textarea>
        </div>
        <div class="p-3 sm:p-5 rounded-2xl bg-slate-100 border border-slate-200 overflow-x-auto">
          <div id="adv-kc-preview" class="mx-auto bg-white shadow-sm border border-slate-300 p-5" style="min-width:640px;max-width:794px;">
            ${buildKianDocumentHTML(k, s)}
          </div>
        </div>
      ` : `
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-0.5">回覧タイトル</label>
            <input id="adv-c-title" type="text" value="${esc(c.title || '')}" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-0.5">回覧メンバー（カンマ区切り）</label>
            <input id="adv-c-members" type="text" value="${esc((c.members || []).join(', '))}" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          </div>
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-0.5">回覧メッセージ</label>
          <textarea id="adv-c-msg" rows="3" class="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">${esc(c.message || '')}</textarea>
        </div>
        <div class="p-3 sm:p-5 rounded-2xl bg-slate-100 border border-slate-200 overflow-x-auto">
          <div id="adv-kc-preview" class="mx-auto bg-white shadow-sm border border-slate-300 p-5" style="min-width:640px;max-width:794px;">
            ${buildCirculationHTML(c, s)}
          </div>
        </div>
      `}
    </section>
  `;
}

function bindAdvisorDocsView() {
  if (!ensureAdvisorAccessForDocs()) {
    ui.tab = 'today';
    renderView();
    return;
  }
  if (!ADV_STATE.loaded && !ADV_STATE.loading && !ADV_STATE.error) {
    loadAdvisorDocsData(false).then(() => {
      if (ui.tab === 'advisorDocs') renderView();
    });
    return;
  }
  const pfFy = window.__ADV_DOC_PREFILL__?.fiscalYear ? Number(window.__ADV_DOC_PREFILL__.fiscalYear) : null;
  if (pfFy && Number.isFinite(pfFy) && pfFy !== Number(ADV_STATE.selectedYear)) {
    ADV_STATE.selectedYear = pfFy;
    ADV_STATE.selectedCollectionId = '';
    ADV_STATE.parentDocId = '';
    ADV_STATE.parentDraft = null;
    ADV_STATE.lecturerDocId = '';
    ADV_STATE.lecturerDraft = null;
    ADV_STATE.kianDocId = '';
    ADV_STATE.kianDraft = null;
    ADV_STATE.circDocId = '';
    ADV_STATE.circDraft = null;
    loadAdvisorDocsData(true).then(() => {
      if (ui.tab === 'advisorDocs') renderView();
    });
    return;
  }
  if (applyAdvisorDocPrefillIfAny()) {
    renderView();
    return;
  }

  document.getElementById('adv-retry-btn')?.addEventListener('click', async () => {
    await loadAdvisorDocsData(true);
    renderView();
  });

  document.getElementById('adv-year-sel')?.addEventListener('change', async e => {
    ADV_STATE.selectedYear = parseInt(e.target.value, 10) || getDefaultAdvisorFiscalYear();
    ADV_STATE.selectedCollectionId = '';
    ADV_STATE.parentDocId = '';
    ADV_STATE.parentDraft = null;
    ADV_STATE.lecturerDocId = '';
    ADV_STATE.lecturerDraft = null;
    ADV_STATE.kianDocId = '';
    ADV_STATE.kianDraft = null;
    ADV_STATE.circDocId = '';
    ADV_STATE.circDraft = null;
    await loadAdvisorDocsData(true);
    renderView();
  });

  document.getElementById('adv-settings-btn')?.addEventListener('click', openAdvisorOfficeSettingsModal);
  document.getElementById('adv-roster-btn')?.addEventListener('click', openAdvisorRosterModal);

  document.querySelectorAll('.adv-sub-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      ADV_STATE.subTab = btn.dataset.advSub || 'collections';
      renderView();
    });
  });

  const s = ADV_STATE.settings || {};

  // --- 1. 徴収・名簿タブ ---
  document.getElementById('adv-col-new-btn')?.addEventListener('click', openNewCollectionModal);
  document.getElementById('adv-col-sel')?.addEventListener('change', e => {
    ADV_STATE.selectedCollectionId = e.target.value;
    renderView();
  });

  const curCol = (ADV_STATE.collections || []).find(c => c.id === ADV_STATE.selectedCollectionId) || ADV_STATE.collections[0] || null;
  if (curCol && ADV_STATE.subTab === 'collections') {
    const persistEntries = async () => {
      const { error } = await sb.from('advisor_collections').update({ entries: curCol.entries }).eq('id', curCol.id);
      if (error) {
        showToast(`保存失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(error) : error.message}`, 'error');
        return false;
      }
      return true;
    };
    const updateCollectionStatsUI = () => {
      const statsBox = document.getElementById('adv-col-stats-summary');
      if (!statsBox) return;
      const st = computeCollectionStats(curCol);
      statsBox.innerHTML = curCol.kind === 'collection'
        ? `<div class="text-emerald-700 font-extrabold">集金済 ${st.paidCount} / ${st.targetCount} 名（回収済 ¥${advFmtYen(st.collectedTotal)} ／ 未納 ${st.unpaidCount} 名）</div>`
        : (curCol.kind === 'conference'
          ? `<div class="text-indigo-700 font-extrabold">出席票 ${st.attendedCount} 名 ／ 委任状 ${st.proxyCount} 名</div>`
          : '');
    };
    document.querySelectorAll('.adv-col-chk').forEach(chk => {
      chk.addEventListener('change', async () => {
        const idx = parseInt(chk.dataset.idx, 10);
        const key = chk.dataset.key;
        if (curCol.entries[idx]) {
          const prev = Boolean(curCol.entries[idx][key]);
          const next = Boolean(chk.checked);
          curCol.entries[idx][key] = next;
          const tr = chk.closest('tr');
          if (tr && key === 'paid') tr.classList.toggle('bg-emerald-50/40', next);
          updateCollectionStatsUI();
          const ok = await persistEntries();
          if (!ok) {
            curCol.entries[idx][key] = prev;
            chk.checked = prev;
            if (tr && key === 'paid') tr.classList.toggle('bg-emerald-50/40', prev);
            updateCollectionStatsUI();
          }
        }
      });
    });
    document.querySelectorAll('.adv-col-txt').forEach(inp => {
      inp.addEventListener('change', async () => {
        const idx = parseInt(inp.dataset.idx, 10);
        const key = inp.dataset.key;
        if (curCol.entries[idx]) {
          const prev = curCol.entries[idx][key] ?? '';
          curCol.entries[idx][key] = inp.value;
          if (key === 'amount') updateCollectionStatsUI();
          const ok = await persistEntries();
          if (!ok) {
            curCol.entries[idx][key] = prev;
            inp.value = prev;
            if (key === 'amount') updateCollectionStatsUI();
          }
        }
      });
    });
    document.getElementById('adv-col-print-btn')?.addEventListener('click', () => {
      const html = buildCollectionPrintHTML(curCol, s);
      if (typeof printHtmlViaPrintRoot === 'function') printHtmlViaPrintRoot(html, curCol.title);
      else window.print();
    });
    document.getElementById('adv-col-del-btn')?.addEventListener('click', async () => {
      if (!confirm(`シート「${curCol.title}」を削除しますか？`)) return;
      const { error } = await sb.from('advisor_collections').delete().eq('id', curCol.id);
      if (error) {
        showToast(`削除失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(error) : error.message}`, 'error');
        return;
      }
      await loadAdvisorDocsData(true);
      renderView();
      showToast('シートを削除しました', 'success');
    });
    document.getElementById('adv-col-to-acc-btn')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      const stats = computeCollectionStats(curCol);
      if (stats.collectedTotal <= 0) { showToast('集金済みの金額が0円です', 'warn'); return; }
      const dupWarn = curCol.linked_accounting_tx_id ? '⚠️ このシートは既に会計へ記帳済みです。\n重複して追加記帳しますか？\n\n' : '';
      if (!confirm(`${dupWarn}「${curCol.title}」の回収済合計 ¥${advFmtYen(stats.collectedTotal)}（${stats.paidCount}名分）を会計（雑収入）へ記帳しますか？`)) return;
      if (btn) btn.disabled = true;
      try {
        if (typeof window.quickInsertAccountingFromAdvisorDocs !== 'function') throw new Error('会計モジュールが未読込です');
        const { book, tx } = await window.quickInsertAccountingFromAdvisorDocs({
          fiscalYear: ADV_STATE.selectedYear,
          type: 'income',
          categoryHint: '雑収入',
          amount: stats.collectedTotal,
          summary: `${curCol.title} 集金（${stats.paidCount}名分）`,
          date: curCol.event_date || undefined
        });
        const { error: linkErr } = await sb.from('advisor_collections').update({ linked_accounting_tx_id: tx.id }).eq('id', curCol.id);
        if (linkErr) {
          showToast(`会計への記帳は完了しましたが、連携記録の保存に失敗しました：${linkErr.message}`, 'warn');
        } else {
          curCol.linked_accounting_tx_id = tx.id;
          showToast(`「${book.name}」へ ¥${advFmtYen(stats.collectedTotal)} を記帳しました`, 'success');
        }
        renderView();
      } catch (err) {
        showToast(`記帳失敗：${err.message}`, 'error');
      } finally {
        if (btn) btn.disabled = false;
      }
    });
    document.getElementById('adv-col-to-doc-btn')?.addEventListener('click', () => {
      ADV_STATE.subTab = 'parent';
      ADV_STATE.parentDocId = '';
      ADV_STATE.parentDocType = 'parent_fee';
      ADV_STATE.parentDraft = createDefaultParentDraft(s);
      ADV_STATE.parentDraft.title = `${curCol.title} のご案内`;
      ADV_STATE.parentDraft.amount = Number(curCol.unit_amount) || 0;
      ADV_STATE.parentDraft.purpose = `${curCol.title} 費用として`;
      ADV_STATE.parentDraft.deadlineLine = `〇月〇日(〇)までに、${advFmtYen(curCol.unit_amount)}円を、お子様を通じて顧問の${s.advisor_name || ''}までお願いいたします。`;
      renderView();
    });
  }

  // --- 2. 保護者文書タブ ---
  if (ADV_STATE.subTab === 'parent') {
    const d = ADV_STATE.parentDraft;
    const syncParentPreview = () => {
      const box = document.getElementById('adv-parent-preview');
      if (box) box.innerHTML = buildParentDocumentHTML(ADV_STATE.parentDocType, d, s);
    };
    document.querySelectorAll('.adv-pdoc-type').forEach(btn => {
      btn.addEventListener('click', () => {
        ADV_STATE.parentDocType = btn.dataset.pdocType || 'parent_fee';
        renderView();
      });
    });
    const bindField = (id, key, isNum = false) => {
      document.getElementById(id)?.addEventListener('input', e => {
        d[key] = isNum ? (parseInt(e.target.value || '0', 10) || 0) : e.target.value;
        syncParentPreview();
      });
    };
    bindField('adv-p-date', 'dateText');
    bindField('adv-p-recip', 'recipient');
    bindField('adv-p-title', 'title');
    bindField('adv-p-body', 'body');
    bindField('adv-p-deadline', 'deadlineLine');
    bindField('adv-p-amount', 'amount', true);
    bindField('adv-p-purpose', 'purpose');
    bindField('adv-p-rdate', 'receiptDateText');

    document.getElementById('adv-p-add-item')?.addEventListener('click', () => {
      d.items = Array.isArray(d.items) ? d.items : [];
      d.items.push({ label: 'その他', value: '' });
      renderView();
    });
    document.querySelectorAll('.adv-p-it-lbl').forEach(el => {
      el.addEventListener('input', () => { d.items[parseInt(el.dataset.idx, 10)].label = el.value; syncParentPreview(); });
    });
    document.querySelectorAll('.adv-p-it-val').forEach(el => {
      el.addEventListener('input', () => { d.items[parseInt(el.dataset.idx, 10)].value = el.value; syncParentPreview(); });
    });
    document.querySelectorAll('.adv-p-it-del').forEach(el => {
      el.addEventListener('click', () => { d.items.splice(parseInt(el.dataset.idx, 10), 1); renderView(); });
    });
    document.getElementById('adv-pdoc-load-acc')?.addEventListener('click', async () => {
      if (typeof window.getAccountingSnapshotForAdvisorDocs !== 'function') {
        showToast('会計データを取得できません', 'error');
        return;
      }
      const snap = await window.getAccountingSnapshotForAdvisorDocs(ADV_STATE.selectedYear);
      if (!snap) { showToast('当年度の会計ブックが見つかりません', 'warn'); return; }
      d.title = `${snap.book.fiscal_year}年度 ${snap.book.name} 予算・収支のご報告`;
      d.budgetSnapshot = {
        carryover: snap.summary.carryover,
        incomeWithCarryover: snap.summary.incomeWithCarryover,
        totalExpense: snap.summary.totalExpense,
        bookBalance: snap.summary.bookBalance,
        incomeRows: snap.breakdown.income.map(r => ({ name: r.name, budget: r.budget, amount: r.amount, note: r.note || '' })),
        expenseRows: snap.breakdown.expense.map(r => ({ name: r.name, budget: r.budget, amount: r.amount, note: r.note || '' }))
      };
      delete d.tableHtml;
      renderView();
      showToast(`「${snap.book.name}」の最新集計を差し込みました`, 'success');
    });
    document.getElementById('adv-pdoc-history')?.addEventListener('change', e => {
      const doc = (ADV_STATE.documents || []).find(x => x.id === e.target.value);
      if (!doc) {
        ADV_STATE.parentDocId = '';
        ADV_STATE.parentDraft = null;
        renderView();
        return;
      }
      ADV_STATE.parentDocId = doc.id;
      ADV_STATE.parentDocType = doc.doc_type;
      ADV_STATE.parentDraft = Object.assign(createDefaultParentDraft(s), doc.payload || {});
      renderView();
    });
    document.getElementById('adv-pdoc-new')?.addEventListener('click', () => {
      ADV_STATE.parentDocId = '';
      ADV_STATE.parentDraft = null;
      renderView();
    });
    document.getElementById('adv-pdoc-del')?.addEventListener('click', async () => {
      if (!ADV_STATE.parentDocId || !confirm('選択中の保存済み保護者文書を削除しますか？')) return;
      const { error } = await sb.from('advisor_documents').delete().eq('id', ADV_STATE.parentDocId);
      if (error) { showToast(`削除失敗：${error.message}`, 'error'); return; }
      ADV_STATE.parentDocId = '';
      ADV_STATE.parentDraft = null;
      await loadAdvisorDocsData(true);
      renderView();
      showToast('文書を削除しました', 'success');
    });
    document.getElementById('adv-pdoc-save')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      if (btn) btn.disabled = true;
      try {
        const todayIso = typeof getTodayISO === 'function' ? getTodayISO() : new Date().toISOString().slice(0, 10);
        const rec = {
          fiscal_year: ADV_STATE.selectedYear,
          doc_type: ADV_STATE.parentDocType,
          title: d.title || '保護者文書',
          doc_date: d.docDate || todayIso,
          payload: d
        };
        if (ADV_STATE.parentDocId) {
          const { error } = await sb.from('advisor_documents').update(rec).eq('id', ADV_STATE.parentDocId);
          if (error) throw error;
        } else {
          const { data, error } = await sb.from('advisor_documents').insert(rec).select().single();
          if (error) throw error;
          ADV_STATE.parentDocId = data.id;
        }
        await loadAdvisorDocsData(true);
        renderView();
        showToast('保護者文書を保存しました', 'success');
      } catch (err) {
        showToast(`保存失敗：${err.message}`, 'error');
      } finally {
        if (btn) btn.disabled = false;
      }
    });
    document.getElementById('adv-pdoc-print')?.addEventListener('click', () => {
      const html = buildParentDocumentHTML(ADV_STATE.parentDocType, d, s);
      if (typeof printHtmlViaPrintRoot === 'function') printHtmlViaPrintRoot(html, d.title || '保護者文書');
      else window.print();
    });
  }

  // --- 3. 講師出勤簿兼領収書タブ ---
  if (ADV_STATE.subTab === 'lecturer') {
    const d = ADV_STATE.lecturerDraft;
    const syncLec = () => {
      const box = document.getElementById('adv-lecturer-preview');
      if (box) box.innerHTML = buildLecturerReceiptHTML(d, s);
      const calcNow = computeLecturerReceiptSummary(d);
      const totEl = document.getElementById('adv-lec-total-val');
      if (totEl) totEl.textContent = advFmtYen(calcNow.total);
      const cntEl = document.getElementById('adv-lec-count-val');
      if (cntEl) cntEl.textContent = `通常 ${calcNow.normalCount}回 / 本番 ${calcNow.concertCount}回${calcNow.customCount ? ` / 個別 ${calcNow.customCount}回` : ''}`;
    };
    const bindL = (id, key, isNum = false) => {
      document.getElementById(id)?.addEventListener('input', e => {
        d[key] = isNum ? (parseInt(e.target.value || '0', 10) || 0) : e.target.value;
        syncLec();
      });
    };
    bindL('adv-l-name', 'lecturerName');
    bindL('adv-l-nrate', 'normalRate', true);
    bindL('adv-l-crate', 'concertRate', true);
    bindL('adv-l-travel', 'travelExtra', true);
    bindL('adv-l-date', 'dateText');

    document.getElementById('adv-l-add-sess')?.addEventListener('click', () => {
      d.sessions = Array.isArray(d.sessions) ? d.sessions : [];
      d.sessions.push({ dateLabel: '', kind: 'normal', subLabel: '' });
      renderView();
    });
    document.querySelectorAll('.adv-l-sdate').forEach(el => {
      el.addEventListener('input', () => { d.sessions[parseInt(el.dataset.idx, 10)].dateLabel = el.value; syncLec(); });
    });
    document.querySelectorAll('.adv-l-skind').forEach(el => {
      el.addEventListener('change', () => { d.sessions[parseInt(el.dataset.idx, 10)].kind = el.value; renderView(); });
    });
    document.querySelectorAll('.adv-l-samt').forEach(el => {
      el.addEventListener('input', () => { d.sessions[parseInt(el.dataset.idx, 10)].customAmount = parseInt(el.value || '0', 10) || 0; syncLec(); });
    });
    document.querySelectorAll('.adv-l-sdel').forEach(el => {
      el.addEventListener('click', () => { d.sessions.splice(parseInt(el.dataset.idx, 10), 1); renderView(); });
    });
    document.getElementById('adv-lec-history')?.addEventListener('change', e => {
      const doc = (ADV_STATE.documents || []).find(x => x.id === e.target.value);
      if (!doc) {
        ADV_STATE.lecturerDocId = '';
        ADV_STATE.lecturerDraft = null;
        renderView();
        return;
      }
      ADV_STATE.lecturerDocId = doc.id;
      ADV_STATE.lecturerDraft = Object.assign(createDefaultLecturerDraft(s), doc.payload || {}, { linkedTxId: doc.linked_accounting_tx_id || doc.payload?.linkedTxId || null });
      renderView();
    });
    document.getElementById('adv-lec-new')?.addEventListener('click', () => {
      ADV_STATE.lecturerDocId = '';
      ADV_STATE.lecturerDraft = null;
      renderView();
    });
    document.getElementById('adv-lec-del')?.addEventListener('click', async () => {
      if (!ADV_STATE.lecturerDocId || !confirm('選択中の保存済み領収書を削除しますか？')) return;
      const { error } = await sb.from('advisor_documents').delete().eq('id', ADV_STATE.lecturerDocId);
      if (error) { showToast(`削除失敗：${error.message}`, 'error'); return; }
      ADV_STATE.lecturerDocId = '';
      ADV_STATE.lecturerDraft = null;
      await loadAdvisorDocsData(true);
      renderView();
      showToast('領収書を削除しました', 'success');
    });
    document.getElementById('adv-lec-save')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      if (btn) btn.disabled = true;
      try {
        const calc = computeLecturerReceiptSummary(d);
        const todayIso = typeof getTodayISO === 'function' ? getTodayISO() : new Date().toISOString().slice(0, 10);
        const rec = {
          fiscal_year: ADV_STATE.selectedYear,
          doc_type: 'lecturer_receipt',
          title: `特別講師謝礼 ${d.lecturerName || ''} (${advFmtYen(calc.total)}円)`.trim(),
          doc_date: d.docDate || todayIso,
          payload: d,
          linked_accounting_tx_id: d.linkedTxId || null
        };
        if (ADV_STATE.lecturerDocId) {
          const { error } = await sb.from('advisor_documents').update(rec).eq('id', ADV_STATE.lecturerDocId);
          if (error) throw error;
        } else {
          const { data, error } = await sb.from('advisor_documents').insert(rec).select().single();
          if (error) throw error;
          ADV_STATE.lecturerDocId = data.id;
        }
        await loadAdvisorDocsData(true);
        renderView();
        showToast('領収書データを保存しました', 'success');
      } catch (err) {
        showToast(`保存失敗：${err.message}`, 'error');
      } finally {
        if (btn) btn.disabled = false;
      }
    });
    document.getElementById('adv-lec-to-acc')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      const calc = computeLecturerReceiptSummary(d);
      if (calc.total <= 0) { showToast('合計金額が0円です', 'warn'); return; }
      const dates = (d.sessions || []).map(x => x.dateLabel + (x.kind === 'concert' ? '(本番)' : '')).filter(Boolean).join(',');
      const dupWarn = d.linkedTxId ? '⚠️ この領収書は既に会計明細と連携済みです。\n重複して追加記帳しますか？\n\n' : '';
      if (!confirm(`${dupWarn}特別講師謝礼 ${d.lecturerName || ''} ¥${advFmtYen(calc.total)} を会計（謝礼）へ記帳しますか？`)) return;
      if (btn) btn.disabled = true;
      try {
        if (typeof window.quickInsertAccountingFromAdvisorDocs !== 'function') throw new Error('会計モジュールが未読込です');
        const { book, tx } = await window.quickInsertAccountingFromAdvisorDocs({
          fiscalYear: ADV_STATE.selectedYear,
          type: 'expense',
          categoryHint: '謝礼',
          amount: calc.total,
          summary: `特別講師 謝礼 ${d.lecturerName || ''} ${dates}`.trim(),
          counterparty: d.lecturerName || '',
          date: d.docDate || undefined
        });
        d.linkedTxId = tx.id;
        let linkErr = null;
        if (ADV_STATE.lecturerDocId) {
          const res = await sb.from('advisor_documents').update({ linked_accounting_tx_id: tx.id, payload: d }).eq('id', ADV_STATE.lecturerDocId);
          linkErr = res.error || null;
          if (!linkErr) {
            await loadAdvisorDocsData(true);
          }
        }
        renderView();
        if (linkErr) {
          showToast(`会計への記帳は完了しましたが、領収書履歴との紐づけ更新に失敗しました：${linkErr.message}`, 'warn');
        } else {
          showToast(`「${book.name}」の謝礼へ ¥${advFmtYen(calc.total)} を記帳しました`, 'success');
        }
      } catch (err) {
        showToast(`記帳失敗：${err.message}`, 'error');
      } finally {
        if (btn) btn.disabled = false;
      }
    });
    document.getElementById('adv-lec-print')?.addEventListener('click', () => {
      const html = buildLecturerReceiptHTML(d, s);
      if (typeof printHtmlViaPrintRoot === 'function') printHtmlViaPrintRoot(html, `講師領収書_${d.lecturerName || ''}`);
      else window.print();
    });
  }

  // --- 4. 起案・回覧タブ ---
  if (ADV_STATE.subTab === 'kian') {
    document.querySelectorAll('.adv-kmode-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        ADV_STATE.kianMode = btn.dataset.kmode || 'kian';
        renderView();
      });
    });
    if (ADV_STATE.kianMode === 'kian') {
      const k = ADV_STATE.kianDraft;
      const syncK = () => {
        const box = document.getElementById('adv-kc-preview');
        if (box) box.innerHTML = buildKianDocumentHTML(k, s);
      };
      const bindK = (id, key) => {
        document.getElementById(id)?.addEventListener('input', e => { k[key] = e.target.value; syncK(); });
      };
      bindK('adv-k-subj', 'subject');
      bindK('adv-k-date', 'kianDateText');
      bindK('adv-k-limit', 'deadlineDateText');
      bindK('adv-k-target', 'target');
      bindK('adv-k-method', 'submitMethod');
      bindK('adv-k-att', 'attachments');
      document.getElementById('adv-k-act')?.addEventListener('change', e => { k.actionWord = e.target.value; syncK(); });
    } else {
      const c = ADV_STATE.circDraft;
      const syncC = () => {
        const box = document.getElementById('adv-kc-preview');
        if (box) box.innerHTML = buildCirculationHTML(c, s);
      };
      document.getElementById('adv-c-title')?.addEventListener('input', e => { c.title = e.target.value; syncC(); });
      document.getElementById('adv-c-members')?.addEventListener('input', e => {
        c.members = String(e.target.value || '').split(/[,、，]/).map(x => x.trim()).filter(Boolean);
        syncC();
      });
      document.getElementById('adv-c-msg')?.addEventListener('input', e => { c.message = e.target.value; syncC(); });
    }

    document.getElementById('adv-kc-history')?.addEventListener('change', e => {
      const isKian = ADV_STATE.kianMode === 'kian';
      const doc = (ADV_STATE.documents || []).find(x => x.id === e.target.value);
      if (!doc) {
        if (isKian) {
          ADV_STATE.kianDocId = '';
          ADV_STATE.kianDraft = null;
        } else {
          ADV_STATE.circDocId = '';
          ADV_STATE.circDraft = null;
        }
        renderView();
        return;
      }
      if (isKian) {
        ADV_STATE.kianDocId = doc.id;
        ADV_STATE.kianDraft = Object.assign(createDefaultKianDraft(s), doc.payload || {});
      } else {
        ADV_STATE.circDocId = doc.id;
        ADV_STATE.circDraft = Object.assign(createDefaultCircDraft(s), doc.payload || {});
      }
      renderView();
    });
    document.getElementById('adv-kc-new')?.addEventListener('click', () => {
      if (ADV_STATE.kianMode === 'kian') {
        ADV_STATE.kianDocId = '';
        ADV_STATE.kianDraft = null;
      } else {
        ADV_STATE.circDocId = '';
        ADV_STATE.circDraft = null;
      }
      renderView();
    });
    document.getElementById('adv-kc-del')?.addEventListener('click', async () => {
      const isKian = ADV_STATE.kianMode === 'kian';
      const targetId = isKian ? ADV_STATE.kianDocId : ADV_STATE.circDocId;
      if (!targetId || !confirm('選択中の保存済み文書を削除しますか？')) return;
      const { error } = await sb.from('advisor_documents').delete().eq('id', targetId);
      if (error) { showToast(`削除失敗：${error.message}`, 'error'); return; }
      if (isKian) {
        ADV_STATE.kianDocId = '';
        ADV_STATE.kianDraft = null;
      } else {
        ADV_STATE.circDocId = '';
        ADV_STATE.circDraft = null;
      }
      await loadAdvisorDocsData(true);
      renderView();
      showToast('文書を削除しました', 'success');
    });
    document.getElementById('adv-kc-save')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      if (btn) btn.disabled = true;
      try {
        const isKian = ADV_STATE.kianMode === 'kian';
        const activeId = isKian ? ADV_STATE.kianDocId : ADV_STATE.circDocId;
        const todayIso = typeof getTodayISO === 'function' ? getTodayISO() : new Date().toISOString().slice(0, 10);
        const rec = {
          fiscal_year: ADV_STATE.selectedYear,
          doc_type: isKian ? 'kian' : 'circulation',
          title: isKian ? (ADV_STATE.kianDraft.subject || '校内起案') : (ADV_STATE.circDraft.title || '顧問回覧表'),
          doc_date: todayIso,
          payload: isKian ? ADV_STATE.kianDraft : ADV_STATE.circDraft
        };
        if (activeId) {
          const { error } = await sb.from('advisor_documents').update(rec).eq('id', activeId);
          if (error) throw error;
        } else {
          const { data, error } = await sb.from('advisor_documents').insert(rec).select().single();
          if (error) throw error;
          if (isKian) ADV_STATE.kianDocId = data.id;
          else ADV_STATE.circDocId = data.id;
        }
        await loadAdvisorDocsData(true);
        renderView();
        showToast('保存しました', 'success');
      } catch (err) {
        showToast(`保存失敗：${err.message}`, 'error');
      } finally {
        if (btn) btn.disabled = false;
      }
    });
    document.getElementById('adv-kc-print')?.addEventListener('click', () => {
      const isKian = ADV_STATE.kianMode === 'kian';
      const html = isKian ? buildKianDocumentHTML(ADV_STATE.kianDraft, s) : buildCirculationHTML(ADV_STATE.circDraft, s);
      if (typeof printHtmlViaPrintRoot === 'function') printHtmlViaPrintRoot(html, isKian ? (ADV_STATE.kianDraft.subject || '起案用紙') : '顧問回覧表');
      else window.print();
    });
  }
}

// ----------------------------------------------------------------------------
// 5. ビュー登録 ＆ ChoirPure 公開
// ----------------------------------------------------------------------------

if (typeof window !== 'undefined') {
  window.ChoirViews = window.ChoirViews || {};
  window.ChoirViews.advisorDocs = {
    title: '🔒 顧問事務・文書',
    render: renderAdvisorDocsView,
    bind: bindAdvisorDocsView
  };
  window.resetAdvisorDocsState = resetAdvisorDocsState;
}

if (typeof globalThis !== 'undefined') {
  globalThis.ChoirPure = Object.assign(globalThis.ChoirPure || {}, {
    toWarekiDateText,
    computeLecturerReceiptSummary,
    computeCollectionStats,
    buildParentBudgetTableHTML,
    buildParentDocumentHTML,
    buildLecturerReceiptHTML,
    buildKianDocumentHTML,
    buildCirculationHTML,
    buildCollectionPrintHTML
  });
}
