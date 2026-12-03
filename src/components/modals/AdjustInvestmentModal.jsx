import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../../context/AppContext.jsx';
import { formatINR } from '../../utils/format.js';
import SelectField from '../ui/SelectField.jsx';

export default function AdjustInvestmentModal({ investmentId }) {
  const { vault, adjustInvestment, closeModal, showToast } = useApp();
  const inv = (vault?.investments || []).find((x) => x.id === investmentId);
  const [action, setAction] = useState('DEPOSIT');
  const [amount, setAmount] = useState('');

  if (!inv) return null;
  const linkedAcc = inv.linkedAccountId ? (vault?.accounts || []).find((a) => a.id === inv.linkedAccountId) : null;
  const liveBal = linkedAcc ? Number(linkedAcc.balance || 0) : Number(inv.currentValue || 0);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const amt = Number(amount || 0);
    if (amt <= 0) return;
    if (action === 'WITHDRAW' && amt > liveBal) {
      return showToast('Amount exceeds current balance.', 'warning');
    }
    await adjustInvestment(inv.id, action, amt);
    closeModal();
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-[#F1F5F9]">Deposit / Withdraw — {inv.name}</h3>
        <button type="button" onClick={closeModal} className="p-1 text-[#94A3B8] hover:text-[#F1F5F9]"><X className="w-4 h-4" /></button>
      </div>
      <div className="p-3 rounded-xl bg-obsidian/70 border border-slate-800 mb-3 flex items-center justify-between text-xs tabular-nums">
        <span className="text-[#94A3B8]">{linkedAcc ? `Bank Balance (${linkedAcc.name})` : 'Current Balance'}</span>
        <span className="font-bold text-emerald-400">{formatINR(liveBal)}</span>
      </div>
      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] text-[#94A3B8] block mb-1">Action</label>
            <SelectField
              value={action}
              onChange={setAction}
              options={[
                { value: 'DEPOSIT', label: 'Add / Deposit (+)' },
                { value: 'WITHDRAW', label: 'Withdraw (-)' }
              ]}
            />
          </div>
          <div>
            <label className="text-[11px] text-[#94A3B8] block mb-1">Amount (₹)</label>
            <input type="number" required min="0.01" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" className="w-full h-10 bg-obsidian border border-slate-700/70 rounded-xl px-3 text-xs text-[#F1F5F9] focus:outline-none focus:border-emerald-500/70" />
          </div>
        </div>
        <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs">Apply Update</button>
      </form>
    </div>
  );
}
