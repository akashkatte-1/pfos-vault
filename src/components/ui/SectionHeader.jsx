import React from 'react';

export default function SectionHeader({ title, subtitle = '', action = null }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2.5">
      <div className="min-w-[140px] flex-1">
        <h3 className="text-sm sm:text-base font-semibold tracking-tight text-[#F1F5F9] leading-snug">{title}</h3>
        {subtitle ? <p className="text-xs text-slate-400 mt-0.5 leading-snug line-clamp-2 sm:line-clamp-1">{subtitle}</p> : null}
      </div>
      {action ? <div className="flex items-center gap-2 shrink-0">{action}</div> : null}
    </div>
  );
}
