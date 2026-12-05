import React from 'react';

export default function Modal({ isOpen, onClose, children }) {
  if (!isOpen) return null;
  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="w-full sm:max-w-lg max-h-[90vh] max-h-[90dvh] overflow-y-auto bg-card border border-slate-700/60 rounded-t-2xl sm:rounded-2xl shadow-2xl p-4 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] animate-fade-up">
        {children}
      </div>
    </div>
  );
}
