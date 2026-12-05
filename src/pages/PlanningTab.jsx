import React, { useEffect, useRef, useState } from 'react';
import {
  Landmark, Repeat, CalendarDays, Target, TrendingUp, HandCoins, CalendarClock,
  Plus, Play, ChevronLeft, ChevronRight, ChevronDown, Check, Receipt, PieChart, Clock, CreditCard
} from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import {
  MONTH_SHORT, formatINR, formatHumanDate, formatTitleCase, ordinal, daysPastDue,
  todayISO, addDaysISO, shiftYm, daysInYearMonth, getEffectiveDayInMonth
} from '../utils/format.js';
import {
  byProfile, estimateCompoundInterest, getInterestPeriodLabel, getNextInterestCreditDate,
  getCreditCardCycleStatus, getCycleDatesForKey
} from '../utils/finance.js';
import SectionHeader from '../components/ui/SectionHeader.jsx';
import SummaryCard from '../components/ui/SummaryCard.jsx';
import ProgressCard from '../components/ui/ProgressCard.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';
import RowMenu from '../components/ui/RowMenu.jsx';
import { PrimaryButton, SecondaryButton } from '../components/ui/Buttons.jsx';

const SUB_TABS = [
  { id: 'loans', label: 'Loans', icon: Landmark },
  { id: 'bills', label: 'Calendar', icon: CalendarDays },
  { id: 'budgets', label: 'Budgets', icon: Target },
  { id: 'recurring', label: 'Recurring', icon: Repeat },
  { id: 'investments', label: 'Savings', icon: TrendingUp }
];

function formatShortCardTitle(name, kind) {
  const base = formatTitleCase(name || 'Card')
    .replace(/\s+credit\s+card$/i, '')
    .replace(/\s+card$/i, '')
    .trim();
  return kind === 'STATEMENT' ? `${base} statement` : `${base} card due`;
}

export default function PlanningTab() {
  const { planningSubTab, setPlanningSubTab } = useApp();
  const tabRefs = useRef({});

  useEffect(() => {
    const btn = tabRefs.current[planningSubTab];
    if (btn && typeof btn.scrollIntoView === 'function') {
      btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [planningSubTab]);

  return (
    <div className="space-y-4 animate-fade-up">
      <div className="relative">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar p-1 pr-9 bg-card border border-slate-800/80 rounded-2xl">
          {SUB_TABS.map((s) => {
            const Icon = s.icon;
            const active = planningSubTab === s.id;
            return (
              <button
                key={s.id}
                ref={(el) => { tabRefs.current[s.id] = el; }}
                type="button"
                onClick={() => setPlanningSubTab(s.id)}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold shrink-0 transition inline-flex items-center gap-1.5 whitespace-nowrap ${
                  active
                    ? 'bg-teal-400 text-slate-950 shadow-sm shadow-teal-500/20'
                    : 'text-slate-300 hover:text-[#F1F5F9] hover:bg-slate-800/60'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{s.label}</span>
              </button>
            );
          })}
        </div>
        <div className="pointer-events-none absolute right-0 top-1 bottom-1 w-9 bg-gradient-to-l from-card via-card/75 to-transparent rounded-r-2xl" />
      </div>

      {planningSubTab === 'loans' ? <LoansEmisSubTab /> : null}
      {planningSubTab === 'bills' ? <BillsCalendarSubTab /> : null}
      {planningSubTab === 'budgets' ? <BudgetsGoalsSubTab /> : null}
      {planningSubTab === 'recurring' ? <RecurringSubTab /> : null}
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
      <div className="kosh-card p-3 sm:p-4 grid grid-cols-1 min-[340px]:grid-cols-3 divide-y min-[340px]:divide-y-0 min-[340px]:divide-x divide-slate-800/90 tabular-nums">
        <div className="py-1.5 min-[340px]:py-0 min-[340px]:px-2 sm:px-3 min-w-0">
          <span className="text-xs text-slate-400 block">Lent</span>
          <p className="text-sm sm:text-base font-bold text-green-400 mt-0.5 truncate">{formatINR(totalLent)}</p>
        </div>
        <div className="py-1.5 min-[340px]:py-0 min-[340px]:px-3 min-w-0">
          <span className="text-xs text-slate-400 block">Borrowed</span>
          <p className="text-sm sm:text-base font-bold text-rose-400 mt-0.5 truncate">{formatINR(totalBorrowed)}</p>
        </div>
        <div className="py-1.5 min-[340px]:py-0 min-[340px]:px-2 sm:px-3 min-w-0">
          <span className="text-xs text-slate-400 block">Monthly EMIs</span>
          <p className={`text-sm sm:text-base font-bold mt-0.5 truncate ${totalEmis > 0 ? 'text-[#F1F5F9]' : 'text-slate-400'}`}>{formatINR(totalEmis)}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="kosh-card p-4 sm:p-5 space-y-4">
          <SectionHeader title="Loans" action={<PrimaryButton icon={Plus} onClick={() => openModal('LOAN')}>Add Loan</PrimaryButton>} />
          <div className="space-y-3">
            {loans.length ? loans.map((l) => {
              const paidSoFar = Math.max(0, Number(l.principal || 0) - Number(l.outstanding || 0));
              const paidPct = l.principal > 0 ? Math.min(100, Math.round((paidSoFar / l.principal) * 100)) : 0;
              const overdueDays = l.outstanding > 0 ? daysPastDue(l.dueDate) : 0;
              return (
                <div key={l.id} className="p-4 rounded-2xl bg-obsidian/70 border border-slate-800/90 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-sm font-semibold text-[#F1F5F9]">{formatTitleCase(l.person)}</p>
                        <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${l.direction === 'LENT' ? 'bg-green-500/15 text-green-400' : 'bg-rose-500/15 text-rose-400'}`}>{l.direction}</span>
                        {overdueDays > 0 ? (
                          <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-rose-500/20 border border-rose-500/35 text-rose-300">
                            Overdue {overdueDays}d
                          </span>
                        ) : null}
                      </div>
                      <p className="text-xs text-slate-300 mt-1 tabular-nums">
                        {l.dueDate ? `Due ${formatHumanDate(l.dueDate)} · ` : ''}Principal {formatINR(l.principal)}
                      </p>
                    </div>
                    <RowMenu
                      label={`Loan actions for ${l.person}`}
                      onEdit={() => openModal('LOAN', { editLoan: l })}
                      onDelete={() => deleteLoan(l.id)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs tabular-nums">
                      <span className="text-slate-300">{paidPct}% repaid</span>
                      <span className={`text-sm font-bold ${l.direction === 'LENT' ? 'text-green-400' : 'text-[#F1F5F9]'}`}>{formatINR(l.outstanding)} left</span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                      <div className={`h-full rounded-full transition-all duration-500 ${l.direction === 'LENT' ? 'bg-green-400' : 'bg-teal-400'}`} style={{ width: `${paidPct}%` }} />
                    </div>
                  </div>

                  {l.outstanding > 0 ? (
                    <button
                      type="button"
                      onClick={() => openModal('SETTLE_LOAN', { loanId: l.id })}
                      className="w-full h-10 rounded-xl bg-teal-500/15 hover:bg-teal-500/25 border border-teal-500/25 text-teal-300 text-xs font-semibold transition"
                    >
                      Record Payment
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs text-green-400 font-semibold">
                      <Check className="w-3.5 h-3.5" /> Settled
                    </span>
                  )}
                </div>
              );
            }) : <EmptyState icon={Landmark} title="No loans recorded" description="Track money lent or borrowed with due dates and settlement history." />}
          </div>
        </div>

        <div className="kosh-card p-4 sm:p-5 space-y-4">
          <SectionHeader title={`EMIs (${emis.length})`} action={<SecondaryButton icon={Plus} onClick={() => openModal('OBLIGATION', { defaultKind: 'EMI' })}>Add EMI</SecondaryButton>} />
          <div className="space-y-2.5">
            {emis.length ? emis.map((e) => (
              <div key={e.id} className="p-3.5 rounded-2xl bg-obsidian/70 border border-slate-800/90 flex items-center justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <span className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${e.paidThisMonth ? 'bg-green-500/15 text-green-400' : 'bg-amber-500/15 text-amber-300'}`}>
                    {e.paidThisMonth ? <Check className="w-4 h-4" /> : <CalendarClock className="w-4 h-4" />}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#F1F5F9]">{formatTitleCase(e.title)}</p>
                    <p className="text-xs text-slate-300 mt-0.5 tabular-nums">{formatINR(e.amount)} / mo · Monthly on the {ordinal(e.dueDay)}{e.remainingMonths ? ` · ${e.remainingMonths}m left` : ''}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {e.paidThisMonth ? (
                    <span className="text-xs px-2.5 py-1 rounded-lg bg-green-500/15 text-green-400 font-semibold">Paid</span>
                  ) : (
                    <button type="button" onClick={() => payObligation(e.id)} className="h-9 px-3 rounded-xl bg-teal-400 hover:bg-teal-300 text-slate-950 text-xs font-semibold">Pay</button>
                  )}
                  <RowMenu
                    label={`EMI actions for ${e.title}`}
                    onEdit={() => openModal('OBLIGATION', { editOb: e })}
                    onDelete={() => deleteObligation(e.id)}
                  />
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
        title="Recurring"
        subtitle="Automated Daily, Weekly, Monthly, Quarterly, or Yearly entries"
        action={
          <>
            {rules.length ? <SecondaryButton icon={Play} onClick={runDueRecurringNow}>Post due</SecondaryButton> : null}
            <PrimaryButton icon={Plus} onClick={() => openModal('RECURRING')}>Add Rule</PrimaryButton>
          </>
        }
      />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {rules.length ? rules.map((r) => {
          const acc = (vault.accounts || []).find((a) => a.id === r.accountId);
          return (
            <div key={r.id} className={`p-4 rounded-2xl bg-obsidian/70 border ${r.active ? 'border-slate-800/90' : 'border-slate-800/40 opacity-60'} space-y-3`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#F1F5F9]">{formatTitleCase(r.title)}</span>
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-800 text-teal-300">{r.frequency}</span>
                  </div>
                  <p className="text-xs text-slate-300 mt-1">Next: {formatHumanDate(r.nextRunDate)} · {acc ? acc.name : 'Account'}</p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <span className={`text-sm font-bold tabular-nums ${r.type === 'INCOME' ? 'text-green-400' : 'text-rose-400'}`}>{r.type === 'INCOME' ? '+' : '-'}{formatINR(r.amount)}</span>
                  <RowMenu
                    label={`Rule actions for ${r.title}`}
                    onEdit={() => openModal('RECURRING', { editRule: r })}
                    onDelete={() => deleteRecurring(r.id)}
                  />
                </div>
              </div>
              <div className="flex items-center gap-2 pt-2 border-t border-slate-800/80">
                <button type="button" onClick={() => runRecurringNow(r.id)} className="h-9 px-3 rounded-xl bg-teal-500/15 hover:bg-teal-500/25 text-teal-300 text-xs font-semibold transition">Post now</button>
                <button type="button" onClick={() => toggleRecurringActive(r.id)} className="h-9 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition">{r.active ? 'Pause' : 'Resume'}</button>
              </div>
            </div>
          );
        }) : (
          <div className="md:col-span-2">
            <EmptyState
              icon={Repeat}
              title="No recurring rules yet"
              description="Suggestion: Add a monthly salary credit, rent payment, or SIP rule."
              ctaLabel="Add Salary or SIP Rule"
              onCta={() => openModal('RECURRING')}
            />
          </div>
        )}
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
  const nowDate = new Date();
  const isCurrentMonth = year === nowDate.getFullYear() && month === nowDate.getMonth();
  const todayDayNum = nowDate.getDate();

  const curYm = todayISO().slice(0, 7);
  const calYm = `${year}-${String(month + 1).padStart(2, '0')}`;
  const dayEvents = {};
  obs.forEach((o) => {
    const eff = getEffectiveDayInMonth(year, month, o.dueDay || 1);
    const matchedPastTx = calYm < curYm && (vault.transactions || []).some(
      (t) => t.type === 'EXPENSE'
        && (t.date || '').startsWith(calYm)
        && (t.merchant || '').trim().toLowerCase() === String(o.title || '').trim().toLowerCase()
    );
    const paidInCalMonth = calYm === curYm
      ? Boolean(o.paidThisMonth && (!o.lastPaidYm || o.lastPaidYm === calYm))
      : (o.lastPaidYm === calYm || matchedPastTx);
    (dayEvents[eff] = dayEvents[eff] || []).push({ title: formatTitleCase(o.title), amount: o.amount, kind: o.kind, paid: paidInCalMonth, rawDay: o.dueDay });
  });
  ccs.forEach((c) => {
    const status = getCreditCardCycleStatus(c, vault.transactions);
    const effDue = getEffectiveDayInMonth(year, month, c.dueDay || 5);
    const effStmt = getEffectiveDayInMonth(year, month, c.statementDay || 15);

    let dueAmount = 0;
    let dueCyclePaid = false;
    if (calYm === status.cycleKey) {
      dueCyclePaid = status.cyclePaid || (status.stmtGenerated && status.statementDue <= 0);
      dueAmount = dueCyclePaid ? status.cyclePayments : (status.stmtGenerated ? status.statementDue : status.totalBal);
    } else if (calYm === status.nextCycleKey) {
      dueAmount = status.nextBillEstimate;
    } else if (calYm < status.cycleKey) {
      const { stmtDate, dueDate } = getCycleDatesForKey(c, calYm);
      dueAmount = (vault.transactions || [])
        .filter((t) => t.type === 'TRANSFER' && t.toAccountId === c.id && t.date >= stmtDate && t.date <= dueDate)
        .reduce((s, t) => s + Number(t.amount || 0), 0);
      dueCyclePaid = c.lastPaidCycleKey === calYm || dueAmount > 0;
    }

    (dayEvents[effDue] = dayEvents[effDue] || []).push({
      title: formatShortCardTitle(c.name, 'DUE'),
      amount: dueAmount,
      kind: 'CARD',
      paid: dueCyclePaid,
      rawDay: c.dueDay || 5
    });

    const stmtCycleKey = Number(c.dueDay || 5) > Number(c.statementDay || 15) ? calYm : shiftYm(calYm, 1);
    let stmtAmount = 0;
    let stmtSettled = false;
    if (calYm === status.stmtYm) {
      stmtSettled = status.stmtGenerated && (status.cyclePaid || status.statementDue <= 0);
      stmtAmount = stmtSettled ? status.cyclePayments : (status.stmtGenerated ? status.statementDue : status.totalBal);
    } else if (calYm === status.nextStmtYm) {
      stmtAmount = status.nextBillEstimate;
    } else if (calYm < status.stmtYm) {
      const { stmtDate, dueDate } = getCycleDatesForKey(c, stmtCycleKey);
      stmtAmount = (vault.transactions || [])
        .filter((t) => t.type === 'TRANSFER' && t.toAccountId === c.id && t.date >= stmtDate && t.date <= dueDate)
        .reduce((s, t) => s + Number(t.amount || 0), 0);
      stmtSettled = c.lastPaidCycleKey === stmtCycleKey || stmtAmount > 0;
    }

    (dayEvents[effStmt] = dayEvents[effStmt] || []).push({
      title: formatShortCardTitle(c.name, 'STATEMENT'),
      amount: stmtAmount,
      kind: 'STATEMENT',
      paid: stmtSettled,
      isStatement: true,
      rawDay: c.statementDay || 15
    });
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

  // Find next upcoming unpaid event in the displayed month when selected day is empty
  let nextUpcoming = null;
  for (let d = (isCurrentMonth ? todayDayNum : 1); d <= daysInMonth; d++) {
    const list = (dayEvents[d] || []).filter((e) => !e.paid && !e.isStatement && Number(e.amount || 0) > 0);
    if (list.length) {
      nextUpcoming = { day: d, ...list[0] };
      break;
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div className="kosh-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-sm font-semibold text-[#F1F5F9]">{monthName}</h3>
            <p className="text-xs text-slate-300 mt-0.5">{daysInMonth} days · Due &amp; Statement dates</p>
          </div>
          <div className="inline-flex items-center bg-obsidian border border-slate-800 rounded-xl p-0.5 gap-0.5">
            <button type="button" onClick={() => shiftMonth(-1)} className="w-8 h-8 rounded-lg hover:bg-slate-800 text-slate-300 flex items-center justify-center transition" title="Previous Month"><ChevronLeft className="w-4 h-4" /></button>
            <button type="button" onClick={resetToday} className="h-8 px-3 rounded-lg hover:bg-slate-800 text-xs font-semibold text-teal-400 transition">Today</button>
            <button type="button" onClick={() => shiftMonth(1)} className="w-8 h-8 rounded-lg hover:bg-slate-800 text-slate-300 flex items-center justify-center transition" title="Next Month"><ChevronRight className="w-4 h-4" /></button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1 sm:gap-1.5 text-center text-[11px] sm:text-xs font-semibold text-slate-300 mb-2">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <span key={d} className="py-1">{d}</span>)}
        </div>
        <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
          {Array.from({ length: firstDay }).map((_, idx) => <div key={`e_${idx}`} className="h-11" />)}
          {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((d) => {
            const evs = dayEvents[d] || [];
            const hasEv = evs.length > 0;
            const isSel = d === activeDay;
            const isPast = isCurrentMonth && d < todayDayNum;
            const isTodayCell = isCurrentMonth && d === todayDayNum;
            const allPaid = hasEv && evs.every((ev) => ev.paid);
            const hasUnpaidDue = evs.some((ev) => !ev.paid && !ev.isStatement && Number(ev.amount || 0) > 0);
            const hasStmtOnly = hasEv && !allPaid && !hasUnpaidDue && evs.some((ev) => ev.isStatement && Number(ev.amount || 0) > 0);

            const cellCls = isSel
              ? 'bg-teal-400 text-slate-950 font-bold shadow-md shadow-teal-500/20 border border-teal-300'
              : allPaid
                ? 'bg-green-500/15 text-green-300 border border-green-500/35 hover:bg-green-500/20'
                : hasUnpaidDue
                  ? 'bg-amber-500/15 text-amber-300 border border-amber-500/35 hover:bg-amber-500/20'
                  : hasStmtOnly
                    ? 'bg-sky-500/15 text-sky-300 border border-sky-500/35 hover:bg-sky-500/20'
                    : isPast
                      ? 'bg-obsidian/40 border border-slate-800/40 text-slate-500 opacity-60 hover:opacity-100'
                      : 'bg-obsidian/70 border border-slate-800/70 text-slate-200 hover:bg-slate-800/80';
            const todayRing = isTodayCell && !isSel ? 'ring-1 ring-teal-400/70' : '';

            return (
              <button key={d} type="button" onClick={() => setSelectedDay(d)} className={`h-11 rounded-xl flex flex-col items-center justify-center text-xs font-medium tabular-nums transition ${cellCls} ${todayRing}`}>
                <span>{d}</span>
                {allPaid ? (
                  <Check className={`w-3 h-3 mt-0.5 ${isSel ? 'text-slate-950' : 'text-green-400'}`} />
                ) : hasUnpaidDue || hasStmtOnly ? (
                  <span className={`w-1.5 h-1.5 rounded-full mt-0.5 ${isSel ? 'bg-slate-950' : hasUnpaidDue ? 'bg-amber-400' : 'bg-sky-400'}`} />
                ) : hasEv ? (
                  <span className={`w-1.5 h-1.5 rounded-full mt-0.5 ${isSel ? 'bg-slate-950' : 'bg-slate-500'}`} />
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-4 mt-3.5 text-xs text-slate-300">
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-amber-400" />Upcoming due</span>
          <span className="flex items-center gap-1.5"><Check className="w-3.5 h-3.5 text-green-400" />Paid</span>
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-sky-400" />Statement</span>
        </div>

        <div className="mt-3.5 pt-3 border-t border-slate-800/90">
          <p className="text-xs font-semibold text-slate-200 mb-2">
            {isCurrentMonth && activeDay === todayDayNum
              ? `Today, ${activeDay} ${MONTH_SHORT[month]}`
              : `${activeDay} ${MONTH_SHORT[month]}`}
          </p>
          {selEvents.length ? (
            <div className="space-y-1.5">
              {selEvents.map((ev, idx) => (
                <div key={idx} className="flex items-center justify-between px-3 py-2 rounded-xl bg-obsidian/70 border border-slate-800/80 text-xs">
                  <span className="text-slate-200 pr-2">
                    {ev.title}
                    {!ev.isStatement && ev.kind !== 'CARD' ? <span className="text-slate-400"> · {formatTitleCase(ev.kind)}</span> : null}
                    {ev.rawDay && ev.rawDay > daysInMonth ? <span className="text-slate-400"> · adjusted from {ordinal(ev.rawDay)}</span> : null}
                  </span>
                  <span className={`font-semibold tabular-nums shrink-0 ${ev.paid ? 'text-green-400' : ev.isStatement ? 'text-sky-400' : 'text-rose-400'}`}>
                    {ev.paid ? (ev.isStatement ? 'Settled' : 'Paid') : ''}{ev.paid && ev.amount > 0 ? ' · ' : ''}{ev.amount > 0 || !ev.paid ? formatINR(ev.amount) : ''}
                  </span>
                </div>
              ))}
            </div>
          ) : nextUpcoming ? (
            <p className="text-xs text-slate-300">
              Next due: <span className="font-semibold text-[#F1F5F9]">{nextUpcoming.day} {MONTH_SHORT[month]}</span> · {nextUpcoming.title} · {formatINR(nextUpcoming.amount)}
            </p>
          ) : (
            <p className="text-xs text-slate-300">All scheduled bills settled for this month.</p>
          )}
        </div>
      </div>

      {(() => {
        const upcomingCardBills = ccs
          .map((c) => {
            const st = getCreditCardCycleStatus(c, vault.transactions);
            const dueAmt = st.stmtGenerated ? st.statementDue : st.totalBal;
            return { card: c, status: st, dueAmt };
          })
          .filter((x) => !x.status.cyclePaid && x.dueAmt > 0);
        const paidBillsAmt = billsSubs.filter((b) => b.paidThisMonth).reduce((s, b) => s + Number(b.amount || 0), 0);
        const upcomingBillsAmt = billsSubs.filter((b) => !b.paidThisMonth).reduce((s, b) => s + Number(b.amount || 0), 0)
          + upcomingCardBills.reduce((s, x) => s + Number(x.dueAmt || 0), 0);

        return (
          <div className="kosh-card p-4 sm:p-5 space-y-3">
            <SectionHeader
              title="Bills & Subscriptions"
              subtitle={`This month: ${formatINR(paidBillsAmt)} paid · ${formatINR(upcomingBillsAmt)} upcoming`}
              action={<PrimaryButton icon={Plus} onClick={() => openModal('OBLIGATION', { defaultKind: 'BILL' })}>Add Bill</PrimaryButton>}
            />
            <div className="space-y-2">
              {upcomingCardBills.map(({ card, status, dueAmt }) => (
                <div key={`cc_bill_${card.id}`} className="p-3 rounded-xl bg-obsidian/70 border border-slate-800/90 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-[#F1F5F9] flex items-center gap-1.5">
                      <CreditCard className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                      <span>{formatShortCardTitle(card.name, 'DUE')}</span>
                    </p>
                    <p className="text-xs text-slate-300 mt-0.5">Card · Due {formatHumanDate(status.dueDate)}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-sm font-semibold tabular-nums text-rose-400 mr-1">{formatINR(dueAmt)}</span>
                    <button
                      type="button"
                      onClick={() => openModal('TRANSACTION', { defaultType: 'TRANSFER', preselectAccId: card.id })}
                      className="h-9 px-3 rounded-xl bg-teal-400 hover:bg-teal-300 text-slate-950 text-xs font-semibold"
                    >
                      Pay
                    </button>
                  </div>
                </div>
              ))}
              {billsSubs.map((b) => (
                <div key={b.id} className="p-3 rounded-xl bg-obsidian/70 border border-slate-800/90 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-[#F1F5F9]">{formatTitleCase(b.title)}</p>
                    <p className="text-xs text-slate-300 mt-0.5">{formatTitleCase(b.kind)} · Monthly on the {ordinal(b.dueDay)}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-sm font-semibold tabular-nums text-[#F1F5F9] mr-1">{formatINR(b.amount)}</span>
                    {b.paidThisMonth ? (
                      <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg bg-green-500/15 text-green-400 font-semibold">
                        <Check className="w-3.5 h-3.5" /> Paid
                      </span>
                    ) : (
                      <button type="button" onClick={() => payObligation(b.id)} className="h-9 px-3 rounded-xl bg-teal-400 hover:bg-teal-300 text-slate-950 text-xs font-semibold">Pay</button>
                    )}
                    <RowMenu
                      label={`Bill actions for ${b.title}`}
                      onEdit={() => openModal('OBLIGATION', { editOb: b })}
                      onDelete={() => deleteObligation(b.id)}
                    />
                  </div>
                </div>
              ))}
              {!billsSubs.length && !upcomingCardBills.length ? (
                <EmptyState icon={Receipt} title="No bills or subscriptions" description="Add rent, utility bills, or subscriptions to see them on your calendar." />
              ) : null}
            </div>
          </div>
        );
      })()}
    </div>
  );
}

function BudgetsGoalsSubTab() {
  const { vault, openModal, deleteBudget, contributeGoal, deleteGoal } = useApp();
  const [showUnused, setShowUnused] = useState(false);

  const budgets = byProfile(vault, vault.budgets);
  const goals = byProfile(vault, vault.goals);
  const nowPrefix = todayISO().slice(0, 7);
  const monthExpenses = byProfile(vault, vault.transactions).filter((t) => t.type === 'EXPENSE' && (t.date || '').startsWith(nowPrefix));
  const totalMonthExpense = monthExpenses.reduce((s, t) => s + Number(t.amount || 0), 0);

  const enrichedBudgets = budgets.map((b) => {
    const bCat = (b.category || '').toLowerCase();
    const spent = monthExpenses
      .filter((t) => {
        const tc = (t.category || '').toLowerCase();
        const tm = (t.merchant || '').toLowerCase();
        return tc === bCat || (bCat === 'rent' && tm.includes('rent'));
      })
      .reduce((s, t) => s + Number(t.amount || 0), 0);
    const pct = Math.round((spent / Math.max(1, b.limit)) * 100);
    const left = Number(b.limit || 0) - spent;
    return { ...b, spent, pct, left };
  });

  const activeBudgets = enrichedBudgets.filter((b) => b.spent > 0);
  const unusedBudgets = enrichedBudgets.filter((b) => b.spent <= 0);
  const coveredExpense = enrichedBudgets.reduce((s, b) => s + b.spent, 0);
  const uncategorizedExpense = Math.max(0, totalMonthExpense - coveredExpense);

  const renderBudgetRow = (b) => {
    const bar = b.pct >= 100 ? 'bg-rose-500' : b.pct >= 75 ? 'bg-amber-400' : 'bg-green-400';
    const statusText = b.left >= 0 ? `${formatINR(b.left)} left` : `${formatINR(Math.abs(b.left))} over`;
    const statusCls = b.left < 0 ? 'text-rose-400 font-semibold' : b.pct >= 75 ? 'text-amber-300 font-semibold' : 'text-green-400 font-semibold';
    return (
      <ProgressCard
        key={b.id}
        title={formatTitleCase(b.category)}
        subtitle={`${formatINR(b.spent)} spent of ${formatINR(b.limit)} (${b.pct}%)`}
        rightTop={<span className={`text-xs ${statusCls}`}>{statusText}</span>}
        pct={b.pct}
        barColor={bar}
        actions={
          <RowMenu
            label={`Budget actions for ${b.category}`}
            onEdit={() => openModal('BUDGET', { editBg: b })}
            onDelete={() => deleteBudget(b.id)}
          />
        }
      />
    );
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div className="kosh-card p-4 sm:p-5 space-y-4">
        <SectionHeader title="Monthly Budgets" action={<PrimaryButton icon={Plus} onClick={() => openModal('BUDGET')}>Add Budget</PrimaryButton>} />
        <div className="space-y-3">
          {budgets.length ? (
            <>
              {activeBudgets.map(renderBudgetRow)}
              {unusedBudgets.length > 0 ? (
                <div className="rounded-xl border border-slate-800/80 bg-obsidian/50 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowUnused((v) => !v)}
                    className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-slate-300 hover:text-[#F1F5F9]"
                  >
                    <span>Not used yet ({unusedBudgets.length})</span>
                    <ChevronDown className={`w-4 h-4 transition-transform ${showUnused ? 'rotate-180' : ''}`} />
                  </button>
                  {showUnused ? (
                    <div className="p-2.5 pt-0 space-y-2.5">
                      {unusedBudgets.map(renderBudgetRow)}
                    </div>
                  ) : null}
                </div>
              ) : null}
              {uncategorizedExpense > 0 ? (
                <div className="px-3.5 py-2.5 rounded-xl bg-obsidian/60 border border-slate-800/80 flex items-center justify-between text-xs">
                  <span className="text-slate-300">Other / Unbudgeted Expenses</span>
                  <span className="font-semibold text-slate-200 tabular-nums">{formatINR(uncategorizedExpense)}</span>
                </div>
              ) : null}
            </>
          ) : <EmptyState icon={PieChart} title="No budgets set" description="Set monthly category spending limits to stay on track." />}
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
                title={formatTitleCase(g.title)}
                subtitle={`${formatINR(g.saved)} of ${formatINR(g.target)} (${pct}%)`}
                pct={pct}
                barColor="bg-teal-400"
                actions={
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => contributeGoal(g.id)} className="h-9 px-2.5 rounded-xl bg-teal-500/15 hover:bg-teal-500/25 text-teal-300 text-xs font-semibold">+₹1k</button>
                    <RowMenu
                      label={`Goal actions for ${g.title}`}
                      onEdit={() => openModal('GOAL', { editGl: g })}
                      onDelete={() => deleteGoal(g.id)}
                    />
                  </div>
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
  const { vault, openModal, deleteInvestment } = useApp();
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

  const latestSyncDate = invs
    .map((i) => i.lastInterestDate)
    .filter(Boolean)
    .sort()
    .pop();

  return (
    <div className="kosh-card p-4 sm:p-5 space-y-4">
      <SectionHeader
        title="Savings & Invest"
        subtitle={`Principal ${formatINR(totalInv)} · Current ${formatINR(totalCurr)} (${gain >= 0 ? '+' : ''}${gainPct}%)`}
        action={<PrimaryButton icon={Plus} onClick={() => openModal('INVESTMENT')}>Add Savings</PrimaryButton>}
      />

      {invs.length > 0 ? (
        <div className="inline-flex items-center gap-1.5 text-xs text-slate-300">
          <Clock className="w-3.5 h-3.5 text-teal-400" />
          <span>Auto-synced{latestSyncDate ? ` · Last interest credit ${formatHumanDate(latestSyncDate)}` : ' · Credits automatically on schedule'}</span>
        </div>
      ) : null}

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
            <div key={i.id} className="p-4 rounded-2xl bg-obsidian/70 border border-slate-800/90 space-y-2">
              <div className="flex items-start justify-between gap-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="text-sm font-semibold text-[#F1F5F9]">{formatTitleCase(i.name)}</p>
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-800 text-slate-200">{i.assetType}</span>
                    {hasRate ? <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-teal-500/15 text-teal-300">{i.interestRate}% · {getInterestPeriodLabel(i.compoundingFreq)}</span> : null}
                  </div>
                  <p className="text-xs text-slate-300 mt-1 tabular-nums">
                    Principal {formatINR(i.invested)}{linkedAcc ? ` · ${linkedAcc.name}` : ''}
                  </p>
                  {hasRate ? <p className="text-xs text-green-400/90 mt-0.5 tabular-nums">Next credit: {formatHumanDate(nextDateLabel)} (~{formatINR(nextAmt, true)}/{unit})</p> : null}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <div className="text-right tabular-nums">
                    <p className="text-sm font-bold text-[#F1F5F9]">{formatINR(liveValue)}</p>
                    <p className={`text-xs font-semibold ${diff >= 0 ? 'text-green-400' : 'text-rose-400'}`}>{diff >= 0 ? '+' : ''}{formatINR(diff, hasRate)}</p>
                  </div>
                  <RowMenu
                    label={`Savings actions for ${i.name}`}
                    onEdit={() => openModal('INVESTMENT', { editInv: i })}
                    onDelete={() => deleteInvestment(i.id)}
                  />
                </div>
              </div>
            </div>
          );
        }) : (
          <div className="md:col-span-2">
            <EmptyState
              icon={TrendingUp}
              title="No savings or investments yet"
              description="Suggestion: Add a SIP, FD, or link a bank savings account for automatic daily compound interest."
              ctaLabel="Add SIP or Savings Account"
              onCta={() => openModal('INVESTMENT')}
            />
          </div>
        )}
      </div>
    </div>
  );
}
