import React, { useState, useMemo } from 'react';
import { X, Mic } from 'lucide-react';
import { useApp } from '../../context/AppContext.jsx';
import { formatINR, todayISO } from '../../utils/format.js';
import { parseVoiceCommand } from '../../utils/parsers.js';
import { getAllExpenseCategories, INCOME_CATEGORIES, TRANSFER_CATEGORIES } from '../../utils/finance.js';
import SelectField from '../ui/SelectField.jsx';

export default function VoiceModal() {
  const { vault, addOrUpdateTransaction, closeModal, showToast } = useApp();
  const accounts = (vault?.accounts || []).filter((a) => a.type !== 'DEBIT_CARD');

  const [text, setText] = useState('');
  const [listening, setListening] = useState(false);
  const [overrideType, setOverrideType] = useState('');
  const [overrideAccount, setOverrideAccount] = useState('');
  const [overrideToAccount, setOverrideToAccount] = useState('');
  const [overrideMethod, setOverrideMethod] = useState('');
  const [overrideCategory, setOverrideCategory] = useState('');
  const [customCategory, setCustomCategory] = useState('');

  const parsed = useMemo(() => parseVoiceCommand(vault?.accounts || [], text), [vault, text]);
  const type = overrideType || parsed.type;
  const accountId = overrideAccount || parsed.accountId;
  const toAccountId = overrideToAccount || parsed.toAccountId;
  const method = overrideMethod || parsed.method;
  const category = overrideCategory || parsed.category;

  const categories = type === 'INCOME'
    ? INCOME_CATEGORIES
    : type === 'TRANSFER'
      ? TRANSFER_CATEGORIES
      : getAllExpenseCategories(vault, category);

  const startSpeech = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return showToast('Speech recognition is not supported in this browser.', 'warning');
    const rec = new SR();
    rec.lang = 'en-IN';
    setListening(true);
    rec.onresult = (ev) => {
      setText(ev.results[0][0].transcript);
      setOverrideType(''); setOverrideAccount(''); setOverrideToAccount(''); setOverrideMethod(''); setOverrideCategory('');
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => { setListening(false); showToast('Speech capture failed.', 'error'); };
    rec.start();
  };

  const handleSave = async () => {
    if (!parsed.amount || parsed.amount <= 0) return showToast('Could not detect an amount.', 'error');
    if (type === 'TRANSFER' && accountId === toAccountId) return showToast('Select two different accounts.', 'warning');
    const now = new Date();
    await addOrUpdateTransaction({
      type,
      amount: parsed.amount,
      accountId,
      toAccountId: type === 'TRANSFER' ? toAccountId : null,
      category,
      customCategory: type === 'EXPENSE' && category === 'Other' ? customCategory.trim() : '',
      merchant: text.trim(),
      method,
      upiApp: parsed.upiApp || '',
      date: todayISO(),
      time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
      source: 'VOICE'
    });
    closeModal();
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-[#F1F5F9]">Voice Entry</h3>
        <button type="button" onClick={closeModal} className="p-1 text-[#94A3B8] hover:text-[#F1F5F9]"><X className="w-4 h-4" /></button>
      </div>
      <p className="text-xs text-[#94A3B8] mb-3">
        Say or type: <em>&ldquo;Paid 250 for lunch via GPay from HDFC&rdquo;</em> or <em>&ldquo;Transferred 2000 from SBI to Cash&rdquo;</em>
      </p>
      <div className="flex gap-2 mb-3">
        <input
          type="text"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setOverrideType(''); setOverrideAccount(''); setOverrideToAccount(''); setOverrideMethod(''); setOverrideCategory('');
          }}
          placeholder="Type or tap mic..."
          className="flex-1 bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-[#F1F5F9]"
        />
        <button
          type="button"
          onClick={startSpeech}
          className={`px-3 rounded-xl border transition ${listening ? 'bg-rose-500/20 border-rose-500 text-rose-300' : 'bg-violet-500/15 border-violet-500/30 text-violet-300'}`}
          title="Speak"
        >
          <Mic className="w-4 h-4" />
        </button>
      </div>

      {text.trim() ? (
        <div className="p-3.5 rounded-xl bg-obsidian border border-slate-800 space-y-2.5 text-xs mb-3">
          <div className="flex items-center justify-between">
            <span className="text-[#94A3B8]">Detected Amount</span>
            <span className={`font-bold tabular-nums ${parsed.amount > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {parsed.amount > 0 ? formatINR(parsed.amount) : 'Not detected'}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="text-[10px] text-slate-500 block mb-1">Type</label>
              <SelectField size="sm" surface="card" value={type} onChange={setOverrideType} options={['EXPENSE', 'INCOME', 'TRANSFER']} />
            </div>
            <div>
              <label className="text-[10px] text-slate-500 block mb-1">Method</label>
              <SelectField size="sm" surface="card" value={method} onChange={setOverrideMethod} options={['UPI', 'CASH', 'CARD', 'NETBANKING', 'AUTO']} />
            </div>
            <div>
              <label className="text-[10px] text-slate-500 block mb-1">{type === 'TRANSFER' ? 'From Account' : 'Account'}</label>
              <SelectField size="sm" surface="card" value={accountId} onChange={setOverrideAccount} options={accounts.map((a) => ({ value: a.id, label: a.name }))} />
            </div>
            {type === 'TRANSFER' ? (
              <div>
                <label className="text-[10px] text-slate-500 block mb-1">To Account</label>
                <SelectField size="sm" surface="card" value={toAccountId} onChange={setOverrideToAccount} options={accounts.map((a) => ({ value: a.id, label: a.name }))} />
              </div>
            ) : (
              <div>
                <label className="text-[10px] text-slate-500 block mb-1">Category</label>
                <SelectField
                  size="sm"
                  surface="card"
                  value={category}
                  onChange={setOverrideCategory}
                  options={categories.map((c) => ({ value: c, label: c === 'Other' && type === 'EXPENSE' ? 'Other (+ New)' : c }))}
                />
              </div>
            )}
          </div>
          {type === 'EXPENSE' && category === 'Other' ? (
            <input type="text" value={customCategory} onChange={(e) => setCustomCategory(e.target.value)} placeholder="New category name" className="w-full bg-card border border-emerald-500/40 rounded-lg px-2.5 py-1.5 text-[11px] text-[#F1F5F9]" />
          ) : null}
        </div>
      ) : null}

      <button type="button" onClick={handleSave} className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs">
        Parse &amp; Save
      </button>
    </div>
  );
}
