// DFarm Collection App — Strict Domain Types
// Greenfield browser-based milk collection and hardware telemetry architecture

import type {
  AmcCollectionExpiryPolicy,
  AmcDairyAdminExpiryPolicy,
  AmcLifecycleStatus,
  DairyEntitlementStatusDTO,
  DairyMilkSaleDTO,
  DairySalesRateConfigDTO,
  MeasurementProvenanceDTO,
  SnfFormulaConfigDTO,
} from '@dfarm/shared-types'

export type MilkCategory = 'COW' | 'BUFFALO'
export type ShiftType = 'MORNING' | 'EVENING'

export type {
  AmcCollectionExpiryPolicy,
  AmcDairyAdminExpiryPolicy,
  AmcLifecycleStatus,
  DairyEntitlementStatusDTO,
  DairyMilkSaleDTO,
  DairySalesRateConfigDTO,
  MeasurementProvenanceDTO,
  SnfFormulaConfigDTO,
}

// 1. Operator & Dairy Session
export interface OperatorSession {
  id: string
  mobileNumber: string
  fullName: string
  dairyId: string
  dairyName: string
  dairyCode: string
  centerId?: string
  centerName?: string
  centerCode?: string
  timezone?: string
  role: 'PRIMARY_DAIRY_ADMIN' | 'DAIRY_ADMIN' | 'COLLECTION_OPERATOR' | 'SHIFT_SUPERVISOR' | 'SUPERVISOR' | 'CENTER_MANAGER' | 'SUPER_ADMIN'
  permissions?: string[]
  amcEntitlement?: DairyEntitlementStatusDTO | null
  sessionToken: string
  refreshToken?: string
  deviceId?: string
  activeSessionId?: string
}

export interface ActiveCollectionSession {
  id: string
  sessionCode: string
  dairyId: string
  centerId?: string
  date: string
  businessDate?: string
  timezone?: string
  shift: ShiftType
  status: 'OPEN' | 'CLOSED'
  openedAt: string
  closedAt?: string
  openingOperatorName: string
  closingOperatorName?: string
  deviceId: string
  deviceName: string
  totals: {
    totalLiters: number
    cowLiters: number
    buffaloLiters: number
    transactionCount: number
    totalAmount: number
    averageFat: number
    averageSnf: number
  }
}

// 2. Customer Identity
export interface CustomerIdentity {
  id: string
  customerCode: string // e.g. "C-101"
  farmerCode?: string
  fullName: string
  mobileNumber: string
  village: string
  preferredCategory: MilkCategory
  permittedCategories?: MilkCategory[]
  dairyId?: string
  centerId?: string
  status: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE' | 'PENDING_SERVER_RECONCILIATION'
  registrationStatus?: 'APPROVED' | 'PENDING_APPROVAL' | 'REJECTED' | 'PENDING_SERVER_RECONCILIATION'
  isProvisional?: boolean
  provisionalClientUuid?: string
  updatedAt?: string
  balanceDue: number
  biometric?: {
    templateVersion: string
    qualityScore: number
    modelVersion: string
    consentVerified: boolean
  }
  rfidCardUid?: string
  lastDelivery?: {
    date: string
    shift: ShiftType
    liters: number
  }
}

// 2b. Offline Provisional Customer Registration & Directory Sync Metadata
export interface ProvisionalCustomerLocalRecord {
  provisionalClientUuid: string
  idempotencyKey: string
  dairyId: string
  centerId: string
  fullName: string
  mobileNumber: string
  normalizedMobile: string
  village: string
  permittedCategories: MilkCategory[]
  preferredCategory: MilkCategory
  rfidCardUid?: string | null
  faceEmbedding?: number[] | null
  faceConsentAccepted: boolean
  faceConsentCapturedAt?: string | null
  faceModelVersion?: string | null
  reconciliationStatus:
    | 'PENDING_SERVER_RECONCILIATION'
    | 'PENDING_APPROVAL'
    | 'RECONCILED_EXISTING'
    | 'CREATED_NEW'
    | 'APPROVED'
    | 'REJECTED'
    | 'CONFLICT_REVIEW_REQUIRED'
  approvalStatus?: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | null
  faceQualityScore?: number | null
  bankAccountHolderName?: string | null
  bankName?: string | null
  bankIfscCode?: string | null
  bankAccountNumberEncrypted?: string | null
  bankAccountMask?: string | null
  bankConsentAccepted?: boolean
  reconciliationAttempts?: number
  lastAttemptAt?: string | null
  lastError?: string | null
  resolvedCustomerId?: string | null
  resolvedFarmerCode?: string | null
  conflictReason?: string | null
  deviceId: string
  createdAt: string
  updatedAt: string
}

export interface DirectorySyncMetadata {
  key: string // `dir_${dairyId}_${centerId || 'ORG'}`
  dairyId: string
  centerId?: string | null
  lastFullSyncAt: string | null
  lastDeltaSyncAt: string | null
  lastVerifiedAt: string | null
  serverVersion: string | null
  totalServerCount: number
  cachedCount: number
  isCompleteSnapshot: boolean
  incompleteReason?: string | null
  updatedAt: string
}

// 2c. Dairy Milk Debit Card & Offline Sale Queue
export interface DairyDebitCardSession {
  cardId: string
  cardUid: string
  dairyId: string
  centerId?: string | null
  issuedLabel: string
  holderName?: string | null
  linkedCustomerId?: string | null
  linkedCustomerCode?: string | null
  linkedCustomerName?: string | null
  maxDailyLiters?: number | null
  status: 'ACTIVE' | 'BLOCKED' | 'REVOKED' | 'LOST'
  cardPurpose: 'DAIRY_MILK_DEBIT'
}

export interface DairyMilkSaleQueueItem {
  idempotencyKey: string
  clientSaleUuid: string
  dairyId: string
  centerId: string
  sessionId?: string | null
  cardUid: string
  cardId?: string | null
  issuedLabel: string
  holderName?: string | null
  linkedCustomerId?: string | null
  milkCategory: MilkCategory
  quantityLiters: number
  fatPercentage?: number | null
  snfPercentage?: number | null
  clrDensity?: number | null
  appliedRatePerLiter: number
  totalAmount: number
  businessDate: string
  shift: ShiftType
  deviceCapturedAt: string
  deviceId: string
  operatorName: string
  provenance: MeasurementProvenanceDTO
  status: 'PENDING' | 'SYNCED' | 'REJECTED' | 'RETRYABLE'
  serverSaleId?: string | null
  saleCode?: string | null
  errorReason?: string | null
  retryCount: number
  createdAt: string
  syncedAt?: string | null
}

// 3. Face Recognition State Machine (OpenCV YuNet + SFace ONNX)
export type FaceRecognitionStatus =
  | 'IDLE'
  | 'REQUESTING_PERMISSION'
  | 'CONNECTING'
  | 'WAITING_FOR_VIDEO_METADATA'
  | 'STARTING_PLAYBACK'
  | 'INITIALIZATION_FAILED'
  | 'CAMERA_PERMISSION_REQUIRED'
  | 'CAMERA_UNAVAILABLE'
  | 'CAMERA_ALREADY_IN_USE'
  | 'CAMERA_STARTING'
  | 'CAMERA_READY'
  | 'MODELS_LOADING'
  | 'MODELS_READY'
  | 'WAITING_FOR_FACE'
  | 'NO_FACE_DETECTED'
  | 'FACE_DETECTED'
  | 'EMBEDDING_GENERATED'
  | 'MATCHING_CUSTOMER'
  | 'CUSTOMER_MATCHED'
  | 'UNKNOWN_PERSON'
  | 'MODEL_INITIALIZATION_FAILED'
  | 'CAMERA_ERROR'

export interface FaceDetectionBoundingBox {
  x: number
  y: number
  width: number
  height: number
  confidence: number
  landmarks?: [number, number][] // 5 facial landmarks
}

export interface FaceRecognitionState {
  status: FaceRecognitionStatus
  boundingBox: FaceDetectionBoundingBox | null
  confidenceScore: number
  matchedCustomer: CustomerIdentity | null
  unknownPersonAlert: boolean
  modelLoaded: boolean
  latencyMs: number
}

// 4. RFID Card Reader State
export type RfidReaderStatus = 'IDLE' | 'READING' | 'MATCHED' | 'UNASSIGNED_CARD' | 'DISCONNECTED'

export interface RfidScanState {
  status: RfidReaderStatus
  cardUid: string | null
  matchedCustomer: CustomerIdentity | null
}

// 5. Milk Measurements & Hardware Readings
export interface MilkMeasurements {
  milkCategory: MilkCategory
  fat: number
  snf: number
  clrDensity: number | null
  temperatureCelsius: number | null
  weightLiters: number
  measurementUnit?: 'KG' | 'LITERS' | null
  expectedUnit?: 'KG' | 'LITERS' | null
  analyzerConnected: boolean
  scaleConnected: boolean
  scaleStable: boolean
  opticalLactometerOk: boolean
  readingsValid: boolean
  validationErrors: string[]
}

export type TransactionSyncStatus =
  | 'SYNCED_CLOUD'
  | 'PENDING_OFFLINE'
  | 'WAITING_CUSTOMER_RECONCILIATION'
  | 'WAITING_CUSTOMER_APPROVAL'
  | 'SYNCING'
  | 'RETRYABLE'
  | 'REJECTED'
  | 'AUTH_REQUIRED'
  | 'DEVICE_AUTH_REQUIRED'
  | 'DEVICE_BLOCKED'
  | 'MANUAL_REVIEW'
  | 'SYNC_FAILED'
  | 'PENDING_SYNC'

// 6. Collection Transaction
export interface CollectionTransaction {
  id: string
  clientIntakeUuid?: string // Permanent client-generated RFC 4122 v4 UUID
  serverTransactionId?: string // Server-generated canonical transaction ID
  transactionCode: string // e.g. "TXN-A1B2C3D4" or "COL-20261115-001"
  receiptNumber?: string
  sessionId: string
  dairyId: string
  centerId?: string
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
  clrDensity: number | null
  appliedRatePerLiter: number
  rateChartVersion: number
  rateChartVersionId?: string | null
  axesMode?: 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE' | null
  measurementConfigId?: string | null
  measurementConfigVersion?: number | null
  pricingRule?: string | null
  appliedRateSnapshot?: Record<string, unknown> | null
  totalAmount: number
  identificationMethod: 'FACE_YUNET_SFACE' | 'RFID_TAG' | 'MANUAL_SEARCH'
  syncStatus: TransactionSyncStatus
  deviceCapturedAt?: string
  serverReceivedAt?: string
  syncedAt?: string
  temperatureC?: number | null
  provenance?: MeasurementProvenanceDTO
  syncErrorCode?: string | null
  syncErrorMessage?: string | null
  offlineAuthorizationToken?: string
  deviceId: string
  operatorName: string
  idempotencyKey?: string
  offlineCreated?: boolean
  isProvisionalCustomer?: boolean
}

// 7. Hardware Devices Telemetry
export type HardwareDeviceCategory =
  | 'CAMERA'
  | 'FACE_MODEL'
  | 'RFID_READER'
  | 'MILK_ANALYZER'
  | 'DIGITAL_SCALE'
  | 'CLOUD_NETWORK'

export interface HardwareDevice {
  id: string
  name: string
  category: HardwareDeviceCategory
  connectionType: 'BROWSER_MEDIA' | 'WASM_ONNX' | 'WEB_SERIAL' | 'WEB_BLUETOOTH' | 'WEB_HID' | 'NETWORK_HTTPS'
  status: 'CONNECTED' | 'DISCONNECTED' | 'MEASURING' | 'ERROR'
  portOrEndpoint: string
  baudRate?: number
  lastReading?: string
  lastPing: string
  errorMessage: string | null
}

// 8. Offline Queue Item & Queue State Machine
export type SyncQueueStatus =
  | 'PENDING'
  | 'WAITING_CUSTOMER_RECONCILIATION'
  | 'WAITING_CUSTOMER_APPROVAL'
  | 'SYNCING'
  | 'SYNCED'
  | 'RETRYABLE'
  | 'REJECTED'
  | 'AUTH_REQUIRED'
  | 'DEVICE_AUTH_REQUIRED'
  | 'DEVICE_BLOCKED'
  | 'MANUAL_REVIEW'
  | 'QUEUED' // backwards-compatibility alias for PENDING
  | 'FAILED' // backwards-compatibility alias for RETRYABLE
  | 'RESOLVED' // backwards-compatibility alias for SYNCED

export interface OfflineQueueItem {
  eventId: string
  transactionId: string
  clientIntakeUuid: string
  customerCode: string
  customerName: string
  timestamp: string
  retryCount: number
  status: SyncQueueStatus
  syncQueueStatus?: SyncQueueStatus
  errorReason: string | null
  lastError?: string | null
  errorCode?: string | null
  lastAttemptedAt?: string | null
  lastAttemptAt?: string | null
  nextRetryAt?: string | null
  nextAttemptAt?: string | null
  rejectionTimestamp?: string | null
  transaction: CollectionTransaction
  offlineAuthorizationToken?: string
}

export interface QueueSummary {
  total: number
  pending: number
  waitingCustomerReconciliation?: number
  waitingCustomerApproval?: number
  syncing: number
  synced: number
  retryable: number
  rejected: number
  manualReview: number
  authRequired?: number
  deviceAuthRequired?: number
  deviceBlocked?: number
}

export type NetworkStatus =
  | 'ONLINE'
  | 'BROWSER_OFFLINE'
  | 'BACKEND_UNREACHABLE'
  | 'AUTH_EXPIRED'
  | 'DEVICE_BLOCKED'

export interface SyncEngineStatus {
  isSyncing: boolean
  state: 'IDLE' | 'SYNCING' | 'BACKOFF' | 'PAUSED' | 'AUTH_REQUIRED' | 'DEVICE_AUTH_REQUIRED' | 'DEVICE_BLOCKED'
  pendingCount: number
  waitingCustomerReconciliationCount?: number
  waitingCustomerApprovalCount?: number
  syncingCount: number
  syncedCount: number
  retryableCount: number
  rejectedCount: number
  manualReviewCount: number
  deviceAuthRequiredCount?: number
  deviceBlockedCount?: number
  lastSyncTime: string | null
  lastAttemptAt?: string | null
  lastSyncError: string | null
  lastSyncErrorCode: string | null
  nextRetryScheduledAt: string | null
  currentBatchSize: number
  lastSyncedAt?: string | null
  recordsSyncedLastRun?: number
  lastErrorMessage?: string | null
  currentBackoffSeconds?: number
}

// 9. Rate Matrix & Cache
export interface RateMatrixConfig {
  version: number
  milkCategory: MilkCategory
  baseRatePerLiter: number
  effectiveDate: string
}

export interface RateChartCacheItem {
  id: string // e.g. `rc_${dairyId}_${explicitScope}_${centerIdOrOrg}_${chartId}_${versionNumber}_${versionId}`
  dairyId: string
  centerId?: string | null
  chartId?: string
  versionId?: string
  versionNumber?: number
  name?: string
  centerScope: 'ORGANIZATION_WIDE' | 'CENTER_SPECIFIC'
  isOrganizationWide?: boolean
  isActive?: boolean
  status?: string
  lifecycleStatus?: string
  isApproved?: boolean
  milkCategory: MilkCategory
  pricingType?: 'GRID' | 'TWO_AXIS_FORMULA' | 'TOTAL_SOLIDS_FORMULA' | 'FORMULA'
  axesMode?: 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE'
  version: number
  effectiveFrom: string
  effectiveTo?: string
  baseFat: number
  baseSnf: number
  baseDegree?: number
  baseRate: number
  calculationFormula?: string
  ratePerFatUnit?: number
  ratePerSnfUnit?: number
  fatFactor?: number
  snfFactor?: number
  degreeFactor?: number
  minFat?: number
  maxFat?: number
  minSnf?: number
  maxSnf?: number
  minDegree?: number
  maxDegree?: number
  gridMatrix?: Record<string, Record<string, number>>
  cells?: Array<{ fat: number; snf?: number | null; degree?: number | null; ratePerLiter: number }>
  globalPolicySnapshot?: import('@dfarm/shared-types').AuthoritativeGlobalPolicyInput | null
  etag?: string
  updatedAt: string
}

export interface RateCalculationResult {
  ratePerLiter: number
  totalAmount?: number
  version: number
  isValid: boolean
  error?: string
  rateChartId?: string
  axesMode?: string
  calculationRule?: string
  snapshot?: Record<string, unknown> | null
}

// 9b. Storage Quota & Persistence Status
export interface StorageQuotaStatus {
  isPersisted: boolean
  usageBytes: number
  quotaBytes: number
  percentageUsed: number
  isWarning: boolean
  isCritical: boolean
}

export interface SyncMetadataItem {
  key: string
  value: any
  updatedAt: string
}

// 10. Single Active Collection State Machine
export type CollectionWorkflowState =
  | 'IDLE'
  | 'SCANNING'
  | 'CUSTOMER_MATCHED'
  | 'ANNOUNCING'
  | 'WAITING_FOR_FAT'
  | 'FAT_CAPTURED'
  | 'WAITING_FOR_SNF'
  | 'SNF_CAPTURED'
  | 'WAITING_FOR_WEIGHT'
  | 'WEIGHT_CAPTURED'
  | 'VALIDATING'
  | 'SAVING'
  | 'COMMITTED'
  | 'WAITING_FOR_FACE_CLEAR'

export interface CollectionAttemptSession {
  attemptId: string
  customer: CustomerIdentity
  identificationMethod: 'FACE_YUNET_SFACE' | 'RFID_TAG' | 'MANUAL_SEARCH'
  state: CollectionWorkflowState
  matchedAt: string
  announced: boolean
  fat: number | null
  fatCapturedAt: string | null
  snf: number | null
  snfCapturedAt: string | null
  clrDensity: number | null
  weightLiters: number | null
  weightCapturedAt: string | null
  scaleStable: boolean
  appliedRatePerLiter: number | null
  totalAmount: number | null
  rateChartVersion: number | null
  errorReason: string | null
  transaction: CollectionTransaction | null
}

// 11. Authoritative Server Time & Shift Window Context
export interface ServerTimeContext {
  serverTime: string
  timezone: string
  businessDate: string
  shift: ShiftType | null
  isCollectionOpen: boolean
  morningShiftStartHour?: number
  morningShiftEndHour?: number
  eveningShiftStartHour?: number
  eveningShiftEndHour?: number
  nextShift?: ShiftType
  nextShiftStartHour?: number
  nextWindowLabel?: string
  nextWindowStartIso?: string
  formattedTime12h?: string
}

// 12. Customer Ledger & Feed Operations
export interface CustomerLedgerSummary {
  customerId: string
  customerCode?: string
  customerName?: string
  currentBalance: number
  totalMilkEarnings: number
  totalDeductions: number
  totalAdvances: number
  totalPayouts: number
  totalFeedDebits: number
  totalDairyMilkDebits: number
  lastTransactionAt?: string | null
}

export interface CustomerLedgerEntry {
  id: string
  transactionDate: string
  type: 'CREDIT' | 'DEBIT'
  entryType?: 'CREDIT' | 'DEBIT'
  direction?: 'CREDIT' | 'DEBIT'
  transactionType: string
  amount: number
  debitAmount?: number
  creditAmount?: number
  runningBalance: number
  description: string
  referenceId?: string | null
  source?: string | null
}

export interface FeedProductOption {
  id: string
  dairyId: string
  code: string
  sku?: string
  name: string
  description?: string
  unit: string
  baseUnit?: string
  pricePerUnit: number
  sellingPrice: number
  sellingRate?: number
  status: string
  currentStock: number
  availableStock: number
  minimumStockLevel: number
  categoryName?: string
}

export interface FeedSaleReceipt {
  id: string
  saleId: string
  saleNumber: string
  dairyId: string
  centerId?: string
  customerId: string
  customerName: string
  customerCode: string
  productId: string
  productName: string
  unit: string
  quantity: number
  unitPrice: number
  totalAmount: number
  paymentMode: 'LEDGER_DEBIT' | 'CASH' | 'ONLINE'
  paymentReference?: string | null
  notes?: string
  purchaseDate: string
  balanceAfter?: number | null
  remainingStock?: number | null
  ledgerReference?: string | null
  isIdempotentReplay?: boolean
}

