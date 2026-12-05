import {
  MONTH_SHORT,
  uid,
  round2,
  todayISO,
  addDaysISO,
  addFrequencyToDate,
  daysInYearForDate,
  daysUntilDayOfMonth,
  shiftYm,
  formatYmLabel,
  formatINR
} from './format.js';

export const EXPENSE_CATEGORIES_BASE = ['Food', 'Tea', 'Fuel', 'Shopping', 'Transport', 'Rent', 'EMI', 'Bills', 'Health', 'Entertainment'];
export const INCOME_CATEGORIES = ['Salary', 'Freelancing', 'Bonus', 'Refund', 'Interest', 'Gift', 'Other Income'];
export const TRANSFER_CATEGORIES = ['ATM Withdrawal', 'Bank to Wallet', 'Wallet to Bank', 'Credit Card Bill', 'Self Transfer'];

export function getAllExpenseCategories(state, extraCategory = '') {
  const seen = new Set();
  const result = [];
  const addCat = (raw) => {
    const c = String(raw || '').trim();
    if (!c || c.toLowerCase() === 'other' || c.toLowerCase() === 'others') return;
    const key = c.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(c);
    }
  };
  EXPENSE_CATEGORIES_BASE.forEach(addCat);
  if (state) {
    (state.customExpenseCategories || []).forEach(addCat);
    (state.transactions || []).filter((t) => t.type === 'EXPENSE').forEach((t) => addCat(t.category));
    (state.budgets || []).forEach((b) => addCat(b.category));
    (state.recurringRules || []).filter((r) => r.type === 'EXPENSE').forEach((r) => addCat(r.category));
  }
  if (extraCategory) addCat(extraCategory);
  result.push('Other');
  return result;
}

export function byProfile(state, list) {
  if (!state || !Array.isArray(list)) return [];
  if (state.activeProfile === 'ALL') return list;
  return list.filter((item) => item.profile === state.activeProfile);
}

export function getInterestPeriodLabel(freq) {
  if (freq === 'DAILY') return 'Daily';
  if (freq === 'MONTHLY') return 'Monthly';
  if (freq === 'ANNUALLY' || freq === 'YEARLY') return 'Annually';
  return 'Manual';
}

export function getNextInterestCreditDate(lastDate, freq) {
  if (!lastDate) return null;
  if (freq === 'DAILY') return addDaysISO(lastDate, 1);
  if (freq === 'MONTHLY') return addFrequencyToDate(lastDate, 'MONTHLY');
  if (freq === 'ANNUALLY' || freq === 'YEARLY') return addFrequencyToDate(lastDate, 'YEARLY');
  return null;
}

export function estimateCompoundInterest(principal, annualRate, freq, startCreditDate = '') {
  const p = Math.max(0, Number(principal) || 0);
  const rate = Math.max(0, Number(annualRate) || 0);
  const refDate = startCreditDate || addDaysISO(todayISO(), 1);
  const diy = daysInYearForDate(addDaysISO(refDate, -1));
  const daily = round2((p * rate) / (100 * diy));
  const monthly = round2((p * rate) / (100 * 12));
  const annual = round2((p * rate) / 100);
  let oneYearTotal = p;
  if (rate > 0 && p > 0) {
    if (freq === 'DAILY') {
      let cur = p;
      for (let d = 0; d < diy; d++) {
        cur = round2(cur + round2((cur * rate) / (100 * diy)));
      }
      oneYearTotal = cur;
    } else if (freq === 'MONTHLY') {
      let cur = p;
      for (let m = 0; m < 12; m++) {
        cur = round2(cur + round2((cur * rate) / (100 * 12)));
      }
      oneYearTotal = cur;
    } else if (freq === 'ANNUALLY' || freq === 'YEARLY') {
      oneYearTotal = round2(p + round2((p * rate) / 100));
    }
  }
  return { daily, monthly, annual, oneYearTotal };
}

export function applyBalanceImpactToList(accounts, tx, factor = 1) {
  return accounts.map((acc) => {
    const amt = Number(tx.amount || 0) * factor;
    if (tx.type === 'INCOME' && acc.id === tx.accountId) {
      return { ...acc, balance: round2(Number(acc.balance || 0) + amt) };
    }
    if (tx.type === 'EXPENSE' && acc.id === tx.accountId) {
      return {
        ...acc,
        balance: acc.type === 'CREDIT_CARD'
          ? Math.max(0, round2(Number(acc.balance || 0) + amt))
          : round2(Number(acc.balance || 0) - amt)
      };
    }
    if (tx.type === 'TRANSFER') {
      if (acc.id === tx.accountId) {
        return { ...acc, balance: round2(Number(acc.balance || 0) - amt) };
      }
      if (acc.id === tx.toAccountId) {
        return {
          ...acc,
          balance: acc.type === 'CREDIT_CARD'
            ? Math.max(0, round2(Number(acc.balance || 0) - amt))
            : round2(Number(acc.balance || 0) + amt)
        };
      }
    }
    return acc;
  });
}

export function computeMetrics(state) {
  if (!state) return null;
  const accounts = byProfile(state, state.accounts);
  const transactions = byProfile(state, state.transactions);
  const loans = byProfile(state, state.loans);
  const obligations = byProfile(state, state.obligations);
  const investments = byProfile(state, state.investments);

  const bankBalance = accounts.filter((a) => a.type === 'BANK').reduce((s, a) => s + Number(a.balance || 0), 0);
  const cashBalance = accounts.filter((a) => a.type === 'CASH').reduce((s, a) => s + Number(a.balance || 0), 0);
  const walletBalance = accounts.filter((a) => a.type === 'WALLET').reduce((s, a) => s + Number(a.balance || 0), 0);
  const investmentsValue = investments
    .filter((i) => !i.linkedAccountId || !(state.accounts || []).some((a) => a.id === i.linkedAccountId))
    .reduce((s, i) => s + Number(i.currentValue || 0), 0);

  const liquidAssets = bankBalance + cashBalance + walletBalance;
  const totalAssets = liquidAssets + investmentsValue;

  const creditCards = accounts.filter((a) => a.type === 'CREDIT_CARD');
  const creditCardDues = creditCards.reduce((s, c) => s + Number(c.balance || 0), 0);
  const totalCreditLimit = creditCards.reduce((s, c) => s + Number(c.creditLimit || 0), 0);
  const creditUtilization = totalCreditLimit > 0 ? (creditCardDues / totalCreditLimit) * 100 : 0;

  const unpaidObligations = obligations.filter((o) => !o.paidThisMonth);
  const upcomingEmis = unpaidObligations.filter((o) => o.kind === 'EMI').reduce((s, o) => s + Number(o.amount || 0), 0);
  const upcomingRent = unpaidObligations.filter((o) => o.kind === 'RENT').reduce((s, o) => s + Number(o.amount || 0), 0);
  const upcomingInsurance = unpaidObligations.filter((o) => o.kind === 'INSURANCE').reduce((s, o) => s + Number(o.amount || 0), 0);
  const upcomingBills = unpaidObligations.filter((o) => o.kind === 'BILL').reduce((s, o) => s + Number(o.amount || 0), 0);
  const upcomingSubs = unpaidObligations.filter((o) => o.kind === 'SUBSCRIPTION').reduce((s, o) => s + Number(o.amount || 0), 0);

  const borrowedDue = loans.filter((l) => l.direction === 'BORROWED' && l.outstanding > 0).reduce((s, l) => s + Number(l.outstanding || 0), 0);
  const lentOutstanding = loans.filter((l) => l.direction === 'LENT' && l.outstanding > 0).reduce((s, l) => s + Number(l.outstanding || 0), 0);

  const totalObligations = creditCardDues + upcomingEmis + upcomingRent + upcomingInsurance + upcomingBills + upcomingSubs + borrowedDue;
  const trueFreeMoney = totalAssets - totalObligations;
  const commitmentRatio = totalAssets > 0 ? (totalObligations / totalAssets) * 100 : (totalObligations > 0 ? 100 : 0);

  let risk = { label: 'Healthy', badgeClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25', barClass: 'bg-emerald-500' };
  if (totalObligations > totalAssets) {
    risk = { label: 'Overcommitted', badgeClass: 'bg-rose-500/15 text-rose-400 border-rose-500/25', barClass: 'bg-rose-500' };
  } else if (commitmentRatio >= 50) {
    risk = { label: 'Moderate', badgeClass: 'bg-amber-500/15 text-amber-400 border-amber-500/25', barClass: 'bg-amber-500' };
  }

  const netWorth = round2(totalAssets + lentOutstanding - (creditCardDues + borrowedDue));
  const nowPrefix = todayISO().slice(0, 7);
  const monthTxs = transactions.filter((t) => (t.date || '').startsWith(nowPrefix));
  const monthlyIncome = monthTxs.filter((t) => t.type === 'INCOME').reduce((s, t) => s + Number(t.amount || 0), 0);
  const monthlyExpenses = monthTxs.filter((t) => t.type === 'EXPENSE').reduce((s, t) => s + Number(t.amount || 0), 0);
  const todaySpending = transactions.filter((t) => t.type === 'EXPENSE' && t.date === todayISO()).reduce((s, t) => s + Number(t.amount || 0), 0);
  const todayReceived = transactions.filter((t) => t.type === 'INCOME' && t.date === todayISO()).reduce((s, t) => s + Number(t.amount || 0), 0);

  const baseMonthlyExp = Math.max(monthlyExpenses, 25000);
  const emergencyRequired = baseMonthlyExp * 6;
  const emergencySaved = cashBalance + (bankBalance * 0.6);
  const emergencyPct = Math.min(100, Math.round((emergencySaved / emergencyRequired) * 100));

  const savingsRate = monthlyIncome > 0 ? Math.max(0, (monthlyIncome - monthlyExpenses) / monthlyIncome) : 0;
  const savingsPts = Math.min(25, Math.round((savingsRate / 0.30) * 25));
  let creditPts = 20;
  if (totalCreditLimit > 0) {
    const u = creditUtilization / 100;
    creditPts = u <= 0.30 ? 20 : u >= 0.90 ? 0 : Math.round((1 - (u - 0.30) / 0.60) * 20);
  }
  const emergencyPts = Math.min(25, Math.round((emergencySaved / emergencyRequired) * 25));
  const debtRatio = (creditCardDues + borrowedDue) / Math.max(monthlyIncome * 12, 1);
  const debtPts = Math.max(0, Math.min(15, Math.round((1 - debtRatio) * 15)));
  const disciplinePts = Math.max(0, 15 - (state.reconciliation?.missedPayments90d || 0) * 5);
  const healthScore = Math.max(0, Math.min(100, savingsPts + creditPts + emergencyPts + debtPts + disciplinePts));
  const reviewedToday = (state.reconciliation?.dailyReviewDates || []).includes(todayISO());

  return {
    bankBalance, cashBalance, walletBalance, liquidAssets, investmentsValue, totalAssets,
    creditCardDues, totalCreditLimit, creditUtilization,
    upcomingEmis, upcomingRent, upcomingInsurance, upcomingBills, upcomingSubs,
    upcomingBillsRent: upcomingRent + upcomingInsurance + upcomingBills,
    borrowedDue, lentOutstanding,
    totalObligations, trueFreeMoney, commitmentRatio, risk, netWorth,
    monthlyIncome, monthlyExpenses, todaySpending, todayReceived,
    emergencyRequired, emergencySaved, emergencyPct,
    healthScore,
    healthBreakdown: { savingsPts, creditPts, emergencyPts, debtPts, disciplinePts, savingsRate: Math.round(savingsRate * 100) },
    reviewedToday
  };
}

function parseHistoryLabelToYm(label, curYm) {
  const clean = String(label || '').trim();
  if (!clean) return null;
  if (/^\d{4}-\d{2}$/.test(clean)) return clean;
  const withYear = clean.match(/^([A-Za-z]{3})\s+(\d{4})$/);
  if (withYear) {
    const idx = MONTH_SHORT.findIndex((m) => m.toLowerCase() === withYear[1].toLowerCase());
    if (idx !== -1) return `${withYear[2]}-${String(idx + 1).padStart(2, '0')}`;
  }
  const shortIdx = MONTH_SHORT.findIndex((m) => m.toLowerCase() === clean.slice(0, 3).toLowerCase());
  if (shortIdx !== -1) {
    const [curY, curM] = curYm.split('-').map(Number);
    const targetYear = (shortIdx + 1) > curM ? curY - 1 : curY;
    return `${targetYear}-${String(shortIdx + 1).padStart(2, '0')}`;
  }
  return null;
}

export function calcPctDelta(current, previous) {
  if (previous <= 0) return current > 0 ? null : 0;
  return Math.round(((current - previous) / previous) * 100);
}

export function computeAnalyticsSeries(state, rangeKey = '6M') {
  const m = computeMetrics(state);
  const txs = byProfile(state, state.transactions);
  const curYm = todayISO().slice(0, 7);
  const prevYm = shiftYm(curYm, -1);

  const monthBuckets = new Map();
  txs.forEach((t) => {
    const ym = (t.date || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(ym)) return;
    if (!monthBuckets.has(ym)) monthBuckets.set(ym, { income: 0, expense: 0 });
    const b = monthBuckets.get(ym);
    if (t.type === 'INCOME') b.income += Number(t.amount || 0);
    else if (t.type === 'EXPENSE') b.expense += Number(t.amount || 0);
  });

  const histByYm = new Map();
  (state.netWorthHistory || []).forEach((h) => {
    const ym = parseHistoryLabelToYm(h.label, curYm);
    if (ym) histByYm.set(ym, Number(h.value || 0));
  });
  histByYm.set(curYm, m.netWorth);

  const curStats = monthBuckets.get(curYm) || { income: 0, expense: 0 };
  const prevStats = monthBuckets.get(prevYm) || { income: 0, expense: 0 };

  let prevNw = histByYm.get(prevYm);
  if (prevNw === undefined) {
    const curNetFlow = curStats.income - curStats.expense;
    prevNw = m.netWorth - curNetFlow;
  }

  let count = 6;
  if (rangeKey === '1M') count = 2;
  else if (rangeKey === '3M') count = 3;
  else if (rangeKey === '6M') count = 6;
  else if (rangeKey === '1Y') count = 12;
  else if (rangeKey === 'ALL') {
    const allYms = [...monthBuckets.keys(), ...histByYm.keys(), curYm].sort();
    const firstYm = allYms[0] || curYm;
    const [fy, fm] = firstYm.split('-').map(Number);
    const [cy, cm] = curYm.split('-').map(Number);
    count = Math.max(2, Math.min(24, (cy - fy) * 12 + (cm - fm) + 1));
  }

  const yms = [];
  for (let i = count - 1; i >= 0; i--) yms.push(shiftYm(curYm, -i));

  let nwSeries = new Array(yms.length);
  nwSeries[yms.length - 1] = m.netWorth;
  for (let i = yms.length - 2; i >= 0; i--) {
    const ym = yms[i];
    if (histByYm.has(ym)) {
      nwSeries[i] = histByYm.get(ym);
    } else {
      const nextYm = yms[i + 1];
      const nextStats = monthBuckets.get(nextYm) || { income: 0, expense: 0 };
      nwSeries[i] = round2(nwSeries[i + 1] - (nextStats.income - nextStats.expense));
    }
  }

  let expSeries = yms.map((ym) => (monthBuckets.get(ym) || { expense: 0 }).expense);
  let incSeries = yms.map((ym) => (monthBuckets.get(ym) || { income: 0 }).income);
  let labels = yms.map((ym) => formatYmLabel(ym, count > 12));

  // Trim leading empty zero-activity months so sparse accounts stay 1-to-1 with labels and plot exact monthly Net Worth
  const firstActiveIdx = yms.findIndex((_, i) => incSeries[i] > 0 || expSeries[i] > 0 || histByYm.has(yms[i]));
  let emptyPrefixUntil = '';
  if (firstActiveIdx > 0) {
    emptyPrefixUntil = labels[firstActiveIdx];
    labels = labels.slice(firstActiveIdx);
    nwSeries = nwSeries.slice(firstActiveIdx);
    incSeries = incSeries.slice(firstActiveIdx);
    expSeries = expSeries.slice(firstActiveIdx);
  }
  const activeMonthKeys = new Set([
    ...monthBuckets.keys(),
    ...[...histByYm.keys()].filter((k) => k !== curYm)
  ]);
  const hasMultiMonthData = activeMonthKeys.size > 1 || nwSeries.length > 1;

  return {
    range: rangeKey,
    curYm,
    prevYm,
    curIncome: curStats.income,
    prevIncome: prevStats.income,
    curExpense: curStats.expense,
    prevExpense: prevStats.expense,
    prevNetWorth: prevNw,
    nwDeltaPct: calcPctDelta(m.netWorth, prevNw),
    rangeNwDeltaPct: calcPctDelta(m.netWorth, nwSeries[0]),
    incDeltaPct: calcPctDelta(curStats.income, prevStats.income),
    expDeltaPct: calcPctDelta(curStats.expense, prevStats.expense),
    emptyPrefixUntil,
    hasMultiMonthData,
    nwPointCount: nwSeries.length,
    chartLabels: labels,
    chartNwValues: nwSeries,
    chartExpenseValues: expSeries,
    chartIncomeValues: incSeries
  };
}

export function getCardCycleKey(acc, refIso = todayISO()) {
  const [y, m, d] = String(refIso || todayISO()).split('-').map(Number);
  const dueDay = Math.min(31, Math.max(1, Number(acc?.dueDay) || 5));
  const maxD = new Date(y, m, 0).getDate();
  const effDue = Math.min(dueDay, maxD);
  const ym = `${y}-${String(m).padStart(2, '0')}`;
  // Payment due cycle runs through dueDay of month M; after dueDay, active due cycle shifts to next month.
  return d > effDue ? shiftYm(ym, 1) : ym;
}

export function getCycleDatesForKey(acc, cycleKey) {
  const [cy, cm] = String(cycleKey).split('-').map(Number);
  const dueDay = Math.min(31, Math.max(1, Number(acc?.dueDay) || 5));
  const stmtDay = Math.min(31, Math.max(1, Number(acc?.statementDay) || 15));
  const dueMax = new Date(cy, cm, 0).getDate();
  const dueDate = `${cycleKey}-${String(Math.min(dueDay, dueMax)).padStart(2, '0')}`;

  const stmtYm = dueDay > stmtDay ? cycleKey : shiftYm(cycleKey, -1);
  const [sy, sm] = stmtYm.split('-').map(Number);
  const stmtMax = new Date(sy, sm, 0).getDate();
  const stmtDate = `${stmtYm}-${String(Math.min(stmtDay, stmtMax)).padStart(2, '0')}`;

  return { cycleKey, dueDate, stmtYm, stmtDate };
}

export function getCreditCardCycleStatus(acc, transactions = [], refIso = todayISO()) {
  const cycleKey = getCardCycleKey(acc, refIso);
  const { dueDate, stmtYm, stmtDate } = getCycleDatesForKey(acc, cycleKey);
  const stmtGenerated = refIso >= stmtDate;
  const totalBal = Math.max(0, round2(Number(acc?.balance || 0)));

  const cardTxs = (transactions || []).filter((t) => t.accountId === acc.id || t.toAccountId === acc.id);
  const unbilledSpend = stmtGenerated
    ? round2(
        cardTxs
          .filter((t) => t.type === 'EXPENSE' && t.accountId === acc.id && t.date > stmtDate && t.date <= refIso)
          .reduce((s, t) => s + Number(t.amount || 0), 0)
      )
    : totalBal;

  const cyclePayments = round2(
    cardTxs
      .filter((t) => t.type === 'TRANSFER' && t.toAccountId === acc.id && t.date >= stmtDate && t.date <= dueDate)
      .reduce((s, t) => s + Number(t.amount || 0), 0)
  );

  const taggedPaid = Boolean(acc?.lastPaidCycleKey && acc.lastPaidCycleKey === cycleKey);
  const reconciledPaid = Boolean(stmtGenerated && cyclePayments > 0 && totalBal <= unbilledSpend);
  const cyclePaid = taggedPaid || reconciledPaid;

  let statementDue = 0;
  if (stmtGenerated && !cyclePaid) {
    statementDue = Math.max(0, round2(totalBal - unbilledSpend));
  }

  const nextCycleKey = shiftYm(cycleKey, 1);
  const nextDates = getCycleDatesForKey(acc, nextCycleKey);
  const nextBillEstimate = cyclePaid
    ? totalBal
    : (stmtGenerated ? Math.min(totalBal, unbilledSpend) : totalBal);

  return {
    cycleKey,
    dueDate,
    stmtYm,
    stmtDate,
    stmtGenerated,
    totalBal,
    unbilledSpend,
    cyclePayments,
    cyclePaid,
    statementDue,
    nextCycleKey,
    nextStmtYm: nextDates.stmtYm,
    nextStmtDate: nextDates.stmtDate,
    nextDueDate: nextDates.dueDate,
    nextBillEstimate
  };
}

export function normalizeVaultClient(raw) {
  if (!raw || typeof raw !== 'object') return raw;
  const st = { ...raw };
  const curYm = todayISO().slice(0, 7);
  if (Array.isArray(st.obligations)) {
    st.obligations = st.obligations.map((o) => {
      if (o.lastPaidYm && o.lastPaidYm !== curYm) return { ...o, paidThisMonth: false };
      if (o.paidThisMonth && !o.lastPaidYm) return { ...o, lastPaidYm: curYm };
      return o;
    });
  }
  if (!st.merchantRules || typeof st.merchantRules !== 'object') st.merchantRules = {};
  return st;
}

export function suggestCategoryForMerchant(state, merchant = '', type = 'EXPENSE') {
  const rules = state?.merchantRules || {};
  const clean = String(merchant || '').trim().toLowerCase();
  if (!clean) return '';
  if (rules[clean]) return rules[clean];
  for (const [pattern, cat] of Object.entries(rules)) {
    if (pattern && clean.includes(pattern)) return cat;
  }
  if (type === 'EXPENSE') {
    if (/swiggy|zomato|cafe|coffee|tea|chai|dinner|lunch|food/i.test(clean)) return 'Food';
    if (/uber|ola|rapido|metro|auto|bus|train/i.test(clean)) return 'Transport';
    if (/petrol|diesel|fuel|hpcl|bpcl|iocl|shell/i.test(clean)) return 'Fuel';
    if (/amazon|flipkart|myntra|mart|mall/i.test(clean)) return 'Shopping';
  }
  return '';
}

export function computeFySummary(state) {
  if (!state) return null;
  const txs = byProfile(state, state.transactions);
  const invs = byProfile(state, state.investments);
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const fyStartYear = m >= 4 ? y : y - 1;
  const fyStart = `${fyStartYear}-04-01`;
  const fyEnd = `${fyStartYear + 1}-03-31`;
  const fyLabel = `FY ${fyStartYear}-${String(fyStartYear + 1).slice(-2)}`;

  const fyTxs = txs.filter((t) => t.date >= fyStart && t.date <= fyEnd);
  const fyIncome = fyTxs.filter((t) => t.type === 'INCOME').reduce((s, t) => s + Number(t.amount || 0), 0);
  const fyExpense = fyTxs.filter((t) => t.type === 'EXPENSE').reduce((s, t) => s + Number(t.amount || 0), 0);
  const fyInterest = fyTxs
    .filter((t) => t.type === 'INCOME' && (t.source === 'INTEREST' || (t.category || '').toLowerCase() === 'interest'))
    .reduce((s, t) => s + Number(t.amount || 0), 0);
  const taxSaving80c = invs
    .filter((i) => ['PPF', 'EPF', 'NPS'].includes(String(i.assetType || '').toUpperCase()))
    .reduce((s, i) => s + Number(i.invested || 0), 0);

  return { fyLabel, fyStart, fyEnd, fyIncome, fyExpense, fyInterest: round2(fyInterest), taxSaving80c: round2(taxSaving80c) };
}

export function syncNetWorthHistoryLocal(state) {
  if (!state) return state;
  const curYm = todayISO().slice(0, 7);
  const m = computeMetrics(state);
  const byYm = new Map();
  (state.netWorthHistory || []).forEach((h) => {
    const ym = parseHistoryLabelToYm(h.label, curYm);
    if (ym) byYm.set(ym, { label: formatYmLabel(ym, true), value: Number(h.value || 0) });
  });
  byYm.set(curYm, { label: formatYmLabel(curYm, true), value: m.netWorth });
  const keys = Array.from(byYm.keys()).sort().slice(-24);
  state.netWorthHistory = keys.map((k) => byYm.get(k));
  return state;
}

export function processDueRecurringLocal(state) {
  if (!state) return 0;
  const today = todayISO();
  let createdCount = 0;
  for (const rule of (state.recurringRules || [])) {
    if (!rule.active || !rule.nextRunDate) continue;
    let guard = 0;
    while (rule.nextRunDate <= today && guard < 12) {
      guard++;
      const now = new Date();
      const tx = {
        id: uid('tx'),
        profile: rule.profile || 'PERSONAL',
        type: rule.type || 'EXPENSE',
        amount: Number(rule.amount || 0),
        accountId: rule.accountId || state.accounts[0]?.id,
        toAccountId: null,
        category: rule.category || 'Recurring',
        method: rule.method || 'AUTO',
        merchant: rule.title,
        date: rule.nextRunDate,
        time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
        source: 'RECURRING',
        isAtm: false,
        notes: `Recurring (${rule.frequency})`,
        updatedAt: Date.now()
      };
      state.accounts = applyBalanceImpactToList(state.accounts, tx, 1);
      state.transactions.unshift(tx);
      rule.lastRunDate = rule.nextRunDate;
      rule.nextRunDate = addFrequencyToDate(rule.nextRunDate, rule.frequency);
      rule.updatedAt = Date.now();
      createdCount++;
    }
  }
  if (createdCount > 0) syncNetWorthHistoryLocal(state);
  return createdCount;
}

export function processAutoInterestLocal(state) {
  if (!state) return 0;
  const today = todayISO();
  let totalCredits = 0;
  const linkedBankIds = new Set();

  for (const inv of (state.investments || [])) {
    const rate = Number(inv.interestRate || 0);
    const freq = inv.compoundingFreq || 'NONE';
    if (rate <= 0 || freq === 'NONE') continue;
    const linkedAcc = inv.linkedAccountId ? (state.accounts || []).find((a) => a.id === inv.linkedAccountId) : null;
    if (linkedAcc) linkedBankIds.add(linkedAcc.id);
    if (!inv.nextCreditDate) {
      inv.nextCreditDate = getNextInterestCreditDate(inv.lastInterestDate || inv.updated || today, freq);
    }
    let guard = 0;
    while (inv.nextCreditDate && inv.nextCreditDate <= today && guard < 3660) {
      guard++;
      const creditDate = inv.nextCreditDate;
      const base = Math.max(0, Number(linkedAcc ? linkedAcc.balance : inv.currentValue) || 0);
      let creditAmt = 0;
      if (freq === 'DAILY') {
        const diy = daysInYearForDate(addDaysISO(creditDate, -1));
        creditAmt = round2((base * rate) / (100 * diy));
      } else if (freq === 'MONTHLY') {
        creditAmt = round2((base * rate) / (100 * 12));
      } else if (freq === 'ANNUALLY' || freq === 'YEARLY') {
        creditAmt = round2((base * rate) / 100);
      }

      if (linkedAcc) {
        if (creditAmt >= 0.01) {
          linkedAcc.balance = round2(Number(linkedAcc.balance || 0) + creditAmt);
          linkedAcc.updatedAt = Date.now();
          state.transactions.unshift({
            id: uid('tx'),
            profile: linkedAcc.profile || inv.profile || 'PERSONAL',
            type: 'INCOME',
            amount: creditAmt,
            accountId: linkedAcc.id,
            toAccountId: null,
            category: 'Interest',
            method: 'AUTO',
            merchant: `${inv.name || linkedAcc.name} Interest`,
            date: creditDate,
            time: '00:05',
            source: 'INTEREST',
            isAtm: false,
            notes: `Auto ${getInterestPeriodLabel(freq).toLowerCase()} compound interest (${rate}% p.a.)`,
            updatedAt: Date.now()
          });
          inv.totalInterestEarned = round2(Number(inv.totalInterestEarned || 0) + creditAmt);
        }
        inv.currentValue = Number(linkedAcc.balance || 0);
        totalCredits++;
      } else {
        if (creditAmt >= 0.01) {
          inv.currentValue = round2(base + creditAmt);
          inv.totalInterestEarned = round2(Number(inv.totalInterestEarned || 0) + creditAmt);
        }
        totalCredits++;
      }
      inv.lastInterestDate = creditDate;
      inv.updated = creditDate;
      inv.updatedAt = Date.now();
      inv.nextCreditDate = getNextInterestCreditDate(creditDate, freq);
    }
  }

  for (const acc of (state.accounts || [])) {
    if (acc.type !== 'BANK' || linkedBankIds.has(acc.id)) continue;
    const rate = Number(acc.interestRate || 0);
    const freq = acc.interestFreq || 'NONE';
    if (rate <= 0 || freq === 'NONE') continue;
    if (!acc.lastInterestDate) acc.lastInterestDate = today;
    let guard = 0;
    while (guard < 3660) {
      const nextDate = getNextInterestCreditDate(acc.lastInterestDate, freq);
      if (!nextDate || nextDate > today) break;
      guard++;
      const base = Math.max(0, Number(acc.balance || 0));
      let creditAmt = 0;
      if (freq === 'DAILY') {
        const diy = daysInYearForDate(addDaysISO(nextDate, -1));
        creditAmt = round2((base * rate) / (100 * diy));
      } else if (freq === 'MONTHLY') {
        creditAmt = round2((base * rate) / (100 * 12));
      } else if (freq === 'ANNUALLY' || freq === 'YEARLY') {
        creditAmt = round2((base * rate) / 100);
      }
      if (creditAmt >= 0.01) {
        acc.balance = round2(Number(acc.balance || 0) + creditAmt);
        acc.updatedAt = Date.now();
        if (acc.autoInterestLog !== false) {
          state.transactions.unshift({
            id: uid('tx'),
            profile: acc.profile || 'PERSONAL',
            type: 'INCOME',
            amount: creditAmt,
            accountId: acc.id,
            toAccountId: null,
            category: 'Interest',
            method: 'AUTO',
            merchant: `${acc.name} Interest`,
            date: nextDate,
            time: '00:05',
            source: 'INTEREST',
            isAtm: false,
            notes: `Auto ${getInterestPeriodLabel(freq).toLowerCase()} compound interest (${rate}% p.a.)`,
            updatedAt: Date.now()
          });
        }
        totalCredits++;
      }
      acc.lastInterestDate = nextDate;
    }
  }

  if (totalCredits > 0) syncNetWorthHistoryLocal(state);
  return totalCredits;
}

export function getActiveReminders(state) {
  if (!state) return [];
  const m = computeMetrics(state);
  const ns = state.notificationSettings || {
    dailyReviewEnabled: true,
    dailyReviewTime: '21:00',
    creditCardDueEnabled: true,
    creditCardStatementEnabled: true
  };
  const dismissedByDate = state.assistantMeta?.dismissedByDate || {};
  const today = todayISO();
  const curYm = today.slice(0, 7);
  const reminders = [];
  const isDismissedToday = (id) => dismissedByDate[id] === today;

  if (ns.dailyReviewEnabled && !m.reviewedToday && !isDismissedToday('daily_expense_review')) {
    reminders.push({
      id: 'daily_expense_review',
      tag: 'Daily Review',
      severity: 'info',
      title: 'Review today’s expenses',
      body: `You have logged ${formatINR(m.todaySpending)} in expenses today. Confirm everything is up to date.`,
      actions: [
        { label: 'Mark Reviewed', type: 'COMPLETE_REVIEW' },
        { label: 'Add Expense', type: 'ADD_EXPENSE' },
        { label: 'Dismiss Today', type: 'DISMISS', id: 'daily_expense_review' }
      ]
    });
  }

  // Monthly budget threshold warnings (80%+ or exceeded)
  const monthExpenses = byProfile(state, state.transactions).filter((t) => t.type === 'EXPENSE' && (t.date || '').startsWith(curYm));
  byProfile(state, state.budgets).forEach((b) => {
    const limit = Number(b.limit || 0);
    if (limit <= 0) return;
    const spent = monthExpenses
      .filter((t) => (t.category || '').toLowerCase() === (b.category || '').toLowerCase())
      .reduce((s, t) => s + Number(t.amount || 0), 0);
    const pct = Math.round((spent / limit) * 100);
    if (pct >= 80) {
      const alertId = `bgt_${b.id}`;
      if (!isDismissedToday(alertId)) {
        const exceeded = pct >= 100;
        reminders.push({
          id: alertId,
          tag: exceeded ? 'Budget Exceeded' : 'Budget Warning',
          severity: exceeded ? 'danger' : 'warning',
          title: `${b.category} at ${pct}% of monthly budget`,
          body: `${formatINR(spent)} spent out of ${formatINR(limit)} limit this month.`,
          actions: [
            { label: 'Dismiss Today', type: 'DISMISS', id: alertId }
          ]
        });
      }
    }
  });

  byProfile(state, state.accounts)
    .filter((a) => a.type === 'CREDIT_CARD')
    .forEach((cc) => {
      const mode = cc.ccReminderType || 'DUE';
      if (mode === 'NONE') return;
      const status = getCreditCardCycleStatus(cc, state.transactions, today);
      if (status.totalBal <= 0 || status.cyclePaid || (status.stmtGenerated && status.statementDue <= 0)) return;
      const dueAmount = status.stmtGenerated ? status.statementDue : status.totalBal;

      if (ns.creditCardDueEnabled && (mode === 'DUE' || mode === 'BOTH')) {
        const alertId = `cc_due_${cc.id}`;
        if (!isDismissedToday(alertId)) {
          const diff = daysUntilDayOfMonth(Number(cc.dueDay) || 5);
          if (diff <= 7) {
            let statusText = `Due in ${diff} days`;
            let sev = 'warning';
            if (diff < 0) { statusText = `${Math.abs(diff)} day${Math.abs(diff) === 1 ? '' : 's'} overdue`; sev = 'danger'; }
            else if (diff === 0) { statusText = 'Due today'; sev = 'danger'; }
            else if (diff === 1) { statusText = 'Due tomorrow'; sev = 'danger'; }

            const balNote = status.unbilledSpend > 0 && status.stmtGenerated
              ? `Statement due: ${formatINR(dueAmount)} (+${formatINR(status.unbilledSpend)} unbilled · Due on day ${cc.dueDay})`
              : `Outstanding balance: ${formatINR(dueAmount)} (Due on day ${cc.dueDay})`;

            reminders.push({
              id: alertId,
              tag: 'Credit Card Due',
              severity: sev,
              title: `${cc.name} — ${statusText}`,
              body: balNote,
              actions: [
                { label: 'Pay Card Bill', type: 'PAY_CARD', cardId: cc.id },
                { label: 'Dismiss Today', type: 'DISMISS', id: alertId }
              ]
            });
          }
        }
      }

      if (ns.creditCardStatementEnabled && (mode === 'STATEMENT' || mode === 'BOTH')) {
        const stmtAlertId = `cc_stmt_${cc.id}`;
        if (!isDismissedToday(stmtAlertId)) {
          const stmtDiff = daysUntilDayOfMonth(Number(cc.statementDay) || 15);
          if (stmtDiff >= -1 && stmtDiff <= 7) {
            let statusText = `Statement in ${stmtDiff} days`;
            let sev = 'info';
            if (stmtDiff === -1) statusText = 'Statement generated yesterday';
            else if (stmtDiff === 0) { statusText = 'Statement generates today'; sev = 'warning'; }
            else if (stmtDiff === 1) { statusText = 'Statement tomorrow'; sev = 'warning'; }

            reminders.push({
              id: stmtAlertId,
              tag: 'Card Statement',
              severity: sev,
              title: `${cc.name} — ${statusText}`,
              body: `Current balance: ${formatINR(dueAmount)} (Statement on day ${cc.statementDay})`,
              actions: [
                { label: 'Pay Card Bill', type: 'PAY_CARD', cardId: cc.id },
                { label: 'View Card', type: 'GO_ACCOUNTS' },
                { label: 'Dismiss Today', type: 'DISMISS', id: stmtAlertId }
              ]
            });
          }
        }
      }
    });

  return reminders;
}
