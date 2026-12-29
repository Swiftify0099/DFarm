import React, { useState } from 'react'
import {
  EKOMILK_KEYPAD_GPIO_MAP,
  EKOMILK_KEYPAD_KEYS,
  HARDWARE_SEQUENCE_NOT_VERIFIED_CODE,
  normalizeRoleKey,
  type EkomilkKeypadKey,
} from '@dfarm/shared-types'
import type { HardwareDevice } from '@/types'
import { useHardware } from '@/context/HardwareContext'
import { useOptionalAuth } from '@/context/AuthContext'
import { ClayCard, ClayButton, ClayBadge } from '@/components/ui'
import { MachineHealthBar } from '@/components/layout/MachineHealthBar'
import { PwaDiagnosticsCard } from '@/components/diagnostics/PwaDiagnosticsCard'
import { CameraConfigModal } from './CameraConfigModal'
import { ReconnectWizard } from './ReconnectWizard'
import {
  Bluetooth,
  BluetoothOff,
  Cpu,
  Camera,
  Radio,
  Activity,
  Scale,
  Cloud,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Sliders,
  SlidersHorizontal,
} from 'lucide-react'
import {
  NUS_RX_CHAR_UUID,
  NUS_SERVICE_UUID,
  NUS_TX_CHAR_UUID,
  classifyEsp32PipelineStage,
} from '@/drivers/Esp32BleGatewayDriver'

export const DeviceDiagnostics: React.FC = () => {
  const {
    devices,
    measurements,
    refreshDevices,
    esp32GatewayState,
    connectEsp32Analyzer,
    disconnectEsp32Analyzer,
    refreshEsp32TrustRegistry,
    sendEsp32KeypadCommand,
  } = useHardware()
  const auth = useOptionalAuth()
  const roleKey = normalizeRoleKey(auth?.operator?.role)
  const canUseKeypad = ['SUPER_ADMIN', 'PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN'].includes(roleKey)
  const [selectedDevice, setSelectedDevice] = useState<HardwareDevice | null>(null)
  const [isWizardOpen, setIsWizardOpen] = useState(false)
  const [isCameraConfigOpen, setIsCameraConfigOpen] = useState(false)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [keypadNotice, setKeypadNotice] = useState<string | null>(null)

  const handleKeypadPress = async (key: EkomilkKeypadKey) => {
    setKeypadNotice(null)
    const res = await sendEsp32KeypadCommand(key)
    if (res.ok) {
      setKeypadNotice(`KEY_ACK verified: ${key} (GPIO${EKOMILK_KEYPAD_GPIO_MAP[key]}) pulsed 250ms (#${res.commandId}).`)
    } else {
      setKeypadNotice(`${res.status}: ${res.error || 'Command rejected or timed out.'}`)
    }
  }

  const handleRefreshAll = async () => {
    setIsRefreshing(true)
    await refreshDevices()
    setTimeout(() => setIsRefreshing(false), 500)
  }

  const getDeviceIcon = (category: string) => {
    switch (category) {
      case 'CAMERA':
        return Camera
      case 'FACE_MODEL':
        return Cpu
      case 'RFID_READER':
        return Radio
      case 'MILK_ANALYZER':
        return Activity
      case 'DIGITAL_SCALE':
        return Scale
      case 'CLOUD_NETWORK':
        return Cloud
      default:
        return Cpu
    }
  }

  const handleOpenDevice = (dev: HardwareDevice) => {
    setSelectedDevice(dev)
    if (dev.category === 'CAMERA') {
      setIsCameraConfigOpen(true)
    } else {
      setIsWizardOpen(true)
    }
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2">
            <Cpu className="w-5 h-5 text-primary-orange" />
            <h2 className="text-xl font-bold text-text-primary">Hardware Telemetry & Diagnostics (F4)</h2>
          </div>
          <p className="text-xs text-text-muted mt-1">
            Real-time port polling, camera frame rates, ONNX inference latency, and serial communication.
          </p>
        </div>

        <ClayButton
          variant="secondary"
          size="sm"
          onClick={handleRefreshAll}
          disabled={isRefreshing}
          className="flex items-center space-x-1.5 text-xs"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          <span>Poll All Peripherals</span>
        </ClayButton>
      </div>

      {/* Live Telemetry Summary Strip */}
      <MachineHealthBar embedded />

      {/* Hardware Devices Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {devices.map((device) => {
          const Icon = getDeviceIcon(device.category)
          const isConnected = device.status === 'CONNECTED'

          return (
            <ClayCard
              key={device.id}
              className="p-5 bg-cream flex flex-col justify-between border-t-4 border-t-primary-orange transition-all hover:shadow-md"
            >
              <div>
                <div className="flex items-start justify-between">
                  <div className="flex items-center space-x-3">
                    <div className="w-10 h-10 rounded-xl bg-peach flex items-center justify-center text-primary-orange shadow-inner">
                      <Icon className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-text-primary">{device.name}</h3>
                      <p className="text-[10px] text-text-muted font-mono">{device.connectionType}</p>
                    </div>
                  </div>

                  <ClayBadge variant={isConnected ? 'success' : 'danger'} size="sm">
                    {device.status}
                  </ClayBadge>
                </div>

                <div className="mt-4 space-y-2 text-xs">
                  <div className="p-2.5 rounded-xl bg-peach/30 border border-border-subtle flex justify-between">
                    <span className="text-text-muted">Port / Target:</span>
                    <span className="font-mono font-semibold text-text-primary truncate max-w-[160px]">
                      {device.portOrEndpoint}
                    </span>
                  </div>

                  {device.baudRate && (
                    <div className="flex justify-between px-1">
                      <span className="text-text-muted">Baud Rate:</span>
                      <span className="font-mono font-semibold text-text-primary">
                        {device.baudRate} bps
                      </span>
                    </div>
                  )}

                  <div className="px-1 pt-1">
                    <span className="text-text-muted block text-[10px] uppercase font-bold">
                      Telemetry Feed:
                    </span>
                    <p className="font-mono text-xs text-text-primary truncate mt-0.5">
                      {device.lastReading || 'No data reported'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-5 pt-3 border-t border-border-subtle flex items-center justify-between">
                <span className="text-[10px] text-text-muted font-mono">
                  Ping:{' '}
                  {device.lastPing && !Number.isNaN(Date.parse(device.lastPing))
                    ? new Date(device.lastPing).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                    : 'Never'}
                </span>

                <ClayButton
                  variant="outline"
                  size="sm"
                  onClick={() => handleOpenDevice(device)}
                  className="flex items-center space-x-1 text-xs"
                >
                  <SlidersHorizontal className="w-3 h-3" />
                  <span>Test / Calibrate</span>
                </ClayButton>
              </div>
            </ClayCard>
          )
        })}
      </div>

      {/* Live ESP32 BLE Bridge Diagnostics (Separate from Direct Analyzer Web Serial) */}
      {esp32GatewayState && (() => {
        const displayFrame =
          esp32GatewayState.latestFrame || esp32GatewayState.diagnosticPreview?.frame || null
        const appliedToMeasurements = Boolean(
          esp32GatewayState.latestFrame &&
            esp32GatewayState.trustStatus === 'VERIFIED_REGISTERED' &&
            esp32GatewayState.latestFrame.channels.fat.value !== null &&
            measurements &&
            Math.abs(measurements.fat - esp32GatewayState.latestFrame.channels.fat.value) < 0.01
        )
        const diagnosis = classifyEsp32PipelineStage(esp32GatewayState, {
          appliedToMeasurements,
        })
        const diagBoxClass =
          diagnosis.severity === 'ok'
            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
            : diagnosis.severity === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : diagnosis.severity === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-peach/25 border-border-subtle text-text-primary'

        return (
          <ClayCard className="p-5 bg-cream space-y-4 border border-border-subtle">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Bluetooth className="w-4 h-4 text-primary-orange" />
                  <h3 className="text-sm font-bold text-text-primary">
                    ESP32 BLE Bridge Diagnostics — DDFarm-EKOMILK (Web Bluetooth NUS)
                  </h3>
                  <ClayBadge
                    variant={
                      esp32GatewayState.status === 'CONNECTED'
                        ? 'success'
                        : esp32GatewayState.status === 'REVOKED' || esp32GatewayState.status === 'ERROR'
                          ? 'danger'
                          : 'warning'
                    }
                    size="sm"
                  >
                    {esp32GatewayState.status}
                  </ClayBadge>
                  <ClayBadge
                    variant={esp32GatewayState.notificationsSubscribed ? 'success' : 'neutral'}
                    size="sm"
                  >
                    TX Notify: {esp32GatewayState.notificationsSubscribed ? 'SUBSCRIBED' : 'OFF'}
                  </ClayBadge>
                  <ClayBadge
                    variant={esp32GatewayState.trustStatus === 'VERIFIED_REGISTERED' ? 'success' : 'warning'}
                    size="sm"
                  >
                    {esp32GatewayState.trustStatus}
                  </ClayBadge>
                </div>
                <p className="text-[11px] text-text-muted">
                  Separate transport from Direct Analyzer Web Serial (<code className="font-mono">WEB_SERIAL</code>). Uses Chrome Web Bluetooth GATT Nordic UART Service only.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {refreshEsp32TrustRegistry && (
                  <ClayButton
                    variant="outline"
                    size="sm"
                    onClick={() => void refreshEsp32TrustRegistry()}
                  >
                    <RefreshCw className="w-3.5 h-3.5 mr-1" />
                    Check Registry
                  </ClayButton>
                )}
                {esp32GatewayState.status === 'CONNECTED' ? (
                  <ClayButton
                    variant="secondary"
                    size="sm"
                    onClick={() => void disconnectEsp32Analyzer()}
                  >
                    <BluetoothOff className="w-3.5 h-3.5 mr-1" />
                    Disconnect ESP32 BLE
                  </ClayButton>
                ) : (
                  <ClayButton
                    variant="primary"
                    size="sm"
                    disabled={!esp32GatewayState.isSupported || !esp32GatewayState.isSecureContext}
                    onClick={() => void connectEsp32Analyzer()}
                  >
                    <Bluetooth className="w-3.5 h-3.5 mr-1" />
                    {esp32GatewayState.status === 'CONNECTING'
                      ? 'Selecting DDFarm-EKOMILK...'
                      : 'Connect ESP32 BLE'}
                  </ClayButton>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[10px] font-mono bg-white border border-border-subtle rounded-xl p-3">
              <div className="break-all">
                <span className="text-text-muted block">NUS Service UUID</span>
                <strong>{NUS_SERVICE_UUID}</strong>
              </div>
              <div className="break-all">
                <span className="text-text-muted block">TX Notify UUID</span>
                <strong>{NUS_TX_CHAR_UUID}</strong>
              </div>
              <div className="break-all">
                <span className="text-text-muted block">RX Write UUID</span>
                <strong>{NUS_RX_CHAR_UUID}</strong>
              </div>
            </div>

            {esp32GatewayState.unsupportedReason && (
              <div className="p-3 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>{esp32GatewayState.unsupportedReason}</span>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-xs font-mono">
              <div className="p-2.5 rounded-xl bg-white border border-border-subtle">
                <span className="text-[10px] text-text-muted block">Notifications</span>
                <strong className="text-sm">{esp32GatewayState.notificationEventCount ?? 0}</strong>
              </div>
              <div className="p-2.5 rounded-xl bg-white border border-border-subtle">
                <span className="text-[10px] text-text-muted block">RX Bytes</span>
                <strong className="text-sm">{esp32GatewayState.receivedByteCount ?? 0}</strong>
              </div>
              <div className="p-2.5 rounded-xl bg-white border border-border-subtle">
                <span className="text-[10px] text-text-muted block">HEARTBEAT</span>
                <strong className="text-sm">{esp32GatewayState.heartbeatCount ?? 0}</strong>
              </div>
              <div className="p-2.5 rounded-xl bg-white border border-border-subtle">
                <span className="text-[10px] text-text-muted block">RAW_SERIAL</span>
                <strong className="text-sm">{esp32GatewayState.rawSerialFrameCount ?? 0}</strong>
              </div>
              <div className="p-2.5 rounded-xl bg-white border border-border-subtle">
                <span className="text-[10px] text-text-muted block">Decoded OK</span>
                <strong className="text-sm">{esp32GatewayState.analyzerFramesReceived ?? 0}</strong>
              </div>
              <div className="p-2.5 rounded-xl bg-white border border-border-subtle">
                <span className="text-[10px] text-text-muted block">Invalid JSON</span>
                <strong className="text-sm text-rose-700">{esp32GatewayState.invalidJsonCount ?? 0}</strong>
              </div>
              <div className="p-2.5 rounded-xl bg-white border border-border-subtle">
                <span className="text-[10px] text-text-muted block">CRC Errors</span>
                <strong className="text-sm text-rose-700">{esp32GatewayState.crcFailureCount ?? 0}</strong>
              </div>
              <div className="p-2.5 rounded-xl bg-white border border-border-subtle">
                <span className="text-[10px] text-text-muted block">Last Seq</span>
                <strong className="text-sm">
                  {esp32GatewayState.lastSequence >= 0 ? esp32GatewayState.lastSequence : '—'}
                </strong>
              </div>
            </div>

            <div className={`p-3 rounded-xl border text-xs space-y-1 ${diagBoxClass}`}>
              <div className="font-bold flex items-center gap-1.5">
                {diagnosis.severity === 'ok' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{diagnosis.caseLabel}</span>
              </div>
              <p>{diagnosis.summary}</p>
              <p className="text-[11px] opacity-90">{diagnosis.action}</p>
              <p className="text-[10px] font-mono opacity-80 pt-1">
                USB Serial Monitor (115200) comparison counters: totalBytesReceived • validFramesReceived • rejectedFramesCount • envelopesSentCount • sequenceCounter
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs font-mono">
              <div className="p-3 rounded-xl bg-white border border-border-subtle space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase text-text-muted">
                    Exact Raw 29-Digit Payload
                  </span>
                  <span className="text-[10px] text-text-muted">
                    {esp32GatewayState.lastDecoderStatus || 'NONE'}
                  </span>
                </div>
                <p className="text-xs font-bold text-text-primary break-all select-all">
                  {esp32GatewayState.lastRawFramePayload || 'No RAW_SERIAL_FRAME payload received yet.'}
                </p>
                <div className="text-[10px] text-text-muted flex flex-wrap gap-x-3 gap-y-0.5 pt-1">
                  <span>
                    Last RX:{' '}
                    {esp32GatewayState.lastReceivedAtMs
                      ? new Date(esp32GatewayState.lastReceivedAtMs).toLocaleTimeString()
                      : 'Never'}
                  </span>
                  <span>
                    Last Frame:{' '}
                    {esp32GatewayState.lastAnalyzerFrameAtMs
                      ? new Date(esp32GatewayState.lastAnalyzerFrameAtMs).toLocaleTimeString()
                      : 'Never'}
                  </span>
                  <span>Bridge: {esp32GatewayState.bridgeDeviceId || '—'}</span>
                  <span>FW: {esp32GatewayState.firmwareVersion || '—'}</span>
                </div>
                {displayFrame && (
                  <p className="text-[11px] text-text-primary pt-1">
                    FAT {displayFrame.channels.fat.rawToken ?? 'N/A'}% • SNF{' '}
                    {displayFrame.channels.snf.rawToken ?? 'N/A'}% • CLR{' '}
                    {displayFrame.channels.clr.rawToken ?? 'N/A'} • Water (RO){' '}
                    {displayFrame.channels.addedWater.rawToken ?? 'N/A'}% • Protein (RO){' '}
                    {displayFrame.channels.protein.rawToken ?? 'N/A'}%
                  </p>
                )}
              </div>

              <div className="p-3 rounded-xl bg-white border border-border-subtle space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase text-text-muted">
                    Last Received Envelope
                  </span>
                  <span className="text-[10px] text-text-muted">
                    {esp32GatewayState.lastEnvelopeMsgType || 'NONE'} • CRC{' '}
                    {esp32GatewayState.lastEnvelopeCrcValid === true
                      ? 'OK'
                      : esp32GatewayState.lastEnvelopeCrcValid === false
                        ? 'FAIL'
                        : 'N/A'}
                  </span>
                </div>
                <pre className="text-[10px] text-text-primary whitespace-pre-wrap break-all max-h-28 overflow-y-auto select-all">
                  {esp32GatewayState.lastEnvelopeJson || 'No BLE envelope received yet.'}
                </pre>
                {esp32GatewayState.lastError && (
                  <p className="text-[10px] text-rose-700 pt-1">
                    Last Error: {esp32GatewayState.lastError}
                  </p>
                )}
              </div>
            </div>
          </ClayCard>
        )
      })()}

      {/* EKOMILK BLE Keypad Control (Owner / Admin only; strictly separate from RS232 UART) */}
      {canUseKeypad && esp32GatewayState && (
        <ClayCard className="p-5 bg-cream space-y-3 border border-border-subtle">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-text-primary">
                EKOMILK KAM98-2A BLE Keypad Control
              </h3>
              <p className="text-[11px] text-text-muted">
                FW: {esp32GatewayState.firmwareVersion || 'Unknown'} • Status: {esp32GatewayState.status} • {HARDWARE_SEQUENCE_NOT_VERIFIED_CODE}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <ClayBadge
                variant={esp32GatewayState.keypadState?.status === 'ACK_SUCCESS' ? 'success' : esp32GatewayState.keypadState?.pending ? 'warning' : 'danger'}
                size="sm"
              >
                {esp32GatewayState.keypadState?.status || 'IDLE'}
              </ClayBadge>
              {esp32GatewayState.status === 'CONNECTED' ? (
                <ClayButton variant="secondary" size="sm" onClick={() => void disconnectEsp32Analyzer()}>
                  Disconnect BLE
                </ClayButton>
              ) : (
                <ClayButton
                  variant="primary"
                  size="sm"
                  disabled={!esp32GatewayState.isSupported || !esp32GatewayState.isSecureContext}
                  onClick={() => void connectEsp32Analyzer()}
                >
                  Connect ESP32 BLE
                </ClayButton>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {EKOMILK_KEYPAD_KEYS.map((key) => (
              <ClayButton
                key={key}
                variant="outline"
                size="sm"
                disabled={
                  esp32GatewayState.status !== 'CONNECTED' ||
                  !esp32GatewayState.rxCharacteristicReady ||
                  Boolean(esp32GatewayState.keypadState?.pending)
                }
                onClick={() => void handleKeypadPress(key)}
              >
                {key} (GPIO{EKOMILK_KEYPAD_GPIO_MAP[key]})
              </ClayButton>
            ))}
          </div>

          {keypadNotice && (
            <p className="text-xs font-mono text-text-primary bg-peach/30 border border-border-subtle rounded-xl px-3 py-2">
              {keypadNotice}
            </p>
          )}
        </ClayCard>
      )}

      {/* Build & Service Worker Diagnostics */}
      <PwaDiagnosticsCard />

      {/* Modals */}
      <ReconnectWizard
        device={selectedDevice}
        isOpen={isWizardOpen}
        onClose={() => setIsWizardOpen(false)}
        onDeviceRefreshed={refreshDevices}
      />

      <CameraConfigModal
        isOpen={isCameraConfigOpen}
        onClose={() => setIsCameraConfigOpen(false)}
      />
    </div>
  )
}
