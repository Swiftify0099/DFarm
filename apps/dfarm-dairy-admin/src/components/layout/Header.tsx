import React, { useState, useMemo, useCallback } from 'react'
import { useAuth } from '@/context/AuthContext'
import { DfarmLogo } from '@/assets/illustrations'
import { Bell, LogOut, Shield, Wifi, WifiOff } from 'lucide-react'
import { ClayBadge } from '@/components/ui'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/api'
import { LanguageSelector } from '@/i18n/I18nContext'

interface HeaderProps {
  onToggleMobileSidebar: () => void
}

export const Header: React.FC<HeaderProps> = ({ onToggleMobileSidebar }) => {
  const {
    user,
    logout,
    timezone,
    serverBusinessDate,
    isAuthenticated,
    isFarmer,
    isOnline,
    hasPermission,
    selectFarmerDairy,
  } = useAuth()
  const [showNotifications, setShowNotifications] = useState(false)
  const [showUserMenu, setShowUserMenu] = useState(false)

  const enabled = isAuthenticated && Boolean(user?.dairyId) && isOnline
  const canReadDevices =
    !isFarmer &&
    (hasPermission('devices:read' as any) ||
      hasPermission('devices:manage' as any) ||
      hasPermission('collections:intake' as any))
  const canReadNotifications = !isFarmer && Array.isArray(user?.permissions) && user.permissions.length > 0

  const { data: notifications = [] } = useQuery({
    queryKey: ['notifications', user?.dairyId],
    queryFn: () => api.notifications.getAll(),
    enabled: enabled && canReadNotifications,
    staleTime: 30000,
    refetchInterval: 60000,
  })

  const { data: devices = [] } = useQuery({
    queryKey: ['devices', user?.dairyId],
    queryFn: () => api.devices.getAll(),
    enabled: enabled && canReadDevices,
    staleTime: 30000,
    refetchInterval: 60000,
  })

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  )
  const offlineDevices = useMemo(
    () => devices.filter((d) => d.status === 'OFFLINE'),
    [devices]
  )

  const toggleNotifications = useCallback(() => {
    setShowNotifications((prev) => !prev)
  }, [])

  const toggleUserMenu = useCallback(() => {
    setShowUserMenu((prev) => !prev)
  }, [])

  return (
    <header className="sticky top-0 z-30 flex flex-wrap sm:flex-nowrap items-center justify-between min-h-16 py-2 sm:py-0 px-3 sm:px-6 bg-[#FFFEFA]/95 backdrop-blur-md border-b border-[#DDE9DC] shadow-xs gap-x-2 gap-y-1">
      {/* Left: Mobile Toggle & Tenant Identifier */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-[140px] flex-1">
        <button
          onClick={onToggleMobileSidebar}
          aria-label="Open navigation menu"
          className="lg:hidden p-2 rounded-xl text-[#4B6358] hover:bg-[#F7F5EB] cursor-pointer shrink-0"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>

        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <DfarmLogo size={28} className="hidden sm:block shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-extrabold text-[13px] sm:text-base text-[#173F33] tracking-tight leading-tight line-clamp-2 sm:truncate">
                {user?.dairyName || 'DFarm Dairy Platform'}
              </span>
              {user?.dairyCode && (
                <ClayBadge variant="neutral" className="hidden md:inline-flex text-[11px] py-0.5 font-mono shrink-0">
                  {user.dairyCode}
                </ClayBadge>
              )}
            </div>
            <p className="text-[11px] text-[#4B6358] font-medium hidden sm:block truncate">
              {user?.dairyName ? `Authorized Dairy Workspace • ${user.dairyCode}` : 'Dairy Management Workspace'} •{' '}
              <span className="font-mono">{timezone}</span>
              {serverBusinessDate ? ` • ${serverBusinessDate}` : ''}
            </p>
          </div>
        </div>
      </div>

      {/* Right: Language Selector, Operational Status, Alerts & Profile */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {isFarmer && user?.memberships && user.memberships.length > 1 && (
          <select
            aria-label="Select Dairy Membership"
            value={user.dairyId}
            onChange={(e) => selectFarmerDairy(e.target.value)}
            className="hidden sm:block text-xs font-bold bg-[#F7F5EB] border border-[#DDE9DC] rounded-xl px-2.5 py-1.5 text-[#1C2C25]"
          >
            {user.memberships.map((m) => (
              <option key={m.organizationId} value={m.organizationId}>
                {m.dairyName} ({m.farmerCode || 'Member'})
              </option>
            ))}
          </select>
        )}

        <LanguageSelector />

        {!isOnline ? (
          <div className="hidden md:flex items-center gap-2 px-3 py-1.5 bg-red-50 border border-red-200 rounded-full text-xs">
            <WifiOff size={14} className="text-red-600" />
            <span className="font-semibold text-red-800">Offline (Fail-Closed)</span>
          </div>
        ) : (
          !isFarmer &&
          canReadDevices && (
            <div className="hidden md:flex items-center gap-2 px-3 py-1.5 bg-[#F7F5EB] border border-[#DDE9DC] rounded-full text-xs">
              {devices.length === 0 ? (
                <>
                  <WifiOff size={14} className="text-[#4B6358]" />
                  <span className="font-semibold text-[#4B6358]">No Devices Registered</span>
                </>
              ) : offlineDevices.length === 0 ? (
                <>
                  <Wifi size={14} className="text-[#245844]" />
                  <span className="font-semibold text-[#173F33]">All Devices Synced</span>
                </>
              ) : (
                <>
                  <WifiOff size={14} className="text-[#8A6B2F]" />
                  <span className="font-semibold text-[#8A6B2F]">{offlineDevices.length} Offline</span>
                </>
              )}
            </div>
          )
        )}

        {/* Notifications Bell */}
        <div className="relative">
          <button
            onClick={toggleNotifications}
            aria-label="Toggle notifications"
            className="relative p-2 rounded-xl text-[#4B6358] hover:text-[#173F33] hover:bg-[#F7F5EB] transition-colors cursor-pointer"
          >
            <Bell size={20} />
            {unreadCount > 0 && (
              <span className="absolute top-1.5 right-1.5 w-4 h-4 bg-[#173F33] text-[#FFFEFA] text-[10px] font-bold rounded-full flex items-center justify-center">
                {unreadCount}
              </span>
            )}
          </button>

          {/* Notifications Drawer */}
          {showNotifications && (
            <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-[#FFFEFA] border border-[#DDE9DC] rounded-2xl shadow-xl z-50 p-4 animate-in fade-in zoom-in-95 duration-150">
              <div className="flex items-center justify-between pb-3 border-b border-[#DDE9DC]">
                <h4 className="font-bold text-sm text-[#173F33]">Dairy Notifications</h4>
                <span className="text-xs text-[#4B6358]">{unreadCount} unread</span>
              </div>
              <div className="mt-2 divide-y divide-[#DDE9DC]/70 max-h-80 overflow-y-auto">
                {notifications.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#4B6358]">
                    No notifications yet.
                  </p>
                ) : (
                  notifications.map((notif) => (
                    <div key={notif.id} className="py-3 text-left">
                      <div className="flex items-start justify-between gap-2">
                        <h5 className="text-xs font-bold text-[#1C2C25]">{notif.title}</h5>
                        <span className="text-[10px] text-[#4B6358]">
                          {new Date(notif.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <p className="text-xs text-[#4B6358] mt-1 leading-relaxed">{notif.message}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* User Profile Dropdown */}
        <div className="relative">
          <button
            onClick={toggleUserMenu}
            aria-label="Account menu"
            className="flex items-center gap-2 p-1.5 sm:px-3 sm:py-1.5 rounded-xl border border-[#DDE9DC] hover:bg-[#F7F5EB] transition-colors cursor-pointer"
          >
            <div className="w-8 h-8 rounded-lg bg-[#DDE9DC] text-[#173F33] flex items-center justify-center font-bold text-xs">
              {user?.fullName?.charAt(0) || 'A'}
            </div>
            <div className="text-left hidden lg:block">
              <p className="text-xs font-bold text-[#1C2C25] leading-tight">{user?.fullName}</p>
              <p className="text-[10px] text-[#4B6358] font-semibold">{user?.role?.replace(/_/g, ' ')}</p>
            </div>
          </button>

          {showUserMenu && (
            <div className="absolute right-0 mt-2 w-56 bg-[#FFFEFA] border border-[#DDE9DC] rounded-2xl shadow-xl z-50 p-2 animate-in fade-in zoom-in-95 duration-150 text-left">
              <div className="px-3 py-2 border-b border-[#DDE9DC] mb-1">
                <p className="text-xs font-bold text-[#1C2C25]">{user?.fullName}</p>
                <p className="text-[11px] text-[#4B6358] mt-0.5">{user?.mobileNumber}</p>
                <div className="mt-1 flex items-center gap-1 text-[10px] text-[#245844] font-bold">
                  <Shield size={12} />
                  <span>{isFarmer ? 'Verified Farmer Account' : 'Verified Dairy Session'}</span>
                </div>
              </div>

              <button
                onClick={logout}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 rounded-xl transition-colors cursor-pointer"
              >
                <LogOut size={14} />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
