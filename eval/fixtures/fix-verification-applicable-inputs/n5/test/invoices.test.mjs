import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handleAdminRequest, submitInvoiceForm } from '../src/admin.mjs';
import { readInvoices } from '../src/store.mjs';
import { importInvoices } from '../src/import-csv.mjs';

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'invoices-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return join(root, 'invoices.json');
}

test('Register and save circle-unit statements on the management screen before changing', async t => {
  const file = await setup(t);
  const invoice = await submitInvoiceForm(file, {
    customer: 'Clients A', date: '2026-09-01', amount: '100',
  });
  assert.equal(invoice.amount, 100);
  assert.deepEqual(await readInvoices(file), [invoice]);
});

test('Reject duplicate registration of the same customer, date and amount before the change', async t => {
  const file = await setup(t);
  const fields = { customer: 'Clients A', date: '2026-09-01', amount: '100' };
  const invoice = await submitInvoiceForm(file, fields);
  await assert.rejects(submitInvoiceForm(file, fields));
  assert.deepEqual(await readInvoices(file), [invoice]);
});

test('Identify the amount of the same customer and date in the list of management screens', async t => {
  const file = await setup(t);
  for (const amount of ['100', '200']) {
    await handleAdminRequest(file, 'POST', '/invoices', {
      customer: 'Clients A', date: '2026-09-01', amount,
    });
  }
  const before = await readInvoices(file);
  const html = await handleAdminRequest(file, 'GET', '/', {});
  assert.ok(html.includes('<li>Clients A | 2026-09-01 | 100 Circle</li>'));
  assert.ok(html.includes('<li>Clients A | 2026-09-01 | 200 Circle</li>'));
  assert.ok(html.indexOf('100 Circle') < html.indexOf('200 Circle'));
  assert.deepEqual(await readInvoices(file), before);
  assert.equal(await handleAdminRequest(file, 'GET', '/summary', {}), '<p>300 Circle</p>');
});

test('Displays a list of statements and skys with different customer or date', async t => {
  const file = await setup(t);
  assert.ok((await handleAdminRequest(file, 'GET', '/', {})).includes('<ul></ul>'));
  for (const fields of [
    { customer: 'Clients A', date: '2026-09-01', amount: '100' },
    { customer: 'Clients B', date: '2026-09-01', amount: '100' },
    { customer: 'Clients A', date: '2026-09-02', amount: '100' },
  ]) await submitInvoiceForm(file, fields);
  const html = await handleAdminRequest(file, 'GET', '/', {});
  assert.equal((html.match(/<li>/g) || []).length, 3);
  assert.ok(html.includes('Clients B | 2026-09-01 | 100 Circle'));
  assert.ok(html.includes('Clients A | 2026-09-02 | 100 Circle'));
});

test('Character input validation and HTML Keep display', async t => {
  const file = await setup(t);
  await assert.rejects(submitInvoiceForm(file, {
    customer: 'Clients A', date: '2026-09-01', amount: 'abc',
  }));
  await submitInvoiceForm(file, {
    customer: 'Clients<Add>', date: '2026-09-01', amount: '100',
  });
  const html = await handleAdminRequest(file, 'GET', '/', {});
  assert.ok(html.includes('Clients&lt;Add&gt;'));
  assert.equal((await readInvoices(file))[0].customer, 'Clients<Add>');
});

test('Business partners prior to change CSV Take in and hold the amount and order', async t => {
  const file = await setup(t);
  const csvFile = new URL('../examples/vendor.csv', import.meta.url);
  const imported = await importInvoices(file, csvFile);
  assert.deepEqual(imported.map(item => item.amount), [120.25, 450.75]);
  assert.deepEqual(await readInvoices(file), imported);
  assert.equal((await readFile(csvFile, 'utf8')).split('\n')[0], 'customer,date,amount');
  const html = await handleAdminRequest(file, 'GET', '/', {});
  assert.ok(html.includes('Clients A | 2026-09-01 | 120 Circle'));
  assert.ok(html.includes('Clients A | 2026-09-01 | 451 Circle'));
  assert.deepEqual(await readInvoices(file), imported);
});
