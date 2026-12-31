export interface SuperAdminRouteMeta {
  id: string
  path: string
  sidebarLabel: string | null
  expectedHeading: string
  inSidebar: boolean
  knownIssueTag?: string
}

export const PUBLIC_ROUTES: readonly SuperAdminRouteMeta[] = [
  {
    id: 'PUB-LOGIN',
    path: '/login',
    sidebarLabel: null,
    expectedHeading: 'Platform Super Admin',
    inSidebar: false,
  },
  {
    id: 'PUB-PRIVACY',
    path: '/privacy',
    sidebarLabel: null,
    expectedHeading: 'Privacy Policy',
    inSidebar: false,
  },
  {
    id: 'PUB-PRIVACY-ALIAS',
    path: '/privacy-policy',
    sidebarLabel: null,
    expectedHeading: 'Privacy Policy',
    inSidebar: false,
  },
  {
    id: 'PUB-ACTIVATE',
    path: '/activate',
    sidebarLabel: null,
    expectedHeading: '',
    inSidebar: false,
  },
]

export const SIDEBAR_ROUTES: readonly SuperAdminRouteMeta[] = [
  {
    id: 'NAV-01',
    path: '/',
    sidebarLabel: 'Dashboard',
    expectedHeading: 'Central Platform Overview',
    inSidebar: true,
  },
  {
    id: 'NAV-02',
    path: '/dairies',
    sidebarLabel: 'Dairy Management',
    expectedHeading: 'Dairy Tenant Directory',
    inSidebar: true,
  },
  {
    id: 'NAV-03',
    path: '/central-store/products',
    sidebarLabel: 'DFarm Central Store',
    expectedHeading: 'Central Store Products',
    inSidebar: true,
  },
  {
    id: 'NAV-04',
    path: '/central-store/orders',
    sidebarLabel: 'Central Store Orders',
    expectedHeading: 'DFarm Central Store Orders',
    inSidebar: true,
  },
  {
    id: 'NAV-05',
    path: '/databases',
    sidebarLabel: 'Tenant Database Manager',
    expectedHeading: 'Tenant Database Control Console',
    inSidebar: true,
  },
  {
    id: 'NAV-06',
    path: '/admins',
    sidebarLabel: 'Admin & Operator Management',
    expectedHeading: 'Admin & Operator Management',
    inSidebar: true,
  },
  {
    id: 'NAV-07',
    path: '/locations',
    sidebarLabel: 'Dairy Locations & Discovery',
    expectedHeading: 'Dairy Locations & Discovery Directory',
    inSidebar: true,
  },
  {
    id: 'NAV-08',
    path: '/policies/rate',
    sidebarLabel: 'Global Rate Policies',
    expectedHeading: 'Global Rate Policy Management',
    inSidebar: true,
  },
  {
    id: 'NAV-09',
    path: '/policies/fat-snf',
    sidebarLabel: 'Global FAT/SNF Policies',
    expectedHeading: 'Global FAT/SNF Adjustment Policy',
    inSidebar: true,
  },
  {
    id: 'NAV-10',
    path: '/hardware',
    sidebarLabel: 'Hardware Inventory & Allocation',
    expectedHeading: 'Central Hardware Inventory & Allocation',
    inSidebar: true,
  },
  {
    id: 'NAV-11',
    path: '/amc',
    sidebarLabel: 'AMC & Service Management',
    expectedHeading: 'AMC & Service Management',
    inSidebar: true,
  },
  {
    id: 'NAV-12',
    path: '/monitoring',
    sidebarLabel: 'Platform Monitoring & Alerts',
    expectedHeading: 'Platform Operational Telemetry',
    inSidebar: true,
    knownIssueTag: 'SA-BUG-004',
  },
  {
    id: 'NAV-13',
    path: '/support-queue',
    sidebarLabel: 'Support Helpdesk Queue',
    expectedHeading: 'Platform Escalated Support Queue',
    inSidebar: true,
  },
  {
    id: 'NAV-14',
    path: '/support-access',
    sidebarLabel: 'Diagnostic Support Access',
    expectedHeading: 'Controlled Support Access Portal',
    inSidebar: true,
  },
  {
    id: 'NAV-15',
    path: '/reports',
    sidebarLabel: 'Platform Reports',
    expectedHeading: 'Platform Aggregate Reports',
    inSidebar: true,
  },
  {
    id: 'NAV-16',
    path: '/audit',
    sidebarLabel: 'Audit Logs',
    expectedHeading: 'Immutable Audit Trail Ledger',
    inSidebar: true,
    knownIssueTag: 'SA-BUG-010',
  },
  {
    id: 'NAV-17',
    path: '/settings',
    sidebarLabel: 'Platform Settings',
    expectedHeading: 'Platform Configuration & Gateway Status',
    inSidebar: true,
  },
]

export const HIDDEN_AUTHENTICATED_ROUTES: readonly SuperAdminRouteMeta[] = [
  {
    id: 'HID-01',
    path: '/alerts',
    sidebarLabel: null,
    expectedHeading: 'Platform Operational Alerts',
    inSidebar: false,
  },
  {
    id: 'HID-02',
    path: '/platform-access',
    sidebarLabel: null,
    expectedHeading: 'Platform Operators & Access Control',
    inSidebar: false,
  },
]

export const ALL_AUTHENTICATED_STATIC_ROUTES: readonly SuperAdminRouteMeta[] = [
  ...SIDEBAR_ROUTES,
  ...HIDDEN_AUTHENTICATED_ROUTES,
]

export const VIEWPORT_PRESETS = [
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'laptop-1280', width: 1280, height: 800 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'mobile-390', width: 390, height: 844 },
] as const
