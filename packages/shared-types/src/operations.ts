import type {
  AdvanceRecoveryType,
  AdvanceStatus,
  BonusCalculationModel,
  BonusSchemeStatus,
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
  installmentCount?: number | null;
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

export interface AnnualBonusSchemeDTO {
  id: string;
  organizationId: string;
  centerId?: string | null;
  centerName?: string | null;
  schemeCode: string;
  name: string;
  financialYear: string;
  startDate: string;
  endDate: string;
  milkCategoryFilter: 'ALL' | 'COW' | 'BUFFALO';
  calculationModel: BonusCalculationModel;
  fixedAmountPerFarmer: number;
  ratePerLiter: number;
  minAvgFat?: number | null;
  minAvgSnf?: number | null;
  qualityBonusPerLiter: number;
  minCollectionLiters: number;
  minActiveDays: number;
  version: number;
  status: BonusSchemeStatus;
  eligibleFarmersCount: number;
  totalEstimatedPayout: number;
  totalPostedAmount: number;
  createdBy: string;
  submittedBy?: string | null;
  approvedBy?: string | null;
  postedBy?: string | null;
  reversedBy?: string | null;
  reversalReason?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AnnualBonusAllocationDTO {
  id: string;
  schemeId: string;
  customerId: string;
  farmerCode?: string | null;
  customerName?: string | null;
  totalLiters: number;
  activeDays: number;
  avgFat?: number | null;
  avgSnf?: number | null;
  fixedComponent: number;
  volumeComponent: number;
  qualityComponent: number;
  calculatedAmount: number;
  adjustedAmount: number;
  finalBonusAmount: number;
  isEligible: boolean;
  ineligibilityReason?: string | null;
  ledgerTransactionId?: string | null;
  payoutStatus: 'PREVIEW' | 'APPROVED' | 'POSTED' | 'REVERSED';
}

export interface SupportTicketDTO {
  id: string;
  ticketNumber: string;
  organizationId: string;
  centerId?: string | null;
  requesterUserId?: string | null;
  requesterCustomerId?: string | null;
  requesterActorType: 'STAFF' | 'FARMER';
  requesterName: string;
  category: SupportTicketCategory;
  priority: SupportTicketPriority;
  status: SupportTicketStatus;
  subject: string;
  description: string;
  attachmentNames: string[];
  assignedToUserId?: string | null;
  assignedToName?: string | null;
  escalationLevel: number;
  escalatedAt?: string | null;
  slaResponseDueAt?: string | null;
  slaResolutionDueAt?: string | null;
  firstRespondedAt?: string | null;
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
  authorName: string;
  authorRole: string;
  message: string;
  isInternalNote: boolean;
  attachmentNames: string[];
  createdAt: string;
}

export interface HardwareCalibrationSeparationSpec {
  mode: 'APP_SOFTWARE_OFFSET' | 'ANALYZER_DEVICE_CALIBRATION';
  verifiedOnTargetHardware: boolean;
  targetModel: string;
  status: 'AVAILABLE' | 'BLOCKED_UNVERIFIED_PROTOCOL';
  blockerReason?: string | null;
}
