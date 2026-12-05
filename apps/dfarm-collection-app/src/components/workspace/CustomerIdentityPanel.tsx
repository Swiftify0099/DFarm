import React, { useState, useRef, useEffect, useCallback } from 'react'
import { useHardware } from '@/context/HardwareContext'
import { useAuth } from '@/context/AuthContext'
import { ClayCard, ClayButton, ClayBadge } from '@/components/ui'
import { FaceScannerReticle } from '@/assets/illustrations'
import {
  Camera,
  Radio,
  Search,
  CheckCircle,
  AlertTriangle,
  RefreshCw,
  VideoOff,
  UserPlus,
  CreditCard,
  ScanFace,
  ChevronDown,
  ChevronUp,
  X,
} from 'lucide-react'
import type { CustomerIdentity } from '@/types'
import { useCamera } from '@/hooks/useCamera'
import { getStoredOperatorAuth, customersApi } from '@/api/client'
import { localDB } from '@/services/local-storage'
import { pwaService } from '@/services/pwa-service'
import { RegisterProvisionalCustomerModal } from './RegisterProvisionalCustomerModal'

interface CustomerIdentityPanelProps {
  onCustomerSelected: (customer: CustomerIdentity, method?: string) => void
  onOpenManualSearch: () => void
}

export const CustomerIdentityPanel: React.FC<CustomerIdentityPanelProps> = ({
  onCustomerSelected,
  onOpenManualSearch,
}) => {
  const {
    faceState,
    rfidState,
    rfidErrorReason,
    rfidErrorMessage,
    activeDairyDebitCard,
    clearDairyDebitMode,
    enrolledTemplates,
    customersMap,
    resetFaceState,
    scanRfidDetailed,
    resetRfidState,
    updateFaceState,
    refreshCustomersAndTemplates,
    isRecognitionLocked,
    handleFacePresence,
    startCollectionAttempt,
    collectionWorkflowState,
    cancelCollectionAttempt,
  } = useHardware()

  const [searchInput, setSearchInput] = useState('')
  const [searchError, setSearchError] = useState<string | null>(null)
  const [searchResults, setSearchResults] = useState<CustomerIdentity[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [showRegisterModal, setShowRegisterModal] = useState(false)
  const [isScannerExpanded, setIsScannerExpanded] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  const { dairyId: authDairyId } = useAuth()
  const { dairyId: storedDairyId, centerId: storedCenterId } = getStoredOperatorAuth()
  const activeDairyId = authDairyId || storedDairyId || undefined
  const activeCenterId = storedCenterId || undefined

  useEffect(() => {
    if (activeDairyId) {
      refreshCustomersAndTemplates(activeDairyId, activeCenterId)
    }
  }, [activeDairyId, activeCenterId, refreshCustomersAndTemplates])

  useEffect(() => {
    if (searchInput.trim().length > 0 || searchResults.length > 0 || isSearching) {
      pwaService.beginCriticalOperation('customer-lookup-input', 'Customer lookup in progress')
    } else {
      pwaService.endCriticalOperation('customer-lookup-input')
    }
  }, [searchInput, searchResults.length, isSearching])

  useEffect(() => {
    return () => {
      pwaService.endCriticalOperation('customer-lookup-input')
    }
  }, [])

  const handleCustomerMatchedCamera = useCallback(
    (customer: CustomerIdentity) => {
      const res = startCollectionAttempt(customer, 'FACE_YUNET_SFACE')
      if (res.success) {
        onCustomerSelected(customer, 'FACE_RECOGNITION')
      }
    },
    [startCollectionAttempt, onCustomerSelected]
  )

  const handleFaceStateChange = useCallback(
    (state: Partial<import('@/types').FaceRecognitionState>) => {
      updateFaceState(state)
    },
    [updateFaceState]
  )

  const {
    videoRef,
    isCameraActive,
    status: cameraStatus,
    errorMessage: cameraError,
    boundingBox,
    matchedCustomer: cameraCustomer,
    confidenceScore: cameraConfidence,
    latencyMs: cameraLatency,
    modelsReady,
    startCamera,
    stopCamera,
    retryCamera,
    resetMatch: resetCameraMatch,
  } = useCamera({
    activeDairyId: activeDairyId || null,
    activeCenterId: activeCenterId || null,
    enrolledTemplates,
    customersMap,
    onCustomerMatched: handleCustomerMatchedCamera,
    onFaceStateChange: handleFaceStateChange,
    isRecognitionLocked,
    onFacePresence: handleFacePresence,
  })

  useEffect(() => {
    const canvas = canvasRef.current
    const video = videoRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.clearRect(0, 0, canvas.width, canvas.height)

    if (isCameraActive && boundingBox && video && video.videoWidth > 0) {
      if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
        canvas.width = video.videoWidth
        canvas.height = video.videoHeight
      }

      const isMatched = cameraStatus === 'CUSTOMER_MATCHED'
      const isUnknown = cameraStatus === 'UNKNOWN_PERSON'
      const strokeColor = isMatched ? '#10B981' : isUnknown ? '#F43F5E' : '#00E5FF'

      ctx.strokeStyle = strokeColor
      ctx.lineWidth = 4
      ctx.strokeRect(boundingBox.x, boundingBox.y, boundingBox.width, boundingBox.height)

      ctx.fillStyle = strokeColor
      ctx.font = 'bold 14px monospace'
      const labelText = isMatched
        ? `MATCHED (${cameraConfidence}%)`
        : isUnknown
        ? 'UNKNOWN PERSON'
        : `FACE DETECTED (${(boundingBox.confidence * 100).toFixed(0)}%)`
      ctx.fillText(labelText, boundingBox.x, Math.max(22, boundingBox.y - 8))

      if (boundingBox.landmarks && boundingBox.landmarks.length > 0) {
        ctx.fillStyle = isMatched ? '#34D399' : '#38BDF8'
        for (const [lx, ly] of boundingBox.landmarks) {
          ctx.beginPath()
          ctx.arc(lx, ly, 5, 0, 2 * Math.PI)
          ctx.fill()
        }
      }
    }
  }, [isCameraActive, boundingBox, cameraStatus, cameraConfidence, videoRef])

  // Direct Farmer Code / Mobile / RFID Lookup (Offline-First + Dairy Debit Aware)
  const handleFarmerLookup = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    const query = searchInput.trim()
    if (!query) {
      document.getElementById('farmer-code-input')?.focus()
      return
    }

    setIsSearching(true)
    setSearchError(null)
    setSearchResults([])

    try {
      // 1. Direct in-memory map lookup (Instant O(1))
      const directMatch =
        customersMap.get(query) ||
        customersMap.get(query.toUpperCase()) ||
        customersMap.get(query.toLowerCase())

      if (directMatch) {
        const res = startCollectionAttempt(directMatch, 'MANUAL_SEARCH')
        if (res.success) {
          onCustomerSelected(directMatch, 'DIRECT_CODE_ENTRY')
          setSearchInput('')
          setSearchResults([])
          setSearchError(null)
        } else {
          setSearchError(res.error || 'Cannot start collection')
        }
        return
      }

      // 2. Offline-first search across full synced IndexedDB cache + pending provisional customers
      let list: CustomerIdentity[] = []
      if (activeDairyId) {
        try {
          list = await localDB.searchCustomersOffline({
            dairyId: activeDairyId,
            centerId: activeCenterId,
            query,
          })
        } catch {
          list = []
        }
      }

      // 3. Merge server search when online
      if (list.length === 0 && navigator.onLine) {
        try {
          list = await customersApi.list({
            search: query,
            organizationId: activeDairyId || undefined,
            centerId: activeCenterId,
          })
        } catch {
          // Retain empty offline list cleanly
        }
      }

      if (list.length === 1) {
        const chosen = list[0]!
        const res = startCollectionAttempt(chosen, 'MANUAL_SEARCH')
        if (res.success) {
          onCustomerSelected(chosen, 'DIRECT_CODE_ENTRY')
          setSearchInput('')
          setSearchResults([])
          setSearchError(null)
        } else {
          setSearchError(res.error || 'Cannot start collection')
        }
        return
      }

      if (list.length > 1) {
        setSearchResults(list)
        return
      }

      // 4. If query didn't match farmer directory, check RFID lookup (Farmer RFID OR Dairy Milk Debit RFID)
      if (query.length >= 4) {
        const outcome = await scanRfidDetailed(query)
        if (outcome.kind === 'FARMER_MATCH' && outcome.customer) {
          onCustomerSelected(outcome.customer, 'RFID_CARD')
          setSearchInput('')
          setSearchError(null)
          return
        }
        if (outcome.kind === 'DAIRY_DEBIT_MATCH') {
          setSearchInput('')
          setSearchError(null)
          return
        }
        if (outcome.kind === 'INVALID_CARD' || outcome.kind === 'CENTER_MISMATCH' || outcome.kind === 'INVALID_UID') {
          setSearchError(outcome.message)
          return
        }
      }

      setSearchError(
        `No customer or RFID card found matching "${query}". Check Directory (F2) or click Register New Customer.`
      )
    } catch (err: any) {
      setSearchError(err?.message || 'Lookup failed. Verify offline cache or connectivity.')
    } finally {
      setIsSearching(false)
    }
  }

  const handleSelectSearchResult = (cust: CustomerIdentity) => {
    const res = startCollectionAttempt(cust, 'MANUAL_SEARCH')
    if (res.success) {
      onCustomerSelected(cust, 'MANUAL_SEARCH')
      setSearchInput('')
      setSearchResults([])
      setSearchError(null)
    } else {
      setSearchError(res.error || 'Cannot start collection')
    }
  }

  const handleResetAll = () => {
    cancelCollectionAttempt('Manual reset')
    clearDairyDebitMode()
    resetCameraMatch()
    resetFaceState()
    resetRfidState()
    setSearchInput('')
    setSearchError(null)
    setSearchResults([])
  }

  const activeCustomer = cameraCustomer || faceState.matchedCustomer || rfidState.matchedCustomer
  const effectiveStatus =
    collectionWorkflowState !== 'IDLE' && collectionWorkflowState !== 'SCANNING'
      ? collectionWorkflowState
      : isCameraActive
      ? cameraStatus
      : faceState.status

  const isCameraStartingOrActive =
    isCameraActive ||
    Boolean(cameraError) ||
    !['IDLE', 'WAITING_FOR_FACE', 'CUSTOMER_MATCHED', 'MODELS_READY'].includes(cameraStatus)

  const showScannerViewport =
    isScannerExpanded ||
    isCameraStartingOrActive ||
    effectiveStatus === 'MATCHING_CUSTOMER' ||
    faceState.status === 'EMBEDDING_GENERATED' ||
    effectiveStatus === 'UNKNOWN_PERSON'

  const showResetAction =
    effectiveStatus !== 'WAITING_FOR_FACE' ||
    rfidState.status !== 'IDLE' ||
    Boolean(activeCustomer) ||
    Boolean(activeDairyDebitCard)

  return (
    <>
      <ClayCard className="flex flex-col overflow-hidden p-3.5 sm:p-4 bg-dfarm-surface">
        {/* Compact Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-dfarm-peach/70 flex items-center justify-center shrink-0">
              <FaceScannerReticle size={18} />
            </div>
            <h2 className="text-sm font-bold text-dfarm-text leading-tight">
              Customer Identification
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <ClayBadge
              variant={
                effectiveStatus === 'CUSTOMER_MATCHED'
                  ? 'success'
                  : effectiveStatus === 'UNKNOWN_PERSON' ||
                    effectiveStatus === 'MODEL_INITIALIZATION_FAILED'
                  ? 'danger'
                  : effectiveStatus === 'WAITING_FOR_FACE'
                  ? 'neutral'
                  : 'primary'
              }
              size="sm"
              className="text-[10px] whitespace-nowrap"
            >
              {effectiveStatus === 'WAITING_FOR_FACE' && !isCameraActive
                ? 'Ready'
                : effectiveStatus.replace(/_/g, ' ')}
            </ClayBadge>

            <button
              type="button"
              onClick={() => setIsScannerExpanded((prev) => !prev)}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-dfarm-text-muted hover:text-dfarm-text hover:bg-dfarm-peach/50 transition-colors cursor-pointer"
              title={showScannerViewport ? 'Collapse camera preview' : 'Expand camera preview'}
              aria-label={showScannerViewport ? 'Collapse camera preview' : 'Expand camera preview'}
              aria-expanded={showScannerViewport}
            >
              {showScannerViewport ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Search Input + Identify & Camera Action Buttons */}
        <form onSubmit={handleFarmerLookup} className="space-y-2.5">
          <div className="relative flex items-center">
            <Search className="w-4 h-4 text-dfarm-text-muted absolute left-3 pointer-events-none" />
            <input
              id="farmer-code-input"
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  handleFarmerLookup()
                }
              }}
              placeholder="Search farmer code / mobile / RFID"
              className="w-full min-h-[42px] bg-dfarm-surface-alt border border-dfarm-border focus:border-dfarm-orange focus:bg-dfarm-surface rounded-xl pl-9 pr-9 py-2 text-base sm:text-xs font-semibold text-dfarm-text placeholder:text-dfarm-text-muted focus:outline-none focus:ring-2 focus:ring-dfarm-orange/15 transition-all"
              autoFocus
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                className="absolute right-2 min-w-[32px] min-h-[32px] flex items-center justify-center text-dfarm-text-muted hover:text-dfarm-text rounded-lg"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-stretch gap-2">
            <ClayButton
              type="submit"
              variant="primary"
              size="md"
              disabled={isSearching}
              leftIcon={
                isSearching ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <ScanFace className="w-4 h-4" />
                )
              }
              className="flex-1 min-h-[44px] py-2.5 text-sm font-bold rounded-xl"
            >
              {isSearching ? 'Searching...' : 'Identify'}
            </ClayButton>

            <ClayButton
              type="button"
              variant={isCameraActive ? 'danger' : 'secondary'}
              size="md"
              onClick={isCameraActive ? stopCamera : startCamera}
              leftIcon={isCameraActive ? <VideoOff className="w-4 h-4" /> : undefined}
              className="min-w-[48px] min-h-[44px] px-3 py-2 rounded-xl"
              title={isCameraActive ? 'Stop Face Camera' : 'Start Face Camera'}
              aria-label={isCameraActive ? 'Stop Face Camera' : 'Start Face Camera'}
            >
              {isCameraActive ? (
                <span className="text-xs font-bold">Stop</span>
              ) : (
                <Camera className="w-4 h-4 text-dfarm-text" />
              )}
            </ClayButton>
          </div>
        </form>

        {/* Register New Customer + Directory (F2) + Reset */}
        <div className="mt-2.5 space-y-2">
          <button
            type="button"
            onClick={() => setShowRegisterModal(true)}
            className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-dfarm-peach/70 hover:bg-dfarm-peach border border-dfarm-orange/15 text-dfarm-orange-hover text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5 shrink-0" />
            <span>Register New Customer</span>
          </button>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <button
              type="button"
              onClick={onOpenManualSearch}
              className="min-h-[34px] px-2.5 py-1 rounded-lg bg-dfarm-surface-alt hover:bg-dfarm-peach/40 border border-dfarm-border text-dfarm-text font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Search className="w-3 h-3 text-dfarm-orange shrink-0" />
              <span>Directory (F2)</span>
            </button>

            <div className="flex items-center gap-2 ml-auto">
              <span className="text-[10px] font-mono text-dfarm-text-muted whitespace-nowrap">
                {enrolledTemplates.length} face IDs • {modelsReady ? 'ONNX Ready' : 'Standby'}
              </span>
              {showResetAction && (
                <button
                  type="button"
                  onClick={handleResetAll}
                  className="min-h-[30px] px-2 py-0.5 rounded-lg text-dfarm-text-muted hover:text-dfarm-text hover:bg-dfarm-surface-alt border border-transparent hover:border-dfarm-border text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* RFID Specific Rejection / Failure Reason Banner */}
        {rfidErrorMessage && (
          <div className="mt-2.5 p-2.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 text-xs flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 min-w-0">
              <Radio className="w-3.5 h-3.5 text-rose-600 shrink-0" />
              <span className="break-words">
                <strong>{rfidErrorReason || 'RFID_ERROR'}:</strong> {rfidErrorMessage}
              </span>
            </span>
            <button
              type="button"
              onClick={resetRfidState}
              className="text-xs text-rose-700 font-bold hover:underline shrink-0 cursor-pointer"
            >
              Clear
            </button>
          </div>
        )}

        {/* Dairy Debit Card Active Pill */}
        {activeDairyDebitCard && (
          <div className="mt-2.5 p-2.5 rounded-xl bg-indigo-50 border border-indigo-300 text-indigo-900 text-xs flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 min-w-0">
              <CreditCard className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
              <span className="truncate">
                <strong>DAIRY MILK DEBIT:</strong> {activeDairyDebitCard.issuedLabel} ({activeDairyDebitCard.cardUid})
              </span>
            </span>
            <button
              type="button"
              onClick={clearDairyDebitMode}
              className="text-xs text-indigo-700 font-bold hover:underline shrink-0 cursor-pointer"
            >
              Exit
            </button>
          </div>
        )}

        {/* Search Error Banner */}
        {searchError && (
          <div className="mt-2.5 p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start justify-between gap-2">
            <span className="flex items-start gap-1.5 min-w-0">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
              <span>{searchError}</span>
            </span>
            <button
              type="button"
              onClick={() => setSearchError(null)}
              className="text-xs text-rose-600 font-bold hover:underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Multi-Match Search Results */}
        {searchResults.length > 0 && (
          <div className="mt-2.5 p-2.5 bg-dfarm-peach/35 border border-dfarm-orange/30 rounded-xl space-y-1.5">
            <p className="text-[11px] font-bold text-dfarm-text-secondary">
              Matches found ({searchResults.length}) — tap to select:
            </p>
            <div className="max-h-36 overflow-y-auto space-y-1.5">
              {searchResults.map((cust) => (
                <button
                  type="button"
                  key={cust.id}
                  onClick={() => handleSelectSearchResult(cust)}
                  className="w-full min-h-[42px] px-2.5 py-1.5 bg-dfarm-surface rounded-xl border border-dfarm-border hover:border-dfarm-orange flex items-center justify-between text-xs cursor-pointer hover:bg-dfarm-peach/30 transition-colors text-left"
                >
                  <span className="font-semibold text-dfarm-text truncate pr-2">
                    {cust.fullName}{' '}
                    <span className="text-[11px] font-mono text-dfarm-orange">
                      ({cust.customerCode || cust.farmerCode})
                    </span>
                    {cust.isProvisional && (
                      <span className="ml-1.5 text-[9px] bg-amber-100 text-amber-800 px-1 py-0.5 rounded">
                        PROVISIONAL
                      </span>
                    )}
                  </span>
                  <span className="text-[10px] text-dfarm-text-muted shrink-0">{cust.village}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Scanner Viewport (Always mounted in DOM so videoRef stays bound; compactly hidden when standby & collapsed) */}
        <div
          className={`relative bg-stone-900 rounded-2xl overflow-hidden flex flex-col items-center justify-center transition-all duration-200 ${
            showScannerViewport
              ? 'mt-2.5 h-[205px] sm:h-[220px] border-2 border-stone-800 shadow-inner opacity-100'
              : 'h-0 border-0 opacity-0 pointer-events-none mt-0'
          }`}
          aria-hidden={!showScannerViewport}
        >
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`absolute inset-0 w-full h-full object-cover ${
              isCameraActive ? 'block' : 'hidden'
            }`}
          />

          <canvas
            ref={canvasRef}
            className={`absolute inset-0 w-full h-full object-cover pointer-events-none z-10 ${
              isCameraActive ? 'block' : 'hidden'
            }`}
          />

          {!isCameraActive && (
            <>
              <div className="absolute inset-0 bg-gradient-to-b from-stone-900/60 via-stone-900/30 to-stone-950/90 pointer-events-none" />
              <div
                className="absolute inset-0 opacity-15"
                style={{
                  backgroundImage:
                    'linear-gradient(to right, #00E5FF 1px, transparent 1px), linear-gradient(to bottom, #00E5FF 1px, transparent 1px)',
                  backgroundSize: '20px 20px',
                }}
              />
            </>
          )}

          {/* Model Initialization Failure OR Camera Error Overlay */}
          {(cameraError || cameraStatus === 'MODEL_INITIALIZATION_FAILED') && (
            <div className="relative z-20 flex flex-col items-center p-3 text-center space-y-1.5 max-w-sm bg-stone-900/90 rounded-xl border border-rose-500/60">
              <div className="w-9 h-9 rounded-full bg-rose-500/20 border-2 border-rose-400 flex items-center justify-center text-rose-400">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <p className="text-xs font-bold text-rose-300">
                {cameraStatus === 'MODEL_INITIALIZATION_FAILED'
                  ? 'MODEL_INITIALIZATION_FAILED'
                  : 'Camera Unavailable'}
              </p>
              <p className="text-[11px] text-stone-300 leading-tight">
                {cameraError || 'YuNet/SFace ONNX runtime failed to initialize. Use RFID or manual search.'}
              </p>
              <ClayButton variant="secondary" size="sm" onClick={retryCamera} className="text-xs mt-1">
                Retry Camera &amp; Models
              </ClayButton>
            </div>
          )}

          {!cameraError &&
            cameraStatus !== 'MODEL_INITIALIZATION_FAILED' &&
            (effectiveStatus === 'WAITING_FOR_FACE' ||
              (!isCameraActive && faceState.status === 'WAITING_FOR_FACE')) && (
              <div className="relative z-10 flex flex-col items-center space-y-2 p-3 text-center">
                <div className="w-12 h-12 rounded-full border-2 border-dashed border-dfarm-orange/70 flex items-center justify-center animate-pulse">
                  <Camera className="w-5 h-5 text-dfarm-orange" />
                </div>
                <p className="text-xs text-stone-200 font-medium tracking-wide">
                  {isCameraActive
                    ? 'Align face in camera or tap RFID card'
                    : 'Camera standby — tap RFID, enter code, or start camera'}
                </p>
                <span className="text-[10px] text-stone-400 font-mono">
                  Templates Loaded: {enrolledTemplates.length} • ONNX: {modelsReady ? 'READY' : 'STANDBY'}
                </span>
              </div>
            )}

          {(effectiveStatus === 'MATCHING_CUSTOMER' || faceState.status === 'EMBEDDING_GENERATED') && (
            <div className="relative z-20 flex flex-col items-center space-y-2 bg-stone-900/80 p-2.5 rounded-xl border border-cyan-500/40">
              <div className="w-5 h-5 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin" />
              <p className="text-xs text-cyan-300 font-mono">Matching Dairy Biometric Vector...</p>
            </div>
          )}

          {effectiveStatus === 'CUSTOMER_MATCHED' && activeCustomer && (
            <div className="relative z-20 flex flex-col items-center p-2.5 text-center space-y-1.5 bg-stone-900/85 rounded-xl border border-emerald-500/50 backdrop-blur-sm max-w-xs shadow-lg">
              <div className="w-9 h-9 rounded-full bg-emerald-500/20 border-2 border-emerald-400 flex items-center justify-center text-emerald-400">
                <CheckCircle className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-bold text-emerald-300">{activeCustomer.fullName}</p>
                <p className="text-[11px] text-stone-300 font-mono">
                  Code: {activeCustomer.customerCode || activeCustomer.farmerCode} •{' '}
                  {isCameraActive ? cameraConfidence : faceState.confidenceScore}% Match
                </p>
              </div>
            </div>
          )}

          {effectiveStatus === 'UNKNOWN_PERSON' && (
            <div className="relative z-20 flex flex-col items-center p-2.5 text-center space-y-1.5 bg-stone-900/85 rounded-xl border border-rose-500/50 backdrop-blur-sm max-w-xs shadow-lg">
              <div className="w-9 h-9 rounded-full bg-rose-500/20 border-2 border-rose-400 flex items-center justify-center text-rose-400">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-bold text-rose-300">Unrecognized Face</p>
                <p className="text-[10px] text-stone-300">
                  Not matched in dairy directory. Use RFID, manual lookup, or Register New Customer.
                </p>
              </div>
            </div>
          )}

          {rfidState.status === 'MATCHED' && rfidState.matchedCustomer && (
            <div className="relative z-20 flex flex-col items-center p-2.5 text-center space-y-1.5 bg-stone-900/85 rounded-xl border border-orange-500/50 backdrop-blur-sm max-w-xs">
              <div className="w-9 h-9 rounded-full bg-orange-500/20 border-2 border-dfarm-orange flex items-center justify-center text-dfarm-orange">
                <Radio className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-bold text-orange-200">{rfidState.matchedCustomer.fullName}</p>
                <p className="text-[10px] text-stone-300 font-mono">
                  Card: {rfidState.cardUid} • Code: {rfidState.matchedCustomer.customerCode}
                </p>
              </div>
            </div>
          )}

          <div className="absolute bottom-1.5 left-2 px-2 py-0.5 rounded bg-black/70 text-[10px] text-stone-300 font-mono border border-stone-700 z-20">
            {isCameraActive ? 'LIVE CAM' : 'STANDBY'} •{' '}
            {modelsReady ? `Latency: ${isCameraActive ? cameraLatency : faceState.latencyMs}ms` : 'Models Standby'}
          </div>
        </div>
      </ClayCard>

      <RegisterProvisionalCustomerModal
        isOpen={showRegisterModal}
        onClose={() => setShowRegisterModal(false)}
        onRegistered={(created) => onCustomerSelected(created, 'PROVISIONAL_OFFLINE')}
      />
    </>
  )
}
