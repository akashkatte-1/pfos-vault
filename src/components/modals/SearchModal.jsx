import React, { useState, useMemo } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../../context/AppContext.jsx';
import { formatINR } from '../../utils/format.js';

export default function SearchModal() {
  const { vault, openModal, closeModal } = useApp();
  const [query, setQuery] = useState('');

  const hits = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !vault) return [];
    const list = [];
    (vault.transactions || []).forEach((t) => {
      if (`${t.merchant} ${t.category} ${t.method} ${t.notes} ${t.type} ${t.amount}`.toLowerCase().includes(q)) {
        list.push({ tag: t.type, title: t.merchant || t.category, sub: `${t.date} · ${t.method}`, val: formatINR(t.amount), onClick: () => openModal('TRANSACTION', { editTx: t }) });
      }
    });
    (vault.accounts || []).forEach((a) => {
      if (`${a.name} ${a.bankName} ${a.type}`.toLowerCase().includes(q)) {
        list.push({ tag: 'ACCOUNT', title: a.name, sub: a.bankName || a.type, val: formatINR(a.balance), onClick: () => openModal('ACCOUNT_DETAILS', { accountId: a.id }) });
      }
    });
    (vault.loans || []).forEach((l) => {
      if (`${l.person} ${l.direction} ${l.notes}`.toLowerCase().includes(q)) {
        list.push({ tag: 'LOAN', title: `${l.person} (${l.direction})`, sub: `Principal ${formatINR(l.principal)}`, val: formatINR(l.outstanding), onClick: () => openModal('LOAN', { editLoan: l }) });
      }
    });
    (vault.obligations || []).forEach((o) => {
      if (`${o.title} ${o.kind}`.toLowerCase().includes(q)) {
        list.push({ tag: o.kind, title: o.title, sub: `Due day ${o.dueDay}`, val: formatINR(o.amount), onClick: () => openModal('OBLIGATION', { editOb: o }) });
      }
    });
    (vault.investments || []).forEach((i) => {
      if (`${i.name} ${i.assetType}`.toLowerCase().includes(q)) {
        list.push({ tag: i.assetType, title: i.name, sub: i.interestRate ? `${i.interestRate}% ${i.compoundingFreq}` : 'Investment', val: formatINR(i.currentValue), onClick: () => openModal('INVESTMENT', { editInv: i }) });
      }
    });
    return list.slice(0, 20);
  }, [query, vault, openModal]);

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-[#F1F5F9]">Search</h3>
        <button type="button" onClick={closeModal} className="p-1 text-[#94A3B8] hover:text-[#F1F5F9]"><X className="w-4 h-4" /></button>
      </div>
      <input
        type="text"
        autoFocus
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search transactions, accounts, loans, bills, savings..."
        className="w-full bg-obsidian border border-slate-700 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-xs text-[#F1F5F9] placeholder-[#94A3B8] focus:outline-none mb-3"
      />
      <div className="space-y-2 max-h-[55vh] overflow-y-auto text-xs text-[#94A3B8]">
        {!query.trim() ? (
          <p className="py-4 text-center">Type a keyword to search across all your records.</p>
        ) : hits.length ? (
          hits.map((h, idx) => (
            <div
              key={idx}
              onClick={h.onClick}
              className="cursor-pointer p-3 rounded-xl bg-obsidian hover:bg-slate-800 border border-slate-800 flex items-center justify-between gap-2 transition"
            >
              <div className="min-w-0">
                <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-slate-800 text-emerald-300 mr-1.5">{h.tag}</span>
                <span className="text-xs font-semibold text-[#F1F5F9]">{h.title}</span>
                <p className="text-[11px] text-[#94A3B8] mt-0.5 truncate">{h.sub}</p>
              </div>
              <span className="text-xs font-semibold text-slate-200 tabular-nums shrink-0">{h.val}</span>
            </div>
          ))
        ) : (
          <p className="py-6 text-center">No matches found.</p>
        )}
      </div>
    </div>
  );
}
