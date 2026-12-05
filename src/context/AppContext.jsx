import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { api } from '../api/client.js';
import { uid, round2, todayISO, addFrequencyToDate } from '../utils/format.js';
import { applyBalanceImpactToList, getAllExpenseCategories } from '../utils/finance.js';

const AppContext = createContext(null);

const OFFLINE_SESSION_KEY = 'kosh_offline_session';
const offlineVaultKey = (uid) => `kosh_offline_vault_${uid}`;
const pendingSyncKey = (uid) => `kosh_pending_sync_${uid}`;

function readJsonLocal(key, fallback = null) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (_) {
    return fallback;
  }
}

function writeJsonLocal(key, val) {
  try {
    if (val === null || val === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(val));
  } catch (_) {}
}

export function AppProvider({ children }) {
  const [authLoading, setAuthLoading] = useState(true);
  const [session, setSession] = useState(null);
  const [recoveryStatus, setRecoveryStatus] = useState(null);
  const [route, setRoute] = useState('app'); // 'app' | 'admin'
  const [vault, setVault] = useState(null);
  const [vaultStats, setVaultStats] = useState({ sizeKB: 0, backend: 'Server Vault' });

  const [activeTab, setActiveTab] = useState('home');
  const [planningSubTab, setPlanningSubTab] = useState('loans');
  const [hideBalance, setHideBalance] = useState(false);
  const [homeTrendRange, setHomeTrendRange] = useState('6M');
  const [analyticsRange, setAnalyticsRange] = useState('6M');

  const [modal, setModal] = useState(null); // { type, props }
  const [toasts, setToasts] = useState([]);

  const showToast = useCallback((message, type = 'success') => {
    const id = uid('toast');
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  const closeModal = useCallback(() => setModal(null), []);
  const openModal = useCallback((type, props = {}) => setModal({ type, props }), []);

  const loadVault = useCallback(async (userIdOverride) => {
    const targetUid = userIdOverride || session?.userId;
    if (targetUid && localStorage.getItem(pendingSyncKey(targetUid)) === '1' && navigator.onLine) {
      const pendingVault = readJsonLocal(offlineVaultKey(targetUid));
      if (pendingVault) {
        const synced = await api.saveVault(pendingVault);
        localStorage.removeItem(pendingSyncKey(targetUid));
        setVault(synced.vault);
        writeJsonLocal(offlineVaultKey(targetUid), synced.vault);
        if (synced.stats) setVaultStats(synced.stats);
        showToast('Offline changes synced to MongoDB.');
        return;
      }
    }
    const res = await api.getVault();
    setVault(res.vault);
    if (targetUid) writeJsonLocal(offlineVaultKey(targetUid), res.vault);
    if (res.stats) setVaultStats(res.stats);
  }, [session?.userId, showToast]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await api.getSession();
        if (!mounted) return;
        if (res.authenticated && res.session) {
          setSession(res.session);
          writeJsonLocal(OFFLINE_SESSION_KEY, res.session);
          setRecoveryStatus(res.recoveryStatus || null);
          setRoute(res.session.role === 'admin' && window.location.pathname.includes('admin') ? 'admin' : 'app');
          await loadVault(res.session.userId);
        }
      } catch (_) {
        const cachedSession = readJsonLocal(OFFLINE_SESSION_KEY);
        const cachedVault = cachedSession?.userId ? readJsonLocal(offlineVaultKey(cachedSession.userId)) : null;
        if (mounted && cachedSession && cachedVault) {
          setSession(cachedSession);
          setVault(cachedVault);
          setVaultStats({ sizeKB: Math.max(1, Math.round(JSON.stringify(cachedVault).length / 1024)), backend: 'Offline Cache' });
        }
      } finally {
        if (mounted) setAuthLoading(false);
      }
    })();

    const onOnline = async () => {
      const cachedSession = readJsonLocal(OFFLINE_SESSION_KEY);
      const uidVal = cachedSession?.userId;
      if (!uidVal || localStorage.getItem(pendingSyncKey(uidVal)) !== '1') return;
      const pendingVault = readJsonLocal(offlineVaultKey(uidVal));
      if (!pendingVault) return;
      try {
        const res = await api.saveVault(pendingVault);
        localStorage.removeItem(pendingSyncKey(uidVal));
        if (mounted) {
          setVault(res.vault);
          writeJsonLocal(offlineVaultKey(uidVal), res.vault);
          if (res.stats) setVaultStats(res.stats);
          showToast('Back online — offline changes saved to MongoDB.');
        }
      } catch (_) {}
    };

    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setModal((cur) => (cur?.type === 'SEARCH' ? null : { type: 'SEARCH', props: {} }));
      }
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('keydown', onKey);
    return () => {
      mounted = false;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('keydown', onKey);
    };
  }, [loadVault, showToast]);

  const commitVault = useCallback(async (updater) => {
    let nextVault = null;
    setVault((prev) => {
      nextVault = typeof updater === 'function' ? updater(prev) : updater;
      return nextVault;
    });
    if (!nextVault) return;
    const uidVal = session?.userId;
    if (uidVal) writeJsonLocal(offlineVaultKey(uidVal), nextVault);

    if (!navigator.onLine) {
      if (uidVal) localStorage.setItem(pendingSyncKey(uidVal), '1');
      showToast('Saved offline — will sync to MongoDB when online.', 'warning');
      return;
    }

    try {
      const res = await api.saveVault(nextVault);
      setVault(res.vault);
      if (uidVal) {
        writeJsonLocal(offlineVaultKey(uidVal), res.vault);
        localStorage.removeItem(pendingSyncKey(uidVal));
      }
      if (res.stats) setVaultStats(res.stats);
    } catch (err) {
      if (!err.status || err.status >= 500) {
        if (uidVal) localStorage.setItem(pendingSyncKey(uidVal), '1');
        showToast('Saved offline — will sync to MongoDB when online.', 'warning');
      } else {
        showToast('Failed to save to server: ' + err.message, 'error');
      }
    }
  }, [session?.userId, showToast]);

  const handleAuthSuccess = useCallback(async (authRes, defaultRoute = 'app') => {
    setSession(authRes.session);
    writeJsonLocal(OFFLINE_SESSION_KEY, authRes.session);
    setRecoveryStatus(authRes.recoveryStatus || null);
    setRoute(defaultRoute === 'admin' || authRes.session?.role === 'admin' ? (defaultRoute === 'admin' ? 'admin' : 'app') : 'app');
    await loadVault(authRes.session?.userId);
  }, [loadVault]);

  const logout = useCallback(async () => {
    const uidVal = session?.userId;
    try { await api.logout(); } catch (_) {}
    writeJsonLocal(OFFLINE_SESSION_KEY, null);
    if (uidVal) {
      writeJsonLocal(offlineVaultKey(uidVal), null);
      localStorage.removeItem(pendingSyncKey(uidVal));
    }
    setSession(null);
    setVault(null);
    setRecoveryStatus(null);
    setModal(null);
    setRoute('app');
  }, [session?.userId]);

  const switchProfile = useCallback(async (profile) => {
    await commitVault((prev) => ({ ...prev, activeProfile: profile }));
  }, [commitVault]);

  // ==================== VAULT MUTATIONS ====================
  const saveCustomCategory = useCallback((st, rawName) => {
    const clean = String(rawName || '').trim();
    if (!clean || clean.toLowerCase() === 'other' || clean.toLowerCase() === 'others') return { cat: 'Other', list: st.customExpenseCategories || [] };
    const existing = getAllExpenseCategories(st).find((c) => c.toLowerCase() === clean.toLowerCase());
    if (existing && existing.toLowerCase() !== 'other') return { cat: existing, list: st.customExpenseCategories || [] };
    const list = [...(st.customExpenseCategories || [])];
    if (!list.some((c) => c.toLowerCase() === clean.toLowerCase())) list.push(clean);
    return { cat: clean, list };
  }, []);

  const addOrUpdateTransaction = useCallback(async (txPayload, editId = '') => {
    await commitVault((prev) => {
      let accounts = [...prev.accounts];
      let transactions = [...prev.transactions];
      let customExpenseCategories = [...(prev.customExpenseCategories || [])];

      if (txPayload.type === 'EXPENSE' && txPayload.customCategory) {
        const res = saveCustomCategory({ ...prev, customExpenseCategories }, txPayload.customCategory);
        txPayload.category = res.cat;
        customExpenseCategories = res.list;
      }

      const toAcc = txPayload.toAccountId ? accounts.find((a) => a.id === txPayload.toAccountId) : null;
      const isAtm = txPayload.type === 'TRANSFER' && toAcc?.type === 'CASH';

      if (editId) {
        const idx = transactions.findIndex((t) => t.id === editId);
        if (idx !== -1) {
          accounts = applyBalanceImpactToList(accounts, transactions[idx], -1);
          const updated = { ...transactions[idx], ...txPayload, isAtm };
          delete updated.customCategory;
          accounts = applyBalanceImpactToList(accounts, updated, 1);
          transactions[idx] = updated;
        }
      } else {
        const now = new Date();
        const newTx = {
          id: uid('tx'),
          profile: txPayload.profile || (prev.activeProfile !== 'ALL' ? prev.activeProfile : 'PERSONAL'),
          time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
          source: 'MANUAL',
          ...txPayload,
          isAtm
        };
        delete newTx.customCategory;
        accounts = applyBalanceImpactToList(accounts, newTx, 1);
        transactions = [newTx, ...transactions];
      }

      return { ...prev, accounts, transactions, customExpenseCategories };
    });
    showToast(editId ? 'Transaction updated.' : 'Transaction saved.');
  }, [commitVault, saveCustomCategory, showToast]);

  const deleteTransaction = useCallback(async (txId) => {
    await commitVault((prev) => {
      const target = prev.transactions.find((t) => t.id === txId);
      if (!target) return prev;
      return {
        ...prev,
        accounts: applyBalanceImpactToList(prev.accounts, target, -1),
        transactions: prev.transactions.filter((t) => t.id !== txId)
      };
    });
    showToast('Transaction deleted.', 'info');
  }, [commitVault, showToast]);

  const saveAccount = useCallback(async (payload, editId = '') => {
    await commitVault((prev) => {
      const accounts = [...prev.accounts];
      if (editId) {
        const i = accounts.findIndex((a) => a.id === editId);
        if (i !== -1) accounts[i] = { ...accounts[i], ...payload };
      } else {
        accounts.push({ id: uid('acc'), ...payload });
      }
      return { ...prev, accounts };
    });
    const res = await api.syncInterest();
    setVault(res.vault);
    showToast(editId ? 'Account updated.' : 'Account added.');
  }, [commitVault, showToast]);

  const deleteAccount = useCallback(async (id) => {
    if ((vault?.accounts || []).length <= 1) {
      showToast('At least one account is required.', 'warning');
      return;
    }
    await commitVault((prev) => ({
      ...prev,
      accounts: prev.accounts.filter((a) => a.id !== id)
    }));
    showToast('Account removed.', 'info');
  }, [vault, commitVault, showToast]);

  const saveLoan = useCallback(async (payload, editId = '') => {
    await commitVault((prev) => {
      const loans = [...prev.loans];
      if (editId) {
        const i = loans.findIndex((l) => l.id === editId);
        if (i !== -1) loans[i] = { ...loans[i], ...payload };
      } else {
        loans.push({ id: uid('ln'), profile: prev.activeProfile !== 'ALL' ? prev.activeProfile : 'PERSONAL', ...payload });
      }
      return { ...prev, loans };
    });
    showToast(editId ? 'Loan updated.' : 'Loan saved.');
  }, [commitVault, showToast]);

  const deleteLoan = useCallback(async (id) => {
    await commitVault((prev) => ({ ...prev, loans: prev.loans.filter((l) => l.id !== id) }));
    showToast('Loan deleted.', 'info');
  }, [commitVault, showToast]);

  const settleLoanPayment = useCallback(async (loanId, { amount, accountId, method, date, notes }) => {
    await commitVault((prev) => {
      const loan = prev.loans.find((l) => l.id === loanId);
      if (!loan) return prev;
      const amt = Number(amount);
      const loans = prev.loans.map((l) => l.id === loanId ? { ...l, outstanding: Math.max(0, round2(Number(l.outstanding) - amt)) } : l);
      const now = new Date();
      const tx = {
        id: uid('tx'),
        profile: loan.profile || 'PERSONAL',
        type: loan.direction === 'LENT' ? 'INCOME' : 'EXPENSE',
        amount: amt,
        accountId,
        toAccountId: null,
        category: 'Loan Settlement',
        merchant: `${loan.direction === 'LENT' ? 'Received from' : 'Paid to'} ${loan.person}`,
        method: method || 'UPI',
        date: date || todayISO(),
        time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
        source: 'MANUAL',
        notes: notes || ''
      };
      return {
        ...prev,
        loans,
        accounts: applyBalanceImpactToList(prev.accounts, tx, 1),
        transactions: [tx, ...prev.transactions]
      };
    });
    showToast('Loan payment recorded.');
  }, [commitVault, showToast]);

  const saveObligation = useCallback(async (payload, editId = '') => {
    await commitVault((prev) => {
      const obligations = [...prev.obligations];
      if (editId) {
        const i = obligations.findIndex((o) => o.id === editId);
        if (i !== -1) obligations[i] = { ...obligations[i], ...payload };
      } else {
        obligations.push({ id: uid('ob'), profile: prev.activeProfile !== 'ALL' ? prev.activeProfile : 'PERSONAL', ...payload });
      }
      return { ...prev, obligations };
    });
    showToast(editId ? 'Updated.' : 'Added.');
  }, [commitVault, showToast]);

  const deleteObligation = useCallback(async (id) => {
    await commitVault((prev) => ({ ...prev, obligations: prev.obligations.filter((o) => o.id !== id) }));
    showToast('Deleted.', 'info');
  }, [commitVault, showToast]);

  const payObligation = useCallback(async (obId) => {
    let paidTitle = '';
    let paidAmt = 0;
    await commitVault((prev) => {
      const ob = prev.obligations.find((o) => o.id === obId);
      if (!ob || ob.paidThisMonth) return prev;
      paidTitle = ob.title;
      paidAmt = ob.amount;
      const bank = prev.accounts.find((a) => a.type === 'BANK') || prev.accounts[0];
      if (!bank) return prev;
      const obligations = prev.obligations.map((o) => o.id === obId
        ? { ...o, paidThisMonth: true, remainingMonths: o.kind === 'EMI' && o.remainingMonths > 0 ? o.remainingMonths - 1 : o.remainingMonths }
        : o);
      const tx = {
        id: uid('tx'),
        profile: ob.profile || 'PERSONAL',
        type: 'EXPENSE',
        amount: ob.amount,
        accountId: bank.id,
        category: ob.kind,
        merchant: ob.title,
        method: 'AUTO',
        date: todayISO(),
        time: '10:00',
        source: 'MANUAL'
      };
      return {
        ...prev,
        obligations,
        accounts: applyBalanceImpactToList(prev.accounts, tx, 1),
        transactions: [tx, ...prev.transactions]
      };
    });
    if (paidTitle) showToast(`Paid ${paidTitle} (₹${paidAmt})`);
  }, [commitVault, showToast]);

  const saveRecurring = useCallback(async (payload, editId = '') => {
    await commitVault((prev) => {
      const recurringRules = [...(prev.recurringRules || [])];
      if (editId) {
        const i = recurringRules.findIndex((r) => r.id === editId);
        if (i !== -1) recurringRules[i] = { ...recurringRules[i], ...payload };
      } else {
        recurringRules.push({ id: uid('rec'), profile: prev.activeProfile !== 'ALL' ? prev.activeProfile : 'PERSONAL', lastRunDate: '', ...payload });
      }
      return { ...prev, recurringRules };
    });
    showToast(editId ? 'Recurring rule updated.' : 'Recurring rule added.');
  }, [commitVault, showToast]);

  const toggleRecurringActive = useCallback(async (id) => {
    await commitVault((prev) => ({
      ...prev,
      recurringRules: prev.recurringRules.map((r) => r.id === id ? { ...r, active: !r.active } : r)
    }));
  }, [commitVault]);

  const runRecurringNow = useCallback(async (id) => {
    let title = '';
    await commitVault((prev) => {
      const r = prev.recurringRules.find((x) => x.id === id);
      if (!r) return prev;
      title = r.title;
      const now = new Date();
      const tx = {
        id: uid('tx'),
        profile: r.profile || 'PERSONAL',
        type: r.type || 'EXPENSE',
        amount: Number(r.amount || 0),
        accountId: r.accountId || prev.accounts[0]?.id,
        toAccountId: null,
        category: r.category || 'Recurring',
        method: r.method || 'AUTO',
        merchant: r.title,
        date: todayISO(),
        time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
        source: 'RECURRING',
        notes: `Recurring (${r.frequency})`
      };
      return {
        ...prev,
        accounts: applyBalanceImpactToList(prev.accounts, tx, 1),
        transactions: [tx, ...prev.transactions],
        recurringRules: prev.recurringRules.map((x) => x.id === id ? { ...x, lastRunDate: todayISO(), nextRunDate: addFrequencyToDate(todayISO(), r.frequency) } : x)
      };
    });
    if (title) showToast(`Recorded ${title}.`);
  }, [commitVault, showToast]);

  const deleteRecurring = useCallback(async (id) => {
    await commitVault((prev) => ({ ...prev, recurringRules: prev.recurringRules.filter((r) => r.id !== id) }));
    showToast('Rule deleted.', 'info');
  }, [commitVault, showToast]);

  const saveBudget = useCallback(async (payload, editId = '') => {
    await commitVault((prev) => {
      let budgets = [...prev.budgets];
      let customExpenseCategories = [...(prev.customExpenseCategories || [])];
      let cat = payload.category;
      if (payload.customCategory) {
        const res = saveCustomCategory({ ...prev, customExpenseCategories }, payload.customCategory);
        cat = res.cat;
        customExpenseCategories = res.list;
      }
      const targetProfile = prev.activeProfile !== 'ALL' ? prev.activeProfile : 'PERSONAL';
      if (editId) {
        const i = budgets.findIndex((b) => b.id === editId);
        if (i !== -1) budgets[i] = { ...budgets[i], category: cat, limit: payload.limit };
      } else {
        const existingIdx = budgets.findIndex((b) => b.profile === targetProfile && b.category.toLowerCase() === cat.toLowerCase());
        if (existingIdx !== -1) budgets[existingIdx] = { ...budgets[existingIdx], limit: payload.limit };
        else budgets.push({ id: uid('bg'), profile: targetProfile, category: cat, limit: payload.limit });
      }
      return { ...prev, budgets, customExpenseCategories };
    });
    showToast('Budget saved.');
  }, [commitVault, saveCustomCategory, showToast]);

  const deleteBudget = useCallback(async (id) => {
    await commitVault((prev) => ({ ...prev, budgets: prev.budgets.filter((b) => b.id !== id) }));
    showToast('Budget deleted.', 'info');
  }, [commitVault, showToast]);

  const saveGoal = useCallback(async (payload, editId = '') => {
    await commitVault((prev) => {
      const goals = [...prev.goals];
      if (editId) {
        const i = goals.findIndex((g) => g.id === editId);
        if (i !== -1) goals[i] = { ...goals[i], ...payload };
      } else {
        goals.push({ id: uid('gl'), profile: prev.activeProfile !== 'ALL' ? prev.activeProfile : 'PERSONAL', ...payload });
      }
      return { ...prev, goals };
    });
    showToast('Goal saved.');
  }, [commitVault, showToast]);

  const contributeGoal = useCallback(async (id) => {
    await commitVault((prev) => ({
      ...prev,
      goals: prev.goals.map((g) => g.id === id ? { ...g, saved: Math.min(g.target, Number(g.saved) + 1000) } : g)
    }));
    showToast('Added ₹1,000 toward goal.');
  }, [commitVault, showToast]);

  const deleteGoal = useCallback(async (id) => {
    await commitVault((prev) => ({ ...prev, goals: prev.goals.filter((g) => g.id !== id) }));
    showToast('Goal deleted.', 'info');
  }, [commitVault, showToast]);

  const saveInvestment = useCallback(async (payload, editId = '') => {
    await commitVault((prev) => {
      const investments = [...prev.investments];
      if (editId) {
        const i = investments.findIndex((x) => x.id === editId);
        if (i !== -1) investments[i] = { ...investments[i], ...payload };
      } else {
        investments.push({ id: uid('inv'), totalInterestEarned: 0, ...payload });
      }
      return { ...prev, investments };
    });
    const res = await api.syncInterest();
    setVault(res.vault);
    showToast(editId ? 'Updated.' : 'Saved.');
  }, [commitVault, showToast]);

  const adjustInvestment = useCallback(async (id, action, amount) => {
    const amt = Number(amount || 0);
    if (amt <= 0) return;
    await commitVault((prev) => {
      const inv = prev.investments.find((x) => x.id === id);
      if (!inv) return prev;
      const linkedAcc = inv.linkedAccountId ? prev.accounts.find((a) => a.id === inv.linkedAccountId) : null;
      const curBal = linkedAcc ? Number(linkedAcc.balance || 0) : Number(inv.currentValue || 0);
      if (action === 'WITHDRAW' && amt > curBal) return prev;

      const nextBal = action === 'WITHDRAW' ? round2(curBal - amt) : round2(curBal + amt);
      const nextInv = action === 'WITHDRAW' ? Math.max(0, round2(Number(inv.invested || 0) - amt)) : round2(Number(inv.invested || 0) + amt);
      return {
        ...prev,
        accounts: linkedAcc ? prev.accounts.map((a) => a.id === linkedAcc.id ? { ...a, balance: nextBal } : a) : prev.accounts,
        investments: prev.investments.map((x) => x.id === id ? { ...x, currentValue: nextBal, invested: nextInv, updated: todayISO() } : x)
      };
    });
    showToast(action === 'WITHDRAW' ? 'Withdrawal applied.' : 'Deposit applied.');
  }, [commitVault, showToast]);

  const deleteInvestment = useCallback(async (id) => {
    await commitVault((prev) => ({ ...prev, investments: prev.investments.filter((x) => x.id !== id) }));
    showToast('Investment deleted.', 'info');
  }, [commitVault, showToast]);

  const syncInterestNow = useCallback(async () => {
    const res = await api.syncInterest();
    setVault(res.vault);
    showToast(res.credits > 0 ? `Compounded interest for ${res.credits} period(s).` : 'Interest is already up to date.', res.credits > 0 ? 'success' : 'info');
  }, [showToast]);

  const runDueRecurringNow = useCallback(async () => {
    const res = await api.runRecurring();
    setVault(res.vault);
    showToast(res.created > 0 ? `Logged ${res.created} recurring entry(s).` : 'No recurring rules due today.', res.created > 0 ? 'success' : 'info');
  }, [showToast]);

  const completeDailyReview = useCallback(async () => {
    const d = todayISO();
    await commitVault((prev) => {
      const dates = prev.reconciliation?.dailyReviewDates || [];
      return {
        ...prev,
        reconciliation: {
          ...prev.reconciliation,
          dailyReviewDates: dates.includes(d) ? dates : [...dates, d]
        },
        assistantMeta: {
          ...prev.assistantMeta,
          dismissedByDate: { ...(prev.assistantMeta?.dismissedByDate || {}), daily_expense_review: d }
        }
      };
    });
    showToast('Daily expense review completed.');
  }, [commitVault, showToast]);

  const dismissReminderForToday = useCallback(async (id) => {
    const d = todayISO();
    await commitVault((prev) => ({
      ...prev,
      assistantMeta: {
        ...prev.assistantMeta,
        dismissedByDate: { ...(prev.assistantMeta?.dismissedByDate || {}), [id]: d }
      }
    }));
    showToast('Reminder dismissed for today.', 'info');
  }, [commitVault, showToast]);

  const saveNotificationSettings = useCallback(async (settings) => {
    await commitVault((prev) => ({ ...prev, notificationSettings: settings }));
    showToast('Reminder preferences saved.');
  }, [commitVault, showToast]);

  const resetVault = useCallback(async (mode) => {
    const res = await api.resetVault(mode);
    setVault(res.vault);
    closeModal();
    showToast(mode === 'EMPTY' ? 'Fresh profile created.' : 'Sample data loaded.');
  }, [closeModal, showToast]);

  const importVaultJson = useCallback(async (rawObj) => {
    const payload = rawObj?.vault || rawObj;
    const res = await api.importVault(payload);
    setVault(res.vault);
    if (res.stats) setVaultStats(res.stats);
    showToast('Backup restored successfully.');
  }, [showToast]);

  const previewSqliteFile = useCallback(async ({ filename, base64 }) => {
    return api.importSqlite({ filename, base64, inspectOnly: true });
  }, []);

  const importVaultSqlite = useCallback(async ({ filename, base64, mode = 'REPLACE' }) => {
    const res = await api.importSqlite({ filename, base64, mode, inspectOnly: false });
    setVault(res.vault);
    if (res.stats) setVaultStats(res.stats);
    const c = res.report?.counts || {};
    showToast(`Imported SQLite (${c.accounts || 0} accounts, ${c.transactions || 0} txns) into app & database.`);
    return res;
  }, [showToast]);

  const updateUserProfile = useCallback(async (profilePayload) => {
    const res = await api.updateProfile(profilePayload);
    if (res.session) setSession(res.session);
    showToast('Profile details updated.');
    return res;
  }, [showToast]);

  const exportVaultJson = useCallback(async () => {
    const data = await api.exportVault();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kosh-backup-${todayISO()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Backup exported.');
  }, [showToast]);

  const value = {
    authLoading,
    session,
    recoveryStatus,
    setRecoveryStatus,
    route,
    setRoute,
    vault,
    vaultStats,
    activeTab,
    setActiveTab,
    planningSubTab,
    setPlanningSubTab,
    hideBalance,
    toggleBalancePrivacy: () => setHideBalance((v) => !v),
    homeTrendRange,
    setHomeTrendRange,
    analyticsRange,
    setAnalyticsRange,
    modal,
    openModal,
    closeModal,
    toasts,
    showToast,
    handleAuthSuccess,
    logout,
    switchProfile,
    addOrUpdateTransaction,
    deleteTransaction,
    saveAccount,
    deleteAccount,
    saveLoan,
    deleteLoan,
    settleLoanPayment,
    saveObligation,
    deleteObligation,
    payObligation,
    saveRecurring,
    toggleRecurringActive,
    runRecurringNow,
    deleteRecurring,
    saveBudget,
    deleteBudget,
    saveGoal,
    contributeGoal,
    deleteGoal,
    saveInvestment,
    adjustInvestment,
    deleteInvestment,
    syncInterestNow,
    runDueRecurringNow,
    completeDailyReview,
    dismissReminderForToday,
    saveNotificationSettings,
    resetVault,
    importVaultJson,
    previewSqliteFile,
    importVaultSqlite,
    updateUserProfile,
    exportVaultJson
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  return useContext(AppContext);
}
