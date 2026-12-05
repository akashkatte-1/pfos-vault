export const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function round2(num) {
  return Math.round(((Number(num) || 0) + Number.EPSILON) * 100) / 100;
}

export function formatINR(num, forceDecimals = false) {
  const val = round2(Number(num) || 0);
  const hasPaise = forceDecimals || Math.abs(val % 1) >= 0.005;
  const formatted = Math.abs(val).toLocaleString('en-IN', {
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: hasPaise ? 2 : 0
  });
  return (val < 0 ? '-' : '') + '₹' + formatted;
}

export function formatCompactINR(num) {
  const val = Number(num) || 0;
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 10000000) return `${sign}₹${(abs / 10000000).toFixed(1).replace(/\.0$/, '')}Cr`;
  if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(1).replace(/\.0$/, '')}L`;
  if (abs >= 1000) return `${sign}₹${(abs / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return `${sign}₹${Math.round(abs)}`;
}

export function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function daysAgoISO(days) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function formatHumanDate(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(String(iso))) return iso || '';
  const today = todayISO();
  if (iso === today) return 'Today';
  if (iso === daysAgoISO(1)) return 'Yesterday';
  if (iso === daysAgoISO(-1)) return 'Tomorrow';
  const [y, m, d] = iso.split('-').map(Number);
  const curY = Number(today.slice(0, 4));
  const mon = MONTH_SHORT[(m || 1) - 1] || '';
  return y === curY ? `${d} ${mon}` : `${d} ${mon} ${y}`;
}

export function ordinal(n) {
  const num = Number(n) || 1;
  const mod100 = num % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${num}th`;
  const mod10 = num % 10;
  if (mod10 === 1) return `${num}st`;
  if (mod10 === 2) return `${num}nd`;
  if (mod10 === 3) return `${num}rd`;
  return `${num}th`;
}

export function formatTitleCase(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  return s.replace(/\b([a-zA-Z]{1,3}|[a-zA-Z]+)\b/g, (word) => {
    const low = word.toLowerCase();
    if (['pg', 'emi', 'upi', 'fd', 'rd', 'sip', 'ppf', 'epf', 'nps', 'atm', 'hdfc', 'sbi', 'icici'].includes(low)) {
      return low.toUpperCase();
    }
    return word.charAt(0).toUpperCase() + word.slice(1);
  });
}

export function daysPastDue(dueIso) {
  if (!dueIso || !/^\d{4}-\d{2}-\d{2}$/.test(dueIso)) return 0;
  const today = todayISO();
  if (dueIso >= today) return 0;
  const [y1, m1, d1] = dueIso.split('-').map(Number);
  const [y2, m2, d2] = today.split('-').map(Number);
  const dt1 = new Date(y1, m1 - 1, d1);
  const dt2 = new Date(y2, m2 - 1, d2);
  return Math.max(0, Math.round((dt2 - dt1) / 86400000));
}

export function isLeapYear(year) {
  const y = Number(year) || new Date().getFullYear();
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

export function daysInYearForDate(isoDate) {
  const y = Number(String(isoDate || todayISO()).slice(0, 4)) || new Date().getFullYear();
  return isLeapYear(y) ? 366 : 365;
}

export function daysInYearMonth(year, monthIndex0) {
  return new Date(year, monthIndex0 + 1, 0).getDate();
}

export function getEffectiveDayInMonth(year, monthIndex0, targetDay) {
  const dim = daysInYearMonth(year, monthIndex0);
  return Math.min(Math.max(1, Number(targetDay) || 1), dim);
}

export function addDaysISO(isoDate, days) {
  const [y, m, d] = String(isoDate || todayISO()).split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export function addFrequencyToDate(isoDate, freq) {
  const [y, m, d] = String(isoDate || todayISO()).split('-').map(Number);
  if (freq === 'DAILY') return addDaysISO(isoDate, 1);
  if (freq === 'WEEKLY') return addDaysISO(isoDate, 7);
  const monthsDelta = freq === 'QUARTERLY' ? 3 : (freq === 'YEARLY' || freq === 'ANNUALLY') ? 12 : 1;
  const totalMonths = (y * 12) + ((m || 1) - 1) + monthsDelta;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth0 = totalMonths % 12;
  const clampedDay = getEffectiveDayInMonth(nextYear, nextMonth0, d || 1);
  return `${nextYear}-${String(nextMonth0 + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export function daysUntilDayOfMonth(targetDay) {
  const now = new Date();
  const y = now.getFullYear(), m = now.getMonth(), todayDay = now.getDate();
  const effCur = getEffectiveDayInMonth(y, m, targetDay);
  const diff = effCur - todayDay;
  if (diff >= -7) return diff;
  const nextMonth = m === 11 ? 0 : m + 1;
  const nextYear = m === 11 ? y + 1 : y;
  const effNext = getEffectiveDayInMonth(nextYear, nextMonth, targetDay);
  const todayDate = new Date(y, m, todayDay);
  const nextDate = new Date(nextYear, nextMonth, effNext);
  return Math.round((nextDate - todayDate) / 86400000);
}

export function shiftYm(ym, deltaMonths) {
  const [y, m] = ym.split('-').map(Number);
  const total = (y * 12 + (m - 1)) + deltaMonths;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${ny}-${String(nm).padStart(2, '0')}`;
}

export function formatYmLabel(ym, includeYear = false) {
  const [y, m] = ym.split('-').map(Number);
  const short = MONTH_SHORT[(m - 1)] || '';
  return includeYear ? `${short} ${y}` : short;
}
