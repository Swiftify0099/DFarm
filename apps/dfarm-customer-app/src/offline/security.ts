import type {
  OfflineActorContext,
  OfflineTransactionContext,
  OutboxEventRecord,
  ScopedQueryFilter,
} from './types';

/**
 * Storage database names.
 * IMPORTANT: Expo Customer App IndexedDB (`ddfarm_customer_offline_v1`) MUST remain
 * completely isolated from the legacy Collection PWA IndexedDB (`dfarm_collection_local_db` v4).
 */
export const OFFLINE_SQLITE_DB_NAME = 'ddfarm_customer_offline.db';
export const OFFLINE_INDEXEDDB_NAME = 'ddfarm_customer_offline_v1';
export const LEGACY_COLLECTION_PWA_DB_NAME = 'dfarm_collection_local_db';

/**
 * Business entities that MUST NEVER be resolved via blind last-write-wins.
 * Conflicts on these entities preserve local & server snapshots and enter reviewable conflict state.
 */
const SENSITIVE_BUSINESS_ENTITY_TYPES = new Set([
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
