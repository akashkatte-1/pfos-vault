import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../api/client.js';
import { uid, round2, todayISO, addFrequencyToDate } from '../utils/format.js';
import { offlineDb } from '../utils/offlineDb.js';
import {
  applyBalanceImpactToList,
  getAllExpenseCategories,
  getCardCycleKey,
  getCycleDatesForKey,
  normalizeVaultClient,
  processAutoInterestLocal,
  processDueRecurringLocal,
  syncNetWorthHistoryLocal
} from '../utils/finance.js';

const AppContext = createContext(null);

function readBootCache() {
  try {
    const cachedSession = offlineDb.getSessionSync();
    if (!cachedSession) return null;
    const prevMeta = offlineDb.getSyncMetaSync(cachedSession.userId);
    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    // When online with no pending offline changes, wait cleanly for live MongoDB data instead of showing stale cached balances
    if (!isOffline && Number(prevMeta.pendingCount || 0) === 0) {
      return { session: cachedSession, vault: null, meta: prevMeta };
    }
    const cachedVault = cachedSession.userId ? offlineDb.getVaultSync(cachedSession.userId) : null;
    if (!cachedVault) return { session: cachedSession, vault: null, meta: prevMeta };
    const cloned = normalizeVaultClient(JSON.parse(JSON.stringify(cachedVault)));
    const recCount = processDueRecurringLocal(cloned);
    const intCount = processAutoInterestLocal(cloned);
    if (recCount > 0 || intCount > 0) syncNetWorthHistoryLocal(cloned);
    const dirtyLocal = isOffline && (recCount > 0 || intCount > 0);
    const meta = dirtyLocal
      ? { pendingCount: Math.max(1, Number(prevMeta.pendingCount || 0) + 1), deletedIds: prevMeta.deletedIds || [] }
      : prevMeta;
    if (dirtyLocal) {
      offlineDb.setVault(cachedSession.userId, cloned);
      offlineDb.setSyncMeta(cachedSession.userId, meta);
    }
    return { session: cachedSession, vault: cloned, meta };
  } catch (_) {
    return null;
  }
}

export function AppProvider({ children }) {
  const bootRef = useRef(undefined);
  if (bootRef.current === undefined) {
    bootRef.current = readBootCache();
  }
  const boot = bootRef.current;

  const [authLoading] = useState(false);
  const [session, setSession] = useState(() => boot?.session || null);
  const [recoveryStatus, setRecoveryStatus] = useState(null);
  const [route, setRoute] = useState(() => (
    boot?.session?.role === 'admin' && typeof window !== 'undefined' && window.location.pathname.includes('admin')
      ? 'admin'
      : 'app'
  ));
  const [vault, setVaultState] = useState(() => boot?.vault || null);
  const [vaultStats, setVaultStats] = useState(() => (
    boot?.vault
      ? {
          sizeKB: Math.max(1, Math.round(JSON.stringify(boot.vault).length / 1024)),
          backend: typeof navigator !== 'undefined' && !navigator.onLine ? 'Offline IndexedDB' : 'MongoDB Cloud'
        }
      : { sizeKB: 0, backend: 'MongoDB Cloud' }
  ));
  const [syncState, setSyncState] = useState(() => {
    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    const pending = boot?.meta?.pendingCount || 0;
    return {
      status: isOffline ? 'offline' : (boot ? 'syncing' : 'synced'), // 'synced' | 'syncing' | 'pending' | 'offline'
      pendingCount: pending
    };
  });

  const [activeTab, setActiveTab] = useState('home');
  const [planningSubTab, setPlanningSubTab] = useState('loans');
  const [hideBalance, setHideBalance] = useState(false);
  const [homeTrendRange, setHomeTrendRange] = useState('6M');
  const [analyticsRange, setAnalyticsRange] = useState('6M');

  const [modal, setModal] = useState(null); // { type, props }
  const [toasts, setToasts] = useState([]);

  const vaultRef = useRef(boot?.vault || null);
  const deletedIdsRef = useRef([]);
  const sessionRef = useRef(boot?.session || null);

  const setVault = useCallback((next) => {
    vaultRef.current = next;
    setVaultState(next);
  }, []);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback((message, type = 'success', extra = {}) => {
    const id = uid('toast');
    const duration = extra.onAction ? 6500 : 3200;
    setToasts((prev) => [...prev, { id, message, type, ...extra }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, duration);
  }, []);

  const closeModal = useCallback(() => setModal(null), []);
  const openModal = useCallback((type, props = {}) => setModal({ type, props }), []);

  const runOfflineEnginesAndNormalize = useCallback((rawVault) => {
    const cloned = normalizeVaultClient(JSON.parse(JSON.stringify(rawVault)));
    processDueRecurringLocal(cloned);
    processAutoInterestLocal(cloned);
    syncNetWorthHistoryLocal(cloned);
    return cloned;
  }, []);

  const syncNow = useCallback(async (uidOverride = '') => {
    const uidVal = uidOverride || sessionRef.current?.userId;
    if (!uidVal) return false;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setSyncState((prev) => ({ ...prev, status: 'offline' }));
      return false;
    }

    const meta = await offlineDb.getSyncMeta(uidVal);
    const pendingVault = vaultRef.current || (await offlineDb.getVault(uidVal));
    if (!pendingVault) return false;

    setSyncState((prev) => ({ ...prev, status: 'syncing' }));
    try {
      const deletedIds = Array.from(new Set([...(meta.deletedIds || []), ...deletedIdsRef.current]));
      const res = await api.syncVault({ vault: pendingVault, deletedIds });
      const normalized = normalizeVaultClient(res.vault);
      setVault(normalized);
      await offlineDb.setVault(uidVal, normalized);
      await offlineDb.setSyncMeta(uidVal, { pendingCount: 0, deletedIds: [] });
      deletedIdsRef.current = [];
      if (res.stats) setVaultStats(res.stats);
      setSyncState({ status: 'synced', pendingCount: 0 });
      return true;
    } catch (err) {
      setSyncState((prev) => ({
        status: !navigator.onLine ? 'offline' : 'pending',
        pendingCount: Math.max(1, prev.pendingCount || meta.pendingCount || 1)
      }));
      if (err.status && err.status < 500) {
        showToast('Sync issue: ' + err.message, 'error');
      }
      return false;
    }
  }, [setVault, showToast]);

  const loadVault = useCallback(async (userIdOverride) => {
    const targetUid = userIdOverride || sessionRef.current?.userId;
    if (targetUid) {
      const meta = await offlineDb.getSyncMeta(targetUid);
      if (meta.pendingCount > 0 && navigator.onLine) {
        const cached = vaultRef.current || (await offlineDb.getVault(targetUid));
        if (cached) {
          vaultRef.current = cached;
          const ok = await syncNow(targetUid);
          if (ok) {
            showToast('Offline changes synced to MongoDB.');
            return;
          }
        }
      }
    }
    const res = await api.getVault();
    const normalized = normalizeVaultClient(res.vault);
    setVault(normalized);
    if (targetUid) {
      await offlineDb.setVault(targetUid, normalized);
      await offlineDb.setSyncMeta(targetUid, { pendingCount: 0, deletedIds: [] });
    }
    if (res.stats) setVaultStats(res.stats);
    setSyncState({ status: navigator.onLine ? 'synced' : 'offline', pendingCount: 0 });
  }, [setVault, syncNow, showToast]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (!sessionRef.current || !vaultRef.current) {
          const idbSess = sessionRef.current || (await offlineDb.getSession());
          const idbVault = idbSess?.userId ? await offlineDb.getVault(idbSess.userId) : null;
          if (mounted && idbSess && idbVault) {
            const updatedLocal = runOfflineEnginesAndNormalize(idbVault);
            setSession(idbSess);
            sessionRef.current = idbSess;
            setVault(updatedLocal);
            await offlineDb.setVault(idbSess.userId, updatedLocal);
          }
        }
        if (mounted && sessionRef.current) {
          const meta = await offlineDb.getSyncMeta(sessionRef.current.userId);
          setSyncState({ status: 'offline', pendingCount: meta.pendingCount || 0 });
        }
        return;
      }

      try {
        const res = await api.getSession({ withVault: true });
        if (!mounted) return;
        if (res.authenticated && res.session) {
          setSession(res.session);
          sessionRef.current = res.session;
          await offlineDb.setSession(res.session);
          setRecoveryStatus(res.recoveryStatus || null);
          setRoute(res.session.role === 'admin' && window.location.pathname.includes('admin') ? 'admin' : 'app');

          const meta = await offlineDb.getSyncMeta(res.session.userId);
          if (meta.pendingCount > 0) {
            const cached = vaultRef.current || (await offlineDb.getVault(res.session.userId));
            if (cached) {
              vaultRef.current = cached;
              const ok = await syncNow(res.session.userId);
              if (ok) {
                showToast('Offline changes synced to MongoDB.');
                return;
              }
            }
          }

          if (res.vault) {
            const normalized = normalizeVaultClient(res.vault);
            setVault(normalized);
            await offlineDb.setVault(res.session.userId, normalized);
            await offlineDb.setSyncMeta(res.session.userId, { pendingCount: 0, deletedIds: [] });
            if (res.stats) setVaultStats(res.stats);
            setSyncState({ status: navigator.onLine ? 'synced' : 'offline', pendingCount: 0 });
          } else {
            await loadVault(res.session.userId);
          }
        } else if (sessionRef.current) {
          await offlineDb.clearUser(sessionRef.current.userId);
          setSession(null);
          sessionRef.current = null;
          setVault(null);
          setSyncState({ status: 'synced', pendingCount: 0 });
        }
      } catch (_) {
        if (!mounted) return;
        const fallbackSession = sessionRef.current || (await offlineDb.getSession());
        const fallbackVault = fallbackSession?.userId
          ? (vaultRef.current || (await offlineDb.getVault(fallbackSession.userId)))
          : null;
        if (fallbackSession && fallbackVault) {
          const updatedLocal = runOfflineEnginesAndNormalize(fallbackVault);
          setSession(fallbackSession);
          sessionRef.current = fallbackSession;
          setVault(updatedLocal);
          await offlineDb.setVault(fallbackSession.userId, updatedLocal);
          const meta = await offlineDb.getSyncMeta(fallbackSession.userId);
          setVaultStats({
            sizeKB: Math.max(1, Math.round(JSON.stringify(updatedLocal).length / 1024)),
            backend: 'Offline IndexedDB'
          });
          setSyncState({
            status: !navigator.onLine ? 'offline' : (meta.pendingCount > 0 ? 'pending' : 'synced'),
            pendingCount: meta.pendingCount || 0
          });
        }
      }
    })();

    const onOnline = async () => {
      const ok = await syncNow();
      if (ok && mounted) {
        showToast('Back online — all offline changes saved to MongoDB.');
      }
    };

    const onOffline = () => {
      setSyncState((prev) => ({ ...prev, status: 'offline' }));
    };

    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setModal((cur) => (cur?.type === 'SEARCH' ? null : { type: 'SEARCH', props: {} }));
      }
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('keydown', onKey);
    return () => {
      mounted = false;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('keydown', onKey);
    };
  }, [loadVault, runOfflineEnginesAndNormalize, setVault, showToast, syncNow]);

  const commitVault = useCallback(async (updater, { deletedId = '' } = {}) => {
    const prev = vaultRef.current;
    if (!prev) return;
    const rawNext = typeof updater === 'function' ? updater(prev) : updater;
    if (!rawNext) return;
    const nextVault = normalizeVaultClient(rawNext);
    setVault(nextVault);

    const uidVal = sessionRef.current?.userId;
    if (deletedId) {
      deletedIdsRef.current = Array.from(new Set([...deletedIdsRef.current, String(deletedId)]));
    }

    if (uidVal) {
      await offlineDb.setVault(uidVal, nextVault);
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const prevMeta = uidVal ? await offlineDb.getSyncMeta(uidVal) : { pendingCount: 0, deletedIds: [] };
      const nextCount = Number(prevMeta.pendingCount || 0) + 1;
      const nextDeleted = deletedId
        ? Array.from(new Set([...(prevMeta.deletedIds || []), String(deletedId)]))
        : (prevMeta.deletedIds || []);
      if (uidVal) await offlineDb.setSyncMeta(uidVal, { pendingCount: nextCount, deletedIds: nextDeleted });
      setSyncState({ status: 'offline', pendingCount: nextCount });
      showToast('Saved offline — will sync to MongoDB when online.', 'warning');
      return;
    }

    try {
      setSyncState((s) => ({ ...s, status: 'syncing' }));
      const res = await api.saveVault(nextVault);
      const saved = normalizeVaultClient(res.vault);
      setVault(saved);
      if (uidVal) {
        await offlineDb.setVault(uidVal, saved);
        await offlineDb.setSyncMeta(uidVal, { pendingCount: 0, deletedIds: [] });
      }
      deletedIdsRef.current = [];
      if (res.stats) setVaultStats(res.stats);
      setSyncState({ status: 'synced', pendingCount: 0 });
    } catch (err) {
      if (!err.status || err.status >= 500) {
        const prevMeta = uidVal ? await offlineDb.getSyncMeta(uidVal) : { pendingCount: 0, deletedIds: [] };
        const nextCount = Number(prevMeta.pendingCount || 0) + 1;
        const nextDeleted = deletedId
          ? Array.from(new Set([...(prevMeta.deletedIds || []), String(deletedId)]))
          : (prevMeta.deletedIds || []);
        if (uidVal) await offlineDb.setSyncMeta(uidVal, { pendingCount: nextCount, deletedIds: nextDeleted });
        setSyncState({ status: navigator.onLine ? 'pending' : 'offline', pendingCount: nextCount });
        showToast('Saved offline — will sync to MongoDB when online.', 'warning');
      } else {
        setSyncState((s) => ({ ...s, status: 'pending' }));
        showToast('Failed to save to server: ' + err.message, 'error');
      }
    }
  }, [setVault, showToast]);

  const handleAuthSuccess = useCallback(async (authRes, defaultRoute = 'app') => {
    sessionRef.current = authRes.session;
    await offlineDb.setSession(authRes.session);
    if (authRes.vault) {
      const normalized = normalizeVaultClient(authRes.vault);
      setVault(normalized);
      if (authRes.session?.userId) {
        await offlineDb.setVault(authRes.session.userId, normalized);
        await offlineDb.setSyncMeta(authRes.session.userId, { pendingCount: 0, deletedIds: [] });
      }
      if (authRes.stats) setVaultStats(authRes.stats);
      setSyncState({ status: navigator.onLine ? 'synced' : 'offline', pendingCount: 0 });
      setRecoveryStatus(authRes.recoveryStatus || null);
      setRoute(defaultRoute === 'admin' || authRes.session?.role === 'admin' ? (defaultRoute === 'admin' ? 'admin' : 'app') : 'app');
      setSession(authRes.session);
      return;
    }
    await loadVault(authRes.session?.userId);
    setRecoveryStatus(authRes.recoveryStatus || null);
    setRoute(defaultRoute === 'admin' || authRes.session?.role === 'admin' ? (defaultRoute === 'admin' ? 'admin' : 'app') : 'app');
    setSession(authRes.session);
  }, [loadVault, setVault]);

  const logout = useCallback(async () => {
    const uidVal = sessionRef.current?.userId;
    try { await api.logout(); } catch (_) {}
    await offlineDb.clearUser(uidVal);
    deletedIdsRef.current = [];
    setSession(null);
    sessionRef.current = null;
    setVault(null);
    setRecoveryStatus(null);
    setModal(null);
    setRoute('app');
  }, [setVault]);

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

  const learnMerchantRule = (rules, merchant, category, type) => {
    const cleanM = String(merchant || '').trim().toLowerCase();
    const cleanC = String(category || '').trim();
    if (type !== 'EXPENSE' || !cleanM || !cleanC || cleanC.toLowerCase() === 'other' || cleanM.length < 3) return rules;
    return { ...(rules || {}), [cleanM]: cleanC };
  };

  const applyCardBillPaymentTag = (accounts, tx) => {
    if (tx.type !== 'TRANSFER' || !tx.toAccountId) return accounts;
    return accounts.map((acc) => {
      if (acc.id !== tx.toAccountId || acc.type !== 'CREDIT_CARD') return acc;
      const txDate = tx.date || todayISO();
      const cycleKey = getCardCycleKey(acc, txDate);
      const { stmtDate } = getCycleDatesForKey(acc, cycleKey);
      // Mark this due cycle paid when payment lands on/after statement close (or clears balance completely)
      if (txDate >= stmtDate || Number(acc.balance || 0) <= 0) {
        return { ...acc, lastPaidCycleKey: cycleKey, updatedAt: Date.now() };
      }
      return acc;
    });
  };

  const addOrUpdateTransaction = useCallback(async (txPayload, editId = '') => {
    const nowMs = Date.now();
    await commitVault((prev) => {
      let accounts = [...prev.accounts];
      let transactions = [...prev.transactions];
      let customExpenseCategories = [...(prev.customExpenseCategories || [])];
      let merchantRules = { ...(prev.merchantRules || {}) };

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
          const updated = { ...transactions[idx], ...txPayload, isAtm, updatedAt: nowMs };
          delete updated.customCategory;
          accounts = applyBalanceImpactToList(accounts, updated, 1);
          accounts = applyCardBillPaymentTag(accounts, updated);
          transactions[idx] = updated;
          merchantRules = learnMerchantRule(merchantRules, updated.merchant, updated.category, updated.type);
        }
      } else {
        const now = new Date();
        const newTx = {
          id: uid('tx'),
          profile: txPayload.profile || (prev.activeProfile !== 'ALL' ? prev.activeProfile : 'PERSONAL'),
          time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
          source: 'MANUAL',
          ...txPayload,
          isAtm,
          updatedAt: nowMs
        };
        delete newTx.customCategory;
        accounts = applyBalanceImpactToList(accounts, newTx, 1);
        accounts = applyCardBillPaymentTag(accounts, newTx);
        transactions = [newTx, ...transactions];
        merchantRules = learnMerchantRule(merchantRules, newTx.merchant, newTx.category, newTx.type);
      }

      return { ...prev, accounts, transactions, customExpenseCategories, merchantRules };
    });
    showToast(editId ? 'Transaction updated.' : 'Transaction saved.');
  }, [commitVault, saveCustomCategory, showToast]);

  const bulkImportTransactions = useCallback(async (txList = []) => {
    if (!txList.length) return 0;
    const nowMs = Date.now();
    await commitVault((prev) => {
      let accounts = [...prev.accounts];
      let merchantRules = { ...(prev.merchantRules || {}) };
      const added = txList.map((item) => {
        const tx = {
          id: uid('tx'),
          profile: item.profile || (prev.activeProfile !== 'ALL' ? prev.activeProfile : 'PERSONAL'),
          time: '12:00',
          source: 'CSV_IMPORT',
          ...item,
          updatedAt: nowMs
        };
        accounts = applyBalanceImpactToList(accounts, tx, 1);
        merchantRules = learnMerchantRule(merchantRules, tx.merchant, tx.category, tx.type);
        return tx;
      });
      return {
        ...prev,
        accounts,
        transactions: [...added, ...prev.transactions],
        merchantRules
      };
    });
    showToast(`Imported ${txList.length} transaction(s).`);
    return txList.length;
  }, [commitVault, showToast]);

  const deleteTransaction = useCallback(async (txId) => {
    const deleted = vaultRef.current?.transactions?.find((t) => t.id === txId);
    if (!deleted) return;
    await commitVault((prev) => {
      const nextTxs = prev.transactions.filter((t) => t.id !== txId);
      let nextAccounts = applyBalanceImpactToList(prev.accounts, deleted, -1);
      if (deleted.type === 'TRANSFER' && deleted.toAccountId) {
        nextAccounts = nextAccounts.map((acc) => {
          if (acc.id !== deleted.toAccountId || acc.type !== 'CREDIT_CARD') return acc;
          const delCycleKey = getCardCycleKey(acc, deleted.date || todayISO());
          if (acc.lastPaidCycleKey !== delCycleKey) return acc;
          const { stmtDate, dueDate } = getCycleDatesForKey(acc, delCycleKey);
          const hasOtherPayment = nextTxs.some((t) => t.type === 'TRANSFER' && t.toAccountId === acc.id && t.date >= stmtDate && t.date <= dueDate);
          return hasOtherPayment ? acc : { ...acc, lastPaidCycleKey: '', updatedAt: Date.now() };
        });
      }
      return {
        ...prev,
        accounts: nextAccounts,
        transactions: nextTxs
      };
    }, { deletedId: txId });
    showToast('Transaction deleted.', 'info', {
      actionLabel: 'Undo',
      onAction: () => commitVault((prev) => {
        if (prev.transactions.some((t) => t.id === deleted.id)) return prev;
        let nextAccounts = applyBalanceImpactToList(prev.accounts, deleted, 1);
        nextAccounts = applyCardBillPaymentTag(nextAccounts, deleted);
        return {
          ...prev,
          accounts: nextAccounts,
          transactions: [deleted, ...prev.transactions]
        };
      })
    });
  }, [commitVault, showToast]);

  const saveAccount = useCallback(async (payload, editId = '') => {
    const nowMs = Date.now();
    await commitVault((prev) => {
      const accounts = [...prev.accounts];
      if (editId) {
        const i = accounts.findIndex((a) => a.id === editId);
        if (i !== -1) accounts[i] = { ...accounts[i], ...payload, updatedAt: nowMs };
      } else {
        accounts.push({ id: uid('acc'), ...payload, updatedAt: nowMs });
      }
      return { ...prev, accounts };
    });
    showToast(editId ? 'Account updated.' : 'Account added.');
  }, [commitVault, showToast]);

  const deleteAccount = useCallback(async (id) => {
    if ((vault?.accounts || []).length <= 1) {
      showToast('At least one account is required.', 'warning');
      return;
    }
    const deleted = vaultRef.current?.accounts?.find((a) => a.id === id);
    await commitVault((prev) => ({
      ...prev,
      accounts: prev.accounts.filter((a) => a.id !== id)
    }), { deletedId: id });
    if (deleted) {
      showToast('Account removed.', 'info', {
        actionLabel: 'Undo',
        onAction: () => commitVault((prev) => ({
          ...prev,
          accounts: prev.accounts.some((a) => a.id === deleted.id) ? prev.accounts : [...prev.accounts, deleted]
        }))
      });
    }
  }, [vault, commitVault, showToast]);

  const saveLoan = useCallback(async (payload, editId = '') => {
    const nowMs = Date.now();
    await commitVault((prev) => {
      const loans = [...prev.loans];
      if (editId) {
        const i = loans.findIndex((l) => l.id === editId);
        if (i !== -1) loans[i] = { ...loans[i], ...payload, updatedAt: nowMs };
      } else {
        loans.push({ id: uid('ln'), profile: prev.activeProfile !== 'ALL' ? prev.activeProfile : 'PERSONAL', ...payload, updatedAt: nowMs });
      }
      return { ...prev, loans };
    });
    showToast(editId ? 'Loan updated.' : 'Loan saved.');
  }, [commitVault, showToast]);

  const deleteLoan = useCallback(async (id) => {
    const deleted = vaultRef.current?.loans?.find((l) => l.id === id);
    await commitVault((prev) => ({ ...prev, loans: prev.loans.filter((l) => l.id !== id) }), { deletedId: id });
    if (deleted) {
      showToast('Loan deleted.', 'info', {
        actionLabel: 'Undo',
        onAction: () => commitVault((prev) => ({
          ...prev,
          loans: prev.loans.some((l) => l.id === deleted.id) ? prev.loans : [...prev.loans, deleted]
        }))
      });
    }
  }, [commitVault, showToast]);

  const settleLoanPayment = useCallback(async (loanId, { amount, accountId, method, date, notes }) => {
    const nowMs = Date.now();
    await commitVault((prev) => {
      const loan = prev.loans.find((l) => l.id === loanId);
      if (!loan) return prev;
      const amt = Number(amount);
      const loans = prev.loans.map((l) => l.id === loanId ? { ...l, outstanding: Math.max(0, round2(Number(l.outstanding) - amt)), updatedAt: nowMs } : l);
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
        notes: notes || '',
        updatedAt: nowMs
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
    const nowMs = Date.now();
    const curYm = todayISO().slice(0, 7);
    await commitVault((prev) => {
      const obligations = [...prev.obligations];
      const nextPayload = {
        ...payload,
        lastPaidYm: payload.paidThisMonth ? curYm : '',
        updatedAt: nowMs
      };
      if (editId) {
        const i = obligations.findIndex((o) => o.id === editId);
        if (i !== -1) obligations[i] = { ...obligations[i], ...nextPayload };
      } else {
        obligations.push({ id: uid('ob'), profile: prev.activeProfile !== 'ALL' ? prev.activeProfile : 'PERSONAL', ...nextPayload });
      }
      return { ...prev, obligations };
    });
    showToast(editId ? 'Updated.' : 'Added.');
  }, [commitVault, showToast]);

  const deleteObligation = useCallback(async (id) => {
    const deleted = vaultRef.current?.obligations?.find((o) => o.id === id);
    await commitVault((prev) => ({ ...prev, obligations: prev.obligations.filter((o) => o.id !== id) }), { deletedId: id });
    if (deleted) {
      showToast('Bill removed.', 'info', {
        actionLabel: 'Undo',
        onAction: () => commitVault((prev) => ({
          ...prev,
          obligations: prev.obligations.some((o) => o.id === deleted.id) ? prev.obligations : [...prev.obligations, deleted]
        }))
      });
    }
  }, [commitVault, showToast]);

  const payObligation = useCallback(async (obId) => {
    let paidTitle = '';
    let paidAmt = 0;
    const nowMs = Date.now();
    const curYm = todayISO().slice(0, 7);
    await commitVault((prev) => {
      const ob = prev.obligations.find((o) => o.id === obId);
      if (!ob || ob.paidThisMonth) return prev;
      paidTitle = ob.title;
      paidAmt = ob.amount;
      const bank = prev.accounts.find((a) => a.type === 'BANK') || prev.accounts[0];
      if (!bank) return prev;
      const obligations = prev.obligations.map((o) => o.id === obId
        ? { ...o, paidThisMonth: true, lastPaidYm: curYm, remainingMonths: o.kind === 'EMI' && o.remainingMonths > 0 ? o.remainingMonths - 1 : o.remainingMonths, updatedAt: nowMs }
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
        source: 'MANUAL',
        updatedAt: nowMs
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
    const nowMs = Date.now();
    await commitVault((prev) => {
      const recurringRules = [...(prev.recurringRules || [])];
      if (editId) {
        const i = recurringRules.findIndex((r) => r.id === editId);
        if (i !== -1) recurringRules[i] = { ...recurringRules[i], ...payload, updatedAt: nowMs };
      } else {
        recurringRules.push({ id: uid('rec'), profile: prev.activeProfile !== 'ALL' ? prev.activeProfile : 'PERSONAL', lastRunDate: '', ...payload, updatedAt: nowMs });
      }
      return { ...prev, recurringRules };
    });
    showToast(editId ? 'Recurring rule updated.' : 'Recurring rule added.');
  }, [commitVault, showToast]);

  const toggleRecurringActive = useCallback(async (id) => {
    await commitVault((prev) => ({
      ...prev,
      recurringRules: prev.recurringRules.map((r) => r.id === id ? { ...r, active: !r.active, updatedAt: Date.now() } : r)
    }));
  }, [commitVault]);

  const runRecurringNow = useCallback(async (id) => {
    let title = '';
    const nowMs = Date.now();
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
        notes: `Recurring (${r.frequency})`,
        updatedAt: nowMs
      };
      return {
        ...prev,
        accounts: applyBalanceImpactToList(prev.accounts, tx, 1),
        transactions: [tx, ...prev.transactions],
        recurringRules: prev.recurringRules.map((x) => x.id === id ? { ...x, lastRunDate: todayISO(), nextRunDate: addFrequencyToDate(todayISO(), r.frequency), updatedAt: nowMs } : x)
      };
    });
    if (title) showToast(`Recorded ${title}.`);
  }, [commitVault, showToast]);

  const deleteRecurring = useCallback(async (id) => {
    const deleted = vaultRef.current?.recurringRules?.find((r) => r.id === id);
    await commitVault((prev) => ({ ...prev, recurringRules: prev.recurringRules.filter((r) => r.id !== id) }), { deletedId: id });
    if (deleted) {
      showToast('Rule deleted.', 'info', {
        actionLabel: 'Undo',
        onAction: () => commitVault((prev) => ({
          ...prev,
          recurringRules: prev.recurringRules.some((r) => r.id === deleted.id) ? prev.recurringRules : [...prev.recurringRules, deleted]
        }))
      });
    }
  }, [commitVault, showToast]);

  const saveBudget = useCallback(async (payload, editId = '') => {
    const nowMs = Date.now();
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
        if (i !== -1) budgets[i] = { ...budgets[i], category: cat, limit: payload.limit, updatedAt: nowMs };
      } else {
        const existingIdx = budgets.findIndex((b) => b.profile === targetProfile && b.category.toLowerCase() === cat.toLowerCase());
        if (existingIdx !== -1) budgets[existingIdx] = { ...budgets[existingIdx], limit: payload.limit, updatedAt: nowMs };
        else budgets.push({ id: uid('bg'), profile: targetProfile, category: cat, limit: payload.limit, updatedAt: nowMs });
      }
      return { ...prev, budgets, customExpenseCategories };
    });
    showToast('Budget saved.');
  }, [commitVault, saveCustomCategory, showToast]);

  const deleteBudget = useCallback(async (id) => {
    const deleted = vaultRef.current?.budgets?.find((b) => b.id === id);
    await commitVault((prev) => ({ ...prev, budgets: prev.budgets.filter((b) => b.id !== id) }), { deletedId: id });
    if (deleted) {
      showToast('Budget deleted.', 'info', {
        actionLabel: 'Undo',
        onAction: () => commitVault((prev) => ({
          ...prev,
          budgets: prev.budgets.some((b) => b.id === deleted.id) ? prev.budgets : [...prev.budgets, deleted]
        }))
      });
    }
  }, [commitVault, showToast]);

  const saveGoal = useCallback(async (payload, editId = '') => {
    const nowMs = Date.now();
    await commitVault((prev) => {
      const goals = [...prev.goals];
      if (editId) {
        const i = goals.findIndex((g) => g.id === editId);
        if (i !== -1) goals[i] = { ...goals[i], ...payload, updatedAt: nowMs };
      } else {
        goals.push({ id: uid('gl'), profile: prev.activeProfile !== 'ALL' ? prev.activeProfile : 'PERSONAL', ...payload, updatedAt: nowMs });
      }
      return { ...prev, goals };
    });
    showToast('Goal saved.');
  }, [commitVault, showToast]);

  const contributeGoal = useCallback(async (id) => {
    await commitVault((prev) => ({
      ...prev,
      goals: prev.goals.map((g) => g.id === id ? { ...g, saved: Math.min(g.target, Number(g.saved) + 1000), updatedAt: Date.now() } : g)
    }));
    showToast('Added ₹1,000 toward goal.');
  }, [commitVault, showToast]);

  const deleteGoal = useCallback(async (id) => {
    const deleted = vaultRef.current?.goals?.find((g) => g.id === id);
    await commitVault((prev) => ({ ...prev, goals: prev.goals.filter((g) => g.id !== id) }), { deletedId: id });
    if (deleted) {
      showToast('Goal deleted.', 'info', {
        actionLabel: 'Undo',
        onAction: () => commitVault((prev) => ({
          ...prev,
          goals: prev.goals.some((g) => g.id === deleted.id) ? prev.goals : [...prev.goals, deleted]
        }))
      });
    }
  }, [commitVault, showToast]);

  const saveInvestment = useCallback(async (payload, editId = '') => {
    const nowMs = Date.now();
    await commitVault((prev) => {
      const investments = [...prev.investments];
      if (editId) {
        const i = investments.findIndex((x) => x.id === editId);
        if (i !== -1) investments[i] = { ...investments[i], ...payload, updatedAt: nowMs };
      } else {
        investments.push({ id: uid('inv'), totalInterestEarned: 0, ...payload, updatedAt: nowMs });
      }
      const next = { ...prev, investments };
      processAutoInterestLocal(next);
      return next;
    });
    showToast(editId ? 'Updated.' : 'Saved.');
  }, [commitVault, showToast]);

  const deleteInvestment = useCallback(async (id) => {
    const deleted = vaultRef.current?.investments?.find((x) => x.id === id);
    await commitVault((prev) => ({ ...prev, investments: prev.investments.filter((x) => x.id !== id) }), { deletedId: id });
    if (deleted) {
      showToast('Savings/Investment deleted.', 'info', {
        actionLabel: 'Undo',
        onAction: () => commitVault((prev) => ({
          ...prev,
          investments: prev.investments.some((x) => x.id === deleted.id) ? prev.investments : [...prev.investments, deleted]
        }))
      });
    }
  }, [commitVault, showToast]);

  const syncInterestNow = useCallback(async () => {
    if (!navigator.onLine) {
      let credits = 0;
      await commitVault((prev) => {
        const clone = JSON.parse(JSON.stringify(prev));
        credits = processAutoInterestLocal(clone);
        return clone;
      });
      showToast(credits > 0 ? `Compounded interest offline for ${credits} period(s).` : 'Interest is already up to date.', credits > 0 ? 'success' : 'info');
      return;
    }
    const res = await api.syncInterest();
    setVault(res.vault);
    if (sessionRef.current?.userId) await offlineDb.setVault(sessionRef.current.userId, res.vault);
    showToast(res.credits > 0 ? `Compounded interest for ${res.credits} period(s).` : 'Interest is already up to date.', res.credits > 0 ? 'success' : 'info');
  }, [commitVault, setVault, showToast]);

  const runDueRecurringNow = useCallback(async () => {
    if (!navigator.onLine) {
      let created = 0;
      await commitVault((prev) => {
        const clone = JSON.parse(JSON.stringify(prev));
        created = processDueRecurringLocal(clone);
        return clone;
      });
      showToast(created > 0 ? `Logged ${created} recurring entry(s) offline.` : 'No recurring rules due today.', created > 0 ? 'success' : 'info');
      return;
    }
    const res = await api.runRecurring();
    setVault(res.vault);
    if (sessionRef.current?.userId) await offlineDb.setVault(sessionRef.current.userId, res.vault);
    showToast(res.created > 0 ? `Logged ${res.created} recurring entry(s).` : 'No recurring rules due today.', res.created > 0 ? 'success' : 'info');
  }, [commitVault, setVault, showToast]);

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
    if (sessionRef.current?.userId) await offlineDb.setVault(sessionRef.current.userId, res.vault);
    closeModal();
    showToast(mode === 'EMPTY' ? 'Fresh profile created.' : 'Sample data loaded.');
  }, [closeModal, setVault, showToast]);

  const importVaultJson = useCallback(async (rawObj) => {
    const payload = rawObj?.vault || rawObj;
    const res = await api.importVault(payload);
    setVault(res.vault);
    if (res.stats) setVaultStats(res.stats);
    showToast('Backup restored successfully.');
  }, [setVault, showToast]);

  const updateUserProfile = useCallback(async (profilePayload) => {
    const res = await api.updateProfile(profilePayload);
    if (res.session) {
      setSession(res.session);
      sessionRef.current = res.session;
      await offlineDb.setSession(res.session);
    }
    showToast('Profile details updated.');
    return res;
  }, [showToast]);

  const exportVaultJson = useCallback(async () => {
    const data = navigator.onLine
      ? await api.exportVault()
      : { app: 'Kosh', version: 6, exportedAt: new Date().toISOString(), vault: vaultRef.current };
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
    syncState,
    syncNow,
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
    dismissToast,
    handleAuthSuccess,
    logout,
    switchProfile,
    addOrUpdateTransaction,
    bulkImportTransactions,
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
    deleteInvestment,
    syncInterestNow,
    runDueRecurringNow,
    completeDailyReview,
    dismissReminderForToday,
    saveNotificationSettings,
    resetVault,
    importVaultJson,
    updateUserProfile,
    exportVaultJson
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  return useContext(AppContext);
}
