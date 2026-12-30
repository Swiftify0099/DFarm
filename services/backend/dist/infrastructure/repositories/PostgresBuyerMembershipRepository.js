import crypto from 'node:crypto';
import { db } from '../database/PostgresPool.js';
import { tenantDbManager, TenantDatabaseUnavailableError } from '../database/TenantDatabaseManager.js';
import { normalizeCanonicalPhone } from '../../application/services/PersonalDeviceService.js';
import { BadRequestError, NotFoundError } from '../../shared/errors/app-error.js';
function toIsoOrNull(val) {
    if (!val)
        return null;
    if (val instanceof Date)
        return val.toISOString();
    const s = String(val).trim();
    return s || null;
}
function parseMetadata(raw) {
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        return raw;
    }
    if (typeof raw === 'string') {
        try {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                return parsed;
            }
        }
        catch {
            return {};
        }
    }
    return {};
}
function mapBuyerMembershipRow(row) {
    const statusUpper = String(row.membership_status || 'ACTIVE').trim().toUpperCase();
    const validStatus = statusUpper === 'PENDING_APPROVAL' ||
        statusUpper === 'SUSPENDED' ||
        statusUpper === 'REVOKED'
        ? statusUpper
        : 'ACTIVE';
    return {
        id: String(row.id),
        globalCustomerId: String(row.global_customer_id),
        organizationId: String(row.organization_id),
        displayName: String(row.display_name || 'Milk Buyer'),
        membershipStatus: validStatus,
        statusReason: row.status_reason ? String(row.status_reason) : null,
        createdBy: row.created_by ? String(row.created_by) : null,
        revokedAt: toIsoOrNull(row.revoked_at),
        revokedBy: row.revoked_by ? String(row.revoked_by) : null,
        auditMetadata: parseMetadata(row.audit_metadata),
        dairyName: row.org_name ? String(row.org_name) : null,
        dairyCode: row.org_code ? String(row.org_code) : null,
        dairyAddress: row.org_address ? String(row.org_address) : null,
        orgStatus: row.org_status ? String(row.org_status) : null,
        phoneNumber: row.normalized_mobile_number ? String(row.normalized_mobile_number) : null,
        phoneVerifiedAt: toIsoOrNull(row.phone_verified_at),
        createdAt: toIsoOrNull(row.created_at) || new Date().toISOString(),
        updatedAt: toIsoOrNull(row.updated_at) || new Date().toISOString(),
    };
}
export class PostgresBuyerMembershipRepository {
    getDb() {
        return tenantDbManager.getControlPlaneDb() || db;
    }
    /**
     * Idempotently assigns a MILK_BUYER membership for a normalized mobile number & dairy
     * using the canonical `global_customer_identities` table without:
     * - creating a tenant `customers` row or farmer code,
     * - modifying any existing Farmer `customer_dairy_memberships` row or Staff `users` row,
     * - marking `phone_verified_at` verified when creating a new unverified identity.
     */
    async createOrEnsureBuyerMembership(input) {
        const cleanName = String(input.displayName || '').trim();
        if (cleanName.length < 1 || cleanName.length > 150) {
            throw new BadRequestError('Buyer display name is required (1-150 characters).', 'INVALID_BUYER_NAME');
        }
        const cleanOrgId = String(input.organizationId || '').trim();
        if (!cleanOrgId) {
            throw new BadRequestError('Organization (dairy) ID is required.', 'ORGANIZATION_ID_REQUIRED');
        }
        const status = input.membershipStatus || 'ACTIVE';
        if (status === 'REVOKED') {
            throw new BadRequestError('Cannot create a buyer membership in REVOKED state.', 'INVALID_BUYER_STATUS');
        }
        const { e164, clean10 } = normalizeCanonicalPhone(input.phone);
        const controlDb = this.getDb();
        return controlDb.withTransaction(async (client) => {
            const orgRes = await client.query(`SELECT id, name, code, address_line1, status FROM organizations WHERE id = $1 LIMIT 1;`, [cleanOrgId]);
            if (orgRes.rows.length === 0) {
                throw new NotFoundError('Dairy organization not found.', 'ORGANIZATION_NOT_FOUND');
            }
            // 1. Resolve canonical global_customer_identities without duplicating or forging phone verification
            const existingIdentRes = await client.query(`SELECT id, normalized_mobile_number, phone_verified_at
         FROM global_customer_identities
         WHERE normalized_mobile_number = $1 OR normalized_mobile_number = $2
         ORDER BY (CASE WHEN normalized_mobile_number = $1 THEN 0 ELSE 1 END), created_at ASC
         LIMIT 1;`, [e164, clean10]);
            let globalCustomerId;
            let globalIdentityCreated = false;
            if (existingIdentRes.rows.length > 0) {
                globalCustomerId = String(existingIdentRes.rows[0].id);
            }
            else {
                const newIdentId = crypto.randomUUID();
                const insIdentRes = await client.query(`INSERT INTO global_customer_identities (id, normalized_mobile_number, phone_verified_at, created_at, updated_at)
           VALUES ($1, $2, NULL, NOW(), NOW())
           ON CONFLICT (normalized_mobile_number) DO NOTHING
           RETURNING id;`, [newIdentId, e164]);
                if (insIdentRes.rows.length > 0) {
                    globalCustomerId = String(insIdentRes.rows[0].id);
                    globalIdentityCreated = true;
                }
                else {
                    const raceRes = await client.query(`SELECT id FROM global_customer_identities WHERE normalized_mobile_number = $1 LIMIT 1;`, [e164]);
                    globalCustomerId = String(raceRes.rows[0].id);
                }
            }
            // 2. Check existing buyer membership for (organization_id, global_customer_id)
            const existingMemRes = await client.query(`SELECT bm.*, g.normalized_mobile_number, g.phone_verified_at,
                o.name AS org_name, o.code AS org_code, o.address_line1 AS org_address, o.status AS org_status
         FROM customer_buyer_memberships bm
         JOIN global_customer_identities g ON g.id = bm.global_customer_id
         LEFT JOIN organizations o ON o.id = bm.organization_id
         WHERE bm.organization_id = $1 AND bm.global_customer_id = $2
         LIMIT 1;`, [cleanOrgId, globalCustomerId]);
            if (existingMemRes.rows.length > 0) {
                const existingRow = existingMemRes.rows[0];
                await client.query(`INSERT INTO customer_buyer_membership_audit_events (
             id, buyer_membership_id, global_customer_id, organization_id,
             event_type, previous_status, new_status, actor_user_id, actor_role, reason, metadata
           ) VALUES ($1, $2, $3, $4, 'BUYER_MEMBERSHIP_DUPLICATE_IGNORED', $5, $5, $6, $7, $8, $9::jsonb);`, [
                    crypto.randomUUID(),
                    existingRow.id,
                    globalCustomerId,
                    cleanOrgId,
                    existingRow.membership_status,
                    input.createdBy || null,
                    input.actorRole || null,
                    'Duplicate buyer membership assignment ignored idempotently',
                    JSON.stringify(input.auditMetadata || {}),
                ]);
                return {
                    membership: mapBuyerMembershipRow(existingRow),
                    isDuplicate: true,
                    globalIdentityCreated,
                };
            }
            // 3. Insert new buyer membership strictly separate from Farmer customer_dairy_memberships
            const newMemId = crypto.randomUUID();
            await client.query(`INSERT INTO customer_buyer_memberships (
           id, global_customer_id, organization_id, display_name,
           membership_status, created_by, revoked_at, audit_metadata, created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, NULL, $7::jsonb, NOW(), NOW());`, [
                newMemId,
                globalCustomerId,
                cleanOrgId,
                cleanName,
                status,
                input.createdBy || null,
                JSON.stringify(input.auditMetadata || {}),
            ]);
            await client.query(`INSERT INTO customer_buyer_membership_audit_events (
           id, buyer_membership_id, global_customer_id, organization_id,
           event_type, previous_status, new_status, actor_user_id, actor_role, reason, metadata
         ) VALUES ($1, $2, $3, $4, $5, NULL, $6, $7, $8, $9, $10::jsonb);`, [
                crypto.randomUUID(),
                newMemId,
                globalCustomerId,
                cleanOrgId,
                input.auditEventType || 'BUYER_MEMBERSHIP_CREATED',
                status,
                input.createdBy || null,
                input.actorRole || null,
                'Milk Buyer membership created',
                JSON.stringify({
                    action: 'BUYER_CREATED',
                    displayName: cleanName,
                    ...(input.auditMetadata || {}),
                }),
            ]);
            const loadedRes = await client.query(`SELECT bm.*, g.normalized_mobile_number, g.phone_verified_at,
                o.name AS org_name, o.code AS org_code, o.address_line1 AS org_address, o.status AS org_status
         FROM customer_buyer_memberships bm
         JOIN global_customer_identities g ON g.id = bm.global_customer_id
         LEFT JOIN organizations o ON o.id = bm.organization_id
         WHERE bm.id = $1
         LIMIT 1;`, [newMemId]);
            return {
                membership: mapBuyerMembershipRow(loadedRes.rows[0]),
                isDuplicate: false,
                globalIdentityCreated,
            };
        });
    }
    async findById(buyerMembershipId) {
        const controlDb = this.getDb();
        try {
            const res = await controlDb.query(`SELECT bm.*, g.normalized_mobile_number, g.phone_verified_at,
                o.name AS org_name, o.code AS org_code, o.address_line1 AS org_address, o.status AS org_status
         FROM customer_buyer_memberships bm
         JOIN global_customer_identities g ON g.id = bm.global_customer_id
         LEFT JOIN organizations o ON o.id = bm.organization_id
         WHERE bm.id::text = $1
         LIMIT 1;`, [buyerMembershipId]);
            return res.rows.length > 0 ? mapBuyerMembershipRow(res.rows[0]) : null;
        }
        catch (err) {
            throw new TenantDatabaseUnavailableError('CONTROL_PLANE', 'CONTROL_PLANE_UNAVAILABLE', err?.message || 'Control-plane buyer membership lookup failed');
        }
    }
    async listByPhone(rawPhone) {
        const { e164, clean10 } = normalizeCanonicalPhone(rawPhone);
        const controlDb = this.getDb();
        try {
            const res = await controlDb.query(`SELECT bm.*, g.normalized_mobile_number, g.phone_verified_at,
                o.name AS org_name, o.code AS org_code, o.address_line1 AS org_address, o.status AS org_status
         FROM customer_buyer_memberships bm
         JOIN global_customer_identities g ON g.id = bm.global_customer_id
         LEFT JOIN organizations o ON o.id = bm.organization_id
         WHERE g.normalized_mobile_number = $1 OR g.normalized_mobile_number = $2
         ORDER BY
           CASE WHEN bm.membership_status = 'ACTIVE' THEN 1
                WHEN bm.membership_status = 'PENDING_APPROVAL' THEN 2
                ELSE 3 END,
           bm.created_at ASC;`, [e164, clean10]);
            return res.rows.map(mapBuyerMembershipRow);
        }
        catch (err) {
            throw new TenantDatabaseUnavailableError('CONTROL_PLANE', 'CONTROL_PLANE_UNAVAILABLE', err?.message || 'Control-plane buyer membership phone lookup failed');
        }
    }
    async listByOrganization(params) {
        const controlDb = this.getDb();
        try {
            const values = [params.organizationId];
            let where = 'WHERE bm.organization_id = $1';
            const cleanStatus = String(params.status || '').trim().toUpperCase();
            if (cleanStatus &&
                cleanStatus !== 'ALL' &&
                ['ACTIVE', 'PENDING_APPROVAL', 'SUSPENDED', 'REVOKED'].includes(cleanStatus)) {
                values.push(cleanStatus);
                where += ` AND bm.membership_status = $${values.length}`;
            }
            const limit = Math.max(1, Math.min(200, Number(params.limit) || 100));
            const offset = Math.max(0, Number(params.offset) || 0);
            values.push(limit, offset);
            const res = await controlDb.query(`SELECT bm.*, g.normalized_mobile_number, g.phone_verified_at,
                o.name AS org_name, o.code AS org_code, o.address_line1 AS org_address, o.status AS org_status
         FROM customer_buyer_memberships bm
         JOIN global_customer_identities g ON g.id = bm.global_customer_id
         LEFT JOIN organizations o ON o.id = bm.organization_id
         ${where}
         ORDER BY bm.created_at DESC
         LIMIT $${values.length - 1} OFFSET $${values.length};`, values);
            let mapped = res.rows.map(mapBuyerMembershipRow);
            const q = String(params.search || '').trim().toLowerCase();
            if (q) {
                const digits = q.replace(/\D/g, '');
                mapped = mapped.filter((row) => {
                    const nameMatch = row.displayName.toLowerCase().includes(q);
                    const phoneDigits = String(row.phoneNumber || '').replace(/\D/g, '');
                    const phoneMatch = digits.length > 0 && phoneDigits.includes(digits);
                    return nameMatch || phoneMatch;
                });
            }
            return mapped;
        }
        catch (err) {
            throw new TenantDatabaseUnavailableError('CONTROL_PLANE', 'CONTROL_PLANE_UNAVAILABLE', err?.message || 'Control-plane buyer directory lookup failed');
        }
    }
    async listAuditEvents(buyerMembershipId, organizationId) {
        const controlDb = this.getDb();
        try {
            const res = await controlDb.query(`SELECT id, buyer_membership_id, global_customer_id, organization_id,
                event_type, previous_status, new_status, actor_user_id, actor_role,
                reason, metadata, created_at
         FROM customer_buyer_membership_audit_events
         WHERE buyer_membership_id = $1 AND organization_id = $2
         ORDER BY created_at DESC
         LIMIT 50;`, [buyerMembershipId, organizationId]);
            return res.rows.map((r) => ({
                id: String(r.id),
                buyerMembershipId: String(r.buyer_membership_id),
                globalCustomerId: String(r.global_customer_id),
                organizationId: String(r.organization_id),
                eventType: String(r.event_type),
                previousStatus: r.previous_status ? String(r.previous_status) : null,
                newStatus: r.new_status ? String(r.new_status) : null,
                actorUserId: r.actor_user_id ? String(r.actor_user_id) : null,
                actorRole: r.actor_role ? String(r.actor_role) : null,
                reason: r.reason ? String(r.reason) : null,
                metadata: parseMetadata(r.metadata),
                createdAt: toIsoOrNull(r.created_at) || new Date().toISOString(),
            }));
        }
        catch {
            return [];
        }
    }
    async updateStatus(params) {
        const controlDb = this.getDb();
        return controlDb.withTransaction(async (client) => {
            const curRes = await client.query(`SELECT * FROM customer_buyer_memberships
         WHERE id = $1 AND organization_id = $2
         LIMIT 1;`, [params.buyerMembershipId, params.organizationId]);
            if (curRes.rows.length === 0) {
                throw new NotFoundError('Buyer membership not found.', 'BUYER_MEMBERSHIP_NOT_FOUND');
            }
            const prev = curRes.rows[0];
            const isRevoked = params.status === 'REVOKED';
            await client.query(`UPDATE customer_buyer_memberships
         SET membership_status = $1,
             status_reason = $2,
             revoked_at = $3::timestamptz,
             revoked_by = $4,
             updated_at = NOW()
         WHERE id = $5 AND organization_id = $6;`, [
                params.status,
                params.reason || null,
                isRevoked ? new Date().toISOString() : null,
                isRevoked ? (params.actorUserId || null) : null,
                params.buyerMembershipId,
                params.organizationId,
            ]);
            const resolvedEventType = params.eventType ||
                (isRevoked
                    ? 'BUYER_MEMBERSHIP_REVOKED'
                    : params.status === 'SUSPENDED'
                        ? 'BUYER_SUSPENDED'
                        : params.status === 'ACTIVE' && String(prev.membership_status).toUpperCase() === 'SUSPENDED'
                            ? 'BUYER_REACTIVATED'
                            : 'BUYER_MEMBERSHIP_STATUS_CHANGED');
            await client.query(`INSERT INTO customer_buyer_membership_audit_events (
           id, buyer_membership_id, global_customer_id, organization_id,
           event_type, previous_status, new_status, actor_user_id, actor_role, reason, metadata
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, '{}'::jsonb);`, [
                crypto.randomUUID(),
                params.buyerMembershipId,
                prev.global_customer_id,
                params.organizationId,
                resolvedEventType,
                prev.membership_status,
                params.status,
                params.actorUserId || null,
                params.actorRole || null,
                params.reason || null,
            ]);
            const refreshed = await client.query(`SELECT bm.*, g.normalized_mobile_number, g.phone_verified_at,
                o.name AS org_name, o.code AS org_code, o.address_line1 AS org_address, o.status AS org_status
         FROM customer_buyer_memberships bm
         JOIN global_customer_identities g ON g.id = bm.global_customer_id
         LEFT JOIN organizations o ON o.id = bm.organization_id
         WHERE bm.id = $1
         LIMIT 1;`, [params.buyerMembershipId]);
            return mapBuyerMembershipRow(refreshed.rows[0]);
        });
    }
}
export const buyerMembershipRepository = new PostgresBuyerMembershipRepository();
//# sourceMappingURL=PostgresBuyerMembershipRepository.js.map