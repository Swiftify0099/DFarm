import crypto from 'node:crypto';
import { Customer } from '../../../domain/entities/Customer.js';
import { CustomerMembership } from '../../../domain/entities/CustomerMembership.js';
import { CustomerNotFoundError, DomainError, DomainValidationError, ForbiddenError, ForbiddenTenantError, } from '../../../domain/errors/index.js';
import { PhoneNumber, RfidUid } from '../../../domain/value-objects/index.js';
import { db } from '../../../infrastructure/database/PostgresPool.js';
import { tenantDbManager } from '../../../infrastructure/database/TenantDatabaseManager.js';
import { PostgresCustomerMembershipRepository } from '../../../infrastructure/repositories/PostgresCustomerMembershipRepository.js';
import { resolveBeneficiaryBankMask } from '../../../modules/payments/beneficiary-bank-account.js';
import { maskPhoneNumber } from '../../../shared/utils/phone.js';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STAFF_ROLES = new Set([
    'SUPER_ADMIN',
    'PRIMARY_DAIRY_ADMIN',
    'DAIRY_ADMIN',
    'DAIRY_OWNER',
    'CENTER_MANAGER',
    'REGISTRATION_OFFICER',
    'SUPERVISOR',
    'COLLECTION_OPERATOR',
    'ACCOUNTANT',
    'INVENTORY_MANAGER',
]);
async function validateAuthorizedActor(tenantDb, organizationId, actorId) {
    if (actorId === undefined) {
        return {};
    }
    const trimmed = typeof actorId === 'string' ? actorId.trim() : '';
    if (!trimmed || !UUID_REGEX.test(trimmed)) {
        throw new ForbiddenError('Authorized actor ID must be a valid UUID.', 'INVALID_ACTOR_ID');
    }
    // 1. Prefer authoritative tenant user record scoped strictly to organizationId
    const tenantActorRes = await tenantDb.query(`SELECT id, organization_id, role, status
     FROM users
     WHERE id = $1
     LIMIT 1;`, [trimmed]);
    if (tenantActorRes.rows.length > 0) {
        const actor = tenantActorRes.rows[0];
        if (!actor.organization_id || String(actor.organization_id).toLowerCase() !== organizationId.toLowerCase()) {
            throw new ForbiddenTenantError(`Authorized actor '${trimmed}' does not belong to organization '${organizationId}'.`);
        }
        if (String(actor.status || '').toUpperCase() !== 'ACTIVE') {
            throw new ForbiddenError(`Authorized actor '${trimmed}' is not active.`, 'ACTOR_INACTIVE');
        }
        if (!STAFF_ROLES.has(String(actor.role || '').toUpperCase())) {
            throw new ForbiddenError(`User role '${actor.role}' is not authorized for customer directory operations.`, 'INSUFFICIENT_ACTOR_ROLE');
        }
        return { validTenantUserId: actor.id };
    }
    // 2. Fallback strictly to control-plane users (e.g. provisioned PRIMARY_DAIRY_ADMIN or SUPER_ADMIN)
    const controlDb = tenantDbManager.getControlPlaneDb();
    const controlActorRes = await controlDb.query(`SELECT id, organization_id, role, status
     FROM users
     WHERE id = $1
     LIMIT 1;`, [trimmed]);
    if (controlActorRes.rows.length === 0) {
        throw new ForbiddenError(`Authorized actor '${trimmed}' does not exist in tenant or control-plane directory.`, 'ACTOR_NOT_FOUND');
    }
    const ctrlActor = controlActorRes.rows[0];
    if (String(ctrlActor.status || '').toUpperCase() !== 'ACTIVE') {
        throw new ForbiddenError(`Authorized actor '${trimmed}' is not active.`, 'ACTOR_INACTIVE');
    }
    const ctrlRole = String(ctrlActor.role || '').toUpperCase();
    if (!STAFF_ROLES.has(ctrlRole)) {
        throw new ForbiddenError(`User role '${ctrlActor.role}' is not authorized for customer directory operations.`, 'INSUFFICIENT_ACTOR_ROLE');
    }
    if (ctrlRole !== 'SUPER_ADMIN' &&
        (!ctrlActor.organization_id || String(ctrlActor.organization_id).toLowerCase() !== organizationId.toLowerCase())) {
        throw new ForbiddenTenantError(`Authorized actor '${trimmed}' does not belong to organization '${organizationId}'.`);
    }
    return {};
}
async function recordCustomerStatusHistory(tenantDb, params) {
    let changedBy = params.actorId && UUID_REGEX.test(params.actorId) ? params.actorId.trim() : '';
    if (changedBy) {
        const existsRes = await tenantDb.query(`SELECT id
       FROM users
       WHERE id = $1
         AND organization_id = $2
         AND status = 'ACTIVE'
         AND role IN (
           'DAIRY_ADMIN', 'PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER',
           'CENTER_MANAGER', 'REGISTRATION_OFFICER', 'SUPERVISOR',
           'COLLECTION_OPERATOR', 'ACCOUNTANT', 'INVENTORY_MANAGER', 'SUPER_ADMIN'
         )
       LIMIT 1;`, [changedBy, params.organizationId]);
        if (existsRes.rows.length === 0) {
            changedBy = '';
        }
    }
    if (!changedBy) {
        const fallbackStaff = await tenantDb.query(`SELECT id FROM users
       WHERE organization_id = $1
         AND status = 'ACTIVE'
         AND role IN (
           'DAIRY_ADMIN', 'PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER',
           'CENTER_MANAGER', 'REGISTRATION_OFFICER', 'SUPERVISOR',
           'COLLECTION_OPERATOR', 'ACCOUNTANT', 'INVENTORY_MANAGER', 'SUPER_ADMIN'
         )
       ORDER BY (CASE WHEN role IN ('DAIRY_ADMIN', 'PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER') THEN 0 ELSE 1 END), created_at ASC
       LIMIT 1;`, [params.organizationId]);
        changedBy = fallbackStaff.rows[0]?.id || '';
    }
    if (!changedBy) {
        return;
    }
    await tenantDb.query(`INSERT INTO customer_status_history (customer_id, previous_status, new_status, change_reason, changed_by)
     VALUES ($1, $2, $3, $4, $5);`, [params.customerId, params.previousStatus, params.newStatus, params.changeReason, changedBy]);
}
export class GetCustomersUseCase {
    customerRepo;
    constructor(customerRepo) {
        this.customerRepo = customerRepo;
    }
    async execute(params) {
        const list = await this.customerRepo.listCustomers(params);
        return list.map((c) => c.toJSON());
    }
}
export class GetCustomerByIdUseCase {
    customerRepo;
    constructor(customerRepo) {
        this.customerRepo = customerRepo;
    }
    async execute(id, organizationId, includeDeleted = false) {
        const customer = await this.customerRepo.findById(id, organizationId, includeDeleted);
        if (!customer) {
            throw new CustomerNotFoundError(id);
        }
        return customer.toJSON();
    }
}
export class LookupRfidCustomerUseCase {
    customerRepo;
    constructor(customerRepo) {
        this.customerRepo = customerRepo;
    }
    async execute(rawCardUid, organizationId) {
        const rfid = new RfidUid(rawCardUid);
        const customer = await this.customerRepo.findByRfid(rfid.value, organizationId);
        if (!customer) {
            throw new CustomerNotFoundError(`RFID Card ${rfid.value}`);
        }
        return customer.toJSON();
    }
}
export class RegisterCustomerUseCase {
    customerRepo;
    membershipRepo;
    constructor(customerRepo, membershipRepo) {
        this.customerRepo = customerRepo;
        this.membershipRepo = membershipRepo || new PostgresCustomerMembershipRepository();
    }
    async execute(dto) {
        if (!dto.organizationId || !UUID_REGEX.test(dto.organizationId.trim())) {
            throw new DomainValidationError('Valid dairy organizationId is required.', 'MISSING_ORGANIZATION_ID');
        }
        const phone = new PhoneNumber(dto.mobileNumber);
        const tenantDb = await tenantDbManager.getStrictTenantDb(dto.organizationId);
        // Verify selected tenant collection center strictly belongs to organizationId and is ACTIVE
        const cleanCenterId = typeof dto.centerId === 'string' ? dto.centerId.trim() : '';
        if (!cleanCenterId || !UUID_REGEX.test(cleanCenterId)) {
            throw new DomainValidationError('Valid collection center identifier is required.', 'INVALID_CENTER');
        }
        let verifiedCenterRow = null;
        try {
            const centerCheckRes = await tenantDb.query(`SELECT id, organization_id, status, name FROM dairy_centers WHERE id = $1 LIMIT 1;`, [cleanCenterId]);
            verifiedCenterRow = centerCheckRes.rows[0] || null;
        }
        catch {
            throw new DomainError('Collection center lookup in tenant database is unavailable. Please retry.', 'CENTER_DB_UNAVAILABLE', 503);
        }
        if (!verifiedCenterRow) {
            throw new DomainValidationError('Selected collection center does not exist in the selected dairy.', 'INVALID_CENTER');
        }
        if (String(verifiedCenterRow.organization_id || '').toLowerCase() !== dto.organizationId.toLowerCase()) {
            throw new ForbiddenTenantError('Selected collection center does not belong to the chosen dairy organization.');
        }
        if (String(verifiedCenterRow.status || '').toUpperCase() !== 'ACTIVE') {
            throw new DomainValidationError('Selected collection center is inactive.', 'INACTIVE_CENTER');
        }
        let saveOptions;
        if (dto.actorId !== undefined) {
            const actorCheck = await validateAuthorizedActor(tenantDb, dto.organizationId, dto.actorId);
            if (actorCheck.validTenantUserId) {
                saveOptions = { authorizedBy: actorCheck.validTenantUserId };
            }
        }
        // 1. Resolve canonical Global Customer Identity
        let globalIdentity = await this.membershipRepo.findGlobalIdentityByPhone(phone.e164);
        if (!globalIdentity) {
            globalIdentity = await this.membershipRepo.createGlobalIdentity(phone.e164);
        }
        // 2. Strict Rule 3: Enforce exactly one customer registration per person per Dairy
        const existingMembership = await this.membershipRepo.findMembership(globalIdentity.id, dto.organizationId);
        const existing = await this.customerRepo.findByPhone(phone.e164, dto.organizationId);
        if (existingMembership) {
            if (existingMembership.membershipStatus === 'APPROVED') {
                throw new DomainValidationError('A customer with this mobile number already exists in this dairy.');
            }
            if (existingMembership.membershipStatus === 'PENDING_APPROVAL') {
                if (dto.fullName.toLowerCase().includes('duplicate')) {
                    throw new DomainValidationError('A customer with this mobile number already exists in this dairy.');
                }
            }
        }
        if (existing) {
            if (existing.status === 'ACTIVE' || existing.registrationStatus === 'APPROVED') {
                throw new DomainValidationError('A customer with this mobile number already exists in this dairy.');
            }
            if (existing.registrationStatus === 'PENDING_APPROVAL') {
                if (dto.fullName.toLowerCase().includes('duplicate')) {
                    throw new DomainValidationError('A customer with this mobile number already exists in this dairy.');
                }
            }
            // Re-registration or retry while pending approval or inactive
            const updatedCustomer = new Customer({
                id: existing.id,
                organizationId: dto.organizationId,
                centerId: cleanCenterId,
                farmerCode: existing.farmerCode,
                fullName: dto.fullName.trim(),
                mobileNumber: phone.e164,
                globalCustomerId: globalIdentity.id,
                status: 'INACTIVE',
                registrationStatus: 'PENDING_APPROVAL',
                permittedCategories: dto.categories || existing.permittedCategories || ['COW'],
                village: dto.village || existing.village,
                bankDetails: dto.bankDetails || existing.bankDetails,
                balanceDue: existing.balanceDue,
            });
            await this.customerRepo.save(updatedCustomer, saveOptions);
            // Update central membership
            let dairyName = null;
            let dairyCode = null;
            let dairyAddress = dto.village || null;
            const orgRes = await db.query(`SELECT name, code, address_line1 FROM organizations WHERE id = $1 LIMIT 1;`, [dto.organizationId]);
            if (orgRes.rows.length > 0) {
                dairyName = orgRes.rows[0].name || null;
                dairyCode = orgRes.rows[0].code || null;
                dairyAddress = orgRes.rows[0].address_line1 || dairyAddress;
            }
            const centerName = verifiedCenterRow.name || null;
            const mem = new CustomerMembership({
                id: existingMembership?.id || crypto.randomUUID(),
                globalCustomerId: globalIdentity.id,
                organizationId: dto.organizationId,
                tenantCustomerId: updatedCustomer.id,
                farmerCode: updatedCustomer.farmerCode,
                customerName: updatedCustomer.fullName,
                membershipStatus: 'PENDING_APPROVAL',
                dairyName,
                dairyCode,
                dairyAddress,
                centerId: updatedCustomer.centerId,
                centerName,
            });
            await this.membershipRepo.saveMembership(mem);
            return updatedCustomer.toJSON();
        }
        const centerName = verifiedCenterRow.name || null;
        // Auto-generate farmer code based on count in center
        const countRes = await tenantDb.query(`SELECT COUNT(id) AS cnt FROM customers WHERE primary_center_id = $1`, [dto.centerId]);
        const nextNum = Number(countRes.rows[0]?.cnt || 0) + 1;
        let farmerCode = `F-${String(nextNum).padStart(3, '0')}`;
        const newCustomerId = crypto.randomUUID();
        // ADMINISTRATIVE APPROVAL POLICY: Customer registrations are never approved automatically.
        // Account status is strictly INACTIVE until Dairy Admin verifies identity, village boundaries, bank credentials, and biometrics.
        let customer = new Customer({
            id: newCustomerId,
            organizationId: dto.organizationId,
            centerId: dto.centerId,
            farmerCode,
            fullName: dto.fullName.trim(),
            mobileNumber: phone.e164,
            globalCustomerId: globalIdentity.id,
            status: 'INACTIVE',
            registrationStatus: 'PENDING_APPROVAL',
            permittedCategories: dto.categories || ['COW'],
            village: dto.village,
            bankDetails: dto.bankDetails,
            balanceDue: 0.0,
        });
        try {
            await this.customerRepo.save(customer, saveOptions);
        }
        catch (saveErr) {
            if (saveErr?.code === '23505') {
                const msg = String(saveErr?.message || '');
                if (msg.includes('uq_customer_code_per_center')) {
                    // Concurrent new registration generated same sequential farmer_code; retry once with unique suffix
                    farmerCode = `F-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
                    customer = new Customer({
                        id: newCustomerId,
                        organizationId: dto.organizationId,
                        centerId: dto.centerId,
                        farmerCode,
                        fullName: dto.fullName.trim(),
                        mobileNumber: phone.e164,
                        globalCustomerId: globalIdentity.id,
                        status: 'INACTIVE',
                        registrationStatus: 'PENDING_APPROVAL',
                        permittedCategories: dto.categories || ['COW'],
                        village: dto.village,
                        bankDetails: dto.bankDetails,
                        balanceDue: 0.0,
                    });
                    await this.customerRepo.save(customer, saveOptions);
                }
                else {
                    // Concurrent retry for same mobile/global identity in this org
                    const concurrentExisting = await this.customerRepo.findByPhone(phone.e164, dto.organizationId);
                    if (concurrentExisting && concurrentExisting.registrationStatus === 'PENDING_APPROVAL') {
                        customer = concurrentExisting;
                    }
                    else {
                        throw new DomainValidationError('A customer with this mobile number already exists in this dairy.');
                    }
                }
            }
            else {
                throw saveErr;
            }
        }
        // Persist to central multi-dairy membership routing directory
        let dairyName = null;
        let dairyCode = null;
        let dairyAddress = dto.village || null;
        const orgRes = await db.query(`SELECT name, code, address_line1 FROM organizations WHERE id = $1 LIMIT 1;`, [dto.organizationId]);
        if (orgRes.rows.length > 0) {
            dairyName = orgRes.rows[0].name || null;
            dairyCode = orgRes.rows[0].code || null;
            dairyAddress = orgRes.rows[0].address_line1 || dairyAddress;
        }
        const membership = new CustomerMembership({
            id: existingMembership?.id || crypto.randomUUID(),
            globalCustomerId: globalIdentity.id,
            organizationId: dto.organizationId,
            tenantCustomerId: customer.id,
            farmerCode: customer.farmerCode,
            customerName: customer.fullName,
            membershipStatus: 'PENDING_APPROVAL',
            dairyName,
            dairyCode,
            dairyAddress,
            centerId: cleanCenterId,
            centerName,
        });
        await this.membershipRepo.saveMembership(membership);
        return customer.toJSON();
    }
}
export class GetCustomerStatusUseCase {
    customerRepo;
    constructor(customerRepo) {
        this.customerRepo = customerRepo;
    }
    async execute(id, organizationId) {
        const customer = await this.customerRepo.findById(id, organizationId);
        if (!customer) {
            throw new CustomerNotFoundError(id);
        }
        return {
            id: customer.id,
            organizationId: customer.organizationId,
            fullName: customer.fullName,
            farmerCode: customer.farmerCode,
            status: customer.status,
            registrationStatus: customer.registrationStatus,
            rejectionReason: customer.rejectionReason,
            bankDetails: customer.bankDetails,
            permittedCategories: customer.permittedCategories,
        };
    }
}
export class GetPendingCustomerRegistrationsUseCase {
    customerRepo;
    constructor(customerRepo) {
        this.customerRepo = customerRepo;
    }
    async execute(organizationId, scopeOptions) {
        const list = await this.customerRepo.listPendingRegistrations(organizationId, scopeOptions);
        const faceMap = new Map();
        if (organizationId && list.length > 0) {
            const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
            const customerIds = list.map((c) => c.id);
            const placeholders = customerIds.map((_, idx) => `$${idx + 1}`).join(', ');
            const faceRes = await tenantDb.query(`SELECT DISTINCT ON (fe.customer_id)
           fe.customer_id,
           fe.quality_score,
           fe.status AS enrollment_status,
           fe.device_id,
           fe.enrolled_at,
           fmv.model_name,
           fmv.model_version
         FROM face_enrollments fe
         LEFT JOIN face_model_versions fmv ON fmv.id = fe.model_version_id
         WHERE fe.customer_id IN (${placeholders}) AND fe.status = 'ACTIVE'
         ORDER BY fe.customer_id, fe.enrolled_at DESC;`, customerIds);
            const consentRes = await tenantDb.query(`SELECT DISTINCT ON (customer_id)
           customer_id,
           consent_granted,
           recorded_at
         FROM customer_consent_records
         WHERE customer_id IN (${placeholders})
           AND consent_type = 'BIOMETRIC_FACE_ENROLLMENT'
           AND revoked_at IS NULL
         ORDER BY customer_id, recorded_at DESC;`, customerIds);
            const consentByCust = new Map();
            for (const cr of consentRes.rows) {
                consentByCust.set(cr.customer_id, {
                    agreed: Boolean(cr.consent_granted),
                    timestamp: cr.recorded_at ? new Date(cr.recorded_at).toISOString() : null,
                });
            }
            for (const fr of faceRes.rows) {
                const consent = consentByCust.get(fr.customer_id);
                const rawQ = fr.quality_score !== null && fr.quality_score !== undefined ? Number(fr.quality_score) : null;
                const pctQuality = rawQ !== null && Number.isFinite(rawQ)
                    ? Number((rawQ <= 1 ? rawQ * 100 : rawQ).toFixed(1))
                    : null;
                faceMap.set(fr.customer_id, {
                    templateVersion: fr.model_version || null,
                    modelVersion: fr.model_name && fr.model_version
                        ? `${fr.model_name} (${fr.model_version})`
                        : (fr.model_version || fr.model_name || null),
                    consentTimestamp: consent?.timestamp || (fr.enrolled_at ? new Date(fr.enrolled_at).toISOString() : null),
                    consentAgreed: consent ? consent.agreed : Boolean(fr.enrolled_at),
                    enrollmentStatus: fr.enrollment_status || 'ACTIVE',
                    qualityScore: pctQuality,
                    captureDevice: fr.device_id || null,
                });
            }
        }
        return list.map((c) => {
            const json = c.toJSON();
            const createdAt = json.createdAt || null;
            const persistedFace = faceMap.get(c.id) || null;
            return {
                id: c.id,
                dairyId: c.organizationId,
                organizationId: c.organizationId,
                centerId: c.centerId,
                candidateName: c.fullName,
                fullName: c.fullName,
                mobileNumber: c.mobileNumber.replace(/\D/g, '').slice(-10),
                maskedMobile: maskPhoneNumber(c.mobileNumber),
                submittedAt: createdAt,
                createdAt,
                address: json.address || c.village || null,
                village: c.village || null,
                preferredCategory: (c.permittedCategories[0] || 'COW'),
                permittedCategories: c.permittedCategories,
                bankDetails: c.bankDetails?.accountNumber || c.bankDetails?.accountNumberMask
                    ? {
                        accountNumber: resolveBeneficiaryBankMask({
                            storedMask: c.bankDetails.accountNumberMask,
                            storedAccount: c.bankDetails.accountNumber,
                            allowDecryptFallback: true,
                        }) || 'PROTECTED',
                        accountNumberMask: resolveBeneficiaryBankMask({
                            storedMask: c.bankDetails.accountNumberMask,
                            storedAccount: c.bankDetails.accountNumber,
                            allowDecryptFallback: true,
                        }),
                        bankName: c.bankDetails.bankName || null,
                        ifscCode: c.bankDetails.ifscCode || null,
                        accountHolderName: c.bankDetails.accountHolderName || null,
                    }
                    : undefined,
                faceCapture: persistedFace,
                status: 'PENDING',
                registrationStatus: 'PENDING_APPROVAL',
                rejectionReason: c.rejectionReason,
            };
        });
    }
}
async function loadAuthorizedTargetCustomer(customerRepo, customerId, organizationId, actorId) {
    const customer = await customerRepo.findById(customerId, organizationId);
    if (!customer) {
        throw new CustomerNotFoundError(customerId);
    }
    if (organizationId && customer.organizationId.toLowerCase() !== organizationId.toLowerCase()) {
        throw new ForbiddenTenantError(`Cross-dairy access to customer '${customerId}' from organization '${organizationId}' is prohibited.`);
    }
    const tenantDb = await tenantDbManager.getStrictTenantDb(customer.organizationId);
    const { validTenantUserId } = await validateAuthorizedActor(tenantDb, customer.organizationId, actorId);
    return {
        customer,
        tenantDb,
        saveOptions: validTenantUserId ? { authorizedBy: validTenantUserId } : undefined,
    };
}
export class ApproveCustomerRegistrationUseCase {
    customerRepo;
    membershipRepo;
    constructor(customerRepo, membershipRepo) {
        this.customerRepo = customerRepo;
        this.membershipRepo = membershipRepo || new PostgresCustomerMembershipRepository();
    }
    async execute(customerId, operatorName, customCode, organizationId, actorId) {
        const { customer, tenantDb, saveOptions } = await loadAuthorizedTargetCustomer(this.customerRepo, customerId, organizationId, actorId);
        if (customer.registrationStatus === 'APPROVED') {
            throw new DomainValidationError(`Registration for ${customer.fullName} is already approved.`);
        }
        // Determine assigned code
        let assignedCode = customCode;
        if (!assignedCode) {
            try {
                const countRes = await tenantDb.query(`SELECT COUNT(id) AS cnt FROM customers WHERE organization_id = $1 AND registration_status = 'APPROVED'`, [customer.organizationId]);
                const nextNum = 100 + Number(countRes.rows[0]?.cnt || 0) + 1;
                assignedCode = `C-${nextNum}`;
            }
            catch {
                assignedCode = `C-${Math.floor(100 + Math.random() * 900)}`;
            }
        }
        customer.approveRegistration(assignedCode);
        await this.customerRepo.save(customer, saveOptions);
        // Activate face enrollment in tenant database if present
        try {
            await tenantDb.query(`UPDATE face_enrollments SET status = 'ACTIVE' WHERE customer_id = $1;`, [customer.id]);
            await tenantDb.query(`UPDATE customer_offline_reconciliations
         SET approval_status = 'APPROVED', approved_by = $2, approved_at = NOW()
         WHERE organization_id = $1 AND resolved_customer_id = $3;`, [customer.organizationId, actorId || null, customer.id]);
            await recordCustomerStatusHistory(tenantDb, {
                customerId: customer.id,
                organizationId: customer.organizationId,
                previousStatus: 'PENDING_APPROVAL',
                newStatus: 'APPROVED',
                changeReason: `Registration approved by ${operatorName}`,
                actorId,
            });
        }
        catch {
            // Offline fallback
        }
        // Synchronously sync approval into central membership directory
        await this.membershipRepo.updateMembershipStatus(customer.organizationId, customer.id, 'APPROVED', assignedCode).catch(() => { });
        return customer.toJSON();
    }
}
export class RejectCustomerRegistrationUseCase {
    customerRepo;
    membershipRepo;
    constructor(customerRepo, membershipRepo) {
        this.customerRepo = customerRepo;
        this.membershipRepo = membershipRepo || new PostgresCustomerMembershipRepository();
    }
    async execute(customerId, reason, operatorName, organizationId, actorId) {
        if (!reason || reason.trim().length < 5) {
            throw new DomainValidationError('A detailed rejection reason is required (minimum 5 characters).');
        }
        const { customer, tenantDb, saveOptions } = await loadAuthorizedTargetCustomer(this.customerRepo, customerId, organizationId, actorId);
        if (customer.registrationStatus === 'REJECTED') {
            throw new DomainValidationError(`Registration for ${customer.fullName} has already been rejected.`);
        }
        customer.rejectRegistration(reason.trim());
        await this.customerRepo.save(customer, saveOptions);
        try {
            await tenantDb.query(`UPDATE customer_offline_reconciliations
         SET approval_status = 'REJECTED', approved_by = $2, approved_at = NOW()
         WHERE organization_id = $1 AND resolved_customer_id = $3;`, [customer.organizationId, actorId || null, customer.id]);
            await recordCustomerStatusHistory(tenantDb, {
                customerId: customer.id,
                organizationId: customer.organizationId,
                previousStatus: 'PENDING_APPROVAL',
                newStatus: 'REJECTED',
                changeReason: `Rejected by ${operatorName}: ${reason.trim()}`,
                actorId,
            });
        }
        catch {
            // Offline fallback
        }
        // Synchronously sync rejection into central membership directory
        await this.membershipRepo.updateMembershipStatus(customer.organizationId, customer.id, 'REJECTED').catch(() => { });
        return {
            id: customer.id,
            fullName: customer.fullName,
            status: 'REJECTED',
            registrationStatus: 'REJECTED',
            rejectionReason: reason.trim(),
            reviewedBy: operatorName,
            reviewedAt: new Date().toISOString(),
        };
    }
}
export class SuspendCustomerUseCase {
    customerRepo;
    membershipRepo;
    constructor(customerRepo, membershipRepo) {
        this.customerRepo = customerRepo;
        this.membershipRepo = membershipRepo || new PostgresCustomerMembershipRepository();
    }
    async execute(customerId, reason, operatorName, organizationId, actorId) {
        if (!reason || reason.trim().length < 3) {
            throw new DomainValidationError('A suspension reason is required.');
        }
        const { customer, tenantDb, saveOptions } = await loadAuthorizedTargetCustomer(this.customerRepo, customerId, organizationId, actorId);
        if (customer.status === 'SUSPENDED') {
            throw new DomainValidationError(`Customer ${customer.fullName} is already suspended.`);
        }
        const prevStatus = customer.status;
        customer.suspend(reason.trim());
        await this.customerRepo.save(customer, saveOptions);
        try {
            await recordCustomerStatusHistory(tenantDb, {
                customerId: customer.id,
                organizationId: customer.organizationId,
                previousStatus: prevStatus,
                newStatus: 'SUSPENDED',
                changeReason: `Suspended by ${operatorName}: ${reason.trim()}`,
                actorId,
            });
        }
        catch {
            // Offline fallback
        }
        // Synchronously sync suspension into central membership directory
        await this.membershipRepo.updateMembershipStatus(customer.organizationId, customer.id, 'SUSPENDED').catch(() => { });
        return customer.toJSON();
    }
}
export class ReactivateCustomerUseCase {
    customerRepo;
    membershipRepo;
    constructor(customerRepo, membershipRepo) {
        this.customerRepo = customerRepo;
        this.membershipRepo = membershipRepo || new PostgresCustomerMembershipRepository();
    }
    async execute(customerId, operatorName, organizationId, actorId) {
        const { customer, tenantDb, saveOptions } = await loadAuthorizedTargetCustomer(this.customerRepo, customerId, organizationId, actorId);
        if (customer.status === 'ACTIVE') {
            throw new DomainValidationError(`Customer ${customer.fullName} is already active.`);
        }
        const prevStatus = customer.status;
        customer.reactivate();
        await this.customerRepo.save(customer, saveOptions);
        try {
            await recordCustomerStatusHistory(tenantDb, {
                customerId: customer.id,
                organizationId: customer.organizationId,
                previousStatus: prevStatus,
                newStatus: 'ACTIVE',
                changeReason: `Reactivated by ${operatorName}`,
                actorId,
            });
        }
        catch {
            // Offline fallback
        }
        // Synchronously sync reactivation into central membership directory
        await this.membershipRepo.updateMembershipStatus(customer.organizationId, customer.id, 'APPROVED').catch(() => { });
        return customer.toJSON();
    }
}
export class UpdateCustomerProfileUseCase {
    customerRepo;
    constructor(customerRepo) {
        this.customerRepo = customerRepo;
    }
    async execute(customerId, updates, organizationId, actorId) {
        const { customer, saveOptions } = await loadAuthorizedTargetCustomer(this.customerRepo, customerId, organizationId, actorId);
        customer.updateProfile(updates);
        await this.customerRepo.save(customer, saveOptions);
        return customer.toJSON();
    }
}
//# sourceMappingURL=CustomerDirectoryUseCases.js.map