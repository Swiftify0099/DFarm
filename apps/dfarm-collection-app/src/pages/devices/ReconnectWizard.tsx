import React, { useState, useEffect } from 'react'
import type { HardwareDevice } from '@/types'
import type { AnalyzerModelTarget } from '@dfarm/shared-types'
import { ClayModal, ClayButton, ClayBadge } from '@/components/ui'
import { RefreshCw, CheckCircle2, AlertCircle, Cpu, Cable, Bluetooth, BluetoothOff } from 'lucide-react'
import { useHardware } from '@/context/HardwareContext'
import {
  NUS_RX_CHAR_UUID,
  NUS_SERVICE_UUID,
  NUS_TX_CHAR_UUID,
} from '@/drivers/Esp32BleGatewayDriver'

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
  const {
    connectScale,
    connectAnalyzer,
    connectRfidSerial,
    esp32GatewayState,
    connectEsp32Analyzer,
    disconnectEsp32Analyzer,
  } = useHardware()
  const [isPinging, setIsPinging] = useState(false)
  const [pingResult, setPingResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [isConnectingSerial, setIsConnectingSerial] = useState(false)
  const [isConnectingBle, setIsConnectingBle] = useState(false)
  const [selectedBaudRate, setSelectedBaudRate] = useState<string>('')
  const [selectedAnalyzerModel, setSelectedAnalyzerModel] = useState<AnalyzerModelTarget>('EKOMILK_ULTRA')

  useEffect(() => {
    if (!device) return
    if (device.baudRate) {
      setSelectedBaudRate(String(device.baudRate))
    } else if (device.category === 'DIGITAL_SCALE') {
      setSelectedBaudRate('4800')
    } else if (device.category === 'RFID_READER') {
      setSelectedBaudRate('9600')
    } else {
      // Milk analyzers (e.g. EKOMILK Ultra) require explicit verified operator baud selection
      setSelectedBaudRate('')
    }
    setPingResult(null)
  }, [device?.id, device?.category, device?.baudRate])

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
    const parsedBaud = selectedBaudRate ? Number.parseInt(selectedBaudRate, 10) : NaN
    if (device.category === 'MILK_ANALYZER' && (!Number.isFinite(parsedBaud) || parsedBaud <= 0)) {
      setPingResult({
        ok: false,
        message: 'OEM RS232 baud rate is unverified for EKOMILK analyzers. Select a verified baud rate explicitly before connecting.',
      })
      return
    }

    setIsConnectingSerial(true)
    try {
      let ok = false
      if (device.category === 'DIGITAL_SCALE') {
        ok = await connectScale(Number.isFinite(parsedBaud) && parsedBaud > 0 ? parsedBaud : device.baudRate || 4800)
      } else if (device.category === 'MILK_ANALYZER') {
        ok = await connectAnalyzer(parsedBaud, selectedAnalyzerModel)
      } else if (device.category === 'RFID_READER') {
        ok = await connectRfidSerial(Number.isFinite(parsedBaud) && parsedBaud > 0 ? parsedBaud : device.baudRate || 9600)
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
          message: device.errorMessage || 'Serial port selection was cancelled, permission denied, or serial settings were rejected.',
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

  const handleConnectBle = async () => {
    setIsConnectingBle(true)
    setPingResult(null)
    try {
      const ok = await connectEsp32Analyzer()
      if (ok) {
        setPingResult({
          ok: true,
          message: 'ESP32 BLE Bridge (DDFarm-EKOMILK) connected via Web Bluetooth NUS. Check live notification counters in Hardware Diagnostics.',
        })
        onDeviceRefreshed()
      } else {
        setPingResult({
          ok: false,
          message: esp32GatewayState?.lastError || 'Web Bluetooth selection cancelled or connection failed.',
        })
      }
    } catch (err: any) {
      setPingResult({
        ok: false,
        message: `BLE connection error: ${err.message}`,
      })
    } finally {
      setIsConnectingBle(false)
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
              {device.connectionType === 'WEB_BLUETOOTH'
                ? 'BLE NUS (UART 2400 8N1 read-only)'
                : selectedBaudRate
                ? `${selectedBaudRate} Baud`
                : device.baudRate
                ? `${device.baudRate} Baud`
                : device.connectionType === 'WEB_SERIAL'
                ? 'Unconfigured (Operator Selection Required)'
                : 'Native USB / WASM'}
            </span>
          </div>

          {device.connectionType === 'WEB_BLUETOOTH' && (
            <div className="pt-2 border-t border-border-subtle space-y-1.5 text-[11px] font-mono">
              <p className="font-sans text-text-secondary">
                <strong>ESP32 BLE Bridge</strong> — separate from Direct Analyzer Web Serial. Do not select a COM port here.
              </p>
              <div className="break-all">Service: <strong>{NUS_SERVICE_UUID}</strong></div>
              <div className="break-all">TX Notify: <strong>{NUS_TX_CHAR_UUID}</strong></div>
              <div className="break-all">RX Write: <strong>{NUS_RX_CHAR_UUID}</strong></div>
              <div className="flex flex-wrap gap-x-3 gap-y-0.5 pt-1">
                <span>Notify: <strong>{esp32GatewayState?.notificationsSubscribed ? 'ON' : 'OFF'}</strong></span>
                <span>Events: <strong>{esp32GatewayState?.notificationEventCount ?? 0}</strong></span>
                <span>Bytes: <strong>{esp32GatewayState?.receivedByteCount ?? 0}</strong></span>
                <span>HB: <strong>{esp32GatewayState?.heartbeatCount ?? 0}</strong></span>
                <span>RAW: <strong>{esp32GatewayState?.rawSerialFrameCount ?? 0}</strong></span>
              </div>
            </div>
          )}

          {device.connectionType === 'WEB_SERIAL' && (
            <div className="pt-2 border-t border-border-subtle space-y-2">
              {device.category === 'MILK_ANALYZER' && (
                <div>
                  <label className="block text-[11px] font-semibold text-text-muted mb-1">
                    Analyzer Model Target
                  </label>
                  <select
                    value={selectedAnalyzerModel}
                    onChange={(e) => setSelectedAnalyzerModel(e.target.value as AnalyzerModelTarget)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-border-subtle bg-white text-xs text-text-primary"
                  >
                    <option value="EKOMILK_ULTRA">EKOMILK Ultra (Protocol Unverified — Bench Verification Pending)</option>
                    <option value="MILKANA_KAM98_2A">MILKANA KAM98-2A (Protocol Unverified — Bench Verification Pending)</option>
                    <option value="GENERIC_ASCII">Generic Labeled ASCII (FAT=... SNF=... CLR=...)</option>
                  </select>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-text-muted mb-1">
                  Operator-Verified Serial Baud Rate (bps)
                </label>
                <select
                  value={selectedBaudRate}
                  onChange={(e) => setSelectedBaudRate(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-border-subtle bg-white text-xs font-mono text-text-primary"
                >
                  <option value="">-- Select verified baud rate --</option>
                  <option value="1200">1200</option>
                  <option value="2400">2400</option>
                  <option value="4800">4800</option>
                  <option value="9600">9600</option>
                  <option value="19200">19200</option>
                  <option value="38400">38400</option>
                  <option value="115200">115200</option>
                </select>
              </div>
            </div>
          )}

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
          {device.connectionType === 'WEB_BLUETOOTH' && (
            esp32GatewayState?.status === 'CONNECTED' ? (
              <ClayButton
                variant="secondary"
                size="sm"
                onClick={() => void disconnectEsp32Analyzer()}
                className="flex items-center space-x-1.5"
              >
                <BluetoothOff className="w-3.5 h-3.5" />
                <span>Disconnect ESP32 BLE</span>
              </ClayButton>
            ) : (
              <ClayButton
                variant="secondary"
                size="sm"
                onClick={() => void handleConnectBle()}
                disabled={isConnectingBle || !esp32GatewayState?.isSupported || !esp32GatewayState?.isSecureContext}
                className="flex items-center space-x-1.5"
              >
                <Bluetooth className="w-3.5 h-3.5" />
                <span>{isConnectingBle ? 'Selecting BLE...' : 'Connect ESP32 BLE'}</span>
              </ClayButton>
            )
          )}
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
