import { ensureStateDefaults, uid, todayISO } from './financeEngine.js';

let cachedSqlJs = null;

async function getSqlJs() {
  if (!cachedSqlJs) {
    const mod = await import('sql.js/dist/sql-wasm-inline.js');
    const init = mod.default || mod;
    cachedSqlJs = await init();
  }
  return cachedSqlJs;
}

function queryAllSqlJs(db, sql) {
  const stmt = db.prepare(sql);
  const rows = [];
  try {
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
  } finally {
    stmt.free();
  }
  return rows;
}

const SQLITE_HEADER = 'SQLite format 3\0';

function toNumber(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function toBool(v, fallback = false) {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    if (s === 'true' || s === '1' || s === 'yes') return true;
    if (s === 'false' || s === '0' || s === 'no') return false;
  }
  return fallback;
}

function pick(row, keys, fallback = undefined) {
  if (!row || typeof row !== 'object') return fallback;
  const lowered = {};
  for (const [k, v] of Object.entries(row)) {
    lowered[k.toLowerCase()] = v;
  }
  for (const key of keys) {
    const k = key.toLowerCase();
    if (lowered[k] !== undefined && lowered[k] !== null && lowered[k] !== '') {
      return lowered[k];
    }
  }
  return fallback;
}

function normalizeDateStr(v, fallback = todayISO()) {
  if (!v) return fallback;
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
  }
  return fallback;
}

function normalizeProfile(v) {
  const up = String(v || 'PERSONAL').trim().toUpperCase();
  return up === 'BUSINESS' ? 'BUSINESS' : 'PERSONAL';
}

function tryParseJson(raw) {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s.startsWith('{') && !s.startsWith('[')) return null;
  try { return JSON.parse(s); } catch (_) { return null; }
}

function mapAccountRow(row) {
  const rawType = String(pick(row, ['type', 'account_type', 'accountType', 'kind'], 'BANK')).toUpperCase();
  let type = 'BANK';
  if (rawType.includes('CREDIT') || rawType === 'CC' || rawType === 'CARD') type = 'CREDIT_CARD';
  else if (rawType.includes('CASH') || rawType.includes('WALLET')) type = 'CASH';
  else if (rawType.includes('INVEST') || rawType.includes('BROKER')) type = 'INVESTMENT';

  const acc = {
    id: String(pick(row, ['id', 'account_id', 'accountId'], uid('acc'))),
    profile: normalizeProfile(pick(row, ['profile', 'workspace', 'scope'])),
    type,
    name: String(pick(row, ['name', 'account_name', 'accountName', 'title', 'bank_name', 'bankName'], 'Imported Account')),
    balance: toNumber(pick(row, ['balance', 'current_balance', 'currentBalance', 'amount', 'opening_balance'], 0), 0),
    interestRate: toNumber(pick(row, ['interest_rate', 'interestRate', 'annual_rate', 'rate'], 0), 0),
    interestFreq: String(pick(row, ['interest_freq', 'interestFreq', 'compounding_freq'], 'NONE')).toUpperCase(),
    lastInterestDate: String(pick(row, ['last_interest_date', 'lastInterestDate'], '')),
    autoInterestLog: toBool(pick(row, ['auto_interest_log', 'autoInterestLog'], true), true)
  };

  if (type === 'CREDIT_CARD') {
    acc.creditLimit = toNumber(pick(row, ['credit_limit', 'creditLimit', 'limit'], 0), 0);
    acc.cardNetwork = String(pick(row, ['card_network', 'cardNetwork', 'network'], 'VISA')).toUpperCase();
    acc.dueDay = toNumber(pick(row, ['due_day', 'dueDay', 'payment_day'], 5), 5);
    acc.statementDay = toNumber(pick(row, ['statement_day', 'statementDay', 'bill_day'], 20), 20);
    acc.reminderDaysBefore = toNumber(pick(row, ['reminder_days_before', 'reminderDaysBefore'], 3), 3);
    acc.ccReminderType = String(pick(row, ['cc_reminder_type', 'ccReminderType', 'reminder_type'], 'DUE')).toUpperCase();
  }
  return acc;
}

function resolveAccountId(val, accountById, accountByName, fallbackId) {
  if (val !== undefined && val !== null && val !== '') {
    const s = String(val);
    if (accountById.has(s)) return s;
    const byName = accountByName.get(s.toLowerCase());
    if (byName) return byName;
  }
  return fallbackId;
}

function mapTransactionRow(row, tableName, accountById, accountByName, defaultAccId) {
  const tLower = tableName.toLowerCase();
  let rawType = String(pick(row, ['type', 'txn_type', 'txnType', 'kind', 'flow'], '')).toUpperCase();
  if (!rawType) {
    if (tLower.includes('income')) rawType = 'INCOME';
    else if (tLower.includes('transfer')) rawType = 'TRANSFER';
    else rawType = 'EXPENSE';
  }
  if (rawType.includes('INC') || rawType === 'CR' || rawType === 'CREDIT') rawType = 'INCOME';
  else if (rawType.includes('TRANS')) rawType = 'TRANSFER';
  else rawType = 'EXPENSE';

  const accountId = resolveAccountId(
    pick(row, ['account_id', 'accountId', 'account', 'account_name', 'accountName', 'source_account']),
    accountById,
    accountByName,
    defaultAccId
  );
  const toAccountId = rawType === 'TRANSFER'
    ? resolveAccountId(pick(row, ['to_account_id', 'toAccountId', 'to_account', 'dest_account']), accountById, accountByName, '')
    : '';

  return {
    id: String(pick(row, ['id', 'txn_id', 'txnId'], uid('tx'))),
    profile: normalizeProfile(pick(row, ['profile', 'workspace'])),
    type: rawType,
    amount: Math.abs(toNumber(pick(row, ['amount', 'value', 'total'], 0), 0)),
    date: normalizeDateStr(pick(row, ['date', 'txn_date', 'txnDate', 'created_at', 'timestamp'])),
    time: String(pick(row, ['time', 'txn_time'], '12:00')),
    accountId,
    toAccountId: toAccountId || undefined,
    category: String(pick(row, ['category', 'cat', 'tag'], rawType === 'INCOME' ? 'Salary' : 'Other')),
    method: String(pick(row, ['method', 'payment_method', 'mode'], 'BANK')),
    merchant: String(pick(row, ['merchant', 'payee', 'title', 'description', 'desc', 'narration', 'notes', 'note'], '')),
    source: 'SQLITE_IMPORT',
    notes: String(pick(row, ['notes', 'note', 'description', 'desc', 'memo', 'narration'], '')),
    createdAt: Number(pick(row, ['created_at_ms', 'createdAtMs'], Date.now())) || Date.now()
  };
}

function mapInvestmentRow(row, accountById, accountByName, defaultAccId) {
  const rawType = String(pick(row, ['asset_type', 'assetType', 'type', 'kind'], 'SAVINGS')).toUpperCase();
  const invested = toNumber(pick(row, ['invested', 'principal', 'amount', 'opening_amount'], 0), 0);
  const currentValue = toNumber(pick(row, ['current_value', 'currentValue', 'value', 'balance'], invested), invested);
  const linkedAccountId = resolveAccountId(
    pick(row, ['linked_account_id', 'linkedAccountId', 'account_id', 'accountId', 'account']),
    accountById,
    accountByName,
    ''
  );
  const freq = String(pick(row, ['compounding_freq', 'compoundingFreq', 'interest_freq', 'frequency'], 'DAILY')).toUpperCase();
  return {
    id: String(pick(row, ['id', 'investment_id'], uid('inv'))),
    profile: normalizeProfile(pick(row, ['profile', 'workspace'])),
    assetType: rawType,
    name: String(pick(row, ['name', 'title', 'scheme'], 'Imported Saving / Investment')),
    invested,
    currentValue,
    interestRate: toNumber(pick(row, ['interest_rate', 'interestRate', 'annual_rate', 'rate'], 0), 0),
    compoundingFreq: ['DAILY', 'MONTHLY', 'ANNUALLY', 'YEARLY', 'NONE'].includes(freq) ? freq : 'NONE',
    linkedAccountId: linkedAccountId || (rawType === 'SAVINGS' ? defaultAccId : ''),
    nextCreditDate: normalizeDateStr(pick(row, ['next_credit_date', 'nextCreditDate', 'start_credit_date', 'start_date']), ''),
    totalInterestEarned: toNumber(pick(row, ['total_interest_earned', 'totalInterestEarned'], 0), 0),
    updated: normalizeDateStr(pick(row, ['updated', 'updated_at', 'last_updated']), todayISO())
  };
}

function mapLoanRow(row) {
  const principal = toNumber(pick(row, ['principal', 'loan_amount', 'amount', 'total'], 0), 0);
  const outstanding = toNumber(pick(row, ['outstanding', 'remaining', 'balance'], principal), principal);
  const rawDir = String(pick(row, ['direction', 'type', 'loan_type'], 'BORROWED')).toUpperCase();
  const direction = rawDir.includes('LENT') || rawDir.includes('GIVEN') ? 'LENT' : 'BORROWED';
  return {
    id: String(pick(row, ['id', 'loan_id'], uid('loan'))),
    profile: normalizeProfile(pick(row, ['profile', 'workspace'])),
    direction,
    person: String(pick(row, ['person', 'name', 'title', 'lender', 'borrower'], 'Imported Loan')),
    principal,
    outstanding,
    dueDate: normalizeDateStr(pick(row, ['due_date', 'dueDate']), ''),
    notes: String(pick(row, ['notes', 'note', 'description'], ''))
  };
}

function mapObligationRow(row) {
  const dueDateRaw = normalizeDateStr(pick(row, ['due_date', 'dueDate', 'date'], ''), '');
  const parsedDay = dueDateRaw ? Number(dueDateRaw.slice(8, 10)) : 10;
  const dueDay = toNumber(pick(row, ['due_day', 'dueDay', 'day'], parsedDay), parsedDay);
  const rem = pick(row, ['remaining_months', 'remainingMonths'], null);
  return {
    id: String(pick(row, ['id', 'obligation_id', 'bill_id'], uid('obl'))),
    profile: normalizeProfile(pick(row, ['profile', 'workspace'])),
    kind: String(pick(row, ['kind', 'type', 'category'], 'BILL')).toUpperCase(),
    title: String(pick(row, ['title', 'name', 'bill_name', 'description'], 'Imported Bill')),
    amount: toNumber(pick(row, ['amount', 'due_amount', 'value'], 0), 0),
    dueDay: Math.min(31, Math.max(1, dueDay || 10)),
    remainingMonths: rem !== null && rem !== undefined && rem !== '' ? toNumber(rem, null) : null,
    frequency: String(pick(row, ['frequency', 'freq'], 'MONTHLY')).toUpperCase(),
    paidThisMonth: toBool(pick(row, ['paid_this_month', 'paidThisMonth', 'paid', 'is_paid', 'settled'], false), false)
  };
}

function mapRecurringRow(row, accountById, accountByName, defaultAccId) {
  return {
    id: String(pick(row, ['id', 'rule_id'], uid('rec'))),
    profile: normalizeProfile(pick(row, ['profile', 'workspace'])),
    title: String(pick(row, ['title', 'name', 'description'], 'Imported Recurring')),
    type: String(pick(row, ['type', 'txn_type'], 'EXPENSE')).toUpperCase(),
    amount: toNumber(pick(row, ['amount', 'value'], 0), 0),
    category: String(pick(row, ['category'], 'Subscriptions')),
    method: String(pick(row, ['method', 'payment_method'], 'AUTO')),
    accountId: resolveAccountId(pick(row, ['account_id', 'accountId', 'account']), accountById, accountByName, defaultAccId),
    frequency: String(pick(row, ['frequency', 'freq'], 'MONTHLY')).toUpperCase(),
    nextRunDate: normalizeDateStr(pick(row, ['next_run_date', 'nextRunDate', 'next_due_date', 'nextDueDate', 'next_date', 'due_date'])),
    active: toBool(pick(row, ['active', 'is_active', 'enabled'], true), true)
  };
}

function mapBudgetRow(row) {
  return {
    id: String(pick(row, ['id', 'budget_id'], uid('bgt'))),
    profile: normalizeProfile(pick(row, ['profile', 'workspace'])),
    category: String(pick(row, ['category', 'name', 'title'], 'General')),
    limit: toNumber(pick(row, ['limit', 'budget_limit', 'amount', 'cap'], 0), 0)
  };
}

function mapGoalRow(row) {
  return {
    id: String(pick(row, ['id', 'goal_id'], uid('goal'))),
    profile: normalizeProfile(pick(row, ['profile', 'workspace'])),
    title: String(pick(row, ['title', 'name', 'goal_name'], 'Imported Goal')),
    target: toNumber(pick(row, ['target', 'target_amount', 'targetAmount'], 0), 0),
    saved: toNumber(pick(row, ['saved', 'saved_amount', 'savedAmount', 'current_amount'], 0), 0),
    targetDate: normalizeDateStr(pick(row, ['target_date', 'targetDate', 'deadline']), '')
  };
}

function classifyTableName(name) {
  const s = name.toLowerCase();
  if (/^(kv|vault|app_state|storage|backup|kosh_vault|state|json_store)$/.test(s)) return 'JSON_BLOB';
  if (/^(accounts?|bank_accounts?|credit_cards?|cards?|wallets?)$/.test(s)) return 'ACCOUNTS';
  if (/^(transactions?|txns?|tx|expenses?|incomes?|income|transfers?|ledger|entries)$/.test(s)) return 'TRANSACTIONS';
  if (/^(investments?|savings?|fds?|rds?|deposits?|portfolio|assets?)$/.test(s)) return 'INVESTMENTS';
  if (/^(loans?|emis?|emi|debts?|borrowings?)$/.test(s)) return 'LOANS';
  if (/^(obligations?|bills?|reminders?|dues?|credit_card_reminders?)$/.test(s)) return 'OBLIGATIONS';
  if (/^(recurring|recurring_rules?|subscriptions?|auto_pay|standing_instructions?)$/.test(s)) return 'RECURRING';
  if (/^(budgets?|category_budgets?)$/.test(s)) return 'BUDGETS';
  if (/^(goals?|savings_goals?|targets?)$/.test(s)) return 'GOALS';
  if (/^(categories?|custom_categories?|expense_categories?)$/.test(s)) return 'CATEGORIES';
  if (/^(net_worth_history|networth_history|net_worth)$/.test(s)) return 'NET_WORTH';
  if (s.includes('account') || s.includes('card')) return 'ACCOUNTS';
  if (s.includes('trans') || s.includes('expense') || s.includes('income')) return 'TRANSACTIONS';
  if (s.includes('invest') || s.includes('saving')) return 'INVESTMENTS';
  if (s.includes('loan') || s.includes('emi')) return 'LOANS';
  if (s.includes('bill') || s.includes('oblig') || s.includes('remind')) return 'OBLIGATIONS';
  if (s.includes('recurr') || s.includes('subscr')) return 'RECURRING';
  if (s.includes('budget')) return 'BUDGETS';
  if (s.includes('goal')) return 'GOALS';
  return 'UNKNOWN';
}

export async function parseSqliteBufferToVault(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 100) {
    throw new Error('File is empty or too small to be a valid SQLite database.');
  }
  const header = buffer.subarray(0, 16).toString('utf8');
  if (header !== SQLITE_HEADER) {
    throw new Error('Invalid SQLite file header. Please select a valid .sqlite or .db database file.');
  }

  const SQL = await getSqlJs();
  let db = null;
  try {
    db = new SQL.Database(new Uint8Array(buffer));

    const tableRows = queryAllSqlJs(
      db,
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
    );
    const tableNames = tableRows.map((r) => r.name);

    const extracted = ensureStateDefaults({
      accounts: [],
      transactions: [],
      recurringRules: [],
      loans: [],
      obligations: [],
      budgets: [],
      goals: [],
      investments: [],
      netWorthHistory: [],
      customExpenseCategories: []
    });
    const tableReport = [];
    let embeddedVault = null;

    // 1. Check JSON blob tables first
    for (const tName of tableNames) {
      if (classifyTableName(tName) !== 'JSON_BLOB') continue;
      const rows = queryAllSqlJs(db, `SELECT * FROM "${tName.replace(/"/g, '""')}"`);
      for (const row of rows) {
        for (const val of Object.values(row)) {
          const parsed = tryParseJson(val);
          if (parsed && typeof parsed === 'object') {
            const candidate = parsed.vault || parsed;
            if (Array.isArray(candidate.accounts) || Array.isArray(candidate.transactions)) {
              embeddedVault = ensureStateDefaults(candidate);
              tableReport.push({ table: tName, mappedTo: 'FULL_VAULT_JSON', rows: rows.length });
              break;
            }
          }
        }
        if (embeddedVault) break;
      }
      if (embeddedVault) break;
    }

    if (embeddedVault) {
      return {
        vault: embeddedVault,
        report: {
          tablesFound: tableNames,
          mappedTables: tableReport,
          counts: {
            accounts: embeddedVault.accounts.length,
            transactions: embeddedVault.transactions.length,
            investments: embeddedVault.investments.length,
            loans: embeddedVault.loans.length,
            obligations: embeddedVault.obligations.length,
            recurringRules: embeddedVault.recurringRules.length,
            budgets: embeddedVault.budgets.length,
            goals: embeddedVault.goals.length
          }
        }
      };
    }

    // 2. Relational tables: read accounts first so foreign keys resolve cleanly
    const grouped = {
      ACCOUNTS: [],
      TRANSACTIONS: [],
      INVESTMENTS: [],
      LOANS: [],
      OBLIGATIONS: [],
      RECURRING: [],
      BUDGETS: [],
      GOALS: [],
      CATEGORIES: [],
      NET_WORTH: []
    };

    for (const tName of tableNames) {
      const kind = classifyTableName(tName);
      const rows = queryAllSqlJs(db, `SELECT * FROM "${tName.replace(/"/g, '""')}"`);
      if (kind !== 'UNKNOWN' && grouped[kind]) {
        grouped[kind].push({ tName, rows });
        tableReport.push({ table: tName, mappedTo: kind, rows: rows.length });
      } else {
        tableReport.push({ table: tName, mappedTo: 'IGNORED', rows: rows.length });
      }
    }

    for (const { rows } of grouped.ACCOUNTS) {
      for (const r of rows) extracted.accounts.push(mapAccountRow(r));
    }

    if (extracted.accounts.length === 0 && (grouped.TRANSACTIONS.some((g) => g.rows.length > 0) || grouped.INVESTMENTS.some((g) => g.rows.length > 0))) {
      extracted.accounts.push({
        id: 'acc_imported_default',
        profile: 'PERSONAL',
        type: 'BANK',
        name: 'Primary Imported Account',
        balance: 0,
        interestRate: 0,
        interestFreq: 'NONE',
        lastInterestDate: '',
        autoInterestLog: true
      });
    }

    const accountById = new Map();
    const accountByName = new Map();
    for (const a of extracted.accounts) {
      accountById.set(String(a.id), a.id);
      accountByName.set(a.name.toLowerCase(), a.id);
    }
    const defaultAccId = extracted.accounts[0]?.id || '';

    for (const { tName, rows } of grouped.TRANSACTIONS) {
      for (const r of rows) extracted.transactions.push(mapTransactionRow(r, tName, accountById, accountByName, defaultAccId));
    }
    for (const { rows } of grouped.INVESTMENTS) {
      for (const r of rows) extracted.investments.push(mapInvestmentRow(r, accountById, accountByName, defaultAccId));
    }
    for (const { rows } of grouped.LOANS) {
      for (const r of rows) extracted.loans.push(mapLoanRow(r));
    }
    for (const { rows } of grouped.OBLIGATIONS) {
      for (const r of rows) extracted.obligations.push(mapObligationRow(r));
    }
    for (const { rows } of grouped.RECURRING) {
      for (const r of rows) extracted.recurringRules.push(mapRecurringRow(r, accountById, accountByName, defaultAccId));
    }
    for (const { rows } of grouped.BUDGETS) {
      for (const r of rows) extracted.budgets.push(mapBudgetRow(r));
    }
    for (const { rows } of grouped.GOALS) {
      for (const r of rows) extracted.goals.push(mapGoalRow(r));
    }
    for (const { rows } of grouped.CATEGORIES) {
      for (const r of rows) {
        const cat = String(pick(r, ['name', 'category', 'title'], '')).trim();
        if (cat && !extracted.customExpenseCategories.includes(cat)) {
          extracted.customExpenseCategories.push(cat);
        }
      }
    }
    for (const { rows } of grouped.NET_WORTH) {
      for (const r of rows) {
        const date = normalizeDateStr(pick(r, ['date', 'month', 'recorded_at']), '');
        const netWorth = toNumber(pick(r, ['net_worth', 'netWorth', 'value', 'amount'], NaN), NaN);
        if (date && Number.isFinite(netWorth)) extracted.netWorthHistory.push({ date, netWorth });
      }
    }

    const finalVault = ensureStateDefaults(extracted);
    return {
      vault: finalVault,
      report: {
        tablesFound: tableNames,
        mappedTables: tableReport,
        counts: {
          accounts: finalVault.accounts.length,
          transactions: finalVault.transactions.length,
          investments: finalVault.investments.length,
          loans: finalVault.loans.length,
          obligations: finalVault.obligations.length,
          recurringRules: finalVault.recurringRules.length,
          budgets: finalVault.budgets.length,
          goals: finalVault.goals.length
        }
      }
    };
  } finally {
    try { if (db) db.close(); } catch (_) {}
  }
}

export function mergeVaults(existingRaw, incomingRaw) {
  const existing = ensureStateDefaults(existingRaw || {});
  const incoming = ensureStateDefaults(incomingRaw || {});

  const mergeById = (base, added) => {
    const map = new Map();
    for (const item of base) map.set(String(item.id), item);
    for (const item of added) map.set(String(item.id), item);
    return Array.from(map.values());
  };

  const mergedCategories = Array.from(new Set([
    ...(existing.customExpenseCategories || []),
    ...(incoming.customExpenseCategories || [])
  ]));

  return ensureStateDefaults({
    ...existing,
    accounts: mergeById(existing.accounts, incoming.accounts),
    transactions: mergeById(existing.transactions, incoming.transactions),
    investments: mergeById(existing.investments, incoming.investments),
    loans: mergeById(existing.loans, incoming.loans),
    obligations: mergeById(existing.obligations, incoming.obligations),
    recurringRules: mergeById(existing.recurringRules, incoming.recurringRules),
    budgets: mergeById(existing.budgets, incoming.budgets),
    goals: mergeById(existing.goals, incoming.goals),
    customExpenseCategories: mergedCategories
  });
}
