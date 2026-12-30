export function entryMatch<T extends { sku: string; barcode: string }>(items: T[], search: string) {
  const query = search.trim().toLowerCase();
  if (!query) return;
  const exact = items.filter(item =>
    item.barcode.toLowerCase() === query || item.sku.toLowerCase() === query
  );
  if (exact.length === 1) return exact[0];
  return items.length === 1 ? items[0] : undefined;
}

export function parseQuantity(value: string) {
  return /^\d{1,4}$/.test(value) && Number(value) > 0 ? Number(value) : undefined;
}
