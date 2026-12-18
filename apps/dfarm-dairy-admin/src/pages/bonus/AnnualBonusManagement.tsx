import React, { useMemo, useState } from 'react'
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
  ClayTable,
  ClayTabs,
  Column,
} from '@/components/ui'
import type {
  AnnualBonusAllocationDTO,
  AnnualBonusApprovalRecordDTO,
  AnnualBonusPeriodDTO,
  AnnualBonusPostingFailureDTO,
  AnnualBonusReportSummaryDTO,
  AnnualBonusSchemeDTO,
} from '@dfarm/shared-types'
import {
  AlertTriangle,
  Ban,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  CopyPlus,
  Edit3,
  Eye,
  Gift,
  IndianRupee,
  Lock,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Unlock,
  XCircle,
} from 'lucide-react'

type BonusTabId = 'schemes' | 'periods' | 'failures' | 'summary'
type AllocationFilterId = 'ALL' | 'ELIGIBLE' | 'INELIGIBLE' | 'FAILED' | 'REVERSED'

function getStatusBadgeVariant(status: string): any {
  const s = String(status || '').toUpperCase()
  if (s === 'POSTED' || s === 'OPEN') return 'approved'
  if (s === 'APPROVED' || s === 'CLOSED') return 'active'
  if (s === 'REVIEWED' || s === 'PENDING_APPROVAL' || s === 'CALCULATED') return 'warning'
  if (s === 'REVERSED' || s === 'REJECTED' || s === 'FAILED' || s === 'CANCELLED') return 'rejected'
  return 'neutral'
}

export const AnnualBonusManagement: React.FC = () => {
  const queryClient = useQueryClient()
  const { hasPermission, user } = useAuth()

  const [activeTab, setActiveTab] = useState<BonusTabId>('schemes')
  const [selectedSchemeId, setSelectedSchemeId] = useState<string | null>(null)
  const [filterFy, setFilterFy] = useState<string>('ALL')
  const [filterStatus, setFilterStatus] = useState<string>('ALL')
  const [filterCenterId, setFilterCenterId] = useState<string>('ALL')
  const [allocFilter, setAllocFilter] = useState<AllocationFilterId>('ALL')
  const [allocSearch, setAllocSearch] = useState<string>('')
  const [notice, setNotice] = useState<{ type: 'success' | 'danger'; message: string } | null>(null)

  // Scheme Wizard Modal State
  const [wizardOpen, setWizardOpen] = useState(false)
  const [editingSchemeId, setEditingSchemeId] = useState<string | null>(null)
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1)
  const [periodId, setPeriodId] = useState<string>('')
  const [centerId, setCenterId] = useState<string>('')
  const [name, setName] = useState('')
  const [schemeType, setSchemeType] = useState<'ANNUAL_BONUS' | 'INCENTIVE' | 'FESTIVAL_BONUS' | 'QUALITY_INCENTIVE'>('ANNUAL_BONUS')
  const [periodType, setPeriodType] = useState<'ANNUAL' | 'HALF_YEARLY' | 'QUARTERLY' | 'CUSTOM'>('ANNUAL')
  const [description, setDescription] = useState('')
  const [fy, setFy] = useState('2026-27')
  const [startDate, setStartDate] = useState('2026-04-01')
  const [endDate, setEndDate] = useState('2027-03-31')
  const [ledgerTxnType, setLedgerTxnType] = useState<'CUSTOMER_INCENTIVE_CREDIT' | 'ANNUAL_BONUS_CREDIT'>('CUSTOMER_INCENTIVE_CREDIT')
  const [catFilter, setCatFilter] = useState<'ALL' | 'COW' | 'BUFFALO'>('ALL')
  const [minLiters, setMinLiters] = useState('100')
  const [minDays, setMinDays] = useState('10')
  const [minCount, setMinCount] = useState('1')
  const [minFat, setMinFat] = useState('4.0')
  const [minSnf, setMinSnf] = useState('8.2')
  const [qualityGateMode, setQualityGateMode] = useState<'COMPONENT_ONLY' | 'FULL_SCHEME_GATE'>('COMPONENT_ONLY')
  const [missingPolicy, setMissingPolicy] = useState<'REJECT_IF_REQUIRED' | 'REQUIRE_ALL_MEASUREMENTS'>('REJECT_IF_REQUIRED')
  const [model, setModel] = useState<'FIXED_AMOUNT' | 'PER_LITER' | 'QUALITY_BASED' | 'HYBRID'>('HYBRID')
  const [fixedAmt, setFixedAmt] = useState('0')
  const [ratePerL, setRatePerL] = useState('1.5')
  const [qualRate, setQualRate] = useState('0.5')
  const [bonusPct, setBonusPct] = useState('0')
  const [maxBonusCap, setMaxBonusCap] = useState('')
  const [cowRate, setCowRate] = useState('')
  const [buffaloRate, setBuffaloRate] = useState('')
  const [cowQualRate, setCowQualRate] = useState('')
  const [buffaloQualRate, setBuffaloQualRate] = useState('')
  const [cowMinFat, setCowMinFat] = useState('')
  const [buffaloMinFat, setBuffaloMinFat] = useState('')
  const [autoCalculate, setAutoCalculate] = useState(true)

  // Period Modal State
  const [periodModalOpen, setPeriodModalOpen] = useState(false)
  const [pCode, setPCode] = useState('')
  const [pName, setPName] = useState('')
  const [pType, setPType] = useState<'ANNUAL' | 'HALF_YEARLY' | 'QUARTERLY' | 'CUSTOM'>('ANNUAL')
  const [pFy, setPFy] = useState('2026-27')
  const [pStart, setPStart] = useState('2026-04-01')
  const [pEnd, setPEnd] = useState('2027-03-31')

  // Period Close / Reopen Modal State
  const [periodActionTarget, setPeriodActionTarget] = useState<{ mode: 'CLOSE' | 'REOPEN'; period: AnnualBonusPeriodDTO } | null>(null)
  const [periodActionText, setPeriodActionText] = useState('')

  // Workflow / Reason Action Modal State (no window.prompt / window.alert)
  const [actionModal, setActionModal] = useState<
    | null
    | { type: 'REVIEW' }
    | { type: 'APPROVE' }
    | { type: 'REJECT' }
    | { type: 'CANCEL' }
    | { type: 'REVERSE_SCHEME' }
    | { type: 'REVERSE_ALLOC'; allocation: AnnualBonusAllocationDTO }
    | { type: 'ADJUST_ALLOC'; allocation: AnnualBonusAllocationDTO }
  >(null)
  const [actionReasonText, setActionReasonText] = useState('')
  const [actionOverrideReason, setActionOverrideReason] = useState('')
  const [adjustDelta, setAdjustDelta] = useState('0')

  // Snapshot Verification / Reproducibility Modal
  const [reproModal, setReproModal] = useState<{
    allocation: AnnualBonusAllocationDTO
    result: any
  } | null>(null)

  const actorRoleStr = String(user?.role || '').toUpperCase()
  const isPlatformAdmin = actorRoleStr === 'SUPER_ADMIN' || actorRoleStr === 'PLATFORM_OPERATOR'
  const isOwner = actorRoleStr === 'PRIMARY_DAIRY_ADMIN' || actorRoleStr === 'DAIRY_OWNER'
  const canManage = !isPlatformAdmin && (hasPermission('bonus:manage' as any) || hasPermission('billing:manage' as any))
  const canApprove = !isPlatformAdmin && hasPermission('bonus:approve' as any)
  const canPost = !isPlatformAdmin && (hasPermission('bonus:post' as any) || canApprove)

  const { data: centers = [] } = useQuery<{ id: string; code: string; name: string }[]>({
    queryKey: ['centersList'],
    queryFn: () => (api.centers?.getAll ? api.centers.getAll() : Promise.resolve([])),
  })

  const { data: periods = [] } = useQuery<AnnualBonusPeriodDTO[]>({
    queryKey: ['bonusPeriods'],
    queryFn: () => (api.bonus?.listPeriods ? api.bonus.listPeriods() : Promise.resolve([])),
  })

  const { data: schemes = [], isLoading: isSchemesLoading, error: schemesError } = useQuery<AnnualBonusSchemeDTO[]>({
    queryKey: ['bonusSchemes'],
    queryFn: () => api.bonus.listSchemes(),
  })

  const { data: summaryReport } = useQuery<AnnualBonusReportSummaryDTO | null>({
    queryKey: ['bonusSummaryReport'],
    queryFn: () => (api.bonus?.getSummary ? api.bonus.getSummary() : Promise.resolve(null)),
  })

  const { data: failuresList = [] } = useQuery<AnnualBonusPostingFailureDTO[]>({
    queryKey: ['bonusFailures'],
    queryFn: () => (api.bonus?.listFailures ? api.bonus.listFailures() : Promise.resolve([])),
  })

  const { data: detail, isLoading: isDetailLoading } = useQuery({
    queryKey: ['bonusSchemeDetail', selectedSchemeId],
    queryFn: () => api.bonus.getDetail(selectedSchemeId!),
    enabled: Boolean(selectedSchemeId),
  })

  const refreshAll = () => {
    queryClient.invalidateQueries({ queryKey: ['bonusSchemes'] })
    queryClient.invalidateQueries({ queryKey: ['bonusSchemeDetail'] })
    queryClient.invalidateQueries({ queryKey: ['bonusPeriods'] })
    queryClient.invalidateQueries({ queryKey: ['bonusSummaryReport'] })
    queryClient.invalidateQueries({ queryKey: ['bonusFailures'] })
    queryClient.invalidateQueries({ queryKey: ['reportBonus'] })
  }

  const resetWizardForm = () => {
    setEditingSchemeId(null)
    setWizardStep(1)
    setPeriodId('')
    setCenterId('')
    setName('')
    setSchemeType('ANNUAL_BONUS')
    setPeriodType('ANNUAL')
    setDescription('')
    setFy('2026-27')
    setStartDate('2026-04-01')
    setEndDate('2027-03-31')
    setLedgerTxnType('CUSTOMER_INCENTIVE_CREDIT')
    setCatFilter('ALL')
    setMinLiters('100')
    setMinDays('10')
    setMinCount('1')
    setMinFat('4.0')
    setMinSnf('8.2')
    setQualityGateMode('COMPONENT_ONLY')
    setMissingPolicy('REJECT_IF_REQUIRED')
    setModel('HYBRID')
    setFixedAmt('0')
    setRatePerL('1.5')
    setQualRate('0.5')
    setBonusPct('0')
    setMaxBonusCap('')
    setCowRate('')
    setBuffaloRate('')
    setCowQualRate('')
    setBuffaloQualRate('')
    setCowMinFat('')
    setBuffaloMinFat('')
    setAutoCalculate(true)
  }

  const openEditWizard = (s: AnnualBonusSchemeDTO) => {
    setEditingSchemeId(s.id)
    setWizardStep(1)
    setPeriodId(s.periodId || '')
    setCenterId(s.centerId || '')
    setName(s.name)
    setSchemeType((s.schemeType as any) || 'ANNUAL_BONUS')
    setPeriodType((s.periodType as any) || 'ANNUAL')
    setDescription(s.description || '')
    setFy(s.financialYear)
    setStartDate(s.startDate)
    setEndDate(s.endDate)
    setLedgerTxnType(s.ledgerTransactionType || 'CUSTOMER_INCENTIVE_CREDIT')
    setCatFilter(s.milkCategoryFilter || 'ALL')
    setMinLiters(String(s.minCollectionLiters ?? 0))
    setMinDays(String(s.minActiveDays ?? 0))
    setMinCount(String(s.minCollectionCount ?? 0))
    setMinFat(s.minAvgFat != null ? String(s.minAvgFat) : '')
    setMinSnf(s.minAvgSnf != null ? String(s.minAvgSnf) : '')
    setQualityGateMode((s.qualityGateMode as any) || 'COMPONENT_ONLY')
    setMissingPolicy((s.missingMeasurementPolicy as any) || 'REJECT_IF_REQUIRED')
    setModel(s.calculationModel)
    setFixedAmt(String(s.fixedAmountPerFarmer ?? 0))
    setRatePerL(String(s.ratePerLiter ?? 0))
    setQualRate(String(s.qualityBonusPerLiter ?? 0))
    setBonusPct(String(s.bonusPercentage ?? 0))
    setMaxBonusCap(s.maxBonusPerFarmer != null ? String(s.maxBonusPerFarmer) : '')
    setCowRate(s.cowRatePerLiter != null ? String(s.cowRatePerLiter) : '')
    setBuffaloRate(s.buffaloRatePerLiter != null ? String(s.buffaloRatePerLiter) : '')
    setCowQualRate(s.cowQualityBonusPerLiter != null ? String(s.cowQualityBonusPerLiter) : '')
    setBuffaloQualRate(s.buffaloQualityBonusPerLiter != null ? String(s.buffaloQualityBonusPerLiter) : '')
    setCowMinFat(s.cowMinAvgFat != null ? String(s.cowMinAvgFat) : '')
    setBuffaloMinFat(s.buffaloMinAvgFat != null ? String(s.buffaloMinAvgFat) : '')
    setAutoCalculate(true)
    setWizardOpen(true)
  }

  const buildSchemePayload = () => ({
    periodId: periodId || null,
    centerId: centerId || null,
    name: name.trim(),
    schemeType,
    periodType,
    description: description.trim() || null,
    financialYear: fy.trim(),
    startDate,
    endDate,
    milkCategoryFilter: catFilter,
    calculationModel: model,
    ledgerTransactionType: ledgerTxnType,
    fixedAmountPerFarmer: Number(fixedAmt || 0),
    ratePerLiter: Number(ratePerL || 0),
    qualityBonusPerLiter: Number(qualRate || 0),
    bonusPercentage: Number(bonusPct || 0),
    maxBonusPerFarmer: maxBonusCap ? Number(maxBonusCap) : null,
    minAvgFat: minFat ? Number(minFat) : null,
    minAvgSnf: minSnf ? Number(minSnf) : null,
    minCollectionLiters: Number(minLiters || 0),
    minActiveDays: Number(minDays || 0),
    minCollectionCount: Number(minCount || 0),
    qualityGateMode,
    missingMeasurementPolicy: missingPolicy,
    cowRatePerLiter: cowRate ? Number(cowRate) : null,
    buffaloRatePerLiter: buffaloRate ? Number(buffaloRate) : null,
    cowQualityBonusPerLiter: cowQualRate ? Number(cowQualRate) : null,
    buffaloQualityBonusPerLiter: buffaloQualRate ? Number(buffaloQualRate) : null,
    cowMinAvgFat: cowMinFat ? Number(cowMinFat) : null,
    buffaloMinAvgFat: buffaloMinFat ? Number(buffaloMinFat) : null,
  })

  const saveSchemeMutation = useMutation({
    mutationFn: async () => {
      const basePayload = buildSchemePayload()
      if (editingSchemeId) {
        return api.bonus.updateScheme(editingSchemeId, {
          ...basePayload,
          recalculate: autoCalculate,
        })
      }
      return api.bonus.createScheme({
        ...basePayload,
        autoCalculate,
        idempotencyKey: `BON-CREATE-${Date.now()}`,
      })
    },
    onSuccess: (res) => {
      refreshAll()
      setWizardOpen(false)
      setSelectedSchemeId(res?.scheme?.id || editingSchemeId)
      resetWizardForm()
      setNotice({
        type: 'success',
        message: editingSchemeId
          ? `Bonus scheme ${res?.scheme?.schemeCode || ''} updated.`
          : `Created scheme ${res?.scheme?.schemeCode || ''} (${res?.scheme?.status || 'READY'}).`,
      })
    },
    onError: (e: any) => setNotice({ type: 'danger', message: e?.message || 'Failed to save bonus scheme.' }),
  })

  const createPeriodMutation = useMutation({
    mutationFn: () =>
      api.bonus.createPeriod({
        periodCode: pCode.trim() || undefined,
        name: pName.trim(),
        periodType: pType,
        financialYear: pFy.trim(),
        startDate: pStart,
        endDate: pEnd,
      }),
    onSuccess: (p) => {
      refreshAll()
      setPeriodModalOpen(false)
      setPCode('')
      setPName('')
      setNotice({ type: 'success', message: `Created bonus cycle ${p.periodCode} (${p.financialYear}).` })
    },
    onError: (e: any) => setNotice({ type: 'danger', message: e?.message || 'Failed to create bonus period.' }),
  })

  const periodLifecycleMutation = useMutation({
    mutationFn: async () => {
      if (!periodActionTarget) return null
      if (periodActionTarget.mode === 'CLOSE') {
        return api.bonus.closePeriod(periodActionTarget.period.id, periodActionText.trim() || undefined)
      }
      return api.bonus.reopenPeriod(periodActionTarget.period.id, periodActionText.trim())
    },
    onSuccess: (p) => {
      refreshAll()
      setPeriodActionTarget(null)
      setPeriodActionText('')
      setNotice({ type: 'success', message: `Bonus cycle ${p?.periodCode} updated to ${p?.status}.` })
    },
    onError: (e: any) => setNotice({ type: 'danger', message: e?.message || 'Period lifecycle action failed.' }),
  })

  const quickSchemeAction = useMutation({
    mutationFn: async ({
      action,
      targetSchemeId,
      retryFailedOnly,
    }: {
      action: 'RECALCULATE' | 'POST' | 'VERSION'
      targetSchemeId?: string
      retryFailedOnly?: boolean
    }) => {
      const sId = targetSchemeId || selectedSchemeId
      if (!sId) throw new Error('No bonus scheme selected.')
      if (action === 'RECALCULATE') return api.bonus.recalculate(sId)
      if (action === 'VERSION') return api.bonus.createNewVersion(sId)
      return api.bonus.post(sId, {
        idempotencyKey: `BON-POST-${sId}-${Date.now()}`,
        retryFailedOnly: Boolean(retryFailedOnly),
      })
    },
    onSuccess: (res: any, vars) => {
      refreshAll()
      if (vars.action === 'VERSION' && res?.scheme?.id) {
        setSelectedSchemeId(res.scheme.id)
      }
      setNotice({
        type: 'success',
        message:
          vars.action === 'RECALCULATE'
            ? `Calculation preview refreshed for ${res?.scheme?.schemeCode}.`
            : vars.action === 'VERSION'
            ? `Created version v${res?.scheme?.version} draft.`
            : `Posting update completed (Status: ${res?.scheme?.status}, Posted: ₹${Number(res?.scheme?.totalPostedAmount || 0).toFixed(2)}).`,
      })
    },
    onError: (e: any) => setNotice({ type: 'danger', message: e?.message || 'Bonus action failed.' }),
  })

  const modalWorkflowMutation = useMutation({
    mutationFn: async () => {
      if (!actionModal || !selectedSchemeId) return null
      if (actionModal.type === 'REVIEW') {
        return api.bonus.review(selectedSchemeId, actionReasonText.trim() || undefined)
      }
      if (actionModal.type === 'APPROVE') {
        return api.bonus.approve(selectedSchemeId, {
          approvalNotes: actionReasonText.trim() || undefined,
          makerCheckerOverrideReason: actionOverrideReason.trim() || undefined,
        })
      }
      if (actionModal.type === 'REJECT') {
        return api.bonus.reject(selectedSchemeId, actionReasonText.trim())
      }
      if (actionModal.type === 'CANCEL') {
        return api.bonus.cancel(selectedSchemeId, actionReasonText.trim())
      }
      if (actionModal.type === 'REVERSE_SCHEME') {
        return api.bonus.reverse(selectedSchemeId, actionReasonText.trim())
      }
      if (actionModal.type === 'REVERSE_ALLOC') {
        return api.bonus.reverseAllocation(selectedSchemeId, actionModal.allocation.id, actionReasonText.trim())
      }
      if (actionModal.type === 'ADJUST_ALLOC') {
        return api.bonus.adjustAllocation(
          selectedSchemeId,
          actionModal.allocation.id,
          Number(adjustDelta || 0),
          actionReasonText.trim()
        )
      }
      return null
    },
    onSuccess: (res: any) => {
      refreshAll()
      setActionModal(null)
      setActionReasonText('')
      setActionOverrideReason('')
      setAdjustDelta('0')
      setNotice({
        type: 'success',
        message: `Scheme ${res?.scheme?.schemeCode || ''} transitioned cleanly (${res?.scheme?.status || 'UPDATED'}).`,
      })
    },
    onError: (e: any) => setNotice({ type: 'danger', message: e?.message || 'Workflow action failed.' }),
  })

  const reproduceMutation = useMutation({
    mutationFn: async (allocation: AnnualBonusAllocationDTO) => {
      const res = await api.bonus.verifyAllocationSnapshot(allocation.schemeId, allocation.id)
      return { allocation, result: res }
    },
    onSuccess: (payload) => setReproModal(payload),
    onError: (e: any) => setNotice({ type: 'danger', message: e?.message || 'Unable to verify historical snapshot.' }),
  })

  const financialYears = useMemo(() => {
    const set = new Set<string>(['2026-27'])
    schemes.forEach((s) => {
      if (s.financialYear) set.add(s.financialYear)
    })
    return Array.from(set).sort().reverse()
  }, [schemes])

  const filteredSchemes = useMemo(() => {
    return schemes.filter((s) => {
      if (filterFy !== 'ALL' && s.financialYear !== filterFy) return false
      if (filterStatus !== 'ALL' && s.status !== filterStatus) return false
      if (filterCenterId !== 'ALL' && s.centerId !== filterCenterId) return false
      return true
    })
  }, [schemes, filterFy, filterStatus, filterCenterId])

  const selectedScheme: AnnualBonusSchemeDTO | null = detail?.scheme ?? null
  const allocations: AnnualBonusAllocationDTO[] = detail?.allocations ?? []
  const approvals: AnnualBonusApprovalRecordDTO[] = detail?.approvals ?? []
  const schemeFailures: AnnualBonusPostingFailureDTO[] = detail?.postingFailures ?? []

  const filteredAllocations = useMemo(() => {
    const q = allocSearch.trim().toLowerCase()
    return allocations.filter((a) => {
      if (allocFilter === 'ELIGIBLE' && !a.isEligible) return false
      if (allocFilter === 'INELIGIBLE' && a.isEligible) return false
      if (allocFilter === 'FAILED' && a.payoutStatus !== 'FAILED') return false
      if (allocFilter === 'REVERSED' && a.payoutStatus !== 'REVERSED') return false
      if (q) {
        const hay = `${a.customerName || ''} ${a.farmerCode || ''} ${a.centerName || ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [allocations, allocFilter, allocSearch])

  const computedStats = useMemo(() => {
    if (summaryReport?.summary) return summaryReport.summary
    return {
      schemeCount: schemes.length,
      draftOrPreviewCount: schemes.filter((s) => ['DRAFT', 'CALCULATED'].includes(s.status)).length,
      pendingApprovalCount: schemes.filter((s) => ['REVIEWED', 'PENDING_APPROVAL'].includes(s.status)).length,
      approvedUnpostedCount: schemes.filter((s) => s.status === 'APPROVED').length,
      postedSchemeCount: schemes.filter((s) => s.status === 'POSTED').length,
      reversedSchemeCount: schemes.filter((s) => s.status === 'REVERSED').length,
      totalEstimated: schemes.reduce((sum, s) => sum + Number(s.totalEstimatedPayout || 0), 0),
      totalPosted: schemes.filter((s) => s.status === 'POSTED').reduce((sum, s) => sum + Number(s.totalPostedAmount || 0), 0),
      totalReversed: schemes.filter((s) => s.status === 'REVERSED').reduce((sum, s) => sum + Number(s.totalPostedAmount || 0), 0),
      postingFailuresCount: failuresList.length,
      unresolvedFailuresCount: failuresList.filter((f) => !f.resolvedAt).length,
    }
  }, [summaryReport, schemes, failuresList])

  const allocationColumns: Column<AnnualBonusAllocationDTO>[] = [
    {
      key: 'farmer',
      header: 'Farmer',
      render: (a) => (
        <div className="min-w-[140px]">
          <p className="font-bold text-[#211B18] text-xs">{a.customerName || 'Farmer'}</p>
          <p className="text-[11px] font-mono text-[#817A75]">
            {a.farmerCode || a.customerId.slice(0, 8)} {a.centerName ? `• ${a.centerName}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'volume',
      header: 'Milk Volume',
      align: 'right',
      render: (a) => (
        <div className="text-right text-xs">
          <p className="font-bold">{Number(a.totalLiters).toFixed(2)} L</p>
          <p className="text-[10px] text-[#817A75]">
            {a.activeDays}d / {a.collectionCount}p
          </p>
        </div>
      ),
    },
    {
      key: 'quality',
      header: 'Quality Basis',
      render: (a) => (
        <div className="text-xs">
          <p className="font-medium text-[#211B18]">{a.qualityBasis || `FAT ${a.avgFat ?? '—'} / SNF ${a.avgSnf ?? '—'}`}</p>
          {(a.missingFatCount > 0 || a.missingSnfCount > 0 || a.invalidMeasurementCount > 0) && (
            <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-red-50 text-red-700 text-[10px] font-bold">
              Missing: FAT {a.missingFatCount}, SNF {a.missingSnfCount}
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'breakdown',
      header: 'Formula Components',
      render: (a) => (
        <div className="text-[11px] text-[#817A75] space-y-0.5 min-w-[160px]">
          <p>
            Fix ₹{a.fixedComponent.toFixed(0)} + Vol ₹{a.volumeComponent.toFixed(2)} + Qual ₹{a.qualityComponent.toFixed(2)}
            {a.percentageComponent > 0 ? ` + % ₹${a.percentageComponent.toFixed(2)}` : ''}
          </p>
          {a.adjustedAmount !== 0 && (
            <p className="text-amber-700 font-semibold">
              Override: {a.adjustedAmount >= 0 ? '+' : ''}₹{a.adjustedAmount.toFixed(2)} ({a.overrideReason || 'Adjusted'})
            </p>
          )}
          {!a.isEligible && a.ineligibilityReason && (
            <p className="text-red-700 font-medium">{a.ineligibilityReason}</p>
          )}
        </div>
      ),
    },
    {
      key: 'amount',
      header: 'Final Bonus',
      align: 'right',
      render: (a) => (
        <div className="text-right">
          <p className="font-black text-emerald-700 text-sm">₹{Number(a.finalBonusAmount).toFixed(2)}</p>
          <ClayBadge variant={getStatusBadgeVariant(a.payoutStatus)} className="mt-0.5">
            {a.payoutStatus}
          </ClayBadge>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (a) => (
        <div className="flex flex-wrap justify-end gap-1">
          <ClayButton
            size="sm"
            variant="ghost"
            onClick={() => reproduceMutation.mutate(a)}
            leftIcon={<Eye size={12} />}
          >
            Snapshot
          </ClayButton>
          {canManage &&
            selectedScheme &&
            ['CALCULATED', 'REVIEWED'].includes(selectedScheme.status) &&
            !a.isSnapshotLocked && (
              <ClayButton
                size="sm"
                variant="secondary"
                onClick={() => {
                  setAdjustDelta(String(a.adjustedAmount || 0))
                  setActionReasonText(a.overrideReason || '')
                  setActionModal({ type: 'ADJUST_ALLOC', allocation: a })
                }}
              >
                Adjust
              </ClayButton>
            )}
          {canApprove && a.payoutStatus === 'POSTED' && (
            <ClayButton
              size="sm"
              variant="danger"
              onClick={() => {
                setActionReasonText('')
                setActionModal({ type: 'REVERSE_ALLOC', allocation: a })
              }}
            >
              Reverse
            </ClayButton>
          )}
        </div>
      ),
    },
  ]

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-[#211B18] tracking-tight flex items-center gap-2">
            <Gift className="text-[#FF6A00]" size={26} /> Annual Bonus &amp; Farmer Incentives
          </h1>
          <p className="text-sm text-[#817A75]">
            Multi-slab volume, Cow/Buffalo, quality FAT/SNF &amp; hybrid calculation engine with maker-checker ledger posting.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManage && (
            <>
              <ClayButton
                variant="secondary"
                onClick={() => setPeriodModalOpen(true)}
                leftIcon={<Calendar size={16} />}
              >
                New Cycle
              </ClayButton>
              <ClayButton
                variant="primary"
                onClick={() => {
                  resetWizardForm()
                  setWizardOpen(true)
                }}
                leftIcon={<PlusCircle size={16} />}
              >
                New Bonus Scheme
              </ClayButton>
            </>
          )}
        </div>
      </div>

      {isPlatformAdmin && (
        <ClayAlert
          type="warning"
          title="Dairy Governance Lock"
          message="Platform administrators (SUPER_ADMIN / PLATFORM_OPERATOR) do not hold dairy-side bonus approval or ledger posting privileges."
        />
      )}

      {notice && (
        <ClayAlert
          type={notice.type}
          message={notice.message}
          action={
            <ClayButton size="sm" variant="ghost" onClick={() => setNotice(null)}>
              Dismiss
            </ClayButton>
          }
        />
      )}

      {schemesError && (
        <ClayAlert
          type="danger"
          title="Failed to load bonus schemes"
          message={(schemesError as any)?.message || 'Unable to query bonus module.'}
        />
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <ClayStatCard
          title="Bonus Schemes"
          value={computedStats.schemeCount}
          subtitle={`${computedStats.draftOrPreviewCount} preview • ${computedStats.approvedUnpostedCount} approved`}
          icon={<Gift size={20} className="text-[#FF6A00]" />}
        />
        <ClayStatCard
          title="Estimated Liability"
          value={`₹${Number(computedStats.totalEstimated || 0).toFixed(2)}`}
          subtitle={`${computedStats.pendingApprovalCount} awaiting checker approval`}
          icon={<IndianRupee size={20} className="text-[#FF6A00]" />}
        />
        <ClayStatCard
          title="Posted Bonus Expense"
          value={`₹${Number(computedStats.totalPosted || 0).toFixed(2)}`}
          subtitle={`${computedStats.postedSchemeCount} posted schemes • Rev ₹${Number(computedStats.totalReversed || 0).toFixed(2)}`}
          icon={<CheckCircle2 size={20} className="text-emerald-700" />}
          iconBgColor="bg-emerald-50"
        />
        <ClayStatCard
          title="Posting Failures"
          value={computedStats.unresolvedFailuresCount ?? 0}
          subtitle={`${computedStats.postingFailuresCount ?? 0} total retry records logged`}
          icon={<AlertTriangle size={20} className="text-amber-700" />}
          iconBgColor="bg-amber-50"
          onClick={() => setActiveTab('failures')}
        />
      </div>

      {/* Navigation Tabs */}
      <ClayTabs
        activeTab={activeTab}
        onChange={(t) => setActiveTab(t as BonusTabId)}
        tabs={[
          { id: 'schemes', label: 'Schemes & Allocations', badge: schemes.length },
          { id: 'periods', label: 'Bonus Cycles & Closure', badge: periods.length },
          { id: 'failures', label: 'Posting Failures & Reversals', badge: computedStats.unresolvedFailuresCount || undefined },
          { id: 'summary', label: 'Center & Period Expense' },
        ]}
      />

      {/* TAB 1: SCHEMES & ALLOCATIONS */}
      {activeTab === 'schemes' && (
        <div className="space-y-4">
          {/* Filters */}
          <ClayCard className="p-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <ClaySelect
              label="Financial Year"
              value={filterFy}
              onChange={(e) => setFilterFy(e.target.value)}
              options={[{ label: 'All Financial Years', value: 'ALL' }, ...financialYears.map((y) => ({ label: y, value: y }))]}
            />
            <ClaySelect
              label="Status"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              options={[
                { label: 'All Statuses', value: 'ALL' },
                { label: 'DRAFT', value: 'DRAFT' },
                { label: 'CALCULATED', value: 'CALCULATED' },
                { label: 'REVIEWED', value: 'REVIEWED' },
                { label: 'APPROVED', value: 'APPROVED' },
                { label: 'POSTED', value: 'POSTED' },
                { label: 'REJECTED', value: 'REJECTED' },
                { label: 'CANCELLED', value: 'CANCELLED' },
                { label: 'REVERSED', value: 'REVERSED' },
              ]}
            />
            <ClaySelect
              label="Center Scope"
              value={filterCenterId}
              onChange={(e) => setFilterCenterId(e.target.value)}
              options={[
                { label: 'All Centers', value: 'ALL' },
                ...centers.map((c) => ({ label: `${c.code} - ${c.name}`, value: c.id })),
              ]}
            />
          </ClayCard>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* Scheme Roster List */}
            <ClayCard className="xl:col-span-4 p-4 space-y-3">
              <h3 className="font-bold text-sm text-[#211B18]">Configured Schemes</h3>
              {isSchemesLoading ? (
                <p className="text-xs text-[#817A75]">Loading bonus schemes...</p>
              ) : filteredSchemes.length === 0 ? (
                <p className="text-xs text-[#817A75]">No bonus schemes match current filters.</p>
              ) : (
                <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
                  {filteredSchemes.map((s) => (
                    <button
                      type="button"
                      key={s.id}
                      onClick={() => setSelectedSchemeId(s.id)}
                      className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer ${
                        selectedSchemeId === s.id
                          ? 'bg-[#FFF5EE] border-[#FF6A00] shadow-xs'
                          : 'bg-white border-[#F1E7E0] hover:bg-[#FCF8F5]'
                      }`}
                    >
                      <div className="flex justify-between items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#211B18]">
                          {s.schemeCode} <span className="text-[10px] text-[#817A75]">v{s.version || 1}</span>
                        </span>
                        <ClayBadge variant={getStatusBadgeVariant(s.status)}>{s.status}</ClayBadge>
                      </div>
                      <p className="text-sm font-bold text-[#211B18] mt-1">{s.name}</p>
                      <p className="text-[11px] text-[#817A75] mt-0.5">
                        {s.financialYear} • {s.calculationModel} • {s.milkCategoryFilter}
                        {s.centerName ? ` • ${s.centerName}` : ' • Dairy-Wide'}
                      </p>
                      <div className="flex justify-between items-center mt-2 text-xs">
                        <span className="text-[#817A75]">{s.eligibleFarmersCount} eligible farmers</span>
                        <span className="font-black text-emerald-700">
                          ₹{Number(s.status === 'POSTED' ? s.totalPostedAmount : s.totalEstimatedPayout || 0).toFixed(2)}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </ClayCard>

            {/* Selected Scheme Detail Canvas */}
            <ClayCard className="xl:col-span-8 p-4 space-y-4">
              {!selectedSchemeId ? (
                <div className="py-12 text-center text-sm text-[#817A75]">
                  Select a bonus scheme on the left or launch <strong>New Bonus Scheme</strong> to configure calculations and review allocations.
                </div>
              ) : isDetailLoading || !selectedScheme ? (
                <p className="text-xs text-[#817A75]">Loading scheme allocations and audit history...</p>
              ) : (
                <>
                  {/* Header + Workflow Actions */}
                  <div className="flex flex-col md:flex-row md:items-start justify-between gap-3 border-b border-[#F1E7E0] pb-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-lg font-black text-[#211B18]">
                          {selectedScheme.name}
                        </h3>
                        <ClayBadge variant={getStatusBadgeVariant(selectedScheme.status)}>
                          {selectedScheme.status}
                        </ClayBadge>
                        <ClayBadge variant="neutral">v{selectedScheme.version || 1}</ClayBadge>
                        <ClayBadge variant="cow">{selectedScheme.calculationModel}</ClayBadge>
                      </div>
                      <p className="text-xs text-[#817A75] mt-1">
                        {selectedScheme.schemeCode} • {selectedScheme.startDate} to {selectedScheme.endDate} • Ledger Type:{' '}
                        <span className="font-mono">{selectedScheme.ledgerTransactionType}</span>
                      </p>
                      {selectedScheme.makerCheckerOverrideReason && (
                        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1 mt-2">
                          <strong>Solo Owner Override Reason:</strong> {selectedScheme.makerCheckerOverrideReason}
                        </p>
                      )}
                      {selectedScheme.rejectionReason && (
                        <p className="text-xs text-red-700 mt-1">
                          <strong>Rejection Reason:</strong> {selectedScheme.rejectionReason}
                        </p>
                      )}
                      {selectedScheme.reversalReason && (
                        <p className="text-xs text-red-700 mt-1">
                          <strong>Reversal Reason:</strong> {selectedScheme.reversalReason}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {canManage && ['DRAFT', 'CALCULATED', 'REJECTED'].includes(selectedScheme.status) && (
                        <>
                          <ClayButton
                            size="sm"
                            variant="secondary"
                            onClick={() => openEditWizard(selectedScheme)}
                            leftIcon={<Edit3 size={14} />}
                          >
                            Edit Config
                          </ClayButton>
                          <ClayButton
                            size="sm"
                            variant="secondary"
                            isLoading={quickSchemeAction.isPending}
                            onClick={() => quickSchemeAction.mutate({ action: 'RECALCULATE' })}
                            leftIcon={<RefreshCw size={14} />}
                          >
                            {selectedScheme.status === 'DRAFT' ? 'Calculate Preview' : 'Recalculate'}
                          </ClayButton>
                          <ClayButton
                            size="sm"
                            variant="primary"
                            onClick={() => {
                              setActionReasonText('')
                              setActionModal({ type: 'REVIEW' })
                            }}
                            leftIcon={<Send size={14} />}
                          >
                            Review &amp; Submit
                          </ClayButton>
                        </>
                      )}

                      {canApprove && ['REVIEWED', 'PENDING_APPROVAL'].includes(selectedScheme.status) && (
                        <>
                          <ClayButton
                            size="sm"
                            variant="primary"
                            onClick={() => {
                              setActionReasonText('')
                              setActionOverrideReason('')
                              setActionModal({ type: 'APPROVE' })
                            }}
                            leftIcon={<CheckCircle2 size={14} />}
                          >
                            Approve Scheme
                          </ClayButton>
                          <ClayButton
                            size="sm"
                            variant="danger"
                            onClick={() => {
                              setActionReasonText('')
                              setActionModal({ type: 'REJECT' })
                            }}
                            leftIcon={<XCircle size={14} />}
                          >
                            Reject
                          </ClayButton>
                        </>
                      )}

                      {canManage &&
                        ['DRAFT', 'CALCULATED', 'REVIEWED', 'APPROVED'].includes(selectedScheme.status) &&
                        Number(selectedScheme.postedAllocationsCount || 0) === 0 && (
                          <ClayButton
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setActionReasonText('')
                              setActionModal({ type: 'CANCEL' })
                            }}
                            leftIcon={<Ban size={14} />}
                          >
                            Cancel
                          </ClayButton>
                        )}

                      {canPost && selectedScheme.status === 'APPROVED' && (
                        <ClayButton
                          size="sm"
                          variant="primary"
                          isLoading={quickSchemeAction.isPending}
                          onClick={() =>
                            quickSchemeAction.mutate({
                              action: 'POST',
                              retryFailedOnly: selectedScheme.failedAllocationsCount > 0,
                            })
                          }
                          leftIcon={<ShieldCheck size={14} />}
                        >
                          {selectedScheme.failedAllocationsCount > 0 ? 'Retry Failed Posting' : 'Post to Ledger'}
                        </ClayButton>
                      )}

                      {canApprove && selectedScheme.status === 'POSTED' && (
                        <ClayButton
                          size="sm"
                          variant="danger"
                          onClick={() => {
                            setActionReasonText('')
                            setActionModal({ type: 'REVERSE_SCHEME' })
                          }}
                          leftIcon={<RotateCcw size={14} />}
                        >
                          Reverse Scheme
                        </ClayButton>
                      )}

                      {canManage &&
                        ['APPROVED', 'POSTED', 'REJECTED', 'REVERSED', 'CANCELLED'].includes(selectedScheme.status) && (
                          <ClayButton
                            size="sm"
                            variant="secondary"
                            isLoading={quickSchemeAction.isPending}
                            onClick={() => quickSchemeAction.mutate({ action: 'VERSION' })}
                            leftIcon={<CopyPlus size={14} />}
                          >
                            Create v{(selectedScheme.version || 1) + 1} Draft
                          </ClayButton>
                        )}
                    </div>
                  </div>

                  {/* Formula Configuration Summary Bar */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-[#FCF8F5] p-3 rounded-xl border border-[#F1E7E0]">
                    <div>
                      <span className="text-[#817A75]">Criteria:</span>
                      <p className="font-bold text-[#211B18]">
                        Min {selectedScheme.minCollectionLiters}L • {selectedScheme.minActiveDays}d • {selectedScheme.minCollectionCount}p
                      </p>
                    </div>
                    <div>
                      <span className="text-[#817A75]">Quality Gate:</span>
                      <p className="font-bold text-[#211B18]">
                        FAT ≥ {selectedScheme.minAvgFat ?? '—'} • SNF ≥ {selectedScheme.minAvgSnf ?? '—'} ({selectedScheme.missingMeasurementPolicy})
                      </p>
                    </div>
                    <div>
                      <span className="text-[#817A75]">Rates:</span>
                      <p className="font-bold text-[#211B18]">
                        Fix ₹{selectedScheme.fixedAmountPerFarmer} • ₹{selectedScheme.ratePerLiter}/L • Qual ₹{selectedScheme.qualityBonusPerLiter}/L
                      </p>
                    </div>
                    <div>
                      <span className="text-[#817A75]">Estimated / Posted:</span>
                      <p className="font-black text-emerald-700">
                        ₹{Number(selectedScheme.totalEstimatedPayout || 0).toFixed(2)} / ₹{Number(selectedScheme.totalPostedAmount || 0).toFixed(2)}
                      </p>
                    </div>
                  </div>

                  {schemeFailures.filter((f) => !f.resolvedAt).length > 0 && (
                    <ClayAlert
                      type="warning"
                      title="Posting Failures Detected"
                      message={`${schemeFailures.filter((f) => !f.resolvedAt).length} allocation(s) failed ledger posting. Fix farmer ledger/status issues and click Retry Failed Posting.`}
                    />
                  )}

                  {/* Allocation Filters */}
                  <div className="flex flex-col sm:flex-row justify-between gap-2 items-stretch sm:items-center">
                    <div className="flex flex-wrap gap-1.5">
                      {(['ALL', 'ELIGIBLE', 'INELIGIBLE', 'FAILED', 'REVERSED'] as AllocationFilterId[]).map((fId) => (
                        <button
                          type="button"
                          key={fId}
                          onClick={() => setAllocFilter(fId)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition cursor-pointer ${
                            allocFilter === fId
                              ? 'bg-[#FF6A00] text-white border-[#FF6A00]'
                              : 'bg-white text-[#817A75] border-[#F1E7E0] hover:bg-[#FFF5EE]'
                          }`}
                        >
                          {fId}
                        </button>
                      ))}
                    </div>
                    <div className="sm:w-64">
                      <ClayInput
                        placeholder="Search farmer name or code..."
                        value={allocSearch}
                        onChange={(e) => setAllocSearch(e.target.value)}
                      />
                    </div>
                  </div>

                  {/* Farmer Allocations Table */}
                  <ClayTable
                    columns={allocationColumns}
                    data={filteredAllocations}
                    keyExtractor={(a) => a.id}
                    emptyMessage="No farmer allocations in this view"
                    emptySubtext="Click Calculate Preview or adjust filter pills to inspect eligible and ineligible farmers."
                  />

                  {/* Maker-Checker Approval & Audit History */}
                  {approvals.length > 0 && (
                    <div className="pt-2 space-y-2">
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#817A75] flex items-center gap-1.5">
                        <ClipboardCheck size={14} /> Approval &amp; Audit Trail
                      </h4>
                      <div className="space-y-1.5 max-h-48 overflow-y-auto">
                        {approvals.map((ap) => (
                          <div key={ap.id} className="text-xs p-2.5 rounded-lg bg-[#FCF8F5] border border-[#F1E7E0] flex flex-wrap justify-between gap-2">
                            <div>
                              <span className="font-bold text-[#211B18]">{ap.decision}</span>
                              <span className="text-[#817A75] ml-2">
                                {ap.fromStatus ? `${ap.fromStatus} → ` : ''}
                                {ap.toStatus}
                              </span>
                              {ap.notes && <p className="text-[11px] text-[#4A413D] mt-0.5">{ap.notes}</p>}
                              {ap.overrideReason && (
                                <p className="text-[11px] text-amber-800">Override: {ap.overrideReason}</p>
                              )}
                            </div>
                            <div className="text-right text-[11px] text-[#817A75]">
                              <p className="font-semibold text-[#211B18]">
                                {ap.actorName || ap.actorId.slice(0, 8)} ({ap.actorRole || 'STAFF'})
                              </p>
                              <p>{new Date(ap.createdAt).toLocaleString()}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </ClayCard>
          </div>
        </div>
      )}

      {/* TAB 2: BONUS CYCLES & SAFE PERIOD CLOSURE */}
      {activeTab === 'periods' && (
        <ClayCard className="p-4 space-y-4">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <div>
              <h3 className="font-bold text-base text-[#211B18]">Annual &amp; Custom Bonus Cycles</h3>
              <p className="text-xs text-[#817A75]">
                Periods lock once closed; closing is blocked while any scheme remains in DRAFT, CALCULATED, REVIEWED, or APPROVED state.
              </p>
            </div>
            {canManage && (
              <ClayButton size="sm" variant="primary" onClick={() => setPeriodModalOpen(true)} leftIcon={<PlusCircle size={14} />}>
                New Bonus Cycle
              </ClayButton>
            )}
          </div>
          <ClayTable
            columns={[
              { key: 'periodCode', header: 'Code' },
              { key: 'name', header: 'Cycle Name' },
              { key: 'periodType', header: 'Type' },
              { key: 'financialYear', header: 'FY' },
              { key: 'dates', header: 'Window', render: (p: AnnualBonusPeriodDTO) => `${p.startDate} to ${p.endDate}` },
              { key: 'schemeCount', header: 'Schemes', align: 'right' },
              { key: 'postedExpense', header: 'Posted ₹', align: 'right', render: (p: AnnualBonusPeriodDTO) => `₹${Number(p.postedExpense || 0).toFixed(2)}` },
              { key: 'status', header: 'Status', render: (p: AnnualBonusPeriodDTO) => <ClayBadge variant={getStatusBadgeVariant(p.status)}>{p.status}</ClayBadge> },
              {
                key: 'actions',
                header: 'Governance',
                align: 'right',
                render: (p: AnnualBonusPeriodDTO) => (
                  <div className="flex justify-end gap-1">
                    {canApprove && p.status === 'OPEN' && (
                      <ClayButton
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setPeriodActionText('')
                          setPeriodActionTarget({ mode: 'CLOSE', period: p })
                        }}
                        leftIcon={<Lock size={12} />}
                      >
                        Close Period
                      </ClayButton>
                    )}
                    {isOwner && p.status === 'CLOSED' && (
                      <ClayButton
                        size="sm"
                        variant="danger"
                        onClick={() => {
                          setPeriodActionText('')
                          setPeriodActionTarget({ mode: 'REOPEN', period: p })
                        }}
                        leftIcon={<Unlock size={12} />}
                      >
                        Reopen
                      </ClayButton>
                    )}
                  </div>
                ),
              },
            ]}
            data={periods}
            keyExtractor={(p) => p.id}
            emptyMessage="No bonus cycles defined yet"
            emptySubtext="Create an annual or custom cycle to enforce clean financial period closure."
          />
        </ClayCard>
      )}

      {/* TAB 3: POSTING FAILURES & REVERSALS */}
      {activeTab === 'failures' && (
        <div className="space-y-4">
          <ClayCard className="p-4 space-y-3">
            <h3 className="font-bold text-base text-[#211B18]">Posting Failures &amp; Retry Log</h3>
            <ClayTable
              columns={[
                { key: 'customer', header: 'Farmer', render: (f: AnnualBonusPostingFailureDTO) => `${f.customerName || 'Farmer'} (${f.farmerCode || f.customerId.slice(0, 6)})` },
                { key: 'attemptNumber', header: 'Attempt #' },
                { key: 'errorCode', header: 'Error Code' },
                { key: 'errorMessage', header: 'Diagnostic Message' },
                {
                  key: 'status',
                  header: 'Resolution',
                  render: (f: AnnualBonusPostingFailureDTO) => (
                    <ClayBadge variant={f.resolvedAt ? 'approved' : 'rejected'}>
                      {f.resolvedAt ? 'RESOLVED' : 'OPEN FAILURE'}
                    </ClayBadge>
                  ),
                },
                {
                  key: 'retry',
                  header: 'Action',
                  align: 'right',
                  render: (f: AnnualBonusPostingFailureDTO) =>
                    !f.resolvedAt && canPost ? (
                      <ClayButton
                        size="sm"
                        variant="primary"
                        isLoading={quickSchemeAction.isPending}
                        onClick={() =>
                          quickSchemeAction.mutate({
                            action: 'POST',
                            targetSchemeId: f.schemeId,
                            retryFailedOnly: true,
                          })
                        }
                      >
                        Retry Failed
                      </ClayButton>
                    ) : null,
                },
              ]}
              data={failuresList}
              keyExtractor={(f) => f.id}
              emptyMessage="No ledger posting failures logged"
              emptySubtext="All bonus disbursements posted cleanly without failures."
            />
          </ClayCard>

          <ClayCard className="p-4 space-y-3">
            <h3 className="font-bold text-base text-[#211B18]">Reversed Schemes History</h3>
            <ClayTable
              columns={[
                { key: 'schemeCode', header: 'Code' },
                { key: 'name', header: 'Scheme' },
                { key: 'financialYear', header: 'FY' },
                { key: 'totalPostedAmount', header: 'Reversed ₹', align: 'right', render: (s: AnnualBonusSchemeDTO) => `₹${Number(s.totalPostedAmount || 0).toFixed(2)}` },
                { key: 'reversalReason', header: 'Audit Reversal Reason' },
                { key: 'reversedAt', header: 'Reversed At', render: (s: AnnualBonusSchemeDTO) => (s.reversedAt ? new Date(s.reversedAt).toLocaleString() : '—') },
              ]}
              data={schemes.filter((s) => s.status === 'REVERSED')}
              keyExtractor={(s) => s.id}
              emptyMessage="No reversed bonus schemes"
            />
          </ClayCard>
        </div>
      )}

      {/* TAB 4: CENTER & PERIOD EXPENSE SUMMARY */}
      {activeTab === 'summary' && (
        <div className="space-y-4">
          <ClayCard className="p-4 space-y-3">
            <h3 className="font-bold text-base text-[#211B18]">Period-Wise Bonus Expense</h3>
            <ClayTable
              columns={[
                { key: 'financialYear', header: 'Financial Year' },
                { key: 'periodType', header: 'Cycle Type' },
                { key: 'window', header: 'Window', render: (r: any) => `${r.startDate} to ${r.endDate}` },
                { key: 'schemeCount', header: 'Schemes', align: 'right' },
                { key: 'totalEstimated', header: 'Estimated ₹', align: 'right', render: (r: any) => `₹${Number(r.totalEstimated || 0).toFixed(2)}` },
                { key: 'totalPosted', header: 'Posted ₹', align: 'right', render: (r: any) => <span className="font-bold text-emerald-700">₹{Number(r.totalPosted || 0).toFixed(2)}</span> },
                { key: 'totalReversed', header: 'Reversed ₹', align: 'right', render: (r: any) => <span className="font-bold text-red-700">₹{Number(r.totalReversed || 0).toFixed(2)}</span> },
              ]}
              data={summaryReport?.byPeriod ?? []}
              keyExtractor={(r: any) => `${r.financialYear}-${r.periodType}-${r.startDate}`}
              emptyMessage="No period bonus totals yet"
            />
          </ClayCard>

          <ClayCard className="p-4 space-y-3">
            <h3 className="font-bold text-base text-[#211B18]">Center-Wise Bonus Breakdown</h3>
            <ClayTable
              columns={[
                { key: 'centerName', header: 'Center' },
                { key: 'financialYear', header: 'FY' },
                { key: 'schemesCount', header: 'Schemes', align: 'right' },
                { key: 'eligibleAllocationsCount', header: 'Eligible', align: 'right' },
                { key: 'postedAllocationsCount', header: 'Posted', align: 'right' },
                { key: 'failedAllocationsCount', header: 'Failed', align: 'right' },
                { key: 'totalAllocatedAmount', header: 'Allocated ₹', align: 'right', render: (r: any) => `₹${Number(r.totalAllocatedAmount || 0).toFixed(2)}` },
                { key: 'totalPostedAmount', header: 'Posted ₹', align: 'right', render: (r: any) => <span className="font-bold text-emerald-700">₹{Number(r.totalPostedAmount || 0).toFixed(2)}</span> },
                { key: 'totalReversedAmount', header: 'Reversed ₹', align: 'right', render: (r: any) => <span className="font-bold text-red-700">₹{Number(r.totalReversedAmount || 0).toFixed(2)}</span> },
              ]}
              data={summaryReport?.byCenter ?? []}
              keyExtractor={(r: any) => `${r.centerId || 'ALL'}-${r.financialYear}`}
              emptyMessage="No center-wise allocation totals yet"
            />
          </ClayCard>
        </div>
      )}

      {/* MULTI-STEP CREATE / EDIT SCHEME WIZARD MODAL */}
      <ClayModal
        isOpen={wizardOpen}
        onClose={() => {
          setWizardOpen(false)
          resetWizardForm()
        }}
        maxWidth="2xl"
        title={editingSchemeId ? 'Edit Draft / Preview Bonus Scheme' : 'Create Annual Bonus / Incentive Scheme'}
        subtitle={`Step ${wizardStep} of 3 — Deterministic Tier A/B Calculation Wizard`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (wizardStep < 3) {
              setWizardStep((wizardStep + 1) as 2 | 3)
            } else {
              saveSchemeMutation.mutate()
            }
          }}
          className="space-y-4 text-left"
        >
          {/* Stepper Indicator */}
          <div className="flex gap-2 text-xs font-bold">
            {[
              { step: 1, title: '1. Cycle & Scope' },
              { step: 2, title: '2. Eligibility & Data Policy' },
              { step: 3, title: '3. Formula & Cow/Buffalo' },
            ].map((s) => (
              <button
                type="button"
                key={s.step}
                onClick={() => setWizardStep(s.step as 1 | 2 | 3)}
                className={`flex-1 py-2 px-3 rounded-lg border cursor-pointer ${
                  wizardStep === s.step
                    ? 'bg-[#FFF5EE] border-[#FF6A00] text-[#FF6A00]'
                    : 'bg-white border-[#F1E7E0] text-[#817A75]'
                }`}
              >
                {s.title}
              </button>
            ))}
          </div>

          {wizardStep === 1 && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <ClayInput
                  label="Scheme Name"
                  placeholder="e.g. Diwali Producer Bonus FY 2026-27"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
                <ClayInput label="Financial Year" value={fy} onChange={(e) => setFy(e.target.value)} required />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <ClaySelect
                  label="Linked Bonus Cycle"
                  value={periodId}
                  onChange={(e) => {
                    const pid = e.target.value
                    setPeriodId(pid)
                    const matched = periods.find((p) => p.id === pid)
                    if (matched) {
                      setFy(matched.financialYear)
                      setPeriodType(matched.periodType)
                      setStartDate(matched.startDate)
                      setEndDate(matched.endDate)
                    }
                  }}
                  options={[
                    { label: 'Custom Standalone Dates', value: '' },
                    ...periods.filter((p) => p.status === 'OPEN').map((p) => ({ label: `${p.periodCode} (${p.name})`, value: p.id })),
                  ]}
                />
                <ClaySelect
                  label="Scheme Type"
                  value={schemeType}
                  onChange={(e) => setSchemeType(e.target.value as any)}
                  options={[
                    { label: 'ANNUAL_BONUS', value: 'ANNUAL_BONUS' },
                    { label: 'INCENTIVE', value: 'INCENTIVE' },
                    { label: 'FESTIVAL_BONUS', value: 'FESTIVAL_BONUS' },
                    { label: 'QUALITY_INCENTIVE', value: 'QUALITY_INCENTIVE' },
                  ]}
                />
                <ClaySelect
                  label="Center Scope"
                  value={centerId}
                  onChange={(e) => setCenterId(e.target.value)}
                  options={[
                    { label: 'All Dairy Centers', value: '' },
                    ...centers.map((c) => ({ label: `${c.code} - ${c.name}`, value: c.id })),
                  ]}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <ClayInput label="Start Date" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
                <ClayInput label="End Date" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} required />
                <ClaySelect
                  label="Ledger Transaction Type"
                  value={ledgerTxnType}
                  onChange={(e) => setLedgerTxnType(e.target.value as any)}
                  options={[
                    { label: 'CUSTOMER_INCENTIVE_CREDIT', value: 'CUSTOMER_INCENTIVE_CREDIT' },
                    { label: 'ANNUAL_BONUS_CREDIT', value: 'ANNUAL_BONUS_CREDIT' },
                  ]}
                />
              </div>
              <ClayInput
                label="Description / Policy Notes"
                placeholder="Optional scheme rationale for audit trail..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
          )}

          {wizardStep === 2 && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <ClaySelect
                  label="Milk Category Filter"
                  value={catFilter}
                  onChange={(e) => setCatFilter(e.target.value as any)}
                  options={[
                    { label: 'All Milk (Cow + Buffalo)', value: 'ALL' },
                    { label: 'Cow Milk Only', value: 'COW' },
                    { label: 'Buffalo Milk Only', value: 'BUFFALO' },
                  ]}
                />
                <ClaySelect
                  label="Quality Gate Mode"
                  value={qualityGateMode}
                  onChange={(e) => setQualityGateMode(e.target.value as any)}
                  options={[
                    { label: 'Component Only (Base pays, bonus gated)', value: 'COMPONENT_ONLY' },
                    { label: 'Full Scheme Gate (Fail quality = ₹0)', value: 'FULL_SCHEME_GATE' },
                  ]}
                />
                <ClaySelect
                  label="Missing FAT/SNF Policy"
                  value={missingPolicy}
                  onChange={(e) => setMissingPolicy(e.target.value as any)}
                  options={[
                    { label: 'Reject If Quality Required (No 0 sub)', value: 'REJECT_IF_REQUIRED' },
                    { label: 'Require All Measurements Valid', value: 'REQUIRE_ALL_MEASUREMENTS' },
                  ]}
                />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <ClayInput label="Min Liters" type="number" step="0.001" min="0" value={minLiters} onChange={(e) => setMinLiters(e.target.value)} />
                <ClayInput label="Min Days" type="number" min="0" value={minDays} onChange={(e) => setMinDays(e.target.value)} />
                <ClayInput label="Min Pours" type="number" min="0" value={minCount} onChange={(e) => setMinCount(e.target.value)} />
                <ClayInput label="Min Avg FAT %" type="number" step="0.1" value={minFat} onChange={(e) => setMinFat(e.target.value)} />
                <ClayInput label="Min Avg SNF %" type="number" step="0.1" value={minSnf} onChange={(e) => setMinSnf(e.target.value)} />
              </div>
            </div>
          )}

          {wizardStep === 3 && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <ClaySelect
                  label="Calculation Formula Model"
                  value={model}
                  onChange={(e) => setModel(e.target.value as any)}
                  options={[
                    { label: 'FIXED_AMOUNT (Flat/Farmer)', value: 'FIXED_AMOUNT' },
                    { label: 'PER_LITER (Volume Rate + %)', value: 'PER_LITER' },
                    { label: 'QUALITY_BASED (FAT/SNF Tier)', value: 'QUALITY_BASED' },
                    { label: 'HYBRID (Fixed + Vol + Qual + %)', value: 'HYBRID' },
                  ]}
                />
                <ClayInput label="Fixed Amount / Farmer ₹" type="number" step="1" min="0" value={fixedAmt} onChange={(e) => setFixedAmt(e.target.value)} />
                <ClayInput label="Max Bonus Cap / Farmer ₹" type="number" step="1" min="0" placeholder="Optional cap" value={maxBonusCap} onChange={(e) => setMaxBonusCap(e.target.value)} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <ClayInput label="Base Rate / Liter ₹" type="number" step="0.05" min="0" value={ratePerL} onChange={(e) => setRatePerL(e.target.value)} />
                <ClayInput label="Quality Bonus / Liter ₹" type="number" step="0.05" min="0" value={qualRate} onChange={(e) => setQualRate(e.target.value)} />
                <ClayInput label="Milk Value Bonus %" type="number" step="0.1" min="0" value={bonusPct} onChange={(e) => setBonusPct(e.target.value)} />
              </div>
              <div className="p-3 rounded-xl bg-[#FCF8F5] border border-[#F1E7E0] space-y-2">
                <p className="text-xs font-bold text-[#211B18]">Optional Cow / Buffalo Differentiated Rates</p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <ClayInput label="Cow Rate/L ₹" type="number" step="0.05" placeholder="Fallback base" value={cowRate} onChange={(e) => setCowRate(e.target.value)} />
                  <ClayInput label="Buffalo Rate/L ₹" type="number" step="0.05" placeholder="Fallback base" value={buffaloRate} onChange={(e) => setBuffaloRate(e.target.value)} />
                  <ClayInput label="Cow Qual/L ₹" type="number" step="0.05" placeholder="Fallback qual" value={cowQualRate} onChange={(e) => setCowQualRate(e.target.value)} />
                  <ClayInput label="Buffalo Qual/L ₹" type="number" step="0.05" placeholder="Fallback qual" value={buffaloQualRate} onChange={(e) => setBuffaloQualRate(e.target.value)} />
                  <ClayInput label="Cow Min FAT %" type="number" step="0.1" value={cowMinFat} onChange={(e) => setCowMinFat(e.target.value)} />
                  <ClayInput label="Buffalo Min FAT %" type="number" step="0.1" value={buffaloMinFat} onChange={(e) => setBuffaloMinFat(e.target.value)} />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold text-[#211B18] cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoCalculate}
                  onChange={(e) => setAutoCalculate(e.target.checked)}
                  className="accent-[#FF6A00]"
                />
                Calculate farmer allocation preview immediately on save (no ledger postings created yet)
              </label>
            </div>
          )}

          <div className="flex justify-between items-center pt-2 border-t border-[#F1E7E0]">
            <div>
              {wizardStep > 1 && (
                <ClayButton type="button" variant="ghost" onClick={() => setWizardStep((wizardStep - 1) as 1 | 2)}>
                  Back
                </ClayButton>
              )}
            </div>
            <div className="flex gap-2">
              <ClayButton type="button" variant="ghost" onClick={() => setWizardOpen(false)}>
                Cancel
              </ClayButton>
              <ClayButton type="submit" variant="primary" isLoading={saveSchemeMutation.isPending}>
                {wizardStep < 3 ? 'Next Step' : editingSchemeId ? 'Save Changes' : 'Create Scheme'}
              </ClayButton>
            </div>
          </div>
        </form>
      </ClayModal>

      {/* CREATE PERIOD MODAL */}
      <ClayModal isOpen={periodModalOpen} onClose={() => setPeriodModalOpen(false)} title="Create Bonus Cycle Period">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            createPeriodMutation.mutate()
          }}
          className="space-y-3 text-left"
        >
          <ClayInput label="Cycle Name" placeholder="e.g. FY 2026-27 Annual Bonus" value={pName} onChange={(e) => setPName(e.target.value)} required />
          <div className="grid grid-cols-2 gap-3">
            <ClayInput label="Cycle Code (optional)" placeholder="FY2627-BON" value={pCode} onChange={(e) => setPCode(e.target.value)} />
            <ClaySelect
              label="Period Type"
              value={pType}
              onChange={(e) => setPType(e.target.value as any)}
              options={[
                { label: 'ANNUAL', value: 'ANNUAL' },
                { label: 'HALF_YEARLY', value: 'HALF_YEARLY' },
                { label: 'QUARTERLY', value: 'QUARTERLY' },
                { label: 'CUSTOM', value: 'CUSTOM' },
              ]}
            />
          </div>
          <ClayInput label="Financial Year" value={pFy} onChange={(e) => setPFy(e.target.value)} required />
          <div className="grid grid-cols-2 gap-3">
            <ClayInput label="Start Date" type="date" value={pStart} onChange={(e) => setPStart(e.target.value)} required />
            <ClayInput label="End Date" type="date" value={pEnd} onChange={(e) => setPEnd(e.target.value)} required />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <ClayButton type="button" variant="ghost" onClick={() => setPeriodModalOpen(false)}>Cancel</ClayButton>
            <ClayButton type="submit" variant="primary" isLoading={createPeriodMutation.isPending}>Create Period</ClayButton>
          </div>
        </form>
      </ClayModal>

      {/* PERIOD CLOSE / REOPEN MODAL */}
      <ClayModal
        isOpen={Boolean(periodActionTarget)}
        onClose={() => setPeriodActionTarget(null)}
        title={periodActionTarget?.mode === 'CLOSE' ? 'Close Bonus Period' : 'Reopen Closed Bonus Period'}
        subtitle={periodActionTarget?.period.name}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            periodLifecycleMutation.mutate()
          }}
          className="space-y-3 text-left"
        >
          <ClayInput
            label={periodActionTarget?.mode === 'CLOSE' ? 'Closure Notes (optional)' : 'Reopen Audit Reason (min 5 chars)'}
            required={periodActionTarget?.mode === 'REOPEN'}
            value={periodActionText}
            onChange={(e) => setPeriodActionText(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <ClayButton type="button" variant="ghost" onClick={() => setPeriodActionTarget(null)}>Cancel</ClayButton>
            <ClayButton
              type="submit"
              variant={periodActionTarget?.mode === 'REOPEN' ? 'danger' : 'primary'}
              isLoading={periodLifecycleMutation.isPending}
            >
              Confirm
            </ClayButton>
          </div>
        </form>
      </ClayModal>

      {/* WORKFLOW & ADJUSTMENT ACTION MODAL */}
      <ClayModal
        isOpen={Boolean(actionModal)}
        onClose={() => setActionModal(null)}
        title={
          actionModal?.type === 'REVIEW'
            ? 'Submit Scheme Calculation for Checker Review'
            : actionModal?.type === 'APPROVE'
            ? 'Approve Bonus Scheme'
            : actionModal?.type === 'REJECT'
            ? 'Reject Bonus Scheme'
            : actionModal?.type === 'CANCEL'
            ? 'Cancel Bonus Scheme'
            : actionModal?.type === 'REVERSE_SCHEME'
            ? 'Reverse Posted Bonus Scheme'
            : actionModal?.type === 'REVERSE_ALLOC'
            ? `Reverse Posted Allocation — ${actionModal.allocation.customerName}`
            : actionModal?.type === 'ADJUST_ALLOC'
            ? `Manual Override — ${actionModal.allocation.customerName}`
            : ''
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            modalWorkflowMutation.mutate()
          }}
          className="space-y-3 text-left"
        >
          {actionModal?.type === 'ADJUST_ALLOC' && (
            <ClayInput
              label="Adjustment Delta (₹, can be negative)"
              type="number"
              step="0.01"
              value={adjustDelta}
              onChange={(e) => setAdjustDelta(e.target.value)}
              required
            />
          )}
          <ClayInput
            label={
              actionModal?.type === 'REVIEW'
                ? 'Review Notes (optional)'
                : actionModal?.type === 'APPROVE'
                ? 'Checker Approval Notes (optional)'
                : 'Mandatory Audit Reason'
            }
            placeholder="Enter clear auditable reason..."
            required={actionModal?.type !== 'REVIEW' && actionModal?.type !== 'APPROVE'}
            value={actionReasonText}
            onChange={(e) => setActionReasonText(e.target.value)}
          />
          {actionModal?.type === 'APPROVE' && isOwner && (
            <ClayInput
              label="Solo-Owner Maker-Checker Override Reason (if self-approving as sole owner)"
              placeholder="Required (>=5 chars) only when no other checker exists in dairy"
              value={actionOverrideReason}
              onChange={(e) => setActionOverrideReason(e.target.value)}
            />
          )}
          <div className="flex justify-end gap-2 pt-2">
            <ClayButton type="button" variant="ghost" onClick={() => setActionModal(null)}>Cancel</ClayButton>
            <ClayButton
              type="submit"
              variant={
                actionModal?.type === 'REJECT' ||
                actionModal?.type === 'REVERSE_SCHEME' ||
                actionModal?.type === 'REVERSE_ALLOC'
                  ? 'danger'
                  : 'primary'
              }
              isLoading={modalWorkflowMutation.isPending}
            >
              Confirm Action
            </ClayButton>
          </div>
        </form>
      </ClayModal>

      {/* SNAPSHOT REPRODUCIBILITY MODAL */}
      <ClayModal
        isOpen={Boolean(reproModal)}
        onClose={() => setReproModal(null)}
        maxWidth="lg"
        title={`Calculation Snapshot Audit — ${reproModal?.allocation.customerName || ''}`}
        subtitle={`Hash: ${reproModal?.result?.snapshot?.snapshotHash?.slice(0, 16) || '—'}...`}
      >
        {reproModal && (
          <div className="space-y-3 text-xs text-left">
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between">
              <span className="font-bold text-emerald-900">
                Deterministic Verification:{' '}
                {reproModal.result?.matchesSnapshotHash && reproModal.result?.matchesStoredAmount
                  ? 'EXACT MATCH VERIFIED'
                  : 'MISMATCH DETECTED'}
              </span>
              <span className="font-black text-emerald-800">
                Reproduced: ₹{Number(reproModal.result?.reproducedAmount || 0).toFixed(2)}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-[#FCF8F5] border border-[#F1E7E0]">
              <div>
                <p className="text-[#817A75]">Frozen Farmer Snapshot</p>
                <p className="font-bold">{reproModal.result?.snapshot?.customerSnapshot?.fullName}</p>
                <p className="font-mono text-[11px]">{reproModal.result?.snapshot?.customerSnapshot?.farmerCode}</p>
              </div>
              <div>
                <p className="text-[#817A75]">Frozen Center &amp; Phase</p>
                <p className="font-bold">{reproModal.result?.snapshot?.customerSnapshot?.centerName || 'Primary Center'}</p>
                <p className="text-[11px]">Run #{reproModal.result?.snapshot?.calculationRunNo} ({reproModal.result?.snapshot?.snapshotPhase})</p>
              </div>
            </div>
            <div>
              <p className="font-bold text-[#211B18] mb-1">Reproduced Formula Summary</p>
              <p className="p-2.5 rounded-lg bg-white border border-[#F1E7E0] font-mono text-[11px]">
                {reproModal.result?.reproducedFormulaSummary}
              </p>
            </div>
          </div>
        )}
      </ClayModal>
    </div>
  )
}
