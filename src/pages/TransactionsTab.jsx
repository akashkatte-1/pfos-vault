import React, { useState, useMemo } from 'react';
import { Search, Plus, Receipt, Upload, SlidersHorizontal, X } from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { formatINR, formatHumanDate } from '../utils/format.js';
import { byProfile } from '../utils/finance.js';
import SectionHeader from '../components/ui/SectionHeader.jsx';
import FilterChips from '../components/ui/FilterChips.jsx';
import TransactionItem from '../components/ui/TransactionItem.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';
import SelectField from '../components/ui/SelectField.jsx';
import { PrimaryButton, SecondaryButton } from '../components/ui/Buttons.jsx';

export default function TransactionsTab() {
  const { vault, openModal, deleteTransaction } = useApp();
  const [search, setSearch] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [type, setType] = useState('ALL');
  const [accountId, setAccountId] = useState('ALL');
  const [category, setCategory] = useState('ALL');
  const [sortMode, setSortMode] = useState('DATE_DESC');

  const accounts = useMemo(() => (vault ? byProfile(vault, vault.accounts) : []), [vault]);
  const allTxs = useMemo(() => (vault ? byProfile(vault, vault.transactions) : []), [vault]);

  const categoryChips = useMemo(() => {
    const set = new Set();
    allTxs.forEach((t) => { if (t.category) set.add(t.category); });
    return [{ id: 'ALL', label: 'All Categories' }, ...Array.from(set).sort().map((c) => ({ id: c, label: c }))];
  }, [allTxs]);

  const activeFilterCount = (type !== 'ALL' ? 1 : 0) + (accountId !== 'ALL' ? 1 : 0) + (category !== 'ALL' ? 1 : 0) + (sortMode !== 'DATE_DESC' ? 1 : 0);

  const { dates, grouped, count } = useMemo(() => {
    let txs = allTxs.slice();
    if (type !== 'ALL') txs = txs.filter((t) => t.type === type);
    if (accountId !== 'ALL') txs = txs.filter((t) => t.accountId === accountId || t.toAccountId === accountId);
    if (category !== 'ALL') txs = txs.filter((t) => (t.category || '').toLowerCase() === category.toLowerCase());
    if (search.trim()) {
      const q = search.toLowerCase();
      txs = txs.filter((t) =>
        (t.merchant || '').toLowerCase().includes(q)
        || (t.category || '').toLowerCase().includes(q)
        || (t.notes || '').toLowerCase().includes(q)
        || (t.method || '').toLowerCase().includes(q)
      );
    }

    if (sortMode === 'DATE_ASC') txs.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
    else if (sortMode === 'AMT_DESC') txs.sort((a, b) => Number(b.amount || 0) - Number(a.amount || 0));
    else if (sortMode === 'AMT_ASC') txs.sort((a, b) => Number(a.amount || 0) - Number(b.amount || 0));
    else txs.sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || '')));

    const isAmountSort = sortMode === 'AMT_DESC' || sortMode === 'AMT_ASC';
    const grp = {};
    txs.forEach((t) => {
      const k = isAmountSort ? 'Sorted Results' : (t.date || 'Unknown');
      if (!grp[k]) grp[k] = [];
      grp[k].push(t);
    });
    const keys = isAmountSort
      ? (txs.length ? ['Sorted Results'] : [])
      : Object.keys(grp).sort((a, b) => (sortMode === 'DATE_ASC' ? a.localeCompare(b) : b.localeCompare(a)));

    return { dates: keys, grouped: grp, count: txs.length };
  }, [allTxs, type, accountId, category, search, sortMode]);

  if (!vault) return null;

  return (
    <div className="space-y-4 animate-fade-up">
      <SectionHeader
        title="Activity"
        subtitle={`${count} matching entr${count === 1 ? 'y' : 'ies'}`}
        action={
          <>
            <SecondaryButton icon={Upload} onClick={() => openModal('CSV_IMPORT')}>CSV</SecondaryButton>
            <PrimaryButton icon={Plus} onClick={() => openModal('TRANSACTION', { defaultType: 'EXPENSE' })}>Add</PrimaryButton>
          </>
        }
      />

      <div className="sticky top-14 z-20 bg-obsidian/95 backdrop-blur-lg py-2 -mx-1 px-1 space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-300 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search merchant, category, notes..."
              className="w-full h-11 bg-card border border-slate-700/70 rounded-xl pl-10 pr-4 text-xs text-[#F1F5F9] placeholder-slate-400 focus:outline-none focus:border-teal-400/70"
            />
          </div>
          <button
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            className={`h-11 px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 shrink-0 transition ${
              filtersOpen || activeFilterCount > 0
                ? 'bg-teal-500/15 border-teal-500/40 text-teal-300'
                : 'bg-card border-slate-700/70 text-slate-200 hover:border-slate-600'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span>Filter</span>
            {activeFilterCount > 0 ? (
              <span className="w-5 h-5 rounded-full bg-teal-400 text-slate-950 text-[11px] font-bold flex items-center justify-center">{activeFilterCount}</span>
            ) : null}
          </button>
        </div>

        {filtersOpen ? (
          <div className="kosh-card p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#F1F5F9]">Filter &amp; Sort</span>
              <div className="flex items-center gap-2">
                {activeFilterCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => { setType('ALL'); setAccountId('ALL'); setCategory('ALL'); setSortMode('DATE_DESC'); }}
                    className="text-xs text-teal-400 hover:underline font-medium"
                  >
                    Reset all
                  </button>
                ) : null}
                <button type="button" onClick={() => setFiltersOpen(false)} className="p-1 text-slate-300 hover:text-[#F1F5F9]"><X className="w-4 h-4" /></button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <SelectField
                value={accountId}
                onChange={setAccountId}
                surface="obsidian"
                ariaLabel="Filter by Account"
                options={[
                  { value: 'ALL', label: 'All Accounts' },
                  ...accounts.map((a) => ({ value: a.id, label: a.name }))
                ]}
              />
              <SelectField
                value={sortMode}
                onChange={setSortMode}
                surface="obsidian"
                align="right"
                ariaLabel="Sort Transactions"
                options={[
                  { value: 'DATE_DESC', label: 'Newest First' },
                  { value: 'DATE_ASC', label: 'Oldest First' },
                  { value: 'AMT_DESC', label: 'Highest Amount' },
                  { value: 'AMT_ASC', label: 'Lowest Amount' }
                ]}
              />
            </div>
            <FilterChips
              items={[
                { id: 'ALL', label: 'All Types' },
                { id: 'EXPENSE', label: 'Expenses' },
                { id: 'INCOME', label: 'Income' },
                { id: 'TRANSFER', label: 'Transfers' }
              ]}
              activeId={type}
              onSelect={setType}
              scrollable
              compact
            />
            {categoryChips.length > 1 ? (
              <FilterChips items={categoryChips} activeId={category} onSelect={setCategory} scrollable compact />
            ) : null}
          </div>
        ) : null}
      </div>

      <section className="space-y-4">
        {dates.length ? (
          dates.map((dt) => {
            const list = grouped[dt];
            const daySpent = list.filter((x) => x.type === 'EXPENSE').reduce((s, x) => s + Number(x.amount), 0);
            const dayIn = list.filter((x) => x.type === 'INCOME').reduce((s, x) => s + Number(x.amount), 0);
            const label = dt === 'Sorted Results' ? dt : formatHumanDate(dt);
            return (
              <div key={dt} className="kosh-card p-4 space-y-2.5">
                <div className="flex items-center justify-between pb-2 border-b border-slate-800/80">
                  <h4 className="text-xs font-semibold text-slate-200">{label}</h4>
                  <div className="flex items-center gap-3 text-xs tabular-nums">
                    {dayIn > 0 ? <span className="text-green-400 font-semibold">+{formatINR(dayIn)}</span> : null}
                    {daySpent > 0 ? <span className="text-rose-400 font-semibold">-{formatINR(daySpent)}</span> : null}
                  </div>
                </div>
                <div className="space-y-2">
                  {list.map((t) => (
                    <TransactionItem
                      key={t.id}
                      tx={t}
                      accounts={vault.accounts || []}
                      onEdit={(tx) => openModal('TRANSACTION', { editTx: tx })}
                      onDelete={deleteTransaction}
                    />
                  ))}
                </div>
              </div>
            );
          })
        ) : (
          <EmptyState
            icon={Receipt}
            title="No matching transactions"
            description="Try clearing your search or filters."
          />
        )}
      </section>
    </div>
  );
}
