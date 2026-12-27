import { apiClient } from './api-client';
import {
  assertOnlineForSensitiveBusinessAction,
  createOperationIdempotencyKey,
} from '../features/business/queryLifecycle';

export interface DairyCenterOption {
  id: string;
  code: string;
  name: string;
  villageTown: string | null;
  district: string | null;
  status: string;
}

export interface CustomerDetailProfile {
  id: string;
  organizationId: string;
  centerId: string | null;
  centerName: string | null;
  farmerCode: string;
  fullName: string;
  maskedPhone: string | null;
  village: string | null;
  status: string;
  registrationStatus: string;
  categories: string[];
  isBiometricEnrolled: boolean;
  bankVerificationStatus: string | null;
  ledgerBalance: number | null;
}

export interface DairyMeasurementConfigSummary {
  organizationId: string;
  centerId: string | null;
  configScope: 'ORGANIZATION_WIDE' | 'CENTER_SPECIFIC';
  isSavedConfig: boolean;
  versionNumber: number;
  /** @deprecated Global pricingAxesMode carries no pricing authority; category charts own pricing axes. */
  pricingAxesMode: 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE' | null;
  fatEnabled: boolean;
  fatRequired: boolean;
  fatUsedForRate: boolean;
  snfEnabled: boolean;
  snfRequired: boolean;
  snfUsedForRate: boolean;
  degreeEnabled: boolean;
  degreeRequired: boolean;
  degreeUsedForRate: boolean;
  degreeFieldMeaning: 'CLR_LACTOMETER_DEGREE';
  degreeUnit: 'CLR';
  measurementUnit: 'KG' | 'LITERS';
  fatMin: number | null;
  fatMax: number | null;
  snfMin: number | null;
  snfMax: number | null;
  degreeMin: number | null;
  degreeMax: number | null;
  morningShiftStartHour: number;
  morningShiftEndHour: number;
  eveningShiftStartHour: number;
  eveningShiftEndHour: number;
  source: string;
  tenantFallbackReason?: string | null;
  isLegacySchema?: boolean;
}

export type MeasurementConfigLoadErrorCode =
  | 'MISSING_CONFIG'
  | 'SCHEMA_ERROR'
  | 'SCHEMA_NOT_READY'
  | 'DATABASE_UNAVAILABLE';

export class MeasurementConfigLoadError extends Error {
  public readonly code: MeasurementConfigLoadErrorCode;

  constructor(code: MeasurementConfigLoadErrorCode, message: string) {
    super(message);
    this.name = 'MeasurementConfigLoadError';
    this.code = code;
  }
}

export type MeasurementConfigLoadState =
  | { status: 'loading' }
  | { status: 'ready'; config: DairyMeasurementConfigSummary }
  | { status: 'error'; error: string; code?: string };

export interface MilkRatePreviewResult {
  milkCategory: 'COW' | 'BUFFALO';
  rateChartId?: string | null;
  rateChartVersionId: string | null;
  rateChartVersion: number | null;
  axesMode: string;
  fatPercentage: number;
  snfPercentage: number | null;
  degreeValue: number | null;
  weightLiters: number;
  ratePerLiter: number;
  totalAmount: number;
  calculationRule?: string | null;
  roundingMode?: string | null;
}

export interface MilkIntakeProvenancePayload {
  weightSource?: 'SCALE' | 'MANUAL' | 'ANALYZER' | 'DERIVED';
  fatSource?: 'ANALYZER' | 'MANUAL' | 'DERIVED';
  snfSource?: 'ANALYZER' | 'MANUAL' | 'DERIVED';
  clrSource?: 'ANALYZER' | 'MANUAL' | 'DERIVED';
  manualOverride?: boolean;
  overrideReason?: string | null;
  rawScaleFrame?: string | null;
  rawAnalyzerFrame?: string | null;
  scaleDeviceId?: string | null;
  analyzerDeviceId?: string | null;
  snfFormulaVersion?: number | null;
  snfFormulaExpression?: string | null;
}

export interface MilkIntakeCommitResult {
  collectionId: string;
  receiptNumber: string;
  customerId: string;
  farmerCode: string;
  farmerName: string;
  totalAmount: number;
  appliedRatePerLiter: number;
  rateChartVersion?: number | null;
  rateChartVersionId?: string | null;
  axesMode?: string | null;
  measurementUnit?: 'KG' | 'LITERS' | null;
  fatPercentage?: number | null;
  snfPercentage?: number | null;
  clrDensity?: number | null;
  shift?: string | null;
  collectedAt?: string | null;
  customerBalanceAfter: number | null;
  isIdempotentReplay: boolean;
}

export interface PayableCustomerSummary {
  customerId: string;
  farmerCode: string;
  fullName: string;
  centerId: string | null;
  payableBalance: number;
  bankVerificationStatus: string;
  openBillsCount: number;
  openBills: Array<{
    id: string;
    periodStart: string | null;
    periodEnd: string | null;
    netPayable: number;
    remainingPayable: number;
    paymentStatus: string;
  }>;
}

export interface CustomerLedgerSnapshot {
  customerId: string;
  currentBalance: number;
  totalMilkEarnings: number;
  totalDeductions: number;
  totalAdvances: number;
  totalPayouts: number;
}

export interface BonusSchemeItem {
  id: string;
  periodId: string | null;
  name: string;
  financialYear: string;
  calculationModel: string;
  status: string;
  totalAllocatedAmount: number;
  eligibleCount: number;
}

export interface FeedCategoryOption {
  id: string;
  code: string;
  name: string;
}

export interface FeedMovementItem {
  id: string;
  productName: string;
  movementType: string;
  quantity: number;
  baseUnit: string;
  createdAt: string | null;
}

export interface FeedSaleItem {
  id: string;
  invoiceNumber: string;
  customerName: string;
  productName: string;
  quantity: number;
  baseUnit: string;
  totalAmount: number;
  paymentMode: string;
  createdAt: string | null;
}

export interface RetailSaleListItem {
  id: string;
  saleCode: string;
  buyerName: string;
  milkCategory: string;
  quantityLiters: number;
  netAmount: number;
  paidAmount: number;
  balanceAmount: number;
  paymentMode: string;
  status: string;
  businessDate: string;
}

export interface BulkBuyerItem {
  id: string;
  buyerCode: string;
  name: string;
  buyerType: string;
  defaultCowRate: number | null;
  defaultBuffaloRate: number | null;
  defaultMixedRate: number | null;
  isActive: boolean;
}

export interface BulkDispatchItem {
  id: string;
  challanNumber: string;
  buyerId: string;
  buyerName: string;
  milkCategory: string;
  dispatchedQuantityLiters: number;
  acceptedQuantityLiters: number | null;
  netReceivableAmount: number;
  settledAmount: number;
  status: string;
  dispatchDate: string;
}

export interface DairySalesRateItem {
  id: string;
  milkCategory: string;
  ratePerLiter: number;
  effectiveFrom: string | null;
  isActive: boolean;
}

export interface RateChartCellItem {
  fatPercentage: number;
  snfPercentage: number | null;
  degreeValue: number | null;
  ratePerLiter: number;
}

export interface RfidCardItem {
  id: string;
  cardUid: string;
  cardPurpose: string;
  customerId: string | null;
  customerCode: string | null;
  customerName: string | null;
  assignedCenterId: string | null;
  status: string;
}

export interface DairyStaffMemberItem {
  id: string;
  fullName: string;
  role: string;
  status: string;
  centerName: string | null;
}

function maskSafePhone(raw: unknown): string | null {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 4) return null;
  return `******${digits.slice(-4)}`;
}

export const dairyBusinessService = {
  // -------------------------------------------------------------------------
  // Gate 6.1 — Farmer / Producer Management & Centers
  // -------------------------------------------------------------------------
  async listDairyCenters(): Promise<DairyCenterOption[]> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>('/staff/centers');
    const rows = Array.isArray(res.data?.data) ? res.data.data : [];
    return rows.map((c: any) => ({
      id: String(c.id),
      code: String(c.code || ''),
      name: String(c.name || 'Center'),
      villageTown: c.village_town ? String(c.village_town) : null,
      district: c.district ? String(c.district) : null,
      status: String(c.status || 'ACTIVE'),
    }));
  },

  async getCustomerDetail(customerId: string): Promise<CustomerDetailProfile> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>(`/customers/${encodeURIComponent(customerId)}`);
    const d = res.data?.data ?? res.data ?? {};
    return {
      id: String(d.id || customerId),
      organizationId: String(d.organizationId || d.dairyId || ''),
      centerId: d.centerId || d.primaryCenterId ? String(d.centerId || d.primaryCenterId) : null,
      centerName: d.centerName || d.primaryCenterName ? String(d.centerName || d.primaryCenterName) : null,
      farmerCode: String(d.farmerCode || d.customerCode || '—'),
      fullName: String(d.fullName || 'Farmer'),
      maskedPhone: maskSafePhone(d.maskedPhone ?? d.mobileNumber ?? d.phoneNumber),
      village: d.village ? String(d.village) : d.address?.village ? String(d.address.village) : null,
      status: String(d.status || 'ACTIVE').toUpperCase(),
      registrationStatus: String(d.registrationStatus || d.membershipStatus || d.status || 'PENDING_APPROVAL').toUpperCase(),
      categories: Array.isArray(d.categories)
        ? d.categories.map((x: unknown) => String(x).toUpperCase())
        : Array.isArray(d.permittedCategories)
        ? d.permittedCategories.map((x: unknown) => String(x).toUpperCase())
        : ['COW'],
      isBiometricEnrolled: Boolean(d.isBiometricEnrolled ?? d.biometricStatus?.isEnrolled ?? false),
      bankVerificationStatus: d.bankDetails?.verificationStatus
        ? String(d.bankDetails.verificationStatus)
        : d.bankVerificationStatus
        ? String(d.bankVerificationStatus)
        : null,
      ledgerBalance: d.currentBalance != null ? Number(d.currentBalance) : null,
    };
  },

  async approveCustomer(
    customerId: string,
    payload?: { farmerCode?: string }
  ): Promise<{ message: string; farmerCode: string; status: string }> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.post<any>(
      `/customers/${encodeURIComponent(customerId)}/approve`,
      payload?.farmerCode ? { customerCode: payload.farmerCode.trim() } : {}
    );
    return {
      message: String(res.data?.message || 'Farmer registration approved.'),
      farmerCode: String(res.data?.farmerCode || res.data?.customerCode || ''),
      status: String(res.data?.status || 'APPROVED'),
    };
  },

  async rejectCustomer(customerId: string, reason: string): Promise<{ message: string }> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.post<any>(
      `/customers/${encodeURIComponent(customerId)}/reject`,
      { reason: reason.trim() }
    );
    return { message: String(res.data?.message || 'Registration rejected.') };
  },

  async suspendCustomer(customerId: string, reason: string): Promise<{ message: string }> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.post<any>(
      `/customers/${encodeURIComponent(customerId)}/suspend`,
      { reason: reason.trim() }
    );
    return { message: String(res.data?.message || 'Customer suspended.') };
  },

  async reactivateCustomer(customerId: string): Promise<{ message: string }> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.post<any>(
      `/customers/${encodeURIComponent(customerId)}/reactivate`,
      {}
    );
    return { message: String(res.data?.message || 'Customer reactivated.') };
  },

  async updateCustomerProfile(
    customerId: string,
    patch: { fullName?: string; village?: string; permittedCategories?: Array<'COW' | 'BUFFALO'> }
  ): Promise<{ message: string }> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.patch<any>(
      `/customers/${encodeURIComponent(customerId)}`,
      patch
    );
    return { message: String(res.data?.message || 'Farmer profile updated.') };
  },

  // -------------------------------------------------------------------------
  // Gate 6.2 — Daily Milk Collection, Shift Sessions & Measurement Config
  // -------------------------------------------------------------------------
  async getDairyMeasurementConfig(
    dairyId: string,
    centerId?: string | null
  ): Promise<DairyMeasurementConfigSummary> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>(
      `/dairies/${encodeURIComponent(dairyId)}/measurement-config`,
      { params: centerId ? { centerId } : undefined }
    );
    const envelope = res?.data;
    if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) {
      throw new MeasurementConfigLoadError(
        'SCHEMA_ERROR',
        'Measurement configuration response is invalid or empty.'
      );
    }
    if (envelope.success === false) {
      throw new MeasurementConfigLoadError(
        'SCHEMA_ERROR',
        String(envelope.error || envelope.message || 'Server rejected measurement configuration request.')
      );
    }

    const dataNode = envelope.data;
    const rawSource = String(
      dataNode?.source ??
        dataNode?.diagnostics?.status ??
        dataNode?.activeConfig?.source ??
        ''
    ).trim();
    if (rawSource === 'SCHEMA_NOT_READY') {
      throw new MeasurementConfigLoadError(
        'SCHEMA_NOT_READY',
        'Dairy measurement configuration schema is not ready on the server.'
      );
    }
    if (rawSource === 'DATABASE_UNAVAILABLE') {
      throw new MeasurementConfigLoadError(
        'DATABASE_UNAVAILABLE',
        'Dairy measurement configuration database is currently unavailable.'
      );
    }

    const hasActiveConfigNode = Boolean(
      dataNode &&
        typeof dataNode === 'object' &&
        !Array.isArray(dataNode) &&
        Object.prototype.hasOwnProperty.call(dataNode, 'activeConfig')
    );
    const directLegacyCandidate =
      !hasActiveConfigNode &&
      dataNode &&
      typeof dataNode === 'object' &&
      !Array.isArray(dataNode) &&
      (typeof dataNode.snfEnabled === 'boolean' || typeof dataNode.degreeEnabled === 'boolean')
        ? dataNode
        : null;
    const cfg = hasActiveConfigNode ? dataNode.activeConfig : directLegacyCandidate;

    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) {
      throw new MeasurementConfigLoadError(
        'MISSING_CONFIG',
        'Active measurement configuration is missing from the server response.'
      );
    }

    // Explicit schema validation: never optimistically enable SNF or Degree when fields are missing.
    if (typeof cfg.snfEnabled !== 'boolean') {
      throw new MeasurementConfigLoadError(
        'SCHEMA_ERROR',
        'Measurement configuration is missing explicit boolean field "snfEnabled".'
      );
    }
    if (typeof cfg.degreeEnabled !== 'boolean') {
      throw new MeasurementConfigLoadError(
        'SCHEMA_ERROR',
        'Measurement configuration is missing explicit boolean field "degreeEnabled".'
      );
    }

    if (cfg.snfRequired !== undefined && typeof cfg.snfRequired !== 'boolean') {
      throw new MeasurementConfigLoadError(
        'SCHEMA_ERROR',
        'Measurement configuration field "snfRequired" must be a boolean.'
      );
    }
    if (cfg.snfEnabled && typeof cfg.snfRequired !== 'boolean') {
      throw new MeasurementConfigLoadError(
        'SCHEMA_ERROR',
        'Measurement configuration is missing explicit boolean field "snfRequired" while SNF is enabled.'
      );
    }
    if (!cfg.snfEnabled && cfg.snfRequired === true) {
      throw new MeasurementConfigLoadError(
        'SCHEMA_ERROR',
        'Invalid measurement configuration: snfRequired cannot be true when snfEnabled is false.'
      );
    }

    if (cfg.degreeRequired !== undefined && typeof cfg.degreeRequired !== 'boolean') {
      throw new MeasurementConfigLoadError(
        'SCHEMA_ERROR',
        'Measurement configuration field "degreeRequired" must be a boolean.'
      );
    }
    if (cfg.degreeEnabled && typeof cfg.degreeRequired !== 'boolean') {
      throw new MeasurementConfigLoadError(
        'SCHEMA_ERROR',
        'Measurement configuration is missing explicit boolean field "degreeRequired" while Degree is enabled.'
      );
    }
    if (!cfg.degreeEnabled && cfg.degreeRequired === true) {
      throw new MeasurementConfigLoadError(
        'SCHEMA_ERROR',
        'Invalid measurement configuration: degreeRequired cannot be true when degreeEnabled is false.'
      );
    }

    if (
      cfg.degreeFieldMeaning !== undefined &&
      cfg.degreeFieldMeaning !== 'CLR_LACTOMETER_DEGREE'
    ) {
      throw new MeasurementConfigLoadError(
        'SCHEMA_ERROR',
        `Invalid measurement configuration degreeFieldMeaning: expected 'CLR_LACTOMETER_DEGREE'.`
      );
    }
    if (
      cfg.degreeUnit !== undefined &&
      String(cfg.degreeUnit).trim().toUpperCase() !== 'CLR'
    ) {
      throw new MeasurementConfigLoadError(
        'SCHEMA_ERROR',
        `Invalid measurement configuration degreeUnit: expected 'CLR'.`
      );
    }

    const toNullableFiniteNumber = (val: unknown, fieldName: string): number | null => {
      if (val === undefined || val === null || val === '') return null;
      const num = Number(val);
      if (!Number.isFinite(num)) {
        throw new MeasurementConfigLoadError(
          'SCHEMA_ERROR',
          `Invalid numeric bound "${fieldName}" in measurement configuration.`
        );
      }
      return num;
    };

    const resolvedCenterId =
      typeof cfg.centerId === 'string' && cfg.centerId.trim()
        ? cfg.centerId.trim()
        : null;
    const rawUnit = String(cfg.measurementUnit ?? cfg.defaultMeasurementUnit ?? 'LITERS')
      .trim()
      .toUpperCase();
    const measurementUnit: 'KG' | 'LITERS' = rawUnit === 'KG' ? 'KG' : 'LITERS';
    const rawAxes = cfg.pricingAxesMode;
    const pricingAxesMode: 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE' | null =
      rawAxes === 'FAT_ONLY' || rawAxes === 'FAT_SNF' || rawAxes === 'FAT_SNF_DEGREE'
        ? rawAxes
        : null;
    const isLegacySchema = Boolean(
      directLegacyCandidate ||
        (cfg.versionNumber === undefined &&
          cfg.snfUsedForRate === undefined &&
          cfg.degreeUsedForRate === undefined)
    );
    const parsedVersion = Number(cfg.versionNumber ?? 1);
    const versionNumber = Number.isFinite(parsedVersion) && parsedVersion >= 1 ? parsedVersion : 1;

    return {
      organizationId:
        typeof cfg.organizationId === 'string' && cfg.organizationId.trim()
          ? cfg.organizationId.trim()
          : dairyId,
      // Preserve actual saved config scope; never stamp requested centerId onto an org-wide config.
      centerId: resolvedCenterId,
      configScope: resolvedCenterId ? 'CENTER_SPECIFIC' : 'ORGANIZATION_WIDE',
      isSavedConfig:
        typeof dataNode?.diagnostics?.isSavedConfig === 'boolean'
          ? dataNode.diagnostics.isSavedConfig
          : typeof cfg.isSavedConfig === 'boolean'
          ? cfg.isSavedConfig
          : rawSource !== 'PLATFORM_DEFAULT',
      versionNumber,
      pricingAxesMode,
      // Fat is a mandatory invariant across all categories and configs — never allow disabling it client-side.
      fatEnabled: true,
      fatRequired: true,
      fatUsedForRate: true,
      snfEnabled: cfg.snfEnabled,
      snfRequired: cfg.snfEnabled ? (cfg.snfRequired as boolean) : false,
      snfUsedForRate: typeof cfg.snfUsedForRate === 'boolean' ? cfg.snfUsedForRate : false,
      degreeEnabled: cfg.degreeEnabled,
      degreeRequired: cfg.degreeEnabled ? (cfg.degreeRequired as boolean) : false,
      degreeUsedForRate: typeof cfg.degreeUsedForRate === 'boolean' ? cfg.degreeUsedForRate : false,
      degreeFieldMeaning: 'CLR_LACTOMETER_DEGREE',
      degreeUnit: 'CLR',
      measurementUnit,
      fatMin: toNullableFiniteNumber(cfg.fatMin, 'fatMin'),
      fatMax: toNullableFiniteNumber(cfg.fatMax, 'fatMax'),
      snfMin: toNullableFiniteNumber(cfg.snfMin, 'snfMin'),
      snfMax: toNullableFiniteNumber(cfg.snfMax, 'snfMax'),
      degreeMin: toNullableFiniteNumber(cfg.degreeMin, 'degreeMin') ?? 15,
      degreeMax: toNullableFiniteNumber(cfg.degreeMax, 'degreeMax') ?? 45,
      morningShiftStartHour: Number.isFinite(Number(cfg.morningShiftStartHour))
        ? Number(cfg.morningShiftStartHour)
        : 5,
      morningShiftEndHour: Number.isFinite(Number(cfg.morningShiftEndHour))
        ? Number(cfg.morningShiftEndHour)
        : 12,
      eveningShiftStartHour: Number.isFinite(Number(cfg.eveningShiftStartHour))
        ? Number(cfg.eveningShiftStartHour)
        : 16,
      eveningShiftEndHour: Number.isFinite(Number(cfg.eveningShiftEndHour))
        ? Number(cfg.eveningShiftEndHour)
        : 23,
      source: rawSource || 'UNKNOWN',
      tenantFallbackReason:
        typeof dataNode?.diagnostics?.tenantFallbackReason === 'string'
          ? dataNode.diagnostics.tenantFallbackReason
          : null,
      ...(isLegacySchema ? { isLegacySchema: true } : {}),
    };
  },

  async openShiftSession(params: {
    centerId?: string | null;
    shift?: 'MORNING' | 'EVENING';
  }): Promise<{ message: string; sessionId: string; sessionCode: string }> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.post<any>('/collections/sessions/open', {
      ...(params.centerId ? { centerId: params.centerId } : {}),
      ...(params.shift ? { shift: params.shift } : {}),
    });
    const d = res.data?.data ?? {};
    return {
      message: String(res.data?.message || 'Shift session opened.'),
      sessionId: String(d.id || d.sessionId || ''),
      sessionCode: String(d.sessionCode || d.sessionId || ''),
    };
  },

  async closeShiftSession(sessionIdOrCode: string): Promise<{ message: string }> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.post<any>(
      `/collections/sessions/${encodeURIComponent(sessionIdOrCode)}/close`,
      { sessionCode: sessionIdOrCode }
    );
    return { message: String(res.data?.message || 'Shift session closed.') };
  },

  async reopenShiftSession(sessionCode: string): Promise<{ message: string }> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.post<any>('/collections/sessions/reopen', { sessionCode });
    return { message: String(res.data?.message || 'Shift session reopened.') };
  },

  async previewMilkRate(
    payload: {
      milkCategory: 'COW' | 'BUFFALO';
      fatPercentage: number;
      snfPercentage?: number | null;
      degreeValue?: number | null;
      weightLiters: number;
      centerId?: string | null;
    },
    options?: { signal?: AbortSignal }
  ): Promise<MilkRatePreviewResult> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.post<any>(
      '/rate-charts/preview',
      {
        milkCategory: payload.milkCategory,
        fatPercentage: payload.fatPercentage,
        ...(payload.snfPercentage !== undefined &&
        payload.snfPercentage !== null &&
        Number.isFinite(payload.snfPercentage)
          ? { snfPercentage: payload.snfPercentage }
          : {}),
        ...(payload.degreeValue !== undefined &&
        payload.degreeValue !== null &&
        Number.isFinite(payload.degreeValue)
          ? { degreeValue: payload.degreeValue }
          : {}),
        weightLiters: payload.weightLiters,
        ...(payload.centerId ? { centerId: payload.centerId } : {}),
      },
      options?.signal ? { signal: options.signal } : undefined
    );
    const d = res.data?.data ?? res.data ?? {};
    return {
      milkCategory:
        d.milkCategory === 'BUFFALO' || d.milkCategory === 'COW'
          ? d.milkCategory
          : payload.milkCategory,
      rateChartId: d.rateChartId ? String(d.rateChartId) : null,
      rateChartVersionId: d.rateChartVersionId ? String(d.rateChartVersionId) : null,
      rateChartVersion: d.rateChartVersion != null ? Number(d.rateChartVersion) : null,
      axesMode: d.axesMode ? String(d.axesMode) : '',
      fatPercentage: Number(d.fatPercentage ?? payload.fatPercentage),
      snfPercentage: d.snfPercentage != null ? Number(d.snfPercentage) : null,
      degreeValue: d.degreeValue != null ? Number(d.degreeValue) : null,
      weightLiters: Number(d.weightLiters ?? payload.weightLiters),
      ratePerLiter: Number(d.ratePerLiter ?? 0),
      totalAmount: Number(d.totalAmount ?? d.totalPayable ?? 0),
      calculationRule: d.calculationRule ? String(d.calculationRule) : null,
      roundingMode: d.roundingMode ? String(d.roundingMode) : null,
    };
  },

  async createMilkIntake(payload: {
    customerId: string;
    centerId?: string | null;
    sessionId?: string | null;
    sessionCode?: string | null;
    milkCategory: 'COW' | 'BUFFALO';
    weightLiters: number;
    fatPercentage: number;
    snfPercentage?: number | null;
    degreeValue?: number | null;
    measurementUnit?: 'KG' | 'LITERS';
    measurementSource?: 'MACHINE' | 'MANUAL' | 'MANUAL_OVERRIDE';
    overrideReason?: string | null;
    provenance?: MilkIntakeProvenancePayload | null;
    identificationMethod?: 'MANUAL_SEARCH' | 'RFID_CARD' | 'FACE_RECOGNITION';
    idempotencyKey?: string;
  }): Promise<MilkIntakeCommitResult> {
    assertOnlineForSensitiveBusinessAction();
    const key = payload.idempotencyKey || createOperationIdempotencyKey('COLL-IN');
    const isMachine = payload.measurementSource === 'MACHINE';
    const isOverride = payload.measurementSource === 'MANUAL_OVERRIDE';
    const hasSnf =
      payload.snfPercentage !== undefined &&
      payload.snfPercentage !== null &&
      Number.isFinite(payload.snfPercentage);
    const hasDeg =
      payload.degreeValue !== undefined &&
      payload.degreeValue !== null &&
      Number.isFinite(payload.degreeValue);
    const resolvedProvenance: MilkIntakeProvenancePayload = payload.provenance
      ? {
          ...payload.provenance,
          ...(isOverride ? { manualOverride: true } : {}),
          ...(payload.overrideReason?.trim()
            ? { overrideReason: payload.overrideReason.trim() }
            : {}),
        }
      : {
          weightSource: isMachine ? 'SCALE' : 'MANUAL',
          fatSource: isMachine ? 'ANALYZER' : 'MANUAL',
          snfSource: hasSnf ? (isMachine ? 'ANALYZER' : 'MANUAL') : 'MANUAL',
          clrSource: hasDeg ? (isMachine ? 'ANALYZER' : 'MANUAL') : 'MANUAL',
          manualOverride: isOverride,
          overrideReason: payload.overrideReason?.trim() || null,
        };
    const res = await apiClient.post<any>(
      '/collections/intake',
      {
        customerId: payload.customerId,
        ...(payload.centerId ? { centerId: payload.centerId } : {}),
        ...(payload.sessionId ? { sessionId: payload.sessionId } : {}),
        ...(payload.sessionCode ? { sessionCode: payload.sessionCode } : {}),
        milkCategory: payload.milkCategory,
        weightLiters: payload.weightLiters,
        fatPercentage: payload.fatPercentage,
        ...(hasSnf ? { snfPercentage: payload.snfPercentage } : {}),
        ...(hasDeg ? { degreeValue: payload.degreeValue } : {}),
        ...(payload.measurementUnit ? { measurementUnit: payload.measurementUnit } : {}),
        ...(payload.measurementSource
          ? {
              readingSource: isMachine ? 'HARDWARE_INTERFACE' : 'MANUAL_ENTRY',
            }
          : {}),
        ...(payload.overrideReason?.trim() ? { overrideReason: payload.overrideReason.trim() } : {}),
        provenance: resolvedProvenance,
        identificationMethod: payload.identificationMethod || 'MANUAL_SEARCH',
        idempotencyKey: key,
      },
      { headers: { 'Idempotency-Key': key, 'X-Idempotency-Key': key } }
    );
    const txn = res.data?.data ?? {};
    const rawUnit = String(txn.measurementUnit ?? payload.measurementUnit ?? 'LITERS').trim().toUpperCase();
    return {
      collectionId: String(txn.id || res.data?.collectionId || ''),
      receiptNumber: String(res.data?.receiptNumber || txn.receiptNumber || txn.transactionCode || ''),
      customerId: String(res.data?.customerId || payload.customerId),
      farmerCode: String(res.data?.farmerCode || ''),
      farmerName: String(res.data?.farmerName || ''),
      totalAmount: Number(txn.totalAmount ?? 0),
      appliedRatePerLiter: Number(txn.appliedRatePerLiter ?? txn.appliedRate ?? 0),
      rateChartVersion:
        txn.rateChartVersion != null ? Number(txn.rateChartVersion) : null,
      rateChartVersionId:
        txn.rateChartVersionId ? String(txn.rateChartVersionId) : null,
      axesMode: txn.axesMode ? String(txn.axesMode) : null,
      measurementUnit: rawUnit === 'KG' ? 'KG' : 'LITERS',
      fatPercentage:
        txn.fatPercentage != null ? Number(txn.fatPercentage) : null,
      snfPercentage:
        txn.snfPercentage !== undefined && txn.snfPercentage !== null
          ? Number(txn.snfPercentage)
          : null,
      clrDensity:
        txn.clrDensity !== undefined && txn.clrDensity !== null
          ? Number(txn.clrDensity)
          : null,
      shift: txn.shift || txn.shiftType ? String(txn.shift || txn.shiftType) : null,
      collectedAt: txn.collectedAt || txn.createdAt ? String(txn.collectedAt || txn.createdAt) : null,
      customerBalanceAfter:
        res.data?.customerBalanceAfter != null ? Number(res.data.customerBalanceAfter) : null,
      isIdempotentReplay: Boolean(res.data?.isIdempotentReplay),
    };
  },

  async adjustMilkCollection(payload: {
    collectionId: string;
    newWeight: number;
    reason: string;
    idempotencyKey?: string;
  }): Promise<{ message: string; isIdempotentReplay: boolean }> {
    assertOnlineForSensitiveBusinessAction();
    const key = payload.idempotencyKey || createOperationIdempotencyKey('COLL-ADJ');
    const res = await apiClient.post<any>(
      `/collections/transactions/${encodeURIComponent(payload.collectionId)}/adjust`,
      {
        newWeight: payload.newWeight,
        reason: payload.reason.trim(),
        idempotencyKey: key,
      }
    );
    return {
      message: String(res.data?.message || 'Collection quantity adjusted.'),
      isIdempotentReplay: Boolean(res.data?.isIdempotentReplay),
    };
  },

  // -------------------------------------------------------------------------
  // Gate 6.3 — Billing, Payments & Ledger
  // -------------------------------------------------------------------------
  async generateCustomerBill(payload: {
    customerId: string;
    periodStart: string;
    periodEnd: string;
    cycleName?: string;
    applyAdvanceRecovery?: boolean;
    advanceRecoveryAmount?: number;
  }): Promise<{ message: string; billNumber: string }> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.post<any>('/bills/generate', payload);
    return {
      message: String(res.data?.message || 'Bill generated successfully.'),
      billNumber: String(res.data?.data?.bill_number || res.data?.data?.billNumber || ''),
    };
  },

  async cancelCustomerBill(billId: string, reason: string): Promise<{ message: string }> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.post<any>(
      `/bills/${encodeURIComponent(billId)}/cancel`,
      { reason: reason.trim() }
    );
    return { message: String(res.data?.message || 'Bill cancelled.') };
  },

  async listPayableCustomers(centerId?: string | null): Promise<PayableCustomerSummary[]> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>('/payments/payable-customers', {
      params: centerId ? { centerId } : undefined,
    });
    const rows = Array.isArray(res.data?.data) ? res.data.data : [];
    return rows.map((r: any) => ({
      customerId: String(r.customerId),
      farmerCode: String(r.farmerCode || '—'),
      fullName: String(r.fullName || 'Farmer'),
      centerId: r.centerId ? String(r.centerId) : null,
      payableBalance: Number(r.payableBalance ?? 0),
      bankVerificationStatus: String(r.bankVerificationStatus || 'UNVERIFIED'),
      openBillsCount: Number(r.openBillsCount ?? 0),
      openBills: Array.isArray(r.openBills) ? r.openBills : [],
    }));
  },

  async createCustomerPayment(payload: {
    customerId: string;
    amount: number;
    paymentMethod: 'BANK_TRANSFER' | 'UPI' | 'CASH' | 'CHEQUE';
    transactionReference?: string;
    linkedBillId?: string;
    confirmImmediate?: boolean;
    notes?: string;
    idempotencyKey?: string;
  }): Promise<{ message: string; status: string; isIdempotentReplay: boolean }> {
    assertOnlineForSensitiveBusinessAction();
    const key = payload.idempotencyKey || createOperationIdempotencyKey('PAY');
    const res = await apiClient.post<any>('/payments', {
      customerId: payload.customerId,
      amount: payload.amount,
      paymentMethod: payload.paymentMethod,
      ...(payload.transactionReference?.trim()
        ? { transactionReference: payload.transactionReference.trim() }
        : {}),
      ...(payload.linkedBillId ? { linkedBillId: payload.linkedBillId } : {}),
      ...(typeof payload.confirmImmediate === 'boolean'
        ? { confirmImmediate: payload.confirmImmediate }
        : {}),
      ...(payload.notes?.trim() ? { notes: payload.notes.trim() } : {}),
      idempotencyKey: key,
    });
    return {
      message: String(res.data?.message || 'Payout recorded.'),
      status: String(res.data?.data?.status || res.data?.status || 'SUBMITTED'),
      isIdempotentReplay: Boolean(res.data?.isIdempotentReplay),
    };
  },

  async markPaymentBatchSubmitted(batchId: string): Promise<{ message: string }> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.post<any>(
      `/payments/batches/${encodeURIComponent(batchId)}/mark-submitted`,
      {}
    );
    return { message: String(res.data?.message || 'Payout batch marked submitted.') };
  },

  async recordCashBankEntry(payload: {
    direction: 'INFLOW' | 'OUTFLOW';
    paymentChannel: 'CASH' | 'BANK_TRANSFER' | 'UPI' | 'CHEQUE';
    amount: number;
    description: string;
    counterpartyName?: string;
    paymentReference?: string;
    centerId?: string | null;
    idempotencyKey?: string;
  }): Promise<{ message: string }> {
    assertOnlineForSensitiveBusinessAction();
    const key = payload.idempotencyKey || createOperationIdempotencyKey('CBK');
    await apiClient.post<any>('/reports/cash-bank-book', {
      direction: payload.direction,
      paymentChannel: payload.paymentChannel,
      amount: payload.amount,
      description: payload.description.trim(),
      ...(payload.counterpartyName?.trim() ? { counterpartyName: payload.counterpartyName.trim() } : {}),
      ...(payload.paymentReference?.trim() ? { paymentReference: payload.paymentReference.trim() } : {}),
      ...(payload.centerId ? { centerId: payload.centerId } : {}),
      idempotencyKey: key,
    });
    return { message: 'Cash & bank book entry recorded.' };
  },

  async getCustomerLedgerSnapshot(customerId: string): Promise<CustomerLedgerSnapshot> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>(`/ledger/accounts/${encodeURIComponent(customerId)}`);
    const d = res.data?.data ?? res.data ?? {};
    return {
      customerId: String(d.customerId || customerId),
      currentBalance: Number(d.currentBalance ?? d.balance ?? 0),
      totalMilkEarnings: Number(d.totalMilkEarnings ?? 0),
      totalDeductions: Number(d.totalDeductions ?? 0),
      totalAdvances: Number(d.totalAdvances ?? 0),
      totalPayouts: Number(d.totalPayouts ?? 0),
    };
  },

  async createManualLedgerAdjustment(payload: {
    customerId: string;
    type: 'CREDIT_ADJUSTMENT' | 'DEBIT_ADJUSTMENT';
    amount: number;
    reason: string;
  }): Promise<{ message: string; balanceAfter: number }> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.post<any>('/ledger/adjustment', {
      customerId: payload.customerId,
      type: payload.type,
      amount: payload.amount,
      reason: payload.reason.trim(),
      description: payload.reason.trim(),
    });
    return {
      message: String(res.data?.message || 'Ledger adjustment posted.'),
      balanceAfter: Number(res.data?.data?.balanceAfter ?? 0),
    };
  },

  // -------------------------------------------------------------------------
  // Gate 6.4 — Advances & Annual Bonus
  // -------------------------------------------------------------------------
  async requestCustomerAdvance(payload: {
    customerId: string;
    requestedAmount: number;
    recoveryType: 'MONTHLY_BILL_DEDUCTION' | 'INSTALLMENTS' | 'MANUAL';
    installmentCount?: number;
    reason: string;
    idempotencyKey?: string;
  }): Promise<{ id: string }> {
    assertOnlineForSensitiveBusinessAction();
    const key = payload.idempotencyKey || createOperationIdempotencyKey('ADV-REQ');
    const res = await apiClient.post<any>('/ledger/advances/request', {
      customerId: payload.customerId,
      requestedAmount: payload.requestedAmount,
      recoveryType: payload.recoveryType,
      ...(payload.installmentCount ? { installmentCount: payload.installmentCount } : {}),
      reason: payload.reason.trim(),
      idempotencyKey: key,
    });
    return { id: String(res.data?.data?.id || '') };
  },

  async approveCustomerAdvance(
    advanceId: string,
    payload?: {
      approvedAmount?: number;
      approvalNotes?: string;
      makerCheckerOverrideReason?: string;
      idempotencyKey?: string;
    }
  ): Promise<void> {
    assertOnlineForSensitiveBusinessAction();
    const key = payload?.idempotencyKey || createOperationIdempotencyKey('ADV-APP');
    await apiClient.post<any>(`/ledger/advances/${encodeURIComponent(advanceId)}/approve`, {
      ...(payload?.approvedAmount ? { approvedAmount: payload.approvedAmount } : {}),
      ...(payload?.approvalNotes?.trim() ? { approvalNotes: payload.approvalNotes.trim() } : {}),
      ...(payload?.makerCheckerOverrideReason?.trim()
        ? { makerCheckerOverrideReason: payload.makerCheckerOverrideReason.trim() }
        : {}),
      idempotencyKey: key,
    });
  },

  async rejectCustomerAdvance(advanceId: string, rejectionReason: string): Promise<void> {
    assertOnlineForSensitiveBusinessAction();
    await apiClient.post<any>(`/ledger/advances/${encodeURIComponent(advanceId)}/reject`, {
      rejectionReason: rejectionReason.trim(),
    });
  },

  async disburseCustomerAdvance(
    advanceId: string,
    payload: {
      disbursementChannel: 'CASH' | 'BANK_TRANSFER' | 'UPI' | 'CHEQUE';
      disbursementReference?: string;
      idempotencyKey?: string;
    }
  ): Promise<void> {
    assertOnlineForSensitiveBusinessAction();
    const key = payload.idempotencyKey || createOperationIdempotencyKey('ADV-DISB');
    await apiClient.post<any>(`/ledger/advances/${encodeURIComponent(advanceId)}/disburse`, {
      disbursementChannel: payload.disbursementChannel,
      ...(payload.disbursementReference?.trim()
        ? { disbursementReference: payload.disbursementReference.trim() }
        : {}),
      idempotencyKey: key,
    });
  },

  async recoverCustomerAdvance(
    advanceId: string,
    payload: {
      amount: number;
      recoveryMode?: 'MANUAL_CASH' | 'MANUAL_ONLINE' | 'LEDGER_OFFSET';
      notes?: string;
      idempotencyKey?: string;
    }
  ): Promise<{ isIdempotentReplay: boolean }> {
    assertOnlineForSensitiveBusinessAction();
    const key = payload.idempotencyKey || createOperationIdempotencyKey('ADV-REC');
    const res = await apiClient.post<any>(`/ledger/advances/${encodeURIComponent(advanceId)}/recover`, {
      amount: payload.amount,
      recoveryMode: payload.recoveryMode || 'MANUAL_CASH',
      ...(payload.notes?.trim() ? { notes: payload.notes.trim() } : {}),
      idempotencyKey: key,
    });
    return { isIdempotentReplay: Boolean(res.data?.isIdempotentReplay) };
  },

  async listBonusSchemes(financialYear?: string): Promise<BonusSchemeItem[]> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>('/bonus/schemes', {
      params: financialYear ? { financialYear } : undefined,
    });
    const rows = Array.isArray(res.data?.data) ? res.data.data : [];
    return rows.map((s: any) => ({
      id: String(s.id),
      periodId: s.periodId || s.period_id ? String(s.periodId || s.period_id) : null,
      name: String(s.name || 'Bonus Scheme'),
      financialYear: String(s.financialYear || s.financial_year || '—'),
      calculationModel: String(s.calculationModel || s.calculation_model || 'PER_LITER'),
      status: String(s.status || 'DRAFT').toUpperCase(),
      totalAllocatedAmount: Number(s.totalAllocatedAmount ?? s.total_allocated_amount ?? 0),
      eligibleCount: Number(s.eligibleCount ?? s.eligible_count ?? 0),
    }));
  },

  async createBonusPeriod(payload: {
    name: string;
    financialYear: string;
    startDate: string;
    endDate: string;
  }): Promise<{ id: string }> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.post<any>('/bonus/periods', {
      name: payload.name.trim(),
      periodType: 'ANNUAL',
      financialYear: payload.financialYear.trim(),
      startDate: payload.startDate.trim(),
      endDate: payload.endDate.trim(),
    });
    return { id: String(res.data?.data?.id || '') };
  },

  async calculateBonusScheme(schemeId: string): Promise<void> {
    assertOnlineForSensitiveBusinessAction();
    await apiClient.post<any>(`/bonus/schemes/${encodeURIComponent(schemeId)}/calculate`, {});
  },

  async submitBonusScheme(schemeId: string): Promise<void> {
    assertOnlineForSensitiveBusinessAction();
    await apiClient.post<any>(`/bonus/schemes/${encodeURIComponent(schemeId)}/submit`, {});
  },

  async approveBonusScheme(schemeId: string, approvalNotes?: string): Promise<void> {
    assertOnlineForSensitiveBusinessAction();
    await apiClient.post<any>(`/bonus/schemes/${encodeURIComponent(schemeId)}/approve`, {
      ...(approvalNotes?.trim() ? { approvalNotes: approvalNotes.trim() } : {}),
    });
  },

  async rejectBonusScheme(schemeId: string, reason: string): Promise<void> {
    assertOnlineForSensitiveBusinessAction();
    await apiClient.post<any>(`/bonus/schemes/${encodeURIComponent(schemeId)}/reject`, {
      reason: reason.trim(),
    });
  },

  async postBonusSchemeToLedger(schemeId: string, idempotencyKey?: string): Promise<void> {
    assertOnlineForSensitiveBusinessAction();
    const key = idempotencyKey || createOperationIdempotencyKey('BONUS-POST');
    await apiClient.post<any>(
      `/bonus/schemes/${encodeURIComponent(schemeId)}/post`,
      { idempotencyKey: key },
      { headers: { 'X-Idempotency-Key': key } }
    );
  },

  // -------------------------------------------------------------------------
  // Gate 6.5 — Feed Inventory, Retail Milk Sales & Bulk Dispatch
  // -------------------------------------------------------------------------
  async listFeedCategories(): Promise<FeedCategoryOption[]> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>('/feed/categories');
    const rows = Array.isArray(res.data?.data) ? res.data.data : [];
    return rows.map((c: any) => ({
      id: String(c.id),
      code: String(c.code || ''),
      name: String(c.name || 'Feed'),
    }));
  },

  async listFeedMovements(centerId?: string | null): Promise<FeedMovementItem[]> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>('/feed/movements', {
      params: { limit: 15, ...(centerId ? { centerId } : {}) },
    });
    const rows = Array.isArray(res.data?.data) ? res.data.data : [];
    return rows.map((m: any, idx: number) => ({
      id: String(m.id || `mv-${idx}`),
      productName: String(m.productName || m.product_name || 'Feed Item'),
      movementType: String(m.movementType || m.movement_type || 'STOCK_IN'),
      quantity: Number(m.quantity ?? m.quantityChange ?? 0),
      baseUnit: String(m.baseUnit || m.base_unit || 'UNIT'),
      createdAt: m.createdAt ? String(m.createdAt) : m.created_at ? String(m.created_at) : null,
    }));
  },

  async listFeedSales(centerId?: string | null): Promise<FeedSaleItem[]> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>('/feed/sales', {
      params: { limit: 15, ...(centerId ? { centerId } : {}) },
    });
    const rows = Array.isArray(res.data?.data) ? res.data.data : [];
    return rows.map((s: any, idx: number) => ({
      id: String(s.id || `fs-${idx}`),
      invoiceNumber: String(s.invoiceNumber || s.invoice_number || `FS-${idx + 1}`),
      customerName: String(s.customerName || s.customer_name || 'Farmer'),
      productName: String(s.productName || s.product_name || 'Feed'),
      quantity: Number(s.quantity ?? 0),
      baseUnit: String(s.baseUnit || s.base_unit || 'UNIT'),
      totalAmount: Number(s.totalAmount ?? s.total_amount ?? 0),
      paymentMode: String(s.paymentMode || s.payment_mode || 'CREDIT'),
      createdAt: s.createdAt ? String(s.createdAt) : null,
    }));
  },

  async createFeedProduct(payload: {
    name: string;
    code?: string;
    categoryId?: string;
    baseUnit: string;
    sellingPrice: number;
    defaultPurchasePrice: number;
    minimumStockLevel?: number;
    initialStock?: number;
    centerId?: string | null;
    description?: string;
  }): Promise<void> {
    assertOnlineForSensitiveBusinessAction();
    await apiClient.post<any>('/feed/products', {
      name: payload.name.trim(),
      ...(payload.code?.trim() ? { code: payload.code.trim() } : {}),
      ...(payload.categoryId?.trim() ? { categoryId: payload.categoryId.trim() } : {}),
      baseUnit: payload.baseUnit.trim().toUpperCase(),
      sellingPrice: payload.sellingPrice,
      defaultPurchasePrice: payload.defaultPurchasePrice,
      minimumStockLevel: payload.minimumStockLevel ?? 5,
      ...(payload.initialStock != null && payload.initialStock > 0
        ? { initialStock: payload.initialStock }
        : {}),
      ...(payload.centerId ? { centerId: payload.centerId } : {}),
      ...(payload.description?.trim() ? { description: payload.description.trim() } : {}),
    });
  },

  async addFeedStock(payload: {
    productId: string;
    quantity: number;
    unitCost: number;
    supplierId?: string;
    centerId?: string | null;
    referenceNumber?: string;
    reason?: string;
    notes?: string;
    idempotencyKey?: string;
  }): Promise<void> {
    assertOnlineForSensitiveBusinessAction();
    const key = payload.idempotencyKey || createOperationIdempotencyKey('STK-IN');
    await apiClient.post<any>('/feed/stock', {
      productId: payload.productId,
      quantity: payload.quantity,
      unitCost: payload.unitCost,
      ...(payload.supplierId?.trim() ? { supplierId: payload.supplierId.trim() } : {}),
      ...(payload.centerId ? { centerId: payload.centerId } : {}),
      ...(payload.referenceNumber?.trim() ? { referenceNumber: payload.referenceNumber.trim() } : {}),
      ...(payload.reason?.trim() ? { reason: payload.reason.trim() } : {}),
      ...(payload.notes?.trim() ? { notes: payload.notes.trim() } : {}),
      idempotencyKey: key,
    });
  },

  async recordFeedSale(payload: {
    customerId: string;
    productId: string;
    quantity: number;
    paymentMode: 'LEDGER_DEBIT' | 'CREDIT' | 'CASH' | 'ONLINE';
    paymentReference?: string;
    notes?: string;
    centerId?: string | null;
    idempotencyKey?: string;
  }): Promise<void> {
    assertOnlineForSensitiveBusinessAction();
    const key = payload.idempotencyKey || createOperationIdempotencyKey('FEED-SALE');
    const normalizedMode = payload.paymentMode === 'CREDIT' ? 'LEDGER_DEBIT' : payload.paymentMode;
    await apiClient.post<any>('/feed/sales', {
      customerId: payload.customerId,
      productId: payload.productId,
      quantity: payload.quantity,
      paymentMode: normalizedMode,
      ...(payload.paymentReference?.trim() ? { paymentReference: payload.paymentReference.trim() } : {}),
      ...(payload.notes?.trim() ? { notes: payload.notes.trim() } : {}),
      ...(payload.centerId ? { centerId: payload.centerId } : {}),
      idempotencyKey: key,
    });
  },

  async listFeedSuppliers(): Promise<
    Array<{
      id: string;
      supplierCode: string;
      name: string;
      phoneNumber: string;
      payableBalance: number;
      status: string;
    }>
  > {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>('/feed/suppliers');
    const rows = Array.isArray(res.data?.data) ? res.data.data : [];
    return rows.map((s: any) => ({
      id: String(s.id),
      supplierCode: String(s.supplierCode || s.supplier_code || ''),
      name: String(s.name || 'Supplier'),
      phoneNumber: String(s.phoneNumber || s.phone_number || ''),
      payableBalance: Number(s.payableBalance ?? s.payable_balance ?? s.currentPayable ?? 0),
      status: String(s.status || 'ACTIVE'),
    }));
  },

  async createFeedSupplier(payload: {
    name: string;
    phoneNumber: string;
    supplierCode?: string;
    gstNumber?: string;
  }): Promise<void> {
    assertOnlineForSensitiveBusinessAction();
    await apiClient.post<any>('/feed/suppliers', {
      name: payload.name.trim(),
      phoneNumber: payload.phoneNumber.trim(),
      ...(payload.supplierCode?.trim() ? { supplierCode: payload.supplierCode.trim() } : {}),
      ...(payload.gstNumber?.trim() ? { gstNumber: payload.gstNumber.trim() } : {}),
    });
  },

  async recordFeedSupplierPayment(payload: {
    supplierId: string;
    purchaseId?: string;
    amount: number;
    paymentMode: 'CASH' | 'ONLINE' | 'BANK';
    paymentReference?: string;
    notes?: string;
    idempotencyKey?: string;
  }): Promise<void> {
    assertOnlineForSensitiveBusinessAction();
    const key = payload.idempotencyKey || createOperationIdempotencyKey('SPAY');
    await apiClient.post<any>('/feed/supplier-payments', {
      supplierId: payload.supplierId,
      ...(payload.purchaseId ? { purchaseId: payload.purchaseId } : {}),
      amount: payload.amount,
      paymentMode: payload.paymentMode,
      ...(payload.paymentReference?.trim() ? { paymentReference: payload.paymentReference.trim() } : {}),
      ...(payload.notes?.trim() ? { notes: payload.notes.trim() } : {}),
      idempotencyKey: key,
    });
  },

  async listFeedPurchases(centerId?: string | null): Promise<
    Array<{
      id: string;
      supplierInvoiceNumber: string;
      supplierId: string;
      supplierName: string;
      purchaseDate: string;
      totalAmount: number;
      paidAmount: number;
      payableAmount: number;
      paymentStatus: string;
      itemsSummary: string;
    }>
  > {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>('/feed/purchases', {
      params: centerId ? { centerId } : undefined,
    });
    const rows = Array.isArray(res.data?.data) ? res.data.data : [];
    return rows.map((p: any) => ({
      id: String(p.id),
      supplierInvoiceNumber: String(p.supplierInvoiceNumber || p.supplier_invoice_number || 'INV'),
      supplierId: String(p.supplierId || p.supplier_id || ''),
      supplierName: String(p.supplierName || p.supplier_name || 'Supplier'),
      purchaseDate: String(p.purchaseDate || p.purchase_date || '').slice(0, 10),
      totalAmount: Number(p.totalAmount ?? p.total_amount ?? 0),
      paidAmount: Number(p.paidAmount ?? p.paid_amount ?? 0),
      payableAmount: Number(p.payableAmount ?? p.payable_amount ?? 0),
      paymentStatus: String(p.paymentStatus || p.payment_status || 'UNPAID'),
      itemsSummary: Array.isArray(p.items)
        ? p.items.map((it: any) => `${it.quantity}× ${it.productName}`).join(', ')
        : '',
    }));
  },

  async createFeedPurchase(payload: {
    supplierId: string;
    centerId?: string | null;
    supplierInvoiceNumber: string;
    purchaseDate: string;
    discountAmount?: number;
    paidAmount?: number;
    paymentMode?: 'CASH' | 'ONLINE' | 'BANK';
    items: Array<{ productId: string; quantity: number; unitCost: number; taxRatePercent?: number }>;
    idempotencyKey?: string;
  }): Promise<void> {
    assertOnlineForSensitiveBusinessAction();
    const key = payload.idempotencyKey || createOperationIdempotencyKey('PUR');
    await apiClient.post<any>('/feed/purchases', {
      supplierId: payload.supplierId,
      ...(payload.centerId ? { centerId: payload.centerId } : {}),
      supplierInvoiceNumber: payload.supplierInvoiceNumber.trim(),
      purchaseDate: payload.purchaseDate,
      discountAmount: payload.discountAmount ?? 0,
      paidAmount: payload.paidAmount ?? 0,
      paymentMode: payload.paymentMode || 'CASH',
      receiveImmediately: true,
      items: payload.items,
      idempotencyKey: key,
    });
  },

  async listFeedCustomerOutstanding(): Promise<
    Array<{
      customerId: string;
      farmerCode: string;
      customerName: string;
      totalSales: number;
      totalRepaid: number;
      outstandingBalance: number;
    }>
  > {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>('/feed/customer-outstanding');
    const rows = Array.isArray(res.data?.data) ? res.data.data : [];
    return rows.map((r: any) => ({
      customerId: String(r.customerId || r.customer_id || ''),
      farmerCode: String(r.farmerCode || r.farmer_code || ''),
      customerName: String(r.customerName || r.fullName || r.customer_name || 'Farmer'),
      totalSales: Number(r.totalCreditSales ?? r.totalSales ?? r.total_sales ?? 0),
      totalRepaid: Number(r.totalRepaid ?? r.total_repaid ?? 0),
      outstandingBalance: Number(
        r.netFeedOutstanding ?? r.outstandingAmount ?? r.outstandingBalance ?? r.outstanding_balance ?? 0
      ),
    }));
  },

  async recordFeedRepayment(payload: {
    customerId: string;
    amount: number;
    paymentChannel: 'CASH' | 'ONLINE' | 'BANK';
    paymentReference?: string;
    idempotencyKey?: string;
  }): Promise<void> {
    assertOnlineForSensitiveBusinessAction();
    const key = payload.idempotencyKey || createOperationIdempotencyKey('FREP');
    await apiClient.post<any>('/feed/repayments', {
      customerId: payload.customerId,
      amount: payload.amount,
      paymentChannel: payload.paymentChannel,
      ...(payload.paymentReference?.trim() ? { paymentReference: payload.paymentReference.trim() } : {}),
      idempotencyKey: key,
    });
  },

  async listFeedReturns(): Promise<
    Array<{
      id: string;
      returnNumber: string;
      customerName: string;
      productName: string;
      returnQuantity: number;
      refundAmount: number;
      stockCondition: string;
      refundMode: string;
      reason: string;
    }>
  > {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>('/feed/returns');
    const rows = Array.isArray(res.data?.data) ? res.data.data : [];
    return rows.map((r: any) => ({
      id: String(r.id),
      returnNumber: String(r.returnNumber || r.return_number || 'RET'),
      customerName: String(r.customerName || r.customer_name || 'Farmer'),
      productName: String(r.productName || r.product_name || 'Feed'),
      returnQuantity: Number(r.returnQuantity ?? r.return_quantity ?? 0),
      refundAmount: Number(r.refundAmount ?? r.refund_amount ?? 0),
      stockCondition: String(r.stockCondition || r.stock_condition || 'SALEABLE'),
      refundMode: String(r.refundMode || r.refund_mode || 'LEDGER_CREDIT'),
      reason: String(r.reason || ''),
    }));
  },

  async processFeedReturn(payload: {
    saleId: string;
    returnQuantity: number;
    stockCondition: 'SALEABLE' | 'DAMAGED';
    refundMode: 'LEDGER_CREDIT' | 'CASH_REFUND' | 'ONLINE_REFUND';
    reason: string;
    idempotencyKey?: string;
  }): Promise<void> {
    assertOnlineForSensitiveBusinessAction();
    const key = payload.idempotencyKey || createOperationIdempotencyKey('FRET');
    await apiClient.post<any>(
      `/feed/sales/${encodeURIComponent(payload.saleId)}/return`,
      {
        returnQuantity: payload.returnQuantity,
        stockCondition: payload.stockCondition,
        refundMode: payload.refundMode,
        reason: payload.reason.trim(),
        idempotencyKey: key,
      }
    );
  },

  async getFeedCashLedger(centerId?: string | null): Promise<{
    balances: {
      cashInHand: number;
      onlineBank: number;
      netBalance: number;
      totalInflow: number;
      totalOutflow: number;
    };
    entries: Array<{
      id: string;
      entryType: string;
      paymentChannel: string;
      direction: string;
      amount: number;
      description: string;
      entryDate: string;
    }>;
  }> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>('/feed/cash-ledger', {
      params: centerId ? { centerId } : undefined,
    });
    const b = res.data?.balances || {};
    const rows = Array.isArray(res.data?.data) ? res.data.data : [];
    return {
      balances: {
        cashInHand: Number(b.cashInHand ?? 0),
        onlineBank: Number(b.onlineBank ?? 0),
        netBalance: Number(b.netBalance ?? 0),
        totalInflow: Number(b.totalInflow ?? 0),
        totalOutflow: Number(b.totalOutflow ?? 0),
      },
      entries: rows.map((e: any) => ({
        id: String(e.id),
        entryType: String(e.entryType || e.entry_type || 'ENTRY'),
        paymentChannel: String(e.paymentChannel || e.payment_channel || 'CASH'),
        direction: String(e.direction || (Number(e.amount) >= 0 ? 'INFLOW' : 'OUTFLOW')),
        amount: Number(e.amount ?? 0),
        description: String(e.description || ''),
        entryDate: String(e.entryDate || e.entry_date || e.createdAt || '').slice(0, 10),
      })),
    };
  },

  async recordFeedCashEntry(payload: {
    entryType: 'OPENING_FLOAT' | 'EXPENSE' | 'BANK_DEPOSIT';
    paymentChannel: 'CASH' | 'ONLINE' | 'BANK';
    amount: number;
    description: string;
    idempotencyKey?: string;
  }): Promise<void> {
    assertOnlineForSensitiveBusinessAction();
    const key = payload.idempotencyKey || createOperationIdempotencyKey('FCASH');
    await apiClient.post<any>('/feed/cash-ledger/entry', {
      entryType: payload.entryType,
      paymentChannel: payload.paymentChannel,
      amount: payload.amount,
      description: payload.description.trim(),
      idempotencyKey: key,
    });
  },

  async listDairySalesRates(centerId?: string | null): Promise<DairySalesRateItem[]> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>('/sales/rates', {
      params: centerId ? { centerId } : undefined,
    });
    const rows = Array.isArray(res.data?.data) ? res.data.data : [];
    return rows.map((r: any, idx: number) => ({
      id: String(r.id || `sr-${idx}`),
      milkCategory: String(r.milkCategory || r.milk_category || 'COW'),
      ratePerLiter: Number(r.ratePerLiter ?? r.rate_per_liter ?? 0),
      effectiveFrom: r.effectiveFrom ? String(r.effectiveFrom) : null,
      isActive: Boolean(r.isActive ?? true),
    }));
  },

  async listRetailSales(centerId?: string | null): Promise<RetailSaleListItem[]> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>('/sales/retail', {
      params: { limit: 15, ...(centerId ? { centerId } : {}) },
    });
    const rows = Array.isArray(res.data?.data) ? res.data.data : [];
    return rows.map((s: any) => ({
      id: String(s.id),
      saleCode: String(s.saleCode || ''),
      buyerName: String(s.buyerName || 'Walk-in Buyer'),
      milkCategory: String(s.milkCategory || 'COW'),
      quantityLiters: Number(s.quantityLiters ?? 0),
      netAmount: Number(s.netAmount ?? 0),
      paidAmount: Number(s.paidAmount ?? 0),
      balanceAmount: Number(s.balanceAmount ?? 0),
      paymentMode: String(s.paymentMode || 'CASH'),
      status: String(s.status || 'COMPLETED'),
      businessDate: String(s.businessDate || ''),
    }));
  },

  async createRetailSale(payload: {
    buyerName?: string;
    customerId?: string;
    milkCategory: 'COW' | 'BUFFALO' | 'MIXED';
    quantityLiters: number;
    ratePerLiter?: number;
    paymentMode: 'CASH' | 'UPI' | 'ONLINE' | 'BANK_TRANSFER' | 'CREDIT_LEDGER';
    paymentReference?: string;
    centerId?: string | null;
    idempotencyKey?: string;
  }): Promise<void> {
    assertOnlineForSensitiveBusinessAction();
    const key = payload.idempotencyKey || createOperationIdempotencyKey('RETAIL-SALE');
    await apiClient.post<any>('/sales/retail', {
      idempotencyKey: key,
      ...(payload.centerId ? { centerId: payload.centerId } : {}),
      ...(payload.customerId ? { customerId: payload.customerId } : {}),
      ...(payload.buyerName?.trim() ? { buyerName: payload.buyerName.trim() } : {}),
      milkCategory: payload.milkCategory,
      quantityLiters: payload.quantityLiters,
      ...(payload.ratePerLiter ? { ratePerLiter: payload.ratePerLiter } : {}),
      paymentMode: payload.paymentMode,
      ...(payload.paymentReference?.trim() ? { paymentReference: payload.paymentReference.trim() } : {}),
    });
  },

  async recordRetailSalePayment(
    saleId: string,
    payload: {
      amount: number;
      paymentMode: 'CASH' | 'UPI' | 'ONLINE' | 'BANK_TRANSFER' | 'CHEQUE';
      paymentReference?: string;
      idempotencyKey?: string;
    }
  ): Promise<void> {
    assertOnlineForSensitiveBusinessAction();
    const key = payload.idempotencyKey || createOperationIdempotencyKey('RETAIL-PAY');
    await apiClient.post<any>(`/sales/retail/${encodeURIComponent(saleId)}/payments`, {
      amount: payload.amount,
      paymentMode: payload.paymentMode,
      ...(payload.paymentReference?.trim() ? { paymentReference: payload.paymentReference.trim() } : {}),
      idempotencyKey: key,
    });
  },

  async listBulkBuyers(): Promise<BulkBuyerItem[]> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>('/sales/bulk-buyers');
    const rows = Array.isArray(res.data?.data) ? res.data.data : [];
    return rows.map((b: any) => ({
      id: String(b.id),
      buyerCode: String(b.buyerCode || ''),
      name: String(b.name || 'Buyer'),
      buyerType: String(b.buyerType || 'MILK_PLANT'),
      defaultCowRate: b.defaultCowRate != null ? Number(b.defaultCowRate) : null,
      defaultBuffaloRate: b.defaultBuffaloRate != null ? Number(b.defaultBuffaloRate) : null,
      defaultMixedRate: b.defaultMixedRate != null ? Number(b.defaultMixedRate) : null,
      isActive: Boolean(b.isActive ?? true),
    }));
  },

  async listBulkDispatches(centerId?: string | null): Promise<BulkDispatchItem[]> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>('/sales/bulk-dispatch', {
      params: { limit: 15, ...(centerId ? { centerId } : {}) },
    });
    const rows = Array.isArray(res.data?.data) ? res.data.data : [];
    return rows.map((d: any) => ({
      id: String(d.id),
      challanNumber: String(d.challanNumber || ''),
      buyerId: String(d.buyerId || ''),
      buyerName: String(d.buyerName || 'Bulk Buyer'),
      milkCategory: String(d.milkCategory || 'MIXED'),
      dispatchedQuantityLiters: Number(d.dispatchedQuantityLiters ?? 0),
      acceptedQuantityLiters:
        d.acceptedQuantityLiters != null ? Number(d.acceptedQuantityLiters) : null,
      netReceivableAmount: Number(d.netReceivableAmount ?? 0),
      settledAmount: Number(d.settledAmount ?? 0),
      status: String(d.status || 'DRAFT'),
      dispatchDate: String(d.dispatchDate || ''),
    }));
  },

  async createBulkDispatch(payload: {
    buyerId: string;
    milkCategory: 'COW' | 'BUFFALO' | 'MIXED';
    dispatchedQuantityLiters: number;
    ratePerLiter?: number;
    tankerNumber?: string;
    centerId?: string | null;
    idempotencyKey?: string;
  }): Promise<void> {
    assertOnlineForSensitiveBusinessAction();
    const key = payload.idempotencyKey || createOperationIdempotencyKey('BULK-DISP');
    await apiClient.post<any>('/sales/bulk-dispatch', {
      idempotencyKey: key,
      buyerId: payload.buyerId,
      milkCategory: payload.milkCategory,
      dispatchedQuantityLiters: payload.dispatchedQuantityLiters,
      ...(payload.ratePerLiter ? { ratePerLiter: payload.ratePerLiter, dispatchRateMode: 'MANUAL' } : {}),
      ...(payload.tankerNumber?.trim() ? { tankerNumber: payload.tankerNumber.trim() } : {}),
      ...(payload.centerId ? { centerId: payload.centerId } : {}),
      status: 'DISPATCHED',
    });
  },

  async receiveBulkDispatch(
    dispatchId: string,
    payload: { acceptedQuantityLiters: number; rejectedQuantityLiters?: number }
  ): Promise<void> {
    assertOnlineForSensitiveBusinessAction();
    await apiClient.post<any>(`/sales/bulk-dispatch/${encodeURIComponent(dispatchId)}/receive`, {
      acceptedQuantityLiters: payload.acceptedQuantityLiters,
      rejectedQuantityLiters: payload.rejectedQuantityLiters ?? 0,
    });
  },

  async settleBulkDispatch(
    dispatchId: string,
    payload: {
      amount: number;
      paymentChannel: 'BANK_TRANSFER' | 'UPI' | 'CASH' | 'ONLINE' | 'CHEQUE';
      paymentReference: string;
      idempotencyKey?: string;
    }
  ): Promise<void> {
    assertOnlineForSensitiveBusinessAction();
    const key = payload.idempotencyKey || createOperationIdempotencyKey('BULK-SETTLE');
    await apiClient.post<any>(`/sales/bulk-dispatch/${encodeURIComponent(dispatchId)}/settle`, {
      amount: payload.amount,
      paymentChannel: payload.paymentChannel,
      paymentReference: payload.paymentReference.trim(),
      idempotencyKey: key,
    });
  },

  // -------------------------------------------------------------------------
  // Gate 6.6 — Rate Charts, RFID/Biometrics, Staff Roster & Reports
  // -------------------------------------------------------------------------
  async getRateChartVersionCells(versionId: string): Promise<RateChartCellItem[]> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>(
      `/rate-charts/versions/${encodeURIComponent(versionId)}/cells`
    );
    const payload = res.data?.data;
    const rows = Array.isArray(payload?.cells)
      ? payload.cells
      : Array.isArray(payload)
      ? payload
      : [];
    return rows.map((c: any) => ({
      fatPercentage: Number(c.fat ?? c.fatPercentage ?? c.fat_percentage ?? 0),
      snfPercentage:
        c.snf != null
          ? Number(c.snf)
          : c.snfPercentage != null
          ? Number(c.snfPercentage)
          : c.snf_percentage != null
          ? Number(c.snf_percentage)
          : null,
      degreeValue:
        c.degree != null
          ? Number(c.degree)
          : c.degreeValue != null
          ? Number(c.degreeValue)
          : c.degree_percentage != null
          ? Number(c.degree_percentage)
          : null,
      ratePerLiter: Number(c.ratePerLiter ?? c.rate_per_liter ?? 0),
    }));
  },

  async listRateChartsWithMeta(centerId?: string | null): Promise<{
    charts: any[];
    meta: { canSelfApprove: boolean; otherCheckersCount: number };
  }> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>(
      '/rate-charts',
      centerId ? { params: { centerId } } : undefined
    );
    return {
      charts: Array.isArray(res.data?.data) ? res.data.data : [],
      meta: res.data?.meta || { canSelfApprove: false, otherCheckersCount: 1 },
    };
  },

  async createRateChartDraft(payload: {
    title: string;
    milkCategory: 'COW' | 'BUFFALO';
    axesMode?: 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE';
    pricingType?: 'GRID' | 'TWO_AXIS_FORMULA' | 'FORMULA';
    baseRatePerLiter?: number;
    baseFat?: number;
    baseSnf?: number | null;
    baseDegree?: number | null;
    fatFactor?: number;
    snfFactor?: number | null;
    degreeFactor?: number | null;
    minFat?: number;
    maxFat?: number;
    fatStep?: number;
    minSnf?: number | null;
    maxSnf?: number | null;
    snfStep?: number;
    minDegree?: number | null;
    maxDegree?: number | null;
    degreeStep?: number;
    minFloorRate?: number | null;
    effectiveDate?: string;
    changeNotes?: string;
    centerId?: string | null;
    cells?: Array<{
      fatPercentage: number;
      snfPercentage?: number | null;
      degreePercentage?: number | null;
      ratePerUnit: number;
    }>;
    ocrSourceMetadata?: Record<string, unknown> | null;
  }): Promise<{ message: string; versionId?: string; chartId?: string }> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.post<any>('/rate-charts/draft', {
      title: payload.title.trim(),
      milkCategory: payload.milkCategory,
      ...(payload.axesMode ? { axesMode: payload.axesMode } : {}),
      ...(payload.pricingType ? { pricingType: payload.pricingType } : {}),
      ...(payload.baseRatePerLiter !== undefined ? { baseRatePerLiter: payload.baseRatePerLiter } : {}),
      ...(payload.baseFat !== undefined ? { baseFat: payload.baseFat } : {}),
      ...(payload.baseSnf !== undefined ? { baseSnf: payload.baseSnf } : {}),
      ...(payload.baseDegree !== undefined ? { baseDegree: payload.baseDegree } : {}),
      ...(payload.fatFactor !== undefined ? { fatFactor: payload.fatFactor } : {}),
      ...(payload.snfFactor !== undefined ? { snfFactor: payload.snfFactor } : {}),
      ...(payload.degreeFactor !== undefined ? { degreeFactor: payload.degreeFactor } : {}),
      ...(payload.minFat !== undefined ? { minFat: payload.minFat } : {}),
      ...(payload.maxFat !== undefined ? { maxFat: payload.maxFat } : {}),
      ...(payload.fatStep !== undefined ? { fatStep: payload.fatStep } : {}),
      ...(payload.minSnf !== undefined ? { minSnf: payload.minSnf } : {}),
      ...(payload.maxSnf !== undefined ? { maxSnf: payload.maxSnf } : {}),
      ...(payload.snfStep !== undefined ? { snfStep: payload.snfStep } : {}),
      ...(payload.minDegree !== undefined ? { minDegree: payload.minDegree } : {}),
      ...(payload.maxDegree !== undefined ? { maxDegree: payload.maxDegree } : {}),
      ...(payload.degreeStep !== undefined ? { degreeStep: payload.degreeStep } : {}),
      ...(payload.minFloorRate !== undefined && payload.minFloorRate !== null
        ? { minFloorRate: payload.minFloorRate }
        : {}),
      ...(payload.effectiveDate ? { effectiveDate: payload.effectiveDate } : {}),
      ...(payload.changeNotes?.trim() ? { changeNotes: payload.changeNotes.trim() } : {}),
      ...(payload.centerId ? { centerId: payload.centerId } : {}),
      ...(payload.cells ? { cells: payload.cells } : {}),
      ...(payload.ocrSourceMetadata ? { ocrSourceMetadata: payload.ocrSourceMetadata } : {}),
    });
    const d = res.data?.data ?? {};
    return {
      message: String(res.data?.message || 'Rate chart draft created.'),
      versionId: d.versionId || d.id ? String(d.versionId || d.id) : undefined,
      chartId: d.chartId ? String(d.chartId) : undefined,
    };
  },

  async updateRateChartDraft(
    versionId: string,
    payload: {
      title?: string;
      axesMode?: 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE';
      baseRatePerLiter?: number;
      baseFat?: number;
      baseSnf?: number | null;
      baseDegree?: number | null;
      fatFactor?: number;
      snfFactor?: number | null;
      degreeFactor?: number | null;
      effectiveDate?: string;
      changeNotes?: string;
      cells?: Array<{
        fatPercentage: number;
        snfPercentage?: number | null;
        degreePercentage?: number | null;
        ratePerUnit: number;
      }>;
    }
  ): Promise<{ message: string }> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.put<any>(
      `/rate-charts/${encodeURIComponent(versionId)}`,
      payload
    );
    return { message: String(res.data?.message || 'Rate chart draft updated.') };
  },

  async deactivateRateChart(chartId: string, reason?: string): Promise<{ message: string }> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.post<any>(
      `/rate-charts/${encodeURIComponent(chartId)}/deactivate`,
      reason?.trim() ? { reason: reason.trim() } : {}
    );
    return { message: String(res.data?.message || 'Rate chart deactivated.') };
  },

  async extractRateChartOcr(payload: {
    fileBase64: string;
    mimeType: string;
    fileName?: string;
    milkCategory?: 'COW' | 'BUFFALO';
    axesMode?: 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE';
    targetAxesMode?: 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE';
    centerId?: string | null;
  }): Promise<{
    provider: string;
    modelId: string;
    milkCategory: 'COW' | 'BUFFALO' | null;
    axesMode: 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE';
    detectedMilkCategory: 'COW' | 'BUFFALO' | null;
    detectedAxesMode: 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE' | null;
    targetMilkCategory: 'COW' | 'BUFFALO' | null;
    targetAxesMode: 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE' | null;
    categoryMismatch: boolean;
    axesMismatch: boolean;
    sourceDocumentTitle: string | null;
    printedEffectiveDate: string | null;
    warnings: string[];
    cells: Array<{
      fatPercentage: number | null;
      snfPercentage: number | null;
      degreePercentage: number | null;
      ratePerUnit: number | null;
      confidence: number | null;
      status: 'VALID' | 'UNCERTAIN' | 'MISSING' | 'INVALID';
      reasons: string[];
    }>;
  }> {
    assertOnlineForSensitiveBusinessAction();
    // Do NOT force global targetAxesMode unless the caller explicitly specifies it.
    const explicitTargetAxes = payload.targetAxesMode;
    const body: Record<string, unknown> = {
      fileBase64: payload.fileBase64,
      mimeType: payload.mimeType,
      ...(payload.fileName ? { fileName: payload.fileName } : {}),
      ...(payload.milkCategory ? { milkCategory: payload.milkCategory } : {}),
      ...(explicitTargetAxes ? { targetAxesMode: explicitTargetAxes } : {}),
      ...(payload.centerId ? { centerId: payload.centerId } : {}),
    };
    const res = await apiClient.post<any>('/rate-charts/ocr-extract', body);
    const d = res.data?.data ?? res.data ?? {};
    const normAxes = (raw: unknown): 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE' | null =>
      raw === 'FAT_ONLY' || raw === 'FAT_SNF' || raw === 'FAT_SNF_DEGREE' ? raw : null;
    const normCat = (raw: unknown): 'COW' | 'BUFFALO' | null =>
      raw === 'COW' || raw === 'BUFFALO' ? raw : null;
    const detectedAxes = normAxes(d.detectedAxesMode);
    const resolvedAxes = normAxes(d.axesMode) || detectedAxes || 'FAT_SNF';
    return {
      provider: String(d.provider || 'UNKNOWN'),
      modelId: String(d.modelId || 'UNKNOWN'),
      milkCategory: normCat(d.milkCategory),
      axesMode: resolvedAxes,
      detectedMilkCategory: normCat(d.detectedMilkCategory),
      detectedAxesMode: detectedAxes,
      targetMilkCategory: normCat(d.targetMilkCategory),
      targetAxesMode: normAxes(d.targetAxesMode),
      categoryMismatch: Boolean(d.categoryMismatch),
      axesMismatch: Boolean(d.axesMismatch),
      sourceDocumentTitle: d.sourceDocumentTitle ? String(d.sourceDocumentTitle) : null,
      printedEffectiveDate: d.printedEffectiveDate ? String(d.printedEffectiveDate) : null,
      warnings: Array.isArray(d.warnings) ? d.warnings.map(String) : [],
      cells: Array.isArray(d.cells) ? d.cells : [],
    };
  },

  async submitRateChartVersion(versionId: string): Promise<{ message: string }> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.post<any>(
      `/rate-charts/${encodeURIComponent(versionId)}/submit`,
      {}
    );
    return { message: String(res.data?.message || 'Rate chart submitted.') };
  },

  async approveRateChartVersion(versionId: string): Promise<{ message: string }> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.post<any>(
      `/rate-charts/${encodeURIComponent(versionId)}/approve`,
      {}
    );
    return { message: String(res.data?.message || 'Rate chart approved.') };
  },

  async activateRateChart(chartOrVersionId: string): Promise<{ message: string }> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.post<any>(
      `/rate-charts/${encodeURIComponent(chartOrVersionId)}/activate`,
      {}
    );
    return { message: String(res.data?.message || 'Rate chart activated.') };
  },

  async listRfidCards(): Promise<RfidCardItem[]> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>('/rfid/');
    const rows = Array.isArray(res.data?.data) ? res.data.data : [];
    return rows.map((r: any) => ({
      id: String(r.id),
      cardUid: String(r.cardUid || ''),
      cardPurpose: String(r.cardPurpose || 'FARMER_MILK_INTAKE'),
      customerId: r.customerId ? String(r.customerId) : null,
      customerCode: r.customerCode ? String(r.customerCode) : null,
      customerName: r.customerName ? String(r.customerName) : null,
      assignedCenterId: r.assignedCenterId ? String(r.assignedCenterId) : null,
      status: String(r.status || 'ACTIVE'),
    }));
  },

  async lookupRfidCard(cardUid: string): Promise<any> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>('/rfid/lookup', {
      params: { cardUid: cardUid.trim() },
    });
    return res.data?.data ?? res.data;
  },

  async assignRfidCard(payload: { cardUid: string; customerId: string }): Promise<void> {
    assertOnlineForSensitiveBusinessAction();
    await apiClient.post<any>('/rfid/assign', {
      cardUid: payload.cardUid.trim(),
      customerId: payload.customerId,
    });
  },

  async markRfidCardLost(cardId: string, reason: string): Promise<void> {
    assertOnlineForSensitiveBusinessAction();
    await apiClient.post<any>('/rfid/mark-lost', {
      cardId,
      reason: reason.trim(),
    });
  },

  async unassignRfidCard(cardId: string, reason: string): Promise<void> {
    assertOnlineForSensitiveBusinessAction();
    await apiClient.post<any>('/rfid/unassign', {
      cardId,
      reason: reason.trim(),
    });
  },

  async listDairyStaff(): Promise<DairyStaffMemberItem[]> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>('/staff');
    const rows = Array.isArray(res.data?.data) ? res.data.data : [];
    return rows.map((u: any) => ({
      id: String(u.id),
      fullName: String(u.fullName || u.full_name || 'Staff Member'),
      role: String(u.role || 'STAFF'),
      status: String(u.status || 'ACTIVE'),
      centerName: u.centerName || u.center_name ? String(u.centerName || u.center_name) : null,
    }));
  },

  async getScopedReport(
    reportId: 'milk-sales' | 'farmer-outstanding' | 'staff-activity' | 'device-health',
    centerId?: string | null
  ): Promise<any> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>(`/reports/${reportId}`, {
      params: centerId ? { centerId } : undefined,
    });
    return res.data?.data ?? res.data;
  },

  async listRegisteredKioskDevices(centerId?: string | null): Promise<
    Array<{
      id: string;
      deviceId: string;
      deviceName: string;
      deviceType: string;
      centerId: string | null;
      status: string;
      firmwareVersion: string | null;
      signalStrengthRssi: number | null;
      batteryLevel: number | null;
      lastHeartbeatAt: string | null;
      lastSuccessfulReadingAt: string | null;
      pendingOfflineSyncEvents: number;
      peripherals: Record<string, any>;
    }>
  > {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>('/devices', {
      params: centerId ? { centerId } : undefined,
    });
    const rows = Array.isArray(res.data?.data) ? res.data.data : [];
    return rows.map((d: any) => ({
      id: String(d.id || d.deviceId),
      deviceId: String(d.deviceId || ''),
      deviceName: String(d.deviceName || d.deviceId || 'Device'),
      deviceType: String(d.deviceType || 'COUNTER_TERMINAL'),
      centerId: d.centerId ? String(d.centerId) : null,
      status: String(d.status || 'UNKNOWN'),
      firmwareVersion: d.firmwareVersion ? String(d.firmwareVersion) : null,
      signalStrengthRssi:
        typeof d.signalStrengthRssi === 'number' ? d.signalStrengthRssi : null,
      batteryLevel: typeof d.batteryLevel === 'number' ? d.batteryLevel : null,
      lastHeartbeatAt: d.lastHeartbeatAt ? String(d.lastHeartbeatAt) : null,
      lastSuccessfulReadingAt: d.lastSuccessfulReadingAt
        ? String(d.lastSuccessfulReadingAt)
        : null,
      pendingOfflineSyncEvents: Number(d.pendingOfflineSyncEvents ?? 0),
      peripherals: d.peripherals && typeof d.peripherals === 'object' ? d.peripherals : {},
    }));
  },

  async registerKioskDevice(payload: {
    centerId: string;
    deviceIdentifier: string;
    deviceType?: 'COUNTER_TERMINAL' | 'REGISTRATION_TABLET' | 'MOBILE_COLLECTOR';
    appVersion?: string;
  }): Promise<{
    deviceId: string;
    deviceIdentifier: string;
    organizationId: string;
    centerId: string;
    deviceType: string;
    status: string;
    registeredAt?: string;
  }> {
    assertOnlineForSensitiveBusinessAction();
    const cleanIdentifier = payload.deviceIdentifier.trim();
    if (cleanIdentifier.length < 3 || cleanIdentifier.length > 100) {
      throw new Error('Device Identifier must be between 3 and 100 characters.');
    }
    const res = await apiClient.post<any>('/devices/register', {
      centerId: payload.centerId,
      deviceIdentifier: cleanIdentifier,
      deviceType: payload.deviceType || 'COUNTER_TERMINAL',
      appVersion:
        payload.appVersion?.trim() ||
        (cleanIdentifier.toUpperCase().startsWith('DFARM-ESP32-')
          ? 'dfarm-ekomilk-kam98-ble-1.0.0'
          : '1.0.0'),
    });
    const data = res.data?.data ?? res.data;
    // Do NOT persist or expose one-time raw station tokens in mobile client state unless explicitly needed.
    return {
      deviceId: String(data?.deviceId || ''),
      deviceIdentifier: String(data?.deviceIdentifier || cleanIdentifier),
      organizationId: String(data?.organizationId || ''),
      centerId: String(data?.centerId || payload.centerId),
      deviceType: String(data?.deviceType || payload.deviceType || 'COUNTER_TERMINAL'),
      status: String(data?.status || 'ACTIVE'),
      registeredAt: data?.registeredAt ? String(data.registeredAt) : undefined,
    };
  },

  async revokeKioskDevice(payload: {
    deviceId?: string;
    deviceIdentifier?: string;
    reason: string;
  }): Promise<any> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.post<any>('/devices/revoke', {
      ...(payload.deviceId ? { deviceId: payload.deviceId } : {}),
      ...(payload.deviceIdentifier ? { deviceIdentifier: payload.deviceIdentifier } : {}),
      reason: payload.reason.trim(),
    });
    return res.data?.data ?? res.data;
  },

  async reportDeviceHardwareDiagnostics(
    deviceId: string,
    payload: {
      firmwareVersion?: string | null;
      signalStrengthRssi?: number | null;
      batteryLevel?: number | null;
      lastSuccessfulReadingAt?: string | null;
      peripherals?: Record<string, any>;
    }
  ): Promise<any> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.post<any>(`/devices/${encodeURIComponent(deviceId)}/diagnostics`, payload);
    return res.data?.data ?? res.data;
  },

  async getDeviceCalibrationConfig(deviceId: string): Promise<any> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>(
      `/devices/${encodeURIComponent(deviceId)}/calibration/config`
    );
    return res.data?.data ?? res.data;
  },

  async updateDeviceCalibrationPasscodes(
    deviceId: string,
    payload: {
      slots: Array<{ slot: 1 | 2 | 3; value?: string; clear?: boolean }>;
      firmwareVersion?: string;
    }
  ): Promise<any> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.put<any>(
      `/devices/${encodeURIComponent(deviceId)}/calibration/passcodes`,
      payload
    );
    return res.data?.data ?? res.data;
  },

  async updateDeviceDeveloperMode(
    deviceId: string,
    payload: {
      action: 'CONFIRM_ON' | 'CONFIRM_OFF' | 'CLEAR_CONFIRMATION';
      displayConfirmation?: boolean;
      note?: string;
    }
  ): Promise<any> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.post<any>(
      `/devices/${encodeURIComponent(deviceId)}/calibration/developer-mode`,
      payload
    );
    return res.data?.data ?? res.data;
  },

  async requestDeviceCalibrationAdjustment(
    deviceId: string,
    payload: {
      deltaHundredths: 10 | -10;
      beforeHundredths?: number | null;
      channel?: string;
      notes?: string;
    }
  ): Promise<any> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.post<any>(
      `/devices/${encodeURIComponent(deviceId)}/calibration/adjustments`,
      payload
    );
    return res.data?.data ?? res.data;
  },

  async confirmDeviceCalibrationAdjustment(
    deviceId: string,
    auditId: string,
    payload: {
      afterHundredths: number;
      displayConfirmed: boolean;
      notes?: string;
    }
  ): Promise<any> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.post<any>(
      `/devices/${encodeURIComponent(deviceId)}/calibration/adjustments/${encodeURIComponent(auditId)}/confirm`,
      payload
    );
    return res.data?.data ?? res.data;
  },

  async attemptDeviceAutoSequence(deviceId: string): Promise<any> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.post<any>(
      `/devices/${encodeURIComponent(deviceId)}/calibration/auto-sequence`,
      {}
    );
    return res.data?.data ?? res.data;
  },

  async recordDeviceKeypadAudit(
    deviceId: string,
    payload: {
      commandId: number | null;
      keyName: 'MODE' | 'UP' | 'DOWN' | 'OK';
      outcome: string;
      firmwareVersion?: string | null;
      note?: string | null;
    }
  ): Promise<any> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.post<any>(
      `/devices/${encodeURIComponent(deviceId)}/calibration/keypad-audit`,
      payload
    );
    return res.data?.data ?? res.data;
  },

  async listDeviceCalibrationAudit(deviceId: string, limit = 50): Promise<any[]> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>(
      `/devices/${encodeURIComponent(deviceId)}/calibration/audit`,
      { params: { limit } }
    );
    const data = res.data?.data ?? res.data;
    return Array.isArray(data) ? data : [];
  },

  async getCollectionReceiptSnapshot(collectionId: string): Promise<{
    collectionId: string;
    receiptNumber: string;
    transactionCode?: string | null;
    dairyName: string;
    centerName: string;
    farmerName: string;
    farmerCode: string;
    milkType: string;
    shift: string;
    quantity: number;
    measurementUnit: 'KG' | 'LITERS';
    fatPercentage: number;
    snfPercentage: number | null;
    degreeClr: number | null;
    ratePerUnit: number;
    totalAmount: number;
    identificationMethod?: string | null;
    collectedAtIso: string;
    serverRecorded: boolean;
  }> {
    assertOnlineForSensitiveBusinessAction();
    const res = await apiClient.get<any>(
      `/collections/transactions/${encodeURIComponent(collectionId)}/receipt`
    );
    return res.data?.data ?? res.data;
  },
};
