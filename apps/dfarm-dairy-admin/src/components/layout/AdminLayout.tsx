import React, { useState, useCallback, useMemo } from 'react'
import { Outlet, Navigate, NavLink, useLocation } from 'react-router-dom'
import {
  AlertTriangle,
  RefreshCw,
  ShieldAlert,
  LayoutDashboard,
  Droplet,
  HandCoins,
  Truck,
  FileText,
  Package,
  BarChart3,
  LifeBuoy,
  Home,
} from 'lucide-react'
import { Header } from './Header'
import { Sidebar } from './Sidebar'
import { ErrorBoundary } from '@/components/ui/ErrorBoundary'
import { useAuth } from '@/context/AuthContext'

export const AdminLayout: React.FC = () => {
  const {
    isAuthenticated,
    isLoading,
    isFarmer,
    isPendingFarmer,
    isOnline,
    dataScope,
    user,
    hasPermission,
    amcEntitlement,
    refreshSession,
  } = useAuth()
  const location = useLocation()
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false)
  const [isRefreshingAmc, setIsRefreshingAmc] = useState(false)

  const mobileTabs = useMemo(() => {
    if (isFarmer) {
      const memStatus = String(user?.membershipStatus || user?.status || '').toUpperCase()
      const pendingRestricted =
        Boolean(isPendingFarmer) ||
        ['PENDING_APPROVAL', 'REJECTED', 'SUSPENDED', 'UNREGISTERED'].includes(memStatus)
      if (pendingRestricted) {
        return [
          { to: '/farmer/home', label: 'Home', icon: <Home size={18} /> },
          { to: '/support', label: 'Help', icon: <LifeBuoy size={18} /> },
        ]
      }
      return [
        { to: '/farmer/home', label: 'Home', icon: <Home size={18} /> },
        { to: '/farmer/collections', label: 'Diary', icon: <Droplet size={18} /> },
        { to: '/farmer/ledger', label: 'Khata', icon: <HandCoins size={18} /> },
        { to: '/farmer/bills', label: 'Bills', icon: <FileText size={18} /> },
        { to: '/support', label: 'Help', icon: <LifeBuoy size={18} /> },
      ]
    }
    const tabs: Array<{ to: string; label: string; icon: React.ReactNode }> = [
      { to: '/dashboard', label: 'Home', icon: <LayoutDashboard size={18} /> },
    ]
    if (hasPermission('collections:intake' as any)) {
      tabs.push({ to: '/collection/live', label: 'Collect', icon: <Droplet size={18} /> })
    } else if (hasPermission('collections:read' as any) || hasPermission('collections:view_all' as any)) {
      tabs.push({ to: '/collection/register', label: 'Register', icon: <Droplet size={18} /> })
    }
    if (hasPermission('feed:manage' as any) || hasPermission('feed:sale' as any) || hasPermission('feed:read' as any)) {
      tabs.push({ to: '/feed/inventory', label: 'Stock', icon: <Package size={18} /> })
    }
    if (hasPermission('sales:retail' as any) || hasPermission('dispatch:manage' as any)) {
      tabs.push({ to: '/milk-sales', label: 'Sales', icon: <Truck size={18} /> })
    }
    if (hasPermission('advances:read' as any) || hasPermission('advances:disburse' as any) || hasPermission('advances:approve' as any)) {
      tabs.push({ to: '/advances', label: 'Advances', icon: <HandCoins size={18} /> })
    }
    if (hasPermission('reports:dairy_read' as any) || hasPermission('reports:read' as any)) {
      tabs.push({ to: '/reports', label: 'Reports', icon: <BarChart3 size={18} /> })
    }
    if (tabs.length < 4) {
      tabs.push({ to: '/support', label: 'Help', icon: <LifeBuoy size={18} /> })
    }
    return tabs.slice(0, 5)
  }, [hasPermission, isFarmer, isPendingFarmer, user?.membershipStatus, user?.status])

  const handleRefreshAmc = useCallback(async () => {
    setIsRefreshingAmc(true)
    try {
      await refreshSession()
    } finally {
      setIsRefreshingAmc(false)
    }
  }, [refreshSession])

  const handleCloseSidebar = useCallback(() => {
    setMobileSidebarOpen(false)
  }, [])

  const handleToggleSidebar = useCallback(() => {
    setMobileSidebarOpen((prev) => !prev)
  }, [])

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F5EB] text-[#4B6358]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-[#173F33] border-t-transparent rounded-full animate-spin" />
          <p className="text-sm font-semibold">Resolving dairy administrator tenant...</p>
        </div>
      </div>
    )
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />
  }

  const showAmcBanner =
    amcEntitlement &&
    ['RENEWAL_DUE', 'GRACE_PERIOD', 'EXPIRED', 'SUSPENDED', 'CANCELLED', 'NONE'].includes(
      amcEntitlement.amcStatus
    )
  const isBlockedOrReadOnly =
    amcEntitlement?.dairyAdminAccess === 'BLOCKED' || amcEntitlement?.dairyAdminAccess === 'READ_ONLY'

  return (
    <div className="min-h-screen bg-[#F7F5EB] flex overflow-x-hidden">
      {/* Sidebar Navigation */}
      <Sidebar isOpen={mobileSidebarOpen} onClose={handleCloseSidebar} />

      {/* Main Content Pane */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-72">
        <Header onToggleMobileSidebar={handleToggleSidebar} />
        {!isOnline && (
          <div className="px-4 sm:px-6 py-2.5 border-b text-xs bg-red-50 border-red-200 text-red-900 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle size={16} className="text-red-600 shrink-0" />
              <span>
                Offline Mode: Sensitive dairy operations and unverified financial writes are disabled (fail-closed) until connectivity restores.
              </span>
            </div>
          </div>
        )}
        {!isFarmer && dataScope.scopeStatus === 'CENTER_UNASSIGNED' && (
          <div className="px-4 sm:px-6 py-2.5 border-b text-xs bg-amber-50 border-amber-200 text-amber-900 flex items-center gap-2">
            <ShieldAlert size={16} className="text-amber-600 shrink-0" />
            <span>
              <strong>Center Assignment Required:</strong> {dataScope.reason} Ask your Dairy Owner to assign an active collection center.
            </span>
          </div>
        )}
        {showAmcBanner && amcEntitlement && (
          <div
            className={`px-4 sm:px-6 py-2.5 border-b text-xs flex items-center justify-between gap-3 ${
              isBlockedOrReadOnly
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {isBlockedOrReadOnly ? (
                <ShieldAlert size={16} className="text-rose-600 shrink-0" />
              ) : (
                <AlertTriangle size={16} className="text-amber-600 shrink-0" />
              )}
              <span>
                <strong>AMC Status: {amcEntitlement.amcStatus}</strong> ({amcEntitlement.dairyAdminAccess} mode) —{' '}
                {amcEntitlement.warningBanner ||
                  amcEntitlement.suspensionReason ||
                  'Contact DFarm Super Admin to renew your Annual Maintenance Contract.'}
              </span>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {amcEntitlement.expiryDate && (
                <span className="font-mono font-semibold">
                  Expiry: {amcEntitlement.expiryDate}
                </span>
              )}
              <button
                type="button"
                onClick={handleRefreshAmc}
                disabled={isRefreshingAmc}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/80 hover:bg-white border border-current/20 font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw size={12} className={isRefreshingAmc ? 'animate-spin' : ''} />
                <span>Refresh</span>
              </button>
            </div>
          </div>
        )}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-24 lg:pb-8 max-w-7xl mx-auto w-full">
          <ErrorBoundary resetKey={location.pathname}>
            <Outlet />
          </ErrorBoundary>
        </main>

        {/* Mobile Bottom Navigation Bar */}
        <nav
          aria-label="Mobile quick navigation"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#FFFEFA]/95 backdrop-blur-md border-t border-[#DDE9DC] px-2 py-1.5 flex items-center justify-around shadow-lg"
        >
          {mobileTabs.map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center px-2.5 py-1 rounded-xl text-[10px] font-bold transition-colors ${
                  isActive ? 'text-[#173F33] bg-[#DDE9DC]/70' : 'text-[#4B6358]'
                }`
              }
            >
              {tab.icon}
              <span className="mt-0.5">{tab.label}</span>
            </NavLink>
          ))}
        </nav>
      </div>
    </div>
  )
}
