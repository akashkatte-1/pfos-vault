import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { MongoClient, ServerApiVersion } from 'mongodb';

const IS_NETLIFY = Boolean(process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME);
const LOCAL_DATA_DIR = IS_NETLIFY
  ? path.join('/tmp', 'kosh-pfos-data')
  : path.join(process.cwd(), 'server', 'data');

let mongoClient = null;
let mongoDb = null;
let mongoConnectPromise = null;
let mongoIndexesReady = false;
let injectedMongoDb = null;

export function setTestMongoDb(db) {
  injectedMongoDb = db || null;
}

function getMongoUri() {
  return String(process.env.MONGODB_URI || '').trim().replace(/^['"]|['"]$/g, '');
}

function getMongoDbName() {
  return String(process.env.MONGODB_DB_NAME || 'vault_db').trim() || 'vault_db';
}

export function isMongoConfigured() {
  return Boolean(injectedMongoDb || getMongoUri());
}

async function getMongoDb() {
  if (injectedMongoDb) return injectedMongoDb;
  const uri = getMongoUri();
  if (!uri) return null;
  if (mongoDb) return mongoDb;
  if (!mongoConnectPromise) {
    mongoConnectPromise = (async () => {
      const client = new MongoClient(uri, {
        serverApi: {
          version: ServerApiVersion.v1,
          strict: false,
          deprecationErrors: false
        },
        autoSelectFamily: false,
        serverSelectionTimeoutMS: 8000,
        connectTimeoutMS: 8000,
        maxPoolSize: 5
      });
      await client.connect();
      mongoClient = client;
      mongoDb = client.db(getMongoDbName());
      if (!mongoIndexesReady) {
        await Promise.all([
          mongoDb.collection('users').createIndex({ email: 1 }, { unique: true }),
          mongoDb.collection('users').createIndex({ id: 1 }, { unique: true }),
          mongoDb.collection('vaults').createIndex({ userId: 1 }, { unique: true }),
          mongoDb.collection('lockouts').createIndex({ email: 1 }, { unique: true }),
          mongoDb.collection('audit').createIndex({ timestamp: -1 })
        ]).catch(() => {});
        mongoIndexesReady = true;
      }
      return mongoDb;
    })().catch((err) => {
      mongoConnectPromise = null;
      const msg = String(err?.message || err || '');
      if (/tlsv1 alert internal error|SSL alert number 80|ReplicaSetNoPrimary|Server selection timed out/i.test(msg)) {
        throw new Error('MongoDB Atlas TLS connection failed (SSL alert 80). Verify Atlas Network Access allows 0.0.0.0/0, your cluster is unpaused, and MONGODB_URI has URL-encoded credentials.');
      }
      throw err;
    });
  }
  return mongoConnectPromise;
}

export async function closeMongoConnection() {
  if (mongoClient) {
    try { await mongoClient.close(); } catch (_) {}
  }
  mongoClient = null;
  mongoDb = null;
  mongoConnectPromise = null;
  mongoIndexesReady = false;
}

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

async function getNetlifyBlobStore() {
  if (!IS_NETLIFY) return null;
  try {
    const mod = await import('@netlify/blobs');
    return mod.getStore('kosh-pfos-vault');
  } catch (_) {
    return null;
  }
}

async function readJsonKey(key, fallback) {
  const blobStore = await getNetlifyBlobStore();
  if (blobStore) {
    try {
      const val = await blobStore.get(key, { type: 'json' });
      if (val !== null && val !== undefined) return val;
    } catch (_) {}
  }

  try {
    const file = path.join(LOCAL_DATA_DIR, `${key}.json`);
    if (fs.existsSync(file)) {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    }
  } catch (_) {}

  return fallback;
}

async function writeJsonKey(key, data) {
  const blobStore = await getNetlifyBlobStore();
  if (blobStore) {
    try {
      await blobStore.setJSON(key, data);
    } catch (_) {}
  }

  ensureDir(LOCAL_DATA_DIR);
  const file = path.join(LOCAL_DATA_DIR, `${key}.json`);
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}

async function getLocalAuthDb() {
  const db = await readJsonKey('auth_db', null);
  if (db && Array.isArray(db.users)) {
    if (!db.serverSecret) {
      db.serverSecret = crypto.randomBytes(32).toString('hex');
      await writeJsonKey('auth_db', db);
    }
    return db;
  }
  const fresh = {
    users: [],
    audit: [],
    lockouts: {},
    serverSecret: crypto.randomBytes(32).toString('hex')
  };
  await writeJsonKey('auth_db', fresh);
  return fresh;
}

async function saveLocalAuthDb(db) {
  await writeJsonKey('auth_db', db);
}

// ==================== UNIFIED STORE API (MONGODB + FALLBACK) ====================

export async function getServerSecret() {
  if (process.env.KOSH_AUTH_SECRET) return process.env.KOSH_AUTH_SECRET;
  const mdb = await getMongoDb();
  if (mdb) {
    const cfg = await mdb.collection('config').findOne({ _id: 'auth_config' });
    if (cfg && cfg.serverSecret) return cfg.serverSecret;
    const secret = crypto.randomBytes(32).toString('hex');
    await mdb.collection('config').updateOne(
      { _id: 'auth_config' },
      { $setOnInsert: { serverSecret: secret, createdAt: new Date().toISOString() } },
      { upsert: true }
    );
    const saved = await mdb.collection('config').findOne({ _id: 'auth_config' });
    return saved?.serverSecret || secret;
  }
  const localDb = await getLocalAuthDb();
  return localDb.serverSecret;
}

export async function listUsers() {
  const mdb = await getMongoDb();
  if (mdb) {
    return mdb.collection('users').find({}, { projection: { _id: 0 } }).toArray();
  }
  const localDb = await getLocalAuthDb();
  return localDb.users || [];
}

export async function findUserByEmail(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return null;
  const mdb = await getMongoDb();
  if (mdb) {
    return mdb.collection('users').findOne({ email: cleanEmail }, { projection: { _id: 0 } });
  }
  const localDb = await getLocalAuthDb();
  return (localDb.users || []).find((u) => (u.email || '').toLowerCase() === cleanEmail) || null;
}

export async function findUserById(userId) {
  if (!userId) return null;
  const mdb = await getMongoDb();
  if (mdb) {
    return mdb.collection('users').findOne({ id: String(userId) }, { projection: { _id: 0 } });
  }
  const localDb = await getLocalAuthDb();
  return (localDb.users || []).find((u) => u.id === userId) || null;
}

export async function hasAnyAdminUser() {
  const mdb = await getMongoDb();
  if (mdb) {
    const existing = await mdb.collection('users').findOne({ role: 'admin' }, { projection: { id: 1, _id: 0 } });
    return Boolean(existing);
  }
  const localDb = await getLocalAuthDb();
  return (localDb.users || []).some((u) => u.role === 'admin');
}

export async function insertUser(user) {
  const mdb = await getMongoDb();
  if (mdb) {
    const doc = { ...user };
    await mdb.collection('users').insertOne(doc);
    return user;
  }
  const localDb = await getLocalAuthDb();
  localDb.users.push(user);
  await saveLocalAuthDb(localDb);
  return user;
}

export async function updateUserById(userId, fields) {
  const mdb = await getMongoDb();
  if (mdb) {
    await mdb.collection('users').updateOne(
      { id: String(userId) },
      { $set: { ...fields, updatedAt: new Date().toISOString() } }
    );
    return findUserById(userId);
  }
  const localDb = await getLocalAuthDb();
  const idx = localDb.users.findIndex((u) => u.id === userId);
  if (idx === -1) return null;
  localDb.users[idx] = { ...localDb.users[idx], ...fields, updatedAt: new Date().toISOString() };
  await saveLocalAuthDb(localDb);
  return localDb.users[idx];
}

export async function deleteUserById(userId) {
  const mdb = await getMongoDb();
  if (mdb) {
    await mdb.collection('users').deleteOne({ id: String(userId) });
    return;
  }
  const localDb = await getLocalAuthDb();
  localDb.users = localDb.users.filter((u) => u.id !== userId);
  await saveLocalAuthDb(localDb);
}

export async function addAuditEntry(action, actor) {
  const entry = {
    id: crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(8).toString('hex'),
    action,
    actor: actor || 'system',
    timestamp: new Date().toISOString()
  };
  const mdb = await getMongoDb();
  if (mdb) {
    await mdb.collection('audit').insertOne({ ...entry });
    return entry;
  }
  const localDb = await getLocalAuthDb();
  localDb.audit = localDb.audit || [];
  localDb.audit.unshift(entry);
  if (localDb.audit.length > 300) localDb.audit = localDb.audit.slice(0, 300);
  await saveLocalAuthDb(localDb);
  return entry;
}

export async function listAuditEntries(limit = 200) {
  const mdb = await getMongoDb();
  if (mdb) {
    return mdb.collection('audit')
      .find({}, { projection: { _id: 0 } })
      .sort({ timestamp: -1 })
      .limit(limit)
      .toArray();
  }
  const localDb = await getLocalAuthDb();
  return (localDb.audit || []).slice(0, limit);
}

export async function getLockout(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const mdb = await getMongoDb();
  if (mdb) {
    return mdb.collection('lockouts').findOne({ email: cleanEmail }, { projection: { _id: 0 } });
  }
  const localDb = await getLocalAuthDb();
  return (localDb.lockouts || {})[cleanEmail] || null;
}

export async function setLockout(email, entry) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const mdb = await getMongoDb();
  if (mdb) {
    await mdb.collection('lockouts').updateOne(
      { email: cleanEmail },
      { $set: { email: cleanEmail, count: entry.count || 0, lockedUntil: entry.lockedUntil || 0 } },
      { upsert: true }
    );
    return;
  }
  const localDb = await getLocalAuthDb();
  localDb.lockouts = localDb.lockouts || {};
  localDb.lockouts[cleanEmail] = entry;
  await saveLocalAuthDb(localDb);
}

export async function clearLockout(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const mdb = await getMongoDb();
  if (mdb) {
    await mdb.collection('lockouts').deleteOne({ email: cleanEmail });
    return;
  }
  const localDb = await getLocalAuthDb();
  if (localDb.lockouts && localDb.lockouts[cleanEmail]) {
    delete localDb.lockouts[cleanEmail];
    await saveLocalAuthDb(localDb);
  }
}

export async function listLockoutsMap() {
  const mdb = await getMongoDb();
  if (mdb) {
    const docs = await mdb.collection('lockouts').find({}, { projection: { _id: 0 } }).toArray();
    const map = {};
    for (const d of docs) {
      if (d?.email) map[d.email.toLowerCase()] = d;
    }
    return map;
  }
  const localDb = await getLocalAuthDb();
  return localDb.lockouts || {};
}

export async function getUserVault(userId) {
  const safeId = String(userId).replace(/[^a-zA-Z0-9_-]/g, '');
  const mdb = await getMongoDb();
  if (mdb) {
    const doc = await mdb.collection('vaults').findOne({ userId: safeId }, { projection: { _id: 0 } });
    return doc?.vault || null;
  }
  return readJsonKey(`vault_${safeId}`, null);
}

export async function saveUserVault(userId, vault) {
  const safeId = String(userId).replace(/[^a-zA-Z0-9_-]/g, '');
  const mdb = await getMongoDb();
  if (mdb) {
    await mdb.collection('vaults').updateOne(
      { userId: safeId },
      { $set: { userId: safeId, vault, updatedAt: new Date().toISOString() } },
      { upsert: true }
    );
    return;
  }
  await writeJsonKey(`vault_${safeId}`, vault);
}

export async function deleteUserVault(userId) {
  const safeId = String(userId).replace(/[^a-zA-Z0-9_-]/g, '');
  const mdb = await getMongoDb();
  if (mdb) {
    await mdb.collection('vaults').deleteOne({ userId: safeId });
    return;
  }
  const blobStore = await getNetlifyBlobStore();
  if (blobStore) {
    try {
      await blobStore.delete(`vault_${safeId}`);
    } catch (_) {}
  }
  const file = path.join(LOCAL_DATA_DIR, `vault_${safeId}.json`);
  if (fs.existsSync(file)) {
    try { fs.unlinkSync(file); } catch (_) {}
  }
}

export function getStorageBackendName() {
  if (isMongoConfigured()) return 'MongoDB Cloud / Vault';
  return IS_NETLIFY ? 'Netlify Vault (Local Fallback)' : 'Local Fallback (Set MONGODB_URI)';
}
