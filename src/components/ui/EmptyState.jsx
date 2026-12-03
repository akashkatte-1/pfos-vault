import React from 'react';
import { Plus } from 'lucide-react';
import { PrimaryButton } from './Buttons.jsx';

export default function EmptyState({ icon: Icon, title, description, ctaLabel = '', onCta }) {
  return (
    <div className="kosh-card p-8 sm:p-10 text-center flex flex-col items-center justify-center gap-3">
      {Icon ? (
        <div className="w-12 h-12 rounded-2xl bg-slate-800/80 border border-slate-700/60 text-[#94A3B8] flex items-center justify-center">
          <Icon className="w-5 h-5" />
        </div>
      ) : null}
      <div className="space-y-1 max-w-xs">
        <p className="text-sm font-semibold text-[#F1F5F9]">{title}</p>
        <p className="text-xs text-[#94A3B8]">{description}</p>
      </div>
      {ctaLabel && onCta ? (
        <PrimaryButton icon={Plus} onClick={onCta} className="mt-1">
          {ctaLabel}
        </PrimaryButton>
      ) : null}
    </div>
  );
}
