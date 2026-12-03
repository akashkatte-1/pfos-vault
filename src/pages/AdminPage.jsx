import React, { useState, useEffect, useCallback } from 'react';
import { RefreshCw, Download, ArrowLeft, LogOut, X } from 'lucide-react';
import { api } from '../api/client.js';
import { useApp } from '../context/AppContext.jsx';
import { PrimaryButton, SecondaryButton } from '../components/ui/Buttons.jsx';
import KoshLogo from '../components/ui/KoshLogo.jsx';

export default function AdminPage() {
  const { session, setRoute, logout, showToast } = useApp();
  const [users, setUsers] = useState([]);
  const [audit, setAudit] = useState([]);
  const [backend, setBackend] = useState('Server Vault');
  const [filter, setFilter] = useState('');
  const [detailUser, setDetailUser] = useState(null);

  const loadOverview = useCallback(async () => {
    try {
      const res = await api.adminOverview();
      setUsers(res.users || []);
      setAudit(res.audit || []);
      if (res.backend) setBackend(res.backend);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }, [showToast]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleAction = async (fn, u) => {
    try {
      await fn();
      await loadOverview();
      if (detailUser && detailUser.id === u.id) {
        const refreshed = (await api.adminOverview()).users.find((x) => x.id === u.id);
        setDetailUser(refreshed || null);
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleExport = () => {
    const payload = { exportedAt: new Date().toISOString(), app: 'Kosh', users, audit };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kosh-admin-snapshot-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const q = filter.trim().toLowerCase();
  const filtered = users.filter((u) =>
    (u.name || '').toLowerCase().includes(q) || (u.email || '').toLowerCase().includes(q) || (u.role || '').toLowerCase().includes(q)
  );

  return (
    <div className="min-h-screen bg-obsidian text-[#F1F5F9] p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      <header className="kosh-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <KoshLogo variant="mark" className="w-9 h-9 shrink-0" />
          <div>
            <h1 className="text-base sm:text-lg font-bold">Kosh Administration</h1>
            <p className="text-xs text-[#94A3B8]">{session?.name} ({session?.email}) · {backend}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <SecondaryButton icon={ArrowLeft} onClick={() => setRoute('app')}>Back to Kosh</SecondaryButton>
          <SecondaryButton icon={RefreshCw} onClick={loadOverview}>Refresh</SecondaryButton>
          <PrimaryButton icon={Download} onClick={handleExport}>Export Report</PrimaryButton>
          <SecondaryButton icon={LogOut} onClick={logout}>Sign Out</SecondaryButton>
        </div>
      </header>

      <section className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          ['Total Accounts', users.length, 'text-[#F1F5F9]'],
          ['Active', users.filter((u) => u.status === 'active').length, 'text-emerald-400'],
          ['Suspended', users.filter((u) => u.status === 'suspended').length, 'text-rose-400'],
          ['Locked Out', users.filter((u) => u.isLocked).length, 'text-amber-400'],
          ['Admins', users.filter((u) => u.role === 'admin').length, 'text-teal-300']
        ].map(([label, val, cls]) => (
          <div key={label} className="kosh-card p-4">
            <span className="text-[11px] text-[#94A3B8] block">{label}</span>
            <strong className={`text-xl font-bold tabular-nums ${cls}`}>{val}</strong>
          </div>
        ))}
      </section>

      <section className="kosh-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold">User Directory ({filtered.length})</h2>
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Search by name, email, or role..."
            className="w-full sm:w-72 bg-obsidian border border-slate-700/70 rounded-xl px-3.5 py-2 text-xs text-[#F1F5F9]"
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[#94A3B8]">
                <th className="py-2.5 pr-3">Name</th>
                <th className="py-2.5 pr-3">Email</th>
                <th className="py-2.5 pr-3">Role</th>
                <th className="py-2.5 pr-3">Status</th>
                <th className="py-2.5 pr-3">Joined</th>
                <th className="py-2.5">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filtered.map((u) => {
                const isSelf = u.id === session?.userId;
                return (
                  <tr key={u.id}>
                    <td className="py-3 pr-3 font-semibold">{u.name}</td>
                    <td className="py-3 pr-3 text-[#94A3B8]">{u.email}</td>
                    <td className="py-3 pr-3">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${u.role === 'admin' ? 'bg-amber-500/15 text-amber-300' : 'bg-slate-800 text-slate-300'}`}>{u.role}</span>
                    </td>
                    <td className="py-3 pr-3">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${u.status === 'active' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'}`}>{u.status}</span>
                      {u.isLocked ? <span className="ml-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-300">Locked</span> : null}
                    </td>
                    <td className="py-3 pr-3 text-[#94A3B8]">{u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '—'}</td>
                    <td className="py-3">
                      <div className="flex flex-wrap gap-1.5">
                        <button type="button" onClick={() => setDetailUser(u)} className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-200 text-[11px] font-medium">Details</button>
                        {u.isLocked ? (
                          <button type="button" onClick={() => handleAction(() => api.adminUnlockUser(u.id), u)} className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-300 text-[11px] font-semibold">Unlock</button>
                        ) : null}
                        {!isSelf ? (
                          <>
                            <button type="button" onClick={() => handleAction(() => api.adminToggleRole(u.id), u)} className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-200 text-[11px]">{u.role === 'admin' ? 'Make User' : 'Make Admin'}</button>
                            <button type="button" onClick={() => handleAction(() => api.adminToggleStatus(u.id), u)} className="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-300 text-[11px]">{u.status === 'active' ? 'Suspend' : 'Activate'}</button>
                            <button type="button" onClick={() => handleAction(() => api.adminDeleteUser(u.id), u)} className="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-300 text-[11px]">Delete</button>
                          </>
                        ) : <span className="text-[11px] text-[#94A3B8] self-center">Current Session</span>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="kosh-card p-4 sm:p-5 space-y-3">
        <h2 className="text-sm font-semibold">Recent Security Activity</h2>
        <ul className="space-y-2 max-h-72 overflow-y-auto text-xs text-[#94A3B8]">
          {audit.length ? audit.map((e) => (
            <li key={e.id} className="p-2.5 rounded-xl bg-obsidian/70 border border-slate-800/80">
              <strong className="text-slate-200">{new Date(e.timestamp).toLocaleString()}</strong> [{e.actor}] — {e.action}
            </li>
          )) : <li>No recorded activity yet.</li>}
        </ul>
      </section>

      {detailUser ? (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" onClick={(e) => { if (e.target === e.currentTarget) setDetailUser(null); }}>
          <div className="w-full max-w-lg bg-card border border-slate-700/60 rounded-2xl p-5 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-sm font-bold">{detailUser.name}</h3>
                <p className="text-xs text-[#94A3B8]">{detailUser.email} · {detailUser.role}</p>
              </div>
              <button type="button" onClick={() => setDetailUser(null)} className="p-1 text-[#94A3B8]"><X className="w-4 h-4" /></button>
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-obsidian border border-slate-800"><span className="text-[#94A3B8] block text-[10px]">Mobile No</span><strong>{detailUser.mobileNo || '—'}</strong></div>
              <div className="p-3 rounded-xl bg-obsidian border border-slate-800"><span className="text-[#94A3B8] block text-[10px]">Date of Birth</span><strong>{detailUser.dob || '—'}</strong></div>
              <div className="p-3 rounded-xl bg-obsidian border border-slate-800"><span className="text-[#94A3B8] block text-[10px]">Status</span><strong>{detailUser.status}</strong></div>
              <div className="p-3 rounded-xl bg-obsidian border border-slate-800"><span className="text-[#94A3B8] block text-[10px]">Last Login</span><strong>{detailUser.lastLoginAt ? new Date(detailUser.lastLoginAt).toLocaleString() : '—'}</strong></div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
