import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  EKOMILK_KEYPAD_GPIO_MAP,
  EKOMILK_KEYPAD_KEYS,
  HARDWARE_SEQUENCE_NOT_VERIFIED_CODE,
  formatHundredths,
  parseFixedPointHundredths,
  type EkomilkCalibrationAuditEntry,
  type EkomilkCalibrationConfigSummary,
  type EkomilkKeypadKey,
} from '@dfarm/shared-types'
import { api } from '@/api'
import { useAuth } from '@/context/AuthContext'
import { useTranslation } from '@/i18n/I18nContext'
import { normalizeRoleKey } from '@/utils/permissions'
import type { StationMonitoringItem } from '@/types'
import {
  AdminEkomilkBleClient,
  type AdminEkomilkBleSnapshot,
} from '@/utils/ekomilkBleClient'
import {
  ClayAlert,
  ClayBadge,
  ClayButton,
  ClayCard,
  ClayInput,
  ClaySelect,
  ClayTable,
  type Column,
} from '@/components/ui'
import {
  Bluetooth,
  BluetoothOff,
  CheckCircle2,
  Cpu,
  KeyRound,
  Lock,
  Minus,
  Plus,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react'

const OWNER_ADMIN_ROLES = new Set([
  'SUPER_ADMIN',
  'PRIMARY_DAIRY_ADMIN',
  'DAIRY_OWNER',
  'DAIRY_ADMIN',
])

export interface EkomilkCalibrationPanelProps {
  stations: StationMonitoringItem[]
  isOnline?: boolean
}

export const EkomilkCalibrationPanel: React.FC<EkomilkCalibrationPanelProps> = ({
  stations,
  isOnline = true,
}) => {
  const { user } = useAuth()
  const { t } = useTranslation()
  const queryClient = useQueryClient()

  const normalizedRole = normalizeRoleKey(user?.role)
  const isAuthorizedOwnerOrAdmin =
    Boolean(user) &&
    user?.actorType !== 'CUSTOMER' &&
    OWNER_ADMIN_ROLES.has(normalizedRole)

  // Stable list of registered machines (prioritizing ESP32 bridges first)
  const machineOptions = useMemo(() => {
    const active = stations.filter(
      (s) => s.statusClassification !== 'BLOCKED' && !s.isBlocked
    )
    const sorted = [...active].sort((a, b) => {
      const aEsp = a.deviceId.toUpperCase().startsWith('DFARM-ESP32-') ? 1 : 0
      const bEsp = b.deviceId.toUpperCase().startsWith('DFARM-ESP32-') ? 1 : 0
      return bEsp - aEsp
    })
    return sorted
  }, [stations])

  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('')
  useEffect(() => {
    if (!selectedDeviceId && machineOptions.length > 0) {
      setSelectedDeviceId(machineOptions[0]!.deviceId)
    } else if (
      selectedDeviceId &&
      machineOptions.length > 0 &&
      !machineOptions.some((m) => m.deviceId === selectedDeviceId)
    ) {
      setSelectedDeviceId(machineOptions[0]!.deviceId)
    }
  }, [machineOptions, selectedDeviceId])

  const selectedStation = useMemo(
    () => machineOptions.find((m) => m.deviceId === selectedDeviceId) ?? null,
    [machineOptions, selectedDeviceId]
  )

  // Web Bluetooth client for manual keypad GPIO pulses only
  const bleClientRef = useRef<AdminEkomilkBleClient | null>(null)
  if (!bleClientRef.current) {
    bleClientRef.current = new AdminEkomilkBleClient()
  }
  const [bleSnap, setBleSnap] = useState<AdminEkomilkBleSnapshot>(() =>
    bleClientRef.current!.getSnapshot()
  )

  useEffect(() => {
    const client = bleClientRef.current!
    const unsub = client.subscribe(setBleSnap)
    return () => {
      unsub()
      void client.disconnect()
    }
  }, [])

  useEffect(() => {
    if (!user?.dairyId) return
    bleClientRef.current!.updateTrustContext({
      activeOrganizationId: user.dairyId,
      activeCenterId: selectedStation?.centerId ?? null,
      registeredDevices: stations.map((s) => ({
        deviceId: s.deviceId,
        organizationId: user.dairyId,
        centerId: s.centerId || null,
        revoked: Boolean(s.isBlocked || s.statusClassification === 'BLOCKED'),
        paired: !s.isBlocked && s.statusClassification !== 'BLOCKED',
        firmwareVersion: s.appVersion ?? null,
      })),
    })
  }, [user?.dairyId, selectedStation?.centerId, stations])

  // Three distinct masked passcode draft fields — NEVER persisted to localStorage/IndexedDB or logged
  const [passcode1, setPasscode1] = useState('')
  const [passcode2, setPasscode2] = useState('')
  const [passcode3, setPasscode3] = useState('')
  const [devModeDisplayChecked, setDevModeDisplayChecked] = useState(false)
  const [devModeNote, setDevModeNote] = useState('')
  const [adjustmentChannel, setAdjustmentChannel] = useState('UNVERIFIED_OEM_CHANNEL')
  const [beforeInput, setBeforeInput] = useState('')
  const [adjustmentNote, setAdjustmentNote] = useState('')
  const [confirmAfterInputs, setConfirmAfterInputs] = useState<Record<string, string>>({})
  const [panelNotice, setPanelNotice] = useState<{
    type: 'success' | 'warning' | 'danger'
    message: string
  } | null>(null)

  const configQuery = useQuery<EkomilkCalibrationConfigSummary>({
    queryKey: ['ekomilkCalibrationConfig', user?.dairyId, selectedDeviceId],
    queryFn: () => api.devices.getCalibrationConfig(selectedDeviceId),
    enabled: isAuthorizedOwnerOrAdmin && Boolean(selectedDeviceId) && isOnline !== false,
    staleTime: 10_000,
  })

  const auditQuery = useQuery<EkomilkCalibrationAuditEntry[]>({
    queryKey: ['ekomilkCalibrationAudit', user?.dairyId, selectedDeviceId],
    queryFn: () => api.devices.getCalibrationAudit(selectedDeviceId, 50),
    enabled: isAuthorizedOwnerOrAdmin && Boolean(selectedDeviceId) && isOnline !== false,
    staleTime: 10_000,
  })

  const refreshCalibration = () => {
    void queryClient.invalidateQueries({
      queryKey: ['ekomilkCalibrationConfig', user?.dairyId, selectedDeviceId],
    })
    void queryClient.invalidateQueries({
      queryKey: ['ekomilkCalibrationAudit', user?.dairyId, selectedDeviceId],
    })
  }

  const savePasscodesMutation = useMutation({
    mutationFn: (slots: Array<{ slot: 1 | 2 | 3; value?: string; clear?: boolean }>) =>
      api.devices.updateCalibrationPasscodes(selectedDeviceId, {
        slots,
        firmwareVersion: bleSnap.firmwareVersion || undefined,
      }),
    onSuccess: () => {
      // Wipe plaintext inputs from memory immediately after server vault encryption
      setPasscode1('')
      setPasscode2('')
      setPasscode3('')
      setPanelNotice({
        type: 'success',
        message: 'Encrypted passcode slot(s) updated in server vault. Values are never echoed back or logged.',
      })
      refreshCalibration()
    },
    onError: (err: any) => {
      setPanelNotice({
        type: 'danger',
        message: err?.message || 'Failed to update passcode vault.',
      })
    },
  })

  const devModeMutation = useMutation({
    mutationFn: (payload: {
      action: 'CONFIRM_ON' | 'CONFIRM_OFF' | 'CLEAR_CONFIRMATION'
      displayConfirmation?: boolean
      note?: string
    }) => api.devices.updateDeveloperMode(selectedDeviceId, payload),
    onSuccess: (data) => {
      setDevModeDisplayChecked(false)
      setDevModeNote('')
      setPanelNotice({
        type: 'success',
        message: `Developer Mode state recorded as ${data.developerModeState}.`,
      })
      refreshCalibration()
    },
    onError: (err: any) => {
      setPanelNotice({
        type: 'danger',
        message: err?.message || 'Failed to update Developer Mode attestation.',
      })
    },
  })

  const adjustmentMutation = useMutation({
    mutationFn: (deltaHundredths: 10 | -10) => {
      const parsedBefore =
        beforeInput.trim().length > 0 ? parseFixedPointHundredths(beforeInput) : null
      if (beforeInput.trim().length > 0 && parsedBefore === null) {
        throw new Error('Enter a valid fixed-point value with at most 2 decimal places (e.g. 4.50).')
      }
      return api.devices.requestCalibrationAdjustment(selectedDeviceId, {
        deltaHundredths,
        beforeHundredths: parsedBefore,
        channel: adjustmentChannel,
        notes: adjustmentNote.trim() || undefined,
      })
    },
    onSuccess: (res) => {
      setAdjustmentNote('')
      setPanelNotice({
        type: 'warning',
        message: `Pending adjustment ${res.auditEntry.deltaFormatted} logged (${res.status}). NOT marked applied until verified on the physical analyzer display.`,
      })
      refreshCalibration()
    },
    onError: (err: any) => {
      setPanelNotice({
        type: 'danger',
        message: err?.message || 'Failed to record calibration adjustment request.',
      })
    },
  })

  const confirmAdjustmentMutation = useMutation({
    mutationFn: (params: { auditId: string; afterHundredths: number }) =>
      api.devices.confirmCalibrationAdjustment(selectedDeviceId, params.auditId, {
        afterHundredths: params.afterHundredths,
        displayConfirmed: true,
        notes: 'Verified manually on EKOMILK analyzer LCD display.',
      }),
    onSuccess: () => {
      setPanelNotice({
        type: 'success',
        message: 'Calibration adjustment display result confirmed and audited.',
      })
      refreshCalibration()
    },
    onError: (err: any) => {
      setPanelNotice({
        type: 'danger',
        message: err?.message || 'Failed to confirm calibration adjustment.',
      })
    },
  })

  const autoSequenceMutation = useMutation({
    mutationFn: () => api.devices.attemptAutoSequence(selectedDeviceId),
    onError: (err: any) => {
      setPanelNotice({
        type: 'warning',
        message:
          err?.message ||
          `Automatic passcode/Developer Mode sequence blocked: ${HARDWARE_SEQUENCE_NOT_VERIFIED_CODE}.`,
      })
      refreshCalibration()
    },
  })

  if (!isAuthorizedOwnerOrAdmin) {
    return null
  }

  const handleSavePasscodes = (e: React.FormEvent) => {
    e.preventDefault()
    const slots: Array<{ slot: 1 | 2 | 3; value?: string }> = []
    if (passcode1.trim().length > 0) slots.push({ slot: 1, value: passcode1 })
    if (passcode2.trim().length > 0) slots.push({ slot: 2, value: passcode2 })
    if (passcode3.trim().length > 0) slots.push({ slot: 3, value: passcode3 })
    if (slots.length === 0) {
      setPanelNotice({
        type: 'warning',
        message: 'Enter at least one passcode slot value before saving.',
      })
      return
    }
    savePasscodesMutation.mutate(slots)
  }

  const handleClearSlot = (slot: 1 | 2 | 3) => {
    savePasscodesMutation.mutate([{ slot, clear: true }])
  }

  const handleKeypadPress = async (key: EkomilkKeypadKey) => {
    const result = await bleClientRef.current!.sendKeypadCommand(key)
    if (selectedDeviceId && isOnline !== false) {
      void api.devices
        .recordKeypadAudit(selectedDeviceId, {
          commandId: result.commandId,
          keyName: key,
          outcome: result.status,
          firmwareVersion: bleSnap.firmwareVersion,
          note: result.error,
        })
        .then(() => refreshCalibration())
        .catch(() => {})
    }
    if (result.ok) {
      setPanelNotice({
        type: 'success',
        message: `KEY_ACK verified: ${key} (GPIO${EKOMILK_KEYPAD_GPIO_MAP[key]}) pulsed 250ms and returned LOW (#${result.commandId}).`,
      })
    } else {
      setPanelNotice({
        type: result.status === 'BUSY' ? 'warning' : 'danger',
        message: `${result.status}: ${result.error || `Keypad command ${key} did not receive ACK.`}`,
      })
    }
  }

  const keypadStatusVariant = (status: string): 'online' | 'warning' | 'rejected' | 'neutral' => {
    if (status === 'ACK_SUCCESS') return 'online'
    if (status === 'PENDING' || status === 'BUSY') return 'warning'
    if (status === 'TIMEOUT' || status === 'DISCONNECTED' || status === 'REJECTED' || status === 'ERROR') {
      return 'rejected'
    }
    return 'neutral'
  }

  const auditColumns: Column<EkomilkCalibrationAuditEntry>[] = [
    {
      key: 'createdAt',
      header: 'Timestamp',
      render: (r) => (
        <span className="text-[11px] font-mono text-[#524B47]">
          {new Date(r.createdAt).toLocaleString()}
        </span>
      ),
    },
    {
      key: 'eventType',
      header: 'Event',
      render: (r) => (
        <div className="text-xs">
          <p className="font-bold text-[#211B18]">{r.eventType}</p>
          {r.keypadKey && (
            <p className="text-[10px] font-mono text-[#817A75]">
              Key: {r.keypadKey} {r.keypadCommandId ? `(#${r.keypadCommandId})` : ''}
            </p>
          )}
          {r.channel && (
            <p className="text-[10px] font-mono text-[#817A75]">Channel: {r.channel}</p>
          )}
        </div>
      ),
    },
    {
      key: 'values',
      header: 'Before / Delta / Target / After',
      render: (r) => (
        <div className="text-[11px] font-mono text-[#211B18] space-y-0.5">
          {r.deltaFormatted ? (
            <p>
              Δ <strong>{r.deltaFormatted}</strong>
              {r.beforeFormatted ? ` | ${r.beforeFormatted} → ${r.targetFormatted ?? '—'}` : ''}
              {r.afterFormatted ? ` | Verified: ${r.afterFormatted}` : ''}
            </p>
          ) : (
            <span className="text-[#817A75]">—</span>
          )}
        </div>
      ),
    },
    {
      key: 'actor',
      header: 'Operator',
      render: (r) => (
        <div className="text-[11px]">
          <p className="font-semibold text-[#211B18]">{r.actorName || r.actorRole || 'Authorized Admin'}</p>
          {r.actorRole && <p className="text-[10px] text-[#817A75] font-mono">{r.actorRole}</p>}
        </div>
      ),
    },
    {
      key: 'verificationStatus',
      header: 'Status & Verify',
      render: (r) => (
        <div className="space-y-1">
          <ClayBadge
            variant={
              r.verificationStatus === 'ACK_SUCCESS' || r.verificationStatus === 'OPERATOR_CONFIRMED'
                ? 'online'
                : r.verificationStatus === HARDWARE_SEQUENCE_NOT_VERIFIED_CODE
                  ? 'warning'
                  : 'neutral'
            }
            className="text-[10px]"
          >
            {r.verificationStatus}
          </ClayBadge>
          {r.eventType === 'CALIBRATION_ADJUSTMENT_REQUESTED' && (
            <div className="flex items-center gap-1 pt-1">
              <input
                type="text"
                placeholder="After (e.g. 4.60)"
                value={confirmAfterInputs[r.id] || ''}
                onChange={(e) =>
                  setConfirmAfterInputs((prev) => ({ ...prev, [r.id]: e.target.value }))
                }
                className="clay-input !py-1 !px-2 text-[10px] w-24 font-mono"
              />
              <ClayButton
                size="sm"
                variant="secondary"
                disabled={confirmAdjustmentMutation.isPending}
                onClick={() => {
                  const val = parseFixedPointHundredths(confirmAfterInputs[r.id] || '')
                  if (val === null) {
                    setPanelNotice({
                      type: 'danger',
                      message: 'Enter a valid fixed-point displayed value (e.g. 4.60).',
                    })
                    return
                  }
                  confirmAdjustmentMutation.mutate({ auditId: r.id, afterHundredths: val })
                }}
              >
                Confirm
              </ClayButton>
            </div>
          )}
        </div>
      ),
    },
  ]

  const cfg = configQuery.data

  return (
    <ClayCard className="space-y-5 border border-[#F1E7E0]">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#F1E7E0] pb-4">
        <div>
          <div className="flex items-center gap-2">
            <SlidersHorizontal size={20} className="text-[#FF6A00]" />
            <h2 className="text-lg font-black text-[#211B18]">
              {t('calib.title')}
            </h2>
            <ClayBadge variant="warning" className="text-[10px]">
              {HARDWARE_SEQUENCE_NOT_VERIFIED_CODE}
            </ClayBadge>
          </div>
          <p className="text-xs text-[#817A75] mt-1">
            {t('calib.subtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="w-64">
            <ClaySelect
              value={selectedDeviceId}
              onChange={(e) => setSelectedDeviceId(e.target.value)}
              options={
                machineOptions.length > 0
                  ? machineOptions.map((m) => ({
                      label: `${m.deviceId} (${m.centerName || 'Center'})`,
                      value: m.deviceId,
                    }))
                  : [{ label: 'No active registered machines', value: '' }]
              }
            />
          </div>
          <ClayButton
            variant="secondary"
            size="sm"
            onClick={refreshCalibration}
            leftIcon={<RefreshCw size={13} />}
          >
            Refresh
          </ClayButton>
        </div>
      </div>

      <ClayAlert
        type="warning"
        message={`${HARDWARE_SEQUENCE_NOT_VERIFIED_CODE}: No OEM passcodes or automatic calibration key sequences are assumed or transmitted over BLE. RS232 UART (GPIO17) remains strictly read-only. Manual keypad pulses drive isolated ESP32 GPIOs (MODE=25, UP=26, DOWN=27, OK=32) for 250ms only.`}
      />

      {panelNotice && (
        <ClayAlert
          type={panelNotice.type}
          message={panelNotice.message}
          action={
            <button
              type="button"
              onClick={() => setPanelNotice(null)}
              className="text-xs font-bold underline cursor-pointer"
            >
              Dismiss
            </button>
          }
        />
      )}

      {/* BLE Connection & Manual Keypad Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-4 rounded-xl bg-[#FFFBF8] border border-[#F1E7E0] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#211B18] flex items-center gap-1.5">
                <Cpu size={16} className="text-[#FF6A00]" /> {t('calib.keypadHeading')}
              </h3>
              <p className="text-[11px] font-mono text-[#817A75] mt-0.5">
                Machine: {selectedDeviceId || 'None'} • FW:{' '}
                {bleSnap.firmwareVersion || cfg?.firmwareVersion || selectedStation?.appVersion || 'Unknown'}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <ClayBadge
                variant={bleSnap.connectionState === 'CONNECTED' ? 'online' : 'neutral'}
                className="text-[10px]"
              >
                BLE: {bleSnap.connectionState}
              </ClayBadge>
              {bleSnap.connectionState === 'CONNECTED' ? (
                <ClayButton
                  variant="secondary"
                  size="sm"
                  onClick={() => void bleClientRef.current!.disconnect()}
                  leftIcon={<BluetoothOff size={12} />}
                >
                  Disconnect
                </ClayButton>
              ) : (
                <ClayButton
                  variant="primary"
                  size="sm"
                  disabled={!bleSnap.isSupported || !bleSnap.isSecureContext}
                  onClick={() => void bleClientRef.current!.connect()}
                  leftIcon={<Bluetooth size={12} />}
                >
                  Connect BLE
                </ClayButton>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] bg-white border border-[#F1E7E0] rounded-lg px-3 py-2">
            <span className="text-[#817A75]">
              Keypad ACK Status (RX Ready: {bleSnap.rxReady ? 'Yes' : 'No'}):
            </span>
            <ClayBadge
              variant={keypadStatusVariant(bleSnap.keypadState.status)}
              className="text-[10px]"
            >
              {bleSnap.keypadState.status}
              {bleSnap.keypadState.activeKey ? ` (${bleSnap.keypadState.activeKey})` : ''}
            </ClayBadge>
          </div>

          {bleSnap.lastError && (
            <p className="text-[11px] text-red-700 font-medium">{bleSnap.lastError}</p>
          )}
          {bleSnap.keypadState.lastError && (
            <p className="text-[11px] text-amber-800 font-medium">{bleSnap.keypadState.lastError}</p>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
            {EKOMILK_KEYPAD_KEYS.map((key) => (
              <ClayButton
                key={key}
                type="button"
                variant="secondary"
                size="sm"
                disabled={bleSnap.keypadState.pending || bleSnap.connectionState !== 'CONNECTED' || !bleSnap.rxReady}
                onClick={() => void handleKeypadPress(key)}
              >
                <span className="font-black">{key}</span>
                <span className="block text-[9px] font-mono text-[#817A75]">
                  GPIO{EKOMILK_KEYPAD_GPIO_MAP[key]}
                </span>
              </ClayButton>
            ))}
          </div>
          <p className="text-[10px] text-[#817A75]">
            Only one keypad pulse executes at a time (250ms active HIGH, auto-LOW). Success is shown only after matching CRC-verified <code className="font-mono">KEY_ACK</code>.
          </p>
        </div>

        {/* Developer Mode Attestation */}
        <div className="p-4 rounded-xl bg-[#FFFBF8] border border-[#F1E7E0] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#211B18] flex items-center gap-1.5">
              <ShieldAlert size={16} className="text-[#FF6A00]" /> {t('calib.devModeHeading')}
            </h3>
            <ClayBadge
              variant={
                cfg?.developerModeState === 'MACHINE_VERIFIED_ON' ||
                cfg?.developerModeState === 'OPERATOR_CONFIRMED_ON'
                  ? 'online'
                  : 'neutral'
              }
              className="text-[10px]"
            >
              {cfg?.developerModeState || 'UNCONFIRMED'}
            </ClayBadge>
          </div>
          <p className="text-[11px] text-[#817A75]">
            Developer Mode is never assumed ON from a UI toggle. Confirm only after verifying the analyzer display directly.
          </p>

          <label className="flex items-start gap-2 text-xs text-[#211B18] cursor-pointer">
            <input
              type="checkbox"
              checked={devModeDisplayChecked}
              onChange={(e) => setDevModeDisplayChecked(e.target.checked)}
              className="mt-0.5 accent-[#FF6A00]"
            />
            <span>I visually confirmed the analyzer LCD display status for Developer Mode.</span>
          </label>

          <ClayInput
            label="Confirmation Note (Optional)"
            value={devModeNote}
            onChange={(e) => setDevModeNote(e.target.value)}
            placeholder="e.g. Verified LCD prompt after manual keypad entry"
          />

          <div className="flex flex-wrap items-center gap-2">
            <ClayButton
              size="sm"
              variant="primary"
              disabled={!selectedDeviceId || !devModeDisplayChecked || devModeMutation.isPending}
              onClick={() =>
                devModeMutation.mutate({
                  action: 'CONFIRM_ON',
                  displayConfirmation: true,
                  note: devModeNote,
                })
              }
              leftIcon={<CheckCircle2 size={12} />}
            >
              Confirm ON
            </ClayButton>
            <ClayButton
              size="sm"
              variant="secondary"
              disabled={!selectedDeviceId || devModeMutation.isPending}
              onClick={() =>
                devModeMutation.mutate({ action: 'CONFIRM_OFF', note: devModeNote })
              }
            >
              Mark OFF
            </ClayButton>
            <ClayButton
              size="sm"
              variant="secondary"
              disabled={!selectedDeviceId || autoSequenceMutation.isPending}
              onClick={() => autoSequenceMutation.mutate()}
              leftIcon={<Lock size={12} />}
            >
              Run Auto Sequence (Gated)
            </ClayButton>
          </div>
        </div>
      </div>

      {/* Three Masked Passcode Vault Fields & Fixed-Point Adjustments */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form
          onSubmit={handleSavePasscodes}
          className="p-4 rounded-xl bg-white border border-[#F1E7E0] space-y-3"
          autoComplete="off"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#211B18] flex items-center gap-1.5">
              <KeyRound size={16} className="text-[#FF6A00]" /> {t('calib.passcodesHeading')}
            </h3>
            <ClayBadge variant="neutral" className="text-[10px]">
              AES-256-GCM Vault
            </ClayBadge>
          </div>
          <p className="text-[11px] text-[#817A75]">
            Three masked credential fields scoped to this dairy, center, and machine. Plaintext is never stored in browser storage, logs, or API responses.
          </p>

          {([1, 2, 3] as const).map((slot) => {
            const meta = cfg?.passcodes?.find((p) => p.slot === slot)
            const val = slot === 1 ? passcode1 : slot === 2 ? passcode2 : passcode3
            const setter = slot === 1 ? setPasscode1 : slot === 2 ? setPasscode2 : setPasscode3
            return (
              <div key={slot} className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-[#211B18]">Passcode {slot}</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[#817A75]">
                      {meta?.configured ? `${meta.maskedDisplay} (Configured)` : 'Not Configured'}
                    </span>
                    {meta?.configured && (
                      <button
                        type="button"
                        onClick={() => handleClearSlot(slot)}
                        className="text-red-600 font-semibold hover:underline cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="password"
                  autoComplete="new-password"
                  aria-label={`Passcode ${slot}`}
                  value={val}
                  onChange={(e) => setter(e.target.value)}
                  placeholder={meta?.configured ? 'Enter new passcode to replace' : `Enter Passcode ${slot}`}
                  className="clay-input w-full text-xs font-mono"
                />
              </div>
            )
          })}

          <div className="flex justify-end pt-1">
            <ClayButton
              type="submit"
              variant="primary"
              size="sm"
              disabled={!selectedDeviceId || savePasscodesMutation.isPending}
            >
              {savePasscodesMutation.isPending ? 'Encrypting...' : 'Save Encrypted Passcodes'}
            </ClayButton>
          </div>
        </form>

        {/* Fixed-Point +0.10 / -0.10 Adjustment Controls */}
        <div className="p-4 rounded-xl bg-white border border-[#F1E7E0] space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#211B18]">
              {t('calib.adjustHeading')}
            </h3>
            <ClayBadge variant="warning" className="text-[10px]">
              Fixed-Point (1/100)
            </ClayBadge>
          </div>
          <p className="text-[11px] text-[#817A75]">
            Hardware analyzer adjustment only — never modifies decoded raw milk readings, historical collections, rate charts, billing, or ledgers. Target channel is not assumed because the OEM menu sequence is pending physical verification.
          </p>

          <ClaySelect
            label="Calibration Channel"
            value={adjustmentChannel}
            onChange={(e) => setAdjustmentChannel(e.target.value)}
            options={[
              { label: 'Unverified OEM Channel (Pending Hardware Spec)', value: 'UNVERIFIED_OEM_CHANNEL' },
            ]}
          />

          <ClayInput
            label="Observed Before Value (Optional, max 2 decimals)"
            value={beforeInput}
            onChange={(e) => setBeforeInput(e.target.value)}
            placeholder="e.g. 4.50"
          />

          <ClayInput
            label="Audit Note (Optional)"
            value={adjustmentNote}
            onChange={(e) => setAdjustmentNote(e.target.value)}
            placeholder="e.g. Bench standard comparison"
          />

          <div className="flex items-center gap-3 pt-1">
            <ClayButton
              type="button"
              variant="secondary"
              size="sm"
              disabled={!selectedDeviceId || adjustmentMutation.isPending}
              onClick={() => adjustmentMutation.mutate(10)}
              leftIcon={<Plus size={14} className="text-emerald-700" />}
            >
              Request {formatHundredths(10, { signed: true })}
            </ClayButton>
            <ClayButton
              type="button"
              variant="secondary"
              size="sm"
              disabled={!selectedDeviceId || adjustmentMutation.isPending}
              onClick={() => adjustmentMutation.mutate(-10)}
              leftIcon={<Minus size={14} className="text-red-700" />}
            >
              Request {formatHundredths(-10, { signed: true })}
            </ClayButton>
          </div>

          {cfg?.lastAdjustmentFormatted && (
            <p className="text-[11px] font-mono text-[#524B47] bg-[#FFFBF8] border border-[#F1E7E0] rounded-lg px-3 py-2">
              Last Request: {cfg.lastAdjustmentFormatted} ({cfg.lastAdjustmentChannel || 'UNVERIFIED_OEM_CHANNEL'}) — {cfg.lastAdjustmentStatus}
            </p>
          )}
        </div>
      </div>

      {/* Audit History */}
      <div className="space-y-2">
        <h3 className="text-sm font-bold text-[#211B18]">
          {t('calib.auditHeading')}
        </h3>
        <ClayTable
          columns={auditColumns}
          data={auditQuery.data || []}
          keyExtractor={(r) => r.id}
          isLoading={auditQuery.isLoading}
          emptyMessage="No machine calibration or keypad audit events recorded for this device."
        />
      </div>
    </ClayCard>
  )
}
