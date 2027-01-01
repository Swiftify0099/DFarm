import React, { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRightLeft, CheckCircle2, ClipboardCheck, Droplet, Plus, RefreshCw, RotateCcw, ShieldAlert } from 'lucide-react'
import { api } from '@/api'
import { useAuth, formatDateInTz } from '@/context/AuthContext'
import { ClayAlert, ClayBadge, ClayButton, ClayCard, ClayInput, ClayModal, ClaySelect, ClayTable, Column } from '@/components/ui'
import type { MilkBatchInventoryItem, MilkMovementInventoryItem, MilkTankInventoryItem } from '@/types'

export const MilkTankInventoryTab: React.FC = () => {
  const { user, timezone } = useAuth()
  const queryClient = useQueryClient()
  const [notice, setNotice] = useState<{ type: 'success' | 'danger'; message: string } | null>(null)
  const [selectedTankId, setSelectedTankId] = useState<string>('')

  const [showTankModal, setShowTankModal] = useState(false)
  const [tankForm, setTankForm] = useState({
    centerId: user?.centerId || '',
    tankCode: '',
    tankName: '',
    tankType: 'CHILLER_VAT',
    milkCategory: 'COW' as 'COW' | 'BUFFALO' | 'MIXED',
    measurementUnit: 'LITERS' as 'LITERS' | 'KG',
    capacityQuantity: '1000',
  })

  const [showReceiveModal, setShowReceiveModal] = useState(false)
  const [receiveDate, setReceiveDate] = useState(() => formatDateInTz(new Date(), timezone))
  const [receiveShift, setReceiveShift] = useState<'MORNING' | 'EVENING' | 'GENERAL'>('MORNING')
  const [receiveTemp, setReceiveTemp] = useState('4.0')

  const [showTransferModal, setShowTransferModal] = useState(false)
  const [transferForm, setTransferForm] = useState({
    sourceTankId: '',
    sourceBatchId: '',
    destinationTankId: '',
    quantity: '',
    reason: 'Center/Vat balance transfer',
  })

  const [showActionModal, setShowActionModal] = useState(false)
  const [actionForm, setActionForm] = useState({
    tankId: '',
    batchId: '',
    actionType: 'WASTAGE_LOSS' as 'WASTAGE_LOSS' | 'QUALITY_HOLD' | 'QUALITY_RELEASE' | 'QUALITY_REJECT',
    quantity: '',
    reason: '',
  })

  const [showVerifyModal, setShowVerifyModal] = useState(false)
  const [verifyForm, setVerifyForm] = useState({
    tankId: '',
    physicalObservedQuantity: '',
    reason: 'Daily dipstick closing verification',
  })

  const centersQuery = useQuery({
    queryKey: ['milkInventoryCenters'],
    queryFn: () => api.hr.getAccessibleCenters(),
  })

  const tanksQuery = useQuery({
    queryKey: ['milkInventoryTanks'],
    queryFn: () => api.milkInventory.listTanks(),
  })

  const batchesQuery = useQuery({
    queryKey: ['milkInventoryBatches', selectedTankId],
    queryFn: () => api.milkInventory.listBatches(selectedTankId || undefined),
  })

  const movementsQuery = useQuery({
    queryKey: ['milkInventoryMovements', selectedTankId],
    queryFn: () => api.milkInventory.listMovements(selectedTankId || undefined),
  })

  const reconQuery = useQuery({
    queryKey: ['milkInventoryRecon'],
    queryFn: () => api.milkInventory.getReconciliation(),
  })

  const tanks = tanksQuery.data || []
  const batches = batchesQuery.data || []
  const movements = movementsQuery.data || []
  const centers = centersQuery.data || []

  const refreshAll = () => {
    queryClient.invalidateQueries({ queryKey: ['milkInventoryTanks'] })
    queryClient.invalidateQueries({ queryKey: ['milkInventoryBatches'] })
    queryClient.invalidateQueries({ queryKey: ['milkInventoryMovements'] })
    queryClient.invalidateQueries({ queryKey: ['milkInventoryRecon'] })
  }

  const createTankMutation = useMutation({
    mutationFn: () =>
      api.milkInventory.createTank({
        centerId: tankForm.centerId || centers[0]?.id || '',
        tankCode: tankForm.tankCode,
        tankName: tankForm.tankName,
        tankType: tankForm.tankType,
        milkCategory: tankForm.milkCategory,
        measurementUnit: tankForm.measurementUnit,
        capacityQuantity: Number(tankForm.capacityQuantity),
      }),
    onSuccess: (t) => {
      refreshAll()
      setShowTankModal(false)
      setTankForm((p) => ({ ...p, tankCode: '', tankName: '' }))
      setNotice({ type: 'success', message: `Tank ${t.tankCode} (${t.measurementUnit}) registered.` })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Failed to create tank.' }),
  })

  const receiveMutation = useMutation({
    mutationFn: () => {
      const targetId = selectedTankId || tanks[0]?.id
      if (!targetId) throw new Error('Select a tank first.')
      return api.milkInventory.receiveFromCollections(targetId, {
        idempotencyKey: `RCV-UI-${targetId}-${receiveDate}-${receiveShift}-${Date.now()}`,
        businessDate: receiveDate,
        shiftType: receiveShift,
        temperatureCelsius: receiveTemp ? Number(receiveTemp) : null,
      })
    },
    onSuccess: (res) => {
      refreshAll()
      setShowReceiveModal(false)
      setNotice({ type: 'success', message: `Received ${res.allocatedCount} collection(s) into batch ${res.batch?.batchCode}.` })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Collection receipt failed.' }),
  })

  const transferMutation = useMutation({
    mutationFn: () =>
      api.milkInventory.transferBetweenTanks({
        idempotencyKey: `TRF-UI-${Date.now()}`,
        sourceTankId: transferForm.sourceTankId,
        destinationTankId: transferForm.destinationTankId,
        sourceBatchId: transferForm.sourceBatchId || null,
        quantity: Number(transferForm.quantity),
        reason: transferForm.reason,
      }),
    onSuccess: () => {
      refreshAll()
      setShowTransferModal(false)
      setNotice({ type: 'success', message: 'Atomic tank transfer completed.' })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Transfer failed.' }),
  })

  const actionMutation = useMutation({
    mutationFn: () =>
      api.milkInventory.recordWastageOrQuality({
        idempotencyKey: `WQ-UI-${Date.now()}`,
        tankId: actionForm.tankId || selectedTankId || tanks[0]?.id || '',
        batchId: actionForm.batchId || null,
        actionType: actionForm.actionType,
        quantity: Number(actionForm.quantity),
        reason: actionForm.reason,
      }),
    onSuccess: () => {
      refreshAll()
      setShowActionModal(false)
      setActionForm((p) => ({ ...p, quantity: '', reason: '' }))
      setNotice({ type: 'success', message: 'Tank wastage / quality hold movement recorded.' })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Movement failed.' }),
  })

  const verifyMutation = useMutation({
    mutationFn: () =>
      api.milkInventory.verifyPhysicalStock({
        idempotencyKey: `VER-UI-${Date.now()}`,
        tankId: verifyForm.tankId || selectedTankId || tanks[0]?.id || '',
        physicalObservedQuantity: Number(verifyForm.physicalObservedQuantity),
        reason: verifyForm.reason,
      }),
    onSuccess: (res) => {
      refreshAll()
      setShowVerifyModal(false)
      setNotice({
        type: 'success',
        message: `Physical stock verified (variance: ${Number(res.varianceQuantity).toFixed(3)}).`,
      })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Verification failed.' }),
  })

  const reverseMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api.milkInventory.reverseMovement(id, reason),
    onSuccess: () => {
      refreshAll()
      setNotice({ type: 'success', message: 'Movement reversed with compensating ledger entry.' })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Reversal blocked.' }),
  })

  const tankColumns: Column<MilkTankInventoryItem>[] = [
    {
      key: 'code',
      header: 'Tank / VAT',
      render: (r) => (
        <div>
          <span className="font-bold text-xs text-[#173F33]">{r.tankCode} — {r.tankName}</span>
          <p className="text-[11px] text-[#4B6358]">{r.centerName || ''} • {r.tankType} • {r.milkCategory}</p>
        </div>
      ),
    },
    {
      key: 'balance',
      header: 'Book Stock / Usable',
      render: (r) => (
        <div className="text-xs">
          <strong>{r.currentQuantity.toFixed(2)} {r.measurementUnit}</strong> / {r.capacityQuantity} cap
          {r.heldQuantity > 0 && <p className="text-amber-700 font-semibold">Held: {r.heldQuantity.toFixed(2)} • Usable: {r.availableQuantity.toFixed(2)}</p>}
        </div>
      ),
    },
    {
      key: 'wac',
      header: 'WAC Cost/Unit',
      render: (r) => <span className="text-xs font-semibold">₹{Number(r.weightedAvgCostPerUnit || 0).toFixed(2)}</span>,
    },
    {
      key: 'actions',
      header: 'Focus',
      align: 'right',
      render: (r) => (
        <ClayButton size="sm" variant={selectedTankId === r.id ? 'primary' : 'secondary'} onClick={() => setSelectedTankId(selectedTankId === r.id ? '' : r.id)}>
          {selectedTankId === r.id ? 'Selected' : 'Inspect'}
        </ClayButton>
      ),
    },
  ]

  const batchColumns: Column<MilkBatchInventoryItem>[] = [
    { key: 'code', header: 'Batch', render: (b) => <div><strong className="text-xs">{b.batchCode}</strong><p className="text-[11px] text-[#4B6358]">{b.tankCode} • {b.businessDate} ({b.shiftType})</p></div> },
    { key: 'qty', header: 'Available / Initial', render: (b) => <span className="text-xs">{b.availableQuantity.toFixed(2)} / {b.initialQuantity.toFixed(2)} {b.measurementUnit}</span> },
    { key: 'cost', header: 'Unit Cost', render: (b) => <span className="text-xs">₹{b.unitCost.toFixed(2)}</span> },
    { key: 'status', header: 'Quality', render: (b) => <ClayBadge variant={b.qualityStatus === 'CLEARED' ? 'approved' : b.qualityStatus === 'QUALITY_HOLD' ? 'pending' : 'neutral'}>{b.qualityStatus}</ClayBadge> },
  ]

  const movColumns: Column<MilkMovementInventoryItem>[] = [
    { key: 'type', header: 'Movement', render: (m) => <div><strong className="text-xs">{m.movementType}</strong><p className="text-[11px] text-[#4B6358]">{m.tankCode} {m.batchCode ? `• ${m.batchCode}` : ''}</p></div> },
    { key: 'qty', header: 'Qty & Bal', render: (m) => <span className="text-xs font-semibold">{m.direction} {m.quantity.toFixed(2)} {m.measurementUnit} → {m.balanceAfter.toFixed(2)}</span> },
    { key: 'reason', header: 'Reason', render: (m) => <span className="text-xs text-[#4B6358]">{m.reason || '—'}</span> },
    {
      key: 'reverse',
      header: 'Audit',
      align: 'right',
      render: (m) =>
        !m.isReversed && m.movementType !== 'REVERSAL' ? (
          <ClayButton size="sm" variant="ghost" onClick={() => reverseMutation.mutate({ id: m.id, reason: 'Operator audit reversal' })} leftIcon={<RotateCcw size={13} />}>
            Reverse
          </ClayButton>
        ) : (
          <ClayBadge variant="inactive">Reversed</ClayBadge>
        ),
    },
  ]

  return (
    <div className="space-y-4">
      {notice && <ClayAlert type={notice.type} message={notice.message} />}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ClayBadge variant={reconQuery.data?.allReconciled === false ? 'rejected' : 'approved'} icon={<CheckCircle2 size={13} />}>
            {reconQuery.data?.allReconciled === false ? 'Reconciliation Discrepancy Detected' : 'All Milk Tanks Reconciled'}
          </ClayBadge>
        </div>
        <div className="flex flex-wrap gap-2">
          <ClayButton size="sm" variant="secondary" leftIcon={<RefreshCw size={14} />} onClick={refreshAll}>Refresh</ClayButton>
          <ClayButton size="sm" variant="secondary" leftIcon={<Plus size={14} />} onClick={() => setShowTankModal(true)}>Add Tank</ClayButton>
          <ClayButton size="sm" variant="secondary" leftIcon={<Droplet size={14} />} onClick={() => setShowReceiveModal(true)} disabled={tanks.length === 0}>Receive Collection</ClayButton>
          <ClayButton size="sm" variant="secondary" leftIcon={<ArrowRightLeft size={14} />} onClick={() => {
            setTransferForm((p) => ({ ...p, sourceTankId: selectedTankId || tanks[0]?.id || '', destinationTankId: tanks[1]?.id || '' }))
            setShowTransferModal(true)
          }} disabled={tanks.length < 2}>Transfer</ClayButton>
          <ClayButton size="sm" variant="secondary" leftIcon={<ShieldAlert size={14} />} onClick={() => {
            setActionForm((p) => ({ ...p, tankId: selectedTankId || tanks[0]?.id || '' }))
            setShowActionModal(true)
          }} disabled={tanks.length === 0}>Wastage / Hold</ClayButton>
          <ClayButton size="sm" leftIcon={<ClipboardCheck size={14} />} onClick={() => {
            setVerifyForm((p) => ({ ...p, tankId: selectedTankId || tanks[0]?.id || '' }))
            setShowVerifyModal(true)
          }} disabled={tanks.length === 0}>Physical Verify</ClayButton>
        </div>
      </div>

      <ClayCard className="p-4">
        <h3 className="text-sm font-bold text-[#173F33] mb-3">Registered Tanks & Chilling Silos ({tanks.length})</h3>
        <ClayTable columns={tankColumns} data={tanks} keyExtractor={(t) => t.id} isLoading={tanksQuery.isLoading} emptyMessage="No milk tanks registered yet." />
      </ClayCard>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ClayCard className="p-4">
          <h3 className="text-sm font-bold text-[#173F33] mb-3">Traceable Batches ({batches.length})</h3>
          <ClayTable columns={batchColumns} data={batches} keyExtractor={(b) => b.id} isLoading={batchesQuery.isLoading} emptyMessage="No milk batches created yet." />
        </ClayCard>
        <ClayCard className="p-4">
          <h3 className="text-sm font-bold text-[#173F33] mb-3">Immutable Stock Movements ({movements.length})</h3>
          <ClayTable columns={movColumns} data={movements} keyExtractor={(m) => m.id} isLoading={movementsQuery.isLoading} emptyMessage="No tank movements recorded yet." />
        </ClayCard>
      </div>

      <ClayModal isOpen={showTankModal} onClose={() => setShowTankModal(false)} title="Register Milk Tank / VAT">
        <div className="space-y-3 text-left">
          <ClaySelect label="Dairy Center *" value={tankForm.centerId || centers[0]?.id || ''} onChange={(e) => setTankForm((p) => ({ ...p, centerId: e.target.value }))} options={centers.map((c) => ({ label: `${c.name} (${c.code})`, value: c.id }))} />
          <div className="grid grid-cols-2 gap-2">
            <ClayInput label="Tank Code *" placeholder="VAT-01" value={tankForm.tankCode} onChange={(e) => setTankForm((p) => ({ ...p, tankCode: e.target.value }))} />
            <ClayInput label="Tank Name *" placeholder="Cow Milk Chiller 1" value={tankForm.tankName} onChange={(e) => setTankForm((p) => ({ ...p, tankName: e.target.value }))} />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <ClaySelect label="Category" value={tankForm.milkCategory} onChange={(e) => setTankForm((p) => ({ ...p, milkCategory: e.target.value as any }))} options={[{ label: 'COW', value: 'COW' }, { label: 'BUFFALO', value: 'BUFFALO' }, { label: 'MIXED', value: 'MIXED' }]} />
            <ClaySelect label="Unit *" value={tankForm.measurementUnit} onChange={(e) => setTankForm((p) => ({ ...p, measurementUnit: e.target.value as any }))} options={[{ label: 'LITERS', value: 'LITERS' }, { label: 'KG', value: 'KG' }]} />
            <ClayInput label="Capacity *" type="number" step="0.1" value={tankForm.capacityQuantity} onChange={(e) => setTankForm((p) => ({ ...p, capacityQuantity: e.target.value }))} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <ClayButton variant="secondary" onClick={() => setShowTankModal(false)}>Cancel</ClayButton>
            <ClayButton isLoading={createTankMutation.isPending} onClick={() => createTankMutation.mutate()}>Create Tank</ClayButton>
          </div>
        </div>
      </ClayModal>

      <ClayModal isOpen={showReceiveModal} onClose={() => setShowReceiveModal(false)} title="Receive Verified Collections into Tank">
        <div className="space-y-3 text-left">
          <ClaySelect label="Target Tank *" value={selectedTankId || tanks[0]?.id || ''} onChange={(e) => setSelectedTankId(e.target.value)} options={tanks.map((t) => ({ label: `${t.tankCode} (${t.measurementUnit})`, value: t.id }))} />
          <div className="grid grid-cols-3 gap-2">
            <ClayInput label="Collection Date" type="date" value={receiveDate} onChange={(e) => setReceiveDate(e.target.value)} />
            <ClaySelect label="Shift" value={receiveShift} onChange={(e) => setReceiveShift(e.target.value as any)} options={[{ label: 'MORNING', value: 'MORNING' }, { label: 'EVENING', value: 'EVENING' }, { label: 'GENERAL', value: 'GENERAL' }]} />
            <ClayInput label="Temp (°C)" type="number" step="0.1" value={receiveTemp} onChange={(e) => setReceiveTemp(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <ClayButton variant="secondary" onClick={() => setShowReceiveModal(false)}>Cancel</ClayButton>
            <ClayButton isLoading={receiveMutation.isPending} onClick={() => receiveMutation.mutate()}>Receive Unallocated Collections</ClayButton>
          </div>
        </div>
      </ClayModal>

      <ClayModal isOpen={showTransferModal} onClose={() => setShowTransferModal(false)} title="Transfer Milk Between Tanks">
        <div className="space-y-3 text-left">
          <ClaySelect label="Source Tank" value={transferForm.sourceTankId} onChange={(e) => setTransferForm((p) => ({ ...p, sourceTankId: e.target.value, sourceBatchId: '' }))} options={tanks.map((t) => ({ label: `${t.tankCode} (${t.availableQuantity} ${t.measurementUnit})`, value: t.id }))} />
          <ClaySelect
            label="Source Batch (Recommended — keeps batch balanced)"
            value={transferForm.sourceBatchId}
            onChange={(e) => setTransferForm((p) => ({ ...p, sourceBatchId: e.target.value }))}
            options={[
              { label: '-- Tank-level transfer (no batch selected) --', value: '' },
              ...batches.filter((b) => b.tankId === transferForm.sourceTankId && b.usableQuantity > 0).map((b) => ({
                label: `${b.batchCode} (${b.usableQuantity.toFixed(2)} ${b.measurementUnit})`,
                value: b.id,
              })),
            ]}
          />
          <ClaySelect label="Destination Tank" value={transferForm.destinationTankId} onChange={(e) => setTransferForm((p) => ({ ...p, destinationTankId: e.target.value }))} options={tanks.map((t) => ({ label: `${t.tankCode} (${t.measurementUnit})`, value: t.id }))} />
          <ClayInput label="Quantity" type="number" step="0.1" value={transferForm.quantity} onChange={(e) => setTransferForm((p) => ({ ...p, quantity: e.target.value }))} />
          <ClayInput label="Reason" value={transferForm.reason} onChange={(e) => setTransferForm((p) => ({ ...p, reason: e.target.value }))} />
          <div className="flex justify-end gap-2 pt-2">
            <ClayButton variant="secondary" onClick={() => setShowTransferModal(false)}>Cancel</ClayButton>
            <ClayButton isLoading={transferMutation.isPending} onClick={() => transferMutation.mutate()}>Transfer Stock</ClayButton>
          </div>
        </div>
      </ClayModal>

      <ClayModal isOpen={showActionModal} onClose={() => setShowActionModal(false)} title="Record Wastage or Quality Hold">
        <div className="space-y-3 text-left">
          <ClaySelect label="Tank" value={actionForm.tankId} onChange={(e) => setActionForm((p) => ({ ...p, tankId: e.target.value, batchId: '' }))} options={tanks.map((t) => ({ label: `${t.tankCode} (${t.currentQuantity} ${t.measurementUnit})`, value: t.id }))} />
          <ClaySelect
            label="Batch (Recommended — keeps batch balanced)"
            value={actionForm.batchId}
            onChange={(e) => setActionForm((p) => ({ ...p, batchId: e.target.value }))}
            options={[
              { label: '-- Tank-level action (no batch selected) --', value: '' },
              ...batches.filter((b) => b.tankId === actionForm.tankId && b.availableQuantity > 0).map((b) => ({
                label: `${b.batchCode} (${b.availableQuantity.toFixed(2)} ${b.measurementUnit})`,
                value: b.id,
              })),
            ]}
          />
          <ClaySelect label="Action Type" value={actionForm.actionType} onChange={(e) => setActionForm((p) => ({ ...p, actionType: e.target.value as any }))} options={[{ label: 'Wastage / Spillage Loss', value: 'WASTAGE_LOSS' }, { label: 'Quality Hold', value: 'QUALITY_HOLD' }, { label: 'Release Quality Hold', value: 'QUALITY_RELEASE' }, { label: 'Quality Rejection', value: 'QUALITY_REJECT' }]} />
          <ClayInput label="Quantity" type="number" step="0.1" value={actionForm.quantity} onChange={(e) => setActionForm((p) => ({ ...p, quantity: e.target.value }))} />
          <ClayInput label="Audit Reason *" value={actionForm.reason} onChange={(e) => setActionForm((p) => ({ ...p, reason: e.target.value }))} />
          <div className="flex justify-end gap-2 pt-2">
            <ClayButton variant="secondary" onClick={() => setShowActionModal(false)}>Cancel</ClayButton>
            <ClayButton isLoading={actionMutation.isPending} onClick={() => actionMutation.mutate()}>Submit Action</ClayButton>
          </div>
        </div>
      </ClayModal>

      <ClayModal isOpen={showVerifyModal} onClose={() => setShowVerifyModal(false)} title="Physical Closing Stock Verification">
        <div className="space-y-3 text-left">
          <ClaySelect label="Tank" value={verifyForm.tankId} onChange={(e) => setVerifyForm((p) => ({ ...p, tankId: e.target.value }))} options={tanks.map((t) => ({ label: `${t.tankCode} (Book: ${t.currentQuantity} ${t.measurementUnit})`, value: t.id }))} />
          <ClayInput label="Physical Observed Closing Quantity" type="number" step="0.1" value={verifyForm.physicalObservedQuantity} onChange={(e) => setVerifyForm((p) => ({ ...p, physicalObservedQuantity: e.target.value }))} />
          <ClayInput label="Verification Notes *" value={verifyForm.reason} onChange={(e) => setVerifyForm((p) => ({ ...p, reason: e.target.value }))} />
          <div className="flex justify-end gap-2 pt-2">
            <ClayButton variant="secondary" onClick={() => setShowVerifyModal(false)}>Cancel</ClayButton>
            <ClayButton isLoading={verifyMutation.isPending} onClick={() => verifyMutation.mutate()}>Record Verification</ClayButton>
          </div>
        </div>
      </ClayModal>
    </div>
  )
}
