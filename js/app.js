// UI: renders every view from the store and turns user input into store changes.
import { FUEL_CATEGORY, DEFAULT_CHOICES, choiceName, EXPENSE_TYPES, FREQUENCIES, UI_KEY, expenseCategories } from './config.js';
import {
  calculate, divRound, formatDate, formatDateTime, formatGBP, monthName, monthlyAmount, parsePence, penceToInput, signedAmount,
} from './calc.js';
import * as store from './store.js';

const $ = sel => document.querySelector(sel);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const option = (value, label, selected) =>
  `<option value="${esc(value)}"${selected ? ' selected' : ''}>${esc(label)}</option>`;
const placeholderOption = '<option value="" disabled>Choose…</option>';

// ---------- Per-device UI state ----------

const ui = { view: 'home', monthId: readSavedMonthId() };
function readSavedMonthId() {
  try { return JSON.parse(localStorage.getItem(UI_KEY))?.monthId ?? null; } catch { return null; }
}
const saveUiPrefs = () => localStorage.setItem(UI_KEY, JSON.stringify({ monthId: ui.monthId }));

const monthsNewestFirst = () => [...store.getData().months].sort((a, b) => b.startDate.localeCompare(a.startDate));

// Keep the selected month valid: the current pay period if there is one, else the newest.
function ensureSelectedMonth() {
  const months = monthsNewestFirst();
  if (months.some(m => m.id === ui.monthId)) return;
  const today = new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in local time
  ui.monthId = (months.find(m => m.startDate <= today && today <= m.endDate) ?? months[0])?.id ?? null;
}

// ---------- Rendering ----------

function render() {
  ensureSelectedMonth();
  saveUiPrefs();
  for (const btn of document.querySelectorAll('.tabs button')) {
    const active = btn.dataset.view === ui.view;
    btn.classList.toggle('active', active);
    if (active) btn.setAttribute('aria-current', 'page'); else btn.removeAttribute('aria-current');
  }
  for (const view of document.querySelectorAll('.view')) view.hidden = view.id !== `view-${ui.view}`;
  const calc = calculate(store.getData(), ui.monthId);
  renderHome(calc);
  renderExpenses();
  renderSettings(calc);
  renderChoices();
}

function renderHome(calc) {
  const months = monthsNewestFirst();
  $('#month-select').innerHTML = months.map(m => option(m.id, monthName(m), m.id === ui.monthId)).join('');
  $('.month-bar').hidden = $('#edit-month').hidden = !months.length;
  $('#home-empty').hidden = months.length > 0;
  $('#home-content').hidden = !months.length;
  const [pounds, pence] = formatGBP(calc.leftToSpend).split('.');
  $('#left-to-spend').innerHTML = `${pounds}<span class="pence">.${pence}</span>`;
  $('#left-to-spend').classList.toggle('negative', calc.leftToSpend < 0);
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const daysLeft = calc.month
    ? (Date.parse(calc.month.endDate) - Math.max(today, Date.parse(calc.month.startDate))) / 86400000 + 1
    : 0;
  $('#daily-spend').textContent = daysLeft > 0 ? formatGBP(divRound(calc.leftToSpend, daysLeft)) : '—';
  $('#total-expenses').textContent = formatGBP(calc.totalDisposableExpenses);
  $('#average-fuel').textContent = formatGBP(calc.averageFuel);
}

function renderSettings(calc) {
  const { settings, recurringCosts } = store.getData();
  const incomeInput = $('#income-form').income;
  if (document.activeElement !== incomeInput) incomeInput.value = penceToInput(settings.income);

  $('#recurring-rows').innerHTML = [...recurringCosts]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(r => `<tr data-id="${esc(r.id)}" class="${r.paused ? 'paused' : ''}">
      <td class="wrap">${esc(r.name)}</td>
      <td class="num">${formatGBP(r.amount)}<small>${FREQUENCIES[r.frequency].label}</small></td>
      <td class="num">${formatGBP(monthlyAmount(r))}</td>
      <td class="center"><input type="checkbox" class="switch" data-pause ${r.paused ? 'checked' : ''} aria-label="Pause ${esc(r.name)}"></td></tr>`)
    .join('') || '<tr><td colspan="4" class="empty">No recurring costs yet.</td></tr>';
  $('#recurring-total').textContent = formatGBP(calc.totalRecurring);

  $('#calc-month').textContent = calc.month ? `For month record ${monthName(calc.month)}` : 'No month record selected.';
  const lines = [
    ['Income', settings.income == null ? 'Not set (£0.00)' : formatGBP(calc.income)],
    [`Total recurring cost (${calc.activeRecurringCount} active, ${calc.pausedRecurringCount} paused)`, formatGBP(calc.totalRecurring), 'Sum of monthly-normalised, unpaused recurring costs'],
    ['Fuel expenses total (excluding latest month)', formatGBP(calc.fuelTotal), 'Fuel money out − fuel money in'],
    ['Month records (excluding latest month)', String(calc.monthCount)],
    ['Average fuel per month', formatGBP(calc.averageFuel), 'Fuel expenses total ÷ month records'],
    ['Disposable income', formatGBP(calc.disposableIncome), 'Income − total recurring cost − average fuel'],
    ['Total disposable expenses', formatGBP(calc.totalDisposableExpenses), 'This month’s money out − money in, excluding fuel'],
    ['Amex debt', formatGBP(calc.amexDebt)],
    ['Debit left', formatGBP(calc.debitLeft)],
    ['Last month debt', formatGBP(calc.lastMonthDebt), 'Amex debt − debit left (0 if negative)'],
    ['Left to spend', formatGBP(calc.leftToSpend), 'Disposable income − total disposable expenses − last month debt'],
  ];
  $('#calc-list').innerHTML = lines.map(([label, value, formula]) =>
    `<div><dt>${esc(label)}${formula ? `<small>${esc(formula)}</small>` : ''}</dt><dd>${esc(value)}</dd></div>`).join('');
}

// ---------- Expenses grid (Dataverse-style sort + per-column filter) ----------

const monthLabel = id => { const m = store.getData().months.find(x => x.id === id); return m ? monthName(m) : ''; };

// type: how the column filters — choice (pick values), text (contains), number (min/max), date (from/to).
// Listed in display order: the most useful columns first so they fit a phone screen.
const typeLabel = e => e.typeLabel ?? EXPENSE_TYPES[e.type];
const valueLabel = e => e.value ?? 'Unrated';
const COLUMNS = [
  { key: 'category', label: 'Category', type: 'choice', sortValue: e => e.category, display: e => e.category },
  { key: 'amount', label: 'Amount', type: 'number', sortValue: e => e.amount, display: e => (e.type === 'in' ? '+' : '') + formatGBP(e.amount) },
  { key: 'value', label: 'Value', type: 'choice', sortValue: valueLabel, display: valueLabel },
  { key: 'pencePerLitre', label: 'Pence per litre', type: 'number', unit: 'p/L',
    sortValue: e => e.pencePerLitre ?? -1, display: e => e.pencePerLitre == null ? '—' : e.pencePerLitre + 'p' },
  { key: 'description', label: 'Description', type: 'text', sortValue: e => e.description.toLowerCase(), display: e => e.description },
  { key: 'type', label: 'Type', type: 'choice', sortValue: typeLabel, display: typeLabel },
  { key: 'createdOn', label: 'Created On', type: 'date', sortValue: e => e.createdOn, display: e => formatDateTime(e.createdOn) },
  { key: 'month', label: 'Month', type: 'choice', sortValue: e => monthLabel(e.monthId), display: e => monthLabel(e.monthId) },
];
const columnByKey = key => COLUMNS.find(c => c.key === key);
const grid = { sort: { key: 'createdOn', dir: 'desc' }, filters: {} };

function defaultMonthFilter() {
  const today = new Date().toLocaleDateString('en-CA');
  const month = monthsNewestFirst().find(m => m.startDate <= today && today <= m.endDate);
  if (month) grid.filters.month = { values: [monthName(month)] };
  else delete grid.filters.month;
}

const FILTER_TESTS = {
  choice: (col, f, e) => col.key === 'category'
    ? expenseCategories(e).some(c => f.values.includes(c))
    : f.values.includes(col.display(e)),
  text: (col, f, e) => col.display(e).toLowerCase().includes(f.text.toLowerCase()),
  number: (col, f, e) => {
    const n = e[col.key];
    return n != null && (f.min == null || n >= f.min) && (f.max == null || n <= f.max);
  },
  date: (col, f, e) => {
    const day = new Date(e.createdOn).toLocaleDateString('en-CA');
    return (!f.from || day >= f.from) && (!f.to || day <= f.to);
  },
};

function visibleExpenses() {
  const { key, dir } = grid.sort;
  const col = columnByKey(key);
  const sign = dir === 'asc' ? 1 : -1;
  return store.getData().expenses
    .filter(e => Object.entries(grid.filters).every(([k, f]) => FILTER_TESTS[columnByKey(k).type](columnByKey(k), f, e)))
    .sort((a, b) => {
      const x = col.sortValue(a), y = col.sortValue(b);
      return sign * (typeof x === 'number' ? x - y : x.localeCompare(y)) || b.createdOn.localeCompare(a.createdOn);
    });
}

function renderExpenses() {
  const total = store.getData().expenses.length;
  const rows = visibleExpenses();
  $('#expense-total').textContent = formatGBP(rows.reduce((sum, e) => sum + signedAmount(e), 0));
  $('#expense-head').innerHTML = COLUMNS.map(c => {
    const sorted = grid.sort.key === c.key;
    const arrow = sorted ? `<span aria-hidden="true">${grid.sort.dir === 'asc' ? '↑' : '↓'}</span>` : '';
    const classes = `col${sorted ? ' sorted' : ''}${grid.filters[c.key] ? ' filtered' : ''}`;
    const ariaSort = sorted ? ` aria-sort="${grid.sort.dir === 'asc' ? 'ascending' : 'descending'}"` : '';
    return `<th class="${c.key === 'amount' ? 'th-num' : ''}"${ariaSort}><button type="button" class="${classes}" data-col="${c.key}">${c.label}${arrow}</button></th>`;
  }).join('');
  const cell = (c, e) => (c.key === 'type'
    ? `<span class="badge ${e.type}">${esc(c.display(e))}</span>` : esc(c.display(e)));
  $('#expense-rows').innerHTML = rows.map(e => `<tr data-id="${esc(e.id)}">${COLUMNS.map(c =>
    `<td class="${c.key === 'amount' ? `num ${e.type}` : ''}">${cell(c, e)}</td>`).join('')}</tr>`).join('');
  const filtering = Object.keys(grid.filters).length > 0;
  $('#expense-count').textContent = filtering ? `${rows.length} of ${total} records` : `${total} records`;
  $('#clear-filters').hidden = !filtering;
  $('#expense-empty').hidden = rows.length > 0;
  $('#expense-empty').textContent = total ? 'No expenses match the filters.' : 'No expenses yet. Add one from the Main screen.';
}

function openColumnMenu(key) {
  const col = columnByKey(key);
  const dialog = $('#column-dialog');
  const f = grid.filters[key];
  dialog.querySelector('[data-title]').textContent = col.label;
  const box = dialog.querySelector('[data-filter]');
  if (col.type === 'choice') {
    const values = [...new Set(store.getData().expenses.flatMap(e => col.key === 'category' ? expenseCategories(e) : [col.display(e)]))].sort();
    box.innerHTML = values.length
      ? values.map(v => `<label class="check"><input type="checkbox" name="values" value="${esc(v)}" ${f?.values.includes(v) ? 'checked' : ''}> ${esc(v)}</label>`).join('')
      : '<p class="muted">No values to filter.</p>';
  } else if (col.type === 'text') {
    box.innerHTML = `<label>Contains <input name="text" autocomplete="off" value="${esc(f?.text ?? '')}"></label>`;
  } else if (col.type === 'number') {
    const format = col.key === 'amount' ? penceToInput : n => n ?? '';
    box.innerHTML = `<label>At least (${col.unit ?? '£'}) <input name="min" inputmode="decimal" value="${format(f?.min)}"></label>
      <label>At most (${col.unit ?? '£'}) <input name="max" inputmode="decimal" value="${format(f?.max)}"></label>`;
  } else {
    box.innerHTML = `<label>From <input type="date" name="from" value="${f?.from ?? ''}"></label>
      <label>To <input type="date" name="to" value="${f?.to ?? ''}"></label>`;
  }
  dialog.dataset.col = key;
  dialog.showModal();
}

// Reads the column menu form into a filter, or null when it filters nothing.
function readColumnFilter(col, form) {
  const fd = new FormData(form);
  if (col.type === 'choice') { const values = fd.getAll('values'); return values.length ? { values } : null; }
  if (col.type === 'text') { const text = fd.get('text').trim(); return text ? { text } : null; }
  if (col.type === 'date') { const from = fd.get('from'), to = fd.get('to'); return from || to ? { from, to } : null; }
  const parse = col.key === 'amount' ? parsePence : text => {
    const n = parsePence(text);
    return n == null ? null : n / 100;
  };
  const min = parse(fd.get('min')), max = parse(fd.get('max'));
  return min != null || max != null ? { min, max } : null;
}

function setupColumnMenu() {
  const dialog = $('#column-dialog');
  const form = dialog.querySelector('form');
  const done = () => { dialog.close(); renderExpenses(); };
  $('#expense-head').addEventListener('click', e => { const b = e.target.closest('[data-col]'); if (b) openColumnMenu(b.dataset.col); });
  for (const b of dialog.querySelectorAll('[data-sort]')) b.onclick = () => { grid.sort = { key: dialog.dataset.col, dir: b.dataset.sort }; done(); };
  dialog.querySelector('[data-clear]').onclick = () => { delete grid.filters[dialog.dataset.col]; done(); };
  dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
  form.onsubmit = e => {
    e.preventDefault();
    const filter = readColumnFilter(columnByKey(dialog.dataset.col), form);
    if (filter) grid.filters[dialog.dataset.col] = filter; else delete grid.filters[dialog.dataset.col];
    done();
  };
  $('#clear-filters').onclick = () => { grid.filters = {}; renderExpenses(); };
}

// ---------- Feedback ----------

function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('show'), 2200);
}
function selectedCategories(form) {
  const values = [...form.querySelectorAll('input[name="category"]:checked')].map(input => input.value);
  if (!values.length) throw new Error('Select at least one category.');
  return values.join(', ');
}
const capitalise = s => s[0].toUpperCase() + s.slice(1);

// ---------- Record forms ----------

// Wires one record dialog. read(form) returns the record fields (throwing an Error for bad input);
// fill(form, record) pre-fills it; preview(form) optionally returns live helper text.
function recordDialog({ selector, table, noun, read, fill, preview }) {
  const dialog = $(selector);
  const form = dialog.querySelector('form');
  const error = form.querySelector('.form-error');
  const previewEl = form.querySelector('[data-preview]');
  const updatePreview = () => { if (previewEl) previewEl.textContent = preview(form); };
  let editingId = null;

  const run = (action, done) => {
    try { action(); dialog.close(); toast(`${capitalise(noun)} ${done}`); } catch (err) { error.textContent = err.message; }
  };
  form.addEventListener('input', updatePreview);
  form.onsubmit = e => {
    e.preventDefault();
    if (!dialog.open) return; // ignore a second tap after saving (prevents duplicate records)
    run(() => {
      const fields = read(form);
      if (editingId) store.updateRecord(table, editingId, fields);
      else store.createRecord(table, fields);
    }, editingId ? 'updated' : 'added');
  };
  form.querySelector('[data-delete]').onclick = () => {
    if (confirm(`Delete this ${noun}? This cannot be undone.`)) run(() => store.deleteRecord(table, editingId), 'deleted');
  };
  form.querySelector('[data-cancel]').onclick = () => dialog.close();

  return (record = null, defaults = {}) => {
    editingId = record?.id ?? null;
    form.reset();
    error.textContent = '';
    form.querySelector('[data-title]').textContent = `${record ? 'Edit' : 'Add'} ${noun}`;
    form.querySelector('[data-delete]').hidden = !record;
    fill(form, record ?? defaults);
    updatePreview();
    dialog.showModal();
  };
}

const requiredPence = (value, label) => {
  const p = parsePence(value);
  if (!p) throw new Error(`Enter a valid ${label} greater than £0.`);
  return p;
};
const optionalPence = (value, label) => {
  if (String(value).trim() === '') return null;
  const p = parsePence(value);
  if (p == null) throw new Error(`Enter a valid ${label}, or leave it blank.`);
  return p;
};

const openMonthForm = recordDialog({
  selector: '#month-dialog', table: 'months', noun: 'month record',
  read: f => ({
    startDate: f.startDate.value, endDate: f.endDate.value,
    amexDebt: optionalPence(f.amexDebt.value, 'Amex debt'), debitLeft: optionalPence(f.debitLeft.value, 'debit left'),
  }),
  fill: (f, m) => {
    f.startDate.value = m.startDate ?? '';
    f.endDate.value = m.endDate ?? '';
    f.amexDebt.value = penceToInput(m.amexDebt);
    f.debitLeft.value = penceToInput(m.debitLeft);
  },
  preview: f => (f.startDate.value && f.endDate.value ? `Name: ${monthName({ startDate: f.startDate.value, endDate: f.endDate.value })}` : ''),
});

const choices = () => store.getData().settings.choices ?? DEFAULT_CHOICES;
const optionsPanel = $('#expense-options');
const choicesForm = $('#choices-form');

function renderChoices() {
  $('#value-key').innerHTML = choices().values.map(line => {
    const [name, ...description] = line.split('|');
    return `<dt>${esc(name.trim())}</dt><dd>${esc(description.join('|').trim())}</dd>`;
  }).join('');
}

optionsPanel.ontoggle = () => {
  if (!optionsPanel.open) return;
  for (const key of Object.keys(DEFAULT_CHOICES)) choicesForm.elements[key].value = choices()[key].join('\n');
  choicesForm.querySelector('.form-error').textContent = '';
};
choicesForm.onsubmit = event => {
  event.preventDefault();
  const lists = {};
  for (const key of Object.keys(DEFAULT_CHOICES)) {
    lists[key] = choicesForm.elements[key].value.split('\n').map(line => line.trim()).filter(Boolean);
  }
  try {
    store.setChoices(lists);
    optionsPanel.open = false;
    toast('Expense options saved');
  } catch (err) { choicesForm.querySelector('.form-error').textContent = err.message; }
};

function syncExpenseFields(form) {
  const required = form.type.value === 'out';
  form.rating.required = required;
  form.rating.options[0].disabled = required;
  $('#value-status').textContent = required ? '(required)' : '(optional)';
  const fuel = form.querySelector(`input[name="category"][value="${FUEL_CATEGORY}"]`)?.checked;
  form.pencePerLitre.disabled = !fuel;
  form.pencePerLitre.closest('label').hidden = !fuel;
}

const openExpenseForm = recordDialog({
  selector: '#expense-dialog', table: 'expenses', noun: 'expense',
  read: f => ({
    type: f.type.value, typeLabel: f.querySelector('[name="type"]:checked').dataset.label,
    value: f.rating.value || undefined,
    pencePerLitre: f.pencePerLitre.disabled || !f.pencePerLitre.value ? undefined : f.pencePerLitre.valueAsNumber,
    amount: requiredPence(f.amount.value, 'amount'),
    category: selectedCategories(f), monthId: f.monthId.value, description: f.description.value.trim(),
  }),
  fill: (f, e) => {
    const selected = expenseCategories(e);
    const lists = choices();
    const categories = [...new Set([...lists.categories, ...selected])];
    const values = new Set(lists.values.map(choiceName));
    if (e.value) values.add(e.value);
    f.rating.innerHTML = placeholderOption + [...values].map(v => option(v, v, v === e.value)).join('');
    f.rating.value = e.value ?? '';
    const types = Object.keys(EXPENSE_TYPES).flatMap(direction => {
      const labels = new Set(lists[direction]);
      if (direction === e.type) labels.add(typeLabel(e));
      return [...labels].map(label => `<label><input type="radio" name="type" required value="${direction}" data-label="${esc(label)}"
        ${direction === e.type && label === typeLabel(e) ? 'checked' : ''}> ${esc(label)}</label>`);
    });
    $('#expense-types').innerHTML = types.join('');
    if (!e.type) f.querySelector('[name="type"]').checked = true;
    const box = f.querySelector('#expense-categories');
    box.innerHTML = categories.map(c => `<label class="check"><input type="checkbox" name="category" value="${esc(c)}" ${selected.includes(c) ? 'checked' : ''}> ${esc(c)}</label>`).join('');
    box.closest('details').open = true;
    f.pencePerLitre.value = e.pencePerLitre ?? '';
    f.onchange = () => syncExpenseFields(f);
    syncExpenseFields(f);
    f.monthId.innerHTML = monthsNewestFirst().map(m => option(m.id, monthName(m), m.id === e.monthId)).join('');
    f.amount.value = penceToInput(e.amount);
    f.description.value = e.description ?? '';
  },
});

const openRecurringForm = recordDialog({
  selector: '#recurring-dialog', table: 'recurringCosts', noun: 'recurring cost',
  read: f => ({
    name: f.elements.name.value.trim(), amount: requiredPence(f.amount.value, 'amount'),
    frequency: f.frequency.value, paused: f.paused.checked,
  }),
  fill: (f, r) => {
    f.frequency.innerHTML = placeholderOption + Object.entries(FREQUENCIES).map(([k, v]) => option(k, v.label, k === r.frequency)).join('');
    if (!r.frequency) f.frequency.value = '';
    f.elements.name.value = r.name ?? '';
    f.amount.value = penceToInput(r.amount);
    f.paused.checked = r.paused ?? false;
  },
  preview: f => {
    const amount = parsePence(f.amount.value);
    return amount && f.frequency.value ? `Monthly: ${formatGBP(monthlyAmount({ amount, frequency: f.frequency.value }))}` : '';
  },
});

// ---------- Backup import / export ----------

async function exportBackup() {
  const name = `accounting-backup-${new Date().toLocaleDateString('en-CA')}.json`;
  const file = new File([store.exportJSON()], name, { type: 'application/json' });
  // Phones (iOS): the share sheet offers "Save to Files". Desktop: a normal download.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (err) { if (err.name !== 'AbortError') alert(`Export failed: ${err.message}`); }
    return;
  }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function importBackup(file) {
  try {
    const text = await file.text();
    if (!confirm('Replace ALL current data with this backup? Export a backup first if unsure.')) return;
    store.importJSON(text);
    toast('Backup imported');
  } catch (err) {
    alert(`Import failed, nothing was changed: ${err.message}`);
  }
}

// ---------- Event wiring ----------

const byId = (table, id) => store.getData()[table].find(r => r.id === id);
const showError = action => { try { action(); } catch (err) { alert(err.message); } };

document.querySelector('.tabs').addEventListener('click', e => {
  const btn = e.target.closest('[data-view]');
  if (btn) { ui.view = btn.dataset.view; render(); window.scrollTo(0, 0); }
});
$('#month-select').onchange = e => { ui.monthId = e.target.value; render(); };
$('#add-month').onclick = $('#empty-add-month').onclick = () => openMonthForm();
$('#edit-month').onclick = () => openMonthForm(byId('months', ui.monthId));
$('#add-expense').onclick = () => openExpenseForm(null, { monthId: ui.monthId });
$('#expense-rows').addEventListener('click', e => {
  const row = e.target.closest('tr[data-id]');
  if (row) openExpenseForm(byId('expenses', row.dataset.id));
});
$('#add-recurring').onclick = () => openRecurringForm();
$('#recurring-rows').addEventListener('click', e => {
  const row = e.target.closest('tr[data-id]');
  if (!row) return;
  if (e.target.matches('[data-pause]')) showError(() => store.updateRecord('recurringCosts', row.dataset.id, { paused: e.target.checked }));
  else openRecurringForm(byId('recurringCosts', row.dataset.id));
});
$('#income-form').onsubmit = e => {
  e.preventDefault();
  const input = e.target.income;
  try {
    store.setIncome(optionalPence(input.value, 'income'));
    $('#income-error').textContent = '';
    input.blur();
    render();
    toast('Income saved');
  } catch (err) { $('#income-error').textContent = err.message; }
};
$('#export-data').onclick = exportBackup;
$('#import-data').onclick = () => $('#import-file').click();
$('#import-file').onchange = e => { const file = e.target.files[0]; e.target.value = ''; if (file) importBackup(file); };

setupColumnMenu();
defaultMonthFilter();
store.subscribe(render);
render();

// Reopening an installed web app may resume its existing page instead of reloading.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    defaultMonthFilter();
    renderExpenses();
  }
});

navigator.storage?.persist?.(); // ask the browser not to evict saved data
if ('serviceWorker' in navigator) {
  const workers = navigator.serviceWorker;
  const refreshButton = $('#refresh-app');
  let controlled = Boolean(workers.controller);

  workers.addEventListener('controllerchange', () => {
    // Initial installation needs no reload. Subsequent updates do.
    if (controlled) {
      if (document.querySelector('dialog[open]') || document.activeElement?.matches('input, textarea, select')) {
        toast('Update ready. Refresh app when finished editing.');
      } else {
        location.reload();
      }
    }
    controlled = true;
  });

  const registration = workers.register('sw.js', { updateViaCache: 'none' });
  registration.catch(console.error);
  const checkForUpdate = () => registration.then(r => r.update()).catch(console.error);
  checkForUpdate();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkForUpdate();
  });

  refreshButton.onclick = async () => {
    refreshButton.disabled = true;
    refreshButton.textContent = 'Refreshing…';
    try {
      const r = await registration;
      await r.update();
      const worker = workers.controller ?? r.active;
      if (!worker) throw new Error('App is still installing. Try again.');
      await new Promise((resolve, reject) => {
        const channel = new MessageChannel();
        const finish = ok => {
          clearTimeout(timer);
          channel.port1.close();
          if (ok) resolve(); else reject(new Error('Could not download app files. Check your connection and try again.'));
        };
        const timer = setTimeout(() => finish(false), 30000);
        channel.port1.onmessage = event => finish(event.data === true);
        try {
          worker.postMessage('refresh-app', [channel.port2]);
        } catch {
          finish(false);
        }
      });
      location.reload();
    } catch (err) {
      alert(`Refresh failed: ${err.message}`);
      refreshButton.disabled = false;
      refreshButton.textContent = 'Refresh app';
    }
  };
} else {
  $('#refresh-app').disabled = true;
}
