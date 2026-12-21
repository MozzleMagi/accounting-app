// Single source of truth: Dataverse-style tables kept in localStorage.
// Every change is applied to a copy, validated (schema + relationships), saved,
// and only then made live, so a failed change never leaves partial data behind.
import { DEFAULT_CHOICES, choiceName, STORAGE_KEY, SCHEMA_VERSION, EXPENSE_TYPES, FREQUENCIES } from './config.js';

const isPence = v => Number.isSafeInteger(v) && v >= 0;
const isPositivePence = v => isPence(v) && v > 0;
const isOptionalPence = v => v === null || isPence(v);
const isDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v));
const isText = v => typeof v === 'string';
const isNonEmptyText = v => isText(v) && v.trim() !== '';

// Table schemas: column → validator. id / createdOn / modifiedOn are added to every table.
const TABLES = {
  months: { startDate: isDate, endDate: isDate, amexDebt: isOptionalPence, debitLeft: isOptionalPence },
  expenses: {
    monthId: isText, amount: isPositivePence, type: v => isText(v) && Object.hasOwn(EXPENSE_TYPES, v),
    category: isNonEmptyText, value: v => v === undefined || isNonEmptyText(v),
    pencePerLitre: v => v === undefined || (Number.isFinite(v) && v > 0),
    typeLabel: v => v === undefined || isNonEmptyText(v), description: isText,
  },
  recurringCosts: {
    name: isNonEmptyText, amount: isPositivePence, frequency: v => v in FREQUENCIES,
    paused: v => typeof v === 'boolean',
  },
};

const emptyData = () => ({
  schemaVersion: SCHEMA_VERSION,
  settings: { income: null, modifiedOn: null },
  months: [], expenses: [], recurringCosts: [],
});

// Throws a readable Error if the data breaks the schema or any relationship rule.
function validate(d) {
  if (!d || typeof d !== 'object') throw new Error('Not a valid data file.');
  if (d.schemaVersion !== SCHEMA_VERSION) throw new Error(`Unsupported data version: ${d.schemaVersion}.`);
  if (!d.settings || !isOptionalPence(d.settings.income)) throw new Error('Invalid income value.');

  if (d.settings.choices !== undefined) {
    const choices = d.settings.choices;
    const types = new Set();
    for (const key of Object.keys(DEFAULT_CHOICES)) {
      const list = choices?.[key];
      if (!Array.isArray(list) || !list.length) throw new Error('Keep at least one option in each list.');
      const seen = key === 'out' || key === 'in' ? types : new Set();
      for (const line of list) {
        if (!isNonEmptyText(line) || /[\r\n]/.test(line) || (key !== 'values' && line.includes('|')) ||
            (key === 'categories' && line.includes(','))) throw new Error('Use one option per line without commas in categories. Only Values can include |.');
        const name = choiceName(line).toLowerCase();
        if (!name || seen.has(name) || (key === 'values' && name === 'unrated')) throw new Error('Use unique, non-empty names. Unrated is reserved for older expenses.');
        seen.add(name);
      }
    }
  }

  const ids = new Set();
  for (const [table, columns] of Object.entries(TABLES)) {
    if (!Array.isArray(d[table])) throw new Error(`Missing table: ${table}.`);
    for (const rec of d[table]) {
      if (!isNonEmptyText(rec.id) || ids.has(rec.id)) throw new Error(`Missing or duplicate record ID in ${table}.`);
      ids.add(rec.id);
      if (isNaN(Date.parse(rec.createdOn)) || isNaN(Date.parse(rec.modifiedOn))) throw new Error(`Invalid created/modified date in ${table}.`);
      for (const [col, valid] of Object.entries(columns)) {
        if (!valid(rec[col])) throw new Error(`Invalid ${col} in ${table}.`);
      }
    }
  }

  const periods = new Set();
  for (const m of d.months) {
    if (m.endDate <= m.startDate) throw new Error('End date must be after start date.');
    const key = `${m.startDate}|${m.endDate}`;
    if (periods.has(key)) throw new Error('A month record with these dates already exists.');
    periods.add(key);
  }
  const monthIds = new Set(d.months.map(m => m.id));
  if (d.expenses.some(e => !monthIds.has(e.monthId))) throw new Error('An expense refers to a month record that does not exist.');
  const names = new Set();
  for (const r of d.recurringCosts) {
    const key = r.name.trim().toLowerCase();
    if (names.has(key)) throw new Error(`A recurring cost named "${r.name.trim()}" already exists.`);
    names.add(key);
  }
  return d;
}

function load() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return emptyData();
  try {
    return validate(JSON.parse(raw));
  } catch (err) {
    // Never discard unreadable data: park it under a separate key and start fresh.
    const backupKey = `${STORAGE_KEY}:unreadable-${Date.now()}`;
    localStorage.setItem(backupKey, raw);
    console.error(err);
    alert(`Saved data could not be read (${err.message}). It was kept under "${backupKey}". Starting empty; import a backup to restore.`);
    return emptyData();
  }
}

let data = load();
const listeners = new Set();
const notify = () => listeners.forEach(fn => fn());

export const getData = () => data;
export const subscribe = fn => listeners.add(fn);

function commit(mutate) {
  const next = structuredClone(data);
  mutate(next);
  validate(next);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); // throws if storage is full: nothing changes
  data = next;
  notify();
}

// Keep only a table's own columns, so stray fields never reach storage.
function pickColumns(table, fields, importing = false) {
  if (!importing && table === 'expenses' && fields.type === 'out' && !isNonEmptyText(fields.value)) throw new Error('Choose a Value.');
  return Object.fromEntries(Object.keys(TABLES[table]).map(col => [col, fields[col]]));
}

export function createRecord(table, fields) {
  const now = new Date().toISOString();
  const rec = { id: crypto.randomUUID(), ...pickColumns(table, fields), createdOn: now, modifiedOn: now };
  commit(d => d[table].push(rec));
  return rec.id;
}

export function updateRecord(table, id, fields) {
  commit(d => {
    const rec = d[table].find(r => r.id === id);
    if (!rec) throw new Error('This record no longer exists.');
    Object.assign(rec, pickColumns(table, { ...rec, ...fields }), { modifiedOn: new Date().toISOString() });
  });
}

export function deleteRecord(table, id) {
  // Restrict delete: a month with expenses cannot be removed (no orphaned expenses).
  const linked = table === 'months' ? data.expenses.filter(e => e.monthId === id).length : 0;
  if (linked) throw new Error(`This month has ${linked} expense(s). Delete or move them to another month first.`);
  commit(d => { d[table] = d[table].filter(r => r.id !== id); });
}

export function setChoices(choices) {
  commit(d => { d.settings = { ...d.settings, choices, modifiedOn: new Date().toISOString() }; });
}

export function setIncome(pence) {
  commit(d => { d.settings = { ...d.settings, income: pence, modifiedOn: new Date().toISOString() }; });
}

export const exportJSON = () => JSON.stringify(data, null, 2);

// Replaces all data with a validated backup. Throws (changing nothing) if the file is invalid.
export function importJSON(text) {
  let parsed;
  try { parsed = JSON.parse(text); } catch { throw new Error('The file is not valid JSON.'); }
  validate(parsed);
  const clean = {
    schemaVersion: SCHEMA_VERSION,
    settings: { choices: parsed.settings.choices, income: parsed.settings.income, modifiedOn: parsed.settings.modifiedOn ?? null },
  };
  for (const table of Object.keys(TABLES)) {
    clean[table] = parsed[table].map(r => ({ id: r.id, ...pickColumns(table, r, true), createdOn: r.createdOn, modifiedOn: r.modifiedOn }));
  }
  commit(d => Object.assign(d, clean));
}

// Another tab/window saved: reload so this one never overwrites newer data.
window.addEventListener('storage', e => {
  if (e.key === STORAGE_KEY) { data = load(); notify(); }
});
