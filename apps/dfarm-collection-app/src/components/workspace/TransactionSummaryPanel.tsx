import React, { useState } from 'react'
import type { CustomerIdentity, DairyMilkSaleQueueItem, MilkCategory, CollectionTransaction } from '@/types'
import { DEFAULT_DAIRY_TIMEZONE, formatDateInTimeZone } from '@dfarm/shared-types'
import { useHardware } from '@/context/HardwareContext'
import { useAuth } from '@/context/AuthContext'
import { ratesApi, salesApi } from '@/api/client'
import { localDB } from '@/services/local-storage'
import { networkManager } from '@/services/network-manager'
import { pwaService } from '@/services/pwa-service'
import { collectionStateMachine } from '@/services/CollectionStateMachine'
import { storagePersistence } from '@/services/storage-persistence'
import { roundHalfUp } from '@/utils/rounding'
import { ClayCard, ClayBadge, ClayButton } from '@/components/ui'
import { OpenSessionModal } from '@/pages/sessions/OpenSessionModal'
import { MilkCategoryToggle } from './MilkCategoryToggle'
import { SaveTransactionButton } from './SaveTransactionButton'
import { Calculator, ArrowRight, Wallet, Check, AlertCircle, RefreshCw, Play, BarChart3, XCircle } from 'lucide-react'

interface TransactionSummaryPanelProps {
  customer: CustomerIdentity | null
  identificationMethod?: string | null
  onTransactionSaved: () => void
}

export const TransactionSummaryPanel: React.FC<TransactionSummaryPanelProps> = ({
  customer,
  identificationMethod,
  onTransactionSaved,
}) => {
  const {
    activeSession,
    staleOpenSession,
    sessionError,
    measurements,
    measurementProvenance,
    updateMeasurements,
    isNetworkOnline,
    refreshSession,
    openSession,
    closeSession,
    reopenSession,
    refreshOfflineCount,
    resetIntakeCycle,
    printReceipt,
    commitCollectionAttempt,
    rateCharts,
    measurementConfig,
    dairySalesRates,
    activeDairyDebitCard,
    clearDairyDebitMode,
    amcEntitlement,
    serverTimeContext,
    rateSyncStatus,
    refreshRateCharts,
    storageQuota,
    triggerSync,
  } = useHardware()

  const { operator } = useAuth()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isOpeningSession, setIsOpeningSession] = useState(false)
  const [isClosingStaleSession, setIsClosingStaleSession] = useState(false)
  const [isOpenModalOpen, setIsOpenModalOpen] = useState(false)
  const [sessionOpenError, setSessionOpenError] = useState<string | null>(null)
  const [isReopening, setIsReopening] = useState(false)
  const [isRefreshingRates, setIsRefreshingRates] = useState(false)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [saleError, setSaleError] = useState<string | null>(null)
  const resetTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)

  React.useEffect(() => {
    return () => {
      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current)
        resetTimerRef.current = null
      }
      pwaService.endCriticalOperation('milk-receipt-hold')
    }
  }, [])

  const handleQuickOpenSession = async () => {
    setIsOpeningSession(true)
    setSessionOpenError(null)
    try {
      await openSession({
        shift: serverTimeContext?.shift,
        businessDate: serverTimeContext?.businessDate,
      })
      await refreshSession()
    } catch (err: any) {
      setSessionOpenError(err?.message || 'Failed to open shift session.')
    } finally {
      setIsOpeningSession(false)
    }
  }

  const handleCloseStaleSession = async () => {
    if (!staleOpenSession?.staleSessionCode) return
    setIsClosingStaleSession(true)
    setSessionOpenError(null)
    try {
      await closeSession(staleOpenSession.staleSessionCode)
      await refreshSession()
    } catch (err: any) {
      setSessionOpenError(err?.message || `Failed to close session ${staleOpenSession.staleSessionCode}.`)
    } finally {
      setIsClosingStaleSession(false)
    }
  }

  const handleReopen = async () => {
    if (!activeSession?.sessionCode) return
    setIsReopening(true)
    try {
      await reopenSession(activeSession.sessionCode)
      await refreshSession()
    } catch (err: any) {
      alert(`Reopen failed: ${err.message}`)
    } finally {
      setIsReopening(false)
    }
  }

  const handleRefreshRates = async () => {
    setIsRefreshingRates(true)
    try {
      await refreshRateCharts()
    } finally {
      setIsRefreshingRates(false)
    }
  }

  const isDairyDebitMode = Boolean(activeDairyDebitCard)

  // Separate Rate Evaluation: Farmer Intake Chart vs Dairy Milk Sales Rate
  const activeRateChart = rateCharts?.[measurements.milkCategory] || null
  const activeSalesRate = dairySalesRates?.[measurements.milkCategory] || null

  const effectiveSnfInput =
    measurementConfig.snfEnabled && measurements.snf > 0 ? measurements.snf : null
  const effectiveDegreeInput =
    measurementConfig.degreeEnabled && measurements.clrDensity !== null && measurements.clrDensity > 0
      ? measurements.clrDensity
      : null

  const rateCalc = !isDairyDebitMode
    ? ratesApi.calculateRate(
        measurements.milkCategory,
        measurements.fat,
        effectiveSnfInput,
        activeRateChart,
        {
          weightLiters: measurements.weightLiters,
          degreeValue: effectiveDegreeInput,
          measurementConfig,
        }
      )
    : {
        isValid: Boolean(activeSalesRate),
        ratePerLiter: (() => {
          if (!activeSalesRate) return 0
          if (activeSalesRate.pricingMode === 'QUALITY_FORMULA') {
            return roundHalfUp(
              Math.max(
                1,
                activeSalesRate.ratePerLiter +
                  measurements.fat * (activeSalesRate.fatFactor || 0) +
                  (effectiveSnfInput || 0) * (activeSalesRate.snfFactor || 0)
              ),
              2
            )
          }
          return roundHalfUp(activeSalesRate.ratePerLiter, 2)
        })(),
        totalAmount: undefined,
        version: activeSalesRate?.versionNumber || 0,
        snapshot: null,
        error: activeSalesRate
          ? undefined
          : `Dairy Milk Sales Rate not configured for ${measurements.milkCategory}. Ask Dairy Admin to configure Sales Rates.`,
      }

  const ratePerLiter = rateCalc.ratePerLiter
  const version = rateCalc.version

  const isFinancialInputsFinite =
    Number.isFinite(measurements.weightLiters) &&
    Number.isFinite(measurements.fat) &&
    (effectiveSnfInput === null || Number.isFinite(effectiveSnfInput)) &&
    Number.isFinite(ratePerLiter)

  const totalAmount =
    typeof rateCalc.totalAmount === 'number' && rateCalc.totalAmount > 0 && isFinancialInputsFinite
      ? rateCalc.totalAmount
      : isFinancialInputsFinite && measurements.weightLiters > 0 && ratePerLiter > 0
        ? roundHalfUp(ratePerLiter * measurements.weightLiters, 2)
        : 0

  // Validation Gate Lock Conditions
  let canSubmit = true
  let lockReason: string | null = null

  const amcBlocked =
    amcEntitlement?.collectionAccess === 'BLOCKED' ||
    amcEntitlement?.collectionAccess === 'READ_ONLY'

  if (amcBlocked) {
    canSubmit = false
    lockReason =
      amcEntitlement?.warningBanner ||
      'Collection operations are paused under current AMC subscription policy.'
  } else if (!isFinancialInputsFinite) {
    canSubmit = false
    lockReason = 'Measurement readings contain invalid non-finite values.'
  } else if (!activeSession) {
    canSubmit = false
    lockReason = 'No active shift session. Open a shift session to record collections.'
  } else if (activeSession.status === 'CLOSED') {
    canSubmit = false
    lockReason = 'Current shift session is CLOSED. Reopen shift session first.'
  } else if (isDairyDebitMode) {
    if (!activeSalesRate || !rateCalc.isValid) {
      canSubmit = false
      lockReason = rateCalc.error || `Dairy Sales Rate unavailable for ${measurements.milkCategory}.`
    } else if (measurements.weightLiters <= 0) {
      canSubmit = false
      lockReason = 'Enter milk quantity (> 0.00 L) for dairy sale debit.'
    } else if (
      activeDairyDebitCard?.maxDailyLiters &&
      measurements.weightLiters > activeDairyDebitCard.maxDailyLiters
    ) {
      canSubmit = false
      lockReason = `Requested ${measurements.weightLiters.toFixed(2)}L exceeds card daily limit (${activeDairyDebitCard.maxDailyLiters}L).`
    } else if (measurements.scaleConnected && !measurements.scaleStable) {
      canSubmit = false
      lockReason = 'Weighing scale is stabilizing.'
    }
  } else {
    if (!activeRateChart) {
      canSubmit = false
      lockReason = `No active rate chart synced for ${measurements.milkCategory}. Connect to internet to download rate charts.`
    } else if (!rateCalc.isValid) {
      canSubmit = false
      lockReason = rateCalc.error || `Invalid rate for ${measurements.milkCategory} Fat ${measurements.fat}% / SNF ${measurements.snf}%.`
    } else if (!customer) {
      canSubmit = false
      lockReason = 'Identify farmer via Face Camera, RFID, or Manual Lookup first.'
    } else if (customer.status === 'SUSPENDED' || customer.status === 'INACTIVE') {
      canSubmit = false
      lockReason = `Farmer ${customer.fullName} is ${customer.status} and cannot deliver milk.`
    } else if (measurements.weightLiters <= 0) {
      canSubmit = false
      lockReason = 'Milk intake volume must be greater than 0.00 Liters.'
    } else if (measurements.scaleConnected && !measurements.scaleStable) {
      canSubmit = false
      lockReason = 'Weighing scale is stabilizing. Please wait for stability lock.'
    } else if (measurements.fat < (measurementConfig.fatMin ?? 2.0) || measurements.fat > (measurementConfig.fatMax ?? 15.0)) {
      canSubmit = false
      lockReason = `Milk Fat % is out of valid bounds (${measurementConfig.fatMin ?? 2.0}% - ${measurementConfig.fatMax ?? 15.0}%).`
    } else if (
      measurementConfig.snfEnabled &&
      measurementConfig.snfRequired &&
      (effectiveSnfInput === null ||
        effectiveSnfInput < (measurementConfig.snfMin ?? 6.0) ||
        effectiveSnfInput > (measurementConfig.snfMax ?? 12.0))
    ) {
      canSubmit = false
      lockReason = `Milk SNF % is out of valid bounds (${measurementConfig.snfMin ?? 6.0}% - ${measurementConfig.snfMax ?? 12.0}%).`
    } else if (
      measurementConfig.degreeEnabled &&
      measurementConfig.degreeRequired &&
      (effectiveDegreeInput === null ||
        effectiveDegreeInput < (measurementConfig.degreeMin ?? 15) ||
        effectiveDegreeInput > (measurementConfig.degreeMax ?? 45))
    ) {
      canSubmit = false
      lockReason = `Degree (CLR) reading is required (${measurementConfig.degreeMin ?? 15} - ${measurementConfig.degreeMax ?? 45} CLR).`
    } else if (storageQuota?.isCritical) {
      canSubmit = false
      lockReason = 'Storage quota critical (>85%). Connect to internet to sync and free disk space.'
    }
  }

  const handleCategorySelect = (category: MilkCategory) => {
    updateMeasurements({ milkCategory: category })
  }

  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        if (canSubmit && !isSubmitting) {
          e.preventDefault()
          handleSubmit()
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [canSubmit, isSubmitting])

  const handleSubmit = async () => {
    if (!canSubmit || isSubmitting) return

    if (
      !Number.isFinite(measurements.weightLiters) ||
      measurements.weightLiters <= 0 ||
      !Number.isFinite(ratePerLiter) ||
      ratePerLiter <= 0 ||
      !Number.isFinite(totalAmount) ||
      totalAmount <= 0
    ) {
      alert('Cannot save transaction: quantity or rate is non-positive.')
      return
    }

    setIsSubmitting(true)
    setSaleError(null)
    pwaService.beginCriticalOperation('milk-save', 'Saving milk transaction')
    try {
      const tz = activeSession?.timezone || serverTimeContext.timezone || DEFAULT_DAIRY_TIMEZONE
      const nowIso = new Date().toISOString()
      const businessDate = activeSession?.date || formatDateInTimeZone(new Date(), tz)
      const shift = (activeSession?.shift || serverTimeContext.shift || 'MORNING') as any

      // BRANCH A: SPECIAL DAIRY MILK DEBIT RFID SALE
      if (isDairyDebitMode && activeDairyDebitCard) {
        const clientSaleUuid = crypto.randomUUID()
        const idempotencyKey = `DAIRY-SALE-${clientSaleUuid}`
        const saleQueueItem: DairyMilkSaleQueueItem = {
          idempotencyKey,
          clientSaleUuid,
          dairyId: activeDairyDebitCard.dairyId || operator?.dairyId || activeSession?.dairyId || '',
          centerId: activeSession?.centerId || operator?.centerId || '',
          sessionId: activeSession?.id || null,
          cardUid: activeDairyDebitCard.cardUid,
          cardId: activeDairyDebitCard.cardId,
          issuedLabel: activeDairyDebitCard.issuedLabel,
          holderName: activeDairyDebitCard.holderName || null,
          linkedCustomerId: activeDairyDebitCard.linkedCustomerId || null,
          milkCategory: measurements.milkCategory,
          quantityLiters: measurements.weightLiters,
          fatPercentage: measurements.fat > 0 ? measurements.fat : null,
          snfPercentage: measurements.snf > 0 ? measurements.snf : null,
          clrDensity: measurements.clrDensity,
          appliedRatePerLiter: ratePerLiter,
          totalAmount,
          businessDate,
          shift,
          deviceCapturedAt: nowIso,
          deviceId: activeSession?.deviceId || operator?.deviceId || 'KIOSK_MAIN',
          operatorName: operator?.fullName || 'Operator',
          provenance: measurementProvenance,
          status: 'PENDING',
          retryCount: 0,
          createdAt: nowIso,
        }

        if (networkManager.isOnline()) {
          try {
            const serverSale = await salesApi.recordSale({
              idempotencyKey,
              clientSaleUuid,
              centerId: saleQueueItem.centerId || undefined,
              sessionId: saleQueueItem.sessionId,
              cardUid: saleQueueItem.cardUid,
              milkCategory: saleQueueItem.milkCategory,
              quantityLiters: saleQueueItem.quantityLiters,
              fatPercentage: saleQueueItem.fatPercentage,
              snfPercentage: saleQueueItem.snfPercentage,
              clrDensity: saleQueueItem.clrDensity,
              appliedRatePerLiter: saleQueueItem.appliedRatePerLiter,
              totalAmount: saleQueueItem.totalAmount,
              businessDate: saleQueueItem.businessDate,
              shift: saleQueueItem.shift,
              deviceCapturedAt: saleQueueItem.deviceCapturedAt,
              deviceId: saleQueueItem.deviceId,
              weightSource: measurementProvenance.weightSource,
              fatSource: measurementProvenance.fatSource,
              snfSource: measurementProvenance.snfSource,
              clrSource: measurementProvenance.clrSource,
              rawScaleFrame: measurementProvenance.rawScaleFrame || null,
              rawAnalyzerFrame: measurementProvenance.rawAnalyzerFrame || null,
            })

            await localDB.enqueueDairyMilkSale({
              ...saleQueueItem,
              status: 'SYNCED',
              serverSaleId: serverSale.id,
              saleCode: serverSale.saleCode,
              syncedAt: new Date().toISOString(),
            })
            setSuccessMessage(
              `Dairy Sale Recorded (${serverSale.saleCode || activeDairyDebitCard.issuedLabel}): ${saleQueueItem.quantityLiters}L ${saleQueueItem.milkCategory} @ ₹${Number(serverSale.appliedRatePerLiter ?? ratePerLiter).toFixed(2)}/L = ₹${Number(serverSale.totalAmount ?? totalAmount).toFixed(2)}`
            )
            clearDairyDebitMode()
            onTransactionSaved()
            pwaService.beginCriticalOperation('milk-receipt-hold', 'Finalizing dairy sale receipt display')
            if (resetTimerRef.current) clearTimeout(resetTimerRef.current)
            resetTimerRef.current = setTimeout(() => {
              resetIntakeCycle()
              setSuccessMessage(null)
              pwaService.endCriticalOperation('milk-receipt-hold')
            }, 2500)
            return
          } catch (saleErr: any) {
            const sc = Number(saleErr?.statusCode || saleErr?.status || 0)
            if (sc >= 400 && sc < 500 && sc !== 408 && sc !== 429) {
              // Authoritative server validation/cap/revocation rejection: do NOT enqueue or fake success
              setSaleError(saleErr?.message || 'Dairy Milk Debit sale was rejected by server.')
              return
            }
            // Transient network/timeout/5xx error -> fall through safely to offline queue
            saleQueueItem.status = 'RETRYABLE'
            saleQueueItem.errorReason = saleErr?.message || 'Queued offline after network interruption'
          }
        }

        await localDB.enqueueDairyMilkSale(saleQueueItem)
        setSuccessMessage(
          `Dairy Sale Debit queued offline (${activeDairyDebitCard.issuedLabel}): ${saleQueueItem.quantityLiters}L ${saleQueueItem.milkCategory} @ ₹${ratePerLiter}/L = ₹${totalAmount.toFixed(2)}`
        )
        clearDairyDebitMode()
        triggerSync().catch(() => {})
        onTransactionSaved()
        pwaService.beginCriticalOperation('milk-receipt-hold', 'Finalizing offline dairy sale receipt')
        if (resetTimerRef.current) clearTimeout(resetTimerRef.current)
        resetTimerRef.current = setTimeout(() => {
          resetIntakeCycle()
          setSuccessMessage(null)
          pwaService.endCriticalOperation('milk-receipt-hold')
        }, 2500)
        return
      }

      // BRANCH B: STANDARD FARMER MILK INTAKE
      if (!customer) return

      collectionStateMachine.startSaving()

      const normalizedMethod: 'FACE_YUNET_SFACE' | 'RFID_TAG' | 'MANUAL_SEARCH' =
        identificationMethod === 'RFID_CARD' || identificationMethod === 'RFID_TAG'
          ? 'RFID_TAG'
          : identificationMethod === 'FACE_RECOGNITION' || identificationMethod === 'FACE_YUNET_SFACE'
          ? 'FACE_YUNET_SFACE'
          : 'MANUAL_SEARCH'

      const clientIntakeUuid = crypto.randomUUID()
      const transactionCode = `TXN-${clientIntakeUuid.substring(0, 8).toUpperCase()}`
      const idempotencyKey = `INTAKE-${clientIntakeUuid}`

      let offlineAuthToken: string | undefined
      if (activeSession) {
        try {
          const authRecord = await localDB.getActiveSessionOfflineAuth(activeSession.id)
          if (authRecord?.token) {
            offlineAuthToken = authRecord.token
          }
        } catch {}
      }

      const localTxn: CollectionTransaction = {
        id: clientIntakeUuid,
        clientIntakeUuid,
        transactionCode,
        sessionId: activeSession ? activeSession.id : 'offline-session',
        dairyId: customer.dairyId || operator?.dairyId || activeSession?.dairyId || '',
        centerId: activeSession?.centerId || operator?.centerId,
        customerId: customer.id,
        customerCode: customer.customerCode || customer.farmerCode || '',
        customerName: customer.fullName,
        timestamp: nowIso,
        deviceCapturedAt: nowIso,
        date: businessDate,
        shift,
        milkCategory: measurements.milkCategory,
        weightLiters: measurements.weightLiters,
        fatPercentage: measurements.fat,
        snfPercentage: effectiveSnfInput,
        clrDensity: effectiveDegreeInput ?? measurements.clrDensity,
        temperatureC: measurements.temperatureCelsius,
        appliedRatePerLiter: ratePerLiter,
        rateChartVersion: version,
        rateChartVersionId: activeRateChart?.versionId || null,
        measurementConfigId: measurementConfig.id || null,
        measurementConfigVersion: measurementConfig.versionNumber,
        pricingRule: rateCalc.calculationRule || null,
        appliedRateSnapshot: rateCalc.snapshot || null,
        totalAmount,
        identificationMethod: normalizedMethod,
        syncStatus: 'PENDING_OFFLINE',
        deviceId: activeSession?.deviceId || operator?.deviceId || 'KIOSK_MAIN',
        operatorName: operator?.fullName || 'Operator',
        provenance: measurementProvenance,
        idempotencyKey,
        offlineCreated: !isNetworkOnline,
        offlineAuthorizationToken: offlineAuthToken,
        isProvisionalCustomer: Boolean(customer.isProvisional || customer.status === 'PENDING_SERVER_RECONCILIATION'),
      }

      const queueItem = {
        eventId: `EVT-${clientIntakeUuid}`,
        transactionId: clientIntakeUuid,
        clientIntakeUuid,
        customerCode: localTxn.customerCode,
        customerName: localTxn.customerName,
        timestamp: nowIso,
        retryCount: 0,
        status: 'QUEUED' as const,
        errorReason: null,
        lastAttemptedAt: null,
        offlineAuthorizationToken: offlineAuthToken,
        transaction: localTxn,
      }

      await localDB.saveIntakeAtomically(localTxn, queueItem)
      commitCollectionAttempt(localTxn)

      setSuccessMessage(
        `Intake saved locally! Txn #${localTxn.transactionCode} — ${localTxn.weightLiters}L ${localTxn.milkCategory} = ₹${localTxn.totalAmount.toFixed(2)}`
      )

      void printReceipt(localTxn).catch((printErr) => {
        console.warn('Auto-print receipt warning:', printErr)
      })

      await refreshOfflineCount()
      onTransactionSaved()

      triggerSync().catch((syncErr) => {
        console.warn('[LocalFirst] Opportunistic sync execution:', syncErr)
      })

      pwaService.beginCriticalOperation('milk-receipt-hold', 'Completing receipt print & intake cycle')
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current)
      resetTimerRef.current = setTimeout(() => {
        resetIntakeCycle()
        setSuccessMessage(null)
        pwaService.endCriticalOperation('milk-receipt-hold')
      }, 2500)
    } catch (err: any) {
      console.error('[LocalFirst] IndexedDB save failure:', err)
      const isQuota = storagePersistence.isQuotaExceededError(err)
      const msg = isQuota
        ? 'Local storage quota exceeded! Connect to internet to sync and free disk space.'
        : `Could not commit transaction locally. ${err.message || 'Aborted.'}`
      alert(`Local Persistence Failure: ${msg}`)
    } finally {
      setIsSubmitting(false)
      pwaService.endCriticalOperation('milk-save')
    }
  }

  return (
    <ClayCard className="p-3.5 sm:p-4 lg:p-5 flex flex-col justify-between h-full bg-dfarm-surface space-y-3.5">
      <div className="space-y-3">
        {/* Header Bar: Title + Milk Category Pills + Rate Version */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-dfarm-peach/70 flex items-center justify-center text-dfarm-orange shrink-0">
                <Calculator className="w-4 h-4" />
              </div>
              <h3 className="text-xs sm:text-[15px] font-extrabold text-dfarm-text uppercase tracking-wide leading-snug">
                {isDairyDebitMode ? 'Dairy Milk Sale / Debit' : 'Intake Calculation & Rate Matrix'}
              </h3>
            </div>

            {/* Version badge on mobile top-right */}
            <div className="sm:hidden shrink-0">
              <ClayBadge
                variant={isDairyDebitMode ? 'primary' : activeRateChart ? 'neutral' : 'warning'}
                size="sm"
                icon={<BarChart3 className="w-3 h-3" />}
                className="whitespace-nowrap"
              >
                {isDairyDebitMode
                  ? `v${version || 1}`
                  : activeRateChart
                  ? `v${version}`
                  : 'No Chart'}
              </ClayBadge>
            </div>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2.5 flex-wrap">
            <div className="w-full sm:w-auto">
              <MilkCategoryToggle
                selectedCategory={measurements.milkCategory}
                onSelectCategory={handleCategorySelect}
              />
            </div>

            <div className="hidden sm:flex items-center gap-1.5 text-xs font-bold text-dfarm-text shrink-0">
              <BarChart3 className="w-3.5 h-3.5 text-dfarm-text-muted" />
              <span>
                {isDairyDebitMode
                  ? `Sales Rate v${version || 1}`
                  : activeRateChart
                  ? `Rate Chart v${version}`
                  : 'Chart Not Synced'}
              </span>
            </div>
          </div>
        </div>

        {/* Mobile Compact 2-Column Summary (matching phone reference) */}
        <div className="grid grid-cols-2 gap-2.5 sm:hidden">
          <div className="rounded-xl bg-dfarm-surface-alt border border-dfarm-border p-3 flex flex-col items-center justify-center text-center">
            <span className="text-xl font-black text-dfarm-text font-mono tabular-nums leading-tight">
              ₹{ratePerLiter.toFixed(2)}/L
            </span>
            <span className="text-[11px] text-dfarm-text-muted font-semibold mt-0.5">
              Rate per Litre • {measurements.weightLiters.toFixed(2)} L
            </span>
          </div>

          <div className="rounded-xl bg-dfarm-peach/75 border border-dfarm-orange/25 p-3 flex flex-col items-center justify-center text-center">
            <span className="text-xl font-black text-dfarm-orange-hover font-mono tabular-nums leading-tight">
              ₹{totalAmount.toFixed(2)}
            </span>
            <span className="text-[11px] font-bold text-dfarm-orange-hover mt-0.5">
              {isDairyDebitMode ? 'Total Sale Debit' : 'Net Credit Value'}
            </span>
          </div>
        </div>

        {/* Desktop & Tablet 4-Column Metric Strip (matching desktop reference) */}
        <div className="hidden sm:grid sm:grid-cols-4 gap-2.5 lg:gap-3">
          <div className="rounded-xl bg-dfarm-surface-alt border border-dfarm-border px-3 py-2.5 flex flex-col items-center justify-center text-center">
            <span className="text-[11px] font-semibold text-dfarm-text-muted">
              {isDairyDebitMode ? 'Sale Rate / L' : 'Rate per Litre'}
            </span>
            <span className="text-lg lg:text-xl font-extrabold text-dfarm-text font-mono tabular-nums mt-0.5">
              ₹{ratePerLiter.toFixed(2)}
            </span>
          </div>

          <div className="rounded-xl bg-dfarm-surface-alt border border-dfarm-border px-3 py-2.5 flex flex-col items-center justify-center text-center">
            <span className="text-[11px] font-semibold text-dfarm-text-muted">Net Quantity</span>
            <span className="text-lg lg:text-xl font-extrabold text-dfarm-text font-mono tabular-nums mt-0.5">
              {measurements.weightLiters.toFixed(2)} L
            </span>
          </div>

          <div className="rounded-xl bg-dfarm-surface-alt border border-dfarm-border px-3 py-2.5 flex flex-col items-center justify-center text-center">
            <span className="text-[11px] font-semibold text-dfarm-text-muted">
              {isDairyDebitMode ? 'Applied Sale Rate' : 'Calculated Rate'}
            </span>
            <span className="text-lg lg:text-xl font-extrabold text-dfarm-text font-mono tabular-nums mt-0.5">
              ₹{ratePerLiter.toFixed(2)}/L
            </span>
          </div>

          <div className="rounded-xl bg-dfarm-peach/80 border border-dfarm-orange/25 px-3 py-2.5 flex flex-col items-center justify-center text-center">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-dfarm-orange-hover">
              {isDairyDebitMode ? 'Total Sale Debit Value' : 'Net Intake Credit Value'}
            </span>
            <span className="text-2xl lg:text-[26px] font-black text-dfarm-text font-mono tabular-nums leading-tight mt-0.5">
              ₹{totalAmount.toFixed(2)}
            </span>
          </div>
        </div>

        {/* Active Rate Chart Summary & Patron Balance Projection Row */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-2.5">
          {!isDairyDebitMode && (
            <div className="p-2.5 rounded-xl bg-dfarm-surface-alt border border-dfarm-border text-[11px] space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-dfarm-text uppercase tracking-wider">
                  Today&apos;s Rate Chart (Active Cache)
                </span>
                <button
                  type="button"
                  onClick={handleRefreshRates}
                  disabled={isRefreshingRates || !isNetworkOnline}
                  className="text-dfarm-orange font-bold flex items-center hover:underline disabled:opacity-50 cursor-pointer shrink-0"
                >
                  <RefreshCw className={`w-3 h-3 mr-1 ${isRefreshingRates ? 'animate-spin' : ''}`} />
                  Sync Rates
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-dfarm-text-secondary">
                <span>
                  <strong className="text-dfarm-text">COW:</strong>{' '}
                  {rateCharts.COW
                    ? `₹${Number(rateCharts.COW.baseRate || 0).toFixed(2)} base (v${rateCharts.COW.versionNumber || rateCharts.COW.version})`
                    : 'Not synced'}
                </span>
                <span>
                  <strong className="text-dfarm-text">BUFFALO:</strong>{' '}
                  {rateCharts.BUFFALO
                    ? `₹${Number(rateCharts.BUFFALO.baseRate || 0).toFixed(2)} base (v${rateCharts.BUFFALO.versionNumber || rateCharts.BUFFALO.version})`
                    : 'Not synced'}
                </span>
              </div>
              {rateSyncStatus.lastError && (
                <p className="text-rose-700 font-medium">Rate sync error: {rateSyncStatus.lastError}</p>
              )}
            </div>
          )}

          {!isDairyDebitMode && customer && (
            <div className="p-2.5 rounded-xl bg-dfarm-surface-alt border border-dfarm-border flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 text-dfarm-text-secondary font-medium">
                <Wallet className="w-4 h-4 text-dfarm-orange shrink-0" />
                <span>Patron Balance:</span>
              </div>
              <div className="flex items-center gap-1.5 font-mono">
                <span className="text-dfarm-text-muted">₹{Number(customer.balanceDue || 0).toFixed(2)}</span>
                <ArrowRight className="w-3 h-3 text-dfarm-text-muted" />
                <span className="font-bold text-emerald-700">
                  ₹{(Number(customer.balanceDue || 0) + totalAmount).toFixed(2)}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Feedback, Session Gates & Save Action */}
      <div className="space-y-2.5">
        {saleError && (
          <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl flex items-center gap-2 text-rose-800 text-xs">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span className="font-medium">{saleError}</span>
          </div>
        )}
        {successMessage && (
          <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-xl flex items-center gap-2 text-emerald-800 text-xs">
            <Check className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="font-medium">{successMessage}</span>
          </div>
        )}

        {!activeSession && (
          <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl space-y-2.5 text-amber-900 text-xs">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">No Active Shift Session</p>
                <p className="text-[11px] text-amber-800">
                  Open a shift session ({serverTimeContext?.shift || 'MORNING'} • {serverTimeContext?.businessDate || 'Today'}) to record collections.
                </p>
                {(sessionOpenError || sessionError) && (
                  <p className="text-[11px] text-rose-700 font-semibold mt-1">
                    {sessionOpenError || sessionError}
                  </p>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {staleOpenSession && (
                <ClayButton
                  type="button"
                  variant="danger"
                  size="sm"
                  onClick={handleCloseStaleSession}
                  disabled={isClosingStaleSession || isOpeningSession}
                  leftIcon={<XCircle className="w-3.5 h-3.5" />}
                  className="min-h-[40px] text-xs"
                >
                  {isClosingStaleSession
                    ? 'Closing Previous Shift...'
                    : `Close Previous Shift (${staleOpenSession.staleSessionCode})`}
                </ClayButton>
              )}
              <ClayButton
                type="button"
                variant="primary"
                size="sm"
                onClick={handleQuickOpenSession}
                disabled={isOpeningSession || isClosingStaleSession}
                leftIcon={<Play className="w-3.5 h-3.5" />}
                className="min-h-[40px] text-xs"
              >
                {isOpeningSession ? 'Opening Shift...' : 'Open Shift Session Now'}
              </ClayButton>
              <ClayButton
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsOpenModalOpen(true)}
                disabled={isOpeningSession || isClosingStaleSession}
                className="min-h-[40px] text-xs"
              >
                Choose Shift / Date
              </ClayButton>
            </div>
          </div>
        )}

        {activeSession?.status === 'CLOSED' && (
          <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-amber-900 text-xs">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              <div>
                <p className="font-bold">Shift Session Concluded</p>
                <p className="text-[11px] text-amber-700">Session &apos;{activeSession.sessionCode}&apos; is closed.</p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleReopen}
              disabled={isReopening}
              className="min-h-[40px] px-3 py-1.5 bg-dfarm-orange text-white font-semibold rounded-lg text-xs hover:bg-dfarm-orange-hover transition-colors shadow-sm disabled:opacity-50 cursor-pointer"
            >
              {isReopening ? 'Reopening...' : 'Reopen Shift'}
            </button>
          </div>
        )}

        <div className="[&_button]:py-3 [&_button]:sm:py-3.5 [&_button]:text-xs [&_button]:sm:text-sm [&_button]:min-h-[48px] [&_button>span]:inline-flex [&_button>span]:items-center [&_button>span]:justify-center [&_button>span]:gap-2 [&_button>span]:flex-wrap">
          <SaveTransactionButton
            canSubmit={canSubmit}
            lockReason={lockReason}
            totalAmount={totalAmount}
            isSubmitting={isSubmitting}
            onSubmit={handleSubmit}
            mode={isDairyDebitMode ? 'DAIRY_SALE_DEBIT' : 'FARMER_INTAKE'}
          />
        </div>
      </div>

      <OpenSessionModal
        isOpen={isOpenModalOpen}
        onClose={() => setIsOpenModalOpen(false)}
        onSessionOpened={() => {
          setSessionOpenError(null)
          refreshSession().catch(() => {})
        }}
      />
    </ClayCard>
  )
}
