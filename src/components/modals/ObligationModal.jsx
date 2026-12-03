import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../../context/AppContext.jsx';
import SelectField from '../ui/SelectField.jsx';

export default function ObligationModal({ defaultKind = 'BILL', editOb = null }) {
  const { saveObligation, closeModal } = useApp();
  const [kind, setKind] = useState(editOb ? editOb.kind : defaultKind);
  const [title, setTitle] = useState(editOb?.title || '');
  const [amount, setAmount] = useState(editOb ? String(editOb.amount) : '');
  const [dueDay, setDueDay] = useState(editOb ? String(editOb.dueDay) : '10');
  const [remainingMonths, setRemainingMonths] = useState(editOb?.remainingMonths != null ? String(editOb.remainingMonths) : '');
  const [paidThisMonth, setPaidThisMonth] = useState(Boolean(editOb?.paidThisMonth));

  const handleSubmit = async (e) => {
    e.preventDefault();
    await saveObligation({
      kind,
      title,
      amount: Number(amount),
      dueDay: Math.min(31, Math.max(1, Number(dueDay || 10))),
      remainingMonths: remainingMonths !== '' ? Number(remainingMonths) : null,
      frequency: 'MONTHLY',
      paidThisMonth
    }, editOb?.id || '');
    closeModal();
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-[#F1F5F9]">{editOb ? 'Edit Obligation' : 'Add EMI / Bill / Subscription'}</h3>
        <button type="button" onClick={closeModal} className="p-1 text-[#94A3B8] hover:text-[#F1F5F9]"><X className="w-4 h-4" /></button>
      </div>
      <form onSubmit={handleSubmit} className="space-y-3">
        <SelectField value={kind} onChange={setKind} options={['EMI', 'BILL', 'SUBSCRIPTION', 'RENT', 'INSURANCE']} />
        <input type="text" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" className="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-[#F1F5F9]" />
        <div className="grid grid-cols-2 gap-3">
          <input type="number" required min="1" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount (₹)" className="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-[#F1F5F9]" />
          <input type="number" required min="1" max="31" value={dueDay} onChange={(e) => setDueDay(e.target.value)} placeholder="Due Day (1–31)" className="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-[#F1F5F9]" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <input type="number" value={remainingMonths} onChange={(e) => setRemainingMonths(e.target.value)} placeholder="Remaining Months (EMI)" className="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-[#F1F5F9]" />
          <label className="flex items-center gap-2 text-xs text-slate-300 px-2">
            <input type="checkbox" checked={paidThisMonth} onChange={(e) => setPaidThisMonth(e.target.checked)} className="accent-emerald-500" /> Paid this month
          </label>
        </div>
        <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs">
          {editOb ? 'Update' : 'Save'}
        </button>
      </form>
    </div>
  );
}
