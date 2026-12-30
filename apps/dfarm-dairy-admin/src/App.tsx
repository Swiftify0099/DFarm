import React, { Suspense, lazy } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider, useAuth } from '@/context/AuthContext'

// Entry login page is kept eager so /login has zero chunk waterfall
import { Login } from '@/pages/auth/Login'

// Secondary & authenticated routes are lazy-loaded to keep /login fast and small
const ActivationPage = lazy(() =>
  import('@/pages/auth/ActivationPage').then((m) => ({ default: m.ActivationPage }))
)
const PrivacyPolicyPage = lazy(() =>
  import('@/pages/legal/PrivacyPolicyPage').then((m) => ({ default: m.PrivacyPolicyPage }))
)
const AccountDeletionPage = lazy(() =>
  import('@/pages/legal/AccountDeletionPage').then((m) => ({ default: m.AccountDeletionPage }))
)
const AdminLayout = lazy(() =>
  import('@/components/layout/AdminLayout').then((m) => ({ default: m.AdminLayout }))
)
const Dashboard = lazy(() =>
  import('@/pages/dashboard/Dashboard').then((m) => ({ default: m.Dashboard }))
)
const PendingApprovals = lazy(() =>
  import('@/pages/customers/PendingApprovals').then((m) => ({ default: m.PendingApprovals }))
)
const CustomerDirectory = lazy(() =>
  import('@/pages/customers/CustomerDirectory').then((m) => ({ default: m.CustomerDirectory }))
)
const BuyerManagement = lazy(() =>
  import('@/pages/customers/BuyerManagement').then((m) => ({ default: m.BuyerManagement }))
)
const CustomerDetail = lazy(() =>
  import('@/pages/customers/CustomerDetail').then((m) => ({ default: m.CustomerDetail }))
)
const FaceEnrollmentList = lazy(() =>
  import('@/pages/biometrics/FaceEnrollmentList').then((m) => ({ default: m.FaceEnrollmentList }))
)
const RfidManagement = lazy(() =>
  import('@/pages/rfid/RfidManagement').then((m) => ({ default: m.RfidManagement }))
)
const CollectionSessions = lazy(() =>
  import('@/pages/collection/CollectionSessions').then((m) => ({ default: m.CollectionSessions }))
)
const MilkCollectionRegister = lazy(() =>
  import('@/pages/collection/MilkCollectionRegister').then((m) => ({
    default: m.MilkCollectionRegister,
  }))
)
const QualityAnalytics = lazy(() =>
  import('@/pages/quality/QualityAnalytics').then((m) => ({ default: m.QualityAnalytics }))
)
const RateChartManagement = lazy(() =>
  import('@/pages/rate-charts/RateChartManagement').then((m) => ({ default: m.RateChartManagement }))
)
const CustomerLedgerView = lazy(() =>
  import('@/pages/ledger/CustomerLedgerView').then((m) => ({ default: m.CustomerLedgerView }))
)
const BillingManagement = lazy(() =>
  import('@/pages/billing/BillingManagement').then((m) => ({ default: m.BillingManagement }))
)
const FeedInventory = lazy(() =>
  import('@/pages/feed/FeedInventory').then((m) => ({ default: m.FeedInventory }))
)
const DairyStoreProducts = lazy(() =>
  import('@/pages/store/DairyStoreProducts').then((m) => ({ default: m.DairyStoreProducts }))
)
const DairyOrdersPage = lazy(() =>
  import('@/pages/store/DairyOrdersPage').then((m) => ({ default: m.DairyOrdersPage }))
)
const PaymentRegister = lazy(() =>
  import('@/pages/payments/PaymentRegister').then((m) => ({ default: m.PaymentRegister }))
)
const DeviceManagement = lazy(() =>
  import('@/pages/devices/DeviceManagement').then((m) => ({ default: m.DeviceManagement }))
)
const StaffManagement = lazy(() =>
  import('@/pages/staff/StaffManagement').then((m) => ({ default: m.StaffManagement }))
)
const EmployeesDirectory = lazy(() =>
  import('@/pages/hr/EmployeesDirectory').then((m) => ({ default: m.EmployeesDirectory }))
)
const AttendanceManagement = lazy(() =>
  import('@/pages/hr/AttendanceManagement').then((m) => ({ default: m.AttendanceManagement }))
)
const PayrollManagement = lazy(() =>
  import('@/pages/hr/PayrollManagement').then((m) => ({ default: m.PayrollManagement }))
)
const AuditLogViewer = lazy(() =>
  import('@/pages/audit/AuditLogViewer').then((m) => ({ default: m.AuditLogViewer }))
)
const ReportsHub = lazy(() =>
  import('@/pages/reports/ReportsHub').then((m) => ({ default: m.ReportsHub }))
)
const DairyProfilePage = lazy(() =>
  import('@/pages/profile/DairyProfile').then((m) => ({ default: m.DairyProfilePage }))
)
const AdvancesManagement = lazy(() =>
  import('@/pages/advances/AdvancesManagement').then((m) => ({ default: m.AdvancesManagement }))
)
const MilkSalesAndDispatch = lazy(() =>
  import('@/pages/sales/MilkSalesAndDispatch').then((m) => ({ default: m.MilkSalesAndDispatch }))
)
const AnnualBonusManagement = lazy(() =>
  import('@/pages/bonus/AnnualBonusManagement').then((m) => ({ default: m.AnnualBonusManagement }))
)
const CashBankBook = lazy(() =>
  import('@/pages/accounts/CashBankBook').then((m) => ({ default: m.CashBankBook }))
)
const SupportHelpdesk = lazy(() =>
  import('@/pages/support/SupportHelpdesk').then((m) => ({ default: m.SupportHelpdesk }))
)
const LiveCollectionCounter = lazy(() =>
  import('@/pages/collection/LiveCollectionCounter').then((m) => ({ default: m.LiveCollectionCounter }))
)
const FarmerPortal = lazy(() =>
  import('@/pages/farmer/FarmerPortal').then((m) => ({ default: m.FarmerPortal }))
)

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error: any) => {
        const status = Number(error?.status || 0)
        if (status === 400 || status === 401 || status === 403 || status === 404 || status === 409 || status === 422) {
          return false
        }
        if (status === 429) {
          return failureCount < 1
        }
        return failureCount < 1
      },
      retryDelay: (attemptIndex, error: any) => {
        const jitter = Math.floor(Math.random() * 500)
        if (error?.status === 429 && Number(error?.retryAfterSeconds) > 0) {
          return Math.min(60000, Number(error.retryAfterSeconds) * 1000 + jitter)
        }
        return Math.min(30000, 1500 * 2 ** attemptIndex + jitter)
      },
    },
  },
})

const PageLoader: React.FC = () => (
  <div
    style={{
      minHeight: '100vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: '#F7F5EB',
      color: '#4B6358',
      fontSize: '14px',
      fontWeight: 600,
    }}
  >
    Loading DFarm Workspace...
  </div>
)

const RestrictedAccessView: React.FC<{ title?: string; message: string }> = ({
  title = 'Access Restricted',
  message,
}) => (
  <div className="max-w-lg mx-auto my-12 p-6 bg-white rounded-2xl border border-[#DDE9DC] shadow-sm text-left space-y-3">
    <h2 className="text-lg font-extrabold text-[#173F33]">{title}</h2>
    <p className="text-sm text-[#4B6358] leading-relaxed">{message}</p>
    <a
      href="/dashboard"
      onClick={(e) => {
        e.preventDefault()
        window.history.back()
      }}
      className="inline-block text-xs font-bold text-[#245844] underline"
    >
      Go back to authorized workspace
    </a>
  </div>
)

const StaffOnlyRoute: React.FC<{
  requiredAnyPermissions?: string[]
  requireOrgWide?: boolean
  children: React.ReactNode
}> = ({ requiredAnyPermissions, requireOrgWide = false, children }) => {
  const { isFarmer, hasPermission, dataScope } = useAuth()
  if (isFarmer) {
    return <Navigate to="/farmer/home" replace />
  }
  if (requireOrgWide && !dataScope.isOrganizationWide) {
    return (
      <RestrictedAccessView
        title="Organization-Wide Authorization Required"
        message="This governance or organization-wide section is restricted for center-bound accounts without explicit server permission."
      />
    )
  }
  if (
    requiredAnyPermissions &&
    requiredAnyPermissions.length > 0 &&
    !requiredAnyPermissions.some((p) => hasPermission(p as any))
  ) {
    return (
      <RestrictedAccessView
        title="Permission Required"
        message="Your current staff account does not hold backend authorization for this operational module."
      />
    )
  }
  return <>{children}</>
}

const FarmerOnlyRoute: React.FC<{
  requireApproved?: boolean
  children: React.ReactNode
}> = ({ requireApproved = true, children }) => {
  const { isFarmer, isPendingFarmer, user } = useAuth()
  if (!isFarmer) {
    return <Navigate to="/dashboard" replace />
  }
  const memStatus = String(user?.membershipStatus || user?.status || '').toUpperCase()
  const isBlockedPending =
    Boolean(isPendingFarmer) ||
    ['PENDING_APPROVAL', 'REJECTED', 'SUSPENDED', 'UNREGISTERED'].includes(memStatus)
  if (requireApproved && isBlockedPending) {
    return <Navigate to="/farmer/home" replace />
  }
  return <>{children}</>
}

const RoleLandingRedirect: React.FC = () => {
  const { isFarmer } = useAuth()
  return <Navigate to={isFarmer ? '/farmer/home' : '/dashboard'} replace />
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <Suspense fallback={<PageLoader />}>
            <Routes>
              {/* Public Auth & Legal Routes */}
              <Route path="/login" element={<Login />} />
              <Route path="/activate" element={<ActivationPage />} />
              <Route path="/privacy" element={<PrivacyPolicyPage />} />
              <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
              <Route path="/account-deletion" element={<AccountDeletionPage />} />
              <Route path="/delete-account" element={<AccountDeletionPage />} />

              {/* Protected Unified Dairy Operations & Farmer Portal */}
              <Route path="/" element={<AdminLayout />}>
                <Route index element={<RoleLandingRedirect />} />

                {/* Strictly Isolated Farmer Self-Service Routes */}
                <Route path="farmer/home" element={<FarmerOnlyRoute requireApproved={false}><FarmerPortal initialSection="HOME" /></FarmerOnlyRoute>} />
                <Route path="farmer/collections" element={<FarmerOnlyRoute requireApproved={true}><FarmerPortal initialSection="COLLECTIONS" /></FarmerOnlyRoute>} />
                <Route path="farmer/ledger" element={<FarmerOnlyRoute requireApproved={true}><FarmerPortal initialSection="LEDGER" /></FarmerOnlyRoute>} />
                <Route path="farmer/bills" element={<FarmerOnlyRoute requireApproved={true}><FarmerPortal initialSection="BILLS" /></FarmerOnlyRoute>} />
                <Route path="farmer/bonus" element={<FarmerOnlyRoute requireApproved={true}><FarmerPortal initialSection="BONUS" /></FarmerOnlyRoute>} />

                {/* Dairy Support & Helpdesk (Shared layout with strict server & state isolation per role) */}
                <Route path="support" element={<SupportHelpdesk />} />

                {/* Permission-Scoped Staff Operational Routes (Blocked for FARMER_CUSTOMER) */}
                <Route path="dashboard" element={<StaffOnlyRoute><Dashboard /></StaffOnlyRoute>} />
                <Route path="customers/approvals" element={<StaffOnlyRoute requiredAnyPermissions={['customers:approve', 'customers:reconcile', 'APPROVE_REGISTRATIONS']}><PendingApprovals /></StaffOnlyRoute>} />
                <Route path="customers/directory" element={<StaffOnlyRoute requiredAnyPermissions={['customers:read']}><CustomerDirectory /></StaffOnlyRoute>} />
                <Route path="customers/buyers" element={<StaffOnlyRoute requiredAnyPermissions={['customers:buyer_read', 'customers:buyer_manage']}><BuyerManagement /></StaffOnlyRoute>} />
                <Route path="customers/detail/:id" element={<StaffOnlyRoute requiredAnyPermissions={['customers:read']}><CustomerDetail /></StaffOnlyRoute>} />
                <Route path="biometrics/face-enrollment" element={<StaffOnlyRoute requiredAnyPermissions={['biometrics:manage', 'customers:identify_face', 'MANAGE_FACE_ENROLLMENT']}><FaceEnrollmentList /></StaffOnlyRoute>} />
                <Route path="rfid/cards" element={<StaffOnlyRoute requiredAnyPermissions={['rfid:manage', 'rfid:manage_dairy_debit_cards', 'MANAGE_RFID']}><RfidManagement /></StaffOnlyRoute>} />
                <Route path="collection/live" element={<StaffOnlyRoute requiredAnyPermissions={['collections:intake', 'MANAGE_COLLECTIONS']}><LiveCollectionCounter /></StaffOnlyRoute>} />
                <Route path="collection/sessions" element={<StaffOnlyRoute requiredAnyPermissions={['sessions:manage', 'collections:read', 'collections:intake']}><CollectionSessions /></StaffOnlyRoute>} />
                <Route path="collection/register" element={<StaffOnlyRoute requiredAnyPermissions={['collections:read', 'collections:intake', 'collections:view_all']}><MilkCollectionRegister /></StaffOnlyRoute>} />
                <Route path="milk-sales" element={<StaffOnlyRoute requiredAnyPermissions={['sales:read', 'sales:retail', 'sales:milk_debit', 'dispatch:read', 'dispatch:manage']}><MilkSalesAndDispatch /></StaffOnlyRoute>} />
                <Route path="quality/analytics" element={<StaffOnlyRoute requiredAnyPermissions={['collections:read', 'collections:view_all', 'reports:dairy_read']}><QualityAnalytics /></StaffOnlyRoute>} />
                <Route path="rate-charts" element={<StaffOnlyRoute requiredAnyPermissions={['VIEW_RATE_CHARTS', 'rate_charts:read', 'rate_charts:manage', 'MANAGE_RATE_CHARTS']}><RateChartManagement /></StaffOnlyRoute>} />
                <Route path="advances" element={<StaffOnlyRoute requiredAnyPermissions={['advances:read', 'advances:disburse', 'advances:approve', 'billing:manage']}><AdvancesManagement /></StaffOnlyRoute>} />
                <Route path="bonus" element={<StaffOnlyRoute requiredAnyPermissions={['bonus:read', 'bonus:manage', 'bonus:approve', 'billing:manage']}><AnnualBonusManagement /></StaffOnlyRoute>} />
                <Route path="ledger" element={<StaffOnlyRoute requiredAnyPermissions={['ledger:read', 'billing:manage', 'VIEW_LEDGER']}><CustomerLedgerView /></StaffOnlyRoute>} />
                <Route path="billing" element={<StaffOnlyRoute requiredAnyPermissions={['billing:read', 'billing:manage', 'GENERATE_BILLS']}><BillingManagement /></StaffOnlyRoute>} />
                <Route path="payments" element={<StaffOnlyRoute requiredAnyPermissions={['billing:read', 'payouts:maker', 'payouts:approve', 'RECONCILE_PAYMENTS']}><PaymentRegister /></StaffOnlyRoute>} />
                <Route path="cash-bank-book" element={<StaffOnlyRoute requiredAnyPermissions={['accounts:cashbook_read', 'reports:dairy_read', 'billing:read']}><CashBankBook /></StaffOnlyRoute>} />
                <Route path="feed/inventory" element={<StaffOnlyRoute requiredAnyPermissions={['feed:manage', 'feed:sale', 'feed:read', 'MANAGE_FEED_INVENTORY']}><FeedInventory /></StaffOnlyRoute>} />
                <Route path="feed/sales" element={<StaffOnlyRoute requiredAnyPermissions={['feed:sale', 'feed:manage', 'feed:sell', 'RECORD_FEED_SALES']}><FeedInventory /></StaffOnlyRoute>} />
                <Route path="dairy-store/products" element={<StaffOnlyRoute requiredAnyPermissions={['dairy_store:read', 'dairy_store:manage']}><DairyStoreProducts /></StaffOnlyRoute>} />
                <Route path="dairy-store/orders" element={<StaffOnlyRoute requiredAnyPermissions={['dairy_orders:read', 'dairy_orders:manage']}><DairyOrdersPage /></StaffOnlyRoute>} />
                <Route path="devices" element={<StaffOnlyRoute requiredAnyPermissions={['devices:read', 'devices:manage', 'collections:intake', 'MANAGE_DEVICES']}><DeviceManagement /></StaffOnlyRoute>} />
                <Route path="reports" element={<StaffOnlyRoute requiredAnyPermissions={['reports:dairy_read', 'reports:read', 'VIEW_REPORTS']}><ReportsHub /></StaffOnlyRoute>} />
                <Route path="staff" element={<StaffOnlyRoute requiredAnyPermissions={['dairy:read_staff', 'dairy:manage_staff', 'MANAGE_STAFF']}><StaffManagement /></StaffOnlyRoute>} />
                <Route path="hr/employees" element={<StaffOnlyRoute requiredAnyPermissions={['dairy:read_staff', 'dairy:manage_staff', 'MANAGE_STAFF', 'accounts:cashbook_read', 'collections:adjust']}><EmployeesDirectory /></StaffOnlyRoute>} />
                <Route path="hr/attendance" element={<StaffOnlyRoute requiredAnyPermissions={['dairy:read_staff', 'dairy:manage_staff', 'MANAGE_STAFF', 'accounts:cashbook_read', 'collections:adjust']}><AttendanceManagement /></StaffOnlyRoute>} />
                <Route path="hr/payroll" element={<StaffOnlyRoute requiredAnyPermissions={['dairy:read_staff', 'dairy:manage_staff', 'MANAGE_STAFF', 'accounts:cashbook_read', 'billing:manage']}><PayrollManagement /></StaffOnlyRoute>} />
                <Route path="audit" element={<StaffOnlyRoute requiredAnyPermissions={['audit:read', 'VIEW_AUDIT_LOGS']}><AuditLogViewer /></StaffOnlyRoute>} />
                <Route path="profile" element={<StaffOnlyRoute><DairyProfilePage /></StaffOnlyRoute>} />
              </Route>

              {/* Catch-all */}
              <Route path="*" element={<RoleLandingRedirect />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  )
}

export default App
