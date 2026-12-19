/**
 * D4.1 — Explicit 5-Tier Offline Data Policy for DFarm
 *
 * Classifications:
 * 1. SAFE_ENCRYPTED_STORAGE     — Encrypted at rest required for non-draft business caches (e.g. RATE_CHART); non-PII operational notes permitted.
 * 2. LIMITED_MINIMIZED_CACHE    — Read-only minimized representation with short TTL; full PII/bank/Aadhaar fields stripped & blocked.
 * 3. PROVISIONAL_OFFLINE_WRITE  — Encrypted outbox writes explicitly tagged PROVISIONAL_OFFLINE until server validates & accepts; never blind LWW.
 * 4. ONLINE_ONLY                — Financial settlements, payouts, bulk plant dispatches & external payment confirmations MUST happen online.
 * 5. PROHIBITED_LOCAL_PERSISTENCE — Biometric templates and auth secrets NEVER persisted locally (even encrypted).
 */

export type OfflineEntityPolicyTier =
  | 'SAFE_ENCRYPTED_STORAGE'
  | 'LIMITED_MINIMIZED_CACHE'
  | 'PROVISIONAL_OFFLINE_WRITE'
  | 'ONLINE_ONLY'
  | 'PROHIBITED_LOCAL_PERSISTENCE';

export type OfflineConflictRule =
  | 'CLIENT_PREFERENCE_LAST_WRITE'
  | 'SERVER_AUTHORITATIVE_SNAPSHOT'
  | 'MANUAL_REVIEW_REQUIRED'
  | 'NOT_APPLICABLE';

export interface OfflineEntityPolicyRule {
  entityType: string;
  tier: OfflineEntityPolicyTier;
  requiresEncryptionAtRest: boolean;
  allowLocalReadCache: boolean;
  allowOfflineWrite: boolean;
  requiresServerValidation: boolean;
  requiresManualApprovalOnConflictOrReview: boolean;
  conflictResolutionRule: OfflineConflictRule;
  maxRetentionHours: number;
  allowedMinimizedFields?: readonly string[];
  prohibitedReason?: string;
}

const CUSTOMER_MINIMIZED_FIELDS = [
  'customerId',
  'farmerCode',
  'maskedDisplayName',
  'centerId',
  'status',
  'cachedAtIso',
] as const;

const STAFF_MINIMIZED_FIELDS = [
  'actorId',
  'role',
  'centerId',
  'centerIds',
  'cachedAtIso',
] as const;

export const OFFLINE_ENTITY_POLICY_MATRIX: Readonly<Record<string, OfflineEntityPolicyRule>> = {
  // Tier 1: Safe for encrypted offline storage
  RATE_CHART: {
    entityType: 'RATE_CHART',
    tier: 'SAFE_ENCRYPTED_STORAGE',
    requiresEncryptionAtRest: true,
    allowLocalReadCache: true,
    allowOfflineWrite: false,
    requiresServerValidation: true,
    requiresManualApprovalOnConflictOrReview: false,
    conflictResolutionRule: 'SERVER_AUTHORITATIVE_SNAPSHOT',
    maxRetentionHours: 24 * 7,
  },
  OFFLINE_DIAGNOSTIC_PING: {
    entityType: 'OFFLINE_DIAGNOSTIC_PING',
    tier: 'SAFE_ENCRYPTED_STORAGE',
    requiresEncryptionAtRest: false,
    allowLocalReadCache: true,
    allowOfflineWrite: true,
    requiresServerValidation: false,
    requiresManualApprovalOnConflictOrReview: false,
    conflictResolutionRule: 'CLIENT_PREFERENCE_LAST_WRITE',
    maxRetentionHours: 24 * 7,
  },
  SYNC_CHECKPOINT: {
    entityType: 'SYNC_CHECKPOINT',
    tier: 'SAFE_ENCRYPTED_STORAGE',
    requiresEncryptionAtRest: false,
    allowLocalReadCache: true,
    allowOfflineWrite: true,
    requiresServerValidation: false,
    requiresManualApprovalOnConflictOrReview: false,
    conflictResolutionRule: 'CLIENT_PREFERENCE_LAST_WRITE',
    maxRetentionHours: 24 * 7,
  },
  PROFILE_PREFERENCE_DRAFT: {
    entityType: 'PROFILE_PREFERENCE_DRAFT',
    tier: 'SAFE_ENCRYPTED_STORAGE',
    requiresEncryptionAtRest: false,
    allowLocalReadCache: true,
    allowOfflineWrite: true,
    requiresServerValidation: false,
    requiresManualApprovalOnConflictOrReview: false,
    conflictResolutionRule: 'CLIENT_PREFERENCE_LAST_WRITE',
    maxRetentionHours: 24 * 30,
  },
  STAFF_SHIFT_CHECKLIST_DRAFT: {
    entityType: 'STAFF_SHIFT_CHECKLIST_DRAFT',
    tier: 'SAFE_ENCRYPTED_STORAGE',
    requiresEncryptionAtRest: false,
    allowLocalReadCache: true,
    allowOfflineWrite: true,
    requiresServerValidation: true,
    requiresManualApprovalOnConflictOrReview: false,
    conflictResolutionRule: 'CLIENT_PREFERENCE_LAST_WRITE',
    maxRetentionHours: 24 * 7,
  },
  CLIENT_NOTE: {
    entityType: 'CLIENT_NOTE',
    tier: 'SAFE_ENCRYPTED_STORAGE',
    requiresEncryptionAtRest: false,
    allowLocalReadCache: true,
    allowOfflineWrite: true,
    requiresServerValidation: false,
    requiresManualApprovalOnConflictOrReview: false,
    conflictResolutionRule: 'CLIENT_PREFERENCE_LAST_WRITE',
    maxRetentionHours: 24 * 7,
  },
  FARMER_DRAFT_NOTE: {
    entityType: 'FARMER_DRAFT_NOTE',
    tier: 'SAFE_ENCRYPTED_STORAGE',
    requiresEncryptionAtRest: false,
    allowLocalReadCache: true,
    allowOfflineWrite: true,
    requiresServerValidation: false,
    requiresManualApprovalOnConflictOrReview: false,
    conflictResolutionRule: 'CLIENT_PREFERENCE_LAST_WRITE',
    maxRetentionHours: 24 * 7,
  },

  // Tier 2: Limited/minimized cached read-only representation
  CUSTOMER_PROFILE: {
    entityType: 'CUSTOMER_PROFILE',
    tier: 'LIMITED_MINIMIZED_CACHE',
    requiresEncryptionAtRest: true,
    allowLocalReadCache: true,
    allowOfflineWrite: false,
    requiresServerValidation: true,
    requiresManualApprovalOnConflictOrReview: false,
    conflictResolutionRule: 'SERVER_AUTHORITATIVE_SNAPSHOT',
    maxRetentionHours: 24,
    allowedMinimizedFields: CUSTOMER_MINIMIZED_FIELDS,
  },
  STAFF_PROFILE: {
    entityType: 'STAFF_PROFILE',
    tier: 'LIMITED_MINIMIZED_CACHE',
    requiresEncryptionAtRest: true,
    allowLocalReadCache: true,
    allowOfflineWrite: false,
    requiresServerValidation: true,
    requiresManualApprovalOnConflictOrReview: false,
    conflictResolutionRule: 'SERVER_AUTHORITATIVE_SNAPSHOT',
    maxRetentionHours: 24,
    allowedMinimizedFields: STAFF_MINIMIZED_FIELDS,
  },
  FARMER_LEDGER: {
    entityType: 'FARMER_LEDGER',
    tier: 'LIMITED_MINIMIZED_CACHE',
    requiresEncryptionAtRest: true,
    allowLocalReadCache: true,
    allowOfflineWrite: false,
    requiresServerValidation: true,
    requiresManualApprovalOnConflictOrReview: true,
    conflictResolutionRule: 'SERVER_AUTHORITATIVE_SNAPSHOT',
    maxRetentionHours: 12,
    allowedMinimizedFields: ['customerId', 'asOfBalance', 'snapshotTimestampIso', 'isCachedSnapshot'],
  },
  BONUS: {
    entityType: 'BONUS',
    tier: 'LIMITED_MINIMIZED_CACHE',
    requiresEncryptionAtRest: true,
    allowLocalReadCache: true,
    allowOfflineWrite: false,
    requiresServerValidation: true,
    requiresManualApprovalOnConflictOrReview: true,
    conflictResolutionRule: 'SERVER_AUTHORITATIVE_SNAPSHOT',
    maxRetentionHours: 24,
    allowedMinimizedFields: ['customerId', 'schemeYear', 'snapshotAmount', 'snapshotTimestampIso'],
  },
  STOCK: {
    entityType: 'STOCK',
    tier: 'LIMITED_MINIMIZED_CACHE',
    requiresEncryptionAtRest: true,
    allowLocalReadCache: true,
    allowOfflineWrite: false,
    requiresServerValidation: true,
    requiresManualApprovalOnConflictOrReview: true,
    conflictResolutionRule: 'SERVER_AUTHORITATIVE_SNAPSHOT',
    maxRetentionHours: 6,
    allowedMinimizedFields: ['centerId', 'productId', 'productCode', 'availableUnits', 'unit', 'snapshotTimestampIso'],
  },
  INVENTORY: {
    entityType: 'INVENTORY',
    tier: 'LIMITED_MINIMIZED_CACHE',
    requiresEncryptionAtRest: true,
    allowLocalReadCache: true,
    allowOfflineWrite: false,
    requiresServerValidation: true,
    requiresManualApprovalOnConflictOrReview: true,
    conflictResolutionRule: 'SERVER_AUTHORITATIVE_SNAPSHOT',
    maxRetentionHours: 6,
    allowedMinimizedFields: ['centerId', 'tankCode', 'measurementUnit', 'availableQuantity', 'snapshotTimestampIso'],
  },

  // Tier 3: Provisional offline writes
  MILK_COLLECTION: {
    entityType: 'MILK_COLLECTION',
    tier: 'PROVISIONAL_OFFLINE_WRITE',
    requiresEncryptionAtRest: true,
    allowLocalReadCache: true,
    allowOfflineWrite: true,
    requiresServerValidation: true,
    requiresManualApprovalOnConflictOrReview: true,
    conflictResolutionRule: 'MANUAL_REVIEW_REQUIRED',
    maxRetentionHours: 24 * 14,
  },
  RETAIL_SALE: {
    entityType: 'RETAIL_SALE',
    tier: 'PROVISIONAL_OFFLINE_WRITE',
    requiresEncryptionAtRest: true,
    allowLocalReadCache: true,
    allowOfflineWrite: true,
    requiresServerValidation: true,
    requiresManualApprovalOnConflictOrReview: true,
    conflictResolutionRule: 'MANUAL_REVIEW_REQUIRED',
    maxRetentionHours: 24 * 14,
  },
  ADVANCE: {
    entityType: 'ADVANCE',
    tier: 'PROVISIONAL_OFFLINE_WRITE',
    requiresEncryptionAtRest: true,
    allowLocalReadCache: true,
    allowOfflineWrite: true,
    requiresServerValidation: true,
    requiresManualApprovalOnConflictOrReview: true,
    conflictResolutionRule: 'MANUAL_REVIEW_REQUIRED',
    maxRetentionHours: 24 * 7,
  },

  // Tier 4: Online-only financial & bulk settlement entities
  BILL_PAYMENT: {
    entityType: 'BILL_PAYMENT',
    tier: 'ONLINE_ONLY',
    requiresEncryptionAtRest: true,
    allowLocalReadCache: false,
    allowOfflineWrite: false,
    requiresServerValidation: true,
    requiresManualApprovalOnConflictOrReview: true,
    conflictResolutionRule: 'NOT_APPLICABLE',
    maxRetentionHours: 0,
    prohibitedReason: 'Bill settlement & external bank/UPI confirmations require live online server and provider verification.',
  },
  PAYMENT: {
    entityType: 'PAYMENT',
    tier: 'ONLINE_ONLY',
    requiresEncryptionAtRest: true,
    allowLocalReadCache: false,
    allowOfflineWrite: false,
    requiresServerValidation: true,
    requiresManualApprovalOnConflictOrReview: true,
    conflictResolutionRule: 'NOT_APPLICABLE',
    maxRetentionHours: 0,
    prohibitedReason: 'Payment disbursement and UPI/bank settlement confirmations are online-only operations.',
  },
  BULK_DISPATCH: {
    entityType: 'BULK_DISPATCH',
    tier: 'ONLINE_ONLY',
    requiresEncryptionAtRest: true,
    allowLocalReadCache: false,
    allowOfflineWrite: false,
    requiresServerValidation: true,
    requiresManualApprovalOnConflictOrReview: true,
    conflictResolutionRule: 'NOT_APPLICABLE',
    maxRetentionHours: 0,
    prohibitedReason: 'Tanker dispatch acceptance & plant reconciliation are online-only operations.',
  },

  // Tier 5: Strictly prohibited from local persistence (even if encrypted)
  BIOMETRIC_DATA: {
    entityType: 'BIOMETRIC_DATA',
    tier: 'PROHIBITED_LOCAL_PERSISTENCE',
    requiresEncryptionAtRest: true,
    allowLocalReadCache: false,
    allowOfflineWrite: false,
    requiresServerValidation: true,
    requiresManualApprovalOnConflictOrReview: true,
    conflictResolutionRule: 'NOT_APPLICABLE',
    maxRetentionHours: 0,
    prohibitedReason: 'Raw biometric face templates and embeddings MUST NEVER be persisted in offline SQLite/IndexedDB stores.',
  },
};

export function getOfflineEntityPolicy(entityType: string): OfflineEntityPolicyRule | null {
  const norm = String(entityType || '').trim().toUpperCase();
  return OFFLINE_ENTITY_POLICY_MATRIX[norm] ?? null;
}

export interface EffectiveOfflineEntityDecision {
  entityType: string;
  tier: OfflineEntityPolicyTier | 'UNLISTED';
  canReadCache: boolean;
  canWriteProvisional: boolean;
  reason: string;
}

/**
 * Single unambiguous effective policy resolver combining storage encryption state,
 * strict non-sensitive allowlist lock, and the 5-tier offline entity policy matrix.
 */
export function resolveEffectiveOfflineEntityPolicy(
  entityType: string,
  storage: {
    isEncryptedAtRest: boolean;
    strictNonSensitiveAllowlistEnforced?: boolean;
  }
): EffectiveOfflineEntityDecision {
  const norm = String(entityType || '').trim().toUpperCase();
  const rule = getOfflineEntityPolicy(norm);
  if (!rule) {
    return {
      entityType: norm,
      tier: 'UNLISTED',
      canReadCache: false,
      canWriteProvisional: false,
      reason: `Entity "${norm}" has no approved offline policy.`,
    };
  }
  if (rule.tier === 'PROHIBITED_LOCAL_PERSISTENCE') {
    return {
      entityType: norm,
      tier: rule.tier,
      canReadCache: false,
      canWriteProvisional: false,
      reason: rule.prohibitedReason || `${norm} is prohibited locally.`,
    };
  }
  if (rule.tier === 'ONLINE_ONLY') {
    return {
      entityType: norm,
      tier: rule.tier,
      canReadCache: false,
      canWriteProvisional: false,
      reason: rule.prohibitedReason || `${norm} is strictly online-only.`,
    };
  }
  const strictLock = storage.strictNonSensitiveAllowlistEnforced ?? !storage.isEncryptedAtRest;
  const requiresEncryption = rule.requiresEncryptionAtRest || rule.tier !== 'SAFE_ENCRYPTED_STORAGE';
  if (requiresEncryption && (!storage.isEncryptedAtRest || strictLock)) {
    return {
      entityType: norm,
      tier: rule.tier,
      canReadCache: false,
      canWriteProvisional: false,
      reason: !storage.isEncryptedAtRest
        ? `Requires verified encrypted-at-rest storage (SQLCipher or AES-GCM).`
        : `Blocked while strict non-sensitive allowlist lock is enabled.`,
    };
  }
  return {
    entityType: norm,
    tier: rule.tier,
    canReadCache: rule.allowLocalReadCache,
    canWriteProvisional: rule.allowOfflineWrite,
    reason:
      rule.tier === 'PROVISIONAL_OFFLINE_WRITE'
        ? 'Permitted as encrypted, scoped, idempotent PROVISIONAL_OFFLINE record pending server validation.'
        : 'Permitted under encrypted-at-rest storage policy.',
  };
}

export function assertOfflineEntityPolicy(params: {
  entityType: string;
  operation: 'READ_CACHE' | 'WRITE_PROVISIONAL';
  isEncryptedAtRest: boolean;
  payload?: Record<string, unknown>;
}): OfflineEntityPolicyRule {
  const norm = String(params.entityType || '').trim().toUpperCase();
  const rule = getOfflineEntityPolicy(norm);
  if (!rule) {
    throw new Error(`SECURITY_POLICY_UNLISTED_ENTITY: Entity type "${norm}" has no approved offline storage policy.`);
  }

  if (rule.tier === 'PROHIBITED_LOCAL_PERSISTENCE') {
    throw new Error(
      `SECURITY_BIOMETRIC_LOCAL_PERSISTENCE_PROHIBITED: ${rule.prohibitedReason || `${norm} is prohibited locally`}`
    );
  }

  if (rule.tier === 'ONLINE_ONLY') {
    throw new Error(
      `OFFLINE_ONLINE_ONLY_ENTITY_BLOCKED: ${rule.prohibitedReason || `${norm} is online-only and cannot execute offline`}`
    );
  }

  if (rule.requiresEncryptionAtRest && !params.isEncryptedAtRest) {
    throw new Error(
      `SECURITY_ENCRYPTION_REQUIRED: Entity type "${norm}" (${rule.tier}) requires verified encrypted-at-rest storage (SQLCipher or AES-GCM).`
    );
  }

  if (params.operation === 'READ_CACHE' && !rule.allowLocalReadCache) {
    throw new Error(`OFFLINE_CACHE_DISALLOWED: Read caching is disallowed for ${norm}.`);
  }

  if (params.operation === 'WRITE_PROVISIONAL' && !rule.allowOfflineWrite) {
    throw new Error(`OFFLINE_WRITE_DISALLOWED: Offline mutation is not permitted for ${norm} (${rule.tier}).`);
  }

  // Enforce minimization keys for Tier 2
  if (rule.tier === 'LIMITED_MINIMIZED_CACHE' && rule.allowedMinimizedFields && params.payload) {
    const allowedSet = new Set(rule.allowedMinimizedFields);
    for (const k of Object.keys(params.payload)) {
      if (!allowedSet.has(k)) {
        throw new Error(
          `SECURITY_MINIMIZATION_VIOLATION: Field "${k}" exceeds minimized cache allowlist for ${norm}.`
        );
      }
    }
  }

  // Reject unverified external payment claims on provisional offline writes
  if (rule.tier === 'PROVISIONAL_OFFLINE_WRITE' && params.payload) {
    if (params.payload.externallyConfirmed === true || params.payload.bankVerified === true) {
      throw new Error(
        `OFFLINE_EXTERNAL_PAYMENT_CONFIRMATION_PROHIBITED: Provisional offline records for ${norm} cannot assert external bank/UPI confirmation.`
      );
    }
    const mode = String(params.payload.paymentMode || '').trim().toUpperCase();
    if (norm === 'RETAIL_SALE' && (mode === 'UPI' || mode === 'ONLINE' || mode === 'BANK_TRANSFER')) {
      throw new Error(
        `OFFLINE_EXTERNAL_PAYMENT_CONFIRMATION_PROHIBITED: Mode "${mode}" requires live online payment confirmation.`
      );
    }
    if (norm === 'MILK_COLLECTION') {
      const unit = String(params.payload.measurementUnit ?? params.payload.unit ?? '').trim().toUpperCase();
      if (unit !== 'KG' && unit !== 'LITERS') {
        throw new Error(`OFFLINE_INVALID_COLLECTION_UNIT: Offline collection requires explicit unit KG or LITERS (got "${unit}").`);
      }
    }
  }

  return rule;
}

export function buildMinimizedCustomerSnapshot(customer: {
  id: string;
  farmerCode: string;
  fullName: string;
  centerId: string;
  status: string;
}): {
  customerId: string;
  farmerCode: string;
  maskedDisplayName: string;
  centerId: string;
  status: string;
  cachedAtIso: string;
} {
  const parts = String(customer.fullName || 'Member').trim().split(/\s+/);
  const first = parts[0] || 'Member';
  const lastInitial = parts.length > 1 ? ` ${parts[parts.length - 1]![0]}.` : '';
  return {
    customerId: customer.id,
    farmerCode: customer.farmerCode,
    maskedDisplayName: `${first}${lastInitial}`,
    centerId: customer.centerId,
    status: customer.status,
    cachedAtIso: new Date().toISOString(),
  };
}
