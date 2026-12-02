import React, { useState } from 'react'
import { ClayModal, ClayInput, ClayButton, ClayBadge } from '@/components/ui'
import { useHardware } from '@/context/HardwareContext'
import type { CustomerIdentity, MilkCategory } from '@/types'
import { UserPlus, ShieldCheck, AlertCircle, Check } from 'lucide-react'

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
  const [faceConsentAccepted, setFaceConsentAccepted] = useState(false)
  const [startCollectionImmediately, setStartCollectionImmediately] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)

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

    setIsSaving(true)
    try {
      const created = await registerProvisionalCustomerOffline({
        fullName: cleanName,
        mobileNumber: cleanDigits.slice(-10),
        village: village.trim() || 'Local Center',
        permittedCategories: categories,
        rfidCardUid: rfidCardUid.trim() || undefined,
        faceEmbedding: null,
        faceConsentAccepted,
        startCollectionImmediately,
      })

      setFullName('')
      setMobileNumber('')
      setVillage('')
      setRfidCardUid('')
      setFaceConsentAccepted(false)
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
      title="Register New Customer (Provisional Offline)"
      description="Registers a new patron locally as PENDING_SERVER_RECONCILIATION until verified and synced with server."
      size="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex items-start space-x-2">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <strong>Provisional Record Policy:</strong> Marked{' '}
            <span className="font-mono font-bold">PENDING_SERVER_RECONCILIATION</span>.{' '}
            {isNetworkOnline
              ? 'Server will deduplicate by mobile number on sync and remap transactions cleanly.'
              : 'Dependent milk collections are held safely in IndexedDB and synced after server reconciliation.'}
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

          <label className="flex items-start space-x-2 p-2.5 rounded-xl bg-cream border border-border-subtle text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={faceConsentAccepted}
              onChange={(e) => setFaceConsentAccepted(e.target.checked)}
              className="mt-0.5"
            />
            <div>
              <span className="font-bold text-text-primary flex items-center space-x-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>Customer Biometric Enrollment Consent Captured</span>
              </span>
              <span className="text-[11px] text-text-muted block">
                Required before linking biometric identity templates to this customer profile.
              </span>
            </div>
          </label>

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
                <span>Saving...</span>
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
