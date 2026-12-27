import type { MilkCollectionRecord } from '../../types/collection';
import type { FormatterLocale } from '../i18n/formatters';
import { getIntlNumericLocaleTag } from '../i18n/formatters';

export type CertifiedUnitOrMixed = 'LITERS' | 'KG' | 'MIXED' | null;

export interface BucketSummary {
  count: number;
  quantity: number | null;
  unit: CertifiedUnitOrMixed;
  hasMixedUnits: boolean;
  totalAmount: number;
  avgFat: number | null;
  avgSnf: number | null;
  avgClr: number | null;
  avgRate: number | null;
  latestTime: string | null;
}

export interface AggregatedMilkSummary {
  count: number;
  cow: BucketSummary;
  buffalo: BucketSummary;
  morning: BucketSummary;
  evening: BucketSummary;
  totalQuantity: number | null;
  totalUnit: CertifiedUnitOrMixed;
  hasMixedUnits: boolean;
  totalAmount: number;
  avgFat: number | null;
  avgSnf: number | null;
  avgClr: number | null;
  avgRate: number | null;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Returns the authoritative India/dairy business date (Asia/Kolkata, UTC+05:30)
 * in YYYY-MM-DD format so morning/late-night UTC offsets never select the wrong day.
 */
export function getIndiaBusinessDateIso(now: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) {
      return `${y}-${m}-${d}`;
    }
  } catch {
    // Fallback below if Intl timeZone database is unavailable
  }
  const istMs = now.getTime() + 330 * 60 * 1000;
  const istDate = new Date(istMs);
  const y = istDate.getUTCFullYear();
  const m = String(istDate.getUTCMonth() + 1).padStart(2, '0');
  const d = String(istDate.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Pure calendar arithmetic for YYYY-MM-DD strings without local DST/timezone drift.
 */
export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  if (!ISO_DATE_RE.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const outY = dt.getUTCFullYear();
  const outM = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const outD = String(dt.getUTCDate()).padStart(2, '0');
  return `${outY}-${outM}-${outD}`;
}

/**
 * Safely extracts localized day / short-month / year labels for YYYY-MM-DD dates
 * without shifting backward a day in negative UTC offsets.
 */
export function formatIsoDateBadgeParts(
  isoDate: string | undefined | null,
  locale: FormatterLocale = 'en'
): { day: string; month: string; year: string; fullShort: string } {
  if (!isoDate || !ISO_DATE_RE.test(isoDate)) {
    return { day: '—', month: '', year: '', fullShort: isoDate || '—' };
  }
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const tag = locale === 'en' ? 'en-IN' : getIntlNumericLocaleTag(locale);
  const dayStr = String(d).padStart(2, '0');
  let monthStr = String(m).padStart(2, '0');
  try {
    monthStr = new Intl.DateTimeFormat(tag, {
      month: 'short',
      timeZone: 'Asia/Kolkata',
    }).format(dt);
  } catch {
    const enMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    monthStr = enMonths[m - 1] || monthStr;
  }
  const yearStr = String(y);
  return {
    day: dayStr,
    month: monthStr,
    year: yearStr,
    fullShort: `${dayStr} ${monthStr} ${yearStr}`,
  };
}

/**
 * Formats HH:mm (24h) or already-formatted time strings into clean "08:00 AM" / "05:30 PM".
 */
export function format12HourShiftTime(rawTime?: string | null): string {
  const clean = String(rawTime || '').trim();
  if (!clean) return '—';
  if (/\b(AM|PM)\b/i.test(clean)) {
    return clean.toUpperCase();
  }
  const match = clean.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return clean;
  let hours = Number(match[1]);
  const minutes = match[2];
  if (!Number.isFinite(hours) || hours < 0 || hours > 23) return clean;
  const suffix = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  if (hours === 0) hours = 12;
  return `${String(hours).padStart(2, '0')}:${minutes} ${suffix}`;
}

function getRecordUnit(rec: MilkCollectionRecord): 'KG' | 'LITERS' | null {
  const raw = String((rec as any)?.measurementUnit ?? '').trim().toUpperCase();
  if (raw === 'KG' || raw === 'KGS' || raw === 'KILOGRAM' || raw === 'KILOGRAMS') return 'KG';
  if (raw === 'L' || raw === 'LITER' || raw === 'LITERS' || raw === 'LITRE' || raw === 'LITRES') {
    return 'LITERS';
  }
  // Legacy normalized MilkCollectionRecord defaults absent unit to LITERS
  if (!raw && (rec as any)?.quantityLiters !== undefined) return 'LITERS';
  return null;
}

function getRecordQty(rec: MilkCollectionRecord): number {
  const raw =
    rec?.quantityLiters ??
    (rec as any)?.weightLiters ??
    (rec as any)?.quantity ??
    0;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function getRecordAnimal(rec: MilkCollectionRecord): 'COW' | 'BUFFALO' {
  const raw = String(rec?.animalType ?? (rec as any)?.milkCategory ?? 'COW').toUpperCase();
  return raw === 'BUFFALO' ? 'BUFFALO' : 'COW';
}

function getRecordShift(rec: MilkCollectionRecord): 'MORNING' | 'EVENING' {
  const raw = String(rec?.shift ?? (rec as any)?.shiftType ?? 'MORNING').toUpperCase();
  return raw === 'EVENING' ? 'EVENING' : 'MORNING';
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function aggregateBucket(records: MilkCollectionRecord[]): BucketSummary {
  if (records.length === 0) {
    return {
      count: 0,
      quantity: null,
      unit: null,
      hasMixedUnits: false,
      totalAmount: 0,
      avgFat: null,
      avgSnf: null,
      avgClr: null,
      avgRate: null,
      latestTime: null,
    };
  }

  const units = new Set<'KG' | 'LITERS'>();
  let unknownUnit = false;
  let qtySum = 0;
  let amountSum = 0;
  let fatWeighted = 0;
  let fatQty = 0;
  let snfWeighted = 0;
  let snfQty = 0;
  let clrWeighted = 0;
  let clrQty = 0;
  let latestTime: string | null = null;

  for (const rec of records) {
    const u = getRecordUnit(rec);
    if (u) units.add(u);
    else unknownUnit = true;

    const q = getRecordQty(rec);
    qtySum += q;
    const amt = Number(rec?.totalAmount ?? 0);
    if (Number.isFinite(amt)) amountSum += amt;

    const fat = Number(rec?.fatPercentage ?? (rec as any)?.fat ?? 0);
    if (Number.isFinite(fat) && fat > 0 && q > 0) {
      fatWeighted += fat * q;
      fatQty += q;
    }

    const snfRaw = rec?.snfPercentage ?? (rec as any)?.snf;
    const snf = snfRaw != null && snfRaw !== '' ? Number(snfRaw) : NaN;
    if (Number.isFinite(snf) && snf > 0 && q > 0) {
      snfWeighted += snf * q;
      snfQty += q;
    }

    const clrRaw = rec?.lactometerReading ?? (rec as any)?.clrDensity;
    const clr = clrRaw != null && clrRaw !== '' ? Number(clrRaw) : NaN;
    if (Number.isFinite(clr) && clr > 0 && q > 0) {
      clrWeighted += clr * q;
      clrQty += q;
    }

    const t = String(rec?.collectionTime || '').trim();
    if (t && (!latestTime || t.localeCompare(latestTime) > 0)) {
      latestTime = t;
    }
  }

  const hasMixedUnits = units.size > 1 || (units.size > 0 && unknownUnit);
  const resolvedUnit: CertifiedUnitOrMixed = hasMixedUnits
    ? 'MIXED'
    : units.size === 1
    ? Array.from(units)[0]
    : null;

  const totalAmount = round2(amountSum);
  const safeQty = hasMixedUnits || resolvedUnit === null ? null : round2(qtySum);
  const avgFat = !hasMixedUnits && fatQty > 0 ? fatWeighted / fatQty : null;
  const avgSnf = !hasMixedUnits && snfQty > 0 ? snfWeighted / snfQty : null;
  const avgClr = !hasMixedUnits && clrQty > 0 ? clrWeighted / clrQty : null;

  let avgRate: number | null = null;
  if (!hasMixedUnits && records.length === 1) {
    const directRate = Number(
      records[0]?.ratePerLiter ?? (records[0] as any)?.appliedRatePerLiter ?? NaN
    );
    avgRate = Number.isFinite(directRate) && directRate > 0 ? round2(directRate) : null;
  } else if (!hasMixedUnits && qtySum > 0 && totalAmount > 0) {
    avgRate = round2(totalAmount / qtySum);
  }

  return {
    count: records.length,
    quantity: safeQty,
    unit: resolvedUnit,
    hasMixedUnits,
    totalAmount,
    avgFat,
    avgSnf,
    avgClr,
    avgRate,
    latestTime,
  };
}

/**
 * Aggregates eligible milk collection records without merging incompatible units
 * (KG vs LITERS) and keeping Cow/Buffalo and Morning/Evening breakdowns independent.
 */
export function aggregateMilkRecords(
  records: MilkCollectionRecord[]
): AggregatedMilkSummary {
  const safe = Array.isArray(records) ? records : [];
  const cowRecords: MilkCollectionRecord[] = [];
  const buffaloRecords: MilkCollectionRecord[] = [];
  const morningRecords: MilkCollectionRecord[] = [];
  const eveningRecords: MilkCollectionRecord[] = [];

  for (const rec of safe) {
    if (!rec) continue;
    if (getRecordAnimal(rec) === 'BUFFALO') buffaloRecords.push(rec);
    else cowRecords.push(rec);

    if (getRecordShift(rec) === 'EVENING') eveningRecords.push(rec);
    else morningRecords.push(rec);
  }

  const all = aggregateBucket(safe);
  return {
    count: all.count,
    cow: aggregateBucket(cowRecords),
    buffalo: aggregateBucket(buffaloRecords),
    morning: aggregateBucket(morningRecords),
    evening: aggregateBucket(eveningRecords),
    totalQuantity: all.quantity,
    totalUnit: all.unit,
    hasMixedUnits: all.hasMixedUnits,
    totalAmount: all.totalAmount,
    avgFat: all.avgFat,
    avgSnf: all.avgSnf,
    avgClr: all.avgClr,
    avgRate: all.avgRate,
  };
}

export function filterRecordsByDate(
  records: MilkCollectionRecord[],
  targetIsoDate: string
): MilkCollectionRecord[] {
  if (!Array.isArray(records) || !targetIsoDate) return [];
  return records.filter((r) => String(r?.collectionDate || '').slice(0, 10) === targetIsoDate);
}
