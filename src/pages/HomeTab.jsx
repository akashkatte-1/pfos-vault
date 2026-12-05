import React, { useState } from 'react';
import {
  Wallet, Eye, EyeOff, TrendingUp, TrendingDown, ArrowDownLeft, ArrowUpRight,
  ShieldCheck, ArrowDown, ArrowUp, ArrowLeftRight, Mic, MessageSquareText,
  Sparkles, CreditCard, CalendarClock, CheckCircle2, Info
} from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { formatINR, formatCompactINR, formatHumanDate, formatTitleCase, ordinal, daysUntilDayOfMonth } from '../utils/format.js';
import { byProfile, computeMetrics, computeAnalyticsSeries, getActiveReminders, getCreditCardCycleStatus } from '../utils/finance.js';
import SummaryCard from '../components/ui/SummaryCard.jsx';
import SectionHeader from '../components/ui/SectionHeader.jsx';
import ChartCard from '../components/ui/ChartCard.jsx';
import TransactionItem from '../components/ui/TransactionItem.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';

export default function HomeTab() {
  const {
    vault, session, hideBalance, toggleBalancePrivacy,
    homeTrendRange, setHomeTrendRange, setActiveTab, openModal,
    deleteTransaction, payObligation, completeDailyReview, dismissReminderForToday
  } = useApp();
  const [showFreeInfo, setShowFreeInfo] = useState(false);

  if (!vault) return null;
  const m = computeMetrics(vault);
  const series = computeAnalyticsSeries(vault, homeTrendRange);
  const reminders = getActiveReminders(vault);
  const accounts = vault.accounts || [];
  const recentTxs = byProfile(vault, vault.transactions).slice().sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || ''))).slice(0, 5);
  const upcomingObs = byProfile(vault, vault.obligations).filter((o) => !o.paidThisMonth).sort((a, b) => a.dueDay - b.dueDay);
  const upcomingCcs = byProfile(vault, accounts)
    .map((a) => (a.type === 'CREDIT_CARD' ? { cc: a, status: getCreditCardCycleStatus(a, vault.transactions) } : null))
    .filter((x) => {
      if (!x || x.status.totalBal <= 0) return false;
      if (x.status.cyclePaid) return false;
      if (x.status.stmtGenerated && x.status.statementDue <= 0) return false;
      return true;
    });

  const displayAmt = (v) => (hideBalance ? '₹•••••' : formatINR(v));
  const healthLabel = m.healthScore >= 85 ? 'Excellent' : m.healthScore >= 65 ? 'Good' : m.healthScore >= 45 ? 'Fair' : 'Needs Care';
  const emergencyMonths = (m.emergencySaved / Math.max(m.monthlyExpenses || 25000, 1)).toFixed(1);
  const nwBadgeText = series.nwDeltaPct !== null ? `${series.nwDeltaPct >= 0 ? '+' : ''}${series.nwDeltaPct}% net worth MoM` : `${Math.round(m.commitmentRatio)}% committed`;
  const trendBars = series.chartExpenseValues;
  const incBars = series.chartIncomeValues || [];
  const trendLabels = series.chartLabels;
  const maxBar = Math.max(1, ...trendBars, ...incBars);

  const firstName = (session?.name || '').trim().split(/\s+/)[0];
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  let spendingInsight = `Savings rate this month is ${m.healthBreakdown.savingsRate}%.`;
  if (series.expDeltaPct !== null && series.expDeltaPct < 0) {
    spendingInsight = `Spending is down ${Math.abs(series.expDeltaPct)}% vs last month (${formatINR(series.prevExpense)}).`;
  } else if (series.expDeltaPct !== null && series.expDeltaPct > 0) {
    spendingInsight = `Spending is up ${series.expDeltaPct}% vs last month (${formatINR(series.prevExpense)}).`;
  }

  let healthReason = 'Balanced savings & low debt';
  if (m.healthBreakdown.savingsRate < 15 && m.creditUtilization > 30) healthReason = 'Low savings rate & card use';
  else if (m.healthBreakdown.savingsRate < 15) healthReason = `Low savings rate (${m.healthBreakdown.savingsRate}%)`;
  else if (m.creditUtilization > 30) healthReason = `Card usage ${Math.round(m.creditUtilization)}%`;
  else if (m.healthBreakdown.debtPts < 10) healthReason = 'High debt-to-income ratio';

  const handleReminderAction = (act) => {
    if (act.type === 'COMPLETE_REVIEW') completeDailyReview();
    else if (act.type === 'ADD_EXPENSE') openModal('TRANSACTION', { defaultType: 'EXPENSE' });
    else if (act.type === 'DISMISS') dismissReminderForToday(act.id);
    else if (act.type === 'PAY_CARD') openModal('TRANSACTION', { defaultType: 'TRANSFER', preselectAccId: act.cardId });
    else if (act.type === 'GO_ACCOUNTS') setActiveTab('accounts');
  };

  // Show at most 1 prioritized notification card on Home (+ chip if more in Bell)
  const topReminder = reminders[0] || null;
  const extraCount = Math.max(0, reminders.length - 1);

  return (
    <div className="space-y-5 animate-fade-up">
      <section>
        <h3 className="text-base sm:text-lg font-bold tracking-tight text-[#F1F5F9]">
          {greet}{firstName ? `, ${firstName}` : ''}
        </h3>
        <p className="text-xs text-slate-300 mt-0.5">Your live wealth, cash flow, and upcoming commitments</p>
      </section>

      <section className="kosh-hero-card p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="text-xs font-medium text-slate-200">Available Free Balance</p>
              <button
                type="button"
                onClick={() => setShowFreeInfo((v) => !v)}
                className="p-1 rounded-lg text-slate-300 hover:text-teal-300 transition"
                title="How Free Balance is calculated"
                aria-label="Explain Free Balance"
              >
                <Info className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={toggleBalancePrivacy} className="p-1 rounded-lg text-slate-300 hover:text-teal-300 transition" title={hideBalance ? 'Show balances' : 'Hide balances'}>
                {hideBalance ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
            {showFreeInfo ? (
              <p className="text-xs text-slate-300 bg-black/35 border border-white/10 rounded-xl px-3 py-2 mt-1.5">
                Free Balance = Total Assets ({displayAmt(m.totalAssets)}) minus unpaid card dues, bills, EMIs &amp; borrowed loans ({displayAmt(m.totalObligations)}). Net Worth excludes recurring monthly bills.
              </p>
            ) : null}
            <div className={`text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums mt-1.5 ${m.trueFreeMoney >= 0 ? 'text-[#F1F5F9]' : 'text-rose-400'}`}>
              {displayAmt(m.trueFreeMoney)}
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-2.5">
              <span className="text-xs font-medium text-slate-300 tabular-nums">
                {Math.round(m.commitmentRatio)}% of assets committed
              </span>
              <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${m.risk.badgeClass}`}>
                Commitments: {m.risk.label}
              </span>
            </div>
          </div>
          <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-teal-500/15 border border-teal-500/30 flex items-center justify-center shrink-0">
            <Wallet className="w-6 h-6 text-teal-400" />
          </div>
        </div>

        <div className="w-full h-1.5 bg-black/30 rounded-full overflow-hidden mt-4 mb-4">
          <div className={`h-full ${m.risk.barClass} rounded-full transition-all duration-500`} style={{ width: `${Math.min(100, Math.max(2, m.commitmentRatio))}%` }} />
        </div>

        <div className="grid grid-cols-2 gap-2 sm:gap-2.5 text-xs tabular-nums">
          <div className="rounded-xl bg-black/25 border border-white/[0.06] px-3 py-2.5 flex flex-col items-start gap-0.5 sm:flex-row sm:items-center sm:justify-between min-w-0">
            <span className="text-slate-300">Total Assets</span>
            <span className="font-bold text-[#F1F5F9] truncate max-w-full">{displayAmt(m.totalAssets)}</span>
          </div>
          <div className="rounded-xl bg-black/25 border border-white/[0.06] px-3 py-2.5 flex flex-col items-start gap-0.5 sm:flex-row sm:items-center sm:justify-between min-w-0">
            <span className="text-slate-300">Commitments</span>
            <span className="font-bold text-rose-400 truncate max-w-full">{hideBalance ? '₹•••••' : `-${formatINR(m.totalObligations)}`}</span>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
        <SummaryCard
          label="Monthly Income"
          icon={ArrowDownLeft}
          iconTone="bg-green-500/15 text-green-400"
          value={<div className="text-base sm:text-xl font-bold text-green-400 tabular-nums">{displayAmt(m.monthlyIncome)}</div>}
          delta={<p className="text-xs text-slate-300 tabular-nums">{series.incDeltaPct !== null ? `${series.incDeltaPct >= 0 ? '↑ +' : '↓ '}${series.incDeltaPct}% vs last mo` : `Banks ${displayAmt(m.bankBalance)}`}</p>}
        />
        <SummaryCard
          label="Monthly Expenses"
          icon={ArrowUpRight}
          iconTone="bg-rose-500/15 text-rose-400"
          value={<div className="text-base sm:text-xl font-bold text-rose-400 tabular-nums">{displayAmt(m.monthlyExpenses)}</div>}
          delta={<p className="text-xs text-slate-300 tabular-nums">Today: <span className="text-rose-300 font-medium">{displayAmt(m.todaySpending)}</span></p>}
        />
        {Math.abs(m.netWorth - m.trueFreeMoney) >= 1 ? (
          <SummaryCard
            label="Net Worth"
            icon={TrendingUp}
            iconTone="bg-teal-500/15 text-teal-300"
            className="min-[360px]:col-span-2 sm:col-span-1"
            onClick={() => setActiveTab('analytics')}
            value={<div className="text-base sm:text-xl font-bold text-[#F1F5F9] tabular-nums">{displayAmt(m.netWorth)}</div>}
            delta={<p className={`text-xs font-semibold ${series.nwDeltaPct !== null && series.nwDeltaPct < 0 ? 'text-rose-400' : 'text-green-400'}`}>{nwBadgeText}</p>}
          />
        ) : (
          <SummaryCard
            label="Savings This Month"
            icon={TrendingUp}
            iconTone="bg-teal-500/15 text-teal-300"
            className="min-[360px]:col-span-2 sm:col-span-1"
            onClick={() => setActiveTab('analytics')}
            value={
              <div className={`text-base sm:text-xl font-bold tabular-nums ${(m.monthlyIncome - m.monthlyExpenses) >= 0 ? 'text-green-400' : 'text-rose-400'}`}>
                {displayAmt(m.monthlyIncome - m.monthlyExpenses)}
              </div>
            }
            delta={<p className="text-xs text-slate-300 tabular-nums">{m.healthBreakdown.savingsRate}% of monthly income saved</p>}
          />
        )}
      </section>

      <section className="space-y-2.5">
        <SectionHeader
          title="Quick Actions"
          action={<button type="button" onClick={() => setActiveTab('timeline')} className="text-xs text-teal-400 hover:underline font-medium">All Activity →</button>}
        />
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
          {[
            ['Income', ArrowDown, 'bg-green-500/15 text-green-400 hover:border-green-500/40', () => openModal('TRANSACTION', { defaultType: 'INCOME' })],
            ['Expense', ArrowUp, 'bg-rose-500/15 text-rose-400 hover:border-rose-500/40', () => openModal('TRANSACTION', { defaultType: 'EXPENSE' })],
            ['Transfer', ArrowLeftRight, 'bg-teal-500/15 text-teal-300 hover:border-teal-500/40', () => openModal('TRANSACTION', { defaultType: 'TRANSFER' })],
            ['Voice', Mic, 'bg-violet-500/15 text-violet-300 hover:border-violet-500/40', () => openModal('VOICE')],
            ['Parse SMS', MessageSquareText, 'bg-amber-500/15 text-amber-300 hover:border-amber-500/40 col-span-2 sm:col-span-1', () => openModal('SMS')]
          ].map(([lbl, Icon, cls, fn]) => (
            <button key={lbl} type="button" onClick={fn} className={`kosh-card min-h-[76px] p-3 flex flex-col items-center justify-center gap-2 transition active:scale-95 ${cls.includes('col-span-2') ? 'col-span-2 sm:col-span-1' : ''} ${cls.split(' ').slice(2).join(' ')}`}>
              <span className={`w-9 h-9 rounded-xl ${cls.split(' ').slice(0, 2).join(' ')} flex items-center justify-center`}><Icon className="w-4 h-4" /></span>
              <span className="text-xs font-medium text-[#F1F5F9]">{lbl}</span>
            </button>
          ))}
        </div>
      </section>

      {topReminder ? (
        <div className={`kosh-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${topReminder.severity === 'danger' ? 'border-rose-500/40' : topReminder.severity === 'warning' ? 'border-amber-500/35' : 'border-teal-500/30'}`}>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`text-xs font-semibold ${topReminder.severity === 'danger' ? 'text-rose-400' : topReminder.severity === 'warning' ? 'text-amber-300' : 'text-teal-300'}`}>{topReminder.tag}</span>
              {extraCount > 0 ? (
                <button type="button" onClick={() => setActiveTab('assistant')} className="px-2 py-0.5 rounded-full bg-teal-500/15 border border-teal-500/30 text-xs font-semibold text-teal-300 hover:bg-teal-500/25 transition">
                  +{extraCount} more
                </button>
              ) : null}
            </div>
            <p className="text-sm font-semibold text-[#F1F5F9] mt-0.5">{topReminder.title}</p>
            <p className="text-xs text-slate-300 mt-0.5">{topReminder.body}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {topReminder.actions.map((act, idx) => (
              <button
                key={act.label}
                type="button"
                onClick={() => handleReminderAction(act)}
                className={idx === 0
                  ? 'h-9 px-3.5 rounded-xl bg-teal-400 hover:bg-teal-300 text-slate-950 text-xs font-semibold transition'
                  : 'h-9 px-2.5 rounded-xl text-slate-300 hover:text-[#F1F5F9] hover:bg-white/5 text-xs font-medium transition'}
              >
                {act.label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="kosh-insight-card p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-teal-500/20 text-teal-300 flex items-center justify-center shrink-0"><Sparkles className="w-4 h-4" /></span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-teal-300">Monthly Insight</p>
              <p className="text-xs text-[#F1F5F9] mt-0.5">{spendingInsight}</p>
            </div>
          </div>
          <button type="button" onClick={() => setActiveTab('analytics')} className="px-3 py-1.5 rounded-xl bg-card border border-slate-700/60 text-xs font-semibold text-teal-300 shrink-0 hover:border-teal-500/40 transition">Details</button>
        </div>
      )}

      <ChartCard
        title="Cash Flow Trend"
        subtitle={series.emptyPrefixUntil ? `No data before ${series.emptyPrefixUntil}` : 'Monthly income vs. spending overview'}
        right={
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-3 text-xs text-slate-300">
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-green-400" />Income</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-rose-400" />Expense</span>
            </div>
            <div className="flex gap-1 bg-obsidian/70 p-1 rounded-xl border border-slate-800">
              {['1M', '3M', '6M', '1Y'].map((r) => (
                <button key={r} type="button" onClick={() => setHomeTrendRange(r)} className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${homeTrendRange === r ? 'bg-teal-400 text-slate-950' : 'text-slate-300 hover:text-[#F1F5F9]'}`}>
                  {r}
                </button>
              ))}
            </div>
          </div>
        }
      >
        <div className="overflow-x-auto no-scrollbar">
          <div
            className="grid gap-2.5 items-end h-36 pt-5"
            style={{
              gridTemplateColumns: `repeat(${Math.max(1, trendBars.length)}, minmax(0, 1fr))`,
              minWidth: trendBars.length > 6 ? `${trendBars.length * 44}px` : undefined
            }}
          >
            {trendBars.map((expVal, idx) => {
              const incVal = incBars[idx] || 0;
              const isLast = idx === trendBars.length - 1;
              const incH = incVal > 0 ? Math.max(12, Math.round((incVal / maxBar) * 100)) : 6;
              const expH = expVal > 0 ? Math.max(12, Math.round((expVal / maxBar) * 100)) : 6;
              return (
                <div key={idx} className="flex flex-col items-center justify-end h-full gap-1.5">
                  <span className={`text-xs font-semibold tabular-nums ${isLast ? 'px-1.5 py-0.5 rounded-md bg-teal-500/15 border border-teal-500/30 text-teal-300' : 'text-slate-300'}`}>
                    {expVal > 0 ? formatCompactINR(expVal) : '₹0'}
                  </span>
                  <div className="w-full flex items-end justify-center gap-1.5 flex-1 min-h-0">
                    <div className="w-3 sm:w-4 rounded-t-md bg-green-400/80 transition-all duration-500" style={{ height: `${incH}%` }} title={`Income: ${formatINR(incVal)}`} />
                    <div className={`w-3 sm:w-4 rounded-t-md ${isLast ? 'bg-rose-400' : 'bg-rose-500/70'} transition-all duration-500`} style={{ height: `${expH}%` }} title={`Expense: ${formatINR(expVal)}`} />
                  </div>
                  <span className={`text-xs ${isLast ? 'text-teal-300 font-semibold' : 'text-slate-300'}`}>{trendLabels[idx] || ''}</span>
                </div>
              );
            })}
          </div>
        </div>
      </ChartCard>

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="kosh-card p-4 sm:p-5 space-y-3">
          <SectionHeader
            title="Recent Transactions"
            action={<button type="button" onClick={() => setActiveTab('timeline')} className="text-xs text-teal-400 hover:underline font-medium">View all →</button>}
          />
          <div className="space-y-2">
            {recentTxs.length ? (
              recentTxs.map((t) => (
                <TransactionItem
                  key={t.id}
                  tx={t}
                  accounts={accounts}
                  onEdit={(tx) => openModal('TRANSACTION', { editTx: tx })}
                  onDelete={deleteTransaction}
                />
              ))
            ) : (
              <EmptyState icon={ArrowLeftRight} title="No transactions yet" description="Use Quick Actions above to record your first income or expense." />
            )}
          </div>
        </div>

        <div className="kosh-card p-4 sm:p-5 space-y-3">
          <SectionHeader
            title="Upcoming Dues"
            action={<button type="button" onClick={() => setActiveTab('planning')} className="text-xs text-teal-400 hover:underline font-medium">Manage →</button>}
          />
          <div className="space-y-2">
            {upcomingObs.length || upcomingCcs.length ? (
              <>
                {upcomingCcs.slice(0, 2).map(({ cc, status }) => {
                  const diff = daysUntilDayOfMonth(Number(cc.dueDay) || 5);
                  const dueLabel = diff < 0 ? `${Math.abs(diff)}d overdue` : diff === 0 ? 'Due today' : diff === 1 ? 'Due tomorrow' : `Due in ${diff} days`;
                  const dueAmount = status.stmtGenerated ? status.statementDue : status.totalBal;
                  return (
                    <div key={cc.id} className="flex items-center justify-between gap-2 p-3 rounded-xl bg-obsidian/70 border border-slate-800/90">
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <span className="w-9 h-9 rounded-xl bg-rose-500/15 text-rose-400 flex items-center justify-center shrink-0"><CreditCard className="w-4 h-4" /></span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#F1F5F9]">{cc.name}</p>
                          <p className="text-xs text-rose-400">{dueLabel}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-sm font-bold text-[#F1F5F9] tabular-nums">{displayAmt(dueAmount)}</span>
                        <button type="button" onClick={() => openModal('TRANSACTION', { defaultType: 'TRANSFER', preselectAccId: cc.id })} className="h-9 px-3 rounded-xl bg-teal-500/15 hover:bg-teal-500/25 text-teal-300 text-xs font-semibold">Pay</button>
                      </div>
                    </div>
                  );
                })}
                {upcomingObs.slice(0, 4).map((ob) => (
                  <div key={ob.id} className="flex items-center justify-between gap-2 p-3 rounded-xl bg-obsidian/70 border border-slate-800/90">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <span className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-300 flex items-center justify-center shrink-0"><CalendarClock className="w-4 h-4" /></span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#F1F5F9]">{formatTitleCase(ob.title)}</p>
                        <p className="text-xs text-slate-300">Monthly on the {ordinal(ob.dueDay)}{ob.remainingMonths ? ` · ${ob.remainingMonths}m left` : ''}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-sm font-semibold text-rose-400 tabular-nums">{displayAmt(ob.amount)}</span>
                      <button type="button" onClick={() => payObligation(ob.id)} className="h-9 px-3 rounded-xl bg-teal-500/15 hover:bg-teal-500/25 text-teal-300 text-xs font-semibold">Pay</button>
                    </div>
                  </div>
                ))}
              </>
            ) : (
              <EmptyState icon={CheckCircle2} title="All caught up" description="No pending bills, card dues, or EMIs this month." />
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
