import type { BuyerAddress, BuyerAddressPayload } from './buyerApi';

export type BuyerAddressLabel = 'HOME' | 'WORK' | 'OTHER';
export type BuyerCoordSource = 'GPS' | 'PIN_ADJUST' | 'GEOCODE';

export type ReverseGeocodeStatus =
  | 'IDLE'
  | 'LOADING'
  | 'SUCCESS'
  | 'PARTIAL'
  | 'EMPTY'
  | 'ERROR';

export interface AddressDraft {
  label: BuyerAddressLabel;
  customLabel: string;
  recipientName: string;
  houseBuilding: string;
  streetArea: string;
  landmark: string;
  city: string;
  stateName: string;
  pinCode: string;
  searchText: string;
  latitude: number | null;
  longitude: number | null;
  coordSource: BuyerCoordSource | null;
  hasSelectedLocation: boolean;
  addressPreview: string | null;
  reverseGeocodeStatus: ReverseGeocodeStatus;
  reverseGeocodeMessage: string | null;
  autoFilledFields: {
    streetArea: boolean;
    city: boolean;
    stateName: boolean;
    pinCode: boolean;
  };
}

export interface ReverseGeocodeLike {
  name?: string | null;
  street?: string | null;
  streetNumber?: string | null;
  district?: string | null;
  subregion?: string | null;
  city?: string | null;
  region?: string | null;
  postalCode?: string | null;
  formattedAddress?: string | null;
}

export interface ParsedReverseGeocode {
  streetArea: string | null;
  city: string | null;
  stateName: string | null;
  pinCode: string | null;
  preview: string | null;
  missingFields: ('streetArea' | 'city' | 'pinCode')[];
  isPartial: boolean;
}

export interface SequenceGuard {
  next: () => number;
  isLatest: (id: number) => boolean;
  invalidate: () => void;
}

const INDIAN_PIN_RE = /^[1-9]\d{5}$/;

export function isValidIndianPin(raw: string | null | undefined): boolean {
  const cleaned = String(raw || '').replace(/\s+/g, '');
  return INDIAN_PIN_RE.test(cleaned);
}

export function isValidCoordPair(
  latitude: number | null | undefined,
  longitude: number | null | undefined
): boolean {
  if (latitude === null || latitude === undefined || longitude === null || longitude === undefined) {
    return false;
  }
  return (
    typeof latitude === 'number' &&
    typeof longitude === 'number' &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}

export function roundCoord(value: number): number {
  return Number(value.toFixed(7));
}

export function createSequenceGuard(): SequenceGuard {
  let seq = 0;
  return {
    next: () => {
      seq += 1;
      return seq;
    },
    isLatest: (id: number) => id === seq,
    invalidate: () => {
      seq += 1;
    },
  };
}

/**
 * Returns a clean draft for adding a brand new address.
 * Never inherits coordinates, coordSource, search text, or status from a previously selected address.
 */
export function createInitialAddressDraft(defaultRecipientName = ''): AddressDraft {
  return {
    label: 'HOME',
    customLabel: '',
    recipientName: defaultRecipientName,
    houseBuilding: '',
    streetArea: '',
    landmark: '',
    city: '',
    stateName: '',
    pinCode: '',
    searchText: '',
    latitude: null,
    longitude: null,
    coordSource: null,
    hasSelectedLocation: false,
    addressPreview: null,
    reverseGeocodeStatus: 'IDLE',
    reverseGeocodeMessage: null,
    autoFilledFields: {
      streetArea: false,
      city: false,
      stateName: false,
      pinCode: false,
    },
  };
}

/**
 * Restores an existing saved address verbatim, preserving unchanged coordinates and source.
 */
export function createEditAddressDraft(addr: BuyerAddress): AddressDraft {
  const hasCoords = isValidCoordPair(addr.latitude, addr.longitude);
  return {
    label: addr.label,
    customLabel: addr.customLabel || '',
    recipientName: addr.recipientName || '',
    houseBuilding: addr.houseBuilding,
    streetArea: addr.streetArea,
    landmark: addr.landmark || '',
    city: addr.city,
    stateName: addr.state || '',
    pinCode: addr.pinCode,
    searchText: '',
    latitude: hasCoords ? roundCoord(addr.latitude as number) : null,
    longitude: hasCoords ? roundCoord(addr.longitude as number) : null,
    coordSource: hasCoords ? (addr.coordSource || 'PIN_ADJUST') : null,
    hasSelectedLocation: hasCoords,
    addressPreview: addr.formattedAddress || null,
    reverseGeocodeStatus: 'IDLE',
    reverseGeocodeMessage: null,
    autoFilledFields: {
      streetArea: false,
      city: false,
      stateName: false,
      pinCode: false,
    },
  };
}

function cleanText(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function isPlusCodeOrCoordLike(text: string): boolean {
  return /^[A-Z0-9]{4,8}\+[A-Z0-9]{2,4}\b/i.test(text) || /^-?\d+\.\d+\s*,\s*-?\d+\.\d+$/.test(text);
}

function dedupeParts(parts: (string | null | undefined)[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const p of parts) {
    const clean = cleanText(p);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

/**
 * Extracts only genuine provider-supplied fields from an Expo Location reverse-geocode object.
 * Never invents house/flat number, building name, street, landmark, city, state, or PIN code.
 */
export function parseExpoReverseGeocodeResult(
  raw: ReverseGeocodeLike | null | undefined
): ParsedReverseGeocode {
  if (!raw) {
    return {
      streetArea: null,
      city: null,
      stateName: null,
      pinCode: null,
      preview: null,
      missingFields: ['streetArea', 'city', 'pinCode'],
      isPartial: true,
    };
  }

  const street = cleanText(raw.street);
  const district = cleanText(raw.district);
  const rawName = cleanText(raw.name);
  const subregion = cleanText(raw.subregion);
  const city = cleanText(raw.city) || subregion || null;
  const stateName = cleanText(raw.region);
  const rawPin = cleanText(raw.postalCode)?.replace(/\s+/g, '') || null;
  const pinCode = rawPin && INDIAN_PIN_RE.test(rawPin) ? rawPin : null;

  const streetCandidates = [street, district].filter(Boolean) as string[];
  // Only include `name` as area fallback when it is not a Plus Code, not identical to city/state/pin, and not purely numeric
  if (
    streetCandidates.length === 0 &&
    rawName &&
    !isPlusCodeOrCoordLike(rawName) &&
    !/^\d+$/.test(rawName) &&
    rawName.toLowerCase() !== (city || '').toLowerCase() &&
    rawName.toLowerCase() !== (stateName || '').toLowerCase() &&
    rawName !== rawPin
  ) {
    streetCandidates.push(rawName);
  }

  const streetAreaParts = dedupeParts(streetCandidates);
  const streetArea = streetAreaParts.length > 0 ? streetAreaParts.join(', ') : null;

  const previewParts = dedupeParts([
    streetArea,
    city,
    stateName,
  ]);
  const basePreview =
    cleanText(raw.formattedAddress) ||
    (previewParts.length > 0 ? previewParts.join(', ') : null);
  const preview =
    basePreview && pinCode && !basePreview.includes(pinCode)
      ? `${basePreview} - ${pinCode}`
      : basePreview;

  const missingFields: ('streetArea' | 'city' | 'pinCode')[] = [];
  if (!streetArea) missingFields.push('streetArea');
  if (!city) missingFields.push('city');
  if (!pinCode) missingFields.push('pinCode');

  return {
    streetArea,
    city,
    stateName,
    pinCode,
    preview,
    missingFields,
    isPartial: missingFields.length > 0,
  };
}

/**
 * Applies a reverse-geocoded result onto the current address draft.
 * - Preserves customer-entered `houseBuilding`, `landmark`, `recipientName`, `label`, `customLabel`.
 * - Updates `streetArea`, `city`, `stateName`, `pinCode` whenever the provider returns them.
 * - Clears previously auto-filled fields if the new pin location did NOT return them,
 *   preventing stale city/PIN mismatches across moved pins.
 */
export function applyReverseGeocodeToDraft(
  current: AddressDraft,
  parsed: ParsedReverseGeocode,
  options: { preserveManualFieldsWhenMissing?: boolean } = {}
): AddressDraft {
  const preserveManual = options.preserveManualFieldsWhenMissing !== false;

  const resolveField = (
    key: 'streetArea' | 'city' | 'stateName' | 'pinCode',
    incoming: string | null
  ): { value: string; autoFilled: boolean } => {
    if (incoming) {
      return { value: incoming, autoFilled: true };
    }
    if (current.autoFilledFields[key]) {
      return { value: '', autoFilled: false };
    }
    if (preserveManual) {
      return { value: current[key], autoFilled: false };
    }
    return { value: '', autoFilled: false };
  };

  const streetRes = resolveField('streetArea', parsed.streetArea);
  const cityRes = resolveField('city', parsed.city);
  const stateRes = resolveField('stateName', parsed.stateName);
  const pinRes = resolveField('pinCode', parsed.pinCode);

  const missingLabels = parsed.missingFields.map((f) =>
    f === 'streetArea' ? 'street/area' : f === 'pinCode' ? 'PIN code' : 'city'
  );

  let status: ReverseGeocodeStatus = 'SUCCESS';
  let message =
    'Location details updated. Enter house / flat / building manually and verify the PIN code.';

  if (!parsed.preview && missingLabels.length === 3) {
    status = 'EMPTY';
    message = 'No address details found for this pin. Enter street, city, and PIN manually.';
  } else if (parsed.isPartial) {
    status = 'PARTIAL';
    message = `Partial address found (missing ${missingLabels.join(', ')}). Fill missing fields manually.`;
  }

  return {
    ...current,
    streetArea: streetRes.value,
    city: cityRes.value,
    stateName: stateRes.value,
    pinCode: pinRes.value,
    addressPreview: parsed.preview,
    reverseGeocodeStatus: status,
    reverseGeocodeMessage: message,
    autoFilledFields: {
      streetArea: streetRes.autoFilled,
      city: cityRes.autoFilled,
      stateName: stateRes.autoFilled,
      pinCode: pinRes.autoFilled,
    },
  };
}

export function classifyGeocodingError(err: unknown): {
  code: 'TIMEOUT' | 'NETWORK' | 'QUOTA' | 'PERMISSION' | 'UNAVAILABLE' | 'UNKNOWN';
  message: string;
} {
  const raw = String((err as any)?.message || err || '').trim();
  if (/timeout|timed out|etimedout/i.test(raw)) {
    return {
      code: 'TIMEOUT',
      message: 'Address lookup timed out. Check your connection or enter address fields manually.',
    };
  }
  if (/network|unavailable|e_geocoder_unavailable|grpc|ioexception|offline|cannot connect/i.test(raw)) {
    return {
      code: 'NETWORK',
      message: 'Address lookup service is temporarily unreachable. Enter address fields manually or retry.',
    };
  }
  if (/quota|rate|limit|over_query_limit|429/i.test(raw)) {
    return {
      code: 'QUOTA',
      message: 'Address lookup quota reached. Please enter address fields manually.',
    };
  }
  if (/permission|denied/i.test(raw)) {
    return {
      code: 'PERMISSION',
      message: 'Location permission was denied. Search an address or tap the map manually.',
    };
  }
  return {
    code: 'UNAVAILABLE',
    message: 'Could not look up street address for this pin. Verify and enter missing fields manually.',
  };
}

export function buildAddressPayloadFromDraft(
  draft: AddressDraft
): { ok: true; payload: BuyerAddressPayload } | { ok: false; error: string } {
  const houseBuilding = draft.houseBuilding.trim();
  const streetArea = draft.streetArea.trim();
  const city = draft.city.trim();
  const cleanPin = draft.pinCode.replace(/\s+/g, '');

  if (houseBuilding.length < 2) {
    return { ok: false, error: 'House / flat / building details are required.' };
  }
  if (streetArea.length < 2) {
    return { ok: false, error: 'Street / area is required.' };
  }
  if (city.length < 2) {
    return { ok: false, error: 'City / town is required.' };
  }
  if (!INDIAN_PIN_RE.test(cleanPin)) {
    return { ok: false, error: 'Enter a valid 6-digit Indian PIN code.' };
  }

  let latitude: number | null = null;
  let longitude: number | null = null;
  let coordSource: BuyerCoordSource | null = null;

  if (draft.hasSelectedLocation) {
    if (!isValidCoordPair(draft.latitude, draft.longitude)) {
      return { ok: false, error: 'Selected map coordinates are invalid. Re-select your location on the map.' };
    }
    latitude = roundCoord(draft.latitude as number);
    longitude = roundCoord(draft.longitude as number);
    coordSource = draft.coordSource || 'PIN_ADJUST';
  }

  return {
    ok: true,
    payload: {
      label: draft.label,
      customLabel: draft.label === 'OTHER' ? draft.customLabel.trim() || null : null,
      recipientName: draft.recipientName.trim() || null,
      houseBuilding,
      streetArea,
      landmark: draft.landmark.trim() || null,
      city,
      state: draft.stateName.trim() || null,
      pinCode: cleanPin,
      latitude,
      longitude,
      coordSource,
    },
  };
}

export function formatSelectedCoordBadge(
  latitude: number | null,
  longitude: number | null,
  coordSource: BuyerCoordSource | null,
  hasSelectedLocation: boolean
): string {
  if (!hasSelectedLocation || !isValidCoordPair(latitude, longitude)) {
    return 'No location pinned yet';
  }
  const sourceLabel =
    coordSource === 'GPS'
      ? 'GPS'
      : coordSource === 'GEOCODE'
        ? 'Search'
        : 'Map Pin';
  return `${(latitude as number).toFixed(5)}, ${(longitude as number).toFixed(5)} (${sourceLabel})`;
}

/**
 * Runs an async geocoding promise with an explicit timeout so slow providers
 * cannot leave UI spinners stuck indefinitely.
 */
export function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label = 'Address lookup'): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error(`${label} timed out after ${timeoutMs}ms`));
      }
    }, timeoutMs);
    promise.then(
      (value) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(value);
        }
      },
      (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      }
    );
  });
}
