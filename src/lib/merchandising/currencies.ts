/**
 * Supported currency codes for workspace settings and calculator labels.
 *
 * These codes only label amounts — nothing here converts money. The workspace
 * base currency is chosen once in Settings and then shown next to every
 * calculator figure (USD 4.50/pc, BDT 420/kg …).
 */
export type CurrencyOption = { value: string; label: string };

export const SUPPORTED_CURRENCIES = [
  'USD',
  'EUR',
  'BDT',
  'GBP',
  'JPY',
  'CNY'
] as const;

export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

export const CURRENCY_NAMES: Record<SupportedCurrency, string> = {
  USD: 'US dollar',
  EUR: 'Euro',
  BDT: 'Bangladeshi taka',
  GBP: 'Pound sterling',
  JPY: 'Japanese yen',
  CNY: 'Chinese yuan'
};

export const CURRENCY_OPTIONS: CurrencyOption[] = SUPPORTED_CURRENCIES.map((code) => ({
  value: code,
  label: code + ' — ' + CURRENCY_NAMES[code]
}));

export function isSupportedCurrency(value: unknown): value is SupportedCurrency {
  return typeof value === 'string' && (SUPPORTED_CURRENCIES as readonly string[]).includes(value.toUpperCase());
}
