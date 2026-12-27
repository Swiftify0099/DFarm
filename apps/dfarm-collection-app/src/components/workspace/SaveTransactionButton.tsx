import React from 'react'
import { ClayButton } from '@/components/ui'
import { ReceiptPrinterVisual } from '@/assets/illustrations'
import { Lock, CheckCircle2 } from 'lucide-react'

interface SaveTransactionButtonProps {
  canSubmit: boolean
  lockReason: string | null
  totalAmount: number
  isSubmitting: boolean
  onSubmit: () => void
  mode?: 'FARMER_INTAKE' | 'DAIRY_SALE_DEBIT'
}

export const SaveTransactionButton: React.FC<SaveTransactionButtonProps> = ({
  canSubmit,
  lockReason,
  totalAmount,
  isSubmitting,
  onSubmit,
  mode = 'FARMER_INTAKE',
}) => {
  const isSale = mode === 'DAIRY_SALE_DEBIT'
  return (
    <div className="space-y-2">
      <ClayButton
        variant={canSubmit ? 'primary' : 'secondary'}
        size="lg"
        onClick={onSubmit}
        disabled={!canSubmit || isSubmitting}
        className={`w-full py-4 text-base font-bold flex items-center justify-center space-x-2 transition-all ${
          canSubmit
            ? 'shadow-lg hover:shadow-xl hover:scale-[1.01]'
            : 'opacity-70 cursor-not-allowed bg-stone-200 text-stone-500'
        }`}
      >
        {isSubmitting ? (
          <>
            <div className="w-5 h-5 rounded-full border-2 border-white border-t-transparent animate-spin" />
            <span>{isSale ? 'Recording Dairy Sale Debit...' : 'Journaling Intake...'}</span>
          </>
        ) : canSubmit ? (
          <>
            <ReceiptPrinterVisual size={24} />
            <span>
              {isSale
                ? `CONFIRM & RECORD DAIRY SALE DEBIT [Ctrl+Enter] (₹ ${totalAmount.toFixed(2)})`
                : `CONFIRM & RECORD INTAKE [Ctrl+Enter] (₹ ${totalAmount.toFixed(2)})`}
            </span>
            <CheckCircle2 className="w-5 h-5 ml-1" />
          </>
        ) : (
          <>
            <Lock className="w-4 h-4 text-stone-500" />
            <span>{isSale ? 'DAIRY SALE LOCKED' : 'RECORD INTAKE LOCKED'}</span>
          </>
        )}
      </ClayButton>

      {!canSubmit && lockReason && (
        <p
          role="alert"
          className="text-center text-xs text-amber-700 font-medium bg-amber-50 py-1.5 px-3 rounded-lg border border-amber-200"
        >
          {lockReason}
        </p>
      )}
    </div>
  )
}
