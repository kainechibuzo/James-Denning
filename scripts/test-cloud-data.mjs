// JD Cloud's app-side rules (December 2026): CSV in and out survives quotes,
// commas, line breaks and spreadsheet formulas; CSV headers find their
// columns; column keys come from names; prospects become contacts with where
// they were found and the basis for contacting them.
import test from 'node:test';
import assert from 'node:assert/strict';
import {cellText, columnKey, draftColumns, exportFileName, mapHeaders, parseCsv, prospectContact, rowsFromCsv, toCsv, CLOUD_LIMITS} from '../src/cloud/cloud-data.mjs';

const CONTACT_COLUMNS = [
  {key: 'name', label: 'Name', type: 'text'}, {key: 'email', label: 'Email', type: 'email'}, {key: 'phone', label: 'Phone', type: 'phone'},
  {key: 'company', label: 'Organisation', type: 'text'}, {key: 'status', label: 'Status', type: 'select', options: ['new', 'opted_out']},
];

test('CSV parsing handles quotes, commas, line breaks, CRLF, a byte-order mark and blank lines', () => {
  const text = '\uFEFFName,Notes,Amount\r\n"Obi, Ada","Said ""yes""\nthen called",1500\r\n\r\nBisi,,"-20"\n';
  assert.deepEqual(parseCsv(text), [['Name', 'Notes', 'Amount'], ['Obi, Ada', 'Said "yes"\nthen called', '1500'], ['Bisi', '', '-20']]);
  assert.deepEqual(parseCsv(''), []);
  assert.deepEqual(parseCsv('a,b'), [['a', 'b']], 'a last line without a line break');
});

test('CSV export round-trips and never lets a cell run as a spreadsheet formula', () => {
  const columns = [{key: 'name', label: 'Name', type: 'text'}, {key: 'paid', label: 'Paid', type: 'checkbox'}, {key: 'amount', label: 'Amount', type: 'number'}, {key: 'status', label: 'Status', type: 'select', options: ['new', 'opted_out']}];
  const csv = toCsv(columns, [
    {name: 'Obi, "Ada"', paid: true, amount: 1500.5, status: 'opted_out'},
    {name: '=HYPERLINK("http://evil")', paid: false, amount: -20},
    {name: '+2348031234567'},
  ]);
  const rows = parseCsv(csv);
  assert.deepEqual(rows[0], ['Name', 'Paid', 'Amount', 'Status']);
  assert.deepEqual(rows[1], ['Obi, "Ada"', 'Yes', '1,500.5', 'opted_out'], 'choices export their stored value so they import back');
  assert.equal(rows[2][0], `'=HYPERLINK("http://evil")`, 'formulas are kept as text');
  assert.equal(rows[2][2], '-20', 'negative numbers stay numbers');
  assert.equal(rows[3][0], '+2348031234567', 'a plain international number runs nothing, so it stays as it is and imports back cleanly');
  assert.ok(csv.endsWith('\r\n'));
});

test('CSV headers find their columns by name, key or a common alias, each column once', () => {
  const mapping = mapHeaders(['Full Name', 'E-mail', 'Mobile', 'Company', 'Email', 'Shoe size'], CONTACT_COLUMNS);
  assert.deepEqual(mapping.map((m) => m.key), ['name', 'email', 'phone', 'company', null, null]);
  const rows = rowsFromCsv([['Ada', 'ada@x.ng', '', 'Firm', 'dup@x.ng', '42'], ['', '', '', '', '', '']], mapping);
  assert.deepEqual(rows, [{name: 'Ada', email: 'ada@x.ng', company: 'Firm'}], 'empty cells and empty rows are left out');
});

test('column keys come from names and stay unique; drafts become columns', () => {
  assert.equal(columnKey('Due date'), 'due_date');
  assert.equal(columnKey('Prix (₦)'), 'prix');
  assert.equal(columnKey('2026 target'), 'c_2026_target');
  assert.equal(columnKey('Name', ['name', 'name_2']), 'name_3');
  assert.equal(columnKey('!!!'), 'column');
  assert.deepEqual(draftColumns([
    {label: 'Customer', type: 'text'}, {label: '  ', type: 'text'}, {label: 'Channel', type: 'select', options: 'WhatsApp, Walk-in, WhatsApp, '},
    {label: 'Customer', type: 'number'}, {key: 'kept_key', label: 'Renamed', type: 'date'},
  ]), [
    {key: 'customer', label: 'Customer', type: 'text'},
    {key: 'channel', label: 'Channel', type: 'select', options: ['WhatsApp', 'Walk-in']},
    {key: 'customer_2', label: 'Customer', type: 'number'},
    {key: 'kept_key', label: 'Renamed', type: 'date'},
  ]);
  assert.equal(CLOUD_LIMITS.rowsPerSave, 500);
});

test('cells read naturally and file names are safe', () => {
  assert.equal(cellText({type: 'checkbox'}, true), 'Yes');
  assert.equal(cellText({type: 'select'}, 'opted_out'), 'Opted out');
  assert.equal(cellText({type: 'select'}, 'Walk-in'), 'Walk-in');
  assert.equal(cellText({type: 'number'}, 20000), '20,000');
  assert.equal(cellText({type: 'text'}, null), '');
  assert.equal(exportFileName(['NaijaHaul Logistics Ltd.', 'Contacts'], 'csv', new Date('2026-12-09T10:00:00Z')), 'jd-cloud-naijahaul-logistics-ltd-contacts-2026-12-09.csv');
  assert.equal(exportFileName(['Ọ̀yọ́ Café'], 'json', new Date('2026-12-09T10:00:00Z')), 'jd-cloud-oyo-cafe-2026-12-09.json');
});

test('a prospect becomes a new contact with its source and lawful basis, and nothing invented', () => {
  const sources = [{n: 1, title: 'Ikeja Freight', url: 'https://ikejafreight.ng/contact'}];
  assert.deepEqual(prospectContact({name: 'Ikeja Freight', email: 'info@ikejafreight.ng', phone: '', website: 'https://ikejafreight.ng/', city: 'Ikeja', why: 'Ships daily', source: 1}, sources), {
    name: 'Ikeja Freight', email: 'info@ikejafreight.ng', website: 'https://ikejafreight.ng/', city: 'Ikeja', status: 'new', basis: 'legitimate_interest',
    source: 'Found by JD Outreach: https://ikejafreight.ng/contact', notes: 'Ships daily',
  });
  assert.deepEqual(prospectContact({name: 'No source Ltd', source: null}, sources), {name: 'No source Ltd', status: 'new', basis: 'legitimate_interest', source: 'Found by JD Outreach'});
});
