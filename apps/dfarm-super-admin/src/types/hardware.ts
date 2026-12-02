export type HardwareDeviceCategory =
  | 'ANALYZER'
  | 'WEIGHING_SCALE'
  | 'RFID_READER'
  | 'COLLECTION_KIOSK'
  | 'CAMERA'
  | 'PRINTER'

export type HardwareDeviceStatus =
  | 'AVAILABLE'
  | 'ASSIGNED'
  | 'MAINTENANCE'
  | 'FAULTY'
  | 'RETIRED'

export interface HardwareDevice {
  id: string
  serialNumber: string
  deviceCategory: HardwareDeviceCategory
  manufacturer: string
  model: string
  status: HardwareDeviceStatus
  assignedDairyId?: string | null
  assignedDairyName?: string | null
  assignedAt?: string | null
  warrantyUntil?: string | null
  notes?: string | null
  createdAt: string
  updatedAt: string
}

export type AmcExpiryPolicy = 'ALLOW_WITH_WARNING' | 'READ_ONLY' | 'BLOCK'

export interface AmcPlan {
  id: string
  name: string
  durationMonths: number
  priceInr: number
  description?: string | null
  gracePeriodDays?: number
  renewalWarningDays?: number
  collectionExpiryPolicy?: AmcExpiryPolicy
  dairyAdminExpiryPolicy?: AmcExpiryPolicy
  isActive: boolean
  createdAt: string
}

export type AmcSubscriptionStatus =
  | 'PENDING_PAYMENT'
  | 'ACTIVE'
  | 'RENEWAL_DUE'
  | 'GRACE_PERIOD'
  | 'EXPIRED'
  | 'SUSPENDED'
  | 'REACTIVATED'
  | 'CANCELLED'

export interface AmcSubscription {
  id: string
  dairyId: string
  dairyName?: string | null
  dairyCode?: string | null
  planId: string
  planName?: string | null
  startDate: string
  expiryDate: string
  graceUntilDate?: string | null
  gracePeriodDays?: number
  renewalWarningDays?: number
  collectionExpiryPolicy?: AmcExpiryPolicy
  dairyAdminExpiryPolicy?: AmcExpiryPolicy
  status: AmcSubscriptionStatus
  amcLifecycleStatus?: AmcSubscriptionStatus
  paymentStatus: 'UNPAID' | 'PAID' | 'REFUNDED'
  razorpayPaymentId?: string | null
  amount?: number | null
  amountPaid?: number | null
  suspensionReason?: string | null
  activatedAt?: string | null
  createdAt: string
}

export interface AmcAuditLogEntry {
  id: string
  dairy_id?: string | null
  subscription_id?: string | null
  plan_id?: string | null
  action: string
  actor_id?: string | null
  reason?: string | null
  details?: any
  created_at: string
}
