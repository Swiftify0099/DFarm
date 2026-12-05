import crypto from 'node:crypto';
import {
  IBiometricEncryptor,
  ICustomerMembershipRepository,
  ICustomerRepository,
} from '../../ports/index.js';
import { Customer, MilkCategory } from '../../../domain/entities/Customer.js';
import { CustomerMembership } from '../../../domain/entities/CustomerMembership.js';
import { DomainValidationError, ForbiddenError } from '../../../domain/errors/index.js';
import { PhoneNumber } from '../../../domain/value-objects/index.js';
import { db } from '../../../infrastructure/database/PostgresPool.js';
import { tenantDbManager } from '../../../infrastructure/database/TenantDatabaseManager.js';
import { PostgresCustomerMembershipRepository } from '../../../infrastructure/repositories/PostgresCustomerMembershipRepository.js';
import { UpdateCustomerBiometricsUseCase } from './BiometricUseCases.js';
import { normalizeRfidUid } from '@dfarm/shared-validation';
import { encryptBeneficiaryBankAccount, resolveBeneficiaryBankMask } from '../../../modules/payments/beneficiary-bank-account.js';

export interface ReconcileProvisionalCustomerCommand {
  provisionalClientUuid: string;
  idempotencyKey: string;
  organizationId: string;
  centerId: string;
  fullName: string;
  mobileNumber: string;
  village?: string;
  permittedCategories: MilkCategory[];
  preferredCategory?: MilkCategory;
  rfidCardUid?: string | null;
  faceEmbedding?: number[] | null;
  faceQualityScore?: number | null;
  faceConsentAccepted: boolean;
  faceConsentCapturedAt?: string | null;
  faceModelVersion?: string | null;
  bankAccountHolderName?: string | null;
  bankName?: string | null;
  bankIfscCode?: string | null;
  bankAccountNumber?: string | null;
  bankAccountNumberEncrypted?: string | null;
  bankAccountMask?: string | null;
  bankConsentAccepted?: boolean;
  deviceId?: string;
  createdAt?: string;
  actorId?: string;
}

export type ReconciliationOutcomeStatus =
  | 'RECONCILED_EXISTING'
  | 'CREATED_NEW'
  | 'PENDING_APPROVAL'
  | 'CONFLICT_REVIEW_REQUIRED';

export interface ReconcileProvisionalCustomerOutcome {
  id: string;
  provisionalClientUuid: string;
  idempotencyKey: string;
  reconciliationStatus: ReconciliationOutcomeStatus;
  approvalStatus?: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';
  biometricEnrolled?: boolean;
  bankDetailsSaved?: boolean;
  resolvedCustomerId: string | null;
  conflictReason: string | null;
  idempotentReplay: boolean;
  customer: Record<string, unknown> | null;
  reconciledAt: string | null;
}

function normalizeBiometricQuality(raw: number | null | undefined): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  const scaled = raw > 1 ? raw / 100 : raw;
  return Number(Math.max(0.5, Math.min(1.0, scaled)).toFixed(3));
}

function redactPayloadForAudit(cmd: ReconcileProvisionalCustomerCommand, bankMask: string | null, extra?: Record<string, unknown>) {
  const { bankAccountNumber: _rawAcct, bankAccountNumberEncrypted: _encAcct, faceEmbedding: _vec, ...safeCmd } = cmd;
  return {
    ...safeCmd,
    faceEmbedding: Array.isArray(cmd.faceEmbedding) && cmd.faceEmbedding.length === 128 ? '[EMBEDDING_128D_CAPTURED]' : null,
    bankAccountNumber: bankMask ? '[ENCRYPTED]' : null,
    bankAccountMask: bankMask,
    ...extra,
  };
}

function normalizePersonName(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ');
}

function areNamesCompatible(existingName: string, incomingName: string): boolean {
  const a = normalizePersonName(existingName);
  const b = normalizePersonName(incomingName);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.includes(b) || b.includes(a)) return true;

  const tokensA = a.split(' ').filter((t) => t.length >= 2);
  const tokensB = b.split(' ').filter((t) => t.length >= 2);
  if (tokensA.length === 0 || tokensB.length === 0) return false;
  const setA = new Set(tokensA);
  const overlap = tokensB.filter((t) => setA.has(t));
  // Require strong overlap (at least 2 tokens, or matching first name token for single-word records)
  return overlap.length >= Math.min(2, tokensA.length, tokensB.length) && tokensA[0] === tokensB[0];
}

export class ReconcileProvisionalCustomerUseCase {
  private readonly membershipRepo: ICustomerMembershipRepository;

  constructor(
    private readonly customerRepo: ICustomerRepository,
    private readonly encryptor: IBiometricEncryptor,
    membershipRepo?: ICustomerMembershipRepository
  ) {
    this.membershipRepo = membershipRepo || new PostgresCustomerMembershipRepository();
  }

  public async execute(cmd: ReconcileProvisionalCustomerCommand): Promise<ReconcileProvisionalCustomerOutcome> {
    if (!cmd.organizationId || !cmd.centerId) {
      throw new DomainValidationError(
        'Organization and collection center context are required for offline customer reconciliation.',
        'MISSING_TENANT_OR_CENTER'
      );
    }

    const orgId = cmd.organizationId;
    const centerId = cmd.centerId;
    const phone = new PhoneNumber(cmd.mobileNumber);
    const normalizedRfid = cmd.rfidCardUid ? normalizeRfidUid(cmd.rfidCardUid) : null;
    const tenantDb = await tenantDbManager.getStrictTenantDb(orgId);

    // 1. Validate center belongs to organization and is active
    const centerRes = await tenantDb.query(
      `SELECT id, name, organization_id, status FROM dairy_centers WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
      [centerId, orgId]
    );
    if (centerRes.rows.length === 0) {
      throw new DomainValidationError(
        `Collection center '${centerId}' does not exist in authenticated dairy.`,
        'INVALID_CENTER'
      );
    }
    if (String(centerRes.rows[0].status || '').toUpperCase() !== 'ACTIVE') {
      throw new DomainValidationError(
        `Collection center '${centerId}' is inactive.`,
        'INACTIVE_CENTER'
      );
    }
    const centerName: string | null = centerRes.rows[0].name || null;

    // 2. Check idempotency registry in customer_offline_reconciliations
    const priorRes = await tenantDb.query(
      `SELECT id, provisional_client_uuid, resolved_customer_id, reconciliation_status,
              approval_status, bank_payload_encrypted, face_template_enrolled,
              conflict_reason, idempotency_key, reconciled_at
       FROM customer_offline_reconciliations
       WHERE organization_id = $1
         AND (provisional_client_uuid = $2 OR idempotency_key = $3)
       LIMIT 1;`,
      [orgId, cmd.provisionalClientUuid, cmd.idempotencyKey]
    );

    if (priorRes.rows.length > 0) {
      const prior = priorRes.rows[0];
      const customer = prior.resolved_customer_id
        ? await this.customerRepo.findById(prior.resolved_customer_id, orgId, true)
        : null;
      return {
        id: prior.id,
        provisionalClientUuid: prior.provisional_client_uuid,
        idempotencyKey: prior.idempotency_key,
        reconciliationStatus: prior.reconciliation_status,
        approvalStatus: ((customer?.registrationStatus as any) || prior.approval_status || 'PENDING_APPROVAL'),
        biometricEnrolled: Boolean(prior.face_template_enrolled || customer?.isBiometricEnrolled),
        bankDetailsSaved: Boolean(prior.bank_payload_encrypted || customer?.bankDetails?.accountNumberMask),
        resolvedCustomerId: prior.resolved_customer_id || null,
        conflictReason: prior.conflict_reason || null,
        idempotentReplay: true,
        customer: customer ? customer.toJSON() : null,
        reconciledAt: prior.reconciled_at?.toISOString?.() || prior.reconciled_at || null,
      };
    }

    // 2b. Validate & encrypt optional beneficiary bank account before any DB mutation (fail closed; never store plaintext)
    let preparedBankDetails: {
      bankName?: string;
      accountHolderName?: string;
      accountNumber: string;
      accountNumberMask: string;
      ifscCode: string;
    } | null = null;

    if (cmd.bankAccountNumber && cmd.bankAccountNumber.trim()) {
      const cleanIfsc = String(cmd.bankIfscCode || '').trim().toUpperCase();
      if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
        throw new DomainValidationError(
          'Valid 11-character IFSC code is required when supplying beneficiary bank details.',
          'INVALID_BANK_IFSC'
        );
      }
      const encBank = encryptBeneficiaryBankAccount(cmd.bankAccountNumber.trim(), cmd.fullName.trim());
      preparedBankDetails = {
        bankName: cmd.bankName?.trim() || undefined,
        accountHolderName: cmd.bankAccountHolderName?.trim() || cmd.fullName.trim(),
        accountNumber: encBank.encryptedAccount,
        accountNumberMask: resolveBeneficiaryBankMask({ storedMask: cmd.bankAccountMask || encBank.mask }) || encBank.mask,
        ifscCode: cleanIfsc,
      };
    }

    // 3. Validate actor UUID exists in tenant DB if supplied (or fall back cleanly when super-admin/kiosk operator)
    let tenantActorId: string | null = null;
    if (cmd.actorId) {
      const actorRes = await tenantDb.query(
        `SELECT id, status FROM users WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
        [cmd.actorId, orgId]
      );
      if (actorRes.rows.length > 0) {
        if (String(actorRes.rows[0].status || '').toUpperCase() !== 'ACTIVE') {
          throw new ForbiddenError('Authenticated operator account is inactive.', 'ACTOR_INACTIVE');
        }
        tenantActorId = actorRes.rows[0].id;
      }
    }
    if (!tenantActorId) {
      const fallbackOp = await tenantDb.query(
        `SELECT id FROM users WHERE organization_id = $1 AND status = 'ACTIVE'
         ORDER BY CASE WHEN role IN ('COLLECTION_OPERATOR', 'CENTER_MANAGER', 'DAIRY_ADMIN', 'PRIMARY_DAIRY_ADMIN') THEN 0 ELSE 1 END, created_at ASC
         LIMIT 1;`,
        [orgId]
      );
      tenantActorId = fallbackOp.rows[0]?.id || null;
    }

    const recordConflict = async (reason: string, candidateCustomerId?: string | null): Promise<ReconcileProvisionalCustomerOutcome> => {
      const recId = crypto.randomUUID();
      await tenantDb.query(
        `INSERT INTO customer_offline_reconciliations (
           id, organization_id, center_id, provisional_client_uuid, resolved_customer_id,
           reconciliation_status, normalized_mobile_number, conflict_reason, submitted_payload,
           idempotency_key, device_id, operator_id, reconciled_at
         ) VALUES (
           $1, $2, $3, $4, NULL, 'CONFLICT_REVIEW_REQUIRED', $5, $6, $7::jsonb, $8, $9, $10, NOW()
         );`,
        [
          recId,
          orgId,
          centerId,
          cmd.provisionalClientUuid,
          phone.e164,
          reason,
          JSON.stringify(
            redactPayloadForAudit(cmd, cmd.bankAccountMask || null, {
              conflictingCandidateCustomerId: candidateCustomerId || null,
            })
          ),
          cmd.idempotencyKey,
          cmd.deviceId || 'KIOSK_OFFLINE',
          tenantActorId,
        ]
      );
      return {
        id: recId,
        provisionalClientUuid: cmd.provisionalClientUuid,
        idempotencyKey: cmd.idempotencyKey,
        reconciliationStatus: 'CONFLICT_REVIEW_REQUIRED',
        resolvedCustomerId: null,
        conflictReason: reason,
        idempotentReplay: false,
        customer: null,
        reconciledAt: new Date().toISOString(),
      };
    };

    // 4. Inspect RFID card uniqueness / conflicts before creating/linking customer
    if (normalizedRfid) {
      const cardRes = await tenantDb.query(
        `SELECT r.id, r.status, COALESCE(r.card_purpose, 'FARMER_MILK_INTAKE') AS card_purpose,
                rca.customer_id, c.full_name, c.farmer_code, c.normalized_mobile_number
         FROM rfid_cards r
         LEFT JOIN rfid_card_assignments rca ON rca.rfid_card_id = r.id AND rca.is_active = TRUE
         LEFT JOIN customers c ON c.id = rca.customer_id
         WHERE r.organization_id = $1
           AND REPLACE(REPLACE(REPLACE(UPPER(r.card_uid), ':', ''), '-', ''), ' ', '') = $2
         LIMIT 1;`,
        [orgId, normalizedRfid]
      );
      if (cardRes.rows.length > 0) {
        const card = cardRes.rows[0];
        if (card.card_purpose === 'DAIRY_MILK_DEBIT') {
          return recordConflict(
            `RFID card ${normalizedRfid} is registered as a Dairy Milk Debit card and cannot be bound to a farmer profile.`
          );
        }
        if (['LOST', 'BLOCKED', 'REVOKED'].includes(String(card.status || '').toUpperCase())) {
          return recordConflict(
            `RFID card ${normalizedRfid} is marked ${card.status} on the server and cannot be assigned automatically.`
          );
        }
        if (card.customer_id && card.normalized_mobile_number !== phone.e164) {
          return recordConflict(
            `RFID card ${normalizedRfid} is already assigned to existing farmer ${card.full_name} (${card.farmer_code}).`,
            card.customer_id
          );
        }
      }
    }

    // 5. Look up existing customer by normalized mobile (including soft-deleted rows so deleted identities aren't silently recreated)
    const existingRawRes = await tenantDb.query(
      `SELECT id, is_deleted FROM customers WHERE organization_id = $1 AND normalized_mobile_number = $2 LIMIT 1;`,
      [orgId, phone.e164]
    );
    const existingCustomer = existingRawRes.rows[0]
      ? await this.customerRepo.findById(existingRawRes.rows[0].id, orgId, true)
      : null;

    if (existingCustomer) {
      if (existingCustomer.isDeleted) {
        return recordConflict(
          `Mobile ${phone.e164} belongs to a previously deleted customer (${existingCustomer.farmerCode}). Admin review required.`,
          existingCustomer.id
        );
      }
      if (existingCustomer.status === 'SUSPENDED' || existingCustomer.registrationStatus === 'REJECTED') {
        return recordConflict(
          `Mobile ${phone.e164} belongs to a ${existingCustomer.status}/${existingCustomer.registrationStatus} farmer (${existingCustomer.farmerCode}). Admin review required.`,
          existingCustomer.id
        );
      }
      if (!areNamesCompatible(existingCustomer.fullName, cmd.fullName)) {
        return recordConflict(
          `Mobile ${phone.e164} is registered to "${existingCustomer.fullName}" (${existingCustomer.farmerCode}), which conflicts with provisional name "${cmd.fullName}".`,
          existingCustomer.id
        );
      }
      if (existingCustomer.status !== 'ACTIVE' || existingCustomer.registrationStatus !== 'APPROVED') {
        return recordConflict(
          `Existing customer "${existingCustomer.fullName}" (${existingCustomer.farmerCode}) has status ${existingCustomer.status}/${existingCustomer.registrationStatus} and requires admin approval before syncing collections.`,
          existingCustomer.id
        );
      }
      if (
        normalizedRfid &&
        existingCustomer.rfidCardUid &&
        normalizeRfidUid(existingCustomer.rfidCardUid) !== normalizedRfid
      ) {
        return recordConflict(
          `Existing customer "${existingCustomer.fullName}" (${existingCustomer.farmerCode}) already holds RFID card ${existingCustomer.rfidCardUid}, conflicting with provisional RFID ${normalizedRfid}.`,
          existingCustomer.id
        );
      }

      // Confirmed exact existing active customer -> enroll optional RFID / face if not yet present & return canonical mapping
      if (normalizedRfid && !existingCustomer.rfidCardUid) {
        await this.customerRepo.assignRfidCard(existingCustomer.id, normalizedRfid, orgId);
      }
      if (
        cmd.faceConsentAccepted &&
        Array.isArray(cmd.faceEmbedding) &&
        cmd.faceEmbedding.length === 128 &&
        !existingCustomer.isBiometricEnrolled
      ) {
        const bioUseCase = new UpdateCustomerBiometricsUseCase(this.customerRepo, this.encryptor);
        await bioUseCase.execute({
          customerId: existingCustomer.id,
          organizationId: orgId,
          embedding: cmd.faceEmbedding,
          modelVersion: cmd.faceModelVersion || undefined,
          qualityScore: normalizeBiometricQuality(cmd.faceQualityScore),
          deviceId: cmd.deviceId || 'KIOSK_OFFLINE',
          authorizedBy: tenantActorId || undefined,
        });
      }

      const refreshed = await this.customerRepo.findById(existingCustomer.id, orgId);
      const recId = crypto.randomUUID();
      const existingBioEnrolled = Boolean(refreshed?.isBiometricEnrolled || existingCustomer.isBiometricEnrolled);
      const existingApprovalStatus = (refreshed?.registrationStatus || existingCustomer.registrationStatus || 'APPROVED') as
        | 'PENDING_APPROVAL'
        | 'APPROVED'
        | 'REJECTED';
      const safeAuditPayload = redactPayloadForAudit(
        cmd,
        preparedBankDetails?.accountNumberMask || refreshed?.bankDetails?.accountNumberMask || null
      );

      await tenantDb.query(
        `INSERT INTO customer_offline_reconciliations (
           id, organization_id, center_id, provisional_client_uuid, resolved_customer_id,
           reconciliation_status, approval_status, bank_payload_encrypted, face_template_enrolled,
           normalized_mobile_number, conflict_reason, submitted_payload,
           idempotency_key, device_id, operator_id, reconciled_at
         ) VALUES (
           $1, $2, $3, $4, $5, 'RECONCILED_EXISTING', $6, $7, $8, $9, NULL, $10::jsonb, $11, $12, $13, NOW()
         );`,
        [
          recId,
          orgId,
          centerId,
          cmd.provisionalClientUuid,
          existingCustomer.id,
          existingApprovalStatus,
          Boolean(preparedBankDetails || existingCustomer.bankDetails?.accountNumber),
          existingBioEnrolled,
          phone.e164,
          JSON.stringify(safeAuditPayload),
          cmd.idempotencyKey,
          cmd.deviceId || 'KIOSK_OFFLINE',
          tenantActorId,
        ]
      );

      return {
        id: recId,
        provisionalClientUuid: cmd.provisionalClientUuid,
        idempotencyKey: cmd.idempotencyKey,
        reconciliationStatus: 'RECONCILED_EXISTING',
        approvalStatus: existingApprovalStatus,
        biometricEnrolled: existingBioEnrolled,
        bankDetailsSaved: Boolean(preparedBankDetails || existingCustomer.bankDetails?.accountNumberMask),
        resolvedCustomerId: existingCustomer.id,
        conflictReason: null,
        idempotentReplay: false,
        customer: (refreshed || existingCustomer).toJSON(),
        reconciledAt: new Date().toISOString(),
      };
    }

    // 6. Genuinely new farmer -> create global identity + tenant customer + membership + consent/biometrics/RFID
    let globalIdentity = await this.membershipRepo.findGlobalIdentityByPhone(phone.e164);
    if (!globalIdentity) {
      globalIdentity = await this.membershipRepo.createGlobalIdentity(phone.e164);
    }

    const countRes = await tenantDb.query(
      `SELECT COUNT(id) AS cnt FROM customers WHERE primary_center_id = $1;`,
      [centerId]
    );
    const nextNum = Number(countRes.rows[0]?.cnt || 0) + 1;
    let farmerCode = `F-${String(nextNum).padStart(3, '0')}`;
    const newCustomerId = crypto.randomUUID();

    // Administrative approval policy: newly reconciled offline registrations always enter
    // PENDING_APPROVAL for Dairy Admin review (never silently auto-approved).
    let customer = new Customer({
      id: newCustomerId,
      organizationId: orgId,
      centerId,
      farmerCode,
      fullName: cmd.fullName.trim(),
      mobileNumber: phone.e164,
      globalCustomerId: globalIdentity.id,
      status: 'INACTIVE',
      registrationStatus: 'PENDING_APPROVAL',
      permittedCategories: cmd.permittedCategories,
      village: cmd.village || 'Local Center',
      bankDetails: preparedBankDetails || undefined,
      balanceDue: 0.0,
    });

    try {
      await this.customerRepo.save(customer, tenantActorId ? { authorizedBy: tenantActorId } : undefined);
    } catch (saveErr: any) {
      if (saveErr?.code === '23505' && String(saveErr?.message || '').includes('uq_customer_code_per_center')) {
        farmerCode = `F-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
        customer = new Customer({
          id: newCustomerId,
          organizationId: orgId,
          centerId,
          farmerCode,
          fullName: cmd.fullName.trim(),
          mobileNumber: phone.e164,
          globalCustomerId: globalIdentity.id,
          status: 'INACTIVE',
          registrationStatus: 'PENDING_APPROVAL',
          permittedCategories: cmd.permittedCategories,
          village: cmd.village || 'Local Center',
          bankDetails: preparedBankDetails || undefined,
          balanceDue: 0.0,
        });
        await this.customerRepo.save(customer, tenantActorId ? { authorizedBy: tenantActorId } : undefined);
      } else {
        throw saveErr;
      }
    }

    await tenantDb.query(
      `UPDATE customers SET provisional_client_uuid = $1 WHERE id = $2 AND organization_id = $3;`,
      [cmd.provisionalClientUuid, customer.id, orgId]
    ).catch(() => {});

    // Record onboarding audit metadata in tenant DB
    if (tenantActorId) {
      await tenantDb.query(
        `INSERT INTO customer_registration_records (
           customer_id, center_id, registered_by, registration_channel, device_id, completed_at
         ) VALUES ($1, $2, $3, 'OFFLINE_KIOSK_RECONCILED', $4, NOW());`,
        [customer.id, centerId, tenantActorId, cmd.deviceId || 'KIOSK_OFFLINE']
      );

      await tenantDb.query(
        `INSERT INTO customer_status_history (
           customer_id, previous_status, new_status, change_reason, changed_by
         ) VALUES ($1, 'PENDING_SERVER_RECONCILIATION', 'PENDING_APPROVAL', $2, $3);`,
        [
          customer.id,
          `Offline provisional registration ${cmd.provisionalClientUuid} reconciled from device ${cmd.deviceId || 'KIOSK_OFFLINE'} and awaiting Dairy Admin approval`,
          tenantActorId,
        ]
      );
    }

    // Create/update central membership directory as PENDING_APPROVAL
    let dairyName: string | null = null;
    let dairyCode: string | null = null;
    let dairyAddress: string | null = cmd.village || null;
    const orgRes = await db.query(
      `SELECT name, code, address_line1 FROM organizations WHERE id = $1 LIMIT 1;`,
      [orgId]
    );
    if (orgRes.rows.length > 0) {
      dairyName = orgRes.rows[0].name || null;
      dairyCode = orgRes.rows[0].code || null;
      dairyAddress = orgRes.rows[0].address_line1 || dairyAddress;
    }

    await this.membershipRepo.saveMembership(
      new CustomerMembership({
        id: crypto.randomUUID(),
        globalCustomerId: globalIdentity.id,
        organizationId: orgId,
        tenantCustomerId: customer.id,
        farmerCode: customer.farmerCode,
        customerName: customer.fullName,
        membershipStatus: 'PENDING_APPROVAL',
        dairyName,
        dairyCode,
        dairyAddress,
        centerId,
        centerName,
      })
    );

    if (normalizedRfid) {
      await this.customerRepo.assignRfidCard(customer.id, normalizedRfid, orgId);
      await tenantDb.query(
        `INSERT INTO rfid_card_audit_logs (
           organization_id, card_uid, card_purpose, action, previous_status, new_status,
           customer_id, center_id, actor_id, reason
         ) VALUES ($1, $2, 'FARMER_MILK_INTAKE', 'PROVISIONAL_ASSIGNMENT', 'UNASSIGNED', 'ACTIVE', $3, $4, $5, $6);`,
        [orgId, normalizedRfid, customer.id, centerId, tenantActorId, `Assigned during offline reconciliation ${cmd.provisionalClientUuid}`]
      );
    }

    let biometricEnrolled = false;
    if (cmd.faceConsentAccepted && Array.isArray(cmd.faceEmbedding) && cmd.faceEmbedding.length === 128) {
      const bioUseCase = new UpdateCustomerBiometricsUseCase(this.customerRepo, this.encryptor);
      await bioUseCase.execute({
        customerId: customer.id,
        organizationId: orgId,
        embedding: cmd.faceEmbedding,
        modelVersion: cmd.faceModelVersion || undefined,
        qualityScore: normalizeBiometricQuality(cmd.faceQualityScore),
        deviceId: cmd.deviceId || 'KIOSK_OFFLINE',
        authorizedBy: tenantActorId || undefined,
      });
      biometricEnrolled = true;
    }

    const recId = crypto.randomUUID();
    const safeNewAuditPayload = redactPayloadForAudit(
      cmd,
      preparedBankDetails?.accountNumberMask || null
    );
    await tenantDb.query(
      `INSERT INTO customer_offline_reconciliations (
         id, organization_id, center_id, provisional_client_uuid, resolved_customer_id,
         reconciliation_status, approval_status, bank_payload_encrypted, face_template_enrolled,
         normalized_mobile_number, conflict_reason, submitted_payload,
         idempotency_key, device_id, operator_id, reconciled_at
       ) VALUES (
         $1, $2, $3, $4, $5, 'CREATED_NEW', 'PENDING_APPROVAL', $6, $7, $8, NULL, $9::jsonb, $10, $11, $12, NOW()
       );`,
      [
        recId,
        orgId,
        centerId,
        cmd.provisionalClientUuid,
        customer.id,
        Boolean(preparedBankDetails),
        biometricEnrolled,
        phone.e164,
        JSON.stringify(safeNewAuditPayload),
        cmd.idempotencyKey,
        cmd.deviceId || 'KIOSK_OFFLINE',
        tenantActorId,
      ]
    );

    const hydrated = await this.customerRepo.findById(customer.id, orgId, true);
    return {
      id: recId,
      provisionalClientUuid: cmd.provisionalClientUuid,
      idempotencyKey: cmd.idempotencyKey,
      reconciliationStatus: 'CREATED_NEW',
      approvalStatus: 'PENDING_APPROVAL',
      biometricEnrolled,
      bankDetailsSaved: Boolean(preparedBankDetails),
      resolvedCustomerId: customer.id,
      conflictReason: null,
      idempotentReplay: false,
      customer: (hydrated || customer).toJSON(),
      reconciledAt: new Date().toISOString(),
    };
  }
}
