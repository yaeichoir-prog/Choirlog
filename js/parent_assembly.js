/** ChoirLog Parent Assembly Document Module */
// ============================================================================
// ChoirLog 顧問専用「保護者会 定期総会資料 作成・出力」モジュール [v20.141]
// ============================================================================
// 配置先：js/parent_assembly.js（TAB_SCRIPT_DEPS.advisorDocs で advisor_docs.js の後に読込）
// セキュリティ方針：
//   - 本コードには役員名・生徒名・担当者名・学校固有名・実会計金額等を一切含めない
//   - 全データは顧問限定RLS（public.is_advisor()）保護下の advisor_documents のみ利用
//   - すべてのユーザー入力文字列は HTML エスケープして描画
// ============================================================================

const PA_SCHOOL_EXPENSE_LABELS = [
  '定期演奏会会場費',
  '定期演奏会経費',
  '練習会場等',
  '会費・参加費',
  '交流費',
  '楽譜費',
  '交通・通信費',
  '謝礼',
  '雑費'
];

const PA_DEFAULT_BYLAWS_TEMPLATE = `{{SCHOOL_NAME}}{{CLUB_NAME}}保護者会会則

第1条【名称】
本会は、{{SCHOOL_NAME}}{{CLUB_NAME}}保護者会（以下「保護者会」という）と称する。

第2条【目的】
合唱を通じた部員同士の親睦や感性・技術の向上、健全なる精神の育成および部の活躍・発展のための支援を目的とする。

第3条【会員の構成】
本会の会員の構成は、次の通りとする。
1. 正会員：部員保護者またはそれに代わる者
2. 援助会員：部員の卒業生・正会員OB・会が認める支援者
3. 顧問：{{CLUB_NAME}}顧問

第4条【事務局】
本会の事務局は、{{SCHOOL_NAME}}内に置く。

第5条【事業】
本会は、第2条の目的を達成するため、次の事業を行う。
1. 部の運営上必要なことの援助
2. 部の演奏会等における応援
3. 部の活動に必要な物品の充実
4. 会員相互の親睦と教養を高めるために必要な事項
5. その他、部の目的達成に必要な事項

第6条【役員】
本会に次の役員を置く。ただし、代表が必要と認めるときは、複数配置することができるものとし、会計と会計監査は、他の役員を兼ねることはできない。
1. 代表
2. 副代表
3. 会計
4. 会計監査

第7条【役員の任務】
1. 代表は本会を代表し、会の総括、顧問との連絡等を行う。
2. 副代表は代表を補佐し、会の総括補助を行う（支援事業の運営、連絡通信、名簿管理等）。
3. 会計は、会費の出納管理等を行う。
4. 会計監査は、本会の会計処理の監査等を行う。

第8条【役員の選出】
1. 役員は原則として2年次生の保護者とする。ただし、特に事情がある場合はこの限りではない。
2. 代表は顧問の推薦、その他の役員は代表の推薦によって決定し、会員に発表される。
3. 役員に欠員が生じた場合の後任者は、代表が選出する。

第9条【役員の任期】
1. 役員の任期は毎年定期総会終了後より翌年定期総会迄の1年間とする。
2. 役員に欠員が生じた場合の後任者の任期は、前任者の残任期間とする。

第10条【会議等】
1. 定期総会は毎年1回代表が招集し開催する。
2. 臨時総会は、会員の過半数の請求があった時、または代表が必要とした時に代表が招集する。なお、緊急の場合、書面等での開催も可とする。
3. 役員会議は、役員の過半数の請求があった場合、または代表が必要とした時に開催する。
4. 会議の議決は、出席人数および委任状の過半数を必要とする。

第11条【会費】
1. 本会の経費は、会費及び寄付金とし、部活動支援費及び保護者会活動費に充てる。
2. 会費は正会員より徴収し、1・2年次生は年額12,000円、3年次生は活動の実情にあわせた額とする。
3. 援助会員は寄付金とし、その額は任意とする。

第12条【負担金】
特別、負担金の必要があると役員会議が認めた場合には、これを会員に求めることがある。

第13条【会費等の返納】
1. 既納の会費及びその他の負担金は、部員が退部した場合においても返納しない。
2. 期中に入部した場合の負担金は、年額を月割で計算した金額とする。

第14条【会計年度】
1. 本会の会計年度は4月1日に始まり翌年の3月31日までとする。
2. 定期総会において会計が会計報告を行う。

第15条【委任状の提出】
やむを得ない事情により定期総会に出席できない場合は、委任状の提出をもって、総会への出席及び議事承認を行ったものとする。

第16条【個人情報の保護】
本会が保有する個人情報については、第2条の目的以外には使用しないものとする。

第17条【会則の改正】
本会の会則を改正するには、役員会議の決議を経て、定期総会の決議を必要とする。

第18条【細則】
1. 本会の運営に関する必要な細則は、この規約に反しない限りにおいて役員会議の決議を経て定めることができる。
2. 役員会議は、細則を制定または改定した場合、その結果を次期総会において報告しなければならない。

・交通費に関する細則
本会は、役員会議出席に関わる交通費を支給する。
定期総会など、会員全員が出席となる会は対象としない。

・慶弔費に関する細則
本会は、会員、部員、顧問の慶弔等について次の通り支出ができるものとする。
(1) 顧問の結婚など慶事の場合は、祝い金もしくは相応の記念品を贈る。
(2) 弔事があった場合は、次に相当する弔慰金を贈る。
  ① 会員、部員、顧問の死亡の場合　5,000円
  ② 顧問の配偶者死亡の場合　3,000円
(3) 顧問の退任、転任の際には、花束もしくは相応の記念品を贈る。
(4) 上記のほか、本会において慶賀、激励、見舞い、弔意を適当と認める場合が生じた時は、役員会議で協議の結果、祝賀金、記念品、見舞い金、又は弔慰金を贈ることができる。

付則
この会則は制定日より実施する。`;

const PA_SECTION_TABS = [
  { id: 'cover', label: '① 表紙・次第' },
  { id: 'activity', label: '② 活動報告・計画' },
  { id: 'settlement', label: '③ 決算報告' },
  { id: 'schoolSheet', label: '④ 学校活動費比較' },
  { id: 'budget', label: '⑤ 予算案' },
  { id: 'officers', label: '⑥ 役員紹介' },
  { id: 'bylaws', label: '⑦ 会則・細則' }
];

// ----------------------------------------------------------------------------
// 1. 純粋関数（和暦・デフォルト生成・計算・年度送り・HTML生成）
// ----------------------------------------------------------------------------

function paEsc(value) {
  if (typeof esc === 'function') return esc(value);
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));
}

function paFmt(n) {
  return Math.round(Number(n) || 0).toLocaleString('ja-JP');
}

function paToNum(v, fallback = 0) {
  if (v === '' || v === null || v === undefined) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : fallback;
}

function paToNullableNum(v) {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function toReiwaYearLabel(fy) {
  const y = paToNum(fy, typeof getDefaultAdvisorFiscalYear === 'function' ? getDefaultAdvisorFiscalYear() : new Date().getFullYear());
  const reiwa = y - 2018;
  if (reiwa >= 1) {
    return `令和${reiwa === 1 ? '元' : reiwa}年度`;
  }
  return `${y}年度`;
}

function formatDiffTriangle(diff) {
  const n = Math.round(Number(diff) || 0);
  if (n < 0) return `△ ${Math.abs(n).toLocaleString('ja-JP')}`;
  return n.toLocaleString('ja-JP');
}

function createDefaultParentAssemblyDraft(fy, settings = {}) {
  const curFy = paToNum(fy, typeof getDefaultAdvisorFiscalYear === 'function' ? getDefaultAdvisorFiscalYear() : new Date().getFullYear());
  const prevFy = curFy - 1;
  const curReiwa = toReiwaYearLabel(curFy);
  const prevReiwa = toReiwaYearLabel(prevFy);
  const curCalYear = curReiwa.replace('年度', '年');
  const prevCalYear = prevReiwa.replace('年度', '年');
  const curNextCalYear = toReiwaYearLabel(curFy + 1).replace('年度', '年');
  const prevNextCalYear = toReiwaYearLabel(prevFy + 1).replace('年度', '年');
  const clubName = String(settings?.club_name || '合唱部').trim() || '合唱部';
  const schoolName = String(settings?.school_name || '').trim();
  const todayIso = typeof advTodayIso === 'function'
    ? advTodayIso()
    : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);

  return {
    fiscalYear: curFy,
    docDate: todayIso,
    schoolName,
    clubName,
    meetingTitle: `${clubName}保護者会　定期総会`,
    meetingDateText: `${curCalYear}6月〇日（土）　11：30〜12：30`,
    meetingVenue: '音楽室',
    agendaItems: [
      `${prevReiwa}　活動報告、${curReiwa}　活動計画案`,
      `${prevReiwa}　決算報告、会計監査報告、${curReiwa}　予算案`,
      `${curReiwa}　役員紹介`
    ],
    introItems: [
      '顧問自己紹介、今後の活動計画、連絡事項',
      '保護者自己紹介'
    ],
    includeLogoBackCover: false,
    showClubLogo: false,
    attachedDocLabel: '添付資料　保護者会会則',
    activityReport: [
      { eraLabel: prevCalYear, monthText: '5月', content: '定期総会準備（活動報告・決算報告・会計監査・活動計画・予算案）' },
      { eraLabel: prevCalYear, monthText: '6月', content: `${prevReiwa}　保護者会定期総会` },
      { eraLabel: prevCalYear, monthText: '8月〜9月', content: '保護者会費集金（全期分）' },
      { eraLabel: prevNextCalYear, monthText: '3月〜4月', content: '新役員選出' },
      { eraLabel: prevNextCalYear, monthText: '3月', content: '定期演奏会差し入れ\n離退任される先生への花束贈呈' }
    ],
    activityPlan: [
      { eraLabel: curCalYear, monthText: '5月〜6月', content: '定期総会準備（活動報告・決算報告・会計監査・活動計画・予算案）' },
      { eraLabel: curCalYear, monthText: '6月', content: `${curReiwa}　保護者会定期総会` },
      { eraLabel: curCalYear, monthText: '8月', content: '保護者会費集金（全期分）' },
      { eraLabel: curNextCalYear, monthText: '2月〜3月', content: '新年度役員選出' },
      { eraLabel: curNextCalYear, monthText: '3月', content: '定期演奏会差し入れ\n離退任される先生への花束贈呈' }
    ],
    settlement: {
      prevCarryoverBudget: 0,
      prevCarryoverActual: 0,
      feeIncomeBudget: 0,
      feeIncomeActual: 0,
      feeIncomeNote: '',
      miscIncomeBudget: 0,
      miscIncomeActual: 0,
      miscIncomeNote: 'Tシャツ代、楽譜代等',
      studentCouncilBudget: 0,
      studentCouncilActual: 0,
      studentCouncilNote: '定期演奏会会場費補助、楽譜代',
      parentActivityBudget: 0,
      parentActivityNote: '',
      parentActivityItems: [
        { label: 'お菓子代', amount: 0, note: '定期演奏会お菓子代' },
        { label: 'お花代', amount: 0, note: '離退任先生方へお花代' },
        { label: '引き出し手数料', amount: 0, note: '' }
      ],
      schoolActivityBudget: 0,
      schoolActivityItems: PA_SCHOOL_EXPENSE_LABELS.map(label => ({ label, amount: 0, note: '' })),
      reserveBudget: 0,
      reserveActual: 0,
      reserveNote: '',
      treasurerName: '',
      auditorName: '',
      omitSealText: '（印影省略）',
      auditText: '監査の結果、上記の記載に誤りのないことを報告いたします。'
    },
    includeSchoolActivitySheet: true,
    schoolActivitySheet: {
      title: `学校活動費まとめ（${prevFy}年度決算・${curFy}年度予算案）`,
      incomeItems: [
        { label: '保護者会費（学校活動費）', prevActual: 0, prevNote: '含、定期演奏会会場費補助', nextBudget: 0, nextNote: '' },
        { label: '雑収入', prevActual: 0, prevNote: 'Tシャツ代、楽譜代', nextBudget: null, nextNote: 'その都度徴収（雑費と相殺）' },
        { label: '生徒会費より', prevActual: 0, prevNote: '定期演奏会会場費補助、楽譜代', nextBudget: 0, nextNote: '' }
      ],
      expenseItems: PA_SCHOOL_EXPENSE_LABELS.map(label => ({
        label,
        prevActual: 0,
        prevNote: '',
        nextBudget: 0,
        nextNote: ''
      }))
    },
    budget: {
      carryover: 0,
      gradeFees: [
        { label: '1年次生', unitPrice: 12000, count: 0 },
        { label: '2年次生', unitPrice: 12000, count: 0 },
        { label: '3年次生', unitPrice: 3000, count: 0 }
      ],
      extraIncomeItems: [],
      expenseItems: [
        { label: '保護者活動費', amount: 30000, note: '差し入れ代、慶弔費など' },
        { label: '学校活動費', amount: 300000, note: '各種活動費、定演補助費など※' },
        { label: '予備費', amount: 0, note: '保護者会と顧問で協議の上使用', isReserve: true }
      ],
      budgetPolicyNotes: [
        '今年度の予算編成について特記事項を記入してください。',
        '今後の活動状況に応じ、必要性が出てきた場合には別途実費のご集金をお願いすることがございますので、あらかじめご了承いただけますようお願い申し上げます。'
      ]
    },
    officers: [
      { role: '代表', parentName: '', studentGrade: '2年', studentName: '' },
      { role: '副代表', parentName: '', studentGrade: '2年', studentName: '' },
      { role: '会計', parentName: '', studentGrade: '2年', studentName: '' },
      { role: '会計監査', parentName: '', studentGrade: '2年', studentName: '' }
    ],
    includeBylaws: true,
    bylawsText: PA_DEFAULT_BYLAWS_TEMPLATE,
    sections: {
      cover: true,
      activity: true,
      settlement: true,
      schoolActivitySheet: true,
      budget: true,
      officers: true,
      bylaws: true
    }
  };
}

function normalizeParentAssemblyDraft(raw, fy, settings = {}) {
  const base = createDefaultParentAssemblyDraft(fy, settings);
  if (!raw || typeof raw !== 'object') return base;
  const merged = Object.assign({}, base, raw);
  merged.fiscalYear = paToNum(raw.fiscalYear, base.fiscalYear);
  merged.agendaItems = Array.isArray(raw.agendaItems) ? raw.agendaItems.map(x => String(x ?? '')) : base.agendaItems;
  merged.introItems = Array.isArray(raw.introItems) ? raw.introItems.map(x => String(x ?? '')) : base.introItems;
  merged.activityReport = Array.isArray(raw.activityReport) ? raw.activityReport.map(r => ({
    eraLabel: String(r?.eraLabel ?? ''),
    monthText: String(r?.monthText ?? ''),
    content: String(r?.content ?? '')
  })) : base.activityReport;
  merged.activityPlan = Array.isArray(raw.activityPlan) ? raw.activityPlan.map(r => ({
    eraLabel: String(r?.eraLabel ?? ''),
    monthText: String(r?.monthText ?? ''),
    content: String(r?.content ?? '')
  })) : base.activityPlan;

  const sRaw = raw.settlement && typeof raw.settlement === 'object' ? raw.settlement : {};
  merged.settlement = Object.assign({}, base.settlement, sRaw, {
    parentActivityItems: Array.isArray(sRaw.parentActivityItems) ? sRaw.parentActivityItems.map(it => ({
      label: String(it?.label ?? ''),
      amount: paToNum(it?.amount, 0),
      note: String(it?.note ?? '')
    })) : base.settlement.parentActivityItems,
    schoolActivityItems: Array.isArray(sRaw.schoolActivityItems) ? sRaw.schoolActivityItems.map(it => ({
      label: String(it?.label ?? ''),
      amount: paToNum(it?.amount, 0),
      note: String(it?.note ?? '')
    })) : base.settlement.schoolActivityItems
  });

  const saRaw = raw.schoolActivitySheet && typeof raw.schoolActivitySheet === 'object' ? raw.schoolActivitySheet : {};
  merged.schoolActivitySheet = Object.assign({}, base.schoolActivitySheet, saRaw, {
    incomeItems: Array.isArray(saRaw.incomeItems) ? saRaw.incomeItems.map(it => ({
      label: String(it?.label ?? ''),
      prevActual: paToNum(it?.prevActual, 0),
      prevNote: String(it?.prevNote ?? ''),
      nextBudget: paToNullableNum(it?.nextBudget),
      nextNote: String(it?.nextNote ?? '')
    })) : base.schoolActivitySheet.incomeItems,
    expenseItems: Array.isArray(saRaw.expenseItems) ? saRaw.expenseItems.map(it => ({
      label: String(it?.label ?? ''),
      prevActual: paToNum(it?.prevActual, 0),
      prevNote: String(it?.prevNote ?? ''),
      nextBudget: paToNullableNum(it?.nextBudget),
      nextNote: String(it?.nextNote ?? '')
    })) : base.schoolActivitySheet.expenseItems
  });

  const bRaw = raw.budget && typeof raw.budget === 'object' ? raw.budget : {};
  merged.budget = Object.assign({}, base.budget, bRaw, {
    gradeFees: Array.isArray(bRaw.gradeFees) ? bRaw.gradeFees.map(g => ({
      label: String(g?.label ?? ''),
      unitPrice: paToNum(g?.unitPrice, 0),
      count: paToNum(g?.count, 0)
    })) : base.budget.gradeFees,
    extraIncomeItems: Array.isArray(bRaw.extraIncomeItems) ? bRaw.extraIncomeItems.map(it => ({
      label: String(it?.label ?? ''),
      amount: paToNum(it?.amount, 0),
      note: String(it?.note ?? '')
    })) : [],
    expenseItems: Array.isArray(bRaw.expenseItems) ? bRaw.expenseItems.map(it => ({
      label: String(it?.label ?? ''),
      amount: paToNum(it?.amount, 0),
      note: String(it?.note ?? ''),
      isReserve: Boolean(it?.isReserve)
    })) : base.budget.expenseItems,
    budgetPolicyNotes: Array.isArray(bRaw.budgetPolicyNotes) ? bRaw.budgetPolicyNotes.map(x => String(x ?? '')) : base.budget.budgetPolicyNotes
  });

  merged.officers = Array.isArray(raw.officers) ? raw.officers.map(o => ({
    role: String(o?.role ?? ''),
    parentName: String(o?.parentName ?? ''),
    studentGrade: String(o?.studentGrade ?? ''),
    studentName: String(o?.studentName ?? '')
  })) : base.officers;

  merged.sections = Object.assign({}, base.sections, raw.sections && typeof raw.sections === 'object' ? raw.sections : {});
  const rawSections = raw.sections && typeof raw.sections === 'object' ? raw.sections : {};
  if (rawSections.schoolActivitySheet === undefined && raw.includeSchoolActivitySheet === false) {
    merged.sections.schoolActivitySheet = false;
  }
  if (rawSections.bylaws === undefined && raw.includeBylaws === false) {
    merged.sections.bylaws = false;
  }
  merged.includeSchoolActivitySheet = merged.sections.schoolActivitySheet !== false;
  merged.includeBylaws = merged.sections.bylaws !== false;
  return merged;
}

function computeParentAssemblySettlement(settlement = {}) {
  const s = settlement || {};
  const prevCarryoverBudget = paToNum(s.prevCarryoverBudget, 0);
  const prevCarryoverActual = paToNum(s.prevCarryoverActual, 0);
  const feeIncomeBudget = paToNum(s.feeIncomeBudget, 0);
  const feeIncomeActual = paToNum(s.feeIncomeActual, 0);
  const miscIncomeBudget = paToNum(s.miscIncomeBudget, 0);
  const miscIncomeActual = paToNum(s.miscIncomeActual, 0);
  const studentCouncilBudget = paToNum(s.studentCouncilBudget, 0);
  const studentCouncilActual = paToNum(s.studentCouncilActual, 0);

  const incomeBudgetTotal = prevCarryoverBudget + feeIncomeBudget + miscIncomeBudget + studentCouncilBudget;
  const incomeActualTotal = prevCarryoverActual + feeIncomeActual + miscIncomeActual + studentCouncilActual;
  const incomeDiff = incomeBudgetTotal - incomeActualTotal;

  const parentItems = Array.isArray(s.parentActivityItems) ? s.parentActivityItems : [];
  const schoolItems = Array.isArray(s.schoolActivityItems) ? s.schoolActivityItems : [];
  const parentActivityBudget = paToNum(s.parentActivityBudget, 0);
  const parentActivityActual = parentItems.reduce((sum, it) => sum + paToNum(it?.amount, 0), 0);
  const schoolActivityBudget = paToNum(s.schoolActivityBudget, 0);
  const schoolActivityActual = schoolItems.reduce((sum, it) => sum + paToNum(it?.amount, 0), 0);
  const reserveBudget = paToNum(s.reserveBudget, 0);
  const reserveActual = paToNum(s.reserveActual, 0);

  const expenseBudgetTotal = parentActivityBudget + schoolActivityBudget + reserveBudget;
  const expenseActualTotal = parentActivityActual + schoolActivityActual + reserveActual;
  const expenseDiff = expenseBudgetTotal - expenseActualTotal;

  const carryOverToNext = incomeActualTotal - expenseActualTotal;

  return {
    incomeBudgetTotal,
    incomeActualTotal,
    incomeDiff,
    parentActivityBudget,
    parentActivityActual,
    parentActivityDiff: parentActivityBudget - parentActivityActual,
    schoolActivityBudget,
    schoolActivityActual,
    schoolActivityDiff: schoolActivityBudget - schoolActivityActual,
    reserveBudget,
    reserveActual,
    reserveDiff: reserveBudget - reserveActual,
    expenseBudgetTotal,
    expenseActualTotal,
    expenseDiff,
    carryOverToNext
  };
}

function computeParentAssemblyBudget(budget = {}) {
  const b = budget || {};
  const carryover = paToNum(b.carryover, 0);
  const gradeFees = Array.isArray(b.gradeFees) ? b.gradeFees : [];
  const feeTotal = gradeFees.reduce((sum, g) => sum + (paToNum(g?.unitPrice, 0) * paToNum(g?.count, 0)), 0);
  const feeNoteLines = gradeFees.map(g => `${String(g?.label || '').trim()}：${paFmt(g?.unitPrice)}円×${paToNum(g?.count, 0)}名`);
  const extraIncomeItems = Array.isArray(b.extraIncomeItems) ? b.extraIncomeItems : [];
  const extraIncomeTotal = extraIncomeItems.reduce((sum, it) => sum + paToNum(it?.amount, 0), 0);
  const incomeTotal = carryover + feeTotal + extraIncomeTotal;

  const expenseItems = Array.isArray(b.expenseItems) ? b.expenseItems : [];
  const nonReserveExpenseTotal = expenseItems
    .filter(it => !it?.isReserve)
    .reduce((sum, it) => sum + paToNum(it?.amount, 0), 0);
  const reserveItemTotal = expenseItems
    .filter(it => Boolean(it?.isReserve))
    .reduce((sum, it) => sum + paToNum(it?.amount, 0), 0);
  const recommendedReserve = Math.max(0, incomeTotal - nonReserveExpenseTotal);
  const expenseTotal = nonReserveExpenseTotal + reserveItemTotal;
  const balance = incomeTotal - expenseTotal;

  return {
    carryover,
    feeTotal,
    feeNoteLines,
    extraIncomeTotal,
    incomeTotal,
    nonReserveExpenseTotal,
    reserveItemTotal,
    recommendedReserve,
    expenseTotal,
    balance
  };
}

function computeParentAssemblyRequiredFee(budget = {}) {
  const b = budget || {};
  const carryover = paToNum(b.carryover, 0);
  const gradeFees = Array.isArray(b.gradeFees) ? b.gradeFees : [];
  const toHalfDigit = (s) => String(s || '').replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
  let g12Count = 0;
  let otherGradeFeeTotal = 0;
  let g1UnitPrice = 0;
  for (const g of gradeFees) {
    const lbl = toHalfDigit(g?.label);
    const cnt = Math.max(0, paToNum(g?.count, 0));
    const unit = Math.max(0, paToNum(g?.unitPrice, 0));
    if (/[12]/.test(lbl)) {
      g12Count += cnt;
      if (/1/.test(lbl) && g1UnitPrice === 0) g1UnitPrice = unit;
    } else {
      otherGradeFeeTotal += cnt * unit;
    }
  }
  const extraIncomeTotal = (Array.isArray(b.extraIncomeItems) ? b.extraIncomeItems : [])
    .reduce((sum, it) => sum + paToNum(it?.amount, 0), 0);
  const nonReserveExpenseTotal = (Array.isArray(b.expenseItems) ? b.expenseItems : [])
    .filter(it => !it?.isReserve)
    .reduce((sum, it) => sum + paToNum(it?.amount, 0), 0);
  const netNeededFromG12 = Math.max(0, nonReserveExpenseTotal - carryover - extraIncomeTotal - otherGradeFeeTotal);
  const requiredUnitExact = g12Count > 0 ? Math.ceil(netNeededFromG12 / g12Count) : null;
  const requiredUnit500 = requiredUnitExact !== null ? Math.ceil(requiredUnitExact / 500) * 500 : null;
  const requiredUnit1000 = requiredUnitExact !== null ? Math.ceil(requiredUnitExact / 1000) * 1000 : null;
  const delta3Amount = g1UnitPrice * 3;
  return {
    g12Count,
    otherGradeFeeTotal,
    nonReserveExpenseTotal,
    netNeededFromG12,
    requiredUnitExact,
    requiredUnit500,
    requiredUnit1000,
    delta3Amount
  };
}

function computeSchoolActivityComparison(sheet = {}) {
  const incomeItems = Array.isArray(sheet?.incomeItems) ? sheet.incomeItems : [];
  const expenseItems = Array.isArray(sheet?.expenseItems) ? sheet.expenseItems : [];

  const prevIncomeTotal = incomeItems.reduce((s, r) => s + paToNum(r?.prevActual, 0), 0);
  const prevExpenseTotal = expenseItems.reduce((s, r) => s + paToNum(r?.prevActual, 0), 0);
  const prevBalance = prevIncomeTotal - prevExpenseTotal;

  const nextIncomeTotal = incomeItems.reduce((s, r) => {
    const nb = paToNullableNum(r?.nextBudget);
    return nb === null ? s : s + nb;
  }, 0);
  const nextExpenseTotal = expenseItems.reduce((s, r) => {
    const nb = paToNullableNum(r?.nextBudget);
    return nb === null ? s : s + nb;
  }, 0);
  const nextBalance = nextIncomeTotal - nextExpenseTotal;

  return {
    prevIncomeTotal,
    prevExpenseTotal,
    prevBalance,
    nextIncomeTotal,
    nextExpenseTotal,
    nextBalance,
    incomeDiff: prevIncomeTotal - nextIncomeTotal,
    expenseDiff: prevExpenseTotal - nextExpenseTotal
  };
}

function rolloverParentAssemblyDraft(prevPayload, nextFy, settings = {}) {
  const base = createDefaultParentAssemblyDraft(nextFy, settings);
  if (!prevPayload || typeof prevPayload !== 'object') return base;
  const prev = normalizeParentAssemblyDraft(prevPayload, (paToNum(nextFy, base.fiscalYear) - 1), settings);

  // 前年度の活動計画案 → 今年度の活動報告へ送りコピー
  base.activityReport = prev.activityPlan.length ? prev.activityPlan.map(r => ({
    eraLabel: r.eraLabel,
    monthText: r.monthText,
    content: r.content
  })) : base.activityReport;

  // 会則・添付設定を継承
  base.bylawsText = prev.bylawsText || base.bylawsText;
  base.includeBylaws = prev.includeBylaws !== false;
  base.includeLogoBackCover = Boolean(prev.includeLogoBackCover);
  base.showClubLogo = Boolean(prev.showClubLogo);
  base.meetingVenue = prev.meetingVenue || base.meetingVenue;
  base.attachedDocLabel = prev.attachedDocLabel || base.attachedDocLabel;

  // 前年度の予算単価を継承（人数はリセット）
  if (Array.isArray(prev.budget?.gradeFees) && prev.budget.gradeFees.length) {
    base.budget.gradeFees = prev.budget.gradeFees.map(g => ({
      label: g.label,
      unitPrice: paToNum(g.unitPrice, 0),
      count: 0
    }));
  }
  if (Array.isArray(prev.budget?.expenseItems) && prev.budget.expenseItems.length) {
    base.budget.expenseItems = prev.budget.expenseItems.map(it => ({
      label: it.label,
      amount: it.isReserve ? 0 : paToNum(it.amount, 0),
      note: it.note || '',
      isReserve: Boolean(it.isReserve)
    }));
  }
  if (Array.isArray(prev.budget?.budgetPolicyNotes) && prev.budget.budgetPolicyNotes.length) {
    base.budget.budgetPolicyNotes = [...prev.budget.budgetPolicyNotes];
  }

  // 役員枠は役職数だけ引き継ぎ、氏名は空欄にリセット（個人情報非残存）
  if (Array.isArray(prev.officers) && prev.officers.length) {
    base.officers = prev.officers.map(o => ({
      role: o.role,
      parentName: '',
      studentGrade: o.studentGrade || '2年',
      studentName: ''
    }));
  }

  // 決算の内訳科目構成・備考を継承（金額はリセット）
  if (Array.isArray(prev.settlement?.parentActivityItems) && prev.settlement.parentActivityItems.length) {
    base.settlement.parentActivityItems = prev.settlement.parentActivityItems.map(it => ({
      label: it.label,
      amount: 0,
      note: it.note || ''
    }));
  }
  if (Array.isArray(prev.settlement?.schoolActivityItems) && prev.settlement.schoolActivityItems.length) {
    base.settlement.schoolActivityItems = prev.settlement.schoolActivityItems.map(it => ({
      label: it.label,
      amount: 0,
      note: it.note || ''
    }));
  }

  // 学校活動費比較表の科目構成と備考を継承（金額はリセット、相殺行 null は保持）
  if (prev.schoolActivitySheet) {
    base.schoolActivitySheet.incomeItems = (prev.schoolActivitySheet.incomeItems || []).map(r => ({
      label: r.label,
      prevActual: 0,
      prevNote: r.prevNote || '',
      nextBudget: r.nextBudget === null ? null : 0,
      nextNote: r.nextNote || ''
    }));
    base.schoolActivitySheet.expenseItems = (prev.schoolActivitySheet.expenseItems || []).map(r => ({
      label: r.label,
      prevActual: 0,
      prevNote: r.prevNote || '',
      nextBudget: r.nextBudget === null ? null : 0,
      nextNote: r.nextNote || ''
    }));
  }

  return base;
}

function getParentAssemblyPageRuleCSS() {
  return `
    @page {
      size: A4 portrait;
      margin: 12mm 14mm 12mm 14mm;
      @top-left { content: " "; }
      @top-center { content: " "; }
      @top-right { content: " "; }
      @bottom-left { content: " "; }
      @bottom-center { content: " "; }
      @bottom-right { content: " "; }
    }
  `;
}

function getParentAssemblyStylesHTML(options = {}) {
  const pageRule = options && options.includePageRule ? getParentAssemblyPageRuleCSS() : '';
  return `
    <style>
      ${pageRule}
      .pa-doc {
        background: #ffffff;
        color: #000000;
        font-family: "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", sans-serif;
        font-size: 9.8pt;
        line-height: 1.55;
        box-sizing: border-box;
      }
      .pa-doc * { box-sizing: border-box; }
      .pa-page {
        position: relative;
        min-height: 258mm;
        padding: 2px 2px 4mm 2px;
        page-break-after: always;
        break-after: page;
        display: flex;
        flex-direction: column;
      }
      .pa-page.pa-page-flow {
        min-height: auto;
        display: block;
      }
      .pa-page:last-child {
        page-break-after: auto;
        break-after: auto;
      }
      .pa-page-compact .pa-heading {
        margin-bottom: 4px;
      }
      .pa-page-compact .pa-tbl {
        font-size: 8.2pt;
        margin-bottom: 5px;
      }
      .pa-page-compact .pa-tbl th,
      .pa-page-compact .pa-tbl td {
        padding: 2.5px 5px;
        line-height: 1.3;
      }
      .pa-page-num {
        margin-top: auto;
        padding-top: 6px;
        text-align: center;
        font-size: 9.2pt;
        font-family: "Hiragino Mincho ProN", "Yu Mincho", serif;
      }
      .pa-cover-title {
        text-align: center;
        font-size: 16pt;
        font-weight: 700;
        text-decoration: underline;
        text-underline-offset: 5px;
        line-height: 2.1;
        margin-top: 20mm;
      }
      .pa-heading {
        font-size: 12pt;
        font-weight: 700;
        margin: 0 0 10px 0;
      }
      .pa-tbl {
        width: 100%;
        border-collapse: collapse;
        font-size: 8.8pt;
        margin-bottom: 8px;
      }
      .pa-tbl tr {
        break-inside: avoid;
        page-break-inside: avoid;
      }
      .pa-tbl th, .pa-tbl td {
        border: 1px solid #000000;
        padding: 4px 6px;
        vertical-align: middle;
      }
      .pa-tbl th {
        background: #f1f5f9;
        font-weight: 700;
        text-align: center;
      }
      .pa-tbl .pa-num {
        text-align: right;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .pa-tbl .pa-total td {
        font-weight: 700;
        background: #f8fafc;
        border-top: 2px solid #000000;
      }
      .pa-tbl .pa-sub-item {
        padding-left: 14px;
        font-size: 8.4pt;
      }
      .pa-activity-group {
        margin-top: 10px;
        margin-left: 12px;
      }
      .pa-activity-row {
        display: flex;
        gap: 12px;
        margin-bottom: 6px;
        font-size: 10pt;
      }
      .pa-activity-month {
        min-width: 78px;
        white-space: nowrap;
      }
      .pa-activity-content {
        flex: 1;
        white-space: pre-line;
      }
      .pa-bylaws-text {
        font-size: 9.2pt;
        line-height: 1.65;
        white-space: pre-wrap;
      }
      .pa-bylaws-heading {
        text-align: center;
        font-size: 12.5pt;
        font-weight: 700;
        margin-bottom: 14px;
      }
      .pa-officer-row {
        display: grid;
        grid-template-columns: 78px 140px 1fr;
        gap: 8px;
        align-items: baseline;
        font-size: 12.5pt;
        margin-bottom: 16px;
        padding-left: 12px;
      }
      @media screen {
        .pa-page {
          min-height: 0;
          padding-bottom: 20px;
          margin-bottom: 24px;
          border-bottom: 2px dashed #cbd5e1;
        }
        .pa-page:last-child {
          margin-bottom: 0;
          border-bottom: none;
        }
      }
    </style>
  `;
}

function paRenderActivityRowsHTML(rows = []) {
  const groups = [];
  for (const r of rows) {
    if (!r || (!String(r.monthText || '').trim() && !String(r.content || '').trim())) continue;
    const era = String(r.eraLabel || '').trim();
    const last = groups[groups.length - 1];
    if (last && last.era === era) last.items.push(r);
    else groups.push({ era, items: [r] });
  }
  return groups.map(g => `
    <div class="pa-activity-group">
      ${g.era ? `<div style="font-size:10pt;font-weight:700;margin-bottom:4px;">${paEsc(g.era)}</div>` : ''}
      ${g.items.map(it => `
        <div class="pa-activity-row">
          <div class="pa-activity-month">${paEsc(it.monthText || '')}</div>
          <div class="pa-activity-content">${paEsc(it.content || '')}</div>
        </div>
      `).join('')}
    </div>
  `).join('');
}

function buildParentAssemblyHTML(rawDraft, settings = {}, options = {}) {
  const curFy = paToNum(rawDraft?.fiscalYear, typeof getDefaultAdvisorFiscalYear === 'function' ? getDefaultAdvisorFiscalYear() : new Date().getFullYear());
  const d = normalizeParentAssemblyDraft(rawDraft, curFy, settings);
  const prevFy = d.fiscalYear - 1;
  const curReiwa = toReiwaYearLabel(d.fiscalYear);
  const prevReiwa = toReiwaYearLabel(prevFy);
  const schoolName = String(d.schoolName || settings?.school_name || '').trim();
  const clubName = String(d.clubName || settings?.club_name || '合唱部').trim() || '合唱部';
  const sec = d.sections || {};
  const pages = [];
  let pageNo = 1;

  // 1. 表紙（ページ番号なし）
  if (sec.cover !== false) {
    pages.push(`
      <div class="pa-page" style="justify-content:flex-start;">
        <div class="pa-cover-title">
          <div>${paEsc(curReiwa)}</div>
          ${schoolName ? `<div>${paEsc(schoolName)}</div>` : ''}
          <div>${paEsc(d.meetingTitle || `${clubName}保護者会 定期総会`)}</div>
        </div>
        <div style="text-align:center;font-size:12pt;margin-top:16px;">${paEsc(d.meetingDateText || '')}</div>
        ${d.meetingVenue ? `<div style="text-align:center;font-size:12pt;margin-top:8px;">${paEsc(d.meetingVenue)}</div>` : ''}

        <div style="margin:24px 10mm 0 10mm;font-size:11.5pt;">
          <div style="font-weight:700;margin-bottom:10px;">Ⅰ　総会議事</div>
          ${(d.agendaItems || []).map((t, i) => `
            <div style="display:flex;gap:10px;margin-bottom:8px;">
              <span>(${i + 1})</span><span>${paEsc(t)}</span>
            </div>
          `).join('')}

          <div style="font-weight:700;margin:22px 0 10px 0;">Ⅱ　自己紹介等</div>
          ${(d.introItems || []).map((t, i) => `
            <div style="display:flex;gap:10px;margin-bottom:8px;">
              <span>(${i + 1})</span><span>${paEsc(t)}</span>
            </div>
          `).join('')}
        </div>
      </div>
    `);

    if (d.includeLogoBackCover) {
      const logoImg = d.showClubLogo
        ? `<div style="text-align:right;margin-top:14mm;margin-bottom:10mm;"><img src="./icons/icon-192.png" alt="" style="width:42mm;height:42mm;object-fit:contain;"></div>`
        : '<div style="height:52mm;"></div>';
      pages.push(`
        <div class="pa-page">
          ${logoImg}
          <div style="font-size:12pt;font-weight:700;margin-left:6mm;">${paEsc(d.attachedDocLabel || '添付資料　保護者会会則')}</div>
          <div class="pa-page-num">${pageNo++}</div>
        </div>
      `);
    }
  }

  // 2. 議事（1） 年間活動報告 ＆ 年間活動計画案
  if (sec.activity !== false) {
    pages.push(`
      <div class="pa-page">
        <div class="pa-heading">議事（1）</div>
        <div style="font-size:11.5pt;font-weight:700;margin-bottom:12px;">${paEsc(prevReiwa)}　${paEsc(schoolName)}${paEsc(clubName)}保護者会　年間活動報告</div>
        ${paRenderActivityRowsHTML(d.activityReport)}
        <div class="pa-page-num">${pageNo++}</div>
      </div>
    `);
    pages.push(`
      <div class="pa-page">
        <div style="font-size:11.5pt;font-weight:700;margin:10px 0 12px 0;">${paEsc(curReiwa)}　${paEsc(schoolName)}${paEsc(clubName)}保護者会　年間活動計画案</div>
        ${paRenderActivityRowsHTML(d.activityPlan)}
        <div class="pa-page-num">${pageNo++}</div>
      </div>
    `);
  }

  // 3. 議事（2） 前年度決算報告
  if (sec.settlement !== false) {
    const st = d.settlement;
    const calc = computeParentAssemblySettlement(st);
    pages.push(`
      <div class="pa-page pa-page-compact">
        <div class="pa-heading">議事（2）</div>
        <div style="font-size:9.8pt;font-weight:700;margin-bottom:6px;">${prevFy}年度　${paEsc(schoolName)}${paEsc(clubName)}保護者会　決算報告</div>
        <div style="display:flex;justify-content:space-between;font-size:9pt;margin-bottom:2px;">
          <span>収入の部</span><span>（円）</span>
        </div>
        <table class="pa-tbl">
          <thead>
            <tr>
              <th style="width:27%;">項目</th>
              <th style="width:13%;">予算額</th>
              <th style="width:13%;">決算額</th>
              <th style="width:13%;">差額</th>
              <th>備考</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>前年度繰越金</td>
              <td class="pa-num">${paFmt(st.prevCarryoverBudget)}</td>
              <td class="pa-num">${paFmt(st.prevCarryoverActual)}</td>
              <td class="pa-num">${formatDiffTriangle(paToNum(st.prevCarryoverBudget) - paToNum(st.prevCarryoverActual))}</td>
              <td></td>
            </tr>
            <tr>
              <td>保護者会費(学校活動費)</td>
              <td class="pa-num">${paFmt(st.feeIncomeBudget)}</td>
              <td class="pa-num">${paFmt(st.feeIncomeActual)}</td>
              <td class="pa-num">${formatDiffTriangle(paToNum(st.feeIncomeBudget) - paToNum(st.feeIncomeActual))}</td>
              <td style="white-space:pre-line;font-size:8.2pt;">${paEsc(st.feeIncomeNote || '')}</td>
            </tr>
            <tr>
              <td>雑収入</td>
              <td class="pa-num">${paFmt(st.miscIncomeBudget)}</td>
              <td class="pa-num">${paFmt(st.miscIncomeActual)}</td>
              <td class="pa-num">${formatDiffTriangle(paToNum(st.miscIncomeBudget) - paToNum(st.miscIncomeActual))}</td>
              <td style="white-space:pre-line;font-size:8.2pt;">${paEsc(st.miscIncomeNote || '')}</td>
            </tr>
            <tr>
              <td>生徒会費より</td>
              <td class="pa-num">${paFmt(st.studentCouncilBudget)}</td>
              <td class="pa-num">${paFmt(st.studentCouncilActual)}</td>
              <td class="pa-num">${formatDiffTriangle(paToNum(st.studentCouncilBudget) - paToNum(st.studentCouncilActual))}</td>
              <td style="white-space:pre-line;font-size:8.2pt;">${paEsc(st.studentCouncilNote || '')}</td>
            </tr>
            <tr class="pa-total">
              <td style="text-align:center;">合計①</td>
              <td class="pa-num">${paFmt(calc.incomeBudgetTotal)}</td>
              <td class="pa-num">${paFmt(calc.incomeActualTotal)}</td>
              <td class="pa-num">${formatDiffTriangle(calc.incomeDiff)}</td>
              <td></td>
            </tr>
          </tbody>
        </table>

        <div style="display:flex;justify-content:space-between;font-size:9pt;margin:8px 0 2px 0;">
          <span>支出の部</span><span>（円）</span>
        </div>
        <table class="pa-tbl">
          <thead>
            <tr>
              <th style="width:27%;">項目</th>
              <th style="width:13%;">予算額</th>
              <th style="width:13%;">決算額</th>
              <th style="width:13%;">差額</th>
              <th>備考</th>
            </tr>
          </thead>
          <tbody>
            <tr style="font-weight:700;background:#f8fafc;">
              <td>保護者活動費</td>
              <td class="pa-num">${paFmt(calc.parentActivityBudget)}</td>
              <td class="pa-num">${paFmt(calc.parentActivityActual)}</td>
              <td class="pa-num">${formatDiffTriangle(calc.parentActivityDiff)}</td>
              <td style="font-size:8.2pt;font-weight:400;">${paEsc(st.parentActivityNote || '')}</td>
            </tr>
            ${(st.parentActivityItems || []).map((it, idx) => `
              <tr>
                <td class="pa-sub-item">${idx === 0 ? '（内訳）　' : ''}${paEsc(it.label || '')}</td>
                <td></td>
                <td class="pa-num">${paFmt(it.amount)}</td>
                <td></td>
                <td style="font-size:8.2pt;">${paEsc(it.note || '')}</td>
              </tr>
            `).join('')}
            <tr style="font-weight:700;background:#f8fafc;">
              <td>学校活動費</td>
              <td class="pa-num">${paFmt(calc.schoolActivityBudget)}</td>
              <td class="pa-num">${paFmt(calc.schoolActivityActual)}</td>
              <td class="pa-num">${formatDiffTriangle(calc.schoolActivityDiff)}</td>
              <td></td>
            </tr>
            ${(st.schoolActivityItems || []).map((it, idx) => `
              <tr>
                <td class="pa-sub-item">${idx === 0 ? '（内訳）　' : ''}${paEsc(it.label || '')}</td>
                <td></td>
                <td class="pa-num">${paFmt(it.amount)}</td>
                <td></td>
                <td style="font-size:8.2pt;">${paEsc(it.note || '')}</td>
              </tr>
            `).join('')}
            <tr>
              <td>予備費</td>
              <td class="pa-num">${paFmt(calc.reserveBudget)}</td>
              <td class="pa-num">${paFmt(calc.reserveActual)}</td>
              <td class="pa-num">${formatDiffTriangle(calc.reserveDiff)}</td>
              <td style="font-size:8.2pt;">${paEsc(st.reserveNote || '')}</td>
            </tr>
            <tr class="pa-total">
              <td style="text-align:center;">合計②</td>
              <td class="pa-num">${paFmt(calc.expenseBudgetTotal)}</td>
              <td class="pa-num">${paFmt(calc.expenseActualTotal)}</td>
              <td class="pa-num">${formatDiffTriangle(calc.expenseDiff)}</td>
              <td></td>
            </tr>
          </tbody>
        </table>

        <div style="font-size:9.3pt;margin:8px 0;">
          <div>収入①－支出②＝ ${paFmt(calc.carryOverToNext)} 円</div>
          <div style="margin-left:2em;">収入①－支出②＝ <strong>${paFmt(calc.carryOverToNext)} 円</strong>は${d.fiscalYear}年度に繰り越します。</div>
        </div>

        <div style="margin:12px 0 0 8mm;font-size:9.3pt;">
          <div>以上、ご報告いたします。</div>
          <div style="text-align:right;margin:10px 6mm 12px 0;font-size:10.5pt;">
            会計　　<strong style="font-size:12pt;">${paEsc(st.treasurerName || '　　　　　')}</strong>　<span style="font-size:8.8pt;">${paEsc(st.omitSealText || '')}</span>
          </div>
          <div>${paEsc(st.auditText || '監査の結果、上記の記載に誤りのないことを報告いたします。')}</div>
          <div style="text-align:right;margin:10px 6mm 0 0;font-size:10.5pt;">
            会計監査　　<strong style="font-size:12pt;">${paEsc(st.auditorName || '　　　　　')}</strong>　<span style="font-size:8.8pt;">${paEsc(st.omitSealText || '')}</span>
          </div>
        </div>
        <div class="pa-page-num">${pageNo++}</div>
      </div>
    `);
  }

  // 4. 別紙：学校活動費まとめ（前年度決算・当年度予算比較表）
  if (sec.schoolActivitySheet !== false && d.includeSchoolActivitySheet !== false) {
    const sh = d.schoolActivitySheet;
    const cmp = computeSchoolActivityComparison(sh);
    pages.push(`
      <div class="pa-page">
        <div style="font-size:11pt;font-weight:700;margin-bottom:8px;">${paEsc(prevReiwa)}　${paEsc(clubName)}保護者会　学校活動費報告</div>
        <div style="font-size:9.6pt;font-weight:700;margin-bottom:6px;">${paEsc(sh.title || `学校活動費まとめ（${prevFy}年度決算・${d.fiscalYear}年度予算案）`)}</div>

        <div style="font-size:9pt;font-weight:700;margin-bottom:2px;">1　収入</div>
        <table class="pa-tbl" style="font-size:8.1pt;">
          <thead>
            <tr>
              <th style="width:22%;">項目</th>
              <th style="width:12%;">${prevFy}決算</th>
              <th style="width:21%;">${prevFy}備考</th>
              <th style="width:12%;">${d.fiscalYear}予算案</th>
              <th style="width:21%;">${d.fiscalYear}備考</th>
              <th style="width:12%;">差額</th>
            </tr>
          </thead>
          <tbody>
            ${(sh.incomeItems || []).map(r => {
              const nb = paToNullableNum(r.nextBudget);
              const diffTxt = nb === null ? '—' : formatDiffTriangle(paToNum(r.prevActual) - nb);
              return `
                <tr>
                  <td>${paEsc(r.label || '')}</td>
                  <td class="pa-num">${paFmt(r.prevActual)}</td>
                  <td style="font-size:7.6pt;">${paEsc(r.prevNote || '')}</td>
                  <td class="pa-num">${nb === null ? '相殺' : paFmt(nb)}</td>
                  <td style="font-size:7.6pt;white-space:pre-line;">${paEsc(r.nextNote || '')}</td>
                  <td class="pa-num">${diffTxt}</td>
                </tr>
              `;
            }).join('')}
            <tr class="pa-total">
              <td style="text-align:center;">計 ①</td>
              <td class="pa-num">${paFmt(cmp.prevIncomeTotal)}</td>
              <td></td>
              <td class="pa-num">${paFmt(cmp.nextIncomeTotal)}</td>
              <td></td>
              <td class="pa-num">${formatDiffTriangle(cmp.incomeDiff)}</td>
            </tr>
          </tbody>
        </table>

        <div style="font-size:9pt;font-weight:700;margin:10px 0 2px 0;">2　支出</div>
        <table class="pa-tbl" style="font-size:8.1pt;">
          <thead>
            <tr>
              <th style="width:22%;">項目</th>
              <th style="width:12%;">${prevFy}決算</th>
              <th style="width:21%;">${prevFy}備考</th>
              <th style="width:12%;">${d.fiscalYear}予算案</th>
              <th style="width:21%;">${d.fiscalYear}備考</th>
              <th style="width:12%;">差額</th>
            </tr>
          </thead>
          <tbody>
            ${(sh.expenseItems || []).map(r => {
              const nb = paToNullableNum(r.nextBudget);
              const diffTxt = nb === null ? '—' : formatDiffTriangle(paToNum(r.prevActual) - nb);
              return `
                <tr>
                  <td>${paEsc(r.label || '')}</td>
                  <td class="pa-num">${paFmt(r.prevActual)}</td>
                  <td style="font-size:7.6pt;">${paEsc(r.prevNote || '')}</td>
                  <td class="pa-num">${nb === null ? '相殺' : paFmt(nb)}</td>
                  <td style="font-size:7.6pt;white-space:pre-line;">${paEsc(r.nextNote || '')}</td>
                  <td class="pa-num">${diffTxt}</td>
                </tr>
              `;
            }).join('')}
            <tr class="pa-total">
              <td style="text-align:center;">計 ②</td>
              <td class="pa-num">${paFmt(cmp.prevExpenseTotal)}</td>
              <td></td>
              <td class="pa-num">${paFmt(cmp.nextExpenseTotal)}</td>
              <td></td>
              <td class="pa-num">${formatDiffTriangle(cmp.expenseDiff)}</td>
            </tr>
          </tbody>
        </table>

        <div style="display:flex;justify-content:space-between;gap:12px;margin-top:10px;padding:8px 12px;border:1.5px solid #000;font-size:9.2pt;font-weight:700;">
          <span>${prevFy}年度 残高（①−②）：${paFmt(cmp.prevBalance)} 円</span>
          <span>${d.fiscalYear}年度 予算案残高（①−②）：${paFmt(cmp.nextBalance)} 円</span>
        </div>
        <div class="pa-page-num">${pageNo++}</div>
      </div>
    `);
  }

  // 5. 議事(2) 当年度予算案
  if (sec.budget !== false) {
    const b = d.budget;
    const calc = computeParentAssemblyBudget(b);
    pages.push(`
      <div class="pa-page">
        <div style="font-size:11.5pt;font-weight:700;margin:6px 0 12px 0;">${paEsc(curReiwa)}　${paEsc(schoolName)}${paEsc(clubName)}　保護者会予算（案）</div>
        <div style="display:flex;justify-content:space-between;font-size:9.5pt;margin-bottom:2px;">
          <span>収入の部</span><span>（円）</span>
        </div>
        <table class="pa-tbl" style="font-size:9.5pt;">
          <thead>
            <tr>
              <th style="width:26%;">項目</th>
              <th style="width:22%;">${d.fiscalYear}年度予算額</th>
              <th>備考</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>前年度繰越金</td>
              <td class="pa-num">${paFmt(calc.carryover)}</td>
              <td></td>
            </tr>
            <tr>
              <td>保護者会費</td>
              <td class="pa-num">${paFmt(calc.feeTotal)}</td>
              <td style="line-height:1.6;">${calc.feeNoteLines.map(ln => `<div>${paEsc(ln)}</div>`).join('')}</td>
            </tr>
            ${(b.extraIncomeItems || []).map(it => `
              <tr>
                <td>${paEsc(it.label || '')}</td>
                <td class="pa-num">${paFmt(it.amount)}</td>
                <td>${paEsc(it.note || '')}</td>
              </tr>
            `).join('')}
            <tr class="pa-total">
              <td style="text-align:center;">合計</td>
              <td class="pa-num">${paFmt(calc.incomeTotal)}</td>
              <td></td>
            </tr>
          </tbody>
        </table>

        <div style="display:flex;justify-content:space-between;font-size:9.5pt;margin:14px 0 2px 0;">
          <span>支出の部</span><span>（円）</span>
        </div>
        <table class="pa-tbl" style="font-size:9.5pt;">
          <thead>
            <tr>
              <th style="width:26%;">項目</th>
              <th style="width:22%;">${d.fiscalYear}年度予算額</th>
              <th>備考</th>
            </tr>
          </thead>
          <tbody>
            ${(b.expenseItems || []).map(it => `
              <tr>
                <td>${paEsc(it.label || '')}</td>
                <td class="pa-num">${paFmt(it.amount)}</td>
                <td>${paEsc(it.note || '')}</td>
              </tr>
            `).join('')}
            <tr class="pa-total">
              <td style="text-align:center;">合計</td>
              <td class="pa-num">${paFmt(calc.expenseTotal)}</td>
              <td>${calc.balance !== 0 ? `※収支差額：${paFmt(calc.balance)} 円` : ''}</td>
            </tr>
          </tbody>
        </table>

        ${(b.budgetPolicyNotes || []).filter(n => String(n || '').trim()).length ? `
          <div style="margin-top:20px;font-size:10pt;">
            <div style="font-weight:700;margin-bottom:8px;">※今年度の予算編成について</div>
            <ul style="margin:0;padding-left:1.5em;line-height:1.9;">
              ${(b.budgetPolicyNotes || []).filter(n => String(n || '').trim()).map(n => `<li>${paEsc(n)}</li>`).join('')}
            </ul>
          </div>
        ` : ''}
        <div class="pa-page-num">${pageNo++}</div>
      </div>
    `);
  }

  // 6. 議事（3） 役員紹介
  if (sec.officers !== false) {
    pages.push(`
      <div class="pa-page">
        <div class="pa-heading">議事（3）</div>
        <div style="font-size:11.5pt;font-weight:700;margin-bottom:24px;">${paEsc(curReiwa)}　${paEsc(schoolName)}${paEsc(clubName)}　保護者会役員</div>
        <div style="margin-top:8px;">
          ${(d.officers || []).map(o => {
            const g = String(o.studentGrade || '').trim();
            const n = String(o.studentName || '').trim();
            const studentPart = (g && n)
              ? `（${paEsc(g)}　${paEsc(n)}）`
              : ((g || n) ? `（${paEsc(g || n)}）` : '');
            return `
            <div class="pa-officer-row">
              <div>${paEsc(o.role || '')}</div>
              <div>${paEsc(o.parentName || '')}</div>
              <div>${studentPart}</div>
            </div>
          `;
          }).join('')}
        </div>
        <div class="pa-page-num">${pageNo++}</div>
      </div>
    `);
  }

  // 7. 添付資料：保護者会会則・細則（長文時は自然改ページ）
  if (sec.bylaws !== false && d.includeBylaws !== false && String(d.bylawsText || '').trim()) {
    const escapedSchool = paEsc(schoolName || '〇〇高等学校');
    const escapedClub = paEsc(clubName || '合唱部');
    const rawReplaced = paEsc(String(d.bylawsText || ''))
      .replace(/\{\{SCHOOL_NAME\}\}/g, escapedSchool)
      .replace(/\{\{CLUB_NAME\}\}/g, escapedClub);
    pages.push(`
      <div class="pa-page pa-page-flow">
        <div class="pa-bylaws-text">${rawReplaced}</div>
      </div>
    `);
  }

  return `
    ${getParentAssemblyStylesHTML(options)}
    <div class="pa-doc">
      ${pages.join('\n')}
    </div>
  `;
}

// ----------------------------------------------------------------------------
// 2. 会計データ・名簿連携ヘルパー
// ----------------------------------------------------------------------------

function computeRosterGradeCounts(roster = []) {
  const counts = { 1: 0, 2: 0, 3: 0 };
  for (const m of (Array.isArray(roster) ? roster : [])) {
    if (!m || m.member_group !== 'member' || m.is_active === false) continue;
    const g = Number(m.grade);
    if (g === 1 || g === 2 || g === 3) counts[g] += 1;
  }
  return counts;
}

function applyAccountingSnapshotsToAssemblyDraft(draft, prevSnap, curSnap, opts = {}) {
  if (!draft) return 0;
  let updatedCount = 0;
  const normLabel = (s) => String(s || '').replace(/\s+/g, '').replace(/等$/, '');
  const matchRow = (rows, targetLabel, usedSet) => {
    const key = normLabel(targetLabel);
    if (!key) return null;
    const avail = rows.filter((r, idx) => r && (!usedSet || !usedSet.has(r.id !== undefined ? r.id : idx)));
    let found = avail.find(r => normLabel(r.name) === key);
    if (!found) found = avail.find(r => {
      const rn = normLabel(r.name);
      return rn && (rn.includes(key) || key.includes(rn));
    });
    if (found && usedSet) {
      const foundIdx = rows.indexOf(found);
      usedSet.add(found.id !== undefined ? found.id : foundIdx);
    }
    return found || null;
  };
  const hasAnyBudget = (rows) => rows.some(r => r && r.budget !== null && r.budget !== undefined);
  const sumAmounts = (rows) => rows.reduce((s, r) => s + paToNum(r?.amount, 0), 0);
  const sumBudgets = (rows) => rows.reduce((s, r) => (r && r.budget !== null && r.budget !== undefined ? s + paToNum(r.budget, 0) : s), 0);

  if (prevSnap && prevSnap.breakdown && prevSnap.summary) {
    const inc = Array.isArray(prevSnap.breakdown.income) ? prevSnap.breakdown.income : [];
    const exp = Array.isArray(prevSnap.breakdown.expense) ? prevSnap.breakdown.expense : [];
    const findInc = (re) => inc.filter(r => re.test(String(r?.name || '')));

    const feeRows = findInc(/保護者会|学校活動費/);
    const miscRows = findInc(/雑収入|チケット/);
    const councilRows = findInc(/生徒会/);

    if (prevSnap.summary.carryover !== undefined && prevSnap.summary.carryover !== null) {
      draft.settlement.prevCarryoverActual = paToNum(prevSnap.summary.carryover, 0);
      updatedCount += 1;
    }
    if (feeRows.length) {
      draft.settlement.feeIncomeActual = sumAmounts(feeRows);
      if (hasAnyBudget(feeRows)) draft.settlement.feeIncomeBudget = sumBudgets(feeRows);
      updatedCount += 1;
    }
    if (miscRows.length) {
      draft.settlement.miscIncomeActual = sumAmounts(miscRows);
      if (hasAnyBudget(miscRows)) draft.settlement.miscIncomeBudget = sumBudgets(miscRows);
      updatedCount += 1;
    }
    if (councilRows.length) {
      draft.settlement.studentCouncilActual = sumAmounts(councilRows);
      if (hasAnyBudget(councilRows)) draft.settlement.studentCouncilBudget = sumBudgets(councilRows);
      updatedCount += 1;
    }

    // 学校活動費支出内訳（前年度実績）へ科目名で自動マッピング（0円も反映・重複マッチ防止）
    const usedPrevExpSet = new Set();
    for (const sItem of (draft.settlement.schoolActivityItems || [])) {
      const matched = matchRow(exp, sItem.label, usedPrevExpSet);
      if (matched) {
        sItem.amount = paToNum(matched.amount, 0);
        if (matched.note && !sItem.note) sItem.note = String(matched.note);
        updatedCount += 1;
      }
    }
    if (hasAnyBudget(exp)) {
      const expBudgetSum = sumBudgets(exp);
      if (expBudgetSum > 0) draft.settlement.schoolActivityBudget = expBudgetSum;
    }

    if (draft.schoolActivitySheet) {
      const shInc = draft.schoolActivitySheet.incomeItems || [];
      if (shInc[0] && feeRows.length) shInc[0].prevActual = sumAmounts(feeRows);
      if (shInc[1] && miscRows.length) shInc[1].prevActual = sumAmounts(miscRows);
      if (shInc[2] && councilRows.length) shInc[2].prevActual = sumAmounts(councilRows);
      const usedShPrevExpSet = new Set();
      for (const eRow of (draft.schoolActivitySheet.expenseItems || [])) {
        const matched = matchRow(exp, eRow.label, usedShPrevExpSet);
        if (matched) {
          eRow.prevActual = paToNum(matched.amount, 0);
          if (matched.note && !eRow.prevNote) eRow.prevNote = String(matched.note);
        }
      }
    }

    // 保護者活動費が入力済み、または予算案の繰越金が未入力(0)のときのみ自動反映（過大な誤上書きを防止）
    const calc = computeParentAssemblySettlement(draft.settlement);
    if (opts.syncCarryover !== false && (calc.parentActivityActual > 0 || paToNum(draft.budget.carryover, 0) === 0)) {
      draft.budget.carryover = Math.max(0, calc.carryOverToNext);
    }
  }

  if (curSnap && curSnap.breakdown) {
    const curInc = Array.isArray(curSnap.breakdown.income) ? curSnap.breakdown.income : [];
    const curExp = Array.isArray(curSnap.breakdown.expense) ? curSnap.breakdown.expense : [];
    if (draft.schoolActivitySheet) {
      const shInc = draft.schoolActivitySheet.incomeItems || [];
      const feeRows = curInc.filter(r => /保護者会|学校活動費/.test(String(r?.name || '')));
      const miscRows = curInc.filter(r => /雑収入|チケット/.test(String(r?.name || '')));
      const councilRows = curInc.filter(r => /生徒会/.test(String(r?.name || '')));
      if (shInc[0] && feeRows.length && hasAnyBudget(feeRows)) {
        shInc[0].nextBudget = sumBudgets(feeRows);
        updatedCount += 1;
      }
      if (shInc[1] && miscRows.length && hasAnyBudget(miscRows)) {
        shInc[1].nextBudget = sumBudgets(miscRows);
        updatedCount += 1;
      }
      if (shInc[2] && councilRows.length && hasAnyBudget(councilRows)) {
        shInc[2].nextBudget = sumBudgets(councilRows);
        updatedCount += 1;
      }
      const usedCurExpSet = new Set();
      for (const eRow of (draft.schoolActivitySheet.expenseItems || [])) {
        const matched = matchRow(curExp, eRow.label, usedCurExpSet);
        if (matched && matched.budget !== null && matched.budget !== undefined) {
          eRow.nextBudget = paToNum(matched.budget, 0);
          if (matched.note && !eRow.nextNote) eRow.nextNote = String(matched.note);
          updatedCount += 1;
        }
      }
    }
  }
  return updatedCount;
}

// ----------------------------------------------------------------------------
// 3. UI レンダリング
// ----------------------------------------------------------------------------

function ensureParentAssemblyDraftInitialized(s = {}) {
  const fy = paToNum(ADV_STATE.selectedYear, typeof getDefaultAdvisorFiscalYear === 'function' ? getDefaultAdvisorFiscalYear() : new Date().getFullYear());
  if (!ADV_STATE.assemblyDraft) {
    ADV_STATE.assemblyDraft = createDefaultParentAssemblyDraft(fy, s);
  } else {
    ADV_STATE.assemblyDraft = normalizeParentAssemblyDraft(ADV_STATE.assemblyDraft, fy, s);
  }
  if (!ADV_STATE.assemblySection) ADV_STATE.assemblySection = 'cover';
  return ADV_STATE.assemblyDraft;
}

function renderParentAssemblySectionEditor(d) {
  const sec = ADV_STATE.assemblySection || 'cover';
  const prevFy = d.fiscalYear - 1;

  if (sec === 'cover') {
    return `
      <div class="space-y-3 p-3 rounded-2xl bg-slate-50 border border-slate-200">
        <div class="text-xs font-extrabold text-slate-800">① 表紙・総会次第</div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div>
            <label class="block text-[11px] font-bold text-slate-600 mb-0.5">学校名</label>
            <input id="pa-school" type="text" value="${paEsc(d.schoolName)}" class="w-full min-h-[44px] px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
          </div>
          <div>
            <label class="block text-[11px] font-bold text-slate-600 mb-0.5">部活動名</label>
            <input id="pa-club" type="text" value="${paEsc(d.clubName)}" class="w-full min-h-[44px] px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
          </div>
          <div class="sm:col-span-2">
            <label class="block text-[11px] font-bold text-slate-600 mb-0.5">総会タイトル</label>
            <input id="pa-title" type="text" value="${paEsc(d.meetingTitle)}" class="w-full min-h-[44px] px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
          </div>
          <div>
            <label class="block text-[11px] font-bold text-slate-600 mb-0.5">開催日時</label>
            <input id="pa-date-txt" type="text" value="${paEsc(d.meetingDateText)}" class="w-full min-h-[44px] px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
          </div>
          <div>
            <label class="block text-[11px] font-bold text-slate-600 mb-0.5">会場</label>
            <input id="pa-venue" type="text" value="${paEsc(d.meetingVenue)}" class="w-full min-h-[44px] px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
          </div>
        </div>
        <div class="space-y-1.5">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] font-bold text-slate-700">Ⅰ 総会議事</span>
            <button type="button" id="pa-agenda-add" class="min-h-[36px] px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-extrabold">＋ 追加</button>
          </div>
          ${(d.agendaItems || []).map((t, idx) => `
            <div class="flex items-center gap-1.5">
              <span class="text-xs font-bold text-slate-500 shrink-0">(${idx + 1})</span>
              <input type="text" class="pa-agenda-inp flex-1 min-w-0 min-h-[44px] px-2.5 py-1 rounded-xl bg-white border border-slate-200 text-xs" data-idx="${idx}" value="${paEsc(t)}">
              <button type="button" class="pa-agenda-del min-w-[44px] min-h-[44px] rounded-xl bg-rose-50 text-rose-700 font-bold shrink-0" data-idx="${idx}" aria-label="議事行を削除">×</button>
            </div>
          `).join('')}
        </div>
        <div class="space-y-1.5">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] font-bold text-slate-700">Ⅱ 自己紹介等</span>
            <button type="button" id="pa-intro-add" class="min-h-[36px] px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-extrabold">＋ 追加</button>
          </div>
          ${(d.introItems || []).map((t, idx) => `
            <div class="flex items-center gap-1.5">
              <span class="text-xs font-bold text-slate-500 shrink-0">(${idx + 1})</span>
              <input type="text" class="pa-intro-inp flex-1 min-w-0 min-h-[44px] px-2.5 py-1 rounded-xl bg-white border border-slate-200 text-xs" data-idx="${idx}" value="${paEsc(t)}">
              <button type="button" class="pa-intro-del min-w-[44px] min-h-[44px] rounded-xl bg-rose-50 text-rose-700 font-bold shrink-0" data-idx="${idx}" aria-label="項目を削除">×</button>
            </div>
          `).join('')}
        </div>
        <div class="flex flex-wrap gap-3 pt-1 text-xs font-bold text-slate-700">
          <label class="inline-flex items-center gap-2 min-h-[44px] cursor-pointer">
            <input id="pa-opt-backcover" type="checkbox" class="w-4 h-4 accent-indigo-600" ${d.includeLogoBackCover ? 'checked' : ''}>
            <span>表紙裏（添付資料案内ページ）を含める</span>
          </label>
          <label class="inline-flex items-center gap-2 min-h-[44px] ${d.includeLogoBackCover ? 'cursor-pointer' : 'opacity-50 cursor-not-allowed'}">
            <input id="pa-opt-logo" type="checkbox" class="w-4 h-4 accent-indigo-600" ${d.showClubLogo ? 'checked' : ''} ${d.includeLogoBackCover ? '' : 'disabled'}>
            <span>表紙裏にロゴを表示</span>
          </label>
        </div>
        <div>
          <label class="block text-[11px] font-bold text-slate-600 mb-0.5">表紙裏 添付資料案内文</label>
          <input id="pa-attached-label" type="text" value="${paEsc(d.attachedDocLabel || '')}" class="w-full min-h-[44px] px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold ${d.includeLogoBackCover ? '' : 'opacity-50'}" placeholder="添付資料　保護者会会則" ${d.includeLogoBackCover ? '' : 'disabled'}>
        </div>
      </div>
    `;
  }

  if (sec === 'activity') {
    const renderActList = (rows, key, title) => `
      <div class="space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <span class="text-xs font-extrabold text-slate-800">${title}</span>
          <button type="button" class="pa-act-add min-h-[36px] px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-extrabold" data-key="${key}">＋ 行を追加</button>
        </div>
        ${(rows || []).map((r, idx) => `
          <div class="p-2 rounded-xl bg-white border border-slate-200 space-y-1.5">
            <div class="flex items-center gap-1.5">
              <input type="text" class="pa-act-inp w-24 shrink-0 min-w-0 min-h-[40px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold" data-key="${key}" data-idx="${idx}" data-field="eraLabel" value="${paEsc(r.eraLabel)}" placeholder="令和〇年">
              <input type="text" class="pa-act-inp w-24 shrink-0 min-w-0 min-h-[40px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold" data-key="${key}" data-idx="${idx}" data-field="monthText" value="${paEsc(r.monthText)}" placeholder="6月">
              <button type="button" class="pa-act-del ml-auto min-w-[40px] min-h-[40px] rounded-lg bg-rose-50 text-rose-700 font-bold" data-key="${key}" data-idx="${idx}" aria-label="行を削除">×</button>
            </div>
            <textarea rows="2" class="pa-act-inp w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs" data-key="${key}" data-idx="${idx}" data-field="content" placeholder="内容">${paEsc(r.content)}</textarea>
          </div>
        `).join('')}
      </div>
    `;
    return `
      <div class="space-y-4 p-3 rounded-2xl bg-slate-50 border border-slate-200">
        ${renderActList(d.activityReport, 'activityReport', `②-1 年間活動報告（${prevFy}年度）`)}
        ${renderActList(d.activityPlan, 'activityPlan', `②-2 年間活動計画案（${d.fiscalYear}年度）`)}
      </div>
    `;
  }

  if (sec === 'settlement') {
    const st = d.settlement;
    const calc = computeParentAssemblySettlement(st);
    const numRow = (label, bKey, aKey, nKey) => `
      <div class="p-2 rounded-xl bg-white border border-slate-200 space-y-1.5">
        <div class="text-xs font-extrabold text-slate-800">${label}</div>
        <div class="grid grid-cols-2 gap-1.5">
          <div>
            <label class="block text-[10px] font-bold text-slate-500">予算額</label>
            <input type="number" class="pa-st-num w-full min-h-[40px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-right" data-field="${bKey}" value="${paToNum(st[bKey])}">
          </div>
          <div>
            <label class="block text-[10px] font-bold text-slate-500">決算額</label>
            <input type="number" class="pa-st-num w-full min-h-[40px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-right" data-field="${aKey}" value="${paToNum(st[aKey])}">
          </div>
        </div>
        ${nKey ? `<input type="text" class="pa-st-txt w-full min-h-[40px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs" data-field="${nKey}" value="${paEsc(st[nKey] || '')}" placeholder="備考">` : ''}
      </div>
    `;
    const renderSubList = (items, listKey, title, budgetField, noteField) => `
      <div class="space-y-1.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-xs font-extrabold text-slate-800">${title}</span>
          <button type="button" class="pa-st-add min-h-[36px] px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-extrabold" data-list="${listKey}">＋ 内訳追加</button>
        </div>
        <div class="flex flex-wrap items-center gap-2 text-xs">
          <span class="font-bold text-slate-600 shrink-0">親科目 予算額：</span>
          <input type="number" class="pa-st-num w-32 min-h-[40px] px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs font-bold text-right" data-field="${budgetField}" value="${paToNum(st[budgetField])}">
          ${noteField ? `<input type="text" class="pa-st-txt flex-1 min-w-[160px] min-h-[40px] px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs" data-field="${noteField}" value="${paEsc(st[noteField] || '')}" placeholder="親科目 備考">` : ''}
        </div>
        ${(items || []).map((it, idx) => `
          <div class="grid grid-cols-12 gap-1.5 items-center bg-white p-1.5 rounded-xl border border-slate-200">
            <input type="text" class="pa-st-item col-span-5 sm:col-span-4 min-w-0 min-h-[40px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold" data-list="${listKey}" data-idx="${idx}" data-field="label" value="${paEsc(it.label)}" placeholder="内訳名">
            <input type="number" class="pa-st-item col-span-5 sm:col-span-3 min-w-0 min-h-[40px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-right" data-list="${listKey}" data-idx="${idx}" data-field="amount" value="${paToNum(it.amount)}">
            <button type="button" class="pa-st-del col-span-2 sm:col-span-1 min-h-[40px] rounded-lg bg-rose-50 text-rose-700 font-bold" data-list="${listKey}" data-idx="${idx}" aria-label="内訳を削除">×</button>
            <input type="text" class="pa-st-item col-span-12 sm:col-span-4 min-w-0 min-h-[40px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs" data-list="${listKey}" data-idx="${idx}" data-field="note" value="${paEsc(it.note || '')}" placeholder="備考">
          </div>
        `).join('')}
      </div>
    `;
    return `
      <div class="space-y-3 p-3 rounded-2xl bg-slate-50 border border-slate-200">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="text-xs font-extrabold text-slate-800">③ ${prevFy}年度 決算報告（次年度繰越：<span id="pa-st-carry-val" class="text-emerald-700">¥${paFmt(calc.carryOverToNext)}</span>）</div>
          <button type="button" id="pa-sync-carry-btn" class="min-h-[38px] px-2.5 py-1 rounded-xl bg-emerald-600 text-white text-[11px] font-extrabold">🔗 繰越金を予算案へ反映</button>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
          ${numRow('前年度繰越金', 'prevCarryoverBudget', 'prevCarryoverActual', '')}
          ${numRow('保護者会費（学校活動費）', 'feeIncomeBudget', 'feeIncomeActual', 'feeIncomeNote')}
          ${numRow('雑収入', 'miscIncomeBudget', 'miscIncomeActual', 'miscIncomeNote')}
          ${numRow('生徒会費より', 'studentCouncilBudget', 'studentCouncilActual', 'studentCouncilNote')}
        </div>
        ${renderSubList(st.parentActivityItems, 'parentActivityItems', '支出：保護者活動費 内訳', 'parentActivityBudget', 'parentActivityNote')}
        ${renderSubList(st.schoolActivityItems, 'schoolActivityItems', '支出：学校活動費 内訳', 'schoolActivityBudget', '')}
        ${numRow('予備費', 'reserveBudget', 'reserveActual', 'reserveNote')}
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
          <div>
            <label class="block text-[11px] font-bold text-slate-600 mb-0.5">会計担当者氏名</label>
            <input type="text" class="pa-st-txt w-full min-h-[44px] px-2.5 py-1 rounded-xl bg-white border border-slate-200 text-xs font-bold" data-field="treasurerName" value="${paEsc(st.treasurerName || '')}">
          </div>
          <div>
            <label class="block text-[11px] font-bold text-slate-600 mb-0.5">会計監査氏名</label>
            <input type="text" class="pa-st-txt w-full min-h-[44px] px-2.5 py-1 rounded-xl bg-white border border-slate-200 text-xs font-bold" data-field="auditorName" value="${paEsc(st.auditorName || '')}">
          </div>
          <div>
            <label class="block text-[11px] font-bold text-slate-600 mb-0.5">印影表記</label>
            <input type="text" class="pa-st-txt w-full min-h-[44px] px-2.5 py-1 rounded-xl bg-white border border-slate-200 text-xs" data-field="omitSealText" value="${paEsc(st.omitSealText || '')}">
          </div>
          <div class="sm:col-span-3">
            <label class="block text-[11px] font-bold text-slate-600 mb-0.5">監査所見文</label>
            <input type="text" class="pa-st-txt w-full min-h-[44px] px-2.5 py-1 rounded-xl bg-white border border-slate-200 text-xs" data-field="auditText" value="${paEsc(st.auditText || '')}" placeholder="監査の結果、上記の記載に誤りのないことを報告いたします。">
          </div>
        </div>
      </div>
    `;
  }

  if (sec === 'schoolSheet') {
    const sh = d.schoolActivitySheet;
    const renderCmpList = (rows, key, title) => `
      <div class="space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <span class="text-xs font-extrabold text-slate-800">${title}</span>
          <button type="button" class="pa-sh-add min-h-[36px] px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-extrabold" data-key="${key}">＋ 項目追加</button>
        </div>
        ${(rows || []).map((r, idx) => `
          <div class="p-2 rounded-xl bg-white border border-slate-200 space-y-1.5">
            <div class="flex items-center gap-1.5">
              <input type="text" class="pa-sh-inp flex-1 min-w-0 min-h-[40px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold" data-key="${key}" data-idx="${idx}" data-field="label" value="${paEsc(r.label)}" placeholder="科目名">
              <button type="button" class="pa-sh-del min-w-[40px] min-h-[40px] rounded-lg bg-rose-50 text-rose-700 font-bold" data-key="${key}" data-idx="${idx}" aria-label="項目を削除">×</button>
            </div>
            <div class="grid grid-cols-2 gap-1.5">
              <input type="number" class="pa-sh-inp min-h-[40px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-right" data-key="${key}" data-idx="${idx}" data-field="prevActual" value="${paToNum(r.prevActual)}" placeholder="${prevFy}決算">
              <input type="number" class="pa-sh-inp min-h-[40px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-right" data-key="${key}" data-idx="${idx}" data-field="nextBudget" value="${r.nextBudget === null || r.nextBudget === undefined ? '' : paToNum(r.nextBudget)}" placeholder="空欄＝相殺">
              <input type="text" class="pa-sh-inp min-h-[40px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs" data-key="${key}" data-idx="${idx}" data-field="prevNote" value="${paEsc(r.prevNote || '')}" placeholder="${prevFy}備考">
              <input type="text" class="pa-sh-inp min-h-[40px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs" data-key="${key}" data-idx="${idx}" data-field="nextNote" value="${paEsc(r.nextNote || '')}" placeholder="${d.fiscalYear}備考">
            </div>
          </div>
        `).join('')}
      </div>
    `;
    return `
      <div class="space-y-3 p-3 rounded-2xl bg-slate-50 border border-slate-200">
        <label class="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
          <input id="pa-opt-sh-inc" type="checkbox" class="w-4 h-4 accent-indigo-600" ${d.includeSchoolActivitySheet !== false ? 'checked' : ''}>
          <span>印刷・PDFに「別紙：学校活動費まとめ＆予算比較表」を含める</span>
        </label>
        <div>
          <label class="block text-[11px] font-bold text-slate-600 mb-0.5">比較表タイトル</label>
          <input id="pa-sh-title" type="text" value="${paEsc(sh.title || '')}" class="w-full min-h-[44px] px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
        </div>
        ${renderCmpList(sh.incomeItems, 'incomeItems', '1 収入（予算案が空欄の行は「相殺」表示）')}
        ${renderCmpList(sh.expenseItems, 'expenseItems', '2 支出')}
      </div>
    `;
  }

  if (sec === 'budget') {
    const b = d.budget;
    const calc = computeParentAssemblyBudget(b);
    const reqFee = computeParentAssemblyRequiredFee(b);
    return `
      <div class="space-y-3 p-3 rounded-2xl bg-slate-50 border border-slate-200">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="text-xs font-extrabold text-slate-800">⑤ ${d.fiscalYear}年度 予算案（収入計：<span id="pa-b-inc-val">¥${paFmt(calc.incomeTotal)}</span> ／ 支出計：<span id="pa-b-exp-val">¥${paFmt(calc.expenseTotal)}</span> ／ 差額：<span id="pa-b-bal-val" class="${calc.balance === 0 ? 'text-emerald-700' : 'text-rose-700'}">¥${paFmt(calc.balance)}</span>）</div>
          <div class="flex flex-wrap items-center gap-1.5">
            <button type="button" id="pa-roster-count-btn" class="min-h-[38px] px-2.5 py-1 rounded-xl bg-indigo-50 text-indigo-800 border border-indigo-200 text-[11px] font-extrabold">👥 名簿から人数取込</button>
            <button type="button" id="pa-auto-reserve-btn" class="min-h-[38px] px-2.5 py-1 rounded-xl bg-emerald-600 text-white text-[11px] font-extrabold">⚖️ 予備費を自動算出</button>
          </div>
        </div>
        <div>
          <label class="block text-[11px] font-bold text-slate-600 mb-0.5">前年度繰越金（円）</label>
          <input id="pa-b-carry" type="number" value="${paToNum(b.carryover)}" class="w-40 min-h-[44px] px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-right">
        </div>
        <div class="space-y-1.5">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] font-bold text-slate-700">保護者会費（学年別単価 × 人数）</span>
            <button type="button" id="pa-b-grade-add" class="min-h-[36px] px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-extrabold">＋ 区分追加</button>
          </div>
          ${(b.gradeFees || []).map((g, idx) => `
            <div class="grid grid-cols-12 gap-1.5 items-center bg-white p-2 rounded-xl border border-slate-200">
              <input type="text" class="pa-b-grade col-span-4 sm:col-span-4 min-w-0 min-h-[40px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold" data-idx="${idx}" data-field="label" value="${paEsc(g.label)}">
              <input type="number" class="pa-b-grade col-span-3 sm:col-span-4 min-w-0 min-h-[40px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-right" data-idx="${idx}" data-field="unitPrice" value="${paToNum(g.unitPrice)}" placeholder="単価">
              <div class="col-span-3 sm:col-span-3 flex items-center gap-1">
                <input type="number" min="0" class="pa-b-grade w-full min-w-0 min-h-[40px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-right" data-idx="${idx}" data-field="count" value="${paToNum(g.count)}" placeholder="名">
                <span class="text-xs font-bold text-slate-500 shrink-0">名</span>
              </div>
              <button type="button" class="pa-b-grade-del col-span-2 sm:col-span-1 min-h-[40px] rounded-lg bg-rose-50 text-rose-700 font-bold" data-idx="${idx}" aria-label="学年区分を削除">×</button>
            </div>
          `).join('')}
        </div>
        <div id="pa-b-fee-helper" class="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div class="space-y-0.5">
            <div class="font-extrabold text-amber-950">逆算目安（1・2年次生1人あたり／計${reqFee.g12Count}名）：
              <span class="tabular-nums">厳密 ${reqFee.requiredUnitExact !== null ? `¥${paFmt(reqFee.requiredUnitExact)}` : '—'}</span> ／
              <span class="tabular-nums">500円単位 ${reqFee.requiredUnit500 !== null ? `¥${paFmt(reqFee.requiredUnit500)}` : '—'}</span> ／
              <span class="tabular-nums text-indigo-900">1,000円単位 ${reqFee.requiredUnit1000 !== null ? `¥${paFmt(reqFee.requiredUnit1000)}` : '—'}</span>
            </div>
            <div class="text-[11px] text-amber-900/90 tabular-nums">新入生が ±3名 変動すると収入が ±¥${paFmt(reqFee.delta3Amount)} 変わります</div>
          </div>
          ${reqFee.requiredUnit1000 !== null ? '<button type="button" id="pa-apply-req-fee-btn" class="min-h-[36px] px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold shrink-0">1,000円目安を1・2年次単価へ反映</button>' : ''}
        </div>
        <div class="space-y-1.5">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] font-bold text-slate-700">その他収入（生徒会費・寄付金等）</span>
            <button type="button" id="pa-b-exinc-add" class="min-h-[36px] px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-extrabold">＋ 収入項目追加</button>
          </div>
          ${(b.extraIncomeItems || []).length === 0 ? '<div class="text-[11px] text-slate-500 px-1">（その他収入なし）</div>' : (b.extraIncomeItems || []).map((it, idx) => `
            <div class="grid grid-cols-12 gap-1.5 items-center bg-white p-2 rounded-xl border border-slate-200">
              <input type="text" class="pa-b-exinc col-span-5 sm:col-span-4 min-w-0 min-h-[40px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold" data-idx="${idx}" data-field="label" value="${paEsc(it.label)}" placeholder="収入科目">
              <input type="number" class="pa-b-exinc col-span-5 sm:col-span-3 min-w-0 min-h-[40px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-right" data-idx="${idx}" data-field="amount" value="${paToNum(it.amount)}">
              <button type="button" class="pa-b-exinc-del col-span-2 sm:col-span-1 min-h-[40px] rounded-lg bg-rose-50 text-rose-700 font-bold" data-idx="${idx}" aria-label="その他収入を削除">×</button>
              <input type="text" class="pa-b-exinc col-span-12 sm:col-span-4 min-w-0 min-h-[40px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs" data-idx="${idx}" data-field="note" value="${paEsc(it.note || '')}" placeholder="備考">
            </div>
          `).join('')}
        </div>
        <div class="space-y-1.5">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] font-bold text-slate-700">支出の部</span>
            <button type="button" id="pa-b-exp-add" class="min-h-[36px] px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-extrabold">＋ 項目追加</button>
          </div>
          ${(b.expenseItems || []).map((it, idx) => `
            <div class="grid grid-cols-12 gap-1.5 items-center bg-white p-2 rounded-xl border border-slate-200">
              <input type="text" class="pa-b-exp col-span-5 sm:col-span-4 min-w-0 min-h-[40px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold" data-idx="${idx}" data-field="label" value="${paEsc(it.label)}">
              <input type="number" class="pa-b-exp col-span-5 sm:col-span-3 min-w-0 min-h-[40px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-right" data-idx="${idx}" data-field="amount" value="${paToNum(it.amount)}">
              <button type="button" class="pa-b-exp-del col-span-2 sm:col-span-1 min-h-[40px] rounded-lg bg-rose-50 text-rose-700 font-bold" data-idx="${idx}" aria-label="支出項目を削除">×</button>
              <input type="text" class="pa-b-exp col-span-12 sm:col-span-4 min-w-0 min-h-[40px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs" data-idx="${idx}" data-field="note" value="${paEsc(it.note || '')}" placeholder="備考">
            </div>
          `).join('')}
        </div>
        <div>
          <label class="block text-[11px] font-bold text-slate-700 mb-0.5">※今年度の予算編成について（1行1箇条書き）</label>
          <textarea id="pa-b-policy" rows="4" class="w-full px-2.5 py-2 rounded-xl bg-white border border-slate-200 text-xs">${paEsc((b.budgetPolicyNotes || []).join('\n'))}</textarea>
        </div>
      </div>
    `;
  }

  if (sec === 'officers') {
    return `
      <div class="space-y-2.5 p-3 rounded-2xl bg-slate-50 border border-slate-200">
        <div class="flex items-center justify-between gap-2">
          <span class="text-xs font-extrabold text-slate-800">⑥ ${d.fiscalYear}年度 保護者会役員</span>
          <button type="button" id="pa-off-add" class="min-h-[36px] px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-extrabold">＋ 役員追加</button>
        </div>
        ${(d.officers || []).map((o, idx) => `
          <div class="grid grid-cols-12 gap-1.5 items-center bg-white p-2 rounded-xl border border-slate-200">
            <input type="text" class="pa-off-inp col-span-4 sm:col-span-3 min-w-0 min-h-[40px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold" data-idx="${idx}" data-field="role" value="${paEsc(o.role)}" placeholder="役職">
            <input type="text" class="pa-off-inp col-span-6 sm:col-span-3 min-w-0 min-h-[40px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold" data-idx="${idx}" data-field="parentName" value="${paEsc(o.parentName)}" placeholder="保護者氏名">
            <button type="button" class="pa-off-del col-span-2 sm:col-span-1 sm:order-last min-h-[40px] rounded-lg bg-rose-50 text-rose-700 font-bold" data-idx="${idx}" aria-label="役員行を削除">×</button>
            <input type="text" class="pa-off-inp col-span-4 sm:col-span-2 min-w-0 min-h-[40px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs" data-idx="${idx}" data-field="studentGrade" value="${paEsc(o.studentGrade)}" placeholder="2年">
            <input type="text" class="pa-off-inp col-span-8 sm:col-span-3 min-w-0 min-h-[40px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs" data-idx="${idx}" data-field="studentName" value="${paEsc(o.studentName)}" placeholder="生徒氏名">
          </div>
        `).join('')}
      </div>
    `;
  }

  return `
    <div class="space-y-2.5 p-3 rounded-2xl bg-slate-50 border border-slate-200">
      <label class="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
        <input id="pa-opt-bylaws-inc" type="checkbox" class="w-4 h-4 accent-indigo-600" ${d.includeBylaws !== false ? 'checked' : ''}>
        <span>印刷・PDFに「保護者会会則・細則」を含める</span>
      </label>
      <div class="text-[11px] text-slate-600">※ <code>{{SCHOOL_NAME}}</code>・<code>{{CLUB_NAME}}</code> は出力時に基本情報へ自動置換されます。</div>
      <textarea id="pa-bylaws-txt" rows="16" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs leading-relaxed font-mono">${paEsc(d.bylawsText || '')}</textarea>
    </div>
  `;
}

function renderParentAssemblySubTab(s = {}) {
  const hasAdvAccess = typeof ensureAdvisorAccessForDocs === 'function'
    ? ensureAdvisorAccessForDocs()
    : (typeof isAdvisor === 'function' && isAdvisor());
  if (!hasAdvAccess) {
    return '';
  }
  const d = ensureParentAssemblyDraftInitialized(s);
  const saved = (ADV_STATE.documents || []).filter(x => x.doc_type === 'parent_assembly');
  const sec = d.sections || {};

  return `
    <section class="p-3.5 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="text-sm font-extrabold text-slate-900">📑 保護者会 定期総会資料（${d.fiscalYear}年度 / ${paEsc(toReiwaYearLabel(d.fiscalYear))}）</div>
        <div class="flex flex-wrap items-center gap-1.5">
          <button type="button" id="pa-rollover-btn" class="min-h-[40px] px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-extrabold">🔁 前年度から作成</button>
          <button type="button" id="pa-import-acc-btn" class="min-h-[40px] px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-extrabold">📊 会計データ取込</button>
          ${ADV_STATE.assemblyDocId ? '<button type="button" id="pa-new-btn" class="min-h-[40px] px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">＋ 新規</button>' : ''}
          <button type="button" id="pa-save-btn" class="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-800 text-white text-xs font-extrabold">${ADV_STATE.assemblyDocId ? '💾 上書き保存' : '💾 履歴保存'}</button>
          <button type="button" id="pa-print-btn" class="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">🖨️ A4一括印刷 / PDF</button>
          <button type="button" id="pa-drive-pdf-btn" class="min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold">☁️ DriveにPDF保存</button>
        </div>
      </div>

      ${(() => {
        const safeDriveUrl = typeof safeHttpUrl === 'function' ? safeHttpUrl(d.drivePdfUrl || '') : '';
        if (!safeDriveUrl) return '';
        return `
          <div class="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs">
            <span class="font-bold text-emerald-900 truncate">☁️ Drive保存済（非公開）：${paEsc(d.driveFileName || 'PDF')}</span>
            <a href="${paEsc(safeDriveUrl)}" target="_blank" rel="noopener noreferrer" class="shrink-0 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-extrabold">開く ↗</a>
          </div>
        `;
      })()}

      ${saved.length ? `
        <div class="flex items-center gap-2 text-xs">
          <span class="font-bold text-slate-500 whitespace-nowrap">保存済：</span>
          <select id="pa-history-sel" class="flex-1 min-w-0 w-full min-h-[40px] px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="">（保存済み総会資料から呼び出す…）</option>
            ${saved.map(doc => `<option value="${paEsc(doc.id)}" ${doc.id === ADV_STATE.assemblyDocId ? 'selected' : ''}>${paEsc(doc.doc_date || '')} ${paEsc(doc.title)}</option>`).join('')}
          </select>
          ${ADV_STATE.assemblyDocId ? '<button type="button" id="pa-del-btn" aria-label="保存済み総会資料を削除" class="min-w-[44px] min-h-[44px] rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold flex items-center justify-center shrink-0">🗑️</button>' : ''}
        </div>
      ` : ''}

      <div class="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold text-slate-700">
        <span class="text-slate-500">出力対象：</span>
        ${[
          ['cover', '表紙'],
          ['activity', '活動報告/計画'],
          ['settlement', '決算報告'],
          ['schoolActivitySheet', '学校活動費比較'],
          ['budget', '予算案'],
          ['officers', '役員'],
          ['bylaws', '会則']
        ].map(([k, lbl]) => `
          <label class="inline-flex items-center gap-1 cursor-pointer min-h-[32px]">
            <input type="checkbox" class="pa-sec-chk w-3.5 h-3.5 accent-indigo-600" data-sec="${k}" ${sec[k] !== false ? 'checked' : ''}>
            <span>${lbl}</span>
          </label>
        `).join('')}
      </div>

      <div class="flex items-center gap-1.5 overflow-x-auto pb-1">
        ${PA_SECTION_TABS.map(t => `
          <button type="button" data-pa-sec="${t.id}" class="pa-sec-tab shrink-0 min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap ${ADV_STATE.assemblySection === t.id ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}">${t.label}</button>
        `).join('')}
      </div>

      ${renderParentAssemblySectionEditor(d)}

      <div class="flex items-center justify-between gap-2 flex-wrap pt-1">
        <p class="sm:hidden text-[11px] font-bold text-slate-600">← 左右にスワイプして全体を確認 →</p>
        <button type="button" id="pa-fit-toggle" class="ml-auto min-h-[44px] px-3 py-1.5 rounded-xl bg-white border border-slate-300 text-slate-700 text-[11px] font-extrabold">全体表示 / 100%</button>
      </div>
      <div id="pa-preview-stage" class="p-3 sm:p-5 rounded-2xl bg-slate-100 border border-slate-200 overflow-x-auto">
        <div id="pa-preview-box" data-a4-scale-inner="1" class="mx-auto bg-white shadow-sm border border-slate-300 p-6" style="min-width:640px;max-width:794px;">
          ${buildParentAssemblyHTML(d, s)}
        </div>
      </div>
    </section>
  `;
}

// ----------------------------------------------------------------------------
// 4. イベントバインド
// ----------------------------------------------------------------------------

let _paPreviewCtrl = null;

function destroyParentAssemblyPreview() {
  if (_paPreviewCtrl && typeof _paPreviewCtrl.destroy === 'function') {
    _paPreviewCtrl.destroy();
  }
  _paPreviewCtrl = null;
}

if (typeof window !== 'undefined') {
  window.destroyParentAssemblyPreview = destroyParentAssemblyPreview;
}

function bindParentAssemblySubTab(s = {}) {
  const hasAdvAccess = typeof ensureAdvisorAccessForDocs === 'function'
    ? ensureAdvisorAccessForDocs()
    : (typeof isAdvisor === 'function' && isAdvisor());
  if (!hasAdvAccess) return;
  const d = ensureParentAssemblyDraftInitialized(s);

  const markDirty = () => {
    if (typeof ADV_STATE !== 'undefined') ADV_STATE.assemblyDirty = true;
  };
  const stage = document.getElementById('pa-preview-stage');
  destroyParentAssemblyPreview();
  if (stage && typeof bindResponsiveA4Preview === 'function') {
    _paPreviewCtrl = bindResponsiveA4Preview(stage, { baseWidth: 794, toggleBtnEl: document.getElementById('pa-fit-toggle'), defaultFit: true });
  }
  const syncPreview = () => {
    const box = document.getElementById('pa-preview-box');
    if (box) box.innerHTML = buildParentAssemblyHTML(d, s);
    const carryEl = document.getElementById('pa-st-carry-val');
    if (carryEl) carryEl.textContent = `¥${paFmt(computeParentAssemblySettlement(d.settlement).carryOverToNext)}`;
    const bc = computeParentAssemblyBudget(d.budget);
    const incEl = document.getElementById('pa-b-inc-val');
    const expEl = document.getElementById('pa-b-exp-val');
    const balEl = document.getElementById('pa-b-bal-val');
    if (incEl) incEl.textContent = `¥${paFmt(bc.incomeTotal)}`;
    if (expEl) expEl.textContent = `¥${paFmt(bc.expenseTotal)}`;
    if (balEl) {
      balEl.textContent = `¥${paFmt(bc.balance)}`;
      balEl.className = bc.balance === 0 ? 'text-emerald-700' : 'text-rose-700';
    }
    if (_paPreviewCtrl && typeof _paPreviewCtrl.refresh === 'function') {
      requestAnimationFrame(() => {
        if (_paPreviewCtrl && typeof _paPreviewCtrl.refresh === 'function') _paPreviewCtrl.refresh();
      });
    }
  };

  // セクションタブ・出力チェック（上部バーと各タブ内チェックを双方向同期）
  document.querySelectorAll('.pa-sec-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      ADV_STATE.assemblySection = btn.dataset.paSec || 'cover';
      renderView();
    });
  });
  document.querySelectorAll('.pa-sec-chk').forEach(chk => {
    chk.addEventListener('change', () => {
      const k = chk.dataset.sec;
      const checked = Boolean(chk.checked);
      d.sections = d.sections || {};
      d.sections[k] = checked;
      if (k === 'schoolActivitySheet') {
        d.includeSchoolActivitySheet = checked;
        const shChk = document.getElementById('pa-opt-sh-inc');
        if (shChk) shChk.checked = checked;
      } else if (k === 'bylaws') {
        d.includeBylaws = checked;
        const byChk = document.getElementById('pa-opt-bylaws-inc');
        if (byChk) byChk.checked = checked;
      }
      markDirty();
      syncPreview();
    });
  });

  // 保存済み呼出・新規・削除・保存・印刷
  document.getElementById('pa-history-sel')?.addEventListener('change', async e => {
    const nextId = e.target.value;
    if (ADV_STATE.assemblyDirty) {
      const ok = await openConfirmDialog({
        title: '未保存の変更を破棄して切替',
        message: '編集中の内容に未保存の変更があります。破棄して切り替えますか？',
        confirmLabel: '破棄して切替',
        tone: 'danger'
      });
      if (!ok) {
        e.target.value = ADV_STATE.assemblyDocId || '';
        return;
      }
    }
    const doc = (ADV_STATE.documents || []).find(x => x.id === nextId);
    if (!doc) {
      ADV_STATE.assemblyDocId = '';
      ADV_STATE.assemblyDraft = null;
      ADV_STATE.assemblyDirty = false;
      renderView();
      return;
    }
    ADV_STATE.assemblyDocId = doc.id;
    ADV_STATE.assemblyDraft = normalizeParentAssemblyDraft(doc.payload, ADV_STATE.selectedYear, s);
    ADV_STATE.assemblyDirty = false;
    renderView();
  });
  document.getElementById('pa-new-btn')?.addEventListener('click', async () => {
    if (ADV_STATE.assemblyDirty) {
      const ok = await openConfirmDialog({
        title: '未保存の変更を破棄して新規作成',
        message: '編集中の内容に未保存の変更があります。破棄して新規作成しますか？',
        confirmLabel: '破棄して新規',
        tone: 'danger'
      });
      if (!ok) return;
    }
    ADV_STATE.assemblyDocId = '';
    ADV_STATE.assemblyDraft = null;
    ADV_STATE.assemblyDirty = false;
    renderView();
  });
  document.getElementById('pa-del-btn')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
    if (!ADV_STATE.assemblyDocId) return;
    const ok = await openConfirmDialog({
      title: '総会資料を削除',
      message: '選択中の保存済み保護者総会資料を削除しますか？',
      confirmLabel: '削除する',
      tone: 'danger',
      stackButtons: true
    });
    if (!ok) return;
    let delRes;
    try {
      delRes = await sb.from('advisor_documents').delete().eq('id', ADV_STATE.assemblyDocId).select('id');
      if (!ensureAdvisorAccessForDocs()) return;
      assertAffectedRows(delRes, 1, '総会資料が見つからないか、削除権限がありません');
    } catch (err) {
      if (!ensureAdvisorAccessForDocs()) return;
      showToast(`削除失敗：${err?.message || err}`, 'error');
      return;
    }
    ADV_STATE.assemblyDocId = '';
    ADV_STATE.assemblyDraft = null;
    ADV_STATE.assemblyDirty = false;
    await loadAdvisorDocsData(true);
    if (!ensureAdvisorAccessForDocs()) return;
    renderView();
    showToast('総会資料を削除しました', 'success');
  }));
  document.getElementById('pa-save-btn')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    if (btn) btn.disabled = true;
    try {
      const todayIso = typeof advTodayIso === 'function' ? advTodayIso() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
      const rec = {
        fiscal_year: ADV_STATE.selectedYear,
        doc_type: 'parent_assembly',
        title: `${d.fiscalYear}年度 ${d.clubName || '合唱部'}保護者会 定期総会資料`,
        doc_date: d.docDate || todayIso,
        payload: d
      };
      if (ADV_STATE.assemblyDocId) {
        const updRes = await sb.from('advisor_documents').update(rec).eq('id', ADV_STATE.assemblyDocId).select('id');
        assertAffectedRows(updRes, 1, '総会資料が見つからないか、更新権限がありません');
      } else {
        const { data, error } = await sb.from('advisor_documents').insert(rec).select().single();
        if (error) throw error;
        ADV_STATE.assemblyDocId = data.id;
      }
      if (!ensureAdvisorAccessForDocs()) return;
      if (typeof window.syncAdvisorAutoWorkflowTask === 'function') {
        await window.syncAdvisorAutoWorkflowTask({
          kind: 'docs',
          fiscalYear: Number(ADV_STATE.selectedYear),
          itemKey: `adv_assembly:${ADV_STATE.selectedYear}`,
          title: `[保護者総会資料] ${ADV_STATE.selectedYear}年度 定期総会資料（確認・印刷・配布）`,
          dueDate: d.meetingDate || '',
          phase: 'assembly',
          phaseLabel: '📑 保護者総会資料'
        }).catch(() => {});
      }
      ADV_STATE.assemblyDirty = false;
      await loadAdvisorDocsData(true);
      if (!ensureAdvisorAccessForDocs()) return;
      renderView();
      showToast('保護者総会資料を保存しました', 'success');
    } catch (err) {
      showToast(`保存失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  });
  document.getElementById('pa-print-btn')?.addEventListener('click', async () => {
    if (d.includeLogoBackCover && d.showClubLogo && typeof Image === 'function') {
      await new Promise(resolve => {
        const timer = setTimeout(resolve, 600);
        const img = new Image();
        img.onload = () => { clearTimeout(timer); resolve(); };
        img.onerror = () => { clearTimeout(timer); resolve(); };
        img.src = './icons/icon-192.png';
      });
    }
    const html = buildParentAssemblyHTML(d, s);
    const title = `${d.fiscalYear}年度_${d.clubName || '合唱部'}保護者会_定期総会資料`;
    if (typeof printHtmlViaPrintRoot === 'function') {
      printHtmlViaPrintRoot(html, title, { pageStyle: getParentAssemblyPageRuleCSS() });
    } else {
      window.print();
    }
  });
  document.getElementById('pa-drive-pdf-btn')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
    try {
      const fullHtml = buildParentAssemblyHTML(d, s);
      const doc = new DOMParser().parseFromString(fullHtml, 'text/html');
      const styleHtml = Array.from(doc.querySelectorAll('style')).map(el => el.outerHTML).join('\n');
      const pageNodes = Array.from(doc.querySelectorAll('.pa-page'));
      const pages = pageNodes.length > 0
        ? pageNodes.map(node => ({
          html: `${styleHtml}<div class="pa-doc">${node.outerHTML}</div>`,
          fitSinglePage: !node.classList.contains('pa-page-flow')
        }))
        : [{ html: fullHtml, fitSinglePage: false }];
      const fyReiwa = Number(d.fiscalYear) - 2018;
      const fyLabel = fyReiwa >= 1 ? `令和${String(fyReiwa).replace(/[0-9]/g, ch => String.fromCharCode(ch.charCodeAt(0) + 0xFEE0))}` : `${d.fiscalYear}年度`;
      const fileName = `${fyLabel}_${String(d.clubName || '合唱部').replace(/[\\/:*?"<>|\s]+/g, '_')}_保護者会_定期総会資料.pdf`;
      showToast('総会資料PDFを生成してGoogleドライブへ保存中...', 'info');
      const res = await savePrintableHtmlPdfToDrive({
        pages,
        fileName,
        category: 'advisor_doc_pdf',
        subFolder: `${fyLabel}/顧問文書PDF`,
        marginMm: 10
      });
      d.drivePdfUrl = res.fileUrl;
      d.driveFileName = res.fileName || fileName;
      let dbWarn = false;
      if (ADV_STATE.assemblyDocId) {
        try {
          const updRes = await sb.from('advisor_documents').update({ payload: d }).eq('id', ADV_STATE.assemblyDocId).select('id');
          assertAffectedRows(updRes, 1, '保存済み総会資料のDrive URL更新に失敗しました');
          const hit = (ADV_STATE.documents || []).find(docItem => docItem.id === ADV_STATE.assemblyDocId);
          if (hit) hit.payload = JSON.parse(JSON.stringify(d));
        } catch (dbErr) {
          dbWarn = true;
          console.warn('[ParentAssembly] PDF saved to Drive but DB URL update failed:', dbErr);
        }
      }
      showToast(
        dbWarn
          ? '☁️ Drive保存は完了しましたが、履歴URLのDB反映に失敗しました（上書き保存で反映してください）'
          : `☁️ Googleドライブ（非公開）に保存しました：${res.fileName || fileName}`,
        dbWarn ? 'warn' : 'success'
      );
      renderView();
    } catch (err) {
      showToast(`Drive保存失敗：${err?.message || err}`, 'error');
    }
  }, { label: '⏳ PDF保存中...' }));

  // 前年度から年度送り作成
  document.getElementById('pa-rollover-btn')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    if (btn) btn.disabled = true;
    try {
      const prevFy = Number(ADV_STATE.selectedYear) - 1;
      const { data, error } = await sb
        .from('advisor_documents')
        .select('*')
        .eq('fiscal_year', prevFy)
        .eq('doc_type', 'parent_assembly')
        .order('updated_at', { ascending: false })
        .limit(1);
      if (!ensureAdvisorAccessForDocs()) return;
      if (error) throw error;
      if (!data || !data.length) {
        showToast(`${prevFy}年度の保存済み総会資料が見つかりません`, 'warn');
        return;
      }
      const ok = await openConfirmDialog({
        title: '前年度資料から年度送り作成',
        message: `${prevFy}年度の総会資料（活動計画・会則・単価・科目構成）を元に ${ADV_STATE.selectedYear}年度版を作成しますか？（現在の編集内容は上書きされます）`,
        confirmLabel: '作成する',
        tone: 'primary'
      });
      if (!ok) return;
      ADV_STATE.assemblyDocId = '';
      ADV_STATE.assemblyDraft = rolloverParentAssemblyDraft(data[0].payload, ADV_STATE.selectedYear, s);
      ADV_STATE.assemblyDirty = false;
      renderView();
      showToast(`${prevFy}年度資料から年度送り作成しました`, 'success');
    } catch (err) {
      showToast(`取込失敗：${err.message}`, 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  // 会計データ取込
  document.getElementById('pa-import-acc-btn')?.addEventListener('click', async e => {
    if (typeof window.getAccountingSnapshotForAdvisorDocs !== 'function') {
      showToast('会計モジュールが利用できません', 'error');
      return;
    }
    const btn = e.currentTarget;
    if (btn) btn.disabled = true;
    try {
      const curFy = Number(ADV_STATE.selectedYear);
      const prevSnap = await window.getAccountingSnapshotForAdvisorDocs(curFy - 1);
      if (!ensureAdvisorAccessForDocs()) return;
      const curSnap = await window.getAccountingSnapshotForAdvisorDocs(curFy);
      if (!ensureAdvisorAccessForDocs()) return;
      if (!prevSnap && !curSnap) {
        showToast(`${curFy - 1}年度・${curFy}年度の会計ブックが見つかりません`, 'warn');
        return;
      }
      applyAccountingSnapshotsToAssemblyDraft(d, prevSnap, curSnap);
      markDirty();
      renderView();
      let msg = '';
      if (prevSnap && curSnap) msg = `${curFy - 1}年度実績・${curFy}年度予算案を取り込みました`;
      else if (prevSnap) msg = `${curFy - 1}年度の決算実績を取り込みました（${curFy}年度予算ブックなし）`;
      else msg = `${curFy}年度の予算案を取り込みました（${curFy - 1}年度決算ブックなし）`;
      if (prevSnap && computeParentAssemblySettlement(d.settlement).parentActivityActual === 0) {
        msg += ' ※保護者活動費は未入力のため、入力後に「繰越金を予算案へ反映」を押してください';
      }
      showToast(msg, 'success');
    } catch (err) {
      showToast(`会計取込失敗：${err.message}`, 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  // ① 表紙
  const bindVal = (id, key) => {
    document.getElementById(id)?.addEventListener('input', e => { d[key] = e.target.value; markDirty(); syncPreview(); });
  };
  bindVal('pa-school', 'schoolName');
  bindVal('pa-club', 'clubName');
  bindVal('pa-title', 'meetingTitle');
  bindVal('pa-date-txt', 'meetingDateText');
  bindVal('pa-venue', 'meetingVenue');
  bindVal('pa-attached-label', 'attachedDocLabel');
  document.getElementById('pa-agenda-add')?.addEventListener('click', () => { d.agendaItems.push(''); markDirty(); renderView(); });
  document.querySelectorAll('.pa-agenda-inp').forEach(el => {
    el.addEventListener('input', () => { d.agendaItems[Number(el.dataset.idx)] = el.value; markDirty(); syncPreview(); });
  });
  document.querySelectorAll('.pa-agenda-del').forEach(el => {
    el.addEventListener('click', () => { d.agendaItems.splice(Number(el.dataset.idx), 1); markDirty(); renderView(); });
  });
  document.getElementById('pa-intro-add')?.addEventListener('click', () => { d.introItems.push(''); markDirty(); renderView(); });
  document.querySelectorAll('.pa-intro-inp').forEach(el => {
    el.addEventListener('input', () => { d.introItems[Number(el.dataset.idx)] = el.value; markDirty(); syncPreview(); });
  });
  document.querySelectorAll('.pa-intro-del').forEach(el => {
    el.addEventListener('click', () => { d.introItems.splice(Number(el.dataset.idx), 1); markDirty(); renderView(); });
  });
  document.getElementById('pa-opt-backcover')?.addEventListener('change', e => {
    d.includeLogoBackCover = Boolean(e.target.checked);
    markDirty();
    renderView();
  });
  document.getElementById('pa-opt-logo')?.addEventListener('change', e => { d.showClubLogo = Boolean(e.target.checked); markDirty(); syncPreview(); });

  // ② 活動報告・計画
  document.querySelectorAll('.pa-act-add').forEach(btn => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.key;
      d[k].push({ eraLabel: '', monthText: '', content: '' });
      markDirty();
      renderView();
    });
  });
  document.querySelectorAll('.pa-act-del').forEach(btn => {
    btn.addEventListener('click', () => {
      d[btn.dataset.key].splice(Number(btn.dataset.idx), 1);
      markDirty();
      renderView();
    });
  });
  document.querySelectorAll('.pa-act-inp').forEach(el => {
    el.addEventListener('input', () => {
      d[el.dataset.key][Number(el.dataset.idx)][el.dataset.field] = el.value;
      markDirty();
      syncPreview();
    });
  });

  // ③ 決算報告
  document.querySelectorAll('.pa-st-num').forEach(el => {
    el.addEventListener('input', () => { d.settlement[el.dataset.field] = paToNum(el.value, 0); markDirty(); syncPreview(); });
  });
  document.querySelectorAll('.pa-st-txt').forEach(el => {
    el.addEventListener('input', () => { d.settlement[el.dataset.field] = el.value; markDirty(); syncPreview(); });
  });
  document.querySelectorAll('.pa-st-add').forEach(btn => {
    btn.addEventListener('click', () => {
      d.settlement[btn.dataset.list].push({ label: '', amount: 0, note: '' });
      markDirty();
      renderView();
    });
  });
  document.querySelectorAll('.pa-st-del').forEach(btn => {
    btn.addEventListener('click', () => {
      d.settlement[btn.dataset.list].splice(Number(btn.dataset.idx), 1);
      markDirty();
      renderView();
    });
  });
  document.querySelectorAll('.pa-st-item').forEach(el => {
    el.addEventListener('input', () => {
      const f = el.dataset.field;
      d.settlement[el.dataset.list][Number(el.dataset.idx)][f] = f === 'amount' ? paToNum(el.value, 0) : el.value;
      markDirty();
      syncPreview();
    });
  });
  document.getElementById('pa-sync-carry-btn')?.addEventListener('click', () => {
    const c = computeParentAssemblySettlement(d.settlement).carryOverToNext;
    d.budget.carryover = Math.max(0, c);
    markDirty();
    syncPreview();
    showToast(`予算案の前年度繰越金を ¥${paFmt(d.budget.carryover)} に反映しました`, 'success');
  });

  // ④ 学校活動費比較（上部チェックボックスと双方向同期）
  document.getElementById('pa-opt-sh-inc')?.addEventListener('change', e => {
    const checked = Boolean(e.target.checked);
    d.includeSchoolActivitySheet = checked;
    d.sections = d.sections || {};
    d.sections.schoolActivitySheet = checked;
    const topChk = document.querySelector('.pa-sec-chk[data-sec="schoolActivitySheet"]');
    if (topChk) topChk.checked = checked;
    markDirty();
    syncPreview();
  });
  document.getElementById('pa-sh-title')?.addEventListener('input', e => { d.schoolActivitySheet.title = e.target.value; markDirty(); syncPreview(); });
  document.querySelectorAll('.pa-sh-add').forEach(btn => {
    btn.addEventListener('click', () => {
      d.schoolActivitySheet[btn.dataset.key].push({ label: '', prevActual: 0, prevNote: '', nextBudget: 0, nextNote: '' });
      markDirty();
      renderView();
    });
  });
  document.querySelectorAll('.pa-sh-del').forEach(btn => {
    btn.addEventListener('click', () => {
      d.schoolActivitySheet[btn.dataset.key].splice(Number(btn.dataset.idx), 1);
      markDirty();
      renderView();
    });
  });
  document.querySelectorAll('.pa-sh-inp').forEach(el => {
    el.addEventListener('input', () => {
      const f = el.dataset.field;
      const val = f === 'prevActual' ? paToNum(el.value, 0) : (f === 'nextBudget' ? paToNullableNum(el.value) : el.value);
      d.schoolActivitySheet[el.dataset.key][Number(el.dataset.idx)][f] = val;
      markDirty();
      syncPreview();
    });
  });

  // ⑤ 予算案
  document.getElementById('pa-b-carry')?.addEventListener('input', e => { d.budget.carryover = paToNum(e.target.value, 0); markDirty(); syncPreview(); });
  document.getElementById('pa-b-grade-add')?.addEventListener('click', () => {
    d.budget.gradeFees.push({ label: '', unitPrice: 0, count: 0 });
    markDirty();
    renderView();
  });
  document.querySelectorAll('.pa-b-grade-del').forEach(btn => {
    btn.addEventListener('click', () => {
      d.budget.gradeFees.splice(Number(btn.dataset.idx), 1);
      markDirty();
      renderView();
    });
  });
  document.querySelectorAll('.pa-b-grade').forEach(el => {
    el.addEventListener('input', () => {
      const f = el.dataset.field;
      d.budget.gradeFees[Number(el.dataset.idx)][f] = f === 'label' ? el.value : paToNum(el.value, 0);
      markDirty();
      syncPreview();
    });
  });
  document.getElementById('pa-b-exinc-add')?.addEventListener('click', () => {
    if (!Array.isArray(d.budget.extraIncomeItems)) d.budget.extraIncomeItems = [];
    d.budget.extraIncomeItems.push({ label: '', amount: 0, note: '' });
    markDirty();
    renderView();
  });
  document.querySelectorAll('.pa-b-exinc-del').forEach(btn => {
    btn.addEventListener('click', () => {
      d.budget.extraIncomeItems.splice(Number(btn.dataset.idx), 1);
      markDirty();
      renderView();
    });
  });
  document.querySelectorAll('.pa-b-exinc').forEach(el => {
    el.addEventListener('input', () => {
      const f = el.dataset.field;
      d.budget.extraIncomeItems[Number(el.dataset.idx)][f] = f === 'amount' ? paToNum(el.value, 0) : el.value;
      markDirty();
      syncPreview();
    });
  });
  document.getElementById('pa-b-exp-add')?.addEventListener('click', () => {
    d.budget.expenseItems.push({ label: '', amount: 0, note: '', isReserve: false });
    markDirty();
    renderView();
  });
  document.querySelectorAll('.pa-b-exp-del').forEach(btn => {
    btn.addEventListener('click', () => { d.budget.expenseItems.splice(Number(btn.dataset.idx), 1); markDirty(); renderView(); });
  });
  document.querySelectorAll('.pa-b-exp').forEach(el => {
    el.addEventListener('input', () => {
      const f = el.dataset.field;
      d.budget.expenseItems[Number(el.dataset.idx)][f] = f === 'amount' ? paToNum(el.value, 0) : el.value;
      markDirty();
      syncPreview();
    });
  });
  document.getElementById('pa-b-policy')?.addEventListener('input', e => {
    d.budget.budgetPolicyNotes = String(e.target.value || '').split(/\r?\n/);
    markDirty();
    syncPreview();
  });
  document.getElementById('pa-roster-count-btn')?.addEventListener('click', () => {
    const linkedRoster = typeof getLinkedAdvisorRoster === 'function'
      ? getLinkedAdvisorRoster(ADV_STATE.selectedYear)
      : (ADV_STATE.roster || []);
    const counts = computeRosterGradeCounts(linkedRoster);
    const total = counts[1] + counts[2] + counts[3];
    if (total === 0) {
      showToast('該当年度に在籍する登録部員が見つからないため、人数を上書きしませんでした', 'warn');
      return;
    }
    const toHalfDigit = (s) => String(s || '').replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
    (d.budget.gradeFees || []).forEach(g => {
      const lbl = toHalfDigit(g.label);
      if (/1/.test(lbl)) g.count = counts[1];
      else if (/2/.test(lbl)) g.count = counts[2];
      else if (/3/.test(lbl)) g.count = counts[3];
    });
    markDirty();
    renderView();
    showToast(`名簿から人数を反映しました（1年:${counts[1]} / 2年:${counts[2]} / 3年:${counts[3]}）`, 'success');
  });
  document.getElementById('pa-apply-req-fee-btn')?.addEventListener('click', () => {
    const req = computeParentAssemblyRequiredFee(d.budget);
    if (req.requiredUnit1000 === null) return;
    const toHalfDigit = (s) => String(s || '').replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
    (d.budget.gradeFees || []).forEach(g => {
      if (/[12]/.test(toHalfDigit(g.label))) g.unitPrice = req.requiredUnit1000;
    });
    markDirty();
    renderView();
    showToast(`1・2年次生の単価を ¥${paFmt(req.requiredUnit1000)} に反映しました`, 'success');
  });
  document.getElementById('pa-auto-reserve-btn')?.addEventListener('click', () => {
    const bc = computeParentAssemblyBudget(d.budget);
    const resItem = (d.budget.expenseItems || []).find(it => it.isReserve || /予備費/.test(String(it.label || '')));
    if (resItem) {
      resItem.isReserve = true;
      resItem.amount = bc.recommendedReserve;
      markDirty();
      renderView();
      showToast(`予備費を ¥${paFmt(bc.recommendedReserve)} に自動設定しました`, 'success');
    } else {
      d.budget.expenseItems.push({ label: '予備費', amount: bc.recommendedReserve, note: '保護者会と顧問で協議の上使用', isReserve: true });
      markDirty();
      renderView();
      showToast(`予備費行（¥${paFmt(bc.recommendedReserve)}）を追加しました`, 'success');
    }
  });

  // ⑥ 役員紹介
  document.getElementById('pa-off-add')?.addEventListener('click', () => {
    d.officers.push({ role: '', parentName: '', studentGrade: '2年', studentName: '' });
    markDirty();
    renderView();
  });
  document.querySelectorAll('.pa-off-del').forEach(btn => {
    btn.addEventListener('click', () => { d.officers.splice(Number(btn.dataset.idx), 1); markDirty(); renderView(); });
  });
  document.querySelectorAll('.pa-off-inp').forEach(el => {
    el.addEventListener('input', () => { d.officers[Number(el.dataset.idx)][el.dataset.field] = el.value; markDirty(); syncPreview(); });
  });

  // ⑦ 会則・細則（上部チェックボックスと双方向同期）
  document.getElementById('pa-opt-bylaws-inc')?.addEventListener('change', e => {
    const checked = Boolean(e.target.checked);
    d.includeBylaws = checked;
    d.sections = d.sections || {};
    d.sections.bylaws = checked;
    const topChk = document.querySelector('.pa-sec-chk[data-sec="bylaws"]');
    if (topChk) topChk.checked = checked;
    markDirty();
    syncPreview();
  });
  document.getElementById('pa-bylaws-txt')?.addEventListener('input', e => { d.bylawsText = e.target.value; markDirty(); syncPreview(); });
}

// ----------------------------------------------------------------------------
// 5. ChoirPure 公開
// ----------------------------------------------------------------------------

if (typeof globalThis !== 'undefined') {
  globalThis.ChoirPure = Object.assign(globalThis.ChoirPure || {}, {
    toReiwaYearLabel,
    formatDiffTriangle,
    createDefaultParentAssemblyDraft,
    normalizeParentAssemblyDraft,
    computeParentAssemblySettlement,
    computeParentAssemblyBudget,
    computeParentAssemblyRequiredFee,
    computeSchoolActivityComparison,
    rolloverParentAssemblyDraft,
    computeRosterGradeCounts,
    applyAccountingSnapshotsToAssemblyDraft,
    buildParentAssemblyHTML
  });
}
