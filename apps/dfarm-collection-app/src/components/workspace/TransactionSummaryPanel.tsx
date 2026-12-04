import React, { useState } from 'react'
import type { CustomerIdentity, DairyMilkSaleQueueItem, MilkCategory, CollectionTransaction } from '@/types'
import { DEFAULT_DAIRY_TIMEZONE, formatDateInTimeZone } from '@dfarm/shared-types'
import { useHardware } from '@/context/HardwareContext'
import { useAuth } from '@/context/AuthContext'
import { ratesApi } from '@/api/client'
import { localDB } from '@/services/local-storage'
import { collectionStateMachine } from '@/services/CollectionStateMachine'
import { storagePersistence } from '@/services/storage-persistence'
import { roundHalfUp } from '@/utils/rounding'
import { ClayCard, ClayBadge, ClayButton } from '@/components/ui'
import { OpenSessionModal } from '@/pages/sessions/OpenSessionModal'
import { MilkCategoryToggle } from './MilkCategoryToggle'
import { SaveTransactionButton } from './SaveTransactionButton'
import { Calculator, ArrowRight, Wallet, Check, AlertCircle, RefreshCw, Play } from 'lucide-react'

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
    sessionError,
    measurements,
    measurementProvenance,
    updateMeasurements,
    isNetworkOnline,
    refreshSession,
    openSession,
    reopenSession,
    refreshOfflineCount,
    resetIntakeCycle,
    printReceipt,
    commitCollectionAttempt,
    rateCharts,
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
  const [isOpenModalOpen, setIsOpenModalOpen] = useState(false)
  const [sessionOpenError, setSessionOpenError] = useState<string | null>(null)
  const [isReopening, setIsReopening] = useState(false)
  const [isRefreshingRates, setIsRefreshingRates] = useState(false)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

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

  const rateCalc = !isDairyDebitMode
    ? ratesApi.calculateRate(
        measurements.milkCategory,
        measurements.fat,
        measurements.snf,
        activeRateChart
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
                  measurements.snf * (activeSalesRate.snfFactor || 0)
              ),
              2
            )
          }
          return roundHalfUp(activeSalesRate.ratePerLiter, 2)
        })(),
        version: activeSalesRate?.versionNumber || 0,
        error: activeSalesRate
          ? undefined
          : `Dairy Milk Sales Rate not configured for ${measurements.milkCategory}. Ask Dairy Admin to configure Sales Rates.`,
      }

  const ratePerLiter = rateCalc.ratePerLiter
  const version = rateCalc.version

  const isFinancialInputsFinite =
    Number.isFinite(measurements.weightLiters) &&
    Number.isFinite(measurements.fat) &&
    Number.isFinite(measurements.snf) &&
    Number.isFinite(ratePerLiter)

  const totalAmount =
    isFinancialInputsFinite && measurements.weightLiters > 0 && ratePerLiter > 0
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
    } else if (measurements.fat < 2.0 || measurements.fat > 15.0) {
      canSubmit = false
      lockReason = 'Milk Fat % is out of valid biological bounds (2.0% - 15.0%).'
    } else if (measurements.snf < 6.0 || measurements.snf > 12.0) {
      canSubmit = false
      lockReason = 'Milk SNF % is out of valid biological bounds (6.0% - 12.0%).'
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

        await localDB.enqueueDairyMilkSale(saleQueueItem)
        setSuccessMessage(
          `Dairy Sale Debit saved (${activeDairyDebitCard.issuedLabel}): ${saleQueueItem.quantityLiters}L ${saleQueueItem.milkCategory} @ ₹${ratePerLiter}/L = ₹${totalAmount.toFixed(2)}`
        )
        clearDairyDebitMode()
        triggerSync().catch(() => {})
        onTransactionSaved()
        setTimeout(() => {
          resetIntakeCycle()
          setSuccessMessage(null)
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
        snfPercentage: measurements.snf,
        clrDensity: measurements.clrDensity,
        temperatureC: measurements.temperatureCelsius,
        appliedRatePerLiter: ratePerLiter,
        rateChartVersion: version,
        rateChartVersionId: activeRateChart?.versionId || null,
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

      try {
        await printReceipt(localTxn)
      } catch (printErr) {
        console.warn('Auto-print receipt warning:', printErr)
      }

      await refreshOfflineCount()
      onTransactionSaved()

      triggerSync().catch((syncErr) => {
        console.warn('[LocalFirst] Opportunistic sync execution:', syncErr)
      })

      setTimeout(() => {
        resetIntakeCycle()
        setSuccessMessage(null)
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
    }
  }

  return (
    <ClayCard className="p-5 flex flex-col justify-between h-full bg-cream space-y-4">
      <div>
        <div className="flex items-center justify-between pb-3 border-b border-border-subtle">
          <div className="flex items-center space-x-2">
            <Calculator className="w-5 h-5 text-primary-orange" />
            <h3 className="text-base font-bold text-text-primary">
              {isDairyDebitMode ? 'Dairy Milk Sale / Debit Calculation' : 'Intake Calculation & Rate Matrix'}
            </h3>
          </div>
          <ClayBadge variant={isDairyDebitMode ? 'primary' : activeRateChart ? 'success' : 'warning'} size="sm">
            {isDairyDebitMode
              ? `Sales Rate v${version || 1}`
              : activeRateChart
              ? `Rate v${version}`
              : 'Chart Not Synced'}
          </ClayBadge>
        </div>

        <div className="mt-3">
          <p className="text-xs font-semibold text-text-secondary mb-2">Selected Milk Category:</p>
          <MilkCategoryToggle
            selectedCategory={measurements.milkCategory}
            onSelectCategory={handleCategorySelect}
          />
        </div>

        <div className="mt-4 p-4 rounded-2xl bg-peach/40 border border-border-subtle space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-text-secondary">
              {isDairyDebitMode ? 'Applied Dairy Sale Rate:' : 'Calculated Procurement Rate:'}
            </span>
            <span className="font-mono font-bold text-base text-text-primary">
              ₹ {ratePerLiter.toFixed(2)} <span className="text-xs text-text-muted font-normal">/ L</span>
            </span>
          </div>

          <div className="flex items-center justify-between text-xs">
            <span className="text-text-secondary">Net Milk Quantity:</span>
            <span className="font-mono font-bold text-base text-text-primary">
              {measurements.weightLiters.toFixed(2)} L
            </span>
          </div>

          <div className="border-t border-border-subtle/60 pt-3 flex items-center justify-between">
            <span className="text-sm font-bold text-text-primary">
              {isDairyDebitMode ? 'Total Sale Debit Value:' : 'Net Intake Credit Value:'}
            </span>
            <span className="font-mono font-bold text-2xl text-primary-orange">
              ₹ {totalAmount.toFixed(2)}
            </span>
          </div>
        </div>

        {/* Today's Rate Chart Summary Widget */}
        {!isDairyDebitMode && (
          <div className="mt-3 p-3 rounded-xl bg-cream-dark border border-border-subtle text-[11px] space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-bold text-text-primary uppercase tracking-wider">
                Today&apos;s Rate Chart (Active Cache)
              </span>
              <button
                type="button"
                onClick={handleRefreshRates}
                disabled={isRefreshingRates || !isNetworkOnline}
                className="text-primary-orange font-semibold flex items-center hover:underline disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 mr-1 ${isRefreshingRates ? 'animate-spin' : ''}`} />
                Sync Rates
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 text-text-secondary">
              <div>
                <strong>COW:</strong>{' '}
                {rateCharts.COW
                  ? `₹${Number(rateCharts.COW.baseRate || 0).toFixed(2)} base (v${rateCharts.COW.versionNumber || rateCharts.COW.version})`
                  : 'Not synced'}
              </div>
              <div>
                <strong>BUFFALO:</strong>{' '}
                {rateCharts.BUFFALO
                  ? `₹${Number(rateCharts.BUFFALO.baseRate || 0).toFixed(2)} base (v${rateCharts.BUFFALO.versionNumber || rateCharts.BUFFALO.version})`
                  : 'Not synced'}
              </div>
            </div>
            {rateSyncStatus.lastError && (
              <p className="text-rose-700 font-medium">Rate sync error: {rateSyncStatus.lastError}</p>
            )}
          </div>
        )}

        {/* Patron Balance Projection (only in Farmer Intake mode) */}
        {!isDairyDebitMode && customer && (
          <div className="mt-3 p-3 rounded-xl bg-cream-dark border border-border-subtle flex items-center justify-between text-xs">
            <div className="flex items-center space-x-2 text-text-secondary">
              <Wallet className="w-4 h-4 text-primary-orange" />
              <span>Patron Balance:</span>
            </div>
            <div className="flex items-center space-x-2">
              <span className="text-text-muted">₹{Number(customer.balanceDue || 0).toFixed(2)}</span>
              <ArrowRight className="w-3 h-3 text-text-muted" />
              <span className="font-bold text-emerald-700">
                ₹{(Number(customer.balanceDue || 0) + totalAmount).toFixed(2)}
              </span>
            </div>
          </div>
        )}
      </div>

      {successMessage && (
        <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-xl flex items-center space-x-2 text-emerald-800 text-xs">
          <Check className="w-4 h-4 text-emerald-600 flex-shrink-0" />
          <span className="font-medium">{successMessage}</span>
        </div>
      )}

      {!activeSession && (
        <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl space-y-2.5 text-amber-900 text-xs">
          <div className="flex items-start space-x-2">
            <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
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
            <ClayButton
              type="button"
              variant="primary"
              size="sm"
              onClick={handleQuickOpenSession}
              disabled={isOpeningSession}
              className="flex items-center space-x-1 text-xs"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{isOpeningSession ? 'Opening Shift...' : 'Open Shift Session Now'}</span>
            </ClayButton>
            <ClayButton
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsOpenModalOpen(true)}
              disabled={isOpeningSession}
              className="text-xs"
            >
              Choose Shift / Date
            </ClayButton>
          </div>
        </div>
      )}

      {activeSession?.status === 'CLOSED' && (
        <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl flex items-center justify-between text-amber-900 text-xs">
          <div className="flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0" />
            <div>
              <p className="font-bold">Shift Session Concluded</p>
              <p className="text-[11px] text-amber-700">Session &apos;{activeSession.sessionCode}&apos; is closed.</p>
            </div>
          </div>
          <button
            onClick={handleReopen}
            disabled={isReopening}
            className="px-3 py-1.5 bg-primary-orange text-white font-semibold rounded-lg text-xs hover:bg-orange-600 transition-colors shadow-sm disabled:opacity-50"
          >
            {isReopening ? 'Reopening...' : 'Reopen Shift'}
          </button>
        </div>
      )}

      <div>
        <SaveTransactionButton
          canSubmit={canSubmit}
          lockReason={lockReason}
          totalAmount={totalAmount}
          isSubmitting={isSubmitting}
          onSubmit={handleSubmit}
          mode={isDairyDebitMode ? 'DAIRY_SALE_DEBIT' : 'FARMER_INTAKE'}
        />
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
