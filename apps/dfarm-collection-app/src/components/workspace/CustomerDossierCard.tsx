import React from 'react'
import type { CustomerIdentity } from '@/types'
import { useHardware } from '@/context/HardwareContext'
import { ClayCard, ClayBadge, ClayButton } from '@/components/ui'
import { CowIntakeVisual, BuffaloIntakeVisual } from '@/assets/illustrations'
import { User, MapPin, Phone, ShieldCheck, Calendar, CheckCircle2, CreditCard, X } from 'lucide-react'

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
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-md shrink-0">
              <CreditCard className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center flex-wrap gap-1.5">
                <ClayBadge variant="primary" size="sm">
                  DAIRY MILK DEBIT CARD
                </ClayBadge>
                <span className="text-[11px] font-mono font-bold text-indigo-800">
                  {activeDairyDebitCard.cardUid}
                </span>
              </div>
              <h3 className="text-base font-bold text-dfarm-text mt-1 truncate">
                {activeDairyDebitCard.issuedLabel}
              </h3>
              {activeDairyDebitCard.holderName && (
                <p className="text-xs text-dfarm-text-secondary">
                  Holder: <strong>{activeDairyDebitCard.holderName}</strong>
                </p>
              )}
            </div>
          </div>
          <ClayButton
            variant="ghost"
            size="sm"
            onClick={clearDairyDebitMode}
            title="Exit Dairy Sale Debit mode"
            className="min-w-[40px] min-h-[40px]"
          >
            <X className="w-4 h-4" />
          </ClayButton>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2.5 border-t border-indigo-200 text-xs text-indigo-900">
          <div>
            <span className="text-[10px] uppercase text-indigo-600 font-bold block">Card Purpose / Mode</span>
            <span className="font-semibold">DAIRY_MILK_DEBIT (Sale)</span>
          </div>
          <div>
            <span className="text-[10px] uppercase text-indigo-600 font-bold block">Card Status</span>
            <span className="font-semibold font-mono">{activeDairyDebitCard.status}</span>
          </div>
          <div>
            <span className="text-[10px] uppercase text-indigo-600 font-bold block">Daily Quota Cap</span>
            <span className="font-semibold font-mono">
              {activeDairyDebitCard.maxDailyLiters ? `${activeDairyDebitCard.maxDailyLiters} L / day` : 'Uncapped'}
            </span>
          </div>
          {activeDairyDebitCard.linkedCustomerName && (
            <div className="col-span-2 sm:col-span-3">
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
      <ClayCard className="p-4 flex flex-col justify-center items-center text-center h-full min-h-[148px] border-dashed border-dfarm-border bg-dfarm-surface/80">
        <div className="w-10 h-10 rounded-full bg-dfarm-peach/70 flex items-center justify-center text-dfarm-orange mb-2">
          <User className="w-5 h-5" />
        </div>
        <p className="text-sm font-bold text-dfarm-text">No Patron Identified</p>
        <p className="text-xs text-dfarm-text-muted mt-1 max-w-[260px] leading-relaxed">
          Search farmer code / mobile above, tap RFID card, or start camera identification.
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
      className={`p-3.5 sm:p-4 flex flex-col gap-3 border-l-4 ${
        isProvisional ? 'border-l-amber-500 bg-amber-50/25' : 'border-l-dfarm-orange bg-dfarm-surface'
      }`}
    >
      <div className="space-y-2.5">
        {/* Top Row: Green Check + Code + Status */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5" />
              </span>
              <span className="text-base font-extrabold font-mono text-dfarm-text tracking-tight">
                {customer.customerCode || customer.farmerCode}
              </span>
              {identificationMethod && (
                <span className="text-[10px] font-semibold bg-dfarm-surface-alt text-dfarm-text-muted border border-dfarm-border px-1.5 py-0.5 rounded-md">
                  {identificationMethod.replace(/_/g, ' ')}
                </span>
              )}
            </div>
            <h3 className="text-base sm:text-[17px] font-extrabold text-dfarm-text leading-snug mt-1">
              {customer.fullName}
            </h3>
          </div>

          <div className="shrink-0">
            {isProvisional ? (
              <ClayBadge variant="warning" size="sm">
                PROVISIONAL
              </ClayBadge>
            ) : (
              <ClayBadge variant={customer.status === 'ACTIVE' ? 'success' : 'danger'} size="sm">
                {customer.status}
              </ClayBadge>
            )}
          </div>
        </div>

        {/* Village + Masked Mobile */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-1.5 text-xs text-dfarm-text-secondary">
          <div className="flex items-center gap-1.5 min-w-0">
            <MapPin className="w-3.5 h-3.5 text-dfarm-text-muted shrink-0" />
            <span className="truncate font-medium">{customer.village || 'Local Center'}</span>
          </div>
          <div className="flex items-center gap-1.5 min-w-0">
            <Phone className="w-3.5 h-3.5 text-dfarm-text-muted shrink-0" />
            <span className="font-mono font-medium truncate">{formatMaskedMobile(customer.mobileNumber)}</span>
          </div>
        </div>

        {/* Milk Category & Biometric Status Row */}
        <div className="pt-2.5 border-t border-dfarm-border flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 font-extrabold text-dfarm-orange-hover">
            {customer.preferredCategory === 'BUFFALO' ? (
              <BuffaloIntakeVisual size={20} />
            ) : (
              <CowIntakeVisual size={20} />
            )}
            <span>{customer.preferredCategory} MILK</span>
          </div>

          <div className="flex items-center gap-1 text-xs">
            <ShieldCheck
              className={`w-3.5 h-3.5 shrink-0 ${
                customer.biometric ? 'text-emerald-600' : 'text-dfarm-text-muted'
              }`}
            />
            <span className={`font-semibold ${customer.biometric ? 'text-emerald-700' : 'text-dfarm-text-muted'}`}>
              {isProvisional
                ? 'Biometric Pending Sync'
                : customer.biometric
                ? `Biometric Enrolled (${customer.biometric.qualityScore}%)`
                : 'Not Enrolled'}
            </span>
          </div>
        </div>
      </div>

      {/* Bottom Balance & Last Delivery */}
      <div className="mt-3 pt-2.5 border-t border-dfarm-border space-y-2">
        <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-dfarm-peach/45 border border-dfarm-orange/15">
          <span className="text-xs font-bold text-dfarm-text-secondary">Balance</span>
          <span className="text-base sm:text-lg font-extrabold font-mono text-dfarm-orange-hover tabular-nums">
            ₹{Number(customer.balanceDue || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </span>
        </div>

        {customer.lastDelivery && (
          <div className="flex items-center justify-between text-[11px] text-dfarm-text-muted px-1">
            <span className="flex items-center gap-1">
              <Calendar className="w-3 h-3 text-dfarm-orange" />
              <span>Last Intake</span>
            </span>
            <span className="font-semibold text-dfarm-text">
              {customer.lastDelivery.liters} L ({customer.lastDelivery.shift})
            </span>
          </div>
        )}
      </div>
    </ClayCard>
  )
}
