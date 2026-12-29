import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CALIBRATION_ERROR_CODES,
  EKOMILK_KAM98_2A_VERIFICATION_CHECKLIST,
  EKOMILK_KEYPAD_GPIO_MAP,
  EKOMILK_KEYPAD_KEYS,
  EkomilkCalibrationStateMachine,
  HARDWARE_SEQUENCE_NOT_VERIFIED_CODE,
  calculateFixedPointDeltaInt,
  calculateFixedPointTargetInt,
  createInitialCalibrationState,
  evaluateCalibrationReadiness,
  evaluateTicketKeyProvisioningState,
  formatFixedPointScaled,
  formatHundredths,
  hasRequiredCalibrationCapability,
  matchesBridgeDeviceId,
  parseFixedPointHundredths,
  resolveEkomilkMachineProfile,
  type EkomilkCalibrationAuditEntry,
  type EkomilkCalibrationConfigSummary,
  type EkomilkCalibrationDirection,
  type EkomilkCalibrationStateSnapshot,
  type EkomilkCalNonceResponse,
  type EkomilkKeypadKey,
  type EkomilkTicketKeyProvisionResponse,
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
  AlertTriangle,
  Bluetooth,
  BluetoothOff,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  KeyRound,
  Lock,
  Minus,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  Square,
  Wrench,
  XCircle,
} from 'lucide-react'

const OWNER_ADMIN_ROLES = new Set([
  'SUPER_ADMIN',
  'PRIMARY_DAIRY_ADMIN',
  'DAIRY_OWNER',
  'DAIRY_ADMIN',
])

function formatStructuredCalibrationError(err: any, fallback: string): string {
  const code = String(err?.code || err?.errorCode || '').trim()
  switch (code) {
    case CALIBRATION_ERROR_CODES.VAULT_NOT_CONFIGURED:
      return `${code}: Calibration vault encryption key is not configured on the backend (set CALIBRATION_VAULT_KEY_HEX or DATA_ENCRYPTION_KEY_HEX). Passcodes were NOT saved.`
    case CALIBRATION_ERROR_CODES.VAULT_KEY_INVALID:
      return `${code}: Server calibration vault key must be 64 valid hex characters (32 bytes) passing production entropy checks. Passcodes were NOT saved.`
    case CALIBRATION_ERROR_CODES.SCHEMA_NOT_READY:
      return `${code}: Calibration database tables are missing for this dairy tenant. Apply tenant migration 078 (and 080 for automatic execution tickets) before saving.`
    case CALIBRATION_ERROR_CODES.DEVICE_CONTEXT_INVALID:
      return `${code}: Selected machine is missing valid organization, center, or device context.`
    case CALIBRATION_ERROR_CODES.SAVE_FAILED:
      return `${code}: Backend could not complete the encrypted vault transaction. Contact support with server logs (no secrets are logged).`
    case CALIBRATION_ERROR_CODES.HARDWARE_SEQUENCE_NOT_VERIFIED:
      return `${code}: Automatic calibration is blocked until the exact OEM menu and 3-passcode sequence is physically bench-verified.`
    case CALIBRATION_ERROR_CODES.TICKET_KEY_NOT_PROVISIONED:
    case CALIBRATION_ERROR_CODES.SERVER_KEY_NOT_PROVISIONED:
      return `${code}: Provision a unique per-device execution ticket key for this ESP32 bridge inside Diagnostics / Expert Tools first.`
    case CALIBRATION_ERROR_CODES.SERVER_KEY_REVOKED:
      return `${code}: This device's server ticket key has been revoked. Rotate/provision a new key and flash ESP32 NVS (dfarm-sec).`
    case CALIBRATION_ERROR_CODES.DEVICE_KEY_NOT_PROVISIONED:
      return `${code}: ESP32 NVS namespace dfarm-sec does not contain a provisioned ticket key. Run the offline USB provisioning utility.`
    case CALIBRATION_ERROR_CODES.KEY_ID_MISMATCH:
      return `${code}: ESP32 NVS keyId does not match the backend vault keyId. Re-provision ESP32 NVS with the matching key.`
    case CALIBRATION_ERROR_CODES.FIRMWARE_CAPABILITY_MISSING:
      return `${code}: Connected ESP32 firmware did not advertise CAL_TICKET_V1 capability. Flash firmware 1.2.0 or newer.`
    case CALIBRATION_ERROR_CODES.BLE_RX_NOT_READY:
      return `${code}: BLE GATT/TX connected, but writable RX characteristic (6e400002) is unavailable.`
    case CALIBRATION_ERROR_CODES.BLE_DEVICE_ID_MISMATCH:
      return `${code}: Connected ESP32 bridge identity does not match the selected registered machine.`
    case CALIBRATION_ERROR_CODES.BLE_TRUST_UNVERIFIED:
      return `${code}: Connected ESP32 bridge failed trust verification.`
    case CALIBRATION_ERROR_CODES.TICKET_REPLAYED:
      return `${code}: This calibration nonce or ticket sequence was already used (replay rejected).`
    case CALIBRATION_ERROR_CODES.CURRENT_VALUE_UNAVAILABLE:
      return `${code}: Genuine analyzer calibration-parameter readback is unavailable.`
    case CALIBRATION_ERROR_CODES.TARGET_OUT_OF_RANGE:
      return `${code}: Calculated target calibration value exceeds the verified parameter bounds.`
    case CALIBRATION_ERROR_CODES.PASSCODES_INCOMPLETE:
      return `${code}: Save all three encrypted passcode slots (Passcode 1, 2, and 3) before running automatic calibration.`
    case CALIBRATION_ERROR_CODES.PROFILE_UNSUPPORTED:
      return `${code}: Connected machine/firmware does not match a supported calibration profile.`
    default:
      return err?.message || fallback
  }
}

const getStationIdentifier = (s: Pick<StationMonitoringItem, 'deviceId' | 'deviceIdentifier' | 'hardwareSerial'>): string =>
  s.deviceIdentifier || s.hardwareSerial || s.deviceId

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

  // Stable list of registered non-revoked machines (prioritizing ESP32 bridges first)
  const machineOptions = useMemo(() => {
    const active = stations.filter(
      (s) => s.statusClassification !== 'BLOCKED' && !s.isBlocked
    )
    return [...active].sort((a, b) => {
      const aEsp = getStationIdentifier(a).toUpperCase().startsWith('DFARM-ESP32-') ? 1 : 0
      const bEsp = getStationIdentifier(b).toUpperCase().startsWith('DFARM-ESP32-') ? 1 : 0
      return bEsp - aEsp
    })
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

  // Web Bluetooth client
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
        deviceId: getStationIdentifier(s),
        organizationId: user.dairyId,
        centerId: s.centerId || null,
        revoked: Boolean(s.isBlocked || s.statusClassification === 'BLOCKED'),
        paired: !s.isBlocked && s.statusClassification !== 'BLOCKED',
        firmwareVersion: s.appVersion ?? null,
      })),
    })
  }, [user?.dairyId, selectedStation?.centerId, stations])

  // Observable automatic calibration state machine
  const stateMachineRef = useRef<EkomilkCalibrationStateMachine | null>(null)
  if (!stateMachineRef.current) {
    stateMachineRef.current = new EkomilkCalibrationStateMachine((snap) => setCalibState(snap))
  }
  const [calibState, setCalibState] = useState<EkomilkCalibrationStateSnapshot>(() =>
    createInitialCalibrationState()
  )

  // Primary setup controls
  const [selectedParameterId, setSelectedParameterId] = useState<string>('')
  const [direction, setDirection] = useState<EkomilkCalibrationDirection>('+')
  const [points, setPoints] = useState<number>(1)

  // Masked passcode draft inputs — NEVER persisted in browser storage or logged
  const [passcode1, setPasscode1] = useState('')
  const [passcode2, setPasscode2] = useState('')
  const [passcode3, setPasscode3] = useState('')

  // Diagnostics / Expert collapsible panel (default closed!)
  const [showDiagnostics, setShowDiagnostics] = useState(false)
  const [devModeDisplayChecked, setDevModeDisplayChecked] = useState(false)
  const [devModeNote, setDevModeNote] = useState('')
  const [adjustmentChannel, setAdjustmentChannel] = useState('UNVERIFIED_OEM_CHANNEL')
  const [beforeInput, setBeforeInput] = useState('')
  const [adjustmentNote, setAdjustmentNote] = useState('')
  const [confirmAfterInputs, setConfirmAfterInputs] = useState<Record<string, string>>({})
  // One-time ticket key provisioning result kept strictly in React memory until dismissed
  const [provisionedKeyBundle, setProvisionedKeyBundle] = useState<EkomilkTicketKeyProvisionResponse | null>(null)
  // Live CAL_NONCE preflight result bound strictly to the current BLE session + selected machine + keyId
  const [verifiedNoncePreflight, setVerifiedNoncePreflight] = useState<{
    deviceId: string
    bridgeDeviceId: string | null
    serverKeyId: string | null
    nonce: EkomilkCalNonceResponse
  } | null>(null)
  const [isVerifyingDeviceKey, setIsVerifyingDeviceKey] = useState(false)

  const [panelNotice, setPanelNotice] = useState<{
    type: 'success' | 'warning' | 'danger'
    message: string
  } | null>(null)

  const configQuery = useQuery<EkomilkCalibrationConfigSummary>({
    queryKey: ['ekomilkCalibrationConfig', user?.dairyId, selectedDeviceId],
    queryFn: () => api.devices.getCalibrationConfig(selectedDeviceId),
    enabled: isAuthorizedOwnerOrAdmin && Boolean(selectedDeviceId) && isOnline !== false,
    staleTime: 10_000,
    retry: false,
  })

  const auditQuery = useQuery<EkomilkCalibrationAuditEntry[]>({
    queryKey: ['ekomilkCalibrationAudit', user?.dairyId, selectedDeviceId],
    queryFn: () => api.devices.getCalibrationAudit(selectedDeviceId, 50),
    enabled: isAuthorizedOwnerOrAdmin && Boolean(selectedDeviceId) && isOnline !== false,
    staleTime: 10_000,
    retry: false,
  })

  const cfg = configQuery.data
  const effectiveFirmwareVersion =
    bleSnap.firmwareVersion || cfg?.firmwareVersion || selectedStation?.appVersion || null
  const machineProfile = useMemo(() => {
    if (cfg?.machineProfile) return cfg.machineProfile
    return resolveEkomilkMachineProfile(effectiveFirmwareVersion)
  }, [cfg?.machineProfile, effectiveFirmwareVersion])

  const verifiedParameters = useMemo(
    () => (machineProfile?.parameters ?? []).filter((p) => p.oemVerified),
    [machineProfile]
  )

  useEffect(() => {
    if (verifiedParameters.length === 0) {
      if (selectedParameterId !== '') setSelectedParameterId('')
      return
    }
    if (!verifiedParameters.some((p) => p.id === selectedParameterId)) {
      const first = verifiedParameters[0]!
      setSelectedParameterId(first.id)
      setPoints(first.defaultPoints)
    }
  }, [verifiedParameters, selectedParameterId])

  const selectedParam = useMemo(
    () => verifiedParameters.find((p) => p.id === selectedParameterId) ?? null,
    [verifiedParameters, selectedParameterId]
  )

  const calculatedDeltaFormatted = useMemo(() => {
    if (!selectedParam) return null
    try {
      const deltaInt = calculateFixedPointDeltaInt(direction, points, selectedParam.stepValueInt)
      return `${formatFixedPointScaled(deltaInt, selectedParam.scaleDivisor, { signed: true })} ${selectedParam.unit}`
    } catch {
      return null
    }
  }, [selectedParam, direction, points])

  // No unverified source supplies current analyzer calibration value; target is only calculated when both exist.
  const currentValueInt: number | null = null
  const targetValueFormatted = useMemo(() => {
    if (!selectedParam || currentValueInt === null) return null
    try {
      const targetInt = calculateFixedPointTargetInt(
        currentValueInt,
        direction,
        points,
        selectedParam.stepValueInt
      )
      return `${formatFixedPointScaled(targetInt, selectedParam.scaleDivisor)} ${selectedParam.unit}`
    } catch {
      return null
    }
  }, [selectedParam, currentValueInt, direction, points])

  const allPasscodesConfigured = useMemo(
    () =>
      Boolean(
        cfg?.allPasscodesConfigured ??
          (cfg?.passcodes?.length === 3 && cfg.passcodes.every((p) => p.configured))
      ),
    [cfg]
  )
  const configuredSlotCount = useMemo(
    () => (cfg?.passcodes ?? []).filter((p) => p.configured).length,
    [cfg]
  )

  const selectedStationIdentifier = selectedStation
    ? getStationIdentifier(selectedStation)
    : selectedDeviceId

  // Reset cached live device-key verification whenever machine, bridge ID, key ID, or BLE readiness changes.
  useEffect(() => {
    setVerifiedNoncePreflight((prev) => {
      if (!prev) return null
      if (
        !bleSnap.gattConnected ||
        !bleSnap.rxReady ||
        bleSnap.connectionState !== 'CONNECTED' ||
        prev.deviceId !== selectedDeviceId ||
        prev.bridgeDeviceId !== bleSnap.bridgeDeviceId ||
        prev.serverKeyId !== (cfg?.ticketKeyId ?? null)
      ) {
        return null
      }
      return prev
    })
  }, [
    bleSnap.gattConnected,
    bleSnap.rxReady,
    bleSnap.connectionState,
    bleSnap.bridgeDeviceId,
    selectedDeviceId,
    cfg?.ticketKeyId,
  ])

  const bridgeIdentityMatches = Boolean(
    bleSnap.bridgeDeviceId &&
      (matchesBridgeDeviceId(selectedStationIdentifier, bleSnap.bridgeDeviceId) ||
        (selectedDeviceId && bleSnap.bridgeDeviceId === selectedDeviceId))
  )

  const bleMatchesSelectedDevice = Boolean(
    bleSnap.connectionState === 'CONNECTED' &&
      bleSnap.gattConnected &&
      bleSnap.txReady &&
      bleSnap.rxReady &&
      bleSnap.trustStatus === 'VERIFIED_REGISTERED' &&
      bridgeIdentityMatches
  )

  const activeNonceResponse = verifiedNoncePreflight?.nonce ?? bleSnap.lastCalNonce ?? null
  const effectiveCapabilities =
    activeNonceResponse?.capabilities || bleSnap.reportedCapabilities || null

  const ticketKeyPreflight = useMemo(
    () =>
      evaluateTicketKeyProvisioningState({
        serverKeyProvisioned: Boolean(cfg?.ticketKeyProvisioned),
        serverKeyRevoked: Boolean(cfg?.ticketKeyRevoked),
        serverKeyId: cfg?.ticketKeyId ?? null,
        nonceResponse:
          bleSnap.connectionState === 'CONNECTED' && bleSnap.rxReady && bridgeIdentityMatches
            ? activeNonceResponse
            : null,
        reportedCapabilities: bleSnap.reportedCapabilities,
      }),
    [
      cfg?.ticketKeyProvisioned,
      cfg?.ticketKeyRevoked,
      cfg?.ticketKeyId,
      bleSnap.connectionState,
      bleSnap.rxReady,
      bridgeIdentityMatches,
      activeNonceResponse,
      bleSnap.reportedCapabilities,
    ]
  )

  const capabilityPresent = hasRequiredCalibrationCapability(effectiveCapabilities)

  const readiness = useMemo(
    () =>
      evaluateCalibrationReadiness({
        isAuthorizedOwnerOrAdmin,
        hasRegisteredActiveMachine: Boolean(selectedStation),
        deviceRevokedOrBlocked: Boolean(
          selectedStation?.isBlocked || selectedStation?.statusClassification === 'BLOCKED'
        ),
        machineProfile,
        bleConnected: bleSnap.connectionState === 'CONNECTED' && bleSnap.rxReady,
        bleMatchesSelectedDevice,
        bleGattConnected: bleSnap.gattConnected,
        bleTxReady: bleSnap.txReady,
        bleRxReady: bleSnap.rxReady,
        bleTrustStatus: bleSnap.trustStatus,
        bleTrustRejectionReason: bleSnap.trustRejectionReason,
        bleBridgeDeviceId: bleSnap.bridgeDeviceId,
        selectedStationIdentifier,
        selectedDeviceId,
        allPasscodesConfigured,
        ticketKeyProvisioned: Boolean(cfg?.ticketKeyProvisioned),
        ticketKeyRevoked: Boolean(cfg?.ticketKeyRevoked),
        ticketKeyVerificationState: ticketKeyPreflight.state,
        ticketKeyVerificationDetail: ticketKeyPreflight.detail,
        requireLiveDeviceKeyVerification: true,
        firmwareCapabilities: effectiveCapabilities,
        selectedParameterId: selectedParam?.id ?? null,
        direction,
        points,
        currentValueInt,
        requireCurrentValue: true,
      }),
    [
      isAuthorizedOwnerOrAdmin,
      selectedStation,
      machineProfile,
      bleSnap.connectionState,
      bleSnap.gattConnected,
      bleSnap.txReady,
      bleSnap.rxReady,
      bleSnap.trustStatus,
      bleSnap.trustRejectionReason,
      bleSnap.bridgeDeviceId,
      bleMatchesSelectedDevice,
      selectedStationIdentifier,
      selectedDeviceId,
      allPasscodesConfigured,
      cfg?.ticketKeyProvisioned,
      cfg?.ticketKeyRevoked,
      ticketKeyPreflight.state,
      ticketKeyPreflight.detail,
      effectiveCapabilities,
      selectedParam?.id,
      direction,
      points,
      currentValueInt,
    ]
  )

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
        firmwareVersion: effectiveFirmwareVersion || undefined,
      }),
    onSuccess: (updated) => {
      // Wipe plaintext inputs immediately after encrypted vault save
      setPasscode1('')
      setPasscode2('')
      setPasscode3('')
      const count = Array.isArray(updated?.passcodes)
        ? updated.passcodes.filter((p: any) => p.configured).length
        : null
      setPanelNotice({
        type: 'success',
        message:
          count === 3
            ? 'All three passcode slots saved in encrypted server vault (masked metadata only).'
            : 'Encrypted passcode slot(s) updated in server vault. Values are never echoed back or logged.',
      })
      refreshCalibration()
    },
    onError: (err: any) => {
      setPanelNotice({
        type: 'danger',
        message: formatStructuredCalibrationError(err, 'Failed to update passcode vault.'),
      })
    },
  })

  const provisionTicketKeyMutation = useMutation({
    mutationFn: () => api.devices.provisionCalibrationTicketKey(selectedDeviceId),
    onSuccess: (data: EkomilkTicketKeyProvisionResponse) => {
      setProvisionedKeyBundle(data)
      setPanelNotice({
        type: 'warning',
        message: `Per-device ticket key provisioned (keyId=${data.keyId}). Flash it once into ESP32 NVS namespace 'dfarm-sec', then dismiss.`,
      })
      refreshCalibration()
    },
    onError: (err: any) => {
      setPanelNotice({
        type: 'danger',
        message: formatStructuredCalibrationError(err, 'Failed to provision device ticket key.'),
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
        message: formatStructuredCalibrationError(err, 'Failed to update Developer Mode attestation.'),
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
        message: formatStructuredCalibrationError(err, 'Failed to record calibration adjustment request.'),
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
        message: formatStructuredCalibrationError(err, 'Failed to confirm calibration adjustment.'),
      })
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

  const handleVerifyDeviceKey = async () => {
    if (!bleMatchesSelectedDevice) {
      setPanelNotice({
        type: 'warning',
        message: 'Connect the matching, trust-verified ESP32 bridge with RX ready before verifying the device ticket key.',
      })
      return
    }
    setIsVerifyingDeviceKey(true)
    try {
      const nonceResp = await bleClientRef.current!.requestCalibrationNonce()
      setVerifiedNoncePreflight({
        deviceId: selectedDeviceId,
        bridgeDeviceId: bleSnap.bridgeDeviceId,
        serverKeyId: cfg?.ticketKeyId ?? null,
        nonce: nonceResp,
      })
      const check = evaluateTicketKeyProvisioningState({
        serverKeyProvisioned: Boolean(cfg?.ticketKeyProvisioned),
        serverKeyRevoked: Boolean(cfg?.ticketKeyRevoked),
        serverKeyId: cfg?.ticketKeyId ?? null,
        nonceResponse: nonceResp,
        reportedCapabilities: bleSnap.reportedCapabilities,
      })
      setPanelNotice({
        type: check.verified ? 'success' : 'warning',
        message: `${check.state}: ${check.detail}`,
      })
    } catch (err: any) {
      setPanelNotice({
        type: 'danger',
        message: formatStructuredCalibrationError(err, 'Failed to request CAL_NONCE from ESP32 bridge.'),
      })
    } finally {
      setIsVerifyingDeviceKey(false)
    }
  }

  const handleRunCalibration = async () => {
    if (!readiness.ready || !selectedParam || !selectedDeviceId) {
      const reason = readiness.blockers.map((b) => b.code).join(', ')
      setPanelNotice({
        type: 'warning',
        message: `Run Calibration blocked: ${reason || 'Prerequisites are not satisfied.'}`,
      })
      return
    }

    const sm = stateMachineRef.current!
    const deltaInt = calculateFixedPointDeltaInt(direction, points, selectedParam.stepValueInt)
    const deltaFormatted = formatFixedPointScaled(deltaInt, selectedParam.scaleDivisor, { signed: true })

    let issuedTicketId: string | null = null
    try {
      sm.start({
        parameterId: selectedParam.id,
        direction,
        points,
        deltaFormatted,
        currentValueFormatted: null,
        targetValueFormatted,
      })

      sm.transition('REQUESTING_NONCE', 'Requesting single-use hardware nonce from ESP32...')
      const nonceResp = await bleClientRef.current!.requestCalibrationNonce()
      setVerifiedNoncePreflight({
        deviceId: selectedDeviceId,
        bridgeDeviceId: bleSnap.bridgeDeviceId,
        serverKeyId: cfg?.ticketKeyId ?? null,
        nonce: nonceResp,
      })

      const liveKeyCheck = evaluateTicketKeyProvisioningState({
        serverKeyProvisioned: Boolean(cfg?.ticketKeyProvisioned),
        serverKeyRevoked: Boolean(cfg?.ticketKeyRevoked),
        serverKeyId: cfg?.ticketKeyId ?? null,
        nonceResponse: nonceResp,
        reportedCapabilities: bleSnap.reportedCapabilities,
      })
      if (!liveKeyCheck.verified) {
        const err: Error & { code?: string } = new Error(liveKeyCheck.detail)
        err.code = liveKeyCheck.blockerCode || liveKeyCheck.state
        throw err
      }

      sm.transition('REQUESTING_TICKET', 'Requesting device-bound encrypted execution ticket from server vault...')
      const ticket = await api.devices.issueCalibrationTicket(selectedDeviceId, {
        nonceHex: nonceResp.nonceHex,
        lastCalSeq: nonceResp.lastCalSeq,
        firmwareVersion: effectiveFirmwareVersion,
        parameterId: selectedParam.id,
        direction,
        points,
        currentValueInt,
        reportedKeyId: nonceResp.keyId ?? 'NONE',
        reportedBridgeDeviceId: bleSnap.bridgeDeviceId,
        reportedCapabilities: nonceResp.capabilities || bleSnap.reportedCapabilities,
        reportedOrganizationId: user?.dairyId ?? null,
        reportedCenterId: selectedStation?.centerId ?? null,
      })
      issuedTicketId = ticket.ticketId
      sm.bindTicket(ticket.ticketId, ticket.ticketSeq)

      sm.transition('TRANSFERRING_TICKET', `Transferring encrypted ticket #${ticket.ticketSeq} over BLE...`)
      const done = await bleClientRef.current!.transferAndRunCalibrationTicket(
        ticket.wireCommand,
        ticket.ticketSeq,
        {
          onStage: (ev) => sm.transition(ev.stage, ev.detail || ev.stage),
        }
      )

      if (!done.confirmedValueRaw) {
        sm.fail(
          'FAILED',
          'FINAL_VALUE_NOT_CONFIRMED',
          'Analyzer did not report a verified final LCD value; NOT marked applied.'
        )
        await api.devices.recordCalibrationExecutionResult(selectedDeviceId, ticket.ticketId, {
          status: 'FAILED',
          failureStage: 'CONFIRMING_FINAL_VALUE',
          failureCode: 'FINAL_VALUE_NOT_CONFIRMED',
          failureReason: 'Missing confirmed LCD value.',
          keyCommandCount: done.keyCommandCount,
          stageHistory: sm.getState().history,
        })
        refreshCalibration()
        return
      }

      sm.transition('REPORTING_RESULT', 'Recording verified calibration audit trail...')
      await api.devices.recordCalibrationExecutionResult(selectedDeviceId, ticket.ticketId, {
        status: 'COMPLETED',
        confirmedValueRaw: done.confirmedValueRaw,
        keyCommandCount: done.keyCommandCount,
        stageHistory: sm.getState().history,
      })
      sm.complete({
        confirmedValueFormatted: done.confirmedValueRaw,
        keyCommandCount: done.keyCommandCount,
      })
      setPanelNotice({
        type: 'success',
        message: `Calibration completed and verified at ${done.confirmedValueRaw}.`,
      })
      refreshCalibration()
    } catch (err: any) {
      const code = String(err?.code || 'CALIBRATION_FAILED')
      const msg = formatStructuredCalibrationError(err, 'Calibration execution failed.')
      sm.fail(code === 'ABORTED_BY_OPERATOR' ? 'ABORTED' : 'FAILED', code, msg)
      if (issuedTicketId) {
        void api.devices
          .recordCalibrationExecutionResult(selectedDeviceId, issuedTicketId, {
            status: code === 'ABORTED_BY_OPERATOR' ? 'ABORTED' : 'FAILED',
            failureStage: sm.getState().failureStage,
            failureCode: code,
            failureReason: msg.slice(0, 300),
            stageHistory: sm.getState().history,
          })
          .catch(() => {})
      }
      setPanelNotice({ type: 'danger', message: msg })
      refreshCalibration()
    }
  }

  const handleAbortCalibration = async () => {
    const activeSeq = calibState.ticketSeq ?? 0
    await bleClientRef.current!.sendCalibrationAbort(activeSeq)
    stateMachineRef.current!.fail('ABORTED', 'ABORTED_BY_OPERATOR', 'Calibration aborted by operator; outputs reset LOW.')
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
        message: `KEY_ACK verified: ${key} (GPIO${EKOMILK_KEYPAD_GPIO_MAP[key]}) pulsed 250ms and returned LOW (#${result.commandId}). Note: pulse ACK does not verify analyzer menu acceptance.`,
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
            <p className="text-[10px] font-mono text-[#817A75]">Parameter/Channel: {r.channel}</p>
          )}
        </div>
      ),
    },
    {
      key: 'values',
      header: 'Delta / Target / Verified',
      render: (r) => (
        <div className="text-[11px] font-mono text-[#211B18] space-y-0.5">
          {r.deltaFormatted ? (
            <p>
              Δ <strong>{r.deltaFormatted}</strong>
              {r.beforeFormatted ? ` | ${r.beforeFormatted} → ${r.targetFormatted ?? '—'}` : ''}
              {r.afterFormatted ? ` | Verified: ${r.afterFormatted}` : ''}
            </p>
          ) : (
            <span className="text-[#817A75]">{r.notes || '—'}</span>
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
              r.verificationStatus === 'ACK_SUCCESS' ||
              r.verificationStatus === 'OPERATOR_CONFIRMED' ||
              r.verificationStatus === 'MACHINE_VERIFIED'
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

  const configLoadError = configQuery.error
    ? formatStructuredCalibrationError(configQuery.error, 'Unable to load machine calibration configuration.')
    : null

  return (
    <ClayCard className="space-y-5 border border-[#F1E7E0]">
      {/* Header & Machine Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#F1E7E0] pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <SlidersHorizontal size={20} className="text-[#FF6A00]" />
            <h2 className="text-lg font-black text-[#211B18]">{t('calib.title')}</h2>
            <ClayBadge
              variant={machineProfile?.oemSequenceVerified ? 'online' : 'warning'}
              className="text-[10px]"
            >
              {machineProfile?.oemSequenceVerified ? 'OEM_SEQUENCE_VERIFIED' : HARDWARE_SEQUENCE_NOT_VERIFIED_CODE}
            </ClayBadge>
          </div>
          <p className="text-xs text-[#817A75] mt-1">{t('calib.subtitle')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="w-64">
            <ClaySelect
              aria-label="EKOMILK Machine"
              value={selectedDeviceId}
              onChange={(e) => setSelectedDeviceId(e.target.value)}
              options={
                machineOptions.length > 0
                  ? machineOptions.map((m) => ({
                      label: `${getStationIdentifier(m)} (${m.centerName || 'Center'})`,
                      value: m.deviceId,
                    }))
                  : [{ label: 'No active registered machines', value: '' }]
              }
            />
          </div>
          {bleSnap.gattConnected ||
          bleSnap.connectionState === 'CONNECTED' ||
          bleSnap.connectionState === 'CONNECTED_NO_RX' ||
          bleSnap.connectionState === 'RECONNECTING' ? (
            <ClayButton
              variant="secondary"
              size="sm"
              onClick={() => void bleClientRef.current!.disconnect()}
              leftIcon={<BluetoothOff size={13} />}
            >
              Disconnect BLE
            </ClayButton>
          ) : (
            <ClayButton
              variant="secondary"
              size="sm"
              disabled={!bleSnap.isSupported || !bleSnap.isSecureContext}
              onClick={() => void bleClientRef.current!.connect()}
              leftIcon={<Bluetooth size={13} />}
            >
              Connect BLE
            </ClayButton>
          )}
          <ClayButton
            variant="secondary"
            size="sm"
            disabled={!bleMatchesSelectedDevice || isVerifyingDeviceKey || calibState.running}
            onClick={() => void handleVerifyDeviceKey()}
            leftIcon={<KeyRound size={13} />}
          >
            {isVerifyingDeviceKey ? 'Checking Key...' : 'Verify Device Key (CAL_NONCE)'}
          </ClayButton>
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

      {configLoadError && <ClayAlert type="danger" message={configLoadError} />}

      {!machineProfile?.oemSequenceVerified && (
        <ClayAlert
          type="warning"
          message={`${HARDWARE_SEQUENCE_NOT_VERIFIED_CODE}: Automatic menu entry and 3-passcode entry are intentionally blocked until the exact EKOMILK Ultra / MILKANA KAM98-2A sequence is physically bench-verified. RS232 UART (GPIO17) remains strictly read-only.`}
        />
      )}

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

      {/* Primary Workflow: Automatic Calibration Setup & Passcode Vault */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* One-Click Automatic Calibration Setup */}
        <div className="p-4 rounded-xl bg-[#FFFBF8] border border-[#F1E7E0] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#211B18] flex items-center gap-1.5">
                <Cpu size={16} className="text-[#FF6A00]" /> {t('calib.autoHeading')}
              </h3>
              <p className="text-[11px] font-mono text-[#817A75] mt-0.5">
                Machine: {selectedStationIdentifier || 'None'} • FW: {effectiveFirmwareVersion || 'Unknown'} • BLE:{' '}
                {bleSnap.connectionState}
                {bleSnap.connectionState === 'CONNECTED_NO_RX' ? ' (RX NOT READY)' : ''}
              </p>
            </div>
            <ClayBadge
              variant={readiness.ready ? 'online' : 'warning'}
              className="text-[10px]"
            >
              {readiness.ready ? 'READY' : `${readiness.blockers.length} BLOCKER(S)`}
            </ClayBadge>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <ClaySelect
                label="Calibration Parameter / Type"
                aria-label="Calibration Parameter"
                value={selectedParameterId}
                disabled={verifiedParameters.length === 0}
                onChange={(e) => {
                  const nextId = e.target.value
                  setSelectedParameterId(nextId)
                  const p = verifiedParameters.find((x) => x.id === nextId)
                  if (p) setPoints(p.defaultPoints)
                }}
                options={
                  verifiedParameters.length > 0
                    ? verifiedParameters.map((p) => ({
                        label: `${p.label} (1 pt = ${formatFixedPointScaled(p.stepValueInt, p.scaleDivisor)} ${p.unit})`,
                        value: p.id,
                      }))
                    : [{ label: 'No verified OEM parameters for this profile yet', value: '' }]
                }
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#524B47] block">
                Adjustment Direction
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-label="Direction +"
                  onClick={() => setDirection('+')}
                  className={`flex items-center justify-center gap-1 py-2 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                    direction === '+'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white text-[#211B18] border-[#E4D8CF] hover:bg-emerald-50'
                  }`}
                >
                  <Plus size={14} /> +
                </button>
                <button
                  type="button"
                  aria-label="Direction -"
                  onClick={() => setDirection('-')}
                  className={`flex items-center justify-center gap-1 py-2 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                    direction === '-'
                      ? 'bg-red-600 text-white border-red-600'
                      : 'bg-white text-[#211B18] border-[#E4D8CF] hover:bg-red-50'
                  }`}
                >
                  <Minus size={14} /> -
                </button>
              </div>
            </div>

            <div>
              <ClaySelect
                label="Calibration Points"
                aria-label="Calibration Points"
                value={selectedParam ? String(points) : ''}
                disabled={!selectedParam}
                onChange={(e) => setPoints(Number.parseInt(e.target.value, 10))}
                options={
                  selectedParam
                    ? Array.from(
                        { length: selectedParam.maxPoints - selectedParam.minPoints + 1 },
                        (_, idx) => selectedParam.minPoints + idx
                      ).map((pt) => ({
                        label: `${pt} pt (${formatFixedPointScaled(calculateFixedPointDeltaInt(direction, pt, selectedParam.stepValueInt), selectedParam.scaleDivisor, { signed: true })} ${selectedParam.unit})`,
                        value: String(pt),
                      }))
                    : [{ label: 'Locked until verified profile available', value: '' }]
                }
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-[11px] bg-white border border-[#F1E7E0] rounded-lg p-2.5">
            <div>
              <span className="text-[#817A75] block text-[10px]">Current Value</span>
              <span className="font-mono font-semibold text-[#211B18]">
                {currentValueInt !== null ? `${currentValueInt}` : 'Not Available'}
              </span>
            </div>
            <div>
              <span className="text-[#817A75] block text-[10px]">Requested Delta</span>
              <span className="font-mono font-semibold text-[#211B18]">
                {calculatedDeltaFormatted || 'Profile Required'}
              </span>
            </div>
            <div>
              <span className="text-[#817A75] block text-[10px]">Target Value</span>
              <span className="font-mono font-semibold text-[#211B18]">
                {targetValueFormatted || 'Not Available'}
              </span>
            </div>
          </div>
          {currentValueInt === null && (
            <p className="text-[10px] text-[#817A75]">
              Current Value is Not Available because the RS232 link (GPIO17 unused) is read-only and emits milk sample readings only; no verified analyzer calibration-parameter readback protocol exists yet. Target Value is intentionally not fabricated.
            </p>
          )}

          {/* Primary Action */}
          <div className="flex flex-wrap items-center gap-2">
            <ClayButton
              type="button"
              variant="primary"
              size="sm"
              disabled={!readiness.ready || calibState.running}
              onClick={() => void handleRunCalibration()}
              leftIcon={<Play size={14} />}
            >
              Run Calibration
            </ClayButton>
            {calibState.running && (
              <ClayButton
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void handleAbortCalibration()}
                leftIcon={<Square size={12} className="text-red-600" />}
              >
                Abort
              </ClayButton>
            )}
            <span className="text-[11px] font-mono text-[#817A75]">
              Stage: <strong className="text-[#211B18]">{calibState.stage}</strong>
            </span>
          </div>

          {calibState.message && (
            <div className="text-[11px] bg-white border border-[#F1E7E0] rounded-lg px-3 py-2 text-[#524B47]">
              <strong>Execution Status:</strong> {calibState.message}
              {calibState.failureStage && (
                <span className="block font-mono text-red-700 mt-0.5">
                  Failed at {calibState.failureStage} ({calibState.failureCode || 'ERROR'})
                </span>
              )}
            </div>
          )}

          {/* Explicit Preconditions / Blockers Checklist */}
          {!readiness.ready && (
            <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 space-y-2">
              <p className="text-[11px] font-bold text-amber-950 flex items-center gap-1.5">
                <AlertTriangle size={13} /> Run Calibration blocked until all prerequisites pass:
              </p>
              <ul className="space-y-1.5 text-[11px] text-amber-900">
                {readiness.blockers.map((b) => (
                  <li key={b.code} className="flex items-start gap-1.5">
                    <XCircle size={12} className="text-amber-700 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <strong>{b.label}</strong>
                        <code className="font-mono text-[10px] px-1 rounded bg-amber-100">{b.code}</code>
                        {b.resolutionType && (
                          <span className="text-[9px] uppercase font-bold px-1.5 py-0.5 rounded bg-white border border-amber-300 text-amber-900">
                            {b.resolutionType === 'HARDWARE_VERIFICATION'
                              ? 'Physical Hardware Verification'
                              : b.resolutionType}
                          </span>
                        )}
                      </div>
                      <p>{b.detail}</p>
                      {b.action && (
                        <p className="text-[10px] text-amber-800">
                          <strong>Required Action:</strong> {b.action}
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Three-Passcode Encrypted Server Vault */}
        <form
          onSubmit={handleSavePasscodes}
          className="p-4 rounded-xl bg-white border border-[#F1E7E0] space-y-3"
          autoComplete="off"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#211B18] flex items-center gap-1.5">
              <KeyRound size={16} className="text-[#FF6A00]" /> {t('calib.passcodesHeading')}
            </h3>
            <ClayBadge variant={configuredSlotCount === 3 ? 'online' : 'neutral'} className="text-[10px]">
              {configuredSlotCount}/3 Configured • AES-256-GCM
            </ClayBadge>
          </div>
          <p className="text-[11px] text-[#817A75]">
            Saved once and reused securely via device-bound encrypted execution tickets. Plaintext passcodes are never returned to the browser, stored in localStorage/IndexedDB, or logged.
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

          <div className="flex items-center justify-between pt-1">
            <span className="text-[10px] font-mono text-[#817A75]">
              Ticket Key: {ticketKeyPreflight.state}
              {cfg?.ticketKeyId ? ` (Server: ${cfg.ticketKeyId})` : ''}
            </span>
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
      </div>

      {/* Live Diagnostics & Readiness Matrix (Explicit separate BLE / Trust / Key / Profile checks) */}
      <div className="rounded-xl border border-[#F1E7E0] bg-[#FFFBF8] p-4 space-y-3" data-testid="calibration-diagnostics-matrix">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#211B18]">Calibration Diagnostics &amp; Readiness Matrix</h3>
          <span className="text-[10px] font-mono text-[#817A75]">
            Selected Device ID: {selectedDeviceId || 'None'} • Selected Station ID: {selectedStationIdentifier || 'None'} • Bridge ID:{' '}
            {bleSnap.bridgeDeviceId || 'Not Reported'}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E4D8CF] text-[10px] uppercase text-[#817A75]">
                <th className="py-1.5 pr-3 font-bold">Check</th>
                <th className="py-1.5 pr-3 font-bold">Status</th>
                <th className="py-1.5 font-bold">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1E7E0] text-[11px]">
              <tr>
                <td className="py-1.5 pr-3 font-semibold text-[#211B18]">BLE GATT</td>
                <td className="py-1.5 pr-3">
                  <ClayBadge variant={bleSnap.gattConnected ? 'online' : 'neutral'} className="text-[10px]">
                    {bleSnap.gattConnected ? 'Connected' : 'Disconnected'}
                  </ClayBadge>
                </td>
                <td className="py-1.5 font-mono text-[#524B47]">{bleSnap.connectionState}</td>
              </tr>
              <tr>
                <td className="py-1.5 pr-3 font-semibold text-[#211B18]">BLE TX</td>
                <td className="py-1.5 pr-3">
                  <ClayBadge variant={bleSnap.txReady ? 'online' : 'neutral'} className="text-[10px]">
                    {bleSnap.txReady ? 'Ready' : 'Not Ready'}
                  </ClayBadge>
                </td>
                <td className="py-1.5 font-mono text-[#524B47]">
                  {bleSnap.txError || 'Notify 6e400003'}
                </td>
              </tr>
              <tr>
                <td className="py-1.5 pr-3 font-semibold text-[#211B18]">BLE RX</td>
                <td className="py-1.5 pr-3">
                  <ClayBadge variant={bleSnap.rxReady ? 'online' : 'warning'} className="text-[10px]">
                    {bleSnap.rxReady ? 'Ready' : 'Not Ready'}
                  </ClayBadge>
                </td>
                <td className="py-1.5 font-mono text-[#524B47]">
                  {bleSnap.rxReady
                    ? `Write=${bleSnap.rxSupportsWrite ? 'Y' : 'N'} / WriteNR=${bleSnap.rxSupportsWriteWithoutResponse ? 'Y' : 'N'}`
                    : bleSnap.rxError || 'BLE_RX_NOT_READY (6e400002 unavailable)'}
                </td>
              </tr>
              <tr>
                <td className="py-1.5 pr-3 font-semibold text-[#211B18]">Bridge Identity</td>
                <td className="py-1.5 pr-3">
                  <ClayBadge
                    variant={bridgeIdentityMatches ? 'online' : bleSnap.bridgeDeviceId ? 'rejected' : 'neutral'}
                    className="text-[10px]"
                  >
                    {bridgeIdentityMatches ? 'Matched' : bleSnap.bridgeDeviceId ? 'Mismatch' : 'Pending'}
                  </ClayBadge>
                </td>
                <td className="py-1.5 font-mono text-[#524B47]">
                  Bridge={bleSnap.bridgeDeviceId || '—'} vs Station={selectedStationIdentifier || '—'} (ID={selectedDeviceId || '—'})
                </td>
              </tr>
              <tr>
                <td className="py-1.5 pr-3 font-semibold text-[#211B18]">Device Trust</td>
                <td className="py-1.5 pr-3">
                  <ClayBadge variant={bleSnap.trustStatus === 'VERIFIED_REGISTERED' ? 'online' : 'warning'} className="text-[10px]">
                    {bleSnap.trustStatus === 'VERIFIED_REGISTERED' ? 'Verified' : 'Not Verified'}
                  </ClayBadge>
                </td>
                <td className="py-1.5 font-mono text-[#524B47]">
                  {bleSnap.trustStatus}
                  {bleSnap.trustRejectionReason ? ` — ${bleSnap.trustRejectionReason}` : ''}
                </td>
              </tr>
              <tr>
                <td className="py-1.5 pr-3 font-semibold text-[#211B18]">Ticket Key</td>
                <td className="py-1.5 pr-3">
                  <ClayBadge variant={ticketKeyPreflight.verified ? 'online' : 'warning'} className="text-[10px]">
                    {ticketKeyPreflight.state}
                  </ClayBadge>
                </td>
                <td className="py-1.5 font-mono text-[#524B47]">
                  Server={cfg?.ticketKeyRevoked ? 'REVOKED' : cfg?.ticketKeyProvisioned ? cfg.ticketKeyId : 'NONE'} • ESP32=
                  {activeNonceResponse?.keyId || 'UNCHECKED'}
                </td>
              </tr>
              <tr>
                <td className="py-1.5 pr-3 font-semibold text-[#211B18]">Firmware</td>
                <td className="py-1.5 pr-3 font-mono text-[#211B18]">{effectiveFirmwareVersion || 'Unknown'}</td>
                <td className="py-1.5 text-[#524B47]">Reported by BLE envelope / config / station registry</td>
              </tr>
              <tr>
                <td className="py-1.5 pr-3 font-semibold text-[#211B18]">Capability</td>
                <td className="py-1.5 pr-3">
                  <ClayBadge variant={capabilityPresent ? 'online' : 'warning'} className="text-[10px]">
                    {capabilityPresent ? 'Present' : 'Missing'}
                  </ClayBadge>
                </td>
                <td className="py-1.5 font-mono text-[#524B47]">{effectiveCapabilities || 'Not reported'}</td>
              </tr>
              <tr>
                <td className="py-1.5 pr-3 font-semibold text-[#211B18]">OEM Profile</td>
                <td className="py-1.5 pr-3">
                  <ClayBadge variant={machineProfile?.oemSequenceVerified ? 'online' : 'warning'} className="text-[10px]">
                    {machineProfile?.oemSequenceVerified ? 'Verified' : 'Unverified'}
                  </ClayBadge>
                </td>
                <td className="py-1.5 font-mono text-[#524B47]">{machineProfile?.profileId || 'Unsupported'}</td>
              </tr>
              <tr>
                <td className="py-1.5 pr-3 font-semibold text-[#211B18]">Calibration Parameter</td>
                <td className="py-1.5 pr-3">
                  <ClayBadge variant={selectedParam ? 'online' : 'warning'} className="text-[10px]">
                    {selectedParam ? 'Verified' : 'Unavailable'}
                  </ClayBadge>
                </td>
                <td className="py-1.5 font-mono text-[#524B47]">{selectedParam ? selectedParam.id : 'No verified OEM parameters'}</td>
              </tr>
              <tr>
                <td className="py-1.5 pr-3 font-semibold text-[#211B18]">Current Value</td>
                <td className="py-1.5 pr-3">
                  <ClayBadge variant={currentValueInt !== null ? 'online' : 'warning'} className="text-[10px]">
                    {currentValueInt !== null ? `${currentValueInt}` : 'Unavailable'}
                  </ClayBadge>
                </td>
                <td className="py-1.5 text-[#524B47]">No verified calibration-parameter readback on read-only RS232</td>
              </tr>
              <tr>
                <td className="py-1.5 pr-3 font-semibold text-[#211B18]">Execution</td>
                <td className="py-1.5 pr-3">
                  <ClayBadge
                    variant={
                      calibState.stage === 'COMPLETED'
                        ? 'online'
                        : calibState.stage === 'FAILED' || calibState.stage === 'ABORTED'
                          ? 'rejected'
                          : readiness.ready
                            ? 'online'
                            : 'warning'
                    }
                    className="text-[10px]"
                  >
                    {calibState.running
                      ? 'Running'
                      : calibState.stage === 'COMPLETED'
                        ? 'Completed'
                        : calibState.stage === 'FAILED' || calibState.stage === 'ABORTED'
                          ? 'Failed'
                          : readiness.ready
                            ? 'Ready'
                            : 'Locked'}
                  </ClayBadge>
                </td>
                <td className="py-1.5 font-mono text-[#524B47]">{calibState.stage}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Collapsible Diagnostics / Expert Tools (Manual Keypad lives ONLY here) */}
      <div className="rounded-xl border border-[#F1E7E0] bg-white overflow-hidden">
        <button
          type="button"
          onClick={() => setShowDiagnostics((v) => !v)}
          className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-[#FFFBF8] cursor-pointer"
        >
          <span className="text-sm font-bold text-[#211B18] flex items-center gap-2">
            <Wrench size={15} className="text-[#FF6A00]" />
            {t('calib.diagnosticsHeading')}
          </span>
          <span className="text-xs text-[#817A75] flex items-center gap-1">
            Manual keypad, ticket key provisioning &amp; bench verification
            {showDiagnostics ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </span>
        </button>

        {showDiagnostics && (
          <div className="p-4 pt-2 border-t border-[#F1E7E0] space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Manual Keypad Diagnostics */}
              <div className="p-4 rounded-xl bg-[#FFFBF8] border border-[#F1E7E0] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-[#211B18]">{t('calib.keypadHeading')}</h4>
                  <ClayBadge
                    variant={keypadStatusVariant(bleSnap.keypadState.status)}
                    className="text-[10px]"
                  >
                    {bleSnap.keypadState.status}
                    {bleSnap.keypadState.activeKey ? ` (${bleSnap.keypadState.activeKey})` : ''}
                  </ClayBadge>
                </div>
                <p className="text-[11px] text-[#817A75]">
                  Diagnostics only — NOT required for normal calibration. One 250ms active-HIGH GPIO pulse executes at a time; ACK proves only pulse emission, not analyzer acceptance.
                </p>
                {bleSnap.lastError && <p className="text-[11px] text-red-700">{bleSnap.lastError}</p>}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {EKOMILK_KEYPAD_KEYS.map((key) => (
                    <ClayButton
                      key={key}
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={
                        bleSnap.keypadState.pending ||
                        calibState.running ||
                        bleSnap.connectionState !== 'CONNECTED' ||
                        !bleSnap.rxReady
                      }
                      onClick={() => void handleKeypadPress(key)}
                    >
                      <span className="font-black">{key}</span>
                      <span className="block text-[9px] font-mono text-[#817A75]">
                        GPIO{EKOMILK_KEYPAD_GPIO_MAP[key]}
                      </span>
                    </ClayButton>
                  ))}
                </div>
              </div>

              {/* Developer Mode Attestation & Ticket Key Provisioning */}
              <div className="p-4 rounded-xl bg-[#FFFBF8] border border-[#F1E7E0] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-[#211B18] flex items-center gap-1.5">
                    <ShieldAlert size={15} className="text-[#FF6A00]" /> {t('calib.devModeHeading')}
                  </h4>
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
                    onClick={() => devModeMutation.mutate({ action: 'CONFIRM_OFF', note: devModeNote })}
                  >
                    Mark OFF
                  </ClayButton>
                  <ClayButton
                    size="sm"
                    variant="secondary"
                    disabled={!selectedDeviceId || provisionTicketKeyMutation.isPending}
                    onClick={() => provisionTicketKeyMutation.mutate()}
                    leftIcon={<Lock size={12} />}
                  >
                    {cfg?.ticketKeyProvisioned ? 'Rotate Ticket Key' : 'Provision Ticket Key'}
                  </ClayButton>
                </div>

                {provisionedKeyBundle && (
                  <div className="rounded-lg bg-amber-50 border border-amber-300 p-2.5 text-[11px] space-y-1">
                    <p className="font-bold text-amber-950">
                      One-Time ESP32 NVS Key (keyId: <span className="font-mono">{provisionedKeyBundle.keyId}</span>)
                    </p>
                    <p className="text-amber-900">
                      Provision into NVS namespace <code className="font-mono">{provisionedKeyBundle.nvsNamespace}</code> once via offline USB tool (<code className="font-mono">key</code>, <code className="font-mono">keyId={provisionedKeyBundle.keyId}</code>, <code className="font-mono">org={provisionedKeyBundle.organizationId || user?.dairyId}</code>, <code className="font-mono">ctr={provisionedKeyBundle.centerId || selectedStation?.centerId}</code>), then dismiss. Never commit or log this key.
                    </p>
                    <p className="font-mono text-[10px] text-amber-950 bg-white border border-amber-200 rounded px-2 py-1 break-all">
                      python hardware/esp32/dfarm-ekomilk-kam98/provision_ticket_key.py --mode set --port &lt;COM_PORT&gt; --key-id {provisionedKeyBundle.keyId} --org {provisionedKeyBundle.organizationId || user?.dairyId} --ctr {provisionedKeyBundle.centerId || selectedStation?.centerId} --expected-device-id {provisionedKeyBundle.deviceIdentifier}
                    </p>
                    <input
                      type="password"
                      readOnly
                      value={provisionedKeyBundle.deviceKeyHex}
                      aria-label="One-time device ticket key"
                      className="clay-input w-full text-[10px] font-mono bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => setProvisionedKeyBundle(null)}
                      className="text-xs font-bold underline text-amber-950 cursor-pointer"
                    >
                      Dismiss &amp; Clear from Memory
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Manual Pending Adjustment Logger & Missing Physical Verification Items */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-white border border-[#F1E7E0] space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold text-[#211B18]">{t('calib.adjustHeading')}</h4>
                  <ClayBadge variant="warning" className="text-[10px]">
                    Fixed-Point (1/100)
                  </ClayBadge>
                </div>
                <p className="text-[11px] text-[#817A75]">
                  Logs a pending hardware adjustment audit record only — never modifies raw milk readings, rate charts, collections, or ledgers.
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
                <div className="flex items-center gap-3">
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
              </div>

              <div className="p-4 rounded-xl bg-white border border-[#F1E7E0] space-y-2">
                <h4 className="text-sm font-bold text-[#211B18]">
                  KAM98-2A Physical Verification Checklist
                </h4>
                <p className="text-[11px] text-[#817A75]">
                  Required before <code className="font-mono">oemSequenceVerified</code> may be enabled (no item may be assumed):
                </p>
                <ol className="list-decimal list-inside space-y-1.5 text-[11px] text-[#524B47]">
                  {EKOMILK_KAM98_2A_VERIFICATION_CHECKLIST.map((item) => (
                    <li key={item.id}>
                      <strong>{item.title}</strong>{' '}
                      <span className="text-[#817A75]">— {item.evidenceRequired}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Audit History */}
      <div className="space-y-2">
        <h3 className="text-sm font-bold text-[#211B18]">{t('calib.auditHeading')}</h3>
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
