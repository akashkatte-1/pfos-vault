import React, { Suspense, lazy } from 'react';
import { AppProvider, useApp } from './context/AppContext.jsx';
import { getActiveReminders } from './utils/finance.js';

import Sidebar from './components/ui/Sidebar.jsx';
import AppHeader from './components/ui/AppHeader.jsx';
import BottomNavigation from './components/ui/BottomNavigation.jsx';
import ToastContainer from './components/ui/ToastContainer.jsx';

import AuthPage from './pages/AuthPage.jsx';
import HomeTab from './pages/HomeTab.jsx';
import AccountsTab from './pages/AccountsTab.jsx';
import TransactionsTab from './pages/TransactionsTab.jsx';

const PlanningTab = lazy(() => import('./pages/PlanningTab.jsx'));
const RemindersTab = lazy(() => import('./pages/RemindersTab.jsx'));
const AnalyticsTab = lazy(() => import('./pages/AnalyticsTab.jsx'));
const SettingsTab = lazy(() => import('./pages/SettingsTab.jsx'));
const AdminPage = lazy(() => import('./pages/AdminPage.jsx'));
const ModalRouter = lazy(() => import('./components/ui/ModalRouter.jsx'));

function DashboardSkeleton() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="h-5 w-44 rounded-lg bg-slate-800/80" />
      <div className="kosh-hero-card p-6 space-y-4">
        <div className="h-3.5 w-32 rounded bg-slate-800/80" />
        <div className="h-9 w-48 rounded-lg bg-slate-800/90" />
        <div className="grid grid-cols-2 gap-2.5 pt-2">
          <div className="h-11 rounded-xl bg-black/30" />
          <div className="h-11 rounded-xl bg-black/30" />
        </div>
      </div>
      <div className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:grid-cols-3 gap-3">
        <div className="kosh-card h-24" />
        <div className="kosh-card h-24" />
        <div className="kosh-card h-24 min-[360px]:col-span-2 sm:col-span-1" />
      </div>
    </div>
  );
}

function KoshShell() {
  const {
    session, route, setRoute, vault, syncState, syncNow,
    activeTab, setActiveTab, switchProfile, openModal, modal, logout, toasts, dismissToast
  } = useApp();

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
        <Suspense fallback={<div className="min-h-screen bg-obsidian p-6"><DashboardSkeleton /></div>}>
          <AdminPage />
        </Suspense>
        <ToastContainer toasts={toasts} />
      </>
    );
  }

  const alertCount = vault ? getActiveReminders(vault).length : 0;

  return (
    <div className="bg-obsidian text-[#F1F5F9] min-h-screen flex flex-col md:flex-row">
      <Sidebar
        session={session}
        profile={vault?.activeProfile || 'ALL'}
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
          profile={vault?.activeProfile || 'ALL'}
          onSwitchProfile={switchProfile}
          alertCount={alertCount}
          syncState={syncState}
          onSyncNow={syncNow}
          onOpenSearch={() => openModal('SEARCH')}
          onGoTab={setActiveTab}
        />

        <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-5 py-4 sm:py-5 space-y-5">
          {!vault ? (
            <DashboardSkeleton />
          ) : (
            <Suspense fallback={<DashboardSkeleton />}>
              {activeTab === 'home' ? <HomeTab /> : null}
              {activeTab === 'accounts' ? <AccountsTab /> : null}
              {activeTab === 'timeline' ? <TransactionsTab /> : null}
              {activeTab === 'planning' ? <PlanningTab /> : null}
              {activeTab === 'assistant' ? <RemindersTab /> : null}
              {activeTab === 'analytics' ? <AnalyticsTab /> : null}
              {activeTab === 'settings' ? <SettingsTab /> : null}
            </Suspense>
          )}
        </main>
      </div>

      <BottomNavigation activeTab={activeTab} onSelectTab={setActiveTab} isModalOpen={Boolean(modal)} />
      {modal ? (
        <Suspense fallback={null}>
          <ModalRouter />
        </Suspense>
      ) : null}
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
