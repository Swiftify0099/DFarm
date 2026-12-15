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

export interface RetailMilkSaleDTO {
  id: string;
  saleCode: string;
  organizationId: string;
  centerId: string;
  centerName?: string | null;
  saleMode: 'RFID_DEBIT' | 'RETAIL_POS';
  customerId?: string | null;
  buyerName: string;
  buyerPhone?: string | null;
  milkCategory: MilkCategory;
  quantityLiters: number;
  returnedQuantityLiters: number;
  fatPercentage?: number | null;
  snfPercentage?: number | null;
  clrDensity?: number | null;
  ratePerLiter: number;
  grossAmount: number;
  returnedAmount: number;
  netAmount: number;
  paymentMode: RetailMilkPaymentMode;
  paymentStatus: 'PAID' | 'CREDIT_DUE' | 'PARTIALLY_PAID' | 'RETURNED' | 'VOIDED';
  paymentReference?: string | null;
  businessDate: string;
  shiftType: SessionType;
  ledgerTransactionId?: string | null;
  cashLedgerEntryId?: string | null;
  status: 'COMPLETED' | 'PARTIALLY_RETURNED' | 'RETURNED' | 'CANCELLED';
  notes?: string | null;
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
  isActive: boolean;
  createdAt: string;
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
  ratePerLiter: number;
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
  notes?: string | null;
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
