import React from 'react';

export default function ProgressCard({
  title,
  subtitle = '',
  pct = 0,
  barColor = 'bg-emerald-500',
  rightTop = null,
  badge = null,
  ring = null,
  actions = null
}) {
  const clamped = Math.min(100, Math.max(0, Math.round(pct)));
  return (
    <div className="p-3.5 rounded-2xl bg-obsidian/70 border border-slate-800/90 space-y-2.5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-xs font-semibold text-[#F1F5F9] truncate">{title}</p>
            {badge}
          </div>
          {subtitle ? <p className="text-[11px] text-[#94A3B8] mt-0.5 tabular-nums">{subtitle}</p> : null}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {rightTop ? <div className="text-right tabular-nums">{rightTop}</div> : null}
          {ring}
          {actions ? <div className="flex items-center gap-1 pl-1 border-l border-slate-800/80">{actions}</div> : null}
        </div>
      </div>
      <div className="w-full h-1.5 bg-slate-800/90 rounded-full overflow-hidden">
        <div className={`h-full ${barColor} rounded-full transition-all duration-500 ease-out`} style={{ width: `${clamped}%` }} />
      </div>
    </div>
  );
}
