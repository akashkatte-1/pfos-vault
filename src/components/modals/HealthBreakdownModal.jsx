import React from 'react';
import { X } from 'lucide-react';
import { useApp } from '../../context/AppContext.jsx';
import { computeMetrics } from '../../utils/finance.js';

export default function HealthBreakdownModal() {
  const { vault, closeModal } = useApp();
  const m = computeMetrics(vault);
  if (!m) return null;
  const b = m.healthBreakdown;

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-[#F1F5F9]">Health Score Breakdown</h3>
        <button type="button" onClick={closeModal} className="p-1 text-[#94A3B8] hover:text-[#F1F5F9]"><X className="w-4 h-4" /></button>
      </div>
      <div className="text-center py-3 mb-4 rounded-xl bg-obsidian border border-slate-800">
        <span className="text-3xl font-bold text-emerald-400 tabular-nums">{m.healthScore}</span>
        <span className="text-xs text-[#94A3B8]"> / 100</span>
      </div>
      <div className="space-y-2 text-xs tabular-nums">
        <div className="flex justify-between p-3 rounded-xl bg-obsidian/70"><span>Savings Rate ({b.savingsRate}%)</span><span className="font-semibold text-emerald-400">{b.savingsPts} / 25</span></div>
        <div className="flex justify-between p-3 rounded-xl bg-obsidian/70"><span>Credit Utilization ({Math.round(m.creditUtilization)}%)</span><span className="font-semibold text-emerald-400">{b.creditPts} / 20</span></div>
        <div className="flex justify-between p-3 rounded-xl bg-obsidian/70"><span>Emergency Reserve</span><span className="font-semibold text-amber-400">{b.emergencyPts} / 25</span></div>
        <div className="flex justify-between p-3 rounded-xl bg-obsidian/70"><span>Debt-to-Income Ratio</span><span className="font-semibold text-sky-400">{b.debtPts} / 15</span></div>
        <div className="flex justify-between p-3 rounded-xl bg-obsidian/70"><span>Payment Discipline</span><span className="font-semibold text-emerald-400">{b.disciplinePts} / 15</span></div>
      </div>
    </div>
  );
}
