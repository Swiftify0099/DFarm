import React, { useState, useRef, useEffect, useCallback } from 'react'
import { ClayModal, ClayInput, ClayButton, ClayBadge } from '@/components/ui'
import { useHardware } from '@/context/HardwareContext'
import { pwaService } from '@/services/pwa-service'
import {
  yuNetDetector,
  sFaceEmbedder,
  normalizeL2,
  isFiniteEmbedding,
  FACE_MODEL_MANIFEST,
} from '@/face-ai'
import type { CustomerIdentity, MilkCategory } from '@/types'
import {
  UserPlus,
  ShieldCheck,
  AlertCircle,
  Check,
  Camera,
  VideoOff,
  Building,
  CheckCircle2,
} from 'lucide-react'

interface RegisterProvisionalCustomerModalProps {
  isOpen: boolean
  onClose: () => void
  onRegistered?: (customer: CustomerIdentity) => void
}

export const RegisterProvisionalCustomerModal: React.FC<RegisterProvisionalCustomerModalProps> = ({
  isOpen,
  onClose,
  onRegistered,
}) => {
  const { registerProvisionalCustomerOffline, isNetworkOnline } = useHardware()

  const [fullName, setFullName] = useState('')
  const [mobileNumber, setMobileNumber] = useState('')
  const [village, setVillage] = useState('')
  const [cowAllowed, setCowAllowed] = useState(true)
  const [buffaloAllowed, setBuffaloAllowed] = useState(false)
  const [rfidCardUid, setRfidCardUid] = useState('')

  // Real Face Biometrics State (YuNet + SFace 128-D)
  const [faceConsentAccepted, setFaceConsentAccepted] = useState(false)
  const [faceEmbedding, setFaceEmbedding] = useState<number[] | null>(null)
  const [faceQualityScore, setFaceQualityScore] = useState<number | null>(null)
  const [isCameraOpen, setIsCameraOpen] = useState(false)
  const [isCapturingFace, setIsCapturingFace] = useState(false)
  const [cameraStatusMsg, setCameraStatusMsg] = useState<string | null>(null)
  const [cameraError, setCameraError] = useState<string | null>(null)

  // Encrypted Bank Beneficiary Details State
  const [includeBankDetails, setIncludeBankDetails] = useState(false)
  const [bankAccountHolderName, setBankAccountHolderName] = useState('')
  const [bankName, setBankName] = useState('')
  const [bankAccountNumber, setBankAccountNumber] = useState('')
  const [confirmBankAccountNumber, setConfirmBankAccountNumber] = useState('')
  const [bankIfscCode, setBankIfscCode] = useState('')
  const [bankConsentAccepted, setBankConsentAccepted] = useState(false)

  const [startCollectionImmediately, setStartCollectionImmediately] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)

  const stopBiometricCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
    setIsCameraOpen(false)
  }, [])

  useEffect(() => {
    if (isOpen) {
      pwaService.beginCriticalOperation('provisional-reg', 'Provisional customer registration open')
    } else {
      stopBiometricCamera()
      pwaService.endCriticalOperation('provisional-reg')
    }
    return () => {
      stopBiometricCamera()
      pwaService.endCriticalOperation('provisional-reg')
    }
  }, [isOpen, stopBiometricCamera])

  const startBiometricCamera = async () => {
    setCameraError(null)
    setCameraStatusMsg('Initializing camera and OpenCV YuNet/SFace ONNX models...')
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Browser camera API (getUserMedia) is unavailable in this context.')
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      })
      streamRef.current = stream
      setIsCameraOpen(true)

      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play().catch(() => {})
      }

      const [detOk, embOk] = await Promise.all([
        yuNetDetector.initialize(),
        sFaceEmbedder.initialize(),
      ])
      if (!detOk || !embOk) {
        throw new Error(
          yuNetDetector.getLoadError() ||
            sFaceEmbedder.getLoadError() ||
            'Failed to load YuNet/SFace ONNX models.'
        )
      }
      setCameraStatusMsg('Camera & ONNX models ready. Center patron face and click Capture Template.')
    } catch (err: any) {
      stopBiometricCamera()
      setCameraStatusMsg(null)
      setCameraError(err?.message || 'Unable to start camera or ONNX models.')
    }
  }

  const handleCaptureFaceTemplate = async () => {
    const video = videoRef.current
    if (!video || !isCameraOpen || video.readyState < 2) {
      setCameraError('Camera stream is not ready yet. Please wait for video feed.')
      return
    }

    setIsCapturingFace(true)
    setCameraError(null)
    setCameraStatusMsg('Detecting face & extracting 3 SFace 128-D vectors...')

    try {
      const capturedVectors: number[][] = []
      const confidenceScores: number[] = []

      for (let attempt = 0; attempt < 8 && capturedVectors.length < 3; attempt++) {
        const faces = await yuNetDetector.detect(video)
        if (faces.length === 1 && faces[0].confidence >= 0.72) {
          const { embedding } = await sFaceEmbedder.generateEmbedding(video, faces[0])
          if (isFiniteEmbedding(embedding)) {
            capturedVectors.push(embedding)
            confidenceScores.push(faces[0].confidence)
          }
        } else if (faces.length > 1) {
          setCameraError('Multiple faces detected. Ensure only the applicant is in frame.')
        }
        if (capturedVectors.length < 3) {
          await new Promise((r) => setTimeout(r, 150))
        }
      }

      if (capturedVectors.length < 2) {
        throw new Error(
          'Could not capture a stable high-confidence face frame. Improve lighting and face alignment.'
        )
      }

      // Average L2-normalized embedding centroid across frames
      const centroid = new Array(128).fill(0)
      for (const vec of capturedVectors) {
        for (let i = 0; i < 128; i++) {
          centroid[i] += vec[i]
        }
      }
      const normalized = normalizeL2(centroid)
      if (!isFiniteEmbedding(normalized)) {
        throw new Error('Generated SFace vector failed finite normalization check.')
      }

      const avgConfidence =
        confidenceScores.reduce((acc, v) => acc + v, 0) / confidenceScores.length
      setFaceEmbedding(normalized)
      setFaceQualityScore(Number(avgConfidence.toFixed(3)))
      setCameraStatusMsg(
        `Captured ${capturedVectors.length} frames • Confidence ${(avgConfidence * 100).toFixed(1)}%`
      )
      stopBiometricCamera()
    } catch (err: any) {
      setCameraError(err?.message || 'Biometric face capture failed.')
    } finally {
      setIsCapturingFace(false)
    }
  }

  const resetFormState = () => {
    setFullName('')
    setMobileNumber('')
    setVillage('')
    setRfidCardUid('')
    setFaceConsentAccepted(false)
    setFaceEmbedding(null)
    setFaceQualityScore(null)
    setCameraStatusMsg(null)
    setCameraError(null)
    setIncludeBankDetails(false)
    setBankAccountHolderName('')
    setBankName('')
    setBankAccountNumber('')
    setConfirmBankAccountNumber('')
    setBankIfscCode('')
    setBankConsentAccepted(false)
    setError(null)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    const cleanName = fullName.trim()
    const cleanDigits = mobileNumber.replace(/\D/g, '')
    if (cleanName.length < 2) {
      setError('Full name is required (minimum 2 characters).')
      return
    }
    if (cleanDigits.length < 10) {
      setError('A valid 10-digit mobile number is required for server duplicate checking.')
      return
    }
    const categories: MilkCategory[] = []
    if (cowAllowed) categories.push('COW')
    if (buffaloAllowed) categories.push('BUFFALO')
    if (categories.length === 0) {
      setError('Select at least one permitted milk category (COW or BUFFALO).')
      return
    }

    if (faceEmbedding && !faceConsentAccepted) {
      setError('Explicit biometric consent checkbox is required to link captured face template.')
      return
    }

    if (includeBankDetails) {
      const cleanAcct = bankAccountNumber.trim()
      const cleanConfirm = confirmBankAccountNumber.trim()
      const cleanIfsc = bankIfscCode.trim().toUpperCase()
      if (!/^[0-9]{9,18}$/.test(cleanAcct) || /^0+$/.test(cleanAcct)) {
        setError('Bank account number must be 9-18 numeric digits (non-zero).')
        return
      }
      if (cleanAcct !== cleanConfirm) {
        setError('Bank account number and confirmation do not match.')
        return
      }
      if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
        setError('Valid 11-character IFSC code is required (e.g. SBIN0001234).')
        return
      }
      if (!bankConsentAccepted) {
        setError('Confirm beneficiary bank payout details consent before saving.')
        return
      }
    }

    setIsSaving(true)
    try {
      const created = await registerProvisionalCustomerOffline({
        fullName: cleanName,
        mobileNumber: cleanDigits.slice(-10),
        village: village.trim() || 'Local Center',
        permittedCategories: categories,
        rfidCardUid: rfidCardUid.trim() || undefined,
        faceEmbedding: faceConsentAccepted && faceEmbedding ? faceEmbedding : null,
        faceQualityScore: faceConsentAccepted && faceEmbedding ? faceQualityScore : null,
        faceConsentAccepted,
        faceModelVersion:
          faceConsentAccepted && faceEmbedding
            ? FACE_MODEL_MANIFEST.recognizer.version
            : null,
        bankAccountHolderName: includeBankDetails
          ? bankAccountHolderName.trim() || cleanName
          : null,
        bankName: includeBankDetails ? bankName.trim() || null : null,
        bankIfscCode: includeBankDetails ? bankIfscCode.trim().toUpperCase() : null,
        bankAccountNumber: includeBankDetails ? bankAccountNumber.trim() : null,
        bankConsentAccepted: includeBankDetails ? bankConsentAccepted : false,
        startCollectionImmediately,
      })

      resetFormState()
      onRegistered?.(created)
      onClose()
    } catch (err: any) {
      setError(err?.message || 'Failed saving provisional registration locally.')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <ClayModal
      isOpen={isOpen}
      onClose={onClose}
      title="Register New Customer (Counter / Offline Onboarding)"
      description="Captures verified customer details, live YuNet/SFace 128-D face biometrics, and AES-encrypted bank beneficiary details for Dairy Admin approval."
      size="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4 max-h-[80vh] overflow-y-auto pr-1">
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex items-start space-x-2">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <strong>Approval Lifecycle:</strong> Saved locally as{' '}
            <span className="font-mono font-bold">PENDING_SERVER_RECONCILIATION</span> → synced to{' '}
            <span className="font-mono font-bold">PENDING_APPROVAL</span> for Dairy Admin review.{' '}
            {isNetworkOnline
              ? 'Server deduplicates by mobile and creates an encrypted pending registration.'
              : 'Dependent milk collections are held safely and resume automatically once approved.'}
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-bold text-text-secondary mb-1">
              Full Name <span className="text-rose-500">*</span>
            </label>
            <ClayInput
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Ramesh Tukaram Jadhav"
              required
              autoFocus
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-text-secondary mb-1">
                Mobile Number <span className="text-rose-500">*</span>
              </label>
              <ClayInput
                value={mobileNumber}
                onChange={(e) => setMobileNumber(e.target.value)}
                placeholder="10-digit mobile"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-text-secondary mb-1">
                Village / Center Locality
              </label>
              <ClayInput
                value={village}
                onChange={(e) => setVillage(e.target.value)}
                placeholder="e.g. Vadgaon"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-text-secondary mb-1.5">
              Permitted Milk Categories <span className="text-rose-500">*</span>
            </label>
            <div className="flex items-center space-x-4">
              <label className="flex items-center space-x-2 text-xs font-semibold text-text-primary cursor-pointer">
                <input
                  type="checkbox"
                  checked={cowAllowed}
                  onChange={(e) => setCowAllowed(e.target.checked)}
                />
                <span>COW MILK</span>
              </label>
              <label className="flex items-center space-x-2 text-xs font-semibold text-text-primary cursor-pointer">
                <input
                  type="checkbox"
                  checked={buffaloAllowed}
                  onChange={(e) => setBuffaloAllowed(e.target.checked)}
                />
                <span>BUFFALO MILK</span>
              </label>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-text-secondary mb-1">
              Optional RFID Card UID
            </label>
            <ClayInput
              value={rfidCardUid}
              onChange={(e) => setRfidCardUid(e.target.value)}
              placeholder="Tap or enter RFID UID if issued"
            />
          </div>

          {/* Live YuNet + SFace Biometric Enrollment Capture */}
          <div className="p-3.5 rounded-xl bg-cream border border-border-subtle space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center space-x-2">
                <Camera className="w-4 h-4 text-primary-orange" />
                <span className="text-xs font-bold text-text-primary">
                  Face Biometric Enrollment (YuNet + SFace 128-D)
                </span>
              </div>
              {faceEmbedding ? (
                <ClayBadge variant="success" size="sm">
                  Enrolled ({faceQualityScore ? `${(faceQualityScore * 100).toFixed(1)}%` : '128-D'})
                </ClayBadge>
              ) : (
                <ClayBadge variant="warning" size="sm">
                  Not Captured
                </ClayBadge>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!isCameraOpen ? (
                <ClayButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={startBiometricCamera}
                  className="text-xs flex items-center space-x-1.5"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>{faceEmbedding ? 'Retake Face Scan' : 'Start Camera for Face Capture'}</span>
                </ClayButton>
              ) : (
                <>
                  <ClayButton
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={handleCaptureFaceTemplate}
                    disabled={isCapturingFace}
                    className="text-xs"
                  >
                    {isCapturingFace ? 'Capturing 128-D Vector...' : 'Capture Verified Face Template'}
                  </ClayButton>
                  <ClayButton
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={stopBiometricCamera}
                    className="text-xs flex items-center space-x-1"
                  >
                    <VideoOff className="w-3.5 h-3.5" />
                    <span>Close Camera</span>
                  </ClayButton>
                </>
              )}
            </div>

            {isCameraOpen && (
              <div className="relative rounded-xl overflow-hidden bg-stone-900 h-44 flex items-center justify-center border border-stone-700">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                  <div className="w-28 h-36 rounded-full border-2 border-dashed border-dfarm-orange/90" />
                </div>
              </div>
            )}

            {cameraStatusMsg && (
              <p className="text-[11px] text-emerald-700 font-medium flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{cameraStatusMsg}</span>
              </p>
            )}
            {cameraError && (
              <p className="text-[11px] text-rose-700 font-semibold">{cameraError}</p>
            )}

            <label className="flex items-start space-x-2 text-xs cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={faceConsentAccepted}
                onChange={(e) => setFaceConsentAccepted(e.target.checked)}
                className="mt-0.5"
              />
              <div>
                <span className="font-bold text-text-primary flex items-center space-x-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Explicit Customer Biometric Enrollment Consent Captured</span>
                </span>
                <span className="text-[11px] text-text-muted block">
                  {faceEmbedding
                    ? `Consent binds 128-D ${FACE_MODEL_MANIFEST.recognizer.version} vector for contactless intake.`
                    : 'No biometric vector captured yet; checking consent alone will not fabricate an enrollment.'}
                </span>
              </div>
            </label>
          </div>

          {/* Bank Beneficiary Details Section (AES-GCM Encrypted Locally & On Server) */}
          <div className="p-3.5 rounded-xl bg-cream border border-border-subtle space-y-2.5">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="flex items-center space-x-2 text-xs font-bold text-text-primary">
                <Building className="w-4 h-4 text-primary-orange" />
                <span>Add Beneficiary Bank Details (Encrypted Direct Payout)</span>
              </span>
              <input
                type="checkbox"
                checked={includeBankDetails}
                onChange={(e) => setIncludeBankDetails(e.target.checked)}
              />
            </label>

            {includeBankDetails && (
              <div className="space-y-2.5 pt-2 border-t border-border-subtle">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-text-secondary mb-1">
                      Account Holder Name
                    </label>
                    <ClayInput
                      value={bankAccountHolderName}
                      onChange={(e) => setBankAccountHolderName(e.target.value)}
                      placeholder={fullName || 'Beneficiary name'}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-text-secondary mb-1">
                      Bank Name
                    </label>
                    <ClayInput
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                      placeholder="e.g. State Bank of India"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-text-secondary mb-1">
                      Account Number <span className="text-rose-500">*</span>
                    </label>
                    <ClayInput
                      type="password"
                      value={bankAccountNumber}
                      onChange={(e) => setBankAccountNumber(e.target.value.replace(/\D/g, ''))}
                      placeholder="9-18 digits"
                      autoComplete="off"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-text-secondary mb-1">
                      Confirm Account No <span className="text-rose-500">*</span>
                    </label>
                    <ClayInput
                      type="password"
                      value={confirmBankAccountNumber}
                      onChange={(e) => setConfirmBankAccountNumber(e.target.value.replace(/\D/g, ''))}
                      placeholder="Re-enter digits"
                      autoComplete="off"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-text-secondary mb-1">
                      IFSC Code <span className="text-rose-500">*</span>
                    </label>
                    <ClayInput
                      value={bankIfscCode}
                      onChange={(e) => setBankIfscCode(e.target.value.toUpperCase())}
                      placeholder="SBIN0001234"
                      maxLength={11}
                    />
                  </div>
                </div>

                {bankAccountNumber.length >= 4 && (
                  <p className="text-[11px] font-mono text-text-muted">
                    Stored Mask Preview: XXXX-XXXX-{bankAccountNumber.slice(-4)} (raw digits encrypted at rest)
                  </p>
                )}

                <label className="flex items-start space-x-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bankConsentAccepted}
                    onChange={(e) => setBankConsentAccepted(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span className="text-text-secondary">
                    Confirm customer authorized these encrypted bank details for dairy milk settlement payouts.
                  </span>
                </label>
              </div>
            )}
          </div>

          <label className="flex items-center space-x-2 text-xs font-medium text-text-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={startCollectionImmediately}
              onChange={(e) => setStartCollectionImmediately(e.target.checked)}
            />
            <span>Select customer immediately for current milk intake</span>
          </label>
        </div>

        {error && (
          <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 text-xs font-medium">
            {error}
          </div>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-border-subtle">
          <ClayBadge variant="warning" size="sm">
            PENDING_SERVER_RECONCILIATION
          </ClayBadge>
          <div className="flex items-center space-x-2">
            <ClayButton type="button" variant="ghost" onClick={onClose}>
              Cancel
            </ClayButton>
            <ClayButton type="submit" variant="primary" disabled={isSaving}>
              {isSaving ? (
                <span>Encrypting &amp; Saving...</span>
              ) : (
                <>
                  <UserPlus className="w-4 h-4 mr-1.5" />
                  <span>Save Provisional Customer</span>
                  <Check className="w-4 h-4 ml-1" />
                </>
              )}
            </ClayButton>
          </div>
        </div>
      </form>
    </ClayModal>
  )
}
