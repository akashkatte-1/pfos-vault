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
  Film
} from 'lucide-react';
import { formatINR, formatHumanDate, formatTitleCase } from '../../utils/format.js';
import RowMenu from './RowMenu.jsx';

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

export function isInterestTx(tx) {
  return tx?.source === 'INTEREST' || String(tx?.category || '').trim().toLowerCase() === 'interest';
}

export default function TransactionItem({ tx, accounts = [], allowActions = true, showDate = true, onEdit, onDelete }) {
  const acc = accounts.find((a) => a.id === tx.accountId);
  const toAcc = tx.toAccountId ? accounts.find((a) => a.id === tx.toAccountId) : null;
  const isInc = tx.type === 'INCOME';
  const isTr = tx.type === 'TRANSFER';
  const interest = isInterestTx(tx);
  const Icon = pickCategoryIcon(tx.category, tx.type);
  const iconBg = isInc ? 'bg-green-500/15 text-green-400' : isTr ? 'bg-teal-500/15 text-teal-300' : 'bg-rose-500/15 text-rose-400';
  const amtColor = isInc ? 'text-green-400' : isTr ? 'text-teal-300' : 'text-rose-400';
  const sign = isInc ? '+' : isTr ? '⇄ ' : '-';

  const titleText = interest ? 'Interest' : formatTitleCase(tx.merchant || tx.category || tx.type);
  const accLabel = toAcc ? `${acc ? acc.name : 'Account'} → ${toAcc.name}` : (acc ? acc.name : 'Account');
  const hasDistinctCat = !interest
    && Boolean(tx.merchant && String(tx.merchant).trim())
    && String(tx.merchant).trim().toLowerCase() !== String(tx.category || '').trim().toLowerCase();
  const dateText = showDate ? formatHumanDate(tx.date) : '';

  const subtitleParts = [
    hasDistinctCat ? formatTitleCase(tx.category) : null,
    accLabel,
    dateText || null
  ].filter(Boolean);

  return (
    <div className="flex items-center justify-between gap-2.5 p-3 rounded-xl bg-obsidian/70 border border-slate-800/90 hover:border-slate-700 transition">
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <div className={`w-10 h-10 rounded-xl ${iconBg} flex items-center justify-center shrink-0`}>
          <Icon className="w-4 h-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-[#F1F5F9] leading-snug break-words">{titleText}</p>
          <p className="text-xs text-slate-300 mt-0.5 leading-snug">
            {subtitleParts.join(' · ')}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <span className={`text-sm font-bold tabular-nums ${amtColor}`}>
          {sign}{formatINR(tx.amount)}
        </span>
        {allowActions ? (
          <RowMenu
            label={`Actions for ${titleText}`}
            onEdit={() => onEdit && onEdit(tx)}
            onDelete={() => onDelete && onDelete(tx.id)}
          />
        ) : null}
      </div>
    </div>
  );
}
