// DFarm Dairy Admin Web — Core Domain Type Definitions
// Strictly typed according to the Greenfield Product Specification

export type MilkCategory = 'COW' | 'BUFFALO'
export type CustomerStatus = 'PENDING_APPROVAL' | 'ACTIVE' | 'REJECTED' | 'SUSPENDED' | 'DELETED'
export type ShiftType = 'MORNING' | 'EVENING'

// 1. Tenant & Dairy Profile
export interface DairyProfile {
  id: string
  dairyCode: string
  name: string
  registrationNumber: string
  ownerName: string
  primaryContactPhone: string
  contactEmail: string
  address: {
    village: string
    subDistrict: string
    district: string
    state: string
    pincode: string
  }
  operationalDetails: {
    morningShiftStart: string
    morningShiftEnd: string
    eveningShiftStart: string
    eveningShiftEnd: string
    activeMilkTypes: MilkCategory[]
    billingCycleDays: 7 | 10 | 15 | 30
    autoApproveBiometrics: false // Always requires Dairy Admin review
  }
  subscriptionTier: 'STANDARD_DAIRY' | 'ENTERPRISE_DAIRY'
  status: 'ACTIVE' | 'PENDING_SETUP' | 'SUSPENDED'
  createdAt: string
  updatedAt: string
}

// 2. Authentication & Admin Operator
export type AdminStaffRole =
  | 'PRIMARY_DAIRY_ADMIN'
  | 'DAIRY_OWNER'
  | 'DAIRY_ADMIN'
  | 'CENTER_MANAGER'
  | 'REGISTRATION_OFFICER'
  | 'SUPERVISOR'
  | 'SHIFT_SUPERVISOR'
  | 'COLLECTION_OPERATOR'
  | 'ACCOUNTANT'
  | 'INVENTORY_MANAGER'
  | 'FARMER_CUSTOMER'
  | 'GUEST_FARMER'

export interface DairyAmcEntitlement {
  dairyId: string
  subscriptionId?: string | null
  planId?: string | null
  planName?: string | null
  amcStatus:
    | 'ACTIVE'
    | 'RENEWAL_DUE'
    | 'GRACE_PERIOD'
    | 'EXPIRED'
    | 'SUSPENDED'
    | 'PENDING_PAYMENT'
    | 'CANCELLED'
    | 'NONE'
  expiryDate?: string | null
  graceUntilDate?: string | null
  daysRemaining: number | null
  daysInGraceRemaining: number | null
  collectionAccess: 'FULL' | 'WARN' | 'READ_ONLY' | 'BLOCKED'
  dairyAdminAccess: 'FULL' | 'WARN' | 'READ_ONLY' | 'BLOCKED'
  warningBanner?: string | null
  suspensionReason?: string | null
  policy?: {
    gracePeriodDays: number
    renewalWarningDays: number
    collectionExpiryPolicy: string
    dairyAdminExpiryPolicy: string
  }
}

export interface DairyAdminUser {
  id: string
  mobileNumber: string
  fullName: string
  dairyId: string
  dairyName: string
  dairyCode: string
  centerId?: string | null
  centerName?: string | null
  centerCode?: string | null
  centerIds?: string[]
  customerCode?: string | null
  globalCustomerId?: string | null
  personId?: string | null
  status?: CustomerStatus | 'APPROVED' | 'UNREGISTERED'
  membershipStatus?: string
  actorType?: 'STAFF' | 'CUSTOMER'
  memberships?: Array<{
    organizationId: string
    dairyName: string
    dairyCode?: string
    tenantCustomerId: string
    farmerCode?: string
    centerId?: string
    centerName?: string
    membershipStatus: string
  }>
  isPrimaryAdmin: boolean
  role: AdminStaffRole
  permissions: Permission[]
  timezone?: string
  amcEntitlement?: DairyAmcEntitlement
  lastLoginAt: string
  sessionToken: string
}

export type Permission =
  | 'VIEW_DASHBOARD'
  | 'MANAGE_CUSTOMERS'
  | 'APPROVE_REGISTRATIONS'
  | 'MANAGE_FACE_ENROLLMENT'
  | 'MANAGE_RFID'
  | 'MANAGE_COLLECTIONS'
  | 'PERFORM_ADJUSTMENTS'
  | 'MANAGE_RATE_CHARTS'
  | 'VIEW_RATE_CHARTS'
  | 'CREATE_RATE_CHART'
  | 'EDIT_RATE_CHART'
  | 'SUBMIT_RATE_CHART'
  | 'APPROVE_RATE_CHART'
  | 'PUBLISH_RATE_CHART'
  | 'MANAGE_RATE_CHART_PERMISSIONS'
  | 'VIEW_LEDGER'
  | 'PERFORM_LEDGER_ADJUSTMENT'
  | 'GENERATE_BILLS'
  | 'MANAGE_FEED_INVENTORY'
  | 'RECORD_FEED_SALES'
  | 'RECONCILE_PAYMENTS'
  | 'VIEW_REPORTS'
  | 'EXPORT_REPORTS'
  | 'MANAGE_DEVICES'
  | 'MANAGE_STAFF'
  | 'VIEW_AUDIT_LOGS'
  | (string & {})

// 3. Customer & Registration
export interface Customer {
  id: string
  dairyId: string
  customerCode: string // e.g. "C-104"
  fullName: string
  mobileNumber: string
  fatherOrHusbandName: string
  status: CustomerStatus
  preferredCategory: MilkCategory
  registrationDate: string
  village: string
  bankDetails?: {
    accountHolderName: string
    bankName: string
    accountNumber: string
    ifscCode: string
    upiId?: string
  }
  biometric: {
    faceEnrollmentStatus: FaceEnrollmentStatus
    faceEnrolledAt?: string
    faceModelVersion?: string
    consentEvidenceHash?: string
  }
  rfidCard?: {
    cardUid: string
    assignedAt: string
    status: 'ACTIVE' | 'LOST' | 'DISABLED' | 'REVOKED'
  }
  summary: {
    totalLitersDelivered: number
    pendingBalance: number
    totalFeedPurchased: number
    lastDeliveryDate?: string
  }
  isSoftDeleted: boolean
  deletedAt?: string
  deletedReason?: string
  auditCount: number
}

export interface CustomerRegistrationRequest {
  id: string
  dairyId: string
  candidateName: string
  mobileNumber: string
  submittedAt: string
  address: string
  village: string
  preferredCategory: MilkCategory
  bankDetails?: {
    accountNumber: string
    bankName: string
    ifscCode: string
  }
  faceCapture: {
    templateVersion: string | null
    modelVersion: string | null
    consentTimestamp: string | null
    consentAgreed: boolean
    enrollmentStatus: FaceEnrollmentStatus | string
    qualityScore: number | null
    captureDevice: string | null
  } | null
  status: 'PENDING' | 'APPROVED' | 'REJECTED'
  rejectionReason?: string
  reviewedBy?: string
  reviewedAt?: string
}

// 4. Face Enrollment Management
export type FaceEnrollmentStatus =
  | 'NOT_ENROLLED'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'RE_ENROLL_REQUESTED'
  | 'REJECTED'
  | 'REVOKED'

export interface FaceEnrollmentRecord {
  id: string
  customerId: string
  customerCode: string
  customerName: string
  dairyId: string
  status: FaceEnrollmentStatus
  modelVersion: 'YuNet-v1.0 + SFace-INT8-v1.0'
  templateVersion: number
  consentGiven: boolean
  consentTimestamp: string
  qualityScore: number
  enrolledAt: string
  approvedAt?: string
  approvedBy?: string
  revokedAt?: string
  revokedBy?: string
  revocationReason?: string
  reEnrollmentNote?: string
  auditLogs: {
    timestamp: string
    action: string
    operator: string
    note?: string
  }[]
}

// 5. RFID Card Management
export interface RfidCardRecord {
  id: string
  cardUid: string
  dairyId: string
  customerId?: string
  customerCode?: string
  customerName?: string
  status: 'ACTIVE' | 'LOST' | 'DISABLED' | 'REVOKED' | 'UNASSIGNED'
  issuedAt: string
  issuedBy: string
  lastScannedAt?: string
  lastScannedDevice?: string
  replacementOfCardUid?: string
  notes?: string
}

// 6. Collection Session Management
export interface CollectionSession {
  id: string
  sessionId: string // e.g. "SES-2026-11-15-M"
  dairyId: string
  date: string
  shift: ShiftType
  status: 'OPEN' | 'CLOSED'
  openedAt: string
  closedAt?: string
  openingOperatorId: string
  openingOperatorName: string
  closingOperatorId?: string
  closingOperatorName?: string
  deviceId: string
  deviceName: string
  totals: {
    transactionCount: number
    totalLiters: number
    cowLiters: number
    buffaloLiters: number
    averageFat: number
    averageSnf: number
    totalAmount: number
  }
  syncStatus: 'SYNCED' | 'PENDING_SYNC' | 'SYNC_ERROR'
}

// 7. Milk Collection Transaction
export interface MilkCollectionTransaction {
  id: string
  transactionId: string // e.g. "TXN-78492"
  dairyId: string
  sessionId: string
  customerId: string
  customerCode: string
  customerName: string
  timestamp: string
  date: string
  shift: ShiftType
  milkCategory: MilkCategory
  weightLiters: number
  fatPercentage: number
  snfPercentage: number | null
  appliedRatePerLiter: number
  rateChartVersion: number
  rateChartId: string
  totalAmount: number
  deviceId: string
  operatorId: string
  status: 'CONFIRMED' | 'ADJUSTED' | 'FLAGGED'
  syncState: 'SYNCED' | 'OFFLINE_SYNCED' | 'PENDING'
  clrDensity?: number | null
  temperatureCelsius?: number | null
  weightSource?: string
  fatSource?: string
  snfSource?: string
  clrSource?: string
  manualOverride?: boolean
  overrideReason?: string | null
  deviceCapturedAt?: string | null
  serverReceivedAt?: string | null
  adjustment?: {
    adjustedAt: string
    adjustedBy: string
    originalWeight: number
    originalAmount: number
    reason: string
    adjustmentId: string
  }
}

// 8. Milk Quality Reading
export interface MilkQualityReading {
  id: string
  dairyId: string
  timestamp: string
  date: string
  shift: ShiftType
  customerCode: string
  customerName: string
  category: MilkCategory
  fat: number | null
  snf: number | null
  clrDensity: number | null
  temperatureCelsius?: number | null
  adulterationStatus: 'CLEAN' | 'SUSPECTED_WATER' | 'SUSPECTED_CHEMICAL'
  readingValid: boolean
  sensorTelemetry: {
    opticalLactometerOk: boolean
    weightCellStable: boolean
  }
}

// 9. Milk Rate Chart
export interface RateChartCell {
  fat: number
  snf: number | null
  degree?: number | null
  ratePerLiter?: number
  rate: number
}

export type RateAxesMode = 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE'

export interface MilkRateChart {
  id: string
  chartId?: string
  versionId?: string | null
  dairyId: string
  centerId?: string | null
  centerScope?: 'ORGANIZATION_WIDE' | 'CENTER_SPECIFIC'
  title: string
  milkCategory: MilkCategory
  pricingType?: 'GRID' | 'TWO_AXIS_FORMULA' | 'TOTAL_SOLIDS_FORMULA' | 'FORMULA'
  pricingMode?: 'MANUAL_MATRIX' | 'FORMULA' | 'VISION_OCR'
  axesMode?: RateAxesMode
  version: number
  status: 'DRAFT' | 'SUBMITTED' | 'PENDING_APPROVAL' | 'APPROVED' | 'ACTIVE' | 'PUBLISHED' | 'REJECTED' | 'ARCHIVED'
  lifecycleStatus?: string
  effectiveDate: string
  baseRatePerLiter: number | null
  baseFat?: number | null
  baseSnf?: number | null
  baseDegree?: number | null
  fatFactor?: number | null
  snfFactor?: number | null
  degreeFactor?: number | null
  minFat: number
  maxFat: number
  fatStep: number
  minSnf: number | null
  maxSnf: number | null
  snfStep: number
  minDegree?: number | null
  maxDegree?: number | null
  degreeStep?: number | null
  rateMatrix: RateChartCell[]
  cells?: Array<{ fat: number; snf: number | null; degree: number | null; ratePerLiter: number }>
  cellCount?: number
  ocrSourceMetadata?: Record<string, any> | null
  createdAt: string
  createdBy: string
  submittedBy?: string | null
  submittedAt?: string | null
  approvedBy?: string | null
  approvedAt?: string | null
  publishedBy?: string | null
  publishedAt?: string | null
  activatedAt?: string
  activatedBy?: string
  changeNotes: string
}

// 10. Customer Ledger
export type LedgerEntryType =
  | 'MILK_CREDIT'
  | 'FEED_DEBIT'
  | 'PAYMENT_RECEIVED'
  | 'AUTHORIZED_ADJUSTMENT'

export interface CustomerLedgerEntry {
  id: string
  dairyId: string
  customerId: string
  customerCode: string
  customerName: string
  timestamp: string
  date: string
  entryType: LedgerEntryType
  referenceType: 'COLLECTION_TX' | 'FEED_SALE' | 'PAYMENT_RECEIPT' | 'ADMIN_ADJUSTMENT'
  referenceId: string
  description: string
  debit: number // Amount owed by customer / deducted
  credit: number // Amount earned by customer / milk value
  runningBalance: number
  authorizedBy: string
  reason?: string
}

export interface DairyBillItem {
  id: string
  billId: string
  itemType: string
  referenceId?: string | null
  itemDate: string
  shiftType?: string | null
  milkCategory?: string | null
  quantity: number
  measurementUnit: string
  fatPercentage?: number | null
  snfPercentage?: number | null
  ratePerUnit?: number | null
  amount: number
  direction: 'CREDIT' | 'DEBIT'
  description?: string | null
}

// 11. Billing and Monthly Settlement
export interface DairyBill {
  id: string
  billNumber: string // e.g. "BILL-2026-11-0042"
  dairyId: string
  customerId: string
  customerCode: string
  customerName: string
  periodStart: string
  periodEnd: string
  cycleName: string
  totalMilkVolumeLiters: number
  totalMilkAmount: number
  totalFeedDeduction: number
  openingBalance?: number
  closingBalance?: number
  feedPurchasesDebit?: number
  feedRepaymentCredits?: number
  feedReturnCredits?: number
  feedNetDebit?: number
  advanceInstallmentDebit?: number
  advancesDebit?: number
  settledPayoutsAmount?: number
  pendingPayoutReservations?: number
  amountDueToDairy?: number
  isNegativeBalance?: boolean
  otherAdjustments: number
  netPayableAmount: number
  amountPaid: number
  remainingPayable: number
  outstandingBalance: number
  billStatus: string
  paymentStatus: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | (string & {})
  status:
    | 'DRAFT'
    | 'GENERATING'
    | 'GENERATED'
    | 'UNDER_REVIEW'
    | 'APPROVED'
    | 'FINALIZED'
    | 'PARTIALLY_PAID'
    | 'PAID'
    | 'SETTLED'
    | 'CORRECTION_REQUIRED'
    | 'CANCELLED'
    | (string & {})
  generatedAt: string
  generatedBy: string
  paidAt?: string | null
  lastPaymentReference?: string | null
  settledAt?: string
  notes?: string
  items?: DairyBillItem[]
}

export interface CollectionTrendPoint {
  date: string
  cowLiters: number
  buffaloLiters: number
  totalLiters: number
  totalAmount: number
  collectionCount: number
}

export interface DairyOperatingExpense {
  id: string
  centerId?: string | null
  expenseDate: string
  category:
    | 'ELECTRICITY'
    | 'RENT'
    | 'SALARY_WAGES'
    | 'MAINTENANCE'
    | 'TRANSPORT'
    | 'PACKAGING'
    | 'CHEMICALS_LAB'
    | 'OTHER'
  description: string
  amount: number
  paymentMode: 'CASH' | 'BANK_TRANSFER' | 'UPI' | 'CHEQUE' | 'ONLINE'
  paymentReference?: string | null
  status: 'POSTED' | 'REVERSED'
  createdAt?: string | null
}

export interface MilkTankInventoryItem {
  id: string
  organizationId: string
  centerId: string
  centerName?: string | null
  tankCode: string
  tankName: string
  tankType: string
  milkCategory: 'COW' | 'BUFFALO' | 'MIXED'
  measurementUnit: 'LITERS' | 'KG'
  capacityQuantity: number
  currentQuantity: number
  heldQuantity: number
  availableQuantity: number
  weightedAvgCostPerUnit: number
  isActive: boolean
}

export interface MilkBatchInventoryItem {
  id: string
  centerId: string
  tankId: string
  tankCode?: string | null
  tankName?: string | null
  batchCode: string
  milkCategory: string
  measurementUnit: 'LITERS' | 'KG'
  businessDate: string
  shiftType: string
  initialQuantity: number
  availableQuantity: number
  heldQuantity: number
  usableQuantity: number
  rejectedQuantity: number
  dispatchedQuantity: number
  wastageQuantity: number
  unitCost: number
  costBasisKnown: boolean
  qualityStatus: 'CLEARED' | 'QUALITY_HOLD' | 'REJECTED' | 'EXHAUSTED'
}

export interface MilkMovementInventoryItem {
  id: string
  tankId: string
  tankCode?: string | null
  tankName?: string | null
  batchId?: string | null
  batchCode?: string | null
  movementType: string
  direction: string
  quantity: number
  measurementUnit: 'LITERS' | 'KG'
  balanceAfter: number
  unitCost: number
  totalCostValue: number
  varianceQuantity?: number | null
  isReversed: boolean
  reason?: string | null
  occurredAt: string
}

export interface DairyProfitLossReport {
  period: {
    fromDate: string | null
    toDate: string | null
    centerId: string | null
  }
  isComplete: boolean
  completenessStatus: 'COMPLETE' | 'PARTIAL'
  incompleteReasons: string[]
  revenue: {
    milkSalesRevenue: number
    rfidMilkSalesRevenue?: number
    retailMilkSalesRevenue?: number
    milkSalesLiters: number
    milkSaleCount: number
    bulkDispatchRevenue?: number
    bulkDispatchLiters?: number
    bulkDispatchCount?: number
    feedGrossSalesRevenue: number
    feedReturnsAmount: number
    feedNetSalesRevenue: number
    totalOperatingRevenue: number
  }
  directCosts: {
    milkProcurementCost: number
    milkProcurementLiters: number
    milkProcurementLitersOnly?: number
    milkProcurementKgOnly?: number
    milkCollectionCount: number
    milkWastageLiters?: number
    milkWastageKg?: number
    milkWastageCost?: number
    feedCogs: number
    feedWastageCost?: number
    annualBonusExpense?: number
    feedCostBasisComplete: boolean
    totalDirectCosts: number
  }
  bonusExpense?: number
  grossProfit: number
  operatingExpenses: {
    totalOperatingExpenses: number
    expenseCount: number
    payrollRunCount?: number
    payrollExpense?: number
    byCategory: Record<string, number>
  }
  netProfitLoss: number
  settlements: {
    farmerPayoutsSettled: number
    farmerPayoutsInFlight: number
    farmerPayablesOutstanding: number
    note: string
  }
}

// 12. Feed Inventory and Sales
export interface FeedCategory {
  id: string
  organizationId: string
  code: string
  name: string
  description?: string
  isActive: boolean
}

export interface FeedProduct {
  id: string
  dairyId: string
  categoryId?: string | null
  categoryName?: string
  sku: string
  name: string
  category: string
  unit: 'BAG' | 'KG' | 'PIECE' | 'LITRE' | (string & {})
  packSize?: number
  packUnit?: string
  purchaseRate: number
  weightedAvgCost?: number
  costBasisKnown?: boolean
  taxRatePercent?: number
  hsnCode?: string | null
  stockValueAtCost?: number | null
  stockRetailValue?: number
  sellingRate: number
  availableStock: number
  minStockAlertLevel: number
  status: 'ACTIVE' | 'INACTIVE' | 'DISCONTINUED'
  description: string
  updatedAt: string
}

export interface FeedStockMovement {
  id: string
  dairyId: string
  centerId?: string | null
  centerName?: string
  productId: string
  productName: string
  movementType:
    | 'PURCHASE_RECEIPT'
    | 'PURCHASE_RESTOCK'
    | 'CUSTOMER_SALE'
    | 'CUSTOMER_RETURN'
    | 'DAMAGED_WRITE_OFF'
    | 'STOCK_CORRECTION'
    | 'CENTER_TRANSFER'
    | 'MANUAL_AUDIT_ADJUSTMENT'
    | (string & {})
  direction?: 'IN' | 'OUT'
  quantity: number
  previousStock: number
  resultingStock: number
  unitCost?: number
  costBasisKnown?: boolean
  totalCost?: number
  referenceId: string
  reason: string
  performedBy: string
  timestamp: string
}

export interface CustomerFeedSale {
  id: string
  dairyId: string
  centerId?: string | null
  centerName?: string
  saleId: string // e.g. "FS-940211"
  customerId: string
  customerCode: string
  customerName: string
  productId: string
  productName: string
  quantity: number
  returnedQuantity?: number
  returnableQuantity?: number
  unit: string
  unitPrice: number
  unitCostWac?: number
  totalAmount: number
  totalCogs?: number
  grossProfit?: number
  costBasisComplete?: boolean
  purchaseDate: string
  paymentMode: 'LEDGER_DEBIT' | 'CREDIT' | 'CASH' | 'ONLINE'
  paymentReference?: string | null
  status?: string
  remainingStock?: number
  balanceAfter?: number | null
  ledgerReferenceId?: string
  recordedBy: string
  notes?: string
}

export interface FeedSupplier {
  id: string
  organizationId: string
  supplierCode: string
  name: string
  contactPerson?: string | null
  phoneNumber: string
  email?: string | null
  address?: string | null
  gstNumber?: string | null
  panNumber?: string | null
  outstandingBalance: number
  purchaseCount: number
  totalPurchased: number
  totalPaid: number
  status: string
}

export interface FeedPurchaseItem {
  id: string
  productId: string
  productName: string
  productCode: string
  quantity: number
  unit: string
  unitCost: number
  taxRatePercent: number
  taxAmount: number
  totalCost: number
}

export interface FeedPurchase {
  id: string
  organizationId: string
  centerId: string
  centerName: string
  supplierId: string
  supplierName: string
  supplierCode: string
  purchaseOrderNumber?: string | null
  supplierInvoiceNumber: string
  purchaseDate: string
  status: 'ORDERED' | 'RECEIVED' | 'CANCELLED' | string
  subtotal: number
  taxAmount: number
  discountAmount: number
  totalAmount: number
  paidAmount: number
  payableAmount: number
  paymentStatus: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | string
  paymentMode?: string | null
  paymentReference?: string | null
  notes?: string
  receivedAt?: string | null
  items: FeedPurchaseItem[]
}

export interface FeedSupplierPayment {
  id: string
  supplierId: string
  supplierName: string
  supplierCode: string
  purchaseId?: string | null
  invoiceNumber?: string | null
  amount: number
  paymentMode: string
  paymentReference?: string | null
  paidAt: string
  recordedBy: string
  notes?: string
}

export interface FeedCustomerRepayment {
  id: string
  customerId: string
  customerCode: string
  customerName: string
  saleId?: string | null
  amount: number
  paymentChannel: 'CASH' | 'ONLINE' | 'BANK' | string
  paymentReference?: string | null
  repaidAt: string
  recordedBy: string
  notes?: string
}

export interface FeedReturnRecord {
  id: string
  saleId: string
  invoiceNumber: string
  customerId: string
  customerCode: string
  customerName: string
  productId: string
  productName: string
  returnQuantity: number
  unit: string
  creditAmount: number
  cogsReversed: number
  stockCondition: 'SALEABLE' | 'DAMAGED' | string
  refundMode: 'LEDGER_CREDIT' | 'CASH_REFUND' | 'ONLINE_REFUND' | string
  reason: string
  approvedByName: string
  returnedAt: string
}

export interface FeedCashLedgerEntry {
  id: string
  entryType: string
  paymentChannel: 'CASH' | 'ONLINE' | 'BANK' | string
  direction: 'INFLOW' | 'OUTFLOW'
  amount: number
  runningBalance: number
  referenceEntity?: string | null
  customerName?: string | null
  supplierName?: string | null
  paymentReference?: string | null
  description: string
  actorName: string
  occurredAt: string
}

export interface CustomerFeedOutstandingRow {
  customerId: string
  farmerCode: string
  fullName: string
  village: string
  feedPurchasedOnCredit: number
  feedRepaidDirect: number
  feedReturnedCredit: number
  netFeedExposure: number
  khataBalance: number
}

export interface FeedFinancialSummary {
  totalProducts: number
  totalStockUnits: number
  lowStockProductsCount: number
  unknownCostProductsCount: number
  totalInventoryValueAtCost: number
  totalInventoryRetailValue: number
  expectedProfitOnCurrentStock: number
  purchaseCount: number
  totalPurchasesAmount: number
  totalPurchaseTax: number
  totalPurchaseDiscount: number
  totalSupplierPaid: number
  supplierPayableOutstanding: number
  salesCount: number
  grossSalesRevenue: number
  totalReturnsAmount: number
  netSalesRevenue: number
  cashSalesRevenue: number
  onlineSalesRevenue: number
  ledgerDebitSalesRevenue: number
  totalCogs: number
  grossProfit: number
  grossMarginPercent: number
  costBasisComplete: boolean
  feedCashInHandBalance: number
  feedOnlineBankBalance: number
  feedTreasuryTotalInflow: number
  feedTreasuryTotalOutflow: number
  feedTreasuryNetBalance: number
  customerFeedReceivablesGross: number
  customerFeedCreditsDirect: number
  customerFeedOutstandingNet: number
}

// 13. Payments and Receipts
export interface PaymentRecord {
  id: string
  dairyId: string
  receiptNumber: string // e.g. "REC-8291"
  customerId: string
  customerCode: string
  customerName: string
  amount: number
  paymentDate: string
  paymentMethod: 'CASH' | 'BANK_TRANSFER' | 'UPI' | 'CHEQUE'
  transactionReference: string
  linkedBillId?: string
  billAllocations?: Array<{ billId: string; amount: number }>
  createdBy?: string | null
  linkedLedgerEntryId: string
  status: 'SUCCESS' | 'RECONCILED' | 'FAILED' | 'VOID' | 'SETTLED' | 'SUBMITTED' | 'APPROVED' | 'DRAFT' | 'PENDING_APPROVAL'
  bankAccountLast4?: string
  reconciledAt?: string
  verifiedBy: string
  notes?: string
}

export interface PaymentOverviewMetrics {
  totalPayableAmount: number
  totalPaidAmount: number
  paidCount: number
  pendingAmount: number
  pendingCount: number
  failedAmount: number
  failedCount: number
  unreconciledAmount: number
  unreconciledCount: number
}

export interface FarmerSettlementPreviewItem {
  customerId: string
  farmerCode: string
  fullName: string
  centerId: string
  centerName?: string
  bankName: string | null
  bankAccountNumberMask: string | null
  bankIfsc: string | null
  bankVerificationStatus: string
  beneficiaryStatus: string
  isBankValid: boolean
  bankValidationErrors: string[]
  openingBalance: number
  grossMilkAmount: number
  milkQuantityLiters: number
  collectionCount: number
  feedPurchaseDebits?: number
  feedRepaymentCredits?: number
  feedReturnCredits?: number
  feedNetDebit?: number
  advanceInstallmentDebits?: number
  legacyAdvanceDebits?: number
  deductionsAmount: number
  adjustmentsCredit: number
  adjustmentsDebit: number
  alreadyPaidAmount: number
  pendingReservedAmount: number
  closingBalance?: number
  grossNetPayableAmount?: number
  amountDueToDairy?: number
  isNegativeBalance?: boolean
  netPayableAmount: number
  remainingBalance: number
}

export interface SettlementCalculationPreview {
  organizationId: string
  centerId: string | null
  periodStart: string
  periodEnd: string
  calculatedAt: string
  calculationSnapshotHash: string
  totalFarmers: number
  totalEligibleFarmers: number
  totalMilkQuantityLiters: number
  totalGrossPayable: number
  totalDeductions: number
  totalNetPayable: number
  totalAlreadyPaid: number
  totalRemainingBalance: number
  warningsCount: number
  farmersWithInvalidBankCount: number
  centerBreakdowns: Array<{
    centerId: string
    centerName: string
    centerCode: string
    farmerCount: number
    eligibleCount: number
    totalMilkQuantity: number
    totalGrossPayable: number
    totalDeductions: number
    totalNetPayable: number
    totalAlreadyPaid: number
    totalRemainingBalance: number
  }>
  farmers: FarmerSettlementPreviewItem[]
}

export interface PaymentBatchRecord {
  id: string
  organizationId: string
  centerId: string | null
  batchNumber: string
  billingCycleId: string | null
  billingPeriodStart: string | null
  billingPeriodEnd: string | null
  paymentMethod: string
  status:
    | 'DRAFT'
    | 'CALCULATED'
    | 'UNDER_REVIEW'
    | 'APPROVED'
    | 'FILE_READY'
    | 'FILE_EXPORTED'
    | 'SUBMITTED'
    | 'SUBMITTED_TO_BANK'
    | 'PROCESSING'
    | 'SETTLED'
    | 'PAID'
    | 'PARTIALLY_SETTLED'
    | 'PARTIALLY_PAID'
    | 'FAILED'
    | 'UNKNOWN'
    | 'CANCELLED'
    | 'RECONCILED'
  totalBeneficiaries: number
  totalAmount: number
  successfulCount: number
  successfulAmount: number
  failedCount: number
  failedAmount: number
  pendingCount: number
  pendingAmount: number
  reconciliationStatus: string
  calculationSnapshotHash?: string
  bankName?: string
  bankChannel?: string
  bankBatchReference?: string
  bankSubmissionId?: string
  createdAt: string
  items?: PaymentBatchItemRecord[]
}

export interface PaymentBatchItemRecord {
  id: string
  payoutId: string
  customerId: string
  customerName: string
  farmerCode: string
  amount: number
  currency: string
  bankAccountMask: string | null
  bankIfsc: string | null
  status: string
  beneficiaryReference?: string
  bankUtr?: string
  failureReason?: string
  settledAt?: string
  grossPayable?: number
  totalDeductions?: number
  netPayable?: number
  remainingBalance?: number
}

// 14. Device Telemetry & Sync Monitoring
export interface CollectionDevice {
  id: string
  dairyId: string
  deviceId: string // e.g. "DF-KIOSK-001"
  deviceName: string
  deviceType: 'INTEGRATED_ANALYZER_KIOSK' | 'BLUETOOTH_DAIRY_POS' | 'WEIGHING_SCALE_STATION'
  ipAddress: string
  macAddress: string
  firmwareVersion: string
  faceModelCacheVersion: 'YuNet-v1.0 + SFace-INT8-v1.0'
  status: 'ONLINE' | 'OFFLINE' | 'SYNCING' | 'ERROR'
  lastConnectedAt: string
  lastSyncAt: string
  pendingOfflineSyncEvents: number
  failedSyncEvents: number
  hardwareHealth: 'HEALTHY' | 'WARNING' | 'CRITICAL'
  lastErrorMessage?: string
  locationAssigned: string
}

// 15. Staff & Operator Access
export interface StaffPermissionOverride {
  permissionKey: string
  grantType: 'GRANT' | 'REVOKE'
  reason?: string | null
  expiresAt?: string | null
  updatedAt?: string
}

export interface StaffPermissionCatalogItem {
  key: string
  label: string
  category: string
  description: string
}

export interface StaffPermissionAuditEntry {
  id: string
  target_user_id: string
  target_user_name?: string
  actor_user_id: string
  actor_user_name?: string
  permission_key: string
  grant_type: string
  reason?: string | null
  expires_at?: string | null
  created_at: string
}

export interface DairyDebitCardRecord {
  id: string
  organizationId: string
  cardUid: string
  cardType: string
  cardPurpose: 'DAIRY_MILK_DEBIT'
  status: 'ACTIVE' | 'BLOCKED' | 'REVOKED' | 'LOST'
  assignedCenterId?: string | null
  assignedCenterName?: string | null
  issuedLabel: string
  holderName?: string | null
  linkedCustomerId?: string | null
  linkedCustomerCode?: string | null
  linkedCustomerName?: string | null
  maxDailyLiters?: number | null
  issuedAt: string
  revokedAt?: string | null
  revocationReason?: string | null
}

export interface RfidAuditEntry {
  id: string
  rfid_card_id?: string | null
  card_uid: string
  action: string
  actor_id?: string | null
  actor_name?: string | null
  reason?: string | null
  created_at: string
}

export interface DairySalesRateConfig {
  id?: string
  organizationId: string
  centerId?: string | null
  milkCategory: MilkCategory
  pricingMode: 'FLAT_PER_LITER' | 'QUALITY_FORMULA'
  ratePerLiter: number
  fatFactor?: number
  snfFactor?: number
  effectiveFrom: string
  versionNumber?: number
  isActive: boolean
}

export interface DairyMilkSaleRecord {
  id: string
  saleCode: string
  cardUid: string
  issuedLabel?: string
  holderName?: string | null
  linkedCustomerId?: string | null
  linkedCustomerCode?: string | null
  linkedCustomerName?: string | null
  milkCategory: MilkCategory
  quantityLiters: number
  fatPercentage?: number | null
  snfPercentage?: number | null
  clrDensity?: number | null
  appliedRatePerLiter: number
  totalAmount: number
  businessDate: string
  shift: ShiftType
  deviceCapturedAt?: string | null
  serverReceivedAt?: string | null
  weightSource?: string | null
  fatSource?: string | null
  snfSource?: string | null
  transactionStatus: string
}

export interface SnfFormulaConfig {
  id?: string
  organizationId: string
  centerId?: string | null
  formulaName: string
  clrDivisor: number
  fatCoefficient: number
  constantOffset: number
  referenceTempC: number
  tempCorrectionPerC: number
  enableTempCorrection: boolean
  minValidClr: number
  maxValidClr: number
  versionNumber: number
  isActive: boolean
  updatedAt?: string
}

export interface ProvisionalConflictRecord {
  id: string
  center_id: string
  provisional_client_uuid: string
  resolved_customer_id?: string | null
  reconciliation_status: string
  normalized_mobile_number: string
  conflict_reason?: string | null
  submitted_payload?: any
  device_id?: string | null
  created_at: string
  reconciled_at?: string | null
}

export interface StaffMember {
  id: string
  dairyId: string
  fullName: string
  mobileNumber: string
  role: AdminStaffRole
  permissions: Permission[]
  roleDefaultPermissions?: string[]
  permissionOverrides?: StaffPermissionOverride[]
  isActive: boolean
  createdAt: string
  lastActiveAt?: string
  centerId?: string
  centerName?: string
  centerCode?: string
  counterName?: string
}

// 16. Audit Log
export interface AuditLogEntry {
  id: string
  dairyId: string
  timestamp: string
  actorId: string
  actorName: string
  actorRole: string
  action:
    | 'CUSTOMER_REGISTRATION_APPROVED'
    | 'CUSTOMER_REGISTRATION_REJECTED'
    | 'CUSTOMER_PROFILE_UPDATED'
    | 'CUSTOMER_SOFT_DELETED'
    | 'CUSTOMER_RESTORED'
    | 'FACE_ENROLLMENT_APPROVED'
    | 'FACE_ENROLLMENT_REVOKED'
    | 'FACE_RE_ENROLLMENT_REQUESTED'
    | 'RFID_CARD_ASSIGNED'
    | 'RFID_CARD_REVOKED'
    | 'RFID_CARD_MARKED_LOST'
    | 'COLLECTION_SESSION_OPENED'
    | 'COLLECTION_SESSION_CLOSED'
    | 'COLLECTION_RECORD_ADJUSTED'
    | 'RATE_CHART_CREATED'
    | 'RATE_CHART_ACTIVATED'
    | 'LEDGER_BALANCE_ADJUSTED'
    | 'BILL_GENERATED'
    | 'PAYMENT_RECORDED'
    | 'FEED_STOCK_RESTOCKED'
    | 'FEED_STOCK_ADJUSTED'
    | 'FEED_SOLD'
    | 'DEVICE_REGISTERED'
    | 'DEVICE_REVOKED'
    | 'STAFF_PERMISSIONS_UPDATED'
  targetEntity: string
  entityId: string
  details: string
  previousState?: Record<string, any>
  newState?: Record<string, any>
  reason?: string
}

// 17. Dairy Notifications
export interface DairyNotification {
  id: string
  dairyId: string
  title: string
  message: string
  category: 'REGISTRATION' | 'DEVICE' | 'SYNC' | 'INVENTORY' | 'BILLING' | 'PAYMENT'
  severity: 'INFO' | 'WARNING' | 'CRITICAL' | 'SUCCESS'
  isRead: boolean
  createdAt: string
  actionUrl?: string
}

// 18. Dashboard Summary
export interface DashboardSummary {
  dairyProfile: {
    name: string
    code: string
    subscription: string
  }
  customers: {
    totalRegistered: number
    pendingApprovals: number
    activeToday: number
    newThisMonth: number
  }
  todayCollection: {
    totalLiters: number
    cowLiters: number
    buffaloLiters: number
    transactionCount: number
    totalAmount: number
    averageFat: number
    averageSnf: number
  }
  monthlyCollection: {
    totalLiters: number
    totalAmount: number
    shiftBreakdown: {
      morningLiters: number
      eveningLiters: number
    }
  }
  finance: {
    pendingCustomerBalances: number
    currentBillingCycleStatus: 'IN_PROGRESS' | 'PENDING_APPROVAL' | 'READY_FOR_SETTLEMENT'
    totalPaymentsThisMonth: number
  }
  inventory: {
    totalProducts: number
    lowStockItemCount: number
    todayFeedSalesAmount: number
  }
  systemStatus: {
    activeSessionId?: string
    activeSessionShift?: ShiftType
    connectedDevicesCount: number
    offlineDevicesCount: number
    pendingSyncEventsCount: number
  }
}

// 15. Dairy Admin Realtime Dashboard & Station Monitoring Types
export interface DairyAdminMetrics {
  businessDate: string
  fromDate?: string | null
  toDate?: string | null
  shift?: 'MORNING' | 'EVENING' | 'ALL'
  milkCategory?: 'COW' | 'BUFFALO' | 'ALL'
  transactionStatus?: string
  organizationId: string
  centerId: string | null
  totalMilkLiters: number
  totalAmount: number
  transactionCount: number
  cowLiters: number
  buffaloLiters: number
  activeSessionsCount: number
  totalStationsCount: number
  onlineStationsCount: number
  degradedStationsCount: number
  offlineStationsCount: number
  blockedStationsCount: number
  pendingSyncCount: number
  manualReviewCount: number
  rejectedCount: number
  totalCustomers?: number
  activeCustomers?: number
  pendingApprovals?: number
  totalApprovedCustomers?: number
  deliveredCount?: number
  notDeliveredCount?: number
  cowDeliveringCustomers?: number
  buffaloDeliveringCustomers?: number
  lastCollectionTime: string | null
  lastUpdated: string
}

export interface CustomerParticipationRow {
  customerId: string
  farmerCode: string
  fullName: string
  maskedMobile: string
  village: string
  centerId: string
  centerName: string
  permittedCategories: MilkCategory[]
  delivered: boolean
  collectionCount: number
  cowLiters: number
  buffaloLiters: number
  totalLiters: number
  totalAmount: number
  shiftsDelivered: ShiftType[]
  lastCollectionAt?: string | null
}

export interface CustomerParticipationSummary {
  organizationId: string
  centerId?: string | null
  businessDate: string
  shift: 'MORNING' | 'EVENING' | 'ALL'
  totalApprovedCustomers: number
  deliveredCount: number
  notDeliveredCount: number
  collectionCount: number
  cowDeliveringCustomers: number
  buffaloDeliveringCustomers: number
  cowLiters: number
  buffaloLiters: number
  totalLiters: number
  totalAmount: number
  generatedAt: string
  customers: CustomerParticipationRow[]
}

export interface CenterLiveMetric {
  centerId: string
  centerCode: string
  centerName: string
  status: 'OPEN' | 'CLOSED' | 'INACTIVE'
  activeSession: {
    sessionId: string
    shift: ShiftType
    openedAt: string
    operatorName: string
  } | null
  totalCollections: number
  totalLiters: number
  cowLiters: number
  buffaloLiters: number
  totalAmount: number
  latestCollectionTime: string | null
  activeStationsCount: number
  degradedStationsCount: number
  offlineStationsCount: number
  blockedStationsCount: number
  pendingSyncCount: number
  manualReviewCount: number
  rejectedCount: number
}

export interface LiveCollectionFeedItem {
  id: string
  collectionReference: string
  centerId: string
  centerCode: string
  centerName: string
  sessionId: string
  milkCategory: MilkCategory
  quantityLiters: number
  fatPercentage: number
  snfPercentage: number
  ratePerLiter: number
  totalAmount: number
  financialStatus: 'COMPLETED' | 'MANUAL_REVIEW' | 'REJECTED'
  syncStatus: 'SYNCED_CLOUD' | 'LOCAL_ONLY' | 'PENDING'
  isReplayed: boolean
  collectedAt: string
  farmerCode: string
  maskedFarmerName: string
}

export interface SessionMonitoringItem {
  sessionId: string
  centerId: string
  centerCode: string
  centerName: string
  deviceId: string
  deviceName: string
  businessDate: string
  shift: ShiftType
  status: 'OPEN' | 'CLOSED'
  openedAt: string
  closedAt: string | null
  operatorId: string
  operatorName: string
  totalTransactions: number
  totalLiters: number
  cowLiters: number
  buffaloLiters: number
  totalAmount: number
  syncStatus: string
}

export type StationStatusClassification = 'ONLINE' | 'DEGRADED' | 'OFFLINE' | 'BLOCKED' | 'UNKNOWN'

export interface StationMonitoringItem {
  deviceId: string
  stationId?: string
  deviceIdentifier?: string | null
  deviceName: string
  deviceType: string
  centerId: string | null
  centerCode: string | null
  centerName: string | null
  registrationStatus: string
  isBlocked: boolean
  revokedAt: string | null
  revocationReason: string | null
  statusClassification: StationStatusClassification
  lastSeenAt: string | null
  lastHeartbeatAt: string | null
  lastSuccessfulSyncAt: string | null
  pendingQueueCount: number
  syncFailureCategory: string | null
  lastSyncError: string | null
  appVersion: string | null
  batteryLevel: number | null
  networkMode: string | null
  hardwareSerial: string | null
}

// D2 — Employee HR, Attendance, Salary & Payroll Types
export type HrEmploymentStatus = 'ACTIVE' | 'ON_LEAVE' | 'SUSPENDED' | 'TERMINATED' | 'INACTIVE'
export type HrEmploymentType = 'FULL_TIME' | 'PART_TIME' | 'CONTRACT' | 'SEASONAL' | 'DAILY_WAGE'
export type HrSalaryBasis = 'MONTHLY' | 'DAILY_WAGE' | 'HOURLY'
export type HrAttendanceStatus = 'PRESENT' | 'ABSENT' | 'HALF_DAY' | 'ON_LEAVE' | 'HOLIDAY' | 'WEEK_OFF'
export type HrShiftType = 'MORNING' | 'EVENING' | 'GENERAL' | 'NIGHT'
export type HrLeaveType = 'CASUAL' | 'SICK' | 'EARNED' | 'UNPAID' | 'MATERNITY' | 'EMERGENCY'
export type HrLeaveStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED'
export type HrPayrollRunStatus =
  | 'DRAFT'
  | 'CALCULATING'
  | 'UNDER_REVIEW'
  | 'APPROVED'
  | 'FINALIZED'
  | 'PAID'
  | 'CANCELLED'
export type HrSalaryPaymentMethod = 'BANK_TRANSFER' | 'CASH' | 'CHEQUE' | 'UPI'

export interface HrSalaryStructure {
  id: string
  organizationId: string
  employeeId: string
  calculationBasis: HrSalaryBasis
  baseSalary: number
  hra: number
  travelAllowance: number
  specialAllowance: number
  medicalAllowance: number
  grossSalary: number
  providentFundEmployee: number
  professionalTax: number
  tdsTax: number
  otherDeductions: number
  overtimeHourlyRate: number
  effectiveFrom: string
  effectiveTo?: string | null
  isActive: boolean
  createdBy: string
  createdAt: string
  updatedAt: string
}

export interface HrEmployee {
  id: string
  organizationId: string
  primaryCenterId?: string | null
  userId?: string | null
  employeeCode: string
  firstName: string
  lastName: string
  fullName: string
  mobileNumber: string
  email?: string | null
  nationalIdMask?: string | null
  addressLine1?: string | null
  addressLine2?: string | null
  city?: string | null
  state?: string | null
  postalCode?: string | null
  joiningDate: string
  terminationDate?: string | null
  employmentStatus: HrEmploymentStatus
  employmentType: HrEmploymentType
  designation: string
  department: string
  emergencyContactName?: string | null
  emergencyContactPhone?: string | null
  emergencyContactRelation?: string | null
  emergencyContactApproved: boolean
  bankName?: string | null
  bankAccountNumberMask?: string | null
  bankIfsc?: string | null
  assignedCenterIds?: string[]
  role?: AdminStaffRole
  salaryStructure?: HrSalaryStructure
  createdAt: string
  updatedAt: string
}

export interface HrAdvance {
  id: string
  organizationId: string
  employeeId: string
  employeeName?: string
  employeeCode?: string
  advanceReference: string
  amount: number
  reason: string
  disbursementDate: string
  recoveryMode: 'ONE_TIME' | 'INSTALLMENTS' | 'MANUAL'
  installmentsCount: number
  monthlyInstallment: number
  recoveredAmount: number
  remainingBalance: number
  status: 'PENDING_APPROVAL' | 'APPROVED' | 'ACTIVE' | 'CLOSED' | 'REJECTED' | 'CANCELLED'
  requestedBy: string
  approvedBy?: string | null
  approvedAt?: string | null
  createdAt: string
  updatedAt: string
}

export interface HrShift {
  id: string
  organizationId: string
  code: string
  name: string
  startTime: string
  endTime: string
  gracePeriodMinutes: number
  halfDayThresholdHours: number
  fullDayThresholdHours: number
  isActive: boolean
}

export interface HrAttendanceRecord {
  id: string
  organizationId: string
  centerId: string
  employeeId: string
  employeeName?: string
  employeeCode?: string
  attendanceDate: string
  shiftId?: string | null
  shiftType: HrShiftType
  checkInTime?: string | null
  checkOutTime?: string | null
  totalHours: number
  status: HrAttendanceStatus
  isLateArrival: boolean
  isEarlyDeparture: boolean
  overtimeHours: number
  isManualCorrection: boolean
  correctionReason?: string | null
  correctedBy?: string | null
  correctedAt?: string | null
  notes?: string | null
  createdAt: string
  updatedAt: string
}

export interface HrAttendanceAudit {
  id: string
  attendanceId: string
  action: string
  actorId: string
  oldValues?: Record<string, any> | null
  newValues?: Record<string, any> | null
  reason: string
  timestamp: string
}

export interface HrLeaveRequest {
  id: string
  organizationId: string
  employeeId: string
  employeeName?: string
  employeeCode?: string
  leaveType: HrLeaveType
  startDate: string
  endDate: string
  daysCount: number
  reason: string
  status: HrLeaveStatus
  approvedBy?: string | null
  approvedAt?: string | null
  rejectionReason?: string | null
  createdAt: string
  updatedAt: string
}

export interface HrPayrollRun {
  id: string
  organizationId: string
  centerId?: string | null
  periodStart: string
  periodEnd: string
  year: number
  month: number
  status: HrPayrollRunStatus
  totalEmployees: number
  totalGrossSalary: number
  totalAllowances: number
  totalDeductions: number
  totalAdvancesRecovered: number
  totalNetSalary: number
  initiatedBy: string
  calculatedAt?: string | null
  approvedBy?: string | null
  approvedAt?: string | null
  finalizedBy?: string | null
  finalizedAt?: string | null
  paidAt?: string | null
  notes?: string | null
  createdAt: string
  updatedAt: string
}

export interface HrPayslip {
  id: string
  payrollRunId: string
  employeeId: string
  payslipNumber: string
  totalWorkingDays: number
  presentDays: number
  absentDays: number
  paidLeaveDays: number
  unpaidLeaveDays: number
  overtimeHours: number
  baseSalary: number
  earnedBasic: number
  hra: number
  travelAllowance: number
  specialAllowance: number
  medicalAllowance: number
  overtimeAmount: number
  grossEarnings: number
  pfDeduction: number
  taxDeduction: number
  advanceRecovery: number
  otherDeductions: number
  totalDeductions: number
  netSalary: number
  paymentStatus: 'PENDING' | 'PROCESSING' | 'PAID' | 'FAILED'
  paymentMethod: HrSalaryPaymentMethod
  employeeName?: string
  employeeCode?: string
  designation?: string
  department?: string
  bankName?: string | null
  bankAccountNumberMask?: string | null
  bankIfsc?: string | null
  createdAt: string
  updatedAt: string
}

export interface HrPayrollAuditLog {
  id: string
  entityType: string
  entityId: string
  action: string
  actorId: string
  previousState?: string | null
  newState?: string | null
  metadata?: Record<string, any> | null
  timestamp: string
}

export interface HrSalaryPayment {
  id: string
  organizationId: string
  payrollRunId: string
  payslipId: string
  employeeId: string
  paymentReference: string
  amount: number
  paymentMethod: HrSalaryPaymentMethod
  transactionId?: string | null
  bankName?: string | null
  bankAccountMask?: string | null
  bankIfsc?: string | null
  status: string
  disbursedAt: string
  disbursedBy: string
  notes?: string | null
  employeeName?: string
  employeeCode?: string
  payslipNumber?: string
}

