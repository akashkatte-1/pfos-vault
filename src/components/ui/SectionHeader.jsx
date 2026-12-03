import React from 'react';

export default function SectionHeader({ title, subtitle = '', action = null }) {
  return (
    <div className="flex items-start justify-between gap-2.5">
      <div className="min-w-0 flex-1">
        <h3 className="text-sm sm:text-base font-semibold tracking-tight text-[#F1F5F9] truncate">{title}</h3>
        {subtitle ? <p className="text-[11px] text-[#94A3B8] mt-0.5 line-clamp-1">{subtitle}</p> : null}
      </div>
      {action ? <div className="flex items-center gap-2 shrink-0">{action}</div> : null}
    </div>
  );
}
