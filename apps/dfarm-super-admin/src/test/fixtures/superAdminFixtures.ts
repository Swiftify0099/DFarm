import type {
  AmcPlan,
  AmcSubscription,
  AuditLogEntry,
  DairyAdminAccount,
  DairyTenant,
  GlobalFatSnfPolicy,
  GlobalRatePolicy,
  HardwareDevice,
  PlatformHealthSummary,
  PlatformReportResult,
  PlatformSettingsData,
  SuperAdminSession,
  SuperAdminUser,
  SupportSession,
} from '@/types'

export function mockJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

export const TEST_SUPER_ADMIN_USER: SuperAdminUser = {
  id: 'sa-test-001',
  fullName: 'Pankaj Popat Yewale',
  mobile: '9999900001',
  email: 'superadmin@dfarm.test',
  roleTitle: 'Platform Administrator',
  permissions: [
    'dairies:read',
    'dairies:create',
    'dairies:manage',
    'dairies:suspend',
    'dairies:reactivate',
    'admins:read',
    'admins:manage',
    'admins:transfer',
    'audit:read',
    'system:monitor',
    'alerts:manage',
    'reports:read',
    'support:access',
    'platform:admin',
  ],
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  lastLoginAt: '2026-11-28T06:00:00.000Z',
}

export const TEST_SUPER_ADMIN_SESSION: SuperAdminSession = {
  token: 'test-jwt-super-admin-token',
  user: TEST_SUPER_ADMIN_USER,
  expiresAt: '2099-01-01T00:00:00.000Z',
}

export const TEST_DAIRIES: DairyTenant[] = [
  {
    id: 'dairy_blr_0042',
    code: 'DF-BLR-0042',
    name: 'Amrith Milk Producer Co-op',
    status: 'active',
    databaseName: 'dfarm_tenant_df_blr_0042',
    provisioningStatus: 'READY',
    primaryAdminId: 'adm-blr-0042',
    primaryAdminName: 'Ramesh Gowda',
    primaryAdminMobile: '9845012345',
    location: {
      addressLine1: 'Devanahalli Main Road',
      district: 'Bangalore Rural',
      state: 'Karnataka',
      pincode: '561203',
      latitude: 13.2473,
      longitude: 77.7112,
      formattedAddress: 'Devanahalli Main Road, Bangalore Rural, Karnataka 561203, India',
      villageLocality: 'Devanahalli',
    },
    contact: {
      businessEmail: 'contact@amrithdairy.org',
      businessPhone: '08027622345',
    },
    createdAt: '2026-02-01T00:00:00.000Z',
    updatedAt: '2026-11-28T00:00:00.000Z',
    activatedAt: '2026-02-02T00:00:00.000Z',
    operationalReadiness: {
      businessProfileComplete: true,
      primaryAdminActivated: true,
      hardwareSynced: true,
      collectionStaffTrained: true,
      readinessScore: 100,
    },
    deviceSummary: {
      registeredDevicesCount: 4,
      onlineDevicesCount: 3,
      lastHeartbeatAt: '2026-11-28T05:45:00.000Z',
      firmwareVersionsSummary: 'v2.4.0',
    },
    syncHealth: {
      status: 'healthy',
      lastSyncAt: '2026-11-28T05:50:00.000Z',
      pendingSyncEventsCount: 0,
      averageLatencyMs: 85,
      errorCountLast24h: 0,
    },
    configuration: {
      timezone: 'Asia/Kolkata',
      locale: 'en-IN',
      allowSelfRegistration: true,
      offlineSyncGracePeriodHours: 24,
      featureFlags: {
        automaticFatTestingIntegration: true,
        smsAlertsEnabled: true,
        chillingCenterSync: false,
      },
    },
  },
  {
    id: 'dairy_bmt_0001',
    code: 'DF-BMT-0001',
    name: 'Baramati Milk Union',
    status: 'active',
    databaseName: 'dfarm_tenant_df_bmt_0001',
    provisioningStatus: 'READY',
    primaryAdminId: 'adm-bmt-0001',
    primaryAdminName: 'Rajeshwar Pawar',
    primaryAdminMobile: '9822001122',
    location: {
      addressLine1: 'MIDC Plot 14',
      district: 'Pune',
      state: 'Maharashtra',
      pincode: '413133',
      latitude: 18.1515,
      longitude: 74.5768,
      formattedAddress: 'MIDC Plot 14, Baramati, Pune, Maharashtra 413133, India',
      villageLocality: 'Baramati',
    },
    contact: {
      businessEmail: 'ops@baramatimilk.org',
      businessPhone: '02112243000',
    },
    createdAt: '2026-01-15T00:00:00.000Z',
    updatedAt: '2026-11-28T00:00:00.000Z',
    activatedAt: '2026-01-16T00:00:00.000Z',
    operationalReadiness: {
      businessProfileComplete: true,
      primaryAdminActivated: true,
      hardwareSynced: true,
      collectionStaffTrained: true,
      readinessScore: 100,
    },
    deviceSummary: {
      registeredDevicesCount: 6,
      onlineDevicesCount: 6,
      lastHeartbeatAt: '2026-11-28T05:55:00.000Z',
      firmwareVersionsSummary: 'v2.4.1',
    },
    syncHealth: {
      status: 'healthy',
      lastSyncAt: '2026-11-28T05:55:00.000Z',
      pendingSyncEventsCount: 0,
      averageLatencyMs: 62,
      errorCountLast24h: 0,
    },
    configuration: {
      timezone: 'Asia/Kolkata',
      locale: 'mr-IN',
      allowSelfRegistration: true,
      offlineSyncGracePeriodHours: 24,
      featureFlags: {
        automaticFatTestingIntegration: true,
        smsAlertsEnabled: true,
        chillingCenterSync: true,
      },
    },
  },
]

export const TEST_ADMINS: DairyAdminAccount[] = [
  {
    id: 'adm-blr-0042',
    dairyId: 'dairy_blr_0042',
    dairyName: 'Amrith Milk Producer Co-op',
    dairyCode: 'DF-BLR-0042',
    fullName: 'Ramesh Gowda',
    mobile: '9845012345',
    email: 'ramesh@amrithdairy.org',
    status: 'active',
    verificationStatus: 'verified',
    createdAt: '2026-02-01T00:00:00.000Z',
    activatedAt: '2026-02-02T00:00:00.000Z',
    invitationChannel: 'sms',
  },
]

export const TEST_AUDIT_LOGS: AuditLogEntry[] = [
  {
    id: 'aud-001',
    timestamp: '2026-11-28T05:30:00.000Z',
    actorId: TEST_SUPER_ADMIN_USER.id,
    actorName: TEST_SUPER_ADMIN_USER.fullName,
    actorMobile: TEST_SUPER_ADMIN_USER.mobile,
    action: 'auth.login_success',
    actionDescription: 'Super Admin authenticated via OTP.',
    targetType: 'platform',
    targetId: 'sess-001',
    outcome: 'success',
    ipAddress: '127.0.0.1',
    userAgent: 'vitest',
  },
]

export const TEST_SUPPORT_SESSION: SupportSession = {
  id: 'sup-test-001',
  dairyId: 'dairy_blr_0042',
  dairyName: 'Amrith Milk Producer Co-op',
  dairyCode: 'DF-BLR-0042',
  requestedBy: TEST_SUPER_ADMIN_USER.fullName,
  requestedByMobile: TEST_SUPER_ADMIN_USER.mobile,
  justificationReason: 'Customer reported digital weighing scale disconnecting during morning shift.',
  supportTicketRef: 'HD-8841',
  authorizedScope: 'read_only_diagnostics',
  startedAt: '2026-11-28T05:00:00.000Z',
  expiresAt: '2026-11-28T05:30:00.000Z',
  status: 'active',
}

export const TEST_PLATFORM_HEALTH: PlatformHealthSummary = {
  overallStatus: 'operational',
  systemVersion: '2.4.0',
  deploymentRegion: 'ap-south-1',
  lastHealthCheck: '2026-11-28T05:55:00.000Z',
  components: [
    {
      name: 'Central Control-Plane API',
      status: 'operational',
      uptime24h: 100,
      responseTimeMs: 42,
      lastCheckedAt: '2026-11-28T05:55:00.000Z',
      details: 'PostgreSQL control plane and tenant routing healthy.',
    },
  ],
  syncMetrics: {
    totalSyncedEventsToday: 420,
    pendingQueueDepth: 2,
    avgSyncLatencyMs: 74,
    failedEvents24h: 0,
    activeDairyNodesOnline: 2,
  },
  deviceMetrics: {
    totalRegisteredHardwareUnits: 10,
    onlineHardwareUnits: 9,
    offlineHardwareUnits: 1,
    bluetoothMilkAnalyzersConnected: 2,
    digitalScalesConnected: 2,
  },
  activeIncidents: [],
}

export const TEST_REPORT_DAIRY_GROWTH: PlatformReportResult = {
  reportType: 'dairy_growth',
  title: 'Dairy Registration & Expansion Report',
  generatedAt: '2026-11-28T06:00:00.000Z',
  generatedBy: TEST_SUPER_ADMIN_USER.fullName,
  totalRecords: 2,
  summaryMetrics: {
    'Total Registered Tenants': 2,
    'Active Tenants': 2,
  },
  rows: [
    {
      id: 'row-1',
      date: '2026-02-01',
      dairyCode: 'DF-BLR-0042',
      dairyName: 'Amrith Milk Producer Co-op',
      metricOrEvent: 'Tenant Onboarded',
      stateOrRegion: 'Karnataka',
      status: 'active',
      value: 1,
    },
  ],
}

export const TEST_HARDWARE_DEVICES: HardwareDevice[] = [
  {
    id: 'hw-001',
    serialNumber: 'ANALYZER-MA-800-01',
    deviceCategory: 'ANALYZER',
    manufacturer: 'Lactoscan',
    model: 'Combo Pro',
    status: 'ASSIGNED',
    assignedDairyId: 'dairy_bmt_0001',
    assignedDairyName: 'Baramati Milk Union',
    assignedAt: '2026-03-01T00:00:00.000Z',
    warrantyUntil: '2027-03-01T00:00:00.000Z',
    notes: 'Calibrated unit',
    createdAt: '2026-02-15T00:00:00.000Z',
    updatedAt: '2026-03-01T00:00:00.000Z',
  },
]

export const TEST_AMC_PLANS: AmcPlan[] = [
  {
    id: 'amc-plan-001',
    name: 'Standard Annual AMC',
    durationMonths: 12,
    priceInr: 49999,
    description: 'Annual hardware preventive care and SLA coverage.',
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
]

export const TEST_AMC_SUBSCRIPTIONS: AmcSubscription[] = [
  {
    id: 'amc-sub-001',
    dairyId: 'dairy_bmt_0001',
    dairyName: 'Baramati Milk Union',
    dairyCode: 'DF-BMT-0001',
    planId: 'amc-plan-001',
    planName: 'Standard Annual AMC',
    startDate: '2026-04-01T00:00:00.000Z',
    expiryDate: '2027-03-31T23:59:59.000Z',
    status: 'ACTIVE',
    paymentStatus: 'PAID',
    razorpayPaymentId: 'pay_test_amc_001',
    amountPaid: 49999,
    activatedAt: '2026-04-01T00:00:00.000Z',
    createdAt: '2026-04-01T00:00:00.000Z',
  },
]

export const TEST_RATE_POLICIES: GlobalRatePolicy[] = [
  {
    id: 'rp-001',
    policyCode: 'MH-COOP-2026',
    name: 'Maharashtra State Cooperative Baseline Rate Policy',
    description: 'Authorized Dairy / Federation Procurement Price Floor across Maharashtra co-ops.',
    policyType: 'STANDARD_BASE',
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    versions: [
      {
        id: 'rpv-001',
        versionNumber: 1,
        status: 'PUBLISHED',
        effectiveFrom: '2026-04-01T00:00:00.000Z',
        parameters: {
          cow: { baseFat: 3.5, baseSnf: 8.5, baseRate: 38.0 },
          buffalo: { baseFat: 6.0, baseSnf: 9.0, baseRate: 58.0 },
        },
        checksum: 'sha256-test-rate-policy-v1',
        publishedAt: '2026-04-01T00:00:00.000Z',
      },
    ],
  },
]

export const TEST_FAT_SNF_POLICIES: GlobalFatSnfPolicy[] = [
  {
    id: 'fs-001',
    policyCode: 'STD-QUALITY-2026',
    name: 'Standard Precision Deduction Policy 2026',
    description: 'Quality Calibration Specification for COW and BUFFALO milk intake.',
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    versions: [
      {
        id: 'fsv-001',
        versionNumber: 1,
        status: 'PUBLISHED',
        effectiveFrom: '2026-04-01T00:00:00.000Z',
        milkCategory: 'BOTH',
        fatAdjustmentRules: [{ minFat: 3.0, maxFat: 3.49, deductionPerPoint: 0.25 }],
        snfAdjustmentRules: [{ minSnf: 8.0, maxSnf: 8.49, deductionPerPoint: 0.3 }],
        roundingPolicy: 'NEAREST_TWO_DECIMALS',
        checksum: 'sha256-test-fat-snf-v1',
        publishedAt: '2026-04-01T00:00:00.000Z',
      },
    ],
  },
]

export const TEST_PLATFORM_SETTINGS: PlatformSettingsData = {
  platformName: 'DFarm Federation',
  platformVersion: '2.4.0-prod',
  deploymentRegion: 'ap-south-1 (Mumbai)',
  timezone: 'Asia/Kolkata',
  currency: 'INR',
  supportedLanguages: ['en-IN', 'mr-IN', 'hi-IN'],
  databaseCluster: {
    controlPlane: 'dfarm_central',
    status: 'CONNECTED',
    isolationModel: 'DATABASE_PER_TENANT',
    tlsMode: 'require',
    poolSize: 5,
  },
  smsGateway: {
    provider: 'Dove SMS / ExpertSkill',
    status: 'OPERATIONAL',
    senderId: 'EXTSKL',
    template: 'Your Verification Code for login is {OTP}. - Expertskill Technology.',
  },
  emailService: {
    provider: 'SMTP Transporter',
    host: 'smtp.gmail.com:587',
    from: 'DFarm Platform <noreply@dfarm.in>',
    status: 'OPERATIONAL',
  },
  whatsappService: {
    provider: 'WhatsApp Cloud',
    status: 'CONFIGURED',
  },
  fcmNotification: {
    provider: 'Firebase Cloud Messaging',
    status: 'CONFIGURED',
  },
  razorpaySaaS: {
    scope: 'Platform SaaS Subscriptions & AMC Invoicing Only',
    status: 'ENFORCED',
    farmerPayoutBoundary:
      'Razorpay is strictly prohibited from milk procurement payouts, ledger deductions, and farmer settlements.',
  },
  securityPolicies: {
    rateLimit: 'Strict per-IP & per-actor',
    sessionTtl: '8h access / 30d refresh',
    tokenAlgorithm: 'HS256',
    credentialStorage: 'AES-256-GCM encrypted',
    leastPrivilege: 'Role & tenant scoped',
  },
}
