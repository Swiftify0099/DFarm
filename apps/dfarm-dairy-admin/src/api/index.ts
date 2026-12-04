// DFarm Dairy Admin Web — API Bridge
// Provides typed asynchronous API services backed strictly by backend contracts.

import { getStoredAuth, setStoredAuth, clearStoredAuth, createHeaders, apiRequest, getApiBaseUrl } from './client'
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
  DairyBill,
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

export const api = {
  // Auth
  auth: {
    sendOtp: async (mobile: string) => {
      const baseUrl = getApiBaseUrl()
      const res = await fetch(`${baseUrl}/auth/admin/otp/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobileNumber: mobile }),
      })
      const data = await res.json()
      if (!res.ok) {
        const errorMsg = data.message || (typeof data.error === 'string' ? data.error : data.error?.message) || 'Failed to dispatch Admin OTP via ExpertSkill'
        throw new Error(errorMsg)
      }
      return data
    },
    verifyOtp: async (mobile: string, otp: string) => {
      const baseUrl = getApiBaseUrl()
      const res = await fetch(`${baseUrl}/auth/admin/otp/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobileNumber: mobile, otp }),
      })
      const data = await res.json()
      if (!res.ok) {
        const errorMsg = data.message || (typeof data.error === 'string' ? data.error : data.error?.message) || 'Verification failed'
        throw new Error(errorMsg)
      }
      if (!data.user?.dairyId) {
        throw new Error('This administrator account has no active authorized Dairy membership.')
      }
      const role = (data.user?.role as any) || 'COLLECTION_OPERATOR'
      const user: DairyAdminUser = {
        id: data.user.id || '',
        mobileNumber: mobile,
        fullName: data.user.name || data.user.fullName || 'Dairy Staff',
        dairyId: data.user.dairyId,
        dairyName: data.user.dairyName || 'Dairy Cooperative',
        dairyCode: data.user.dairyCode || 'DAIRY',
        isPrimaryAdmin:
          typeof data.user?.isPrimaryAdmin === 'boolean'
            ? data.user.isPrimaryAdmin
            : role === 'PRIMARY_DAIRY_ADMIN',
        role,
        sessionToken: data.token,
        timezone: data.timezone || data.user?.timezone || 'Asia/Kolkata',
        amcEntitlement: data.amcEntitlement || undefined,
        lastLoginAt: new Date().toISOString(),
        permissions: Array.isArray(data.user?.permissions) ? data.user.permissions : [],
      }
      setStoredAuth(user.sessionToken, user.dairyId, user)
      return user
    },
    getCurrentUser: (): DairyAdminUser | null => {
      const { user } = getStoredAuth()
      return user
    },
    getMe: async (): Promise<(DairyAdminUser & { serverTime?: string; businessDate?: string; shift?: string }) | null> => {
      try {
        const res = await apiRequest<{
          success: boolean
          user: any
          amcEntitlement?: DairyAmcEntitlement
          timezone?: string
          serverTime?: string
          businessDate?: string
          shift?: string
        }>('/auth/admin/me')
        if (res?.user && res.user.dairyId) {
          const { user: storedUser } = getStoredAuth()
          const role = res.user.role || storedUser?.role || 'COLLECTION_OPERATOR'
          const updatedUser: DairyAdminUser = {
            ...storedUser,
            id: res.user.id,
            mobileNumber: res.user.mobileNumber,
            fullName: res.user.fullName,
            dairyId: res.user.dairyId,
            dairyName: res.user.dairyName,
            dairyCode: res.user.dairyCode,
            role,
            isPrimaryAdmin:
              typeof res.user.isPrimaryAdmin === 'boolean'
                ? res.user.isPrimaryAdmin
                : role === 'PRIMARY_DAIRY_ADMIN',
            timezone: res.timezone || res.user.timezone || storedUser?.timezone || 'Asia/Kolkata',
            amcEntitlement: res.amcEntitlement || storedUser?.amcEntitlement,
            sessionToken: storedUser?.sessionToken || '',
            lastLoginAt: storedUser?.lastLoginAt || new Date().toISOString(),
            permissions: Array.isArray(res.user.permissions)
              ? res.user.permissions
              : storedUser?.permissions || [],
          }
          setStoredAuth(updatedUser.sessionToken, updatedUser.dairyId, updatedUser)
          return {
            ...updatedUser,
            serverTime: res.serverTime,
            businessDate: res.businessDate,
            shift: res.shift,
          }
        }
      } catch {
        // Not authenticated or network error
      }
      return null
    },
    logout: async () => {
      clearStoredAuth()
    },
  },

  // Dashboard
  dashboard: {
    getSummary: async () => {
      const { user } = getStoredAuth()
      const json = await apiRequest<{ success: boolean; data: any }>('/dashboard/summary')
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
  },

  // Quality
  quality: {
    getReadings: async (): Promise<MilkQualityReading[]> => {
      const res = await apiRequest<{ success: boolean; data: MilkQualityReading[] }>('/collections/quality/readings')
      return Array.isArray(res.data) ? res.data : []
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
    createDraftVersion: async (
      params: {
        title: string
        milkCategory: 'COW' | 'BUFFALO'
        baseRatePerLiter: number
        minFat: number
        maxFat: number
        fatStep: number
        minSnf: number
        maxSnf: number
        snfStep: number
        fatFactor?: number
        snfFactor?: number
        effectiveDate: string
        changeNotes: string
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
        baseRatePerLiter?: number
        baseFat?: number
        baseSnf?: number
        fatFactor?: number
        snfFactor?: number
        changeNotes?: string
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
    previewRate: async (params: { milkCategory: 'COW' | 'BUFFALO'; fat: number; snf: number; volume?: number }) => {
      return apiRequest('/rate-charts/preview', {
        method: 'POST',
        body: JSON.stringify(params),
      })
    },
  },

  // Ledger
  ledger: {
    getEntries: async (customerId?: string): Promise<CustomerLedgerEntry[]> => {
      const qStr = customerId ? `?customerId=${encodeURIComponent(customerId)}` : ''
      const res = await apiRequest<{ success: boolean; data: CustomerLedgerEntry[] }>(`/ledger/entries${qStr}`)
      return Array.isArray(res.data) ? res.data : []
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
    getBills: async (): Promise<DairyBill[]> => {
      const res = await apiRequest<{ success: boolean; data: DairyBill[] }>('/bills')
      return Array.isArray(res.data) ? res.data : []
    },
    generateBill: async (
      customerId: string,
      periodStart: string,
      periodEnd: string,
      cycleName: string,
      operatorName: string,
    ) => {
      return apiRequest('/bills/generate', {
        method: 'POST',
        body: JSON.stringify({ customerId, periodStart, periodEnd, cycleName, operatorName }),
      })
    },
  },

  // Feed & Inventory
  feed: {
    getProducts: async (): Promise<FeedProduct[]> => {
      const res = await apiRequest<{ success: boolean; data: FeedProduct[] }>('/feed/products')
      return Array.isArray(res.data) ? res.data : []
    },
    getMovements: async (): Promise<FeedStockMovement[]> => {
      const res = await apiRequest<{ success: boolean; data: FeedStockMovement[] }>('/feed/movements')
      return Array.isArray(res.data) ? res.data : []
    },
    getSales: async (): Promise<CustomerFeedSale[]> => {
      const res = await apiRequest<{ success: boolean; data: CustomerFeedSale[] }>('/feed/sales')
      return Array.isArray(res.data) ? res.data : []
    },
    addStock: async (productId: string, quantity: number, reason: string, operatorName: string): Promise<FeedProduct> => {
      const res = await apiRequest<any>('/feed/stock', {
        method: 'POST',
        body: JSON.stringify({ productId, quantity, reason, operatorName }),
      })
      if (!res?.data) {
        throw new Error(res?.error || 'Backend did not return updated feed product after restock.')
      }
      return res.data
    },
    recordSale: async (
      params: {
        customerId: string
        productId: string
        quantity: number
        paymentMode: 'LEDGER_DEBIT' | 'CASH' | 'ONLINE'
        notes?: string
      },
      operatorName: string,
    ): Promise<CustomerFeedSale> => {
      const res = await apiRequest<any>('/feed/sales', {
        method: 'POST',
        body: JSON.stringify({ ...params, operatorName }),
      })
      if (!res?.data) {
        throw new Error(res?.error || 'Backend did not return recorded feed sale.')
      }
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
    recordPayment: async (
      params: {
        customerId: string
        amount: number
        paymentMethod: 'CASH' | 'BANK_TRANSFER' | 'UPI' | 'CHEQUE'
        transactionReference: string
        linkedBillId?: string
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
      const res = await apiRequest<{ success: boolean; data: any }>('/devices/register', {
        method: 'POST',
        body: JSON.stringify({
          centerId: params.centerId,
          deviceIdentifier: params.deviceIdentifier.trim(),
          deviceType: params.deviceType || 'COUNTER_TERMINAL',
          appVersion: params.appVersion || '1.0.0',
        }),
      })
      if (!res?.data?.token) {
        throw new Error('Backend did not return station provisioning credentials.')
      }
      return res.data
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
    getFeed: async () => {
      return apiRequest<any>('/reports/feed')
    },
    getLedger: async () => {
      return apiRequest<any>('/reports/ledger')
    },
    getExportUrl: (type: string, format: string = 'csv') => {
      const baseUrl = getApiBaseUrl()
      return `${baseUrl}/reports/export?type=${encodeURIComponent(type)}&format=${encodeURIComponent(format)}`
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
    getMetrics: async (params?: { centerId?: string; businessDate?: string }): Promise<DairyAdminMetrics> => {
      const q = new URLSearchParams()
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.businessDate) q.set('businessDate', params.businessDate)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: DairyAdminMetrics }>(`/dairy-admin/metrics${qStr}`)
      return res.data
    },

    getCentersMetrics: async (params?: { centerId?: string; businessDate?: string }): Promise<CenterLiveMetric[]> => {
      const q = new URLSearchParams()
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.businessDate) q.set('businessDate', params.businessDate)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: CenterLiveMetric[] }>(`/dairy-admin/centers/metrics${qStr}`)
      return Array.isArray(res.data) ? res.data : []
    },

    getCollectionsFeed: async (params?: { centerId?: string; limit?: number }): Promise<LiveCollectionFeedItem[]> => {
      const q = new URLSearchParams()
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.limit) q.set('limit', String(params.limit))
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: LiveCollectionFeedItem[] }>(`/dairy-admin/collections/feed${qStr}`)
      return Array.isArray(res.data) ? res.data : []
    },

    getSessions: async (params?: { centerId?: string; businessDate?: string }): Promise<SessionMonitoringItem[]> => {
      const q = new URLSearchParams()
      if (params?.centerId && params.centerId !== 'ALL') q.set('centerId', params.centerId)
      if (params?.businessDate) q.set('businessDate', params.businessDate)
      const qStr = q.toString() ? `?${q.toString()}` : ''
      const res = await apiRequest<{ success: boolean; data: SessionMonitoringItem[] }>(`/dairy-admin/sessions${qStr}`)
      return Array.isArray(res.data) ? res.data : []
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
}
