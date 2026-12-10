// Pure money helpers and calculated values. All amounts are integer pence,
// so arithmetic is exact; the only rounding is an explicit divRound to the nearest penny.
import { FREQUENCIES, FUEL_CATEGORY, MONTH_NAMES, expenseCategories } from './config.js';

const MAX_PENCE = 10_000_000_000; // £100,000,000 sanity cap on a single entered amount

const sum = values => values.reduce((total, v) => total + v, 0);

// Integer division rounded to the nearest penny, halves away from zero.
export const divRound = (n, d) => Math.sign(n) * Math.floor((Math.abs(n) * 2 + d) / (2 * d));

// "1,234.5" / "£12" / ".99" → pence. Returns null for anything that isn't a valid non-negative amount.
export function parsePence(text) {
  const s = String(text ?? '').replace(/[£,\s]/g, '');
  const match = /^(\d*)(?:\.(\d{0,2}))?$/.exec(s);
  if (!match || !/\d/.test(s)) return null;
  const pence = Number(match[1] || 0) * 100 + Number((match[2] || '').padEnd(2, '0'));
  return pence <= MAX_PENCE ? pence : null;
}

// Pence → "1234.50" for pre-filling inputs.
export const penceToInput = p => (p == null ? '' : `${Math.floor(p / 100)}.${String(p % 100).padStart(2, '0')}`);

// Pence → "£1,234.50" / "-£12.00".
export function formatGBP(p) {
  const abs = Math.abs(p);
  const pounds = Math.floor(abs / 100).toLocaleString('en-GB');
  return `${p < 0 ? '-' : ''}£${pounds}.${String(abs % 100).padStart(2, '0')}`;
}

// "2026-12-28" → "28/12/26" (string maths, so no timezone shifts).
export function formatDate(isoDate) {
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y.slice(2)}`;
}

// ISO timestamp → "28/12/26 14:05" in local time.
export function formatDateTime(iso) {
  const t = new Date(iso);
  const pad = n => String(n).padStart(2, '0');
  return `${pad(t.getDate())}/${pad(t.getMonth() + 1)}/${String(t.getFullYear()).slice(2)} ${pad(t.getHours())}:${pad(t.getMinutes())}`;
}

// Month record name: "[END DATE MONTH NAME]: dd/mm/yy - dd/mm/yy".
export const monthName = m =>
  `${MONTH_NAMES[Number(m.endDate.slice(5, 7)) - 1]}: ${formatDate(m.startDate)} - ${formatDate(m.endDate)}`;

// Recurring cost normalised to a monthly amount (rounded to the penny per record).
export const monthlyAmount = r => divRound(r.amount * FREQUENCIES[r.frequency].perYear, 12);

// Money out adds to expenses, money in takes away.
export const signedAmount = e => (e.type === 'out' ? e.amount : -e.amount);

export const isFuel = e => expenseCategories(e).includes(FUEL_CATEGORY);

// Every calculated value for one month record (monthId may be null when no month exists).
export function calculate(data, monthId) {
  const month = data.months.find(m => m.id === monthId) ?? null;
  const activeRecurring = data.recurringCosts.filter(r => !r.paused);

  const income = data.settings.income ?? 0;
  const totalRecurring = sum(activeRecurring.map(monthlyAmount));
  // Average fuel uses completed months only: the latest month record (newest start date)
  // and its fuel expenses are left out.
  const latestMonth = data.months.reduce((latest, m) => (!latest || m.startDate > latest.startDate ? m : latest), null);
  const fuelTotal = sum(data.expenses.filter(e => isFuel(e) && e.monthId !== latestMonth?.id).map(signedAmount));
  const monthCount = Math.max(0, data.months.length - 1);
  const averageFuel = monthCount ? divRound(fuelTotal, monthCount) : 0;
  const disposableIncome = income - totalRecurring - averageFuel;

  // Fuel is excluded here because it is already covered by averageFuel.
  const monthExpenses = month ? data.expenses.filter(e => e.monthId === month.id && !isFuel(e)) : [];
  const totalDisposableExpenses = sum(monthExpenses.map(signedAmount));
  const amexDebt = month?.amexDebt ?? 0;
  const debitLeft = month?.debitLeft ?? 0;
  const lastMonthDebt = Math.max(0, amexDebt - debitLeft);
  const leftToSpend = disposableIncome - totalDisposableExpenses - lastMonthDebt;

  return {
    month, income, totalRecurring, activeRecurringCount: activeRecurring.length,
    pausedRecurringCount: data.recurringCosts.length - activeRecurring.length,
    fuelTotal, monthCount, averageFuel, disposableIncome,
    totalDisposableExpenses, amexDebt, debitLeft, lastMonthDebt, leftToSpend,
  };
}
