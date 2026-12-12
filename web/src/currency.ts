// Salary currencies typed as symbols ("₹", "Rs", "$") are read as their ISO code,
// so jobs saved that way still convert, sort and format like the rest.
const CURRENCY_SYMBOLS: Record<string, string> = { '₹': 'INR', RS: 'INR', 'RS.': 'INR', $: 'USD', US$: 'USD', '€': 'EUR', '£': 'GBP', '¥': 'JPY', A$: 'AUD' };

/** "₹" / "Rs" → "INR", "$" → "USD"; codes are upper-cased; anything else is returned as typed. */
export function currencyCode(raw: string | null | undefined): string {
  const v = String(raw ?? '').trim().toUpperCase();
  return CURRENCY_SYMBOLS[v] ?? v;
}
