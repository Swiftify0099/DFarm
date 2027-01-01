import React, { useState, useMemo, useCallback } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/api'
import { useAuth, formatDateInTz } from '@/context/AuthContext'
import { resolveWebStaffDataScope } from '@/utils/permissions'
import { useNavigate } from 'react-router-dom'
import { useDairyAdminRealtimeEvents } from '@/hooks/useDairyAdminRealtimeEvents'
import {
  ClayCard,
  ClayStatCard,
  ClayButton,
  ClayBadge,
  ClayAlert,
  ClaySelect,
  ClayTable,
  Column,
} from '@/components/ui'
import {
  MilkCanVisual,
  CowVisual,
  BuffaloVisual,
  IotMachineVisual,
} from '@/assets/illustrations'
import {
  Users,
  Clock,
  IndianRupee,
  Activity,
  Radio,
  RefreshCw,
  Building,
  ShieldAlert,
  BarChart3,
} from 'lucide-react'
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts'
import type {
  LiveCollectionFeedItem,
  SessionMonitoringItem,
} from '@/types'

export const Dashboard: React.FC = () => {
  const navigate = useNavigate()
  const { user, timezone, serverBusinessDate, isOnline = true, dataScope, hasPermission } = useAuth()
  const scope = useMemo(() => dataScope ?? resolveWebStaffDataScope(user), [dataScope, user])

  const [selectedCenterId, setSelectedCenterId] = useState<string>('ALL')
  const [dateMode, setDateMode] = useState<'SINGLE' | 'RANGE'>('SINGLE')
  const [selectedDate, setSelectedDate] = useState<string>(() => serverBusinessDate || formatDateInTz(new Date(), timezone))
  const [fromDate, setFromDate] = useState<string>(() => serverBusinessDate || formatDateInTz(new Date(), timezone))
  const [toDate, setToDate] = useState<string>(() => serverBusinessDate || formatDateInTz(new Date(), timezone))
  const [selectedShift, setSelectedShift] = useState<'ALL' | 'MORNING' | 'EVENING'>('ALL')
  const [selectedMilkCategory, setSelectedMilkCategory] = useState<'ALL' | 'COW' | 'BUFFALO'>('ALL')
  const [selectedStatus, setSelectedStatus] = useState<'COMPLETED' | 'MANUAL_REVIEW' | 'REJECTED' | 'ALL'>('COMPLETED')
  const [participationTab, setParticipationTab] = useState<'ALL' | 'DELIVERED' | 'NOT_DELIVERED'>('ALL')
  const [showParticipationTable, setShowParticipationTable] = useState<boolean>(false)

  const effectiveCenterId = useMemo(() => {
    if (scope.isOrganizationWide) return selectedCenterId
    if (selectedCenterId !== 'ALL' && scope.assignedCenterIds.includes(selectedCenterId)) {
      return selectedCenterId
    }
    return scope.effectiveCenterId || scope.assignedCenterIds[0] || ''
  }, [scope.assignedCenterIds, scope.effectiveCenterId, scope.isOrganizationWide, selectedCenterId])

  const canReadMetrics =
    Boolean(user?.dairyId) &&
    isOnline !== false &&
    (scope.isOrganizationWide || scope.assignedCenterIds.length > 0) &&
    (hasPermission('collections:read' as any) ||
      hasPermission('collections:intake' as any) ||
      hasPermission('reports:dairy_read' as any))

  const canReadCenters =
    Boolean(user?.dairyId) &&
    isOnline !== false &&
    (hasPermission('dairy:read_staff' as any) ||
      hasPermission('dairy:manage_staff' as any) ||
      hasPermission('MANAGE_RATE_CHART_PERMISSIONS' as any) ||
      hasPermission('sessions:manage' as any) ||
      hasPermission('collections:read' as any))

  const canReadSummary =
    Boolean(user?.dairyId) &&
    isOnline !== false &&
    (hasPermission('reports:dairy_read' as any) ||
      hasPermission('dairy:read_staff' as any) ||
      hasPermission('collections:read' as any) ||
      hasPermission('billing:read' as any))

  const canReadTrends =
    Boolean(user?.dairyId) &&
    isOnline !== false &&
    (hasPermission('reports:dairy_read' as any) ||
      hasPermission('collections:read' as any) ||
      hasPermission('billing:read' as any))

  const filterParams = useMemo(
    () => ({
      centerId: effectiveCenterId || 'ALL',
      businessDate: dateMode === 'SINGLE' ? selectedDate : undefined,
      fromDate: dateMode === 'RANGE' ? fromDate : undefined,
      toDate: dateMode === 'RANGE' ? toDate : undefined,
      shift: selectedShift,
      milkCategory: selectedMilkCategory,
      transactionStatus: selectedStatus,
    }),
    [effectiveCenterId, dateMode, selectedDate, fromDate, toDate, selectedShift, selectedMilkCategory, selectedStatus]
  )

  // Realtime SSE event subscription with automatic cache invalidation
  const {
    connectionState,
    isLive,
  } = useDairyAdminRealtimeEvents({
    centerId: effectiveCenterId || 'ALL',
    enabled: Boolean(user?.dairyId) && isOnline !== false,
  })

  // Centers list for filtering
  const { data: centers = [] } = useQuery({
    queryKey: ['dairyCenters', user?.dairyId],
    queryFn: () => api.staff.getCenters(),
    enabled: canReadCenters,
    staleTime: 60000,
  })

  // 1. Authoritative Overview Metrics
  const {
    data: metrics,
    isError: isMetricsError,
    error: metricsError,
    refetch: refetchMetrics,
    dataUpdatedAt,
  } = useQuery({
    queryKey: ['dairyAdminMetrics', user?.dairyId, filterParams],
    queryFn: () => api.dairyAdmin.getMetrics(filterParams),
    enabled: canReadMetrics,
    staleTime: 15000,
    refetchInterval: (query) => {
      if (isLive) return false
      const err: any = query.state.error
      if (err?.status === 429) return false
      return 30000
    },
  })
  const isRateLimited429 = Number((metricsError as any)?.status) === 429
  const retryAfterSec = (metricsError as any)?.retryAfterSeconds

  // 2. Centre-Wise Live Metrics
  const {
    data: centerMetrics = [],
  } = useQuery({
    queryKey: ['dairyAdminCentersMetrics', user?.dairyId, filterParams],
    queryFn: () => api.dairyAdmin.getCentersMetrics(filterParams),
    enabled: canReadMetrics,
    staleTime: 15000,
    refetchInterval: isLive || isRateLimited429 ? false : 30000,
  })

  // 3. Live Collection Activity Feed
  const {
    data: collectionsFeed = [],
    isLoading: isFeedLoading,
  } = useQuery({
    queryKey: ['dairyAdminCollectionsFeed', user?.dairyId, filterParams],
    queryFn: () =>
      api.dairyAdmin.getCollectionsFeed({
        ...filterParams,
        limit: 25,
      }),
    enabled: canReadMetrics,
    staleTime: 15000,
    refetchInterval: isLive || isRateLimited429 ? false : 30000,
  })

  // 4. Session Monitoring
  const {
    data: sessions = [],
    isLoading: isSessionsLoading,
  } = useQuery({
    queryKey: ['dairyAdminSessions', user?.dairyId, effectiveCenterId, selectedDate, selectedShift],
    queryFn: () =>
      api.dairyAdmin.getSessions({
        centerId: effectiveCenterId || 'ALL',
        businessDate: selectedDate,
        shift: selectedShift,
      }),
    enabled: canReadMetrics,
    staleTime: 15000,
    refetchInterval: isLive || isRateLimited429 ? false : 30000,
  })

  // 5. Customer Delivery Participation (PostgreSQL DISTINCT farmer tracking)
  const { data: participation, isLoading: isParticipationLoading } = useQuery({
    queryKey: ['dairyAdminParticipation', user?.dairyId, filterParams],
    queryFn: () =>
      api.dairyAdmin.getParticipation({
        ...filterParams,
        includeCustomers: showParticipationTable,
      }),
    enabled: canReadMetrics,
    staleTime: 30000,
    refetchInterval: isLive || isRateLimited429 ? false : 60000,
  })

  // General dashboard summary (unified with same center/date/shift filters)
  const { data: generalSummary, isError: isSummaryError } = useQuery({
    queryKey: ['dashboardSummary', user?.dairyId, filterParams],
    queryFn: () => api.dashboard.getSummary(filterParams),
    enabled: canReadSummary,
    staleTime: 30000,
    refetchInterval: isRateLimited429 ? false : 60000,
  })

  // 6. Date-wise Milk Collection Trends Graph Data
  const { data: collectionTrendsRes } = useQuery({
    queryKey: ['dairyCollectionTrends', user?.dairyId, effectiveCenterId, dateMode, fromDate, toDate],
    queryFn: () =>
      api.reports.getCollectionTrends({
        days: 14,
        ...(dateMode === 'RANGE' ? { fromDate, toDate } : {}),
        centerId: effectiveCenterId || 'ALL',
      }),
    enabled: canReadTrends,
    staleTime: 30000,
    refetchInterval: isLive || isRateLimited429 ? false : 60000,
  })
  const collectionTrends = collectionTrendsRes?.data || []

  const authorizedCenters = useMemo(() => {
    if (scope.isOrganizationWide) return centers
    if (scope.assignedCenterIds.length === 0) return []
    return centers.filter((c) => scope.assignedCenterIds.includes(c.id))
  }, [centers, scope.assignedCenterIds, scope.isOrganizationWide])

  const centerOptions = useMemo(() => {
    if (!scope.isOrganizationWide) {
      if (authorizedCenters.length > 0) {
        return authorizedCenters.map((c) => ({ label: `${c.name} (${c.code})`, value: c.id }))
      }
      return effectiveCenterId ? [{ label: user?.centerName || `Assigned Center`, value: effectiveCenterId }] : []
    }
    return [
      { label: 'All Centers (Organization Wide)', value: 'ALL' },
      ...centers.map((c) => ({ label: `${c.name} (${c.code})`, value: c.id })),
    ]
  }, [authorizedCenters, centers, effectiveCenterId, scope.isOrganizationWide, user?.centerName])

  const handleRefresh = useCallback(() => {
    refetchMetrics()
  }, [refetchMetrics])

  // Columns for Live Collection Activity Feed
  const feedColumns = useMemo<Column<LiveCollectionFeedItem>[]>(
    () => [
    {
      key: 'collectionReference',
      header: 'Reference',
      render: (r) => (
        <div>
          <span className="font-mono font-bold text-xs text-[#211B18]">{r.collectionReference}</span>
          <p className="text-[10px] text-[#817A75] font-medium">{r.centerName}</p>
        </div>
      ),
    },
    {
      key: 'collectedAt',
      header: 'Time',
      render: (r) => (
        <span className="text-xs font-semibold text-[#817A75]">
          {new Date(r.collectedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
        </span>
      ),
    },
    {
      key: 'farmer',
      header: 'Farmer',
      render: (r) => (
        <div>
          <span className="text-xs font-bold text-[#211B18]">{r.maskedFarmerName}</span>
          <p className="text-[10px] text-[#817A75] font-mono">{r.farmerCode}</p>
        </div>
      ),
    },
    {
      key: 'milkCategory',
      header: 'Milk',
      render: (r) => (
        <ClayBadge variant={r.milkCategory === 'COW' ? 'cow' : 'buffalo'} className="text-[10px]">
          {r.milkCategory}
        </ClayBadge>
      ),
    },
    {
      key: 'quantityLiters',
      header: 'Volume',
      render: (r) => (
        <span className="text-xs font-bold text-[#211B18]">
          {Number(r.quantityLiters).toFixed(1)} <span className="text-[10px] font-normal text-[#817A75]">L</span>
        </span>
      ),
    },
    {
      key: 'quality',
      header: 'Fat / SNF',
      render: (r) => (
        <span className="text-xs font-mono font-medium text-[#211B18]">
          {r.fatPercentage.toFixed(1)}% / {r.snfPercentage.toFixed(1)}%
        </span>
      ),
    },
    {
      key: 'ratePerLiter',
      header: 'Rate',
      render: (r) => (
        <span className="text-xs font-mono font-medium text-[#211B18]">
          ₹{r.ratePerLiter.toFixed(2)}
        </span>
      ),
    },
    {
      key: 'totalAmount',
      header: 'Total Value',
      render: (r) => (
        <span className="text-xs font-bold text-emerald-800">
          ₹{r.totalAmount.toFixed(2)}
        </span>
      ),
    },
    {
      key: 'financialStatus',
      header: 'Financial Status',
      render: (r) => {
        if (r.financialStatus === 'COMPLETED') {
          return <ClayBadge variant="approved" className="text-[10px]">VERIFIED</ClayBadge>
        }
        if (r.financialStatus === 'MANUAL_REVIEW') {
          return <ClayBadge variant="warning" className="text-[10px]">MANUAL REVIEW</ClayBadge>
        }
        return <ClayBadge variant="rejected" className="text-[10px]">REJECTED</ClayBadge>
      },
    },
    {
      key: 'syncStatus',
      header: 'Sync',
      render: (r) => (
        <span
          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
            r.syncStatus === 'SYNCED_CLOUD'
              ? 'bg-blue-50 text-blue-700 border border-blue-200'
              : 'bg-amber-50 text-amber-700 border border-amber-200'
          }`}
        >
          {r.syncStatus === 'SYNCED_CLOUD' ? 'CLOUD SYNCED' : 'LOCAL ONLY'}
        </span>
      ),
    },
  ],
  []
)

  // Columns for Session Monitoring
  const sessionColumns = useMemo<Column<SessionMonitoringItem>[]>(
    () => [
    {
      key: 'session',
      header: 'Session',
      render: (r) => (
        <div>
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-bold text-[#211B18]">{r.shift} SHIFT</span>
            <ClayBadge variant={r.status === 'OPEN' ? 'active' : 'inactive'} className="text-[10px]">
              {r.status}
            </ClayBadge>
          </div>
          <p className="text-[10px] text-[#817A75] font-mono mt-0.5">{r.sessionId.slice(0, 18)}...</p>
        </div>
      ),
    },
    {
      key: 'center',
      header: 'Center & Device',
      render: (r) => (
        <div>
          <span className="text-xs font-semibold text-[#211B18]">{r.centerName}</span>
          <p className="text-[10px] text-[#817A75] font-mono">{r.deviceName}</p>
        </div>
      ),
    },
    {
      key: 'timings',
      header: 'Timings',
      render: (r) => (
        <div className="text-xs text-[#817A75]">
          <p>
            <span className="font-semibold text-[#211B18]">Opened:</span>{' '}
            {new Date(r.openedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </p>
          {r.closedAt ? (
            <p>
              <span className="font-semibold text-[#211B18]">Closed:</span>{' '}
              {new Date(r.closedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </p>
          ) : (
            <p className="text-emerald-700 font-semibold">In Progress</p>
          )}
        </div>
      ),
    },
    {
      key: 'collections',
      header: 'Intake Summary',
      render: (r) => (
        <div className="text-xs">
          <p className="font-bold text-[#211B18]">
            {Number(r.totalLiters).toFixed(1)} L{' '}
            <span className="text-[10px] font-normal text-[#817A75]">({r.totalTransactions} txns)</span>
          </p>
          <p className="text-[10px] text-[#817A75]">
            Cow: {Number(r.cowLiters).toFixed(1)}L • Buf: {Number(r.buffaloLiters).toFixed(1)}L
          </p>
        </div>
      ),
    },
    {
      key: 'totalAmount',
      header: 'Session Value',
      render: (r) => (
        <span className="text-xs font-bold text-[#211B18]">
          ₹{Number(r.totalAmount).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
        </span>
      ),
    },
    {
      key: 'operator',
      header: 'Operator',
      render: (r) => (
        <span className="text-xs font-medium text-[#211B18]">
          {r.operatorName || 'Assigned Operator'}
        </span>
      ),
    },
  ],
  []
)

  return (
    <div className="space-y-6 text-left">
      {/* Top Banner: Dairy Profile, Realtime SSE Status, Filters & Quick Actions */}
      <div className="flex flex-col gap-4 p-6 bg-gradient-to-r from-white via-[#FFF5EE] to-[#FFE9DC]/50 rounded-2xl border border-[#F1E7E0] shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-black text-[#211B18] tracking-tight">
                {user?.dairyName || 'Dairy Cooperative'}
              </h1>
              <ClayBadge variant="cow" className="text-xs">
                {user?.dairyCode || 'DAIRY'}
              </ClayBadge>

              {/* Realtime Event Stream Status Pill */}
              <div className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border shadow-xs bg-white">
                {isLive ? (
                  <>
                    <span className="relative flex h-2.5 w-2.5">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
                    </span>
                    <span className="text-emerald-700">LIVE SSE STREAM</span>
                  </>
                ) : connectionState === 'CONNECTING' ? (
                  <>
                    <span className="relative flex h-2.5 w-2.5">
                      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-500 animate-pulse"></span>
                    </span>
                    <span className="text-amber-700">CONNECTING...</span>
                  </>
                ) : (
                  <>
                    <span className="h-2 w-2 rounded-full bg-stone-400"></span>
                    <span className="text-stone-600">POLLING (30s FALLBACK)</span>
                  </>
                )}
              </div>
            </div>

            <p className="text-xs text-[#817A75] mt-1 font-medium">
              Primary Financial Authority: <span className="font-bold text-[#211B18]">PostgreSQL</span> • Tenant ID:{' '}
              <span className="font-mono text-[#211B18]">{user?.dairyId}</span>
              {dataUpdatedAt ? (
                <> • Last refreshed: {new Date(dataUpdatedAt).toLocaleTimeString()}</>
              ) : null}
            </p>
          </div>

          {/* Quick Action Navigation Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <ClayButton
              variant="secondary"
              size="sm"
              onClick={handleRefresh}
              leftIcon={<RefreshCw size={14} />}
            >
              Refresh
            </ClayButton>
            <ClayButton
              variant="secondary"
              size="sm"
              onClick={() => navigate('/collection/sessions')}
              leftIcon={<Clock size={16} />}
            >
              Sessions
            </ClayButton>
            <ClayButton
              variant="secondary"
              size="sm"
              onClick={() => navigate('/devices')}
              leftIcon={<IotMachineVisual size={16} />}
            >
              Station Health
            </ClayButton>
            <ClayButton
              variant="primary"
              size="sm"
              onClick={() => navigate('/customers/approvals')}
              leftIcon={<Users size={16} />}
            >
              Approvals ({metrics?.pendingApprovals ?? generalSummary?.customers?.pendingApprovals ?? 0})
            </ClayButton>
          </div>
        </div>

        {/* Backend-Enforced Filter Strip: Center, Date/Range, Shift, Category, Financial Status */}
        <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-[#F1E7E0]">
          <div className="w-full sm:w-56">
            <ClaySelect
              options={centerOptions}
              value={effectiveCenterId}
              disabled={!scope.isOrganizationWide && centerOptions.length <= 1}
              onChange={(e) => setSelectedCenterId(e.target.value)}
            />
          </div>

          <div className="flex items-center gap-1.5">
            <select
              aria-label="Date mode"
              className="clay-input text-xs py-1.5 px-2.5"
              value={dateMode}
              onChange={(e) => setDateMode(e.target.value as 'SINGLE' | 'RANGE')}
            >
              <option value="SINGLE">Single Date</option>
              <option value="RANGE">Date Range</option>
            </select>

            {dateMode === 'SINGLE' ? (
              <input
                type="date"
                aria-label="Business Date"
                className="clay-input text-xs py-1.5 px-2.5"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
              />
            ) : (
              <>
                <input
                  type="date"
                  aria-label="From Date"
                  className="clay-input text-xs py-1.5 px-2"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                />
                <span className="text-xs text-[#817A75]">to</span>
                <input
                  type="date"
                  aria-label="To Date"
                  className="clay-input text-xs py-1.5 px-2"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                />
              </>
            )}
          </div>

          <select
            aria-label="Shift Filter"
            className="clay-input text-xs py-1.5 px-2.5"
            value={selectedShift}
            onChange={(e) => setSelectedShift(e.target.value as any)}
          >
            <option value="ALL">All Shifts</option>
            <option value="MORNING">Morning Shift</option>
            <option value="EVENING">Evening Shift</option>
          </select>

          <select
            aria-label="Milk Category Filter"
            className="clay-input text-xs py-1.5 px-2.5"
            value={selectedMilkCategory}
            onChange={(e) => setSelectedMilkCategory(e.target.value as any)}
          >
            <option value="ALL">Cow &amp; Buffalo</option>
            <option value="COW">Cow Milk Only</option>
            <option value="BUFFALO">Buffalo Milk Only</option>
          </select>

          <select
            aria-label="Transaction Status Filter"
            className="clay-input text-xs py-1.5 px-2.5"
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value as any)}
          >
            <option value="COMPLETED">Completed Only</option>
            <option value="MANUAL_REVIEW">Manual Review</option>
            <option value="REJECTED">Rejected</option>
            <option value="ALL">All Non-Reversed</option>
          </select>

          {((scope.isOrganizationWide && selectedCenterId !== 'ALL') || selectedShift !== 'ALL' || selectedMilkCategory !== 'ALL' || selectedStatus !== 'COMPLETED' || dateMode === 'RANGE') && (
            <button
              onClick={() => {
                setSelectedCenterId(scope.isOrganizationWide ? 'ALL' : (scope.effectiveCenterId || ''))
                setDateMode('SINGLE')
                setSelectedShift('ALL')
                setSelectedMilkCategory('ALL')
                setSelectedStatus('COMPLETED')
              }}
              className="text-xs font-bold text-[#FF6A00] hover:underline cursor-pointer ml-auto"
            >
              Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* Error state */}
      {isMetricsError && (
        <ClayAlert
          type={isRateLimited429 ? 'warning' : 'danger'}
          title={isRateLimited429 ? 'Metrics Temporarily Rate-Limited (HTTP 429)' : 'Failed to Load Authoritative Metrics'}
          message={
            isRateLimited429
              ? `Too many metrics refresh requests were sent${retryAfterSec ? ` — retry in ~${retryAfterSec}s` : ''}. Automatic polling has paused cleanly${metrics ? '; last fetched metrics remain displayed' : ''}.`
              : 'Could not retrieve real-time metrics from PostgreSQL. Click Refresh to retry.'
          }
        />
      )}

      {/* ======================================================================== */}
      {/* SECTION A: OVERVIEW METRICS (POSTGRESQL-AUTHORITATIVE)                  */}
      {/* ======================================================================== */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Activity size={18} className="text-[#FF6A00]" />
            <h2 className="text-base font-bold text-[#211B18]">Operational Overview Metrics</h2>
          </div>
          <span className="text-[11px] text-[#817A75] font-medium">
            PostgreSQL Real-Time Aggregates
          </span>
        </div>

        {/* Primary Operational Metric Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <ClayStatCard
            title="Today's Milk Collection"
            value={isMetricsError && !metrics ? '—' : Number(metrics?.totalMilkLiters || 0).toFixed(1)}
            unit={isMetricsError && !metrics ? '' : 'Liters'}
            subtitle={isMetricsError && !metrics ? 'DATA UNAVAILABLE' : `${metrics?.transactionCount || 0} verified collections`}
            icon={<MilkCanVisual size={24} />}
            iconBgColor="bg-[#FFE9DC]"
            onClick={() => navigate('/collection/register')}
          />

          <ClayStatCard
            title="Today's Collection Value"
            value={isMetricsError && !metrics ? '—' : `₹${Number(metrics?.totalAmount || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`}
            subtitle={isMetricsError && !metrics ? 'DATA UNAVAILABLE' : 'Accredited to farmer ledgers'}
            icon={<IndianRupee className="text-[#FF6A00]" size={22} />}
            iconBgColor="bg-[#FFF5EE]"
            onClick={() => navigate('/ledger')}
          />

          <ClayStatCard
            title="Active Collection Sessions"
            value={`${metrics?.activeSessionsCount || 0} Open`}
            subtitle={`${centerMetrics.length} total operational centers`}
            icon={<Clock className="text-[#FF6A00]" size={22} />}
            iconBgColor="bg-amber-100"
            onClick={() => navigate('/collection/sessions')}
          />

          <ClayStatCard
            title="Station Health Telemetry"
            value={`${metrics?.onlineStationsCount || 0} Online`}
            subtitle={
              metrics?.degradedStationsCount || metrics?.offlineStationsCount || metrics?.blockedStationsCount
                ? `${metrics?.degradedStationsCount || 0} degraded • ${metrics?.offlineStationsCount || 0} offline • ${metrics?.blockedStationsCount || 0} blocked`
                : Number(metrics?.onlineStationsCount || 0) === 0
                  ? 'No active collection stations registered'
                  : 'All collection stations operational'
            }
            icon={<IotMachineVisual size={24} />}
            iconBgColor="bg-emerald-100"
            onClick={() => navigate('/devices')}
          />
        </div>

        {/* Secondary Operational Status Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-4">
          <ClayCard className="flex items-center gap-3.5 !p-4">
            <div className="w-12 h-12 rounded-xl bg-[#FFF5EE] border border-[#FFE9DC] flex items-center justify-center shrink-0">
              <CowVisual size={28} />
            </div>
            <div>
              <p className="text-[11px] font-bold text-[#817A75] uppercase">Cow Milk Intake</p>
              <h4 className="text-xl font-black text-[#211B18] mt-0.5">
                {Number(metrics?.cowLiters || 0).toFixed(1)} <span className="text-xs font-semibold text-[#817A75]">L</span>
              </h4>
              <p className="text-[11px] text-[#817A75]">Authoritative backend total</p>
            </div>
          </ClayCard>

          <ClayCard className="flex items-center gap-3.5 !p-4">
            <div className="w-12 h-12 rounded-xl bg-[#F1E7E0] border border-[#E5D8CF] flex items-center justify-center shrink-0">
              <BuffaloVisual size={28} />
            </div>
            <div>
              <p className="text-[11px] font-bold text-[#817A75] uppercase">Buffalo Milk Intake</p>
              <h4 className="text-xl font-black text-[#211B18] mt-0.5">
                {Number(metrics?.buffaloLiters || 0).toFixed(1)} <span className="text-xs font-semibold text-[#817A75]">L</span>
              </h4>
              <p className="text-[11px] text-[#817A75]">Authoritative backend total</p>
            </div>
          </ClayCard>

          <ClayCard className="flex items-center gap-3.5 !p-4">
            <div className="w-12 h-12 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center shrink-0">
              <Radio size={24} className="text-blue-700" />
            </div>
            <div>
              <p className="text-[11px] font-bold text-[#817A75] uppercase">Pending Sync Telemetry</p>
              <h4 className="text-xl font-black text-[#211B18] mt-0.5">
                {metrics?.pendingSyncCount || 0} <span className="text-xs font-semibold text-[#817A75]">Items</span>
              </h4>
              <p className="text-[11px] text-blue-700 font-semibold">Station-reported offline queue</p>
            </div>
          </ClayCard>

          <ClayCard className="flex items-center gap-3.5 !p-4">
            <div className="w-12 h-12 rounded-xl bg-orange-50 border border-orange-200 flex items-center justify-center shrink-0">
              <ShieldAlert size={24} className="text-[#FF6A00]" />
            </div>
            <div>
              <p className="text-[11px] font-bold text-[#817A75] uppercase">Operational Exceptions</p>
              <h4 className="text-xl font-black text-[#211B18] mt-0.5">
                {(metrics?.manualReviewCount || 0) + (metrics?.rejectedCount || 0)}
              </h4>
              <p className="text-[11px] text-amber-700 font-semibold">
                {metrics?.manualReviewCount || 0} review • {metrics?.rejectedCount || 0} rejected
              </p>
            </div>
          </ClayCard>
        </div>

        {/* Read-Only Daily Movement, Sales, Bulk Dispatch & Billing Summary */}
        {canReadSummary && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-4">
            <ClayStatCard
              title="Available Milk Tanks"
              value={
                isSummaryError || !generalSummary?.milkInventory
                  ? '—'
                  : `${Number(generalSummary.milkInventory.litersUsable || 0).toFixed(1)} L`
              }
              subtitle={
                isSummaryError || !generalSummary?.milkInventory
                  ? 'DATA UNAVAILABLE'
                  : `${generalSummary.milkInventory.activeTanksCount} tank(s) • Held: ${Number(generalSummary.milkInventory.litersHeld || 0).toFixed(1)} L${Number(generalSummary.milkInventory.kgUsable || 0) > 0 ? ` • ${Number(generalSummary.milkInventory.kgUsable).toFixed(1)} kg` : ''}`
              }
              onClick={() => navigate('/milk-sales')}
            />
            <ClayStatCard
              title="Bulk Dispatch & Plant"
              value={
                isSummaryError || !generalSummary?.bulkDispatch
                  ? '—'
                  : `${Number(generalSummary.bulkDispatch.dispatchedLiters || 0).toFixed(1)} L`
              }
              subtitle={
                isSummaryError || !generalSummary?.bulkDispatch
                  ? 'DATA UNAVAILABLE'
                  : `Acc: ${Number(generalSummary.bulkDispatch.acceptedLiters || 0).toFixed(1)} L • Short: ${Number(generalSummary.bulkDispatch.shortageLiters || 0).toFixed(1)} L • ${generalSummary.bulkDispatch.pendingAcceptanceCount} pending`
              }
              onClick={() => navigate('/milk-sales')}
            />
            <ClayStatCard
              title="Retail Milk Sales"
              value={
                isSummaryError || !generalSummary?.retailSales
                  ? '—'
                  : `₹${Number(generalSummary.retailSales.netInvoiceValue || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`
              }
              subtitle={
                isSummaryError || !generalSummary?.retailSales
                  ? 'DATA UNAVAILABLE'
                  : `Received: ₹${Number(generalSummary.retailSales.actualReceiptsRecorded || 0).toFixed(0)} • Pending: ₹${Number(generalSummary.retailSales.pendingAmount || 0).toFixed(0)}`
              }
              onClick={() => navigate('/milk-sales')}
            />
            <ClayStatCard
              title="Billing & Payout Status"
              value={
                isSummaryError || !generalSummary?.billingAndPayments
                  ? '—'
                  : `${generalSummary.billingAndPayments.billsGeneratedCount} Bills`
              }
              subtitle={
                isSummaryError || !generalSummary?.billingAndPayments
                  ? 'DATA UNAVAILABLE'
                  : `${generalSummary.billingAndPayments.pendingPaymentBatchesCount} pending batch • ${generalSummary.billingAndPayments.confirmedSettlementsCount} settled • ${generalSummary.billingAndPayments.failedSettlementsCount} failed`
              }
              onClick={() => navigate('/payments')}
            />
          </div>
        )}

        {/* Customer Participation Summary Card (Delivered vs Not Yet Delivered) */}
        <ClayCard className="mt-4 !p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#211B18]">
                Customer Delivery Participation &amp; Active Farmer Stats
              </h3>
              <p className="text-[11px] text-[#817A75]">
                Distinct approved producers delivering on {dateMode === 'SINGLE' ? selectedDate : `${fromDate} – ${toDate}`} ({selectedShift === 'ALL' ? 'All Shifts' : `${selectedShift} Shift`})
              </p>
            </div>
            <ClayButton
              variant="secondary"
              size="sm"
              onClick={() => setShowParticipationTable((prev) => !prev)}
            >
              {showParticipationTable ? 'Hide Customer Breakdown' : 'View Delivered / Pending Farmers'}
            </ClayButton>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            <div className="p-2.5 rounded-xl bg-[#FFF5EE] border border-[#FFE9DC]">
              <span className="text-[10px] font-bold uppercase text-[#817A75] block">Approved Active Customers</span>
              <span className="text-lg font-black text-[#211B18]">
                {participation?.totalApprovedCustomers ?? metrics?.totalApprovedCustomers ?? 0}
              </span>
              <span className="text-[10px] text-[#817A75] block">
                Total dir: {metrics?.totalCustomers ?? generalSummary?.customers?.totalCustomers ?? 0}
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
              <span className="text-[10px] font-bold uppercase text-emerald-700 block">Delivered</span>
              <span className="text-lg font-black text-emerald-800">
                {participation?.deliveredCount ?? metrics?.deliveredCount ?? 0}
              </span>
              <span className="text-[10px] text-emerald-700 block">
                {participation?.collectionCount ?? metrics?.transactionCount ?? 0} collections
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200">
              <span className="text-[10px] font-bold uppercase text-amber-800 block">Not Delivered Yet</span>
              <span className="text-lg font-black text-amber-900">
                {participation?.notDeliveredCount ?? metrics?.notDeliveredCount ?? 0}
              </span>
              <span className="text-[10px] text-amber-800 block">Remaining approved</span>
            </div>
            <div className="p-2.5 rounded-xl bg-[#FFF5EE] border border-[#FFE9DC]">
              <span className="text-[10px] font-bold uppercase text-[#817A75] block">Cow Delivering Farmers</span>
              <span className="text-lg font-black text-[#211B18]">
                {participation?.cowDeliveringCustomers ?? metrics?.cowDeliveringCustomers ?? 0}
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-[#F1E7E0] border border-[#E5D8CF]">
              <span className="text-[10px] font-bold uppercase text-[#817A75] block">Buffalo Delivering Farmers</span>
              <span className="text-lg font-black text-[#211B18]">
                {participation?.buffaloDeliveringCustomers ?? metrics?.buffaloDeliveringCustomers ?? 0}
              </span>
            </div>
          </div>

          {showParticipationTable && (
            <div className="pt-2 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                {(['ALL', 'DELIVERED', 'NOT_DELIVERED'] as const).map((tab) => (
                  <ClayButton
                    key={tab}
                    variant={participationTab === tab ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setParticipationTab(tab)}
                  >
                    {tab === 'ALL'
                      ? `All (${participation?.customers?.length || 0})`
                      : tab === 'DELIVERED'
                      ? `Delivered (${participation?.deliveredCount || 0})`
                      : `Not Delivered (${participation?.notDeliveredCount || 0})`}
                  </ClayButton>
                ))}
              </div>
              <div className="overflow-x-auto border border-[#F1E7E0] rounded-xl">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#FFF5EE] text-[#817A75] uppercase text-[10px]">
                    <tr>
                      <th className="px-3 py-2">Code</th>
                      <th className="px-3 py-2">Farmer</th>
                      <th className="px-3 py-2">Center</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Collections</th>
                      <th className="px-3 py-2">Total Milk</th>
                      <th className="px-3 py-2">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1E7E0]">
                    {isParticipationLoading ? (
                      <tr>
                        <td colSpan={7} className="px-3 py-4 text-center text-[#817A75]">
                          Loading farmer participation breakdown...
                        </td>
                      </tr>
                    ) : (
                      (participation?.customers || [])
                        .filter((r) =>
                          participationTab === 'ALL'
                            ? true
                            : participationTab === 'DELIVERED'
                            ? r.delivered
                            : !r.delivered
                        )
                        .slice(0, 50)
                        .map((row) => (
                          <tr key={row.customerId} className="hover:bg-[#FFF9F5]">
                            <td className="px-3 py-2 font-mono font-bold text-[#211B18]">{row.farmerCode}</td>
                            <td className="px-3 py-2">
                              <div className="font-semibold text-[#211B18]">{row.fullName}</div>
                              <div className="text-[10px] text-[#817A75]">{row.maskedMobile}</div>
                            </td>
                            <td className="px-3 py-2 text-[#817A75]">{row.centerName}</td>
                            <td className="px-3 py-2">
                              <ClayBadge variant={row.delivered ? 'approved' : 'warning'} className="text-[10px]">
                                {row.delivered ? 'DELIVERED' : 'NOT DELIVERED'}
                              </ClayBadge>
                            </td>
                            <td className="px-3 py-2">{row.collectionCount}</td>
                            <td className="px-3 py-2 font-bold">{row.totalLiters.toFixed(1)} L</td>
                            <td className="px-3 py-2 font-bold text-emerald-800">₹{row.totalAmount.toFixed(2)}</td>
                          </tr>
                        ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </ClayCard>
      </div>

      {/* ======================================================================== */}
      {/* SECTION A2: DATE-WISE MILK COLLECTION TRENDS GRAPH                      */}
      {/* ======================================================================== */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <BarChart3 size={18} className="text-[#FF6A00]" />
            <h2 className="text-base font-bold text-[#211B18]">Date-Wise Milk Collection Trends</h2>
          </div>
          <span className="text-[11px] text-[#817A75] font-medium">
            Cow vs Buffalo Intake (Liters)
          </span>
        </div>

        <ClayCard className="!p-4">
          {collectionTrends.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#817A75]">
              No collection trend points recorded for the selected window.
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={collectionTrends}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#F1E7E0" />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#817A75' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#817A75' }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="cowLiters" name="Cow Milk" stackId="milk" fill="#FF6A00" radius={[0, 0, 0, 0]} />
                  <Bar dataKey="buffaloLiters" name="Buffalo Milk" stackId="milk" fill="#4A3B32" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ClayCard>
      </div>

      {/* ======================================================================== */}
      {/* SECTION B: CENTRE-WISE LIVE OVERVIEW                                    */}
      {/* ======================================================================== */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Building size={18} className="text-[#FF6A00]" />
            <h2 className="text-base font-bold text-[#211B18]">Centre-Wise Live Overview</h2>
          </div>
          <span className="text-[11px] text-[#817A75] font-medium">
            {centerMetrics.length} Authorized Centers
          </span>
        </div>

        {centerMetrics.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {centerMetrics.map((center) => (
              <ClayCard key={center.centerId} className="space-y-3">
                <div className="flex items-center justify-between border-b border-[#F1E7E0] pb-2">
                  <div>
                    <h3 className="font-bold text-sm text-[#211B18]">{center.centerName}</h3>
                    <p className="text-[10px] text-[#817A75] font-mono">{center.centerCode}</p>
                  </div>
                  <ClayBadge
                    variant={center.status === 'OPEN' ? 'active' : 'inactive'}
                    className="text-[10px]"
                  >
                    {center.status}
                  </ClayBadge>
                </div>

                {/* Active Session Info */}
                <div className="text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="text-[#817A75]">Active Session:</span>
                    <span className="font-bold text-[#211B18]">
                      {center.activeSession
                        ? `${center.activeSession.shift} (${center.activeSession.operatorName})`
                        : 'No Active Session'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#817A75]">Today's Intake:</span>
                    <span className="font-bold text-[#211B18]">
                      {Number(center.totalLiters).toFixed(1)} L ({center.totalCollections} txns)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#817A75]">Total Value:</span>
                    <span className="font-bold text-emerald-800">
                      ₹{Number(center.totalAmount).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#817A75]">Latest Collection:</span>
                    <span className="font-mono text-[11px] text-[#211B18]">
                      {center.latestCollectionTime
                        ? new Date(center.latestCollectionTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                        : 'None today'}
                    </span>
                  </div>
                </div>

                {/* Station Telemetry Badges */}
                <div className="pt-2 border-t border-[#F1E7E0] flex flex-wrap items-center justify-between gap-1 text-[10px]">
                  <span className="text-emerald-700 font-semibold">
                    {center.activeStationsCount} stations online
                  </span>
                  {center.offlineStationsCount > 0 && (
                    <span className="text-stone-600 font-semibold">
                      {center.offlineStationsCount} offline
                    </span>
                  )}
                  {center.pendingSyncCount > 0 && (
                    <span className="text-amber-700 font-bold">
                      {center.pendingSyncCount} pending sync
                    </span>
                  )}
                  {center.manualReviewCount > 0 && (
                    <span className="text-red-700 font-bold">
                      {center.manualReviewCount} review
                    </span>
                  )}
                </div>
              </ClayCard>
            ))}
          </div>
        ) : (
          <ClayCard className="p-8 text-center text-[#817A75] text-xs">
            <Building size={32} className="mx-auto mb-2 opacity-40" />
            <p className="font-semibold text-sm text-[#211B18]">No centers registered or matching filters.</p>
          </ClayCard>
        )}
      </div>

      {/* ======================================================================== */}
      {/* SECTION C: LIVE COLLECTION ACTIVITY FEED                                */}
      {/* ======================================================================== */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Activity size={18} className="text-[#FF6A00]" />
            <h2 className="text-base font-bold text-[#211B18]">Live Collection Activity Feed</h2>
          </div>
          <span className="text-[11px] text-[#817A75] font-medium">
            Recent verified transactions • PII Redacted
          </span>
        </div>

        <ClayCard className="!p-0 overflow-hidden">
          <ClayTable
            columns={feedColumns}
            data={collectionsFeed}
            keyExtractor={(item) => item.id}
            isLoading={isFeedLoading}
            emptyMessage="No verified collections recorded yet today."
          />
        </ClayCard>
      </div>

      {/* ======================================================================== */}
      {/* SECTION D: SESSION MONITORING                                           */}
      {/* ======================================================================== */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Clock size={18} className="text-[#FF6A00]" />
            <h2 className="text-base font-bold text-[#211B18]">Session Monitoring</h2>
          </div>
          <span className="text-[11px] text-[#817A75] font-medium">
            Shift sessions for {selectedDate}
          </span>
        </div>

        <ClayCard className="!p-0 overflow-hidden">
          <ClayTable
            columns={sessionColumns}
            data={sessions}
            keyExtractor={(item) => item.sessionId}
            isLoading={isSessionsLoading}
            emptyMessage="No collection sessions recorded for this date."
          />
        </ClayCard>
      </div>
    </div>
  )
}
