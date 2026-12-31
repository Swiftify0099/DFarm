import React, { useState, useEffect, useCallback } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { DfarmLogo } from '@/assets/illustrations'
import { ClayCard } from '@/components/ui/ClayCard'
import { ClayButton } from '@/components/ui/ClayButton'
import { ClayInput } from '@/components/ui/ClayInput'
import { ClayAlert } from '@/components/ui/ClayAlert'
import { Phone, Shield, ArrowRight, CheckCircle2, Lock, Users, UserCheck, Layers } from 'lucide-react'
import { useTranslation, LanguageSelector } from '@/i18n/I18nContext'
import type { UnifiedContextOption } from '@/api'

export const Login: React.FC = () => {
  const navigate = useNavigate()
  const { sendOtp, loginWithOtp, sendUnifiedOtp, loginUnifiedWithOtp, selectUnifiedContext } = useAuth()
  const { t } = useTranslation()

  const [accountType, setAccountType] = useState<'STAFF' | 'FARMER' | 'UNIFIED'>('STAFF')
  const [step, setStep] = useState<'MOBILE' | 'OTP' | 'CONTEXT'>('MOBILE')
  const [mobileNumber, setMobileNumber] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [dispatchedOtpPreview, setDispatchedOtpPreview] = useState<string | null>(null)
  const [countdown, setCountdown] = useState(0)
  const [proofToken, setProofToken] = useState<string | null>(null)
  const [contextOptions, setContextOptions] = useState<UnifiedContextOption[]>([])

  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState('')
  const [successMsg, setSuccessMsg] = useState('')

  useEffect(() => {
    if (countdown <= 0) return
    const timer = window.setTimeout(() => {
      setCountdown((prev) => Math.max(0, prev - 1))
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [countdown])

  const handleSendOtp = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault()
      setError('')
      setSuccessMsg('')

      if (!/^\d{10}$/.test(mobileNumber)) {
        setError('Please enter a valid 10-digit mobile number')
        return
      }

      setIsLoading(true)
      try {
        const res =
          accountType === 'UNIFIED'
            ? await sendUnifiedOtp(mobileNumber)
            : await sendOtp(mobileNumber, accountType)
        setSuccessMsg(res.message)
        if (res.previewOtp) {
          setDispatchedOtpPreview(res.previewOtp)
          setOtpCode(res.previewOtp)
        } else {
          setDispatchedOtpPreview(null)
          setOtpCode('')
        }
        setProofToken(null)
        setContextOptions([])
        setStep('OTP')
        setCountdown(60)
      } catch (err: any) {
        setError(err.message || 'Failed to dispatch OTP')
      } finally {
        setIsLoading(false)
      }
    },
    [accountType, mobileNumber, sendOtp, sendUnifiedOtp]
  )

  const handleVerifyOtp = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault()
      setError('')

      if (otpCode.length !== 6) {
        setError('Please enter the 6-digit verification code')
        return
      }

      setIsLoading(true)
      try {
        if (accountType === 'UNIFIED') {
          const stepResult = await loginUnifiedWithOtp(mobileNumber, otpCode)
          if (stepResult.kind === 'SELECT_CONTEXT') {
            setProofToken(stepResult.proofToken)
            setContextOptions(stepResult.contexts)
            setStep('CONTEXT')
            setSuccessMsg(stepResult.message || 'Choose a Dairy role/workspace for this session.')
            return
          }
          navigate(stepResult.user.role === 'FARMER_CUSTOMER' ? '/farmer/home' : '/dashboard', { replace: true })
          return
        }

        const authedUser = await loginWithOtp(mobileNumber, otpCode, accountType)
        navigate(authedUser.role === 'FARMER_CUSTOMER' ? '/farmer/home' : '/dashboard', { replace: true })
      } catch (err: any) {
        setError(err.message || 'Verification failed')
      } finally {
        setIsLoading(false)
      }
    },
    [accountType, loginUnifiedWithOtp, loginWithOtp, mobileNumber, navigate, otpCode]
  )

  const handleSelectContext = useCallback(
    async (ctx: UnifiedContextOption) => {
      if (!proofToken) return
      setError('')
      setIsLoading(true)
      try {
        const authedUser = await selectUnifiedContext(proofToken, ctx.contextId, mobileNumber)
        navigate(authedUser.role === 'FARMER_CUSTOMER' ? '/farmer/home' : '/dashboard', { replace: true })
      } catch (err: any) {
        setError(err.message || 'Failed to switch into selected dairy workspace')
      } finally {
        setIsLoading(false)
      }
    },
    [mobileNumber, navigate, proofToken, selectUnifiedContext]
  )

  const handleBackToMobile = useCallback(() => {
    setStep('MOBILE')
    setCountdown(0)
    setProofToken(null)
    setContextOptions([])
    setError('')
  }, [])

  return (
    <div className="min-h-screen bg-[#F7F5EB] flex flex-col justify-center items-center p-4 sm:p-6 text-center">
      {/* Brand header */}
      <div className="mb-5 flex flex-col items-center">
        <div className="mb-3">
          <LanguageSelector />
        </div>
        <DfarmLogo size={64} className="mb-3" />
        <h1 className="text-2xl sm:text-3xl font-black text-[#173F33] tracking-tight break-words">
          {t('app.title')}
        </h1>
        <p className="text-xs sm:text-sm text-[#4B6358] mt-1 font-medium break-words">
          {t('app.subtitle')}
        </p>
      </div>

      {/* Heritage Paper Card */}
      <ClayCard className="w-full max-w-md !p-6 sm:!p-8 border-[#DDE9DC] shadow-xl text-left">
        {/* Role Portal Selector: Staff Roles vs Farmer Producer vs Unified Auto-Detect */}
        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#F7F5EB] border border-[#DDE9DC] mb-5">
          <button
            type="button"
            onClick={() => {
              setAccountType('STAFF')
              setStep('MOBILE')
              setProofToken(null)
              setContextOptions([])
              setError('')
            }}
            className={`flex items-center justify-center gap-1 py-2 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
              accountType === 'STAFF'
                ? 'bg-[#FFFEFA] text-[#173F33] shadow-xs border border-[#DDE9DC]'
                : 'text-[#4B6358] hover:text-[#1C2C25]'
            }`}
          >
            <UserCheck size={14} className="shrink-0" />
            <span className="leading-tight text-center">{t('login.staffTab')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setAccountType('FARMER')
              setStep('MOBILE')
              setProofToken(null)
              setContextOptions([])
              setError('')
            }}
            className={`flex items-center justify-center gap-1 py-2 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
              accountType === 'FARMER'
                ? 'bg-[#FFFEFA] text-[#173F33] shadow-xs border border-[#DDE9DC]'
                : 'text-[#4B6358] hover:text-[#1C2C25]'
            }`}
          >
            <Users size={14} className="shrink-0" />
            <span className="leading-tight text-center">{t('login.farmerTab')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setAccountType('UNIFIED')
              setStep('MOBILE')
              setProofToken(null)
              setContextOptions([])
              setError('')
            }}
            className={`flex items-center justify-center gap-1 py-2 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
              accountType === 'UNIFIED'
                ? 'bg-[#FFFEFA] text-[#173F33] shadow-xs border border-[#DDE9DC]'
                : 'text-[#4B6358] hover:text-[#1C2C25]'
            }`}
          >
            <Layers size={14} className="shrink-0" />
            <span className="leading-tight text-center">{t('login.unifiedTab', 'Unified Sign In')}</span>
          </button>
        </div>

        <div className="mb-5 pb-4 border-b border-[#DDE9DC]">
          <h2 className="text-lg font-bold text-[#173F33]">
            {step === 'CONTEXT'
              ? t('login.selectWorkspace', 'Choose Your Dairy Workspace')
              : step === 'MOBILE'
                ? accountType === 'FARMER'
                  ? 'Farmer Producer Sign In'
                  : accountType === 'UNIFIED'
                    ? 'Unified Dairy & Producer Sign In'
                    : 'Dairy Staff & Admin Sign In'
                : 'Enter Verification Code'}
          </h2>
          <p className="text-xs text-[#817A75] mt-1">
            {step === 'CONTEXT'
              ? 'Multiple dairy or role memberships were found for this phone. Pick which authorized workspace to open.'
              : step === 'MOBILE'
                ? accountType === 'FARMER'
                  ? 'Sign in to view your Milk Diary, Khata, Advances, Bills & Bonus'
                  : accountType === 'UNIFIED'
                    ? 'Sign in once with your mobile to access any authorized Owner, Staff, or Farmer membership'
                    : 'Owner, Manager, Accountant, Supervisor, Operator & Storekeeper sign in'
                : `Enter the 6-digit OTP code sent to +91 ${mobileNumber}`}
          </p>
        </div>

        {error && (
          <ClayAlert type="danger" message={error} className="mb-4" />
        )}

        {successMsg && !error && (
          <ClayAlert type="success" message={successMsg} className="mb-4" />
        )}

        {/* Development Helper Preview */}
        {dispatchedOtpPreview && step === 'OTP' && (
          <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900">
            <span className="font-bold">Authoritative OTP Dispatched:</span>{' '}
            <code className="bg-amber-100 px-2 py-0.5 rounded font-mono font-bold text-amber-950">
              {dispatchedOtpPreview}
            </code>
          </div>
        )}

        {step === 'CONTEXT' ? (
          <div className="space-y-3">
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {contextOptions.map((ctx) => {
                const isBuyerContext =
                  ctx.contextType === 'BUYER' || String(ctx.role || '').toUpperCase() === 'MILK_BUYER'
                return (
                <button
                  key={ctx.contextId}
                  type="button"
                  disabled={!ctx.isSelectable || isBuyerContext || isLoading}
                  onClick={() => handleSelectContext(ctx)}
                  className="w-full p-3.5 rounded-xl border border-[#F1E7E0] bg-white hover:bg-[#FFF5EE] disabled:opacity-55 disabled:cursor-not-allowed text-left flex items-center justify-between gap-3 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-[#1C2C25] truncate">
                        {ctx.dairyName || ctx.displayName}
                      </span>
                      <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-[#DDE9DC] text-[#173F33]">
                        {isBuyerContext
                          ? 'BUYER (Use Mobile App)'
                          : ctx.contextType === 'FARMER'
                            ? 'FARMER'
                            : ctx.role.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="text-xs text-[#4B6358] mt-0.5">
                      {ctx.centerName ? `${ctx.centerName} • ` : ''}
                      {ctx.farmerCode ? `Code ${ctx.farmerCode}` : ctx.dairyCode || ''}
                      {isBuyerContext
                        ? ' • Sign in on the DFarm Customer Mobile App'
                        : !ctx.isSelectable && ctx.membershipStatus
                          ? ` (${ctx.membershipStatus})`
                          : ''}
                    </p>
                  </div>
                  <ArrowRight size={16} className="text-[#4B6358] shrink-0" />
                </button>
                )
              })}
            </div>
            <button
              type="button"
              onClick={handleBackToMobile}
              className="text-xs text-[#4B6358] hover:text-[#1C2C25] underline font-semibold cursor-pointer"
            >
              Change Mobile Number
            </button>
          </div>
        ) : step === 'MOBILE' ? (
          <form onSubmit={handleSendOtp} className="space-y-4">
            <ClayInput
              label={t('login.mobileLabel', 'Registered Mobile Number')}
              placeholder="Enter 10-digit mobile number"
              type="tel"
              maxLength={10}
              value={mobileNumber}
              onChange={(e) => setMobileNumber(e.target.value.replace(/\D/g, ''))}
              leftIcon={<Phone size={18} />}
              hint="Enter your registered 10-digit mobile number"
              required
            />

            <ClayButton
              type="submit"
              variant="primary"
              size="lg"
              className="w-full mt-2"
              isLoading={isLoading}
              rightIcon={<ArrowRight size={18} />}
            >
              {t('login.sendOtp', 'Send Authentication OTP')}
            </ClayButton>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <ClayInput
              label="6-Digit OTP Code"
              placeholder="123456"
              type="text"
              maxLength={6}
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
              leftIcon={<Lock size={18} />}
              required
            />

            <ClayButton
              type="submit"
              variant="primary"
              size="lg"
              className="w-full mt-2"
              isLoading={isLoading}
              rightIcon={<CheckCircle2 size={18} />}
            >
              {t('login.verifyOtp', 'Verify OTP & Access Dairy')}
            </ClayButton>

            <div className="flex items-center justify-between pt-3 text-xs text-[#4B6358]">
              <button
                type="button"
                onClick={handleBackToMobile}
                className="hover:text-[#1C2C25] underline font-semibold cursor-pointer"
              >
                Change Mobile Number
              </button>

              <button
                type="button"
                onClick={handleSendOtp}
                disabled={countdown > 0}
                className="hover:text-[#173F33] font-semibold cursor-pointer disabled:opacity-50"
              >
                {countdown > 0 ? `Resend in ${countdown}s` : 'Resend OTP'}
              </button>
            </div>
          </form>
        )}

        {/* Security badge */}
        <div className="mt-6 pt-4 border-t border-[#DDE9DC] flex flex-col items-center justify-center gap-1.5 text-[11px] text-[#4B6358]">
          <div className="flex items-center gap-2">
            <Shield size={14} className="text-[#245844]" />
            <span>Authoritative Backend Security &amp; Tenant Isolation</span>
          </div>
          <Link to="/privacy" className="text-[#173F33] font-semibold hover:underline">
            Privacy Policy
          </Link>
        </div>
      </ClayCard>
    </div>
  )
}
