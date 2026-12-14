let memoryToken = '';

export function setToken(token) {
  memoryToken = token || '';
}

async function request(path, { method = 'GET', body, timeoutMs = 15000 } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (memoryToken) headers.Authorization = `Bearer ${memoryToken}`;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller && timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const res = await fetch(path, {
      method,
      headers,
      cache: 'no-store',
      credentials: 'include',
      signal: controller?.signal,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });

    const data = await res.json().catch(() => ({ ok: false, error: 'Invalid server response.' }));
    if (!res.ok || data.ok === false) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return data;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export const api = {
  getSession: ({ withVault = true } = {}) => request(withVault ? '/api/auth/session?withVault=1' : '/api/auth/session', { timeoutMs: 8000 }),
  login: async (payload) => {
    const data = await request('/api/auth/login', { method: 'POST', body: payload });
    if (data.token) setToken(data.token);
    return data;
  },
  register: async (payload) => {
    const data = await request('/api/auth/register', { method: 'POST', body: payload });
    if (data.token) setToken(data.token);
    return data;
  },
  logout: async () => {
    try {
      await request('/api/auth/logout', { method: 'POST' });
    } finally {
      setToken('');
    }
  },
  forgotLookup: (email) => request('/api/auth/forgot/lookup', { method: 'POST', body: { email } }),
  forgotReset: (payload) => request('/api/auth/forgot/reset', { method: 'POST', body: payload }),
  updateProfile: (payload) => request('/api/auth/profile', { method: 'PUT', body: payload }),
  changePassword: (payload) => request('/api/auth/change-password', { method: 'POST', body: payload }),
  updateRecoverySettings: (payload) => request('/api/auth/recovery-settings', { method: 'POST', body: payload }),
  deleteAccount: async () => {
    const data = await request('/api/auth/account', { method: 'DELETE' });
    setToken('');
    return data;
  },

  getVault: () => request('/api/vault'),
  saveVault: (vault) => request('/api/vault', { method: 'PUT', body: { vault } }),
  syncVault: ({ vault, deletedIds = [] }) => request('/api/vault/sync', { method: 'POST', body: { vault, deletedIds } }),
  syncInterest: () => request('/api/vault/sync-interest', { method: 'POST' }),
  runRecurring: () => request('/api/vault/run-recurring', { method: 'POST' }),
  resetVault: (mode) => request('/api/vault/reset', { method: 'POST', body: { mode } }),
  exportVault: () => request('/api/vault/export'),
  importVault: (vault) => request('/api/vault/import', { method: 'POST', body: { vault } }),

  adminOverview: () => request('/api/admin/overview'),
  adminToggleStatus: (id) => request(`/api/admin/users/${encodeURIComponent(id)}/status`, { method: 'POST' }),
  adminToggleRole: (id) => request(`/api/admin/users/${encodeURIComponent(id)}/role`, { method: 'POST' }),
  adminUnlockUser: (id) => request(`/api/admin/users/${encodeURIComponent(id)}/unlock`, { method: 'POST' }),
  adminDeleteUser: (id) => request(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' })
};
