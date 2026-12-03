import React from 'react';

export default function SectionHeader({ title, subtitle = '', action = null }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h3 className="text-sm sm:text-base font-semibold tracking-tight text-[#F1F5F9]">{title}</h3>
        {subtitle ? <p className="text-xs text-[#94A3B8] mt-0.5">{subtitle}</p> : null}
      </div>
      {action ? <div className="flex items-center gap-2 shrink-0">{action}</div> : null}
    </div>
  );
}
