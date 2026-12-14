import React, { useState, useEffect } from 'react'
import type { ShiftType } from '@/types'
import { formatDateInTimeZone, resolveShiftInTimeZone } from '@dfarm/shared-types'
import { ClayModal, ClayButton } from '@/components/ui'
import { useHardware } from '@/context/HardwareContext'
import { useAuth } from '@/context/AuthContext'
import { pwaService } from '@/services/pwa-service'
import { Sun, Moon, Calendar, Monitor, Clock } from 'lucide-react'

interface OpenSessionModalProps {
  isOpen: boolean
  onClose: () => void
  onSessionOpened?: () => void
}

export const OpenSessionModal: React.FC<OpenSessionModalProps> = ({
  isOpen,
  onClose,
  onSessionOpened,
}) => {
  const { openSession, refreshSession, serverTimeContext, measurementConfig } = useHardware()
  const { operator } = useAuth()

  const dairyTimezone = serverTimeContext?.timezone || operator?.timezone || 'Asia/Kolkata'
  const nowRef = serverTimeContext?.serverTime ? new Date(serverTimeContext.serverTime) : new Date()
  const localBusinessDate =
    serverTimeContext?.businessDate || formatDateInTimeZone(nowRef, dairyTimezone)

  const shiftBounds = {
    morningStartHour:
      serverTimeContext?.morningShiftStartHour ?? measurementConfig?.morningShiftStartHour ?? 5,
    morningEndHour:
      serverTimeContext?.morningShiftEndHour ?? measurementConfig?.morningShiftEndHour ?? 12,
    eveningStartHour:
      serverTimeContext?.eveningShiftStartHour ?? measurementConfig?.eveningShiftStartHour ?? 16,
    eveningEndHour:
      serverTimeContext?.eveningShiftEndHour ?? measurementConfig?.eveningShiftEndHour ?? 23,
  }

  // Default to server-configured shift when inside an active collection window; preserve null outside shift hours
  const resolvedShiftWindow: ShiftType | null =
    serverTimeContext?.shift === 'MORNING' || serverTimeContext?.shift === 'EVENING'
      ? serverTimeContext.shift
      : resolveShiftInTimeZone(nowRef, dairyTimezone, shiftBounds)
  const isCollectionWindowClosed =
    resolvedShiftWindow === null || serverTimeContext?.isCollectionOpen === false
  const [shift, setShift] = useState<ShiftType | null>(resolvedShiftWindow)
  const [businessDate, setBusinessDate] = useState<string>(localBusinessDate)
  const deviceId = operator?.deviceId || 'KIOSK_MAIN'
  const [isOpening, setIsOpening] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (isOpen || isOpening) {
      pwaService.beginCriticalOperation('open-session-modal', 'Shift session open dialog active')
    } else {
      pwaService.endCriticalOperation('open-session-modal')
    }
    return () => {
      pwaService.endCriticalOperation('open-session-modal')
    }
  }, [isOpen, isOpening])

  const handleOpen = async () => {
    if (!shift || isCollectionWindowClosed) {
      setError(
        `Milk collection is currently closed outside scheduled shift hours. ${serverTimeContext?.nextWindowLabel || 'Wait for the next active shift window'}.`
      )
      return
    }
    setIsOpening(true)
    setError(null)
    try {
      await openSession({
        shift,
        businessDate,
      })
      await refreshSession()
      onSessionOpened?.()
      onClose()
    } catch (err: any) {
      setError(err.message || 'Failed to open shift session.')
    } finally {
      setIsOpening(false)
    }
  }

  return (
    <ClayModal
      isOpen={isOpen}
      onClose={onClose}
      title="Open New Shift Collection Session"
      description="Initialize dairy intake counter session for morning or evening operations."
      size="md"
    >
      <div className="space-y-4">
        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-400 text-rose-700 text-xs">
            {error}
          </div>
        )}

        {isCollectionWindowClosed && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs">
            <strong className="block">Collection Window Currently Closed</strong>
            <span>
              {serverTimeContext?.nextWindowLabel || 'Automatic shift opening is disabled outside configured shift hours.'}
            </span>
          </div>
        )}

        {/* Shift Selection */}
        <div>
          <label className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-2">
            Operational Shift
          </label>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setShift('MORNING')}
              className={`p-3 rounded-2xl border-2 flex items-center justify-center space-x-2 transition-all ${
                shift === 'MORNING'
                  ? 'border-primary-orange bg-peach/40 text-primary-orange font-bold shadow-sm'
                  : 'border-border-subtle bg-cream text-text-secondary hover:border-stone-300'
              }`}
            >
              <Sun className="w-5 h-5 text-amber-500" />
              <span>Morning Shift (सकाळ)</span>
            </button>

            <button
              type="button"
              onClick={() => setShift('EVENING')}
              className={`p-3 rounded-2xl border-2 flex items-center justify-center space-x-2 transition-all ${
                shift === 'EVENING'
                  ? 'border-primary-orange bg-peach/40 text-primary-orange font-bold shadow-sm'
                  : 'border-border-subtle bg-cream text-text-secondary hover:border-stone-300'
              }`}
            >
              <Moon className="w-5 h-5 text-indigo-500" />
              <span>Evening Shift (संध्याकाळ)</span>
            </button>
          </div>
        </div>

        {/* Business Date */}
        <div>
          <label className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-1">
            Collection Business Date
          </label>
          <div className="relative">
            <input
              type="date"
              value={businessDate}
              onChange={(e) => setBusinessDate(e.target.value)}
              className="w-full px-3 py-2 bg-cream rounded-xl border border-border-subtle text-sm text-text-primary focus:outline-none focus:border-primary-orange"
            />
            <Calendar className="w-4 h-4 text-text-muted absolute right-3 top-3 pointer-events-none" />
          </div>
        </div>

        {/* Operator & Terminal Meta */}
        <div className="p-3 bg-peach/20 rounded-xl border border-border-subtle space-y-1 text-xs text-text-secondary font-mono">
          <div className="flex justify-between">
            <span className="flex items-center space-x-1">
              <Monitor className="w-3.5 h-3.5 text-text-muted" />
              <span>Terminal:</span>
            </span>
            <span className="font-bold text-text-primary">{deviceId}</span>
          </div>
          <div className="flex justify-between">
            <span className="flex items-center space-x-1">
              <Clock className="w-3.5 h-3.5 text-text-muted" />
              <span>Opening Operator:</span>
            </span>
            <span className="font-bold text-text-primary">
              {operator?.fullName || 'Authorized Dairy Operator'}
            </span>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center justify-end space-x-2 pt-2 border-t border-border-subtle">
          <ClayButton variant="ghost" size="sm" onClick={onClose} disabled={isOpening}>
            Cancel
          </ClayButton>
          <ClayButton
            variant="primary"
            size="sm"
            onClick={handleOpen}
            disabled={isOpening || !shift || isCollectionWindowClosed}
            className="flex items-center space-x-1"
          >
            <Clock className="w-4 h-4 mr-1" />
            <span>{isOpening ? 'Opening Session...' : 'Open Shift Session'}</span>
          </ClayButton>
        </div>
      </div>
    </ClayModal>
  )
}
