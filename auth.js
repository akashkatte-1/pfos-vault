/* Kosh PFOS v5.1 — SQLite-Backed Authentication & RBAC Authorization Module
 * Stores users, roles, audit logs, and lockouts directly inside pfos_vault.sqlite (via PFOS_DB).
 * Only the active ephemeral session token is kept in localStorage for page navigation.
 */
(function (global) {
  'use strict';

  const SESSION_KEY = 'kosh_auth_session_v1';
  const LEGACY_KEYS = {
    USERS: 'kosh_auth_users_v1',
    AUDIT: 'kosh_auth_audit_v1'
  };

  const ROLE_PERMISSIONS = {
    admin: [
      'app:read',
      'app:write',
      'admin:access',
      'users:read',
      'users:manage',
      'roles:manage',
      'audit:read',
      'system:export'
    ],
    user: [
      'app:read',
      'app:write'
    ]
  };

  const MAX_FAILED_ATTEMPTS = 5;
  const LOCKOUT_MS = 5 * 60 * 1000;
  const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

  let dbReadyPromise = null;
  let pendingLockedBlob = null;
  let lastDbError = '';

  function randomHex(byteLength = 16) {
    const arr = new Uint8Array(byteLength);
    crypto.getRandomValues(arr);
    return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  async function hashPassword(password, salt) {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      enc.encode(password),
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    );
    const derivedBits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: enc.encode(salt),
        iterations: 100000,
        hash: 'SHA-256'
      },
      keyMaterial,
      256
    );
    return Array.from(new Uint8Array(derivedBits), (b) =>
      b.toString(16).padStart(2, '0')
    ).join('');
  }

  async function ensureDbReady() {
    if (!global.PFOS_DB) {
      lastDbError = 'db-engine.js is not loaded.';
      return false;
    }
    if (global.PFOS_DB.isReady()) return true;
    if (!dbReadyPromise) {
      lastDbError = '';
      dbReadyPromise = global.PFOS_DB.init()
        .then((res) => {
          if (res && res.locked) {
            pendingLockedBlob = res.encryptedBlob;
            lastDbError = 'LOCKED_PIN';
            dbReadyPromise = null;
            return false;
          }
          return global.PFOS_DB.isReady();
        })
        .catch((err) => {
          lastDbError = err && err.message ? err.message : 'Failed to initialize SQLite.';
          dbReadyPromise = null;
          return false;
        });
    }
    return dbReadyPromise;
  }

  async function unlockVaultForAuth(pin) {
    if (!pendingLockedBlob || !global.PFOS_DB) {
      return { ok: false, error: 'No locked vault pending.' };
    }
    try {
      await global.PFOS_DB.unlockWithPin(pendingLockedBlob, pin);
      pendingLockedBlob = null;
      lastDbError = '';
      await seedDefaultAdmin();
      return { ok: true };
    } catch (_) {
      return { ok: false, error: 'Incorrect vault PIN. Please try again.' };
    }
  }

  async function migrateLegacyLocalStorageToSqlite() {
    if (!global.PFOS_DB || !global.PFOS_DB.isReady()) return;
    const existingUsers = global.PFOS_DB.getAuthUsers();
    const legacyUsersRaw = localStorage.getItem(LEGACY_KEYS.USERS);
    if (existingUsers.length === 0 && legacyUsersRaw) {
      try {
        const parsed = JSON.parse(legacyUsersRaw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          await global.PFOS_DB.saveAuthUsers(parsed);
        }
      } catch (_) {}
      localStorage.removeItem(LEGACY_KEYS.USERS);
    }
    const legacyAuditRaw = localStorage.getItem(LEGACY_KEYS.AUDIT);
    if (legacyAuditRaw) {
      try {
        const logs = JSON.parse(legacyAuditRaw);
        if (Array.isArray(logs)) {
          for (const entry of logs.slice(0, 50)) {
            await global.PFOS_DB.addAuthAudit({
              id: entry.id || randomHex(8),
              action: entry.action || '',
              actor: entry.actor || 'system',
              timestamp: entry.timestamp || new Date().toISOString()
            });
          }
        }
      } catch (_) {}
      localStorage.removeItem(LEGACY_KEYS.AUDIT);
    }
  }

  async function addAudit(action, actor) {
    if (!global.PFOS_DB || !global.PFOS_DB.isReady()) return;
    await global.PFOS_DB.addAuthAudit({
      id: crypto.randomUUID ? crypto.randomUUID() : randomHex(8),
      action,
      actor: actor || 'system',
      timestamp: new Date().toISOString()
    });
  }

  function getUsers() {
    if (!global.PFOS_DB || !global.PFOS_DB.isReady()) return [];
    return global.PFOS_DB.getAuthUsers();
  }

  async function saveUsers(users) {
    if (!global.PFOS_DB || !global.PFOS_DB.isReady()) return;
    await global.PFOS_DB.saveAuthUsers(users);
  }

  async function seedDefaultAdmin() {
    const ready = await ensureDbReady();
    if (!ready) return;
    await migrateLegacyLocalStorageToSqlite();

    const users = getUsers();
    if (!users.some((u) => u.role === 'admin')) {
      const salt = randomHex(16);
      const passwordHash = await hashPassword('Admin@1234', salt);
      users.push({
        id: crypto.randomUUID ? crypto.randomUUID() : randomHex(12),
        name: 'System Admin',
        email: 'admin@kosh.app',
        salt,
        passwordHash,
        role: 'admin',
        status: 'active',
        createdAt: new Date().toISOString()
      });
      await saveUsers(users);
      await addAudit('Default admin account initialized in SQLite', 'system');
    }
  }

  function getSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const session = JSON.parse(raw);
      if (Date.now() > session.expiresAt) {
        localStorage.removeItem(SESSION_KEY);
        return null;
      }
      if (global.PFOS_DB && global.PFOS_DB.isReady()) {
        const user = getUsers().find((u) => u.id === session.userId);
        if (!user || user.status !== 'active') {
          localStorage.removeItem(SESSION_KEY);
          return null;
        }
        return {
          ...session,
          name: user.name,
          email: user.email,
          role: user.role,
          permissions: ROLE_PERMISSIONS[user.role] || ROLE_PERMISSIONS.user
        };
      }
      return {
        ...session,
        permissions: ROLE_PERMISSIONS[session.role] || ROLE_PERMISSIONS.user
      };
    } catch (_) {
      return null;
    }
  }

  function createSession(user) {
    const session = {
      token: randomHex(32),
      userId: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      issuedAt: Date.now(),
      expiresAt: Date.now() + SESSION_TTL_MS
    };
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    return session;
  }

  async function logout(redirect = true) {
    const current = getSession();
    if (current) {
      await addAudit(`User logged out: ${current.email}`, current.email);
    }
    localStorage.removeItem(SESSION_KEY);
    if (redirect) {
      window.location.href = 'auth.html';
    }
  }

  function hasPermission(permission, sessionObj) {
    const session = sessionObj || getSession();
    if (!session) return false;
    const perms = ROLE_PERMISSIONS[session.role] || [];
    return perms.includes(permission);
  }

  function requireAuth() {
    const session = getSession();
    if (!session) {
      window.location.href = 'auth.html';
      return null;
    }
    return session;
  }

  function requireAdmin() {
    const session = requireAuth();
    if (!session) return null;
    if (!hasPermission('admin:access', session)) {
      window.location.href = 'index.html?denied=admin';
      return null;
    }
    return session;
  }

  function checkLockout(email) {
    const lockouts = global.PFOS_DB && global.PFOS_DB.isReady() ? global.PFOS_DB.getAuthLockouts() : {};
    const entry = lockouts[email];
    if (!entry) return { locked: false };
    if (entry.lockedUntil && Date.now() < entry.lockedUntil) {
      return { locked: true, remainingSec: Math.ceil((entry.lockedUntil - Date.now()) / 1000) };
    }
    return { locked: false };
  }

  async function recordFailedAttempt(email) {
    if (!global.PFOS_DB || !global.PFOS_DB.isReady()) return;
    const lockouts = global.PFOS_DB.getAuthLockouts();
    const entry = lockouts[email] || { count: 0, lockedUntil: 0 };
    entry.count += 1;
    if (entry.count >= MAX_FAILED_ATTEMPTS) {
      entry.lockedUntil = Date.now() + LOCKOUT_MS;
      entry.count = 0;
      await addAudit(`Account temporarily locked due to failed logins: ${email}`, email);
    }
    lockouts[email] = entry;
    await global.PFOS_DB.saveAuthLockouts(lockouts);
  }

  async function clearFailedAttempts(email) {
    if (!global.PFOS_DB || !global.PFOS_DB.isReady()) return;
    const lockouts = global.PFOS_DB.getAuthLockouts();
    if (lockouts[email]) {
      delete lockouts[email];
      await global.PFOS_DB.saveAuthLockouts(lockouts);
    }
  }

  function validatePasswordStrength(password) {
    if (!password || password.length < 8) return 'Password must be at least 8 characters long.';
    if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      return 'Password must contain at least one letter and one number.';
    }
    return null;
  }

  async function register({ name, email, password }) {
    const ready = await ensureDbReady();
    if (!ready) return { ok: false, error: lastDbError === 'LOCKED_PIN' ? 'Your SQLite vault is PIN-locked. Unlock it above first.' : (lastDbError || 'Local SQLite database is unavailable. Make sure you are running on http/https (not file://) and connected on first load.') };

    const cleanName = (name || '').trim();
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanName) return { ok: false, error: 'Full name is required.' };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { ok: false, error: 'Enter a valid email address.' };
    }
    const pwdError = validatePasswordStrength(password);
    if (pwdError) return { ok: false, error: pwdError };

    const users = getUsers();
    if (users.some((u) => u.email === cleanEmail)) {
      return { ok: false, error: 'An account with this email already exists.' };
    }

    const salt = randomHex(16);
    const passwordHash = await hashPassword(password, salt);
    const newUser = {
      id: crypto.randomUUID ? crypto.randomUUID() : randomHex(12),
      name: cleanName,
      email: cleanEmail,
      salt,
      passwordHash,
      role: 'user',
      status: 'active',
      createdAt: new Date().toISOString()
    };

    users.push(newUser);
    await saveUsers(users);
    const session = createSession(newUser);
    await addAudit(`User registered in SQLite: ${cleanEmail}`, cleanEmail);
    return { ok: true, session };
  }

  async function login({ email, password }) {
    const ready = await ensureDbReady();
    if (!ready) return { ok: false, error: lastDbError === 'LOCKED_PIN' ? 'Your SQLite vault is PIN-locked. Unlock it above first.' : (lastDbError || 'Local SQLite database is unavailable. Make sure you are running on http/https (not file://) and connected on first load.') };

    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail || !password) return { ok: false, error: 'Email and password are required.' };

    const lockState = checkLockout(cleanEmail);
    if (lockState.locked) {
      return { ok: false, error: `Too many failed attempts. Try again in ${lockState.remainingSec}s.` };
    }

    const users = getUsers();
    const user = users.find((u) => u.email === cleanEmail);
    if (!user) {
      await recordFailedAttempt(cleanEmail);
      return { ok: false, error: 'Invalid email or password.' };
    }

    if (user.status === 'suspended') {
      return { ok: false, error: 'This account has been suspended by an administrator.' };
    }

    const computedHash = await hashPassword(password, user.salt);
    if (computedHash !== user.passwordHash) {
      await recordFailedAttempt(cleanEmail);
      return { ok: false, error: 'Invalid email or password.' };
    }

    await clearFailedAttempts(cleanEmail);
    const session = createSession(user);
    await addAudit(`User logged in: ${cleanEmail}`, cleanEmail);
    return { ok: true, session };
  }

  async function deleteOwnAccount() {
    const session = getSession();
    if (!session) return { ok: false, error: 'Not authenticated.' };
    const users = getUsers();
    const remaining = users.filter((u) => u.id !== session.userId);
    if (session.role === 'admin' && !remaining.some((u) => u.role === 'admin')) {
      return { ok: false, error: 'Cannot delete the last remaining administrator.' };
    }
    await saveUsers(remaining);
    await addAudit(`Account self-deleted: ${session.email}`, session.email);
    localStorage.removeItem(SESSION_KEY);
    return { ok: true };
  }

  async function adminToggleStatus(targetUserId) {
    const session = getSession();
    if (!hasPermission('users:manage', session)) return { ok: false, error: 'Unauthorized.' };
    const users = getUsers();
    const target = users.find((u) => u.id === targetUserId);
    if (!target || target.id === session.userId) return { ok: false, error: 'Invalid target.' };
    target.status = target.status === 'active' ? 'suspended' : 'active';
    await saveUsers(users);
    await addAudit(`Set ${target.email} status to ${target.status}`, session.email);
    return { ok: true };
  }

  async function adminToggleRole(targetUserId) {
    const session = getSession();
    if (!hasPermission('roles:manage', session)) return { ok: false, error: 'Unauthorized.' };
    const users = getUsers();
    const target = users.find((u) => u.id === targetUserId);
    if (!target || target.id === session.userId) return { ok: false, error: 'Invalid target.' };
    target.role = target.role === 'admin' ? 'user' : 'admin';
    await saveUsers(users);
    await addAudit(`Changed ${target.email} role to ${target.role}`, session.email);
    return { ok: true };
  }

  async function adminDeleteUser(targetUserId) {
    const session = getSession();
    if (!hasPermission('users:manage', session)) return { ok: false, error: 'Unauthorized.' };
    const users = getUsers();
    const target = users.find((u) => u.id === targetUserId);
    if (!target || target.id === session.userId) return { ok: false, error: 'Invalid target.' };
    await saveUsers(users.filter((u) => u.id !== targetUserId));
    await addAudit(`Deleted user account: ${target.email}`, session.email);
    return { ok: true };
  }

  function getAuditLogs() {
    const session = getSession();
    if (!hasPermission('audit:read', session)) return [];
    return global.PFOS_DB && global.PFOS_DB.isReady() ? global.PFOS_DB.getAuthAudit() : [];
  }

  function getSafeUsersList() {
    const session = getSession();
    if (!hasPermission('users:read', session)) return [];
    return getUsers().map(({ passwordHash, salt, ...safe }) => safe);
  }

  function initAuthPage() {
    const form = document.getElementById('auth-form');
    if (!form) return;

    const pinForm = document.getElementById('vault-pin-form');
    const authPanel = document.getElementById('auth-main-panel');
    const pinMsg = document.getElementById('vault-pin-message');

    if (lastDbError === 'LOCKED_PIN' && pinForm && authPanel) {
      pinForm.classList.remove('hidden');
      authPanel.classList.add('hidden');
      const subtitleEl = document.getElementById('auth-subtitle');
      if (subtitleEl) subtitleEl.textContent = 'Enter your vault PIN to unlock SQLite';
    }

    if (pinForm) {
      pinForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        pinMsg.textContent = '';
        const pin = document.getElementById('vault-pin').value;
        const res = await unlockVaultForAuth(pin);
        if (!res.ok) {
          pinMsg.textContent = res.error;
          return;
        }
        pinForm.classList.add('hidden');
        authPanel.classList.remove('hidden');
        const subtitleEl = document.getElementById('auth-subtitle');
        if (subtitleEl) subtitleEl.textContent = 'Vault unlocked — sign in to continue';
      });
    }

    const existing = getSession();
    if (existing) {
      window.location.href = existing.role === 'admin' ? 'admin.html' : 'index.html';
      return;
    }

    let mode = 'login';
    const tabs = document.querySelectorAll('.tab-btn');
    const nameField = document.getElementById('name-field');
    const submitBtn = document.getElementById('auth-submit');
    const subtitle = document.getElementById('auth-subtitle');
    const msg = document.getElementById('auth-message');

    tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        mode = tab.dataset.mode;
        tabs.forEach((t) => t.classList.toggle('active', t === tab));
        nameField.classList.toggle('hidden', mode === 'login');
        submitBtn.textContent = mode === 'login' ? 'Sign In' : 'Create Account';
        subtitle.textContent =
          mode === 'login'
            ? 'Sign in to access your local SQLite vault'
            : 'Create your account inside local SQLite';
        msg.textContent = '';
      });
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      msg.textContent = '';
      submitBtn.disabled = true;

      const name = document.getElementById('full-name').value;
      const email = document.getElementById('email').value;
      const password = document.getElementById('password').value;

      const result =
        mode === 'signup'
          ? await register({ name, email, password })
          : await login({ email, password });

      submitBtn.disabled = false;

      if (!result.ok) {
        msg.textContent = result.error;
        return;
      }

      window.location.href = result.session.role === 'admin' ? 'admin.html' : 'index.html';
    });
  }

  function initAdminPage() {
    if (document.body.dataset.page !== 'admin') return;

    const session = requireAdmin();
    if (!session) return;

    const tbody = document.getElementById('user-table-body');
    const searchInput = document.getElementById('user-search');
    const auditList = document.getElementById('audit-log-list');
    const adminIdentity = document.getElementById('admin-identity');
    if (adminIdentity) adminIdentity.textContent = `${session.name} (${session.email})`;

    function render(filter = '') {
      const users = getSafeUsersList();
      const filtered = users.filter(
        (u) =>
          u.name.toLowerCase().includes(filter) ||
          u.email.toLowerCase().includes(filter)
      );

      document.getElementById('kpi-total-users').textContent = users.length;
      document.getElementById('kpi-active-users').textContent = users.filter((u) => u.status === 'active').length;
      document.getElementById('kpi-suspended-users').textContent = users.filter((u) => u.status === 'suspended').length;
      document.getElementById('kpi-admin-users').textContent = users.filter((u) => u.role === 'admin').length;

      tbody.innerHTML = filtered
        .map((u) => {
          const isSelf = u.id === session.userId;
          return `
            <tr>
              <td>${u.name}</td>
              <td>${u.email}</td>
              <td><span class="badge ${u.role === 'admin' ? 'role-admin' : 'role-user'}">${u.role}</span></td>
              <td><span class="badge ${u.status}">${u.status}</span></td>
              <td class="action-cell">
                ${
                  isSelf
                    ? '<span class="muted-label">Current Session</span>'
                    : `
                      <button type="button" class="btn-small" data-action="role" data-id="${u.id}">
                        ${u.role === 'admin' ? 'Make User' : 'Make Admin'}
                      </button>
                      <button type="button" class="btn-small ${u.status === 'active' ? 'danger' : ''}" data-action="status" data-id="${u.id}">
                        ${u.status === 'active' ? 'Suspend' : 'Activate'}
                      </button>
                      <button type="button" class="btn-small danger" data-action="delete" data-id="${u.id}">
                        Delete
                      </button>
                    `
                }
              </td>
            </tr>`;
        })
        .join('');

      auditList.innerHTML = getAuditLogs()
        .map(
          (entry) =>
            `<li><strong>${new Date(entry.timestamp).toLocaleString()}</strong> [${entry.actor}] — ${entry.action}</li>`
        )
        .join('');
    }

    tbody.addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const { action, id } = btn.dataset;
      if (action === 'status') await adminToggleStatus(id);
      if (action === 'role') await adminToggleRole(id);
      if (action === 'delete' && confirm('Permanently delete this user account from SQLite?')) {
        await adminDeleteUser(id);
      }
      render(searchInput.value.trim().toLowerCase());
    });

    searchInput.addEventListener('input', (e) =>
      render(e.target.value.trim().toLowerCase())
    );

    document.getElementById('logout-btn').addEventListener('click', () => logout(true));

    document.getElementById('export-btn').addEventListener('click', async () => {
      const payload = {
        exportedAt: new Date().toISOString(),
        storage: 'pfos_vault.sqlite',
        users: getSafeUsersList(),
        audit: getAuditLogs()
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kosh-admin-snapshot-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      await addAudit('Exported admin snapshot', session.email);
      render(searchInput.value.trim().toLowerCase());
    });

    render();
  }

  global.KoshAuth = {
    seedDefaultAdmin,
    hashPassword,
    register,
    login,
    logout,
    getSession,
    hasPermission,
    requireAuth,
    requireAdmin,
    deleteOwnAccount,
    ROLE_PERMISSIONS
  };

  window.addEventListener('DOMContentLoaded', () => {
    seedDefaultAdmin().then(() => {
      initAuthPage();
      initAdminPage();
    });
  });
})(window);
