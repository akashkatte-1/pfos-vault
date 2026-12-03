import React from 'react';
import { Landmark, Banknote, Smartphone, CreditCard, IdCard, Pencil, Trash2 } from 'lucide-react';
import { formatINR } from '../../utils/format.js';
import { estimateCompoundInterest, getInterestPeriodLabel } from '../../utils/finance.js';

export default function AccountCard({ acc, onDetails, onEdit, onDelete, onPayBill }) {
  if (acc.type === 'CREDIT_CARD') {
    const limit = Number(acc.creditLimit) || 1;
    const out = Number(acc.balance) || 0;
    const util = Math.min(100, Math.round((out / limit) * 100));
    let levelColor = 'bg-emerald-500';
    let badgeCls = 'bg-emerald-500/15 text-emerald-400';
    if (util >= 75) {
      levelColor = 'bg-rose-500';
      badgeCls = 'bg-rose-500/15 text-rose-400';
    } else if (util >= 40) {
      levelColor = 'bg-amber-500';
      badgeCls = 'bg-amber-500/15 text-amber-400';
    }
    const remLabel = { DUE: 'Due Date', STATEMENT: 'Stmt Date', BOTH: 'Due & Stmt', NONE: 'Off' }[acc.ccReminderType || 'DUE'];

    return (
      <div className="kosh-card p-4 flex flex-col justify-between gap-3 hover:border-emerald-500/30 transition">
        <div className="flex items-start justify-between cursor-pointer" onClick={() => onDetails(acc.id)}>
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-rose-500/15 text-rose-400 flex items-center justify-center shrink-0">
              <CreditCard className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#F1F5F9] truncate">{acc.name}</p>
              <p className="text-[11px] text-[#94A3B8] truncate">{acc.bankName} · •••• {acc.masked || '0000'}</p>
            </div>
          </div>
          <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${badgeCls}`}>{util}% used</span>
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1.5 tabular-nums">
            <span className="text-[#94A3B8]">Outstanding</span>
            <span className="font-semibold text-rose-400">
              {formatINR(out)} <span className="text-slate-500 font-normal">/ {formatINR(limit)}</span>
            </span>
          </div>
          <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
            <div className={`h-full ${levelColor} rounded-full transition-all duration-500`} style={{ width: `${util}%` }} />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800/80 text-[11px]">
          <div><span className="text-[#94A3B8] block">Statement</span><span className="font-medium text-[#F1F5F9]">Day {acc.statementDay || 15}</span></div>
          <div><span className="text-[#94A3B8] block">Due Date</span><span className="font-medium text-amber-400">Day {acc.dueDay || 5}</span></div>
          <div><span className="text-[#94A3B8] block">Reminder</span><span className="font-medium text-teal-300">{remLabel}</span></div>
        </div>

        <div className="flex items-center justify-between gap-1.5 pt-1">
          <button
            type="button"
            onClick={() => onPayBill(acc.id)}
            className="flex-1 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 text-xs font-semibold transition"
          >
            Pay Bill
          </button>
          <button
            type="button"
            onClick={() => onDetails(acc.id)}
            className="px-2.5 py-2 rounded-xl bg-obsidian/70 border border-slate-700/60 text-slate-200 text-[11px] font-medium hover:border-emerald-500/40 transition"
          >
            Details
          </button>
          <button type="button" onClick={() => onEdit(acc)} className="p-2 rounded-lg text-[#94A3B8] hover:text-sky-400 hover:bg-sky-500/10 transition" title="Edit">
            <Pencil className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => onDelete(acc.id)} className="p-2 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition" title="Delete">
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  const hasAutoInterest = acc.type === 'BANK' && Number(acc.interestRate) > 0 && acc.interestFreq && acc.interestFreq !== 'NONE';
  const est = hasAutoInterest ? estimateCompoundInterest(acc.balance, acc.interestRate, acc.interestFreq) : null;
  const Icon = acc.type === 'BANK' ? Landmark : acc.type === 'CASH' ? Banknote : acc.type === 'WALLET' ? Smartphone : IdCard;
  const tone = acc.type === 'BANK' ? 'bg-emerald-500/15 text-emerald-400' : acc.type === 'CASH' ? 'bg-amber-500/15 text-amber-400' : acc.type === 'WALLET' ? 'bg-teal-500/15 text-teal-300' : 'bg-slate-700/60 text-slate-300';

  return (
    <div className="kosh-card p-4 flex flex-col justify-between gap-3 hover:border-emerald-500/30 transition">
      <div className="flex items-start justify-between gap-2 cursor-pointer" onClick={() => onDetails(acc.id)}>
        <div className="flex items-center gap-2.5 min-w-0">
          <span className={`w-9 h-9 rounded-xl ${tone} flex items-center justify-center shrink-0`}>
            <Icon className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#F1F5F9] truncate">{acc.name}</p>
            <p className="text-[11px] text-[#94A3B8] truncate">
              {acc.bankName || acc.type}{acc.masked ? ` · •••• ${acc.masked}` : ''}
            </p>
          </div>
        </div>
        <div className="flex flex-col items-end gap-1 shrink-0">
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-[#94A3B8] font-medium">{acc.profile}</span>
          {hasAutoInterest ? (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 font-semibold">
              {acc.interestRate}% · {getInterestPeriodLabel(acc.interestFreq)}
            </span>
          ) : null}
        </div>
      </div>

      <div className="flex items-end justify-between pt-2 border-t border-slate-800/70">
        <div className="cursor-pointer" onClick={() => onDetails(acc.id)}>
          {acc.type === 'DEBIT_CARD' ? (
            <>
              <p className="text-xs text-slate-300">Linked: {acc.linkedBank || 'Bank'}</p>
              <p className="text-[11px] text-[#94A3B8]">Exp: {acc.expiry || 'N/A'}</p>
            </>
          ) : (
            <>
              <p className="text-[10px] text-[#94A3B8] uppercase tracking-wider">Balance</p>
              <p className="text-xl font-bold text-emerald-400 tabular-nums">{formatINR(acc.balance)}</p>
              {hasAutoInterest ? (
                <p className="text-[10px] text-emerald-400/80 mt-0.5 tabular-nums">
                  ~{formatINR(acc.interestFreq === 'DAILY' ? est.daily : acc.interestFreq === 'MONTHLY' ? est.monthly : est.annual, true)} / {acc.interestFreq === 'DAILY' ? 'day' : acc.interestFreq === 'MONTHLY' ? 'mo' : 'yr'}
                </p>
              ) : null}
            </>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onDetails(acc.id)}
            className="px-2.5 py-1.5 rounded-lg bg-obsidian/70 border border-slate-700/60 text-[11px] font-medium text-slate-200 hover:border-emerald-500/40 transition"
          >
            Details
          </button>
          <button type="button" onClick={() => onEdit(acc)} className="p-2 rounded-lg text-[#94A3B8] hover:text-sky-400 hover:bg-sky-500/10 transition" title="Edit">
            <Pencil className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => onDelete(acc.id)} className="p-2 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition" title="Delete">
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
