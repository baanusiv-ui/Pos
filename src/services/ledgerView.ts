import { isCapitalExpenditure, isReversed, type FinanceRow } from './ownerFinanceModel';

export type LedgerScope = 'ALL' | 'EXPENSE' | 'PETTY_CASH' | 'INVESTMENT';

export function ledgerGroup(row: Pick<FinanceRow, 'entryType' | 'category'>) {
  if (row.entryType === 'OWNER_CAPITAL' || row.entryType === 'ADDITIONAL_CAPITAL') return 'CAPITAL';
  if (isCapitalExpenditure(row.entryType, row.category)) return 'ASSET';
  return row.entryType;
}

export function ledgerView(rows: FinanceRow[], scope: LedgerScope, search: string) {
  const reversed = isReversed(rows);
  const groups = new Map(rows.filter(r => r.kind === 'ENTRY').map(r => [r.id, ledgerGroup(r)]));
  const query = search.trim().toLowerCase();
  let capital = 0;
  let spending = 0;
  const matches = rows.filter(row => {
    const group = (row.reversesId && groups.get(row.reversesId)) || ledgerGroup(row);
    if (scope === 'EXPENSE' && group !== 'DAILY') return false;
    if (scope === 'PETTY_CASH' && group !== 'PETTY_CASH') return false;
    if (scope === 'INVESTMENT' && group !== 'ASSET' && group !== 'CAPITAL') return false;
    if (query && ![row.payee, row.invoiceRef, row.description, row.category, row.reason]
      .some(value => value?.toLowerCase().includes(query))) return false;
    if (row.kind === 'ENTRY' && !reversed.has(row.id)) {
      if (group === 'CAPITAL') capital += row.amountPaise;
      else spending += row.amountPaise;
    }
    return true;
  });
  return { matches, reversed, capital, spending };
}
