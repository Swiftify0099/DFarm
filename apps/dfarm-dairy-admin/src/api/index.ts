// DFarm Dairy Admin Web — API Bridge
// Provides typed asynchronous API services backed strictly by backend contracts.

import {
  getStoredAuth,
  setStoredAuth,
  clearStoredAuth,
  ensureAuthHydrated,
  getOrCreateWebDeviceInstallation,
  notifyAuthExpired,
  purgeLegacyDairyAdminIndexedDb,
  createHeaders,
  apiRequest,
  authorizedFetch,
  getApiBaseUrl,
  ApiError,
  downloadAuthenticatedBlob,
} from './client'
import { normalizeDairyBill } from '@/utils/billing'
import type {
  Customer,
  CustomerRegistrationRequest,
  DairyAdminUser,
  FaceEnrollmentRecord,
  RfidCardRecord,
  CollectionSession,
  MilkCollectionTransaction,
  MilkQualityReading,
  MilkRateChart,
  CustomerLedgerEntry,
  HrEmployee,
  HrSalaryStructure,
  HrAdvance,
  HrShift,
  HrAttendanceRecord,
  HrAttendanceAudit,
  HrLeaveRequest,
  HrPayrollRun,
  HrPayslip,
  HrPayrollAuditLog,
  HrSalaryPayment,
  DairyBill,
  FeedCategory,
  FeedProduct,
  FeedStockMovement,
  CustomerFeedSale,
  PaymentRecord,
  PaymentOverviewMetrics,
  SettlementCalculationPreview,
  PaymentBatchRecord,
  CollectionDevice,
  StaffMember,
  AuditLogEntry,
  DairyNotification,
  DairyAdminMetrics,
  CenterLiveMetric,
  LiveCollectionFeedItem,
  SessionMonitoringItem,
  StationMonitoringItem,
  DairyAmcEntitlement,
  DairyDebitCardRecord,
  DairyMilkSaleRecord,
  DairySalesRateConfig,
  SnfFormulaConfig,
  StaffPermissionCatalogItem,
  StaffPermissionOverride,
  StaffPermissionAuditEntry,
  ProvisionalConflictRecord,
  RfidAuditEntry,
} from '@/types'

const formatIstDate = (d: Date | string = new Date(), timeZone = 'Asia/Kolkata'): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(typeof d === 'string' ? new Date(d) : d)

const normalizeRfidUid = (raw: string): string =>
  String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')

const toNullableNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null
  const num = Number(value)
  return Number.isFinite(num) ? num : null
}

const buildFeedIdempotencyKey = (prefix: string): string => {
  const uniquePart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  return `${prefix}-${uniquePart}`.slice(0, 128)
}

const isNetworkError = (err: unknown): boolean => {
  if (err instanceof ApiError) return false
  if (err instanceof TypeError) return true
  const msg = String((err as any)?.message || '').toLowerCase()
  return msg.includes('failed to fetch') || msg.includes('network') || msg.includes('load failed')
}

const normalizeFeedProduct = (raw: any, fallbackDairyId: string): FeedProduct => {
  const sellingRate = Number(raw?.sellingRate ?? raw?.sellingPrice ?? raw?.pricePerUnit ?? 0)
  const purchaseRate = Number(raw?.purchaseRate ?? raw?.defaultPurchasePrice ?? 0)
  const weightedAvgCost = Number(raw?.weightedAvgCost ?? purchaseRate ?? 0)
  const costBasisKnown = raw?.costBasisKnown !== false && (purchaseRate > 0 || weightedAvgCost > 0)
  const availableStock = Number(raw?.availableStock ?? raw?.currentStock ?? 0)
  const minStockAlertLevel = Number(raw?.minStockAlertLevel ?? raw?.minimumStockLevel ?? raw?.minimumStockAlert ?? 0)
  return {
    id: String(raw?.id || raw?.productId || ''),
    dairyId: String(raw?.dairyId || raw?.organizationId || fallbackDairyId || ''),
    categoryId: raw?.categoryId ?? null,
    categoryName: raw?.categoryName || raw?.category || 'General Cattle Feed',
    sku: String(raw?.sku || raw?.code || ''),
    name: String(raw?.name || raw?.productName || 'Feed Product'),
    category: String(raw?.category || raw?.categoryName || 'General Cattle Feed'),
    unit: String(raw?.unit || raw?.baseUnit || 'BAG'),
    packSize: Number(raw?.packSize || 1),
    packUnit: String(raw?.packUnit || raw?.unit || raw?.baseUnit || 'BAG'),
    purchaseRate: Number.isFinite(purchaseRate) ? purchaseRate : 0,
    weightedAvgCost: Number.isFinite(weightedAvgCost) ? weightedAvgCost : 0,
    costBasisKnown,
    taxRatePercent: Number(raw?.taxRatePercent || 0),
    hsnCode: raw?.hsnCode || null,
    stockValueAtCost:
      raw?.stockValueAtCost !== undefined
        ? raw.stockValueAtCost
        : costBasisKnown
          ? Number((availableStock * (weightedAvgCost || purchaseRate)).toFixed(2))
          : null,
    stockRetailValue: Number(raw?.stockRetailValue ?? (availableStock * sellingRate).toFixed(2)),
    sellingRate: Number.isFinite(sellingRate) ? sellingRate : 0,
    availableStock: Number.isFinite(availableStock) ? availableStock : 0,
    minStockAlertLevel: Number.isFinite(minStockAlertLevel) ? minStockAlertLevel : 0,
    status: (raw?.status === 'INACTIVE' || raw?.status === 'DISCONTINUED' ? raw.status : 'ACTIVE'),
    description: String(raw?.description || ''),
    updatedAt: String(raw?.updatedAt || new Date().toISOString()),
  }
}

const normalizeFeedMovement = (raw: any, fallbackDairyId: string): FeedStockMovement => {
  const qty = Number(raw?.quantity ?? 0)
  const resultingStock = Number(raw?.resultingStock ?? raw?.balanceAfter ?? 0)
  const previousStock =
    raw?.previousStock !== undefined && raw?.previousStock !== null
      ? Number(raw.previousStock)
      : Math.max(0, resultingStock - qty)
  return {
    id: String(raw?.id || ''),
    dairyId: String(raw?.dairyId || raw?.organizationId || fallbackDairyId || ''),
    productId: String(raw?.productId || ''),
    centerId: raw?.centerId || null,
    centerName: raw?.centerName || undefined,
    productName: String(raw?.productName || 'Feed Product'),
    movementType: String(raw?.movementType || 'PURCHASE_RECEIPT'),
    direction: raw?.direction || (qty < 0 ? 'OUT' : 'IN'),
    quantity: Number.isFinite(qty) ? qty : 0,
    previousStock: Number.isFinite(previousStock) ? previousStock : 0,
    resultingStock: Number.isFinite(resultingStock) ? resultingStock : 0,
    unitCost: raw?.unitCost !== undefined ? Number(raw.unitCost) : undefined,
    costBasisKnown: raw?.costBasisKnown !== false,
    totalCost: raw?.totalCost !== undefined ? Number(raw.totalCost) : undefined,
    referenceId: String(raw?.referenceId || raw?.referenceNumber || raw?.id || ''),
    reason: String(raw?.reason || raw?.notes || raw?.movementType || ''),
    performedBy: String(raw?.performedBy || raw?.actorName || 'Dairy Staff'),
    timestamp: String(raw?.timestamp || raw?.createdAt || new Date().toISOString()),
  }
}

const normalizeFeedSale = (raw: any, fallbackDairyId: string): CustomerFeedSale => {
  const isoDate = String(raw?.date || raw?.purchaseDate || raw?.createdAt || new Date().toISOString())
  const purchaseDate = isoDate.includes('T') ? isoDate.split('T')[0] : isoDate
  return {
    id: String(raw?.id || ''),
    dairyId: String(raw?.dairyId || raw?.organizationId || fallbackDairyId || ''),
    centerId: raw?.centerId || null,
    centerName: raw?.centerName || undefined,
    saleId: String(raw?.saleId || raw?.saleNumber || raw?.invoiceNumber || raw?.id || ''),
    customerId: String(raw?.customerId || ''),
    customerCode: String(raw?.customerCode || raw?.farmerCode || ''),
    customerName: String(raw?.customerName || 'Farmer'),
    productId: String(raw?.productId || ''),
    productName: String(raw?.productName || 'Feed Product'),
    quantity: Number(raw?.quantity || 0),
    returnedQuantity: Number(raw?.returnedQuantity || 0),
    returnableQuantity:
      raw?.returnableQuantity !== undefined ? Number(raw.returnableQuantity) : Number(raw?.quantity || 0),
    unit: String(raw?.unit || 'BAG'),
    unitPrice: Number(raw?.unitPrice ?? raw?.totalAmount ?? 0),
    unitCostWac: raw?.unitCostWac !== undefined ? Number(raw.unitCostWac) : undefined,
    totalAmount: Number(raw?.totalAmount ?? raw?.amount ?? 0),
    totalCogs: raw?.totalCogs !== undefined ? Number(raw.totalCogs) : 0,
    grossProfit: raw?.grossProfit !== undefined ? Number(raw.grossProfit) : 0,
    costBasisComplete: raw?.costBasisComplete !== false,
    purchaseDate,
    paymentMode: (raw?.paymentMode === 'CREDIT' ? 'LEDGER_DEBIT' : raw?.paymentMode || 'LEDGER_DEBIT') as CustomerFeedSale['paymentMode'],
    paymentReference: raw?.paymentReference || null,
    status: raw?.status || 'COMPLETED',
    remainingStock: typeof raw?.remainingStock === 'number' ? raw.remainingStock : undefined,
    balanceAfter: typeof raw?.balanceAfter === 'number' ? raw.balanceAfter : raw?.balanceAfter ?? null,
    ledgerReferenceId: raw?.ledgerReferenceId || raw?.ledgerReference || undefined,
    recordedBy: String(raw?.recordedBy || 'Dairy Admin'),
    notes: raw?.notes ? String(raw.notes) : '',
  }
}

const DEFAULT_APPROVED_FARMER_PERMISSIONS = [
  'collections:read',
  'ledger:read',
  'billing:read',
  'advances:read',
  'advances:request',
  'bonus:read',
  'helpdesk:read',
  'helpdesk:create',
]

export interface UnifiedContextOption {
  contextId: string
  contextType: 'FARMER' | 'STAFF' | 'BUYER'
  actorType: 'CUSTOMER' | 'STAFF'
  role: string
  displayName: string
  organizationId: string | null
  dairyName: string | null
  dairyCode: string | null
  dairyAddress?: string | null
  centerId: string | null
  centerName: string | null
  centerCode?: string | null
  centerIds?: string[]
  tenantCustomerId?: string
  globalCustomerId?: string
  farmerCode?: string | null
  staffUserId?: string
  membershipStatus?: string
  isSelectable: boolean
  permissions?: string[]
}

export type UnifiedLoginStepResult =
  | {
      kind: 'AUTHENTICATED'
      user: DairyAdminUser
      routingDecision?: string
    }
  | {
      kind: 'SELECT_CONTEXT'
      routingDecision: string
      proofToken: string
      contexts: UnifiedContextOption[]
      memberships: any[]
      message?: string
    }

function mapUnifiedSessionToUser(data: any, fallbackMobile: string): DairyAdminUser {
  const actorType: 'STAFF' | 'CUSTOMER' =
    data?.actorType === 'CUSTOMER' || data?.user?.actorType === 'CUSTOMER' || data?.user?.role === 'FARMER_CUSTOMER'
      ? 'CUSTOMER'
      : 'STAFF'
  const role = (data?.role || data?.user?.role || (actorType === 'CUSTOMER' ? 'FARMER_CUSTOMER' : 'COLLECTION_OPERATOR')) as DairyAdminUser['role']
  if (role === ('SUPER_ADMIN' as any) || role === ('PLATFORM_OPERATOR' as any)) {
    throw new ApiError(
      'Super Admin and Platform Operator accounts must sign in using the dedicated DFarm Super Admin Portal.',
      'PORTAL_ROLE_FORBIDDEN',
      403
    )
  }
  const selectedCtx = data?.selectedContext
  if (role === ('MILK_BUYER' as any) || selectedCtx?.contextType === 'BUYER') {
    throw new ApiError(
      'Milk Buyer accounts must sign in using the DFarm Customer Mobile App.',
      'PORTAL_ROLE_FORBIDDEN',
      403
    )
  }
  const u = data?.user || {}
  const dairyId = u.dairyId || u.selectedDairyId || selectedCtx?.organizationId || ''
  if (!dairyId && actorType === 'STAFF') {
    throw new Error('This staff account has no active authorized Dairy cooperative assignment.')
  }

  if (actorType === 'CUSTOMER') {
    const memberships = Array.isArray(data?.memberships) ? data.memberships : []
    const activeMem = memberships.find((m: any) => m.organizationId === dairyId) || memberships[0]
    const rawStatus = String(
      data?.customer?.registrationStatus ||
        u.status ||
        selectedCtx?.membershipStatus ||
        activeMem?.membershipStatus ||
        'PENDING_APPROVAL'
    ).toUpperCase()
    const isApproved = rawStatus === 'APPROVED' || rawStatus === 'ACTIVE'
    const normalizedStatus = isApproved ? 'APPROVED' : (rawStatus as DairyAdminUser['status'])
    const serverPerms = Array.isArray(data?.permissions)
      ? data.permissions
      : Array.isArray(u.permissions)
        ? u.permissions
        : Array.isArray(selectedCtx?.permissions)
          ? selectedCtx.permissions
          : null

    return {
      id: data?.customer?.id || u.id || selectedCtx?.tenantCustomerId || '',
      mobileNumber: u.mobileNumber || data?.customer?.mobileNumber || fallbackMobile,
      fullName: data?.customer?.fullName || u.fullName || u.customerProfile?.name || selectedCtx?.displayName || 'Farmer Member',
      customerCode: data?.customer?.farmerCode || u.farmerCode || activeMem?.farmerCode || selectedCtx?.farmerCode || '',
      globalCustomerId: data?.globalCustomerId || u.globalCustomerId || null,
      personId: data?.personId || u.personId || null,
      dairyId,
      dairyName: data?.customer?.dairyName || activeMem?.dairyName || u.selectedDairyName || u.customerProfile?.dairyName || selectedCtx?.dairyName || 'Dairy Cooperative',
      dairyCode: activeMem?.dairyCode || selectedCtx?.dairyCode || 'DAIRY',
      centerId: data?.customer?.centerId || u.centerId || activeMem?.centerId || selectedCtx?.centerId || null,
      centerName: data?.customer?.centerName || u.centerName || activeMem?.centerName || selectedCtx?.centerName || null,
      centerIds: [],
      status: normalizedStatus,
      membershipStatus: rawStatus,
      actorType: 'CUSTOMER',
      memberships,
      isPrimaryAdmin: false,
      role: role === ('GUEST_FARMER' as any) ? 'GUEST_FARMER' : 'FARMER_CUSTOMER',
      sessionToken: data?.token || data?.accessToken || '',
      timezone: data?.timezone || u.timezone || 'Asia/Kolkata',
      lastLoginAt: new Date().toISOString(),
      permissions: isApproved
        ? (serverPerms && serverPerms.length > 0 ? serverPerms : DEFAULT_APPROVED_FARMER_PERMISSIONS)
        : [],
    }
  }

  const centerIds = Array.isArray(u.centerIds)
    ? u.centerIds.map(String)
    : Array.isArray(data?.staff?.centerIds)
      ? data.staff.centerIds.map(String)
      : Array.isArray(selectedCtx?.centerIds)
        ? selectedCtx.centerIds.map(String)
        : u.centerId
          ? [String(u.centerId)]
          : []

  return {
    id: u.id || data?.staff?.id || '',
    mobileNumber: u.mobileNumber || u.phone || fallbackMobile,
    fullName: u.name || u.fullName || data?.staff?.fullName || selectedCtx?.displayName || 'Dairy Staff',
    dairyId,
    dairyName: u.dairyName || data?.staff?.dairyName || selectedCtx?.dairyName || 'Dairy Cooperative',
    dairyCode: u.dairyCode || data?.staff?.dairyCode || selectedCtx?.dairyCode || 'DAIRY',
    centerId: u.centerId || data?.staff?.centerId || selectedCtx?.centerId || (centerIds.length === 1 ? centerIds[0] : null),
    centerName: u.centerName || data?.staff?.centerName || selectedCtx?.centerName || null,
    centerCode: u.centerCode || selectedCtx?.centerCode || null,
    centerIds,
    personId: data?.personId || u.personId || null,
    globalCustomerId: data?.globalCustomerId || u.globalCustomerId || null,
    actorType: 'STAFF',
    isPrimaryAdmin:
      typeof u.isPrimaryAdmin === 'boolean'
        ? u.isPrimaryAdmin
        : role === 'PRIMARY_DAIRY_ADMIN' || role === 'DAIRY_OWNER',
    role,
    sessionToken: data?.token || data?.accessToken || '',
    timezone: data?.timezone || u.timezone || 'Asia/Kolkata',
    amcEntitlement: data?.amcEntitlement || undefined,
    lastLoginAt: new Date().toISOString(),
    permissions: Array.isArray(u.permissions)
      ? u.permissions
      : Array.isArray(data?.staff?.permissions)
        ? data.staff.permissions
        : Array.isArray(selectedCtx?.permissions)
          ? selectedCtx.permissions
          : [],
  }
}

export const api = {
  // Auth
  auth: {
    sendOtp: async (mobile: string) => {
      const baseUrl = getApiBaseUrl()
      const res = await fetch(`${baseUrl}/auth/dairy-admin/otp/request`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Client-App': 'dfarm-dairy-admin',
        },
        body: JSON.stringify({ mobileNumber: mobile }),
      })
      const data = await res.json()
      if (!res.ok) {
        const errorMsg = data.message || (typeof data.error === 'string' ? data.error : data.error?.message) || 'Failed to dispatch Admin OTP via ExpertSkill'
        throw new ApiError(errorMsg, data.code || data.error?.code || 'OTP_REQUEST_FAILED', res.status, data.details)
      }
      return data
    },
    verifyOtp: async (mobile: string, otp: string) => {
      const baseUrl = getApiBaseUrl()
      const res = await fetch(`${baseUrl}/auth/dairy-admin/otp/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Client-App': 'dfarm-dairy-admin',
        },
        body: JSON.stringify({ mobileNumber: mobile, otp }),
      })
      const data = await res.json()
      if (!res.ok) {
        const errorMsg = data.message || (typeof data.error === 'string' ? data.error : data.error?.message) || 'Verification failed'
        throw new ApiError(errorMsg, data.code || data.error?.code || 'OTP_VERIFY_FAILED', res.status, data.details)
      }
      if (!data.user?.dairyId) {
        throw new Error('This administrator account has no active authorized Dairy membership.')
      }
      const role = (data.user?.role as any) || 'COLLECTION_OPERATOR'
      if (role === 'SUPER_ADMIN' || role === 'PLATFORM_OPERATOR') {
        throw new ApiError(
          'Super Admin and Platform Operator accounts must sign in using the dedicated DFarm Super Admin Portal.',
          'PORTAL_ROLE_FORBIDDEN',
          403
        )
      }
      const centerIds = Array.isArray(data.user?.centerIds)
        ? data.user.centerIds.map(String)
        : data.user?.centerId
          ? [String(data.user.centerId)]
          : []
      const user: DairyAdminUser = {
        id: data.user.id || '',
        mobileNumber: mobile,
        fullName: data.user.name || data.user.fullName || 'Dairy Staff',
        dairyId: data.user.dairyId,
        dairyName: data.user.dairyName || 'Dairy Cooperative',
        dairyCode: data.user.dairyCode || 'DAIRY',
        centerId: data.user.centerId || (centerIds.length === 1 ? centerIds[0] : null),
        centerName: data.user.centerName || null,
        centerCode: data.user.centerCode || null,
        centerIds,
        actorType: 'STAFF',
        isPrimaryAdmin:
          typeof data.user?.isPrimaryAdmin === 'boolean'
            ? data.user.isPrimaryAdmin
            : role === 'PRIMARY_DAIRY_ADMIN' || role === 'DAIRY_OWNER',
        role,
        sessionToken: data.token || data.accessToken,
        timezone: data.timezone || data.user?.timezone || 'Asia/Kolkata',
        amcEntitlement: data.amcEntitlement || undefined,
        lastLoginAt: new Date().toISOString(),
        permissions: Array.isArray(data.user?.permissions) ? data.user.permissions : [],
      }
      setStoredAuth(user.sessionToken, user.dairyId, user, data.refreshToken || null)
      return user
    },
    sendUnifiedOtp: async (mobile: string) => {
      const baseUrl = getApiBaseUrl()
      const res = await fetch(`${baseUrl}/auth/unified/otp/request`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Client-App': 'dfarm-dairy-admin',
        },
        body: JSON.stringify({ mobileNumber: mobile }),
      })
      const data = await res.json()
      if (!res.ok) {
        const errorMsg = data.message || (typeof data.error === 'string' ? data.error : data.error?.message) || 'Failed to dispatch verification OTP'
        throw new ApiError(errorMsg, data.code || data.error?.code || 'OTP_REQUEST_FAILED', res.status, data.details)
      }
      return data
    },
    verifyUnifiedOtp: async (mobile: string, otp: string): Promise<UnifiedLoginStepResult> => {
      const baseUrl = getApiBaseUrl()
      const deviceInstallation = await getOrCreateWebDeviceInstallation()
      const res = await fetch(`${baseUrl}/auth/unified/otp/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Client-App': 'dfarm-dairy-admin',
        },
        body: JSON.stringify({
          mobileNumber: mobile,
          otp,
          deviceInstallation,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        const errorMsg = data.message || (typeof data.error === 'string' ? data.error : data.error?.message) || 'Unified OTP verification failed'
        throw new ApiError(errorMsg, data.code || data.error?.code || 'UNIFIED_OTP_VERIFY_FAILED', res.status, data.details)
      }
      if (data.requiresContextSelection) {
        return {
          kind: 'SELECT_CONTEXT',
          routingDecision: data.routingDecision,
          proofToken: data.proofToken,
          contexts: Array.isArray(data.contexts) ? data.contexts : [],
          memberships: Array.isArray(data.memberships) ? data.memberships : [],
          message: data.message,
        }
      }
      const user = mapUnifiedSessionToUser(data, mobile)
      if (!user.sessionToken) {
        throw new ApiError('No authorized dairy context session returned.', data.code || 'SESSION_UNAVAILABLE', 403)
      }
      setStoredAuth(user.sessionToken, user.dairyId, user, data.refreshToken || null)
      return { kind: 'AUTHENTICATED', user, routingDecision: data.routingDecision }
    },
    selectUnifiedContext: async (
      proofToken: string,
      contextId: string,
      fallbackMobile = ''
    ): Promise<DairyAdminUser> => {
      const baseUrl = getApiBaseUrl()
      const deviceInstallation = await getOrCreateWebDeviceInstallation()
      const res = await fetch(`${baseUrl}/auth/unified/context/select`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${proofToken}`,
          'X-Client-App': 'dfarm-dairy-admin',
        },
        body: JSON.stringify({ proofToken, contextId, deviceInstallation }),
      })
      const data = await res.json()
      if (!res.ok) {
        const errorMsg = data.message || (typeof data.error === 'string' ? data.error : data.error?.message) || 'Unable to select dairy workspace'
        throw new ApiError(errorMsg, data.code || data.error?.code || 'CONTEXT_SELECT_FAILED', res.status, data.details)
      }
      const user = mapUnifiedSessionToUser(data, fallbackMobile)
      setStoredAuth(user.sessionToken, user.dairyId, user, data.refreshToken || null)
      return user
    },
    sendFarmerOtp: async (mobile: string) => {
      const baseUrl = getApiBaseUrl()
      const res = await fetch(`${baseUrl}/auth/customer/request-otp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Client-App': 'dfarm-dairy-admin',
        },
        body: JSON.stringify({ mobileNumber: mobile }),
      })
      const data = await res.json()
      if (!res.ok) {
        const errorMsg = data.message || (typeof data.error === 'string' ? data.error : data.error?.message) || 'Failed to dispatch Farmer OTP'
        throw new ApiError(errorMsg, data.code || data.error?.code || 'OTP_REQUEST_FAILED', res.status, data.details)
      }
      return data
    },
    verifyFarmerOtp: async (mobile: string, otp: string): Promise<DairyAdminUser> => {
      const baseUrl = getApiBaseUrl()
      const res = await fetch(`${baseUrl}/auth/customer/verify-otp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Client-App': 'dfarm-dairy-admin',
        },
        body: JSON.stringify({ mobileNumber: mobile, otp }),
      })
      const data = await res.json()
      if (!res.ok) {
        const errorMsg = data.message || (typeof data.error === 'string' ? data.error : data.error?.message) || 'Farmer verification failed'
        throw new ApiError(errorMsg, data.code || data.error?.code || 'FARMER_VERIFY_FAILED', res.status, data.details)
      }
      if (!data.isRegistered || !data.customer?.organizationId) {
        throw new ApiError(
          'No registered Dairy membership was found for this mobile number.',
          'UNREGISTERED_FARMER',
          403
        )
      }
      const memberships = Array.isArray(data.memberships) ? data.memberships : []
      const activeMem = memberships.find((m: any) => m.organizationId === data.customer.organizationId) || memberships[0]
      const rawStatus = String(
        data.customer?.registrationStatus ||
          data.user?.status ||
          activeMem?.membershipStatus ||
          'PENDING_APPROVAL'
      ).toUpperCase()
      if (rawStatus === 'REJECTED' || rawStatus === 'SUSPENDED') {
        throw new ApiError(
          `Your dairy membership status is ${rawStatus}. Contact your dairy cooperative administrator.`,
          'CUSTOMER_MEMBERSHIP_BLOCKED',
          403
        )
      }
      const isApproved = rawStatus === 'APPROVED' || rawStatus === 'ACTIVE'
      const serverPermissions = Array.isArray(data.permissions)
        ? data.permissions
        : Array.isArray(data.user?.permissions)
          ? data.user.permissions
          : null

      const user: DairyAdminUser = {
        id: data.customer.id || data.user?.id || '',
        mobileNumber: mobile,
        fullName: data.customer.fullName || data.user?.customerProfile?.name || 'Farmer Member',
        customerCode: data.customer.farmerCode || activeMem?.farmerCode || '',
        globalCustomerId: data.globalCustomerId || data.user?.globalCustomerId || null,
        dairyId: data.customer.organizationId,
        dairyName: activeMem?.dairyName || data.user?.customerProfile?.dairyName || 'Dairy Cooperative',
        dairyCode: activeMem?.dairyCode || 'DAIRY',
        centerId: data.customer.centerId || activeMem?.centerId || null,
        centerName: activeMem?.centerName || null,
        centerIds: [],
        status: isApproved ? 'APPROVED' : 'PENDING_APPROVAL',
        membershipStatus: rawStatus,
        actorType: 'CUSTOMER',
        memberships,
        isPrimaryAdmin: false,
        role: 'FARMER_CUSTOMER',
        sessionToken: data.token || data.accessToken,
        timezone: 'Asia/Kolkata',
        lastLoginAt: new Date().toISOString(),
        permissions: isApproved
          ? (serverPermissions && serverPermissions.length > 0 ? serverPermissions : DEFAULT_APPROVED_FARMER_PERMISSIONS)
          : [],
      }
      setStoredAuth(user.sessionToken, user.dairyId, user, data.refreshToken || null)
      return user
    },
    selectFarmerDairy: async (dairyId: string): Promise<DairyAdminUser> => {
      const res = await apiRequest<any>('/auth/customer/select-dairy', {
        method: 'POST',
        body: JSON.stringify({ dairyId }),
      })
      const { user: prev } = getStoredAuth()
      const memberships = Array.isArray(res?.memberships) ? res.memberships : (prev?.memberships || [])
      const mem = memberships.find((m: any) => m.organizationId === dairyId)
      const rawStatus = String(
        res?.selectedDairy?.membershipStatus ||
          res?.user?.status ||
          mem?.membershipStatus ||
          'APPROVED'
      ).toUpperCase()
      const isApproved = rawStatus === 'APPROVED' || rawStatus === 'ACTIVE'
      const serverPermissions = Array.isArray(res?.permissions)
        ? res.permissions
        : Array.isArray(res?.user?.permissions)
          ? res.user.permissions
          : null

      const updated: DairyAdminUser = {
        ...(prev || {}),
        id: res?.selectedDairy?.tenantCustomerId || res?.customer?.id || res?.user?.id || mem?.tenantCustomerId || prev?.id || '',
        fullName: res?.user?.customerProfile?.name || res?.customer?.fullName || prev?.fullName || 'Farmer Member',
        customerCode: res?.selectedDairy?.farmerCode || res?.customer?.farmerCode || mem?.farmerCode || prev?.customerCode || '',
        dairyId,
        dairyName: res?.selectedDairy?.dairyName || mem?.dairyName || prev?.dairyName || 'Dairy Cooperative',
        dairyCode: res?.selectedDairy?.dairyCode || mem?.dairyCode || prev?.dairyCode || 'DAIRY',
        centerId: res?.selectedDairy?.centerId || res?.customer?.centerId || mem?.centerId || null,
        centerName: res?.selectedDairy?.centerName || mem?.centerName || null,
        centerIds: [],
        status: isApproved ? 'APPROVED' : (rawStatus as DairyAdminUser['status']),
        membershipStatus: rawStatus,
        actorType: 'CUSTOMER',
        role: 'FARMER_CUSTOMER',
        memberships,
        isPrimaryAdmin: false,
        sessionToken: res?.token || res?.accessToken || prev?.sessionToken || '',
        lastLoginAt: new Date().toISOString(),
        permissions: isApproved
          ? (serverPermissions && serverPermissions.length > 0 ? serverPermissions : DEFAULT_APPROVED_FARMER_PERMISSIONS)
          : [],
      }
      setStoredAuth(updated.sessionToken, updated.dairyId, updated, res?.refreshToken || undefined)
      return updated
    },
    getCurrentUser: (): DairyAdminUser | null => {
      const { user } = getStoredAuth()
      return user
    },
    getMe: async (): Promise<(DairyAdminUser & { serverTime?: string; businessDate?: string; shift?: string }) | null> => {
      const hydrated = await ensureAuthHydrated()
      const storedUser = hydrated?.user as DairyAdminUser | null
      if (!hydrated?.token && !storedUser) {
        return null
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return null
      }

      if (storedUser?.role === 'FARMER_CUSTOMER' || storedUser?.actorType === 'CUSTOMER') {
        try {
          const [meRes, memRes] = await Promise.all([
            apiRequest<any>('/customers/me'),
            apiRequest<any>('/customers/memberships').catch(() => null),
          ])
          const profile = meRes?.data || meRes
          if (!profile || !profile.id) {
            return null
          }
          const rawStatus = String(
            profile.membershipStatus ||
              profile.registrationStatus ||
              (String(profile.status || '').toUpperCase() === 'ACTIVE' ? 'APPROVED' : 'PENDING_APPROVAL')
          ).toUpperCase()
          const acctStatus = String(profile.status || '').toUpperCase()
          if (rawStatus === 'REJECTED' || rawStatus === 'SUSPENDED' || acctStatus === 'SUSPENDED' || acctStatus === 'SOFT_DELETED') {
            notifyAuthExpired()
            return null
          }
          const isApproved = rawStatus === 'APPROVED' && (acctStatus === '' || acctStatus === 'ACTIVE')
          const serverPerms = Array.isArray(profile.permissions) ? profile.permissions : null
          const memberships = Array.isArray(memRes?.memberships)
            ? memRes.memberships
            : Array.isArray(storedUser?.memberships)
              ? storedUser.memberships
              : []

          const updatedFarmer: DairyAdminUser = {
            ...storedUser,
            id: profile.id,
            mobileNumber: profile.mobileNumber || storedUser?.mobileNumber || '',
            fullName: profile.fullName || storedUser?.fullName || 'Farmer Member',
            customerCode: profile.farmerCode || storedUser?.customerCode || '',
            globalCustomerId: profile.globalCustomerId || storedUser?.globalCustomerId || null,
            dairyId: profile.dairyId || profile.organizationId || storedUser?.dairyId || '',
            dairyName: profile.dairyName || storedUser?.dairyName || 'Dairy Cooperative',
            dairyCode: profile.dairyCode || storedUser?.dairyCode || 'DAIRY',
            centerId: profile.centerId ?? storedUser?.centerId ?? null,
            centerIds: [],
            status: isApproved ? 'APPROVED' : 'PENDING_APPROVAL',
            membershipStatus: rawStatus,
            actorType: 'CUSTOMER',
            role: 'FARMER_CUSTOMER',
            memberships,
            isPrimaryAdmin: false,
            timezone: storedUser?.timezone || 'Asia/Kolkata',
            sessionToken: hydrated.token || storedUser?.sessionToken || '',
            lastLoginAt: storedUser?.lastLoginAt || new Date().toISOString(),
            permissions: isApproved
              ? (serverPerms && serverPerms.length > 0 ? serverPerms : DEFAULT_APPROVED_FARMER_PERMISSIONS)
              : [],
          }
          setStoredAuth(updatedFarmer.sessionToken, updatedFarmer.dairyId, updatedFarmer)
          return updatedFarmer
        } catch (err) {
          if (
            err instanceof ApiError &&
            (err.status === 401 ||
              (err.status === 403 &&
                ['ACCOUNT_SUSPENDED', 'ACCOUNT_DELETED', 'MOBILE_DEVICE_REVOKED', 'TENANT_CONTEXT_MISMATCH'].includes(err.code)))
          ) {
            notifyAuthExpired()
          }
          return null
        }
      }

      try {
        const res = await apiRequest<{
          success: boolean
          user: any
          amcEntitlement?: DairyAmcEntitlement
          timezone?: string
          serverTime?: string
          businessDate?: string
          shift?: string
        }>('/auth/dairy-admin/me')
        if (res?.user && res.user.dairyId) {
          const { token, user: latestStored } = getStoredAuth()
          const role = res.user.role || latestStored?.role || 'COLLECTION_OPERATOR'
          const centerIds = Array.isArray(res.user.centerIds)
            ? res.user.centerIds.map(String)
            : res.user.centerId
              ? [String(res.user.centerId)]
              : Array.isArray(latestStored?.centerIds)
                ? latestStored.centerIds
                : []
          const updatedUser: DairyAdminUser = {
            ...latestStored,
            id: res.user.id,
            mobileNumber: res.user.mobileNumber,
            fullName: res.user.fullName,
            dairyId: res.user.dairyId,
            dairyName: res.user.dairyName,
            dairyCode: res.user.dairyCode,
            centerId: res.user.centerId ?? (centerIds.length === 1 ? centerIds[0] : null),
            centerName: res.user.centerName ?? latestStored?.centerName ?? null,
            centerCode: res.user.centerCode ?? latestStored?.centerCode ?? null,
            centerIds,
            actorType: 'STAFF',
            role,
            isPrimaryAdmin:
              typeof res.user.isPrimaryAdmin === 'boolean'
                ? res.user.isPrimaryAdmin
                : role === 'PRIMARY_DAIRY_ADMIN' || role === 'DAIRY_OWNER',
            timezone: res.timezone || res.user.timezone || latestStored?.timezone || 'Asia/Kolkata',
            amcEntitlement: res.amcEntitlement || latestStored?.amcEntitlement,
            sessionToken: token || latestStored?.sessionToken || '',
            lastLoginAt: latestStored?.lastLoginAt || new Date().toISOString(),
            permissions: Array.isArray(res.user.permissions) ? res.user.permissions : [],
          }
          setStoredAuth(updatedUser.sessionToken, updatedUser.dairyId, updatedUser)
          return {
            ...updatedUser,
            serverTime: res.serverTime,
            businessDate: res.businessDate,
            shift: res.shift,
          }
        }
      } catch (err) {
        if (
          err instanceof ApiError &&
          (err.status === 401 ||
            (err.status === 403 &&
              [
                'PORTAL_ROLE_FORBIDDEN',
                'CENTER_ACCESS_REVOKED',
                'ACCOUNT_SUSPENDED',
                'ORG_SUSPENDED',
                'MOBILE_DEVICE_REVOKED',
              ].includes(err.code)))
        ) {
          notifyAuthExpired()
        }
      }
      return null
    },
    logout: async () => {
      const { token, refreshToken } = getStoredAuth()
      clearStoredAuth()
      if (token || refreshToken) {
        try {
          const baseUrl = getApiBaseUrl()
          await fetch(`${baseUrl}/auth/logout`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({ refreshToken: refreshToken || undefined }),
          })
        } catch {
          // Best-effort revocation; local auth is already cleared
        }
      }
    },
  },

  // Dashboard
  dashboard: {
    getSummary: async (params?: {
      centerId?: string
      businessDate?: string
      fromDate?: string
      toDate?: string
      shift?: string
      milkCategory?: string
      transactionStatus?: string
    }) => {
      const { user } = getStoredAuth()
      const q = new URLSearchParams()
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.businessDate) q.set('businessDate', params.businessDate)
      if (params?.fromDate) q.set('fromDate', params.fromDate)
      if (params?.toDate) q.set('toDate', params.toDate)
      if (params?.shift && params.shift !== 'ALL') q.set('shift', params.shift)
      if (params?.milkCategory && params.milkCategory !== 'ALL') q.set('milkCategory', params.milkCategory)
      if (params?.transactionStatus) q.set('transactionStatus', params.transactionStatus)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const json = await apiRequest<{ success: boolean; data: any }>(`/dashboard/summary${qStr}`)
      const m = json.data || json
      return {
        dairyProfile: {
          name: m.dairyProfile?.name || user?.dairyName || 'Dairy Cooperative',
          code: m.dairyProfile?.code || user?.dairyCode || 'DAIRY',
          subscription: m.dairyProfile?.subscription || 'ENTERPRISE',
        },
        todayCollection: {
          totalLiters: Number(m.todayCollection?.totalLiters ?? m.todayTotalMilkQtyKg) || 0,
          cowLiters: Number(m.todayCollection?.cowLiters ?? m.todayCowMilkQtyKg) || 0,
          buffaloLiters: Number(m.todayCollection?.buffaloLiters ?? m.todayBuffaloMilkQtyKg) || 0,
          transactionCount: Number(m.todayCollection?.transactionCount ?? m.todayTotalCollections) || 0,
          totalAmount: Number(m.todayCollection?.totalAmount ?? m.todayTotalMilkValue) || 0,
        },
        customers: {
          pendingApprovals: Number(m.customers?.pendingApprovals ?? m.pendingCustomerRegistrations) || 0,
          activeCustomers: Number(m.customers?.activeCustomers ?? m.activeCustomers) || 0,
          totalCustomers: Number(m.customers?.totalCustomers ?? m.totalCustomers) || 0,
        },
        systemStatus: {
          connectedDevicesCount: Number(m.systemStatus?.connectedDevicesCount ?? m.deviceStatus?.active) || 0,
          offlineDevicesCount: Number(m.systemStatus?.offlineDevicesCount ?? ((Number(m.deviceStatus?.blocked) || 0) + (Number(m.deviceStatus?.inactive) || 0))) || 0,
        },
        finance: {
          pendingCustomerBalances: Number(m.finance?.pendingCustomerBalances ?? m.totalCustomerPayables) || 0,
        },
        inventory: {
          totalProducts: Number(m.inventory?.totalProducts) || 0,
          lowStockItemCount: Number(m.inventory?.lowStockItemCount ?? m.feedStockAlerts) || 0,
        },
        milkInventory: m.milkInventory ?? null,
        bulkDispatch: m.bulkDispatch ?? null,
        retailSales: m.retailSales ?? null,
        billingAndPayments: m.billingAndPayments ?? null,
        unavailableSections: Array.isArray(m.unavailableSections) ? m.unavailableSections : [],
      }
    },
  },

  // Customer Management & Approvals
  customers: {
    getPending: async (): Promise<CustomerRegistrationRequest[]> => {
      const { dairyId } = getStoredAuth()
      const queryStr = dairyId ? `?organizationId=${encodeURIComponent(dairyId)}` : ''
      const json = await apiRequest<{ success: boolean; data: any[] }>(`/customers/pending${queryStr}`)
      if (!Array.isArray(json.data)) {
        return []
      }
      return json.data.map((c: any) => ({
        id: c.id,
        dairyId: c.organizationId || c.dairyId || dairyId || '',
        candidateName: c.fullName || c.candidateName || 'Applicant',
        mobileNumber: c.mobileNumber || '',
        submittedAt: c.submittedAt || c.createdAt || new Date().toISOString(),
        address: c.address || c.village || 'Local Area',
        village: c.village || 'Local Area',
        preferredCategory: (c.permittedCategories?.[0] || c.preferredCategory || 'COW') as any,
        bankDetails: c.bankDetails ? {
          accountNumber: c.bankDetails.accountNumber || '',
          bankName: c.bankDetails.bankName || '',
          ifscCode: c.bankDetails.ifscCode || '',
        } : undefined,
        faceCapture: c.faceCapture ? {
          templateVersion: c.faceCapture.templateVersion || null,
          modelVersion: c.faceCapture.modelVersion || null,
          consentTimestamp: c.faceCapture.consentTimestamp || null,
          consentAgreed: Boolean(c.faceCapture.consentAgreed),
          enrollmentStatus: (c.faceCapture.enrollmentStatus || 'PENDING_APPROVAL') as any,
          qualityScore:
            c.faceCapture.qualityScore !== undefined && c.faceCapture.qualityScore !== null
              ? Number(c.faceCapture.qualityScore)
              : null,
          captureDevice: c.faceCapture.captureDevice || null,
        } : null,
        status: (c.status === 'PENDING' || c.registrationStatus === 'PENDING_APPROVAL') ? 'PENDING' : (c.status || c.registrationStatus || 'PENDING'),
        rejectionReason: c.rejectionReason,
        reviewedBy: c.reviewedBy,
        reviewedAt: c.reviewedAt,
      }))
    },
    approve: async (requestId: string, operatorName: string): Promise<Customer> => {
      const res = await apiRequest<any>(`/customers/${encodeURIComponent(requestId)}/approve`, {
        method: 'POST',
        body: JSON.stringify({ operatorName }),
      })
      const c = res.data || res
      const { dairyId } = getStoredAuth()
      return {
        id: c.id || requestId,
        dairyId: c.organizationId || dairyId || '',
        customerCode: c.farmerCode || c.customerCode || 'C-101',
        fullName: c.fullName || 'Registered Farmer',
        mobileNumber: c.mobileNumber || '',
        fatherOrHusbandName: c.fatherOrHusbandName || '',
        status: 'ACTIVE',
        preferredCategory: (c.permittedCategories?.[0] || 'COW') as any,
        registrationDate: c.createdAt ? formatIstDate(c.createdAt) : formatIstDate(),
        village: c.village || '',
        bankDetails: c.bankDetails,
        biometric: {
          faceEnrollmentStatus: 'APPROVED',
          faceEnrolledAt: new Date().toISOString(),
          faceModelVersion: 'OpenCV SFace INT8',
        },
        rfidCard: c.rfidCardUid ? {
          cardUid: c.rfidCardUid,
          assignedAt: new Date().toISOString(),
          status: 'ACTIVE',
        } : undefined,
        summary: {
          totalLitersDelivered: 0,
          pendingBalance: 0,
          totalFeedPurchased: 0,
        },
        isSoftDeleted: false,
        auditCount: 1,
      }
    },
    reject: async (requestId: string, reason: string, operatorName: string) => {
      if (!reason || reason.trim().length < 5) {
        throw new Error('A detailed rejection reason is required (minimum 5 characters).')
      }
      await apiRequest(`/customers/${encodeURIComponent(requestId)}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason, operatorName }),
      })
    },
    getAll: async (includeSoftDeleted = false): Promise<Customer[]> => {
      const { dairyId } = getStoredAuth()
      const queryStr = `?includeSoftDeleted=${includeSoftDeleted}${dairyId ? `&organizationId=${encodeURIComponent(dairyId)}` : ''}`
      const json = await apiRequest<{ success: boolean; data: any[] }>(`/customers${queryStr}`)
      if (!Array.isArray(json.data)) {
        return []
      }
      return json.data.map((c: any) => ({
        id: c.id,
        dairyId: c.organizationId || dairyId || '',
        customerCode: c.farmerCode || c.customerCode || 'C-101',
        fullName: c.fullName,
        mobileNumber: c.mobileNumber,
        fatherOrHusbandName: c.fatherOrHusbandName || '',
        status: c.status || 'ACTIVE',
        preferredCategory: (c.permittedCategories?.[0] || 'COW') as any,
        registrationDate: c.createdAt ? formatIstDate(c.createdAt) : formatIstDate(),
        village: c.village || '',
        bankDetails: c.bankDetails,
        biometric: {
          faceEnrollmentStatus: c.faceEnrollmentStatus === 'ENROLLED' ? 'APPROVED' : (c.faceEnrollmentStatus || 'NOT_ENROLLED'),
          faceEnrolledAt: c.faceEnrolledAt || c.createdAt,
          faceModelVersion: c.faceModelVersion || 'OpenCV SFace INT8',
          consentEvidenceHash: c.consentEvidenceHash,
        },
        rfidCard: c.rfidCardUid ? {
          cardUid: c.rfidCardUid,
          assignedAt: c.rfidAssignedAt || c.createdAt,
          status: 'ACTIVE',
        } : undefined,
        summary: {
          totalLitersDelivered: Number(c.accumulatedMilkLiters) || 0,
          pendingBalance: Number(c.creditBalance) || 0,
          totalFeedPurchased: Number(c.totalFeedPurchased) || 0,
          lastDeliveryDate: c.lastDeliveryDate,
        },
        isSoftDeleted: Boolean(c.isDeleted || c.isSoftDeleted),
        deletedAt: c.deletedAt,
        deletedReason: c.deletedReason,
        auditCount: Number(c.auditCount) || 1,
      }))
    },
    getById: async (id: string): Promise<Customer> => {
      const json = await apiRequest<{ success: boolean; data: any }>(`/customers/${encodeURIComponent(id)}`)
      const c = json.data || json
      const { dairyId } = getStoredAuth()
      return {
        id: c.id,
        dairyId: c.organizationId || dairyId || '',
        customerCode: c.farmerCode || c.customerCode || 'C-101',
        fullName: c.fullName,
        mobileNumber: c.mobileNumber,
        fatherOrHusbandName: c.fatherOrHusbandName || '',
        status: c.status || 'ACTIVE',
        preferredCategory: (c.permittedCategories?.[0] || 'COW') as any,
        registrationDate: c.createdAt ? formatIstDate(c.createdAt) : formatIstDate(),
        village: c.village || '',
        bankDetails: c.bankDetails,
        biometric: {
          faceEnrollmentStatus: c.faceEnrollmentStatus === 'ENROLLED' ? 'APPROVED' : (c.faceEnrollmentStatus || 'NOT_ENROLLED'),
          faceEnrolledAt: c.faceEnrolledAt || c.createdAt,
          faceModelVersion: c.faceModelVersion || 'OpenCV SFace INT8',
          consentEvidenceHash: c.consentEvidenceHash,
        },
        rfidCard: c.rfidCardUid ? {
          cardUid: c.rfidCardUid,
          assignedAt: c.rfidAssignedAt || c.createdAt,
          status: 'ACTIVE',
        } : undefined,
        summary: {
          totalLitersDelivered: Number(c.accumulatedMilkLiters) || 0,
          pendingBalance: Number(c.creditBalance) || 0,
          totalFeedPurchased: Number(c.totalFeedPurchased) || 0,
          lastDeliveryDate: c.lastDeliveryDate,
        },
        isSoftDeleted: Boolean(c.isDeleted || c.isSoftDeleted),
        deletedAt: c.deletedAt,
        deletedReason: c.deletedReason,
        auditCount: Number(c.auditCount) || 1,
      }
    },
    softDelete: async (id: string, reason: string, operatorName: string) => {
      await apiRequest(`/customers/${encodeURIComponent(id)}/soft-delete`, {
        method: 'POST',
        body: JSON.stringify({ reason, operatorName }),
      })
    },
    restore: async (id: string, operatorName: string) => {
      await apiRequest(`/customers/${encodeURIComponent(id)}/restore`, {
        method: 'POST',
        body: JSON.stringify({ operatorName }),
      })
    },
    suspend: async (id: string, reason: string, operatorName: string) => {
      return apiRequest(`/customers/${encodeURIComponent(id)}/suspend`, {
        method: 'POST',
        body: JSON.stringify({ reason, operatorName }),
      })
    },
    reactivate: async (id: string, operatorName: string) => {
      return apiRequest(`/customers/${encodeURIComponent(id)}/reactivate`, {
        method: 'POST',
        body: JSON.stringify({ operatorName }),
      })
    },
    updateProfile: async (id: string, updates: any) => {
      return apiRequest(`/customers/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(updates),
      })
    },
  },

  // Biometric Face Enrollment (YuNet + SFace)
  faceEnrollment: {
    getAll: async (): Promise<FaceEnrollmentRecord[]> => {
      const res = await apiRequest<{ success: boolean; data: FaceEnrollmentRecord[] }>('/identity/face/enrollments')
      return Array.isArray(res.data) ? res.data : []
    },
    requestReEnrollment: async (recordId: string, note: string, operatorName: string) => {
      return apiRequest(`/identity/face/enrollments/${encodeURIComponent(recordId)}/re-enroll`, {
        method: 'POST',
        body: JSON.stringify({ note, operatorName }),
      })
    },
    revoke: async (recordId: string, reason: string, operatorName: string) => {
      return apiRequest(`/identity/face/enrollments/${encodeURIComponent(recordId)}/revoke`, {
        method: 'POST',
        body: JSON.stringify({ reason, operatorName }),
      })
    },
  },

  // RFID
  rfid: {
    getAll: async (): Promise<RfidCardRecord[]> => {
      const res = await apiRequest<{ success: boolean; data: RfidCardRecord[] }>('/rfid')
      return Array.isArray(res.data) ? res.data : []
    },
    assign: async (cardUid: string, customerId: string, operatorName: string) => {
      return apiRequest('/rfid/assign', {
        method: 'POST',
        body: JSON.stringify({ cardUid: normalizeRfidUid(cardUid), customerId, operatorName }),
      })
    },
    markLost: async (cardUid: string, reason: string, operatorName: string) => {
      return apiRequest('/rfid/mark-lost', {
        method: 'POST',
        body: JSON.stringify({ cardUid: normalizeRfidUid(cardUid), reason, operatorName }),
      })
    },
    unassign: async (cardUid: string, customerId?: string) => {
      return apiRequest('/rfid/unassign', {
        method: 'POST',
        body: JSON.stringify({ cardUid: normalizeRfidUid(cardUid), customerId }),
      })
    },
    getDairyDebitCards: async (activeOnly = false): Promise<DairyDebitCardRecord[]> => {
      const res = await apiRequest<{ success: boolean; data: DairyDebitCardRecord[] }>(
        `/rfid/dairy-debit${activeOnly ? '?activeOnly=true' : ''}`
      )
      return Array.isArray(res.data) ? res.data : []
    },
    issueDairyDebitCard: async (payload: {
      cardUid: string
      issuedLabel: string
      holderName?: string
      assignedCenterId?: string
      linkedCustomerId?: string
      maxDailyLiters?: number
    }) => {
      return apiRequest<{ success: boolean; data: DairyDebitCardRecord }>('/rfid/dairy-debit', {
        method: 'POST',
        body: JSON.stringify({
          ...payload,
          cardUid: normalizeRfidUid(payload.cardUid),
        }),
      })
    },
    revokeDairyDebitCard: async (
      cardId: string,
      status: 'REVOKED' | 'BLOCKED' | 'LOST' | 'ACTIVE',
      reason: string
    ) => {
      return apiRequest<{ success: boolean; data: any }>(
        `/rfid/dairy-debit/${encodeURIComponent(cardId)}/revoke`,
        {
          method: 'POST',
          body: JSON.stringify({ status, reason }),
        }
      )
    },
    getAuditLogs: async (): Promise<RfidAuditEntry[]> => {
      const res = await apiRequest<{ success: boolean; data: RfidAuditEntry[] }>('/rfid/audit')
      return Array.isArray(res.data) ? res.data : []
    },
  },

  // Collection Sessions & Records
  collections: {
    getSessions: async (): Promise<CollectionSession[]> => {
      const res = await apiRequest<{ success: boolean; data: CollectionSession[] }>('/collections/sessions')
      return Array.isArray(res.data) ? res.data : []
    },
    closeSession: async (sessionId: string, operatorName: string): Promise<{ sessionId: string; totals: any }> => {
      const res = await apiRequest<any>(`/collections/sessions/${encodeURIComponent(sessionId)}/close`, {
        method: 'POST',
        body: JSON.stringify({ operatorName }),
      })
      return { sessionId, totals: res?.data?.totals || { totalLiters: 0, totalAmount: 0 } }
    },
    getTransactions: async (params?: { customerId?: string; date?: string }): Promise<MilkCollectionTransaction[]> => {
      const q = new URLSearchParams()
      if (params?.customerId) q.set('customerId', params.customerId)
      if (params?.date) q.set('date', params.date)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: MilkCollectionTransaction[] }>(`/collections/transactions${qStr}`)
      return Array.isArray(res.data) ? res.data : []
    },
    adjustTransaction: async (txnId: string, newWeight: number, reason: string, operatorName: string): Promise<{ transactionId: string }> => {
      await apiRequest(`/collections/transactions/${encodeURIComponent(txnId)}/adjust`, {
        method: 'POST',
        body: JSON.stringify({ newWeight, reason, operatorName }),
      })
      return { transactionId: txnId }
    },
    recordIntake: async (payload: {
      customerId: string
      milkCategory: 'COW' | 'BUFFALO'
      weightLiters: number
      fatPercentage: number
      snfPercentage?: number | null
      clrDensity?: number | null
      temperatureC?: number | null
      identificationMethod?: 'FACE_YUNET_SFACE' | 'RFID_TAG' | 'MANUAL_SEARCH'
      deviceId?: string
      idempotencyKey: string
      provenance?: Record<string, unknown>
    }) => {
      const res = await apiRequest<any>('/collections/intake', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      return res
    },
    getFarmerHistory: async (limit = 50) => {
      const res = await apiRequest<{ success: boolean; data: any[] }>(`/collections/transactions?limit=${limit}`)
      return Array.isArray(res.data) ? res.data : []
    },
  },

  // Quality
  quality: {
    getReadings: async (): Promise<MilkQualityReading[]> => {
      const { dairyId } = getStoredAuth()
      const res = await apiRequest<{ success: boolean; data: any[] }>('/collections/quality/readings')
      if (!Array.isArray(res.data)) return []
      return res.data.map((r: any) => {
        const timestamp = r.timestamp || new Date().toISOString()
        const rawCategory = String(r.category ?? r.milkCategory ?? 'COW').toUpperCase()
        const category: MilkQualityReading['category'] = rawCategory === 'BUFFALO' ? 'BUFFALO' : 'COW'
        const rawAdulteration = r.adulterationStatus
        const adulterationStatus: MilkQualityReading['adulterationStatus'] =
          rawAdulteration === 'SUSPECTED_WATER' || rawAdulteration === 'SUSPECTED_CHEMICAL'
            ? rawAdulteration
            : 'CLEAN'
        const readingValid = r.readingValid ?? (r.validationStatus ? r.validationStatus === 'VALID' : true)

        return {
          id: String(r.id ?? ''),
          dairyId: String(r.dairyId ?? r.organizationId ?? dairyId ?? ''),
          timestamp,
          date: r.date || r.businessDate || formatIstDate(timestamp),
          shift: (r.shift || 'MORNING') as MilkQualityReading['shift'],
          customerCode: String(r.customerCode ?? r.customerId ?? '—'),
          customerName: String(r.customerName ?? 'Unknown Farmer'),
          category,
          fat: toNullableNumber(r.fat ?? r.fatPercentage),
          snf: toNullableNumber(r.snf ?? r.snfPercentage),
          clrDensity: toNullableNumber(r.clrDensity),
          temperatureCelsius: toNullableNumber(r.temperatureCelsius),
          adulterationStatus,
          readingValid,
          sensorTelemetry: r.sensorTelemetry ?? {
            opticalLactometerOk: readingValid,
            weightCellStable: true,
          },
        }
      })
    },
  },

  // Rate Charts
  rateCharts: {
    getAll: async (): Promise<MilkRateChart[]> => {
      const res = await apiRequest<{ success: boolean; data: MilkRateChart[] }>('/rate-charts')
      return Array.isArray(res.data) ? res.data : []
    },
    getAllWithMeta: async (): Promise<{
      charts: MilkRateChart[]
      meta: { canSelfApprove: boolean; otherCheckersCount: number }
    }> => {
      const res = await apiRequest<{
        success: boolean
        data: MilkRateChart[]
        meta?: { canSelfApprove: boolean; otherCheckersCount: number }
      }>('/rate-charts')
      return {
        charts: Array.isArray(res.data) ? res.data : [],
        meta: res.meta || { canSelfApprove: false, otherCheckersCount: 1 },
      }
    },
    getCells: async (versionId: string) => {
      return apiRequest<{
        success: boolean
        data: {
          versionId: string
          axesMode: 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE'
          milkCategory: 'COW' | 'BUFFALO'
          cells: Array<{ fat: number; snf: number | null; degree: number | null; ratePerLiter: number }>
        }
      }>(`/rate-charts/versions/${encodeURIComponent(versionId)}/cells`)
    },
    extractOcr: async (
      params: {
        fileBase64: string
        mimeType: string
        fileName?: string
        milkCategory?: 'COW' | 'BUFFALO'
        targetAxesMode?: 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE'
        centerId?: string
        idempotencyKey?: string
        sourceWidth?: number | null
        sourceHeight?: number | null
        preprocessingDurationMs?: number | null
        _requestOptions?: {
          signal?: AbortSignal
          clientTimeoutMs?: number
          onProgress?: (progress: {
            jobId?: string
            status?: string
            stage: string
            progressPercent: number
            message?: string
            provider?: string | null
            modelId?: string | null
            primaryModelId?: string | null
            fallbackModelUsed?: boolean
            protocolFallbackUsed?: boolean
            attemptedModels?: string[]
            attemptNumber?: number
            maxAttempts?: number
            retryCount?: number
            providerHttpStatus?: number | null
            failureLayer?: string | null
            nextRetryDelayMs?: number | null
          }) => void
        }
      },
      options?: {
        signal?: AbortSignal
        clientTimeoutMs?: number
        onProgress?: (progress: {
          jobId?: string
          status?: string
          stage: string
          progressPercent: number
          message?: string
          provider?: string | null
          modelId?: string | null
          primaryModelId?: string | null
          fallbackModelUsed?: boolean
          protocolFallbackUsed?: boolean
          attemptedModels?: string[]
          attemptNumber?: number
          maxAttempts?: number
          retryCount?: number
          providerHttpStatus?: number | null
          failureLayer?: string | null
          nextRetryDelayMs?: number | null
        }) => void
      }
    ) => {
      type OcrExtractedData = {
        provider: string
        modelId: string
        milkCategory: 'COW' | 'BUFFALO'
        axesMode: 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE'
        detectedMilkCategory?: 'COW' | 'BUFFALO' | null
        detectedAxesMode?: 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE'
        targetMilkCategory?: 'COW' | 'BUFFALO'
        targetAxesMode?: 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE'
        categoryMismatch?: boolean
        axesMismatch?: boolean
        sourceDocumentTitle?: string | null
        printedEffectiveDate?: string | null
        matrixCompleteness?: {
          axesMode: 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE'
          actualCellCount: number
          expectedCellCount: number
          uniqueCoordinateCount: number
          fatRowCount: number
          snfColumnCount: number
          fatValues: number[]
          snfValues: number[]
          degreeValues: number[]
          inferredFatStep: number | null
          inferredSnfStep: number | null
          inferredDegreeStep: number | null
          duplicateCount: number
          missingCount: number
          unexpectedCoordinateCount: number
          duplicateCoordinatesSample: string[]
          missingCoordinatesSample: string[]
          unexpectedCoordinatesSample: string[]
          isComplete: boolean
        }
        warnings: string[]
        cells: Array<{
          id: string
          fatPercentage: number | null
          snfPercentage: number | null
          degreePercentage: number | null
          ratePerUnit: number | null
          confidence: number | null
          status: 'VALID' | 'UNCERTAIN' | 'MISSING' | 'INVALID'
          reasons: string[]
          rawText?: string | null
        }>
        summary: {
          totalExtracted: number
          validCount: number
          uncertainCount: number
          missingCount: number
          invalidCount: number
        }
        diagnostics?: {
          requestId?: string
          jobId?: string
          organizationId?: string
          scopeType?: 'ORGANIZATION_WIDE' | 'CENTER_SPECIFIC'
          sourceMimeType?: string
          sourceWidth?: number | null
          sourceHeight?: number | null
          sourceSizeBytes?: number
          selectedTargetCategory?: 'COW' | 'BUFFALO'
          detectedSourceCategory?: 'COW' | 'BUFFALO' | null
          provider?: string | null
          providerHost?: string | null
          modelId?: string | null
          primaryModelId?: string | null
          fallbackModelUsed?: boolean
          protocolFallbackUsed?: boolean
          attemptedModels?: string[]
          preprocessingDurationMs?: number | null
          providerDurationMs?: number | null
          totalDurationMs?: number | null
          providerHttpStatus?: number | null
          timeoutLayer?: string | null
          failureLayer?: string | null
          errorCode?: string | null
          upstreamErrorCode?: string | null
          upstreamErrorMessage?: string | null
          retryAfter?: string | null
          retryAfterSeconds?: number | null
          nextRetryDelayMs?: number | null
          attemptNumber?: number
          maxAttempts?: number
          retryCount?: number
          retryable?: boolean
          streamed?: boolean | null
          responseFormatUsed?: string | null
          legacySyncFallback?: boolean
          apiBaseUrl?: string
        }
        jobId?: string
        requiresAdminReview: boolean
        autoPublished: boolean
      }

      type OcrJobView = {
        jobId: string
        status: 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'CANCELLED'
        stage: string
        progressPercent: number
        requestId?: string
        diagnostics?: OcrExtractedData['diagnostics']
        result?: OcrExtractedData | null
        error?: {
          code?: string
          message?: string
          details?: Record<string, any>
        } | null
      }

      const { _requestOptions, ...wireParams } = params
      const effectiveOptions = options || _requestOptions
      const clientTimeoutMs = effectiveOptions?.clientTimeoutMs ?? 180_000
      const callerSignal = effectiveOptions?.signal
      const timeoutController = new AbortController()
      let timedOut = false
      let cancelledByCaller = Boolean(callerSignal?.aborted)

      const onCallerAbort = () => {
        cancelledByCaller = true
        timeoutController.abort()
      }
      callerSignal?.addEventListener('abort', onCallerAbort, { once: true })

      const timeoutTimer =
        clientTimeoutMs > 0
          ? globalThis.setTimeout(() => {
              timedOut = true
              timeoutController.abort()
            }, clientTimeoutMs)
          : undefined

      const buildAbortError = () => {
        if (timedOut) {
          return new ApiError(
            `Frontend OCR request timed out after ${clientTimeoutMs}ms waiting for completion.`,
            'CLIENT_REQUEST_TIMEOUT',
            408,
            {
              timeoutMs: clientTimeoutMs,
              timeoutLayer: 'FRONTEND_CLIENT',
              failureLayer: 'FRONTEND_CLIENT',
              retryable: true,
            }
          )
        }
        return new ApiError(
          'Vision OCR extraction was cancelled by user.',
          'VISION_OCR_CANCELLED',
          499,
          {
            failureLayer: 'CLIENT_CANCELLED',
            retryable: true,
          }
        )
      }

      let activeJobId: string | undefined

      const cancelActiveJobQuietly = () => {
        if (!activeJobId) return
        void authorizedFetch(`/rate-charts/ocr-jobs/${encodeURIComponent(activeJobId)}/cancel`, {
          method: 'POST',
        }).catch(() => {})
      }

      const mapFailedJobError = (job: OcrJobView): ApiError => {
        const errCode = job.error?.code || 'VISION_OCR_PROVIDER_ERROR'
        const details: Record<string, any> = {
          ...(job.error?.details || {}),
          diagnostics: job.diagnostics,
          jobId: job.jobId,
          requestId: job.requestId,
        }
        const status =
          errCode === 'VISION_OCR_QUOTA_EXCEEDED'
            ? 429
            : errCode === 'VISION_OCR_TIMEOUT'
              ? 504
              : errCode === 'VISION_OCR_CANCELLED'
                ? 499
                : 502
        const retryAfterSeconds =
          typeof details.retryAfterSeconds === 'number' && Number.isFinite(details.retryAfterSeconds)
            ? details.retryAfterSeconds
            : typeof details.retryAfter === 'string' && /^\d+$/.test(details.retryAfter)
              ? Number.parseInt(details.retryAfter, 10)
              : undefined
        return new ApiError(
          job.error?.message || 'Vision OCR extraction job failed.',
          errCode,
          status,
          details,
          retryAfterSeconds
        )
      }

      try {
        if (cancelledByCaller) {
          throw buildAbortError()
        }

        const idempotencyKey =
          wireParams.idempotencyKey ||
          (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `ocr-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`)

        let createJobResp: { success: boolean; deduplicated?: boolean; data: OcrJobView }
        try {
          createJobResp = await apiRequest<{ success: boolean; deduplicated?: boolean; data: OcrJobView }>(
            '/rate-charts/ocr-jobs',
            {
              method: 'POST',
              body: JSON.stringify({ ...wireParams, idempotencyKey }),
              signal: timeoutController.signal,
            }
          )
        } catch (createErr: any) {
          if (createErr?.name === 'AbortError' || cancelledByCaller || timedOut) {
            throw buildAbortError()
          }
          // Fall back to synchronous route only when an older server returns HTTP 404 for /ocr-jobs
          if (createErr instanceof ApiError && createErr.status === 404) {
            try {
              return await apiRequest<{ success: boolean; data: OcrExtractedData }>(
                '/rate-charts/ocr-extract',
                {
                  method: 'POST',
                  body: JSON.stringify(wireParams),
                  signal: timeoutController.signal,
                }
              )
            } catch (fallbackErr: any) {
              if (fallbackErr instanceof ApiError) {
                throw new ApiError(
                  fallbackErr.message,
                  fallbackErr.code,
                  fallbackErr.status,
                  {
                    ...(fallbackErr.details && typeof fallbackErr.details === 'object' ? fallbackErr.details : {}),
                    legacySyncFallback: true,
                    apiBaseUrl: getApiBaseUrl(),
                  },
                  fallbackErr.retryAfterSeconds
                )
              }
              throw fallbackErr
            }
          }
          throw createErr
        }

        const job = createJobResp.data
        activeJobId = job.jobId
        effectiveOptions?.onProgress?.({
          jobId: job.jobId,
          status: job.status,
          stage: job.stage || 'QUEUED',
          progressPercent: job.progressPercent ?? 10,
          provider: job.diagnostics?.provider ?? null,
          modelId: job.diagnostics?.modelId ?? null,
          attemptNumber: job.diagnostics?.attemptNumber,
          maxAttempts: job.diagnostics?.maxAttempts,
          retryCount: job.diagnostics?.retryCount,
          providerHttpStatus: job.diagnostics?.providerHttpStatus ?? null,
          failureLayer: job.diagnostics?.failureLayer ?? null,
          nextRetryDelayMs: job.diagnostics?.nextRetryDelayMs ?? null,
        })

        if (job.status === 'COMPLETED' && job.result) {
          return {
            success: true,
            data: {
              ...job.result,
              diagnostics: job.diagnostics,
              jobId: job.jobId,
            },
          }
        }
        if (job.status === 'FAILED') {
          throw mapFailedJobError(job)
        }
        if (job.status === 'CANCELLED') {
          throw new ApiError('Vision OCR extraction was cancelled.', 'VISION_OCR_CANCELLED', 499, {
            diagnostics: job.diagnostics,
            jobId: job.jobId,
          })
        }

        // Subscribe via authenticated SSE stream (keeps Render/proxy connections alive with 15s keepalives)
        let streamTerminal: OcrJobView | null = null
        try {
          let sseEndpoint = `/rate-charts/ocr-jobs/${encodeURIComponent(job.jobId)}/events`
          try {
            const ticketResp = await apiRequest<{ ticket?: string; data?: { ticket?: string } }>(
              '/rate-charts/ocr-jobs/sse-ticket',
              { method: 'POST', signal: timeoutController.signal }
            )
            const ticket = ticketResp?.ticket || ticketResp?.data?.ticket
            if (ticket) {
              sseEndpoint = `${sseEndpoint}?ticket=${encodeURIComponent(ticket)}`
            }
          } catch {
            // Bearer auth header on authorizedFetch remains valid fallback
          }

          const sseRes = await authorizedFetch(sseEndpoint, {
            method: 'GET',
            headers: { Accept: 'text/event-stream' },
            signal: timeoutController.signal,
          })

          if (sseRes.ok && sseRes.body && typeof sseRes.body.getReader === 'function') {
            const reader = sseRes.body.getReader()
            const decoder = new TextDecoder()
            let buffer = ''

            while (!streamTerminal && !timeoutController.signal.aborted) {
              const { value, done } = await reader.read()
              if (done) break
              buffer += decoder.decode(value, { stream: true })
              const normalized = buffer.replace(/\r\n/g, '\n')
              const frames = normalized.split('\n\n')
              buffer = frames.pop() ?? ''

              for (const frame of frames) {
                const lines = frame.split('\n')
                let eventName = 'message'
                const dataLines: string[] = []
                for (const line of lines) {
                  if (!line || line.startsWith(':')) continue
                  if (line.startsWith('event:')) {
                    eventName = line.slice(6).trim()
                  } else if (line.startsWith('data:')) {
                    dataLines.push(line.slice(5).trim())
                  }
                }
                if (dataLines.length === 0) continue
                let parsed: any
                try {
                  parsed = JSON.parse(dataLines.join('\n'))
                } catch {
                  continue
                }

                if (eventName === 'job_connected' || eventName === 'job_progress') {
                  effectiveOptions?.onProgress?.({
                    jobId: parsed.jobId || job.jobId,
                    status: parsed.status,
                    stage: parsed.stage || 'PROCESSING',
                    progressPercent: Number(parsed.progressPercent ?? 25),
                    provider: parsed.diagnostics?.provider ?? null,
                    modelId: parsed.diagnostics?.modelId ?? null,
                    primaryModelId: parsed.diagnostics?.primaryModelId ?? null,
                    fallbackModelUsed: Boolean(parsed.diagnostics?.fallbackModelUsed),
                    protocolFallbackUsed: Boolean(parsed.diagnostics?.protocolFallbackUsed),
                    attemptedModels: Array.isArray(parsed.diagnostics?.attemptedModels)
                      ? parsed.diagnostics.attemptedModels
                      : undefined,
                    attemptNumber: parsed.diagnostics?.attemptNumber,
                    maxAttempts: parsed.diagnostics?.maxAttempts,
                    retryCount: parsed.diagnostics?.retryCount,
                    providerHttpStatus: parsed.diagnostics?.providerHttpStatus ?? null,
                    failureLayer: parsed.diagnostics?.failureLayer ?? null,
                    nextRetryDelayMs: parsed.diagnostics?.nextRetryDelayMs ?? null,
                  })
                } else if (eventName === 'job_completed' || eventName === 'job_failed' || eventName === 'job_cancelled') {
                  streamTerminal = parsed as OcrJobView
                  break
                }
              }
            }
          }
        } catch (sseErr: any) {
          if (sseErr?.name === 'AbortError' || cancelledByCaller || timedOut) {
            cancelActiveJobQuietly()
            throw buildAbortError()
          }
          // Fall through cleanly to bounded job status polling if SSE stream dropped early
        }

        if (streamTerminal) {
          if (streamTerminal.status === 'COMPLETED' && streamTerminal.result) {
            return {
              success: true,
              data: {
                ...streamTerminal.result,
                diagnostics: streamTerminal.diagnostics,
                jobId: streamTerminal.jobId,
              },
            }
          }
          if (streamTerminal.status === 'FAILED') {
            throw mapFailedJobError(streamTerminal)
          }
          if (streamTerminal.status === 'CANCELLED') {
            throw new ApiError('Vision OCR extraction was cancelled.', 'VISION_OCR_CANCELLED', 499, {
              diagnostics: streamTerminal.diagnostics,
              jobId: streamTerminal.jobId,
            })
          }
        }

        // Polling fallback until terminal status or caller timeout/cancel
        while (true) {
          if (timeoutController.signal.aborted || cancelledByCaller || timedOut) {
            cancelActiveJobQuietly()
            throw buildAbortError()
          }

          await new Promise<void>((resolve, reject) => {
            const pollWait = globalThis.setTimeout(() => {
              timeoutController.signal.removeEventListener('abort', onPollAbort)
              resolve()
            }, 1500)
            const onPollAbort = () => {
              globalThis.clearTimeout(pollWait)
              reject(buildAbortError())
            }
            timeoutController.signal.addEventListener('abort', onPollAbort, { once: true })
          })

          const polled = await apiRequest<{ success: boolean; data: OcrJobView }>(
            `/rate-charts/ocr-jobs/${encodeURIComponent(job.jobId)}`,
            {
              method: 'GET',
              signal: timeoutController.signal,
            }
          )
          const latest = polled.data
          effectiveOptions?.onProgress?.({
            jobId: latest.jobId,
            status: latest.status,
            stage: latest.stage || latest.status,
            progressPercent: latest.progressPercent ?? 40,
            provider: latest.diagnostics?.provider ?? null,
            modelId: latest.diagnostics?.modelId ?? null,
            primaryModelId: latest.diagnostics?.primaryModelId ?? null,
            fallbackModelUsed: Boolean(latest.diagnostics?.fallbackModelUsed),
            protocolFallbackUsed: Boolean(latest.diagnostics?.protocolFallbackUsed),
            attemptedModels: Array.isArray(latest.diagnostics?.attemptedModels)
              ? latest.diagnostics.attemptedModels
              : undefined,
            attemptNumber: latest.diagnostics?.attemptNumber,
            maxAttempts: latest.diagnostics?.maxAttempts,
            retryCount: latest.diagnostics?.retryCount,
            providerHttpStatus: latest.diagnostics?.providerHttpStatus ?? null,
            failureLayer: latest.diagnostics?.failureLayer ?? null,
            nextRetryDelayMs: latest.diagnostics?.nextRetryDelayMs ?? null,
          })

          if (latest.status === 'COMPLETED' && latest.result) {
            return {
              success: true,
              data: {
                ...latest.result,
                diagnostics: latest.diagnostics,
                jobId: latest.jobId,
              },
            }
          }
          if (latest.status === 'FAILED') {
            throw mapFailedJobError(latest)
          }
          if (latest.status === 'CANCELLED') {
            throw new ApiError('Vision OCR extraction was cancelled.', 'VISION_OCR_CANCELLED', 499, {
              diagnostics: latest.diagnostics,
              jobId: latest.jobId,
            })
          }
        }
      } catch (err: any) {
        if (err?.name === 'AbortError' || cancelledByCaller || timedOut) {
          cancelActiveJobQuietly()
          throw buildAbortError()
        }
        throw err
      } finally {
        if (timeoutTimer !== undefined) {
          globalThis.clearTimeout(timeoutTimer)
        }
        callerSignal?.removeEventListener('abort', onCallerAbort)
      }
    },
    cancelOcrJob: async (jobId: string) => {
      return apiRequest<{ success: boolean; data: any }>(
        `/rate-charts/ocr-jobs/${encodeURIComponent(jobId)}/cancel`,
        { method: 'POST' }
      )
    },
    getOcrJob: async (jobId: string) => {
      return apiRequest<{ success: boolean; data: any }>(
        `/rate-charts/ocr-jobs/${encodeURIComponent(jobId)}`,
        { method: 'GET' }
      )
    },
    createDraftVersion: async (
      params: {
        title: string
        milkCategory: 'COW' | 'BUFFALO'
        pricingMode?: 'MANUAL_MATRIX' | 'FORMULA' | 'VISION_OCR'
        pricingType?: 'GRID' | 'TWO_AXIS_FORMULA' | 'TOTAL_SOLIDS_FORMULA'
        axesMode?: 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE'
        baseRatePerLiter: number
        baseFat?: number
        baseSnf?: number | null
        baseDegree?: number | null
        minFat: number
        maxFat: number
        fatStep: number
        minSnf?: number | null
        maxSnf?: number | null
        snfStep?: number
        minDegree?: number | null
        maxDegree?: number | null
        degreeStep?: number
        fatFactor?: number
        snfFactor?: number
        degreeFactor?: number
        effectiveDate: string
        changeNotes: string
        centerId?: string | null
        cells?: Array<{
          fatPercentage: number
          snfPercentage?: number | null
          degreePercentage?: number | null
          ratePerUnit: number
        }>
        ocrSourceMetadata?: Record<string, any> | null
      },
      operatorName: string,
    ) => {
      return apiRequest('/rate-charts/draft', {
        method: 'POST',
        body: JSON.stringify({ ...params, operatorName }),
      })
    },
    editDraftVersion: async (
      versionId: string,
      params: {
        title?: string
        axesMode?: 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE'
        baseRatePerLiter?: number
        baseFat?: number
        baseSnf?: number | null
        baseDegree?: number | null
        minFat?: number
        maxFat?: number
        fatStep?: number
        minSnf?: number | null
        maxSnf?: number | null
        snfStep?: number
        minDegree?: number | null
        maxDegree?: number | null
        degreeStep?: number
        fatFactor?: number
        snfFactor?: number
        degreeFactor?: number
        effectiveDate?: string
        changeNotes?: string
        cells?: Array<{
          fatPercentage: number
          snfPercentage?: number | null
          degreePercentage?: number | null
          ratePerUnit: number
        }>
      }
    ) => {
      return apiRequest(`/rate-charts/${encodeURIComponent(versionId)}`, {
        method: 'PUT',
        body: JSON.stringify(params),
      })
    },
    submitVersion: async (versionId: string) => {
      return apiRequest(`/rate-charts/${encodeURIComponent(versionId)}/submit`, {
        method: 'POST',
        body: JSON.stringify({}),
      })
    },
    approveVersion: async (versionId: string) => {
      return apiRequest(`/rate-charts/${encodeURIComponent(versionId)}/approve`, {
        method: 'POST',
        body: JSON.stringify({}),
      })
    },
    activateVersion: async (chartOrVersionId: string, operatorName: string) => {
      return apiRequest(`/rate-charts/${encodeURIComponent(chartOrVersionId)}/activate`, {
        method: 'POST',
        body: JSON.stringify({ operatorName }),
      })
    },
    deactivateChart: async (chartId: string, reason?: string) => {
      return apiRequest(`/rate-charts/${encodeURIComponent(chartId)}/deactivate`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      })
    },
    previewRate: async (params: {
      milkCategory: 'COW' | 'BUFFALO'
      fat: number
      snf?: number | null
      degreeValue?: number | null
      volume?: number
      centerId?: string | null
      versionId?: string | null
    }) => {
      return apiRequest('/rate-charts/preview', {
        method: 'POST',
        body: JSON.stringify(params),
      })
    },
  },

  measurementConfig: {
    get: async (dairyId: string, centerId?: string | null) => {
      const qs = centerId ? `?centerId=${encodeURIComponent(centerId)}` : ''
      return apiRequest<{ success: boolean; data: { activeConfig: any; history: any[] } }>(
        `/dairies/${encodeURIComponent(dairyId)}/measurement-config${qs}`
      )
    },
    update: async (dairyId: string, payload: Record<string, any>) => {
      return apiRequest<{
        success: boolean
        data: any
        warnings?: string[]
        conflictingCharts?: Array<{
          code: string
          chartId: string
          versionId?: string | null
          versionNumber?: number | null
          name: string
          milkCategory: string
          centerId?: string | null
          chartAxesMode: string | null
          details?: Record<string, any>
        }>
        mismatchedCharts?: Array<{
          code?: string
          chartId: string
          versionId?: string | null
          versionNumber?: number | null
          name: string
          milkCategory: string
          centerId?: string | null
          chartAxesMode: string | null
          expectedAxesMode?: string
          details?: Record<string, any>
        }>
      }>(
        `/dairies/${encodeURIComponent(dairyId)}/measurement-config`,
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        }
      )
    },
  },

  // Ledger
  ledger: {
    getCustomerSummary: async (customerId: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(`/ledger/summary?customerId=${encodeURIComponent(customerId)}`)
      return res.data
    },
    getEntries: async (customerId?: string): Promise<CustomerLedgerEntry[]> => {
      const { dairyId } = getStoredAuth()
      const qStr = customerId ? `?customerId=${encodeURIComponent(customerId)}` : ''
      const res = await apiRequest<{ success: boolean; data: any[] }>(`/ledger/entries${qStr}`)
      if (!Array.isArray(res.data)) return []
      return res.data.map((r: any) => {
        const ts = String(r.timestamp || r.createdAt || new Date().toISOString())
        const direction = String(r.direction || r.type || '').toUpperCase()
        const amt = Number(r.amount || 0)
        const debit = r.debit !== undefined ? Number(r.debit) : (direction === 'DEBIT' ? amt : 0)
        const credit = r.credit !== undefined ? Number(r.credit) : (direction === 'CREDIT' ? amt : 0)
        return {
          id: String(r.id || ''),
          dairyId: String(r.dairyId || r.organizationId || dairyId || ''),
          customerId: String(r.customerId || ''),
          customerCode: String(r.customerCode || ''),
          customerName: String(r.customerName || ''),
          timestamp: ts,
          date: String(r.date || (ts.includes('T') ? ts.split('T')[0] : ts)),
          entryType: (r.entryType || r.transactionType || (direction === 'DEBIT' ? 'FEED_DEBIT' : 'MILK_CREDIT')) as CustomerLedgerEntry['entryType'],
          referenceType: (r.referenceType || r.sourceModule || 'FEED_SALE') as CustomerLedgerEntry['referenceType'],
          referenceId: String(r.referenceId || r.id || ''),
          description: String(r.description || ''),
          debit: Number.isFinite(debit) ? debit : 0,
          credit: Number.isFinite(credit) ? credit : 0,
          runningBalance: Number(r.runningBalance ?? r.balanceAfter ?? 0),
          authorizedBy: String(r.authorizedBy || r.sourceModule || 'System'),
          reason: r.reason,
        }
      })
    },
    performAdjustment: async (
      params: {
        customerId: string
        type: 'CREDIT' | 'DEBIT'
        amount: number
        reason: string
        description: string
      },
      operatorName: string,
    ) => {
      return apiRequest('/ledger/adjustment', {
        method: 'POST',
        body: JSON.stringify({ ...params, operatorName }),
      })
    },
  },

  // Billing
  billing: {
    getBills: async (includeItems = false): Promise<DairyBill[]> => {
      const q = includeItems ? '?includeItems=true' : ''
      const res = await apiRequest<{ success: boolean; data: any[] }>(`/bills${q}`)
      return Array.isArray(res.data) ? res.data.map((b) => normalizeDairyBill(b)) : []
    },
    getBillById: async (billId: string): Promise<DairyBill> => {
      const res = await apiRequest<{ success: boolean; data: any }>(`/bills/${encodeURIComponent(billId)}`)
      return normalizeDairyBill(res?.data ?? res)
    },
    generateBill: async (
      customerId: string,
      periodStart: string,
      periodEnd: string,
      cycleName: string,
      operatorName: string,
      options?: { cycleType?: string; applyAdvanceRecovery?: boolean; advanceRecoveryAmount?: number }
    ): Promise<DairyBill> => {
      const res = await apiRequest<{ success: boolean; data?: any }>('/bills/generate', {
        method: 'POST',
        body: JSON.stringify({
          customerId,
          periodStart,
          periodEnd,
          cycleName,
          operatorName,
          cycleType: options?.cycleType,
          applyAdvanceRecovery: options?.applyAdvanceRecovery ?? true,
          advanceRecoveryAmount: options?.advanceRecoveryAmount,
        }),
      })
      return normalizeDairyBill(res?.data ?? res, {
        customerId,
        periodStart,
        periodEnd,
        cycleName,
        generatedBy: operatorName,
      })
    },
    downloadPdf: async (billId: string, billNumber?: string) => {
      await downloadAuthenticatedBlob(
        `/bills/${encodeURIComponent(billId)}/pdf`,
        `DFarm-Bill-${billNumber || billId}.pdf`,
        'open'
      )
    },
    cancelBill: async (billId: string, reason: string) => {
      return apiRequest<{ success: boolean; message: string; data: any }>(
        `/bills/${encodeURIComponent(billId)}/cancel`,
        {
          method: 'POST',
          body: JSON.stringify({ reason }),
        }
      )
    },
  },

  // Feed & Inventory (Strictly online server-authoritative; zero plaintext persistent IndexedDB cache)
  feed: {
    getCategories: async (): Promise<FeedCategory[]> => {
      const res = await apiRequest<{ success: boolean; data: FeedCategory[] }>('/feed/categories')
      return Array.isArray(res.data) ? res.data : []
    },
    createCategory: async (payload: { name: string; code?: string; description?: string }): Promise<FeedCategory> => {
      const res = await apiRequest<{ success: boolean; data: FeedCategory }>('/feed/categories', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      if (!res?.data) {
        throw new Error('Backend did not return created feed category.')
      }
      return res.data
    },
    getProducts: async (centerId?: string): Promise<FeedProduct[]> => {
      const { dairyId } = getStoredAuth()
      const qStr = centerId ? `?centerId=${encodeURIComponent(centerId)}` : ''
      const res = await apiRequest<{ success: boolean; data: any[] }>(`/feed/products${qStr}`)
      const rawList = Array.isArray(res.data) ? res.data : []
      return rawList.map((p) => normalizeFeedProduct(p, dairyId || ''))
    },
    createProduct: async (payload: {
      name: string
      code?: string
      categoryId?: string
      baseUnit: 'BAG' | 'KG' | 'PIECE' | 'LITRE'
      packSize?: number
      packUnit?: string
      defaultPurchasePrice?: number
      sellingPrice: number
      minimumStockLevel?: number
      initialStock?: number
      centerId?: string
      description?: string
    }): Promise<FeedProduct> => {
      const { dairyId } = getStoredAuth()
      const res = await apiRequest<any>('/feed/products', {
        method: 'POST',
        body: JSON.stringify({
          ...payload,
          organizationId: dairyId || undefined,
        }),
      })
      if (!res?.data) {
        throw new Error(res?.error || 'Backend did not return created feed product.')
      }
      return normalizeFeedProduct(res.data, dairyId || '')
    },
    updateProduct: async (
      productId: string,
      payload: Partial<{
        name: string
        description: string
        baseUnit: 'BAG' | 'KG' | 'PIECE' | 'LITRE'
        defaultPurchasePrice: number
        sellingPrice: number
        minimumStockLevel: number
        status: 'ACTIVE' | 'INACTIVE' | 'DISCONTINUED'
      }>
    ): Promise<FeedProduct> => {
      const { dairyId } = getStoredAuth()
      const res = await apiRequest<any>(`/feed/products/${encodeURIComponent(productId)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      })
      if (!res?.data) {
        throw new Error(res?.error || 'Backend did not return updated feed product.')
      }
      return normalizeFeedProduct(res.data, dairyId || '')
    },
    getMovements: async (params?: {
      centerId?: string
      productId?: string
      movementType?: string
      fromDate?: string
      toDate?: string
      search?: string
      limit?: number
    }): Promise<FeedStockMovement[]> => {
      const { dairyId } = getStoredAuth()
      const q = new URLSearchParams()
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.productId) q.set('productId', params.productId)
      if (params?.movementType && params.movementType !== 'ALL') q.set('movementType', params.movementType)
      if (params?.fromDate) q.set('fromDate', params.fromDate)
      if (params?.toDate) q.set('toDate', params.toDate)
      if (params?.search) q.set('search', params.search)
      if (params?.limit) q.set('limit', String(params.limit))
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: any[] }>(`/feed/movements${qStr}`)
      const rawList = Array.isArray(res.data) ? res.data : []
      return rawList.map((m) => normalizeFeedMovement(m, dairyId || ''))
    },
    getSales: async (params?: {
      customerId?: string
      centerId?: string
      fromDate?: string
      toDate?: string
      paymentMode?: string
      categoryId?: string
      search?: string
      limit?: number
    }): Promise<CustomerFeedSale[]> => {
      const { dairyId } = getStoredAuth()
      const q = new URLSearchParams()
      if (params?.customerId) q.set('customerId', params.customerId)
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.fromDate) q.set('fromDate', params.fromDate)
      if (params?.toDate) q.set('toDate', params.toDate)
      if (params?.paymentMode && params.paymentMode !== 'ALL') q.set('paymentMode', params.paymentMode)
      if (params?.categoryId) q.set('categoryId', params.categoryId)
      if (params?.search) q.set('search', params.search)
      if (params?.limit) q.set('limit', String(params.limit))
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: any[] }>(`/feed/sales${qStr}`)
      const rawList = Array.isArray(res.data) ? res.data : []
      return rawList.map((s) => normalizeFeedSale(s, dairyId || ''))
    },
    addStock: async (
      productId: string,
      quantity: number,
      reason: string,
      operatorName: string,
      centerId?: string,
      unitCost?: number,
      supplierId?: string,
      referenceNumber?: string,
    ): Promise<FeedProduct> => {
      const { dairyId } = getStoredAuth()
      const idempotencyKey = buildFeedIdempotencyKey('STK')
      const res = await apiRequest<any>('/feed/stock', {
        method: 'POST',
        body: JSON.stringify({
          productId,
          quantity,
          unitCost: unitCost !== undefined ? unitCost : undefined,
          supplierId: supplierId || undefined,
          referenceNumber: referenceNumber || undefined,
          reason,
          notes: reason,
          operatorName,
          centerId: centerId || undefined,
          idempotencyKey,
          organizationId: dairyId || undefined,
        }),
      })
      if (!res?.data) {
        throw new Error(res?.error || 'Backend did not return updated feed product after restock.')
      }
      return normalizeFeedProduct(res.data, dairyId || '')
    },
    recordSale: async (
      params: {
        customerId: string
        productId: string
        quantity: number
        paymentMode: 'LEDGER_DEBIT' | 'CASH' | 'ONLINE'
        centerId?: string
        paymentReference?: string
        notes?: string
        idempotencyKey?: string
      },
      operatorName: string,
    ): Promise<CustomerFeedSale> => {
      const { dairyId } = getStoredAuth()
      const idempotencyKey = params.idempotencyKey || buildFeedIdempotencyKey('FS')
      const res = await apiRequest<any>('/feed/sales', {
        method: 'POST',
        body: JSON.stringify({
          ...params,
          idempotencyKey,
          organizationId: dairyId || undefined,
          operatorName,
        }),
      })
      if (!res?.data) {
        throw new Error(res?.error || 'Backend did not return recorded feed sale.')
      }
      return normalizeFeedSale(res.data, dairyId || '')
    },
    getSuppliers: async (): Promise<import('@/types').FeedSupplier[]> => {
      const res = await apiRequest<{ success: boolean; data: any[] }>('/feed/suppliers')
      return Array.isArray(res.data) ? res.data : []
    },
    createSupplier: async (payload: {
      supplierCode?: string
      name: string
      phoneNumber: string
      contactPerson?: string
      email?: string
      address?: string
      gstNumber?: string
    }) => {
      const res = await apiRequest<{ success: boolean; data: any }>('/feed/suppliers', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      return res.data
    },
    getPurchases: async (params?: {
      centerId?: string
      supplierId?: string
      fromDate?: string
      toDate?: string
      paymentStatus?: string
      search?: string
    }): Promise<import('@/types').FeedPurchase[]> => {
      const q = new URLSearchParams()
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.supplierId && params.supplierId !== 'ALL') q.set('supplierId', params.supplierId)
      if (params?.fromDate) q.set('fromDate', params.fromDate)
      if (params?.toDate) q.set('toDate', params.toDate)
      if (params?.paymentStatus && params.paymentStatus !== 'ALL') q.set('paymentStatus', params.paymentStatus)
      if (params?.search) q.set('search', params.search)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: any[] }>(`/feed/purchases${qStr}`)
      return Array.isArray(res.data) ? res.data : []
    },
    createPurchase: async (payload: {
      supplierId: string
      centerId?: string
      supplierInvoiceNumber: string
      purchaseDate: string
      discountAmount?: number
      paidAmount?: number
      paymentMode?: string
      paymentReference?: string
      receiveImmediately?: boolean
      notes?: string
      items: Array<{ productId: string; quantity: number; unitCost: number; taxRatePercent?: number }>
    }) => {
      const idempotencyKey = buildFeedIdempotencyKey('PUR')
      const res = await apiRequest<{ success: boolean; data: any }>('/feed/purchases', {
        method: 'POST',
        body: JSON.stringify({ ...payload, idempotencyKey }),
      })
      return res.data
    },
    getSupplierPayments: async (): Promise<import('@/types').FeedSupplierPayment[]> => {
      const res = await apiRequest<{ success: boolean; data: any[] }>('/feed/supplier-payments')
      return Array.isArray(res.data) ? res.data : []
    },
    recordSupplierPayment: async (payload: {
      supplierId: string
      purchaseId?: string
      amount: number
      paymentMode: string
      paymentReference?: string
      notes?: string
    }) => {
      const idempotencyKey = buildFeedIdempotencyKey('SPAY')
      const res = await apiRequest<{ success: boolean; data: any }>('/feed/supplier-payments', {
        method: 'POST',
        body: JSON.stringify({ ...payload, idempotencyKey }),
      })
      return res.data
    },
    getRepayments: async (customerId?: string): Promise<import('@/types').FeedCustomerRepayment[]> => {
      const q = customerId ? `?customerId=${encodeURIComponent(customerId)}` : ''
      const res = await apiRequest<{ success: boolean; data: any[] }>(`/feed/repayments${q}`)
      return Array.isArray(res.data) ? res.data : []
    },
    recordRepayment: async (payload: {
      customerId: string
      saleId?: string
      amount: number
      paymentChannel: 'CASH' | 'ONLINE' | 'BANK'
      paymentReference?: string
      notes?: string
    }) => {
      const idempotencyKey = buildFeedIdempotencyKey('FREP')
      const res = await apiRequest<{ success: boolean; data: any }>('/feed/repayments', {
        method: 'POST',
        body: JSON.stringify({ ...payload, idempotencyKey }),
      })
      return res.data
    },
    getReturns: async (): Promise<import('@/types').FeedReturnRecord[]> => {
      const res = await apiRequest<{ success: boolean; data: any[] }>('/feed/returns')
      return Array.isArray(res.data) ? res.data : []
    },
    processReturn: async (payload: {
      saleId: string
      returnQuantity: number
      stockCondition: 'SALEABLE' | 'DAMAGED'
      refundMode?: 'LEDGER_CREDIT' | 'CASH_REFUND' | 'ONLINE_REFUND'
      reason: string
    }) => {
      const idempotencyKey = buildFeedIdempotencyKey('FRET')
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/feed/sales/${encodeURIComponent(payload.saleId)}/return`,
        {
          method: 'POST',
          body: JSON.stringify({ ...payload, idempotencyKey }),
        }
      )
      return res.data
    },
    getCashLedger: async (params?: {
      centerId?: string
      paymentChannel?: string
      fromDate?: string
      toDate?: string
    }): Promise<{
      balances: { cashInHand: number; onlineBank: number; netBalance: number; totalInflow: number; totalOutflow: number }
      entries: import('@/types').FeedCashLedgerEntry[]
    }> => {
      const q = new URLSearchParams()
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.paymentChannel && params.paymentChannel !== 'ALL') q.set('paymentChannel', params.paymentChannel)
      if (params?.fromDate) q.set('fromDate', params.fromDate)
      if (params?.toDate) q.set('toDate', params.toDate)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; balances: any; data: any[] }>(`/feed/cash-ledger${qStr}`)
      return {
        balances: res.balances || { cashInHand: 0, onlineBank: 0, netBalance: 0, totalInflow: 0, totalOutflow: 0 },
        entries: Array.isArray(res.data) ? res.data : [],
      }
    },
    recordCashEntry: async (payload: {
      entryType: 'OPENING_FLOAT' | 'EXPENSE' | 'BANK_DEPOSIT'
      paymentChannel: 'CASH' | 'ONLINE' | 'BANK'
      amount: number
      description: string
      paymentReference?: string
    }) => {
      const idempotencyKey = buildFeedIdempotencyKey('FCASH')
      return apiRequest<{ success: boolean; data: any }>('/feed/cash-ledger/entry', {
        method: 'POST',
        body: JSON.stringify({ ...payload, idempotencyKey }),
      })
    },
    getCustomerOutstanding: async (): Promise<import('@/types').CustomerFeedOutstandingRow[]> => {
      const res = await apiRequest<{ success: boolean; data: any[] }>('/feed/customer-outstanding')
      return Array.isArray(res.data) ? res.data : []
    },
    getFinancialSummary: async (params?: {
      centerId?: string
      fromDate?: string
      toDate?: string
    }): Promise<import('@/types').FeedFinancialSummary> => {
      const q = new URLSearchParams()
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.fromDate) q.set('fromDate', params.fromDate)
      if (params?.toDate) q.set('toDate', params.toDate)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: any }>(`/feed/financial-summary${qStr}`)
      return res.data
    },
    getLocalSyncMeta: async (): Promise<{ lastProductsSyncAt?: string | null } | null> => {
      purgeLegacyDairyAdminIndexedDb()
      return null
    },
    recordAdjustment: async (payload: {
      productId: string
      centerId: string
      adjustmentType: 'DAMAGED_WRITE_OFF' | 'STOCK_CORRECTION' | 'PHYSICAL_AUDIT_SURPLUS' | 'PHYSICAL_AUDIT_DEFICIT'
      quantity: number
      reason: string
      idempotencyKey?: string
    }) => {
      return apiRequest<{ success: boolean; data: any }>('/feed/adjustments', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
    },
    getReconciliation: async (centerId?: string) => {
      const qs = centerId ? `?centerId=${encodeURIComponent(centerId)}` : ''
      const res = await apiRequest<{ success: boolean; data: { items: any[]; allReconciled: boolean } }>(`/feed/reconciliation${qs}`)
      return res.data
    },
  },

  // Payments & Settlements (Prompt 7)
  payments: {
    getAll: async (): Promise<PaymentRecord[]> => {
      const res = await apiRequest<{ success: boolean; data: PaymentRecord[] }>('/payments')
      if (!Array.isArray(res.data)) {
        throw new Error('Backend returned invalid payment history payload.')
      }
      return res.data
    },
    getPayableCustomers: async (): Promise<
      Array<{
        customerId: string
        farmerCode: string
        fullName: string
        mobileNumber: string
        centerId: string
        payableBalance: number
        bankVerificationStatus: string
        openBills: Array<{
          id: string
          periodStart: string
          periodEnd: string
          netPayable: number
          amountPaid: number
          remainingPayable: number
          paymentStatus: string
        }>
        openBillsCount: number
      }>
    > => {
      const res = await apiRequest<{ success: boolean; data: any[] }>('/payments/payable-customers')
      return Array.isArray(res.data) ? res.data : []
    },
    getPayableCustomersWithPolicy: async (): Promise<{
      customers: Array<{
        customerId: string
        farmerCode: string
        fullName: string
        mobileNumber: string
        centerId: string
        payableBalance: number
        bankVerificationStatus: string
        openBills: Array<{
          id: string
          periodStart: string
          periodEnd: string
          netPayable: number
          amountPaid: number
          remainingPayable: number
          paymentStatus: string
        }>
        openBillsCount: number
      }>
      makerCheckerPolicy: {
        otherCheckersCount: number
        canSelfApprove: boolean
        requiresCheckerApproval: boolean
      }
    }> => {
      const res = await apiRequest<{
        success: boolean
        data: any[]
        makerCheckerPolicy?: {
          otherCheckersCount: number
          canSelfApprove: boolean
          requiresCheckerApproval: boolean
        }
      }>('/payments/payable-customers')
      return {
        customers: Array.isArray(res.data) ? res.data : [],
        makerCheckerPolicy: res.makerCheckerPolicy || {
          otherCheckersCount: 1,
          canSelfApprove: false,
          requiresCheckerApproval: true,
        },
      }
    },
    getBatches: async (): Promise<any[]> => {
      const res = await apiRequest<{ success: boolean; data: any[] }>('/payments/batches')
      return Array.isArray(res.data) ? res.data : []
    },
    getOverview: async (centerId?: string): Promise<PaymentOverviewMetrics> => {
      const q = centerId ? `?centerId=${encodeURIComponent(centerId)}` : ''
      const res = await apiRequest<{ success: boolean; data: PaymentOverviewMetrics }>(`/payments/overview${q}`)
      if (!res?.data) {
        throw new Error('Backend did not return payment overview metrics.')
      }
      return res.data
    },
    getSettlementPreview: async (
      periodStart: string,
      periodEnd: string,
      centerId?: string,
      excludeUnverified?: boolean
    ): Promise<SettlementCalculationPreview> => {
      const params = new URLSearchParams({ periodStart, periodEnd })
      if (centerId) params.append('centerId', centerId)
      if (excludeUnverified) params.append('excludeUnverifiedBankDetails', 'true')
      const res = await apiRequest<{ success: boolean; data: SettlementCalculationPreview }>(
        `/payments/settlement/preview?${params.toString()}`
      )
      return res.data
    },
    createBatch: async (params: {
      billingPeriodStart?: string
      billingPeriodEnd?: string
      centerId?: string
      customerIds?: string[]
      paymentMethod?: string
      idempotencyKey: string
      excludeUnverifiedBankDetails?: boolean
      debitAccountNumber?: string
    }): Promise<{ batchId: string; batchNumber: string; status: string; totalAmount: number; totalBeneficiaries: number }> => {
      const res = await apiRequest<{ success: boolean; data: any }>('/payments/batches', {
        method: 'POST',
        body: JSON.stringify(params),
      })
      return res.data
    },
    getBatchById: async (batchId: string): Promise<PaymentBatchRecord> => {
      const res = await apiRequest<{ success: boolean; data: PaymentBatchRecord }>(`/payments/batches/${batchId}`)
      return res.data
    },
    submitForReview: async (batchId: string) => {
      return apiRequest(`/payments/batches/${batchId}/review`, { method: 'POST' })
    },
    approveBatch: async (batchId: string) => {
      return apiRequest(`/payments/batches/${batchId}/approve`, { method: 'POST' })
    },
    rejectBatch: async (batchId: string, reason: string) => {
      return apiRequest(`/payments/batches/${batchId}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      })
    },
    exportBatch: async (batchId: string, format: string = 'UNION_BANK_BULK_NEFT_CSV') => {
      const res = await apiRequest<{ success: boolean; data: any }>(`/payments/batches/${batchId}/export?format=${encodeURIComponent(format)}`)
      return res.data
    },
    submitToUnionBank: async (
      batchId: string,
      submissionType: 'BULK_FILE_EXPORT' | 'HOST_TO_HOST_API' | 'CAPS_PORTAL_EXPORT',
      fileFormat: string = 'UNION_BANK_BULK_NEFT_CSV',
      debitAccountNumber?: string
    ) => {
      const res = await apiRequest<{ success: boolean; data: any }>(`/payments/batches/${batchId}/submit-union-bank`, {
        method: 'POST',
        body: JSON.stringify({ submissionType, fileFormat, debitAccountNumber }),
      })
      return res.data
    },
    reconcileWithUnionBank: async (batchId: string, responseData: any) => {
      const res = await apiRequest<{ success: boolean; data: any }>(`/payments/batches/${batchId}/reconcile-union-bank`, {
        method: 'POST',
        body: JSON.stringify(responseData),
      })
      return res.data
    },
    queryItemStatus: async (itemId: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(`/payments/items/${itemId}/status-inquiry`)
      return res.data
    },
    updateBeneficiaryBank: async (
      customerId: string,
      bankData: {
        bankName: string
        bankAccountNumber: string
        bankIfscCode: string
        bankAccountHolderName: string
        verificationStatus?: string
        reason?: string
      }
    ) => {
      const res = await apiRequest<{ success: boolean; data: any }>(`/payments/beneficiaries/${customerId}`, {
        method: 'PUT',
        body: JSON.stringify(bankData),
      })
      return res.data
    },
    getBeneficiaryHistory: async (customerId: string) => {
      const res = await apiRequest<{ success: boolean; data: any[] }>(`/payments/beneficiaries/${customerId}/history`)
      return res.data || []
    },
    markBatchSubmittedToBank: async (batchId: string, bankAcknowledgementRef?: string, notes?: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(`/payments/batches/${batchId}/mark-submitted`, {
        method: 'POST',
        body: JSON.stringify({ bankAcknowledgementRef, notes }),
      })
      return res.data
    },
    approvePayout: async (payoutId: string, comments?: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(`/payments/payouts/${payoutId}/approve`, {
        method: 'POST',
        body: JSON.stringify({ comments }),
      })
      return res.data
    },
    confirmPayout: async (payoutId: string, paymentReference: string, notes?: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(`/payments/payouts/${payoutId}/confirm`, {
        method: 'POST',
        body: JSON.stringify({ paymentReference, notes }),
      })
      return res.data
    },
    recordPayment: async (
      params: {
        customerId: string
        amount: number
        paymentMethod: 'CASH' | 'BANK_TRANSFER' | 'UPI' | 'CHEQUE'
        transactionReference: string
        linkedBillId?: string
        billAllocations?: Array<{ billId: string; amount: number }>
        confirmImmediate?: boolean
        idempotencyKey?: string
        notes?: string
      },
      operatorName: string,
    ): Promise<PaymentRecord> => {
      const res = await apiRequest<any>('/payments', {
        method: 'POST',
        body: JSON.stringify({ ...params, operatorName }),
      })
      if (!res?.data) {
        throw new Error(res?.error || 'Backend did not return recorded payment.')
      }
      return res.data
    },
    downloadVoucherPdf: async (payoutId: string, receiptNumber?: string) => {
      await downloadAuthenticatedBlob(
        `/payments/payouts/${encodeURIComponent(payoutId)}/receipt?format=pdf`,
        `Payment-Voucher-${receiptNumber || payoutId}.pdf`,
        'open'
      )
    },
  },

  // Devices & Sync
  devices: {
    getAll: async (): Promise<CollectionDevice[]> => {
      const res = await apiRequest<{ success: boolean; data: CollectionDevice[] }>('/devices')
      return Array.isArray(res.data) ? res.data : []
    },
    sync: async (deviceId: string, operatorName: string) => {
      return apiRequest(`/devices/${encodeURIComponent(deviceId)}/sync`, {
        method: 'POST',
        body: JSON.stringify({ operatorName }),
      })
    },
    register: async (params: {
      centerId: string
      deviceIdentifier: string
      deviceType?: 'COUNTER_TERMINAL' | 'REGISTRATION_TABLET' | 'MOBILE_COLLECTOR'
      appVersion?: string
    }): Promise<{
      deviceId: string
      deviceIdentifier: string
      organizationId: string
      centerId: string
      deviceType: string
      status: string
      token: string
      registeredAt: string
    }> => {
      const cleanId = params.deviceIdentifier.trim()
      const normalizedId = /^dfarm-esp32-/i.test(cleanId) ? cleanId.toUpperCase() : cleanId
      const cleanAppVersion = params.appVersion?.trim()
      const res = await apiRequest<{ success: boolean; data: any }>('/devices/register', {
        method: 'POST',
        body: JSON.stringify({
          centerId: params.centerId,
          deviceIdentifier: normalizedId,
          deviceType: params.deviceType || 'COUNTER_TERMINAL',
          ...(cleanAppVersion ? { appVersion: cleanAppVersion } : {}),
        }),
      })
      if (!res?.data?.token) {
        throw new Error('Backend did not return station provisioning credentials.')
      }
      return res.data
    },
    getCalibrationConfig: async (deviceId: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/devices/${encodeURIComponent(deviceId)}/calibration/config`
      )
      return res.data
    },
    updateCalibrationPasscodes: async (
      deviceId: string,
      payload: {
        slots: Array<{ slot: 1 | 2 | 3; value?: string; clear?: boolean }>
        firmwareVersion?: string
      }
    ) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/devices/${encodeURIComponent(deviceId)}/calibration/passcodes`,
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        }
      )
      return res.data
    },
    updateDeveloperMode: async (
      deviceId: string,
      payload: {
        action: 'CONFIRM_ON' | 'CONFIRM_OFF' | 'CLEAR_CONFIRMATION'
        displayConfirmation?: boolean
        note?: string
      }
    ) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/devices/${encodeURIComponent(deviceId)}/calibration/developer-mode`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      )
      return res.data
    },
    requestCalibrationAdjustment: async (
      deviceId: string,
      payload: {
        deltaHundredths: 10 | -10
        beforeHundredths?: number | null
        channel?: string
        notes?: string
      }
    ) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/devices/${encodeURIComponent(deviceId)}/calibration/adjustments`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      )
      return res.data
    },
    confirmCalibrationAdjustment: async (
      deviceId: string,
      auditId: string,
      payload: {
        afterHundredths: number
        displayConfirmed: boolean
        notes?: string
      }
    ) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/devices/${encodeURIComponent(deviceId)}/calibration/adjustments/${encodeURIComponent(auditId)}/confirm`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      )
      return res.data
    },
    attemptAutoSequence: async (deviceId: string) => {
      return apiRequest<{ success: boolean; errorCode?: string; error?: string }>(
        `/devices/${encodeURIComponent(deviceId)}/calibration/auto-sequence`,
        { method: 'POST', body: JSON.stringify({}) }
      )
    },
    provisionCalibrationTicketKey: async (deviceId: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/devices/${encodeURIComponent(deviceId)}/calibration/ticket-key/provision`,
        { method: 'POST', body: JSON.stringify({}) }
      )
      return res.data
    },
    revokeCalibrationTicketKey: async (deviceId: string, reason?: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/devices/${encodeURIComponent(deviceId)}/calibration/ticket-key/revoke`,
        { method: 'POST', body: JSON.stringify({ reason }) }
      )
      return res.data
    },
    issueCalibrationTicket: async (
      deviceId: string,
      payload: {
        nonceHex: string
        lastCalSeq?: number
        firmwareVersion?: string | null
        parameterId: string
        direction: '+' | '-'
        points: number
        currentValueInt?: number | null
        reportedKeyId?: string | null
        reportedBridgeDeviceId?: string | null
        reportedCapabilities?: string | null
        reportedOrganizationId?: string | null
        reportedCenterId?: string | null
      }
    ) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/devices/${encodeURIComponent(deviceId)}/calibration/tickets`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      )
      return res.data
    },
    recordCalibrationExecutionResult: async (
      deviceId: string,
      ticketId: string,
      payload: {
        status: 'COMPLETED' | 'FAILED' | 'ABORTED' | 'EXPIRED' | 'REJECTED'
        failureStage?: string | null
        failureCode?: string | null
        failureReason?: string | null
        confirmedValueRaw?: string | null
        keyCommandCount?: number
        keyCommandIds?: number[]
        stageHistory?: Array<{ stage: string; atMs: number; note: string | null }>
      }
    ) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/devices/${encodeURIComponent(deviceId)}/calibration/tickets/${encodeURIComponent(ticketId)}/result`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      )
      return res.data
    },
    recordKeypadAudit: async (
      deviceId: string,
      payload: {
        commandId: number | null
        keyName: 'MODE' | 'UP' | 'DOWN' | 'OK'
        outcome: string
        firmwareVersion?: string | null
        note?: string | null
      }
    ) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/devices/${encodeURIComponent(deviceId)}/calibration/keypad-audit`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      )
      return res.data
    },
    getCalibrationAudit: async (deviceId: string, limit = 50) => {
      const res = await apiRequest<{ success: boolean; data: any[] }>(
        `/devices/${encodeURIComponent(deviceId)}/calibration/audit?limit=${encodeURIComponent(String(limit))}`
      )
      return Array.isArray(res.data) ? res.data : []
    },
  },

  // Centers
  centers: {
    getAll: async (): Promise<{ id: string; code: string; name: string }[]> => {
      const res = await apiRequest<{ success: boolean; data: { id: string; code: string; name: string }[] }>('/staff/centers')
      return Array.isArray(res.data) ? res.data : []
    },
  },

  // Staff
  staff: {
    getAll: async (): Promise<StaffMember[]> => {
      const res = await apiRequest<{ success: boolean; data: StaffMember[] }>('/staff')
      return Array.isArray(res.data) ? res.data : []
    },
    getCenters: async (): Promise<{ id: string; code: string; name: string }[]> => {
      const res = await apiRequest<{ success: boolean; data: { id: string; code: string; name: string }[] }>('/staff/centers')
      return Array.isArray(res.data) ? res.data : []
    },
    create: async (data: {
      fullName: string
      mobileNumber: string
      role: string
      centerId?: string
      counterName?: string
      email?: string
    }): Promise<{ success: boolean; data?: StaffMember; message?: string; error?: string }> => {
      return apiRequest<{ success: boolean; data?: StaffMember; message?: string; error?: string }>('/staff', {
        method: 'POST',
        body: JSON.stringify(data),
      })
    },
    updateStatus: async (id: string, status: 'ACTIVE' | 'SUSPENDED'): Promise<any> => {
      return apiRequest(`/staff/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      })
    },
    getPermissionCatalog: async (): Promise<StaffPermissionCatalogItem[]> => {
      const res = await apiRequest<{ success: boolean; data: StaffPermissionCatalogItem[] }>('/staff/permissions/catalog')
      return Array.isArray(res.data) ? res.data : []
    },
    getUserPermissions: async (
      userId: string
    ): Promise<{
      userId: string
      fullName: string
      role: string
      roleDefaults: string[]
      overrides: StaffPermissionOverride[]
      effectivePermissions: string[]
    }> => {
      const res = await apiRequest<{ success: boolean; data: any }>(`/staff/${encodeURIComponent(userId)}/permissions`)
      return res.data
    },
    updateUserPermission: async (
      userId: string,
      payload: {
        permissionKey: string
        grantType: 'GRANT' | 'REVOKE'
        reason: string
        expiresAt?: string | null
      }
    ) => {
      return apiRequest<{ success: boolean; message?: string; data: any }>(
        `/staff/${encodeURIComponent(userId)}/permissions`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      )
    },
    getPermissionAudit: async (userId?: string): Promise<StaffPermissionAuditEntry[]> => {
      const q = userId ? `?userId=${encodeURIComponent(userId)}` : ''
      const res = await apiRequest<{ success: boolean; data: StaffPermissionAuditEntry[] }>(`/staff/permissions/audit${q}`)
      return Array.isArray(res.data) ? res.data : []
    },
  },

  // Dairy Milk Sales & Debit Card Ledger
  sales: {
    getRates: async (includeHistory = true): Promise<{ active: DairySalesRateConfig[]; history: DairySalesRateConfig[] }> => {
      const res = await apiRequest<{ success: boolean; data: DairySalesRateConfig[]; history?: DairySalesRateConfig[] }>(
        `/sales/rates${includeHistory ? '?history=true' : ''}`
      )
      return {
        active: Array.isArray(res.data) ? res.data : [],
        history: Array.isArray(res.history) ? res.history : [],
      }
    },
    upsertRate: async (payload: {
      milkCategory: 'COW' | 'BUFFALO'
      pricingMode: 'FLAT_PER_LITER' | 'QUALITY_FORMULA'
      ratePerLiter: number
      fatFactor?: number
      snfFactor?: number
      effectiveFrom: string
      centerId?: string | null
    }) => {
      return apiRequest<{ success: boolean; data: DairySalesRateConfig }>('/sales/rates', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
    },
    getSales: async (params?: { date?: string; cardUid?: string }): Promise<DairyMilkSaleRecord[]> => {
      const q = new URLSearchParams()
      if (params?.date) q.set('date', params.date)
      if (params?.cardUid) q.set('cardUid', params.cardUid)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: DairyMilkSaleRecord[] }>(`/sales${qStr}`)
      return Array.isArray(res.data) ? res.data : []
    },
    getSummary: async (date?: string) => {
      const qStr = date ? `?date=${encodeURIComponent(date)}` : ''
      const res = await apiRequest<{ success: boolean; data: any }>(`/sales/summary${qStr}`)
      return res.data
    },
  },

  // Configurable SNF Derivation Formula & Dairy Settings
  snfFormula: {
    get: async (includeHistory = true): Promise<{ active: SnfFormulaConfig; history: SnfFormulaConfig[] }> => {
      const res = await apiRequest<{ success: boolean; data: SnfFormulaConfig; history?: SnfFormulaConfig[] }>(
        `/settings/snf-formula${includeHistory ? '?history=true' : ''}`
      )
      return {
        active: res.data,
        history: Array.isArray(res.history) ? res.history : [],
      }
    },
    update: async (payload: Partial<SnfFormulaConfig>) => {
      return apiRequest<{ success: boolean; data: SnfFormulaConfig }>('/settings/snf-formula', {
        method: 'PUT',
        body: JSON.stringify(payload),
      })
    },
  },

  dairyConfig: {
    getEntitlement: async (dairyId: string): Promise<DairyAmcEntitlement> => {
      const res = await apiRequest<{ success: boolean; data: DairyAmcEntitlement }>(
        `/dairies/${encodeURIComponent(dairyId)}/entitlement`
      )
      return res.data
    },
    getProfile: async (dairyId: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(`/dairies/${encodeURIComponent(dairyId)}`)
      return res.data
    },
    updateConfig: async (
      dairyId: string,
      payload: {
        name?: string
        timezone?: string
        businessPhone?: string
        businessEmail?: string
      }
    ) => {
      return apiRequest<{ success: boolean; data: any }>(`/dairies/${encodeURIComponent(dairyId)}/config`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      })
    },
  },

  reconciliations: {
    getConflicts: async (): Promise<ProvisionalConflictRecord[]> => {
      const res = await apiRequest<{ success: boolean; data: ProvisionalConflictRecord[] }>(
        '/customers/reconciliations/conflicts'
      )
      return Array.isArray(res.data) ? res.data : []
    },
    resolveConflict: async (reconciliationId: string, resolvedCustomerId: string) => {
      return apiRequest<{ success: boolean; data: any }>(
        `/customers/reconciliations/${encodeURIComponent(reconciliationId)}/resolve`,
        {
          method: 'POST',
          body: JSON.stringify({ resolvedCustomerId }),
        }
      )
    },
  },

  // Audit Logs
  audit: {
    getAll: async (): Promise<AuditLogEntry[]> => {
      const res = await apiRequest<{ success: boolean; data: AuditLogEntry[] }>('/audit')
      return Array.isArray(res.data) ? res.data : []
    },
  },

  // Notifications
  notifications: {
    getAll: async (): Promise<DairyNotification[]> => {
      const res = await apiRequest<{ success: boolean; data: DairyNotification[] }>('/notifications')
      return Array.isArray(res.data) ? res.data : []
    },
    markRead: async (notifId: string) => {
      return apiRequest(`/notifications/${encodeURIComponent(notifId)}/read`, {
        method: 'POST',
      })
    },
  },

  // Operational Reports & Exports
  reports: {
    getCollections: async (params?: Record<string, string>) => {
      const q = params ? '?' + new URLSearchParams(params).toString() : ''
      return apiRequest<any>(`/reports/collections${q}`)
    },
    getCollectionTrends: async (params?: { days?: number; fromDate?: string; toDate?: string; centerId?: string }) => {
      const q = new URLSearchParams()
      if (params?.days) q.set('days', String(params.days))
      if (params?.fromDate) q.set('fromDate', params.fromDate)
      if (params?.toDate) q.set('toDate', params.toDate)
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      return apiRequest<{ success: boolean; data: import('@/types').CollectionTrendPoint[] }>(`/reports/collection-trends${qStr}`)
    },
    getFeed: async (params?: Record<string, string>) => {
      const q = params ? '?' + new URLSearchParams(params).toString() : ''
      return apiRequest<any>(`/reports/feed${q}`)
    },
    getLedger: async () => {
      return apiRequest<any>('/reports/ledger')
    },
    getProfitLoss: async (params?: { fromDate?: string; toDate?: string; centerId?: string }) => {
      const q = new URLSearchParams()
      if (params?.fromDate) q.set('fromDate', params.fromDate)
      if (params?.toDate) q.set('toDate', params.toDate)
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      return apiRequest<{ success: boolean; data: import('@/types').DairyProfitLossReport }>(`/reports/profit-loss${qStr}`)
    },
    getOperatingExpenses: async (params?: { fromDate?: string; toDate?: string; centerId?: string; category?: string }) => {
      const q = new URLSearchParams()
      if (params?.fromDate) q.set('fromDate', params.fromDate)
      if (params?.toDate) q.set('toDate', params.toDate)
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.category) q.set('category', params.category)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      return apiRequest<{
        success: boolean
        summary: { count: number; totalOperatingExpenses: number }
        data: import('@/types').DairyOperatingExpense[]
      }>(`/reports/operating-expenses${qStr}`)
    },
    recordOperatingExpense: async (payload: {
      expenseDate: string
      category: string
      description: string
      amount: number
      paymentMode: string
      paymentReference?: string
      centerId?: string | null
      idempotencyKey?: string
    }) => {
      return apiRequest<{ success: boolean; data: import('@/types').DairyOperatingExpense }>('/reports/operating-expenses', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
    },
    reverseOperatingExpense: async (expenseId: string) => {
      return apiRequest<{ success: boolean; data: { id: string; status: string } }>(
        `/reports/operating-expenses/${encodeURIComponent(expenseId)}/reverse`,
        { method: 'POST', body: JSON.stringify({}) }
      )
    },
    downloadCsvExport: async (
      type: string,
      params?: { fromDate?: string; toDate?: string; shift?: string; milkCategory?: string; centerId?: string; locale?: string; granularity?: string },
    ): Promise<void> => {
      const q = new URLSearchParams({ type, format: 'csv' })
      if (params?.fromDate) q.set('fromDate', params.fromDate)
      if (params?.toDate) q.set('toDate', params.toDate)
      if (params?.shift && params.shift !== 'ALL') q.set('shift', params.shift)
      if (params?.milkCategory && params.milkCategory !== 'ALL') q.set('milkCategory', params.milkCategory)
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.locale) q.set('locale', params.locale)
      if (params?.granularity) q.set('granularity', params.granularity)
      await downloadAuthenticatedBlob(
        `/reports/export?${q.toString()}`,
        `dfarm-${type}-${new Date().toISOString().slice(0, 10)}.csv`,
        'download'
      )
    },
    downloadFormattedReport: async (
      endpointOrType: string,
      format: 'pdf' | 'xlsx' | 'csv',
      params?: { fromDate?: string; toDate?: string; shift?: string; milkCategory?: string; centerId?: string; locale?: string; granularity?: string; financialYear?: string; customerId?: string; recordId?: string },
      filenameBase?: string
    ): Promise<void> => {
      const q = new URLSearchParams({ format })
      if (params?.fromDate) q.set('fromDate', params.fromDate)
      if (params?.toDate) q.set('toDate', params.toDate)
      if (params?.shift && params.shift !== 'ALL') q.set('shift', params.shift)
      if (params?.milkCategory && params.milkCategory !== 'ALL') q.set('milkCategory', params.milkCategory)
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.locale) q.set('locale', params.locale)
      if (params?.granularity) q.set('granularity', params.granularity)
      if (params?.financialYear) q.set('financialYear', params.financialYear)
      if (params?.customerId) q.set('customerId', params.customerId)
      if (params?.recordId) q.set('recordId', params.recordId)

      const urlPath = endpointOrType.startsWith('/')
        ? `${endpointOrType}${endpointOrType.includes('?') ? '&' : '?'}${q.toString()}`
        : `/reports/export?type=${encodeURIComponent(endpointOrType)}&${q.toString()}`
      const ext = format
      const safeName = `${filenameBase || `dfarm-${endpointOrType.replace(/[^a-zA-Z0-9_-]/g, '-')}-${new Date().toISOString().slice(0, 10)}`}.${ext}`
      await downloadAuthenticatedBlob(urlPath, safeName, format === 'pdf' ? 'open' : 'download')
    },
    getShiftSummary: async (params?: { fromDate?: string; toDate?: string; centerId?: string; shift?: string; locale?: string }) => {
      const q = new URLSearchParams()
      if (params?.fromDate) q.set('fromDate', params.fromDate)
      if (params?.toDate) q.set('toDate', params.toDate)
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.shift && params.shift !== 'ALL') q.set('shift', params.shift)
      if (params?.locale) q.set('locale', params.locale)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      return apiRequest<any>(`/reports/shift-summary${qStr}`)
    },
    getPeriodCollection: async (params?: { granularity?: 'daily' | 'monthly' | 'yearly'; fromDate?: string; toDate?: string; centerId?: string; locale?: string }) => {
      const q = new URLSearchParams()
      if (params?.granularity) q.set('granularity', params.granularity)
      if (params?.fromDate) q.set('fromDate', params.fromDate)
      if (params?.toDate) q.set('toDate', params.toDate)
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.locale) q.set('locale', params.locale)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      return apiRequest<any>(`/reports/period-collection${qStr}`)
    },
    getCenterPerformance: async (params?: { fromDate?: string; toDate?: string; centerId?: string; locale?: string }) => {
      const q = new URLSearchParams()
      if (params?.fromDate) q.set('fromDate', params.fromDate)
      if (params?.toDate) q.set('toDate', params.toDate)
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.locale) q.set('locale', params.locale)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      return apiRequest<any>(`/reports/center-performance${qStr}`)
    },
    getFarmerCollection: async (params?: { fromDate?: string; toDate?: string; centerId?: string; locale?: string }) => {
      const q = new URLSearchParams()
      if (params?.fromDate) q.set('fromDate', params.fromDate)
      if (params?.toDate) q.set('toDate', params.toDate)
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.locale) q.set('locale', params.locale)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      return apiRequest<any>(`/reports/farmer-collection${qStr}`)
    },
    getBillingObligations: async (params?: { fromDate?: string; toDate?: string; centerId?: string; locale?: string }) => {
      const q = new URLSearchParams()
      if (params?.fromDate) q.set('fromDate', params.fromDate)
      if (params?.toDate) q.set('toDate', params.toDate)
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.locale) q.set('locale', params.locale)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      return apiRequest<any>(`/reports/billing-obligations${qStr}`)
    },
    getPendingApprovals: async (params?: { centerId?: string; locale?: string }) => {
      const q = new URLSearchParams()
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.locale) q.set('locale', params.locale)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      return apiRequest<any>(`/reports/pending-approvals${qStr}`)
    },
    getRateChartsReport: async (params?: { centerId?: string; locale?: string }) => {
      const q = new URLSearchParams()
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.locale) q.set('locale', params.locale)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      return apiRequest<any>(`/reports/rate-charts${qStr}`)
    },
    getRegistrationDirectory: async (params?: { centerId?: string; locale?: string }) => {
      const q = new URLSearchParams()
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.locale) q.set('locale', params.locale)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      return apiRequest<any>(`/reports/registration-directory${qStr}`)
    },
    getAuditHistory: async (params?: { fromDate?: string; toDate?: string; centerId?: string; locale?: string }) => {
      const q = new URLSearchParams()
      if (params?.fromDate) q.set('fromDate', params.fromDate)
      if (params?.toDate) q.set('toDate', params.toDate)
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.locale) q.set('locale', params.locale)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      return apiRequest<any>(`/reports/audit-history${qStr}`)
    },
    getFarmerDocument: async (
      docType: string,
      params?: { customerId?: string; fromDate?: string; toDate?: string; recordId?: string; locale?: string }
    ) => {
      const q = new URLSearchParams()
      if (params?.customerId) q.set('customerId', params.customerId)
      if (params?.fromDate) q.set('fromDate', params.fromDate)
      if (params?.toDate) q.set('toDate', params.toDate)
      if (params?.recordId) q.set('recordId', params.recordId)
      if (params?.locale) q.set('locale', params.locale)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      return apiRequest<any>(`/reports/farmer-documents/${encodeURIComponent(docType)}${qStr}`)
    },
    downloadFarmerDocument: async (
      docType: string,
      format: 'pdf' | 'xlsx' | 'csv',
      params?: { customerId?: string; fromDate?: string; toDate?: string; recordId?: string; locale?: string }
    ) => {
      const q = new URLSearchParams({ format })
      if (params?.customerId) q.set('customerId', params.customerId)
      if (params?.fromDate) q.set('fromDate', params.fromDate)
      if (params?.toDate) q.set('toDate', params.toDate)
      if (params?.recordId) q.set('recordId', params.recordId)
      if (params?.locale) q.set('locale', params.locale)
      await downloadAuthenticatedBlob(
        `/reports/farmer-documents/${encodeURIComponent(docType)}?${q.toString()}`,
        `dfarm-${docType.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.${format}`,
        format === 'pdf' ? 'open' : 'download'
      )
    },
    getExportUrl: (type: string, format: string = 'csv') => {
      const baseUrl = getApiBaseUrl()
      return `${baseUrl}/reports/export?type=${encodeURIComponent(type)}&format=${encodeURIComponent(format)}`
    },
    getAdvances: async (centerId?: string) => {
      const q = centerId && centerId !== 'ALL' ? `?centerId=${encodeURIComponent(centerId)}` : ''
      const res = await apiRequest<{ success: boolean; data: any }>(`/reports/advances${q}`)
      return res.data
    },
    getBonus: async (params?: string | { financialYear?: string; periodId?: string; centerId?: string }) => {
      const filters = typeof params === 'string' ? { financialYear: params } : params
      const q = new URLSearchParams()
      if (filters?.financialYear) q.set('financialYear', filters.financialYear)
      if (filters?.periodId) q.set('periodId', filters.periodId)
      if (filters?.centerId && filters.centerId !== 'ALL') q.set('centerId', filters.centerId)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: any }>(`/reports/bonus${qStr}`)
      return res.data
    },
    getMilkSales: async (params?: { fromDate?: string; toDate?: string; centerId?: string }) => {
      const q = new URLSearchParams()
      if (params?.fromDate) q.set('fromDate', params.fromDate)
      if (params?.toDate) q.set('toDate', params.toDate)
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: any }>(`/reports/milk-sales${qStr}`)
      return res.data
    },
    getCashBankBook: async (params?: { fromDate?: string; toDate?: string }) => {
      const q = new URLSearchParams()
      if (params?.fromDate) q.set('fromDate', params.fromDate)
      if (params?.toDate) q.set('toDate', params.toDate)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: any }>(`/reports/cash-bank-book${qStr}`)
      return res.data
    },
    addCashBankEntry: async (payload: {
      entryDate?: string
      entryType: string
      paymentChannel: 'CASH' | 'ONLINE' | 'BANK_TRANSFER' | 'UPI' | 'CHEQUE'
      direction: 'INFLOW' | 'OUTFLOW'
      amount: number
      paymentReference?: string
      counterpartyName?: string
      description: string
      idempotencyKey?: string
    }) => {
      const res = await apiRequest<{ success: boolean; data: any }>('/reports/cash-bank-book', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      return res.data
    },
    getFarmerOutstanding: async (centerId?: string) => {
      const q = centerId && centerId !== 'ALL' ? `?centerId=${encodeURIComponent(centerId)}` : ''
      const res = await apiRequest<{ success: boolean; data: any }>(`/reports/farmer-outstanding${q}`)
      return res.data
    },
    getStaffActivity: async (centerId?: string) => {
      const q = centerId && centerId !== 'ALL' ? `?centerId=${encodeURIComponent(centerId)}` : ''
      const res = await apiRequest<{ success: boolean; data: any }>(`/reports/staff-activity${q}`)
      return res.data
    },
    getDeviceHealth: async (centerId?: string) => {
      const q = centerId && centerId !== 'ALL' ? `?centerId=${encodeURIComponent(centerId)}` : ''
      const res = await apiRequest<{ success: boolean; data: any }>(`/reports/device-health${q}`)
      return res.data
    },
    downloadReportFile: async (endpoint: string, filename: string) => {
      await downloadAuthenticatedBlob(endpoint, filename, 'download')
    },
  },

  // Primary Dairy Admin Activation
  activation: {
    validateToken: async (token: string) => {
      const baseUrl = getApiBaseUrl()
      const res = await fetch(`${baseUrl}/dairies/invitations/validate?token=${encodeURIComponent(token)}`)
      const data = await res.json().catch(() => null)
      if (res.ok && data) {
        return data
      }
      if (res.status === 400 && data) {
        return data
      }
      throw new Error(data?.error || 'This activation link is invalid or unavailable.')
    },
    requestOtp: async (token: string) => {
      const baseUrl = getApiBaseUrl()
      const res = await fetch(`${baseUrl}/dairies/invitations/otp/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      })
      const data = await res.json().catch(() => null)
      if (res.ok && data?.success) {
        return data
      }
      throw new Error(data?.error || data?.message || 'Failed to dispatch activation OTP.')
    },
    activate: async (token: string, otp: string, confirmed: boolean = true) => {
      const baseUrl = getApiBaseUrl()
      const res = await fetch(`${baseUrl}/dairies/invitations/activate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, otp, confirmed }),
      })
      const data = await res.json().catch(() => null)
      if (res.ok && (data?.success || data?.data)) {
        return data?.data || data
      }
      throw new Error(data?.error || data?.message || 'Failed to activate Primary Dairy Admin account.')
    },
  },

  // Dairy Admin Realtime Dashboard & Station Monitoring (Prompt 6)
  dairyAdmin: {
    getMetrics: async (params?: {
      centerId?: string
      businessDate?: string
      fromDate?: string
      toDate?: string
      shift?: string
      milkCategory?: string
      transactionStatus?: string
    }): Promise<DairyAdminMetrics> => {
      const q = new URLSearchParams()
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.businessDate) q.set('businessDate', params.businessDate)
      if (params?.fromDate) q.set('fromDate', params.fromDate)
      if (params?.toDate) q.set('toDate', params.toDate)
      if (params?.shift && params.shift !== 'ALL') q.set('shift', params.shift)
      if (params?.milkCategory && params.milkCategory !== 'ALL') q.set('milkCategory', params.milkCategory)
      if (params?.transactionStatus && params.transactionStatus !== 'COMPLETED') q.set('transactionStatus', params.transactionStatus)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: DairyAdminMetrics }>(`/dairy-admin/metrics${qStr}`)
      return res.data
    },

    getCentersMetrics: async (params?: {
      centerId?: string
      businessDate?: string
      fromDate?: string
      toDate?: string
      shift?: string
      milkCategory?: string
      transactionStatus?: string
    }): Promise<CenterLiveMetric[]> => {
      const q = new URLSearchParams()
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.businessDate) q.set('businessDate', params.businessDate)
      if (params?.fromDate) q.set('fromDate', params.fromDate)
      if (params?.toDate) q.set('toDate', params.toDate)
      if (params?.shift && params.shift !== 'ALL') q.set('shift', params.shift)
      if (params?.milkCategory && params.milkCategory !== 'ALL') q.set('milkCategory', params.milkCategory)
      if (params?.transactionStatus && params.transactionStatus !== 'COMPLETED') q.set('transactionStatus', params.transactionStatus)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: CenterLiveMetric[] }>(`/dairy-admin/centers/metrics${qStr}`)
      return Array.isArray(res.data) ? res.data : []
    },

    getCollectionsFeed: async (params?: {
      centerId?: string
      businessDate?: string
      fromDate?: string
      toDate?: string
      shift?: string
      milkCategory?: string
      transactionStatus?: string
      search?: string
      limit?: number
    }): Promise<LiveCollectionFeedItem[]> => {
      const q = new URLSearchParams()
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.businessDate) q.set('businessDate', params.businessDate)
      if (params?.fromDate) q.set('fromDate', params.fromDate)
      if (params?.toDate) q.set('toDate', params.toDate)
      if (params?.shift && params.shift !== 'ALL') q.set('shift', params.shift)
      if (params?.milkCategory && params.milkCategory !== 'ALL') q.set('milkCategory', params.milkCategory)
      if (params?.transactionStatus) q.set('transactionStatus', params.transactionStatus)
      if (params?.search) q.set('search', params.search)
      if (params?.limit) q.set('limit', String(params.limit))
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: LiveCollectionFeedItem[] }>(`/dairy-admin/collections/feed${qStr}`)
      return Array.isArray(res.data) ? res.data : []
    },

    getSessions: async (params?: { centerId?: string; businessDate?: string; shift?: string }): Promise<SessionMonitoringItem[]> => {
      const q = new URLSearchParams()
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.businessDate) q.set('businessDate', params.businessDate)
      if (params?.shift && params.shift !== 'ALL') q.set('shift', params.shift)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: SessionMonitoringItem[] }>(`/dairy-admin/sessions${qStr}`)
      return Array.isArray(res.data) ? res.data : []
    },

    getParticipation: async (params?: {
      centerId?: string
      businessDate?: string
      fromDate?: string
      toDate?: string
      shift?: string
      milkCategory?: string
      transactionStatus?: string
      includeCustomers?: boolean
    }) => {
      const q = new URLSearchParams()
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.businessDate) q.set('businessDate', params.businessDate)
      if (params?.fromDate) q.set('fromDate', params.fromDate)
      if (params?.toDate) q.set('toDate', params.toDate)
      if (params?.shift && params.shift !== 'ALL') q.set('shift', params.shift)
      if (params?.milkCategory && params.milkCategory !== 'ALL') q.set('milkCategory', params.milkCategory)
      if (params?.transactionStatus && params.transactionStatus !== 'COMPLETED') q.set('transactionStatus', params.transactionStatus)
      if (params?.includeCustomers === false) q.set('includeCustomers', 'false')
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: import('@/types').CustomerParticipationSummary }>(
        `/dairy-admin/participation${qStr}`
      )
      return res.data
    },

    getStations: async (centerId?: string): Promise<StationMonitoringItem[]> => {
      const q = new URLSearchParams()
      if (centerId && centerId !== 'ALL') q.set('centerId', centerId)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: StationMonitoringItem[] }>(`/dairy-admin/stations${qStr}`)
      return Array.isArray(res.data) ? res.data : []
    },

    blockStation: async (deviceId: string, reason?: string): Promise<{ success: boolean; message: string }> => {
      return apiRequest(`/dairy-admin/stations/${encodeURIComponent(deviceId)}/block`, {
        method: 'POST',
        body: JSON.stringify({ reason: reason || 'Blocked by Dairy Admin' }),
      })
    },

    unblockStation: async (deviceId: string): Promise<{ success: boolean; message: string }> => {
      return apiRequest(`/dairy-admin/stations/${encodeURIComponent(deviceId)}/unblock`, {
        method: 'POST',
      })
    },

    getSseTicket: async (): Promise<{ ticket: string; expiresInSeconds: number }> => {
      const res = await apiRequest<{ success: boolean; data: { ticket: string; expiresInSeconds: number } }>(
        '/dairy-admin/events/ticket',
        { method: 'POST' }
      )
      return res.data
    },
  },

  advances: {
    list: async (params?: { customerId?: string; centerId?: string; status?: string; search?: string }) => {
      const q = new URLSearchParams()
      if (params?.customerId) q.set('customerId', params.customerId)
      if (params?.centerId) q.set('centerId', params.centerId)
      if (params?.status && params.status !== 'ALL') q.set('status', params.status)
      if (params?.search) q.set('search', params.search)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: any[] }>(`/ledger/advances${qStr}`)
      return Array.isArray(res.data) ? res.data : []
    },
    getDetail: async (advanceId: string) => {
      const res = await apiRequest<{ success: boolean; data: { advance: any; recoveries: any[] } }>(
        `/ledger/advances/${encodeURIComponent(advanceId)}`
      )
      return res.data
    },
    getReport: async (centerId?: string) => {
      const q = centerId ? `?centerId=${encodeURIComponent(centerId)}` : ''
      const res = await apiRequest<{ success: boolean; data: any }>(`/ledger/advances/report${q}`)
      return res.data
    },
    request: async (payload: {
      customerId: string
      centerId?: string
      requestedAmount: number
      reason: string
      recoveryType: 'MONTHLY_BILL_DEDUCTION' | 'INSTALLMENTS' | 'MANUAL'
      installmentCount?: number
      advanceDate?: string
      idempotencyKey?: string
    }) => {
      const res = await apiRequest<{ success: boolean; data: any }>('/ledger/advances/request', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      return res.data
    },
    approve: async (
      advanceId: string,
      payload: {
        approvedAmount?: number
        disburseImmediately?: boolean
        disbursementChannel?: 'CASH' | 'BANK_TRANSFER' | 'UPI' | 'CHEQUE'
        disbursementReference?: string
      }
    ) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/ledger/advances/${encodeURIComponent(advanceId)}/approve`,
        { method: 'POST', body: JSON.stringify(payload) }
      )
      return res.data
    },
    reject: async (advanceId: string, rejectionReason: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/ledger/advances/${encodeURIComponent(advanceId)}/reject`,
        { method: 'POST', body: JSON.stringify({ rejectionReason }) }
      )
      return res.data
    },
    disburse: async (
      advanceId: string,
      payload: {
        disbursementChannel?: 'CASH' | 'BANK_TRANSFER' | 'UPI' | 'CHEQUE'
        disbursementReference?: string
        advanceDate?: string
        idempotencyKey?: string
      }
    ) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/ledger/advances/${encodeURIComponent(advanceId)}/disburse`,
        { method: 'POST', body: JSON.stringify(payload) }
      )
      return res.data
    },
    recover: async (
      advanceId: string,
      payload: {
        amount: number
        recoveryMode: 'BILL_DEDUCTION' | 'MANUAL_CASH' | 'MANUAL_ONLINE' | 'LEDGER_OFFSET'
        referenceNumber?: string
        notes?: string
        idempotencyKey: string
      }
    ) => {
      return apiRequest<{ success: boolean; isIdempotentReplay?: boolean; data: any; recovery: any }>(
        `/ledger/advances/${encodeURIComponent(advanceId)}/recover`,
        { method: 'POST', body: JSON.stringify(payload) }
      )
    },
  },

  milkSales: {
    getSalesRates: async () => {
      const res = await apiRequest<{ success: boolean; data: any[] }>('/sales/rates')
      return Array.isArray(res.data) ? res.data : []
    },
    upsertSalesRate: async (payload: { milkCategory: 'COW' | 'BUFFALO'; ratePerLiter: number }) => {
      const res = await apiRequest<{ success: boolean; data: any }>('/sales/rates', {
        method: 'POST',
        body: JSON.stringify({ ...payload, pricingMode: 'FLAT_PER_LITER' }),
      })
      return res.data
    },
    listRetail: async (params?: { date?: string; paymentMode?: string }) => {
      const q = new URLSearchParams()
      if (params?.date) q.set('date', params.date)
      if (params?.paymentMode && params.paymentMode !== 'ALL') q.set('paymentMode', params.paymentMode)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: any[] }>(`/sales/retail${qStr}`)
      return Array.isArray(res.data) ? res.data : []
    },
    createRetail: async (payload: {
      idempotencyKey: string
      customerId?: string | null
      buyerName?: string
      buyerPhone?: string
      milkCategory: 'COW' | 'BUFFALO'
      quantityLiters: number
      fatPercentage?: number
      snfPercentage?: number
      ratePerLiter?: number
      paymentMode: 'CASH' | 'ONLINE' | 'BANK_TRANSFER' | 'CREDIT_LEDGER'
      paymentReference?: string
      businessDate?: string
      shift?: 'MORNING' | 'EVENING'
      notes?: string
      sourceTankId?: string | null
      sourceBatchId?: string | null
      stockBypassReason?: string | null
    }) => {
      const res = await apiRequest<{ success: boolean; data: any }>('/sales/retail', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      return res.data
    },
    cancelRetail: async (
      saleId: string,
      payload: { reason: string; refundMode?: 'CASH' | 'ONLINE' | 'BANK_TRANSFER' | 'LEDGER_CREDIT'; idempotencyKey: string }
    ) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/sales/retail/${encodeURIComponent(saleId)}/cancel`,
        { method: 'POST', body: JSON.stringify(payload) }
      )
      return res.data
    },
    recordRetailPayment: async (
      saleId: string,
      payload: { amount: number; paymentMode: 'CASH' | 'ONLINE' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE'; paymentReference?: string; idempotencyKey: string }
    ) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/sales/retail/${encodeURIComponent(saleId)}/payments`,
        { method: 'POST', body: JSON.stringify(payload) }
      )
      return res.data
    },
    returnRetail: async (
      saleId: string,
      payload: {
        returnQuantityLiters: number
        reason: string
        refundMode: 'CASH' | 'ONLINE' | 'BANK_TRANSFER' | 'LEDGER_CREDIT'
        idempotencyKey: string
      }
    ) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/sales/retail/${encodeURIComponent(saleId)}/return`,
        { method: 'POST', body: JSON.stringify(payload) }
      )
      return res.data
    },
    listBulkBuyers: async () => {
      const res = await apiRequest<{ success: boolean; data: any[] }>('/sales/bulk-buyers')
      return Array.isArray(res.data) ? res.data : []
    },
    createBulkBuyer: async (payload: {
      buyerCode?: string
      name: string
      buyerType: 'MILK_PLANT' | 'MILK_UNION' | 'BULK_BUYER' | 'INSTITUTIONAL'
      contactPerson?: string
      phoneNumber?: string
      address?: string
      gstNumber?: string
      defaultCowRate?: number
      defaultBuffaloRate?: number
      defaultMixedRate?: number
    }) => {
      const res = await apiRequest<{ success: boolean; data: any }>('/sales/bulk-buyers', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      return res.data
    },
    updateBulkBuyer: async (buyerId: string, payload: Record<string, any>) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/sales/bulk-buyers/${encodeURIComponent(buyerId)}`,
        { method: 'PATCH', body: JSON.stringify(payload) }
      )
      return res.data
    },
    deactivateBulkBuyer: async (buyerId: string, payload: { isActive: boolean; reason: string }) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/sales/bulk-buyers/${encodeURIComponent(buyerId)}/deactivate`,
        { method: 'POST', body: JSON.stringify(payload) }
      )
      return res.data
    },
    addBulkBuyerRate: async (buyerId: string, payload: { milkCategory: 'COW' | 'BUFFALO' | 'MIXED'; agreedRatePerLiter: number; effectiveFrom: string; effectiveTo?: string | null; agreementReference?: string | null }) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/sales/bulk-buyers/${encodeURIComponent(buyerId)}/rates`,
        { method: 'POST', body: JSON.stringify(payload) }
      )
      return res.data
    },
    getBulkBuyerLedger: async (buyerId: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/sales/bulk-buyers/${encodeURIComponent(buyerId)}/ledger`
      )
      return res.data
    },
    listBulkDispatches: async (params?: { status?: string; buyerId?: string }) => {
      const q = new URLSearchParams()
      if (params?.status && params.status !== 'ALL') q.set('status', params.status)
      if (params?.buyerId) q.set('buyerId', params.buyerId)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: any[] }>(`/sales/bulk-dispatch${qStr}`)
      return Array.isArray(res.data) ? res.data : []
    },
    getBulkDispatchDetail: async (dispatchId: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/sales/bulk-dispatch/${encodeURIComponent(dispatchId)}`
      )
      return res.data
    },
    createBulkDispatch: async (payload: {
      idempotencyKey: string
      buyerId: string
      dispatchDate?: string
      dispatchTime?: string
      shift?: 'MORNING' | 'EVENING'
      milkCategory: 'COW' | 'BUFFALO' | 'MIXED'
      dispatchedQuantityLiters: number
      fatPercentage?: number
      snfPercentage?: number
      ratePerLiter: number
      tankerNumber?: string
      driverName?: string
      driverPhone?: string
      sealNumber?: string
      notes?: string
      sourceTankId?: string | null
      sourceBatchId?: string | null
      stockBypassReason?: string | null
    }) => {
      const res = await apiRequest<{ success: boolean; data: any }>('/sales/bulk-dispatch', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      return res.data
    },
    cancelBulkDispatch: async (dispatchId: string, payload: { reason: string; idempotencyKey?: string }) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/sales/bulk-dispatch/${encodeURIComponent(dispatchId)}/cancel`,
        { method: 'POST', body: JSON.stringify(payload) }
      )
      return res.data
    },
    receiveBulkDispatch: async (
      dispatchId: string,
      payload: {
        acceptedQuantityLiters: number
        rejectedQuantityLiters: number
        shortageLiters?: number
        deductionAdjustmentAmount: number
        acceptedFatPercentage?: number
        acceptedSnfPercentage?: number
        acceptedClrDensity?: number
        rejectionNotes?: string
      }
    ) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/sales/bulk-dispatch/${encodeURIComponent(dispatchId)}/receive`,
        { method: 'POST', body: JSON.stringify(payload) }
      )
      return res.data
    },
    settleBulkDispatch: async (
      dispatchId: string,
      payload: {
        amount: number
        paymentChannel: 'CASH' | 'ONLINE' | 'BANK_TRANSFER' | 'CHEQUE' | 'UPI'
        paymentReference: string
        settlementDate?: string
        notes?: string
        idempotencyKey: string
      }
    ) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/sales/bulk-dispatch/${encodeURIComponent(dispatchId)}/settle`,
        { method: 'POST', body: JSON.stringify(payload) }
      )
      return res.data
    },
  },

  bonus: {
    listMyStatements: async (customerId?: string) => {
      const q = customerId ? `?customerId=${encodeURIComponent(customerId)}` : ''
      const res = await apiRequest<{ success: boolean; data: any[] }>(`/bonus/my${q}`)
      return Array.isArray(res.data) ? res.data : []
    },
    getMyStatementDetail: async (allocationId: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(`/bonus/my/${encodeURIComponent(allocationId)}`)
      return res.data
    },
    downloadStatementPdf: async (allocationId: string, schemeCode?: string) => {
      await downloadAuthenticatedBlob(
        `/bonus/my/${encodeURIComponent(allocationId)}/pdf`,
        `DFarm-Bonus-Statement-${schemeCode || allocationId}.pdf`,
        'download'
      )
    },
    listPeriods: async (financialYear?: string) => {
      const q = financialYear ? `?financialYear=${encodeURIComponent(financialYear)}` : ''
      const res = await apiRequest<{ success: boolean; data: any[] }>(`/bonus/periods${q}`)
      return Array.isArray(res.data) ? res.data : []
    },
    createPeriod: async (payload: {
      periodCode?: string
      name: string
      periodType: 'ANNUAL' | 'HALF_YEARLY' | 'QUARTERLY' | 'CUSTOM'
      financialYear: string
      startDate: string
      endDate: string
    }) => {
      const res = await apiRequest<{ success: boolean; data: any }>('/bonus/periods', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      return res.data
    },
    closePeriod: async (periodId: string, closureNotes?: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/bonus/periods/${encodeURIComponent(periodId)}/close`,
        { method: 'POST', body: JSON.stringify({ closureNotes: closureNotes || undefined }) }
      )
      return res.data
    },
    reopenPeriod: async (periodId: string, reason: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/bonus/periods/${encodeURIComponent(periodId)}/reopen`,
        { method: 'POST', body: JSON.stringify({ reason }) }
      )
      return res.data
    },
    getSummary: async (filters?: { financialYear?: string; periodId?: string; centerId?: string }) => {
      const q = new URLSearchParams()
      if (filters?.financialYear) q.set('financialYear', filters.financialYear)
      if (filters?.periodId) q.set('periodId', filters.periodId)
      if (filters?.centerId) q.set('centerId', filters.centerId)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: any }>(`/bonus/reports/summary${qStr}`)
      return res.data
    },
    listFailures: async (schemeId?: string) => {
      const endpoint = schemeId
        ? `/bonus/schemes/${encodeURIComponent(schemeId)}/failures`
        : '/bonus/failures'
      const res = await apiRequest<{ success: boolean; data: any[] }>(endpoint)
      return Array.isArray(res.data) ? res.data : []
    },
    listSchemes: async (params?: string | { financialYear?: string; periodId?: string; status?: string; centerId?: string }) => {
      const filters = typeof params === 'string' ? { financialYear: params } : params
      const q = new URLSearchParams()
      if (filters?.financialYear) q.set('financialYear', filters.financialYear)
      if (filters?.periodId) q.set('periodId', filters.periodId)
      if (filters?.status && filters.status !== 'ALL') q.set('status', filters.status)
      if (filters?.centerId) q.set('centerId', filters.centerId)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: any[] }>(`/bonus/schemes${qStr}`)
      return Array.isArray(res.data) ? res.data : []
    },
    createScheme: async (payload: {
      periodId?: string | null
      centerId?: string | null
      name: string
      schemeType?: 'ANNUAL_BONUS' | 'INCENTIVE' | 'FESTIVAL_BONUS' | 'QUALITY_INCENTIVE'
      periodType?: 'ANNUAL' | 'HALF_YEARLY' | 'QUARTERLY' | 'CUSTOM'
      description?: string | null
      financialYear: string
      startDate: string
      endDate: string
      milkCategoryFilter: 'ALL' | 'COW' | 'BUFFALO'
      calculationModel: 'FIXED_AMOUNT' | 'PER_LITER' | 'QUALITY_BASED' | 'HYBRID'
      ledgerTransactionType?: 'CUSTOMER_INCENTIVE_CREDIT' | 'ANNUAL_BONUS_CREDIT'
      fixedAmountPerFarmer?: number
      ratePerLiter?: number
      minAvgFat?: number | null
      minAvgSnf?: number | null
      qualityBonusPerLiter?: number
      bonusPercentage?: number
      maxBonusPerFarmer?: number | null
      minCollectionLiters?: number
      minActiveDays?: number
      minCollectionCount?: number
      qualityGateMode?: 'COMPONENT_ONLY' | 'FULL_SCHEME_GATE'
      missingMeasurementPolicy?: 'REJECT_IF_REQUIRED' | 'REQUIRE_ALL_MEASUREMENTS'
      cowRatePerLiter?: number | null
      buffaloRatePerLiter?: number | null
      cowQualityBonusPerLiter?: number | null
      buffaloQualityBonusPerLiter?: number | null
      cowMinAvgFat?: number | null
      buffaloMinAvgFat?: number | null
      cowMinAvgSnf?: number | null
      buffaloMinAvgSnf?: number | null
      eligibilityRules?: any[]
      autoCalculate?: boolean
      idempotencyKey?: string
    }) => {
      const res = await apiRequest<{ success: boolean; data: any }>('/bonus/schemes', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      return res.data
    },
    updateScheme: async (schemeId: string, payload: Record<string, any>) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/bonus/schemes/${encodeURIComponent(schemeId)}`,
        { method: 'PUT', body: JSON.stringify(payload) }
      )
      return res.data
    },
    createNewVersion: async (schemeId: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/bonus/schemes/${encodeURIComponent(schemeId)}/version`,
        { method: 'POST' }
      )
      return res.data
    },
    getDetail: async (schemeId: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(`/bonus/schemes/${encodeURIComponent(schemeId)}`)
      return res.data
    },
    calculate: async (schemeId: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/bonus/schemes/${encodeURIComponent(schemeId)}/calculate`,
        { method: 'POST' }
      )
      return res.data
    },
    recalculate: async (schemeId: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/bonus/schemes/${encodeURIComponent(schemeId)}/recalculate`,
        { method: 'POST' }
      )
      return res.data
    },
    verifyAllocationSnapshot: async (schemeId: string, allocationId: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/bonus/schemes/${encodeURIComponent(schemeId)}/allocations/${encodeURIComponent(allocationId)}/reproduce`
      )
      return res.data
    },
    adjustAllocation: async (schemeId: string, allocationId: string, adjustedAmount: number, reason: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/bonus/schemes/${encodeURIComponent(schemeId)}/allocations/${encodeURIComponent(allocationId)}`,
        { method: 'PUT', body: JSON.stringify({ adjustedAmount, reason }) }
      )
      return res.data
    },
    submit: async (schemeId: string, reviewNotes?: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/bonus/schemes/${encodeURIComponent(schemeId)}/review`,
        { method: 'POST', body: JSON.stringify({ reviewNotes }) }
      )
      return res.data
    },
    review: async (schemeId: string, reviewNotes?: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/bonus/schemes/${encodeURIComponent(schemeId)}/review`,
        { method: 'POST', body: JSON.stringify({ reviewNotes }) }
      )
      return res.data
    },
    approve: async (
      schemeId: string,
      payload?: { approvalNotes?: string; makerCheckerOverrideReason?: string }
    ) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/bonus/schemes/${encodeURIComponent(schemeId)}/approve`,
        { method: 'POST', body: JSON.stringify(payload || {}) }
      )
      return res.data
    },
    reject: async (schemeId: string, reason: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/bonus/schemes/${encodeURIComponent(schemeId)}/reject`,
        { method: 'POST', body: JSON.stringify({ reason }) }
      )
      return res.data
    },
    cancel: async (schemeId: string, reason: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/bonus/schemes/${encodeURIComponent(schemeId)}/cancel`,
        { method: 'POST', body: JSON.stringify({ reason }) }
      )
      return res.data
    },
    post: async (
      schemeId: string,
      payload?: { idempotencyKey?: string; retryFailedOnly?: boolean }
    ) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/bonus/schemes/${encodeURIComponent(schemeId)}/post`,
        { method: 'POST', body: JSON.stringify(payload || {}) }
      )
      return res.data
    },
    reverse: async (schemeId: string, reason: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/bonus/schemes/${encodeURIComponent(schemeId)}/reverse`,
        { method: 'POST', body: JSON.stringify({ reason }) }
      )
      return res.data
    },
    reverseAllocation: async (schemeId: string, allocationId: string, reason: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/bonus/schemes/${encodeURIComponent(schemeId)}/allocations/${encodeURIComponent(allocationId)}/reverse`,
        { method: 'POST', body: JSON.stringify({ reason }) }
      )
      return res.data
    },
  },

  support: {
    listKb: async (params?: { category?: string; search?: string }) => {
      const q = new URLSearchParams()
      if (params?.category && params.category !== 'ALL') q.set('category', params.category)
      if (params?.search) q.set('search', params.search)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: any[] }>(`/support/kb${qStr}`)
      return Array.isArray(res.data) ? res.data : []
    },
    createKb: async (payload: {
      category: string
      subcategory?: string
      title: string
      titleMr?: string
      body: string
      bodyMr?: string
      tags?: string[]
    }) => {
      const res = await apiRequest<{ success: boolean; data: any }>('/support/kb', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      return res.data
    },
    getSla: async () => {
      const res = await apiRequest<{ success: boolean; data: any[] }>('/support/sla')
      return Array.isArray(res.data) ? res.data : []
    },
    updateSla: async (payload: {
      priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'
      firstResponseMinutes: number
      resolutionMinutes: number
      escalationMinutes: number
      autoEscalateEnabled?: boolean
      warningThresholdPercent?: number
      pauseOnWaitingCustomer?: boolean
    }) => {
      const res = await apiRequest<{ success: boolean; data: any[] }>('/support/sla', {
        method: 'PUT',
        body: JSON.stringify(payload),
      })
      return res.data
    },
    evaluateSla: async () => {
      const res = await apiRequest<{ success: boolean; data: { warningsRecorded: number; breachesRecorded: number } }>(
        '/support/sla/evaluate',
        { method: 'POST', body: JSON.stringify({}) }
      )
      return res.data
    },
    getAnalytics: async (params?: { centerId?: string; fromDate?: string; toDate?: string }) => {
      const q = new URLSearchParams()
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.fromDate) q.set('fromDate', params.fromDate)
      if (params?.toDate) q.set('toDate', params.toDate)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: any }>(`/support/reports/sla${qStr}`)
      return res.data
    },
    listNotifications: async () => {
      const res = await apiRequest<{ success: boolean; data: any[] }>('/support/notifications')
      return Array.isArray(res.data) ? res.data : []
    },
    listTickets: async (params?: {
      status?: string
      category?: string
      priority?: string
      centerId?: string
      assignedToMe?: boolean
      unassigned?: boolean
      escalated?: boolean
      slaBreached?: boolean
      search?: string
    }) => {
      const q = new URLSearchParams()
      if (params?.status && params.status !== 'ALL') q.set('status', params.status)
      if (params?.category && params.category !== 'ALL') q.set('category', params.category)
      if (params?.priority && params.priority !== 'ALL') q.set('priority', params.priority)
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.assignedToMe) q.set('assignedToMe', 'true')
      if (params?.unassigned) q.set('unassigned', 'true')
      if (params?.escalated) q.set('escalated', 'true')
      if (params?.slaBreached) q.set('slaBreached', 'true')
      if (params?.search) q.set('search', params.search)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: any[] }>(`/support/tickets${qStr}`)
      return Array.isArray(res.data) ? res.data : []
    },
    createTicket: async (payload: {
      centerId?: string
      category: string
      subcategory?: string
      priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'
      subject: string
      description: string
      attachmentNames?: string[]
    }) => {
      const res = await apiRequest<{ success: boolean; data: any }>('/support/tickets', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      return res.data
    },
    getTicketDetail: async (ticketId: string) => {
      const res = await apiRequest<{
        success: boolean
        data: { ticket: any; comments: any[]; messages: any[]; attachments: any[]; history: any[] }
      }>(`/support/tickets/${encodeURIComponent(ticketId)}`)
      return res.data
    },
    addComment: async (
      ticketId: string,
      payload: {
        message: string
        isInternalNote?: boolean
        visibilityScope?: 'PUBLIC' | 'INTERNAL_DAIRY' | 'PLATFORM_SHARED'
        attachmentNames?: string[]
      }
    ) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/support/tickets/${encodeURIComponent(ticketId)}/comments`,
        { method: 'POST', body: JSON.stringify(payload) }
      )
      return res.data
    },
    uploadAttachment: async (
      ticketId: string,
      payload: {
        commentId?: string
        filename: string
        mimeType: string
        contentBase64: string
        isInternalOnly?: boolean
      }
    ) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/support/tickets/${encodeURIComponent(ticketId)}/attachments`,
        { method: 'POST', body: JSON.stringify(payload) }
      )
      return res.data
    },
    downloadAttachment: async (ticketId: string, attachmentId: string, filename: string) => {
      await downloadAuthenticatedBlob(
        `/support/tickets/${encodeURIComponent(ticketId)}/attachments/${encodeURIComponent(attachmentId)}/download`,
        filename,
        'download'
      )
    },
    updateWorkflow: async (
      ticketId: string,
      payload: {
        status?: string
        priority?: string
        assignedToUserId?: string | null
        assignedToName?: string | null
        escalate?: boolean
        escalationTarget?: 'NONE' | 'INTERNAL' | 'PLATFORM'
        escalationReason?: string
        resolutionSummary?: string
        reason?: string
      }
    ) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/support/tickets/${encodeURIComponent(ticketId)}`,
        { method: 'PATCH', body: JSON.stringify(payload) }
      )
      return res.data
    },
    reopenTicket: async (ticketId: string, reason: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/support/tickets/${encodeURIComponent(ticketId)}/reopen`,
        { method: 'POST', body: JSON.stringify({ reason }) }
      )
      return res.data
    },
    closeTicket: async (ticketId: string, reason?: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/support/tickets/${encodeURIComponent(ticketId)}/close`,
        { method: 'POST', body: JSON.stringify({ reason }) }
      )
      return res.data
    },
  },

  // D2 — Employee HR, Attendance, Salary & Payroll
  hr: {
    getAccessibleCenters: async (): Promise<{ id: string; code: string; name: string }[]> => {
      try {
        const res = await apiRequest<{ success: boolean; data: { id: string; code: string; name: string }[] }>('/staff/centers')
        return Array.isArray(res.data) ? res.data : []
      } catch (err: any) {
        if (err?.status === 403 || err?.status === 404) {
          const authCenters = await apiRequest<{ success: boolean; data: { id: string; code: string; name: string }[] }>('/auth/centers')
          return Array.isArray(authCenters.data) ? authCenters.data : []
        }
        throw err
      }
    },
    listEmployees: async (filters?: {
      centerId?: string
      department?: string
      status?: string
      search?: string
      limit?: number
      offset?: number
    }): Promise<{ employees: HrEmployee[]; total: number }> => {
      const params = new URLSearchParams()
      if (filters?.centerId) params.set('centerId', filters.centerId)
      if (filters?.department) params.set('department', filters.department)
      if (filters?.status) params.set('status', filters.status)
      if (filters?.search) params.set('search', filters.search)
      if (filters?.limit) params.set('limit', String(filters.limit))
      if (filters?.offset !== undefined) params.set('offset', String(filters.offset))
      const qs = params.toString()
      const res = await apiRequest<{ success: boolean; data: { employees: HrEmployee[]; total: number } }>(
        `/employees${qs ? `?${qs}` : ''}`
      )
      return res.data || { employees: [], total: 0 }
    },
    getEmployee: async (id: string): Promise<HrEmployee> => {
      const res = await apiRequest<{ success: boolean; data: HrEmployee }>(`/employees/${encodeURIComponent(id)}`)
      return res.data
    },
    createEmployee: async (payload: Record<string, any>): Promise<HrEmployee> => {
      const res = await apiRequest<{ success: boolean; data: HrEmployee }>('/employees', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      return res.data
    },
    updateEmployee: async (id: string, payload: Record<string, any>): Promise<HrEmployee> => {
      const res = await apiRequest<{ success: boolean; data: HrEmployee }>(`/employees/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      })
      return res.data
    },
    archiveEmployee: async (id: string, reason?: string): Promise<HrEmployee> => {
      const res = await apiRequest<{ success: boolean; data: HrEmployee }>(`/employees/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        body: JSON.stringify({ reason }),
      })
      return res.data
    },
    assignEmployeeCenter: async (id: string, centerId: string, isPrimary: boolean): Promise<void> => {
      await apiRequest(`/employees/${encodeURIComponent(id)}/centers`, {
        method: 'POST',
        body: JSON.stringify({ centerId, isPrimary }),
      })
    },
    getSalaryStructure: async (employeeId: string): Promise<HrSalaryStructure | null> => {
      const res = await apiRequest<{ success: boolean; data: HrSalaryStructure | null }>(
        `/employees/${encodeURIComponent(employeeId)}/salary-structure`
      )
      return res.data ?? null
    },
    getSalaryHistory: async (employeeId: string): Promise<HrSalaryStructure[]> => {
      const res = await apiRequest<{ success: boolean; data: HrSalaryStructure[] }>(
        `/employees/${encodeURIComponent(employeeId)}/salary-history`
      )
      return Array.isArray(res.data) ? res.data : []
    },
    createSalaryStructure: async (employeeId: string, payload: Record<string, any>): Promise<HrSalaryStructure> => {
      const res = await apiRequest<{ success: boolean; data: HrSalaryStructure }>(
        `/employees/${encodeURIComponent(employeeId)}/salary-structure`,
        {
          method: 'POST',
          body: JSON.stringify({ ...payload, employeeId }),
        }
      )
      return res.data
    },
    listAdvances: async (filters?: { employeeId?: string; status?: string }): Promise<HrAdvance[]> => {
      const params = new URLSearchParams()
      if (filters?.employeeId) params.set('employeeId', filters.employeeId)
      if (filters?.status) params.set('status', filters.status)
      const qs = params.toString()
      const res = await apiRequest<{ success: boolean; data: HrAdvance[] }>(`/employees/advances${qs ? `?${qs}` : ''}`)
      return Array.isArray(res.data) ? res.data : []
    },
    requestAdvance: async (employeeId: string, payload: Record<string, any>): Promise<HrAdvance> => {
      const res = await apiRequest<{ success: boolean; data: HrAdvance }>(
        `/employees/${encodeURIComponent(employeeId)}/advances`,
        {
          method: 'POST',
          body: JSON.stringify({ ...payload, employeeId }),
        }
      )
      return res.data
    },
    approveAdvance: async (
      advanceId: string,
      payload: { action: 'APPROVE' | 'REJECT'; notes?: string }
    ): Promise<HrAdvance> => {
      const res = await apiRequest<{ success: boolean; data: HrAdvance }>(
        `/employees/advances/${encodeURIComponent(advanceId)}/approve`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      )
      return res.data
    },
    listShifts: async (): Promise<HrShift[]> => {
      const res = await apiRequest<{ success: boolean; data: HrShift[] }>('/attendance/shifts')
      return Array.isArray(res.data) ? res.data : []
    },
    createShift: async (payload: Record<string, any>): Promise<HrShift> => {
      const res = await apiRequest<{ success: boolean; data: HrShift }>('/attendance/shifts', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      return res.data
    },
    listAttendance: async (filters?: {
      centerId?: string
      employeeId?: string
      startDate?: string
      endDate?: string
      status?: string
      limit?: number
      offset?: number
    }): Promise<{ records: HrAttendanceRecord[]; total: number }> => {
      const params = new URLSearchParams()
      if (filters?.centerId) params.set('centerId', filters.centerId)
      if (filters?.employeeId) params.set('employeeId', filters.employeeId)
      if (filters?.startDate) params.set('startDate', filters.startDate)
      if (filters?.endDate) params.set('endDate', filters.endDate)
      if (filters?.status) params.set('status', filters.status)
      if (filters?.limit) params.set('limit', String(filters.limit))
      if (filters?.offset !== undefined) params.set('offset', String(filters.offset))
      const qs = params.toString()
      const res = await apiRequest<{ success: boolean; data: { records: HrAttendanceRecord[]; total: number } }>(
        `/attendance${qs ? `?${qs}` : ''}`
      )
      return res.data || { records: [], total: 0 }
    },
    recordAttendance: async (payload: Record<string, any>): Promise<HrAttendanceRecord> => {
      const res = await apiRequest<{ success: boolean; data: HrAttendanceRecord }>('/attendance', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      return res.data
    },
    correctAttendance: async (attendanceId: string, payload: Record<string, any>): Promise<HrAttendanceRecord> => {
      const res = await apiRequest<{ success: boolean; data: HrAttendanceRecord }>(
        `/attendance/${encodeURIComponent(attendanceId)}/correct`,
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        }
      )
      return res.data
    },
    listAttendanceAudits: async (attendanceId: string): Promise<HrAttendanceAudit[]> => {
      const res = await apiRequest<{ success: boolean; data: HrAttendanceAudit[] }>(
        `/attendance/${encodeURIComponent(attendanceId)}/audits`
      )
      return Array.isArray(res.data) ? res.data : []
    },
    getAttendanceReport: async (paramsObj: { centerId?: string; startDate: string; endDate: string }): Promise<any[]> => {
      const params = new URLSearchParams()
      if (paramsObj.centerId) params.set('centerId', paramsObj.centerId)
      params.set('startDate', paramsObj.startDate)
      params.set('endDate', paramsObj.endDate)
      const res = await apiRequest<{ success: boolean; data: any[] }>(`/attendance/reports/summary?${params.toString()}`)
      return Array.isArray(res.data) ? res.data : []
    },
    listLeaves: async (filters?: { employeeId?: string; status?: string }): Promise<HrLeaveRequest[]> => {
      const params = new URLSearchParams()
      if (filters?.employeeId) params.set('employeeId', filters.employeeId)
      if (filters?.status) params.set('status', filters.status)
      const qs = params.toString()
      const res = await apiRequest<{ success: boolean; data: HrLeaveRequest[] }>(
        `/attendance/leaves${qs ? `?${qs}` : ''}`
      )
      return Array.isArray(res.data) ? res.data : []
    },
    createLeave: async (payload: Record<string, any>): Promise<HrLeaveRequest> => {
      const res = await apiRequest<{ success: boolean; data: HrLeaveRequest }>('/attendance/leaves', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      return res.data
    },
    approveLeave: async (
      leaveId: string,
      payload: { status: 'APPROVED' | 'REJECTED'; rejectionReason?: string }
    ): Promise<HrLeaveRequest> => {
      const res = await apiRequest<{ success: boolean; data: HrLeaveRequest }>(
        `/attendance/leaves/${encodeURIComponent(leaveId)}/approve`,
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        }
      )
      return res.data
    },
    listPayrollRuns: async (filters?: { centerId?: string; year?: number }): Promise<HrPayrollRun[]> => {
      const params = new URLSearchParams()
      if (filters?.centerId) params.set('centerId', filters.centerId)
      if (filters?.year) params.set('year', String(filters.year))
      const qs = params.toString()
      const res = await apiRequest<{ success: boolean; data: HrPayrollRun[] }>(`/payroll${qs ? `?${qs}` : ''}`)
      return Array.isArray(res.data) ? res.data : []
    },
    initiatePayrollRun: async (payload: { year: number; month: number; centerId?: string | null; notes?: string }): Promise<HrPayrollRun> => {
      const res = await apiRequest<{ success: boolean; data: HrPayrollRun }>('/payroll', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      return res.data
    },
    calculatePayrollRun: async (runId: string): Promise<HrPayrollRun> => {
      const res = await apiRequest<{ success: boolean; data: HrPayrollRun }>(
        `/payroll/${encodeURIComponent(runId)}/calculate`,
        { method: 'POST', body: JSON.stringify({}) }
      )
      return res.data
    },
    approvePayrollRun: async (
      runId: string,
      payload: { action: 'APPROVE' | 'REJECT'; notes?: string }
    ): Promise<HrPayrollRun> => {
      const res = await apiRequest<{ success: boolean; data: HrPayrollRun }>(
        `/payroll/${encodeURIComponent(runId)}/approve`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      )
      return res.data
    },
    finalizePayrollRun: async (runId: string, notes?: string): Promise<HrPayrollRun> => {
      const res = await apiRequest<{ success: boolean; data: HrPayrollRun }>(
        `/payroll/${encodeURIComponent(runId)}/finalize`,
        {
          method: 'POST',
          body: JSON.stringify({ notes }),
        }
      )
      return res.data
    },
    getPayrollRunDetails: async (runId: string): Promise<{ run: HrPayrollRun; payslips: HrPayslip[] }> => {
      const res = await apiRequest<{ success: boolean; data: { run: HrPayrollRun; payslips: HrPayslip[] } }>(
        `/payroll/${encodeURIComponent(runId)}`
      )
      return res.data
    },
    getPayslip: async (payslipId: string): Promise<HrPayslip> => {
      const res = await apiRequest<{ success: boolean; data: HrPayslip }>(`/payroll/payslips/${encodeURIComponent(payslipId)}`)
      return res.data
    },
    listPayrollAudits: async (runId: string): Promise<HrPayrollAuditLog[]> => {
      const res = await apiRequest<{ success: boolean; data: HrPayrollAuditLog[] }>(
        `/payroll/${encodeURIComponent(runId)}/audits`
      )
      return Array.isArray(res.data) ? res.data : []
    },
    recordSalaryPayment: async (payload: {
      payrollRunId: string
      payslipId: string
      employeeId: string
      amount: number
      paymentMethod: string
      transactionId?: string
      bankName?: string
      bankAccountMask?: string
      bankIfsc?: string
      notes?: string
    }): Promise<HrSalaryPayment> => {
      const res = await apiRequest<{ success: boolean; data: HrSalaryPayment }>('/payroll/payments', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      return res.data
    },
    listSalaryPayments: async (filters?: { payrollRunId?: string; employeeId?: string }): Promise<HrSalaryPayment[]> => {
      const params = new URLSearchParams()
      if (filters?.payrollRunId) params.set('payrollRunId', filters.payrollRunId)
      if (filters?.employeeId) params.set('employeeId', filters.employeeId)
      const qs = params.toString()
      const res = await apiRequest<{ success: boolean; data: HrSalaryPayment[] }>(
        `/payroll/payments${qs ? `?${qs}` : ''}`
      )
      return Array.isArray(res.data) ? res.data : []
    },
  },

  // D3 — Milk Tank/Batch Inventory & Reconciliation
  milkInventory: {
    listTanks: async (params?: { centerId?: string; unit?: string }) => {
      const q = new URLSearchParams()
      if (params?.centerId) q.set('centerId', params.centerId)
      if (params?.unit) q.set('unit', params.unit)
      const qs = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: import('@/types').MilkTankInventoryItem[] }>(
        `/milk-inventory/tanks${qs}`
      )
      return Array.isArray(res.data) ? res.data : []
    },
    createTank: async (payload: {
      centerId: string
      tankCode: string
      tankName: string
      tankType: string
      milkCategory: 'COW' | 'BUFFALO' | 'MIXED'
      measurementUnit: 'LITERS' | 'KG'
      capacityQuantity: number
    }) => {
      const res = await apiRequest<{ success: boolean; data: import('@/types').MilkTankInventoryItem }>(
        '/milk-inventory/tanks',
        { method: 'POST', body: JSON.stringify(payload) }
      )
      return res.data
    },
    receiveFromCollections: async (
      tankId: string,
      payload: {
        idempotencyKey: string
        businessDate?: string
        shiftType?: 'MORNING' | 'EVENING' | 'GENERAL'
        temperatureCelsius?: number | null
        notes?: string
      }
    ) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/milk-inventory/tanks/${encodeURIComponent(tankId)}/receive`,
        { method: 'POST', body: JSON.stringify(payload) }
      )
      return res.data
    },
    transferBetweenTanks: async (payload: {
      idempotencyKey: string
      sourceTankId: string
      destinationTankId: string
      sourceBatchId?: string | null
      quantity: number
      reason?: string
    }) => {
      const res = await apiRequest<{ success: boolean; data: any }>('/milk-inventory/transfers', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      return res.data
    },
    recordWastageOrQuality: async (payload: {
      idempotencyKey: string
      tankId: string
      batchId?: string | null
      actionType: 'WASTAGE_LOSS' | 'QUALITY_HOLD' | 'QUALITY_RELEASE' | 'QUALITY_REJECT'
      quantity: number
      reason: string
    }) => {
      const res = await apiRequest<{ success: boolean; data: any }>('/milk-inventory/wastage-quality', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      return res.data
    },
    verifyPhysicalStock: async (payload: {
      idempotencyKey: string
      tankId: string
      physicalObservedQuantity: number
      reason: string
    }) => {
      const res = await apiRequest<{ success: boolean; data: any }>('/milk-inventory/verify', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      return res.data
    },
    reverseMovement: async (movementId: string, reason: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/milk-inventory/movements/${encodeURIComponent(movementId)}/reverse`,
        { method: 'POST', body: JSON.stringify({ reason }) }
      )
      return res.data
    },
    listBatches: async (tankId?: string) => {
      const qs = tankId ? `?tankId=${encodeURIComponent(tankId)}` : ''
      const res = await apiRequest<{ success: boolean; data: import('@/types').MilkBatchInventoryItem[] }>(
        `/milk-inventory/batches${qs}`
      )
      return Array.isArray(res.data) ? res.data : []
    },
    listMovements: async (tankId?: string) => {
      const qs = tankId ? `?tankId=${encodeURIComponent(tankId)}` : ''
      const res = await apiRequest<{ success: boolean; data: import('@/types').MilkMovementInventoryItem[] }>(
        `/milk-inventory/movements${qs}`
      )
      return Array.isArray(res.data) ? res.data : []
    },
    getReconciliation: async (centerId?: string) => {
      const qs = centerId ? `?centerId=${encodeURIComponent(centerId)}` : ''
      const res = await apiRequest<{ success: boolean; data: { tanks: any[]; allReconciled: boolean } }>(
        `/milk-inventory/reconciliation${qs}`
      )
      return res.data
    },
  },

  // Milk Buyer Management (Independent of Farmer Directory / Collection)
  buyers: {
    list: async (params?: { search?: string; status?: string }) => {
      const qs = new URLSearchParams()
      if (params?.search?.trim()) qs.set('search', params.search.trim())
      if (params?.status && params.status !== 'ALL') qs.set('status', params.status)
      const query = qs.toString() ? `?${qs.toString()}` : ''
      const res = await apiRequest<{ success: boolean; count: number; data: any[] }>(
        `/customers/buyers${query}`
      )
      return Array.isArray(res.data) ? res.data : []
    },
    getById: async (buyerMembershipId: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/customers/buyers/${encodeURIComponent(buyerMembershipId)}`
      )
      return res.data
    },
    create: async (payload: { fullName: string; mobileNumber: string }) => {
      return apiRequest<{
        success: boolean
        isDuplicate: boolean
        message: string
        data: any
      }>('/customers/buyers', {
        method: 'POST',
        body: JSON.stringify({
          fullName: payload.fullName.trim(),
          mobileNumber: payload.mobileNumber.trim(),
        }),
      })
    },
    suspend: async (buyerMembershipId: string, reason?: string) => {
      return apiRequest<{ success: boolean; message: string; data: any }>(
        `/customers/buyers/${encodeURIComponent(buyerMembershipId)}/suspend`,
        {
          method: 'POST',
          body: JSON.stringify(reason ? { reason } : {}),
        }
      )
    },
    reactivate: async (buyerMembershipId: string, reason?: string) => {
      return apiRequest<{ success: boolean; message: string; data: any }>(
        `/customers/buyers/${encodeURIComponent(buyerMembershipId)}/reactivate`,
        {
          method: 'POST',
          body: JSON.stringify(reason ? { reason } : {}),
        }
      )
    },
  },

  // Dairy Store Product Management (strictly enabled when Dairy hasOwnShop = true)
  dairyStore: {
    resolveMediaUrl: (signedPath: string | null | undefined): string | null => {
      if (!signedPath) return null
      if (/^https?:\/\//i.test(signedPath)) return signedPath
      const origin = getApiBaseUrl().replace(/\/api\/v1\/?$/, '')
      return `${origin}${signedPath.startsWith('/') ? '' : '/'}${signedPath}`
    },
    getAccess: async () => {
      const res = await apiRequest<{
        success: boolean
        data: {
          organizationId: string
          hasOwnShop: boolean
          canRead: boolean
          canManage: boolean
          dairyStatus: string
        }
      }>('/dairy-store/access')
      return res.data
    },
    listMilkOfferings: async () => {
      const res = await apiRequest<{ success: boolean; data: any[] }>('/dairy-store/milk-offerings')
      return Array.isArray(res.data) ? res.data : []
    },
    listCategories: async () => {
      const res = await apiRequest<{ success: boolean; data: any[] }>('/dairy-store/categories')
      return Array.isArray(res.data) ? res.data : []
    },
    listProducts: async (params?: {
      search?: string
      categoryId?: string
      availabilityStatus?: string
      includeInactive?: boolean
    }) => {
      const qs = new URLSearchParams()
      if (params?.search?.trim()) qs.set('search', params.search.trim())
      if (params?.categoryId && params.categoryId !== 'ALL') qs.set('categoryId', params.categoryId)
      if (params?.availabilityStatus && params.availabilityStatus !== 'ALL') {
        qs.set('availabilityStatus', params.availabilityStatus)
      }
      if (params?.includeInactive === false) qs.set('includeInactive', 'false')
      const query = qs.toString() ? `?${qs.toString()}` : ''
      const res = await apiRequest<{
        success: boolean
        data: { products: any[]; summary: any; categories: any[] }
      }>(`/dairy-store/products${query}`)
      return res.data
    },
    createProduct: async (payload: {
      name: string
      sku: string
      description?: string | null
      categoryId?: string | null
      sellingPrice: number
      unit: string
      packSize?: string | null
      openingStock?: number
      lowStockThreshold?: number
      availabilityStatus?: string
      isActive?: boolean
    }) => {
      const res = await apiRequest<{ success: boolean; data: any }>('/dairy-store/products', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      return res.data
    },
    updateProduct: async (
      productId: string,
      payload: {
        name?: string
        description?: string | null
        categoryId?: string | null
        unit?: string
        packSize?: string | null
        lowStockThreshold?: number
        expectedVersion?: number
      }
    ) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/dairy-store/products/${encodeURIComponent(productId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }
      )
      return res.data
    },
    updatePrice: async (productId: string, sellingPrice: number, expectedVersion?: number) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/dairy-store/products/${encodeURIComponent(productId)}/price`,
        {
          method: 'PATCH',
          body: JSON.stringify({ sellingPrice, expectedVersion }),
        }
      )
      return res.data
    },
    adjustStock: async (
      productId: string,
      payload: { mode: 'SET' | 'DELTA'; quantity: number; expectedVersion: number; reason?: string | null }
    ) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/dairy-store/products/${encodeURIComponent(productId)}/stock`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }
      )
      return res.data
    },
    updateAvailability: async (productId: string, availabilityStatus: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/dairy-store/products/${encodeURIComponent(productId)}/availability`,
        {
          method: 'PATCH',
          body: JSON.stringify({ availabilityStatus }),
        }
      )
      return res.data
    },
    updateStatus: async (productId: string, isActive: boolean) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/dairy-store/products/${encodeURIComponent(productId)}/status`,
        {
          method: 'PATCH',
          body: JSON.stringify({ isActive }),
        }
      )
      return res.data
    },
    uploadImage: async (
      productId: string,
      payload: { filename: string; mimeType: string; contentBase64: string }
    ) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/dairy-store/products/${encodeURIComponent(productId)}/image`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      )
      return res.data
    },
    listMovements: async (productId: string) => {
      const res = await apiRequest<{ success: boolean; data: any[] }>(
        `/dairy-store/products/${encodeURIComponent(productId)}/movements`
      )
      return Array.isArray(res.data) ? res.data : []
    },
  },

  // Buyer Order Management & Delivery Policy (Prompt 5 — available for BOTH YES and NO dairies)
  dairyOrders: {
    getPolicy: async () => {
      const res = await apiRequest<{ success: boolean; data: any }>('/dairy-store/delivery-policy')
      return res.data
    },
    savePolicy: async (payload: any) => {
      const res = await apiRequest<{ success: boolean; data: any }>('/dairy-store/delivery-policy', {
        method: 'PUT',
        body: JSON.stringify(payload),
      })
      return res.data
    },
    listOrders: async (status?: string) => {
      const qs = status && status !== 'ALL' ? `?status=${encodeURIComponent(status)}` : ''
      const res = await apiRequest<{ success: boolean; data: any[] }>(`/dairy-store/orders${qs}`)
      return Array.isArray(res.data) ? res.data : []
    },
    transitionStatus: async (
      orderId: string,
      payload: { status: string; reason?: string | null; deliveryAssigneeName?: string | null }
    ) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/dairy-store/orders/${encodeURIComponent(orderId)}/status`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      )
      return res.data
    },
    confirmCodCollected: async (orderId: string) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/dairy-store/orders/${encodeURIComponent(orderId)}/cod-collected`,
        { method: 'POST' }
      )
      return res.data
    },
    initiateRefund: async (
      orderId: string,
      payload: { amount: number; reason: string; idempotencyKey: string }
    ) => {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/dairy-store/orders/${encodeURIComponent(orderId)}/refund`,
        { method: 'POST', body: JSON.stringify(payload) }
      )
      return res.data
    },
    listNotifications: async () => {
      const res = await apiRequest<{ success: boolean; data: any[] }>('/dairy-store/notifications')
      return Array.isArray(res.data) ? res.data : []
    },
  },
}
