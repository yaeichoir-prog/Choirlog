/** ChoirLog Advisor Accounting Module */
// ============================================================================
// ChoirLog 顧問専用「マルチ会計管理＆決算書出力」モジュール [v20.120]
// ============================================================================
// 配置先：js/accounting.js（TAB_SCRIPT_DEPS.accounting で顧問のみ遅延読込）
// ============================================================================

const ACCOUNTING_BUCKET = 'accounting_receipts';

const ACCOUNTING_BOOK_TYPES = [
  { id: 'parents', label: '保護者会費（学校活動費）', short: '保護' },
  { id: 'student_council_lecturer', label: '生徒会費（講師）', short: '生徒講師' },
  { id: 'student_council', label: '生徒会費（部費）', short: '生徒部費' },
  { id: 'student_council_competition', label: '生徒会費（大会登録補助費）', short: '大会補助' },
  { id: 'student_council_concert', label: '生徒会費（定演会場補助費）', short: '定演補助' },
  { id: 'cultural_festival', label: '文化祭会計', short: '文化祭' },
  { id: 'student_council_prefectural', label: '生徒会費（県費支出・旧枠）', short: '県費支出' },
  { id: 'general', label: '部費（生徒集金）', short: '部費' },
  { id: 'special_event', label: '大会・遠征特別会計', short: '遠征' },
  { id: 'agency_deposit', label: '楽譜・個人物品（預り金）', short: '楽譜' },
  { id: 'school_budget', label: '学校配当予算（消化メモ）', short: '学校' }
];

const ACCOUNTING_STUDENT_COUNCIL_BOOK_TYPES = new Set([
  'student_council',
  'student_council_lecturer',
  'student_council_concert',
  'student_council_competition',
  'student_council_prefectural'
]);

const ACCOUNTING_BOOK_TEMPLATES = [
  {
    key: 'parents',
    label: '保護者会費（学校活動費）',
    bookType: 'parents',
    defaultName: '保護者会費',
    shortCode: '保護',
    defaultNote: '',
    income: ['学校活動費（保護者会費）', '生徒会費等補助', 'チケット代', '雑収入'],
    expense: ['定期演奏会会場費', '定期演奏会経費', '練習会場費', '会費・参加費', '交流費', '楽譜費', '交通・通信費', '謝礼', '雑費']
  },
  {
    key: 'student_council',
    label: '生徒会費（通常部費・備品）',
    bookType: 'student_council',
    defaultName: '生徒会費',
    shortCode: '生徒会',
    defaultNote: '部員数によって増減（備品購入・活動費）',
    income: [{ name: '生徒会費（部費）配当', note: '部員数により増減' }],
    expense: ['備品購入費', '楽器・機材購入費', '備品修理・保守費', '消耗品費', '楽譜・教材費', '雑費']
  },
  {
    key: 'student_council_lecturer',
    label: '生徒会費（講師用）',
    bookType: 'student_council_lecturer',
    defaultName: '生徒会費（講師用）',
    shortCode: '生徒講師',
    defaultNote: '半年につき約20回分の講師予算枠',
    income: [{ name: '生徒会費（講師）配当', note: '半年約20回分目安' }],
    expense: ['講師謝礼', '伴奏者謝礼', '交通費', '雑費']
  },
  {
    key: 'student_council_concert',
    label: '生徒会費（定期演奏会補助費・5万円）',
    bookType: 'student_council_concert',
    defaultName: '生徒会費（定期演奏会補助費）',
    shortCode: '定演補助',
    defaultNote: '定期演奏会会場補助費（標準予算5万円）',
    income: [{ name: '生徒会費（定演会場補助費）', budget_amount: 50000 }],
    expense: [{ name: '定期演奏会会場費', budget_amount: 50000 }, '付帯設備・設営費', '雑費']
  },
  {
    key: 'cultural_festival',
    label: '文化祭で使えるお金（約1.5万円目安）',
    bookType: 'cultural_festival',
    defaultName: '文化祭で使えるお金',
    shortCode: '文化祭',
    defaultNote: '年によって増減あり（目安1.5万円）',
    income: [{ name: '文化祭配当金', budget_amount: 15000, note: '年により増減' }, '文化祭関連収入'],
    expense: [{ name: '装飾・設営費', budget_amount: 15000 }, '衣装・小道具費', '印刷・広報費', '消耗品費', '雑費']
  },
  {
    key: 'student_council_competition',
    label: '生徒会費（大会登録補助費・10万円）',
    bookType: 'student_council_competition',
    defaultName: '生徒会費（大会登録補助費）',
    shortCode: '大会補助',
    defaultNote: '大会参加登録補助費（標準予算10万円）',
    income: [{ name: '生徒会費（大会登録補助費）', budget_amount: 100000 }],
    expense: [{ name: '大会参加登録料', budget_amount: 100000 }, '伴奏・出演関連費', '雑費']
  },
  {
    key: 'custom',
    label: '空のブック（名前・科目を自由設定）',
    bookType: 'general',
    defaultName: '',
    shortCode: '会計',
    defaultNote: '',
    income: [],
    expense: []
  }
];

const ACCOUNTING_PAYMENT_LABELS = {
  cash: '現金',
  bank: '口座',
  advisor_advance: '顧問立替'
};

const ACCOUNTING_REIMB_LABELS = {
  none: '対象外',
  pending: '立替未精算',
  settled: '立替精算済'
};

const ACCOUNTING_STATUS_LABELS = {
  confirmed: '確定済',
  planned: '支払・入金予定'
};

const ACCOUNTING_ENTRY_KIND_LABELS = {
  normal: '通常収支',
  advance_in: '立替・借入受入',
  advance_repay: '立替・借入返済'
};

// 顧問専用会計の画面ローカル状態（ログアウト時はリセット）
const ACC_STATE = {
  loaded: false,
  loading: false,
  error: '',
  books: [],
  categories: [],
  transactions: [],
  loadedYear: null,
  selectedYear: null,
  selectedBookId: '',
  allBooksView: false,
  subTab: 'ledger', // 'ledger' | 'budget' | 'reports'
  filterMonth: 'all',
  filterCategoryId: 'all',
  filterPayment: 'all', // 'all' | 'cash' | 'bank' | 'advisor_advance' | 'pending_advance' | 'planned' | 'advance_transfer'
  filterKeyword: '',
  reportType: 'settlement', // 'settlement' | 'ledger' | 'receipts'
  optShowBudget: true,
  optShowAudit: true,
  optShowAutoNotes: false,
  optShowZeroCats: true,
  optShowActualBreakdown: false,
  reportDateText: '',
  feeSim: null,
  signedUrlCache: new Map() // path -> { url, expiresAt }
};

let _accLoadSeq = 0;
let _accPreviewScaler = null;

function resetAccountingState() {
  _accLoadSeq += 1;
  _accPreviewScaler?.destroy();
  _accPreviewScaler = null;
  ACC_STATE.loaded = false;
  ACC_STATE.loading = false;
  ACC_STATE.error = '';
  ACC_STATE.books = [];
  ACC_STATE.categories = [];
  ACC_STATE.transactions = [];
  ACC_STATE.loadedYear = null;
  ACC_STATE.selectedYear = null;
  ACC_STATE.selectedBookId = '';
  ACC_STATE.allBooksView = false;
  ACC_STATE.subTab = 'ledger';
  ACC_STATE.filterMonth = 'all';
  ACC_STATE.filterCategoryId = 'all';
  ACC_STATE.filterPayment = 'all';
  ACC_STATE.filterKeyword = '';
  ACC_STATE.feeSim = null;
  ACC_STATE.signedUrlCache.clear();
  if (typeof resetAccountingVouchersState === 'function') resetAccountingVouchersState();
  if (typeof window !== 'undefined') {
    delete window.__ADV_DOC_PREFILL__;
    delete window.__ACC_VOUCHER_PREFILL__;
  }
}

// ----------------------------------------------------------------------------
// 1. 純粋計算・整形関数（ChoirPure 登録＆単体テスト対象）
// ----------------------------------------------------------------------------

function fmtYen(n, { signed = false } = {}) {
  const num = Number(n) || 0;
  const absStr = Math.abs(Math.round(num)).toLocaleString('ja-JP');
  if (num < 0) return `-${absStr}`;
  if (signed && num > 0) return `+${absStr}`;
  return absStr;
}

function normalizeAccountingTemplateCategory(item, type, idx = 0) {
  const isObj = item && typeof item === 'object';
  const name = String(isObj ? (item.name ?? '') : (item ?? '')).trim();
  const hasBudget = isObj && item.budget_amount !== undefined && item.budget_amount !== null && item.budget_amount !== '';
  const budget_amount = hasBudget ? Math.trunc(Number(item.budget_amount) || 0) : null;
  const note = isObj && item.note ? String(item.note).trim() : null;
  return {
    type: type === 'income' ? 'income' : 'expense',
    name,
    budget_amount,
    sort_order: (idx + 1) * 10,
    note
  };
}

function requiresAccountingVoucherDocument(bookOrType) {
  const bt = typeof bookOrType === 'object' && bookOrType !== null
    ? String(bookOrType.book_type || '').trim()
    : String(bookOrType || '').trim();
  return ACCOUNTING_STUDENT_COUNCIL_BOOK_TYPES.has(bt);
}

function sortAccountingBooksParentsFirst(books = []) {
  const rank = b => {
    if (String(b?.book_type || '').trim() === 'parents') return 0;
    if (String(b?.name || '').includes('保護者会')) return 1;
    return 2;
  };
  return (Array.isArray(books) ? books : [])
    .map((b, i) => ({ b, i, r: rank(b) }))
    .sort((a, b) => (a.r - b.r) || (a.i - b.i))
    .map(x => x.b);
}

const ACCOUNTING_VOUCHER_LABELS = {
  voucher_7: '支出7号（伺票＋決定票）',
  voucher_8: '支出8号（立替事前承認）',
  voucher_8_2: '支出8号-2（前渡・精算）',
  voucher_5: '収入5号（収入金調書）'
};

function resolveAccountingProposalAction({
  book = null,
  txType = 'expense',
  paymentStyle = 'normal',
  categoryName = ''
} = {}) {
  const needsVoucher = requiresAccountingVoucherDocument(book);
  const isIncome = txType === 'income';
  const bt = String(book?.book_type || '').trim();
  const isLecturerOrHonorarium = bt === 'student_council_lecturer' || /謝礼/.test(String(categoryName || ''));
  let status = 'confirmed';
  let payment_method = 'cash';
  let reimbursement_status = 'none';
  let voucherType = '';

  if (isIncome) {
    status = 'confirmed';
    payment_method = paymentStyle === 'bank' ? 'bank' : 'cash';
    reimbursement_status = 'none';
    voucherType = needsVoucher ? 'voucher_5' : '';
  } else if (paymentStyle === 'advance_request') {
    status = 'planned';
    payment_method = 'cash';
    reimbursement_status = 'none';
    voucherType = needsVoucher ? 'voucher_8_2' : '';
  } else if (paymentStyle === 'advisor_advance') {
    status = 'confirmed';
    payment_method = 'advisor_advance';
    reimbursement_status = 'pending';
    voucherType = needsVoucher ? 'voucher_8' : '';
  } else if (paymentStyle === 'bank') {
    status = 'confirmed';
    payment_method = 'bank';
    reimbursement_status = 'none';
    voucherType = needsVoucher ? (isLecturerOrHonorarium ? 'voucher_8_2' : 'voucher_7') : '';
  } else {
    status = 'confirmed';
    payment_method = 'cash';
    reimbursement_status = 'none';
    voucherType = needsVoucher ? (isLecturerOrHonorarium ? 'voucher_8_2' : 'voucher_7') : '';
  }

  return {
    needsVoucher,
    voucherType,
    voucherLabel: voucherType ? (ACCOUNTING_VOUCHER_LABELS[voucherType] || '') : '',
    status,
    payment_method,
    reimbursement_status
  };
}

function buildAccountingProposalWalletOptions(books = [], categories = [], transactions = [], fiscalYear = null) {
  const hasFy = fiscalYear !== null && fiscalYear !== undefined && fiscalYear !== '';
  const targetFy = hasFy ? Number(fiscalYear) : null;
  return sortAccountingBooksParentsFirst(books)
    .filter(b => b && !b.is_closed && (!hasFy || Number(b.fiscal_year) === targetFy))
    .map(book => {
      const bookCats = (Array.isArray(categories) ? categories : []).filter(c => c && c.book_id === book.id && !c.is_archived);
      const bookTxs = (Array.isArray(transactions) ? transactions : []).filter(t => t && t.book_id === book.id);
      const summary = computeAccountingSummary(book, bookTxs);
      const budgetCats = bookCats.filter(c => c.type === 'expense' && c.budget_amount !== null && c.budget_amount !== undefined && c.budget_amount !== '');
      const expenseBudgetTotal = budgetCats.length > 0
        ? budgetCats.reduce((sum, c) => sum + (Number(c.budget_amount) || 0), 0)
        : null;
      const expenseRemaining = expenseBudgetTotal !== null
        ? expenseBudgetTotal - (summary.totalExpense + summary.plannedExpense)
        : null;
      return {
        book,
        balance: summary.bookBalance,
        projectedBalance: summary.projectedBalance,
        totalExpense: summary.totalExpense,
        plannedExpense: summary.plannedExpense,
        expenseBudgetTotal,
        expenseRemaining,
        needsVoucher: requiresAccountingVoucherDocument(book)
      };
    });
}

function getDefaultAccountingFiscalYear() {
  if (typeof getFiscalYearFromISO === 'function' && typeof getTodayISO === 'function') {
    const fy = getFiscalYearFromISO(getTodayISO());
    if (fy) return fy;
  }
  const now = new Date();
  return now.getMonth() + 1 >= 4 ? now.getFullYear() : now.getFullYear() - 1;
}

function getDefaultReportPeriodText(fy) {
  const y = Number(fy) || getDefaultAccountingFiscalYear();
  return `${y}年4月1日 〜 ${y + 1}年3月31日`;
}

function formatAccountingVoucherNo(fiscalYear, shortCode, seqNum) {
  const fy2 = String(Number(fiscalYear) || getDefaultAccountingFiscalYear()).slice(-2).padStart(2, '0');
  const code = String(shortCode || '会計').trim() || '会計';
  const seq = String(Math.max(1, Math.floor(Number(seqNum) || 1))).padStart(3, '0');
  return `${fy2}-${code}-${seq}`;
}

function isVoucherEligibleAccountingTx(tx) {
  if (!tx) return false;
  return String(tx.status || 'confirmed') !== 'planned' && String(tx.entry_kind || 'normal') === 'normal';
}

function suggestNextAccountingVoucherNo(book, transactions = []) {
  const fy = Number(book?.fiscal_year) || getDefaultAccountingFiscalYear();
  const code = String(book?.short_code || '会計').trim() || '会計';
  const eligible = (transactions || []).filter(isVoucherEligibleAccountingTx);
  let maxSeq = 0;
  for (const tx of eligible) {
    const vn = String(tx?.voucher_no || '').trim();
    const m = /-(\d+)$/.exec(vn);
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  const nextSeq = Math.max(maxSeq + 1, eligible.length + 1);
  return formatAccountingVoucherNo(fy, code, nextSeq);
}

function sortAccountingTransactionsChrono(transactions = []) {
  return [...(transactions || [])].sort((a, b) => {
    const da = String(a?.transaction_date || '');
    const db_ = String(b?.transaction_date || '');
    if (da !== db_) return da.localeCompare(db_);
    const va = String(a?.voucher_no || '');
    const vb = String(b?.voucher_no || '');
    if (va !== vb) return va.localeCompare(vb, 'ja');
    const ca = String(a?.created_at || '');
    const cb = String(b?.created_at || '');
    if (ca !== cb) return ca.localeCompare(cb);
    return String(a?.id || '').localeCompare(String(b?.id || ''));
  });
}

function buildAccountingRenumberPlan(book, transactions = []) {
  const fy = Number(book?.fiscal_year) || getDefaultAccountingFiscalYear();
  const code = String(book?.short_code || '会計').trim() || '会計';
  const sorted = (transactions || []).filter(isVoucherEligibleAccountingTx).sort((a, b) => {
    const da = String(a?.transaction_date || '');
    const db_ = String(b?.transaction_date || '');
    if (da !== db_) return da.localeCompare(db_);
    const ca = String(a?.created_at || '');
    const cb = String(b?.created_at || '');
    if (ca !== cb) return ca.localeCompare(cb);
    return String(a?.id || '').localeCompare(String(b?.id || ''));
  });
  return sorted.map((tx, idx) => ({
    id: tx.id,
    oldVoucherNo: String(tx.voucher_no || ''),
    newVoucherNo: formatAccountingVoucherNo(fy, code, idx + 1),
    changed: String(tx.voucher_no || '') !== formatAccountingVoucherNo(fy, code, idx + 1)
  }));
}

function computeAccountingSummary(book, transactions = []) {
  const carryover = Number(book?.carryover_amount) || 0;
  let totalIncome = 0;
  let totalExpense = 0;
  let plannedIncome = 0;
  let plannedExpense = 0;
  let plannedCount = 0;
  let advanceInTotal = 0;
  let advanceRepayTotal = 0;
  const advanceByMap = new Map();
  let pendingAdvanceTotal = 0;
  let pendingAdvanceCount = 0;
  let settledAdvanceTotal = 0;

  for (const tx of (transactions || [])) {
    if (!tx) continue;
    const amt = Math.max(0, Number(tx.amount) || 0);
    const status = String(tx.status || 'confirmed');
    const entryKind = String(tx.entry_kind || 'normal');

    if (status === 'planned') {
      plannedCount += 1;
      if (entryKind === 'normal') {
        if (tx.type === 'income') plannedIncome += amt;
        else if (tx.type === 'expense') plannedExpense += amt;
      }
      continue;
    }

    if (entryKind === 'advance_in') {
      advanceInTotal += amt;
      const cp = String(tx.counterparty || tx.summary || '立替元').trim() || '立替元';
      advanceByMap.set(cp, (advanceByMap.get(cp) || 0) + amt);
      continue;
    }
    if (entryKind === 'advance_repay') {
      advanceRepayTotal += amt;
      const cp = String(tx.counterparty || tx.summary || '立替元').trim() || '立替元';
      advanceByMap.set(cp, (advanceByMap.get(cp) || 0) - amt);
      continue;
    }

    if (tx.type === 'income') {
      totalIncome += amt;
    } else if (tx.type === 'expense') {
      totalExpense += amt;
      if (tx.payment_method === 'advisor_advance') {
        if (tx.reimbursement_status === 'pending') {
          pendingAdvanceTotal += amt;
          pendingAdvanceCount += 1;
        } else if (tx.reimbursement_status === 'settled') {
          settledAdvanceTotal += amt;
        }
      }
    }
  }

  const incomeWithCarryover = carryover + totalIncome;
  const bookBalance = incomeWithCarryover - totalExpense;
  const projectedBalance = bookBalance + plannedIncome - plannedExpense;
  const advanceNetBalance = advanceInTotal - advanceRepayTotal;
  const advanceByCounterparty = [...advanceByMap.entries()]
    .map(([name, amount]) => ({ name, amount }))
    .filter(x => x.amount !== 0)
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  // 未精算の顧問立替・他会計/顧問からの立替補填がある場合、手元にあるべき実資金 = 帳簿残高 + 未精算立替額 + 立替補填残高
  const expectedActualTotal = bookBalance + pendingAdvanceTotal + advanceNetBalance;

  const hasCash = book?.actual_cash_memo !== null && book?.actual_cash_memo !== undefined && book?.actual_cash_memo !== '';
  const hasBank = book?.actual_bank_memo !== null && book?.actual_bank_memo !== undefined && book?.actual_bank_memo !== '';
  const hasActualMemo = hasCash || hasBank;
  const actualCash = hasCash ? (Number(book.actual_cash_memo) || 0) : 0;
  const actualBank = hasBank ? (Number(book.actual_bank_memo) || 0) : 0;
  const actualTotal = actualCash + actualBank;
  const discrepancy = hasActualMemo ? (actualTotal - expectedActualTotal) : null;

  return {
    carryover,
    totalIncome,
    incomeWithCarryover,
    totalExpense,
    bookBalance,
    plannedIncome,
    plannedExpense,
    plannedCount,
    projectedBalance,
    advanceInTotal,
    advanceRepayTotal,
    advanceNetBalance,
    advanceByCounterparty,
    pendingAdvanceTotal,
    pendingAdvanceCount,
    settledAdvanceTotal,
    expectedActualTotal,
    hasActualMemo,
    actualCash,
    actualBank,
    actualTotal,
    discrepancy
  };
}

function computeAccountingCategoryBreakdown(categories = [], transactions = [], { includePlanned = false } = {}) {
  const txByCat = new Map();
  for (const tx of (transactions || [])) {
    if (!tx || !tx.category_id) continue;
    if (String(tx.entry_kind || 'normal') !== 'normal') continue;
    if (!includePlanned && String(tx.status || 'confirmed') === 'planned') continue;
    const key = String(tx.category_id);
    if (!txByCat.has(key)) txByCat.set(key, []);
    txByCat.get(key).push(tx);
  }

  const buildList = (type) => {
    const cats = (categories || [])
      .filter(c => c && c.type === type)
      .sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0) || String(a.created_at || '').localeCompare(String(b.created_at || '')));

    return cats.map(c => {
      const list = txByCat.get(String(c.id)) || [];
      const amount = list.reduce((s, t) => s + (Math.max(0, Number(t.amount) || 0)), 0);
      const hasBudget = c.budget_amount !== null && c.budget_amount !== undefined && c.budget_amount !== '';
      const budget = hasBudget ? (Number(c.budget_amount) || 0) : null;
      const diff = budget !== null ? (amount - budget) : null;
      const topSummaries = [...new Set(list.map(t => String(t.summary || '').trim()).filter(Boolean))].slice(0, 3);
      return {
        id: c.id,
        type,
        name: String(c.name || ''),
        note: String(c.note || ''),
        budget,
        amount,
        diff,
        count: list.length,
        isArchived: Boolean(c.is_archived),
        topSummaries
      };
    });
  };

  return {
    income: buildList('income'),
    expense: buildList('expense')
  };
}

function computeParentFeeSimulation(params = {}) {
  const g1 = Math.max(0, Math.trunc(Number(params.grade1Count) || 0));
  const g2 = Math.max(0, Math.trunc(Number(params.grade2Count) || 0));
  const g3 = Math.max(0, Math.trunc(Number(params.grade3Count) || 0));
  const g12Count = g1 + g2;
  const totalStudents = g1 + g2 + g3;

  const g12Unit = Math.max(0, Math.round(Number(params.grade12UnitPrice ?? 12000) || 0));
  const g3Unit = Math.max(0, Math.round(Number(params.grade3UnitPrice ?? 3000) || 0));
  const currentUnit = Math.max(0, Math.round(Number(params.currentUnitPrice ?? 12000) || 0));

  const exp = Math.max(0, Math.round(Number(params.plannedExpenseTotal) || 0));
  const carry = Math.round(Number(params.expectedCarryover) || 0);
  const otherInc = Math.max(0, Math.round(Number(params.otherIncomeTotal) || 0));
  const reserve = Math.max(0, Math.round(Number(params.reserveTarget) || 0));

  const feeIncomeG12 = g12Count * g12Unit;
  const feeIncomeG3 = g3 * g3Unit;
  const feeIncomeTotal = feeIncomeG12 + feeIncomeG3;
  const totalIncome = carry + feeIncomeTotal + otherInc;
  const requiredExpenseWithReserve = exp + reserve;
  const balance = totalIncome - requiredExpenseWithReserve;

  const netNeededFromG12 = Math.max(0, requiredExpenseWithReserve - carry - otherInc - feeIncomeG3);
  const requiredUnitExact = g12Count > 0 ? Math.ceil(netNeededFromG12 / g12Count) : null;
  const requiredUnit100 = requiredUnitExact !== null ? Math.ceil(requiredUnitExact / 100) * 100 : null;
  const requiredUnit500 = requiredUnitExact !== null ? Math.ceil(requiredUnitExact / 500) * 500 : null;
  const requiredUnit1000 = requiredUnitExact !== null ? Math.ceil(requiredUnitExact / 1000) * 1000 : null;
  const diffFromCurrent1000 = requiredUnit1000 !== null ? (requiredUnit1000 - currentUnit) : null;

  return {
    grade1Count: g1,
    grade2Count: g2,
    grade3Count: g3,
    g12Count,
    totalStudents,
    grade12UnitPrice: g12Unit,
    grade3UnitPrice: g3Unit,
    currentUnitPrice: currentUnit,
    plannedExpenseTotal: exp,
    expectedCarryover: carry,
    otherIncomeTotal: otherInc,
    reserveTarget: reserve,
    feeIncomeG12,
    feeIncomeG3,
    feeIncomeTotal,
    totalIncome,
    requiredExpenseWithReserve,
    balance,
    netNeededFromG12,
    requiredUnitExact,
    requiredUnit100,
    requiredUnit500,
    requiredUnit1000,
    diffFromCurrent1000
  };
}

function buildParentFeeScenarios(baseParams = {}, deltas = [-3, 0, 3]) {
  const baseG1 = Math.max(0, Math.trunc(Number(baseParams.grade1Count) || 0));
  return (Array.isArray(deltas) ? deltas : [-3, 0, 3]).map(rawDelta => {
    const delta = Math.trunc(Number(rawDelta) || 0);
    const grade1Count = Math.max(0, baseG1 + delta);
    const sim = computeParentFeeSimulation({ ...baseParams, grade1Count });
    const label = delta < 0 ? `少なめ(${delta}名)` : (delta === 0 ? '標準' : `多め(+${delta}名)`);
    return {
      label,
      delta,
      grade1Count: sim.grade1Count,
      g12Count: sim.g12Count,
      totalStudents: sim.totalStudents,
      feeIncomeTotal: sim.feeIncomeTotal,
      totalIncome: sim.totalIncome,
      balance: sim.balance,
      requiredUnitExact: sim.requiredUnitExact,
      requiredUnit500: sim.requiredUnit500,
      requiredUnit1000: sim.requiredUnit1000
    };
  });
}

function renderParentFeeSimResultsHTML(feeSim, feeScenarios) {
  if (!feeSim) return '';
  const scenarios = Array.isArray(feeScenarios) ? feeScenarios : [];
  return `
    <div class="p-2.5 rounded-xl bg-white border border-amber-200 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
      <div class="space-y-1">
        <div class="text-[10px] font-bold text-slate-500">逆算：1・2年次生 1人あたり必要部費（計${feeSim.g12Count}名）</div>
        <div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 tabular-nums">
          <span class="text-sm font-extrabold text-indigo-900">1,000円目安 ${feeSim.requiredUnit1000 !== null ? `${fmtYen(feeSim.requiredUnit1000)}円` : '—'}</span>
          <span class="text-[11px] font-bold text-slate-600">500円目安 ${feeSim.requiredUnit500 !== null ? `${fmtYen(feeSim.requiredUnit500)}円` : '—'}</span>
          <span class="text-[10px] text-slate-400">厳密 ${feeSim.requiredUnitExact !== null ? `${fmtYen(feeSim.requiredUnitExact)}円` : '—'}</span>
        </div>
        ${feeSim.diffFromCurrent1000 !== null ? `<div class="text-[10px] font-bold ${feeSim.diffFromCurrent1000 > 0 ? 'text-rose-700' : 'text-emerald-700'}">現行 ${fmtYen(feeSim.currentUnitPrice)}円 比：${feeSim.diffFromCurrent1000 > 0 ? '+' : ''}${fmtYen(feeSim.diffFromCurrent1000)}円</div>` : ''}
        <div class="flex flex-wrap gap-1 pt-0.5">
          ${feeSim.requiredUnit1000 !== null ? `<button type="button" id="acc-fsim-apply-u1000" class="px-2 py-1 rounded bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[10px] font-bold">1,000円目安を単価へ</button>` : ''}
          ${feeSim.requiredUnit500 !== null ? `<button type="button" id="acc-fsim-apply-u500" class="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold">500円目安を単価へ</button>` : ''}
        </div>
      </div>
      <div class="space-y-1 tabular-nums">
        <div class="text-[10px] font-bold text-slate-500">設定単価（${fmtYen(feeSim.grade12UnitPrice)}円 / 3年${fmtYen(feeSim.grade3UnitPrice)}円）での収支</div>
        <div class="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span class="text-slate-600">部費収入計</span><span class="font-extrabold text-slate-900">${fmtYen(feeSim.feeIncomeTotal)}円</span>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span class="text-slate-600">総収入計（繰越・他込）</span><span class="font-extrabold text-slate-900">${fmtYen(feeSim.totalIncome)}円</span>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span class="text-slate-600">収支差（予備費目標込）</span><span class="font-extrabold ${feeSim.balance < 0 ? 'text-rose-700' : 'text-emerald-700'}">${feeSim.balance >= 0 ? '+' : ''}${fmtYen(feeSim.balance)}円</span>
        </div>
      </div>
    </div>

    <div class="overflow-x-auto border border-amber-200 rounded-xl bg-white">
      <table class="w-full text-left border-collapse text-[11px]">
        <thead>
          <tr class="bg-amber-100/70 border-b border-amber-200 text-[10px] font-extrabold text-amber-950">
            <th class="px-2 py-1.5 whitespace-nowrap">新入生シナリオ</th>
            <th class="px-2 py-1.5 text-right whitespace-nowrap">新1年</th>
            <th class="px-2 py-1.5 text-right whitespace-nowrap">総数</th>
            <th class="px-2 py-1.5 text-right whitespace-nowrap">部費収入計</th>
            <th class="px-2 py-1.5 text-right whitespace-nowrap">収支差</th>
            <th class="px-2 py-1.5 text-right whitespace-nowrap">必要単価(千円)</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-amber-100 tabular-nums">
          ${scenarios.map(sc => `
            <tr class="${sc.delta === 0 ? 'bg-amber-50/50 font-bold' : ''}">
              <td class="px-2 py-1.5 whitespace-nowrap">${esc(sc.label)}</td>
              <td class="px-2 py-1.5 text-right whitespace-nowrap">${sc.grade1Count}名</td>
              <td class="px-2 py-1.5 text-right whitespace-nowrap">${sc.totalStudents}名</td>
              <td class="px-2 py-1.5 text-right whitespace-nowrap">${fmtYen(sc.feeIncomeTotal)}円</td>
              <td class="px-2 py-1.5 text-right whitespace-nowrap font-bold ${sc.balance < 0 ? 'text-rose-700' : 'text-emerald-700'}">${sc.balance >= 0 ? '+' : ''}${fmtYen(sc.balance)}円</td>
              <td class="px-2 py-1.5 text-right whitespace-nowrap font-extrabold text-indigo-900">${sc.requiredUnit1000 !== null ? `${fmtYen(sc.requiredUnit1000)}円` : '—'}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function computeNextYearGradeCountsFromMembers(fiscalYear) {
  const nextFy = (Number(fiscalYear) || getDefaultAccountingFiscalYear()) + 1;
  const members = (typeof db !== 'undefined' && Array.isArray(db?.members)) ? db.members : [];
  let g1Cur = 0;
  let g2Cur = 0;
  let g3Cur = 0;
  const curFy = Number(fiscalYear) || getDefaultAccountingFiscalYear();
  for (const m of members) {
    if (!m) continue;
    const status = String(m.member_status || m.memberStatus || 'active');
    if (status === 'retired' || status === 'inactive' || status === 'leave') continue;
    const role = String(m.role || '');
    if (role === 'advisor' || role === 'trainer' || role === 'accompanist') continue;
    const cohort = Number(m.cohort);
    if (!Number.isInteger(cohort) || cohort <= 0) continue;
    const gNow = curFy - 2016 - cohort;
    if (gNow === 1) g1Cur += 1;
    else if (gNow === 2) g2Cur += 1;
    else if (gNow === 3) g3Cur += 1;
  }
  return {
    nextFy,
    grade1Count: g1Cur > 0 ? g1Cur : 10,
    grade2Count: g1Cur,
    grade3Count: g2Cur,
    currentCounts: { 1: g1Cur, 2: g2Cur, 3: g3Cur }
  };
}

function getOrInitParentFeeSimState(book, summary, breakdown, breakdownPlanned) {
  if (!book || book.book_type !== 'parents') return null;
  if (ACC_STATE.feeSim && String(ACC_STATE.feeSim.bookId) === String(book.id)) {
    return ACC_STATE.feeSim;
  }
  const counts = computeNextYearGradeCountsFromMembers(book.fiscal_year);
  const expBudgetSum = (breakdown?.expense || []).reduce((s, r) => s + (r.budget ?? 0), 0);
  const plannedExpTotal = expBudgetSum > 0 ? expBudgetSum : (summary.totalExpense + summary.plannedExpense);
  const nonFeeIncBudget = (breakdown?.income || [])
    .filter(r => !/保護者会費|部費/.test(String(r.name || '')))
    .reduce((s, r) => s + (r.budget ?? 0), 0);
  const nonFeeIncActual = (breakdownPlanned?.income || [])
    .filter(r => !/保護者会費|部費/.test(String(r.name || '')))
    .reduce((s, r) => s + (Number(r.amount) || 0), 0);
  ACC_STATE.feeSim = {
    bookId: String(book.id),
    grade1Count: counts.grade1Count,
    grade2Count: counts.grade2Count,
    grade3Count: counts.grade3Count,
    grade12UnitPrice: 12000,
    grade3UnitPrice: 3000,
    currentUnitPrice: 12000,
    plannedExpenseTotal: Math.max(0, Math.round(plannedExpTotal)),
    expectedCarryover: Math.round(summary.projectedBalance),
    otherIncomeTotal: Math.max(0, Math.round(nonFeeIncBudget > 0 ? nonFeeIncBudget : nonFeeIncActual)),
    reserveTarget: 30000
  };
  return ACC_STATE.feeSim;
}

function buildAccountingLedgerRows(book, categories = [], transactions = []) {
  const catMap = new Map((categories || []).map(c => [String(c.id), c]));
  const carryover = Number(book?.carryover_amount) || 0;
  const sorted = sortAccountingTransactionsChrono(transactions);
  let running = carryover;
  const rows = [
    {
      isCarryover: true,
      transaction_date: '',
      voucher_no: '',
      categoryName: '前年度繰越金',
      summary: '前年度より繰越',
      counterparty: '',
      incomeAmount: carryover,
      expenseAmount: 0,
      balance: running,
      payment_method: '',
      reimbursement_status: 'none',
      status: 'confirmed',
      entry_kind: 'normal',
      memo: ''
    }
  ];

  for (const tx of sorted) {
    const status = String(tx.status || 'confirmed');
    const entryKind = String(tx.entry_kind || 'normal');
    const amt = Math.max(0, Number(tx.amount) || 0);
    const inc = (entryKind === 'advance_in' || (entryKind === 'normal' && tx.type === 'income')) ? amt : 0;
    const exp = (entryKind === 'advance_repay' || (entryKind === 'normal' && tx.type === 'expense')) ? amt : 0;
    if (status !== 'planned') {
      running = running + inc - exp;
    }
    const cat = catMap.get(String(tx.category_id || ''));
    const catLabel = entryKind === 'advance_in'
      ? '立替・借入受入'
      : (entryKind === 'advance_repay' ? '立替・借入返済' : (cat ? String(cat.name || '') : '（不明科目）'));
    rows.push({
      isCarryover: false,
      id: tx.id,
      transaction_date: String(tx.transaction_date || ''),
      voucher_no: String(tx.voucher_no || ''),
      type: tx.type,
      categoryName: catLabel,
      summary: String(tx.summary || ''),
      counterparty: String(tx.counterparty || ''),
      incomeAmount: inc,
      expenseAmount: exp,
      balance: running,
      payment_method: String(tx.payment_method || 'cash'),
      reimbursement_status: String(tx.reimbursement_status || 'none'),
      reimbursed_at: tx.reimbursed_at || null,
      status,
      entry_kind: entryKind,
      receipt_path: tx.receipt_path || '',
      memo: String(tx.memo || '')
    });
  }
  return rows;
}

function accEscapeCsv(v) {
  if (typeof escapeCsvCell === 'function') return escapeCsvCell(v);
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function buildAccountingSummaryCsv(book, categories = [], transactions = []) {
  const summary = computeAccountingSummary(book, transactions);
  const breakdown = computeAccountingCategoryBreakdown(categories, transactions);
  const lines = [
    ['区分', '科目名', '予算額', '決算額', '増減', '件数'].map(accEscapeCsv).join(',')
  ];

  lines.push(['収入', '前年度繰越金', '', summary.carryover, '', ''].map(accEscapeCsv).join(','));
  for (const r of breakdown.income) {
    lines.push([
      '収入',
      r.name,
      r.budget !== null ? r.budget : '',
      r.amount,
      r.diff !== null ? r.diff : '',
      r.count
    ].map(accEscapeCsv).join(','));
  }
  const incBudgetSum = breakdown.income.some(r => r.budget !== null)
    ? breakdown.income.reduce((s, r) => s + (r.budget || 0), 0) + summary.carryover
    : '';
  lines.push([
    '収入合計(A)',
    '',
    incBudgetSum,
    summary.incomeWithCarryover,
    incBudgetSum !== '' ? (summary.incomeWithCarryover - incBudgetSum) : '',
    breakdown.income.reduce((s, r) => s + r.count, 0)
  ].map(accEscapeCsv).join(','));

  for (const r of breakdown.expense) {
    lines.push([
      '支出',
      r.name,
      r.budget !== null ? r.budget : '',
      r.amount,
      r.diff !== null ? r.diff : '',
      r.count
    ].map(accEscapeCsv).join(','));
  }
  const expBudgetSum = breakdown.expense.some(r => r.budget !== null)
    ? breakdown.expense.reduce((s, r) => s + (r.budget || 0), 0)
    : '';
  lines.push([
    '支出合計(B)',
    '',
    expBudgetSum,
    summary.totalExpense,
    expBudgetSum !== '' ? (summary.totalExpense - expBudgetSum) : '',
    breakdown.expense.reduce((s, r) => s + r.count, 0)
  ].map(accEscapeCsv).join(','));

  lines.push([
    '次年度繰越金(A-B)',
    '',
    (incBudgetSum !== '' && expBudgetSum !== '') ? (incBudgetSum - expBudgetSum) : '',
    summary.bookBalance,
    '',
    ''
  ].map(accEscapeCsv).join(','));

  return '\uFEFF' + lines.join('\r\n');
}

function buildAccountingLedgerCsv(book, categories = [], transactions = []) {
  const rows = buildAccountingLedgerRows(book, categories, transactions);
  const summary = computeAccountingSummary(book, transactions);
  const hasAdvanceTransfer = summary.advanceInTotal > 0 || summary.advanceRepayTotal > 0;
  const lines = [
    ['日付', '証憑No.', '収支区分', '状態', '仕訳区分', '科目', '摘要', '支払先・入金元', '収入金額', '支出金額', '差引残高', '支払方法', '立替精算状態', '備考'].map(accEscapeCsv).join(',')
  ];

  for (const r of rows) {
    if (r.isCarryover) {
      lines.push([
        '', '', '繰越', '確定済', '繰越', '前年度繰越金', r.summary, '', r.incomeAmount, '', r.balance, '', '', ''
      ].map(accEscapeCsv).join(','));
      continue;
    }
    const typeLabel = (r.entry_kind === 'advance_in' || (r.entry_kind === 'normal' && r.type === 'income')) ? '収入' : '支出';
    const statusLabel = ACCOUNTING_STATUS_LABELS[r.status] || r.status || '確定済';
    const kindLabel = ACCOUNTING_ENTRY_KIND_LABELS[r.entry_kind] || r.entry_kind || '通常収支';
    const pmLabel = ACCOUNTING_PAYMENT_LABELS[r.payment_method] || r.payment_method;
    const rbLabel = r.payment_method === 'advisor_advance'
      ? (ACCOUNTING_REIMB_LABELS[r.reimbursement_status] || r.reimbursement_status) + (r.reimbursed_at ? `(${r.reimbursed_at})` : '')
      : '';
    lines.push([
      r.transaction_date,
      r.voucher_no,
      typeLabel,
      statusLabel,
      kindLabel,
      r.categoryName,
      r.summary,
      r.counterparty,
      r.incomeAmount || '',
      r.expenseAmount || '',
      r.status === 'planned' ? '' : r.balance,
      pmLabel,
      rbLabel,
      r.memo
    ].map(accEscapeCsv).join(','));
  }

  lines.push([
    '', '', '合計', '', '', '（前年度繰越・立替補填・予定除く本来収支）', '', '',
    summary.totalIncome,
    summary.totalExpense,
    summary.bookBalance,
    '', '', ''
  ].map(accEscapeCsv).join(','));

  if (hasAdvanceTransfer) {
    lines.push([
      '', '', '補填込合計', '', '', '（立替・借入補填込 最終差引残高）', '', '',
      summary.totalIncome + summary.advanceInTotal,
      summary.totalExpense + summary.advanceRepayTotal,
      summary.bookBalance + summary.advanceNetBalance,
      '', '', ''
    ].map(accEscapeCsv).join(','));
  }

  return '\uFEFF' + lines.join('\r\n');
}

// ----------------------------------------------------------------------------
// 2. Supabase CRUD ＆ 領収書リサイズアップロード
// ----------------------------------------------------------------------------

function ensureAdvisorAccessForAccounting() {
  if (typeof isAdvisor !== 'function' || !isAdvisor()) {
    resetAccountingState();
    return false;
  }
  return true;
}

function sortAccountingTransactionsInPlace() {
  ACC_STATE.transactions.sort((a, b) => {
    const da = String(a?.transaction_date || '');
    const db_ = String(b?.transaction_date || '');
    if (da !== db_) return da.localeCompare(db_);
    const va = String(a?.voucher_no || '');
    const vb = String(b?.voucher_no || '');
    if (va !== vb) return va.localeCompare(vb);
    return String(a?.created_at || '').localeCompare(String(b?.created_at || ''));
  });
}

function upsertLocalAccountingTx(row) {
  if (!row || !row.id) return;
  const book = ACC_STATE.books.find(b => b.id === row.book_id);
  if (book && ACC_STATE.loadedYear != null && Number(book.fiscal_year) !== Number(ACC_STATE.loadedYear)) {
    return;
  }
  const idx = ACC_STATE.transactions.findIndex(t => t && t.id === row.id);
  if (idx >= 0) ACC_STATE.transactions[idx] = row;
  else ACC_STATE.transactions.push(row);
  sortAccountingTransactionsInPlace();
}

function removeLocalAccountingTx(id) {
  ACC_STATE.transactions = ACC_STATE.transactions.filter(t => t && t.id !== id);
}

async function loadAccountingData(force = false, opts = {}) {
  if (!ensureAdvisorAccessForAccounting() || !sb) return;
  const reqYear = Number(opts?.fiscalYear) || 0;
  const shouldReloadBooks = !ACC_STATE.loaded || !ACC_STATE.books.length || (force && opts?.reloadBooks !== false) || Boolean(opts?.reloadBooks);
  if (!ACC_STATE.loading && ACC_STATE.loaded && !force && (!reqYear || reqYear === Number(ACC_STATE.loadedYear))) return;

  if (reqYear) ACC_STATE.selectedYear = reqYear;
  const seq = ++_accLoadSeq;
  ACC_STATE.loading = true;
  ACC_STATE.error = '';
  try {
    if (shouldReloadBooks) {
      const booksRes = await sb
        .from('accounting_books')
        .select('*')
        .order('fiscal_year', { ascending: false })
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true });
      if (seq !== _accLoadSeq) return;
      if (booksRes.error) throw booksRes.error;
      if (!ensureAdvisorAccessForAccounting()) { resetAccountingState(); return; }
      ACC_STATE.books = sortAccountingBooksParentsFirst(Array.isArray(booksRes.data) ? booksRes.data : []);
    }

    const years = getAvailableAccountingYears();
    const defFy = getDefaultAccountingFiscalYear();
    let targetYear = reqYear || Number(ACC_STATE.selectedYear) || 0;
    if (!targetYear || !years.includes(targetYear)) {
      targetYear = years.includes(defFy) ? defFy : (years[0] || defFy);
    }
    ACC_STATE.selectedYear = targetYear;

    const booksInYear = ACC_STATE.books.filter(b => Number(b.fiscal_year) === Number(targetYear));
    const yearBookIds = booksInYear.map(b => b.id).filter(Boolean);
    if (yearBookIds.length) {
      const [catsRes, txRes] = await Promise.all([
        sb.from('accounting_categories')
          .select('*')
          .in('book_id', yearBookIds)
          .order('sort_order', { ascending: true })
          .order('created_at', { ascending: true }),
        sb.from('accounting_transactions')
          .select('*')
          .in('book_id', yearBookIds)
          .order('transaction_date', { ascending: true })
          .order('voucher_no', { ascending: true })
          .order('created_at', { ascending: true })
      ]);
      if (seq !== _accLoadSeq) return;
      if (catsRes.error) throw catsRes.error;
      if (txRes.error) throw txRes.error;
      if (!ensureAdvisorAccessForAccounting()) { resetAccountingState(); return; }
      ACC_STATE.categories = Array.isArray(catsRes.data) ? catsRes.data : [];
      ACC_STATE.transactions = Array.isArray(txRes.data) ? txRes.data : [];
    } else {
      ACC_STATE.categories = [];
      ACC_STATE.transactions = [];
    }
    ACC_STATE.loadedYear = targetYear;
    ACC_STATE.loaded = true;

    if (!booksInYear.some(b => b.id === ACC_STATE.selectedBookId)) {
      ACC_STATE.selectedBookId = booksInYear[0]?.id || '';
    }
    const accSnapshot = {
      books: ACC_STATE.books.slice(),
      categories: ACC_STATE.categories.slice(),
      transactions: ACC_STATE.transactions.slice()
    };
    Promise.resolve().then(() => {
      autoSyncAdvisorOpsTasksIfNeeded({
        fiscalYear: targetYear,
        source: 'accounting_load',
        accountingData: accSnapshot
      }).catch(e => console.warn('[AdvisorAutoSync] accounting_load skipped:', e?.message || e));
    });
  } catch (err) {
    if (seq !== _accLoadSeq) return;
    ACC_STATE.error = typeof formatErrorJP === 'function' ? formatErrorJP(err) : String(err?.message || err);
  } finally {
    if (seq === _accLoadSeq) ACC_STATE.loading = false;
  }
}

function getAvailableAccountingYears() {
  const set = new Set(ACC_STATE.books.map(b => Number(b.fiscal_year)).filter(n => Number.isFinite(n) && n > 2000));
  const defFy = getDefaultAccountingFiscalYear();
  set.add(defFy);
  set.add(defFy + 1);
  return [...set].sort((a, b) => b - a);
}

function getCurrentAccountingBook() {
  return ACC_STATE.books.find(b => b.id === ACC_STATE.selectedBookId) || null;
}

function getCategoriesForBook(bookId) {
  return ACC_STATE.categories
    .filter(c => c && c.book_id === bookId)
    .sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0) || String(a.created_at || '').localeCompare(String(b.created_at || '')));
}

function getTransactionsForBook(bookId) {
  return ACC_STATE.transactions.filter(t => t && t.book_id === bookId);
}

async function resizeReceiptImage(file, maxSide = 1600, quality = 0.82) {
  if (!file || !String(file.type || '').startsWith('image/')) return file;
  if (file.type === 'image/heic' || file.type === 'image/heif') return file;
  try {
    const dataUrl = await new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = reject;
      fr.readAsDataURL(file);
    });
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = dataUrl;
    });
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) return file;
    const scale = Math.min(1, maxSide / Math.max(w, h));
    const tw = Math.max(1, Math.round(w * scale));
    const th = Math.max(1, Math.round(h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = tw;
    canvas.height = th;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, tw, th);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (!blob) return file;
    const baseName = String(file.name || 'receipt').replace(/\.[^.]+$/, '');
    return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
  } catch (_) {
    return file;
  }
}

function accFiscalYearFolderLabel(fiscalYear) {
  const fy = Number(fiscalYear) || getDefaultAccountingFiscalYear();
  const reiwa = fy - 2018;
  const fw = n => String(n).replace(/[0-9]/g, ch => String.fromCharCode(ch.charCodeAt(0) + 0xFEE0));
  return reiwa >= 1 ? `令和${fw(reiwa)}` : `${fy}年度`;
}

async function uploadAccountingReceipt(bookId, file, fiscalYear = null) {
  if (!ensureAdvisorAccessForAccounting() || !sb || !file) throw new Error('アップロード権限またはファイルが不足しています');
  if (typeof isDriveUploadConfigured !== 'function' || !isDriveUploadConfigured()) {
    throw new Error('領収書はGoogleドライブ保存に切り替え済みです。顧問アカウントの「📁 Drive保存先設定」からGAS URLを設定してください。');
  }
  const isPdf = String(file.type || '').toLowerCase() === 'application/pdf' || /\.pdf$/i.test(String(file.name || ''));
  const prepared = isPdf ? file : await resizeReceiptImage(file, 1600, 0.82);
  if (prepared.size > 25 * 1024 * 1024) {
    throw new Error('領収書ファイルは25MB以下にしてください');
  }
  const extMatch = /\.([a-zA-Z0-9]+)$/.exec(String(prepared.name || ''));
  const ext = (extMatch ? extMatch[1].toLowerCase() : (isPdf ? 'pdf' : 'jpg')).replace(/[^a-z0-9]/g, '') || (isPdf ? 'pdf' : 'jpg');
  const safeBase = String(file.name || 'receipt').replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40) || 'receipt';
  const stamp = (typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10)).replace(/-/g, '');
  const uploadName = `${stamp}_${safeBase}_${Math.random().toString(36).slice(2, 6)}.${ext}`;
  const fyLabel = accFiscalYearFolderLabel(fiscalYear || ACC_STATE.selectedYear);
  const json = await uploadMediaViaDriveEdge({
    blob: prepared,
    fileName: uploadName,
    mimeType: isPdf ? 'application/pdf' : (prepared.type || 'image/jpeg'),
    category: 'accounting_receipt',
    subFolder: `${fyLabel}/領収書・証憑`
  });
  if (!json?.fileId) {
    throw new Error('GoogleドライブのファイルIDを取得できませんでした');
  }
  const shortDisplay = `${safeBase}.${ext}`.replace(/\|/g, '_').slice(0, 48);
  return `drive:${json.fileId}|${isPdf ? 'pdf' : 'img'}|${shortDisplay}`;
}

async function deleteAccountingReceiptFile(path) {
  if (!ensureAdvisorAccessForAccounting() || !sb || !path) return;
  const ref = typeof parseAccountingReceiptRef === 'function' ? parseAccountingReceiptRef(path) : { isDrive: false };
  // Googleドライブ保管証憑は監査証跡として自動削除せず保護する
  if (ref.isDrive) return;
  try {
    await sb.storage.from(ACCOUNTING_BUCKET).remove([path]);
    ACC_STATE.signedUrlCache.delete(path);
  } catch (_) {}
}

async function getAccountingReceiptSignedUrl(path) {
  if (!ensureAdvisorAccessForAccounting() || !sb || !path) return '';
  const ref = typeof parseAccountingReceiptRef === 'function' ? parseAccountingReceiptRef(path) : { isDrive: false };
  if (ref.isDrive) {
    return ref.isPdf ? ref.viewUrl : (ref.thumbnailUrl || ref.viewUrl);
  }
  const cached = ACC_STATE.signedUrlCache.get(path);
  if (cached && cached.expiresAt > Date.now() + 60 * 1000) return cached.url;
  const { data, error } = await sb.storage.from(ACCOUNTING_BUCKET).createSignedUrl(path, 3600);
  if (error || !data?.signedUrl) return '';
  ACC_STATE.signedUrlCache.set(path, { url: data.signedUrl, expiresAt: Date.now() + 50 * 60 * 1000 });
  return data.signedUrl;
}

function downloadAccountingCsv(filename, csvContent) {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 500);
}

// ----------------------------------------------------------------------------
// 3. 帳票HTML（A4縦印刷・PDF保存用）
// ----------------------------------------------------------------------------

function getAccountingPageRuleCSS() {
  return `
    @page {
      size: A4 portrait;
      margin: 12mm 15mm;
      @top-left { content: " "; }
      @top-center { content: " "; }
      @top-right { content: " "; }
      @bottom-left { content: " "; }
      @bottom-center { content: counter(page) " / " counter(pages); font-size: 9pt; color: var(--print-muted, #334155); }
      @bottom-right { content: " "; }
    }
  `;
}

function getAccountingPrintStylesHTML(options = {}) {
  const pageRule = options && options.includePageRule ? getAccountingPageRuleCSS() : '';
  return `
    <style>
      ${pageRule}
      .acc-print-doc {
        background: var(--color-surface, #ffffff);
        color: var(--print-ink, #000000);
        font-family: "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", sans-serif;
        font-size: 10pt;
        line-height: 1.45;
        box-sizing: border-box;
      }
      .acc-print-doc * { box-sizing: border-box; }
      .acc-doc-title {
        text-align: center;
        font-size: 15pt;
        font-weight: 800;
        letter-spacing: 0.08em;
        margin: 0 0 8px 0;
        padding-bottom: 4px;
        border-bottom: 2px solid var(--print-border, #000000);
      }
      .acc-doc-meta {
        display: flex;
        justify-content: space-between;
        align-items: flex-end;
        font-size: 9.5pt;
        margin-bottom: 10px;
        gap: 12px;
      }
      .acc-sec-title {
        font-size: 10.5pt;
        font-weight: 800;
        margin: 10px 0 4px 0;
      }
      .acc-tbl {
        width: 100%;
        border-collapse: collapse;
        font-size: 9.2pt;
        margin-bottom: 8px;
      }
      .acc-tbl thead { display: table-header-group; }
      .acc-tbl tr { page-break-inside: avoid; break-inside: avoid; }
      .acc-tbl th, .acc-tbl td {
        border: 1px solid var(--print-border, #000000);
        padding: 4px 6px;
        vertical-align: middle;
      }
      .acc-tbl th {
        background: var(--print-surface, #f1f5f9);
        font-weight: 700;
        text-align: center;
      }
      .acc-num {
        text-align: right;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .acc-center { text-align: center; }
      .acc-total-row td {
        font-weight: 800;
        background: var(--print-surface-subtle, #f8fafc);
        border-top: 2px solid var(--print-border, #000000);
      }
      .acc-carry-box {
        border: 2px solid var(--print-border, #000000);
        padding: 8px 12px;
        margin: 10px 0;
        background: var(--color-surface, #ffffff);
        page-break-inside: avoid;
        break-inside: avoid;
      }
      .acc-carry-main {
        font-size: 11pt;
        font-weight: 800;
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: 8px;
      }
      .acc-audit-box {
        margin-top: 14px;
        border-top: 1px dashed var(--print-muted, #334155);
        padding-top: 10px;
        page-break-inside: avoid;
        break-inside: avoid;
      }
      .acc-sign-row {
        display: flex;
        justify-content: flex-end;
        gap: 24px;
        margin-top: 8px;
        flex-wrap: wrap;
      }
      .acc-sign-item {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        font-size: 9.5pt;
      }
      .acc-stamp {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 18mm;
        height: 18mm;
        border: 1px solid var(--print-border, #000000);
        border-radius: 9999px;
        font-size: 8pt;
        color: var(--print-muted, #334155);
        flex-shrink: 0;
      }
      .acc-receipt-grid {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 8mm;
      }
      .acc-receipt-card {
        border: 1px solid #000000;
        padding: 6px;
        page-break-inside: avoid;
        break-inside: avoid;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .acc-receipt-meta {
        font-size: 8.5pt;
        border-bottom: 1px solid #cbd5e1;
        padding-bottom: 4px;
      }
      .acc-receipt-img-wrap {
        height: 68mm;
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
        background: #f8fafc;
      }
      .acc-receipt-img-wrap img {
        max-width: 100%;
        max-height: 100%;
        object-fit: contain;
      }
    </style>
  `;
}

function buildSettlementReportHTML(book, categories, transactions, opts = {}) {
  const showBudget = Boolean(opts.showBudget);
  const showAudit = opts.showAudit !== false;
  const showAutoNotes = Boolean(opts.showAutoNotes);
  const showZeroCats = opts.showZeroCats !== false;
  const showActualBreakdown = Boolean(opts.showActualBreakdown);
  const reportDate = String(opts.reportDateText || '').trim() || (typeof formatJPDate === 'function' ? formatJPDate(getTodayISO()) : '');

  const summary = computeAccountingSummary(book, transactions);
  const breakdown = computeAccountingCategoryBreakdown(categories, transactions);
  const incRows = showZeroCats ? breakdown.income : breakdown.income.filter(r => r.amount !== 0 || (showBudget && r.budget));
  const expRows = showZeroCats ? breakdown.expense : breakdown.expense.filter(r => r.amount !== 0 || (showBudget && r.budget));

  const incBudgetTotal = breakdown.income.reduce((s, r) => s + (r.budget || 0), 0) + summary.carryover;
  const expBudgetTotal = breakdown.expense.reduce((s, r) => s + (r.budget || 0), 0);
  const hasAnyIncBudget = breakdown.income.some(r => r.budget !== null);
  const hasAnyExpBudget = breakdown.expense.some(r => r.budget !== null);

  const noteFor = (r) => {
    const parts = [];
    if (r.note) parts.push(r.note);
    if (showAutoNotes && r.count) {
      const detail = r.topSummaries.length ? `（${r.topSummaries.join('・')}等）` : '';
      parts.push(`${r.count}件${detail}`);
    }
    return parts.join(' ／ ');
  };

  const renderRows = (rows) => rows.map(r => `
    <tr>
      <td>${esc(r.name)}</td>
      ${showBudget ? `<td class="acc-num">${r.budget !== null ? fmtYen(r.budget) : '—'}</td>` : ''}
      <td class="acc-num">${fmtYen(r.amount)}</td>
      ${showBudget ? `<td class="acc-num">${r.diff !== null ? fmtYen(r.diff, { signed: true }) : '—'}</td>` : ''}
      <td style="font-size:8.5pt;">${esc(noteFor(r))}</td>
    </tr>
  `).join('');

  const periodText = String(book?.report_period_text || '').trim() || getDefaultReportPeriodText(book?.fiscal_year);
  const orgName = String(book?.report_org_name || '').trim();
  const treasurerLabel = String(book?.signer_treasurer_label || '会計担当').trim();
  const treasurerName = String(book?.signer_treasurer_name || '').trim();
  const advisorLabel = String(book?.signer_advisor_label || '顧問').trim();
  const advisorName = String(book?.signer_advisor_name || '').trim();
  const aud1 = String(book?.auditor_1_label || '会計監査').trim();
  const aud2 = String(book?.auditor_2_label || '会計監査').trim();
  const auditStmt = String(book?.audit_statement || '上記の通り、帳簿および証憑書類を監査した結果、適正であることを認めます。').trim();

  return `
    ${getAccountingPrintStylesHTML()}
    <div class="acc-print-doc">
      <h1 class="acc-doc-title">${esc(book?.fiscal_year)}年度 ${esc(book?.name)} 収支決算報告書</h1>
      <div class="acc-doc-meta">
        <div>
          ${orgName ? `<div style="font-weight:700;">団体名：${esc(orgName)}</div>` : ''}
          <div>対象期間：${esc(periodText)}</div>
        </div>
        <div style="text-align:right;">
          ${reportDate ? `<div>報告日：${esc(reportDate)}</div>` : ''}
          <div>単位：円</div>
        </div>
      </div>

      <div class="acc-sec-title">【収入の部】</div>
      <table class="acc-tbl">
        <thead>
          <tr>
            <th style="width:${showBudget ? '28%' : '36%'};">科目</th>
            ${showBudget ? '<th style="width:15%;">予算額（円）</th>' : ''}
            <th style="width:${showBudget ? '16%' : '22%'};">決算額（円）</th>
            ${showBudget ? '<th style="width:15%;">増減（決算−予算）</th>' : ''}
            <th>備考</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>前年度繰越金</td>
            ${showBudget ? `<td class="acc-num">${fmtYen(summary.carryover)}</td>` : ''}
            <td class="acc-num">${fmtYen(summary.carryover)}</td>
            ${showBudget ? '<td class="acc-num">0</td>' : ''}
            <td style="font-size:8.5pt;">前年度より繰越</td>
          </tr>
          ${renderRows(incRows)}
          <tr class="acc-total-row">
            <td>収入合計 (A)</td>
            ${showBudget ? `<td class="acc-num">${hasAnyIncBudget ? fmtYen(incBudgetTotal) : '—'}</td>` : ''}
            <td class="acc-num">${fmtYen(summary.incomeWithCarryover)}</td>
            ${showBudget ? `<td class="acc-num">${hasAnyIncBudget ? fmtYen(summary.incomeWithCarryover - incBudgetTotal, { signed: true }) : '—'}</td>` : ''}
            <td></td>
          </tr>
        </tbody>
      </table>

      <div class="acc-sec-title">【支出の部】</div>
      <table class="acc-tbl">
        <thead>
          <tr>
            <th style="width:${showBudget ? '28%' : '36%'};">科目</th>
            ${showBudget ? '<th style="width:15%;">予算額（円）</th>' : ''}
            <th style="width:${showBudget ? '16%' : '22%'};">決算額（円）</th>
            ${showBudget ? '<th style="width:15%;">増減（決算−予算）</th>' : ''}
            <th>備考</th>
          </tr>
        </thead>
        <tbody>
          ${renderRows(expRows)}
          <tr class="acc-total-row">
            <td>支出合計 (B)</td>
            ${showBudget ? `<td class="acc-num">${hasAnyExpBudget ? fmtYen(expBudgetTotal) : '—'}</td>` : ''}
            <td class="acc-num">${fmtYen(summary.totalExpense)}</td>
            ${showBudget ? `<td class="acc-num">${hasAnyExpBudget ? fmtYen(summary.totalExpense - expBudgetTotal, { signed: true }) : '—'}</td>` : ''}
            <td></td>
          </tr>
        </tbody>
      </table>

      <div class="acc-carry-box">
        <div class="acc-carry-main">
          <span>次年度繰越金（収入合計 A − 支出合計 B）</span>
          <span class="acc-num" style="font-size:13pt;">${fmtYen(summary.bookBalance)} 円</span>
        </div>
        <div style="font-size:8.5pt;color:#334155;margin-top:3px;">
          計算式：収入合計 ${fmtYen(summary.incomeWithCarryover)} 円 − 支出合計 ${fmtYen(summary.totalExpense)} 円 ＝ ${fmtYen(summary.bookBalance)} 円
        </div>
        ${showActualBreakdown && summary.hasActualMemo ? `
          <div style="font-size:8.5pt;margin-top:4px;padding-top:4px;border-top:1px solid #cbd5e1;">
            実残高内訳：手元現金 ${fmtYen(summary.actualCash)} 円 ／ 口座残高 ${fmtYen(summary.actualBank)} 円（計 ${fmtYen(summary.actualTotal)} 円）
            ${summary.pendingAdvanceTotal > 0 ? `／ 顧問立替未精算 ${fmtYen(summary.pendingAdvanceTotal)} 円` : ''}
          </div>
        ` : ''}
        ${(summary.advanceNetBalance !== 0 || summary.plannedCount > 0) ? `
          <div style="font-size:8.5pt;margin-top:4px;padding-top:4px;border-top:1px solid #cbd5e1;color:#1e293b;">
            ${summary.advanceNetBalance !== 0 ? `
              <div>【参考：立替・借入補填状況（上記本来収支外）】立替補填残高 ${fmtYen(summary.advanceNetBalance)} 円
                ${summary.advanceByCounterparty.length ? `（${summary.advanceByCounterparty.map(x => `${esc(x.name)} ${fmtYen(x.amount)}円`).join(' ／ ')}）` : ''}
                ／ 補填込資金残高 ${fmtYen(summary.bookBalance + summary.advanceNetBalance)} 円
              </div>
            ` : ''}
            ${summary.plannedCount > 0 ? `
              <div>【参考：未確定の支払・入金予定】${summary.plannedCount}件（予定収入 +${fmtYen(summary.plannedIncome)} 円 ／ 予定支出 -${fmtYen(summary.plannedExpense)} 円 ／ 予定込見込 ${fmtYen(summary.projectedBalance)} 円）</div>
            ` : ''}
          </div>
        ` : ''}
      </div>

      ${showAudit ? `
        <div class="acc-audit-box">
          <div style="font-size:9pt;margin-bottom:6px;">上記の通り報告いたします。</div>
          <div class="acc-sign-row">
            <div class="acc-sign-item">
              <span>${esc(treasurerLabel)}：</span>
              <span style="min-width:90px;display:inline-block;border-bottom:1px solid #000;">${esc(treasurerName)}</span>
              <span class="acc-stamp">印</span>
            </div>
            <div class="acc-sign-item">
              <span>${esc(advisorLabel)}：</span>
              <span style="min-width:90px;display:inline-block;border-bottom:1px solid #000;">${esc(advisorName)}</span>
              <span class="acc-stamp">印</span>
            </div>
          </div>

          <div style="margin-top:14px;border:1px solid #000;padding:8px 10px;">
            <div style="font-weight:800;font-size:9.5pt;margin-bottom:4px;">【会計監査報告】</div>
            <div style="font-size:9pt;">${esc(auditStmt)}</div>
            <div style="font-size:9pt;margin-top:8px;">監査日：　　　　年　　　月　　　日</div>
            <div class="acc-sign-row" style="margin-top:10px;">
              <div class="acc-sign-item">
                <span>${esc(aud1)}：</span>
                <span style="min-width:100px;display:inline-block;border-bottom:1px solid #000;">&nbsp;</span>
                <span class="acc-stamp">印</span>
              </div>
              <div class="acc-sign-item">
                <span>${esc(aud2)}：</span>
                <span style="min-width:100px;display:inline-block;border-bottom:1px solid #000;">&nbsp;</span>
                <span class="acc-stamp">印</span>
              </div>
            </div>
          </div>
        </div>
      ` : ''}
    </div>
  `;
}

function buildLedgerReportHTML(book, categories, transactions) {
  const rows = buildAccountingLedgerRows(book, categories, transactions);
  const summary = computeAccountingSummary(book, transactions);
  const periodText = String(book?.report_period_text || '').trim() || getDefaultReportPeriodText(book?.fiscal_year);
  const orgName = String(book?.report_org_name || '').trim();

  return `
    ${getAccountingPrintStylesHTML()}
    <div class="acc-print-doc">
      <h1 class="acc-doc-title">${esc(book?.fiscal_year)}年度 ${esc(book?.name)} 会計出納帳</h1>
      <div class="acc-doc-meta">
        <div>
          ${orgName ? `<span style="font-weight:700;">${esc(orgName)}</span> ／ ` : ''}
          対象期間：${esc(periodText)}
        </div>
        <div>全 ${transactions.length} 件（単位：円）</div>
      </div>

      <table class="acc-tbl" style="font-size:8.5pt;">
        <thead>
          <tr>
            <th style="width:10%;">日付</th>
            <th style="width:12%;">証憑No.</th>
            <th style="width:13%;">科目</th>
            <th style="width:25%;">摘要（支払先・内容）</th>
            <th style="width:10%;white-space:nowrap;">収入金額</th>
            <th style="width:10%;white-space:nowrap;">支出金額</th>
            <th style="width:11%;white-space:nowrap;">差引残高</th>
            <th style="width:9%;">備考</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map(r => {
            if (r.isCarryover) {
              return `
                <tr style="background:#f8fafc;">
                  <td class="acc-center">—</td>
                  <td class="acc-center">—</td>
                  <td>前年度繰越金</td>
                  <td>前年度より繰越</td>
                  <td class="acc-num">${fmtYen(r.incomeAmount)}</td>
                  <td class="acc-num"></td>
                  <td class="acc-num" style="font-weight:700;">${fmtYen(r.balance)}</td>
                  <td></td>
                </tr>
              `;
            }
            const desc = r.counterparty ? `${r.summary}（${r.counterparty}）` : r.summary;
            const noteParts = [];
            if (r.status === 'planned') noteParts.push('予定');
            if (r.entry_kind === 'advance_in') noteParts.push('立替受入');
            if (r.entry_kind === 'advance_repay') noteParts.push('立替返済');
            if (r.payment_method === 'bank') noteParts.push('口座');
            if (r.payment_method === 'advisor_advance') {
              noteParts.push(r.reimbursement_status === 'settled' ? '立替済' : '立替未');
            }
            if (r.memo) noteParts.push(r.memo);
            return `
              <tr${r.status === 'planned' ? ' style="background:var(--ap-event-bg,#fffbeb);color:var(--print-muted,#334155);"' : ''}>
                <td class="acc-center" style="white-space:nowrap;">${esc(r.transaction_date)}</td>
                <td class="acc-center" style="white-space:nowrap;">${esc(r.voucher_no)}</td>
                <td>${esc(r.categoryName)}</td>
                <td>${esc(desc)}</td>
                <td class="acc-num">${r.incomeAmount ? fmtYen(r.incomeAmount) : ''}</td>
                <td class="acc-num">${r.expenseAmount ? fmtYen(r.expenseAmount) : ''}</td>
                <td class="acc-num">${r.status === 'planned' ? '（予定）' : fmtYen(r.balance)}</td>
                <td style="font-size:7.8pt;">${esc(noteParts.join(' / '))}</td>
              </tr>
            `;
          }).join('')}
          <tr class="acc-total-row">
            <td colspan="4" class="acc-center">${(summary.advanceInTotal > 0 || summary.advanceRepayTotal > 0) ? '本来収支合計（繰越・立替補填・予定除く）' : '合計（前年度繰越除く収入計 ／ 支出計 ／ 最終差引残高）'}</td>
            <td class="acc-num">${fmtYen(summary.totalIncome)}</td>
            <td class="acc-num">${fmtYen(summary.totalExpense)}</td>
            <td class="acc-num">${fmtYen(summary.bookBalance)}</td>
            <td></td>
          </tr>
          ${(summary.advanceInTotal > 0 || summary.advanceRepayTotal > 0) ? `
            <tr class="acc-total-row">
              <td colspan="4" class="acc-center">立替・借入補填込 合計（最終差引残高）</td>
              <td class="acc-num">${fmtYen(summary.totalIncome + summary.advanceInTotal)}</td>
              <td class="acc-num">${fmtYen(summary.totalExpense + summary.advanceRepayTotal)}</td>
              <td class="acc-num">${fmtYen(summary.bookBalance + summary.advanceNetBalance)}</td>
              <td style="font-size:7.8pt;">補填残 ${fmtYen(summary.advanceNetBalance)}</td>
            </tr>
          ` : ''}
        </tbody>
      </table>
    </div>
  `;
}

function buildReceiptsSheetHTML(book, categories, transactions, urlMap = new Map()) {
  const catMap = new Map((categories || []).map(c => [String(c.id), c.name]));
  const withReceipts = sortAccountingTransactionsChrono(transactions).filter(t => Boolean(t.receipt_path));
  const orgName = String(book?.report_org_name || '').trim();

  return `
    ${getAccountingPrintStylesHTML()}
    <div class="acc-print-doc">
      <h1 class="acc-doc-title">${esc(book?.fiscal_year)}年度 ${esc(book?.name)} 領収書（証憑）貼付シート</h1>
      <div class="acc-doc-meta">
        <div>${orgName ? esc(orgName) : ''}</div>
        <div>証憑画像登録分：${withReceipts.length} 件</div>
      </div>
      ${withReceipts.length === 0 ? `
        <div style="padding:24px;border:1px solid #cbd5e1;text-align:center;color:#475569;">
          領収書画像が登録された明細はまだありません。
        </div>
      ` : `
        <div class="acc-receipt-grid">
          ${withReceipts.map(tx => {
            const ref = typeof parseAccountingReceiptRef === 'function'
              ? parseAccountingReceiptRef(tx.receipt_path)
              : { isDrive: false, isPdf: /\.pdf($|\?)/i.test(String(tx.receipt_path || '')), name: '' };
            const url = urlMap.get(tx.receipt_path) || '';
            const isPdf = ref.isPdf;
            const catName = catMap.get(String(tx.category_id || '')) || '';
            return `
              <div class="acc-receipt-card">
                <div class="acc-receipt-meta">
                  <div style="display:flex;justify-content:space-between;font-weight:800;">
                    <span>${esc(tx.voucher_no || '番号なし')}</span>
                    <span class="acc-num">${fmtYen(tx.amount)} 円</span>
                  </div>
                  <div>${esc(tx.transaction_date)} ／ ${esc(catName)}</div>
                  <div>${esc(tx.summary)}${tx.counterparty ? `（${esc(tx.counterparty)}）` : ''}</div>
                </div>
                <div class="acc-receipt-img-wrap">
                  ${isPdf
                    ? `<div style="font-size:8.5pt;color:#475569;text-align:center;">PDF証憑（${ref.isDrive ? 'Googleドライブ非公開保管' : '原本ファイル別途保管'}）${ref.name ? `<br>${esc(ref.name)}` : ''}</div>`
                    : (url
                      ? `<img src="${esc(url)}" alt="領収書 ${esc(tx.voucher_no || '')}" onerror="this.style.display='none';this.nextElementSibling.style.display='block';" /><div style="display:none;font-size:8pt;color:#475569;text-align:center;">Googleドライブ非公開保管中<br>${esc(ref.name || tx.voucher_no || '領収書')}</div>`
                      : '<div style="font-size:8.5pt;color:#64748b;">画像読込中…</div>')}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `}
    </div>
  `;
}

// ----------------------------------------------------------------------------
// 4. モーダル群（新規ブック / 繰越 / ブック設定 / 科目・予算 / 明細登録・編集）
// ----------------------------------------------------------------------------

function openAccountingBookModal(existingBook = null, { carryoverFrom = null } = {}) {
  if (!ensureAdvisorAccessForAccounting()) return;
  const isEdit = Boolean(existingBook);
  const events = typeof getEventsList === 'function' ? getEventsList() : (db.events || []);
  const defFy = carryoverFrom
    ? (Number(carryoverFrom.fiscal_year) || getDefaultAccountingFiscalYear()) + 1
    : (existingBook ? Number(existingBook.fiscal_year) : (Number(ACC_STATE.selectedYear) || getDefaultAccountingFiscalYear()));
  const carryAmt = carryoverFrom
    ? computeAccountingSummary(carryoverFrom, getTransactionsForBook(carryoverFrom.id)).bookBalance
    : (existingBook ? Number(existingBook.carryover_amount) || 0 : 0);

  const defTpl = ACCOUNTING_BOOK_TEMPLATES[0];
  const initialName = carryoverFrom ? carryoverFrom.name : (existingBook?.name || defTpl.defaultName);
  const initialShort = carryoverFrom ? carryoverFrom.short_code : (existingBook?.short_code || defTpl.shortCode);
  const initialType = carryoverFrom ? carryoverFrom.book_type : (existingBook?.book_type || defTpl.bookType);
  const initialEventId = existingBook?.linked_event_id || '';
  const initialOrg = carryoverFrom?.report_org_name || existingBook?.report_org_name || '';
  const initialPeriod = existingBook?.report_period_text || getDefaultReportPeriodText(defFy);
  const initialNote = existingBook?.note || (carryoverFrom ? '' : (defTpl.defaultNote || ''));

  openModal(`
    <form id="acc-book-form" class="flex flex-col min-h-0 flex-1 overflow-hidden">
      <div class="shrink-0 flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
        <h2 class="text-sm font-extrabold text-slate-900">
          ${carryoverFrom ? '⏭️ 次年度へ繰越して新規ブック作成' : (isEdit ? '⚙️ 会計ブック設定' : '➕ 新しい会計ブックを作成')}
        </h2>
        <button type="button" data-close-modal="1" class="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
      </div>

      <div class="modal-fixed-body py-3 space-y-3 pr-0.5">
      ${(!isEdit && !carryoverFrom) ? `
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">テンプレート（初期科目を自動作成）</label>
          <select id="acc-bk-tpl" class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            ${ACCOUNTING_BOOK_TEMPLATES.map(t => `<option value="${esc(t.key)}">${esc(t.label)}</option>`).join('')}
          </select>
        </div>
      ` : ''}

      <div class="grid grid-cols-2 gap-2">
        <div class="min-w-0">
          <label class="block text-xs font-extrabold text-slate-700 mb-1">年度 *</label>
          <input id="acc-bk-fy" type="number" min="2000" max="2100" required value="${esc(defFy)}"
            class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div class="min-w-0">
          <label class="block text-xs font-extrabold text-slate-700 mb-1">証憑略称 *</label>
          <input id="acc-bk-short" type="text" required maxlength="10" value="${esc(initialShort)}" placeholder="例：部費"
            class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
      </div>

      <div>
        <label class="block text-xs font-extrabold text-slate-700 mb-1">会計名 *</label>
        <input id="acc-bk-name" type="text" required maxlength="60" value="${esc(initialName)}" placeholder="例：部費会計"
          class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        <p class="mt-1 text-[11px] text-slate-500">※候補名に縛られず自由に入力でき、作成後もいつでも名前変更・追加・削除できます。</p>
      </div>

      <div class="grid grid-cols-2 gap-2">
        <div class="min-w-0">
          <label class="block text-xs font-extrabold text-slate-700 mb-1">会計種別</label>
          <select id="acc-bk-type" class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            ${ACCOUNTING_BOOK_TYPES.map(t => `<option value="${esc(t.id)}" ${t.id === initialType ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}
          </select>
        </div>
        <div class="min-w-0">
          <label class="block text-xs font-extrabold text-slate-700 mb-1">前年度繰越金（円）</label>
          <input id="acc-bk-carry" type="number" step="1" required value="${esc(carryAmt)}"
            class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
      </div>

      <div>
        <label class="block text-xs font-extrabold text-slate-700 mb-1">紐づける行事・本番（任意）</label>
        <select id="acc-bk-ev" class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          <option value="">（紐づけなし）</option>
          ${events.map(ev => `<option value="${esc(ev.id)}" ${String(ev.id) === String(initialEventId) ? 'selected' : ''}>${esc(ev.date || '')} ${esc(ev.name || '')}</option>`).join('')}
        </select>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div class="min-w-0">
          <label class="block text-xs font-extrabold text-slate-700 mb-1">団体名（帳票印字用）</label>
          <input id="acc-bk-org" type="text" maxlength="80" value="${esc(initialOrg)}" placeholder="例：〇〇高等学校 合唱部"
            class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div class="min-w-0">
          <label class="block text-xs font-extrabold text-slate-700 mb-1">対象期間（帳票印字用）</label>
          <input id="acc-bk-period" type="text" maxlength="80" value="${esc(initialPeriod)}"
            class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
      </div>

      <div>
        <label class="block text-xs font-extrabold text-slate-700 mb-1">メモ（任意）</label>
        <textarea id="acc-bk-note" rows="2" class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">${esc(initialNote)}</textarea>
      </div>

      ${isEdit ? `
        <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
          <div>
            <div class="text-xs font-extrabold text-slate-800">🔒 年度締めロック</div>
            <div class="text-xs text-slate-500">ONの間は明細の追加・編集・削除を禁止します</div>
          </div>
          <input id="acc-bk-closed" type="checkbox" ${existingBook.is_closed ? 'checked' : ''} class="w-5 h-5 accent-indigo-600">
        </div>
      ` : ''}
      </div>

      <div class="shrink-0 flex items-center justify-between gap-2 pt-2.5 border-t border-slate-200 bg-white">
        ${isEdit ? `
          <button type="button" id="acc-bk-del-btn" class="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-extrabold">
            🗑️ ブック削除
          </button>
        ` : '<span></span>'}
        <div class="flex items-center gap-2">
          <button type="button" data-close-modal="1" class="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-extrabold">キャンセル</button>
          <button type="submit" id="acc-bk-save-btn" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">
            ${isEdit ? '設定を保存' : 'ブックを作成'}
          </button>
        </div>
      </div>
    </form>
  `, root => {
    const tplSel = root.querySelector('#acc-bk-tpl');
    const nameIn = root.querySelector('#acc-bk-name');
    const shortIn = root.querySelector('#acc-bk-short');
    const typeSel = root.querySelector('#acc-bk-type');
    const fyIn = root.querySelector('#acc-bk-fy');
    const periodIn = root.querySelector('#acc-bk-period');

    const noteIn = root.querySelector('#acc-bk-note');
    const knownTplNotes = new Set(ACCOUNTING_BOOK_TEMPLATES.map(x => String(x.defaultNote || '')));

    tplSel?.addEventListener('change', () => {
      const tpl = ACCOUNTING_BOOK_TEMPLATES.find(x => x.key === tplSel.value);
      if (!tpl) return;
      if (nameIn) nameIn.value = tpl.defaultName;
      if (shortIn) shortIn.value = tpl.shortCode;
      if (typeSel) typeSel.value = tpl.bookType;
      if (noteIn && (!String(noteIn.value || '').trim() || knownTplNotes.has(String(noteIn.value || '').trim()))) {
        noteIn.value = tpl.defaultNote || '';
      }
    });

    fyIn?.addEventListener('change', () => {
      if (!isEdit && periodIn) periodIn.value = getDefaultReportPeriodText(fyIn.value);
    });

    root.querySelector('#acc-bk-del-btn')?.addEventListener('click', async e => {
      const delBtn = e.currentTarget;
      if (delBtn.disabled) return;
      if (existingBook.is_closed) {
        showToast('年度締めロック中のため削除できません。先にロックを解除してください', 'warn');
        return;
      }
      await withButtonLock(delBtn, async () => {
        const ok = await openConfirmDialog({
          title: '会計ブックの削除（復元不可）',
          message: `「${existingBook.name}（${existingBook.fiscal_year}年度）」を削除しますか？\n含まれる科目・明細・証憑もすべて削除されます。`,
          confirmLabel: '削除する',
          tone: 'danger',
          stackButtons: true
        });
        if (!ok) return;
        try {
          const receiptPaths = getTransactionsForBook(existingBook.id)
            .map(t => t?.receipt_path)
            .filter(p => Boolean(p) && !(typeof parseAccountingReceiptRef === 'function' && parseAccountingReceiptRef(p).isDrive));
          const delRes = await sb.from('accounting_books').delete().eq('id', existingBook.id).select('id');
          assertAffectedRows(delRes, 1, '会計ブックが見つからないか、削除権限がありません');
          if (receiptPaths.length && sb?.storage) {
            for (let i = 0; i < receiptPaths.length; i += 100) {
              try { await sb.storage.from('accounting_receipts').remove(receiptPaths.slice(i, i + 100)); } catch (_) {}
            }
          }
          showToast('会計ブックを削除しました', 'success');
          ACC_STATE.filterMonth = 'all';
          ACC_STATE.filterCategoryId = 'all';
          ACC_STATE.filterPayment = 'all';
          ACC_STATE.filterKeyword = '';
          closeModal(true);
          await loadAccountingData(true);
          if (ui.tab === 'accounting') renderView();
        } catch (err) {
          showToast(`削除失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
        }
      });
    });

    root.querySelector('#acc-book-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const saveBtn = root.querySelector('#acc-bk-save-btn');
      if (saveBtn) saveBtn.disabled = true;
      try {
        const payload = {
          fiscal_year: parseInt(fyIn.value, 10) || getDefaultAccountingFiscalYear(),
          name: String(nameIn.value || '').trim(),
          short_code: String(shortIn.value || '会計').trim() || '会計',
          book_type: typeSel.value || 'general',
          linked_event_id: root.querySelector('#acc-bk-ev')?.value || null,
          carryover_amount: parseInt(root.querySelector('#acc-bk-carry')?.value || '0', 10) || 0,
          report_org_name: String(root.querySelector('#acc-bk-org')?.value || '').trim() || null,
          report_period_text: String(periodIn?.value || '').trim() || null,
          note: String(root.querySelector('#acc-bk-note')?.value || '').trim() || null
        };
        if (isEdit) {
          payload.is_closed = Boolean(root.querySelector('#acc-bk-closed')?.checked);
          const updRes = await sb.from('accounting_books').update(payload).eq('id', existingBook.id).select('id');
          assertAffectedRows(updRes, 1, '会計ブックが見つからないか、更新権限がありません');
          showToast('会計ブック設定を保存しました', 'success');
        } else {
          if (carryoverFrom) {
            payload.signer_treasurer_label = carryoverFrom.signer_treasurer_label || '会計担当';
            payload.signer_treasurer_name = carryoverFrom.signer_treasurer_name || null;
            payload.signer_advisor_label = carryoverFrom.signer_advisor_label || '顧問';
            payload.signer_advisor_name = carryoverFrom.signer_advisor_name || null;
            payload.auditor_1_label = carryoverFrom.auditor_1_label || '会計監査';
            payload.auditor_2_label = carryoverFrom.auditor_2_label || '会計監査';
            payload.audit_statement = carryoverFrom.audit_statement || null;
          }
          // 初期科目配列を組み立て（繰越時は元ブックの科目・備考をコピー、新規時はテンプレートから生成）
          const catRows = [];
          if (carryoverFrom) {
            const srcCats = getCategoriesForBook(carryoverFrom.id).filter(c => !c.is_archived);
            srcCats.forEach((c, idx) => {
              catRows.push({
                type: c.type,
                name: c.name,
                budget_amount: c.budget_amount ?? null,
                sort_order: Number(c.sort_order) || (idx + 1) * 10,
                note: c.note ?? null
              });
            });
          } else {
            const tpl = ACCOUNTING_BOOK_TEMPLATES.find(x => x.key === (tplSel?.value || ACCOUNTING_BOOK_TEMPLATES[0].key));
            if (tpl) {
              tpl.income.forEach((item, idx) => {
                const row = normalizeAccountingTemplateCategory(item, 'income', idx);
                if (row.name) catRows.push(row);
              });
              tpl.expense.forEach((item, idx) => {
                const row = normalizeAccountingTemplateCategory(item, 'expense', idx);
                if (row.name) catRows.push(row);
              });
            }
          }
          const rpcRes = await sb.rpc('create_accounting_book_with_categories', {
            p_book: payload,
            p_categories: catRows
          });
          let created = null;
          if (!rpcRes.error && rpcRes.data) {
            if (rpcRes.data.ok === false) throw new Error(rpcRes.data.error || '会計ブックの作成に失敗しました');
            created = rpcRes.data.book || null;
          } else if (rpcRes.error && !/create_accounting_book_with_categories|PGRST202|42883|schema cache/i.test(String(rpcRes.error.message || rpcRes.error.code || ''))) {
            throw rpcRes.error;
          } else {
            // RPC未適用環境向けフォールバック
            const { data: insBook, error: insErr } = await sb.from('accounting_books').insert(payload).select().single();
            if (insErr) throw insErr;
            created = insBook;
            if (catRows.length > 0) {
              const rowsWithBookId = catRows.map(c => ({ ...c, book_id: created.id }));
              const { error: catErr } = await sb.from('accounting_categories').insert(rowsWithBookId);
              if (catErr) {
                try {
                  const rbRes = await sb.from('accounting_books').delete().eq('id', created.id).select('id');
                  assertAffectedRows(rbRes, 0);
                } catch (_) {}
                throw catErr;
              }
            }
          }
          if (!created || !created.id) throw new Error('作成された会計ブック情報を取得できませんでした');
          ACC_STATE.selectedYear = created.fiscal_year;
          ACC_STATE.selectedBookId = created.id;
          showToast(carryoverFrom ? '次年度ブックへ繰越作成しました' : '会計ブックを作成しました', 'success');
        }
        closeModal(true);
        await loadAccountingData(true);
        if (ui.tab === 'accounting') renderView();
      } catch (err) {
        showToast(`保存失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
      } finally {
        if (saveBtn?.isConnected) saveBtn.disabled = false;
      }
    });
  }, { fixedLayout: true });
}

function getAccountingCategoryTxCountsMap(bookId) {
  const counts = new Map();
  for (const tx of getTransactionsForBook(bookId)) {
    if (!tx || !tx.category_id) continue;
    const k = String(tx.category_id);
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  return counts;
}

function openAccountingCategoriesModal(book) {
  if (!ensureAdvisorAccessForAccounting() || !book) return;
  const isClosed = Boolean(book.is_closed);
  const renderList = () => {
    const cats = getCategoriesForBook(book.id);
    const txCounts = getAccountingCategoryTxCountsMap(book.id);
    const renderGroup = (type, label) => {
      const list = cats.filter(c => c.type === type);
      return `
        <div class="space-y-1.5">
          <div class="text-xs font-extrabold text-slate-700">${label}（${list.length}科目）</div>
          ${list.length === 0 ? '<div class="text-xs text-slate-400">科目がありません</div>' : list.map(c => {
            const used = txCounts.get(String(c.id)) || 0;
            return `
            <div class="p-2 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5" data-cat-row="${esc(c.id)}">
              <div class="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5">
                <input type="text" ${isClosed ? 'disabled' : ''} class="acc-cat-name col-span-2 w-full sm:flex-1 sm:min-w-[140px] min-w-0 min-h-[40px] px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold" value="${esc(c.name)}">
                <input type="number" ${isClosed ? 'disabled' : ''} class="acc-cat-budget w-full sm:w-28 min-w-0 min-h-[40px] px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs text-right tabular-nums" placeholder="予算額" value="${c.budget_amount ?? ''}">
                <input type="number" ${isClosed ? 'disabled' : ''} class="acc-cat-sort w-full sm:w-16 min-w-0 min-h-[40px] px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs text-center" title="並び順" value="${Number(c.sort_order) || 0}">
                <label class="inline-flex items-center gap-1.5 min-h-[40px] text-xs text-slate-600">
                  <input type="checkbox" ${isClosed ? 'disabled' : ''} class="acc-cat-arch w-4 h-4" ${c.is_archived ? 'checked' : ''}>非表示
                </label>
                ${isClosed ? '' : `
                  <div class="flex items-center gap-1 justify-self-end">
                    <button type="button" class="acc-cat-save min-h-[40px] px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-bold">保存</button>
                    ${used === 0
                      ? `<button type="button" class="acc-cat-del min-h-[40px] px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold" data-cat-id="${esc(c.id)}" data-cat-name="${esc(c.name)}">🗑️</button>`
                      : `<span class="px-2 py-1 rounded-lg bg-slate-200/70 text-slate-600 text-[10px] font-bold whitespace-nowrap" title="明細が紐づいているため削除不可（非表示で対応）">明細${used}件</span>`}
                  </div>
                `}
              </div>
              <input type="text" ${isClosed ? 'disabled' : ''} class="acc-cat-note w-full min-h-[40px] px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs" placeholder="備考（決算書・予算書に印字：例 ホール代、施設設備使用料）" value="${esc(c.note || '')}">
            </div>
          `;
          }).join('')}
        </div>
      `;
    };
    return `
      <div class="flex flex-col min-h-0 flex-1 overflow-hidden">
        <div class="shrink-0 flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
          <h2 class="text-sm font-extrabold text-slate-900">📂 科目・予算設定（${esc(book.name)}）</h2>
          <button type="button" data-close-modal="1" aria-label="閉じる" class="w-10 h-10 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
        </div>
        <div class="modal-fixed-body py-3 space-y-4 pr-0.5">
        ${isClosed
          ? '<div class="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-950">🔒 年度締めロック中のため閲覧専用です（編集するにはブック設定でロックを解除してください）。</div>'
          : `<form id="acc-cat-add-form" class="p-3 rounded-2xl bg-indigo-50 border border-indigo-200 grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
          <select id="acc-cat-new-type" class="min-h-[44px] px-2.5 py-2 rounded-xl bg-white border border-indigo-200 text-xs font-bold">
            <option value="expense">支出科目</option>
            <option value="income">収入科目</option>
          </select>
          <input id="acc-cat-new-budget" type="number" placeholder="予算額(任意)"
            class="min-h-[44px] w-full sm:w-28 min-w-0 px-2.5 py-2 rounded-xl bg-white border border-indigo-200 text-xs text-right">
          <input id="acc-cat-new-name" type="text" required maxlength="40" placeholder="新しい科目名"
            class="col-span-2 sm:flex-1 sm:min-w-[140px] w-full min-w-0 min-h-[44px] px-2.5 py-2 rounded-xl bg-white border border-indigo-200 text-xs font-bold">
          <button type="submit" id="acc-cat-add-btn" class="col-span-2 sm:col-span-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-extrabold">＋ 追加</button>
        </form>`}
        ${renderGroup('income', '💰 収入科目')}
        ${renderGroup('expense', '💸 支出科目')}
        </div>
        <div class="shrink-0 flex justify-end pt-2.5 border-t border-slate-200 bg-white">
          <button type="button" data-close-modal="1" class="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold">閉じる</button>
        </div>
      </div>
    `;
  };

  openModal(renderList(), root => {
    root.querySelector('#acc-cat-add-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      if (isClosed) return;
      const addBtn = root.querySelector('#acc-cat-add-btn');
      if (addBtn?.disabled) return;
      const type = root.querySelector('#acc-cat-new-type').value;
      const name = String(root.querySelector('#acc-cat-new-name').value || '').trim();
      const rawB = root.querySelector('#acc-cat-new-budget').value;
      const budget_amount = rawB === '' ? null : (parseInt(rawB, 10) || 0);
      if (!name) return;
      if (addBtn) addBtn.disabled = true;
      try {
        const existing = getCategoriesForBook(book.id).filter(c => c.type === type);
        const sort_order = (existing.length + 1) * 10;
        const { error } = await sb.from('accounting_categories').insert({ book_id: book.id, type, name, budget_amount, sort_order });
        if (error) throw error;
        await loadAccountingData(true);
        openAccountingCategoriesModal(book);
        if (ui.tab === 'accounting') renderView();
        showToast('科目を追加しました', 'success');
      } catch (err) {
        showToast(`追加失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
      } finally {
        if (addBtn && addBtn.isConnected) addBtn.disabled = false;
      }
    });

    root.querySelectorAll('.acc-cat-save').forEach(btn => {
      btn.addEventListener('click', async () => {
        const row = btn.closest('[data-cat-row]');
        const id = row?.dataset.catRow;
        if (!id) return;
        const name = String(row.querySelector('.acc-cat-name')?.value || '').trim();
        const rawB = row.querySelector('.acc-cat-budget')?.value;
        const budget_amount = rawB === '' ? null : (parseInt(rawB, 10) || 0);
        const sort_order = parseInt(row.querySelector('.acc-cat-sort')?.value || '0', 10) || 0;
        const is_archived = Boolean(row.querySelector('.acc-cat-arch')?.checked);
        const note = String(row.querySelector('.acc-cat-note')?.value || '').trim() || null;
        if (!name) { showToast('科目名を入力してください', 'warn'); return; }
        btn.disabled = true;
        try {
          const updRes = await sb.from('accounting_categories').update({ name, budget_amount, sort_order, is_archived, note }).eq('id', id).select('id');
          assertAffectedRows(updRes, 1, '科目が見つからないか、更新権限がありません');
          await loadAccountingData(true);
          renderView();
          showToast('科目を保存しました', 'success');
        } catch (err) {
          showToast(`保存失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
        } finally {
          btn.disabled = false;
        }
      });
    });

    root.querySelectorAll('.acc-cat-del').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (isClosed || btn.disabled) return;
        const id = btn.dataset.catId;
        const cname = btn.dataset.catName || '';
        const used = getAccountingCategoryTxCountsMap(book.id).get(String(id)) || 0;
        if (used > 0) {
          showToast(`明細が${used}件紐づいているため削除できません。代わりに「非表示」にしてください`, 'warn');
          return;
        }
        const ok = await openConfirmDialog({
          title: '科目を削除',
          message: `科目「${cname}」を削除しますか？`,
          confirmLabel: '削除する',
          tone: 'danger'
        });
        if (!ok) return;
        btn.disabled = true;
        try {
          const delRes = await sb.from('accounting_categories').delete().eq('id', id).select('id');
          assertAffectedRows(delRes, 1, '科目が見つからないか、削除権限がありません');
          await loadAccountingData(true);
          openAccountingCategoriesModal(book);
          if (ui.tab === 'accounting') renderView();
          showToast('科目を削除しました', 'success');
        } catch (err) {
          showToast(`削除失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
        } finally {
          if (btn.isConnected) btn.disabled = false;
        }
      });
    });
  }, { wide: true, fixedLayout: true });
}

function openAccountingTransactionModal(book, existingTx = null) {
  if (!ensureAdvisorAccessForAccounting() || !book) return;
  if (book.is_closed) {
    showToast('年度締めロック中のため明細を編集できません', 'warn');
    return;
  }
  const isEdit = Boolean(existingTx);
  const modalFy = Number(book?.fiscal_year) || Number(ACC_STATE.selectedYear) || getDefaultAccountingFiscalYear();
  const selectableBooks = sortAccountingBooksParentsFirst(
    ACC_STATE.books.filter(b => b && Number(b.fiscal_year) === modalFy && (!b.is_closed || b.id === book?.id))
  );
  if (!selectableBooks.some(b => b.id === book.id)) selectableBooks.unshift(book);
  let activeBook = book;
  const bookTxs = getTransactionsForBook(activeBook.id);
  const initDate = existingTx?.transaction_date || (typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10));
  const initVoucher = existingTx?.voucher_no || suggestNextAccountingVoucherNo(activeBook, bookTxs);
  const initPm = existingTx?.payment_method || 'cash';
  const initReimb = existingTx?.reimbursement_status || (initPm === 'advisor_advance' ? 'pending' : 'none');
  const initStatus = existingTx?.status || 'confirmed';
  const initEntryKind = existingTx?.entry_kind || 'normal';
  const initType = initEntryKind === 'advance_in'
    ? 'income'
    : (initEntryKind === 'advance_repay' ? 'expense' : (existingTx?.type || 'expense'));

  const renderCatOptions = (type, selectedId = '', preferredName = '') => {
    const list = getCategoriesForBook(activeBook.id).filter(c => c.type === type && (!c.is_archived || c.id === selectedId));
    if (!list.length) return '<option value="">（先に科目を追加してください）</option>';
    let resolvedId = list.some(c => c.id === selectedId) ? selectedId : '';
    if (!resolvedId && preferredName) {
      const exact = list.find(c => c.name === preferredName);
      if (exact) resolvedId = exact.id;
      else if (/謝礼/.test(preferredName)) {
        const feeCat = list.find(c => /謝礼/.test(c.name));
        if (feeCat) resolvedId = feeCat.id;
      }
    }
    return list.map(c => `<option value="${esc(c.id)}" ${c.id === resolvedId ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  };

  openModal(`
    <form id="acc-tx-form" class="flex flex-col min-h-0 flex-1 overflow-hidden">
      <div class="shrink-0 flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
        <h2 class="text-sm font-extrabold text-slate-900">${isEdit ? '✏️ 明細を編集' : '➕ 入出金明細を登録'}</h2>
        <button type="button" data-close-modal="1" class="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
      </div>

      <div class="modal-fixed-body py-3 space-y-3 pr-0.5">
      <div>
        <label for="acc-tx-book" class="block text-xs font-extrabold text-slate-700 mb-1">👛 財布（どの会計ブックから出る／入るか）*</label>
        <select id="acc-tx-book" class="w-full min-w-0 px-3 py-2 rounded-xl bg-indigo-50/70 border border-indigo-200 text-xs font-extrabold text-slate-900">
          ${selectableBooks.map(b => {
            const routeText = requiresAccountingVoucherDocument(b) ? '生徒会ルート' : '保護者会・部内ルート';
            return `<option value="${esc(b.id)}" ${b.id === activeBook.id ? 'selected' : ''}>${esc(b.name)}（${routeText}）</option>`;
          }).join('')}
        </select>
      </div>

      <div class="grid grid-cols-2 gap-2">
        <div class="min-w-0">
          <label class="block text-xs font-extrabold text-slate-700 mb-1">収支区分 *</label>
          <select id="acc-tx-type" class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="expense" ${initType === 'expense' ? 'selected' : ''}>💸 支出</option>
            <option value="income" ${initType === 'income' ? 'selected' : ''}>💰 収入</option>
          </select>
        </div>
        <div class="min-w-0">
          <label class="block text-xs font-extrabold text-slate-700 mb-1">取引日 *</label>
          <input id="acc-tx-date" type="date" required value="${esc(initDate)}"
            class="w-full min-w-0 min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          <p id="acc-tx-date-fy-warn" class="hidden mt-1 text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1"></p>
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div class="min-w-0">
          <div class="flex items-center justify-between mb-1">
            <label class="block text-xs font-extrabold text-slate-700">科目 *</label>
            <button type="button" id="acc-tx-manage-cats" class="text-[11px] font-extrabold text-indigo-700 hover:underline">＋科目追加・変更</button>
          </div>
          <select id="acc-tx-cat" required class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            ${renderCatOptions(initType, existingTx?.category_id || '')}
          </select>
        </div>
        <div class="min-w-0">
          <label class="block text-xs font-extrabold text-slate-700 mb-1">金額（円）*</label>
          <input id="acc-tx-amt" type="number" min="0" step="1" required value="${existingTx ? esc(existingTx.amount) : ''}" placeholder="例：3500"
            class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-right">
        </div>
      </div>

      <div>
        <label class="block text-xs font-extrabold text-slate-700 mb-1">摘要（品目・内容）*</label>
        <input id="acc-tx-sum" type="text" required maxlength="120" value="${esc(existingTx?.summary || '')}" placeholder="例：コンクール課題曲楽譜 20冊"
          class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div class="min-w-0">
          <label class="block text-xs font-extrabold text-slate-700 mb-1">支払先・入金元</label>
          <input id="acc-tx-cp" type="text" maxlength="80" value="${esc(existingTx?.counterparty || '')}" placeholder="例：〇〇楽器店 / 1年生部員"
            class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div class="min-w-0">
          <label class="block text-xs font-extrabold text-slate-700 mb-1">証憑No.</label>
          <input id="acc-tx-vno" type="text" maxlength="40" value="${esc(initVoucher)}"
            class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
      </div>

      <div class="grid grid-cols-2 gap-2">
        <div class="min-w-0">
          <label class="block text-xs font-extrabold text-slate-700 mb-1">状態</label>
          <select id="acc-tx-status" class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="confirmed" ${initStatus === 'confirmed' ? 'selected' : ''}>✅ 確定済</option>
            <option value="planned" ${initStatus === 'planned' ? 'selected' : ''}>⏳ 支払・入金予定</option>
          </select>
        </div>
        <div class="min-w-0">
          <label class="block text-xs font-extrabold text-slate-700 mb-1">仕訳区分</label>
          <select id="acc-tx-kind" class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="normal" ${initEntryKind === 'normal' ? 'selected' : ''}>通常収支（決算書計上）</option>
            <option value="advance_in" ${initEntryKind === 'advance_in' ? 'selected' : ''}>🔄 立替・借入受入（EX会計等）</option>
            <option value="advance_repay" ${initEntryKind === 'advance_repay' ? 'selected' : ''}>🔄 立替・借入返済</option>
          </select>
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div class="min-w-0">
          <label class="block text-xs font-extrabold text-slate-700 mb-1">支払方法</label>
          <select id="acc-tx-pm" class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="cash" ${initPm === 'cash' ? 'selected' : ''}>現金</option>
            <option value="bank" ${initPm === 'bank' ? 'selected' : ''}>口座振込・引落</option>
            <option value="advisor_advance" ${initPm === 'advisor_advance' ? 'selected' : ''}>顧問立替（自腹）</option>
          </select>
        </div>
        <div id="acc-tx-reimb-wrap" class="min-w-0 ${initPm === 'advisor_advance' ? '' : 'hidden'}">
          <label class="block text-xs font-extrabold text-slate-700 mb-1">立替精算状態</label>
          <select id="acc-tx-reimb" class="w-full min-w-0 px-3 py-2 rounded-xl bg-amber-50 border border-amber-300 text-xs font-bold">
            <option value="pending" ${initReimb === 'pending' ? 'selected' : ''}>未精算</option>
            <option value="settled" ${initReimb === 'settled' ? 'selected' : ''}>精算済</option>
          </select>
        </div>
      </div>

      <div>
        <label class="block text-xs font-extrabold text-slate-700 mb-1">領収書画像・PDF（自動リサイズ・非公開保存）</label>
        <input id="acc-tx-file" type="file" accept="image/*,application/pdf"
          class="w-full min-w-0 text-xs text-slate-600 file:mr-2 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:bg-indigo-50 file:text-indigo-700 file:font-bold">
        ${existingTx?.receipt_path ? (() => {
          const isDriveRec = typeof parseAccountingReceiptRef === 'function' && parseAccountingReceiptRef(existingTx.receipt_path).isDrive;
          return `
            <div class="mt-1 flex items-center gap-2 text-xs text-emerald-700 font-bold flex-wrap">
              <span>📎 証憑登録済${isDriveRec ? '（Drive非公開）' : ''}</span>
              <label class="inline-flex items-center gap-1 text-rose-600">
                <input id="acc-tx-del-file" type="checkbox"> ${isDriveRec ? '既存の証憑紐づけを解除（Drive原本は残ります）' : '既存の証憑を削除する'}
              </label>
            </div>
          `;
        })() : ''}
      </div>

      <div>
        <label class="block text-xs font-extrabold text-slate-700 mb-1">備考</label>
        <textarea id="acc-tx-memo" rows="2" class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">${esc(existingTx?.memo || '')}</textarea>
      </div>
      </div>

      <div class="shrink-0 flex items-center justify-between gap-2 pt-2.5 border-t border-slate-200 bg-white">
        ${isEdit ? `
          <button type="button" id="acc-tx-del-btn" class="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-extrabold">🗑️ 削除</button>
        ` : '<span></span>'}
        <div class="flex items-center gap-2">
          <button type="button" data-close-modal="1" class="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-extrabold">キャンセル</button>
          <button type="submit" id="acc-tx-save-btn" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">保存する</button>
        </div>
      </div>
    </form>
  `, root => {
    const bookSel = root.querySelector('#acc-tx-book');
    const typeSel = root.querySelector('#acc-tx-type');
    const dateIn = root.querySelector('#acc-tx-date');
    const dateFyWarn = root.querySelector('#acc-tx-date-fy-warn');
    const syncTxDateFyWarn = () => {
      const fy = Number(activeBook?.fiscal_year);
      const val = String(dateIn?.value || '').slice(0, 10);
      if (!dateFyWarn || !Number.isFinite(fy) || fy <= 0) return;
      const startIso = `${fy}-04-01`;
      const endIso = `${fy + 1}-03-31`;
      const outOfRange = Boolean(val && (val < startIso || val > endIso));
      if (outOfRange) {
        dateFyWarn.textContent = `⚠️ ${fy}年度ブックの期間（${startIso}〜${endIso}）外の日付です`;
        dateFyWarn.classList.remove('hidden');
        dateIn?.classList.add('border-amber-400');
      } else {
        dateFyWarn.classList.add('hidden');
        dateIn?.classList.remove('border-amber-400');
      }
    };
    dateIn?.addEventListener('change', syncTxDateFyWarn);
    syncTxDateFyWarn();
    const catSel = root.querySelector('#acc-tx-cat');
    const statusSel = root.querySelector('#acc-tx-status');
    const kindSel = root.querySelector('#acc-tx-kind');
    const vnoIn = root.querySelector('#acc-tx-vno');
    const pmSel = root.querySelector('#acc-tx-pm');
    const reimbWrap = root.querySelector('#acc-tx-reimb-wrap');
    const reimbSel = root.querySelector('#acc-tx-reimb');

    let autoVoucherTouched = isEdit;
    let autoVoucherValue = !isEdit ? initVoucher : '';
    vnoIn?.addEventListener('input', () => {
      autoVoucherTouched = true;
    });
    const syncVoucherAuto = () => {
      if (isEdit || autoVoucherTouched || !vnoIn) return;
      const isNormalConfirmed = (!statusSel || statusSel.value === 'confirmed') && (!kindSel || kindSel.value === 'normal');
      vnoIn.value = isNormalConfirmed ? autoVoucherValue : '';
    };

    bookSel?.addEventListener('change', () => {
      activeBook = selectableBooks.find(b => b.id === bookSel.value) || book;
      const prevCatName = catSel?.selectedOptions?.[0]?.textContent || '';
      if (catSel) catSel.innerHTML = renderCatOptions(typeSel?.value || 'expense', '', prevCatName);
      autoVoucherValue = suggestNextAccountingVoucherNo(activeBook, getTransactionsForBook(activeBook.id));
      if (!autoVoucherTouched && vnoIn) {
        const isNormalConfirmed = (!statusSel || statusSel.value === 'confirmed') && (!kindSel || kindSel.value === 'normal');
        vnoIn.value = isNormalConfirmed ? autoVoucherValue : '';
      }
      syncTxDateFyWarn();
    });

    root.querySelector('#acc-tx-manage-cats')?.addEventListener('click', () => {
      openAccountingCategoriesModal(activeBook);
    });

    const syncReimbVisibility = () => {
      if (!pmSel || !reimbWrap) return;
      const isNormalExpense = (!kindSel || kindSel.value === 'normal') && (!typeSel || typeSel.value === 'expense');
      const isAdv = pmSel.value === 'advisor_advance' && isNormalExpense;
      reimbWrap.classList.toggle('hidden', !isAdv);
      if (isAdv && reimbSel && reimbSel.value !== 'settled') reimbSel.value = 'pending';
    };
    const syncTypeByKind = (resetCat = false) => {
      if (!kindSel || !typeSel) return;
      const k = kindSel.value;
      const expectedType = k === 'advance_in' ? 'income' : (k === 'advance_repay' ? 'expense' : null);
      typeSel.disabled = Boolean(expectedType);
      if (expectedType && typeSel.value !== expectedType) {
        typeSel.value = expectedType;
        if (catSel) catSel.innerHTML = renderCatOptions(expectedType, '');
      } else if (resetCat && expectedType && catSel) {
        catSel.innerHTML = renderCatOptions(expectedType, catSel.value || '');
      }
      syncReimbVisibility();
      syncVoucherAuto();
    };
    typeSel?.addEventListener('change', () => {
      if (catSel) catSel.innerHTML = renderCatOptions(typeSel.value, '');
      syncReimbVisibility();
    });
    statusSel?.addEventListener('change', syncVoucherAuto);
    kindSel?.addEventListener('change', () => syncTypeByKind(true));
    syncTypeByKind(false);
    pmSel?.addEventListener('change', syncReimbVisibility);

    root.querySelector('#acc-tx-del-btn')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
      const isDriveRec = Boolean(existingTx?.receipt_path && typeof parseAccountingReceiptRef === 'function' && parseAccountingReceiptRef(existingTx.receipt_path).isDrive);
      const ok = await openConfirmDialog({
        title: '明細を削除しますか？',
        message: isDriveRec
          ? '明細を削除します（Googleドライブ上の領収書原本は監査証跡保護のため残ります）。'
          : 'この会計明細を削除します。証憑も合わせて削除されます。',
        confirmLabel: '削除する',
        tone: 'danger',
        stackButtons: true
      });
      if (!ok) return;
      try {
        const delRes = await sb.from('accounting_transactions').delete().eq('id', existingTx.id).select('id');
        assertAffectedRows(delRes, 1, '明細が見つからないか、削除権限がありません');
        if (existingTx.receipt_path) await deleteAccountingReceiptFile(existingTx.receipt_path);
        removeLocalAccountingTx(existingTx.id);
        if (typeof syncAdvisorAutoWorkflowTask === 'function') {
          const fyDel = Number(book.fiscal_year) || getDefaultAccountingFiscalYear();
          const catMapDel = new Map(getCategoriesForBook(book.id).map(c => [String(c.id), String(c.name || '')]));
          const wasLecPlanned = isLecturerHonorariumPlannedTx(existingTx, book, catMapDel);
          await Promise.all([
            syncAdvisorAutoWorkflowTask({ kind: 'accounting', fiscalYear: fyDel, itemKey: `acc_voucher:${book.id}:${existingTx.id}`, removeIfOpen: true }),
            syncAdvisorAutoWorkflowTask({ kind: 'accounting', fiscalYear: fyDel, itemKey: `acc_planned:${book.id}:${existingTx.id}`, removeIfOpen: true }),
            syncAdvisorAutoWorkflowTask({ kind: 'accounting', fiscalYear: fyDel, itemKey: `acc_reimb:${book.id}:${existingTx.id}`, removeIfOpen: true })
          ]).catch(() => {});
          if (wasLecPlanned) {
            await autoSyncAdvisorOpsTasksIfNeeded({ fiscalYear: fyDel, force: true, source: 'tx_delete' }).catch(() => {});
          }
        }
        showToast('明細を削除しました', 'success');
        closeModal(true);
        if (ui.tab === 'accounting') renderView();
      } catch (err) {
        showToast(`削除失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
      }
    }));

    root.querySelector('#acc-tx-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const saveBtn = root.querySelector('#acc-tx-save-btn');
      const catId = catSel?.value || '';
      if (!catId) { showToast('科目を選択してください', 'warn'); return; }
      if (saveBtn?.disabled) return;
      if (saveBtn) saveBtn.disabled = true;

      let uploadedNewPath = null;
      try {
        const oldReceiptPath = existingTx?.receipt_path || null;
        let receipt_path = oldReceiptPath;
        const delFile = Boolean(root.querySelector('#acc-tx-del-file')?.checked);
        const fileIn = root.querySelector('#acc-tx-file');
        const pickedFile = fileIn?.files?.[0] || null;
        let shouldDeleteOldAfterDb = false;

        if (pickedFile) {
          uploadedNewPath = await uploadAccountingReceipt(activeBook.id, pickedFile, activeBook.fiscal_year);
          receipt_path = uploadedNewPath;
          if (oldReceiptPath) shouldDeleteOldAfterDb = true;
        } else if (delFile && oldReceiptPath) {
          receipt_path = null;
          shouldDeleteOldAfterDb = true;
        }

        const status = root.querySelector('#acc-tx-status')?.value || 'confirmed';
        const entry_kind = root.querySelector('#acc-tx-kind')?.value || 'normal';
        const normalizedType = entry_kind === 'advance_in'
          ? 'income'
          : (entry_kind === 'advance_repay' ? 'expense' : typeSel.value);

        const pm = pmSel.value || 'cash';
        const isNormalExpenseAdv = pm === 'advisor_advance' && entry_kind === 'normal' && normalizedType === 'expense';
        const reimbStatus = isNormalExpenseAdv ? (reimbSel?.value || 'pending') : 'none';
        const todayIso = typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
        const reimbursed_at = reimbStatus === 'settled' ? (existingTx?.reimbursed_at || todayIso) : null;

        const payload = {
          book_id: activeBook.id,
          category_id: catId,
          transaction_date: root.querySelector('#acc-tx-date').value,
          voucher_no: String(root.querySelector('#acc-tx-vno')?.value || '').trim() || null,
          type: normalizedType,
          status,
          entry_kind,
          amount: Math.max(0, parseInt(root.querySelector('#acc-tx-amt').value || '0', 10) || 0),
          summary: String(root.querySelector('#acc-tx-sum').value || '').trim(),
          counterparty: String(root.querySelector('#acc-tx-cp')?.value || '').trim() || null,
          payment_method: pm,
          reimbursement_status: reimbStatus,
          reimbursed_at,
          receipt_path,
          memo: String(root.querySelector('#acc-tx-memo')?.value || '').trim() || null
        };

        let savedTx = null;
        if (isEdit) {
          const { data, error } = await sb.from('accounting_transactions').update(payload).eq('id', existingTx.id).select().single();
          if (error) throw error;
          savedTx = data;
          showToast('明細を更新しました', 'success');
        } else {
          const { data, error } = await sb.from('accounting_transactions').insert(payload).select().single();
          if (error) throw error;
          savedTx = data;
          showToast('明細を登録しました', 'success');
        }
        // 旧領収書の削除はDB更新成功後に行う（DB失敗時の永久消失防止）
        if (shouldDeleteOldAfterDb && oldReceiptPath) {
          try { await deleteAccountingReceiptFile(oldReceiptPath); } catch (_) {}
        }
        if (savedTx) upsertLocalAccountingTx(savedTx);
        if (!ACC_STATE.allBooksView) ACC_STATE.selectedBookId = activeBook.id;
        if (savedTx && typeof syncAdvisorAutoWorkflowTask === 'function') {
          const movedBook = isEdit && String(existingTx?.book_id || '') !== String(activeBook.id);
          const oldFyTx = Number(book.fiscal_year) || getDefaultAccountingFiscalYear();
          const fyTx = Number(activeBook.fiscal_year) || getDefaultAccountingFiscalYear();
          const txAmtLabel = fmtYen(savedTx.amount || 0);
          const catMapTx = new Map(getCategoriesForBook(activeBook.id).map(c => [String(c.id), String(c.name || '')]));
          const oldCatMapTx = movedBook ? new Map(getCategoriesForBook(book.id).map(c => [String(c.id), String(c.name || '')])) : catMapTx;
          const isSavedLecPlanned = isLecturerHonorariumPlannedTx(savedTx, activeBook, catMapTx);
          const wasLecPlanned = isEdit && isLecturerHonorariumPlannedTx(existingTx, book, oldCatMapTx);
          const jobs = [];
          if (movedBook) {
            jobs.push(
              syncAdvisorAutoWorkflowTask({ kind: 'accounting', fiscalYear: oldFyTx, itemKey: `acc_voucher:${book.id}:${existingTx.id}`, removeIfOpen: true }),
              syncAdvisorAutoWorkflowTask({ kind: 'accounting', fiscalYear: oldFyTx, itemKey: `acc_planned:${book.id}:${existingTx.id}`, removeIfOpen: true }),
              syncAdvisorAutoWorkflowTask({ kind: 'accounting', fiscalYear: oldFyTx, itemKey: `acc_reimb:${book.id}:${existingTx.id}`, removeIfOpen: true })
            );
          }
          if ((!isEdit || movedBook) && savedTx.status === 'planned' && !isSavedLecPlanned) {
            jobs.push(syncAdvisorAutoWorkflowTask({
              kind: 'accounting',
              fiscalYear: fyTx,
              itemKey: `acc_planned:${activeBook.id}:${savedTx.id}`,
              title: `[支払予定] ${activeBook.name}：${savedTx.summary}（${txAmtLabel}円）確定`,
              description: `会計ブック：${activeBook.name}\n日付：${savedTx.transaction_date}${savedTx.counterparty ? `\n相手先：${savedTx.counterparty}` : ''}`,
              dueDate: savedTx.transaction_date || '',
              phase: 'planned',
              phaseLabel: '⏳ 支払・入金予定の確定'
            }));
          }
          if ((!isEdit || movedBook) && savedTx.status !== 'planned' && savedTx.entry_kind === 'normal' && savedTx.type === 'expense' && savedTx.payment_method === 'advisor_advance' && savedTx.reimbursement_status === 'pending') {
            jobs.push(syncAdvisorAutoWorkflowTask({
              kind: 'accounting',
              fiscalYear: fyTx,
              itemKey: `acc_reimb:${activeBook.id}:${savedTx.id}`,
              title: `[立替精算] ${activeBook.name}：${savedTx.summary}（${txAmtLabel}円）精算`,
              description: `会計ブック：${activeBook.name}\n日付：${savedTx.transaction_date}${savedTx.counterparty ? `\n相手先：${savedTx.counterparty}` : ''}`,
              dueDate: savedTx.transaction_date || '',
              phase: 'reimb',
              phaseLabel: '💳 顧問立替の精算'
            }));
          }
          if (isEdit && !movedBook && existingTx?.status === 'planned' && savedTx.status === 'confirmed' && !wasLecPlanned) {
            jobs.push(syncAdvisorAutoWorkflowTask({
              kind: 'accounting',
              fiscalYear: fyTx,
              itemKey: `acc_planned:${activeBook.id}:${savedTx.id}`,
              complete: true,
              noteAppend: `✓ ${todayIso} 確定済へ変更`
            }));
          }
          if (isEdit && !movedBook && existingTx?.reimbursement_status === 'pending' && savedTx.reimbursement_status === 'settled') {
            jobs.push(syncAdvisorAutoWorkflowTask({
              kind: 'accounting',
              fiscalYear: fyTx,
              itemKey: `acc_reimb:${activeBook.id}:${savedTx.id}`,
              complete: true,
              noteAppend: `✓ ${todayIso} 精算済へ変更`
            }));
          }
          if (isSavedLecPlanned || wasLecPlanned || (isEdit && (existingTx?.status === 'planned' || savedTx.status === 'planned'))) {
            jobs.push(autoSyncAdvisorOpsTasksIfNeeded({ fiscalYear: fyTx, force: true, source: 'tx_save' }));
          }
          if (jobs.length) await Promise.all(jobs).catch(() => {});
        }
        closeModal(true);
        if (ui.tab === 'accounting') renderView();
      } catch (err) {
        if (uploadedNewPath) {
          try { await deleteAccountingReceiptFile(uploadedNewPath); } catch (_) {}
        }
        showToast(`保存失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
      } finally {
        if (saveBtn?.isConnected) saveBtn.disabled = false;
      }
    });
  }, { fixedLayout: true });
}

function openAccountingProposalModal(fiscalYear) {
  if (!ensureAdvisorAccessForAccounting()) return;
  const fy = Number(fiscalYear) || Number(ACC_STATE.selectedYear) || getDefaultAccountingFiscalYear();
  const walletOptions = buildAccountingProposalWalletOptions(ACC_STATE.books, ACC_STATE.categories, ACC_STATE.transactions, fy);
  if (!walletOptions.length) {
    showToast('まずこの年度の会計ブックを作成してください', 'warn');
    openAccountingBookModal(null);
    return;
  }

  const todayIso = typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const initialBookId = walletOptions.some(o => o.book.id === ACC_STATE.selectedBookId)
    ? ACC_STATE.selectedBookId
    : walletOptions[0].book.id;

  const renderStyleOptions = (txType, cur = 'normal', needsVoucher = true) => {
    const opts = txType === 'income'
      ? [
          { value: 'normal', label: '現金入金' },
          { value: 'bank', label: '口座入金' }
        ]
      : [
          { value: 'normal', label: '通常支出（領収書・請求書）' },
          { value: 'advance_request', label: needsVoucher ? '前渡・支払予定（8号-2想定）' : '支払予定（後日確定）' },
          { value: 'advisor_advance', label: needsVoucher ? '顧問立替（8号想定）' : '顧問立替（後日精算）' },
          { value: 'bank', label: '口座振込' }
        ];
    const hasCur = opts.some(o => o.value === cur);
    const chosen = hasCur ? cur : 'normal';
    return opts.map(o => `<option value="${o.value}" ${o.value === chosen ? 'selected' : ''}>${esc(o.label)}</option>`).join('');
  };
  const initialWallet = walletOptions.find(o => o.book.id === initialBookId) || walletOptions[0];

  openModal(`
    <form id="acc-prop-form" class="flex flex-col min-h-0 flex-1 overflow-hidden">
      <div class="shrink-0 flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
        <div>
          <h2 class="text-sm font-extrabold text-slate-900">🧾 会計起案・処理（${esc(fy)}年度）</h2>
          <p class="text-[11px] text-slate-500">①内容入力 → ②財源選択 → ③自動記帳＆必要書式へ連携</p>
        </div>
        <button type="button" data-close-modal="1" class="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
      </div>

      <div class="modal-fixed-body py-3 space-y-4 pr-0.5">
        <section class="space-y-2.5">
          <div class="text-xs font-extrabold text-indigo-800">① 何をするか（会計起案）</div>
          <div class="grid grid-cols-2 gap-2">
            <div class="min-w-0">
              <label class="block text-[11px] font-bold text-slate-600 mb-0.5">区分</label>
              <select id="acc-prop-type" class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
                <option value="expense" selected>支出</option>
                <option value="income">収入</option>
              </select>
            </div>
            <div class="min-w-0">
              <label class="block text-[11px] font-bold text-slate-600 mb-0.5">日付 *</label>
              <input id="acc-prop-date" type="date" required value="${esc(todayIso)}"
                class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            </div>
          </div>
          <div>
            <label class="block text-[11px] font-bold text-slate-600 mb-0.5">件名・用途 *</label>
            <input id="acc-prop-sum" type="text" required maxlength="120" placeholder="例：〇〇大会 参加登録料 / 譜面台購入"
              class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div class="min-w-0">
              <label class="block text-[11px] font-bold text-slate-600 mb-0.5">金額（円） *</label>
              <input id="acc-prop-amt" type="number" required min="1" step="1" placeholder="例：10000"
                class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            </div>
            <div class="min-w-0">
              <label class="block text-[11px] font-bold text-slate-600 mb-0.5">相手先・支払先</label>
              <input id="acc-prop-cp" type="text" maxlength="80" placeholder="例：〇〇連盟 / 楽器店"
                class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            </div>
          </div>
          <div>
            <label class="block text-[11px] font-bold text-slate-600 mb-0.5">処理方法</label>
            <select id="acc-prop-style" class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
              ${renderStyleOptions('expense', 'normal', Boolean(initialWallet?.needsVoucher))}
            </select>
          </div>
          <div>
            <label class="block text-[11px] font-bold text-slate-600 mb-0.5">メモ・積算根拠（任意）</label>
            <textarea id="acc-prop-memo" rows="2" placeholder="例：内訳・備考・決裁メモなど"
              class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs"></textarea>
          </div>
        </section>

        <section class="space-y-2">
          <div class="text-xs font-extrabold text-indigo-800">② どの会計から出すか（残高・予算残を確認）</div>
          <div id="acc-prop-wallets" class="space-y-1.5">
            ${walletOptions.map(opt => {
              const checked = opt.book.id === initialBookId;
              const badgeCls = opt.needsVoucher
                ? 'bg-indigo-100 text-indigo-800'
                : 'bg-emerald-100 text-emerald-800';
              const badgeTxt = opt.needsVoucher ? '🧾 要・生徒会伝票' : '📒 記帳のみ';
              return `
                <label class="acc-prop-wallet flex items-start gap-2.5 p-2.5 rounded-2xl border cursor-pointer transition ${checked ? 'bg-indigo-50 border-indigo-400' : 'bg-white border-slate-200 hover:bg-slate-50'}">
                  <input type="radio" name="acc-prop-book" value="${esc(opt.book.id)}" ${checked ? 'checked' : ''} class="mt-1 accent-indigo-600 shrink-0">
                  <div class="min-w-0 flex-1 space-y-0.5">
                    <div class="flex flex-wrap items-center justify-between gap-1.5">
                      <span class="text-xs font-extrabold text-slate-900 truncate">${esc(opt.book.name)}</span>
                      <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold shrink-0 ${badgeCls}">${badgeTxt}</span>
                    </div>
                    <div class="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-bold text-slate-600 tabular-nums">
                      <span>現在残高 ${fmtYen(opt.balance)}円</span>
                      ${opt.plannedExpense > 0 ? `<span class="text-amber-700">予定後 ${fmtYen(opt.projectedBalance)}円</span>` : ''}
                      ${opt.expenseBudgetTotal !== null ? `<span class="${opt.expenseRemaining < 0 ? 'text-rose-700' : 'text-emerald-700'}">予算残 ${fmtYen(opt.expenseRemaining)}円</span>` : ''}
                    </div>
                  </div>
                </label>
              `;
            }).join('')}
          </div>
          <div>
            <label class="block text-[11px] font-bold text-slate-600 mb-0.5">科目 *</label>
            <select id="acc-prop-cat" required class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold"></select>
          </div>
        </section>

        <section class="space-y-1.5">
          <div class="text-xs font-extrabold text-indigo-800">③ 作成される処理・書式プレビュー</div>
          <div id="acc-prop-plan" class="p-3 rounded-2xl border text-xs space-y-2"></div>
          <label class="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-bold text-slate-700 cursor-pointer">
            <input id="acc-prop-auto-task" type="checkbox" checked class="accent-indigo-600 shrink-0">
            <span>🔒 要処理（伝票・支払予定・立替精算）があれば顧問のみ事務タスクへ自動登録</span>
          </label>
        </section>
      </div>

      <div class="shrink-0 flex items-center justify-end gap-2 pt-2.5 border-t border-slate-200 bg-white">
        <button type="button" data-close-modal="1" class="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-extrabold">キャンセル</button>
        <button type="submit" id="acc-prop-save-btn" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">記帳して次へ</button>
      </div>
    </form>
  `, root => {
    const typeSel = root.querySelector('#acc-prop-type');
    const styleSel = root.querySelector('#acc-prop-style');
    const catSel = root.querySelector('#acc-prop-cat');
    const planEl = root.querySelector('#acc-prop-plan');
    const saveBtn = root.querySelector('#acc-prop-save-btn');
    let selectedVoucherTypeOverride = '';

    const getSelectedWallet = () => {
      const id = root.querySelector('input[name="acc-prop-book"]:checked')?.value || '';
      return walletOptions.find(o => o.book.id === id) || walletOptions[0];
    };

    const syncWalletHighlight = () => {
      const activeId = getSelectedWallet()?.book.id || '';
      root.querySelectorAll('.acc-prop-wallet').forEach(lbl => {
        const isOn = lbl.querySelector('input[name="acc-prop-book"]')?.value === activeId;
        lbl.classList.toggle('bg-indigo-50', isOn);
        lbl.classList.toggle('border-indigo-400', isOn);
        lbl.classList.toggle('bg-white', !isOn);
        lbl.classList.toggle('border-slate-200', !isOn);
      });
    };

    const refreshCategories = () => {
      const wallet = getSelectedWallet();
      const txType = typeSel?.value || 'expense';
      const list = wallet
        ? getCategoriesForBook(wallet.book.id).filter(c => !c.is_archived && c.type === txType)
        : [];
      const prev = catSel?.value || '';
      if (!catSel) return;
      if (!list.length) {
        catSel.innerHTML = '<option value="">（該当区分の科目がありません）</option>';
        return;
      }
      catSel.innerHTML = list.map(c => {
        const selected = list.some(x => x.id === prev) ? c.id === prev : false;
        return `<option value="${esc(c.id)}" ${selected ? 'selected' : ''}>${esc(c.name)}</option>`;
      }).join('');
    };

    const refreshPlan = () => {
      const wallet = getSelectedWallet();
      if (!wallet || !planEl) return;
      const txType = typeSel?.value || 'expense';
      const paymentStyle = styleSel?.value || 'normal';
      const catName = catSel?.selectedOptions?.[0]?.textContent || '';
      const action = resolveAccountingProposalAction({
        book: wallet.book,
        txType,
        paymentStyle,
        categoryName: catName
      });
      const chosenVtype = action.needsVoucher ? (selectedVoucherTypeOverride || action.voucherType) : '';

      if (action.needsVoucher) {
        planEl.className = 'p-3 rounded-2xl border border-indigo-200 bg-indigo-50 text-indigo-950 text-xs space-y-2';
        planEl.innerHTML = `
          <div class="font-extrabold">🧾 「${esc(wallet.book.name)}」へ記帳し、生徒会伝票を作成します</div>
          <div class="text-[11px] text-indigo-800">推奨様式：<strong>${esc(action.voucherLabel)}</strong>（記帳ステータス：${action.status === 'planned' ? '支払・入金予定' : '確定済'}）</div>
          <div>
            <label class="block text-[11px] font-bold text-indigo-900 mb-0.5">作成する伝票様式（任意変更可）</label>
            <select id="acc-prop-vtype" class="w-full min-w-0 px-2.5 py-1.5 rounded-xl bg-white border border-indigo-200 text-xs font-bold text-slate-800">
              <option value="voucher_7" ${chosenVtype === 'voucher_7' ? 'selected' : ''}>支出7号（伺票＋決定票）</option>
              <option value="voucher_8" ${chosenVtype === 'voucher_8' ? 'selected' : ''}>支出8号（立替事前承認）</option>
              <option value="voucher_8_2" ${chosenVtype === 'voucher_8_2' ? 'selected' : ''}>支出8号-2（前渡・精算）</option>
              <option value="voucher_5" ${chosenVtype === 'voucher_5' ? 'selected' : ''}>収入5号（収入金調書）</option>
            </select>
          </div>
        `;
        planEl.querySelector('#acc-prop-vtype')?.addEventListener('change', e => {
          selectedVoucherTypeOverride = e.target.value || '';
        });
        if (saveBtn) saveBtn.textContent = '記帳して伝票作成へ';
      } else {
        const showLecturerChk = /謝礼/.test(catName);
        planEl.className = 'p-3 rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-950 text-xs space-y-2';
        planEl.innerHTML = `
          <div class="font-extrabold">📒 生徒会伝票は不要です</div>
          <div class="text-[11px] text-emerald-800">選択した「${esc(wallet.book.name)}」の出納帳へ記帳して完了します（ステータス：${action.status === 'planned' ? '支払・入金予定' : '確定済'}）。</div>
          ${showLecturerChk ? `
            <label class="flex items-center gap-2 text-[11px] font-bold text-emerald-900 pt-1">
              <input id="acc-prop-open-lecturer" type="checkbox" class="accent-emerald-600">
              <span>記帳後に講師謝礼領収書画面へ進む</span>
            </label>
          ` : ''}
        `;
        if (saveBtn) saveBtn.textContent = '記帳して完了';
      }
    };

    typeSel?.addEventListener('change', () => {
      const wallet = getSelectedWallet();
      if (styleSel) styleSel.innerHTML = renderStyleOptions(typeSel.value, 'normal', Boolean(wallet?.needsVoucher));
      selectedVoucherTypeOverride = '';
      refreshCategories();
      refreshPlan();
    });
    styleSel?.addEventListener('change', () => {
      selectedVoucherTypeOverride = '';
      refreshPlan();
    });
    catSel?.addEventListener('change', () => {
      selectedVoucherTypeOverride = '';
      refreshPlan();
    });
    root.querySelectorAll('input[name="acc-prop-book"]').forEach(r => {
      r.addEventListener('change', () => {
        const wallet = getSelectedWallet();
        if (styleSel) styleSel.innerHTML = renderStyleOptions(typeSel?.value || 'expense', styleSel.value || 'normal', Boolean(wallet?.needsVoucher));
        selectedVoucherTypeOverride = '';
        syncWalletHighlight();
        refreshCategories();
        refreshPlan();
      });
    });

    refreshCategories();
    refreshPlan();

    root.querySelector('#acc-prop-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      if (saveBtn?.disabled) return;
      const wallet = getSelectedWallet();
      if (!wallet) return;
      const catId = catSel?.value || '';
      if (!catId) {
        showToast('科目を選択してください（該当区分の科目が無い場合は先にブックへ科目を追加してください）', 'warn');
        return;
      }
      const amount = Math.max(0, parseInt(root.querySelector('#acc-prop-amt')?.value || '0', 10) || 0);
      if (amount <= 0) {
        showToast('金額は1円以上で入力してください', 'warn');
        return;
      }
      const txType = typeSel?.value || 'expense';
      const paymentStyle = styleSel?.value || 'normal';
      const catName = catSel?.selectedOptions?.[0]?.textContent || '';
      const action = resolveAccountingProposalAction({
        book: wallet.book,
        txType,
        paymentStyle,
        categoryName: catName
      });
      const chosenVoucherType = action.needsVoucher
        ? (root.querySelector('#acc-prop-vtype')?.value || selectedVoucherTypeOverride || action.voucherType)
        : '';
      const openLecturerAfter = !action.needsVoucher && Boolean(root.querySelector('#acc-prop-open-lecturer')?.checked);
      const autoTaskEnabled = Boolean(root.querySelector('#acc-prop-auto-task')?.checked);
      const selectedBook = wallet.book;
      const summary = String(root.querySelector('#acc-prop-sum')?.value || '').trim();
      const counterparty = String(root.querySelector('#acc-prop-cp')?.value || '').trim() || null;
      const txDate = root.querySelector('#acc-prop-date')?.value || todayIso;
      const memo = String(root.querySelector('#acc-prop-memo')?.value || '').trim() || null;
      const budgetRemainingAfter = wallet.expenseBudgetTotal !== null
        ? String(Math.round(wallet.expenseRemaining - (txType === 'expense' ? amount : 0)))
        : '';
      const voucherNo = action.status === 'confirmed'
        ? suggestNextAccountingVoucherNo(selectedBook, getTransactionsForBook(selectedBook.id))
        : null;

      const payload = {
        book_id: selectedBook.id,
        category_id: catId,
        transaction_date: txDate,
        voucher_no: voucherNo,
        type: txType,
        status: action.status,
        entry_kind: 'normal',
        amount,
        summary,
        counterparty,
        payment_method: action.payment_method,
        reimbursement_status: action.reimbursement_status,
        reimbursed_at: null,
        receipt_path: null,
        memo
      };

      if (saveBtn) saveBtn.disabled = true;
      try {
        const { data: savedTx, error } = await sb.from('accounting_transactions').insert(payload).select().single();
        if (error) throw error;
        if (savedTx) upsertLocalAccountingTx(savedTx);
        if (autoTaskEnabled && savedTx && typeof syncAdvisorAutoWorkflowTask === 'function') {
          const fyTask = Number(selectedBook.fiscal_year) || fy;
          const vLabel = ACCOUNTING_VOUCHER_LABELS[chosenVoucherType || action.voucherType] || action.voucherLabel || '伝票';
          const propCatMap = new Map([[String(catId), String(catName || '')]]);
          const isPropLecPlanned = isLecturerHonorariumPlannedTx(savedTx, selectedBook, propCatMap);
          const taskJobs = [];
          if (action.needsVoucher) {
            taskJobs.push(syncAdvisorAutoWorkflowTask({
              kind: 'accounting',
              fiscalYear: fyTask,
              itemKey: `acc_voucher:${selectedBook.id}:${savedTx.id}`,
              title: `[生徒会伝票] ${selectedBook.name}：${summary}（${fmtYen(amount)}円・${vLabel}）`,
              description: `会計ブック：${selectedBook.name}\n日付：${txDate}${counterparty ? `\n相手先：${counterparty}` : ''}${memo ? `\nメモ：${memo}` : ''}`,
              dueDate: txDate,
              phase: 'voucher',
              phaseLabel: '🧾 生徒会伝票 作成・提出'
            }));
          }
          if (action.status === 'planned') {
            if (isPropLecPlanned) {
              taskJobs.push(autoSyncAdvisorOpsTasksIfNeeded({ fiscalYear: fyTask, force: true, source: 'proposal_save' }));
            } else {
              taskJobs.push(syncAdvisorAutoWorkflowTask({
                kind: 'accounting',
                fiscalYear: fyTask,
                itemKey: `acc_planned:${selectedBook.id}:${savedTx.id}`,
                title: `[支払予定] ${selectedBook.name}：${summary}（${fmtYen(amount)}円）確定`,
                description: `会計ブック：${selectedBook.name}\n日付：${txDate}${counterparty ? `\n相手先：${counterparty}` : ''}`,
                dueDate: txDate,
                phase: 'planned',
                phaseLabel: '⏳ 支払・入金予定の確定'
              }));
            }
          }
          if (action.payment_method === 'advisor_advance' && action.reimbursement_status === 'pending') {
            taskJobs.push(syncAdvisorAutoWorkflowTask({
              kind: 'accounting',
              fiscalYear: fyTask,
              itemKey: `acc_reimb:${selectedBook.id}:${savedTx.id}`,
              title: `[立替精算] ${selectedBook.name}：${summary}（${fmtYen(amount)}円）精算`,
              description: `会計ブック：${selectedBook.name}\n日付：${txDate}${counterparty ? `\n相手先：${counterparty}` : ''}`,
              dueDate: txDate,
              phase: 'reimb',
              phaseLabel: '💳 顧問立替の精算'
            }));
          }
          if (taskJobs.length) await Promise.all(taskJobs).catch(() => {});
        }
        ACC_STATE.selectedBookId = selectedBook.id;
        ACC_STATE.filterMonth = 'all';
        ACC_STATE.filterCategoryId = 'all';
        ACC_STATE.filterPayment = 'all';
        ACC_STATE.filterKeyword = '';

        if (action.needsVoucher) {
          if (typeof window !== 'undefined' && savedTx) {
            window.__ACC_VOUCHER_PREFILL__ = {
              txId: savedTx.id,
              bookId: selectedBook.id,
              fiscalYear: Number(selectedBook.fiscal_year) || fy,
              voucherType: chosenVoucherType || action.voucherType,
              budgetRemaining: budgetRemainingAfter
            };
          }
          ACC_STATE.subTab = 'vouchers';
          closeModal(true);
          renderView();
          showToast('出納帳へ記帳し、生徒会伝票作成画面を開きました', 'success');
        } else if (openLecturerAfter && savedTx) {
          window.__ADV_DOC_PREFILL__ = {
            subTab: 'lecturer',
            fiscalYear: Number(selectedBook.fiscal_year) || fy,
            bookId: selectedBook.id,
            linkedTxId: savedTx.id,
            status: String(savedTx.status || 'confirmed'),
            amount: savedTx.amount,
            summary: savedTx.summary,
            counterparty: savedTx.counterparty || '',
            date: savedTx.transaction_date || ''
          };
          closeModal(true);
          showToast(`${selectedBook.name}の出納帳へ記帳しました`, 'success');
          if (typeof navigate === 'function') navigate('advisorDocs');
          else { ui.tab = 'advisorDocs'; renderView(); }
        } else {
          ACC_STATE.subTab = 'ledger';
          closeModal(true);
          renderView();
          showToast(`${selectedBook.name}の出納帳へ記帳しました`, 'success');
        }
      } catch (err) {
        showToast(`保存失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
      } finally {
        if (saveBtn?.isConnected) saveBtn.disabled = false;
      }
    });
  }, { fixedLayout: true });
}

// ----------------------------------------------------------------------------
// 5. メイン画面レンダラー ＆ イベントバインド
// ----------------------------------------------------------------------------

function renderAccountingView() {
  if (!ensureAdvisorAccessForAccounting()) {
    return '<div class="p-6 rounded-3xl bg-white border border-slate-200 text-center text-xs text-slate-500">顧問アカウント専用画面です。</div>';
  }

  if (!ACC_STATE.loaded && !ACC_STATE.error) {
    return `
      <div role="status" aria-live="polite" class="p-6 rounded-3xl bg-white border border-slate-200 text-center space-y-2">
        <div class="text-sm font-extrabold text-slate-700"><span class="inline-block w-4 h-4 rounded-full border-2 border-indigo-200 border-t-indigo-600 animate-spin mr-1.5 align-middle"></span>🔒 会計データを読み込んでいます…</div>
        <div class="text-xs text-slate-500">顧問専用RLSで保護された帳簿を取得しています</div>
      </div>
    `;
  }

  if (ACC_STATE.error) {
    return `
      <div class="p-5 rounded-3xl bg-rose-50 border border-rose-200 space-y-2">
        <div class="text-sm font-extrabold text-rose-800">⚠️ 会計データの取得に失敗しました</div>
        <div class="text-xs text-rose-700">${esc(ACC_STATE.error)}</div>
        <div class="text-xs text-slate-600">Supabase SQL Editor で <code>supabase/migrations/20261230040000_add_accounting.sql</code> が適用済みかご確認ください。</div>
        <button type="button" id="acc-retry-btn" class="px-3 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-extrabold">再試行</button>
      </div>
    `;
  }

  const pf = typeof window !== 'undefined' ? window.__ACC_VOUCHER_PREFILL__ : null;
  if (pf) {
    ACC_STATE.subTab = 'vouchers';
    ACC_STATE.allBooksView = false;
    const pfYear = Number(pf.fiscalYear) || 0;
    const hasYearBook = pfYear > 0 && ACC_STATE.books.some(b => Number(b.fiscal_year) === pfYear);
    if (hasYearBook && pfYear !== Number(ACC_STATE.loadedYear)) {
      ACC_STATE.selectedYear = pfYear;
      if (pf.bookId) ACC_STATE.selectedBookId = pf.bookId;
      return `
        <div role="status" aria-live="polite" class="p-6 rounded-3xl bg-white border border-slate-200 text-center space-y-2">
          <div class="text-sm font-extrabold text-slate-700"><span class="inline-block w-4 h-4 rounded-full border-2 border-indigo-200 border-t-indigo-600 animate-spin mr-1.5 align-middle"></span>${pfYear}年度の会計データを読み込んでいます…</div>
          <div class="text-xs text-slate-500">伝票の作成画面を準備しています</div>
        </div>
      `;
    }
    if (pf.bookId && ACC_STATE.books.some(b => b.id === pf.bookId)) {
      ACC_STATE.selectedBookId = pf.bookId;
    }
  }

  const years = getAvailableAccountingYears();
  const curYear = Number(ACC_STATE.selectedYear) || getDefaultAccountingFiscalYear();
  const booksInYear = sortAccountingBooksParentsFirst(ACC_STATE.books.filter(b => Number(b.fiscal_year) === curYear));
  const book = getCurrentAccountingBook();
  const cats = book ? getCategoriesForBook(book.id) : [];
  const txs = book ? getTransactionsForBook(book.id) : [];
  const summary = book ? computeAccountingSummary(book, txs) : null;
  const catMap = new Map(cats.map(c => [String(c.id), c.name]));

  const bookMap = new Map(booksInYear.map(b => [String(b.id), b]));
  const allYearCats = (ACC_STATE.categories || []).filter(c => c && bookMap.has(String(c.book_id)));
  const allCatNameMap = new Map(allYearCats.map(c => [String(c.id), c.name]));
  const yearTxs = (ACC_STATE.transactions || []).filter(t => t && bookMap.has(String(t.book_id)));
  const isAllBooksView = Boolean(ACC_STATE.allBooksView && ACC_STATE.subTab === 'ledger' && booksInYear.length > 0);
  const scopeTxs = isAllBooksView ? yearTxs : txs;
  const getWalletBadgeCls = b => (
    requiresAccountingVoucherDocument(b)
      ? 'bg-indigo-50 text-indigo-800 border border-indigo-200 hover:bg-indigo-100'
      : (b?.book_type === 'parents'
          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
          : 'bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100')
  );

  if (pf && typeof applyAccountingVoucherPrefillIfAny === 'function') {
    applyAccountingVoucherPrefillIfAny(book, cats, txs);
  }

  // 絞り込み
  const months = [...new Set(scopeTxs.map(t => String(t.transaction_date || '').slice(0, 7)).filter(Boolean))].sort();
  const kw = String(ACC_STATE.filterKeyword || '').trim().toLowerCase();
  const filteredTxs = sortAccountingTransactionsChrono(scopeTxs).filter(tx => {
    if (ACC_STATE.filterMonth !== 'all' && String(tx.transaction_date || '').slice(0, 7) !== ACC_STATE.filterMonth) return false;
    if (ACC_STATE.filterCategoryId !== 'all') {
      if (ACC_STATE.filterCategoryId.startsWith('name:')) {
        if ((allCatNameMap.get(String(tx.category_id)) || '') !== ACC_STATE.filterCategoryId.slice(5)) return false;
      } else if (String(tx.category_id) !== ACC_STATE.filterCategoryId) {
        return false;
      }
    }
    if (ACC_STATE.filterPayment === 'pending_advance') {
      if (!(String(tx.status || 'confirmed') !== 'planned' && String(tx.entry_kind || 'normal') === 'normal' && tx.type === 'expense' && tx.payment_method === 'advisor_advance' && tx.reimbursement_status === 'pending')) return false;
    } else if (ACC_STATE.filterPayment === 'planned') {
      if (String(tx.status || 'confirmed') !== 'planned') return false;
    } else if (ACC_STATE.filterPayment === 'advance_transfer') {
      if (String(tx.entry_kind || 'normal') === 'normal') return false;
    } else if (ACC_STATE.filterPayment !== 'all' && tx.payment_method !== ACC_STATE.filterPayment) {
      return false;
    }
    if (kw) {
      const hay = `${tx.summary || ''} ${tx.counterparty || ''} ${tx.voucher_no || ''} ${tx.memo || ''} ${allCatNameMap.get(String(tx.category_id)) || ''} ${bookMap.get(String(tx.book_id))?.name || ''}`.toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });

  // 差額ステータス表示
  let discBadge = '<span class="text-xs text-slate-400">手元現金・通帳残高を入力すると過不足を自動チェックします</span>';
  if (summary && summary.hasActualMemo) {
    if (summary.discrepancy === 0) {
      discBadge = '<span class="px-2.5 py-1 rounded-xl bg-emerald-100 text-emerald-800 text-xs font-extrabold">✅ 過不足 ±0円（完全一致）</span>';
    } else {
      const tone = summary.discrepancy < 0 ? 'bg-rose-100 text-rose-800 border-rose-300' : 'bg-amber-100 text-amber-900 border-amber-300';
      discBadge = `<span class="px-2.5 py-1 rounded-xl border ${tone} text-xs font-extrabold">⚠️ 過不足 ${fmtYen(summary.discrepancy, { signed: true })} 円（記入漏れ・精算忘れを確認）</span>`;
    }
  }

  return `
    <div class="space-y-3">
      <!-- ヘッダー＆年度・ブック切替 -->
      <section class="p-3.5 rounded-3xl bg-gradient-to-br from-navy-900 to-indigo-950 text-white shadow-sm space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <h2 class="text-base font-extrabold">🔒 会計管理（顧問専用）</h2>
            <select id="acc-year-sel" class="px-2.5 py-1 rounded-xl bg-white/15 text-white text-xs font-extrabold border border-white/20">
              ${years.map(y => `<option value="${y}" class="text-slate-900" ${y === curYear ? 'selected' : ''}>${y}年度</option>`).join('')}
            </select>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            <button type="button" id="acc-proposal-btn"
              class="px-3 py-1.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-navy-950 text-xs font-extrabold whitespace-nowrap shadow-sm">
              🧾 会計起案・処理
            </button>
            <button type="button" id="acc-new-book-btn"
              class="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-navy-950 text-xs font-extrabold whitespace-nowrap shadow-sm">
              ＋ 新規会計ブック
            </button>
          </div>
        </div>

        <div class="flex items-center gap-2 flex-wrap">
          ${booksInYear.length === 0
            ? '<div class="text-xs text-indigo-200">この年度の会計ブックがありません。「＋ 新規会計ブック」から作成してください。</div>'
            : `
              <label for="acc-book-sel" class="sr-only">会計ブックを切り替え</label>
              <select id="acc-book-sel" aria-label="会計ブックを切り替え"
                class="flex-1 min-w-0 max-w-md px-3 py-1.5 rounded-xl text-xs font-extrabold border border-white/20 shadow-sm ${isAllBooksView ? 'bg-white/15 text-white' : 'bg-white text-navy-900'}">
                ${booksInYear.map(b => `
                  <option value="${esc(b.id)}" class="text-slate-900" ${!isAllBooksView && b.id === ACC_STATE.selectedBookId ? 'selected' : ''}>
                    ${b.is_closed ? '🔒 ' : ''}${esc(b.name)}
                  </option>
                `).join('')}
                <option value="__all__" class="text-slate-900" ${isAllBooksView ? 'selected' : ''}>
                  📚 全会計一覧 (${yearTxs.length})
                </option>
              </select>
              <button type="button" id="acc-all-books-tab"
                class="px-3 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap transition ${isAllBooksView ? 'bg-amber-400 text-navy-950 shadow-sm' : 'bg-white/15 text-white hover:bg-white/20'}">
                📚 全会計一覧 (${yearTxs.length})
              </button>
            `}
        </div>
      </section>

      ${!book ? `
        <div class="p-6 rounded-3xl bg-white border border-slate-200 text-center space-y-2.5 shadow-sm">
          <p class="text-sm font-extrabold text-slate-800">${curYear}年度の会計ブックはまだありません</p>
          <p class="text-xs text-slate-500">「＋ 新規会計ブック」から部費・定演・学校活動費などの帳簿を作成できます。</p>
          <button type="button" id="acc-empty-new-book-btn" class="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-navy-950 text-xs font-extrabold">＋ 新規会計ブックを作成</button>
        </div>
      ` : `
        ${isAllBooksView ? `
          <!-- 財布（会計ブック）別 残高・帳簿一覧 -->
          <section class="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div class="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 flex-wrap">
              <span class="text-xs font-extrabold text-slate-800">👛 財布（会計ブック）別 残高・帳簿一覧（${curYear}年度）</span>
              <span class="text-[11px] text-slate-500 font-bold">財布を押すとその帳簿・科目予算へ切り替わります</span>
            </div>
            <div class="overflow-x-auto">
              <table class="w-full text-left border-collapse text-xs">
                <thead>
                  <tr class="bg-slate-100 border-b border-slate-200 text-[11px] font-extrabold text-slate-600">
                    <th class="px-2.5 py-2 whitespace-nowrap">財布（会計ブック）</th>
                    <th class="px-2 py-2 whitespace-nowrap">ルート</th>
                    <th class="px-2 py-2 whitespace-nowrap text-right">収入計</th>
                    <th class="px-2 py-2 whitespace-nowrap text-right">支出計</th>
                    <th class="px-2 py-2 whitespace-nowrap text-right">確定残高</th>
                    <th class="px-2 py-2 whitespace-nowrap text-right">予定後見込</th>
                    <th class="px-2.5 py-2 whitespace-nowrap text-right">操作</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  ${booksInYear.map(b => {
                    const bTxs = getTransactionsForBook(b.id);
                    const bSum = computeAccountingSummary(b, bTxs);
                    const isCouncil = requiresAccountingVoucherDocument(b);
                    return `
                      <tr class="hover:bg-indigo-50/40">
                        <td class="px-2.5 py-2 whitespace-nowrap">
                          <button type="button" data-jump-book="${esc(b.id)}" class="acc-jump-book-btn inline-flex items-center px-2 py-0.5 rounded-lg text-[11px] font-extrabold ${getWalletBadgeCls(b)}">
                            ${b.is_closed ? '🔒 ' : ''}${esc(b.name)}
                          </button>
                        </td>
                        <td class="px-2 py-2 whitespace-nowrap text-[11px] font-bold ${isCouncil ? 'text-indigo-700' : 'text-emerald-700'}">${isCouncil ? '生徒会' : '保護者会・部内'}</td>
                        <td class="px-2 py-2 whitespace-nowrap text-right tabular-nums text-emerald-700 font-bold">+${fmtYen(bSum.totalIncome)}</td>
                        <td class="px-2 py-2 whitespace-nowrap text-right tabular-nums text-rose-700 font-bold">-${fmtYen(bSum.totalExpense)}</td>
                        <td class="px-2 py-2 whitespace-nowrap text-right tabular-nums font-extrabold text-slate-900">${fmtYen(bSum.bookBalance)}</td>
                        <td class="px-2 py-2 whitespace-nowrap text-right tabular-nums font-bold ${bSum.projectedBalance < 0 ? 'text-rose-700' : 'text-slate-600'}">${fmtYen(bSum.projectedBalance)}</td>
                        <td class="px-2.5 py-2 whitespace-nowrap text-right">
                          <div class="inline-flex items-center gap-1">
                            <button type="button" data-jump-book="${esc(b.id)}" class="acc-jump-book-btn px-2 py-1 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-[10px] font-extrabold">📒 帳簿を見る</button>
                            <button type="button" data-edit-book="${esc(b.id)}" class="acc-edit-book-row-btn px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold">✏️ 名前・設定</button>
                          </div>
                        </td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          </section>
        ` : `
        <!-- ブック操作バー＆サブタブ -->
        <section class="p-2.5 sm:p-3 rounded-2xl bg-white border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 flex-wrap">
            <button type="button" data-acc-sub="ledger"
              class="acc-sub-btn px-3 py-1.5 rounded-xl text-xs font-extrabold ${ACC_STATE.subTab === 'ledger' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'}">
              📒 出納帳 (${txs.length})
            </button>
            <button type="button" data-acc-sub="budget"
              class="acc-sub-btn px-3 py-1.5 rounded-xl text-xs font-extrabold ${ACC_STATE.subTab === 'budget' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'}">
              📊 科目・予算 (${cats.filter(c => !c.is_archived).length})
            </button>
            <button type="button" data-acc-sub="reports"
              class="acc-sub-btn px-3 py-1.5 rounded-xl text-xs font-extrabold ${ACC_STATE.subTab === 'reports' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'}">
              🖨️ 帳票・CSV
            </button>
            <button type="button" data-acc-sub="vouchers"
              class="acc-sub-btn px-3 py-1.5 rounded-xl text-xs font-extrabold ${ACC_STATE.subTab === 'vouchers' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'}">
              🧾 支出・収入伝票
            </button>
            ${book.is_closed ? '<span class="px-2.5 py-1 rounded-xl bg-slate-800 text-white text-xs font-extrabold">🔒 年度締め済</span>' : ''}
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            <button type="button" id="acc-cats-btn" class="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold">📂 科目ポップアップ</button>
            <button type="button" id="acc-carry-btn" class="px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold">⏭️ 次年度繰越</button>
            <button type="button" id="acc-book-edit-btn" class="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold">✏️ 名前変更・削除・設定</button>
          </div>
        </section>

        <!-- 残高サマリー表＆実残高照合（折りたたみ） -->
        <section class="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div class="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
            <div class="px-3 py-2 flex items-center justify-between sm:block gap-1">
              <div class="text-[11px] text-slate-500 font-bold">前年度繰越</div>
              <div class="text-sm font-extrabold text-slate-800 tabular-nums">${fmtYen(summary.carryover)}<span class="text-[10px] font-bold text-slate-400 ml-0.5">円</span></div>
            </div>
            <div class="px-3 py-2 bg-emerald-50/40 flex items-center justify-between sm:block gap-1">
              <div class="text-[11px] text-emerald-700 font-bold">収入計</div>
              <div class="text-sm font-extrabold text-emerald-800 tabular-nums">+${fmtYen(summary.totalIncome)}<span class="text-[10px] font-bold text-emerald-600 ml-0.5">円</span></div>
            </div>
            <div class="px-3 py-2 bg-rose-50/40 flex items-center justify-between sm:block gap-1">
              <div class="text-[11px] text-rose-700 font-bold">支出計</div>
              <div class="text-sm font-extrabold text-rose-800 tabular-nums">-${fmtYen(summary.totalExpense)}<span class="text-[10px] font-bold text-rose-600 ml-0.5">円</span></div>
            </div>
            <div class="px-3 py-2 bg-indigo-50/60 flex items-center justify-between sm:block gap-1">
              <div class="text-[11px] text-indigo-700 font-bold">確定残高</div>
              <div class="text-base font-extrabold text-indigo-950 tabular-nums">${fmtYen(summary.bookBalance)}<span class="text-[10px] font-bold text-indigo-600 ml-0.5">円</span></div>
            </div>
          </div>

          ${(summary.plannedCount > 0 || summary.advanceNetBalance !== 0) ? `
            <div class="px-3 py-2 border-t border-slate-200 bg-slate-50/60 flex flex-wrap items-center gap-2 text-xs">
              ${summary.plannedCount > 0 ? `
                <button type="button" id="acc-filter-planned-btn" class="px-2.5 py-1 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 font-bold">
                  ⏳ 予定 ${summary.plannedCount}件（収 +${fmtYen(summary.plannedIncome)} / 支 -${fmtYen(summary.plannedExpense)} ／ 見込 ${fmtYen(summary.projectedBalance)}円）
                </button>
              ` : ''}
              ${summary.advanceNetBalance !== 0 ? `
                <button type="button" id="acc-filter-adv-transfer-btn" class="px-2.5 py-1 rounded-xl bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-900 font-bold">
                  🔄 立替補填残 ${fmtYen(summary.advanceNetBalance)}円（補填込 ${fmtYen(summary.bookBalance + summary.advanceNetBalance)}円）
                </button>
              ` : ''}
            </div>
          ` : ''}

          <details class="border-t border-slate-200 bg-slate-50/40">
            <summary class="px-3 py-2 cursor-pointer flex flex-wrap items-center justify-between gap-2 text-xs">
              <div class="flex items-center gap-2 flex-wrap">
                <span class="font-extrabold text-slate-700">💵 実残高チェック（理論値 ${fmtYen(summary.expectedActualTotal)}円）</span>
                ${discBadge}
              </div>
              <div class="flex items-center gap-2">
                ${summary.pendingAdvanceTotal > 0 ? `
                  <button type="button" id="acc-filter-pending-btn"
                    class="px-2 py-0.5 rounded-lg bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-900 text-[11px] font-extrabold">
                    💳 未精算立替 ${summary.pendingAdvanceCount}件（${fmtYen(summary.pendingAdvanceTotal)}円）
                  </button>
                ` : '<span class="text-[11px] text-emerald-700 font-bold">未精算立替なし</span>'}
              </div>
            </summary>
            <div class="px-3 pb-3 pt-1 flex flex-wrap items-end gap-2">
              <div>
                <label class="block text-[11px] text-slate-500 font-bold mb-0.5">手元現金メモ（円）</label>
                <input id="acc-actual-cash" type="number" step="1" value="${book.actual_cash_memo ?? ''}" placeholder="0"
                  class="w-32 px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-right tabular-nums">
              </div>
              <div>
                <label class="block text-[11px] text-slate-500 font-bold mb-0.5">通帳残高メモ（円）</label>
                <input id="acc-actual-bank" type="number" step="1" value="${book.actual_bank_memo ?? ''}" placeholder="0"
                  class="w-32 px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-right tabular-nums">
              </div>
              <button type="button" id="acc-save-actual-btn"
                class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">
                実残高を保存
              </button>
            </div>
          </details>
        </section>
        `}

        ${ACC_STATE.subTab === 'ledger' ? (() => {
          const balMap = new Map();
          for (const bItem of (isAllBooksView ? booksInYear : [book])) {
            const bLedgerRows = buildAccountingLedgerRows(bItem, getCategoriesForBook(bItem.id), getTransactionsForBook(bItem.id));
            for (const lr of bLedgerRows) {
              if (!lr.isCarryover && lr.id) balMap.set(String(lr.id), lr.balance);
            }
          }
          const isFiltered = ACC_STATE.filterMonth !== 'all' || ACC_STATE.filterCategoryId !== 'all' || ACC_STATE.filterPayment !== 'all' || Boolean(kw);
          const canAddAnyTx = isAllBooksView ? booksInYear.some(b => !b.is_closed) : !book.is_closed;
          const uniqueCatNames = isAllBooksView
            ? [...new Set(allYearCats.map(c => String(c.name || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ja'))
            : [];
          let dispIncomeSum = 0;
          let dispExpenseSum = 0;
          for (const tx of filteredTxs) {
            const ek = String(tx.entry_kind || 'normal');
            const amt = Math.max(0, Number(tx.amount) || 0);
            if (ek === 'advance_in' || (ek === 'normal' && tx.type === 'income')) dispIncomeSum += amt;
            else dispExpenseSum += amt;
          }
          const renderPcLedgerRow = (tx, rowIdx) => {
            const rowBook = bookMap.get(String(tx.book_id)) || book;
            const isInc = tx.type === 'income';
            const isPlanned = String(tx.status || 'confirmed') === 'planned';
            const entryKind = String(tx.entry_kind || 'normal');
            const isAdvanceTransfer = entryKind !== 'normal';
            const isIncomeSide = entryKind === 'advance_in' || (entryKind === 'normal' && isInc);
            const isPendingAdv = !isPlanned && !isAdvanceTransfer && !isInc && tx.payment_method === 'advisor_advance' && tx.reimbursement_status === 'pending';
            const catName = entryKind === 'advance_in'
              ? '立替受入'
              : (entryKind === 'advance_repay' ? '立替返済' : (allCatNameMap.get(String(tx.category_id)) || '不明科目'));
            const isLecturerHonorarium = !isInc && !isAdvanceTransfer && /謝礼/.test(catName);
            const rowBal = balMap.get(String(tx.id));
            return `
              <tr class="${isPlanned ? 'bg-amber-50/60' : (isAdvanceTransfer ? 'bg-violet-50/40' : (rowIdx % 2 === 1 ? 'bg-slate-50/40' : 'bg-white'))} hover:bg-indigo-50/40">
                <td class="px-2.5 py-2 align-middle whitespace-nowrap tabular-nums text-slate-600 font-bold">${esc(tx.transaction_date)}</td>
                <td class="px-2 py-2 align-middle whitespace-nowrap">
                  <button type="button" data-jump-book="${esc(rowBook.id)}" class="acc-jump-book-btn inline-flex items-center px-2 py-0.5 rounded-lg text-[11px] font-extrabold ${getWalletBadgeCls(rowBook)}" title="この帳簿を開く">${esc(rowBook.name)}</button>
                </td>
                <td class="px-2 py-2 align-middle whitespace-nowrap">
                  <span class="inline-block px-1.5 py-0.5 rounded text-[10px] font-extrabold ${isAdvanceTransfer ? 'bg-violet-100 text-violet-900' : (isInc ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800')}">${esc(catName)}</span>
                </td>
                <td class="px-2.5 py-2 align-middle min-w-[160px]">
                  <div class="font-bold text-slate-900 break-words">${esc(tx.summary)}${tx.counterparty ? ` <span class="text-[11px] font-normal text-slate-500">(${esc(tx.counterparty)})</span>` : ''}</div>
                  ${(tx.voucher_no || tx.memo) ? `<div class="text-[10px] text-slate-500 truncate max-w-[260px]" title="${esc(tx.memo || tx.voucher_no || '')}">${tx.voucher_no ? `<span class="font-mono mr-1">${esc(tx.voucher_no)}</span>` : ''}${esc(tx.memo || '')}</div>` : ''}
                </td>
                <td class="px-2.5 py-2 align-middle whitespace-nowrap text-right tabular-nums font-extrabold ${isAdvanceTransfer ? 'text-violet-800' : (isIncomeSide ? 'text-emerald-700' : 'text-rose-700')}">${isIncomeSide ? '+' : '-'}${fmtYen(tx.amount)}</td>
                <td class="px-2.5 py-2 align-middle whitespace-nowrap text-right tabular-nums font-bold text-slate-700">${isPlanned ? '<span class="text-amber-700 text-[10px]">予定</span>' : (rowBal != null ? fmtYen(rowBal) : '—')}</td>
                <td class="px-2 py-2 align-middle whitespace-nowrap text-right">
                  <div class="inline-flex items-center gap-1 flex-wrap justify-end">
                    <span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold">${esc(ACCOUNTING_PAYMENT_LABELS[tx.payment_method] || tx.payment_method)}</span>
                    ${isPlanned ? '<span class="px-1.5 py-0.5 rounded bg-amber-200 text-amber-950 text-[10px] font-extrabold">予定</span>' : ''}
                    ${isPendingAdv ? '<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold">未精算</span>' : ''}
                    ${tx.payment_method === 'advisor_advance' && tx.reimbursement_status === 'settled' ? '<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">精算済</span>' : ''}
                    ${isPlanned && !rowBook.is_closed ? `<button type="button" data-acc-confirm="${esc(tx.id)}" class="acc-confirm-btn px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-extrabold">確定</button>` : ''}
                    ${!isAdvanceTransfer && requiresAccountingVoucherDocument(rowBook) ? `<button type="button" data-acc-voucher="${esc(tx.id)}" class="acc-voucher-btn px-2 py-1 rounded bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-[10px] font-bold" title="支出・収入伝票を作成">伝票</button>` : ''}
                    ${isLecturerHonorarium ? `<button type="button" data-acc-lecturer="${esc(tx.id)}" class="acc-lecturer-doc-btn px-2 py-1 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-[10px] font-bold" title="出勤簿兼領収書を作成">領収書</button>` : ''}
                    ${tx.receipt_path ? `<button type="button" data-acc-receipt="${esc(tx.receipt_path)}" class="acc-view-receipt px-2 py-1 rounded bg-slate-100 hover:bg-indigo-50 text-slate-700 text-[10px] font-bold" title="証憑を表示">📎</button>` : ''}
                    ${isPendingAdv && !rowBook.is_closed ? `<button type="button" data-acc-settle="${esc(tx.id)}" class="acc-settle-btn px-2 py-1 rounded bg-amber-500 hover:bg-amber-600 text-white text-[10px] font-extrabold">精算済</button>` : ''}
                    ${!rowBook.is_closed ? `<button type="button" data-acc-edit="${esc(tx.id)}" aria-label="明細を編集" class="acc-edit-tx px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold">✏️</button>` : ''}
                  </div>
                </td>
              </tr>
            `;
          };
          const renderMobileLedgerRow = (tx, rowIdx) => {
            const rowBook = bookMap.get(String(tx.book_id)) || book;
            const isInc = tx.type === 'income';
            const isPlanned = String(tx.status || 'confirmed') === 'planned';
            const entryKind = String(tx.entry_kind || 'normal');
            const isAdvanceTransfer = entryKind !== 'normal';
            const isIncomeSide = entryKind === 'advance_in' || (entryKind === 'normal' && isInc);
            const isPendingAdv = !isPlanned && !isAdvanceTransfer && !isInc && tx.payment_method === 'advisor_advance' && tx.reimbursement_status === 'pending';
            const catName = entryKind === 'advance_in'
              ? '立替受入'
              : (entryKind === 'advance_repay' ? '立替返済' : (allCatNameMap.get(String(tx.category_id)) || '不明科目'));
            const isLecturerHonorarium = !isInc && !isAdvanceTransfer && /謝礼/.test(catName);
            const rowBal = balMap.get(String(tx.id));
            return `
              <tr class="${isPlanned ? 'bg-amber-50/70' : (isAdvanceTransfer ? 'bg-violet-50/40' : (rowIdx % 2 === 1 ? 'bg-slate-50/40' : 'bg-white'))}">
                <td class="w-16 px-2 py-2 align-top tabular-nums text-[11px] font-bold text-slate-500 leading-tight">${esc(String(tx.transaction_date || '').slice(5))}</td>
                <td class="px-1.5 py-2 align-top min-w-0 space-y-1">
                  <div class="flex items-center gap-1 flex-wrap">
                    <button type="button" data-jump-book="${esc(rowBook.id)}" class="acc-jump-book-btn inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-extrabold ${getWalletBadgeCls(rowBook)}">${esc(rowBook.name)}</button>
                    <span class="px-1.5 py-0.5 rounded text-[10px] font-extrabold ${isAdvanceTransfer ? 'bg-violet-100 text-violet-900' : (isInc ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800')}">${esc(catName)}</span>
                    ${isPlanned ? '<span class="px-1 py-0.5 rounded bg-amber-200 text-amber-950 text-[10px] font-extrabold">予定</span>' : ''}
                    ${isPendingAdv ? '<span class="px-1 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold">未精算</span>' : ''}
                  </div>
                  <div class="text-xs font-extrabold text-slate-900 break-words leading-snug">${esc(tx.summary)}${tx.counterparty ? ` <span class="text-[11px] font-normal text-slate-500">(${esc(tx.counterparty)})</span>` : ''}</div>
                  <div class="flex items-center gap-1 flex-wrap pt-0.5">
                    <span class="text-[10px] font-bold text-slate-500 mr-1">${esc(ACCOUNTING_PAYMENT_LABELS[tx.payment_method] || tx.payment_method)}</span>
                    ${isPlanned && !rowBook.is_closed ? `<button type="button" data-acc-confirm="${esc(tx.id)}" class="acc-confirm-btn min-h-[34px] px-2 py-1 rounded bg-emerald-600 text-white text-[10px] font-extrabold">確定</button>` : ''}
                    ${!isAdvanceTransfer && requiresAccountingVoucherDocument(rowBook) ? `<button type="button" data-acc-voucher="${esc(tx.id)}" class="acc-voucher-btn min-h-[34px] px-2 py-1 rounded bg-amber-50 text-amber-900 border border-amber-200 text-[10px] font-bold">伝票</button>` : ''}
                    ${isLecturerHonorarium ? `<button type="button" data-acc-lecturer="${esc(tx.id)}" class="acc-lecturer-doc-btn min-h-[34px] px-2 py-1 rounded bg-indigo-50 text-indigo-800 text-[10px] font-bold">領収書</button>` : ''}
                    ${tx.receipt_path ? `<button type="button" data-acc-receipt="${esc(tx.receipt_path)}" class="acc-view-receipt min-h-[34px] px-2 py-1 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">📎</button>` : ''}
                    ${isPendingAdv && !rowBook.is_closed ? `<button type="button" data-acc-settle="${esc(tx.id)}" class="acc-settle-btn min-h-[34px] px-2 py-1 rounded bg-amber-500 text-white text-[10px] font-extrabold">精算済</button>` : ''}
                    ${!rowBook.is_closed ? `<button type="button" data-acc-edit="${esc(tx.id)}" aria-label="明細を編集" class="acc-edit-tx min-w-[34px] min-h-[34px] px-2 py-1 rounded bg-slate-100 text-slate-700 text-xs font-bold inline-flex items-center justify-center">✏️</button>` : ''}
                  </div>
                </td>
                <td class="w-24 px-2 py-2 align-top text-right tabular-nums whitespace-nowrap">
                  <div class="text-xs font-extrabold ${isAdvanceTransfer ? 'text-violet-800' : (isIncomeSide ? 'text-emerald-700' : 'text-rose-700')}">${isIncomeSide ? '+' : '-'}${fmtYen(tx.amount)}</div>
                  <div class="text-[10px] font-bold text-slate-500 mt-0.5">${isPlanned ? '予定' : (rowBal != null ? `残 ${fmtYen(rowBal)}` : '—')}</div>
                </td>
              </tr>
            `;
          };
          return `
          <!-- 出納帳タブ（シンプル表形式） -->
          <section class="p-3 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-2.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2 flex-wrap">
                <button type="button" id="acc-add-tx-btn" ${canAddAnyTx ? '' : 'disabled'}
                  class="px-3.5 py-2 rounded-xl ${canAddAnyTx ? 'bg-indigo-600 hover:bg-indigo-700 text-white' : 'bg-slate-200 text-slate-400 cursor-not-allowed'} text-xs font-extrabold shadow-sm">
                  ＋ 明細を追加
                </button>
                ${isAllBooksView ? '' : `
                  <button type="button" id="acc-renumber-btn" ${book.is_closed || !txs.length ? 'disabled' : ''}
                    class="px-3 py-2 rounded-xl ${book.is_closed || !txs.length ? 'bg-slate-100 text-slate-400 cursor-not-allowed' : 'bg-slate-100 hover:bg-slate-200 text-slate-700'} text-xs font-bold">
                    🔢 証憑No.振り直し
                  </button>
                `}
              </div>
              <span class="text-xs text-slate-500 font-bold">表示 ${filteredTxs.length} / 全 ${scopeTxs.length} 件</span>
            </div>

            <!-- フィルタ -->
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <select id="acc-f-month" class="w-full min-w-0 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
                <option value="all">月：すべて</option>
                ${months.map(m => `<option value="${esc(m)}" ${ACC_STATE.filterMonth === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}
              </select>
              <select id="acc-f-cat" class="w-full min-w-0 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
                <option value="all">科目：すべて</option>
                ${isAllBooksView
                  ? uniqueCatNames.map(nm => `<option value="name:${esc(nm)}" ${ACC_STATE.filterCategoryId === `name:${nm}` ? 'selected' : ''}>${esc(nm)}</option>`).join('')
                  : cats.map(c => `<option value="${esc(c.id)}" ${ACC_STATE.filterCategoryId === String(c.id) ? 'selected' : ''}>${c.type === 'income' ? '[収]' : '[支]'} ${esc(c.name)}</option>`).join('')}
              </select>
              <select id="acc-f-pm" class="w-full min-w-0 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
                <option value="all" ${ACC_STATE.filterPayment === 'all' ? 'selected' : ''}>区分・支払：すべて</option>
                <option value="planned" ${ACC_STATE.filterPayment === 'planned' ? 'selected' : ''}>⏳ 支払・入金予定のみ</option>
                <option value="advance_transfer" ${ACC_STATE.filterPayment === 'advance_transfer' ? 'selected' : ''}>🔄 立替・借入補填のみ</option>
                <option value="pending_advance" ${ACC_STATE.filterPayment === 'pending_advance' ? 'selected' : ''}>⚠️ 顧問立替未精算のみ</option>
                <option value="cash" ${ACC_STATE.filterPayment === 'cash' ? 'selected' : ''}>現金</option>
                <option value="bank" ${ACC_STATE.filterPayment === 'bank' ? 'selected' : ''}>口座</option>
                <option value="advisor_advance" ${ACC_STATE.filterPayment === 'advisor_advance' ? 'selected' : ''}>顧問立替</option>
              </select>
              <input id="acc-f-kw" type="search" value="${esc(ACC_STATE.filterKeyword)}" placeholder="摘要・財布・支払先検索"
                class="w-full min-w-0 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            </div>

            ${filteredTxs.length === 0 ? `
              <div class="p-6 text-center space-y-2.5 border border-slate-100 rounded-2xl">
                <p class="text-xs font-bold text-slate-500">該当する明細がありません。</p>
                <div class="flex items-center justify-center gap-2 flex-wrap">
                  ${isFiltered ? '<button type="button" id="acc-reset-filters-btn" class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold">フィルタを解除</button>' : ''}
                  ${canAddAnyTx ? '<button type="button" id="acc-empty-new-tx-btn" class="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">＋ 明細を登録</button>' : ''}
                </div>
              </div>
            ` : `
              <!-- PC / タブレット向け出納帳テーブル -->
              <div class="hidden md:block border border-slate-200 rounded-xl overflow-x-auto">
                <table class="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr class="bg-slate-100 border-b border-slate-200 text-[11px] font-extrabold text-slate-600">
                      <th class="px-2.5 py-2 whitespace-nowrap">日付</th>
                      <th class="px-2 py-2 whitespace-nowrap">財布（会計ブック）</th>
                      <th class="px-2 py-2 whitespace-nowrap">科目</th>
                      <th class="px-2.5 py-2">摘要・相手先</th>
                      <th class="px-2.5 py-2 whitespace-nowrap text-right">金額</th>
                      <th class="px-2.5 py-2 whitespace-nowrap text-right">帳簿残高</th>
                      <th class="px-2 py-2 whitespace-nowrap text-right">状態・操作</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-100">
                    ${(!isAllBooksView && !isFiltered) ? `
                      <tr class="bg-slate-50/70 text-slate-600">
                        <td class="px-2.5 py-2 whitespace-nowrap">—</td>
                        <td class="px-2 py-2 whitespace-nowrap"><span class="inline-flex items-center px-2 py-0.5 rounded-lg text-[11px] font-extrabold ${getWalletBadgeCls(book)}">${esc(book.name)}</span></td>
                        <td class="px-2 py-2 whitespace-nowrap font-bold">繰越</td>
                        <td class="px-2.5 py-2">前年度繰越金</td>
                        <td class="px-2.5 py-2 text-right tabular-nums font-bold text-slate-700">+${fmtYen(summary.carryover)}</td>
                        <td class="px-2.5 py-2 text-right tabular-nums font-extrabold text-slate-800">${fmtYen(summary.carryover)}</td>
                        <td class="px-2 py-2"></td>
                      </tr>
                    ` : ''}
                    ${filteredTxs.map(renderPcLedgerRow).join('')}
                  </tbody>
                  <tfoot>
                    <tr class="bg-slate-100 border-t border-slate-300 text-xs font-extrabold text-slate-800">
                      <td colspan="4" class="px-2.5 py-2 text-right">${isFiltered ? '表示中の合計（予定・補填含む）' : '全明細合計（予定・補填含む）'}</td>
                      <td class="px-2.5 py-2 text-right tabular-nums whitespace-nowrap">
                        <span class="text-emerald-800">+${fmtYen(dispIncomeSum)}</span> / <span class="text-rose-800">-${fmtYen(dispExpenseSum)}</span>
                      </td>
                      <td class="px-2.5 py-2 text-right tabular-nums text-indigo-950">${isAllBooksView ? '—' : fmtYen(summary.bookBalance)}</td>
                      <td class="px-2 py-2 text-right text-[10px] text-slate-500 font-bold">${isAllBooksView ? '財布別残高は上表' : '※右残高は確定収支'}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              <!-- モバイル向け罫線テーブル行 -->
              <div class="md:hidden border border-slate-200 rounded-xl overflow-hidden bg-white">
                <table class="table-fixed w-full text-left border-collapse text-xs">
                  <thead>
                    <tr class="bg-slate-100 border-b border-slate-200 text-[10px] font-extrabold text-slate-600">
                      <th class="w-16 px-2 py-1.5">日付</th>
                      <th class="px-1.5 py-1.5">財布・科目・内容</th>
                      <th class="w-24 px-2 py-1.5 text-right">金額</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-100">
                    ${filteredTxs.map(renderMobileLedgerRow).join('')}
                  </tbody>
                </table>
              </div>
            `}
          </section>
        `;
        })() : (ACC_STATE.subTab === 'budget' ? (() => {
          const breakdown = computeAccountingCategoryBreakdown(cats, txs);
          const breakdownPlanned = computeAccountingCategoryBreakdown(cats, txs, { includePlanned: true });
          const txCounts = getAccountingCategoryTxCountsMap(book.id);
          const incBudgetSum = breakdown.income.reduce((s, r) => s + (r.budget ?? 0), 0);
          const expBudgetSum = breakdown.expense.reduce((s, r) => s + (r.budget ?? 0), 0);
          const budgetBalance = summary.carryover + incBudgetSum - expBudgetSum;
          const isParentsBook = book.book_type === 'parents';
          const feeSimState = isParentsBook ? getOrInitParentFeeSimState(book, summary, breakdown, breakdownPlanned) : null;
          const feeSim = feeSimState ? computeParentFeeSimulation(feeSimState) : null;
          const feeScenarios = feeSimState ? buildParentFeeScenarios(feeSimState, [-3, 0, 3]) : [];
          const nextFy = (Number(book.fiscal_year) || getDefaultAccountingFiscalYear()) + 1;
          const catObjMap = new Map(cats.map(c => [String(c.id), c]));
          const feeSimSectionHtml = (isParentsBook && feeSimState && feeSim) ? `
            <details open class="p-3 rounded-2xl bg-amber-50/60 border border-amber-200 space-y-2.5">
              <summary class="cursor-pointer list-none flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold text-amber-950">
                <span>🧮 保護者会費・${nextFy}年度 部費シミュレーター（生徒数別原案作成）</span>
                <span class="px-2 py-0.5 rounded-full bg-white border border-amber-300 text-[10px] font-bold text-amber-900">開く／閉じる</span>
              </summary>

              <div class="p-2.5 rounded-xl bg-white border ${summary.projectedBalance < 0 ? 'border-rose-300' : 'border-amber-200'} space-y-1">
                <div class="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span class="font-extrabold text-slate-700">${book.fiscal_year}年度 着地見込（定演等の予定込・早期提示用）</span>
                  ${summary.projectedBalance < 0 ? '<span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-extrabold">⚠️ 不足見込：定演収支判明時点で早めに保護者会へ提示推奨</span>' : ''}
                </div>
                <div class="grid grid-cols-3 gap-2 text-xs tabular-nums">
                  <div><div class="text-[10px] text-slate-500">確定残高</div><div class="font-extrabold ${summary.bookBalance < 0 ? 'text-rose-700' : 'text-slate-800'}">${fmtYen(summary.bookBalance)}円</div></div>
                  <div><div class="text-[10px] text-slate-500">予定(収/支)</div><div class="font-bold text-slate-700">+${fmtYen(summary.plannedIncome)} / -${fmtYen(summary.plannedExpense)}</div></div>
                  <div><div class="text-[10px] text-slate-500">年度末着地見込</div><div class="font-extrabold ${summary.projectedBalance < 0 ? 'text-rose-700' : 'text-emerald-700'}">${fmtYen(summary.projectedBalance)}円</div></div>
                </div>
              </div>

              <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div>
                  <label class="block text-[10px] font-bold text-slate-600 mb-0.5">新1年次 見込人数</label>
                  <input id="acc-fsim-g1" type="number" min="0" value="${feeSimState.grade1Count}" class="w-full min-w-0 min-h-[38px] px-2 py-1 rounded-lg bg-white border border-amber-200 text-xs font-bold text-right tabular-nums">
                </div>
                <div>
                  <label class="block text-[10px] font-bold text-slate-600 mb-0.5">2年次 人数</label>
                  <input id="acc-fsim-g2" type="number" min="0" value="${feeSimState.grade2Count}" class="w-full min-w-0 min-h-[38px] px-2 py-1 rounded-lg bg-white border border-amber-200 text-xs font-bold text-right tabular-nums">
                </div>
                <div>
                  <label class="block text-[10px] font-bold text-slate-600 mb-0.5">3年次 人数</label>
                  <input id="acc-fsim-g3" type="number" min="0" value="${feeSimState.grade3Count}" class="w-full min-w-0 min-h-[38px] px-2 py-1 rounded-lg bg-white border border-amber-200 text-xs font-bold text-right tabular-nums">
                </div>
                <div class="flex items-end">
                  <button type="button" id="acc-fsim-import-roster" class="w-full min-w-0 min-h-[38px] px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[11px] font-extrabold">👥 進級人数取込</button>
                </div>

                <div>
                  <label class="block text-[10px] font-bold text-slate-600 mb-0.5">1・2年次 部費案(円)</label>
                  <input id="acc-fsim-u12" type="number" min="0" step="100" value="${feeSimState.grade12UnitPrice}" class="w-full min-w-0 min-h-[38px] px-2 py-1 rounded-lg bg-white border border-amber-200 text-xs font-bold text-right tabular-nums">
                </div>
                <div>
                  <label class="block text-[10px] font-bold text-slate-600 mb-0.5">3年次 部費案(円)</label>
                  <input id="acc-fsim-u3" type="number" min="0" step="100" value="${feeSimState.grade3UnitPrice}" class="w-full min-w-0 min-h-[38px] px-2 py-1 rounded-lg bg-white border border-amber-200 text-xs font-bold text-right tabular-nums">
                </div>
                <div>
                  <label class="block text-[10px] font-bold text-slate-600 mb-0.5">その他収入見込(円)</label>
                  <input id="acc-fsim-other" type="number" min="0" value="${feeSimState.otherIncomeTotal}" class="w-full min-w-0 min-h-[38px] px-2 py-1 rounded-lg bg-white border border-amber-200 text-xs font-bold text-right tabular-nums">
                </div>
                <div>
                  <label class="block text-[10px] font-bold text-slate-600 mb-0.5">予備費目標(円)</label>
                  <input id="acc-fsim-reserve" type="number" min="0" value="${feeSimState.reserveTarget}" class="w-full min-w-0 min-h-[38px] px-2 py-1 rounded-lg bg-white border border-amber-200 text-xs font-bold text-right tabular-nums">
                </div>

                <div class="col-span-2">
                  <div class="flex items-center justify-between gap-1 mb-0.5">
                    <label class="text-[10px] font-bold text-slate-600">来年度想定支出計(円)</label>
                    <div class="flex items-center gap-1">
                      <button type="button" id="acc-fsim-exp-proj" class="px-1.5 py-0.5 rounded bg-white border border-amber-200 text-[10px] font-bold text-slate-600">今年度見込支出</button>
                      <button type="button" id="acc-fsim-exp-budget" class="px-1.5 py-0.5 rounded bg-white border border-amber-200 text-[10px] font-bold text-slate-600">予算計</button>
                    </div>
                  </div>
                  <input id="acc-fsim-exp" type="number" min="0" value="${feeSimState.plannedExpenseTotal}" class="w-full min-w-0 min-h-[38px] px-2 py-1 rounded-lg bg-white border border-amber-200 text-xs font-bold text-right tabular-nums">
                </div>
                <div class="col-span-2">
                  <div class="flex items-center justify-between gap-1 mb-0.5">
                    <label class="text-[10px] font-bold text-slate-600">次年度繰越見込(円)</label>
                    <div class="flex items-center gap-1">
                      <button type="button" id="acc-fsim-carry-proj" class="px-1.5 py-0.5 rounded bg-white border border-amber-200 text-[10px] font-bold text-slate-600">着地見込</button>
                      <button type="button" id="acc-fsim-carry-zero" class="px-1.5 py-0.5 rounded bg-white border border-amber-200 text-[10px] font-bold text-slate-600">0円</button>
                    </div>
                  </div>
                  <input id="acc-fsim-carry" type="number" value="${feeSimState.expectedCarryover}" class="w-full min-w-0 min-h-[38px] px-2 py-1 rounded-lg bg-white border border-amber-200 text-xs font-bold text-right tabular-nums">
                </div>
              </div>

              <div id="acc-fsim-results-area" class="space-y-2.5">
                ${renderParentFeeSimResultsHTML(feeSim, feeScenarios)}
              </div>

              <div class="flex flex-wrap items-center justify-end gap-2">
                ${!book.is_closed ? '<button type="button" id="acc-fsim-apply-budget" class="min-h-[38px] px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold">📥 試算部費収入を予算額へ反映</button>' : ''}
                <button type="button" id="acc-fsim-create-doc" class="min-h-[38px] px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">✉️ 保護者会へ提示する原案文書を作成</button>
              </div>
            </details>
          ` : '';
          const renderBudgetGroup = (type, label, rows) => `
            <div class="space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <h3 class="text-xs font-extrabold text-slate-800">${label}（${rows.length}科目）</h3>
                <span class="text-[11px] font-bold text-slate-500 tabular-nums">予算計 ${fmtYen(rows.reduce((s, r) => s + (r.budget ?? 0), 0))}円 ／ 実績計 ${fmtYen(rows.reduce((s, r) => s + r.amount, 0))}円</span>
              </div>
              ${rows.length === 0 ? '<div class="p-4 text-center text-xs text-slate-400 border border-slate-200 rounded-xl">科目がありません。上のフォームから追加できます。</div>' : `
                <div class="hidden md:block border border-slate-200 rounded-xl overflow-x-auto">
                  <table class="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr class="bg-slate-100 border-b border-slate-200 text-[11px] font-extrabold text-slate-600">
                        <th class="px-2 py-2">科目名</th>
                        <th class="px-2 py-2 w-28 text-right">予算額(円)</th>
                        <th class="px-2 py-2 w-24 text-right">実績額</th>
                        <th class="px-2 py-2 w-24 text-right">残/差額</th>
                        <th class="px-2 py-2">備考（帳票印字）</th>
                        <th class="px-2 py-2 w-14 text-center">順</th>
                        <th class="px-2 py-2 w-14 text-center">非表示</th>
                        <th class="px-2 py-2 w-28 text-right">操作</th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-100">
                      ${rows.map(r => {
                        const c = catObjMap.get(String(r.id)) || {};
                        const used = txCounts.get(String(r.id)) || 0;
                        const remain = r.budget !== null ? (type === 'expense' ? (r.budget - r.amount) : (r.amount - r.budget)) : null;
                        return `
                          <tr data-budget-row="${esc(r.id)}" class="${c.is_archived ? 'bg-slate-50 opacity-70' : 'bg-white'}">
                            <td class="px-2 py-1.5"><input type="text" ${book.is_closed ? 'disabled' : ''} class="acc-bcat-name w-full min-w-[120px] px-2 py-1 rounded border border-slate-200 text-xs font-bold" value="${esc(r.name)}"></td>
                            <td class="px-2 py-1.5"><input type="number" ${book.is_closed ? 'disabled' : ''} class="acc-bcat-budget w-full px-2 py-1 rounded border border-slate-200 text-xs text-right tabular-nums" placeholder="未設定" value="${c.budget_amount ?? ''}"></td>
                            <td class="px-2 py-1.5 text-right tabular-nums font-bold text-slate-700 whitespace-nowrap">${fmtYen(r.amount)}</td>
                            <td class="px-2 py-1.5 text-right tabular-nums font-extrabold whitespace-nowrap ${remain === null ? 'text-slate-300' : (remain < 0 ? 'text-rose-700' : 'text-emerald-700')}">${remain === null ? '—' : fmtYen(remain, { signed: true })}</td>
                            <td class="px-2 py-1.5"><input type="text" ${book.is_closed ? 'disabled' : ''} class="acc-bcat-note w-full min-w-[100px] px-2 py-1 rounded border border-slate-200 text-xs" placeholder="備考" value="${esc(c.note || '')}"></td>
                            <td class="px-2 py-1.5"><input type="number" ${book.is_closed ? 'disabled' : ''} class="acc-bcat-sort w-full px-1 py-1 rounded border border-slate-200 text-xs text-center tabular-nums" value="${Number(c.sort_order) || 0}"></td>
                            <td class="px-2 py-1.5 text-center"><input type="checkbox" ${book.is_closed ? 'disabled' : ''} class="acc-bcat-arch w-4 h-4" ${c.is_archived ? 'checked' : ''}></td>
                            <td class="px-2 py-1.5 text-right whitespace-nowrap">
                              ${book.is_closed ? '<span class="text-[10px] text-slate-400">ロック</span>' : `
                                <div class="inline-flex items-center gap-1">
                                  <button type="button" class="acc-bcat-save px-2 py-1 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-bold">保存</button>
                                  ${used === 0
                                    ? `<button type="button" class="acc-bcat-del px-2 py-1 rounded bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[10px] font-bold" data-cat-id="${esc(r.id)}" data-cat-name="${esc(r.name)}">削除</button>`
                                    : `<span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px] font-bold" title="明細${used}件で使用中">${used}件</span>`}
                                </div>
                              `}
                            </td>
                          </tr>
                        `;
                      }).join('')}
                    </tbody>
                  </table>
                </div>

                <div class="md:hidden border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100 bg-white">
                  ${rows.map(r => {
                    const c = catObjMap.get(String(r.id)) || {};
                    const used = txCounts.get(String(r.id)) || 0;
                    const remain = r.budget !== null ? (type === 'expense' ? (r.budget - r.amount) : (r.amount - r.budget)) : null;
                    return `
                      <div data-budget-row="${esc(r.id)}" class="p-2.5 space-y-1.5 ${c.is_archived ? 'bg-slate-50 opacity-75' : ''}">
                        <div class="grid grid-cols-2 gap-1.5">
                          <input type="text" ${book.is_closed ? 'disabled' : ''} class="acc-bcat-name col-span-2 w-full min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold" value="${esc(r.name)}">
                          <input type="number" ${book.is_closed ? 'disabled' : ''} class="acc-bcat-budget w-full min-w-0 px-2 py-1.5 rounded-lg border border-slate-200 text-xs text-right tabular-nums" placeholder="予算額" value="${c.budget_amount ?? ''}">
                          <div class="flex items-center justify-end gap-1.5 text-[11px] tabular-nums">
                            <span class="text-slate-500">実 ${fmtYen(r.amount)}</span>
                            ${remain !== null ? `<span class="font-extrabold ${remain < 0 ? 'text-rose-700' : 'text-emerald-700'}">(${fmtYen(remain, { signed: true })})</span>` : ''}
                          </div>
                        </div>
                        <input type="text" ${book.is_closed ? 'disabled' : ''} class="acc-bcat-note w-full min-w-0 px-2 py-1 rounded-lg border border-slate-200 text-xs" placeholder="備考" value="${esc(c.note || '')}">
                        <div class="flex items-center justify-between gap-2 text-xs">
                          <div class="flex items-center gap-2">
                            <label class="inline-flex items-center gap-1 text-[11px] text-slate-600"><input type="checkbox" ${book.is_closed ? 'disabled' : ''} class="acc-bcat-arch w-4 h-4" ${c.is_archived ? 'checked' : ''}>非表示</label>
                            <input type="number" ${book.is_closed ? 'disabled' : ''} class="acc-bcat-sort w-14 px-1 py-0.5 rounded border border-slate-200 text-[11px] text-center tabular-nums" title="並び順" value="${Number(c.sort_order) || 0}">
                          </div>
                          ${book.is_closed ? '' : `
                            <div class="flex items-center gap-1">
                              <button type="button" class="acc-bcat-save min-h-[34px] px-2.5 py-1 rounded bg-indigo-600 text-white text-[11px] font-bold">保存</button>
                              ${used === 0
                                ? `<button type="button" class="acc-bcat-del min-h-[34px] px-2 py-1 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold" data-cat-id="${esc(r.id)}" data-cat-name="${esc(r.name)}">削除</button>`
                                : `<span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px] font-bold">${used}件</span>`}
                            </div>
                          `}
                        </div>
                      </div>
                    `;
                  }).join('')}
                </div>
              `}
            </div>
          `;
          return `
          <!-- 科目・予算タブ -->
          <section class="p-3 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-3">
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div class="px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200">
                <div class="text-[10px] text-slate-500 font-bold">前年度繰越</div>
                <div class="font-extrabold text-slate-800 tabular-nums">${fmtYen(summary.carryover)}円</div>
              </div>
              <div class="px-2.5 py-2 rounded-xl bg-emerald-50/60 border border-emerald-200">
                <div class="text-[10px] text-emerald-700 font-bold">収入予算計</div>
                <div class="font-extrabold text-emerald-800 tabular-nums">${fmtYen(incBudgetSum)}円</div>
              </div>
              <div class="px-2.5 py-2 rounded-xl bg-rose-50/60 border border-rose-200">
                <div class="text-[10px] text-rose-700 font-bold">支出予算計</div>
                <div class="font-extrabold text-rose-800 tabular-nums">${fmtYen(expBudgetSum)}円</div>
              </div>
              <div class="px-2.5 py-2 rounded-xl bg-indigo-50 border border-indigo-200">
                <div class="text-[10px] text-indigo-700 font-bold">予算収支差</div>
                <div class="font-extrabold text-indigo-950 tabular-nums">${fmtYen(budgetBalance)}円</div>
              </div>
            </div>

            ${feeSimSectionHtml}

            ${book.is_closed
              ? '<div class="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-900">🔒 年度締めロック中のため閲覧専用です。</div>'
              : `
                <form id="acc-bcat-add-form" class="p-2.5 rounded-xl bg-indigo-50/70 border border-indigo-200 grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
                  <select id="acc-bcat-new-type" class="min-h-[40px] px-2.5 py-1.5 rounded-lg bg-white border border-indigo-200 text-xs font-bold">
                    <option value="expense">支出科目</option>
                    <option value="income">収入科目</option>
                  </select>
                  <input id="acc-bcat-new-name" type="text" required maxlength="40" placeholder="新しい科目名"
                    class="min-h-[40px] col-span-1 sm:flex-1 sm:min-w-[140px] w-full min-w-0 px-2.5 py-1.5 rounded-lg bg-white border border-indigo-200 text-xs font-bold">
                  <input id="acc-bcat-new-budget" type="number" placeholder="予算額(任意)"
                    class="min-h-[40px] w-full sm:w-28 min-w-0 px-2 py-1.5 rounded-lg bg-white border border-indigo-200 text-xs text-right tabular-nums">
                  <input id="acc-bcat-new-note" type="text" maxlength="100" placeholder="備考(任意)"
                    class="min-h-[40px] w-full sm:w-40 min-w-0 px-2 py-1.5 rounded-lg bg-white border border-indigo-200 text-xs">
                  <button type="submit" id="acc-bcat-add-btn" class="col-span-2 sm:col-span-1 min-h-[40px] px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">＋ 科目を追加</button>
                </form>
                <div class="flex justify-end">
                  <button type="button" id="acc-bcat-save-all-btn" class="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-extrabold">💾 変更を一括保存</button>
                </div>
              `}

            ${renderBudgetGroup('income', '💰 収入科目・予算', breakdown.income)}
            ${renderBudgetGroup('expense', '💸 支出科目・予算', breakdown.expense)}
            <p class="text-[11px] text-slate-500">※ 明細が0件の科目は「削除」できます。すでに明細が紐づく科目は「非表示」チェックで選択肢から外せます。</p>
          </section>
        `;
        })() : (ACC_STATE.subTab === 'vouchers' ? (
          typeof renderAccountingVouchersTab === 'function'
            ? renderAccountingVouchersTab(book, cats, txs)
            : '<div class="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-600">伝票モジュールを読み込んでいます…</div>'
        ) : `
          <!-- 帳票出力・印刷・CSVタブ -->
          <section class="p-3.5 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-1.5 flex-wrap">
                <button type="button" data-acc-rep="settlement" class="acc-rep-tab px-3 py-1.5 rounded-xl text-xs font-extrabold ${ACC_STATE.reportType === 'settlement' ? 'bg-navy-900 text-white' : 'bg-slate-100 text-slate-700'}">📄 収支決算報告書</button>
                <button type="button" data-acc-rep="ledger" class="acc-rep-tab px-3 py-1.5 rounded-xl text-xs font-extrabold ${ACC_STATE.reportType === 'ledger' ? 'bg-navy-900 text-white' : 'bg-slate-100 text-slate-700'}">📒 会計出納帳</button>
                <button type="button" data-acc-rep="receipts" class="acc-rep-tab px-3 py-1.5 rounded-xl text-xs font-extrabold ${ACC_STATE.reportType === 'receipts' ? 'bg-navy-900 text-white' : 'bg-slate-100 text-slate-700'}">📎 領収書シート</button>
              </div>
              <div class="flex items-center gap-1.5 flex-wrap">
                <button type="button" id="acc-print-btn" class="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">🖨️ A4印刷 / PDF保存</button>
                <button type="button" id="acc-drive-pdf-btn" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm">☁️ DriveにPDF保存</button>
                <button type="button" id="acc-csv-sum-btn" class="px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-extrabold">📥 科目別CSV</button>
                <button type="button" id="acc-csv-led-btn" class="px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-extrabold">📥 出納帳CSV</button>
              </div>
            </div>

            ${ACC_STATE.reportType === 'settlement' ? `
              <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap gap-x-4 gap-y-2 text-xs font-bold text-slate-700">
                <label class="inline-flex items-center gap-1.5"><input id="acc-opt-budget" type="checkbox" ${ACC_STATE.optShowBudget ? 'checked' : ''}> 予算額・予算比増減列を表示</label>
                <label class="inline-flex items-center gap-1.5"><input id="acc-opt-audit" type="checkbox" ${ACC_STATE.optShowAudit ? 'checked' : ''}> 監査証明文・署名押印枠を表示</label>
                <label class="inline-flex items-center gap-1.5"><input id="acc-opt-notes" type="checkbox" ${ACC_STATE.optShowAutoNotes ? 'checked' : ''}> 備考欄に件数・主な内訳を自動記載</label>
                <label class="inline-flex items-center gap-1.5"><input id="acc-opt-zero" type="checkbox" ${ACC_STATE.optShowZeroCats ? 'checked' : ''}> 0円の科目も表示</label>
                <label class="inline-flex items-center gap-1.5"><input id="acc-opt-actual" type="checkbox" ${ACC_STATE.optShowActualBreakdown ? 'checked' : ''}> 実残高内訳を印字</label>
              </div>
            ` : ''}

            <!-- 印字設定（折りたたみ） -->
            <details class="p-3 rounded-2xl bg-slate-50 border border-slate-200">
              <summary class="text-xs font-extrabold text-slate-700 cursor-pointer">🖋️ 帳票印字情報（団体名・期間・署名者・監査文言）を編集</summary>
              <form id="acc-report-meta-form" class="mt-3 space-y-2">
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label class="block text-xs font-bold text-slate-600 mb-0.5">団体名</label>
                    <input id="acc-rm-org" type="text" value="${esc(book.report_org_name || '')}" placeholder="例：〇〇高等学校 合唱部" class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs">
                  </div>
                  <div>
                    <label class="block text-xs font-bold text-slate-600 mb-0.5">対象期間</label>
                    <input id="acc-rm-period" type="text" value="${esc(book.report_period_text || getDefaultReportPeriodText(book.fiscal_year))}" class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs">
                  </div>
                  <div>
                    <label class="block text-xs font-bold text-slate-600 mb-0.5">会計担当ラベル / 氏名</label>
                    <div class="flex flex-wrap sm:flex-nowrap gap-1.5 min-w-0">
                      <input id="acc-rm-tlabel" type="text" value="${esc(book.signer_treasurer_label || '会計担当')}" class="w-full sm:w-24 shrink-0 min-w-0 px-2 py-1.5 rounded-xl bg-white border border-slate-200 text-xs">
                      <input id="acc-rm-tname" type="text" value="${esc(book.signer_treasurer_name || '')}" placeholder="氏名" class="w-full sm:flex-1 min-w-0 px-2 py-1.5 rounded-xl bg-white border border-slate-200 text-xs">
                    </div>
                  </div>
                  <div>
                    <label class="block text-xs font-bold text-slate-600 mb-0.5">顧問ラベル / 氏名</label>
                    <div class="flex flex-wrap sm:flex-nowrap gap-1.5 min-w-0">
                      <input id="acc-rm-alabel" type="text" value="${esc(book.signer_advisor_label || '顧問')}" class="w-full sm:w-24 shrink-0 min-w-0 px-2 py-1.5 rounded-xl bg-white border border-slate-200 text-xs">
                      <input id="acc-rm-aname" type="text" value="${esc(book.signer_advisor_name || '')}" placeholder="氏名" class="w-full sm:flex-1 min-w-0 px-2 py-1.5 rounded-xl bg-white border border-slate-200 text-xs">
                    </div>
                  </div>
                  <div>
                    <label class="block text-xs font-bold text-slate-600 mb-0.5">監査役1 / 監査役2 ラベル</label>
                    <div class="flex flex-wrap sm:flex-nowrap gap-1.5 min-w-0">
                      <input id="acc-rm-aud1" type="text" value="${esc(book.auditor_1_label || '会計監査')}" class="w-full sm:w-1/2 min-w-0 px-2 py-1.5 rounded-xl bg-white border border-slate-200 text-xs">
                      <input id="acc-rm-aud2" type="text" value="${esc(book.auditor_2_label || '会計監査')}" class="w-full sm:w-1/2 min-w-0 px-2 py-1.5 rounded-xl bg-white border border-slate-200 text-xs">
                    </div>
                  </div>
                </div>
                <div>
                  <label class="block text-xs font-bold text-slate-600 mb-0.5">監査証明文言</label>
                  <input id="acc-rm-stmt" type="text" value="${esc(book.audit_statement || '上記の通り、帳簿および証憑書類を監査した結果、適正であることを認めます。')}" class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs">
                </div>
                <div class="flex justify-end">
                  <button type="submit" class="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-extrabold">印字設定を保存</button>
                </div>
              </form>
            </details>

            <!-- A4プレビュー枠 -->
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <p class="sm:hidden text-[11px] font-bold text-slate-600">← 左右にスワイプして全体を確認 →</p>
              <button type="button" id="acc-preview-fit-toggle" class="ml-auto min-h-[44px] px-3 py-1.5 rounded-xl bg-white border border-slate-300 text-slate-700 text-[11px] font-extrabold">全体表示 / 100%</button>
            </div>
            <div id="acc-preview-stage" class="p-3 sm:p-5 rounded-2xl bg-slate-100 border border-slate-200 overflow-x-auto">
              <div id="acc-preview-paper" data-a4-scale-inner="1" class="mx-auto bg-white shadow-sm border border-slate-300 p-5" style="min-width:640px;max-width:794px;">
                ${ACC_STATE.reportType === 'settlement'
                  ? buildSettlementReportHTML(book, cats, txs, {
                      showBudget: ACC_STATE.optShowBudget,
                      showAudit: ACC_STATE.optShowAudit,
                      showAutoNotes: ACC_STATE.optShowAutoNotes,
                      showZeroCats: ACC_STATE.optShowZeroCats,
                      showActualBreakdown: ACC_STATE.optShowActualBreakdown
                    })
                  : (ACC_STATE.reportType === 'ledger'
                    ? buildLedgerReportHTML(book, cats, txs)
                    : buildReceiptsSheetHTML(book, cats, txs, new Map()))}
              </div>
            </div>
          </section>
        `))}
      `}
    </div>
  `;
}

function bindAccountingView() {
  _accPreviewScaler?.destroy();
  _accPreviewScaler = null;
  if (!ensureAdvisorAccessForAccounting()) {
    ui.tab = 'today';
    renderView();
    return;
  }

  if (!ACC_STATE.loaded && !ACC_STATE.loading && !ACC_STATE.error) {
    loadAccountingData(false).then(() => {
      if (ui.tab === 'accounting') renderView();
    });
    return;
  }
  if (
    ACC_STATE.loaded &&
    !ACC_STATE.loading &&
    !ACC_STATE.error &&
    Number(ACC_STATE.selectedYear) > 0 &&
    Number(ACC_STATE.selectedYear) !== Number(ACC_STATE.loadedYear) &&
    ACC_STATE.books.some(b => Number(b.fiscal_year) === Number(ACC_STATE.selectedYear))
  ) {
    loadAccountingData(true, { fiscalYear: Number(ACC_STATE.selectedYear), reloadBooks: false }).then(() => {
      if (ui.tab === 'accounting') renderView();
    });
    return;
  }

  document.getElementById('acc-retry-btn')?.addEventListener('click', async () => {
    await loadAccountingData(true);
    renderView();
  });

  document.getElementById('acc-year-sel')?.addEventListener('change', async e => {
    const nextYear = parseInt(e.target.value, 10) || getDefaultAccountingFiscalYear();
    ACC_STATE.selectedYear = nextYear;
    const booksInYear = sortAccountingBooksParentsFirst(ACC_STATE.books.filter(b => Number(b.fiscal_year) === nextYear));
    ACC_STATE.selectedBookId = booksInYear[0]?.id || '';
    ACC_STATE.filterMonth = 'all';
    ACC_STATE.filterCategoryId = 'all';
    ACC_STATE.filterPayment = 'all';
    ACC_STATE.filterKeyword = '';
    if (Number(ACC_STATE.loadedYear) !== nextYear) {
      await loadAccountingData(true, { fiscalYear: nextYear, reloadBooks: false });
    }
    renderView();
  });

  document.getElementById('acc-all-books-tab')?.addEventListener('click', () => {
    ACC_STATE.allBooksView = true;
    ACC_STATE.subTab = 'ledger';
    ACC_STATE.filterMonth = 'all';
    ACC_STATE.filterCategoryId = 'all';
    ACC_STATE.filterPayment = 'all';
    ACC_STATE.filterKeyword = '';
    renderView();
  });

  document.getElementById('acc-book-sel')?.addEventListener('change', e => {
    const val = String(e.target.value || '');
    if (val === '__all__') {
      ACC_STATE.allBooksView = true;
      ACC_STATE.subTab = 'ledger';
    } else {
      ACC_STATE.allBooksView = false;
      ACC_STATE.selectedBookId = val;
    }
    ACC_STATE.filterMonth = 'all';
    ACC_STATE.filterCategoryId = 'all';
    ACC_STATE.filterPayment = 'all';
    ACC_STATE.filterKeyword = '';
    renderView();
  });

  document.querySelectorAll('.acc-jump-book-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const bid = btn.dataset.jumpBook || '';
      if (!bid) return;
      ACC_STATE.selectedBookId = bid;
      ACC_STATE.allBooksView = false;
      ACC_STATE.subTab = 'ledger';
      ACC_STATE.filterCategoryId = 'all';
      renderView();
    });
  });

  document.querySelectorAll('.acc-edit-book-row-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const bid = btn.dataset.editBook || '';
      const targetBook = ACC_STATE.books.find(b => b && b.id === bid);
      if (targetBook) openAccountingBookModal(targetBook);
    });
  });

  document.querySelectorAll('.acc-sub-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      ACC_STATE.subTab = btn.dataset.accSub || 'ledger';
      renderView();
    });
  });

  document.getElementById('acc-proposal-btn')?.addEventListener('click', () => openAccountingProposalModal(Number(ACC_STATE.selectedYear) || getDefaultAccountingFiscalYear()));
  document.getElementById('acc-new-book-btn')?.addEventListener('click', () => openAccountingBookModal(null));

  const book = getCurrentAccountingBook();
  if (!book) return;
  const cats = getCategoriesForBook(book.id);
  const txs = getTransactionsForBook(book.id);
  const resolveOpenBookForAdd = () => (!book.is_closed ? book : null)
    || ACC_STATE.books.find(b => Number(b.fiscal_year) === Number(book.fiscal_year) && !b.is_closed)
    || book;
  const resolveTxContext = txId => {
    const tx = (ACC_STATE.transactions || []).find(x => x && x.id === txId) || txs.find(x => x && x.id === txId) || null;
    if (!tx) return null;
    const txBook = ACC_STATE.books.find(b => b && b.id === tx.book_id) || book;
    return {
      tx,
      txBook,
      txCats: getCategoriesForBook(txBook.id),
      txBookTxs: getTransactionsForBook(txBook.id)
    };
  };

  document.getElementById('acc-book-edit-btn')?.addEventListener('click', () => openAccountingBookModal(book));
  document.getElementById('acc-carry-btn')?.addEventListener('click', () => openAccountingBookModal(null, { carryoverFrom: book }));
  document.getElementById('acc-cats-btn')?.addEventListener('click', () => openAccountingCategoriesModal(book));
  document.getElementById('acc-add-tx-btn')?.addEventListener('click', () => openAccountingTransactionModal(resolveOpenBookForAdd(), null));

  document.getElementById('acc-filter-pending-btn')?.addEventListener('click', () => {
    ACC_STATE.subTab = 'ledger';
    ACC_STATE.filterPayment = ACC_STATE.filterPayment === 'pending_advance' ? 'all' : 'pending_advance';
    renderView();
  });

  document.getElementById('acc-filter-planned-btn')?.addEventListener('click', () => {
    ACC_STATE.subTab = 'ledger';
    ACC_STATE.filterPayment = ACC_STATE.filterPayment === 'planned' ? 'all' : 'planned';
    renderView();
  });

  document.getElementById('acc-filter-adv-transfer-btn')?.addEventListener('click', () => {
    ACC_STATE.subTab = 'ledger';
    ACC_STATE.filterPayment = ACC_STATE.filterPayment === 'advance_transfer' ? 'all' : 'advance_transfer';
    renderView();
  });

  document.getElementById('acc-save-actual-btn')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    const rawC = document.getElementById('acc-actual-cash')?.value;
    const rawB = document.getElementById('acc-actual-bank')?.value;
    const actual_cash_memo = rawC === '' ? null : (parseInt(rawC, 10) || 0);
    const actual_bank_memo = rawB === '' ? null : (parseInt(rawB, 10) || 0);
    btn.disabled = true;
    try {
      const updRes = await sb.from('accounting_books').update({ actual_cash_memo, actual_bank_memo }).eq('id', book.id).select('id');
      assertAffectedRows(updRes, 1, '会計ブックが見つからないか、更新権限がありません');
      await loadAccountingData(true);
      renderView();
      showToast('実残高メモを保存しました', 'success');
    } catch (err) {
      showToast(`保存失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  // 証憑No.日付順一括振り直し
  document.getElementById('acc-renumber-btn')?.addEventListener('click', async e => {
    const plan = buildAccountingRenumberPlan(book, txs);
    const changed = plan.filter(p => p.changed);
    if (!changed.length) { showToast('すでに取引日順の連番になっています', 'info'); return; }
    const ok = await openConfirmDialog({
      title: '証憑No.を一括振り直し',
      message: `全 ${plan.length} 件の明細を取引日順に並べ替え、証憑No.を 001 から振り直します（変更 ${changed.length} 件）。よろしいですか？`,
      confirmLabel: '振り直す',
      tone: 'primary'
    });
    if (!ok) return;
    const btn = e.currentTarget;
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      const pairs = changed.map(item => ({ id: item.id, voucher_no: item.newVoucherNo }));
      const rpcRes = await sb.rpc('renumber_accounting_vouchers', { p_book_id: book.id, p_pairs: pairs });
      if (rpcRes.error && /renumber_accounting_vouchers|PGRST202|42883|schema cache/i.test(String(rpcRes.error.message || rpcRes.error.code || ''))) {
        for (const item of changed) {
          const updRes = await sb.from('accounting_transactions').update({ voucher_no: item.newVoucherNo }).eq('id', item.id).select('id');
          assertAffectedRows(updRes, 1, '証憑No.の更新対象が見つからないか、更新権限がありません');
        }
      } else if (rpcRes.error) {
        throw rpcRes.error;
      } else if (rpcRes.data && rpcRes.data.ok === false) {
        throw new Error(rpcRes.data.error || '振り直しに失敗しました');
      }
      const vMap = new Map(changed.map(item => [item.id, item.newVoucherNo]));
      ACC_STATE.transactions.forEach(t => {
        if (t && vMap.has(t.id)) t.voucher_no = vMap.get(t.id);
      });
      sortAccountingTransactionsInPlace();
      if (ui.tab === 'accounting') renderView();
      showToast(`証憑No.を ${changed.length} 件振り直しました`, 'success');
    } catch (err) {
      await loadAccountingData(true).catch(() => {});
      if (ui.tab === 'accounting') renderView();
      showToast(`振り直し失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
    } finally {
      if (btn.isConnected) btn.disabled = false;
    }
  });

  // フィルタ
  document.getElementById('acc-empty-new-book-btn')?.addEventListener('click', () => openAccountingBookModal(null));
  document.getElementById('acc-empty-new-tx-btn')?.addEventListener('click', () => { if (book) openAccountingTransactionModal(resolveOpenBookForAdd(), null); });
  document.getElementById('acc-reset-filters-btn')?.addEventListener('click', () => {
    ACC_STATE.filterMonth = 'all';
    ACC_STATE.filterCategoryId = 'all';
    ACC_STATE.filterPayment = 'all';
    ACC_STATE.filterKeyword = '';
    renderView();
  });
  document.getElementById('acc-f-month')?.addEventListener('change', e => { ACC_STATE.filterMonth = e.target.value; renderView(); });
  document.getElementById('acc-f-cat')?.addEventListener('change', e => { ACC_STATE.filterCategoryId = e.target.value; renderView(); });
  document.getElementById('acc-f-pm')?.addEventListener('change', e => { ACC_STATE.filterPayment = e.target.value; renderView(); });
  document.getElementById('acc-f-kw')?.addEventListener('change', e => { ACC_STATE.filterKeyword = e.target.value; renderView(); });

  // 明細個別操作
  document.querySelectorAll('.acc-edit-tx').forEach(btn => {
    btn.addEventListener('click', () => {
      const ctx = resolveTxContext(btn.dataset.accEdit);
      if (ctx) openAccountingTransactionModal(ctx.txBook, ctx.tx);
    });
  });

  document.querySelectorAll('.acc-confirm-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.accConfirm;
      if (!id) return;
      const ctx = resolveTxContext(id);
      if (!ctx) return;
      const ok = await openConfirmDialog({
        title: '予定明細を確定済に変更',
        message: 'この支払・入金予定を「確定済」に変更しますか？',
        confirmLabel: '確定する',
        tone: 'primary'
      });
      if (!ok) return;
      btn.disabled = true;
      try {
        const { tx: targetTx, txBook: book, txCats, txBookTxs: txs } = ctx;
        const patch = { status: 'confirmed' };
        if (targetTx && String(targetTx.entry_kind || 'normal') === 'normal' && !String(targetTx.voucher_no || '').trim()) {
          patch.voucher_no = suggestNextAccountingVoucherNo(book, txs);
        }
        const { data: updatedTx, error } = await sb.from('accounting_transactions').update(patch).eq('id', id).select().single();
        if (error) throw error;
        if (updatedTx) upsertLocalAccountingTx(updatedTx);
        if (typeof syncAdvisorAutoWorkflowTask === 'function') {
          const fyConfirm = Number(book.fiscal_year) || getDefaultAccountingFiscalYear();
          const catMapC = new Map(txCats.map(c => [String(c.id), String(c.name || '')]));
          const wasLecC = isLecturerHonorariumPlannedTx(targetTx, book, catMapC);
          if (wasLecC) {
            await autoSyncAdvisorOpsTasksIfNeeded({ fiscalYear: fyConfirm, force: true, source: 'tx_confirm' }).catch(() => {});
          } else {
            await syncAdvisorAutoWorkflowTask({
              kind: 'accounting',
              fiscalYear: fyConfirm,
              itemKey: `acc_planned:${book.id}:${id}`,
              complete: true,
              noteAppend: '✓ 会計画面で確定済'
            }).catch(() => {});
          }
        }
        renderView();
        showToast(patch.voucher_no ? `確定済に変更しました（証憑No. ${patch.voucher_no}）` : '確定済に変更しました', 'success');
      } catch (err) {
        showToast(`更新失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
      } finally {
        btn.disabled = false;
      }
    });
  });

  document.querySelectorAll('.acc-voucher-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const ctx = resolveTxContext(btn.dataset.accVoucher);
      if (!ctx) return;
      const { tx, txBook } = ctx;
      if (typeof window !== 'undefined') {
        window.__ACC_VOUCHER_PREFILL__ = {
          txId: tx.id,
          bookId: txBook.id,
          fiscalYear: Number(txBook.fiscal_year) || getDefaultAccountingFiscalYear()
        };
      }
      ACC_STATE.allBooksView = false;
      ACC_STATE.selectedBookId = txBook.id;
      ACC_STATE.subTab = 'vouchers';
      renderView();
    });
  });

  document.querySelectorAll('.acc-lecturer-doc-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const ctx = resolveTxContext(btn.dataset.accLecturer);
      if (!ctx) return;
      const { tx, txBook: book } = ctx;
      window.__ADV_DOC_PREFILL__ = {
        subTab: 'lecturer',
        fiscalYear: Number(book.fiscal_year) || getDefaultAccountingFiscalYear(),
        bookId: book.id,
        linkedTxId: tx.id,
        status: String(tx.status || 'confirmed'),
        amount: tx.amount,
        summary: tx.summary,
        counterparty: tx.counterparty || '',
        date: tx.transaction_date || ''
      };
      if (typeof navigate === 'function') {
        navigate('advisorDocs');
      } else {
        ui.tab = 'advisorDocs';
        renderView();
      }
    });
  });

  document.querySelectorAll('.acc-settle-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.accSettle;
      if (!id) return;
      const ctx = resolveTxContext(id);
      if (!ctx) return;
      const ok = await openConfirmDialog({
        title: '顧問立替を精算済に変更',
        message: 'この顧問立替を「精算済」にしますか？（精算日に本日を記録します）',
        confirmLabel: '精算済にする',
        tone: 'primary'
      });
      if (!ok) return;
      btn.disabled = true;
      try {
        const todayIso = typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
        const { data: updatedTx, error } = await sb.from('accounting_transactions').update({
          reimbursement_status: 'settled',
          reimbursed_at: todayIso
        }).eq('id', id).select().single();
        if (error) throw error;
        if (updatedTx) upsertLocalAccountingTx(updatedTx);
        if (typeof syncAdvisorAutoWorkflowTask === 'function') {
          await syncAdvisorAutoWorkflowTask({
            kind: 'accounting',
            fiscalYear: Number(ctx.txBook.fiscal_year) || getDefaultAccountingFiscalYear(),
            itemKey: `acc_reimb:${ctx.txBook.id}:${id}`,
            complete: true,
            noteAppend: `✓ ${todayIso} 立替精算済`
          }).catch(() => {});
        }
        renderView();
        showToast('顧問立替を精算済にしました', 'success');
      } catch (err) {
        showToast(`更新失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
      } finally {
        btn.disabled = false;
      }
    });
  });

  document.querySelectorAll('.acc-view-receipt').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (btn.disabled) return;
      const path = btn.dataset.accReceipt;
      if (!path) return;
      btn.disabled = true;
      try {
        const ref = typeof parseAccountingReceiptRef === 'function'
          ? parseAccountingReceiptRef(path)
          : { isDrive: false, isPdf: /\.pdf($|\?)/i.test(path), viewUrl: '', thumbnailUrl: '', name: '' };
        const url = await getAccountingReceiptSignedUrl(path);
        const openUrl = ref.isDrive ? (ref.viewUrl || url) : url;
        if (!openUrl) { showToast('領収書URLの取得に失敗しました', 'error'); return; }
        const isPdf = ref.isPdf;
        openModal(`
          <div class="space-y-3">
            <div class="flex items-center justify-between gap-2">
              <h3 class="text-sm font-extrabold text-slate-900 truncate">📎 領収書・証憑プレビュー${ref.isDrive ? '（Drive非公開）' : ''}</h3>
              <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 font-bold shrink-0">×</button>
            </div>
            ${isPdf
              ? `<div class="p-4 text-center space-y-2"><a href="${esc(openUrl)}" target="_blank" rel="noopener noreferrer" class="inline-block px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-extrabold">${ref.isDrive ? 'GoogleドライブでPDFを開く ↗' : 'PDFを新しいタブで開く ↗'}</a>${ref.isDrive ? '<p class="text-[10px] text-slate-500">※ 非公開ファイルのため、保存先のGoogleアカウントでログインした状態で開いてください。</p>' : ''}</div>`
              : `<div class="space-y-2"><img src="${esc(url)}" alt="領収書" class="w-full max-h-96 object-contain rounded-xl border border-slate-200 bg-slate-50" onerror="this.style.display='none';this.nextElementSibling.classList.remove('hidden');"><div class="hidden p-4 rounded-xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-600">非公開ファイルのためサムネイルを表示できません。下のボタンからGoogleドライブで開いてください。</div>${ref.isDrive ? `<div class="text-center"><a href="${esc(openUrl)}" target="_blank" rel="noopener noreferrer" class="inline-block px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-extrabold">Googleドライブで原本を開く ↗</a></div>` : ''}</div>`}
          </div>
        `);
      } catch (err) {
        showToast(`証憑の読み込みに失敗しました：${err?.message || err}`, 'error');
      } finally {
        if (btn.isConnected) btn.disabled = false;
      }
    });
  });

  // 科目・予算タブ操作
  document.getElementById('acc-bcat-add-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    if (book.is_closed) return;
    const addBtn = document.getElementById('acc-bcat-add-btn');
    if (addBtn?.disabled) return;
    const type = document.getElementById('acc-bcat-new-type')?.value || 'expense';
    const name = String(document.getElementById('acc-bcat-new-name')?.value || '').trim();
    const rawB = document.getElementById('acc-bcat-new-budget')?.value;
    const budget_amount = rawB === '' ? null : (parseInt(rawB, 10) || 0);
    const note = String(document.getElementById('acc-bcat-new-note')?.value || '').trim() || null;
    if (!name) return;
    if (addBtn) addBtn.disabled = true;
    try {
      const existing = getCategoriesForBook(book.id).filter(c => c.type === type);
      const sort_order = (existing.length + 1) * 10;
      const { error } = await sb.from('accounting_categories').insert({ book_id: book.id, type, name, budget_amount, sort_order, note });
      if (error) throw error;
      await loadAccountingData(true);
      renderView();
      showToast('科目を追加しました', 'success');
    } catch (err) {
      showToast(`追加失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
    } finally {
      if (addBtn?.isConnected) addBtn.disabled = false;
    }
  });

  const collectBudgetRowPatch = (row) => {
    const name = String(row.querySelector('.acc-bcat-name')?.value || '').trim();
    const rawB = row.querySelector('.acc-bcat-budget')?.value;
    const budget_amount = rawB === '' ? null : (parseInt(rawB, 10) || 0);
    const sort_order = parseInt(row.querySelector('.acc-bcat-sort')?.value || '0', 10) || 0;
    const is_archived = Boolean(row.querySelector('.acc-bcat-arch')?.checked);
    const note = String(row.querySelector('.acc-bcat-note')?.value || '').trim() || null;
    return { name, budget_amount, sort_order, is_archived, note };
  };

  document.querySelectorAll('.acc-bcat-save').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (book.is_closed) return;
      const row = btn.closest('[data-budget-row]');
      const id = row?.dataset.budgetRow;
      if (!id || !row) return;
      const patch = collectBudgetRowPatch(row);
      if (!patch.name) { showToast('科目名を入力してください', 'warn'); return; }
      btn.disabled = true;
      try {
        const updRes = await sb.from('accounting_categories').update(patch).eq('id', id).select('id');
        assertAffectedRows(updRes, 1, '科目が見つからないか、更新権限がありません');
        await loadAccountingData(true);
        renderView();
        showToast('科目・予算を保存しました', 'success');
      } catch (err) {
        showToast(`保存失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
      } finally {
        if (btn.isConnected) btn.disabled = false;
      }
    });
  });

  document.getElementById('acc-bcat-save-all-btn')?.addEventListener('click', async e => {
    if (book.is_closed) return;
    const btn = e.currentTarget;
    if (btn.disabled) return;
    const seen = new Set();
    const targets = [];
    document.querySelectorAll('[data-budget-row]').forEach(row => {
      if (row.offsetParent === null) return;
      const id = row.dataset.budgetRow;
      if (!id || seen.has(id)) return;
      seen.add(id);
      targets.push({ id, patch: collectBudgetRowPatch(row) });
    });
    if (!targets.length) return;
    if (targets.some(t => !t.patch.name)) { showToast('科目名が空の行があります', 'warn'); return; }
    btn.disabled = true;
    try {
      for (const t of targets) {
        const updRes = await sb.from('accounting_categories').update(t.patch).eq('id', t.id).select('id');
        assertAffectedRows(updRes, 1, '科目が見つからないか、更新権限がありません');
      }
      await loadAccountingData(true);
      renderView();
      showToast(`${targets.length}科目の予算・設定を保存しました`, 'success');
    } catch (err) {
      showToast(`一括保存失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
    } finally {
      if (btn.isConnected) btn.disabled = false;
    }
  });

  document.querySelectorAll('.acc-bcat-del').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (book.is_closed || btn.disabled) return;
      const id = btn.dataset.catId;
      const cname = btn.dataset.catName || '';
      const used = getAccountingCategoryTxCountsMap(book.id).get(String(id)) || 0;
      if (used > 0) {
        showToast(`明細が${used}件紐づいているため削除できません。代わりに「非表示」にしてください`, 'warn');
        return;
      }
      const ok = await openConfirmDialog({
        title: '科目を削除',
        message: `科目「${cname}」を削除しますか？`,
        confirmLabel: '削除する',
        tone: 'danger'
      });
      if (!ok) return;
      btn.disabled = true;
      try {
        const delRes = await sb.from('accounting_categories').delete().eq('id', id).select('id');
        assertAffectedRows(delRes, 1, '科目が見つからないか、削除権限がありません');
        await loadAccountingData(true);
        renderView();
        showToast('科目を削除しました', 'success');
      } catch (err) {
        showToast(`削除失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
      } finally {
        if (btn.isConnected) btn.disabled = false;
      }
    });
  });

  // 保護者会費シミュレーター操作
  const refreshFeeSimResultsArea = () => {
    const area = document.getElementById('acc-fsim-results-area');
    if (!area || !ACC_STATE.feeSim) return;
    const simNow = computeParentFeeSimulation(ACC_STATE.feeSim);
    const scenariosNow = buildParentFeeScenarios(ACC_STATE.feeSim, [-3, 0, 3]);
    area.innerHTML = renderParentFeeSimResultsHTML(simNow, scenariosNow);
    bindFeeSimUnitApplyButtons();
  };
  const bindFeeSimUnitApplyButtons = () => {
    document.getElementById('acc-fsim-apply-u1000')?.addEventListener('click', () => {
      if (!ACC_STATE.feeSim) return;
      const simNow = computeParentFeeSimulation(ACC_STATE.feeSim);
      if (simNow.requiredUnit1000 !== null) {
        ACC_STATE.feeSim.grade12UnitPrice = simNow.requiredUnit1000;
        const uEl = document.getElementById('acc-fsim-u12');
        if (uEl) uEl.value = String(simNow.requiredUnit1000);
        refreshFeeSimResultsArea();
      }
    });
    document.getElementById('acc-fsim-apply-u500')?.addEventListener('click', () => {
      if (!ACC_STATE.feeSim) return;
      const simNow = computeParentFeeSimulation(ACC_STATE.feeSim);
      if (simNow.requiredUnit500 !== null) {
        ACC_STATE.feeSim.grade12UnitPrice = simNow.requiredUnit500;
        const uEl = document.getElementById('acc-fsim-u12');
        if (uEl) uEl.value = String(simNow.requiredUnit500);
        refreshFeeSimResultsArea();
      }
    });
  };
  const bindFeeSimInput = (id, key, { allowNegative = false } = {}) => {
    const el = document.getElementById(id);
    if (!el) return;
    const parseVal = (raw) => {
      const s = String(raw ?? '').trim();
      if (s === '' || s === '-') return null;
      const num = Number(s);
      if (!Number.isFinite(num)) return null;
      return allowNegative ? Math.round(num) : Math.max(0, Math.round(num));
    };
    el.addEventListener('input', () => {
      if (!ACC_STATE.feeSim) return;
      const val = parseVal(el.value);
      if (val === null) return;
      if (ACC_STATE.feeSim[key] !== val) {
        ACC_STATE.feeSim[key] = val;
        refreshFeeSimResultsArea();
      }
    });
    el.addEventListener('change', () => {
      if (!ACC_STATE.feeSim) return;
      const parsed = parseVal(el.value);
      const val = parsed === null ? 0 : parsed;
      ACC_STATE.feeSim[key] = val;
      el.value = String(val);
      refreshFeeSimResultsArea();
    });
  };
  if (book.book_type === 'parents' && ACC_STATE.subTab === 'budget') {
    bindFeeSimInput('acc-fsim-g1', 'grade1Count');
    bindFeeSimInput('acc-fsim-g2', 'grade2Count');
    bindFeeSimInput('acc-fsim-g3', 'grade3Count');
    bindFeeSimInput('acc-fsim-u12', 'grade12UnitPrice');
    bindFeeSimInput('acc-fsim-u3', 'grade3UnitPrice');
    bindFeeSimInput('acc-fsim-other', 'otherIncomeTotal');
    bindFeeSimInput('acc-fsim-reserve', 'reserveTarget');
    bindFeeSimInput('acc-fsim-exp', 'plannedExpenseTotal');
    bindFeeSimInput('acc-fsim-carry', 'expectedCarryover', { allowNegative: true });
    bindFeeSimUnitApplyButtons();

    document.getElementById('acc-fsim-import-roster')?.addEventListener('click', () => {
      if (!ACC_STATE.feeSim) return;
      const c = computeNextYearGradeCountsFromMembers(book.fiscal_year);
      ACC_STATE.feeSim.grade1Count = c.grade1Count;
      ACC_STATE.feeSim.grade2Count = c.grade2Count;
      ACC_STATE.feeSim.grade3Count = c.grade3Count;
      renderView();
      showToast(`現役名簿から進級人数を取込しました（新1年仮:${c.grade1Count} / 2年:${c.grade2Count} / 3年:${c.grade3Count}）`, 'success');
    });
    document.getElementById('acc-fsim-exp-proj')?.addEventListener('click', () => {
      if (!ACC_STATE.feeSim) return;
      ACC_STATE.feeSim.plannedExpenseTotal = Math.max(0, Math.round(summary.totalExpense + summary.plannedExpense));
      renderView();
    });
    document.getElementById('acc-fsim-exp-budget')?.addEventListener('click', () => {
      if (!ACC_STATE.feeSim) return;
      const bd = computeAccountingCategoryBreakdown(cats, txs);
      const sumB = (bd.expense || []).reduce((s, r) => s + (r.budget ?? 0), 0);
      ACC_STATE.feeSim.plannedExpenseTotal = Math.max(0, Math.round(sumB));
      renderView();
    });
    document.getElementById('acc-fsim-carry-proj')?.addEventListener('click', () => {
      if (!ACC_STATE.feeSim) return;
      ACC_STATE.feeSim.expectedCarryover = Math.round(summary.projectedBalance);
      renderView();
    });
    document.getElementById('acc-fsim-carry-zero')?.addEventListener('click', () => {
      if (!ACC_STATE.feeSim) return;
      ACC_STATE.feeSim.expectedCarryover = 0;
      renderView();
    });
    document.getElementById('acc-fsim-apply-budget')?.addEventListener('click', () => {
      if (book.is_closed || !ACC_STATE.feeSim) return;
      const simNow = computeParentFeeSimulation(ACC_STATE.feeSim);
      const incCats = cats.filter(c => c && c.type === 'income' && !c.is_archived);
      const targetCat = incCats.find(c => /保護者会費|部費/.test(String(c.name || ''))) || incCats[0] || null;
      if (!targetCat) {
        showToast('反映先の収入科目が見つかりません', 'warn');
        return;
      }
      const rows = [...document.querySelectorAll(`[data-budget-row="${targetCat.id}"]`)];
      const noteText = `1年${simNow.grade1Count}名・2年${simNow.grade2Count}名×${fmtYen(simNow.grade12UnitPrice)}円、3年${simNow.grade3Count}名×${fmtYen(simNow.grade3UnitPrice)}円`;
      let updated = false;
      rows.forEach(row => {
        const bEl = row.querySelector('.acc-bcat-budget');
        const nEl = row.querySelector('.acc-bcat-note');
        if (bEl) { bEl.value = String(simNow.feeIncomeTotal); updated = true; }
        if (nEl) nEl.value = noteText;
      });
      if (updated) {
        showToast(`「${targetCat.name}」の予算欄に ${fmtYen(simNow.feeIncomeTotal)}円 を反映しました。「変更を一括保存」または「保存」で確定してください。`, 'success');
      } else {
        showToast('反映先の入力欄が見つかりません', 'warn');
      }
    });
    document.getElementById('acc-fsim-create-doc')?.addEventListener('click', () => {
      if (!ACC_STATE.feeSim) return;
      const bd = computeAccountingCategoryBreakdown(cats, txs);
      const bdP = computeAccountingCategoryBreakdown(cats, txs, { includePlanned: true });
      const simNow = computeParentFeeSimulation(ACC_STATE.feeSim);
      const scenariosNow = buildParentFeeScenarios(ACC_STATE.feeSim, [-3, 0, 3]);
      const fy = Number(book.fiscal_year) || getDefaultAccountingFiscalYear();
      const nFy = fy + 1;
      const mapRowsWithPlanned = (baseList, plannedList) => {
        const pMap = new Map((plannedList || []).map(r => [String(r.id), Number(r.amount) || 0]));
        return (baseList || []).map(r => ({
          name: r.name,
          budget: r.budget,
          amount: r.amount,
          plannedAmount: pMap.has(String(r.id)) ? pMap.get(String(r.id)) : r.amount,
          note: r.note || ''
        }));
      };
      window.__ADV_DOC_PREFILL__ = {
        subTab: 'parent',
        parentDocType: 'parent_budget',
        fiscalYear: fy,
        title: `${fy}年度 収支見込のご報告および${nFy}年度 部費原案のご相談`,
        body: `時下、保護者の皆様におかれましては益々ご清祥のことと存じます。日ごろより本校の教育活動に、ご理解とご協力をいただきありがとうございます。\nさて、${fy}年度の定期演奏会等を含めた収支見込がまとまってまいりましたので、早めにご報告申し上げます。\nあわせて、部員数の変動を見込んだ${nFy}年度の部費（保護者会費）原案を下記のとおり試算いたしました。次年度幹部とも活動計画をすり合わせたうえで、保護者会の皆様とご相談させていただきたいと存じます。`,
        budgetSnapshot: {
          includePlanned: true,
          carryover: summary.carryover,
          incomeWithCarryover: summary.incomeWithCarryover,
          totalExpense: summary.totalExpense,
          bookBalance: summary.bookBalance,
          plannedIncome: summary.plannedIncome,
          plannedExpense: summary.plannedExpense,
          projectedBalance: summary.projectedBalance,
          incomeRows: mapRowsWithPlanned(bd.income, bdP.income),
          expenseRows: mapRowsWithPlanned(bd.expense, bdP.expense)
        },
        feeProposalSnapshot: {
          nextFiscalYear: nFy,
          ...simNow,
          scenarios: scenariosNow
        }
      };
      if (typeof navigate === 'function') navigate('advisorDocs');
      else { ui.tab = 'advisorDocs'; renderView(); }
    });
  }

  // 帳票タブ操作
  document.querySelectorAll('.acc-rep-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      ACC_STATE.reportType = btn.dataset.accRep || 'settlement';
      renderView();
    });
  });

  const bindOpt = (id, key) => {
    document.getElementById(id)?.addEventListener('change', e => {
      ACC_STATE[key] = Boolean(e.target.checked);
      renderView();
    });
  };
  bindOpt('acc-opt-budget', 'optShowBudget');
  bindOpt('acc-opt-audit', 'optShowAudit');
  bindOpt('acc-opt-notes', 'optShowAutoNotes');
  bindOpt('acc-opt-zero', 'optShowZeroCats');
  bindOpt('acc-opt-actual', 'optShowActualBreakdown');

  // 帳票タブは決算書・出納帳・領収書すべてにレスポンシブA4フィットを適用
  if (ACC_STATE.subTab === 'vouchers' && typeof bindAccountingVouchersTab === 'function') {
    bindAccountingVouchersTab(book, cats, txs);
  }
  if (ACC_STATE.subTab === 'reports') {
    const stage = document.getElementById('acc-preview-stage');
    if (stage && typeof bindResponsiveA4Preview === 'function') {
      _accPreviewScaler = bindResponsiveA4Preview(stage, { baseWidth: 794, toggleBtnEl: document.getElementById('acc-preview-fit-toggle'), defaultFit: true });
    }
  }

  // 領収書シートプレビュー時は署名付きURLを非同期解決して差し替え（staleブック切替防止）
  if (ACC_STATE.subTab === 'reports' && ACC_STATE.reportType === 'receipts') {
    const targetBookId = book.id;
    const withRec = txs.filter(t => {
      if (!t.receipt_path) return false;
      const ref = typeof parseAccountingReceiptRef === 'function' ? parseAccountingReceiptRef(t.receipt_path) : { isPdf: /\.pdf($|\?)/i.test(t.receipt_path) };
      return !ref.isPdf;
    });
    if (withRec.length > 0) {
      Promise.all(withRec.map(async t => [t.receipt_path, await getAccountingReceiptSignedUrl(t.receipt_path)]))
        .then(pairs => {
          const map = new Map(pairs.filter(([, u]) => Boolean(u)));
          const paper = document.getElementById('acc-preview-paper');
          if (paper && ui.tab === 'accounting' && ACC_STATE.selectedBookId === targetBookId && ACC_STATE.subTab === 'reports' && ACC_STATE.reportType === 'receipts') {
            paper.innerHTML = buildReceiptsSheetHTML(book, cats, txs, map);
            _accPreviewScaler?.refresh();
          }
        })
        .catch(() => {});
    }
  }

  document.getElementById('acc-report-meta-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const saveMetaBtn = e.currentTarget.querySelector('button[type="submit"]');
    if (saveMetaBtn?.disabled) return;
    if (saveMetaBtn) saveMetaBtn.disabled = true;
    try {
      const payload = {
        report_org_name: String(document.getElementById('acc-rm-org')?.value || '').trim() || null,
        report_period_text: String(document.getElementById('acc-rm-period')?.value || '').trim() || null,
        signer_treasurer_label: String(document.getElementById('acc-rm-tlabel')?.value || '会計担当').trim(),
        signer_treasurer_name: String(document.getElementById('acc-rm-tname')?.value || '').trim() || null,
        signer_advisor_label: String(document.getElementById('acc-rm-alabel')?.value || '顧問').trim(),
        signer_advisor_name: String(document.getElementById('acc-rm-aname')?.value || '').trim() || null,
        auditor_1_label: String(document.getElementById('acc-rm-aud1')?.value || '会計監査').trim(),
        auditor_2_label: String(document.getElementById('acc-rm-aud2')?.value || '会計監査').trim(),
        audit_statement: String(document.getElementById('acc-rm-stmt')?.value || '').trim() || null
      };
      const updRes = await sb.from('accounting_books').update(payload).eq('id', book.id).select('id');
      assertAffectedRows(updRes, 1, '会計ブックが見つからないか、更新権限がありません');
      await loadAccountingData(true);
      if (ui.tab === 'accounting') renderView();
      showToast('帳票印字設定を保存しました', 'success');
    } catch (err) {
      showToast(`保存失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
    } finally {
      if (saveMetaBtn && saveMetaBtn.isConnected) saveMetaBtn.disabled = false;
    }
  });

  document.getElementById('acc-print-btn')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      let html = '';
      let docTitle = `${book.fiscal_year}年度_${book.name}`;
      if (ACC_STATE.reportType === 'settlement') {
        html = buildSettlementReportHTML(book, cats, txs, {
          showBudget: ACC_STATE.optShowBudget,
          showAudit: ACC_STATE.optShowAudit,
          showAutoNotes: ACC_STATE.optShowAutoNotes,
          showZeroCats: ACC_STATE.optShowZeroCats,
          showActualBreakdown: ACC_STATE.optShowActualBreakdown
        });
        docTitle += '_収支決算報告書';
      } else if (ACC_STATE.reportType === 'ledger') {
        html = buildLedgerReportHTML(book, cats, txs);
        docTitle += '_会計出納帳';
      } else {
        const withRec = txs.filter(t => {
      if (!t.receipt_path) return false;
      const ref = typeof parseAccountingReceiptRef === 'function' ? parseAccountingReceiptRef(t.receipt_path) : { isPdf: /\.pdf($|\?)/i.test(t.receipt_path) };
      return !ref.isPdf;
    });
        const pairs = await Promise.all(withRec.map(async t => [t.receipt_path, await getAccountingReceiptSignedUrl(t.receipt_path)]));
        html = buildReceiptsSheetHTML(book, cats, txs, new Map(pairs.filter(([, u]) => Boolean(u))));
        docTitle += '_領収書シート';
      }
      if (typeof printHtmlViaPrintRoot === 'function') {
        printHtmlViaPrintRoot(html, docTitle, { pageStyle: getAccountingPageRuleCSS() });
      } else {
        window.print();
      }
    } catch (err) {
      showToast(`印刷準備エラー：${err?.message || err}`, 'error');
    } finally {
      if (btn.isConnected) btn.disabled = false;
    }
  });

  document.getElementById('acc-drive-pdf-btn')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
    try {
      let html = '';
      let docTitle = `${book.fiscal_year}年度_${book.name}`;
      let fitSinglePage = true;
      let hasDriveImages = false;
      if (ACC_STATE.reportType === 'settlement') {
        html = buildSettlementReportHTML(book, cats, txs, {
          showBudget: ACC_STATE.optShowBudget,
          showAudit: ACC_STATE.optShowAudit,
          showAutoNotes: ACC_STATE.optShowAutoNotes,
          showZeroCats: ACC_STATE.optShowZeroCats,
          showActualBreakdown: ACC_STATE.optShowActualBreakdown
        });
        docTitle += '_収支決算報告書';
        fitSinglePage = true;
      } else if (ACC_STATE.reportType === 'ledger') {
        html = buildLedgerReportHTML(book, cats, txs);
        docTitle += '_会計出納帳';
        fitSinglePage = false;
      } else {
        const withRec = txs.filter(t => {
          if (!t.receipt_path) return false;
          const ref = typeof parseAccountingReceiptRef === 'function' ? parseAccountingReceiptRef(t.receipt_path) : { isPdf: /\.pdf($|\?)/i.test(t.receipt_path), isDrive: false };
          return !ref.isPdf;
        });
        hasDriveImages = withRec.some(t => typeof parseAccountingReceiptRef === 'function' && parseAccountingReceiptRef(t.receipt_path).isDrive);
        const pairs = await Promise.all(withRec.map(async t => [t.receipt_path, await getAccountingReceiptSignedUrl(t.receipt_path)]));
        html = buildReceiptsSheetHTML(book, cats, txs, new Map(pairs.filter(([, u]) => Boolean(u))));
        docTitle += '_領収書シート';
        fitSinglePage = false;
      }
      const fyLabel = accFiscalYearFolderLabel(book.fiscal_year);
      showToast('PDFを生成してGoogleドライブへ保存中...', 'info');
      const res = await savePrintableHtmlPdfToDrive({
        html,
        fileName: `${docTitle}.pdf`,
        category: 'accounting_pdf',
        subFolder: `${fyLabel}/会計帳票PDF`,
        fitSinglePage,
        marginMm: 10
      });
      const extraNote = hasDriveImages ? '（Drive非公開画像は原本フォルダ参照）' : '';
      showToast(`☁️ Googleドライブ（非公開）に保存しました：${res.fileName || docTitle}${extraNote}`, 'success');
    } catch (err) {
      showToast(`Drive保存失敗：${err?.message || err}`, 'error');
    }
  }, { label: '⏳ PDF保存中...' }));

  document.getElementById('acc-csv-sum-btn')?.addEventListener('click', () => {
    const csv = buildAccountingSummaryCsv(book, cats, txs);
    downloadAccountingCsv(`${book.fiscal_year}年度_${book.name}_科目別集計.csv`, csv);
  });

  document.getElementById('acc-csv-led-btn')?.addEventListener('click', () => {
    const csv = buildAccountingLedgerCsv(book, cats, txs);
    downloadAccountingCsv(`${book.fiscal_year}年度_${book.name}_出納帳明細.csv`, csv);
  });
}

// ----------------------------------------------------------------------------
// 6. ビュー登録 ＆ ChoirPure 公開
// ----------------------------------------------------------------------------

// 外部（顧問事務・文書作成）から会計明細へ1タップ記帳するためのヘルパー
async function quickInsertAccountingFromAdvisorDocs(prefill = {}) {
  if (!ensureAdvisorAccessForAccounting() || !sb) throw new Error('顧問権限が必要です');
  const fy = Number(prefill.fiscalYear) || getDefaultAccountingFiscalYear();
  if (!ACC_STATE.loaded || Number(ACC_STATE.loadedYear) !== fy || !prefill.skipReload) {
    await loadAccountingData(true, { fiscalYear: fy, reloadBooks: !ACC_STATE.loaded });
  }
  const candidates = ACC_STATE.books.filter(b => Number(b.fiscal_year) === fy && !b.is_closed);
  const book = (prefill.bookId ? candidates.find(b => b.id === prefill.bookId) : null)
    || (prefill.bookType ? candidates.find(b => b.book_type === prefill.bookType) : null)
    || candidates.find(b => b.book_type === 'parents')
    || candidates[0]
    || null;
  if (!book) throw new Error(`${fy}年度の未締め会計ブックが見つかりません。先に「🔒 会計管理」でブックを作成してください。`);
  const cats = getCategoriesForBook(book.id).filter(c => c.type === (prefill.type || 'expense') && !c.is_archived);
  const keyword = String(prefill.categoryHint || '');
  const cat = cats.find(c => keyword && c.name.includes(keyword)) || cats[0];
  if (!cat) throw new Error('記帳先の科目が見つかりません。');
  const todayIso = typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const txStatus = prefill.status || 'confirmed';
  const payload = {
    book_id: book.id,
    category_id: cat.id,
    transaction_date: prefill.date || todayIso,
    voucher_no: txStatus === 'planned' ? null : suggestNextAccountingVoucherNo(book, getTransactionsForBook(book.id)),
    type: prefill.type || 'expense',
    status: txStatus,
    entry_kind: 'normal',
    amount: Math.max(0, Math.round(Number(prefill.amount) || 0)),
    summary: String(prefill.summary || '').trim() || '顧問事務より記帳',
    counterparty: String(prefill.counterparty || '').trim() || null,
    payment_method: prefill.paymentMethod || 'cash',
    reimbursement_status: 'none',
    memo: String(prefill.memo || '').trim() || null
  };
  const { data, error } = await sb.from('accounting_transactions').insert(payload).select().single();
  if (error) throw error;
  upsertLocalAccountingTx(data);
  return { book, tx: data };
}

if (typeof window !== 'undefined') {
  window.ChoirViews = window.ChoirViews || {};
  window.ChoirViews.accounting = {
    title: '🔒 会計管理',
    render: renderAccountingView,
    bind: bindAccountingView
  };
  window.resetAccountingState = resetAccountingState;
  window.loadAccountingData = loadAccountingData;
  window.quickInsertAccountingFromAdvisorDocs = quickInsertAccountingFromAdvisorDocs;
  window.deletePlannedAccountingTransactionsForAdvisorDocs = async (txIds = []) => {
    if (!ensureAdvisorAccessForAccounting() || !sb) throw new Error('顧問権限が必要です');
    const ids = (Array.isArray(txIds) ? txIds : []).map(x => String(x || '').trim()).filter(Boolean);
    if (!ids.length) return 0;
    const delRes = await sb.from('accounting_transactions').delete().in('id', ids).eq('status', 'planned').select('id');
    const deletedRows = assertAffectedRows(delRes, 0);
    const idSet = new Set(deletedRows.map(r => String(r?.id || '')).filter(Boolean));
    ACC_STATE.transactions = ACC_STATE.transactions.filter(t => !idSet.has(String(t?.id || '')));
    return deletedRows.length;
  };
  window.updatePlannedAccountingTransactionForAdvisorDocs = async (txId, patch = {}) => {
    if (!ensureAdvisorAccessForAccounting() || !sb) throw new Error('顧問権限が必要です');
    const id = String(txId || '').trim();
    if (!id) return null;
    const safePatch = {};
    if (patch.amount !== undefined) safePatch.amount = Math.max(0, Math.round(Number(patch.amount) || 0));
    if (patch.summary !== undefined) safePatch.summary = String(patch.summary || '').trim();
    const { data, error } = await sb
      .from('accounting_transactions')
      .update(safePatch)
      .eq('id', id)
      .eq('status', 'planned')
      .select()
      .maybeSingle();
    if (error) throw error;
    if (data) upsertLocalAccountingTx(data);
    return data;
  };
  window.getAccountingSnapshotForAdvisorDocs = async (fy) => {
    if (!ensureAdvisorAccessForAccounting() || !sb) return null;
    const year = Number(fy) || getDefaultAccountingFiscalYear();
    const { data: books, error: booksErr } = await sb
      .from('accounting_books')
      .select('*')
      .eq('fiscal_year', year)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });
    if (!ensureAdvisorAccessForAccounting()) return null;
    if (booksErr) throw booksErr;
    const list = Array.isArray(books) ? books : [];
    const book = list.find(b => b.book_type === 'parents') || list[0] || null;
    if (!book) return null;
    const [catsRes, txRes] = await Promise.all([
      sb.from('accounting_categories')
        .select('*')
        .eq('book_id', book.id)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true }),
      sb.from('accounting_transactions')
        .select('*')
        .eq('book_id', book.id)
        .order('transaction_date', { ascending: true })
        .order('voucher_no', { ascending: true })
        .order('created_at', { ascending: true })
    ]);
    if (!ensureAdvisorAccessForAccounting()) return null;
    if (catsRes.error) throw catsRes.error;
    if (txRes.error) throw txRes.error;
    const cats = Array.isArray(catsRes.data) ? catsRes.data : [];
    const txs = Array.isArray(txRes.data) ? txRes.data : [];
    return {
      book,
      summary: computeAccountingSummary(book, txs),
      breakdown: computeAccountingCategoryBreakdown(cats, txs),
      breakdownWithPlanned: computeAccountingCategoryBreakdown(cats, txs, { includePlanned: true })
    };
  };
}

const ADVISOR_AUTO_TASK_KEYS = {
  accounting: 'advisor_auto_accounting_ops',
  docs: 'advisor_auto_docs_ops'
};

function buildAdvisorAutoTaskContainerMeta(kind, fiscalYear) {
  const fy = Number(fiscalYear) || getDefaultAccountingFiscalYear();
  if (kind === 'docs') {
    return {
      template_key: ADVISOR_AUTO_TASK_KEYS.docs,
      title: `🔒 【顧問文書】${fy}年度 文書作成・起案・配布・徴収`,
      description: '保護者文書・起案/回覧・講師謝礼領収書・徴収シート・総会資料の要処理項目を自動集約しています。',
      category: '会計・備品',
      fiscal_year: fy,
      advisor_only: true
    };
  }
  return {
    template_key: ADVISOR_AUTO_TASK_KEYS.accounting,
    title: `🔒 【会計要処理】${fy}年度 伝票・支払・立替精算`,
    description: '会計起案・支払予定・顧問立替・生徒会伝票など、顧問の要処理項目を自動集約しています。',
    category: '会計・備品',
    fiscal_year: fy,
    advisor_only: true
  };
}

function mergeAdvisorAutoSubtaskIntoTask(existingTask, subSpec = {}, opts = {}) {
  const fy = Number(opts.fiscalYear || existingTask?.fiscal_year) || getDefaultAccountingFiscalYear();
  const kind = opts.kind === 'docs' ? 'docs' : 'accounting';
  const advisorUid = String(opts.advisorUid || '').trim();
  const nowIso = String(opts.nowIso || new Date().toISOString());
  const itemKey = String(subSpec.item_key || opts.itemKey || '').trim();
  if (!itemKey) return { task: existingTask || null, changed: false, isNew: false };

  const isNew = !existingTask;
  const meta = buildAdvisorAutoTaskContainerMeta(kind, fy);
  const baseTask = existingTask
    ? {
        ...existingTask,
        advisor_only: true,
        subtasks: Array.isArray(existingTask.subtasks)
          ? existingTask.subtasks.map(s => (s && typeof s === 'object' ? { ...s, advisor_only: true } : s)).filter(Boolean)
          : []
      }
    : {
        id: String(opts.newTaskId || `atask_auto_${kind}_${fy}_${Math.random().toString(36).slice(2, 8)}`),
        ...meta,
        event_id: null,
        event_ids: [],
        due_date: null,
        priority: 'normal',
        assignee_ids: advisorUid ? [advisorUid] : [],
        subtasks: [],
        status: 'open',
        completed_by: null,
        completed_at: null,
        require_submission: false,
        submission_prompt: '',
        submission_note: '',
        submission_url: '',
        verified_by: null,
        verified_at: null,
        advisor_comment: '',
        advisor_only: true
      };

  const subs = [...baseTask.subtasks];
  const idx = subs.findIndex(s => String(s?.item_key || '').trim() === itemKey);
  let changed = false;

  const appendNoteUnique = (cur, add) => {
    const cleanAdd = String(add || '').trim();
    if (!cleanAdd) return String(cur || '');
    const curStr = String(cur || '').trim();
    if (curStr.includes(cleanAdd)) return curStr;
    return curStr ? `${curStr}\n${cleanAdd}` : cleanAdd;
  };

  if (opts.removeIfOpen) {
    if (idx >= 0 && !subs[idx].done) {
      subs.splice(idx, 1);
      changed = true;
    } else {
      return { task: existingTask || null, changed: false, isNew: false };
    }
  } else if (opts.complete) {
    if (idx < 0) return { task: existingTask || null, changed: false, isNew: false };
    const cur = { ...subs[idx], advisor_only: true };
    const nextDesc = appendNoteUnique(cur.description, opts.noteAppend);
    if (!cur.done || nextDesc !== String(cur.description || '')) {
      cur.done = true;
      if (!cur.done_by) cur.done_by = advisorUid;
      if (!cur.done_at) cur.done_at = nowIso;
      cur.description = nextDesc;
      subs[idx] = cur;
      changed = true;
    } else {
      return { task: existingTask || null, changed: false, isNew: false };
    }
  } else {
    const cleanTitle = String(subSpec.title || opts.title || '').trim();
    if (!cleanTitle) return { task: existingTask || null, changed: false, isNew: false };
    const cleanDue = subSpec.due_date ? String(subSpec.due_date).slice(0, 10) : (opts.dueDate ? String(opts.dueDate).slice(0, 10) : '');
    const cleanDesc = String(subSpec.description ?? opts.description ?? '').trim();
    const cleanPhase = String(subSpec.phase || opts.phase || '').trim();
    const cleanPhaseLabel = String(subSpec.phase_label || opts.phaseLabel || '').trim();
    if (idx >= 0) {
      const cur = { ...subs[idx], advisor_only: true };
      let nextDesc = cur.description || '';
      if (opts.noteAppend) nextDesc = appendNoteUnique(nextDesc, opts.noteAppend);
      else if (cleanDesc && !cur.done && cleanDesc !== String(cur.description || '')) nextDesc = cleanDesc;
      const nextDone = cur.done && !opts.reopen ? true : false;
      const nextTitle = cur.done && !opts.reopen ? cur.title : cleanTitle;
      const nextDue = cur.done && !opts.reopen ? (cur.due_date || cleanDue) : (cleanDue || cur.due_date || '');
      if (
        nextTitle !== cur.title ||
        nextDue !== String(cur.due_date || '') ||
        nextDesc !== String(cur.description || '') ||
        nextDone !== Boolean(cur.done) ||
        (cleanPhase && cleanPhase !== String(cur.phase || '')) ||
        (cleanPhaseLabel && cleanPhaseLabel !== String(cur.phase_label || ''))
      ) {
        cur.title = nextTitle;
        cur.due_date = nextDue || null;
        cur.description = nextDesc;
        cur.done = nextDone;
        if (!nextDone) {
          cur.done_by = '';
          cur.done_at = null;
        }
        if (cleanPhase) cur.phase = cleanPhase;
        if (cleanPhaseLabel) cur.phase_label = cleanPhaseLabel;
        subs[idx] = cur;
        changed = true;
      } else {
        return { task: existingTask || null, changed: false, isNew: false };
      }
    } else {
      const newSubId = String(subSpec.id || `sub_auto_${Math.random().toString(36).slice(2, 9)}`);
      subs.push({
        id: newSubId,
        item_key: itemKey,
        title: cleanTitle,
        description: appendNoteUnique(cleanDesc, opts.noteAppend),
        due_date: cleanDue || null,
        phase: cleanPhase,
        phase_label: cleanPhaseLabel,
        done: false,
        assignee_ids: advisorUid ? [advisorUid] : [],
        assignee_id: advisorUid || '',
        done_by: '',
        done_at: null,
        require_submission: false,
        submission_prompt: '',
        submission_note: '',
        submission_url: '',
        verified_by: '',
        verified_at: null,
        advisor_comment: '',
        advisor_only: true
      });
      changed = true;
    }
  }

  baseTask.subtasks = subs.map(s => ({ ...s, advisor_only: true }));
  const undoneSubs = baseTask.subtasks.filter(s => !s.done);
  if (undoneSubs.length > 0) {
    baseTask.status = 'open';
    baseTask.completed_by = null;
    baseTask.completed_at = null;
    const minDue = undoneSubs
      .map(s => String(s.due_date || '').slice(0, 10))
      .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort()[0];
    baseTask.due_date = minDue || null;
  } else {
    baseTask.status = 'done';
    baseTask.due_date = null;
    baseTask.completed_by = baseTask.completed_by || advisorUid || null;
    baseTask.completed_at = baseTask.completed_at || nowIso;
  }

  return { task: baseTask, changed, isNew };
}

function resolveAdvisorAutoTaskLink(subtask, parentTask = null, { isAdvisorUser = (typeof isAdvisor === 'function' ? isAdvisor() : false) } = {}) {
  if (!isAdvisorUser) return null;
  const ik = String(subtask?.item_key || '').trim();
  if (!ik) return null;
  const fy = Number(parentTask?.fiscal_year) || null;
  const parts = ik.split(':');
  const prefix = parts[0];
  if (prefix === 'acc_voucher') {
    const bookId = parts.length >= 3 ? parts[1] : '';
    const txId = parts.length >= 3 ? parts.slice(2).join(':') : (parts[1] || '');
    return { tab: 'accounting', subTab: 'vouchers', label: '🧾 伝票タブを開く', bookId, txId, fiscalYear: fy };
  }
  if (prefix === 'acc_voucher_doc') {
    return { tab: 'accounting', subTab: 'vouchers', label: '🧾 伝票タブを開く', docId: parts.slice(1).join(':'), fiscalYear: fy };
  }
  if (prefix === 'acc_planned') {
    const bookId = parts.length >= 3 ? parts[1] : '';
    const txId = parts.length >= 3 ? parts.slice(2).join(':') : (parts[1] || '');
    return { tab: 'accounting', subTab: 'ledger', filterPayment: 'planned', label: '💰 会計（予定）を開く', bookId, txId, fiscalYear: fy };
  }
  if (prefix === 'acc_reimb') {
    const bookId = parts.length >= 3 ? parts[1] : '';
    const txId = parts.length >= 3 ? parts.slice(2).join(':') : (parts[1] || '');
    return { tab: 'accounting', subTab: 'ledger', filterPayment: 'pending_advance', label: '💰 会計（立替）を開く', bookId, txId, fiscalYear: fy };
  }
  if (prefix === 'adv_doc') {
    const docType = parts[1] || '';
    const docId = parts.slice(2).join(':');
    const subTab = (docType === 'kian' || docType === 'circulation')
      ? 'kian'
      : (docType === 'lecturer_receipt' ? 'lecturer' : 'parent');
    return { tab: 'advisorDocs', subTab, label: '📄 顧問文書を開く', docType, docId, fiscalYear: fy };
  }
  if (prefix === 'adv_lec_unpaid') {
    const hasBookId = parts.length >= 3 && parts[1] !== 'any' && !/^\d{4}-\d{2}$/.test(parts[1]);
    return {
      tab: 'advisorDocs',
      subTab: 'lecturer',
      label: '🎓 講師出勤簿を開く',
      fiscalYear: fy,
      ...(hasBookId ? { bookId: parts[1], lecturerName: parts.slice(2).join(':') } : {})
    };
  }
  if (prefix === 'adv_col') {
    return { tab: 'advisorDocs', subTab: 'collections', label: '📋 徴収シートを開く', colId: parts.slice(1).join(':'), fiscalYear: fy };
  }
  if (prefix === 'adv_assembly') {
    return { tab: 'advisorDocs', subTab: 'assembly', label: '📑 総会資料を開く', fiscalYear: Number(parts[1]) || fy };
  }
  return null;
}

async function persistAdvisorAutoTaskRow(merged, curTask, advisorUid) {
  if (!merged?.changed || !merged?.task) return { skipped: true };
  if (typeof markLocalWrite === 'function') markLocalWrite();
  const nowIso = new Date().toISOString();
  let saved = null;

  if (merged.isNew) {
    const rpcPayload = {
      ...merged.task,
      advisor_only: true,
      updated_at: nowIso
    };
    const rpcRes = await sb.rpc('save_admin_task_atomic', {
      p_task: rpcPayload,
      p_is_new: true,
      p_expected_updated_at: null
    });
    if (rpcRes.error) throw rpcRes.error;
    if (rpcRes.data && rpcRes.data.ok === false) {
      return { conflict: rpcRes.data.code === 'CONFLICT', current: rpcRes.data.current || null, error: rpcRes.data.error };
    }
    saved = rpcRes.data?.task || rpcPayload;
  } else {
    // 既存行更新は save_admin_task_atomic が既存サブタスク done と親 status を巻き戻すため、顧問限定 RLS 下で楽観ロック付き直接 UPDATE
    const isDone = merged.task.status === 'done';
    const updateCols = {
      title: merged.task.title,
      description: merged.task.description || '',
      category: merged.task.category || '会計・備品',
      template_key: merged.task.template_key || null,
      fiscal_year: Number(merged.task.fiscal_year) || curTask.fiscal_year,
      due_date: merged.task.due_date || null,
      assignee_ids: Array.isArray(merged.task.assignee_ids) ? merged.task.assignee_ids : (curTask.assignee_ids || []),
      subtasks: (Array.isArray(merged.task.subtasks) ? merged.task.subtasks : []).map(s => ({ ...s, advisor_only: true })),
      status: isDone ? 'done' : 'open',
      completed_by: isDone ? (merged.task.completed_by || curTask.completed_by || advisorUid || null) : null,
      completed_at: isDone ? (merged.task.completed_at || curTask.completed_at || nowIso) : null,
      advisor_only: true,
      updated_at: nowIso
    };
    const { data: updatedRows, error: updErr } = curTask.updated_at
      ? await sb.from('admin_tasks').update(updateCols).eq('id', curTask.id).eq('advisor_only', true).eq('updated_at', curTask.updated_at).select('*')
      : await sb.from('admin_tasks').update(updateCols).eq('id', curTask.id).eq('advisor_only', true).select('*');
    if (updErr) throw updErr;
    if (!Array.isArray(updatedRows) || updatedRows.length === 0) {
      const { data: freshRow } = await sb.from('admin_tasks').select('*').eq('id', curTask.id).maybeSingle();
      if (freshRow) return { conflict: true, current: freshRow };
      return { error: '自動タスクの更新対象が見つかりません' };
    }
    saved = updatedRows[0];
  }

  if (typeof db !== 'undefined' && typeof upsertByIdInArray === 'function') {
    db.adminTasks = upsertByIdInArray(db.adminTasks || [], saved, 'id', true);
  }
  if (typeof renderDesktopSidebar === 'function') renderDesktopSidebar();
  if (typeof renderMobileNav === 'function') renderMobileNav();
  return { saved, isNew: merged.isNew };
}

async function syncAdvisorAutoWorkflowTask({
  kind = 'accounting',
  fiscalYear = null,
  itemKey = '',
  title = '',
  description = '',
  dueDate = '',
  phase = '',
  phaseLabel = '',
  complete = false,
  noteAppend = '',
  removeIfOpen = false,
  reopen = false
} = {}) {
  try {
    if (typeof isAdvisor !== 'function' || !isAdvisor() || !sb || !itemKey) return null;
    const fy = Number(fiscalYear) || getDefaultAccountingFiscalYear();
    const tplKey = kind === 'docs' ? ADVISOR_AUTO_TASK_KEYS.docs : ADVISOR_AUTO_TASK_KEYS.accounting;
    const advisorUid = typeof currentUser !== 'undefined' ? (currentUser?.id || '') : '';

    let existing = Array.isArray(db?.adminTasks)
      ? db.adminTasks.find(t => t && t.template_key === tplKey && Number(t.fiscal_year) === fy && Boolean(t.advisor_only)) || null
      : null;

    if (!existing) {
      const { data: rows } = await sb
        .from('admin_tasks')
        .select('*')
        .eq('template_key', tplKey)
        .eq('fiscal_year', fy)
        .eq('advisor_only', true)
        .order('updated_at', { ascending: false })
        .limit(1);
      if (Array.isArray(rows) && rows[0]) existing = rows[0];
    }

    const attemptSave = async curTask => {
      const merged = mergeAdvisorAutoSubtaskIntoTask(
        curTask,
        { item_key: itemKey, title, description, due_date: dueDate, phase, phase_label: phaseLabel },
        { kind, fiscalYear: fy, advisorUid, complete, noteAppend, removeIfOpen, reopen }
      );
      return persistAdvisorAutoTaskRow(merged, curTask, advisorUid);
    };

    let res = await attemptSave(existing);
    if (res.conflict && res.current) {
      res = await attemptSave(res.current);
    }
    if (res.error) throw new Error(res.error);
    return res.saved || null;
  } catch (err) {
    console.warn('[AdvisorAutoTask] sync skipped:', err?.message || err);
    return null;
  }
}

const ADVISOR_AUTO_MANAGED_PREFIXES = {
  accounting: ['acc_planned:', 'acc_reimb:'],
  docs: ['adv_lec_unpaid:', 'adv_col:']
};

const _advisorAutoSyncCache = {
  lastByYear: new Map(),
  inFlightByYear: new Map()
};

function normalizeLecturerMatchKey(str) {
  return String(str || '').normalize('NFKC').replace(/[\s\u3000・、,，。()（）]/g, '').toLowerCase();
}

function isLecturerHonorariumPlannedTx(tx, book = null, categoryMap = null) {
  if (!tx) return false;
  if (String(tx.status || 'confirmed') !== 'planned') return false;
  if (String(tx.entry_kind || 'normal') !== 'normal') return false;
  if (String(tx.type || '') !== 'expense') return false;
  if (book && String(book.book_type || '') === 'student_council_lecturer') return true;
  const catName = typeof categoryMap?.get === 'function'
    ? String(categoryMap.get(String(tx.category_id || '')) || '')
    : (categoryMap && typeof categoryMap === 'object' ? String(categoryMap[String(tx.category_id || '')] || '') : '');
  if (/謝礼/.test(catName)) return true;
  return /講師|謝礼/.test(String(tx.summary || ''));
}

function resolveNextLecturerVisitDate({
  lecturerName = '',
  plannedDates = [],
  calendarItems = [],
  lecturerProfiles = [],
  todayIso = ''
} = {}) {
  const today = /^\d{4}-\d{2}-\d{2}$/.test(String(todayIso || '').slice(0, 10))
    ? String(todayIso).slice(0, 10)
    : (typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10));
  const dateSet = new Set();
  for (const d of (Array.isArray(plannedDates) ? plannedDates : [])) {
    const iso = String(d || '').slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) dateSet.add(iso);
  }
  const cleanName = String(lecturerName || '').trim();
  const normFull = normalizeLecturerMatchKey(cleanName);
  const parts = cleanName.split(/[\s\u3000]+/).map(s => s.trim()).filter(Boolean);
  const normFamily = parts.length >= 1 ? normalizeLecturerMatchKey(parts[0]) : '';
  const matchedProfile = (Array.isArray(lecturerProfiles) ? lecturerProfiles : []).find(lp => {
    const lpName = normalizeLecturerMatchKey(lp?.name || lp?.displayName || '');
    return lpName && (lpName === normFull || (normFamily && lpName.startsWith(normFamily)));
  }) || null;
  const calMarks = String(matchedProfile?.calendarMark || '')
    .split(/[,、，/／|]/)
    .map(s => normalizeLecturerMatchKey(s))
    .filter(Boolean);

  if (normFull || normFamily || calMarks.length) {
    for (const ev of (Array.isArray(calendarItems) ? calendarItems : [])) {
      if (!ev || !ev.target_date) continue;
      const syncState = String(ev.sync_state || '');
      if (syncState === 'calendar_deleted' || syncState === 'ignored') continue;
      const evIso = String(ev.target_date).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(evIso)) continue;
      const hay = normalizeLecturerMatchKey(`${ev.summary ?? ev.title ?? ''} ${ev.description || ''}`);
      if (!hay) continue;
      const hitFull = normFull && normFull !== '（講師未指定）' && normFull !== '講師' && hay.includes(normFull);
      const hitFamily = normFamily && normFamily.length >= 2 && normFamily !== '（講師未指定）' && normFamily !== '講師' && hay.includes(normFamily);
      const hitMark = calMarks.some(mk => mk && hay.includes(mk));
      if (hitFull || hitFamily || hitMark) dateSet.add(evIso);
    }
  }

  const allDates = [...dateSet].sort();
  const upcoming = allDates.filter(d => d >= today);
  const nextDate = upcoming[0] || '';
  const past = allDates.filter(d => d < today);
  const lastPastDate = past.length ? past[past.length - 1] : '';
  return {
    nextDate,
    isFuture: Boolean(nextDate),
    lastPastDate,
    upcomingCount: upcoming.length,
    allDates
  };
}

function buildPendingAccountingAutoSubtasks({
  books = [],
  categories = [],
  transactions = [],
  fiscalYear = null
} = {}) {
  const fy = Number(fiscalYear) || getDefaultAccountingFiscalYear();
  const openBooks = (Array.isArray(books) ? books : []).filter(b => b && Number(b.fiscal_year) === fy && !b.is_closed);
  const bookMap = new Map(openBooks.map(b => [String(b.id), b]));
  const catMap = new Map((Array.isArray(categories) ? categories : []).filter(c => c && c.id).map(c => [String(c.id), String(c.name || '')]));
  const desired = [];
  const lecturerPlannedTxIds = new Set();

  for (const tx of (Array.isArray(transactions) ? transactions : [])) {
    if (!tx) continue;
    const bk = bookMap.get(String(tx.book_id || ''));
    if (!bk) continue;
    const isPlanned = String(tx.status || 'confirmed') === 'planned';
    if (isPlanned) {
      if (isLecturerHonorariumPlannedTx(tx, bk, catMap)) {
        lecturerPlannedTxIds.add(String(tx.id));
        continue;
      }
      desired.push({
        item_key: `acc_planned:${bk.id}:${tx.id}`,
        title: `[支払予定] ${bk.name}：${tx.summary}（${fmtYen(tx.amount)}円）確定`,
        description: `会計ブック：${bk.name}\n日付：${tx.transaction_date}${tx.counterparty ? `\n相手先：${tx.counterparty}` : ''}`,
        due_date: tx.transaction_date ? String(tx.transaction_date).slice(0, 10) : '',
        phase: 'planned',
        phase_label: '⏳ 支払・入金予定の確定'
      });
      continue;
    }
    const isPendingAdv = String(tx.entry_kind || 'normal') === 'normal'
      && String(tx.type || '') === 'expense'
      && String(tx.payment_method || '') === 'advisor_advance'
      && String(tx.reimbursement_status || '') === 'pending';
    if (isPendingAdv) {
      desired.push({
        item_key: `acc_reimb:${bk.id}:${tx.id}`,
        title: `[立替精算] ${bk.name}：${tx.summary}（${fmtYen(tx.amount)}円）精算`,
        description: `会計ブック：${bk.name}\n日付：${tx.transaction_date}${tx.counterparty ? `\n相手先：${tx.counterparty}` : ''}`,
        due_date: tx.transaction_date ? String(tx.transaction_date).slice(0, 10) : '',
        phase: 'reimb',
        phase_label: '💳 顧問立替の精算'
      });
    }
  }
  return { desired, lecturerPlannedTxIds };
}

function buildPendingDocsAutoSubtasks({
  plannedLecturerTxs = [],
  books = [],
  collections = [],
  calendarItems = [],
  lecturerProfiles = [],
  todayIso = ''
} = {}) {
  const bookMap = new Map((Array.isArray(books) ? books : []).filter(b => b && b.id).map(b => [String(b.id), b]));
  const allPlannedDatesByLecturer = new Map();
  const groupMap = new Map();

  for (const tx of (Array.isArray(plannedLecturerTxs) ? plannedLecturerTxs : [])) {
    if (!tx || String(tx.status || 'confirmed') !== 'planned') continue;
    const name = String(tx.counterparty || '').trim() || '講師';
    const bookId = tx.book_id ? String(tx.book_id) : '';
    const txDate = String(tx.transaction_date || '').slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(txDate)) {
      if (!allPlannedDatesByLecturer.has(name)) allPlannedDatesByLecturer.set(name, []);
      allPlannedDatesByLecturer.get(name).push(txDate);
    }
    const gKey = `${bookId || 'any'}::${name}`;
    if (!groupMap.has(gKey)) {
      const bObj = bookId ? (bookMap.get(bookId) || null) : null;
      groupMap.set(gKey, {
        bookId: bookId || 'any',
        bookName: bObj ? String(bObj.name || '') : '',
        name,
        count: 0,
        total: 0,
        dates: [],
        minDate: ''
      });
    }
    const g = groupMap.get(gKey);
    g.count += 1;
    g.total += Math.max(0, Math.round(Number(tx.amount) || 0));
    if (/^\d{4}-\d{2}-\d{2}$/.test(txDate)) {
      g.dates.push(txDate);
      if (!g.minDate || txDate < g.minDate) g.minDate = txDate;
    }
  }

  const desired = [];
  for (const g of groupMap.values()) {
    const visitInfo = resolveNextLecturerVisitDate({
      lecturerName: g.name,
      plannedDates: allPlannedDatesByLecturer.get(g.name) || g.dates,
      calendarItems,
      lecturerProfiles,
      todayIso
    });
    const dueDate = visitInfo.nextDate || visitInfo.lastPastDate || g.minDate || '';
    const sortedDates = [...new Set(g.dates)].sort();
    const headDates = sortedDates.slice(0, 6).map(d => {
      const parts = d.split('-');
      return `${Number(parts[1])}/${Number(parts[2])}`;
    }).join(', ');
    const moreLabel = sortedDates.length > 6 ? ` 他${sortedDates.length - 6}日` : '';
    const descLines = [
      g.bookName ? `会計ブック：${g.bookName}` : '',
      `未払い：${g.count}件 / 計${fmtYen(g.total)}円`,
      sortedDates.length ? `対象日：${headDates}${moreLabel}` : '',
      visitInfo.nextDate
        ? `次回来校日：${visitInfo.nextDate}`
        : `次回来校日：未登録${(visitInfo.lastPastDate || g.minDate) ? `（最終予定 ${visitInfo.lastPastDate || g.minDate}）` : ''}`
    ].filter(Boolean);
    desired.push({
      item_key: `adv_lec_unpaid:${g.bookId}:${g.name}`,
      title: `[講師謝礼精算] ${g.name}（${g.bookName ? `${g.bookName}・` : ''}未払${g.count}件 / 計${fmtYen(g.total)}円）`,
      description: descLines.join('\n'),
      due_date: dueDate,
      phase: 'lecturer',
      phase_label: '🎓 講師謝礼・領収書',
      reopen: true
    });
  }

  for (const col of (Array.isArray(collections) ? collections : [])) {
    if (!col || !col.id || col.linked_accounting_tx_id) continue;
    desired.push({
      item_key: `adv_col:${col.id}`,
      title: `[徴収管理] ${col.title || '徴収シート'}（回収＆会計記帳）`,
      description: col.event_date ? `予定・実施日：${String(col.event_date).slice(0, 10)}` : '',
      due_date: col.event_date ? String(col.event_date).slice(0, 10) : '',
      phase: 'collection',
      phase_label: '💰 徴収管理'
    });
  }

  return desired;
}

function reconcileAdvisorAutoWorkflowTask(existingTask, desiredSubSpecs = [], opts = {}) {
  const fy = Number(opts.fiscalYear || existingTask?.fiscal_year) || getDefaultAccountingFiscalYear();
  const kind = opts.kind === 'docs' ? 'docs' : 'accounting';
  const advisorUid = String(opts.advisorUid || '').trim();
  const nowIso = String(opts.nowIso || new Date().toISOString());
  const managedPrefixes = Array.isArray(opts.managedPrefixes) && opts.managedPrefixes.length
    ? opts.managedPrefixes
    : (ADVISOR_AUTO_MANAGED_PREFIXES[kind] || []);
  const autoCompleteMissing = opts.autoCompleteMissing !== false;
  const specs = (Array.isArray(desiredSubSpecs) ? desiredSubSpecs : []).filter(s => s && String(s.item_key || '').trim());

  const isManagedKey = ik => {
    const k = String(ik || '').trim();
    return Boolean(k) && managedPrefixes.some(p => k.startsWith(p));
  };
  const shouldRemoveObsolete = sub => {
    const fn = opts.removeObsoleteKeys;
    if (typeof fn === 'function') return Boolean(fn(sub));
    if (fn instanceof Set) return fn.has(String(sub?.item_key || '').trim());
    return false;
  };
  const appendNoteUnique = (cur, add) => {
    const cleanAdd = String(add || '').trim();
    if (!cleanAdd) return String(cur || '');
    const curStr = String(cur || '').trim();
    if (curStr.includes(cleanAdd)) return curStr;
    return curStr ? `${curStr}\n${cleanAdd}` : cleanAdd;
  };

  if (!existingTask && specs.length === 0) {
    return { task: null, changed: false, isNew: false };
  }

  const isNew = !existingTask;
  const meta = buildAdvisorAutoTaskContainerMeta(kind, fy);
  const baseTask = existingTask
    ? {
        ...existingTask,
        advisor_only: true,
        subtasks: Array.isArray(existingTask.subtasks)
          ? existingTask.subtasks.map(s => (s && typeof s === 'object' ? { ...s, advisor_only: true } : s)).filter(Boolean)
          : []
      }
    : {
        id: String(opts.newTaskId || `atask_auto_${kind}_${fy}_${Math.random().toString(36).slice(2, 8)}`),
        ...meta,
        event_id: null,
        event_ids: [],
        due_date: null,
        priority: 'normal',
        assignee_ids: advisorUid ? [advisorUid] : [],
        subtasks: [],
        status: 'open',
        completed_by: null,
        completed_at: null,
        require_submission: false,
        submission_prompt: '',
        submission_note: '',
        submission_url: '',
        verified_by: null,
        verified_at: null,
        advisor_comment: '',
        advisor_only: true
      };

  const subs = [...baseTask.subtasks];
  const desiredMap = new Map(specs.map(s => [String(s.item_key).trim(), s]));
  let changed = false;

  // 1. 既存サブタスクの更新・旧重複削除・処理済みの自動完了
  for (let i = subs.length - 1; i >= 0; i--) {
    const cur = { ...subs[i], advisor_only: true };
    const ik = String(cur.item_key || '').trim();
    if (!isManagedKey(ik)) continue;

    if (desiredMap.has(ik)) {
      const spec = desiredMap.get(ik);
      const cleanTitle = String(spec.title || '').trim();
      const cleanDue = spec.due_date ? String(spec.due_date).slice(0, 10) : '';
      const cleanDesc = String(spec.description ?? '').trim();
      const cleanPhase = String(spec.phase || '').trim();
      const cleanPhaseLabel = String(spec.phase_label || '').trim();
      const wantReopen = Boolean(spec.reopen) && Boolean(cur.done);
      const nextDone = wantReopen ? false : Boolean(cur.done);
      const nextTitle = (cur.done && !wantReopen) ? cur.title : (cleanTitle || cur.title);
      const nextDue = (cur.done && !wantReopen) ? (cur.due_date || cleanDue) : cleanDue;
      const nextDesc = (cur.done && !wantReopen) ? String(cur.description || '') : (cleanDesc || String(cur.description || ''));
      if (
        nextDone !== Boolean(cur.done) ||
        nextTitle !== String(cur.title || '') ||
        String(nextDue || '') !== String(cur.due_date || '') ||
        nextDesc !== String(cur.description || '') ||
        (cleanPhase && cleanPhase !== String(cur.phase || '')) ||
        (cleanPhaseLabel && cleanPhaseLabel !== String(cur.phase_label || ''))
      ) {
        cur.done = nextDone;
        if (wantReopen) {
          cur.done_by = '';
          cur.done_at = null;
        }
        cur.title = nextTitle;
        cur.due_date = nextDue || null;
        cur.description = nextDesc;
        if (cleanPhase) cur.phase = cleanPhase;
        if (cleanPhaseLabel) cur.phase_label = cleanPhaseLabel;
        subs[i] = cur;
        changed = true;
      }
      desiredMap.delete(ik);
    } else if (!cur.done) {
      if (shouldRemoveObsolete(cur)) {
        subs.splice(i, 1);
        changed = true;
      } else if (autoCompleteMissing) {
        cur.done = true;
        if (!cur.done_by) cur.done_by = advisorUid;
        if (!cur.done_at) cur.done_at = nowIso;
        cur.description = appendNoteUnique(cur.description, '✓ 自動同期により完了（元データ処理済）');
        subs[i] = cur;
        changed = true;
      }
    }
  }

  // 2. 新規サブタスクの追加
  for (const spec of desiredMap.values()) {
    const cleanTitle = String(spec.title || '').trim();
    if (!cleanTitle) continue;
    const cleanDue = spec.due_date ? String(spec.due_date).slice(0, 10) : '';
    subs.push({
      id: String(spec.id || `sub_auto_${Math.random().toString(36).slice(2, 9)}`),
      item_key: String(spec.item_key).trim(),
      title: cleanTitle,
      description: String(spec.description ?? '').trim(),
      due_date: cleanDue || null,
      phase: String(spec.phase || '').trim(),
      phase_label: String(spec.phase_label || '').trim(),
      done: false,
      assignee_ids: advisorUid ? [advisorUid] : [],
      assignee_id: advisorUid || '',
      done_by: '',
      done_at: null,
      require_submission: false,
      submission_prompt: '',
      submission_note: '',
      submission_url: '',
      verified_by: '',
      verified_at: null,
      advisor_comment: '',
      advisor_only: true
    });
    changed = true;
  }

  if (!changed) {
    return { task: existingTask, changed: false, isNew: false };
  }

  baseTask.subtasks = subs.map(s => ({ ...s, advisor_only: true }));
  const undoneSubs = baseTask.subtasks.filter(s => !s.done);
  if (undoneSubs.length > 0) {
    baseTask.status = 'open';
    baseTask.completed_by = null;
    baseTask.completed_at = null;
    const minDue = undoneSubs
      .map(s => String(s.due_date || '').slice(0, 10))
      .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort()[0];
    baseTask.due_date = minDue || null;
  } else {
    baseTask.status = 'done';
    baseTask.due_date = null;
    baseTask.completed_by = baseTask.completed_by || advisorUid || null;
    baseTask.completed_at = baseTask.completed_at || nowIso;
  }

  return { task: baseTask, changed: true, isNew };
}

async function saveReconciledAdvisorAutoTask(kind, fiscalYear, desiredSubSpecs, opts = {}) {
  try {
    if (typeof isAdvisor !== 'function' || !isAdvisor() || !sb) return { saved: null, changed: false };
    const fy = Number(fiscalYear) || getDefaultAccountingFiscalYear();
    const tplKey = kind === 'docs' ? ADVISOR_AUTO_TASK_KEYS.docs : ADVISOR_AUTO_TASK_KEYS.accounting;
    const advisorUid = typeof currentUser !== 'undefined' ? (currentUser?.id || '') : '';

    let existing = Array.isArray(db?.adminTasks)
      ? db.adminTasks.find(t => t && t.template_key === tplKey && Number(t.fiscal_year) === fy && Boolean(t.advisor_only)) || null
      : null;

    if (!existing) {
      const { data: rows } = await sb
        .from('admin_tasks')
        .select('*')
        .eq('template_key', tplKey)
        .eq('fiscal_year', fy)
        .eq('advisor_only', true)
        .order('updated_at', { ascending: false })
        .limit(1);
      if (Array.isArray(rows) && rows[0]) existing = rows[0];
    }

    const attemptSave = async curTask => {
      const merged = reconcileAdvisorAutoWorkflowTask(curTask, desiredSubSpecs, {
        ...opts,
        kind,
        fiscalYear: fy,
        advisorUid
      });
      return persistAdvisorAutoTaskRow(merged, curTask, advisorUid);
    };

    let res = await attemptSave(existing);
    if (res.conflict && res.current) {
      res = await attemptSave(res.current);
    }
    if (res.error) throw new Error(res.error);
    return { saved: res.saved || null, changed: Boolean(!res.skipped && res.saved) };
  } catch (err) {
    console.warn('[AdvisorAutoTask] reconcile skipped:', err?.message || err);
    return { saved: null, changed: false };
  }
}

async function autoSyncAdvisorOpsTasksIfNeeded({
  fiscalYear = null,
  force = false,
  source = '',
  accountingData = null,
  docsData = null
} = {}) {
  if (typeof isAdvisor !== 'function' || !isAdvisor() || !sb) return { synced: false, changed: false };
  const fy = Number(fiscalYear) || Number(typeof ACC_STATE === 'object' ? ACC_STATE.selectedYear : 0) || getDefaultAccountingFiscalYear();
  const modeKey = `${fy}:${accountingData ? 'acc' : (docsData ? 'doc' : 'all')}`;

  if (_advisorAutoSyncCache.inFlightByYear.has(modeKey)) {
    return _advisorAutoSyncCache.inFlightByYear.get(modeKey);
  }
  const lastAt = _advisorAutoSyncCache.lastByYear.get(modeKey) || 0;
  if (!force && lastAt && (Date.now() - lastAt) < 45000) {
    return { synced: false, changed: false, skippedCooldown: true };
  }

  const job = (async () => {
    try {
      let accChanged = false;
      let docsChanged = false;
      let bothSynced = false;
      const todayIso = typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
      const fyStart = `${fy}-04-01`;
      const fyEnd = `${fy + 1}-03-31`;

      const parseLecturerProfilesFromSettings = settings => {
        const out = [];
        const rawList = Array.isArray(settings?.lecturer_profiles) ? settings.lecturer_profiles : [];
        rawList.forEach(p => {
          if (p && p.name) out.push({ name: String(p.name).trim(), calendarMark: String(p.calendarMark || p.calendar_mark || '').trim() });
        });
        if (typeof db !== 'undefined' && Array.isArray(db?.members)) {
          db.members.forEach(m => {
            if (!m || !['trainer', 'accompanist', 'conductor'].includes(String(m.role || ''))) return;
            const name = String(m.nickname || m.display_name || '').trim();
            if (!name) return;
            if (!out.some(x => x.name === name)) {
              out.push({ name, calendarMark: String(m.calendar_mark || '').trim() });
            }
          });
        }
        return out;
      };

      const isObsoleteOldLecturerKey = sub => /^adv_lec_unpaid:\d{4}-\d{2}:/.test(String(sub?.item_key || '').trim());

      if (accountingData) {
        const { desired, lecturerPlannedTxIds } = buildPendingAccountingAutoSubtasks({
          books: accountingData.books || [],
          categories: accountingData.categories || [],
          transactions: accountingData.transactions || [],
          fiscalYear: fy
        });
        const accRes = await saveReconciledAdvisorAutoTask('accounting', fy, desired, {
          managedPrefixes: ADVISOR_AUTO_MANAGED_PREFIXES.accounting,
          removeObsoleteKeys: sub => {
            const ik = String(sub?.item_key || '').trim();
            if (!ik.startsWith('acc_planned:')) return false;
            const parts = ik.split(':');
            const txId = parts.length >= 3 ? parts.slice(2).join(':') : (parts[1] || '');
            return lecturerPlannedTxIds.has(txId);
          }
        });
        accChanged = accRes.changed;
        // 会計のみ読込時でも、講師謝礼予定の更新（確定・新規・削除）があれば docs 側も整合
        if (lecturerPlannedTxIds.size > 0 || ['tx_save', 'tx_confirm', 'tx_delete', 'proposal_save'].includes(source)) {
          const openBooks = (accountingData.books || []).filter(b => b && Number(b.fiscal_year) === fy && !b.is_closed);
          const bookMap = new Map(openBooks.map(b => [String(b.id), b]));
          const catMap = new Map((accountingData.categories || []).filter(c => c && c.id).map(c => [String(c.id), String(c.name || '')]));
          const plannedLecTxs = (accountingData.transactions || []).filter(tx => {
            const bk = bookMap.get(String(tx?.book_id || ''));
            return bk && isLecturerHonorariumPlannedTx(tx, bk, catMap);
          });
          const [colRes, setRes, calRes] = await Promise.all([
            sb.from('advisor_collections').select('id, title, event_date, linked_accounting_tx_id').eq('fiscal_year', fy).is('linked_accounting_tx_id', null).then(r => r, () => ({ data: [] })),
            sb.from('advisor_office_settings').select('lecturer_profiles, lecturer_names').eq('fiscal_year', fy).maybeSingle().then(r => r, () => ({ data: null })),
            sb.from('calendar_sync_items').select('id, target_date, summary, description, sync_state').gte('target_date', fyStart).lte('target_date', fyEnd).limit(1200).then(r => r, () => ({ data: [] }))
          ]);
          const lecProfiles = parseLecturerProfilesFromSettings(setRes?.data || null);
          const desiredDocs = buildPendingDocsAutoSubtasks({
            plannedLecturerTxs: plannedLecTxs,
            books: openBooks,
            collections: Array.isArray(colRes?.data) ? colRes.data : [],
            calendarItems: Array.isArray(calRes?.data) ? calRes.data : [],
            lecturerProfiles: lecProfiles,
            todayIso
          });
          const docsRes = await saveReconciledAdvisorAutoTask('docs', fy, desiredDocs, {
            managedPrefixes: ADVISOR_AUTO_MANAGED_PREFIXES.docs,
            removeObsoleteKeys: isObsoleteOldLecturerKey
          });
          docsChanged = docsRes.changed;
          bothSynced = true;
        }
      } else if (docsData) {
        const lecProfiles = parseLecturerProfilesFromSettings(docsData.settings || null);
        const desiredDocs = buildPendingDocsAutoSubtasks({
          plannedLecturerTxs: docsData.plannedLecturerTxs || [],
          books: docsData.books || [],
          collections: docsData.collections || [],
          calendarItems: docsData.calendarItems || [],
          lecturerProfiles: lecProfiles,
          todayIso
        });
        const docsRes = await saveReconciledAdvisorAutoTask('docs', fy, desiredDocs, {
          managedPrefixes: ADVISOR_AUTO_MANAGED_PREFIXES.docs,
          removeObsoleteKeys: isObsoleteOldLecturerKey
        });
        docsChanged = docsRes.changed;
      } else {
        // フル同期（事務タスク画面表示時など）：1ラウンドで最小限の未処理データのみ取得
        const [booksRes, colRes, setRes, calRes] = await Promise.all([
          sb.from('accounting_books').select('id, fiscal_year, book_type, name, is_closed').eq('fiscal_year', fy).eq('is_closed', false).then(r => r, () => ({ data: [] })),
          sb.from('advisor_collections').select('id, title, event_date, linked_accounting_tx_id').eq('fiscal_year', fy).is('linked_accounting_tx_id', null).then(r => r, () => ({ data: [] })),
          sb.from('advisor_office_settings').select('lecturer_profiles, lecturer_names').eq('fiscal_year', fy).maybeSingle().then(r => r, () => ({ data: null })),
          sb.from('calendar_sync_items').select('id, target_date, summary, description, sync_state').gte('target_date', fyStart).lte('target_date', fyEnd).limit(1200).then(r => r, () => ({ data: [] }))
        ]);
        const openBooks = Array.isArray(booksRes?.data) ? booksRes.data : [];
        const bookIds = openBooks.map(b => b.id).filter(Boolean);
        let categories = [];
        let transactions = [];
        if (bookIds.length) {
          const [catRes, txRes] = await Promise.all([
            sb.from('accounting_categories').select('id, book_id, type, name').in('book_id', bookIds).then(r => r, () => ({ data: [] })),
            sb.from('accounting_transactions')
              .select('id, book_id, category_id, transaction_date, type, status, entry_kind, amount, summary, counterparty, payment_method, reimbursement_status')
              .in('book_id', bookIds)
              .or('status.eq.planned,reimbursement_status.eq.pending')
              .limit(2000)
              .then(r => r, () => ({ data: [] }))
          ]);
          categories = Array.isArray(catRes?.data) ? catRes.data : [];
          transactions = Array.isArray(txRes?.data) ? txRes.data : [];
        }
        const { desired: desiredAcc, lecturerPlannedTxIds } = buildPendingAccountingAutoSubtasks({
          books: openBooks,
          categories,
          transactions,
          fiscalYear: fy
        });
        const bookMap = new Map(openBooks.map(b => [String(b.id), b]));
        const catMap = new Map(categories.filter(c => c && c.id).map(c => [String(c.id), String(c.name || '')]));
        const plannedLecTxs = transactions.filter(tx => {
          const bk = bookMap.get(String(tx?.book_id || ''));
          return bk && isLecturerHonorariumPlannedTx(tx, bk, catMap);
        });
        const lecProfiles = parseLecturerProfilesFromSettings(setRes?.data || null);
        const desiredDocs = buildPendingDocsAutoSubtasks({
          plannedLecturerTxs: plannedLecTxs,
          books: openBooks,
          collections: Array.isArray(colRes?.data) ? colRes.data : [],
          calendarItems: Array.isArray(calRes?.data) ? calRes.data : [],
          lecturerProfiles: lecProfiles,
          todayIso
        });
        const [accRes, docsRes] = await Promise.all([
          saveReconciledAdvisorAutoTask('accounting', fy, desiredAcc, {
            managedPrefixes: ADVISOR_AUTO_MANAGED_PREFIXES.accounting,
            removeObsoleteKeys: sub => {
              const ik = String(sub?.item_key || '').trim();
              if (!ik.startsWith('acc_planned:')) return false;
              const parts = ik.split(':');
              const txId = parts.length >= 3 ? parts.slice(2).join(':') : (parts[1] || '');
              return lecturerPlannedTxIds.has(txId);
            }
          }),
          saveReconciledAdvisorAutoTask('docs', fy, desiredDocs, {
            managedPrefixes: ADVISOR_AUTO_MANAGED_PREFIXES.docs,
            removeObsoleteKeys: isObsoleteOldLecturerKey
          })
        ]);
        accChanged = accRes.changed;
        docsChanged = docsRes.changed;
        bothSynced = true;
      }

      const nowMs = Date.now();
      _advisorAutoSyncCache.lastByYear.set(modeKey, nowMs);
      if (bothSynced) {
        _advisorAutoSyncCache.lastByYear.set(`${fy}:all`, nowMs);
        _advisorAutoSyncCache.lastByYear.set(`${fy}:acc`, nowMs);
        _advisorAutoSyncCache.lastByYear.set(`${fy}:doc`, nowMs);
      }
      return { synced: true, changed: Boolean(accChanged || docsChanged), accChanged, docsChanged };
    } catch (err) {
      console.warn('[AdvisorAutoSync] failed:', err?.message || err);
      return { synced: false, changed: false, error: err?.message || String(err) };
    } finally {
      _advisorAutoSyncCache.inFlightByYear.delete(modeKey);
    }
  })();

  _advisorAutoSyncCache.inFlightByYear.set(modeKey, job);
  return job;
}

async function syncAllPendingAccountingTasks(fiscalYear, opts = {}) {
  if (!ensureAdvisorAccessForAccounting() || !sb) return { count: 0, changed: false };
  const fy = Number(fiscalYear) || Number(ACC_STATE.selectedYear) || getDefaultAccountingFiscalYear();
  const { desired, lecturerPlannedTxIds } = buildPendingAccountingAutoSubtasks({
    books: ACC_STATE.books || [],
    categories: ACC_STATE.categories || [],
    transactions: ACC_STATE.transactions || [],
    fiscalYear: fy
  });
  const res = await autoSyncAdvisorOpsTasksIfNeeded({
    fiscalYear: fy,
    force: opts?.force !== false,
    source: opts?.source || 'sync_all_accounting',
    accountingData: {
      books: ACC_STATE.books || [],
      categories: ACC_STATE.categories || [],
      transactions: ACC_STATE.transactions || []
    }
  });
  return { count: desired.length + lecturerPlannedTxIds.size, changed: Boolean(res?.changed) };
}

if (typeof window !== 'undefined') {
  window.ADVISOR_AUTO_TASK_KEYS = ADVISOR_AUTO_TASK_KEYS;
  window.resolveAdvisorAutoTaskLink = resolveAdvisorAutoTaskLink;
  window.syncAdvisorAutoWorkflowTask = syncAdvisorAutoWorkflowTask;
  window.syncAllPendingAccountingTasks = syncAllPendingAccountingTasks;
  window.autoSyncAdvisorOpsTasksIfNeeded = autoSyncAdvisorOpsTasksIfNeeded;
  window.isLecturerHonorariumPlannedTx = isLecturerHonorariumPlannedTx;
}

if (typeof globalThis !== 'undefined') {
  globalThis.ChoirPure = Object.assign(globalThis.ChoirPure || {}, {
    ACCOUNTING_BOOK_TYPES,
    ACCOUNTING_BOOK_TEMPLATES,
    ADVISOR_AUTO_TASK_KEYS,
    buildAdvisorAutoTaskContainerMeta,
    mergeAdvisorAutoSubtaskIntoTask,
    resolveAdvisorAutoTaskLink,
    isLecturerHonorariumPlannedTx,
    resolveNextLecturerVisitDate,
    buildPendingAccountingAutoSubtasks,
    buildPendingDocsAutoSubtasks,
    reconcileAdvisorAutoWorkflowTask,
    normalizeAccountingTemplateCategory,
    requiresAccountingVoucherDocument,
    sortAccountingBooksParentsFirst,
    resolveAccountingProposalAction,
    buildAccountingProposalWalletOptions,
    getAvailableAccountingYears,
    formatAccountingVoucherNo,
    suggestNextAccountingVoucherNo,
    buildAccountingRenumberPlan,
    computeAccountingSummary,
    computeAccountingCategoryBreakdown,
    buildAccountingLedgerRows,
    buildAccountingSummaryCsv,
    buildAccountingLedgerCsv,
    computeParentFeeSimulation,
    buildParentFeeScenarios,
    buildSettlementReportHTML,
    buildLedgerReportHTML
  });
}
