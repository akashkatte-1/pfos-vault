/* Kosh PFOS v5 — Offline Personal Financial Operating System
 * Non-destructive storage: preserves any existing PFOS localStorage keys.
 */
(function () {
  'use strict';

  const DB_KEYS = {
    TXNS: 'pfos_transactions',
    COMMITMENTS: 'pfos_commitments',
    RECURRING: 'pfos_recurring',
    REC_LOG: 'pfos_recurring_log'
  };

  function readList(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : [];
    } catch (_) {
      return [];
    }
  }

  function writeList(key, data) {
    localStorage.setItem(key, JSON.stringify(data));
  }

  function toPaise(val) {
    return Math.round(Number(val) * 100);
  }

  function formatINR(paise) {
    return '₹' + (paise / 100).toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  function todayISO() {
    return new Date().toISOString().slice(0, 10);
  }

  // Exact calendar rollover (e.g., Jan 31 -> Feb 28 / Feb 29)
  function advanceDate(dateStr, freq) {
    const [y, m, d] = dateStr.split('-').map(Number);
    if (freq === 'daily') {
      const dt = new Date(Date.UTC(y, m - 1, d + 1));
      return dt.toISOString().slice(0, 10);
    }
    if (freq === 'weekly') {
      const dt = new Date(Date.UTC(y, m - 1, d + 7));
      return dt.toISOString().slice(0, 10);
    }
    // monthly with clamping
    const nextMonth = m === 12 ? 1 : m + 1;
    const nextYear = m === 12 ? y + 1 : y;
    const maxDay = new Date(nextYear, nextMonth, 0).getDate();
    const clampedDay = Math.min(d, maxDay);
    return `${nextYear}-${String(nextMonth).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
  }

  function runRecurringEngine() {
    const rules = readList(DB_KEYS.RECURRING);
    const txns = readList(DB_KEYS.TXNS);
    const logSet = new Set(readList(DB_KEYS.REC_LOG));
    const today = todayISO();
    let addedCount = 0;

    rules.forEach((rule) => {
      let guard = 0;
      while (rule.nextRun <= today && guard < 36) {
        const idempotencyKey = `${rule.id}_${rule.nextRun}`;
        if (!logSet.has(idempotencyKey)) {
          txns.unshift({
            id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()),
            type: rule.type,
            category: rule.title,
            note: `Auto-recurring (${rule.freq})`,
            amountPaise: rule.amountPaise,
            date: rule.nextRun
          });
          logSet.add(idempotencyKey);
          addedCount += 1;
        }
        rule.nextRun = advanceDate(rule.nextRun, rule.freq);
        guard += 1;
      }
    });

    if (addedCount > 0) {
      writeList(DB_KEYS.TXNS, txns);
      writeList(DB_KEYS.RECURRING, rules);
      writeList(DB_KEYS.REC_LOG, Array.from(logSet));
    }
    return addedCount;
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persist().then((granted) => {
        const el = document.getElementById('storage-persist-status');
        if (el) {
          el.textContent = granted
            ? 'Persistent storage granted: browser will protect your local vault.'
            : 'Standard storage active: export JSON backups periodically.';
        }
      });
    }
  }

  function checkDueCommitmentNotifications() {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const today = todayISO();
    const due = readList(DB_KEYS.COMMITMENTS).filter(
      (c) => c.status !== 'paid' && c.dueDate <= today
    );
    if (due.length > 0 && navigator.serviceWorker && navigator.serviceWorker.controller) {
      navigator.serviceWorker.ready.then((reg) => {
        reg.showNotification('Kosh — Commitments Due', {
          body: `You have ${due.length} pending or overdue financial commitment(s).`,
          icon: './kosh-logo.svg'
        });
      });
    }
  }

  function initApp() {
    if (document.body.dataset.page !== 'app') return;

    const session = window.KoshAuth.requireAuth();
    if (!session) return;

    // Populate user identity & RBAC-gated links
    document.getElementById('user-name-label').textContent = session.name;
    document.getElementById('user-role-badge').textContent = session.role;
    if (window.KoshAuth.hasPermission('admin:access', session)) {
      document.getElementById('admin-nav-link').classList.remove('hidden');
    }

    const params = new URLSearchParams(window.location.search);
    if (params.get('denied') === 'admin') {
      const banner = document.getElementById('access-banner');
      banner.textContent = 'Access denied: Admin privileges are required to view the Admin Console.';
      banner.classList.remove('hidden');
    }

    // Online / Offline indicator
    const statusEl = document.getElementById('offline-status');
    function updateOnlineStatus() {
      const online = navigator.onLine;
      statusEl.textContent = online ? 'Online' : 'Offline Mode';
      statusEl.className = `status-dot ${online ? 'online' : 'offline'}`;
    }
    window.addEventListener('online', updateOnlineStatus);
    window.addEventListener('offline', updateOnlineStatus);
    updateOnlineStatus();

    // Navigation switching
    const navButtons = document.querySelectorAll('.nav-item[data-view]');
    const sections = document.querySelectorAll('.view-section');
    navButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const view = btn.dataset.view;
        navButtons.forEach((b) => b.classList.toggle('active', b === btn));
        sections.forEach((s) => s.classList.toggle('active', s.id === `view-${view}`));
      });
    });

    // Set default dates on forms
    document.getElementById('txn-date').value = todayISO();
    document.getElementById('com-due').value = todayISO();
    document.getElementById('rec-next').value = todayISO();

    // Render all views
    function renderAll(txnFilter = '') {
      const txns = readList(DB_KEYS.TXNS);
      const coms = readList(DB_KEYS.COMMITMENTS);
      const recs = readList(DB_KEYS.RECURRING);
      const today = todayISO();

      let incomeP = 0;
      let expenseP = 0;
      txns.forEach((t) => {
        const amt = typeof t.amountPaise === 'number' ? t.amountPaise : toPaise(t.amount || 0);
        if (t.type === 'income') incomeP += amt;
        else expenseP += amt;
      });

      let pendingComP = 0;
      coms.forEach((c) => {
        if (c.status !== 'paid') {
          pendingComP += typeof c.amountPaise === 'number' ? c.amountPaise : toPaise(c.amount || 0);
        }
      });

      document.getElementById('kpi-balance').textContent = formatINR(incomeP - expenseP);
      document.getElementById('kpi-income').textContent = formatINR(incomeP);
      document.getElementById('kpi-expense').textContent = formatINR(expenseP);
      document.getElementById('kpi-commitments').textContent = formatINR(pendingComP);

      // Recent activity
      document.getElementById('recent-list').innerHTML = txns.slice(0, 6).map((t) => {
        const amt = typeof t.amountPaise === 'number' ? t.amountPaise : toPaise(t.amount || 0);
        return `<li><span>${t.date} — <strong>${t.category}</strong></span><span class="${t.type === 'income' ? 'text-green' : 'text-red'}">${t.type === 'income' ? '+' : '-'}${formatINR(amt)}</span></li>`;
      }).join('') || '<li class="muted-text">No transactions recorded yet.</li>';

      // Transactions table
      const filteredTxns = txns.filter((t) =>
        (t.category || '').toLowerCase().includes(txnFilter) ||
        (t.note || '').toLowerCase().includes(txnFilter)
      );
      document.getElementById('txn-tbody').innerHTML = filteredTxns.map((t) => {
        const amt = typeof t.amountPaise === 'number' ? t.amountPaise : toPaise(t.amount || 0);
        return `
          <tr>
            <td>${t.date}</td>
            <td>${t.category}</td>
            <td>${t.note || '—'}</td>
            <td>${t.type}</td>
            <td class="${t.type === 'income' ? 'text-green' : 'text-red'}">${formatINR(amt)}</td>
            <td><button type="button" class="btn-xs danger" data-del-txn="${t.id}">Delete</button></td>
          </tr>`;
      }).join('');

      // Commitments table
      document.getElementById('com-tbody').innerHTML = coms.map((c) => {
        const amt = typeof c.amountPaise === 'number' ? c.amountPaise : toPaise(c.amount || 0);
        const state = c.status === 'paid' ? 'paid' : (c.dueDate < today ? 'overdue' : 'pending');
        return `
          <tr>
            <td>${c.title}</td>
            <td>${c.dueDate}</td>
            <td>${formatINR(amt)}</td>
            <td><span class="status-badge ${state}">${state}</span></td>
            <td>
              ${c.status !== 'paid' ? `<button type="button" class="btn-xs" data-pay-com="${c.id}">Mark Paid</button>` : ''}
              <button type="button" class="btn-xs danger" data-del-com="${c.id}">Remove</button>
            </td>
          </tr>`;
      }).join('');

      // Recurring table
      document.getElementById('rec-tbody').innerHTML = recs.map((r) => {
        const amt = typeof r.amountPaise === 'number' ? r.amountPaise : toPaise(r.amount || 0);
        return `
          <tr>
            <td>${r.title}</td>
            <td>${r.freq}</td>
            <td>${r.nextRun}</td>
            <td>${formatINR(amt)}</td>
            <td><button type="button" class="btn-xs danger" data-del-rec="${r.id}">Remove</button></td>
          </tr>`;
      }).join('');
    }

    // Event Listeners
    document.getElementById('txn-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const amount = Number(document.getElementById('txn-amount').value);
      if (!(amount > 0)) return;
      const txns = readList(DB_KEYS.TXNS);
      txns.unshift({
        id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
        type: document.getElementById('txn-type').value,
        category: document.getElementById('txn-category').value.trim(),
        amountPaise: toPaise(amount),
        date: document.getElementById('txn-date').value,
        note: document.getElementById('txn-note').value.trim()
      });
      writeList(DB_KEYS.TXNS, txns);
      e.target.reset();
      document.getElementById('txn-date').value = todayISO();
      renderAll();
    });

    document.getElementById('txn-search').addEventListener('input', (e) => {
      renderAll(e.target.value.trim().toLowerCase());
    });

    document.getElementById('txn-tbody').addEventListener('click', (e) => {
      const id = e.target.dataset.delTxn;
      if (!id) return;
      writeList(DB_KEYS.TXNS, readList(DB_KEYS.TXNS).filter((t) => t.id !== id));
      renderAll();
    });

    document.getElementById('com-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const amount = Number(document.getElementById('com-amount').value);
      if (!(amount > 0)) return;
      const coms = readList(DB_KEYS.COMMITMENTS);
      coms.push({
        id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
        title: document.getElementById('com-title').value.trim(),
        amountPaise: toPaise(amount),
        dueDate: document.getElementById('com-due').value,
        status: 'pending'
      });
      writeList(DB_KEYS.COMMITMENTS, coms);
      e.target.reset();
      document.getElementById('com-due').value = todayISO();
      renderAll();
    });

    document.getElementById('com-tbody').addEventListener('click', (e) => {
      const payId = e.target.dataset.payCom;
      const delId = e.target.dataset.delCom;
      const coms = readList(DB_KEYS.COMMITMENTS);
      if (payId) {
        const target = coms.find((c) => c.id === payId);
        if (target && target.status !== 'paid') {
          target.status = 'paid';
          writeList(DB_KEYS.COMMITMENTS, coms);
          const txns = readList(DB_KEYS.TXNS);
          txns.unshift({
            id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
            type: 'expense',
            category: target.title,
            note: 'Commitment Paid',
            amountPaise: target.amountPaise,
            date: todayISO()
          });
          writeList(DB_KEYS.TXNS, txns);
        }
        renderAll();
      } else if (delId) {
        writeList(DB_KEYS.COMMITMENTS, coms.filter((c) => c.id !== delId));
        renderAll();
      }
    });

    document.getElementById('rec-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const amount = Number(document.getElementById('rec-amount').value);
      if (!(amount > 0)) return;
      const recs = readList(DB_KEYS.RECURRING);
      recs.push({
        id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
        title: document.getElementById('rec-title').value.trim(),
        type: document.getElementById('rec-type').value,
        amountPaise: toPaise(amount),
        freq: document.getElementById('rec-freq').value,
        nextRun: document.getElementById('rec-next').value
      });
      writeList(DB_KEYS.RECURRING, recs);
      runRecurringEngine();
      e.target.reset();
      document.getElementById('rec-next').value = todayISO();
      renderAll();
    });

    document.getElementById('rec-tbody').addEventListener('click', (e) => {
      const id = e.target.dataset.delRec;
      if (!id) return;
      writeList(DB_KEYS.RECURRING, readList(DB_KEYS.RECURRING).filter((r) => r.id !== id));
      renderAll();
    });

    document.getElementById('run-recurring-btn').addEventListener('click', () => {
      const count = runRecurringEngine();
      alert(count > 0 ? `Synced ${count} due recurring transaction(s).` : 'All recurring rules are up to date.');
      renderAll();
    });

    document.getElementById('enable-notif-btn').addEventListener('click', async () => {
      if (!('Notification' in window)) {
        alert('Notifications are not supported in this browser.');
        return;
      }
      const perm = await Notification.requestPermission();
      if (perm === 'granted') {
        checkDueCommitmentNotifications();
        alert('Offline reminders enabled.');
      } else {
        alert('Notification permission was not granted.');
      }
    });

    document.getElementById('export-db-btn').addEventListener('click', () => {
      const backup = {
        app: 'Kosh PFOS',
        version: 5,
        exportedAt: new Date().toISOString(),
        transactions: readList(DB_KEYS.TXNS),
        commitments: readList(DB_KEYS.COMMITMENTS),
        recurring: readList(DB_KEYS.RECURRING),
        recurringLog: readList(DB_KEYS.REC_LOG)
      };
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kosh-vault-backup-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

    document.getElementById('import-db-input').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          if (Array.isArray(parsed.transactions)) writeList(DB_KEYS.TXNS, parsed.transactions);
          if (Array.isArray(parsed.commitments)) writeList(DB_KEYS.COMMITMENTS, parsed.commitments);
          if (Array.isArray(parsed.recurring)) writeList(DB_KEYS.RECURRING, parsed.recurring);
          if (Array.isArray(parsed.recurringLog)) writeList(DB_KEYS.REC_LOG, parsed.recurringLog);
          renderAll();
          alert('Vault backup imported cleanly.');
        } catch (_) {
          alert('Invalid backup JSON file.');
        }
      };
      reader.readAsText(file);
    });

    document.getElementById('pwd-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = document.getElementById('pwd-msg');
      const res = await window.KoshAuth.changePassword(
        document.getElementById('cur-pwd').value,
        document.getElementById('new-pwd').value
      );
      msg.textContent = res.ok ? 'Password updated successfully.' : res.error;
      if (res.ok) e.target.reset();
    });

    document.getElementById('delete-account-btn').addEventListener('click', () => {
      if (!confirm('Permanently delete your account credentials from this device?')) return;
      const res = window.KoshAuth.deleteOwnAccount();
      if (!res.ok) {
        alert(res.error);
        return;
      }
      window.location.href = 'auth.html';
    });

    document.getElementById('app-logout-btn').addEventListener('click', () => {
      window.KoshAuth.logout(true);
    });

    // Startup sequence
    registerServiceWorker();
    runRecurringEngine();
    checkDueCommitmentNotifications();
    renderAll();
  }

  window.addEventListener('DOMContentLoaded', () => {
    window.KoshAuth.seedDefaultAdmin().then(initApp);
  });
})();
