import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../../context/AppContext.jsx';
import { todayISO } from '../../utils/format.js';
import SelectField from '../ui/SelectField.jsx';
import DateField from '../ui/DateField.jsx';

export default function RecurringModal({ editRule = null }) {
  const { vault, saveRecurring, closeModal } = useApp();
  const accounts = (vault?.accounts || []).filter((a) => a.type !== 'DEBIT_CARD');

  const [type, setType] = useState(editRule?.type || 'EXPENSE');
  const [frequency, setFrequency] = useState(editRule?.frequency || 'MONTHLY');
  const [title, setTitle] = useState(editRule?.title || '');
  const [amount, setAmount] = useState(editRule ? String(editRule.amount) : '');
  const [nextRunDate, setNextRunDate] = useState(editRule?.nextRunDate || todayISO());
  const [accountId, setAccountId] = useState(editRule?.accountId || accounts[0]?.id || '');
  const [category, setCategory] = useState(editRule?.category || 'Rent');

  const handleSubmit = async (e) => {
    e.preventDefault();
    await saveRecurring({
      type,
      frequency,
      title,
      amount: Number(amount),
      nextRunDate,
      accountId,
      category: category || 'Recurring',
      method: 'AUTO',
      active: true
    }, editRule?.id || '');
    closeModal();
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-[#F1F5F9]">{editRule ? 'Edit Recurring Rule' : 'Add Recurring Rule'}</h3>
        <button type="button" onClick={closeModal} className="p-1 text-[#94A3B8] hover:text-[#F1F5F9]"><X className="w-4 h-4" /></button>
      </div>
      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] text-[#94A3B8] block mb-1">Type</label>
            <SelectField
              value={type}
              onChange={setType}
              options={[
                { value: 'EXPENSE', label: 'Expense' },
                { value: 'INCOME', label: 'Income' }
              ]}
            />
          </div>
          <div>
            <label className="text-[11px] text-[#94A3B8] block mb-1">Frequency</label>
            <SelectField value={frequency} onChange={setFrequency} options={['DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY']} />
          </div>
        </div>
        <input type="text" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title (e.g. Monthly Rent, Salary)" className="w-full h-10 bg-obsidian border border-slate-700/70 rounded-xl px-3 text-xs text-[#F1F5F9] focus:outline-none focus:border-emerald-500/70" />
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] text-[#94A3B8] block mb-1">Amount (₹)</label>
            <input type="number" required min="1" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full h-10 bg-obsidian border border-slate-700/70 rounded-xl px-3 text-xs text-[#F1F5F9] focus:outline-none focus:border-emerald-500/70" />
          </div>
          <div>
            <label className="text-[11px] text-[#94A3B8] block mb-1">Next Run Date</label>
            <DateField value={nextRunDate} onChange={setNextRunDate} required />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] text-[#94A3B8] block mb-1">Account</label>
            <SelectField value={accountId} onChange={setAccountId} options={accounts.map((a) => ({ value: a.id, label: a.name }))} />
          </div>
          <div>
            <label className="text-[11px] text-[#94A3B8] block mb-1">Category</label>
            <input type="text" value={category} onChange={(e) => setCategory(e.target.value)} className="w-full h-10 bg-obsidian border border-slate-700/70 rounded-xl px-3 text-xs text-[#F1F5F9] focus:outline-none focus:border-emerald-500/70" />
          </div>
        </div>
        <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs">
          {editRule ? 'Update Rule' : 'Save Rule'}
        </button>
      </form>
    </div>
  );
}
