import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../../context/AppContext.jsx';
import { round2, todayISO } from '../../utils/format.js';
import SelectField from '../ui/SelectField.jsx';
import DateField from '../ui/DateField.jsx';

export default function AccountModal({ editAcc = null }) {
  const { saveAccount, closeModal } = useApp();
  const [type, setType] = useState(editAcc?.type || 'BANK');
  const [profile, setProfile] = useState(editAcc?.profile || 'PERSONAL');
  const [name, setName] = useState(editAcc?.name || '');
  const [bankName, setBankName] = useState(editAcc?.bankName || '');
  const [balance, setBalance] = useState(editAcc ? String(editAcc.balance ?? 0) : '0');
  const [masked, setMasked] = useState(editAcc?.masked || '');
  const [creditLimit, setCreditLimit] = useState(editAcc ? String(editAcc.creditLimit ?? 50000) : '50000');
  const [statementDay, setStatementDay] = useState(editAcc ? String(editAcc.statementDay ?? 15) : '15');
  const [dueDay, setDueDay] = useState(editAcc ? String(editAcc.dueDay ?? 5) : '5');
  const [ccReminderType, setCcReminderType] = useState(editAcc?.ccReminderType || 'DUE');
  const [interestRate, setInterestRate] = useState(editAcc?.interestRate ? String(editAcc.interestRate) : '');
  const [interestFreq, setInterestFreq] = useState(editAcc?.interestFreq || 'NONE');
  const [lastInterestDate, setLastInterestDate] = useState(editAcc?.lastInterestDate || todayISO());
  const [autoInterestLog, setAutoInterestLog] = useState(editAcc ? editAcc.autoInterestLog !== false : true);

  const clampDay = (v, fb) => Math.min(31, Math.max(1, Number(v || fb)));

  const handleSubmit = async (e) => {
    e.preventDefault();
    await saveAccount({
      profile,
      type,
      name,
      bankName,
      masked,
      balance: round2(Number(balance || 0)),
      creditLimit: Number(creditLimit || 0),
      statementDay: clampDay(statementDay, 15),
      dueDay: clampDay(dueDay, 5),
      ccReminderType,
      interestRate: type === 'BANK' ? Math.max(0, Number(interestRate || 0)) : 0,
      interestFreq: type === 'BANK' ? interestFreq : 'NONE',
      lastInterestDate: type === 'BANK' ? lastInterestDate : '',
      autoInterestLog: type === 'BANK' ? autoInterestLog : true
    }, editAcc?.id || '');
    closeModal();
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-[#F1F5F9]">{editAcc ? 'Edit Account' : 'Add Account'}</h3>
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
                { value: 'BANK', label: 'Bank Account' },
                { value: 'CASH', label: 'Cash' },
                { value: 'WALLET', label: 'Digital Wallet' },
                { value: 'CREDIT_CARD', label: 'Credit Card' },
                { value: 'DEBIT_CARD', label: 'Debit Card' }
              ]}
            />
          </div>
          <div>
            <label className="text-[11px] text-[#94A3B8] block mb-1">Profile</label>
            <SelectField value={profile} onChange={setProfile} options={['PERSONAL', 'FAMILY', 'BUSINESS']} />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] text-[#94A3B8] block mb-1">Name</label>
            <input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. HDFC Savings" className="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-[#F1F5F9]" />
          </div>
          <div>
            <label className="text-[11px] text-[#94A3B8] block mb-1">Bank / Provider</label>
            <input type="text" value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="e.g. HDFC Bank" className="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-[#F1F5F9]" />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] text-[#94A3B8] block mb-1">Balance / Due (₹)</label>
            <input type="number" step="any" value={balance} onChange={(e) => setBalance(e.target.value)} className="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-[#F1F5F9]" />
          </div>
          <div>
            <label className="text-[11px] text-[#94A3B8] block mb-1">Last 4 Digits</label>
            <input type="text" maxLength={6} value={masked} onChange={(e) => setMasked(e.target.value)} placeholder="1234" className="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-[#F1F5F9]" />
          </div>
        </div>

        {type === 'BANK' ? (
          <div className="space-y-2.5 pt-2.5 border-t border-slate-800">
            <p className="text-[11px] font-semibold text-emerald-400">Auto Compound Interest (Optional)</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="text-[10px] text-[#94A3B8] block mb-1">Annual Rate (%)</label>
                <input type="number" min="0" max="100" step="0.01" value={interestRate} onChange={(e) => setInterestRate(e.target.value)} placeholder="e.g. 5.5" className="w-full h-10 bg-obsidian border border-slate-700/70 rounded-xl px-3 text-xs text-[#F1F5F9] focus:outline-none focus:border-emerald-500/70" />
              </div>
              <div>
                <label className="text-[10px] text-[#94A3B8] block mb-1">Credit Cycle</label>
                <SelectField
                  value={interestFreq}
                  onChange={setInterestFreq}
                  options={[
                    { value: 'NONE', label: 'None' },
                    { value: 'DAILY', label: 'Daily (Next Day)' },
                    { value: 'MONTHLY', label: 'Monthly' },
                    { value: 'ANNUALLY', label: 'Annually' }
                  ]}
                />
              </div>
              <div>
                <label className="text-[10px] text-[#94A3B8] block mb-1">Last Credited</label>
                <DateField value={lastInterestDate} onChange={setLastInterestDate} clearable />
              </div>
            </div>
            <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
              <input type="checkbox" checked={autoInterestLog} onChange={(e) => setAutoInterestLog(e.target.checked)} className="w-3.5 h-3.5 accent-emerald-500" />
              <span>Log auto-credited interest in Transactions</span>
            </label>
          </div>
        ) : null}

        {type === 'CREDIT_CARD' ? (
          <div className="space-y-2 pt-2.5 border-t border-slate-800">
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-[10px] text-[#94A3B8] block mb-1">Credit Limit</label>
                <input type="number" value={creditLimit} onChange={(e) => setCreditLimit(e.target.value)} className="w-full bg-obsidian border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-[#F1F5F9]" />
              </div>
              <div>
                <label className="text-[10px] text-[#94A3B8] block mb-1">Stmt Day (1–31)</label>
                <input type="number" min="1" max="31" value={statementDay} onChange={(e) => setStatementDay(e.target.value)} className="w-full bg-obsidian border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-[#F1F5F9]" />
              </div>
              <div>
                <label className="text-[10px] text-[#94A3B8] block mb-1">Due Day (1–31)</label>
                <input type="number" min="1" max="31" value={dueDay} onChange={(e) => setDueDay(e.target.value)} className="w-full bg-obsidian border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-[#F1F5F9]" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center">
              <div>
                <label className="text-[10px] text-[#94A3B8] block mb-1">Reminder Option</label>
                <SelectField
                  value={ccReminderType}
                  onChange={setCcReminderType}
                  options={[
                    { value: 'DUE', label: 'Due Date Only' },
                    { value: 'STATEMENT', label: 'Statement Date Only' },
                    { value: 'BOTH', label: 'Both Due & Statement' },
                    { value: 'NONE', label: 'No Reminder' }
                  ]}
                />
              </div>
              <p className="text-[10px] text-slate-500 sm:pt-4">Days 29–31 adjust automatically in shorter months like Feb.</p>
            </div>
          </div>
        ) : null}

        <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition">
          {editAcc ? 'Update Account' : 'Save Account'}
        </button>
      </form>
    </div>
  );
}
