import React, { useRef, useState, useEffect } from 'react';
import { Download, Upload, Database, KeyRound, LogOut, Shield, UserCheck, X } from 'lucide-react';
import { api } from '../api/client.js';
import { useApp } from '../context/AppContext.jsx';
import { PrimaryButton, SecondaryButton } from '../components/ui/Buttons.jsx';
import DateField from '../components/ui/DateField.jsx';

export default function SettingsTab() {
  const {
    session, recoveryStatus, vault, vaultStats,
    exportVaultJson, importVaultJson, previewSqliteFile, importVaultSqlite,
    updateUserProfile, resetVault, logout, openModal, setActiveTab, setRoute, showToast
  } = useApp();

  const fileRef = useRef(null);
  const sqliteRef = useRef(null);

  const [profileName, setProfileName] = useState(session?.name || '');
  const [profileEmail, setProfileEmail] = useState(session?.email || '');
  const [profileMobile, setProfileMobile] = useState(session?.mobileNo || '');
  const [profileDob, setProfileDob] = useState(session?.dob || '');
  const [savingProfile, setSavingProfile] = useState(false);

  const [sqliteDraft, setSqliteDraft] = useState(null); // { filename, base64, report }
  const [sqliteMode, setSqliteMode] = useState('REPLACE'); // 'REPLACE' | 'MERGE'
  const [importingSqlite, setImportingSqlite] = useState(false);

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

  const handleImportFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(reader.result);
        await importVaultJson(parsed);
      } catch (err) {
        showToast('Import failed: ' + err.message, 'error');
      }
      e.target.value = '';
    };
    reader.readAsText(file);
  };

  const handleSelectSqliteFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const dataUrl = String(reader.result || '');
        const base64 = dataUrl.includes(',') ? dataUrl.split(',').pop() : dataUrl;
        const preview = await previewSqliteFile({ filename: file.name, base64 });
        setSqliteDraft({ filename: file.name, base64, report: preview.report });
      } catch (err) {
        showToast('SQLite read failed: ' + err.message, 'error');
      }
      e.target.value = '';
    };
    reader.readAsDataURL(file);
  };

  const handleConfirmSqliteImport = async () => {
    if (!sqliteDraft) return;
    setImportingSqlite(true);
    try {
      await importVaultSqlite({
        filename: sqliteDraft.filename,
        base64: sqliteDraft.base64,
        mode: sqliteMode
      });
      setSqliteDraft(null);
    } catch (err) {
      showToast('SQLite import failed: ' + err.message, 'error');
    } finally {
      setImportingSqlite(false);
    }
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

  const confirmReset = (mode) => {
    openModal('CONFIRM', {
      title: mode === 'EMPTY' ? 'Start Fresh?' : 'Load Sample Data?',
      message: 'This will replace your current records. Export a database backup first if you want to keep your existing data.',
      confirmLabel: mode === 'EMPTY' ? 'Reset All Data' : 'Load Sample Data',
      tone: mode === 'EMPTY' ? 'danger' : 'primary',
      onConfirm: () => resetVault(mode)
    });
  };

  const confirmDeleteAccount = () => {
    openModal('CONFIRM', {
      title: 'Delete Account Credentials?',
      message: 'This permanently deletes your account and server vault. Export a backup first if you want to keep your records.',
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
      <section className="kosh-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[#F1F5F9]">Data Backup, SQLite Import &amp; Restore</h3>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              Synced vault ({vaultStats.sizeKB} KB · {vaultStats.backend})
            </p>
          </div>
          <span className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300">
            Encrypted Server Session
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          <PrimaryButton icon={Download} onClick={exportVaultJson}>Export JSON Backup</PrimaryButton>
          <SecondaryButton icon={Upload} onClick={() => fileRef.current?.click()}>Import JSON Backup</SecondaryButton>
          <SecondaryButton icon={Database} onClick={() => sqliteRef.current?.click()}>Import .sqlite File</SecondaryButton>
          <input ref={fileRef} type="file" accept=".json,.pfos" onChange={handleImportFile} className="hidden" />
          <input ref={sqliteRef} type="file" accept=".sqlite,.db,.sqlite3" onChange={handleSelectSqliteFile} className="hidden" />
        </div>

        {sqliteDraft ? (
          <div className="p-4 rounded-xl bg-obsidian/80 border border-emerald-500/35 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h4 className="text-xs font-semibold text-emerald-300">SQLite Database Inspected: {sqliteDraft.filename}</h4>
                <p className="text-[11px] text-[#94A3B8] mt-0.5">
                  Tables found: {(sqliteDraft.report?.tablesFound || []).join(', ') || 'None'}
                </p>
              </div>
              <button type="button" onClick={() => setSqliteDraft(null)} className="text-[#94A3B8] hover:text-[#F1F5F9]">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              {[
                ['Accounts', sqliteDraft.report?.counts?.accounts || 0],
                ['Transactions', sqliteDraft.report?.counts?.transactions || 0],
                ['Investments', sqliteDraft.report?.counts?.investments || 0],
                ['Loans', sqliteDraft.report?.counts?.loans || 0],
                ['Bills / Dues', sqliteDraft.report?.counts?.obligations || 0],
                ['Recurring', sqliteDraft.report?.counts?.recurringRules || 0],
                ['Budgets', sqliteDraft.report?.counts?.budgets || 0],
                ['Goals', sqliteDraft.report?.counts?.goals || 0]
              ].map(([label, val]) => (
                <div key={label} className="px-3 py-2 rounded-lg bg-card border border-slate-800">
                  <span className="block text-[10px] text-[#94A3B8]">{label}</span>
                  <strong className="text-sm font-bold text-[#F1F5F9] tabular-nums">{val}</strong>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-3 text-xs text-[#94A3B8]">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="radio" name="sqliteMode" value="REPLACE" checked={sqliteMode === 'REPLACE'} onChange={() => setSqliteMode('REPLACE')} className="accent-emerald-500" />
                  <span>Replace existing data</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="radio" name="sqliteMode" value="MERGE" checked={sqliteMode === 'MERGE'} onChange={() => setSqliteMode('MERGE')} className="accent-emerald-500" />
                  <span>Merge into existing data</span>
                </label>
              </div>
              <PrimaryButton icon={Database} onClick={handleConfirmSqliteImport} disabled={importingSqlite}>
                {importingSqlite ? 'Loading into App & DB...' : 'Load into App & MongoDB'}
              </PrimaryButton>
            </div>
          </div>
        ) : null}
      </section>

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
            <input type="text" required value={profileName} onChange={(e) => setProfileName(e.target.value)} className="w-full bg-obsidian border border-slate-700/70 focus:border-emerald-500 rounded-xl px-3 py-2 text-xs text-[#F1F5F9] focus:outline-none" />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#94A3B8] mb-1">Email Address</label>
            <input type="email" required value={profileEmail} onChange={(e) => setProfileEmail(e.target.value)} className="w-full bg-obsidian border border-slate-700/70 focus:border-emerald-500 rounded-xl px-3 py-2 text-xs text-[#F1F5F9] focus:outline-none" />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#94A3B8] mb-1">Mobile Number</label>
            <input type="tel" value={profileMobile} onChange={(e) => setProfileMobile(e.target.value)} placeholder="+91 9876543210" className="w-full bg-obsidian border border-slate-700/70 focus:border-emerald-500 rounded-xl px-3 py-2 text-xs text-[#F1F5F9] focus:outline-none" />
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
    </div>
  );
}
