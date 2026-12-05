import React from 'react';
import { X, ArrowLeftRight, CreditCard, ArrowDown, ArrowUp, Pencil, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext.jsx';
import { formatINR, formatHumanDate } from '../../utils/format.js';
import { getInterestPeriodLabel, getCreditCardCycleStatus } from '../../utils/finance.js';
import { PrimaryButton, SecondaryButton } from '../ui/Buttons.jsx';
import TransactionItem from '../ui/TransactionItem.jsx';
import EmptyState from '../ui/EmptyState.jsx';

export default function AccountDetailsModal({ accountId }) {
  const { vault, openModal, closeModal, deleteTransaction, deleteAccount } = useApp();
  const accounts = vault?.accounts || [];
  const acc = accounts.find((a) => a.id === accountId);
  if (!acc) return null;

  const accTxs = (vault?.transactions || [])
    .filter((t) => t.accountId === accountId || t.toAccountId === accountId)
    .sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || '')));
  const totalIn = accTxs
    .filter((t) => (t.type === 'INCOME' && t.accountId === accountId) || (t.type === 'TRANSFER' && t.toAccountId === accountId))
    .reduce((s, t) => s + Number(t.amount || 0), 0);
  const totalOut = accTxs
    .filter((t) => (t.type === 'EXPENSE' && t.accountId === accountId) || (t.type === 'TRANSFER' && t.accountId === accountId))
    .reduce((s, t) => s + Number(t.amount || 0), 0);
  const isCC = acc.type === 'CREDIT_CARD';
  const ccStatus = isCC ? getCreditCardCycleStatus(acc, vault?.transactions || []) : null;
  const linkedSavings = (vault?.investments || []).find((i) => i.linkedAccountId === acc.id);

  return (
    <div>
      <div className="flex items-start justify-between gap-2 mb-4">
        <div>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
            {acc.type.replace('_', ' ')} · {acc.profile}
          </span>
          <h3 className="text-base font-bold text-[#F1F5F9] mt-0.5">{acc.name}</h3>
          {acc.bankName || acc.masked ? (
            <p className="text-xs text-slate-300">{[acc.bankName, acc.masked ? `•••• ${acc.masked}` : ''].filter(Boolean).join(' · ')}</p>
          ) : null}
        </div>
        <button type="button" onClick={closeModal} className="p-1.5 text-[#94A3B8] hover:text-[#F1F5F9]">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 min-[360px]:grid-cols-3 gap-2 mb-4 tabular-nums">
        <div className="p-2.5 sm:p-3 rounded-xl bg-obsidian/80 border border-slate-800">
          <span className="text-[11px] text-[#94A3B8] block">{isCC ? 'Outstanding' : 'Balance'}</span>
          <span className={`text-xs sm:text-sm font-bold ${isCC ? 'text-rose-400' : 'text-emerald-400'}`}>{formatINR(acc.balance)}</span>
        </div>
        <div className="p-2.5 sm:p-3 rounded-xl bg-obsidian/80 border border-slate-800">
          <span className="text-[11px] text-[#94A3B8] block">Total Inflow</span>
          <span className="text-xs sm:text-sm font-bold text-emerald-400">+{formatINR(totalIn)}</span>
        </div>
        <div className="p-2.5 sm:p-3 rounded-xl bg-obsidian/80 border border-slate-800">
          <span className="text-[11px] text-[#94A3B8] block">Total Outflow</span>
          <span className="text-xs sm:text-sm font-bold text-rose-400">-{formatINR(totalOut)}</span>
        </div>
      </div>

      {ccStatus ? (
        <div className={`p-3 rounded-xl border mb-4 text-xs flex flex-wrap items-center justify-between gap-2 ${ccStatus.cyclePaid || (ccStatus.stmtGenerated && ccStatus.statementDue <= 0) ? 'bg-green-500/10 border-green-500/25 text-green-300' : 'bg-amber-500/10 border-amber-500/25 text-amber-300'}`}>
          <span className="font-semibold">
            {ccStatus.cyclePaid || (ccStatus.stmtGenerated && ccStatus.statementDue <= 0)
              ? `${formatHumanDate(ccStatus.dueDate)} bill settled${ccStatus.cyclePayments > 0 ? ` (${formatINR(ccStatus.cyclePayments)} paid)` : ''}`
              : ccStatus.stmtGenerated
                ? `Statement due: ${formatINR(ccStatus.statementDue)} by ${formatHumanDate(ccStatus.dueDate)}`
                : `Next statement: ${formatHumanDate(ccStatus.stmtDate)}`}
          </span>
          {ccStatus.totalBal > 0 && (ccStatus.cyclePaid || ccStatus.unbilledSpend > 0) ? (
            <span className="text-slate-300 tabular-nums">
              {formatINR(ccStatus.cyclePaid ? ccStatus.totalBal : ccStatus.unbilledSpend)} unbilled (due {formatHumanDate(ccStatus.nextDueDate)})
            </span>
          ) : null}
        </div>
      ) : null}

      {linkedSavings ? (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 mb-4 text-xs flex items-center justify-between">
          <span className="text-emerald-300 font-medium">{linkedSavings.interestRate}% p.a. ({getInterestPeriodLabel(linkedSavings.compoundingFreq)})</span>
          <span className="text-[#94A3B8] tabular-nums">Next: {linkedSavings.nextCreditDate || 'Scheduled'}</span>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2 mb-4">
        {isCC ? (
          <PrimaryButton icon={CreditCard} onClick={() => openModal('TRANSACTION', { defaultType: 'TRANSFER', preselectAccId: acc.id })} className="flex-1">
            Pay Card Bill
          </PrimaryButton>
        ) : (
          <PrimaryButton icon={ArrowDown} onClick={() => openModal('TRANSACTION', { defaultType: 'INCOME', preselectAccId: acc.id })} className="flex-1">
            Add Income
          </PrimaryButton>
        )}
        <SecondaryButton icon={ArrowUp} onClick={() => openModal('TRANSACTION', { defaultType: 'EXPENSE', preselectAccId: acc.id })} className="flex-1">
          Add Expense
        </SecondaryButton>
        <SecondaryButton icon={Pencil} onClick={() => openModal('ACCOUNT', { editAcc: acc })}>
          Edit
        </SecondaryButton>
        <button
          type="button"
          onClick={async () => {
            await deleteAccount(acc.id);
            closeModal();
          }}
          className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-xs font-semibold transition"
          title="Delete Account"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>Delete</span>
        </button>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-semibold text-[#94A3B8]">Account Transactions ({accTxs.length})</p>
        <div className="space-y-2 max-h-[42vh] overflow-y-auto pr-0.5">
          {accTxs.length ? (
            accTxs.slice(0, 25).map((t) => (
              <TransactionItem
                key={t.id}
                tx={t}
                accounts={accounts}
                onEdit={(tx) => openModal('TRANSACTION', { editTx: tx })}
                onDelete={deleteTransaction}
              />
            ))
          ) : (
            <EmptyState icon={ArrowLeftRight} title="No transactions on this account" description="Add an income, expense, or transfer using this account." />
          )}
        </div>
      </div>
    </div>
  );
}
