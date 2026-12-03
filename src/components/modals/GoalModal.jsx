import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../../context/AppContext.jsx';

export default function GoalModal({ editGl = null }) {
  const { saveGoal, closeModal } = useApp();
  const [title, setTitle] = useState(editGl?.title || '');
  const [target, setTarget] = useState(editGl ? String(editGl.target) : '');
  const [saved, setSaved] = useState(editGl ? String(editGl.saved) : '0');

  const handleSubmit = async (e) => {
    e.preventDefault();
    await saveGoal({ title, target: Number(target), saved: Number(saved || 0) }, editGl?.id || '');
    closeModal();
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-[#F1F5F9]">{editGl ? 'Edit Goal' : 'Add Goal'}</h3>
        <button type="button" onClick={closeModal} className="p-1 text-[#94A3B8] hover:text-[#F1F5F9]"><X className="w-4 h-4" /></button>
      </div>
      <form onSubmit={handleSubmit} className="space-y-3">
        <input type="text" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Goal Title" className="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-[#F1F5F9]" />
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-[10px] text-[#94A3B8]">Target (₹)</label>
            <input type="number" required min="100" value={target} onChange={(e) => setTarget(e.target.value)} className="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2 text-xs text-[#F1F5F9]" />
          </div>
          <div>
            <label className="text-[10px] text-[#94A3B8]">Saved (₹)</label>
            <input type="number" min="0" value={saved} onChange={(e) => setSaved(e.target.value)} className="w-full bg-obsidian border border-slate-700 rounded-xl px-3 py-2 text-xs text-[#F1F5F9]" />
          </div>
        </div>
        <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs">Save Goal</button>
      </form>
    </div>
  );
}
