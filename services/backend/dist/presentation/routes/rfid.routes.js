import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { PostgresCustomerRepository } from '../../infrastructure/index.js';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission, requirePermission } from '../middleware/authorize.js';
import { DairyDebitCardCreateSchema, normalizeRfidUid } from '@dfarm/shared-validation';
const router = Router();
const customerRepo = new PostgresCustomerRepository();
async function getStrictRfidTenantDb(organizationId, res) {
    if (tenantDbManager.isPlatformFederationDairy(organizationId)) {
        res.status(403).json({
            success: false,
            error: 'Operational RFID registry requires a concrete dairy organization context.',
        });
        return null;
    }
    return tenantDbManager.getStrictTenantDb(organizationId);
}
const rfidLookupLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    message: { success: false, error: 'Too many RFID lookup requests. Please wait a minute.' },
});
function resolveScopedOrg(req, explicitOrg) {
    const tokenOrg = req.user?.organizationId;
    if (explicitOrg && tokenOrg && explicitOrg !== tokenOrg && req.user?.role !== 'SUPER_ADMIN') {
        return { forbidden: true };
    }
    const organizationId = req.user?.role === 'SUPER_ADMIN' ? (explicitOrg || tokenOrg) : tokenOrg;
    return { organizationId };
}
function tryNormalizeRfid(raw) {
    try {
        return normalizeRfidUid(raw);
    }
    catch {
        return null;
    }
}
function resolveActorCenterRestriction(req) {
    const role = String(req.user?.role || '').trim().toUpperCase();
    const explicitIds = Array.isArray(req.user?.centerIds)
        ? req.user.centerIds.map((c) => String(c || '').trim()).filter(Boolean)
        : [];
    const tokenCenter = typeof req.user?.centerId === 'string' ? req.user.centerId.trim() : '';
    const merged = Array.from(new Set([...(tokenCenter ? [tokenCenter] : []), ...explicitIds]));
    if (role === 'SUPER_ADMIN' || role === 'PRIMARY_DAIRY_ADMIN' || role === 'DAIRY_OWNER') {
        return { isCenterRestricted: false, allowedCenterIds: [] };
    }
    if (role === 'DAIRY_ADMIN' && merged.length === 0) {
        return { isCenterRestricted: false, allowedCenterIds: [] };
    }
    return {
        isCenterRestricted: merged.length > 0,
        allowedCenterIds: merged,
    };
}
async function resolveValidTenantActorId(client, organizationId, candidateId) {
    if (candidateId) {
        const res = await client.query(`SELECT id FROM users WHERE id = $1 AND organization_id = $2 LIMIT 1;`, [candidateId, organizationId]);
        if (res.rows.length > 0)
            return res.rows[0].id;
    }
    const fallback = await client.query(`SELECT id FROM users WHERE organization_id = $1 AND status = 'ACTIVE'
     ORDER BY CASE WHEN role IN ('DAIRY_ADMIN', 'PRIMARY_DAIRY_ADMIN', 'CENTER_MANAGER', 'COLLECTION_OPERATOR') THEN 0 ELSE 1 END, created_at ASC
     LIMIT 1;`, [organizationId]);
    return fallback.rows[0]?.id || null;
}
// 1. List all RFID Cards for the authorized dairy tenant
router.get('/', authenticate, authorizePermission('customers:read', 'rfid:manage', 'rfid:manage_dairy_debit_cards', 'customers:identify_rfid'), async (req, res, next) => {
    try {
        const requestedOrgId = req.query['organizationId'] ||
            req.headers['x-dairy-tenant-id'] ||
            req.headers['x-dairy-id'];
        const { organizationId, forbidden } = resolveScopedOrg(req, requestedOrgId);
        if (forbidden) {
            res.status(403).json({
                success: false,
                error: 'Cross-dairy query blocked: Cannot access RFID cards of another dairy.',
            });
            return;
        }
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'Dairy context (organizationId) is required' });
            return;
        }
        const client = await getStrictRfidTenantDb(organizationId, res);
        if (!client)
            return;
        const purposeFilter = req.query['cardPurpose'] || '';
        const params = [organizationId];
        let whereExtra = '';
        if (purposeFilter === 'FARMER_MILK_INTAKE' || purposeFilter === 'DAIRY_MILK_DEBIT') {
            params.push(purposeFilter);
            whereExtra = ` AND COALESCE(rc.card_purpose, 'FARMER_MILK_INTAKE') = $${params.length}`;
        }
        const query = `
        SELECT 
          rc.id,
          rc.card_uid,
          rc.card_type,
          COALESCE(rc.card_purpose, 'FARMER_MILK_INTAKE') AS card_purpose,
          rc.assigned_center_id,
          rc.issued_label,
          rc.holder_name,
          rc.linked_customer_id,
          rc.max_daily_liters,
          rc.issued_by,
          rc.issued_at,
          rc.revoked_at,
          rc.revocation_reason,
          rc.status,
          rc.created_at,
          rc.updated_at,
          rca.customer_id,
          c.farmer_code,
          c.full_name,
          c.primary_center_id AS customer_center_id,
          lc.farmer_code AS linked_customer_code,
          lc.full_name AS linked_customer_name
        FROM rfid_cards rc
        LEFT JOIN rfid_card_assignments rca ON rca.rfid_card_id = rc.id AND rca.is_active = TRUE
        LEFT JOIN customers c ON c.id = rca.customer_id
        LEFT JOIN customers lc ON lc.id = rc.linked_customer_id
        WHERE rc.organization_id = $1 ${whereExtra}
        ORDER BY rc.created_at DESC;
      `;
        const result = await client.query(query, params);
        const cards = result.rows.map((row) => ({
            id: row.id,
            cardUid: row.card_uid,
            dairyId: organizationId,
            organizationId,
            cardPurpose: row.card_purpose,
            assignedCenterId: row.assigned_center_id || row.customer_center_id || null,
            customerId: row.customer_id || undefined,
            customerCode: row.farmer_code || undefined,
            customerName: row.full_name || undefined,
            issuedLabel: row.issued_label || null,
            holderName: row.holder_name || null,
            linkedCustomerId: row.linked_customer_id || null,
            linkedCustomerCode: row.linked_customer_code || null,
            linkedCustomerName: row.linked_customer_name || null,
            maxDailyLiters: row.max_daily_liters !== null && row.max_daily_liters !== undefined ? Number(row.max_daily_liters) : null,
            status: row.status,
            issuedAt: (row.issued_at || row.created_at) ? new Date(row.issued_at || row.created_at).toISOString() : new Date().toISOString(),
            issuedBy: row.issued_by || null,
            revokedAt: row.revoked_at ? new Date(row.revoked_at).toISOString() : null,
            revocationReason: row.revocation_reason || null,
            lastScannedAt: row.updated_at ? new Date(row.updated_at).toISOString() : undefined,
            lastScannedDevice: null,
            notes: row.card_type || 'MIFARE_CLASSIC_1K',
        }));
        res.json({ success: true, count: cards.length, data: cards });
    }
    catch (err) {
        next(err);
    }
});
// 1b. List Special Dairy Milk Debit RFID Cards (for Collection Kiosk Offline Cache & Dairy Admin)
router.get('/dairy-debit', authenticate, requirePermission('customers:identify_rfid', 'rfid:manage_dairy_debit_cards', 'rfid:manage', 'sales:milk_debit', 'collections:intake', 'collections:record_dairy_sale'), async (req, res, next) => {
    try {
        const requestedOrgId = req.query['organizationId'] ||
            req.headers['x-dairy-tenant-id'] ||
            req.headers['x-dairy-id'];
        const { organizationId, forbidden } = resolveScopedOrg(req, requestedOrgId);
        if (forbidden) {
            res.status(403).json({ success: false, error: 'Cross-dairy query blocked.' });
            return;
        }
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'organizationId is required.' });
            return;
        }
        const client = await getStrictRfidTenantDb(organizationId, res);
        if (!client)
            return;
        const activeOnly = req.query['activeOnly'] === 'true';
        const centerId = req.query['centerId'] || req.user?.centerId;
        const params = [organizationId];
        let whereExtra = '';
        if (activeOnly) {
            whereExtra += ` AND rc.status = 'ACTIVE'`;
        }
        if (centerId && activeOnly) {
            params.push(centerId);
            whereExtra += ` AND (rc.assigned_center_id IS NULL OR rc.assigned_center_id = $${params.length})`;
        }
        const result = await client.query(`SELECT rc.id, rc.card_uid, rc.card_type, rc.card_purpose, rc.status,
                rc.assigned_center_id, dc.name AS assigned_center_name,
                rc.issued_label, rc.holder_name, rc.linked_customer_id,
                lc.farmer_code AS linked_customer_code, lc.full_name AS linked_customer_name,
                rc.max_daily_liters, rc.issued_at, rc.created_at, rc.revoked_at, rc.revocation_reason
         FROM rfid_cards rc
         LEFT JOIN dairy_centers dc ON dc.id = rc.assigned_center_id
         LEFT JOIN customers lc ON lc.id = rc.linked_customer_id
         WHERE rc.organization_id = $1
           AND rc.card_purpose = 'DAIRY_MILK_DEBIT'
           ${whereExtra}
         ORDER BY rc.created_at DESC;`, params);
        res.json({
            success: true,
            count: result.rows.length,
            data: result.rows.map((r) => ({
                id: r.id,
                organizationId,
                cardUid: r.card_uid,
                cardType: r.card_type,
                cardPurpose: 'DAIRY_MILK_DEBIT',
                status: r.status,
                assignedCenterId: r.assigned_center_id || null,
                assignedCenterName: r.assigned_center_name || null,
                issuedLabel: r.issued_label || 'Dairy Debit Card',
                holderName: r.holder_name || null,
                linkedCustomerId: r.linked_customer_id || null,
                linkedCustomerCode: r.linked_customer_code || null,
                linkedCustomerName: r.linked_customer_name || null,
                maxDailyLiters: r.max_daily_liters !== null && r.max_daily_liters !== undefined ? Number(r.max_daily_liters) : null,
                issuedAt: (r.issued_at || r.created_at)?.toISOString?.() || r.issued_at || r.created_at,
                revokedAt: r.revoked_at?.toISOString?.() || null,
                revocationReason: r.revocation_reason || null,
            })),
        });
    }
    catch (err) {
        next(err);
    }
});
// 1c. Issue / Register Special Dairy Milk Debit RFID Card
router.post('/dairy-debit', authenticate, requirePermission('rfid:manage_dairy_debit_cards', 'rfid:manage'), async (req, res, next) => {
    try {
        const parsed = DairyDebitCardCreateSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({
                success: false,
                code: 'VALIDATION_ERROR',
                error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
            });
            return;
        }
        const payload = parsed.data;
        const requestedOrg = req.body.organizationId || req.body.dairyId;
        const { organizationId, forbidden } = resolveScopedOrg(req, requestedOrg);
        if (forbidden) {
            res.status(403).json({ success: false, error: 'Cross-dairy RFID creation blocked.' });
            return;
        }
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'organizationId is required.' });
            return;
        }
        const client = await getStrictRfidTenantDb(organizationId, res);
        if (!client)
            return;
        const actorId = await resolveValidTenantActorId(client, organizationId, req.user?.userId);
        const cardUid = payload.cardUid;
        // Reject if currently bound to an active farmer intake assignment
        const activeFarmerRes = await client.query(`SELECT rc.id, rc.card_purpose, rca.customer_id, c.full_name, c.farmer_code
         FROM rfid_cards rc
         JOIN rfid_card_assignments rca ON rca.rfid_card_id = rc.id AND rca.is_active = TRUE
         JOIN customers c ON c.id = rca.customer_id
         WHERE rc.organization_id = $1
           AND REPLACE(REPLACE(REPLACE(UPPER(rc.card_uid), ':', ''), '-', ''), ' ', '') = $2
         LIMIT 1;`, [organizationId, cardUid]);
        if (activeFarmerRes.rows.length > 0) {
            const f = activeFarmerRes.rows[0];
            res.status(409).json({
                success: false,
                error: `RFID card ${cardUid} is actively assigned to farmer ${f.full_name} (${f.farmer_code}). Unassign it first before converting to a Dairy Debit card.`,
            });
            return;
        }
        if (payload.linkedCustomerId) {
            const linkedCust = await customerRepo.findById(payload.linkedCustomerId, organizationId);
            if (!linkedCust || linkedCust.organizationId !== organizationId) {
                res.status(404).json({ success: false, error: 'Linked customer not found in this dairy.' });
                return;
            }
        }
        const existingCardRes = await client.query(`SELECT id, status, card_purpose
         FROM rfid_cards
         WHERE organization_id = $1
           AND REPLACE(REPLACE(REPLACE(UPPER(card_uid), ':', ''), '-', ''), ' ', '') = $2
         LIMIT 1;`, [organizationId, cardUid]);
        let savedRow;
        let previousStatus = null;
        if (existingCardRes.rows.length > 0) {
            previousStatus = existingCardRes.rows[0].status;
            const upd = await client.query(`UPDATE rfid_cards
           SET card_uid = $1,
               card_type = $2,
               card_purpose = 'DAIRY_MILK_DEBIT',
               assigned_center_id = $3,
               issued_label = $4,
               holder_name = $5,
               linked_customer_id = $6,
               max_daily_liters = $7,
               status = 'ACTIVE',
               issued_by = $8,
               issued_at = NOW(),
               revoked_by = NULL,
               revoked_at = NULL,
               revocation_reason = NULL,
               updated_at = NOW()
           WHERE id = $9 AND organization_id = $10
           RETURNING *;`, [
                cardUid,
                payload.cardType,
                payload.assignedCenterId || null,
                payload.issuedLabel,
                payload.holderName || null,
                payload.linkedCustomerId || null,
                payload.maxDailyLiters ?? null,
                actorId,
                existingCardRes.rows[0].id,
                organizationId,
            ]);
            savedRow = upd.rows[0];
        }
        else {
            const ins = await client.query(`INSERT INTO rfid_cards (
             organization_id, card_uid, card_type, status, card_purpose,
             assigned_center_id, issued_label, holder_name, linked_customer_id,
             max_daily_liters, issued_by, issued_at
           ) VALUES (
             $1, $2, $3, 'ACTIVE', 'DAIRY_MILK_DEBIT',
             $4, $5, $6, $7, $8, $9, NOW()
           ) RETURNING *;`, [
                organizationId,
                cardUid,
                payload.cardType,
                payload.assignedCenterId || null,
                payload.issuedLabel,
                payload.holderName || null,
                payload.linkedCustomerId || null,
                payload.maxDailyLiters ?? null,
                actorId,
            ]);
            savedRow = ins.rows[0];
        }
        await client.query(`INSERT INTO rfid_card_audit_logs (
           organization_id, rfid_card_id, card_uid, card_purpose, action,
           previous_status, new_status, customer_id, center_id, actor_id, reason
         ) VALUES ($1, $2, $3, 'DAIRY_MILK_DEBIT', 'DAIRY_DEBIT_ISSUED', $4, 'ACTIVE', $5, $6, $7, $8);`, [
            organizationId,
            savedRow.id,
            cardUid,
            previousStatus,
            payload.linkedCustomerId || null,
            payload.assignedCenterId || null,
            actorId,
            payload.issuedLabel,
        ]);
        res.status(201).json({
            success: true,
            message: `Dairy Milk Debit RFID card ${cardUid} (${payload.issuedLabel}) issued.`,
            data: {
                id: savedRow.id,
                organizationId,
                cardUid: savedRow.card_uid,
                cardType: savedRow.card_type,
                cardPurpose: 'DAIRY_MILK_DEBIT',
                status: savedRow.status,
                assignedCenterId: savedRow.assigned_center_id || null,
                issuedLabel: savedRow.issued_label,
                holderName: savedRow.holder_name || null,
                linkedCustomerId: savedRow.linked_customer_id || null,
                maxDailyLiters: savedRow.max_daily_liters ? Number(savedRow.max_daily_liters) : null,
                issuedAt: savedRow.issued_at?.toISOString?.() || new Date().toISOString(),
            },
        });
    }
    catch (err) {
        next(err);
    }
});
// 1d. Revoke / Block / Mark Lost a Dairy Milk Debit RFID Card
router.post('/dairy-debit/:id/revoke', authenticate, requirePermission('rfid:manage_dairy_debit_cards', 'rfid:manage'), async (req, res, next) => {
    try {
        const organizationId = req.user?.organizationId;
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'organizationId is required.' });
            return;
        }
        const cardId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
        const statusRaw = String(req.body?.status || 'REVOKED').toUpperCase();
        const targetStatus = ['REVOKED', 'BLOCKED', 'LOST', 'ACTIVE'].includes(statusRaw) ? statusRaw : 'REVOKED';
        const reason = String(req.body?.reason || `Dairy debit card set to ${targetStatus}`).trim();
        const client = await getStrictRfidTenantDb(organizationId, res);
        if (!client)
            return;
        const actorId = await resolveValidTenantActorId(client, organizationId, req.user?.userId);
        const priorRes = await client.query(`SELECT id, card_uid, status, assigned_center_id, linked_customer_id
         FROM rfid_cards
         WHERE id = $1 AND organization_id = $2 AND card_purpose = 'DAIRY_MILK_DEBIT'
         LIMIT 1;`, [cardId, organizationId]);
        if (priorRes.rows.length === 0) {
            res.status(404).json({ success: false, error: 'Dairy debit RFID card not found.' });
            return;
        }
        const prior = priorRes.rows[0];
        const isReactivate = targetStatus === 'ACTIVE';
        const upd = await client.query(`UPDATE rfid_cards
         SET status = $1,
             revoked_by = CASE WHEN $6 THEN NULL ELSE $2 END,
             revoked_at = CASE WHEN $6 THEN NULL ELSE NOW() END,
             revocation_reason = CASE WHEN $6 THEN NULL ELSE $3 END,
             updated_at = NOW()
         WHERE id = $4 AND organization_id = $5
         RETURNING *;`, [targetStatus, actorId, reason, cardId, organizationId, isReactivate]);
        await client.query(`INSERT INTO rfid_card_audit_logs (
           organization_id, rfid_card_id, card_uid, card_purpose, action,
           previous_status, new_status, customer_id, center_id, actor_id, reason
         ) VALUES ($1, $2, $3, 'DAIRY_MILK_DEBIT', $4, $5, $6, $7, $8, $9, $10);`, [
            organizationId,
            cardId,
            prior.card_uid,
            targetStatus === 'ACTIVE' ? 'DAIRY_DEBIT_REACTIVATED' : `DAIRY_DEBIT_${targetStatus}`,
            prior.status,
            targetStatus,
            prior.linked_customer_id || null,
            prior.assigned_center_id || null,
            actorId,
            reason,
        ]);
        res.json({
            success: true,
            message: `Dairy debit card ${prior.card_uid} updated to ${targetStatus}.`,
            data: upd.rows[0],
        });
    }
    catch (err) {
        next(err);
    }
});
// 1e. RFID Audit Log
router.get('/audit', authenticate, authorizePermission('rfid:manage', 'rfid:manage_dairy_debit_cards', 'audit:view'), async (req, res, next) => {
    try {
        const organizationId = req.user?.organizationId;
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'organizationId is required.' });
            return;
        }
        const client = await getStrictRfidTenantDb(organizationId, res);
        if (!client)
            return;
        const result = await client.query(`SELECT l.*, u.full_name AS actor_name
         FROM rfid_card_audit_logs l
         LEFT JOIN users u ON u.id = l.actor_id
         WHERE l.organization_id = $1
         ORDER BY l.created_at DESC
         LIMIT 200;`, [organizationId]);
        res.json({ success: true, count: result.rows.length, data: result.rows });
    }
    catch (err) {
        next(err);
    }
});
// 2. Assign RFID Card to Customer (With Duplicate Assignment Check & Replacement Auditing)
router.post('/assign', authenticate, authorizePermission('rfid:manage', 'customers:update'), async (req, res, next) => {
    try {
        const { cardUid: rawCardUid, customerId, operatorName } = req.body;
        const bodyOrgId = req.body.organizationId || req.body.dairyId;
        const headerOrgId = req.headers['x-dairy-tenant-id'] || req.headers['x-dairy-id'];
        const { organizationId, forbidden } = resolveScopedOrg(req, bodyOrgId || headerOrgId);
        if (forbidden) {
            res.status(403).json({ success: false, error: 'Cross-dairy assignment blocked.' });
            return;
        }
        if (!rawCardUid || !customerId || !organizationId) {
            res.status(400).json({ success: false, error: 'cardUid, customerId, and dairy context are required' });
            return;
        }
        const cardUid = tryNormalizeRfid(String(rawCardUid));
        if (!cardUid) {
            res.status(400).json({
                success: false,
                error: `Invalid RFID UID format: "${rawCardUid}". Must be 4-64 alphanumeric characters.`,
            });
            return;
        }
        const client = await getStrictRfidTenantDb(organizationId, res);
        if (!client)
            return;
        const customer = await customerRepo.findById(customerId, organizationId);
        if (!customer || customer.organizationId !== organizationId) {
            res.status(404).json({ success: false, error: 'Customer not found or belongs to another dairy' });
            return;
        }
        const actorCenterScope = resolveActorCenterRestriction(req);
        if (actorCenterScope.isCenterRestricted &&
            customer.centerId &&
            !actorCenterScope.allowedCenterIds.includes(customer.centerId)) {
            res.status(403).json({
                success: false,
                code: 'RFID_CENTER_MISMATCH',
                error: 'Cross-center RFID card assignment blocked: farmer belongs to another collection center.',
            });
            return;
        }
        // Check existing card state by normalized UID
        const existingCard = await client.query(`SELECT rc.id, rc.card_uid, rc.status, COALESCE(rc.card_purpose, 'FARMER_MILK_INTAKE') AS card_purpose,
                rca.customer_id, c.farmer_code, c.full_name
         FROM rfid_cards rc
         LEFT JOIN rfid_card_assignments rca ON rca.rfid_card_id = rc.id AND rca.is_active = TRUE
         LEFT JOIN customers c ON c.id = rca.customer_id
         WHERE rc.organization_id = $1
           AND REPLACE(REPLACE(REPLACE(UPPER(rc.card_uid), ':', ''), '-', ''), ' ', '') = $2
         LIMIT 1;`, [organizationId, cardUid]);
        if (existingCard.rows.length > 0) {
            const cardRow = existingCard.rows[0];
            if (cardRow.card_purpose === 'DAIRY_MILK_DEBIT' && cardRow.status === 'ACTIVE') {
                res.status(409).json({
                    success: false,
                    error: `RFID Card ${cardUid} is currently registered as an active Dairy Milk Debit card. Revoke it before assigning to a farmer.`,
                });
                return;
            }
            if (cardRow.customer_id && cardRow.customer_id !== customerId) {
                res.status(409).json({
                    success: false,
                    error: `RFID Card ${cardUid} is already actively assigned to another customer: ${cardRow.full_name} (${cardRow.farmer_code}). Please unassign the existing card first.`,
                });
                return;
            }
        }
        let cardId;
        let prevStatus = 'UNASSIGNED';
        if (existingCard.rows.length > 0) {
            cardId = existingCard.rows[0].id;
            prevStatus = existingCard.rows[0].status;
            await client.query(`UPDATE rfid_cards
           SET card_uid = $1,
               card_purpose = 'FARMER_MILK_INTAKE',
               status = 'ACTIVE',
               revoked_at = NULL,
               revoked_by = NULL,
               revocation_reason = NULL,
               updated_at = NOW()
           WHERE id = $2 AND organization_id = $3;`, [cardUid, cardId, organizationId]);
        }
        else {
            const cardRes = await client.query(`INSERT INTO rfid_cards (organization_id, card_uid, card_type, card_purpose, status, issued_at)
           VALUES ($1, $2, 'MIFARE_CLASSIC_1K', 'FARMER_MILK_INTAKE', 'ACTIVE', NOW())
           RETURNING id;`, [organizationId, cardUid]);
            cardId = cardRes.rows[0].id;
        }
        await client.query(`UPDATE rfid_card_assignments
         SET is_active = FALSE, revoked_at = NOW(), revocation_reason = 'SUPERSEDED_REPLACED'
         WHERE (customer_id = $1 OR rfid_card_id = $2) AND is_active = TRUE;`, [customerId, cardId]);
        const centerId = customer.centerId || req.user?.centerId;
        let resolvedCenterId = centerId;
        if (!resolvedCenterId) {
            const centerRes = await client.query(`SELECT id FROM dairy_centers WHERE organization_id = $1 LIMIT 1;`, [organizationId]);
            resolvedCenterId = centerRes.rows[0]?.id;
        }
        const assignedBy = await resolveValidTenantActorId(client, organizationId, req.user?.userId);
        if (!resolvedCenterId || !assignedBy) {
            res.status(400).json({ success: false, error: 'Collection center and operator context could not be resolved' });
            return;
        }
        await client.query(`INSERT INTO rfid_card_assignments (rfid_card_id, customer_id, center_id, is_active, assigned_by)
         VALUES ($1, $2, $3, TRUE, $4);`, [cardId, customerId, resolvedCenterId, assignedBy]);
        await client.query(`INSERT INTO rfid_card_audit_logs (
           organization_id, rfid_card_id, card_uid, card_purpose, action,
           previous_status, new_status, customer_id, center_id, actor_id, reason
         ) VALUES ($1, $2, $3, 'FARMER_MILK_INTAKE', 'ASSIGNED_TO_CUSTOMER', $4, 'ACTIVE', $5, $6, $7, $8);`, [organizationId, cardId, cardUid, prevStatus, customerId, resolvedCenterId, assignedBy, 'Assigned to customer']);
        res.json({
            success: true,
            message: `RFID Card ${cardUid} assigned to ${customer.fullName} (${customer.farmerCode}) successfully.`,
            data: {
                id: cardId,
                cardUid,
                dairyId: organizationId,
                customerId,
                customerCode: customer.farmerCode,
                customerName: customer.fullName,
                cardPurpose: 'FARMER_MILK_INTAKE',
                status: 'ACTIVE',
                issuedAt: new Date().toISOString(),
                issuedBy: operatorName || 'Dairy Admin',
            },
        });
    }
    catch (err) {
        if (err.code === '23505' || err.message?.includes('uq_active_card_assignment') || err.message?.includes('duplicate key')) {
            res.status(409).json({
                success: false,
                error: `Card UID ${req.body?.cardUid || ''} is already actively assigned to another customer.`,
            });
            return;
        }
        next(err);
    }
});
// 3. Mark RFID Card as Lost / Revoked
router.post('/mark-lost', authenticate, authorizePermission('rfid:manage', 'customers:update'), async (req, res, next) => {
    try {
        const { cardUid: rawCardUid, reason } = req.body;
        const requestedOrg = req.headers['x-dairy-id'] || req.body.dairyId || req.body.organizationId;
        const { organizationId, forbidden } = resolveScopedOrg(req, requestedOrg);
        if (forbidden) {
            res.status(403).json({ success: false, error: 'Cross-dairy card revocation blocked.' });
            return;
        }
        if (!rawCardUid || !organizationId) {
            res.status(400).json({ success: false, error: 'cardUid and dairy context are required' });
            return;
        }
        const cardUid = tryNormalizeRfid(String(rawCardUid));
        if (!cardUid) {
            res.status(400).json({ success: false, error: `Invalid RFID UID format: "${rawCardUid}".` });
            return;
        }
        const client = await getStrictRfidTenantDb(organizationId, res);
        if (!client)
            return;
        const actorId = await resolveValidTenantActorId(client, organizationId, req.user?.userId);
        const priorRes = await client.query(`SELECT id, card_uid, status, COALESCE(card_purpose, 'FARMER_MILK_INTAKE') AS card_purpose, assigned_center_id
         FROM rfid_cards
         WHERE organization_id = $1
           AND REPLACE(REPLACE(REPLACE(UPPER(card_uid), ':', ''), '-', ''), ' ', '') = $2
         LIMIT 1;`, [organizationId, cardUid]);
        if (priorRes.rows.length > 0) {
            const prior = priorRes.rows[0];
            await client.query(`UPDATE rfid_cards
           SET status = 'LOST',
               revoked_by = $1,
               revoked_at = NOW(),
               revocation_reason = $2,
               updated_at = NOW()
           WHERE id = $3 AND organization_id = $4;`, [actorId, reason || 'Marked lost by admin', prior.id, organizationId]);
            await client.query(`UPDATE rfid_card_assignments
           SET is_active = FALSE, revoked_at = NOW(), revoked_by = $1, revocation_reason = $2
           WHERE rfid_card_id = $3 AND is_active = TRUE;`, [actorId, reason || 'Marked lost by admin', prior.id]);
            await client.query(`INSERT INTO rfid_card_audit_logs (
             organization_id, rfid_card_id, card_uid, card_purpose, action,
             previous_status, new_status, center_id, actor_id, reason
           ) VALUES ($1, $2, $3, $4, 'MARKED_LOST', $5, 'LOST', $6, $7, $8);`, [
                organizationId,
                prior.id,
                prior.card_uid,
                prior.card_purpose,
                prior.status,
                prior.assigned_center_id || null,
                actorId,
                reason || 'Marked lost by admin',
            ]);
        }
        res.json({ success: true, message: `RFID Card ${cardUid} marked as LOST and deactivated.` });
    }
    catch (err) {
        next(err);
    }
});
// 4. Unassign RFID Card from Customer (Properly Sets Card Status Back to UNASSIGNED)
router.post('/unassign', authenticate, authorizePermission('rfid:manage', 'customers:update'), async (req, res, next) => {
    try {
        const { cardUid: rawCardUid, customerId } = req.body;
        const requestedOrg = req.headers['x-dairy-id'] || req.body.dairyId || req.body.organizationId;
        const { organizationId, forbidden } = resolveScopedOrg(req, requestedOrg);
        if (forbidden) {
            res.status(403).json({ success: false, error: 'Cross-dairy card unassignment blocked.' });
            return;
        }
        if ((!rawCardUid && !customerId) || !organizationId) {
            res.status(400).json({ success: false, error: 'cardUid or customerId, and dairy context are required' });
            return;
        }
        const client = await getStrictRfidTenantDb(organizationId, res);
        if (!client)
            return;
        const actorId = await resolveValidTenantActorId(client, organizationId, req.user?.userId);
        if (rawCardUid) {
            const cardUid = tryNormalizeRfid(String(rawCardUid));
            if (!cardUid) {
                res.status(400).json({ success: false, error: `Invalid RFID UID format: "${rawCardUid}".` });
                return;
            }
            const cardRows = await client.query(`SELECT id, card_uid, status, COALESCE(card_purpose, 'FARMER_MILK_INTAKE') AS card_purpose
           FROM rfid_cards
           WHERE organization_id = $1
             AND REPLACE(REPLACE(REPLACE(UPPER(card_uid), ':', ''), '-', ''), ' ', '') = $2;`, [organizationId, cardUid]);
            for (const cr of cardRows.rows) {
                await client.query(`UPDATE rfid_cards
             SET status = 'UNASSIGNED', updated_at = NOW()
             WHERE id = $1 AND organization_id = $2;`, [cr.id, organizationId]);
                await client.query(`UPDATE rfid_card_assignments
             SET is_active = FALSE, revoked_at = NOW(), revoked_by = $1, revocation_reason = 'UNASSIGNED'
             WHERE rfid_card_id = $2 AND is_active = TRUE;`, [actorId, cr.id]);
                await client.query(`INSERT INTO rfid_card_audit_logs (
               organization_id, rfid_card_id, card_uid, card_purpose, action,
               previous_status, new_status, actor_id, reason
             ) VALUES ($1, $2, $3, $4, 'UNASSIGNED', $5, 'UNASSIGNED', $6, 'Unassigned from customer');`, [organizationId, cr.id, cr.card_uid, cr.card_purpose, cr.status, actorId]);
            }
        }
        else if (customerId) {
            const activeAssigns = await client.query(`SELECT rca.rfid_card_id, rc.card_uid, rc.status, COALESCE(rc.card_purpose, 'FARMER_MILK_INTAKE') AS card_purpose
           FROM rfid_card_assignments rca
           JOIN rfid_cards rc ON rc.id = rca.rfid_card_id
           WHERE rca.customer_id = $1 AND rca.is_active = TRUE AND rc.organization_id = $2;`, [customerId, organizationId]);
            for (const a of activeAssigns.rows) {
                await client.query(`UPDATE rfid_card_assignments
             SET is_active = FALSE, revoked_at = NOW(), revoked_by = $1, revocation_reason = 'UNASSIGNED'
             WHERE rfid_card_id = $2 AND customer_id = $3 AND is_active = TRUE;`, [actorId, a.rfid_card_id, customerId]);
                await client.query(`UPDATE rfid_cards SET status = 'UNASSIGNED', updated_at = NOW()
             WHERE id = $1 AND organization_id = $2;`, [a.rfid_card_id, organizationId]);
                await client.query(`INSERT INTO rfid_card_audit_logs (
               organization_id, rfid_card_id, card_uid, card_purpose, action,
               previous_status, new_status, customer_id, actor_id, reason
             ) VALUES ($1, $2, $3, $4, 'UNASSIGNED', $5, 'UNASSIGNED', $6, $7, 'Unassigned by customer ID');`, [organizationId, a.rfid_card_id, a.card_uid, a.card_purpose, a.status, customerId, actorId]);
            }
        }
        res.json({ success: true, message: 'RFID Card successfully unassigned and returned to UNASSIGNED inventory.' });
    }
    catch (err) {
        next(err);
    }
});
// 5. RFID Card Lookup (Distinguishes FARMER_MILK_INTAKE vs DAIRY_MILK_DEBIT + Explicit Rejection Reasons)
const handleRfidLookup = async (req, res, next) => {
    try {
        const rawUid = (req.params?.uid || req.query['uid'] || req.query['cardUid'] || req.query['tag']) || '';
        if (!rawUid) {
            res.status(400).json({ success: false, code: 'RFID_REQUIRED', reason: 'NOT_FOUND', error: 'cardUid is required' });
            return;
        }
        const cardUid = tryNormalizeRfid(rawUid);
        if (!cardUid) {
            res.status(400).json({
                success: false,
                code: 'INVALID_RFID_FORMAT',
                reason: 'NOT_FOUND',
                error: `Invalid RFID UID format "${rawUid}". Expected 4-64 alphanumeric characters.`,
            });
            return;
        }
        const tokenOrgId = req.user?.organizationId;
        const queryOrgId = req.query['organizationId'];
        const headerOrgId = req.headers['x-dairy-tenant-id'] || req.headers['x-dairy-id'];
        if ((queryOrgId && tokenOrgId && queryOrgId !== tokenOrgId) || (headerOrgId && tokenOrgId && headerOrgId !== tokenOrgId)) {
            if (req.user?.role !== 'SUPER_ADMIN') {
                res.status(403).json({
                    success: false,
                    code: 'CROSS_DAIRY_BLOCKED',
                    error: 'Cross-dairy lookup blocked: Token tenant context does not match requested tenant.',
                });
                return;
            }
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN' ? (queryOrgId || headerOrgId || tokenOrgId) : tokenOrgId;
        if (!organizationId) {
            res.status(401).json({ success: false, error: 'Unauthorized: missing dairy tenant context in token' });
            return;
        }
        const client = await getStrictRfidTenantDb(organizationId, res);
        if (!client)
            return;
        const queryCenterId = typeof req.query['centerId'] === 'string' ? req.query['centerId'].trim() : '';
        const actorCenterScope = resolveActorCenterRestriction(req);
        if (actorCenterScope.isCenterRestricted &&
            queryCenterId &&
            !actorCenterScope.allowedCenterIds.includes(queryCenterId)) {
            res.status(403).json({
                success: false,
                code: 'RFID_CENTER_MISMATCH',
                reason: 'CENTER_MISMATCH',
                error: 'Requested collection center is outside staff center assignments.',
            });
            return;
        }
        const requestedCenterId = queryCenterId || req.user?.centerId || undefined;
        const cardRes = await client.query(`SELECT rc.id, rc.card_uid, rc.status, COALESCE(rc.card_purpose, 'FARMER_MILK_INTAKE') AS card_purpose,
              rc.assigned_center_id, rc.issued_label, rc.holder_name, rc.linked_customer_id, rc.max_daily_liters,
              lc.farmer_code AS linked_customer_code, lc.full_name AS linked_customer_name
       FROM rfid_cards rc
       LEFT JOIN customers lc ON lc.id = rc.linked_customer_id
       WHERE rc.organization_id = $1
         AND REPLACE(REPLACE(REPLACE(UPPER(rc.card_uid), ':', ''), '-', ''), ' ', '') = $2
       LIMIT 1;`, [organizationId, cardUid]);
        if (cardRes.rows.length === 0) {
            res.status(404).json({
                success: false,
                code: 'RFID_NOT_FOUND',
                reason: 'NOT_FOUND',
                error: `RFID card ${cardUid} is not registered in this dairy.`,
            });
            return;
        }
        const card = cardRes.rows[0];
        const cardStatus = String(card.status || '').toUpperCase();
        const cardPurpose = String(card.card_purpose || 'FARMER_MILK_INTAKE').toUpperCase();
        if (cardStatus === 'LOST' || cardStatus === 'BLOCKED' || cardStatus === 'REVOKED') {
            const reason = `${cardStatus}_CARD`;
            res.status(403).json({
                success: false,
                code: `RFID_${reason}`,
                reason,
                cardPurpose,
                error: `RFID card ${cardUid} is ${cardStatus} and cannot be used.`,
            });
            return;
        }
        if (cardPurpose === 'DAIRY_MILK_DEBIT') {
            if (cardStatus !== 'ACTIVE') {
                res.status(403).json({
                    success: false,
                    code: 'RFID_DEBIT_INACTIVE',
                    reason: 'UNASSIGNED',
                    cardPurpose,
                    error: `Dairy debit card ${cardUid} is not ACTIVE (status: ${cardStatus}).`,
                });
                return;
            }
            if (card.assigned_center_id &&
                requestedCenterId &&
                card.assigned_center_id !== requestedCenterId) {
                res.status(403).json({
                    success: false,
                    code: 'RFID_CENTER_MISMATCH',
                    reason: 'CENTER_MISMATCH',
                    cardPurpose,
                    error: `Dairy debit card ${cardUid} is restricted to a different collection center.`,
                });
                return;
            }
            res.json({
                success: true,
                data: {
                    cardPurpose: 'DAIRY_MILK_DEBIT',
                    reason: 'MATCHED_DAIRY_DEBIT',
                    mode: 'DAIRY_MILK_SALE_DEBIT',
                    cardId: card.id,
                    cardUid: card.card_uid,
                    rfidCardUid: card.card_uid,
                    organizationId,
                    centerId: card.assigned_center_id || requestedCenterId || null,
                    issuedLabel: card.issued_label || 'Dairy Milk Debit Card',
                    holderName: card.holder_name || null,
                    linkedCustomerId: card.linked_customer_id || null,
                    linkedCustomerCode: card.linked_customer_code || null,
                    linkedCustomerName: card.linked_customer_name || null,
                    maxDailyLiters: card.max_daily_liters !== null && card.max_daily_liters !== undefined ? Number(card.max_daily_liters) : null,
                    status: card.status,
                    canDeliver: false,
                    canDebitSale: true,
                },
            });
            return;
        }
        // FARMER_MILK_INTAKE card -> inspect active customer assignment
        const assignRes = await client.query(`SELECT c.id, c.farmer_code, c.full_name, c.status, c.registration_status,
              c.organization_id, c.primary_center_id, c.is_deleted
       FROM rfid_card_assignments rca
       JOIN customers c ON c.id = rca.customer_id
       WHERE rca.rfid_card_id = $1 AND rca.is_active = TRUE
       LIMIT 1;`, [card.id]);
        if (assignRes.rows.length === 0 || cardStatus === 'UNASSIGNED') {
            res.status(404).json({
                success: false,
                code: 'RFID_UNASSIGNED',
                reason: 'UNASSIGNED',
                cardPurpose: 'FARMER_MILK_INTAKE',
                error: `RFID card ${cardUid} is unassigned inventory and not linked to an active farmer.`,
            });
            return;
        }
        const c = assignRes.rows[0];
        if (c.organization_id !== organizationId) {
            res.status(403).json({
                success: false,
                code: 'CROSS_DAIRY_BLOCKED',
                reason: 'NOT_FOUND',
                error: 'Cross-dairy customer reference blocked.',
            });
            return;
        }
        if (c.is_deleted || c.status === 'SOFT_DELETED') {
            res.status(404).json({
                success: false,
                code: 'CUSTOMER_INACTIVE',
                reason: 'CUSTOMER_INACTIVE',
                error: `Customer linked to RFID ${cardUid} has been removed.`,
            });
            return;
        }
        if (c.status === 'SUSPENDED') {
            res.status(403).json({
                success: false,
                code: 'CUSTOMER_SUSPENDED',
                reason: 'CUSTOMER_SUSPENDED',
                error: `Customer ${c.full_name} (${c.farmer_code}) is SUSPENDED.`,
            });
            return;
        }
        if (c.status !== 'ACTIVE' || c.registration_status !== 'APPROVED') {
            res.status(403).json({
                success: false,
                code: 'CUSTOMER_INACTIVE',
                reason: 'CUSTOMER_INACTIVE',
                error: `Customer ${c.full_name} (${c.farmer_code}) is not active/approved for milk intake (${c.status}/${c.registration_status}).`,
            });
            return;
        }
        if ((requestedCenterId && c.primary_center_id !== requestedCenterId) ||
            (actorCenterScope.isCenterRestricted &&
                c.primary_center_id &&
                !actorCenterScope.allowedCenterIds.includes(c.primary_center_id))) {
            res.status(403).json({
                success: false,
                code: 'RFID_CENTER_MISMATCH',
                reason: 'CENTER_MISMATCH',
                error: `Farmer record is outside your assigned collection center.`,
            });
            return;
        }
        const catRes = await client.query(`SELECT milk_category FROM customer_milk_categories WHERE customer_id = $1 AND is_authorized = TRUE;`, [c.id]);
        const permittedCategories = catRes.rows.length > 0 ? catRes.rows.map((r) => r.milk_category) : ['COW'];
        res.json({
            success: true,
            data: {
                cardPurpose: 'FARMER_MILK_INTAKE',
                reason: 'MATCHED_FARMER',
                id: c.id,
                farmerCode: c.farmer_code,
                fullName: c.full_name,
                status: c.status,
                registrationStatus: c.registration_status,
                permittedCategories,
                defaultMilkType: permittedCategories[0] || 'COW',
                organizationId: c.organization_id,
                centerId: c.primary_center_id,
                rfidCardUid: card.card_uid,
                canDeliver: true,
            },
        });
    }
    catch (err) {
        next(err);
    }
};
router.get('/lookup', authenticate, rfidLookupLimiter, authorizePermission('customers:identify_rfid', 'customers:read', 'rfid:manage'), handleRfidLookup);
router.get('/lookup/:uid', authenticate, rfidLookupLimiter, authorizePermission('customers:identify_rfid', 'customers:read', 'rfid:manage'), handleRfidLookup);
export const rfidRoutes = router;
//# sourceMappingURL=rfid.routes.js.map