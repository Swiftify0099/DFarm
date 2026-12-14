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
const PaymentRegister = lazy(() =>
  import('@/pages/payments/PaymentRegister').then((m) => ({ default: m.PaymentRegister }))
)
const DeviceManagement = lazy(() =>
  import('@/pages/devices/DeviceManagement').then((m) => ({ default: m.DeviceManagement }))
)
const StaffManagement = lazy(() =>
  import('@/pages/staff/StaffManagement').then((m) => ({ default: m.StaffManagement }))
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
      backgroundColor: '#FFF5EE',
      color: '#817A75',
      fontSize: '14px',
      fontWeight: 600,
    }}
  >
    Loading DFarm Workspace...
  </div>
)

const StaffOnlyRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isFarmer } = useAuth()
  if (isFarmer) {
    return <Navigate to="/farmer/home" replace />
  }
  return <>{children}</>
}

const FarmerOnlyRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isFarmer } = useAuth()
  if (!isFarmer) {
    return <Navigate to="/dashboard" replace />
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

              {/* Protected Unified Dairy Operations & Farmer Portal */}
              <Route path="/" element={<AdminLayout />}>
                <Route index element={<RoleLandingRedirect />} />

                {/* Strictly Isolated Farmer Self-Service Routes */}
                <Route path="farmer/home" element={<FarmerOnlyRoute><FarmerPortal initialSection="HOME" /></FarmerOnlyRoute>} />
                <Route path="farmer/collections" element={<FarmerOnlyRoute><FarmerPortal initialSection="COLLECTIONS" /></FarmerOnlyRoute>} />
                <Route path="farmer/ledger" element={<FarmerOnlyRoute><FarmerPortal initialSection="LEDGER" /></FarmerOnlyRoute>} />
                <Route path="farmer/bills" element={<FarmerOnlyRoute><FarmerPortal initialSection="BILLS" /></FarmerOnlyRoute>} />
                <Route path="farmer/bonus" element={<FarmerOnlyRoute><FarmerPortal initialSection="BONUS" /></FarmerOnlyRoute>} />

                {/* Dairy Support & Helpdesk (Shared layout with strict server & state isolation per role) */}
                <Route path="support" element={<SupportHelpdesk />} />

                {/* Staff-Only Operational Routes (Blocked for FARMER_CUSTOMER) */}
                <Route path="dashboard" element={<StaffOnlyRoute><Dashboard /></StaffOnlyRoute>} />
                <Route path="customers/approvals" element={<StaffOnlyRoute><PendingApprovals /></StaffOnlyRoute>} />
                <Route path="customers/directory" element={<StaffOnlyRoute><CustomerDirectory /></StaffOnlyRoute>} />
                <Route path="customers/detail/:id" element={<StaffOnlyRoute><CustomerDetail /></StaffOnlyRoute>} />
                <Route path="biometrics/face-enrollment" element={<StaffOnlyRoute><FaceEnrollmentList /></StaffOnlyRoute>} />
                <Route path="rfid/cards" element={<StaffOnlyRoute><RfidManagement /></StaffOnlyRoute>} />
                <Route path="collection/live" element={<StaffOnlyRoute><LiveCollectionCounter /></StaffOnlyRoute>} />
                <Route path="collection/sessions" element={<StaffOnlyRoute><CollectionSessions /></StaffOnlyRoute>} />
                <Route path="collection/register" element={<StaffOnlyRoute><MilkCollectionRegister /></StaffOnlyRoute>} />
                <Route path="milk-sales" element={<StaffOnlyRoute><MilkSalesAndDispatch /></StaffOnlyRoute>} />
                <Route path="quality/analytics" element={<StaffOnlyRoute><QualityAnalytics /></StaffOnlyRoute>} />
                <Route path="rate-charts" element={<StaffOnlyRoute><RateChartManagement /></StaffOnlyRoute>} />
                <Route path="advances" element={<StaffOnlyRoute><AdvancesManagement /></StaffOnlyRoute>} />
                <Route path="bonus" element={<StaffOnlyRoute><AnnualBonusManagement /></StaffOnlyRoute>} />
                <Route path="ledger" element={<StaffOnlyRoute><CustomerLedgerView /></StaffOnlyRoute>} />
                <Route path="billing" element={<StaffOnlyRoute><BillingManagement /></StaffOnlyRoute>} />
                <Route path="payments" element={<StaffOnlyRoute><PaymentRegister /></StaffOnlyRoute>} />
                <Route path="cash-bank-book" element={<StaffOnlyRoute><CashBankBook /></StaffOnlyRoute>} />
                <Route path="feed/inventory" element={<StaffOnlyRoute><FeedInventory /></StaffOnlyRoute>} />
                <Route path="feed/sales" element={<StaffOnlyRoute><FeedInventory /></StaffOnlyRoute>} />
                <Route path="devices" element={<StaffOnlyRoute><DeviceManagement /></StaffOnlyRoute>} />
                <Route path="reports" element={<StaffOnlyRoute><ReportsHub /></StaffOnlyRoute>} />
                <Route path="staff" element={<StaffOnlyRoute><StaffManagement /></StaffOnlyRoute>} />
                <Route path="audit" element={<StaffOnlyRoute><AuditLogViewer /></StaffOnlyRoute>} />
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
