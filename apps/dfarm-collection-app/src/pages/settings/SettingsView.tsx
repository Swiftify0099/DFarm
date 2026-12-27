import React, { useState, useEffect } from 'react'
import type { DairySalesRateConfigDTO, MilkCategory, RateChartCacheItem } from '@/types'
import { validateChartAxesAgainstMeasurementConfig, type PricingAxesMode } from '@dfarm/shared-types'
import { useAuth } from '@/context/AuthContext'
import { useHardware } from '@/context/HardwareContext'
import { ratesApi } from '@/api/client'
import { pwaService } from '@/services/pwa-service'
import { voiceAnnouncer } from '@/drivers/VoiceAnnouncerDriver'
import { ClayCard, ClayButton, ClayBadge, ClayInput, ClaySelect, ConfirmationModal } from '@/components/ui'
import { PwaDiagnosticsCard } from '@/components/diagnostics/PwaDiagnosticsCard'
import { ConfigurationPanel } from './ConfigurationPanel'
import { Settings, Volume2, ShieldCheck, Database, Sliders, RefreshCw, PlusCircle, SlidersHorizontal } from 'lucide-react'

export const SettingsView: React.FC = () => {
  const { operator } = useAuth()
  const {
    rateCharts,
    dairySalesRates,
    snfFormula,
    measurementConfig,
    directorySyncMeta,
    rateSyncStatus,
    dairyRateChartsStatus,
    rateGovernanceMeta,
    amcEntitlement,
    serverTimeContext,
    storageQuota,
    offlineQueueCount,
    refreshRateCharts,
    refreshCustomersAndTemplates,
  } = useHardware()

  const captureSummaryLabel = `Fat${measurementConfig.snfEnabled ? ' + SNF' : ''}${measurementConfig.degreeEnabled ? ' + CLR Degree' : ''}`
  const targetRateCenterId = measurementConfig?.centerId || null

  const activeRateList = Object.values(rateCharts || {}).filter(
    (rc): rc is RateChartCacheItem => Boolean(rc)
  )
  const activeSalesRateList = Object.values(dairySalesRates || {}).filter(
    (sr): sr is DairySalesRateConfigDTO => Boolean(sr)
  )
  const [testSpeechStatus, setTestSpeechStatus] = useState<string | null>(null)
  const [isResetModalOpen, setIsResetModalOpen] = useState(false)
  const [isSyncingConfig, setIsSyncingConfig] = useState(false)
  const [activeTab, setActiveTab] = useState<'general' | 'configuration'>('general')

  const perms = operator?.permissions || []
  const roleUpper = String(operator?.role || '').toUpperCase()
  const canViewConfiguration =
    Boolean(operator) &&
    !['FARMER_CUSTOMER', 'GUEST_FARMER', 'CUSTOMER'].includes(roleUpper) &&
    ([
      'PRIMARY_DAIRY_ADMIN',
      'DAIRY_ADMIN',
      'DAIRY_OWNER',
      'SUPER_ADMIN',
      'CENTER_MANAGER',
      'COLLECTION_MANAGER',
      'COLLECTION_OPERATOR',
      'SHIFT_SUPERVISOR',
      'SUPERVISOR',
    ].includes(roleUpper) ||
      perms.some((p) =>
        ['dairy:manage_config', 'collections:intake', 'devices:read', 'sessions:manage'].includes(p)
      ))
  const isAdminRole = ['PRIMARY_DAIRY_ADMIN', 'DAIRY_ADMIN', 'SUPER_ADMIN'].includes(roleUpper)
  const canCreateRate = isAdminRole || perms.includes('CREATE_RATE_CHART') || perms.includes('rate_charts:manage')
  const canSubmitRate = isAdminRole || perms.includes('SUBMIT_RATE_CHART') || perms.includes('rate_charts:manage')
  const canApproveRate = isAdminRole || perms.includes('APPROVE_RATE_CHART') || perms.includes('rate_charts:manage')
  const canPublishRate = isAdminRole || perms.includes('PUBLISH_RATE_CHART') || perms.includes('rate_charts:manage')
  const canConfigureRates = canCreateRate

  const [showQuickRateForm, setShowQuickRateForm] = useState(false)
  const [cfgCategory, setCfgCategory] = useState<MilkCategory>('COW')
  const [cfgAxesMode, setCfgAxesMode] = useState<PricingAxesMode | null>(null)
  const [cfgBaseRate, setCfgBaseRate] = useState('38')
  const [cfgBaseFat, setCfgBaseFat] = useState('3.5')
  const [cfgBaseSnf, setCfgBaseSnf] = useState('8.5')
  const [cfgBaseDegree, setCfgBaseDegree] = useState('28.0')
  const [cfgFatFactor, setCfgFatFactor] = useState('4.2')
  const [cfgSnfFactor, setCfgSnfFactor] = useState('3.5')
  const [cfgDegreeFactor, setCfgDegreeFactor] = useState('0.5')
  const [cfgSaving, setCfgSaving] = useState(false)
  const [cfgNotice, setCfgNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const existingQuickChartAxes = rateCharts?.[cfgCategory]?.axesMode as PricingAxesMode | undefined
  const isExistingQuickChartCompatible = existingQuickChartAxes
    ? validateChartAxesAgainstMeasurementConfig(existingQuickChartAxes, measurementConfig).isCompatible
    : false
  const selectedQuickAxes: PricingAxesMode =
    cfgAxesMode ||
    (isExistingQuickChartCompatible && existingQuickChartAxes
      ? existingQuickChartAxes
      : measurementConfig.snfEnabled
      ? 'FAT_SNF'
      : 'FAT_ONLY')

  useEffect(() => {
    if (showQuickRateForm || cfgSaving) {
      pwaService.beginCriticalOperation('settings-rate-form', 'Configuring rate chart in Settings')
    } else {
      pwaService.endCriticalOperation('settings-rate-form')
    }
    return () => {
      pwaService.endCriticalOperation('settings-rate-form')
    }
  }, [showQuickRateForm, cfgSaving])

  const handleQuickConfigureRate = async (e: React.FormEvent) => {
    e.preventDefault()
    setCfgSaving(true)
    setCfgNotice(null)
    try {
      const targetAxes = selectedQuickAxes
      const isFatOnly = targetAxes === 'FAT_ONLY'
      const isDegree = targetAxes === 'FAT_SNF_DEGREE'
      const payload = {
        title: `${cfgCategory === 'COW' ? 'Cow' : 'Buffalo'} ${targetAxes} Collection Rate`,
        milkCategory: cfgCategory,
        axesMode: targetAxes,
        centerId: targetRateCenterId,
        baseRatePerLiter: Number(cfgBaseRate),
        baseFat: Number(cfgBaseFat),
        baseSnf: isFatOnly ? null : Number(cfgBaseSnf),
        baseDegree: isDegree ? Number(cfgBaseDegree) : null,
        minFat: 2.0,
        maxFat: 12.0,
        fatStep: 0.1,
        minSnf: isFatOnly ? null : 6.0,
        maxSnf: isFatOnly ? null : 11.5,
        snfStep: 0.1,
        minDegree: isDegree ? 20.0 : null,
        maxDegree: isDegree ? 36.0 : null,
        degreeStep: 0.5,
        fatFactor: Number(cfgFatFactor),
        snfFactor: isFatOnly ? 0 : Number(cfgSnfFactor),
        ...(isDegree ? { degreeFactor: Number(cfgDegreeFactor) } : {}),
        effectiveDate: serverTimeContext?.businessDate,
        changeNotes: `Configured (${targetAxes}) from Collection Terminal Settings`,
      }
      const res =
        canSubmitRate && canApproveRate && canPublishRate
          ? await ratesApi.configureAndPublishChart(payload)
          : await ratesApi.configureAndPublishChart(payload, {
              canSubmit: canSubmitRate,
              canApprove: canApproveRate,
              canPublish: canPublishRate,
            })
      await refreshRateCharts()
      setShowQuickRateForm(false)
      setCfgNotice({
        type: 'success',
        text:
          res?.status === 'PUBLISHED' || (res as any)?.success === true
            ? `${cfgCategory} (${targetAxes}) milk rate chart published and synced to kiosk!`
            : res?.message || 'Rate chart draft submitted for approval.',
      })
    } catch (err: any) {
      setCfgNotice({
        type: 'error',
        text: err?.message || 'Failed to configure & publish rate chart',
      })
    } finally {
      setCfgSaving(false)
    }
  }

  const handleTestVoiceAnnouncer = () => {
    const label = operator?.dairyName || 'DFarm Dairy'
    const success = voiceAnnouncer.speakCustomerIdentified(label)
    if (success) {
      setTestSpeechStatus(`Speech synthesis initiated: "${label}"`)
    } else {
      setTestSpeechStatus('Debounced: identical patron called within 8s lockout window.')
    }
    setTimeout(() => setTestSpeechStatus(null), 3000)
  }

  const handleForceRefreshConfig = async () => {
    setIsSyncingConfig(true)
    try {
      await Promise.all([refreshRateCharts(), refreshCustomersAndTemplates()])
    } finally {
      setIsSyncingConfig(false)
    }
  }

  const handleResetLocalDatabase = () => {
    indexedDB.deleteDatabase('dfarm_collection_local_db')
    window.location.reload()
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Top Header + Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center space-x-2">
            <Settings className="w-5 h-5 text-primary-orange" />
            <h2 className="text-xl font-bold text-text-primary">Kiosk Terminal Settings (F6)</h2>
          </div>
          <p className="text-xs text-text-muted mt-1">
            Device configuration, hardware voice synthesizer testing, rate charts, and storage management.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Settings sections"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-cream-dark border border-border-subtle self-start"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'general'}
            onClick={() => setActiveTab('general')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              activeTab === 'general'
                ? 'bg-primary-orange text-white shadow-sm'
                : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            General
          </button>
          {canViewConfiguration && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'configuration'}
              onClick={() => setActiveTab('configuration')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'configuration'
                  ? 'bg-primary-orange text-white shadow-sm'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Configuration</span>
            </button>
          )}
        </div>
      </div>

      {activeTab === 'configuration' && canViewConfiguration ? (
        <ConfigurationPanel />
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Dairy Tenant Identity Card */}
        <ClayCard className="p-5 bg-cream space-y-4">
          <div className="flex items-center space-x-2 pb-3 border-b border-border-subtle">
            <ShieldCheck className="w-5 h-5 text-primary-orange" />
            <h3 className="text-sm font-bold text-text-primary uppercase tracking-wide">
              Dairy Tenant Association
            </h3>
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex justify-between py-1 border-b border-border-subtle/50">
              <span className="text-text-muted">Registered Dairy:</span>
              <span className="font-bold text-text-primary">
                {operator?.dairyName || 'Authorized Dairy Cooperative'}
              </span>
            </div>
            <div className="flex justify-between py-1 border-b border-border-subtle/50">
              <span className="text-text-muted">Dairy Code:</span>
              <span className="font-mono font-bold text-primary-orange">
                {operator?.dairyCode || 'DAIRY'}
              </span>
            </div>
            <div className="flex justify-between py-1 border-b border-border-subtle/50">
              <span className="text-text-muted">Tenant UUID:</span>
              <span className="font-mono text-text-muted">{operator?.dairyId || 'Unassigned'}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-border-subtle/50">
              <span className="text-text-muted">Timezone & Server Date:</span>
              <span className="font-mono font-bold text-text-primary">
                {serverTimeContext?.timezone || operator?.timezone || 'Asia/Kolkata'} •{' '}
                {serverTimeContext?.businessDate || 'Synced on connect'}
              </span>
            </div>
            <div className="flex justify-between py-1 border-b border-border-subtle/50">
              <span className="text-text-muted">AMC Subscription State:</span>
              <ClayBadge
                variant={
                  amcEntitlement?.collectionAccess === 'BLOCKED' || amcEntitlement?.collectionAccess === 'READ_ONLY'
                    ? 'danger'
                    : amcEntitlement?.amcStatus === 'GRACE_PERIOD' || amcEntitlement?.amcStatus === 'RENEWAL_DUE'
                    ? 'warning'
                    : 'success'
                }
                size="sm"
              >
                {amcEntitlement?.amcStatus || 'UNKNOWN'}
              </ClayBadge>
            </div>
            <div className="flex justify-between py-1 border-b border-border-subtle/50">
              <span className="text-text-muted">Offline Directory Cache:</span>
              <span className="font-mono text-text-primary">
                {directorySyncMeta
                  ? `${directorySyncMeta.cachedCount} patrons (${directorySyncMeta.isCompleteSnapshot ? 'Complete' : 'Partial'})`
                  : 'Not cached'}
              </span>
            </div>
          </div>
          {amcEntitlement?.warningBanner && (
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px]">
              {amcEntitlement.warningBanner}
            </div>
          )}
        </ClayCard>

        {/* Voice Announcer Driver Testing */}
        <ClayCard className="p-5 bg-cream space-y-4">
          <div className="flex items-center space-x-2 pb-3 border-b border-border-subtle">
            <Volume2 className="w-5 h-5 text-primary-orange" />
            <h3 className="text-sm font-bold text-text-primary uppercase tracking-wide">
              Voice Announcer Driver
            </h3>
          </div>

          <div className="space-y-2 text-xs text-text-secondary">
            <p>
              Interfaces with browser Web Speech API with an 8-second frame debounce window to prevent
              continuous chatter on live camera frames.
            </p>
            <div className="p-3 bg-peach/30 rounded-xl border border-border-subtle space-y-1 text-[11px]">
              <div className="flex justify-between">
                <span>Language & Voice:</span>
                <span className="font-bold text-text-primary">en-IN (Indian English / Marathi)</span>
              </div>
              <div className="flex justify-between">
                <span>Debounce Window:</span>
                <span className="font-bold text-text-primary">8000 ms</span>
              </div>
            </div>
          </div>

          {testSpeechStatus && (
            <div className="p-2.5 rounded-xl bg-orange-50 border border-primary-orange/30 text-primary-orange text-xs">
              {testSpeechStatus}
            </div>
          )}

          <ClayButton
            variant="secondary"
            size="sm"
            onClick={handleTestVoiceAnnouncer}
            className="flex items-center space-x-1.5 text-xs w-full justify-center"
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>Test Customer Announcement Audio</span>
          </ClayButton>
        </ClayCard>

        {/* Live Rate Charts & SNF Formula */}
        <ClayCard className="p-5 bg-cream space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-border-subtle">
            <div className="flex items-center space-x-2">
              <Sliders className="w-5 h-5 text-primary-orange" />
              <h3 className="text-sm font-bold text-text-primary uppercase tracking-wide">
                Active Rate Charts & SNF Formula
              </h3>
            </div>
            <ClayButton
              variant="secondary"
              size="sm"
              onClick={handleForceRefreshConfig}
              disabled={isSyncingConfig}
              className="flex items-center space-x-1 text-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncingConfig ? 'animate-spin' : ''}`} />
              <span>Sync Now</span>
            </ClayButton>
          </div>

          <div className="space-y-2 text-xs">
            <div className="p-3 bg-cream-dark rounded-xl border border-border-subtle space-y-1">
              <span className="font-bold text-text-primary block">
                SNF Derivation Formula {snfFormula ? `(v${snfFormula.versionNumber})` : ''}:
              </span>
              <p className="font-mono text-[11px] text-text-secondary">
                {snfFormula
                  ? `SNF = (CLR / ${snfFormula.clrDivisor}) + (${snfFormula.fatCoefficient} × Fat) + ${snfFormula.constantOffset}`
                  : 'Default: SNF = (CLR / 4.0) + (0.21 × Fat) + 0.36'}
              </p>
            </div>

            {activeRateList.length === 0 ? (
              <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-[11px] text-amber-800 space-y-1">
                <p>
                  No verified active rate chart synced yet ({rateSyncStatus.lastError || (rateSyncStatus.synced ? 'No active published version' : 'Pending')}). Click Sync Now when online.
                </p>
                {dairyRateChartsStatus.length > 0 && (
                  <p className="font-semibold text-amber-900">
                    Found {dairyRateChartsStatus.length} version(s) in Dairy Admin not yet active/published:{' '}
                    {dairyRateChartsStatus.map((c: any) => `${c.milkCategory} v${c.version || c.versionNumber} (${c.status})`).join(', ')}.
                  </p>
                )}
              </div>
            ) : (
              activeRateList.map((rc) => {
                const chartAxes = (rc.axesMode || 'FAT_SNF') as PricingAxesMode
                const compat = validateChartAxesAgainstMeasurementConfig(chartAxes, measurementConfig)
                const hasAxesMismatch = !compat.isCompatible
                return (
                  <div
                    key={rc.versionId || rc.id}
                    className={`p-3 rounded-xl border space-y-1 ${
                      hasAxesMismatch ? 'bg-rose-50 border-rose-200' : 'bg-cream-dark border-border-subtle'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-text-primary">
                        {rc.milkCategory} ({rc.pricingType || 'FORMULA'} • {chartAxes}) • v{rc.versionNumber || rc.version}
                      </span>
                      <ClayBadge variant={hasAxesMismatch ? 'danger' : 'success'} size="sm">
                        {hasAxesMismatch ? 'CONFLICT' : 'ACTIVE'}
                      </ClayBadge>
                    </div>
                    <p className="font-mono text-[11px] text-text-secondary">
                      Base ₹{rc.baseRate.toFixed(2)}/L • Ref Fat {rc.baseFat}% (+₹{(rc.ratePerFatUnit ?? rc.fatFactor ?? 0).toFixed(2)})
                      {chartAxes !== 'FAT_ONLY'
                        ? ` • Ref SNF ${rc.baseSnf}% (+₹${(rc.ratePerSnfUnit ?? rc.snfFactor ?? 0).toFixed(2)})`
                        : ''}
                      {chartAxes === 'FAT_SNF_DEGREE' && rc.baseDegree != null
                        ? ` • Ref CLR ${rc.baseDegree} (+₹${(rc.degreeFactor ?? 0).toFixed(2)})`
                        : ''}
                    </p>
                    {hasAxesMismatch && (
                      <p className="text-[11px] font-semibold text-rose-700">
                        Active {rc.milkCategory} rate chart uses &apos;{chartAxes}&apos; axes, which requires a disabled capture field (RATE_CHART_REQUIRES_DISABLED_MEASUREMENT; Capture: {captureSummaryLabel}).
                      </p>
                    )}
                  </div>
                )
              })
            )}

            {dairyRateChartsStatus.length > 0 && (
              <div className="p-3 bg-white rounded-xl border border-border-subtle space-y-1.5">
                <span className="font-bold text-text-primary block text-[11px] uppercase tracking-wide">
                  Dairy Rate Chart Directory ({dairyRateChartsStatus.length})
                </span>
                <div className="space-y-1 max-h-36 overflow-y-auto">
                  {dairyRateChartsStatus.map((rc: any) => (
                    <div key={rc.id || rc.versionId} className="flex items-center justify-between text-[11px] py-1 border-b border-border-subtle/50 last:border-b-0">
                      <span className="font-medium text-text-primary">
                        {rc.milkCategory} • v{rc.versionNumber || rc.version} ({rc.title || rc.name}) — ₹{Number(rc.baseRatePerLiter ?? rc.baseRate ?? 0).toFixed(2)}/L
                      </span>
                      <ClayBadge
                        variant={rc.isActive || rc.status === 'ACTIVE' || rc.status === 'PUBLISHED' ? 'success' : 'warning'}
                        size="sm"
                      >
                        {rc.status}
                      </ClayBadge>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {cfgNotice && (
              <div
                className={`p-2.5 rounded-xl border text-[11px] font-semibold ${
                  cfgNotice.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                {cfgNotice.text}
              </div>
            )}

            {canConfigureRates && (rateGovernanceMeta === null || rateGovernanceMeta.canSelfApprove) && (
              <div className="pt-1">
                {!showQuickRateForm ? (
                  <ClayButton
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowQuickRateForm(true)}
                    className="w-full flex items-center justify-center space-x-1.5 text-xs"
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    <span>Configure &amp; Publish Rate Chart Here</span>
                  </ClayButton>
                ) : (
                  <form onSubmit={handleQuickConfigureRate} className="p-3 bg-peach/20 rounded-xl border border-border-subtle space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-text-primary">
                        Publish Active Rate Chart ({selectedQuickAxes} • {targetRateCenterId ? 'Center Override' : 'Org-Wide'})
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowQuickRateForm(false)}
                        className="text-[11px] text-text-muted underline"
                      >
                        Cancel
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <ClaySelect
                        label="Milk Type"
                        value={cfgCategory}
                        onChange={(e) => {
                          const cat = e.target.value as MilkCategory
                          setCfgCategory(cat)
                          setCfgAxesMode(null)
                          if (cat === 'BUFFALO') {
                            setCfgBaseRate('56')
                            setCfgBaseFat('6.0')
                            setCfgBaseSnf('9.0')
                          } else {
                            setCfgBaseRate('38')
                            setCfgBaseFat('3.5')
                            setCfgBaseSnf('8.5')
                          }
                        }}
                        options={[
                          { label: 'Cow Milk', value: 'COW' },
                          { label: 'Buffalo Milk', value: 'BUFFALO' },
                        ]}
                      />
                      <ClaySelect
                        label="Pricing Axes"
                        value={selectedQuickAxes}
                        onChange={(e) => setCfgAxesMode(e.target.value as PricingAxesMode)}
                        options={[
                          { label: 'FAT Only', value: 'FAT_ONLY' },
                          { label: 'FAT + SNF', value: 'FAT_SNF' },
                          ...(measurementConfig.degreeEnabled
                            ? [{ label: 'FAT + SNF + Degree (CLR)', value: 'FAT_SNF_DEGREE' }]
                            : []),
                        ].filter((opt) =>
                          opt.value === 'FAT_ONLY'
                            ? true
                            : opt.value === 'FAT_SNF'
                            ? Boolean(measurementConfig.snfEnabled)
                            : Boolean(measurementConfig.snfEnabled && measurementConfig.degreeEnabled)
                        )}
                      />
                      <ClayInput
                        label="Base Rate (₹/L)"
                        type="number"
                        step="0.1"
                        value={cfgBaseRate}
                        onChange={(e) => setCfgBaseRate(e.target.value)}
                        required
                      />
                    </div>
                    <div className={`grid grid-cols-2 ${selectedQuickAxes === 'FAT_ONLY' ? 'sm:grid-cols-2' : 'sm:grid-cols-4'} gap-2`}>
                      <ClayInput label="Base Fat %" type="number" step="0.1" value={cfgBaseFat} onChange={(e) => setCfgBaseFat(e.target.value)} required />
                      {selectedQuickAxes !== 'FAT_ONLY' && (
                        <ClayInput label="Base SNF %" type="number" step="0.1" value={cfgBaseSnf} onChange={(e) => setCfgBaseSnf(e.target.value)} required />
                      )}
                      <ClayInput label="Fat Factor" type="number" step="0.1" value={cfgFatFactor} onChange={(e) => setCfgFatFactor(e.target.value)} required />
                      {selectedQuickAxes !== 'FAT_ONLY' && (
                        <ClayInput label="SNF Factor" type="number" step="0.1" value={cfgSnfFactor} onChange={(e) => setCfgSnfFactor(e.target.value)} required />
                      )}
                    </div>
                    {selectedQuickAxes === 'FAT_SNF_DEGREE' && (
                      <div className="grid grid-cols-2 gap-2">
                        <ClayInput label="Base CLR Degree" type="number" step="0.5" value={cfgBaseDegree} onChange={(e) => setCfgBaseDegree(e.target.value)} required />
                        <ClayInput label="Degree Factor" type="number" step="0.1" value={cfgDegreeFactor} onChange={(e) => setCfgDegreeFactor(e.target.value)} required />
                      </div>
                    )}
                    <ClayButton type="submit" variant="primary" size="sm" disabled={cfgSaving} className="w-full text-xs">
                      {cfgSaving ? 'Publishing...' : 'Publish & Sync Rate Chart'}
                    </ClayButton>
                  </form>
                )}
              </div>
            )}

            {activeSalesRateList.length > 0 && (
              <div className="p-3 bg-peach/30 rounded-xl border border-border-subtle space-y-1">
                <span className="font-bold text-text-primary block">Dairy Sales Rates (RFID Debit):</span>
                <p className="font-mono text-[11px] text-text-secondary">
                  {activeSalesRateList.map((sr) => `${sr.milkCategory}: ₹${sr.ratePerLiter.toFixed(2)}/L`).join(' • ')}
                </p>
              </div>
            )}
          </div>
        </ClayCard>

        {/* Local Storage & Cache Maintenance */}
        <ClayCard className="p-5 bg-cream space-y-4">
          <div className="flex items-center space-x-2 pb-3 border-b border-border-subtle">
            <Database className="w-5 h-5 text-primary-orange" />
            <h3 className="text-sm font-bold text-text-primary uppercase tracking-wide">
              IndexedDB Maintenance
            </h3>
          </div>

          <p className="text-xs text-text-secondary">
            Manage local datastore cache: encrypted patron biometric templates, provisional registrations, and
            offline sync queues. {storageQuota ? `(${(storageQuota.usageBytes / (1024 * 1024)).toFixed(1)} MB used)` : ''}
          </p>

          {offlineQueueCount > 0 && (
            <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-semibold">
              Warning: {offlineQueueCount} offline record(s) are currently pending upload. Sync before purging.
            </div>
          )}

          <div className="pt-2">
            <ClayButton
              variant="outline"
              size="sm"
              onClick={() => setIsResetModalOpen(true)}
              className="w-full text-xs text-rose-700 hover:border-rose-400 hover:bg-rose-50"
            >
              Purge Local IndexedDB Datastore
            </ClayButton>
          </div>
        </ClayCard>
      </div>

      {/* Application Version & PWA Service Worker Diagnostics */}
      <PwaDiagnosticsCard />
        </>
      )}

      {/* Confirmation Modal */}
      <ConfirmationModal
        isOpen={isResetModalOpen}
        onClose={() => setIsResetModalOpen(false)}
        onConfirm={handleResetLocalDatabase}
        title="Purge Local Datastore"
        message="This will delete the local IndexedDB database and reload the terminal. All unsynced offline records will be purged."
        confirmText="Confirm Purge"
        variant="danger"
      />
    </div>
  )
}
