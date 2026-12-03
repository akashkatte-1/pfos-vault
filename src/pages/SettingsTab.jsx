import React, { useState, useEffect } from 'react';
import { Download, FileSpreadsheet, KeyRound, LogOut, Shield, UserCheck } from 'lucide-react';
import { api } from '../api/client.js';
import { useApp } from '../context/AppContext.jsx';
import { todayISO } from '../utils/format.js';
import { computeMetrics } from '../utils/finance.js';
import { PrimaryButton, SecondaryButton } from '../components/ui/Buttons.jsx';
import DateField from '../components/ui/DateField.jsx';

export default function SettingsTab() {
  const {
    session, recoveryStatus, vault, vaultStats,
    exportVaultJson, updateUserProfile, resetVault, logout, openModal, setActiveTab, setRoute, showToast
  } = useApp();

  const [profileName, setProfileName] = useState(session?.name || '');
  const [profileEmail, setProfileEmail] = useState(session?.email || '');
  const [profileMobile, setProfileMobile] = useState(session?.mobileNo || '');
  const [profileDob, setProfileDob] = useState(session?.dob || '');
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    setProfileName(session?.name || '');
    setProfileEmail(session?.email || '');
    setProfileMobile(session?.mobileNo || '');
    setProfileDob(session?.dob || '');
  }, [session?.name, session?.email, session?.mobileNo, session?.dob]);

  const ns = vault?.notificationSettings || {
    dailyReviewEnabled: true,
    dailyReviewTime: '21:00',
    creditCardDueEnabled: true,
    creditCardStatementEnabled: true
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await updateUserProfile({
        name: profileName,
        email: profileEmail,
        mobileNo: profileMobile,
        dob: profileDob
      });
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleDownloadReportCsv = () => {
    if (!vault) return;
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const accountsMap = new Map((vault.accounts || []).map((a) => [a.id, a.name]));
    const metrics = computeMetrics(vault);
    const lines = [];

    lines.push(['Kosh Financial Report', todayISO(), session?.email || ''].map(esc).join(','));
    lines.push(['Net Worth', metrics.netWorth, 'Liquid Assets', metrics.liquidAssets, 'Monthly Income', metrics.monthlyIncome, 'Monthly Expenses', metrics.monthlyExpenses].map(esc).join(','));
    lines.push('');

    lines.push(['ACCOUNTS', 'Name', 'Type', 'Profile', 'Balance', 'Interest Rate %'].map(esc).join(','));
    for (const a of (vault.accounts || [])) {
      lines.push(['Account', a.name, a.type, a.profile, a.balance, a.interestRate || 0].map(esc).join(','));
    }
    lines.push('');

    lines.push(['TRANSACTIONS', 'Date', 'Type', 'Merchant / Title', 'Category', 'Account', 'Amount', 'Method', 'Notes'].map(esc).join(','));
    for (const t of (vault.transactions || [])) {
      lines.push([
        'Transaction',
        t.date,
        t.type,
        t.merchant || t.category,
        t.category,
        accountsMap.get(t.accountId) || '',
        t.amount,
        t.method || '',
        t.notes || ''
      ].map(esc).join(','));
    }

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kosh-report-${todayISO()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Financial report downloaded.');
  };

  const confirmReset = (mode) => {
    openModal('CONFIRM', {
      title: mode === 'EMPTY' ? 'Start Fresh?' : 'Load Sample Data?',
      message: 'This will replace your current records. Download your data first if you want to keep existing records.',
      confirmLabel: mode === 'EMPTY' ? 'Reset All Data' : 'Load Sample Data',
      tone: mode === 'EMPTY' ? 'danger' : 'primary',
      onConfirm: () => resetVault(mode)
    });
  };

  const confirmDeleteAccount = () => {
    openModal('CONFIRM', {
      title: 'Delete Account Credentials?',
      message: 'This permanently deletes your account and server vault. Download your data first if you want to keep your records.',
      confirmLabel: 'Delete Account',
      tone: 'danger',
      onConfirm: async () => {
        try {
          await api.deleteAccount();
          window.location.reload();
        } catch (err) {
          showToast(err.message, 'error');
        }
      }
    });
  };

  return (
    <div className="space-y-4 animate-fade-up">
      <form onSubmit={handleSaveProfile} className="kosh-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#F1F5F9]">User Profile &amp; Account</h3>
            <p className="text-xs text-[#94A3B8] mt-0.5">Manage your name, email, mobile number, and date of birth ({session?.role})</p>
          </div>
          <div className="flex flex-wrap gap-2 md:hidden">
            {session?.permissions?.includes('admin:access') ? (
              <button type="button" onClick={() => setRoute('admin')} className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-semibold">
                <Shield className="w-3.5 h-3.5" /> Admin Console
              </button>
            ) : null}
            <SecondaryButton icon={LogOut} onClick={logout}>Log Out</SecondaryButton>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-[#94A3B8] mb-1">Full Name</label>
            <input type="text" required value={profileName} onChange={(e) => setProfileName(e.target.value)} className="w-full h-10 bg-obsidian border border-slate-700/70 focus:border-emerald-500 rounded-xl px-3 text-xs text-[#F1F5F9] focus:outline-none" />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#94A3B8] mb-1">Email Address</label>
            <input type="email" required value={profileEmail} onChange={(e) => setProfileEmail(e.target.value)} className="w-full h-10 bg-obsidian border border-slate-700/70 focus:border-emerald-500 rounded-xl px-3 text-xs text-[#F1F5F9] focus:outline-none" />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#94A3B8] mb-1">Mobile Number</label>
            <input type="tel" value={profileMobile} onChange={(e) => setProfileMobile(e.target.value)} placeholder="+91 9876543210" className="w-full h-10 bg-obsidian border border-slate-700/70 focus:border-emerald-500 rounded-xl px-3 text-xs text-[#F1F5F9] focus:outline-none" />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#94A3B8] mb-1">Date of Birth</label>
            <DateField value={profileDob} onChange={setProfileDob} placeholder="Select DOB" clearable />
          </div>
        </div>
        <PrimaryButton icon={UserCheck} type="submit" disabled={savingProfile}>
          {savingProfile ? 'Saving Profile...' : 'Save Account Details'}
        </PrimaryButton>
      </form>

      <section className="kosh-card p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-[#F1F5F9]">Password &amp; Recovery</h3>
            <span className={`text-[10px] px-2 py-0.5 rounded-full ${recoveryStatus?.hasSecurityQuestion ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`}>
              {recoveryStatus?.hasSecurityQuestion ? 'Recovery Configured' : 'Setup Recommended'}
            </span>
          </div>
          <p className="text-xs text-[#94A3B8] mt-0.5">Update password, security question, or generate a personal recovery code.</p>
        </div>
        <PrimaryButton icon={KeyRound} onClick={() => openModal('PASSWORD_SECURITY')}>Manage Security</PrimaryButton>
      </section>

      <section className="kosh-card p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[#F1F5F9]">Notifications &amp; Preferences</h3>
          <p className="text-xs text-[#94A3B8] mt-0.5">
            Daily Review: {ns.dailyReviewEnabled ? `On (${ns.dailyReviewTime || '21:00'})` : 'Off'} · Card Due: {ns.creditCardDueEnabled ? 'On' : 'Off'} · Statement: {ns.creditCardStatementEnabled ? 'On' : 'Off'}
          </p>
        </div>
        <SecondaryButton onClick={() => setActiveTab('assistant')}>Manage Preferences</SecondaryButton>
      </section>

      <section className="kosh-card border-rose-500/20 p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[#F1F5F9]">Reset Data &amp; Account Removal</h3>
          <p className="text-xs text-[#94A3B8] mt-0.5">Clear records to start fresh, load sample data, or remove your account.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <SecondaryButton onClick={() => confirmReset('SAMPLE')}>Load Sample Data</SecondaryButton>
          <button type="button" onClick={() => confirmReset('EMPTY')} className="h-9 px-3.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-semibold hover:bg-rose-500/25 transition">Start Fresh</button>
          <button type="button" onClick={confirmDeleteAccount} className="h-9 px-3.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-semibold hover:bg-rose-500/25 transition">Delete Account</button>
        </div>
      </section>

      <section className="kosh-card p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[#F1F5F9]">Download Data &amp; Report</h3>
          <p className="text-xs text-[#94A3B8] mt-0.5">Export your full vault JSON backup or download a CSV summary report ({vaultStats.sizeKB} KB)</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <SecondaryButton icon={FileSpreadsheet} onClick={handleDownloadReportCsv}>Download Report (.csv)</SecondaryButton>
          <PrimaryButton icon={Download} onClick={exportVaultJson}>Download Data (.json)</PrimaryButton>
        </div>
      </section>
    </div>
  );
}
