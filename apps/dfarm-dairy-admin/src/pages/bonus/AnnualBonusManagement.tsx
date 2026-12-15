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
  ClayStatCard,
} from '@/components/ui'
import { CheckCircle2, Gift, PlusCircle, RefreshCw, RotateCcw, Send } from 'lucide-react'

export const AnnualBonusManagement: React.FC = () => {
  const queryClient = useQueryClient()
  const { hasPermission } = useAuth()
  const [selectedSchemeId, setSelectedSchemeId] = useState<string | null>(null)
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [notice, setNotice] = useState<{ type: 'success' | 'danger'; message: string } | null>(null)

  // Form
  const [name, setName] = useState('')
  const [fy, setFy] = useState('2026-27')
  const [startDate, setStartDate] = useState('2026-04-01')
  const [endDate, setEndDate] = useState('2027-03-31')
  const [catFilter, setCatFilter] = useState<'ALL' | 'COW' | 'BUFFALO'>('ALL')
  const [model, setModel] = useState<'FIXED_AMOUNT' | 'PER_LITER' | 'QUALITY_BASED' | 'HYBRID'>('HYBRID')
  const [fixedAmt, setFixedAmt] = useState('0')
  const [ratePerL, setRatePerL] = useState('1.5')
  const [qualRate, setQualRate] = useState('0.5')
  const [minFat, setMinFat] = useState('4.0')
  const [minLiters, setMinLiters] = useState('100')
  const [minDays, setMinDays] = useState('10')

  const canManage = hasPermission('bonus:manage' as any) || hasPermission('billing:manage' as any)
  const canApprove = hasPermission('bonus:approve' as any) || hasPermission('payouts:approve' as any)

  const { data: schemes = [] } = useQuery({
    queryKey: ['bonusSchemes'],
    queryFn: () => api.bonus.listSchemes(),
  })

  const { data: detail } = useQuery({
    queryKey: ['bonusSchemeDetail', selectedSchemeId],
    queryFn: () => api.bonus.getDetail(selectedSchemeId!),
    enabled: Boolean(selectedSchemeId),
  })

  const refreshAll = () => {
    queryClient.invalidateQueries({ queryKey: ['bonusSchemes'] })
    queryClient.invalidateQueries({ queryKey: ['bonusSchemeDetail'] })
  }

  const createMutation = useMutation({
    mutationFn: () =>
      api.bonus.createScheme({
        name: name.trim(),
        financialYear: fy.trim(),
        startDate,
        endDate,
        milkCategoryFilter: catFilter,
        calculationModel: model,
        fixedAmountPerFarmer: Number(fixedAmt || 0),
        ratePerLiter: Number(ratePerL || 0),
        minAvgFat: minFat ? Number(minFat) : undefined,
        qualityBonusPerLiter: Number(qualRate || 0),
        minCollectionLiters: Number(minLiters || 0),
        minActiveDays: Number(minDays || 0),
      }),
    onSuccess: (res) => {
      refreshAll()
      setShowCreateModal(false)
      setSelectedSchemeId(res?.scheme?.id || null)
      setName('')
      setNotice({ type: 'success', message: 'Annual bonus scheme created with live eligibility preview.' })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Failed to create bonus scheme.' }),
  })

  const actionMutation = useMutation({
    mutationFn: async (act: 'recalc' | 'submit' | 'approve' | 'post' | 'reverse') => {
      if (!selectedSchemeId) return null
      if (act === 'recalc') return api.bonus.recalculate(selectedSchemeId)
      if (act === 'submit') return api.bonus.submit(selectedSchemeId)
      if (act === 'approve') return api.bonus.approve(selectedSchemeId)
      if (act === 'post') return api.bonus.post(selectedSchemeId)
      const reason = window.prompt('Enter mandatory reversal reason:')
      if (!reason || reason.trim().length < 3) throw new Error('Reversal reason is mandatory.')
      return api.bonus.reverse(selectedSchemeId, reason.trim())
    },
    onSuccess: (_, act) => {
      refreshAll()
      setNotice({ type: 'success', message: `Bonus scheme action '${act}' completed.` })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Action failed.' }),
  })

  const totalPosted = schemes.filter((s) => s.status === 'POSTED').reduce((acc, s) => acc + Number(s.totalPostedAmount || 0), 0)
  const activeScheme = detail?.scheme || schemes.find((s) => s.id === selectedSchemeId)

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left">
        <div>
          <h1 className="text-2xl font-black text-[#211B18] tracking-tight flex items-center gap-2">
            <Gift className="text-[#FF6A00]" /> Annual Bonus &amp; Farmer Incentives
          </h1>
          <p className="text-xs text-[#817A75] mt-1">
            Configurable FY schemes, eligibility preview, maker-checker approval, bulk ledger credit &amp; reversal audit trail
          </p>
        </div>
        {canManage && (
          <ClayButton variant="primary" size="sm" onClick={() => setShowCreateModal(true)} leftIcon={<PlusCircle size={15} />}>
            Create Bonus Scheme
          </ClayButton>
        )}
      </div>

      {notice && <ClayAlert type={notice.type} message={notice.message} />}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <ClayStatCard title="Configured Schemes" value={schemes.length} subtitle="Across financial years" />
        <ClayStatCard title="Posted Bonus Expense" value={`₹${totalPosted.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`} subtitle="Credited to farmer ledgers" />
        <ClayStatCard title="Selected Eligible Farmers" value={activeScheme?.eligibleFarmersCount ?? 0} subtitle={activeScheme ? activeScheme.schemeCode : 'Select a scheme below'} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-left">
        {/* Scheme list */}
        <ClayCard className="p-4 space-y-2">
          <h3 className="font-bold text-sm text-[#211B18] mb-2">Bonus Schemes</h3>
          {schemes.length === 0 ? (
            <p className="text-xs text-[#817A75]">No bonus schemes created yet.</p>
          ) : (
            schemes.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelectedSchemeId(s.id)}
                className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                  selectedSchemeId === s.id ? 'border-[#FF6A00] bg-[#FFF5EE]' : 'border-[#F1E7E0] hover:bg-[#FCF8F5]'
                }`}
              >
                <div className="flex justify-between items-center">
                  <span className="font-bold text-xs text-[#211B18]">{s.name}</span>
                  <ClayBadge variant={s.status === 'POSTED' ? 'approved' : s.status === 'REVERSED' ? 'rejected' : 'warning'}>
                    {s.status}
                  </ClayBadge>
                </div>
                <p className="text-[11px] text-[#817A75] mt-1 font-mono">
                  {s.financialYear} • {s.calculationModel} • ₹{Number(s.totalEstimatedPayout).toFixed(2)}
                </p>
              </button>
            ))
          )}
        </ClayCard>

        {/* Scheme Preview & Workflow */}
        <ClayCard className="p-4 lg:col-span-2 space-y-4">
          {!detail ? (
            <div className="py-12 text-center text-xs text-[#817A75]">Select a bonus scheme on the left to inspect farmer allocations and run workflow approvals.</div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#F1E7E0]">
                <div>
                  <h3 className="font-black text-base text-[#211B18]">{detail.scheme.name}</h3>
                  <p className="text-xs text-[#817A75]">
                    {detail.scheme.startDate} to {detail.scheme.endDate} • Model: {detail.scheme.calculationModel} • Est: ₹{Number(detail.scheme.totalEstimatedPayout).toFixed(2)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {['DRAFT', 'PENDING_APPROVAL'].includes(detail.scheme.status) && canManage && (
                    <ClayButton size="sm" variant="secondary" onClick={() => actionMutation.mutate('recalc')} leftIcon={<RefreshCw size={13} />}>
                      Recalculate
                    </ClayButton>
                  )}
                  {detail.scheme.status === 'DRAFT' && canManage && (
                    <ClayButton size="sm" variant="primary" onClick={() => actionMutation.mutate('submit')} leftIcon={<Send size={13} />}>
                      Submit
                    </ClayButton>
                  )}
                  {['DRAFT', 'PENDING_APPROVAL'].includes(detail.scheme.status) && canApprove && (
                    <ClayButton size="sm" variant="primary" onClick={() => actionMutation.mutate('approve')} leftIcon={<CheckCircle2 size={13} />}>
                      Approve (Checker)
                    </ClayButton>
                  )}
                  {detail.scheme.status === 'APPROVED' && (
                    <ClayButton size="sm" variant="primary" onClick={() => actionMutation.mutate('post')}>
                      Bulk Post to Ledgers
                    </ClayButton>
                  )}
                  {detail.scheme.status === 'POSTED' && canApprove && (
                    <ClayButton size="sm" variant="ghost" onClick={() => actionMutation.mutate('reverse')} leftIcon={<RotateCcw size={13} className="text-red-600" />}>
                      <span className="text-red-600">Reverse Posted Bonus</span>
                    </ClayButton>
                  )}
                </div>
              </div>

              <div className="max-h-72 overflow-y-auto border border-[#F1E7E0] rounded-xl">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#FFF5EE] text-[#817A75] uppercase sticky top-0">
                    <tr>
                      <th className="px-3 py-2">Farmer</th>
                      <th className="px-3 py-2 text-right">Liters</th>
                      <th className="px-3 py-2 text-right">Days</th>
                      <th className="px-3 py-2 text-right">Avg Fat</th>
                      <th className="px-3 py-2">Eligible</th>
                      <th className="px-3 py-2 text-right">Final Bonus</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1E7E0]">
                    {(detail.allocations || []).map((a: any) => (
                      <tr key={a.id}>
                        <td className="px-3 py-2 font-semibold">{a.customerName} ({a.farmerCode})</td>
                        <td className="px-3 py-2 text-right">{Number(a.totalLiters).toFixed(1)}</td>
                        <td className="px-3 py-2 text-right">{a.activeDays}</td>
                        <td className="px-3 py-2 text-right">{a.avgFat ?? '—'}</td>
                        <td className="px-3 py-2">
                          <ClayBadge variant={a.isEligible ? 'approved' : 'neutral'}>{a.isEligible ? a.payoutStatus : a.ineligibilityReason || 'INELIGIBLE'}</ClayBadge>
                        </td>
                        <td className="px-3 py-2 text-right font-black">₹{Number(a.finalBonusAmount).toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </ClayCard>
      </div>

      {/* Create Scheme Modal */}
      <ClayModal isOpen={showCreateModal} onClose={() => setShowCreateModal(false)} title="Create Annual Bonus Scheme">
        <form onSubmit={(e) => { e.preventDefault(); createMutation.mutate() }} className="space-y-3 text-left">
          <ClayInput label="Scheme Title" placeholder="e.g. FY 2026-27 Annual Loyalty Bonus" value={name} onChange={(e) => setName(e.target.value)} required />
          <div className="grid grid-cols-3 gap-2">
            <ClayInput label="Financial Year" value={fy} onChange={(e) => setFy(e.target.value)} required />
            <ClayInput label="Start Date" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
            <ClayInput label="End Date" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} required />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <ClaySelect
              label="Calculation Model"
              value={model}
              onChange={(e) => setModel(e.target.value as any)}
              options={[
                { label: 'Hybrid (Fixed + Per Liter + Quality)', value: 'HYBRID' },
                { label: 'Per Liter Volume', value: 'PER_LITER' },
                { label: 'Quality FAT/SNF Based', value: 'QUALITY_BASED' },
                { label: 'Fixed Amount per Farmer', value: 'FIXED_AMOUNT' },
              ]}
            />
            <ClaySelect label="Milk Filter" value={catFilter} onChange={(e) => setCatFilter(e.target.value as any)} options={[{ label: 'All Milk', value: 'ALL' }, { label: 'Cow Only', value: 'COW' }, { label: 'Buffalo Only', value: 'BUFFALO' }]} />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <ClayInput label="Fixed Amount ₹" type="number" step="0.01" value={fixedAmt} onChange={(e) => setFixedAmt(e.target.value)} />
            <ClayInput label="Per-Liter ₹" type="number" step="0.01" value={ratePerL} onChange={(e) => setRatePerL(e.target.value)} />
            <ClayInput label="Quality Bonus ₹/L" type="number" step="0.01" value={qualRate} onChange={(e) => setQualRate(e.target.value)} />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <ClayInput label="Min Avg FAT %" type="number" step="0.1" value={minFat} onChange={(e) => setMinFat(e.target.value)} />
            <ClayInput label="Min Liters" type="number" step="1" value={minLiters} onChange={(e) => setMinLiters(e.target.value)} />
            <ClayInput label="Min Active Days" type="number" step="1" value={minDays} onChange={(e) => setMinDays(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <ClayButton variant="ghost" type="button" onClick={() => setShowCreateModal(false)}>Cancel</ClayButton>
            <ClayButton variant="primary" type="submit" isLoading={createMutation.isPending}>Calculate Preview</ClayButton>
          </div>
        </form>
      </ClayModal>
    </div>
  )
}
