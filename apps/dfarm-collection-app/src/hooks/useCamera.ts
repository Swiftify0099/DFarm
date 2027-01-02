// DFarm Collection App — Real Browser Camera & Live Face Processing Pipeline
// Integrates HTML5 MediaDevices with OpenCV YuNet & SFace INT8 ONNX Engine
//
// FIX: DFARM-COLLECTION-CAMERA-PLAY-INTERRUPTED
// Root causes corrected:
//   1. Added initGenRef (generation counter) — stale async ops cannot mutate latest session state.
//   2. startCamera is fully idempotent — concurrent calls are blocked with isStartingRef guard.
//   3. initModels() is decoupled from startCamera() to prevent state-change re-render races.
//   4. video.srcObject is only assigned once per initialization generation — no repeated assignment.
//   5. video.load() is never called; autoplay + muted + playsInline attributes handle media source.
//   6. The loadedmetadata/canplay event drives play() — not an immediate call after srcObject assignment.
//   7. onFaceStateChange callback dependency removed from frame-loop effect to prevent loop restarts.
//   8. Teardown uses generation ID to avoid clearing a newer session's stream.

import { useState, useRef, useEffect, useCallback } from 'react'
import type {
  FaceRecognitionStatus,
  FaceDetectionBoundingBox,
  CustomerIdentity,
  FaceRecognitionState,
} from '@/types'
import { yuNetDetector, sFaceEmbedder, DairyFaceMatcher, computeCosineSimilarity, type EnrolledFaceTemplate } from '@/face-ai'
import { identityApi } from '@/api/client'

export const LOCAL_FACE_INFERENCE_INTERVAL_MS = 600
/** Tunable per-face cooldown preventing excessive POST /identity/face/match requests (5–10s range). */
export const ONLINE_FACE_MATCH_COOLDOWN_MS = 8_000
/** In-memory cosine similarity threshold to deduplicate repeated unknown face embeddings. */
export const ONLINE_FACE_DEDUPE_SIMILARITY_THRESHOLD = 0.65
const MAX_RECENT_UNKNOWN_FACE_ATTEMPTS = 8

interface UnknownFaceAttemptEntry {
  embedding: number[]
  attemptedAtMs: number
  dairyId: string
  centerId: string | null
}

const ONLINE_BLOCKED_REASONS = new Set([
  'AMBIGUOUS_SEPARATION_BELOW_MARGIN',
  'CROSS_DAIRY_BLOCKED',
  'CENTER_MISMATCH',
  'CUSTOMER_NOT_ACTIVE',
])

function buildFaceScopeKey(dairyId: string | null | undefined, centerId: string | null | undefined): string {
  return `${(dairyId || '').trim().toLowerCase()}|${(centerId || '').trim().toLowerCase()}`
}

interface UseCameraProps {
  activeDairyId: string | null
  activeCenterId?: string | null
  enrolledTemplates: EnrolledFaceTemplate[]
  customersMap: Map<string, CustomerIdentity>
  onCustomerMatched?: (customer: CustomerIdentity) => void
  onUnknownPerson?: () => void
  onFaceStateChange?: (state: Partial<FaceRecognitionState>) => void
  isRecognitionLocked?: boolean
  onFacePresence?: (facesCount: number) => void
}

export function useCamera({
  activeDairyId,
  activeCenterId = null,
  enrolledTemplates,
  customersMap,
  onCustomerMatched,
  onUnknownPerson,
  onFaceStateChange,
  isRecognitionLocked = false,
  onFacePresence,
}: UseCameraProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const animFrameRef = useRef<number | null>(null)
  const isProcessingRef = useRef<boolean>(false)
  const lastMatchTimeRef = useRef<number>(0)
  const lastMatchedIdRef = useRef<string | null>(null)
  const isCameraActiveRef = useRef<boolean>(false)
  const activeScopeRef = useRef<string>(buildFaceScopeKey(activeDairyId, activeCenterId))
  const onlineMatchInFlightRef = useRef<boolean>(false)
  const onlineMatchAbortRef = useRef<AbortController | null>(null)
  const onlineMatchSeqRef = useRef<number>(0)
  // Ephemeral in-memory dedupe ring buffer — NEVER persisted to storage and NEVER logged.
  const recentUnknownFaceAttemptsRef = useRef<UnknownFaceAttemptEntry[]>([])

  const abortOnlineFaceMatch = useCallback((clearCache = false) => {
    onlineMatchSeqRef.current += 1
    if (onlineMatchAbortRef.current) {
      try { onlineMatchAbortRef.current.abort() } catch { /* ignore */ }
      onlineMatchAbortRef.current = null
    }
    onlineMatchInFlightRef.current = false
    if (clearCache) {
      recentUnknownFaceAttemptsRef.current = []
    }
  }, [])

  const isEmbeddingInOnlineCooldown = useCallback(
    (embedding: number[], dairyId: string, centerId: string | null, nowMs: number): boolean => {
      const normalizedDairy = dairyId.trim().toLowerCase()
      const normalizedCenter = centerId ? centerId.trim().toLowerCase() : null
      // Prune expired entries first
      recentUnknownFaceAttemptsRef.current = recentUnknownFaceAttemptsRef.current.filter(
        (entry) => nowMs - entry.attemptedAtMs < ONLINE_FACE_MATCH_COOLDOWN_MS
      )
      for (const entry of recentUnknownFaceAttemptsRef.current) {
        if (entry.dairyId !== normalizedDairy || entry.centerId !== normalizedCenter) continue
        const sim = computeCosineSimilarity(embedding, entry.embedding)
        if (sim >= ONLINE_FACE_DEDUPE_SIMILARITY_THRESHOLD) {
          return true
        }
      }
      return false
    },
    []
  )

  const recordUnknownOnlineAttempt = useCallback(
    (embedding: number[], dairyId: string, centerId: string | null, nowMs: number): void => {
      const normalizedDairy = dairyId.trim().toLowerCase()
      const normalizedCenter = centerId ? centerId.trim().toLowerCase() : null
      // Update existing similar entry timestamp if present; otherwise append a bounded in-memory copy
      const existing = recentUnknownFaceAttemptsRef.current.find(
        (entry) =>
          entry.dairyId === normalizedDairy &&
          entry.centerId === normalizedCenter &&
          computeCosineSimilarity(embedding, entry.embedding) >= ONLINE_FACE_DEDUPE_SIMILARITY_THRESHOLD
      )
      if (existing) {
        existing.attemptedAtMs = nowMs
        return
      }
      recentUnknownFaceAttemptsRef.current.push({
        embedding: embedding.slice(),
        attemptedAtMs: nowMs,
        dairyId: normalizedDairy,
        centerId: normalizedCenter,
      })
      if (recentUnknownFaceAttemptsRef.current.length > MAX_RECENT_UNKNOWN_FACE_ATTEMPTS) {
        recentUnknownFaceAttemptsRef.current.shift()
      }
    },
    []
  )

  // FIX: Generation counter — incremented on every new init attempt.
  // Any async op that began on generation N will check before writing state.
  const initGenRef = useRef<number>(0)

  // FIX: Idempotency guard — only one concurrent startCamera allowed.
  const isStartingRef = useRef<boolean>(false)

  // FIX: Keep stable ref to callbacks so frame-loop effect does not restart on
  // every render when parent re-creates inline functions.
  const onCustomerMatchedRef = useRef(onCustomerMatched)
  const onUnknownPersonRef = useRef(onUnknownPerson)
  const onFaceStateChangeRef = useRef(onFaceStateChange)
  const isRecognitionLockedRef = useRef(isRecognitionLocked)
  const onFacePresenceRef = useRef(onFacePresence)

  useEffect(() => { onCustomerMatchedRef.current = onCustomerMatched }, [onCustomerMatched])
  useEffect(() => { onUnknownPersonRef.current = onUnknownPerson }, [onUnknownPerson])
  useEffect(() => { onFaceStateChangeRef.current = onFaceStateChange }, [onFaceStateChange])
  useEffect(() => { isRecognitionLockedRef.current = isRecognitionLocked }, [isRecognitionLocked])
  useEffect(() => { onFacePresenceRef.current = onFacePresence }, [onFacePresence])

  const [status, setStatus] = useState<FaceRecognitionStatus>('IDLE')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [boundingBox, setBoundingBox] = useState<FaceDetectionBoundingBox | null>(null)
  const [matchedCustomer, setMatchedCustomer] = useState<CustomerIdentity | null>(null)
  const [confidenceScore, setConfidenceScore] = useState<number>(0)
  const [latencyMs, setLatencyMs] = useState<number>(14)
  const [isCameraActive, setIsCameraActive] = useState<boolean>(false)
  const [modelsReady, setModelsReady] = useState<boolean>(false)

  useEffect(() => {
    isCameraActiveRef.current = isCameraActive
  }, [isCameraActive])

  // Abort any in-flight online match and wipe ephemeral dedupe buffer on dairy/center switch.
  useEffect(() => {
    const nextScope = buildFaceScopeKey(activeDairyId, activeCenterId)
    if (activeScopeRef.current !== nextScope) {
      activeScopeRef.current = nextScope
      abortOnlineFaceMatch(true)
      lastMatchTimeRef.current = 0
      lastMatchedIdRef.current = null
      setMatchedCustomer(null)
      setConfidenceScore(0)
    }
  }, [activeDairyId, activeCenterId, abortOnlineFaceMatch])

  // ─── 1. Initialize Neural Models (independent of camera stream) ───────────
  // Fails closed if either YuNet detector or SFace embedder fails to initialize.
  const initModels = useCallback(async (): Promise<boolean> => {
    if (modelsReady && yuNetDetector.isModelReady() && sFaceEmbedder.isModelReady()) {
      return true
    }
    setStatus('MODELS_LOADING')
    onFaceStateChangeRef.current?.({
      status: 'MODELS_LOADING',
      modelLoaded: false,
    })
    try {
      const [detectorOk, embedderOk] = await Promise.all([
        yuNetDetector.initialize(),
        sFaceEmbedder.initialize(),
      ])
      if (!detectorOk || !embedderOk) {
        const detErr = yuNetDetector.getLoadError()
        const embErr = sFaceEmbedder.getLoadError()
        const detail = [
          !detectorOk ? `YuNet (${detErr || 'load failed'})` : null,
          !embedderOk ? `SFace (${embErr || 'load failed'})` : null,
        ]
          .filter(Boolean)
          .join(', ')
        setModelsReady(false)
        setStatus('MODEL_INITIALIZATION_FAILED')
        setErrorMessage(`Face recognition model initialization failed: ${detail}. Use RFID or manual lookup, or retry.`)
        onFaceStateChangeRef.current?.({
          status: 'MODEL_INITIALIZATION_FAILED',
          modelLoaded: false,
          boundingBox: null,
          matchedCustomer: null,
        })
        return false
      }
      setModelsReady(true)
      setErrorMessage(null)
      setStatus('MODELS_READY')
      onFaceStateChangeRef.current?.({
        status: 'MODELS_READY',
        modelLoaded: true,
      })
      return true
    } catch (err: any) {
      setModelsReady(false)
      setStatus('MODEL_INITIALIZATION_FAILED')
      setErrorMessage(err?.message || 'Face recognition models failed to initialize.')
      onFaceStateChangeRef.current?.({
        status: 'MODEL_INITIALIZATION_FAILED',
        modelLoaded: false,
        boundingBox: null,
        matchedCustomer: null,
      })
      return false
    }
  }, [modelsReady])

  // ─── 2. Stop Camera cleanly ───────────────────────────────────────────────
  // FIX: Accepts an optional ownerGen so the cleanup only releases the stream
  // that belongs to the matching generation, preventing a late StrictMode
  // cleanup from killing a freshly-created stream.
  const stopCameraInternal = useCallback((ownerGen?: number) => {
    // If called for a specific generation that is no longer current, skip.
    if (ownerGen !== undefined && ownerGen !== initGenRef.current) return

    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current)
      animFrameRef.current = null
    }
    abortOnlineFaceMatch(true)

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try { track.stop() } catch { /* ignore */ }
      })
      streamRef.current = null
    }

    if (videoRef.current) {
      // Pause before clearing srcObject to avoid AbortError on inflight play promises.
      try { videoRef.current.pause() } catch { /* ignore */ }
      videoRef.current.srcObject = null
    }

    isStartingRef.current = false
    isCameraActiveRef.current = false
    setIsCameraActive(false)
    setStatus('IDLE')
    setBoundingBox(null)
    onFaceStateChangeRef.current?.({
      status: 'IDLE',
      boundingBox: null,
      confidenceScore: 0,
      matchedCustomer: null,
      unknownPersonAlert: false,
    })
  }, [abortOnlineFaceMatch])

  // Public stopCamera (always stops the current generation).
  const stopCamera = useCallback(() => {
    // Advance the generation so any inflight start aborts itself.
    initGenRef.current += 1
    stopCameraInternal()
  }, [stopCameraInternal])

  // ─── 3. Start Camera ──────────────────────────────────────────────────────
  const startCamera = useCallback(async (): Promise<boolean> => {
    // FIX: Idempotency — block concurrent starts.
    if (isStartingRef.current) {
      console.warn('[Camera] startCamera called while already starting — ignored.')
      return false
    }
    isStartingRef.current = true

    // FIX: Advance generation. All async continuations below check myGen === initGenRef.current.
    const myGen = initGenRef.current + 1
    initGenRef.current = myGen

    setErrorMessage(null)
    setStatus('CAMERA_STARTING')

    // FIX: Security context check
    const isSecure =
      location.protocol === 'https:' ||
      location.hostname === 'localhost' ||
      location.hostname === '127.0.0.1'
    if (!isSecure) {
      isStartingRef.current = false
      setStatus('CAMERA_UNAVAILABLE')
      setErrorMessage('Camera requires HTTPS or localhost. Current context is insecure.')
      return false
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      isStartingRef.current = false
      setStatus('CAMERA_UNAVAILABLE')
      setErrorMessage('Browser does not support camera access (getUserMedia unavailable or insecure context).')
      return false
    }

    if (!videoRef.current) {
      isStartingRef.current = false
      setStatus('INITIALIZATION_FAILED')
      setErrorMessage('Video element is not mounted. Cannot start camera.')
      return false
    }

    try {
      // Kick off ONNX model loading without blocking camera permission prompt
      void initModels()

      setStatus('REQUESTING_PERMISSION')

      const constraints: MediaStreamConstraints = {
        video: {
          width: { ideal: 1280, min: 640 },
          height: { ideal: 720, min: 480 },
          facingMode: 'user',
        },
        audio: false,
      }

      const stream = await navigator.mediaDevices.getUserMedia(constraints)

      // FIX: Check generation after each await — StrictMode or repeated clicks may have
      // advanced the counter while getUserMedia was pending.
      if (myGen !== initGenRef.current) {
        // A newer start (or stop) has taken control. Release this stale stream.
        stream.getTracks().forEach((t) => { try { t.stop() } catch { /* ignore */ } })
        isStartingRef.current = false
        return false
      }

      setStatus('CONNECTING')

      // FIX: Store stream before assigning to video.
      streamRef.current = stream

      const video = videoRef.current
      if (!video) {
        // Video element was unmounted during getUserMedia.
        stream.getTracks().forEach((t) => { try { t.stop() } catch { /* ignore */ } })
        streamRef.current = null
        isStartingRef.current = false
        setStatus('INITIALIZATION_FAILED')
        setErrorMessage('Video element unmounted before stream could be assigned.')
        return false
      }

      // FIX: Set required attributes BEFORE assigning srcObject.
      video.muted = true
      video.playsInline = true
      // autoplay is set via JSX attribute; ensure it is also set programmatically.
      video.autoplay = true

      // FIX: Only assign srcObject if it is different from the current stream.
      // This avoids triggering a new load event that would interrupt play().
      if (video.srcObject !== stream) {
        video.srcObject = stream
      }

      setStatus('WAITING_FOR_VIDEO_METADATA')

      // FIX: Wait for the browser to signal readiness via events before calling play().
      // Using loadedmetadata or canplay — whichever fires first.
      await new Promise<void>((resolve, reject) => {
        if (myGen !== initGenRef.current) {
          reject(new DOMException('Aborted — newer generation started', 'AbortError'))
          return
        }

        // If metadata is already loaded (e.g., stream was reassigned to same element), resolve immediately.
        if (video.readyState >= 1) {
          resolve()
          return
        }

        const onReady = () => {
          video.removeEventListener('loadedmetadata', onReady)
          video.removeEventListener('canplay', onReady)
          video.removeEventListener('error', onError)
          resolve()
        }

        const onError = (_e: Event) => {
          video.removeEventListener('loadedmetadata', onReady)
          video.removeEventListener('canplay', onReady)
          video.removeEventListener('error', onError)
          reject(new Error('Video element error while waiting for metadata'))
        }

        video.addEventListener('loadedmetadata', onReady)
        video.addEventListener('canplay', onReady)
        video.addEventListener('error', onError)

        // Safety timeout — if neither event fires within 8 seconds, reject.
        setTimeout(() => {
          video.removeEventListener('loadedmetadata', onReady)
          video.removeEventListener('canplay', onReady)
          video.removeEventListener('error', onError)
          reject(new Error('Video metadata timeout — no loadedmetadata/canplay event within 8 seconds'))
        }, 8000)
      })

      // FIX: Check generation again after the event-wait await.
      if (myGen !== initGenRef.current) {
        isStartingRef.current = false
        return false
      }

      setStatus('STARTING_PLAYBACK')

      // FIX: Call play() exactly once. Never call load() on a live MediaStream.
      try {
        await video.play()
      } catch (playErr: any) {
        // FIX: If the play() promise rejects because a newer operation started,
        // and our generation is still current, treat as a real error.
        // If our generation is stale, silently exit.
        if (myGen !== initGenRef.current) {
          isStartingRef.current = false
          return false
        }
        // AbortError from an interrupted play is typically not a user-visible hardware failure;
        // try once more after a short pause.
        if (playErr.name === 'AbortError') {
          await new Promise((r) => setTimeout(r, 150))
          if (myGen !== initGenRef.current) {
            isStartingRef.current = false
            return false
          }
          await video.play()
        } else {
          throw playErr
        }
      }

      // FIX: Verify actual playing state and nonzero dimensions.
      if (myGen !== initGenRef.current) {
        isStartingRef.current = false
        return false
      }

      if (video.paused || video.ended) {
        throw new Error('Video did not enter playing state after play() resolved.')
      }

      // Dimensions may not be nonzero immediately on some browsers — wait up to 2 seconds.
      if (video.videoWidth === 0 || video.videoHeight === 0) {
        await new Promise<void>((resolve) => {
          let attempts = 0
          const check = () => {
            if (video.videoWidth > 0 && video.videoHeight > 0) { resolve(); return }
            if (++attempts >= 20) { resolve(); return } // proceed even if zero — frame loop will handle
            setTimeout(check, 100)
          }
          check()
        })
      }

      if (myGen !== initGenRef.current) {
        isStartingRef.current = false
        return false
      }

      isStartingRef.current = false
      setIsCameraActive(true)
      const modelsOk = await initModels()
      if (myGen !== initGenRef.current) return false
      setStatus(modelsOk ? 'WAITING_FOR_FACE' : 'MODEL_INITIALIZATION_FAILED')
      return modelsOk

    } catch (err: any) {
      // FIX: Only update state if this generation is still current.
      if (myGen !== initGenRef.current) {
        isStartingRef.current = false
        return false
      }

      isStartingRef.current = false
      console.error('[Camera] Initialization error:', err)

      // FIX: Classify errors properly.
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        setStatus('CAMERA_PERMISSION_REQUIRED')
        setErrorMessage('Camera access was denied. Please grant camera permission in your browser settings.')
      } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        setStatus('CAMERA_UNAVAILABLE')
        setErrorMessage('No camera device detected on this workstation.')
      } else if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
        setStatus('CAMERA_ALREADY_IN_USE')
        setErrorMessage('Camera is currently in use by another application or tab.')
      } else if (err.name === 'OverconstrainedError' || err.name === 'ConstraintNotSatisfiedError') {
        setStatus('CAMERA_ERROR')
        setErrorMessage('Camera does not support the requested resolution. Try adjusting video constraints.')
      } else if (err.name === 'AbortError') {
        setStatus('INITIALIZATION_FAILED')
        setErrorMessage('Camera initialization was aborted. Please retry.')
      } else if (err.message?.includes('metadata timeout')) {
        setStatus('INITIALIZATION_FAILED')
        setErrorMessage('Camera stream started but video did not become ready. Check browser and camera device.')
      } else {
        setStatus('CAMERA_ERROR')
        setErrorMessage(err.message || 'Failed to initialize hardware camera.')
      }
      return false
    }
  }, [initModels])

  // ─── 4. Retry Camera ──────────────────────────────────────────────────────
  const retryCamera = useCallback(async (): Promise<boolean> => {
    // FIX: Clean up previous failed attempt, then start fresh.
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current)
      animFrameRef.current = null
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => { try { t.stop() } catch { /* ignore */ } })
      streamRef.current = null
    }
    if (videoRef.current) {
      try { videoRef.current.pause() } catch { /* ignore */ }
      videoRef.current.srcObject = null
    }
    isStartingRef.current = false
    setIsCameraActive(false)
    setStatus('IDLE')
    setErrorMessage(null)
    setBoundingBox(null)

    // Brief pause to allow DOM/browser cleanup before re-requesting.
    await new Promise((r) => setTimeout(r, 200))
    return startCamera()
  }, [startCamera])

  // ─── 5. Frame Inference Loop ──────────────────────────────────────────────
  // FIX: Does NOT list onCustomerMatched / onUnknownPerson / onFaceStateChange
  // in the effect deps — uses stable refs instead to prevent loop restarts.
  useEffect(() => {
    if (!isCameraActive || !modelsReady) return

    let isMounted = true

    const processFrame = async () => {
      if (!isMounted || !isCameraActive || isProcessingRef.current) {
        if (isMounted && isCameraActive) {
          animFrameRef.current = requestAnimationFrame(processFrame)
        }
        return
      }

      const video = videoRef.current
      if (!video || video.readyState < 2 || video.paused || video.ended) {
        animFrameRef.current = requestAnimationFrame(processFrame)
        return
      }

      isProcessingRef.current = true

      try {
        const startT = performance.now()

        // 1. Face Detection via OpenCV YuNet
        const faces = await yuNetDetector.detect(video)

        if (!isMounted) return

        // Notify Face-Presence Release Gate of detected faces count
        onFacePresenceRef.current?.(faces.length)

        if (faces.length === 0) {
          setBoundingBox(null)
          setStatus((prev) => (prev === 'CUSTOMER_MATCHED' ? prev : 'WAITING_FOR_FACE'))
          onFaceStateChangeRef.current?.({
            status: 'WAITING_FOR_FACE',
            boundingBox: null,
            unknownPersonAlert: false,
          })
        } else {
          // Select largest / closest prominent face (max bounding box area)
          const topFace = faces.reduce((largest, candidate) => {
            const largestArea = largest.boundingBox.width * largest.boundingBox.height
            const candidateArea = candidate.boundingBox.width * candidate.boundingBox.height
            return candidateArea > largestArea ? candidate : largest
          }, faces[0]!)
          const currentBox: FaceDetectionBoundingBox = {
            x: topFace.boundingBox.x,
            y: topFace.boundingBox.y,
            width: topFace.boundingBox.width,
            height: topFace.boundingBox.height,
            confidence: topFace.confidence,
            landmarks: [
              [topFace.landmarks.rightEye.x, topFace.landmarks.rightEye.y],
              [topFace.landmarks.leftEye.x, topFace.landmarks.leftEye.y],
              [topFace.landmarks.noseTip.x, topFace.landmarks.noseTip.y],
              [topFace.landmarks.rightMouthCorner.x, topFace.landmarks.rightMouthCorner.y],
              [topFace.landmarks.leftMouthCorner.x, topFace.landmarks.leftMouthCorner.y],
            ],
          }
          setBoundingBox(currentBox)

          // CAMERA RECOGNITION LOCK:
          // When a collection is active or waiting for previous face to clear,
          // keep the live video preview and bounding box running, but PAUSE
          // SFace feature extraction and customer matching.
          if (isRecognitionLockedRef.current) {
            return
          }

          const now = Date.now()
          if (now - lastMatchTimeRef.current >= LOCAL_FACE_INFERENCE_INTERVAL_MS && activeDairyId) {
            setStatus('MATCHING_CUSTOMER')
            onFaceStateChangeRef.current?.({
              status: 'MATCHING_CUSTOMER',
              modelLoaded: true,
              boundingBox: currentBox,
            })

            // 2. Generate 128-D SFace embedding strictly via initialized ONNX model
            const { embedding, latencyMs: embLatency } = await sFaceEmbedder.generateEmbedding(
              video,
              topFace
            )

            if (!isMounted || !isCameraActiveRef.current || isRecognitionLockedRef.current) {
              return
            }

            // 3. Dairy- & center-scoped matching against locally decrypted templates
            const matchRes = DairyFaceMatcher.match(
              embedding,
              activeDairyId,
              enrolledTemplates,
              customersMap,
              undefined,
              { activeCenterId }
            )

            const totalLatency = Math.round(performance.now() - startT + embLatency)
            setLatencyMs(totalLatency)
            lastMatchTimeRef.current = Date.now()

            if (matchRes.isMatch && matchRes.matchedCustomer) {
              // Cancel any obsolete fallback request once local recognition matches cleanly.
              abortOnlineFaceMatch(false)

              setMatchedCustomer(matchRes.matchedCustomer)
              setConfidenceScore(matchRes.confidenceScore)
              setStatus('CUSTOMER_MATCHED')

              onFaceStateChangeRef.current?.({
                status: 'CUSTOMER_MATCHED',
                boundingBox: currentBox,
                confidenceScore: matchRes.confidenceScore,
                matchedCustomer: matchRes.matchedCustomer,
                unknownPersonAlert: false,
                latencyMs: totalLatency,
                modelLoaded: true,
              })

              if (lastMatchedIdRef.current !== matchRes.matchedCustomer.id) {
                lastMatchedIdRef.current = matchRes.matchedCustomer.id
                onCustomerMatchedRef.current?.(matchRes.matchedCustomer)
              }
            } else {
              setConfidenceScore(matchRes.confidenceScore)
              setStatus('UNKNOWN_PERSON')

              onFaceStateChangeRef.current?.({
                status: 'UNKNOWN_PERSON',
                boundingBox: currentBox,
                confidenceScore: matchRes.confidenceScore,
                matchedCustomer: null,
                unknownPersonAlert: true,
                latencyMs: totalLatency,
                modelLoaded: true,
              })

              if (lastMatchedIdRef.current !== 'UNKNOWN') {
                lastMatchedIdRef.current = 'UNKNOWN'
                onUnknownPersonRef.current?.()
              }

              // 4. Separate, guarded online fallback:
              // - Single in-flight request max
              // - Per-face cooldown + in-memory embedding similarity deduplication
              // - Aborted on camera stop, dairy/center switch, unmount, or valid local match
              // - Blocked on ambiguity / cross-dairy / center mismatch / inactive customer denials
              const reasonBlocked = Boolean(
                matchRes.rejectionReason && ONLINE_BLOCKED_REASONS.has(matchRes.rejectionReason)
              )
              const canAttemptOnline =
                !reasonBlocked &&
                !isRecognitionLockedRef.current &&
                isCameraActiveRef.current &&
                Boolean(activeDairyId) &&
                typeof navigator !== 'undefined' &&
                navigator.onLine &&
                !onlineMatchInFlightRef.current &&
                !isEmbeddingInOnlineCooldown(embedding, activeDairyId, activeCenterId || null, Date.now())

              if (canAttemptOnline) {
                const attemptDairyId = activeDairyId
                const attemptCenterId = activeCenterId || null
                const attemptScope = buildFaceScopeKey(attemptDairyId, attemptCenterId)
                const attemptTimeMs = Date.now()
                const reqSeq = onlineMatchSeqRef.current + 1
                onlineMatchSeqRef.current = reqSeq
                const abortController = new AbortController()
                onlineMatchAbortRef.current = abortController
                onlineMatchInFlightRef.current = true
                recordUnknownOnlineAttempt(embedding, attemptDairyId, attemptCenterId, attemptTimeMs)

                void identityApi
                  .matchFace(embedding, attemptDairyId, attemptCenterId || undefined, {
                    signal: abortController.signal,
                  })
                  .then((onlineRes) => {
                    if (
                      abortController.signal.aborted ||
                      reqSeq !== onlineMatchSeqRef.current ||
                      !isMounted ||
                      !isCameraActiveRef.current ||
                      isRecognitionLockedRef.current ||
                      activeScopeRef.current !== attemptScope
                    ) {
                      return
                    }
                    if (!onlineRes || !onlineRes.isMatch || !onlineRes.matchedCustomer) {
                      return
                    }
                    const matchedCust = onlineRes.matchedCustomer
                    const dairyOk =
                      !matchedCust.dairyId ||
                      matchedCust.dairyId.trim().toLowerCase() === attemptDairyId.trim().toLowerCase()
                    const centerOk =
                      !attemptCenterId ||
                      !matchedCust.centerId ||
                      matchedCust.centerId.trim().toLowerCase() === attemptCenterId.trim().toLowerCase()
                    if (!dairyOk || !centerOk || matchedCust.status !== 'ACTIVE') {
                      return
                    }

                    const score =
                      onlineRes.confidenceScore || Math.round((onlineRes.similarity || 0.95) * 100)
                    setMatchedCustomer(matchedCust)
                    setConfidenceScore(score)
                    setStatus('CUSTOMER_MATCHED')

                    onFaceStateChangeRef.current?.({
                      status: 'CUSTOMER_MATCHED',
                      boundingBox: currentBox,
                      confidenceScore: score,
                      matchedCustomer: matchedCust,
                      unknownPersonAlert: false,
                      latencyMs: Math.round(performance.now() - startT + embLatency),
                      modelLoaded: true,
                    })

                    if (lastMatchedIdRef.current !== matchedCust.id) {
                      lastMatchedIdRef.current = matchedCust.id
                      onCustomerMatchedRef.current?.(matchedCust)
                    }
                  })
                  .catch(() => {
                    // Offline, aborted, or unreachable — stay cleanly on UNKNOWN_PERSON
                  })
                  .finally(() => {
                    if (onlineMatchSeqRef.current === reqSeq) {
                      onlineMatchAbortRef.current = null
                      onlineMatchInFlightRef.current = false
                    }
                  })
              }
            }
          }
        }
      } catch (err: any) {
        console.warn('[Camera] Inference frame error:', err)
      } finally {
        isProcessingRef.current = false
        if (isMounted && isCameraActive) {
          animFrameRef.current = requestAnimationFrame(processFrame)
        }
      }
    }

    animFrameRef.current = requestAnimationFrame(processFrame)

    return () => {
      isMounted = false
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current)
        animFrameRef.current = null
      }
    }
    // FIX: Callbacks intentionally excluded — accessed via stable refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isCameraActive,
    modelsReady,
    activeDairyId,
    activeCenterId,
    enrolledTemplates,
    customersMap,
    abortOnlineFaceMatch,
    isEmbeddingInOnlineCooldown,
    recordUnknownOnlineAttempt,
  ])

  // ─── 6. Teardown on unmount ───────────────────────────────────────────────
  // FIX: Uses stopCameraInternal() with no ownerGen arg — always cleans up on unmount.
  useEffect(() => {
    return () => {
      // Advance generation so any inflight start aborts.
      initGenRef.current += 1
      stopCameraInternal()
    }
  }, [stopCameraInternal])

  // ─── 7. Reset Match ───────────────────────────────────────────────────────
  const resetMatch = useCallback(() => {
    abortOnlineFaceMatch(false)
    setMatchedCustomer(null)
    setBoundingBox(null)
    setConfidenceScore(0)
    lastMatchedIdRef.current = null
    lastMatchTimeRef.current = 0
    const newStatus: FaceRecognitionStatus = isCameraActive ? 'WAITING_FOR_FACE' : 'IDLE'
    setStatus(newStatus)
    onFaceStateChangeRef.current?.({
      status: newStatus,
      boundingBox: null,
      confidenceScore: 0,
      matchedCustomer: null,
      unknownPersonAlert: false,
    })
  }, [isCameraActive, abortOnlineFaceMatch])

  return {
    videoRef,
    isCameraActive,
    status,
    errorMessage,
    boundingBox,
    matchedCustomer,
    confidenceScore,
    latencyMs,
    modelsReady,
    startCamera,
    stopCamera,
    retryCamera,
    resetMatch,
  }
}
