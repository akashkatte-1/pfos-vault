import React from 'react';
import { AppProvider, useApp } from './context/AppContext.jsx';
import { getActiveReminders } from './utils/finance.js';

import Sidebar from './components/ui/Sidebar.jsx';
import AppHeader from './components/ui/AppHeader.jsx';
import BottomNavigation from './components/ui/BottomNavigation.jsx';
import Modal from './components/ui/Modal.jsx';
import ToastContainer from './components/ui/ToastContainer.jsx';
import ConfirmationModal from './components/ui/ConfirmationModal.jsx';

import TransactionModal from './components/modals/TransactionModal.jsx';
import AccountModal from './components/modals/AccountModal.jsx';
import AccountDetailsModal from './components/modals/AccountDetailsModal.jsx';
import InvestmentModal from './components/modals/InvestmentModal.jsx';
import LoanModal from './components/modals/LoanModal.jsx';
import SettleLoanModal from './components/modals/SettleLoanModal.jsx';
import ObligationModal from './components/modals/ObligationModal.jsx';
import RecurringModal from './components/modals/RecurringModal.jsx';
import BudgetModal from './components/modals/BudgetModal.jsx';
import GoalModal from './components/modals/GoalModal.jsx';
import VoiceModal from './components/modals/VoiceModal.jsx';
import SmsModal from './components/modals/SmsModal.jsx';
import CsvImportModal from './components/modals/CsvImportModal.jsx';
import SearchModal from './components/modals/SearchModal.jsx';
import HealthBreakdownModal from './components/modals/HealthBreakdownModal.jsx';
import PasswordSecurityModal from './components/modals/PasswordSecurityModal.jsx';

import AuthPage from './pages/AuthPage.jsx';
import AdminPage from './pages/AdminPage.jsx';
import HomeTab from './pages/HomeTab.jsx';
import AccountsTab from './pages/AccountsTab.jsx';
import TransactionsTab from './pages/TransactionsTab.jsx';
import PlanningTab from './pages/PlanningTab.jsx';
import RemindersTab from './pages/RemindersTab.jsx';
import AnalyticsTab from './pages/AnalyticsTab.jsx';
import SettingsTab from './pages/SettingsTab.jsx';

function ModalRouter() {
  const { modal, closeModal } = useApp();
  if (!modal) return null;
  const { type, props = {} } = modal;

  let content = null;
  if (type === 'TRANSACTION') content = <TransactionModal {...props} />;
  else if (type === 'ACCOUNT') content = <AccountModal {...props} />;
  else if (type === 'ACCOUNT_DETAILS') content = <AccountDetailsModal {...props} />;
  else if (type === 'INVESTMENT') content = <InvestmentModal {...props} />;
  else if (type === 'LOAN') content = <LoanModal {...props} />;
  else if (type === 'SETTLE_LOAN') content = <SettleLoanModal {...props} />;
  else if (type === 'OBLIGATION') content = <ObligationModal {...props} />;
  else if (type === 'RECURRING') content = <RecurringModal {...props} />;
  else if (type === 'BUDGET') content = <BudgetModal {...props} />;
  else if (type === 'GOAL') content = <GoalModal {...props} />;
  else if (type === 'VOICE') content = <VoiceModal />;
  else if (type === 'SMS') content = <SmsModal />;
  else if (type === 'CSV_IMPORT') content = <CsvImportModal />;
  else if (type === 'SEARCH') content = <SearchModal />;
  else if (type === 'HEALTH') content = <HealthBreakdownModal />;
  else if (type === 'PASSWORD_SECURITY') content = <PasswordSecurityModal />;
  else if (type === 'CONFIRM') content = <ConfirmationModal {...props} onClose={closeModal} />;

  return <Modal isOpen={Boolean(content)} onClose={closeModal}>{content}</Modal>;
}

function KoshShell() {
  const {
    authLoading, session, route, setRoute, vault, syncState, syncNow,
    activeTab, setActiveTab, switchProfile, openModal, modal, logout, toasts, dismissToast
  } = useApp();

  if (authLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-obsidian text-center gap-3 p-6">
        <div className="px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-[10px] font-semibold uppercase tracking-widest text-emerald-400">
          Personal Finance OS
        </div>
        <h2 className="text-3xl font-extrabold tracking-tight bg-gradient-to-r from-emerald-300 via-emerald-400 to-teal-200 bg-clip-text text-transparent">
          Kosh
        </h2>
        <p className="text-xs text-[#94A3B8]">Track. Plan. Grow.</p>
        <div className="w-6 h-6 mt-2 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!session) {
    return (
      <>
        <AuthPage />
        <ToastContainer toasts={toasts} />
      </>
    );
  }

  if (route === 'admin' && session.permissions?.includes('admin:access')) {
    return (
      <>
        <AdminPage />
        <ToastContainer toasts={toasts} />
      </>
    );
  }

  if (!vault) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-obsidian text-center gap-3 p-6">
        <h2 className="text-2xl font-extrabold bg-gradient-to-r from-emerald-300 to-emerald-500 bg-clip-text text-transparent">Kosh</h2>
        <p className="text-xs text-[#94A3B8]">Syncing your encrypted vault...</p>
        <div className="w-6 h-6 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const alertCount = getActiveReminders(vault).length;

  return (
    <div className="bg-obsidian text-[#F1F5F9] min-h-screen flex flex-col md:flex-row">
      <Sidebar
        session={session}
        profile={vault.activeProfile || 'ALL'}
        onSwitchProfile={switchProfile}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        alertCount={alertCount}
        onAddTx={() => openModal('TRANSACTION', { defaultType: 'EXPENSE' })}
        onLogout={logout}
        onOpenAdmin={() => setRoute('admin')}
      />

      <div className="flex-1 flex flex-col min-w-0 kosh-page-pad">
        <AppHeader
          activeTab={activeTab}
          profile={vault.activeProfile || 'ALL'}
          onSwitchProfile={switchProfile}
          alertCount={alertCount}
          syncState={syncState}
          onSyncNow={syncNow}
          onOpenSearch={() => openModal('SEARCH')}
          onGoTab={setActiveTab}
        />

        <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-5 py-4 sm:py-5 space-y-5">
          {activeTab === 'home' ? <HomeTab /> : null}
          {activeTab === 'accounts' ? <AccountsTab /> : null}
          {activeTab === 'timeline' ? <TransactionsTab /> : null}
          {activeTab === 'planning' ? <PlanningTab /> : null}
          {activeTab === 'assistant' ? <RemindersTab /> : null}
          {activeTab === 'analytics' ? <AnalyticsTab /> : null}
          {activeTab === 'settings' ? <SettingsTab /> : null}
        </main>
      </div>

      <BottomNavigation activeTab={activeTab} onSelectTab={setActiveTab} isModalOpen={Boolean(modal)} />
      <ModalRouter />
      <ToastContainer toasts={toasts} onDismissToast={dismissToast} />
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <KoshShell />
    </AppProvider>
  );
}
