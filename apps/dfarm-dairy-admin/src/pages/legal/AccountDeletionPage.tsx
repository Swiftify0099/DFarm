import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ClayCard } from '@/components/ui/ClayCard'
import { ClayButton } from '@/components/ui/ClayButton'
import { ClayInput } from '@/components/ui/ClayInput'
import { ClayAlert } from '@/components/ui/ClayAlert'
import { getApiBaseUrl } from '@/api/client'
import { ShieldCheck, ArrowLeft, Search, Send, CheckCircle2 } from 'lucide-react'

interface PublicDeletionPolicy {
  appName?: string
  externalWebDeletionSupported?: boolean
  verificationMethod?: string
  googlePlayPolicyNote?: string
  slaTargetNote?: string
  internalSlaTargetDays?: number
  supportContactEmail?: string
}

interface DeletionStatusResult {
  referenceCode: string
  status: string
  scope: string
  isDuplicate?: boolean
  submittedAt: string
  completedAt?: string | null
  slaTargetDays?: number
  slaDueAt?: string
  processingExpectations?: string
  dataDeletedSummary?: string[]
  dataRetainedSummary?: string[]
}

const DEFAULT_CONTACT_EMAIL = 'd.farm.expart@gmail.com'

export const AccountDeletionPage: React.FC = () => {
  const apiBase = getApiBaseUrl()
  const [mode, setMode] = useState<'SUBMIT' | 'STATUS'>('SUBMIT')
  const [policy, setPolicy] = useState<PublicDeletionPolicy | null>(null)

  // Shared OTP & mobile state
  const [mobileNumber, setMobileNumber] = useState('')
  const [otp, setOtp] = useState('')
  const [otpSent, setOtpSent] = useState(false)
  const [cooldown, setCooldown] = useState(0)

  // Submit form state
  const [scope, setScope] = useState<'FULL_ACCOUNT' | 'BIOMETRIC_ONLY'>('FULL_ACCOUNT')
  const [dairyHint, setDairyHint] = useState('')
  const [reason, setReason] = useState('')
  const [consentChecked, setConsentChecked] = useState(false)

  // Status lookup state
  const [referenceCode, setReferenceCode] = useState('')

  // Feedback & result state
  const [submitting, setSubmitting] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'danger' | 'info' | 'warning'; message: string } | null>(null)
  const [result, setResult] = useState<DeletionStatusResult | null>(null)

  useEffect(() => {
    let active = true
    fetch(`${apiBase}/public/account-deletion/policy`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (active && json?.data) {
          setPolicy(json.data)
        }
      })
      .catch(() => {
        // Non-blocking fallback to static disclosures below
      })
    return () => {
      active = false
    }
  }, [apiBase])

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [cooldown])

  const contactEmail = policy?.supportContactEmail || DEFAULT_CONTACT_EMAIL

  const switchMode = (next: 'SUBMIT' | 'STATUS') => {
    setMode(next)
    setOtp('')
    setOtpSent(false)
    setFeedback(null)
    setResult(null)
    setConsentChecked(false)
  }

  const handleRequestOtp = async () => {
    const digits = mobileNumber.replace(/\D/g, '')
    if (digits.length < 10) {
      setFeedback({ type: 'danger', message: 'Please enter a valid 10-digit registered mobile number.' })
      return
    }
    setSubmitting(true)
    setFeedback(null)
    try {
      const res = await fetch(`${apiBase}/public/account-deletion/otp/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mobileNumber: mobileNumber.trim(),
          action: mode,
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setFeedback({
          type: 'danger',
          message: json?.error?.message || json?.error || 'Unable to send verification code. Please try again later.',
        })
        return
      }
      setOtpSent(true)
      setCooldown(60)
      // Deliberately anti-enumeration: never confirm whether an account exists
      setFeedback({
        type: 'info',
        message:
          json?.message ||
          'If this mobile number is associated with a DDFarm record, a 6-digit verification code has been sent.',
      })
    } catch {
      setFeedback({
        type: 'danger',
        message: 'Network error while requesting verification code. Please check your connection and retry.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!otpSent) {
      await handleRequestOtp()
      return
    }
    if (!/^\d{6}$/.test(otp.trim())) {
      setFeedback({ type: 'danger', message: 'Enter the 6-digit OTP verification code sent to your mobile number.' })
      return
    }
    if (!consentChecked) {
      setFeedback({
        type: 'danger',
        message: 'Please confirm that you understand deletion is reviewed after OTP verification and statutory records are retained.',
      })
      return
    }

    setSubmitting(true)
    setFeedback(null)
    try {
      const res = await fetch(`${apiBase}/public/account-deletion/requests`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mobileNumber: mobileNumber.trim(),
          otp: otp.trim(),
          scope,
          dairyHint: dairyHint.trim() || undefined,
          reason: reason.trim() || undefined,
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setFeedback({
          type: 'danger',
          message: json?.error?.message || json?.error || 'Verification failed or request could not be submitted.',
        })
        return
      }
      const data = json?.data as DeletionStatusResult | undefined
      setResult(data || null)
      setOtp('')
      setFeedback({
        type: 'success',
        message: data?.isDuplicate
          ? `An active deletion request (${data.referenceCode}) is already recorded for this number. No duplicate request was created.`
          : `Verified deletion request submitted (${data?.referenceCode || 'recorded'}). No immediate deletion occurs before authorized review.`,
      })
    } catch {
      setFeedback({ type: 'danger', message: 'Network error while submitting deletion request. Please retry.' })
    } finally {
      setSubmitting(false)
    }
  }

  const handleLookupStatus = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!otpSent) {
      await handleRequestOtp()
      return
    }
    if (!referenceCode.trim()) {
      setFeedback({ type: 'danger', message: 'Enter the deletion request reference code provided during submission.' })
      return
    }
    if (!/^\d{6}$/.test(otp.trim())) {
      setFeedback({ type: 'danger', message: 'Enter the 6-digit OTP verification code sent to your mobile number.' })
      return
    }

    setSubmitting(true)
    setFeedback(null)
    try {
      const res = await fetch(`${apiBase}/public/account-deletion/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          referenceCode: referenceCode.trim().toUpperCase(),
          mobileNumber: mobileNumber.trim(),
          otp: otp.trim(),
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setFeedback({
          type: 'danger',
          message: json?.error?.message || json?.error || 'Could not verify status lookup request.',
        })
        return
      }
      setResult((json?.data as DeletionStatusResult) || null)
      setOtp('')
      setFeedback({ type: 'success', message: 'Verified request status loaded.' })
    } catch {
      setFeedback({ type: 'danger', message: 'Network error while checking request status. Please retry.' })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#F7F5EB] px-4 py-8 sm:py-10 text-[#1C2C25]">
      <div className="mx-auto max-w-3xl space-y-6">
        <ClayCard className="p-6 sm:p-8 space-y-5 border border-[#DDE9DC]">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#DDE9DC] pb-4">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-6 h-6 text-[#173F33] shrink-0" />
              <div>
                <h1 className="text-xl sm:text-2xl font-black text-[#173F33]">Account &amp; Data Deletion</h1>
                <p className="text-xs text-[#4B6358]">
                  DFarm Smart Dairy Management Platform • OTP-Verified Self-Service
                </p>
              </div>
            </div>
            <Link
              to="/privacy"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#245844] hover:underline"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Privacy Policy</span>
            </Link>
          </div>

          <div className="flex gap-2 p-1 rounded-xl bg-[#F7F5EB] border border-[#DDE9DC]">
            <button
              type="button"
              onClick={() => switchMode('SUBMIT')}
              className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                mode === 'SUBMIT'
                  ? 'bg-[#FFFEFA] text-[#173F33] shadow-xs border border-[#DDE9DC]'
                  : 'text-[#4B6358] hover:text-[#1C2C25]'
              }`}
            >
              Submit Deletion Request
            </button>
            <button
              type="button"
              onClick={() => switchMode('STATUS')}
              className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                mode === 'STATUS'
                  ? 'bg-[#FFFEFA] text-[#173F33] shadow-xs border border-[#DDE9DC]'
                  : 'text-[#4B6358] hover:text-[#1C2C25]'
              }`}
            >
              Check Request Status
            </button>
          </div>

          {feedback && (
            <ClayAlert type={feedback.type} message={feedback.message} />
          )}

          {mode === 'SUBMIT' ? (
            <form onSubmit={handleSubmitRequest} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <ClayInput
                  label="Registered Mobile Number"
                  type="tel"
                  inputMode="tel"
                  placeholder="10-digit mobile number"
                  value={mobileNumber}
                  onChange={(e) => setMobileNumber(e.target.value)}
                  required
                />
                <div className="flex flex-col gap-1.5 text-left">
                  <label htmlFor="deletion-scope" className="text-xs font-semibold text-[#4B6358] uppercase tracking-wider">
                    Deletion Scope
                  </label>
                  <select
                    id="deletion-scope"
                    value={scope}
                    onChange={(e) => setScope(e.target.value as 'FULL_ACCOUNT' | 'BIOMETRIC_ONLY')}
                    className="clay-input w-full"
                  >
                    <option value="FULL_ACCOUNT">Full Account &amp; Access Deletion</option>
                    <option value="BIOMETRIC_ONLY">Biometric Face Template Only</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <ClayInput
                  label="Dairy Name / Center (Optional)"
                  placeholder="Helps route your review faster"
                  value={dairyHint}
                  onChange={(e) => setDairyHint(e.target.value)}
                />
                <ClayInput
                  label="Reason (Optional)"
                  placeholder="Brief note for privacy officer"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </div>

              {otpSent && (
                <div className="space-y-3 p-4 rounded-xl bg-[#F7F5EB] border border-[#DDE9DC]">
                  <ClayInput
                    label="6-Digit OTP Verification Code"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="Enter 6-digit code"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    required
                  />
                  <label className="flex items-start gap-2 text-xs text-[#1C2C25] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={consentChecked}
                      onChange={(e) => setConsentChecked(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      I confirm this request is for my own registered number. I understand no immediate deletion occurs
                      until OTP verification and authorized review complete, and statutory milk collection, billing,
                      and audit records are retained solely as required by law.
                    </span>
                  </label>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3">
                {!otpSent ? (
                  <ClayButton type="button" variant="primary" isLoading={submitting} onClick={handleRequestOtp} leftIcon={<Send size={14} />}>
                    Send Verification OTP
                  </ClayButton>
                ) : (
                  <>
                    <ClayButton type="submit" variant="primary" isLoading={submitting} leftIcon={<CheckCircle2 size={14} />}>
                      Verify OTP &amp; Submit Request
                    </ClayButton>
                    <ClayButton
                      type="button"
                      variant="secondary"
                      disabled={submitting || cooldown > 0}
                      onClick={handleRequestOtp}
                    >
                      {cooldown > 0 ? `Resend OTP (${cooldown}s)` : 'Resend OTP'}
                    </ClayButton>
                  </>
                )}
              </div>
            </form>
          ) : (
            <form onSubmit={handleLookupStatus} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <ClayInput
                  label="Registered Mobile Number"
                  type="tel"
                  inputMode="tel"
                  placeholder="10-digit mobile number"
                  value={mobileNumber}
                  onChange={(e) => setMobileNumber(e.target.value)}
                  required
                />
                <ClayInput
                  label="Request Reference Code"
                  placeholder="e.g. DEL-XXXXXXXX"
                  value={referenceCode}
                  onChange={(e) => setReferenceCode(e.target.value.toUpperCase())}
                  required
                />
              </div>

              {otpSent && (
                <div className="p-4 rounded-xl bg-[#F7F5EB] border border-[#DDE9DC]">
                  <ClayInput
                    label="6-Digit OTP Verification Code"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="Enter 6-digit code"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    required
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3">
                {!otpSent ? (
                  <ClayButton type="button" variant="primary" isLoading={submitting} onClick={handleRequestOtp} leftIcon={<Send size={14} />}>
                    Send Status Verification OTP
                  </ClayButton>
                ) : (
                  <>
                    <ClayButton type="submit" variant="primary" isLoading={submitting} leftIcon={<Search size={14} />}>
                      Check Request Status
                    </ClayButton>
                    <ClayButton
                      type="button"
                      variant="secondary"
                      disabled={submitting || cooldown > 0}
                      onClick={handleRequestOtp}
                    >
                      {cooldown > 0 ? `Resend OTP (${cooldown}s)` : 'Resend OTP'}
                    </ClayButton>
                  </>
                )}
              </div>
            </form>
          )}

          {result && (
            <div className="p-4 rounded-xl bg-[#EDF5EE] border border-[#DDE9DC] space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-black text-[#173F33] text-sm">Reference: {result.referenceCode}</span>
                <span className="px-2 py-0.5 rounded-full bg-[#173F33] text-[#FFFEFA] font-bold">
                  {result.status}
                </span>
              </div>
              <p className="text-[#4B6358]">
                Scope: <strong>{result.scope}</strong> • Submitted:{' '}
                {result.submittedAt ? new Date(result.submittedAt).toLocaleString() : '—'}
                {result.slaDueAt ? ` • Target Review By: ${new Date(result.slaDueAt).toLocaleDateString()}` : ''}
              </p>
              {result.processingExpectations && (
                <p className="text-[#1C2C25]">{result.processingExpectations}</p>
              )}
            </div>
          )}

          <section className="space-y-2 text-sm text-[#4B6358] border-t border-[#DDE9DC] pt-4">
            <h2 className="text-base font-bold text-[#173F33]">1. In-App Deletion &amp; Email Fallback</h2>
            <p>
              Approved farmers (<strong>Profile</strong> tab) and dairy staff (<strong>More</strong> tab) can also submit
              a deletion request directly inside DDFarm. If SMS verification is unavailable, email{' '}
              <a href={`mailto:${contactEmail}`} className="font-semibold text-[#245844] underline">
                {contactEmail}
              </a>{' '}
              referencing your registered mobile number, dairy center name, and Farmer/Staff ID with subject{' '}
              <code>Account Deletion Request</code>.
            </p>
          </section>

          <section className="space-y-2 text-sm text-[#4B6358]">
            <h2 className="text-base font-bold text-[#173F33]">2. Data Deleted vs. Statutorily Retained Records</h2>
            <p>
              {policy?.googlePlayPolicyNote ||
                'App login access, registered personal mobile devices, active sessions, optional facial recognition templates, and local cached drafts are revoked and purged upon identity verification.'}{' '}
              {policy?.slaTargetNote ||
                'Historical milk collection entries, settled payouts, advance/bonus postings, and audit logs are retained solely where required by cooperative accounting and tax law. DDFarm targets an internal operational SLA of up to 30 calendar days once verified.'}
            </p>
          </section>
        </ClayCard>
      </div>
    </div>
  )
}
