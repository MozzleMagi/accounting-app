// Run with: node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, divRound, formatGBP, monthName, monthlyAmount, parsePence, penceToInput } from '../js/calc.js';

test('parsePence parses money without floating point error', () => {
  assert.equal(parsePence('0.1'), 10);
  assert.equal(parsePence('0.29'), 29);
  assert.equal(parsePence('£1,234.5'), 123450);
  assert.equal(parsePence('.99'), 99);
  assert.equal(parsePence('12.'), 1200);
  for (const bad of ['', '.', 'abc', '1.234', '-5', '1e3', null]) assert.equal(parsePence(bad), null, String(bad));
});

test('formatting', () => {
  assert.equal(formatGBP(123450), '£1,234.50');
  assert.equal(formatGBP(-5), '-£0.05');
  assert.equal(penceToInput(1005), '10.05');
  assert.equal(penceToInput(null), '');
  assert.equal(monthName({ startDate: '2026-11-28', endDate: '2026-12-27' }), 'December: 28/11/26 - 27/12/26');
});

test('divRound rounds halves away from zero', () => {
  assert.equal(divRound(5, 2), 3);
  assert.equal(divRound(-5, 2), -3);
  assert.equal(divRound(4, 3), 1);
  assert.equal(divRound(5, 3), 2);
  assert.equal(divRound(0, 7), 0);
});

test('recurring costs normalise to monthly', () => {
  assert.equal(monthlyAmount({ amount: 1000, frequency: 'weekly' }), 4333); // £10 × 52 ÷ 12 = £43.333…
  assert.equal(monthlyAmount({ amount: 1000, frequency: 'fortnightly' }), 2167);
  assert.equal(monthlyAmount({ amount: 999, frequency: 'monthly' }), 999);
  assert.equal(monthlyAmount({ amount: 3000, frequency: 'quarterly' }), 1000);
  assert.equal(monthlyAmount({ amount: 12000, frequency: 'yearly' }), 1000);
});

test('calculate: full left-to-spend formula', () => {
  const data = {
    settings: { income: 300000 },
    months: [
      { id: 'm1', startDate: '2026-10-28', endDate: '2026-11-27', amexDebt: 50000, debitLeft: 20000 },
      { id: 'm2', startDate: '2026-11-28', endDate: '2026-12-27', amexDebt: 10000, debitLeft: 40000 },
    ],
    recurringCosts: [
      { amount: 1000, frequency: 'weekly', paused: false }, // 4333
      { amount: 12000, frequency: 'yearly', paused: false }, // 1000
      { amount: 99999, frequency: 'monthly', paused: true }, // ignored
    ],
    expenses: [
      { monthId: 'm1', type: 'out', category: 'Fuel', amount: 6000 },
      { monthId: 'm2', type: 'out', category: 'Fuel', amount: 5001 },
      { monthId: 'm2', type: 'in', category: 'Fuel', amount: 1000 },
      { monthId: 'm1', type: 'out', category: 'Groceries', amount: 2500 },
      { monthId: 'm2', type: 'out', category: 'Groceries', amount: 4000 },
      { monthId: 'm2', type: 'in', category: 'Refund', amount: 1500 },
    ],
  };

  const m1 = calculate(data, 'm1');
  assert.equal(m1.totalRecurring, 5333);
  assert.equal(m1.fuelTotal, 6000); // latest month (m2) fuel excluded
  assert.equal(m1.monthCount, 1);
  assert.equal(m1.averageFuel, 6000);
  assert.equal(m1.disposableIncome, 300000 - 5333 - 6000);
  assert.equal(m1.totalDisposableExpenses, 2500); // fuel excluded
  assert.equal(m1.lastMonthDebt, 30000);
  assert.equal(m1.leftToSpend, 288667 - 2500 - 30000);

  const m2 = calculate(data, 'm2');
  assert.equal(m2.totalDisposableExpenses, 2500); // 4000 out − 1500 in
  assert.equal(m2.lastMonthDebt, 0); // negative debt clamps to 0
  assert.equal(m2.leftToSpend, 288667 - 2500);
});

test('calculate: empty data and missing values', () => {
  const r = calculate({ settings: { income: null }, months: [], recurringCosts: [], expenses: [] }, null);
  assert.deepEqual([r.income, r.averageFuel, r.totalRecurring, r.leftToSpend], [0, 0, 0, 0]);
  const m = calculate({ settings: { income: 100 }, months: [{ id: 'a', amexDebt: null, debitLeft: null }], recurringCosts: [], expenses: [] }, 'a');
  assert.equal(m.lastMonthDebt, 0);
  assert.equal(m.leftToSpend, 100);
});

test('average fuel excludes the latest month (Jan 20, Feb 32, Mar 11, Apr 50 → 63 ÷ 3)', () => {
  const months = [['jan', '2027-01-01'], ['feb', '2027-02-01'], ['mar', '2027-03-01'], ['apr', '2027-04-01']]
    .map(([id, startDate]) => ({ id, startDate, endDate: startDate.replace('-01', '-28'), amexDebt: null, debitLeft: null }));
  const fuel = { jan: 2000, feb: 3200, mar: 1100, apr: 5000 };
  const expenses = Object.entries(fuel).map(([monthId, amount]) => ({ monthId, type: 'out', category: 'Fuel', amount }));
  const r = calculate({ settings: { income: null }, months, recurringCosts: [], expenses }, 'apr');
  assert.equal(r.fuelTotal, 6300);
  assert.equal(r.monthCount, 3);
  assert.equal(r.averageFuel, 2100);
  const one = calculate({ settings: { income: null }, months: [months[0]], recurringCosts: [], expenses: [expenses[0]] }, 'jan');
  assert.deepEqual([one.fuelTotal, one.monthCount, one.averageFuel], [0, 0, 0]); // only month: nothing completed yet
});
