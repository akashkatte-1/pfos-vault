/**
 * PFOS — Personal Finance Application
 * Offline-first local SQLite persistence via PFOS_DB (db-engine.js)
 */
const PFOS = (() => {
  let state = null;
  let pendingEncryptedBlob = null;
  let activeTab = 'home';
  let planningSubTab = 'loans'; // recurring | loans | bills | budgets | investments
  let timelineFilter = { type: 'ALL', accountId: 'ALL', category: 'ALL', sort: 'DATE_DESC', search: '' };
  let analyticsRange = '6M';
  let homeTrendRange = '6M';
  let hideBalance = false;
  let calendarDate = new Date();
  let selectedCalendarDay = new Date().getDate();
  let chartInstances = {};

  const EXPENSE_CATEGORIES_BASE = ['Food', 'Tea', 'Fuel', 'Shopping', 'Transport', 'Rent', 'EMI', 'Bills', 'Health', 'Entertainment'];
  const EXPENSE_CATEGORIES = [...EXPENSE_CATEGORIES_BASE, 'Other'];
  const INCOME_CATEGORIES = ['Salary', 'Freelancing', 'Bonus', 'Refund', 'Interest', 'Gift', 'Other Income'];
  const TRANSFER_CATEGORIES = ['ATM Withdrawal', 'Bank to Wallet', 'Wallet to Bank', 'Credit Card Bill', 'Self Transfer'];

  function getAllExpenseCategories(extraCategory = '') {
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
      (state.transactions || []).filter(t => t.type === 'EXPENSE').forEach(t => addCat(t.category));
      (state.budgets || []).forEach(b => addCat(b.category));
      (state.recurringRules || []).filter(r => r.type === 'EXPENSE').forEach(r => addCat(r.category));
    }
    if (extraCategory) addCat(extraCategory);
    result.push('Other');
    return result;
  }

  function saveCustomExpenseCategory(rawName) {
    const clean = String(rawName || '').trim();
    if (!clean || clean.toLowerCase() === 'other' || clean.toLowerCase() === 'others') return 'Other';
    const existing = getAllExpenseCategories().find(c => c.toLowerCase() === clean.toLowerCase());
    if (existing && existing.toLowerCase() !== 'other') return existing;
    if (!Array.isArray(state.customExpenseCategories)) state.customExpenseCategories = [];
    if (!state.customExpenseCategories.some(c => c.toLowerCase() === clean.toLowerCase())) {
      state.customExpenseCategories.push(clean);
    }
    return clean;
  }

  function resolveExpenseCategoryFromForm(fd, fallback = 'Other') {
    const selected = (fd.get('category') || '').trim();
    const custom = (fd.get('customCategory') || '').trim();
    if (selected === 'Other') {
      return custom ? saveCustomExpenseCategory(custom) : fallback;
    }
    return selected || fallback;
  }

  function toggleCustomCategoryInput(selectEl, wrapId, inputId) {
    const wrap = document.getElementById(wrapId);
    const input = document.getElementById(inputId);
    if (!wrap || !input) return;
    const isOther = selectEl && selectEl.value === 'Other';
    wrap.classList.toggle('hidden', !isOther);
    input.required = isOther;
    if (isOther) {
      setTimeout(() => input.focus(), 30);
    } else {
      input.value = '';
    }
  }

  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (state) openSearchModal();
    }
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data && event.data.type === 'PFOS_QUICK_ACTION' && state) {
        handleQuickAction(event.data.action);
      }
    });
  }

  // ==================== UTILITIES ====================
  function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }
  function round2(num) {
    return Math.round(((Number(num) || 0) + Number.EPSILON) * 100) / 100;
  }
  function round4(num) {
    return Math.round(((Number(num) || 0) + Number.EPSILON) * 10000) / 10000;
  }
  function formatINR(num, forceDecimals = false) {
    const val = round2(Number(num) || 0);
    const hasPaise = forceDecimals || Math.abs(val % 1) >= 0.005;
    const formatted = Math.abs(val).toLocaleString('en-IN', {
      minimumFractionDigits: hasPaise ? 2 : 0,
      maximumFractionDigits: hasPaise ? 2 : 0
    });
    return (val < 0 ? '-' : '') + '₹' + formatted;
  }
  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  }
  function todayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function daysAgoISO(days) {
    const d = new Date();
    d.setDate(d.getDate() - days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function isLeapYear(year) {
    const y = Number(year) || new Date().getFullYear();
    return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  }
  function daysInYearForDate(isoDate) {
    const y = Number(String(isoDate || todayISO()).slice(0, 4)) || new Date().getFullYear();
    return isLeapYear(y) ? 366 : 365;
  }
  function daysInYearMonth(year, monthIndex0) {
    return new Date(year, monthIndex0 + 1, 0).getDate();
  }
  function getEffectiveDayInMonth(year, monthIndex0, targetDay) {
    const dim = daysInYearMonth(year, monthIndex0);
    return Math.min(Math.max(1, Number(targetDay) || 1), dim);
  }
  function addDaysISO(isoDate, days) {
    const [y, m, d] = String(isoDate || todayISO()).split('-').map(Number);
    const dt = new Date(y, (m || 1) - 1, (d || 1) + days);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }
  function addFrequencyToDate(isoDate, freq) {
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
  function daysUntilDayOfMonth(targetDay) {
    const now = new Date();
    const y = now.getFullYear(), m = now.getMonth(), todayDay = now.getDate();
    const effCur = getEffectiveDayInMonth(y, m, targetDay);
    const diff = effCur - todayDay;
    if (diff >= -7) return diff;
    const nextMonth = m === 11 ? 0 : m + 1;
    const nextYear = m === 11 ? y + 1 : y;
    const effNext = getEffectiveDayInMonth(nextYear, nextMonth, targetDay);
    const todayDate = new Date(y, m, todayDay);
    const nextDate = new Date(nextYear, nextMonth, effNext);
    return Math.round((nextDate - todayDate) / 86400000);
  }
  function showToast(message, type = 'success') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const colors = {
      success: 'bg-emerald-950/95 border-emerald-500/40 text-emerald-200',
      warning: 'bg-amber-950/95 border-amber-500/40 text-amber-200',
      error: 'bg-rose-950/95 border-rose-500/40 text-rose-200',
      info: 'bg-slate-900/95 border-slate-700 text-slate-200'
    };
    const el = document.createElement('div');
    el.className = `pointer-events-auto px-4 py-3 rounded-xl border shadow-xl text-xs font-medium animate-fade-up ${colors[type] || colors.info}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s';
      setTimeout(() => el.remove(), 260);
    }, 3000);
  }
  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }

  // Smooth count-up animation for currency & stat values
  function animateValues() {
    document.querySelectorAll('[data-animate-value]').forEach((el) => {
      if (hideBalance && el.getAttribute('data-privacy-mask') === '1') {
        el.textContent = '₹•••••';
        return;
      }
      const target = Number(el.getAttribute('data-animate-value')) || 0;
      const mode = el.getAttribute('data-animate-mode') || 'inr';
      const duration = 550;
      const startTime = performance.now();
      const step = (now) => {
        const progress = Math.min(1, (now - startTime) / duration);
        const eased = 1 - Math.pow(1 - progress, 3);
        const current = target * eased;
        if (mode === 'inr') el.textContent = formatINR(Math.round(current));
        else if (mode === 'neg-inr') el.textContent = '-' + formatINR(Math.round(Math.abs(current)));
        else if (mode === 'pct') el.textContent = Math.round(current) + '%';
        else el.textContent = Math.round(current);
        if (progress < 1) requestAnimationFrame(step);
        else {
          if (mode === 'inr') el.textContent = formatINR(target);
          else if (mode === 'neg-inr') el.textContent = '-' + formatINR(Math.abs(target));
          else if (mode === 'pct') el.textContent = Math.round(target) + '%';
          else el.textContent = Math.round(target);
        }
      };
      requestAnimationFrame(step);
    });

    // Smooth progress bar fills
    requestAnimationFrame(() => {
      document.querySelectorAll('[data-bar-width]').forEach((bar) => {
        bar.style.width = bar.getAttribute('data-bar-width');
      });
    });
  }

  // ==================== DEFAULT SETTINGS & SEEDS ====================
  function defaultNotificationSettings() {
    return {
      dailyReviewEnabled: true,
      dailyReviewTime: '21:00',
      creditCardDueEnabled: true,
      creditCardStatementEnabled: true
    };
  }

  function ensureStateDefaults(st) {
    if (!st.reconciliation) st.reconciliation = { dailyReviewDates: [], missedPayments90d: 0 };
    if (!st.notificationSettings) st.notificationSettings = defaultNotificationSettings();
    if (typeof st.notificationSettings.dailyReviewEnabled !== 'boolean') st.notificationSettings.dailyReviewEnabled = true;
    if (typeof st.notificationSettings.creditCardDueEnabled !== 'boolean') st.notificationSettings.creditCardDueEnabled = true;
    if (typeof st.notificationSettings.creditCardStatementEnabled !== 'boolean') st.notificationSettings.creditCardStatementEnabled = true;
    if (!st.notificationSettings.dailyReviewTime) st.notificationSettings.dailyReviewTime = '21:00';
    if (!st.assistantMeta) st.assistantMeta = { dismissedByDate: {} };
    if (!st.assistantMeta.dismissedByDate) st.assistantMeta.dismissedByDate = {};
    if (!Array.isArray(st.recurringRules)) st.recurringRules = [];
    if (!Array.isArray(st.customExpenseCategories)) st.customExpenseCategories = [];
    (st.accounts || []).forEach(a => {
      if (!a.ccReminderType) a.ccReminderType = 'DUE';
      if (a.interestRate === undefined || a.interestRate === null) a.interestRate = 0;
      if (!a.interestFreq) a.interestFreq = 'NONE';
      if (!a.lastInterestDate) a.lastInterestDate = '';
      if (typeof a.autoInterestLog !== 'boolean') a.autoInterestLog = true;
    });
    (st.investments || []).forEach(i => {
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

  function getSampleData() {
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
        { label: 'Aug', value: 64000 }, { label: 'Sep', value: 72500 }, { label: 'Oct', value: 81000 }, { label: 'Nov', value: 91100 }
      ]
    });
  }

  function getEmptyData() {
    return ensureStateDefaults({
      activeProfile: 'ALL',
      reconciliation: { dailyReviewDates: [], missedPayments90d: 0 },
      notificationSettings: defaultNotificationSettings(),
      assistantMeta: { dismissedByDate: {} },
      accounts: [
        { id: uid('acc'), profile: 'PERSONAL', type: 'BANK', name: 'Primary Bank', bankName: '', masked: '', ifsc: '', balance: 0, notes: '' },
        { id: uid('acc'), profile: 'PERSONAL', type: 'CASH', name: 'Cash in Hand', bankName: 'Cash', masked: '', balance: 0, notes: '' }
      ],
      transactions: [], recurringRules: [], loans: [], obligations: [],
      budgets: [], goals: [], investments: [], netWorthHistory: [{ label: 'Now', value: 0 }]
    });
  }

  const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function formatCompactINR(num) {
    const val = Math.abs(Number(num) || 0);
    const sign = Number(num) < 0 ? '-' : '';
    if (val >= 10000000) return `${sign}₹${(val / 10000000).toFixed(1)}Cr`;
    if (val >= 100000) return `${sign}₹${(val / 100000).toFixed(1)}L`;
    if (val >= 1000) return `${sign}₹${(val / 1000).toFixed(1)}K`;
    return `${sign}₹${Math.round(val)}`;
  }

  function shiftYm(ym, deltaMonths) {
    const [y, m] = ym.split('-').map(Number);
    const d = new Date(y, (m - 1) + deltaMonths, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }

  function formatYmLabel(ym, includeYear = false) {
    const [y, m] = ym.split('-').map(Number);
    const name = MONTH_SHORT[(m - 1) % 12] || ym;
    return includeYear ? `${name} '${String(y).slice(-2)}` : name;
  }

  function parseHistoryLabelToYm(label, curYm) {
    const clean = String(label || '').trim();
    if (!clean || clean.toLowerCase() === 'now') return null;
    if (/^\d{4}-\d{2}$/.test(clean)) return clean;
    const withYear = clean.match(/^([A-Za-z]{3})\s+(\d{4})$/);
    if (withYear) {
      const idx = MONTH_SHORT.findIndex(m => m.toLowerCase() === withYear[1].toLowerCase());
      if (idx !== -1) return `${withYear[2]}-${String(idx + 1).padStart(2, '0')}`;
    }
    const shortIdx = MONTH_SHORT.findIndex(m => m.toLowerCase() === clean.slice(0, 3).toLowerCase());
    if (shortIdx !== -1) {
      const [curY, curM] = curYm.split('-').map(Number);
      const targetYear = (shortIdx + 1) > curM ? curY - 1 : curY;
      return `${targetYear}-${String(shortIdx + 1).padStart(2, '0')}`;
    }
    return null;
  }

  function computeGlobalNetWorth() {
    if (!state) return 0;
    const accounts = state.accounts || [];
    const investments = state.investments || [];
    const loans = state.loans || [];
    const liquid = accounts
      .filter(a => a.type === 'BANK' || a.type === 'CASH' || a.type === 'WALLET')
      .reduce((s, a) => s + Number(a.balance || 0), 0);
    const invVal = investments
      .filter(i => !i.linkedAccountId || !accounts.some(a => a.id === i.linkedAccountId))
      .reduce((s, i) => s + Number(i.currentValue || 0), 0);
    const ccDue = accounts.filter(a => a.type === 'CREDIT_CARD').reduce((s, c) => s + Number(c.balance || 0), 0);
    const borrowed = loans.filter(l => l.direction === 'BORROWED' && l.outstanding > 0).reduce((s, l) => s + Number(l.outstanding || 0), 0);
    return liquid + invVal - (ccDue + borrowed);
  }

  function syncNetWorthHistory() {
    if (!state) return;
    const curYm = todayISO().slice(0, 7);
    const [curY, curM] = curYm.split('-').map(Number);
    const curLabel = `${MONTH_SHORT[curM - 1]} ${curY}`;
    const nw = computeGlobalNetWorth();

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
    state.netWorthHistory = sortedKeys.map(k => byYm.get(k));
  }

  function calcPctDelta(current, previous) {
    if (previous == null || !Number.isFinite(previous) || previous === 0) return null;
    return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
  }

  function computeAnalyticsSeries(rangeKey = '6M') {
    const normalized = rangeKey === 'MONTHLY' ? '6M' : rangeKey === 'QUARTERLY' ? '3M' : rangeKey === 'YEARLY' ? '1Y' : (rangeKey || '6M');
    const m = computeMetrics();
    const curYm = todayISO().slice(0, 7);
    const prevYm = shiftYm(curYm, -1);
    const txs = byProfile(state.transactions || []);

    const incomeByMonth = {};
    const expenseByMonth = {};
    let earliestYm = shiftYm(curYm, -5);

    txs.forEach((t) => {
      const ym = (t.date || '').slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(ym)) return;
      if (ym < earliestYm) earliestYm = ym;
      if (t.type === 'INCOME') incomeByMonth[ym] = (incomeByMonth[ym] || 0) + Number(t.amount || 0);
      else if (t.type === 'EXPENSE') expenseByMonth[ym] = (expenseByMonth[ym] || 0) + Number(t.amount || 0);
    });

    const savedSnapshotByYm = {};
    if (state.activeProfile === 'ALL') {
      (state.netWorthHistory || []).forEach((h) => {
        const ym = parseHistoryLabelToYm(h.label, curYm);
        if (ym) {
          if (ym < earliestYm) earliestYm = ym;
          savedSnapshotByYm[ym] = Number(h.value || 0);
        }
      });
    }

    let monthCount = 6;
    if (normalized === '1M') monthCount = 2;
    else if (normalized === '3M') monthCount = 3;
    else if (normalized === '6M') monthCount = 6;
    else if (normalized === '1Y') monthCount = 12;
    else if (normalized === 'ALL') {
      const [ey, em] = earliestYm.split('-').map(Number);
      const [cy, cm] = curYm.split('-').map(Number);
      monthCount = Math.max(6, Math.min(24, (cy - ey) * 12 + (cm - em) + 1));
    }

    const months = [];
    for (let i = monthCount - 1; i >= 0; i--) {
      const ym = shiftYm(curYm, -i);
      months.push({
        ym,
        label: formatYmLabel(ym, monthCount > 11),
        income: incomeByMonth[ym] || 0,
        expense: expenseByMonth[ym] || 0
      });
    }

    const nwSeries = new Array(months.length).fill(0);
    if (months.length > 0) {
      nwSeries[months.length - 1] = m.netWorth;
      for (let i = months.length - 2; i >= 0; i--) {
        const ym = months[i].ym;
        const nextYm = months[i + 1].ym;
        if (savedSnapshotByYm[ym] !== undefined) {
          nwSeries[i] = savedSnapshotByYm[ym];
        } else {
          const nextNetFlow = (incomeByMonth[nextYm] || 0) - (expenseByMonth[nextYm] || 0);
          nwSeries[i] = nwSeries[i + 1] - nextNetFlow;
        }
      }
    }
    months.forEach((mo, idx) => { mo.netWorth = nwSeries[idx]; });

    let chartLabels = months.map(mo => mo.label);
    let chartNwValues = months.map(mo => mo.netWorth);
    let chartExpenseValues = months.map(mo => mo.expense);
    let chartIncomeValues = months.map(mo => mo.income);

    if (normalized === '1M') {
      const prevCloseNw = nwSeries.length >= 2 ? nwSeries[nwSeries.length - 2] : m.netWorth;
      const curMonthTxs = txs.filter(t => (t.date || '').startsWith(curYm));
      const weekInc = [0, 0, 0, 0];
      const weekExp = [0, 0, 0, 0];
      curMonthTxs.forEach((t) => {
        const day = Number((t.date || '').slice(8, 10)) || 1;
        const wk = Math.min(3, Math.floor((day - 1) / 7));
        if (t.type === 'INCOME') weekInc[wk] += Number(t.amount || 0);
        else if (t.type === 'EXPENSE') weekExp[wk] += Number(t.amount || 0);
      });
      const baseNw = m.netWorth - ((incomeByMonth[curYm] || 0) - (expenseByMonth[curYm] || 0));
      const startNw = savedSnapshotByYm[prevYm] !== undefined ? savedSnapshotByYm[prevYm] : prevCloseNw;
      let running = baseNw;
      const wNw = [startNw];
      for (let w = 0; w < 4; w++) {
        running += weekInc[w] - weekExp[w];
        wNw.push(w === 3 ? m.netWorth : running);
      }
      chartLabels = [formatYmLabel(prevYm), 'W1', 'W2', 'W3', 'Now'];
      chartNwValues = wNw;
      chartExpenseValues = [expenseByMonth[prevYm] || 0, ...weekExp];
      chartIncomeValues = [incomeByMonth[prevYm] || 0, ...weekInc];
    }

    const curIncome = incomeByMonth[curYm] || 0;
    const prevIncome = incomeByMonth[prevYm] || 0;
    const curExpense = expenseByMonth[curYm] || 0;
    const prevExpense = expenseByMonth[prevYm] || 0;
    const prevNw = savedSnapshotByYm[prevYm] !== undefined
      ? savedSnapshotByYm[prevYm]
      : (months.length >= 2 ? months[months.length - 2].netWorth : m.netWorth);
    const rangeStartNw = chartNwValues[0] ?? m.netWorth;

    return {
      range: normalized,
      months,
      chartLabels,
      chartNwValues,
      chartExpenseValues,
      chartIncomeValues,
      curIncome,
      prevIncome,
      curExpense,
      prevExpense,
      prevNetWorth: prevNw,
      nwDeltaPct: calcPctDelta(m.netWorth, prevNw),
      rangeNwDeltaPct: calcPctDelta(m.netWorth, rangeStartNw),
      incDeltaPct: calcPctDelta(curIncome, prevIncome),
      expDeltaPct: calcPctDelta(curExpense, prevExpense)
    };
  }

  function renderSparklineSvg(values, strokeColor = '#10b981') {
    const pts = (values && values.length >= 2) ? values : [0, 0];
    const min = Math.min(...pts);
    const max = Math.max(...pts);
    const span = Math.max(1, max - min);
    const w = 88, h = 30, pad = 4;
    const coords = pts.map((v, i) => {
      const x = pad + (i / Math.max(1, pts.length - 1)) * (w - pad * 2);
      const y = (h - pad) - ((v - min) / span) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const last = coords[coords.length - 1].split(',');
    return `
      <svg viewBox="0 0 ${w} ${h}" class="w-20 h-8 overflow-visible shrink-0">
        <polyline fill="none" stroke="${strokeColor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" points="${coords.join(' ')}" />
        <circle cx="${last[0]}" cy="${last[1]}" r="2.8" fill="${strokeColor}" />
      </svg>
    `;
  }

  function renderProgressRingSvg(pct, size = 54, stroke = 5, color = '#10b981', label = null) {
    const p = Math.max(0, Math.min(100, Number(pct) || 0));
    const r = (size - stroke) / 2;
    const c = 2 * Math.PI * r;
    const offset = c - (p / 100) * c;
    return `
      <div class="relative inline-flex items-center justify-center shrink-0" style="width:${size}px;height:${size}px;">
        <svg width="${size}" height="${size}" class="-rotate-90">
          <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="rgba(148,163,184,0.16)" stroke-width="${stroke}" />
          <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}" />
        </svg>
        <span class="absolute text-[11px] font-bold text-slate-100 tabular-nums">${label !== null ? escapeHtml(label) : `${Math.round(p)}%`}</span>
      </div>
    `;
  }

  function toggleBalancePrivacy() {
    hideBalance = !hideBalance;
    renderCurrentView();
  }

  function setHomeTrendRange(r) {
    homeTrendRange = r;
    renderCurrentView();
  }

  async function persistState() {
    try {
      syncNetWorthHistory();
      await PFOS_DB.saveState(state);
      updateReminderBadges();
    } catch (err) {
      showToast('Could not save changes: ' + err.message, 'error');
    }
  }

  function byProfile(list) {
    if (!state || state.activeProfile === 'ALL') return list;
    return list.filter((item) => item.profile === state.activeProfile);
  }

  // ==================== RECURRING ENGINE ====================
  async function processDueRecurringRules(silent = false) {
    const today = todayISO();
    let createdCount = 0;
    for (const rule of (state.recurringRules || [])) {
      if (!rule.active || !rule.nextRunDate) continue;
      let guard = 0;
      while (rule.nextRunDate <= today && guard < 12) {
        guard++;
        const now = new Date();
        const tx = {
          id: uid('tx'), profile: rule.profile || 'PERSONAL', type: rule.type || 'EXPENSE',
          amount: Number(rule.amount || 0), accountId: rule.accountId || state.accounts[0]?.id,
          toAccountId: null, category: rule.category || 'Recurring', method: rule.method || 'AUTO',
          merchant: rule.title, date: rule.nextRunDate,
          time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
          source: 'RECURRING', isAtm: false, notes: `Recurring (${rule.frequency})`
        };
        applyBalanceImpact(tx, 1);
        state.transactions.unshift(tx);
        rule.lastRunDate = rule.nextRunDate;
        rule.nextRunDate = addFrequencyToDate(rule.nextRunDate, rule.frequency);
        createdCount++;
      }
    }
    if (createdCount > 0) {
      await persistState();
      if (!silent) showToast(`Logged ${createdCount} recurring entr${createdCount === 1 ? 'y' : 'ies'}.`);
    }
    return createdCount;
  }

  async function runRecurringNow(ruleId) {
    const rule = state.recurringRules.find(r => r.id === ruleId);
    if (!rule) return;
    const now = new Date();
    const tx = {
      id: uid('tx'), profile: rule.profile || 'PERSONAL', type: rule.type || 'EXPENSE',
      amount: Number(rule.amount || 0), accountId: rule.accountId || state.accounts[0]?.id,
      toAccountId: null, category: rule.category || 'Recurring', method: rule.method || 'AUTO',
      merchant: rule.title, date: todayISO(),
      time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
      source: 'RECURRING', isAtm: false, notes: `Recurring (${rule.frequency})`
    };
    applyBalanceImpact(tx, 1);
    state.transactions.unshift(tx);
    rule.lastRunDate = todayISO();
    rule.nextRunDate = addFrequencyToDate(todayISO(), rule.frequency);
    await persistState();
    renderCurrentView();
    showToast(`Recorded ${rule.title} (${formatINR(rule.amount)})`);
  }

  async function toggleRecurringActive(ruleId) {
    const r = state.recurringRules.find(x => x.id === ruleId);
    if (!r) return;
    r.active = !r.active;
    await persistState();
    renderCurrentView();
  }

  // ==================== COMPOUND INTEREST ENGINE ====================
  function getInterestPeriodLabel(freq) {
    if (freq === 'DAILY') return 'Daily';
    if (freq === 'MONTHLY') return 'Monthly';
    if (freq === 'ANNUALLY' || freq === 'YEARLY') return 'Annually';
    return 'Manual';
  }

  function calcPeriodInterest(balance, annualRate, freq, creditDate) {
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

  function estimateCompoundInterest(principal, annualRate, freq, startCreditDate = '') {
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

  function getNextInterestCreditDate(lastDate, freq) {
    if (!lastDate) return null;
    if (freq === 'DAILY') return addDaysISO(lastDate, 1);
    if (freq === 'MONTHLY') return addFrequencyToDate(lastDate, 'MONTHLY');
    if (freq === 'ANNUALLY' || freq === 'YEARLY') return addFrequencyToDate(lastDate, 'YEARLY');
    return null;
  }

  async function processAutoInterest(silent = false) {
    if (!state) return 0;
    const today = todayISO();
    let totalCredits = 0;
    const linkedBankIds = new Set();

    for (const inv of (state.investments || [])) {
      const rate = Number(inv.interestRate || 0);
      const freq = inv.compoundingFreq || 'NONE';
      if (rate <= 0 || freq === 'NONE') continue;

      const linkedAcc = inv.linkedAccountId
        ? (state.accounts || []).find(a => a.id === inv.linkedAccountId)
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

    if (totalCredits > 0) {
      syncNetWorthHistory();
      await persistState();
      if (!silent) showToast(`Compounded interest for ${totalCredits} period${totalCredits === 1 ? '' : 's'}.`);
    }
    return totalCredits;
  }

  // ==================== FINANCIAL METRICS ====================
  function computeMetrics() {
    const accounts = byProfile(state.accounts);
    const transactions = byProfile(state.transactions);
    const loans = byProfile(state.loans);
    const obligations = byProfile(state.obligations);
    const investments = byProfile(state.investments);

    const bankBalance = accounts.filter(a => a.type === 'BANK').reduce((s, a) => s + Number(a.balance || 0), 0);
    const cashBalance = accounts.filter(a => a.type === 'CASH').reduce((s, a) => s + Number(a.balance || 0), 0);
    const walletBalance = accounts.filter(a => a.type === 'WALLET').reduce((s, a) => s + Number(a.balance || 0), 0);
    const investmentsValue = investments
      .filter(i => !i.linkedAccountId || !(state.accounts || []).some(a => a.id === i.linkedAccountId))
      .reduce((s, i) => s + Number(i.currentValue || 0), 0);

    const liquidAssets = bankBalance + cashBalance + walletBalance;
    const totalAssets = liquidAssets + investmentsValue;

    const creditCards = accounts.filter(a => a.type === 'CREDIT_CARD');
    const creditCardDues = creditCards.reduce((s, c) => s + Number(c.balance || 0), 0);
    const totalCreditLimit = creditCards.reduce((s, c) => s + Number(c.creditLimit || 0), 0);
    const creditUtilization = totalCreditLimit > 0 ? (creditCardDues / totalCreditLimit) * 100 : 0;

    const unpaidObligations = obligations.filter(o => !o.paidThisMonth);
    const upcomingEmis = unpaidObligations.filter(o => o.kind === 'EMI').reduce((s, o) => s + Number(o.amount || 0), 0);
    const upcomingRent = unpaidObligations.filter(o => o.kind === 'RENT').reduce((s, o) => s + Number(o.amount || 0), 0);
    const upcomingInsurance = unpaidObligations.filter(o => o.kind === 'INSURANCE').reduce((s, o) => s + Number(o.amount || 0), 0);
    const upcomingBills = unpaidObligations.filter(o => o.kind === 'BILL').reduce((s, o) => s + Number(o.amount || 0), 0);
    const upcomingSubs = unpaidObligations.filter(o => o.kind === 'SUBSCRIPTION').reduce((s, o) => s + Number(o.amount || 0), 0);

    const borrowedDue = loans.filter(l => l.direction === 'BORROWED' && l.outstanding > 0).reduce((s, l) => s + Number(l.outstanding || 0), 0);
    const lentOutstanding = loans.filter(l => l.direction === 'LENT' && l.outstanding > 0).reduce((s, l) => s + Number(l.outstanding || 0), 0);

    const totalObligations = creditCardDues + upcomingEmis + upcomingRent + upcomingInsurance + upcomingBills + upcomingSubs + borrowedDue;
    const trueFreeMoney = totalAssets - totalObligations;
    const commitmentRatio = totalAssets > 0 ? (totalObligations / totalAssets) * 100 : (totalObligations > 0 ? 100 : 0);

    let risk = { label: 'Healthy', badgeClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25', barClass: 'bg-emerald-500' };
    if (totalObligations > totalAssets) {
      risk = { label: 'Overcommitted', badgeClass: 'bg-rose-500/15 text-rose-400 border-rose-500/25', barClass: 'bg-rose-500' };
    } else if (commitmentRatio >= 50) {
      risk = { label: 'Moderate', badgeClass: 'bg-amber-500/15 text-amber-400 border-amber-500/25', barClass: 'bg-amber-500' };
    }

    const netWorth = totalAssets - (creditCardDues + borrowedDue);
    const nowPrefix = todayISO().slice(0, 7);
    const monthTxs = transactions.filter(t => (t.date || '').startsWith(nowPrefix));
    const monthlyIncome = monthTxs.filter(t => t.type === 'INCOME').reduce((s, t) => s + Number(t.amount || 0), 0);
    const monthlyExpenses = monthTxs.filter(t => t.type === 'EXPENSE').reduce((s, t) => s + Number(t.amount || 0), 0);
    const todaySpending = transactions.filter(t => t.type === 'EXPENSE' && t.date === todayISO()).reduce((s, t) => s + Number(t.amount || 0), 0);
    const todayReceived = transactions.filter(t => t.type === 'INCOME' && t.date === todayISO()).reduce((s, t) => s + Number(t.amount || 0), 0);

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
    const disciplinePts = Math.max(0, 15 - (state.reconciliation.missedPayments90d || 0) * 5);
    const healthScore = Math.max(0, Math.min(100, savingsPts + creditPts + emergencyPts + debtPts + disciplinePts));

    const reviewedToday = (state.reconciliation.dailyReviewDates || []).includes(todayISO());

    return {
      bankBalance, cashBalance, walletBalance, liquidAssets, investmentsValue, totalAssets,
      creditCardDues, totalCreditLimit, creditUtilization,
      upcomingEmis, upcomingRent, upcomingInsurance, upcomingBills, upcomingSubs,
      upcomingBillsRent: upcomingRent + upcomingInsurance + upcomingBills,
      borrowedDue, lentOutstanding,
      totalObligations, trueFreeMoney, commitmentRatio, risk, netWorth,
      monthlyIncome, monthlyExpenses, todaySpending, todayReceived,
      emergencyRequired, emergencySaved, emergencyPct,
      healthScore, healthBreakdown: { savingsPts, creditPts, emergencyPts, debtPts, disciplinePts, savingsRate: Math.round(savingsRate * 100) },
      reviewedToday
    };
  }

  // ==================== STRICT 2-REMINDER ENGINE (PERSISTED DAILY ONCE IN SQLITE) ====================
  function getActiveReminders() {
    if (!state) return [];
    const m = computeMetrics();
    const ns = state.notificationSettings || defaultNotificationSettings();
    const dismissedByDate = state.assistantMeta?.dismissedByDate || {};
    const today = todayISO();
    const reminders = [];

    const isDismissedToday = (id) => dismissedByDate[id] === today;

    // Reminder 1: End-of-day Daily Expense Review (once per day)
    if (ns.dailyReviewEnabled && !m.reviewedToday && !isDismissedToday('daily_expense_review')) {
      reminders.push({
        id: 'daily_expense_review',
        tag: 'Daily Review',
        severity: 'info',
        title: 'Review today’s expenses',
        body: `You have logged ${formatINR(m.todaySpending)} in expenses today. Confirm everything is up to date.`,
        actions: [
          { label: 'Mark Reviewed', onclick: "PFOS.completeDailyReview()" },
          { label: 'Add Expense', onclick: "PFOS.openTransactionModal('EXPENSE')" },
          { label: 'Dismiss Today', onclick: "PFOS.dismissReminderForToday('daily_expense_review')" }
        ]
      });
    }

    // Reminder 2: Credit Card Due Date & Statement Date Reminders
    byProfile(state.accounts)
      .filter(a => a.type === 'CREDIT_CARD')
      .forEach(cc => {
        const mode = cc.ccReminderType || 'DUE';
        if (mode === 'NONE') return;

        if (ns.creditCardDueEnabled && (mode === 'DUE' || mode === 'BOTH') && Number(cc.balance) > 0) {
          const alertId = `cc_due_${cc.id}`;
          if (!isDismissedToday(alertId)) {
            const diff = daysUntilDayOfMonth(Number(cc.dueDay) || 5);
            if (diff <= 7) {
              let statusText = `Due in ${diff} days`;
              let sev = 'warning';
              if (diff < 0) { statusText = `${Math.abs(diff)} day${Math.abs(diff) === 1 ? '' : 's'} overdue`; sev = 'danger'; }
              else if (diff === 0) { statusText = 'Due today'; sev = 'danger'; }
              else if (diff === 1) { statusText = 'Due tomorrow'; sev = 'danger'; }

              reminders.push({
                id: alertId,
                tag: 'Credit Card Due',
                severity: sev,
                title: `${cc.name} — ${statusText}`,
                body: `Outstanding balance: ${formatINR(cc.balance)} (Due on day ${cc.dueDay})`,
                actions: [
                  { label: 'Pay Card Bill', onclick: `PFOS.openTransactionModal('TRANSFER', '${cc.id}')` },
                  { label: 'Dismiss Today', onclick: `PFOS.dismissReminderForToday('${alertId}')` }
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

              const actions = [];
              if (Number(cc.balance) > 0) {
                actions.push({ label: 'Pay Card Bill', onclick: `PFOS.openTransactionModal('TRANSFER', '${cc.id}')` });
              }
              actions.push({ label: 'View Card', onclick: `PFOS.setTab('accounts')` });
              actions.push({ label: 'Dismiss Today', onclick: `PFOS.dismissReminderForToday('${stmtAlertId}')` });

              reminders.push({
                id: stmtAlertId,
                tag: 'Card Statement',
                severity: sev,
                title: `${cc.name} — ${statusText}`,
                body: `Current balance: ${formatINR(cc.balance)} (Statement on day ${cc.statementDay})`,
                actions
              });
            }
          }
        }
      });

    return reminders;
  }

  function updateReminderBadges() {
    if (!state) return;
    const count = getActiveReminders().length;
    const hb = document.getElementById('header-alert-badge');
    const sb = document.getElementById('sidebar-alert-badge');
    if (hb) { hb.textContent = count; hb.classList.toggle('hidden', count === 0); }
    if (sb) { sb.textContent = count; sb.classList.toggle('hidden', count === 0); }
  }

  async function dismissReminderForToday(id) {
    state.assistantMeta.dismissedByDate = state.assistantMeta.dismissedByDate || {};
    state.assistantMeta.dismissedByDate[id] = todayISO();
    await persistState();
    renderCurrentView();
    showToast('Reminder dismissed for today.', 'info');
  }

  async function completeDailyReview() {
    const d = todayISO();
    if (!state.reconciliation.dailyReviewDates.includes(d)) {
      state.reconciliation.dailyReviewDates.push(d);
    }
    state.assistantMeta.dismissedByDate = state.assistantMeta.dismissedByDate || {};
    state.assistantMeta.dismissedByDate['daily_expense_review'] = d;
    await persistState();
    renderCurrentView();
    showToast('Daily expense review completed.');
  }

  // ==================== REUSABLE UI COMPONENT LIBRARY ====================
  function getCategoryIcon(category, type) {
    const c = String(category || '').toLowerCase();
    if (type === 'TRANSFER') return 'arrow-left-right';
    if (c.includes('salary') || c.includes('freelanc') || c.includes('bonus')) return 'briefcase';
    if (c.includes('interest') || c.includes('dividend')) return 'sparkles';
    if (c.includes('food') || c.includes('tea') || c.includes('lunch') || c.includes('dinner')) return 'utensils';
    if (c.includes('fuel') || c.includes('petrol') || c.includes('transport')) return 'car';
    if (c.includes('shop')) return 'shopping-bag';
    if (c.includes('rent') || c.includes('home')) return 'home';
    if (c.includes('emi') || c.includes('loan')) return 'landmark';
    if (c.includes('bill') || c.includes('electric') || c.includes('internet')) return 'receipt';
    if (c.includes('health') || c.includes('med')) return 'heart-pulse';
    if (c.includes('entertain') || c.includes('movie')) return 'film';
    return type === 'INCOME' ? 'arrow-down-left' : 'arrow-up-right';
  }

  const UI = {
    PrimaryButton({ label, onclick, icon = '', type = 'button', extraClass = '' }) {
      return `<button type="${type}" ${onclick ? `onclick="${onclick}"` : ''} class="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs shadow-sm shadow-emerald-500/20 transition active:scale-[0.98] ${extraClass}">${icon ? `<i data-lucide="${icon}" class="w-3.5 h-3.5 shrink-0"></i>` : ''}<span>${label}</span></button>`;
    },
    SecondaryButton({ label, onclick, icon = '', type = 'button', extraClass = '' }) {
      return `<button type="${type}" ${onclick ? `onclick="${onclick}"` : ''} class="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl bg-slate-800/80 hover:bg-slate-700/80 border border-slate-700/60 text-slate-200 font-medium text-xs transition active:scale-[0.98] ${extraClass}">${icon ? `<i data-lucide="${icon}" class="w-3.5 h-3.5 shrink-0"></i>` : ''}<span>${label}</span></button>`;
    },
    SectionHeader({ title, subtitle = '', actionHtml = '' }) {
      return `
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0">
            <h3 class="text-sm sm:text-base font-semibold tracking-tight text-[#F1F5F9]">${title}</h3>
            ${subtitle ? `<p class="text-xs text-[#94A3B8] mt-0.5">${subtitle}</p>` : ''}
          </div>
          ${actionHtml ? `<div class="flex items-center gap-2 shrink-0">${actionHtml}</div>` : ''}
        </div>
      `;
    },
    FilterChips({ items, activeId, onSelectFn, scrollable = false, compact = false }) {
      const wrapCls = scrollable ? 'flex gap-2 overflow-x-auto no-scrollbar pb-0.5' : 'flex flex-wrap gap-2';
      const padCls = compact ? 'px-3 py-1.5 text-[11px]' : 'px-3.5 py-2 text-xs';
      return `
        <div class="${wrapCls}">
          ${items.map(item => {
            const active = item.id === activeId;
            return `<button type="button" onclick="${onSelectFn}('${escapeHtml(item.id)}')" class="${padCls} rounded-xl font-semibold shrink-0 border transition ${active ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300' : 'bg-card border-slate-700/50 text-[#94A3B8] hover:text-[#F1F5F9] hover:border-slate-600'}">${escapeHtml(item.label)}</button>`;
          }).join('')}
        </div>
      `;
    },
    SummaryCard({ label, valueHtml, deltaHtml = '', icon = 'wallet', iconTone = 'bg-emerald-500/15 text-emerald-400', extraHtml = '', onclick = '' }) {
      return `
        <div ${onclick ? `onclick="${onclick}"` : ''} class="kosh-card p-4 ${onclick ? 'cursor-pointer hover:border-emerald-500/35' : ''} transition flex flex-col justify-between gap-2">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] font-medium text-[#94A3B8]">${label}</span>
            <span class="w-8 h-8 rounded-xl ${iconTone} flex items-center justify-center shrink-0"><i data-lucide="${icon}" class="w-4 h-4"></i></span>
          </div>
          <div>
            ${valueHtml}
            ${deltaHtml ? `<div class="mt-1">${deltaHtml}</div>` : ''}
          </div>
          ${extraHtml || ''}
        </div>
      `;
    },
    EmptyState({ icon = 'inbox', title, description, ctaLabel = '', ctaOnclick = '' }) {
      return `
        <div class="kosh-card p-8 sm:p-10 text-center flex flex-col items-center justify-center gap-3">
          <div class="w-12 h-12 rounded-2xl bg-slate-800/80 border border-slate-700/60 text-[#94A3B8] flex items-center justify-center">
            <i data-lucide="${icon}" class="w-5 h-5"></i>
          </div>
          <div class="space-y-1 max-w-xs">
            <p class="text-sm font-semibold text-[#F1F5F9]">${title}</p>
            <p class="text-xs text-[#94A3B8]">${description}</p>
          </div>
          ${ctaLabel ? UI.PrimaryButton({ label: ctaLabel, onclick: ctaOnclick, icon: 'plus', extraClass: 'mt-1' }) : ''}
        </div>
      `;
    },
    ChartCard({ title, subtitle = '', rightHtml = '', bodyHtml, extraClass = '' }) {
      return `
        <section class="kosh-card p-4 sm:p-5 ${extraClass}">
          <div class="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 class="text-sm font-semibold text-[#F1F5F9]">${title}</h3>
              ${subtitle ? `<p class="text-[11px] text-[#94A3B8] mt-0.5">${subtitle}</p>` : ''}
            </div>
            ${rightHtml || ''}
          </div>
          ${bodyHtml}
        </section>
      `;
    },
    ProgressCard({ title, subtitle = '', pct = 0, barColor = 'bg-emerald-500', rightTop = '', badgeHtml = '', ringHtml = '', actionsHtml = '' }) {
      const clamped = Math.min(100, Math.max(0, Math.round(pct)));
      return `
        <div class="p-3.5 rounded-2xl bg-obsidian/70 border border-slate-800/90 space-y-2.5">
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-1.5">
                <p class="text-xs font-semibold text-[#F1F5F9] truncate">${title}</p>
                ${badgeHtml}
              </div>
              ${subtitle ? `<p class="text-[11px] text-[#94A3B8] mt-0.5 tabular-nums">${subtitle}</p>` : ''}
            </div>
            <div class="flex items-center gap-2 shrink-0">
              ${rightTop ? `<div class="text-right tabular-nums">${rightTop}</div>` : ''}
              ${ringHtml}
            </div>
          </div>
          <div class="w-full h-1.5 bg-slate-800/90 rounded-full overflow-hidden">
            <div class="h-full ${barColor} rounded-full transition-all duration-500 ease-out" style="width:0%" data-bar-width="${clamped}%"></div>
          </div>
          ${actionsHtml ? `<div class="flex items-center justify-end gap-1.5 pt-0.5">${actionsHtml}</div>` : ''}
        </div>
      `;
    },
    AccountCard({ acc }) {
      return acc.type === 'CREDIT_CARD' ? renderCreditCardItem(acc) : renderStandardAccountItem(acc);
    },
    TransactionItem({ tx, allowActions = true }) {
      return renderTxRow(tx, allowActions);
    },
    AppHeader() {
      const titles = {
        home: 'Overview',
        accounts: 'Accounts & Cards',
        timeline: 'Transactions',
        planning: 'Planning',
        assistant: 'Reminders',
        analytics: 'Analytics',
        settings: 'Settings'
      };
      const firstName = (window.KoshAuth?.getSession()?.name || '').trim().split(/\s+/)[0];
      const headerTitle = document.getElementById('header-title');
      const headerSubtitle = document.getElementById('header-subtitle');
      if (headerTitle) {
        headerTitle.textContent = (activeTab === 'home' && firstName) ? `Hello, ${firstName}` : (titles[activeTab] || 'Kosh');
      }
      if (headerSubtitle) {
        headerSubtitle.classList.toggle('hidden', activeTab !== 'home');
      }
      document.querySelectorAll('.nav-btn').forEach(btn => {
        const active = btn.dataset.tab === activeTab;
        btn.className = `nav-btn w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-medium transition ${
          active ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 shadow-sm shadow-emerald-500/10' : 'text-[#94A3B8] hover:bg-card hover:text-[#F1F5F9] border border-transparent'
        }`;
      });
      updateReminderBadges();
    },
    BottomNavigation() {
      document.querySelectorAll('.m-nav-btn').forEach(btn => {
        const active = btn.dataset.tab === activeTab;
        btn.className = `m-nav-btn flex flex-col items-center gap-0.5 px-3 py-1.5 rounded-xl text-[10px] font-medium transition ${
          active ? 'text-emerald-400 bg-emerald-500/12 shadow-[inset_0_-2px_0_0_#00D6A0]' : 'text-[#94A3B8] hover:text-[#F1F5F9]'
        }`;
      });
    },
    ConfirmationModal({ title, message, confirmLabel = 'Confirm', confirmOnclick, tone = 'danger' }) {
      const btnCls = tone === 'danger'
        ? 'bg-rose-500 hover:bg-rose-400 text-white'
        : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950';
      openModal(`
        <div class="flex items-center justify-between mb-2">
          <h3 class="text-sm font-semibold text-[#F1F5F9]">${escapeHtml(title)}</h3>
          <button onclick="PFOS.closeModal()" class="p-1 text-[#94A3B8] hover:text-[#F1F5F9]"><i data-lucide="x" class="w-4 h-4"></i></button>
        </div>
        <p class="text-xs text-[#94A3B8] leading-relaxed mb-5">${escapeHtml(message)}</p>
        <div class="flex gap-2">
          <button onclick="PFOS.closeModal()" class="flex-1 h-10 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition">Cancel</button>
          <button onclick="${confirmOnclick}" class="flex-1 h-10 rounded-xl ${btnCls} text-xs font-semibold transition">${escapeHtml(confirmLabel)}</button>
        </div>
      `);
    }
  };

  // ==================== NAVIGATION & VIEW ROUTER ====================
  function setTab(tab) {
    activeTab = tab;
    updateNavStyles();
    renderCurrentView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function setPlanningSubTab(sub) { planningSubTab = sub; renderCurrentView(); }
  async function switchProfile(profile) {
    state.activeProfile = profile;
    await persistState();
    document.getElementById('desktop-profile-select').value = profile;
    document.getElementById('mobile-profile-select').value = profile;
    renderCurrentView();
  }
  function updateNavStyles() {
    UI.AppHeader();
    UI.BottomNavigation();
  }
  function destroyCharts() {
    Object.values(chartInstances).forEach(ch => { try { ch.destroy(); } catch (_) {} });
    chartInstances = {};
  }
  function renderCurrentView() {
    destroyCharts();
    const container = document.getElementById('app-view');
    if (!container || !state) return;
    if (activeTab === 'home') container.innerHTML = renderHomeTab();
    else if (activeTab === 'accounts') container.innerHTML = renderAccountsTab();
    else if (activeTab === 'timeline') container.innerHTML = renderTimelineTab();
    else if (activeTab === 'planning') container.innerHTML = renderPlanningTab();
    else if (activeTab === 'assistant') container.innerHTML = renderRemindersTab();
    else if (activeTab === 'analytics') {
      container.innerHTML = renderAnalyticsTab();
      setTimeout(initAnalyticsCharts, 40);
    }
    else if (activeTab === 'settings') container.innerHTML = renderSettingsTab();
    updateReminderBadges();
    refreshIcons();
    animateValues();
  }

  // ==================== TAB 1: HOME DASHBOARD ====================
  function renderHomeTab() {
    const m = computeMetrics();
    const series = computeAnalyticsSeries(homeTrendRange);
    const reminders = getActiveReminders();
    const recentTxs = byProfile(state.transactions).slice().sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || ''))).slice(0, 5);
    const upcomingObs = byProfile(state.obligations).filter(o => !o.paidThisMonth).sort((a, b) => a.dueDay - b.dueDay);
    const upcomingCcs = byProfile(state.accounts).filter(a => a.type === 'CREDIT_CARD' && Number(a.balance) > 0);
    const displayAmt = (v) => hideBalance ? '₹•••••' : formatINR(v);
    const healthLabel = m.healthScore >= 85 ? 'Excellent' : m.healthScore >= 65 ? 'Good' : m.healthScore >= 45 ? 'Fair' : 'Needs Care';
    const emergencyMonths = (m.emergencySaved / Math.max(m.monthlyExpenses || 25000, 1)).toFixed(1);
    const nwBadgeText = series.nwDeltaPct !== null ? `${series.nwDeltaPct >= 0 ? '+' : ''}${series.nwDeltaPct}%` : `${Math.round(m.commitmentRatio)}% committed`;
    const trendBars = series.chartExpenseValues;
    const incBars = series.chartIncomeValues || [];
    const trendLabels = series.chartLabels;
    const maxBar = Math.max(1, ...trendBars, ...incBars);
    const firstName = (window.KoshAuth?.getSession()?.name || '').trim().split(/\s+/)[0];
    const hour = new Date().getHours();
    const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

    let spendingInsight = `Savings rate this month is ${m.healthBreakdown.savingsRate}%.`;
    if (series.expDeltaPct !== null && series.expDeltaPct < 0) {
      spendingInsight = `Spending is down ${Math.abs(series.expDeltaPct)}% vs last month (${formatINR(series.prevExpense)}).`;
    } else if (series.expDeltaPct !== null && series.expDeltaPct > 0) {
      spendingInsight = `Spending is up ${series.expDeltaPct}% vs last month (${formatINR(series.prevExpense)}).`;
    }

    return `
      <!-- GREETING & PROFILE CONTEXT -->
      <section class="flex flex-wrap items-center justify-between gap-2 animate-fade-up">
        <div>
          <h3 class="text-base sm:text-lg font-bold tracking-tight text-[#F1F5F9]">${greet}${firstName ? `, ${escapeHtml(firstName)}` : ''}</h3>
          <p class="text-xs text-[#94A3B8]">Your live wealth, cash flow, and upcoming commitments</p>
        </div>
        <button onclick="PFOS.setTab('analytics')" class="px-3 py-1.5 rounded-xl bg-card border border-slate-700/60 text-[11px] font-semibold text-emerald-400 hover:border-emerald-500/40 transition">
          View Insights →
        </button>
      </section>

      <!-- TOTAL AVAILABLE BALANCE HERO CARD -->
      <section class="kosh-hero-card p-5 sm:p-6 animate-fade-up">
        <div class="flex items-start justify-between gap-4">
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <p class="text-xs font-medium text-slate-300">Available Free Balance</p>
              <button onclick="PFOS.toggleBalancePrivacy()" class="p-1 rounded-lg text-[#94A3B8] hover:text-emerald-300 hover:bg-white/5 transition" title="${hideBalance ? 'Show balances' : 'Hide balances'}">
                <i data-lucide="${hideBalance ? 'eye-off' : 'eye'}" class="w-3.5 h-3.5"></i>
              </button>
            </div>
            <div class="text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums mt-1.5 ${m.trueFreeMoney >= 0 ? 'text-[#F1F5F9]' : 'text-rose-400'}"
                 data-animate-value="${m.trueFreeMoney}" data-animate-mode="inr" data-privacy-mask="1">${displayAmt(m.trueFreeMoney)}</div>
            <div class="flex flex-wrap items-center gap-2 mt-2.5">
              <span class="inline-flex items-center gap-1 text-[11px] font-semibold ${series.nwDeltaPct !== null && series.nwDeltaPct < 0 ? 'text-rose-300' : 'text-emerald-400'}">
                <i data-lucide="${series.nwDeltaPct !== null && series.nwDeltaPct < 0 ? 'trending-down' : 'trending-up'}" class="w-3.5 h-3.5"></i>
                ${series.nwDeltaPct !== null ? `${series.nwDeltaPct >= 0 ? '+' : ''}${series.nwDeltaPct}% from last month` : `${m.risk.label} · ${Math.round(m.commitmentRatio)}% committed`}
              </span>
              <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold border ${m.risk.badgeClass}">
                ${m.risk.label}
              </span>
            </div>
          </div>
          <div class="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
            <i data-lucide="wallet" class="w-6 h-6 text-emerald-400"></i>
          </div>
        </div>

        <div class="w-full h-1.5 bg-black/30 rounded-full overflow-hidden mt-4 mb-4">
          <div class="h-full ${m.risk.barClass} rounded-full transition-all duration-700 ease-out" style="width: 0%" data-bar-width="${Math.min(100, Math.max(2, m.commitmentRatio))}%"></div>
        </div>

        <div class="grid grid-cols-2 gap-2.5 text-[11px] tabular-nums">
          <div class="rounded-xl bg-black/25 border border-white/[0.06] px-3.5 py-2.5 flex items-center justify-between">
            <span class="text-[#94A3B8]">Total Assets</span>
            <span class="font-bold text-[#F1F5F9]">${displayAmt(m.totalAssets)}</span>
          </div>
          <div class="rounded-xl bg-black/25 border border-white/[0.06] px-3.5 py-2.5 flex items-center justify-between">
            <span class="text-[#94A3B8]">Commitments</span>
            <span class="font-bold text-rose-400">${hideBalance ? '₹•••••' : '-' + formatINR(m.totalObligations)}</span>
          </div>
        </div>
      </section>

      <!-- SUMMARY METRICS -->
      <section class="grid grid-cols-2 lg:grid-cols-4 gap-3 animate-fade-up stagger-1">
        ${UI.SummaryCard({
          label: 'Monthly Income',
          icon: 'arrow-down-left',
          iconTone: 'bg-emerald-500/15 text-emerald-400',
          valueHtml: `<div class="text-lg sm:text-xl font-bold text-emerald-400 tabular-nums" data-animate-value="${m.monthlyIncome}" data-animate-mode="inr" data-privacy-mask="1">${displayAmt(m.monthlyIncome)}</div>`,
          deltaHtml: `<p class="text-[11px] text-[#94A3B8] tabular-nums">${series.incDeltaPct !== null ? `${series.incDeltaPct >= 0 ? '↑ +' : '↓ '}${series.incDeltaPct}% vs last mo` : `Banks ${displayAmt(m.bankBalance)}`}</p>`
        })}
        ${UI.SummaryCard({
          label: 'Monthly Expenses',
          icon: 'arrow-up-right',
          iconTone: 'bg-rose-500/15 text-rose-400',
          valueHtml: `<div class="text-lg sm:text-xl font-bold text-rose-400 tabular-nums" data-animate-value="${m.monthlyExpenses}" data-animate-mode="inr" data-privacy-mask="1">${displayAmt(m.monthlyExpenses)}</div>`,
          deltaHtml: `<p class="text-[11px] text-[#94A3B8] tabular-nums">Today: <span class="text-rose-300 font-medium">${displayAmt(m.todaySpending)}</span></p>`
        })}
        ${UI.SummaryCard({
          label: 'Net Worth',
          icon: 'trending-up',
          iconTone: 'bg-teal-500/15 text-teal-300',
          onclick: "PFOS.setTab('analytics')",
          valueHtml: `<div class="flex items-center justify-between gap-2"><div class="text-lg sm:text-xl font-bold text-[#F1F5F9] tabular-nums" data-animate-value="${m.netWorth}" data-animate-mode="inr" data-privacy-mask="1">${displayAmt(m.netWorth)}</div>${renderSparklineSvg(series.chartNwValues, '#00D6A0')}</div>`,
          deltaHtml: `<p class="text-[11px] text-emerald-400 font-semibold">${escapeHtml(nwBadgeText)}</p>`
        })}
        ${UI.SummaryCard({
          label: 'Health & Reserve',
          icon: 'shield-check',
          iconTone: 'bg-emerald-500/15 text-emerald-400',
          onclick: 'PFOS.openHealthBreakdownModal()',
          valueHtml: `<div class="flex items-baseline gap-1 tabular-nums"><span class="text-lg sm:text-xl font-bold ${m.healthScore >= 75 ? 'text-emerald-400' : m.healthScore >= 50 ? 'text-amber-400' : 'text-rose-400'}" data-animate-value="${m.healthScore}" data-animate-mode="int">${m.healthScore}</span><span class="text-[11px] text-[#94A3B8]">/ 100 · ${healthLabel}</span></div>`,
          deltaHtml: `<p class="text-[11px] text-[#94A3B8] tabular-nums">Reserve: <span class="text-slate-200 font-medium">${emergencyMonths} mo</span></p>`
        })}
      </section>

      <!-- QUICK ACTIONS -->
      <section class="space-y-2.5 animate-fade-up stagger-2">
        ${UI.SectionHeader({
          title: 'Quick Actions',
          actionHtml: `<button onclick="PFOS.setTab('timeline')" class="text-xs text-emerald-400 hover:underline font-medium">All Activity →</button>`
        })}
        <div class="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
          <button onclick="PFOS.openTransactionModal('INCOME')" class="kosh-card hover:border-emerald-500/40 p-3 flex flex-col items-center gap-2 transition active:scale-95">
            <span class="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center"><i data-lucide="arrow-down" class="w-4 h-4"></i></span>
            <span class="text-[11px] font-medium text-[#F1F5F9]">Add Income</span>
          </button>
          <button onclick="PFOS.openTransactionModal('EXPENSE')" class="kosh-card hover:border-rose-500/40 p-3 flex flex-col items-center gap-2 transition active:scale-95">
            <span class="w-9 h-9 rounded-xl bg-rose-500/15 text-rose-400 flex items-center justify-center"><i data-lucide="arrow-up" class="w-4 h-4"></i></span>
            <span class="text-[11px] font-medium text-[#F1F5F9]">Add Expense</span>
          </button>
          <button onclick="PFOS.openTransactionModal('TRANSFER')" class="kosh-card hover:border-teal-500/40 p-3 flex flex-col items-center gap-2 transition active:scale-95">
            <span class="w-9 h-9 rounded-xl bg-teal-500/15 text-teal-300 flex items-center justify-center"><i data-lucide="arrow-left-right" class="w-4 h-4"></i></span>
            <span class="text-[11px] font-medium text-[#F1F5F9]">Transfer</span>
          </button>
          <button onclick="PFOS.openVoiceModal()" class="kosh-card hover:border-violet-500/40 p-3 flex flex-col items-center gap-2 transition active:scale-95">
            <span class="w-9 h-9 rounded-xl bg-violet-500/15 text-violet-400 flex items-center justify-center"><i data-lucide="mic" class="w-4 h-4"></i></span>
            <span class="text-[11px] font-medium text-[#F1F5F9]">Voice Entry</span>
          </button>
          <button onclick="PFOS.openSmsModal()" class="col-span-2 sm:col-span-1 kosh-card hover:border-amber-500/40 p-3 flex flex-col items-center gap-2 transition active:scale-95">
            <span class="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center"><i data-lucide="message-square-text" class="w-4 h-4"></i></span>
            <span class="text-[11px] font-medium text-[#F1F5F9]">Parse SMS</span>
          </button>
        </div>
      </section>

      <!-- FINANCIAL INSIGHTS & SPENDING ALERTS -->
      <section class="space-y-2 animate-fade-up stagger-2">
        <div class="kosh-insight-card p-3.5 flex items-center justify-between gap-3">
          <div class="flex items-center gap-3 min-w-0">
            <span class="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-300 flex items-center justify-center shrink-0"><i data-lucide="sparkles" class="w-4 h-4"></i></span>
            <div class="min-w-0">
              <p class="text-[10px] font-semibold uppercase tracking-wider text-emerald-300">Financial Insight</p>
              <p class="text-xs text-[#F1F5F9] mt-0.5">${escapeHtml(spendingInsight)}</p>
            </div>
          </div>
          <button onclick="PFOS.setTab('analytics')" class="px-3 py-1.5 rounded-xl bg-card border border-slate-700/60 text-[11px] font-semibold text-emerald-300 shrink-0 hover:border-emerald-500/40 transition">Details</button>
        </div>
        ${reminders.map(r => `
          <div class="kosh-card ${r.severity === 'danger' ? 'border-rose-500/40' : r.severity === 'warning' ? 'border-amber-500/35' : ''} p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span class="text-[10px] font-semibold uppercase tracking-wider ${r.severity === 'danger' ? 'text-rose-400' : r.severity === 'warning' ? 'text-amber-300' : 'text-emerald-400'}">${escapeHtml(r.tag)}</span>
              <p class="text-xs font-semibold text-[#F1F5F9] mt-0.5">${escapeHtml(r.title)}</p>
              <p class="text-[11px] text-[#94A3B8] mt-0.5">${escapeHtml(r.body)}</p>
            </div>
            <div class="flex flex-wrap gap-1.5 shrink-0">
              ${r.actions.map(act => `<button onclick="${act.onclick}" class="px-3 py-1.5 rounded-xl bg-obsidian/70 hover:bg-emerald-500/15 border border-slate-700/60 text-[11px] font-medium text-slate-200 transition">${escapeHtml(act.label)}</button>`).join('')}
            </div>
          </div>
        `).join('')}
      </section>

      <!-- CASH FLOW CHART -->
      ${UI.ChartCard({
        title: 'Cash Flow Trend',
        subtitle: 'Monthly income vs. spending overview',
        extraClass: 'animate-fade-up stagger-3',
        rightHtml: `
          <div class="flex items-center gap-3">
            <div class="hidden sm:flex items-center gap-3 text-[10px] text-[#94A3B8]">
              <span class="flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-emerald-500"></span>Income</span>
              <span class="flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-rose-400"></span>Expense</span>
            </div>
            <div class="flex gap-1 bg-obsidian/70 p-1 rounded-xl border border-slate-800">
              ${['1M', '3M', '6M', '1Y'].map(r => `<button onclick="PFOS.setHomeTrendRange('${r}')" class="px-2.5 py-1 rounded-lg text-[10px] font-semibold transition ${homeTrendRange === r ? 'bg-emerald-500 text-slate-950' : 'text-[#94A3B8] hover:text-[#F1F5F9]'}">${r}</button>`).join('')}
            </div>
          </div>
        `,
        bodyHtml: `
          <div class="grid gap-2.5 items-end h-36 pt-5" style="grid-template-columns: repeat(${Math.max(1, trendBars.length)}, minmax(0, 1fr));">
            ${trendBars.map((expVal, idx) => {
              const incVal = incBars[idx] || 0;
              const isLast = idx === trendBars.length - 1;
              const incH = incVal > 0 ? Math.max(12, Math.round((incVal / maxBar) * 100)) : 6;
              const expH = expVal > 0 ? Math.max(12, Math.round((expVal / maxBar) * 100)) : 6;
              return `
                <div class="flex flex-col items-center justify-end h-full gap-1.5">
                  <span class="text-[9px] font-semibold tabular-nums ${isLast ? 'px-1.5 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-300' : 'text-[#94A3B8]'}">${expVal > 0 ? formatCompactINR(expVal) : '₹0'}</span>
                  <div class="w-full flex items-end justify-center gap-1 flex-1 min-h-0">
                    <div class="w-2.5 sm:w-3 rounded-t-md bg-emerald-500/75 transition-all duration-500" style="height:${incH}%" title="Income: ${formatINR(incVal)}"></div>
                    <div class="w-2.5 sm:w-3 rounded-t-md ${isLast ? 'bg-rose-400' : 'bg-rose-500/65'} transition-all duration-500" style="height:${expH}%" title="Expense: ${formatINR(expVal)}"></div>
                  </div>
                  <span class="text-[10px] ${isLast ? 'text-emerald-400 font-semibold' : 'text-[#94A3B8]'}">${escapeHtml(trendLabels[idx] || '')}</span>
                </div>
              `;
            }).join('')}
          </div>
        `
      })}

      <!-- RECENT ACTIVITY + UPCOMING DUES -->
      <section class="grid grid-cols-1 lg:grid-cols-2 gap-4 animate-fade-up stagger-4">
        <div class="kosh-card p-4 sm:p-5 space-y-3">
          ${UI.SectionHeader({
            title: 'Recent Transactions',
            actionHtml: `<button onclick="PFOS.setTab('timeline')" class="text-xs text-emerald-400 hover:underline font-medium">View all →</button>`
          })}
          <div class="space-y-2">
            ${recentTxs.length ? recentTxs.map(t => UI.TransactionItem({ tx: t, allowActions: true })).join('') : UI.EmptyState({ icon: 'arrow-left-right', title: 'No transactions yet', description: 'Record your first income or expense to track cash flow.', ctaLabel: 'Add Transaction', ctaOnclick: "PFOS.openTransactionModal('EXPENSE')" })}
          </div>
        </div>

        <div class="kosh-card p-4 sm:p-5 space-y-3">
          ${UI.SectionHeader({
            title: 'Upcoming Dues',
            actionHtml: `<button onclick="PFOS.setTab('planning')" class="text-xs text-emerald-400 hover:underline font-medium">Manage →</button>`
          })}
          <div class="space-y-2">
            ${(upcomingObs.length || upcomingCcs.length) ? `
              ${upcomingCcs.slice(0, 2).map(cc => {
                const diff = daysUntilDayOfMonth(Number(cc.dueDay) || 5);
                const dueLabel = diff < 0 ? `${Math.abs(diff)}d overdue` : diff === 0 ? 'Due today' : `Due in ${diff} days`;
                return `
                  <div class="flex items-center justify-between p-3 rounded-xl bg-obsidian/70 border border-slate-800/90">
                    <div class="flex items-center gap-3 min-w-0">
                      <span class="w-9 h-9 rounded-xl bg-rose-500/15 text-rose-400 flex items-center justify-center shrink-0"><i data-lucide="credit-card" class="w-4 h-4"></i></span>
                      <div class="min-w-0">
                        <p class="text-xs font-semibold text-[#F1F5F9] truncate">${escapeHtml(cc.name)}</p>
                        <p class="text-[11px] text-rose-400">${dueLabel}</p>
                      </div>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                      <span class="text-xs font-bold text-[#F1F5F9] tabular-nums">${displayAmt(cc.balance)}</span>
                      <button onclick="PFOS.openTransactionModal('TRANSFER', '${cc.id}')" class="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 text-[11px] font-semibold">Pay</button>
                    </div>
                  </div>
                `;
              }).join('')}
              ${upcomingObs.slice(0, 4).map(ob => `
                <div class="flex items-center justify-between p-3 rounded-xl bg-obsidian/70 border border-slate-800/90">
                  <div class="flex items-center gap-3 min-w-0">
                    <span class="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0"><i data-lucide="calendar-clock" class="w-4 h-4"></i></span>
                    <div class="min-w-0">
                      <p class="text-xs font-semibold text-[#F1F5F9] truncate">${escapeHtml(ob.title)}</p>
                      <p class="text-[11px] text-[#94A3B8]">${ob.kind} · Due day ${ob.dueDay}${ob.remainingMonths ? ` · ${ob.remainingMonths}m left` : ''}</p>
                    </div>
                  </div>
                  <div class="flex items-center gap-1.5 shrink-0">
                    <span class="text-xs font-semibold text-rose-400 tabular-nums mr-1">${displayAmt(ob.amount)}</span>
                    <button onclick="PFOS.openEditObligationModal('${ob.id}')" class="p-1.5 rounded-lg text-[#94A3B8] hover:text-sky-400" title="Edit"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
                    <button onclick="PFOS.payObligation('${ob.id}')" class="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 text-[11px] font-semibold">Pay</button>
                  </div>
                </div>
              `).join('')}
            ` : UI.EmptyState({ icon: 'check-circle-2', title: 'All caught up', description: 'No pending bills, card dues, or EMIs this month.' })}
          </div>
        </div>
      </section>
    `;
  }

  // ==================== TAB 2: ACCOUNTS & CARDS ====================
  function renderAccountsTab() {
    const accounts = byProfile(state.accounts);
    const m = computeMetrics();
    const groups = [
      { key: 'BANK', title: 'Bank Accounts', icon: 'landmark', accent: 'text-emerald-400' },
      { key: 'CASH', title: 'Cash', icon: 'banknote', accent: 'text-amber-400' },
      { key: 'WALLET', title: 'Digital Wallets', icon: 'smartphone', accent: 'text-teal-300' },
      { key: 'CREDIT_CARD', title: 'Credit Cards', icon: 'credit-card', accent: 'text-rose-400' },
      { key: 'DEBIT_CARD', title: 'Debit Cards', icon: 'id-card', accent: 'text-slate-300' }
    ];
    return `
      <section class="animate-fade-up">
        ${UI.SectionHeader({
          title: 'Accounts & Cards',
          subtitle: 'Tap any account to view full details & transaction history',
          actionHtml: UI.PrimaryButton({ label: 'Add Account', icon: 'plus', onclick: 'PFOS.openAddAccountModal()' })
        })}
      </section>

      <section class="grid grid-cols-2 sm:grid-cols-3 gap-3 animate-fade-up">
        ${UI.SummaryCard({
          label: 'Liquid Balance',
          icon: 'landmark',
          iconTone: 'bg-emerald-500/15 text-emerald-400',
          valueHtml: `<p class="text-lg font-bold text-[#F1F5F9] tabular-nums">${formatINR(m.liquidAssets)}</p>`
        })}
        ${UI.SummaryCard({
          label: 'Credit Card Dues',
          icon: 'credit-card',
          iconTone: 'bg-rose-500/15 text-rose-400',
          valueHtml: `<p class="text-lg font-bold text-rose-400 tabular-nums">${formatINR(m.creditCardDues)}</p>`,
          deltaHtml: `<p class="text-[10px] text-[#94A3B8]">${Math.round(m.creditUtilization)}% limit utilized</p>`
        })}
        <div class="col-span-2 sm:col-span-1">
          ${UI.SummaryCard({
            label: 'Active Accounts',
            icon: 'layers',
            iconTone: 'bg-teal-500/15 text-teal-300',
            valueHtml: `<p class="text-lg font-bold text-[#F1F5F9] tabular-nums">${accounts.length}</p>`,
            deltaHtml: `<p class="text-[10px] text-[#94A3B8]">Across ${state.activeProfile === 'ALL' ? 'all profiles' : state.activeProfile}</p>`
          })}
        </div>
      </section>

      ${accounts.length ? `
        <div class="space-y-6 animate-fade-up stagger-1">
          ${groups.map(g => {
            const items = accounts.filter(a => a.type === g.key);
            if (!items.length) return '';
            return `
              <section>
                <h4 class="text-xs uppercase tracking-wider font-semibold text-[#94A3B8] mb-3 flex items-center gap-2"><i data-lucide="${g.icon}" class="w-4 h-4 ${g.accent}"></i> ${g.title} (${items.length})</h4>
                <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  ${items.map(acc => UI.AccountCard({ acc })).join('')}
                </div>
              </section>
            `;
          }).join('')}
        </div>
      ` : UI.EmptyState({ icon: 'wallet', title: 'No accounts added', description: 'Add your bank accounts, wallets, cash, or credit cards to start tracking.', ctaLabel: 'Add Account', ctaOnclick: 'PFOS.openAddAccountModal()' })}
    `;
  }

  function renderStandardAccountItem(acc) {
    const hasAutoInterest = acc.type === 'BANK' && Number(acc.interestRate) > 0 && acc.interestFreq && acc.interestFreq !== 'NONE';
    const est = hasAutoInterest ? estimateCompoundInterest(acc.balance, acc.interestRate, acc.interestFreq) : null;
    const typeIcon = acc.type === 'BANK' ? 'landmark' : acc.type === 'CASH' ? 'banknote' : acc.type === 'WALLET' ? 'smartphone' : 'id-card';
    const typeTone = acc.type === 'BANK' ? 'bg-emerald-500/15 text-emerald-400' : acc.type === 'CASH' ? 'bg-amber-500/15 text-amber-400' : acc.type === 'WALLET' ? 'bg-teal-500/15 text-teal-300' : 'bg-slate-700/60 text-slate-300';
    return `
      <div class="kosh-card p-4 flex flex-col justify-between gap-3 hover:border-emerald-500/30 transition">
        <div class="flex items-start justify-between gap-2 cursor-pointer" onclick="PFOS.openAccountDetailsModal('${acc.id}')">
          <div class="flex items-center gap-2.5 min-w-0">
            <span class="w-9 h-9 rounded-xl ${typeTone} flex items-center justify-center shrink-0"><i data-lucide="${typeIcon}" class="w-4 h-4"></i></span>
            <div class="min-w-0">
              <p class="text-sm font-semibold text-[#F1F5F9] truncate">${escapeHtml(acc.name)}</p>
              <p class="text-[11px] text-[#94A3B8] truncate">${escapeHtml(acc.bankName || acc.type)}${acc.masked ? ` · •••• ${escapeHtml(acc.masked)}` : ''}</p>
            </div>
          </div>
          <div class="flex flex-col items-end gap-1 shrink-0">
            <span class="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-[#94A3B8] font-medium">${acc.profile}</span>
            ${hasAutoInterest ? `<span class="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 font-semibold">${acc.interestRate}% · ${getInterestPeriodLabel(acc.interestFreq)}</span>` : ''}
          </div>
        </div>
        <div class="flex items-end justify-between pt-2 border-t border-slate-800/70">
          <div class="cursor-pointer" onclick="PFOS.openAccountDetailsModal('${acc.id}')">
            ${acc.type === 'DEBIT_CARD'
              ? `<p class="text-xs text-slate-300">Linked: ${escapeHtml(acc.linkedBank || 'Bank')}</p><p class="text-[11px] text-[#94A3B8]">Exp: ${escapeHtml(acc.expiry || 'N/A')}</p>`
              : `<p class="text-[10px] text-[#94A3B8] uppercase tracking-wider">Balance</p><p class="text-xl font-bold text-emerald-400 tabular-nums">${formatINR(acc.balance)}</p>${hasAutoInterest ? `<p class="text-[10px] text-emerald-400/80 mt-0.5 tabular-nums">~${formatINR(acc.interestFreq === 'DAILY' ? est.daily : acc.interestFreq === 'MONTHLY' ? est.monthly : est.annual, true)} / ${acc.interestFreq === 'DAILY' ? 'day' : acc.interestFreq === 'MONTHLY' ? 'mo' : 'yr'}</p>` : ''}`
            }
          </div>
          <div class="flex items-center gap-1">
            <button onclick="PFOS.openAccountDetailsModal('${acc.id}')" class="px-2.5 py-1.5 rounded-lg bg-obsidian/70 border border-slate-700/60 text-[11px] font-medium text-slate-200 hover:border-emerald-500/40 transition">Details</button>
            <button onclick="PFOS.openEditAccountModal('${acc.id}')" class="p-2 rounded-lg text-[#94A3B8] hover:text-sky-400 hover:bg-sky-500/10 transition" title="Edit"><i data-lucide="pencil" class="w-4 h-4"></i></button>
            <button onclick="PFOS.deleteAccount('${acc.id}')" class="p-2 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition" title="Delete"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
          </div>
        </div>
      </div>
    `;
  }

  function renderCreditCardItem(cc) {
    const limit = Number(cc.creditLimit) || 1, out = Number(cc.balance) || 0;
    const util = Math.min(100, Math.round((out / limit) * 100));
    let levelColor = 'bg-emerald-500', badge = { text: `${util}% used`, cls: 'bg-emerald-500/15 text-emerald-400' };
    if (util >= 75) { levelColor = 'bg-rose-500'; badge = { text: `${util}% used`, cls: 'bg-rose-500/15 text-rose-400' }; }
    else if (util >= 40) { levelColor = 'bg-amber-500'; badge = { text: `${util}% used`, cls: 'bg-amber-500/15 text-amber-400' }; }

    return `
      <div class="kosh-card p-4 flex flex-col justify-between gap-3 hover:border-emerald-500/30 transition">
        <div class="flex items-start justify-between cursor-pointer" onclick="PFOS.openAccountDetailsModal('${cc.id}')">
          <div class="flex items-center gap-2.5 min-w-0">
            <span class="w-9 h-9 rounded-xl bg-rose-500/15 text-rose-400 flex items-center justify-center shrink-0"><i data-lucide="credit-card" class="w-4 h-4"></i></span>
            <div class="min-w-0">
              <p class="text-sm font-semibold text-[#F1F5F9] truncate">${escapeHtml(cc.name)}</p>
              <p class="text-[11px] text-[#94A3B8] truncate">${escapeHtml(cc.bankName)} · •••• ${escapeHtml(cc.masked || '0000')}</p>
            </div>
          </div>
          <span class="text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${badge.cls}">${badge.text}</span>
        </div>
        <div>
          <div class="flex justify-between text-xs mb-1.5 tabular-nums"><span class="text-[#94A3B8]">Outstanding</span><span class="font-semibold text-rose-400">${formatINR(out)} <span class="text-slate-500 font-normal">/ ${formatINR(limit)}</span></span></div>
          <div class="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden"><div class="h-full ${levelColor} rounded-full transition-all duration-700 ease-out" style="width:0%" data-bar-width="${util}%"></div></div>
        </div>
        <div class="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800/80 text-[11px]">
          <div><span class="text-[#94A3B8] block">Statement</span><span class="font-medium text-[#F1F5F9]">Day ${cc.statementDay || 15}</span></div>
          <div><span class="text-[#94A3B8] block">Due Date</span><span class="font-medium text-amber-400">Day ${cc.dueDay || 5}</span></div>
          <div><span class="text-[#94A3B8] block">Reminder</span><span class="font-medium text-teal-300">${({ DUE: 'Due Date', STATEMENT: 'Stmt Date', BOTH: 'Due & Stmt', NONE: 'Off' })[cc.ccReminderType || 'DUE']}</span></div>
        </div>
        <div class="flex items-center justify-between gap-1.5 pt-1">
          <button onclick="PFOS.openTransactionModal('TRANSFER', '${cc.id}')" class="flex-1 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 text-xs font-semibold transition">Pay Bill</button>
          <button onclick="PFOS.openAccountDetailsModal('${cc.id}')" class="px-2.5 py-2 rounded-xl bg-obsidian/70 border border-slate-700/60 text-slate-200 text-[11px] font-medium hover:border-emerald-500/40 transition">Details</button>
          <button onclick="PFOS.openEditAccountModal('${cc.id}')" class="p-2 rounded-lg text-[#94A3B8] hover:text-sky-400 hover:bg-sky-500/10 transition" title="Edit"><i data-lucide="pencil" class="w-4 h-4"></i></button>
          <button onclick="PFOS.deleteAccount('${cc.id}')" class="p-2 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition" title="Delete"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
        </div>
      </div>
    `;
  }

  function openAccountDetailsModal(accId) {
    const acc = state.accounts.find(a => a.id === accId);
    if (!acc) return;
    const accTxs = state.transactions
      .filter(t => t.accountId === accId || t.toAccountId === accId)
      .sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || '')));
    const totalIn = accTxs.filter(t => (t.type === 'INCOME' && t.accountId === accId) || (t.type === 'TRANSFER' && t.toAccountId === accId)).reduce((s, t) => s + Number(t.amount || 0), 0);
    const totalOut = accTxs.filter(t => (t.type === 'EXPENSE' && t.accountId === accId) || (t.type === 'TRANSFER' && t.accountId === accId)).reduce((s, t) => s + Number(t.amount || 0), 0);
    const isCC = acc.type === 'CREDIT_CARD';
    const linkedSavings = (state.investments || []).find(i => i.linkedAccountId === acc.id);

    openModal(`
      <div class="flex items-start justify-between gap-2 mb-4">
        <div>
          <span class="text-[10px] font-semibold uppercase tracking-wider text-emerald-400">${escapeHtml(acc.type.replace('_', ' '))} · ${escapeHtml(acc.profile)}</span>
          <h3 class="text-base font-bold text-[#F1F5F9] mt-0.5">${escapeHtml(acc.name)}</h3>
          <p class="text-xs text-[#94A3B8]">${escapeHtml(acc.bankName || 'Account')}${acc.masked ? ` · •••• ${escapeHtml(acc.masked)}` : ''}</p>
        </div>
        <button onclick="PFOS.closeModal()" class="p-1.5 text-[#94A3B8] hover:text-[#F1F5F9]"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>

      <div class="grid grid-cols-3 gap-2 mb-4 tabular-nums">
        <div class="p-3 rounded-xl bg-obsidian/80 border border-slate-800">
          <span class="text-[10px] text-[#94A3B8] block">${isCC ? 'Outstanding' : 'Balance'}</span>
          <span class="text-sm font-bold ${isCC ? 'text-rose-400' : 'text-emerald-400'}">${formatINR(acc.balance)}</span>
        </div>
        <div class="p-3 rounded-xl bg-obsidian/80 border border-slate-800">
          <span class="text-[10px] text-[#94A3B8] block">Total Inflow</span>
          <span class="text-sm font-bold text-emerald-400">+${formatINR(totalIn)}</span>
        </div>
        <div class="p-3 rounded-xl bg-obsidian/80 border border-slate-800">
          <span class="text-[10px] text-[#94A3B8] block">Total Outflow</span>
          <span class="text-sm font-bold text-rose-400">-${formatINR(totalOut)}</span>
        </div>
      </div>

      ${linkedSavings ? `
        <div class="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 mb-4 text-xs flex items-center justify-between">
          <span class="text-emerald-300 font-medium">${linkedSavings.interestRate}% p.a. (${getInterestPeriodLabel(linkedSavings.compoundingFreq)})</span>
          <span class="text-[#94A3B8] tabular-nums">Next: ${escapeHtml(linkedSavings.nextCreditDate || 'Scheduled')}</span>
        </div>
      ` : ''}

      <div class="flex flex-wrap gap-2 mb-4">
        ${isCC
          ? UI.PrimaryButton({ label: 'Pay Card Bill', icon: 'credit-card', onclick: `PFOS.openTransactionModal('TRANSFER', '${acc.id}')`, extraClass: 'flex-1' })
          : UI.PrimaryButton({ label: 'Add Income', icon: 'arrow-down', onclick: `PFOS.openTransactionModal('INCOME', '${acc.id}')`, extraClass: 'flex-1' })
        }
        ${UI.SecondaryButton({ label: 'Add Expense', icon: 'arrow-up', onclick: `PFOS.openTransactionModal('EXPENSE', '${acc.id}')`, extraClass: 'flex-1' })}
        ${UI.SecondaryButton({ label: 'Edit', icon: 'pencil', onclick: `PFOS.openEditAccountModal('${acc.id}')` })}
      </div>

      <div class="space-y-2">
        <p class="text-xs font-semibold text-[#94A3B8]">Account Transactions (${accTxs.length})</p>
        <div class="space-y-2 max-h-[42vh] overflow-y-auto pr-0.5">
          ${accTxs.length ? accTxs.slice(0, 25).map(t => UI.TransactionItem({ tx: t, allowActions: true })).join('') : UI.EmptyState({ icon: 'arrow-left-right', title: 'No transactions on this account', description: 'Add an income, expense, or transfer using this account.' })}
        </div>
      </div>
    `);
  }

  // ==================== TAB 3: TRANSACTIONS ====================
  function renderTimelineTab() {
    const accounts = byProfile(state.accounts);
    const allProfileTxs = byProfile(state.transactions);
    const catSet = new Set();
    allProfileTxs.forEach(t => { if (t.category) catSet.add(t.category); });
    const categoryChips = [{ id: 'ALL', label: 'All Categories' }, ...Array.from(catSet).sort().map(c => ({ id: c, label: c }))];

    let txs = allProfileTxs.slice();
    if (timelineFilter.type !== 'ALL') txs = txs.filter(t => t.type === timelineFilter.type);
    if (timelineFilter.accountId !== 'ALL') txs = txs.filter(t => t.accountId === timelineFilter.accountId || t.toAccountId === timelineFilter.accountId);
    if (timelineFilter.category && timelineFilter.category !== 'ALL') {
      txs = txs.filter(t => (t.category || '').toLowerCase() === timelineFilter.category.toLowerCase());
    }
    if (timelineFilter.search.trim()) {
      const q = timelineFilter.search.toLowerCase();
      txs = txs.filter(t => (t.merchant || '').toLowerCase().includes(q) || (t.category || '').toLowerCase().includes(q) || (t.notes || '').toLowerCase().includes(q) || (t.method || '').toLowerCase().includes(q));
    }

    const sortMode = timelineFilter.sort || 'DATE_DESC';
    if (sortMode === 'DATE_ASC') txs.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
    else if (sortMode === 'AMT_DESC') txs.sort((a, b) => Number(b.amount || 0) - Number(a.amount || 0));
    else if (sortMode === 'AMT_ASC') txs.sort((a, b) => Number(a.amount || 0) - Number(b.amount || 0));
    else txs.sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || '')));

    const isAmountSort = sortMode === 'AMT_DESC' || sortMode === 'AMT_ASC';
    const grouped = {};
    txs.forEach(t => {
      const key = isAmountSort ? 'Sorted Results' : (t.date || 'Unknown');
      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(t);
    });
    const dates = isAmountSort
      ? (txs.length ? ['Sorted Results'] : [])
      : Object.keys(grouped).sort((a, b) => sortMode === 'DATE_ASC' ? a.localeCompare(b) : b.localeCompare(a));

    return `
      <section class="space-y-3 animate-fade-up">
        ${UI.SectionHeader({
          title: 'Transactions',
          subtitle: `${txs.length} matching entr${txs.length === 1 ? 'y' : 'ies'}`,
          actionHtml: UI.PrimaryButton({ label: 'Add Transaction', icon: 'plus', onclick: "PFOS.openTransactionModal('EXPENSE')" })
        })}

        <div class="flex flex-col sm:flex-row gap-2.5">
          <div class="relative flex-1">
            <i data-lucide="search" class="w-4 h-4 text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2"></i>
            <input type="text" value="${escapeHtml(timelineFilter.search)}" oninput="PFOS.setTimelineSearch(this.value)" placeholder="Search merchant, category, notes..." class="w-full h-10 bg-card border border-slate-700/60 rounded-xl pl-10 pr-4 text-xs text-[#F1F5F9] placeholder-[#94A3B8] focus:outline-none focus:border-emerald-500" />
          </div>
          <div class="flex gap-2">
            <select onchange="PFOS.setTimelineAccount(this.value)" class="h-10 bg-card border border-slate-700/60 rounded-xl px-3 text-xs text-slate-200 focus:outline-none focus:border-emerald-500">
              <option value="ALL">All Accounts</option>
              ${accounts.map(a => `<option value="${a.id}" ${timelineFilter.accountId === a.id ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join('')}
            </select>
            <select onchange="PFOS.setTimelineSort(this.value)" class="h-10 bg-card border border-slate-700/60 rounded-xl px-3 text-xs text-slate-200 focus:outline-none focus:border-emerald-500">
              <option value="DATE_DESC" ${sortMode === 'DATE_DESC' ? 'selected' : ''}>Newest First</option>
              <option value="DATE_ASC" ${sortMode === 'DATE_ASC' ? 'selected' : ''}>Oldest First</option>
              <option value="AMT_DESC" ${sortMode === 'AMT_DESC' ? 'selected' : ''}>Highest Amount</option>
              <option value="AMT_ASC" ${sortMode === 'AMT_ASC' ? 'selected' : ''}>Lowest Amount</option>
            </select>
          </div>
        </div>

        ${UI.FilterChips({
          items: [
            { id: 'ALL', label: 'All Types' },
            { id: 'EXPENSE', label: 'Expenses' },
            { id: 'INCOME', label: 'Income' },
            { id: 'TRANSFER', label: 'Transfers' }
          ],
          activeId: timelineFilter.type,
          onSelectFn: 'PFOS.setTimelineType',
          scrollable: true,
          compact: true
        })}

        ${categoryChips.length > 1 ? UI.FilterChips({
          items: categoryChips,
          activeId: timelineFilter.category || 'ALL',
          onSelectFn: 'PFOS.setTimelineCategory',
          scrollable: true,
          compact: true
        }) : ''}
      </section>

      <section class="space-y-4 animate-fade-up stagger-1">
        ${dates.length ? dates.map(dt => {
          const list = grouped[dt];
          const daySpent = list.filter(x => x.type === 'EXPENSE').reduce((s, x) => s + Number(x.amount), 0);
          const dayIn = list.filter(x => x.type === 'INCOME').reduce((s, x) => s + Number(x.amount), 0);
          const label = dt === todayISO() ? `Today · ${dt}` : dt === daysAgoISO(1) ? `Yesterday · ${dt}` : dt;
          return `
            <div class="kosh-card p-4 space-y-2.5">
              <div class="flex items-center justify-between pb-2 border-b border-slate-800/80">
                <h4 class="text-xs font-semibold text-slate-300">${escapeHtml(label)}</h4>
                <div class="flex items-center gap-3 text-[11px] tabular-nums">
                  ${dayIn > 0 ? `<span class="text-emerald-400 font-semibold">+${formatINR(dayIn)}</span>` : ''}
                  ${daySpent > 0 ? `<span class="text-rose-400 font-semibold">-${formatINR(daySpent)}</span>` : ''}
                </div>
              </div>
              <div class="space-y-2">${list.map(t => UI.TransactionItem({ tx: t, allowActions: true })).join('')}</div>
            </div>
          `;
        }).join('') : UI.EmptyState({
          icon: 'receipt',
          title: 'No matching transactions',
          description: 'Try clearing your filters or record a new transaction.',
          ctaLabel: 'Add Transaction',
          ctaOnclick: "PFOS.openTransactionModal('EXPENSE')"
        })}
      </section>
    `;
  }

  function renderTxRow(t, allowActions) {
    const acc = state.accounts.find(a => a.id === t.accountId);
    const toAcc = t.toAccountId ? state.accounts.find(a => a.id === t.toAccountId) : null;
    const isInc = t.type === 'INCOME', isTr = t.type === 'TRANSFER';
    const icon = getCategoryIcon(t.category, t.type);
    const iconBg = isInc ? 'bg-emerald-500/15 text-emerald-400' : isTr ? 'bg-teal-500/15 text-teal-300' : 'bg-rose-500/15 text-rose-400';
    const amtColor = isInc ? 'text-emerald-400' : isTr ? 'text-teal-300' : 'text-rose-400';
    const sign = isInc ? '+' : isTr ? '⇄ ' : '-';

    return `
      <div class="flex items-center justify-between gap-3 p-3 rounded-xl bg-obsidian/70 border border-slate-800/90 hover:border-slate-700 transition">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-9 h-9 rounded-xl ${iconBg} flex items-center justify-center shrink-0"><i data-lucide="${icon}" class="w-4 h-4"></i></div>
          <div class="min-w-0">
            <p class="text-xs font-semibold text-[#F1F5F9] truncate">${escapeHtml(t.merchant || t.category)}</p>
            <p class="text-[11px] text-[#94A3B8] truncate">${escapeHtml(t.category || t.type)} · ${escapeHtml(acc ? acc.name : 'Account')}${toAcc ? ` → ${escapeHtml(toAcc.name)}` : ''} · ${escapeHtml(t.date || '')}</p>
          </div>
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <span class="text-sm font-semibold tabular-nums ${amtColor} mr-1">${sign}${formatINR(t.amount)}</span>
          ${allowActions ? `
            <button onclick="PFOS.openEditTransactionModal('${t.id}')" class="p-1.5 rounded-lg text-[#94A3B8] hover:text-sky-400 hover:bg-sky-500/10 transition" title="Edit"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
            <button onclick="PFOS.deleteTransaction('${t.id}')" class="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition" title="Delete"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
          ` : ''}
        </div>
      </div>
    `;
  }

  // ==================== TAB 4: FINANCIAL PLANNING ====================
  function renderPlanningTab() {
    const subTabs = [
      { id: 'loans', label: 'Loans & EMIs', icon: 'landmark', span: 'col-span-2 sm:col-span-1' },
      { id: 'recurring', label: 'Recurring', icon: 'repeat', span: 'col-span-2 sm:col-span-1' },
      { id: 'bills', label: 'Bills & Calendar', icon: 'calendar-days', span: 'col-span-2 sm:col-span-1' },
      { id: 'budgets', label: 'Budgets & Goals', icon: 'target', span: 'col-span-3 sm:col-span-1' },
      { id: 'investments', label: 'Savings & Invest', icon: 'trending-up', span: 'col-span-3 sm:col-span-1' }
    ];
    let body = '';
    if (planningSubTab === 'recurring') body = renderRecurringSubTab();
    else if (planningSubTab === 'loans') body = renderLoansEmisSubTab();
    else if (planningSubTab === 'bills') body = renderBillsCalendarSubTab();
    else if (planningSubTab === 'budgets') body = renderBudgetsGoalsSubTab();
    else if (planningSubTab === 'investments') body = renderInvestmentsSubTab();

    return `
      <div class="grid grid-cols-6 sm:grid-cols-5 gap-1.5 sm:gap-2 animate-fade-up">
        ${subTabs.map(s => `
          <button onclick="PFOS.setPlanningSubTab('${s.id}')"
            class="${s.span} px-2.5 py-2.5 rounded-xl text-[11px] sm:text-xs font-semibold border transition flex items-center justify-center gap-1.5 text-center leading-tight ${planningSubTab === s.id ? 'bg-emerald-500 text-slate-950 border-emerald-500 shadow-sm shadow-emerald-500/20' : 'bg-card border-slate-700/50 text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-slate-800/80'}">
            <i data-lucide="${s.icon}" class="w-3.5 h-3.5 shrink-0"></i>
            <span class="truncate">${s.label}</span>
          </button>
        `).join('')}
      </div>
      <div class="animate-fade-up stagger-1">${body}</div>
    `;
  }

  function renderLoansEmisSubTab() {
    const loans = byProfile(state.loans), emis = byProfile(state.obligations).filter(o => o.kind === 'EMI');
    const recurring = byProfile(state.recurringRules || []).filter(r => r.active).slice(0, 4);
    const totalBorrowed = loans.filter(l => l.direction === 'BORROWED').reduce((s, l) => s + Number(l.outstanding || 0), 0);
    const totalLent = loans.filter(l => l.direction === 'LENT').reduce((s, l) => s + Number(l.outstanding || 0), 0);

    return `
      <div class="space-y-4">
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
          ${UI.SummaryCard({ label: 'Money Lent', icon: 'hand-coins', iconTone: 'bg-emerald-500/15 text-emerald-400', valueHtml: `<p class="text-base sm:text-lg font-bold text-emerald-400 tabular-nums">${formatINR(totalLent)}</p>` })}
          ${UI.SummaryCard({ label: 'Money Borrowed', icon: 'landmark', iconTone: 'bg-rose-500/15 text-rose-400', valueHtml: `<p class="text-base sm:text-lg font-bold text-rose-400 tabular-nums">${formatINR(totalBorrowed)}</p>` })}
          <div class="col-span-2 sm:col-span-1">
            ${UI.SummaryCard({ label: 'Monthly EMIs', icon: 'calendar-clock', iconTone: 'bg-amber-500/15 text-amber-400', valueHtml: `<p class="text-base sm:text-lg font-bold text-[#F1F5F9] tabular-nums">${formatINR(emis.reduce((s, e) => s + Number(e.amount || 0), 0))}</p>` })}
          </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div class="kosh-card p-4 sm:p-5 space-y-4">
            ${UI.SectionHeader({
              title: 'Active Loans',
              actionHtml: UI.PrimaryButton({ label: 'Add Loan', icon: 'plus', onclick: 'PFOS.openAddLoanModal()' })
            })}
            <div class="space-y-3">
              ${loans.length ? loans.map(l => {
                const paidSoFar = Math.max(0, Number(l.principal || 0) - Number(l.outstanding || 0));
                const paidPct = l.principal > 0 ? Math.min(100, Math.round((paidSoFar / l.principal) * 100)) : 0;
                const ringColor = l.direction === 'LENT' ? '#00D6A0' : '#38bdf8';
                return UI.ProgressCard({
                  title: escapeHtml(l.person),
                  badgeHtml: `<span class="text-[9px] font-semibold px-1.5 py-0.5 rounded-full ${l.direction === 'LENT' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'}">${l.direction}</span>`,
                  subtitle: `${l.dueDate ? `Due ${escapeHtml(l.dueDate)} · ` : ''}Principal ${formatINR(l.principal)}`,
                  rightTop: `<p class="text-sm font-bold ${l.direction === 'LENT' ? 'text-emerald-400' : 'text-[#F1F5F9]'}">${formatINR(l.outstanding)}</p>`,
                  ringHtml: renderProgressRingSvg(paidPct, 44, 4, ringColor),
                  pct: paidPct,
                  barColor: l.direction === 'LENT' ? 'bg-emerald-500' : 'bg-sky-500',
                  actionsHtml: `
                    ${l.outstanding > 0 ? `<button onclick="PFOS.openSettleLoanModal('${l.id}')" class="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 text-[11px] font-semibold transition">Record Pay</button>` : '<span class="text-[10px] text-emerald-400 font-medium mr-auto">Settled</span>'}
                    <button onclick="PFOS.openEditLoanModal('${l.id}')" class="p-1.5 rounded-lg text-[#94A3B8] hover:text-sky-400 hover:bg-sky-500/10" title="Edit"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
                    <button onclick="PFOS.deleteLoan('${l.id}')" class="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10" title="Delete"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
                  `
                });
              }).join('') : UI.EmptyState({ icon: 'landmark', title: 'No loans recorded', description: 'Track money lent or borrowed with settlement history.', ctaLabel: 'Add Loan', ctaOnclick: 'PFOS.openAddLoanModal()' })}
            </div>
          </div>

          <div class="space-y-4">
            <div class="kosh-card p-4 sm:p-5 space-y-4">
              ${UI.SectionHeader({
                title: `Active EMIs (${emis.length})`,
                actionHtml: UI.SecondaryButton({ label: 'Add EMI', icon: 'plus', onclick: "PFOS.openAddObligationModal('EMI')" })
              })}
              <div class="space-y-2.5">
                ${emis.length ? emis.map(e => `
                  <div class="p-3.5 rounded-2xl bg-obsidian/70 border border-slate-800/90 flex items-center justify-between gap-2">
                    <div class="flex items-center gap-3 min-w-0">
                      <span class="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0"><i data-lucide="calendar-clock" class="w-4 h-4"></i></span>
                      <div class="min-w-0">
                        <p class="text-xs font-semibold text-[#F1F5F9] truncate">${escapeHtml(e.title)}</p>
                        <p class="text-[11px] text-[#94A3B8] mt-0.5 tabular-nums">${formatINR(e.amount)} / mo · Day ${e.dueDay}${e.remainingMonths ? ` · ${e.remainingMonths}m left` : ''}</p>
                      </div>
                    </div>
                    <div class="flex items-center gap-1.5 shrink-0">
                      ${e.paidThisMonth ? '<span class="text-[10px] px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-400 font-semibold">Paid</span>' : `<button onclick="PFOS.payObligation('${e.id}')" class="px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-semibold">Pay</button>`}
                      <button onclick="PFOS.openEditObligationModal('${e.id}')" class="p-1.5 rounded-lg text-[#94A3B8] hover:text-sky-400 hover:bg-sky-500/10" title="Edit"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
                      <button onclick="PFOS.deleteObligation('${e.id}')" class="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10" title="Delete"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
                    </div>
                  </div>
                `).join('') : UI.EmptyState({ icon: 'calendar-clock', title: 'No EMIs configured', description: 'Add monthly EMIs to get reminders and track tenure.', ctaLabel: 'Add EMI', ctaOnclick: "PFOS.openAddObligationModal('EMI')" })}
              </div>
            </div>

            <div class="kosh-card p-4 sm:p-5 space-y-3">
              ${UI.SectionHeader({
                title: 'Recurring Payments',
                actionHtml: `<button onclick="PFOS.setPlanningSubTab('recurring')" class="text-xs text-emerald-400 hover:underline font-medium">View all →</button>`
              })}
              <div class="space-y-2">
                ${recurring.length ? recurring.map(r => `
                  <div class="flex items-center justify-between p-3 rounded-xl bg-obsidian/70 border border-slate-800/90">
                    <div class="flex items-center gap-2.5 min-w-0">
                      <span class="w-8 h-8 rounded-lg ${r.type === 'INCOME' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-violet-500/15 text-violet-400'} flex items-center justify-center shrink-0"><i data-lucide="repeat" class="w-3.5 h-3.5"></i></span>
                      <div class="min-w-0">
                        <p class="text-xs font-semibold text-[#F1F5F9] truncate">${escapeHtml(r.title)}</p>
                        <p class="text-[10px] text-[#94A3B8]">${escapeHtml(r.frequency)} · Next ${escapeHtml(r.nextRunDate)}</p>
                      </div>
                    </div>
                    <span class="text-xs font-semibold tabular-nums ${r.type === 'INCOME' ? 'text-emerald-400' : 'text-slate-200'}">${formatINR(r.amount)}</span>
                  </div>
                `).join('') : '<p class="text-xs text-[#94A3B8] text-center py-4">No active recurring rules.</p>'}
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderRecurringSubTab() {
    const rules = byProfile(state.recurringRules || []);
    return `
      <div class="kosh-card p-4 sm:p-5 space-y-4">
        ${UI.SectionHeader({
          title: 'Recurring Transactions',
          subtitle: 'Automated Daily, Weekly, Monthly, Quarterly, or Yearly entries',
          actionHtml: `
            ${UI.SecondaryButton({ label: 'Run Due', icon: 'play', onclick: 'PFOS.processDueRecurringRules(false).then(() => PFOS.renderCurrentView())' })}
            ${UI.PrimaryButton({ label: 'Add Rule', icon: 'plus', onclick: 'PFOS.openAddRecurringModal()' })}
          `
        })}
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          ${rules.length ? rules.map(r => {
            const acc = state.accounts.find(a => a.id === r.accountId);
            return `
              <div class="p-4 rounded-xl bg-obsidian/70 border ${r.active ? 'border-slate-800/90' : 'border-slate-800/40 opacity-60'} flex flex-col justify-between gap-3">
                <div class="flex items-start justify-between gap-2">
                  <div>
                    <div class="flex items-center gap-2">
                      <span class="text-[10px] font-semibold px-2 py-0.5 rounded-full ${r.type === 'INCOME' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'}">${r.frequency}</span>
                      <span class="text-xs font-semibold text-[#F1F5F9]">${escapeHtml(r.title)}</span>
                    </div>
                    <p class="text-[11px] text-[#94A3B8] mt-1">Next: ${escapeHtml(r.nextRunDate)} · ${escapeHtml(acc ? acc.name : 'Account')}</p>
                  </div>
                  <span class="text-sm font-bold tabular-nums ${r.type === 'INCOME' ? 'text-emerald-400' : 'text-rose-400'}">${formatINR(r.amount)}</span>
                </div>
                <div class="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                  <div class="flex gap-1.5">
                    <button onclick="PFOS.runRecurringNow('${r.id}')" class="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 text-[11px] font-semibold">Run Now</button>
                    <button onclick="PFOS.toggleRecurringActive('${r.id}')" class="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-300 text-[11px] font-medium">${r.active ? 'Pause' : 'Resume'}</button>
                  </div>
                  <div class="flex gap-1">
                    <button onclick="PFOS.openEditRecurringModal('${r.id}')" class="p-1.5 rounded-lg text-[#94A3B8] hover:text-sky-400"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
                    <button onclick="PFOS.deleteRecurring('${r.id}')" class="p-1.5 rounded-lg text-slate-500 hover:text-rose-400"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
                  </div>
                </div>
              </div>
            `;
          }).join('') : `<div class="col-span-2">${UI.EmptyState({ icon: 'repeat', title: 'No recurring rules', description: 'Automate salary credits, rent, or SIP entries.', ctaLabel: 'Add Rule', ctaOnclick: 'PFOS.openAddRecurringModal()' })}</div>`}
        </div>
      </div>
    `;
  }

  function renderBillsCalendarSubTab() {
    const obs = byProfile(state.obligations), billsSubs = obs.filter(o => o.kind !== 'EMI'), ccs = byProfile(state.accounts).filter(a => a.type === 'CREDIT_CARD');
    const year = calendarDate.getFullYear(), month = calendarDate.getMonth();
    const monthName = calendarDate.toLocaleString('en-IN', { month: 'long', year: 'numeric' });
    const firstDay = new Date(year, month, 1).getDay(), daysInMonth = daysInYearMonth(year, month);
    const activeDay = Math.min(Math.max(1, selectedCalendarDay), daysInMonth);

    const dayEvents = {};
    obs.forEach(o => {
      const effDay = getEffectiveDayInMonth(year, month, o.dueDay || 1);
      (dayEvents[effDay] = dayEvents[effDay] || []).push({ title: o.title, amount: o.amount, kind: o.kind, paid: o.paidThisMonth, rawDay: o.dueDay });
    });
    ccs.forEach(c => {
      const effDue = getEffectiveDayInMonth(year, month, c.dueDay || 5);
      (dayEvents[effDue] = dayEvents[effDue] || []).push({ title: `${c.name} Due`, amount: c.balance, kind: 'CARD DUE', paid: c.balance <= 0, rawDay: c.dueDay || 5 });
      const effStmt = getEffectiveDayInMonth(year, month, c.statementDay || 15);
      (dayEvents[effStmt] = dayEvents[effStmt] || []).push({ title: `${c.name} Statement`, amount: c.balance, kind: 'STATEMENT', paid: true, isStatement: true, rawDay: c.statementDay || 15 });
    });

    let cells = '';
    for (let i = 0; i < firstDay; i++) cells += `<div class="h-10"></div>`;
    for (let d = 1; d <= daysInMonth; d++) {
      const evs = dayEvents[d] || [];
      const hasEv = evs.length > 0, isSelected = d === activeDay;
      const hasDueEv = evs.some(ev => !ev.isStatement);
      const hasStmtOnly = hasEv && !hasDueEv;
      const dotColor = isSelected ? 'bg-slate-950' : hasDueEv ? 'bg-amber-400' : 'bg-sky-400';
      const cellCls = isSelected
        ? 'bg-emerald-500 text-slate-950 font-semibold'
        : hasDueEv
          ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
          : hasStmtOnly
            ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
            : 'bg-obsidian/60 text-slate-300 hover:bg-slate-800';
      cells += `<button onclick="PFOS.selectCalendarDay(${d})" class="h-10 rounded-xl flex flex-col items-center justify-center text-xs font-medium relative transition ${cellCls}"><span>${d}</span>${hasEv ? `<span class="w-1.5 h-1.5 rounded-full ${dotColor} mt-0.5"></span>` : ''}</button>`;
    }
    const selEvents = dayEvents[activeDay] || [];

    return `
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div class="kosh-card p-4 sm:p-5">
          <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 class="text-sm font-semibold text-[#F1F5F9]">${monthName}</h3>
              <p class="text-[10px] text-[#94A3B8]">${daysInMonth} days · Due &amp; Statement dates</p>
            </div>
            <div class="flex items-center gap-1">
              <button onclick="PFOS.shiftCalendarMonth(-1)" class="p-1.5 rounded-lg bg-obsidian border border-slate-800 text-slate-300 hover:bg-slate-800 transition" title="Previous Month"><i data-lucide="chevron-left" class="w-3.5 h-3.5"></i></button>
              <button onclick="PFOS.resetCalendarToday()" class="px-2.5 py-1 rounded-lg bg-obsidian border border-slate-800 text-[10px] font-semibold text-slate-300 hover:bg-slate-800 transition">Today</button>
              <button onclick="PFOS.shiftCalendarMonth(1)" class="p-1.5 rounded-lg bg-obsidian border border-slate-800 text-slate-300 hover:bg-slate-800 transition" title="Next Month"><i data-lucide="chevron-right" class="w-3.5 h-3.5"></i></button>
            </div>
          </div>
          <div class="grid grid-cols-7 gap-1.5 text-center text-[10px] font-semibold text-[#94A3B8] mb-2"><span>Sun</span><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span></div>
          <div class="grid grid-cols-7 gap-1.5">${cells}</div>
          <div class="flex items-center gap-4 mt-3 text-[10px] text-[#94A3B8]">
            <span class="flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-amber-400"></span>Due / Bill</span>
            <span class="flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-sky-400"></span>Card Statement</span>
          </div>
          <div class="mt-3 pt-3 border-t border-slate-800">
            <p class="text-xs font-semibold text-slate-300 mb-2">Scheduled for Day ${activeDay}:</p>
            ${selEvents.length ? selEvents.map(ev => `<div class="flex items-center justify-between text-xs py-1.5"><span class="text-slate-200">${escapeHtml(ev.title)} <span class="text-[10px] text-[#94A3B8]">(${ev.kind}${ev.rawDay && ev.rawDay > daysInMonth ? ` · adjusted from ${ev.rawDay}` : ''})</span></span><span class="font-semibold tabular-nums ${ev.isStatement ? 'text-sky-400' : ev.paid ? 'text-emerald-400' : 'text-rose-400'}">${formatINR(ev.amount)}</span></div>`).join('') : '<p class="text-xs text-[#94A3B8]">No payments scheduled.</p>'}
          </div>
        </div>
        <div class="kosh-card p-4 sm:p-5 space-y-3">
          ${UI.SectionHeader({
            title: 'Bills, Rent & Subscriptions',
            actionHtml: UI.PrimaryButton({ label: 'Add Bill', icon: 'plus', onclick: "PFOS.openAddObligationModal('BILL')" })
          })}
          <div class="space-y-2">
            ${billsSubs.length ? billsSubs.map(b => `
              <div class="p-3 rounded-xl bg-obsidian/70 border border-slate-800/90 flex items-center justify-between gap-2">
                <div><p class="text-xs font-semibold text-[#F1F5F9]">${escapeHtml(b.title)}</p><p class="text-[11px] text-[#94A3B8]">${b.kind} · Day ${b.dueDay}</p></div>
                <div class="flex items-center gap-1.5">
                  <span class="text-xs font-semibold tabular-nums text-slate-200 mr-1">${formatINR(b.amount)}</span>
                  ${b.paidThisMonth ? '<span class="text-[10px] px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-400 font-semibold">Paid</span>' : `<button onclick="PFOS.payObligation('${b.id}')" class="px-2 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 text-[11px] font-semibold">Pay</button>`}
                  <button onclick="PFOS.openEditObligationModal('${b.id}')" class="p-1.5 rounded-lg text-[#94A3B8] hover:text-sky-400"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
                  <button onclick="PFOS.deleteObligation('${b.id}')" class="p-1.5 rounded-lg text-slate-500 hover:text-rose-400"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
                </div>
              </div>
            `).join('') : UI.EmptyState({ icon: 'receipt', title: 'No bills or subscriptions', description: 'Add rent, utility bills, or subscriptions to see them on your calendar.', ctaLabel: 'Add Bill', ctaOnclick: "PFOS.openAddObligationModal('BILL')" })}
          </div>
        </div>
      </div>
    `;
  }

  function renderBudgetsGoalsSubTab() {
    const budgets = byProfile(state.budgets), goals = byProfile(state.goals), nowPrefix = todayISO().slice(0, 7);
    const monthExpenses = byProfile(state.transactions).filter(t => t.type === 'EXPENSE' && (t.date || '').startsWith(nowPrefix));
    return `
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div class="kosh-card p-4 sm:p-5 space-y-4">
          ${UI.SectionHeader({
            title: 'Monthly Budgets',
            actionHtml: UI.PrimaryButton({ label: 'Add Budget', icon: 'plus', onclick: 'PFOS.openAddBudgetModal()' })
          })}
          <div class="space-y-3">
            ${budgets.length ? budgets.map(b => {
              const spent = monthExpenses.filter(t => (t.category || '').toLowerCase() === b.category.toLowerCase()).reduce((s, t) => s + Number(t.amount || 0), 0);
              const pct = Math.round((spent / Math.max(1, b.limit)) * 100);
              const bar = pct > 100 ? 'bg-rose-500' : pct >= 75 ? 'bg-amber-400' : 'bg-emerald-500';
              return UI.ProgressCard({
                title: escapeHtml(b.category),
                subtitle: `${pct}% of monthly limit used`,
                rightTop: `<span class="text-xs text-slate-300"><strong>${formatINR(spent)}</strong> / ${formatINR(b.limit)}</span>`,
                pct,
                barColor: bar,
                actionsHtml: `
                  <button onclick="PFOS.openEditBudgetModal('${b.id}')" class="p-1 rounded text-[#94A3B8] hover:text-sky-400"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
                  <button onclick="PFOS.deleteBudget('${b.id}')" class="p-1 rounded text-slate-500 hover:text-rose-400"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
                `
              });
            }).join('') : UI.EmptyState({ icon: 'pie-chart', title: 'No budgets set', description: 'Set monthly category spending limits to stay on track.', ctaLabel: 'Add Budget', ctaOnclick: 'PFOS.openAddBudgetModal()' })}
          </div>
        </div>
        <div class="kosh-card p-4 sm:p-5 space-y-4">
          ${UI.SectionHeader({
            title: 'Savings Goals',
            actionHtml: UI.SecondaryButton({ label: 'Add Goal', icon: 'plus', onclick: 'PFOS.openAddGoalModal()' })
          })}
          <div class="space-y-3">
            ${goals.length ? goals.map(g => {
              const pct = Math.min(100, Math.round((g.saved / Math.max(1, g.target)) * 100));
              return UI.ProgressCard({
                title: escapeHtml(g.title),
                subtitle: `${formatINR(g.saved)} of ${formatINR(g.target)} (${pct}%)`,
                pct,
                barColor: 'bg-teal-400',
                actionsHtml: `
                  <button onclick="PFOS.contributeGoal('${g.id}')" class="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 text-[11px] font-semibold">+₹1k</button>
                  <button onclick="PFOS.openEditGoalModal('${g.id}')" class="p-1.5 rounded-lg text-[#94A3B8] hover:text-sky-400"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
                  <button onclick="PFOS.deleteGoal('${g.id}')" class="p-1.5 rounded-lg text-slate-500 hover:text-rose-400"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
                `
              });
            }).join('') : UI.EmptyState({ icon: 'target', title: 'No savings goals yet', description: 'Create a target fund for emergencies, travel, or purchases.', ctaLabel: 'Add Goal', ctaOnclick: 'PFOS.openAddGoalModal()' })}
          </div>
        </div>
      </div>
    `;
  }

  function renderInvestmentsSubTab() {
    const invs = byProfile(state.investments);
    const getLiveCurr = (i) => {
      const acc = i.linkedAccountId ? state.accounts.find(a => a.id === i.linkedAccountId) : null;
      return acc ? Number(acc.balance || 0) : Number(i.currentValue || 0);
    };
    const totalInv = invs.reduce((s, i) => s + Number(i.invested || 0), 0);
    const totalCurr = invs.reduce((s, i) => s + getLiveCurr(i), 0);
    const gain = totalCurr - totalInv, gainPct = totalInv > 0 ? ((gain / totalInv) * 100).toFixed(2) : '0.00';
    return `
      <div class="kosh-card p-4 sm:p-5 space-y-4">
        ${UI.SectionHeader({
          title: 'Savings & Investments',
          subtitle: `Principal: ${formatINR(totalInv)} · Current: <strong class="text-emerald-400">${formatINR(totalCurr)}</strong> (${gain >= 0 ? '+' : ''}${gainPct}%)`,
          actionHtml: `
            ${UI.SecondaryButton({ label: 'Sync Interest', icon: 'refresh-cw', onclick: 'PFOS.processAutoInterest(false).then(() => PFOS.renderCurrentView())' })}
            ${UI.PrimaryButton({ label: 'Add Savings / Invest', icon: 'plus', onclick: 'PFOS.openAddInvestmentModal()' })}
          `
        })}
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          ${invs.length ? invs.map(i => {
            const linkedAcc = i.linkedAccountId ? state.accounts.find(a => a.id === i.linkedAccountId) : null;
            const liveValue = linkedAcc ? Number(linkedAcc.balance || 0) : Number(i.currentValue || 0);
            const diff = i.assetType === 'SAVINGS' && i.totalInterestEarned > 0
              ? Number(i.totalInterestEarned)
              : (liveValue - Number(i.invested || 0));
            const hasRate = Number(i.interestRate || 0) > 0 && i.compoundingFreq && i.compoundingFreq !== 'NONE';
            const nextDateLabel = i.nextCreditDate || getNextInterestCreditDate(i.lastInterestDate || i.updated || todayISO(), i.compoundingFreq) || addDaysISO(todayISO(), 1);
            const est = hasRate ? estimateCompoundInterest(liveValue, i.interestRate, i.compoundingFreq, nextDateLabel) : null;
            const nextAmt = hasRate ? (i.compoundingFreq === 'DAILY' ? est.daily : i.compoundingFreq === 'MONTHLY' ? est.monthly : est.annual) : 0;
            const unit = i.compoundingFreq === 'DAILY' ? 'day' : i.compoundingFreq === 'MONTHLY' ? 'mo' : 'yr';
            return `
              <div class="p-3.5 rounded-xl bg-obsidian/70 border border-slate-800/90 flex flex-col justify-between gap-2.5">
                <div class="flex items-start justify-between gap-2">
                  <div class="min-w-0">
                    <div class="flex flex-wrap items-center gap-1.5">
                      <span class="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-800 text-emerald-300">${escapeHtml(i.assetType)}</span>
                      ${linkedAcc ? `<span class="text-[10px] font-semibold px-2 py-0.5 rounded bg-sky-500/15 border border-sky-500/25 text-sky-300">Bank: ${escapeHtml(linkedAcc.name)}</span>` : ''}
                      ${hasRate ? `<span class="text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/25 text-emerald-300">${i.interestRate}% p.a. · ${getInterestPeriodLabel(i.compoundingFreq)}</span>` : ''}
                    </div>
                    <p class="text-xs font-semibold text-[#F1F5F9] mt-1.5 truncate">${escapeHtml(i.name)}</p>
                    <p class="text-[11px] text-[#94A3B8] tabular-nums">Principal: ${formatINR(i.invested)}</p>
                    ${hasRate ? `<p class="text-[10px] text-emerald-400/90 mt-0.5 tabular-nums">Next credit: ${escapeHtml(nextDateLabel)} (~${formatINR(nextAmt, true)} / ${unit})</p>` : ''}
                  </div>
                  <div class="text-right tabular-nums shrink-0">
                    <p class="text-sm font-bold text-[#F1F5F9]">${formatINR(liveValue)}</p>
                    <p class="text-[11px] font-medium ${diff >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${diff >= 0 ? '+' : ''}${formatINR(diff, hasRate)}</p>
                  </div>
                </div>
                <div class="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                  <button onclick="PFOS.openAdjustInvestmentModal('${i.id}')" class="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-[11px] font-semibold transition">+/- Deposit / Withdraw</button>
                  <div class="flex items-center gap-1">
                    <button onclick="PFOS.openEditInvestmentModal('${i.id}')" class="p-1.5 rounded-lg text-[#94A3B8] hover:text-sky-400" title="Edit"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
                    <button onclick="PFOS.deleteInvestment('${i.id}')" class="p-1.5 rounded-lg text-slate-500 hover:text-rose-400" title="Delete"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
                  </div>
                </div>
              </div>
            `;
          }).join('') : `<div class="col-span-2">${UI.EmptyState({ icon: 'trending-up', title: 'No savings or investments yet', description: 'Link a bank savings account for automatic daily compound interest or add FDs, SIPs, and funds.', ctaLabel: 'Add Savings / Invest', ctaOnclick: 'PFOS.openAddInvestmentModal()' })}</div>`}
        </div>
      </div>
    `;
  }

  // ==================== TAB 5: REMINDERS ====================
  function renderRemindersTab() {
    const reminders = getActiveReminders();
    const ns = state.notificationSettings || defaultNotificationSettings();
    return `
      <div class="space-y-5 animate-fade-up">
        <div class="space-y-3">
          ${UI.SectionHeader({ title: 'Active Reminders', subtitle: 'Daily expense review & credit card due/statement alerts' })}
          ${reminders.length ? reminders.map(r => `
            <div class="kosh-card ${r.severity === 'danger' ? 'border-rose-500/40' : r.severity === 'warning' ? 'border-amber-500/35' : ''} p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <span class="text-[10px] font-semibold uppercase tracking-wider ${r.severity === 'danger' ? 'text-rose-400' : r.severity === 'warning' ? 'text-amber-300' : 'text-emerald-400'}">${escapeHtml(r.tag)}</span>
                <h4 class="text-sm font-semibold text-[#F1F5F9] mt-0.5">${escapeHtml(r.title)}</h4>
                <p class="text-xs text-[#94A3B8] mt-0.5">${escapeHtml(r.body)}</p>
              </div>
              <div class="flex flex-wrap gap-2 shrink-0">
                ${r.actions.map(act => `<button onclick="${act.onclick}" class="px-3 py-1.5 rounded-xl bg-obsidian hover:bg-slate-800 border border-slate-700 text-xs font-medium text-emerald-300 transition">${escapeHtml(act.label)}</button>`).join('')}
              </div>
            </div>
          `).join('') : UI.EmptyState({ icon: 'bell-off', title: 'No active reminders today', description: 'You are all caught up on expense reviews and card bills.' })}
        </div>

        <form onsubmit="PFOS.saveNotificationSettings(event)" class="kosh-card p-5 space-y-4">
          <h3 class="text-sm font-semibold text-[#F1F5F9]">Reminder Preferences</h3>
          <div class="space-y-3">
            <label class="flex items-center justify-between p-3.5 rounded-xl bg-obsidian/70 border border-slate-800 cursor-pointer">
              <div>
                <p class="text-xs font-semibold text-[#F1F5F9]">End-of-Day Expense Review</p>
                <p class="text-[11px] text-[#94A3B8]">Reminds you once per day to verify all expenses are logged</p>
              </div>
              <input type="checkbox" name="dailyReviewEnabled" ${ns.dailyReviewEnabled ? 'checked' : ''} class="w-4 h-4 accent-emerald-500" />
            </label>

            <div class="p-3.5 rounded-xl bg-obsidian/70 border border-slate-800 flex items-center justify-between gap-3">
              <div>
                <p class="text-xs font-semibold text-[#F1F5F9]">Daily Review Time</p>
                <p class="text-[11px] text-[#94A3B8]">Preferred end-of-day time</p>
              </div>
              <input type="time" name="dailyReviewTime" value="${ns.dailyReviewTime || '21:00'}" class="bg-card border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-[#F1F5F9]" />
            </div>

            <label class="flex items-center justify-between p-3.5 rounded-xl bg-obsidian/70 border border-slate-800 cursor-pointer">
              <div>
                <p class="text-xs font-semibold text-[#F1F5F9]">Credit Card Due Date Reminders</p>
                <p class="text-[11px] text-[#94A3B8]">Alerts when a card with an unpaid balance is due within 7 days (configurable per card)</p>
              </div>
              <input type="checkbox" name="creditCardDueEnabled" ${ns.creditCardDueEnabled ? 'checked' : ''} class="w-4 h-4 accent-emerald-500" />
            </label>

            <label class="flex items-center justify-between p-3.5 rounded-xl bg-obsidian/70 border border-slate-800 cursor-pointer">
              <div>
                <p class="text-xs font-semibold text-[#F1F5F9]">Credit Card Statement Date Reminders</p>
                <p class="text-[11px] text-[#94A3B8]">Alerts up to 7 days before your statement date (enable per card in Accounts)</p>
              </div>
              <input type="checkbox" name="creditCardStatementEnabled" ${ns.creditCardStatementEnabled ? 'checked' : ''} class="w-4 h-4 accent-emerald-500" />
            </label>
          </div>
          ${UI.PrimaryButton({ label: 'Save Preferences', type: 'submit' })}
        </form>
      </div>
    `;
  }

  // ==================== TAB 6: ANALYTICS ====================
  function renderAnalyticsTab() {
    const m = computeMetrics();
    const series = computeAnalyticsSeries(analyticsRange);
    const ranges = ['1M', '3M', '6M', '1Y', 'ALL'];
    const nwChange = series.range === '1M' ? series.nwDeltaPct : series.rangeNwDeltaPct;
    const nwDeltaLabel = nwChange !== null ? `${nwChange >= 0 ? '↑ +' : '↓ '}${nwChange}%` : 'Live snapshot';
    const incDeltaLabel = series.incDeltaPct !== null ? `${series.incDeltaPct >= 0 ? '↑ +' : '↓ '}${series.incDeltaPct}% vs last mo` : `Last mo: ${formatINR(series.prevIncome)}`;
    const expDeltaLabel = series.expDeltaPct !== null ? `${series.expDeltaPct >= 0 ? '↑ +' : '↓ '}${series.expDeltaPct}% vs last mo` : `Last mo: ${formatINR(series.prevExpense)}`;

    const catMap = {};
    byProfile(state.transactions).filter(t => t.type === 'EXPENSE').forEach(t => {
      const k = t.category || 'Other';
      catMap[k] = (catMap[k] || 0) + Number(t.amount || 0);
    });
    const catEntries = Object.entries(catMap).sort((a, b) => b[1] - a[1]);
    const totalCatExp = catEntries.reduce((s, [, v]) => s + v, 0);
    const catColors = ['#00D6A0', '#14B8A6', '#38bdf8', '#f59e0b', '#FB7185', '#a855f7'];

    const healthLabel = m.healthScore >= 85 ? 'Excellent' : m.healthScore >= 65 ? 'Good' : m.healthScore >= 45 ? 'Fair' : 'Needs Care';
    const onTrackOk = m.trueFreeMoney >= 0;
    const emergOk = m.emergencyPct >= 40;
    const spendOk = series.prevExpense > 0 ? series.curExpense <= series.prevExpense : m.monthlyExpenses <= Math.max(m.monthlyIncome, 1);

    let insightText = `Your savings rate this month is ${m.healthBreakdown.savingsRate}%.`;
    if (series.expDeltaPct !== null && series.expDeltaPct < 0) {
      insightText = `Great! You're spending ${Math.abs(series.expDeltaPct)}% less than last month (${formatINR(series.prevExpense)}).`;
    } else if (series.expDeltaPct !== null && series.expDeltaPct > 0) {
      insightText = `Heads up: spending is ${series.expDeltaPct}% higher than last month (${formatINR(series.prevExpense)}).`;
    } else if (series.prevExpense > 0 && series.curExpense === series.prevExpense) {
      insightText = `Your spending matches last month (${formatINR(series.prevExpense)}).`;
    }

    return `
      <div class="flex flex-wrap items-center justify-between gap-2 animate-fade-up">
        ${UI.FilterChips({
          items: ranges.map(r => ({ id: r, label: r })),
          activeId: series.range,
          onSelectFn: 'PFOS.setAnalyticsRange',
          compact: true
        })}
        <span class="text-[11px] text-[#94A3B8]">Prev Month: <strong class="text-[#F1F5F9] tabular-nums">${formatINR(series.prevNetWorth)}</strong> Net Worth</span>
      </div>

      ${UI.ChartCard({
        title: 'Net Worth Trajectory',
        subtitle: `${series.chartLabels[0] || ''} → ${series.chartLabels[series.chartLabels.length - 1] || ''}`,
        extraClass: 'animate-fade-up stagger-1',
        rightHtml: `
          <div class="text-right tabular-nums">
            <p class="text-xl sm:text-2xl font-extrabold text-[#F1F5F9]" data-animate-value="${m.netWorth}" data-animate-mode="inr">${formatINR(m.netWorth)}</p>
            <span class="text-xs font-semibold ${nwChange !== null && nwChange < 0 ? 'text-rose-400' : 'text-emerald-400'}">${escapeHtml(nwDeltaLabel)}</span>
          </div>
        `,
        bodyHtml: `<div class="h-56 w-full"><canvas id="chart-networth"></canvas></div>`
      })}

      <section class="grid grid-cols-1 sm:grid-cols-2 gap-3 animate-fade-up stagger-2">
        ${UI.SummaryCard({
          label: 'Monthly Income',
          icon: 'arrow-down-left',
          iconTone: 'bg-emerald-500/15 text-emerald-400',
          valueHtml: `<p class="text-xl font-bold text-emerald-400 tabular-nums" data-animate-value="${m.monthlyIncome}" data-animate-mode="inr">${formatINR(m.monthlyIncome)}</p>`,
          deltaHtml: `<div class="flex items-center justify-between text-[11px]"><span class="font-semibold ${series.incDeltaPct !== null && series.incDeltaPct < 0 ? 'text-rose-400' : 'text-emerald-400'}">${escapeHtml(incDeltaLabel)}</span><span class="text-[#94A3B8] tabular-nums">Prev: ${formatINR(series.prevIncome)}</span></div>`
        })}
        ${UI.SummaryCard({
          label: 'Monthly Expenses',
          icon: 'arrow-up-right',
          iconTone: 'bg-rose-500/15 text-rose-400',
          valueHtml: `<p class="text-xl font-bold text-rose-400 tabular-nums" data-animate-value="${m.monthlyExpenses}" data-animate-mode="inr">${formatINR(m.monthlyExpenses)}</p>`,
          deltaHtml: `<div class="flex items-center justify-between text-[11px]"><span class="font-semibold ${series.expDeltaPct !== null && series.expDeltaPct <= 0 ? 'text-emerald-400' : 'text-rose-400'}">${escapeHtml(expDeltaLabel)}</span><span class="text-[#94A3B8] tabular-nums">Prev: ${formatINR(series.prevExpense)}</span></div>`
        })}
      </section>

      <section class="grid grid-cols-1 lg:grid-cols-2 gap-4 animate-fade-up stagger-3">
        ${UI.ChartCard({
          title: 'Expense Breakdown',
          subtitle: 'Category-wise spending share',
          bodyHtml: `
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
              <div class="h-48 w-full"><canvas id="chart-categories"></canvas></div>
              <div class="space-y-2.5">
                ${catEntries.length ? catEntries.slice(0, 6).map(([cat, amt], idx) => {
                  const pct = totalCatExp > 0 ? Math.round((amt / totalCatExp) * 100) : 0;
                  const col = catColors[idx % catColors.length];
                  return `
                    <div class="flex items-center justify-between text-xs gap-2">
                      <span class="flex items-center gap-2 text-slate-200 truncate">
                        <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${col}"></span>
                        <span class="truncate">${escapeHtml(cat)}</span>
                      </span>
                      <span class="font-semibold text-[#94A3B8] tabular-nums shrink-0">${formatINR(amt)} · <span class="text-[#F1F5F9]">${pct}%</span></span>
                    </div>
                  `;
                }).join('') : '<p class="text-xs text-[#94A3B8]">No expense data yet.</p>'}
              </div>
            </div>
          `
        })}

        <div onclick="PFOS.openHealthBreakdownModal()" class="cursor-pointer kosh-card hover:border-emerald-500/35 p-5 flex flex-col justify-between gap-4 transition">
          <div>
            <h3 class="text-sm font-semibold text-[#F1F5F9] mb-4">Financial Health</h3>
            <div class="flex items-center gap-5">
              ${renderProgressRingSvg(m.healthScore, 88, 8, m.healthScore >= 75 ? '#00D6A0' : m.healthScore >= 50 ? '#f59e0b' : '#FB7185', `${m.healthScore}`)}
              <div class="space-y-2 text-xs">
                <p class="text-[11px] font-semibold ${m.healthScore >= 75 ? 'text-emerald-400' : m.healthScore >= 50 ? 'text-amber-400' : 'text-rose-400'}">${healthLabel} (${m.healthScore}/100)</p>
                <div class="flex items-center gap-2 text-slate-200"><i data-lucide="${onTrackOk ? 'check-circle-2' : 'alert-circle'}" class="w-4 h-4 ${onTrackOk ? 'text-emerald-400' : 'text-amber-400'}"></i><span>${onTrackOk ? 'On Track' : 'Overcommitted'}</span></div>
                <div class="flex items-center gap-2 text-slate-200"><i data-lucide="${emergOk ? 'check-circle-2' : 'alert-circle'}" class="w-4 h-4 ${emergOk ? 'text-emerald-400' : 'text-amber-400'}"></i><span>Emergency Fund (${m.emergencyPct}%)</span></div>
                <div class="flex items-center gap-2 text-slate-200"><i data-lucide="${spendOk ? 'check-circle-2' : 'alert-circle'}" class="w-4 h-4 ${spendOk ? 'text-emerald-400' : 'text-amber-400'}"></i><span>Controlled Spending</span></div>
              </div>
            </div>
          </div>
          <div class="kosh-insight-card p-3.5 flex items-center justify-between gap-3">
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-300 flex items-center justify-center shrink-0"><i data-lucide="lightbulb" class="w-4 h-4"></i></span>
              <p class="text-xs text-slate-200 leading-snug">${escapeHtml(insightText)}</p>
            </div>
            ${renderSparklineSvg(series.chartExpenseValues, '#00D6A0')}
          </div>
        </div>
      </section>

      ${UI.ChartCard({
        title: 'Assets vs. Liabilities',
        subtitle: 'Current distribution across accounts & obligations',
        extraClass: 'animate-fade-up stagger-4',
        bodyHtml: `<div class="h-60 w-full"><canvas id="chart-assets-obs"></canvas></div>`
      })}
    `;
  }

  function initAnalyticsCharts() {
    if (!window.Chart) return;
    const m = computeMetrics(), series = computeAnalyticsSeries(analyticsRange);
    const commonText = '#94A3B8', gridColor = 'rgba(148,163,184,0.08)';
    const animOpts = { duration: 600, easing: 'easeOutQuart' };

    const nwCanvas = document.getElementById('chart-networth');
    if (nwCanvas) {
      const ctx = nwCanvas.getContext('2d');
      const grad = ctx.createLinearGradient(0, 0, 0, 220);
      grad.addColorStop(0, 'rgba(0, 214, 160, 0.30)');
      grad.addColorStop(1, 'rgba(0, 214, 160, 0.0)');
      chartInstances.nw = new Chart(nwCanvas, {
        type: 'line',
        data: {
          labels: series.chartLabels,
          datasets: [{
            label: 'Net Worth (₹)',
            data: series.chartNwValues,
            borderColor: '#00D6A0',
            borderWidth: 2.5,
            backgroundColor: grad,
            fill: true,
            tension: 0.36,
            pointBackgroundColor: '#2EE5B5',
            pointBorderColor: '#050B14',
            pointBorderWidth: 2,
            pointRadius: 4
          }]
        },
        options: {
          animation: animOpts,
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: {
            x: { ticks: { color: commonText, font: { size: 11 } }, grid: { color: gridColor } },
            y: { ticks: { color: commonText, font: { size: 11 } }, grid: { color: gridColor } }
          }
        }
      });
    }
    const aoCanvas = document.getElementById('chart-assets-obs');
    if (aoCanvas) {
      chartInstances.ao = new Chart(aoCanvas, {
        type: 'bar',
        data: { labels: ['Banks', 'Cash', 'Wallets', 'Investments', 'Card Dues', 'EMIs/Bills', 'Borrowed'], datasets: [{ data: [m.bankBalance, m.cashBalance, m.walletBalance, m.investmentsValue, m.creditCardDues, m.upcomingEmis + m.upcomingBillsRent + m.upcomingSubs, m.borrowedDue], backgroundColor: ['#00D6A0', '#14B8A6', '#38bdf8', '#6366f1', '#FB7185', '#f59e0b', '#f43f5e'], borderRadius: 8 }] },
        options: { animation: animOpts, responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { ticks: { color: commonText, font: { size: 10 } }, grid: { display: false } }, y: { ticks: { color: commonText }, grid: { color: gridColor } } } }
      });
    }
    const catCanvas = document.getElementById('chart-categories');
    if (catCanvas) {
      const catMap = {};
      byProfile(state.transactions).filter(t => t.type === 'EXPENSE').forEach(t => { catMap[t.category || 'Other'] = (catMap[t.category || 'Other'] || 0) + Number(t.amount || 0); });
      const sorted = Object.entries(catMap).sort((a, b) => b[1] - a[1]);
      const catLabels = sorted.map(([k]) => k), catValues = sorted.map(([, v]) => v);
      chartInstances.cat = new Chart(catCanvas, {
        type: 'doughnut',
        data: { labels: catLabels.length ? catLabels : ['No Expenses'], datasets: [{ data: catValues.length ? catValues : [1], backgroundColor: ['#00D6A0', '#14B8A6', '#38bdf8', '#f59e0b', '#FB7185', '#a855f7'], borderWidth: 0 }] },
        options: { cutout: '68%', animation: { animateRotate: true, animateScale: true, duration: 600, easing: 'easeOutQuart' }, responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
      });
    }
  }

  // ==================== TAB 7: SETTINGS & DATA ====================
  function renderSettingsTab() {
    const stats = PFOS_DB.getStats();
    const ns = state.notificationSettings || defaultNotificationSettings();
    const rec = window.KoshAuth?.getRecoveryStatus ? window.KoshAuth.getRecoveryStatus() : null;
    return `
      <div class="space-y-4 animate-fade-up">
        <section class="kosh-card p-5 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="text-sm font-semibold text-[#F1F5F9]">Data Backup &amp; Restore (Import &amp; Export)</h3>
              <p class="text-xs text-[#94A3B8] mt-0.5">All records are stored locally on your device (${stats.sizeKB} KB · ${escapeHtml(stats.backend || 'SQLite')}).</p>
            </div>
            <span class="text-[11px] font-medium px-2.5 py-1 rounded-full ${stats.encrypted ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-300'}">
              ${stats.encrypted ? 'PIN Protected' : 'Local Vault Active'}
            </span>
          </div>
          <div class="flex flex-wrap gap-2">
            ${UI.PrimaryButton({ label: 'Export Database', icon: 'download', onclick: 'PFOS.exportSqliteFile()' })}
            ${UI.SecondaryButton({ label: 'Import Database', icon: 'upload', onclick: "document.getElementById('sqlite-import-input').click()" })}
            ${UI.SecondaryButton({ label: stats.diskLinked ? 'Disk Sync Active' : 'Auto-Save to Folder', icon: 'folder-sync', onclick: 'PFOS.linkLocalSqliteFile()' })}
          </div>
        </section>

        <section class="kosh-card p-5 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="text-sm font-semibold text-[#F1F5F9]">Account &amp; Session</h3>
              <p class="text-xs text-[#94A3B8] mt-0.5">Signed in as ${escapeHtml(window.KoshAuth?.getSession()?.email || 'Local User')} (${escapeHtml(window.KoshAuth?.getSession()?.role || 'user')})</p>
            </div>
            <div class="flex flex-wrap gap-2">
              ${window.KoshAuth?.hasPermission('admin:access') ? '<a href="./admin.html" class="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-semibold">Admin Console</a>' : ''}
              ${UI.SecondaryButton({ label: 'Log Out', icon: 'log-out', onclick: 'KoshAuth.logout(true)' })}
            </div>
          </div>
        </section>

        <section class="kosh-card p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div class="flex items-center gap-2">
              <h3 class="text-sm font-semibold text-[#F1F5F9]">Password &amp; Recovery</h3>
              <span class="text-[10px] px-2 py-0.5 rounded-full ${rec?.hasSecurityQuestion ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}">${rec?.hasSecurityQuestion ? 'Recovery Configured' : 'Setup Recommended'}</span>
            </div>
            <p class="text-xs text-[#94A3B8] mt-0.5">Update password, security question, or generate a personal recovery code.</p>
          </div>
          ${UI.PrimaryButton({ label: 'Manage Security', icon: 'key-round', onclick: 'PFOS.openPasswordSecurityModal()' })}
        </section>

        <form onsubmit="PFOS.saveNotificationSettings(event)" class="kosh-card p-5 space-y-3">
          <div class="flex items-center justify-between">
            <div>
              <h3 class="text-sm font-semibold text-[#F1F5F9]">Notifications &amp; Preferences</h3>
              <p class="text-xs text-[#94A3B8] mt-0.5">Control daily review, card due date, and statement date alerts</p>
            </div>
            <button type="button" onclick="PFOS.setTab('assistant')" class="text-xs text-emerald-400 hover:underline font-medium">View Alerts →</button>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label class="flex items-center justify-between p-3 rounded-xl bg-obsidian/70 border border-slate-800 cursor-pointer text-xs text-slate-200">
              <span>Daily Review (${escapeHtml(ns.dailyReviewTime || '21:00')})</span>
              <input type="checkbox" name="dailyReviewEnabled" ${ns.dailyReviewEnabled ? 'checked' : ''} class="w-4 h-4 accent-emerald-500" />
            </label>
            <label class="flex items-center justify-between p-3 rounded-xl bg-obsidian/70 border border-slate-800 cursor-pointer text-xs text-slate-200">
              <span>Card Due Reminders</span>
              <input type="checkbox" name="creditCardDueEnabled" ${ns.creditCardDueEnabled ? 'checked' : ''} class="w-4 h-4 accent-emerald-500" />
            </label>
            <label class="flex items-center justify-between p-3 rounded-xl bg-obsidian/70 border border-slate-800 cursor-pointer text-xs text-slate-200">
              <span>Card Statement Reminders</span>
              <input type="checkbox" name="creditCardStatementEnabled" ${ns.creditCardStatementEnabled ? 'checked' : ''} class="w-4 h-4 accent-emerald-500" />
            </label>
          </div>
          <input type="hidden" name="dailyReviewTime" value="${ns.dailyReviewTime || '21:00'}" />
          ${UI.SecondaryButton({ label: 'Save Notification Settings', icon: 'check', type: 'submit' })}
        </form>

        <section class="kosh-card border-rose-500/20 p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 class="text-sm font-semibold text-[#F1F5F9]">Reset Data &amp; Account Removal</h3>
            <p class="text-xs text-[#94A3B8] mt-0.5">Clear records to start fresh, load sample data, or remove your local login.</p>
          </div>
          <div class="flex flex-wrap gap-2">
            ${UI.SecondaryButton({ label: 'Load Sample Data', onclick: "PFOS.confirmReset('SAMPLE')" })}
            <button onclick="PFOS.confirmReset('EMPTY')" class="h-9 px-3.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-semibold hover:bg-rose-500/25 transition">Start Fresh</button>
            <button onclick="PFOS.deleteUserAccount()" class="h-9 px-3.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-semibold hover:bg-rose-500/25 transition">Delete Account</button>
          </div>
        </section>
      </div>
    `;
  }

  // ==================== GLOBAL SEARCH ====================
  function openSearchModal() {
    openModal(`
      <div class="flex items-center justify-between mb-3">
        <h3 class="text-sm font-semibold">Search</h3>
        <button onclick="PFOS.closeModal()" class="p-1 text-slate-400 hover:text-slate-200"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <input id="global-search-input" type="text" oninput="PFOS.runGlobalSearch(this.value)" placeholder="Search transactions, accounts, loans, bills..."
        class="w-full bg-obsidian border border-slate-700 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none mb-3" />
      <div id="global-search-results" class="space-y-2 max-h-[55vh] overflow-y-auto text-xs text-slate-400">
        Type to search across all your records.
      </div>
    `);
    setTimeout(() => document.getElementById('global-search-input')?.focus(), 50);
  }

  function runGlobalSearch(rawQuery) {
    const box = document.getElementById('global-search-results');
    if (!box) return;
    const q = (rawQuery || '').trim().toLowerCase();
    if (!q) { box.innerHTML = '<p class="text-xs text-slate-500 py-4 text-center">Type a keyword to search.</p>'; return; }
    const hits = [];
    state.transactions.forEach(t => {
      if (`${t.merchant} ${t.category} ${t.method} ${t.notes} ${t.type} ${t.amount}`.toLowerCase().includes(q)) {
        hits.push({ tag: t.type, title: t.merchant || t.category, sub: `${t.date} · ${t.method}`, val: formatINR(t.amount), onclick: `PFOS.openEditTransactionModal('${t.id}')` });
      }
    });
    state.accounts.forEach(a => {
      if (`${a.name} ${a.bankName} ${a.type}`.toLowerCase().includes(q)) {
        hits.push({ tag: 'ACCOUNT', title: a.name, sub: a.bankName || a.type, val: formatINR(a.balance), onclick: `PFOS.openEditAccountModal('${a.id}')` });
      }
    });
    state.loans.forEach(l => {
      if (`${l.person} ${l.direction} ${l.notes}`.toLowerCase().includes(q)) {
        hits.push({ tag: 'LOAN', title: `${l.person} (${l.direction})`, sub: `Principal ${formatINR(l.principal)}`, val: formatINR(l.outstanding), onclick: `PFOS.openEditLoanModal('${l.id}')` });
      }
    });
    state.obligations.forEach(o => {
      if (`${o.title} ${o.kind}`.toLowerCase().includes(q)) {
        hits.push({ tag: o.kind, title: o.title, sub: `Due day ${o.dueDay}`, val: formatINR(o.amount), onclick: `PFOS.openEditObligationModal('${o.id}')` });
      }
    });
    (state.investments || []).forEach(i => {
      if (`${i.name} ${i.assetType}`.toLowerCase().includes(q)) {
        hits.push({ tag: i.assetType, title: i.name, sub: i.interestRate ? `${i.interestRate}% ${i.compoundingFreq}` : 'Investment', val: formatINR(i.currentValue), onclick: `PFOS.openEditInvestmentModal('${i.id}')` });
      }
    });
    box.innerHTML = hits.length
      ? hits.slice(0, 20).map(h => `
          <div onclick="${h.onclick}" class="cursor-pointer p-3 rounded-xl bg-obsidian hover:bg-slate-800 border border-slate-800 flex items-center justify-between gap-2 transition">
            <div class="min-w-0">
              <span class="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-slate-800 text-emerald-300 mr-1.5">${escapeHtml(h.tag)}</span>
              <span class="text-xs font-semibold text-slate-100">${escapeHtml(h.title)}</span>
              <p class="text-[11px] text-slate-400 mt-0.5 truncate">${escapeHtml(h.sub)}</p>
            </div>
            <span class="text-xs font-semibold text-slate-200 tabular-nums shrink-0">${escapeHtml(h.val)}</span>
          </div>
        `).join('')
      : '<p class="text-xs text-slate-500 py-6 text-center">No matches found.</p>';
  }

  // ==================== REMINDER SETTINGS ====================
  async function saveNotificationSettings(e) {
    e.preventDefault();
    const fd = new FormData(e.target);
    state.notificationSettings = {
      dailyReviewEnabled: fd.get('dailyReviewEnabled') === 'on',
      dailyReviewTime: fd.get('dailyReviewTime') || '21:00',
      creditCardDueEnabled: fd.get('creditCardDueEnabled') === 'on',
      creditCardStatementEnabled: fd.get('creditCardStatementEnabled') === 'on'
    };
    await persistState();
    renderCurrentView();
    showToast('Reminder preferences saved.');
  }

  // ==================== DATA & PIN HANDLERS ====================
  function exportSqliteFile() {
    const raw = PFOS_DB.exportRawSqlite();
    if (!raw) return showToast('Database not ready.', 'error');
    const url = URL.createObjectURL(new Blob([raw], { type: 'application/x-sqlite3' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'pfos_backup.sqlite';
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
    showToast('Backup file downloaded.');
  }

  function handleSqliteImport(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        state = ensureStateDefaults(await PFOS_DB.importRawSqlite(new Uint8Array(reader.result)));
        await processAutoInterest(true);
        updateNavStyles();
        renderCurrentView();
        showToast('Backup restored successfully.');
      } catch (err) {
        showToast('Import failed: ' + err.message, 'error');
      }
      e.target.value = '';
    };
    reader.readAsArrayBuffer(file);
  }

  async function linkLocalSqliteFile() {
    try {
      const ok = await PFOS_DB.linkDiskFile();
      if (ok) { renderCurrentView(); showToast('Auto-save folder linked.'); }
      else { showToast('Exporting backup file instead.', 'info'); exportSqliteFile(); }
    } catch (err) {
      if (err.name !== 'AbortError') showToast('Could not link folder: ' + err.message, 'error');
    }
  }

  function openSetEncryptionModal() {
    openModal(`
      <div class="flex items-center justify-between mb-3"><h3 class="text-sm font-semibold">Set App PIN</h3><button onclick="PFOS.closeModal()" class="p-1 text-slate-400"><i data-lucide="x" class="w-4 h-4"></i></button></div>
      <p class="text-xs text-slate-400 mb-3">Your local data will be encrypted using this PIN. Please remember it, as it cannot be recovered.</p>
      <form onsubmit="PFOS.saveEncryptionPin(event)" class="space-y-3">
        <input type="password" name="pin" required minlength="4" maxlength="12" inputmode="numeric" placeholder="Enter 4–12 digit PIN" class="w-full bg-obsidian border border-slate-700 rounded-xl px-4 py-3 text-center text-lg tracking-widest font-semibold text-slate-100" />
        <button type="submit" class="w-full py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs">Save PIN</button>
      </form>
    `);
  }

  async function saveEncryptionPin(e) {
    e.preventDefault();
    const pin = new FormData(e.target).get('pin');
    if (!pin || pin.length < 4) return showToast('PIN must be at least 4 digits.', 'warning');
    await PFOS_DB.enableEncryption(pin);
    closeModal(); updateNavStyles(); renderCurrentView();
    showToast('PIN protection enabled.');
  }

  async function disableEncryption() {
    await PFOS_DB.disableEncryption();
    updateNavStyles(); renderCurrentView();
    showToast('PIN protection disabled.', 'info');
  }

  async function lockVaultNow() {
    if (!PFOS_DB.getStats().encrypted) return;
    PFOS_DB.lockInMemory();
    state = null;
    const initRes = await PFOS_DB.init();
    if (initRes.locked) {
      pendingEncryptedBlob = initRes.encryptedBlob;
      document.getElementById('unlock-pin-input').value = '';
      document.getElementById('unlock-error').textContent = '';
      document.getElementById('unlock-gate').classList.remove('hidden');
      refreshIcons();
    }
  }

  async function handleUnlock(e) {
    e.preventDefault();
    const pin = document.getElementById('unlock-pin-input').value;
    try {
      await PFOS_DB.unlockWithPin(pendingEncryptedBlob, pin);
      pendingEncryptedBlob = null;
      document.getElementById('unlock-gate').classList.add('hidden');
      state = ensureStateDefaults(PFOS_DB.loadState());
      await processDueRecurringRules(true);
      await processAutoInterest(true);
      document.getElementById('desktop-profile-select').value = state.activeProfile || 'ALL';
      document.getElementById('mobile-profile-select').value = state.activeProfile || 'ALL';
      updateNavStyles();
      renderCurrentView();
    } catch (_) {
      document.getElementById('unlock-error').textContent = 'Incorrect PIN. Please try again.';
    }
  }

  // ==================== CRUD MODALS ====================
  function openModal(html) { document.getElementById('modal-content').innerHTML = html; document.getElementById('modal-backdrop').classList.remove('hidden'); refreshIcons(); }
  function closeModal() { document.getElementById('modal-backdrop').classList.add('hidden'); }

  function applyBalanceImpact(tx, factor = 1) {
    const fromAcc = state.accounts.find(a => a.id === tx.accountId);
    const toAcc = tx.toAccountId ? state.accounts.find(a => a.id === tx.toAccountId) : null;
    const amt = Number(tx.amount || 0) * factor;
    if (tx.type === 'INCOME' && fromAcc) fromAcc.balance = Number(fromAcc.balance || 0) + amt;
    else if (tx.type === 'EXPENSE' && fromAcc) {
      if (fromAcc.type === 'CREDIT_CARD') fromAcc.balance = Math.max(0, Number(fromAcc.balance || 0) + amt);
      else fromAcc.balance = Number(fromAcc.balance || 0) - amt;
    } else if (tx.type === 'TRANSFER' && fromAcc && toAcc) {
      fromAcc.balance = Number(fromAcc.balance || 0) - amt;
      if (toAcc.type === 'CREDIT_CARD') toAcc.balance = Math.max(0, Number(toAcc.balance || 0) - amt);
      else toAcc.balance = Number(toAcc.balance || 0) + amt;
    }
  }

  function openTransactionModal(defaultType = 'EXPENSE', preselectAccId = '', editTx = null) {
    const type = editTx ? editTx.type : defaultType;
    const accounts = state.accounts.filter(a => a.type !== 'DEBIT_CARD');
    const categories = type === 'INCOME'
      ? INCOME_CATEGORIES
      : type === 'TRANSFER'
      ? TRANSFER_CATEGORIES
      : getAllExpenseCategories(editTx ? editTx.category : '');
    openModal(`
      <div class="flex items-center justify-between mb-3"><h3 class="text-sm font-semibold">${editTx ? 'Edit' : 'New'} ${type === 'TRANSFER' ? 'Transfer' : type.charAt(0) + type.slice(1).toLowerCase()}</h3><button onclick="PFOS.closeModal()" class="p-1 text-slate-400"><i data-lucide="x" class="w-4 h-4"></i></button></div>
      ${!editTx ? `
        <div class="grid grid-cols-3 gap-1.5 mb-4">
          <button type="button" onclick="PFOS.openTransactionModal('EXPENSE', '${preselectAccId}')" class="py-2 rounded-lg text-xs font-semibold border transition ${type === 'EXPENSE' ? 'bg-rose-500/15 border-rose-500/35 text-rose-300' : 'bg-obsidian border-slate-800 text-slate-400'}">Expense</button>
          <button type="button" onclick="PFOS.openTransactionModal('INCOME', '${preselectAccId}')" class="py-2 rounded-lg text-xs font-semibold border transition ${type === 'INCOME' ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300' : 'bg-obsidian border-slate-800 text-slate-400'}">Income</button>
          <button type="button" onclick="PFOS.openTransactionModal('TRANSFER', '${preselectAccId}')" class="py-2 rounded-lg text-xs font-semibold border transition ${type === 'TRANSFER' ? 'bg-sky-500/15 border-sky-500/35 text-sky-300' : 'bg-obsidian border-slate-800 text-slate-400'}">Transfer</button>
        </div>
      ` : ''}
      <form onsubmit="PFOS.submitTransaction(event, '${editTx ? editTx.id : ''}')" class="space-y-3">
        <input type="hidden" name="type" value="${type}" />
        <div class="grid grid-cols-2 gap-3">
          <div><label class="text-[11px] text-slate-400 block mb-1">Amount (₹)</label><input type="number" name="amount" required min="1" step="any" value="${editTx ? editTx.amount : ''}" placeholder="0" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-100 tabular-nums" /></div>
          <div><label class="text-[11px] text-slate-400 block mb-1">Date</label><input type="date" name="date" value="${editTx ? editTx.date : todayISO()}" required class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100" /></div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="text-[11px] text-slate-400 block mb-1">${type === 'TRANSFER' ? 'From Account' : 'Account / Card'}</label>
            <select name="accountId" required class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100">
              ${accounts.map(a => `<option value="${a.id}" ${(editTx ? editTx.accountId === a.id : a.id === preselectAccId && type !== 'TRANSFER') ? 'selected' : ''}>${escapeHtml(a.name)} (${formatINR(a.balance)})</option>`).join('')}
            </select>
          </div>
          ${type === 'TRANSFER' ? `
            <div><label class="text-[11px] text-slate-400 block mb-1">To Account</label><select name="toAccountId" required class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100">${accounts.map(a => `<option value="${a.id}" ${(editTx ? editTx.toAccountId === a.id : (a.id === preselectAccId || (!preselectAccId && a.type === 'CASH'))) ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join('')}</select></div>
          ` : `
            <div>
              <label class="text-[11px] text-slate-400 block mb-1">Category</label>
              <select name="category" ${type === 'EXPENSE' ? `onchange="PFOS.toggleCustomCategoryInput(this, 'tx-custom-cat-wrap', 'tx-custom-cat-input')"` : ''} class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100">
                ${categories.map(c => `<option value="${escapeHtml(c)}" ${editTx && editTx.category === c ? 'selected' : ''}>${c === 'Other' && type === 'EXPENSE' ? 'Other (+ New Category)' : escapeHtml(c)}</option>`).join('')}
              </select>
            </div>
          `}
        </div>
        ${type === 'EXPENSE' ? `
          <div id="tx-custom-cat-wrap" class="${editTx && editTx.category === 'Other' ? '' : 'hidden'}">
            <label class="text-[11px] text-emerald-400 block mb-1">New Expense Category</label>
            <input id="tx-custom-cat-input" type="text" name="customCategory" placeholder="Enter new category name (e.g. Pets, Education)" class="w-full bg-obsidian border border-emerald-500/40 focus:border-emerald-500 rounded-xl px-3 py-2.5 text-xs text-slate-100 focus:outline-none" />
            <p class="text-[10px] text-slate-400 mt-1">Saved automatically for future Expense &amp; Budget dropdowns.</p>
          </div>
        ` : ''}
        <div class="grid grid-cols-2 gap-3">
          <div><label class="text-[11px] text-slate-400 block mb-1">Merchant / Description</label><input type="text" name="merchant" value="${editTx ? escapeHtml(editTx.merchant) : ''}" placeholder="e.g. Grocery, Salary" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100" /></div>
          <div><label class="text-[11px] text-slate-400 block mb-1">Method</label><select name="method" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100">${['UPI','CASH','CARD','NETBANKING','AUTO'].map(m => `<option value="${m}" ${editTx && editTx.method === m ? 'selected' : ''}>${m}</option>`).join('')}</select></div>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="text-[11px] text-slate-400 block mb-1">Notes</label><input type="text" name="notes" value="${editTx ? escapeHtml(editTx.notes) : ''}" placeholder="Optional note" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100" /></div>
          <div><label class="text-[11px] text-slate-400 block mb-1">Profile</label><select name="profile" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100">${['PERSONAL','FAMILY','BUSINESS'].map(p => `<option value="${p}" ${editTx && editTx.profile === p ? 'selected' : ''}>${p}</option>`).join('')}</select></div>
        </div>
        <button type="submit" class="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition">${editTx ? 'Update Transaction' : 'Save Transaction'}</button>
      </form>
    `);
  }

  function openEditTransactionModal(txId) { const tx = state.transactions.find(t => t.id === txId); if (tx) openTransactionModal(tx.type, '', tx); }
  async function addTransactionRecord(tx) {
    const toAcc = tx.toAccountId ? state.accounts.find(a => a.id === tx.toAccountId) : null;
    if (tx.type === 'TRANSFER' && toAcc && toAcc.type === 'CASH') tx.isAtm = true;
    applyBalanceImpact(tx, 1);
    state.transactions.unshift(tx);
    await persistState();
    renderCurrentView();
  }
  async function submitTransaction(e, editId = '') {
    e.preventDefault();
    const fd = new FormData(e.target), type = fd.get('type'), amount = Number(fd.get('amount')), accountId = fd.get('accountId'), toAccountId = fd.get('toAccountId') || null;
    if (type === 'TRANSFER' && accountId === toAccountId) return showToast('Select two different accounts.', 'warning');
    if (type === 'EXPENSE' && fd.get('category') === 'Other' && !(fd.get('customCategory') || '').trim() && !editId) {
      return showToast('Please enter a new category name.', 'warning');
    }
    const resolvedCategory = type === 'EXPENSE'
      ? resolveExpenseCategoryFromForm(fd, 'Other')
      : (fd.get('category') || (type === 'TRANSFER' ? 'Transfer' : 'Other'));
    if (editId) {
      const idx = state.transactions.findIndex(t => t.id === editId);
      if (idx === -1) return;
      const oldTx = state.transactions[idx];
      applyBalanceImpact(oldTx, -1);
      const toAcc = toAccountId ? state.accounts.find(a => a.id === toAccountId) : null;
      const updatedTx = { ...oldTx, profile: fd.get('profile') || 'PERSONAL', amount, accountId, toAccountId, category: resolvedCategory || oldTx.category, merchant: fd.get('merchant') || resolvedCategory || type, method: fd.get('method') || 'UPI', notes: fd.get('notes') || '', date: fd.get('date') || oldTx.date, isAtm: type === 'TRANSFER' && toAcc && toAcc.type === 'CASH' };
      applyBalanceImpact(updatedTx, 1);
      state.transactions[idx] = updatedTx;
      await persistState(); closeModal(); renderCurrentView(); showToast('Transaction updated.');
    } else {
      const now = new Date();
      await addTransactionRecord({ id: uid('tx'), profile: fd.get('profile') || 'PERSONAL', type, amount, accountId, toAccountId, category: resolvedCategory, merchant: fd.get('merchant') || resolvedCategory || type, method: fd.get('method') || 'UPI', notes: fd.get('notes') || '', date: fd.get('date') || todayISO(), time: `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`, source: 'MANUAL' });
      closeModal(); showToast('Transaction saved.');
    }
  }
  async function deleteTransaction(txId) {
    const idx = state.transactions.findIndex(t => t.id === txId);
    if (idx === -1) return;
    applyBalanceImpact(state.transactions[idx], -1);
    state.transactions.splice(idx, 1);
    await persistState(); renderCurrentView(); showToast('Transaction deleted.', 'info');
  }

  // ==================== ENHANCED LOAN PAYMENT MODAL (AMOUNT + ACCOUNT + METHOD + DATE) ====================
  function openSettleLoanModal(loanId) {
    const l = state.loans.find(x => x.id === loanId);
    if (!l) return;
    const isLent = l.direction === 'LENT';
    const eligibleAccounts = state.accounts.filter(a => a.type !== 'DEBIT_CARD' && a.type !== 'CREDIT_CARD');

    openModal(`
      <div class="flex items-center justify-between mb-3">
        <h3 class="text-sm font-semibold">${isLent ? 'Record Payment Received' : 'Record Payment Paid'}</h3>
        <button onclick="PFOS.closeModal()" class="p-1 text-slate-400"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-3 rounded-xl bg-obsidian/70 border border-slate-800 mb-3 flex items-center justify-between text-xs">
        <div>
          <p class="font-semibold text-slate-100">${escapeHtml(l.person)}</p>
          <p class="text-[11px] text-slate-400">${isLent ? 'Money Lent' : 'Money Borrowed'} · Principal ${formatINR(l.principal)}</p>
        </div>
        <div class="text-right tabular-nums">
          <p class="text-[10px] text-slate-400">Remaining</p>
          <p class="text-sm font-bold ${isLent ? 'text-emerald-400' : 'text-rose-400'}">${formatINR(l.outstanding)}</p>
        </div>
      </div>

      <form onsubmit="PFOS.submitLoanPayment(event, '${loanId}')" class="space-y-3">
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="text-[11px] text-slate-400 block mb-1">Amount ${isLent ? 'Received' : 'Paid'} (₹)</label>
            <input type="number" name="amount" required min="1" max="${l.outstanding}" step="any" value="${l.outstanding}"
              class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-100 tabular-nums" />
          </div>
          <div>
            <label class="text-[11px] text-slate-400 block mb-1">Date</label>
            <input type="date" name="date" required value="${todayISO()}"
              class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100" />
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="text-[11px] text-slate-400 block mb-1">${isLent ? 'Deposit Into Account' : 'Pay From Account'}</label>
            <select name="accountId" required class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100">
              ${eligibleAccounts.map(a => `<option value="${a.id}">${escapeHtml(a.name)} (${formatINR(a.balance)})</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="text-[11px] text-slate-400 block mb-1">Payment Method</label>
            <select name="method" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100">
              <option value="UPI">UPI</option>
              <option value="CASH">Cash</option>
              <option value="NETBANKING">Bank Transfer</option>
              <option value="CARD">Card</option>
            </select>
          </div>
        </div>

        <div>
          <label class="text-[11px] text-slate-400 block mb-1">Notes (Optional)</label>
          <input type="text" name="notes" placeholder="e.g. Part payment via GPay" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100" />
        </div>

        <button type="submit" class="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition">
          Confirm ${isLent ? 'Receipt' : 'Payment'}
        </button>
      </form>
    `);
  }

  async function submitLoanPayment(e, loanId) {
    e.preventDefault();
    const l = state.loans.find(x => x.id === loanId);
    if (!l) return;
    const fd = new FormData(e.target);
    const amt = Number(fd.get('amount'));
    const accountId = fd.get('accountId');
    const method = fd.get('method') || 'UPI';
    const date = fd.get('date') || todayISO();
    const notes = fd.get('notes') || '';

    if (amt <= 0 || amt > l.outstanding) {
      return showToast('Enter a valid amount up to the outstanding balance.', 'warning');
    }

    const chosenAcc = state.accounts.find(a => a.id === accountId);
    if (!chosenAcc) return showToast('Please select a valid account.', 'error');

    // Update loan outstanding balance
    l.outstanding = Math.max(0, Number(l.outstanding) - amt);

    // Create linked transaction & automatically update chosen account balance
    const now = new Date();
    await addTransactionRecord({
      id: uid('tx'),
      profile: l.profile || 'PERSONAL',
      type: l.direction === 'LENT' ? 'INCOME' : 'EXPENSE',
      amount: amt,
      accountId: chosenAcc.id,
      toAccountId: null,
      category: 'Loan Settlement',
      merchant: `${l.direction === 'LENT' ? 'Received from' : 'Paid to'} ${l.person}`,
      method,
      date,
      time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
      source: 'MANUAL',
      notes
    });

    closeModal();
    showToast(`${l.direction === 'LENT' ? 'Received' : 'Paid'} ${formatINR(amt)} (${chosenAcc.name}).`);
  }

  // ==================== OTHER CRUD MODALS ====================
  function openAddAccountModal(editAcc = null) {
    const accType = editAcc ? editAcc.type : 'BANK';
    const isCC = accType === 'CREDIT_CARD';
    const isBank = accType === 'BANK';
    openModal(`
      <div class="flex items-center justify-between mb-3"><h3 class="text-sm font-semibold">${editAcc ? 'Edit Account' : 'Add Account'}</h3><button onclick="PFOS.closeModal()" class="p-1 text-slate-400"><i data-lucide="x" class="w-4 h-4"></i></button></div>
      <form onsubmit="PFOS.submitAccount(event, '${editAcc ? editAcc.id : ''}')" class="space-y-3">
        <div class="grid grid-cols-2 gap-3">
          <div><label class="text-[11px] text-slate-400 block mb-1">Type</label><select name="type" onchange="document.getElementById('cc-extra-fields').classList.toggle('hidden', this.value !== 'CREDIT_CARD'); document.getElementById('bank-interest-fields').classList.toggle('hidden', this.value !== 'BANK');" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100">${[['BANK','Bank Account'],['CASH','Cash'],['WALLET','Digital Wallet'],['CREDIT_CARD','Credit Card'],['DEBIT_CARD','Debit Card']].map(([v,l]) => `<option value="${v}" ${accType===v?'selected':''}>${l}</option>`).join('')}</select></div>
          <div><label class="text-[11px] text-slate-400 block mb-1">Profile</label><select name="profile" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100">${['PERSONAL','FAMILY','BUSINESS'].map(p => `<option value="${p}" ${editAcc && editAcc.profile===p?'selected':''}>${p}</option>`).join('')}</select></div>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="text-[11px] text-slate-400 block mb-1">Name</label><input type="text" name="name" required value="${editAcc ? escapeHtml(editAcc.name) : ''}" placeholder="e.g. HDFC Savings" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100" /></div>
          <div><label class="text-[11px] text-slate-400 block mb-1">Bank / Provider</label><input type="text" name="bankName" value="${editAcc ? escapeHtml(editAcc.bankName) : ''}" placeholder="e.g. HDFC Bank" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100" /></div>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="text-[11px] text-slate-400 block mb-1">Balance / Due (₹)</label><input type="number" name="balance" value="${editAcc ? editAcc.balance : 0}" step="any" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100" /></div>
          <div><label class="text-[11px] text-slate-400 block mb-1">Last 4 Digits</label><input type="text" name="masked" maxlength="6" value="${editAcc ? escapeHtml(editAcc.masked) : ''}" placeholder="1234" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100" /></div>
        </div>
        <div id="bank-interest-fields" class="${isBank ? '' : 'hidden'} space-y-2.5 pt-2.5 border-t border-slate-800">
          <p class="text-[11px] font-semibold text-emerald-400">Auto Compound Interest (Optional)</p>
          <div class="grid grid-cols-3 gap-2">
            <div><label class="text-[10px] text-slate-400 block mb-1">Annual Rate (%)</label><input type="number" name="interestRate" value="${editAcc && editAcc.interestRate ? editAcc.interestRate : ''}" min="0" max="100" step="0.01" placeholder="e.g. 5.5" class="w-full bg-obsidian border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-slate-100" /></div>
            <div><label class="text-[10px] text-slate-400 block mb-1">Credit Cycle</label><select name="interestFreq" class="w-full bg-obsidian border border-slate-700 rounded-xl px-2 py-2 text-xs text-slate-100">${[['NONE','None'],['DAILY','Daily (Next Day)'],['MONTHLY','Monthly'],['ANNUALLY','Annually']].map(([v,l]) => `<option value="${v}" ${(editAcc?.interestFreq || 'NONE') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
            <div><label class="text-[10px] text-slate-400 block mb-1">Last Credited</label><input type="date" name="lastInterestDate" value="${editAcc && editAcc.lastInterestDate ? editAcc.lastInterestDate : todayISO()}" class="w-full bg-obsidian border border-slate-700 rounded-xl px-2 py-2 text-xs text-slate-100" /></div>
          </div>
          <label class="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
            <input type="checkbox" name="autoInterestLog" ${editAcc ? (editAcc.autoInterestLog !== false ? 'checked' : '') : 'checked'} class="w-3.5 h-3.5 accent-emerald-500" />
            <span>Log auto-credited interest in Transactions</span>
          </label>
        </div>
        <div id="cc-extra-fields" class="${isCC ? '' : 'hidden'} space-y-2 pt-2.5 border-t border-slate-800">
          <div class="grid grid-cols-3 gap-2">
            <div><label class="text-[10px] text-slate-400 block mb-1">Credit Limit</label><input type="number" name="creditLimit" value="${editAcc ? editAcc.creditLimit : 50000}" class="w-full bg-obsidian border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-slate-100" /></div>
            <div><label class="text-[10px] text-slate-400 block mb-1">Stmt Day (1–31)</label><input type="number" name="statementDay" value="${editAcc ? editAcc.statementDay : 15}" min="1" max="31" class="w-full bg-obsidian border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-slate-100" /></div>
            <div><label class="text-[10px] text-slate-400 block mb-1">Due Day (1–31)</label><input type="number" name="dueDay" value="${editAcc ? editAcc.dueDay : 5}" min="1" max="31" class="w-full bg-obsidian border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-slate-100" /></div>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center">
            <div>
              <label class="text-[10px] text-slate-400 block mb-1">Reminder Option</label>
              <select name="ccReminderType" class="w-full bg-obsidian border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-slate-100">
                ${[['DUE','Due Date Only'],['STATEMENT','Statement Date Only'],['BOTH','Both Due & Statement'],['NONE','No Reminder']].map(([v,l]) => `<option value="${v}" ${(editAcc?.ccReminderType || 'DUE') === v ? 'selected' : ''}>${l}</option>`).join('')}
              </select>
            </div>
            <p class="text-[10px] text-slate-500 sm:pt-4">Days 29–31 adjust automatically in shorter months like Feb.</p>
          </div>
        </div>
        <button type="submit" class="w-full py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs">${editAcc ? 'Update Account' : 'Save Account'}</button>
      </form>
    `);
  }
  function openEditAccountModal(id) { const a = state.accounts.find(x => x.id === id); if (a) openAddAccountModal(a); }
  async function submitAccount(e, editId = '') {
    e.preventDefault();
    const fd = new FormData(e.target);
    const type = fd.get('type');
    const clampDay = (v, fb) => Math.min(31, Math.max(1, Number(v || fb)));
    const payload = {
      profile: fd.get('profile'),
      type,
      name: fd.get('name'),
      bankName: fd.get('bankName'),
      masked: fd.get('masked'),
      balance: round2(Number(fd.get('balance') || 0)),
      creditLimit: Number(fd.get('creditLimit') || 0),
      statementDay: clampDay(fd.get('statementDay'), 15),
      dueDay: clampDay(fd.get('dueDay'), 5),
      ccReminderType: fd.get('ccReminderType') || 'DUE',
      interestRate: type === 'BANK' ? Math.max(0, Number(fd.get('interestRate') || 0)) : 0,
      interestFreq: type === 'BANK' ? (fd.get('interestFreq') || 'NONE') : 'NONE',
      lastInterestDate: type === 'BANK' ? (fd.get('lastInterestDate') || todayISO()) : '',
      autoInterestLog: type === 'BANK' ? fd.get('autoInterestLog') === 'on' : true
    };
    if (editId) { const i = state.accounts.findIndex(x => x.id === editId); if (i !== -1) state.accounts[i] = { ...state.accounts[i], ...payload }; showToast('Account updated.'); }
    else { state.accounts.push({ id: uid('acc'), ...payload }); showToast('Account added.'); }
    await persistState();
    await processAutoInterest(true);
    closeModal(); renderCurrentView();
  }
  async function deleteAccount(id) {
    if (state.accounts.length <= 1) return showToast('At least one account is required.', 'warning');
    state.accounts = state.accounts.filter(a => a.id !== id);
    await persistState(); renderCurrentView(); showToast('Account removed.', 'info');
  }

  function openAddLoanModal(editLoan = null) {
    openModal(`
      <div class="flex items-center justify-between mb-3"><h3 class="text-sm font-semibold">${editLoan ? 'Edit Loan' : 'Add Loan'}</h3><button onclick="PFOS.closeModal()" class="p-1 text-slate-400"><i data-lucide="x" class="w-4 h-4"></i></button></div>
      <form onsubmit="PFOS.submitLoan(event, '${editLoan ? editLoan.id : ''}')" class="space-y-3">
        <select name="direction" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100"><option value="LENT" ${editLoan && editLoan.direction==='LENT'?'selected':''}>Money Lent</option><option value="BORROWED" ${editLoan && editLoan.direction==='BORROWED'?'selected':''}>Money Borrowed</option></select>
        <input type="text" name="person" required value="${editLoan ? escapeHtml(editLoan.person) : ''}" placeholder="Person / Institution Name" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100" />
        <div class="grid grid-cols-2 gap-3">
          <div><label class="text-[10px] text-slate-400">Principal (₹)</label><input type="number" name="principal" required min="1" value="${editLoan ? editLoan.principal : ''}" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100" /></div>
          <div><label class="text-[10px] text-slate-400">Outstanding (₹)</label><input type="number" name="outstanding" min="0" value="${editLoan ? editLoan.outstanding : ''}" placeholder="Same as principal" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100" /></div>
        </div>
        <input type="date" name="dueDate" value="${editLoan ? editLoan.dueDate : daysAgoISO(-30)}" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100" />
        <button type="submit" class="w-full py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs">${editLoan ? 'Update Loan' : 'Save Loan'}</button>
      </form>
    `);
  }
  function openEditLoanModal(id) { const l = state.loans.find(x => x.id === id); if (l) openAddLoanModal(l); }
  async function submitLoan(e, editId = '') {
    e.preventDefault();
    const fd = new FormData(e.target), principal = Number(fd.get('principal')), outVal = fd.get('outstanding'), outstanding = outVal !== '' ? Number(outVal) : principal;
    const payload = { direction: fd.get('direction'), person: fd.get('person'), principal, outstanding, dueDate: fd.get('dueDate') };
    if (editId) { const i = state.loans.findIndex(x => x.id === editId); if (i !== -1) state.loans[i] = { ...state.loans[i], ...payload }; showToast('Loan updated.'); }
    else { state.loans.push({ id: uid('ln'), profile: 'PERSONAL', ...payload }); showToast('Loan saved.'); }
    await persistState(); closeModal(); renderCurrentView();
  }
  async function deleteLoan(id) { state.loans = state.loans.filter(x => x.id !== id); await persistState(); renderCurrentView(); showToast('Loan deleted.', 'info'); }

  function openAddRecurringModal(editRule = null) {
    const accounts = state.accounts.filter(a => a.type !== 'DEBIT_CARD');
    openModal(`
      <div class="flex items-center justify-between mb-3"><h3 class="text-sm font-semibold">${editRule ? 'Edit Recurring Rule' : 'Add Recurring Rule'}</h3><button onclick="PFOS.closeModal()" class="p-1 text-slate-400"><i data-lucide="x" class="w-4 h-4"></i></button></div>
      <form onsubmit="PFOS.submitRecurring(event, '${editRule ? editRule.id : ''}')" class="space-y-3">
        <div class="grid grid-cols-2 gap-3">
          <div><label class="text-[11px] text-slate-400 block mb-1">Type</label><select name="type" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100"><option value="EXPENSE" ${editRule && editRule.type === 'EXPENSE' ? 'selected' : ''}>Expense</option><option value="INCOME" ${editRule && editRule.type === 'INCOME' ? 'selected' : ''}>Income</option></select></div>
          <div><label class="text-[11px] text-slate-400 block mb-1">Frequency</label><select name="frequency" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100">${['DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY'].map(f => `<option value="${f}" ${(editRule ? editRule.frequency : 'MONTHLY') === f ? 'selected' : ''}>${f}</option>`).join('')}</select></div>
        </div>
        <input type="text" name="title" required value="${editRule ? escapeHtml(editRule.title) : ''}" placeholder="Title (e.g. Monthly Rent, Salary)" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100" />
        <div class="grid grid-cols-2 gap-3">
          <div><label class="text-[11px] text-slate-400 block mb-1">Amount (₹)</label><input type="number" name="amount" required min="1" step="any" value="${editRule ? editRule.amount : ''}" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100" /></div>
          <div><label class="text-[11px] text-slate-400 block mb-1">Next Run Date</label><input type="date" name="nextRunDate" required value="${editRule ? editRule.nextRunDate : todayISO()}" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100" /></div>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="text-[11px] text-slate-400 block mb-1">Account</label><select name="accountId" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100">${accounts.map(a => `<option value="${a.id}" ${editRule && editRule.accountId === a.id ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join('')}</select></div>
          <div><label class="text-[11px] text-slate-400 block mb-1">Category</label><input type="text" name="category" value="${editRule ? escapeHtml(editRule.category) : 'Rent'}" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100" /></div>
        </div>
        <button type="submit" class="w-full py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs">${editRule ? 'Update Rule' : 'Save Rule'}</button>
      </form>
    `);
  }
  function openEditRecurringModal(id) { const r = state.recurringRules.find(x => x.id === id); if (r) openAddRecurringModal(r); }
  async function submitRecurring(e, editId = '') {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = { type: fd.get('type'), frequency: fd.get('frequency'), title: fd.get('title'), amount: Number(fd.get('amount')), nextRunDate: fd.get('nextRunDate'), accountId: fd.get('accountId'), category: fd.get('category') || 'Recurring', method: 'AUTO', active: true };
    if (editId) { const i = state.recurringRules.findIndex(x => x.id === editId); if (i !== -1) state.recurringRules[i] = { ...state.recurringRules[i], ...payload }; showToast('Recurring rule updated.'); }
    else { state.recurringRules.push({ id: uid('rec'), profile: 'PERSONAL', lastRunDate: '', ...payload }); showToast('Recurring rule added.'); }
    await persistState(); closeModal(); renderCurrentView();
  }
  async function deleteRecurring(id) { state.recurringRules = state.recurringRules.filter(x => x.id !== id); await persistState(); renderCurrentView(); showToast('Rule deleted.', 'info'); }

  async function payObligation(obId) {
    const ob = state.obligations.find(o => o.id === obId); if (!ob || ob.paidThisMonth) return;
    const bank = state.accounts.find(a => a.type === 'BANK') || state.accounts[0];
    ob.paidThisMonth = true;
    if (ob.kind === 'EMI' && ob.remainingMonths > 0) ob.remainingMonths -= 1;
    await addTransactionRecord({ id: uid('tx'), profile: ob.profile || 'PERSONAL', type: 'EXPENSE', amount: ob.amount, accountId: bank.id, category: ob.kind, merchant: ob.title, method: 'AUTO', date: todayISO(), time: '10:00', source: 'MANUAL' });
    showToast(`Paid ${ob.title} (${formatINR(ob.amount)})`);
  }
  function openAddObligationModal(defaultKind = 'BILL', editOb = null) {
    const kind = editOb ? editOb.kind : defaultKind;
    openModal(`
      <div class="flex items-center justify-between mb-3"><h3 class="text-sm font-semibold">${editOb ? 'Edit Obligation' : 'Add EMI / Bill / Subscription'}</h3><button onclick="PFOS.closeModal()" class="p-1 text-slate-400"><i data-lucide="x" class="w-4 h-4"></i></button></div>
      <form onsubmit="PFOS.submitObligation(event, '${editOb ? editOb.id : ''}')" class="space-y-3">
        <select name="kind" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100">${['EMI','BILL','SUBSCRIPTION','RENT','INSURANCE'].map(k => `<option value="${k}" ${kind===k?'selected':''}>${k}</option>`).join('')}</select>
        <input type="text" name="title" required value="${editOb ? escapeHtml(editOb.title) : ''}" placeholder="Title" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100" />
        <div class="grid grid-cols-2 gap-3">
          <input type="number" name="amount" required min="1" value="${editOb ? editOb.amount : ''}" placeholder="Amount (₹)" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100" />
          <input type="number" name="dueDay" required min="1" max="31" value="${editOb ? editOb.dueDay : 10}" placeholder="Due Day (1-31)" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100" />
        </div>
        <div class="grid grid-cols-2 gap-3">
          <input type="number" name="remainingMonths" value="${editOb && editOb.remainingMonths != null ? editOb.remainingMonths : ''}" placeholder="Remaining Months (EMI)" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100" />
          <label class="flex items-center gap-2 text-xs text-slate-300 px-2"><input type="checkbox" name="paidThisMonth" ${editOb && editOb.paidThisMonth ? 'checked' : ''} /> Paid this month</label>
        </div>
        <button type="submit" class="w-full py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs">${editOb ? 'Update' : 'Save'}</button>
      </form>
    `);
  }
  function openEditObligationModal(id) { const o = state.obligations.find(x => x.id === id); if (o) openAddObligationModal(o.kind, o); }
  async function submitObligation(e, editId = '') {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = { kind: fd.get('kind'), title: fd.get('title'), amount: Number(fd.get('amount')), dueDay: Number(fd.get('dueDay')), remainingMonths: fd.get('remainingMonths') !== '' ? Number(fd.get('remainingMonths')) : null, frequency: 'MONTHLY', paidThisMonth: fd.get('paidThisMonth') === 'on' };
    if (editId) { const i = state.obligations.findIndex(x => x.id === editId); if (i !== -1) state.obligations[i] = { ...state.obligations[i], ...payload }; showToast('Updated.'); }
    else { state.obligations.push({ id: uid('ob'), profile: 'PERSONAL', ...payload }); showToast('Added.'); }
    await persistState(); closeModal(); renderCurrentView();
  }
  async function deleteObligation(id) { state.obligations = state.obligations.filter(x => x.id !== id); await persistState(); renderCurrentView(); showToast('Deleted.', 'info'); }

  function openAddBudgetModal(editBg = null) {
    const categories = getAllExpenseCategories(editBg ? editBg.category : '');
    openModal(`
      <div class="flex items-center justify-between mb-3"><h3 class="text-sm font-semibold">${editBg ? 'Edit Budget' : 'Add Budget'}</h3><button onclick="PFOS.closeModal()" class="p-1 text-slate-400"><i data-lucide="x" class="w-4 h-4"></i></button></div>
      <form onsubmit="PFOS.submitBudget(event, '${editBg ? editBg.id : ''}')" class="space-y-3">
        <div>
          <label class="text-[11px] text-slate-400 block mb-1">Expense Category</label>
          <select name="category" required onchange="PFOS.toggleCustomCategoryInput(this, 'bg-custom-cat-wrap', 'bg-custom-cat-input')" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100">
            ${categories.map(c => `<option value="${escapeHtml(c)}" ${editBg && editBg.category.toLowerCase() === c.toLowerCase() ? 'selected' : ''}>${c === 'Other' ? 'Other (+ New Category)' : escapeHtml(c)}</option>`).join('')}
          </select>
        </div>
        <div id="bg-custom-cat-wrap" class="${editBg && editBg.category.toLowerCase() === 'other' ? '' : 'hidden'}">
          <label class="text-[11px] text-emerald-400 block mb-1">New Expense Category</label>
          <input id="bg-custom-cat-input" type="text" name="customCategory" placeholder="Enter new category name (e.g. Pets, Education)" class="w-full bg-obsidian border border-emerald-500/40 focus:border-emerald-500 rounded-xl px-3 py-2.5 text-xs text-slate-100 focus:outline-none" />
          <p class="text-[10px] text-slate-400 mt-1">Saved automatically for future Expense &amp; Budget dropdowns.</p>
        </div>
        <div>
          <label class="text-[11px] text-slate-400 block mb-1">Monthly Limit (₹)</label>
          <input type="number" name="limit" required min="100" value="${editBg ? editBg.limit : ''}" placeholder="Monthly Limit (₹)" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100" />
        </div>
        <button type="submit" class="w-full py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs">Save Budget</button>
      </form>
    `);
  }
  function openEditBudgetModal(id) { const b = state.budgets.find(x => x.id === id); if (b) openAddBudgetModal(b); }
  async function submitBudget(e, editId = '') {
    e.preventDefault();
    const fd = new FormData(e.target);
    if (fd.get('category') === 'Other' && !(fd.get('customCategory') || '').trim() && !editId) {
      return showToast('Please enter a new category name.', 'warning');
    }
    const category = resolveExpenseCategoryFromForm(fd, 'Other');
    const limit = Number(fd.get('limit'));
    const targetProfile = state.activeProfile !== 'ALL' ? state.activeProfile : 'PERSONAL';
    if (editId) {
      const i = state.budgets.findIndex(x => x.id === editId);
      if (i !== -1) state.budgets[i] = { ...state.budgets[i], category, limit };
      showToast('Budget updated.');
    } else {
      const existing = state.budgets.find(x => x.profile === targetProfile && (x.category || '').toLowerCase() === category.toLowerCase());
      if (existing) {
        existing.limit = limit;
        showToast(`Updated ${category} budget.`);
      } else {
        state.budgets.push({ id: uid('bg'), profile: targetProfile, category, limit });
        showToast('Budget saved.');
      }
    }
    await persistState(); closeModal(); renderCurrentView();
  }
  async function deleteBudget(id) { state.budgets = state.budgets.filter(x => x.id !== id); await persistState(); renderCurrentView(); showToast('Budget deleted.', 'info'); }

  function openAddGoalModal(editGl = null) {
    openModal(`
      <div class="flex items-center justify-between mb-3"><h3 class="text-sm font-semibold">${editGl ? 'Edit Goal' : 'Add Goal'}</h3><button onclick="PFOS.closeModal()" class="p-1 text-slate-400"><i data-lucide="x" class="w-4 h-4"></i></button></div>
      <form onsubmit="PFOS.submitGoal(event, '${editGl ? editGl.id : ''}')" class="space-y-3">
        <input type="text" name="title" required value="${editGl ? escapeHtml(editGl.title) : ''}" placeholder="Goal Title" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100" />
        <div class="grid grid-cols-2 gap-3">
          <div><label class="text-[10px] text-slate-400">Target (₹)</label><input type="number" name="target" required min="100" value="${editGl ? editGl.target : ''}" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100" /></div>
          <div><label class="text-[10px] text-slate-400">Saved (₹)</label><input type="number" name="saved" min="0" value="${editGl ? editGl.saved : 0}" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100" /></div>
        </div>
        <button type="submit" class="w-full py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs">Save Goal</button>
      </form>
    `);
  }
  function openEditGoalModal(id) { const g = state.goals.find(x => x.id === id); if (g) openAddGoalModal(g); }
  async function submitGoal(e, editId = '') {
    e.preventDefault();
    const fd = new FormData(e.target), payload = { title: fd.get('title'), target: Number(fd.get('target')), saved: Number(fd.get('saved') || 0) };
    if (editId) { const i = state.goals.findIndex(x => x.id === editId); if (i !== -1) state.goals[i] = { ...state.goals[i], ...payload }; showToast('Goal updated.'); }
    else { state.goals.push({ id: uid('gl'), profile: 'PERSONAL', ...payload }); showToast('Goal saved.'); }
    await persistState(); closeModal(); renderCurrentView();
  }
  async function contributeGoal(id) { const g = state.goals.find(x => x.id === id); if (!g) return; g.saved = Math.min(g.target, Number(g.saved) + 1000); await persistState(); renderCurrentView(); showToast(`Added ₹1,000 toward ${g.title}`); }
  async function deleteGoal(id) { state.goals = state.goals.filter(x => x.id !== id); await persistState(); renderCurrentView(); showToast('Goal deleted.', 'info'); }

  function syncInvestmentModalFields(source = '') {
    const form = document.getElementById('investment-form');
    if (!form) return;
    const type = form.assetType.value;
    const isSavings = type === 'SAVINGS';
    const bankWrap = document.getElementById('inv-bank-wrap');
    const currWrap = document.getElementById('inv-curr-wrap');
    const principalLabel = document.getElementById('inv-principal-label');
    const principalHint = document.getElementById('inv-principal-hint');
    const bankSelect = form.linkedAccountId;
    const investedInput = form.invested;
    const currInput = form.currentValue;

    if (bankWrap) bankWrap.classList.toggle('hidden', !isSavings);

    const selectedBankId = isSavings && bankSelect ? bankSelect.value : '';
    const linkedAcc = selectedBankId ? state.accounts.find(a => a.id === selectedBankId) : null;

    if (source === 'type' && !form.dataset.isEdit) {
      form.compoundingFreq.value = isSavings ? 'DAILY' : 'NONE';
      if (!form.dataset.dateEdited) {
        form.nextCreditDate.value = isSavings ? addDaysISO(todayISO(), 1) : todayISO();
      }
    }

    if (source === 'freq' && !form.dataset.isEdit && !form.dataset.dateEdited) {
      const f = form.compoundingFreq.value;
      form.nextCreditDate.value = f === 'DAILY'
        ? addDaysISO(todayISO(), 1)
        : f === 'MONTHLY'
          ? addFrequencyToDate(todayISO(), 'MONTHLY')
          : f === 'ANNUALLY'
            ? addFrequencyToDate(todayISO(), 'YEARLY')
            : todayISO();
    }

    if (linkedAcc) {
      if (source === 'bank' || (!form.dataset.isEdit && !form.dataset.nameEdited)) {
        form.name.value = linkedAcc.name;
      }
      investedInput.value = Number(linkedAcc.balance || 0);
      investedInput.readOnly = true;
      investedInput.classList.add('opacity-80');
      if (principalLabel) principalLabel.textContent = 'Principal (Bank Balance ₹)';
      if (principalHint) principalHint.classList.remove('hidden');
      if (currInput) currInput.value = Number(linkedAcc.balance || 0);
    } else {
      investedInput.readOnly = false;
      investedInput.classList.remove('opacity-80');
      if (principalLabel) principalLabel.textContent = isSavings ? 'Principal Amount (₹)' : 'Principal / Invested (₹)';
      if (principalHint) principalHint.classList.add('hidden');
      if (isSavings && currInput) currInput.value = investedInput.value;
    }

    const hideCurr = isSavings;
    if (currWrap) currWrap.classList.toggle('hidden', hideCurr);
    if (currInput) currInput.required = !hideCurr;

    updateInvestmentPreview();
  }

  function updateInvestmentPreview() {
    const form = document.getElementById('investment-form');
    const box = document.getElementById('inv-interest-preview');
    if (!form || !box) return;
    const isSavings = form.assetType?.value === 'SAVINGS';
    const principal = isSavings
      ? Number(form.invested?.value || 0)
      : Number(form.currentValue?.value || form.invested?.value || 0);
    const rate = Number(form.interestRate?.value || 0);
    const freq = form.compoundingFreq?.value || 'NONE';
    const creditDate = form.nextCreditDate?.value || addDaysISO(todayISO(), 1);
    if (principal <= 0 || rate <= 0 || freq === 'NONE') {
      box.classList.add('hidden');
      return;
    }
    const est = estimateCompoundInterest(principal, rate, freq);
    box.classList.remove('hidden');
    const perPeriod = freq === 'DAILY'
      ? `${formatINR(est.daily, true)} / day (starts ${creditDate})`
      : freq === 'MONTHLY'
        ? `${formatINR(est.monthly, true)} / month (starts ${creditDate})`
        : `${formatINR(est.annual, true)} / year (starts ${creditDate})`;
    box.innerHTML = `
      <div class="flex items-center justify-between text-[11px]">
        <span class="text-slate-400">Est. Interest Credit</span>
        <span class="font-semibold text-emerald-300 tabular-nums">${perPeriod}</span>
      </div>
      <div class="flex items-center justify-between text-[11px] mt-1">
        <span class="text-slate-400">1-Year Compounded Value</span>
        <span class="font-semibold text-slate-100 tabular-nums">${formatINR(est.oneYearTotal, true)}</span>
      </div>
    `;
  }

  function openAddInvestmentModal(editInv = null) {
    const assetOptions = ['SAVINGS','FD','RD','PPF','EPF','NPS','SIP','MUTUAL_FUND','STOCK','GOLD'];
    const bankAccounts = (state.accounts || []).filter(a => a.type === 'BANK');
    const defaultType = editInv ? editInv.assetType : 'SAVINGS';
    const defaultLinkedId = editInv
      ? (editInv.linkedAccountId || '')
      : (defaultType === 'SAVINGS' && bankAccounts.length ? bankAccounts[0].id : '');
    const defaultFreq = editInv ? (editInv.compoundingFreq || 'NONE') : (defaultType === 'SAVINGS' ? 'DAILY' : 'NONE');
    const defaultCreditDate = editInv
      ? (editInv.nextCreditDate || getNextInterestCreditDate(editInv.lastInterestDate || editInv.updated || todayISO(), defaultFreq) || addDaysISO(todayISO(), 1))
      : addDaysISO(todayISO(), 1);
    const linkedAcc = defaultLinkedId ? bankAccounts.find(a => a.id === defaultLinkedId) : null;
    const defaultName = editInv ? editInv.name : (linkedAcc ? linkedAcc.name : '');
    const defaultInvested = editInv ? (linkedAcc ? linkedAcc.balance : editInv.invested) : (linkedAcc ? linkedAcc.balance : '');

    openModal(`
      <div class="flex items-center justify-between mb-3"><h3 class="text-sm font-semibold">${editInv ? 'Edit Savings / Investment' : 'Add Savings / Investment'}</h3><button onclick="PFOS.closeModal()" class="p-1 text-slate-400"><i data-lucide="x" class="w-4 h-4"></i></button></div>
      <form id="investment-form" data-is-edit="${editInv ? '1' : ''}" onsubmit="PFOS.submitInvestment(event, '${editInv ? editInv.id : ''}')" class="space-y-3">
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="text-[10px] text-slate-400 block mb-1">Type</label>
            <select name="assetType" onchange="PFOS.syncInvestmentModalFields('type')" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100">${assetOptions.map(t => `<option value="${t}" ${defaultType===t?'selected':''}>${t === 'SAVINGS' ? 'SAVINGS (Interest)' : t}</option>`).join('')}</select>
          </div>
          <div>
            <label class="text-[10px] text-slate-400 block mb-1">Label / Name</label>
            <input type="text" name="name" required oninput="this.form.dataset.nameEdited='1'" value="${escapeHtml(defaultName)}" placeholder="e.g. Daily Savings 5.5%" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100" />
          </div>
        </div>
        <div id="inv-bank-wrap" class="${defaultType === 'SAVINGS' ? '' : 'hidden'}">
          <label class="text-[10px] text-slate-400 block mb-1">Bank Account (Uses Current Balance as Principal)</label>
          <select name="linkedAccountId" onchange="PFOS.syncInvestmentModalFields('bank')" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100">
            ${bankAccounts.map(a => `<option value="${a.id}" ${defaultLinkedId === a.id ? 'selected' : ''}>${escapeHtml(a.name)} (${formatINR(a.balance)})</option>`).join('')}
            <option value="" ${!defaultLinkedId ? 'selected' : ''}>Custom / Standalone Savings</option>
          </select>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label id="inv-principal-label" class="text-[10px] text-slate-400 block mb-1">${linkedAcc ? 'Principal (Bank Balance ₹)' : 'Principal / Invested (₹)'}</label>
            <input type="number" name="invested" required min="0" step="any" ${linkedAcc ? 'readonly' : ''} oninput="if(!this.form.dataset.currEdited) this.form.currentValue.value = this.value; PFOS.updateInvestmentPreview();" value="${defaultInvested}" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100 ${linkedAcc ? 'opacity-80' : ''}" />
            <p id="inv-principal-hint" class="${linkedAcc ? '' : 'hidden'} text-[10px] text-emerald-400/80 mt-1">Auto-taken from bank balance; interest credits directly to this account.</p>
          </div>
          <div id="inv-curr-wrap" class="${defaultType === 'SAVINGS' ? 'hidden' : ''}">
            <label class="text-[10px] text-slate-400 block mb-1">Current Value (₹)</label>
            <input type="number" name="currentValue" ${defaultType === 'SAVINGS' ? '' : 'required'} min="0" step="any" oninput="this.form.dataset.currEdited='1'; PFOS.updateInvestmentPreview();" value="${editInv ? editInv.currentValue : defaultInvested}" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100" />
          </div>
        </div>
        <div class="pt-2.5 border-t border-slate-800 space-y-2.5">
          <p class="text-[11px] font-semibold text-emerald-400">Auto Compound Interest</p>
          <div class="grid grid-cols-3 gap-2">
            <div><label class="text-[10px] text-slate-400 block mb-1">Annual Rate (%)</label><input type="number" name="interestRate" min="0" max="100" step="0.01" oninput="PFOS.updateInvestmentPreview()" value="${editInv && editInv.interestRate ? editInv.interestRate : ''}" placeholder="e.g. 5.5" class="w-full bg-obsidian border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-slate-100" /></div>
            <div><label class="text-[10px] text-slate-400 block mb-1">Frequency</label><select name="compoundingFreq" onchange="PFOS.syncInvestmentModalFields('freq')" class="w-full bg-obsidian border border-slate-700 rounded-xl px-2 py-2 text-xs text-slate-100">${[['NONE','Manual'],['DAILY','Daily (Next Day)'],['MONTHLY','Monthly'],['ANNUALLY','Annually']].map(([v,l]) => `<option value="${v}" ${defaultFreq === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
            <div><label class="text-[10px] text-slate-400 block mb-1">Start / Credit Date</label><input type="date" name="nextCreditDate" onchange="this.form.dataset.dateEdited='1'; PFOS.updateInvestmentPreview();" value="${defaultCreditDate}" class="w-full bg-obsidian border border-slate-700 rounded-xl px-2 py-2 text-xs text-slate-100" /></div>
          </div>
          <div id="inv-interest-preview" class="hidden rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-2.5"></div>
        </div>
        <button type="submit" class="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs">Save</button>
      </form>
    `);
    setTimeout(() => syncInvestmentModalFields('init'), 20);
  }
  function openEditInvestmentModal(id) { const i = state.investments.find(x => x.id === id); if (i) openAddInvestmentModal(i); }
  async function submitInvestment(e, editId = '') {
    e.preventDefault();
    const fd = new FormData(e.target);
    const assetType = fd.get('assetType');
    const linkedAccountId = assetType === 'SAVINGS' ? (fd.get('linkedAccountId') || '') : '';
    const linkedAcc = linkedAccountId ? state.accounts.find(a => a.id === linkedAccountId) : null;
    const invested = linkedAcc ? Number(linkedAcc.balance || 0) : Number(fd.get('invested') || 0);
    const currentValue = (assetType === 'SAVINGS' || linkedAcc)
      ? invested
      : Number(fd.get('currentValue') || invested);
    const interestRate = Math.max(0, Number(fd.get('interestRate') || 0));
    const compoundingFreq = fd.get('compoundingFreq') || 'NONE';
    const nextCreditDate = fd.get('nextCreditDate') || addDaysISO(todayISO(), 1);
    const payload = {
      assetType,
      linkedAccountId,
      name: fd.get('name') || (linkedAcc ? linkedAcc.name : 'Savings'),
      invested,
      currentValue,
      interestRate,
      compoundingFreq,
      nextCreditDate,
      lastInterestDate: editId ? (state.investments.find(x => x.id === editId)?.lastInterestDate || '') : '',
      updated: todayISO()
    };
    if (editId) {
      const i = state.investments.findIndex(x => x.id === editId);
      if (i !== -1) state.investments[i] = { ...state.investments[i], ...payload };
      showToast('Updated.');
    } else {
      const targetProfile = linkedAcc ? linkedAcc.profile : (state.activeProfile !== 'ALL' ? state.activeProfile : 'PERSONAL');
      state.investments.push({ id: uid('inv'), profile: targetProfile, totalInterestEarned: 0, ...payload });
      showToast('Saved.');
    }
    await persistState();
    await processAutoInterest(true);
    closeModal(); renderCurrentView();
  }
  function openAdjustInvestmentModal(id) {
    const inv = state.investments.find(x => x.id === id);
    if (!inv) return;
    const linkedAcc = inv.linkedAccountId ? state.accounts.find(a => a.id === inv.linkedAccountId) : null;
    const liveBal = linkedAcc ? Number(linkedAcc.balance || 0) : Number(inv.currentValue || 0);
    openModal(`
      <div class="flex items-center justify-between mb-3"><h3 class="text-sm font-semibold">Deposit / Withdraw — ${escapeHtml(inv.name)}</h3><button onclick="PFOS.closeModal()" class="p-1 text-slate-400"><i data-lucide="x" class="w-4 h-4"></i></button></div>
      <div class="p-3 rounded-xl bg-obsidian/70 border border-slate-800 mb-3 flex items-center justify-between text-xs tabular-nums">
        <span class="text-slate-400">${linkedAcc ? `Bank Balance (${escapeHtml(linkedAcc.name)})` : 'Current Balance'}</span>
        <span class="font-bold text-emerald-400">${formatINR(liveBal)}</span>
      </div>
      <form onsubmit="PFOS.submitInvestmentAdjust(event, '${inv.id}')" class="space-y-3">
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="text-[11px] text-slate-400 block mb-1">Action</label>
            <select name="action" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100">
              <option value="DEPOSIT">Add / Deposit (+)</option>
              <option value="WITHDRAW">Withdraw (-)</option>
            </select>
          </div>
          <div>
            <label class="text-[11px] text-slate-400 block mb-1">Amount (₹)</label>
            <input type="number" name="amount" required min="0.01" step="any" placeholder="0" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-100" />
          </div>
        </div>
        <button type="submit" class="w-full py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs">Apply Update</button>
      </form>
    `);
  }
  async function submitInvestmentAdjust(e, id) {
    e.preventDefault();
    const inv = state.investments.find(x => x.id === id);
    if (!inv) return;
    const fd = new FormData(e.target);
    const action = fd.get('action');
    const amt = Number(fd.get('amount') || 0);
    if (amt <= 0) return;
    const linkedAcc = inv.linkedAccountId ? state.accounts.find(a => a.id === inv.linkedAccountId) : null;
    const currentBal = linkedAcc ? Number(linkedAcc.balance || 0) : Number(inv.currentValue || 0);

    if (action === 'WITHDRAW') {
      if (amt > currentBal) return showToast('Amount exceeds current balance.', 'warning');
      if (linkedAcc) {
        linkedAcc.balance = round2(currentBal - amt);
        inv.currentValue = linkedAcc.balance;
      } else {
        inv.currentValue = round4(currentBal - amt);
      }
      inv.invested = Math.max(0, round2(Number(inv.invested || 0) - amt));
      showToast(`Withdrew ${formatINR(amt)} from ${inv.name}.`);
    } else {
      if (linkedAcc) {
        linkedAcc.balance = round2(currentBal + amt);
        inv.currentValue = linkedAcc.balance;
      } else {
        inv.currentValue = round4(currentBal + amt);
      }
      inv.invested = round2(Number(inv.invested || 0) + amt);
      showToast(`Added ${formatINR(amt)} to ${inv.name}.`);
    }
    inv.updated = todayISO();
    await persistState(); closeModal(); renderCurrentView();
  }
  async function deleteInvestment(id) { state.investments = state.investments.filter(x => x.id !== id); await persistState(); renderCurrentView(); showToast('Investment deleted.', 'info'); }

  // ==================== VOICE, SMS, HEALTH & RESET ====================
  const VOICE_BANK_ALIASES = [
    ['sbi', 'state bank', 'state bank of india'],
    ['hdfc', 'hdfc bank'],
    ['icici', 'icici bank'],
    ['axis', 'axis bank'],
    ['kotak', 'kotak mahindra', 'kotak bank'],
    ['bob', 'bank of baroda'],
    ['pnb', 'punjab national', 'punjab national bank'],
    ['canara', 'canara bank'],
    ['union', 'union bank'],
    ['indusind', 'indusind bank'],
    ['idfc', 'idfc first'],
    ['yes', 'yes bank'],
    ['gpay', 'google pay'],
    ['phonepe', 'phone pe'],
    ['paytm', 'paytm']
  ];

  function extractVoiceAmount(text) {
    const maskedCleaned = String(text || '').replace(/\b(?:ending|a\/c|acct|account|card|no\.?|last)\s*[x*]*\d{3,6}\b/gi, ' ');
    const currencyMatch = maskedCleaned.match(/(?:₹|rs\.?|inr)\s*(\d+(?:,\d+)*(?:\.\d{1,2})?)/i)
      || maskedCleaned.match(/(\d+(?:,\d+)*(?:\.\d{1,2})?)\s*(?:rs\.?|rupees?|inr|bucks)\b/i);
    if (currencyMatch) return Number(currencyMatch[1].replace(/,/g, ''));
    const verbMatch = maskedCleaned.match(/\b(?:spent|paid|pay|received|got|earned|transferred|transfer|sent|withdrew|withdraw|debited|credited|for|of)\s+(?:₹|rs\.?|inr)?\s*(\d+(?:,\d+)*(?:\.\d{1,2})?)/i);
    if (verbMatch) return Number(verbMatch[1].replace(/,/g, ''));
    const genericMatch = maskedCleaned.match(/\b(\d+(?:,\d+)*(?:\.\d{1,2})?)\b/);
    return genericMatch ? Number(genericMatch[1].replace(/,/g, '')) : 0;
  }

  function findMatchingAccountForText(fragment, methodHint = '') {
    const lower = (fragment || '').toLowerCase();
    if (!lower.trim() || !state || !Array.isArray(state.accounts)) return null;
    const transactable = state.accounts.filter(a => a.type !== 'DEBIT_CARD');
    if (!transactable.length) return null;

    const stopWords = new Set(['bank', 'account', 'acc', 'savings', 'current', 'card', 'wallet', 'lite', 'upi', 'cash', 'in', 'hand', 'my', 'the', 'by', 'from', 'to', 'via', 'using', 'through', 'with', 'for', 'on', 'at', 'of']);

    const resolveDebitLinked = (debitAcc) => {
      const link = (debitAcc.linkedBank || debitAcc.bankName || '').toLowerCase();
      return transactable.find(a => a.type === 'BANK' && (a.name.toLowerCase().includes(link) || a.bankName.toLowerCase().includes(link))) || transactable.find(a => a.type === 'BANK') || transactable[0];
    };

    let bestAcc = null;
    let bestScore = 0;

    state.accounts.forEach((acc) => {
      const nameLower = (acc.name || '').toLowerCase();
      const bankLower = (acc.bankName || '').toLowerCase();
      const maskedLower = (acc.masked || '').toLowerCase();
      const ifscPrefix = (acc.ifsc || '').slice(0, 4).toLowerCase();
      let score = 0;

      if (nameLower && lower.includes(nameLower)) score += 120;
      if (bankLower && bankLower !== 'cash' && lower.includes(bankLower)) score += 100;
      if (maskedLower && maskedLower.length >= 3 && new RegExp(`\\b${maskedLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(lower)) score += 95;
      if (ifscPrefix.length === 4 && new RegExp(`\\b${ifscPrefix}\\b`).test(lower)) score += 50;

      const tokens = new Set(
        `${nameLower} ${bankLower}`.split(/[^a-z0-9]+/).filter(t => t.length >= 2 && !stopWords.has(t))
      );
      tokens.forEach((tok) => {
        if (new RegExp(`\\b${tok}\\b`).test(lower)) score += 45;
      });

      VOICE_BANK_ALIASES.forEach((group) => {
        const accMatchesAlias = group.some(alias => nameLower.includes(alias) || bankLower.includes(alias));
        const textMatchesAlias = group.some(alias => new RegExp(`\\b${alias.replace(/\s+/g, '\\s+')}\\b`).test(lower));
        if (accMatchesAlias && textMatchesAlias) score += 60;
      });

      if (score > 0) {
        if (methodHint === 'CARD' && acc.type === 'CREDIT_CARD' && /\bcredit\b/.test(lower)) score += 25;
        if (methodHint === 'CASH' && acc.type === 'CASH') score += 25;
        if ((methodHint === 'UPI' || methodHint === 'NETBANKING') && acc.type === 'BANK') score += 15;
        if (/\bwallet\b/.test(lower) && acc.type === 'WALLET') score += 25;
      }

      if (score > bestScore) {
        bestScore = score;
        bestAcc = acc;
      }
    });

    if (!bestAcc || bestScore === 0) return null;
    if (bestAcc.type === 'DEBIT_CARD') return resolveDebitLinked(bestAcc);
    return bestAcc;
  }

  function detectVoiceCategory(lower, type) {
    if (type === 'TRANSFER') {
      if (/\b(atm|withdraw|withdrew|withdrawn)\b/.test(lower)) return 'ATM Withdrawal';
      if (/\bcredit\s*card\b/.test(lower)) return 'Credit Card Bill';
      return 'Self Transfer';
    }
    if (type === 'INCOME') {
      if (/\b(salary|paycheck|wage)\b/.test(lower)) return 'Salary';
      if (/\b(freelanc|consult|client)\b/.test(lower)) return 'Freelancing';
      if (/\b(bonus|incentive)\b/.test(lower)) return 'Bonus';
      if (/\b(refund|cashback|reimburs)\b/.test(lower)) return 'Refund';
      if (/\b(interest|dividend)\b/.test(lower)) return 'Interest';
      if (/\bgift\b/.test(lower)) return 'Gift';
      return 'Other Income';
    }
    if (/\b(bill|bills|electricity|water\s*bill|gas\s*bill|broadband|wifi|internet|recharge|mobile|postpaid|prepaid|dth|utility|utilities)\b/.test(lower)) return 'Bills';
    if (/\b(tea|chai|coffee|cafe)\b/.test(lower)) return 'Tea';
    if (/\b(food|lunch|dinner|breakfast|snack|meal|restaurant|zomato|swiggy|grocer|groceries|vegetable|vegetables|fruit|fruits|milk)\b/.test(lower)) return 'Food';
    if (/\b(fuel|petrol|diesel|cng|pump|hpcl|bpcl|iocl)\b/.test(lower)) return 'Fuel';
    if (/\b(rent|landlord|pg)\b/.test(lower)) return 'Rent';
    if (/\b(emi|installment|instalment|loan)\b/.test(lower)) return 'EMI';
    if (/\b(uber|ola|rapido|auto|cab|taxi|metro|bus|train|flight|ticket|toll|parking|transport|travel)\b/.test(lower)) return 'Transport';
    if (/\b(shop|shopping|amazon|flipkart|myntra|clothes|shoes|mall|store|bought|purchase|purchased)\b/.test(lower)) return 'Shopping';
    if (/\b(health|medical|medicine|medicines|pharmacy|doctor|hospital|clinic|gym|lab)\b/.test(lower)) return 'Health';
    if (/\b(movie|movies|netflix|spotify|prime|hotstar|game|concert|entertainment|party)\b/.test(lower)) return 'Entertainment';
    const customMatch = (state?.customExpenseCategories || []).find(c => {
      const esc = c.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return esc && new RegExp(`\\b${esc}\\b`).test(lower);
    });
    if (customMatch) return customMatch;
    return 'Other';
  }

  function parseVoiceCommand(rawText) {
    const text = (rawText || '').trim();
    const amount = extractVoiceAmount(text);
    const lower = text.toLowerCase();
    const transactable = (state?.accounts || []).filter(a => a.type !== 'DEBIT_CARD');
    const bankAcc = transactable.find(a => a.type === 'BANK' && (a.notes || '').toLowerCase().includes('upi'))
      || transactable.find(a => a.type === 'BANK')
      || transactable[0];
    const cashAcc = transactable.find(a => a.type === 'CASH') || transactable[0];
    const walletAcc = transactable.find(a => a.type === 'WALLET');
    const ccAcc = transactable.find(a => a.type === 'CREDIT_CARD');

    // 1. Detect explicit payment method & UPI app
    let explicitMethod = '';
    let upiApp = '';
    if (/\b(gpay|google\s*pay)\b/.test(lower)) { explicitMethod = 'UPI'; upiApp = 'Google Pay'; }
    else if (/\b(phonepe|phone\s*pe)\b/.test(lower)) { explicitMethod = 'UPI'; upiApp = 'PhonePe'; }
    else if (/\bpaytm\b/.test(lower)) { explicitMethod = 'UPI'; upiApp = 'Paytm'; }
    else if (/\bbhim\b/.test(lower)) { explicitMethod = 'UPI'; upiApp = 'BHIM'; }
    else if (/\b(upi|cred|amazon\s*pay)\b/.test(lower)) { explicitMethod = 'UPI'; }
    else if (/\b(credit\s*card|debit\s*card|card|visa|mastercard|rupay|swipe|pos|atm)\b/.test(lower)) { explicitMethod = 'CARD'; }
    else if (/\b(net\s*banking|netbanking|neft|imps|rtgs|bank\s*transfer)\b/.test(lower)) { explicitMethod = 'NETBANKING'; }
    else if (/\b(auto\s*debit|autopay|nach|ecs)\b/.test(lower)) { explicitMethod = 'AUTO'; }
    else if (/\b(cash|cash\s*in\s*hand)\b/.test(lower)) { explicitMethod = 'CASH'; }

    // 2. Detect transaction type
    const hasAtmWithdraw = /\b(atm|withdraw|withdrew|withdrawn|cash\s*withdrawal)\b/.test(lower);
    const hasTransferWord = /\b(transfer|transferred|self\s*transfer)\b/.test(lower);
    const hasCcBillPay = /\bcredit\s*card\s*bill\b/.test(lower) && Boolean(ccAcc);
    const hasIncomeWord = /\b(received|receive|got|earned|salary|bonus|refund|cashback|credited|income|interest|dividend|deposited)\b/.test(lower);

    let type = 'EXPENSE';
    let account = null;
    let toAccount = null;
    let method = explicitMethod || 'CASH';

    if (hasAtmWithdraw) {
      type = 'TRANSFER';
      account = findMatchingAccountForText(lower, 'CARD') || bankAcc;
      if (account && account.type === 'CASH') account = bankAcc;
      toAccount = cashAcc;
      method = explicitMethod || 'CARD';
    } else if (hasCcBillPay) {
      type = 'TRANSFER';
      const fromPart = lower.split(/\bfrom\b/)[1] || lower;
      account = findMatchingAccountForText(fromPart, explicitMethod || 'UPI') || bankAcc;
      toAccount = findMatchingAccountForText('credit card', 'CARD') || ccAcc;
      method = explicitMethod || 'UPI';
    } else if (hasTransferWord) {
      type = 'TRANSFER';
      const parts = lower.split(/\bto\b/);
      if (parts.length >= 2) {
        account = findMatchingAccountForText(parts[0], explicitMethod) || bankAcc;
        toAccount = findMatchingAccountForText(parts.slice(1).join(' to '), explicitMethod) || cashAcc;
      } else {
        account = findMatchingAccountForText(lower, explicitMethod) || bankAcc;
        toAccount = cashAcc;
      }
      method = explicitMethod || 'NETBANKING';
    } else if (hasIncomeWord) {
      type = 'INCOME';
      account = findMatchingAccountForText(lower, explicitMethod);
      if (!account) {
        account = explicitMethod === 'CASH' ? cashAcc : (bankAcc || walletAcc || cashAcc);
      }
      method = explicitMethod || (account?.type === 'CASH' ? 'CASH' : /\bsalary\b/.test(lower) ? 'NETBANKING' : 'UPI');
    } else {
      type = 'EXPENSE';
      account = findMatchingAccountForText(lower, explicitMethod);
      if (!account) {
        if (explicitMethod === 'CASH') account = cashAcc;
        else if (explicitMethod === 'UPI') account = bankAcc || walletAcc || cashAcc;
        else if (explicitMethod === 'NETBANKING') account = bankAcc || cashAcc;
        else if (explicitMethod === 'CARD') account = (/\bcredit\b/.test(lower) && ccAcc) ? ccAcc : (bankAcc || ccAcc || cashAcc);
        else account = cashAcc || bankAcc;
      }
      if (!explicitMethod && account) {
        if (account.type === 'CASH') method = 'CASH';
        else if (account.type === 'CREDIT_CARD') method = 'CARD';
        else if (account.type === 'WALLET' || account.type === 'BANK') method = 'UPI';
      }
    }

    const category = detectVoiceCategory(lower, type);
    const profile = (state?.activeProfile && state.activeProfile !== 'ALL')
      ? state.activeProfile
      : (account?.profile || 'PERSONAL');

    return {
      text,
      amount,
      type,
      accountId: account?.id || transactable[0]?.id || '',
      toAccountId: toAccount?.id || null,
      method,
      upiApp,
      category,
      profile,
      isAtm: type === 'TRANSFER' && toAccount?.type === 'CASH'
    };
  }

  function openVoiceModal() {
    openModal(`
      <div class="flex items-center justify-between mb-3"><h3 class="text-sm font-semibold">Voice Entry</h3><button onclick="PFOS.closeModal()" class="p-1 text-slate-400"><i data-lucide="x" class="w-4 h-4"></i></button></div>
      <p class="text-xs text-slate-400 mb-3">Example: "I spent 200 for bill from HDFC bank by UPI" or "Received 1500 cash from Rahul"</p>
      <button id="voice-mic-btn" onclick="PFOS.startSpeechRecognition()" class="w-full py-2.5 mb-3 rounded-xl bg-violet-500 text-slate-950 font-semibold text-xs">Tap to Speak</button>
      <textarea id="voice-input-text" rows="2" oninput="PFOS.previewVoiceCommand()" placeholder="Or type command..." class="w-full bg-obsidian border border-slate-700 rounded-xl p-3 text-xs text-slate-100 mb-3"></textarea>
      <div id="voice-parsed-preview" class="hidden rounded-xl bg-obsidian/80 border border-slate-800 p-3 mb-3 space-y-2 text-xs"></div>
      <button onclick="PFOS.parseAndLogVoice()" class="w-full py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs">Save Transaction</button>
    `);
  }

  function previewVoiceCommand() {
    const box = document.getElementById('voice-parsed-preview');
    const text = (document.getElementById('voice-input-text')?.value || '').trim();
    if (!box) return;
    if (!text) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }
    const parsed = parseVoiceCommand(text);
    const accounts = state.accounts.filter(a => a.type !== 'DEBIT_CARD');
    const categories = parsed.type === 'INCOME'
      ? INCOME_CATEGORIES
      : parsed.type === 'TRANSFER'
      ? TRANSFER_CATEGORIES
      : getAllExpenseCategories(parsed.category);

    box.classList.remove('hidden');
    box.innerHTML = `
      <div class="flex items-center justify-between text-[11px] text-slate-400 pb-1.5 border-b border-slate-800">
        <span>Detected Preview</span>
        <span class="font-semibold ${parsed.amount > 0 ? 'text-emerald-400' : 'text-rose-400'} tabular-nums">${parsed.amount > 0 ? formatINR(parsed.amount) : 'No amount yet'}</span>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="text-[10px] text-slate-500 block mb-0.5">Type</label>
          <select id="voice-preview-type" class="w-full bg-card border border-slate-700 rounded-lg px-2 py-1.5 text-[11px] text-slate-100">
            ${['EXPENSE', 'INCOME', 'TRANSFER'].map(t => `<option value="${t}" ${parsed.type === t ? 'selected' : ''}>${t}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="text-[10px] text-slate-500 block mb-0.5">Method</label>
          <select id="voice-preview-method" class="w-full bg-card border border-slate-700 rounded-lg px-2 py-1.5 text-[11px] text-slate-100">
            ${['UPI', 'CASH', 'CARD', 'NETBANKING', 'AUTO'].map(m => `<option value="${m}" ${parsed.method === m ? 'selected' : ''}>${m}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="text-[10px] text-slate-500 block mb-0.5">${parsed.type === 'TRANSFER' ? 'From Account' : 'Account'}</label>
          <select id="voice-preview-account" class="w-full bg-card border border-slate-700 rounded-lg px-2 py-1.5 text-[11px] text-slate-100">
            ${accounts.map(a => `<option value="${a.id}" ${parsed.accountId === a.id ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="text-[10px] text-slate-500 block mb-0.5">Category</label>
          <select id="voice-preview-category" ${parsed.type === 'EXPENSE' ? `onchange="PFOS.toggleCustomCategoryInput(this, 'voice-custom-cat-wrap', 'voice-custom-cat-input')"` : ''} class="w-full bg-card border border-slate-700 rounded-lg px-2 py-1.5 text-[11px] text-slate-100">
            ${categories.map(c => `<option value="${escapeHtml(c)}" ${parsed.category === c ? 'selected' : ''}>${c === 'Other' && parsed.type === 'EXPENSE' ? 'Other (+ New Category)' : escapeHtml(c)}</option>`).join('')}
          </select>
        </div>
      </div>
      ${parsed.type === 'EXPENSE' ? `
        <div id="voice-custom-cat-wrap" class="hidden">
          <label class="text-[10px] text-emerald-400 block mb-0.5">New Expense Category</label>
          <input id="voice-custom-cat-input" type="text" placeholder="Enter new category name" class="w-full bg-card border border-emerald-500/40 rounded-lg px-2 py-1.5 text-[11px] text-slate-100 focus:outline-none" />
        </div>
      ` : ''}
      ${parsed.type === 'TRANSFER' ? `
        <div>
          <label class="text-[10px] text-slate-500 block mb-0.5">To Account</label>
          <select id="voice-preview-to-account" class="w-full bg-card border border-slate-700 rounded-lg px-2 py-1.5 text-[11px] text-slate-100">
            ${accounts.map(a => `<option value="${a.id}" ${parsed.toAccountId === a.id ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join('')}
          </select>
        </div>
      ` : ''}
    `;
  }

  function startSpeechRecognition() {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) return showToast('Voice input unavailable in this browser.', 'warning');
    const rec = new SpeechRec(); rec.lang = 'en-IN';
    const btn = document.getElementById('voice-mic-btn'); if (btn) btn.textContent = 'Listening...';
    rec.onresult = (ev) => {
      document.getElementById('voice-input-text').value = ev.results[0][0].transcript;
      if (btn) btn.textContent = 'Tap to Speak Again';
      previewVoiceCommand();
    };
    rec.onerror = () => { if (btn) btn.textContent = 'Tap to Speak'; };
    rec.onend = () => { if (btn && btn.textContent === 'Listening...') btn.textContent = 'Tap to Speak'; };
    rec.start();
  }

  async function parseAndLogVoice() {
    const text = (document.getElementById('voice-input-text')?.value || '').trim();
    const parsed = parseVoiceCommand(text);
    if (!parsed.amount || parsed.amount <= 0) return showToast('Could not detect an amount.', 'error');

    const type = document.getElementById('voice-preview-type')?.value || parsed.type;
    const accountId = document.getElementById('voice-preview-account')?.value || parsed.accountId;
    const toAccountId = type === 'TRANSFER'
      ? (document.getElementById('voice-preview-to-account')?.value || parsed.toAccountId)
      : null;
    const method = document.getElementById('voice-preview-method')?.value || parsed.method;
    let category = document.getElementById('voice-preview-category')?.value || parsed.category;
    if (type === 'EXPENSE' && category === 'Other') {
      const customVoiceCat = (document.getElementById('voice-custom-cat-input')?.value || '').trim();
      if (customVoiceCat) category = saveCustomExpenseCategory(customVoiceCat);
    }

    if (type === 'TRANSFER' && accountId === toAccountId) {
      return showToast('Select two different accounts for transfer.', 'warning');
    }

    const chosenAcc = state.accounts.find(a => a.id === accountId);
    const toAcc = toAccountId ? state.accounts.find(a => a.id === toAccountId) : null;
    const now = new Date();
    await addTransactionRecord({
      id: uid('tx'),
      profile: (state.activeProfile && state.activeProfile !== 'ALL') ? state.activeProfile : (chosenAcc?.profile || 'PERSONAL'),
      type,
      amount: parsed.amount,
      accountId,
      toAccountId,
      category,
      merchant: text,
      method,
      upiApp: parsed.upiApp || '',
      date: todayISO(),
      time: `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`,
      source: 'VOICE',
      isAtm: type === 'TRANSFER' && toAcc?.type === 'CASH'
    });
    closeModal();
    showToast(`Saved ${formatINR(parsed.amount)} (${chosenAcc?.name || 'Account'} · ${method}).`);
  }

  function openSmsModal() {
    openModal(`
      <div class="flex items-center justify-between mb-3"><h3 class="text-sm font-semibold">Parse Bank SMS</h3><button onclick="PFOS.closeModal()" class="p-1 text-slate-400"><i data-lucide="x" class="w-4 h-4"></i></button></div>
      <textarea id="sms-raw-input" rows="3" placeholder="Paste bank or UPI transaction SMS..." class="w-full bg-obsidian border border-slate-700 rounded-xl p-3 text-xs text-slate-100 mb-3"></textarea>
      <button onclick="PFOS.parseAndLogSms()" class="w-full py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs">Extract &amp; Save</button>
    `);
  }
  async function parseAndLogSms() {
    const raw = (document.getElementById('sms-raw-input')?.value || '').trim(), lower = raw.toLowerCase();
    if (lower.includes('otp')) return showToast('Ignored OTP message.', 'info');
    const amtMatch = raw.match(/(?:rs\.?|inr|₹)\s*([0-9,]+(?:\.[0-9]{1,2})?)/i);
    if (!amtMatch) return showToast('No amount detected in SMS.', 'error');
    const amount = Number(amtMatch[1].replace(/,/g, ''));
    const accDigits = raw.match(/(?:a\/c|acct|account|card)\s*(?:no\.?|ending)?\s*[x*]*(\d{4})/i)?.[1] || '';
    const vpa = raw.match(/([a-zA-Z0-9.\-_]+@[a-zA-Z]+)/)?.[1] || '';
    const isAtm = lower.includes('atm') || lower.includes('withdrawn'), isCredit = lower.includes('credited') || lower.includes('received');
    const matchedAcc = state.accounts.find(a => accDigits && a.masked === accDigits) || state.accounts.find(a => a.type === 'BANK') || state.accounts[0];
    const cashAcc = state.accounts.find(a => a.type === 'CASH') || state.accounts[0];
    const type = isAtm ? 'TRANSFER' : isCredit ? 'INCOME' : 'EXPENSE';
    const now = new Date();
    await addTransactionRecord({ id: uid('tx'), profile: matchedAcc.profile || 'PERSONAL', type, amount, accountId: matchedAcc.id, toAccountId: isAtm ? cashAcc.id : null, category: isAtm ? 'ATM Withdrawal' : isCredit ? 'Bank Credit' : 'UPI Spend', merchant: vpa ? vpa : matchedAcc.name, method: isAtm ? 'CARD' : 'UPI', upiId: vpa, date: todayISO(), time: `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`, source: 'SMS', isAtm });
    closeModal(); showToast('Transaction extracted and saved.');
  }

  function openHealthBreakdownModal() {
    const m = computeMetrics(), b = m.healthBreakdown;
    openModal(`
      <div class="flex items-center justify-between mb-3"><h3 class="text-sm font-semibold">Health Score Breakdown</h3><button onclick="PFOS.closeModal()" class="p-1 text-slate-400"><i data-lucide="x" class="w-4 h-4"></i></button></div>
      <div class="text-center py-3 mb-4 rounded-xl bg-obsidian border border-slate-800"><span class="text-3xl font-bold text-emerald-400 tabular-nums">${m.healthScore}</span><span class="text-xs text-slate-500"> / 100</span></div>
      <div class="space-y-2 text-xs tabular-nums">
        <div class="flex justify-between p-3 rounded-xl bg-obsidian/70"><span>Savings Rate (${b.savingsRate}%)</span><span class="font-semibold text-emerald-400">${b.savingsPts} / 25</span></div>
        <div class="flex justify-between p-3 rounded-xl bg-obsidian/70"><span>Credit Utilization (${Math.round(m.creditUtilization)}%)</span><span class="font-semibold text-emerald-400">${b.creditPts} / 20</span></div>
        <div class="flex justify-between p-3 rounded-xl bg-obsidian/70"><span>Emergency Reserve</span><span class="font-semibold text-amber-400">${b.emergencyPts} / 25</span></div>
        <div class="flex justify-between p-3 rounded-xl bg-obsidian/70"><span>Debt-to-Income Ratio</span><span class="font-semibold text-sky-400">${b.debtPts} / 15</span></div>
        <div class="flex justify-between p-3 rounded-xl bg-obsidian/70"><span>Payment Discipline</span><span class="font-semibold text-emerald-400">${b.disciplinePts} / 15</span></div>
      </div>
    `);
  }

  function openPasswordSecurityModal(generatedCode = '') {
    if (!window.KoshAuth) return;
    const rec = window.KoshAuth.getRecoveryStatus ? window.KoshAuth.getRecoveryStatus() : null;
    const questions = [
      "What is your mother's maiden name?",
      'What was the name of your first school?',
      'What city were you born in?',
      "What was your first pet's name?",
      'What is your favorite childhood nickname?'
    ];
    openModal(`
      <div class="flex items-center justify-between mb-3">
        <h3 class="text-sm font-semibold">Password &amp; Account Recovery</h3>
        <button onclick="PFOS.closeModal()" class="p-1 text-slate-400"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>

      ${generatedCode ? `
        <div class="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 mb-4 space-y-1">
          <p class="text-[11px] font-semibold text-emerald-300">Save Your Recovery Code</p>
          <p class="font-mono text-sm font-bold text-white tracking-wider select-all">${escapeHtml(generatedCode)}</p>
          <p class="text-[10px] text-slate-300">Keep this code safe — you can use it anytime on Forgot Password.</p>
        </div>
      ` : ''}

      <form onsubmit="PFOS.submitPasswordChange(event)" class="space-y-2.5 pb-4 mb-4 border-b border-slate-800">
        <p class="text-xs font-semibold text-slate-200">Change Password</p>
        <input type="password" name="currentPassword" required placeholder="Current Password" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100" />
        <div class="grid grid-cols-2 gap-2">
          <input type="password" name="newPassword" required minlength="8" placeholder="New Password (8+ chars)" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100" />
          <input type="password" name="confirmPassword" required minlength="8" placeholder="Confirm Password" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100" />
        </div>
        <button type="submit" class="w-full py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs">Update Password</button>
      </form>

      <form onsubmit="PFOS.submitRecoveryUpdate(event)" class="space-y-2.5">
        <div class="flex items-center justify-between">
          <p class="text-xs font-semibold text-slate-200">Forgot-Password Recovery Setup</p>
          <span class="text-[10px] px-2 py-0.5 rounded-full ${rec?.hasSecurityQuestion ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}">${rec?.hasSecurityQuestion ? 'Configured' : 'Not Set'}</span>
        </div>
        <select name="securityQuestion" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100">
          ${questions.map(q => `<option value="${escapeHtml(q)}" ${rec?.securityQuestion === q ? 'selected' : ''}>${escapeHtml(q)}</option>`).join('')}
        </select>
        <input type="text" name="securityAnswer" placeholder="${rec?.hasSecurityQuestion ? 'Enter new answer to update (leave blank to keep)' : 'Enter security answer'}" class="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100" />
        <div class="flex gap-2">
          <button type="submit" class="flex-1 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold text-xs">Save Security Q&amp;A</button>
          <button type="button" onclick="PFOS.generateNewRecoveryCode()" class="px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/25 text-emerald-300 font-semibold text-xs">New Recovery Code</button>
        </div>
      </form>
    `);
  }

  async function submitPasswordChange(e) {
    e.preventDefault();
    if (!window.KoshAuth) return;
    const fd = new FormData(e.target);
    const res = await window.KoshAuth.changePassword({
      currentPassword: fd.get('currentPassword'),
      newPassword: fd.get('newPassword'),
      confirmPassword: fd.get('confirmPassword')
    });
    if (!res.ok) return showToast(res.error, 'error');
    closeModal();
    showToast('Password updated successfully.');
  }

  async function submitRecoveryUpdate(e) {
    e.preventDefault();
    if (!window.KoshAuth) return;
    const fd = new FormData(e.target);
    const ans = (fd.get('securityAnswer') || '').trim();
    if (!ans) return showToast('Enter a security answer to save.', 'warning');
    const res = await window.KoshAuth.updateRecoverySettings({
      securityQuestion: fd.get('securityQuestion'),
      securityAnswer: ans,
      regenerateRecoveryCode: false
    });
    if (!res.ok) return showToast(res.error, 'error');
    openPasswordSecurityModal(res.recoveryCode || '');
    showToast('Recovery security question saved.');
  }

  async function generateNewRecoveryCode() {
    if (!window.KoshAuth) return;
    const res = await window.KoshAuth.updateRecoverySettings({ regenerateRecoveryCode: true });
    if (!res.ok) return showToast(res.error, 'error');
    openPasswordSecurityModal(res.recoveryCode || '');
    showToast('New recovery code generated.');
  }

  function deleteUserAccount() {
    if (!window.KoshAuth) return;
    UI.ConfirmationModal({
      title: 'Delete Account Credentials?',
      message: 'This removes your login credentials from local SQLite storage. Any exported .sqlite backup files remain untouched.',
      confirmLabel: 'Delete Account',
      confirmOnclick: 'PFOS.executeDeleteUserAccount()',
      tone: 'danger'
    });
  }
  async function executeDeleteUserAccount() {
    if (!window.KoshAuth) return;
    const res = await window.KoshAuth.deleteOwnAccount();
    if (!res.ok) return showToast(res.error, 'error');
    window.location.href = './auth.html';
  }

  function confirmReset(mode) {
    UI.ConfirmationModal({
      title: mode === 'EMPTY' ? 'Start Fresh?' : 'Load Sample Data?',
      message: 'This will replace your current records. Export a database backup first if you want to keep your existing data.',
      confirmLabel: mode === 'EMPTY' ? 'Reset All Data' : 'Load Sample Data',
      confirmOnclick: `PFOS.executeReset('${mode}')`,
      tone: mode === 'EMPTY' ? 'danger' : 'primary'
    });
  }
  async function executeReset(mode) {
    state = mode === 'EMPTY' ? getEmptyData() : getSampleData();
    await persistState(); closeModal(); updateNavStyles(); renderCurrentView();
    showToast(mode === 'EMPTY' ? 'Fresh profile created.' : 'Sample data loaded.');
  }

  function setTimelineType(t) { timelineFilter.type = t; renderCurrentView(); }
  function setTimelineAccount(id) { timelineFilter.accountId = id; renderCurrentView(); }
  function setTimelineCategory(c) { timelineFilter.category = c; renderCurrentView(); }
  function setTimelineSort(sortMode) { timelineFilter.sort = sortMode; renderCurrentView(); }
  function setTimelineSearch(q) { timelineFilter.search = q; renderCurrentView(); }
  function selectCalendarDay(d) { selectedCalendarDay = d; renderCurrentView(); }
  function shiftCalendarMonth(delta) {
    calendarDate = new Date(calendarDate.getFullYear(), calendarDate.getMonth() + delta, 1);
    const maxDays = daysInYearMonth(calendarDate.getFullYear(), calendarDate.getMonth());
    if (selectedCalendarDay > maxDays) selectedCalendarDay = maxDays;
    renderCurrentView();
  }
  function resetCalendarToday() {
    calendarDate = new Date();
    selectedCalendarDay = calendarDate.getDate();
    renderCurrentView();
  }
  function setAnalyticsRange(r) { analyticsRange = r; renderCurrentView(); }

  function handleQuickAction(action) {
    if (!action) return;
    if (action === 'quick-expense') openTransactionModal('EXPENSE');
    else if (action === 'quick-income') openTransactionModal('INCOME');
    else if (action === 'quick-atm') openTransactionModal('TRANSFER');
    else if (action === 'voice') openVoiceModal();
    else if (action === 'search') openSearchModal();
  }

  // ==================== BOOTSTRAP ====================
  async function boot() {
    if (window.KoshAuth) {
      await window.KoshAuth.seedDefaultAdmin();
      const session = window.KoshAuth.requireAuth();
      if (!session) return;
      const userLbl = document.getElementById('sidebar-user-label');
      if (userLbl) userLbl.textContent = `${session.name} (${session.role})`;
      const adminLink = document.getElementById('sidebar-admin-link');
      if (adminLink && window.KoshAuth.hasPermission('admin:access', session)) {
        adminLink.classList.remove('hidden');
      }
      const deniedParams = new URLSearchParams(window.location.search);
      if (deniedParams.get('denied') === 'admin') {
        showToast('Admin privileges required for Admin Console.', 'warning');
        window.history.replaceState({}, '', window.location.pathname);
      }
    }
    refreshIcons();
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
    try {
      const res = await PFOS_DB.init();
      if (res.locked) {
        pendingEncryptedBlob = res.encryptedBlob;
        document.getElementById('unlock-gate').classList.remove('hidden');
        refreshIcons();
        return;
      }
      if (res.isNew) {
        state = getSampleData();
        syncNetWorthHistory();
        await PFOS_DB.saveState(state);
      } else {
        state = ensureStateDefaults(PFOS_DB.loadState());
        syncNetWorthHistory();
      }
      await processDueRecurringRules(true);
      await processAutoInterest(true);

      document.getElementById('desktop-profile-select').value = state.activeProfile || 'ALL';
      document.getElementById('mobile-profile-select').value = state.activeProfile || 'ALL';
      updateNavStyles();
      renderCurrentView();

      const params = new URLSearchParams(window.location.search);
      const urlAction = params.get('action');
      if (urlAction) {
        handleQuickAction(urlAction);
        window.history.replaceState({}, '', window.location.pathname);
      }
    } catch (err) {
      document.getElementById('app-view').innerHTML = `
        <div class="rounded-xl bg-rose-950/50 border border-rose-500/40 p-6 text-center space-y-2">
          <h3 class="text-sm font-semibold text-rose-300">Unable to load local database</h3>
          <p class="text-xs text-slate-300">${escapeHtml(err.message)}</p>
          <button onclick="location.reload()" class="mt-2 px-4 py-2 rounded-lg bg-emerald-500 text-slate-950 text-xs font-semibold">Retry</button>
        </div>
      `;
    }
  }

  window.addEventListener('DOMContentLoaded', boot);

  return {
    setTab, setPlanningSubTab, switchProfile, closeModal, renderCurrentView,
    handleUnlock, openSetEncryptionModal, saveEncryptionPin, disableEncryption, lockVaultNow,
    openSearchModal, runGlobalSearch,
    processDueRecurringRules, runRecurringNow, toggleRecurringActive,
    openAddRecurringModal, openEditRecurringModal, submitRecurring, deleteRecurring,
    dismissReminderForToday, completeDailyReview, saveNotificationSettings,
    openTransactionModal, openEditTransactionModal, submitTransaction, deleteTransaction, toggleCustomCategoryInput,
    openVoiceModal, startSpeechRecognition, previewVoiceCommand, parseVoiceCommand, parseAndLogVoice,
    openSmsModal, parseAndLogSms, openHealthBreakdownModal,
    openAddAccountModal, openEditAccountModal, openAccountDetailsModal, submitAccount, deleteAccount,
    payObligation, openAddLoanModal, openEditLoanModal, submitLoan, deleteLoan, openSettleLoanModal, submitLoanPayment,
    openAddObligationModal, openEditObligationModal, submitObligation, deleteObligation,
    openAddBudgetModal, openEditBudgetModal, submitBudget, deleteBudget,
    openAddGoalModal, openEditGoalModal, submitGoal, contributeGoal, deleteGoal,
    openAddInvestmentModal, openEditInvestmentModal, submitInvestment, deleteInvestment,
    setTimelineType, setTimelineAccount, setTimelineCategory, setTimelineSort, setTimelineSearch, selectCalendarDay, shiftCalendarMonth, resetCalendarToday, setAnalyticsRange,
    processAutoInterest, syncInvestmentModalFields, updateInvestmentPreview, openAdjustInvestmentModal, submitInvestmentAdjust,
    setHomeTrendRange, toggleBalancePrivacy, computeAnalyticsSeries,
    exportSqliteFile, handleSqliteImport, linkLocalSqliteFile,
    confirmReset, executeReset, deleteUserAccount, executeDeleteUserAccount,
    openPasswordSecurityModal, submitPasswordChange, submitRecoveryUpdate, generateNewRecoveryCode
  };
})();
