import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@/api'
import { useAuth, formatDateInTz } from '@/context/AuthContext'
import type { MilkRateChart } from '@/types'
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
import { CowVisual, BuffaloVisual } from '@/assets/illustrations'
import { TrendingUp, PlusCircle, CheckCircle2, Shield, Eye, Calendar, Edit3, Send, ShieldCheck } from 'lucide-react'

export const RateChartManagement: React.FC = () => {
  const queryClient = useQueryClient()
  const { user, timezone, hasPermission } = useAuth()

  const canCreateRate = hasPermission('CREATE_RATE_CHART')
  const canEditRate = hasPermission('EDIT_RATE_CHART')
  const canSubmitRate = hasPermission('SUBMIT_RATE_CHART')
  const canApproveRate = hasPermission('APPROVE_RATE_CHART')
  const canPublishRate = hasPermission('PUBLISH_RATE_CHART')

  const [showCreateModal, setShowCreateModal] = useState(false)
  const [showEditModal, setShowEditModal] = useState(false)
  const [showActivateModal, setShowActivateModal] = useState(false)
  const [selectedChart, setSelectedChart] = useState<MilkRateChart | null>(null)
  const [showMatrixModal, setShowMatrixModal] = useState(false)
  const [notice, setNotice] = useState<{ type: 'success' | 'danger'; message: string } | null>(null)

  // Form State (IST date default)
  const [title, setTitle] = useState('')
  const [milkCategory, setMilkCategory] = useState<'COW' | 'BUFFALO'>('COW')
  const [baseRate, setBaseRate] = useState('')
  const [minFat, setMinFat] = useState('3.5')
  const [maxFat, setMaxFat] = useState('5.0')
  const [fatStep, setFatStep] = useState('0.1')
  const [minSnf, setMinSnf] = useState('8.5')
  const [maxSnf, setMaxSnf] = useState('9.2')
  const [snfStep, setSnfStep] = useState('0.1')
  const [fatFactor, setFatFactor] = useState('4.2')
  const [snfFactor, setSnfFactor] = useState('3.5')
  const [effectiveDate, setEffectiveDate] = useState(() => formatDateInTz(new Date(), timezone))
  const [changeNotes, setChangeNotes] = useState('')
  const [formError, setFormError] = useState('')

  // Edit Draft State
  const [editTitle, setEditTitle] = useState('')
  const [editBaseRate, setEditBaseRate] = useState('')
  const [editFatFactor, setEditFatFactor] = useState('')
  const [editSnfFactor, setEditSnfFactor] = useState('')
  const [editNotes, setEditNotes] = useState('')

  const { data: rateChartsResponse, isLoading, isError, error: loadError, refetch } = useQuery({
    queryKey: ['rateCharts'],
    queryFn: () => api.rateCharts.getAllWithMeta(),
  })

  const rateCharts = rateChartsResponse?.charts || []
  const canSelfApprove = Boolean(
    rateChartsResponse?.meta?.canSelfApprove ||
      user?.isPrimaryAdmin ||
      user?.role === 'PRIMARY_DAIRY_ADMIN' ||
      String(user?.role || '').toUpperCase() === 'DAIRY_OWNER'
  )

  const publishNowMutation = useMutation({
    mutationFn: async (chart: MilkRateChart) => {
      const versionId = chart.versionId || chart.id
      const lifecycle = (chart.lifecycleStatus || chart.status || '').toUpperCase()
      if (lifecycle === 'DRAFT') {
        await api.rateCharts.submitVersion(versionId)
        await api.rateCharts.approveVersion(versionId)
      } else if (lifecycle === 'SUBMITTED') {
        await api.rateCharts.approveVersion(versionId)
      }
      return api.rateCharts.activateVersion(versionId, user?.fullName || 'Dairy Admin')
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rateCharts'] })
      setShowCreateModal(false)
      setNotice({
        type: 'success',
        message: 'Rate chart approved & published! Collection kiosks will now sync and apply this version.',
      })
    },
    onError: (err: any) => {
      setNotice({ type: 'danger', message: err.message || 'Quick publish failed' })
    },
  })

  // Create mutation
  const createMutation = useMutation({
    mutationFn: async (params: any) => {
      const { publishImmediately, ...draftParams } = params
      const res: any = await api.rateCharts.createDraftVersion(draftParams, user?.fullName || 'Dairy Admin')
      const created = res?.data || res
      if (publishImmediately && (created?.versionId || created?.id)) {
        const vId = created.versionId || created.id
        await api.rateCharts.submitVersion(vId)
        await api.rateCharts.approveVersion(vId)
        await api.rateCharts.activateVersion(vId, user?.fullName || 'Dairy Admin')
        return { ...created, publishedImmediately: true }
      }
      return created
    },
    onSuccess: (created: any) => {
      queryClient.invalidateQueries({ queryKey: ['rateCharts'] })
      setShowCreateModal(false)
      setTitle('')
      setChangeNotes('')
      setNotice({
        type: 'success',
        message: created?.publishedImmediately
          ? `Rate chart version v${created?.version || created?.versionNumber || ''} created & published for Collection Kiosks!`
          : `Draft rate chart version v${created?.version || created?.versionNumber || ''} created. Submit -> Approve -> Publish to sync with Collection Kiosks.`,
      })
    },
    onError: (err: any) => {
      setFormError(err.message || 'Failed to create rate chart version')
    },
  })

  const editMutation = useMutation({
    mutationFn: (payload: { versionId: string; params: any }) =>
      api.rateCharts.editDraftVersion(payload.versionId, payload.params),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rateCharts'] })
      setShowEditModal(false)
      setNotice({ type: 'success', message: 'Draft rate chart updated.' })
    },
    onError: (err: any) => {
      setNotice({ type: 'danger', message: err.message || 'Failed to update draft rate chart' })
    },
  })

  const submitMutation = useMutation({
    mutationFn: (versionId: string) => api.rateCharts.submitVersion(versionId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rateCharts'] })
      setNotice({ type: 'success', message: 'Draft submitted for independent Checker approval.' })
    },
    onError: (err: any) => {
      setNotice({ type: 'danger', message: err.message || 'Failed submitting rate chart' })
    },
  })

  const approveMutation = useMutation({
    mutationFn: (versionId: string) => api.rateCharts.approveVersion(versionId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rateCharts'] })
      setNotice({ type: 'success', message: 'Rate chart approved by Checker. Ready to Publish/Activate.' })
    },
    onError: (err: any) => {
      setNotice({ type: 'danger', message: err.message || 'Checker approval failed' })
    },
  })

  // Activate mutation
  const activateMutation = useMutation({
    mutationFn: (chartOrVersionId: string) =>
      api.rateCharts.activateVersion(chartOrVersionId, user?.fullName || 'Dairy Admin'),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rateCharts'] })
      setShowActivateModal(false)
      setNotice({
        type: 'success',
        message: 'Rate chart activated & published. Collection kiosks will sync this version immediately.',
      })
    },
    onError: (err: any) => {
      setNotice({ type: 'danger', message: err.message || 'Failed to activate rate chart' })
    },
  })

  const columns: Column<MilkRateChart>[] = [
    {
      key: 'version',
      header: 'Version / Title',
      render: (r) => (
        <div>
          <div className="flex items-center gap-2">
            <span className="font-extrabold text-xs bg-[#FFF5EE] border border-[#FFE9DC] text-[#FF6A00] px-2 py-0.5 rounded">
              v{r.version}
            </span>
            <span className="font-bold text-[#211B18] text-sm">{r.title}</span>
          </div>
          <p className="text-xs text-[#817A75] mt-1">{r.changeNotes}</p>
        </div>
      ),
    },
    {
      key: 'milkCategory',
      header: 'Milk Category',
      render: (r) => (
        <ClayBadge
          variant={r.milkCategory === 'COW' ? 'cow' : 'buffalo'}
          icon={r.milkCategory === 'COW' ? <CowVisual size={14} /> : <BuffaloVisual size={14} />}
        >
          {r.milkCategory}
        </ClayBadge>
      ),
    },
    {
      key: 'baseRatePerLiter',
      header: 'Base Rate (₹/L)',
      render: (r) => (
        <span className="font-black text-xs text-[#FF6A00]">
          {r.baseRatePerLiter != null ? `₹${Number(r.baseRatePerLiter).toFixed(2)}` : '—'}
        </span>
      ),
    },
    {
      key: 'range',
      header: 'Fat / SNF Range',
      render: (r) => (
        <div className="text-xs">
          <p className="font-semibold text-[#211B18]">
            Fat: {r.minFat}% to {r.maxFat}% (step {r.fatStep})
          </p>
          <p className="text-[#817A75]">
            SNF: {r.minSnf}% to {r.maxSnf}% (step {r.snfStep})
          </p>
        </div>
      ),
    },
    {
      key: 'effectiveDate',
      header: 'Effective Date',
      render: (r) => (
        <div className="text-xs flex items-center gap-1 font-semibold text-[#211B18]">
          <Calendar size={13} className="text-[#817A75]" />
          {r.effectiveDate}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Workflow Status',
      render: (r) => (
        <div className="space-y-1">
          <ClayBadge
            variant={
              r.status === 'ACTIVE' || r.status === 'PUBLISHED' || r.status === 'APPROVED'
                ? 'approved'
                : r.status === 'DRAFT' || r.status === 'SUBMITTED'
                ? 'pending'
                : 'neutral'
            }
          >
            {r.status}
          </ClayBadge>
          {r.submittedAt && (
            <p className="text-[10px] text-[#817A75]">Submitted {new Date(r.submittedAt).toLocaleDateString()}</p>
          )}
          {r.approvedAt && (
            <p className="text-[10px] text-emerald-700 font-semibold">Checker Approved</p>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Maker-Checker Actions',
      align: 'right',
      render: (r) => {
        const versionKey = r.versionId || r.id
        const isSelfMaker = Boolean(
          user?.id && (r.submittedBy === user.id || r.createdBy === user.id)
        )
        const lifecycle = (r.lifecycleStatus || r.status || '').toUpperCase()
        return (
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            <ClayButton
              variant="ghost"
              size="sm"
              onClick={() => {
                setSelectedChart(r)
                setShowMatrixModal(true)
              }}
              leftIcon={<Eye size={12} />}
            >
              Matrix
            </ClayButton>

            {lifecycle === 'DRAFT' && canEditRate && r.versionId && (
              <ClayButton
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSelectedChart(r)
                  setEditTitle(r.title || '')
                  setEditBaseRate(r.baseRatePerLiter != null ? String(r.baseRatePerLiter) : '')
                  setEditFatFactor(r.fatFactor != null ? String(r.fatFactor) : '')
                  setEditSnfFactor(r.snfFactor != null ? String(r.snfFactor) : '')
                  setEditNotes(r.changeNotes || '')
                  setShowEditModal(true)
                }}
                leftIcon={<Edit3 size={12} />}
              >
                Edit
              </ClayButton>
            )}

            {lifecycle === 'DRAFT' && canSubmitRate && r.versionId && (
              <ClayButton
                variant="secondary"
                size="sm"
                onClick={() => submitMutation.mutate(r.versionId!)}
                isLoading={submitMutation.isPending}
                leftIcon={<Send size={12} />}
              >
                Submit
              </ClayButton>
            )}

            {lifecycle === 'SUBMITTED' && canApproveRate && r.versionId && (
              <ClayButton
                variant="primary"
                size="sm"
                disabled={(isSelfMaker && !canSelfApprove) || approveMutation.isPending}
                title={
                  isSelfMaker && !canSelfApprove
                    ? 'Maker-Checker Rule: Another checker in your dairy must approve a rate chart you created or submitted'
                    : isSelfMaker
                    ? 'Approve with Sole / Primary Admin Authority'
                    : 'Approve as Independent Checker'
                }
                onClick={() => approveMutation.mutate(r.versionId!)}
                leftIcon={<ShieldCheck size={12} />}
              >
                {isSelfMaker && !canSelfApprove ? 'Own Submission' : 'Approve'}
              </ClayButton>
            )}

            {(lifecycle === 'DRAFT' || lifecycle === 'SUBMITTED') &&
              canSubmitRate &&
              canApproveRate &&
              canPublishRate &&
              (!isSelfMaker || canSelfApprove) && (
                <ClayButton
                  variant="primary"
                  size="sm"
                  onClick={() => publishNowMutation.mutate(r)}
                  isLoading={publishNowMutation.isPending}
                  leftIcon={<CheckCircle2 size={12} />}
                >
                  Approve &amp; Publish
                </ClayButton>
              )}

            {(lifecycle === 'APPROVED' || r.status === 'APPROVED') && canPublishRate && (
              <ClayButton
                variant="primary"
                size="sm"
                onClick={() => {
                  setSelectedChart(r)
                  setShowActivateModal(true)
                }}
                leftIcon={<CheckCircle2 size={12} />}
              >
                Publish ({versionKey.slice(0, 4)})
              </ClayButton>
            )}
          </div>
        )
      },
    },
  ]

  return (
    <div className="space-y-6 text-left">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <TrendingUp size={28} className="text-[#FF6A00]" />
            <h1 className="text-2xl font-black text-[#211B18] tracking-tight">Milk Rate Chart Management</h1>
          </div>
          <p className="text-xs text-[#817A75] mt-1 font-medium">
            Strictly versioned Fat/SNF quality pricing grids. Past transactions retain immutable historical rate versions.
          </p>
        </div>

        {canCreateRate && (
          <ClayButton
            variant="primary"
            size="sm"
            onClick={() => setShowCreateModal(true)}
            leftIcon={<PlusCircle size={16} />}
          >
            Create New Version
          </ClayButton>
        )}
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

      {/* Versioning Policy Banner */}
      <div className="p-4 bg-white rounded-xl border border-[#F1E7E0] flex items-start gap-3 shadow-xs text-xs text-[#817A75] leading-relaxed">
        <Shield size={18} className="text-[#FF6A00] shrink-0 mt-0.5" />
        <div>
          <span className="font-bold text-[#211B18]">Strict Rate Versioning &amp; Kiosk Sync: </span>
          Only <strong>ACTIVE / PUBLISHED</strong> versions sync to Collection Kiosks. After creating a draft, make sure to{' '}
          {canSelfApprove ? 'click Approve & Publish (or Submit → Approve → Publish)' : 'Submit → Checker Approve → Publish'}{' '}
          so Collection terminals see the live pricing chart.
        </div>
      </div>

      {isError && (
        <ClayAlert
          type="danger"
          message={`Failed to load rate charts: ${(loadError as any)?.message || 'Server error'}`}
          action={
            <button onClick={() => refetch()} className="text-xs underline font-bold cursor-pointer">
              Retry
            </button>
          }
        />
      )}

      {/* Table */}
      <ClayCard className="!p-0 overflow-hidden">
        <ClayTable
          columns={columns}
          data={rateCharts}
          keyExtractor={(r) => r.versionId || r.id}
          isLoading={isLoading}
          emptyMessage="No rate charts configured"
          emptySubtext="Create a new rate version to begin."
        />
      </ClayCard>

      {/* Rate Matrix Preview Modal */}
      {selectedChart && (
        <ClayModal
          isOpen={showMatrixModal}
          onClose={() => setShowMatrixModal(false)}
          title={`Rate Matrix: ${selectedChart.title} (v${selectedChart.version})`}
          subtitle={`Base Rate: ₹${selectedChart.baseRatePerLiter}/L • Effective: ${selectedChart.effectiveDate}`}
          maxWidth="lg"
        >
          <div className="space-y-4 text-left">
            <div className="p-3 bg-[#FFF5EE] rounded-xl border border-[#FFE9DC] text-xs">
              <span className="font-bold text-[#211B18]">Two-Axis Fat & SNF Pricing Model: </span>
              Rates are calculated from the base price of ₹{selectedChart.baseRatePerLiter}/L with calibrated step
              increments per 0.1% Fat and 0.1% SNF deviation.
            </div>

            <div className="overflow-x-auto border border-[#F1E7E0] rounded-xl">
              <table className="w-full text-xs text-center border-collapse">
                <thead className="bg-[#FFF5EE] text-[#817A75] font-bold">
                  <tr>
                    <th className="p-2 border border-[#F1E7E0]">Fat \ SNF</th>
                    <th className="p-2 border border-[#F1E7E0]">8.0%</th>
                    <th className="p-2 border border-[#F1E7E0]">8.3%</th>
                    <th className="p-2 border border-[#F1E7E0]">8.5%</th>
                    <th className="p-2 border border-[#F1E7E0]">8.8%</th>
                    <th className="p-2 border border-[#F1E7E0]">9.0%</th>
                  </tr>
                </thead>
                <tbody>
                  {[3.2, 3.6, 4.0, 4.4, 4.8].map((fat) => (
                    <tr key={fat} className="hover:bg-[#FFF5EE]/40">
                      <td className="p-2 font-bold bg-[#FCF8F5] border border-[#F1E7E0]">{fat.toFixed(1)}%</td>
                      {[8.0, 8.3, 8.5, 8.8, 9.0].map((snf) => {
                        const cellMatch = Array.isArray(selectedChart.rateMatrix)
                          ? selectedChart.rateMatrix.find(
                              (c) => Math.abs(c.fat - fat) < 0.05 && Math.abs(c.snf - snf) < 0.05
                            )
                          : undefined
                        const hasFormula =
                          selectedChart.baseRatePerLiter != null &&
                          selectedChart.baseFat != null &&
                          selectedChart.baseSnf != null &&
                          selectedChart.fatFactor != null &&
                          selectedChart.snfFactor != null
                        const calculatedRate = cellMatch
                          ? Number(cellMatch.rate).toFixed(2)
                          : hasFormula
                          ? (
                              Number(selectedChart.baseRatePerLiter) +
                              (fat - Number(selectedChart.baseFat)) * Number(selectedChart.fatFactor) +
                              (snf - Number(selectedChart.baseSnf)) * Number(selectedChart.snfFactor)
                            ).toFixed(2)
                          : null
                        return (
                          <td key={snf} className="p-2 font-mono font-bold text-[#FF6A00] border border-[#F1E7E0]">
                            {calculatedRate !== null ? `₹${calculatedRate}` : '—'}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end pt-3 border-t border-[#F1E7E0]">
              <ClayButton variant="ghost" size="md" onClick={() => setShowMatrixModal(false)}>
                Close
              </ClayButton>
            </div>
          </div>
        </ClayModal>
      )}

      {/* Create Version Modal */}
      <ClayModal
        isOpen={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        title="Draft New Milk Rate Chart Version"
        subtitle="Specify parameters and step formulas for the next pricing revision"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            setFormError('')
            createMutation.mutate({
              title,
              milkCategory,
              baseRatePerLiter: parseFloat(baseRate),
              minFat: parseFloat(minFat),
              maxFat: parseFloat(maxFat),
              fatStep: parseFloat(fatStep),
              minSnf: parseFloat(minSnf),
              maxSnf: parseFloat(maxSnf),
              snfStep: parseFloat(snfStep),
              fatFactor: parseFloat(fatFactor),
              snfFactor: parseFloat(snfFactor),
              effectiveDate,
              changeNotes,
            })
          }}
          className="space-y-4 text-left"
        >
          {formError && <ClayAlert type="danger" message={formError} />}

          <ClayInput
            label="Chart Title"
            placeholder="e.g. Winter 2026 Revision"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />

          <div className="grid grid-cols-2 gap-3">
            <ClaySelect
              label="Milk Category"
              options={[
                { label: 'Cow Milk', value: 'COW' },
                { label: 'Buffalo Milk', value: 'BUFFALO' },
              ]}
              value={milkCategory}
              onChange={(e) => setMilkCategory(e.target.value as any)}
            />

            <ClayInput
              label="Base Rate (₹/L)"
              type="number"
              step="0.1"
              value={baseRate}
              onChange={(e) => setBaseRate(e.target.value)}
              required
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <ClayInput label="Min Fat %" type="number" step="0.1" value={minFat} onChange={(e) => setMinFat(e.target.value)} />
            <ClayInput label="Max Fat %" type="number" step="0.1" value={maxFat} onChange={(e) => setMaxFat(e.target.value)} />
            <ClayInput label="Fat Step" type="number" step="0.05" value={fatStep} onChange={(e) => setFatStep(e.target.value)} />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <ClayInput label="Min SNF %" type="number" step="0.1" value={minSnf} onChange={(e) => setMinSnf(e.target.value)} />
            <ClayInput label="Max SNF %" type="number" step="0.1" value={maxSnf} onChange={(e) => setMaxSnf(e.target.value)} />
            <ClayInput label="SNF Step" type="number" step="0.05" value={snfStep} onChange={(e) => setSnfStep(e.target.value)} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <ClayInput label="Fat Factor (₹ / 1% Fat)" type="number" step="0.1" value={fatFactor} onChange={(e) => setFatFactor(e.target.value)} required />
            <ClayInput label="SNF Factor (₹ / 1% SNF)" type="number" step="0.1" value={snfFactor} onChange={(e) => setSnfFactor(e.target.value)} required />
          </div>

          <ClayInput
            label="Effective Date"
            type="date"
            value={effectiveDate}
            onChange={(e) => setEffectiveDate(e.target.value)}
            required
          />

          <ClayInput
            label="Revision Notes / Rationale"
            placeholder="e.g. Approved price hike by board of directors"
            value={changeNotes}
            onChange={(e) => setChangeNotes(e.target.value)}
            required
          />

          <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-[#F1E7E0]">
            <ClayButton variant="ghost" size="md" type="button" onClick={() => setShowCreateModal(false)}>
              Cancel
            </ClayButton>
            <ClayButton variant="secondary" size="md" type="submit" isLoading={createMutation.isPending}>
              Save Draft Only
            </ClayButton>
            {canSubmitRate && canApproveRate && canPublishRate && canSelfApprove && (
              <ClayButton
                variant="primary"
                size="md"
                type="button"
                isLoading={createMutation.isPending}
                onClick={() => {
                  setFormError('')
                  if (!title.trim() || !baseRate || !changeNotes.trim()) {
                    setFormError('Title, Base Rate, and Revision Notes are required.')
                    return
                  }
                  createMutation.mutate({
                    title,
                    milkCategory,
                    baseRatePerLiter: parseFloat(baseRate),
                    minFat: parseFloat(minFat),
                    maxFat: parseFloat(maxFat),
                    fatStep: parseFloat(fatStep),
                    minSnf: parseFloat(minSnf),
                    maxSnf: parseFloat(maxSnf),
                    snfStep: parseFloat(snfStep),
                    fatFactor: parseFloat(fatFactor),
                    snfFactor: parseFloat(snfFactor),
                    effectiveDate,
                    changeNotes,
                    publishImmediately: true,
                  })
                }}
              >
                Create &amp; Publish Immediately
              </ClayButton>
            )}
          </div>
        </form>
      </ClayModal>

      {/* Activate Confirmation */}
      <ConfirmationModal
        isOpen={showActivateModal}
        onClose={() => setShowActivateModal(false)}
        onConfirm={async () => {
          if (selectedChart) {
            await activateMutation.mutateAsync(selectedChart.versionId || selectedChart.id)
          }
        }}
        title="Publish & Activate Rate Chart Version"
        message={`Publish ${selectedChart?.title} (v${selectedChart?.version}) for ${selectedChart?.milkCategory} milk? All new milk intake transactions will immediately use this approved version.`}
        confirmText="Confirm Publish & Activate"
        variant="success"
        isLoading={activateMutation.isPending}
      />

      {/* Edit Draft Version Modal */}
      {selectedChart && (
        <ClayModal
          isOpen={showEditModal}
          onClose={() => setShowEditModal(false)}
          title={`Edit Draft: ${selectedChart.title} (v${selectedChart.version})`}
          subtitle="Modify draft pricing parameters prior to Checker submission"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!selectedChart.versionId) return
              editMutation.mutate({
                versionId: selectedChart.versionId,
                params: {
                  title: editTitle,
                  baseRatePerLiter: editBaseRate ? parseFloat(editBaseRate) : undefined,
                  fatFactor: editFatFactor ? parseFloat(editFatFactor) : undefined,
                  snfFactor: editSnfFactor ? parseFloat(editSnfFactor) : undefined,
                  changeNotes: editNotes,
                },
              })
            }}
            className="space-y-4 text-left"
          >
            <ClayInput label="Chart Title" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} required />
            <ClayInput label="Base Rate (₹/L)" type="number" step="0.1" value={editBaseRate} onChange={(e) => setEditBaseRate(e.target.value)} required />
            <div className="grid grid-cols-2 gap-3">
              <ClayInput label="Fat Factor" type="number" step="0.1" value={editFatFactor} onChange={(e) => setEditFatFactor(e.target.value)} />
              <ClayInput label="SNF Factor" type="number" step="0.1" value={editSnfFactor} onChange={(e) => setEditSnfFactor(e.target.value)} />
            </div>
            <ClayInput label="Revision Notes" value={editNotes} onChange={(e) => setEditNotes(e.target.value)} />
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#F1E7E0]">
              <ClayButton variant="ghost" size="md" type="button" onClick={() => setShowEditModal(false)}>
                Cancel
              </ClayButton>
              <ClayButton variant="primary" size="md" type="submit" isLoading={editMutation.isPending}>
                Save Draft Changes
              </ClayButton>
            </div>
          </form>
        </ClayModal>
      )}
    </div>
  )
}
