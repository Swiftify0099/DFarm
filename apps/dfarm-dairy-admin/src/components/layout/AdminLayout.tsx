import React, { useState, useCallback } from 'react'
import { Outlet, Navigate } from 'react-router-dom'
import { AlertTriangle, RefreshCw, ShieldAlert } from 'lucide-react'
import { Header } from './Header'
import { Sidebar } from './Sidebar'
import { useAuth } from '@/context/AuthContext'

export const AdminLayout: React.FC = () => {
  const { isAuthenticated, isLoading, amcEntitlement, refreshSession } = useAuth()
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false)
  const [isRefreshingAmc, setIsRefreshingAmc] = useState(false)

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
      <div className="min-h-screen flex items-center justify-center bg-[#FFF5EE] text-[#817A75]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-[#FF6A00] border-t-transparent rounded-full animate-spin" />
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
    <div className="min-h-screen bg-[#FFF5EE] flex">
      {/* Sidebar Navigation */}
      <Sidebar isOpen={mobileSidebarOpen} onClose={handleCloseSidebar} />

      {/* Main Content Pane */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-72">
        <Header onToggleMobileSidebar={handleToggleSidebar} />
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
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
