// Central configuration. Edit lists here; the rest of the app reads from these.

export const STORAGE_KEY = 'accounting-app:data';
export const UI_KEY = 'accounting-app:ui'; // per-device UI preferences (selected month)
export const SCHEMA_VERSION = 1;

// Expense categories (multiple choice). Add, remove or reorder freely,
// but keep FUEL_CATEGORY in the list: it drives the Average Fuel calculation.
export const FUEL_CATEGORY = 'Fuel';
export const CATEGORIES = [
  'Car Maintenance', 'Clothing',
  'Eating Out', 'Education', 'Entertainment', 'Food', 'Fuel', 'Gifts', 'Groceries',
  'Health', 'Hobbies', 'Holidays', 'Household', 'Insurance', 'Lunch', 'Parking',
  'Personal Care', 'Public Transport', 'Refund', 'Savings', 'Shopping',
  'Takeaway', 'Technology', 'Transfer', 'Other',
];

// Keep the existing string storage format compatible with old backups.
export const expenseCategories = e => e.category ? e.category.split(', ') : [];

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

export const DEFAULT_CHOICES = {
  categories: CATEGORIES,
  out: [EXPENSE_TYPES.out],
  in: [EXPENSE_TYPES.in],
  values: [
    'Essential | Everyday needs such as groceries for cooking, fuel, repairs, household supplies and healthcare.',
    'Meaningful | Something you’ll use or enjoy long term, like a coffee machine, a great game, hobby equipment, a keyboard, PC upgrades or room décor.',
    'Social | Spending to be with others, such as meals out with friends, drinks or parties.',
    'Convenience/ Pleasure | A shortcut or occasional treat, like an Uber ride, an impulse lunch, snacks or a special meal.',
    'Wasteful | Spending you’d skip next time, like unnecessary groceries or an avoidable Uber Eats or Deliveroo order.',
  ],
};

export const choiceName = line => line.split('|', 1)[0].trim();
