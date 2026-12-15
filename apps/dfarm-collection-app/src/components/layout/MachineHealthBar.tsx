import React from 'react'
import { useHardware } from '@/context/HardwareContext'
import { useKioskOverlay } from './CollectionAppShell'
import { Camera, Cpu, Radio, Activity, Scale, Cloud, AlertCircle, CheckCircle2 } from 'lucide-react'

export const MachineHealthBar: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const { devices, measurements } = useHardware()
  const { openOverlay } = useKioskOverlay()

  const getDeviceStatus = (category: string) => {
    return devices.find((d) => d.category === category)
  }

  const camera = getDeviceStatus('CAMERA')
  const faceModel = getDeviceStatus('FACE_MODEL')
  const rfid = getDeviceStatus('RFID_READER')
  const analyzer = getDeviceStatus('MILK_ANALYZER')
  const scale = getDeviceStatus('DIGITAL_SCALE')
  const network = getDeviceStatus('CLOUD_NETWORK')

  const items = [
    {
      id: 'cam',
      name: 'Camera (YuNet)',
      icon: Camera,
      connected: camera?.status === 'CONNECTED',
      detail: camera?.status === 'CONNECTED' ? 'Ready' : camera?.status === 'ERROR' ? 'Init Failed' : 'Not Connected',
    },
    {
      id: 'sface',
      name: 'SFace INT8',
      icon: Cpu,
      connected: faceModel?.status === 'CONNECTED',
      detail: faceModel?.status === 'CONNECTED' ? 'Loaded' : faceModel?.status === 'ERROR' ? 'Model Failed' : 'Not Loaded',
    },
    {
      id: 'rfid',
      name: 'RFID Reader',
      icon: Radio,
      connected: rfid?.status === 'CONNECTED',
      detail: rfid?.status === 'CONNECTED' ? rfid?.portOrEndpoint || 'Active' : 'Not Connected',
    },
    {
      id: 'analyzer',
      name: 'Lactometer',
      icon: Activity,
      connected: analyzer?.status === 'CONNECTED',
      detail: analyzer?.status === 'CONNECTED' ? 'Connected' : 'Not Connected',
    },
    {
      id: 'scale',
      name: 'Digital Scale',
      icon: Scale,
      connected: scale?.status === 'CONNECTED',
      detail: scale?.status === 'CONNECTED' ? (measurements.scaleStable ? 'STABLE' : 'LIVE') : 'Not Connected',
    },
    {
      id: 'cloud',
      name: 'Cloud Relay',
      icon: Cloud,
      connected: network?.status === 'CONNECTED',
      detail: network?.status === 'CONNECTED' ? 'Online' : 'Offline',
    },
  ]

  return (
    <footer
      onClick={embedded ? undefined : () => openOverlay('DEVICES')}
      role={embedded ? undefined : 'button'}
      tabIndex={embedded ? undefined : 0}
      onKeyDown={
        embedded
          ? undefined
          : (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                openOverlay('DEVICES')
              }
            }
      }
      className={
        embedded
          ? 'rounded-2xl bg-dfarm-surface/95 border border-dfarm-border px-4 py-2.5 flex items-center justify-between gap-2 text-xs shadow-sm'
          : 'min-h-[42px] bg-dfarm-surface/90 border-t border-dfarm-border px-3 sm:px-4 lg:px-5 py-1.5 flex items-center justify-between gap-2 text-xs cursor-pointer hover:bg-dfarm-peach/30 transition-colors shrink-0 mb-[calc(4.1rem+env(safe-area-inset-bottom))] lg:mb-0'
      }
      title={embedded ? 'Live Peripheral & Network Diagnostics' : 'Click to view Hardware Telemetry & Diagnostics (F4)'}
    >
      <div className="flex items-center gap-3 lg:gap-5 overflow-x-auto no-scrollbar py-0.5 min-w-0">
        <span className="text-[10px] font-bold text-dfarm-text-muted uppercase tracking-wider whitespace-nowrap hidden md:inline shrink-0">
          Telemetry:
        </span>
        {items.map((item) => {
          const Icon = item.icon
          return (
            <div key={item.id} className="flex items-center gap-1.5 shrink-0">
              <Icon className="w-3.5 h-3.5 text-dfarm-text-muted shrink-0" />
              <span className="font-semibold text-dfarm-text text-[11px] whitespace-nowrap">{item.name}</span>
              {item.connected ? (
                <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-3 h-3 text-rose-500 shrink-0" />
              )}
              <span className="text-[10px] text-dfarm-text-muted font-mono bg-dfarm-surface-alt px-1.5 py-0.5 rounded border border-dfarm-border whitespace-nowrap">
                {item.detail}
              </span>
            </div>
          )
        })}
      </div>

      {!embedded && (
        <div className="text-[11px] font-bold text-dfarm-orange flex items-center gap-1 shrink-0 whitespace-nowrap">
          <span className="hidden sm:inline">F4 Diagnostics</span>
          <span className="sm:hidden">F4</span>
          <span>→</span>
        </div>
      )}
    </footer>
  )
}
