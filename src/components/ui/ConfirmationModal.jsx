import React from 'react';
import { X } from 'lucide-react';

export default function ConfirmationModal({ title, message, confirmLabel = 'Confirm', tone = 'danger', onConfirm, onClose }) {
  const btnCls = tone === 'danger'
    ? 'bg-rose-500 hover:bg-rose-400 text-white'
    : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950';

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-sm font-semibold text-[#F1F5F9]">{title}</h3>
        <button type="button" onClick={onClose} className="p-1 text-[#94A3B8] hover:text-[#F1F5F9]">
          <X className="w-4 h-4" />
        </button>
      </div>
      <p className="text-xs text-[#94A3B8] leading-relaxed mb-5">{message}</p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onClose}
          className="flex-1 h-10 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className={`flex-1 h-10 rounded-xl ${btnCls} text-xs font-semibold transition`}
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  );
}
