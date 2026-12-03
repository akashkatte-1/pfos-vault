import React from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  Briefcase,
  Sparkles,
  Utensils,
  Car,
  ShoppingBag,
  Home,
  Landmark,
  Receipt,
  HeartPulse,
  Film,
  Pencil,
  Trash2
} from 'lucide-react';
import { formatINR } from '../../utils/format.js';

function pickCategoryIcon(category, type) {
  const c = String(category || '').toLowerCase();
  if (type === 'TRANSFER') return ArrowLeftRight;
  if (c.includes('salary') || c.includes('freelanc') || c.includes('bonus')) return Briefcase;
  if (c.includes('interest') || c.includes('dividend')) return Sparkles;
  if (c.includes('food') || c.includes('tea') || c.includes('lunch') || c.includes('dinner')) return Utensils;
  if (c.includes('fuel') || c.includes('petrol') || c.includes('transport')) return Car;
  if (c.includes('shop')) return ShoppingBag;
  if (c.includes('rent') || c.includes('home')) return Home;
  if (c.includes('emi') || c.includes('loan')) return Landmark;
  if (c.includes('bill') || c.includes('electric') || c.includes('internet')) return Receipt;
  if (c.includes('health') || c.includes('med')) return HeartPulse;
  if (c.includes('entertain') || c.includes('movie')) return Film;
  return type === 'INCOME' ? ArrowDownLeft : ArrowUpRight;
}

export default function TransactionItem({ tx, accounts = [], allowActions = true, onEdit, onDelete }) {
  const acc = accounts.find((a) => a.id === tx.accountId);
  const toAcc = tx.toAccountId ? accounts.find((a) => a.id === tx.toAccountId) : null;
  const isInc = tx.type === 'INCOME';
  const isTr = tx.type === 'TRANSFER';
  const Icon = pickCategoryIcon(tx.category, tx.type);
  const iconBg = isInc ? 'bg-emerald-500/15 text-emerald-400' : isTr ? 'bg-teal-500/15 text-teal-300' : 'bg-rose-500/15 text-rose-400';
  const amtColor = isInc ? 'text-emerald-400' : isTr ? 'text-teal-300' : 'text-rose-400';
  const sign = isInc ? '+' : isTr ? '⇄ ' : '-';

  return (
    <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-obsidian/70 border border-slate-800/90 hover:border-slate-700 transition">
      <div className="flex items-center gap-3 min-w-0">
        <div className={`w-9 h-9 rounded-xl ${iconBg} flex items-center justify-center shrink-0`}>
          <Icon className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#F1F5F9] truncate">{tx.merchant || tx.category}</p>
          <p className="text-[11px] text-[#94A3B8] truncate">
            {tx.category || tx.type} · {acc ? acc.name : 'Account'}
            {toAcc ? ` → ${toAcc.name}` : ''} · {tx.date || ''}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <span className={`text-sm font-semibold tabular-nums ${amtColor} mr-1`}>
          {sign}{formatINR(tx.amount)}
        </span>
        {allowActions ? (
          <>
            <button
              type="button"
              onClick={() => onEdit && onEdit(tx)}
              className="p-1.5 rounded-lg text-[#94A3B8] hover:text-sky-400 hover:bg-sky-500/10 transition"
              title="Edit"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onDelete && onDelete(tx.id)}
              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition"
              title="Delete"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}
