import React, { useState, useEffect, useCallback } from 'react'
import type { CustomerIdentity, MilkCategory, ProvisionalCustomerLocalRecord } from '@/types'
import { localDB } from '@/services/local-storage'
import { useAuth } from '@/context/AuthContext'
import { useHardware } from '@/context/HardwareContext'
import { ClayCard, ClayInput, ClayButton, ClayBadge, ClayTable } from '@/components/ui'
import { CustomerDetailModal } from './CustomerDetailModal'
import { RegisterProvisionalCustomerModal } from '@/components/workspace/RegisterProvisionalCustomerModal'
import { Search, Users, ShieldCheck, Radio, Eye, UserCheck, UserPlus, AlertCircle, RefreshCw } from 'lucide-react'

interface CustomerLookupProps {
  onSelectCustomer?: (customer: CustomerIdentity) => void
}

export const CustomerLookup: React.FC<CustomerLookupProps> = ({ onSelectCustomer }) => {
  const { dairyId, operator } = useAuth()
  const { customersList, directorySyncMeta, isNetworkOnline, refreshCustomersAndTemplates } = useHardware()
  const [filteredCustomers, setFilteredCustomers] = useState<CustomerIdentity[]>([])
  const [provisionalCustomers, setProvisionalCustomers] = useState<ProvisionalCustomerLocalRecord[]>([])
  const [searchTerm, setSearchTerm] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | MilkCategory>('ALL')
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

  const handleManualSyncDirectory = async () => {
    setIsRefreshing(true)
    try {
      await refreshCustomersAndTemplates()
      await loadDirectory()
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
      <ClayCard className="p-4 bg-cream">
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
          data={filteredCustomers}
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
