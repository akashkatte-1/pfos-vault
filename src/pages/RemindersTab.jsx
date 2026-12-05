import React, { useState } from 'react';
import { BellOff } from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { getActiveReminders } from '../utils/finance.js';
import SectionHeader from '../components/ui/SectionHeader.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';
import { PrimaryButton } from '../components/ui/Buttons.jsx';

export default function RemindersTab() {
  const { vault, completeDailyReview, dismissReminderForToday, saveNotificationSettings, openModal, setActiveTab } = useApp();
  const ns = vault?.notificationSettings || {
    dailyReviewEnabled: true,
    dailyReviewTime: '21:00',
    creditCardDueEnabled: true,
    creditCardStatementEnabled: true
  };

  const [dailyReviewEnabled, setDailyReviewEnabled] = useState(Boolean(ns.dailyReviewEnabled));
  const [dailyReviewTime, setDailyReviewTime] = useState(ns.dailyReviewTime || '21:00');
  const [creditCardDueEnabled, setCreditCardDueEnabled] = useState(Boolean(ns.creditCardDueEnabled));
  const [creditCardStatementEnabled, setCreditCardStatementEnabled] = useState(Boolean(ns.creditCardStatementEnabled));

  if (!vault) return null;
  const reminders = getActiveReminders(vault);

  const handleAction = (act) => {
    if (act.type === 'COMPLETE_REVIEW') completeDailyReview();
    else if (act.type === 'ADD_EXPENSE') openModal('TRANSACTION', { defaultType: 'EXPENSE' });
    else if (act.type === 'DISMISS') dismissReminderForToday(act.id);
    else if (act.type === 'PAY_CARD') openModal('TRANSACTION', { defaultType: 'TRANSFER', preselectAccId: act.cardId });
    else if (act.type === 'GO_ACCOUNTS') setActiveTab('accounts');
  };

  const handleSave = async (e) => {
    e.preventDefault();
    await saveNotificationSettings({
      dailyReviewEnabled,
      dailyReviewTime: dailyReviewTime || '21:00',
      creditCardDueEnabled,
      creditCardStatementEnabled
    });
  };

  return (
    <div className="space-y-5 animate-fade-up">
      <div className="space-y-3">
        <SectionHeader title="Active Reminders" subtitle="Daily expense review & credit card due/statement alerts" />
        {reminders.length ? reminders.map((r) => (
          <div key={r.id} className={`kosh-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${r.severity === 'danger' ? 'border-rose-500/40' : r.severity === 'warning' ? 'border-amber-500/35' : ''}`}>
            <div>
              <span className={`text-[10px] font-semibold uppercase tracking-wider ${r.severity === 'danger' ? 'text-rose-400' : r.severity === 'warning' ? 'text-amber-300' : 'text-emerald-400'}`}>{r.tag}</span>
              <h4 className="text-sm font-semibold text-[#F1F5F9] mt-0.5">{r.title}</h4>
              <p className="text-xs text-[#94A3B8] mt-0.5">{r.body}</p>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              {r.actions.map((act) => (
                <button key={act.label} type="button" onClick={() => handleAction(act)} className="px-3 py-1.5 rounded-xl bg-obsidian hover:bg-slate-800 border border-slate-700 text-xs font-medium text-emerald-300 transition">
                  {act.label}
                </button>
              ))}
            </div>
          </div>
        )) : <EmptyState icon={BellOff} title="No active reminders today" description="You are all caught up on expense reviews and card bills." />}
      </div>

      <form onSubmit={handleSave} className="kosh-card p-5 space-y-4">
        <h3 className="text-sm font-semibold text-[#F1F5F9]">Reminder Preferences</h3>
        <div className="space-y-3">
          <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-obsidian/70 border border-slate-800 cursor-pointer">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-[#F1F5F9]">End-of-Day Expense Review</p>
              <p className="text-[11px] text-[#94A3B8]">Reminds you once per day to verify all expenses are logged</p>
            </div>
            <input type="checkbox" checked={dailyReviewEnabled} onChange={(e) => setDailyReviewEnabled(e.target.checked)} className="w-5 h-5 accent-teal-400 shrink-0" />
          </label>

          <div className="p-3.5 rounded-xl bg-obsidian/70 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-[#F1F5F9]">Daily Review Time</p>
              <p className="text-[11px] text-[#94A3B8]">Preferred end-of-day time</p>
            </div>
            <input type="time" value={dailyReviewTime} onChange={(e) => setDailyReviewTime(e.target.value)} className="bg-card border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-[#F1F5F9] shrink-0" />
          </div>

          <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-obsidian/70 border border-slate-800 cursor-pointer">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-[#F1F5F9]">Credit Card Due Date Reminders</p>
              <p className="text-[11px] text-[#94A3B8]">Alerts when a card with an unpaid balance is due within 7 days (configurable per card)</p>
            </div>
            <input type="checkbox" checked={creditCardDueEnabled} onChange={(e) => setCreditCardDueEnabled(e.target.checked)} className="w-5 h-5 accent-teal-400 shrink-0" />
          </label>

          <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-obsidian/70 border border-slate-800 cursor-pointer">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-[#F1F5F9]">Credit Card Statement Date Reminders</p>
              <p className="text-[11px] text-[#94A3B8]">Alerts up to 7 days before your statement date (enable per card in Accounts)</p>
            </div>
            <input type="checkbox" checked={creditCardStatementEnabled} onChange={(e) => setCreditCardStatementEnabled(e.target.checked)} className="w-5 h-5 accent-teal-400 shrink-0" />
          </label>
        </div>
        <PrimaryButton type="submit">Save Preferences</PrimaryButton>
      </form>
    </div>
  );
}
