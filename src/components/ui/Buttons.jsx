import React from 'react';

export function PrimaryButton({ children, onClick, icon: Icon, type = 'button', disabled = false, className = '' }) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex items-center justify-center gap-1.5 min-h-[40px] h-10 px-4 rounded-xl bg-teal-400 hover:bg-teal-300 disabled:opacity-60 text-slate-950 font-semibold text-xs shadow-sm shadow-teal-500/20 transition active:scale-[0.98] ${className}`}
    >
      {Icon ? <Icon className="w-3.5 h-3.5 shrink-0" /> : null}
      <span>{children}</span>
    </button>
  );
}

export function SecondaryButton({ children, onClick, icon: Icon, type = 'button', disabled = false, className = '' }) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex items-center justify-center gap-1.5 min-h-[40px] h-10 px-3.5 rounded-xl bg-slate-800/80 hover:bg-slate-700/80 border border-slate-700/60 disabled:opacity-60 text-slate-200 font-medium text-xs transition active:scale-[0.98] ${className}`}
    >
      {Icon ? <Icon className="w-3.5 h-3.5 shrink-0" /> : null}
      <span>{children}</span>
    </button>
  );
}
