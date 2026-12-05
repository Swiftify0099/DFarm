import React, { useState, useEffect, useCallback, useMemo } from 'react'
import type { CustomerIdentity, MilkCategory, ProvisionalCustomerLocalRecord } from '@/types'
import { DEFAULT_DAIRY_TIMEZONE, formatDateInTimeZone, type CustomerParticipationRowDTO, type CustomerParticipationSummaryDTO } from '@dfarm/shared-types'
import { localDB } from '@/services/local-storage'
import { collectionsApi } from '@/api/client'
import { useAuth } from '@/context/AuthContext'
import { useHardware } from '@/context/HardwareContext'
import { ClayCard, ClayInput, ClayButton, ClayBadge, ClayTable } from '@/components/ui'
import { CustomerDetailModal } from './CustomerDetailModal'
import { RegisterProvisionalCustomerModal } from '@/components/workspace/RegisterProvisionalCustomerModal'
import { Search, Users, ShieldCheck, Radio, Eye, UserCheck, UserPlus, AlertCircle, RefreshCw, CheckCircle2, Clock } from 'lucide-react'

interface CustomerLookupProps {
  onSelectCustomer?: (customer: CustomerIdentity) => void
}

export const CustomerLookup: React.FC<CustomerLookupProps> = ({ onSelectCustomer }) => {
  const { dairyId, operator } = useAuth()
  const { customersList, directorySyncMeta, isNetworkOnline, activeSession, refreshCustomersAndTemplates } = useHardware()
  const [filteredCustomers, setFilteredCustomers] = useState<CustomerIdentity[]>([])
  const [provisionalCustomers, setProvisionalCustomers] = useState<ProvisionalCustomerLocalRecord[]>([])
  const [searchTerm, setSearchTerm] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | MilkCategory>('ALL')
  const [participationFilter, setParticipationFilter] = useState<'ALL' | 'DELIVERED' | 'NOT_DELIVERED'>('ALL')
  const [participationShift, setParticipationShift] = useState<'ALL' | 'MORNING' | 'EVENING'>('ALL')
  const [participationState, setParticipationState] = useState<{
    summary: CustomerParticipationSummaryDTO | null
    source: 'SERVER' | 'CACHE_OFFLINE' | null
    cachedAt: string | null
    isStale: boolean
    error: string | null
    loading: boolean
  }>({
    summary: null,
    source: null,
    cachedAt: null,
    isStale: false,
    error: null,
    loading: false,
  })
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerIdentity | null>(null)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)

  const loadDirectory = useCallback(async () => {
    setIsLoading(true)
    try {
      if (!dairyId) {
        setFilteredCustomers([])
        setProvisionalCustomers([])
        return
      }
      const [searchRes, prov] = await Promise.all([
        localDB.searchCustomersOffline({
          dairyId,
          centerId: operator?.centerId ?? null,
          query: searchTerm,
        }),
        localDB.getPendingRegistrations(dairyId, operator?.centerId ?? undefined),
      ])
      const catFiltered =
        categoryFilter === 'ALL'
          ? searchRes
          : searchRes.filter((c: CustomerIdentity) => c.preferredCategory === categoryFilter)
      setFilteredCustomers(catFiltered)
      setProvisionalCustomers(
        prov.filter((p: ProvisionalCustomerLocalRecord) => {
          if (categoryFilter !== 'ALL' && p.preferredCategory !== categoryFilter) return false
          if (!searchTerm.trim()) return true
          const q = searchTerm.toLowerCase()
          return (
            p.fullName.toLowerCase().includes(q) ||
            p.mobileNumber.includes(q) ||
            (p.village || '').toLowerCase().includes(q) ||
            p.provisionalClientUuid.toLowerCase().includes(q)
          )
        })
      )
    } catch {
      const fallback = customersList.filter((c) => {
        if (categoryFilter !== 'ALL' && c.preferredCategory !== categoryFilter) return false
        if (!searchTerm.trim()) return true
        const q = searchTerm.toLowerCase()
        return (
          c.fullName.toLowerCase().includes(q) ||
          c.customerCode.toLowerCase().includes(q) ||
          c.village.toLowerCase().includes(q) ||
          c.mobileNumber.includes(q)
        )
      })
      setFilteredCustomers(fallback)
    } finally {
      setIsLoading(false)
    }
  }, [dairyId, operator?.centerId, searchTerm, categoryFilter, customersList])

  useEffect(() => {
    loadDirectory()
  }, [loadDirectory])

  const loadParticipation = useCallback(async () => {
    if (!dairyId) return
    setParticipationState((prev) => ({ ...prev, loading: true, error: null }))
    try {
      const businessDate = activeSession?.date || formatDateInTimeZone(new Date(), DEFAULT_DAIRY_TIMEZONE)
      const res = await collectionsApi.getParticipation({
        dairyId,
        centerId: operator?.centerId ?? null,
        businessDate,
        shift: participationShift,
        milkCategory: categoryFilter,
      })
      setParticipationState({
        summary: res.summary,
        source: res.source,
        cachedAt: res.cachedAt,
        isStale: res.isStale,
        error: null,
        loading: false,
      })
    } catch (err: any) {
      setParticipationState((prev) => ({
        ...prev,
        loading: false,
        error: err?.message || 'Unable to load customer delivery participation.',
      }))
    }
  }, [dairyId, operator?.centerId, activeSession?.date, participationShift, categoryFilter, isNetworkOnline])

  useEffect(() => {
    loadParticipation()
  }, [loadParticipation])

  const participationByCustomerId = useMemo(() => {
    const map = new Map<string, CustomerParticipationRowDTO>()
    for (const row of participationState.summary?.customers || []) {
      map.set(row.customerId, row)
    }
    return map
  }, [participationState.summary])

  const visibleCustomers = useMemo(() => {
    if (participationFilter === 'ALL' || !participationState.summary) {
      return filteredCustomers
    }
    return filteredCustomers.filter((c) => {
      const p = participationByCustomerId.get(c.id)
      const delivered = Boolean(p?.delivered)
      return participationFilter === 'DELIVERED' ? delivered : !delivered
    })
  }, [filteredCustomers, participationFilter, participationState.summary, participationByCustomerId])

  const handleManualSyncDirectory = async () => {
    setIsRefreshing(true)
    try {
      await refreshCustomersAndTemplates()
      await Promise.all([loadDirectory(), loadParticipation()])
    } finally {
      setIsRefreshing(false)
    }
  }

  const handleOpenDetail = (cust: CustomerIdentity) => {
    setSelectedCustomer(cust)
    setIsModalOpen(true)
  }

  const columns = [
    {
      key: 'code',
      header: 'Code',
      render: (c: CustomerIdentity) => (
        <span className="font-mono font-bold text-xs bg-peach px-2 py-1 rounded text-primary-orange">
          {c.customerCode}
        </span>
      ),
    },
    {
      key: 'name',
      header: 'Patron Full Name',
      render: (c: CustomerIdentity) => (
        <div>
          <span className="font-bold text-sm text-text-primary block">{c.fullName}</span>
          <span className="text-xs text-text-muted">+91 {c.mobileNumber}</span>
        </div>
      ),
    },
    {
      key: 'village',
      header: 'Village',
      render: (c: CustomerIdentity) => <span className="text-xs text-text-secondary">{c.village}</span>,
    },
    {
      key: 'category',
      header: 'Milk Type',
      render: (c: CustomerIdentity) => (
        <ClayBadge variant={c.preferredCategory === 'COW' ? 'warning' : 'primary'} size="sm">
          {c.preferredCategory}
        </ClayBadge>
      ),
    },
    {
      key: 'balance',
      header: 'Pending Ledger',
      render: (c: CustomerIdentity) => (
        <span className="font-mono font-bold text-xs text-primary-orange">
          ₹{c.balanceDue.toFixed(2)}
        </span>
      ),
    },
    {
      key: 'biometric',
      header: 'Biometric Status',
      render: (c: CustomerIdentity) => {
        const hasBio = Boolean(c.biometric && c.biometric.qualityScore > 0)
        return (
          <div className={`flex items-center space-x-1.5 text-xs ${hasBio ? 'text-emerald-700' : 'text-amber-700'}`}>
            {hasBio ? (
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
            ) : (
              <AlertCircle className="w-4 h-4 text-amber-500" />
            )}
            <span className="font-semibold">
              {hasBio && c.biometric
                ? `${c.biometric.qualityScore}% (Enrolled)`
                : c.isProvisional
                ? 'Provisional'
                : 'Not Enrolled'}
            </span>
          </div>
        )
      },
    },
    {
      key: 'rfid',
      header: 'RFID UID',
      render: (c: CustomerIdentity) => (
        <div className="flex items-center space-x-1 text-xs text-text-muted font-mono">
          <Radio className="w-3.5 h-3.5 text-primary-orange" />
          <span>{c.rfidCardUid || 'None'}</span>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Action',
      render: (c: CustomerIdentity) => (
        <div className="flex items-center space-x-2">
          {onSelectCustomer && (
            <ClayButton
              variant="primary"
              size="sm"
              onClick={() => onSelectCustomer(c)}
              className="flex items-center space-x-1 text-xs"
            >
              <UserCheck className="w-3.5 h-3.5 mr-1" />
              <span>Select</span>
            </ClayButton>
          )}
          <ClayButton
            variant="secondary"
            size="sm"
            onClick={() => handleOpenDetail(c)}
            className="flex items-center space-x-1 text-xs"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>View</span>
          </ClayButton>
        </div>
      ),
    },
  ]

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      {/* Top Header Card */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2">
            <Users className="w-5 h-5 text-primary-orange" />
            <h2 className="text-xl font-bold text-text-primary">Customer Directory (F2)</h2>
            {directorySyncMeta && (
              <ClayBadge variant={directorySyncMeta.isCompleteSnapshot ? 'success' : 'warning'} size="sm">
                {directorySyncMeta.isCompleteSnapshot
                  ? `${directorySyncMeta.cachedCount} Verified`
                  : 'Partial Sync'}
              </ClayBadge>
            )}
          </div>
          <p className="text-xs text-text-muted mt-1">
            Authoritative offline customer directory for your dairy & assigned center. Search by code, RFID UID, name, or mobile.
          </p>
        </div>

        {/* Filter + Sync + Register Actions */}
        <div className="flex flex-wrap items-center gap-2">
          {(['ALL', 'COW', 'BUFFALO'] as const).map((cat) => (
            <ClayButton
              key={cat}
              variant={categoryFilter === cat ? 'primary' : 'outline'}
              size="sm"
              onClick={() => setCategoryFilter(cat)}
              className="text-xs"
            >
              {cat === 'ALL' ? 'All Patrons' : `${cat} Only`}
            </ClayButton>
          ))}
          {isNetworkOnline && (
            <ClayButton
              variant="secondary"
              size="sm"
              onClick={handleManualSyncDirectory}
              disabled={isRefreshing}
              className="flex items-center space-x-1 text-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>Sync Directory</span>
            </ClayButton>
          )}
          <ClayButton
            variant="primary"
            size="sm"
            onClick={() => setIsRegisterModalOpen(true)}
            className="flex items-center space-x-1 text-xs"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Register New Customer</span>
          </ClayButton>
        </div>
      </div>

      {/* Provisional Offline Registrations Banner */}
      {provisionalCustomers.length > 0 && (
        <ClayCard className="p-4 bg-amber-50 border border-amber-300 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-amber-900">
              Pending Server Reconciliation ({provisionalCustomers.length})
            </span>
            <span className="text-[11px] text-amber-700">
              Stored locally • Will reconcile automatically when cloud sync runs
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {provisionalCustomers.map((prov) => (
              <div
                key={prov.provisionalClientUuid}
                className="p-2.5 rounded-xl bg-white border border-amber-200 flex items-center justify-between text-xs"
              >
                <div>
                  <div className="flex items-center space-x-1.5">
                    <span className="font-bold text-text-primary">{prov.fullName}</span>
                    <ClayBadge variant="warning" size="sm">
                      {prov.reconciliationStatus}
                    </ClayBadge>
                  </div>
                  <span className="text-[11px] text-text-muted font-mono">
                    +91 {prov.mobileNumber} • {prov.preferredCategory} •{' '}
                    {prov.provisionalClientUuid.slice(0, 14)}
                  </span>
                </div>
                {onSelectCustomer && (
                  <ClayButton
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      onSelectCustomer({
                        id: prov.provisionalClientUuid,
                        provisionalClientUuid: prov.provisionalClientUuid,
                        isProvisional: true,
                        registrationStatus: 'PENDING_SERVER_RECONCILIATION',
                        dairyId: prov.dairyId,
                        centerId: prov.centerId ?? undefined,
                        customerCode: `PROV-${prov.provisionalClientUuid.slice(0, 6).toUpperCase()}`,
                        fullName: prov.fullName,
                        mobileNumber: prov.mobileNumber,
                        village: prov.village,
                        preferredCategory: prov.preferredCategory,
                        permittedCategories: prov.permittedCategories,
                        balanceDue: 0,
                        status: 'PENDING_SERVER_RECONCILIATION',
                        rfidCardUid: prov.rfidCardUid || undefined,
                      })
                    }
                    className="text-xs"
                  >
                    Select
                  </ClayButton>
                )}
              </div>
            ))}
          </div>
        </ClayCard>
      )}

      {/* Search Bar */}
      <ClayCard className="p-4 bg-cream space-y-3">
        {/* Customer Participation Summary Strip (Server-Authoritative or Explicitly Marked Stale Cache) */}
        <div className="p-3 rounded-xl bg-white border border-border-subtle space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-primary-orange" />
              <span className="text-xs font-bold text-text-primary">
                Today&apos;s Customer Delivery Participation
              </span>
              {participationState.source === 'SERVER' ? (
                <ClayBadge variant="success" size="sm">Live from Server</ClayBadge>
              ) : participationState.source === 'CACHE_OFFLINE' ? (
                <ClayBadge variant="warning" size="sm">
                  Cached Offline ({participationState.cachedAt ? new Date(participationState.cachedAt).toLocaleTimeString() : 'Stale'})
                </ClayBadge>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(['ALL', 'MORNING', 'EVENING'] as const).map((s) => (
                <ClayButton
                  key={s}
                  variant={participationShift === s ? 'primary' : 'outline'}
                  size="sm"
                  onClick={() => setParticipationShift(s)}
                  className="text-[11px]"
                >
                  {s === 'ALL' ? 'All Shifts' : s}
                </ClayButton>
              ))}
              <ClayButton
                variant="secondary"
                size="sm"
                onClick={loadParticipation}
                disabled={participationState.loading}
                className="text-[11px]"
              >
                <RefreshCw className={`w-3 h-3 mr-1 ${participationState.loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </ClayButton>
            </div>
          </div>

          {participationState.summary ? (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
              <div className="p-2 rounded-lg bg-cream border border-border-subtle">
                <span className="text-[10px] text-text-muted block">Approved Farmers</span>
                <span className="font-bold text-text-primary">{participationState.summary.totalApprovedCustomers}</span>
              </div>
              <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-200">
                <span className="text-[10px] text-emerald-700 block">Delivered</span>
                <span className="font-bold text-emerald-800">
                  {participationState.summary.deliveredCount} ({participationState.summary.collectionCount} txns)
                </span>
              </div>
              <div className="p-2 rounded-lg bg-amber-50 border border-amber-200">
                <span className="text-[10px] text-amber-800 block">Not Yet Delivered</span>
                <span className="font-bold text-amber-900">{participationState.summary.notDeliveredCount}</span>
              </div>
              <div className="p-2 rounded-lg bg-cream border border-border-subtle">
                <span className="text-[10px] text-text-muted block">Cow Delivering</span>
                <span className="font-bold text-text-primary">
                  {participationState.summary.cowDeliveringCustomers} ({participationState.summary.cowLiters.toFixed(1)} L)
                </span>
              </div>
              <div className="p-2 rounded-lg bg-cream border border-border-subtle">
                <span className="text-[10px] text-text-muted block">Buffalo Delivering</span>
                <span className="font-bold text-text-primary">
                  {participationState.summary.buffaloDeliveringCustomers} ({participationState.summary.buffaloLiters.toFixed(1)} L)
                </span>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs text-text-muted">
              <Clock className="w-3.5 h-3.5" />
              <span>
                {participationState.error || (participationState.loading ? 'Loading customer participation summary...' : 'No participation snapshot cached offline yet.')}
              </span>
            </div>
          )}

          {participationState.summary && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {(['ALL', 'DELIVERED', 'NOT_DELIVERED'] as const).map((pf) => (
                <ClayButton
                  key={pf}
                  variant={participationFilter === pf ? 'primary' : 'outline'}
                  size="sm"
                  onClick={() => setParticipationFilter(pf)}
                  className="text-xs"
                >
                  {pf === 'ALL'
                    ? 'All Farmers'
                    : pf === 'DELIVERED'
                    ? `Delivered (${participationState.summary?.deliveredCount ?? 0})`
                    : `Not Delivered (${participationState.summary?.notDeliveredCount ?? 0})`}
                </ClayButton>
              ))}
            </div>
          )}
        </div>

        <ClayInput
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Search offline or online directory by code, RFID UID, full name, village, or mobile..."
          leftIcon={<Search className="w-4 h-4 text-text-muted" />}
          className="w-full"
        />
      </ClayCard>

      {/* Patrons Table */}
      <ClayCard className="p-4 bg-cream">
        <ClayTable
          columns={columns}
          data={visibleCustomers}
          keyExtractor={(item) => item.id}
          isLoading={isLoading}
          emptyMessage="No matching verified customers found. You can register a new provisional customer above."
        />
      </ClayCard>

      {/* Customer Detail Modal */}
      <CustomerDetailModal
        customer={selectedCustomer}
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
      />

      {/* Offline Provisional Customer Registration Modal */}
      <RegisterProvisionalCustomerModal
        isOpen={isRegisterModalOpen}
        onClose={() => setIsRegisterModalOpen(false)}
        onRegistered={(created) => {
          loadDirectory()
          onSelectCustomer?.(created)
        }}
      />
    </div>
  )
}
