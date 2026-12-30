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
} from '@/components/ui'
import { RefreshCw, Settings, Truck } from 'lucide-react'

const STATUS_FILTER_OPTIONS = [
  { value: 'ALL', label: 'All Orders' },
  { value: 'PLACED', label: 'Placed (Pending Acceptance)' },
  { value: 'ACCEPTED', label: 'Accepted' },
  { value: 'PREPARING', label: 'Preparing' },
  { value: 'READY_FOR_DISPATCH', label: 'Ready for Dispatch' },
  { value: 'OUT_FOR_DELIVERY', label: 'Out for Delivery' },
  { value: 'DELIVERED', label: 'Delivered' },
  { value: 'CANCELLED', label: 'Cancelled' },
  { value: 'REJECTED', label: 'Rejected' },
]

function nextActionFor(status: string): { status: string; label: string } | null {
  switch (status) {
    case 'PLACED':
      return { status: 'ACCEPTED', label: 'Accept Order' }
    case 'ACCEPTED':
      return { status: 'PREPARING', label: 'Start Preparing' }
    case 'PREPARING':
      return { status: 'READY_FOR_DISPATCH', label: 'Ready for Dispatch' }
    case 'READY_FOR_DISPATCH':
      return { status: 'OUT_FOR_DELIVERY', label: 'Out for Delivery' }
    case 'OUT_FOR_DELIVERY':
      return { status: 'DELIVERED', label: 'Mark Delivered' }
    default:
      return null
  }
}

export const DairyOrdersPage: React.FC = () => {
  const { user, hasPermission } = useAuth()
  const qc = useQueryClient()
  const canManage = hasPermission('dairy_orders:manage' as any)

  const [statusFilter, setStatusFilter] = useState('ALL')
  const [feedback, setFeedback] = useState<{ type: 'success' | 'danger'; message: string } | null>(null)
  const [policyOpen, setPolicyOpen] = useState(false)
  const [detailOrder, setDetailOrder] = useState<any | null>(null)
  const [reasonTarget, setReasonTarget] = useState<{ order: any; status: 'REJECTED' | 'CANCELLED' } | null>(null)
  const [reasonText, setReasonText] = useState('')
  const [assigneeName, setAssigneeName] = useState('')

  const [pinsText, setPinsText] = useState('')
  const [deliveryEnabled, setDeliveryEnabled] = useState(false)
  const [codEnabled, setCodEnabled] = useState(true)
  const [onlineEnabled, setOnlineEnabled] = useState(false)
  const [subsEnabled, setSubsEnabled] = useState(false)
  const [deliveryCharge, setDeliveryCharge] = useState('0')
  const [taxRatePercent, setTaxRatePercent] = useState('0')

  const ordersQuery = useQuery({
    queryKey: ['dairyOrders', user?.dairyId, statusFilter],
    queryFn: () => api.dairyOrders.listOrders(statusFilter),
    enabled: Boolean(user?.dairyId),
  })

  const policyQuery = useQuery({
    queryKey: ['dairyDeliveryPolicy', user?.dairyId],
    queryFn: () => api.dairyOrders.getPolicy(),
    enabled: Boolean(user?.dairyId),
  })

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['dairyOrders'] })
    qc.invalidateQueries({ queryKey: ['dairyDeliveryPolicy'] })
  }

  const transitionMutation = useMutation({
    mutationFn: (vars: { orderId: string; status: string; reason?: string; deliveryAssigneeName?: string }) =>
      api.dairyOrders.transitionStatus(vars.orderId, {
        status: vars.status,
        reason: vars.reason,
        deliveryAssigneeName: vars.deliveryAssigneeName,
      }),
    onSuccess: (updated) => {
      invalidate()
      setDetailOrder(updated)
      setReasonTarget(null)
      setReasonText('')
      setFeedback({ type: 'success', message: `Order ${updated.orderNumber} updated to ${updated.orderStatus}.` })
    },
    onError: (err: any) => setFeedback({ type: 'danger', message: err?.message || 'Status update failed.' }),
  })

  const codMutation = useMutation({
    mutationFn: (orderId: string) => api.dairyOrders.confirmCodCollected(orderId),
    onSuccess: (updated) => {
      invalidate()
      setDetailOrder(updated)
      setFeedback({ type: 'success', message: `COD collection confirmed for ${updated.orderNumber}.` })
    },
    onError: (err: any) => setFeedback({ type: 'danger', message: err?.message || 'COD confirmation failed.' }),
  })

  const policyMutation = useMutation({
    mutationFn: () =>
      api.dairyOrders.savePolicy({
        deliveryEnabled,
        serviceablePinCodes: pinsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        codEnabled,
        onlinePaymentEnabled: onlineEnabled,
        subscriptionsEnabled: subsEnabled,
        deliveryCharge: Number(deliveryCharge || 0),
        taxRatePercent: Number(taxRatePercent || 0),
      }),
    onSuccess: () => {
      invalidate()
      setPolicyOpen(false)
      setFeedback({ type: 'success', message: 'Dairy delivery coverage and policy saved.' })
    },
    onError: (err: any) => setFeedback({ type: 'danger', message: err?.message || 'Failed to save policy.' }),
  })

  const openPolicy = () => {
    const p = policyQuery.data
    setDeliveryEnabled(Boolean(p?.deliveryEnabled))
    setPinsText((p?.serviceablePinCodes || []).join(', '))
    setCodEnabled(Boolean(p?.codEnabled))
    setOnlineEnabled(Boolean(p?.onlinePaymentEnabled))
    setSubsEnabled(Boolean(p?.subscriptionsEnabled))
    setDeliveryCharge(String(p?.deliveryCharge ?? 0))
    setTaxRatePercent(String(p?.taxRatePercent ?? 0))
    setPolicyOpen(true)
  }

  const orders = ordersQuery.data || []

  return (
    <div className="space-y-6 text-left">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-[#173F33] flex items-center gap-2.5">
            <Truck className="text-[#245844]" size={26} />
            Buyer Orders & Delivery
          </h1>
          <p className="text-sm text-[#4B6358] mt-1">
            Fulfil Milk and Dairy Store orders strictly belonging to this Dairy. Central Store orders are managed separately by DFarm.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <ClayButton variant="secondary" onClick={() => ordersQuery.refetch()}>
            <RefreshCw size={15} />
            Refresh
          </ClayButton>
          {canManage && (
            <ClayButton variant="primary" onClick={openPolicy}>
              <Settings size={15} />
              Delivery Coverage Policy
            </ClayButton>
          )}
        </div>
      </div>

      {feedback && (
        <ClayAlert
          type={feedback.type}
          message={feedback.message}
          action={
            <button type="button" onClick={() => setFeedback(null)} className="text-xs font-bold underline cursor-pointer">
              Dismiss
            </button>
          }
        />
      )}

      <ClayCard className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="text-xs text-[#4B6358]">
          <strong>Coverage Status:</strong>{' '}
          {policyQuery.data?.deliveryEnabled
            ? `Active · PIN codes: ${(policyQuery.data.serviceablePinCodes || []).join(', ') || 'None'} · COD: ${policyQuery.data.codEnabled ? 'ON' : 'OFF'} · Subscriptions: ${policyQuery.data.subscriptionsEnabled ? 'ON' : 'OFF'}`
            : 'Disabled (configure serviceable PIN codes to accept Buyer orders)'}
        </div>
        <div className="w-60">
          <ClaySelect
            label="Filter Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={STATUS_FILTER_OPTIONS}
          />
        </div>
      </ClayCard>

      <ClayCard className="p-0 overflow-hidden">
        {ordersQuery.isLoading ? (
          <div className="p-8 text-center text-sm text-[#4B6358]">Loading Dairy Buyer orders...</div>
        ) : orders.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#4B6358]">No Buyer orders match this filter.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-[#F7F5EB] border-b border-[#DDE9DC] text-[11px] font-extrabold uppercase text-[#4B6358]">
                  <th className="py-3 px-4">Order #</th>
                  <th className="py-3 px-4">Buyer</th>
                  <th className="py-3 px-4">Items</th>
                  <th className="py-3 px-4">Total</th>
                  <th className="py-3 px-4">Payment</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DDE9DC]/70">
                {orders.map((ord: any) => {
                  const nextAct = nextActionFor(ord.orderStatus)
                  return (
                    <tr key={ord.id} className="hover:bg-[#F7F5EB]/40">
                      <td className="py-3 px-4 font-mono font-bold text-[#173F33]">{ord.orderNumber}</td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-[#173F33]">{ord.buyerName || 'Milk Buyer'}</div>
                        <div className="text-[11px] text-[#4B6358]">{ord.deliveryAddress?.pinCode || '—'}</div>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#4B6358]">{(ord.items || []).length} item(s)</td>
                      <td className="py-3 px-4 font-bold text-[#173F33]">₹{Number(ord.totalAmount).toFixed(2)}</td>
                      <td className="py-3 px-4">
                        <ClayBadge variant={ord.paymentStatus === 'PAID' || ord.paymentStatus === 'COD_COLLECTED' ? 'active' : 'warning'}>
                          {ord.paymentStatus}
                        </ClayBadge>
                      </td>
                      <td className="py-3 px-4">
                        <ClayBadge variant={ord.orderStatus === 'DELIVERED' ? 'active' : ord.orderStatus === 'CANCELLED' || ord.orderStatus === 'REJECTED' ? 'rejected' : 'pending'}>
                          {ord.orderStatus}
                        </ClayBadge>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex justify-end gap-1.5 flex-wrap">
                          <ClayButton size="sm" variant="secondary" onClick={() => setDetailOrder(ord)}>
                            View
                          </ClayButton>
                          {canManage && nextAct && (
                            <ClayButton
                              size="sm"
                              variant="primary"
                              onClick={() => transitionMutation.mutate({ orderId: ord.id, status: nextAct.status })}
                            >
                              {nextAct.label}
                            </ClayButton>
                          )}
                          {canManage && ord.orderStatus === 'PLACED' && (
                            <ClayButton
                              size="sm"
                              variant="danger"
                              onClick={() => setReasonTarget({ order: ord, status: 'REJECTED' })}
                            >
                              Reject
                            </ClayButton>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </ClayCard>

      {/* Detail & Timeline Modal */}
      <ClayModal
        isOpen={Boolean(detailOrder)}
        onClose={() => setDetailOrder(null)}
        title={`Order ${detailOrder?.orderNumber || ''}`}
        subtitle={`Status: ${detailOrder?.orderStatus || ''} · Payment: ${detailOrder?.paymentStatus || ''}`}
        maxWidth="lg"
      >
        {detailOrder && (
          <div className="space-y-4 text-xs">
            <div className="p-3 rounded-xl bg-[#F7F5EB] border border-[#DDE9DC]">
              <div className="font-bold text-[#173F33]">Delivery Address</div>
              <div>{detailOrder.deliveryAddress?.formattedAddress || '—'}</div>
            </div>

            <div>
              <div className="font-bold text-[#173F33] mb-1">Items</div>
              {(detailOrder.items || []).map((i: any) => (
                <div key={i.id} className="flex justify-between py-1 border-b border-[#DDE9DC]/60">
                  <span>{i.quantity} × {i.productName} ({i.sourceType})</span>
                  <span className="font-bold">₹{Number(i.lineTotal).toFixed(2)}</span>
                </div>
              ))}
            </div>

            <div>
              <div className="font-bold text-[#173F33] mb-1">Status Timeline</div>
              {(detailOrder.timeline || []).map((t: any) => (
                <div key={t.id} className="py-1 border-b border-[#DDE9DC]/50">
                  <span className="font-bold">{t.newStatus}</span> · {t.actorRole || t.actorType}
                  {t.reason ? ` — ${t.reason}` : ''}
                </div>
              ))}
            </div>

            {canManage && (
              <div className="flex gap-2 flex-wrap justify-end">
                {detailOrder.paymentMethod === 'COD' && detailOrder.paymentStatus !== 'COD_COLLECTED' && (
                  <ClayButton size="sm" variant="success" onClick={() => codMutation.mutate(detailOrder.id)}>
                    Confirm COD Collected
                  </ClayButton>
                )}
                {['PLACED', 'ACCEPTED', 'PREPARING'].includes(detailOrder.orderStatus) && (
                  <ClayButton size="sm" variant="danger" onClick={() => setReasonTarget({ order: detailOrder, status: 'CANCELLED' })}>
                    Cancel Order
                  </ClayButton>
                )}
              </div>
            )}
          </div>
        )}
      </ClayModal>

      {/* Reject / Cancel Reason Modal */}
      <ClayModal
        isOpen={Boolean(reasonTarget)}
        onClose={() => setReasonTarget(null)}
        title={`${reasonTarget?.status === 'REJECTED' ? 'Reject' : 'Cancel'} Order ${reasonTarget?.order.orderNumber || ''}`}
      >
        <div className="space-y-3">
          <ClayInput
            label="Reason (Required)"
            value={reasonText}
            onChange={(e) => setReasonText(e.target.value)}
            placeholder="e.g., Insufficient fresh stock for this morning slot"
          />
          <div className="flex justify-end gap-2">
            <ClayButton variant="secondary" onClick={() => setReasonTarget(null)}>Back</ClayButton>
            <ClayButton
              variant="danger"
              disabled={reasonText.trim().length < 3}
              onClick={() =>
                reasonTarget &&
                transitionMutation.mutate({
                  orderId: reasonTarget.order.id,
                  status: reasonTarget.status,
                  reason: reasonText.trim(),
                  deliveryAssigneeName: assigneeName || undefined,
                })
              }
            >
              Confirm {reasonTarget?.status}
            </ClayButton>
          </div>
        </div>
      </ClayModal>

      {/* Delivery Coverage Policy Modal */}
      <ClayModal
        isOpen={policyOpen}
        onClose={() => setPolicyOpen(false)}
        title="Dairy Delivery Coverage & Policy"
        subtitle="PIN-based coverage strictly separate from Dairy discovery radius."
      >
        <div className="space-y-3 text-xs">
          <label className="flex items-center gap-2 font-bold text-[#173F33]">
            <input type="checkbox" checked={deliveryEnabled} onChange={(e) => setDeliveryEnabled(e.target.checked)} />
            Enable Buyer Delivery
          </label>
          <ClayInput
            label="Serviceable 6-Digit PIN Codes (comma-separated)"
            value={pinsText}
            onChange={(e) => setPinsText(e.target.value)}
            placeholder="411001, 411004, 411045"
          />
          <label className="flex items-center gap-2 font-bold text-[#173F33]">
            <input type="checkbox" checked={codEnabled} onChange={(e) => setCodEnabled(e.target.checked)} />
            Allow Cash on Delivery (COD)
          </label>
          <label className="flex items-center gap-2 font-bold text-[#173F33]">
            <input type="checkbox" checked={onlineEnabled} onChange={(e) => setOnlineEnabled(e.target.checked)} />
            Allow Online Payment (requires server gateway config)
          </label>
          <label className="flex items-center gap-2 font-bold text-[#173F33]">
            <input type="checkbox" checked={subsEnabled} onChange={(e) => setSubsEnabled(e.target.checked)} />
            Allow Recurring Milk/Product Subscriptions (COD per delivery)
          </label>
          <div className="grid grid-cols-2 gap-3">
            <ClayInput label="Delivery Charge (₹)" type="number" min="0" value={deliveryCharge} onChange={(e) => setDeliveryCharge(e.target.value)} />
            <ClayInput label="Tax Rate (%)" type="number" min="0" max="100" value={taxRatePercent} onChange={(e) => setTaxRatePercent(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <ClayButton variant="secondary" onClick={() => setPolicyOpen(false)}>Cancel</ClayButton>
            <ClayButton variant="primary" onClick={() => policyMutation.mutate()}>Save Policy</ClayButton>
          </div>
        </div>
      </ClayModal>
    </div>
  )
}
