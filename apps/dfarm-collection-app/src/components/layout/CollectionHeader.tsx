import React from 'react'
import { useAuth } from '@/context/AuthContext'
import { useHardware } from '@/context/HardwareContext'
import { useKioskOverlay } from './CollectionAppShell'
import { DfarmCollectionLogo } from '@/assets/illustrations'
import { ClayButton } from '@/components/ui'
import {
  RefreshCw,
  LogOut,
  User,
  Clock,
  Settings,
  AlertTriangle,
  Sun,
  Moon,
  Calendar,
  LayoutGrid,
  Cpu,
  ListTodo,
  Wallet,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function formatBusinessDateDisplay(isoDate?: string | null): string | null {
  if (!isoDate) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim())
  if (!match) return isoDate
  const year = match[1]
  const monthIdx = Number(match[2]) - 1
  const day = match[3]
  const monthLabel = MONTHS[monthIdx]
  if (!monthLabel) return isoDate
  return `${day} ${monthLabel} ${year}`
}

export const CollectionHeader: React.FC = () => {
  const { operator, logout } = useAuth()
  const { activeSession, isNetworkOnline, offlineQueueCount, amcEntitlement, serverTimeContext } = useHardware()
  const { activeOverlay, openOverlay, closeOverlay } = useKioskOverlay()
  const navigate = useNavigate()

  const handleLogout = () => {
    logout()
    navigate('/login')
  }

  const amcWarningState =
    amcEntitlement &&
    ['GRACE_PERIOD', 'RENEWAL_DUE', 'EXPIRED', 'SUSPENDED', 'CANCELLED'].includes(amcEntitlement.amcStatus)
      ? amcEntitlement.amcStatus
      : null

  const formattedDate = formatBusinessDateDisplay(
    serverTimeContext?.businessDate || activeSession?.businessDate || activeSession?.date
  )

  const navItems: Array<{
    key: 'CUSTOMERS' | 'LEDGER_FEED' | 'SESSIONS' | 'DEVICES' | 'SYNC' | 'SETTINGS'
    label: string
    ariaLabel?: string
    shortcut: string
    icon: React.ElementType
    badgeCount?: number
  }> = [
    { key: 'CUSTOMERS', label: 'Directory', shortcut: 'F2', icon: LayoutGrid },
    {
      key: 'LEDGER_FEED',
      label: 'Ledger & Feed',
      ariaLabel: 'Customer Ledger & Feed',
      shortcut: 'F7',
      icon: Wallet,
    },
    { key: 'SESSIONS', label: 'Shifts', shortcut: 'F3', icon: Clock },
    { key: 'DEVICES', label: 'Hardware', shortcut: 'F4', icon: Cpu },
    {
      key: 'SYNC',
      label: 'Queue',
      shortcut: 'F5',
      icon: ListTodo,
      badgeCount: offlineQueueCount > 0 ? offlineQueueCount : undefined,
    },
    { key: 'SETTINGS', label: 'Settings', shortcut: 'F6', icon: Settings },
  ]

  return (
    <header className="relative z-30 bg-dfarm-surface/95 backdrop-blur-md border-b border-dfarm-border shadow-[0_4px_20px_-8px_rgba(245,138,56,0.14)] shrink-0 pt-[env(safe-area-inset-top)]">
      {/* Primary Top Bar */}
      <div className="max-w-[1720px] mx-auto px-3 sm:px-4 lg:px-5 h-14 lg:h-[64px] flex items-center justify-between gap-2 lg:gap-3">
        {/* Left: Brand, Dairy Identity, Active Shift, Business Date */}
        <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
          <button
            type="button"
            onClick={() => {
              closeOverlay()
              navigate('/collection')
            }}
            title="DFarm Collection Counter (F1)"
            className="flex items-center gap-2 sm:gap-2.5 text-left cursor-pointer shrink-0"
          >
            <DfarmCollectionLogo size={34} className="shrink-0" />
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-extrabold text-dfarm-text tracking-tight leading-none">
                DFarm Collection
              </h1>
              <p className="text-[10px] sm:text-[11px] text-dfarm-text-muted font-medium truncate max-w-[155px] sm:max-w-[210px] mt-0.5">
                {operator?.dairyName || 'Authorized Dairy Cooperative'} •{' '}
                <span className="font-bold text-dfarm-orange">{operator?.dairyCode || 'DAIRY'}</span>
              </p>
            </div>
          </button>

          {/* Desktop Active Shift & Session Code */}
          <div className="hidden lg:flex items-center gap-2.5 border-l border-dfarm-border pl-3.5 shrink-0">
            {activeSession ? (
              <button
                type="button"
                onClick={() => openOverlay('SESSIONS')}
                title="Manage Shift Sessions (F3)"
                className="flex items-center gap-2 px-2.5 py-1 rounded-xl hover:bg-dfarm-peach/40 transition-colors text-left cursor-pointer"
              >
                {activeSession.shift === 'MORNING' ? (
                  <Sun className="w-4 h-4 text-dfarm-orange shrink-0" />
                ) : (
                  <Moon className="w-4 h-4 text-indigo-600 shrink-0" />
                )}
                <div className="leading-tight">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-extrabold text-dfarm-text uppercase tracking-wide">
                      {activeSession.shift} SHIFT
                    </span>
                    {activeSession.status === 'CLOSED' && (
                      <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 border border-amber-300">
                        CLOSED
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] text-dfarm-text-muted font-mono block">
                    {activeSession.sessionCode}
                  </span>
                </div>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openOverlay('SESSIONS')}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-50 text-amber-900 border border-amber-200 text-xs font-bold hover:bg-amber-100 transition-colors cursor-pointer"
                title={serverTimeContext?.nextWindowLabel || 'View Shift Sessions (F3)'}
              >
                <Clock className="w-3.5 h-3.5 text-amber-700" />
                <span>{serverTimeContext?.isCollectionOpen ? 'Shift Syncing' : 'Collection Closed'}</span>
              </button>
            )}

            {formattedDate && (
              <div className="hidden xl:flex items-center gap-1.5 text-xs text-dfarm-text-muted border-l border-dfarm-border pl-3 font-medium">
                <Calendar className="w-3.5 h-3.5 text-dfarm-orange shrink-0" />
                <span className="text-dfarm-text font-semibold whitespace-nowrap">{formattedDate}</span>
                <span className="text-[10px] font-mono text-dfarm-text-muted">
                  {serverTimeContext?.timezone || activeSession?.timezone || operator?.timezone || 'Asia/Kolkata'}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Center/Right Status + Desktop 5-Module Icon Ribbon + Operator */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          {/* AMC Warning Badge */}
          {amcWarningState && (
            <button
              type="button"
              onClick={() => openOverlay('SETTINGS')}
              className={`hidden md:flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                amcEntitlement?.collectionAccess === 'BLOCKED' || amcEntitlement?.collectionAccess === 'READ_ONLY'
                  ? 'bg-rose-50 text-rose-700 border-rose-300'
                  : 'bg-amber-50 text-amber-800 border-amber-300'
              }`}
              title={amcEntitlement?.warningBanner || `AMC Status: ${amcWarningState}`}
            >
              <AlertTriangle className="w-3 h-3 shrink-0" />
              <span>AMC: {amcWarningState}</span>
            </button>
          )}

          {/* Offline Queue Badge (Visible across viewports when > 0) */}
          {offlineQueueCount > 0 ? (
            <button
              type="button"
              onClick={() => openOverlay('SYNC')}
              className="flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-full bg-dfarm-peach text-dfarm-orange-hover text-[11px] font-bold cursor-pointer border border-dfarm-orange/30 animate-pulse"
              title="Click to view offline queue (F5)"
            >
              <RefreshCw className="w-3 h-3 animate-spin shrink-0" />
              <span>{offlineQueueCount} Offline</span>
            </button>
          ) : (
            <div className="hidden 2xl:flex items-center gap-1.5 text-[11px] text-dfarm-text-muted font-semibold px-2 py-1">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span>All Synced</span>
            </div>
          )}

          {/* Online / Offline Status Pill */}
          <div
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] sm:text-xs font-bold border ${
              isNetworkOnline
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-rose-50 text-rose-700 border-rose-200'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                isNetworkOnline ? 'bg-emerald-500' : 'bg-rose-500'
              }`}
            />
            <span>{isNetworkOnline ? 'Online' : 'Offline'}</span>
          </div>

          {/* Desktop 5-Module Operational Navigation (Icon-over-Label matching mockup) */}
          <nav
            aria-label="Kiosk modules"
            className="hidden lg:flex items-center gap-1 border-l border-dfarm-border pl-2.5 ml-1"
          >
            {navItems.map((item) => {
              const Icon = item.icon
              const isActive = activeOverlay === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => openOverlay(item.key)}
                  title={`${item.ariaLabel || item.label} (${item.shortcut})`}
                  aria-label={item.ariaLabel || item.label}
                  className={`relative px-2.5 py-1 rounded-xl flex flex-col items-center justify-center min-w-[54px] transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-dfarm-peach/80 text-dfarm-orange-hover'
                      : 'text-dfarm-text hover:bg-dfarm-peach/40 hover:text-dfarm-orange'
                  }`}
                >
                  <Icon className="w-4 h-4 mb-0.5" />
                  <span className="text-[10px] font-semibold leading-none">{item.label}</span>
                  {item.badgeCount !== undefined && (
                    <span className="absolute -top-0.5 right-1 min-w-[15px] h-[15px] px-1 rounded-full bg-dfarm-orange text-white text-[9px] font-bold flex items-center justify-center">
                      {item.badgeCount}
                    </span>
                  )}
                </button>
              )
            })}
          </nav>

          {/* Operator Profile & Logout */}
          <div className="flex items-center gap-1.5 sm:gap-2 border-l border-dfarm-border pl-2 sm:pl-2.5">
            <div className="text-right hidden xl:block leading-tight max-w-[125px]">
              <p className="text-xs font-bold text-dfarm-text truncate">
                {operator?.fullName || 'Collection Operator'}
              </p>
              <p className="text-[10px] text-dfarm-text-muted capitalize truncate">
                {operator?.role?.replace(/_/g, ' ').toLowerCase() || 'Operator'}
              </p>
            </div>

            <div
              className="hidden sm:flex w-8 h-8 rounded-full bg-dfarm-peach items-center justify-center text-dfarm-orange font-bold text-xs border border-dfarm-border shrink-0"
              title={`${operator?.fullName || 'Operator'} (${operator?.role || 'Operator'})`}
            >
              <User className="w-4 h-4" />
            </div>

            <ClayButton
              variant="ghost"
              size="sm"
              onClick={handleLogout}
              title="End Shift / Logout"
              aria-label="End Shift / Logout"
              className="min-w-[40px] min-h-[40px] sm:min-w-[36px] sm:min-h-[36px] text-dfarm-text-muted hover:text-rose-600 p-1.5 rounded-xl"
            >
              <LogOut className="w-4 h-4" />
            </ClayButton>
          </div>
        </div>
      </div>

      {/* Mobile & Tablet Compact Shift + Business Date + Sync Status Sub-Strip */}
      <div className="lg:hidden bg-dfarm-cream/90 border-t border-dfarm-border px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-2 shrink-0">
          {activeSession ? (
            <button
              type="button"
              onClick={() => openOverlay('SESSIONS')}
              className="flex items-center gap-1.5 font-bold text-dfarm-text bg-dfarm-surface px-2.5 py-1 rounded-lg border border-dfarm-border shadow-2xs shrink-0"
            >
              {activeSession.shift === 'MORNING' ? (
                <Sun className="w-3.5 h-3.5 text-dfarm-orange" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-indigo-600" />
              )}
              <span>{activeSession.shift}</span>
              <span className="font-mono text-[10px] text-dfarm-text-muted">{activeSession.sessionCode}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openOverlay('SESSIONS')}
              className="flex items-center gap-1 font-bold text-amber-900 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg shrink-0"
            >
              <Clock className="w-3 h-3 text-amber-700" />
              <span>{serverTimeContext?.isCollectionOpen ? 'Shift Syncing' : 'Closed'}</span>
            </button>
          )}

          {formattedDate && (
            <span className="flex items-center gap-1 text-dfarm-text-muted font-medium whitespace-nowrap">
              <Calendar className="w-3 h-3 text-dfarm-orange" />
              <span>{formattedDate}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {amcWarningState && (
            <button
              type="button"
              onClick={() => openOverlay('SETTINGS')}
              className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 font-bold text-[10px]"
            >
              <AlertTriangle className="w-3 h-3" />
              <span>AMC: {amcWarningState}</span>
            </button>
          )}
          <span className="text-[10px] font-semibold text-dfarm-text-muted whitespace-nowrap">
            {offlineQueueCount > 0 ? `${offlineQueueCount} Pending Sync` : 'All Synced'}
          </span>
        </div>
      </div>
    </header>
  )
}
