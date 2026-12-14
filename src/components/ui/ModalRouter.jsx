import React from 'react';
import { useApp } from '../../context/AppContext.jsx';
import Modal from './Modal.jsx';
import ConfirmationModal from './ConfirmationModal.jsx';

import TransactionModal from '../modals/TransactionModal.jsx';
import AccountModal from '../modals/AccountModal.jsx';
import AccountDetailsModal from '../modals/AccountDetailsModal.jsx';
import InvestmentModal from '../modals/InvestmentModal.jsx';
import LoanModal from '../modals/LoanModal.jsx';
import SettleLoanModal from '../modals/SettleLoanModal.jsx';
import ObligationModal from '../modals/ObligationModal.jsx';
import RecurringModal from '../modals/RecurringModal.jsx';
import BudgetModal from '../modals/BudgetModal.jsx';
import GoalModal from '../modals/GoalModal.jsx';
import VoiceModal from '../modals/VoiceModal.jsx';
import SmsModal from '../modals/SmsModal.jsx';
import CsvImportModal from '../modals/CsvImportModal.jsx';
import SearchModal from '../modals/SearchModal.jsx';
import HealthBreakdownModal from '../modals/HealthBreakdownModal.jsx';
import PasswordSecurityModal from '../modals/PasswordSecurityModal.jsx';

export default function ModalRouter() {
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
