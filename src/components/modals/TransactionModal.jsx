import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../../context/AppContext.jsx';
import { formatINR, todayISO } from '../../utils/format.js';
import { getAllExpenseCategories, INCOME_CATEGORIES, TRANSFER_CATEGORIES, suggestCategoryForMerchant } from '../../utils/finance.js';
import SelectField from '../ui/SelectField.jsx';
import DateField from '../ui/DateField.jsx';

export default function TransactionModal({ defaultType = 'EXPENSE', preselectAccId = '', editTx = null }) {
  const { vault, addOrUpdateTransaction, closeModal, showToast } = useApp();
  const accounts = (vault?.accounts || []).filter((a) => a.type !== 'DEBIT_CARD');

  const [type, setType] = useState(editTx ? editTx.type : defaultType);
  const [amount, setAmount] = useState(editTx ? String(editTx.amount) : '');
  const [date, setDate] = useState(editTx ? editTx.date : todayISO());
  const [accountId, setAccountId] = useState(
    editTx ? editTx.accountId : (type !== 'TRANSFER' && preselectAccId ? preselectAccId : (accounts[0]?.id || ''))
  );
  const [toAccountId, setToAccountId] = useState(
    editTx ? (editTx.toAccountId || '') : (preselectAccId || accounts.find((a) => a.type === 'CASH')?.id || accounts[1]?.id || accounts[0]?.id || '')
  );
  const [category, setCategory] = useState(() => {
    if (editTx) return editTx.category || 'Other';
    if (defaultType === 'INCOME') return INCOME_CATEGORIES[0];
    if (defaultType === 'TRANSFER') return TRANSFER_CATEGORIES[0];
    return getAllExpenseCategories(vault)[0];
  });
  const [customCategory, setCustomCategory] = useState('');
  const [categoryManual, setCategoryManual] = useState(Boolean(editTx));
  const [merchant, setMerchant] = useState(editTx ? (editTx.merchant || '') : '');
  const [method, setMethod] = useState(editTx ? (editTx.method || 'UPI') : 'UPI');
  const [notes, setNotes] = useState(editTx ? (editTx.notes || '') : '');
  const [profile, setProfile] = useState(editTx ? (editTx.profile || 'PERSONAL') : (vault?.activeProfile !== 'ALL' ? vault?.activeProfile : 'PERSONAL'));

  const categories = type === 'INCOME'
    ? INCOME_CATEGORIES
    : type === 'TRANSFER'
      ? TRANSFER_CATEGORIES
      : getAllExpenseCategories(vault, editTx?.category);

  const switchType = (nextType) => {
    setType(nextType);
    if (nextType === 'INCOME') setCategory(INCOME_CATEGORIES[0]);
    else if (nextType === 'TRANSFER') setCategory(TRANSFER_CATEGORIES[0]);
    else setCategory(getAllExpenseCategories(vault)[0]);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const numAmt = Number(amount);
    if (!numAmt || numAmt <= 0) return showToast('Enter a valid amount.', 'warning');
    if (type === 'TRANSFER' && accountId === toAccountId) {
      return showToast('Select two different accounts.', 'warning');
    }
    if (type === 'EXPENSE' && category === 'Other' && !customCategory.trim() && !editTx) {
      return showToast('Please enter a new category name.', 'warning');
    }

    await addOrUpdateTransaction({
      type,
      amount: numAmt,
      date,
      accountId,
      toAccountId: type === 'TRANSFER' ? toAccountId : null,
      category: type === 'TRANSFER' ? (category || 'Transfer') : category,
      customCategory: type === 'EXPENSE' && category === 'Other' ? customCategory.trim() : '',
      merchant: merchant.trim() || category || type,
      method,
      notes,
      profile
    }, editTx ? editTx.id : '');
    closeModal();
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-[#F1F5F9]">
          {editTx ? 'Edit' : 'New'} {type === 'TRANSFER' ? 'Transfer' : type.charAt(0) + type.slice(1).toLowerCase()}
        </h3>
        <button type="button" onClick={closeModal} className="p-1 text-[#94A3B8] hover:text-[#F1F5F9]">
          <X className="w-4 h-4" />
        </button>
      </div>

      {!editTx ? (
        <div className="grid grid-cols-3 gap-1.5 mb-4">
          {[
            ['EXPENSE', 'Expense', 'bg-rose-500/15 border-rose-500/35 text-rose-300'],
            ['INCOME', 'Income', 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'],
            ['TRANSFER', 'Transfer', 'bg-sky-500/15 border-sky-500/35 text-sky-300']
          ].map(([t, label, activeCls]) => (
            <button
              key={t}
              type="button"
              onClick={() => switchType(t)}
              className={`py-2 rounded-lg text-xs font-semibold border transition ${type === t ? activeCls : 'bg-obsidian border-slate-800 text-[#94A3B8]'}`}
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] text-[#94A3B8] block mb-1">Amount (₹)</label>
            <input type="number" required min="0.01" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" className="w-full h-10 bg-obsidian border border-slate-700/70 rounded-xl px-3.5 text-sm font-semibold text-[#F1F5F9] tabular-nums focus:outline-none focus:border-emerald-500/70" />
          </div>
          <div>
            <label className="text-[11px] text-[#94A3B8] block mb-1">Date</label>
            <DateField value={date} onChange={setDate} required />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] text-[#94A3B8] block mb-1">{type === 'TRANSFER' ? 'From Account' : 'Account / Card'}</label>
            <SelectField
              value={accountId}
              onChange={setAccountId}
              options={accounts.map((a) => ({ value: a.id, label: `${a.name} (${formatINR(a.balance)})` }))}
            />
          </div>
          {type === 'TRANSFER' ? (
            <div>
              <label className="text-[11px] text-[#94A3B8] block mb-1">To Account</label>
              <SelectField
                value={toAccountId}
                onChange={setToAccountId}
                options={accounts.map((a) => ({ value: a.id, label: a.name }))}
              />
            </div>
          ) : (
            <div>
              <label className="text-[11px] text-[#94A3B8] block mb-1">Category</label>
              <SelectField
                value={category}
                onChange={(v) => { setCategory(v); setCategoryManual(true); }}
                options={categories.map((c) => ({ value: c, label: c === 'Other' && type === 'EXPENSE' ? 'Other (+ New Category)' : c }))}
              />
            </div>
          )}
        </div>

        {type === 'EXPENSE' && category === 'Other' ? (
          <div>
            <label className="text-[11px] text-emerald-400 block mb-1">New Expense Category</label>
            <input type="text" required={!editTx} value={customCategory} onChange={(e) => setCustomCategory(e.target.value)} placeholder="Enter new category name (e.g. Pets, Education)" className="w-full h-10 bg-obsidian border border-emerald-500/40 focus:border-emerald-500 rounded-xl px-3 text-xs text-[#F1F5F9] focus:outline-none" />
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] text-[#94A3B8] block mb-1">Merchant / Description</label>
            <input
              type="text"
              value={merchant}
              onChange={(e) => {
                const val = e.target.value;
                setMerchant(val);
                if (!categoryManual && type === 'EXPENSE') {
                  const matched = suggestCategoryForMerchant(vault, val, type);
                  if (matched && categories.includes(matched)) setCategory(matched);
                }
              }}
              placeholder="e.g. Grocery, Salary"
              className="w-full h-10 bg-obsidian border border-slate-700/70 rounded-xl px-3 text-xs text-[#F1F5F9] focus:outline-none focus:border-emerald-500/70"
            />
          </div>
          <div>
            <label className="text-[11px] text-[#94A3B8] block mb-1">Method</label>
            <SelectField value={method} onChange={setMethod} options={['UPI', 'CASH', 'CARD', 'NETBANKING', 'AUTO']} />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] text-[#94A3B8] block mb-1">Notes</label>
            <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional note" className="w-full h-10 bg-obsidian border border-slate-700/70 rounded-xl px-3 text-xs text-[#F1F5F9] focus:outline-none focus:border-emerald-500/70" />
          </div>
          <div>
            <label className="text-[11px] text-[#94A3B8] block mb-1">Profile</label>
            <SelectField value={profile} onChange={setProfile} options={['PERSONAL', 'FAMILY', 'BUSINESS']} />
          </div>
        </div>

        <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition">
          {editTx ? 'Update Transaction' : 'Save Transaction'}
        </button>
      </form>
    </div>
  );
}
