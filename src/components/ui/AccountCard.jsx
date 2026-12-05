import React from 'react';
import { Landmark, Banknote, Smartphone, CreditCard, IdCard, ChevronRight } from 'lucide-react';
import { formatINR } from '../../utils/format.js';

export default function AccountCard({ acc, onDetails, onPayBill }) {
  if (acc.type === 'CREDIT_CARD') {
    const limit = Number(acc.creditLimit) || 1;
    const out = Number(acc.balance) || 0;
    const rawUtil = (out / limit) * 100;
    const utilText = out <= 0 ? '0%' : rawUtil < 1 ? '<1%' : `${Math.min(100, Math.round(rawUtil))}%`;
    const utilColor = rawUtil >= 75 ? 'text-rose-400' : rawUtil >= 40 ? 'text-amber-300' : 'text-green-400';

    return (
      <div
        role="button"
        tabIndex={0}
        onClick={() => onDetails(acc.id)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onDetails(acc.id); } }}
        className="kosh-card p-4 flex items-center justify-between gap-3 hover:border-teal-500/40 transition cursor-pointer min-h-[72px]"
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <span className="w-10 h-10 rounded-xl bg-rose-500/15 text-rose-400 flex items-center justify-center shrink-0">
            <CreditCard className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#F1F5F9] leading-snug">{acc.name}</p>
            <p className="text-xs text-slate-300 mt-0.5">
              {[acc.bankName, acc.masked ? `•••• ${acc.masked}` : ''].filter(Boolean).join(' · ')}{acc.bankName || acc.masked ? ' · ' : ''}
              <span className={utilColor}>{utilText} used</span>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="text-right tabular-nums">
            <p className="text-sm font-bold text-rose-400">{formatINR(out)}</p>
            {out > 0 && onPayBill ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onPayBill(acc.id);
                }}
                className="text-xs font-semibold text-teal-400 hover:text-teal-300 mt-0.5"
              >
                Pay Bill
              </button>
            ) : null}
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </div>
      </div>
    );
  }

  const Icon = acc.type === 'BANK' ? Landmark : acc.type === 'CASH' ? Banknote : acc.type === 'WALLET' ? Smartphone : IdCard;
  const tone = acc.type === 'BANK' ? 'bg-teal-500/15 text-teal-300' : acc.type === 'CASH' ? 'bg-amber-500/15 text-amber-300' : acc.type === 'WALLET' ? 'bg-teal-500/15 text-teal-300' : 'bg-slate-700/60 text-slate-300';

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onDetails(acc.id)}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onDetails(acc.id); } }}
      className="kosh-card p-4 flex items-center justify-between gap-3 hover:border-teal-500/40 transition cursor-pointer min-h-[72px]"
    >
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <span className={`w-10 h-10 rounded-xl ${tone} flex items-center justify-center shrink-0`}>
          <Icon className="w-4 h-4" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[#F1F5F9] leading-snug">{acc.name}</p>
          {acc.bankName || acc.masked ? (
            <p className="text-xs text-slate-300 mt-0.5">
              {[acc.bankName, acc.masked ? `•••• ${acc.masked}` : ''].filter(Boolean).join(' · ')}
            </p>
          ) : null}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {acc.type !== 'DEBIT_CARD' ? (
          <p className="text-sm font-bold text-green-400 tabular-nums">{formatINR(acc.balance)}</p>
        ) : null}
        <ChevronRight className="w-4 h-4 text-slate-400" />
      </div>
    </div>
  );
}
