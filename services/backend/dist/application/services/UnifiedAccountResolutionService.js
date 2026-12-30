import crypto from 'node:crypto';
import { db } from '../../infrastructure/database/PostgresPool.js';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { HmacJwtTokenService } from '../../infrastructure/security/HmacJwtTokenService.js';
import { PostgresCustomerMembershipRepository } from '../../infrastructure/repositories/PostgresCustomerMembershipRepository.js';
import { PostgresCustomerRepository } from '../../infrastructure/repositories/PostgresCustomerRepository.js';
import { DAIRY_ADMIN_STAFF_ROLES, PLATFORM_ADMIN_ROLES, resolveAuthoritativeRoleFromColumns, } from '../../infrastructure/otp/DoveOtpService.js';
import { permissionService } from './PermissionService.js';
import { amcEntitlementService } from './AmcEntitlementService.js';
import { getAuthoritativeServerTimeContext } from './DairyTimeService.js';
import { personalDeviceService, normalizeCanonicalPhone, } from './PersonalDeviceService.js';
import { logger } from '../../shared/logger/index.js';
import { ForbiddenError, BadRequestError } from '../../shared/errors/app-error.js';
import { getDefaultPermissionsForRole } from '@dfarm/shared-types';
const tokenServiceInstance = new HmacJwtTokenService();
const membershipRepo = new PostgresCustomerMembershipRepository();
const customerRepo = new PostgresCustomerRepository();
function isValidDairyStaffRole(role) {
    if (!role)
        return false;
    const upper = role.trim().toUpperCase();
    if (PLATFORM_ADMIN_ROLES.has(upper))
        return false;
    return DAIRY_ADMIN_STAFF_ROLES.has(upper) || upper === 'BRANCH_MANAGER';
}
export class UnifiedAccountResolutionService {
    /**
     * Resolves all legitimate Farmer and Dairy Staff contexts bound to an OTP-verified phone.
     * Rejects platform-admin-only and suspended-only staff logins post-OTP without leaking existence pre-OTP.
     * Never uses LIMIT 1 on staff `users` lookups.
     */
    async resolveContextsForVerifiedPhone(params) {
        const { e164, clean10 } = normalizeCanonicalPhone(params.phone);
        // 1. Inspect ALL staff accounts for this mobile number (NO LIMIT 1)
        const staffRowsRes = await db.query(`SELECT
         u.id, u.organization_id, u.full_name, u.email, u.phone_number,
         u.mobile_number, u.normalized_mobile_number,
         u.role, u.user_role, u.status AS user_status, u.counter_name,
         o.name AS org_name, o.code AS org_code, o.status AS org_status,
         o.address_line1 AS org_address
       FROM users u
       LEFT JOIN organizations o ON o.id = u.organization_id
       WHERE u.normalized_mobile_number = $1
          OR u.normalized_mobile_number = $2
          OR u.phone_number = $1
          OR u.phone_number = $2
          OR u.mobile_number = $1
          OR u.mobile_number = $2
       ORDER BY u.created_at ASC;`, [e164, clean10]);
        let hasPlatformAdminAccount = false;
        let inactiveStaffCount = 0;
        let suspendedOrgCount = 0;
        const activeStaffContexts = [];
        for (const row of staffRowsRes.rows) {
            const resolvedRole = resolveAuthoritativeRoleFromColumns(row.user_role, row.role);
            if (!resolvedRole)
                continue;
            // Platform roles (SUPER_ADMIN, PLATFORM_OPERATOR) NEVER enter DDFarm unified app contexts
            if (PLATFORM_ADMIN_ROLES.has(resolvedRole)) {
                hasPlatformAdminAccount = true;
                continue;
            }
            if (!isValidDairyStaffRole(resolvedRole)) {
                continue;
            }
            const userStatus = String(row.user_status || '').trim().toUpperCase();
            if (userStatus !== 'ACTIVE') {
                inactiveStaffCount += 1;
                continue;
            }
            const orgId = row.organization_id ? String(row.organization_id) : null;
            const orgStatus = String(row.org_status || '').trim().toUpperCase();
            if (!orgId || orgStatus !== 'ACTIVE') {
                suspendedOrgCount += 1;
                continue;
            }
            // Load all center assignments for this staff account within its organization
            const centerRes = await db.query(`SELECT uca.center_id, uca.is_primary, dc.name AS center_name, dc.code AS center_code
         FROM user_center_assignments uca
         JOIN dairy_centers dc ON dc.id = uca.center_id
         WHERE uca.user_id = $1
           AND dc.organization_id = $2
           AND dc.status = 'ACTIVE'
         ORDER BY uca.is_primary DESC, dc.name ASC;`, [row.id, orgId]);
            const centerRows = centerRes.rows;
            const centerIds = centerRows.map((c) => String(c.center_id));
            const primaryCenter = centerRows.find((c) => c.is_primary) || centerRows[0] || null;
            activeStaffContexts.push({
                contextId: `staff:${orgId}:${row.id}`,
                contextType: 'STAFF',
                actorType: 'STAFF',
                role: resolvedRole,
                displayName: String(row.full_name || row.org_name || 'DDFarm Staff'),
                organizationId: orgId,
                dairyName: row.org_name ? String(row.org_name) : null,
                dairyCode: row.org_code ? String(row.org_code) : null,
                dairyAddress: row.org_address ? String(row.org_address) : null,
                centerId: primaryCenter ? String(primaryCenter.center_id) : null,
                centerName: primaryCenter?.center_name ? String(primaryCenter.center_name) : null,
                centerCode: primaryCenter?.center_code ? String(primaryCenter.center_code) : null,
                centerIds,
                staffUserId: String(row.id),
                isSelectable: true,
            });
        }
        // 2. Discover ALL farmer memberships across global_customer_identities (matching E.164 & 10-digit)
        const custIdentRes = await db.query(`SELECT id, normalized_mobile_number, phone_verified_at
       FROM global_customer_identities
       WHERE normalized_mobile_number = $1 OR normalized_mobile_number = $2
       ORDER BY (CASE WHEN normalized_mobile_number = $1 THEN 0 ELSE 1 END), created_at ASC;`, [e164, clean10]);
        let globalCustomerId = custIdentRes.rows.length > 0 ? String(custIdentRes.rows[0].id) : null;
        if (globalCustomerId && !custIdentRes.rows[0].phone_verified_at) {
            await db.query(`UPDATE global_customer_identities SET phone_verified_at = NOW(), updated_at = NOW() WHERE id = $1;`, [globalCustomerId]);
        }
        const membershipRowsRes = await db.query(`SELECT
         m.id, m.global_customer_id, m.organization_id, m.tenant_customer_id,
         m.farmer_code, m.membership_status,
         m.dairy_name, m.dairy_code, m.dairy_address, m.center_id, m.center_name,
         o.name AS org_name, o.code AS org_code, o.status AS org_status, o.address_line1 AS org_address,
         dc.code AS resolved_center_code, dc.name AS resolved_center_name
       FROM customer_dairy_memberships m
       JOIN global_customer_identities g ON g.id = m.global_customer_id
       LEFT JOIN organizations o ON o.id = m.organization_id
       LEFT JOIN dairy_centers dc ON dc.id = m.center_id
       WHERE g.normalized_mobile_number = $1 OR g.normalized_mobile_number = $2
       ORDER BY
         CASE WHEN m.membership_status = 'APPROVED' THEN 1
              WHEN m.membership_status = 'PENDING_APPROVAL' THEN 2
              ELSE 3 END,
         m.created_at ASC;`, [e164, clean10]);
        let membershipRows = membershipRowsRes.rows;
        // Fallback: auto-link legacy tenant customer if control-plane membership has not been synced yet
        if (membershipRows.length === 0) {
            const legacyCustomer = (await customerRepo.findByPhone(e164)) || (await customerRepo.findByPhone(clean10));
            if (legacyCustomer) {
                if (!globalCustomerId) {
                    const createdGlobal = await membershipRepo.createGlobalIdentity(e164);
                    globalCustomerId = createdGlobal.id;
                }
                const orgRes = await db.query(`SELECT id, name, code, address_line1, status FROM organizations WHERE id = $1 LIMIT 1;`, [legacyCustomer.organizationId]);
                const orgRow = orgRes.rows[0];
                let resolvedCenterName = null;
                if (legacyCustomer.centerId) {
                    try {
                        const tenantDb = await tenantDbManager.getStrictTenantDb(legacyCustomer.organizationId);
                        const cRes = await tenantDb.query(`SELECT name FROM dairy_centers WHERE id = $1 AND organization_id = $2 LIMIT 1;`, [legacyCustomer.centerId, legacyCustomer.organizationId]);
                        if (cRes.rows.length > 0)
                            resolvedCenterName = cRes.rows[0].name || null;
                    }
                    catch {
                        // Tenant DB fallback optional here
                    }
                }
                const memStatus = legacyCustomer.registrationStatus ||
                    (legacyCustomer.status === 'ACTIVE' ? 'APPROVED' : 'PENDING_APPROVAL');
                const memId = crypto.randomUUID();
                await db.query(`INSERT INTO customer_dairy_memberships (
             id, global_customer_id, organization_id, tenant_customer_id,
             farmer_code, membership_status,
             dairy_name, dairy_code, dairy_address, center_id, center_name
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
           ON CONFLICT (organization_id, global_customer_id) DO NOTHING;`, [
                    memId,
                    globalCustomerId,
                    legacyCustomer.organizationId,
                    legacyCustomer.id,
                    legacyCustomer.farmerCode || null,
                    memStatus,
                    orgRow?.name || null,
                    orgRow?.code || null,
                    orgRow?.address_line1 || null,
                    legacyCustomer.centerId || null,
                    resolvedCenterName,
                ]);
                membershipRows = [
                    {
                        id: memId,
                        global_customer_id: globalCustomerId,
                        organization_id: legacyCustomer.organizationId,
                        tenant_customer_id: legacyCustomer.id,
                        farmer_code: legacyCustomer.farmerCode || null,
                        customer_name: legacyCustomer.fullName,
                        membership_status: memStatus,
                        dairy_name: orgRow?.name || null,
                        dairy_code: orgRow?.code || null,
                        dairy_address: orgRow?.address_line1 || null,
                        center_id: legacyCustomer.centerId || null,
                        center_name: resolvedCenterName,
                        org_name: orgRow?.name || null,
                        org_code: orgRow?.code || null,
                        org_status: orgRow?.status || 'ACTIVE',
                        org_address: orgRow?.address_line1 || null,
                    },
                ];
            }
        }
        // Resolve authoritative customer full_name and deletion state from active mapped tenant DBs (migration 037 stores PII in tenant DB)
        const tenantCustomerNameMap = new Map();
        const deletedTenantCustomerKeys = new Set();
        const byOrgCustomerIds = new Map();
        for (const m of membershipRows) {
            if (m.customer_name) {
                tenantCustomerNameMap.set(`${m.organization_id}:${m.tenant_customer_id}`, String(m.customer_name));
            }
            if (!m.organization_id || !m.tenant_customer_id)
                continue;
            const orgIdKey = String(m.organization_id);
            const list = byOrgCustomerIds.get(orgIdKey) || [];
            list.push(String(m.tenant_customer_id));
            byOrgCustomerIds.set(orgIdKey, list);
        }
        for (const [orgIdKey, custIds] of byOrgCustomerIds.entries()) {
            const mapping = tenantDbManager.getTenantMapping(orgIdKey);
            if (!mapping || mapping.provisioningStatus !== 'ACTIVE')
                continue;
            try {
                const tenantDb = await tenantDbManager.getStrictTenantDb(orgIdKey);
                const uniqueIds = [...new Set(custIds)];
                const placeholders = uniqueIds.map((_, idx) => `$${idx + 2}`).join(', ');
                const custRes = await tenantDb.query(`SELECT id, full_name, is_deleted, status
           FROM customers
           WHERE organization_id = $1
             AND id IN (${placeholders});`, [orgIdKey, ...uniqueIds]);
                for (const cRow of custRes.rows) {
                    const isSoftDeleted = Boolean(cRow.is_deleted) || String(cRow.status || '').toUpperCase() === 'SOFT_DELETED';
                    if (isSoftDeleted) {
                        deletedTenantCustomerKeys.add(`${orgIdKey}:${cRow.id}`);
                    }
                    else if (cRow.full_name) {
                        tenantCustomerNameMap.set(`${orgIdKey}:${cRow.id}`, cRow.full_name);
                    }
                }
            }
            catch {
                // Leave customerName null if tenant DB is currently unmapped/unavailable
            }
        }
        const approvedFarmerContexts = [];
        const pendingFarmerContexts = [];
        const blockedFarmerContexts = [];
        const serializedMemberships = [];
        for (const m of membershipRows) {
            const tenantCustKey = `${m.organization_id}:${m.tenant_customer_id}`;
            const isTenantSoftDeleted = deletedTenantCustomerKeys.has(tenantCustKey);
            const memStatus = isTenantSoftDeleted
                ? 'SUSPENDED'
                : String(m.membership_status || 'PENDING_APPROVAL').toUpperCase();
            const orgStatus = String(m.org_status || 'ACTIVE').toUpperCase();
            const orgActive = orgStatus === 'ACTIVE';
            if (!orgActive) {
                suspendedOrgCount += 1;
            }
            const memGlobalCustId = String(m.global_customer_id || globalCustomerId || '');
            const dairyName = String(m.org_name || m.dairy_name || 'Dairy Cooperative');
            const dairyCode = m.org_code || m.dairy_code || null;
            const dairyAddress = m.org_address || m.dairy_address || null;
            const centerName = m.resolved_center_name || m.center_name || null;
            const resolvedCustomerName = tenantCustomerNameMap.get(`${m.organization_id}:${m.tenant_customer_id}`) ?? null;
            serializedMemberships.push({
                id: String(m.id),
                globalCustomerId: memGlobalCustId,
                organizationId: String(m.organization_id),
                dairyId: String(m.organization_id),
                tenantCustomerId: String(m.tenant_customer_id),
                farmerCode: m.farmer_code || null,
                customerName: resolvedCustomerName,
                membershipStatus: memStatus,
                dairyName,
                dairyCode,
                dairyAddress,
                centerId: m.center_id ? String(m.center_id) : null,
                centerName,
            });
            if (!orgActive) {
                continue;
            }
            const ctx = {
                contextId: `farmer:${m.organization_id}:${m.tenant_customer_id}`,
                contextType: 'FARMER',
                actorType: 'CUSTOMER',
                role: 'FARMER_CUSTOMER',
                displayName: String(resolvedCustomerName || m.farmer_code || 'Farmer'),
                organizationId: String(m.organization_id),
                dairyName,
                dairyCode: dairyCode ? String(dairyCode) : null,
                dairyAddress: dairyAddress ? String(dairyAddress) : null,
                centerId: m.center_id ? String(m.center_id) : null,
                centerName: centerName ? String(centerName) : null,
                centerCode: m.resolved_center_code ? String(m.resolved_center_code) : null,
                tenantCustomerId: String(m.tenant_customer_id),
                globalCustomerId: memGlobalCustId,
                farmerCode: m.farmer_code ? String(m.farmer_code) : null,
                membershipStatus: memStatus,
                isSelectable: memStatus === 'APPROVED',
                permissions: memStatus === 'APPROVED' ? getDefaultPermissionsForRole('FARMER_CUSTOMER') : [],
            };
            if (memStatus === 'APPROVED') {
                approvedFarmerContexts.push(ctx);
            }
            else if (memStatus === 'PENDING_APPROVAL') {
                pendingFarmerContexts.push(ctx);
            }
            else {
                blockedFarmerContexts.push(ctx);
            }
        }
        // 2b. Discover ALL Milk Buyer memberships linked to the canonical global_customer_identities
        const buyerMembershipRowsRes = await db.query(`SELECT
         bm.id, bm.global_customer_id, bm.organization_id, bm.display_name,
         bm.membership_status, bm.revoked_at,
         o.name AS org_name, o.code AS org_code, o.status AS org_status,
         o.address_line1 AS org_address
       FROM customer_buyer_memberships bm
       JOIN global_customer_identities g ON g.id = bm.global_customer_id
       LEFT JOIN organizations o ON o.id = bm.organization_id
       WHERE g.normalized_mobile_number = $1 OR g.normalized_mobile_number = $2
       ORDER BY
         CASE WHEN bm.membership_status = 'ACTIVE' THEN 1
              WHEN bm.membership_status = 'PENDING_APPROVAL' THEN 2
              ELSE 3 END,
         bm.created_at ASC;`, [e164, clean10]);
        const activeBuyerContexts = [];
        const pendingBuyerContexts = [];
        const blockedBuyerContexts = [];
        for (const bm of buyerMembershipRowsRes.rows) {
            const orgStatus = String(bm.org_status || '').trim().toUpperCase();
            const orgActive = orgStatus === 'ACTIVE';
            if (!orgActive) {
                suspendedOrgCount += 1;
                continue;
            }
            const memStatus = bm.revoked_at != null
                ? 'REVOKED'
                : String(bm.membership_status || 'PENDING_APPROVAL').trim().toUpperCase();
            const isSelectable = memStatus === 'ACTIVE';
            const memGlobalCustId = String(bm.global_customer_id || globalCustomerId || '');
            const buyerCtx = {
                contextId: `buyer:${bm.organization_id}:${bm.id}`,
                contextType: 'BUYER',
                actorType: 'CUSTOMER',
                role: 'MILK_BUYER',
                displayName: String(bm.display_name || 'Milk Buyer'),
                organizationId: String(bm.organization_id),
                dairyName: bm.org_name ? String(bm.org_name) : null,
                dairyCode: bm.org_code ? String(bm.org_code) : null,
                dairyAddress: bm.org_address ? String(bm.org_address) : null,
                centerId: null,
                centerName: null,
                buyerMembershipId: String(bm.id),
                globalCustomerId: memGlobalCustId,
                membershipStatus: memStatus,
                isSelectable,
                permissions: isSelectable ? getDefaultPermissionsForRole('MILK_BUYER') : [],
            };
            if (memStatus === 'ACTIVE') {
                activeBuyerContexts.push(buyerCtx);
            }
            else if (memStatus === 'PENDING_APPROVAL') {
                pendingBuyerContexts.push(buyerCtx);
            }
            else {
                blockedBuyerContexts.push(buyerCtx);
            }
        }
        const selectableContexts = [
            ...approvedFarmerContexts,
            ...activeStaffContexts,
            ...activeBuyerContexts,
        ];
        // 3. Enforce hard post-OTP safety rejections before issuing person identity / contexts
        if (selectableContexts.length === 0 &&
            pendingFarmerContexts.length === 0 &&
            blockedFarmerContexts.length === 0 &&
            pendingBuyerContexts.length === 0 &&
            blockedBuyerContexts.length === 0) {
            if (hasPlatformAdminAccount) {
                throw new ForbiddenError('Super Admin and Platform Operator accounts are restricted to the dedicated Admin Portal.', 'PORTAL_ROLE_FORBIDDEN');
            }
            if (suspendedOrgCount > 0 && inactiveStaffCount === 0) {
                throw new ForbiddenError('Your assigned dairy cooperative is currently inactive or suspended.', 'ORG_SUSPENDED');
            }
            if (inactiveStaffCount > 0 || suspendedOrgCount > 0) {
                throw new ForbiddenError('Your dairy staff account is inactive or suspended. Please contact your Dairy Administrator.', 'ACCOUNT_SUSPENDED');
            }
        }
        // 4. For pure unregistered guest users, ensure global_customer_identities row for registration flow
        if (selectableContexts.length === 0 &&
            pendingFarmerContexts.length === 0 &&
            blockedFarmerContexts.length === 0 &&
            pendingBuyerContexts.length === 0 &&
            blockedBuyerContexts.length === 0 &&
            !globalCustomerId) {
            const createdIdentity = await membershipRepo.createGlobalIdentity(e164);
            globalCustomerId = createdIdentity.id;
        }
        // 5. Ensure single canonical person identity (links to existing globalCustomerId without duplicating)
        const personIdentity = await personalDeviceService.ensurePersonIdentity({
            phone: e164,
            globalCustomerId,
            markAuthenticated: params.markAuthenticated,
        });
        // 6. Compute authoritative Context Routing Matrix
        let routingDecision;
        let autoSelectedContext = null;
        let contexts = [];
        if (selectableContexts.length === 1) {
            autoSelectedContext = selectableContexts[0];
            contexts = [autoSelectedContext];
            if (autoSelectedContext.contextType === 'FARMER') {
                routingDecision = 'DIRECT_FARMER_DASHBOARD';
            }
            else if (autoSelectedContext.contextType === 'STAFF') {
                routingDecision = 'DIRECT_STAFF_DASHBOARD';
            }
            else {
                routingDecision = 'DIRECT_BUYER_DASHBOARD';
            }
        }
        else if (selectableContexts.length > 1) {
            if (approvedFarmerContexts.length > 1 &&
                activeStaffContexts.length === 0 &&
                activeBuyerContexts.length === 0) {
                routingDecision = 'CUSTOMER_SELECT_DAIRY';
                contexts = approvedFarmerContexts;
            }
            else if (activeStaffContexts.length > 1 &&
                approvedFarmerContexts.length === 0 &&
                activeBuyerContexts.length === 0) {
                routingDecision = 'STAFF_DAIRY_SELECT';
                contexts = activeStaffContexts;
            }
            else {
                routingDecision = 'CONTEXT_CHOOSER';
                contexts = selectableContexts;
            }
        }
        else if (pendingFarmerContexts.length > 0) {
            routingDecision = 'CUSTOMER_PENDING_APPROVAL';
            autoSelectedContext = pendingFarmerContexts[0];
            contexts = pendingFarmerContexts;
        }
        else if (blockedFarmerContexts.length > 0) {
            routingDecision = 'CUSTOMER_MEMBERSHIP_BLOCKED';
            autoSelectedContext = blockedFarmerContexts[0];
            contexts = blockedFarmerContexts;
        }
        else if (pendingBuyerContexts.length > 0) {
            routingDecision = 'CUSTOMER_PENDING_APPROVAL';
            autoSelectedContext = pendingBuyerContexts[0];
            contexts = pendingBuyerContexts;
        }
        else if (blockedBuyerContexts.length > 0) {
            routingDecision = 'CUSTOMER_MEMBERSHIP_BLOCKED';
            autoSelectedContext = blockedBuyerContexts[0];
            contexts = blockedBuyerContexts;
        }
        else {
            routingDecision = 'CUSTOMER_DAIRY_DISCOVERY';
            autoSelectedContext = {
                contextId: 'guest:discovery',
                contextType: 'FARMER',
                actorType: 'CUSTOMER',
                role: 'GUEST_FARMER',
                displayName: 'New Farmer Registration',
                organizationId: null,
                dairyName: null,
                dairyCode: null,
                centerId: null,
                centerName: null,
                globalCustomerId: personIdentity.globalCustomerId || globalCustomerId || undefined,
                membershipStatus: 'UNREGISTERED',
                isSelectable: true,
            };
            contexts = [autoSelectedContext];
        }
        return {
            personId: personIdentity.personId,
            phoneE164: e164,
            clean10,
            globalCustomerId: personIdentity.globalCustomerId || globalCustomerId,
            routingDecision,
            contexts,
            selectableContexts,
            autoSelectedContext,
            pendingFarmerContexts,
            blockedFarmerContexts,
            pendingBuyerContexts,
            blockedBuyerContexts,
            allMemberships: serializedMemberships,
            blockedReasons: {
                hasPlatformAdminAccount,
                inactiveStaffCount,
                suspendedOrgCount,
            },
        };
    }
    signUnifiedProofToken(params) {
        return tokenServiceInstance.signToken({
            userId: `person:${params.personId}`,
            personId: params.personId,
            globalCustomerId: params.globalCustomerId || undefined,
            phoneNumber: params.phoneE164,
            role: 'UNIFIED_AUTH_PROOF',
            actorType: 'CUSTOMER',
            tokenType: 'unified_proof',
            mobileDeviceId: params.mobileDeviceId,
            mobileDeviceSlot: params.mobileDeviceSlot,
            mobileSessionVersion: params.mobileSessionVersion,
        }, 15 * 60);
    }
    signDeviceRecoveryToken(params) {
        return tokenServiceInstance.signToken({
            userId: `recovery:${params.personId}`,
            personId: params.personId,
            phoneNumber: params.phoneE164,
            role: 'DEVICE_RECOVERY_ONLY',
            actorType: 'CUSTOMER',
            tokenType: 'device_recovery',
            purpose: 'DEVICE_RECOVERY',
        }, 10 * 60);
    }
    /**
     * Resolves a verified context server-side by contextId (rejecting any client spoofing attempts)
     * and issues personal-device-bound access + refresh JWTs.
     */
    async selectContextAndIssueSession(params) {
        const resolution = await this.resolveContextsForVerifiedPhone({
            phone: params.phone,
            markAuthenticated: true,
        });
        const cleanContextId = String(params.contextId || '').trim();
        if (!cleanContextId) {
            throw new BadRequestError('A server-authorized contextId is required.', 'CONTEXT_ID_REQUIRED');
        }
        const candidates = [
            ...resolution.selectableContexts,
            ...resolution.pendingFarmerContexts,
            ...(resolution.routingDecision === 'CUSTOMER_DAIRY_DISCOVERY' ? resolution.contexts : []),
        ];
        const matched = candidates.find((c) => c.contextId === cleanContextId);
        if (!matched) {
            const blockedMatch = resolution.blockedFarmerContexts.find((c) => c.contextId === cleanContextId);
            if (blockedMatch) {
                throw new ForbiddenError(`Your dairy membership status is ${blockedMatch.membershipStatus}. Contact your dairy administrator.`, 'CUSTOMER_MEMBERSHIP_BLOCKED');
            }
            const blockedBuyerMatch = resolution.blockedBuyerContexts.find((c) => c.contextId === cleanContextId);
            if (blockedBuyerMatch) {
                throw new ForbiddenError(`Your Milk Buyer membership status is ${blockedBuyerMatch.membershipStatus}. Contact your dairy administrator.`, 'BUYER_MEMBERSHIP_BLOCKED');
            }
            throw new ForbiddenError('Selected organization or role context is not authorized for this verified mobile number.', 'UNAUTHORIZED_CONTEXT');
        }
        // Reject explicit role/organization/actorType spoofing attempts instead of silently accepting
        if (params.claimedRole &&
            params.claimedRole.trim().toUpperCase() !== matched.role.toUpperCase()) {
            throw new ForbiddenError('Client-supplied role does not match authoritative server context.', 'UNAUTHORIZED_CONTEXT');
        }
        if (params.claimedOrganizationId &&
            matched.organizationId &&
            params.claimedOrganizationId.trim().toLowerCase() !== matched.organizationId.toLowerCase()) {
            throw new ForbiddenError('Client-supplied organization does not match authoritative server context.', 'UNAUTHORIZED_CONTEXT');
        }
        if (params.claimedActorType &&
            params.claimedActorType.trim().toUpperCase() !== matched.actorType) {
            throw new ForbiddenError('Client-supplied actorType does not match authoritative server context.', 'UNAUTHORIZED_CONTEXT');
        }
        return this.issueSessionForResolvedContext({
            resolution,
            context: matched,
            deviceRegistration: params.deviceRegistration,
        });
    }
    async issueSessionForResolvedContext(params) {
        const { resolution, context, deviceRegistration } = params;
        const mobileDeviceId = deviceRegistration.device.id;
        const mobileDeviceSlot = deviceRegistration.slot;
        const mobileSessionVersion = deviceRegistration.sessionVersion;
        // Case 1: Unregistered guest farmer -> Dairy Discovery / Registration
        if (context.role === 'GUEST_FARMER') {
            const guestToken = tokenServiceInstance.signToken({
                userId: `unregistered:${resolution.phoneE164}`,
                globalCustomerId: resolution.globalCustomerId || undefined,
                personId: resolution.personId,
                phoneNumber: resolution.phoneE164,
                role: 'GUEST_FARMER',
                actorType: 'CUSTOMER',
                tokenType: 'access',
                mobileDeviceId,
                mobileDeviceSlot,
                mobileSessionVersion,
            }, 3600);
            const guestClaims = tokenServiceInstance.verifyToken(guestToken);
            await personalDeviceService.recordIssuedMobileSessionTokens({
                personId: resolution.personId,
                mobileDeviceId,
                actorType: 'CUSTOMER',
                organizationId: null,
                role: 'GUEST_FARMER',
                tokens: [{ jti: guestClaims.jti, tokenType: 'access', exp: guestClaims.exp }],
            });
            return {
                accessToken: guestToken,
                refreshToken: guestToken,
                token: guestToken,
                expiresIn: 3600,
                actorType: 'CUSTOMER',
                role: 'GUEST_FARMER',
                isRegistered: false,
                personId: resolution.personId,
                globalCustomerId: resolution.globalCustomerId,
                mobileDeviceId,
                mobileDeviceSlot,
                selectedContext: { ...context, permissions: [] },
                memberships: [],
                permissions: [],
                user: {
                    id: resolution.globalCustomerId || resolution.personId,
                    globalCustomerId: resolution.globalCustomerId,
                    mobileNumber: resolution.phoneE164,
                    status: 'UNREGISTERED',
                    actorType: 'CUSTOMER',
                    role: 'GUEST_FARMER',
                    permissions: [],
                    selectedDairyId: null,
                    customerProfile: null,
                    personId: resolution.personId,
                    mobileDeviceId,
                    mobileDeviceSlot,
                },
                customer: {
                    id: resolution.globalCustomerId || resolution.personId,
                    mobileNumber: resolution.phoneE164,
                    registrationStatus: 'UNREGISTERED',
                },
                device: deviceRegistration.device,
                activeDevices: deviceRegistration.activeDevices,
                unreadAlertsCount: deviceRegistration.unreadAlertsCount,
            };
        }
        // Case 2: Approved or Pending Farmer context
        if (context.contextType === 'FARMER') {
            const tenantCustomerId = context.tenantCustomerId;
            const accessToken = tokenServiceInstance.signToken({
                userId: tenantCustomerId,
                organizationId: context.organizationId || undefined,
                centerId: context.centerId || undefined,
                globalCustomerId: context.globalCustomerId || resolution.globalCustomerId || undefined,
                personId: resolution.personId,
                phoneNumber: resolution.phoneE164,
                fullName: context.displayName,
                role: 'FARMER_CUSTOMER',
                actorType: 'CUSTOMER',
                tokenType: 'access',
                mobileDeviceId,
                mobileDeviceSlot,
                mobileSessionVersion,
            }, 86400);
            const refreshToken = tokenServiceInstance.signToken({
                userId: tenantCustomerId,
                organizationId: context.organizationId || undefined,
                centerId: context.centerId || undefined,
                globalCustomerId: context.globalCustomerId || resolution.globalCustomerId || undefined,
                personId: resolution.personId,
                phoneNumber: resolution.phoneE164,
                fullName: context.displayName,
                role: 'FARMER_CUSTOMER',
                actorType: 'CUSTOMER',
                tokenType: 'refresh',
                mobileDeviceId,
                mobileDeviceSlot,
                mobileSessionVersion,
            }, 30 * 86400);
            const accessClaims = tokenServiceInstance.verifyToken(accessToken);
            const refreshClaims = tokenServiceInstance.verifyToken(refreshToken);
            await personalDeviceService.recordIssuedMobileSessionTokens({
                personId: resolution.personId,
                mobileDeviceId,
                actorType: 'CUSTOMER',
                organizationId: context.organizationId,
                role: 'FARMER_CUSTOMER',
                tokens: [
                    { jti: accessClaims.jti, tokenType: 'access', exp: accessClaims.exp },
                    { jti: refreshClaims.jti, tokenType: 'refresh', exp: refreshClaims.exp },
                ],
            });
            const memStatus = (context.membershipStatus || 'APPROVED');
            const farmerPermissions = memStatus === 'APPROVED' ? getDefaultPermissionsForRole('FARMER_CUSTOMER') : [];
            return {
                accessToken,
                refreshToken,
                token: accessToken,
                expiresIn: 86400,
                actorType: 'CUSTOMER',
                role: 'FARMER_CUSTOMER',
                isRegistered: true,
                personId: resolution.personId,
                globalCustomerId: context.globalCustomerId || resolution.globalCustomerId,
                mobileDeviceId,
                mobileDeviceSlot,
                permissions: farmerPermissions,
                selectedContext: {
                    ...context,
                    permissions: farmerPermissions,
                },
                memberships: resolution.allMemberships,
                user: {
                    id: tenantCustomerId,
                    globalCustomerId: context.globalCustomerId || resolution.globalCustomerId,
                    mobileNumber: resolution.phoneE164,
                    status: memStatus,
                    actorType: 'CUSTOMER',
                    role: 'FARMER_CUSTOMER',
                    permissions: farmerPermissions,
                    fullName: context.displayName,
                    selectedDairyId: context.organizationId,
                    selectedDairyName: context.dairyName,
                    centerId: context.centerId,
                    centerName: context.centerName,
                    personId: resolution.personId,
                    mobileDeviceId,
                    mobileDeviceSlot,
                    customerProfile: {
                        name: context.displayName,
                        dairyName: context.dairyName,
                        village: context.dairyAddress || undefined,
                    },
                },
                customer: {
                    id: tenantCustomerId,
                    farmerCode: context.farmerCode || undefined,
                    fullName: context.displayName,
                    mobileNumber: resolution.phoneE164,
                    dairyId: context.organizationId,
                    dairyName: context.dairyName,
                    centerId: context.centerId,
                    centerName: context.centerName,
                    registrationStatus: memStatus,
                },
                device: deviceRegistration.device,
                activeDevices: deviceRegistration.activeDevices,
                unreadAlertsCount: deviceRegistration.unreadAlertsCount,
            };
        }
        // Case 2b: Active Milk Buyer context (strictly isolated from Farmer & Staff)
        if (context.contextType === 'BUYER') {
            const buyerMembershipId = context.buyerMembershipId;
            const dairyId = context.organizationId;
            const buyerGlobalCustomerId = context.globalCustomerId || resolution.globalCustomerId || undefined;
            const buyerPermissions = getDefaultPermissionsForRole('MILK_BUYER');
            const accessToken = tokenServiceInstance.signToken({
                userId: buyerMembershipId,
                buyerMembershipId,
                organizationId: dairyId,
                globalCustomerId: buyerGlobalCustomerId,
                personId: resolution.personId,
                phoneNumber: resolution.phoneE164,
                fullName: context.displayName,
                role: 'MILK_BUYER',
                actorType: 'CUSTOMER',
                tokenType: 'access',
                mobileDeviceId,
                mobileDeviceSlot,
                mobileSessionVersion,
            }, 86400);
            const refreshToken = tokenServiceInstance.signToken({
                userId: buyerMembershipId,
                buyerMembershipId,
                organizationId: dairyId,
                globalCustomerId: buyerGlobalCustomerId,
                personId: resolution.personId,
                phoneNumber: resolution.phoneE164,
                fullName: context.displayName,
                role: 'MILK_BUYER',
                actorType: 'CUSTOMER',
                tokenType: 'refresh',
                mobileDeviceId,
                mobileDeviceSlot,
                mobileSessionVersion,
            }, 30 * 86400);
            const accessClaims = tokenServiceInstance.verifyToken(accessToken);
            const refreshClaims = tokenServiceInstance.verifyToken(refreshToken);
            await personalDeviceService.recordIssuedMobileSessionTokens({
                personId: resolution.personId,
                mobileDeviceId,
                actorType: 'CUSTOMER',
                organizationId: dairyId,
                role: 'MILK_BUYER',
                tokens: [
                    { jti: accessClaims.jti, tokenType: 'access', exp: accessClaims.exp },
                    { jti: refreshClaims.jti, tokenType: 'refresh', exp: refreshClaims.exp },
                ],
            });
            const memStatus = String(context.membershipStatus || 'ACTIVE').toUpperCase();
            return {
                accessToken,
                refreshToken,
                token: accessToken,
                expiresIn: 86400,
                actorType: 'CUSTOMER',
                role: 'MILK_BUYER',
                isRegistered: true,
                personId: resolution.personId,
                globalCustomerId: buyerGlobalCustomerId || null,
                buyerMembershipId,
                mobileDeviceId,
                mobileDeviceSlot,
                permissions: buyerPermissions,
                selectedContext: {
                    ...context,
                    permissions: buyerPermissions,
                },
                memberships: resolution.allMemberships,
                user: {
                    id: buyerMembershipId,
                    buyerMembershipId,
                    globalCustomerId: buyerGlobalCustomerId || null,
                    mobileNumber: resolution.phoneE164,
                    status: memStatus,
                    actorType: 'CUSTOMER',
                    role: 'MILK_BUYER',
                    permissions: buyerPermissions,
                    fullName: context.displayName,
                    selectedDairyId: dairyId,
                    selectedDairyName: context.dairyName,
                    dairyCode: context.dairyCode,
                    personId: resolution.personId,
                    mobileDeviceId,
                    mobileDeviceSlot,
                },
                buyer: {
                    id: buyerMembershipId,
                    buyerMembershipId,
                    displayName: context.displayName,
                    mobileNumber: resolution.phoneE164,
                    dairyId,
                    dairyName: context.dairyName,
                    dairyCode: context.dairyCode,
                    membershipStatus: memStatus,
                },
                device: deviceRegistration.device,
                activeDevices: deviceRegistration.activeDevices,
                unreadAlertsCount: deviceRegistration.unreadAlertsCount,
            };
        }
        // Case 3: Authorized Dairy Staff context
        const staffUserId = context.staffUserId;
        const dairyId = context.organizationId;
        const permSummary = await permissionService.getUserEffectivePermissions({
            userId: staffUserId,
            organizationId: dairyId,
            role: context.role,
        });
        const amcEntitlement = await amcEntitlementService.getDairyEntitlement(dairyId);
        if (amcEntitlement && amcEntitlement.dairyAdminAccess === 'BLOCKED') {
            throw new ForbiddenError(amcEntitlement.warningBanner ||
                'Dairy Staff access is blocked due to AMC or organization status.', 'AMC_ACCESS_BLOCKED');
        }
        let timeCtx = null;
        try {
            timeCtx = await getAuthoritativeServerTimeContext({
                organizationId: dairyId,
                centerId: context.centerId || undefined,
            });
        }
        catch (tErr) {
            logger.warn({ dairyId, err: tErr?.message }, 'Server time context lookup skipped for unified staff login');
        }
        const accessToken = tokenServiceInstance.signToken({
            userId: staffUserId,
            organizationId: dairyId,
            ...(context.centerId ? { centerId: context.centerId } : {}),
            personId: resolution.personId,
            phoneNumber: resolution.phoneE164,
            fullName: context.displayName,
            role: context.role,
            actorType: 'STAFF',
            tokenType: 'access',
            mobileDeviceId,
            mobileDeviceSlot,
            mobileSessionVersion,
        }, 24 * 3600);
        const refreshToken = tokenServiceInstance.signToken({
            userId: staffUserId,
            organizationId: dairyId,
            ...(context.centerId ? { centerId: context.centerId } : {}),
            personId: resolution.personId,
            phoneNumber: resolution.phoneE164,
            fullName: context.displayName,
            role: context.role,
            actorType: 'STAFF',
            tokenType: 'refresh',
            mobileDeviceId,
            mobileDeviceSlot,
            mobileSessionVersion,
        }, 30 * 86400);
        const accessClaims = tokenServiceInstance.verifyToken(accessToken);
        const refreshClaims = tokenServiceInstance.verifyToken(refreshToken);
        await personalDeviceService.recordIssuedMobileSessionTokens({
            personId: resolution.personId,
            mobileDeviceId,
            actorType: 'STAFF',
            organizationId: dairyId,
            role: context.role,
            tokens: [
                { jti: accessClaims.jti, tokenType: 'access', exp: accessClaims.exp },
                { jti: refreshClaims.jti, tokenType: 'refresh', exp: refreshClaims.exp },
            ],
        });
        const contextWithPerms = {
            ...context,
            permissions: permSummary.effectivePermissions,
        };
        return {
            accessToken,
            refreshToken,
            token: accessToken,
            expiresIn: 24 * 3600,
            actorType: 'STAFF',
            role: context.role,
            isRegistered: true,
            personId: resolution.personId,
            globalCustomerId: resolution.globalCustomerId,
            mobileDeviceId,
            mobileDeviceSlot,
            selectedContext: contextWithPerms,
            memberships: resolution.allMemberships,
            serverTime: timeCtx?.serverTime,
            timezone: timeCtx?.timezone,
            businessDate: timeCtx?.businessDate,
            shift: timeCtx?.shift,
            isCollectionOpen: timeCtx?.isCollectionOpen,
            nextWindowLabel: timeCtx?.nextWindowLabel,
            amcEntitlement,
            user: {
                id: staffUserId,
                phone: resolution.phoneE164,
                mobileNumber: resolution.phoneE164,
                role: context.role,
                actorType: 'STAFF',
                name: context.displayName,
                fullName: context.displayName,
                status: 'APPROVED',
                isPrimaryAdmin: context.role === 'PRIMARY_DAIRY_ADMIN' || context.role === 'DAIRY_OWNER',
                permissions: permSummary.effectivePermissions,
                dairyId,
                dairyName: context.dairyName,
                dairyCode: context.dairyCode,
                selectedDairyId: dairyId,
                selectedDairyName: context.dairyName,
                centerId: context.centerId || undefined,
                centerName: context.centerName || undefined,
                centerCode: context.centerCode || undefined,
                centerIds: context.centerIds || [],
                personId: resolution.personId,
                mobileDeviceId,
                mobileDeviceSlot,
            },
            staff: {
                id: staffUserId,
                role: context.role,
                fullName: context.displayName,
                organizationId: dairyId,
                dairyName: context.dairyName,
                dairyCode: context.dairyCode,
                centerId: context.centerId || undefined,
                centerName: context.centerName || undefined,
                centerIds: context.centerIds || [],
                permissions: permSummary.effectivePermissions,
            },
            device: deviceRegistration.device,
            activeDevices: deviceRegistration.activeDevices,
            unreadAlertsCount: deviceRegistration.unreadAlertsCount,
        };
    }
}
export const unifiedAccountResolutionService = new UnifiedAccountResolutionService();
export function verifyDeviceInstallationPayload(raw) {
    if (!raw || typeof raw !== 'object')
        return null;
    const obj = raw;
    if (!obj.installationId && !obj.deviceCredential)
        return null;
    return {
        installationId: String(obj.installationId || ''),
        deviceCredential: String(obj.deviceCredential || ''),
        publicKey: typeof obj.publicKey === 'string' ? obj.publicKey : undefined,
        deviceName: typeof obj.deviceName === 'string' ? obj.deviceName : undefined,
        deviceModel: typeof obj.deviceModel === 'string' ? obj.deviceModel : undefined,
        platform: typeof obj.platform === 'string' ? obj.platform : undefined,
        osVersion: typeof obj.osVersion === 'string' ? obj.osVersion : undefined,
        appVersion: typeof obj.appVersion === 'string' ? obj.appVersion : undefined,
    };
}
//# sourceMappingURL=UnifiedAccountResolutionService.js.map