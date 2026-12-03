import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../../context/AppContext.jsx';
import { addDaysISO, addFrequencyToDate, formatINR, todayISO } from '../../utils/format.js';
import { estimateCompoundInterest } from '../../utils/finance.js';
import SelectField from '../ui/SelectField.jsx';
import DateField from '../ui/DateField.jsx';

const ASSET_OPTIONS = ['SAVINGS', 'FD', 'RD', 'PPF', 'EPF', 'NPS', 'SIP', 'MUTUAL_FUND', 'STOCK', 'GOLD'];

export default function InvestmentModal({ editInv = null }) {
  const { vault, saveInvestment, closeModal } = useApp();
  const bankAccounts = (vault?.accounts || []).filter((a) => a.type === 'BANK');

  const initialType = editInv ? editInv.assetType : 'SAVINGS';
  const initialLinkedId = editInv
    ? (editInv.linkedAccountId || '')
    : (initialType === 'SAVINGS' && bankAccounts.length ? bankAccounts[0].id : '');
  const initialBank = bankAccounts.find((a) => a.id === initialLinkedId) || null;
  const initialFreq = editInv ? (editInv.compoundingFreq || 'NONE') : (initialType === 'SAVINGS' ? 'DAILY' : 'NONE');

  const [assetType, setAssetType] = useState(initialType);
  const [linkedAccountId, setLinkedAccountId] = useState(initialLinkedId);
  const [name, setName] = useState(editInv ? editInv.name : (initialBank ? initialBank.name : ''));
  const [nameEdited, setNameEdited] = useState(Boolean(editInv));
  const [invested, setInvested] = useState(
    editInv ? String(initialBank ? initialBank.balance : editInv.invested) : (initialBank ? String(initialBank.balance) : '')
  );
  const [currentValue, setCurrentValue] = useState(
    editInv ? String(editInv.currentValue) : (initialBank ? String(initialBank.balance) : '')
  );
  const [currEdited, setCurrEdited] = useState(Boolean(editInv));
  const [interestRate, setInterestRate] = useState(editInv?.interestRate ? String(editInv.interestRate) : '');
  const [compoundingFreq, setCompoundingFreq] = useState(initialFreq);
  const [nextCreditDate, setNextCreditDate] = useState(
    editInv?.nextCreditDate || addDaysISO(todayISO(), 1)
  );
  const [dateEdited, setDateEdited] = useState(Boolean(editInv));

  const isSavings = assetType === 'SAVINGS';
  const selectedBank = isSavings && linkedAccountId ? bankAccounts.find((a) => a.id === linkedAccountId) : null;

  const handleTypeChange = (nextType) => {
    setAssetType(nextType);
    if (!editInv) {
      const nextIsSavings = nextType === 'SAVINGS';
      const nextFreq = nextIsSavings ? 'DAILY' : 'NONE';
      setCompoundingFreq(nextFreq);
      if (!dateEdited) {
        setNextCreditDate(nextIsSavings ? addDaysISO(todayISO(), 1) : todayISO());
      }
      if (nextIsSavings && bankAccounts.length && !linkedAccountId) {
        const b = bankAccounts[0];
        setLinkedAccountId(b.id);
        if (!nameEdited) setName(b.name);
        setInvested(String(b.balance || 0));
      }
    }
  };

  const handleBankChange = (bankId) => {
    setLinkedAccountId(bankId);
    const b = bankAccounts.find((a) => a.id === bankId);
    if (b) {
      if (!nameEdited) setName(b.name);
      setInvested(String(b.balance || 0));
      setCurrentValue(String(b.balance || 0));
    }
  };

  const handleFreqChange = (nextFreq) => {
    setCompoundingFreq(nextFreq);
    if (!editInv && !dateEdited) {
      if (nextFreq === 'DAILY') setNextCreditDate(addDaysISO(todayISO(), 1));
      else if (nextFreq === 'MONTHLY') setNextCreditDate(addFrequencyToDate(todayISO(), 'MONTHLY'));
      else if (nextFreq === 'ANNUALLY') setNextCreditDate(addFrequencyToDate(todayISO(), 'YEARLY'));
      else setNextCreditDate(todayISO());
    }
  };

  const previewPrincipal = isSavings
    ? Number(selectedBank ? selectedBank.balance : invested || 0)
    : Number(currentValue || invested || 0);
  const previewRate = Number(interestRate || 0);
  const showPreview = previewPrincipal > 0 && previewRate > 0 && compoundingFreq !== 'NONE';
  const est = showPreview ? estimateCompoundInterest(previewPrincipal, previewRate, compoundingFreq, nextCreditDate) : null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    const finalLinkedId = isSavings ? linkedAccountId : '';
    const linkedAcc = finalLinkedId ? bankAccounts.find((a) => a.id === finalLinkedId) : null;
    const finalInvested = linkedAcc ? Number(linkedAcc.balance || 0) : Number(invested || 0);
    const finalCurr = (isSavings || linkedAcc) ? finalInvested : Number(currentValue || finalInvested);

    await saveInvestment({
      profile: linkedAcc ? linkedAcc.profile : (vault?.activeProfile !== 'ALL' ? vault?.activeProfile : 'PERSONAL'),
      assetType,
      linkedAccountId: finalLinkedId,
      name: name.trim() || (linkedAcc ? linkedAcc.name : 'Savings'),
      invested: finalInvested,
      currentValue: finalCurr,
      interestRate: Math.max(0, Number(interestRate || 0)),
      compoundingFreq,
      nextCreditDate: nextCreditDate || addDaysISO(todayISO(), 1),
      lastInterestDate: editInv?.lastInterestDate || '',
      updated: todayISO()
    }, editInv?.id || '');
    closeModal();
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-[#F1F5F9]">{editInv ? 'Edit Savings / Investment' : 'Add Savings / Investment'}</h3>
        <button type="button" onClick={closeModal} className="p-1 text-[#94A3B8] hover:text-[#F1F5F9]"><X className="w-4 h-4" /></button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-[10px] text-[#94A3B8] block mb-1">Type</label>
            <SelectField
              value={assetType}
              onChange={handleTypeChange}
              options={ASSET_OPTIONS.map((t) => ({ value: t, label: t === 'SAVINGS' ? 'SAVINGS (Interest)' : t }))}
            />
          </div>
          <div>
            <label className="text-[10px] text-[#94A3B8] block mb-1">Label / Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => { setName(e.target.value); setNameEdited(true); }}
              placeholder="e.g. Daily Savings 5.5%"
              className="w-full h-10 bg-obsidian border border-slate-700/70 rounded-xl px-3 text-xs text-[#F1F5F9] focus:outline-none focus:border-emerald-500/70"
            />
          </div>
        </div>

        {isSavings ? (
          <div>
            <label className="text-[10px] text-[#94A3B8] block mb-1">Bank Account (Uses Current Balance as Principal)</label>
            <SelectField
              value={linkedAccountId}
              onChange={handleBankChange}
              options={[
                ...bankAccounts.map((a) => ({ value: a.id, label: `${a.name} (${formatINR(a.balance)})` })),
                { value: '', label: 'Custom / Standalone Savings' }
              ]}
            />
          </div>
        ) : null}

        <div className={`grid grid-cols-1 ${!isSavings ? 'sm:grid-cols-2' : ''} gap-3`}>
          <div>
            <label className="text-[10px] text-[#94A3B8] block mb-1">
              {selectedBank ? 'Principal (Bank Balance ₹)' : isSavings ? 'Principal Amount (₹)' : 'Principal / Invested (₹)'}
            </label>
            <input
              type="number"
              required
              min="0"
              step="any"
              readOnly={Boolean(selectedBank)}
              value={selectedBank ? String(selectedBank.balance || 0) : invested}
              onChange={(e) => {
                setInvested(e.target.value);
                if (!currEdited) setCurrentValue(e.target.value);
              }}
              className={`w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2 text-xs text-[#F1F5F9] ${selectedBank ? 'opacity-80' : ''}`}
            />
            {selectedBank ? (
              <p className="text-[10px] text-emerald-400/80 mt-1">Auto-taken from bank balance; interest credits directly to this account.</p>
            ) : null}
          </div>

          {!isSavings ? (
            <div>
              <label className="text-[10px] text-[#94A3B8] block mb-1">Current Value (₹)</label>
              <input
                type="number"
                required
                min="0"
                step="any"
                value={currentValue}
                onChange={(e) => { setCurrentValue(e.target.value); setCurrEdited(true); }}
                className="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2 text-xs text-[#F1F5F9]"
              />
            </div>
          ) : null}
        </div>

        <div className="pt-2.5 border-t border-slate-800 space-y-2.5">
          <p className="text-[11px] font-semibold text-emerald-400">Auto Compound Interest</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="text-[10px] text-[#94A3B8] block mb-1">Annual Rate (%)</label>
              <input type="number" min="0" max="100" step="0.01" value={interestRate} onChange={(e) => setInterestRate(e.target.value)} placeholder="e.g. 5.5" className="w-full h-10 bg-obsidian border border-slate-700/70 rounded-xl px-3 text-xs text-[#F1F5F9] focus:outline-none focus:border-emerald-500/70" />
            </div>
            <div>
              <label className="text-[10px] text-[#94A3B8] block mb-1">Frequency</label>
              <SelectField
                value={compoundingFreq}
                onChange={handleFreqChange}
                options={[
                  { value: 'NONE', label: 'Manual' },
                  { value: 'DAILY', label: 'Daily (Next Day)' },
                  { value: 'MONTHLY', label: 'Monthly' },
                  { value: 'ANNUALLY', label: 'Annually' }
                ]}
              />
            </div>
            <div>
              <label className="text-[10px] text-[#94A3B8] block mb-1">Start / Credit Date</label>
              <DateField
                value={nextCreditDate}
                onChange={(v) => { setNextCreditDate(v); setDateEdited(true); }}
                clearable
              />
            </div>
          </div>

          {showPreview && est ? (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[#94A3B8]">Est. Interest Credit</span>
                <span className="font-semibold text-emerald-300 tabular-nums">
                  {compoundingFreq === 'DAILY'
                    ? `${formatINR(est.daily, true)} / day (starts ${nextCreditDate})`
                    : compoundingFreq === 'MONTHLY'
                      ? `${formatINR(est.monthly, true)} / month (starts ${nextCreditDate})`
                      : `${formatINR(est.annual, true)} / year (starts ${nextCreditDate})`}
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] mt-1">
                <span className="text-[#94A3B8]">1-Year Compounded Value</span>
                <span className="font-semibold text-[#F1F5F9] tabular-nums">{formatINR(est.oneYearTotal, true)}</span>
              </div>
            </div>
          ) : null}
        </div>

        <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition">
          Save
        </button>
      </form>
    </div>
  );
}
