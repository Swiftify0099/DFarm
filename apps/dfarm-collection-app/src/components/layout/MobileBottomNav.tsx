import React, { useState, useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useKioskOverlay } from './CollectionAppShell'
import { useHardware } from '@/context/HardwareContext'
import { useAuth } from '@/context/AuthContext'
import {
  Home,
  RefreshCw,
  Settings,
  MoreHorizontal,
  Users,
  Clock,
  Cpu,
  LogOut,
  X,
  User,
  Wallet,
} from 'lucide-react'

export const MobileBottomNav: React.FC = () => {
  const { activeOverlay, openOverlay, closeOverlay } = useKioskOverlay()
  const { offlineQueueCount } = useHardware()
  const { operator, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [moreOpen, setMoreOpen] = useState(false)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && moreOpen) {
        setMoreOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [moreOpen])

  const isHomeActive = !moreOpen && activeOverlay === null && location.pathname === '/collection'
  const isSyncActive = !moreOpen && activeOverlay === 'SYNC'
  const isSettingsActive = !moreOpen && activeOverlay === 'SETTINGS'
  const isMoreActive =
    moreOpen ||
    activeOverlay === 'CUSTOMERS' ||
    activeOverlay === 'LEDGER_FEED' ||
    activeOverlay === 'SESSIONS' ||
    activeOverlay === 'DEVICES' ||
    location.pathname === '/ledger-feed'

  const handleHome = () => {
    setMoreOpen(false)
    closeOverlay()
    navigate('/collection')
  }

  const handleOpenModule = (overlay: 'CUSTOMERS' | 'LEDGER_FEED' | 'SESSIONS' | 'DEVICES' | 'SYNC' | 'SETTINGS') => {
    setMoreOpen(false)
    openOverlay(overlay)
  }

  const handleLogout = () => {
    setMoreOpen(false)
    closeOverlay()
    logout()
    navigate('/login')
  }

  return (
    <>
      {moreOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden bg-[#211B18]/45 backdrop-blur-[2px] flex items-end"
          onClick={() => setMoreOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="More terminal options"
        >
          <div
            className="w-full bg-dfarm-surface rounded-t-3xl border-t border-dfarm-border shadow-2xl p-4 pb-[calc(5.25rem+env(safe-area-inset-bottom))] space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2.5 border-b border-dfarm-border">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-full bg-dfarm-peach flex items-center justify-center text-dfarm-orange shrink-0">
                  <User className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-dfarm-text truncate">
                    {operator?.fullName || 'Collection Operator'}
                  </p>
                  <p className="text-[11px] text-dfarm-text-muted truncate">
                    {operator?.dairyName || 'Authorized Dairy'} • {operator?.dairyCode || 'DAIRY'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-dfarm-text-muted hover:text-dfarm-text hover:bg-dfarm-peach/50"
                aria-label="Close menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-1.5">
              <button
                type="button"
                onClick={() => handleOpenModule('CUSTOMERS')}
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-dfarm-surface-alt hover:bg-dfarm-peach/50 border border-dfarm-border flex items-center justify-between text-left transition-colors"
              >
                <span className="flex items-center gap-3">
                  <Users className="w-4 h-4 text-dfarm-orange" />
                  <span className="text-sm font-semibold text-dfarm-text">Customer Directory</span>
                </span>
                <span className="text-[11px] font-mono font-bold text-dfarm-orange bg-dfarm-peach/70 px-1.5 py-0.5 rounded">
                  F2
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleOpenModule('LEDGER_FEED')}
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-dfarm-surface-alt hover:bg-dfarm-peach/50 border border-dfarm-border flex items-center justify-between text-left transition-colors"
              >
                <span className="flex items-center gap-3">
                  <Wallet className="w-4 h-4 text-dfarm-orange" />
                  <span className="text-sm font-semibold text-dfarm-text">Customer Ledger & Feed</span>
                </span>
                <span className="text-[11px] font-mono font-bold text-dfarm-orange bg-dfarm-peach/70 px-1.5 py-0.5 rounded">
                  F7
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleOpenModule('SESSIONS')}
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-dfarm-surface-alt hover:bg-dfarm-peach/50 border border-dfarm-border flex items-center justify-between text-left transition-colors"
              >
                <span className="flex items-center gap-3">
                  <Clock className="w-4 h-4 text-dfarm-orange" />
                  <span className="text-sm font-semibold text-dfarm-text">Shift Sessions</span>
                </span>
                <span className="text-[11px] font-mono font-bold text-dfarm-orange bg-dfarm-peach/70 px-1.5 py-0.5 rounded">
                  F3
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleOpenModule('DEVICES')}
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-dfarm-surface-alt hover:bg-dfarm-peach/50 border border-dfarm-border flex items-center justify-between text-left transition-colors"
              >
                <span className="flex items-center gap-3">
                  <Cpu className="w-4 h-4 text-dfarm-orange" />
                  <span className="text-sm font-semibold text-dfarm-text">Hardware Diagnostics</span>
                </span>
                <span className="text-[11px] font-mono font-bold text-dfarm-orange bg-dfarm-peach/70 px-1.5 py-0.5 rounded">
                  F4
                </span>
              </button>

              <button
                type="button"
                onClick={handleLogout}
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 flex items-center justify-between text-left transition-colors mt-1"
              >
                <span className="flex items-center gap-3">
                  <LogOut className="w-4 h-4 text-rose-600" />
                  <span className="text-sm font-bold text-rose-700">End Shift / Logout</span>
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 inset-x-0 z-40 lg:hidden bg-dfarm-surface/95 backdrop-blur-md border-t border-dfarm-border shadow-[0_-6px_22px_rgba(33,27,24,0.08)] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-4 items-center max-w-md mx-auto px-2 py-1">
          <button
            type="button"
            onClick={handleHome}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
              isHomeActive
                ? 'text-dfarm-orange font-bold'
                : 'text-dfarm-text-muted hover:text-dfarm-text font-medium'
            }`}
          >
            <Home className="w-5 h-5" />
            <span className="text-[11px] leading-tight">Home</span>
          </button>

          <button
            type="button"
            onClick={() => handleOpenModule('SYNC')}
            className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
              isSyncActive
                ? 'text-dfarm-orange font-bold'
                : 'text-dfarm-text-muted hover:text-dfarm-text font-medium'
            }`}
          >
            <div className="relative">
              <RefreshCw className="w-5 h-5" />
              {offlineQueueCount > 0 && (
                <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-dfarm-orange text-white text-[9px] font-bold flex items-center justify-center">
                  {offlineQueueCount > 99 ? '99+' : offlineQueueCount}
                </span>
              )}
            </div>
            <span className="text-[11px] leading-tight">Sync</span>
          </button>

          <button
            type="button"
            onClick={() => handleOpenModule('SETTINGS')}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
              isSettingsActive
                ? 'text-dfarm-orange font-bold'
                : 'text-dfarm-text-muted hover:text-dfarm-text font-medium'
            }`}
          >
            <Settings className="w-5 h-5" />
            <span className="text-[11px] leading-tight">Settings</span>
          </button>

          <button
            type="button"
            onClick={() => setMoreOpen((prev) => !prev)}
            aria-expanded={moreOpen}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
              isMoreActive
                ? 'text-dfarm-orange font-bold'
                : 'text-dfarm-text-muted hover:text-dfarm-text font-medium'
            }`}
          >
            <MoreHorizontal className="w-5 h-5" />
            <span className="text-[11px] leading-tight">More</span>
          </button>
        </div>
      </nav>
    </>
  )
}
