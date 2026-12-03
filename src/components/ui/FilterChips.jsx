import React from 'react';

export default function FilterChips({ items, activeId, onSelect, scrollable = false, compact = false }) {
  const wrapCls = scrollable
    ? 'flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5'
    : 'flex flex-wrap items-center gap-2';
  const padCls = compact ? 'h-8 px-3.5 text-xs' : 'h-9 px-4 text-xs';
  return (
    <div className={wrapCls}>
      {items.map((item) => {
        const active = item.id === activeId;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelect(item.id)}
            className={`${padCls} inline-flex items-center justify-center rounded-xl font-medium shrink-0 border transition whitespace-nowrap ${
              active
                ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300 font-semibold shadow-sm shadow-emerald-500/10'
                : 'bg-card/90 border-slate-700/60 text-[#94A3B8] hover:text-[#F1F5F9] hover:border-slate-600 hover:bg-slate-800/70'
            }`}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
