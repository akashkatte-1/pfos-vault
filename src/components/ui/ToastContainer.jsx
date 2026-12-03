import React from 'react';

const COLORS = {
  success: 'bg-emerald-950/95 border-emerald-500/40 text-emerald-200',
  warning: 'bg-amber-950/95 border-amber-500/40 text-amber-200',
  error: 'bg-rose-950/95 border-rose-500/40 text-rose-200',
  info: 'bg-slate-900/95 border-slate-700 text-slate-200'
};

export default function ToastContainer({ toasts }) {
  return (
    <div className="fixed top-16 right-4 z-[90] flex flex-col gap-2 pointer-events-none max-w-xs w-full">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto px-4 py-3 rounded-xl border shadow-xl text-xs font-medium animate-fade-up ${COLORS[t.type] || COLORS.info}`}
        >
          {t.message}
        </div>
      ))}
    </div>
  );
}
