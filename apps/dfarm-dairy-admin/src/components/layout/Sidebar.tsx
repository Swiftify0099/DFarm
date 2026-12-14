import React, { useMemo } from 'react'
import { NavLink } from 'react-router-dom'
import {
  LayoutDashboard,
  UserCheck,
  Users,
  ScanFace,
  CreditCard,
  Clock,
  Droplet,
  Activity,
  TrendingUp,
  BookOpen,
  FileText,
  Receipt,
  Package,
  ShoppingCart,
  Cpu,
  ShieldCheck,
  History,
  BarChart3,
  Building2,
  X,
  HandCoins,
  Truck,
  Gift,
  Wallet,
  LifeBuoy,
  Sparkles,
  Home,
} from 'lucide-react'
import { DfarmLogo } from '@/assets/illustrations'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/api'
import { useAuth } from '@/context/AuthContext'
import { useTranslation } from '@/i18n/I18nContext'
import clsx from 'clsx'

interface SidebarProps {
  isOpen: boolean
  onClose: () => void
}

interface NavItem {
  labelKey: string
  fallbackLabel: string
  path: string
  icon: React.ReactNode
  badgeQuery?: boolean
  requiredAnyPermissions?: string[]
}

interface NavSection {
  titleKey: string
  fallbackTitle: string
  items: NavItem[]
}

const FARMER_NAV_SECTIONS: NavSection[] = [
  {
    titleKey: 'nav.farmerWorkspace',
    fallbackTitle: 'Farmer Self-Service',
    items: [
      { labelKey: 'nav.farmerHome', fallbackLabel: 'Farmer Home', path: '/farmer/home', icon: <Home size={18} /> },
      { labelKey: 'nav.farmerCollections', fallbackLabel: 'My Milk Diary', path: '/farmer/collections', icon: <Droplet size={18} /> },
      { labelKey: 'nav.farmerLedger', fallbackLabel: 'My Khata & Advances', path: '/farmer/ledger', icon: <HandCoins size={18} /> },
      { labelKey: 'nav.farmerBills', fallbackLabel: 'My Bills & Payouts', path: '/farmer/bills', icon: <FileText size={18} /> },
      { labelKey: 'nav.farmerBonus', fallbackLabel: 'My Annual Bonus', path: '/farmer/bonus', icon: <Gift size={18} /> },
      { labelKey: 'nav.support', fallbackLabel: 'Support & Helpdesk', path: '/support', icon: <LifeBuoy size={18} /> },
    ],
  },
]

const STAFF_NAV_SECTIONS: NavSection[] = [
  {
    titleKey: 'nav.overview',
    fallbackTitle: 'Overview',
    items: [
      { labelKey: 'nav.dashboard', fallbackLabel: 'Dairy Dashboard', path: '/dashboard', icon: <LayoutDashboard size={18} /> },
    ],
  },
  {
    titleKey: 'nav.dailyOps',
    fallbackTitle: 'Daily Dairy Operations',
    items: [
      { labelKey: 'nav.liveCollection', fallbackLabel: 'Live Collection Desk', path: '/collection/live', icon: <Sparkles size={18} />, requiredAnyPermissions: ['collections:intake'] },
      { labelKey: 'nav.collections', fallbackLabel: 'Milk Collection Register', path: '/collection/register', icon: <Droplet size={18} />, requiredAnyPermissions: ['collections:read', 'collections:intake', 'collections:view_all'] },
      { labelKey: 'nav.sessions', fallbackLabel: 'Collection Sessions', path: '/collection/sessions', icon: <Clock size={18} />, requiredAnyPermissions: ['sessions:manage', 'collections:read', 'collections:intake'] },
      { labelKey: 'nav.milkSales', fallbackLabel: 'Milk Sales & Bulk Dispatch', path: '/milk-sales', icon: <Truck size={18} />, requiredAnyPermissions: ['sales:read', 'sales:retail', 'sales:milk_debit', 'dispatch:read', 'dispatch:manage'] },
      { labelKey: 'nav.customers', fallbackLabel: 'Farmer Directory', path: '/customers/directory', icon: <Users size={18} />, requiredAnyPermissions: ['customers:read'] },
      { labelKey: 'nav.approvals', fallbackLabel: 'Pending Approvals', path: '/customers/approvals', icon: <UserCheck size={18} />, badgeQuery: true, requiredAnyPermissions: ['customers:approve', 'customers:reconcile'] },
      { labelKey: 'nav.biometrics', fallbackLabel: 'Face Biometrics', path: '/biometrics/face-enrollment', icon: <ScanFace size={18} />, requiredAnyPermissions: ['biometrics:manage', 'customers:identify_face'] },
      { labelKey: 'nav.rfid', fallbackLabel: 'RFID Card Registry', path: '/rfid/cards', icon: <CreditCard size={18} />, requiredAnyPermissions: ['rfid:manage', 'rfid:manage_dairy_debit_cards'] },
    ],
  },
  {
    titleKey: 'nav.ratesAccounting',
    fallbackTitle: 'Rates, Accounts & Store',
    items: [
      { labelKey: 'nav.rateCharts', fallbackLabel: 'Milk Rate Charts', path: '/rate-charts', icon: <TrendingUp size={18} />, requiredAnyPermissions: ['VIEW_RATE_CHARTS', 'rate_charts:read', 'rate_charts:manage'] },
      { labelKey: 'nav.advances', fallbackLabel: 'Advances & Loans', path: '/advances', icon: <HandCoins size={18} />, requiredAnyPermissions: ['advances:read', 'advances:disburse', 'advances:approve', 'billing:manage'] },
      { labelKey: 'nav.bonus', fallbackLabel: 'Annual Bonus', path: '/bonus', icon: <Gift size={18} />, requiredAnyPermissions: ['bonus:read', 'bonus:manage', 'bonus:approve', 'billing:manage'] },
      { labelKey: 'nav.ledger', fallbackLabel: 'Customer Ledger', path: '/ledger', icon: <BookOpen size={18} />, requiredAnyPermissions: ['ledger:read', 'billing:manage'] },
      { labelKey: 'nav.billing', fallbackLabel: 'Milk Bills & Statements', path: '/billing', icon: <FileText size={18} />, requiredAnyPermissions: ['billing:read', 'billing:manage'] },
      { labelKey: 'nav.payments', fallbackLabel: 'Payment Register', path: '/payments', icon: <Receipt size={18} />, requiredAnyPermissions: ['billing:read', 'payouts:maker', 'payouts:approve'] },
      { labelKey: 'nav.cashBook', fallbackLabel: 'Cash & Bank Book', path: '/cash-bank-book', icon: <Wallet size={18} />, requiredAnyPermissions: ['accounts:cashbook_read', 'reports:dairy_read', 'billing:read'] },
      { labelKey: 'nav.feed', fallbackLabel: 'Feed Inventory', path: '/feed/inventory', icon: <Package size={18} />, requiredAnyPermissions: ['feed:manage', 'feed:sale', 'feed:read'] },
      { labelKey: 'nav.feed', fallbackLabel: 'Customer Feed Sales', path: '/feed/sales', icon: <ShoppingCart size={18} />, requiredAnyPermissions: ['feed:sale', 'feed:manage', 'feed:sell'] },
    ],
  },
  {
    titleKey: 'nav.governance',
    fallbackTitle: 'Governance, Hardware & Support',
    items: [
      { labelKey: 'nav.reports', fallbackLabel: 'Reports Hub', path: '/reports', icon: <BarChart3 size={18} />, requiredAnyPermissions: ['reports:dairy_read', 'reports:read'] },
      { labelKey: 'nav.devices', fallbackLabel: 'Devices & Hardware', path: '/devices', icon: <Cpu size={18} />, requiredAnyPermissions: ['devices:read', 'devices:manage', 'collections:intake'] },
      { labelKey: 'nav.staff', fallbackLabel: 'Staff & Permissions', path: '/staff', icon: <ShieldCheck size={18} />, requiredAnyPermissions: ['dairy:read_staff', 'dairy:manage_staff', 'MANAGE_STAFF'] },
      { labelKey: 'nav.audit', fallbackLabel: 'Audit Trail', path: '/audit', icon: <History size={18} />, requiredAnyPermissions: ['audit:read'] },
      { labelKey: 'nav.support', fallbackLabel: 'Support & Helpdesk', path: '/support', icon: <LifeBuoy size={18} /> },
      { labelKey: 'nav.profile', fallbackLabel: 'Dairy Profile', path: '/profile', icon: <Building2 size={18} /> },
    ],
  },
]

export const Sidebar: React.FC<SidebarProps> = ({ isOpen, onClose }) => {
  const { user, isAuthenticated, isFarmer, hasPermission } = useAuth()
  const { t } = useTranslation()
  const { data: pendingRequests = [] } = useQuery({
    queryKey: ['pendingRegistrations', user?.dairyId],
    queryFn: () => api.customers.getPending(),
    enabled: isAuthenticated && !isFarmer && Boolean(user?.dairyId),
    staleTime: 30000,
    refetchInterval: 45000,
  })

  const pendingCount = useMemo(
    () => pendingRequests.filter((r) => r.status === 'PENDING').length,
    [pendingRequests]
  )

  const sections = useMemo(() => {
    if (isFarmer) return FARMER_NAV_SECTIONS
    const isAdminOwner = ['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN'].includes(
      String(user?.role || '').toUpperCase()
    )
    return STAFF_NAV_SECTIONS.map((sec) => ({
      ...sec,
      items: sec.items.filter((item) => {
        if (!item.requiredAnyPermissions || item.requiredAnyPermissions.length === 0) return true
        if (isAdminOwner && (!user?.permissions || user.permissions.length === 0)) return true
        return item.requiredAnyPermissions.some((p) => hasPermission(p as any))
      }),
    })).filter((sec) => sec.items.length > 0)
  }, [hasPermission, isFarmer, user?.permissions, user?.role])

  return (
    <>
      {/* Mobile backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#211B18]/40 backdrop-blur-xs lg:hidden"
          onClick={onClose}
        />
      )}

      {/* Sidebar container */}
      <aside
        className={clsx(
          'fixed top-0 bottom-0 left-0 z-40 w-72 bg-[#FCF8F5] border-r border-[#F1E7E0] flex flex-col transition-transform duration-200 ease-in-out lg:translate-x-0',
          isOpen ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        {/* Brand header */}
        <div className="flex items-center justify-between h-16 px-5 border-b border-[#F1E7E0] bg-white">
          <div className="flex items-center gap-3">
            <DfarmLogo size={32} />
            <div>
              <span className="font-black text-base text-[#211B18] tracking-tight">DFarm</span>
              <span className="text-[10px] ml-1.5 uppercase font-extrabold tracking-wider px-1.5 py-0.5 bg-[#FFE9DC] text-[#FF6A00] rounded">
                {isFarmer ? 'Farmer' : 'Dairy'}
              </span>
            </div>
          </div>
          <button
            onClick={onClose}
            className="lg:hidden p-1.5 rounded-lg text-[#817A75] hover:bg-[#FFE9DC]/50 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Navigation list */}
        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6 text-left">
          {sections.map((sec) => (
            <div key={sec.titleKey}>
              <h5 className="px-3 text-[11px] font-extrabold uppercase tracking-wider text-[#817A75]/80 mb-1.5">
                {t(sec.titleKey, sec.fallbackTitle)}
              </h5>
              <div className="space-y-0.5">
                {sec.items.map((item) => (
                  <NavLink
                    key={item.path}
                    to={item.path}
                    onClick={() => onClose()}
                    className={({ isActive }) =>
                      clsx(
                        'flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold transition-all duration-150',
                        isActive
                          ? 'bg-white text-[#FF6A00] shadow-xs border border-[#FFE9DC]'
                          : 'text-[#817A75] hover:text-[#211B18] hover:bg-white/60'
                      )
                    }
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="shrink-0">{item.icon}</span>
                      <span>{t(item.labelKey, item.fallbackLabel)}</span>
                    </div>
                    {item.badgeQuery && pendingCount > 0 && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-[#FF6A00] text-white animate-pulse">
                        {pendingCount}
                      </span>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Footer info */}
        <div className="p-4 border-t border-[#F1E7E0] bg-white text-left">
          <p className="text-[11px] font-bold text-[#211B18]">DFarm Web Admin v1.0</p>
          <p className="text-[10px] text-[#817A75] mt-0.5">YuNet & SFace ONNX Standard</p>
        </div>
      </aside>
    </>
  )
}
