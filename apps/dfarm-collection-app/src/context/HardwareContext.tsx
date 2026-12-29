import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react'
import type {
  HardwareDevice,
  ActiveCollectionSession,
  FaceRecognitionState,
  RfidScanState,
  MilkMeasurements,
  CustomerIdentity,
  DairyDebitCardSession,
  DairyEntitlementStatusDTO,
  DairySalesRateConfigDTO,
  DirectorySyncMetadata,
  MeasurementProvenanceDTO,
  ProvisionalCustomerLocalRecord,
  ShiftType,
  SnfFormulaConfigDTO,
  CollectionWorkflowState,
  CollectionAttemptSession,
  MilkCategory,
  RateChartCacheItem,
  ServerTimeContext,
  StorageQuotaStatus,
  SyncEngineStatus,
  NetworkStatus,
  CollectionTransaction,
} from '@/types'
import {
  DEFAULT_DAIRY_TIMEZONE,
  DEFAULT_SNF_FORMULA_CONFIG,
  getShiftScheduleContext,
  normalizeRfidUid,
  resolveCategoryMeasurementRequirements,
  validateScaleUnitCompatibility,
  type AnalyzerModelTarget,
  type EkomilkKeypadCommandResult,
  type EkomilkKeypadKey,
  type RfidLookupReason,
  type RfidScanLookupOutcome,
} from '@dfarm/shared-types'
import { syncEngine } from '@/services/sync-engine'
import { networkManager } from '@/services/network-manager'
import { stationCredentialStore } from '@/services/device-crypto'
import {
  sessionsApi,
  customersApi,
  devicesApi,
  identityApi,
  ratesApi,
  rfidApi,
  salesApi,
  snfFormulaApi,
  measurementConfigApi,
  amcApi,
  timeApi,
  getStoredOperatorAuth,
  SYNTHETIC_FALLBACK_CENTER_ID,
} from '@/api/client'
import { localDB } from '@/services/local-storage'
import { biometricKeystore, type EncryptedEmbeddingRecord } from '@/services/biometric-keystore'
import { storagePersistence } from '@/services/storage-persistence'
import { pwaService } from '@/services/pwa-service'
import {
  voiceAnnouncer,
  buzzerDriver,
  rfidReaderDriver,
  scaleDriver,
  milkAnalyzerDriver,
  esp32BleGatewayDriver,
  thermalPrinterDriver,
} from '@/drivers'
import type { Esp32GatewaySnapshot } from '@/drivers/Esp32BleGatewayDriver'
import { evaluateEkomilkMilkCollectionSuitability } from '@dfarm/shared-types'
import { type EnrolledFaceTemplate } from '@/face-ai'
import { collectionStateMachine } from '@/services/CollectionStateMachine'
import { useOptionalAuth } from '@/context/AuthContext'

interface StaleOpenSessionInfo {
  staleSessionId?: string
  staleSessionCode: string
  staleBusinessDate?: string
  staleShift?: ShiftType | null
  serverBusinessDate?: string
  serverShift?: ShiftType | null
}

interface HardwareContextType {
  devices: HardwareDevice[]
  activeSession: ActiveCollectionSession | null
  staleOpenSession: StaleOpenSessionInfo | null
  sessionError: string | null
  faceState: FaceRecognitionState
  rfidState: RfidScanState
  rfidErrorReason: string | null
  rfidErrorMessage: string | null
  activeDairyDebitCard: DairyDebitCardSession | null
  clearDairyDebitMode: () => void
  measurements: MilkMeasurements
  measurementProvenance: MeasurementProvenanceDTO
  setMeasurementProvenance: React.Dispatch<React.SetStateAction<MeasurementProvenanceDTO>>
  offlineQueueCount: number
  isNetworkOnline: boolean
  hasIdentityConflict: boolean
  manualCustomer: CustomerIdentity | null
  setManualCustomer: (customer: CustomerIdentity | null) => void
  customersList: CustomerIdentity[]
  customersMap: Map<string, CustomerIdentity>
  enrolledTemplates: EnrolledFaceTemplate[]
  collectionWorkflowState: CollectionWorkflowState
  activeAttempt: CollectionAttemptSession | null
  isRecognitionLocked: boolean
  isWaitingForFaceClear: boolean
  handleFacePresence: (facesCount: number) => boolean
  startCollectionAttempt: (
    customer: CustomerIdentity,
    method?: 'FACE_YUNET_SFACE' | 'RFID_TAG' | 'MANUAL_SEARCH'
  ) => { success: boolean; attempt?: CollectionAttemptSession; error?: string }
  commitCollectionAttempt: (txn: CollectionTransaction) => boolean
  cancelCollectionAttempt: (reason?: string) => void
  setNetworkOnline: (online: boolean) => void
  refreshDevices: () => Promise<void>
  refreshSession: () => Promise<void>
  openSession: (params?: { shift?: ShiftType; businessDate?: string }) => Promise<ActiveCollectionSession>
  closeSession: (sessionCode: string) => Promise<ActiveCollectionSession>
  reopenSession: (sessionCode: string) => Promise<ActiveCollectionSession>
  refreshOfflineCount: () => Promise<void>
  refreshCustomersAndTemplates: (dairyIdOverride?: string, centerIdOverride?: string) => Promise<void>
  updateFaceState: (updates: Partial<FaceRecognitionState>) => void
  selectManualCustomer: (customer: CustomerIdentity) => void
  resetFaceState: () => void
  scanRfidDetailed: (cardUid: string) => Promise<RfidScanLookupOutcome & { customer?: CustomerIdentity | null; card?: DairyDebitCardSession | null }>
  simulateRfidScan: (cardUid: string) => Promise<CustomerIdentity | null>
  resetRfidState: () => void
  updateMeasurements: (
    updates: Partial<MilkMeasurements>,
    provenanceUpdates?: Partial<MeasurementProvenanceDTO>
  ) => void
  tareScale: () => void
  resetIntakeCycle: () => void
  connectScale: (baudRate?: number) => Promise<boolean>
  disconnectScale: () => Promise<void>
  connectAnalyzer: (baudRate?: number | null, modelTarget?: AnalyzerModelTarget) => Promise<boolean>
  disconnectAnalyzer: () => Promise<void>
  esp32GatewayState: Esp32GatewaySnapshot
  connectEsp32Analyzer: () => Promise<boolean>
  disconnectEsp32Analyzer: () => Promise<void>
  refreshEsp32TrustRegistry: () => Promise<void>
  applyEsp32AnalyzerReading: () => { applied: boolean; reason?: string }
  sendEsp32KeypadCommand: (key: EkomilkKeypadKey) => Promise<EkomilkKeypadCommandResult>
  connectRfidSerial: (baudRate?: number) => Promise<boolean>
  disconnectRfidSerial: () => Promise<void>
  rateCharts: Record<MilkCategory, RateChartCacheItem | null>
  measurementConfig: import('@dfarm/shared-types').DairyMeasurementConfigDTO
  dairySalesRates: Record<MilkCategory, DairySalesRateConfigDTO | null>
  snfFormula: SnfFormulaConfigDTO
  amcEntitlement: DairyEntitlementStatusDTO | null
  directorySyncMeta: DirectorySyncMetadata | null
  rateSyncStatus: { synced: boolean; lastSyncedAt: string | null; lastError: string | null }
  dairyRateChartsStatus: any[]
  rateGovernanceMeta: { canSelfApprove: boolean; otherCheckersCount: number } | null
  serverTimeContext: ServerTimeContext
  storageQuota: StorageQuotaStatus | null
  refreshRateCharts: (dairyIdOverride?: string, centerIdOverride?: string) => Promise<void>
  syncCustomerBalanceLocal: (customerId: string, newBalance: number) => void
  checkStorageQuota: () => Promise<StorageQuotaStatus>
  printReceipt: (txn: CollectionTransaction, options?: any) => Promise<boolean>
  registerProvisionalCustomerOffline: (input: {
    fullName: string
    mobileNumber: string
    village: string
    permittedCategories: MilkCategory[]
    rfidCardUid?: string
    faceEmbedding?: number[] | null
    faceQualityScore?: number | null
    faceConsentAccepted: boolean
    faceModelVersion?: string | null
    bankAccountHolderName?: string | null
    bankName?: string | null
    bankIfscCode?: string | null
    bankAccountNumber?: string | null
    bankConsentAccepted?: boolean
    startCollectionImmediately?: boolean
  }) => Promise<CustomerIdentity>
  syncStatus: SyncEngineStatus
  networkStatus: NetworkStatus
  triggerSync: () => Promise<void>
}

const defaultMeasurements: MilkMeasurements = {
  milkCategory: 'COW',
  fat: 0,
  snf: 0,
  clrDensity: null,
  temperatureCelsius: null,
  weightLiters: 0,
  measurementUnit: null,
  expectedUnit: null,
  analyzerConnected: false,
  scaleConnected: false,
  scaleStable: false,
  opticalLactometerOk: false,
  readingsValid: false,
  validationErrors: [],
}

const defaultProvenance: MeasurementProvenanceDTO = {
  weightSource: 'MANUAL',
  fatSource: 'MANUAL',
  snfSource: 'MANUAL',
  clrSource: 'MANUAL',
  manualOverride: false,
  overrideReason: null,
  rawScaleFrame: null,
  rawAnalyzerFrame: null,
  scaleDeviceId: null,
  analyzerDeviceId: null,
  snfFormulaVersion: null,
  snfFormulaExpression: null,
}

const defaultFaceState: FaceRecognitionState = {
  status: 'WAITING_FOR_FACE',
  boundingBox: null,
  confidenceScore: 0,
  matchedCustomer: null,
  unknownPersonAlert: false,
  modelLoaded: false,
  latencyMs: 0,
}

const defaultRfidState: RfidScanState = {
  status: 'IDLE',
  cardUid: null,
  matchedCustomer: null,
}

const HardwareContext = createContext<HardwareContextType | undefined>(undefined)

function validateMeasurementFields(
  merged: MilkMeasurements,
  mc?: import('@dfarm/shared-types').DairyMeasurementConfigDTO | null,
  activeChart?: RateChartCacheItem | null
): { valid: boolean; errors: string[] } {
  const errors: string[] = []
  const milkCat = (merged.milkCategory || 'COW') as MilkCategory
  const fatEnabled = mc ? mc.fatEnabled !== false : true
  const snfEnabled = mc ? Boolean(mc.snfEnabled) : true
  const degreeEnabled = mc ? Boolean(mc.degreeEnabled) : false

  let fatReq = true
  let snfReq = Boolean(mc?.snfEnabled && mc?.snfRequired)
  let degreeReq = Boolean(mc?.degreeEnabled && mc?.degreeRequired)

  if (mc && activeChart) {
    const reqs = resolveCategoryMeasurementRequirements({
      config: mc,
      chart: activeChart,
      milkCategory: milkCat,
    })
    if (reqs.blockReason) {
      errors.push(reqs.blockReason)
    }
    fatReq = reqs.fatRequired
    snfReq = reqs.snfRequired
    degreeReq = reqs.degreeRequired
  } else if (activeChart?.axesMode) {
    snfReq = Boolean((mc?.snfEnabled && mc?.snfRequired) || activeChart.axesMode === 'FAT_SNF' || activeChart.axesMode === 'FAT_SNF_DEGREE')
    degreeReq = Boolean((mc?.degreeEnabled && mc?.degreeRequired) || activeChart.axesMode === 'FAT_SNF_DEGREE')
  }

  if (fatEnabled && (fatReq || merged.fat > 0)) {
    const fMin = mc?.fatMin ?? 0.1
    const fMax = mc?.fatMax ?? (milkCat === 'BUFFALO' ? 15.0 : 8.0)
    if (merged.fat < fMin || merged.fat > fMax) errors.push(`Fat out of bounds (${fMin}% - ${fMax}%)`)
  }
  if (snfEnabled && (snfReq || merged.snf > 0)) {
    const sMin = mc?.snfMin ?? (milkCat === 'BUFFALO' ? 7.5 : 7.0)
    const sMax = mc?.snfMax ?? (milkCat === 'BUFFALO' ? 12.5 : 11.0)
    if (merged.snf < sMin || merged.snf > sMax) errors.push(`SNF out of bounds (${sMin}% - ${sMax}%)`)
  }
  if (degreeEnabled) {
    const dMin = mc?.degreeMin ?? 15.0
    const dMax = mc?.degreeMax ?? 45.0
    if (degreeReq && (merged.clrDensity === null || merged.clrDensity === undefined || merged.clrDensity <= 0)) {
      errors.push(`Degree (CLR) reading is required for ${milkCat} rate chart`)
    } else if (merged.clrDensity !== null && (merged.clrDensity < dMin || merged.clrDensity > dMax)) {
      errors.push(`Degree CLR out of bounds (${dMin} - ${dMax})`)
    }
  }
  if (merged.weightLiters <= 0) errors.push('Milk volume must be greater than 0 L')
  return { valid: errors.length === 0, errors }
}

/**
 * Fetches the active shift collection session only when valid operator auth credentials exist.
 * Prevents unauthenticated 401 calls when HardwareProvider mounts on public routes such as /login.
 */
export async function fetchAuthorizedActiveSession(
  deviceId?: string,
  centerIdOverride?: string
): Promise<ActiveCollectionSession | null> {
  const { token, dairyId, centerId, deviceId: authDeviceId } = getStoredOperatorAuth()
  if (!token || !dairyId) {
    return null
  }
  const resolvedDeviceId = deviceId || authDeviceId || stationCredentialStore.getCredentials().stationId || 'KIOSK_MAIN'
  return sessionsApi.getActiveSession(resolvedDeviceId, centerIdOverride || centerId || undefined)
}

export const HardwareProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [devices, setDevices] = useState<HardwareDevice[]>([])
  const [activeSession, setActiveSession] = useState<ActiveCollectionSession | null>(null)
  const [staleOpenSession, setStaleOpenSession] = useState<StaleOpenSessionInfo | null>(null)
  const [sessionError, setSessionError] = useState<string | null>(null)
  const [manualCustomer, setManualCustomer] = useState<CustomerIdentity | null>(null)
  const [faceState, setFaceState] = useState<FaceRecognitionState>(defaultFaceState)
  const [rfidState, setRfidState] = useState<RfidScanState>(defaultRfidState)
  const [rfidErrorReason, setRfidErrorReason] = useState<string | null>(null)
  const [rfidErrorMessage, setRfidErrorMessage] = useState<string | null>(null)
  const [activeDairyDebitCard, setActiveDairyDebitCard] = useState<DairyDebitCardSession | null>(null)
  const [measurements, setMeasurements] = useState<MilkMeasurements>(defaultMeasurements)
  const [measurementProvenance, setMeasurementProvenance] = useState<MeasurementProvenanceDTO>(defaultProvenance)
  const [esp32GatewayState, setEsp32GatewayState] = useState<Esp32GatewaySnapshot>(() =>
    esp32BleGatewayDriver.getSnapshot()
  )
  const [offlineQueueCount, setOfflineQueueCount] = useState<number>(0)
  const [isNetworkOnline, setIsNetworkOnline] = useState<boolean>(navigator.onLine)
  const [syncStatus, setSyncStatus] = useState<SyncEngineStatus>(syncEngine.getStatus())
  const [networkStatus, setNetworkStatus] = useState<NetworkStatus>(networkManager.getStatus())
  const [customersList, setCustomersList] = useState<CustomerIdentity[]>([])
  const [enrolledTemplates, setEnrolledTemplates] = useState<EnrolledFaceTemplate[]>([])
  const [rateCharts, setRateCharts] = useState<Record<MilkCategory, RateChartCacheItem | null>>({
    COW: null,
    BUFFALO: null,
  })
  const [measurementConfig, setMeasurementConfig] = useState<import('@dfarm/shared-types').DairyMeasurementConfigDTO>({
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
    degreeFieldMeaning: 'CLR_LACTOMETER_DEGREE',
    degreeUnit: 'CLR',
    degreeMin: 15,
    degreeMax: 45,
    pricingAxesMode: 'FAT_SNF',
    versionNumber: 1,
    isActive: true,
    organizationId: getStoredOperatorAuth().dairyId || '',
    centerId: getStoredOperatorAuth().centerId || null,
  })
  const measurementConfigRef = useRef(measurementConfig)
  const measurementProvenanceRef = useRef(measurementProvenance)
  const lastAutoAppliedEsp32FlagsRef = useRef<{
    frameKey: string
    snfEnabled: boolean
    degreeEnabled: boolean
  } | null>(null)
  const rateChartsRef = useRef(rateCharts)
  useEffect(() => {
    measurementProvenanceRef.current = measurementProvenance
  }, [measurementProvenance])
  useEffect(() => {
    rateChartsRef.current = rateCharts
    measurementConfigRef.current = measurementConfig

    // Backfill newly enabled SNF/CLR channels if a fresh verified BLE frame arrived
    // before backend measurementConfig finished loading (without overwriting manual overrides).
    let backfilledMeasurements: Partial<MilkMeasurements> | null = null
    let backfilledProvenance: Partial<MeasurementProvenanceDTO> | null = null
    const activeKey = lastAutoAppliedEsp32KeyRef.current
    const prevFlags = lastAutoAppliedEsp32FlagsRef.current
    const snap = esp32BleGatewayDriver.getSnapshot?.()
    const freshFrame = esp32BleGatewayDriver.getFreshFrame?.(60_000)
    if (
      activeKey &&
      prevFlags &&
      prevFlags.frameKey === activeKey &&
      snap?.status === 'CONNECTED' &&
      snap.trustStatus === 'VERIFIED_REGISTERED' &&
      freshFrame &&
      !measurementProvenanceRef.current.manualOverride
    ) {
      const expectedKey = `${snap.bridgeDeviceId || 'ESP32_BLE'}:${freshFrame.receivedAtMs}:${freshFrame.readingSignature}`
      if (expectedKey === activeKey && evaluateEkomilkMilkCollectionSuitability(freshFrame).suitableForCollection) {
        const patch: Partial<MilkMeasurements> = {}
        const provPatch: Partial<MeasurementProvenanceDTO> = {}
        if (
          measurementConfig.snfEnabled &&
          !prevFlags.snfEnabled &&
          freshFrame.channels.snf.status === 'MEASURED' &&
          freshFrame.channels.snf.value !== null
        ) {
          patch.snf = freshFrame.channels.snf.value
          provPatch.snfSource = 'MACHINE'
        }
        if (
          measurementConfig.degreeEnabled &&
          !prevFlags.degreeEnabled &&
          freshFrame.channels.clr.status === 'MEASURED' &&
          freshFrame.channels.clr.value !== null
        ) {
          patch.clrDensity = freshFrame.channels.clr.value
          provPatch.clrSource = 'MACHINE'
        }
        if (Object.keys(patch).length > 0) {
          backfilledMeasurements = patch
          backfilledProvenance = provPatch
          lastAutoAppliedEsp32FlagsRef.current = {
            frameKey: activeKey,
            snfEnabled: Boolean(measurementConfig.snfEnabled),
            degreeEnabled: Boolean(measurementConfig.degreeEnabled),
          }
        }
      }
    }

    setMeasurements((prev) => {
      const next = backfilledMeasurements ? { ...prev, ...backfilledMeasurements } : prev
      const cat = (next.milkCategory || 'COW') as MilkCategory
      const { valid, errors } = validateMeasurementFields(next, measurementConfig, rateCharts?.[cat] || null)
      if (
        !backfilledMeasurements &&
        prev.readingsValid === valid &&
        prev.validationErrors.join('|') === errors.join('|')
      ) {
        return prev
      }
      return {
        ...next,
        readingsValid: valid,
        validationErrors: errors,
      }
    })
    if (backfilledProvenance) {
      setMeasurementProvenance((pp) => ({ ...pp, ...backfilledProvenance }))
    }
  }, [measurementConfig, rateCharts])
  const [dairySalesRates, setDairySalesRates] = useState<Record<MilkCategory, DairySalesRateConfigDTO | null>>({
    COW: null,
    BUFFALO: null,
  })
  const [snfFormula, setSnfFormula] = useState<SnfFormulaConfigDTO>({
    ...DEFAULT_SNF_FORMULA_CONFIG,
    organizationId: getStoredOperatorAuth().dairyId || '',
    centerId: getStoredOperatorAuth().centerId || null,
  })
  const [amcEntitlement, setAmcEntitlement] = useState<DairyEntitlementStatusDTO | null>(
    getStoredOperatorAuth().operator?.amcEntitlement || null
  )
  const [directorySyncMeta, setDirectorySyncMeta] = useState<DirectorySyncMetadata | null>(null)
  const [rateSyncStatus, setRateSyncStatus] = useState<{
    synced: boolean
    lastSyncedAt: string | null
    lastError: string | null
  }>({ synced: false, lastSyncedAt: null, lastError: null })
  const [dairyRateChartsStatus, setDairyRateChartsStatus] = useState<any[]>([])
  const [rateGovernanceMeta, setRateGovernanceMeta] = useState<{
    canSelfApprove: boolean
    otherCheckersCount: number
  } | null>(null)
  const [serverTimeContext, setServerTimeContext] = useState<ServerTimeContext>(() => {
    const tz = getStoredOperatorAuth().operator?.timezone || DEFAULT_DAIRY_TIMEZONE
    const now = new Date()
    const sched = getShiftScheduleContext(now, tz)
    return {
      ...sched,
      serverTime: now.toISOString(),
      morningShiftStartHour: sched.morningStartHour,
      morningShiftEndHour: sched.morningEndHour,
      eveningShiftStartHour: sched.eveningStartHour,
      eveningShiftEndHour: sched.eveningEndHour,
    }
  })
  const serverTimeContextRef = useRef(serverTimeContext)
  useEffect(() => {
    serverTimeContextRef.current = serverTimeContext
  }, [serverTimeContext])
  const [storageQuota, setStorageQuota] = useState<StorageQuotaStatus | null>(null)

  const auth = useOptionalAuth()
  const [standaloneAuthTick, setStandaloneAuthTick] = useState(0)
  const activeSessionRef = useRef<ActiveCollectionSession | null>(activeSession)
  activeSessionRef.current = activeSession

  const inFlightCustomerRefreshRef = useRef<Map<string, Promise<void>>>(new Map())
  const inFlightRateRefreshRef = useRef<Map<string, Promise<void>>>(new Map())
  const inFlightSessionRefreshRef = useRef<Map<string, Promise<void>>>(new Map())
  const bootstrappedScopeRef = useRef<string | null>(null)
  const currentScopeKeyRef = useRef<string | null>(null)
  const pendingAuthResumeRef = useRef<boolean>(false)
  const lastAutoAppliedEsp32KeyRef = useRef<string | null>(null)
  const serverClockOffsetMsRef = useRef<number>(0)
  const lastObservedScheduleWindowRef = useRef<string | null>(null)
  const lastSessionRefreshAtRef = useRef<number>(0)
  const networkWasOnlineRef = useRef<boolean>(false)
  const sawDropAfterOnlineRef = useRef<boolean>(false)

  const applyServerTimeSnapshot = useCallback((nextCtx: ServerTimeContext) => {
    const parsedSrvMs = nextCtx.serverTime ? Date.parse(nextCtx.serverTime) : NaN
    if (Number.isFinite(parsedSrvMs)) {
      serverClockOffsetMsRef.current = parsedSrvMs - Date.now()
    }
    const tz = nextCtx.timezone || DEFAULT_DAIRY_TIMEZONE
    const schedNow = new Date(Date.now() + serverClockOffsetMsRef.current)
    const mc = measurementConfigRef.current
    const snap = getShiftScheduleContext(schedNow, tz, {
      morningStartHour: nextCtx.morningShiftStartHour ?? mc.morningShiftStartHour,
      morningEndHour: nextCtx.morningShiftEndHour ?? mc.morningShiftEndHour,
      eveningStartHour: nextCtx.eveningShiftStartHour ?? mc.eveningShiftStartHour,
      eveningEndHour: nextCtx.eveningShiftEndHour ?? mc.eveningShiftEndHour,
    })
    lastObservedScheduleWindowRef.current = `${snap.businessDate}|${snap.shift ?? 'CLOSED'}`
    setServerTimeContext(nextCtx)
  }, [])

  const [collectionWorkflowState, setCollectionWorkflowState] =
    useState<CollectionWorkflowState>(collectionStateMachine.getState())
  const [activeAttempt, setActiveAttempt] =
    useState<CollectionAttemptSession | null>(collectionStateMachine.getCurrentAttempt())

  useEffect(() => {
    return collectionStateMachine.subscribe((st, att) => {
      setCollectionWorkflowState(st)
      setActiveAttempt(att)
    })
  }, [])

  const isRecognitionLocked = collectionStateMachine.isRecognitionLocked()
  const isWaitingForFaceClear = collectionStateMachine.isWaitingForFaceClear()

  const customersMap = useMemo(() => {
    const map = new Map<string, CustomerIdentity>()
    for (const c of customersList) {
      map.set(c.id, c)
      if (c.customerCode) {
        map.set(c.customerCode, c)
        map.set(c.customerCode.toUpperCase(), c)
        map.set(c.customerCode.toLowerCase(), c)
      }
      if (c.farmerCode) {
        map.set(c.farmerCode, c)
        map.set(c.farmerCode.toUpperCase(), c)
        map.set(c.farmerCode.toLowerCase(), c)
      }
      if (c.rfidCardUid) {
        const cleanUid = normalizeRfidUid(c.rfidCardUid)
        if (cleanUid) map.set(cleanUid, c)
      }
      if (c.mobileNumber) {
        map.set(c.mobileNumber, c)
      }
      if (c.fullName) {
        map.set(c.fullName.toLowerCase(), c)
      }
    }
    return map
  }, [customersList])

  const hasIdentityConflict = useMemo(() => {
    return Boolean(
      faceState.matchedCustomer &&
        rfidState.matchedCustomer &&
        faceState.matchedCustomer.id !== rfidState.matchedCustomer.id
    )
  }, [faceState.matchedCustomer, rfidState.matchedCustomer])

  const refreshDevices = useCallback(async () => {
    const scaleConnected = scaleDriver.isConnected()
    const analyzerConnected = milkAnalyzerDriver.isConnected()
    const esp32Snap = esp32BleGatewayDriver.getSnapshot?.()
    const esp32Connected = esp32Snap?.status === 'CONNECTED'
    const rfidSerialConnected = rfidReaderDriver.isConnected()
    const rfidWedgeListening = rfidReaderDriver.isKeyboardWedgeListening()
    const nowIso = new Date().toISOString()

    const scaleProtocol = scaleDriver.getProtocolSettings?.()
    const scaleDiag = scaleDriver.getLastRejectedDiagnostic?.()
    const analyzerProtocol = milkAnalyzerDriver.getProtocolSettings?.()
    const analyzerDiag = milkAnalyzerDriver.getDiagnostics?.()
    const analyzerModel = milkAnalyzerDriver.getModelTarget?.() || 'EKOMILK_ULTRA'

    setDevices([
      {
        id: 'DF-KIOSK-001',
        name: 'Intake Weighing Station',
        category: 'DIGITAL_SCALE',
        connectionType: 'WEB_SERIAL',
        status: scaleConnected ? 'CONNECTED' : scaleDiag ? 'ERROR' : 'DISCONNECTED',
        portOrEndpoint: scaleConnected ? 'Web Serial Active' : 'Not Connected',
        baudRate: scaleProtocol?.baudRate ?? undefined,
        lastPing: scaleConnected ? nowIso : '',
        errorMessage: scaleDiag?.detail || null,
      },
      {
        id: 'DF-ANALYZER-001',
        name: `Optical Milk Analyzer (${analyzerModel})`,
        category: 'MILK_ANALYZER',
        connectionType: 'WEB_SERIAL',
        status: analyzerConnected ? 'CONNECTED' : analyzerDiag?.lastConnectionError ? 'ERROR' : 'DISCONNECTED',
        portOrEndpoint: analyzerConnected
          ? 'Web Serial Active'
          : analyzerProtocol?.baudRate
          ? 'Not Connected'
          : 'Unconfigured (Select Baud Rate)',
        baudRate: analyzerProtocol?.baudRate ?? undefined,
        lastPing: analyzerConnected ? nowIso : '',
        errorMessage: analyzerDiag?.lastConnectionError?.message || null,
      },
      {
        id: 'DF-RFID-001',
        name: 'RFID Card Reader',
        category: 'RFID_READER',
        connectionType: rfidSerialConnected ? 'WEB_SERIAL' : 'WEB_HID',
        status: rfidSerialConnected ? 'CONNECTED' : 'DISCONNECTED',
        portOrEndpoint: rfidSerialConnected
          ? 'Web Serial Active'
          : rfidWedgeListening
          ? 'HID Wedge Listener Ready (No Serial Device)'
          : 'Not Connected',
        lastPing: rfidSerialConnected ? nowIso : '',
        errorMessage: null,
      },
      {
        id: 'DF-ESP32-BLE-001',
        name: 'EKOMILK KAM98-2A (ESP32 BLE)',
        category: 'MILK_ANALYZER',
        connectionType: 'WEB_BLUETOOTH',
        status: esp32Connected ? 'CONNECTED' : esp32Snap?.status === 'ERROR' || esp32Snap?.status === 'REVOKED' ? 'ERROR' : 'DISCONNECTED',
        portOrEndpoint: esp32Connected
          ? `BLE NUS (${esp32Snap?.deviceName || esp32Snap?.bridgeDeviceId || 'Connected'})`
          : esp32Snap?.isSupported
            ? 'Web Bluetooth Ready (DDFarm-EKOMILK)'
            : 'Web Bluetooth Unavailable',
        baudRate: 2400,
        lastPing: esp32Snap?.lastReceivedAtMs
          ? new Date(esp32Snap.lastReceivedAtMs).toISOString()
          : esp32Snap?.lastHeartbeatAtMs
            ? new Date(esp32Snap.lastHeartbeatAtMs).toISOString()
            : esp32Connected
              ? nowIso
              : '',
        lastReading: esp32Snap?.lastRawFramePayload
          ? `RAW ${esp32Snap.lastRawFramePayload}`
          : esp32Connected
            ? `HB ${esp32Snap?.heartbeatCount ?? 0} • Frames ${esp32Snap?.analyzerFramesReceived ?? 0}`
            : undefined,
        errorMessage: esp32Snap?.lastError || null,
      },
      {
        id: 'DF-CLOUD-001',
        name: 'Cloud Relay',
        category: 'CLOUD_NETWORK',
        connectionType: 'NETWORK_HTTPS',
        status: typeof navigator !== 'undefined' && navigator.onLine ? 'CONNECTED' : 'DISCONNECTED',
        portOrEndpoint: typeof navigator !== 'undefined' && navigator.onLine ? 'Online' : 'Offline',
        lastPing: typeof navigator !== 'undefined' && navigator.onLine ? nowIso : '',
        errorMessage: null,
      },
    ])
  }, [])

  const checkStorageQuota = useCallback(async (): Promise<StorageQuotaStatus> => {
    const estimate = await storagePersistence.getStorageEstimate()
    setStorageQuota(estimate)
    return estimate
  }, [])

  const hydrateLocalOfflineCaches = useCallback(async (dairyId: string, centerId?: string | null) => {
    try {
      const [localCustomers, dirMeta, encTemplates, pendingRegs, activeSalesRates, cachedSnfFormula, cachedAmc] =
        await Promise.all([
          localDB.searchCustomersOffline({ dairyId, centerId: centerId || undefined }),
          localDB.getDirectorySyncMeta(dairyId, centerId || null),
          localDB.getEncryptedFaceTemplates(dairyId, centerId || null),
          localDB.getPendingRegistrations(dairyId, centerId || undefined),
          localDB.getDairySalesRatesOffline(dairyId, centerId || null),
          localDB.getSnfFormulaCache(dairyId, centerId || null),
          localDB.getMetadata<DairyEntitlementStatusDTO>(`amc_entitlement_${dairyId}`),
        ])

      if (localCustomers.length > 0) {
        setCustomersList(localCustomers)
      }
      if (dirMeta) {
        setDirectorySyncMeta(dirMeta)
      }
      setDairySalesRates({
        COW: activeSalesRates.find((r) => r.milkCategory === 'COW') || null,
        BUFFALO: activeSalesRates.find((r) => r.milkCategory === 'BUFFALO') || null,
      })
      setSnfFormula(cachedSnfFormula)
      if (cachedAmc) {
        setAmcEntitlement(cachedAmc)
      }

      // Decrypt biometric templates strictly into active session memory only
      const decryptedInMemory: EnrolledFaceTemplate[] = []
      for (const rec of encTemplates) {
        try {
          const vec = await biometricKeystore.decryptEmbedding(rec)
          decryptedInMemory.push({
            templateId: rec.templateId,
            customerId: rec.customerId,
            dairyId: rec.dairyId,
            centerId: rec.centerId || null,
            farmerCode: rec.farmerCode,
            fullName: rec.fullName,
            modelName: rec.modelName,
            modelVersion: rec.modelVersion,
            threshold: rec.threshold,
            embedding: vec,
            status: rec.enrollmentStatus,
          })
        } catch (decErr) {
          console.warn(`[HardwareContext] Failed decrypting offline template ${rec.templateId}:`, decErr)
        }
      }

      // Include locally consented offline provisional registrations in active recognition memory
      for (const p of pendingRegs) {
        if (
          p.reconciliationStatus === 'PENDING_SERVER_RECONCILIATION' &&
          p.faceConsentAccepted &&
          Array.isArray(p.faceEmbedding) &&
          p.faceEmbedding.length === 128
        ) {
          decryptedInMemory.push({
            templateId: `prov_${p.provisionalClientUuid}`,
            customerId: p.provisionalClientUuid,
            dairyId: p.dairyId,
            centerId: p.centerId,
            farmerCode: `PROV-${p.provisionalClientUuid.slice(0, 6).toUpperCase()}`,
            fullName: p.fullName,
            modelVersion: p.faceModelVersion || 'sface_int8_2021dec',
            embedding: p.faceEmbedding,
            status: 'ACTIVE',
          })
        }
      }

      if (decryptedInMemory.length > 0 || encTemplates.length === 0) {
        setEnrolledTemplates(decryptedInMemory)
      }
    } catch (err) {
      console.warn('[HardwareContext] Local offline hydration warning:', err)
    }
  }, [])

  const refreshRateCharts = useCallback(async (dairyIdOverride?: string, centerIdOverride?: string) => {
    const { dairyId: storedDairyId, centerId: storedCenterId } = getStoredOperatorAuth()
    const activeDairyId = dairyIdOverride || storedDairyId
    const rawCenter = centerIdOverride !== undefined ? centerIdOverride : storedCenterId
    const activeCenterId =
      rawCenter && rawCenter.trim() !== SYNTHETIC_FALLBACK_CENTER_ID ? rawCenter.trim() : undefined
    if (!activeDairyId) return

    const scopeSuffix = `${activeDairyId.trim().toLowerCase()}_${(activeCenterId || 'org_wide').trim().toLowerCase()}`
    const existing = inFlightRateRefreshRef.current.get(scopeSuffix)
    if (existing) {
      return existing
    }

    const syncedMetaKey = `rate_charts_last_synced_at_${scopeSuffix}`

    const run = (async () => {
      // 1. Hydrate from IndexedDB cache immediately
      try {
        const [cowChart, bufChart, cachedSyncAt, cachedMc] = await Promise.all([
          localDB.getRateChart(activeDairyId, 'COW', activeCenterId),
          localDB.getRateChart(activeDairyId, 'BUFFALO', activeCenterId),
          localDB.getMetadata<string>(syncedMetaKey),
          ratesApi.getCachedMeasurementConfig(activeDairyId, activeCenterId),
        ])
        setRateCharts({ COW: cowChart, BUFFALO: bufChart })
        if (cachedMc) setMeasurementConfig(cachedMc)
        setRateSyncStatus((prev) => ({
          synced: Boolean(cowChart || bufChart),
          lastSyncedAt: cachedSyncAt || prev.lastSyncedAt,
          lastError: prev.lastError,
        }))
      } catch (err) {
        console.warn('[HardwareContext] Failed loading cached rate charts:', err)
      }

      // 2. Fetch and update from network if online (rates, chart governance list, sales rates, SNF formula, AMC & server clock)
      if (navigator.onLine) {
        try {
          await ratesApi.downloadRateCharts(activeDairyId, activeCenterId)
          const [freshCow, freshBuf, freshSyncAt, freshMc] = await Promise.all([
            localDB.getRateChart(activeDairyId, 'COW', activeCenterId),
            localDB.getRateChart(activeDairyId, 'BUFFALO', activeCenterId),
            localDB.getMetadata<string>(syncedMetaKey),
            ratesApi.getCachedMeasurementConfig(activeDairyId, activeCenterId),
          ])
          setRateCharts({ COW: freshCow, BUFFALO: freshBuf })
          if (freshMc) setMeasurementConfig(freshMc)
          setRateSyncStatus({
            synced: Boolean(freshCow || freshBuf),
            lastSyncedAt: freshSyncAt || new Date().toISOString(),
            lastError: null,
          })
        } catch (err: any) {
          console.warn('[HardwareContext] Online rate chart sync error:', err?.message)
          setRateSyncStatus((prev) => ({
            ...prev,
            lastError: err?.message || 'Rate chart sync failed',
          }))
        }

        try {
          const [chartsListRes, salesRatesRes, snfCfgRes, entitlementRes, srvTimeRes, mcDiagRes] = await Promise.allSettled([
            ratesApi.listDairyCharts(),
            salesApi.getActiveRates(activeDairyId, activeCenterId),
            snfFormulaApi.getActiveFormula(activeDairyId, activeCenterId),
            amcApi.getEntitlement(activeDairyId),
            timeApi.getServerTime(activeDairyId, activeCenterId),
            measurementConfigApi.getDiagnostics(activeDairyId, activeCenterId),
          ])

          if (mcDiagRes.status === 'fulfilled' && mcDiagRes.value?.activeConfig) {
            const diagMc = {
              ...mcDiagRes.value.activeConfig,
              source: (mcDiagRes.value.source as any) || mcDiagRes.value.activeConfig.source,
            }
            setMeasurementConfig(diagMc)
          }
          if (chartsListRes.status === 'fulfilled' && chartsListRes.value) {
            setDairyRateChartsStatus(chartsListRes.value.charts)
            setRateGovernanceMeta(chartsListRes.value.meta)
          }
          if (salesRatesRes.status === 'fulfilled' && Array.isArray(salesRatesRes.value)) {
            await localDB.saveDairySalesRatesCache(activeDairyId, salesRatesRes.value)
            setDairySalesRates({
              COW: salesRatesRes.value.find((r) => r.milkCategory === 'COW') || null,
              BUFFALO: salesRatesRes.value.find((r) => r.milkCategory === 'BUFFALO') || null,
            })
          }
          if (snfCfgRes.status === 'fulfilled' && snfCfgRes.value) {
            await localDB.saveSnfFormulaCache(snfCfgRes.value)
            setSnfFormula(snfCfgRes.value)
          }
          if (entitlementRes.status === 'fulfilled' && entitlementRes.value) {
            setAmcEntitlement(entitlementRes.value)
            await localDB.setMetadata(`amc_entitlement_${activeDairyId}`, entitlementRes.value)
          }
          if (srvTimeRes.status === 'fulfilled' && srvTimeRes.value) {
            applyServerTimeSnapshot(srvTimeRes.value)
          }
        } catch {}
      }
    })().finally(() => {
      inFlightRateRefreshRef.current.delete(scopeSuffix)
    })

    inFlightRateRefreshRef.current.set(scopeSuffix, run)
    return run
  }, [])

  const refreshSession = useCallback(async () => {
    const { token, dairyId, centerId, deviceId } = getStoredOperatorAuth()
    const resolvedDeviceId = deviceId || stationCredentialStore.getCredentials().stationId || 'KIOSK_MAIN'
    const cleanCenterId =
      centerId && centerId.trim() !== SYNTHETIC_FALLBACK_CENTER_ID ? centerId.trim() : undefined
    if (!token || !dairyId) {
      setActiveSession(null)
      setStaleOpenSession(null)
      setSessionError(null)
      return
    }

    const sessionScopeKey = `${dairyId.trim().toLowerCase()}_${(cleanCenterId || 'org_wide').toLowerCase()}_${resolvedDeviceId.trim().toLowerCase()}`
    const existing = inFlightSessionRefreshRef.current.get(sessionScopeKey)
    if (existing) {
      return existing
    }

    const run = (async () => {
      lastSessionRefreshAtRef.current = Date.now()
      try {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          throw new Error('BROWSER_OFFLINE')
        }
        const session = await fetchAuthorizedActiveSession(resolvedDeviceId, cleanCenterId)
        const scheduleMeta =
          typeof (sessionsApi as any).getLatestScheduleMeta === 'function'
            ? ((sessionsApi as any).getLatestScheduleMeta() as ServerTimeContext | null)
            : null
        if (scheduleMeta) {
          applyServerTimeSnapshot(scheduleMeta)
        } else {
          const mc = measurementConfigRef.current
          const tz =
            getStoredOperatorAuth().operator?.timezone ||
            serverTimeContextRef.current.timezone ||
            DEFAULT_DAIRY_TIMEZONE
          const authoritativeNow = new Date(Date.now() + serverClockOffsetMsRef.current)
          const sched = getShiftScheduleContext(authoritativeNow, tz, {
            morningStartHour: mc.morningShiftStartHour,
            morningEndHour: mc.morningShiftEndHour,
            eveningStartHour: mc.eveningShiftStartHour,
            eveningEndHour: mc.eveningShiftEndHour,
          })
          lastObservedScheduleWindowRef.current = `${sched.businessDate}|${sched.shift ?? 'CLOSED'}`
          setServerTimeContext({
            ...sched,
            serverTime: authoritativeNow.toISOString(),
            morningShiftStartHour: sched.morningStartHour,
            morningShiftEndHour: sched.morningEndHour,
            eveningShiftStartHour: sched.eveningStartHour,
            eveningShiftEndHour: sched.eveningEndHour,
          })
        }

        const activeSchedSnapshot = scheduleMeta ?? serverTimeContextRef.current
        const targetBusinessDate = activeSchedSnapshot?.businessDate
        const targetShift = activeSchedSnapshot?.shift ?? null
        const targetOpen = activeSchedSnapshot?.isCollectionOpen ?? Boolean(targetShift)

        let resolvedSession = session
        const resolvedSessionDate = resolvedSession?.businessDate || resolvedSession?.date
        if (
          resolvedSession &&
          resolvedSession.status === 'OPEN' &&
          targetBusinessDate &&
          resolvedSessionDate &&
          resolvedSessionDate < targetBusinessDate &&
          resolvedSession.sessionCode
        ) {
          await sessionsApi.closeSession(resolvedSession.sessionCode).catch(() => {})
          resolvedSession =
            targetOpen && targetShift
              ? await sessionsApi
                  .openSession({
                    shift: targetShift,
                    businessDate: targetBusinessDate,
                    deviceId: resolvedDeviceId,
                  })
                  .catch(() => null)
              : null
        }

        if (resolvedSession) {
          setActiveSession(resolvedSession)
          setStaleOpenSession(null)
          setSessionError(null)
          await localDB.saveActiveSession(resolvedSession)
        } else {
          setActiveSession(null)
          setStaleOpenSession(null)
          setSessionError(null)
          if (dairyId) {
            await localDB.clearActiveSession(undefined, dairyId, cleanCenterId)
          } else {
            await localDB.clearActiveSession()
          }
        }
      } catch (networkErr: any) {
        const mc = measurementConfigRef.current
        const tz =
          getStoredOperatorAuth().operator?.timezone ||
          serverTimeContextRef.current.timezone ||
          DEFAULT_DAIRY_TIMEZONE
        const authoritativeNow = new Date(Date.now() + serverClockOffsetMsRef.current)
        const sched = getShiftScheduleContext(authoritativeNow, tz, {
          morningStartHour: mc.morningShiftStartHour,
          morningEndHour: mc.morningShiftEndHour,
          eveningStartHour: mc.eveningShiftStartHour,
          eveningEndHour: mc.eveningShiftEndHour,
        })
        lastObservedScheduleWindowRef.current = `${sched.businessDate}|${sched.shift ?? 'CLOSED'}`
        setServerTimeContext({
          ...sched,
          serverTime: authoritativeNow.toISOString(),
          morningShiftStartHour: sched.morningStartHour,
          morningShiftEndHour: sched.morningEndHour,
          eveningShiftStartHour: sched.eveningStartHour,
          eveningShiftEndHour: sched.eveningEndHour,
        })

        const errCode = networkErr?.code || networkErr?.errorCode
        const errMsg = String(networkErr?.message || '')
        if (errCode === 'SHIFT_CLOSED') {
          setActiveSession(null)
          setStaleOpenSession(null)
          setSessionError(null)
          return
        }

        if (errCode === 'STALE_OPEN_SESSION_CLOSURE_REQUIRED' || /must be closed before continuing/i.test(errMsg)) {
          const staleCode =
            networkErr?.details?.staleSession?.sessionCode ||
            errMsg.match(/\bSH-[A-Z0-9-]+\b/i)?.[0]
          if (staleCode) {
            await sessionsApi.closeSession(staleCode).catch(() => {})
          }
          let recoveredSession = await fetchAuthorizedActiveSession(resolvedDeviceId, cleanCenterId).catch(() => null)
          if (!recoveredSession && sched.isCollectionOpen && sched.shift) {
            recoveredSession = await sessionsApi
              .openSession({
                shift: sched.shift,
                businessDate: sched.businessDate,
                deviceId: resolvedDeviceId,
              })
              .catch(() => null)
          }
          if (recoveredSession) {
            setActiveSession(recoveredSession)
            setStaleOpenSession(null)
            setSessionError(null)
            await localDB.saveActiveSession(recoveredSession)
            return
          }
        }

        console.warn('[HardwareContext] Network error fetching active session, hydrating from IndexedDB:', networkErr)
        const cached = await localDB.getActiveSession(dairyId || undefined, cleanCenterId, resolvedDeviceId, {
          timezone: tz,
          shiftBounds: {
            morningStartHour: mc.morningShiftStartHour,
            morningEndHour: mc.morningShiftEndHour,
            eveningStartHour: mc.eveningShiftStartHour,
            eveningEndHour: mc.eveningShiftEndHour,
          },
        })
        if (cached && cached.status === 'OPEN') {
          setActiveSession(cached)
          setStaleOpenSession(null)
          setSessionError(null)
        } else {
          setActiveSession(null)
          setStaleOpenSession(null)
          setSessionError(null)
        }
      }
    })().finally(() => {
      inFlightSessionRefreshRef.current.delete(sessionScopeKey)
    })

    inFlightSessionRefreshRef.current.set(sessionScopeKey, run)
    return run
  }, [])

  const openSession = useCallback(
    async (params?: { shift?: ShiftType; businessDate?: string }): Promise<ActiveCollectionSession> => {
      const newSession = await sessionsApi.openSession(params)
      setActiveSession(newSession)
      setStaleOpenSession(null)
      setSessionError(null)
      await localDB.saveActiveSession(newSession)
      return newSession
    },
    []
  )

  const closeSession = useCallback(async (sessionCode: string): Promise<ActiveCollectionSession> => {
    const closed = await sessionsApi.closeSession(sessionCode)
    setActiveSession(closed)
    setStaleOpenSession(null)
    setSessionError(null)
    await localDB.saveActiveSession(closed)
    return closed
  }, [])

  const reopenSession = useCallback(async (sessionCode: string): Promise<ActiveCollectionSession> => {
    const reopened = await sessionsApi.reopenSession(sessionCode)
    setActiveSession(reopened)
    await localDB.saveActiveSession(reopened)
    return reopened
  }, [])

  const refreshOfflineCount = useCallback(async () => {
    try {
      const queue = await localDB.getOfflineQueue()
      setOfflineQueueCount(queue.length)
    } catch (err) {
      console.error('Failed to get offline queue count:', err)
    }
  }, [])

  const triggerSync = useCallback(async () => {
    try {
      await syncEngine.triggerSync()
    } finally {
      await refreshOfflineCount()
      await hydrateLocalOfflineCaches(
        getStoredOperatorAuth().dairyId || '',
        getStoredOperatorAuth().centerId
      ).catch(() => {})
    }
  }, [refreshOfflineCount, hydrateLocalOfflineCaches])

  const updateFaceState = useCallback((updates: Partial<FaceRecognitionState>) => {
    setFaceState((prev) => ({ ...prev, ...updates }))
  }, [])

  const refreshCustomersAndTemplates = useCallback(
    async (dairyIdOverride?: string, centerIdOverride?: string) => {
      const { dairyId: storedDairyId, centerId: storedCenterId } = getStoredOperatorAuth()
      const activeDairyId = dairyIdOverride || storedDairyId
      const rawCenter = centerIdOverride !== undefined ? centerIdOverride : storedCenterId
      const activeCenterId =
        rawCenter && rawCenter.trim() !== SYNTHETIC_FALLBACK_CENTER_ID ? rawCenter.trim() : undefined
      if (!activeDairyId) return

      const scopeSuffix = `${activeDairyId.trim().toLowerCase()}_${(activeCenterId || 'org_wide').trim().toLowerCase()}`
      const existing = inFlightCustomerRefreshRef.current.get(scopeSuffix)
      if (existing) {
        return existing
      }

      const run = (async () => {
        // 1. Immediate offline hydration
        await hydrateLocalOfflineCaches(activeDairyId, activeCenterId)

        if (!navigator.onLine) return

        // 2. Paginated full directory sync + tombstones
        try {
          await customersApi.syncFullDirectory(activeDairyId, activeCenterId)
          const updatedList = await localDB.searchCustomersOffline({
            dairyId: activeDairyId,
            centerId: activeCenterId,
          })
          setCustomersList(updatedList)
          const meta = await localDB.getDirectorySyncMeta(activeDairyId, activeCenterId || null)
          setDirectorySyncMeta(meta)
        } catch (err) {
          console.warn('[HardwareContext] Full paginated directory sync deferred, retaining local snapshot:', err)
        }

        // 3. Encrypted offline biometric template sync (WebCrypto AES-GCM at rest)
        try {
          const rawTemplates = await identityApi.getFaceTemplates(activeDairyId, activeCenterId)
          if (Array.isArray(rawTemplates)) {
            const validRaw = rawTemplates.filter(
              (t: any) =>
                t.embedding &&
                Array.isArray(t.embedding) &&
                t.embedding.length === 128 &&
                (t.status || t.enrollmentStatus || 'ACTIVE') === 'ACTIVE'
            )
            const encryptedRecords: EncryptedEmbeddingRecord[] = []
            for (const t of validRaw) {
              const cId = t.customerId || t.customer_id
              const dId = t.dairyId || t.organizationId || t.organization_id || activeDairyId
              const ctrId = t.centerId || t.center_id || activeCenterId || null
              const revVer = Number(t.revocationVersion || 1)
              const sealed = await biometricKeystore.encryptEmbedding({
                embedding: t.embedding,
                dairyId: dId,
                centerId: ctrId,
                customerId: cId,
                revocationVersion: revVer,
              })
              encryptedRecords.push({
                id: t.templateId || t.id,
                templateId: t.templateId || t.id,
                customerId: cId,
                dairyId: dId,
                centerId: ctrId,
                farmerCode: t.farmerCode || t.customerCode || '',
                fullName: t.fullName || t.full_name || '',
                modelName: t.modelName || 'sface',
                modelVersion: t.modelVersion || 'sface_int8_2021dec',
                dimension: Number(t.dimension || 128),
                metric: t.metric || 'COSINE',
                threshold: Number(t.threshold || 0.363),
                enrollmentStatus: 'ACTIVE',
                revocationVersion: revVer,
                keyVersion: sealed.keyVersion,
                algorithm: sealed.algorithm,
                ivBase64: sealed.ivBase64,
                ciphertextBase64: sealed.ciphertextBase64,
                updatedAt: t.updatedAt || new Date().toISOString(),
              })
            }
            await localDB.replaceEncryptedFaceTemplates({
              dairyId: activeDairyId,
              centerId: activeCenterId || null,
              records: encryptedRecords,
            })
            await hydrateLocalOfflineCaches(activeDairyId, activeCenterId)
          }
        } catch (err) {
          console.warn('[HardwareContext] Encrypted biometric cache sync skipped:', err)
        }

        // 4. Dairy Debit RFID Cards (patron/RFID identification only; rate/config endpoints stay in refreshRateCharts)
        try {
          const debitCards = await rfidApi.listDairyDebitCards(activeDairyId, activeCenterId).catch(() => null)
          if (debitCards) {
            await localDB.saveDairyDebitCardsCache(activeDairyId, debitCards)
          }
        } catch {}
      })().finally(() => {
        inFlightCustomerRefreshRef.current.delete(scopeSuffix)
      })

      inFlightCustomerRefreshRef.current.set(scopeSuffix, run)
      return run
    },
    [hydrateLocalOfflineCaches]
  )

  const handleResolvedRfidScan = useCallback(
    async (
      rawUid: string
    ): Promise<RfidScanLookupOutcome & { customer?: CustomerIdentity | null; card?: DairyDebitCardSession | null }> => {
      const normalizedUid = normalizeRfidUid(rawUid)
      setRfidErrorReason(null)
      setRfidErrorMessage(null)
      setRfidState({
        status: 'READING',
        cardUid: normalizedUid || rawUid,
        matchedCustomer: null,
      })

      const { dairyId, centerId } = getStoredOperatorAuth()
      const currentSession = activeSessionRef.current
      const activeDairy = dairyId || currentSession?.dairyId || ''
      const activeCenter = centerId || currentSession?.centerId || undefined

      if (!activeDairy || !normalizedUid) {
        const msg = 'Missing dairy context or invalid RFID card format.'
        setRfidErrorReason('INVALID_UID')
        setRfidErrorMessage(msg)
        setRfidState({ status: 'UNASSIGNED_CARD', cardUid: rawUid, matchedCustomer: null })
        return { kind: 'INVALID_UID', reason: 'INVALID_UID', cardUid: rawUid, message: msg, source: 'CLIENT' }
      }

      let target: CustomerIdentity | null = null
      let shouldCheckOfflineCache = !networkManager.isOnline()

      // When backend is verified ONLINE, always validate authoritative server status FIRST
      // so revoked/reassigned cards cached locally are never trusted blindly.
      if (networkManager.isOnline()) {
        const detailed = await customersApi.lookupRfidDetailed(normalizedUid, activeDairy, activeCenter)
        if (detailed.kind === 'DAIRY_DEBIT') {
          if (detailed.card.status !== 'ACTIVE') {
            await localDB.updateDairyDebitCardStatus(activeDairy, normalizedUid, detailed.card.status).catch(() => {})
            const reason = `${detailed.card.status}_CARD` as RfidLookupReason
            const msg = `Dairy Debit card ${normalizedUid} is ${detailed.card.status}.`
            setRfidErrorReason(reason)
            setRfidErrorMessage(msg)
            setRfidState({ status: 'UNASSIGNED_CARD', cardUid: normalizedUid, matchedCustomer: null })
            return { kind: 'INVALID_CARD', reason, cardUid: normalizedUid, message: msg, source: 'BACKEND' }
          }
          await localDB.upsertDairyDebitCardCache(detailed.card).catch(() => {})
          collectionStateMachine.cancelCollection('Switched to Dairy Milk Debit Card')
          setManualCustomer(null)
          setActiveDairyDebitCard(detailed.card)
          setRfidState({ status: 'MATCHED', cardUid: normalizedUid, matchedCustomer: null })
          return {
            kind: 'DAIRY_DEBIT_MATCH',
            source: 'BACKEND',
            card: {
              ...detailed.card,
              id: detailed.card.cardId,
              organizationId: detailed.card.dairyId,
              cardType: 'MIFARE_CLASSIC_1K',
              assignedCenterId: detailed.card.centerId || null,
              updatedAt: new Date().toISOString(),
            },
            cardEntity: detailed.card,
          } as any
        }

        if (detailed.kind === 'FARMER') {
          target = detailed.customer
        } else if (detailed.kind === 'ERROR') {
          if (detailed.isNetworkOrServer) {
            // Backend became temporarily unreachable mid-lookup -> allow offline cache fallback cleanly
            shouldCheckOfflineCache = true
          } else {
            // Authoritative backend rejection (REVOKED, BLOCKED, LOST, CENTER_MISMATCH, UNASSIGNED, CUSTOMER_SUSPENDED)
            if (['REVOKED', 'REVOKED_CARD', 'BLOCKED', 'BLOCKED_CARD', 'LOST', 'LOST_CARD'].includes(detailed.reason)) {
              const st = detailed.reason.startsWith('REVOKED')
                ? 'REVOKED'
                : detailed.reason.startsWith('BLOCKED')
                ? 'BLOCKED'
                : 'LOST'
              await localDB.updateDairyDebitCardStatus(activeDairy, normalizedUid, st).catch(() => {})
            }
            const reasonCode = detailed.reason as any
            setRfidErrorReason(detailed.reason)
            setRfidErrorMessage(detailed.message)
            setRfidState({ status: 'UNASSIGNED_CARD', cardUid: normalizedUid, matchedCustomer: null })
            return {
              kind: detailed.reason === 'CENTER_MISMATCH' ? 'CENTER_MISMATCH' : detailed.reason === 'NOT_FOUND' ? 'NOT_FOUND' : 'INVALID_CARD',
              reason: reasonCode,
              cardUid: normalizedUid,
              message: detailed.message,
              source: 'BACKEND',
            }
          }
        }
      }

      if (shouldCheckOfflineCache) {
        const offlineDebitLookup = await localDB
          .lookupDairyDebitCardOfflineDetailed(normalizedUid, activeDairy, activeCenter)
          .catch(() => ({ card: null, centerMismatch: false }))

        if (offlineDebitLookup.centerMismatch && offlineDebitLookup.card) {
          const msg = `Dairy debit card ${normalizedUid} is assigned to another collection center.`
          setRfidErrorReason('CENTER_MISMATCH')
          setRfidErrorMessage(msg)
          setRfidState({ status: 'UNASSIGNED_CARD', cardUid: normalizedUid, matchedCustomer: null })
          return { kind: 'CENTER_MISMATCH', reason: 'CENTER_MISMATCH', cardUid: normalizedUid, message: msg, source: 'LOCAL_CACHE' }
        }

        const offlineDebitCard = offlineDebitLookup.card
        if (offlineDebitCard) {
          if (offlineDebitCard.status !== 'ACTIVE') {
            const reason = `${offlineDebitCard.status}_CARD` as any
            const msg = `Dairy Debit card ${normalizedUid} is ${offlineDebitCard.status}.`
            setRfidErrorReason(reason)
            setRfidErrorMessage(msg)
            setRfidState({ status: 'UNASSIGNED_CARD', cardUid: normalizedUid, matchedCustomer: null })
            return { kind: 'INVALID_CARD', reason, cardUid: normalizedUid, message: msg, source: 'LOCAL_CACHE' }
          }
          collectionStateMachine.cancelCollection('Switched to Dairy Milk Debit Card')
          setManualCustomer(null)
          setActiveDairyDebitCard(offlineDebitCard)
          setRfidState({ status: 'MATCHED', cardUid: normalizedUid, matchedCustomer: null })
          return {
            kind: 'DAIRY_DEBIT_MATCH',
            source: 'LOCAL_CACHE',
            card: {
              ...offlineDebitCard,
              id: offlineDebitCard.cardId,
              organizationId: offlineDebitCard.dairyId,
              cardType: 'MIFARE_CLASSIC_1K',
              assignedCenterId: offlineDebitCard.centerId || null,
              updatedAt: new Date().toISOString(),
            },
            cardEntity: offlineDebitCard,
          } as any
        }

        if (!target) {
          target = await localDB
            .getCustomerByRfid(normalizedUid, activeDairy, activeCenter, { isDairyWideAuthorized: false })
            .catch(() => null)
        }
      }

      if (!target) {
        // Also search local provisional registrations
        const localMatches = await localDB.searchCustomersOffline({
          dairyId: activeDairy,
          centerId: activeCenter,
          query: normalizedUid,
        })
        target =
          localMatches.find(
            (c) => c.rfidCardUid && normalizeRfidUid(c.rfidCardUid) === normalizedUid
          ) || null
      }

      if (target) {
        if (target.status === 'SUSPENDED') {
          const msg = `Farmer ${target.fullName} (${target.farmerCode || target.customerCode}) is SUSPENDED.`
          setRfidErrorReason('CUSTOMER_SUSPENDED')
          setRfidErrorMessage(msg)
          setRfidState({ status: 'UNASSIGNED_CARD', cardUid: normalizedUid, matchedCustomer: null })
          return { kind: 'INVALID_CARD', reason: 'CUSTOMER_SUSPENDED', cardUid: normalizedUid, message: msg, source: shouldCheckOfflineCache ? 'LOCAL_CACHE' : 'BACKEND' }
        }
        if (target.dairyId && target.dairyId.toLowerCase() !== activeDairy.toLowerCase()) {
          const msg = 'Cross-dairy RFID match blocked.'
          setRfidErrorReason('NOT_FOUND')
          setRfidErrorMessage(msg)
          setRfidState({ status: 'UNASSIGNED_CARD', cardUid: normalizedUid, matchedCustomer: null })
          return { kind: 'NOT_FOUND', reason: 'NOT_FOUND', cardUid: normalizedUid, message: msg, source: 'CLIENT' }
        }
        if (activeCenter && (!target.centerId || target.centerId.toLowerCase() !== activeCenter.toLowerCase())) {
          const msg = `Farmer ${target.fullName} belongs to another collection center.`
          setRfidErrorReason('CENTER_MISMATCH')
          setRfidErrorMessage(msg)
          setRfidState({ status: 'UNASSIGNED_CARD', cardUid: normalizedUid, matchedCustomer: null })
          return { kind: 'CENTER_MISMATCH', reason: 'CENTER_MISMATCH', cardUid: normalizedUid, message: msg, source: shouldCheckOfflineCache ? 'LOCAL_CACHE' : 'BACKEND' }
        }

        setActiveDairyDebitCard(null)
        setRfidState({
          status: 'MATCHED',
          cardUid: normalizedUid,
          matchedCustomer: target,
        })
        const attemptRes = collectionStateMachine.matchCustomer(target, 'RFID_TAG')
        if (attemptRes.success) {
          setMeasurements((prev) => ({
            ...prev,
            milkCategory: target!.preferredCategory,
          }))
        }
        return {
          kind: 'FARMER_MATCH',
          source: shouldCheckOfflineCache ? 'LOCAL_CACHE' : 'BACKEND',
          cardUid: normalizedUid,
          customerId: target.id,
          farmerCode: target.farmerCode || target.customerCode || '',
          fullName: target.fullName,
          customer: target,
        }
      }

      const notFoundMsg = `RFID card ${normalizedUid} is unassigned or not found for this center.`
      setRfidErrorReason('UNASSIGNED')
      setRfidErrorMessage(notFoundMsg)
      setRfidState({
        status: 'UNASSIGNED_CARD',
        cardUid: normalizedUid,
        matchedCustomer: null,
      })
      return {
        kind: 'NOT_FOUND',
        reason: 'UNASSIGNED',
        cardUid: normalizedUid,
        message: notFoundMsg,
        source: shouldCheckOfflineCache ? 'LOCAL_CACHE' : 'BACKEND',
      }
    },
    []
  )

  const refreshSessionRef = useRef(refreshSession)
  refreshSessionRef.current = refreshSession
  const refreshCustomersRef = useRef(refreshCustomersAndTemplates)
  refreshCustomersRef.current = refreshCustomersAndTemplates
  const refreshRateChartsRef = useRef(refreshRateCharts)
  refreshRateChartsRef.current = refreshRateCharts
  const handleResolvedRfidScanRef = useRef(handleResolvedRfidScan)
  handleResolvedRfidScanRef.current = handleResolvedRfidScan

  const clearTenantMemoryState = useCallback(() => {
    setActiveSession(null)
    setStaleOpenSession(null)
    setSessionError(null)
    setManualCustomer(null)
    setActiveDairyDebitCard(null)
    setCustomersList([])
    setEnrolledTemplates([])
    setRateCharts({ COW: null, BUFFALO: null })
    setDairySalesRates({ COW: null, BUFFALO: null })
    setAmcEntitlement(null)
    setDirectorySyncMeta(null)
    setRateSyncStatus({ synced: false, lastSyncedAt: null, lastError: null })
    setDairyRateChartsStatus([])
    setRateGovernanceMeta(null)
    setFaceState(defaultFaceState)
    setRfidState(defaultRfidState)
    setRfidErrorReason(null)
    setRfidErrorMessage(null)
    lastAutoAppliedEsp32KeyRef.current = null
    esp32BleGatewayDriver.clearLatestFrame?.()
    esp32BleGatewayDriver.updateTrustContext?.({
      activeOrganizationId: null,
      activeCenterId: null,
      registeredDevices: [],
    })
    serverClockOffsetMsRef.current = 0
    lastObservedScheduleWindowRef.current = null
    lastSessionRefreshAtRef.current = 0
    networkWasOnlineRef.current = false
    sawDropAfterOnlineRef.current = false
  }, [])

  // 1. Long-lived Infrastructure Lifecycle Effect (network, sync engine, hardware drivers, cross-service subscriptions)
  // Runs once per mounted provider; never restarted by activeSession or scope changes.
  useEffect(() => {
    storagePersistence.requestPersistentStorage().catch(() => {})
    checkStorageQuota().catch(() => {})
    void localDB.ensureDatabaseReady().catch((err) => {
      console.warn('[HardwareContext] IndexedDB initialization warning:', err)
    })

    refreshDevices()
    refreshOfflineCount()

    syncEngine.init().catch((err) => console.warn('[HardwareContext] Sync engine initialization error:', err))
    networkManager.init()

    const unsubSync = syncEngine.subscribe((newSyncStatus) => {
      setSyncStatus(newSyncStatus)
      refreshOfflineCount()
    })

    const unsubSyncCompleted = syncEngine.subscribeSyncCompleted((summary) => {
      refreshOfflineCount()
      checkStorageQuota()
      if ((summary.provisionalReconciled ?? 0) > 0) {
        void refreshCustomersRef.current()
      }
      if (summary.succeeded > 0 || (summary.salesSynced ?? 0) > 0) {
        void refreshSessionRef.current()
      }
    })

    const unsubNetwork = networkManager.subscribeStatus((newNetStatus) => {
      if (newNetStatus === 'ONLINE') {
        networkWasOnlineRef.current = true
      } else if (networkWasOnlineRef.current) {
        sawDropAfterOnlineRef.current = true
      }
      setNetworkStatus(newNetStatus)
      setIsNetworkOnline(newNetStatus === 'ONLINE')
      refreshDevices()
    })

    const unsubNetRestoredPwa = networkManager.subscribeRestored(() => {
      void pwaService.checkForUpdates(false)
      if (sawDropAfterOnlineRef.current && bootstrappedScopeRef.current) {
        sawDropAfterOnlineRef.current = false
        void refreshSessionRef.current().catch(() => {})
      }
    })

    // Automatic shift boundary transition watcher (evaluates authoritative server-offset dairy schedule with zero idle polling)
    const evaluateShiftBoundary = () => {
      if (!getStoredOperatorAuth().token || !bootstrappedScopeRef.current) return
      if (lastObservedScheduleWindowRef.current === null || lastSessionRefreshAtRef.current === 0) return
      const mc = measurementConfigRef.current
      const tz =
        getStoredOperatorAuth().operator?.timezone ||
        serverTimeContextRef.current.timezone ||
        DEFAULT_DAIRY_TIMEZONE
      const authoritativeNow = new Date(Date.now() + serverClockOffsetMsRef.current)
      const nextSched = getShiftScheduleContext(authoritativeNow, tz, {
        morningStartHour: mc.morningShiftStartHour,
        morningEndHour: mc.morningShiftEndHour,
        eveningStartHour: mc.eveningShiftStartHour,
        eveningEndHour: mc.eveningShiftEndHour,
      })
      const nextWindowKey = `${nextSched.businessDate}|${nextSched.shift ?? 'CLOSED'}`

      if (nextWindowKey !== lastObservedScheduleWindowRef.current) {
        lastObservedScheduleWindowRef.current = nextWindowKey
        setServerTimeContext({
          ...nextSched,
          serverTime: authoritativeNow.toISOString(),
          morningShiftStartHour: nextSched.morningStartHour,
          morningShiftEndHour: nextSched.morningEndHour,
          eveningShiftStartHour: nextSched.eveningStartHour,
          eveningShiftEndHour: nextSched.eveningEndHour,
        })
        if (typeof navigator === 'undefined' || navigator.onLine) {
          void refreshSessionRef.current().catch(() => {})
        } else if (!nextSched.isCollectionOpen) {
          setActiveSession(null)
        }
      }
    }
    const shiftTimer = setInterval(evaluateShiftBoundary, 30000)
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        evaluateShiftBoundary()
      }
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility)
    }

    const handleAuthChanged = () => {
      const { token, dairyId, deviceId } = getStoredOperatorAuth()
      if (!token || !dairyId || !deviceId) {
        pendingAuthResumeRef.current = false
        bootstrappedScopeRef.current = null
        currentScopeKeyRef.current = null
        clearTenantMemoryState()
      } else {
        pendingAuthResumeRef.current = true
      }
      setStandaloneAuthTick((t) => t + 1)
    }

    window.addEventListener('dfarm:operator-auth-changed', handleAuthChanged)

    rfidReaderDriver.startKeyboardListener()
    refreshDevices()

    const unsubRfid = rfidReaderDriver.onScan((evt) => {
      handleResolvedRfidScanRef.current(evt.cardUid).catch(() => {})
    })

    const unsubScale = scaleDriver.onReading((reading) => {
      let rejectedByUnitGuard = false
      setMeasurements((prev) => {
        const expectedUnit = prev.expectedUnit ?? (measurementConfigRef.current as any)?.measurementUnit ?? null
        if (expectedUnit) {
          const compat = validateScaleUnitCompatibility(reading.unit, expectedUnit)
          if (!compat.compatible) {
            rejectedByUnitGuard = true
            return {
              ...prev,
              scaleConnected: true,
              readingsValid: false,
              validationErrors: Array.from(new Set([...prev.validationErrors, compat.message])),
            }
          }
        } else if (prev.measurementUnit && prev.measurementUnit !== reading.unit && prev.weightLiters > 0) {
          const compat = validateScaleUnitCompatibility(reading.unit, prev.measurementUnit)
          if (!compat.compatible) {
            rejectedByUnitGuard = true
            return {
              ...prev,
              scaleConnected: true,
              readingsValid: false,
              validationErrors: Array.from(new Set([...prev.validationErrors, compat.message])),
            }
          }
        }

        const merged: MilkMeasurements = {
          ...prev,
          weightLiters: reading.normalizedValue ?? reading.weight,
          measurementUnit: reading.normalizedUnit ?? reading.unit,
          scaleStable: reading.isStable,
          scaleConnected: true,
        }
        const { valid, errors } = validateMeasurementFields(
          merged,
          measurementConfigRef.current,
          rateChartsRef.current?.[merged.milkCategory] || null
        )
        merged.readingsValid = valid
        merged.validationErrors = errors
        return merged
      })
      if (!rejectedByUnitGuard) {
        setMeasurementProvenance((prev) => ({
          ...prev,
          weightSource: 'MACHINE',
          rawScaleFrame: reading.rawFrame,
          scaleDeviceId: 'WEB_SERIAL_SCALE',
        }))
        collectionStateMachine.handleScaleReading(reading.normalizedValue ?? reading.weight, reading.isStable)
      }
    })

    const unsubAnalyzer = milkAnalyzerDriver.onReading((reading) => {
      setMeasurements((prev) => {
        const merged: MilkMeasurements = {
          ...prev,
          fat: reading.fat ?? prev.fat,
          snf: reading.snf ?? prev.snf,
          clrDensity: reading.clrDensity ?? prev.clrDensity,
          temperatureCelsius: reading.temperatureCelsius ?? prev.temperatureCelsius,
          analyzerConnected: true,
        }
        const { valid, errors } = validateMeasurementFields(
          merged,
          measurementConfigRef.current,
          rateChartsRef.current?.[merged.milkCategory] || null
        )
        merged.readingsValid = valid
        merged.validationErrors = errors
        return merged
      })
      setMeasurementProvenance((prev) => ({
        ...prev,
        fatSource: reading.fat !== null ? 'MACHINE' : prev.fatSource,
        snfSource: reading.snf !== null ? 'MACHINE' : prev.snfSource,
        clrSource: reading.clrDensity !== null ? 'MACHINE' : prev.clrSource,
        rawAnalyzerFrame: reading.rawFrame,
        analyzerDeviceId: 'WEB_SERIAL_ANALYZER',
      }))
      if (reading.fat !== null && reading.snf !== null) {
        collectionStateMachine.handleAnalyzerReading(reading.fat, reading.snf, reading.clrDensity)
      }
    })

    const unsubEsp32 =
      typeof esp32BleGatewayDriver.onSnapshot === 'function'
        ? esp32BleGatewayDriver.onSnapshot((snap) => {
            setEsp32GatewayState(snap)
            setMeasurements((prev) => {
              const connected = milkAnalyzerDriver.isConnected() || snap.status === 'CONNECTED'
              if (prev.analyzerConnected === connected) return prev
              return { ...prev, analyzerConnected: connected }
            })
            refreshDevices()

            // Automatically populate verified, fresh, biologically suitable live readings
            // without requiring a manual "Use Analyzer Reading" click.
            const liveFrame = snap.latestFrame
            if (
              snap.status === 'CONNECTED' &&
              snap.trustStatus === 'VERIFIED_REGISTERED' &&
              liveFrame &&
              Date.now() - liveFrame.receivedAtMs <= 60_000
            ) {
              const suitability = evaluateEkomilkMilkCollectionSuitability(liveFrame)
              const frameKey = `${snap.bridgeDeviceId || 'ESP32_BLE'}:${liveFrame.receivedAtMs}:${liveFrame.readingSignature}`
              if (suitability.suitableForCollection && lastAutoAppliedEsp32KeyRef.current !== frameKey) {
                lastAutoAppliedEsp32KeyRef.current = frameKey
                const mc = measurementConfigRef.current
                lastAutoAppliedEsp32FlagsRef.current = {
                  frameKey,
                  snfEnabled: Boolean(mc.snfEnabled),
                  degreeEnabled: Boolean(mc.degreeEnabled),
                }
                const updates: Partial<MilkMeasurements> = { analyzerConnected: true }
                const provUpdates: Partial<MeasurementProvenanceDTO> = {
                  rawAnalyzerFrame: liveFrame.rawFrameText,
                  analyzerDeviceId: snap.bridgeDeviceId || 'ESP32_BLE',
                  manualOverride: false,
                  overrideReason: null,
                }
                if (liveFrame.channels.fat.status === 'MEASURED' && liveFrame.channels.fat.value !== null) {
                  updates.fat = liveFrame.channels.fat.value
                  provUpdates.fatSource = 'MACHINE'
                }
                if (
                  mc.snfEnabled &&
                  liveFrame.channels.snf.status === 'MEASURED' &&
                  liveFrame.channels.snf.value !== null
                ) {
                  updates.snf = liveFrame.channels.snf.value
                  provUpdates.snfSource = 'MACHINE'
                }
                if (
                  liveFrame.channels.temperature.status === 'MEASURED' &&
                  liveFrame.channels.temperature.value !== null
                ) {
                  updates.temperatureCelsius = liveFrame.channels.temperature.value
                }
                let shouldClearMachineClr = false
                if (
                  mc.degreeEnabled &&
                  liveFrame.channels.clr.status === 'MEASURED' &&
                  liveFrame.channels.clr.value !== null
                ) {
                  updates.clrDensity = liveFrame.channels.clr.value
                  provUpdates.clrSource = 'MACHINE'
                } else if (measurementProvenanceRef.current.clrSource === 'MACHINE') {
                  shouldClearMachineClr = true
                  provUpdates.clrSource = 'MANUAL'
                }
                setMeasurements((prev) => {
                  const merged = { ...prev, ...updates }
                  if (shouldClearMachineClr) {
                    merged.clrDensity = null
                  }
                  const { valid, errors } = validateMeasurementFields(
                    merged,
                    mc,
                    rateChartsRef.current?.[merged.milkCategory] || null
                  )
                  merged.readingsValid = valid
                  merged.validationErrors = errors
                  return merged
                })
                setMeasurementProvenance((prev) => ({ ...prev, ...provUpdates }))
                if (updates.fat !== undefined || updates.snf !== undefined) {
                  void collectionStateMachine.handleAnalyzerReading(
                    updates.fat ?? 0,
                    updates.snf ?? 0,
                    updates.clrDensity ?? null
                  )
                }
              }
            }
          })
        : () => {}

    return () => {
      rfidReaderDriver.stopKeyboardListener()
      unsubRfid()
      unsubScale()
      unsubAnalyzer()
      unsubEsp32()
      unsubSync()
      unsubSyncCompleted()
      unsubNetwork()
      unsubNetRestoredPwa()
      clearInterval(shiftTimer)
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility)
      }
      window.removeEventListener('dfarm:operator-auth-changed', handleAuthChanged)
      syncEngine.destroy()
      networkManager.destroy()
    }
  }, [refreshDevices, refreshOfflineCount, checkStorageQuota, clearTenantMemoryState])

  const hasAuthContext = Boolean(auth)
  const authIsLoading = auth?.isLoading ?? false
  const authIsAuthenticated = auth?.isAuthenticated ?? false
  const authOperatorDairyId = auth?.operator?.dairyId ?? null
  const authOperatorCenterId = auth?.operator?.centerId ?? null
  const authOperatorDeviceId = auth?.operator?.deviceId ?? null

  const resolvedAuthScope = useMemo(() => {
    void standaloneAuthTick
    if (hasAuthContext) {
      if (authIsLoading) {
        return {
          ready: false,
          scopeKey: null as string | null,
          dairyId: null as string | null,
          centerId: null as string | null,
          deviceId: null as string | null,
        }
      }
      if (!authIsAuthenticated || !authOperatorDairyId) {
        return {
          ready: true,
          scopeKey: null as string | null,
          dairyId: null as string | null,
          centerId: null as string | null,
          deviceId: null as string | null,
        }
      }
      const stored = getStoredOperatorAuth()
      if (!stored.token) {
        return {
          ready: true,
          scopeKey: null as string | null,
          dairyId: null as string | null,
          centerId: null as string | null,
          deviceId: null as string | null,
        }
      }
      const dId = authOperatorDairyId
      const rawCenter = authOperatorCenterId || stored.centerId
      const cId =
        rawCenter && rawCenter.trim() !== SYNTHETIC_FALLBACK_CENTER_ID ? rawCenter.trim() : null
      const devId =
        authOperatorDeviceId ||
        stored.deviceId ||
        stationCredentialStore.getCredentials().stationId ||
        'KIOSK_MAIN'
      return {
        ready: true,
        scopeKey: `${dId.trim().toLowerCase()}|${(cId || 'org_wide').toLowerCase()}|${devId.trim().toLowerCase()}`,
        dairyId: dId,
        centerId: cId,
        deviceId: devId,
      }
    }

    // Standalone fallback (when HardwareProvider is mounted without AuthProvider in tests)
    const stored = getStoredOperatorAuth()
    if (!stored.token || !stored.dairyId) {
      return {
        ready: true,
        scopeKey: null as string | null,
        dairyId: null as string | null,
        centerId: null as string | null,
        deviceId: null as string | null,
      }
    }
    const rawCenter = stored.centerId
    const cId =
      rawCenter && rawCenter.trim() !== SYNTHETIC_FALLBACK_CENTER_ID ? rawCenter.trim() : null
    const devId =
      stored.deviceId || stationCredentialStore.getCredentials().stationId || 'KIOSK_MAIN'
    return {
      ready: true,
      scopeKey: `${stored.dairyId.trim().toLowerCase()}|${(cId || 'org_wide').toLowerCase()}|${devId.trim().toLowerCase()}`,
      dairyId: stored.dairyId,
      centerId: cId,
      deviceId: devId,
    }
  }, [
    hasAuthContext,
    authIsLoading,
    authIsAuthenticated,
    authOperatorDairyId,
    authOperatorCenterId,
    authOperatorDeviceId,
    standaloneAuthTick,
  ])

  // 2. Authoritative Authenticated Scope Bootstrap Effect
  // Runs ONCE per authenticated (dairyId, centerId, deviceId) scope; deduplicates StrictMode double-effects.
  useEffect(() => {
    if (!resolvedAuthScope.ready) return

    const { scopeKey, dairyId, centerId, deviceId } = resolvedAuthScope
    currentScopeKeyRef.current = scopeKey

    if (!scopeKey || !dairyId || !deviceId) {
      bootstrappedScopeRef.current = null
      pendingAuthResumeRef.current = false
      clearTenantMemoryState()
      return
    }

    if (bootstrappedScopeRef.current === scopeKey) {
      return
    }
    bootstrappedScopeRef.current = scopeKey

    const shouldResumeAfterAuth = pendingAuthResumeRef.current
    pendingAuthResumeRef.current = false

    ;(async () => {
      try {
        const mc = measurementConfigRef.current
        const tz =
          getStoredOperatorAuth().operator?.timezone ||
          serverTimeContextRef.current.timezone ||
          DEFAULT_DAIRY_TIMEZONE
        const cachedSession = await localDB.getActiveSession(
          dairyId,
          centerId || undefined,
          deviceId,
          {
            isDairyWideAuthorized: false,
            timezone: tz,
            shiftBounds: {
              morningStartHour: mc.morningShiftStartHour,
              morningEndHour: mc.morningShiftEndHour,
              eveningStartHour: mc.eveningShiftStartHour,
              eveningEndHour: mc.eveningShiftEndHour,
            },
          }
        )
        if (currentScopeKeyRef.current !== scopeKey) return
        if (cachedSession && cachedSession.status === 'OPEN') {
          setActiveSession(cachedSession)
        }
        const queue = await localDB.getOfflineQueue()
        if (currentScopeKeyRef.current !== scopeKey) return
        setOfflineQueueCount(queue.length)
      } catch (err) {
        console.warn('[HardwareContext] Startup local hydration warning:', err)
      }
    })()

    void Promise.allSettled([
      refreshSessionRef.current(),
      refreshCustomersRef.current(dairyId, centerId || undefined),
      refreshRateChartsRef.current(dairyId, centerId || undefined),
    ])

    if (shouldResumeAfterAuth) {
      syncEngine
        .resumeAfterDeviceAuthentication()
        .then(() => refreshOfflineCount())
        .catch((err) => console.warn('[HardwareContext] Post-auth sync resume failed:', err))
    }

    // Keep ESP32 BLE trust registry strictly bound to active dairy/center.
    esp32BleGatewayDriver.updateTrustContext?.({
      activeOrganizationId: dairyId,
      activeCenterId: centerId || null,
      registeredDevices: [],
    })
    if (typeof navigator === 'undefined' || navigator.onLine) {
      devicesApi
        .listRegisteredDevices(centerId || undefined)
        .then((rows) => {
          if (currentScopeKeyRef.current !== scopeKey) return
          esp32BleGatewayDriver.updateTrustContext?.({
            activeOrganizationId: dairyId,
            activeCenterId: centerId || null,
            registeredDevices: rows.map((r) => ({
              deviceId: r.deviceId,
              organizationId: r.organizationId || dairyId,
              centerId: r.centerId,
              revoked: r.revoked,
              paired: r.paired,
              firmwareVersion: r.firmwareVersion,
            })),
          })
        })
        .catch(() => {
          // Fail closed with empty registered list when registry cannot be fetched
        })
    }
  }, [resolvedAuthScope, clearTenantMemoryState, refreshOfflineCount])

  // Safe Update Guard: Keep active milk collection, customer matching, RFID processing,
  // and unsaved Fat/SNF/CLR/Weight measurements protected from background PWA reloads.
  useEffect(() => {
    const isStateMachineActive =
      collectionWorkflowState !== 'IDLE' && collectionWorkflowState !== 'SCANNING'
    const hasUnsavedReadings =
      measurements.weightLiters > 0 ||
      measurements.fat > 0 ||
      measurements.snf > 0 ||
      measurements.clrDensity !== null
    const isRfidBusy = rfidState.status === 'READING' || rfidState.status === 'MATCHED'
    const isFaceMatchBusy =
      faceState.status === 'MATCHING_CUSTOMER' ||
      faceState.status === 'EMBEDDING_GENERATED' ||
      faceState.status === 'CUSTOMER_MATCHED'

    if (
      isStateMachineActive ||
      Boolean(activeAttempt) ||
      Boolean(manualCustomer) ||
      Boolean(activeDairyDebitCard) ||
      hasUnsavedReadings ||
      isRfidBusy ||
      isFaceMatchBusy
    ) {
      let reason = 'Milk collection in progress'
      if (isStateMachineActive) {
        reason = `Active collection (${collectionWorkflowState.replace(/_/g, ' ').toLowerCase()})`
      } else if (activeDairyDebitCard) {
        reason = 'Dairy milk debit RFID collection active'
      } else if (manualCustomer) {
        reason = `Customer ${manualCustomer.fullName} loaded at counter`
      } else if (isRfidBusy) {
        reason = 'RFID card processing active'
      } else if (isFaceMatchBusy) {
        reason = 'Face biometric verification active'
      } else if (hasUnsavedReadings) {
        reason = 'Unsaved milk weight/quality measurements entered'
      }
      pwaService.beginCriticalOperation('active-collection-flow', reason)
    } else {
      pwaService.endCriticalOperation('active-collection-flow')
    }
  }, [
    collectionWorkflowState,
    activeAttempt,
    manualCustomer,
    activeDairyDebitCard,
    rfidState.status,
    faceState.status,
    measurements.weightLiters,
    measurements.fat,
    measurements.snf,
    measurements.clrDensity,
  ])

  useEffect(() => {
    return () => {
      pwaService.endCriticalOperation('active-collection-flow')
    }
  }, [])

  const selectManualCustomer = (customer: CustomerIdentity) => {
    setActiveDairyDebitCard(null)
    setRfidErrorReason(null)
    setRfidErrorMessage(null)
    startCollectionAttempt(customer, 'MANUAL_SEARCH')
  }

  const resetFaceState = () => {
    setFaceState((prev) => ({
      ...defaultFaceState,
      modelLoaded: prev.modelLoaded,
    }))
  }

  const scanRfidDetailed = handleResolvedRfidScan

  const simulateRfidScan = async (cardUid: string): Promise<CustomerIdentity | null> => {
    const res = await handleResolvedRfidScan(cardUid)
    return res.kind === 'FARMER_MATCH' ? (res.customer || null) : null
  }

  const resetRfidState = () => {
    setRfidErrorReason(null)
    setRfidErrorMessage(null)
    setRfidState(defaultRfidState)
  }

  const clearDairyDebitMode = useCallback(() => {
    setActiveDairyDebitCard(null)
    setRfidErrorReason(null)
    setRfidErrorMessage(null)
    setRfidState(defaultRfidState)
  }, [])

  const updateMeasurements = (
    updates: Partial<MilkMeasurements>,
    provenanceUpdates?: Partial<MeasurementProvenanceDTO>
  ) => {
    setMeasurements((prev) => {
      const merged = { ...prev, ...updates }
      const { valid, errors } = validateMeasurementFields(
        merged,
        measurementConfigRef.current,
        rateChartsRef.current?.[merged.milkCategory] || null
      )
      merged.readingsValid = valid
      merged.validationErrors = errors

      if (updates.fat !== undefined || updates.snf !== undefined) {
        collectionStateMachine.handleAnalyzerReading(
          updates.fat ?? merged.fat,
          updates.snf ?? merged.snf,
          updates.clrDensity ?? merged.clrDensity
        )
      }
      if (updates.weightLiters !== undefined) {
        collectionStateMachine.handleScaleReading(
          updates.weightLiters,
          updates.scaleStable ?? merged.scaleStable
        )
      }

      return merged
    })

    if (provenanceUpdates) {
      setMeasurementProvenance((prev) => ({ ...prev, ...provenanceUpdates }))
    } else {
      setMeasurementProvenance((prev) => ({
        ...prev,
        weightSource: updates.weightLiters !== undefined ? 'MANUAL' : prev.weightSource,
        fatSource: updates.fat !== undefined ? 'MANUAL' : prev.fatSource,
        snfSource: updates.snf !== undefined ? 'MANUAL' : prev.snfSource,
        clrSource: updates.clrDensity !== undefined ? 'MANUAL' : prev.clrSource,
      }))
    }
  }

  const tareScale = () => {
    setMeasurements((prev) => ({
      ...prev,
      weightLiters: 0.0,
      scaleStable: true,
    }))
  }

  const resetIntakeCycle = () => {
    setManualCustomer(null)
    setActiveDairyDebitCard(null)
    resetFaceState()
    resetRfidState()
    milkAnalyzerDriver.clearLastReading()
    lastAutoAppliedEsp32KeyRef.current = null
    esp32BleGatewayDriver.clearLatestFrame?.()
    voiceAnnouncer.resetAnnouncer()
    collectionStateMachine.cancelCollection('Cycle reset')
    const anyAnalyzerConnected =
      milkAnalyzerDriver.isConnected() || esp32BleGatewayDriver.getSnapshot?.()?.status === 'CONNECTED'
    setMeasurementProvenance({
      ...defaultProvenance,
      weightSource: scaleDriver.isConnected() ? 'MACHINE' : 'MANUAL',
      fatSource: anyAnalyzerConnected ? 'MACHINE' : 'MANUAL',
      snfSource: anyAnalyzerConnected ? 'MACHINE' : 'MANUAL',
      clrSource: anyAnalyzerConnected ? 'MACHINE' : 'MANUAL',
    })
    setMeasurements({
      ...defaultMeasurements,
      analyzerConnected: anyAnalyzerConnected,
      scaleConnected: scaleDriver.isConnected(),
    })
  }

  const startCollectionAttempt = useCallback(
    (
      customer: CustomerIdentity,
      method: 'FACE_YUNET_SFACE' | 'RFID_TAG' | 'MANUAL_SEARCH' = 'FACE_YUNET_SFACE'
    ) => {
      setActiveDairyDebitCard(null)
      lastAutoAppliedEsp32KeyRef.current = null
      esp32BleGatewayDriver.clearLatestFrame?.()
      const res = collectionStateMachine.matchCustomer(customer, method)
      if (res.success) {
        if (method === 'FACE_YUNET_SFACE') {
          setFaceState((prev) => ({
            ...prev,
            status: 'CUSTOMER_MATCHED',
            matchedCustomer: customer,
          }))
        } else if (method === 'RFID_TAG') {
          setRfidState((prev) => ({
            ...prev,
            status: 'MATCHED',
            matchedCustomer: customer,
          }))
        } else {
          setManualCustomer(customer)
        }
        // Clear previous customer's analyzer readings so stale values never leak into this attempt.
        setMeasurementProvenance((prev) => ({
          ...prev,
          fatSource: 'MANUAL',
          snfSource: 'MANUAL',
          clrSource: 'MANUAL',
          manualOverride: false,
          overrideReason: null,
          rawAnalyzerFrame: null,
          analyzerDeviceId: null,
        }))
        setMeasurements((prev) => {
          const cleared: MilkMeasurements = {
            ...prev,
            milkCategory: customer.preferredCategory,
            fat: 0,
            snf: 0,
            clrDensity: null,
            temperatureCelsius: null,
          }
          const { valid, errors } = validateMeasurementFields(
            cleared,
            measurementConfigRef.current,
            rateChartsRef.current?.[cleared.milkCategory] || null
          )
          cleared.readingsValid = valid
          cleared.validationErrors = errors
          return cleared
        })
      }
      return res
    },
    []
  )

  const commitCollectionAttempt = useCallback((txn: CollectionTransaction) => {
    return collectionStateMachine.commitTransaction(txn)
  }, [])

  const cancelCollectionAttempt = useCallback((reason?: string) => {
    collectionStateMachine.cancelCollection(reason)
    resetIntakeCycle()
  }, [])

  const handleFacePresence = useCallback((facesCount: number) => {
    return collectionStateMachine.handleFacePresence(facesCount)
  }, [])

  const registerProvisionalCustomerOffline = useCallback(
    async (input: {
      fullName: string
      mobileNumber: string
      village: string
      permittedCategories: MilkCategory[]
      rfidCardUid?: string
      faceEmbedding?: number[] | null
      faceQualityScore?: number | null
      faceConsentAccepted: boolean
      faceModelVersion?: string | null
      bankAccountHolderName?: string | null
      bankName?: string | null
      bankIfscCode?: string | null
      bankAccountNumber?: string | null
      bankConsentAccepted?: boolean
      startCollectionImmediately?: boolean
    }): Promise<CustomerIdentity> => {
      const { dairyId, centerId } = getStoredOperatorAuth()
      const effectiveDairyId = dairyId || activeSession?.dairyId
      const effectiveCenterId = centerId || activeSession?.centerId
      if (!effectiveDairyId || !effectiveCenterId) {
        throw new Error('Dairy and collection center context are required before registering a provisional customer.')
      }

      const provisionalClientUuid = crypto.randomUUID()
      const cleanMobile = input.mobileNumber.replace(/\D/g, '').slice(-10)
      if (cleanMobile.length !== 10) {
        throw new Error('Enter a valid 10-digit mobile number.')
      }
      const e164Mobile = `+91${cleanMobile}`
      const normalizedRfid = input.rfidCardUid ? normalizeRfidUid(input.rfidCardUid) : null
      const nowIso = new Date().toISOString()

      const hasValidEmbedding =
        input.faceConsentAccepted &&
        Array.isArray(input.faceEmbedding) &&
        input.faceEmbedding.length === 128 &&
        input.faceEmbedding.every((v) => Number.isFinite(v))

      // Encrypt beneficiary bank account number cleanly via non-extractable WebCrypto AES-GCM key
      let bankAccountNumberEncrypted: string | null = null
      let bankAccountMask: string | null = null
      const rawBankAcct = input.bankAccountNumber?.trim() || ''
      if (rawBankAcct) {
        if (!/^[0-9]{9,18}$/.test(rawBankAcct) || /^0+$/.test(rawBankAcct)) {
          throw new Error('Bank account number must be 9-18 numeric digits (non-zero).')
        }
        const cleanIfsc = (input.bankIfscCode || '').trim().toUpperCase()
        if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
          throw new Error('Valid 11-character IFSC code is required (e.g. SBIN0001234).')
        }
        if (!input.bankConsentAccepted) {
          throw new Error('Beneficiary bank details consent must be confirmed.')
        }
        bankAccountNumberEncrypted = await biometricKeystore.encryptSensitiveText({
          text: rawBankAcct,
          dairyId: effectiveDairyId,
          centerId: effectiveCenterId,
          customerId: provisionalClientUuid,
        })
        bankAccountMask = `XXXX-XXXX-${rawBankAcct.slice(-4)}`
      }

      const record: ProvisionalCustomerLocalRecord = {
        provisionalClientUuid,
        idempotencyKey: `PROV-REG-${provisionalClientUuid}`,
        dairyId: effectiveDairyId,
        centerId: effectiveCenterId,
        fullName: input.fullName.trim(),
        mobileNumber: e164Mobile,
        normalizedMobile: e164Mobile,
        village: input.village.trim() || 'Local Center',
        permittedCategories: input.permittedCategories.length > 0 ? input.permittedCategories : ['COW'],
        preferredCategory: input.permittedCategories[0] || 'COW',
        rfidCardUid: normalizedRfid,
        faceEmbedding: hasValidEmbedding ? input.faceEmbedding! : null,
        faceQualityScore: hasValidEmbedding ? (input.faceQualityScore ?? null) : null,
        faceConsentAccepted: Boolean(input.faceConsentAccepted),
        faceConsentCapturedAt: hasValidEmbedding ? nowIso : null,
        faceModelVersion: hasValidEmbedding ? (input.faceModelVersion || 'sface_int8_2021dec') : null,
        bankAccountHolderName: rawBankAcct ? (input.bankAccountHolderName?.trim() || input.fullName.trim()) : null,
        bankName: rawBankAcct ? (input.bankName?.trim() || null) : null,
        bankIfscCode: rawBankAcct ? (input.bankIfscCode?.trim().toUpperCase() || null) : null,
        bankAccountNumberEncrypted,
        bankAccountMask,
        bankConsentAccepted: Boolean(rawBankAcct && input.bankConsentAccepted),
        reconciliationStatus: 'PENDING_SERVER_RECONCILIATION',
        approvalStatus: null,
        resolvedCustomerId: null,
        resolvedFarmerCode: null,
        conflictReason: null,
        deviceId: activeSession?.deviceId || getStoredOperatorAuth().deviceId || 'KIOSK_MAIN',
        createdAt: nowIso,
        updatedAt: nowIso,
      }

      pwaService.beginCriticalOperation('provisional-save', 'Saving provisional customer locally')
      try {
        await localDB.savePendingRegistration(record)
        await hydrateLocalOfflineCaches(effectiveDairyId, effectiveCenterId)
      } finally {
        pwaService.endCriticalOperation('provisional-save')
      }

      const provisionalIdentity: CustomerIdentity = {
        id: provisionalClientUuid,
        customerCode: `PROV-${provisionalClientUuid.slice(0, 6).toUpperCase()}`,
        farmerCode: `PROV-${provisionalClientUuid.slice(0, 6).toUpperCase()}`,
        fullName: record.fullName,
        mobileNumber: record.mobileNumber,
        village: record.village,
        preferredCategory: record.preferredCategory,
        permittedCategories: record.permittedCategories,
        dairyId: effectiveDairyId,
        centerId: effectiveCenterId,
        status: 'PENDING_SERVER_RECONCILIATION',
        registrationStatus: 'PENDING_SERVER_RECONCILIATION',
        isProvisional: true,
        provisionalClientUuid,
        balanceDue: 0,
        rfidCardUid: normalizedRfid || undefined,
      }

      if (input.startCollectionImmediately) {
        startCollectionAttempt(provisionalIdentity, 'MANUAL_SEARCH')
      }

      return provisionalIdentity
    },
    [activeSession?.dairyId, activeSession?.centerId, activeSession?.deviceId, hydrateLocalOfflineCaches, startCollectionAttempt]
  )

  const connectScale = async (baudRate = 4800): Promise<boolean> => {
    const success = await scaleDriver.connect(baudRate)
    if (success) {
      setMeasurements((prev) => ({ ...prev, scaleConnected: true }))
    }
    await refreshDevices()
    return success
  }

  const disconnectScale = async (): Promise<void> => {
    await scaleDriver.disconnect()
    setMeasurements((prev) => ({ ...prev, scaleConnected: false }))
    await refreshDevices()
  }

  const connectAnalyzer = async (
    baudRate?: number | null,
    modelTarget?: AnalyzerModelTarget
  ): Promise<boolean> => {
    const success = await milkAnalyzerDriver.connect(baudRate, modelTarget)
    if (success) {
      setMeasurements((prev) => ({ ...prev, analyzerConnected: true }))
    }
    await refreshDevices()
    return success
  }

  const disconnectAnalyzer = async (): Promise<void> => {
    await milkAnalyzerDriver.disconnect()
    const esp32Connected = esp32BleGatewayDriver.getSnapshot?.()?.status === 'CONNECTED'
    setMeasurements((prev) => ({ ...prev, analyzerConnected: Boolean(esp32Connected) }))
    await refreshDevices()
  }

  const refreshEsp32TrustRegistry = useCallback(async (): Promise<void> => {
    const { dairyId, centerId } = getStoredOperatorAuth()
    const cleanCenter =
      centerId && centerId.trim() !== SYNTHETIC_FALLBACK_CENTER_ID ? centerId.trim() : null
    if (!dairyId) return
    try {
      const rows = await devicesApi.listRegisteredDevices(cleanCenter)
      esp32BleGatewayDriver.updateTrustContext?.({
        activeOrganizationId: dairyId,
        activeCenterId: cleanCenter,
        registeredDevices: rows.map((r) => ({
          deviceId: r.deviceId,
          organizationId: r.organizationId || dairyId,
          centerId: r.centerId,
          revoked: r.revoked,
          paired: r.paired,
          firmwareVersion: r.firmwareVersion,
        })),
      })
    } catch {
      // Retain fail-closed trust state when registry request fails
    }
  }, [])

  const connectEsp32Analyzer = async (): Promise<boolean> => {
    // Invoke navigator.bluetooth.requestDevice() directly inside the click gesture;
    // never await a network request beforehand (expires Chrome user activation and
    // blocks the BLE picker when Render resets/sleeps).
    void refreshEsp32TrustRegistry()
    const ok = await esp32BleGatewayDriver.connect()
    await refreshDevices()
    if (ok) {
      void refreshEsp32TrustRegistry()
    }
    return ok
  }

  const disconnectEsp32Analyzer = async (): Promise<void> => {
    lastAutoAppliedEsp32KeyRef.current = null
    await esp32BleGatewayDriver.disconnect()
    const serialConnected = milkAnalyzerDriver.isConnected()
    setMeasurements((prev) => ({ ...prev, analyzerConnected: serialConnected }))
    await refreshDevices()
  }

  const sendEsp32KeypadCommand = useCallback(
    async (key: EkomilkKeypadKey): Promise<EkomilkKeypadCommandResult> => {
      return esp32BleGatewayDriver.sendKeypadCommand(key)
    },
    []
  )

  const applyEsp32AnalyzerReading = useCallback((): { applied: boolean; reason?: string } => {
    const snap = esp32BleGatewayDriver.getSnapshot?.()
    if (!snap) return { applied: false, reason: 'ESP32 BLE gateway unavailable.' }
    const freshFrame = esp32BleGatewayDriver.getFreshFrame?.(60_000)
    if (!freshFrame) {
      if (snap.diagnosticPreview) {
        return {
          applied: false,
          reason: `Device ${snap.diagnosticPreview.bridgeDeviceId} is ${snap.diagnosticPreview.trustStatus}. Register and pair it for this dairy center before applying readings.`,
        }
      }
      return {
        applied: false,
        reason: 'No fresh verified analyzer reading received in the last 60 seconds.',
      }
    }
    const suitability = evaluateEkomilkMilkCollectionSuitability(freshFrame)
    if (!suitability.suitableForCollection) {
      return {
        applied: false,
        reason: `Diagnostic sample blocked for normal milk collection: ${suitability.reasons.join(' ')}`,
      }
    }
    const mc = measurementConfigRef.current
    const updates: Partial<MilkMeasurements> = {
      analyzerConnected: true,
    }
    const provUpdates: Partial<MeasurementProvenanceDTO> = {
      rawAnalyzerFrame: freshFrame.rawFrameText,
      analyzerDeviceId: snap.bridgeDeviceId || 'ESP32_BLE',
      manualOverride: false,
      overrideReason: null,
    }
    if (freshFrame.channels.fat.status === 'MEASURED' && freshFrame.channels.fat.value !== null) {
      updates.fat = freshFrame.channels.fat.value
      provUpdates.fatSource = 'MACHINE'
    }
    if (
      mc.snfEnabled &&
      freshFrame.channels.snf.status === 'MEASURED' &&
      freshFrame.channels.snf.value !== null
    ) {
      updates.snf = freshFrame.channels.snf.value
      provUpdates.snfSource = 'MACHINE'
    }
    if (
      mc.degreeEnabled &&
      freshFrame.channels.clr.status === 'MEASURED' &&
      freshFrame.channels.clr.value !== null
    ) {
      updates.clrDensity = freshFrame.channels.clr.value
      provUpdates.clrSource = 'MACHINE'
    }
    if (
      freshFrame.channels.temperature.status === 'MEASURED' &&
      freshFrame.channels.temperature.value !== null
    ) {
      updates.temperatureCelsius = freshFrame.channels.temperature.value
    }
    updateMeasurements(updates, provUpdates)
    return { applied: true }
  }, [])

  const connectRfidSerial = async (baudRate = 9600): Promise<boolean> => {
    const ok = await rfidReaderDriver.connectSerial(baudRate)
    await refreshDevices()
    return ok
  }

  const disconnectRfidSerial = async (): Promise<void> => {
    await rfidReaderDriver.disconnectSerial()
    await refreshDevices()
  }

  const printReceipt = async (txn: CollectionTransaction, options: any = {}): Promise<boolean> => {
    const { dairyCode } = getStoredOperatorAuth()
    const mergedOpts = {
      dairyName: dairyCode ? `DFarm - ${dairyCode}` : 'DFarm Dairy Cooperative',
      centerName: 'Collection Center',
      ...options,
    }
    return thermalPrinterDriver.printToSerial(txn, mergedOpts)
  }

  const syncCustomerBalanceLocal = useCallback((customerId: string, newBalance: number) => {
    setCustomersList((prev) =>
      prev.map((c) => (c.id === customerId ? { ...c, balanceDue: newBalance } : c))
    )
    setManualCustomer((prev) =>
      prev && prev.id === customerId ? { ...prev, balanceDue: newBalance } : prev
    )
  }, [])

  return (
    <HardwareContext.Provider
      value={{
        devices,
        activeSession,
        staleOpenSession,
        sessionError,
        faceState,
        rfidState,
        rfidErrorReason,
        rfidErrorMessage,
        activeDairyDebitCard,
        clearDairyDebitMode,
        measurements,
        measurementProvenance,
        setMeasurementProvenance,
        offlineQueueCount,
        isNetworkOnline,
        hasIdentityConflict,
        manualCustomer,
        setManualCustomer,
        customersList,
        customersMap,
        enrolledTemplates,
        collectionWorkflowState,
        activeAttempt,
        isRecognitionLocked,
        isWaitingForFaceClear,
        handleFacePresence,
        startCollectionAttempt,
        commitCollectionAttempt,
        cancelCollectionAttempt,
        setNetworkOnline: (online: boolean) => {
          networkManager.setSimulatedOffline(!online)
        },
        refreshDevices,
        refreshSession,
        openSession,
        closeSession,
        reopenSession,
        refreshOfflineCount,
        refreshCustomersAndTemplates,
        updateFaceState,
        selectManualCustomer,
        resetFaceState,
        scanRfidDetailed,
        simulateRfidScan,
        resetRfidState,
        updateMeasurements,
        tareScale,
        resetIntakeCycle,
        connectScale,
        disconnectScale,
        connectAnalyzer,
        disconnectAnalyzer,
        esp32GatewayState,
        connectEsp32Analyzer,
        disconnectEsp32Analyzer,
        refreshEsp32TrustRegistry,
        applyEsp32AnalyzerReading,
        sendEsp32KeypadCommand,
        connectRfidSerial,
        disconnectRfidSerial,
        rateCharts,
        measurementConfig,
        dairySalesRates,
        snfFormula,
        amcEntitlement,
        directorySyncMeta,
        rateSyncStatus,
        dairyRateChartsStatus,
        rateGovernanceMeta,
        serverTimeContext,
        storageQuota,
        refreshRateCharts,
        syncCustomerBalanceLocal,
        checkStorageQuota,
        printReceipt,
        registerProvisionalCustomerOffline,
        syncStatus,
        networkStatus,
        triggerSync,
      }}
    >
      {children}
    </HardwareContext.Provider>
  )
}

export const useHardware = () => {
  const context = useContext(HardwareContext)
  if (!context) {
    throw new Error('useHardware must be used within a HardwareProvider')
  }
  return context
}
