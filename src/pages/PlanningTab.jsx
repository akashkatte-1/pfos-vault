import React, { useState } from 'react';
import {
  Landmark, Repeat, CalendarDays, Target, TrendingUp, HandCoins, CalendarClock,
  Plus, Play, RefreshCw, ChevronLeft, ChevronRight, Pencil, Trash2, Receipt, PieChart
} from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import {
  formatINR, todayISO, addDaysISO, daysInYearMonth, getEffectiveDayInMonth
} from '../utils/format.js';
import {
  byProfile, estimateCompoundInterest, getInterestPeriodLabel, getNextInterestCreditDate
} from '../utils/finance.js';
import SectionHeader from '../components/ui/SectionHeader.jsx';
import SummaryCard from '../components/ui/SummaryCard.jsx';
import ProgressCard from '../components/ui/ProgressCard.jsx';
import ProgressRing from '../components/ui/ProgressRing.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';
import { PrimaryButton, SecondaryButton } from '../components/ui/Buttons.jsx';

const SUB_TABS = [
  { id: 'loans', label: 'Loans & EMIs', icon: Landmark, span: 'col-span-2 sm:col-span-1' },
  { id: 'recurring', label: 'Recurring', icon: Repeat, span: 'col-span-2 sm:col-span-1' },
  { id: 'bills', label: 'Bills & Calendar', icon: CalendarDays, span: 'col-span-2 sm:col-span-1' },
  { id: 'budgets', label: 'Budgets & Goals', icon: Target, span: 'col-span-3 sm:col-span-1' },
  { id: 'investments', label: 'Savings & Invest', icon: TrendingUp, span: 'col-span-3 sm:col-span-1' }
];

export default function PlanningTab() {
  const { planningSubTab, setPlanningSubTab } = useApp();

  return (
    <div className="space-y-4 animate-fade-up">
      <div className="grid grid-cols-6 sm:grid-cols-5 gap-1.5 sm:gap-2">
        {SUB_TABS.map((s) => {
          const Icon = s.icon;
          const active = planningSubTab === s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setPlanningSubTab(s.id)}
              className={`${s.span} px-2.5 py-2.5 rounded-xl text-[11px] sm:text-xs font-semibold border transition flex items-center justify-center gap-1.5 text-center leading-tight ${
                active
                  ? 'bg-emerald-500 text-slate-950 border-emerald-500 shadow-sm shadow-emerald-500/20'
                  : 'bg-card border-slate-700/50 text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-slate-800/80'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{s.label}</span>
            </button>
          );
        })}
      </div>

      {planningSubTab === 'loans' ? <LoansEmisSubTab /> : null}
      {planningSubTab === 'recurring' ? <RecurringSubTab /> : null}
      {planningSubTab === 'bills' ? <BillsCalendarSubTab /> : null}
      {planningSubTab === 'budgets' ? <BudgetsGoalsSubTab /> : null}
      {planningSubTab === 'investments' ? <InvestmentsSubTab /> : null}
    </div>
  );
}

function LoansEmisSubTab() {
  const { vault, openModal, deleteLoan, payObligation, deleteObligation } = useApp();
  const loans = byProfile(vault, vault.loans);
  const emis = byProfile(vault, vault.obligations).filter((o) => o.kind === 'EMI');
  const totalLent = loans.filter((l) => l.direction === 'LENT').reduce((s, l) => s + Number(l.outstanding || 0), 0);
  const totalBorrowed = loans.filter((l) => l.direction === 'BORROWED').reduce((s, l) => s + Number(l.outstanding || 0), 0);
  const totalEmis = emis.reduce((s, e) => s + Number(e.amount || 0), 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <SummaryCard label="Money Lent" icon={HandCoins} iconTone="bg-emerald-500/15 text-emerald-400" value={<p className="text-base sm:text-lg font-bold text-emerald-400 tabular-nums">{formatINR(totalLent)}</p>} />
        <SummaryCard label="Money Borrowed" icon={Landmark} iconTone="bg-rose-500/15 text-rose-400" value={<p className="text-base sm:text-lg font-bold text-rose-400 tabular-nums">{formatINR(totalBorrowed)}</p>} />
        <SummaryCard label="Monthly EMIs" icon={CalendarClock} iconTone="bg-amber-500/15 text-amber-400" className="col-span-2 sm:col-span-1" value={<p className="text-base sm:text-lg font-bold text-[#F1F5F9] tabular-nums">{formatINR(totalEmis)}</p>} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="kosh-card p-4 sm:p-5 space-y-4">
          <SectionHeader title="Active Loans" action={<PrimaryButton icon={Plus} onClick={() => openModal('LOAN')}>Add Loan</PrimaryButton>} />
          <div className="space-y-3">
            {loans.length ? loans.map((l) => {
              const paidSoFar = Math.max(0, Number(l.principal || 0) - Number(l.outstanding || 0));
              const paidPct = l.principal > 0 ? Math.min(100, Math.round((paidSoFar / l.principal) * 100)) : 0;
              return (
                <ProgressCard
                  key={l.id}
                  title={l.person}
                  badge={<span className={`text-[9px] font-semibold px-1.5 py-0.5 rounded-full ${l.direction === 'LENT' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'}`}>{l.direction}</span>}
                  subtitle={`${l.dueDate ? `Due ${l.dueDate} · ` : ''}Principal ${formatINR(l.principal)}`}
                  rightTop={<p className={`text-sm font-bold ${l.direction === 'LENT' ? 'text-emerald-400' : 'text-[#F1F5F9]'}`}>{formatINR(l.outstanding)}</p>}
                  ring={<ProgressRing pct={paidPct} size={44} stroke={4} color={l.direction === 'LENT' ? '#00D6A0' : '#38bdf8'} />}
                  pct={paidPct}
                  barColor={l.direction === 'LENT' ? 'bg-emerald-500' : 'bg-sky-500'}
                  actions={
                    <>
                      {l.outstanding > 0 ? (
                        <button type="button" onClick={() => openModal('SETTLE_LOAN', { loanId: l.id })} className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 text-[11px] font-semibold transition">Record Pay</button>
                      ) : <span className="text-[10px] text-emerald-400 font-medium mr-auto">Settled</span>}
                      <button type="button" onClick={() => openModal('LOAN', { editLoan: l })} className="p-1.5 rounded-lg text-[#94A3B8] hover:text-sky-400"><Pencil className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => deleteLoan(l.id)} className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400"><Trash2 className="w-3.5 h-3.5" /></button>
                    </>
                  }
                />
              );
            }) : <EmptyState icon={Landmark} title="No loans recorded" description="Track money lent or borrowed with settlement history." />}
          </div>
        </div>

        <div className="kosh-card p-4 sm:p-5 space-y-4">
          <SectionHeader title={`Active EMIs (${emis.length})`} action={<SecondaryButton icon={Plus} onClick={() => openModal('OBLIGATION', { defaultKind: 'EMI' })}>Add EMI</SecondaryButton>} />
          <div className="space-y-2.5">
            {emis.length ? emis.map((e) => (
              <div key={e.id} className="p-3.5 rounded-2xl bg-obsidian/70 border border-slate-800/90 flex items-center justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0"><CalendarClock className="w-4 h-4" /></span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#F1F5F9] truncate">{e.title}</p>
                    <p className="text-[11px] text-[#94A3B8] mt-0.5 tabular-nums">{formatINR(e.amount)} / mo · Day {e.dueDay}{e.remainingMonths ? ` · ${e.remainingMonths}m left` : ''}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {e.paidThisMonth ? <span className="text-[10px] px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-400 font-semibold">Paid</span> : <button type="button" onClick={() => payObligation(e.id)} className="px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-semibold">Pay</button>}
                  <button type="button" onClick={() => openModal('OBLIGATION', { editOb: e })} className="p-1.5 rounded-lg text-[#94A3B8] hover:text-sky-400"><Pencil className="w-3.5 h-3.5" /></button>
                  <button type="button" onClick={() => deleteObligation(e.id)} className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              </div>
            )) : <EmptyState icon={CalendarClock} title="No EMIs configured" description="Add monthly EMIs to get reminders and track tenure." />}
          </div>
        </div>
      </div>
    </div>
  );
}

function RecurringSubTab() {
  const { vault, runDueRecurringNow, runRecurringNow, toggleRecurringActive, deleteRecurring, openModal } = useApp();
  const rules = byProfile(vault, vault.recurringRules || []);
  return (
    <div className="kosh-card p-4 sm:p-5 space-y-4">
      <SectionHeader
        title="Recurring Transactions"
        subtitle="Automated Daily, Weekly, Monthly, Quarterly, or Yearly entries"
        action={
          <>
            <SecondaryButton icon={Play} onClick={runDueRecurringNow}>Run Due</SecondaryButton>
            <PrimaryButton icon={Plus} onClick={() => openModal('RECURRING')}>Add Rule</PrimaryButton>
          </>
        }
      />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {rules.length ? rules.map((r) => {
          const acc = (vault.accounts || []).find((a) => a.id === r.accountId);
          return (
            <div key={r.id} className={`p-4 rounded-xl bg-obsidian/70 border ${r.active ? 'border-slate-800/90' : 'border-slate-800/40 opacity-60'} flex flex-col justify-between gap-3`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${r.type === 'INCOME' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'}`}>{r.frequency}</span>
                    <span className="text-xs font-semibold text-[#F1F5F9]">{r.title}</span>
                  </div>
                  <p className="text-[11px] text-[#94A3B8] mt-1">Next: {r.nextRunDate} · {acc ? acc.name : 'Account'}</p>
                </div>
                <span className={`text-sm font-bold tabular-nums ${r.type === 'INCOME' ? 'text-emerald-400' : 'text-rose-400'}`}>{formatINR(r.amount)}</span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                <div className="flex gap-1.5">
                  <button type="button" onClick={() => runRecurringNow(r.id)} className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 text-[11px] font-semibold">Run Now</button>
                  <button type="button" onClick={() => toggleRecurringActive(r.id)} className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-300 text-[11px] font-medium">{r.active ? 'Pause' : 'Resume'}</button>
                </div>
                <div className="flex gap-1">
                  <button type="button" onClick={() => openModal('RECURRING', { editRule: r })} className="p-1.5 rounded-lg text-[#94A3B8] hover:text-sky-400"><Pencil className="w-3.5 h-3.5" /></button>
                  <button type="button" onClick={() => deleteRecurring(r.id)} className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              </div>
            </div>
          );
        }) : <div className="col-span-2"><EmptyState icon={Repeat} title="No recurring rules" description="Automate salary credits, rent, or SIP entries." /></div>}
      </div>
    </div>
  );
}

function BillsCalendarSubTab() {
  const { vault, payObligation, deleteObligation, openModal } = useApp();
  const [calDate, setCalDate] = useState(() => new Date());
  const [selectedDay, setSelectedDay] = useState(() => new Date().getDate());

  const obs = byProfile(vault, vault.obligations);
  const billsSubs = obs.filter((o) => o.kind !== 'EMI');
  const ccs = byProfile(vault, vault.accounts).filter((a) => a.type === 'CREDIT_CARD');

  const year = calDate.getFullYear();
  const month = calDate.getMonth();
  const monthName = calDate.toLocaleString('en-IN', { month: 'long', year: 'numeric' });
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = daysInYearMonth(year, month);
  const activeDay = Math.min(Math.max(1, selectedDay), daysInMonth);

  const dayEvents = {};
  obs.forEach((o) => {
    const eff = getEffectiveDayInMonth(year, month, o.dueDay || 1);
    (dayEvents[eff] = dayEvents[eff] || []).push({ title: o.title, amount: o.amount, kind: o.kind, paid: o.paidThisMonth, rawDay: o.dueDay });
  });
  ccs.forEach((c) => {
    const effDue = getEffectiveDayInMonth(year, month, c.dueDay || 5);
    (dayEvents[effDue] = dayEvents[effDue] || []).push({ title: `${c.name} Due`, amount: c.balance, kind: 'CARD DUE', paid: c.balance <= 0, rawDay: c.dueDay || 5 });
    const effStmt = getEffectiveDayInMonth(year, month, c.statementDay || 15);
    (dayEvents[effStmt] = dayEvents[effStmt] || []).push({ title: `${c.name} Statement`, amount: c.balance, kind: 'STATEMENT', paid: true, isStatement: true, rawDay: c.statementDay || 15 });
  });

  const shiftMonth = (delta) => {
    const next = new Date(year, month + delta, 1);
    const maxD = daysInYearMonth(next.getFullYear(), next.getMonth());
    setCalDate(next);
    if (selectedDay > maxD) setSelectedDay(maxD);
  };

  const resetToday = () => {
    const now = new Date();
    setCalDate(now);
    setSelectedDay(now.getDate());
  };

  const selEvents = dayEvents[activeDay] || [];
  const todayStr = todayISO();

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div className="kosh-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-sm font-semibold text-[#F1F5F9]">{monthName}</h3>
            <p className="text-[11px] text-[#94A3B8] mt-0.5">{daysInMonth} days · Due &amp; Statement dates</p>
          </div>
          <div className="inline-flex items-center bg-obsidian border border-slate-800 rounded-xl p-0.5 gap-0.5">
            <button type="button" onClick={() => shiftMonth(-1)} className="w-8 h-8 rounded-lg hover:bg-slate-800 text-slate-300 flex items-center justify-center transition" title="Previous Month"><ChevronLeft className="w-4 h-4" /></button>
            <button type="button" onClick={resetToday} className="h-8 px-3 rounded-lg hover:bg-slate-800 text-[11px] font-semibold text-emerald-400 transition">Today</button>
            <button type="button" onClick={() => shiftMonth(1)} className="w-8 h-8 rounded-lg hover:bg-slate-800 text-slate-300 flex items-center justify-center transition" title="Next Month"><ChevronRight className="w-4 h-4" /></button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold text-[#94A3B8] mb-2">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <span key={d} className="py-1">{d}</span>)}
        </div>
        <div className="grid grid-cols-7 gap-1.5">
          {Array.from({ length: firstDay }).map((_, idx) => <div key={`e_${idx}`} className="h-11" />)}
          {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((d) => {
            const evs = dayEvents[d] || [];
            const hasEv = evs.length > 0;
            const isSel = d === activeDay;
            const cellISO = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            const isTodayCell = cellISO === todayStr;
            const hasDue = evs.some((ev) => !ev.isStatement);
            const hasStmtOnly = hasEv && !hasDue;
            const dotCls = isSel ? 'bg-slate-950' : hasDue ? 'bg-amber-400' : 'bg-sky-400';
            const cellCls = isSel
              ? 'bg-emerald-500 text-slate-950 font-bold shadow-md shadow-emerald-500/20 border border-emerald-400'
              : hasDue
                ? 'bg-amber-500/15 text-amber-300 border border-amber-500/35 hover:bg-amber-500/20'
                : hasStmtOnly
                  ? 'bg-sky-500/15 text-sky-300 border border-sky-500/35 hover:bg-sky-500/20'
                  : 'bg-obsidian/70 border border-slate-800/70 text-slate-300 hover:bg-slate-800/80 hover:border-slate-700';
            const todayRing = isTodayCell && !isSel ? 'ring-1 ring-emerald-400/60' : '';
            return (
              <button key={d} type="button" onClick={() => setSelectedDay(d)} className={`h-11 rounded-xl flex flex-col items-center justify-center text-xs font-medium tabular-nums transition ${cellCls} ${todayRing}`}>
                <span>{d}</span>
                {hasEv ? <span className={`w-1.5 h-1.5 rounded-full ${dotCls} mt-0.5`} /> : null}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-4 mt-3.5 text-[11px] text-[#94A3B8]">
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-amber-400" />Due / Bill</span>
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-sky-400" />Card Statement</span>
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-emerald-400" />Selected / Today</span>
        </div>

        <div className="mt-3.5 pt-3 border-t border-slate-800/90">
          <p className="text-xs font-semibold text-slate-200 mb-2">Scheduled for Day {activeDay}</p>
          {selEvents.length ? (
            <div className="space-y-1.5">
              {selEvents.map((ev, idx) => (
                <div key={idx} className="flex items-center justify-between px-3 py-2 rounded-xl bg-obsidian/70 border border-slate-800/80 text-xs">
                  <span className="text-slate-200 truncate pr-2">
                    {ev.title} <span className="text-[10px] text-[#94A3B8]">({ev.kind}{ev.rawDay && ev.rawDay > daysInMonth ? ` · adjusted from ${ev.rawDay}` : ''})</span>
                  </span>
                  <span className={`font-semibold tabular-nums shrink-0 ${ev.isStatement ? 'text-sky-400' : ev.paid ? 'text-emerald-400' : 'text-rose-400'}`}>{formatINR(ev.amount)}</span>
                </div>
              ))}
            </div>
          ) : <p className="text-xs text-[#94A3B8]">No payments scheduled.</p>}
        </div>
      </div>

      <div className="kosh-card p-4 sm:p-5 space-y-3">
        <SectionHeader title="Bills, Rent & Subscriptions" action={<PrimaryButton icon={Plus} onClick={() => openModal('OBLIGATION', { defaultKind: 'BILL' })}>Add Bill</PrimaryButton>} />
        <div className="space-y-2">
          {billsSubs.length ? billsSubs.map((b) => (
            <div key={b.id} className="p-3 rounded-xl bg-obsidian/70 border border-slate-800/90 flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-[#F1F5F9]">{b.title}</p>
                <p className="text-[11px] text-[#94A3B8]">{b.kind} · Day {b.dueDay}</p>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold tabular-nums text-slate-200 mr-1">{formatINR(b.amount)}</span>
                {b.paidThisMonth ? <span className="text-[10px] px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-400 font-semibold">Paid</span> : <button type="button" onClick={() => payObligation(b.id)} className="px-2 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 text-[11px] font-semibold">Pay</button>}
                <button type="button" onClick={() => openModal('OBLIGATION', { editOb: b })} className="p-1.5 rounded-lg text-[#94A3B8] hover:text-sky-400"><Pencil className="w-3.5 h-3.5" /></button>
                <button type="button" onClick={() => deleteObligation(b.id)} className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            </div>
          )) : <EmptyState icon={Receipt} title="No bills or subscriptions" description="Add rent, utility bills, or subscriptions to see them on your calendar." />}
        </div>
      </div>
    </div>
  );
}

function BudgetsGoalsSubTab() {
  const { vault, openModal, deleteBudget, contributeGoal, deleteGoal } = useApp();
  const budgets = byProfile(vault, vault.budgets);
  const goals = byProfile(vault, vault.goals);
  const nowPrefix = todayISO().slice(0, 7);
  const monthExpenses = byProfile(vault, vault.transactions).filter((t) => t.type === 'EXPENSE' && (t.date || '').startsWith(nowPrefix));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div className="kosh-card p-4 sm:p-5 space-y-4">
        <SectionHeader title="Monthly Budgets" action={<PrimaryButton icon={Plus} onClick={() => openModal('BUDGET')}>Add Budget</PrimaryButton>} />
        <div className="space-y-3">
          {budgets.length ? budgets.map((b) => {
            const spent = monthExpenses.filter((t) => (t.category || '').toLowerCase() === b.category.toLowerCase()).reduce((s, t) => s + Number(t.amount || 0), 0);
            const pct = Math.round((spent / Math.max(1, b.limit)) * 100);
            const bar = pct > 100 ? 'bg-rose-500' : pct >= 75 ? 'bg-amber-400' : 'bg-emerald-500';
            return (
              <ProgressCard
                key={b.id}
                title={b.category}
                subtitle={`${pct}% of monthly limit used`}
                rightTop={<span className="text-xs text-slate-300"><strong>{formatINR(spent)}</strong> / {formatINR(b.limit)}</span>}
                pct={pct}
                barColor={bar}
                actions={
                  <>
                    <button type="button" onClick={() => openModal('BUDGET', { editBg: b })} className="p-1 rounded text-[#94A3B8] hover:text-sky-400"><Pencil className="w-3.5 h-3.5" /></button>
                    <button type="button" onClick={() => deleteBudget(b.id)} className="p-1 rounded text-slate-500 hover:text-rose-400"><Trash2 className="w-3.5 h-3.5" /></button>
                  </>
                }
              />
            );
          }) : <EmptyState icon={PieChart} title="No budgets set" description="Set monthly category spending limits to stay on track." />}
        </div>
      </div>

      <div className="kosh-card p-4 sm:p-5 space-y-4">
        <SectionHeader title="Savings Goals" action={<SecondaryButton icon={Plus} onClick={() => openModal('GOAL')}>Add Goal</SecondaryButton>} />
        <div className="space-y-3">
          {goals.length ? goals.map((g) => {
            const pct = Math.min(100, Math.round((g.saved / Math.max(1, g.target)) * 100));
            return (
              <ProgressCard
                key={g.id}
                title={g.title}
                subtitle={`${formatINR(g.saved)} of ${formatINR(g.target)} (${pct}%)`}
                pct={pct}
                barColor="bg-teal-400"
                actions={
                  <>
                    <button type="button" onClick={() => contributeGoal(g.id)} className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 text-[11px] font-semibold">+₹1k</button>
                    <button type="button" onClick={() => openModal('GOAL', { editGl: g })} className="p-1.5 rounded-lg text-[#94A3B8] hover:text-sky-400"><Pencil className="w-3.5 h-3.5" /></button>
                    <button type="button" onClick={() => deleteGoal(g.id)} className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400"><Trash2 className="w-3.5 h-3.5" /></button>
                  </>
                }
              />
            );
          }) : <EmptyState icon={Target} title="No savings goals yet" description="Create a target fund for emergencies, travel, or purchases." />}
        </div>
      </div>
    </div>
  );
}

function InvestmentsSubTab() {
  const { vault, syncInterestNow, openModal, deleteInvestment } = useApp();
  const invs = byProfile(vault, vault.investments);
  const accounts = vault.accounts || [];

  const getLiveCurr = (i) => {
    const acc = i.linkedAccountId ? accounts.find((a) => a.id === i.linkedAccountId) : null;
    return acc ? Number(acc.balance || 0) : Number(i.currentValue || 0);
  };

  const totalInv = invs.reduce((s, i) => s + Number(i.invested || 0), 0);
  const totalCurr = invs.reduce((s, i) => s + getLiveCurr(i), 0);
  const gain = totalCurr - totalInv;
  const gainPct = totalInv > 0 ? ((gain / totalInv) * 100).toFixed(2) : '0.00';

  return (
    <div className="kosh-card p-4 sm:p-5 space-y-4">
      <SectionHeader
        title="Savings & Investments"
        subtitle={`Principal: ${formatINR(totalInv)} · Current: ${formatINR(totalCurr)} (${gain >= 0 ? '+' : ''}${gainPct}%)`}
        action={
          <>
            <SecondaryButton icon={RefreshCw} onClick={syncInterestNow}>Sync Interest</SecondaryButton>
            <PrimaryButton icon={Plus} onClick={() => openModal('INVESTMENT')}>Add Savings / Invest</PrimaryButton>
          </>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {invs.length ? invs.map((i) => {
          const linkedAcc = i.linkedAccountId ? accounts.find((a) => a.id === i.linkedAccountId) : null;
          const liveValue = linkedAcc ? Number(linkedAcc.balance || 0) : Number(i.currentValue || 0);
          const diff = i.assetType === 'SAVINGS' && i.totalInterestEarned > 0
            ? Number(i.totalInterestEarned)
            : (liveValue - Number(i.invested || 0));
          const hasRate = Number(i.interestRate || 0) > 0 && i.compoundingFreq && i.compoundingFreq !== 'NONE';
          const nextDateLabel = i.nextCreditDate || getNextInterestCreditDate(i.lastInterestDate || i.updated || todayISO(), i.compoundingFreq) || addDaysISO(todayISO(), 1);
          const est = hasRate ? estimateCompoundInterest(liveValue, i.interestRate, i.compoundingFreq, nextDateLabel) : null;
          const nextAmt = hasRate ? (i.compoundingFreq === 'DAILY' ? est.daily : i.compoundingFreq === 'MONTHLY' ? est.monthly : est.annual) : 0;
          const unit = i.compoundingFreq === 'DAILY' ? 'day' : i.compoundingFreq === 'MONTHLY' ? 'mo' : 'yr';

          return (
            <div key={i.id} className="p-3.5 rounded-xl bg-obsidian/70 border border-slate-800/90 flex flex-col justify-between gap-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-800 text-emerald-300">{i.assetType}</span>
                    {linkedAcc ? <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-sky-500/15 border border-sky-500/25 text-sky-300">Bank: {linkedAcc.name}</span> : null}
                    {hasRate ? <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/25 text-emerald-300">{i.interestRate}% p.a. · {getInterestPeriodLabel(i.compoundingFreq)}</span> : null}
                  </div>
                  <p className="text-xs font-semibold text-[#F1F5F9] mt-1.5 truncate">{i.name}</p>
                  <p className="text-[11px] text-[#94A3B8] tabular-nums">Principal: {formatINR(i.invested)}</p>
                  {hasRate ? <p className="text-[10px] text-emerald-400/90 mt-0.5 tabular-nums">Next credit: {nextDateLabel} (~{formatINR(nextAmt, true)} / {unit})</p> : null}
                </div>
                <div className="text-right tabular-nums shrink-0">
                  <p className="text-sm font-bold text-[#F1F5F9]">{formatINR(liveValue)}</p>
                  <p className={`text-[11px] font-medium ${diff >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{diff >= 0 ? '+' : ''}{formatINR(diff, hasRate)}</p>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                <button type="button" onClick={() => openModal('ADJUST_INVESTMENT', { investmentId: i.id })} className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-[11px] font-semibold transition">
                  +/- Deposit / Withdraw
                </button>
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => openModal('INVESTMENT', { editInv: i })} className="p-1.5 rounded-lg text-[#94A3B8] hover:text-sky-400" title="Edit"><Pencil className="w-3.5 h-3.5" /></button>
                  <button type="button" onClick={() => deleteInvestment(i.id)} className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400" title="Delete"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              </div>
            </div>
          );
        }) : (
          <div className="col-span-2">
            <EmptyState
              icon={TrendingUp}
              title="No savings or investments yet"
              description="Link a bank savings account for automatic daily compound interest or add FDs, SIPs, and funds."
            />
          </div>
        )}
      </div>
    </div>
  );
}
