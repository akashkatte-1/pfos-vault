import express from 'express';
import crypto from 'crypto';
import {
  getServerSecret,
  listUsers,
  findUserByEmail,
  findUserById,
  hasAnyAdminUser,
  insertUser,
  updateUserById,
  deleteUserById,
  addAuditEntry,
  listAuditEntries,
  getLockout,
  setLockout,
  clearLockout,
  listLockoutsMap,
  getUserVault,
  saveUserVault,
  deleteUserVault,
  getStorageBackendName,
  isMongoConfigured
} from './store.js';
import { parseSqliteBufferToVault, mergeVaults } from './sqliteImporter.js';
import {
  ensureStateDefaults,
  getSampleData,
  getEmptyData,
  mergeSyncedVaults,
  processDueRecurringRules,
  processAutoInterest,
  syncNetWorthHistory
} from './financeEngine.js';

const COOKIE_NAME = 'kosh_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 5 * 60 * 1000;

export const ROLE_PERMISSIONS = {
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
  user: ['app:read', 'app:write']
};

function randomHex(bytes = 16) {
  return crypto.randomBytes(bytes).toString('hex');
}

export function hashPassword(password, salt) {
  return crypto.pbkdf2Sync(String(password), String(salt), 100000, 32, 'sha256').toString('hex');
}

function timingSafeHexEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

function generateRecoveryCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  const p1 = Array.from(bytes.slice(0, 4), (b) => chars[b % chars.length]).join('');
  const p2 = Array.from(bytes.slice(4, 8), (b) => chars[b % chars.length]).join('');
  return `KOSH-${p1}-${p2}`;
}

function hashRecoveryCode(rawCode) {
  const rcSalt = randomHex(16);
  const normalized = String(rawCode || '').trim().toUpperCase();
  const digest = hashPassword(normalized, rcSalt);
  return `${rcSalt}:${digest}`;
}

function verifyRecoveryCode(rawCode, storedValue, fallbackSalt) {
  if (!storedValue) return false;
  const normalized = String(rawCode || '').trim().toUpperCase();
  if (!normalized) return false;
  if (storedValue.includes(':')) {
    const [rcSalt, rcDigest] = storedValue.split(':');
    return timingSafeHexEqual(hashPassword(normalized, rcSalt), rcDigest);
  }
  return timingSafeHexEqual(hashPassword(normalized, fallbackSalt), storedValue);
}

function validatePasswordStrength(password) {
  if (!password || password.length < 8) return 'Password must be at least 8 characters long.';
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must contain at least one letter and one number.';
  }
  return null;
}

function validateMobileNo(raw) {
  const s = String(raw || '').trim();
  if (!s) return { ok: true, value: '' };
  const cleaned = s.replace(/[\s()-]/g, '');
  if (!/^\+?[0-9]{7,15}$/.test(cleaned)) {
    return { ok: false, error: 'Enter a valid mobile number (7 to 15 digits).' };
  }
  return { ok: true, value: cleaned };
}

function validateDob(raw) {
  const s = String(raw || '').trim();
  if (!s) return { ok: true, value: '' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return { ok: false, error: 'Date of birth must be in YYYY-MM-DD format.' };
  }
  const parsed = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed > new Date()) {
    return { ok: false, error: 'Enter a valid past date of birth.' };
  }
  return { ok: true, value: s };
}

function signToken(payload, secret) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

function verifyToken(token, secret) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload || Date.now() > payload.exp) return null;
    return payload;
  } catch (_) {
    return null;
  }
}

function parseCookies(req) {
  const raw = req.headers.cookie || '';
  const map = {};
  raw.split(';').forEach((pair) => {
    const idx = pair.indexOf('=');
    if (idx > 0) {
      map[pair.slice(0, idx).trim()] = decodeURIComponent(pair.slice(idx + 1).trim());
    }
  });
  return map;
}

function setSessionCookie(res, token) {
  const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.NETLIFY);
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
  ];
  if (isProd) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

async function ensureAdminSeeded() {
  const adminEmail = (process.env.KOSH_ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPassword = process.env.KOSH_ADMIN_PASSWORD || '';
  if (!adminEmail || !adminPassword) return;
  if (!(await hasAnyAdminUser())) {
    const salt = randomHex(16);
    const now = new Date().toISOString();
    await insertUser({
      id: crypto.randomUUID ? crypto.randomUUID() : randomHex(12),
      name: 'System Admin',
      email: adminEmail,
      mobileNo: '',
      dob: '',
      salt,
      passwordHash: hashPassword(adminPassword, salt),
      role: 'admin',
      status: 'active',
      createdAt: now,
      updatedAt: now,
      securityQuestion: '',
      securityAnswerSalt: '',
      securityAnswerHash: '',
      recoveryCodeHash: ''
    });
    await addAuditEntry('Administrator account initialized', 'system');
  }
}

function sanitizeSession(user) {
  return {
    userId: user.id,
    name: user.name,
    email: user.email,
    mobileNo: user.mobileNo || '',
    dob: user.dob || '',
    role: user.role,
    createdAt: user.createdAt || '',
    permissions: ROLE_PERMISSIONS[user.role] || ROLE_PERMISSIONS.user
  };
}

function getRecoveryStatusForUser(user) {
  return {
    hasSecurityQuestion: Boolean(user.securityQuestion && user.securityAnswerHash),
    securityQuestion: user.securityQuestion || '',
    hasRecoveryCode: Boolean(user.recoveryCodeHash)
  };
}

export function createApiApp() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

  async function loadAndPrepareUserVault(userId) {
    let vault = await getUserVault(userId);
    let dirty = false;
    if (!vault) {
      vault = getEmptyData();
      syncNetWorthHistory(vault);
      dirty = true;
    } else {
      vault = ensureStateDefaults(vault);
    }
    const recCreated = processDueRecurringRules(vault);
    const intCredits = processAutoInterest(vault);
    if (recCreated > 0 || intCredits > 0) dirty = true;
    if (dirty) {
      syncNetWorthHistory(vault);
      await saveUserVault(userId, vault);
    }
    const sizeKB = Math.max(1, Math.round(Buffer.byteLength(JSON.stringify(vault), 'utf8') / 1024));
    return { vault, stats: { sizeKB, backend: getStorageBackendName() } };
  }

  async function requireSession(req, res, next) {
    try {
      const authHeader = req.headers.authorization || '';
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const cookieToken = parseCookies(req)[COOKIE_NAME] || '';
      const token = bearer || cookieToken;
      if (!token) await ensureAdminSeeded();
      const secret = await getServerSecret();
      const payload = verifyToken(token, secret);
      if (!payload) return res.status(401).json({ ok: false, error: 'Authentication required.' });

      const user = await findUserById(payload.userId);
      if (!user || user.status !== 'active') {
        clearSessionCookie(res);
        return res.status(401).json({ ok: false, error: 'Session expired or account suspended.' });
      }
      req.user = user;
      req.session = sanitizeSession(user);
      next();
    } catch (err) {
      next(err);
    }
  }

  function requirePermission(perm) {
    return (req, res, next) => {
      if (!req.session?.permissions?.includes(perm)) {
        return res.status(403).json({ ok: false, error: 'Forbidden: insufficient permissions.' });
      }
      next();
    };
  }

  // ==================== AUTH ROUTES ====================
  app.get('/api/health', (req, res) => {
    res.json({
      ok: true,
      backend: getStorageBackendName(),
      mongoConfigured: isMongoConfigured()
    });
  });

  app.get('/api/auth/session', asyncRoute(async (req, res) => {
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const cookieToken = parseCookies(req)[COOKIE_NAME] || '';
    const token = bearer || cookieToken;
    if (!token) {
      await ensureAdminSeeded();
      return res.json({ ok: true, authenticated: false, session: null });
    }
    const secret = await getServerSecret();
    const payload = verifyToken(token, secret);
    if (!payload) return res.json({ ok: true, authenticated: false, session: null });

    const withVault = req.query.withVault === '1' || req.query.withVault === 'true';
    const [user, vaultData] = await Promise.all([
      findUserById(payload.userId),
      withVault ? loadAndPrepareUserVault(payload.userId) : Promise.resolve(null)
    ]);

    if (!user || user.status !== 'active') {
      clearSessionCookie(res);
      return res.json({ ok: true, authenticated: false, session: null });
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      authenticated: true,
      session: sanitizeSession(user),
      recoveryStatus: getRecoveryStatusForUser(user),
      ...(vaultData ? { vault: vaultData.vault, stats: vaultData.stats } : {})
    });
  }));

  app.post('/api/auth/register', asyncRoute(async (req, res) => {
    await ensureAdminSeeded();

    const { name, email, mobileNo, dob, password, securityQuestion, securityAnswer } = req.body || {};
    const cleanName = String(name || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();

    if (!cleanName) return res.status(400).json({ ok: false, error: 'Full name is required.' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ ok: false, error: 'Enter a valid email address.' });
    }
    const mobileCheck = validateMobileNo(mobileNo);
    if (!mobileCheck.ok) return res.status(400).json({ ok: false, error: mobileCheck.error });
    const dobCheck = validateDob(dob);
    if (!dobCheck.ok) return res.status(400).json({ ok: false, error: dobCheck.error });

    const pwdError = validatePasswordStrength(password);
    if (pwdError) return res.status(400).json({ ok: false, error: pwdError });

    if (await findUserByEmail(cleanEmail)) {
      return res.status(409).json({ ok: false, error: 'An account with this email already exists.' });
    }

    const cleanQ = String(securityQuestion || '').trim();
    const cleanA = String(securityAnswer || '').trim().toLowerCase();
    let securityAnswerSalt = '';
    let securityAnswerHash = '';
    if (cleanQ && cleanA) {
      securityAnswerSalt = randomHex(16);
      securityAnswerHash = hashPassword(cleanA, securityAnswerSalt);
    }

    const recoveryCode = generateRecoveryCode();
    const recoveryCodeHash = hashRecoveryCode(recoveryCode);
    const salt = randomHex(16);
    const now = new Date().toISOString();
    const newUser = {
      id: crypto.randomUUID ? crypto.randomUUID() : randomHex(12),
      name: cleanName,
      email: cleanEmail,
      mobileNo: mobileCheck.value,
      dob: dobCheck.value,
      salt,
      passwordHash: hashPassword(password, salt),
      role: 'user',
      status: 'active',
      createdAt: now,
      updatedAt: now,
      securityQuestion: cleanA ? cleanQ : '',
      securityAnswerSalt,
      securityAnswerHash,
      recoveryCodeHash
    };

    await insertUser(newUser);
    await addAuditEntry(`Account created: ${cleanEmail}`, cleanEmail);

    const initialVault = getEmptyData();
    syncNetWorthHistory(initialVault);
    await saveUserVault(newUser.id, initialVault);

    const secret = await getServerSecret();
    const token = signToken({ userId: newUser.id, exp: Date.now() + SESSION_TTL_MS }, secret);
    setSessionCookie(res, token);

    res.json({
      ok: true,
      token,
      session: sanitizeSession(newUser),
      recoveryCode,
      recoveryStatus: getRecoveryStatusForUser(newUser)
    });
  }));

  app.post('/api/auth/login', asyncRoute(async (req, res) => {
    await ensureAdminSeeded();

    const { email, password } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !password) {
      return res.status(400).json({ ok: false, error: 'Email and password are required.' });
    }

    const lockEntry = await getLockout(cleanEmail);
    if (lockEntry && lockEntry.lockedUntil && Date.now() < lockEntry.lockedUntil) {
      const remainingSec = Math.ceil((lockEntry.lockedUntil - Date.now()) / 1000);
      return res.status(429).json({ ok: false, error: `Too many failed attempts. Try again in ${remainingSec}s.` });
    }

    const user = await findUserByEmail(cleanEmail);
    const recordFailure = async () => {
      const entry = (await getLockout(cleanEmail)) || { count: 0, lockedUntil: 0 };
      entry.count += 1;
      if (entry.count >= MAX_FAILED_ATTEMPTS) {
        entry.lockedUntil = Date.now() + LOCKOUT_MS;
        entry.count = 0;
        await addAuditEntry(`Account temporarily locked due to failed logins: ${cleanEmail}`, cleanEmail);
      }
      await setLockout(cleanEmail, entry);
    };

    if (!user) {
      await recordFailure();
      return res.status(401).json({ ok: false, error: 'Invalid email or password.' });
    }
    if (user.status === 'suspended') {
      return res.status(403).json({ ok: false, error: 'This account has been suspended by an administrator.' });
    }

    const computed = hashPassword(password, user.salt);
    if (!timingSafeHexEqual(computed, user.passwordHash)) {
      await recordFailure();
      return res.status(401).json({ ok: false, error: 'Invalid email or password.' });
    }

    await clearLockout(cleanEmail);
    await addAuditEntry(`User logged in: ${cleanEmail}`, cleanEmail);

    const secret = await getServerSecret();
    const token = signToken({ userId: user.id, exp: Date.now() + SESSION_TTL_MS }, secret);
    setSessionCookie(res, token);
    const vaultData = await loadAndPrepareUserVault(user.id);

    res.json({
      ok: true,
      token,
      session: sanitizeSession(user),
      recoveryStatus: getRecoveryStatusForUser(user),
      vault: vaultData.vault,
      stats: vaultData.stats
    });
  }));

  app.post('/api/auth/logout', asyncRoute(async (req, res) => {
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const cookieToken = parseCookies(req)[COOKIE_NAME] || '';
    const token = bearer || cookieToken;
    const secret = await getServerSecret();
    const payload = verifyToken(token, secret);
    if (payload) {
      const user = await findUserById(payload.userId);
      if (user) {
        await addAuditEntry(`User logged out: ${user.email}`, user.email);
      }
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  }));

  app.get('/api/auth/profile', requireSession, (req, res) => {
    res.json({
      ok: true,
      profile: sanitizeSession(req.user),
      recoveryStatus: getRecoveryStatusForUser(req.user)
    });
  });

  app.put('/api/auth/profile', requireSession, asyncRoute(async (req, res) => {
    const { name, email, mobileNo, dob } = req.body || {};
    const cleanName = String(name !== undefined ? name : req.user.name).trim();
    const cleanEmail = String(email !== undefined ? email : req.user.email).trim().toLowerCase();

    if (!cleanName) return res.status(400).json({ ok: false, error: 'Full name is required.' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ ok: false, error: 'Enter a valid email address.' });
    }
    const mobileCheck = validateMobileNo(mobileNo !== undefined ? mobileNo : req.user.mobileNo);
    if (!mobileCheck.ok) return res.status(400).json({ ok: false, error: mobileCheck.error });
    const dobCheck = validateDob(dob !== undefined ? dob : req.user.dob);
    if (!dobCheck.ok) return res.status(400).json({ ok: false, error: dobCheck.error });

    if (cleanEmail !== req.user.email) {
      const conflict = await findUserByEmail(cleanEmail);
      if (conflict && conflict.id !== req.user.id) {
        return res.status(409).json({ ok: false, error: 'Another account already uses this email.' });
      }
    }

    const updated = await updateUserById(req.user.id, {
      name: cleanName,
      email: cleanEmail,
      mobileNo: mobileCheck.value,
      dob: dobCheck.value
    });
    await addAuditEntry(`Profile updated: ${cleanEmail}`, cleanEmail);

    res.json({
      ok: true,
      session: sanitizeSession(updated)
    });
  }));

  app.post('/api/auth/forgot/lookup', asyncRoute(async (req, res) => {
    await ensureAdminSeeded();
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ ok: false, error: 'Enter a valid email address.' });
    }
    const forgotKey = `forgot:${cleanEmail}`;
    const lockEntry = await getLockout(forgotKey);
    if (lockEntry && lockEntry.lockedUntil && Date.now() < lockEntry.lockedUntil) {
      const remainingSec = Math.ceil((lockEntry.lockedUntil - Date.now()) / 1000);
      return res.status(429).json({ ok: false, error: `Too many recovery attempts. Try again in ${remainingSec}s.` });
    }

    const user = await findUserByEmail(cleanEmail);
    if (!user) return res.status(404).json({ ok: false, error: 'No account found with this email address.' });
    if (user.status === 'suspended') {
      return res.status(403).json({ ok: false, error: 'This account has been suspended by an administrator.' });
    }
    res.json({
      ok: true,
      email: user.email,
      ...getRecoveryStatusForUser(user)
    });
  }));

  app.post('/api/auth/forgot/reset', asyncRoute(async (req, res) => {
    await ensureAdminSeeded();
    const {
      email,
      verificationInput,
      useRecoveryCode = false,
      newPassword,
      confirmPassword,
      newSecurityQuestion = '',
      newSecurityAnswer = ''
    } = req.body || {};

    const cleanEmail = String(email || '').trim().toLowerCase();
    const forgotKey = `forgot:${cleanEmail}`;
    const lockEntry = await getLockout(forgotKey);
    if (lockEntry && lockEntry.lockedUntil && Date.now() < lockEntry.lockedUntil) {
      const remainingSec = Math.ceil((lockEntry.lockedUntil - Date.now()) / 1000);
      return res.status(429).json({ ok: false, error: `Too many recovery attempts. Try again in ${remainingSec}s.` });
    }

    const recordForgotFailure = async () => {
      const entry = (await getLockout(forgotKey)) || { count: 0, lockedUntil: 0 };
      entry.count += 1;
      if (entry.count >= MAX_FAILED_ATTEMPTS) {
        entry.lockedUntil = Date.now() + LOCKOUT_MS;
        entry.count = 0;
        await addAuditEntry(`Password recovery temporarily locked: ${cleanEmail}`, cleanEmail);
      }
      await setLockout(forgotKey, entry);
    };

    const user = await findUserByEmail(cleanEmail);
    if (!user) {
      await recordForgotFailure();
      return res.status(404).json({ ok: false, error: 'No account found with this email address.' });
    }
    if (user.status === 'suspended') {
      return res.status(403).json({ ok: false, error: 'This account has been suspended by an administrator.' });
    }
    if (newPassword !== confirmPassword) {
      return res.status(400).json({ ok: false, error: 'New password and confirmation do not match.' });
    }
    const pwdError = validatePasswordStrength(newPassword);
    if (pwdError) return res.status(400).json({ ok: false, error: pwdError });

    const hasSecQ = Boolean(user.securityQuestion && user.securityAnswerHash);
    let verified = false;
    const patch = {};

    if (useRecoveryCode && user.recoveryCodeHash) {
      verified = verifyRecoveryCode(verificationInput, user.recoveryCodeHash, user.salt);
      if (!verified) {
        await recordForgotFailure();
        return res.status(401).json({ ok: false, error: 'Invalid recovery code. Please check and try again.' });
      }
    } else if (hasSecQ) {
      const normalizedAns = String(verificationInput || '').trim().toLowerCase();
      if (!normalizedAns) return res.status(400).json({ ok: false, error: 'Please enter your security answer.' });
      const ansHash = hashPassword(normalizedAns, user.securityAnswerSalt || user.salt);
      verified = timingSafeHexEqual(ansHash, user.securityAnswerHash);
      if (!verified) {
        await recordForgotFailure();
        return res.status(401).json({ ok: false, error: 'Incorrect security answer. Please try again.' });
      }
    } else {
      const normalizedName = String(verificationInput || '').trim().toLowerCase();
      if (!normalizedName || normalizedName !== String(user.name || '').trim().toLowerCase()) {
        await recordForgotFailure();
        return res.status(401).json({ ok: false, error: 'Full name does not match the registered account.' });
      }
      verified = true;
      const cleanQ = String(newSecurityQuestion || '').trim();
      const cleanA = String(newSecurityAnswer || '').trim().toLowerCase();
      if (cleanQ && cleanA) {
        const aSalt = randomHex(16);
        patch.securityQuestion = cleanQ;
        patch.securityAnswerSalt = aSalt;
        patch.securityAnswerHash = hashPassword(cleanA, aSalt);
      }
    }

    if (!verified) return res.status(401).json({ ok: false, error: 'Verification failed.' });

    const newSalt = randomHex(16);
    patch.salt = newSalt;
    patch.passwordHash = hashPassword(newPassword, newSalt);
    if (!user.recoveryCodeHash) {
      patch.recoveryCodeHash = hashRecoveryCode(generateRecoveryCode());
    }
    await updateUserById(user.id, patch);
    await clearLockout(cleanEmail);
    await clearLockout(forgotKey);
    await addAuditEntry(`Password reset completed: ${cleanEmail}`, cleanEmail);

    res.json({ ok: true });
  }));

  app.post('/api/auth/change-password', requireSession, asyncRoute(async (req, res) => {
    const { currentPassword, newPassword, confirmPassword } = req.body || {};
    const user = req.user;
    if (!timingSafeHexEqual(hashPassword(currentPassword || '', user.salt), user.passwordHash)) {
      return res.status(401).json({ ok: false, error: 'Current password is incorrect.' });
    }
    if (newPassword !== confirmPassword) {
      return res.status(400).json({ ok: false, error: 'New password and confirmation do not match.' });
    }
    const pwdError = validatePasswordStrength(newPassword);
    if (pwdError) return res.status(400).json({ ok: false, error: pwdError });

    const newSalt = randomHex(16);
    await updateUserById(user.id, {
      salt: newSalt,
      passwordHash: hashPassword(newPassword, newSalt)
    });
    await addAuditEntry(`Password changed: ${user.email}`, user.email);
    res.json({ ok: true });
  }));

  app.post('/api/auth/recovery-settings', requireSession, asyncRoute(async (req, res) => {
    const { securityQuestion, securityAnswer, regenerateRecoveryCode = false } = req.body || {};
    const user = req.user;
    const patch = {};
    const cleanQ = String(securityQuestion || '').trim();
    const cleanA = String(securityAnswer || '').trim().toLowerCase();
    if (cleanA) {
      if (!cleanQ) return res.status(400).json({ ok: false, error: 'Please select a security question.' });
      const aSalt = randomHex(16);
      patch.securityQuestion = cleanQ;
      patch.securityAnswerSalt = aSalt;
      patch.securityAnswerHash = hashPassword(cleanA, aSalt);
    }
    let plainCode = '';
    if (regenerateRecoveryCode || !user.recoveryCodeHash) {
      plainCode = generateRecoveryCode();
      patch.recoveryCodeHash = hashRecoveryCode(plainCode);
    }
    const updated = Object.keys(patch).length ? await updateUserById(user.id, patch) : user;
    await addAuditEntry(`Recovery settings updated: ${user.email}`, user.email);
    res.json({
      ok: true,
      recoveryCode: plainCode,
      recoveryStatus: getRecoveryStatusForUser(updated)
    });
  }));

  app.delete('/api/auth/account', requireSession, asyncRoute(async (req, res) => {
    const users = await listUsers();
    const remaining = users.filter((u) => u.id !== req.user.id);
    if (req.user.role === 'admin' && !remaining.some((u) => u.role === 'admin')) {
      return res.status(400).json({ ok: false, error: 'Cannot delete the last remaining administrator.' });
    }
    await deleteUserById(req.user.id);
    await addAuditEntry(`Account self-deleted: ${req.user.email}`, req.user.email);
    await deleteUserVault(req.user.id);
    clearSessionCookie(res);
    res.json({ ok: true });
  }));

  // ==================== VAULT ROUTES (USER-SCOPED -> MONGODB) ====================
  app.get('/api/vault', requireSession, asyncRoute(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const { vault, stats } = await loadAndPrepareUserVault(req.user.id);
    res.json({ ok: true, vault, stats });
  }));

  app.put('/api/vault', requireSession, asyncRoute(async (req, res) => {
    const incoming = ensureStateDefaults(req.body?.vault || req.body);
    syncNetWorthHistory(incoming);
    await saveUserVault(req.user.id, incoming);
    const sizeKB = Math.max(1, Math.round(Buffer.byteLength(JSON.stringify(incoming), 'utf8') / 1024));
    res.json({ ok: true, vault: incoming, stats: { sizeKB, backend: getStorageBackendName() } });
  }));

  app.post('/api/vault/sync', requireSession, asyncRoute(async (req, res) => {
    const incoming = req.body?.vault || req.body;
    const deletedIds = Array.isArray(req.body?.deletedIds) ? req.body.deletedIds : [];
    const existing = await getUserVault(req.user.id);
    const merged = existing
      ? mergeSyncedVaults(existing, incoming, deletedIds)
      : ensureStateDefaults(incoming || getEmptyData());
    processDueRecurringRules(merged);
    processAutoInterest(merged);
    syncNetWorthHistory(merged);
    await saveUserVault(req.user.id, merged);
    const sizeKB = Math.max(1, Math.round(Buffer.byteLength(JSON.stringify(merged), 'utf8') / 1024));
    res.json({ ok: true, vault: merged, stats: { sizeKB, backend: getStorageBackendName() } });
  }));

  app.post('/api/vault/sync-interest', requireSession, asyncRoute(async (req, res) => {
    const vault = ensureStateDefaults((await getUserVault(req.user.id)) || getEmptyData());
    const credits = processAutoInterest(vault);
    syncNetWorthHistory(vault);
    await saveUserVault(req.user.id, vault);
    res.json({ ok: true, credits, vault });
  }));

  app.post('/api/vault/run-recurring', requireSession, asyncRoute(async (req, res) => {
    const vault = ensureStateDefaults((await getUserVault(req.user.id)) || getEmptyData());
    const created = processDueRecurringRules(vault);
    syncNetWorthHistory(vault);
    await saveUserVault(req.user.id, vault);
    res.json({ ok: true, created, vault });
  }));

  app.post('/api/vault/reset', requireSession, asyncRoute(async (req, res) => {
    const mode = req.body?.mode === 'EMPTY' ? 'EMPTY' : 'SAMPLE';
    const vault = mode === 'EMPTY' ? getEmptyData() : getSampleData();
    syncNetWorthHistory(vault);
    await saveUserVault(req.user.id, vault);
    res.json({ ok: true, vault });
  }));

  app.get('/api/vault/export', requireSession, asyncRoute(async (req, res) => {
    const vault = ensureStateDefaults((await getUserVault(req.user.id)) || getEmptyData());
    res.json({
      app: 'Kosh',
      version: 6,
      exportedAt: new Date().toISOString(),
      vault
    });
  }));

  app.post('/api/vault/import', requireSession, asyncRoute(async (req, res) => {
    const raw = req.body?.vault || req.body;
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.accounts)) {
      return res.status(400).json({ ok: false, error: 'Invalid backup payload.' });
    }
    const vault = ensureStateDefaults(raw);
    processAutoInterest(vault);
    syncNetWorthHistory(vault);
    await saveUserVault(req.user.id, vault);
    const sizeKB = Math.max(1, Math.round(Buffer.byteLength(JSON.stringify(vault), 'utf8') / 1024));
    res.json({ ok: true, vault, stats: { sizeKB, backend: getStorageBackendName() } });
  }));

  app.post('/api/vault/import-sqlite', requireSession, asyncRoute(async (req, res) => {
    const { filename = 'upload.sqlite', base64, mode = 'REPLACE', inspectOnly = false } = req.body || {};
    if (!base64 || typeof base64 !== 'string') {
      return res.status(400).json({ ok: false, error: 'SQLite file data is required.' });
    }
    const cleanB64 = base64.includes(',') ? base64.split(',').pop() : base64;
    const buffer = Buffer.from(cleanB64, 'base64');

    let parsed;
    try {
      parsed = await parseSqliteBufferToVault(buffer);
    } catch (err) {
      return res.status(400).json({ ok: false, error: err.message || 'Unable to read SQLite database.' });
    }

    if (inspectOnly) {
      return res.json({ ok: true, preview: true, filename, report: parsed.report });
    }

    let nextVault = parsed.vault;
    if (String(mode).toUpperCase() === 'MERGE') {
      const current = await getUserVault(req.user.id);
      nextVault = mergeVaults(current, parsed.vault);
    }
    processAutoInterest(nextVault);
    syncNetWorthHistory(nextVault);
    await saveUserVault(req.user.id, nextVault);
    await addAuditEntry(`Imported SQLite database (${filename})`, req.user.email);

    const sizeKB = Math.max(1, Math.round(Buffer.byteLength(JSON.stringify(nextVault), 'utf8') / 1024));
    res.json({
      ok: true,
      vault: nextVault,
      report: parsed.report,
      stats: { sizeKB, backend: getStorageBackendName() }
    });
  }));

  // ==================== ADMIN ROUTES (SERVER RBAC) ====================
  async function buildSafeUsersList() {
    const now = Date.now();
    const [users, audit, lockouts] = await Promise.all([
      listUsers(),
      listAuditEntries(300),
      listLockoutsMap()
    ]);

    const safeUsers = users.map(({ _id, passwordHash, salt, securityAnswerHash, securityAnswerSalt, recoveryCodeHash, ...safe }) => {
      const emailLower = (safe.email || '').toLowerCase();
      const userLogs = audit.filter((e) => (e.actor || '').toLowerCase() === emailLower);
      const loginEntry = userLogs.find((e) => (e.action || '').toLowerCase().startsWith('user logged in:'));
      const lock = lockouts[emailLower] || null;
      const isLocked = Boolean(lock && lock.lockedUntil && now < lock.lockedUntil);
      return {
        ...safe,
        mobileNo: safe.mobileNo || '',
        dob: safe.dob || '',
        lastLoginAt: loginEntry ? loginEntry.timestamp : null,
        lastActivityAt: userLogs[0] ? userLogs[0].timestamp : safe.createdAt || null,
        activityCount: userLogs.length,
        failedAttempts: lock ? Number(lock.count || 0) : 0,
        lockedUntil: isLocked ? lock.lockedUntil : null,
        isLocked
      };
    });

    return { users: safeUsers, audit: audit.slice(0, 200) };
  }

  app.get('/api/admin/overview', requireSession, requirePermission('admin:access'), asyncRoute(async (req, res) => {
    const { users, audit } = await buildSafeUsersList();
    res.json({
      ok: true,
      backend: getStorageBackendName(),
      users,
      audit
    });
  }));

  app.post('/api/admin/users/:id/status', requireSession, requirePermission('users:manage'), asyncRoute(async (req, res) => {
    const target = await findUserById(req.params.id);
    if (!target || target.id === req.user.id) return res.status(400).json({ ok: false, error: 'Invalid target.' });
    const nextStatus = target.status === 'active' ? 'suspended' : 'active';
    await updateUserById(target.id, { status: nextStatus });
    await addAuditEntry(`Set ${target.email} status to ${nextStatus}`, req.user.email);
    res.json({ ok: true });
  }));

  app.post('/api/admin/users/:id/role', requireSession, requirePermission('roles:manage'), asyncRoute(async (req, res) => {
    const target = await findUserById(req.params.id);
    if (!target || target.id === req.user.id) return res.status(400).json({ ok: false, error: 'Invalid target.' });
    const nextRole = target.role === 'admin' ? 'user' : 'admin';
    await updateUserById(target.id, { role: nextRole });
    await addAuditEntry(`Changed ${target.email} role to ${nextRole}`, req.user.email);
    res.json({ ok: true });
  }));

  app.post('/api/admin/users/:id/unlock', requireSession, requirePermission('users:manage'), asyncRoute(async (req, res) => {
    const target = await findUserById(req.params.id);
    if (!target) return res.status(404).json({ ok: false, error: 'User not found.' });
    await clearLockout(target.email);
    await addAuditEntry(`Unlocked login lockout for ${target.email}`, req.user.email);
    res.json({ ok: true });
  }));

  app.delete('/api/admin/users/:id', requireSession, requirePermission('users:manage'), asyncRoute(async (req, res) => {
    const target = await findUserById(req.params.id);
    if (!target || target.id === req.user.id) return res.status(400).json({ ok: false, error: 'Invalid target.' });
    await deleteUserById(target.id);
    await addAuditEntry(`Deleted user account: ${target.email}`, req.user.email);
    await deleteUserVault(target.id);
    res.json({ ok: true });
  }));

  app.use((err, req, res, _next) => {
    console.error('[Kosh API Error]', err);
    res.status(500).json({ ok: false, error: err?.message || 'Internal server error.' });
  });

  return app;
}
