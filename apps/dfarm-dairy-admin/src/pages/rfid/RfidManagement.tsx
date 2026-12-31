import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@/api'
import { useAuth } from '@/context/AuthContext'
import type { RfidCardRecord, DairyDebitCardRecord, RfidAuditEntry } from '@/types'
import {
  ClayCard,
  ClayButton,
  ClayBadge,
  ClayModal,
  ConfirmationModal,
  ClayAlert,
  ClayInput,
  ClaySelect,
  ClayTable,
  Column,
} from '@/components/ui'
import { RfidCardVisual } from '@/assets/illustrations'
import { CreditCard, Shield, PlusCircle, Smartphone, History, Ban } from 'lucide-react'

export const RfidManagement: React.FC = () => {
  const queryClient = useQueryClient()
  const { user, hasPermission } = useAuth()
  const canManageRfid = hasPermission('rfid:manage')
  const canManageDairyDebit = hasPermission('rfid:manage_dairy_debit_cards')

  const [activeTab, setActiveTab] = useState<'FARMER' | 'DEBIT' | 'AUDIT'>('FARMER')

  const [showAssignModal, setShowAssignModal] = useState(false)
  const [showLostModal, setShowLostModal] = useState(false)
  const [selectedCard, setSelectedCard] = useState<RfidCardRecord | null>(null)
  const [cardUidInput, setCardUidInput] = useState('')
  const [selectedCustomerId, setSelectedCustomerId] = useState('')

  // Dairy Milk Debit Card state
  const [showIssueDebitModal, setShowIssueDebitModal] = useState(false)
  const [debitCardUid, setDebitCardUid] = useState('')
  const [debitLabel, setDebitLabel] = useState('Dairy Milk Debit Card')
  const [debitHolderName, setDebitHolderName] = useState('')
  const [debitLinkedCustomerId, setDebitLinkedCustomerId] = useState('')
  const [debitCenterId, setDebitCenterId] = useState('')
  const [debitMaxDailyLiters, setDebitMaxDailyLiters] = useState('')
  const [targetDebitCard, setTargetDebitCard] = useState<DairyDebitCardRecord | null>(null)
  const [debitActionStatus, setDebitActionStatus] = useState<'REVOKED' | 'BLOCKED' | 'LOST' | 'ACTIVE'>('REVOKED')

  const [notice, setNotice] = useState<{ type: 'success' | 'danger'; message: string } | null>(null)

  const { data: cards = [], isLoading } = useQuery({
    queryKey: ['rfidCards', user?.dairyId],
    queryFn: () => api.rfid.getAll(),
  })

  const { data: debitCards = [], isLoading: isDebitLoading } = useQuery({
    queryKey: ['dairyDebitCards', user?.dairyId],
    queryFn: () => api.rfid.getDairyDebitCards(false),
    enabled: activeTab === 'DEBIT',
  })

  const { data: auditEntries = [], isLoading: isAuditLoading } = useQuery({
    queryKey: ['rfidAuditLogs', user?.dairyId],
    queryFn: () => api.rfid.getAuditLogs(),
    enabled: activeTab === 'AUDIT',
  })

  const { data: customers = [] } = useQuery({
    queryKey: ['customers', user?.dairyId],
    queryFn: () => api.customers.getAll(),
  })

  const { data: centers = [] } = useQuery({
    queryKey: ['staffCenters', user?.dairyId],
    queryFn: () => api.staff.getCenters(),
  })

  const assignMutation = useMutation({
    mutationFn: ({ cardUid, customerId }: { cardUid: string; customerId: string }) =>
      api.rfid.assign(cardUid, customerId, user?.fullName || 'Dairy Admin'),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rfidCards', user?.dairyId] })
      queryClient.invalidateQueries({ queryKey: ['customers', user?.dairyId] })
      setShowAssignModal(false)
      setCardUidInput('')
      setSelectedCustomerId('')
      setNotice({ type: 'success', message: 'RFID Smart Card successfully assigned to farmer profile.' })
    },
    onError: (err: any) => {
      setNotice({ type: 'danger', message: err.message || 'Failed to assign RFID card' })
    },
  })

  const unassignMutation = useMutation({
    mutationFn: ({ cardUid, customerId }: { cardUid: string; customerId?: string }) =>
      api.rfid.unassign(cardUid, customerId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rfidCards', user?.dairyId] })
      queryClient.invalidateQueries({ queryKey: ['customers', user?.dairyId] })
      setNotice({ type: 'success', message: 'RFID card unassigned cleanly.' })
    },
    onError: (err: any) => {
      setNotice({ type: 'danger', message: err.message || 'Failed to unassign card' })
    },
  })

  const markLostMutation = useMutation({
    mutationFn: ({ cardUid, reason }: { cardUid: string; reason: string }) =>
      api.rfid.markLost(cardUid, reason, user?.fullName || 'Dairy Admin'),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rfidCards', user?.dairyId] })
      queryClient.invalidateQueries({ queryKey: ['customers', user?.dairyId] })
      setShowLostModal(false)
      setNotice({ type: 'success', message: 'RFID card marked as LOST. Prevented future kiosk scans.' })
    },
    onError: (err: any) => {
      setNotice({ type: 'danger', message: err.message || 'Failed to mark card lost' })
    },
  })

  const issueDebitMutation = useMutation({
    mutationFn: () =>
      api.rfid.issueDairyDebitCard({
        cardUid: debitCardUid,
        issuedLabel: debitLabel || 'Dairy Milk Debit Card',
        holderName: debitHolderName || undefined,
        assignedCenterId: debitCenterId || undefined,
        linkedCustomerId: debitLinkedCustomerId || undefined,
        maxDailyLiters: debitMaxDailyLiters ? Number(debitMaxDailyLiters) : undefined,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dairyDebitCards', user?.dairyId] })
      setShowIssueDebitModal(false)
      setDebitCardUid('')
      setDebitHolderName('')
      setDebitLinkedCustomerId('')
      setDebitMaxDailyLiters('')
      setNotice({ type: 'success', message: 'Dairy Milk Debit RFID card issued and ready for kiosk sale deductions.' })
    },
    onError: (err: any) => {
      setNotice({ type: 'danger', message: err.message || 'Failed issuing Dairy Debit RFID card' })
    },
  })

  const revokeDebitMutation = useMutation({
    mutationFn: ({ cardId, status, reason }: { cardId: string; status: 'REVOKED' | 'BLOCKED' | 'LOST' | 'ACTIVE'; reason: string }) =>
      api.rfid.revokeDairyDebitCard(cardId, status, reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dairyDebitCards', user?.dairyId] })
      setTargetDebitCard(null)
      setNotice({ type: 'success', message: 'Dairy Debit RFID card status updated.' })
    },
    onError: (err: any) => {
      setNotice({ type: 'danger', message: err.message || 'Failed updating Dairy Debit card status' })
    },
  })

  const customerOptions = customers.map((c) => ({
    label: `${c.customerCode} — ${c.fullName} (+91 ${c.mobileNumber})`,
    value: c.id,
  }))

  const columns: Column<RfidCardRecord>[] = [
    {
      key: 'cardUid',
      header: 'Card UID',
      render: (r) => (
        <div className="flex items-center gap-2">
          <RfidCardVisual size={20} />
          <span className="font-mono font-bold text-xs text-[#211B18]">{r.cardUid}</span>
        </div>
      ),
    },
    {
      key: 'customerName',
      header: 'Assigned Farmer',
      render: (r) =>
        r.customerId ? (
          <div>
            <span className="font-extrabold text-[#FF6A00] text-xs bg-[#FFE9DC] px-2 py-0.5 rounded">
              {r.customerCode}
            </span>
            <span className="font-bold text-[#211B18] text-sm ml-2">{r.customerName}</span>
          </div>
        ) : (
          <span className="text-xs text-[#817A75] italic">Unassigned Card</span>
        ),
    },
    {
      key: 'lastScannedAt',
      header: 'Last Device Scan',
      render: (r) =>
        r.lastScannedAt ? (
          <div className="text-xs">
            <p className="font-semibold text-[#211B18]">{new Date(r.lastScannedAt).toLocaleString()}</p>
            <p className="text-[10px] text-[#817A75]">{r.lastScannedDevice}</p>
          </div>
        ) : (
          <span className="text-xs text-[#817A75]">Never scanned</span>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <ClayBadge
          variant={
            r.status === 'ACTIVE'
              ? 'approved'
              : r.status === 'LOST'
              ? 'rejected'
              : 'neutral'
          }
        >
          {r.status}
        </ClayBadge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="flex items-center justify-end gap-2">
          {r.status === 'ACTIVE' && canManageRfid && (
            <>
              <ClayButton
                variant="secondary"
                size="sm"
                onClick={() => unassignMutation.mutate({ cardUid: r.cardUid, customerId: r.customerId })}
              >
                Unassign
              </ClayButton>
              <ClayButton
                variant="ghost"
                size="sm"
                className="text-red-600 hover:bg-red-50"
                onClick={() => {
                  setSelectedCard(r)
                  setShowLostModal(true)
                }}
              >
                Mark Lost
              </ClayButton>
            </>
          )}
        </div>
      ),
    },
  ]

  const debitColumns: Column<DairyDebitCardRecord>[] = [
    {
      key: 'cardUid',
      header: 'Debit Card UID',
      render: (r) => <span className="font-mono font-bold text-xs text-[#211B18]">{r.cardUid}</span>,
    },
    {
      key: 'issuedLabel',
      header: 'Label / Holder',
      render: (r) => (
        <div>
          <span className="font-bold text-xs text-[#211B18] block">{r.issuedLabel}</span>
          <span className="text-[11px] text-[#817A75]">
            {r.holderName || 'Counter Buyer'} {r.assignedCenterName ? `• ${r.assignedCenterName}` : '• All Centers'}
          </span>
        </div>
      ),
    },
    {
      key: 'linkedCustomer',
      header: 'Linked Account Deduction',
      render: (r) =>
        r.linkedCustomerId ? (
          <span className="text-xs font-semibold text-[#FF6A00]">
            {r.linkedCustomerCode} — {r.linkedCustomerName}
          </span>
        ) : (
          <span className="text-xs text-[#817A75]">Direct Dairy Debit / Cash Counter</span>
        ),
    },
    {
      key: 'maxDailyLiters',
      header: 'Daily Limit',
      render: (r) => (
        <span className="font-mono text-xs text-[#211B18]">
          {r.maxDailyLiters ? `${r.maxDailyLiters} L/day` : 'No Cap'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <ClayBadge variant={r.status === 'ACTIVE' ? 'approved' : 'rejected'}>{r.status}</ClayBadge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="flex items-center justify-end gap-1.5">
          {r.status === 'ACTIVE' ? (
            canManageDairyDebit && (
              <ClayButton
                variant="ghost"
                size="sm"
                className="text-red-600 hover:bg-red-50"
                leftIcon={<Ban size={12} />}
                onClick={() => {
                  setDebitActionStatus('REVOKED')
                  setTargetDebitCard(r)
                }}
              >
                Revoke
              </ClayButton>
            )
          ) : (
            canManageDairyDebit && (
              <ClayButton
                variant="secondary"
                size="sm"
                onClick={() => {
                  setDebitActionStatus('ACTIVE')
                  setTargetDebitCard(r)
                }}
              >
                Reactivate
              </ClayButton>
            )
          )}
        </div>
      ),
    },
  ]

  const auditColumns: Column<RfidAuditEntry>[] = [
    {
      key: 'created_at',
      header: 'Timestamp',
      render: (a) => <span className="font-mono text-xs">{new Date(a.created_at).toLocaleString()}</span>,
    },
    {
      key: 'card_uid',
      header: 'Card UID',
      render: (a) => <span className="font-mono font-bold text-xs">{a.card_uid}</span>,
    },
    {
      key: 'action',
      header: 'Action',
      render: (a) => <ClayBadge variant="neutral">{a.action}</ClayBadge>,
    },
    {
      key: 'actor',
      header: 'Operator / Reason',
      render: (a) => (
        <div className="text-xs">
          <span className="font-semibold text-[#211B18]">{a.actor_name || 'System'}</span>
          {a.reason && <p className="text-[#817A75]">{a.reason}</p>}
        </div>
      ),
    },
  ]

  return (
    <div className="space-y-6 text-left">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <RfidCardVisual size={28} />
            <h1 className="text-2xl font-black text-[#211B18] tracking-tight">RFID Card Registry</h1>
          </div>
          <p className="text-xs text-[#817A75] mt-1 font-medium">
            Manage farmer milk-intake smart cards, Special Dairy Milk Debit cards, and card audit logs.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {activeTab === 'FARMER' && canManageRfid && (
            <ClayButton
              variant="primary"
              size="sm"
              onClick={() => setShowAssignModal(true)}
              leftIcon={<PlusCircle size={16} />}
            >
              Assign Farmer Card
            </ClayButton>
          )}
          {activeTab === 'DEBIT' && canManageDairyDebit && (
            <ClayButton
              variant="primary"
              size="sm"
              onClick={() => setShowIssueDebitModal(true)}
              leftIcon={<CreditCard size={16} />}
            >
              Issue Dairy Debit Card
            </ClayButton>
          )}
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        <ClayButton
          variant={activeTab === 'FARMER' ? 'primary' : 'secondary'}
          size="sm"
          onClick={() => setActiveTab('FARMER')}
          leftIcon={<CreditCard size={14} />}
        >
          Farmer Intake RFID Cards
        </ClayButton>
        <ClayButton
          variant={activeTab === 'DEBIT' ? 'primary' : 'secondary'}
          size="sm"
          onClick={() => setActiveTab('DEBIT')}
          leftIcon={<CreditCard size={14} />}
        >
          Dairy Milk Debit RFID Cards
        </ClayButton>
        <ClayButton
          variant={activeTab === 'AUDIT' ? 'primary' : 'secondary'}
          size="sm"
          onClick={() => setActiveTab('AUDIT')}
          leftIcon={<History size={14} />}
        >
          RFID Audit Trail
        </ClayButton>
      </div>

      {notice && (
        <ClayAlert
          type={notice.type}
          message={notice.message}
          action={
            <button onClick={() => setNotice(null)} className="text-xs underline font-bold cursor-pointer">
              Dismiss
            </button>
          }
        />
      )}

      {/* Hardware Reader Status Banner */}
      <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 flex items-center justify-between text-xs text-amber-800">
        <div className="flex items-center gap-2">
          <Smartphone size={16} className="text-amber-600 shrink-0" />
          <span>
            <strong>Physical Desktop USB RFID Reader:</strong> Not Detected / Disconnected. Direct manual UID entry is active.
          </span>
        </div>
        <ClayBadge variant="neutral">MANUAL ENTRY MODE</ClayBadge>
      </div>

      {/* Rules Banner */}
      <div className="p-4 bg-white rounded-xl border border-[#F1E7E0] flex items-start gap-3 shadow-xs text-xs text-[#817A75] leading-relaxed">
        <Shield size={18} className="text-[#FF6A00] shrink-0 mt-0.5" />
        <div>
          <span className="font-bold text-[#211B18]">Unique Card Assignment Policy: </span>
          Each physical RFID tag UID can belong to only one active farmer at a time. If a card is reported missing or
          damaged, it must be marked as LOST before a replacement tag can be authorized.
        </div>
      </div>

      {/* Active Tab Content */}
      {activeTab === 'FARMER' && (
        <ClayCard className="!p-0 overflow-hidden">
          <ClayTable
            columns={columns}
            data={cards}
            keyExtractor={(c) => c.id}
            isLoading={isLoading}
            emptyMessage="No farmer intake RFID cards registered"
            emptySubtext="Use 'Assign Farmer Card' to bind a card UID to a producer."
          />
        </ClayCard>
      )}

      {activeTab === 'DEBIT' && (
        <ClayCard className="!p-0 overflow-hidden">
          <ClayTable
            columns={debitColumns}
            data={debitCards}
            keyExtractor={(c) => c.id}
            isLoading={isDebitLoading}
            emptyMessage="No Dairy Milk Debit RFID cards issued"
            emptySubtext="Issue a Special Dairy Milk Debit RFID card for selling/deducting milk on the collection terminal."
          />
        </ClayCard>
      )}

      {activeTab === 'AUDIT' && (
        <ClayCard className="!p-0 overflow-hidden">
          <ClayTable
            columns={auditColumns}
            data={auditEntries}
            keyExtractor={(a) => a.id}
            isLoading={isAuditLoading}
            emptyMessage="No RFID lifecycle audit entries recorded"
          />
        </ClayCard>
      )}

      {/* Assign Farmer Card Modal */}
      <ClayModal
        isOpen={showAssignModal}
        onClose={() => setShowAssignModal(false)}
        title="Assign RFID Smart Card to Farmer"
        subtitle="Registers physical card UID with customer profile (credit on milk delivery)"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (cardUidInput && selectedCustomerId) {
              assignMutation.mutate({ cardUid: cardUidInput, customerId: selectedCustomerId })
            }
          }}
          className="space-y-4 text-left"
        >
          <ClayInput
            label="RFID Card UID / Serial (4–64 alphanumeric chars)"
            placeholder="Scan card or enter UID"
            value={cardUidInput}
            onChange={(e) => setCardUidInput(e.target.value.toUpperCase())}
            required
          />

          <ClaySelect
            label="Select Farmer"
            options={[{ label: '-- Select Registered Farmer --', value: '' }, ...customerOptions]}
            value={selectedCustomerId}
            onChange={(e) => setSelectedCustomerId(e.target.value as string)}
            required
          />

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#F1E7E0]">
            <ClayButton variant="ghost" size="md" type="button" onClick={() => setShowAssignModal(false)}>
              Cancel
            </ClayButton>
            <ClayButton
              variant="primary"
              size="md"
              type="submit"
              isLoading={assignMutation.isPending}
              disabled={!cardUidInput || !selectedCustomerId}
            >
              Assign Card
            </ClayButton>
          </div>
        </form>
      </ClayModal>

      {/* Issue Special Dairy Debit RFID Card Modal */}
      <ClayModal
        isOpen={showIssueDebitModal}
        onClose={() => setShowIssueDebitModal(false)}
        title="Issue Special Dairy Milk Debit RFID Card"
        subtitle="Creates a card used to sell/debit milk from dairy stock (posts Dairy Sales ledger + optional customer debit)"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            issueDebitMutation.mutate()
          }}
          className="space-y-4 text-left"
        >
          <ClayInput
            label="RFID Card UID / Serial *"
            placeholder="Scan or enter card UID"
            value={debitCardUid}
            onChange={(e) => setDebitCardUid(e.target.value.toUpperCase())}
            required
          />
          <ClayInput
            label="Issued Label *"
            placeholder="e.g. Retail Booth Card #1"
            value={debitLabel}
            onChange={(e) => setDebitLabel(e.target.value)}
            required
          />
          <ClayInput
            label="Holder Name (Optional)"
            placeholder="e.g. Counter Distributor"
            value={debitHolderName}
            onChange={(e) => setDebitHolderName(e.target.value)}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <ClaySelect
              label="Center Scope (Optional)"
              options={[
                { label: 'All Centers (Dairy-Wide)', value: '' },
                ...centers.map((c) => ({ label: `${c.name} (${c.code})`, value: c.id })),
              ]}
              value={debitCenterId}
              onChange={(e) => setDebitCenterId(e.target.value)}
            />
            <ClayInput
              label="Max Daily Liters Cap (Optional)"
              type="number"
              step="0.5"
              placeholder="e.g. 50"
              value={debitMaxDailyLiters}
              onChange={(e) => setDebitMaxDailyLiters(e.target.value)}
            />
          </div>
          <ClaySelect
            label="Linked Customer Debit Account (Optional)"
            options={[
              { label: 'Direct Dairy Sale (No Customer Debit)', value: '' },
              ...customerOptions,
            ]}
            value={debitLinkedCustomerId}
            onChange={(e) => setDebitLinkedCustomerId(e.target.value)}
          />
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#F1E7E0]">
            <ClayButton variant="ghost" size="md" type="button" onClick={() => setShowIssueDebitModal(false)}>
              Cancel
            </ClayButton>
            <ClayButton
              variant="primary"
              size="md"
              type="submit"
              isLoading={issueDebitMutation.isPending}
              disabled={!debitCardUid.trim() || !debitLabel.trim()}
            >
              Issue Debit Card
            </ClayButton>
          </div>
        </form>
      </ClayModal>

      {/* Mark Lost Modal */}
      <ConfirmationModal
        isOpen={showLostModal}
        onClose={() => setShowLostModal(false)}
        onConfirm={async (reason) => {
          if (selectedCard && reason) {
            await markLostMutation.mutateAsync({ cardUid: selectedCard.cardUid, reason })
          }
        }}
        title="Mark RFID Card as Lost"
        message={`Mark card ${selectedCard?.cardUid} assigned to ${selectedCard?.customerName} as LOST? This card will immediately be rejected by all collection kiosks.`}
        confirmText="Confirm Mark Lost"
        variant="danger"
        requireReason={true}
        reasonLabel="Loss Report Reason"
        reasonPlaceholder="e.g. Card misplaced in transit; physical damage reported"
        isLoading={markLostMutation.isPending}
      />

      {/* Revoke / Reactivate Dairy Debit Card Confirmation */}
      <ConfirmationModal
        isOpen={Boolean(targetDebitCard)}
        onClose={() => setTargetDebitCard(null)}
        onConfirm={async (reason) => {
          if (targetDebitCard && reason) {
            await revokeDebitMutation.mutateAsync({
              cardId: targetDebitCard.id,
              status: debitActionStatus,
              reason,
            })
          }
        }}
        title={`${debitActionStatus === 'ACTIVE' ? 'Reactivate' : 'Revoke'} Dairy Debit Card`}
        message={`Update status of Dairy Debit card ${targetDebitCard?.cardUid} (${targetDebitCard?.issuedLabel}) to ${debitActionStatus}?`}
        confirmText={`Confirm ${debitActionStatus}`}
        variant={debitActionStatus === 'ACTIVE' ? 'success' : 'danger'}
        requireReason={true}
        reasonLabel="Audit Reason"
        reasonPlaceholder="e.g. Returned card / Lost in delivery / Reauthorized"
        isLoading={revokeDebitMutation.isPending}
      />
    </div>
  )
}
