import React, { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { centralOrdersApi } from '@/api/client'
import { useAuth } from '@/context/AuthContext'
import { ClayBadge } from '@/components/ui/ClayBadge'
import { ClayButton } from '@/components/ui/ClayButton'
import { ClayInput } from '@/components/ui/ClayInput'
import { ClayModal } from '@/components/ui/ClayModal'
import { ClaySelect } from '@/components/ui/ClaySelect'
import { RefreshCw, Settings, Truck } from 'lucide-react'

const STATUS_OPTIONS = [
  { value: 'ALL', label: 'All Orders' },
  { value: 'PLACED', label: 'Placed' },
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
    case 'PLACED': return { status: 'ACCEPTED', label: 'Accept' }
    case 'ACCEPTED': return { status: 'PREPARING', label: 'Prepare' }
    case 'PREPARING': return { status: 'READY_FOR_DISPATCH', label: 'Ready' }
    case 'READY_FOR_DISPATCH': return { status: 'OUT_FOR_DELIVERY', label: 'Out for Delivery' }
    case 'OUT_FOR_DELIVERY': return { status: 'DELIVERED', label: 'Mark Delivered' }
    default: return null
  }
}

export const CentralOrdersPage: React.FC = () => {
  const { user } = useAuth()
  const qc = useQueryClient()
  const canManage = Boolean(
    user?.permissions?.includes('central_orders:manage' as any) ||
      user?.permissions?.includes('dairies:manage') ||
      user?.permissions?.includes('admins:manage')
  )

  const [statusFilter, setStatusFilter] = useState('ALL')
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [policyOpen, setPolicyOpen] = useState(false)
  const [detail, setDetail] = useState<any | null>(null)
  const [reasonTarget, setReasonTarget] = useState<{ order: any; status: 'REJECTED' | 'CANCELLED' } | null>(null)
  const [reasonText, setReasonText] = useState('')

  const [deliveryEnabled, setDeliveryEnabled] = useState(false)
  const [pinsText, setPinsText] = useState('')
  const [codEnabled, setCodEnabled] = useState(true)
  const [onlineEnabled, setOnlineEnabled] = useState(false)
  const [deliveryCharge, setDeliveryCharge] = useState('0')
  const [taxRatePercent, setTaxRatePercent] = useState('0')
  const [cartExpiryMinutes, setCartExpiryMinutes] = useState('')

  const ordersQuery = useQuery({
    queryKey: ['centralOrders', statusFilter],
    queryFn: () => centralOrdersApi.listOrders(statusFilter),
  })
  const policyQuery = useQuery({
    queryKey: ['centralDeliveryPolicy'],
    queryFn: () => centralOrdersApi.getPolicy(),
  })

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['centralOrders'] })
    qc.invalidateQueries({ queryKey: ['centralDeliveryPolicy'] })
  }

  const transitionMutation = useMutation({
    mutationFn: (v: { orderId: string; status: string; reason?: string }) =>
      centralOrdersApi.transitionStatus(v.orderId, { status: v.status, reason: v.reason }),
    onSuccess: (updated) => {
      invalidate()
      setDetail(updated)
      setReasonTarget(null)
      setReasonText('')
      setFeedback({ type: 'ok', text: `Central order ${updated.orderNumber} updated to ${updated.orderStatus}.` })
    },
    onError: (err: any) => setFeedback({ type: 'err', text: err?.message || 'Failed to update status.' }),
  })

  const policyMutation = useMutation({
    mutationFn: () => {
      const parsedCartExpiry =
        cartExpiryMinutes.trim() === '' ? null : Number(cartExpiryMinutes)
      if (
        parsedCartExpiry !== null &&
        (!Number.isInteger(parsedCartExpiry) || parsedCartExpiry < 1 || parsedCartExpiry > 43200)
      ) {
        return Promise.reject(
          new Error('Cart auto-clear time must be a whole number between 1 and 43200 minutes, or blank to disable.')
        )
      }
      return centralOrdersApi.savePolicy({
        deliveryEnabled,
        serviceablePinCodes: pinsText.split(',').map((s) => s.trim()).filter(Boolean),
        codEnabled,
        onlinePaymentEnabled: onlineEnabled,
        deliveryCharge: Number(deliveryCharge || 0),
        taxRatePercent: Number(taxRatePercent || 0),
        cartExpiryMinutes: parsedCartExpiry,
      })
    },
    onSuccess: () => {
      invalidate()
      setPolicyOpen(false)
      setFeedback({ type: 'ok', text: 'Central Store delivery coverage saved.' })
    },
    onError: (err: any) => setFeedback({ type: 'err', text: err?.message || 'Failed to save policy.' }),
  })

  const orders = ordersQuery.data || []

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-[#211B18] flex items-center gap-2">
            <Truck className="w-6 h-6 text-[#FF6A00]" />
            DFarm Central Store Orders
          </h1>
          <p className="text-sm text-[#817A75] mt-1">
            Platform-owned fulfilment strictly isolated from tenant Dairy orders.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <ClayButton variant="outline" leftIcon={<RefreshCw className="w-4 h-4" />} onClick={() => ordersQuery.refetch()}>
            Refresh
          </ClayButton>
          {canManage && (
            <>
              <ClayButton
                variant="outline"
                onClick={async () => {
                  try {
                    const res = await centralOrdersApi.releaseExpired()
                    setFeedback({ type: 'ok', text: `Released ${res.expiredOrders} expired reservation(s).` })
                    invalidate()
                  } catch (err: any) {
                    setFeedback({ type: 'err', text: err?.message || 'Failed to release expired reservations.' })
                  }
                }}
              >
                Release Expired
              </ClayButton>
              <ClayButton
                variant="outline"
                onClick={async () => {
                  try {
                    const res = await centralOrdersApi.runSubscriptions()
                    setFeedback({ type: 'ok', text: `Scheduler: ${res.ordersCreated} created, ${res.skipped} skipped, ${res.failed} failed.` })
                    invalidate()
                  } catch (err: any) {
                    setFeedback({ type: 'err', text: err?.message || 'Failed to run subscription scheduler.' })
                  }
                }}
              >
                Run Subscriptions
              </ClayButton>
              <ClayButton
                variant="primary"
                leftIcon={<Settings className="w-4 h-4" />}
                onClick={() => {
                  const p = policyQuery.data
                  setDeliveryEnabled(Boolean(p?.deliveryEnabled))
                  setPinsText((p?.serviceablePinCodes || []).join(', '))
                  setCodEnabled(Boolean(p?.codEnabled))
                  setOnlineEnabled(Boolean(p?.onlinePaymentEnabled))
                  setDeliveryCharge(String(p?.deliveryCharge ?? 0))
                  setTaxRatePercent(String(p?.taxRatePercent ?? 0))
                  setCartExpiryMinutes(
                    p?.cartExpiryMinutes !== null && p?.cartExpiryMinutes !== undefined
                      ? String(p.cartExpiryMinutes)
                      : ''
                  )
                  setPolicyOpen(true)
                }}
              >
                Coverage Policy
              </ClayButton>
            </>
          )}
        </div>
      </div>

      {feedback && (
        <div className={`p-3 rounded-xl border text-xs font-semibold flex justify-between ${feedback.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'}`}>
          <span>{feedback.text}</span>
          <button type="button" className="underline" onClick={() => setFeedback(null)}>Dismiss</button>
        </div>
      )}

      <div className="p-4 rounded-2xl bg-white border border-[#F1E7E0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="text-xs text-[#817A75]">
          <strong>Central Coverage:</strong>{' '}
          {policyQuery.data?.deliveryEnabled
            ? `Active · PINs: ${(policyQuery.data.serviceablePinCodes || []).join(', ') || 'None'} · COD: ${policyQuery.data.codEnabled ? 'ON' : 'OFF'} · Cart Clear: ${policyQuery.data.cartExpiryMinutes ? `${policyQuery.data.cartExpiryMinutes} min` : 'OFF'}`
            : `Disabled (configure serviceable PIN codes to accept Central Store orders) · Cart Clear: ${policyQuery.data?.cartExpiryMinutes ? `${policyQuery.data.cartExpiryMinutes} min` : 'OFF'}`}
        </div>
        <div className="w-56">
          <ClaySelect label="Status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} options={STATUS_OPTIONS} />
        </div>
      </div>

      <div className="rounded-2xl bg-white border border-[#F1E7E0] overflow-hidden">
        {ordersQuery.isLoading ? (
          <div className="p-8 text-center text-sm text-[#817A75]">Loading central orders...</div>
        ) : ordersQuery.isError ? (
          <div className="p-8 text-center space-y-3">
            <div className="text-sm font-semibold text-rose-700">
              {(ordersQuery.error as any)?.message || 'Failed to load Central Store orders.'}
            </div>
            <ClayButton size="sm" variant="outline" onClick={() => ordersQuery.refetch()}>
              Retry
            </ClayButton>
          </div>
        ) : orders.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#817A75]">No Central Store orders yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-[#FAF6F3] border-b border-[#F1E7E0] text-[11px] font-extrabold uppercase text-[#817A75]">
                  <th className="py-3 px-4">Order #</th>
                  <th className="py-3 px-4">Buyer</th>
                  <th className="py-3 px-4">Items</th>
                  <th className="py-3 px-4">Total</th>
                  <th className="py-3 px-4">Payment</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1E7E0]">
                {orders.map((ord: any) => {
                  const next = nextActionFor(ord.orderStatus)
                  return (
                    <tr key={ord.id}>
                      <td className="py-3 px-4 font-mono font-bold">{ord.orderNumber}</td>
                      <td className="py-3 px-4">{ord.buyerName || 'Buyer'} ({ord.deliveryAddress?.pinCode || '—'})</td>
                      <td className="py-3 px-4 text-xs">{(ord.items || []).length} item(s)</td>
                      <td className="py-3 px-4 font-bold">₹{Number(ord.totalAmount).toFixed(2)}</td>
                      <td className="py-3 px-4">
                        <ClayBadge
                          variant={
                            ord.paymentStatus === 'PAID' || ord.paymentStatus === 'COD_COLLECTED'
                              ? 'active'
                              : ord.paymentStatus === 'FAILED'
                                ? 'suspended'
                                : 'warning'
                          }
                          label={ord.paymentStatus}
                          showIcon={false}
                        />
                      </td>
                      <td className="py-3 px-4">
                        <ClayBadge
                          variant={
                            ord.orderStatus === 'DELIVERED'
                              ? 'active'
                              : ord.orderStatus === 'CANCELLED' || ord.orderStatus === 'REJECTED'
                                ? 'suspended'
                                : 'info'
                          }
                          label={ord.orderStatus}
                          showIcon={false}
                        />
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex justify-end gap-1.5">
                          <ClayButton size="sm" variant="outline" onClick={() => setDetail(ord)}>View</ClayButton>
                          {canManage && next && (
                            <ClayButton size="sm" variant="primary" onClick={() => transitionMutation.mutate({ orderId: ord.id, status: next.status })}>
                              {next.label}
                            </ClayButton>
                          )}
                          {canManage && ord.orderStatus === 'PLACED' && (
                            <ClayButton size="sm" variant="danger" onClick={() => setReasonTarget({ order: ord, status: 'REJECTED' })}>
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
      </div>

      <ClayModal isOpen={Boolean(detail)} onClose={() => setDetail(null)} title={`Central Order ${detail?.orderNumber || ''}`} maxWidth="lg">
        {detail && (
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <ClayBadge
                variant={
                  detail.orderStatus === 'DELIVERED'
                    ? 'active'
                    : detail.orderStatus === 'CANCELLED' || detail.orderStatus === 'REJECTED'
                      ? 'suspended'
                      : 'info'
                }
                label={detail.orderStatus}
                showIcon={false}
              />
              <ClayBadge
                variant={
                  detail.paymentStatus === 'PAID' || detail.paymentStatus === 'COD_COLLECTED'
                    ? 'active'
                    : detail.paymentStatus === 'FAILED'
                      ? 'suspended'
                      : 'warning'
                }
                label={detail.paymentStatus}
                showIcon={false}
              />
            </div>
            <div className="p-3 rounded-xl bg-[#FAF6F3] border border-[#F1E7E0] space-y-1">
              <div><strong>Address:</strong> {detail.deliveryAddress?.formattedAddress || '—'}</div>
              {detail.buyerName || detail.buyerPhone ? (
                <div>
                  <strong>Buyer:</strong> {detail.buyerName || 'Milk Buyer'}
                  {detail.buyerPhone ? ` · ${detail.buyerPhone}` : ''}
                </div>
              ) : null}
              {detail.deliverySlotLabel ? (
                <div><strong>Slot:</strong> {detail.deliverySlotLabel}</div>
              ) : null}
            </div>
            {(detail.items || []).map((i: any) => (
              <div key={i.id} className="flex justify-between border-b border-[#F1E7E0] py-1">
                <span>{i.quantity} × {i.productName}</span>
                <strong>₹{Number(i.lineTotal).toFixed(2)}</strong>
              </div>
            ))}
            <div className="pt-1 space-y-0.5 text-[#817A75]">
              {detail.subtotalAmount !== undefined && (
                <div className="flex justify-between"><span>Subtotal</span><span>₹{Number(detail.subtotalAmount).toFixed(2)}</span></div>
              )}
              {Number(detail.deliveryCharge || 0) > 0 && (
                <div className="flex justify-between"><span>Delivery</span><span>₹{Number(detail.deliveryCharge).toFixed(2)}</span></div>
              )}
              {Number(detail.taxAmount || 0) > 0 && (
                <div className="flex justify-between"><span>Tax</span><span>₹{Number(detail.taxAmount).toFixed(2)}</span></div>
              )}
              <div className="flex justify-between font-bold text-[#211B18] pt-0.5">
                <span>Total</span>
                <span>₹{Number(detail.totalAmount).toFixed(2)}</span>
              </div>
            </div>
            <div className="pt-2">
              <strong>Timeline:</strong>
              {(detail.timeline || []).map((t: any) => (
                <div key={t.id} className="py-0.5">{t.newStatus} · {t.actorRole || t.actorType} {t.reason ? `— ${t.reason}` : ''}</div>
              ))}
            </div>
            {canManage && (
              <div className="flex gap-2 flex-wrap justify-end border-t border-[#F1E7E0] pt-3">
                {nextActionFor(detail.orderStatus) && (
                  <ClayButton
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      const nxt = nextActionFor(detail.orderStatus)
                      if (nxt) {
                        transitionMutation.mutate({ orderId: detail.id, status: nxt.status })
                      }
                    }}
                  >
                    {nextActionFor(detail.orderStatus)?.label}
                  </ClayButton>
                )}
                {detail.paymentMethod === 'COD' && detail.paymentStatus !== 'COD_COLLECTED' && (
                  <ClayButton
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      try {
                        const u = await centralOrdersApi.confirmCodCollected(detail.id)
                        setDetail(u)
                        setFeedback({ type: 'ok', text: `COD collection confirmed for ${detail.orderNumber}.` })
                        invalidate()
                      } catch (err: any) {
                        setFeedback({ type: 'err', text: err?.message || 'Failed to confirm COD collection.' })
                      }
                    }}
                  >
                    Confirm COD Collected
                  </ClayButton>
                )}
                {['PLACED', 'ACCEPTED', 'PREPARING'].includes(detail.orderStatus) && (
                  <ClayButton
                    size="sm"
                    variant="danger"
                    onClick={() => setReasonTarget({ order: detail, status: 'CANCELLED' })}
                  >
                    Cancel Order
                  </ClayButton>
                )}
              </div>
            )}
          </div>
        )}
      </ClayModal>

      <ClayModal
        isOpen={Boolean(reasonTarget)}
        onClose={() => setReasonTarget(null)}
        title={`${reasonTarget?.status === 'CANCELLED' ? 'Cancel' : 'Reject'} ${reasonTarget?.order.orderNumber || ''}`}
      >
        <div className="space-y-3">
          <ClayInput label="Reason" value={reasonText} onChange={(e) => setReasonText(e.target.value)} />
          <div className="flex justify-end gap-2">
            <ClayButton variant="outline" onClick={() => setReasonTarget(null)}>Cancel</ClayButton>
            <ClayButton
              variant="danger"
              disabled={reasonText.trim().length < 3}
              onClick={() => reasonTarget && transitionMutation.mutate({ orderId: reasonTarget.order.id, status: reasonTarget.status, reason: reasonText.trim() })}
            >
              Confirm
            </ClayButton>
          </div>
        </div>
      </ClayModal>

      <ClayModal isOpen={policyOpen} onClose={() => setPolicyOpen(false)} title="DFarm Central Store Delivery Coverage">
        <div className="space-y-3 text-xs">
          <label className="flex items-center gap-2 font-semibold">
            <input type="checkbox" checked={deliveryEnabled} onChange={(e) => setDeliveryEnabled(e.target.checked)} />
            Enable Central Store Delivery
          </label>
          <ClayInput label="Serviceable PIN Codes (comma-separated)" value={pinsText} onChange={(e) => setPinsText(e.target.value)} />
          <label className="flex items-center gap-2 font-semibold">
            <input type="checkbox" checked={codEnabled} onChange={(e) => setCodEnabled(e.target.checked)} />
            Allow COD
          </label>
          <label className="flex items-center gap-2 font-semibold">
            <input type="checkbox" checked={onlineEnabled} onChange={(e) => setOnlineEnabled(e.target.checked)} />
            Allow Online Payment (requires gateway credentials)
          </label>
          <div className="grid grid-cols-2 gap-3">
            <ClayInput label="Delivery Charge (₹)" type="number" min="0" value={deliveryCharge} onChange={(e) => setDeliveryCharge(e.target.value)} />
            <ClayInput label="Tax Rate (%)" type="number" min="0" max="100" value={taxRatePercent} onChange={(e) => setTaxRatePercent(e.target.value)} />
          </div>
          <div className="space-y-1">
            <ClayInput
              label="Cart Auto-Clear Time (minutes, optional)"
              type="number"
              min="1"
              max="43200"
              step="1"
              placeholder="Disabled (leave blank)"
              value={cartExpiryMinutes}
              onChange={(e) => setCartExpiryMinutes(e.target.value)}
            />
            <p className="text-[11px] text-[#817A75]">
              Unplaced DFarm Central Store items clear automatically from the buyer&apos;s cart after this time (1–43200 min). Leave blank to disable.
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <ClayButton variant="outline" onClick={() => setPolicyOpen(false)}>Cancel</ClayButton>
            <ClayButton variant="primary" onClick={() => policyMutation.mutate()}>Save Policy</ClayButton>
          </div>
        </div>
      </ClayModal>
    </div>
  )
}
