import React, { useMemo } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  ArcElement,
  Filler,
  Tooltip,
  Legend
} from 'chart.js';
import { Line, Bar, Doughnut } from 'react-chartjs-2';
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, AlertCircle, Lightbulb } from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { formatINR } from '../utils/format.js';
import { byProfile, computeMetrics, computeAnalyticsSeries, computeFySummary } from '../utils/finance.js';
import FilterChips from '../components/ui/FilterChips.jsx';
import ChartCard from '../components/ui/ChartCard.jsx';
import SummaryCard from '../components/ui/SummaryCard.jsx';
import ProgressRing from '../components/ui/ProgressRing.jsx';
import Sparkline from '../components/ui/Sparkline.jsx';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, BarElement, ArcElement, Filler, Tooltip, Legend);

const RANGES = ['1M', '3M', '6M', '1Y', 'ALL'];
const CAT_COLORS = ['#14B8A6', '#F59E0B', '#FB7185', '#38BDF8', '#A855F7', '#4ADE80', '#F97316', '#EC4899'];

export default function AnalyticsTab() {
  const { vault, analyticsRange, setAnalyticsRange, openModal } = useApp();

  const data = useMemo(() => {
    if (!vault) return null;
    const m = computeMetrics(vault);
    const series = computeAnalyticsSeries(vault, analyticsRange);
    const catMap = {};
    byProfile(vault, vault.transactions).filter((t) => t.type === 'EXPENSE').forEach((t) => {
      const k = t.category || 'Other';
      catMap[k] = (catMap[k] || 0) + Number(t.amount || 0);
    });
    const catEntries = Object.entries(catMap).sort((a, b) => b[1] - a[1]);
    const totalCatExp = catEntries.reduce((s, [, v]) => s + v, 0);
    const fy = computeFySummary(vault);
    return { m, series, catEntries, totalCatExp, fy };
  }, [vault, analyticsRange]);

  if (!data) return null;
  const { m, series, catEntries, totalCatExp, fy } = data;
  const nwChange = series.range === '1M' ? series.nwDeltaPct : series.rangeNwDeltaPct;
  const nwDeltaLabel = nwChange !== null ? `${nwChange >= 0 ? '↑ +' : '↓ '}${nwChange}%` : 'Live snapshot';
  const showNwChart = (series.nwPointCount || nwVals.length) >= 2;
  const nwRangeSub = showNwChart
    ? `${series.chartLabels[0] || ''} → ${series.chartLabels[series.chartLabels.length - 1] || ''}`
    : (series.chartLabels[0] || 'This month');

  const healthLabel = m.healthScore >= 85 ? 'Excellent' : m.healthScore >= 65 ? 'Good' : m.healthScore >= 45 ? 'Fair' : 'Needs Care';
  const onTrackOk = m.trueFreeMoney >= 0;
  const emergOk = m.emergencyPct >= 40;
  const spendOk = series.prevExpense > 0 ? series.curExpense <= series.prevExpense : m.monthlyExpenses <= Math.max(m.monthlyIncome, 1);

  let insightText = `Your savings rate this month is ${m.healthBreakdown.savingsRate}%.`;
  if (series.expDeltaPct !== null && series.expDeltaPct < 0) {
    insightText = `Great! You're spending ${Math.abs(series.expDeltaPct)}% less than last month (${formatINR(series.prevExpense)}).`;
  } else if (series.expDeltaPct !== null && series.expDeltaPct > 0) {
    insightText = `Heads up: spending is ${series.expDeltaPct}% higher than last month (${formatINR(series.prevExpense)}).`;
  } else if (series.prevExpense > 0 && series.curExpense === series.prevExpense) {
    insightText = `Your spending matches last month (${formatINR(series.prevExpense)}).`;
  }

  const nwVals = series.chartNwValues || [0];
  const minNw = Math.min(...nwVals);
  const maxNw = Math.max(...nwVals);
  const nwSpread = maxNw - minNw;
  const nwSuggestedMin = minNw >= 0
    ? Math.max(0, Math.floor((minNw - Math.max(nwSpread * 1.5, minNw * 0.15)) / 1000) * 1000)
    : undefined;
  const nwSuggestedMax = maxNw > 0
    ? Math.ceil((maxNw + Math.max(nwSpread * 0.4, maxNw * 0.05)) / 1000) * 1000
    : undefined;

  const nwChartData = {
    labels: series.chartLabels,
    datasets: [{
      label: 'Net Worth (₹)',
      data: nwVals,
      borderColor: '#14B8A6',
      borderWidth: 2.5,
      backgroundColor: 'rgba(20, 184, 166, 0.15)',
      fill: true,
      tension: 0.36,
      pointBackgroundColor: '#2DD4BF',
      pointBorderColor: '#050B14',
      pointBorderWidth: 2,
      pointRadius: 4
    }]
  };

  const aoChartData = {
    labels: ['Banks', 'Cash', 'Wallets', 'Investments', 'Card Dues', 'EMIs/Bills', 'Borrowed'],
    datasets: [{
      data: [m.bankBalance, m.cashBalance, m.walletBalance, m.investmentsValue, m.creditCardDues, m.upcomingEmis + m.upcomingBillsRent + m.upcomingSubs, m.borrowedDue],
      backgroundColor: ['#00D6A0', '#14B8A6', '#38bdf8', '#6366f1', '#FB7185', '#f59e0b', '#f43f5e'],
      borderRadius: 8
    }]
  };

  const topCatEntries = catEntries.slice(0, 8);
  const catChartData = {
    labels: topCatEntries.length ? topCatEntries.map(([k]) => k) : ['No Expenses'],
    datasets: [{
      data: topCatEntries.length ? topCatEntries.map(([, v]) => v) : [1],
      backgroundColor: topCatEntries.length ? topCatEntries.map((_, idx) => CAT_COLORS[idx % CAT_COLORS.length]) : ['#1E293B'],
      borderWidth: 0
    }]
  };

  const commonScale = {
    x: { ticks: { color: '#94A3B8', font: { size: 11 } }, grid: { color: 'rgba(148,163,184,0.08)' } },
    y: { ticks: { color: '#94A3B8', font: { size: 11 } }, grid: { color: 'rgba(148,163,184,0.08)' } }
  };

  return (
    <div className="space-y-4 animate-fade-up">
      {series.hasMultiMonthData ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <FilterChips items={RANGES.map((r) => ({ id: r, label: r }))} activeId={series.range} onSelect={setAnalyticsRange} compact />
        </div>
      ) : null}

      <ChartCard
        title="Net Worth Trajectory"
        subtitle={nwRangeSub}
        right={
          <div className="text-right tabular-nums">
            <p className="text-xl sm:text-2xl font-extrabold text-[#F1F5F9]">{formatINR(m.netWorth)}</p>
            <div className="flex items-center justify-end gap-2 mt-0.5 text-xs">
              <span className={`font-semibold ${nwChange !== null && nwChange < 0 ? 'text-rose-400' : 'text-green-400'}`}>{nwDeltaLabel}</span>
              <span className="text-slate-400">Prev: {formatINR(series.prevNetWorth)}</span>
            </div>
          </div>
        }
      >
        {showNwChart ? (
          <div className="h-56 w-full">
            <Line
              data={nwChartData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                  x: commonScale.x,
                  y: { ...commonScale.y, suggestedMin: nwSuggestedMin, suggestedMax: nwSuggestedMax }
                }
              }}
            />
          </div>
        ) : (
          <div className="h-44 rounded-2xl bg-obsidian/55 border border-slate-800/80 flex flex-col items-center justify-center text-center px-4">
            <p className="text-sm font-semibold text-slate-200">Your trend appears after next month</p>
            <p className="text-xs text-slate-400 mt-1">Keep logging activity — month-over-month chart and range filters unlock automatically in month 2.</p>
          </div>
        )}
      </ChartCard>

      <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <SummaryCard
          label="Monthly Income"
          icon={ArrowDownLeft}
          iconTone="bg-green-500/15 text-green-400"
          value={<p className="text-xl font-bold text-green-400 tabular-nums">{formatINR(m.monthlyIncome)}</p>}
          delta={
            <div className="flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
              {series.incDeltaPct !== null ? (
                <span className={`font-semibold ${series.incDeltaPct < 0 ? 'text-rose-400' : 'text-green-400'}`}>
                  {series.incDeltaPct >= 0 ? '↑ +' : '↓ '}{series.incDeltaPct}%
                </span>
              ) : null}
              <span className="text-slate-400">vs {formatINR(series.prevIncome)} last month</span>
            </div>
          }
        />
        <SummaryCard
          label="Monthly Expenses"
          icon={ArrowUpRight}
          iconTone="bg-rose-500/15 text-rose-400"
          value={<p className="text-xl font-bold text-rose-400 tabular-nums">{formatINR(m.monthlyExpenses)}</p>}
          delta={
            <div className="flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
              {series.expDeltaPct !== null ? (
                <span className={`font-semibold ${series.expDeltaPct <= 0 ? 'text-green-400' : 'text-rose-400'}`}>
                  {series.expDeltaPct >= 0 ? '↑ +' : '↓ '}{series.expDeltaPct}%
                </span>
              ) : null}
              <span className="text-slate-400">vs {formatINR(series.prevExpense)} last month</span>
            </div>
          }
        />
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard title="Expense Breakdown" subtitle="Category-wise spending share">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <div className="h-48 w-full">
              <Doughnut data={catChartData} options={{ cutout: '68%', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }} />
            </div>
            <div className="space-y-2.5">
              {topCatEntries.length ? topCatEntries.map(([cat, amt], idx) => {
                const pct = totalCatExp > 0 ? Math.round((amt / totalCatExp) * 100) : 0;
                const col = CAT_COLORS[idx % CAT_COLORS.length];
                return (
                  <div key={cat} className="flex items-center justify-between text-xs gap-2">
                    <span className="flex items-center gap-2 text-slate-200 truncate">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: col }} />
                      <span className="truncate">{cat}</span>
                    </span>
                    <span className="font-semibold text-slate-300 tabular-nums shrink-0">{formatINR(amt)} · <span className="text-[#F1F5F9]">{pct}%</span></span>
                  </div>
                );
              }) : <p className="text-xs text-[#94A3B8]">No expense data yet.</p>}
            </div>
          </div>
        </ChartCard>

        <div onClick={() => openModal('HEALTH')} className="cursor-pointer kosh-card hover:border-emerald-500/35 p-5 flex flex-col justify-between gap-4 transition">
          <div>
            <h3 className="text-sm font-semibold text-[#F1F5F9] mb-4">Financial Health</h3>
            <div className="flex flex-col min-[380px]:flex-row items-center gap-4 sm:gap-5">
              <ProgressRing pct={m.healthScore} size={88} stroke={8} color={m.healthScore >= 75 ? '#00D6A0' : m.healthScore >= 50 ? '#f59e0b' : '#FB7185'} label={`${m.healthScore}`} />
              <div className="space-y-2 text-xs">
                <p className={`text-[11px] font-semibold ${m.healthScore >= 75 ? 'text-emerald-400' : m.healthScore >= 50 ? 'text-amber-400' : 'text-rose-400'}`}>{healthLabel} ({m.healthScore}/100)</p>
                {[
                  [onTrackOk, onTrackOk ? 'On Track' : 'Overcommitted'],
                  [emergOk, `Emergency Fund (${m.emergencyPct}%)`],
                  [spendOk, 'Controlled Spending']
                ].map(([ok, lbl]) => (
                  <div key={lbl} className="flex items-center gap-2 text-slate-200">
                    {ok ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : <AlertCircle className="w-4 h-4 text-amber-400" />}
                    <span>{lbl}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="kosh-insight-card p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-300 flex items-center justify-center shrink-0"><Lightbulb className="w-4 h-4" /></span>
              <p className="text-xs text-slate-200 leading-snug">{insightText}</p>
            </div>
            <Sparkline values={series.chartExpenseValues} strokeColor="#00D6A0" />
          </div>
        </div>
      </section>

      <ChartCard title="Assets vs. Liabilities" subtitle="Current distribution across accounts & obligations">
        <div className="h-60 w-full">
          <Bar data={aoChartData} options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { ticks: { color: '#94A3B8', font: { size: 10 } }, grid: { display: false } }, y: commonScale.y } }} />
        </div>
      </ChartCard>

      {fy ? (
        <section className="kosh-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#F1F5F9]">{fy.fyLabel} Tax &amp; Interest Summary</h3>
              <p className="text-[11px] text-[#94A3B8] mt-0.5">{fy.fyStart} to {fy.fyEnd} · Indian Financial Year snapshot</p>
            </div>
            <span className="text-[10px] font-semibold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300">
              Sec 80TTA Interest Ref: ₹10,000
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
            <div className="p-3 rounded-xl bg-obsidian/70 border border-slate-800/80">
              <span className="text-[10px] text-[#94A3B8] block">FY Income</span>
              <strong className="text-sm font-bold text-emerald-400">{formatINR(fy.fyIncome)}</strong>
            </div>
            <div className="p-3 rounded-xl bg-obsidian/70 border border-slate-800/80">
              <span className="text-[10px] text-[#94A3B8] block">FY Expenses</span>
              <strong className="text-sm font-bold text-rose-400">{formatINR(fy.fyExpense)}</strong>
            </div>
            <div className="p-3 rounded-xl bg-obsidian/70 border border-slate-800/80">
              <span className="text-[10px] text-[#94A3B8] block">Interest Earned</span>
              <strong className="text-sm font-bold text-teal-300">{formatINR(fy.fyInterest, true)}</strong>
            </div>
            <div className="p-3 rounded-xl bg-obsidian/70 border border-slate-800/80">
              <span className="text-[10px] text-[#94A3B8] block">80C / NPS (PPF/EPF)</span>
              <strong className="text-sm font-bold text-[#F1F5F9]">{formatINR(fy.taxSaving80c)}</strong>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
