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
  ShoppingBag,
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
      { labelKey: 'nav.buyers', fallbackLabel: 'Buyer Management', path: '/customers/buyers', icon: <ShoppingBag size={18} />, requiredAnyPermissions: ['customers:buyer_read', 'customers:buyer_manage'] },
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
      { labelKey: 'nav.feed', fallbackLabel: 'Feed & Stock Inventory', path: '/feed/inventory', icon: <Package size={18} />, requiredAnyPermissions: ['feed:manage', 'feed:sale', 'feed:read'] },
      { labelKey: 'nav.dairyStore', fallbackLabel: 'Dairy Store Products', path: '/dairy-store/products', icon: <ShoppingBag size={18} />, requiredAnyPermissions: ['dairy_store:read', 'dairy_store:manage'] },
      { labelKey: 'nav.dairyOrders', fallbackLabel: 'Buyer Orders & Delivery', path: '/dairy-store/orders', icon: <Truck size={18} />, requiredAnyPermissions: ['dairy_orders:read', 'dairy_orders:manage'] },
    ],
  },
  {
    titleKey: 'nav.governance',
    fallbackTitle: 'Governance, Hardware & Support',
    items: [
      { labelKey: 'nav.reports', fallbackLabel: 'Reports Hub', path: '/reports', icon: <BarChart3 size={18} />, requiredAnyPermissions: ['reports:dairy_read', 'reports:read'] },
      { labelKey: 'nav.qualityAnalytics', fallbackLabel: 'Quality Analytics', path: '/quality/analytics', icon: <TrendingUp size={18} />, requiredAnyPermissions: ['collections:read', 'collections:view_all', 'reports:dairy_read'] },
      { labelKey: 'nav.devices', fallbackLabel: 'Devices & Hardware', path: '/devices', icon: <Cpu size={18} />, requiredAnyPermissions: ['devices:read', 'devices:manage', 'collections:intake'] },
      { labelKey: 'nav.staff', fallbackLabel: 'Staff & Permissions', path: '/staff', icon: <ShieldCheck size={18} />, requiredAnyPermissions: ['dairy:read_staff', 'dairy:manage_staff', 'MANAGE_STAFF'] },
      { labelKey: 'nav.employeesHr', fallbackLabel: 'Employees & Salary', path: '/hr/employees', icon: <Users size={18} />, requiredAnyPermissions: ['dairy:read_staff', 'dairy:manage_staff', 'MANAGE_STAFF', 'accounts:cashbook_read', 'collections:adjust'] },
      { labelKey: 'nav.attendance', fallbackLabel: 'Attendance & Leave', path: '/hr/attendance', icon: <Clock size={18} />, requiredAnyPermissions: ['dairy:read_staff', 'dairy:manage_staff', 'MANAGE_STAFF', 'accounts:cashbook_read', 'collections:adjust'] },
      { labelKey: 'nav.payroll', fallbackLabel: 'Payroll & Payslips', path: '/hr/payroll', icon: <Receipt size={18} />, requiredAnyPermissions: ['dairy:read_staff', 'dairy:manage_staff', 'MANAGE_STAFF', 'accounts:cashbook_read', 'billing:manage'] },
      { labelKey: 'nav.audit', fallbackLabel: 'Audit Trail', path: '/audit', icon: <History size={18} />, requiredAnyPermissions: ['audit:read'] },
      { labelKey: 'nav.support', fallbackLabel: 'Support & Helpdesk', path: '/support', icon: <LifeBuoy size={18} /> },
      { labelKey: 'nav.profile', fallbackLabel: 'Dairy Profile', path: '/profile', icon: <Building2 size={18} /> },
    ],
  },
]

export const Sidebar: React.FC<SidebarProps> = ({ isOpen, onClose }) => {
  const { user, isAuthenticated, isFarmer, isPendingFarmer, hasPermission } = useAuth()
  const { t } = useTranslation()
  const canReadPendingApprovals =
    !isFarmer &&
    (hasPermission('customers:approve' as any) ||
      hasPermission('customers:reconcile' as any) ||
      hasPermission('APPROVE_REGISTRATIONS' as any))

  const { data: pendingRequests = [] } = useQuery({
    queryKey: ['pendingRegistrations', user?.dairyId],
    queryFn: () => api.customers.getPending(),
    enabled: isAuthenticated && canReadPendingApprovals && Boolean(user?.dairyId),
    staleTime: 30000,
    refetchInterval: 45000,
  })

  const canReadDairyStore =
    !isFarmer &&
    (hasPermission('dairy_store:read' as any) || hasPermission('dairy_store:manage' as any))

  const { data: dairyStoreAccess } = useQuery({
    queryKey: ['dairyStoreAccess', user?.dairyId],
    queryFn: () => api.dairyStore.getAccess(),
    enabled: isAuthenticated && canReadDairyStore && Boolean(user?.dairyId),
    staleTime: 60000,
  })

  const pendingCount = useMemo(
    () => pendingRequests.filter((r) => r.status === 'PENDING').length,
    [pendingRequests]
  )

  const sections = useMemo(() => {
    if (isFarmer) {
      const memStatus = String(user?.membershipStatus || user?.status || '').toUpperCase()
      const pendingRestricted =
        Boolean(isPendingFarmer) ||
        ['PENDING_APPROVAL', 'REJECTED', 'SUSPENDED', 'UNREGISTERED'].includes(memStatus)
      if (pendingRestricted) {
        return FARMER_NAV_SECTIONS.map((sec) => ({
          ...sec,
          items: sec.items.filter((it) => it.path === '/farmer/home' || it.path === '/support'),
        }))
      }
      return FARMER_NAV_SECTIONS
    }
    return STAFF_NAV_SECTIONS.map((sec) => ({
      ...sec,
      items: sec.items.filter((item) => {
        if (item.path === '/dairy-store/products') {
          return Boolean(canReadDairyStore && dairyStoreAccess?.hasOwnShop === true)
        }
        if (!item.requiredAnyPermissions || item.requiredAnyPermissions.length === 0) return true
        return item.requiredAnyPermissions.some((p) => hasPermission(p as any))
      }),
    })).filter((sec) => sec.items.length > 0)
  }, [canReadDairyStore, dairyStoreAccess?.hasOwnShop, hasPermission, isFarmer, isPendingFarmer, user?.membershipStatus, user?.status])

  return (
    <>
      {/* Mobile backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#1C2C25]/45 backdrop-blur-xs lg:hidden"
          onClick={onClose}
        />
      )}

      {/* Sidebar container */}
      <aside
        className={clsx(
          'fixed top-0 bottom-0 left-0 z-40 w-72 bg-[#F7F5EB] border-r border-[#DDE9DC] flex flex-col transition-transform duration-200 ease-in-out lg:translate-x-0',
          isOpen ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        {/* Brand header */}
        <div className="flex items-center justify-between h-16 px-5 border-b border-[#DDE9DC] bg-[#FFFEFA]">
          <div className="flex items-center gap-3">
            <DfarmLogo size={32} />
            <div>
              <span className="font-black text-base text-[#173F33] tracking-tight">DFarm</span>
              <span className="text-[10px] ml-1.5 uppercase font-extrabold tracking-wider px-1.5 py-0.5 bg-[#DDE9DC] text-[#173F33] border border-[#C6A66A]/40 rounded">
                {isFarmer ? 'Farmer' : 'Dairy'}
              </span>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close navigation menu"
            className="lg:hidden p-1.5 rounded-lg text-[#4B6358] hover:bg-[#DDE9DC]/50 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Navigation list */}
        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6 text-left">
          {sections.map((sec) => (
            <div key={sec.titleKey}>
              <h5 className="px-3 text-[11px] font-extrabold uppercase tracking-wider text-[#4B6358] mb-1.5 break-words">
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
                        'flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold transition-all duration-150 gap-2',
                        isActive
                          ? 'bg-[#FFFEFA] text-[#173F33] shadow-xs border border-[#DDE9DC] border-l-4 border-l-[#245844]'
                          : 'text-[#4B6358] hover:text-[#1C2C25] hover:bg-[#FFFEFA]/70'
                      )
                    }
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="shrink-0">{item.icon}</span>
                      <span className="break-words leading-snug">{t(item.labelKey, item.fallbackLabel)}</span>
                    </div>
                    {item.badgeQuery && pendingCount > 0 && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-[#173F33] text-[#FFFEFA] shrink-0">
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
        <div className="p-4 border-t border-[#DDE9DC] bg-[#FFFEFA] text-left">
          <p className="text-[11px] font-bold text-[#173F33]">DFarm Web Platform v1.0</p>
          <p className="text-[10px] text-[#4B6358] mt-0.5">Authoritative Multi-Tenant Dairy System</p>
        </div>
      </aside>
    </>
  )
}
