import { todayISO } from './format.js';

const VOICE_BANK_ALIASES = [
  ['sbi', 'state bank', 'state bank of india'],
  ['hdfc', 'hdfc bank'],
  ['icici', 'icici bank'],
  ['axis', 'axis bank'],
  ['kotak', 'kotak mahindra', 'kotak bank'],
  ['bob', 'bank of baroda'],
  ['pnb', 'punjab national', 'punjab national bank'],
  ['canara', 'canara bank'],
  ['union', 'union bank'],
  ['indusind', 'indusind bank'],
  ['idfc', 'idfc first'],
  ['yes', 'yes bank'],
  ['gpay', 'google pay'],
  ['phonepe', 'phone pe'],
  ['paytm', 'paytm']
];

function extractVoiceAmount(text) {
  const maskedCleaned = String(text || '').replace(/\b(?:ending|a\/c|acct|account|card|no\.?|last)\s*[x*]*\d{3,6}\b/gi, ' ');
  const currMatch = maskedCleaned.match(/(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i);
  if (currMatch) return Number(currMatch[1].replace(/,/g, ''));
  const wordMatch = maskedCleaned.match(/([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:rupees|rs|bucks|inr)\b/i);
  if (wordMatch) return Number(wordMatch[1].replace(/,/g, ''));
  const allNums = [...maskedCleaned.matchAll(/\b([0-9][0-9,]*(?:\.[0-9]{1,2})?)\b/g)]
    .map((m) => Number(m[1].replace(/,/g, '')))
    .filter((n) => n > 0 && n < 100000000);
  return allNums.length ? allNums[0] : 0;
}

function findMatchingAccountForText(accounts, fragment, methodHint = '') {
  const clean = String(fragment || '').toLowerCase().trim();
  const eligible = (accounts || []).filter((a) => a.type !== 'DEBIT_CARD');
  if (!eligible.length) return null;

  const digits = clean.match(/\b(\d{4})\b/)?.[1];
  if (digits) {
    const byDigits = eligible.find((a) => String(a.masked || '').includes(digits));
    if (byDigits) return byDigits;
  }

  let best = null;
  let bestScore = 0;
  const stopWords = new Set(['bank', 'account', 'acc', 'savings', 'current', 'card', 'wallet', 'lite', 'upi', 'cash', 'in', 'hand', 'my', 'the', 'by', 'from', 'to', 'via', 'using', 'through', 'with', 'for', 'on', 'at', 'of']);

  for (const acc of eligible) {
    const hay = `${acc.name || ''} ${acc.bankName || ''} ${acc.masked || ''}`.toLowerCase();
    let score = 0;
    if (clean.includes((acc.name || '').toLowerCase()) && acc.name) score += 12;
    if (clean.includes((acc.bankName || '').toLowerCase()) && acc.bankName) score += 8;

    const tokens = hay.split(/[^a-z0-9]+/).filter((t) => t.length >= 2 && !stopWords.has(t));
    for (const tok of tokens) {
      if (new RegExp(`\\b${tok}\\b`).test(clean)) score += 5;
    }

    for (const group of VOICE_BANK_ALIASES) {
      const hayHas = group.some((a) => hay.includes(a));
      const textHas = group.some((a) => new RegExp(`\\b${a}\\b`).test(clean));
      if (hayHas && textHas) score += 9;
    }

    if (clean.includes('credit card') && acc.type === 'CREDIT_CARD') score += 6;
    if ((clean.includes('cash') || methodHint === 'CASH') && acc.type === 'CASH') score += 6;
    if ((clean.includes('wallet') || clean.includes('upi lite')) && acc.type === 'WALLET') score += 6;

    if (score > bestScore) {
      bestScore = score;
      best = acc;
    }
  }
  return bestScore > 0 ? best : null;
}

function detectVoiceCategory(lower, type) {
  if (type === 'TRANSFER') return 'Self Transfer';
  if (type === 'INCOME') {
    if (/\b(salary|paycheck|payroll)\b/.test(lower)) return 'Salary';
    if (/\b(freelance|client|consulting|project)\b/.test(lower)) return 'Freelancing';
    if (/\b(bonus|incentive)\b/.test(lower)) return 'Bonus';
    if (/\b(refund|cashback|return)\b/.test(lower)) return 'Refund';
    if (/\b(interest|dividend)\b/.test(lower)) return 'Interest';
    if (/\b(gift)\b/.test(lower)) return 'Gift';
    return 'Other Income';
  }
  if (/\b(tea|chai|coffee|cafe|starbucks)\b/.test(lower)) return 'Tea';
  if (/\b(lunch|dinner|breakfast|food|meal|grocery|groceries|snack|restaurant|swiggy|zomato|pizza|burger)\b/.test(lower)) return 'Food';
  if (/\b(fuel|petrol|diesel|cng|gas|hpcl|bpcl|iocl|shell)\b/.test(lower)) return 'Fuel';
  if (/\b(uber|ola|rapido|auto|cab|taxi|metro|bus|train|flight|ticket|toll|parking)\b/.test(lower)) return 'Transport';
  if (/\b(rent|landlord)\b/.test(lower)) return 'Rent';
  if (/\b(emi|loan|installment)\b/.test(lower)) return 'EMI';
  if (/\b(bill|electricity|water|wifi|broadband|recharge|mobile|jio|airtel|dth|gas bill)\b/.test(lower)) return 'Bills';
  if (/\b(doctor|hospital|medicine|pharmacy|clinic|health|medical|gym)\b/.test(lower)) return 'Health';
  if (/\b(movie|netflix|spotify|hotstar|prime|game|party|entertainment)\b/.test(lower)) return 'Entertainment';
  if (/\b(amazon|flipkart|myntra|shopping|clothes|shoes|mall|store)\b/.test(lower)) return 'Shopping';
  return 'Other';
}

export function parseVoiceCommand(accounts, rawText) {
  const text = String(rawText || '').trim();
  const lower = text.toLowerCase();
  const amount = extractVoiceAmount(text);

  let upiApp = '';
  if (/\b(gpay|google pay)\b/.test(lower)) upiApp = 'GPay';
  else if (/\b(phonepe|phone pe)\b/.test(lower)) upiApp = 'PhonePe';
  else if (/\b(paytm)\b/.test(lower)) upiApp = 'Paytm';

  let method = 'UPI';
  if (/\b(cash|in cash|by cash)\b/.test(lower)) method = 'CASH';
  else if (/\b(credit card|debit card|card)\b/.test(lower)) method = 'CARD';
  else if (/\b(netbanking|net banking|neft|imps|rtgs|bank transfer)\b/.test(lower)) method = 'NETBANKING';
  else if (/\b(upi|gpay|google pay|phonepe|paytm)\b/.test(lower)) method = 'UPI';

  const hasTransferWord = /\b(transfer|transferred|atm|withdraw|withdrew|deposit|deposited into|moved|send to)\b/.test(lower)
    || /\bfrom\s+.+?\s+to\s+/.test(lower);
  const hasIncomeWord = /\b(received|receive|got|earned|salary|bonus|refund|cashback|credited|income|interest|dividend|deposited)\b/.test(lower);

  let type = 'EXPENSE';
  if (hasTransferWord && /\bfrom\b.*\bto\b|\batm\b|\bwithdraw\b|\btransfer\b/.test(lower)) {
    type = 'TRANSFER';
  } else if (hasIncomeWord) {
    type = 'INCOME';
  }

  let account = null;
  let toAccount = null;

  if (type === 'TRANSFER') {
    const fromTo = lower.match(/\bfrom\s+(.+?)\s+to\s+(.+)$/);
    if (fromTo) {
      account = findMatchingAccountForText(accounts, fromTo[1], method);
      toAccount = findMatchingAccountForText(accounts, fromTo[2], method);
    } else if (/\b(atm|withdraw|withdrew)\b/.test(lower)) {
      account = findMatchingAccountForText(accounts, lower, 'NETBANKING') || accounts.find((a) => a.type === 'BANK');
      toAccount = accounts.find((a) => a.type === 'CASH');
      method = 'CARD';
    }
    if (!account) account = findMatchingAccountForText(accounts, lower, method) || accounts.find((a) => a.type === 'BANK') || accounts[0];
    if (!toAccount || toAccount.id === account?.id) {
      toAccount = accounts.find((a) => a.id !== account?.id && a.type !== 'DEBIT_CARD') || account;
    }
  } else {
    const afterMethodPreposition = lower.match(/\b(?:from|via|by|using|through|into|in|to)\s+(.+)$/);
    if (afterMethodPreposition) {
      account = findMatchingAccountForText(accounts, afterMethodPreposition[1], method);
    }
    if (!account) {
      account = findMatchingAccountForText(accounts, lower, method);
    }
    if (!account) {
      if (method === 'CASH') account = accounts.find((a) => a.type === 'CASH');
      else if (/\bcredit card\b/.test(lower)) account = accounts.find((a) => a.type === 'CREDIT_CARD');
      else account = accounts.find((a) => a.type === 'BANK') || accounts.find((a) => a.type !== 'DEBIT_CARD');
    }
    if (account && account.type === 'CASH') method = 'CASH';
    if (account && account.type === 'CREDIT_CARD') method = 'CARD';
  }

  const category = detectVoiceCategory(lower, type);
  return {
    text,
    amount,
    type,
    method,
    upiApp,
    category,
    accountId: account?.id || accounts[0]?.id || '',
    toAccountId: toAccount?.id || ''
  };
}

export function parseBankSms(accounts, rawText) {
  const raw = String(rawText || '').trim();
  const lower = raw.toLowerCase();
  if (lower.includes('otp')) return { error: 'Ignored OTP message.' };
  const amtMatch = raw.match(/(?:rs\.?|inr|₹)\s*([0-9,]+(?:\.[0-9]{1,2})?)/i);
  if (!amtMatch) return { error: 'No amount detected in SMS.' };

  const amount = Number(amtMatch[1].replace(/,/g, ''));
  const accDigits = raw.match(/(?:a\/c|acct|account|card)\s*(?:no\.?|ending)?\s*[x*]*(\d{4})/i)?.[1] || '';
  const vpa = raw.match(/([a-zA-Z0-9.\-_]+@[a-zA-Z]+)/)?.[1] || '';
  const isAtm = lower.includes('atm') || lower.includes('withdrawn');
  const isCredit = lower.includes('credited') || lower.includes('received');
  const matchedAcc = accounts.find((a) => accDigits && String(a.masked || '') === accDigits)
    || accounts.find((a) => a.type === 'BANK')
    || accounts[0];
  const cashAcc = accounts.find((a) => a.type === 'CASH') || accounts[0];
  const type = isAtm ? 'TRANSFER' : isCredit ? 'INCOME' : 'EXPENSE';
  const now = new Date();

  return {
    type,
    amount,
    accountId: matchedAcc?.id || '',
    toAccountId: isAtm ? (cashAcc?.id || '') : null,
    category: isAtm ? 'ATM Withdrawal' : isCredit ? 'Bank Credit' : 'UPI Spend',
    merchant: vpa || matchedAcc?.name || 'SMS Entry',
    method: isAtm ? 'CARD' : 'UPI',
    upiId: vpa,
    date: todayISO(),
    time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
    source: 'SMS',
    isAtm
  };
}
