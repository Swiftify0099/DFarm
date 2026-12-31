import React, { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { queryKeys } from '@/api/queryKeys'
import { apiClient } from '@/api/client'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { ClayCard } from '@/components/ui/ClayCard'
import { ClayTable, type ColumnDef } from '@/components/ui/ClayTable'
import { ClayBadge } from '@/components/ui/ClayBadge'
import { ClayButton } from '@/components/ui/ClayButton'
import { ClayInput } from '@/components/ui/ClayInput'
import { ClaySelect } from '@/components/ui/ClaySelect'
import { DatabaseErrorBanner } from '@/components/ui/DatabaseErrorBanner'
import { CreateDairyModal } from './CreateDairyModal'
import { SuspendDairyModal } from './SuspendDairyModal'
import { ReactivateDairyModal } from './ReactivateDairyModal'
import { DeleteDairyModal } from './DeleteDairyModal'
import type { DairyTenant } from '@/types'
import { formatDateOnly, formatMobile } from '@/utils/formatters'
import {
  Building2,
  Plus,
  Search,
  Filter,
  Eye,
  XCircle,
  CheckCircle2,
  Cpu,
  Activity,
  Database,
  CheckCircle,
  AlertTriangle,
  Trash2,
} from 'lucide-react'

export const DairyListPage: React.FC = () => {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 500).trim()
  const [statusFilter, setStatusFilter] = useState(() => {
    const initial = (searchParams.get('status') || '').trim().toLowerCase()
    return ['active', 'draft_onboarding', 'suspended'].includes(initial) ? initial : 'all'
  })
  const [stateFilter, setStateFilter] = useState('all')
  const [knownStates, setKnownStates] = useState<string[]>([])

  const [createModalOpen, setCreateModalOpen] = useState(false)
  const [selectedSuspendDairy, setSelectedSuspendDairy] = useState<DairyTenant | null>(null)
  const [retryingDairyId, setRetryingDairyId] = useState<string | null>(null)
  const [retryFeedback, setRetryFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)
  const [selectedReactivateDairy, setSelectedReactivateDairy] = useState<DairyTenant | null>(null)
  const [selectedDeleteDairy, setSelectedDeleteDairy] = useState<DairyTenant | null>(null)

  const {
    data: dairies = [],
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: queryKeys.dairies.list({ search: debouncedSearch, status: statusFilter, state: stateFilter }),
    queryFn: () =>
      apiClient.getDairies({
        search: debouncedSearch,
        status: statusFilter,
        state: stateFilter,
      }),
    staleTime: 60000,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
  })

  // Preserve previously seen states so choosing a state filter does not hide other state options
  useEffect(() => {
    const incoming = dairies.map((d) => d.location.state).filter(Boolean)
    if (incoming.length === 0) return
    setKnownStates((prev) => {
      const merged = Array.from(new Set([...prev, ...incoming])).sort()
      return merged.length === prev.length && merged.every((s, idx) => s === prev[idx]) ? prev : merged
    })
  }, [dairies])

  const statesList = knownStates

  const columns: ColumnDef<DairyTenant>[] = [
    {
      key: 'name',
      header: 'Dairy Business & Tenant Code',
      render: (d) => (
        <div className="flex flex-col">
          <span className="font-bold text-[#211B18] hover:text-[#FF6A00] transition-colors cursor-pointer" onClick={() => navigate(`/databases?dairyId=${d.id}`)}>
            {d.name}
          </span>
          <div className="flex items-center gap-2 mt-0.5">
            <span className="font-mono text-xs text-[#817A75] bg-[#FAF2EC] px-1.5 py-0.5 rounded border border-[#F1E7E0]">{d.code}</span>
            <span className="font-mono text-[10px] text-[#A8A19B] truncate max-w-[80px]" title={d.id}>ID: {d.id.slice(0, 8)}...</span>
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Dairy Lifecycle',
      render: (d) => (
        <div className="flex flex-col gap-1 items-start">
          <ClayBadge variant={d.status} />
        </div>
      ),
    },
    {
      key: 'database',
      header: 'Tenant Database & Health',
      render: (d) => {
        const provStatus = (d.provisioningStatus || 'PENDING').toUpperCase()
        const isFailed =
          provStatus === 'FAILED' ||
          provStatus === 'RETRY_REQUIRED' ||
          provStatus === 'DEPROVISION_FAILED'
        const isReady = provStatus === 'READY' || provStatus === 'ACTIVE'
        return (
          <div className="flex flex-col gap-1 text-xs">
            <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold text-[#211B18]">
              <Database className="w-3 h-3 text-[#FF6A00]" />
              <span
                className="truncate max-w-[140px]"
                title={
                  d.databaseName ||
                  `dfarm_tenant_${d.code.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${d.id.slice(0, 8)}`
                }
              >
                {d.databaseName || `dfarm_tenant_${d.code.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 10)}`}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span
                title={d.provisioningError || undefined}
                className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${
                  isFailed
                    ? 'bg-rose-100 text-rose-700'
                    : isReady
                    ? 'bg-emerald-100 text-emerald-700'
                    : 'bg-amber-100 text-amber-700'
                }`}
              >
                {provStatus}
              </span>
              {isReady ? (
                <span className="text-[10px] text-emerald-700 font-semibold flex items-center gap-0.5">
                  <CheckCircle className="w-2.5 h-2.5" /> Operational
                </span>
              ) : isFailed ? (
                <span
                  title={d.provisioningError || 'Tenant setup failed'}
                  className="text-[10px] text-rose-700 font-semibold flex items-center gap-0.5 truncate max-w-[150px]"
                >
                  <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                  {d.provisioningError ? d.provisioningError : 'Setup Failed'}
                </span>
              ) : (
                <span className="text-[10px] text-amber-700 font-semibold flex items-center gap-0.5">
                  <Activity className="w-2.5 h-2.5" /> Setup Pending
                </span>
              )}
            </div>
          </div>
        )
      },
    },
    {
      key: 'location',
      header: 'Location',
      render: (d) => (
        <div className="flex flex-col text-xs">
          <span className="text-[#211B18] font-medium">{d.location.district}</span>
          <span className="text-[#817A75]">{d.location.state}</span>
        </div>
      ),
    },
    {
      key: 'admin',
      header: 'Primary Dairy Admin',
      render: (d) => (
        <div className="flex flex-col text-xs">
          <span className="font-bold text-[#211B18]">{d.primaryAdminName}</span>
          <span className="text-[#817A75]">{formatMobile(d.primaryAdminMobile)}</span>
        </div>
      ),
    },
    {
      key: 'hardware',
      header: 'Hardware Units',
      render: (d) => (
        <div className="flex items-center gap-2 text-xs">
          <Cpu className="w-3.5 h-3.5 text-[#817A75]" />
          <span>
            <strong>{d.deviceSummary?.onlineDevicesCount || 0}</strong> /{' '}
            {d.deviceSummary?.registeredDevicesCount || 0} Online
          </span>
        </div>
      ),
    },
    {
      key: 'sync',
      header: 'Sync Health',
      render: (d) => (
        <div className="flex items-center gap-1.5">
          <ClayBadge variant={d.syncHealth?.status || 'healthy'} />
        </div>
      ),
    },
    {
      key: 'created',
      header: 'Registered',
      render: (d) => (
        <span className="text-xs text-[#817A75]">{formatDateOnly(d.createdAt)}</span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (d) => (
        <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
          {/* Database Manager Icon Button */}
          <button
            onClick={() => navigate(`/databases?dairyId=${d.id}`)}
            className="p-1.5 rounded-lg border border-[#FFD0B5] bg-[#FFF2EA] hover:bg-[#FFE0CE] text-[#FF6A00] transition-colors"
            title="Open Tenant Database Manager"
          >
            <Database className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => navigate(`/dairies/${d.id}`)}
            className="p-1.5 rounded-lg border border-[#F1E7E0] hover:bg-[#FFE9DC] text-[#211B18] hover:text-[#FF6A00] transition-colors"
            title="View Details"
          >
            <Eye className="w-3.5 h-3.5" />
          </button>

          {(d.provisioningStatus === 'FAILED' ||
            d.provisioningStatus === 'RETRY_REQUIRED' ||
            d.provisioningStatus === 'PENDING') && (
            <button
              disabled={retryingDairyId === d.id}
              onClick={async () => {
                setRetryingDairyId(d.id)
                setRetryFeedback(null)
                try {
                  const res = await apiClient.retryTenantProvisioning(d.id)
                  setRetryFeedback({
                    type: 'success',
                    message: `${d.name} (${d.code}): ${res?.message || 'Tenant provisioning and center sync verified.'}`,
                  })
                  refetch()
                } catch (retryErr: any) {
                  setRetryFeedback({
                    type: 'error',
                    message: `${d.name} (${d.code}) provisioning retry failed: ${retryErr?.message || 'Unknown error'}`,
                  })
                  refetch()
                } finally {
                  setRetryingDairyId(null)
                }
              }}
              className="p-1.5 rounded-lg border border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100 transition-colors disabled:opacity-50"
              title={
                d.provisioningError
                  ? `Retry Tenant Provisioning (${d.provisioningError})`
                  : 'Retry Tenant Database Provisioning & Center Sync'
              }
            >
              <Activity className="w-3.5 h-3.5" />
            </button>
          )}

          {d.status === 'suspended' ? (
            <button
              onClick={() => setSelectedReactivateDairy(d)}
              className="p-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors"
              title="Reactivate Tenant"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              onClick={() => setSelectedSuspendDairy(d)}
              className="p-1.5 rounded-lg border border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100 transition-colors"
              title="Suspend Tenant"
            >
              <XCircle className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            onClick={() => setSelectedDeleteDairy(d)}
            className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 transition-colors"
            title="Permanently Delete & Deprovision Tenant"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-[#211B18] tracking-tight">
            Dairy Tenant Directory
          </h1>
          <p className="text-xs text-[#817A75] mt-0.5">
            Manage multi-tenant dairy businesses, operational readiness, and primary administrator accounts.
          </p>
        </div>

        <ClayButton
          variant="primary"
          onClick={() => setCreateModalOpen(true)}
          leftIcon={<Plus className="w-4 h-4" />}
        >
          Create New Dairy
        </ClayButton>
      </div>

      {/* Filter and Search Bar */}
      {retryFeedback && (
        <div
          className={`p-3 rounded-2xl border text-xs flex items-center justify-between gap-2 ${
            retryFeedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span className="font-medium break-words">{retryFeedback.message}</span>
          <button
            type="button"
            onClick={() => setRetryFeedback(null)}
            className="text-[11px] font-bold underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      <ClayCard variant="flat" padding="sm" className="flex flex-col sm:flex-row items-center gap-3">
        <div className="flex-1 w-full">
          <ClayInput
            placeholder="Search by dairy name, code, district, or primary admin..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            leftIcon={<Search className="w-4 h-4" />}
          />
        </div>

        <div className="flex items-center gap-2.5 w-full sm:w-auto">
          <ClaySelect
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full sm:w-40"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active Only</option>
            <option value="draft_onboarding">Draft / Onboarding</option>
            <option value="suspended">Suspended Only</option>
          </ClaySelect>

          <ClaySelect
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value)}
            className="w-full sm:w-40"
          >
            <option value="all">All States</option>
            {statesList.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </ClaySelect>
        </div>
      </ClayCard>

      {/* Dairies Data Table */}
      {isError ? (
        <DatabaseErrorBanner
          title="Unable to Load Dairy Directory"
          error={error}
          onRetry={() => refetch()}
        />
      ) : (
        <ClayTable
          columns={columns}
          data={dairies}
          keyExtractor={(d) => d.id}
          isLoading={isLoading}
          onRowClick={(d) => navigate(`/dairies/${d.id}`)}
          emptyMessage="No dairy tenants found matching the specified filters."
          totalItems={dairies.length}
        />
      )}

      {/* Modals */}
      <CreateDairyModal
        isOpen={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
      />

      <SuspendDairyModal
        isOpen={!!selectedSuspendDairy}
        onClose={() => setSelectedSuspendDairy(null)}
        dairy={selectedSuspendDairy}
        onSuccess={() => refetch()}
      />

      <ReactivateDairyModal
        isOpen={!!selectedReactivateDairy}
        onClose={() => setSelectedReactivateDairy(null)}
        dairy={selectedReactivateDairy}
        onSuccess={() => refetch()}
      />

      <DeleteDairyModal
        isOpen={!!selectedDeleteDairy}
        onClose={() => setSelectedDeleteDairy(null)}
        dairy={selectedDeleteDairy}
        onSuccess={() => refetch()}
      />
    </div>
  )
}
