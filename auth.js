/* Kosh PFOS v5 — Authentication & RBAC Authorization Module
 * Uses isolated keys (kosh_auth_*_v1) so existing PFOS finance DB data is NEVER touched.
 */
(function (global) {
  'use strict';

  const AUTH_KEYS = {
    USERS: 'kosh_auth_users_v1',
    SESSION: 'kosh_auth_session_v1',
    AUDIT: 'kosh_auth_audit_v1',
    LOCKOUT: 'kosh_auth_lockout_v1'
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
  const LOCKOUT_MS = 5 * 60 * 1000; // 5 minutes
  const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

  function readJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function writeJSON(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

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

  function addAudit(action, actor) {
    const logs = readJSON(AUTH_KEYS.AUDIT, []);
    logs.unshift({
      id: crypto.randomUUID ? crypto.randomUUID() : randomHex(8),
      action,
      actor: actor || 'system',
      timestamp: new Date().toISOString()
    });
    writeJSON(AUTH_KEYS.AUDIT, logs.slice(0, 200));
  }

  function getUsers() {
    return readJSON(AUTH_KEYS.USERS, []);
  }

  function saveUsers(users) {
    writeJSON(AUTH_KEYS.USERS, users);
  }

  async function seedDefaultAdmin() {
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
      saveUsers(users);
      addAudit('Default admin account initialized', 'system');
    }
  }

  function getSession() {
    const session = readJSON(AUTH_KEYS.SESSION, null);
    if (!session) return null;
    if (Date.now() > session.expiresAt) {
      localStorage.removeItem(AUTH_KEYS.SESSION);
      return null;
    }
    // Live check against user record so suspended/deleted users are revoked immediately
    const user = getUsers().find((u) => u.id === session.userId);
    if (!user || user.status !== 'active') {
      localStorage.removeItem(AUTH_KEYS.SESSION);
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
    writeJSON(AUTH_KEYS.SESSION, session);
    return session;
  }

  function logout(redirect = true) {
    const current = readJSON(AUTH_KEYS.SESSION, null);
    if (current) {
      addAudit(`User logged out: ${current.email}`, current.email);
    }
    localStorage.removeItem(AUTH_KEYS.SESSION);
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
    const lockouts = readJSON(AUTH_KEYS.LOCKOUT, {});
    const entry = lockouts[email];
    if (!entry) return { locked: false };
    if (entry.lockedUntil && Date.now() < entry.lockedUntil) {
      const remainingSec = Math.ceil((entry.lockedUntil - Date.now()) / 1000);
      return { locked: true, remainingSec };
    }
    return { locked: false };
  }

  function recordFailedAttempt(email) {
    const lockouts = readJSON(AUTH_KEYS.LOCKOUT, {});
    const entry = lockouts[email] || { count: 0, lockedUntil: 0 };
    entry.count += 1;
    if (entry.count >= MAX_FAILED_ATTEMPTS) {
      entry.lockedUntil = Date.now() + LOCKOUT_MS;
      entry.count = 0;
      addAudit(`Account temporarily locked due to failed logins: ${email}`, email);
    }
    lockouts[email] = entry;
    writeJSON(AUTH_KEYS.LOCKOUT, lockouts);
  }

  function clearFailedAttempts(email) {
    const lockouts = readJSON(AUTH_KEYS.LOCKOUT, {});
    if (lockouts[email]) {
      delete lockouts[email];
      writeJSON(AUTH_KEYS.LOCKOUT, lockouts);
    }
  }

  function validatePasswordStrength(password) {
    if (!password || password.length < 8) {
      return 'Password must be at least 8 characters long.';
    }
    if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      return 'Password must contain at least one letter and one number.';
    }
    return null;
  }

  async function register({ name, email, password }) {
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
    saveUsers(users);
    const session = createSession(newUser);
    addAudit(`User registered: ${cleanEmail}`, cleanEmail);
    return { ok: true, session };
  }

  async function login({ email, password }) {
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail || !password) {
      return { ok: false, error: 'Email and password are required.' };
    }

    const lockState = checkLockout(cleanEmail);
    if (lockState.locked) {
      return {
        ok: false,
        error: `Too many failed attempts. Try again in ${lockState.remainingSec}s.`
      };
    }

    const users = getUsers();
    const user = users.find((u) => u.email === cleanEmail);
    if (!user) {
      recordFailedAttempt(cleanEmail);
      return { ok: false, error: 'Invalid email or password.' };
    }

    if (user.status === 'suspended') {
      return { ok: false, error: 'This account has been suspended by an administrator.' };
    }

    const computedHash = await hashPassword(password, user.salt);
    if (computedHash !== user.passwordHash) {
      recordFailedAttempt(cleanEmail);
      return { ok: false, error: 'Invalid email or password.' };
    }

    clearFailedAttempts(cleanEmail);
    const session = createSession(user);
    addAudit(`User logged in: ${cleanEmail}`, cleanEmail);
    return { ok: true, session };
  }

  async function changePassword(currentPassword, newPassword) {
    const session = getSession();
    if (!session) return { ok: false, error: 'Not authenticated.' };
    const pwdError = validatePasswordStrength(newPassword);
    if (pwdError) return { ok: false, error: pwdError };

    const users = getUsers();
    const user = users.find((u) => u.id === session.userId);
    if (!user) return { ok: false, error: 'User not found.' };

    const currentHash = await hashPassword(currentPassword, user.salt);
    if (currentHash !== user.passwordHash) {
      return { ok: false, error: 'Current password is incorrect.' };
    }

    user.salt = randomHex(16);
    user.passwordHash = await hashPassword(newPassword, user.salt);
    saveUsers(users);
    addAudit(`Password changed for ${user.email}`, user.email);
    return { ok: true };
  }

  function deleteOwnAccount() {
    const session = getSession();
    if (!session) return { ok: false, error: 'Not authenticated.' };
    const users = getUsers();
    const remaining = users.filter((u) => u.id !== session.userId);
    if (session.role === 'admin' && !remaining.some((u) => u.role === 'admin')) {
      return { ok: false, error: 'Cannot delete the last remaining administrator.' };
    }
    saveUsers(remaining);
    addAudit(`Account self-deleted: ${session.email}`, session.email);
    localStorage.removeItem(AUTH_KEYS.SESSION);
    return { ok: true };
  }

  // Admin-only mutations (enforced via RBAC)
  function adminToggleStatus(targetUserId) {
    const session = getSession();
    if (!hasPermission('users:manage', session)) {
      return { ok: false, error: 'Unauthorized.' };
    }
    const users = getUsers();
    const target = users.find((u) => u.id === targetUserId);
    if (!target) return { ok: false, error: 'User not found.' };
    if (target.id === session.userId) {
      return { ok: false, error: 'You cannot suspend your own account.' };
    }

    target.status = target.status === 'active' ? 'suspended' : 'active';
    saveUsers(users);
    addAudit(`Set ${target.email} status to ${target.status}`, session.email);
    return { ok: true, user: target };
  }

  function adminToggleRole(targetUserId) {
    const session = getSession();
    if (!hasPermission('roles:manage', session)) {
      return { ok: false, error: 'Unauthorized.' };
    }
    const users = getUsers();
    const target = users.find((u) => u.id === targetUserId);
    if (!target) return { ok: false, error: 'User not found.' };
    if (target.id === session.userId) {
      return { ok: false, error: 'You cannot demote your own admin role.' };
    }

    target.role = target.role === 'admin' ? 'user' : 'admin';
    saveUsers(users);
    addAudit(`Changed ${target.email} role to ${target.role}`, session.email);
    return { ok: true, user: target };
  }

  function adminDeleteUser(targetUserId) {
    const session = getSession();
    if (!hasPermission('users:manage', session)) {
      return { ok: false, error: 'Unauthorized.' };
    }
    const users = getUsers();
    const target = users.find((u) => u.id === targetUserId);
    if (!target) return { ok: false, error: 'User not found.' };
    if (target.id === session.userId) {
      return { ok: false, error: 'Cannot delete your active admin session here.' };
    }
    const updated = users.filter((u) => u.id !== targetUserId);
    saveUsers(updated);
    addAudit(`Deleted user account: ${target.email}`, session.email);
    return { ok: true };
  }

  function getAuditLogs() {
    const session = getSession();
    if (!hasPermission('audit:read', session)) return [];
    return readJSON(AUTH_KEYS.AUDIT, []);
  }

  function getSafeUsersList() {
    const session = getSession();
    if (!hasPermission('users:read', session)) return [];
    return getUsers().map(({ passwordHash, salt, ...safe }) => safe);
  }

  // Page Initializers for auth.html and admin.html
  function initAuthPage() {
    const form = document.getElementById('auth-form');
    if (!form) return;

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
            ? 'Sign in to access your offline vault'
            : 'Create your encrypted personal account';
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

      window.location.href =
        result.session.role === 'admin' ? 'admin.html' : 'index.html';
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

    tbody.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const { action, id } = btn.dataset;
      if (action === 'status') adminToggleStatus(id);
      if (action === 'role') adminToggleRole(id);
      if (action === 'delete' && confirm('Permanently delete this user account?')) {
        adminDeleteUser(id);
      }
      render(searchInput.value.trim().toLowerCase());
    });

    searchInput.addEventListener('input', (e) =>
      render(e.target.value.trim().toLowerCase())
    );

    document.getElementById('logout-btn').addEventListener('click', () => logout(true));

    document.getElementById('export-btn').addEventListener('click', () => {
      const payload = {
        exportedAt: new Date().toISOString(),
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
      addAudit('Exported admin snapshot', session.email);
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
    changePassword,
    deleteOwnAccount,
    ROLE_PERMISSIONS
  };

  seedDefaultAdmin().then(() => {
    initAuthPage();
    initAdminPage();
  });
})(window);
