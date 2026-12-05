import React from 'react';

export default function SummaryCard({ label, value, delta = null, icon: Icon, iconTone = 'bg-emerald-500/15 text-emerald-400', onClick, rightExtra = null, className = '' }) {
  return (
    <div
      onClick={onClick}
      className={`kosh-card p-3.5 sm:p-4 flex flex-col justify-between gap-2 min-w-0 transition ${onClick ? 'cursor-pointer hover:border-teal-500/40' : ''} ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-[#94A3B8]">{label}</span>
        {Icon ? (
          <span className={`w-8 h-8 rounded-xl ${iconTone} flex items-center justify-center shrink-0`}>
            <Icon className="w-4 h-4" />
          </span>
        ) : null}
      </div>
      <div>
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">{value}</div>
          {rightExtra}
        </div>
        {delta ? <div className="mt-1">{delta}</div> : null}
      </div>
    </div>
  );
}
