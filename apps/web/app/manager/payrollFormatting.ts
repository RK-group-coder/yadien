export function shiftPayrollMonth(month: string, offset: number) {
  const [year, value] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, value - 1 + offset, 1));
  return date.toISOString().slice(0, 7);
}

/** Spreadsheet-safe quoted cell. Untrusted coach names must never become formulas. */
export function payrollCsvCell(value: string | number) {
  const text = String(value);
  const safe = /^[\s]*[=+@\-\t\r\n]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function payrollRateValue(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  const amount = Number(value);
  return Number.isSafeInteger(amount) ? amount : null;
}
