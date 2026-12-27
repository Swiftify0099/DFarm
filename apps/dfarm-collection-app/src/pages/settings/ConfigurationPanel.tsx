import React, { useEffect, useState } from 'react'
import { useAuth } from '@/context/AuthContext'
import { useHardware } from '@/context/HardwareContext'
import { measurementConfigApi } from '@/api/client'
import { getAppBuildInfo } from '@/services/pwa-service'
import { ClayCard, ClayBadge, ClayButton } from '@/components/ui'
import { useKioskOverlay } from '@/components/layout/CollectionAppShell'
import {
  Activity,
  Cpu,
  ShieldCheck,
  Clock,
  SlidersHorizontal,
  Thermometer,
  RefreshCw,
  Wrench,
  Lock,
} from 'lucide-react'
import {
  resolveCategoryMeasurementRequirements,
  selectActiveRateChartForCategory,
  type DairyMeasurementConfigDTO,
} from '@dfarm/shared-types'

function formatHourClock(hour?: number): string {
  const h = Number(hour ?? 0)
  return `${String(((h % 24) + 24) % 24).padStart(2, '0')}:00`
}

export const ConfigurationPanel: React.FC = () => {
  const { operator } = useAuth()
  const {
    measurementConfig,
    snfFormula,
    serverTimeContext,
    rateCharts,
    dairySalesRates,
    devices,
    isNetworkOnline,
    refreshRateCharts,
  } = useHardware()
  const { openOverlay } = useKioskOverlay()

  const roleUpper = String(operator?.role || '').trim().toUpperCase()
  const perms = operator?.permissions || []
  const isAuthorizedStaff =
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

  const [serverConfig, setServerConfig] = useState<DairyMeasurementConfigDTO | null>(null)
  const [configSource, setConfigSource] = useState<string>('LOCAL_CACHED')
  const [isRefreshing, setIsRefreshing] = useState(false)

  useEffect(() => {
    if (!isAuthorizedStaff || !operator?.dairyId || !isNetworkOnline) return
    let cancelled = false
    measurementConfigApi
      .getDiagnostics(operator.dairyId, operator.centerId)
      .then((res) => {
        if (cancelled) return
        if (res?.activeConfig) {
          setServerConfig(res.activeConfig)
        }
        if (res?.source) {
          setConfigSource(res.source)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [isAuthorizedStaff, operator?.dairyId, operator?.centerId, isNetworkOnline])

  if (!isAuthorizedStaff) {
    return (
      <ClayCard className="p-6 bg-cream border border-rose-200 flex items-center gap-3 text-rose-800">
        <Lock className="w-5 h-5 shrink-0 text-rose-600" />
        <div>
          <h3 className="text-sm font-bold">Authorized Staff Access Only</h3>
          <p className="text-xs text-rose-700 mt-0.5">
            Dairy measurement rules, formula coefficients, and device diagnostics are restricted to authorized personnel.
          </p>
        </div>
      </ClayCard>
    )
  }

  const effectiveConfig = serverConfig || measurementConfig
  const captureSummary = [
    'Fat (Compulsory)',
    effectiveConfig.snfEnabled ? (effectiveConfig.snfRequired ? 'SNF (Req)' : 'SNF (Opt)') : 'SNF Off',
    effectiveConfig.degreeEnabled ? (effectiveConfig.degreeRequired ? 'CLR (Req)' : 'CLR (Opt)') : 'CLR Off',
  ].join(' • ')
  const morningStart =
    serverTimeContext?.morningShiftStartHour ?? effectiveConfig.morningShiftStartHour ?? 5
  const morningEnd =
    serverTimeContext?.morningShiftEndHour ?? effectiveConfig.morningShiftEndHour ?? 12
  const eveningStart =
    serverTimeContext?.eveningShiftStartHour ?? effectiveConfig.eveningShiftStartHour ?? 16
  const eveningEnd =
    serverTimeContext?.eveningShiftEndHour ?? effectiveConfig.eveningShiftEndHour ?? 23
  const pwaInfo = getAppBuildInfo()

  const handleRefresh = async () => {
    setIsRefreshing(true)
    try {
      await refreshRateCharts()
      if (isNetworkOnline && operator?.dairyId) {
        const res = await measurementConfigApi.getDiagnostics(operator.dairyId, operator.centerId)
        if (res?.activeConfig) setServerConfig(res.activeConfig)
        if (res?.source) setConfigSource(res.source)
      }
    } finally {
      setIsRefreshing(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-cream-dark/70 px-4 py-3 rounded-2xl border border-border-subtle">
        <div className="text-xs text-text-secondary">
          <span className="font-bold text-text-primary">Authoritative Dairy Configuration</span>
          <span className="mx-2 text-text-muted">•</span>
          <span>
            Source:{' '}
            <strong className="font-mono text-dfarm-text">
              {effectiveConfig.source || configSource}
            </strong>{' '}
            (Config v{effectiveConfig.versionNumber || 1} • Capture:{' '}
            <strong className="font-mono text-dfarm-text">{captureSummary}</strong> • Scope:{' '}
            <strong className="font-mono text-dfarm-text">
              {effectiveConfig.centerId ? 'Center-Specific' : 'Organization-Wide'}
            </strong>)
          </span>
        </div>
        <ClayButton
          variant="secondary"
          size="sm"
          onClick={handleRefresh}
          disabled={isRefreshing}
          className="text-xs flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          <span>Refresh Configuration</span>
        </ClayButton>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* 1. SNF Derivation & Temperature Correction */}
        <ClayCard className="p-5 bg-cream space-y-3">
          <div className="flex items-center justify-between pb-2.5 border-b border-border-subtle">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-primary-orange" />
              <h3 className="text-sm font-bold text-text-primary uppercase tracking-wide">
                SNF Derivation & Temperature Correction
              </h3>
            </div>
            <ClayBadge variant="primary" size="sm">
              v{snfFormula.versionNumber}
            </ClayBadge>
          </div>

          <div className="p-3 rounded-xl bg-white border border-border-subtle space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-text-muted">Formula Name:</span>
              <span className="font-bold text-text-primary">{snfFormula.formulaName}</span>
            </div>
            <div>
              <span className="text-text-muted block text-[11px]">Derivation Expression:</span>
              <p className="font-mono text-xs font-bold text-dfarm-text mt-0.5">
                SNF = (CLR / {snfFormula.clrDivisor}) + ({snfFormula.fatCoefficient} × FAT) + {snfFormula.constantOffset}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="p-2.5 rounded-xl bg-cream-dark border border-border-subtle">
              <span className="text-[11px] text-text-muted flex items-center gap-1">
                <Thermometer className="w-3 h-3 text-indigo-600" />
                Temp Correction
              </span>
              <p className="font-bold text-text-primary mt-0.5">
                {snfFormula.enableTempCorrection ? 'Enabled' : 'Disabled'}
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-cream-dark border border-border-subtle">
              <span className="text-[11px] text-text-muted block">Ref Temp & Offset</span>
              <p className="font-mono font-bold text-text-primary mt-0.5">
                {snfFormula.referenceTempC}°C ± {snfFormula.tempCorrectionPerC}/°C
              </p>
            </div>
          </div>
        </ClayCard>

        {/* 2. Global Capture Configuration & Active Category Rate Charts */}
        <ClayCard className="p-5 bg-cream space-y-4">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-border-subtle">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-primary-orange" />
              <h3 className="text-sm font-bold text-text-primary uppercase tracking-wide">
                Measurement & Rate Matching Rules
              </h3>
            </div>
            <ClayBadge variant="neutral" size="sm">
              Capture v{effectiveConfig.versionNumber || 1} • {effectiveConfig.centerId ? 'Center' : 'Org-Wide'}
            </ClayBadge>
          </div>

          {/* Section A: Global Capture Configuration */}
          <div className="space-y-1.5 text-xs">
            <span className="text-[11px] font-bold uppercase tracking-wide text-text-muted block">
              Global Capture Configuration (Source: {effectiveConfig.source || 'ACTIVE_TENANT_CONFIG'})
            </span>
            <div className="flex items-center justify-between py-1.5 border-b border-border-subtle/50">
              <span className="text-text-secondary font-medium">Fat (%)</span>
              <span className="font-mono font-semibold text-text-primary">
                {effectiveConfig.fatEnabled ? 'Enabled' : 'Disabled'} •{' '}
                {effectiveConfig.fatRequired ? 'Globally Required' : 'Chart-Dependent'} • Range{' '}
                {effectiveConfig.fatMin ?? 2.0}%–{effectiveConfig.fatMax ?? 15.0}%
              </span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-border-subtle/50">
              <span className="text-text-secondary font-medium">SNF (%)</span>
              <span className="font-mono font-semibold text-text-primary">
                {effectiveConfig.snfEnabled ? 'Enabled' : 'Disabled'} •{' '}
                {!effectiveConfig.snfEnabled
                  ? 'Off'
                  : effectiveConfig.snfRequired
                  ? 'Globally Required'
                  : 'Optional / Chart-Driven'}{' '}
                • Range {effectiveConfig.snfMin ?? 6.5}%–{effectiveConfig.snfMax ?? 12.5}%
              </span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-border-subtle/50">
              <span className="text-text-secondary font-medium">Degree (CLR)</span>
              <span className="font-mono font-semibold text-text-primary">
                {effectiveConfig.degreeEnabled ? 'Enabled' : 'Disabled'} •{' '}
                {!effectiveConfig.degreeEnabled
                  ? 'Off'
                  : effectiveConfig.degreeRequired
                  ? 'Globally Required'
                  : 'Optional / Chart-Driven'}{' '}
                • Range {effectiveConfig.degreeMin ?? 15.0}–{effectiveConfig.degreeMax ?? 45.0} CLR
              </span>
            </div>
            <div className="flex items-center justify-between py-1 text-[11px] text-text-muted">
              <span>Pricing Axes Authority / Unit</span>
              <span className="font-mono">
                Category Chart • {(effectiveConfig as any).measurementUnit || 'LITERS'}
              </span>
            </div>
          </div>

          {/* Section B: Active Category Rate Charts */}
          <div className="space-y-2 text-xs pt-1">
            <span className="text-[11px] font-bold uppercase tracking-wide text-text-muted block">
              Active Category Rate Charts (Authoritative Pricing Axes)
            </span>
            <div className="overflow-x-auto rounded-xl border border-border-subtle bg-white">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr className="border-b border-border-subtle bg-dfarm-surface-alt text-text-secondary">
                    <th className="py-1.5 px-2.5 font-bold">Category</th>
                    <th className="py-1.5 px-2.5 font-bold">Active Chart</th>
                    <th className="py-1.5 px-2.5 font-bold">Axes</th>
                    <th className="py-1.5 px-2.5 font-bold">Version</th>
                    <th className="py-1.5 px-2.5 font-bold">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {(['COW', 'BUFFALO'] as const).map((cat) => {
                    const chartCandidate = rateCharts?.[cat] ? [rateCharts[cat]!] : []
                    const sel = selectActiveRateChartForCategory(chartCandidate, {
                      milkCategory: cat,
                      centerId:
                        operator?.centerId ||
                        effectiveConfig.centerId ||
                        rateCharts?.[cat]?.centerId ||
                        undefined,
                      referenceDate: serverTimeContext?.businessDate,
                    })
                    const req = resolveCategoryMeasurementRequirements({
                      config: effectiveConfig,
                      chart: sel.chart,
                      milkCategory: cat,
                      referenceDate: serverTimeContext?.businessDate,
                    })
                    const chart = sel.chart
                    const chartLabel = chart
                      ? chart.name || `${cat} ${chart.centerId ? 'Center' : 'Org'} Chart`
                      : 'Unavailable'
                    const axesLabel = req.chartAxesMode || chart?.axesMode || '—'
                    const verLabel = chart ? `v${chart.versionNumber || chart.version || 1}` : '—'
                    const statusVariant =
                      req.hasActiveChart && req.compatibility.isCompatible
                        ? 'success'
                        : 'danger'
                    const statusText = !req.hasActiveChart
                      ? req.chartStatus
                      : !req.compatibility.isCompatible
                      ? 'MISMATCH'
                      : `ACTIVE (${chart?.centerId ? 'Center' : 'Org'})`

                    return (
                      <tr key={cat} className="border-b border-border-subtle/50 last:border-b-0">
                        <td className="py-1.5 px-2.5 font-bold text-text-primary">{cat}</td>
                        <td className="py-1.5 px-2.5 text-text-secondary">{chartLabel}</td>
                        <td className="py-1.5 px-2.5 font-mono font-bold text-text-primary">{axesLabel}</td>
                        <td className="py-1.5 px-2.5 font-mono">{verLabel}</td>
                        <td className="py-1.5 px-2.5">
                          <ClayBadge variant={statusVariant} size="sm">
                            {statusText}
                          </ClayBadge>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {(dairySalesRates.COW || dairySalesRates.BUFFALO) && (
              <div className="flex items-center justify-between py-1 text-[11px] text-text-muted">
                <span>Dairy Debit Sale Rates</span>
                <span className="font-mono">
                  {dairySalesRates.COW ? `COW ₹${dairySalesRates.COW.ratePerLiter.toFixed(2)}` : ''}{' '}
                  {dairySalesRates.BUFFALO ? `• BUF ₹${dairySalesRates.BUFFALO.ratePerLiter.toFixed(2)}` : ''}
                </span>
              </div>
            )}
          </div>
        </ClayCard>

        {/* 3. Validation Boundaries */}
        <ClayCard className="p-5 bg-cream space-y-3">
          <div className="flex items-center gap-2 pb-2.5 border-b border-border-subtle">
            <ShieldCheck className="w-4 h-4 text-primary-orange" />
            <h3 className="text-sm font-bold text-text-primary uppercase tracking-wide">
              Validation Boundaries
            </h3>
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-xs text-center">
            <div className="p-3 rounded-xl bg-white border border-border-subtle">
              <span className="text-[11px] text-text-muted block">Fat % Range</span>
              <span className="font-mono font-bold text-text-primary mt-1 block">
                {effectiveConfig.fatMin ?? 2.0}% – {effectiveConfig.fatMax ?? 15.0}%
              </span>
            </div>
            <div className="p-3 rounded-xl bg-white border border-border-subtle">
              <span className="text-[11px] text-text-muted block">SNF % Range</span>
              <span className="font-mono font-bold text-text-primary mt-1 block">
                {effectiveConfig.snfMin ?? 6.0}% – {effectiveConfig.snfMax ?? 12.0}%
              </span>
            </div>
            <div className="p-3 rounded-xl bg-white border border-border-subtle">
              <span className="text-[11px] text-text-muted block">CLR Range</span>
              <span className="font-mono font-bold text-text-primary mt-1 block">
                {effectiveConfig.degreeMin ?? snfFormula.minValidClr ?? 15} –{' '}
                {effectiveConfig.degreeMax ?? snfFormula.maxValidClr ?? 45}
              </span>
            </div>
          </div>

          <p className="text-[11px] text-text-secondary">
            Zero or negative readings are rejected automatically when a field is enabled/required. Manual overrides with hardware active capture operator provenance and reason metadata.
          </p>
        </ClayCard>

        {/* 4. Automated Shift Schedule & Terminal Info */}
        <ClayCard className="p-5 bg-cream space-y-3">
          <div className="flex items-center gap-2 pb-2.5 border-b border-border-subtle">
            <Clock className="w-4 h-4 text-primary-orange" />
            <h3 className="text-sm font-bold text-text-primary uppercase tracking-wide">
              Automated Shift Windows & Terminal
            </h3>
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex justify-between py-1 border-b border-border-subtle/50">
              <span className="text-text-muted">Morning Shift Window:</span>
              <span className="font-mono font-bold text-text-primary">
                {formatHourClock(morningStart)} – {formatHourClock(morningEnd)}
              </span>
            </div>
            <div className="flex justify-between py-1 border-b border-border-subtle/50">
              <span className="text-text-muted">Evening Shift Window:</span>
              <span className="font-mono font-bold text-text-primary">
                {formatHourClock(eveningStart)} – {formatHourClock(eveningEnd)}
              </span>
            </div>
            <div className="flex justify-between py-1 border-b border-border-subtle/50">
              <span className="text-text-muted">Authoritative Timezone:</span>
              <span className="font-mono font-bold text-text-primary">
                {serverTimeContext?.timezone || operator?.timezone || 'Asia/Kolkata'}
              </span>
            </div>
            <div className="flex justify-between py-1 border-b border-border-subtle/50">
              <span className="text-text-muted">Terminal / Center:</span>
              <span className="font-mono text-text-primary">
                {operator?.deviceId || 'KIOSK_MAIN'} ({operator?.centerCode || operator?.centerName || 'Main Center'})
              </span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-text-muted">Build Version:</span>
              <span className="font-mono text-text-muted">
                {pwaInfo.buildVersion || 'dev'}
              </span>
            </div>
          </div>
        </ClayCard>
      </div>

      {/* 5. Hardware Connection Diagnostics Summary */}
      <ClayCard className="p-5 bg-cream space-y-3">
        <div className="flex items-center justify-between pb-2.5 border-b border-border-subtle">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-primary-orange" />
            <h3 className="text-sm font-bold text-text-primary uppercase tracking-wide">
              Hardware Connection Diagnostics
            </h3>
          </div>
          <ClayButton
            variant="outline"
            size="sm"
            onClick={() => openOverlay('DEVICES')}
            className="text-xs flex items-center gap-1.5"
          >
            <Wrench className="w-3.5 h-3.5" />
            <span>Open Full Hardware Diagnostics (F4)</span>
          </ClayButton>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {devices.map((d) => (
            <div
              key={d.id}
              className="p-3 rounded-xl bg-white border border-border-subtle flex items-center justify-between gap-2 text-xs"
            >
              <div className="min-w-0">
                <p className="font-bold text-text-primary truncate">{d.name}</p>
                <p className="text-[11px] font-mono text-text-muted truncate">{d.portOrEndpoint}</p>
              </div>
              <ClayBadge variant={d.status === 'CONNECTED' ? 'success' : 'danger'} size="sm">
                {d.status}
              </ClayBadge>
            </div>
          ))}
        </div>
      </ClayCard>
    </div>
  )
}
