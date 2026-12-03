import React from 'react';

export default function ChartCard({ title, subtitle = '', right = null, children, className = '' }) {
  return (
    <section className={`kosh-card p-4 sm:p-5 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div>
          <h3 className="text-sm font-semibold text-[#F1F5F9]">{title}</h3>
          {subtitle ? <p className="text-[11px] text-[#94A3B8] mt-0.5">{subtitle}</p> : null}
        </div>
        {right ? <div className="shrink-0">{right}</div> : null}
      </div>
      {children}
    </section>
  );
}
