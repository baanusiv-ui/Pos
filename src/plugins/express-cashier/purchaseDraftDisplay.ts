// Display-only calculation. Purchase validation and posting remain server-authoritative.
export function purchaseDraftDisplay(rows: readonly (readonly string[])[]) {
  const groups = new Map<string, number>();
  let totalPaise = 0, incomplete = 0, overflow = false;
  for (const row of rows) {
    const quantity = Number(row[6]), rate = Number(row[8]);
    const amount = Math.round(quantity * rate * 100);
    if (!(quantity > 0 && rate > 0 && Number.isSafeInteger(amount) && amount > 0)) {
      incomplete++;
      continue;
    }
    const label = [row[2] || 'Supplier not selected', row[1] || 'Date not entered', row[0] || 'No invoice'].join(' · ');
    const groupTotal = (groups.get(label) ?? 0) + amount;
    if (!Number.isSafeInteger(groupTotal) || !Number.isSafeInteger(totalPaise + amount)) {
      overflow = true;
      continue;
    }
    groups.set(label, groupTotal);
    totalPaise += amount;
  }
  return { groups, totalPaise, incomplete, overflow };
}
