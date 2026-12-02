import React from 'react'
import type { CustomerIdentity } from '@/types'
import { useHardware } from '@/context/HardwareContext'
import { ClayCard, ClayBadge, ClayButton } from '@/components/ui'
import { User, MapPin, Phone, ShieldCheck, Calendar, Wallet, CheckCircle, CreditCard, X } from 'lucide-react'

interface CustomerDossierCardProps {
  customer: CustomerIdentity | null
  identificationMethod?: string | null
}

export const CustomerDossierCard: React.FC<CustomerDossierCardProps> = ({
  customer,
  identificationMethod,
}) => {
  const { activeDairyDebitCard, clearDairyDebitMode } = useHardware()

  if (activeDairyDebitCard) {
    return (
      <ClayCard className="p-4 flex flex-col justify-between h-full border-l-4 border-l-indigo-600 bg-indigo-50/40 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-md shrink-0">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center flex-wrap gap-1.5">
                <ClayBadge variant="primary" size="sm">
                  DAIRY MILK DEBIT CARD
                </ClayBadge>
                <span className="text-[11px] font-mono font-bold text-indigo-800">
                  {activeDairyDebitCard.cardUid}
                </span>
              </div>
              <h3 className="text-base font-bold text-text-primary mt-1">
                {activeDairyDebitCard.issuedLabel}
              </h3>
              {activeDairyDebitCard.holderName && (
                <p className="text-xs text-text-secondary">
                  Holder: <strong>{activeDairyDebitCard.holderName}</strong>
                </p>
              )}
            </div>
          </div>
          <ClayButton variant="ghost" size="sm" onClick={clearDairyDebitMode} title="Exit Dairy Sale Debit mode">
            <X className="w-4 h-4" />
          </ClayButton>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-2 border-t border-indigo-200 text-xs text-indigo-900">
          <div>
            <span className="text-[10px] uppercase text-indigo-600 font-bold block">Accounting Mode</span>
            <span className="font-semibold">Dairy Milk Sale / Debit</span>
          </div>
          <div>
            <span className="text-[10px] uppercase text-indigo-600 font-bold block">Daily Quota Cap</span>
            <span className="font-semibold font-mono">
              {activeDairyDebitCard.maxDailyLiters ? `${activeDairyDebitCard.maxDailyLiters} L / day` : 'Uncapped'}
            </span>
          </div>
          {activeDairyDebitCard.linkedCustomerName && (
            <div className="col-span-2">
              <span className="text-[10px] uppercase text-indigo-600 font-bold block">Linked Buyer Account</span>
              <span className="font-semibold">
                {activeDairyDebitCard.linkedCustomerName} ({activeDairyDebitCard.linkedCustomerCode}) — Ledger Debit
              </span>
            </div>
          )}
        </div>
      </ClayCard>
    )
  }

  if (!customer) {
    return (
      <ClayCard className="p-4 flex flex-col justify-center items-center text-center h-full min-h-[140px] border-dashed border-border-subtle bg-peach/20">
        <div className="w-10 h-10 rounded-full bg-peach/60 flex items-center justify-center text-primary-orange mb-1.5">
          <User className="w-5 h-5" />
        </div>
        <p className="text-sm font-semibold text-text-primary">No Patron Identified</p>
        <p className="text-xs text-text-muted mt-0.5 max-w-[280px]">
          Enter farmer code / mobile above, position before camera, tap RFID card, or register new offline customer.
        </p>
      </ClayCard>
    )
  }

  const formatMaskedMobile = (mobile: string) => {
    if (!mobile) return 'Not registered'
    const clean = mobile.replace(/\D/g, '')
    if (clean.length >= 10) {
      return `+91 ${clean.slice(0, 4)}****${clean.slice(-2)}`
    }
    return `+91 ${mobile}`
  }

  const isProvisional = Boolean(
    customer.isProvisional || customer.status === 'PENDING_SERVER_RECONCILIATION'
  )

  return (
    <ClayCard
      className={`p-4 flex flex-col justify-between h-full border-l-4 ${
        isProvisional ? 'border-l-amber-500 bg-amber-50/30' : 'border-l-primary-orange bg-cream'
      }`}
    >
      <div>
        <div className="flex items-start justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-primary-orange to-secondary-orange text-white flex items-center justify-center font-bold text-base shadow-md shrink-0">
              {customer.fullName.charAt(0)}
            </div>
            <div>
              <div className="flex items-center space-x-1.5 flex-wrap gap-1">
                <span className="text-xs font-mono font-bold bg-peach px-2 py-0.5 rounded text-primary-orange border border-primary-orange/20">
                  {customer.customerCode || customer.farmerCode}
                </span>
                {isProvisional ? (
                  <ClayBadge variant="warning" size="sm">
                    PENDING_SERVER_RECONCILIATION
                  </ClayBadge>
                ) : (
                  <ClayBadge variant={customer.status === 'ACTIVE' ? 'success' : 'danger'} size="sm">
                    {customer.status}
                  </ClayBadge>
                )}
                {identificationMethod && (
                  <span className="text-[10px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 px-1.5 py-0.5 rounded-full flex items-center space-x-1">
                    <CheckCircle className="w-2.5 h-2.5" />
                    <span>{identificationMethod}</span>
                  </span>
                )}
              </div>
              <h3 className="text-base font-bold text-text-primary leading-snug mt-1">
                {customer.fullName}
              </h3>
            </div>
          </div>

          <div className="text-right shrink-0">
            <span className="text-[10px] text-text-muted font-medium uppercase tracking-wider block">
              Preferred
            </span>
            <ClayBadge variant="primary" size="sm" className="mt-0.5">
              {customer.preferredCategory} MILK
            </ClayBadge>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 mt-3 pt-3 border-t border-border-subtle text-xs">
          <div className="flex items-center space-x-2 text-text-secondary truncate">
            <MapPin className="w-3.5 h-3.5 text-primary-orange flex-shrink-0" />
            <span className="truncate">{customer.village || 'Local Center'}</span>
          </div>

          <div className="flex items-center space-x-2 text-text-secondary">
            <Phone className="w-3.5 h-3.5 text-primary-orange flex-shrink-0" />
            <span className="font-mono">{formatMaskedMobile(customer.mobileNumber)}</span>
          </div>

          <div className="flex items-center space-x-2 text-text-secondary">
            <Wallet className="w-3.5 h-3.5 text-primary-orange flex-shrink-0" />
            <span>
              Pending:{' '}
              <strong className="text-text-primary font-mono">
                ₹{Number(customer.balanceDue || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </strong>
            </span>
          </div>

          <div className="flex items-center space-x-2 text-text-secondary">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0" />
            <span>
              Biometrics:{' '}
              <strong className={customer.biometric ? 'text-emerald-700' : 'text-text-muted'}>
                {isProvisional
                  ? 'Pending Sync'
                  : customer.biometric
                  ? `${customer.biometric.qualityScore}%`
                  : 'Not Enrolled'}
              </strong>
            </span>
          </div>
        </div>
      </div>

      {customer.lastDelivery && (
        <div className="mt-3 pt-2 border-t border-border-subtle flex items-center justify-between text-[11px] text-text-muted bg-peach/30 px-2.5 py-1.5 rounded-lg">
          <div className="flex items-center space-x-1.5">
            <Calendar className="w-3 h-3 text-primary-orange" />
            <span>Last Intake:</span>
          </div>
          <span className="font-semibold text-text-primary">
            {customer.lastDelivery.liters} L ({customer.lastDelivery.shift} shift)
          </span>
        </div>
      )}
    </ClayCard>
  )
}
