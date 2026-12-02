import React, { useState } from 'react'
import type { HardwareDevice } from '@/types'
import { ClayModal, ClayButton, ClayBadge } from '@/components/ui'
import { RefreshCw, CheckCircle2, AlertCircle, Cpu, Cable } from 'lucide-react'
import { useHardware } from '@/context/HardwareContext'

interface ReconnectWizardProps {
  device: HardwareDevice | null
  isOpen: boolean
  onClose: () => void
  onDeviceRefreshed: () => void
}

export const ReconnectWizard: React.FC<ReconnectWizardProps> = ({
  device,
  isOpen,
  onClose,
  onDeviceRefreshed,
}) => {
  const { connectScale, connectAnalyzer, connectRfidSerial } = useHardware()
  const [isPinging, setIsPinging] = useState(false)
  const [pingResult, setPingResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [isConnectingSerial, setIsConnectingSerial] = useState(false)

  if (!device) return null

  const handleTestPing = async () => {
    setIsPinging(true)
    setPingResult(null)
    try {
      await onDeviceRefreshed()
      if (device.status === 'CONNECTED') {
        setPingResult({
          ok: true,
          message: `Device verified connected via ${device.connectionType} (${device.portOrEndpoint || 'Active Port'}).`,
        })
      } else {
        setPingResult({
          ok: false,
          message: `Hardware device is ${device.status} (${device.portOrEndpoint || 'No port bound'}). Connect the real device before testing.`,
        })
      }
    } finally {
      setIsPinging(false)
    }
  }

  const handleConnectSerialPort = async () => {
    setIsConnectingSerial(true)
    try {
      let ok = false
      if (device.category === 'DIGITAL_SCALE') {
        ok = await connectScale(device.baudRate || 4800)
      } else if (device.category === 'MILK_ANALYZER') {
        ok = await connectAnalyzer(device.baudRate || 19200)
      } else if (device.category === 'RFID_READER') {
        ok = await connectRfidSerial(device.baudRate || 9600)
      }

      if (ok) {
        setPingResult({
          ok: true,
          message: 'Web Serial port connected successfully! Continuous stream active.',
        })
        onDeviceRefreshed()
      } else {
        setPingResult({
          ok: false,
          message: 'Serial port selection was cancelled or permission denied.',
        })
      }
    } catch (err: any) {
      setPingResult({
        ok: false,
        message: `Connection error: ${err.message}`,
      })
    } finally {
      setIsConnectingSerial(false)
    }
  }

  return (
    <ClayModal
      isOpen={isOpen}
      onClose={onClose}
      title={`Device Calibration: ${device.name}`}
      description={`Port: ${device.portOrEndpoint} • Connection: ${device.connectionType}`}
      size="md"
    >
      <div className="space-y-4">
        <div className="p-4 rounded-xl bg-cream border border-border-subtle space-y-2 text-xs">
          <div className="flex justify-between items-center">
            <span className="text-text-muted">Current Connection Status:</span>
            <ClayBadge variant={device.status === 'CONNECTED' ? 'success' : 'danger'} size="sm">
              {device.status}
            </ClayBadge>
          </div>

          <div className="flex justify-between items-center">
            <span className="text-text-muted">Baud Rate / Protocol:</span>
            <span className="font-mono font-semibold text-text-primary">
              {device.baudRate ? `${device.baudRate} Baud` : 'Native USB / WASM'}
            </span>
          </div>

          <div className="flex justify-between items-center">
            <span className="text-text-muted">Last Reported Reading:</span>
            <span className="font-mono text-text-primary text-[11px] truncate max-w-[240px]">
              {device.lastReading || 'None'}
            </span>
          </div>
        </div>

        {pingResult && (
          <div
            className={`p-3 rounded-xl flex items-center space-x-2 text-xs border ${
              pingResult.ok
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : 'bg-rose-50 border-rose-300 text-rose-800'
            }`}
          >
            {pingResult.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
            )}
            <span>{pingResult.message}</span>
          </div>
        )}

        <div className="flex justify-end space-x-2 pt-2">
          <ClayButton variant="outline" size="sm" onClick={onClose}>
            Done
          </ClayButton>
          {device.connectionType === 'WEB_SERIAL' && (
            <ClayButton
              variant="secondary"
              size="sm"
              onClick={handleConnectSerialPort}
              disabled={isConnectingSerial}
              className="flex items-center space-x-1.5"
            >
              <Cable className="w-3.5 h-3.5" />
              <span>{isConnectingSerial ? 'Selecting Port...' : 'Connect Serial Port'}</span>
            </ClayButton>
          )}
          <ClayButton
            variant="primary"
            size="sm"
            onClick={handleTestPing}
            disabled={isPinging}
            className="flex items-center space-x-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isPinging ? 'animate-spin' : ''}`} />
            <span>{isPinging ? 'Testing Device...' : 'Send Hardware Ping Test'}</span>
          </ClayButton>
        </div>
      </div>
    </ClayModal>
  )
}
