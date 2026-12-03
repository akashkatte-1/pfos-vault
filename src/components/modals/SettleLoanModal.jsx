import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../../context/AppContext.jsx';
import { formatINR, todayISO } from '../../utils/format.js';
import SelectField from '../ui/SelectField.jsx';
import DateField from '../ui/DateField.jsx';

export default function SettleLoanModal({ loanId }) {
  const { vault, settleLoanPayment, closeModal, showToast } = useApp();
  const l = (vault?.loans || []).find((x) => x.id === loanId);
  const eligibleAccounts = (vault?.accounts || []).filter((a) => a.type !== 'DEBIT_CARD' && a.type !== 'CREDIT_CARD');

  const [amount, setAmount] = useState(l ? String(l.outstanding) : '');
  const [date, setDate] = useState(todayISO());
  const [accountId, setAccountId] = useState(eligibleAccounts[0]?.id || '');
  const [method, setMethod] = useState('UPI');
  const [notes, setNotes] = useState('');

  if (!l) return null;
  const isLent = l.direction === 'LENT';

  const handleSubmit = async (e) => {
    e.preventDefault();
    const amt = Number(amount);
    if (amt <= 0 || amt > l.outstanding) return showToast('Enter a valid amount up to the outstanding balance.', 'warning');
    await settleLoanPayment(loanId, { amount: amt, accountId, method, date, notes });
    closeModal();
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-[#F1F5F9]">{isLent ? 'Record Payment Received' : 'Record Payment Paid'}</h3>
        <button type="button" onClick={closeModal} className="p-1 text-[#94A3B8] hover:text-[#F1F5F9]"><X className="w-4 h-4" /></button>
      </div>
      <div className="p-3 rounded-xl bg-obsidian/70 border border-slate-800 mb-3 flex items-center justify-between text-xs">
        <div>
          <p className="font-semibold text-[#F1F5F9]">{l.person}</p>
          <p className="text-[11px] text-[#94A3B8]">{isLent ? 'Money Lent' : 'Money Borrowed'} · Principal {formatINR(l.principal)}</p>
        </div>
        <div className="text-right tabular-nums">
          <p className="text-[10px] text-[#94A3B8]">Remaining</p>
          <p className={`text-sm font-bold ${isLent ? 'text-emerald-400' : 'text-rose-400'}`}>{formatINR(l.outstanding)}</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] text-[#94A3B8] block mb-1">Amount {isLent ? 'Received' : 'Paid'} (₹)</label>
            <input type="number" required min="1" max={l.outstanding} step="any" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full h-10 bg-obsidian border border-slate-700/70 rounded-xl px-3 text-sm font-semibold text-[#F1F5F9] tabular-nums focus:outline-none focus:border-emerald-500/70" />
          </div>
          <div>
            <label className="text-[11px] text-[#94A3B8] block mb-1">Date</label>
            <DateField value={date} onChange={setDate} required />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] text-[#94A3B8] block mb-1">{isLent ? 'Deposit Into Account' : 'Pay From Account'}</label>
            <SelectField
              value={accountId}
              onChange={setAccountId}
              options={eligibleAccounts.map((a) => ({ value: a.id, label: `${a.name} (${formatINR(a.balance)})` }))}
            />
          </div>
          <div>
            <label className="text-[11px] text-[#94A3B8] block mb-1">Payment Method</label>
            <SelectField
              value={method}
              onChange={setMethod}
              options={[
                { value: 'UPI', label: 'UPI' },
                { value: 'CASH', label: 'Cash' },
                { value: 'NETBANKING', label: 'Bank Transfer' },
                { value: 'CARD', label: 'Card' }
              ]}
            />
          </div>
        </div>
        <div>
          <label className="text-[11px] text-[#94A3B8] block mb-1">Notes (Optional)</label>
          <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Part payment via GPay" className="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2 text-xs text-[#F1F5F9]" />
        </div>
        <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs">
          Confirm {isLent ? 'Receipt' : 'Payment'}
        </button>
      </form>
    </div>
  );
}
