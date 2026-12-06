import React, { Suspense, lazy } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider } from '@/context/AuthContext'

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

              {/* Protected Dairy Admin Routes */}
              <Route path="/" element={<AdminLayout />}>
                <Route index element={<Navigate to="/dashboard" replace />} />
                <Route path="dashboard" element={<Dashboard />} />

                {/* Customer Management */}
                <Route path="customers/approvals" element={<PendingApprovals />} />
                <Route path="customers/directory" element={<CustomerDirectory />} />
                <Route path="customers/detail/:id" element={<CustomerDetail />} />

                {/* Biometrics & Hardware */}
                <Route path="biometrics/face-enrollment" element={<FaceEnrollmentList />} />
                <Route path="rfid/cards" element={<RfidManagement />} />

                {/* Milk Collections & Quality */}
                <Route path="collection/sessions" element={<CollectionSessions />} />
                <Route path="collection/register" element={<MilkCollectionRegister />} />
                <Route path="quality/analytics" element={<QualityAnalytics />} />
                <Route path="rate-charts" element={<RateChartManagement />} />

                {/* Accounts & Settlements */}
                <Route path="ledger" element={<CustomerLedgerView />} />
                <Route path="billing" element={<BillingManagement />} />
                <Route path="payments" element={<PaymentRegister />} />

                {/* Feed & Inventory */}
                <Route path="feed/inventory" element={<FeedInventory />} />
                <Route path="feed/sales" element={<FeedInventory />} />

                {/* Hardware & Sync */}
                <Route path="devices" element={<DeviceManagement />} />

                {/* Governance & Reporting */}
                <Route path="reports" element={<ReportsHub />} />
                <Route path="staff" element={<StaffManagement />} />
                <Route path="audit" element={<AuditLogViewer />} />
                <Route path="profile" element={<DairyProfilePage />} />
              </Route>

              {/* Catch-all */}
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  )
}

export default App
