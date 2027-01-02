/** ChoirLog Advisor Accounting Vouchers Module (Form 7 / 8 / 8-2 / 5) */
// ============================================================================
// ChoirLog 顧問専用「会計伝票（支出7号・支出8号・支出8号-2・収入5号）」[v20.158]
// ============================================================================
// 配置先：js/accounting_vouchers.js（TAB_SCRIPT_DEPS.accounting で顧問のみ遅延読込）
// セキュリティ方針：
//   - 実在校名・学科名・個人情報・実会計データはコード内に一切含めない
//   - 全データは顧問限定RLS（public.is_advisor()）保護下の advisor_documents を使用
//   - PDF保存先は Googleドライブ顧問専用・リンク共有OFFフォルダ（accounting_pdf）
// ============================================================================

const ACC_VOUCHER_TYPES = [
  { id: 'voucher_8_2', label: '支出8号-2（前渡・精算）', short: '8号-2', fileTag: '支出8号-2' },
  { id: 'voucher_8', label: '支出8号（立替事前承認）', short: '8号', fileTag: '支出8号' },
  { id: 'voucher_7', label: '支出7号（伺票＋決定票）', short: '7号', fileTag: '支出7号' },
  { id: 'voucher_5', label: '収入5号（収入金調書・青）', short: '5号', fileTag: '収入5号' }
];

const ACC_VOUCHER_TYPE_SET = new Set(ACC_VOUCHER_TYPES.map(t => t.id));
const ACC_STUDENT_COUNCIL_TYPES = new Set([
  'student_council',
  'student_council_lecturer',
  'student_council_concert',
  'student_council_competition',
  'student_council_prefectural'
]);

const ACC_VOUCHER_STATE = {
  docs: [],
  loadedYear: null,
  loading: false,
  docId: '',
  pendingOpenDocId: '',
  draft: null,
  previewScaler: null
};

let _avLoadSeq = 0;

function resetAccountingVouchersState() {
  _avLoadSeq += 1;
  ACC_VOUCHER_STATE.previewScaler?.destroy();
  ACC_VOUCHER_STATE.previewScaler = null;
  ACC_VOUCHER_STATE.docs = [];
  ACC_VOUCHER_STATE.loadedYear = null;
  ACC_VOUCHER_STATE.loading = false;
  ACC_VOUCHER_STATE.docId = '';
  ACC_VOUCHER_STATE.pendingOpenDocId = '';
  ACC_VOUCHER_STATE.draft = null;
}

function avEsc(v) {
  if (typeof esc === 'function') return esc(v);
  return String(v ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function avToFullWidthDigits(val) {
  return String(val ?? '').replace(/[0-9]/g, ch => String.fromCharCode(ch.charCodeAt(0) + 0xFEE0));
}

function avFmtNum(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return '';
  return Math.trunc(num).toLocaleString('ja-JP');
}

function avParseAmount(val) {
  if (val === null || val === undefined || val === '') return null;
  const cleaned = String(val).replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)).replace(/[,\s¥￥円]/g, '');
  if (!cleaned) return null;
  const n = parseInt(cleaned, 10);
  return Number.isFinite(n) ? n : null;
}

/**
 * 金額を右詰めマス目配列へ分解し、最上位桁の直前マスに '¥' を挿入する（原本Excel仕様）
 * 例: formatVoucherDigits(12485, 7) -> ['', '¥', '1', '2', '4', '8', '5']
 *     formatVoucherDigits(25630, 8) -> ['', '', '¥', '2', '5', '6', '3', '0']
 */
function formatVoucherDigits(amount, boxCount = 7) {
  const count = Math.max(1, Math.trunc(Number(boxCount) || 7));
  const out = Array(count).fill('');
  const n = Math.trunc(Number(amount) || 0);
  if (!(n > 0)) return out;
  const s = String(n);
  if (s.length > count) {
    const expanded = s.split('');
    expanded[0] = `¥${expanded[0]}`;
    return expanded;
  }
  if (s.length === count) {
    const clipped = s.split('');
    clipped[0] = `¥${clipped[0]}`;
    return clipped;
  }
  const start = count - s.length;
  for (let i = 0; i < s.length; i++) {
    out[start + i] = s[i];
  }
  out[start - 1] = '¥';
  return out;
}

function toVoucherWarekiParts(isoDate, fiscalYearOverride = null) {
  const m = String(isoDate || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  const todayIso = typeof getTodayISO === 'function' ? getTodayISO() : '';
  const tm = todayIso.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  const y = m ? parseInt(m[1], 10) : (tm ? parseInt(tm[1], 10) : new Date().getFullYear());
  const mo = m ? parseInt(m[2], 10) : null;
  const d = m ? parseInt(m[3], 10) : null;
  const fy = Number.isFinite(Number(fiscalYearOverride)) && Number(fiscalYearOverride) > 2000
    ? Number(fiscalYearOverride)
    : (mo !== null && mo < 4 ? y - 1 : y);
  const reiwaYear = y - 2018;
  const fyReiwa = fy - 2018;
  const era = reiwaYear >= 1 ? '令和' : '平成';
  const yearNum = reiwaYear >= 1 ? reiwaYear : y - 1988;
  const fyEra = fyReiwa >= 1 ? '令和' : '平成';
  const fyNum = fyReiwa >= 1 ? fyReiwa : fy - 1988;
  return {
    era,
    year: String(yearNum),
    month: mo !== null ? String(mo) : '',
    day: d !== null ? String(d) : '',
    fiscalYear: fy,
    fiscalYearLabel: `${fyEra}${fyNum}`,
    fiscalYearFullWidth: `${fyEra}${avToFullWidthDigits(fyNum)}`
  };
}

function computeVoucherAmounts(draft = {}) {
  const isIncome = String(draft.voucherType || '') === 'voucher_5';
  const items = Array.isArray(draft.items) ? draft.items : [];
  const hasItemsArray = items.length > 0;
  let itemSum = 0;
  for (const row of items) {
    const val = typeof row === 'object' && row !== null ? row.amount : row;
    const n = avParseAmount(val);
    if (n !== null && n > 0) {
      itemSum += n;
    }
  }
  const baseAmount = hasItemsArray ? itemSum : Math.max(0, avParseAmount(draft.baseAmount) || 0);
  const useIb = !isIncome && Boolean(draft.useIb);
  const ibFee = useIb ? Math.max(0, avParseAmount(draft.ibFee) ?? 385) : 0;
  const totalAmount = Math.max(0, baseAmount + ibFee);
  const rawAdv = avParseAmount(draft.advanceAmount);
  const advanceAmount = rawAdv !== null ? Math.max(0, rawAdv) : totalAmount;
  const rawActual = avParseAmount(draft.actualExpense);
  const actualExpense = rawActual !== null ? Math.max(0, rawActual) : null;
  const settlementBalance = actualExpense !== null ? (advanceAmount - actualExpense) : null;
  return {
    baseAmount,
    useIb,
    ibFee,
    totalAmount,
    advanceAmount,
    actualExpense,
    settlementBalance
  };
}

function resolveDefaultVoucherAccountName(book = null) {
  const bt = String(book?.book_type || '').trim();
  if (!book || ACC_STUDENT_COUNCIL_TYPES.has(bt)) return '生徒会費';
  const name = String(book?.name || '').trim();
  if (/生徒会費/.test(name)) return '生徒会費';
  return name || '生徒会費';
}

function resolveDefaultVoucherType({ book = null, tx = null, categoryName = '', lecturerDraft = null } = {}) {
  if (tx?.type === 'income') return 'voucher_5';
  if (lecturerDraft) return 'voucher_8_2';
  const bt = String(book?.book_type || '').trim();
  if (bt === 'student_council_lecturer' || /謝礼/.test(String(categoryName || '')) || String(tx?.status || '') === 'planned') {
    return 'voucher_8_2';
  }
  if (tx?.payment_method === 'advisor_advance') return 'voucher_8';
  return 'voucher_7';
}

function stripVoucherPrefix(vno) {
  return String(vno || '').trim().replace(/^支[-ー－]\s*/, '').replace(/^収[-ー－]\s*/, '');
}

function buildDefaultVoucherDraft({
  voucherType = '',
  book = null,
  tx = null,
  categories = [],
  fiscalYear = null,
  lecturerDraft = null,
  budgetRemaining = ''
} = {}) {
  const catMap = new Map((Array.isArray(categories) ? categories : []).map(c => [String(c.id), c.name]));
  const catName = tx ? (catMap.get(String(tx.category_id)) || '') : '';
  const type = ACC_VOUCHER_TYPE_SET.has(voucherType)
    ? voucherType
    : resolveDefaultVoucherType({ book, tx, categoryName: catName, lecturerDraft });

  const fy = Number(fiscalYear) || Number(book?.fiscal_year) || (typeof getDefaultAccountingFiscalYear === 'function' ? getDefaultAccountingFiscalYear() : new Date().getFullYear());
  const todayIso = typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);

  if (lecturerDraft) {
    const calc = typeof computeLecturerReceiptSummary === 'function'
      ? computeLecturerReceiptSummary(lecturerDraft)
      : { total: 0, normalTotal: 0, transportTotal: 0, normalCount: 0 };
    const total = Math.max(0, Number(calc.total) || Number(lecturerDraft.total) || 0);
    const lines = [];
    if (lecturerDraft.summaryText) lines.push(String(lecturerDraft.summaryText));
    else {
      if (calc.normalTotal) lines.push(`講師謝礼 ${avFmtNum(calc.normalTotal)}円`);
      if (calc.transportTotal) lines.push(`交通費 ${avFmtNum(calc.transportTotal)}円`);
    }
    const items = [];
    if (calc.normalTotal) items.push({ label: '講師謝礼', amount: String(calc.normalTotal) });
    if (calc.transportTotal) items.push({ label: '交通費', amount: String(calc.transportTotal) });
    if (!items.length && total > 0) items.push({ label: '講師謝礼', amount: String(total) });
    return {
      voucherType: type,
      fiscalYear: fy,
      bookId: String(book?.id || lecturerDraft.bookId || ''),
      linkedTxId: String(lecturerDraft.linkedTxId || tx?.id || ''),
      docDate: String(lecturerDraft.docDate || todayIso),
      voucherNo: '',
      accountName: resolveDefaultVoucherAccountName(book),
      categoryName: catName || '講師謝礼',
      subject: String(lecturerDraft.subject || `${lecturerDraft.lecturerName || '講師'} 謝礼`),
      content: lines.join('\n'),
      payee: String(lecturerDraft.lecturerName || ''),
      paymentMethod: 'direct',
      budgetRemaining: '',
      useIb: false,
      ibFee: '385',
      items,
      baseAmount: String(total || ''),
      advanceAmount: '',
      actualExpense: '',
      settlementContent: '',
      settlementDate: '',
      shortageVoucherNo: '',
      receiptDate: '',
      depositDate: '',
      drivePdfUrl: '',
      driveFileName: ''
    };
  }

  const amt = tx ? Math.max(0, Number(tx.amount) || 0) : 0;
  const isBank = tx ? String(tx.payment_method || '') === 'bank' : false;
  return {
    voucherType: type,
    fiscalYear: fy,
    bookId: String(book?.id || tx?.book_id || ''),
    linkedTxId: String(tx?.id || ''),
    docDate: String(tx?.transaction_date || todayIso),
    voucherNo: tx ? stripVoucherPrefix(tx.voucher_no) : '',
    accountName: resolveDefaultVoucherAccountName(book),
    categoryName: catName || '',
    subject: tx ? String(tx.summary || '') : '',
    content: tx ? [tx.summary, tx.memo].filter(Boolean).join('\n') : '',
    payee: tx ? String(tx.counterparty || '') : '',
    paymentMethod: isBank ? 'bank' : 'direct',
    budgetRemaining: String(budgetRemaining ?? ''),
    useIb: false,
    ibFee: '385',
    items: amt > 0 ? [{ label: tx ? String(tx.summary || '') : '', amount: String(amt) }] : [{ label: '', amount: '' }],
    baseAmount: amt > 0 ? String(amt) : '',
    advanceAmount: '',
    actualExpense: '',
    settlementContent: '',
    settlementDate: '',
    shortageVoucherNo: '',
    receiptDate: tx?.transaction_date || '',
    depositDate: '',
    drivePdfUrl: '',
    driveFileName: ''
  };
}

function buildDigitBoxesHtml(amount, boxCount, borderColor = '#111827', heightPx = 36) {
  const digits = formatVoucherDigits(amount, boxCount);
  const colCount = digits.length;
  const cells = digits.map((ch, idx) => {
    const posFromRight = colCount - 1 - idx;
    const isGroupBreak = posFromRight > 0 && posFromRight % 3 === 0;
    const rightBorder = idx === colCount - 1
      ? 'none'
      : (isGroupBreak ? `1.5px solid ${borderColor}` : `1px dashed ${borderColor}`);
    return `<td style="width:${(100 / colCount).toFixed(4)}%;height:${heightPx}px;text-align:center;vertical-align:middle;font-size:${ch.length > 1 ? (colCount > boxCount ? 13 : 15) : (colCount > boxCount ? 15 : 18)}px;font-weight:700;border-right:${rightBorder};padding:0;">${avEsc(ch)}</td>`;
  }).join('');
  return `<table style="width:100%;border-collapse:collapse;border:2px solid ${borderColor};table-layout:fixed;"><tbody><tr>${cells}</tr></tbody></table>`;
}

function renderCircledChoice(label, isSelected, color = '#111827') {
  if (isSelected) {
    return `<span style="display:inline-block;border:1.5px solid ${color};border-radius:9999px;padding:1px 9px;line-height:1.25;">${avEsc(label)}</span>`;
  }
  return `<span style="display:inline-block;padding:1px 9px;line-height:1.25;">${avEsc(label)}</span>`;
}

function renderApprovalRow7(titleText, roles, color = '#111827', boxHeightPx = 46, doubleBeforeLast = true) {
  const headerCells = roles.map((r, i) => {
    const bl = doubleBeforeLast && i === roles.length - 1 ? `3px double ${color}` : `1px solid ${color}`;
    return `<th style="border-left:${bl};border-top:1px solid ${color};border-bottom:1px solid ${color};font-size:10px;font-weight:400;padding:3px 2px;text-align:center;white-space:nowrap;">${avEsc(r)}</th>`;
  }).join('');
  const sealCells = roles.map((_, i) => {
    const bl = doubleBeforeLast && i === roles.length - 1 ? `3px double ${color}` : `1px solid ${color}`;
    return `<td style="border-left:${bl};height:${boxHeightPx}px;"></td>`;
  }).join('');
  return `
    <table style="width:100%;border-collapse:collapse;table-layout:fixed;">
      <tbody>
        ${titleText ? `<tr><td colspan="${roles.length}" style="font-size:10.5px;padding:3px 8px;">${avEsc(titleText)}</td></tr>` : ''}
        <tr>${headerCells}</tr>
        <tr>${sealCells}</tr>
      </tbody>
    </table>
  `;
}

function formatWarekiBlankLine(isoDate) {
  const wp = toVoucherWarekiParts(isoDate);
  if (!isoDate || !wp.month) {
    return `令和　　年　　月　　日`;
  }
  return `${wp.era}　${avEsc(wp.year)}年　${avEsc(wp.month)}月　${avEsc(wp.day)}日`;
}

function buildVoucher82HTML(draft) {
  const wp = toVoucherWarekiParts(draft.docDate, draft.fiscalYear);
  const stWp = toVoucherWarekiParts(draft.settlementDate, draft.fiscalYear);
  const calc = computeVoucherAmounts(draft);
  const c = '#111827';
  const vno = stripVoucherPrefix(draft.voucherNo);
  const isDirect = draft.paymentMethod !== 'bank';
  const balText = calc.settlementBalance !== null ? avFmtNum(calc.settlementBalance) : '';
  const actText = calc.actualExpense !== null ? avFmtNum(calc.actualExpense) : '';

  return `
    <div class="av-sheet" style="width:794px;box-sizing:border-box;background:#fff;color:${c};padding:20px 28px 16px;font-family:'MS PGothic','Yu Gothic','Hiragino Kaku Gothic ProN',sans-serif;line-height:1.3;">
      <div style="font-size:11.5px;font-weight:700;margin-bottom:2px;">第８号様式の２ 【資金前渡（概算払）用及び資金前渡（概算払）精算報告用】</div>
      <div style="text-align:center;font-size:17px;font-weight:700;letter-spacing:2px;margin-bottom:2px;">支出伺（兼）支出決定票</div>
      <div style="display:flex;justify-content:flex-end;align-items:flex-end;margin-bottom:3px;font-size:11.5px;">
        <span>${wp.era}　<b>${avEsc(wp.year)}</b>年　<b>${avEsc(wp.month || '　')}</b>月　<b>${avEsc(wp.day || '　')}</b>日</span>
      </div>
      <table style="width:100%;border-collapse:collapse;border:2px solid ${c};table-layout:fixed;font-size:11px;">
        <colgroup>
          <col style="width:13%;"><col style="width:17%;"><col style="width:10%;"><col style="width:27%;"><col style="width:12%;"><col style="width:21%;">
        </colgroup>
        <tbody>
          <tr>
            <td colspan="4" style="border-bottom:1px solid ${c};border-right:1px solid ${c};padding:0;"></td>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:4px 2px;">整理番号</td>
            <td style="border-bottom:1px solid ${c};padding:4px 8px;font-weight:700;">支-${avEsc(vno)}</td>
          </tr>
          <tr>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:5px 2px;">年　度</td>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;font-weight:700;font-size:12px;">${avEsc(wp.fiscalYearFullWidth)}</td>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;">会計名</td>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;font-weight:700;font-size:12px;">${avEsc(draft.accountName || '生徒会費')}</td>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;">支出科目</td>
            <td style="border-bottom:1px solid ${c};text-align:center;font-weight:700;padding:3px 4px;word-break:break-word;">${avEsc(draft.categoryName || '')}</td>
          </tr>
          <tr>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:6px 2px;">支　出<br>決定額</td>
            <td colspan="3" style="border-bottom:1px solid ${c};border-right:1px solid ${c};padding:7px 8px;">
              <div style="display:flex;align-items:center;gap:6px;">
                <div style="flex:1;">${buildDigitBoxesHtml(calc.totalAmount, 8, c, 34)}</div>
                <span style="font-size:12px;font-weight:700;">円</span>
              </div>
            </td>
            <td colspan="2" style="border-bottom:1px solid ${c};padding:6px 8px;vertical-align:top;">
              <div style="font-size:10px;">予算残額</div>
              <div style="text-align:right;font-size:11.5px;border-bottom:1px dotted ${c};margin-top:14px;padding-bottom:1px;">${draft.budgetRemaining ? `${avEsc(avFmtNum(avParseAmount(draft.budgetRemaining) || 0))} ` : ''}円</div>
            </td>
          </tr>
          <tr>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:7px 4px;">件　名</td>
            <td colspan="5" style="border-bottom:1px solid ${c};padding:7px 10px;font-size:12.5px;font-weight:700;">${avEsc(draft.subject || '')}</td>
          </tr>
          <tr>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:8px 4px;">内　容</td>
            <td colspan="4" style="border-bottom:1px solid ${c};padding:8px 10px;height:68px;vertical-align:top;white-space:pre-wrap;font-size:11px;line-height:1.45;">${avEsc(draft.content || '')}</td>
            <td style="border-bottom:1px solid ${c};padding:8px 10px;vertical-align:middle;text-align:center;font-weight:700;">
              ${calc.useIb ? `<div style="font-size:16px;letter-spacing:1px;">IB</div><div style="font-size:12px;margin-top:2px;">¥${avEsc(avFmtNum(calc.ibFee))}</div>` : ''}
            </td>
          </tr>
          <tr>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:8px 4px;">支払先</td>
            <td colspan="3" style="border-bottom:1px solid ${c};border-right:1px solid ${c};padding:8px 12px;text-align:center;font-size:13px;font-weight:700;">${avEsc(draft.payee || '')}</td>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:4px 2px;font-size:10.5px;">支払方法</td>
            <td style="border-bottom:1px solid ${c};text-align:center;padding:4px 2px;font-size:11px;white-space:nowrap;">
              ${renderCircledChoice('直払', isDirect, c)}
              ${renderCircledChoice('口座振込', !isDirect, c)}
            </td>
          </tr>
          <tr>
            <td style="border-bottom:1px solid ${c};text-align:center;font-size:11px;">決裁</td>
            <td colspan="5" style="border-bottom:1px solid ${c};padding:0;">
              ${renderApprovalRow7('上記のとおり支出してよいですか。', ['校　長', '副校長', '教　頭', '事務長', '会計担当者', '支出伺者', '出納責任者'], c, 44, true)}
            </td>
          </tr>
          <tr>
            <td colspan="6" style="border-bottom:1px solid ${c};text-align:center;font-size:10.5px;padding:2px 4px;">検査確認（現物照合）月日・印</td>
          </tr>
          <tr>
            <td colspan="6" style="border-bottom:1px solid ${c};padding:6px 10px;font-size:10.5px;line-height:1.5;">
              <div>物品購入において、私は領収書等と現物を照合した結果、相違ないことを確認しました。</div>
              <div style="margin-left:20px;">確認年月日　　　　　令和　　年　　月　　日</div>
              <div style="margin-left:20px;margin-top:14px;">検査員　　　　　　　　　　　　㊞</div>
            </td>
          </tr>
          <tr>
            <td colspan="4" style="border-right:1px solid ${c};padding:7px 10px;font-size:10.5px;vertical-align:top;height:56px;">
              <div>上記の金額を受領しました。</div>
              <div style="text-align:center;margin-top:2px;">${formatWarekiBlankLine(draft.receiptDate)}</div>
              <div style="margin-left:16px;margin-top:14px;">受取人</div>
            </td>
            <td style="border-right:1px solid ${c};padding:0;vertical-align:top;">
              <div style="border-bottom:1px solid ${c};text-align:center;font-size:10px;padding:2px 0;">支出月日</div>
            </td>
            <td style="padding:0;vertical-align:top;">
              <div style="border-bottom:1px solid ${c};text-align:center;font-size:10px;padding:2px 0;">支払(確認)月日</div>
            </td>
          </tr>
        </tbody>
      </table>
      <div style="font-size:9.5px;margin:4px 0 10px;line-height:1.45;display:flex;gap:6px;">
        <span style="white-space:nowrap;">（注）</span>
        <div>
          <div>１　この様式は、資金前渡（概算払）を支出する際に使用する。</div>
          <div>２　前渡金（概算払）受取人は、証として受取人欄に署名する。</div>
        </div>
      </div>

      <!-- 下段：精算報告票 -->
      <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:3px;border-top:1px dashed #9ca3af;padding-top:10px;">
        <div style="font-size:15.5px;font-weight:700;letter-spacing:1.5px;">資金前渡（概算払）精算報告票</div>
        <div style="font-size:11px;">${draft.settlementDate ? `${stWp.era}　<b>${avEsc(stWp.year)}</b>年　<b>${avEsc(stWp.month)}</b>月　<b>${avEsc(stWp.day)}</b>日` : '令和　　年　　月　　日'}</div>
      </div>
      <table style="width:100%;border-collapse:collapse;border:2px solid ${c};table-layout:fixed;font-size:11px;">
        <colgroup>
          <col style="width:13%;"><col style="width:20%;"><col style="width:17%;"><col style="width:17%;"><col style="width:17%;"><col style="width:16%;">
        </colgroup>
        <tbody>
          <tr>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:8px 2px;">精算内容</td>
            <td colspan="5" style="border-bottom:1px solid ${c};padding:6px 10px;height:40px;vertical-align:top;white-space:pre-wrap;">${avEsc(draft.settlementContent || '')}</td>
          </tr>
          <tr>
            <td colspan="2" style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:4px 2px;font-size:10.5px;">前渡金又は概算払額 Ａ</td>
            <td colspan="2" style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:4px 2px;font-size:10.5px;">支　　出　　額　Ｂ</td>
            <td colspan="2" style="border-bottom:1px solid ${c};text-align:center;padding:4px 2px;font-size:10.5px;">残　額　Ｃ＝Ａ－Ｂ</td>
          </tr>
          <tr>
            <td colspan="2" style="border-bottom:1px solid ${c};border-right:1px solid ${c};padding:8px 10px;text-align:right;font-size:13px;font-weight:700;height:36px;">${calc.advanceAmount > 0 ? avEsc(avFmtNum(calc.advanceAmount)) : ''} <span style="font-size:11px;font-weight:400;">円</span></td>
            <td colspan="2" style="border-bottom:1px solid ${c};border-right:1px solid ${c};padding:8px 10px;text-align:right;font-size:13px;font-weight:700;">${actText ? avEsc(actText) : ''} <span style="font-size:11px;font-weight:400;">円</span></td>
            <td colspan="2" style="border-bottom:1px solid ${c};padding:8px 10px;text-align:right;font-size:13px;font-weight:700;">${balText ? avEsc(balText) : ''} <span style="font-size:11px;font-weight:400;">円</span></td>
          </tr>
          <tr>
            <td style="border-bottom:1px solid ${c};text-align:center;font-size:11px;">決裁</td>
            <td colspan="5" style="border-bottom:1px solid ${c};padding:0;">
              ${renderApprovalRow7('上記のとおり精算報告します。', ['校　長', '副校長', '教　頭', '事務長', '会計担当者', '支出伺者', '出納責任者'], c, 42, true)}
            </td>
          </tr>
          <tr>
            <td colspan="2" style="border-right:1px solid ${c};padding:0;vertical-align:top;">
              <div style="border-bottom:1px solid ${c};padding:4px 6px;font-size:10px;line-height:1.35;">不足金が有る場合は<br>同時に８号様式起票必要</div>
              <div style="padding:4px 6px;font-size:10px;">起票様式の整理番号</div>
              <div style="padding:4px 8px 8px;font-size:11px;font-weight:700;">${avEsc(draft.shortageVoucherNo || '')}</div>
            </td>
            <td colspan="3" style="border-right:1px solid ${c};padding:6px 10px;vertical-align:top;font-size:10.5px;">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px;">
                <div style="flex:1;line-height:1.8;">
                  <div>残金　<span style="display:inline-block;min-width:68px;text-align:right;border-bottom:1px solid ${c};font-weight:700;">${calc.settlementBalance !== null && calc.settlementBalance > 0 ? avEsc(avFmtNum(calc.settlementBalance)) : ''}</span>　円について、</div>
                  <div>返金を確認しました。</div>
                  <div style="margin-top:8px;">令和　　年　　月　　日</div>
                </div>
                <div style="width:68px;border:1px solid ${c};text-align:center;flex-shrink:0;">
                  <div style="border-bottom:1px solid ${c};font-size:9.5px;padding:2px;">出納責任者</div>
                  <div style="height:44px;display:flex;align-items:center;justify-content:center;font-size:10px;color:#6b7280;">印</div>
                </div>
              </div>
            </td>
            <td style="padding:0;vertical-align:top;">
              <div style="border-bottom:1px solid ${c};padding:4px 4px;font-size:9.5px;text-align:center;line-height:1.3;">精算残金の<br>預金口座<br>入金月日</div>
              <div style="height:36px;"></div>
            </td>
          </tr>
        </tbody>
      </table>
      <div style="font-size:9px;margin-top:4px;line-height:1.45;display:flex;gap:6px;">
        <span style="white-space:nowrap;">（注）</span>
        <div>
          <div>１　この様式は、経費の性質上事業に支障を及ぼすような経費について、資金を前渡し、あるいは概算払いにより支出した際の精算報告として、上段「支出伺（兼）支出決定票」に引き続いて使用する。</div>
          <div>２　振込金受取書、又は領収書等の支払証明書類を添付する。</div>
          <div>３　返金確認は、本人と相互に確認の上、出納責任者が押印する。</div>
          <div>４　小口現金の場合は、小口現金出納簿をこの報告書に添付し、精算の内容については記載を省略する。</div>
        </div>
      </div>
    </div>
  `;
}

function buildVoucher8HTML(draft) {
  const wp = toVoucherWarekiParts(draft.docDate, draft.fiscalYear);
  const calc = computeVoucherAmounts(draft);
  const c = '#111827';
  const vno = stripVoucherPrefix(draft.voucherNo);
  const isDirect = draft.paymentMethod !== 'bank';

  return `
    <div class="av-sheet" style="width:794px;box-sizing:border-box;background:#fff;color:${c};padding:34px 36px 26px;font-family:'MS PGothic','Yu Gothic','Hiragino Kaku Gothic ProN',sans-serif;line-height:1.35;">
      <div style="font-size:12px;margin-bottom:4px;">第８号様式</div>
      <div style="text-align:center;font-size:19px;font-weight:700;letter-spacing:2px;margin-bottom:8px;">支出伺（兼）支出決定票</div>
      <div style="font-size:11px;margin-bottom:6px;">(立替払いの事前承認の際に使用）</div>
      <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:6px;">
        <div style="border:2px solid ${c};padding:8px 18px;font-size:11.5px;white-space:nowrap;">　　月　　日承認　　　㊞</div>
        <div style="font-size:12px;">${wp.era}　<b>${avEsc(wp.year)}</b>年　<b>${avEsc(wp.month || '　')}</b>月　<b>${avEsc(wp.day || '　')}</b>日</div>
      </div>
      <table style="width:100%;border-collapse:collapse;border:2px solid ${c};table-layout:fixed;font-size:11.5px;">
        <colgroup>
          <col style="width:13%;"><col style="width:17%;"><col style="width:10%;"><col style="width:27%;"><col style="width:11%;"><col style="width:22%;">
        </colgroup>
        <tbody>
          <tr>
            <td colspan="4" style="border-bottom:1px solid ${c};border-right:1px solid ${c};"></td>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:8px 2px;">整理番号</td>
            <td style="border-bottom:1px solid ${c};padding:8px 10px;font-weight:700;">支-${avEsc(vno)}</td>
          </tr>
          <tr>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:7px 2px;">年　　度</td>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;font-weight:700;font-size:12.5px;">${avEsc(wp.fiscalYearFullWidth)}</td>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;">会計名</td>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;font-weight:700;font-size:13px;">${avEsc(draft.accountName || '生徒会費')}</td>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;">支出科目</td>
            <td style="border-bottom:1px solid ${c};text-align:center;font-weight:700;padding:4px 6px;word-break:break-word;">${avEsc(draft.categoryName || '')}</td>
          </tr>
          <tr>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:10px 2px;">支　出<br>決定額</td>
            <td colspan="3" style="border-bottom:1px solid ${c};border-right:1px solid ${c};padding:12px 10px;">
              <div style="display:flex;align-items:center;gap:8px;">
                <div style="flex:1;">${buildDigitBoxesHtml(calc.totalAmount, 7, c, 40)}</div>
                <span style="font-size:12px;font-weight:700;">円</span>
              </div>
            </td>
            <td colspan="2" style="border-bottom:1px solid ${c};padding:8px 10px;vertical-align:top;">
              <div style="font-size:10.5px;">予算残額</div>
              <div style="text-align:right;font-size:12px;border-bottom:1px dotted ${c};margin-top:20px;padding-bottom:1px;">${draft.budgetRemaining ? `${avEsc(avFmtNum(avParseAmount(draft.budgetRemaining) || 0))} ` : ''}円</div>
            </td>
          </tr>
          <tr>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:12px 4px;">件　　名</td>
            <td colspan="5" style="border-bottom:1px solid ${c};padding:12px 12px;font-size:13.5px;font-weight:700;">${avEsc(draft.subject || '')}</td>
          </tr>
          <tr>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:12px 4px;">内　　容</td>
            <td colspan="4" style="border-bottom:1px solid ${c};padding:12px 12px;height:140px;vertical-align:top;white-space:pre-wrap;font-size:11.5px;line-height:1.55;">${avEsc(draft.content || '')}</td>
            <td style="border-bottom:1px solid ${c};padding:10px;text-align:center;vertical-align:middle;font-weight:700;">
              ${calc.useIb ? `<div style="font-size:18px;letter-spacing:1px;">IB</div><div style="font-size:13px;margin-top:4px;">¥${avEsc(avFmtNum(calc.ibFee))}</div>` : ''}
            </td>
          </tr>
          <tr>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:14px 4px;">支 払 先</td>
            <td colspan="3" style="border-bottom:1px solid ${c};border-right:1px solid ${c};padding:14px 12px;text-align:center;font-size:14px;font-weight:700;">${avEsc(draft.payee || '')}</td>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:6px 2px;font-size:11px;">支払<br>方法</td>
            <td style="border-bottom:1px solid ${c};text-align:center;padding:6px 4px;font-size:11.5px;white-space:nowrap;">
              ${renderCircledChoice('直払', isDirect, c)}
              ${renderCircledChoice('口座振込', !isDirect, c)}
            </td>
          </tr>
          <tr>
            <td style="border-bottom:1px solid ${c};text-align:center;font-size:11.5px;">決裁</td>
            <td colspan="5" style="border-bottom:1px solid ${c};padding:0;">
              ${renderApprovalRow7('上記のとおり支出してよいでしょうか。', ['校　　長', '副校長', '教　頭', '事務長', '会計担当者', '支出伺者', '出納責任者'], c, 54, true)}
            </td>
          </tr>
          <tr>
            <td colspan="6" style="border-bottom:1px solid ${c};text-align:center;font-size:11px;padding:3px 4px;">検査確認（現物照合）月日・印</td>
          </tr>
          <tr>
            <td colspan="6" style="border-bottom:1px solid ${c};padding:8px 12px;font-size:11px;line-height:1.6;">
              <div>物品購入において、私は領収書等と現物を照合した結果、相違ないことを確認しました。</div>
              <div style="margin-left:20px;">確認年月日　　　　　令和　　年　　月　　日</div>
              <div style="margin-left:20px;margin-top:24px;">検査員　　　　　　　　　　　　　㊞</div>
            </td>
          </tr>
          <tr>
            <td colspan="4" style="border-right:1px solid ${c};padding:10px 12px;font-size:11px;vertical-align:top;height:76px;">
              <div>上記の金額を受領しました。</div>
              <div style="text-align:center;margin-top:4px;">${formatWarekiBlankLine(draft.receiptDate)}</div>
              <div style="margin-left:20px;margin-top:22px;">受取人</div>
            </td>
            <td style="border-right:1px solid ${c};padding:0;vertical-align:top;">
              <div style="border-bottom:1px solid ${c};text-align:center;font-size:10.5px;padding:3px 0;">支出月日</div>
            </td>
            <td style="padding:0;vertical-align:top;">
              <div style="border-bottom:1px solid ${c};text-align:center;font-size:10.5px;padding:3px 0;">支払(確認)月日</div>
            </td>
          </tr>
        </tbody>
      </table>
      <div style="font-size:10px;margin-top:8px;line-height:1.5;display:flex;gap:6px;">
        <span style="white-space:nowrap;">（注）</span>
        <div>
          <div>１　この様式は、経費を支出する際に使用する。</div>
          <div>２　支払先が複数の場合は、内訳を内容欄に記載する。</div>
          <div>３　受取人欄は次のとおり記載する。</div>
          <div style="padding-left:10px;">(1)　直払の相手方が教職員の場合は、当該教職員が受取人欄に署名する。</div>
          <div style="padding-left:10px;">(2)　直払の相手方が教職員以外（業者等）の場合は、支払にあたる教職員が現金を受け取った日付で受取人欄に署名する。</div>
          <div style="padding-left:10px;">(3)　郵便局又はコンビニエンスストアにおける振込取扱票を使用しての振込においては、原則として受取人欄の記載は要しないが、支出月日と支払（確認）月日が同日でない場合は、振込にあたる教職員が現金を受け取った日付で受取人欄に署名する。</div>
          <div>４　振込金受取書、又は領収書等の支払証明書類を添付する。</div>
        </div>
      </div>
    </div>
  `;
}

function buildVoucher7HTML(draft) {
  const wp = toVoucherWarekiParts(draft.docDate, draft.fiscalYear);
  const calc = computeVoucherAmounts(draft);
  const c = '#111827';
  const vno = stripVoucherPrefix(draft.voucherNo);
  const isDirect = draft.paymentMethod !== 'bank';

  return `
    <div class="av-sheet" style="width:794px;box-sizing:border-box;background:#fff;color:${c};padding:24px 32px 18px;font-family:'MS PGothic','Yu Gothic','Hiragino Kaku Gothic ProN',sans-serif;line-height:1.3;">
      <div style="font-size:11.5px;margin-bottom:2px;">第７号様式</div>
      <div style="display:grid;grid-template-columns:1fr 220px;align-items:flex-end;margin-bottom:3px;">
        <div style="text-align:center;font-size:18px;font-weight:700;letter-spacing:4px;padding-left:110px;">支　出　伺　票</div>
        <div style="text-align:right;font-size:11.5px;">${wp.era}　<b>${avEsc(wp.year)}</b>年　<b>${avEsc(wp.month || '　')}</b>月　<b>${avEsc(wp.day || '　')}</b>日</div>
      </div>
      <table style="width:100%;border-collapse:collapse;border:2px solid ${c};table-layout:fixed;font-size:11px;">
        <colgroup>
          <col style="width:13%;"><col style="width:17%;"><col style="width:10%;"><col style="width:27%;"><col style="width:11%;"><col style="width:22%;">
        </colgroup>
        <tbody>
          <tr>
            <td colspan="4" style="border-bottom:1px solid ${c};border-right:1px solid ${c};"></td>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:4px 2px;">整理番号</td>
            <td style="border-bottom:1px solid ${c};padding:4px 8px;font-weight:700;">支-${avEsc(vno)}</td>
          </tr>
          <tr>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:6px 2px;">年　　度</td>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;font-weight:700;font-size:12px;">${avEsc(wp.fiscalYearFullWidth)}</td>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;">会計名</td>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;font-weight:700;font-size:12.5px;">${avEsc(draft.accountName || '生徒会費')}</td>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;">支出科目</td>
            <td style="border-bottom:1px solid ${c};text-align:center;font-weight:700;padding:3px 4px;word-break:break-word;">${avEsc(draft.categoryName || '')}</td>
          </tr>
          <tr>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:8px 2px;">支出伺額</td>
            <td colspan="3" style="border-bottom:1px solid ${c};border-right:1px solid ${c};padding:9px 8px;">
              <div style="display:flex;align-items:center;gap:6px;">
                <div style="flex:1;">${buildDigitBoxesHtml(calc.totalAmount, 7, c, 38)}</div>
                <span style="font-size:12px;font-weight:700;">円</span>
              </div>
            </td>
            <td colspan="2" style="border-bottom:1px solid ${c};padding:6px 8px;vertical-align:top;">
              <div style="font-size:10px;">予算残額</div>
              <div style="text-align:right;font-size:11.5px;border-bottom:1px dotted ${c};margin-top:16px;padding-bottom:1px;">${draft.budgetRemaining ? `${avEsc(avFmtNum(avParseAmount(draft.budgetRemaining) || 0))} ` : ''}円</div>
            </td>
          </tr>
          <tr>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:8px 4px;">件　　名</td>
            <td colspan="5" style="border-bottom:1px solid ${c};padding:8px 10px;font-size:13px;font-weight:700;">${avEsc(draft.subject || '')}</td>
          </tr>
          <tr>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:8px 4px;">内　　容</td>
            <td colspan="4" style="border-bottom:1px solid ${c};padding:8px 10px;height:78px;vertical-align:top;white-space:pre-wrap;font-size:11px;line-height:1.45;">${avEsc(draft.content || '')}</td>
            <td style="border-bottom:1px solid ${c};padding:8px;text-align:center;vertical-align:middle;font-weight:700;">
              ${calc.useIb ? `<div style="font-size:17px;letter-spacing:1px;">IB</div><div style="font-size:12.5px;margin-top:2px;">¥${avEsc(avFmtNum(calc.ibFee))}</div>` : ''}
            </td>
          </tr>
          <tr>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:10px 4px;">支 払 先</td>
            <td colspan="3" style="border-bottom:1px solid ${c};border-right:1px solid ${c};padding:10px 10px;text-align:center;font-size:13.5px;font-weight:700;">${avEsc(draft.payee || '')}</td>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:4px 2px;font-size:10.5px;">支払<br>方法</td>
            <td style="border-bottom:1px solid ${c};text-align:center;padding:4px 2px;font-size:11px;white-space:nowrap;">
              ${renderCircledChoice('直払', isDirect, c)}
              ${renderCircledChoice('口座振込', !isDirect, c)}
            </td>
          </tr>
          <tr>
            <td style="text-align:center;font-size:11px;">決裁</td>
            <td colspan="5" style="padding:0;">
              ${renderApprovalRow7('上記のとおり支出してよいでしょうか。', ['校　　長', '副校長', '教　頭', '事務長', '会計担当者', '支出伺者', ''], c, 44, false)}
            </td>
          </tr>
        </tbody>
      </table>

      <!-- 下段：支出決定票 -->
      <div style="display:grid;grid-template-columns:1fr 220px;align-items:flex-end;margin:14px 0 3px;">
        <div style="text-align:center;font-size:17px;font-weight:700;letter-spacing:4px;padding-left:110px;">支　出　決　定　票</div>
        <div style="text-align:right;font-size:11px;">令和　　年　　月　　日</div>
      </div>
      <table style="width:100%;border-collapse:collapse;border:2px solid ${c};table-layout:fixed;font-size:11px;">
        <colgroup>
          <col style="width:13%;"><col style="width:17%;"><col style="width:10%;"><col style="width:27%;"><col style="width:11%;"><col style="width:22%;">
        </colgroup>
        <tbody>
          <tr>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:9px 2px;">支出決定額</td>
            <td colspan="5" style="border-bottom:1px solid ${c};padding:9px 10px;">
              <div style="display:flex;align-items:center;gap:8px;">
                <div style="width:62%;">${buildDigitBoxesHtml(0, 7, c, 34)}</div>
                <span style="font-size:12px;font-weight:700;">円</span>
              </div>
            </td>
          </tr>
          <tr>
            <td style="border-bottom:1px solid ${c};text-align:center;font-size:11px;">決裁</td>
            <td colspan="5" style="border-bottom:1px solid ${c};padding:0;">
              ${renderApprovalRow7('', ['校　　長', '副校長', '教　頭', '事務長', '会計担当者', '支出伺者', '出納責任者'], c, 46, true)}
            </td>
          </tr>
          <tr>
            <td colspan="6" style="border-bottom:1px solid ${c};text-align:center;font-size:10.5px;padding:2px 4px;">検査確認（現物照合）月日・印</td>
          </tr>
          <tr>
            <td colspan="6" style="border-bottom:1px solid ${c};padding:7px 10px;font-size:10.5px;line-height:1.5;">
              <div>物品購入において、私は納品書等と現物を照合した結果、相違ないことを確認しました。</div>
              <div style="margin-left:20px;">確認年月日　　　　　令和　　年　　月　　日</div>
              <div style="margin-left:20px;margin-top:18px;">検査員　　　　　　　　　　　　　㊞</div>
            </td>
          </tr>
          <tr>
            <td colspan="4" style="border-right:1px solid ${c};padding:8px 10px;font-size:10.5px;vertical-align:top;height:62px;">
              <div>上記の金額を受領しました。</div>
              <div style="text-align:center;margin-top:2px;">令和　　年　　月　　日</div>
              <div style="margin-left:16px;margin-top:16px;">受取人</div>
            </td>
            <td style="border-right:1px solid ${c};padding:0;vertical-align:top;">
              <div style="border-bottom:1px solid ${c};text-align:center;font-size:10px;padding:2px 0;">支出月日</div>
            </td>
            <td style="padding:0;vertical-align:top;">
              <div style="border-bottom:1px solid ${c};text-align:center;font-size:10px;padding:2px 0;">支払(確認)月日</div>
            </td>
          </tr>
        </tbody>
      </table>
      <div style="font-size:9.5px;margin-top:6px;line-height:1.42;display:flex;gap:6px;">
        <span style="white-space:nowrap;">（注）</span>
        <div>
          <div>１　この様式は、経費を支出する際に使用する。</div>
          <div>２　支払先が複数の場合は、内訳を内容欄に記載する。</div>
          <div>３　受取人欄は次のとおり記載する。</div>
          <div style="padding-left:10px;">(1)　直払の相手方が教職員の場合は、当該教職員が受取人欄に署名する。</div>
          <div style="padding-left:10px;">(2)　直払の相手方が教職員以外（業者等）の場合は、支払にあたる教職員が現金を受け取った日付で受取人欄に署名する。</div>
          <div style="padding-left:10px;">(3)　郵便局又はコンビニエンスストアにおける振込取扱票を使用しての振込においては、原則として受取人欄の記載は要しないが、支出月日と支払（確認）月日が同日でない場合は、振込にあたる教職員が現金を受け取った日付で受取人欄に署名する。</div>
          <div>４　振込金受取書、又は領収書等の支払証明書類を添付する。</div>
        </div>
      </div>
    </div>
  `;
}

function buildVoucher5HTML(draft) {
  const wp = toVoucherWarekiParts(draft.docDate, draft.fiscalYear);
  const calc = computeVoucherAmounts(draft);
  const c = '#003399';
  const vno = stripVoucherPrefix(draft.voucherNo);
  const isBank = draft.paymentMethod === 'bank';

  return `
    <div class="av-sheet av-blue" style="width:794px;box-sizing:border-box;background:#fff;color:${c};padding:34px 36px 26px;font-family:'MS PGothic','Yu Gothic','Hiragino Kaku Gothic ProN',sans-serif;line-height:1.35;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
      <div style="font-size:12px;margin-bottom:4px;">第５号様式</div>
      <div style="text-align:center;font-size:20px;font-weight:700;letter-spacing:4px;margin-bottom:8px;">収　入　金　調　書</div>
      <div style="display:flex;justify-content:flex-end;align-items:flex-end;margin-bottom:5px;font-size:12px;">
        <span>${wp.era}　<b>${avEsc(wp.year)}</b>年　<b>${avEsc(wp.month || '　')}</b>月　<b>${avEsc(wp.day || '　')}</b>日</span>
      </div>
      <table style="width:100%;border-collapse:collapse;border:2px solid ${c};table-layout:fixed;font-size:11.5px;">
        <colgroup>
          <col style="width:14%;"><col style="width:16%;"><col style="width:11%;"><col style="width:26%;"><col style="width:12%;"><col style="width:21%;">
        </colgroup>
        <tbody>
          <tr>
            <td colspan="4" style="border-bottom:1px solid ${c};border-right:1px solid ${c};"></td>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:8px 2px;">整理番号</td>
            <td style="border-bottom:1px solid ${c};padding:8px 10px;font-weight:700;">${vno ? `収-${avEsc(vno)}` : ''}</td>
          </tr>
          <tr>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:8px 2px;">年　　度</td>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;font-weight:700;font-size:12.5px;">${avEsc(wp.fiscalYearFullWidth)}</td>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;">会計名</td>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;font-weight:700;font-size:13px;">${avEsc(draft.accountName || '生徒会費')}</td>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;">科目名</td>
            <td style="border-bottom:1px solid ${c};text-align:center;font-weight:700;padding:4px 6px;word-break:break-word;">${avEsc(draft.categoryName || '')}</td>
          </tr>
          <tr>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:12px 2px;">収入金額</td>
            <td colspan="5" style="border-bottom:1px solid ${c};padding:12px 16px;">
              <div style="display:flex;align-items:center;gap:10px;">
                <div style="width:66%;">${buildDigitBoxesHtml(calc.totalAmount, 7, c, 40)}</div>
                <span style="font-size:13px;font-weight:700;">円</span>
              </div>
            </td>
          </tr>
          <tr>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:12px 4px;">件　　名</td>
            <td colspan="5" style="border-bottom:1px solid ${c};padding:12px 12px;font-size:13.5px;font-weight:700;">${avEsc(draft.subject || '')}</td>
          </tr>
          <tr>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:12px 4px;line-height:1.7;">納入者<br>・<br>収入金<br>の内訳</td>
            <td colspan="5" style="border-bottom:1px solid ${c};padding:12px 14px;height:210px;vertical-align:top;white-space:pre-wrap;font-size:11.5px;line-height:1.6;">${draft.payee ? `納入者：${avEsc(draft.payee)}\n` : ''}${avEsc(draft.content || '')}</td>
          </tr>
          <tr>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:10px 4px;">収納年月日</td>
            <td colspan="2" style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:10px 6px;">${formatWarekiBlankLine(draft.receiptDate || draft.docDate)}</td>
            <td style="border-bottom:1px solid ${c};border-right:1px solid ${c};text-align:center;padding:10px 4px;">収入区分</td>
            <td colspan="2" style="border-bottom:1px solid ${c};text-align:center;padding:10px 4px;white-space:nowrap;">
              ${renderCircledChoice('窓口徴収', !isBank, c)}
              <span>・</span>
              ${renderCircledChoice('口座振込', isBank, c)}
            </td>
          </tr>
          <tr>
            <td style="border-bottom:1px solid ${c};text-align:center;font-size:11.5px;">決裁</td>
            <td colspan="5" style="border-bottom:1px solid ${c};padding:0;">
              ${renderApprovalRow7('上記のとおり収納したので報告をします。', ['校　　長', '副校長', '教　頭', '事務長', '', '担当者', '出納責任者'], c, 54, true)}
            </td>
          </tr>
          <tr>
            <td style="text-align:center;padding:14px 4px;line-height:1.45;">預金口座<br>入金年月日</td>
            <td colspan="5" style="padding:14px 16px;font-size:12px;">${formatWarekiBlankLine(draft.depositDate)}</td>
          </tr>
        </tbody>
      </table>
      <div style="font-size:10px;margin-top:10px;line-height:1.6;display:flex;gap:6px;">
        <span style="white-space:nowrap;">（注）</span>
        <div>
          <div>１　この様式は、収入金を受け入れる場合に使用する。</div>
          <div>２　納入者が複数の場合は、収入金内訳欄に明細を記載するか、又は内訳書を添付する。</div>
          <div>３　収入金はすべて預金口座に入金する。</div>
        </div>
      </div>
    </div>
  `;
}

function buildAccountingVoucherHTML(draft = {}) {
  const t = String(draft.voucherType || 'voucher_8_2');
  if (t === 'voucher_8') return buildVoucher8HTML(draft);
  if (t === 'voucher_7') return buildVoucher7HTML(draft);
  if (t === 'voucher_5') return buildVoucher5HTML(draft);
  return buildVoucher82HTML(draft);
}

function getAccountingVoucherPageRuleCSS() {
  return '@page { size: A4 portrait; margin: 9mm 10mm; } @media print { body, html { background: #fff !important; } .av-sheet { width: 100% !important; max-width: 100% !important; padding: 0 !important; margin: 0 !important; box-shadow: none !important; border: none !important; } .av-blue { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; } }';
}

function buildAccountingVoucherFileName(draft = {}) {
  const meta = ACC_VOUCHER_TYPES.find(t => t.id === draft.voucherType) || ACC_VOUCHER_TYPES[0];
  const wp = toVoucherWarekiParts(draft.docDate, draft.fiscalYear);
  const vno = stripVoucherPrefix(draft.voucherNo);
  const prefix = draft.voucherType === 'voucher_5' ? '収' : '支';
  const subj = String(draft.subject || '').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 24);
  return [
    wp.fiscalYearFullWidth,
    meta.fileTag,
    vno ? `${prefix}-${vno}` : '',
    subj
  ].filter(Boolean).join('_') + '.pdf';
}

async function loadAccountingVoucherDocs(fiscalYear, force = false) {
  if (!sb || typeof ensureAdvisorAccessForAccounting !== 'function' || !ensureAdvisorAccessForAccounting()) return [];
  const fy = Number(fiscalYear) || new Date().getFullYear();
  if (!force && ACC_VOUCHER_STATE.loadedYear === fy) return ACC_VOUCHER_STATE.docs;
  const seq = ++_avLoadSeq;
  ACC_VOUCHER_STATE.loading = true;
  try {
    const { data, error } = await sb
      .from('advisor_documents')
      .select('id, fiscal_year, doc_type, title, doc_date, payload, linked_accounting_tx_id, created_at, updated_at')
      .eq('fiscal_year', fy)
      .in('doc_type', ['voucher_7', 'voucher_8', 'voucher_8_2', 'voucher_5'])
      .order('doc_date', { ascending: false })
      .order('updated_at', { ascending: false })
      .limit(200);
    if (seq !== _avLoadSeq) return ACC_VOUCHER_STATE.docs;
    if (error) throw error;
    ACC_VOUCHER_STATE.docs = Array.isArray(data) ? data : [];
    ACC_VOUCHER_STATE.loadedYear = fy;
    return ACC_VOUCHER_STATE.docs;
  } catch (err) {
    if (seq !== _avLoadSeq) return ACC_VOUCHER_STATE.docs;
    console.warn('[AccountingVouchers] load error:', err);
    return ACC_VOUCHER_STATE.docs;
  } finally {
    if (seq === _avLoadSeq) ACC_VOUCHER_STATE.loading = false;
  }
}

function applyAccountingVoucherPrefillIfAny(book, cats, txs) {
  const pf = typeof window !== 'undefined' ? window.__ACC_VOUCHER_PREFILL__ : null;
  if (!pf) return false;
  delete window.__ACC_VOUCHER_PREFILL__;
  if (pf.docId) {
    const found = (ACC_VOUCHER_STATE.docs || []).find(x => String(x.id) === String(pf.docId));
    if (found) {
      ACC_VOUCHER_STATE.pendingOpenDocId = '';
      ACC_VOUCHER_STATE.docId = found.id;
      ACC_VOUCHER_STATE.draft = {
        ...buildDefaultVoucherDraft({ voucherType: found.doc_type, book, categories: cats, fiscalYear: book?.fiscal_year }),
        ...(found.payload || {}),
        voucherType: found.doc_type
      };
      return true;
    }
    if (ACC_VOUCHER_STATE.loadedYear !== Number(book?.fiscal_year)) {
      ACC_VOUCHER_STATE.pendingOpenDocId = String(pf.docId);
      return true;
    }
    ACC_VOUCHER_STATE.pendingOpenDocId = '';
    return false;
  }
  ACC_VOUCHER_STATE.pendingOpenDocId = '';
  const tx = pf.txId ? (txs || []).find(t => String(t.id) === String(pf.txId)) : null;
  ACC_VOUCHER_STATE.docId = '';
  ACC_VOUCHER_STATE.draft = buildDefaultVoucherDraft({
    voucherType: pf.voucherType || '',
    book,
    tx,
    categories: cats,
    fiscalYear: pf.fiscalYear || book?.fiscal_year,
    lecturerDraft: pf.lecturerDraft || null,
    budgetRemaining: pf.budgetRemaining ?? ''
  });
  return true;
}

function renderAccountingVouchersTab(book, cats, txs) {
  const switchedBook = Boolean(
    ACC_VOUCHER_STATE.draft &&
    !ACC_VOUCHER_STATE.docId &&
    ACC_VOUCHER_STATE.draft.bookId &&
    String(ACC_VOUCHER_STATE.draft.bookId) !== String(book.id)
  );
  if (!ACC_VOUCHER_STATE.draft || Number(ACC_VOUCHER_STATE.draft.fiscalYear) !== Number(book.fiscal_year) || switchedBook) {
    const prevType = ACC_VOUCHER_STATE.draft?.voucherType || '';
    ACC_VOUCHER_STATE.docId = '';
    ACC_VOUCHER_STATE.draft = buildDefaultVoucherDraft({
      voucherType: prevType,
      book,
      categories: cats,
      fiscalYear: book.fiscal_year
    });
  }
  const d = ACC_VOUCHER_STATE.draft;
  const calc = computeVoucherAmounts(d);
  const items = Array.isArray(d.items) && d.items.length ? d.items : [{ label: '', amount: '' }];
  const saved = ACC_VOUCHER_STATE.docs || [];
  const safeDriveUrl = d.drivePdfUrl && typeof safeHttpUrl === 'function' ? safeHttpUrl(d.drivePdfUrl) : '';
  const isIncome = d.voucherType === 'voucher_5';
  const is82 = d.voucherType === 'voucher_8_2';
  const is8 = d.voucherType === 'voucher_8';
  const maxBoxDigits = is82 ? 8 : 7;
  const isDigitOverflow = calc.totalAmount >= Math.pow(10, maxBoxDigits);
  const fmtYenFn = typeof fmtYen === 'function' ? fmtYen : avFmtNum;
  const isStudentCouncilBook = ACC_STUDENT_COUNCIL_TYPES.has(String(book?.book_type || '').trim());

  return `
    <section class="p-3.5 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-3">
      ${!isStudentCouncilBook ? `
        <div class="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 font-bold">
          ℹ️ 選択中の「${avEsc(book?.name || '')}」は保護者会費・文化祭等の会計のため、通常は生徒会伝票（7号/8号/8号-2/5号）の作成は不要です（必要な場合のみ作成できます）。
        </div>
      ` : ''}
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 flex-wrap">
          ${ACC_VOUCHER_TYPES.map(t => `
            <button type="button" data-av-type="${t.id}"
              class="av-type-btn px-2.5 py-1.5 rounded-xl text-xs font-extrabold ${d.voucherType === t.id ? (t.id === 'voucher_5' ? 'bg-blue-700 text-white' : 'bg-navy-900 text-white') : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}">
              ${avEsc(t.label)}
            </button>
          `).join('')}
        </div>
        <div class="flex items-center gap-1.5 flex-wrap">
          <button type="button" id="av-new-btn" class="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold">新規</button>
          <button type="button" id="av-save-btn" class="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-extrabold">${ACC_VOUCHER_STATE.docId ? '💾 上書き保存' : '💾 履歴保存'}</button>
          <button type="button" id="av-print-btn" class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">🖨️ A4印刷 / PDF</button>
          <button type="button" id="av-drive-btn" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold">☁️ DriveにPDF保存</button>
        </div>
      </div>

      ${safeDriveUrl ? `
        <div class="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs">
          <span class="font-bold text-emerald-900 truncate">☁️ Drive保存済（非公開）：${avEsc(d.driveFileName || 'PDF')}</span>
          <a href="${avEsc(safeDriveUrl)}" target="_blank" rel="noopener noreferrer" class="shrink-0 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-extrabold">開く ↗</a>
        </div>
      ` : ''}

      <div class="grid grid-cols-1 md:grid-cols-2 gap-2">
        <div class="flex items-center gap-1.5">
          <label class="text-[11px] font-bold text-slate-600 whitespace-nowrap">保存済み:</label>
          <select id="av-history-sel" class="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="">（${saved.length}件から呼び出し）</option>
            ${saved.map(doc => `<option value="${avEsc(doc.id)}" ${ACC_VOUCHER_STATE.docId === doc.id ? 'selected' : ''}>[${avEsc((ACC_VOUCHER_TYPES.find(t => t.id === doc.doc_type) || {}).short || '')}] ${avEsc(doc.doc_date || '')} ${avEsc(doc.title)}</option>`).join('')}
          </select>
          ${ACC_VOUCHER_STATE.docId ? '<button type="button" id="av-del-btn" class="px-2 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold shrink-0">削除</button>' : ''}
        </div>
        <div class="flex items-center gap-1.5">
          <label class="text-[11px] font-bold text-slate-600 whitespace-nowrap">明細取込:</label>
          <select id="av-tx-pick" class="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="">（出納帳の取引から入力）</option>
            ${(txs || []).slice(0, 120).map(tx => `<option value="${avEsc(tx.id)}" ${d.linkedTxId === tx.id ? 'selected' : ''}>${avEsc(tx.transaction_date)} [${tx.type === 'income' ? '収' : '支'}] ${avEsc(tx.summary)} (${fmtYenFn(tx.amount)}円)</option>`).join('')}
          </select>
        </div>
      </div>

      <!-- 入力フォーム -->
      <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div>
            <label class="block text-[10px] font-bold text-slate-600 mb-0.5">起票日</label>
            <input id="av-doc-date" type="date" value="${avEsc(d.docDate || '')}" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold">
          </div>
          <div>
            <label class="block text-[10px] font-bold text-slate-600 mb-0.5">整理番号（${isIncome ? '収-' : '支-'}の後）</label>
            <input id="av-vno" type="text" value="${avEsc(d.voucherNo || '')}" placeholder="例：01" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold">
          </div>
          <div>
            <label class="block text-[10px] font-bold text-slate-600 mb-0.5">会計名</label>
            <input id="av-account-name" type="text" value="${avEsc(d.accountName || '生徒会費')}" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold">
          </div>
          <div>
            <label class="block text-[10px] font-bold text-slate-600 mb-0.5">${isIncome ? '科目名' : '支出科目'}</label>
            <input id="av-cat-name" type="text" list="av-cat-datalist" value="${avEsc(d.categoryName || '')}" placeholder="例：講師謝礼" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold">
            <datalist id="av-cat-datalist">
              ${(cats || []).filter(c => !c.is_archived).map(c => `<option value="${avEsc(c.name)}"></option>`).join('')}
            </datalist>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div>
            <label class="block text-[10px] font-bold text-slate-600 mb-0.5">件名</label>
            <input id="av-subject" type="text" value="${avEsc(d.subject || '')}" placeholder="例：〇〇先生 特別レッスン謝礼" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold">
          </div>
          <div>
            <label class="block text-[10px] font-bold text-slate-600 mb-0.5">${isIncome ? '納入者' : '支払先'}</label>
            <input id="av-payee" type="text" value="${avEsc(d.payee || '')}" placeholder="${isIncome ? '例：生徒一同' : '例：氏名・業者名'}" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold">
          </div>
          <div class="${isIncome ? '' : 'grid grid-cols-2 gap-1.5'}">
            <div>
              <label class="block text-[10px] font-bold text-slate-600 mb-0.5">${isIncome ? '収入区分' : '支払方法'}</label>
              <select id="av-pm" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold">
                ${isIncome
                  ? `<option value="direct" ${d.paymentMethod !== 'bank' ? 'selected' : ''}>窓口徴収</option><option value="bank" ${d.paymentMethod === 'bank' ? 'selected' : ''}>口座振込</option>`
                  : `<option value="direct" ${d.paymentMethod !== 'bank' ? 'selected' : ''}>直払</option><option value="bank" ${d.paymentMethod === 'bank' ? 'selected' : ''}>口座振込</option>`}
              </select>
            </div>
            ${!isIncome ? `
              <div>
                <label class="block text-[10px] font-bold text-slate-600 mb-0.5">予算残額</label>
                <input id="av-budget-rem" type="number" value="${avEsc(d.budgetRemaining || '')}" placeholder="任意" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs text-right tabular-nums">
              </div>
            ` : ''}
          </div>
        </div>

        ${isIncome ? `
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div>
              <label class="block text-[10px] font-bold text-slate-600 mb-0.5">収納年月日</label>
              <input id="av-receipt-date" type="date" value="${avEsc(d.receiptDate || '')}" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold">
            </div>
            <div>
              <label class="block text-[10px] font-bold text-slate-600 mb-0.5">預金口座入金年月日</label>
              <input id="av-deposit-date" type="date" value="${avEsc(d.depositDate || '')}" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold">
            </div>
          </div>
        ` : ((is8 || is82) ? `
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div>
              <label class="block text-[10px] font-bold text-slate-600 mb-0.5">受領日（任意）</label>
              <input id="av-receipt-date" type="date" value="${avEsc(d.receiptDate || '')}" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold">
            </div>
          </div>
        ` : '')}

        <div>
          <label class="block text-[10px] font-bold text-slate-600 mb-0.5">${isIncome ? '収入金の内訳' : '内容（複数行可）'}</label>
          <textarea id="av-content" rows="2" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs">${avEsc(d.content || '')}</textarea>
        </div>

        <!-- 金額内訳＋IB手数料 -->
        <div class="space-y-1.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-[11px] font-extrabold text-slate-700">金額内訳（最大10行）　合計：<span id="av-total-disp" class="text-indigo-700 tabular-nums">${avFmtNum(calc.totalAmount)}</span>円</span>
            <div class="flex items-center gap-2 flex-wrap">
              ${!isIncome ? `
                <label class="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700 cursor-pointer">
                  <input id="av-use-ib" type="checkbox" ${d.useIb ? 'checked' : ''}> IB支払い
                </label>
                <input id="av-ib-fee" type="number" min="0" value="${avEsc(d.ibFee ?? '385')}" class="w-20 px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs text-right tabular-nums ${d.useIb ? '' : 'opacity-50'}" title="IB手数料（円）">
              ` : ''}
              <button type="button" id="av-copy-items-btn" class="px-2 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 text-[11px] font-extrabold">📋 内訳を内容へ反映</button>
              <button type="button" id="av-add-item-btn" class="px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-extrabold">＋ 内訳行</button>
            </div>
          </div>
          <div id="av-overflow-warn" class="${isDigitOverflow ? '' : 'hidden'} px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-300 text-[11px] font-bold text-amber-900">⚠️ 金額が標準マス数（${maxBoxDigits}マス）を超えているため、切り捨てずマスを自動拡張して表示しています。</div>
          <div id="av-items-wrap" class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            ${items.map((it, idx) => `
              <div class="flex items-center gap-1">
                <input data-av-item-label="${idx}" type="text" value="${avEsc(it.label || '')}" placeholder="メモ${idx + 1}" class="flex-1 min-w-0 px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs">
                <input data-av-item-amt="${idx}" type="number" min="0" value="${avEsc(it.amount || '')}" placeholder="金額(円)" class="w-28 px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs text-right tabular-nums font-bold">
                ${items.length > 1 ? `<button type="button" data-av-item-del="${idx}" class="av-item-del px-2 py-1 rounded-lg bg-rose-50 text-rose-600 text-xs font-bold">×</button>` : ''}
              </div>
            `).join('')}
          </div>
        </div>

        ${is82 ? `
          <div class="pt-2 border-t border-slate-200 space-y-1.5">
            <div class="text-[11px] font-extrabold text-slate-700">下段：資金前渡（概算払）精算報告票（任意・後日入力可）</div>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div>
                <label class="block text-[10px] font-bold text-slate-600 mb-0.5">前渡金 A（円）</label>
                <input id="av-adv-amt" type="number" min="0" value="${avEsc(d.advanceAmount ?? '')}" placeholder="${calc.totalAmount || ''}" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs text-right tabular-nums font-bold">
              </div>
              <div>
                <label class="block text-[10px] font-bold text-slate-600 mb-0.5">支出額 B（円）</label>
                <input id="av-act-amt" type="number" min="0" value="${avEsc(d.actualExpense ?? '')}" placeholder="精算後入力" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs text-right tabular-nums font-bold">
              </div>
              <div>
                <label class="block text-[10px] font-bold text-slate-600 mb-0.5">残額 C＝A−B</label>
                <div id="av-bal-disp" class="px-2 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-xs text-right tabular-nums font-extrabold text-slate-800">${calc.settlementBalance !== null ? `${avFmtNum(calc.settlementBalance)} 円` : '—'}</div>
              </div>
              <div>
                <label class="block text-[10px] font-bold text-slate-600 mb-0.5">精算報告日</label>
                <input id="av-st-date" type="date" value="${avEsc(d.settlementDate || '')}" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold">
              </div>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div class="sm:col-span-2">
                <label class="block text-[10px] font-bold text-slate-600 mb-0.5">精算内容</label>
                <input id="av-st-content" type="text" value="${avEsc(d.settlementContent || '')}" placeholder="例：領収書添付のとおり精算" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs">
              </div>
              <div>
                <label class="block text-[10px] font-bold text-slate-600 mb-0.5">不足時の8号整理番号</label>
                <input id="av-short-vno" type="text" value="${avEsc(d.shortageVoucherNo || '')}" placeholder="任意" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs">
              </div>
            </div>
          </div>
        ` : ''}
      </div>

      <!-- A4プレビュー -->
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <span class="text-[11px] font-bold text-slate-500">※ A4縦1枚プレビュー（保存先：Googleドライブ 非公開フォルダ）</span>
        <button type="button" id="av-fit-toggle" class="min-h-[36px] px-3 py-1 rounded-xl bg-white border border-slate-300 text-slate-700 text-[11px] font-extrabold">全体表示 / 100%</button>
      </div>
      <div id="av-preview-stage" class="p-2 sm:p-4 rounded-2xl bg-slate-100 border border-slate-200 overflow-x-auto">
        <div id="av-preview-paper" data-a4-scale-inner="1" class="mx-auto bg-white shadow-md border border-slate-300" style="width:794px;">
          ${buildAccountingVoucherHTML(d)}
        </div>
      </div>
    </section>
  `;
}

function bindAccountingVouchersTab(book, cats, txs) {
  ACC_VOUCHER_STATE.previewScaler?.destroy();
  ACC_VOUCHER_STATE.previewScaler = null;

  const stage = document.getElementById('av-preview-stage');
  if (stage && typeof bindResponsiveA4Preview === 'function') {
    ACC_VOUCHER_STATE.previewScaler = bindResponsiveA4Preview(stage, {
      baseWidth: 794,
      toggleBtnEl: document.getElementById('av-fit-toggle'),
      defaultFit: true
    });
  }

  // 初回のみ保存済み伝票を読み込んで再描画
  if (ACC_VOUCHER_STATE.loadedYear !== Number(book.fiscal_year) && !ACC_VOUCHER_STATE.loading) {
    loadAccountingVoucherDocs(book.fiscal_year).then(() => {
      if (ACC_VOUCHER_STATE.pendingOpenDocId) {
        const targetId = ACC_VOUCHER_STATE.pendingOpenDocId;
        ACC_VOUCHER_STATE.pendingOpenDocId = '';
        const found = (ACC_VOUCHER_STATE.docs || []).find(x => String(x.id) === String(targetId));
        if (found) {
          ACC_VOUCHER_STATE.docId = found.id;
          ACC_VOUCHER_STATE.draft = {
            ...buildDefaultVoucherDraft({ voucherType: found.doc_type, book, categories: cats, fiscalYear: book.fiscal_year }),
            ...(found.payload || {}),
            voucherType: found.doc_type
          };
        }
      }
      if (ui.tab === 'accounting' && ACC_STATE.subTab === 'vouchers') renderView();
    });
  }

  const d = ACC_VOUCHER_STATE.draft;
  if (!d) return;

  const refreshPreview = () => {
    const calc = computeVoucherAmounts(d);
    const totalEl = document.getElementById('av-total-disp');
    if (totalEl) totalEl.textContent = avFmtNum(calc.totalAmount);
    const warnEl = document.getElementById('av-overflow-warn');
    if (warnEl) {
      const maxBox = d.voucherType === 'voucher_8_2' ? 8 : 7;
      warnEl.classList.toggle('hidden', calc.totalAmount < Math.pow(10, maxBox));
    }
    const balEl = document.getElementById('av-bal-disp');
    if (balEl) balEl.textContent = calc.settlementBalance !== null ? `${avFmtNum(calc.settlementBalance)} 円` : '—';
    const paper = document.getElementById('av-preview-paper');
    if (paper) {
      paper.innerHTML = buildAccountingVoucherHTML(d);
      ACC_VOUCHER_STATE.previewScaler?.refresh();
    }
  };

  document.querySelectorAll('.av-type-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      d.voucherType = btn.dataset.avType;
      if (d.voucherType === 'voucher_5') d.useIb = false;
      renderView();
    });
  });

  document.getElementById('av-new-btn')?.addEventListener('click', () => {
    ACC_VOUCHER_STATE.docId = '';
    ACC_VOUCHER_STATE.draft = buildDefaultVoucherDraft({
      voucherType: d.voucherType,
      book,
      categories: cats,
      fiscalYear: book.fiscal_year
    });
    renderView();
  });

  document.getElementById('av-history-sel')?.addEventListener('change', e => {
    const id = e.target.value;
    if (!id) return;
    const found = (ACC_VOUCHER_STATE.docs || []).find(x => x.id === id);
    if (!found) return;
    ACC_VOUCHER_STATE.docId = found.id;
    ACC_VOUCHER_STATE.draft = {
      ...buildDefaultVoucherDraft({ voucherType: found.doc_type, book, categories: cats, fiscalYear: book.fiscal_year }),
      ...(found.payload || {}),
      voucherType: found.doc_type
    };
    renderView();
  });

  document.getElementById('av-tx-pick')?.addEventListener('change', e => {
    const txId = e.target.value;
    if (!txId) return;
    const tx = (txs || []).find(x => String(x.id) === String(txId));
    if (!tx) return;
    ACC_VOUCHER_STATE.docId = '';
    ACC_VOUCHER_STATE.draft = buildDefaultVoucherDraft({
      book,
      tx,
      categories: cats,
      fiscalYear: book.fiscal_year
    });
    renderView();
  });

  const bindField = (id, key, transform = v => v) => {
    const el = document.getElementById(id);
    if (!el) return;
    const handler = () => {
      d[key] = el.type === 'checkbox' ? el.checked : transform(el.value);
      if (id === 'av-use-ib') {
        const feeEl = document.getElementById('av-ib-fee');
        if (feeEl) feeEl.classList.toggle('opacity-50', !d.useIb);
      }
      refreshPreview();
    };
    el.addEventListener(el.tagName === 'SELECT' || el.type === 'checkbox' || el.type === 'date' ? 'change' : 'input', handler);
  };

  bindField('av-doc-date', 'docDate');
  bindField('av-vno', 'voucherNo');
  bindField('av-account-name', 'accountName');
  bindField('av-cat-name', 'categoryName');
  bindField('av-subject', 'subject');
  bindField('av-payee', 'payee');
  bindField('av-pm', 'paymentMethod');
  bindField('av-budget-rem', 'budgetRemaining');
  bindField('av-content', 'content');
  bindField('av-use-ib', 'useIb');
  bindField('av-ib-fee', 'ibFee');
  bindField('av-adv-amt', 'advanceAmount');
  bindField('av-act-amt', 'actualExpense');
  bindField('av-st-date', 'settlementDate');
  bindField('av-st-content', 'settlementContent');
  bindField('av-short-vno', 'shortageVoucherNo');
  bindField('av-receipt-date', 'receiptDate');
  bindField('av-deposit-date', 'depositDate');

  document.getElementById('av-copy-items-btn')?.addEventListener('click', () => {
    const lines = [];
    (Array.isArray(d.items) ? d.items : []).forEach(it => {
      const label = String(it?.label || '').trim();
      const amt = avParseAmount(it?.amount);
      if (label && amt !== null && amt > 0) lines.push(`${label}　${avFmtNum(amt)}円`);
      else if (label) lines.push(label);
      else if (amt !== null && amt > 0) lines.push(`${avFmtNum(amt)}円`);
    });
    const calc = computeVoucherAmounts(d);
    if (calc.useIb && calc.ibFee > 0) {
      lines.push(`IB振込手数料　${avFmtNum(calc.ibFee)}円`);
    }
    if (!lines.length) {
      showToast('転記する内訳が入力されていません', 'warn');
      return;
    }
    d.content = lines.join('\n');
    const contentEl = document.getElementById('av-content');
    if (contentEl) contentEl.value = d.content;
    refreshPreview();
    showToast('内訳を内容欄へ反映しました', 'success');
  });

  document.getElementById('av-add-item-btn')?.addEventListener('click', () => {
    if (!Array.isArray(d.items)) d.items = [];
    if (d.items.length >= 10) {
      showToast('内訳行は最大10行までです', 'warn');
      return;
    }
    d.items.push({ label: '', amount: '' });
    renderView();
  });

  document.querySelectorAll('[data-av-item-label]').forEach(el => {
    el.addEventListener('input', () => {
      const idx = parseInt(el.dataset.avItemLabel, 10);
      if (d.items?.[idx]) d.items[idx].label = el.value;
    });
  });
  document.querySelectorAll('[data-av-item-amt]').forEach(el => {
    el.addEventListener('input', () => {
      const idx = parseInt(el.dataset.avItemAmt, 10);
      if (d.items?.[idx]) d.items[idx].amount = el.value;
      refreshPreview();
    });
  });
  document.querySelectorAll('.av-item-del').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.dataset.avItemDel, 10);
      if (Array.isArray(d.items) && d.items.length > 1) {
        d.items.splice(idx, 1);
        renderView();
      }
    });
  });

  const persistVoucherDoc = async () => {
    const calc = computeVoucherAmounts(d);
    const meta = ACC_VOUCHER_TYPES.find(t => t.id === d.voucherType) || ACC_VOUCHER_TYPES[0];
    const title = `${d.subject || meta.short} (${avFmtNum(calc.totalAmount)}円)`.trim().slice(0, 120);
    const rowPayload = {
      fiscal_year: Number(book.fiscal_year),
      doc_type: d.voucherType,
      title,
      doc_date: d.docDate || null,
      payload: d,
      linked_accounting_tx_id: d.linkedTxId || null
    };
    let savedRow = null;
    if (ACC_VOUCHER_STATE.docId) {
      const updRes = await sb.from('advisor_documents').update(rowPayload).eq('id', ACC_VOUCHER_STATE.docId).select('id');
      assertAffectedRows(updRes, 1, '伝票が見つからないか、更新権限がありません');
      savedRow = { id: ACC_VOUCHER_STATE.docId, ...rowPayload };
    } else {
      const { data, error } = await sb.from('advisor_documents').insert(rowPayload).select().single();
      if (error) throw error;
      savedRow = data;
      ACC_VOUCHER_STATE.docId = savedRow.id;
    }
    await loadAccountingVoucherDocs(book.fiscal_year, true);
    return savedRow;
  };

  document.getElementById('av-save-btn')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
    try {
      const savedRow = await persistVoucherDoc();
      if (savedRow && typeof window.syncAdvisorAutoWorkflowTask === 'function') {
        const fyV = Number(book.fiscal_year);
        if (d.linkedTxId) {
          await window.syncAdvisorAutoWorkflowTask({
            kind: 'accounting',
            fiscalYear: fyV,
            itemKey: `acc_voucher:${d.bookId || book.id}:${d.linkedTxId}`,
            title: `[生徒会伝票] ${book.name}：${savedRow.title}`,
            dueDate: d.docDate || '',
            phase: 'voucher',
            phaseLabel: '🧾 生徒会伝票 作成・提出',
            noteAppend: '✓ 伝票履歴保存済（提出・決裁後に完了チェック）'
          }).catch(() => {});
        } else if (savedRow.id) {
          await window.syncAdvisorAutoWorkflowTask({
            kind: 'accounting',
            fiscalYear: fyV,
            itemKey: `acc_voucher_doc:${savedRow.id}`,
            title: `[生徒会伝票] ${savedRow.title}（提出・決裁）`,
            description: `会計ブック：${book.name}`,
            dueDate: d.docDate || '',
            phase: 'voucher',
            phaseLabel: '🧾 生徒会伝票 作成・提出'
          }).catch(() => {});
        }
      }
      showToast('伝票を保存しました', 'success');
      renderView();
    } catch (err) {
      showToast(`保存失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
    }
  }));

  document.getElementById('av-del-btn')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
    if (!ACC_VOUCHER_STATE.docId) return;
    const ok = await openConfirmDialog({
      title: '伝票履歴を削除しますか？',
      message: '保存済みの伝票データを削除します（Googleドライブ上のPDFは残ります）。',
      confirmLabel: '削除する',
      tone: 'danger'
    });
    if (!ok) return;
    try {
      const deletedDocId = ACC_VOUCHER_STATE.docId;
      const fyDel = Number(book.fiscal_year);
      const delRes = await sb.from('advisor_documents').delete().eq('id', deletedDocId).select('id');
      assertAffectedRows(delRes, 1, '伝票が見つからないか、削除権限がありません');
      if (deletedDocId && typeof window.syncAdvisorAutoWorkflowTask === 'function') {
        await window.syncAdvisorAutoWorkflowTask({
          kind: 'accounting',
          fiscalYear: fyDel,
          itemKey: `acc_voucher_doc:${deletedDocId}`,
          removeIfOpen: true
        }).catch(() => {});
      }
      ACC_VOUCHER_STATE.docId = '';
      ACC_VOUCHER_STATE.draft = buildDefaultVoucherDraft({ voucherType: d.voucherType, book, categories: cats, fiscalYear: book.fiscal_year });
      await loadAccountingVoucherDocs(book.fiscal_year, true);
      showToast('伝票履歴を削除しました', 'success');
      renderView();
    } catch (err) {
      showToast(`削除失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
    }
  }));

  document.getElementById('av-print-btn')?.addEventListener('click', () => {
    const html = buildAccountingVoucherHTML(d);
    const title = buildAccountingVoucherFileName(d).replace(/\.pdf$/i, '');
    if (typeof printHtmlViaPrintRoot === 'function') {
      printHtmlViaPrintRoot(html, title, { pageStyle: getAccountingVoucherPageRuleCSS() });
    } else {
      window.print();
    }
  });

  document.getElementById('av-drive-btn')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
    try {
      const html = buildAccountingVoucherHTML(d);
      const fileName = buildAccountingVoucherFileName(d);
      const wp = toVoucherWarekiParts(d.docDate, book.fiscal_year);
      showToast('PDFを生成してGoogleドライブへ保存中...', 'info');
      const res = await savePrintableHtmlPdfToDrive({
        html,
        fileName,
        category: 'accounting_pdf',
        subFolder: `${wp.fiscalYearFullWidth}/会計帳票PDF`,
        fitSinglePage: true,
        marginMm: 6
      });
      d.drivePdfUrl = res.fileUrl;
      d.driveFileName = res.fileName || fileName;
      try {
        const savedRow = await persistVoucherDoc();
        if (savedRow && typeof window.syncAdvisorAutoWorkflowTask === 'function') {
          const fyV = Number(book.fiscal_year);
          if (d.linkedTxId) {
            await window.syncAdvisorAutoWorkflowTask({
              kind: 'accounting',
              fiscalYear: fyV,
              itemKey: `acc_voucher:${d.bookId || book.id}:${d.linkedTxId}`,
              title: `[生徒会伝票] ${book.name}：${savedRow.title}`,
              dueDate: d.docDate || '',
              phase: 'voucher',
              phaseLabel: '🧾 生徒会伝票 作成・提出',
              noteAppend: '✓ Drive PDF保存済（提出・決裁後に完了チェック）'
            }).catch(() => {});
          } else if (savedRow.id) {
            await window.syncAdvisorAutoWorkflowTask({
              kind: 'accounting',
              fiscalYear: fyV,
              itemKey: `acc_voucher_doc:${savedRow.id}`,
              title: `[生徒会伝票] ${savedRow.title}（提出・決裁）`,
              description: `会計ブック：${book.name}`,
              dueDate: d.docDate || '',
              phase: 'voucher',
              phaseLabel: '🧾 生徒会伝票 作成・提出',
              noteAppend: '✓ Drive PDF保存済（提出・決裁後に完了チェック）'
            }).catch(() => {});
          }
        }
      } catch (saveErr) {
        console.warn('[AccountingVouchers] PDF saved to Drive but DB history update failed:', saveErr);
      }
      showToast('☁️ Googleドライブ（非公開）へPDF保存しました', 'success');
      renderView();
    } catch (err) {
      showToast(`Drive保存失敗：${err?.message || err}`, 'error');
    }
  }, { label: '⏳ PDF保存中...' }));
}

function openAccountingVoucherWithPrefill(prefill = {}) {
  if (typeof window !== 'undefined') {
    window.__ACC_VOUCHER_PREFILL__ = prefill;
  }
  if (typeof ACC_STATE !== 'undefined') {
    ACC_STATE.subTab = 'vouchers';
  }
  if (typeof navigate === 'function') navigate('accounting');
  else if (typeof ui !== 'undefined' && typeof renderView === 'function') {
    ui.tab = 'accounting';
    renderView();
  }
}

if (typeof window !== 'undefined') {
  window.resetAccountingVouchersState = resetAccountingVouchersState;
  window.openAccountingVoucherWithPrefill = openAccountingVoucherWithPrefill;
  window.renderAccountingVouchersTab = renderAccountingVouchersTab;
  window.bindAccountingVouchersTab = bindAccountingVouchersTab;
  window.applyAccountingVoucherPrefillIfAny = applyAccountingVoucherPrefillIfAny;
}

if (typeof globalThis !== 'undefined') {
  globalThis.ChoirPure = Object.assign(globalThis.ChoirPure || {}, {
    formatVoucherDigits,
    toVoucherWarekiParts,
    computeVoucherAmounts,
    resolveDefaultVoucherAccountName,
    resolveDefaultVoucherType,
    buildDefaultVoucherDraft,
    buildAccountingVoucherHTML,
    buildAccountingVoucherFileName
  });
}
