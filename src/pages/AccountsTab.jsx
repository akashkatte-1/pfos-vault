import React from 'react';
import { Landmark, Banknote, Smartphone, CreditCard, IdCard, Layers, Plus, Wallet } from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { formatINR } from '../utils/format.js';
import { byProfile, computeMetrics } from '../utils/finance.js';
import SectionHeader from '../components/ui/SectionHeader.jsx';
import SummaryCard from '../components/ui/SummaryCard.jsx';
import AccountCard from '../components/ui/AccountCard.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';
import { PrimaryButton } from '../components/ui/Buttons.jsx';

const GROUPS = [
  { key: 'BANK', title: 'Bank Accounts', icon: Landmark, accent: 'text-emerald-400' },
  { key: 'CASH', title: 'Cash', icon: Banknote, accent: 'text-amber-400' },
  { key: 'WALLET', title: 'Digital Wallets', icon: Smartphone, accent: 'text-teal-300' },
  { key: 'CREDIT_CARD', title: 'Credit Cards', icon: CreditCard, accent: 'text-rose-400' },
  { key: 'DEBIT_CARD', title: 'Debit Cards', icon: IdCard, accent: 'text-slate-300' }
];

export default function AccountsTab() {
  const { vault, openModal, deleteAccount } = useApp();
  if (!vault) return null;
  const accounts = byProfile(vault, vault.accounts);
  const m = computeMetrics(vault);

  return (
    <div className="space-y-5 animate-fade-up">
      <SectionHeader
        title="Accounts & Cards"
        subtitle="Tap any account to view full details & transaction history"
        action={<PrimaryButton icon={Plus} onClick={() => openModal('ACCOUNT')}>Add Account</PrimaryButton>}
      />

      <section className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <SummaryCard
          label="Liquid Balance"
          icon={Landmark}
          iconTone="bg-emerald-500/15 text-emerald-400"
          value={<p className="text-lg font-bold text-[#F1F5F9] tabular-nums">{formatINR(m.liquidAssets)}</p>}
        />
        <SummaryCard
          label="Credit Card Dues"
          icon={CreditCard}
          iconTone="bg-rose-500/15 text-rose-400"
          value={<p className="text-lg font-bold text-rose-400 tabular-nums">{formatINR(m.creditCardDues)}</p>}
          delta={<p className="text-[10px] text-[#94A3B8]">{Math.round(m.creditUtilization)}% limit utilized</p>}
        />
        <SummaryCard
          label="Active Accounts"
          icon={Layers}
          iconTone="bg-teal-500/15 text-teal-300"
          className="col-span-2 sm:col-span-1"
          value={<p className="text-lg font-bold text-[#F1F5F9] tabular-nums">{accounts.length}</p>}
          delta={<p className="text-[10px] text-[#94A3B8]">Across {vault.activeProfile === 'ALL' ? 'all profiles' : vault.activeProfile}</p>}
        />
      </section>

      {accounts.length ? (
        <div className="space-y-6">
          {GROUPS.map((g) => {
            const items = accounts.filter((a) => a.type === g.key);
            if (!items.length) return null;
            const Icon = g.icon;
            return (
              <section key={g.key}>
                <h4 className="text-xs uppercase tracking-wider font-semibold text-[#94A3B8] mb-3 flex items-center gap-2">
                  <Icon className={`w-4 h-4 ${g.accent}`} /> {g.title} ({items.length})
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {items.map((acc) => (
                    <AccountCard
                      key={acc.id}
                      acc={acc}
                      onDetails={(id) => openModal('ACCOUNT_DETAILS', { accountId: id })}
                      onEdit={(a) => openModal('ACCOUNT', { editAcc: a })}
                      onDelete={deleteAccount}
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
