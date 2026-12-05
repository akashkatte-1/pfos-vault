import React from 'react';

const COLORS = {
  success: 'bg-emerald-950/95 border-emerald-500/40 text-emerald-100',
  warning: 'bg-amber-950/95 border-amber-500/40 text-amber-100',
  error: 'bg-rose-950/95 border-rose-500/40 text-rose-100',
  info: 'bg-slate-900/95 border-slate-700 text-slate-100'
};

export default function ToastContainer({ toasts, onDismissToast }) {
  return (
    <div className="fixed bottom-20 md:bottom-6 right-4 z-[95] flex flex-col gap-2 pointer-events-none max-w-xs w-[calc(100vw-2rem)] sm:w-full">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto px-4 py-3 rounded-xl border shadow-2xl text-xs font-medium flex items-center justify-between gap-3 animate-fade-up ${COLORS[t.type] || COLORS.info}`}
        >
          <span className="leading-snug">{t.message}</span>
          {t.actionLabel && t.onAction ? (
            <button
              type="button"
              onClick={() => {
                t.onAction();
                if (onDismissToast) onDismissToast(t.id);
              }}
              className="px-2.5 py-1.5 rounded-lg bg-teal-400/20 hover:bg-teal-400/30 border border-teal-400/40 text-teal-200 font-bold text-xs shrink-0 transition"
            >
              {t.actionLabel}
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}
