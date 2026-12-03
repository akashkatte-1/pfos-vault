import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../../context/AppContext.jsx';
import { getAllExpenseCategories } from '../../utils/finance.js';
import SelectField from '../ui/SelectField.jsx';

export default function BudgetModal({ editBg = null }) {
  const { vault, saveBudget, closeModal, showToast } = useApp();
  const categories = getAllExpenseCategories(vault, editBg?.category);
  const [category, setCategory] = useState(editBg?.category || categories[0]);
  const [customCategory, setCustomCategory] = useState('');
  const [limit, setLimit] = useState(editBg ? String(editBg.limit) : '');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (category === 'Other' && !customCategory.trim() && !editBg) {
      return showToast('Please enter a new category name.', 'warning');
    }
    await saveBudget({ category, customCategory: category === 'Other' ? customCategory.trim() : '', limit: Number(limit) }, editBg?.id || '');
    closeModal();
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-[#F1F5F9]">{editBg ? 'Edit Budget' : 'Add Budget'}</h3>
        <button type="button" onClick={closeModal} className="p-1 text-[#94A3B8] hover:text-[#F1F5F9]"><X className="w-4 h-4" /></button>
      </div>
      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label className="text-[11px] text-[#94A3B8] block mb-1">Expense Category</label>
          <SelectField
            value={category}
            onChange={setCategory}
            options={categories.map((c) => ({ value: c, label: c === 'Other' ? 'Other (+ New Category)' : c }))}
          />
        </div>
        {category === 'Other' ? (
          <div>
            <label className="text-[11px] text-emerald-400 block mb-1">New Expense Category</label>
            <input type="text" required={!editBg} value={customCategory} onChange={(e) => setCustomCategory(e.target.value)} placeholder="Enter new category name" className="w-full bg-obsidian border border-emerald-500/40 rounded-xl px-3 py-2.5 text-xs text-[#F1F5F9]" />
          </div>
        ) : null}
        <div>
          <label className="text-[11px] text-[#94A3B8] block mb-1">Monthly Limit (₹)</label>
          <input type="number" required min="100" value={limit} onChange={(e) => setLimit(e.target.value)} placeholder="Monthly Limit (₹)" className="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-[#F1F5F9]" />
        </div>
        <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs">Save Budget</button>
      </form>
    </div>
  );
}
