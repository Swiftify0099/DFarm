import crypto from 'node:crypto';
import { MilkCollectionTransaction } from '../../../domain/entities/MilkCollectionTransaction.js';
import { buildBoundedIdempotencyKey } from '../../../shared/utils/idempotency.js';
import { CustomerNotFoundError, SessionClosedError, SessionConflictError, DomainValidationError, ForbiddenTenantError, } from '../../../domain/errors/index.js';
import { validateMeasurementCaptureAgainstConfig, validateCategoryPricingMeasurements, } from '@dfarm/shared-types';
import { snfFormulaService } from '../../services/SnfFormulaService.js';
import { dairyMeasurementConfigService } from '../../services/DairyMeasurementConfigService.js';
import { getAuthoritativeServerTimeContext } from '../../services/DairyTimeService.js';
import { reconcileScheduledShiftSession } from '../sessions/ShiftSessionUseCases.js';
import { FatPercentage, SnfPercentage, MilkWeight } from '../../../domain/value-objects/index.js';
import { financialPolicyResolutionService } from '../../../domain/services/FinancialPolicyResolutionService.js';
import { getServerNow } from '../../../shared/time/serverClock.js';
export class ProcessMilkIntakeUseCase {
    customerRepo;
    sessionRepo;
    transactionRepo;
    rateChartRepo;
    ledgerRepo;
    constructor(customerRepo, sessionRepo, transactionRepo, rateChartRepo, ledgerRepo) {
        this.customerRepo = customerRepo;
        this.sessionRepo = sessionRepo;
        this.transactionRepo = transactionRepo;
        this.rateChartRepo = rateChartRepo;
        this.ledgerRepo = ledgerRepo;
    }
    async execute(dto) {
        if (!dto.organizationId || !dto.organizationId.trim()) {
            throw new DomainValidationError('Authenticated organization ID is required for collection processing');
        }
        const orgId = dto.organizationId.trim();
        // 1. Idempotency Check with Tenant Scoping
        const idempotencyKey = buildBoundedIdempotencyKey(dto.idempotencyKey ||
            `IDEM-${dto.customerId}-${dto.sessionId || dto.sessionCode}-${dto.weightLiters}-${dto.fatPercentage}`, 'IDEM');
        const existingTxn = await this.transactionRepo.findByIdempotencyKey(idempotencyKey, orgId);
        if (existingTxn) {
            const ledger = await this.ledgerRepo.findByCustomer(existingTxn.customerId, orgId);
            return {
                transaction: existingTxn,
                receiptNumber: `RCP-${existingTxn.id.substring(0, 8).toUpperCase()}`,
                customerBalanceAfter: ledger?.currentBalance || 0.0,
                isIdempotentReplay: true,
            };
        }
        // 2. Verify Customer & Permissions
        const customer = await this.customerRepo.findById(dto.customerId, orgId);
        if (!customer) {
            throw new CustomerNotFoundError(dto.customerId);
        }
        if (customer.organizationId.toLowerCase() !== orgId.toLowerCase()) {
            throw new ForbiddenTenantError('Cross-dairy collection blocked: customer belongs to a different organization.');
        }
        customer.validateCanDeliver(dto.milkCategory);
        // 3. Automatic Shift Resolution & Lazy Reconciliation (fail closed with 409 SHIFT_CLOSED before field validation)
        const resolvedOrgId = orgId;
        const effectiveDeviceId = (dto.deviceId || 'KIOSK_MAIN').trim();
        const serverClock = await getAuthoritativeServerTimeContext({
            organizationId: resolvedOrgId,
            centerId: customer.centerId || undefined,
            now: dto.now,
        });
        if (!serverClock.isCollectionOpen || !serverClock.shift) {
            if (customer.centerId) {
                await reconcileScheduledShiftSession(this.sessionRepo, {
                    centerId: customer.centerId,
                    organizationId: resolvedOrgId,
                    operatorId: dto.operatorId,
                    operatorName: dto.operatorName,
                    deviceIdentifier: effectiveDeviceId,
                    now: dto.now,
                    autoOpenIfWindowActive: false,
                });
            }
            throw new SessionConflictError(`Milk collection is closed outside scheduled shift hours. ${serverClock.nextWindowLabel}.`, 'SHIFT_CLOSED', {
                serverBusinessDate: serverClock.businessDate,
                nextShift: serverClock.nextShift,
                nextWindowLabel: serverClock.nextWindowLabel,
                nextWindowStartIso: serverClock.nextWindowStartIso,
            });
        }
        let session = dto.sessionId
            ? await this.sessionRepo.findById(dto.sessionId, resolvedOrgId)
            : null;
        if (!session && dto.sessionCode) {
            session = await this.sessionRepo.findByCode(dto.sessionCode, resolvedOrgId);
        }
        if (session) {
            if (session.organizationId.toLowerCase() !== resolvedOrgId.toLowerCase()) {
                throw new ForbiddenTenantError('Cross-dairy collection blocked: session belongs to a different organization.');
            }
            if (session.centerId && customer.centerId && session.centerId !== customer.centerId) {
                throw new DomainValidationError(`Session '${session.sessionCode}' belongs to a different collection center than customer ${customer.farmerCode}.`, 'SESSION_CENTER_MISMATCH');
            }
            const matchesActiveWindow = session.businessDate === serverClock.businessDate &&
                session.shift === serverClock.shift;
            if (!session.isOpen) {
                if (matchesActiveWindow) {
                    throw new SessionClosedError(session.sessionCode);
                }
                // Client held a previously auto-closed past shift session reference across rollover -> resolve current active session
                session = null;
            }
            else if (!matchesActiveWindow) {
                // Stale OPEN session from previous shift/date: lazily auto-close it before opening current scheduled shift
                session.close(dto.operatorId || session.openingOperatorId, 'Auto Shift Scheduler');
                await this.sessionRepo.save(session);
                session = null;
            }
        }
        if (!session) {
            const targetCenterId = customer.centerId;
            if (!targetCenterId) {
                throw new DomainValidationError('Valid collection center is required for shift session resolution.', 'MISSING_CENTER_ID');
            }
            const reconciled = await reconcileScheduledShiftSession(this.sessionRepo, {
                centerId: targetCenterId,
                organizationId: resolvedOrgId,
                operatorId: dto.operatorId,
                operatorName: dto.operatorName,
                deviceIdentifier: effectiveDeviceId,
                now: dto.now,
                autoOpenIfWindowActive: true,
            });
            session = reconciled.session;
        }
        if (!session || !session.isOpen) {
            throw new SessionClosedError(dto.sessionCode || dto.sessionId || 'Unknown');
        }
        // 4. Validate Dairy Measurement Configuration (capture allow-list) & Domain Value Objects
        const measurementConfig = await dairyMeasurementConfigService.getActiveConfig(orgId, customer.centerId);
        const hasExplicitDegree = dto.degreeValue !== undefined && dto.degreeValue !== null;
        const hasClrDensity = dto.clrDensity !== undefined && dto.clrDensity !== null;
        const isInternalClrDerivationOnly = !hasExplicitDegree &&
            hasClrDensity &&
            !measurementConfig.degreeEnabled &&
            measurementConfig.snfEnabled &&
            dto.provenance?.snfSource === 'DERIVED';
        if (isInternalClrDerivationOnly && !Number.isFinite(Number(dto.clrDensity))) {
            throw new DomainValidationError('CLR density used for SNF derivation must be a finite number.', 'INVALID_MEASUREMENT_VALUE');
        }
        // Layer 1 Validation: global capture policy (independent from category pricing axes)
        const rawCandidateDegree = isInternalClrDerivationOnly ? null : (dto.degreeValue ?? dto.clrDensity ?? null);
        const rawCandidateSnf = dto.snfPercentage !== undefined ? dto.snfPercentage : null;
        const captureValidation = validateMeasurementCaptureAgainstConfig({
            config: measurementConfig,
            milkCategory: dto.milkCategory,
            weightLiters: dto.weightLiters,
            fatPercentage: dto.fatPercentage,
            snfPercentage: rawCandidateSnf,
            degreeValue: rawCandidateDegree,
            clrValue: isInternalClrDerivationOnly ? Number(dto.clrDensity) : null,
            snfSource: dto.provenance?.snfSource ?? null,
            allowInternalClrHelper: isInternalClrDerivationOnly,
        });
        if (!captureValidation.isValid) {
            throw new DomainValidationError(captureValidation.errors.join('; ') || 'Measurement inputs failed dairy capture configuration validation', captureValidation.errorCode || 'MEASUREMENT_CONFIG_VIOLATION', captureValidation.conflictDetails);
        }
        const effectiveDegree = captureValidation.normalized.degreeValue;
        const effectiveSnf = captureValidation.normalized.snfPercentage;
        // 5. Category-Aware Active Rate Chart Lookup & Authoritative Calculation
        const rateChart = await this.rateChartRepo.getActiveRateChart(customer.centerId, customer.organizationId, dto.milkCategory, session.businessDate);
        // Layer 2 Validation: category chart owns pricing axes; enforce capture compatibility and chart-required readings
        const chartAxesMode = rateChart.requireResolvedAxesMode();
        const pricingValidation = validateCategoryPricingMeasurements({
            config: measurementConfig,
            chart: {
                ...rateChart.toAuthoritativeChartInput(),
                axesMode: chartAxesMode,
                organizationId: orgId,
                centerId: rateChart.centerId ?? customer.centerId ?? null,
                centerScope: rateChart.centerScope,
            },
            milkCategory: dto.milkCategory,
            fatPercentage: captureValidation.normalized.fatPercentage,
            snfPercentage: effectiveSnf,
            degreeValue: effectiveDegree,
        });
        if (!pricingValidation.isValid) {
            throw new DomainValidationError(pricingValidation.errors.join('; ') || `Measurement inputs do not satisfy active ${dto.milkCategory} rate chart requirements.`, pricingValidation.errorCode || 'RATE_CHART_REQUIRES_DISABLED_MEASUREMENT', pricingValidation.conflictDetails);
        }
        new MilkWeight(dto.weightLiters);
        new FatPercentage(dto.fatPercentage, dto.milkCategory);
        if (effectiveSnf !== null) {
            new SnfPercentage(effectiveSnf, dto.milkCategory);
        }
        const pricingSnfValue = pricingValidation.pricingInputs.snfPercentage;
        const pricingDegreeValue = pricingValidation.pricingInputs.degreeValue;
        const calculation = await financialPolicyResolutionService.calculateAuthoritativePrice({
            rateChart,
            milkCategory: dto.milkCategory,
            weightLiters: dto.weightLiters,
            fatPercentage: dto.fatPercentage,
            snfPercentage: pricingSnfValue,
            degreeValue: pricingDegreeValue,
            businessDate: session.businessDate,
        });
        const appliedRate = calculation.ratePerLiter;
        const totalAmount = calculation.totalAmount;
        // 6. Resolve SNF formula metadata if derived & capture authoritative timestamps
        const serverReceivedAt = getServerNow(dto.now).toISOString();
        const deviceCapturedAt = dto.deviceCapturedAt || serverReceivedAt;
        let effectiveProvenance = dto.provenance ? { ...dto.provenance } : undefined;
        if (effectiveProvenance?.snfSource === 'DERIVED' && !effectiveProvenance.snfFormulaVersion) {
            try {
                const formula = await snfFormulaService.getActiveFormula(resolvedOrgId, customer.centerId);
                effectiveProvenance.snfFormulaVersion = formula.versionNumber;
                effectiveProvenance.snfFormulaExpression = `${formula.formulaName} (CLR/${formula.clrDivisor} + ${formula.fatCoefficient}*FAT + ${formula.constantOffset})`;
            }
            catch { }
        }
        // 7. Instantiate MilkCollectionTransaction Entity
        const transactionId = crypto.randomUUID();
        const transactionCode = `TXN-${transactionId.substring(0, 8).toUpperCase()}`;
        const transaction = new MilkCollectionTransaction({
            id: transactionId,
            transactionCode,
            sessionId: session.id,
            dairyId: customer.organizationId,
            centerId: customer.centerId,
            customerId: customer.id,
            customerCode: customer.farmerCode,
            customerName: customer.fullName,
            timestamp: deviceCapturedAt,
            date: session.businessDate,
            shift: session.shift,
            milkCategory: dto.milkCategory,
            weightLiters: dto.weightLiters,
            measurementUnit: dto.measurementUnit === 'KG' ? 'KG' : 'LITERS',
            fatPercentage: dto.fatPercentage,
            snfPercentage: effectiveSnf,
            clrDensity: effectiveDegree,
            temperatureC: dto.temperatureC ?? null,
            appliedRatePerLiter: appliedRate,
            rateChartVersion: rateChart.version,
            rateChartVersionId: rateChart.versionId || null,
            axesMode: chartAxesMode,
            measurementConfigId: measurementConfig.id || null,
            measurementConfigVersion: measurementConfig.versionNumber,
            pricingRule: calculation.snapshot.calculationRule,
            appliedRateSnapshot: { ...calculation.snapshot },
            totalAmount,
            identificationMethod: dto.identificationMethod,
            syncStatus: 'SYNCED_CLOUD',
            deviceId: dto.deviceId || session.deviceIdentifier,
            operatorName: dto.operatorName,
            idempotencyKey,
            deviceCapturedAt,
            serverReceivedAt,
            syncedAt: serverReceivedAt,
            provenance: effectiveProvenance || null,
        });
        // 7. Atomic DB Persistence (Collection Insert + Session Tally + Farmer Ledger Credit in ONE Transaction)
        return await this.transactionRepo.saveAtomicIntake({
            transaction,
            session,
            totalAmount,
            weightLiters: dto.weightLiters,
            fatPercentage: dto.fatPercentage,
            snfPercentage: effectiveSnf ?? 0,
            milkCategory: dto.milkCategory,
            customerId: customer.id,
            organizationId: resolvedOrgId,
            centerId: customer.centerId,
            operatorId: dto.operatorId,
            operatorName: dto.operatorName,
            appliedRate,
        });
    }
}
export class GetCustomerCollectionHistoryUseCase {
    transactionRepo;
    constructor(transactionRepo) {
        this.transactionRepo = transactionRepo;
    }
    async execute(customerId, limit = 50, offset = 0, organizationId, filters) {
        if (!organizationId || !organizationId.trim()) {
            throw new DomainValidationError('Authenticated organization ID is required for collection history lookup.', 'MISSING_ORGANIZATION_ID');
        }
        const records = await this.transactionRepo.listByCustomer(customerId, limit, offset, organizationId, filters);
        return records.map((r) => r.toJSON());
    }
}
export class GetMonthlyMilkSummaryUseCase {
    transactionRepo;
    constructor(transactionRepo) {
        this.transactionRepo = transactionRepo;
    }
    async execute(customerId, monthYear, organizationId) {
        if (!organizationId || !organizationId.trim()) {
            throw new DomainValidationError('Authenticated organization ID is required for monthly milk summary.', 'MISSING_ORGANIZATION_ID');
        }
        const my = monthYear || new Date().toISOString().substring(0, 7); // YYYY-MM
        return this.transactionRepo.getMonthlySummary(customerId, my, organizationId);
    }
}
//# sourceMappingURL=MilkIntakeUseCases.js.map