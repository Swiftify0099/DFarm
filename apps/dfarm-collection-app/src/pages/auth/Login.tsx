import React, { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { getApiBaseUrl, clearStoredOperatorAuth } from '@/api/client'
import { probeStationChallenge, stationCredentialStore } from '@/services/device-crypto'
import { pwaService } from '@/services/pwa-service'
import { ClayCard, ClayButton, ClayInput } from '@/components/ui'
import { DfarmCollectionLogo } from '@/assets/illustrations'
import { KeyRound, ShieldCheck, ArrowRight, Cpu, AlertTriangle, CheckCircle2 } from 'lucide-react'

const DEVICE_AUTH_ERROR_CODES = new Set([
  'STATION_CREDENTIALS_MISSING',
  'STATION_CHALLENGE_FAILED',
  'OFFLINE_DEVICE_AUTH_REQUIRED',
  'DEVICE_NOT_REGISTERED',
  'DEVICE_BLOCKED',
  'DEVICE_REVOKED',
  'DEVICE_INACTIVE',
  'CROSS_TENANT_DEVICE_BLOCKED',
  'INVALID_DEVICE_PROOF',
  'STATION_CREDENTIAL_MISSING',
])

export const Login: React.FC = () => {
  const { requestOtp, loginWithOtp } = useAuth()
  const navigate = useNavigate()

  const initialStation = stationCredentialStore.getCredentials()
  const [commissionedStationId, setCommissionedStationId] = useState<string | null>(
    initialStation.stationId && initialStation.stationToken ? initialStation.stationId : null
  )
  const [showCommissioning, setShowCommissioning] = useState<boolean>(!stationCredentialStore.hasCredentials())
  const [stationIdInput, setStationIdInput] = useState<string>(initialStation.stationId || '')
  const [stationTokenInput, setStationTokenInput] = useState<string>('')
  const [isCommissioning, setIsCommissioning] = useState(false)
  const [commissioningError, setCommissioningError] = useState<string | null>(null)
  const [commissioningSuccess, setCommissioningSuccess] = useState<string | null>(null)

  const [mobileNumber, setMobileNumber] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [step, setStep] = useState<'PHONE' | 'OTP'>('PHONE')
  const [previewOtp, setPreviewOtp] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [errorCode, setErrorCode] = useState<string | null>(null)

  const isStationCommissioned = Boolean(commissionedStationId && stationCredentialStore.hasCredentials())

  useEffect(() => {
    const loginBusy =
      step === 'OTP' ||
      isCommissioning ||
      isLoading ||
      stationTokenInput.trim().length > 0 ||
      otpCode.trim().length > 0
    if (loginBusy) {
      pwaService.beginCriticalOperation('operator-login-form', 'Operator login or station commissioning in progress')
    } else {
      pwaService.endCriticalOperation('operator-login-form')
    }
    return () => {
      pwaService.endCriticalOperation('operator-login-form')
    }
  }, [step, isCommissioning, isLoading, stationTokenInput, otpCode])

  const handleCommissionStation = async (e: React.FormEvent) => {
    e.preventDefault()
    setCommissioningError(null)
    setCommissioningSuccess(null)
    setErrorMessage(null)
    setErrorCode(null)
    setIsCommissioning(true)

    try {
      const verified = await probeStationChallenge(
        getApiBaseUrl(),
        stationIdInput,
        stationTokenInput
      )
      clearStoredOperatorAuth()
      stationCredentialStore.setCredentials(verified.stationId, stationTokenInput)
      setStationTokenInput('')
      setCommissionedStationId(verified.stationId)
      setShowCommissioning(false)
      setCommissioningSuccess(
        `Station '${verified.stationId}' verified and commissioned. Enter operator mobile number to log in.`
      )
    } catch (err: any) {
      setCommissioningError(err?.message || 'Station commissioning failed. Verify station ID and token.')
    } finally {
      setIsCommissioning(false)
    }
  }

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)
    setErrorCode(null)

    if (!isStationCommissioned) {
      setShowCommissioning(true)
      setErrorCode('STATION_CREDENTIALS_MISSING')
      setErrorMessage('Station commissioning is required before requesting operator OTP.')
      return
    }

    setIsLoading(true)

    try {
      const res = await requestOtp(mobileNumber)
      setPreviewOtp(res.previewOtp)
      setStep('OTP')
    } catch (err: any) {
      setErrorCode(err?.code || null)
      setErrorMessage(err.message || 'Failed to dispatch OTP')
    } finally {
      setIsLoading(false)
    }
  }

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)
    setErrorCode(null)

    if (!isStationCommissioned) {
      setShowCommissioning(true)
      setErrorCode('STATION_CREDENTIALS_MISSING')
      setErrorMessage('Station credentials are missing. Complete station commissioning before unlocking terminal.')
      return
    }

    setIsLoading(true)

    try {
      await loginWithOtp(mobileNumber, otpCode)
      navigate('/collection')
    } catch (err: any) {
      setErrorCode(err?.code || err?.errorCode || null)
      setErrorMessage(err.message || 'Invalid verification code')
    } finally {
      setIsLoading(false)
    }
  }

  const showDeviceRecoveryPrompt = Boolean(errorCode && DEVICE_AUTH_ERROR_CODES.has(errorCode))

  return (
    <div className="min-h-screen bg-cream flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md space-y-6">
        {/* Brand Header */}
        <div className="text-center space-y-2">
          <div className="inline-block">
            <DfarmCollectionLogo size={64} />
          </div>
          <h1 className="text-2xl font-bold text-text-primary tracking-tight">
            DFarm Collection Kiosk
          </h1>
          <p className="text-xs text-text-muted">
            Authorized Dairy Collection Kiosk • Real-Time Milk Intake Terminal
          </p>
        </div>

        {/* Auth Clay Card */}
        <ClayCard className="p-6 bg-cream shadow-xl border border-border-subtle space-y-5">
          {/* Station Commissioning Banner / Setup */}
          <div
            className={`p-3.5 rounded-xl border text-xs space-y-2.5 ${
              isStationCommissioned
                ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                : 'bg-amber-50 border-amber-300 text-amber-950'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center space-x-2">
                {isStationCommissioned ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                )}
                <div>
                  <p className="font-bold">
                    {isStationCommissioned
                      ? `Station Bound: ${commissionedStationId}`
                      : 'Station Commissioning Required'}
                  </p>
                  {!isStationCommissioned && (
                    <p className="text-[11px] text-amber-800 mt-0.5">
                      Provision this terminal with the Station Identifier and One-Time Token from Dairy Admin before operator login.
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowCommissioning((prev) => !prev)
                  setCommissioningError(null)
                }}
                className="text-[11px] font-bold underline shrink-0 cursor-pointer"
              >
                {showCommissioning ? 'Hide' : isStationCommissioned ? 'Re-authorize' : 'Setup'}
              </button>
            </div>

            {commissioningSuccess && !showCommissioning && (
              <p className="text-[11px] font-medium text-emerald-700">{commissioningSuccess}</p>
            )}

            {showCommissioning && (
              <form onSubmit={handleCommissionStation} className="space-y-2.5 pt-2 border-t border-border-subtle/60">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wide mb-1">
                    Station Device Identifier
                  </label>
                  <ClayInput
                    type="text"
                    value={stationIdInput}
                    onChange={(e) => setStationIdInput(e.target.value)}
                    placeholder="e.g. KIOSK_MAIN"
                    leftIcon={<Cpu className="w-3.5 h-3.5 text-text-muted" />}
                    className="font-mono text-xs"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wide mb-1">
                    One-Time Station Provisioning Token
                  </label>
                  <ClayInput
                    type="password"
                    value={stationTokenInput}
                    onChange={(e) => setStationTokenInput(e.target.value)}
                    placeholder="Paste one-time token from Dairy Admin"
                    className="font-mono text-xs"
                    required
                  />
                </div>

                {commissioningError && (
                  <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px]">
                    {commissioningError}
                  </div>
                )}

                <ClayButton
                  type="submit"
                  variant="secondary"
                  size="sm"
                  disabled={isCommissioning || !stationIdInput.trim() || !stationTokenInput.trim()}
                  className="w-full text-xs"
                >
                  {isCommissioning ? 'Verifying Station...' : 'Verify & Save Station Credentials'}
                </ClayButton>
              </form>
            )}
          </div>

          {step === 'PHONE' ? (
            <form onSubmit={handleRequestOtp} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-text-primary uppercase tracking-wide mb-1.5">
                  Operator Mobile Number
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-text-muted text-xs font-semibold">
                    +91
                  </div>
                  <ClayInput
                    type="tel"
                    value={mobileNumber}
                    onChange={(e) => setMobileNumber(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    placeholder="10-digit mobile number"
                    className="pl-12 font-mono text-sm tracking-wider"
                    required
                    autoFocus={isStationCommissioned}
                  />
                </div>
                <p className="text-[11px] text-text-muted mt-1.5">
                  Authorized operator mobile number registered with your Dairy Admin.
                </p>
              </div>

              {errorMessage && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs space-y-1.5">
                  <p>{errorMessage}</p>
                  {showDeviceRecoveryPrompt && (
                    <button
                      type="button"
                      onClick={() => setShowCommissioning(true)}
                      className="text-[11px] font-bold underline text-rose-800 cursor-pointer"
                    >
                      Open Station Commissioning
                    </button>
                  )}
                </div>
              )}

              <ClayButton
                type="submit"
                variant="primary"
                size="lg"
                disabled={isLoading || mobileNumber.length !== 10 || !isStationCommissioned}
                className="w-full mt-4 flex items-center justify-center space-x-2"
              >
                {isLoading ? (
                  <span>Requesting OTP...</span>
                ) : (
                  <>
                    <span>{isStationCommissioned ? 'Request OTP' : 'Commission Station First'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </ClayButton>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div className="text-center pb-2">
                <span className="text-xs text-text-muted">Enter verification code sent to:</span>
                <p className="text-sm font-bold font-mono text-text-primary">+91 {mobileNumber}</p>
              </div>

              {/* Real Greenfield Preview OTP Banner */}
              {previewOtp && (
                <div className="p-3 bg-orange-50 border border-primary-orange/40 rounded-xl text-center space-y-1">
                  <span className="text-[11px] font-bold uppercase text-primary-orange tracking-wider">
                    Greenfield Development OTP:
                  </span>
                  <div
                    onClick={() => setOtpCode(previewOtp)}
                    className="text-2xl font-mono font-bold text-primary-orange tracking-widest cursor-pointer hover:scale-105 transition-transform"
                    title="Click to auto-fill OTP"
                  >
                    {previewOtp}
                  </div>
                  <span className="text-[10px] text-text-muted">(Click code to auto-populate)</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-text-primary uppercase tracking-wide mb-1.5">
                  6-Digit OTP Code
                </label>
                <ClayInput
                  type="text"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="• • • • • •"
                  leftIcon={<KeyRound className="w-4 h-4 text-text-muted" />}
                  className="text-center font-mono text-xl tracking-widest"
                  maxLength={6}
                  required
                  autoFocus
                />
              </div>

              {errorMessage && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs space-y-1.5">
                  <p>{errorMessage}</p>
                  {showDeviceRecoveryPrompt && (
                    <button
                      type="button"
                      onClick={() => setShowCommissioning(true)}
                      className="text-[11px] font-bold underline text-rose-800 cursor-pointer"
                    >
                      Update / Re-authorize Station Credentials
                    </button>
                  )}
                </div>
              )}

              <div className="space-y-2 pt-2">
                <ClayButton
                  type="submit"
                  variant="primary"
                  size="lg"
                  disabled={isLoading || otpCode.length !== 6 || !isStationCommissioned}
                  className="w-full flex items-center justify-center space-x-2"
                >
                  {isLoading ? <span>Verifying Station &amp; OTP...</span> : <span>Unlock Terminal</span>}
                </ClayButton>

                <ClayButton
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setStep('PHONE')
                    setErrorMessage(null)
                    setErrorCode(null)
                  }}
                  className="w-full text-xs text-text-muted"
                >
                  Change Mobile Number
                </ClayButton>
              </div>
            </form>
          )}
        </ClayCard>

        {/* Security badge footer */}
        <div className="flex items-center justify-center space-x-2 text-xs text-text-muted">
          <ShieldCheck className="w-4 h-4 text-emerald-600" />
          <span>Tenant Isolated Dairy Operator Terminal</span>
        </div>
      </div>
    </div>
  )
}
