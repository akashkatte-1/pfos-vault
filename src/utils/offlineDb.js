const DB_NAME = 'kosh_local_cache_v1';
const STORE_NAME = 'kv';

const OFFLINE_SESSION_KEY = 'kosh_offline_session';
const vaultKey = (uid) => `kosh_offline_vault_${uid}`;
const syncMetaKey = (uid) => `kosh_sync_meta_${uid}`;

let dbPromise = null;

function openIdb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
  }
  return dbPromise;
}

function lsGet(key) {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

async function idbGet(key) {
  const db = await openIdb();
  if (db) {
    const val = await new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
    if (val !== null) return val;
  }
  return lsGet(key);
}

async function idbSet(key, val) {
  // Mirror synchronously to localStorage first so instant-boot cache is always up to date
  try {
    if (typeof localStorage !== 'undefined') {
      if (val === null || val === undefined) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(val));
    }
  } catch (_) {}
  const db = await openIdb();
  if (db) {
    await new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        if (val === null || val === undefined) store.delete(key);
        else store.put(val, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch (_) {
        resolve();
      }
    });
  }
}

export const offlineDb = {
  getSessionSync: () => lsGet(OFFLINE_SESSION_KEY),
  getVaultSync: (uid) => (uid ? lsGet(vaultKey(uid)) : null),
  getSyncMetaSync: (uid) => {
    const meta = uid ? lsGet(syncMetaKey(uid)) : null;
    return meta && typeof meta === 'object'
      ? { pendingCount: Number(meta.pendingCount || 0), deletedIds: Array.isArray(meta.deletedIds) ? meta.deletedIds : [] }
      : { pendingCount: 0, deletedIds: [] };
  },
  getSession: () => idbGet(OFFLINE_SESSION_KEY),
  setSession: (session) => idbSet(OFFLINE_SESSION_KEY, session),
  getVault: (uid) => (uid ? idbGet(vaultKey(uid)) : Promise.resolve(null)),
  setVault: (uid, vault) => (uid ? idbSet(vaultKey(uid), vault) : Promise.resolve()),
  getSyncMeta: async (uid) => {
    if (!uid) return { pendingCount: 0, deletedIds: [] };
    const meta = await idbGet(syncMetaKey(uid));
    return meta && typeof meta === 'object'
      ? { pendingCount: Number(meta.pendingCount || 0), deletedIds: Array.isArray(meta.deletedIds) ? meta.deletedIds : [] }
      : { pendingCount: 0, deletedIds: [] };
  },
  setSyncMeta: (uid, meta) => (uid ? idbSet(syncMetaKey(uid), meta) : Promise.resolve()),
  clearUser: async (uid) => {
    await idbSet(OFFLINE_SESSION_KEY, null);
    if (uid) {
      await idbSet(vaultKey(uid), null);
      await idbSet(syncMetaKey(uid), null);
      try { localStorage.removeItem(`kosh_pending_sync_${uid}`); } catch (_) {}
    }
  }
};
