import React, { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/api'
import { useAuth } from '@/context/AuthContext'
import {
  ClayAlert,
  ClayBadge,
  ClayButton,
  ClayCard,
  ClayInput,
  ClayModal,
  ClaySelect,
  ClayTable,
  type Column,
} from '@/components/ui'
import {
  Eye,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShoppingBag,
  Smartphone,
  Ban,
  CheckCircle2,
} from 'lucide-react'

interface BuyerRow {
  id: string
  buyerMembershipId: string
  globalCustomerId: string
  organizationId: string
  displayName: string
  maskedMobile: string
  role: string
  membershipStatus: string
  statusReason?: string | null
  phoneVerified: boolean
  createdAt: string
  updatedAt: string
}

interface BuyerAuditRow {
  id: string
  eventType: string
  previousStatus?: string | null
  newStatus?: string | null
  actorRole?: string | null
  reason?: string | null
  createdAt: string
}

const formatDisplayDate = (iso?: string) => {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

const normalizeIndianMobileInput = (raw: string): string => {
  const digits = raw.replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2)
  }
  return digits.slice(0, 10)
}

export const BuyerManagement: React.FC = () => {
  const { user, hasPermission } = useAuth()
  const queryClient = useQueryClient()
  const canManageBuyers = hasPermission('customers:buyer_manage' as any)

  const [searchTerm, setSearchTerm] = useState('')
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [notice, setNotice] = useState<{ type: 'success' | 'warning' | 'danger'; message: string } | null>(null)

  const [showAddModal, setShowAddModal] = useState(false)
  const [fullName, setFullName] = useState('')
  const [mobileNumber, setMobileNumber] = useState('')
  const [formError, setFormError] = useState<string | null>(null)

  const [detailBuyerId, setDetailBuyerId] = useState<string | null>(null)
  const [statusTarget, setStatusTarget] = useState<{ buyer: BuyerRow; action: 'SUSPEND' | 'REACTIVATE' } | null>(null)
  const [statusReason, setStatusReason] = useState('')

  const { data: buyers = [], isLoading, refetch } = useQuery<BuyerRow[]>({
    queryKey: ['dairyBuyers', user?.dairyId, searchTerm, statusFilter],
    queryFn: () => api.buyers.list({ search: searchTerm, status: statusFilter }),
    enabled: Boolean(user?.dairyId),
  })

  const { data: buyerDetail, isLoading: isLoadingDetail } = useQuery<
    (BuyerRow & { auditEvents?: BuyerAuditRow[] }) | null
  >({
    queryKey: ['dairyBuyerDetail', user?.dairyId, detailBuyerId],
    queryFn: () => (detailBuyerId ? api.buyers.getById(detailBuyerId) : Promise.resolve(null)),
    enabled: Boolean(detailBuyerId && user?.dairyId),
  })

  const createMutation = useMutation({
    mutationFn: (payload: { fullName: string; mobileNumber: string }) => api.buyers.create(payload),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['dairyBuyers', user?.dairyId] })
      setShowAddModal(false)
      setFullName('')
      setMobileNumber('')
      setFormError(null)
      if (res.isDuplicate) {
        setNotice({
          type: 'warning',
          message: res.message || 'Buyer is already registered with this Dairy.',
        })
      } else {
        setNotice({
          type: 'success',
          message: res.message || 'Milk Buyer registered successfully.',
        })
      }
    },
    onError: (err: any) => {
      setFormError(err?.message || 'Failed to register Milk Buyer.')
    },
  })

  const statusMutation = useMutation({
    mutationFn: ({ id, action, reason }: { id: string; action: 'SUSPEND' | 'REACTIVATE'; reason?: string }) =>
      action === 'SUSPEND' ? api.buyers.suspend(id, reason) : api.buyers.reactivate(id, reason),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['dairyBuyers', user?.dairyId] })
      if (detailBuyerId) {
        queryClient.invalidateQueries({ queryKey: ['dairyBuyerDetail', user?.dairyId, detailBuyerId] })
      }
      setStatusTarget(null)
      setStatusReason('')
      setNotice({
        type: 'success',
        message: res.message || 'Buyer status updated.',
      })
    },
    onError: (err: any) => {
      setNotice({
        type: 'danger',
        message: err?.message || 'Failed to update Buyer status.',
      })
    },
  })

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)

    const cleanName = fullName.trim()
    const cleanPhone = normalizeIndianMobileInput(mobileNumber)
    if (cleanName.length < 2) {
      setFormError('Please enter a valid Full Name (at least 2 characters).')
      return
    }
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      setFormError('Please enter a valid 10-digit Indian mobile number starting with 6-9.')
      return
    }

    createMutation.mutate({ fullName: cleanName, mobileNumber: cleanPhone })
  }

  const columns: Column<BuyerRow>[] = [
    {
      key: 'displayName',
      header: 'Buyer Name',
      render: (row) => (
        <div>
          <p className="font-bold text-[#173F33] text-sm">{row.displayName}</p>
          <p className="text-[11px] text-[#4B6358] mt-0.5">Role: MILK_BUYER</p>
        </div>
      ),
    },
    {
      key: 'maskedMobile',
      header: 'Mobile Number',
      render: (row) => (
        <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-[#1C2C25]">
          <Smartphone size={13} className="text-[#4B6358]" />
          {row.maskedMobile}
        </span>
      ),
    },
    {
      key: 'createdAt',
      header: 'Registered',
      render: (row) => <span className="text-xs text-[#4B6358]">{formatDisplayDate(row.createdAt)}</span>,
    },
    {
      key: 'phoneVerified',
      header: 'OTP Status',
      render: (row) => (
        <ClayBadge variant={row.phoneVerified ? 'approved' : 'pending'}>
          {row.phoneVerified ? 'OTP Verified' : 'Pending First OTP'}
        </ClayBadge>
      ),
    },
    {
      key: 'membershipStatus',
      header: 'Status',
      render: (row) => {
        const s = String(row.membershipStatus || '').toUpperCase()
        const variant = s === 'ACTIVE' ? 'active' : s === 'SUSPENDED' ? 'warning' : 'rejected'
        return <ClayBadge variant={variant}>{s}</ClayBadge>
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => {
        const s = String(row.membershipStatus || '').toUpperCase()
        return (
          <div className="flex items-center justify-end gap-1.5">
            <ClayButton
              variant="ghost"
              size="sm"
              onClick={() => setDetailBuyerId(row.buyerMembershipId)}
              aria-label={`View ${row.displayName}`}
            >
              <Eye size={14} className="mr-1" /> View
            </ClayButton>
            {canManageBuyers && s === 'ACTIVE' && (
              <ClayButton
                variant="secondary"
                size="sm"
                onClick={() => {
                  setStatusTarget({ buyer: row, action: 'SUSPEND' })
                  setStatusReason('')
                }}
              >
                <Ban size={13} className="mr-1" /> Suspend
              </ClayButton>
            )}
            {canManageBuyers && (s === 'SUSPENDED' || s === 'REVOKED') && (
              <ClayButton
                variant="secondary"
                size="sm"
                onClick={() => {
                  setStatusTarget({ buyer: row, action: 'REACTIVATE' })
                  setStatusReason('')
                }}
              >
                <CheckCircle2 size={13} className="mr-1" /> Reactivate
              </ClayButton>
            )}
          </div>
        )
      },
    },
  ]

  return (
    <div className="space-y-6 text-left">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-[#173F33] flex items-center gap-2.5">
            <ShoppingBag className="text-[#245844]" size={24} />
            <span>Buyer Management</span>
          </h1>
          <p className="text-sm text-[#4B6358] mt-1">
            Register Milk Buyers for <strong>{user?.dairyName || 'your Dairy'}</strong>. Buyers sign in through the existing DFarm Customer Mobile App using Mobile + OTP.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <ClayButton variant="secondary" size="sm" onClick={() => refetch()}>
            <RefreshCw size={14} className="mr-1.5" /> Refresh
          </ClayButton>
          {canManageBuyers && (
            <ClayButton
              variant="primary"
              onClick={() => {
                setFormError(null)
                setFullName('')
                setMobileNumber('')
                setShowAddModal(true)
              }}
            >
              <Plus size={16} className="mr-1.5" /> + Add Buyer
            </ClayButton>
          )}
        </div>
      </div>

      {notice && (
        <ClayAlert
          type={notice.type}
          message={notice.message}
          action={
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-xs font-bold underline cursor-pointer"
            >
              Dismiss
            </button>
          }
        />
      )}

      <ClayCard className="!p-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="md:col-span-2 relative">
            <ClayInput
              placeholder="Search Buyers by Full Name or Mobile Number..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              leftIcon={<Search size={16} />}
            />
          </div>
          <ClaySelect
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={[
              { value: 'ALL', label: 'All Buyer Statuses' },
              { value: 'ACTIVE', label: 'Active' },
              { value: 'SUSPENDED', label: 'Suspended' },
              { value: 'REVOKED', label: 'Revoked' },
            ]}
          />
        </div>
      </ClayCard>

      <ClayCard className="!p-0 overflow-hidden">
        <ClayTable<BuyerRow>
          columns={columns}
          data={buyers}
          keyExtractor={(r) => r.buyerMembershipId}
          isLoading={isLoading}
          emptyMessage="No Milk Buyers registered for this Dairy yet. Click '+ Add Buyer' to register one."
        />
      </ClayCard>

      {/* Add Buyer Modal — Strictly Full Name + Mobile Number ONLY */}
      <ClayModal
        isOpen={showAddModal}
        onClose={() => {
          if (!createMutation.isPending) setShowAddModal(false)
        }}
        title="Add Milk Buyer"
        subtitle={`Assigned exclusively to ${user?.dairyName || 'your authenticated Dairy'} (Role: MILK_BUYER)`}
        maxWidth="md"
      >
        <form onSubmit={handleAddSubmit} className="space-y-4">
          <div className="p-3.5 rounded-xl bg-[#F7F5EB] border border-[#DDE9DC] text-xs text-[#4B6358] leading-relaxed">
            This Buyer can purchase milk and eligible products through the existing <strong>DFarm Customer Mobile App</strong> after verifying their mobile number via OTP. Existing Farmer or Staff accounts on the same mobile number remain unchanged.
          </div>

          {formError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-semibold flex items-start gap-2" role="alert">
              <ShieldAlert size={15} className="shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          <ClayInput
            label="Full Name"
            placeholder="e.g. Sunita Kulkarni"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
          />

          <ClayInput
            label="Mobile Number"
            type="tel"
            placeholder="10-digit Indian mobile number (e.g. 9822012345)"
            maxLength={13}
            value={mobileNumber}
            onChange={(e) => setMobileNumber(e.target.value)}
            hint="OTP verification occurs when the Buyer signs into the DFarm Customer Mobile App."
            required
          />

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#DDE9DC]">
            <ClayButton
              type="button"
              variant="secondary"
              onClick={() => setShowAddModal(false)}
              disabled={createMutation.isPending}
            >
              Cancel
            </ClayButton>
            <ClayButton
              type="submit"
              variant="primary"
              isLoading={createMutation.isPending}
            >
              Register Milk Buyer
            </ClayButton>
          </div>
        </form>
      </ClayModal>

      {/* Buyer Detail & Audit Modal */}
      <ClayModal
        isOpen={Boolean(detailBuyerId)}
        onClose={() => setDetailBuyerId(null)}
        title="Milk Buyer Details"
        subtitle="Independent customer buyer association for this Dairy"
        maxWidth="lg"
      >
        {isLoadingDetail ? (
          <p className="text-sm text-[#4B6358] py-4">Loading buyer details...</p>
        ) : buyerDetail ? (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 p-4 rounded-xl bg-[#F7F5EB] border border-[#DDE9DC]">
              <div>
                <span className="text-[#4B6358] block">Full Name</span>
                <strong className="text-[#173F33] text-sm">{buyerDetail.displayName}</strong>
              </div>
              <div>
                <span className="text-[#4B6358] block">Mobile Number</span>
                <strong className="text-[#1C2C25] font-mono">{buyerDetail.maskedMobile}</strong>
              </div>
              <div>
                <span className="text-[#4B6358] block">Role</span>
                <strong className="text-[#173F33]">MILK_BUYER</strong>
              </div>
              <div>
                <span className="text-[#4B6358] block">Membership Status</span>
                <strong className="text-[#173F33]">{buyerDetail.membershipStatus}</strong>
              </div>
              <div>
                <span className="text-[#4B6358] block">Phone Verification</span>
                <strong className="text-[#173F33]">
                  {buyerDetail.phoneVerified ? 'Verified via OTP' : 'Pending first OTP login'}
                </strong>
              </div>
              <div>
                <span className="text-[#4B6358] block">Registered On</span>
                <strong className="text-[#173F33]">{formatDisplayDate(buyerDetail.createdAt)}</strong>
              </div>
            </div>

            <div>
              <h4 className="font-bold text-[#173F33] mb-2">Audit History</h4>
              {Array.isArray(buyerDetail.auditEvents) && buyerDetail.auditEvents.length > 0 ? (
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {buyerDetail.auditEvents.map((ev) => (
                    <div
                      key={ev.id}
                      className="p-2.5 rounded-lg border border-[#DDE9DC] bg-white flex items-start justify-between gap-3"
                    >
                      <div>
                        <strong className="text-[#173F33]">{ev.eventType}</strong>
                        {ev.reason && <p className="text-[#4B6358] mt-0.5">{ev.reason}</p>}
                      </div>
                      <span className="text-[11px] text-[#4B6358] shrink-0">
                        {formatDisplayDate(ev.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[#4B6358]">No audit entries recorded.</p>
              )}
            </div>
          </div>
        ) : (
          <p className="text-sm text-[#4B6358] py-4">Buyer record not found.</p>
        )}
      </ClayModal>

      {/* Suspend / Reactivate Confirmation Modal */}
      <ClayModal
        isOpen={Boolean(statusTarget)}
        onClose={() => {
          if (!statusMutation.isPending) setStatusTarget(null)
        }}
        title={statusTarget?.action === 'SUSPEND' ? 'Suspend Milk Buyer' : 'Reactivate Milk Buyer'}
        subtitle={statusTarget ? `${statusTarget.buyer.displayName} (${statusTarget.buyer.maskedMobile})` : undefined}
        maxWidth="sm"
      >
        <div className="space-y-4">
          <p className="text-xs text-[#4B6358] leading-relaxed">
            {statusTarget?.action === 'SUSPEND'
              ? 'Suspending blocks this Buyer from starting or retaining an active Milk Buyer session for this Dairy. Their Farmer or Staff roles, if any, are completely unaffected.'
              : 'Reactivating restores active MILK_BUYER access for this Dairy.'}
          </p>
          <ClayInput
            label="Reason (Optional)"
            placeholder="e.g. Requested pause or compliance review"
            value={statusReason}
            onChange={(e) => setStatusReason(e.target.value)}
          />
          <div className="flex items-center justify-end gap-2 pt-2">
            <ClayButton variant="secondary" onClick={() => setStatusTarget(null)}>
              Cancel
            </ClayButton>
            <ClayButton
              variant={statusTarget?.action === 'SUSPEND' ? 'danger' : 'primary'}
              isLoading={statusMutation.isPending}
              onClick={() => {
                if (!statusTarget) return
                statusMutation.mutate({
                  id: statusTarget.buyer.buyerMembershipId,
                  action: statusTarget.action,
                  reason: statusReason.trim() || undefined,
                })
              }}
            >
              {statusTarget?.action === 'SUSPEND' ? 'Confirm Suspend' : 'Confirm Reactivate'}
            </ClayButton>
          </div>
        </div>
      </ClayModal>
    </div>
  )
}

export default BuyerManagement
