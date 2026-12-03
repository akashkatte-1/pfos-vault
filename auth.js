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

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function formatDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString();
  }

  function formatShortDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString();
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

  async function ensureDbReady() {
    if (!global.PFOS_DB) {
      lastDbError = 'Unable to connect to local storage. Please refresh the page.';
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
        .catch(() => {
          lastDbError = 'Unable to initialize local storage. Please refresh and try again.';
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
      await global.PFOS_DB.unlockAndRemovePin(pendingLockedBlob, pin);
      pendingLockedBlob = null;
      lastDbError = '';
      await seedDefaultAdmin();
      return { ok: true };
    } catch (_) {
      return { ok: false, error: 'Incorrect PIN. Please try again.' };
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
      await addAudit('Administrator account initialized', 'system');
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

  function generateRecoveryCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    const part1 = Array.from(bytes.slice(0, 4), (b) => chars[b % chars.length]).join('');
    const part2 = Array.from(bytes.slice(4, 8), (b) => chars[b % chars.length]).join('');
    return `KOSH-${part1}-${part2}`;
  }

  async function hashRecoveryCode(rawCode) {
    const rcSalt = randomHex(16);
    const normalized = String(rawCode || '').trim().toUpperCase();
    const rcDigest = await hashPassword(normalized, rcSalt);
    return `${rcSalt}:${rcDigest}`;
  }

  async function verifyRecoveryCode(rawCode, storedValue, fallbackSalt) {
    if (!storedValue) return false;
    const normalized = String(rawCode || '').trim().toUpperCase();
    if (!normalized) return false;
    if (storedValue.includes(':')) {
      const [rcSalt, rcDigest] = storedValue.split(':');
      return (await hashPassword(normalized, rcSalt)) === rcDigest;
    }
    return (await hashPassword(normalized, fallbackSalt)) === storedValue;
  }

  async function register({ name, email, password, securityQuestion, securityAnswer }) {
    const ready = await ensureDbReady();
    if (!ready) return { ok: false, error: lastDbError === 'LOCKED_PIN' ? 'Your local storage is locked.' : (lastDbError || 'Local storage is unavailable. Please open the app over a web address and try again.') };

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

    const cleanQuestion = String(securityQuestion || '').trim();
    const cleanAnswer = String(securityAnswer || '').trim().toLowerCase();
    let securityAnswerSalt = '';
    let securityAnswerHash = '';
    if (cleanQuestion && cleanAnswer) {
      securityAnswerSalt = randomHex(16);
      securityAnswerHash = await hashPassword(cleanAnswer, securityAnswerSalt);
    }

    const recoveryCode = generateRecoveryCode();
    const recoveryCodeHash = await hashRecoveryCode(recoveryCode);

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
      createdAt: new Date().toISOString(),
      securityQuestion: cleanAnswer ? cleanQuestion : '',
      securityAnswerSalt,
      securityAnswerHash,
      recoveryCodeHash
    };

    users.push(newUser);
    await saveUsers(users);
    const session = createSession(newUser);
    await addAudit(`Account created: ${cleanEmail}`, cleanEmail);
    return { ok: true, session, recoveryCode };
  }

  async function login({ email, password }) {
    const ready = await ensureDbReady();
    if (!ready) return { ok: false, error: lastDbError === 'LOCKED_PIN' ? 'Your local storage is locked.' : (lastDbError || 'Local storage is unavailable. Please open the app over a web address and try again.') };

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

  async function lookupRecoveryInfo(email) {
    const ready = await ensureDbReady();
    if (!ready) return { ok: false, error: lastDbError === 'LOCKED_PIN' ? 'Your local storage is locked.' : (lastDbError || 'Local storage is unavailable.') };

    const cleanEmail = (email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { ok: false, error: 'Enter a valid email address.' };
    }
    const user = getUsers().find((u) => (u.email || '').toLowerCase() === cleanEmail);
    if (!user) {
      return { ok: false, error: 'No account found with this email address.' };
    }
    if (user.status === 'suspended') {
      return { ok: false, error: 'This account has been suspended by an administrator.' };
    }
    return {
      ok: true,
      email: user.email,
      hasSecurityQuestion: Boolean(user.securityQuestion && user.securityAnswerHash),
      securityQuestion: user.securityQuestion || '',
      hasRecoveryCode: Boolean(user.recoveryCodeHash)
    };
  }

  async function resetPassword({
    email,
    verificationInput,
    useRecoveryCode = false,
    newPassword,
    confirmPassword,
    newSecurityQuestion = '',
    newSecurityAnswer = ''
  }) {
    const ready = await ensureDbReady();
    if (!ready) return { ok: false, error: lastDbError === 'LOCKED_PIN' ? 'Your local storage is locked.' : (lastDbError || 'Local storage is unavailable.') };

    const cleanEmail = (email || '').trim().toLowerCase();
    const users = getUsers();
    const idx = users.findIndex((u) => (u.email || '').toLowerCase() === cleanEmail);
    if (idx === -1) return { ok: false, error: 'No account found with this email address.' };

    const user = users[idx];
    if (user.status === 'suspended') {
      return { ok: false, error: 'This account has been suspended by an administrator.' };
    }

    if (newPassword !== confirmPassword) {
      return { ok: false, error: 'New password and confirmation do not match.' };
    }
    const pwdError = validatePasswordStrength(newPassword);
    if (pwdError) return { ok: false, error: pwdError };

    const hasSecQ = Boolean(user.securityQuestion && user.securityAnswerHash);
    let verified = false;

    if (useRecoveryCode && user.recoveryCodeHash) {
      verified = await verifyRecoveryCode(verificationInput, user.recoveryCodeHash, user.salt);
      if (!verified) return { ok: false, error: 'Invalid recovery code. Please check and try again.' };
    } else if (hasSecQ) {
      const normalizedAns = String(verificationInput || '').trim().toLowerCase();
      if (!normalizedAns) return { ok: false, error: 'Please enter your security answer.' };
      const ansHash = await hashPassword(normalizedAns, user.securityAnswerSalt || user.salt);
      verified = ansHash === user.securityAnswerHash;
      if (!verified) return { ok: false, error: 'Incorrect security answer. Please try again.' };
    } else {
      const normalizedName = String(verificationInput || '').trim().toLowerCase();
      if (!normalizedName || normalizedName !== String(user.name || '').trim().toLowerCase()) {
        return { ok: false, error: 'Full name does not match the registered account.' };
      }
      verified = true;
      const cleanQ = String(newSecurityQuestion || '').trim();
      const cleanA = String(newSecurityAnswer || '').trim().toLowerCase();
      if (cleanQ && cleanA) {
        const aSalt = randomHex(16);
        user.securityQuestion = cleanQ;
        user.securityAnswerSalt = aSalt;
        user.securityAnswerHash = await hashPassword(cleanA, aSalt);
      }
    }

    if (!verified) return { ok: false, error: 'Verification failed.' };

    const newSalt = randomHex(16);
    user.salt = newSalt;
    user.passwordHash = await hashPassword(newPassword, newSalt);
    if (!user.recoveryCodeHash) {
      user.recoveryCodeHash = await hashRecoveryCode(generateRecoveryCode());
    }
    users[idx] = user;

    await saveUsers(users);
    await clearFailedAttempts(cleanEmail);
    await addAudit(`Password reset completed: ${cleanEmail}`, cleanEmail);
    return { ok: true };
  }

  async function changePassword({ currentPassword, newPassword, confirmPassword }) {
    const session = getSession();
    if (!session) return { ok: false, error: 'Not authenticated.' };
    const users = getUsers();
    const idx = users.findIndex((u) => u.id === session.userId);
    if (idx === -1) return { ok: false, error: 'User account not found.' };
    const user = users[idx];

    const curHash = await hashPassword(currentPassword || '', user.salt);
    if (curHash !== user.passwordHash) {
      return { ok: false, error: 'Current password is incorrect.' };
    }
    if (newPassword !== confirmPassword) {
      return { ok: false, error: 'New password and confirmation do not match.' };
    }
    const pwdError = validatePasswordStrength(newPassword);
    if (pwdError) return { ok: false, error: pwdError };

    const newSalt = randomHex(16);
    user.salt = newSalt;
    user.passwordHash = await hashPassword(newPassword, newSalt);
    users[idx] = user;
    await saveUsers(users);
    await addAudit(`Password changed: ${user.email}`, user.email);
    return { ok: true };
  }

  function getRecoveryStatus() {
    const session = getSession();
    if (!session) return null;
    const user = getUsers().find((u) => u.id === session.userId);
    if (!user) return null;
    return {
      hasSecurityQuestion: Boolean(user.securityQuestion && user.securityAnswerHash),
      securityQuestion: user.securityQuestion || '',
      hasRecoveryCode: Boolean(user.recoveryCodeHash)
    };
  }

  async function updateRecoverySettings({ securityQuestion, securityAnswer, regenerateRecoveryCode = false }) {
    const session = getSession();
    if (!session) return { ok: false, error: 'Not authenticated.' };
    const users = getUsers();
    const idx = users.findIndex((u) => u.id === session.userId);
    if (idx === -1) return { ok: false, error: 'User account not found.' };
    const user = users[idx];

    const cleanQ = String(securityQuestion || '').trim();
    const cleanA = String(securityAnswer || '').trim().toLowerCase();
    if (cleanA) {
      if (!cleanQ) return { ok: false, error: 'Please select a security question.' };
      const aSalt = randomHex(16);
      user.securityQuestion = cleanQ;
      user.securityAnswerSalt = aSalt;
      user.securityAnswerHash = await hashPassword(cleanA, aSalt);
    }

    let plainRecoveryCode = '';
    if (regenerateRecoveryCode || !user.recoveryCodeHash) {
      plainRecoveryCode = generateRecoveryCode();
      user.recoveryCodeHash = await hashRecoveryCode(plainRecoveryCode);
    }

    users[idx] = user;
    await saveUsers(users);
    await addAudit(`Recovery settings updated: ${user.email}`, user.email);
    return { ok: true, recoveryCode: plainRecoveryCode };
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

  async function adminUnlockUser(targetUserId) {
    const session = getSession();
    if (!hasPermission('users:manage', session)) return { ok: false, error: 'Unauthorized.' };
    const target = getUsers().find((u) => u.id === targetUserId);
    if (!target) return { ok: false, error: 'User not found.' };
    await clearFailedAttempts(target.email);
    await addAudit(`Unlocked login lockout for ${target.email}`, session.email);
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
    const logs = getAuditLogs();
    const lockouts = global.PFOS_DB && global.PFOS_DB.isReady() ? global.PFOS_DB.getAuthLockouts() : {};
    const now = Date.now();

    return getUsers().map(({ passwordHash, salt, securityAnswerHash, securityAnswerSalt, recoveryCodeHash, ...safe }) => {
      const emailLower = (safe.email || '').toLowerCase();
      const userLogs = logs.filter((entry) => (entry.actor || '').toLowerCase() === emailLower);
      const loginEntry = userLogs.find((entry) => (entry.action || '').toLowerCase().startsWith('user logged in:'));
      const lock = lockouts[emailLower] || null;
      const isLocked = Boolean(lock && lock.lockedUntil && now < lock.lockedUntil);
      return {
        ...safe,
        lastLoginAt: loginEntry ? loginEntry.timestamp : null,
        lastActivityAt: userLogs[0] ? userLogs[0].timestamp : safe.createdAt || null,
        activityCount: userLogs.length,
        failedAttempts: lock ? Number(lock.count || 0) : 0,
        lockedUntil: isLocked ? lock.lockedUntil : null,
        isLocked
      };
    });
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
      if (subtitleEl) subtitleEl.textContent = 'One-time PIN unlock to migrate your saved data';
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
        if (subtitleEl) subtitleEl.textContent = 'PIN disabled — sign in to continue';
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
    const secFields = document.getElementById('security-setup-fields');
    const forgotLink = document.getElementById('forgot-password-link');
    const submitBtn = document.getElementById('auth-submit');
    const subtitle = document.getElementById('auth-subtitle');
    const msg = document.getElementById('auth-message');

    const forgotPanel = document.getElementById('forgot-panel');
    const forgotEmailForm = document.getElementById('forgot-email-form');
    const forgotResetForm = document.getElementById('forgot-reset-form');
    const forgotEmailInput = document.getElementById('forgot-email');
    const forgotEmailMsg = document.getElementById('forgot-email-message');
    const forgotResetMsg = document.getElementById('forgot-reset-message');
    const forgotBadge = document.getElementById('forgot-account-badge');
    const forgotVerifyLabel = document.getElementById('forgot-verify-label');
    const forgotQuestionText = document.getElementById('forgot-question-text');
    const forgotVerifyInput = document.getElementById('forgot-verify-input');
    const forgotToggleCodeBtn = document.getElementById('forgot-toggle-code-btn');
    const forgotLegacySetup = document.getElementById('forgot-legacy-setup');

    let recoveryCtx = null;
    let usingRecoveryCode = false;

    function showAuthPanel(targetMode = 'login', successBanner = '', prefillEmail = '') {
      if (forgotPanel) forgotPanel.classList.add('hidden');
      if (authPanel) authPanel.classList.remove('hidden');
      mode = targetMode;
      tabs.forEach((t) => t.classList.toggle('active', t.dataset.mode === mode));
      if (nameField) nameField.classList.toggle('hidden', mode === 'login');
      if (secFields) secFields.classList.toggle('hidden', mode === 'login');
      if (forgotLink) forgotLink.classList.toggle('hidden', mode !== 'login');
      submitBtn.textContent = mode === 'login' ? 'Sign In' : 'Create Account';
      subtitle.textContent =
        mode === 'login'
          ? 'Sign in to manage your personal finances'
          : 'Create your personal Kosh account';
      msg.className = successBanner ? 'form-message success' : 'form-message';
      msg.textContent = successBanner;
      if (prefillEmail) {
        document.getElementById('email').value = prefillEmail;
        document.getElementById('password').value = '';
        document.getElementById('password').focus();
      }
    }

    function renderRecoveryStep() {
      if (!recoveryCtx) return;
      forgotBadge.textContent = recoveryCtx.email;
      forgotVerifyInput.value = '';
      forgotResetMsg.textContent = '';

      if (usingRecoveryCode && recoveryCtx.hasRecoveryCode) {
        forgotVerifyLabel.textContent = 'Recovery Code';
        forgotQuestionText.textContent = 'Enter your personal recovery code (format: KOSH-XXXX-XXXX).';
        forgotVerifyInput.placeholder = 'KOSH-XXXX-XXXX';
        forgotToggleCodeBtn.textContent = recoveryCtx.hasSecurityQuestion ? 'Use security question' : 'Verify with full name';
        forgotLegacySetup.classList.add('hidden');
      } else if (recoveryCtx.hasSecurityQuestion) {
        forgotVerifyLabel.textContent = 'Security Question';
        forgotQuestionText.textContent = recoveryCtx.securityQuestion;
        forgotVerifyInput.placeholder = 'Enter your security answer';
        forgotToggleCodeBtn.textContent = 'Use recovery code';
        forgotLegacySetup.classList.add('hidden');
      } else {
        forgotVerifyLabel.textContent = 'Account Verification';
        forgotQuestionText.textContent = 'No security question was set on this account yet. Enter the Full Name registered on this account to verify.';
        forgotVerifyInput.placeholder = 'Enter your registered full name';
        forgotToggleCodeBtn.textContent = 'Use recovery code';
        forgotLegacySetup.classList.remove('hidden');
      }

      if (forgotToggleCodeBtn) {
        forgotToggleCodeBtn.classList.toggle('hidden', !recoveryCtx.hasRecoveryCode);
      }
    }

    tabs.forEach((tab) => {
      tab.addEventListener('click', () => showAuthPanel(tab.dataset.mode));
    });

    if (forgotLink && forgotPanel) {
      forgotLink.addEventListener('click', () => {
        authPanel.classList.add('hidden');
        forgotPanel.classList.remove('hidden');
        forgotEmailForm.classList.remove('hidden');
        forgotResetForm.classList.add('hidden');
        forgotEmailMsg.textContent = '';
        forgotResetMsg.textContent = '';
        const typedEmail = (document.getElementById('email')?.value || '').trim();
        if (typedEmail && forgotEmailInput) forgotEmailInput.value = typedEmail;
        subtitle.textContent = 'Reset your Kosh password';
        setTimeout(() => forgotEmailInput?.focus(), 30);
      });
    }

    ['forgot-back-btn-1', 'forgot-back-btn-2'].forEach((btnId) => {
      const btn = document.getElementById(btnId);
      if (btn) btn.addEventListener('click', () => showAuthPanel('login'));
    });

    const changeEmailBtn = document.getElementById('forgot-change-email-btn');
    if (changeEmailBtn) {
      changeEmailBtn.addEventListener('click', () => {
        forgotResetForm.classList.add('hidden');
        forgotEmailForm.classList.remove('hidden');
        forgotEmailMsg.textContent = '';
        forgotResetMsg.textContent = '';
      });
    }

    if (forgotToggleCodeBtn) {
      forgotToggleCodeBtn.addEventListener('click', () => {
        usingRecoveryCode = !usingRecoveryCode;
        renderRecoveryStep();
      });
    }

    if (forgotEmailForm) {
      forgotEmailForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        forgotEmailMsg.textContent = '';
        const btn = document.getElementById('forgot-email-submit');
        btn.disabled = true;
        const res = await lookupRecoveryInfo(forgotEmailInput.value);
        btn.disabled = false;
        if (!res.ok) {
          forgotEmailMsg.textContent = res.error;
          return;
        }
        recoveryCtx = res;
        usingRecoveryCode = false;
        forgotEmailForm.classList.add('hidden');
        forgotResetForm.classList.remove('hidden');
        renderRecoveryStep();
        setTimeout(() => forgotVerifyInput?.focus(), 30);
      });
    }

    if (forgotResetForm) {
      forgotResetForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        forgotResetMsg.className = 'form-message';
        forgotResetMsg.textContent = '';
        if (!recoveryCtx) return;

        const btn = document.getElementById('forgot-reset-submit');
        btn.disabled = true;
        const res = await resetPassword({
          email: recoveryCtx.email,
          verificationInput: forgotVerifyInput.value,
          useRecoveryCode: usingRecoveryCode,
          newPassword: document.getElementById('forgot-new-password').value,
          confirmPassword: document.getElementById('forgot-confirm-password').value,
          newSecurityQuestion: document.getElementById('forgot-new-question')?.value || '',
          newSecurityAnswer: document.getElementById('forgot-new-answer')?.value || ''
        });
        btn.disabled = false;

        if (!res.ok) {
          forgotResetMsg.textContent = res.error;
          return;
        }

        document.getElementById('forgot-new-password').value = '';
        document.getElementById('forgot-confirm-password').value = '';
        showAuthPanel('login', 'Password reset successfully! Sign in with your new password.', recoveryCtx.email);
      });
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      msg.className = 'form-message';
      msg.textContent = '';

      const name = document.getElementById('full-name').value;
      const email = document.getElementById('email').value;
      const password = document.getElementById('password').value;
      const securityQuestion = document.getElementById('security-question')?.value || '';
      const securityAnswer = document.getElementById('security-answer')?.value || '';

      if (mode === 'signup' && !securityAnswer.trim()) {
        msg.textContent = 'Please enter a security answer for future password recovery.';
        return;
      }

      submitBtn.disabled = true;
      const result =
        mode === 'signup'
          ? await register({ name, email, password, securityQuestion, securityAnswer })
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
    const banner = document.getElementById('admin-db-banner');
    const bannerText = document.getElementById('admin-db-banner-text');
    const detailModal = document.getElementById('user-detail-modal');
    const detailTitle = document.getElementById('user-detail-title');
    const detailSubtitle = document.getElementById('user-detail-subtitle');
    const detailBody = document.getElementById('user-detail-body');
    const closeDetailBtn = document.getElementById('close-user-detail');

    if (adminIdentity) adminIdentity.textContent = `${session.name} (${session.email})`;

    function closeUserDetail() {
      if (detailModal) detailModal.classList.add('hidden');
    }

    function openUserDetail(userId) {
      if (!detailModal || !detailBody) return;
      const users = getSafeUsersList();
      const u = users.find((x) => x.id === userId);
      if (!u) return;

      const emailLower = (u.email || '').toLowerCase();
      const userLogs = getAuditLogs().filter(
        (entry) =>
          (entry.actor || '').toLowerCase() === emailLower ||
          (entry.action || '').toLowerCase().includes(emailLower)
      );

      detailTitle.textContent = u.name || 'User Details';
      detailSubtitle.textContent = `${u.email} · ID: ${u.id}`;

      const lockStatus = u.isLocked
        ? `Locked until ${formatDateTime(new Date(u.lockedUntil).toISOString())}`
        : u.failedAttempts > 0
          ? `${u.failedAttempts} failed attempt(s)`
          : 'Not locked';

      detailBody.innerHTML = `
        <div class="detail-grid">
          <div class="detail-item"><span>Role</span><strong>${escapeHtml(u.role)}</strong></div>
          <div class="detail-item"><span>Account Status</span><strong>${escapeHtml(u.status)}</strong></div>
          <div class="detail-item"><span>Joined On</span><strong>${escapeHtml(formatDateTime(u.createdAt))}</strong></div>
          <div class="detail-item"><span>Last Login</span><strong>${escapeHtml(formatDateTime(u.lastLoginAt))}</strong></div>
          <div class="detail-item"><span>Last Activity</span><strong>${escapeHtml(formatDateTime(u.lastActivityAt))}</strong></div>
          <div class="detail-item"><span>Lockout State</span><strong>${escapeHtml(lockStatus)}</strong></div>
        </div>
        ${
          u.isLocked
            ? `<div style="margin-bottom:0.85rem;"><button type="button" class="btn-small" data-detail-unlock="${escapeHtml(u.id)}">Clear Login Lockout</button></div>`
            : ''
        }
        <p class="detail-section-title">User Activity (${userLogs.length})</p>
        <ul class="audit-list">
          ${
            userLogs.length
              ? userLogs
                  .slice(0, 20)
                  .map(
                    (entry) =>
                      `<li><strong>${escapeHtml(formatDateTime(entry.timestamp))}</strong> [${escapeHtml(entry.actor)}] — ${escapeHtml(entry.action)}</li>`
                  )
                  .join('')
              : '<li>No recorded activity for this user yet.</li>'
          }
        </ul>
      `;

      const unlockBtn = detailBody.querySelector('[data-detail-unlock]');
      if (unlockBtn) {
        unlockBtn.addEventListener('click', async () => {
          await adminUnlockUser(u.id);
          render(searchInput.value.trim().toLowerCase());
          openUserDetail(u.id);
        });
      }

      detailModal.classList.remove('hidden');
    }

    if (closeDetailBtn) closeDetailBtn.addEventListener('click', closeUserDetail);
    if (detailModal) {
      detailModal.addEventListener('click', (e) => {
        if (e.target === detailModal) closeUserDetail();
      });
    }

    function updateBanner(usersCount) {
      if (!banner || !bannerText) return;
      if (!global.PFOS_DB || !global.PFOS_DB.isReady()) {
        banner.className = 'notice-banner error';
        bannerText.textContent =
          lastDbError === 'LOCKED_PIN'
            ? 'Local SQLite vault is locked with a legacy PIN. Sign out and unlock on the Sign In page to view users.'
            : lastDbError || 'Local SQLite database is not initialized. Refresh the page or check network/storage permissions.';
        return;
      }
      const stats = global.PFOS_DB.getStats();
      banner.className = 'notice-banner info';
      bannerText.textContent = `Local Vault (${stats.backend}, ${stats.sizeKB} KB) — Showing ${usersCount} user account${usersCount === 1 ? '' : 's'} stored on this browser/device. Note: Accounts created on other devices are stored locally on those devices.`;
    }

    function render(filter = '') {
      const users = getSafeUsersList();
      updateBanner(users.length);

      const filtered = users.filter(
        (u) =>
          (u.name || '').toLowerCase().includes(filter) ||
          (u.email || '').toLowerCase().includes(filter) ||
          (u.role || '').toLowerCase().includes(filter)
      );

      document.getElementById('kpi-total-users').textContent = users.length;
      document.getElementById('kpi-active-users').textContent = users.filter((u) => u.status === 'active').length;
      document.getElementById('kpi-suspended-users').textContent = users.filter((u) => u.status === 'suspended').length;
      const lockedEl = document.getElementById('kpi-locked-users');
      if (lockedEl) lockedEl.textContent = users.filter((u) => u.isLocked).length;
      document.getElementById('kpi-admin-users').textContent = users.filter((u) => u.role === 'admin').length;

      if (!filtered.length) {
        tbody.innerHTML = `<tr><td colspan="7" class="empty-cell">${
          users.length === 0 ? 'No user accounts found in local database.' : 'No users match your search filter.'
        }</td></tr>`;
      } else {
        tbody.innerHTML = filtered
          .map((u) => {
            const isSelf = u.id === session.userId;
            return `
              <tr>
                <td>
                  <div class="user-cell-name">${escapeHtml(u.name)}</div>
                  <span class="user-subtext">${escapeHtml((u.id || '').slice(0, 12))}</span>
                </td>
                <td>${escapeHtml(u.email)}</td>
                <td><span class="badge ${u.role === 'admin' ? 'role-admin' : 'role-user'}">${escapeHtml(u.role)}</span></td>
                <td>
                  <span class="badge ${u.status === 'active' ? 'active' : 'suspended'}">${escapeHtml(u.status)}</span>
                  ${u.isLocked ? '<span class="badge locked">Locked</span>' : ''}
                </td>
                <td>${escapeHtml(formatShortDate(u.createdAt))}</td>
                <td>${escapeHtml(formatDateTime(u.lastActivityAt))}</td>
                <td class="action-cell">
                  <button type="button" class="btn-small" data-action="details" data-id="${escapeHtml(u.id)}">Details</button>
                  ${
                    u.isLocked
                      ? `<button type="button" class="btn-small" data-action="unlock" data-id="${escapeHtml(u.id)}">Unlock</button>`
                      : ''
                  }
                  ${
                    isSelf
                      ? '<span class="muted-label">Current Session</span>'
                      : `
                        <button type="button" class="btn-small" data-action="role" data-id="${escapeHtml(u.id)}">
                          ${u.role === 'admin' ? 'Make User' : 'Make Admin'}
                        </button>
                        <button type="button" class="btn-small ${u.status === 'active' ? 'danger' : ''}" data-action="status" data-id="${escapeHtml(u.id)}">
                          ${u.status === 'active' ? 'Suspend' : 'Activate'}
                        </button>
                        <button type="button" class="btn-small danger" data-action="delete" data-id="${escapeHtml(u.id)}">
                          Delete
                        </button>
                      `
                  }
                </td>
              </tr>`;
          })
          .join('');
      }

      const logs = getAuditLogs();
      auditList.innerHTML = logs.length
        ? logs
            .map(
              (entry) =>
                `<li><strong>${escapeHtml(formatDateTime(entry.timestamp))}</strong> [${escapeHtml(entry.actor)}] — ${escapeHtml(entry.action)}</li>`
            )
            .join('')
        : '<li>No recorded activity yet.</li>';
    }

    tbody.addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const { action, id } = btn.dataset;
      if (action === 'details') {
        openUserDetail(id);
        return;
      }
      if (action === 'unlock') await adminUnlockUser(id);
      if (action === 'status') await adminToggleStatus(id);
      if (action === 'role') await adminToggleRole(id);
      if (action === 'delete' && confirm('Permanently delete this user account?')) {
        await adminDeleteUser(id);
      }
      render(searchInput.value.trim().toLowerCase());
    });

    searchInput.addEventListener('input', (e) =>
      render(e.target.value.trim().toLowerCase())
    );

    const refreshBtn = document.getElementById('refresh-admin-btn');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', () => render(searchInput.value.trim().toLowerCase()));
    }

    document.getElementById('logout-btn').addEventListener('click', () => logout(true));

    document.getElementById('export-btn').addEventListener('click', async () => {
      const payload = {
        exportedAt: new Date().toISOString(),
        app: 'Kosh',
        users: getSafeUsersList(),
        lockouts: global.PFOS_DB && global.PFOS_DB.isReady() ? global.PFOS_DB.getAuthLockouts() : {},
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
    lookupRecoveryInfo,
    resetPassword,
    changePassword,
    getRecoveryStatus,
    updateRecoverySettings,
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
