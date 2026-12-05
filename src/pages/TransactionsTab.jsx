import React, { useState, useMemo } from 'react';
import { Search, Plus, Receipt, Upload } from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { formatINR, todayISO, daysAgoISO } from '../utils/format.js';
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
      <section className="space-y-3">
        <SectionHeader
          title="Transactions"
          subtitle={`${count} matching entr${count === 1 ? 'y' : 'ies'}`}
          action={
            <>
              <SecondaryButton icon={Upload} onClick={() => openModal('CSV_IMPORT')}>Import CSV</SecondaryButton>
              <PrimaryButton icon={Plus} onClick={() => openModal('TRANSACTION', { defaultType: 'EXPENSE' })}>Add Transaction</PrimaryButton>
            </>
          }
        />

        <div className="kosh-card p-3 sm:p-3.5 space-y-2.5">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search merchant, category, notes..."
                className="w-full h-10 bg-obsidian border border-slate-700/70 rounded-xl pl-9 pr-3.5 text-xs text-[#F1F5F9] placeholder-[#94A3B8] focus:outline-none focus:border-emerald-500/70 focus:ring-2 focus:ring-emerald-500/15 transition"
              />
            </div>
            <div className="grid grid-cols-2 sm:flex gap-2.5 shrink-0">
              <SelectField
                value={accountId}
                onChange={setAccountId}
                surface="obsidian"
                className="w-full sm:w-44"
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
                className="w-full sm:w-40"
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
      </section>

      <section className="space-y-4">
        {dates.length ? (
          dates.map((dt) => {
            const list = grouped[dt];
            const daySpent = list.filter((x) => x.type === 'EXPENSE').reduce((s, x) => s + Number(x.amount), 0);
            const dayIn = list.filter((x) => x.type === 'INCOME').reduce((s, x) => s + Number(x.amount), 0);
            const label = dt === todayISO() ? `Today · ${dt}` : dt === daysAgoISO(1) ? `Yesterday · ${dt}` : dt;
            return (
              <div key={dt} className="kosh-card p-4 space-y-2.5">
                <div className="flex items-center justify-between pb-2 border-b border-slate-800/80">
                  <h4 className="text-xs font-semibold text-slate-300">{label}</h4>
                  <div className="flex items-center gap-3 text-[11px] tabular-nums">
                    {dayIn > 0 ? <span className="text-emerald-400 font-semibold">+{formatINR(dayIn)}</span> : null}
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
            description="Try clearing your filters or use Add Transaction above."
          />
        )}
      </section>
    </div>
  );
}
