/**
 * Ensures an idempotency key fits within the schema's VARCHAR(128) bound
 * while preserving exact keys <= 128 chars and hashing longer composite keys
 * deterministically so retries stay idempotent without overflowing PostgreSQL.
 */
export declare function buildBoundedIdempotencyKey(rawKey: string, hashPrefix?: string): string;
export declare function buildLedgerCollectionIdempotencyKey(organizationId: string, collectionIdempotencyKey: string): string;
//# sourceMappingURL=idempotency.d.ts.map