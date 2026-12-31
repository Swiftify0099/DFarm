import React, { useEffect, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@/api'
import { useAuth, formatDateInTz } from '@/context/AuthContext'
import {
  ClayCard,
  ClayBadge,
  ClayButton,
  ClayInput,
  ClaySelect,
  ClayAlert,
} from '@/components/ui'
import { DfarmLogo, CowVisual, BuffaloVisual } from '@/assets/illustrations'
// Shared pricing rules belong to each category's active approved Rate Chart (global config controls capture only)
import { Building2, Phone, Mail, ShieldCheck, Calendar, Sliders, DollarSign, Save, CheckCircle2 } from 'lucide-react'

const TIMEZONE_OPTIONS = [
  { label: 'India Standard Time (Asia/Kolkata)', value: 'Asia/Kolkata' },
  { label: 'Nepal Time (Asia/Kathmandu)', value: 'Asia/Kathmandu' },
  { label: 'Sri Lanka Time (Asia/Colombo)', value: 'Asia/Colombo' },
  { label: 'UTC (Coordinated Universal Time)', value: 'UTC' },
]

export const DairyProfilePage: React.FC = () => {
  const queryClient = useQueryClient()
  const { user, amcEntitlement, timezone, refreshSession, setLiveAmcEntitlement } = useAuth()
  const dairyId = user?.dairyId || ''

  const [activeTab, setActiveTab] = useState<'PROFILE' | 'SNF' | 'SALES_RATES' | 'MEASUREMENTS'>(() => {
    if (typeof window === 'undefined') return 'PROFILE'
    const rawTab = new URLSearchParams(window.location.search).get('tab')?.toUpperCase()
    if (rawTab === 'SNF' || rawTab === 'SALES_RATES' || rawTab === 'MEASUREMENTS') {
      return rawTab
    }
    return 'PROFILE'
  })
  const [notice, setNotice] = useState<{ type: 'success' | 'warning' | 'danger'; message: string; actionHref?: string; actionLabel?: string } | null>(null)
  const [selectedMcCenterId, setSelectedMcCenterId] = useState<string>(() => {
    if (typeof window === 'undefined') return ''
    return new URLSearchParams(window.location.search).get('centerId')?.trim() || ''
  })
  const [mcDraft, setMcDraft] = useState<{
    fatEnabled: boolean
    fatRequired: boolean
    fatUsedForRate: boolean
    snfEnabled: boolean
    snfRequired: boolean
    snfUsedForRate: boolean
    degreeEnabled: boolean
    degreeRequired: boolean
    degreeUsedForRate: boolean
    morningShiftStartHour: number
    morningShiftEndHour: number
    eveningShiftStartHour: number
    eveningShiftEndHour: number
    fatMin?: number | null
    fatMax?: number | null
    snfMin?: number | null
    snfMax?: number | null
    degreeMin?: number | null
    degreeMax?: number | null
  } | null>(null)

  const { data: centers = [] } = useQuery({
    queryKey: ['centers'],
    enabled: Boolean(dairyId),
    queryFn: api.centers.getAll,
  })

  const { data: measurementResp } = useQuery({
    queryKey: ['dairyProfileMeasurementConfig', dairyId, selectedMcCenterId || 'ORG_WIDE'],
    enabled: Boolean(dairyId),
    queryFn: () => api.measurementConfig.get(dairyId, selectedMcCenterId || null),
  })

  const activeMc = mcDraft || measurementResp?.data?.activeConfig || {
    fatEnabled: true,
    fatRequired: true,
    fatUsedForRate: true,
    snfEnabled: true,
    snfRequired: true,
    snfUsedForRate: true,
    degreeEnabled: false,
    degreeRequired: false,
    degreeUsedForRate: false,
    morningShiftStartHour: 5,
    morningShiftEndHour: 12,
    eveningShiftStartHour: 16,
    eveningShiftEndHour: 23,
  }

  const captureSummary = [
    'Fat (Compulsory)',
    activeMc.snfEnabled ? (activeMc.snfRequired ? 'SNF (Req)' : 'SNF (Opt)') : 'SNF Off',
    activeMc.degreeEnabled ? (activeMc.degreeRequired ? 'CLR (Req)' : 'CLR (Opt)') : 'CLR Off',
  ].join(' • ')

  const updateMeasurementMutation = useMutation({
    mutationFn: () => {
      if (!dairyId) throw new Error('Dairy ID required')
      return api.measurementConfig.update(dairyId, {
        centerId: selectedMcCenterId || null,
        fatEnabled: true,
        fatRequired: true,
        fatUsedForRate: true,
        snfEnabled: activeMc.snfEnabled,
        snfRequired: activeMc.snfEnabled ? activeMc.snfRequired : false,
        snfUsedForRate: activeMc.snfEnabled,
        degreeEnabled: activeMc.degreeEnabled,
        degreeRequired: activeMc.degreeEnabled ? activeMc.degreeRequired : false,
        degreeUsedForRate: activeMc.degreeEnabled,
        morningShiftStartHour: Number(activeMc.morningShiftStartHour),
        morningShiftEndHour: Number(activeMc.morningShiftEndHour),
        eveningShiftStartHour: Number(activeMc.eveningShiftStartHour ?? 16),
        eveningShiftEndHour: Number(activeMc.eveningShiftEndHour ?? 23),
        fatMin: activeMc.fatMin != null && String(activeMc.fatMin) !== '' ? Number(activeMc.fatMin) : null,
        fatMax: activeMc.fatMax != null && String(activeMc.fatMax) !== '' ? Number(activeMc.fatMax) : null,
        snfMin: activeMc.snfMin != null && String(activeMc.snfMin) !== '' ? Number(activeMc.snfMin) : null,
        snfMax: activeMc.snfMax != null && String(activeMc.snfMax) !== '' ? Number(activeMc.snfMax) : null,
        degreeMin: activeMc.degreeMin != null && String(activeMc.degreeMin) !== '' ? Number(activeMc.degreeMin) : 15,
        degreeMax: activeMc.degreeMax != null && String(activeMc.degreeMax) !== '' ? Number(activeMc.degreeMax) : 45,
      })
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['dairyProfileMeasurementConfig'] })
      queryClient.invalidateQueries({ queryKey: ['rateChartMeasurementConfig'] })
      queryClient.invalidateQueries({ queryKey: ['dairyMeasurementConfig'] })
      queryClient.invalidateQueries({ queryKey: ['rateCharts'] })
      setMcDraft(null)
      const scopeLabel = selectedMcCenterId
        ? centers.find((c) => c.id === selectedMcCenterId)?.name || 'Selected Center'
        : 'Organization-Wide'
      const conflicts = Array.isArray(res?.conflictingCharts)
        ? res.conflictingCharts
        : Array.isArray(res?.mismatchedCharts)
        ? res.mismatchedCharts
        : []
      if (conflicts.length > 0) {
        const summary = conflicts
          .map((m) => `${m.milkCategory} "${m.name}" (${m.chartAxesMode || 'UNCONFIGURED'})`)
          .join(', ')
        setNotice({
          type: 'warning',
          message: `Saved measurement & shift configuration v${res.data?.versionNumber || ''} (${scopeLabel}). Configuration conflict (RATE_CHART_REQUIRES_DISABLED_MEASUREMENT): active rate chart(s) require a disabled capture field — ${summary}. Enable that capture field or publish compatible category rate charts before collecting.`,
          actionHref: '/rate-charts',
          actionLabel: 'Fix in Rate Charts',
        })
      } else {
        setNotice({
          type: 'success',
          message: `Saved measurement capture & shift configuration v${res.data?.versionNumber || ''} (${scopeLabel}; ${captureSummary}). Each category rate chart governs its own pricing axes.`,
        })
      }
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Failed updating measurement configuration' }),
  })

  const { data: liveProfile } = useQuery({
    queryKey: ['dairyProfileConfig', dairyId],
    queryFn: () => api.dairyConfig.getProfile(dairyId),
    enabled: Boolean(dairyId),
  })

  const { data: liveEntitlement } = useQuery({
    queryKey: ['dairyAmcEntitlement', dairyId],
    queryFn: () => api.dairyConfig.getEntitlement(dairyId),
    enabled: Boolean(dairyId),
  })

  const { data: storeAccess } = useQuery({
    queryKey: ['dairyStoreAccess', dairyId],
    queryFn: () => api.dairyStore.getAccess(),
    enabled: Boolean(dairyId),
  })

  useEffect(() => {
    if (liveEntitlement) {
      setLiveAmcEntitlement(liveEntitlement)
    }
  }, [liveEntitlement, setLiveAmcEntitlement])

  const { data: snfData } = useQuery({
    queryKey: ['dairySnfFormula', dairyId],
    queryFn: () => api.snfFormula.get(true),
    enabled: Boolean(dairyId),
  })

  const { data: salesRatesData } = useQuery({
    queryKey: ['dairySalesRates', dairyId],
    queryFn: () => api.sales.getRates(true),
    enabled: Boolean(dairyId),
  })

  // Profile / Timezone Draft Overrides (derived from server profile until edited)
  const [dairyNameDraft, setDairyNameDraft] = useState<string | null>(null)
  const [phoneDraft, setPhoneDraft] = useState<string | null>(null)
  const [emailDraft, setEmailDraft] = useState<string | null>(null)
  const [tzDraft, setTzDraft] = useState<string | null>(null)

  const dairyNameInput = dairyNameDraft ?? liveProfile?.name ?? user?.dairyName ?? ''
  const phoneInput = phoneDraft ?? liveProfile?.contact?.businessPhone ?? user?.mobileNumber ?? ''
  const emailInput = emailDraft ?? liveProfile?.contact?.businessEmail ?? ''
  const tzInput = tzDraft ?? liveProfile?.timezone ?? user?.timezone ?? 'Asia/Kolkata'

  // SNF Formula Draft Overrides
  const [snfDrafts, setSnfDrafts] = useState<{
    formulaName?: string
    clrDivisor?: string
    fatCoeff?: string
    constOffset?: string
    enableTempCorr?: boolean
    refTempC?: string
    tempCorrPerC?: string
    minValidClr?: string
    maxValidClr?: string
  }>({})

  const formulaName = snfDrafts.formulaName ?? snfData?.active?.formulaName ?? 'Standard Richmond Modified (IS 10083)'
  const clrDivisor = snfDrafts.clrDivisor ?? String(snfData?.active?.clrDivisor ?? 4.0)
  const fatCoeff = snfDrafts.fatCoeff ?? String(snfData?.active?.fatCoefficient ?? 0.21)
  const constOffset = snfDrafts.constOffset ?? String(snfData?.active?.constantOffset ?? 0.36)
  const enableTempCorr = snfDrafts.enableTempCorr ?? Boolean(snfData?.active?.enableTempCorrection ?? false)
  const refTempC = snfDrafts.refTempC ?? String(snfData?.active?.referenceTempC ?? 27.0)
  const tempCorrPerC = snfDrafts.tempCorrPerC ?? String(snfData?.active?.tempCorrectionPerC ?? 0.2)
  const minValidClr = snfDrafts.minValidClr ?? String(snfData?.active?.minValidClr ?? 18.0)
  const maxValidClr = snfDrafts.maxValidClr ?? String(snfData?.active?.maxValidClr ?? 38.0)

  // Sales Rate State
  const [saleCategory, setSaleCategory] = useState<'COW' | 'BUFFALO'>('COW')
  const [salePricingMode, setSalePricingMode] = useState<'FLAT_PER_LITER' | 'QUALITY_FORMULA'>('FLAT_PER_LITER')
  const [saleRatePerLiter, setSaleRatePerLiter] = useState('')
  const [saleEffectiveFrom, setSaleEffectiveFrom] = useState(() => formatDateInTz(new Date(), timezone))

  const updateProfileMutation = useMutation({
    mutationFn: () =>
      api.dairyConfig.updateConfig(dairyId, {
        name: dairyNameInput.trim(),
        businessPhone: phoneInput.trim(),
        businessEmail: emailInput.trim() || undefined,
        timezone: tzInput,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['dairyProfileConfig', dairyId] })
      await refreshSession()
      setDairyNameDraft(null)
      setPhoneDraft(null)
      setEmailDraft(null)
      setTzDraft(null)
      setNotice({ type: 'success', message: `Dairy profile and timezone (${tzInput}) persisted across control-plane and tenant databases.` })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err.message || 'Failed saving dairy config' }),
  })

  const updateSnfMutation = useMutation({
    mutationFn: () =>
      api.snfFormula.update({
        formulaName: formulaName.trim(),
        clrDivisor: Number(clrDivisor),
        fatCoefficient: Number(fatCoeff),
        constantOffset: Number(constOffset),
        enableTempCorrection: enableTempCorr,
        referenceTempC: Number(refTempC),
        tempCorrectionPerC: Number(tempCorrPerC),
        minValidClr: Number(minValidClr),
        maxValidClr: Number(maxValidClr),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['dairySnfFormula', dairyId] })
      setSnfDrafts({})
      setNotice({ type: 'success', message: 'SNF derivation formula updated cleanly. Kiosks will sync on next handshake.' })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err.message || 'Failed updating SNF formula' }),
  })

  const saveSaleRateMutation = useMutation({
    mutationFn: () =>
      api.sales.upsertRate({
        milkCategory: saleCategory,
        pricingMode: salePricingMode,
        ratePerLiter: Number(saleRatePerLiter),
        effectiveFrom: saleEffectiveFrom,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dairySalesRates', dairyId] })
      setSaleRatePerLiter('')
      setNotice({ type: 'success', message: `${saleCategory} outward dairy sale rate updated.` })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err.message || 'Failed saving dairy sales rate' }),
  })

  const entitlement = liveEntitlement || amcEntitlement

  return (
    <div className="space-y-6 text-left">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Building2 size={28} className="text-[#FF6A00]" />
            <h1 className="text-2xl font-black text-[#211B18] tracking-tight">Dairy Profile, SNF & Sales Config</h1>
          </div>
          <p className="text-xs text-[#817A75] mt-1 font-medium">
            Manage persistent dairy settings, authoritative timezone ({tzInput}), SNF derivation formula, and outward sale prices.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ClayButton variant={activeTab === 'PROFILE' ? 'primary' : 'secondary'} size="sm" onClick={() => setActiveTab('PROFILE')} leftIcon={<Building2 size={14} />}>
            Profile & AMC
          </ClayButton>
          <ClayButton variant={activeTab === 'SNF' ? 'primary' : 'secondary'} size="sm" onClick={() => setActiveTab('SNF')} leftIcon={<Sliders size={14} />}>
            SNF Formula Config
          </ClayButton>
          <ClayButton variant={activeTab === 'SALES_RATES' ? 'primary' : 'secondary'} size="sm" onClick={() => setActiveTab('SALES_RATES')} leftIcon={<DollarSign size={14} />}>
            Dairy Sales Rates
          </ClayButton>
          <ClayButton variant={activeTab === 'MEASUREMENTS' ? 'primary' : 'secondary'} size="sm" onClick={() => setActiveTab('MEASUREMENTS')} leftIcon={<Sliders size={14} />}>
            Measurement &amp; Shifts
          </ClayButton>
        </div>
      </div>

      {notice && (
        <ClayAlert
          type={notice.type}
          message={notice.message}
          action={
            <div className="flex items-center gap-3">
              {notice.actionHref && notice.actionLabel && (
                <a href={notice.actionHref} className="text-xs font-extrabold underline text-[#FF6A00] whitespace-nowrap">
                  {notice.actionLabel}
                </a>
              )}
              <button onClick={() => setNotice(null)} className="text-xs underline font-bold cursor-pointer">
                Dismiss
              </button>
            </div>
          }
        />
      )}

      {activeTab === 'PROFILE' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <ClayCard className="md:col-span-1 text-center flex flex-col items-center !p-6 bg-gradient-to-b from-white to-[#FFF5EE]">
            <DfarmLogo size={64} className="mb-3" />
            <h2 className="text-xl font-black text-[#211B18] tracking-tight">{dairyNameInput || user?.dairyName}</h2>
            <ClayBadge variant="cow" className="mt-2 text-xs">
              {user?.dairyCode || 'DAIRY'}
            </ClayBadge>
            <p className="text-xs text-[#817A75] mt-2">
              Admin: <span className="font-bold text-[#211B18]">{user?.fullName || 'Dairy Administrator'}</span>
            </p>

            <div className="w-full mt-6 pt-6 border-t border-[#F1E7E0] space-y-2.5 text-xs text-left">
              <div className="flex items-center justify-between text-[#817A75]">
                <span className="flex items-center gap-1.5"><ShieldCheck size={16} className="text-[#FF6A00]" /> AMC Status:</span>
                <ClayBadge variant={entitlement?.amcStatus === 'ACTIVE' ? 'approved' : 'pending'}>
                  {entitlement?.amcStatus || 'UNKNOWN'}
                </ClayBadge>
              </div>
              {entitlement?.expiryDate && (
                <div className="flex items-center justify-between text-[#817A75]">
                  <span>Expiry Date:</span>
                  <span className="font-mono font-bold text-[#211B18]">{entitlement.expiryDate}</span>
                </div>
              )}
              <div className="flex items-center justify-between text-[#817A75]">
                <span>Dairy Shop (Read-Only):</span>
                <ClayBadge variant={storeAccess?.hasOwnShop ? 'approved' : 'neutral'}>
                  {storeAccess?.hasOwnShop ? 'Own Shop Enabled' : 'DFarm Store Only'}
                </ClayBadge>
              </div>
              <p className="text-[11px] text-[#817A75] leading-snug">
                Managed by Super Admin during Dairy configuration. Fresh Milk, Buyers &amp; Orders stay active independently.
              </p>
              <div className="flex items-center gap-2 text-[#817A75]">
                <Phone size={15} className="text-[#FF6A00] shrink-0" />
                <span>+91 {phoneInput}</span>
              </div>
              {emailInput && (
                <div className="flex items-center gap-2 text-[#817A75]">
                  <Mail size={15} className="text-[#FF6A00] shrink-0" />
                  <span>{emailInput}</span>
                </div>
              )}
            </div>
          </ClayCard>

          <ClayCard className="md:col-span-2 space-y-4">
            <h3 className="text-sm font-bold text-[#211B18] pb-2 border-b border-[#F1E7E0]">
              Persistent Dairy Settings & Business Timezone
            </h3>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                updateProfileMutation.mutate()
              }}
              className="space-y-4"
            >
              <ClayInput label="Dairy Cooperative Name" value={dairyNameInput} onChange={(e) => setDairyNameDraft(e.target.value)} required />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <ClayInput label="Business Phone" value={phoneInput} onChange={(e) => setPhoneDraft(e.target.value)} />
                <ClayInput label="Business Email" type="email" value={emailInput} onChange={(e) => setEmailDraft(e.target.value)} />
              </div>
              <ClaySelect label="Authoritative Operational Timezone *" value={tzInput} onChange={(e) => setTzDraft(e.target.value)} options={TIMEZONE_OPTIONS} />
              <div className="flex justify-end pt-2">
                <ClayButton type="submit" variant="primary" size="md" isLoading={updateProfileMutation.isPending} leftIcon={<Save size={15} />}>
                  Save Profile & Timezone
                </ClayButton>
              </div>
            </form>
          </ClayCard>
        </div>
      )}

      {activeTab === 'SNF' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <ClayCard className="md:col-span-2 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-[#F1E7E0]">
              <h3 className="text-sm font-bold text-[#211B18]">Configurable Dairy SNF Derivation Equation</h3>
              <ClayBadge variant="approved">v{snfData?.active?.versionNumber || 1}</ClayBadge>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                updateSnfMutation.mutate()
              }}
              className="space-y-4 text-xs"
            >
              <ClayInput label="Formula Title" value={formulaName} onChange={(e) => setSnfDrafts((prev) => ({ ...prev, formulaName: e.target.value }))} required />
              <div className="grid grid-cols-3 gap-3">
                <ClayInput label="CLR Divisor" type="number" step="0.01" value={clrDivisor} onChange={(e) => setSnfDrafts((prev) => ({ ...prev, clrDivisor: e.target.value }))} required />
                <ClayInput label="Fat Coefficient" type="number" step="0.01" value={fatCoeff} onChange={(e) => setSnfDrafts((prev) => ({ ...prev, fatCoeff: e.target.value }))} required />
                <ClayInput label="Constant Offset" type="number" step="0.01" value={constOffset} onChange={(e) => setSnfDrafts((prev) => ({ ...prev, constOffset: e.target.value }))} required />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <ClayInput label="Min Valid CLR" type="number" step="0.5" value={minValidClr} onChange={(e) => setSnfDrafts((prev) => ({ ...prev, minValidClr: e.target.value }))} />
                <ClayInput label="Max Valid CLR" type="number" step="0.5" value={maxValidClr} onChange={(e) => setSnfDrafts((prev) => ({ ...prev, maxValidClr: e.target.value }))} />
                <ClayInput label="Ref Temp (°C)" type="number" step="0.5" value={refTempC} onChange={(e) => setSnfDrafts((prev) => ({ ...prev, refTempC: e.target.value }))} />
                <ClayInput label="Temp Corr / °C" type="number" step="0.05" value={tempCorrPerC} onChange={(e) => setSnfDrafts((prev) => ({ ...prev, tempCorrPerC: e.target.value }))} />
              </div>
              <label className="flex items-center gap-2 font-semibold text-[#211B18] cursor-pointer">
                <input type="checkbox" checked={enableTempCorr} onChange={(e) => setSnfDrafts((prev) => ({ ...prev, enableTempCorr: e.target.checked }))} />
                <span>Apply temperature compensation when thermometer reading is present</span>
              </label>
              <div className="p-3 rounded-xl bg-[#FFF5EE] border border-[#FFE9DC] font-mono text-xs text-[#211B18]">
                Active Equation: SNF = (CLR / {clrDivisor}) + ({fatCoeff} × FAT) + {constOffset}
              </div>
              <div className="flex justify-end">
                <ClayButton type="submit" variant="primary" size="md" isLoading={updateSnfMutation.isPending} leftIcon={<CheckCircle2 size={15} />}>
                  Publish New SNF Formula Version
                </ClayButton>
              </div>
            </form>
          </ClayCard>

          <ClayCard className="space-y-3">
            <h3 className="text-sm font-bold text-[#211B18] pb-2 border-b border-[#F1E7E0]">Formula Version History</h3>
            <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
              {(snfData?.history || []).map((h, i) => (
                <div key={h.id || i} className="p-2.5 rounded-xl bg-[#FCF8F5] border border-[#F1E7E0]">
                  <div className="flex justify-between items-center">
                    <span className="font-bold text-[#211B18]">v{h.versionNumber} • {h.formulaName}</span>
                    {h.isActive && <ClayBadge variant="approved">ACTIVE</ClayBadge>}
                  </div>
                  <p className="font-mono text-[11px] text-[#817A75] mt-1">
                    CLR/{h.clrDivisor} + {h.fatCoefficient}×FAT + {h.constantOffset}
                  </p>
                </div>
              ))}
            </div>
          </ClayCard>
        </div>
      )}

      {activeTab === 'SALES_RATES' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <ClayCard className="space-y-4">
            <h3 className="text-sm font-bold text-[#211B18] pb-2 border-b border-[#F1E7E0]">
              Set Outward Dairy Milk Sales Price (For Dairy Debit RFID Cards)
            </h3>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                saveSaleRateMutation.mutate()
              }}
              className="space-y-4"
            >
              <div className="grid grid-cols-2 gap-3">
                <ClaySelect
                  label="Milk Category"
                  value={saleCategory}
                  onChange={(e) => setSaleCategory(e.target.value as 'COW' | 'BUFFALO')}
                  options={[
                    { label: 'Cow Milk', value: 'COW' },
                    { label: 'Buffalo Milk', value: 'BUFFALO' },
                  ]}
                />
                <ClaySelect
                  label="Pricing Mode"
                  value={salePricingMode}
                  onChange={(e) => setSalePricingMode(e.target.value as any)}
                  options={[
                    { label: 'Flat ₹ / Liter', value: 'FLAT_PER_LITER' },
                    { label: 'Quality Formula (Fat/SNF Adjusted)', value: 'QUALITY_FORMULA' },
                  ]}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <ClayInput label="Sale Rate (₹ / L) *" type="number" step="0.5" value={saleRatePerLiter} onChange={(e) => setSaleRatePerLiter(e.target.value)} required />
                <ClayInput label="Effective From *" type="date" value={saleEffectiveFrom} onChange={(e) => setSaleEffectiveFrom(e.target.value)} required />
              </div>
              <div className="flex justify-end">
                <ClayButton type="submit" variant="primary" size="md" isLoading={saveSaleRateMutation.isPending}>
                  Activate Dairy Sale Rate
                </ClayButton>
              </div>
            </form>
          </ClayCard>

          <ClayCard className="space-y-3">
            <h3 className="text-sm font-bold text-[#211B18] pb-2 border-b border-[#F1E7E0]">
              Active & Historical Outward Sales Rates
            </h3>
            <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
              {(salesRatesData?.history || salesRatesData?.active || []).map((sr, idx) => (
                <div key={sr.id || idx} className="p-3 rounded-xl bg-[#FCF8F5] border border-[#F1E7E0] flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {sr.milkCategory === 'COW' ? <CowVisual size={18} /> : <BuffaloVisual size={18} />}
                    <div>
                      <span className="font-bold text-[#211B18]">{sr.milkCategory} Milk</span>
                      <p className="text-[11px] text-[#817A75] font-mono">
                        <Calendar size={10} className="inline mr-1" />
                        Effective: {sr.effectiveFrom} • {sr.pricingMode}
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="font-mono font-black text-sm text-[#FF6A00]">₹{Number(sr.ratePerLiter).toFixed(2)}/L</span>
                    {sr.isActive && <ClayBadge variant="approved" className="ml-2">ACTIVE</ClayBadge>}
                  </div>
                </div>
              ))}
            </div>
          </ClayCard>
        </div>
      )}

      {activeTab === 'MEASUREMENTS' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <ClayCard className="md:col-span-2 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-[#F1E7E0]">
              <div>
                <h3 className="text-sm font-bold text-[#211B18]">Measurement Capture &amp; Shift Windows</h3>
                <p className="text-[11px] text-[#817A75]">
                  Global settings control which readings can be captured. Pricing axes (<code>FAT_ONLY</code>, <code>FAT_SNF</code>, or <code>FAT_SNF_DEGREE</code>) are independently governed by each milk category&apos;s active approved rate chart (e.g. Cow = <code>FAT_SNF_DEGREE</code>, Buffalo = <code>FAT_SNF</code>). Degree uses CLR Lactometer Degrees (<code>CLR</code>).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <ClayBadge variant="cow">{captureSummary}</ClayBadge>
                <ClayBadge variant="approved">v{measurementResp?.data?.activeConfig?.versionNumber || 1}</ClayBadge>
              </div>
            </div>

            {centers.length > 0 && (
              <div className="max-w-sm">
                <ClaySelect
                  label="Configuration Scope"
                  value={selectedMcCenterId}
                  onChange={(e) => {
                    setSelectedMcCenterId(e.target.value)
                    setMcDraft(null)
                  }}
                  options={[
                    { value: '', label: 'Entire Dairy (Organization-Wide Default)' },
                    ...centers.map((c) => ({ value: c.id, label: `Center Override: ${c.name}` })),
                  ]}
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-[#FCF8F5] border border-[#F1E7E0] space-y-1.5">
                <strong className="block text-[#211B18]">Fat % (Permanently Locked ON)</strong>
                <label className="flex items-center gap-2 text-[#5E5650]"><input type="checkbox" checked={true} disabled /> Enabled (Locked ON)</label>
                <label className="flex items-center gap-2 text-[#5E5650]"><input type="checkbox" checked={true} disabled /> Compulsory Capture</label>
                <p className="text-[10px] text-[#817A75]">Fat cannot be disabled or optional; all charts require Fat.</p>
              </div>
              <div className="p-3 rounded-xl bg-[#FCF8F5] border border-[#F1E7E0] space-y-1.5">
                <strong className="block text-[#211B18]">SNF % (Global Capture)</strong>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={activeMc.snfEnabled} onChange={(e) => setMcDraft({ ...activeMc, snfEnabled: e.target.checked, snfRequired: e.target.checked ? activeMc.snfRequired : false, snfUsedForRate: e.target.checked })} /> Capture Enabled
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={activeMc.snfRequired} disabled={!activeMc.snfEnabled} onChange={(e) => setMcDraft({ ...activeMc, snfRequired: e.target.checked })} /> Require Capture Input
                </label>
                <p className="text-[10px] text-[#817A75]">Controls UI visibility &amp; optional/mandatory entry; rate charts independently decide if SNF is priced.</p>
              </div>
              <div className="p-3 rounded-xl bg-[#FCF8F5] border border-[#F1E7E0] space-y-1.5">
                <strong className="block text-[#211B18]">Degree (CLR Lactometer)</strong>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={activeMc.degreeEnabled} onChange={(e) => setMcDraft({ ...activeMc, degreeEnabled: e.target.checked, degreeRequired: e.target.checked ? activeMc.degreeRequired : false, degreeUsedForRate: e.target.checked })} /> Capture Enabled
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={activeMc.degreeRequired} disabled={!activeMc.degreeEnabled} onChange={(e) => setMcDraft({ ...activeMc, degreeRequired: e.target.checked })} /> Require Capture Input
                </label>
                <p className="text-[10px] text-[#817A75]">Unit: CLR. Internal SNF derivation helper remains supported when Degree capture is off.</p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <ClayInput
                label="Morning Start Hour (0–22)"
                type="number"
                min={0}
                max={22}
                value={activeMc.morningShiftStartHour}
                onChange={(e) => setMcDraft({ ...activeMc, morningShiftStartHour: Number(e.target.value) })}
              />
              <ClayInput
                label="Morning End Hour (1–23)"
                type="number"
                min={1}
                max={23}
                value={activeMc.morningShiftEndHour}
                onChange={(e) => setMcDraft({ ...activeMc, morningShiftEndHour: Number(e.target.value) })}
              />
              <ClayInput
                label="Evening Start Hour (0–23)"
                type="number"
                min={0}
                max={23}
                value={activeMc.eveningShiftStartHour ?? 16}
                onChange={(e) => setMcDraft({ ...activeMc, eveningShiftStartHour: Number(e.target.value) })}
              />
              <ClayInput
                label="Evening End Hour (1–24)"
                type="number"
                min={1}
                max={24}
                value={activeMc.eveningShiftEndHour ?? 23}
                onChange={(e) => setMcDraft({ ...activeMc, eveningShiftEndHour: Number(e.target.value) })}
              />
            </div>

            <div className="space-y-2 pt-2 border-t border-[#F1E7E0]">
              <p className="text-xs font-bold text-[#211B18]">
                Validation Bounds for Collection &amp; Rate Chart OCR (optional — leave blank for platform defaults)
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                <ClayInput
                  label="Fat Min %"
                  type="number"
                  step="0.1"
                  min={1.0}
                  max={15.0}
                  placeholder="1.5"
                  value={activeMc.fatMin ?? ''}
                  onChange={(e) => setMcDraft({ ...activeMc, fatMin: e.target.value === '' ? null : Number(e.target.value) })}
                />
                <ClayInput
                  label="Fat Max %"
                  type="number"
                  step="0.1"
                  min={1.0}
                  max={15.0}
                  placeholder="15.0"
                  value={activeMc.fatMax ?? ''}
                  onChange={(e) => setMcDraft({ ...activeMc, fatMax: e.target.value === '' ? null : Number(e.target.value) })}
                />
                <ClayInput
                  label="SNF Min %"
                  type="number"
                  step="0.1"
                  min={4.0}
                  max={15.0}
                  placeholder="5.0"
                  value={activeMc.snfMin ?? ''}
                  onChange={(e) => setMcDraft({ ...activeMc, snfMin: e.target.value === '' ? null : Number(e.target.value) })}
                />
                <ClayInput
                  label="SNF Max %"
                  type="number"
                  step="0.1"
                  min={4.0}
                  max={15.0}
                  placeholder="13.0"
                  value={activeMc.snfMax ?? ''}
                  onChange={(e) => setMcDraft({ ...activeMc, snfMax: e.target.value === '' ? null : Number(e.target.value) })}
                />
                <ClayInput
                  label="Min CLR"
                  type="number"
                  step="0.5"
                  min={10.0}
                  max={50.0}
                  placeholder="15.0"
                  value={activeMc.degreeMin ?? ''}
                  onChange={(e) => setMcDraft({ ...activeMc, degreeMin: e.target.value === '' ? null : Number(e.target.value) })}
                />
                <ClayInput
                  label="Max CLR"
                  type="number"
                  step="0.5"
                  min={10.0}
                  max={50.0}
                  placeholder="45.0"
                  value={activeMc.degreeMax ?? ''}
                  onChange={(e) => setMcDraft({ ...activeMc, degreeMax: e.target.value === '' ? null : Number(e.target.value) })}
                />
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <ClayButton
                type="button"
                variant="primary"
                size="md"
                isLoading={updateMeasurementMutation.isPending}
                onClick={() => updateMeasurementMutation.mutate()}
                leftIcon={<Save size={15} />}
              >
                Save Versioned Configuration
              </ClayButton>
            </div>
          </ClayCard>

          <ClayCard className="space-y-3">
            <h3 className="text-sm font-bold text-[#211B18] pb-2 border-b border-[#F1E7E0]">Configuration History</h3>
            <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
              {(measurementResp?.data?.history || []).map((h: any, idx: number) => (
                <div key={h.id || idx} className="p-2.5 rounded-xl bg-[#FCF8F5] border border-[#F1E7E0]">
                  <div className="flex items-center justify-between font-bold">
                    <span>v{h.versionNumber} • Capture Policy</span>
                    {h.isActive && <ClayBadge variant="approved">ACTIVE</ClayBadge>}
                  </div>
                  <p className="text-[11px] text-[#817A75]">
                    SNF: {h.snfEnabled ? (h.snfRequired ? 'On (Req)' : 'On (Opt)') : 'Off'} • CLR: {h.degreeEnabled ? (h.degreeRequired ? 'On (Req)' : 'On (Opt)') : 'Off'} • Shift: {h.morningShiftStartHour}:00–{h.morningShiftEndHour}:00 &amp; {h.eveningShiftStartHour ?? 16}:00–{h.eveningShiftEndHour ?? 23}:00
                  </p>
                </div>
              ))}
            </div>
          </ClayCard>
        </div>
      )}
    </div>
  )
}
