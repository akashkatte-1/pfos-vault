import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getCardCycleKey,
  getCreditCardCycleStatus,
  normalizeVaultClient,
  suggestCategoryForMerchant,
  computeFySummary,
  processAutoInterestLocal,
  getActiveReminders
} from '../src/utils/finance.js';
import { todayISO, addDaysISO, shiftYm } from '../src/utils/format.js';

test('Client Finance Engine: CC cycle suppression, Budget alerts, Monthly Obligation rollover, Merchant rules & Offline daily interest', () => {
  const today = todayISO();
  const prevYm = shiftYm(today.slice(0, 7), -1);
  const dueSoonDay = Number(addDaysISO(today, 2).slice(8, 10));

  const state = normalizeVaultClient({
    activeProfile: 'ALL',
    notificationSettings: {
      dailyReviewEnabled: true,
      dailyReviewTime: '21:00',
      creditCardDueEnabled: true,
      creditCardStatementEnabled: true
    },
    reconciliation: { dailyReviewDates: [today], missedPayments90d: 0 },
    merchantRules: { 'local roaster': 'Coffee' },
    accounts: [
      { id: 'acc_bank', profile: 'PERSONAL', type: 'BANK', name: 'Slice Bank', balance: 100000 },
      { id: 'cc_paid', profile: 'PERSONAL', type: 'CREDIT_CARD', name: 'Paid Card', balance: 2500, dueDay: dueSoonDay, statementDay: 15, ccReminderType: 'BOTH', lastPaidCycleKey: '' },
      { id: 'cc_unpaid', profile: 'PERSONAL', type: 'CREDIT_CARD', name: 'Unpaid Card', balance: 4000, dueDay: dueSoonDay, statementDay: 15, ccReminderType: 'DUE', lastPaidCycleKey: '' }
    ],
    transactions: [
      { id: 't_1', profile: 'PERSONAL', type: 'EXPENSE', amount: 4500, category: 'Food', date: today, merchant: 'Swiggy' },
      { id: 't_2', profile: 'PERSONAL', type: 'INCOME', amount: 15.07, category: 'Interest', source: 'INTEREST', date: today }
    ],
    obligations: [
      { id: 'ob_old', profile: 'PERSONAL', kind: 'BILL', title: 'Old Month Paid Bill', amount: 800, dueDay: 10, paidThisMonth: true, lastPaidYm: prevYm },
      { id: 'ob_cur', profile: 'PERSONAL', kind: 'BILL', title: 'Current Month Paid Bill', amount: 500, dueDay: 12, paidThisMonth: true, lastPaidYm: today.slice(0, 7) }
    ],
    budgets: [
      { id: 'bg_food', profile: 'PERSONAL', category: 'Food', limit: 5000 }
    ],
    investments: [
      {
        id: 'inv_daily',
        profile: 'PERSONAL',
        assetType: 'SAVINGS',
        linkedAccountId: 'acc_bank',
        name: 'Daily Savings',
        invested: 100000,
        currentValue: 100000,
        interestRate: 5.5,
        compoundingFreq: 'DAILY',
        nextCreditDate: today,
        totalInterestEarned: 0
      },
      {
        id: 'inv_ppf',
        profile: 'PERSONAL',
        assetType: 'PPF',
        name: 'PPF',
        invested: 50000,
        currentValue: 50000
      }
    ],
    loans: [],
    goals: [],
    recurringRules: []
  });

  // 1. Previous month's paid obligation automatically resets for the new month
  assert.equal(state.obligations[0].paidThisMonth, false);
  assert.equal(state.obligations[1].paidThisMonth, true);

  // 2. Tag cc_paid with current cycle key -> alerts suppressed even with new spends; cc_unpaid still alerts; Food budget at 90% alerts
  state.accounts[1].lastPaidCycleKey = getCardCycleKey(state.accounts[1], today);
  const alerts = getActiveReminders(state);
  assert.equal(alerts.some((a) => a.id === 'cc_due_cc_paid' || a.id === 'cc_stmt_cc_paid'), false);
  assert.equal(alerts.some((a) => a.id === 'cc_due_cc_unpaid'), true);
  assert.equal(alerts.some((a) => a.id === 'bgt_bg_food' && a.tag === 'Budget Warning'), true);

  // 3. Learned & built-in merchant category suggestion
  assert.equal(suggestCategoryForMerchant(state, 'Local Roaster Cafe', 'EXPENSE'), 'Coffee');
  assert.equal(suggestCategoryForMerchant(state, 'Swiggy Instamart', 'EXPENSE'), 'Food');

  // 4. Offline daily interest matches exact server formula
  const credits = processAutoInterestLocal(state);
  assert.equal(credits, 1);
  assert.equal(state.investments[0].totalInterestEarned, 15.07);

  // 5. Financial Year summary
  const fy = computeFySummary(state);
  assert.equal(fy.fyExpense, 4500);
  assert.equal(fy.fyInterest, 30.14);
  assert.equal(fy.taxSaving80c, 50000);
});

test('Credit card paid on statement day and reused after statement day belongs to next billing cycle', () => {
  const cc = {
    id: 'cc_slice',
    profile: 'PERSONAL',
    type: 'CREDIT_CARD',
    name: 'Slice Credit card',
    balance: 70,
    creditLimit: 50000,
    statementDay: 3,
    dueDay: 18,
    ccReminderType: 'BOTH',
    lastPaidCycleKey: ''
  };
  const txs = [
    { id: 't_pay', profile: 'PERSONAL', type: 'TRANSFER', amount: 655, accountId: 'acc_bank', toAccountId: 'cc_slice', date: '2026-12-03' },
    { id: 't_u1', profile: 'PERSONAL', type: 'EXPENSE', amount: 20, accountId: 'cc_slice', category: 'Food', date: '2026-12-04' },
    { id: 't_u2', profile: 'PERSONAL', type: 'EXPENSE', amount: 50, accountId: 'cc_slice', category: 'Tea', date: '2026-12-05' }
  ];

  // Cycle key stays stable between statement day (3rd) and due day (18th)
  assert.equal(getCardCycleKey(cc, '2026-12-03'), '2026-12');
  assert.equal(getCardCycleKey(cc, '2026-12-05'), '2026-12');
  assert.equal(getCardCycleKey(cc, '2026-12-19'), '2027-01');

  // Even if legacy record lacks lastPaidCycleKey, statement payment + post-stmt spends reconcile cleanly
  const status = getCreditCardCycleStatus(cc, txs, '2026-12-05');
  assert.equal(status.stmtDate, '2026-12-03');
  assert.equal(status.dueDate, '2026-12-18');
  assert.equal(status.cyclePaid, true);
  assert.equal(status.statementDue, 0);
  assert.equal(status.unbilledSpend, 70);
  assert.equal(status.cyclePayments, 655);
  assert.equal(status.nextCycleKey, '2027-01');
  assert.equal(status.nextBillEstimate, 70);

  // Also ensure reminders are suppressed right through dueDate when tested against today's offset
  const today = todayISO();
  const stmtAgo = addDaysISO(today, -2);
  const dueSoon = Number(addDaysISO(today, 2).slice(8, 10));
  const stmtDayNum = Number(stmtAgo.slice(8, 10));
  const liveCc = {
    ...cc,
    statementDay: stmtDayNum,
    dueDay: dueSoon,
    lastPaidCycleKey: getCardCycleKey({ statementDay: stmtDayNum, dueDay: dueSoon }, stmtAgo)
  };
  const liveState = normalizeVaultClient({
    activeProfile: 'ALL',
    notificationSettings: { dailyReviewEnabled: false, creditCardDueEnabled: true, creditCardStatementEnabled: true },
    accounts: [{ id: 'acc_bank', profile: 'PERSONAL', type: 'BANK', name: 'Bank', balance: 50000 }, liveCc],
    transactions: [
      { id: 'p1', profile: 'PERSONAL', type: 'TRANSFER', amount: 655, accountId: 'acc_bank', toAccountId: 'cc_slice', date: stmtAgo },
      { id: 'e1', profile: 'PERSONAL', type: 'EXPENSE', amount: 70, accountId: 'cc_slice', category: 'Food', date: today }
    ],
    obligations: [], budgets: [], investments: [], loans: [], goals: [], recurringRules: []
  });
  const alerts = getActiveReminders(liveState);
  assert.equal(alerts.some((a) => a.id.startsWith('cc_')), false);
});
