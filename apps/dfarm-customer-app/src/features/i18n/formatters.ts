export type FormatterLocale = 'en' | 'mr' | 'kn';
export type CertifiedMilkUnit = 'KG' | 'LITERS';

const INTL_LOCALE_BY_APP_LOCALE: Record<FormatterLocale, 'en-IN' | 'mr-IN' | 'kn-IN'> = {
  en: 'en-IN',
  mr: 'mr-IN',
  kn: 'kn-IN',
};

const INTL_NUMERIC_LOCALE_BY_APP_LOCALE: Record<FormatterLocale, string> = {
  en: 'en-IN',
  mr: 'mr-IN-u-nu-latn',
  kn: 'kn-IN-u-nu-latn',
};

export function normalizeAppLocale(locale?: string | null): FormatterLocale {
  if (locale === 'mr' || locale === 'kn' || locale === 'en') {
    return locale;
  }
  return 'en';
}

/**
 * Returns the canonical regional BCP-47 locale tag for Indian English, Marathi, or Kannada.
 */
export function getIntlLocaleTag(locale?: FormatterLocale | null): 'en-IN' | 'mr-IN' | 'kn-IN' {
  return INTL_LOCALE_BY_APP_LOCALE[normalizeAppLocale(locale)];
}

/**
 * Returns the regional Indian BCP-47 tag with Western digits preserved so financial,
 * weight, and FAT/SNF figures stay legible and consistent across receipts and ICU builds.
 */
export function getIntlNumericLocaleTag(locale?: FormatterLocale | null): string {
  return INTL_NUMERIC_LOCALE_BY_APP_LOCALE[normalizeAppLocale(locale)];
}

export function toFiniteNumeric(value: unknown, fallback = 0): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : fallback;
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

/**
 * Formats a numeric value using Indian numbering grouping (lakhs/crores) for the active locale.
 */
export function formatLocalizedNumber(
  value: unknown,
  _locale: FormatterLocale = 'en',
  options?: Intl.NumberFormatOptions
): string {
  const num = toFiniteNumeric(value, 0);
  // Use en-IN for numeric grouping so Indian lakh/crore commas (1,24,850.50) are preserved
  // uniformly across EN, MR, and KN (CLDR kn-IN defaults to 3-digit Western grouping otherwise).
  try {
    return new Intl.NumberFormat('en-IN', options).format(num);
  } catch {
    const min = typeof options?.minimumFractionDigits === 'number' ? options.minimumFractionDigits : undefined;
    const max = typeof options?.maximumFractionDigits === 'number' ? options.maximumFractionDigits : undefined;
    if (typeof max === 'number') {
      return num.toFixed(Math.max(min ?? 0, max));
    }
    return String(num);
  }
}

export function formatLocalizedInteger(
  value: unknown,
  locale: FormatterLocale = 'en'
): string {
  const rounded = Math.round(toFiniteNumeric(value, 0));
  return formatLocalizedNumber(rounded, locale, { maximumFractionDigits: 0 });
}

export interface LocalizedCurrencyOptions {
  decimals?: number;
  spaceAfterSymbol?: boolean;
  showPlusSign?: boolean;
}

/**
 * Formats an INR currency amount with Indian digit grouping, preserving negative sign placement
 * (`-₹1,250.50` / `-₹ 1,250`) across EN, MR, and KN.
 */
export function formatLocalizedCurrency(
  value: unknown,
  locale: FormatterLocale = 'en',
  options?: LocalizedCurrencyOptions
): string {
  const num = toFiniteNumeric(value, 0);
  const decimals = options?.decimals ?? 2;
  const spacer = options?.spaceAfterSymbol ? ' ' : '';
  const absValue = Math.abs(Object.is(num, -0) ? 0 : num);
  const isNegative = num < 0 && absValue > 0;
  const sign = isNegative ? '-' : options?.showPlusSign && num > 0 ? '+' : '';
  const grouped = formatLocalizedNumber(absValue, locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${sign}₹${spacer}${grouped}`;
}

export function formatLocalizedPercent(
  value: unknown,
  locale: FormatterLocale = 'en',
  decimals = 1
): string {
  const num = toFiniteNumeric(value, 0);
  const formatted = formatLocalizedNumber(num, locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${formatted}%`;
}

/**
 * Strictly parses certified dairy milk units (`KG` vs `LITERS`). Never guesses or converts.
 */
export function parseCertifiedMilkUnit(unit: unknown): CertifiedMilkUnit | null {
  const norm = String(unit || '')
    .trim()
    .toUpperCase();
  if (norm === 'KG' || norm === 'KGS' || norm === 'KILOGRAM' || norm === 'KILOGRAMS') {
    return 'KG';
  }
  if (norm === 'L' || norm === 'LITER' || norm === 'LITERS' || norm === 'LITRE' || norm === 'LITRES') {
    return 'LITERS';
  }
  return null;
}

export function formatLocalizedUnitLabel(
  unit: CertifiedMilkUnit,
  locale: FormatterLocale = 'en',
  style: 'short' | 'long' = 'short'
): string {
  const loc = normalizeAppLocale(locale);
  if (unit === 'KG') {
    if (loc === 'mr') return 'किलो';
    if (loc === 'kn') return 'ಕೆ.ಜಿ';
    return style === 'long' ? 'KG' : 'kg';
  }
  if (loc === 'mr') return style === 'long' ? 'लिटर' : 'लि';
  if (loc === 'kn') return style === 'long' ? 'ಲೀಟರ್' : 'ಲೀ';
  return style === 'long' ? 'Liters' : 'L';
}

const UNKNOWN_UNIT_LABEL: Record<FormatterLocale, string> = {
  en: '—',
  mr: '—',
  kn: '—',
};

/**
 * Formats a dairy milk quantity with its certified unit (`KG` or `LITERS`).
 * Gate 4.3.1.2 protection: returns `'—'` when unit is missing/unverified or `'MIXED'` so
 * weights (`kg`) and volumes (`L`) are never summed together or mislabeled.
 */
export function formatLocalizedMilkQuantity(
  value: unknown,
  unit: unknown,
  locale: FormatterLocale = 'en',
  options?: { decimals?: number; style?: 'short' | 'long' }
): string {
  const certified = parseCertifiedMilkUnit(unit);
  if (!certified) {
    return UNKNOWN_UNIT_LABEL[normalizeAppLocale(locale)];
  }
  const decimals = options?.decimals ?? 1;
  const formatted = formatLocalizedNumber(toFiniteNumeric(value, 0), locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  const unitLabel = formatLocalizedUnitLabel(certified, locale, options?.style ?? 'short');
  return `${formatted} ${unitLabel}`;
}

export function formatLocalizedRatePerUnit(
  rate: unknown,
  unit: unknown,
  locale: FormatterLocale = 'en'
): string {
  const currency = formatLocalizedCurrency(rate, locale, { decimals: 2, spaceAfterSymbol: false });
  const certified = parseCertifiedMilkUnit(unit);
  if (!certified) {
    return currency;
  }
  const unitLabel = formatLocalizedUnitLabel(certified, locale, 'short');
  return `${currency}/${unitLabel}`;
}

export function formatLocalizedDistance(
  distanceKm: number,
  locale: FormatterLocale = 'en'
): string {
  const loc = normalizeAppLocale(locale);
  const cleanKm = Math.max(0, toFiniteNumeric(distanceKm, 0));
  if (cleanKm < 1) {
    const meters = Math.round(cleanKm * 1000);
    const unit = loc === 'mr' ? 'मी' : loc === 'kn' ? 'ಮೀ' : 'm';
    return `${formatLocalizedInteger(meters, loc)} ${unit}`;
  }
  const unit = loc === 'mr' ? 'किमी' : loc === 'kn' ? 'ಕಿ.ಮೀ' : 'km';
  const formattedKm = formatLocalizedNumber(cleanKm, loc, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return `${formattedKm} ${unit}`;
}

function parseValidDate(input: Date | string | number | null | undefined): Date | null {
  if (input == null || input === '') return null;
  const dt = input instanceof Date ? input : new Date(input);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

export function formatLocalizedDate(
  dateInput: Date | string | number | null | undefined,
  locale: FormatterLocale = 'en',
  options?: Intl.DateTimeFormatOptions
): string {
  const dt = parseValidDate(dateInput);
  if (!dt) return '—';
  const tag = locale === 'en' ? 'en-IN' : getIntlNumericLocaleTag(locale);
  try {
    return new Intl.DateTimeFormat(tag, {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      ...options,
    }).format(dt);
  } catch {
    return dt.toLocaleDateString();
  }
}

export function formatLocalizedTime(
  dateInput: Date | string | number | null | undefined,
  locale: FormatterLocale = 'en',
  options?: Intl.DateTimeFormatOptions
): string {
  const dt = parseValidDate(dateInput);
  if (!dt) return '—';
  const tag = locale === 'en' ? 'en-IN' : getIntlNumericLocaleTag(locale);
  try {
    return new Intl.DateTimeFormat(tag, {
      hour: '2-digit',
      minute: '2-digit',
      ...options,
    }).format(dt);
  } catch {
    return dt.toLocaleTimeString();
  }
}

export function formatLocalizedDateTime(
  dateInput: Date | string | number | null | undefined,
  locale: FormatterLocale = 'en'
): string {
  const dt = parseValidDate(dateInput);
  if (!dt) return '—';
  const datePart = formatLocalizedDate(dt, locale);
  const timePart = formatLocalizedTime(dt, locale);
  return `${datePart} · ${timePart}`;
}

export function formatLocalizedMonthYear(
  dateInput: Date | string | number,
  locale: FormatterLocale = 'en'
): string {
  const dt = parseValidDate(dateInput) ?? new Date();
  const tag = locale === 'en' ? 'en-IN' : getIntlNumericLocaleTag(locale);
  try {
    return new Intl.DateTimeFormat(tag, {
      month: 'long',
      year: 'numeric',
    }).format(dt);
  } catch {
    return dt.toLocaleDateString();
  }
}
