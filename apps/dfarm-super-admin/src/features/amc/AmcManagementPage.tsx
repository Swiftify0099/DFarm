import React, { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '@/api/queryKeys'
import { apiClient } from '@/api/client'
import { ClayCard } from '@/components/ui/ClayCard'
import { ClayButton } from '@/components/ui/ClayButton'
import { ClayBadge } from '@/components/ui/ClayBadge'
import { ClayInput } from '@/components/ui/ClayInput'
import { ClaySelect } from '@/components/ui/ClaySelect'
import { ClayModal } from '@/components/ui/ClayModal'
import { ClayTable, type ColumnDef } from '@/components/ui/ClayTable'
import { ClayTextarea } from '@/components/ui/ClayTextarea'
import type { AmcPlan, AmcSubscription, AmcExpiryPolicy, AmcAuditLogEntry, DairyTenant } from '@/types'
import { formatDate } from '@/utils/formatters'
import {
  Plus,
  Search,
  CheckCircle2,
  Building2,
  CreditCard,
  Receipt,
  Settings2,
  PauseCircle,
  PlayCircle,
  XCircle,
  History,
} from 'lucide-react'

const formatIstDate = (): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())

const EXPIRY_POLICY_OPTIONS = [
  { value: 'ALLOW_WITH_WARNING', label: 'Allow With Warning' },
  { value: 'READ_ONLY', label: 'Read-Only Mode' },
  { value: 'BLOCK', label: 'Block Access' },
]

export const AmcManagementPage: React.FC = () => {
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('ALL')

  // Modals state
  const [createPlanModalOpen, setCreatePlanModalOpen] = useState(false)
  const [createSubModalOpen, setCreateSubModalOpen] = useState(false)
  const [verifyTargetSub, setVerifyTargetSub] = useState<AmcSubscription | null>(null)
  const [policyTargetSub, setPolicyTargetSub] = useState<AmcSubscription | null>(null)
  const [suspendTargetSub, setSuspendTargetSub] = useState<AmcSubscription | null>(null)
  const [reactivateTargetSub, setReactivateTargetSub] = useState<AmcSubscription | null>(null)
  const [closeTargetSub, setCloseTargetSub] = useState<AmcSubscription | null>(null)
  const [auditModalOpen, setAuditModalOpen] = useState(false)

  // Plan Form
  const [planName, setPlanName] = useState('')
  const [planDuration, setPlanDuration] = useState('12')
  const [planPrice, setPlanPrice] = useState('49999')
  const [planDesc, setPlanDesc] = useState('')
  const [planGraceDays, setPlanGraceDays] = useState('7')
  const [planWarningDays, setPlanWarningDays] = useState('30')
  const [planCollectionPolicy, setPlanCollectionPolicy] = useState<AmcExpiryPolicy>('ALLOW_WITH_WARNING')
  const [planAdminPolicy, setPlanAdminPolicy] = useState<AmcExpiryPolicy>('READ_ONLY')
  const [amcActionError, setAmcActionError] = useState<string | null>(null)
  const [createPlanError, setCreatePlanError] = useState<{
    message: string
    code?: string
    existingPlanId?: string
    existingPlanName?: string
    isActive?: boolean
  } | null>(null)
  const createPlanSubmittingRef = useRef(false)

  // Subscription Form
  const [subDairyId, setSubDairyId] = useState('')
  const [subPlanId, setSubPlanId] = useState('')
  const [subStartDate, setSubStartDate] = useState(() => formatIstDate())
  const [subActivateImmediately, setSubActivateImmediately] = useState(true)
  const [subPaymentReference, setSubPaymentReference] = useState('')

  useEffect(() => {
    const paramDairyId = searchParams.get('dairyId')
    const paramAction = searchParams.get('action')
    if (paramDairyId) {
      setSubDairyId(paramDairyId)
      if (paramAction === 'assign') {
        setCreateSubModalOpen(true)
      }
      setSearchParams({}, { replace: true })
    }
  }, [searchParams, setSearchParams])

  // Payment Verification Form (never prefill synthetic IDs)
  const [razorpayPaymentId, setRazorpayPaymentId] = useState('')
  const [razorpaySignature, setRazorpaySignature] = useState('')

  // Policy Override / Lifecycle Action Forms
  const [editGraceDays, setEditGraceDays] = useState('7')
  const [editWarningDays, setEditWarningDays] = useState('30')
  const [editCollectionPolicy, setEditCollectionPolicy] = useState<AmcExpiryPolicy>('ALLOW_WITH_WARNING')
  const [editAdminPolicy, setEditAdminPolicy] = useState<AmcExpiryPolicy>('READ_ONLY')
  const [editExpiryDate, setEditExpiryDate] = useState('')
  const [actionReason, setActionReason] = useState('')
  const [reactivateExpiry, setReactivateExpiry] = useState('')

  // Queries
  const { data: plans = [] } = useQuery<AmcPlan[]>({
    queryKey: queryKeys.amc.plans,
    queryFn: () => apiClient.getAmcPlans(),
  })

  const { data: subscriptions = [], isLoading: isSubsLoading } = useQuery<AmcSubscription[]>({
    queryKey: queryKeys.amc.subscriptions(),
    queryFn: () => apiClient.getAmcSubscriptions(),
  })

  const { data: dairies = [] } = useQuery<DairyTenant[]>({
    queryKey: queryKeys.dairies.all,
    queryFn: () => apiClient.getDairies(),
  })

  const { data: amcAuditLogs = [], isLoading: isAuditLoading } = useQuery<AmcAuditLogEntry[]>({
    queryKey: ['superAdminAmcAudit'],
    queryFn: () => apiClient.getAmcAuditLogs(),
    enabled: auditModalOpen,
  })

  // Mutations
  const createPlanMutation = useMutation({
    mutationFn: (payload: {
      name: string
      durationMonths: number
      priceInr: number
      description?: string
      gracePeriodDays: number
      renewalWarningDays: number
      collectionExpiryPolicy: AmcExpiryPolicy
      dairyAdminExpiryPolicy: AmcExpiryPolicy
    }) => apiClient.createAmcPlan(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.amc.plans })
      setCreatePlanModalOpen(false)
      setCreatePlanError(null)
      setPlanName('')
      setPlanDesc('')
    },
    onError: (err: any) => {
      // Preserve entered form values so operator can revise the name or inspect existing plan
      const details = err?.details && typeof err.details === 'object' ? err.details : {}
      setCreatePlanError({
        message: err?.message || 'Failed to create AMC plan',
        code: err?.code,
        existingPlanId: details.existingPlanId,
        existingPlanName: details.existingPlanName,
        isActive: typeof details.isActive === 'boolean' ? details.isActive : undefined,
      })
    },
    onSettled: () => {
      createPlanSubmittingRef.current = false
    },
  })

  const handleCreatePlanSubmit = () => {
    if (createPlanSubmittingRef.current || createPlanMutation.isPending) {
      return
    }
    const trimmedName = planName.trim()
    if (!trimmedName) {
      setCreatePlanError({
        message: 'Plan name is required (leading/trailing spaces are trimmed).',
        code: 'VALIDATION_ERROR',
      })
      return
    }
    const durationNum = Number(planDuration)
    const priceNum = Number(planPrice)
    if (!Number.isFinite(durationNum) || durationNum <= 0) {
      setCreatePlanError({
        message: 'Duration must be a positive number of months.',
        code: 'VALIDATION_ERROR',
      })
      return
    }
    if (planPrice.trim() === '' || !Number.isFinite(priceNum) || priceNum < 0) {
      setCreatePlanError({
        message: 'Price (INR) must be a valid non-negative number.',
        code: 'VALIDATION_ERROR',
      })
      return
    }

    createPlanSubmittingRef.current = true
    setCreatePlanError(null)
    createPlanMutation.mutate({
      name: trimmedName,
      durationMonths: durationNum,
      priceInr: priceNum,
      description: planDesc.trim() || undefined,
      gracePeriodDays: Number(planGraceDays) || 7,
      renewalWarningDays: Number(planWarningDays) || 30,
      collectionExpiryPolicy: planCollectionPolicy,
      dairyAdminExpiryPolicy: planAdminPolicy,
    })
  }

  const createSubMutation = useMutation({
    mutationFn: () => {
      if (!subDairyId || !subPlanId) throw new Error('Dairy and Plan are required')
      return apiClient.createAmcSubscription({
        dairyId: subDairyId,
        planId: subPlanId,
        startDate: subStartDate,
        activateImmediately: subActivateImmediately,
        paymentReference: subPaymentReference.trim() || undefined,
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.amc.subscriptions() })
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.metrics })
      setCreateSubModalOpen(false)
      setSubDairyId('')
      setSubPlanId('')
      setSubPaymentReference('')
      setSubActivateImmediately(true)
    },
    onError: (err: any) => {
      setAmcActionError(err?.message || 'Failed to create AMC subscription')
    },
  })

  const activateManualMutation = useMutation({
    mutationFn: (payload: { subscriptionId: string; paymentReference?: string; reason?: string }) =>
      apiClient.activateAmcSubscription(payload.subscriptionId, {
        paymentReference: payload.paymentReference,
        reason: payload.reason,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.amc.subscriptions() })
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.metrics })
      setVerifyTargetSub(null)
      setRazorpayPaymentId('')
      setRazorpaySignature('')
    },
    onError: (err: any) => {
      setAmcActionError(err?.message || 'Failed to activate AMC subscription')
    },
  })

  const verifyPaymentMutation = useMutation({
    mutationFn: () => {
      if (!verifyTargetSub || !razorpayPaymentId.trim()) {
        throw new Error('Subscription ID and authentic Razorpay Payment ID are required')
      }
      return apiClient.verifyAmcPayment(verifyTargetSub.id, razorpayPaymentId.trim(), razorpaySignature.trim() || undefined)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.amc.subscriptions() })
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.metrics })
      setVerifyTargetSub(null)
      setRazorpayPaymentId('')
      setRazorpaySignature('')
    },
    onError: (err: any) => {
      setAmcActionError(err?.message || 'Payment verification failed')
    },
  })

  const updatePolicyMutation = useMutation({
    mutationFn: () => {
      if (!policyTargetSub) throw new Error('Target subscription required')
      return apiClient.updateAmcSubscriptionPolicy(policyTargetSub.id, {
        gracePeriodDays: Number(editGraceDays),
        renewalWarningDays: Number(editWarningDays),
        collectionExpiryPolicy: editCollectionPolicy,
        dairyAdminExpiryPolicy: editAdminPolicy,
        expiryDate: editExpiryDate || undefined,
        reason: actionReason.trim() || undefined,
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.amc.subscriptions() })
      setPolicyTargetSub(null)
      setActionReason('')
    },
    onError: (err: any) => setAmcActionError(err?.message || 'Failed updating AMC policy'),
  })

  const suspendMutation = useMutation({
    mutationFn: () => {
      if (!suspendTargetSub || actionReason.trim().length < 3) {
        throw new Error('Suspension reason (at least 3 characters) is required')
      }
      return apiClient.suspendAmcSubscription(suspendTargetSub.id, actionReason.trim())
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.amc.subscriptions() })
      setSuspendTargetSub(null)
      setActionReason('')
    },
    onError: (err: any) => setAmcActionError(err?.message || 'Failed suspending AMC contract'),
  })

  const reactivateMutation = useMutation({
    mutationFn: () => {
      if (!reactivateTargetSub) throw new Error('Target subscription required')
      return apiClient.reactivateAmcSubscription(reactivateTargetSub.id, {
        extendExpiryDate: reactivateExpiry || undefined,
        reason: actionReason.trim() || undefined,
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.amc.subscriptions() })
      setReactivateTargetSub(null)
      setActionReason('')
      setReactivateExpiry('')
    },
    onError: (err: any) => setAmcActionError(err?.message || 'Failed reactivating AMC contract'),
  })

  const closeMutation = useMutation({
    mutationFn: () => {
      if (!closeTargetSub || actionReason.trim().length < 3) {
        throw new Error('Closure reason (at least 3 characters) is required')
      }
      return apiClient.closeAmcSubscription(closeTargetSub.id, actionReason.trim())
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.amc.subscriptions() })
      setCloseTargetSub(null)
      setActionReason('')
    },
    onError: (err: any) => setAmcActionError(err?.message || 'Failed closing AMC contract'),
  })

  // Filter subscriptions
  const filteredSubs = subscriptions.filter((sub) => {
    const term = search.toLowerCase()
    const matchesSearch =
      !term ||
      (sub.dairyName && sub.dairyName.toLowerCase().includes(term)) ||
      (sub.dairyCode && sub.dairyCode.toLowerCase().includes(term)) ||
      (sub.planName && sub.planName.toLowerCase().includes(term)) ||
      (sub.razorpayPaymentId && sub.razorpayPaymentId.toLowerCase().includes(term))
    const effStatus = sub.amcLifecycleStatus || sub.status
    const matchesStatus = statusFilter === 'ALL' || sub.status === statusFilter || effStatus === statusFilter
    return matchesSearch && matchesStatus
  })

  // Metric calculation (handles both amountPaid & amount accurately for paid subscriptions)
  const totalActiveSubs = subscriptions.filter((s) => (s.amcLifecycleStatus || s.status) === 'ACTIVE').length
  const expiringSubs = subscriptions.filter((s) =>
    ['RENEWAL_DUE', 'GRACE_PERIOD'].includes(s.amcLifecycleStatus || s.status)
  ).length
  const unpaidSubs = subscriptions.filter((s) => s.paymentStatus === 'UNPAID').length
  const totalValue = subscriptions.reduce((acc, s) => {
    if (s.paymentStatus !== 'PAID') return acc
    return acc + (Number(s.amountPaid ?? s.amount) || 0)
  }, 0)

  const columns: ColumnDef<AmcSubscription>[] = [
    {
      key: 'dairy',
      header: 'Dairy Business',
      render: (s) => {
        const dairy = dairies.find((d) => d.id === s.dairyId)
        return (
          <div className="flex flex-col">
            <span className="font-bold text-sm text-[#211B18] flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-[#FF6A00]" />
              {dairy?.name || s.dairyName || 'Dairy Tenant'}
            </span>
            <span className="text-xs text-[#817A75] font-mono">
              {dairy?.code || s.dairyCode || s.dairyId.slice(0, 8)}
            </span>
          </div>
        )
      },
    },
    {
      key: 'plan',
      header: 'AMC Care Plan',
      render: (s) => {
        const plan = plans.find((p) => p.id === s.planId)
        return (
          <div className="flex flex-col">
            <span className="font-bold text-xs text-[#211B18]">{plan?.name || s.planName || 'Standard Care'}</span>
            <span className="text-[10px] text-[#817A75] font-mono">
              ₹{plan?.priceInr?.toLocaleString('en-IN') || '—'} / {plan?.durationMonths || 12} mo
            </span>
          </div>
        )
      },
    },
    {
      key: 'dates',
      header: 'Coverage Duration',
      render: (s) => (
        <div className="flex flex-col text-xs">
          <span className="text-[#211B18] font-mono">{formatDate(s.startDate)}</span>
          <span className="text-[10px] text-[#817A75]">to {formatDate(s.expiryDate)}</span>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Contract Status / Policy',
      render: (s) => {
        const effStatus = s.amcLifecycleStatus || s.status
        return (
          <div className="space-y-1">
            <ClayBadge
              variant={
                effStatus === 'ACTIVE'
                  ? 'active'
                  : effStatus === 'RENEWAL_DUE' || effStatus === 'GRACE_PERIOD'
                  ? 'warning'
                  : effStatus === 'EXPIRED' || effStatus === 'SUSPENDED' || effStatus === 'CANCELLED'
                  ? 'suspended'
                  : 'draft_onboarding'
              }
              label={effStatus.replace(/_/g, ' ')}
            />
            <p className="text-[10px] text-[#817A75]">
              Grace: {s.gracePeriodDays ?? 7}d • Kiosk: {s.collectionExpiryPolicy || 'ALLOW_WITH_WARNING'}
            </p>
          </div>
        )
      },
    },
    {
      key: 'payment',
      header: 'Billing Status',
      render: (s) => (
        <div className="flex flex-col">
          <span
            className={`font-bold text-xs ${
              s.paymentStatus === 'PAID' ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            {s.paymentStatus === 'PAID' ? '✓ PAID' : '⏳ UNPAID'}
          </span>
          {(s.amountPaid != null || s.amount != null) && (
            <span className="text-[10px] font-mono text-[#211B18]">
              ₹{Number(s.amountPaid ?? s.amount).toLocaleString('en-IN')}
            </span>
          )}
          {s.razorpayPaymentId && (
            <span className="text-[10px] font-mono text-[#817A75] truncate max-w-[120px]">
              {s.razorpayPaymentId}
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Lifecycle & Policy Actions',
      align: 'right',
      render: (s) => {
        const effStatus = s.amcLifecycleStatus || s.status
        return (
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {s.paymentStatus === 'UNPAID' || effStatus === 'PENDING_PAYMENT' ? (
              <div className="flex items-center gap-1">
                <ClayButton
                  variant="primary"
                  size="sm"
                  leftIcon={<PlayCircle className="w-3.5 h-3.5" />}
                  disabled={activateManualMutation.isPending}
                  onClick={() =>
                    activateManualMutation.mutate({
                      subscriptionId: s.id,
                      reason: 'Direct activation by Super Admin',
                    })
                  }
                >
                  Activate Now
                </ClayButton>
                <ClayButton
                  variant="outline"
                  size="sm"
                  leftIcon={<CreditCard className="w-3.5 h-3.5" />}
                  onClick={() => {
                    setVerifyTargetSub(s)
                    setRazorpayPaymentId('')
                    setRazorpaySignature('')
                  }}
                >
                  Verify Payment
                </ClayButton>
              </div>
            ) : (
              <span className="text-[11px] font-bold text-emerald-700 flex items-center gap-1 mr-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Verified
              </span>
            )}
            <ClayButton
              variant="outline"
              size="sm"
              leftIcon={<Settings2 className="w-3.5 h-3.5" />}
              onClick={() => {
                setPolicyTargetSub(s)
                setEditGraceDays(String(s.gracePeriodDays ?? 7))
                setEditWarningDays(String(s.renewalWarningDays ?? 30))
                setEditCollectionPolicy(s.collectionExpiryPolicy || 'ALLOW_WITH_WARNING')
                setEditAdminPolicy(s.dairyAdminExpiryPolicy || 'READ_ONLY')
                setEditExpiryDate(s.expiryDate ? s.expiryDate.slice(0, 10) : '')
                setActionReason('')
              }}
            >
              Policy
            </ClayButton>
            {effStatus !== 'SUSPENDED' && effStatus !== 'CANCELLED' && (
              <ClayButton
                variant="ghost"
                size="sm"
                className="text-amber-700 hover:bg-amber-50"
                leftIcon={<PauseCircle className="w-3.5 h-3.5" />}
                onClick={() => {
                  setSuspendTargetSub(s)
                  setActionReason('')
                }}
              >
                Suspend
              </ClayButton>
            )}
            {(effStatus === 'SUSPENDED' || effStatus === 'EXPIRED' || effStatus === 'GRACE_PERIOD') && (
              <ClayButton
                variant="outline"
                size="sm"
                className="text-emerald-700 border-emerald-200"
                leftIcon={<PlayCircle className="w-3.5 h-3.5" />}
                onClick={() => {
                  setReactivateTargetSub(s)
                  setReactivateExpiry('')
                  setActionReason('')
                }}
              >
                Reactivate
              </ClayButton>
            )}
            {effStatus !== 'CANCELLED' && (
              <ClayButton
                variant="ghost"
                size="sm"
                className="text-rose-700 hover:bg-rose-50"
                leftIcon={<XCircle className="w-3.5 h-3.5" />}
                onClick={() => {
                  setCloseTargetSub(s)
                  setActionReason('')
                }}
              >
                Close
              </ClayButton>
            )}
          </div>
        )
      },
    },
  ]

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-black text-[#211B18] tracking-tight">
              AMC & Service Management
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#FFE9DC] text-[#FF6A00] border border-[#FDBA74]/50">
              Control-Plane
            </span>
          </div>
          <p className="text-xs text-[#817A75] mt-0.5">
            Annual maintenance contracts, plan catalog, and hardware service coverage.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <ClayButton
            variant="outline"
            leftIcon={<History className="w-4 h-4" />}
            onClick={() => setAuditModalOpen(true)}
          >
            AMC Audit
          </ClayButton>
          <ClayButton
            variant="outline"
            leftIcon={<Plus className="w-4 h-4" />}
            onClick={() => {
              setCreatePlanError(null)
              setAmcActionError(null)
              setCreatePlanModalOpen(true)
            }}
          >
            New Plan
          </ClayButton>
          <ClayButton
            variant="primary"
            leftIcon={<Plus className="w-4 h-4" />}
            onClick={() => {
              setCreateSubModalOpen(true)
              if (dairies[0]) setSubDairyId(dairies[0].id)
              if (plans[0]) setSubPlanId(plans[0].id)
            }}
          >
            Assign AMC
          </ClayButton>
        </div>
      </div>

      {/* Razorpay Strict Boundary Banner */}
      {amcActionError && (
        <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center justify-between gap-2" role="alert">
          <span>{amcActionError}</span>
          <button type="button" onClick={() => setAmcActionError(null)} className="font-bold underline cursor-pointer">Dismiss</button>
        </div>
      )}
      <ClayCard variant="peach" className="space-y-2.5">
        <div className="flex items-center gap-2 text-[#FF6A00] font-bold text-sm">
          <Receipt className="w-5 h-5 shrink-0" />
          <span>Payment Gateway Boundary: SaaS & Hardware Care Billing Only</span>
        </div>
        <p className="text-xs text-[#817A75] leading-relaxed">
          Razorpay integration is strictly scoped to <strong>Platform SaaS Subscriptions and Annual Maintenance Contracts (AMC)</strong>. Razorpay is <strong>strictly prohibited</strong> from being invoked in milk procurement intake, farmer payouts, or tenant ledger settlements.
        </p>
      </ClayCard>

      {/* Metrics Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <ClayCard variant="default" className="p-4 space-y-1">
          <span className="text-[11px] font-bold text-[#817A75] uppercase">Active Subscriptions</span>
          <div className="text-2xl font-black text-emerald-700 font-mono">{totalActiveSubs}</div>
          <span className="text-[10px] text-emerald-600 font-semibold">Under active care</span>
        </ClayCard>
        <ClayCard variant="default" className="p-4 space-y-1">
          <span className="text-[11px] font-bold text-[#817A75] uppercase">Expiring in 30 Days</span>
          <div className="text-2xl font-black text-amber-700 font-mono">{expiringSubs}</div>
          <span className="text-[10px] text-amber-600 font-semibold">Renewal due</span>
        </ClayCard>
        <ClayCard variant="default" className="p-4 space-y-1">
          <span className="text-[11px] font-bold text-[#817A75] uppercase">Pending Payments</span>
          <div className="text-2xl font-black text-[#FF6A00] font-mono">{unpaidSubs}</div>
          <span className="text-[10px] text-[#817A75]">Awaiting confirmation</span>
        </ClayCard>
        <ClayCard variant="default" className="p-4 space-y-1">
          <span className="text-[11px] font-bold text-[#817A75] uppercase">Total Realized Revenue</span>
          <div className="text-2xl font-black text-[#211B18] font-mono">
            ₹{totalValue.toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-[#817A75]">Verified AMC receipts</span>
        </ClayCard>
      </div>

      {/* Available Plans Catalog Cards */}
      <div className="space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-[#817A75]">
          Active AMC Plans Catalog ({plans.length})
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {plans.map((p) => (
            <ClayCard key={p.id} variant="default" className="p-4 space-y-2 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-sm text-[#211B18]">{p.name}</h4>
                  <ClayBadge variant="active" label="Catalog" />
                </div>
                <div className="text-lg font-black text-emerald-700 font-mono mt-1">
                  ₹{Number(p.priceInr).toLocaleString('en-IN')}
                  <span className="text-xs font-normal text-[#817A75]"> / {p.durationMonths} Months</span>
                </div>
                {p.description && (
                  <p className="text-xs text-[#817A75] mt-1.5 line-clamp-2">{p.description}</p>
                )}
              </div>
            </ClayCard>
          ))}
        </div>
      </div>

      {/* Search and Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex-1">
          <ClayInput
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search subscriptions by Dairy name, code, or payment ID..."
            leftIcon={<Search className="w-4 h-4 text-[#817A75]" />}
          />
        </div>
        <div className="w-full sm:w-48">
          <ClaySelect
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={[
              { value: 'ALL', label: 'All Statuses' },
              { value: 'ACTIVE', label: 'Active' },
              { value: 'PENDING_PAYMENT', label: 'Pending Payment' },
              { value: 'RENEWAL_DUE', label: 'Renewal Due' },
              { value: 'GRACE_PERIOD', label: 'Grace Period' },
              { value: 'EXPIRED', label: 'Expired' },
              { value: 'SUSPENDED', label: 'Suspended' },
              { value: 'CANCELLED', label: 'Closed / Cancelled' },
            ]}
          />
        </div>
      </div>

      {/* Subscriptions Table */}
      <ClayTable
        columns={columns}
        data={filteredSubs}
        keyExtractor={(item) => item.id}
        isLoading={isSubsLoading}
        emptyMessage="No AMC subscriptions found matching criteria."
      />

      {/* Modal: Create Plan */}
      <ClayModal
        isOpen={createPlanModalOpen}
        onClose={() => {
          setCreatePlanModalOpen(false)
          setCreatePlanError(null)
        }}
        title="Create Standard AMC Plan"
        subtitle="Add a new maintenance tier to the central platform catalog."
        size="md"
        footer={
          <div className="flex justify-end gap-2 w-full">
            <ClayButton
              variant="ghost"
              onClick={() => {
                setCreatePlanModalOpen(false)
                setCreatePlanError(null)
              }}
            >
              Cancel
            </ClayButton>
            <ClayButton
              variant="primary"
              disabled={createPlanMutation.isPending || !planName.trim() || planPrice.trim() === ''}
              onClick={handleCreatePlanSubmit}
            >
              {createPlanMutation.isPending ? 'Saving...' : 'Save Plan'}
            </ClayButton>
          </div>
        }
      >
        <div className="space-y-4">
          {createPlanError && (
            <div
              role="alert"
              data-testid="create-plan-error-banner"
              className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs space-y-1.5"
            >
              <p className="font-bold">{createPlanError.message}</p>
              {createPlanError.existingPlanId && (
                <p className="text-[11px] text-rose-800 font-mono">
                  Existing plan: {createPlanError.existingPlanName || planName.trim()} • Status:{' '}
                  {createPlanError.isActive === false ? 'Inactive' : 'Active'} • ID: {createPlanError.existingPlanId}
                </p>
              )}
              {createPlanError.isActive === false && (
                <p className="text-[11px] text-rose-800">
                  An inactive AMC plan already uses this name. Choose a distinct name rather than creating a duplicate.
                </p>
              )}
            </div>
          )}
          <ClayInput
            label="Plan Name *"
            placeholder="e.g. Enterprise Platinum AMC 2026"
            value={planName}
            onChange={(e) => {
              setPlanName(e.target.value)
              if (createPlanError) setCreatePlanError(null)
            }}
          />
          <div className="grid grid-cols-2 gap-3">
            <ClayInput
              type="number"
              label="Duration (Months) *"
              value={planDuration}
              onChange={(e) => setPlanDuration(e.target.value)}
            />
            <ClayInput
              type="number"
              label="Price (INR) *"
              value={planPrice}
              onChange={(e) => setPlanPrice(e.target.value)}
            />
          </div>
          <ClayTextarea
            label="Plan Coverage Description"
            placeholder="Includes sensor recalibration, on-site repairs, and parts replacement..."
            value={planDesc}
            onChange={(e) => setPlanDesc(e.target.value)}
          />
          <div className="grid grid-cols-2 gap-3">
            <ClayInput type="number" label="Grace Period (Days)" value={planGraceDays} onChange={(e) => setPlanGraceDays(e.target.value)} />
            <ClayInput type="number" label="Renewal Warning (Days)" value={planWarningDays} onChange={(e) => setPlanWarningDays(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <ClaySelect label="Collection Expiry Policy" value={planCollectionPolicy} onChange={(e) => setPlanCollectionPolicy(e.target.value as AmcExpiryPolicy)} options={EXPIRY_POLICY_OPTIONS} />
            <ClaySelect label="Dairy Admin Expiry Policy" value={planAdminPolicy} onChange={(e) => setPlanAdminPolicy(e.target.value as AmcExpiryPolicy)} options={EXPIRY_POLICY_OPTIONS} />
          </div>
        </div>
      </ClayModal>

      {/* Modal: Create Subscription */}
      <ClayModal
        isOpen={createSubModalOpen}
        onClose={() => setCreateSubModalOpen(false)}
        title="Assign AMC Contract to Dairy"
        subtitle="Select the Dairy business and maintenance plan."
        size="md"
        footer={
          <div className="flex justify-end gap-2 w-full">
            <ClayButton variant="ghost" onClick={() => setCreateSubModalOpen(false)}>
              Cancel
            </ClayButton>
            <ClayButton
              variant="primary"
              disabled={createSubMutation.isPending || !subDairyId || !subPlanId}
              onClick={() => createSubMutation.mutate()}
            >
              {createSubMutation.isPending ? 'Assigning...' : 'Assign Subscription'}
            </ClayButton>
          </div>
        }
      >
        <div className="space-y-4">
          <ClaySelect
            label="Target Dairy Tenant *"
            value={subDairyId}
            onChange={(e) => setSubDairyId(e.target.value)}
            options={dairies.map((d) => ({
              value: d.id,
              label: `${d.name} (${d.code})`,
            }))}
          />
          <ClaySelect
            label="Selected AMC Plan *"
            value={subPlanId}
            onChange={(e) => setSubPlanId(e.target.value)}
            options={plans.map((p) => ({
              value: p.id,
              label: `${p.name} — ₹${Number(p.priceInr).toLocaleString('en-IN')} (${p.durationMonths}m)`,
            }))}
          />
          <ClayInput
            type="date"
            label="Coverage Start Date *"
            value={subStartDate}
            onChange={(e) => setSubStartDate(e.target.value)}
          />
          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#FFF5EE] border border-[#FFE9DC] text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={subActivateImmediately}
              onChange={(e) => setSubActivateImmediately(e.target.checked)}
              className="mt-0.5 rounded border-[#F1E7E0] text-[#FF6A00]"
            />
            <div>
              <span className="font-bold text-[#211B18] block">Activate AMC immediately</span>
              <span className="text-[11px] text-[#817A75]">
                Marks contract as ACTIVE & PAID right away (recommended for bank transfer, cash, or onboarding activation).
              </span>
            </div>
          </label>
          {subActivateImmediately && (
            <ClayInput
              label="Payment / Invoice Reference (Optional)"
              placeholder="e.g. NEFT-123456 or INV-2026-001"
              value={subPaymentReference}
              onChange={(e) => setSubPaymentReference(e.target.value)}
            />
          )}
        </div>
      </ClayModal>

      {/* Modal: Verify Payment */}
      <ClayModal
        isOpen={!!verifyTargetSub}
        onClose={() => setVerifyTargetSub(null)}
        title="Verify Razorpay Payment or Activate Manually"
        subtitle="Confirm Razorpay receipt (HMAC) or approve direct/offline payment."
        size="md"
        footer={
          <div className="flex flex-wrap justify-end gap-2 w-full">
            <ClayButton variant="ghost" onClick={() => setVerifyTargetSub(null)}>
              Cancel
            </ClayButton>
            <ClayButton
              variant="outline"
              disabled={activateManualMutation.isPending || verifyPaymentMutation.isPending}
              onClick={() => {
                if (!verifyTargetSub) return
                activateManualMutation.mutate({
                  subscriptionId: verifyTargetSub.id,
                  paymentReference: razorpayPaymentId.trim() || undefined,
                  reason: 'Manual payment confirmation by Super Admin',
                })
              }}
            >
              {activateManualMutation.isPending ? 'Activating...' : 'Activate Directly (Offline/Manual)'}
            </ClayButton>
            <ClayButton
              variant="primary"
              disabled={verifyPaymentMutation.isPending || activateManualMutation.isPending || !razorpayPaymentId || !razorpaySignature}
              onClick={() => verifyPaymentMutation.mutate()}
            >
              {verifyPaymentMutation.isPending ? 'Verifying...' : 'Verify Razorpay HMAC'}
            </ClayButton>
          </div>
        }
      >
        <div className="space-y-4">
          <ClayInput
            label="Payment / Transaction Reference ID"
            placeholder="pay_... or offline UTR/receipt ref"
            value={razorpayPaymentId}
            onChange={(e) => setRazorpayPaymentId(e.target.value)}
          />
          <ClayInput
            label="Razorpay Signature (Required for Razorpay HMAC)"
            placeholder="HMAC-SHA256 signature token"
            value={razorpaySignature}
            onChange={(e) => setRazorpaySignature(e.target.value)}
          />
          <div className="p-3 rounded-xl bg-[#FAF6F3] border border-[#F1E7E0] text-xs text-[#817A75]">
            Activating immediately transitions this subscription to <strong>ACTIVE</strong> status across Dairy Admin and Collection terminals.
          </div>
        </div>
      </ClayModal>

      {/* Modal: Edit AMC Policy / Grace / Expiry */}
      <ClayModal
        isOpen={!!policyTargetSub}
        onClose={() => setPolicyTargetSub(null)}
        title="Configure Subscription Grace & Expiry Policy"
        subtitle={`Dairy: ${policyTargetSub?.dairyName || policyTargetSub?.dairyId}`}
        size="md"
        footer={
          <div className="flex justify-end gap-2 w-full">
            <ClayButton variant="ghost" onClick={() => setPolicyTargetSub(null)}>Cancel</ClayButton>
            <ClayButton variant="primary" isLoading={updatePolicyMutation.isPending} onClick={() => updatePolicyMutation.mutate()}>
              Save Policy Overrides
            </ClayButton>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <ClayInput type="number" label="Grace Period (Days)" value={editGraceDays} onChange={(e) => setEditGraceDays(e.target.value)} />
            <ClayInput type="number" label="Renewal Warning (Days)" value={editWarningDays} onChange={(e) => setEditWarningDays(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <ClaySelect label="Collection App On Expiry" value={editCollectionPolicy} onChange={(e) => setEditCollectionPolicy(e.target.value as AmcExpiryPolicy)} options={EXPIRY_POLICY_OPTIONS} />
            <ClaySelect label="Dairy Admin On Expiry" value={editAdminPolicy} onChange={(e) => setEditAdminPolicy(e.target.value as AmcExpiryPolicy)} options={EXPIRY_POLICY_OPTIONS} />
          </div>
          <ClayInput type="date" label="Override Expiry Date" value={editExpiryDate} onChange={(e) => setEditExpiryDate(e.target.value)} />
          <ClayInput label="Audit Reason" placeholder="e.g. Approved 14-day extension by finance" value={actionReason} onChange={(e) => setActionReason(e.target.value)} />
        </div>
      </ClayModal>

      {/* Modal: Suspend AMC */}
      <ClayModal
        isOpen={!!suspendTargetSub}
        onClose={() => setSuspendTargetSub(null)}
        title="Suspend AMC Subscription"
        subtitle="Suspending immediately isolates the dairy according to policy without erasing historical data"
        size="md"
        footer={
          <div className="flex justify-end gap-2 w-full">
            <ClayButton variant="ghost" onClick={() => setSuspendTargetSub(null)}>Cancel</ClayButton>
            <ClayButton variant="primary" disabled={suspendMutation.isPending || actionReason.trim().length < 3} onClick={() => suspendMutation.mutate()}>
              Confirm Suspension
            </ClayButton>
          </div>
        }
      >
        <div className="space-y-4">
          <ClayTextarea label="Mandatory Suspension Reason *" placeholder="e.g. Non-payment after grace window elapsed" value={actionReason} onChange={(e) => setActionReason(e.target.value)} />
        </div>
      </ClayModal>

      {/* Modal: Reactivate AMC */}
      <ClayModal
        isOpen={!!reactivateTargetSub}
        onClose={() => setReactivateTargetSub(null)}
        title="Reactivate AMC Subscription"
        subtitle="Restore AMC operational entitlement cleanly"
        size="md"
        footer={
          <div className="flex justify-end gap-2 w-full">
            <ClayButton variant="ghost" onClick={() => setReactivateTargetSub(null)}>Cancel</ClayButton>
            <ClayButton variant="primary" isLoading={reactivateMutation.isPending} onClick={() => reactivateMutation.mutate()}>
              Reactivate Contract
            </ClayButton>
          </div>
        }
      >
        <div className="space-y-4">
          <ClayInput type="date" label="New / Extended Expiry Date (Optional)" value={reactivateExpiry} onChange={(e) => setReactivateExpiry(e.target.value)} />
          <ClayInput label="Audit Reason" placeholder="e.g. Renewal settlement verified" value={actionReason} onChange={(e) => setActionReason(e.target.value)} />
        </div>
      </ClayModal>

      {/* Modal: Close / Cancel AMC */}
      <ClayModal
        isOpen={!!closeTargetSub}
        onClose={() => setCloseTargetSub(null)}
        title="Close / Terminate AMC Subscription"
        subtitle="Permanently close this contract record with audit log"
        size="md"
        footer={
          <div className="flex justify-end gap-2 w-full">
            <ClayButton variant="ghost" onClick={() => setCloseTargetSub(null)}>Cancel</ClayButton>
            <ClayButton variant="primary" disabled={closeMutation.isPending || actionReason.trim().length < 3} onClick={() => closeMutation.mutate()}>
              Confirm Close Contract
            </ClayButton>
          </div>
        }
      >
        <div className="space-y-4">
          <ClayTextarea label="Mandatory Closure Reason *" placeholder="e.g. Replaced by upgraded plan / contract ended" value={actionReason} onChange={(e) => setActionReason(e.target.value)} />
        </div>
      </ClayModal>

      {/* Modal: AMC Policy & Lifecycle Audit Trail */}
      <ClayModal
        isOpen={auditModalOpen}
        onClose={() => setAuditModalOpen(false)}
        title="AMC Lifecycle & Policy Audit Trail"
        subtitle="Immutable record of AMC creations, grace policy updates, suspensions, and closures"
        size="lg"
      >
        <div className="space-y-2 max-h-96 overflow-y-auto text-xs">
          {isAuditLoading ? (
            <p className="text-[#817A75]">Loading AMC audit logs...</p>
          ) : amcAuditLogs.length === 0 ? (
            <p className="text-[#817A75]">No AMC lifecycle audit events recorded yet.</p>
          ) : (
            amcAuditLogs.map((log: any) => {
              const subId = log.subscriptionId ?? log.subscription_id ?? '—'
              const actorId = log.actorId ?? log.actor_id ?? 'System'
              const createdAt = log.createdAt ?? log.created_at
              const parsedDate = createdAt ? new Date(createdAt) : null
              const formattedDate =
                parsedDate && !Number.isNaN(parsedDate.getTime())
                  ? parsedDate.toLocaleString()
                  : '—'
              return (
                <div key={log.id} className="p-3 rounded-xl bg-[#FAF6F3] border border-[#F1E7E0] flex items-start justify-between gap-2">
                  <div>
                    <span className="font-mono font-bold text-[#FF6A00]">{log.action}</span>
                    {log.reason && <p className="text-[#211B18] mt-0.5">{log.reason}</p>}
                    <p className="text-[10px] text-[#817A75] font-mono mt-0.5">
                      Sub: {subId} • Actor: {actorId}
                    </p>
                  </div>
                  <span className="font-mono text-[10px] text-[#817A75] shrink-0">
                    {formattedDate}
                  </span>
                </div>
              )
            })
          )}
        </div>
      </ClayModal>
    </div>
  )
}
export default AmcManagementPage
