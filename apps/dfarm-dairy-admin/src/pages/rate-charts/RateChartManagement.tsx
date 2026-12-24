import React, { useMemo, useState } from 'react'
import { useQuery, useQueries, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@/api'
import { getApiBaseUrl, classifyOcrError } from '@/api/client'
import { useAuth, formatDateInTz } from '@/context/AuthContext'
import { prepareOcrFilePayload, cropImageDataUrl, type CropPercentBox } from '@/utils/ocrImage'
import type { MilkRateChart, RateAxesMode } from '@/types'
import {
  derivePricingAxesMode,
  getRateMatrixAxisBounds,
  validateChartAxesAgainstMeasurementConfig,
  analyzeRateMatrixCompleteness,
  type MeasurementBoundsOverride,
  type RateMatrixCompletenessSummary,
} from '@dfarm/shared-types'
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
import {
  TrendingUp,
  PlusCircle,
  CheckCircle2,
  Shield,
  Eye,
  Edit3,
  Send,
  ShieldCheck,
  UploadCloud,
  Grid,
  Calculator,
  AlertTriangle,
  Sparkles,
  RefreshCw,
} from 'lucide-react'

type ManagementMode = 'EXISTING' | 'MANUAL_MATRIX' | 'VISION_OCR' | 'AUTO_BUILDER'

function unwrapMeasurementConfig(res: any): any | null {
  if (!res || typeof res !== 'object') return null
  if (res.data?.activeConfig && typeof res.data.activeConfig === 'object') return res.data.activeConfig
  if (res.activeConfig && typeof res.activeConfig === 'object') return res.activeConfig
  if ('fatEnabled' in res || 'pricingAxesMode' in res || 'snfUsedForRate' in res) return res
  return null
}

interface EditableOcrCell {
  id: string
  fatPercentage: string
  snfPercentage: string
  degreePercentage: string
  ratePerUnit: string
  confidence: number | null
  status: 'VALID' | 'UNCERTAIN' | 'MISSING' | 'INVALID'
  reasons: string[]
}

function buildNumberSeries(minVal: number, maxVal: number, stepVal: number, maxCount = 70): number[] {
  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal) || !Number.isFinite(stepVal) || stepVal <= 0 || maxVal < minVal) {
    return []
  }
  const out: number[] = []
  for (let v = minVal; v <= maxVal + 0.0001 && out.length < maxCount; v += stepVal) {
    out.push(Math.round(v * 100) / 100)
  }
  return out
}

function roundHalfUp2(val: number): number {
  if (!Number.isFinite(val)) return 0
  return Number(`${Math.round(Number(`${val.toFixed(8)}e2`))}e-2`)
}

function makeCellKey(fat: number, snf: number | null, degree: number | null): string {
  return `${fat.toFixed(2)}|${snf === null ? 'NONE' : snf.toFixed(2)}|${degree === null ? 'NONE' : degree.toFixed(2)}`
}

function getMatrixAxisBounds(category: 'COW' | 'BUFFALO', override?: MeasurementBoundsOverride | null) {
  return getRateMatrixAxisBounds(category, override)
}

function extractBoundsOverride(mc: any): MeasurementBoundsOverride | null {
  if (!mc || typeof mc !== 'object') return null
  return {
    fatMin: mc.fatMin != null ? Number(mc.fatMin) : null,
    fatMax: mc.fatMax != null ? Number(mc.fatMax) : null,
    snfMin: mc.snfMin != null ? Number(mc.snfMin) : null,
    snfMax: mc.snfMax != null ? Number(mc.snfMax) : null,
    degreeMin: mc.degreeMin != null ? Number(mc.degreeMin) : null,
    degreeMax: mc.degreeMax != null ? Number(mc.degreeMax) : null,
  }
}

function revalidateOcrRows(
  rows: EditableOcrCell[],
  milkCategory: 'COW' | 'BUFFALO',
  axesMode: RateAxesMode,
  boundsOverride?: MeasurementBoundsOverride | null
): EditableOcrCell[] {
  const bounds = getMatrixAxisBounds(milkCategory, boundsOverride)
  const coordCounts = new Map<string, number>()

  for (const row of rows) {
    const fStr = row.fatPercentage.trim()
    const sStr = row.snfPercentage.trim()
    const dStr = row.degreePercentage.trim()
    const f = fStr ? Math.round(Number(fStr) * 10) / 10 : NaN
    const s = axesMode === 'FAT_ONLY' ? null : (sStr ? Math.round(Number(sStr) * 10) / 10 : NaN)
    const d = axesMode === 'FAT_SNF_DEGREE' ? (dStr ? Math.round(Number(dStr) * 10) / 10 : NaN) : null
    if (Number.isFinite(f) && (s === null || Number.isFinite(s)) && (d === null || Number.isFinite(d))) {
      const k = `${f.toFixed(1)}_${s !== null ? s.toFixed(1) : 'NA'}_${d !== null ? d.toFixed(1) : 'NA'}`
      coordCounts.set(k, (coordCounts.get(k) || 0) + 1)
    }
  }

  return rows.map((row) => {
    const reasons: string[] = []
    let status: EditableOcrCell['status'] = 'VALID'
    const fStr = row.fatPercentage.trim()
    const sStr = row.snfPercentage.trim()
    const dStr = row.degreePercentage.trim()
    const rStr = row.ratePerUnit.trim()

    const f = fStr ? Number(fStr) : NaN
    const s = axesMode === 'FAT_ONLY' ? null : (sStr ? Number(sStr) : NaN)
    const d = axesMode === 'FAT_SNF_DEGREE' ? (dStr ? Number(dStr) : NaN) : null
    const r = rStr ? Number(rStr) : NaN

    if (!fStr || !Number.isFinite(f)) {
      status = 'INVALID'
      reasons.push('Missing Fat %')
    } else if (Math.round(f * 10) / 10 < bounds.fat.min || Math.round(f * 10) / 10 > bounds.fat.max) {
      status = 'INVALID'
      reasons.push(`Fat ${f}% out of bounds (${bounds.fat.min}-${bounds.fat.max}%)`)
    }

    if (axesMode !== 'FAT_ONLY') {
      if (!sStr || s === null || !Number.isFinite(s)) {
        status = 'INVALID'
        reasons.push('Missing SNF %')
      } else if (Math.round(s * 10) / 10 < bounds.snf.min || Math.round(s * 10) / 10 > bounds.snf.max) {
        status = 'INVALID'
        reasons.push(`SNF ${s}% out of bounds (${bounds.snf.min}-${bounds.snf.max}%)`)
      }
    }

    if (axesMode === 'FAT_SNF_DEGREE') {
      if (!dStr || d === null || !Number.isFinite(d)) {
        status = 'INVALID'
        reasons.push('Missing Degree (CLR)')
      } else if (Math.round(d * 10) / 10 < bounds.degree.min || Math.round(d * 10) / 10 > bounds.degree.max) {
        status = 'INVALID'
        reasons.push(`Degree ${d} CLR out of bounds (${bounds.degree.min}-${bounds.degree.max})`)
      }
    }

    if (!rStr) {
      if (status === 'VALID') status = 'MISSING'
      reasons.push('Rate value missing')
    } else if (!Number.isFinite(r) || r <= 0 || r > 500) {
      status = 'INVALID'
      reasons.push('Rate must be > 0 and <= 500')
    }

    if (Number.isFinite(f) && (s === null || Number.isFinite(s)) && (d === null || Number.isFinite(d))) {
      const rf = Math.round(f * 10) / 10
      const rs = s !== null ? Math.round(s * 10) / 10 : null
      const rd = d !== null ? Math.round(d * 10) / 10 : null
      const k = `${rf.toFixed(1)}_${rs !== null ? rs.toFixed(1) : 'NA'}_${rd !== null ? rd.toFixed(1) : 'NA'}`
      if ((coordCounts.get(k) || 0) > 1) {
        if (status === 'VALID') status = 'UNCERTAIN'
        reasons.push('Duplicate axis coordinate')
      }
    }

    return { ...row, status, reasons }
  })
}

export const RateChartManagement: React.FC = () => {
  const queryClient = useQueryClient()
  const { user, timezone, hasPermission } = useAuth()

  const canCreateRate = hasPermission('CREATE_RATE_CHART')
  const canEditRate = hasPermission('EDIT_RATE_CHART')
  const canSubmitRate = hasPermission('SUBMIT_RATE_CHART')
  const canApproveRate = hasPermission('APPROVE_RATE_CHART')
  const canPublishRate = hasPermission('PUBLISH_RATE_CHART')

  const [mode, setMode] = useState<ManagementMode>('EXISTING')
  const [notice, setNotice] = useState<{ type: 'success' | 'danger'; message: string } | null>(null)
  const [selectedChart, setSelectedChart] = useState<MilkRateChart | null>(null)
  const [showMatrixModal, setShowMatrixModal] = useState(false)
  const [showActivateModal, setShowActivateModal] = useState(false)
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null)

  // Existing chart filters
  const [filterCategory, setFilterCategory] = useState<'ALL' | 'COW' | 'BUFFALO'>('ALL')
  const [filterScope, setFilterScope] = useState<'ALL' | 'ORGANIZATION_WIDE' | 'CENTER_SPECIFIC'>('ALL')
  const [filterCenterId, setFilterCenterId] = useState<string>('')

  // Matrix preview live rate check state
  const [previewFat, setPreviewFat] = useState('4.0')
  const [previewSnf, setPreviewSnf] = useState('8.5')
  const [previewDegree, setPreviewDegree] = useState('28.0')
  const [previewWeight, setPreviewWeight] = useState('10')
  const [previewCalcResult, setPreviewCalcResult] = useState<{
    ratePerLiter: number
    totalPayable: number
    rule?: string
  } | null>(null)
  const [previewCalcError, setPreviewCalcError] = useState<string | null>(null)

  // Manual Matrix Builder state
  const [title, setTitle] = useState('')
  const [milkCategory, setMilkCategory] = useState<'COW' | 'BUFFALO'>('COW')
  const [targetCenterId, setTargetCenterId] = useState<string>('')
  const [axesMode, setAxesMode] = useState<RateAxesMode>('FAT_SNF')
  const [manualCreationType, setManualCreationType] = useState<'MATRIX' | 'FORMULA'>('MATRIX')
  const [minFat, setMinFat] = useState('3.0')
  const [maxFat, setMaxFat] = useState('4.5')
  const [fatStep, setFatStep] = useState('0.5')
  const [minSnf, setMinSnf] = useState('8.0')
  const [maxSnf, setMaxSnf] = useState('9.0')
  const [snfStep, setSnfStep] = useState('0.5')
  const [targetDegree, setTargetDegree] = useState('28.0')
  const [minDegree, setMinDegree] = useState('26.0')
  const [maxDegree, setMaxDegree] = useState('30.0')
  const [degreeStep, setDegreeStep] = useState('2.0')
  const [baseRate, setBaseRate] = useState('36.00')
  const [fatFactor, setFatFactor] = useState('4.2')
  const [snfFactor, setSnfFactor] = useState('1.8')
  const [degreeFactor, setDegreeFactor] = useState('0.5')
  const [modalDegreeSlice, setModalDegreeSlice] = useState<string>('')
  const [effectiveDate, setEffectiveDate] = useState(() => formatDateInTz(new Date(), timezone))
  const [changeNotes, setChangeNotes] = useState('')
  const [matrixInputs, setMatrixInputs] = useState<Record<string, string>>({})

  // Vision OCR state & lifecycle tracking
  const [ocrTitle, setOcrTitle] = useState('')
  const [ocrMilkCategory, setOcrMilkCategory] = useState<'COW' | 'BUFFALO'>('COW')
  const [ocrTargetCenterId, setOcrTargetCenterId] = useState<string>('')
  const [ocrEffectiveDate, setOcrEffectiveDate] = useState(() => formatDateInTz(new Date(), timezone))
  const [ocrFileName, setOcrFileName] = useState<string>('')
  const [ocrLoading, setOcrLoading] = useState(false)
  const [ocrLifecycleStage, setOcrLifecycleStage] = useState<
    'IDLE' | 'PREPROCESSING' | 'UPLOADING' | 'PROCESSING' | 'RETRY_WAIT' | 'COMPLETED' | 'CANCELLED' | 'FAILED'
  >('IDLE')
  const [ocrProgress, setOcrProgress] = useState<{
    jobId?: string
    stage: string
    progressPercent: number
  } | null>(null)
  const [lastOcrPayload, setLastOcrPayload] = useState<{
    fileBase64: string
    originalDataUrl: string
    mimeType: string
    originalMimeType: string
    fileName: string
    idempotencyKey: string
    originalBytes?: number
    finalBytes?: number
    originalWidth?: number | null
    originalHeight?: number | null
    processedWidth?: number | null
    processedHeight?: number | null
    exifOrientation?: number
    preprocessingDurationMs?: number | null
  } | null>(null)
  const [showCropControls, setShowCropControls] = useState(false)
  const [cropBox, setCropBox] = useState<CropPercentBox>({
    topPct: 0,
    rightPct: 0,
    bottomPct: 0,
    leftPct: 0,
  })
  const [ocrDiagnostics, setOcrDiagnostics] = useState<{
    requestId?: string
    jobId?: string
    scopeType?: string
    sourceMimeType?: string
    sourceWidth?: number | null
    sourceHeight?: number | null
    sourceSizeBytes?: number | null
    preprocessingDurationMs?: number | null
    providerDurationMs?: number | null
    totalDurationMs?: number | null
    providerHttpStatus?: number | null
    timeoutLayer?: string | null
    failureLayer?: string | null
    errorCode?: string | null
    rawErrorCode?: string | null
    retryCount: number
    retryable: boolean
    legacySyncFallback?: boolean
    apiBaseUrl?: string
  } | null>(null)
  const [ocrError, setOcrError] = useState<{
    code?: string
    rawCode?: string
    message: string
    details?: Record<string, any>
  } | null>(null)
  const [ocrMeta, setOcrMeta] = useState<{
    provider: string
    modelId: string
    axesMode: RateAxesMode
    detectedMilkCategory?: 'COW' | 'BUFFALO' | null
    detectedAxesMode?: RateAxesMode | null
    targetMilkCategory?: 'COW' | 'BUFFALO'
    targetAxesMode?: RateAxesMode
    categoryMismatch?: boolean
    axesMismatch?: boolean
    sourceDocumentTitle?: string | null
    printedEffectiveDate?: string | null
    matrixCompleteness?: RateMatrixCompletenessSummary
    warnings: string[]
    summary: {
      totalExtracted: number
      validCount: number
      uncertainCount: number
      missingCount: number
      invalidCount: number
    }
  } | null>(null)
  const [ocrCells, setOcrCells] = useState<EditableOcrCell[]>([])
  const [ocrConfirmed, setOcrConfirmed] = useState(false)
  const [ocrDraftSavedKey, setOcrDraftSavedKey] = useState<string | null>(null)

  const ocrInFlightRef = React.useRef(false)
  const ocrAbortControllerRef = React.useRef<AbortController | null>(null)
  const ocrRequestSeqRef = React.useRef(0)
  const ocrDraftLockRef = React.useRef(false)

  React.useEffect(() => {
    return () => {
      ocrRequestSeqRef.current += 1
      ocrAbortControllerRef.current?.abort()
    }
  }, [])

  // Automatic Rate Chart Builder state
  const [autoTitle, setAutoTitle] = useState('')
  const [autoMilkCategory, setAutoMilkCategory] = useState<'COW' | 'BUFFALO'>('COW')
  const [autoTargetCenterId, setAutoTargetCenterId] = useState<string>('')
  const [autoAxesMode, setAutoAxesMode] = useState<RateAxesMode>('FAT_SNF')
  const [autoOutputType, setAutoOutputType] = useState<'GRID' | 'FORMULA'>('GRID')
  const [autoBaseRate, setAutoBaseRate] = useState('36.00')
  const [autoBaseFat, setAutoBaseFat] = useState('3.5')
  const [autoBaseSnf, setAutoBaseSnf] = useState('8.5')
  const [autoBaseDegree, setAutoBaseDegree] = useState('28.0')
  const [autoFatFactor, setAutoFatFactor] = useState('4.2')
  const [autoSnfFactor, setAutoSnfFactor] = useState('1.8')
  const [autoDegreeFactor, setAutoDegreeFactor] = useState('0.5')
  const [autoMinFloorRate, setAutoMinFloorRate] = useState('1.00')
  const [autoMinFat, setAutoMinFat] = useState('3.0')
  const [autoMaxFat, setAutoMaxFat] = useState('5.5')
  const [autoFatStep, setAutoFatStep] = useState('0.5')
  const [autoMinSnf, setAutoMinSnf] = useState('7.5')
  const [autoMaxSnf, setAutoMaxSnf] = useState('9.5')
  const [autoSnfStep, setAutoSnfStep] = useState('0.5')
  const [autoMinDegree, setAutoMinDegree] = useState('26.0')
  const [autoMaxDegree, setAutoMaxDegree] = useState('30.0')
  const [autoDegreeStep, setAutoDegreeStep] = useState('2.0')
  const [autoPreviewDegreeSlice, setAutoPreviewDegreeSlice] = useState('28.0')
  const [autoEffectiveDate, setAutoEffectiveDate] = useState(() => formatDateInTz(new Date(), timezone))
  const [autoChangeNotes, setAutoChangeNotes] = useState('')

  const { data: rateResponse, isLoading } = useQuery({
    queryKey: ['rateCharts'],
    queryFn: api.rateCharts.getAllWithMeta,
  })
  const { data: centers = [] } = useQuery({
    queryKey: ['centers'],
    queryFn: api.centers.getAll,
  })
  const { data: mcResp } = useQuery({
    queryKey: ['rateChartMeasurementConfig', user?.dairyId, 'ORG_WIDE'],
    enabled: Boolean(user?.dairyId),
    queryFn: async () => {
      const res = await api.measurementConfig.get(user!.dairyId)
      return unwrapMeasurementConfig(res)
    },
  })
  const { data: manualCenterMcResp } = useQuery({
    queryKey: ['rateChartMeasurementConfig', user?.dairyId, targetCenterId],
    enabled: Boolean(user?.dairyId && targetCenterId),
    queryFn: async () => {
      const res = await api.measurementConfig.get(user!.dairyId, targetCenterId)
      return unwrapMeasurementConfig(res)
    },
  })
  const { data: ocrCenterMcResp } = useQuery({
    queryKey: ['rateChartMeasurementConfig', user?.dairyId, ocrTargetCenterId],
    enabled: Boolean(user?.dairyId && ocrTargetCenterId),
    queryFn: async () => {
      const res = await api.measurementConfig.get(user!.dairyId, ocrTargetCenterId)
      return unwrapMeasurementConfig(res)
    },
  })
  const { data: autoCenterMcResp } = useQuery({
    queryKey: ['rateChartMeasurementConfig', user?.dairyId, autoTargetCenterId],
    enabled: Boolean(user?.dairyId && autoTargetCenterId),
    queryFn: async () => {
      const res = await api.measurementConfig.get(user!.dairyId, autoTargetCenterId)
      return unwrapMeasurementConfig(res)
    },
  })

  const effectiveManualMc = manualCenterMcResp || mcResp
  const effectiveOcrMc = ocrCenterMcResp || mcResp
  const effectiveAutoMc = autoCenterMcResp || mcResp

  const effectiveManualAxesMode: RateAxesMode = effectiveManualMc
    ? ((effectiveManualMc.pricingAxesMode as RateAxesMode) || derivePricingAxesMode(effectiveManualMc))
    : axesMode
  const effectiveOcrAxesMode: RateAxesMode = effectiveOcrMc
    ? ((effectiveOcrMc.pricingAxesMode as RateAxesMode) || derivePricingAxesMode(effectiveOcrMc))
    : axesMode
  const effectiveAutoAxesMode: RateAxesMode = effectiveAutoMc
    ? ((effectiveAutoMc.pricingAxesMode as RateAxesMode) || derivePricingAxesMode(effectiveAutoMc))
    : autoAxesMode

  React.useEffect(() => {
    if (!editingDraftId && effectiveManualMc) {
      setAxesMode(effectiveManualAxesMode)
    }
  }, [effectiveManualMc, effectiveManualAxesMode, editingDraftId])

  React.useEffect(() => {
    if (!editingDraftId && effectiveAutoMc) {
      setAutoAxesMode(effectiveAutoAxesMode)
    }
  }, [effectiveAutoMc, effectiveAutoAxesMode, editingDraftId])

  // Warm up backend/Render Free Tier as soon as Vision OCR mode opens so file upload doesn't hit a sleeping container
  React.useEffect(() => {
    if (mode !== 'VISION_OCR') return
    if ((import.meta as any).env?.MODE === 'test') return
    try {
      void fetch(`${getApiBaseUrl()}/health/live`, { method: 'GET' }).catch(() => {})
    } catch {
      // ignore warm-up errors
    }
  }, [mode])

  const charts = rateResponse?.charts || []
  const checkerMeta = rateResponse?.meta || { canSelfApprove: false, otherCheckersCount: 1 }

  const activeCenterIds = useMemo(() => {
    const ids = new Set<string>()
    if (filterCenterId) ids.add(filterCenterId)
    for (const c of charts) {
      if (c.status === 'ACTIVE' && c.centerId) ids.add(c.centerId)
    }
    return Array.from(ids)
  }, [charts, filterCenterId])

  const activeCenterMcQueries = useQueries({
    queries: activeCenterIds.map((cid) => ({
      queryKey: ['rateChartMeasurementConfig', user?.dairyId, cid],
      enabled: Boolean(user?.dairyId && cid),
      queryFn: async () => {
        const res = await api.measurementConfig.get(user!.dairyId, cid)
        return unwrapMeasurementConfig(res)
      },
    })),
  })

  const centerMcMap = useMemo(() => {
    const map = new Map<string, any>()
    activeCenterIds.forEach((cid, idx) => {
      const cfg = activeCenterMcQueries[idx]?.data
      if (cfg) map.set(cid, cfg)
    })
    return map
  }, [activeCenterIds, activeCenterMcQueries])

  const resolveConfigForScope = (centerId?: string | null): any | null => {
    return (centerId && centerMcMap.get(centerId)) || mcResp || null
  }

  const resolveExpectedAxesForScope = (centerId?: string | null): RateAxesMode | null => {
    const cfg = resolveConfigForScope(centerId)
    if (!cfg) return null
    return ((cfg.pricingAxesMode as RateAxesMode) || derivePricingAxesMode(cfg))
  }

  const mismatchedActiveCharts = useMemo(() => {
    return charts
      .filter((c) => c.status === 'ACTIVE')
      .map((c) => {
        const cfg = resolveConfigForScope(c.centerId)
        const expected = resolveExpectedAxesForScope(c.centerId)
        const chartAxes = (c.axesMode || 'FAT_SNF') as RateAxesMode
        if (!cfg || !expected) return null
        const compat = validateChartAxesAgainstMeasurementConfig(chartAxes, cfg)
        if (compat.isCompatible) return null
        return { chart: c, chartAxes, expectedAxes: expected, reason: compat.reason }
      })
      .filter(
        (item): item is { chart: MilkRateChart; chartAxes: RateAxesMode; expectedAxes: RateAxesMode; reason: string | undefined } =>
          item !== null
      )
  }, [charts, centerMcMap, mcResp])

  const filteredCharts = useMemo(() => {
    return charts.filter((c) => {
      if (filterCategory !== 'ALL' && c.milkCategory !== filterCategory) return false
      if (filterScope !== 'ALL' && (c.centerScope || 'ORGANIZATION_WIDE') !== filterScope) return false
      if (filterCenterId && c.centerId !== filterCenterId) return false
      return true
    })
  }, [charts, filterCategory, filterScope, filterCenterId])

  const resolveEffectiveLiveChart = (category: 'COW' | 'BUFFALO') => {
    if (filterCenterId) {
      return (
        charts.find((c) => c.milkCategory === category && c.status === 'ACTIVE' && c.centerId === filterCenterId) ||
        charts.find((c) => c.milkCategory === category && c.status === 'ACTIVE' && !c.centerId)
      )
    }
    return (
      charts.find((c) => c.milkCategory === category && c.status === 'ACTIVE' && !c.centerId) ||
      charts.find((c) => c.milkCategory === category && c.status === 'ACTIVE')
    )
  }

  const activeCowChart = resolveEffectiveLiveChart('COW')
  const activeBuffaloChart = resolveEffectiveLiveChart('BUFFALO')
  const activeCowCfg = activeCowChart ? resolveConfigForScope(activeCowChart.centerId) : resolveConfigForScope(filterCenterId || null)
  const activeBuffaloCfg = activeBuffaloChart ? resolveConfigForScope(activeBuffaloChart.centerId) : resolveConfigForScope(filterCenterId || null)
  const cowChartMismatched = Boolean(
    activeCowChart &&
      activeCowCfg &&
      !validateChartAxesAgainstMeasurementConfig((activeCowChart.axesMode || 'FAT_SNF') as RateAxesMode, activeCowCfg).isCompatible
  )
  const buffaloChartMismatched = Boolean(
    activeBuffaloChart &&
      activeBuffaloCfg &&
      !validateChartAxesAgainstMeasurementConfig((activeBuffaloChart.axesMode || 'FAT_SNF') as RateAxesMode, activeBuffaloCfg).isCompatible
  )

  const { data: modalCellsData, isLoading: loadingModalCells } = useQuery({
    queryKey: ['rateChartCells', selectedChart?.versionId],
    enabled: Boolean(showMatrixModal && selectedChart?.versionId),
    queryFn: async () => {
      if (!selectedChart?.versionId) return null
      if (Array.isArray(selectedChart.cells) && selectedChart.cells.length > 0) {
        return {
          axesMode: (selectedChart.axesMode || 'FAT_SNF') as RateAxesMode,
          cells: selectedChart.cells,
        }
      }
      const res = await api.rateCharts.getCells(selectedChart.versionId)
      return {
        axesMode: res.data.axesMode,
        cells: res.data.cells,
      }
    },
  })

  // Dynamic rows & columns for Manual Matrix grid
  const fatAxisValues = useMemo(
    () => buildNumberSeries(Number(minFat), Number(maxFat), Number(fatStep), 40),
    [minFat, maxFat, fatStep]
  )
  const snfAxisValues = useMemo(
    () => (axesMode === 'FAT_ONLY' ? [] : buildNumberSeries(Number(minSnf), Number(maxSnf), Number(snfStep), 30)),
    [axesMode, minSnf, maxSnf, snfStep]
  )
  const degreeAxisValues = useMemo(
    () => (axesMode === 'FAT_SNF_DEGREE' ? buildNumberSeries(Number(minDegree), Number(maxDegree), Number(degreeStep), 15) : []),
    [axesMode, minDegree, maxDegree, degreeStep]
  )

  const currentConfiguredDegree = useMemo(() => {
    const num = Number(targetDegree)
    return Number.isFinite(num) && num > 0 ? num : (degreeAxisValues[0] ?? 28.0)
  }, [targetDegree, degreeAxisValues])

  // Automatic Rate Chart Builder generated series & cells
  const autoFatSeries = useMemo(
    () => buildNumberSeries(Number(autoMinFat), Number(autoMaxFat), Number(autoFatStep), 70),
    [autoMinFat, autoMaxFat, autoFatStep]
  )
  const autoSnfSeries = useMemo(
    () => (autoAxesMode === 'FAT_ONLY' ? [] : buildNumberSeries(Number(autoMinSnf), Number(autoMaxSnf), Number(autoSnfStep), 55)),
    [autoAxesMode, autoMinSnf, autoMaxSnf, autoSnfStep]
  )
  const autoDegreeSeries = useMemo(
    () => (autoAxesMode === 'FAT_SNF_DEGREE' ? buildNumberSeries(Number(autoMinDegree), Number(autoMaxDegree), Number(autoDegreeStep), 20) : []),
    [autoAxesMode, autoMinDegree, autoMaxDegree, autoDegreeStep]
  )
  const autoActiveDegreeSlice = useMemo(() => {
    const num = Number(autoPreviewDegreeSlice)
    if (autoDegreeSeries.length > 0 && Number.isFinite(num) && autoDegreeSeries.includes(num)) {
      return num
    }
    return autoDegreeSeries[0] ?? Number(autoBaseDegree) ?? 28.0
  }, [autoPreviewDegreeSlice, autoDegreeSeries, autoBaseDegree])

  const autoGeneratedChart = useMemo(() => {
    const bounds = getMatrixAxisBounds(autoMilkCategory)
    const errors: string[] = []
    const br = Number(autoBaseRate)
    const bf = Number(autoBaseFat)
    const bs = autoAxesMode === 'FAT_ONLY' ? null : Number(autoBaseSnf)
    const bd = autoAxesMode === 'FAT_SNF_DEGREE' ? Number(autoBaseDegree) : null
    const ff = Number(autoFatFactor)
    const sf = autoAxesMode === 'FAT_ONLY' ? 0 : Number(autoSnfFactor)
    const df = autoAxesMode === 'FAT_SNF_DEGREE' ? Number(autoDegreeFactor) : 0
    const floorVal = Number(autoMinFloorRate)
    const minFloor = Number.isFinite(floorVal) && floorVal > 0 ? floorVal : 1.0

    if (!Number.isFinite(br) || br <= 0) errors.push('Base Rate must be > 0.')
    if (!Number.isFinite(bf) || bf < bounds.fat.min || bf > bounds.fat.max) {
      errors.push(`Base Fat % for ${autoMilkCategory} must be between ${bounds.fat.min}% and ${bounds.fat.max}%.`)
    }
    if (autoAxesMode !== 'FAT_ONLY' && (bs === null || !Number.isFinite(bs) || bs < bounds.snf.min || bs > bounds.snf.max)) {
      errors.push(`Base SNF % for ${autoMilkCategory} must be between ${bounds.snf.min}% and ${bounds.snf.max}%.`)
    }
    if (!Number.isFinite(ff) || ff <= 0) errors.push('Fat Increment Factor must be > 0.')
    if (autoAxesMode !== 'FAT_ONLY' && (!Number.isFinite(sf) || sf < 0)) errors.push('SNF Increment Factor must be >= 0.')
    if (autoAxesMode === 'FAT_SNF_DEGREE') {
      if (bd === null || !Number.isFinite(bd) || bd < bounds.degree.min || bd > bounds.degree.max) {
        errors.push(`Base Degree (CLR) must be between ${bounds.degree.min} and ${bounds.degree.max}.`)
      }
      if (!Number.isFinite(df) || df <= 0) {
        errors.push('Degree Factor (₹ per +1 CLR) must be > 0 for FAT_SNF_DEGREE mode.')
      }
    }

    if (autoFatSeries.length === 0) {
      errors.push('Define valid Min Fat, Max Fat, and Fat Step.')
    } else if (autoFatSeries.some((f) => f < bounds.fat.min || f > bounds.fat.max)) {
      errors.push(`Fat % range for ${autoMilkCategory} must be within ${bounds.fat.min}% - ${bounds.fat.max}%.`)
    }
    if (autoAxesMode !== 'FAT_ONLY') {
      if (autoSnfSeries.length === 0) {
        errors.push('Define valid Min SNF, Max SNF, and SNF Step.')
      } else if (autoSnfSeries.some((s) => s < bounds.snf.min || s > bounds.snf.max)) {
        errors.push(`SNF % range for ${autoMilkCategory} must be within ${bounds.snf.min}% - ${bounds.snf.max}%.`)
      }
    }
    if (autoAxesMode === 'FAT_SNF_DEGREE') {
      if (autoDegreeSeries.length === 0) {
        errors.push('Define valid Min CLR Degree, Max CLR Degree, and Degree Step.')
      } else if (autoDegreeSeries.some((d) => d < bounds.degree.min || d > bounds.degree.max)) {
        errors.push(`Degree (CLR) range must be within ${bounds.degree.min} - ${bounds.degree.max}.`)
      }
    }

    const cells: Array<{ fatPercentage: number; snfPercentage?: number | null; degreePercentage?: number | null; ratePerUnit: number }> = []
    const lookup = new Map<string, number>()

    if (errors.length === 0) {
      const MAX_CELLS = 5000
      if (autoAxesMode === 'FAT_ONLY') {
        for (const f of autoFatSeries) {
          if (cells.length >= MAX_CELLS) break
          const rate = roundHalfUp2(Math.max(minFloor, br + (f - bf) * ff))
          cells.push({ fatPercentage: f, snfPercentage: null, degreePercentage: null, ratePerUnit: rate })
          lookup.set(makeCellKey(f, null, null), rate)
        }
      } else if (autoAxesMode === 'FAT_SNF_DEGREE') {
        for (const d of autoDegreeSeries) {
          for (const f of autoFatSeries) {
            for (const s of autoSnfSeries) {
              if (cells.length >= MAX_CELLS) break
              const rate = roundHalfUp2(Math.max(minFloor, br + (f - bf) * ff + (s - (bs ?? s)) * sf + (d - (bd ?? d)) * df))
              cells.push({ fatPercentage: f, snfPercentage: s, degreePercentage: d, ratePerUnit: rate })
              lookup.set(makeCellKey(f, s, d), rate)
            }
          }
        }
      } else {
        for (const f of autoFatSeries) {
          for (const s of autoSnfSeries) {
            if (cells.length >= MAX_CELLS) break
            const rate = roundHalfUp2(Math.max(minFloor, br + (f - bf) * ff + (s - (bs ?? s)) * sf))
            cells.push({ fatPercentage: f, snfPercentage: s, degreePercentage: null, ratePerUnit: rate })
            lookup.set(makeCellKey(f, s, null), rate)
          }
        }
      }
    }

    const rates = cells.map((c) => c.ratePerUnit)
    const minRate = rates.length > 0 ? Math.min(...rates) : 0
    const maxRate = rates.length > 0 ? Math.max(...rates) : 0

    return {
      isValid: errors.length === 0 && cells.length > 0,
      errors,
      cells,
      lookup,
      minRate,
      maxRate,
    }
  }, [
    autoMilkCategory,
    autoAxesMode,
    autoBaseRate,
    autoBaseFat,
    autoBaseSnf,
    autoBaseDegree,
    autoFatFactor,
    autoSnfFactor,
    autoDegreeFactor,
    autoMinFloorRate,
    autoFatSeries,
    autoSnfSeries,
    autoDegreeSeries,
  ])

  // Validate manual matrix cells before draft save (aligned with backend validateRateMatrix)
  const manualMatrixValidation = useMemo(() => {
    const bounds = getMatrixAxisBounds(milkCategory)
    if (manualCreationType === 'FORMULA') {
      const errors: string[] = []
      const br = Number(baseRate)
      const ff = Number(fatFactor)
      const sf = axesMode === 'FAT_ONLY' ? 0 : Number(snfFactor)
      const f0 = Number(minFat)
      const s0 = axesMode === 'FAT_ONLY' ? null : Number(minSnf)
      if (!Number.isFinite(br) || br <= 0) errors.push('Base Rate must be > 0.')
      if (!Number.isFinite(f0) || f0 < 1.0 || f0 > 15.0) errors.push('Base/Min Fat must be between 1.0% and 15.0%.')
      if (s0 !== null && (!Number.isFinite(s0) || s0 < 4.0 || s0 > 15.0)) errors.push('Base/Min SNF must be between 4.0% and 15.0%.')
      if (!Number.isFinite(ff) || ff <= 0) errors.push('Fat Factor must be > 0.')
      if (axesMode !== 'FAT_ONLY' && (!Number.isFinite(sf) || sf < 0)) errors.push('SNF Factor must be >= 0.')
      if (axesMode === 'FAT_SNF_DEGREE') {
        const df = Number(degreeFactor)
        if (!Number.isFinite(currentConfiguredDegree) || currentConfiguredDegree < 10 || currentConfiguredDegree > 50) {
          errors.push('Base Degree (CLR) must be between 10 and 50.')
        }
        if (!Number.isFinite(df) || df <= 0) {
          errors.push('Degree Factor (₹ per +1 CLR) must be > 0 for FAT_SNF_DEGREE formula mode.')
        }
      }
      return { isValid: errors.length === 0, cells: [], missingCount: 0, invalidCount: 0, errors }
    }
    const cells: Array<{ fatPercentage: number; snfPercentage?: number | null; degreePercentage?: number | null; ratePerUnit: number }> = []
    let missingCount = 0
    let invalidCount = 0
    const errors: string[] = []
    const seenCoords = new Set<string>()

    if (fatAxisValues.length === 0) {
      errors.push('Define valid Min Fat, Max Fat, and Fat Step.')
    } else if (fatAxisValues.some((f) => f < bounds.fat.min || f > bounds.fat.max)) {
      errors.push(`Fat % values for ${milkCategory} must be within ${bounds.fat.min}% - ${bounds.fat.max}%.`)
    }
    if (axesMode !== 'FAT_ONLY') {
      if (snfAxisValues.length === 0) {
        errors.push('Define valid Min SNF, Max SNF, and SNF Step.')
      } else if (snfAxisValues.some((s) => s < bounds.snf.min || s > bounds.snf.max)) {
        errors.push(`SNF % values for ${milkCategory} must be within ${bounds.snf.min}% - ${bounds.snf.max}%.`)
      }
    }
    if (axesMode === 'FAT_SNF_DEGREE') {
      if (degreeAxisValues.length === 0) {
        errors.push('Define valid Min CLR Degree, Max CLR Degree, and Degree Step.')
      } else if (degreeAxisValues.some((d) => d < bounds.degree.min || d > bounds.degree.max)) {
        errors.push(`Degree (CLR) values must be within ${bounds.degree.min} - ${bounds.degree.max}.`)
      }
    }

    for (const f of fatAxisValues) {
      if (axesMode === 'FAT_ONLY') {
        const key = makeCellKey(f, null, null)
        const raw = matrixInputs[key]?.trim() || ''
        if (!raw) {
          missingCount++
        } else {
          const val = Number(raw)
          if (!Number.isFinite(val) || val <= 0) {
            invalidCount++
          } else {
            const dupKey = `${(Math.round(f * 10) / 10).toFixed(1)}_NA_NA`
            if (seenCoords.has(dupKey)) {
              errors.push(`Duplicate cell coordinate at Fat ${f.toFixed(1)}%`)
            } else {
              seenCoords.add(dupKey)
              cells.push({ fatPercentage: f, snfPercentage: null, degreePercentage: null, ratePerUnit: val })
            }
          }
        }
      } else {
        const degList = axesMode === 'FAT_SNF_DEGREE' && degreeAxisValues.length > 0 ? degreeAxisValues : [null]
        for (const s of snfAxisValues) {
          for (const d of degList) {
            const key = makeCellKey(f, s, d)
            const raw = matrixInputs[key]?.trim() || ''
            if (!raw) {
              missingCount++
            } else {
              const val = Number(raw)
              if (!Number.isFinite(val) || val <= 0) {
                invalidCount++
              } else {
                const dupKey = `${(Math.round(f * 10) / 10).toFixed(1)}_${(Math.round(s * 10) / 10).toFixed(1)}_${d !== null ? (Math.round(d * 10) / 10).toFixed(1) : 'NA'}`
                if (seenCoords.has(dupKey)) {
                  errors.push(`Duplicate cell coordinate at Fat ${f.toFixed(1)}%, SNF ${s.toFixed(1)}%`)
                } else {
                  seenCoords.add(dupKey)
                  cells.push({
                    fatPercentage: f,
                    snfPercentage: s,
                    degreePercentage: d,
                    ratePerUnit: val,
                  })
                }
              }
            }
          }
        }
      }
    }

    if (missingCount > 0) errors.push(`${missingCount} cell(s) have missing rates.`)
    if (invalidCount > 0) errors.push(`${invalidCount} cell(s) have invalid/non-positive rates (must be > 0).`)
    if (cells.length === 0) errors.push('Enter at least one valid positive rate cell.')

    return {
      isValid: errors.length === 0 && missingCount === 0 && invalidCount === 0 && cells.length > 0,
      cells,
      missingCount,
      invalidCount,
      errors,
    }
  }, [manualCreationType, milkCategory, baseRate, fatFactor, snfFactor, degreeFactor, minFat, minSnf, currentConfiguredDegree, fatAxisValues, snfAxisValues, degreeAxisValues, axesMode, matrixInputs])

  const createDraftMutation = useMutation({
    mutationFn: () => {
      if (editingDraftId) {
        return api.rateCharts.editDraftVersion(editingDraftId, {
          title: title.trim() || `${milkCategory} Rate Matrix`,
          axesMode,
          baseRatePerLiter:
            manualCreationType === 'FORMULA'
              ? parseFloat(baseRate)
              : manualMatrixValidation.cells[0]?.ratePerUnit,
          baseFat: manualCreationType === 'FORMULA' ? parseFloat(minFat) : fatAxisValues[0],
          baseSnf: axesMode === 'FAT_ONLY' ? null : (manualCreationType === 'FORMULA' ? parseFloat(minSnf) : (snfAxisValues[0] ?? null)),
          baseDegree: axesMode === 'FAT_SNF_DEGREE' ? currentConfiguredDegree : null,
          minFat: parseFloat(minFat),
          maxFat: parseFloat(maxFat),
          fatStep: parseFloat(fatStep),
          minSnf: axesMode === 'FAT_ONLY' ? null : parseFloat(minSnf),
          maxSnf: axesMode === 'FAT_ONLY' ? null : parseFloat(maxSnf),
          snfStep: parseFloat(snfStep),
          minDegree: axesMode === 'FAT_SNF_DEGREE' ? parseFloat(minDegree) : null,
          maxDegree: axesMode === 'FAT_SNF_DEGREE' ? parseFloat(maxDegree) : null,
          degreeStep: parseFloat(degreeStep),
          effectiveDate,
          ...(manualCreationType === 'FORMULA'
            ? {
                fatFactor: parseFloat(fatFactor),
                snfFactor: axesMode === 'FAT_ONLY' ? 0 : parseFloat(snfFactor),
                ...(axesMode === 'FAT_SNF_DEGREE' ? { degreeFactor: parseFloat(degreeFactor) } : {}),
              }
            : { cells: manualMatrixValidation.cells }),
          changeNotes: changeNotes || 'Updated manual matrix draft',
        })
      }

      if (manualCreationType === 'MATRIX') {
        return api.rateCharts.createDraftVersion(
          {
            title: title.trim() || `${milkCategory} Manual Rate Matrix`,
            milkCategory,
            pricingMode: 'MANUAL_MATRIX',
            pricingType: 'GRID',
            axesMode,
            baseRatePerLiter: manualMatrixValidation.cells[0].ratePerUnit,
            baseFat: fatAxisValues[0],
            baseSnf: axesMode === 'FAT_ONLY' ? null : (snfAxisValues[0] ?? null),
            baseDegree: axesMode === 'FAT_SNF_DEGREE' ? currentConfiguredDegree : null,
            minFat: parseFloat(minFat),
            maxFat: parseFloat(maxFat),
            fatStep: parseFloat(fatStep),
            minSnf: axesMode === 'FAT_ONLY' ? null : parseFloat(minSnf),
            maxSnf: axesMode === 'FAT_ONLY' ? null : parseFloat(maxSnf),
            snfStep: parseFloat(snfStep),
            minDegree: axesMode === 'FAT_SNF_DEGREE' ? parseFloat(minDegree) : null,
            maxDegree: axesMode === 'FAT_SNF_DEGREE' ? parseFloat(maxDegree) : null,
            degreeStep: parseFloat(degreeStep),
            effectiveDate,
            changeNotes: changeNotes || 'Manual rate matrix draft',
            centerId: targetCenterId || null,
            cells: manualMatrixValidation.cells,
          },
          user?.fullName || 'Dairy Admin'
        )
      }

      return api.rateCharts.createDraftVersion(
        {
          title: title.trim() || `${milkCategory} Formula Rate Chart`,
          milkCategory,
          pricingMode: 'FORMULA',
          pricingType: 'TWO_AXIS_FORMULA',
          axesMode,
          baseRatePerLiter: parseFloat(baseRate),
          baseFat: parseFloat(minFat),
          baseSnf: axesMode === 'FAT_ONLY' ? null : parseFloat(minSnf),
          baseDegree: axesMode === 'FAT_SNF_DEGREE' ? currentConfiguredDegree : null,
          minFat: parseFloat(minFat),
          maxFat: parseFloat(maxFat),
          fatStep: parseFloat(fatStep),
          minSnf: axesMode === 'FAT_ONLY' ? null : parseFloat(minSnf),
          maxSnf: axesMode === 'FAT_ONLY' ? null : parseFloat(maxSnf),
          snfStep: parseFloat(snfStep),
          minDegree: axesMode === 'FAT_SNF_DEGREE' ? parseFloat(minDegree) : null,
          maxDegree: axesMode === 'FAT_SNF_DEGREE' ? parseFloat(maxDegree) : null,
          degreeStep: parseFloat(degreeStep),
          fatFactor: parseFloat(fatFactor),
          snfFactor: axesMode === 'FAT_ONLY' ? 0 : parseFloat(snfFactor),
          ...(axesMode === 'FAT_SNF_DEGREE' ? { degreeFactor: parseFloat(degreeFactor) } : {}),
          effectiveDate,
          changeNotes: changeNotes || 'Formula rate revision',
          centerId: targetCenterId || null,
        },
        user?.fullName || 'Dairy Admin'
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rateCharts'] })
      setNotice({
        type: 'success',
        message: editingDraftId
          ? 'Draft matrix updated. Review and submit for approval when ready.'
          : 'New Draft rate chart created cleanly. Submit → Approve → Publish to activate.',
      })
      setEditingDraftId(null)
      setMode('EXISTING')
    },
    onError: (err: any) => {
      setNotice({ type: 'danger', message: err?.message || 'Failed to save rate chart draft.' })
    },
  })

  const saveOcrDraftMutation = useMutation({
    mutationFn: async () => {
      if (ocrDraftLockRef.current) {
        throw new Error('Draft creation is already in progress.')
      }
      const activeKey = lastOcrPayload?.idempotencyKey || `${ocrFileName}-${ocrCells.length}`
      if (ocrDraftSavedKey && ocrDraftSavedKey === activeKey) {
        throw new Error('A Draft rate chart has already been saved from this extraction. Review Existing Charts or run a new extraction.')
      }
      if (!ocrConfirmed) {
        throw new Error('Explicit human verification is required before saving OCR draft. Confirm category, axes, effective date, and rate cells first.')
      }
      const validCells: Array<{
        fatPercentage: number
        snfPercentage?: number | null
        degreePercentage?: number | null
        ratePerUnit: number
      }> = []
      const targetMode = ocrMeta?.axesMode || effectiveOcrAxesMode
      const ocrBoundsOverride = extractBoundsOverride(effectiveOcrMc)
      const validatedRows = revalidateOcrRows(ocrCells, ocrMilkCategory, targetMode, ocrBoundsOverride)
      const blockingRow = validatedRows.find((r) => r.status === 'INVALID' || r.status === 'MISSING' || r.reasons.some((msg) => msg.includes('Duplicate')))
      if (blockingRow) {
        setOcrCells(validatedRows)
        throw new Error(`Fix invalid/missing/duplicate cell(s) before saving Draft: ${blockingRow.reasons.join('; ')}`)
      }

      for (const cell of validatedRows) {
        const f = Number(cell.fatPercentage.trim())
        const s = targetMode === 'FAT_ONLY' ? null : Number(cell.snfPercentage.trim())
        const d = targetMode === 'FAT_SNF_DEGREE' ? Number(cell.degreePercentage.trim()) : null
        const r = Number(cell.ratePerUnit.trim())
        validCells.push({ fatPercentage: f, snfPercentage: s, degreePercentage: d, ratePerUnit: r })
      }
      if (validCells.length === 0) {
        throw new Error('No extracted matrix cells to save.')
      }

      const fatVals = validCells.map((c) => c.fatPercentage)
      const snfVals = validCells.map((c) => c.snfPercentage).filter((v): v is number => v !== null)
      const degVals = validCells.map((c) => c.degreePercentage).filter((v): v is number => v !== null)

      ocrDraftLockRef.current = true
      try {
        const saved = await api.rateCharts.createDraftVersion(
          {
            title: ocrTitle.trim() || `${ocrMilkCategory} OCR Imported Chart (${ocrFileName || 'Scan'})`,
            milkCategory: ocrMilkCategory,
            pricingMode: 'VISION_OCR',
            pricingType: 'GRID',
            axesMode: targetMode,
            baseRatePerLiter: validCells[0].ratePerUnit,
            baseFat: Math.min(...fatVals),
            baseSnf: snfVals.length > 0 ? Math.min(...snfVals) : null,
            baseDegree: degVals.length > 0 ? Math.min(...degVals) : null,
            minFat: Math.min(...fatVals),
            maxFat: Math.max(...fatVals),
            fatStep: 0.1,
            minSnf: snfVals.length > 0 ? Math.min(...snfVals) : null,
            maxSnf: snfVals.length > 0 ? Math.max(...snfVals) : null,
            snfStep: 0.1,
            minDegree: degVals.length > 0 ? Math.min(...degVals) : null,
            maxDegree: degVals.length > 0 ? Math.max(...degVals) : null,
            effectiveDate: ocrEffectiveDate,
            changeNotes: `Vision OCR draft (${ocrMeta?.provider || 'VISION'} / ${ocrMeta?.modelId || 'model'}) from ${ocrFileName}`,
            centerId: ocrTargetCenterId || null,
            cells: validCells,
            ocrSourceMetadata: ocrMeta ? { ...ocrMeta, fileName: ocrFileName, humanConfirmed: true } : null,
          },
          user?.fullName || 'Dairy Admin'
        )
        setOcrDraftSavedKey(activeKey)
        return saved
      } finally {
        ocrDraftLockRef.current = false
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rateCharts'] })
      setNotice({
        type: 'success',
        message: 'OCR matrix confirmed & saved as DRAFT (not published). Submit → Approve → Publish to activate.',
      })
      setOcrCells([])
      setOcrMeta(null)
      setOcrConfirmed(false)
      setMode('EXISTING')
    },
    onError: (err: any) => {
      setNotice({ type: 'danger', message: err?.message || 'Failed saving OCR matrix draft.' })
    },
  })

  const submitMutation = useMutation({
    mutationFn: (versionId: string) => api.rateCharts.submitVersion(versionId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rateCharts'] })
      setNotice({ type: 'success', message: 'Rate chart version submitted for Checker approval.' })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Submission failed.' }),
  })

  const approveMutation = useMutation({
    mutationFn: (versionId: string) => api.rateCharts.approveVersion(versionId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rateCharts'] })
      setNotice({ type: 'success', message: 'Rate chart version approved by Checker. Ready to publish.' })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Approval blocked.' }),
  })

  const activateMutation = useMutation({
    mutationFn: (chartOrVersionId: string) => api.rateCharts.activateVersion(chartOrVersionId, user?.fullName || 'Dairy Admin'),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rateCharts'] })
      setShowActivateModal(false)
      setNotice({ type: 'success', message: 'Rate chart version published & synced for Collection Terminals.' })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Publication failed.' }),
  })

  const deactivateMutation = useMutation({
    mutationFn: (chartId: string) => api.rateCharts.deactivateChart(chartId, 'Deactivated mismatched center override from Rate Chart Governance'),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rateCharts'] })
      setNotice({ type: 'success', message: 'Center override rate chart deactivated. Dairy-wide active chart now governs this center.' })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Failed to deactivate rate chart.' }),
  })

  const openQuickFixForMismatch = (chart: MilkRateChart, expectedAxes: RateAxesMode) => {
    setEditingDraftId(null)
    applyAutoPreset(chart.milkCategory)
    setAutoTargetCenterId(chart.centerId || '')
    setAutoAxesMode(expectedAxes)
    const scopeTag = chart.centerId
      ? centers.find((c) => c.id === chart.centerId)?.name || 'Center'
      : 'Dairy'
    setAutoTitle(`${scopeTag} ${chart.milkCategory === 'COW' ? 'Cow' : 'Buffalo'} ${expectedAxes} Rate Chart`)
    setAutoChangeNotes(`Created to align active ${chart.milkCategory} rate chart with ${expectedAxes} measurement configuration.`)
    setMode('AUTO_BUILDER')
  }

  const openQuickFixConvertToFormula = (chart: MilkRateChart) => {
    setEditingDraftId(null)
    applyAutoPreset(chart.milkCategory)
    setAutoTargetCenterId(chart.centerId || '')
    setAutoAxesMode((chart.axesMode || 'FAT_SNF_DEGREE') as RateAxesMode)
    setAutoOutputType('FORMULA')
    if (chart.baseRatePerLiter != null && Number(chart.baseRatePerLiter) > 0) setAutoBaseRate(String(chart.baseRatePerLiter))
    if (chart.minFat != null) setAutoMinFat(String(chart.minFat))
    if (chart.maxFat != null) setAutoMaxFat(String(chart.maxFat))
    if (chart.minSnf != null) setAutoMinSnf(String(chart.minSnf))
    if (chart.maxSnf != null) setAutoMaxSnf(String(chart.maxSnf))
    if (chart.minDegree != null) setAutoMinDegree(String(chart.minDegree))
    if (chart.maxDegree != null) setAutoMaxDegree(String(chart.maxDegree))
    if (chart.baseDegree != null) setAutoBaseDegree(String(chart.baseDegree))
    if (chart.fatFactor != null && Number(chart.fatFactor) > 0) setAutoFatFactor(String(chart.fatFactor))
    if (chart.snfFactor != null && Number(chart.snfFactor) >= 0) setAutoSnfFactor(String(chart.snfFactor))
    if (chart.degreeFactor != null && Number(chart.degreeFactor) > 0) setAutoDegreeFactor(String(chart.degreeFactor))
    const scopeTag = chart.centerId
      ? centers.find((c) => c.id === chart.centerId)?.name || 'Center'
      : 'Dairy'
    setAutoTitle(`${scopeTag} ${chart.milkCategory === 'COW' ? 'Cow' : 'Buffalo'} Formula Chart`)
    setAutoChangeNotes(
      `Converted discrete GRID chart v${chart.version} to continuous Formula so decimal Fat/SNF/CLR readings (e.g. Degree 29.4) match cleanly.`
    )
    setMode('AUTO_BUILDER')
  }

  const applyAutoPreset = (cat: 'COW' | 'BUFFALO') => {
    setAutoMilkCategory(cat)
    if (cat === 'BUFFALO') {
      setAutoBaseRate('54.00')
      setAutoBaseFat('6.0')
      setAutoBaseSnf('9.0')
      setAutoBaseDegree('30.0')
      setAutoFatFactor('5.5')
      setAutoSnfFactor('2.1')
      setAutoDegreeFactor('0.6')
      setAutoMinFat('5.0')
      setAutoMaxFat('9.0')
      setAutoFatStep('0.5')
      setAutoMinSnf('8.0')
      setAutoMaxSnf('10.5')
      setAutoSnfStep('0.5')
    } else {
      setAutoBaseRate('36.00')
      setAutoBaseFat('3.5')
      setAutoBaseSnf('8.5')
      setAutoBaseDegree('28.0')
      setAutoFatFactor('4.2')
      setAutoSnfFactor('1.8')
      setAutoDegreeFactor('0.5')
      setAutoMinFat('3.0')
      setAutoMaxFat('5.5')
      setAutoFatStep('0.5')
      setAutoMinSnf('7.5')
      setAutoMaxSnf('9.5')
      setAutoSnfStep('0.5')
    }
  }

  const autoCreateChartMutation = useMutation({
    mutationFn: async (publishImmediately: boolean) => {
      if (!autoGeneratedChart.isValid) {
        throw new Error(autoGeneratedChart.errors[0] || 'Fix invalid automatic rate chart parameters.')
      }

      const commonParams = {
        title: autoTitle.trim() || `${autoMilkCategory} Automatic Rate Chart`,
        milkCategory: autoMilkCategory,
        axesMode: autoAxesMode,
        baseRatePerLiter: parseFloat(autoBaseRate),
        baseFat: parseFloat(autoBaseFat),
        baseSnf: autoAxesMode === 'FAT_ONLY' ? null : parseFloat(autoBaseSnf),
        baseDegree: autoAxesMode === 'FAT_SNF_DEGREE' ? parseFloat(autoBaseDegree) : null,
        minFat: parseFloat(autoMinFat),
        maxFat: parseFloat(autoMaxFat),
        fatStep: parseFloat(autoFatStep),
        minSnf: autoAxesMode === 'FAT_ONLY' ? null : parseFloat(autoMinSnf),
        maxSnf: autoAxesMode === 'FAT_ONLY' ? null : parseFloat(autoMaxSnf),
        snfStep: parseFloat(autoSnfStep),
        minDegree: autoAxesMode === 'FAT_SNF_DEGREE' ? parseFloat(autoMinDegree) : null,
        maxDegree: autoAxesMode === 'FAT_SNF_DEGREE' ? parseFloat(autoMaxDegree) : null,
        degreeStep: parseFloat(autoDegreeStep),
        fatFactor: parseFloat(autoFatFactor),
        snfFactor: autoAxesMode === 'FAT_ONLY' ? 0 : parseFloat(autoSnfFactor),
        ...(autoAxesMode === 'FAT_SNF_DEGREE' ? { degreeFactor: parseFloat(autoDegreeFactor) } : {}),
        effectiveDate: autoEffectiveDate,
        changeNotes:
          autoChangeNotes.trim() ||
          `Automatic rate chart (${autoOutputType}) — Base ₹${autoBaseRate}/L at Fat ${autoBaseFat}%${
            autoAxesMode !== 'FAT_ONLY' ? `, SNF ${autoBaseSnf}%` : ''
          }`,
        centerId: autoTargetCenterId || null,
      }

      const draftPayload =
        autoOutputType === 'GRID'
          ? {
              ...commonParams,
              pricingMode: 'MANUAL_MATRIX' as const,
              pricingType: 'GRID' as const,
              cells: autoGeneratedChart.cells,
            }
          : {
              ...commonParams,
              pricingMode: 'FORMULA' as const,
              pricingType: 'TWO_AXIS_FORMULA' as const,
            }

      const draftRes: any = await api.rateCharts.createDraftVersion(draftPayload, user?.fullName || 'Dairy Admin')
      const created = draftRes?.data || draftRes
      const versionId = created?.versionId || created?.id

      if (publishImmediately && versionId) {
        await api.rateCharts.submitVersion(versionId)
        await api.rateCharts.approveVersion(versionId)
        await api.rateCharts.activateVersion(versionId, user?.fullName || 'Dairy Admin')
        return { ...created, publishedImmediately: true }
      }

      return { ...created, publishedImmediately: false }
    },
    onSuccess: (res: any) => {
      queryClient.invalidateQueries({ queryKey: ['rateCharts'] })
      setNotice({
        type: 'success',
        message: res?.publishedImmediately
          ? `Automatic ${autoMilkCategory} rate chart v${res?.version || res?.versionNumber || ''} created & published live for Collection Terminals.`
          : `Automatic ${autoMilkCategory} rate chart draft created (${autoGeneratedChart.cells.length} cells). Submit → Approve → Publish to activate.`,
      })
      setMode('EXISTING')
    },
    onError: (err: any) => {
      setNotice({ type: 'danger', message: err?.message || 'Failed to create automatic rate chart.' })
    },
  })

  const transferAutoToManualEditor = () => {
    setEditingDraftId(null)
    setTitle(autoTitle.trim() || `${autoMilkCategory} Rate Matrix`)
    setMilkCategory(autoMilkCategory)
    setTargetCenterId(autoTargetCenterId)
    setAxesMode(autoAxesMode)
    setManualCreationType('MATRIX')
    setMinFat(autoMinFat)
    setMaxFat(autoMaxFat)
    setFatStep(autoFatStep)
    setMinSnf(autoMinSnf)
    setMaxSnf(autoMaxSnf)
    setSnfStep(autoSnfStep)
    setMinDegree(autoMinDegree)
    setMaxDegree(autoMaxDegree)
    setDegreeStep(autoDegreeStep)
    setTargetDegree(autoBaseDegree)
    setBaseRate(autoBaseRate)
    setFatFactor(autoFatFactor)
    setSnfFactor(autoSnfFactor)
    setDegreeFactor(autoDegreeFactor)
    setEffectiveDate(autoEffectiveDate)
    setChangeNotes(autoChangeNotes)

    const nextMap: Record<string, string> = {}
    for (const c of autoGeneratedChart.cells) {
      nextMap[makeCellKey(c.fatPercentage, c.snfPercentage ?? null, c.degreePercentage ?? null)] = c.ratePerUnit.toFixed(2)
    }
    setMatrixInputs(nextMap)
    setMode('MANUAL_MATRIX')
  }

  const openEditDraftMatrix = async (chart: MilkRateChart) => {
    setEditingDraftId(chart.versionId || chart.id)
    setTitle(chart.title || '')
    setMilkCategory(chart.milkCategory)
    setTargetCenterId(chart.centerId || '')
    const cAxes: RateAxesMode = (chart.axesMode || 'FAT_SNF') as RateAxesMode
    setAxesMode(cAxes)
    setManualCreationType(chart.pricingType === 'TWO_AXIS_FORMULA' || chart.pricingType === 'TOTAL_SOLIDS_FORMULA' ? 'FORMULA' : 'MATRIX')
    setMinFat(String(chart.minFat ?? 3.0))
    setMaxFat(String(chart.maxFat ?? 4.5))
    setFatStep(String(chart.fatStep ?? 0.5))
    setMinSnf(String(chart.minSnf ?? 8.0))
    setMaxSnf(String(chart.maxSnf ?? 9.0))
    setSnfStep(String(chart.snfStep ?? 0.5))
    setMinDegree(String(chart.minDegree ?? 26.0))
    setMaxDegree(String(chart.maxDegree ?? 30.0))
    setDegreeStep(String(chart.degreeStep ?? 2.0))
    setTargetDegree(String(chart.baseDegree ?? chart.minDegree ?? 28.0))
    setBaseRate(String(chart.baseRatePerLiter ?? 35))
    setFatFactor(String(chart.fatFactor ?? 4.2))
    setSnfFactor(String(chart.snfFactor ?? 1.8))
    setDegreeFactor(String(chart.degreeFactor ?? 0.5))
    setEffectiveDate(chart.effectiveDate || formatDateInTz(new Date(), timezone))
    setChangeNotes(chart.changeNotes || '')

    const initialCells = chart.cells && chart.cells.length > 0
      ? chart.cells
      : chart.versionId
        ? (await api.rateCharts.getCells(chart.versionId).then((r) => r.data.cells).catch(() => []))
        : []

    const map: Record<string, string> = {}
    for (const c of initialCells) {
      map[makeCellKey(Number(c.fat), c.snf ?? null, c.degree ?? null)] = String(c.ratePerLiter)
    }
    setMatrixInputs(map)
    setMode('MANUAL_MATRIX')
  }

  const handleSeedHelperMatrix = () => {
    const br = Number(baseRate)
    const ff = Number(fatFactor) || 4.2
    const sf = Number(snfFactor) || 1.8
    if (!Number.isFinite(br) || br <= 0) {
      setNotice({ type: 'danger', message: 'Enter a valid positive Base Rate to populate helper starting cells.' })
      return
    }
    const baseF = fatAxisValues[0] ?? 3.5
    const baseS = snfAxisValues[0] ?? 8.5
    const next: Record<string, string> = { ...matrixInputs }
    for (const f of fatAxisValues) {
      if (axesMode === 'FAT_ONLY') {
        const k = makeCellKey(f, null, null)
        next[k] = Math.max(1, br + (f - baseF) * ff).toFixed(2)
      } else {
        const degList = axesMode === 'FAT_SNF_DEGREE' && degreeAxisValues.length > 0 ? degreeAxisValues : [null]
        for (const s of snfAxisValues) {
          for (const d of degList) {
            const k = makeCellKey(f, s, d)
            next[k] = Math.max(1, br + (f - baseF) * ff + (s - baseS) * sf).toFixed(2)
          }
        }
      }
    }
    setMatrixInputs(next)
  }

  const sleepWithAbort = (ms: number, signal: AbortSignal): Promise<void> =>
    new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))
        return
      }
      const t = window.setTimeout(() => {
        signal.removeEventListener('abort', onAbort)
        resolve()
      }, ms)
      const onAbort = () => {
        window.clearTimeout(t)
        reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))
      }
      signal.addEventListener('abort', onAbort, { once: true })
    })

  const createOcrIdempotencyKey = () =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `ocr-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`

  const executeOcrExtraction = async (
    payload: {
      fileBase64: string
      originalDataUrl?: string
      mimeType: string
      originalMimeType?: string
      fileName: string
      idempotencyKey?: string
      originalBytes?: number
      finalBytes?: number
      originalWidth?: number | null
      originalHeight?: number | null
      processedWidth?: number | null
      processedHeight?: number | null
      exifOrientation?: number
      preprocessingDurationMs?: number | null
    },
    execOptions?: { forceFreshKey?: boolean }
  ) => {
    if (ocrInFlightRef.current) {
      return
    }
    ocrInFlightRef.current = true
    const requestSeq = ++ocrRequestSeqRef.current
    const controller = new AbortController()
    ocrAbortControllerRef.current = controller

    const activeIdempotencyKey = execOptions?.forceFreshKey
      ? createOcrIdempotencyKey()
      : payload.idempotencyKey || createOcrIdempotencyKey()
    const normalizedPayload = {
      ...payload,
      originalDataUrl: payload.originalDataUrl || payload.fileBase64,
      originalMimeType: payload.originalMimeType || payload.mimeType,
      idempotencyKey: activeIdempotencyKey,
    }

    setNotice(null)
    setOcrError(null)
    setOcrDraftSavedKey(null)
    setOcrFileName(normalizedPayload.fileName)
    setLastOcrPayload(normalizedPayload)
    setOcrLoading(true)
    setOcrLifecycleStage('UPLOADING')
    setOcrProgress({ stage: 'UPLOADING', progressPercent: 10 })

    const startedAt = Date.now()
    let retryCount = 0
    const MAX_TRANSIENT_AUTO_RETRIES = 2
    const isTestEnv = (import.meta as any).env?.MODE === 'test'

    try {
      let resolvedTargetAxesMode: RateAxesMode = effectiveOcrAxesMode
      if (user?.dairyId && ocrTargetCenterId) {
        const latestCenterMc = await queryClient.fetchQuery({
          queryKey: ['rateChartMeasurementConfig', user.dairyId, ocrTargetCenterId],
          queryFn: async () => {
            const res = await api.measurementConfig.get(user.dairyId, ocrTargetCenterId)
            return unwrapMeasurementConfig(res)
          },
          staleTime: 0,
        })
        if (latestCenterMc) {
          resolvedTargetAxesMode =
            (latestCenterMc.pricingAxesMode as RateAxesMode) || derivePricingAxesMode(latestCenterMc)
        }
      }

      if (controller.signal.aborted || ocrRequestSeqRef.current !== requestSeq) {
        return
      }

      while (true) {
        try {
          const resp = await api.rateCharts.extractOcr({
            fileBase64: normalizedPayload.fileBase64,
            mimeType: normalizedPayload.mimeType,
            fileName: normalizedPayload.fileName,
            milkCategory: ocrMilkCategory,
            targetAxesMode: resolvedTargetAxesMode,
            centerId: ocrTargetCenterId || undefined,
            idempotencyKey: activeIdempotencyKey,
            sourceWidth: normalizedPayload.processedWidth ?? normalizedPayload.originalWidth ?? undefined,
            sourceHeight: normalizedPayload.processedHeight ?? normalizedPayload.originalHeight ?? undefined,
            preprocessingDurationMs: normalizedPayload.preprocessingDurationMs ?? undefined,
            _requestOptions: {
              signal: controller.signal,
              clientTimeoutMs: 180_000,
              onProgress: (prog) => {
                if (controller.signal.aborted || ocrRequestSeqRef.current !== requestSeq) return
                setOcrLifecycleStage('PROCESSING')
                setOcrProgress({
                  jobId: prog.jobId,
                  stage: prog.stage,
                  progressPercent: prog.progressPercent,
                })
              },
            },
          })

          if (controller.signal.aborted || ocrRequestSeqRef.current !== requestSeq) {
            return
          }

          const d = resp.data
          const elapsedTotalMs = Date.now() - startedAt
          const serverDiag = d.diagnostics
          setOcrDiagnostics({
            requestId: serverDiag?.requestId,
            jobId: serverDiag?.jobId || d.jobId,
            scopeType: serverDiag?.scopeType || (ocrTargetCenterId ? 'CENTER_SPECIFIC' : 'ORGANIZATION_WIDE'),
            sourceMimeType: normalizedPayload.mimeType,
            sourceWidth: normalizedPayload.processedWidth ?? normalizedPayload.originalWidth ?? null,
            sourceHeight: normalizedPayload.processedHeight ?? normalizedPayload.originalHeight ?? null,
            sourceSizeBytes: normalizedPayload.finalBytes ?? normalizedPayload.originalBytes ?? null,
            preprocessingDurationMs:
              normalizedPayload.preprocessingDurationMs ?? serverDiag?.preprocessingDurationMs ?? null,
            providerDurationMs: serverDiag?.providerDurationMs ?? null,
            totalDurationMs: serverDiag?.totalDurationMs ?? elapsedTotalMs,
            providerHttpStatus: serverDiag?.providerHttpStatus ?? 200,
            timeoutLayer: null,
            failureLayer: null,
            errorCode: null,
            rawErrorCode: null,
            retryCount: Math.max(retryCount, Number(serverDiag?.retryCount ?? 0)),
            retryable: false,
          })

          setOcrLifecycleStage('COMPLETED')
          setOcrProgress({ jobId: d.jobId, stage: 'COMPLETED', progressPercent: 100 })
          setOcrConfirmed(false)
          setOcrMeta({
            provider: d.provider,
            modelId: d.modelId,
            axesMode: d.axesMode,
            detectedMilkCategory: d.detectedMilkCategory ?? null,
            detectedAxesMode: d.detectedAxesMode ?? null,
            targetMilkCategory: d.targetMilkCategory ?? ocrMilkCategory,
            targetAxesMode: d.targetAxesMode ?? resolvedTargetAxesMode,
            categoryMismatch: Boolean(d.categoryMismatch),
            axesMismatch: Boolean(d.axesMismatch),
            sourceDocumentTitle: d.sourceDocumentTitle ?? null,
            printedEffectiveDate: d.printedEffectiveDate ?? null,
            matrixCompleteness: d.matrixCompleteness,
            warnings: d.warnings || [],
            summary: d.summary,
          })
          setOcrCells(
            revalidateOcrRows(
              d.cells.map((c) => ({
                id: c.id,
                fatPercentage: c.fatPercentage !== null ? String(c.fatPercentage) : '',
                snfPercentage: c.snfPercentage !== null ? String(c.snfPercentage) : '',
                degreePercentage: c.degreePercentage !== null ? String(c.degreePercentage) : '',
                ratePerUnit: c.ratePerUnit !== null ? String(c.ratePerUnit) : '',
                confidence: c.confidence,
                status: c.status,
                reasons: c.reasons || [],
              })),
              ocrMilkCategory,
              d.axesMode,
              extractBoundsOverride(effectiveOcrMc)
            )
          )
          return
        } catch (err: any) {
          if (controller.signal.aborted || ocrRequestSeqRef.current !== requestSeq) {
            return
          }

          const classified = classifyOcrError(err)
          if (classified.autoRetryAllowed && retryCount < MAX_TRANSIENT_AUTO_RETRIES) {
            retryCount += 1
            setOcrLifecycleStage('RETRY_WAIT')
            setOcrProgress({
              stage: `Transient error (${classified.code}) — auto-retrying (${retryCount}/${MAX_TRANSIENT_AUTO_RETRIES})...`,
              progressPercent: 18,
            })
            const delayMs = isTestEnv ? 15 * retryCount : Math.min(4000, 1000 * 2 ** (retryCount - 1))
            try {
              await sleepWithAbort(delayMs, controller.signal)
              if (controller.signal.aborted || ocrRequestSeqRef.current !== requestSeq) {
                return
              }
              setOcrLifecycleStage('PROCESSING')
              continue
            } catch {
              return
            }
          }

          const errDiag = err?.details?.diagnostics || {}
          const isInsufficientCredits =
            classified.rawCode === 'VISION_OCR_INSUFFICIENT_CREDITS' ||
            classified.code === 'VISION_OCR_QUOTA_EXCEEDED'
          const rawMessage = String(err?.message || '').trim()
          const isNetworkFailure = classified.code === 'NETWORK_CONNECTION_ERROR'
          const remedyHint =
            isInsufficientCredits && err?.details?.metadata?.remedy_hint
              ? ` (${err.details.metadata.remedy_hint})`
              : ''
          const retryAfterRaw = isInsufficientCredits
            ? (err?.details?.retryAfter ?? err?.retryAfterSeconds)
            : undefined
          const retryAfterTrimmed =
            retryAfterRaw !== undefined && retryAfterRaw !== null ? String(retryAfterRaw).trim() : ''
          const retryAfterHint = retryAfterTrimmed
            ? ` Retry after: ${/^\d+$/.test(retryAfterTrimmed) ? `${retryAfterTrimmed}s` : retryAfterTrimmed}.`
            : ''
          const baseMessage =
            classified.code === 'VISION_OCR_CANCELLED'
              ? 'Vision OCR extraction was cancelled. Original file and selections remain preserved.'
              : classified.code === 'VISION_OCR_PROVIDER_AUTH_ERROR'
                ? rawMessage || 'Vision OCR provider authentication failed (HTTP 401/403). Verify server-side VISION_OCR_API_KEY configuration.'
                : isNetworkFailure && /^(failed to fetch|load failed|networkerror)/i.test(rawMessage)
                  ? 'Could not complete Vision OCR request (network connection dropped, gateway timed out, CORS blocked, or backend server is waking up/offline).'
                  : rawMessage || 'Vision OCR extraction failed. Check backend Vision provider configuration.'
          const formattedMessage = `${baseMessage}${remedyHint}${retryAfterHint}`

          setOcrDiagnostics({
            requestId: err?.details?.requestId || errDiag?.requestId,
            jobId: err?.details?.jobId || errDiag?.jobId,
            scopeType: errDiag?.scopeType || (ocrTargetCenterId ? 'CENTER_SPECIFIC' : 'ORGANIZATION_WIDE'),
            sourceMimeType: normalizedPayload.mimeType,
            sourceWidth: normalizedPayload.processedWidth ?? normalizedPayload.originalWidth ?? null,
            sourceHeight: normalizedPayload.processedHeight ?? normalizedPayload.originalHeight ?? null,
            sourceSizeBytes: normalizedPayload.finalBytes ?? normalizedPayload.originalBytes ?? null,
            preprocessingDurationMs:
              normalizedPayload.preprocessingDurationMs ?? errDiag?.preprocessingDurationMs ?? null,
            providerDurationMs: err?.details?.providerDurationMs ?? errDiag?.providerDurationMs ?? null,
            totalDurationMs: err?.details?.totalDurationMs ?? errDiag?.totalDurationMs ?? Date.now() - startedAt,
            providerHttpStatus:
              err?.details?.providerHttpStatus ?? err?.details?.upstreamStatus ?? errDiag?.providerHttpStatus ?? null,
            timeoutLayer: err?.details?.timeoutLayer ?? errDiag?.timeoutLayer ?? null,
            failureLayer: err?.details?.failureLayer ?? errDiag?.failureLayer ?? classified.failureLayer,
            errorCode: classified.code,
            rawErrorCode: classified.rawCode,
            retryCount: Math.max(retryCount, Number(errDiag?.retryCount ?? (err?.details?.retryUsed ? 1 : 0))),
            retryable: classified.retryable,
            legacySyncFallback: Boolean(err?.details?.legacySyncFallback),
            apiBaseUrl: err?.details?.apiBaseUrl ? String(err.details.apiBaseUrl) : undefined,
          })

          setOcrLifecycleStage(classified.code === 'VISION_OCR_CANCELLED' ? 'CANCELLED' : 'FAILED')
          setOcrProgress(null)
          setOcrError({
            code: classified.code,
            rawCode: classified.rawCode,
            message: formattedMessage,
            details: {
              ...(err?.details || {}),
              retryUsed: Boolean(err?.details?.retryUsed || retryCount > 0),
            },
          })
          setNotice({
            type: 'danger',
            message: formattedMessage,
          })
          return
        }
      }
    } catch (unexpectedErr: any) {
      if (controller.signal.aborted || ocrRequestSeqRef.current !== requestSeq) {
        return
      }
      const classified = classifyOcrError(unexpectedErr)
      const msg = String(unexpectedErr?.message || 'Vision OCR extraction failed.')
      setOcrLifecycleStage('FAILED')
      setOcrProgress(null)
      setOcrError({
        code: classified.code,
        rawCode: classified.rawCode,
        message: msg,
        details: unexpectedErr?.details,
      })
      setNotice({ type: 'danger', message: msg })
    } finally {
      if (ocrRequestSeqRef.current === requestSeq) {
        ocrInFlightRef.current = false
        ocrAbortControllerRef.current = null
        setOcrLoading(false)
      }
    }
  }

  const handleCancelOcr = () => {
    const activeJobId = ocrProgress?.jobId
    ocrRequestSeqRef.current += 1
    ocrAbortControllerRef.current?.abort()
    ocrAbortControllerRef.current = null
    ocrInFlightRef.current = false
    setOcrLoading(false)
    setOcrProgress(null)
    setOcrLifecycleStage('CANCELLED')
    setOcrError({
      code: 'VISION_OCR_CANCELLED',
      rawCode: 'VISION_OCR_CANCELLED',
      message: 'Vision OCR extraction was cancelled. Original file and selected options remain preserved.',
      details: { failureLayer: 'CLIENT_CANCELLED', retryable: true, jobId: activeJobId },
    })
    setOcrDiagnostics((prev) => ({
      requestId: prev?.requestId,
      jobId: activeJobId || prev?.jobId,
      scopeType: ocrTargetCenterId ? 'CENTER_SPECIFIC' : 'ORGANIZATION_WIDE',
      sourceMimeType: lastOcrPayload?.mimeType,
      sourceWidth: lastOcrPayload?.processedWidth ?? lastOcrPayload?.originalWidth ?? null,
      sourceHeight: lastOcrPayload?.processedHeight ?? lastOcrPayload?.originalHeight ?? null,
      sourceSizeBytes: lastOcrPayload?.finalBytes ?? lastOcrPayload?.originalBytes ?? null,
      preprocessingDurationMs: lastOcrPayload?.preprocessingDurationMs ?? null,
      providerDurationMs: prev?.providerDurationMs ?? null,
      totalDurationMs: prev?.totalDurationMs ?? null,
      providerHttpStatus: null,
      timeoutLayer: null,
      failureLayer: 'CLIENT_CANCELLED',
      errorCode: 'VISION_OCR_CANCELLED',
      rawErrorCode: 'VISION_OCR_CANCELLED',
      retryCount: prev?.retryCount ?? 0,
      retryable: true,
    }))
    if (activeJobId && typeof api.rateCharts.cancelOcrJob === 'function') {
      void api.rateCharts.cancelOcrJob(activeJobId).catch(() => {})
    }
  }

  const handleRetryOcr = () => {
    if (!lastOcrPayload || ocrInFlightRef.current) return
    void executeOcrExtraction(lastOcrPayload, { forceFreshKey: true })
  }

  const handleApplyCropAndExtract = async () => {
    if (!lastOcrPayload || ocrInFlightRef.current || lastOcrPayload.mimeType === 'application/pdf') return
    const cropped = await cropImageDataUrl(lastOcrPayload.originalDataUrl, cropBox)
    const nextPayload = {
      ...lastOcrPayload,
      fileBase64: cropped.fileBase64,
      mimeType: cropped.mimeType,
      processedWidth: cropped.width,
      processedHeight: cropped.height,
      idempotencyKey: createOcrIdempotencyKey(),
    }
    setShowCropControls(false)
    await executeOcrExtraction(nextPayload, { forceFreshKey: true })
  }

  const handleResetToOriginalImage = () => {
    if (!lastOcrPayload || ocrInFlightRef.current) return
    setCropBox({ topPct: 0, rightPct: 0, bottomPct: 0, leftPct: 0 })
    setLastOcrPayload({
      ...lastOcrPayload,
      fileBase64: lastOcrPayload.originalDataUrl,
      mimeType: lastOcrPayload.originalMimeType,
      processedWidth: lastOcrPayload.originalWidth ?? null,
      processedHeight: lastOcrPayload.originalHeight ?? null,
      idempotencyKey: createOcrIdempotencyKey(),
    })
  }

  const handleOcrFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file || ocrInFlightRef.current || ocrLoading) {
      e.target.value = ''
      return
    }
    const prepSeq = ++ocrRequestSeqRef.current
    setNotice(null)
    setOcrError(null)
    setOcrFileName(file.name)
    setOcrLifecycleStage('PREPROCESSING')
    setOcrProgress({ stage: 'PREPROCESSING', progressPercent: 5 })
    setOcrLoading(true)
    try {
      const prepared = await prepareOcrFilePayload(file)
      if (ocrRequestSeqRef.current !== prepSeq) {
        return
      }
      const payload = {
        fileBase64: prepared.fileBase64,
        originalDataUrl: prepared.originalDataUrl,
        mimeType: prepared.mimeType,
        originalMimeType: prepared.originalMimeType,
        fileName: prepared.fileName,
        idempotencyKey: createOcrIdempotencyKey(),
        originalBytes: prepared.originalBytes,
        finalBytes: prepared.finalBytes,
        originalWidth: prepared.originalWidth,
        originalHeight: prepared.originalHeight,
        processedWidth: prepared.processedWidth,
        processedHeight: prepared.processedHeight,
        exifOrientation: prepared.exifOrientation,
        preprocessingDurationMs: prepared.preprocessingDurationMs,
      }
      setOcrLoading(false)
      await executeOcrExtraction(payload)
    } catch (err: any) {
      if (ocrRequestSeqRef.current !== prepSeq) {
        return
      }
      const classified = classifyOcrError(err)
      setOcrLoading(false)
      setOcrLifecycleStage('FAILED')
      setOcrProgress(null)
      setOcrDiagnostics({
        scopeType: ocrTargetCenterId ? 'CENTER_SPECIFIC' : 'ORGANIZATION_WIDE',
        sourceMimeType: file.type || undefined,
        sourceSizeBytes: file.size,
        failureLayer: classified.failureLayer,
        errorCode: classified.code,
        rawErrorCode: classified.rawCode,
        retryCount: 0,
        retryable: classified.retryable,
      })
      setOcrError({
        code: classified.code,
        rawCode: classified.rawCode,
        message: err?.message || 'Failed reading selected file',
        details: err?.details,
      })
      setNotice({
        type: 'danger',
        message: err?.message || 'Failed reading selected file',
      })
    } finally {
      e.target.value = ''
    }
  }

  const handleSwitchOcrToManual = () => {
    setTitle(ocrTitle.trim() || `${ocrMilkCategory} Manual Chart (${ocrFileName || 'Entry'})`)
    setMilkCategory(ocrMilkCategory)
    setTargetCenterId(ocrTargetCenterId)
    setEffectiveDate(ocrEffectiveDate)
    setAxesMode(effectiveOcrAxesMode)
    setManualCreationType('MATRIX')
    if (ocrMilkCategory === 'BUFFALO') {
      setMinFat('6.0')
      setMaxFat('10.0')
      setFatStep('0.5')
      setMinSnf('8.5')
      setMaxSnf('9.5')
      setSnfStep('0.5')
    }
    setMode('MANUAL_MATRIX')
  }

  const handleLivePreviewCalc = async () => {
    if (!selectedChart) return
    setPreviewCalcError(null)
    setPreviewCalcResult(null)
    try {
      const effectiveMode = (modalGrid.modeVal || selectedChart.axesMode || 'FAT_SNF') as RateAxesMode
      const res: any = await api.rateCharts.previewRate({
        milkCategory: selectedChart.milkCategory,
        fat: Number(previewFat),
        snf: effectiveMode === 'FAT_ONLY' ? null : Number(previewSnf),
        degreeValue: effectiveMode === 'FAT_SNF_DEGREE' ? Number(previewDegree) : null,
        volume: Number(previewWeight) || 10,
        centerId: selectedChart.centerId || null,
        versionId: selectedChart.versionId || null,
      })
      setPreviewCalcResult({
        ratePerLiter: res.data.ratePerLiter,
        totalPayable: res.data.totalPayable,
        rule: res.data.snapshot?.calculationRule,
      })
    } catch (err: any) {
      setPreviewCalcError(err?.message || 'Preview lookup failed')
    }
  }

  const getBadgeVariant = (status: string): 'active' | 'approved' | 'warning' | 'neutral' => {
    switch (status) {
      case 'ACTIVE':
      case 'PUBLISHED':
        return 'active'
      case 'APPROVED':
        return 'approved'
      case 'SUBMITTED':
      case 'PENDING_APPROVAL':
        return 'warning'
      case 'DRAFT':
        return 'neutral'
      default:
        return 'neutral'
    }
  }

  const columns: Column<MilkRateChart>[] = [
    {
      key: 'title',
      header: 'Rate Chart Version',
      render: (r) => {
        const chartAxes = (r.axesMode || 'FAT_SNF') as RateAxesMode
        const cfg = resolveConfigForScope(r.centerId)
        const compat = cfg ? validateChartAxesAgainstMeasurementConfig(chartAxes, cfg) : { isCompatible: true }
        const rangeParts: string[] = []
        if (r.minFat != null && r.maxFat != null) rangeParts.push(`Fat ${Number(r.minFat).toFixed(1)}-${Number(r.maxFat).toFixed(1)}%`)
        if (chartAxes !== 'FAT_ONLY' && r.minSnf != null && r.maxSnf != null) rangeParts.push(`SNF ${Number(r.minSnf).toFixed(1)}-${Number(r.maxSnf).toFixed(1)}%`)
        if (chartAxes === 'FAT_SNF_DEGREE' && r.minDegree != null && r.maxDegree != null) rangeParts.push(`CLR ${Number(r.minDegree).toFixed(1)}-${Number(r.maxDegree).toFixed(1)}`)
        return (
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#FFF5EE] flex items-center justify-center border border-[#FFE9DC]">
              {r.milkCategory === 'COW' ? <CowVisual className="w-5 h-5" /> : <BuffaloVisual className="w-5 h-5" />}
            </div>
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="font-bold text-[#211B18] text-sm">
                  {r.title} <span className="font-mono text-xs text-[#817A75]">(v{r.version})</span>
                </p>
                {!compat.isCompatible && <ClayBadge variant="rejected">Config Mismatch</ClayBadge>}
                {compat.isCompatible && r.status === 'ACTIVE' && <ClayBadge variant="approved">Compatible</ClayBadge>}
              </div>
              <p className="text-[11px] text-[#817A75] font-medium">
                {r.milkCategory} • {chartAxes} • {r.pricingType || 'GRID'} •{' '}
                {r.centerId ? `Center: ${centers.find((c) => c.id === r.centerId)?.name || r.centerId}` : 'Organization-Wide'} • Eff: {r.effectiveDate}
              </p>
              {rangeParts.length > 0 && (
                <p className="text-[10px] font-mono text-[#817A75]">{rangeParts.join(' • ')}</p>
              )}
            </div>
          </div>
        )
      },
    },
    {
      key: 'baseRate',
      header: 'Cells & Base',
      render: (r) => (
        <div className="text-xs">
          <p className="font-mono font-bold text-[#211B18]">
            ₹{r.baseRatePerLiter != null ? Number(r.baseRatePerLiter).toFixed(2) : '—'}/L
          </p>
          <p className="text-[10px] text-[#817A75] font-medium">{r.cellCount ?? r.cells?.length ?? 0} matrix cells</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Lifecycle',
      render: (r) => {
        const s = r.lifecycleStatus || r.status
        return <ClayBadge variant={getBadgeVariant(r.status)}>{s === 'PUBLISHED' ? 'PUBLISHED (LIVE)' : s}</ClayBadge>
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => {
        const lifecycle = String(r.lifecycleStatus || r.status).toUpperCase()
        const isMaker = r.submittedBy && user?.id && r.submittedBy === user.id
        const creatorIsSelf = (r as any).createdBy && user?.id && (r as any).createdBy === user.id
        const canApproveThis =
          (lifecycle === 'SUBMITTED' || lifecycle === 'PENDING_APPROVAL') &&
          canApproveRate &&
          ((!isMaker && !creatorIsSelf) || checkerMeta.canSelfApprove)

        return (
          <div className="flex flex-wrap items-center gap-1.5">
            <ClayButton
              variant="ghost"
              size="sm"
              onClick={() => {
                setSelectedChart(r)
                setPreviewCalcResult(null)
                setPreviewCalcError(null)
                setShowMatrixModal(true)
              }}
              leftIcon={<Eye size={12} />}
            >
              View Matrix
            </ClayButton>

            {lifecycle === 'DRAFT' && canEditRate && r.versionId && (
              <ClayButton variant="secondary" size="sm" onClick={() => openEditDraftMatrix(r)} leftIcon={<Edit3 size={12} />}>
                Edit Draft
              </ClayButton>
            )}

            {lifecycle === 'DRAFT' && canSubmitRate && r.versionId && (
              <ClayButton
                variant="primary"
                size="sm"
                onClick={() => submitMutation.mutate(r.versionId!)}
                isLoading={submitMutation.isPending}
                leftIcon={<Send size={12} />}
              >
                Submit
              </ClayButton>
            )}

            {canApproveThis && r.versionId && (
              <ClayButton
                variant="success"
                size="sm"
                onClick={() => approveMutation.mutate(r.versionId!)}
                isLoading={approveMutation.isPending}
                leftIcon={<ShieldCheck size={12} />}
              >
                Approve
              </ClayButton>
            )}

            {lifecycle === 'APPROVED' && canPublishRate && (
              <ClayButton
                variant="success"
                size="sm"
                onClick={() => {
                  setSelectedChart(r)
                  setShowActivateModal(true)
                }}
                leftIcon={<CheckCircle2 size={12} />}
              >
                Publish
              </ClayButton>
            )}

            {lifecycle === 'ACTIVE' && canPublishRate && r.centerId && (
              <ClayButton
                variant="ghost"
                size="sm"
                onClick={() => deactivateMutation.mutate(r.chartId || r.id)}
                isLoading={deactivateMutation.isPending}
              >
                Deactivate Override
              </ClayButton>
            )}
          </div>
        )
      },
    },
  ]

  // Build matrix display tables for modal from actual persisted cells
  const modalGrid = useMemo(() => {
    const rawCells = modalCellsData?.cells || []
    const modeVal = modalCellsData?.axesMode || selectedChart?.axesMode || 'FAT_SNF'
    const fats = Array.from(new Set(rawCells.map((c) => Number(c.fat)))).sort((a, b) => a - b)
    const snfs = Array.from(
      new Set(rawCells.map((c) => (c.snf !== null && c.snf !== undefined ? Number(c.snf) : null)).filter((v): v is number => v !== null))
    ).sort((a, b) => a - b)
    const degrees = Array.from(
      new Set(rawCells.map((c) => (c.degree !== null && c.degree !== undefined ? Number(c.degree) : null)).filter((v): v is number => v !== null))
    ).sort((a, b) => a - b)
    const lookup = new Map<string, number>()
    for (const c of rawCells) {
      lookup.set(makeCellKey(Number(c.fat), c.snf ?? null, c.degree ?? null), Number(c.ratePerLiter))
    }
    return { rawCells, modeVal, fats, snfs, degrees, lookup }
  }, [modalCellsData, selectedChart])

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#211B18] tracking-tight flex items-center gap-2">
            <TrendingUp className="text-[#FF6A00]" /> Rate Chart Governance &amp; Matrix Engine
          </h1>
          <p className="text-sm text-[#817A75]">
            Dairy axes mode: <strong className="text-[#211B18]">{mcResp?.pricingAxesMode || axesMode}</strong> • Degree Unit: CLR Lactometer
          </p>
        </div>

        {/* Four Management Modes */}
        <div className="flex flex-wrap gap-2">
          <ClayButton
            variant={mode === 'EXISTING' ? 'primary' : 'secondary'}
            size="sm"
            leftIcon={<Eye size={15} />}
            onClick={() => setMode('EXISTING')}
          >
            A. Existing Rate Charts
          </ClayButton>
          {canCreateRate && (
            <>
              <ClayButton
                variant={mode === 'MANUAL_MATRIX' ? 'primary' : 'secondary'}
                size="sm"
                leftIcon={<Grid size={15} />}
                onClick={() => {
                  setEditingDraftId(null)
                  setMode('MANUAL_MATRIX')
                }}
              >
                B. Manual Matrix Editor
              </ClayButton>
              <ClayButton
                variant={mode === 'VISION_OCR' ? 'primary' : 'secondary'}
                size="sm"
                leftIcon={<UploadCloud size={15} />}
                onClick={() => setMode('VISION_OCR')}
              >
                C. Vision OCR Import
              </ClayButton>
              <ClayButton
                variant={mode === 'AUTO_BUILDER' ? 'primary' : 'secondary'}
                size="sm"
                leftIcon={<Sparkles size={15} />}
                onClick={() => setMode('AUTO_BUILDER')}
              >
                D. Automatic Rate Chart Builder
              </ClayButton>
            </>
          )}
        </div>
      </div>

      {notice && (
        <ClayAlert
          type={notice.type}
          title={notice.type === 'success' ? 'Action Complete' : 'Action Blocked'}
          message={notice.message}
          action={
            <button onClick={() => setNotice(null)} className="text-xs underline font-bold">
              Dismiss
            </button>
          }
        />
      )}

      {/* Active Axes Configuration Mismatch Remediation Banner */}
      {mismatchedActiveCharts.length > 0 && (
        <ClayAlert
          type="danger"
          title="Rate Chart Axes Mismatch Detected"
          message={
            <div className="space-y-2.5 text-xs">
              {mismatchedActiveCharts.map(({ chart, chartAxes, expectedAxes, reason }) => {
                const scopeLabel = chart.centerId
                  ? `Center: ${centers.find((c) => c.id === chart.centerId)?.name || chart.centerId}`
                  : 'Dairy-Wide'
                return (
                  <div
                    key={chart.chartId || chart.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl bg-white/80 border border-red-200"
                  >
                    <div className="flex items-start gap-2">
                      <AlertTriangle size={15} className="text-red-600 shrink-0 mt-0.5" />
                      <span>
                        Active <strong>{chart.milkCategory}</strong> rate chart <strong>"{chart.title}"</strong> ({scopeLabel}) uses{' '}
                        <strong>'{chartAxes}'</strong> axes, which is incompatible with measurement configuration (
                        <strong>'{expectedAxes}'</strong>). {reason || ''}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 shrink-0">
                      {canCreateRate && (
                        <ClayButton
                          variant="primary"
                          size="sm"
                          onClick={() => openQuickFixForMismatch(chart, expectedAxes)}
                        >
                          Fix: Create Matching {expectedAxes} Chart
                        </ClayButton>
                      )}
                      {canPublishRate && chart.centerId && (
                        <ClayButton
                          variant="secondary"
                          size="sm"
                          isLoading={deactivateMutation.isPending}
                          onClick={() => deactivateMutation.mutate(chart.chartId || chart.id)}
                        >
                          Deactivate Center Override
                        </ClayButton>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          }
        />
      )}

      {/* Discrete 3-Axis GRID Remediation Banner (fixes decimal CLR readings like Degree=29.4) */}
      {(() => {
        const discreteDegreeGridCharts = charts.filter(
          (c) =>
            c.status === 'ACTIVE' &&
            c.pricingType === 'GRID' &&
            (c.axesMode || 'FAT_SNF') === 'FAT_SNF_DEGREE'
        )
        if (discreteDegreeGridCharts.length === 0) return null
        return (
          <ClayAlert
            type="warning"
            title="Decimal CLR (Degree) Readings Need a Formula Rate Chart"
            message={
              <div className="space-y-2 text-xs">
                {discreteDegreeGridCharts.map((chart) => (
                  <div
                    key={`deg-grid-${chart.chartId || chart.id}`}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl bg-white/80 border border-amber-200"
                  >
                    <span>
                      Active <strong>{chart.milkCategory}</strong> chart <strong>"{chart.title}" (v{chart.version})</strong> uses discrete{' '}
                      <strong>GRID</strong> cells for <strong>FAT_SNF_DEGREE</strong>. Analyzer CLR readings like <strong>29.4</strong> fall between fixed Degree steps (e.g. 28, 30) and trigger <code>RATE_CELL_NOT_FOUND</code>.
                    </span>
                    {canCreateRate && (
                      <ClayButton
                        variant="primary"
                        size="sm"
                        onClick={() => openQuickFixConvertToFormula(chart)}
                      >
                        Fix: Convert v{chart.version} to Formula Chart
                      </ClayButton>
                    )}
                  </div>
                ))}
              </div>
            }
          />
        )
      })()}

      {/* Active Rate Charts Banner */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <ClayCard className={`border-l-4 ${cowChartMismatched ? 'border-l-red-500 bg-gradient-to-br from-white to-red-50/40' : 'border-l-emerald-500 bg-gradient-to-br from-white to-[#ECFDF5]/30'}`}>
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-[#ECFDF5] border border-[#A7F3D0] flex items-center justify-center">
                <CowVisual className="w-8 h-8" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-emerald-700">Live Cow Rate Chart</span>
                  {activeCowChart && <ClayBadge variant="cow">v{activeCowChart.version}</ClayBadge>}
                  {cowChartMismatched && <ClayBadge variant="rejected">Axes Mismatch</ClayBadge>}
                </div>
                <h2 className="text-lg font-extrabold text-[#211B18]">{activeCowChart ? activeCowChart.title : 'Not Configured'}</h2>
                <p className="text-xs text-[#817A75]">
                  {activeCowChart
                    ? `${activeCowChart.pricingType} • ${activeCowChart.axesMode || 'FAT_SNF'} • ${activeCowChart.cellCount ?? 0} cells • ${activeCowChart.centerId ? 'Center Override' : 'Org-Wide'} • Eff: ${activeCowChart.effectiveDate}`
                    : 'Create and publish a Cow rate chart'}
                </p>
                {activeCowChart && (
                  <p className="text-[11px] font-mono text-[#817A75]">
                    {[
                      activeCowChart.minFat != null && activeCowChart.maxFat != null ? `Fat ${Number(activeCowChart.minFat).toFixed(1)}-${Number(activeCowChart.maxFat).toFixed(1)}%` : null,
                      (activeCowChart.axesMode || 'FAT_SNF') !== 'FAT_ONLY' && activeCowChart.minSnf != null && activeCowChart.maxSnf != null ? `SNF ${Number(activeCowChart.minSnf).toFixed(1)}-${Number(activeCowChart.maxSnf).toFixed(1)}%` : null,
                      (activeCowChart.axesMode || 'FAT_SNF') === 'FAT_SNF_DEGREE' && activeCowChart.minDegree != null && activeCowChart.maxDegree != null ? `CLR ${Number(activeCowChart.minDegree).toFixed(1)}-${Number(activeCowChart.maxDegree).toFixed(1)}` : null,
                    ].filter(Boolean).join(' • ') || 'Formula / dynamic bounds'}
                    {cowChartMismatched ? ' • Incompatible with capture config' : ' • Compatible'}
                  </p>
                )}
              </div>
            </div>
            {activeCowChart && (
              <ClayButton
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSelectedChart(activeCowChart)
                  setShowMatrixModal(true)
                }}
              >
                Inspect Rates
              </ClayButton>
            )}
          </div>
        </ClayCard>

        <ClayCard className={`border-l-4 ${buffaloChartMismatched ? 'border-l-red-500 bg-gradient-to-br from-white to-red-50/40' : 'border-l-blue-500 bg-gradient-to-br from-white to-[#EFF6FF]/30'}`}>
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-[#EFF6FF] border border-[#BFDBFE] flex items-center justify-center">
                <BuffaloVisual className="w-8 h-8" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-blue-700">Live Buffalo Rate Chart</span>
                  {activeBuffaloChart && <ClayBadge variant="buffalo">v{activeBuffaloChart.version}</ClayBadge>}
                  {buffaloChartMismatched && <ClayBadge variant="rejected">Axes Mismatch</ClayBadge>}
                </div>
                <h2 className="text-lg font-extrabold text-[#211B18]">{activeBuffaloChart ? activeBuffaloChart.title : 'Not Configured'}</h2>
                <p className="text-xs text-[#817A75]">
                  {activeBuffaloChart
                    ? `${activeBuffaloChart.pricingType} • ${activeBuffaloChart.axesMode || 'FAT_SNF'} • ${activeBuffaloChart.cellCount ?? 0} cells • ${activeBuffaloChart.centerId ? 'Center Override' : 'Org-Wide'} • Eff: ${activeBuffaloChart.effectiveDate}`
                    : 'Create and publish a Buffalo rate chart'}
                </p>
                {activeBuffaloChart && (
                  <p className="text-[11px] font-mono text-[#817A75]">
                    {[
                      activeBuffaloChart.minFat != null && activeBuffaloChart.maxFat != null ? `Fat ${Number(activeBuffaloChart.minFat).toFixed(1)}-${Number(activeBuffaloChart.maxFat).toFixed(1)}%` : null,
                      (activeBuffaloChart.axesMode || 'FAT_SNF') !== 'FAT_ONLY' && activeBuffaloChart.minSnf != null && activeBuffaloChart.maxSnf != null ? `SNF ${Number(activeBuffaloChart.minSnf).toFixed(1)}-${Number(activeBuffaloChart.maxSnf).toFixed(1)}%` : null,
                      (activeBuffaloChart.axesMode || 'FAT_SNF') === 'FAT_SNF_DEGREE' && activeBuffaloChart.minDegree != null && activeBuffaloChart.maxDegree != null ? `CLR ${Number(activeBuffaloChart.minDegree).toFixed(1)}-${Number(activeBuffaloChart.maxDegree).toFixed(1)}` : null,
                    ].filter(Boolean).join(' • ') || 'Formula / dynamic bounds'}
                    {buffaloChartMismatched ? ' • Incompatible with capture config' : ' • Compatible'}
                  </p>
                )}
              </div>
            </div>
            {activeBuffaloChart && (
              <ClayButton
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSelectedChart(activeBuffaloChart)
                  setShowMatrixModal(true)
                }}
              >
                Inspect Rates
              </ClayButton>
            )}
          </div>
        </ClayCard>
      </div>

      {/* MODE A: Existing Charts */}
      {mode === 'EXISTING' && (
        <ClayCard className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-extrabold text-[#211B18]">Existing Rate Charts &amp; Governance History</h2>
              <p className="text-xs text-[#817A75]">Filter by milk category, org-wide vs center-override, and inspect actual persisted rates</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <select
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value as any)}
                className="px-2.5 py-1.5 text-xs rounded-xl border border-[#F1E7E0] bg-white font-semibold"
              >
                <option value="ALL">All Categories</option>
                <option value="COW">Cow Only</option>
                <option value="BUFFALO">Buffalo Only</option>
              </select>
              <select
                value={filterScope}
                onChange={(e) => setFilterScope(e.target.value as any)}
                className="px-2.5 py-1.5 text-xs rounded-xl border border-[#F1E7E0] bg-white font-semibold"
              >
                <option value="ALL">All Scopes</option>
                <option value="ORGANIZATION_WIDE">Dairy-Wide</option>
                <option value="CENTER_SPECIFIC">Center Override</option>
              </select>
              <select
                value={filterCenterId}
                onChange={(e) => setFilterCenterId(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-xl border border-[#F1E7E0] bg-white font-semibold"
              >
                <option value="">All Centers</option>
                {centers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <ClayTable
            columns={columns}
            data={filteredCharts}
            keyExtractor={(r) => `${r.chartId || r.id}-${r.versionId || r.version}`}
            isLoading={isLoading}
            emptyMessage="No rate charts found matching filter criteria."
          />
        </ClayCard>
      )}

      {/* MODE B: Manual Matrix Editor (or Formula Builder) */}
      {mode === 'MANUAL_MATRIX' && (
        <ClayCard className="space-y-5">
          <div>
            <h2 className="text-lg font-extrabold text-[#211B18]">
              {editingDraftId ? 'Edit Draft Rate Matrix' : 'B. Manual Rate Matrix Builder'}
            </h2>
            <p className="text-xs text-[#817A75]">
              Dynamic rows &amp; columns matching configured measurement axes. Every cell is saved explicitly—never auto-replaced by formulas.
            </p>
          </div>
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <ClayInput
                label="Chart Title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Winter Cow Rate Matrix"
              />
              <ClaySelect
                label="Milk Category"
                value={milkCategory}
                onChange={(e) => setMilkCategory(e.target.value as 'COW' | 'BUFFALO')}
                options={[
                  { value: 'COW', label: 'Cow Milk' },
                  { value: 'BUFFALO', label: 'Buffalo Milk' },
                ]}
              />
              <ClaySelect
                label="Rate Axes Mode"
                value={axesMode}
                onChange={(e) => setAxesMode(e.target.value as RateAxesMode)}
                options={[
                  { value: 'FAT_ONLY', label: 'Fat Only (1-Axis)' },
                  { value: 'FAT_SNF', label: 'Fat + SNF (2-Axis)' },
                  { value: 'FAT_SNF_DEGREE', label: 'Fat + SNF + Degree CLR (3-Axis)' },
                ]}
              />
              <ClaySelect
                label="Scope"
                value={targetCenterId}
                onChange={(e) => setTargetCenterId(e.target.value)}
                options={[
                  { value: '', label: 'Entire Dairy (Default)' },
                  ...centers.map((c) => ({ value: c.id, label: `Center: ${c.name}` })),
                ]}
              />
            </div>

            {effectiveManualMc && !validateChartAxesAgainstMeasurementConfig(axesMode, effectiveManualMc).isCompatible && (
              <ClayAlert
                type="warning"
                title="Axes Mode Incompatible with Capture Config"
                message={
                  validateChartAxesAgainstMeasurementConfig(axesMode, effectiveManualMc).reason ||
                  `Selected axes mode '${axesMode}' requires measurements disabled in '${effectiveManualAxesMode}' config.`
                }
                action={
                  <ClayButton variant="secondary" size="sm" onClick={() => setAxesMode(effectiveManualAxesMode)}>
                    Use {effectiveManualAxesMode}
                  </ClayButton>
                }
              />
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-[#FFF8F2] rounded-2xl border border-[#FFE9DC]">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-[#211B18]">Entry Type:</span>
                <ClayButton
                  size="sm"
                  variant={manualCreationType === 'MATRIX' ? 'primary' : 'ghost'}
                  onClick={() => setManualCreationType('MATRIX')}
                >
                  Explicit Editable Matrix (GRID)
                </ClayButton>
                <ClayButton
                  size="sm"
                  variant={manualCreationType === 'FORMULA' ? 'primary' : 'ghost'}
                  onClick={() => setManualCreationType('FORMULA')}
                >
                  Saved Linear Formula
                </ClayButton>
              </div>
              <div className="flex items-center gap-2">
                <ClayInput label="Effective Date" type="date" value={effectiveDate} onChange={(e) => setEffectiveDate(e.target.value)} />
              </div>
            </div>

            {/* Axis Range & Step Controls */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <ClayInput label="Min Fat %" type="number" step="0.1" value={minFat} onChange={(e) => setMinFat(e.target.value)} />
              <ClayInput label="Max Fat %" type="number" step="0.1" value={maxFat} onChange={(e) => setMaxFat(e.target.value)} />
              <ClayInput label="Fat Step" type="number" step="0.1" value={fatStep} onChange={(e) => setFatStep(e.target.value)} />
              {axesMode !== 'FAT_ONLY' && (
                <>
                  <ClayInput label="Min SNF %" type="number" step="0.1" value={minSnf} onChange={(e) => setMinSnf(e.target.value)} />
                  <ClayInput label="Max SNF %" type="number" step="0.1" value={maxSnf} onChange={(e) => setMaxSnf(e.target.value)} />
                  <ClayInput label="SNF Step" type="number" step="0.1" value={snfStep} onChange={(e) => setSnfStep(e.target.value)} />
                </>
              )}
            </div>

            {axesMode === 'FAT_SNF_DEGREE' && (
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 p-3 bg-indigo-50/60 rounded-2xl border border-indigo-200">
                <ClayInput label="Min CLR Degree" type="number" step="0.5" value={minDegree} onChange={(e) => setMinDegree(e.target.value)} />
                <ClayInput label="Max CLR Degree" type="number" step="0.5" value={maxDegree} onChange={(e) => setMaxDegree(e.target.value)} />
                <ClayInput label="Degree Step" type="number" step="0.5" value={degreeStep} onChange={(e) => setDegreeStep(e.target.value)} />
                <ClaySelect
                  label="Viewing CLR Slice"
                  value={String(currentConfiguredDegree)}
                  onChange={(e) => setTargetDegree(e.target.value)}
                  options={(degreeAxisValues.length > 0 ? degreeAxisValues : [28.0]).map((d) => ({
                    value: String(d),
                    label: `${d.toFixed(1)} CLR`,
                  }))}
                />
              </div>
            )}

            {manualCreationType === 'FORMULA' ? (
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <ClayInput label="Base Rate (₹/L)" type="number" step="0.01" value={baseRate} onChange={(e) => setBaseRate(e.target.value)} />
                <ClayInput label="Fat Factor (₹ per +1% Fat)" type="number" step="0.1" value={fatFactor} onChange={(e) => setFatFactor(e.target.value)} />
                {axesMode !== 'FAT_ONLY' && (
                  <ClayInput label="SNF Factor (₹ per +1% SNF)" type="number" step="0.1" value={snfFactor} onChange={(e) => setSnfFactor(e.target.value)} />
                )}
                {axesMode === 'FAT_SNF_DEGREE' && (
                  <ClayInput label="Degree Factor (₹ per +1 CLR)" type="number" step="0.1" value={degreeFactor} onChange={(e) => setDegreeFactor(e.target.value)} />
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-end justify-between gap-3 bg-[#FCF8F5] p-3 rounded-2xl border border-[#F1E7E0]">
                  <div className="flex flex-wrap items-end gap-2">
                    <ClayInput label="Helper Base ₹" type="number" step="0.01" value={baseRate} onChange={(e) => setBaseRate(e.target.value)} />
                    <ClayInput label="Fat Step ₹" type="number" step="0.1" value={fatFactor} onChange={(e) => setFatFactor(e.target.value)} />
                    {axesMode !== 'FAT_ONLY' && (
                      <ClayInput label="SNF Step ₹" type="number" step="0.1" value={snfFactor} onChange={(e) => setSnfFactor(e.target.value)} />
                    )}
                    <ClayButton variant="secondary" size="sm" onClick={handleSeedHelperMatrix} leftIcon={<Calculator size={14} />}>
                      Pre-fill Grid (Optional Helper)
                    </ClayButton>
                  </div>
                  <div className="text-xs font-semibold text-[#817A75]">
                    Entered cells: <strong className="text-[#211B18]">{manualMatrixValidation.cells.length}</strong> • Missing:{' '}
                    <strong className={manualMatrixValidation.missingCount > 0 ? 'text-amber-600' : 'text-emerald-600'}>
                      {manualMatrixValidation.missingCount}
                    </strong>
                  </div>
                </div>

                {/* Editable Grid Table */}
                <div className="overflow-x-auto border border-[#F1E7E0] rounded-2xl">
                  <table className="w-full text-xs border-collapse">
                    <thead className="bg-[#FFF5EE] text-[#817A75] font-bold">
                      <tr>
                        <th className="p-2 border border-[#F1E7E0] text-left">
                          {axesMode === 'FAT_ONLY' ? 'Fat %' : axesMode === 'FAT_SNF_DEGREE' ? `Fat \\ SNF (${currentConfiguredDegree.toFixed(1)} CLR)` : 'Fat \\ SNF'}
                        </th>
                        {axesMode === 'FAT_ONLY' ? (
                          <th className="p-2 border border-[#F1E7E0]">Rate per Liter (₹)</th>
                        ) : (
                          snfAxisValues.map((s) => (
                            <th key={s} className="p-2 border border-[#F1E7E0] text-center">
                              {s.toFixed(1)}%
                            </th>
                          ))
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {fatAxisValues.map((f) => (
                        <tr key={f} className="hover:bg-[#FFF9F4]">
                          <td className="p-2 font-bold bg-[#FCF8F5] border border-[#F1E7E0] whitespace-nowrap">{f.toFixed(1)}% Fat</td>
                          {axesMode === 'FAT_ONLY' ? (
                            <td className="p-1.5 border border-[#F1E7E0]">
                              {(() => {
                                const key = makeCellKey(f, null, null)
                                const val = matrixInputs[key] ?? ''
                                const invalid = val.trim() !== '' && (!Number.isFinite(Number(val)) || Number(val) <= 0)
                                return (
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={val}
                                    onChange={(e) => setMatrixInputs((prev) => ({ ...prev, [key]: e.target.value }))}
                                    placeholder="0.00"
                                    className={`w-28 px-2 py-1 rounded-lg border font-mono text-xs ${
                                      invalid ? 'border-red-500 bg-red-50' : !val ? 'border-amber-300 bg-amber-50/40' : 'border-[#E6DDD6] bg-white'
                                    }`}
                                  />
                                )
                              })()}
                            </td>
                          ) : (
                            snfAxisValues.map((s) => {
                              const deg = axesMode === 'FAT_SNF_DEGREE' ? currentConfiguredDegree : null
                              const key = makeCellKey(f, s, deg)
                              const val = matrixInputs[key] ?? ''
                              const invalid = val.trim() !== '' && (!Number.isFinite(Number(val)) || Number(val) <= 0)
                              return (
                                <td key={s} className="p-1 border border-[#F1E7E0] text-center">
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={val}
                                    onChange={(e) => setMatrixInputs((prev) => ({ ...prev, [key]: e.target.value }))}
                                    placeholder="₹"
                                    className={`w-20 px-1.5 py-1 rounded-lg border font-mono text-xs text-center ${
                                      invalid ? 'border-red-500 bg-red-50' : !val ? 'border-amber-300 bg-amber-50/40' : 'border-[#E6DDD6] bg-white'
                                    }`}
                                  />
                                </td>
                              )
                            })
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {!manualMatrixValidation.isValid && (
                  <ClayAlert
                    type="warning"
                    title="Matrix Validation Checks"
                    message={
                      <ul className="list-disc pl-4 text-xs space-y-0.5">
                        {manualMatrixValidation.errors.map((err, i) => (
                          <li key={i}>{err}</li>
                        ))}
                      </ul>
                    }
                  />
                )}
              </div>
            )}

            <ClayInput
              label="Change Notes / Audit Rationale"
              value={changeNotes}
              onChange={(e) => setChangeNotes(e.target.value)}
              placeholder="e.g. Revised seasonal Fat/SNF procurement chart"
            />

            <div className="flex justify-end gap-2 pt-2">
              <ClayButton variant="ghost" onClick={() => setMode('EXISTING')}>
                Cancel
              </ClayButton>
              <ClayButton
                variant="primary"
                isLoading={createDraftMutation.isPending}
                disabled={manualCreationType === 'MATRIX' && !manualMatrixValidation.isValid}
                onClick={() => createDraftMutation.mutate()}
                leftIcon={<PlusCircle size={15} />}
              >
                {editingDraftId ? 'Save Updated Draft' : 'Save as Draft Version'}
              </ClayButton>
            </div>
          </div>
        </ClayCard>
      )}

      {/* MODE C: Vision OCR Import */}
      {mode === 'VISION_OCR' && (
        <ClayCard className="space-y-5">
          <div>
            <h2 className="text-lg font-extrabold text-[#211B18]">C. Vision OCR Rate Chart Import</h2>
            <p className="text-xs text-[#817A75]">
              Upload JPG, PNG, WebP, or PDF. Extracted cells must be reviewed &amp; corrected by Admin before saving as Draft (never auto-published).
            </p>
          </div>
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <ClayInput label="Chart Title" value={ocrTitle} onChange={(e) => setOcrTitle(e.target.value)} placeholder="e.g. Union April Chart" />
              <ClaySelect
                label="Milk Category"
                value={ocrMilkCategory}
                onChange={(e) => {
                  const nextCat = e.target.value as 'COW' | 'BUFFALO'
                  setOcrMilkCategory(nextCat)
                  if (ocrCells.length > 0) {
                    setOcrCells((prev) =>
                      revalidateOcrRows(
                        prev,
                        nextCat,
                        ocrMeta?.axesMode || effectiveOcrAxesMode,
                        extractBoundsOverride(effectiveOcrMc)
                      )
                    )
                  }
                }}
                options={[
                  { value: 'COW', label: 'Cow Milk' },
                  { value: 'BUFFALO', label: 'Buffalo Milk' },
                ]}
              />
              <ClaySelect
                label="Scope"
                value={ocrTargetCenterId}
                onChange={(e) => setOcrTargetCenterId(e.target.value)}
                options={[
                  { value: '', label: 'Entire Dairy (Default)' },
                  ...centers.map((c) => ({ value: c.id, label: `Center: ${c.name}` })),
                ]}
              />
              <ClayInput label="Effective Date" type="date" value={ocrEffectiveDate} onChange={(e) => setOcrEffectiveDate(e.target.value)} />
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs bg-[#FFF5EE] border border-[#FFE9DC] px-3 py-2 rounded-xl">
              <span className="font-semibold text-[#211B18]">
                Active Measurement Config for Target Scope:
              </span>
              <ClayBadge variant="cow">{effectiveOcrAxesMode}</ClayBadge>
              <span className="text-[#817A75]">
                v{effectiveOcrMc?.versionNumber || 1} ({ocrTargetCenterId ? 'Center Resolved' : 'Organization-Wide'})
                {' • '}Captures: Fat{effectiveOcrMc?.snfEnabled !== false ? ' + SNF' : ''}{effectiveOcrMc?.degreeEnabled ? ' + Degree (CLR)' : ''}
              </span>
              {ocrFileName && (
                <span className="ml-auto font-mono text-[11px] text-[#211B18]">
                  File: <strong>{ocrFileName}</strong>
                </span>
              )}
              <span className="w-full text-[11px] text-[#817A75]">
                Each milk category keeps its own printed chart axes (e.g. COW = FAT_SNF_DEGREE, BUFFALO = FAT_SNF). OCR auto-detects the source chart&apos;s axes cleanly without forcing Degree where absent.
              </span>
            </div>

            <div className="p-6 border-2 border-dashed border-[#E6DDD6] rounded-2xl bg-[#FCF8F5] text-center space-y-2">
              <UploadCloud className="w-8 h-8 text-[#FF6A00] mx-auto" />
              <p className="text-sm font-bold text-[#211B18]">Select Rate Chart Image or PDF for Server-Side Vision OCR Extraction</p>
              <p className="text-xs text-[#817A75]">Supported: JPG, PNG, WebP, PDF (max backend configured limit). API credentials are strictly server-side.</p>
              <div className="pt-2">
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
                  onChange={handleOcrFileUpload}
                  disabled={ocrLoading}
                  className="text-xs"
                />
              </div>
              {ocrLoading && (
                <div className="max-w-md mx-auto pt-2 space-y-2">
                  <div className="w-full bg-[#EFE5DE] rounded-full h-2 overflow-hidden">
                    <div
                      className="bg-[#FF6A00] h-2 transition-all duration-300"
                      style={{ width: `${Math.min(100, Math.max(8, ocrProgress?.progressPercent ?? 15))}%` }}
                    />
                  </div>
                  <p className="text-xs font-bold text-[#FF6A00]">
                    {ocrLifecycleStage === 'PREPROCESSING'
                      ? 'Inspecting orientation & preparing rate chart image...'
                      : ocrLifecycleStage === 'RETRY_WAIT'
                        ? ocrProgress?.stage || 'Waiting to retry transient connection...'
                        : `Extracting table structure (${ocrProgress?.stage || 'PROCESSING'} • ${ocrProgress?.progressPercent ?? 20}%)...`}
                  </p>
                  <div>
                    <ClayButton
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={handleCancelOcr}
                    >
                      Cancel OCR Extraction
                    </ClayButton>
                  </div>
                </div>
              )}
              {lastOcrPayload && !ocrLoading && lastOcrPayload.mimeType !== 'application/pdf' && (
                <div className="pt-2 flex flex-wrap items-center justify-center gap-2 text-[11px] text-[#6B625C]">
                  {lastOcrPayload.originalWidth && lastOcrPayload.originalHeight && (
                    <span>
                      Dimensions: {lastOcrPayload.originalWidth}×{lastOcrPayload.originalHeight}
                      {lastOcrPayload.processedWidth &&
                      lastOcrPayload.processedHeight &&
                      (lastOcrPayload.processedWidth !== lastOcrPayload.originalWidth ||
                        lastOcrPayload.processedHeight !== lastOcrPayload.originalHeight)
                        ? ` → ${lastOcrPayload.processedWidth}×${lastOcrPayload.processedHeight}`
                        : ''}
                    </span>
                  )}
                  <ClayButton
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setShowCropControls((prev) => !prev)}
                  >
                    {showCropControls ? 'Hide Crop Controls' : 'Crop Dense Table Section'}
                  </ClayButton>
                  {lastOcrPayload.fileBase64 !== lastOcrPayload.originalDataUrl && (
                    <ClayButton
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={handleResetToOriginalImage}
                    >
                      Restore Full Original Image
                    </ClayButton>
                  )}
                </div>
              )}
              {showCropControls && lastOcrPayload && lastOcrPayload.mimeType !== 'application/pdf' && (
                <div className="mt-3 p-4 rounded-xl bg-white border border-[#E6DDD6] text-left max-w-xl mx-auto space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#211B18]">Optional Dense Rate-Chart Crop (% Margins Trim)</span>
                    <span className="text-[11px] text-[#817A75]">Original photo remains recoverable</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <ClayInput
                      label="Top Trim %"
                      type="number"
                      value={String(cropBox.topPct)}
                      onChange={(e) => setCropBox((p) => ({ ...p, topPct: Math.max(0, Math.min(75, Number(e.target.value) || 0)) }))}
                    />
                    <ClayInput
                      label="Bottom Trim %"
                      type="number"
                      value={String(cropBox.bottomPct)}
                      onChange={(e) => setCropBox((p) => ({ ...p, bottomPct: Math.max(0, Math.min(75, Number(e.target.value) || 0)) }))}
                    />
                    <ClayInput
                      label="Left Trim %"
                      type="number"
                      value={String(cropBox.leftPct)}
                      onChange={(e) => setCropBox((p) => ({ ...p, leftPct: Math.max(0, Math.min(75, Number(e.target.value) || 0)) }))}
                    />
                    <ClayInput
                      label="Right Trim %"
                      type="number"
                      value={String(cropBox.rightPct)}
                      onChange={(e) => setCropBox((p) => ({ ...p, rightPct: Math.max(0, Math.min(75, Number(e.target.value) || 0)) }))}
                    />
                  </div>
                  <div className="flex flex-wrap gap-2 justify-end">
                    <ClayButton type="button" size="sm" variant="ghost" onClick={handleResetToOriginalImage}>
                      Reset Full Image
                    </ClayButton>
                    <ClayButton type="button" size="sm" variant="primary" disabled={ocrLoading} onClick={handleApplyCropAndExtract}>
                      Crop &amp; Re-run OCR
                    </ClayButton>
                  </div>
                </div>
              )}
            </div>

            {ocrError && (
              <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 space-y-3">
                <div className="flex items-start gap-2.5 text-rose-900">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="space-y-1 text-xs min-w-0">
                    <div className="font-bold flex flex-wrap items-center gap-2">
                      <span>Vision OCR Recovery &amp; Fallback Options</span>
                      <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-rose-100 border border-rose-300">
                        {ocrError.code || 'OCR_REQUEST_FAILED'}
                      </span>
                      {ocrError.rawCode && ocrError.rawCode !== ocrError.code && (
                        <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-white border border-rose-200 text-rose-800">
                          {ocrError.rawCode}
                        </span>
                      )}
                      {ocrError.details?.upstreamStatus && (
                        <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-white border border-rose-200 text-rose-700">
                          HTTP {ocrError.details.upstreamStatus}
                        </span>
                      )}
                    </div>
                    {ocrError.message && (
                      <p className="text-xs text-rose-900 font-medium break-words">
                        {ocrError.message}
                      </p>
                    )}
                    <p className="text-[11px] text-rose-700">
                      Context preserved: <strong>{ocrMilkCategory} Milk</strong> •{' '}
                      {ocrTargetCenterId
                        ? `Center: ${centers.find((c) => c.id === ocrTargetCenterId)?.name || ocrTargetCenterId}`
                        : 'Organization-Wide'}
                      {ocrFileName ? ` • File: ${ocrFileName}` : ''}
                      {ocrError.details?.finishReason ? ` • finish_reason=${ocrError.details.finishReason}` : ''}
                      {ocrError.details?.maxTokensUsed ? ` • max_tokens=${ocrError.details.maxTokensUsed}` : ''}
                      {ocrError.details?.retryUsed ? ' • Auto-retry attempted' : ''}
                    </p>
                    {ocrDiagnostics && (
                      <div className="mt-1.5 p-2 rounded-lg bg-white/80 border border-rose-200 font-mono text-[11px] text-rose-900 space-y-0.5">
                        <div>
                          OCR Request: failed{ocrDiagnostics.jobId ? ` • Job: ${ocrDiagnostics.jobId}` : ''}{ocrDiagnostics.requestId ? ` • Req: ${ocrDiagnostics.requestId}` : ''}
                        </div>
                        <div>
                          Preprocessing: {ocrDiagnostics.preprocessingDurationMs != null ? `${(ocrDiagnostics.preprocessingDurationMs / 1000).toFixed(2)}s` : '—'}
                          {' • '}Provider response: {ocrDiagnostics.providerDurationMs != null ? `${(ocrDiagnostics.providerDurationMs / 1000).toFixed(1)}s` : '—'}
                          {' • '}Total: {ocrDiagnostics.totalDurationMs != null ? `${(ocrDiagnostics.totalDurationMs / 1000).toFixed(1)}s` : '—'}
                        </div>
                        <div>
                          Failure layer: {ocrDiagnostics.failureLayer || 'UNKNOWN'}
                          {ocrDiagnostics.timeoutLayer ? ` (${ocrDiagnostics.timeoutLayer})` : ''}
                          {' • '}Error: {ocrDiagnostics.errorCode || ocrError.code}
                          {' • '}Retries: {ocrDiagnostics.retryCount}
                          {' • '}Retryable: {ocrDiagnostics.retryable ? 'YES' : 'NO'}
                        </div>
                      </div>
                    )}
                    {(ocrError.code === 'VISION_OCR_PROVIDER_AUTH_ERROR' ||
                      ocrError.rawCode === 'VISION_OCR_CREDENTIALS_MISSING' ||
                      ocrError.rawCode === 'VISION_OCR_NOT_CONFIGURED') && (
                      <p className="text-[11px] text-rose-800">
                        Configure backend secrets: <code>VISION_OCR_PROVIDER</code>, <code>VISION_OCR_BASE_URL</code>, <code>VISION_OCR_API_KEY</code>, and <code>VISION_OCR_MODEL_ID</code>, then restart the backend. (Authentication errors are not auto-retried.)
                      </p>
                    )}
                    {(ocrError.code === 'VISION_OCR_INVALID_RESPONSE' ||
                      ocrError.rawCode === 'VISION_OCR_TRUNCATED_RESPONSE') && (
                      <p className="text-[11px] text-rose-800">
                        Dense rate charts can exceed one OCR output limit. Crop the image into smaller FAT/SNF sections, retry OCR, or use <strong>Enter Matrix Manually Instead</strong> / Automatic Builder.
                      </p>
                    )}
                    {(ocrDiagnostics?.legacySyncFallback || /timed out after 51000ms/i.test(ocrError.message || '')) && (
                      <p className="text-[11px] font-semibold text-amber-900 bg-amber-50 border border-amber-300 rounded-lg px-2.5 py-1.5">
                        Stale Backend Detected ({ocrDiagnostics?.apiBaseUrl || 'proxied API'}): <code>POST /rate-charts/ocr-jobs</code> returned HTTP 404 or legacy <code>51000ms</code> cutoff fired. Deploy the updated backend branch to Render (with <code>VISION_OCR_TIMEOUT_MS=120000</code>), or start local backend with <code>VITE_API_PROXY_TARGET=http://127.0.0.1:4000</code>.
                      </p>
                    )}
                    {(ocrError.code === 'NETWORK_CONNECTION_ERROR' ||
                      ocrError.code === 'CLIENT_REQUEST_TIMEOUT' ||
                      ocrError.code === 'BACKEND_REQUEST_TIMEOUT' ||
                      ocrError.code === 'VISION_OCR_TIMEOUT') && (
                      <p className="text-[11px] text-rose-800">
                        If the backend is waking up on Render Free Tier or timed out processing a dense photo, wait 10–20 seconds and click <strong>Retry OCR Extraction</strong>, crop into a smaller image, or use <strong>Enter Matrix Manually Instead</strong>.
                      </p>
                    )}
                    {ocrError.code === 'DOCUMENT_TOO_LARGE' && (
                      <p className="text-[11px] text-rose-800">
                        Reduce the file size or crop the rate chart table tightly around the numbers and upload again.
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {lastOcrPayload && (
                    <ClayButton
                      type="button"
                      variant="primary"
                      size="sm"
                      disabled={ocrLoading}
                      onClick={handleRetryOcr}
                      leftIcon={<RefreshCw size={14} />}
                    >
                      Retry OCR Extraction
                    </ClayButton>
                  )}
                  <ClayButton
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={handleSwitchOcrToManual}
                    leftIcon={<Grid size={14} />}
                  >
                    Enter Matrix Manually Instead
                  </ClayButton>
                </div>
              </div>
            )}

            {ocrMeta && (() => {
              const ocrBounds = getMatrixAxisBounds(ocrMilkCategory, extractBoundsOverride(effectiveOcrMc))
              const liveValid = ocrCells.filter((c) => c.status === 'VALID').length
              const liveUncertain = ocrCells.filter((c) => c.status === 'UNCERTAIN').length
              const liveBad = ocrCells.filter((c) => c.status === 'MISSING' || c.status === 'INVALID').length
              const liveCompleteness = analyzeRateMatrixCompleteness(
                ocrCells
                  .filter((c) => c.fatPercentage.trim() !== '')
                  .map((c) => ({
                    fatPercentage: Number(c.fatPercentage),
                    snfPercentage: ocrMeta.axesMode === 'FAT_ONLY' ? null : (c.snfPercentage.trim() ? Number(c.snfPercentage) : null),
                    degreePercentage: ocrMeta.axesMode === 'FAT_SNF_DEGREE' ? (c.degreePercentage.trim() ? Number(c.degreePercentage) : null) : null,
                  }))
                  .filter((c) => Number.isFinite(c.fatPercentage)),
                ocrMeta.axesMode
              )
              const catMismatchNow = Boolean(ocrMeta.detectedMilkCategory && ocrMeta.detectedMilkCategory !== ocrMilkCategory)
              const axesMismatchNow = Boolean(ocrMeta.targetAxesMode && ocrMeta.axesMode !== ocrMeta.targetAxesMode)
              const hasHighCowFat = ocrMilkCategory === 'COW' && ocrCells.some((c) => Number(c.fatPercentage) > 8.5)
              const ocrAxesCompat = effectiveOcrMc
                ? validateChartAxesAgainstMeasurementConfig(ocrMeta.axesMode, effectiveOcrMc)
                : { isCompatible: true }
              return (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-[#FFF5EE] border border-[#FFE9DC] text-xs">
                  <div className="space-y-0.5">
                    <span>
                      Provider: <strong>{ocrMeta.provider}</strong> ({ocrMeta.modelId}) • Draft Axes: <strong>{ocrMeta.axesMode}</strong>
                      {ocrMeta.sourceDocumentTitle ? ` • Title: "${ocrMeta.sourceDocumentTitle}"` : ''}
                    </span>
                    <p className="text-[11px] text-[#817A75]">
                      Detected Source Category: <strong>{ocrMeta.detectedMilkCategory || 'Unknown (confirm manually)'}</strong> • Detected Axes: <strong>{ocrMeta.detectedAxesMode || ocrMeta.axesMode}</strong>
                      {ocrMeta.printedEffectiveDate ? ` • Printed Effective Date: ${ocrMeta.printedEffectiveDate}` : ''}
                    </p>
                    {ocrDiagnostics && (
                      <p className="text-[11px] font-mono text-[#6B625C]">
                        OCR Request: completed{ocrDiagnostics.jobId ? ` • Job: ${ocrDiagnostics.jobId}` : ''} • Preprocessing: {ocrDiagnostics.preprocessingDurationMs != null ? `${(ocrDiagnostics.preprocessingDurationMs / 1000).toFixed(2)}s` : '—'} • Provider response: {ocrDiagnostics.providerDurationMs != null ? `${(ocrDiagnostics.providerDurationMs / 1000).toFixed(1)}s` : '—'} • Total: {ocrDiagnostics.totalDurationMs != null ? `${(ocrDiagnostics.totalDurationMs / 1000).toFixed(1)}s` : '—'} • Retries: {ocrDiagnostics.retryCount}
                      </p>
                    )}
                    <p className="text-[11px] text-[#817A75]">
                      Valid Fat range: {ocrBounds.fat.min}–{ocrBounds.fat.max}%
                      {ocrMeta.axesMode !== 'FAT_ONLY' ? ` • SNF: ${ocrBounds.snf.min}–${ocrBounds.snf.max}%` : ''}
                      {ocrMeta.axesMode === 'FAT_SNF_DEGREE' ? ` • Degree: ${ocrBounds.degree.min}–${ocrBounds.degree.max} CLR` : ''} • Matrix Completeness: <strong>{liveCompleteness.actualCellCount}/{liveCompleteness.expectedCellCount}</strong> cells
                      {liveCompleteness.missingCount > 0 ? ` (${liveCompleteness.missingCount} missing)` : ''}
                      {liveCompleteness.duplicateCount > 0 ? ` (${liveCompleteness.duplicateCount} duplicate)` : ''}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <ClayBadge variant="approved">Valid: {liveValid}</ClayBadge>
                    <ClayBadge variant="warning">Uncertain: {liveUncertain}</ClayBadge>
                    <ClayBadge variant="rejected">Missing/Invalid: {liveBad}</ClayBadge>
                  </div>
                </div>

                {/* Editable Review Controls: Separate Source Chart Category/Axes from Target Collection Config */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3 rounded-2xl bg-white border border-[#F1E7E0]">
                  <ClaySelect
                    label="Reviewed Draft Milk Category"
                    value={ocrMilkCategory}
                    onChange={(e) => {
                      const nextCat = e.target.value as 'COW' | 'BUFFALO'
                      setOcrMilkCategory(nextCat)
                      setOcrConfirmed(false)
                      setOcrCells((prev) =>
                        revalidateOcrRows(prev, nextCat, ocrMeta.axesMode, extractBoundsOverride(effectiveOcrMc))
                      )
                    }}
                    options={[
                      { value: 'COW', label: 'Cow Milk' },
                      { value: 'BUFFALO', label: 'Buffalo Milk' },
                    ]}
                  />
                  <ClaySelect
                    label="Reviewed Draft Pricing Axes"
                    value={ocrMeta.axesMode}
                    onChange={(e) => {
                      const nextAxes = e.target.value as RateAxesMode
                      setOcrConfirmed(false)
                      setOcrMeta((prev) => (prev ? { ...prev, axesMode: nextAxes } : prev))
                      setOcrCells((prev) =>
                        revalidateOcrRows(prev, ocrMilkCategory, nextAxes, extractBoundsOverride(effectiveOcrMc))
                      )
                    }}
                    options={[
                      { value: 'FAT_ONLY', label: 'FAT_ONLY (1-Axis)' },
                      { value: 'FAT_SNF', label: 'FAT_SNF (2-Axis)' },
                      { value: 'FAT_SNF_DEGREE', label: 'FAT_SNF_DEGREE (3-Axis CLR)' },
                    ]}
                  />
                  <div className="flex flex-col justify-end gap-1.5 text-xs">
                    {ocrMeta.printedEffectiveDate && ocrMeta.printedEffectiveDate !== ocrEffectiveDate && (
                      <ClayButton
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setOcrEffectiveDate(ocrMeta.printedEffectiveDate!)
                          setOcrConfirmed(false)
                        }}
                      >
                        Use Detected Date ({ocrMeta.printedEffectiveDate})
                      </ClayButton>
                    )}
                    <ClayBadge variant={ocrAxesCompat.isCompatible ? 'approved' : 'rejected'}>
                      {ocrAxesCompat.isCompatible ? 'Compatible with Capture Config' : 'Capture Config Disabled Field'}
                    </ClayBadge>
                  </div>
                </div>

                {catMismatchNow && ocrMeta.detectedMilkCategory && (
                  <ClayAlert
                    type="warning"
                    title="Source Milk Category Mismatch"
                    message={
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span>
                          Document title/content indicates <strong>{ocrMeta.detectedMilkCategory}</strong> milk, but your selected target category is <strong>{ocrMilkCategory}</strong>.
                        </span>
                        <ClayButton
                          type="button"
                          size="sm"
                          variant="primary"
                          onClick={() => {
                            const targetCat = ocrMeta.detectedMilkCategory!
                            setOcrMilkCategory(targetCat)
                            setOcrConfirmed(false)
                            setOcrCells((prev) =>
                              revalidateOcrRows(prev, targetCat, ocrMeta.axesMode, extractBoundsOverride(effectiveOcrMc))
                            )
                          }}
                        >
                          Use Detected Category ({ocrMeta.detectedMilkCategory})
                        </ClayButton>
                      </div>
                    }
                  />
                )}

                {axesMismatchNow && (
                  <ClayAlert
                    type="info"
                    title="Source Document Axes Differ from Target Measurement Config"
                    message={
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span>
                          Detected chart uses <strong>{ocrMeta.axesMode}</strong>, whereas target scope config derives <strong>{ocrMeta.targetAxesMode}</strong>. Category-specific charts (e.g. COW FAT_SNF_DEGREE and BUFFALO FAT_SNF) can coexist safely when required inputs are enabled.
                        </span>
                        {ocrMeta.detectedAxesMode && ocrMeta.axesMode !== ocrMeta.detectedAxesMode && (
                          <ClayButton
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              const targetAxes = ocrMeta.detectedAxesMode!
                              setOcrConfirmed(false)
                              setOcrMeta((prev) => (prev ? { ...prev, axesMode: targetAxes } : prev))
                              setOcrCells((prev) =>
                                revalidateOcrRows(prev, ocrMilkCategory, targetAxes, extractBoundsOverride(effectiveOcrMc))
                              )
                            }}
                          >
                            Use Detected Axes ({ocrMeta.detectedAxesMode})
                          </ClayButton>
                        )}
                      </div>
                    }
                  />
                )}

                {!ocrAxesCompat.isCompatible && (
                  <ClayAlert
                    type="danger"
                    title="Draft Axes Incompatible with Capture Configuration"
                    message={ocrAxesCompat.reason || 'Enable the required measurement field in Dairy Measurement Configuration before publishing this chart.'}
                  />
                )}

                {liveCompleteness.expectedCellCount > 0 && !liveCompleteness.isComplete && (
                  <ClayAlert
                    type="warning"
                    title="Incomplete or Duplicate Matrix Grid"
                    message={`Extracted ${liveCompleteness.actualCellCount} unique cell(s) out of ${liveCompleteness.expectedCellCount} expected (${liveCompleteness.missingCount} missing, ${liveCompleteness.duplicateCount} duplicate). Review carefully before confirming.`}
                  />
                )}

                {hasHighCowFat && (
                  <ClayAlert
                    type="info"
                    title="High Fat % Detected for Cow Category"
                    message={
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span>Some extracted rows exceed 8.5% Fat. If this rate card is for Buffalo milk, switch Milk Category before saving Draft.</span>
                        <ClayButton
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setOcrMilkCategory('BUFFALO')
                            setOcrCells((prev) =>
                              revalidateOcrRows(prev, 'BUFFALO', ocrMeta.axesMode, extractBoundsOverride(effectiveOcrMc))
                            )
                          }}
                        >
                          Switch to Buffalo
                        </ClayButton>
                      </div>
                    }
                  />
                )}

                {ocrMeta.warnings.length > 0 && (
                  <ClayAlert
                    type="warning"
                    title="Manual Review Required Before Saving Draft"
                    message={
                      <ul className="list-disc pl-4 text-xs">
                        {ocrMeta.warnings.map((w, idx) => (
                          <li key={idx}>{w}</li>
                        ))}
                      </ul>
                    }
                  />
                )}

                <div className="overflow-x-auto border border-[#F1E7E0] rounded-2xl max-h-96">
                  <table className="w-full text-xs border-collapse">
                    <thead className="bg-[#FFF5EE] text-[#817A75] font-bold sticky top-0">
                      <tr>
                        <th className="p-2 border border-[#F1E7E0]">#</th>
                        <th className="p-2 border border-[#F1E7E0]">Status</th>
                        <th className="p-2 border border-[#F1E7E0]">Fat %</th>
                        {ocrMeta.axesMode !== 'FAT_ONLY' && <th className="p-2 border border-[#F1E7E0]">SNF %</th>}
                        {ocrMeta.axesMode === 'FAT_SNF_DEGREE' && <th className="p-2 border border-[#F1E7E0]">Degree (CLR)</th>}
                        <th className="p-2 border border-[#F1E7E0]">Rate ₹/L</th>
                        <th className="p-2 border border-[#F1E7E0]">Notes / Issues</th>
                        <th className="p-2 border border-[#F1E7E0]">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ocrCells.map((cell, idx) => {
                        const highlight =
                          cell.status === 'VALID'
                            ? ''
                            : cell.status === 'UNCERTAIN'
                              ? 'bg-amber-50'
                              : 'bg-red-50'
                        return (
                          <tr key={cell.id} className={highlight}>
                            <td className="p-1.5 border border-[#F1E7E0] text-center">{idx + 1}</td>
                            <td className="p-1.5 border border-[#F1E7E0] text-center">
                              <ClayBadge variant={cell.status === 'VALID' ? 'approved' : cell.status === 'UNCERTAIN' ? 'warning' : 'rejected'}>
                                {cell.status}
                              </ClayBadge>
                            </td>
                            <td className="p-1.5 border border-[#F1E7E0]">
                              <input
                                type="number"
                                step="0.1"
                                value={cell.fatPercentage}
                                onChange={(e) =>
                                  setOcrCells((prev) =>
                                    revalidateOcrRows(
                                      prev.map((row, i) => (i === idx ? { ...row, fatPercentage: e.target.value } : row)),
                                      ocrMilkCategory,
                                      ocrMeta.axesMode,
                                      extractBoundsOverride(effectiveOcrMc)
                                    )
                                  )
                                }
                                className="w-20 px-1.5 py-1 border rounded font-mono text-xs bg-white"
                              />
                            </td>
                            {ocrMeta.axesMode !== 'FAT_ONLY' && (
                              <td className="p-1.5 border border-[#F1E7E0]">
                                <input
                                  type="number"
                                  step="0.1"
                                  value={cell.snfPercentage}
                                  onChange={(e) =>
                                    setOcrCells((prev) =>
                                      revalidateOcrRows(
                                        prev.map((row, i) => (i === idx ? { ...row, snfPercentage: e.target.value } : row)),
                                        ocrMilkCategory,
                                        ocrMeta.axesMode,
                                        extractBoundsOverride(effectiveOcrMc)
                                      )
                                    )
                                  }
                                  className="w-20 px-1.5 py-1 border rounded font-mono text-xs bg-white"
                                />
                              </td>
                            )}
                            {ocrMeta.axesMode === 'FAT_SNF_DEGREE' && (
                              <td className="p-1.5 border border-[#F1E7E0]">
                                <input
                                  type="number"
                                  step="0.5"
                                  value={cell.degreePercentage}
                                  onChange={(e) =>
                                    setOcrCells((prev) =>
                                      revalidateOcrRows(
                                        prev.map((row, i) => (i === idx ? { ...row, degreePercentage: e.target.value } : row)),
                                        ocrMilkCategory,
                                        ocrMeta.axesMode,
                                        extractBoundsOverride(effectiveOcrMc)
                                      )
                                    )
                                  }
                                  className="w-20 px-1.5 py-1 border rounded font-mono text-xs bg-white"
                                />
                              </td>
                            )}
                            <td className="p-1.5 border border-[#F1E7E0]">
                              <input
                                type="number"
                                step="0.01"
                                value={cell.ratePerUnit}
                                onChange={(e) =>
                                  setOcrCells((prev) =>
                                    revalidateOcrRows(
                                      prev.map((row, i) => (i === idx ? { ...row, ratePerUnit: e.target.value } : row)),
                                      ocrMilkCategory,
                                      ocrMeta.axesMode,
                                      extractBoundsOverride(effectiveOcrMc)
                                    )
                                  )
                                }
                                className="w-24 px-1.5 py-1 border rounded font-mono text-xs bg-white font-bold"
                              />
                            </td>
                            <td className="p-1.5 border border-[#F1E7E0] text-[11px] text-[#817A75]">
                              {cell.reasons.length > 0 ? (
                                <span className="flex items-center gap-1 text-amber-800">
                                  <AlertTriangle size={12} /> {cell.reasons.join('; ')}
                                </span>
                              ) : (
                                <span>Verified</span>
                              )}
                            </td>
                            <td className="p-1.5 border border-[#F1E7E0] text-center">
                              <button
                                type="button"
                                onClick={() =>
                                  setOcrCells((prev) =>
                                    revalidateOcrRows(
                                      prev.filter((_, i) => i !== idx),
                                      ocrMilkCategory,
                                      ocrMeta.axesMode,
                                      extractBoundsOverride(effectiveOcrMc)
                                    )
                                  )
                                }
                                className="text-[11px] font-bold text-rose-600 hover:text-rose-800 px-2 py-0.5 rounded hover:bg-rose-50"
                                title="Remove row"
                              >
                                Remove
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                <label className="flex items-start gap-2 p-3 rounded-xl bg-[#FCF8F5] border border-[#E6DDD6] text-xs text-[#211B18] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ocrConfirmed}
                    onChange={(e) => setOcrConfirmed(e.target.checked)}
                    className="mt-0.5 rounded accent-[#FF6A00]"
                  />
                  <span>
                    I have visually verified the milk category (<strong>{ocrMilkCategory}</strong>), pricing axes (<strong>{ocrMeta.axesMode}</strong>), effective date (<strong>{ocrEffectiveDate}</strong>), and extracted rate cells against the source chart. Save as <strong>DRAFT</strong> only (never auto-published).
                  </span>
                </label>

                <div className="flex justify-end gap-2 pt-2">
                  <ClayButton variant="ghost" onClick={() => setMode('EXISTING')}>
                    Cancel
                  </ClayButton>
                  <ClayButton
                    variant="primary"
                    isLoading={saveOcrDraftMutation.isPending}
                    disabled={
                      !ocrConfirmed ||
                      ocrCells.length === 0 ||
                      saveOcrDraftMutation.isPending ||
                      Boolean(
                        ocrDraftSavedKey &&
                        ocrDraftSavedKey === (lastOcrPayload?.idempotencyKey || `${ocrFileName}-${ocrCells.length}`)
                      )
                    }
                    onClick={() => saveOcrDraftMutation.mutate()}
                    leftIcon={<CheckCircle2 size={15} />}
                  >
                    Confirm &amp; Save as Draft (Requires Approval)
                  </ClayButton>
                </div>
              </div>
              )
            })()}
          </div>
        </ClayCard>
      )}

      {/* MODE D: Automatic Rate Chart Builder */}
      {mode === 'AUTO_BUILDER' && (
        <ClayCard className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-extrabold text-[#211B18] flex items-center gap-2">
                <Sparkles size={18} className="text-[#FF6A00]" />
                D. Automatic Rate Chart Builder
              </h2>
              <p className="text-xs text-[#817A75]">
                Enter Base Rate, Fat/SNF/Degree increments, and axis ranges to automatically generate the full rate chart with exact ROUND_HALF_UP paise precision.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <ClayButton
                size="sm"
                variant={autoMilkCategory === 'COW' ? 'primary' : 'secondary'}
                onClick={() => applyAutoPreset('COW')}
              >
                Load Cow Preset
              </ClayButton>
              <ClayButton
                size="sm"
                variant={autoMilkCategory === 'BUFFALO' ? 'primary' : 'secondary'}
                onClick={() => applyAutoPreset('BUFFALO')}
              >
                Load Buffalo Preset
              </ClayButton>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <ClayInput
              label="Chart Title"
              value={autoTitle}
              onChange={(e) => setAutoTitle(e.target.value)}
              placeholder={`e.g. ${autoMilkCategory === 'COW' ? 'Cow' : 'Buffalo'} Automatic Rate Chart`}
            />
            <ClaySelect
              label="Milk Category"
              value={autoMilkCategory}
              onChange={(e) => applyAutoPreset(e.target.value as 'COW' | 'BUFFALO')}
              options={[
                { value: 'COW', label: 'Cow Milk' },
                { value: 'BUFFALO', label: 'Buffalo Milk' },
              ]}
            />
            <ClaySelect
              label="Rate Axes Mode"
              value={autoAxesMode}
              onChange={(e) => {
                const nextMode = e.target.value as RateAxesMode
                setAutoAxesMode(nextMode)
                if (nextMode === 'FAT_SNF_DEGREE') {
                  setAutoOutputType('FORMULA')
                }
              }}
              options={[
                { value: 'FAT_ONLY', label: 'Fat Only (1-Axis)' },
                { value: 'FAT_SNF', label: 'Fat + SNF (2-Axis)' },
                { value: 'FAT_SNF_DEGREE', label: 'Fat + SNF + Degree CLR (3-Axis)' },
              ]}
            />
            <ClaySelect
              label="Scope"
              value={autoTargetCenterId}
              onChange={(e) => setAutoTargetCenterId(e.target.value)}
              options={[
                { value: '', label: 'Entire Dairy (Default)' },
                ...centers.map((c) => ({ value: c.id, label: `Center: ${c.name}` })),
              ]}
            />
          </div>

          {effectiveAutoMc && !validateChartAxesAgainstMeasurementConfig(autoAxesMode, effectiveAutoMc).isCompatible && (
            <ClayAlert
              type="warning"
              title="Axes Mode Incompatible with Capture Config"
              message={
                validateChartAxesAgainstMeasurementConfig(autoAxesMode, effectiveAutoMc).reason ||
                `Selected axes mode '${autoAxesMode}' requires measurements disabled in '${effectiveAutoAxesMode}' config.`
              }
              action={
                <ClayButton variant="secondary" size="sm" onClick={() => setAutoAxesMode(effectiveAutoAxesMode)}>
                  Use {effectiveAutoAxesMode}
                </ClayButton>
              }
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-[#FFF8F2] rounded-2xl border border-[#FFE9DC]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-[#211B18]">Save Output As:</span>
              <ClayButton
                size="sm"
                variant={autoOutputType === 'GRID' ? 'primary' : 'ghost'}
                onClick={() => setAutoOutputType('GRID')}
              >
                Auto-Generated Matrix (GRID)
              </ClayButton>
              <ClayButton
                size="sm"
                variant={autoOutputType === 'FORMULA' ? 'primary' : 'ghost'}
                onClick={() => setAutoOutputType('FORMULA')}
              >
                Formula + Auto Matrix
              </ClayButton>
            </div>
            <div>
              <ClayInput label="Effective Date" type="date" value={autoEffectiveDate} onChange={(e) => setAutoEffectiveDate(e.target.value)} />
            </div>
          </div>

          {autoOutputType === 'GRID' &&
            (Number(autoFatStep) > 0.1 ||
              (autoAxesMode !== 'FAT_ONLY' && Number(autoSnfStep) > 0.1) ||
              (autoAxesMode === 'FAT_SNF_DEGREE' && Number(autoDegreeStep) > 0.5)) && (
              <ClayAlert
                type="warning"
                title="Exact-Cell Matching Only in GRID Mode"
                message={`GRID mode matches only exact step coordinates (for example SNF step ${autoSnfStep} skips intermediate values like 7.9%). Switch to "Formula + Auto Matrix" so every 0.1% Fat / SNF and CLR reading calculates seamlessly.`}
                action={
                  <ClayButton variant="secondary" size="sm" onClick={() => setAutoOutputType('FORMULA')}>
                    Use Formula + Auto Matrix
                  </ClayButton>
                }
              />
            )}

          {/* Anchor Base Rate & Factors */}
          <div className="p-4 bg-[#FCF8F5] rounded-2xl border border-[#F1E7E0] space-y-3">
            <p className="text-xs font-extrabold uppercase tracking-wider text-[#817A75]">
              1. Base Rate &amp; Automatic Step Increments
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
              <ClayInput label="Base Rate (₹/L)" type="number" step="0.01" value={autoBaseRate} onChange={(e) => setAutoBaseRate(e.target.value)} />
              <ClayInput label="Base Fat %" type="number" step="0.1" value={autoBaseFat} onChange={(e) => setAutoBaseFat(e.target.value)} />
              {autoAxesMode !== 'FAT_ONLY' && (
                <ClayInput label="Base SNF %" type="number" step="0.1" value={autoBaseSnf} onChange={(e) => setAutoBaseSnf(e.target.value)} />
              )}
              {autoAxesMode === 'FAT_SNF_DEGREE' && (
                <ClayInput label="Base CLR" type="number" step="0.5" value={autoBaseDegree} onChange={(e) => setAutoBaseDegree(e.target.value)} />
              )}
              <ClayInput label="Fat Factor (₹/+1%)" type="number" step="0.1" value={autoFatFactor} onChange={(e) => setAutoFatFactor(e.target.value)} />
              {autoAxesMode !== 'FAT_ONLY' && (
                <ClayInput label="SNF Factor (₹/+1%)" type="number" step="0.1" value={autoSnfFactor} onChange={(e) => setAutoSnfFactor(e.target.value)} />
              )}
              {autoAxesMode === 'FAT_SNF_DEGREE' && (
                <ClayInput label="CLR Factor (₹/+1)" type="number" step="0.1" value={autoDegreeFactor} onChange={(e) => setAutoDegreeFactor(e.target.value)} />
              )}
              <ClayInput label="Min Floor (₹/L)" type="number" step="0.5" value={autoMinFloorRate} onChange={(e) => setAutoMinFloorRate(e.target.value)} />
            </div>
          </div>

          {/* Axis Ranges & Steps */}
          <div className="p-4 bg-[#FCF8F5] rounded-2xl border border-[#F1E7E0] space-y-3">
            <p className="text-xs font-extrabold uppercase tracking-wider text-[#817A75]">
              2. Axis Ranges &amp; Grid Resolution
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <ClayInput label="Min Fat %" type="number" step="0.1" value={autoMinFat} onChange={(e) => setAutoMinFat(e.target.value)} />
              <ClayInput label="Max Fat %" type="number" step="0.1" value={autoMaxFat} onChange={(e) => setAutoMaxFat(e.target.value)} />
              <ClayInput label="Fat Step" type="number" step="0.05" value={autoFatStep} onChange={(e) => setAutoFatStep(e.target.value)} />
              {autoAxesMode !== 'FAT_ONLY' && (
                <>
                  <ClayInput label="Min SNF %" type="number" step="0.1" value={autoMinSnf} onChange={(e) => setAutoMinSnf(e.target.value)} />
                  <ClayInput label="Max SNF %" type="number" step="0.1" value={autoMaxSnf} onChange={(e) => setAutoMaxSnf(e.target.value)} />
                  <ClayInput label="SNF Step" type="number" step="0.05" value={autoSnfStep} onChange={(e) => setAutoSnfStep(e.target.value)} />
                </>
              )}
            </div>

            {autoAxesMode === 'FAT_SNF_DEGREE' && (
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2">
                <ClayInput label="Min CLR Degree" type="number" step="0.5" value={autoMinDegree} onChange={(e) => setAutoMinDegree(e.target.value)} />
                <ClayInput label="Max CLR Degree" type="number" step="0.5" value={autoMaxDegree} onChange={(e) => setAutoMaxDegree(e.target.value)} />
                <ClayInput label="Degree Step" type="number" step="0.5" value={autoDegreeStep} onChange={(e) => setAutoDegreeStep(e.target.value)} />
                <ClaySelect
                  label="Preview CLR Slice"
                  value={String(autoActiveDegreeSlice)}
                  onChange={(e) => setAutoPreviewDegreeSlice(e.target.value)}
                  options={(autoDegreeSeries.length > 0 ? autoDegreeSeries : [28.0]).map((d) => ({
                    value: String(d),
                    label: `${d.toFixed(1)} CLR`,
                  }))}
                />
              </div>
            )}
          </div>

          {/* Live Auto-Generated Preview */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Calculator size={16} className="text-[#FF6A00]" />
                <span className="text-sm font-extrabold text-[#211B18]">Live Auto-Generated Rate Chart Preview</span>
              </div>
              {autoGeneratedChart.isValid && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <ClayBadge variant="approved">{autoGeneratedChart.cells.length} cells generated</ClayBadge>
                  <ClayBadge variant="neutral">
                    Range: ₹{autoGeneratedChart.minRate.toFixed(2)} – ₹{autoGeneratedChart.maxRate.toFixed(2)}/L
                  </ClayBadge>
                </div>
              )}
            </div>

            {!autoGeneratedChart.isValid ? (
              <ClayAlert
                type="warning"
                title="Adjust Automatic Builder Parameters"
                message={
                  <ul className="list-disc pl-4 text-xs space-y-0.5">
                    {autoGeneratedChart.errors.map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                  </ul>
                }
              />
            ) : (
              <div className="overflow-x-auto border border-[#F1E7E0] rounded-2xl max-h-96">
                {autoAxesMode === 'FAT_ONLY' ? (
                  <table className="w-full text-xs border-collapse text-center">
                    <thead className="bg-[#FFF5EE] text-[#817A75] font-bold sticky top-0">
                      <tr>
                        <th className="p-2 border border-[#F1E7E0]">Fat %</th>
                        <th className="p-2 border border-[#F1E7E0]">Auto-Calculated Rate (₹/L)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {autoFatSeries.map((f) => {
                        const rateVal = autoGeneratedChart.lookup.get(makeCellKey(f, null, null))
                        const isBase = Math.abs(f - Number(autoBaseFat)) < 0.05
                        return (
                          <tr key={f} className={isBase ? 'bg-[#FFF5EE]' : 'hover:bg-[#FFF9F4]'}>
                            <td className="p-2 font-bold bg-[#FCF8F5] border border-[#F1E7E0]">{f.toFixed(1)}%</td>
                            <td className="p-2 font-mono font-bold text-[#FF6A00] border border-[#F1E7E0]">
                              {rateVal !== undefined ? `₹${rateVal.toFixed(2)}` : '—'}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                ) : (
                  <table className="w-full text-xs border-collapse text-center">
                    <thead className="bg-[#FFF5EE] text-[#817A75] font-bold sticky top-0">
                      <tr>
                        <th className="p-2 border border-[#F1E7E0] text-left">
                          {autoAxesMode === 'FAT_SNF_DEGREE' ? `Fat \\ SNF (${autoActiveDegreeSlice.toFixed(1)} CLR)` : 'Fat \\ SNF'}
                        </th>
                        {autoSnfSeries.map((s) => (
                          <th key={s} className="p-2 border border-[#F1E7E0]">
                            {s.toFixed(1)}%
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {autoFatSeries.map((f) => (
                        <tr key={f} className="hover:bg-[#FFF9F4]">
                          <td className="p-2 font-bold bg-[#FCF8F5] border border-[#F1E7E0] whitespace-nowrap text-left">
                            {f.toFixed(1)}% Fat
                          </td>
                          {autoSnfSeries.map((s) => {
                            const deg = autoAxesMode === 'FAT_SNF_DEGREE' ? autoActiveDegreeSlice : null
                            const rateVal = autoGeneratedChart.lookup.get(makeCellKey(f, s, deg))
                            const isBase =
                              Math.abs(f - Number(autoBaseFat)) < 0.05 &&
                              Math.abs(s - Number(autoBaseSnf)) < 0.05
                            return (
                              <td
                                key={s}
                                className={`p-2 font-mono font-bold border border-[#F1E7E0] ${
                                  isBase ? 'bg-[#FFE9DC] text-[#C2410C]' : 'text-[#FF6A00]'
                                }`}
                              >
                                {rateVal !== undefined ? `₹${rateVal.toFixed(2)}` : '—'}
                              </td>
                            )
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>

          <ClayInput
            label="Change Notes / Audit Rationale"
            value={autoChangeNotes}
            onChange={(e) => setAutoChangeNotes(e.target.value)}
            placeholder="e.g. Automatic seasonal rate chart generated from base anchor"
          />

          <div className="flex flex-wrap justify-between items-center gap-2 pt-2">
            <ClayButton
              variant="secondary"
              disabled={!autoGeneratedChart.isValid}
              onClick={transferAutoToManualEditor}
              leftIcon={<Edit3 size={14} />}
            >
              Edit Generated Cells in Manual Editor
            </ClayButton>
            <div className="flex flex-wrap gap-2">
              <ClayButton variant="ghost" onClick={() => setMode('EXISTING')}>
                Cancel
              </ClayButton>
              <ClayButton
                variant={checkerMeta.canSelfApprove && canPublishRate ? 'secondary' : 'primary'}
                isLoading={autoCreateChartMutation.isPending}
                disabled={!autoGeneratedChart.isValid}
                onClick={() => autoCreateChartMutation.mutate(false)}
                leftIcon={<PlusCircle size={15} />}
              >
                Auto-Create Draft
              </ClayButton>
              {checkerMeta.canSelfApprove && canSubmitRate && canApproveRate && canPublishRate && (
                <ClayButton
                  variant="primary"
                  isLoading={autoCreateChartMutation.isPending}
                  disabled={!autoGeneratedChart.isValid}
                  onClick={() => autoCreateChartMutation.mutate(true)}
                  leftIcon={<CheckCircle2 size={15} />}
                >
                  Auto-Create &amp; Publish Live
                </ClayButton>
              )}
            </div>
          </div>
        </ClayCard>
      )}

      {/* Existing Persisted Matrix Preview Modal */}
      {selectedChart && (
        <ClayModal
          isOpen={showMatrixModal}
          onClose={() => setShowMatrixModal(false)}
          title={`Persisted Rate Matrix: ${selectedChart.title} (v${selectedChart.version})`}
          subtitle={`Category: ${selectedChart.milkCategory} • Mode: ${modalGrid.modeVal} • Pricing: ${selectedChart.pricingType || 'GRID'} • Effective: ${selectedChart.effectiveDate}`}
          maxWidth="lg"
        >
          <div className="space-y-4 text-left">
            {loadingModalCells ? (
              <p className="text-sm text-[#817A75]">Loading persisted matrix cells from database...</p>
            ) : modalGrid.rawCells.length > 0 ? (
              <div className="space-y-2">
                {modalGrid.degrees.length > 1 && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-[#817A75]">CLR Degree Slice:</span>
                    <select
                      value={modalDegreeSlice || String(modalGrid.degrees[0])}
                      onChange={(e) => setModalDegreeSlice(e.target.value)}
                      className="px-2.5 py-1 text-xs rounded-lg border border-[#F1E7E0] bg-white font-mono font-semibold"
                    >
                      {modalGrid.degrees.map((d) => (
                        <option key={d} value={String(d)}>
                          {d.toFixed(1)} CLR
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              <div className="overflow-x-auto border border-[#F1E7E0] rounded-xl max-h-80">
                {modalGrid.modeVal === 'FAT_ONLY' ? (
                  <table className="w-full text-xs border-collapse text-center">
                    <thead className="bg-[#FFF5EE] text-[#817A75] font-bold">
                      <tr>
                        <th className="p-2 border border-[#F1E7E0]">Fat %</th>
                        <th className="p-2 border border-[#F1E7E0]">Persisted Rate (₹/L)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {modalGrid.fats.map((f) => {
                        const rVal = modalGrid.lookup.get(makeCellKey(f, null, null))
                        return (
                          <tr key={f}>
                            <td className="p-2 font-bold bg-[#FCF8F5] border border-[#F1E7E0]">{f.toFixed(1)}%</td>
                            <td className="p-2 font-mono font-bold text-[#FF6A00] border border-[#F1E7E0]">
                              {rVal !== undefined ? `₹${rVal.toFixed(2)}` : '—'}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                ) : (
                  <table className="w-full text-xs text-center border-collapse">
                    <thead className="bg-[#FFF5EE] text-[#817A75] font-bold sticky top-0">
                      <tr>
                        <th className="p-2 border border-[#F1E7E0]">Fat \ SNF</th>
                        {modalGrid.snfs.map((snf) => (
                          <th key={snf} className="p-2 border border-[#F1E7E0]">
                            {snf.toFixed(1)}%
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {modalGrid.fats.map((fat) => (
                        <tr key={fat} className="hover:bg-[#FFF5EE]/40">
                          <td className="p-2 font-bold bg-[#FCF8F5] border border-[#F1E7E0]">{fat.toFixed(1)}%</td>
                          {modalGrid.snfs.map((snf) => {
                            const activeDegree =
                              modalGrid.degrees.length > 0
                                ? (Number(modalDegreeSlice) && modalGrid.degrees.includes(Number(modalDegreeSlice))
                                    ? Number(modalDegreeSlice)
                                    : modalGrid.degrees[0])
                                : null
                            const cellRate = modalGrid.lookup.get(makeCellKey(fat, snf, activeDegree))
                            return (
                              <td key={snf} className="p-2 font-mono font-bold text-[#FF6A00] border border-[#F1E7E0]">
                                {cellRate !== undefined ? `₹${cellRate.toFixed(2)}` : '—'}
                              </td>
                            )
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
              </div>
            ) : (
              <div className="p-3 bg-[#FFF5EE] rounded-xl border border-[#FFE9DC] text-xs">
                <strong>Formula Configuration:</strong> Base Rate ₹{selectedChart.baseRatePerLiter}/L at Fat {selectedChart.baseFat}%, SNF{' '}
                {selectedChart.baseSnf ?? 'N/A'}% (FatFactor: {selectedChart.fatFactor ?? '—'}, SNFFactor: {selectedChart.snfFactor ?? '—'}).
              </div>
            )}

            {/* Live Authoritative Calculator Test */}
            <div className="p-3 bg-[#FCF8F5] rounded-xl border border-[#F1E7E0] space-y-2">
              <p className="text-xs font-bold text-[#211B18]">
                Test Rate Calculation (Selected Chart v{selectedChart.version} + Global Policies)
              </p>
              {(() => {
                const cfgForChart = resolveConfigForScope(selectedChart.centerId)
                const chartMode = (modalGrid.modeVal || selectedChart.axesMode || 'FAT_SNF') as RateAxesMode
                const compat = cfgForChart ? validateChartAxesAgainstMeasurementConfig(chartMode, cfgForChart) : { isCompatible: true }
                if (!compat.isCompatible) {
                  return (
                    <p className="text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                      Note: This chart uses '{chartMode}' axes, which is incompatible with the active dairy/center measurement config: {compat.reason}
                    </p>
                  )
                }
                return null
              })()}
              <div className="flex flex-wrap items-end gap-2">
                <ClayInput label="Fat %" type="number" step="0.1" value={previewFat} onChange={(e) => setPreviewFat(e.target.value)} />
                {modalGrid.modeVal !== 'FAT_ONLY' && (
                  <ClayInput label="SNF %" type="number" step="0.1" value={previewSnf} onChange={(e) => setPreviewSnf(e.target.value)} />
                )}
                {modalGrid.modeVal === 'FAT_SNF_DEGREE' && (
                  <ClayInput label="Degree (CLR)" type="number" step="0.5" value={previewDegree} onChange={(e) => setPreviewDegree(e.target.value)} />
                )}
                <ClayInput label="Weight (L)" type="number" step="0.5" value={previewWeight} onChange={(e) => setPreviewWeight(e.target.value)} />
                <ClayButton variant="secondary" size="sm" onClick={handleLivePreviewCalc} leftIcon={<Calculator size={13} />}>
                  Calculate
                </ClayButton>
              </div>
              {previewCalcResult && (
                <p className="text-xs font-bold text-emerald-700">
                  Rate: ₹{previewCalcResult.ratePerLiter.toFixed(2)}/L • Total: ₹{previewCalcResult.totalPayable.toFixed(2)} ({previewCalcResult.rule})
                </p>
              )}
              {previewCalcError && <p className="text-xs font-semibold text-red-600">{previewCalcError}</p>}
            </div>

            <div className="flex justify-end pt-2 border-t border-[#F1E7E0]">
              <ClayButton variant="ghost" size="md" onClick={() => setShowMatrixModal(false)}>
                Close
              </ClayButton>
            </div>
          </div>
        </ClayModal>
      )}

      {/* Governance Publish Confirmation */}
      {selectedChart && (
        <ConfirmationModal
          isOpen={showActivateModal}
          onClose={() => setShowActivateModal(false)}
          onConfirm={() => activateMutation.mutate(selectedChart.versionId || selectedChart.id)}
          title="Publish Approved Rate Chart?"
          message={`Publishing "${selectedChart.title}" (v${selectedChart.version}, ${selectedChart.milkCategory}, ${selectedChart.axesMode || 'FAT_SNF'}) activates it for collection terminals and ledger pricing starting ${selectedChart.effectiveDate}.`}
          confirmText="Publish Live"
          variant="primary"
          isLoading={activateMutation.isPending}
        />
      )}

      <ClayAlert
        type="info"
        title="Immutable Pricing Audit Trail"
        message={
          <div className="flex items-center gap-2 text-xs">
            <Shield size={14} className="text-blue-600 shrink-0" />
            Every Manual Matrix, Formula, and Vision OCR draft follows Draft → Submit → Checker Approve → Publish governance and calculates with exact ROUND_HALF_UP paise precision.
          </div>
        }
      />
    </div>
  )
}
