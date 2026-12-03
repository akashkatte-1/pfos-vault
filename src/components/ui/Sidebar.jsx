import React from 'react';
import { Home, Wallet, ArrowLeftRight, CalendarRange, BarChart2, Bell, Settings, Shield, Plus, LogOut } from 'lucide-react';
import KoshLogo from './KoshLogo.jsx';
import SelectField from './SelectField.jsx';

const NAV_ITEMS = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'accounts', label: 'Accounts', icon: Wallet },
  { id: 'timeline', label: 'Activity', icon: ArrowLeftRight },
  { id: 'planning', label: 'Planning', icon: CalendarRange },
  { id: 'analytics', label: 'Analytics', icon: BarChart2 },
  { id: 'assistant', label: 'Reminders', icon: Bell },
  { id: 'settings', label: 'Settings', icon: Settings }
];

export default function Sidebar({ session, profile, onSwitchProfile, activeTab, onSelectTab, alertCount, onAddTx, onLogout, onOpenAdmin }) {
  const isAdmin = session?.permissions?.includes('admin:access');
  return (
    <aside className="hidden md:flex md:flex-col md:w-64 bg-surface/95 backdrop-blur-xl border-r border-slate-800/70 shrink-0 h-screen sticky top-0 p-4 justify-between">
      <div>
        <div className="px-2 py-2 mb-5">
          <KoshLogo variant="full" className="h-8 w-auto" />
          <p className="text-[11px] text-[#94A3B8] truncate mt-1.5">{session ? `${session.name} (${session.role})` : 'Track. Plan. Grow.'}</p>
        </div>

        <div className="mb-4 px-1">
          <label className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold block mb-1.5 px-1">Profile</label>
          <SelectField
            value={profile}
            onChange={onSwitchProfile}
            size="sm"
            surface="card"
            ariaLabel="Switch Profile"
            options={[
              { value: 'ALL', label: 'All Profiles' },
              { value: 'PERSONAL', label: 'Personal' },
              { value: 'FAMILY', label: 'Family' },
              { value: 'BUSINESS', label: 'Business' }
            ]}
          />
        </div>

        <nav className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const active = item.id === activeTab;
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-medium transition ${
                  active
                    ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 shadow-sm shadow-emerald-500/10'
                    : 'text-[#94A3B8] hover:bg-card hover:text-[#F1F5F9] border border-transparent'
                }`}
              >
                <span className="flex items-center gap-3"><Icon className="w-4 h-4" /> {item.label}</span>
                {item.id === 'assistant' && alertCount > 0 ? (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-rose-500 text-white">{alertCount}</span>
                ) : null}
              </button>
            );
          })}
          {isAdmin ? (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-medium text-amber-300 hover:bg-card border border-transparent transition"
            >
              <Shield className="w-4 h-4" /> Admin Console
            </button>
          ) : null}
        </nav>
      </div>

      <div className="pt-4 border-t border-slate-800/70 space-y-2">
        <button
          type="button"
          onClick={onAddTx}
          className="w-full flex items-center justify-center gap-2 h-10 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs shadow-lg shadow-emerald-500/20 transition active:scale-[0.98]"
        >
          <Plus className="w-4 h-4" /> Add Transaction
        </button>
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center justify-center gap-2 h-9 px-3 rounded-xl bg-card hover:bg-slate-800 border border-slate-700/60 text-slate-300 hover:text-slate-100 font-medium text-xs transition"
        >
          <LogOut className="w-3.5 h-3.5" /> Log Out
        </button>
      </div>
    </aside>
  );
}
