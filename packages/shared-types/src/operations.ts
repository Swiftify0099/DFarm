import type {
  AdvanceRecoveryType,
  AdvanceStatus,
  BonusAllocationStatus,
  BonusCalculationModel,
  BonusMissingMeasurementPolicy,
  BonusPeriodStatus,
  BonusPeriodType,
  BonusQualityGateMode,
  BonusSchemeStatus,
  BonusSchemeType,
  BulkBuyerType,
  BulkDispatchStatus,
  MilkCategory,
  RetailMilkPaymentMode,
  SessionType,
  SupportTicketCategory,
  SupportTicketPriority,
  SupportTicketStatus,
} from './enums.js';

export interface CustomerAdvanceDetailDTO {
  id: string;
  organizationId: string;
  centerId: string;
  centerName?: string | null;
  customerId: string;
  customerName?: string | null;
  farmerCode?: string | null;
  advanceNumber: string;
  advanceDate: string;
  requestedAmount: number;
  approvedAmount: number;
  principalAmount: number;
  totalRecoveredAmount: number;
  outstandingAmount: number;
  recoveryType: AdvanceRecoveryType;
  accountingMode?: 'LEGACY_FULL_PRINCIPAL_DEBIT' | 'INSTALLMENT_SCHEDULE';
  installmentCount?: number | null;
  firstDueDate?: string | null;
  installmentFrequency?: 'MONTHLY' | 'FORTNIGHTLY' | 'TEN_DAY' | 'DAILY' | 'ONE_TIME';
  reason: string;
  status: AdvanceStatus;
  requestedBy?: string | null;
  requestedCustomerId?: string | null;
  requestedAt?: string | null;
  approvedBy?: string | null;
  approvedAt?: string | null;
  makerCheckerOverrideReason?: string | null;
  rejectedBy?: string | null;
  rejectedAt?: string | null;
  rejectionReason?: string | null;
  disbursedBy?: string | null;
  disbursedAt?: string | null;
  disbursementChannel?: string | null;
  disbursementReference?: string | null;
  disbursementReceiptNumber?: string | null;
  ledgerTransactionId?: string | null;
  currentLedgerBalance?: number;
  idempotencyKey?: string | null;
  writtenOffBy?: string | null;
  writtenOffAt?: string | null;
  writeOffReason?: string | null;
  installments?: AdvanceInstallmentDTO[];
  createdAt: string;
  updatedAt: string;
}

export interface AdvanceRecoveryRecordDTO {
  id: string;
  advanceId: string;
  organizationId: string;
  centerId: string;
  customerId: string;
  amount: number;
  recoveryMode: 'BILL_DEDUCTION' | 'MANUAL_CASH' | 'MANUAL_ONLINE' | 'LEDGER_OFFSET';
  referenceBillId?: string | null;
  referenceNumber?: string | null;
  ledgerTransactionId?: string | null;
  recoveredBy?: string | null;
  recoveredAt: string;
  notes?: string | null;
  status?: 'POSTED' | 'REVERSED';
  reversedAt?: string | null;
  reversedBy?: string | null;
  reversalReason?: string | null;
  reversalIdempotencyKey?: string | null;
  reversalLedgerTransactionId?: string | null;
  reversalCashLedgerEntryId?: string | null;
}

export interface AdvanceInstallmentDTO {
  id: string;
  advanceId: string;
  organizationId: string;
  customerId: string;
  centerId: string;
  installmentNumber: number;
  dueDate: string;
  principalAmount: number;
  recoveredAmount: number;
  status: 'DUE' | 'RECOVERED' | 'REVERSED' | 'WAIVED';
  billId?: string | null;
  recoveryId?: string | null;
  ledgerTransactionId?: string | null;
  reversalLedgerTransactionId?: string | null;
  recoveredAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RetailMilkSaleItemDTO {
  id: string;
  saleId: string;
  lineNumber: number;
  milkCategory: MilkCategory | 'MIXED';
  quantityLiters: number;
  returnedQuantityLiters: number;
  ratePerLiter: number;
  lineGrossAmount: number;
  lineDiscountAmount: number;
  lineNetAmount: number;
  fatPercentage?: number | null;
  snfPercentage?: number | null;
  clrDensity?: number | null;
  notes?: string | null;
  createdAt: string;
}

export interface RetailMilkSalePaymentDTO {
  id: string;
  saleId: string;
  receiptNumber?: string | null;
  paymentMode: Exclude<RetailMilkPaymentMode, RetailMilkPaymentMode.CREDIT_LEDGER | RetailMilkPaymentMode.MIXED>;
  amount: number;
  paymentReference?: string | null;
  paymentDate: string;
  status: 'POSTED' | 'REVERSED';
  reversedPaymentId?: string | null;
  cashLedgerEntryId?: string | null;
  ledgerTransactionId?: string | null;
  reversalReason?: string | null;
  idempotencyKey?: string | null;
  createdBy?: string | null;
  createdAt: string;
}

export interface RetailMilkSaleReturnDTO {
  id: string;
  saleId: string;
  returnNumber?: string | null;
  returnedQuantityLiters: number;
  refundAmount: number;
  refundMode: 'CASH' | 'ONLINE' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'LEDGER_CREDIT';
  reason: string;
  status: 'POSTED' | 'REVERSED';
  cashLedgerEntryId?: string | null;
  ledgerTransactionId?: string | null;
  idempotencyKey?: string | null;
  createdBy?: string | null;
  createdAt: string;
}

export interface RetailCustomerOutstandingDTO {
  customerId: string;
  customerName: string;
  farmerCode?: string | null;
  phoneNumber?: string | null;
  totalCreditSalesAmount: number;
  totalPaidAmount: number;
  totalReturnedCreditAmount: number;
  totalCancelledAmount: number;
  outstandingReceivableAmount: number;
  openCreditSalesCount: number;
}

export interface RetailMilkSaleDTO {
  id: string;
  saleCode: string;
  invoiceNumber?: string | null;
  receiptNumber?: string | null;
  organizationId: string;
  centerId: string;
  centerName?: string | null;
  saleMode: 'RFID_DEBIT' | 'RETAIL_POS';
  customerId?: string | null;
  buyerName: string;
  buyerPhone?: string | null;
  milkCategory: MilkCategory | 'MIXED';
  quantityLiters: number;
  returnedQuantityLiters: number;
  fatPercentage?: number | null;
  snfPercentage?: number | null;
  clrDensity?: number | null;
  ratePerLiter: number;
  grossAmount: number;
  discountAmount?: number;
  returnedAmount: number;
  netAmount: number;
  paidAmount?: number;
  outstandingAmount?: number;
  paymentMode: RetailMilkPaymentMode;
  paymentStatus: 'PAID' | 'CREDIT_DUE' | 'PARTIALLY_PAID' | 'RETURNED' | 'VOIDED';
  paymentReference?: string | null;
  businessDate: string;
  shiftType: SessionType;
  ledgerTransactionId?: string | null;
  cashLedgerEntryId?: string | null;
  status: 'COMPLETED' | 'PARTIALLY_RETURNED' | 'RETURNED' | 'CANCELLED';
  cancelledAt?: string | null;
  cancellationReason?: string | null;
  correctedFromSaleId?: string | null;
  notes?: string | null;
  items?: RetailMilkSaleItemDTO[];
  payments?: RetailMilkSalePaymentDTO[];
  returns?: RetailMilkSaleReturnDTO[];
  createdBy?: string | null;
  createdAt: string;
}

export interface BulkMilkBuyerRateAgreementDTO {
  id: string;
  organizationId: string;
  buyerId: string;
  milkCategory: MilkCategory | 'MIXED';
  agreedRatePerLiter: number;
  effectiveFrom: string;
  effectiveTo?: string | null;
  agreementReference?: string | null;
  notes?: string | null;
  isActive: boolean;
  createdBy?: string | null;
  createdAt: string;
}

export interface BulkMilkBuyerDTO {
  id: string;
  organizationId: string;
  buyerCode: string;
  name: string;
  buyerType: BulkBuyerType;
  contactPerson?: string | null;
  phoneNumber?: string | null;
  email?: string | null;
  address?: string | null;
  gstNumber?: string | null;
  defaultCowRate?: number | null;
  defaultBuffaloRate?: number | null;
  defaultMixedRate?: number | null;
  creditLimitAmount?: number | null;
  paymentTermsDays?: number | null;
  isActive: boolean;
  deactivatedAt?: string | null;
  deactivationReason?: string | null;
  outstandingReceivableAmount?: number;
  totalDispatchesCount?: number;
  totalDispatchedLiters?: number;
  totalAcceptedLiters?: number;
  totalNetReceivableAmount?: number;
  totalSettledAmount?: number;
  rateAgreements?: BulkMilkBuyerRateAgreementDTO[];
  createdAt: string;
  updatedAt?: string;
}

export interface BulkDispatchSettlementDTO {
  id: string;
  dispatchId: string;
  receiptNumber?: string | null;
  paymentDate: string;
  amount: number;
  paymentMode: Exclude<RetailMilkPaymentMode, RetailMilkPaymentMode.CREDIT_LEDGER | RetailMilkPaymentMode.MIXED>;
  paymentReference?: string | null;
  notes?: string | null;
  status: 'POSTED' | 'REVERSED';
  reversedSettlementId?: string | null;
  reversalReason?: string | null;
  reversedAt?: string | null;
  reversedBy?: string | null;
  cashLedgerEntryId?: string | null;
  idempotencyKey?: string | null;
  createdBy?: string | null;
  createdAt: string;
}

export interface BulkDispatchStatusHistoryDTO {
  id: string;
  dispatchId: string;
  fromStatus?: BulkDispatchStatus | null;
  toStatus: BulkDispatchStatus;
  reason?: string | null;
  changedBy?: string | null;
  createdAt: string;
}

export interface BulkBuyerLedgerDTO {
  buyer: BulkMilkBuyerDTO;
  summary: {
    totalDispatches: number;
    totalDispatchedLiters: number;
    totalAcceptedLiters: number;
    totalRejectedLiters: number;
    totalShortageLiters: number;
    totalNetReceivableAmount: number;
    totalSettledAmount: number;
    outstandingReceivableAmount: number;
  };
  dispatches: BulkMilkDispatchDTO[];
  settlements: BulkDispatchSettlementDTO[];
}

export interface BulkMilkDispatchDTO {
  id: string;
  challanNumber: string;
  organizationId: string;
  centerId: string;
  centerName?: string | null;
  buyerId: string;
  buyerName?: string | null;
  buyerType?: BulkBuyerType;
  dispatchDate: string;
  dispatchTime: string;
  shiftType?: SessionType | null;
  milkCategory: MilkCategory | 'MIXED';
  dispatchedQuantityLiters: number;
  acceptedQuantityLiters?: number | null;
  rejectedQuantityLiters?: number | null;
  shortageLiters?: number | null;
  fatPercentage?: number | null;
  snfPercentage?: number | null;
  clrDensity?: number | null;
  acceptedFatPercentage?: number | null;
  acceptedSnfPercentage?: number | null;
  acceptedClrDensity?: number | null;
  ratePerLiter: number;
  dispatchRateMode?: 'BUYER_AGREEMENT' | 'BUYER_DEFAULT' | 'MANUAL';
  agreementId?: string | null;
  grossDispatchValue: number;
  acceptedValue: number;
  deductionAdjustmentAmount: number;
  netReceivableAmount: number;
  settledAmount: number;
  outstandingReceivableAmount: number;
  tankerNumber?: string | null;
  driverName?: string | null;
  driverPhone?: string | null;
  sealNumber?: string | null;
  sourceProcurementLiters?: number | null;
  status: BulkDispatchStatus;
  paymentStatus: 'UNPAID' | 'PARTIALLY_PAID' | 'SETTLED';
  invoiceNumber?: string | null;
  dispatchedAt?: string | null;
  acceptedAt?: string | null;
  rejectedAt?: string | null;
  cancelledAt?: string | null;
  cancellationReason?: string | null;
  notes?: string | null;
  settlements?: BulkDispatchSettlementDTO[];
  createdAt: string;
}

export interface AnnualBonusPeriodDTO {
  id: string;
  organizationId: string;
  periodCode: string;
  name: string;
  periodType: BonusPeriodType;
  financialYear: string;
  startDate: string;
  endDate: string;
  status: BonusPeriodStatus;
  createdBy: string;
  closedBy?: string | null;
  closedAt?: string | null;
  closureNotes?: string | null;
  reopenedBy?: string | null;
  reopenedAt?: string | null;
  reopenReason?: string | null;
  schemeCount?: number;
  postedExpense?: number;
  createdAt: string;
  updatedAt: string;
}

export interface AnnualBonusEligibilityRuleDTO {
  id?: string;
  centerId?: string | null;
  centerName?: string | null;
  milkCategory: 'ALL' | 'COW' | 'BUFFALO';
  minCollectionLiters: number;
  minActiveDays: number;
  minCollectionCount: number;
  minAvgFat?: number | null;
  minAvgSnf?: number | null;
  fixedAmount: number;
  ratePerLiter: number;
  qualityBonusPerLiter: number;
  bonusPercentage: number;
  isActive?: boolean;
}

export interface AnnualBonusSchemeDTO {
  id: string;
  organizationId: string;
  periodId?: string | null;
  periodName?: string | null;
  periodStatus?: BonusPeriodStatus | null;
  parentSchemeId?: string | null;
  centerId?: string | null;
  centerName?: string | null;
  schemeCode: string;
  name: string;
  schemeType: BonusSchemeType;
  periodType: BonusPeriodType;
  description?: string | null;
  financialYear: string;
  startDate: string;
  endDate: string;
  milkCategoryFilter: 'ALL' | 'COW' | 'BUFFALO';
  calculationModel: BonusCalculationModel;
  ledgerTransactionType: 'CUSTOMER_INCENTIVE_CREDIT' | 'ANNUAL_BONUS_CREDIT';
  fixedAmountPerFarmer: number;
  ratePerLiter: number;
  minAvgFat?: number | null;
  minAvgSnf?: number | null;
  qualityBonusPerLiter: number;
  bonusPercentage: number;
  maxBonusPerFarmer?: number | null;
  minCollectionLiters: number;
  minActiveDays: number;
  minCollectionCount: number;
  qualityGateMode: BonusQualityGateMode;
  missingMeasurementPolicy: BonusMissingMeasurementPolicy;
  roundingMode: string;
  cowRatePerLiter?: number | null;
  buffaloRatePerLiter?: number | null;
  cowQualityBonusPerLiter?: number | null;
  buffaloQualityBonusPerLiter?: number | null;
  cowMinAvgFat?: number | null;
  buffaloMinAvgFat?: number | null;
  cowMinAvgSnf?: number | null;
  buffaloMinAvgSnf?: number | null;
  eligibilityRules?: AnnualBonusEligibilityRuleDTO[];
  version: number;
  calculationRunNo: number;
  lastCalculatedBy?: string | null;
  lastCalculatedAt?: string | null;
  status: BonusSchemeStatus;
  eligibleFarmersCount: number;
  ineligibleFarmersCount?: number;
  postedAllocationsCount: number;
  failedAllocationsCount: number;
  totalEstimatedPayout: number;
  totalPostedAmount: number;
  totalReversedAmount?: number;
  createdBy: string;
  submittedBy?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  reviewNotes?: string | null;
  approvedBy?: string | null;
  approvedAt?: string | null;
  makerCheckerOverrideReason?: string | null;
  rejectedBy?: string | null;
  rejectedAt?: string | null;
  rejectionReason?: string | null;
  cancelledBy?: string | null;
  cancelledAt?: string | null;
  cancellationReason?: string | null;
  postedBy?: string | null;
  postedAt?: string | null;
  reversedBy?: string | null;
  reversedAt?: string | null;
  reversalReason?: string | null;
  snapshotLockedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AnnualBonusAllocationDTO {
  id: string;
  schemeId: string;
  centerId?: string | null;
  centerName?: string | null;
  customerId: string;
  farmerCode?: string | null;
  customerName?: string | null;
  calculationRunNo: number;
  totalLiters: number;
  cowLiters: number;
  buffaloLiters: number;
  activeDays: number;
  collectionCount: number;
  eligibleMilkAmount: number;
  avgFat?: number | null;
  avgSnf?: number | null;
  missingFatCount: number;
  missingSnfCount: number;
  invalidMeasurementCount: number;
  missingMeasurementCount?: number;
  qualityBasis?: string | null;
  appliedRatePerLiter: number;
  appliedPercentage: number;
  appliedFixedAmount: number;
  fixedComponent: number;
  volumeComponent: number;
  qualityComponent: number;
  percentageComponent: number;
  calculatedAmount: number;
  adjustedAmount: number;
  finalBonusAmount: number;
  overrideReason?: string | null;
  adjustedBy?: string | null;
  adjustedAt?: string | null;
  isEligible: boolean;
  ineligibilityReason?: string | null;
  ledgerTransactionId?: string | null;
  ledgerTransactionType?: string | null;
  reversalLedgerTransactionId?: string | null;
  reversalReason?: string | null;
  postedAt?: string | null;
  reversedAt?: string | null;
  postingAttempts: number;
  postingErrorCode?: string | null;
  postingErrorMessage?: string | null;
  isSnapshotLocked: boolean;
  calculatedAt?: string | null;
  payoutStatus: BonusAllocationStatus | string;
}

export interface AnnualBonusSnapshotDTO {
  id: string;
  schemeId: string;
  allocationId: string;
  customerId: string;
  calculationRunNo: number;
  snapshotPhase: 'PREVIEW' | 'APPROVED_LOCKED';
  schemeConfigSnapshot: Record<string, any>;
  customerSnapshot: Record<string, any>;
  collectionsSnapshot: Record<string, any>;
  formulaBreakdown: Record<string, any>;
  calculatedAmount: number;
  isEligible: boolean;
  exclusionReason?: string | null;
  snapshotHash: string;
  calculatedBy?: string | null;
  createdAt: string;
}

export interface AnnualBonusApprovalRecordDTO {
  id: string;
  schemeId: string;
  fromStatus?: string | null;
  toStatus: string;
  decision: string;
  actorId: string;
  actorName?: string | null;
  actorRole?: string | null;
  notes?: string | null;
  overrideReason?: string | null;
  metadataJson?: Record<string, any>;
  createdAt: string;
}

export interface AnnualBonusPostingFailureDTO {
  id: string;
  schemeId: string;
  allocationId: string;
  customerId: string;
  customerName?: string | null;
  farmerCode?: string | null;
  attemptNumber: number;
  errorCode: string;
  errorMessage: string;
  idempotencyKey?: string | null;
  actorId?: string | null;
  resolvedAt?: string | null;
  resolvedLedgerTransactionId?: string | null;
  createdAt: string;
}

export interface FarmerBonusStatementDetailDTO extends AnnualBonusAllocationDTO {
  schemeCode: string;
  schemeName: string;
  schemeType: BonusSchemeType;
  periodType: BonusPeriodType;
  financialYear: string;
  startDate: string;
  endDate: string;
  calculationModel: BonusCalculationModel;
  schemeStatus: BonusSchemeStatus;
  explanationText: string;
  formulaSummary: string;
  snapshotHash?: string | null;
  formulaBreakdown?: Record<string, any> | null;
}

export interface AnnualBonusReportSummaryDTO {
  summary: {
    schemeCount: number;
    draftOrPreviewCount: number;
    pendingApprovalCount: number;
    approvedUnpostedCount: number;
    postedSchemeCount: number;
    reversedSchemeCount: number;
    totalEstimated: number;
    totalPosted: number;
    totalReversed: number;
    postingFailuresCount: number;
    unresolvedFailuresCount: number;
  };
  byPeriod: Array<{
    financialYear: string;
    periodType: string;
    startDate: string;
    endDate: string;
    schemeCount: number;
    totalEstimated: number;
    totalPosted: number;
    totalReversed: number;
  }>;
  byCenter: Array<{
    centerId: string | null;
    centerName: string;
    financialYear: string;
    schemesCount: number;
    eligibleAllocationsCount: number;
    postedAllocationsCount: number;
    failedAllocationsCount: number;
    reversedAllocationsCount: number;
    totalAllocatedAmount: number;
    totalPostedAmount: number;
    totalReversedAmount: number;
  }>;
  schemes: AnnualBonusSchemeDTO[];
  postingFailures: AnnualBonusPostingFailureDTO[];
}

export interface SupportTicketDTO {
  id: string;
  ticketNumber: string;
  organizationId: string;
  centerId?: string | null;
  centerName?: string | null;
  requesterUserId?: string | null;
  requesterCustomerId?: string | null;
  requesterActorType: 'STAFF' | 'FARMER';
  requesterRoleSnapshot?: string;
  requesterName: string;
  category: SupportTicketCategory | string;
  subcategory?: string | null;
  priority: SupportTicketPriority | string;
  status: SupportTicketStatus | string;
  subject: string;
  description: string;
  attachmentNames: string[];
  attachmentCount?: number;
  assignedToUserId?: string | null;
  assignedToName?: string | null;
  assignedAt?: string | null;
  escalationLevel: number;
  escalationTarget?: 'NONE' | 'INTERNAL' | 'PLATFORM' | string;
  escalationReason?: string | null;
  escalatedAt?: string | null;
  escalatedToPlatformAt?: string | null;
  platformQueueStatus?: string | null;
  platformTeam?: string | null;
  platformAssignedName?: string | null;
  platformResolvedAt?: string | null;
  platformResolutionNote?: string | null;
  resolutionSummary?: string | null;
  resolvedByName?: string | null;
  closureReason?: string | null;
  rejectionReason?: string | null;
  reopenCount?: number;
  reopenedAt?: string | null;
  reopenedByName?: string | null;
  slaResponseDueAt?: string | null;
  slaResolutionDueAt?: string | null;
  slaEscalationDueAt?: string | null;
  slaPausedAt?: string | null;
  slaPausedReason?: string | null;
  slaTotalPausedSeconds?: number;
  slaResponseBreachedAt?: string | null;
  slaResolutionBreachedAt?: string | null;
  slaBreachedFlag?: boolean;
  firstRespondedAt?: string | null;
  lastPublicReplyAt?: string | null;
  resolvedAt?: string | null;
  closedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SupportTicketCommentDTO {
  id: string;
  ticketId: string;
  authorUserId?: string | null;
  authorCustomerId?: string | null;
  senderActorType?: 'FARMER' | 'DAIRY_STAFF' | 'PLATFORM_SUPPORT' | 'SYSTEM' | string;
  senderName?: string;
  authorName: string;
  authorRole: string;
  message: string;
  isInternalNote: boolean;
  visibilityScope?: 'PUBLIC' | 'INTERNAL_DAIRY' | 'PLATFORM_SHARED' | string;
  requestInfoFlag?: boolean;
  attachmentNames: string[];
  attachments?: SupportTicketAttachmentDTO[];
  createdAt: string;
}

export interface SupportTicketHistoryDTO {
  id: string;
  ticketId: string;
  eventType: string;
  fromStatus?: string | null;
  toStatus?: string | null;
  fromPriority?: string | null;
  toPriority?: string | null;
  fromAssigneeId?: string | null;
  fromAssigneeName?: string | null;
  toAssigneeId?: string | null;
  toAssigneeName?: string | null;
  actorActorType: string;
  actorName: string;
  actorRole: string;
  reason?: string | null;
  metadataJson?: Record<string, any>;
  createdAt: string;
}

export interface SupportTicketAttachmentDTO {
  id: string;
  ticketId: string;
  commentId?: string | null;
  originalFilename: string;
  mimeType: string;
  byteSize: number;
  checksumSha256?: string;
  uploaderActorType: string;
  uploaderName: string;
  uploaderRole: string;
  validationState: 'PENDING' | 'VALIDATED' | 'QUARANTINED' | 'REJECTED' | string;
  validationReason?: string | null;
  isInternalOnly: boolean;
  downloadUrl?: string;
  signedUrl?: string | null;
  createdAt: string;
}

export interface SupportSlaConfigDTO {
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  firstResponseMinutes: number;
  resolutionMinutes: number;
  escalationMinutes: number;
  autoEscalateEnabled?: boolean;
  warningThresholdPercent?: number;
  pauseOnWaitingCustomer?: boolean;
}

export interface SupportSlaReportDTO {
  totalTickets: number;
  openCount: number;
  inProgressCount: number;
  waitingForCustomerCount: number;
  escalatedCount: number;
  platformEscalatedCount: number;
  resolvedCount: number;
  closedCount: number;
  rejectedCount: number;
  slaBreachedCount: number;
  responseBreachedCount: number;
  resolutionBreachedCount: number;
  avgFirstResponseMinutes: number;
  avgResolutionMinutes: number;
  byPriority: Array<{ priority: string; count: number; breachedCount: number }>;
  byCategory: Array<{ category: string; count: number }>;
  byCenter: Array<{ centerId: string | null; centerName: string; count: number; breachedCount: number }>;
  recentBreaches: Array<{
    id: string;
    ticketId: string;
    ticketNumber: string;
    breachType: string;
    dueAt: string;
    detectedAt: string;
    elapsedActiveMinutes: number;
  }>;
}

export interface SupportNotificationDTO {
  id: string;
  ticketId: string;
  eventType: string;
  title: string;
  bodyPreview: string;
  isRead: boolean;
  createdAt: string;
}

export interface PlatformSupportTicketDTO {
  id: string;
  ticketNumber: string;
  organizationId: string;
  dairyName: string;
  dairyCode?: string | null;
  category: string;
  subcategory?: string | null;
  priority: string;
  status: string;
  platformQueueStatus: string;
  platformTeam?: string | null;
  platformAssignedUserId?: string | null;
  platformAssignedName?: string | null;
  subject: string;
  description: string;
  requesterActorType: 'STAFF' | 'FARMER';
  requesterRoleSnapshot?: string;
  requesterLabel: string;
  escalationLevel: number;
  escalationReason?: string | null;
  escalatedToPlatformAt?: string | null;
  platformResolvedAt?: string | null;
  platformResolutionNote?: string | null;
  slaResponseDueAt?: string | null;
  slaResolutionDueAt?: string | null;
  slaBreachedFlag: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HardwareCalibrationSeparationSpec {
  mode: 'APP_SOFTWARE_OFFSET' | 'ANALYZER_DEVICE_CALIBRATION';
  verifiedOnTargetHardware: boolean;
  targetModel: string;
  status: 'AVAILABLE' | 'BLOCKED_UNVERIFIED_PROTOCOL';
  blockerReason?: string | null;
}
