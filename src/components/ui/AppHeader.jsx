import React from 'react';
import { Search, Bell, Settings, WifiOff, RefreshCw, CheckCircle2 } from 'lucide-react';
import KoshLogo from './KoshLogo.jsx';
import SelectField from './SelectField.jsx';

const TAB_TITLES = {
  home: 'Overview',
  accounts: 'Accounts & Cards',
  timeline: 'Transactions',
  planning: 'Planning',
  assistant: 'Reminders',
  analytics: 'Analytics',
  settings: 'Settings'
};

export default function AppHeader({ activeTab, profile, onSwitchProfile, alertCount, syncState, onSyncNow, onOpenSearch, onGoTab }) {
  const title = TAB_TITLES[activeTab] || 'Kosh';
  const status = syncState?.status || 'synced';
  const pendingCount = syncState?.pendingCount || 0;

  return (
    <header className="sticky top-0 z-30 bg-obsidian/90 backdrop-blur-xl border-b border-slate-800/70 px-4 sm:px-5 h-14 flex items-center justify-between gap-2">
      <div className="flex items-center gap-2.5 min-w-0">
        <button type="button" onClick={() => onGoTab('home')} className="md:hidden flex items-center gap-2 shrink-0 text-left focus:outline-none">
          <KoshLogo variant="mark" className="w-7 h-7 shrink-0" />
        </button>
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-semibold tracking-tight truncate text-[#F1F5F9]">{title}</h2>
          {activeTab === 'home' ? (
            <p className="text-[10px] text-emerald-400/90 truncate">Track. Plan. Grow.</p>
          ) : null}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => onSyncNow && onSyncNow()}
          title={status === 'offline' ? `Offline (${pendingCount} pending)` : status === 'pending' ? `${pendingCount} change(s) pending MongoDB sync` : 'Synced with MongoDB'}
          className={`hidden sm:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xl border text-[11px] font-medium transition ${
            status === 'offline'
              ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
              : status === 'pending'
                ? 'bg-sky-500/15 border-sky-500/35 text-sky-300'
                : status === 'syncing'
                  ? 'bg-card border-slate-700/60 text-emerald-300'
                  : 'bg-card border-slate-700/60 text-emerald-400/90 hover:border-emerald-500/35'
          }`}
        >
          {status === 'offline' ? (
            <WifiOff className="w-3 h-3" />
          ) : status === 'syncing' ? (
            <RefreshCw className="w-3 h-3 animate-spin" />
          ) : status === 'pending' ? (
            <RefreshCw className="w-3 h-3" />
          ) : (
            <CheckCircle2 className="w-3 h-3" />
          )}
          <span>
            {status === 'offline'
              ? (pendingCount > 0 ? `Offline (${pendingCount})` : 'Offline')
              : status === 'syncing'
                ? 'Syncing...'
                : status === 'pending'
                  ? `Sync (${pendingCount})`
                  : 'Synced'}
          </span>
        </button>

        <SelectField
          value={profile}
          onChange={onSwitchProfile}
          size="sm"
          surface="card"
          align="right"
          ariaLabel="Select Profile"
          className="md:hidden w-[116px]"
          options={[
            { value: 'ALL', label: 'All profiles' },
            { value: 'PERSONAL', label: 'Personal' },
            { value: 'FAMILY', label: 'Family' },
            { value: 'BUSINESS', label: 'Business' }
          ]}
        />

        <button
          type="button"
          onClick={onOpenSearch}
          aria-label="Search"
          title="Search (Ctrl+K)"
          className="w-9 h-9 rounded-xl bg-card hover:bg-slate-800 border border-slate-700/60 text-slate-300 flex items-center justify-center transition active:scale-95"
        >
          <Search className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onGoTab('assistant')}
          aria-label="Notifications"
          title="Reminders"
          className="relative w-9 h-9 rounded-xl bg-card hover:bg-slate-800 border border-slate-700/60 text-slate-300 flex items-center justify-center transition active:scale-95"
        >
          <Bell className="w-4 h-4" />
          {alertCount > 0 ? (
            <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
              {alertCount}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          onClick={() => onGoTab('settings')}
          aria-label="Settings"
          title="Settings"
          className="w-9 h-9 rounded-xl bg-card hover:bg-slate-800 border border-slate-700/60 text-slate-300 flex items-center justify-center transition active:scale-95"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
}
