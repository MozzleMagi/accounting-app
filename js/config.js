// Central configuration. Edit lists here; the rest of the app reads from these.

export const STORAGE_KEY = 'accounting-app:data';
export const UI_KEY = 'accounting-app:ui'; // per-device UI preferences (selected month)
export const SCHEMA_VERSION = 1;

// Expense categories (single choice). Add, remove or reorder freely,
// but keep FUEL_CATEGORY in the list: it drives the Average Fuel calculation.
export const FUEL_CATEGORY = 'Fuel';
export const CATEGORIES = [
  'Bills', 'Car Maintenance', 'Cash Withdrawal', 'Charity', 'Childcare', 'Clothing',
  'Eating Out', 'Education', 'Entertainment', 'Fuel', 'Gifts', 'Groceries',
  'Health', 'Hobbies', 'Holidays', 'Home', 'Household', 'Insurance', 'Parking',
  'Personal Care', 'Pets', 'Public Transport', 'Refund', 'Savings', 'Shopping',
  'Subscriptions', 'Takeaway', 'Technology', 'Transfer', 'Other',
];

// Money coming out adds to expenses; money coming in subtracts from them.
export const EXPENSE_TYPES = { out: 'Money out', in: 'Money in' };

// Recurring cost frequencies, normalised to monthly as amount × perYear ÷ 12.
export const FREQUENCIES = {
  weekly: { label: 'Weekly', perYear: 52 },
  fortnightly: { label: 'Fortnightly', perYear: 26 },
  monthly: { label: 'Monthly', perYear: 12 },
  quarterly: { label: 'Quarterly', perYear: 4 },
  yearly: { label: 'Yearly', perYear: 1 },
};

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
