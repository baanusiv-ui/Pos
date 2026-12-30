import { expect, it } from 'vitest';
import { ledgerView } from './ledgerView';
import type { EntryType, FinanceRow } from './ownerFinanceModel';
import { liveDestination } from '../utils/navigation';

const row = (id: string, entryType: EntryType, category = 'OTHER') =>
  ({ id, entryType, category, kind: 'ENTRY', amountPaise: 1000, invoiceRef: id } as FinanceRow);
const rows = [
  row('tea','DAILY'), row('petty','PETTY_CASH'), row('machine','EQUIPMENT'),
  row('owner','OWNER_CAPITAL'), row('extra','ADDITIONAL_CAPITAL'),
  row('setup','PRE_OPENING'), row('table','DAILY','FURNITURE_AND_FIXTURES'),
];

it('keeps expenses, petty cash, capital and assets separate', () => {
  expect(ledgerView(rows,'EXPENSE','').matches).toEqual([rows[0]]);
  expect(ledgerView(rows,'PETTY_CASH','').matches).toEqual([rows[1]]);
  const view = ledgerView(rows,'INVESTMENT','');
  expect(view.matches.map(r=>r.id)).toEqual(['machine','owner','extra','table']);
  expect([view.capital,view.spending]).toEqual([2000,2000]);
  expect(ledgerView(rows,'ALL','').matches).toEqual(rows);
});
it('excludes reversals even when the search hides the offset row', () => {
  const reversal: FinanceRow = {...row('void','DAILY'), kind:'REVERSAL', reversesId:'table'};
  const data = [...rows,reversal];
  expect(ledgerView(data,'INVESTMENT','TABLE').spending).toBe(0);
  expect(ledgerView(data,'INVESTMENT','void').matches).toEqual([reversal]);
  expect(ledgerView(data,'ALL','').spending).toBe(4000);
});
it('deduplicates legacy shortcuts without changing unrelated modules', () => {
  const pins = ['bank_reconciliation','finance_accounting','integration_control','system_admin','inventory'] as const;
  expect([...new Set(pins.map(liveDestination))]).toEqual(['finance_accounting','system_admin','inventory']);
});
