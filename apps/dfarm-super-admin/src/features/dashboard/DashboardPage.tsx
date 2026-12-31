import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { queryKeys } from '@/api/queryKeys'
import { apiClient } from '@/api/client'
import { useSuperAdminRealtimeStatus } from '@/context/SuperAdminRealtimeContext'
import { ClayMetricCard } from '@/components/ui/ClayMetricCard'
import { ClayCard } from '@/components/ui/ClayCard'
import { ClayBadge } from '@/components/ui/ClayBadge'
import { ClayButton } from '@/components/ui/ClayButton'
import { DatabaseErrorBanner } from '@/components/ui/DatabaseErrorBanner'
import { CreateDairyModal } from '../dairies/CreateDairyModal'
import { formatDate, formatTimeRelative } from '@/utils/formatters'
import {
  Building2,
  Users2,
  Activity,
  BellRing,
  HardDrive,
  Clock,
  Plus,
  ShieldCheck,
  TrendingUp,
  MapPin,
  ArrowUpRight,
  ChevronRight,
  FileText,
  AlertTriangle,
} from 'lucide-react'
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts'

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate()
  const { fallbackRefetchInterval } = useSuperAdminRealtimeStatus()
  const [createModalOpen, setCreateModalOpen] = useState(false)

  // Fetch KPI Metrics (invalidated via SSE; slow fallback only on stream error)
  const {
    data: metrics,
    isLoading: isMetricsLoading,
    isError: isMetricsError,
    error: metricsError,
    refetch: refetchMetrics,
  } = useQuery({
    queryKey: queryKeys.dashboard.metrics,
    queryFn: () => apiClient.getDashboardMetrics(),
    refetchInterval: fallbackRefetchInterval,
  })

  // Fetch Global Analytics
  const {
    data: analytics,
    isLoading: isAnalyticsLoading,
    isError: isAnalyticsError,
    error: analyticsError,
    refetch: refetchAnalytics,
  } = useQuery({
    queryKey: queryKeys.dashboard.analytics,
    queryFn: () => apiClient.getGlobalAnalytics(),
  })

  // Fetch Recent Dairies
  const {
    data: recentDairies = [],
    isLoading: isDairiesLoading,
    isError: isDairiesError,
    error: dairiesError,
    refetch: refetchDairies,
  } = useQuery({
    queryKey: queryKeys.dairies.list({}),
    queryFn: () => apiClient.getDairies(),
  })

  // Fetch Recent Audit Logs
  const {
    data: recentAudits = [],
    isLoading: isAuditsLoading,
    isError: isAuditsError,
    error: auditsError,
    refetch: refetchAudits,
  } = useQuery({
    queryKey: queryKeys.audit.list({}),
    queryFn: () => apiClient.getAuditLogs(),
  })

  // Fetch Open Alerts
  const {
    data: alerts = [],
    isError: isAlertsError,
    error: alertsError,
    refetch: refetchAlerts,
  } = useQuery({
    queryKey: queryKeys.alerts.list({ status: 'open' }),
    queryFn: () => apiClient.getAlerts({ status: 'open' }),
  })

  const dashboardError =
    dairiesError || metricsError || analyticsError || auditsError || alertsError || null
  const hasAnyError =
    isDairiesError || isMetricsError || isAnalyticsError || isAuditsError || isAlertsError

  const retryAllDashboardQueries = () => {
    void Promise.all([
      refetchMetrics(),
      refetchAnalytics(),
      refetchDairies(),
      refetchAudits(),
      refetchAlerts(),
    ])
  }

  const onboardingTrend = analytics?.monthlyOnboardingTrend || []
  const geographicDistribution = analytics?.geographicDistribution || []

  return (
    <div className="space-y-6">
      {/* Top Welcome & Quick Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-[#211B18] tracking-tight">
            Central Platform Overview
          </h1>
          <p className="text-xs text-[#817A75] mt-0.5">
            Operational telemetry and management of multi-tenant dairy businesses.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <ClayButton
            variant="primary"
            onClick={() => setCreateModalOpen(true)}
            leftIcon={<Plus className="w-4 h-4" />}
          >
            Create New Dairy
          </ClayButton>
        </div>
      </div>

      {/* Actionable Central Database Error Banner */}
      {hasAnyError && dashboardError && (
        <DatabaseErrorBanner
          title="Unable to Load Central Platform Data"
          error={dashboardError}
          onRetry={retryAllDashboardQueries}
        />
      )}

      {/* Primary KPI Metrics Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <ClayMetricCard
          title="Total Registered Dairies"
          value={isMetricsError ? '—' : isMetricsLoading ? '...' : (metrics?.totalDairies ?? 0)}
          subtitle={
            isMetricsError
              ? 'Database metrics unavailable'
              : `${metrics?.activeDairies ?? 0} Active • ${metrics?.suspendedDairies ?? 0} Suspended`
          }
          icon={<Building2 className="w-5 h-5" />}
          trend={
            !isMetricsError && metrics
              ? { value: `${metrics.activeDairies ?? 0} Live`, isPositive: (metrics.activeDairies ?? 0) > 0 }
              : undefined
          }
          onClick={() => navigate('/dairies')}
        />

        <ClayMetricCard
          title="Onboarding Pipeline"
          value={isMetricsError ? '—' : isMetricsLoading ? '...' : (metrics?.pendingOnboardingDairies ?? 0)}
          subtitle={
            isMetricsError
              ? 'Database metrics unavailable'
              : `${metrics?.adminsAwaitingActivation ?? 0} Awaiting OTP Verification`
          }
          icon={<Clock className="w-5 h-5" />}
          onClick={() => navigate('/dairies?status=draft_onboarding')}
        />

        <ClayMetricCard
          title="Total Hardware Inventory"
          value={isMetricsError ? '—' : isMetricsLoading ? '...' : (metrics?.totalRegisteredHardwareUnits ?? 0)}
          subtitle={
            isMetricsError
              ? 'Database metrics unavailable'
              : `${metrics?.allocatedHardwareUnits ?? 0} Allocated • ${metrics?.unallocatedHardwareUnits ?? 0} Stock`
          }
          icon={<HardDrive className="w-5 h-5" />}
          onClick={() => navigate('/hardware')}
        />

        <ClayMetricCard
          title="Platform Sync Health"
          value={
            isMetricsError
              ? 'UNAVAILABLE'
              : metrics?.platformSyncHealthStatus
                ? metrics.platformSyncHealthStatus.toUpperCase()
                : isMetricsLoading
                  ? '...'
                  : 'HEALTHY'
          }
          subtitle={
            isMetricsError || isAlertsError
              ? 'Central alert telemetry unavailable'
              : `${metrics?.openAlertsCount ?? alerts.length} Alerts (${metrics?.criticalAlertsCount ?? 0} Critical)`
          }
          icon={<Activity className="w-5 h-5" />}
          variant={
            isMetricsError || (metrics?.criticalAlertsCount && metrics.criticalAlertsCount > 0)
              ? 'peach'
              : 'default'
          }
          onClick={() => navigate('/alerts')}
        />

        {/* Row 2: Platform Services & Governance Metrics */}
        <ClayMetricCard
          title="Active AMC Care Contracts"
          value={isMetricsError ? '—' : isMetricsLoading ? '...' : (metrics?.activeAmcSubscriptions ?? 0)}
          subtitle={
            isMetricsError
              ? 'Database metrics unavailable'
              : `${metrics?.expiringAmcSubscriptions ?? 0} Expiring Soon • ${metrics?.expiredAmcSubscriptions ?? 0} Expired`
          }
          icon={<ShieldCheck className="w-5 h-5" />}
          onClick={() => navigate('/amc')}
        />

        <ClayMetricCard
          title="Global Policies"
          value={
            isMetricsError
              ? '—'
              : (metrics?.globalRatePoliciesCount ?? 0) + (metrics?.globalFatSnfPoliciesCount ?? 0)
          }
          subtitle={
            isMetricsError
              ? 'Database metrics unavailable'
              : `${(metrics?.publishedRateVersionsCount ?? 0) + (metrics?.publishedFatSnfVersionsCount ?? 0)} Published Versions`
          }
          icon={<FileText className="w-5 h-5" />}
          onClick={() => navigate('/policies/rate')}
        />

        <ClayMetricCard
          title="Diagnostic Support"
          value={isMetricsError ? '—' : (metrics?.activeSupportSessionsCount ?? 0)}
          subtitle={isMetricsError ? 'Database metrics unavailable' : 'Time-bound audited sessions'}
          icon={<Users2 className="w-5 h-5" />}
          onClick={() => navigate('/support-access')}
        />

        <ClayMetricCard
          title="Primary Dairy Admins"
          value={isMetricsError ? '—' : isMetricsLoading ? '...' : (metrics?.totalPrimaryAdmins ?? 0)}
          subtitle={
            isMetricsError
              ? 'Database metrics unavailable'
              : `${metrics?.adminsAwaitingActivation ?? 0} Pending Onboarding`
          }
          icon={<Users2 className="w-5 h-5" />}
          onClick={() => navigate('/admins')}
        />
      </div>

      {/* Analytics Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Onboarding Growth Chart */}
        <ClayCard variant="default" className="lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between border-b border-[#F1E7E0] pb-3">
            <div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-[#817A75]">
                Dairy Onboarding Growth
              </h3>
              <p className="text-xs text-[#817A75]">
                Platform adoption trends: New registrations vs activated tenants
              </p>
            </div>
            {isAnalyticsError ? (
              <span className="text-xs font-bold text-rose-600 flex items-center gap-1">
                <AlertTriangle className="w-4 h-4" />
                <span>Unavailable</span>
              </span>
            ) : onboardingTrend.length > 0 ? (
              <span className="text-xs font-bold text-emerald-600 flex items-center gap-1">
                <TrendingUp className="w-4 h-4" />
                <span>Expanding</span>
              </span>
            ) : (
              <span className="text-xs font-semibold text-[#817A75]">Awaiting First Dairy</span>
            )}
          </div>

          <div className="h-64 w-full">
            {isAnalyticsError ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4">
                <AlertTriangle className="w-7 h-7 text-rose-500 mb-2" />
                <p className="text-xs font-semibold text-rose-800">
                  Failed to load onboarding growth analytics.
                </p>
              </div>
            ) : isAnalyticsLoading ? (
              <div className="h-full flex items-center justify-center text-xs text-[#817A75]">
                Loading onboarding analytics...
              </div>
            ) : onboardingTrend.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center rounded-xl bg-[#FAF6F3] border border-dashed border-[#E6D8CE] px-4">
                <Building2 className="w-7 h-7 text-[#C4B5AA] mb-2" />
                <p className="text-xs font-bold text-[#211B18]">No dairy onboarding history yet</p>
                <p className="text-[11px] text-[#817A75] mt-1">
                  Monthly registration trends will appear after registering your first dairy tenant.
                </p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={onboardingTrend}
                  margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="colorDairies" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#FF6A00" stopOpacity={0.4} />
                      <stop offset="95%" stopColor="#FF6A00" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="colorActive" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10B981" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#F1E7E0" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#817A75' }} stroke="#D9CBC1" />
                  <YAxis tick={{ fontSize: 11, fill: '#817A75' }} stroke="#D9CBC1" allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderRadius: '12px',
                      border: '1px solid #F1E7E0',
                      fontSize: '12px',
                      boxShadow: '0 8px 16px rgba(0,0,0,0.08)',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="newDairies"
                    name="New Registered"
                    stroke="#FF6A00"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#colorDairies)"
                  />
                  <Area
                    type="monotone"
                    dataKey="activatedDairies"
                    name="Activated"
                    stroke="#10B981"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#colorActive)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </ClayCard>

        {/* Geographic Distribution Bar Chart */}
        <ClayCard variant="default" className="space-y-4">
          <div className="flex items-center justify-between border-b border-[#F1E7E0] pb-3">
            <div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-[#817A75]">
                Geographic Presence
              </h3>
              <p className="text-xs text-[#817A75]">Dairy nodes by state</p>
            </div>
            <MapPin className="w-4 h-4 text-[#FF6A00]" />
          </div>

          <div className="h-64 w-full">
            {isAnalyticsError ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4">
                <AlertTriangle className="w-7 h-7 text-rose-500 mb-2" />
                <p className="text-xs font-semibold text-rose-800">
                  Failed to load geographic distribution.
                </p>
              </div>
            ) : isAnalyticsLoading ? (
              <div className="h-full flex items-center justify-center text-xs text-[#817A75]">
                Loading geographic metrics...
              </div>
            ) : geographicDistribution.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center rounded-xl bg-[#FAF6F3] border border-dashed border-[#E6D8CE] px-4">
                <MapPin className="w-7 h-7 text-[#C4B5AA] mb-2" />
                <p className="text-xs font-bold text-[#211B18]">No geographic footprint yet</p>
                <p className="text-[11px] text-[#817A75] mt-1">
                  Regional tenant distribution will populate once dairies are onboarded.
                </p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={geographicDistribution}
                  margin={{ top: 10, right: 10, left: -25, bottom: 0 }}
                  layout="vertical"
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#F1E7E0" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 10, fill: '#817A75' }} stroke="#D9CBC1" allowDecimals={false} />
                  <YAxis
                    dataKey="state"
                    type="category"
                    tick={{ fontSize: 10, fill: '#211B18' }}
                    stroke="#D9CBC1"
                    width={90}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderRadius: '12px',
                      border: '1px solid #F1E7E0',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="count" name="Tenants" fill="#FF7B1A" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </ClayCard>
      </div>

      {/* Two Column Section: Recent Dairies & Recent Audit Events */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recent Dairies */}
        <ClayCard variant="default" className="space-y-4">
          <div className="flex items-center justify-between border-b border-[#F1E7E0] pb-3">
            <div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-[#817A75]">
                Recent Dairy Onboarding
              </h3>
              <p className="text-xs text-[#817A75]">Latest multi-tenant dairy registrations</p>
            </div>
            <button
              onClick={() => navigate('/dairies')}
              className="text-xs font-bold text-[#FF6A00] hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>View All</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {isDairiesError ? (
            <DatabaseErrorBanner
              title="Dairy Directory Unavailable"
              error={dairiesError}
              onRetry={() => refetchDairies()}
            />
          ) : isDairiesLoading ? (
            <div className="py-8 text-center text-xs text-[#817A75]">
              Loading registered dairies...
            </div>
          ) : recentDairies.length === 0 ? (
            <div className="py-8 px-4 text-center rounded-xl bg-[#FAF6F3] border border-dashed border-[#E6D8CE] space-y-2.5">
              <Building2 className="w-7 h-7 text-[#C4B5AA] mx-auto" />
              <div>
                <p className="text-xs font-bold text-[#211B18]">No Dairies Registered Yet</p>
                <p className="text-[11px] text-[#817A75] mt-0.5">
                  The tenant registry is clean and ready. Use Create New Dairy to provision your first cooperative.
                </p>
              </div>
              <ClayButton
                variant="outline"
                size="sm"
                onClick={() => setCreateModalOpen(true)}
                leftIcon={<Plus className="w-3.5 h-3.5" />}
              >
                Create New Dairy
              </ClayButton>
            </div>
          ) : (
            <div className="divide-y divide-[#F1E7E0]">
              {recentDairies.slice(0, 4).map((dairy) => (
                <div
                  key={dairy.id}
                  onClick={() => navigate(`/dairies/${dairy.id}`)}
                  className="py-3 flex items-center justify-between hover:bg-[#FAF6F3] px-2 rounded-xl transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[#FFE9DC] text-[#FF6A00] flex items-center justify-center font-bold text-xs border border-[#FDBA74]/50">
                      <Building2 className="w-4 h-4" />
                    </div>
                    <div className="flex flex-col">
                      <span className="font-bold text-xs text-[#211B18]">{dairy.name}</span>
                      <span className="text-[11px] text-[#817A75]">
                        {dairy.location.district}, {dairy.location.state} • {dairy.code}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <ClayBadge variant={dairy.status} />
                    <ArrowUpRight className="w-4 h-4 text-[#817A75]" />
                  </div>
                </div>
              ))}
            </div>
          )}
        </ClayCard>

        {/* Recent Administrative Audit Trail */}
        <ClayCard variant="default" className="space-y-4">
          <div className="flex items-center justify-between border-b border-[#F1E7E0] pb-3">
            <div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-[#817A75]">
                Administrative Actions Audit
              </h3>
              <p className="text-xs text-[#817A75]">Real-time append-only administrative ledger</p>
            </div>
            <button
              onClick={() => navigate('/audit')}
              className="text-xs font-bold text-[#FF6A00] hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>All Logs</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {isAuditsError ? (
            <DatabaseErrorBanner
              title="Audit History Unavailable"
              error={auditsError}
              onRetry={() => refetchAudits()}
            />
          ) : isAuditsLoading ? (
            <div className="py-8 text-center text-xs text-[#817A75]">
              Loading audit trail...
            </div>
          ) : recentAudits.length === 0 ? (
            <div className="py-8 px-4 text-center rounded-xl bg-[#FAF6F3] border border-dashed border-[#E6D8CE]">
              <FileText className="w-7 h-7 text-[#C4B5AA] mx-auto mb-2" />
              <p className="text-xs font-bold text-[#211B18]">No Administrative Audit Events Yet</p>
              <p className="text-[11px] text-[#817A75] mt-0.5">
                Audit records will appear here as dairy tenants and platform configurations are managed.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#F1E7E0]">
              {recentAudits.slice(0, 4).map((log) => (
                <div key={log.id} className="py-3 flex items-start gap-3">
                  <div className="w-8 h-8 rounded-xl bg-[#FAF2EC] text-[#FF6A00] flex items-center justify-center shrink-0 mt-0.5">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <span className="text-xs font-bold text-[#211B18] block truncate">
                      {log.actionDescription}
                    </span>
                    <div className="flex items-center gap-2 text-[11px] text-[#817A75] mt-0.5">
                      <span>By: {log.actorName}</span>
                      <span>•</span>
                      <span>{formatTimeRelative(log.timestamp)}</span>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-[#FAF2EC] text-[#817A75]">
                    {log.outcome?.toUpperCase() ?? '—'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </ClayCard>
      </div>

      {/* Create Dairy Modal — stay open on Step 3 so operator can inspect DB provisioning & email delivery status (SA-BUG-022) */}
      <CreateDairyModal
        isOpen={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        onSuccess={() => {
          void refetchDairies()
          void refetchMetrics()
        }}
      />
    </div>
  )
}
