import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../../context/AppContext.jsx';
import { daysAgoISO } from '../../utils/format.js';
import SelectField from '../ui/SelectField.jsx';
import DateField from '../ui/DateField.jsx';

export default function LoanModal({ editLoan = null }) {
  const { saveLoan, closeModal } = useApp();
  const [direction, setDirection] = useState(editLoan?.direction || 'LENT');
  const [person, setPerson] = useState(editLoan?.person || '');
  const [principal, setPrincipal] = useState(editLoan ? String(editLoan.principal) : '');
  const [outstanding, setOutstanding] = useState(editLoan ? String(editLoan.outstanding) : '');
  const [dueDate, setDueDate] = useState(editLoan?.dueDate || daysAgoISO(-30));

  const handleSubmit = async (e) => {
    e.preventDefault();
    const p = Number(principal);
    const out = outstanding !== '' ? Number(outstanding) : p;
    await saveLoan({ direction, person, principal: p, outstanding: out, dueDate }, editLoan?.id || '');
    closeModal();
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-[#F1F5F9]">{editLoan ? 'Edit Loan' : 'Add Loan'}</h3>
        <button type="button" onClick={closeModal} className="p-1 text-[#94A3B8] hover:text-[#F1F5F9]"><X className="w-4 h-4" /></button>
      </div>
      <form onSubmit={handleSubmit} className="space-y-3">
        <SelectField
          value={direction}
          onChange={setDirection}
          options={[
            { value: 'LENT', label: 'Money Lent' },
            { value: 'BORROWED', label: 'Money Borrowed' }
          ]}
        />
        <input type="text" required value={person} onChange={(e) => setPerson(e.target.value)} placeholder="Person / Institution Name" className="w-full h-10 bg-obsidian border border-slate-700/70 rounded-xl px-3 text-xs text-[#F1F5F9] focus:outline-none focus:border-emerald-500/70" />
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-[10px] text-[#94A3B8] block mb-1">Principal (₹)</label>
            <input type="number" required min="1" value={principal} onChange={(e) => setPrincipal(e.target.value)} className="w-full h-10 bg-obsidian border border-slate-700/70 rounded-xl px-3 text-xs text-[#F1F5F9] focus:outline-none focus:border-emerald-500/70" />
          </div>
          <div>
            <label className="text-[10px] text-[#94A3B8] block mb-1">Outstanding (₹)</label>
            <input type="number" min="0" value={outstanding} onChange={(e) => setOutstanding(e.target.value)} placeholder="Same as principal" className="w-full h-10 bg-obsidian border border-slate-700/70 rounded-xl px-3 text-xs text-[#F1F5F9] focus:outline-none focus:border-emerald-500/70" />
          </div>
        </div>
        <div>
          <label className="text-[10px] text-[#94A3B8] block mb-1">Due Date</label>
          <DateField value={dueDate} onChange={setDueDate} clearable />
        </div>
        <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs">
          {editLoan ? 'Update Loan' : 'Save Loan'}
        </button>
      </form>
    </div>
  );
}
