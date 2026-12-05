import crypto from 'crypto';

export function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

export function round2(num) {
  return Math.round(((Number(num) || 0) + Number.EPSILON) * 100) / 100;
}

export function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function daysAgoISO(days) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function isLeapYear(year) {
  const y = Number(year) || new Date().getFullYear();
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

export function daysInYearForDate(isoDate) {
  const y = Number(String(isoDate || todayISO()).slice(0, 4)) || new Date().getFullYear();
  return isLeapYear(y) ? 366 : 365;
}

export function daysInYearMonth(year, monthIndex0) {
  return new Date(year, monthIndex0 + 1, 0).getDate();
}

export function getEffectiveDayInMonth(year, monthIndex0, targetDay) {
  const dim = daysInYearMonth(year, monthIndex0);
  return Math.min(Math.max(1, Number(targetDay) || 1), dim);
}

export function addDaysISO(isoDate, days) {
  const [y, m, d] = String(isoDate || todayISO()).split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export function addFrequencyToDate(isoDate, freq) {
  const [y, m, d] = String(isoDate || todayISO()).split('-').map(Number);
  if (freq === 'DAILY') return addDaysISO(isoDate, 1);
  if (freq === 'WEEKLY') return addDaysISO(isoDate, 7);
  const monthsDelta = freq === 'QUARTERLY' ? 3 : (freq === 'YEARLY' || freq === 'ANNUALLY') ? 12 : 1;
  const totalMonths = (y * 12) + ((m || 1) - 1) + monthsDelta;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth0 = totalMonths % 12;
  const clampedDay = getEffectiveDayInMonth(nextYear, nextMonth0, d || 1);
  return `${nextYear}-${String(nextMonth0 + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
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

export function calcPeriodInterest(balance, annualRate, freq, creditDate) {
  const base = Math.max(0, Number(balance) || 0);
  const rate = Math.max(0, Number(annualRate) || 0);
  if (base <= 0 || rate <= 0) return 0;
  if (freq === 'DAILY') {
    const eodDate = addDaysISO(creditDate || addDaysISO(todayISO(), 1), -1);
    const daysInYear = daysInYearForDate(eodDate);
    return round2((base * rate) / (100 * daysInYear));
  }
  if (freq === 'MONTHLY') {
    return round2((base * rate) / (100 * 12));
  }
  if (freq === 'ANNUALLY' || freq === 'YEARLY') {
    return round2((base * rate) / 100);
  }
  return 0;
}

export function defaultNotificationSettings() {
  return {
    dailyReviewEnabled: true,
    dailyReviewTime: '21:00',
    creditCardDueEnabled: true,
    creditCardStatementEnabled: true
  };
}

export function ensureStateDefaults(st) {
  if (!st || typeof st !== 'object') return getEmptyData();
  if (!st.activeProfile) st.activeProfile = 'ALL';
  if (!st.reconciliation) st.reconciliation = { dailyReviewDates: [], missedPayments90d: 0 };
  if (!Array.isArray(st.reconciliation.dailyReviewDates)) st.reconciliation.dailyReviewDates = [];
  if (!st.notificationSettings) st.notificationSettings = defaultNotificationSettings();
  if (typeof st.notificationSettings.dailyReviewEnabled !== 'boolean') st.notificationSettings.dailyReviewEnabled = true;
  if (typeof st.notificationSettings.creditCardDueEnabled !== 'boolean') st.notificationSettings.creditCardDueEnabled = true;
  if (typeof st.notificationSettings.creditCardStatementEnabled !== 'boolean') st.notificationSettings.creditCardStatementEnabled = true;
  if (!st.notificationSettings.dailyReviewTime) st.notificationSettings.dailyReviewTime = '21:00';
  if (!st.assistantMeta) st.assistantMeta = { dismissedByDate: {} };
  if (!st.assistantMeta.dismissedByDate) st.assistantMeta.dismissedByDate = {};
  if (!Array.isArray(st.accounts)) st.accounts = [];
  if (!Array.isArray(st.transactions)) st.transactions = [];
  if (!Array.isArray(st.recurringRules)) st.recurringRules = [];
  if (!Array.isArray(st.loans)) st.loans = [];
  if (!Array.isArray(st.obligations)) st.obligations = [];
  if (!Array.isArray(st.budgets)) st.budgets = [];
  if (!Array.isArray(st.goals)) st.goals = [];
  if (!Array.isArray(st.investments)) st.investments = [];
  if (!Array.isArray(st.netWorthHistory)) st.netWorthHistory = [];
  if (!Array.isArray(st.customExpenseCategories)) st.customExpenseCategories = [];
  if (!st.merchantRules || typeof st.merchantRules !== 'object') st.merchantRules = {};

  const curYm = todayISO().slice(0, 7);
  st.obligations.forEach((o) => {
    if (o.lastPaidYm && o.lastPaidYm !== curYm) {
      o.paidThisMonth = false;
    } else if (o.paidThisMonth && !o.lastPaidYm) {
      o.lastPaidYm = curYm;
    }
  });

  st.accounts.forEach((a) => {
    if (!a.ccReminderType) a.ccReminderType = 'DUE';
    if (a.interestRate === undefined || a.interestRate === null) a.interestRate = 0;
    if (!a.interestFreq) a.interestFreq = 'NONE';
    if (!a.lastInterestDate) a.lastInterestDate = '';
    if (typeof a.autoInterestLog !== 'boolean') a.autoInterestLog = true;
    if (a.type === 'CREDIT_CARD' && Number(a.balance || 0) > 0 && a.lastPaidCycleKey) {
      // keep lastPaidCycleKey until cycle rolls over
    }
  });

  st.investments.forEach((i) => {
    if (i.interestRate === undefined || i.interestRate === null) i.interestRate = 0;
    if (!i.compoundingFreq) i.compoundingFreq = 'NONE';
    if (!i.lastInterestDate) i.lastInterestDate = '';
    if (i.totalInterestEarned === undefined || i.totalInterestEarned === null) i.totalInterestEarned = 0;
    if (!i.linkedAccountId) i.linkedAccountId = '';
    if (!i.nextCreditDate && i.compoundingFreq !== 'NONE' && Number(i.interestRate) > 0) {
      i.nextCreditDate = getNextInterestCreditDate(i.lastInterestDate || i.updated || todayISO(), i.compoundingFreq) || '';
    }
    if (!i.nextCreditDate) i.nextCreditDate = '';
  });

  return st;
}

export function mergeSyncedVaults(serverRaw, clientRaw, deletedIds = []) {
  const server = ensureStateDefaults(serverRaw || getEmptyData());
  const client = ensureStateDefaults(clientRaw || getEmptyData());
  const deletedSet = new Set((Array.isArray(deletedIds) ? deletedIds : []).map(String));

  const mergeCollection = (serverArr = [], clientArr = []) => {
    const map = new Map();
    for (const item of serverArr) {
      if (item?.id && !deletedSet.has(String(item.id))) map.set(String(item.id), item);
    }
    for (const item of clientArr) {
      if (!item?.id || deletedSet.has(String(item.id))) continue;
      const prev = map.get(String(item.id));
      if (!prev) {
        map.set(String(item.id), item);
      } else {
        const prevTs = Number(prev.updatedAt || 0);
        const curTs = Number(item.updatedAt || 0);
        if (curTs >= prevTs) map.set(String(item.id), item);
      }
    }
    return Array.from(map.values());
  };

  const mergedDailyReviews = Array.from(new Set([
    ...(server.reconciliation?.dailyReviewDates || []),
    ...(client.reconciliation?.dailyReviewDates || [])
  ]));

  const mergedCats = Array.from(new Set([
    ...(server.customExpenseCategories || []),
    ...(client.customExpenseCategories || [])
  ]));

  const mergedRules = { ...(server.merchantRules || {}), ...(client.merchantRules || {}) };

  return ensureStateDefaults({
    ...server,
    activeProfile: client.activeProfile || server.activeProfile,
    notificationSettings: client.notificationSettings || server.notificationSettings,
    assistantMeta: {
      dismissedByDate: {
        ...(server.assistantMeta?.dismissedByDate || {}),
        ...(client.assistantMeta?.dismissedByDate || {})
      }
    },
    reconciliation: {
      ...(server.reconciliation || {}),
      ...(client.reconciliation || {}),
      dailyReviewDates: mergedDailyReviews
    },
    accounts: mergeCollection(server.accounts, client.accounts),
    transactions: mergeCollection(server.transactions, client.transactions),
    recurringRules: mergeCollection(server.recurringRules, client.recurringRules),
    loans: mergeCollection(server.loans, client.loans),
    obligations: mergeCollection(server.obligations, client.obligations),
    budgets: mergeCollection(server.budgets, client.budgets),
    goals: mergeCollection(server.goals, client.goals),
    investments: mergeCollection(server.investments, client.investments),
    customExpenseCategories: mergedCats,
    merchantRules: mergedRules
  });
}

export function getSampleData() {
  return ensureStateDefaults({
    activeProfile: 'ALL',
    reconciliation: { dailyReviewDates: [daysAgoISO(1)], missedPayments90d: 0 },
    notificationSettings: defaultNotificationSettings(),
    assistantMeta: { dismissedByDate: {} },
    accounts: [
      { id: 'acc_sbi', profile: 'PERSONAL', type: 'BANK', name: 'SBI Savings', bankName: 'State Bank of India', masked: '4821', ifsc: 'SBIN0001420', balance: 50800, notes: 'Salary account' },
      { id: 'acc_hdfc', profile: 'PERSONAL', type: 'BANK', name: 'HDFC Savings', bankName: 'HDFC Bank', masked: '9014', ifsc: 'HDFC0000240', balance: 34200, notes: 'Primary UPI' },
      { id: 'acc_cash', profile: 'PERSONAL', type: 'CASH', name: 'Cash in Hand', bankName: 'Cash', masked: '', balance: 4250, notes: '' },
      { id: 'acc_gpay', profile: 'PERSONAL', type: 'WALLET', name: 'UPI Lite', bankName: 'Google Pay', masked: 'okhdfc', balance: 1850, notes: '' }
    ],
    transactions: [
      { id: 'tx_1', profile: 'PERSONAL', type: 'INCOME', amount: 45000, accountId: 'acc_sbi', category: 'Salary', method: 'NETBANKING', merchant: 'Monthly Salary', date: daysAgoISO(10), time: '09:05', source: 'MANUAL', notes: '' },
      { id: 'tx_2', profile: 'PERSONAL', type: 'EXPENSE', amount: 1500, accountId: 'acc_hdfc', category: 'Fuel', method: 'UPI', merchant: 'HPCL Petrol Pump', date: daysAgoISO(2), time: '10:30', source: 'MANUAL', notes: '' },
      { id: 'tx_3', profile: 'PERSONAL', type: 'EXPENSE', amount: 280, accountId: 'acc_gpay', category: 'Food', method: 'UPI', merchant: 'Lunch', date: todayISO(), time: '13:15', source: 'MANUAL', notes: '' }
    ],
    recurringRules: [
      { id: 'rec_1', profile: 'PERSONAL', type: 'INCOME', title: 'Salary', amount: 45000, accountId: 'acc_sbi', category: 'Salary', method: 'NETBANKING', frequency: 'MONTHLY', nextRunDate: daysAgoISO(-11), lastRunDate: daysAgoISO(19), active: true }
    ],
    loans: [],
    obligations: [],
    budgets: [
      { id: 'bg_1', profile: 'PERSONAL', category: 'Food', limit: 5000 },
      { id: 'bg_2', profile: 'PERSONAL', category: 'Fuel', limit: 3000 }
    ],
    goals: [],
    investments: [],
    netWorthHistory: [
      { label: 'Aug', value: 64000 },
      { label: 'Sep', value: 72500 },
      { label: 'Oct', value: 81000 },
      { label: 'Nov', value: 91100 }
    ]
  });
}

export function getEmptyData() {
  return ensureStateDefaults({
    activeProfile: 'ALL',
    reconciliation: { dailyReviewDates: [], missedPayments90d: 0 },
    notificationSettings: defaultNotificationSettings(),
    assistantMeta: { dismissedByDate: {} },
    accounts: [
      { id: uid('acc'), profile: 'PERSONAL', type: 'BANK', name: 'Primary Bank', bankName: '', masked: '', ifsc: '', balance: 0, notes: '' },
      { id: uid('acc'), profile: 'PERSONAL', type: 'CASH', name: 'Cash in Hand', bankName: 'Cash', masked: '', balance: 0, notes: '' }
    ],
    transactions: [],
    recurringRules: [],
    loans: [],
    obligations: [],
    budgets: [],
    goals: [],
    investments: [],
    netWorthHistory: [{ label: 'Now', value: 0 }]
  });
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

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

export function computeGlobalNetWorth(state) {
  const accounts = state.accounts || [];
  const investments = state.investments || [];
  const loans = state.loans || [];
  const liquid = accounts
    .filter((a) => a.type === 'BANK' || a.type === 'CASH' || a.type === 'WALLET')
    .reduce((s, a) => s + Number(a.balance || 0), 0);
  const invVal = investments
    .filter((i) => !i.linkedAccountId || !accounts.some((a) => a.id === i.linkedAccountId))
    .reduce((s, i) => s + Number(i.currentValue || 0), 0);
  const ccDue = accounts.filter((a) => a.type === 'CREDIT_CARD').reduce((s, c) => s + Number(c.balance || 0), 0);
  const borrowed = loans.filter((l) => l.direction === 'BORROWED' && l.outstanding > 0).reduce((s, l) => s + Number(l.outstanding || 0), 0);
  return liquid + invVal - (ccDue + borrowed);
}

export function syncNetWorthHistory(state) {
  const curYm = todayISO().slice(0, 7);
  const [curY, curM] = curYm.split('-').map(Number);
  const curLabel = `${MONTH_SHORT[curM - 1]} ${curY}`;
  const nw = computeGlobalNetWorth(state);

  const byYm = new Map();
  (state.netWorthHistory || []).forEach((h) => {
    const ym = parseHistoryLabelToYm(h.label, curYm);
    if (ym && ym !== curYm) {
      const [y, m] = ym.split('-').map(Number);
      byYm.set(ym, { label: `${MONTH_SHORT[m - 1]} ${y}`, value: Number(h.value || 0) });
    }
  });
  byYm.set(curYm, { label: curLabel, value: nw });

  const sortedKeys = Array.from(byYm.keys()).sort().slice(-24);
  state.netWorthHistory = sortedKeys.map((k) => byYm.get(k));
}

export function applyBalanceImpact(state, tx, factor = 1) {
  const fromAcc = state.accounts.find((a) => a.id === tx.accountId);
  const toAcc = tx.toAccountId ? state.accounts.find((a) => a.id === tx.toAccountId) : null;
  const amt = Number(tx.amount || 0) * factor;
  if (tx.type === 'INCOME' && fromAcc) {
    fromAcc.balance = round2(Number(fromAcc.balance || 0) + amt);
  } else if (tx.type === 'EXPENSE' && fromAcc) {
    if (fromAcc.type === 'CREDIT_CARD') fromAcc.balance = Math.max(0, round2(Number(fromAcc.balance || 0) + amt));
    else fromAcc.balance = round2(Number(fromAcc.balance || 0) - amt);
  } else if (tx.type === 'TRANSFER' && fromAcc && toAcc) {
    fromAcc.balance = round2(Number(fromAcc.balance || 0) - amt);
    if (toAcc.type === 'CREDIT_CARD') toAcc.balance = Math.max(0, round2(Number(toAcc.balance || 0) - amt));
    else toAcc.balance = round2(Number(toAcc.balance || 0) + amt);
  }
}

export function processDueRecurringRules(state) {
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
        notes: `Recurring (${rule.frequency})`
      };
      applyBalanceImpact(state, tx, 1);
      state.transactions.unshift(tx);
      rule.lastRunDate = rule.nextRunDate;
      rule.nextRunDate = addFrequencyToDate(rule.nextRunDate, rule.frequency);
      createdCount++;
    }
  }
  return createdCount;
}

export function processAutoInterest(state) {
  const today = todayISO();
  let totalCredits = 0;
  const linkedBankIds = new Set();

  for (const inv of (state.investments || [])) {
    const rate = Number(inv.interestRate || 0);
    const freq = inv.compoundingFreq || 'NONE';
    if (rate <= 0 || freq === 'NONE') continue;

    const linkedAcc = inv.linkedAccountId
      ? (state.accounts || []).find((a) => a.id === inv.linkedAccountId)
      : null;
    if (linkedAcc) linkedBankIds.add(linkedAcc.id);

    if (!inv.nextCreditDate) {
      inv.nextCreditDate = getNextInterestCreditDate(inv.lastInterestDate || inv.updated || today, freq) || '';
    }

    let guard = 0;
    while (guard < 3660 && inv.nextCreditDate && inv.nextCreditDate <= today) {
      guard++;
      const creditDate = inv.nextCreditDate;
      const base = linkedAcc
        ? Math.max(0, Number(linkedAcc.balance || 0))
        : Math.max(0, Number(inv.currentValue || 0));
      const creditAmt = calcPeriodInterest(base, rate, freq, creditDate);

      if (linkedAcc) {
        if (creditAmt >= 0.01) {
          linkedAcc.balance = round2(Number(linkedAcc.balance || 0) + creditAmt);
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
            notes: `Auto ${getInterestPeriodLabel(freq).toLowerCase()} compound interest (${rate}% p.a.)`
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
      const creditAmt = calcPeriodInterest(base, rate, freq, nextDate);
      if (creditAmt >= 0.01) {
        acc.balance = round2(Number(acc.balance || 0) + creditAmt);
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
            notes: `Auto ${getInterestPeriodLabel(freq).toLowerCase()} compound interest (${rate}% p.a.)`
          });
        }
        totalCredits++;
      }
      acc.lastInterestDate = nextDate;
    }
  }

  if (totalCredits > 0) syncNetWorthHistory(state);
  return totalCredits;
}
