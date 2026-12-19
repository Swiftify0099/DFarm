import type {
  OfflineActorContext,
  OfflineTransactionContext,
  OutboxEventRecord,
  ScopedQueryFilter,
} from './types';
import { assertOfflineEntityPolicy, getOfflineEntityPolicy } from './offlineDataPolicy';

/**
 * Storage database names.
 * IMPORTANT: Expo Customer App IndexedDB (`ddfarm_customer_offline_v1`) MUST remain
 * completely isolated from the legacy Collection PWA IndexedDB (`dfarm_collection_local_db` v4).
 */
export const OFFLINE_SQLITE_DB_NAME = 'ddfarm_customer_offline.db';
export const OFFLINE_INDEXEDDB_NAME = 'ddfarm_customer_offline_v1';
export const LEGACY_COLLECTION_PWA_DB_NAME = 'dfarm_collection_local_db';

/**
 * Sensitive business entities blocked whenever local storage is NOT verified as
 * encrypted at rest (`isEncryptedAtRest === false`) OR when `strictNonSensitiveAllowlistEnforced === true`.
 *
 * When verified encryption is active and the strict allowlist lock is lifted
 * (`isEncryptedAtRest === true && strictNonSensitiveAllowlistEnforced === false`),
 * effective access is governed strictly by the single 5-tier policy in `offlineDataPolicy.ts`:
 * - Encrypted read cache allowed: `RATE_CHART`, minimized `CUSTOMER_PROFILE`/`STAFF_PROFILE`/etc.
 * - Encrypted provisional outbox writes allowed: `MILK_COLLECTION`, `RETAIL_SALE`, `ADVANCE`.
 * - Always blocked (even encrypted): `BILL_PAYMENT`, `PAYMENT`, `BULK_DISPATCH`, `BIOMETRIC_DATA`.
 */
export const PHASE6_DISABLED_BUSINESS_ENTITIES = new Set([
  'CUSTOMER_PROFILE',
  'STAFF_PROFILE',
  'MILK_COLLECTION',
  'FARMER_LEDGER',
  'ADVANCE',
  'BILL_PAYMENT',
  'PAYMENT',
  'BONUS',
  'STOCK',
  'INVENTORY',
  'RETAIL_SALE',
  'BULK_DISPATCH',
  'RATE_CHART',
  'BIOMETRIC_DATA',
]);

/**
 * Business entities that MUST NEVER be resolved via blind last-write-wins.
 * Conflicts on these entities preserve local & server snapshots and enter reviewable conflict state.
 */
const SENSITIVE_BUSINESS_ENTITY_TYPES = new Set([
  'CUSTOMER_PROFILE',
  'STAFF_PROFILE',
  'FARMER_PROFILE',
  'BIOMETRIC_DATA',
  'MILK_COLLECTION',
  'COLLECTION',
  'COLLECTION_ENTRY',
  'FARMER_LEDGER',
  'LEDGER_ENTRY',
  'PAYMENT',
  'BILL_PAYMENT',
  'ADVANCE',
  'FARMER_ADVANCE',
  'BONUS',
  'ANNUAL_BONUS',
  'STOCK',
  'INVENTORY',
  'RETAIL_SALE',
  'BULK_DISPATCH',
  'RATE_CHART',
]);

/**
 * Credentials & authentication secrets that MUST NEVER be persisted inside SQLite or IndexedDB.
 */
const FORBIDDEN_CREDENTIAL_KEYS = new Set([
  'otp',
  'otpcode',
  'password',
  'pin',
  'mpin',
  'accesstoken',
  'access_token',
  'refreshtoken',
  'refresh_token',
  'devicecredential',
  'device_credential',
  'privatekey',
  'private_key',
  'secretkey',
  'secret_key',
  'jwt',
  'bearer',
]);

const FORBIDDEN_ROLES_FOR_OFFLINE_BUSINESS_WRITES = new Set([
  'SUPER_ADMIN',
  'PLATFORM_OPERATOR',
  'GUEST_FARMER',
]);

/**
 * Explicit allowlist of non-PII, non-financial offline entity/aggregate types permitted
 * when local database storage is NOT verified as encrypted at rest (`isEncryptedAtRest === false`).
 */
export const PLAINTEXT_SAFE_ENTITY_TYPES = new Set([
  'OFFLINE_DIAGNOSTIC_PING',
  'SYNC_CHECKPOINT',
  'PROFILE_PREFERENCE_DRAFT',
  'STAFF_SHIFT_CHECKLIST_DRAFT',
  'CLIENT_NOTE',
  'FARMER_DRAFT_NOTE',
]);

const PLAINTEXT_ALLOWED_KEYS_BY_ENTITY: Record<string, ReadonlySet<string>> = {
  OFFLINE_DIAGNOSTIC_PING: new Set([
    'pingId',
    'seq',
    'clientTimeIso',
    'probeTag',
    'status',
    'value',
    'connectivityMode',
  ]),
  SYNC_CHECKPOINT: new Set([
    'checkpointId',
    'cursor',
    'stage',
    'completed',
    'recordedAt',
  ]),
  PROFILE_PREFERENCE_DRAFT: new Set([
    'preferredLocale',
    'language',
    'theme',
    'density',
    'defaultShift',
    'updatedAt',
  ]),
  STAFF_SHIFT_CHECKLIST_DRAFT: new Set([
    'shiftCode',
    'step',
    'stepIndex',
    'valveSealed',
    'checked',
    'chillerTempC',
    'sanitationOk',
    'canCount',
    'equipmentReady',
    'recordedAt',
  ]),
  CLIENT_NOTE: new Set([
    'category',
    'tagCode',
    'status',
    'step',
    'priority',
    'checked',
    'value',
    'celsius',
    'preserved',
    'x',
    'title',
    'text',
    'note',
    'summary',
    'recordedAt',
  ]),
  FARMER_DRAFT_NOTE: new Set([
    'category',
    'tagCode',
    'status',
    'step',
    'priority',
    'checked',
    'value',
    'title',
    'text',
    'note',
    'summary',
    'recordedAt',
  ]),
};

/**
 * Explicitly blocked PII and financial/business keys in plaintext local SQLite / IndexedDB.
 */
const FORBIDDEN_PLAINTEXT_PII_OR_FINANCIAL_KEYS = new Set([
  'name',
  'fullname',
  'farmername',
  'customername',
  'staffname',
  'firstname',
  'lastname',
  'phone',
  'phonenumber',
  'mobile',
  'mobilenumber',
  'email',
  'aadhaar',
  'aadhar',
  'pan',
  'ifsc',
  'bankaccount',
  'accountnumber',
  'upi',
  'upiid',
  'address',
  'village',
  'faceembedding',
  'biometric',
  'balance',
  'currentbalance',
  'outstandingbalance',
  'payableamount',
  'netamount',
  'grossamount',
  'totalamount',
  'amount',
  'paymentamount',
  'advanceamount',
  'bonusamount',
  'disbursement',
  'disbursementamount',
  'utr',
  'bankref',
  'liters',
  'qtyliters',
  'quantitykg',
  'quantity',
  'fat',
  'snf',
  'degree',
  'clr',
  'rate',
  'rateperliter',
  'rateperkg',
  'milkcategory',
  'cowliters',
  'buffaloliters',
]);

const PLAINTEXT_MAX_STRING_LENGTH = 240;
const PII_TEXT_PATTERNS: ReadonlyArray<{ name: string; regex: RegExp }> = [
  { name: 'MOBILE_NUMBER', regex: /(?:\+91[\s-]?)?[6-9]\d{9}\b/ },
  { name: 'EMAIL_ADDRESS', regex: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i },
  { name: 'AADHAAR_NUMBER', regex: /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/ },
  { name: 'PAN_NUMBER', regex: /\b[A-Z]{5}\d{4}[A-Z]\b/i },
  { name: 'IFSC_CODE', regex: /\b[A-Z]{4}0[A-Z0-9]{6}\b/i },
  { name: 'UPI_HANDLE', regex: /\b[\w.-]+@(?:okaxis|okicici|okhdfcbank|oksbi|ybl|paytm|upi|ibl|axl)\b/i },
  { name: 'CURRENCY_AMOUNT', regex: /(?:₹|rs\.?|inr)\s*\d/i },
  { name: 'BANK_ACCOUNT_PHRASE', regex: /\baccount\s*(?:no|number|#)?\s*[:=]?\s*\d{6,}/i },
];

export function isSensitiveBusinessEntityType(entityType: string): boolean {
  const normalized = String(entityType || '').trim().toUpperCase();
  if (!normalized) return true;
  if (SENSITIVE_BUSINESS_ENTITY_TYPES.has(normalized)) return true;
  return (
    normalized.includes('COLLECTION') ||
    normalized.includes('LEDGER') ||
    normalized.includes('PAYMENT') ||
    normalized.includes('ADVANCE') ||
    normalized.includes('BONUS') ||
    normalized.includes('STOCK') ||
    normalized.includes('INVENTORY') ||
    normalized.includes('BILL')
  );
}

/**
 * Recursively ensures sensitive credentials (OTPs, passwords, tokens, deviceCredential)
 * are never written to local offline SQLite / IndexedDB tables.
 */
export function assertNoSensitiveCredentialsInPayload(
  value: unknown,
  path = 'payload'
): void {
  if (value === null || value === undefined || typeof value !== 'object') {
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      assertNoSensitiveCredentialsInPayload(value[i], `${path}[${i}]`);
    }
    return;
  }
  const obj = value as Record<string, unknown>;
  for (const [key, nested] of Object.entries(obj)) {
    const normalizedKey = key.toLowerCase().replace(/[\s-]/g, '');
    if (FORBIDDEN_CREDENTIAL_KEYS.has(normalizedKey)) {
      throw new Error(
        `SECURITY_FORBIDDEN_LOCAL_SECRET: Sensitive credential field "${key}" at ${path}.${key} cannot be persisted in offline database`
      );
    }
    assertNoSensitiveCredentialsInPayload(nested, `${path}.${key}`);
  }
}

export function assertPlaintextStringSafe(text: string, path: string): void {
  if (text.length > PLAINTEXT_MAX_STRING_LENGTH) {
    throw new Error(
      `SECURITY_PLAINTEXT_TEXT_TOO_LONG: Field at ${path} exceeds safe plaintext operational note limit (${PLAINTEXT_MAX_STRING_LENGTH} chars)`
    );
  }
  for (const pattern of PII_TEXT_PATTERNS) {
    if (pattern.regex.test(text)) {
      throw new Error(
        `SECURITY_PLAINTEXT_PII_PATTERN: Field at ${path} contains disallowed sensitive ${pattern.name} pattern in unencrypted storage`
      );
    }
  }
}

/**
 * Enforces an explicit fail-closed allowlist whenever local storage is NOT encrypted at rest.
 * Rejects unapproved entity types (e.g., milk collection, farmer balances, advances, profiles),
 * disallowed keys, PII/financial attributes, and sensitive free-text patterns.
 */
export function assertPlaintextSafeStorage(
  entityType: string,
  payload: unknown,
  options: {
    isEncryptedAtRest: boolean;
    strictNonSensitiveAllowlistEnforced?: boolean;
    label?: string;
  }
): void {
  const path = options.label || entityType;
  assertNoSensitiveCredentialsInPayload(payload, path);

  const normalizedType = String(entityType || '').trim().toUpperCase();
  const policyRule = getOfflineEntityPolicy(normalizedType);
  const enforceAllowlist =
    options.strictNonSensitiveAllowlistEnforced ?? !options.isEncryptedAtRest;

  if (options.isEncryptedAtRest && !enforceAllowlist) {
    if (policyRule && (policyRule.tier === 'PROHIBITED_LOCAL_PERSISTENCE' || policyRule.tier === 'ONLINE_ONLY')) {
      assertOfflineEntityPolicy({
        entityType: normalizedType,
        operation: 'WRITE_PROVISIONAL',
        isEncryptedAtRest: true,
        payload: payload && typeof payload === 'object' && !Array.isArray(payload)
          ? (payload as Record<string, unknown>)
          : undefined,
      });
    }
    if (policyRule && payload && typeof payload === 'object' && !Array.isArray(payload)) {
      const payloadObj = payload as Record<string, unknown>;
      const opMode =
        policyRule.tier === 'LIMITED_MINIMIZED_CACHE' || normalizedType === 'RATE_CHART'
          ? 'READ_CACHE'
          : 'WRITE_PROVISIONAL';
      assertOfflineEntityPolicy({
        entityType: normalizedType,
        operation: opMode,
        isEncryptedAtRest: true,
        payload: payloadObj,
      });
    }
    return;
  }

  if (!PLAINTEXT_SAFE_ENTITY_TYPES.has(normalizedType)) {
    if (options.isEncryptedAtRest || PHASE6_DISABLED_BUSINESS_ENTITIES.has(normalizedType)) {
      throw new Error(
        options.isEncryptedAtRest
          ? `SECURITY_PHASE6_ENTITY_DISABLED_IN_PHASE5: Entity type "${normalizedType}" is blocked while strict non-sensitive allowlist mode is active. Use verified encrypted policy mode (offlineDataPolicy.ts) for approved entities.`
          : `SECURITY_PLAINTEXT_ENTITY_DISALLOWED: Entity type "${normalizedType}" cannot be persisted without verified at-rest encryption`
      );
    }
    throw new Error(
      `SECURITY_PLAINTEXT_ENTITY_DISALLOWED: Entity type "${normalizedType}" cannot be persisted without verified at-rest encryption`
    );
  }

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error(
      `SECURITY_PLAINTEXT_PAYLOAD_INVALID: Payload for "${normalizedType}" must be a structured flat object`
    );
  }

  const allowedKeys = PLAINTEXT_ALLOWED_KEYS_BY_ENTITY[normalizedType];
  for (const [key, val] of Object.entries(payload as Record<string, unknown>)) {
    const normalizedKey = key.toLowerCase().replace(/[\s_-]/g, '');
    if (FORBIDDEN_PLAINTEXT_PII_OR_FINANCIAL_KEYS.has(normalizedKey)) {
      throw new Error(
        `SECURITY_PLAINTEXT_PII_OR_FINANCIAL_DENIED: Disallowed sensitive field "${key}" at ${path}.${key} cannot be persisted in unencrypted local storage`
      );
    }
    if (!allowedKeys || !allowedKeys.has(key)) {
      throw new Error(
        `SECURITY_PLAINTEXT_FIELD_DISALLOWED: Unlisted field "${key}" at ${path}.${key} is rejected by plaintext storage allowlist for ${normalizedType}`
      );
    }
    if (val !== null && val !== undefined && typeof val === 'object') {
      throw new Error(
        `SECURITY_PLAINTEXT_NESTED_OBJECT_DISALLOWED: Nested object/array field "${key}" at ${path}.${key} is disallowed in unencrypted storage`
      );
    }
    if (typeof val === 'string') {
      assertPlaintextStringSafe(val, `${path}.${key}`);
    }
  }
}

export function sanitizePlaintextSnapshot(
  entityType: string,
  snapshot: Record<string, unknown> | null | undefined,
  options: {
    isEncryptedAtRest: boolean;
    strictNonSensitiveAllowlistEnforced?: boolean;
  }
): Record<string, unknown> | null {
  if (!snapshot || typeof snapshot !== 'object') return null;
  const enforceAllowlist =
    options.strictNonSensitiveAllowlistEnforced ?? !options.isEncryptedAtRest;
  if (options.isEncryptedAtRest && !enforceAllowlist) {
    return sanitizeDiagnosticsSnapshot(snapshot);
  }
  const normalizedType = String(entityType || '').trim().toUpperCase();
  const allowedKeys = PLAINTEXT_ALLOWED_KEYS_BY_ENTITY[normalizedType];
  const sanitized: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(snapshot)) {
    const norm = k.toLowerCase().replace(/[\s_-]/g, '');
    if (
      FORBIDDEN_CREDENTIAL_KEYS.has(norm) ||
      FORBIDDEN_PLAINTEXT_PII_OR_FINANCIAL_KEYS.has(norm)
    ) {
      continue;
    }
    if (k === 'serverVersion' || k === 'syncedAt' || k === 'errorCode') {
      sanitized[k] = v;
      continue;
    }
    if (allowedKeys?.has(k) && (v === null || typeof v !== 'object')) {
      if (typeof v === 'string') {
        try {
          assertPlaintextStringSafe(v, k);
          sanitized[k] = v;
        } catch {
          sanitized[k] = '[REDACTED_SENSITIVE_TEXT]';
        }
      } else {
        sanitized[k] = v;
      }
    }
  }
  return sanitized;
}

export function validateOfflineActorContext(
  context: Partial<OfflineActorContext> | null | undefined
): { valid: boolean; reason?: string } {
  if (!context) {
    return { valid: false, reason: 'Offline context is missing' };
  }
  if (context.actorType !== 'CUSTOMER' && context.actorType !== 'STAFF') {
    return { valid: false, reason: 'Invalid actorType; must be CUSTOMER or STAFF' };
  }
  if (!context.actorId || !String(context.actorId).trim()) {
    return { valid: false, reason: 'Missing actorId' };
  }
  if (!context.organizationId || !String(context.organizationId).trim()) {
    return { valid: false, reason: 'Missing organizationId' };
  }
  if (!context.deviceId || !String(context.deviceId).trim()) {
    return { valid: false, reason: 'Missing deviceId' };
  }
  const normalizedRole = String(context.role || '').trim().toUpperCase();
  if (normalizedRole && FORBIDDEN_ROLES_FOR_OFFLINE_BUSINESS_WRITES.has(normalizedRole)) {
    return {
      valid: false,
      reason: `Actor role ${normalizedRole} is excluded from tenant offline business writes`,
    };
  }
  if (
    context.actorType === 'CUSTOMER' &&
    context.registrationStatus &&
    context.registrationStatus !== 'APPROVED'
  ) {
    return {
      valid: false,
      reason: `Unapproved customer (${context.registrationStatus}) cannot enqueue offline writes`,
    };
  }
  if (context.dairyId && context.dairyId !== context.organizationId) {
    return {
      valid: false,
      reason: 'Contradictory dairyId and organizationId in offline context',
    };
  }
  if (
    context.centerId &&
    Array.isArray(context.allowedCenterIds) &&
    context.allowedCenterIds.length > 0 &&
    !context.allowedCenterIds.includes(context.centerId)
  ) {
    return {
      valid: false,
      reason: 'Context centerId is not in caller allowedCenterIds',
    };
  }
  return { valid: true };
}

export function assertValidOfflineActorContext(
  context: OfflineActorContext
): OfflineActorContext {
  const result = validateOfflineActorContext(context);
  if (!result.valid) {
    throw new Error(`INVALID_OFFLINE_CONTEXT: ${result.reason}`);
  }
  return context;
}

export function toScopedQueryFilter(context: OfflineActorContext): ScopedQueryFilter {
  assertValidOfflineActorContext(context);
  return {
    organizationId: context.organizationId,
    actorType: context.actorType,
    actorId: context.actorId,
  };
}

export function doesOutboxEventMatchContext(
  event: Pick<
    OutboxEventRecord,
    'actorType' | 'actorId' | 'organizationId' | 'dairyId' | 'centerId' | 'deviceId'
  >,
  activeContext: OfflineActorContext
): { matches: boolean; reason?: string } {
  if (event.actorType !== activeContext.actorType) {
    return { matches: false, reason: 'ActorType mismatch between queued event and active session' };
  }
  if (event.actorId !== activeContext.actorId) {
    return { matches: false, reason: 'ActorId mismatch between queued event and active session' };
  }
  if (event.organizationId !== activeContext.organizationId) {
    return { matches: false, reason: 'OrganizationId mismatch between queued event and active session' };
  }
  if (event.dairyId && activeContext.dairyId && event.dairyId !== activeContext.dairyId) {
    return { matches: false, reason: 'DairyId mismatch between queued event and active session' };
  }
  if (
    event.centerId &&
    Array.isArray(activeContext.allowedCenterIds) &&
    activeContext.allowedCenterIds.length > 0 &&
    !activeContext.allowedCenterIds.includes(event.centerId)
  ) {
    return { matches: false, reason: 'Queued event centerId is outside active allowedCenterIds' };
  }
  if (event.deviceId !== activeContext.deviceId) {
    return { matches: false, reason: 'DeviceId mismatch between queued event and active device' };
  }
  return { matches: true };
}

export function sanitizeErrorMessageForLog(message: string | null | undefined): string | null {
  if (!message) return null;
  // Redact any Bearer token or long hex/JWT-like substrings before persisting diagnostics
  return String(message)
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/eyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]*/g, '[JWT_REDACTED]')
    .slice(0, 500);
}

export function sanitizeDiagnosticsSnapshot(
  input: Record<string, unknown> | null | undefined
): Record<string, unknown> {
  if (!input || typeof input !== 'object') return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    const norm = k.toLowerCase().replace(/[\s-]/g, '');
    if (FORBIDDEN_CREDENTIAL_KEYS.has(norm) || norm.includes('token') || norm.includes('phone') || norm.includes('mobile')) {
      out[k] = '[REDACTED]';
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = sanitizeDiagnosticsSnapshot(v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function generateUuidV4(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') {
    return c.randomUUID();
  }
  const expoRuntime = (globalThis as { expo?: { uuidv4?: () => string } }).expo;
  if (expoRuntime && typeof expoRuntime.uuidv4 === 'function') {
    return expoRuntime.uuidv4();
  }
  const bytes = new Uint8Array(16);
  if (c && typeof c.getRandomValues === 'function') {
    c.getRandomValues(bytes);
  } else {
    throw new Error('CSPRNG_UNAVAILABLE: Cryptographic random generator is required');
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Canonical JSON serialization with sorted keys for deterministic payload comparisons.
 */
export function canonicalJsonStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${canonicalJsonStringify(obj[k])}`)
    .join(',')}}`;
}

export function buildSyncMetadataScopeKey(
  filter: ScopedQueryFilter,
  deviceId: string,
  resource: string
): string {
  return `${filter.organizationId}:${filter.actorType}:${filter.actorId}:${deviceId}:${resource}`;
}

export async function assertScopeInvariantOnTransaction(
  _tx: OfflineTransactionContext,
  context: OfflineActorContext
): Promise<void> {
  assertValidOfflineActorContext(context);
}
