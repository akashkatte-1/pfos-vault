import React from 'react';
import { Home, Wallet, ArrowLeftRight, CalendarRange, BarChart2 } from 'lucide-react';

const MOBILE_ITEMS = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'accounts', label: 'Accounts', icon: Wallet },
  { id: 'timeline', label: 'Activity', icon: ArrowLeftRight },
  { id: 'planning', label: 'Plan', icon: CalendarRange },
  { id: 'analytics', label: 'Analytics', icon: BarChart2 }
];

export default function BottomNavigation({ activeTab, onSelectTab }) {
  return (
    <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-surface/95 backdrop-blur-xl border-t border-slate-800/80 px-2 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] flex items-center justify-around">
      {MOBILE_ITEMS.map((item) => {
        const active = item.id === activeTab;
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelectTab(item.id)}
            className={`flex flex-col items-center gap-0.5 px-3 py-1.5 rounded-xl text-[10px] font-medium transition ${
              active ? 'text-emerald-400 bg-emerald-500/12 shadow-[inset_0_-2px_0_0_#00D6A0]' : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            <Icon className="w-5 h-5" />
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
