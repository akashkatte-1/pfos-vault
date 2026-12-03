import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../../context/AppContext.jsx';
import { parseBankSms } from '../../utils/parsers.js';

export default function SmsModal() {
  const { vault, addOrUpdateTransaction, closeModal, showToast } = useApp();
  const [raw, setRaw] = useState('');

  const handleExtract = async () => {
    const parsed = parseBankSms(vault?.accounts || [], raw);
    if (parsed.error) return showToast(parsed.error, parsed.error.includes('OTP') ? 'info' : 'error');
    await addOrUpdateTransaction(parsed);
    closeModal();
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-[#F1F5F9]">Parse Bank SMS</h3>
        <button type="button" onClick={closeModal} className="p-1 text-[#94A3B8] hover:text-[#F1F5F9]"><X className="w-4 h-4" /></button>
      </div>
      <textarea
        rows={3}
        value={raw}
        onChange={(e) => setRaw(e.target.value)}
        placeholder="Paste bank or UPI transaction SMS..."
        className="w-full bg-obsidian border border-slate-700 rounded-xl p-3 text-xs text-[#F1F5F9] mb-3"
      />
      <button type="button" onClick={handleExtract} className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs">
        Extract &amp; Save
      </button>
    </div>
  );
}
