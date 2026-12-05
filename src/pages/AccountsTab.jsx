import React, { useState } from 'react';
import { Landmark, Banknote, Smartphone, CreditCard, IdCard, Plus, Wallet, ChevronDown } from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { formatINR } from '../utils/format.js';
import { byProfile, computeMetrics } from '../utils/finance.js';
import SectionHeader from '../components/ui/SectionHeader.jsx';
import SummaryCard from '../components/ui/SummaryCard.jsx';
import AccountCard from '../components/ui/AccountCard.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';
import { PrimaryButton } from '../components/ui/Buttons.jsx';

const GROUPS = [
  { key: 'BANK', title: 'Bank Accounts', icon: Landmark, accent: 'text-teal-400' },
  { key: 'CASH', title: 'Cash', icon: Banknote, accent: 'text-amber-300' },
  { key: 'WALLET', title: 'Digital Wallets', icon: Smartphone, accent: 'text-teal-300' },
  { key: 'CREDIT_CARD', title: 'Credit Cards', icon: CreditCard, accent: 'text-rose-400' },
  { key: 'DEBIT_CARD', title: 'Debit Cards', icon: IdCard, accent: 'text-slate-300' }
];

export default function AccountsTab() {
  const { vault, openModal } = useApp();
  const [showLiquidBreakdown, setShowLiquidBreakdown] = useState(false);

  if (!vault) return null;
  const accounts = byProfile(vault, vault.accounts);
  const m = computeMetrics(vault);

  const utilLabel = m.creditCardDues <= 0
    ? '0% of limit used'
    : m.creditUtilization > 0 && m.creditUtilization < 1
      ? '<1% of limit used'
      : `${Math.round(m.creditUtilization)}% of limit used`;

  return (
    <div className="space-y-5 animate-fade-up">
      <SectionHeader
        title="Accounts"
        subtitle={`${accounts.length} account${accounts.length === 1 ? '' : 's'} · Tap an account for details`}
        action={<PrimaryButton icon={Plus} onClick={() => openModal('ACCOUNT')}>Add Account</PrimaryButton>}
      />

      <section className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2.5 sm:gap-3">
        <SummaryCard
          label="Liquid Balance"
          icon={Landmark}
          iconTone="bg-green-500/15 text-green-400"
          onClick={() => setShowLiquidBreakdown((v) => !v)}
          value={<p className="text-lg font-bold text-[#F1F5F9] tabular-nums">{formatINR(m.liquidAssets)}</p>}
          delta={
            showLiquidBreakdown ? (
              <p className="text-xs text-slate-300 tabular-nums leading-snug">
                Banks {formatINR(m.bankBalance)} · Cash {formatINR(m.cashBalance)}{m.walletBalance > 0 ? ` · Wallets ${formatINR(m.walletBalance)}` : ''}
              </p>
            ) : (
              <p className="text-xs text-slate-400 inline-flex items-center gap-1">
                <span>Tap for breakdown</span>
                <ChevronDown className="w-3 h-3" />
              </p>
            )
          }
        />
        <SummaryCard
          label="Credit Card Dues"
          icon={CreditCard}
          iconTone="bg-rose-500/15 text-rose-400"
          value={<p className="text-lg font-bold text-rose-400 tabular-nums">{formatINR(m.creditCardDues)}</p>}
          delta={<p className="text-xs text-slate-300 tabular-nums">{utilLabel}</p>}
        />
      </section>

      {accounts.length ? (
        <div className="space-y-6">
          {GROUPS.map((g) => {
            const items = accounts.filter((a) => a.type === g.key);
            if (!items.length) return null;
            const Icon = g.icon;
            const groupTotal = items.reduce((s, a) => s + Number(a.balance || 0), 0);
            return (
              <section key={g.key}>
                <h4 className="text-xs uppercase tracking-wider font-semibold text-slate-300 mb-3 flex items-center gap-2 tabular-nums">
                  <Icon className={`w-4 h-4 ${g.accent}`} />
                  <span>{g.title} ({items.length})</span>
                  {g.key !== 'DEBIT_CARD' ? <span className="text-slate-400 font-medium">· {formatINR(groupTotal)}</span> : null}
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {items.map((acc) => (
                    <AccountCard
                      key={acc.id}
                      acc={acc}
                      onDetails={(id) => openModal('ACCOUNT_DETAILS', { accountId: id })}
                      onPayBill={(id) => openModal('TRANSACTION', { defaultType: 'TRANSFER', preselectAccId: id })}
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <EmptyState
          icon={Wallet}
          title="No accounts added"
          description="Add your bank accounts, wallets, cash, or credit cards to start tracking."
        />
      )}
    </div>
  );
}
