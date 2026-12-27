import crypto from 'node:crypto';
import { MilkCategory } from '@dfarm/shared-types';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { RateService } from '../../modules/rates/rate.service.js';
import { BadRequestError, DomainError, ForbiddenError, UnauthorizedError, } from '../../domain/errors/index.js';
import { resolveStaffCenterScope, verifyCenterBelongsToOrg, } from '../../presentation/middleware/centerScope.js';
const PROHIBITED_OR_ONLINE_ONLY_AGGREGATES = new Set([
    'BIOMETRIC_DATA',
    'BILL_PAYMENT',
    'PAYMENT',
    'BULK_DISPATCH',
]);
const ALLOWED_SYNC_AGGREGATE_TYPES = new Set([
    'OFFLINE_DIAGNOSTIC_PING',
    'SYNC_CHECKPOINT',
    'CLIENT_NOTE',
    'PROFILE_PREFERENCE_DRAFT',
    'FARMER_DRAFT_NOTE',
    'STAFF_SHIFT_CHECKLIST_DRAFT',
    'MILK_COLLECTION',
    'RETAIL_SALE',
    'ADVANCE',
]);
const ALLOWED_PAYLOAD_KEYS_BY_ENTITY = {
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
    MILK_COLLECTION: new Set([
        'collectionId',
        'customerId',
        'centerId',
        'milkCategory',
        'measurementUnit',
        'netWeight',
        'fatPercentage',
        'snfPercentage',
        'degreeValue',
        'clrDensity',
        'rateChartVersion',
        'rateChartVersionId',
        'axesMode',
        'appliedRatePerUnit',
        'businessDate',
        'shiftType',
        'provisionalStatus',
    ]),
    RETAIL_SALE: new Set([
        'saleId',
        'centerId',
        'customerId',
        'milkCategory',
        'measurementUnit',
        'quantity',
        'unitRate',
        'paymentMode',
        'businessDate',
        'provisionalStatus',
        'paymentSettlementVerified',
        'externallyConfirmed',
    ]),
    ADVANCE: new Set([
        'advanceId',
        'customerId',
        'centerId',
        'amount',
        'reason',
        'requestDate',
        'provisionalStatus',
    ]),
};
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
const SERVER_PII_TEXT_PATTERNS = [
    { name: 'MOBILE_NUMBER', regex: /(?:\+91[\s-]?)?[6-9]\d{9}\b/ },
    { name: 'EMAIL_ADDRESS', regex: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i },
    { name: 'AADHAAR_NUMBER', regex: /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/ },
    { name: 'PAN_NUMBER', regex: /\b[A-Z]{5}\d{4}[A-Z]\b/i },
    { name: 'IFSC_CODE', regex: /\b[A-Z]{4}0[A-Z0-9]{6}\b/i },
    { name: 'UPI_HANDLE', regex: /\b[\w.-]+@(?:okaxis|okicici|okhdfcbank|oksbi|ybl|paytm|upi|ibl|axl)\b/i },
    { name: 'CURRENCY_AMOUNT', regex: /(?:₹|rs\.?|inr)\s*\d/i },
    { name: 'BANK_ACCOUNT_PHRASE', regex: /\baccount\s*(?:no|number|#)?\s*[:=]?\s*\d{6,}/i },
];
const FORBIDDEN_CREDENTIAL_FIELDS = new Set([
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
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function canonicalStringify(value) {
    if (value === null || typeof value !== 'object') {
        return JSON.stringify(value);
    }
    if (Array.isArray(value)) {
        return `[${value.map((item) => canonicalStringify(item)).join(',')}]`;
    }
    const obj = value;
    return `{${Object.keys(obj)
        .sort()
        .map((k) => `${JSON.stringify(k)}:${canonicalStringify(obj[k])}`)
        .join(',')}}`;
}
function findForbiddenSecretField(value, path = 'payload') {
    if (!value || typeof value !== 'object')
        return null;
    if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i += 1) {
            const hit = findForbiddenSecretField(value[i], `${path}[${i}]`);
            if (hit)
                return hit;
        }
        return null;
    }
    for (const [k, v] of Object.entries(value)) {
        const normalized = k.toLowerCase().replace(/[\s-]/g, '');
        if (FORBIDDEN_CREDENTIAL_FIELDS.has(normalized)) {
            return `${path}.${k}`;
        }
        const nested = findForbiddenSecretField(v, `${path}.${k}`);
        if (nested)
            return nested;
    }
    return null;
}
function parseJsonObject(raw) {
    if (!raw)
        return null;
    if (typeof raw === 'object' && !Array.isArray(raw)) {
        return raw;
    }
    if (typeof raw === 'string') {
        try {
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
                ? parsed
                : null;
        }
        catch {
            return null;
        }
    }
    return null;
}
export class MobileOfflineSyncService {
    /**
     * Serializes concurrent processing of identical `(organizationId, idempotencyKey)` pairs
     * across async PostgreSQL / pg-mem execution so repeated simultaneous submissions
     * cannot run side effects twice.
     */
    keyLocks = new Map();
    async withIdempotencyKeyLock(lockKey, fn) {
        const previous = this.keyLocks.get(lockKey) || Promise.resolve();
        const run = previous.then(fn, fn);
        const cleanup = run.then(() => {
            if (this.keyLocks.get(lockKey) === cleanup) {
                this.keyLocks.delete(lockKey);
            }
        }, () => {
            if (this.keyLocks.get(lockKey) === cleanup) {
                this.keyLocks.delete(lockKey);
            }
        });
        this.keyLocks.set(lockKey, cleanup);
        return run;
    }
    assertCallerAllowed(req) {
        const user = req.user;
        if (!user) {
            throw new UnauthorizedError('Authentication required for offline synchronization');
        }
        const roleUpper = String(user.role || '').trim().toUpperCase();
        if (roleUpper === 'SUPER_ADMIN' || roleUpper === 'PLATFORM_OPERATOR') {
            throw new ForbiddenError('Platform roles are strictly isolated from tenant offline synchronization endpoints', 'PLATFORM_ROLE_FORBIDDEN');
        }
        if (user.actorType !== 'CUSTOMER' && user.actorType !== 'STAFF') {
            throw new ForbiddenError('Explicit CUSTOMER or STAFF actorType is required for offline synchronization', 'ACTOR_TYPE_REQUIRED');
        }
        const organizationId = String(user.organizationId || '').trim();
        if (!organizationId || !UUID_REGEX.test(organizationId)) {
            throw new ForbiddenError('Valid tenant organizationId is required for offline synchronization', 'TENANT_CONTEXT_REQUIRED');
        }
        if (tenantDbManager.isPlatformFederationDairy(organizationId)) {
            throw new ForbiddenError('Platform federation tenant is isolated from mobile offline business sync', 'CROSS_TENANT_ACCESS_DENIED');
        }
        const headerOrg = req.headers['x-dairy-tenant-id'] ||
            req.headers['x-dairy-id'] ||
            req.headers['x-organization-id'];
        if (headerOrg && headerOrg.trim() && headerOrg.trim() !== organizationId) {
            throw new ForbiddenError('Cross-dairy tenant header mismatch detected', 'CROSS_TENANT_ACCESS_DENIED');
        }
        if (user.actorType === 'CUSTOMER') {
            const regStatus = String(user.registrationStatus || '').trim().toUpperCase();
            if (regStatus && regStatus !== 'APPROVED') {
                throw new ForbiddenError(`Customer membership status (${regStatus}) cannot synchronize offline mutations`, 'FARMER_APPROVAL_REQUIRED');
            }
            if (roleUpper !== 'FARMER_CUSTOMER') {
                throw new ForbiddenError('Invalid customer role for offline synchronization', 'INVALID_CUSTOMER_ROLE');
            }
        }
        return {
            organizationId,
            actorType: user.actorType,
            actorId: user.userId,
            role: roleUpper,
            centerId: user.centerId || null,
            mobileDeviceId: user.mobileDeviceId || null,
        };
    }
    async validateEventAuthorization(req, tenantDb, caller, event) {
        if (event.organizationId !== caller.organizationId) {
            return {
                error: {
                    eventId: event.eventId,
                    idempotencyKey: event.idempotencyKey,
                    status: 'REJECTED_AUTH',
                    errorCode: 'CROSS_TENANT_EVENT_REJECTED',
                    errorMessage: 'Queued event organizationId does not match authenticated tenant session',
                },
            };
        }
        if (event.dairyId && event.dairyId !== caller.organizationId) {
            return {
                error: {
                    eventId: event.eventId,
                    idempotencyKey: event.idempotencyKey,
                    status: 'REJECTED_AUTH',
                    errorCode: 'DAIRY_CONTEXT_MISMATCH',
                    errorMessage: 'Queued event dairyId does not match authenticated tenant organization',
                },
            };
        }
        if (event.actorType !== caller.actorType || event.actorId !== caller.actorId) {
            return {
                error: {
                    eventId: event.eventId,
                    idempotencyKey: event.idempotencyKey,
                    status: 'REJECTED_AUTH',
                    errorCode: 'CROSS_ACTOR_EVENT_REJECTED',
                    errorMessage: 'Actor A queued event cannot be synchronized under Actor B session',
                },
            };
        }
        const trimmedDeviceId = String(event.deviceId || '').trim();
        if (!trimmedDeviceId ||
            trimmedDeviceId.length < 4 ||
            /^(null|undefined|unknown|none)$/i.test(trimmedDeviceId)) {
            return {
                error: {
                    eventId: event.eventId,
                    idempotencyKey: event.idempotencyKey,
                    status: 'REJECTED_AUTH',
                    errorCode: 'DEVICE_IDENTITY_REQUIRED',
                    errorMessage: 'Valid active deviceId is required for offline synchronization',
                },
            };
        }
        if (caller.mobileDeviceId && trimmedDeviceId !== caller.mobileDeviceId) {
            return {
                error: {
                    eventId: event.eventId,
                    idempotencyKey: event.idempotencyKey,
                    status: 'REJECTED_AUTH',
                    errorCode: 'DEVICE_IDENTITY_MISMATCH',
                    errorMessage: 'Event deviceId does not match authenticated active mobile device',
                },
            };
        }
        // Check control-plane mobile device registry whenever UUID or personId is bound,
        // blocking revoked devices even if stale tokens omitted mobileDeviceId.
        const controlDb = tenantDbManager.getControlPlaneDb();
        try {
            const devRes = await controlDb.query(`SELECT id, person_id, status
         FROM global_mobile_app_devices
         WHERE id::text = $1 OR installation_id = $1
         LIMIT 1;`, [trimmedDeviceId]);
            const devRow = devRes.rows[0];
            if (devRow) {
                if (String(devRow.status || '').toUpperCase() === 'REVOKED') {
                    return {
                        error: {
                            eventId: event.eventId,
                            idempotencyKey: event.idempotencyKey,
                            status: 'REJECTED_AUTH',
                            errorCode: 'MOBILE_DEVICE_REVOKED',
                            errorMessage: 'Target mobile device has been revoked and cannot sync',
                        },
                    };
                }
                if (req.user?.personId && String(devRow.person_id) !== String(req.user.personId)) {
                    return {
                        error: {
                            eventId: event.eventId,
                            idempotencyKey: event.idempotencyKey,
                            status: 'REJECTED_AUTH',
                            errorCode: 'DEVICE_IDENTITY_MISMATCH',
                            errorMessage: 'Mobile device belongs to another verified person identity',
                        },
                    };
                }
            }
        }
        catch (err) {
            if (err instanceof DomainError)
                throw err;
            throw new DomainError('Unable to verify personal mobile device state.', 'DEVICE_VERIFICATION_FAILED', 503);
        }
        if (caller.actorType === 'CUSTOMER') {
            let customerRow;
            try {
                const custRes = await tenantDb.withTransaction((txDb) => txDb.query(`SELECT id, organization_id, primary_center_id, registration_status, status, is_deleted
             FROM customers
             WHERE id::text = $1
             LIMIT 1;`, [caller.actorId]));
                customerRow = custRes.rows[0];
            }
            catch (err) {
                if (err instanceof DomainError)
                    throw err;
                throw new DomainError('Unable to verify customer authorization record.', 'CUSTOMER_AUTHORIZATION_CHECK_FAILED', 503);
            }
            if (!customerRow ||
                customerRow.is_deleted ||
                String(customerRow.organization_id) !== caller.organizationId) {
                return {
                    error: {
                        eventId: event.eventId,
                        idempotencyKey: event.idempotencyKey,
                        status: 'REJECTED_AUTH',
                        errorCode: 'CUSTOMER_NOT_AUTHORIZED',
                        errorMessage: 'Customer account is not active in this dairy organization',
                    },
                };
            }
            if (String(customerRow.registration_status || '').toUpperCase() !== 'APPROVED' ||
                String(customerRow.status || '').toUpperCase() !== 'ACTIVE') {
                return {
                    error: {
                        eventId: event.eventId,
                        idempotencyKey: event.idempotencyKey,
                        status: 'REJECTED_AUTH',
                        errorCode: 'FARMER_APPROVAL_REQUIRED',
                        errorMessage: 'Customer membership is no longer active or approved',
                    },
                };
            }
            const dbCenterId = customerRow.primary_center_id
                ? String(customerRow.primary_center_id)
                : null;
            const targetCenterId = event.centerId ?? dbCenterId ?? caller.centerId ?? null;
            if (event.centerId &&
                ((dbCenterId && event.centerId !== dbCenterId) ||
                    (!dbCenterId && caller.centerId && event.centerId !== caller.centerId) ||
                    (!dbCenterId && !caller.centerId))) {
                return {
                    error: {
                        eventId: event.eventId,
                        idempotencyKey: event.idempotencyKey,
                        status: 'REJECTED_AUTH',
                        errorCode: 'CUSTOMER_CENTER_MISMATCH',
                        errorMessage: 'Farmer event centerId does not match authoritative center assignment',
                    },
                };
            }
            if (targetCenterId) {
                const validCenter = await tenantDb.withTransaction((txDb) => verifyCenterBelongsToOrg(targetCenterId, caller.organizationId, txDb));
                if (!validCenter) {
                    return {
                        error: {
                            eventId: event.eventId,
                            idempotencyKey: event.idempotencyKey,
                            status: 'REJECTED_AUTH',
                            errorCode: 'CENTER_ACCESS_REVOKED',
                            errorMessage: 'Collection center is inactive or does not belong to this organization',
                        },
                    };
                }
            }
            return { authorizedCenterId: targetCenterId };
        }
        // STAFF callers must pass live authoritative DB center-assignment checks.
        // Center DB verification failures (503) rethrow directly so the client safely retries later.
        try {
            const authScopeResult = await tenantDb.withTransaction(async (txDb) => {
                const scope = await resolveStaffCenterScope(req, {
                    requestedCenterId: event.centerId ?? undefined,
                    organizationId: caller.organizationId,
                    db: txDb,
                    verifyDbAssignments: true,
                    allowSuperAdmin: false,
                    allowCustomerSelfCenter: false,
                });
                const resolvedCenterId = event.centerId ??
                    scope.effectiveCenterId ??
                    (scope.allowedCenterIds.length === 1 ? scope.allowedCenterIds[0] : null);
                if (!scope.isOrganizationWide && event.centerId) {
                    const allowed = scope.allowedCenterIds.some((id) => id.toLowerCase() === event.centerId.toLowerCase());
                    if (!allowed) {
                        return {
                            error: {
                                eventId: event.eventId,
                                idempotencyKey: event.idempotencyKey,
                                status: 'REJECTED_AUTH',
                                errorCode: 'CENTER_SCOPE_DENIED',
                                errorMessage: 'Staff caller is not authorized for the event collection center',
                            },
                        };
                    }
                }
                if (resolvedCenterId) {
                    const validCenter = await verifyCenterBelongsToOrg(resolvedCenterId, caller.organizationId, txDb);
                    if (!validCenter) {
                        return {
                            error: {
                                eventId: event.eventId,
                                idempotencyKey: event.idempotencyKey,
                                status: 'REJECTED_AUTH',
                                errorCode: 'CENTER_OWNERSHIP_INVALID',
                                errorMessage: 'Collection center is inactive or belongs to another dairy',
                            },
                        };
                    }
                }
                return { authorizedCenterId: resolvedCenterId ?? null };
            });
            return authScopeResult;
        }
        catch (err) {
            if (err instanceof DomainError && err.statusCode >= 500) {
                throw err;
            }
            if (err instanceof DomainError && err.statusCode === 403) {
                return {
                    error: {
                        eventId: event.eventId,
                        idempotencyKey: event.idempotencyKey,
                        status: 'REJECTED_AUTH',
                        errorCode: err.code || 'CENTER_ACCESS_REVOKED',
                        errorMessage: err.message,
                    },
                };
            }
            throw err;
        }
    }
    validateEventPayload(event) {
        const aggregateUpper = String(event.aggregateType || '').trim().toUpperCase();
        if (PROHIBITED_OR_ONLINE_ONLY_AGGREGATES.has(aggregateUpper)) {
            return {
                eventId: event.eventId,
                idempotencyKey: event.idempotencyKey,
                status: 'REJECTED_VALIDATION',
                errorCode: aggregateUpper === 'BIOMETRIC_DATA'
                    ? 'BIOMETRIC_OFFLINE_SYNC_PROHIBITED'
                    : 'ONLINE_ONLY_OPERATION_PROHIBITED',
                errorMessage: `Aggregate type "${aggregateUpper}" cannot be accepted through offline outbox sync.`,
            };
        }
        if (!ALLOWED_SYNC_AGGREGATE_TYPES.has(aggregateUpper)) {
            return {
                eventId: event.eventId,
                idempotencyKey: event.idempotencyKey,
                status: 'REJECTED_VALIDATION',
                errorCode: 'UNSUPPORTED_OFFLINE_AGGREGATE_TYPE',
                errorMessage: `Aggregate type "${aggregateUpper}" is not enabled for generic mobile outbox sync`,
            };
        }
        const isProvisionalBusinessWrite = aggregateUpper === 'MILK_COLLECTION' ||
            aggregateUpper === 'RETAIL_SALE' ||
            aggregateUpper === 'ADVANCE';
        if (isProvisionalBusinessWrite && event.actorType !== 'STAFF') {
            return {
                eventId: event.eventId,
                idempotencyKey: event.idempotencyKey,
                status: 'REJECTED_AUTH',
                errorCode: 'PROVISIONAL_WRITE_STAFF_REQUIRED',
                errorMessage: `Only authenticated dairy staff can submit provisional offline ${aggregateUpper} records`,
            };
        }
        const secretField = findForbiddenSecretField(event.payload);
        if (secretField) {
            return {
                eventId: event.eventId,
                idempotencyKey: event.idempotencyKey,
                status: 'REJECTED_VALIDATION',
                errorCode: 'FORBIDDEN_CREDENTIAL_FIELD',
                errorMessage: `Sensitive credential field (${secretField}) cannot be submitted via offline outbox`,
            };
        }
        if (event.payload && typeof event.payload === 'object') {
            const p = event.payload;
            if (p.forceInvalidValidation === true ||
                (typeof p.quantityUnit === 'string' &&
                    p.quantityUnit.toUpperCase() === 'MIXED')) {
                return {
                    eventId: event.eventId,
                    idempotencyKey: event.idempotencyKey,
                    status: 'REJECTED_VALIDATION',
                    errorCode: 'VALIDATION_REJECTED',
                    errorMessage: 'Event payload failed server validation rules',
                };
            }
            const allowedKeys = ALLOWED_PAYLOAD_KEYS_BY_ENTITY[aggregateUpper];
            if (aggregateUpper === 'RETAIL_SALE') {
                const payMode = String(p.paymentMode || '').trim().toUpperCase();
                if (p.externallyConfirmed === true ||
                    payMode === 'UPI' ||
                    payMode === 'ONLINE' ||
                    payMode === 'BANK_TRANSFER') {
                    return {
                        eventId: event.eventId,
                        idempotencyKey: event.idempotencyKey,
                        status: 'REJECTED_VALIDATION',
                        errorCode: 'OFFLINE_EXTERNAL_PAYMENT_CONFIRMATION_PROHIBITED',
                        errorMessage: 'Offline retail sale cannot assert verified external bank/UPI confirmation',
                    };
                }
            }
            if (aggregateUpper === 'MILK_COLLECTION') {
                const unit = String(p.measurementUnit || '').trim().toUpperCase();
                if (unit !== 'KG' && unit !== 'LITERS') {
                    return {
                        eventId: event.eventId,
                        idempotencyKey: event.idempotencyKey,
                        status: 'REJECTED_VALIDATION',
                        errorCode: 'INVALID_COLLECTION_MEASUREMENT_UNIT',
                        errorMessage: 'Offline MILK_COLLECTION requires explicit KG or LITERS measurementUnit',
                    };
                }
            }
            for (const [k, v] of Object.entries(p)) {
                const normKey = k.toLowerCase().replace(/[\s_-]/g, '');
                if (!isProvisionalBusinessWrite && FORBIDDEN_PLAINTEXT_PII_OR_FINANCIAL_KEYS.has(normKey)) {
                    return {
                        eventId: event.eventId,
                        idempotencyKey: event.idempotencyKey,
                        status: 'REJECTED_VALIDATION',
                        errorCode: 'FORBIDDEN_SENSITIVE_PLAINTEXT_FIELD',
                        errorMessage: `Sensitive PII or financial field "${k}" cannot be synchronized via plaintext offline outbox`,
                    };
                }
                if (!allowedKeys || !allowedKeys.has(k)) {
                    return {
                        eventId: event.eventId,
                        idempotencyKey: event.idempotencyKey,
                        status: 'REJECTED_VALIDATION',
                        errorCode: 'UNLISTED_PAYLOAD_FIELD',
                        errorMessage: `Field "${k}" is not in the allowlist for offline entity ${aggregateUpper}`,
                    };
                }
                if (v !== null && v !== undefined && typeof v === 'object') {
                    return {
                        eventId: event.eventId,
                        idempotencyKey: event.idempotencyKey,
                        status: 'REJECTED_VALIDATION',
                        errorCode: 'UNLISTED_PAYLOAD_FIELD',
                        errorMessage: `Nested object/array field "${k}" is not permitted for ${aggregateUpper}`,
                    };
                }
                if (typeof v === 'string') {
                    if (v.length > 240) {
                        return {
                            eventId: event.eventId,
                            idempotencyKey: event.idempotencyKey,
                            status: 'REJECTED_VALIDATION',
                            errorCode: 'VALIDATION_REJECTED',
                            errorMessage: `String field "${k}" exceeds safe 240-character limit`,
                        };
                    }
                    for (const pat of SERVER_PII_TEXT_PATTERNS) {
                        if (pat.regex.test(v)) {
                            return {
                                eventId: event.eventId,
                                idempotencyKey: event.idempotencyKey,
                                status: 'REJECTED_VALIDATION',
                                errorCode: 'FORBIDDEN_SENSITIVE_PII_PATTERN',
                                errorMessage: `Field "${k}" contains disallowed sensitive ${pat.name} pattern`,
                            };
                        }
                    }
                }
            }
        }
        return null;
    }
    async processBatch(req, events) {
        const caller = this.assertCallerAllowed(req);
        if (!Array.isArray(events) || events.length === 0) {
            throw new BadRequestError('At least one outbox event is required in batch', 'EMPTY_BATCH');
        }
        if (events.length > 50) {
            throw new BadRequestError('Batch size exceeds maximum limit of 50 events', 'BATCH_TOO_LARGE');
        }
        const tenantDb = await tenantDbManager.getStrictTenantDb(caller.organizationId);
        const results = [];
        for (const rawEvent of events) {
            const authResult = await this.validateEventAuthorization(req, tenantDb, caller, rawEvent);
            if ('error' in authResult) {
                results.push(authResult.error);
                continue;
            }
            const validationErr = this.validateEventPayload(rawEvent);
            if (validationErr) {
                results.push(validationErr);
                continue;
            }
            const lockKey = `${caller.organizationId}:${rawEvent.idempotencyKey}`;
            const ack = await this.withIdempotencyKeyLock(lockKey, () => this.applySingleEventWithIdempotency(tenantDb, caller.organizationId, authResult.authorizedCenterId, rawEvent));
            results.push(ack);
        }
        const allAuthRejected = results.every((r) => r.status === 'REJECTED_AUTH');
        const allConflict = results.every((r) => r.status === 'CONFLICT');
        const allValidation = results.every((r) => r.status === 'REJECTED_VALIDATION');
        if (allAuthRejected) {
            return {
                httpStatus: 403,
                results,
                errorCode: results[0]?.errorCode || 'FORBIDDEN',
                errorMessage: results[0]?.errorMessage || 'Offline synchronization rejected by authorization policy',
            };
        }
        if (allConflict) {
            return {
                httpStatus: 409,
                results,
                errorCode: results[0]?.conflictType || results[0]?.errorCode || 'CONFLICT',
                errorMessage: results[0]?.errorMessage || 'Offline synchronization detected conflict',
            };
        }
        if (allValidation) {
            return {
                httpStatus: 422,
                results,
                errorCode: results[0]?.errorCode || 'VALIDATION_ERROR',
                errorMessage: results[0]?.errorMessage || 'Offline synchronization payload validation failed',
            };
        }
        return { httpStatus: 200, results };
    }
    async applySingleEventWithIdempotency(tenantDb, organizationId, authorizedCenterId, event) {
        const requestHash = crypto
            .createHash('sha256')
            .update(canonicalStringify({
            aggregateType: event.aggregateType.toUpperCase(),
            aggregateId: event.aggregateId,
            operationType: event.operationType,
            payload: event.payload,
            actorType: event.actorType,
            actorId: event.actorId,
            organizationId,
            centerId: authorizedCenterId,
        }))
            .digest('hex');
        return tenantDb.withTransaction(async (txDb) => {
            // 1. Check existing idempotency receipt
            const existingReceiptRes = await txDb.query(`SELECT * FROM mobile_offline_outbox_receipts
         WHERE organization_id = $1 AND idempotency_key = $2
         LIMIT 1;`, [organizationId, event.idempotencyKey]);
            const existing = existingReceiptRes.rows[0];
            if (existing) {
                if (String(existing.request_hash) !== requestHash) {
                    return {
                        eventId: event.eventId,
                        idempotencyKey: event.idempotencyKey,
                        status: 'CONFLICT',
                        conflictType: 'DUPLICATE_CONFLICT',
                        errorCode: 'IDEMPOTENCY_PAYLOAD_MISMATCH',
                        errorMessage: 'Idempotency key was previously used for a different payload',
                    };
                }
                const existingStatus = String(existing.status);
                const snapshot = parseJsonObject(existing.response_snapshot);
                if (existingStatus === 'APPLIED') {
                    return {
                        eventId: event.eventId,
                        idempotencyKey: event.idempotencyKey,
                        status: 'DUPLICATE',
                        serverRecordId: existing.server_record_id == null ? null : String(existing.server_record_id),
                        serverVersion: existing.server_version == null ? null : Number(existing.server_version),
                        serverSnapshot: snapshot,
                    };
                }
                if (existingStatus === 'CONFLICT') {
                    return {
                        eventId: event.eventId,
                        idempotencyKey: event.idempotencyKey,
                        status: 'CONFLICT',
                        conflictType: (existing.conflict_code || 'STALE_VERSION'),
                        serverRecordId: existing.server_record_id == null ? null : String(existing.server_record_id),
                        serverVersion: existing.server_version == null ? null : Number(existing.server_version),
                        serverSnapshot: parseJsonObject(existing.conflict_details),
                        errorCode: String(existing.conflict_code || 'CONFLICT'),
                        errorMessage: String(existing.error_message || 'Recorded conflict'),
                    };
                }
                return {
                    eventId: event.eventId,
                    idempotencyKey: event.idempotencyKey,
                    status: 'REJECTED_VALIDATION',
                    errorCode: String(existing.error_code || 'VALIDATION_ERROR'),
                    errorMessage: String(existing.error_message || 'Previously rejected'),
                };
            }
            // 2. Claim receipt row atomically inside tenant DB transaction
            const receiptId = crypto.randomUUID();
            await txDb.query(`INSERT INTO mobile_offline_outbox_receipts (
           id, organization_id, idempotency_key, event_id, aggregate_type, aggregate_id,
           operation_type, sequence_number, request_hash, actor_type, actor_id,
           center_id, device_id, status, created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'PROCESSING', NOW(), NOW());`, [
                receiptId,
                organizationId,
                event.idempotencyKey,
                event.eventId,
                event.aggregateType.toUpperCase(),
                event.aggregateId,
                event.operationType,
                event.sequenceNumber,
                requestHash,
                event.actorType,
                event.actorId,
                authorizedCenterId,
                event.deviceId,
            ]);
            // 3. Optimistic concurrency & entity ownership verification
            const entityRes = await txDb.query(`SELECT * FROM mobile_offline_entity_versions
         WHERE organization_id = $1 AND entity_type = $2 AND entity_id = $3
         LIMIT 1;`, [organizationId, event.aggregateType.toUpperCase(), event.aggregateId]);
            const existingEntity = entityRes.rows[0] || null;
            const existingServerVersion = existingEntity ? Number(existingEntity.server_version) : null;
            const existingSnapshot = existingEntity
                ? parseJsonObject(existingEntity.payload_json)
                : null;
            // Cross-actor overwrite check on shared entity IDs
            if (existingEntity &&
                (String(existingEntity.actor_type) !== event.actorType ||
                    String(existingEntity.actor_id) !== event.actorId)) {
                await txDb.query(`UPDATE mobile_offline_outbox_receipts
           SET status = 'REJECTED', error_code = 'CROSS_ACTOR_ENTITY_ACCESS',
               error_message = 'Entity belongs to another actor', updated_at = NOW()
           WHERE id = $1;`, [receiptId]);
                return {
                    eventId: event.eventId,
                    idempotencyKey: event.idempotencyKey,
                    status: 'REJECTED_AUTH',
                    errorCode: 'CROSS_ACTOR_ENTITY_ACCESS',
                    errorMessage: 'Target offline entity belongs to a different actor',
                };
            }
            if (existingEntity && Boolean(existingEntity.is_deleted) && event.operationType !== 'CREATE') {
                await txDb.query(`UPDATE mobile_offline_outbox_receipts
           SET status = 'CONFLICT', server_record_id = $2, server_version = $3,
               conflict_code = 'SERVER_DELETED', conflict_details = $4::jsonb,
               error_code = 'SERVER_DELETED', error_message = 'Server record has already been deleted',
               updated_at = NOW()
           WHERE id = $1;`, [
                    receiptId,
                    String(existingEntity.id),
                    existingServerVersion,
                    JSON.stringify(existingSnapshot || {}),
                ]);
                return {
                    eventId: event.eventId,
                    idempotencyKey: event.idempotencyKey,
                    status: 'CONFLICT',
                    conflictType: 'SERVER_DELETED',
                    serverRecordId: String(existingEntity.id),
                    serverVersion: existingServerVersion,
                    serverSnapshot: existingSnapshot,
                    errorCode: 'SERVER_DELETED',
                    errorMessage: 'Server record has been deleted; review conflict safely',
                };
            }
            if (existingEntity && !Boolean(existingEntity.is_deleted) && event.operationType === 'CREATE') {
                const conflictType = String(existingEntity.last_device_id) !== event.deviceId
                    ? 'CONCURRENT_DEVICE_UPDATE'
                    : 'DUPLICATE_CONFLICT';
                await txDb.query(`UPDATE mobile_offline_outbox_receipts
           SET status = 'CONFLICT', server_record_id = $2, server_version = $3,
               conflict_code = $4, conflict_details = $5::jsonb,
               error_code = $4, error_message = 'Entity already exists on server',
               updated_at = NOW()
           WHERE id = $1;`, [
                    receiptId,
                    String(existingEntity.id),
                    existingServerVersion,
                    conflictType,
                    JSON.stringify(existingSnapshot || {}),
                ]);
                return {
                    eventId: event.eventId,
                    idempotencyKey: event.idempotencyKey,
                    status: 'CONFLICT',
                    conflictType,
                    serverRecordId: String(existingEntity.id),
                    serverVersion: existingServerVersion,
                    serverSnapshot: existingSnapshot,
                    errorCode: conflictType,
                    errorMessage: 'Entity already exists on server',
                };
            }
            if (event.expectedServerVersion !== undefined &&
                event.expectedServerVersion !== null &&
                existingServerVersion !== null &&
                event.expectedServerVersion !== existingServerVersion) {
                const conflictType = existingEntity && String(existingEntity.last_device_id) !== event.deviceId
                    ? 'CONCURRENT_DEVICE_UPDATE'
                    : 'STALE_VERSION';
                await txDb.query(`UPDATE mobile_offline_outbox_receipts
           SET status = 'CONFLICT', server_record_id = $2, server_version = $3,
               conflict_code = $4, conflict_details = $5::jsonb,
               error_code = $4, error_message = 'Local version is older than server version',
               updated_at = NOW()
           WHERE id = $1;`, [
                    receiptId,
                    existingEntity ? String(existingEntity.id) : null,
                    existingServerVersion,
                    conflictType,
                    JSON.stringify(existingSnapshot || {}),
                ]);
                return {
                    eventId: event.eventId,
                    idempotencyKey: event.idempotencyKey,
                    status: 'CONFLICT',
                    conflictType,
                    serverRecordId: existingEntity ? String(existingEntity.id) : null,
                    serverVersion: existingServerVersion,
                    serverSnapshot: existingSnapshot,
                    errorCode: conflictType,
                    errorMessage: `Expected serverVersion ${event.expectedServerVersion} does not match current serverVersion ${existingServerVersion}`,
                };
            }
            // 3b. D4.4 Provisional business validation against server measurement unit / rate changes
            const aggUpper = event.aggregateType.toUpperCase();
            if (aggUpper === 'MILK_COLLECTION' && authorizedCenterId) {
                const centerCfgRes = await txDb.query(`SELECT cs.weight_measurement_unit
           FROM center_settings cs
           JOIN dairy_centers dc ON dc.id = cs.center_id
           WHERE cs.center_id = $1 AND dc.organization_id = $2
           LIMIT 1;`, [authorizedCenterId, organizationId]);
                const serverModeRaw = String(centerCfgRes.rows[0]?.weight_measurement_unit || '').toUpperCase();
                const serverUnit = serverModeRaw.includes('KG') ? 'KG' : serverModeRaw.includes('LITER') ? 'LITERS' : null;
                const offlineUnit = String(event.payload?.measurementUnit || '').toUpperCase();
                if (serverUnit && offlineUnit && serverUnit !== offlineUnit) {
                    await txDb.query(`UPDATE mobile_offline_outbox_receipts
             SET status = 'CONFLICT', conflict_code = 'RATE_OR_MEASUREMENT_CHANGED',
                 conflict_details = $2::jsonb, error_code = 'RATE_OR_MEASUREMENT_CHANGED',
                 error_message = 'Center measurement unit changed while device was offline',
                 updated_at = NOW()
             WHERE id = $1;`, [receiptId, JSON.stringify({ serverMeasurementUnit: serverUnit, offlineUnit })]);
                    return {
                        eventId: event.eventId,
                        idempotencyKey: event.idempotencyKey,
                        status: 'CONFLICT',
                        conflictType: 'RATE_OR_MEASUREMENT_CHANGED',
                        serverVersion: existingServerVersion,
                        serverSnapshot: { serverMeasurementUnit: serverUnit },
                        errorCode: 'RATE_OR_MEASUREMENT_CHANGED',
                        errorMessage: `Center measurement mode changed to ${serverUnit}; offline capture (${offlineUnit}) requires supervisor review.`,
                    };
                }
            }
            // 4. Persist versioned server entity & finalize APPLIED receipt
            const nextServerVersion = (existingServerVersion ?? 0) + 1;
            const serverRecordId = existingEntity ? String(existingEntity.id) : crypto.randomUUID();
            const isDeleted = event.operationType === 'DELETE';
            let liveRateMetadata = {};
            if (aggUpper === 'MILK_COLLECTION' && !isDeleted) {
                const providedRate = Number(event.payload?.appliedRatePerUnit ?? 0);
                const hasValidProvidedRate = Number.isFinite(providedRate) && providedRate > 0;
                if (!hasValidProvidedRate) {
                    const targetCenterId = String(authorizedCenterId || event.payload?.centerId || '').trim();
                    const milkCategoryRaw = String(event.payload?.milkCategory || 'COW').trim().toUpperCase();
                    const milkCategory = milkCategoryRaw === 'BUFFALO' ? MilkCategory.BUFFALO : MilkCategory.COW;
                    const netWeight = Number(event.payload?.netWeight ?? 0);
                    const fatPercentage = Number(event.payload?.fatPercentage ?? 0);
                    const snfPercentage = event.payload?.snfPercentage !== null && event.payload?.snfPercentage !== undefined
                        ? Number(event.payload.snfPercentage)
                        : null;
                    const rawDegree = event.payload?.degreeValue !== null && event.payload?.degreeValue !== undefined
                        ? event.payload.degreeValue
                        : event.payload?.clrDensity;
                    const degreeValue = rawDegree !== null && rawDegree !== undefined ? Number(rawDegree) : null;
                    const pinnedVersionId = typeof event.payload?.rateChartVersionId === 'string' &&
                        UUID_REGEX.test(event.payload.rateChartVersionId.trim())
                        ? event.payload.rateChartVersionId.trim()
                        : undefined;
                    const explicitUnit = String(event.payload?.measurementUnit || '').trim().toUpperCase() || undefined;
                    const businessDate = event.payload?.businessDate
                        ? String(event.payload.businessDate).slice(0, 10)
                        : undefined;
                    if (targetCenterId && Number.isFinite(netWeight) && netWeight > 0 && Number.isFinite(fatPercentage) && fatPercentage > 0) {
                        try {
                            const liveCalc = await RateService.calculateRate(targetCenterId, organizationId, milkCategory, fatPercentage, snfPercentage, netWeight, pinnedVersionId, businessDate, explicitUnit, degreeValue);
                            liveRateMetadata = {
                                appliedRatePerUnit: liveCalc.appliedRate,
                                liveRateTotalAmount: liveCalc.totalAmount,
                                rateChartVersionId: liveCalc.rateVersionId,
                                rateChartVersion: liveCalc.rateVersionNumber,
                                axesMode: liveCalc.axesMode,
                                rateCalculationSource: pinnedVersionId
                                    ? 'SERVER_PINNED_VERSION_ON_SYNC'
                                    : 'SERVER_LIVE_RATE_ON_SYNC',
                            };
                        }
                        catch (rateErr) {
                            const errCode = String(rateErr?.code || '');
                            liveRateMetadata = {
                                rateCalculationSource: errCode.includes('NOT_FOUND') || errCode.includes('NO_ACTIVE')
                                    ? 'PENDING_ACTIVE_RATE_CHART'
                                    : 'LIVE_RATE_REQUIRES_REVIEW',
                                rateResolutionErrorCode: errCode || 'RATE_CALCULATION_FAILED',
                            };
                        }
                    }
                }
            }
            const storedPayload = {
                ...event.payload,
                ...liveRateMetadata,
                serverVersion: nextServerVersion,
                syncedAt: new Date().toISOString(),
            };
            if (existingEntity) {
                await txDb.query(`UPDATE mobile_offline_entity_versions
           SET center_id = $2, last_device_id = $3, server_version = $4,
               is_deleted = $5, payload_json = $6::jsonb, updated_at = NOW()
           WHERE id = $1;`, [
                    serverRecordId,
                    authorizedCenterId,
                    event.deviceId,
                    nextServerVersion,
                    isDeleted,
                    JSON.stringify(storedPayload),
                ]);
            }
            else {
                await txDb.query(`INSERT INTO mobile_offline_entity_versions (
             id, organization_id, center_id, entity_type, entity_id,
             actor_type, actor_id, last_device_id, server_version,
             is_deleted, payload_json, created_at, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, NOW(), NOW());`, [
                    serverRecordId,
                    organizationId,
                    authorizedCenterId,
                    event.aggregateType.toUpperCase(),
                    event.aggregateId,
                    event.actorType,
                    event.actorId,
                    event.deviceId,
                    nextServerVersion,
                    isDeleted,
                    JSON.stringify(storedPayload),
                ]);
            }
            await txDb.query(`UPDATE mobile_offline_outbox_receipts
         SET status = 'APPLIED', server_record_id = $2, server_version = $3,
             response_snapshot = $4::jsonb, updated_at = NOW()
         WHERE id = $1;`, [receiptId, serverRecordId, nextServerVersion, JSON.stringify(storedPayload)]);
            // 5. Upsert per-actor/device sync cursor cleanly
            const cursorVal = `${new Date().toISOString()}:${receiptId}`;
            await txDb.query(`INSERT INTO mobile_offline_sync_cursors (
           id, organization_id, actor_type, actor_id, device_id, resource,
           last_cursor, last_synced_at, created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, 'outbox', $6, NOW(), NOW(), NOW())
         ON CONFLICT (organization_id, actor_type, actor_id, device_id, resource)
         DO UPDATE SET last_cursor = excluded.last_cursor,
                       last_synced_at = NOW(),
                       updated_at = NOW();`, [
                crypto.randomUUID(),
                organizationId,
                event.actorType,
                event.actorId,
                event.deviceId,
                cursorVal,
            ]);
            return {
                eventId: event.eventId,
                idempotencyKey: event.idempotencyKey,
                status: 'APPLIED',
                serverRecordId,
                serverVersion: nextServerVersion,
                serverSnapshot: storedPayload,
            };
        });
    }
    async getActorSyncStatus(req, deviceId) {
        const caller = this.assertCallerAllowed(req);
        if (deviceId && caller.mobileDeviceId && deviceId !== caller.mobileDeviceId) {
            throw new ForbiddenError('Cannot inspect sync cursors for another device', 'DEVICE_IDENTITY_MISMATCH');
        }
        const tenantDb = await tenantDbManager.getStrictTenantDb(caller.organizationId);
        const { countsRes, cursorsRes } = await tenantDb.withTransaction(async (txDb) => {
            const counts = await txDb.query(`SELECT status, COUNT(*)::int AS cnt
         FROM mobile_offline_outbox_receipts
         WHERE organization_id = $1 AND actor_type = $2 AND actor_id = $3
         GROUP BY status;`, [caller.organizationId, caller.actorType, caller.actorId]);
            const cursorParams = [
                caller.organizationId,
                caller.actorType,
                caller.actorId,
            ];
            let deviceClause = '';
            if (deviceId || caller.mobileDeviceId) {
                deviceClause = 'AND device_id = $4';
                cursorParams.push(deviceId || caller.mobileDeviceId);
            }
            const cursors = await txDb.query(`SELECT resource, device_id, last_cursor, last_synced_at, updated_at
         FROM mobile_offline_sync_cursors
         WHERE organization_id = $1 AND actor_type = $2 AND actor_id = $3 ${deviceClause}
         ORDER BY updated_at DESC;`, cursorParams);
            return { countsRes: counts, cursorsRes: cursors };
        });
        const receiptCounts = {
            PROCESSING: 0,
            APPLIED: 0,
            CONFLICT: 0,
            REJECTED: 0,
        };
        for (const row of countsRes.rows) {
            receiptCounts[String(row.status)] = Number(row.cnt || 0);
        }
        return {
            organizationId: caller.organizationId,
            actorType: caller.actorType,
            actorId: caller.actorId,
            receiptCounts,
            cursors: cursorsRes.rows,
        };
    }
}
export const mobileOfflineSyncService = new MobileOfflineSyncService();
//# sourceMappingURL=MobileOfflineSyncService.js.map