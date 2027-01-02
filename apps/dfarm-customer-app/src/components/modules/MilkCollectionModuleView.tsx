import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  resolveCategoryMeasurementRequirements,
  selectActiveRateChartForCategory,
  validateMeasurementInputsAgainstConfig,
  type DairyMeasurementConfigDTO,
  type MeasurementFieldRequirementMode,
  type PricingAxesMode,
} from '../../../../../packages/shared-types/src/measurement';
import { ClayBadge, ClayButton, ClayCard, ClayInput } from '../../design-system';
import {
  OfflineSensitiveNoticeBanner,
  OperationFeedbackBanner,
  useBusinessOnlineStatus,
} from '../BusinessOperationFeedback';
import { resolveOperationalCollectionCenter } from '../../features/auth/unified/dataScope';
import {
  canAdjustMilkCollection,
  canLookupRfidCards,
  canReadCustomerDirectory,
  canReadRateCharts,
  canRecordMilkIntake,
  hasEffectivePermission,
  normalizeRoleKey,
} from '../../features/auth/unified/permissions';
import { createOperationIdempotencyKey } from '../../features/business/queryLifecycle';
import {
  formatTransactionRowQuantity,
  parseCustomerDirectoryPayload,
  type CollectionTransactionReadItem,
  type StaffModuleQueryGates,
  type StaffModuleSession,
} from '../../features/dashboard/useStaffModuleData';
import type { ActiveSessionOverview } from '../../features/dashboard/useRoleHomeData';
import {
  formatLocalizedCurrency,
  formatLocalizedPercent,
  formatLocalizedRatePerUnit,
} from '../../features/i18n/formatters';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import {
  useStaffRealtimeSync,
  useStaffRealtimeStore,
} from '../../features/realtime/useStaffRealtimeSync';
import {
  ESP32_NORDIC_UART_PROFILE,
  evaluateEkomilkMilkCollectionSuitability,
  sharedCollectionHardwareOrchestrator,
  type AuthoritativeCollectionReceiptPayload,
  type CollectionHardwareSnapshot,
} from '../../hardware/collectionHardwareService';
import { apiClient, isRequestCanceledError } from '../../services/api-client';
import {
  dairyBusinessService,
  type MilkIntakeProvenancePayload,
  type MilkRatePreviewResult,
} from '../../services/dairy-business.service';
import { moduleSharedStyles as s } from './moduleStyles';

const HARDWARE_READING_MAX_AGE_MS = 60_000;
const MIN_COORDINATED_REFRESH_INTERVAL_MS = 2_000;
const STATIC_CONFIG_STALE_INTERVAL_MS = 30_000;
const noopFocusEffect = (_effect: () => void) => {};
const useSafeFocusEffect =
  typeof useFocusEffect === 'function' ? useFocusEffect : noopFocusEffect;

function formatShortTime(iso?: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function getRequirementInputSuffix(mode: MeasurementFieldRequirementMode): string {
  if (mode === 'REQUIRED_FOR_RATE') return ' * (Required for Rate)';
  if (mode === 'REQUIRED_GLOBAL') return ' * (Required by Global Capture)';
  return ' (Optional / Info Only)';
}

function getRequirementBadgeText(mode: MeasurementFieldRequirementMode): string {
  if (mode === 'REQUIRED_FOR_RATE') return 'Required for Rate';
  if (mode === 'REQUIRED_GLOBAL') return 'Required by Global Capture';
  if (mode === 'INCOMPATIBLE_DISABLED') return 'Conflict';
  return 'Optional / Info Only';
}

export interface MilkCollectionModuleViewProps {
  session: StaffModuleSession;
  gates: StaffModuleQueryGates;
  isWide: boolean;
  scopeSubtitle: string;
  activeSessionQuery: {
    data?: ActiveSessionOverview;
    isLoading: boolean;
    isError: boolean;
    refetch: () => Promise<unknown>;
  };
  transactionsQuery: {
    data?: CollectionTransactionReadItem[];
    isLoading: boolean;
    isError: boolean;
    refetch: () => Promise<unknown>;
  };
  navigateGuarded: (route: string) => void;
  LoadingView: React.ReactNode;
  ErrorView: (onRetry: () => void) => React.ReactNode;
}

export const MilkCollectionModuleView: React.FC<MilkCollectionModuleViewProps> = ({
  session,
  gates,
  isWide,
  scopeSubtitle,
  activeSessionQuery,
  transactionsQuery,
  navigateGuarded,
  LoadingView,
  ErrorView,
}) => {
  const { locale, t } = useCustomerTranslation();
  const qc = useQueryClient();
  const { isOffline } = useBusinessOnlineStatus();
  const perms = session?.permissions;

  const canIntake = canRecordMilkIntake(perms);
  const canAdjust = canAdjustMilkCollection(perms);
  const canLookupRfid = canLookupRfidCards(perms);
  const canSearchFarmers = canReadCustomerDirectory(perms);
  const canPreviewRate = canReadRateCharts(perms) || canIntake;
  const normRole = normalizeRoleKey(session?.role);
  const canManageDevices =
    hasEffectivePermission(perms, 'devices:manage') ||
    ['DAIRY_OWNER', 'PRIMARY_DAIRY_ADMIN', 'DAIRY_ADMIN', 'CENTER_MANAGER'].includes(normRole);

  const activeData = activeSessionQuery.data;
  const activeSessionCenterId =
    activeData?.activeSession?.centerId ?? activeData?.centerId ?? null;
  const activeSessionOrgId = activeData?.activeSession?.organizationId ?? null;

  // Primary operational center resolution (without activeConfigCenterId) drives query keys and fetches
  // so there is no query-key feedback loop and Center A cache can never leak into Center B.
  const requestCenterResolution = useMemo(
    () =>
      resolveOperationalCollectionCenter({
        dataScope: gates.dataScope,
        sessionDairyId: session?.dairyId,
        activeSessionOrganizationId: activeSessionOrgId,
        activeSessionCenterId,
      }),
    [gates.dataScope, session?.dairyId, activeSessionOrgId, activeSessionCenterId]
  );
  const requestCenterId = requestCenterResolution.centerId;
  const requestScopeKey = requestCenterResolution.scopeKey;

  // Authoritative realtime subscription for SESSION_OPENED / SESSION_CLOSED / COLLECTION_* / RATE_CHART_UPDATED events.
  // Never closes a server session locally.
  useStaffRealtimeSync({
    enabled: Boolean(
      session?.token && gates.moduleAllowed && requestCenterResolution.isValid && !isOffline
    ),
    centerId: requestCenterId,
  });
  const lastShiftEvent = useStaffRealtimeStore((st) => st.lastShiftEvent);
  const clearShiftEvent = useStaffRealtimeStore((st) => st.clearShiftEvent);

  const prevIsOfflineRef = useRef(isOffline);
  const prevOpenStateRef = useRef<boolean | null>(null);
  const [shiftTransitionNotice, setShiftTransitionNotice] = useState<string | null>(null);

  const [farmerSearchText, setFarmerSearchText] = useState('');
  const [rfidUid, setRfidUid] = useState('');
  const [selectedFarmer, setSelectedFarmer] = useState<{
    id: string;
    fullName: string;
    farmerCode: string;
    centerId: string | null;
    status: string;
    identMethod: 'MANUAL_SEARCH' | 'RFID_CARD';
  } | null>(null);
  const [milkCategory, setMilkCategory] = useState<'COW' | 'BUFFALO'>('COW');
  const [qtyText, setQtyText] = useState('');
  const [fatText, setFatText] = useState('');
  const [snfText, setSnfText] = useState('');
  const [degreeText, setDegreeText] = useState('');
  const [measurementSource, setMeasurementSource] = useState<'MACHINE' | 'MANUAL' | 'MANUAL_OVERRIDE'>('MANUAL');
  const [fieldSources, setFieldSources] = useState<{
    weight: 'SCALE' | 'MANUAL';
    fat: 'ANALYZER' | 'MANUAL';
    snf: 'ANALYZER' | 'MANUAL';
    clr: 'ANALYZER' | 'MANUAL';
  }>({
    weight: 'MANUAL',
    fat: 'MANUAL',
    snf: 'MANUAL',
    clr: 'MANUAL',
  });
  const [overrideReason, setOverrideReason] = useState('');
  const [previewResult, setPreviewResult] = useState<MilkRatePreviewResult | null>(null);
  const [isAutoCalculatingRate, setIsAutoCalculatingRate] = useState(false);
  const [autoRateError, setAutoRateError] = useState<string | null>(null);
  const previewRequestSeqRef = useRef(0);
  const previewAbortControllerRef = useRef<AbortController | null>(null);
  const [intakeAttemptKey, setIntakeAttemptKey] = useState<string>(() =>
    createOperationIdempotencyKey('COLL-IN')
  );

  const [adjustTxn, setAdjustTxn] = useState<CollectionTransactionReadItem | null>(null);
  const [adjustWeightText, setAdjustWeightText] = useState('');
  const [adjustReason, setAdjustReason] = useState('');

  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastCommittedReceipt, setLastCommittedReceipt] =
    useState<(AuthoritativeCollectionReceiptPayload & {
      rateChartVersion?: number | null;
      axesMode?: string | null;
      measurementSource?: string;
      overrideReason?: string | null;
      syncStatus?: string;
    }) | null>(null);
  const [receiptPrintedOnce, setReceiptPrintedOnce] = useState(false);
  const [receiptPrintNote, setReceiptPrintNote] = useState<string | null>(null);
  const [hwSnapshot, setHwSnapshot] = useState<CollectionHardwareSnapshot>(() =>
    sharedCollectionHardwareOrchestrator.getDiagnosticsSnapshot()
  );
  const [showBlePicker, setShowBlePicker] = useState(false);
  const [appliedRawProvenance, setAppliedRawProvenance] = useState<{
    rawFrameText: string;
    bridgeDeviceId: string | null;
    firmwareVersion: string | null;
    receivedAtMs: number;
  } | null>(null);
  const prevScopeRef = useRef<string>(`${session?.dairyId || ''}|${requestScopeKey}`);
  const prevConfigSigRef = useRef<string | null>(null);
  const lastAutoAppliedFrameKeyRef = useRef<string | null>(null);

  // Subscribe to live ESP32 BLE / EKOMILK hardware updates with strict cleanup.
  useEffect(() => {
    const syncSnap = () => setHwSnapshot(sharedCollectionHardwareOrchestrator.getDiagnosticsSnapshot());
    syncSnap();
    return sharedCollectionHardwareOrchestrator.subscribe(syncSnap);
  }, []);

  // Keep orchestrator tenant/center scope aligned and never carry readings across centers/dairies.
  const registeredDevicesQuery = useQuery({
    queryKey: ['phase9-registered-devices', session?.dairyId, requestScopeKey],
    enabled: Boolean(
      session?.token &&
        session?.dairyId &&
        gates.moduleAllowed &&
        requestCenterResolution.isValid &&
        !isOffline
    ),
    staleTime: 30_000,
    retry: 1,
    queryFn: () => dairyBusinessService.listRegisteredKioskDevices(requestCenterId),
  });

  useEffect(() => {
    const nextScope = `${session?.dairyId || ''}|${requestScopeKey}`;
    const registeredBridges = (registeredDevicesQuery.data || []).map((d) => ({
      deviceId: d.deviceId,
      organizationId: session?.dairyId || '',
      centerId: d.centerId ?? null,
      revoked: d.status === 'REVOKED' || d.status === 'BLOCKED',
      paired: !['REVOKED', 'BLOCKED', 'PENDING', 'UNPAIRED', 'DECOMMISSIONED'].includes(d.status),
      firmwareVersion: d.firmwareVersion ?? null,
    }));
    sharedCollectionHardwareOrchestrator.syncTenantContext({
      organizationId: session?.dairyId || null,
      centerId: requestCenterId || null,
      ...(registeredDevicesQuery.data ? { registeredBridges } : {}),
    });
    if (prevScopeRef.current !== nextScope) {
      prevScopeRef.current = nextScope;
      prevConfigSigRef.current = null;
      lastAutoAppliedFrameKeyRef.current = null;
      setAppliedRawProvenance(null);
      setSelectedFarmer(null);
      setQtyText('');
      setFatText('');
      setSnfText('');
      setDegreeText('');
      setMeasurementSource('MANUAL');
      setFieldSources({ weight: 'MANUAL', fat: 'MANUAL', snf: 'MANUAL', clr: 'MANUAL' });
      setOverrideReason('');
      if (previewAbortControllerRef.current) {
        previewAbortControllerRef.current.abort();
        previewAbortControllerRef.current = null;
      }
      previewRequestSeqRef.current += 1;
      setPreviewResult(null);
      setAutoRateError(null);
      setIsAutoCalculatingRate(false);
      setIntakeAttemptKey(createOperationIdempotencyKey('COLL-IN'));
    }
  }, [session?.dairyId, requestCenterId, requestScopeKey, registeredDevicesQuery.data]);

  // Surface auto-close / auto-transition feedback from backend payload or SSE
  useEffect(() => {
    if (!activeData) return;
    const prev = prevOpenStateRef.current;
    prevOpenStateRef.current = activeData.isCollectionOpen;
    if (activeData.autoClosedSessionCode) {
      setShiftTransitionNotice(
        `Previous session ${activeData.autoClosedSessionCode} was automatically closed by the dairy shift schedule.`
      );
      return;
    }
    if (prev === true && !activeData.isCollectionOpen) {
      setShiftTransitionNotice(
        `Shift window ended. Collection closed automatically.${
          activeData.nextWindowLabel ? ` ${activeData.nextWindowLabel}.` : ''
        }`
      );
    } else if (prev === false && activeData.isCollectionOpen && activeData.activeSession?.sessionCode) {
      setShiftTransitionNotice(
        `Scheduled shift opened automatically (${activeData.activeSession.sessionCode}).`
      );
    }
  }, [activeData]);

  useEffect(() => {
    if (!lastShiftEvent) return;
    if (lastShiftEvent.eventType === 'SESSION_CLOSED') {
      setShiftTransitionNotice(
        `Session ${lastShiftEvent.sessionCode || ''} ${
          lastShiftEvent.autoClosed ? 'automatically closed' : 'closed'
        } by the server.`
      );
    } else {
      setShiftTransitionNotice(
        `Session ${lastShiftEvent.sessionCode || ''} ${
          lastShiftEvent.autoOpened ? 'automatically opened' : 'opened'
        } by the server.`
      );
    }
    clearShiftEvent();
  }, [lastShiftEvent, clearShiftEvent]);

  const activeSessionRefetchRef = useRef(activeSessionQuery.refetch);
  activeSessionRefetchRef.current = activeSessionQuery.refetch;
  const transactionsRefetchRef = useRef(transactionsQuery.refetch);
  transactionsRefetchRef.current = transactionsQuery.refetch;

  // Bounded refresh timer aligned to next scheduled window start (never closes sessions locally)
  useEffect(() => {
    if (!gates.canQueryActiveSession || isOffline || !activeData?.nextWindowStartIso) return;
    const targetMs = Date.parse(activeData.nextWindowStartIso);
    if (!Number.isFinite(targetMs)) return;
    const delayMs = targetMs - Date.now() + 2_000;
    if (delayMs <= 0 || delayMs > 12 * 3600 * 1000) return;
    const timer = setTimeout(() => {
      void activeSessionRefetchRef.current();
    }, delayMs);
    return () => clearTimeout(timer);
  }, [activeData?.nextWindowStartIso, gates.canQueryActiveSession, isOffline]);

  const shouldWaitForActiveSessionCenter = Boolean(
    gates.dataScope.isOrganizationWide &&
      !gates.dataScope.verifiedCenterId &&
      gates.canQueryActiveSession &&
      activeSessionQuery.isLoading
  );

  const measurementConfigQuery = useQuery({
    queryKey: ['phase6-measurement-config', session?.dairyId, requestScopeKey],
    enabled: Boolean(
      session?.token &&
        session?.dairyId &&
        gates.moduleAllowed &&
        requestCenterResolution.isValid &&
        !shouldWaitForActiveSessionCenter &&
        !isOffline
    ),
    staleTime: STATIC_CONFIG_STALE_INTERVAL_MS,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
    refetchInterval: () =>
      !isOffline &&
      requestCenterResolution.isValid &&
      AppState.currentState === 'active'
        ? 60_000
        : false,
    refetchIntervalInBackground: false,
    queryFn: () =>
      dairyBusinessService.getDairyMeasurementConfig(
        session!.dairyId!,
        requestCenterId
      ),
  });

  const activeRateChartsQuery = useQuery({
    queryKey: ['phase6-intake-active-charts', session?.dairyId, requestScopeKey],
    enabled: Boolean(
      session?.token &&
        session?.dairyId &&
        gates.moduleAllowed &&
        gates.canQueryRateCharts &&
        requestCenterResolution.isValid &&
        !shouldWaitForActiveSessionCenter &&
        !isOffline
    ),
    staleTime: STATIC_CONFIG_STALE_INTERVAL_MS,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
    refetchInterval: () =>
      !isOffline &&
      requestCenterResolution.isValid &&
      AppState.currentState === 'active'
        ? 60_000
        : false,
    refetchIntervalInBackground: false,
    queryFn: async () => {
      const res = await dairyBusinessService.listRateChartsWithMeta(requestCenterId);
      return Array.isArray(res.charts) ? res.charts : [];
    },
  });

  // Safe, single-flight, rate-limited revalidation of session, transactions, config, and charts.
  // Refs decouple effect/focus identities from unstable React Query result objects to prevent refetch loops.
  const canRefreshConfigAndCharts = Boolean(
    session?.token &&
      session?.dairyId &&
      gates.moduleAllowed &&
      requestCenterResolution.isValid &&
      !shouldWaitForActiveSessionCenter &&
      !isOffline
  );

  const measurementConfigRefetchRef = useRef(measurementConfigQuery.refetch);
  measurementConfigRefetchRef.current = measurementConfigQuery.refetch;
  const measurementConfigUpdatedAtRef = useRef(measurementConfigQuery.dataUpdatedAt);
  measurementConfigUpdatedAtRef.current = measurementConfigQuery.dataUpdatedAt;

  const activeRateChartsRefetchRef = useRef(activeRateChartsQuery.refetch);
  activeRateChartsRefetchRef.current = activeRateChartsQuery.refetch;
  const activeRateChartsUpdatedAtRef = useRef(activeRateChartsQuery.dataUpdatedAt);
  activeRateChartsUpdatedAtRef.current = activeRateChartsQuery.dataUpdatedAt;

  const refreshScopeKey = `${session?.dairyId || ''}|${requestScopeKey}`;
  const refreshPolicyRef = useRef({
    scopeKey: refreshScopeKey,
    hasAuth: Boolean(session?.token && session?.dairyId),
    moduleAllowed: gates.moduleAllowed,
    isScopeValid: requestCenterResolution.isValid,
    canQueryActiveSession: gates.canQueryActiveSession,
    canQueryRecentTransactions: gates.canQueryRecentTransactions,
    canRefreshConfigAndCharts,
    canQueryRateCharts: gates.canQueryRateCharts,
    isOffline,
  });
  refreshPolicyRef.current = {
    scopeKey: refreshScopeKey,
    hasAuth: Boolean(session?.token && session?.dairyId),
    moduleAllowed: gates.moduleAllowed,
    isScopeValid: requestCenterResolution.isValid,
    canQueryActiveSession: gates.canQueryActiveSession,
    canQueryRecentTransactions: gates.canQueryRecentTransactions,
    canRefreshConfigAndCharts,
    canQueryRateCharts: gates.canQueryRateCharts,
    isOffline,
  };

  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const lastRefreshAtRef = useRef<number>(0);
  const lastRefreshScopeRef = useRef<string>(refreshScopeKey);
  const isInitialMountFocusRef = useRef<boolean>(true);
  const lastAppStateRef = useRef<string>(AppState.currentState || 'active');

  const runCoordinatedRefresh = useCallback(
    (reason: 'focus' | 'foreground' | 'reconnect'): Promise<void> => {
      const policy = refreshPolicyRef.current;
      if (!policy.hasAuth || !policy.moduleAllowed || !policy.isScopeValid || policy.isOffline) {
        return Promise.resolve();
      }

      if (lastRefreshScopeRef.current !== policy.scopeKey) {
        lastRefreshScopeRef.current = policy.scopeKey;
        lastRefreshAtRef.current = 0;
      }

      if (refreshInFlightRef.current) {
        return refreshInFlightRef.current;
      }

      const now = Date.now();
      if (
        lastRefreshAtRef.current > 0 &&
        now - lastRefreshAtRef.current < MIN_COORDINATED_REFRESH_INTERVAL_MS
      ) {
        return Promise.resolve();
      }

      lastRefreshAtRef.current = now;
      const tasks: Array<Promise<unknown>> = [];
      const invokeSafe = (fn: () => Promise<unknown>) => {
        try {
          return Promise.resolve(fn());
        } catch (err) {
          return Promise.reject(err);
        }
      };

      if (policy.canQueryActiveSession) {
        tasks.push(invokeSafe(() => activeSessionRefetchRef.current()));
      }
      if ((reason === 'focus' || reason === 'reconnect') && policy.canQueryRecentTransactions) {
        tasks.push(invokeSafe(() => transactionsRefetchRef.current()));
      }
      if (policy.canRefreshConfigAndCharts) {
        // Foreground resume revalidates config/charts in case a Dairy Admin updated them
        // while the app was backgrounded; screen focus/reconnect skip fresh static config.
        const forceConfig = reason === 'foreground';
        const configAgeMs =
          measurementConfigUpdatedAtRef.current > 0
            ? now - measurementConfigUpdatedAtRef.current
            : Infinity;
        if (forceConfig || configAgeMs >= STATIC_CONFIG_STALE_INTERVAL_MS) {
          tasks.push(invokeSafe(() => measurementConfigRefetchRef.current()));
        }
        if (policy.canQueryRateCharts) {
          const chartsAgeMs =
            activeRateChartsUpdatedAtRef.current > 0
              ? now - activeRateChartsUpdatedAtRef.current
              : Infinity;
          if (forceConfig || chartsAgeMs >= STATIC_CONFIG_STALE_INTERVAL_MS) {
            tasks.push(invokeSafe(() => activeRateChartsRefetchRef.current()));
          }
        }
      }

      if (tasks.length === 0) {
        return Promise.resolve();
      }

      const flight = Promise.allSettled(tasks).then(() => undefined);
      refreshInFlightRef.current = flight;
      void flight.finally(() => {
        if (refreshInFlightRef.current === flight) {
          refreshInFlightRef.current = null;
        }
      });
      return flight;
    },
    []
  );

  // Reset cooldown state when switching dairy or center so new scope refreshes cleanly.
  useEffect(() => {
    if (lastRefreshScopeRef.current !== refreshScopeKey) {
      lastRefreshScopeRef.current = refreshScopeKey;
      lastRefreshAtRef.current = 0;
    }
  }, [refreshScopeKey]);

  useSafeFocusEffect(
    useCallback(() => {
      // Skip duplicating the initial query fetch triggered automatically on mount.
      if (isInitialMountFocusRef.current) {
        isInitialMountFocusRef.current = false;
        return;
      }
      void runCoordinatedRefresh('focus');
    }, [runCoordinatedRefresh])
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      lastAppStateRef.current = nextState;
      if (nextState !== 'active') return;
      void runCoordinatedRefresh('foreground');
    });
    return () => sub.remove();
  }, [runCoordinatedRefresh]);

  useEffect(() => {
    const wasOffline = prevIsOfflineRef.current;
    prevIsOfflineRef.current = isOffline;
    if (!wasOffline || isOffline) return;
    void runCoordinatedRefresh('reconnect');
  }, [isOffline, runCoordinatedRefresh]);

  const farmerPickerQuery = useQuery({
    queryKey: [
      'phase6-intake-farmers',
      session?.dairyId,
      requestScopeKey,
      farmerSearchText,
    ],
    enabled: Boolean(
      canIntake &&
        canSearchFarmers &&
        session?.token &&
        requestCenterResolution.isValid &&
        !isOffline &&
        farmerSearchText.trim().length >= 1
    ),
    staleTime: 15_000,
    queryFn: async () => {
      const params: Record<string, string | number> = {
        limit: 8,
        search: farmerSearchText.trim(),
      };
      if (requestCenterId) {
        params.centerId = requestCenterId;
      }
      const res = await apiClient.get('/customers', { params });
      return parseCustomerDirectoryPayload(res.data);
    },
  });

  const refreshCollectionData = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['staff-mod-active-session'] }),
      qc.invalidateQueries({ queryKey: ['staff-mod-txns'] }),
      qc.invalidateQueries({ queryKey: ['phase6-measurement-config'] }),
      qc.invalidateQueries({ queryKey: ['phase6-intake-active-charts'] }),
      qc.invalidateQueries({ queryKey: ['role-home', 'active-session'] }),
      qc.invalidateQueries({ queryKey: ['staff-dashboard-metrics'] }),
    ]);
  };

  const resetActiveAttempt = (opts?: { clearFarmer?: boolean }) => {
    if (opts?.clearFarmer) {
      setSelectedFarmer(null);
      setFarmerSearchText('');
      setRfidUid('');
    }
    setQtyText('');
    setFatText('');
    setSnfText('');
    setDegreeText('');
    setMeasurementSource('MANUAL');
    setFieldSources({ weight: 'MANUAL', fat: 'MANUAL', snf: 'MANUAL', clr: 'MANUAL' });
    setOverrideReason('');
    if (previewAbortControllerRef.current) {
      previewAbortControllerRef.current.abort();
      previewAbortControllerRef.current = null;
    }
    previewRequestSeqRef.current += 1;
    setPreviewResult(null);
    setAutoRateError(null);
    setIsAutoCalculatingRate(false);
    lastAutoAppliedFrameKeyRef.current = null;
    setAppliedRawProvenance(null);
    setIntakeAttemptKey(createOperationIdempotencyKey('COLL-IN'));
    sharedCollectionHardwareOrchestrator.clearAttemptReadings();
  };

  const invalidatePreviewAndKey = () => {
    if (previewAbortControllerRef.current) {
      previewAbortControllerRef.current.abort();
      previewAbortControllerRef.current = null;
    }
    previewRequestSeqRef.current += 1;
    setPreviewResult(null);
    setAutoRateError(null);
    setIntakeAttemptKey(createOperationIdempotencyKey('COLL-IN'));
  };

  // Abort any in-flight preview request on unmount.
  useEffect(() => {
    return () => {
      if (previewAbortControllerRef.current) {
        previewAbortControllerRef.current.abort();
        previewAbortControllerRef.current = null;
      }
      previewRequestSeqRef.current += 1;
    };
  }, []);

  const cfg = measurementConfigQuery.data;
  const operationalCenterResolution = useMemo(
    () =>
      resolveOperationalCollectionCenter({
        dataScope: gates.dataScope,
        sessionDairyId: session?.dairyId,
        activeSessionOrganizationId: activeSessionOrgId,
        activeSessionCenterId,
        activeConfigCenterId: cfg?.centerId ?? null,
      }),
    [
      gates.dataScope,
      session?.dairyId,
      activeSessionOrgId,
      activeSessionCenterId,
      cfg?.centerId,
    ]
  );
  const operationalCenterId = operationalCenterResolution.centerId;
  const isCenterContextInvalid = !operationalCenterResolution.isValid;
  const isConfigLoading =
    shouldWaitForActiveSessionCenter || measurementConfigQuery.isLoading;
  const isChartsLoading =
    gates.canQueryRateCharts &&
    (shouldWaitForActiveSessionCenter || activeRateChartsQuery.isLoading);
  const isConfigError = !isConfigLoading && (measurementConfigQuery.isError || !cfg);
  const isChartsError =
    gates.canQueryRateCharts && !isChartsLoading && activeRateChartsQuery.isError;
  const isConfigReady =
    !isCenterContextInvalid && !isConfigLoading && !isConfigError && Boolean(cfg);

  const effectiveUnit: 'KG' | 'LITERS' = cfg?.measurementUnit || 'LITERS';
  // Never derive or display cfg.pricingAxesMode as the active category's pricing mode.
  const activePreviewResult =
    previewResult && previewResult.milkCategory === milkCategory ? previewResult : null;

  const chartSelection = useMemo(() => {
    const list = activeRateChartsQuery.data || [];
    return selectActiveRateChartForCategory(list, {
      milkCategory,
      centerId: operationalCenterId,
      referenceDate: activeData?.businessDate || undefined,
    });
  }, [activeData?.businessDate, activeRateChartsQuery.data, milkCategory, operationalCenterId]);

  const activeChartForCategory = chartSelection.chart;
  const activeChartScope = chartSelection.scopeUsed;

  const categoryRequirements = useMemo(() => {
    // Do NOT guess SNF/Degree capture flags while configuration is loading or failed.
    if (!cfg) return null;
    // Fat is ALWAYS enabled and required across all categories.
    // Global snfUsedForRate / degreeUsedForRate do NOT decide category pricing axes;
    // the selected category's active approved chart controls pricing axes.
    const captureConfig: Pick<
      DairyMeasurementConfigDTO,
      | 'fatEnabled'
      | 'fatRequired'
      | 'fatUsedForRate'
      | 'snfEnabled'
      | 'snfRequired'
      | 'snfUsedForRate'
      | 'degreeEnabled'
      | 'degreeRequired'
      | 'degreeUsedForRate'
    > = {
      fatEnabled: true,
      fatRequired: true,
      fatUsedForRate: true,
      snfEnabled: Boolean(cfg.snfEnabled === true),
      snfRequired: Boolean(cfg.snfEnabled === true && cfg.snfRequired === true),
      snfUsedForRate: false,
      degreeEnabled: Boolean(cfg.degreeEnabled === true),
      degreeRequired: Boolean(cfg.degreeEnabled === true && cfg.degreeRequired === true),
      degreeUsedForRate: false,
    };
    return resolveCategoryMeasurementRequirements({
      config: captureConfig,
      chart: activeChartForCategory,
      milkCategory,
      referenceDate: activeData?.businessDate || undefined,
    });
  }, [activeChartForCategory, activeData?.businessDate, cfg, milkCategory]);

  // Clear globally disabled measurements and invalidate stale preview whenever saved config changes.
  useEffect(() => {
    if (!cfg) return;
    const nextSig = `${cfg.versionNumber}|${cfg.centerId || 'ORG'}|${cfg.snfEnabled}|${cfg.snfRequired}|${cfg.degreeEnabled}|${cfg.degreeRequired}`;
    if (prevConfigSigRef.current !== null && prevConfigSigRef.current !== nextSig) {
      if (previewAbortControllerRef.current) {
        previewAbortControllerRef.current.abort();
        previewAbortControllerRef.current = null;
      }
      previewRequestSeqRef.current += 1;
      setPreviewResult(null);
      setAutoRateError(null);
      setIntakeAttemptKey(createOperationIdempotencyKey('COLL-IN'));
    }
    prevConfigSigRef.current = nextSig;

    if (cfg.snfEnabled !== true) {
      setSnfText((prev) => (prev === '' ? prev : ''));
      setFieldSources((prev) => (prev.snf === 'MANUAL' ? prev : { ...prev, snf: 'MANUAL' }));
    }
    if (cfg.degreeEnabled !== true) {
      setDegreeText((prev) => (prev === '' ? prev : ''));
      setFieldSources((prev) => (prev.clr === 'MANUAL' ? prev : { ...prev, clr: 'MANUAL' }));
    }
  }, [cfg]);

  const previewAxesMode: PricingAxesMode | null =
    activePreviewResult &&
    (activePreviewResult.axesMode === 'FAT_ONLY' ||
      activePreviewResult.axesMode === 'FAT_SNF' ||
      activePreviewResult.axesMode === 'FAT_SNF_DEGREE')
      ? activePreviewResult.axesMode
      : null;

  // Authoritative chart axes mode for the currently selected category:
  // prefer the live backend preview response matching this category, else the trusted active category chart.
  const activeChartAxesModeForCategory: PricingAxesMode | undefined =
    previewAxesMode || categoryRequirements?.chartAxesMode || undefined;
  const displayedChartVersion =
    activePreviewResult?.rateChartVersion ?? activeChartForCategory?.versionNumber ?? null;

  const rfidLookupMutation = useMutation({
    mutationFn: () => dairyBusinessService.lookupRfidCard(rfidUid),
    onSuccess: (res) => {
      const cust = res?.customer || res;
      if (cust?.id || cust?.customerId) {
        const status = String(cust.status || 'APPROVED').toUpperCase();
        if (status !== 'ACTIVE' && status !== 'APPROVED') {
          setErrorMsg(`Farmer is ${status} and cannot submit milk collection.`);
          return;
        }
        const custCenter = cust.centerId || cust.primaryCenterId ? String(cust.centerId || cust.primaryCenterId) : null;
        if (
          operationalCenterId &&
          custCenter &&
          custCenter.toLowerCase() !== operationalCenterId.toLowerCase()
        ) {
          setErrorMsg('Farmer belongs to a different collection center.');
          return;
        }
        resetActiveAttempt({ clearFarmer: false });
        setSelectedFarmer({
          id: String(cust.id || cust.customerId),
          fullName: String(cust.fullName || cust.customerName || 'Farmer'),
          farmerCode: String(cust.farmerCode || cust.customerCode || '—'),
          centerId: custCenter,
          status,
          identMethod: 'RFID_CARD',
        });
        setErrorMsg(null);
      } else {
        setErrorMsg('No active farmer matched RFID card.');
      }
    },
    onError: (err: any) => {
      setErrorMsg(err?.message || t('modShellErrorTitle'));
    },
  });

  const validateAndNormalizeIntake = useCallback(() => {
    if (!operationalCenterResolution.isValid) {
      throw new Error(
        operationalCenterResolution.reason ||
          'Collection center context is inconsistent. Refresh before collecting.'
      );
    }
    if (!cfg) {
      throw new Error(
        'Measurement configuration has not loaded. Collection is blocked until configuration is verified.'
      );
    }
    if (gates.canQueryRateCharts && categoryRequirements?.isCollectionBlocked) {
      throw new Error(
        categoryRequirements.blockReason ||
          `Cannot record collection for ${milkCategory}: active rate chart or measurement configuration is incompatible or unavailable.`
      );
    }

    const qty = Number.parseFloat(qtyText);
    const fat = fatText.trim() ? Number.parseFloat(fatText) : null;
    const snf =
      cfg.snfEnabled === true ? (snfText.trim() ? Number.parseFloat(snfText) : null) : null;
    const degree =
      cfg.degreeEnabled === true ? (degreeText.trim() ? Number.parseFloat(degreeText) : null) : null;

    // Validate global capture availability/permissions independently of selected chart pricing axes.
    // Fat is always enabled, required, and used for rate.
    // Global snfUsedForRate / degreeUsedForRate never force pricing axes across both categories.
    const check = validateMeasurementInputsAgainstConfig({
      config: {
        fatEnabled: true,
        fatRequired: true,
        fatUsedForRate: true,
        snfEnabled: Boolean(cfg.snfEnabled === true),
        snfRequired: Boolean(cfg.snfEnabled === true && cfg.snfRequired === true),
        snfUsedForRate: false,
        degreeEnabled: Boolean(cfg.degreeEnabled === true),
        degreeRequired: Boolean(cfg.degreeEnabled === true && cfg.degreeRequired === true),
        degreeUsedForRate: false,
        fatMin: cfg.fatMin,
        fatMax: cfg.fatMax,
        snfMin: cfg.snfMin,
        snfMax: cfg.snfMax,
        degreeMin: cfg.degreeMin,
        degreeMax: cfg.degreeMax,
      },
      milkCategory,
      weightLiters: qty,
      fatPercentage: fat,
      snfPercentage: snf,
      degreeValue: degree,
      chartAxesMode: activeChartAxesModeForCategory,
      chart: activeChartForCategory || undefined,
    });
    if (!check.isValid) {
      throw new Error(check.errors.join(' '));
    }
    return {
      qty: check.normalized.weightLiters,
      fat: check.normalized.fatPercentage ?? 0,
      snf: check.normalized.snfPercentage,
      degree: check.normalized.degreeValue,
    };
  }, [
    activeChartAxesModeForCategory,
    activeChartForCategory,
    categoryRequirements,
    cfg,
    degreeText,
    fatText,
    gates.canQueryRateCharts,
    milkCategory,
    operationalCenterResolution,
    qtyText,
    snfText,
  ]);

  const applyFreshHardwareReading = () => {
    const freshScale = sharedCollectionHardwareOrchestrator.getFreshScaleReading(
      HARDWARE_READING_MAX_AGE_MS
    );
    const freshAnalyzer = sharedCollectionHardwareOrchestrator.getFreshAnalyzerFrame(
      HARDWARE_READING_MAX_AGE_MS
    );
    const diagSnap = sharedCollectionHardwareOrchestrator.getDiagnosticsSnapshot();
    if (!freshScale && !freshAnalyzer) {
      if (diagSnap.latestDiagnosticPreview) {
        setErrorMsg(
          `Analyzer device ${diagSnap.latestDiagnosticPreview.bridgeDeviceId} is ${diagSnap.latestDiagnosticPreview.trustStatus}. Register and pair this ESP32 in the dairy device registry before applying readings to collection.`
        );
        return;
      }
      setErrorMsg('No fresh trusted hardware reading received in the last 60 seconds.');
      return;
    }
    if (freshAnalyzer) {
      const suitability = evaluateEkomilkMilkCollectionSuitability(freshAnalyzer);
      if (!suitability.suitableForCollection) {
        setErrorMsg(
          `Sample preserved for diagnostics only and blocked for milk collection: ${suitability.reasons.join(' ')}`
        );
        return;
      }
    }
    if (
      freshScale &&
      freshScale.unit !== 'UNKNOWN' &&
      freshScale.unit !== effectiveUnit
    ) {
      setErrorMsg(
        `Scale unit (${freshScale.unit}) mismatches configured unit (${effectiveUnit}). Conversion is not allowed silently.`
      );
      return;
    }
    const nextFieldSources: {
      weight: 'SCALE' | 'MANUAL';
      fat: 'ANALYZER' | 'MANUAL';
      snf: 'ANALYZER' | 'MANUAL';
      clr: 'ANALYZER' | 'MANUAL';
    } = { ...fieldSources };
    if (freshScale && freshScale.weight !== null && freshScale.weight > 0) {
      setQtyText(String(freshScale.weight));
      nextFieldSources.weight = 'SCALE';
    }
    if (freshAnalyzer?.channels) {
      if (freshAnalyzer.channels.fat.status === 'MEASURED' && freshAnalyzer.channels.fat.value !== null) {
        setFatText(String(freshAnalyzer.channels.fat.value));
        nextFieldSources.fat = 'ANALYZER';
      } else {
        setFatText('');
        nextFieldSources.fat = 'MANUAL';
      }
      if (cfg?.snfEnabled === true) {
        if (freshAnalyzer.channels.snf.status === 'MEASURED' && freshAnalyzer.channels.snf.value !== null) {
          setSnfText(String(freshAnalyzer.channels.snf.value));
          nextFieldSources.snf = 'ANALYZER';
        } else {
          setSnfText('');
          nextFieldSources.snf = 'MANUAL';
        }
      } else {
        setSnfText('');
        nextFieldSources.snf = 'MANUAL';
      }
      if (cfg?.degreeEnabled === true) {
        if (freshAnalyzer.channels.clr.status === 'MEASURED' && freshAnalyzer.channels.clr.value !== null) {
          setDegreeText(String(freshAnalyzer.channels.clr.value));
          nextFieldSources.clr = 'ANALYZER';
        } else {
          setDegreeText('');
          nextFieldSources.clr = 'MANUAL';
        }
      } else {
        setDegreeText('');
        nextFieldSources.clr = 'MANUAL';
      }
      setAppliedRawProvenance({
        rawFrameText: freshAnalyzer.rawFrameText,
        bridgeDeviceId: diagSnap.esp32.bridgeDeviceId,
        firmwareVersion: diagSnap.esp32.firmwareVersion,
        receivedAtMs: freshAnalyzer.receivedAtMs,
      });
    }
    setFieldSources(nextFieldSources);
    setMeasurementSource('MACHINE');
    setOverrideReason('');
    setErrorMsg(null);
    invalidatePreviewAndKey();
  };

  const handleScanEkomilkBle = async () => {
    setShowBlePicker(true);
    setErrorMsg(null);
    try {
      await sharedCollectionHardwareOrchestrator.scanForEkomilkBridges(6000);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to scan for Bluetooth analyzers.');
    }
  };

  const handleConnectEkomilkBle = async (deviceId: string, deviceName: string | null) => {
    setErrorMsg(null);
    try {
      await sharedCollectionHardwareOrchestrator.connectEkomilkBridge(deviceId, deviceName);
      setShowBlePicker(false);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to connect to EKOMILK Bluetooth bridge.');
    }
  };

  const handleDisconnectEkomilkBle = async () => {
    lastAutoAppliedFrameKeyRef.current = null;
    await sharedCollectionHardwareOrchestrator.disconnectEkomilkBridge();
    setAppliedRawProvenance(null);
  };

  const handleReconnectEkomilkBle = async () => {
    setErrorMsg(null);
    try {
      await sharedCollectionHardwareOrchestrator.reconnectEkomilkBridge();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to reconnect to EKOMILK Bluetooth bridge.');
    }
  };

  const registerBridgeMutation = useMutation({
    mutationFn: (params: { bridgeDeviceId: string; firmwareVersion?: string | null }) => {
      if (!operationalCenterId) {
        throw new Error(
          'Select a specific center or register this bridge inside Profile -> Hardware Diagnostics.'
        );
      }
      return dairyBusinessService.registerKioskDevice({
        centerId: operationalCenterId,
        deviceIdentifier: params.bridgeDeviceId,
        deviceType: 'COUNTER_TERMINAL',
        appVersion: params.firmwareVersion || 'dfarm-ekomilk-kam98-ble-1.0.0',
      });
    },
    onSuccess: async (res) => {
      lastAutoAppliedFrameKeyRef.current = null;
      setErrorMsg(null);
      setSuccessMsg(
        `ESP32 bridge ${res.deviceIdentifier} registered. Wait for the next fresh reading to apply it.`
      );
      await qc.invalidateQueries({ queryKey: ['phase9-registered-devices'] });
      await registeredDevicesQuery.refetch();
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.message || 'Failed to register ESP32 bridge.');
    },
  });

  // Automatically calculate live server rate when online and measurements are valid.
  // Cancels/ignores stale preview requests on category switch, measurement edit, or offline transition.
  // When offline, no preview call is made; the server applies the live rate upon sync.
  useEffect(() => {
    const cancelInFlight = () => {
      if (previewAbortControllerRef.current) {
        previewAbortControllerRef.current.abort();
        previewAbortControllerRef.current = null;
      }
      previewRequestSeqRef.current += 1;
    };

    if (!canPreviewRate || isOffline || !session?.token) {
      cancelInFlight();
      setIsAutoCalculatingRate(false);
      setAutoRateError(null);
      if (isOffline) {
        setPreviewResult(null);
      }
      return;
    }

    if (!isConfigReady || isChartsLoading || isChartsError) {
      cancelInFlight();
      setIsAutoCalculatingRate(false);
      setAutoRateError(null);
      setPreviewResult(null);
      return;
    }

    if (gates.canQueryRateCharts && categoryRequirements?.isCollectionBlocked) {
      cancelInFlight();
      setIsAutoCalculatingRate(false);
      setAutoRateError(null);
      setPreviewResult(null);
      return;
    }

    if (!qtyText.trim() || !fatText.trim()) {
      cancelInFlight();
      setIsAutoCalculatingRate(false);
      setAutoRateError(null);
      setPreviewResult(null);
      return;
    }

    let normalized: { qty: number; fat: number; snf: number | null; degree: number | null };
    try {
      normalized = validateAndNormalizeIntake();
    } catch {
      cancelInFlight();
      setIsAutoCalculatingRate(false);
      setAutoRateError(null);
      setPreviewResult(null);
      return;
    }

    // Clip preview pricing inputs strictly to the selected category chart's axes (parity with Web TransactionSummaryPanel).
    const pricingSnfInput =
      activeChartAxesModeForCategory === 'FAT_ONLY' ? null : normalized.snf;
    const pricingDegreeInput =
      activeChartAxesModeForCategory === 'FAT_SNF_DEGREE' ? normalized.degree : null;

    cancelInFlight();
    const requestSeq = previewRequestSeqRef.current;
    const requestedCategory = milkCategory;
    const controller = new AbortController();
    previewAbortControllerRef.current = controller;
    setIsAutoCalculatingRate(true);
    setAutoRateError(null);

    const timer = setTimeout(() => {
      if (controller.signal.aborted || previewRequestSeqRef.current !== requestSeq) return;
      dairyBusinessService
        .previewMilkRate(
          {
            milkCategory: requestedCategory,
            weightLiters: normalized.qty,
            fatPercentage: normalized.fat,
            snfPercentage: pricingSnfInput,
            degreeValue: pricingDegreeInput,
            centerId: operationalCenterId,
          },
          { signal: controller.signal }
        )
        .then((res) => {
          if (controller.signal.aborted || previewRequestSeqRef.current !== requestSeq) return;
          if (res.milkCategory && res.milkCategory !== requestedCategory) return;
          setPreviewResult(res);
          setAutoRateError(null);
          if (
            activeChartForCategory?.versionNumber != null &&
            res.rateChartVersion != null &&
            res.rateChartVersion !== activeChartForCategory.versionNumber
          ) {
            void activeRateChartsQuery.refetch();
          }
        })
        .catch((err: any) => {
          if (
            controller.signal.aborted ||
            previewRequestSeqRef.current !== requestSeq ||
            isRequestCanceledError(err)
          ) {
            return;
          }
          setPreviewResult(null);
          setAutoRateError(err?.message || t('modShellErrorTitle'));
        })
        .finally(() => {
          if (previewAbortControllerRef.current === controller) {
            previewAbortControllerRef.current = null;
          }
          if (previewRequestSeqRef.current !== requestSeq) return;
          setIsAutoCalculatingRate(false);
        });
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
      if (previewAbortControllerRef.current === controller) {
        previewAbortControllerRef.current = null;
      }
    };
  }, [
    activeChartAxesModeForCategory,
    activeChartForCategory?.versionId,
    activeChartForCategory?.versionNumber,
    canPreviewRate,
    categoryRequirements?.blockReason,
    categoryRequirements?.chartAxesMode,
    categoryRequirements?.isCollectionBlocked,
    cfg?.degreeEnabled,
    cfg?.degreeRequired,
    cfg?.snfEnabled,
    cfg?.snfRequired,
    cfg?.versionNumber,
    degreeText,
    fatText,
    gates.canQueryRateCharts,
    isChartsError,
    isChartsLoading,
    isConfigReady,
    isOffline,
    milkCategory,
    operationalCenterId,
    qtyText,
    session?.token,
    snfText,
    t,
    validateAndNormalizeIntake,
  ]);

  const intakeMutation = useMutation({
    mutationFn: async () => {
      if (!selectedFarmer) throw new Error(t('opsSelectFarmerLabel'));
      if (!activeData?.isCollectionOpen || !activeData?.activeSession) {
        throw new Error(
          `Milk collection is closed outside scheduled shift hours.${
            activeData?.nextWindowLabel ? ` ${activeData.nextWindowLabel}.` : ''
          }`
        );
      }
      if (
        measurementSource === 'MANUAL_OVERRIDE' &&
        overrideReason.trim().length < 3
      ) {
        throw new Error('Provide a brief audit reason when overriding a machine reading.');
      }
      const { qty, fat, snf, degree } = validateAndNormalizeIntake();
      const active = activeData.activeSession;
      const freshScale = sharedCollectionHardwareOrchestrator.getFreshScaleReading(
        HARDWARE_READING_MAX_AGE_MS
      );
      const freshAnalyzer = sharedCollectionHardwareOrchestrator.getFreshAnalyzerFrame(
        HARDWARE_READING_MAX_AGE_MS
      );
      if (
        measurementSource === 'MACHINE' &&
        freshScale &&
        freshScale.unit !== 'UNKNOWN' &&
        freshScale.unit !== effectiveUnit
      ) {
        throw new Error(t('modHwUnitMismatchBlocked'));
      }
      const pktSignature =
        measurementSource === 'MACHINE'
          ? sharedCollectionHardwareOrchestrator.buildCollectionPacketSignature({
              customerId: selectedFarmer.id,
              shift: String(active.shift),
              scaleSignature: freshScale?.readingSignature ?? null,
              analyzerSignature: freshAnalyzer?.readingSignature ?? null,
            })
          : null;
      if (sharedCollectionHardwareOrchestrator.hasSubmittedPacketSignature(pktSignature)) {
        throw new Error(t('modHwDuplicatePacketBlocked'));
      }
      const provenancePayload: MilkIntakeProvenancePayload = {
        weightSource: fieldSources.weight,
        fatSource: fieldSources.fat,
        snfSource: cfg?.snfEnabled === true && snf !== null ? fieldSources.snf : 'MANUAL',
        clrSource: cfg?.degreeEnabled === true && degree !== null ? fieldSources.clr : 'MANUAL',
        manualOverride: measurementSource === 'MANUAL_OVERRIDE',
        overrideReason: measurementSource === 'MANUAL_OVERRIDE' ? overrideReason.trim() : null,
        rawScaleFrame: freshScale?.rawFrameText ?? null,
        rawAnalyzerFrame: appliedRawProvenance?.rawFrameText ?? freshAnalyzer?.rawFrameText ?? null,
        scaleDeviceId: freshScale ? 'SCALE_LOCAL' : null,
        analyzerDeviceId: appliedRawProvenance?.bridgeDeviceId ?? hwSnapshot.esp32.bridgeDeviceId ?? null,
      };
      const submittedCategory = milkCategory;
      const submittedSource = measurementSource;
      const submittedOverrideReason =
        measurementSource === 'MANUAL_OVERRIDE' ? overrideReason.trim() : null;
      const submittedFarmer = selectedFarmer;
      const submittedPreview = activePreviewResult;
      const submittedChartAxes = activeChartAxesModeForCategory ?? null;
      const submittedChartVersion = activeChartForCategory?.versionNumber ?? null;
      const res = await dairyBusinessService.createMilkIntake({
        customerId: submittedFarmer.id,
        centerId: operationalCenterId,
        sessionId: active.id || undefined,
        sessionCode: active.sessionCode || undefined,
        milkCategory: submittedCategory,
        weightLiters: qty,
        fatPercentage: fat,
        snfPercentage: snf,
        degreeValue: degree,
        measurementUnit: effectiveUnit,
        measurementSource: submittedSource,
        overrideReason: submittedOverrideReason,
        provenance: provenancePayload,
        identificationMethod: submittedFarmer.identMethod,
        idempotencyKey: intakeAttemptKey,
      });
      return {
        res,
        pktSignature,
        submitted: {
          qty,
          fat,
          snf,
          degree,
          milkCategory: submittedCategory,
          measurementSource: submittedSource,
          overrideReason: submittedOverrideReason,
          farmer: submittedFarmer,
          shift: String(active.shift || activeData.scheduledShift || 'SHIFT'),
          previewAxesMode: submittedPreview?.axesMode || null,
          previewVersion: submittedPreview?.rateChartVersion ?? null,
          chartAxesMode: submittedChartAxes,
          chartVersion: submittedChartVersion,
        },
      };
    },
    onSuccess: async ({ res, pktSignature, submitted }) => {
      setErrorMsg(null);
      sharedCollectionHardwareOrchestrator.markSubmittedPacketSignature(pktSignature);

      setLastCommittedReceipt({
        collectionId: res.collectionId || res.receiptNumber || `COL-${Date.now()}`,
        receiptNumber: res.receiptNumber || 'RCP',
        dairyName: session?.dairyName || 'DDFarm Dairy',
        centerName:
          session?.centerName ||
          (operationalCenterId ? `Center ${operationalCenterId}` : 'Organization-Wide'),
        farmerName: res.farmerName || submitted.farmer.fullName || 'Farmer',
        farmerCode: res.farmerCode || submitted.farmer.farmerCode || '',
        milkType: submitted.milkCategory,
        shift: String(res.shift || submitted.shift || 'SHIFT'),
        quantity: submitted.qty,
        measurementUnit: res.measurementUnit || effectiveUnit,
        fatPercentage: res.fatPercentage ?? submitted.fat,
        snfPercentage:
          res.snfPercentage !== undefined ? res.snfPercentage : submitted.snf,
        degreeClr:
          res.clrDensity !== undefined ? res.clrDensity : submitted.degree,
        ratePerUnit: res.appliedRatePerLiter,
        totalAmount: res.totalAmount,
        identificationMethod: submitted.farmer.identMethod || 'MANUAL_SEARCH',
        collectedAtIso: res.collectedAt || new Date().toISOString(),
        locale,
        rateChartVersion:
          res.rateChartVersion ?? submitted.previewVersion ?? submitted.chartVersion ?? null,
        axesMode:
          res.axesMode ?? submitted.previewAxesMode ?? submitted.chartAxesMode ?? null,
        measurementSource: submitted.measurementSource,
        overrideReason: submitted.overrideReason,
        syncStatus: res.isIdempotentReplay ? 'IDEMPOTENT_REPLAY' : 'SERVER_RECORDED',
      });
      setReceiptPrintedOnce(false);
      setReceiptPrintNote(null);

      setSuccessMsg(
        t('opsMilkReceiptSuccess', {
          receipt: res.receiptNumber || 'RCP',
          total: formatLocalizedCurrency(res.totalAmount, locale, { decimals: 2 }),
        })
      );
      resetActiveAttempt({ clearFarmer: true });
      await refreshCollectionData();
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      // NOTE: Preserve intakeAttemptKey on failure so retries reuse the same idempotency key!
      setErrorMsg(err?.message || t('modShellErrorTitle'));
    },
  });

  const printReceiptMutation = useMutation({
    mutationFn: async (receipt: AuthoritativeCollectionReceiptPayload) => {
      let authoritative = receipt;
      if (receipt.collectionId && !receipt.collectionId.startsWith('COL-')) {
        try {
          const remote = await dairyBusinessService.getCollectionReceiptSnapshot(
            receipt.collectionId
          );
          if (remote?.receiptNumber) {
            authoritative = { ...remote, locale };
          }
        } catch {
          // Fallback cleanly to committed snapshot when read-only endpoint is unreachable
        }
      }
      return sharedCollectionHardwareOrchestrator.printCommittedCollectionReceipt(authoritative);
    },
    onSuccess: (res, receipt) => {
      setReceiptPrintedOnce(true);
      const safeNote = t('modHwReprintSafeNote', {
        receipt: res.result.receiptNumber || receipt.receiptNumber,
      });
      if (res.result.success) {
        setReceiptPrintNote(
          res.result.warning ? `${safeNote} ${res.result.warning}` : safeNote
        );
      } else {
        setReceiptPrintNote(`${t('modHwReceiptPrintedFallback')} ${safeNote}`);
      }
    },
    onError: (err: any) => {
      setReceiptPrintNote(err?.message || t('modShellErrorTitle'));
    },
  });

  const adjustMutation = useMutation({
    mutationFn: () => {
      if (!adjustTxn) throw new Error(t('opsSelectItemLabel'));
      const nw = Number.parseFloat(adjustWeightText);
      if (!Number.isFinite(nw) || nw <= 0) throw new Error(t('opsMilkNewWeightLabel'));
      return dairyBusinessService.adjustMilkCollection({
        collectionId: adjustTxn.id,
        newWeight: nw,
        reason: adjustReason.trim() || 'Weight correction',
      });
    },
    onSuccess: async (res) => {
      setAdjustTxn(null);
      setAdjustWeightText('');
      setAdjustReason('');
      setErrorMsg(null);
      setSuccessMsg(res.message);
      await refreshCollectionData();
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.message || t('modShellErrorTitle'));
    },
  });

  const txns = transactionsQuery.data || [];
  const freshAnalyzer = sharedCollectionHardwareOrchestrator.getFreshAnalyzerFrame(
    HARDWARE_READING_MAX_AGE_MS
  );
  const displayAnalyzerFrame = freshAnalyzer || hwSnapshot.latestDiagnosticPreview?.frame || null;
  const displayAnalyzerIsTrusted = Boolean(freshAnalyzer);
  const displayAnalyzerSuitability = displayAnalyzerFrame
    ? evaluateEkomilkMilkCollectionSuitability(displayAnalyzerFrame)
    : null;
  const bleConnected = hwSnapshot.esp32.connectionState === 'CONNECTED';
  const nusServiceLower = ESP32_NORDIC_UART_PROFILE.serviceUuid.toLowerCase();

  // Automatically populate live verified, fresh, biologically suitable analyzer readings
  // without requiring a manual "Use Analyzer Reading" button click.
  // Wait until measurement configuration (`cfg`) is loaded before locking the frame key,
  // otherwise SNF/CLR would be cleared and never filled once config arrives.
  useEffect(() => {
    if (intakeMutation.isPending || !cfg) return;
    const liveAnalyzer = sharedCollectionHardwareOrchestrator.getFreshAnalyzerFrame(
      HARDWARE_READING_MAX_AGE_MS
    );
    if (!liveAnalyzer) return;
    const suitability = evaluateEkomilkMilkCollectionSuitability(liveAnalyzer);
    if (!suitability.suitableForCollection) return;

    const frameKey = `${hwSnapshot.esp32.bridgeDeviceId || 'ANALYZER'}:${liveAnalyzer.receivedAtMs}:${liveAnalyzer.readingSignature}`;
    if (lastAutoAppliedFrameKeyRef.current === frameKey) return;
    lastAutoAppliedFrameKeyRef.current = frameKey;

    const updatedSources: Partial<typeof fieldSources> = {};
    if (liveAnalyzer.channels.fat.status === 'MEASURED' && liveAnalyzer.channels.fat.value !== null) {
      setFatText(String(liveAnalyzer.channels.fat.value));
      updatedSources.fat = 'ANALYZER';
    } else {
      setFatText('');
      updatedSources.fat = 'MANUAL';
    }
    if (cfg?.snfEnabled === true) {
      if (liveAnalyzer.channels.snf.status === 'MEASURED' && liveAnalyzer.channels.snf.value !== null) {
        setSnfText(String(liveAnalyzer.channels.snf.value));
        updatedSources.snf = 'ANALYZER';
      } else {
        setSnfText('');
        updatedSources.snf = 'MANUAL';
      }
    } else {
      setSnfText('');
      updatedSources.snf = 'MANUAL';
    }
    if (cfg?.degreeEnabled === true) {
      if (liveAnalyzer.channels.clr.status === 'MEASURED' && liveAnalyzer.channels.clr.value !== null) {
        setDegreeText(String(liveAnalyzer.channels.clr.value));
        updatedSources.clr = 'ANALYZER';
      } else {
        setDegreeText('');
        updatedSources.clr = 'MANUAL';
      }
    } else {
      setDegreeText('');
      updatedSources.clr = 'MANUAL';
    }
    setFieldSources((prev) => ({ ...prev, ...updatedSources }));
    setAppliedRawProvenance({
      rawFrameText: liveAnalyzer.rawFrameText,
      bridgeDeviceId: hwSnapshot.esp32.bridgeDeviceId,
      firmwareVersion: hwSnapshot.esp32.firmwareVersion,
      receivedAtMs: liveAnalyzer.receivedAtMs,
    });
    setMeasurementSource('MACHINE');
    setOverrideReason('');
    setErrorMsg(null);
    invalidatePreviewAndKey();
  }, [
    cfg,
    cfg?.degreeEnabled,
    cfg?.snfEnabled,
    hwSnapshot.esp32.bridgeDeviceId,
    hwSnapshot.esp32.firmwareVersion,
    hwSnapshot.latestAnalyzerFrame,
    intakeMutation.isPending,
  ]);

  const handleManualFieldEdit = (
    field: 'weight' | 'fat' | 'snf' | 'clr',
    setter: (v: string) => void,
    value: string
  ) => {
    setter(value);
    setFieldSources((prev) => ({ ...prev, [field]: 'MANUAL' }));
    if (measurementSource === 'MACHINE') {
      setMeasurementSource('MANUAL_OVERRIDE');
    }
    invalidatePreviewAndKey();
  };

  return (
    <>
      <OfflineSensitiveNoticeBanner />
      <OperationFeedbackBanner
        successMessage={successMsg}
        errorMessage={errorMsg}
        onDismiss={() => {
          setSuccessMsg(null);
          setErrorMsg(null);
        }}
      />

      {shiftTransitionNotice ? (
        <ClayCard variant="inset" style={s.sectionCard}>
          <View style={s.rowBetween}>
            <Text style={s.rowMeta}>{shiftTransitionNotice}</Text>
            <ClayButton
              title={t('opsCancelBtn')}
              variant="outline"
              size="sm"
              onPress={() => setShiftTransitionNotice(null)}
            />
          </View>
        </ClayCard>
      ) : null}

      {/* 1. Milk Intake Workflow (Active Shift Status & Hardware details moved to Profile → Configuration) */}
      {canIntake ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <View style={s.rowBetween}>
            <Text style={s.sectionTitle}>{t('opsMilkIntakeFormTitle')}</Text>
            <ClayBadge
              label={
                isCenterContextInvalid
                  ? `CENTER CONFLICT · ${effectiveUnit}`
                  : isConfigError || isChartsError
                  ? `CONFIG ERROR · ${effectiveUnit}`
                  : isConfigLoading || isChartsLoading
                  ? `LOADING · ${effectiveUnit}`
                  : activeChartAxesModeForCategory
                  ? `${milkCategory} · ${activeChartAxesModeForCategory} · v${displayedChartVersion ?? '—'} · ${effectiveUnit}`
                  : `${milkCategory} · NO ACTIVE CHART · ${effectiveUnit}`
              }
              variant={
                isConfigReady &&
                !isChartsLoading &&
                !isChartsError &&
                (activePreviewResult || categoryRequirements?.hasActiveChart) &&
                categoryRequirements?.compatibility.isCompatible
                  ? 'sage'
                  : 'brass'
              }
            />
          </View>

          {isCenterContextInvalid ? (
            <View style={s.previewBox}>
              <Text style={s.subTitle}>Center Context Conflict</Text>
              <Text style={s.rowMeta}>
                {operationalCenterResolution.reason} Collection is blocked until center context is resolved.
              </Text>
            </View>
          ) : isConfigError || isChartsError ? (
            <View style={s.previewBox}>
              <Text style={s.subTitle}>Unable to Load Measurement Config or Rate Charts</Text>
              <Text style={s.rowMeta}>
                {(measurementConfigQuery.error as Error | null)?.message ||
                  (activeRateChartsQuery.error as Error | null)?.message ||
                  'Collection is blocked until active configuration and category rate chart metadata load safely.'}
              </Text>
              <View style={s.actionRow}>
                <ClayButton
                  title={t('modShellRetryBtn')}
                  variant="outline"
                  size="sm"
                  onPress={() => {
                    void measurementConfigQuery.refetch();
                    void activeRateChartsQuery.refetch();
                  }}
                />
              </View>
            </View>
          ) : isConfigLoading || isChartsLoading ? (
            <View style={s.previewBox}>
              <Text style={s.rowMeta}>
                Loading dairy measurement settings and active approved {milkCategory} rate chart...
              </Text>
            </View>
          ) : (
            <View style={s.previewBox}>
              <View style={s.rowBetween}>
                <Text style={s.subTitle}>
                  Active Chart ({milkCategory}):{' '}
                  {activeChartAxesModeForCategory && (activePreviewResult || categoryRequirements?.hasActiveChart)
                    ? `${activeChartForCategory?.name || milkCategory} · ${activeChartAxesModeForCategory}`
                    : chartSelection.availabilityState}
                </Text>
                <ClayBadge
                  label={
                    activeChartAxesModeForCategory && (activePreviewResult || categoryRequirements?.hasActiveChart)
                      ? `v${displayedChartVersion ?? 1} · ${
                          activeChartScope === 'CENTER_SPECIFIC' ? 'CENTER' : 'ORG'
                        }`
                      : categoryRequirements?.chartStatus || 'MISSING'
                  }
                  variant={
                    (activePreviewResult || categoryRequirements?.hasActiveChart) &&
                    categoryRequirements?.compatibility.isCompatible
                      ? 'forest'
                      : 'error'
                  }
                />
              </View>
              <Text style={s.rowMeta}>
                {`Global Capture (v${cfg!.versionNumber ?? 1} · ${
                  cfg!.centerId ? 'Center' : 'Org'
                }): FAT On (Always Required)${
                  cfg!.snfEnabled === true
                    ? ` · SNF On${cfg!.snfRequired ? ' (Global Req)' : ''}`
                    : ''
                }${
                  cfg!.degreeEnabled === true
                    ? ` · Degree (CLR) On${cfg!.degreeRequired ? ' (Global Req)' : ''}`
                    : ''
                }`}
              </Text>
              <Text style={s.rowMeta}>
                Operational Center: {operationalCenterId || 'ORG_WIDE'} · Scope:{' '}
                {cfg!.configScope === 'CENTER_SPECIFIC' ? 'CENTER_SPECIFIC' : 'ORGANIZATION_WIDE'}
                {categoryRequirements
                  ? ` · Fat: ${getRequirementBadgeText(categoryRequirements.fatMode)}${
                      cfg!.snfEnabled === true
                        ? ` · SNF: ${getRequirementBadgeText(categoryRequirements.snfMode)}`
                        : ''
                    }${
                      cfg!.degreeEnabled === true
                        ? ` · Degree (CLR): ${getRequirementBadgeText(categoryRequirements.degreeMode)}`
                        : ''
                    }`
                  : ''}
              </Text>
              {(measurementConfigQuery.isRefetchError || activeRateChartsQuery.isRefetchError) && !isOffline ? (
                <Text style={s.rowMeta}>
                  Stale cache notice: Last refresh failed. Verify live rules or retry before submitting.
                </Text>
              ) : null}
              {gates.canQueryRateCharts &&
              categoryRequirements?.isCollectionBlocked &&
              categoryRequirements.blockReason ? (
                <Text style={s.rowMeta}>Blocked: {categoryRequirements.blockReason}</Text>
              ) : null}
            </View>
          )}

          {gates.canQueryActiveSession &&
          !activeSessionQuery.isLoading &&
          !activeSessionQuery.isError &&
          activeData &&
          !activeData.isCollectionOpen ? (
            <View style={s.previewBox}>
              <Text style={s.subTitle}>Collection Closed Outside Shift Hours</Text>
              <Text style={s.rowMeta}>
                {activeData.nextWindowLabel ||
                  'Shifts open and close automatically according to the dairy schedule.'}
              </Text>
            </View>
          ) : null}

          <View style={s.fieldRow}>
            {canSearchFarmers ? (
              <View style={s.fieldHalf}>
                <ClayInput
                  label={t('opsFarmerNameLabel')}
                  value={farmerSearchText}
                  onChangeText={setFarmerSearchText}
                  placeholder={t('modFarmersSearchPlaceholder')}
                  editable={!intakeMutation.isPending}
                />
              </View>
            ) : null}
            {canLookupRfid ? (
              <View style={s.fieldHalf}>
                <ClayInput
                  label={t('opsMilkRfidUidLabel')}
                  value={rfidUid}
                  onChangeText={setRfidUid}
                  placeholder="RFID94A2B8"
                  editable={!intakeMutation.isPending}
                />
              </View>
            ) : null}
          </View>

          {canLookupRfid && rfidUid.trim().length > 0 ? (
            <ClayButton
              title={t('opsMilkLookupRfidBtn')}
              variant="outline"
              size="sm"
              disabled={isOffline || rfidLookupMutation.isPending || intakeMutation.isPending}
              onPress={() => rfidLookupMutation.mutate()}
            />
          ) : null}

          {(farmerPickerQuery.data || []).map((f) => {
            const approved = f.status === 'ACTIVE' || f.status === 'APPROVED';
            return (
              <Pressable
                key={f.id}
                disabled={intakeMutation.isPending}
                onPress={() => {
                  if (!approved) {
                    setErrorMsg(`Farmer ${f.fullName} is ${f.status} and cannot submit milk.`);
                    return;
                  }
                  if (
                    operationalCenterId &&
                    f.centerId &&
                    f.centerId.toLowerCase() !== operationalCenterId.toLowerCase()
                  ) {
                    setErrorMsg('Farmer belongs to a different collection center.');
                    return;
                  }
                  resetActiveAttempt({ clearFarmer: false });
                  setSelectedFarmer({
                    id: f.id,
                    fullName: f.fullName,
                    farmerCode: f.farmerCode,
                    centerId: f.centerId,
                    status: f.status,
                    identMethod: 'MANUAL_SEARCH',
                  });
                  setFarmerSearchText('');
                  setErrorMsg(null);
                }}
                style={[s.listRow, selectedFarmer?.id === f.id && s.listRowSelected]}
              >
                <View style={s.listRowMain}>
                  <Text style={s.rowTitle}>
                    {f.fullName} ({f.farmerCode})
                  </Text>
                  <Text style={s.rowMeta}>{f.centerName || 'Authorized center'}</Text>
                </View>
                <ClayBadge label={f.status} variant={approved ? 'sage' : 'brass'} />
              </Pressable>
            );
          })}

          {selectedFarmer ? (
            <View style={s.previewBox}>
              <View style={s.rowBetween}>
                <Text style={s.previewText}>
                  {t('opsSelectFarmerLabel')}: {selectedFarmer.fullName} ({selectedFarmer.farmerCode})
                </Text>
                <ClayBadge label={selectedFarmer.identMethod} variant="forest" />
              </View>
              <View style={s.actionRow}>
                <ClayButton
                  title="Clear Attempt"
                  variant="outline"
                  size="sm"
                  disabled={intakeMutation.isPending}
                  onPress={() => resetActiveAttempt({ clearFarmer: true })}
                />
              </View>
            </View>
          ) : null}

          <Text style={s.rowMeta}>{t('opsMilkCategoryLabel')}</Text>
          <View style={s.chipRow}>
            {(['COW', 'BUFFALO'] as const).map((cat) => (
              <Pressable
                key={cat}
                disabled={intakeMutation.isPending}
                onPress={() => {
                  setMilkCategory(cat);
                  setErrorMsg(null);
                  invalidatePreviewAndKey();
                }}
                style={[s.pill, milkCategory === cat && s.pillActive]}
              >
                <Text style={[s.pillText, milkCategory === cat && s.pillTextActive]}>
                  {cat === 'COW' ? t('opsMilkCategoryCow') : t('opsMilkCategoryBuffalo')}
                </Text>
              </Pressable>
            ))}
          </View>

          {/* EKOMILK KAM98-2A Bluetooth BLE Analyzer Control & Live Reading */}
          <View style={s.previewBox}>
            <View style={s.rowBetween}>
              <Text style={s.subTitle}>EKOMILK KAM98-2A (BLE)</Text>
              <ClayBadge
                label={hwSnapshot.esp32.connectionState}
                variant={
                  bleConnected
                    ? 'success'
                    : hwSnapshot.esp32.connectionState === 'REVOKED' ||
                        hwSnapshot.esp32.connectionState === 'ERROR'
                      ? 'error'
                      : 'brass'
                }
              />
            </View>
            <Text style={s.rowMeta}>
              Trust: {hwSnapshot.esp32.trustStatus}
              {' · '}Notify: {hwSnapshot.esp32.notificationsSubscribed ? 'Subscribed' : 'Off'}
              {hwSnapshot.esp32.firmwareVersion
                ? ` · FW: ${hwSnapshot.esp32.firmwareVersion}`
                : ''}
              {hwSnapshot.esp32.rssiDbm !== null
                ? ` · Signal: ${hwSnapshot.esp32.rssiDbm} dBm`
                : ''}
            </Text>
            <Text style={s.rowMeta}>
              RX OK: {hwSnapshot.esp32.acceptedPackets} · Frames:{' '}
              {hwSnapshot.esp32.analyzerFramesReceived} · Seq:{' '}
              {hwSnapshot.esp32.lastAcceptedSequence >= 0
                ? hwSnapshot.esp32.lastAcceptedSequence
                : '—'}{' '}
              · Rej: {hwSnapshot.esp32.rejectedPackets} · CRC Err:{' '}
              {hwSnapshot.esp32.crcFailureCount}
            </Text>
            {hwSnapshot.esp32.lastHeartbeatAtMs || hwSnapshot.esp32.lastAnalyzerFrameAtMs ? (
              <Text style={s.rowMeta}>
                Last HB:{' '}
                {hwSnapshot.esp32.lastHeartbeatAtMs
                  ? formatShortTime(new Date(hwSnapshot.esp32.lastHeartbeatAtMs).toISOString())
                  : '—'}
                {' · '}Last Frame:{' '}
                {hwSnapshot.esp32.lastAnalyzerFrameAtMs
                  ? formatShortTime(new Date(hwSnapshot.esp32.lastAnalyzerFrameAtMs).toISOString())
                  : '—'}
              </Text>
            ) : null}
            {hwSnapshot.activeBleDeviceName ? (
              <Text style={s.rowMeta}>
                Device: {hwSnapshot.activeBleDeviceName}
                {hwSnapshot.esp32.bridgeDeviceId
                  ? ` (${hwSnapshot.esp32.bridgeDeviceId})`
                  : ''}
              </Text>
            ) : null}
            {!hwSnapshot.capabilities.nativeTransportLinked ? (
              <Text style={s.rowMeta}>
                Native Android BLE module not linked in this runtime. Build/install the DFarm Android dev client to pair ESP32 BLE.
              </Text>
            ) : null}
            {hwSnapshot.bleError ? (
              <Text style={s.rowMeta}>Status / Error: {hwSnapshot.bleError}</Text>
            ) : null}
            {hwSnapshot.esp32.trustStatus === 'UNREGISTERED_DEVICE' ? (
              <View style={s.actionRow}>
                <Text style={s.rowMeta}>
                  Diagnostic preview only. Bridge ID{' '}
                  {hwSnapshot.latestDiagnosticPreview?.bridgeDeviceId ||
                    hwSnapshot.esp32.bridgeDeviceId ||
                    '(from ESP32 Serial Monitor)'}{' '}
                  must be registered for this dairy center before applying readings.
                </Text>
                {canManageDevices &&
                operationalCenterId &&
                (hwSnapshot.latestDiagnosticPreview?.bridgeDeviceId ||
                  hwSnapshot.esp32.bridgeDeviceId) ? (
                  <ClayButton
                    title={
                      registerBridgeMutation.isPending
                        ? 'Registering...'
                        : 'Register This ESP32'
                    }
                    variant="primary"
                    size="sm"
                    disabled={isOffline || registerBridgeMutation.isPending}
                    loading={registerBridgeMutation.isPending}
                    onPress={() =>
                      registerBridgeMutation.mutate({
                        bridgeDeviceId:
                          hwSnapshot.latestDiagnosticPreview?.bridgeDeviceId ||
                          hwSnapshot.esp32.bridgeDeviceId ||
                          '',
                        firmwareVersion:
                          hwSnapshot.latestDiagnosticPreview?.firmwareVersion ||
                          hwSnapshot.esp32.firmwareVersion,
                      })
                    }
                  />
                ) : (
                  <Text style={s.rowMeta}>
                    Ask a Dairy Admin or Center Manager to register it via Devices &amp; Hardware.
                  </Text>
                )}
              </View>
            ) : null}

            <View style={s.actionRow}>
              {bleConnected ? (
                <ClayButton
                  title="Disconnect Analyzer"
                  variant="outline"
                  size="sm"
                  onPress={() => void handleDisconnectEkomilkBle()}
                />
              ) : (
                <>
                  <ClayButton
                    title={
                      hwSnapshot.isScanningBle
                        ? 'Scanning BLE...'
                        : hwSnapshot.isConnectingBle
                          ? 'Connecting...'
                          : 'Connect Milk Analyzer'
                    }
                    variant="secondary"
                    size="sm"
                    disabled={
                      !hwSnapshot.capabilities.nativeTransportLinked ||
                      hwSnapshot.isScanningBle ||
                      hwSnapshot.isConnectingBle
                    }
                    onPress={() => void handleScanEkomilkBle()}
                  />
                  {hwSnapshot.canReconnectBle ? (
                    <ClayButton
                      title="Reconnect"
                      variant="outline"
                      size="sm"
                      disabled={
                        !hwSnapshot.capabilities.nativeTransportLinked ||
                        hwSnapshot.isScanningBle ||
                        hwSnapshot.isConnectingBle
                      }
                      onPress={() => void handleReconnectEkomilkBle()}
                    />
                  ) : null}
                </>
              )}
              {hwSnapshot.lastRejectedAnalyzerFrame ? (
                <Text style={s.rowMeta}>
                  Last rejected frame: {hwSnapshot.lastRejectedAnalyzerFrame.reasonCode}
                </Text>
              ) : null}
            </View>

            {showBlePicker && !bleConnected ? (
              <View style={s.fieldRow}>
                {hwSnapshot.discoveredBridges.length === 0 ? (
                  <Text style={s.rowMeta}>
                    {hwSnapshot.isScanningBle
                      ? 'Searching for DDFarm-EKOMILK (Nordic UART BLE)...'
                      : 'No BLE devices discovered. Ensure ESP32 BLE firmware is powered and Bluetooth permissions are granted.'}
                  </Text>
                ) : (
                  hwSnapshot.discoveredBridges.map((dev) => {
                    const isNus = dev.serviceUuids.includes(nusServiceLower);
                    return (
                      <Pressable
                        key={dev.deviceId}
                        disabled={hwSnapshot.isConnectingBle}
                        onPress={() => void handleConnectEkomilkBle(dev.deviceId, dev.name)}
                        style={s.listRow}
                      >
                        <View style={s.listRowMain}>
                          <Text style={s.rowTitle}>
                            {dev.name || 'Unnamed BLE'} ({dev.deviceId})
                          </Text>
                          <Text style={s.rowMeta}>
                            {isNus ? 'Nordic UART Service' : 'BLE Device'}
                            {dev.rssiDbm !== null ? ` · ${dev.rssiDbm} dBm` : ''}
                          </Text>
                        </View>
                        <ClayBadge
                          label={isNus ? 'NUS BLE' : 'Select'}
                          variant={isNus ? 'forest' : 'neutral'}
                        />
                      </Pressable>
                    );
                  })
                )}
              </View>
            ) : null}

            {displayAnalyzerFrame ? (
              <View style={s.previewBox}>
                <View style={s.rowBetween}>
                  <Text style={s.previewText}>
                    {displayAnalyzerIsTrusted
                      ? 'Live Reading (MACHINE)'
                      : 'Read-Only Preview (UNREGISTERED)'}
                  </Text>
                  <ClayBadge
                    label={
                      displayAnalyzerFrame.isStable ? 'STABLE' : 'UNCONFIRMED'
                    }
                    variant={
                      displayAnalyzerFrame.isStable && displayAnalyzerIsTrusted
                        ? 'success'
                        : 'brass'
                    }
                  />
                </View>
                <Text style={s.rowMeta}>
                  FAT:{' '}
                  {displayAnalyzerFrame.channels.fat.rawToken ??
                    t('modHwAnalyzerUnavailableValue')}
                  %
                  {cfg?.snfEnabled === true
                    ? ` · SNF: ${
                        displayAnalyzerFrame.channels.snf.rawToken ??
                        t('modHwAnalyzerUnavailableValue')
                      }%`
                    : ''}
                  {cfg?.degreeEnabled === true
                    ? ` · CLR: ${
                        displayAnalyzerFrame.channels.clr.rawToken ??
                        t('modHwAnalyzerUnavailableValue')
                      }`
                    : ''}
                </Text>
                <Text style={s.rowMeta}>
                  Water (read-only):{' '}
                  {displayAnalyzerFrame.channels.addedWater.rawToken ??
                    t('modHwAnalyzerUnavailableValue')}
                  % · Protein (read-only):{' '}
                  {displayAnalyzerFrame.channels.protein.rawToken ??
                    t('modHwAnalyzerUnavailableValue')}
                  %
                </Text>
                <Text style={s.rowMeta}>
                  Time: {formatShortTime(new Date(displayAnalyzerFrame.receivedAtMs).toISOString())}
                  {' · '}Raw: {displayAnalyzerFrame.rawFrameText}
                </Text>
                {displayAnalyzerSuitability &&
                !displayAnalyzerSuitability.suitableForCollection ? (
                  <Text style={s.rowMeta}>
                    Diagnostic only (blocked for milk collection):{' '}
                    {displayAnalyzerSuitability.reasons.join(' ')}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>

          <View style={s.rowBetween}>
            <ClayBadge
              label={`Source: ${measurementSource}`}
              variant={measurementSource === 'MACHINE' ? 'success' : measurementSource === 'MANUAL_OVERRIDE' ? 'brass' : 'neutral'}
            />
          </View>
          {appliedRawProvenance ? (
            <Text style={s.rowMeta}>
              Applied provenance: {appliedRawProvenance.bridgeDeviceId || 'ESP32 BLE'} · Raw{' '}
              {appliedRawProvenance.rawFrameText} ·{' '}
              {formatShortTime(new Date(appliedRawProvenance.receivedAtMs).toISOString())}
            </Text>
          ) : null}

          {isConfigReady && categoryRequirements ? (
            <View style={s.fieldRow}>
              <View style={s.fieldHalf}>
                <ClayInput
                  label={effectiveUnit === 'KG' ? 'Quantity (kg)' : t('opsMilkQuantityLitersLabel')}
                  value={qtyText}
                  onChangeText={(v) => handleManualFieldEdit('weight', setQtyText, v)}
                  keyboardType="decimal-pad"
                  placeholder="0.00"
                  editable={!intakeMutation.isPending}
                />
              </View>
              <View style={s.fieldHalf}>
                <ClayInput
                  label={`${t('opsMilkFatLabel')} *`}
                  value={fatText}
                  onChangeText={(v) => handleManualFieldEdit('fat', setFatText, v)}
                  keyboardType="decimal-pad"
                  placeholder="4.2"
                  editable={!intakeMutation.isPending}
                />
              </View>
              {cfg!.snfEnabled === true ? (
                <View style={s.fieldHalf}>
                  <ClayInput
                    label={`${t('opsMilkSnfLabel')}${getRequirementInputSuffix(
                      categoryRequirements.snfMode
                    )}`}
                    value={snfText}
                    onChangeText={(v) => handleManualFieldEdit('snf', setSnfText, v)}
                    keyboardType="decimal-pad"
                    placeholder="8.5"
                    editable={!intakeMutation.isPending}
                  />
                </View>
              ) : null}
              {cfg!.degreeEnabled === true ? (
                <View style={s.fieldHalf}>
                  <ClayInput
                    label={`${t('opsMilkDegreeLabel')} (CLR)${getRequirementInputSuffix(
                      categoryRequirements.degreeMode
                    )}`}
                    value={degreeText}
                    onChangeText={(v) => handleManualFieldEdit('clr', setDegreeText, v)}
                    keyboardType="decimal-pad"
                    placeholder="28.0"
                    editable={!intakeMutation.isPending}
                  />
                  <Text style={s.rowMeta}>Unit: CLR · Lactometer Degrees</Text>
                </View>
              ) : null}
            </View>
          ) : null}

          {measurementSource === 'MANUAL_OVERRIDE' ? (
            <ClayInput
              label="Manual Override Audit Reason *"
              value={overrideReason}
              onChangeText={setOverrideReason}
              placeholder="e.g. Analyzer display verified manually"
              editable={!intakeMutation.isPending}
            />
          ) : null}

          {isOffline ? (
            <View style={s.previewBox}>
              <Text style={s.rowMeta}>
                Offline mode: Live server rate will be calculated automatically when this record syncs to the server.
              </Text>
            </View>
          ) : isAutoCalculatingRate ? (
            <View style={s.previewBox}>
              <Text style={s.rowMeta}>Calculating live server rate...</Text>
            </View>
          ) : activePreviewResult ? (
            <View style={s.previewBox}>
              <Text style={s.previewText}>
                {t('opsMilkPreviewBox', {
                  rate: formatLocalizedRatePerUnit(activePreviewResult.ratePerLiter, effectiveUnit, locale),
                  total: formatLocalizedCurrency(activePreviewResult.totalAmount, locale, { decimals: 2 }),
                })}
              </Text>
              <Text style={s.rowMeta}>
                Chart v{activePreviewResult.rateChartVersion ?? '—'} · Axes: {activePreviewResult.axesMode || '—'}
                {activePreviewResult.calculationRule ? ` · ${activePreviewResult.calculationRule}` : ''}
              </Text>
            </View>
          ) : autoRateError && !(gates.canQueryRateCharts && categoryRequirements?.isCollectionBlocked) ? (
            <View style={s.previewBox}>
              <Text style={s.rowMeta}>{autoRateError}</Text>
            </View>
          ) : null}

          <View style={s.actionRow}>
            <ClayButton
              title={
                intakeMutation.isPending
                  ? t('opsProcessingLabel')
                  : t('opsMilkSubmitIntakeBtn')
              }
              variant="primary"
              size="md"
              disabled={
                isOffline ||
                !selectedFarmer ||
                !activeData?.isCollectionOpen ||
                isCenterContextInvalid ||
                !isConfigReady ||
                isChartsLoading ||
                isChartsError ||
                (gates.canQueryRateCharts && Boolean(categoryRequirements?.isCollectionBlocked)) ||
                intakeMutation.isPending
              }
              loading={intakeMutation.isPending}
              onPress={() => intakeMutation.mutate()}
            />
          </View>
        </ClayCard>
      ) : null}

      {/* 2. Last Committed Receipt (shown only after intake submission; Analyzer/Scale/Printer details moved to Configuration) */}
      {lastCommittedReceipt ? (
        <ClayCard variant="inset" style={s.sectionCard}>
          <View style={s.previewBox}>
            <View style={s.rowBetween}>
              <Text style={s.subTitle}>Receipt #{lastCommittedReceipt.receiptNumber}</Text>
              <ClayBadge label={lastCommittedReceipt.syncStatus || 'SERVER_RECORDED'} variant="success" />
            </View>
            <Text style={s.rowMeta}>
              {lastCommittedReceipt.dairyName} · {lastCommittedReceipt.centerName}
            </Text>
            <Text style={s.rowMeta}>
              {lastCommittedReceipt.farmerName} ({lastCommittedReceipt.farmerCode}) ·{' '}
              {lastCommittedReceipt.milkType} · {lastCommittedReceipt.shift}
            </Text>
            <Text style={s.rowMeta}>
              Qty: {lastCommittedReceipt.quantity} {lastCommittedReceipt.measurementUnit} · FAT {lastCommittedReceipt.fatPercentage}%
              {lastCommittedReceipt.snfPercentage !== null ? ` · SNF ${lastCommittedReceipt.snfPercentage}%` : ''}
              {lastCommittedReceipt.degreeClr !== null ? ` · CLR ${lastCommittedReceipt.degreeClr}` : ''}
            </Text>
            <Text style={s.previewText}>
              Rate: {formatLocalizedRatePerUnit(lastCommittedReceipt.ratePerUnit, lastCommittedReceipt.measurementUnit, locale)} · Total:{' '}
              {formatLocalizedCurrency(lastCommittedReceipt.totalAmount, locale, { decimals: 2 })}
            </Text>
            <Text style={s.rowMeta}>
              Chart v{lastCommittedReceipt.rateChartVersion ?? '—'} · Axes: {lastCommittedReceipt.axesMode ?? '—'} · Source: {lastCommittedReceipt.measurementSource || 'MANUAL'} · Time: {formatShortTime(lastCommittedReceipt.collectedAtIso)}
            </Text>
            {lastCommittedReceipt.overrideReason ? (
              <Text style={s.rowMeta}>Override Reason: {lastCommittedReceipt.overrideReason}</Text>
            ) : null}
            <ClayButton
              title={
                receiptPrintedOnce
                  ? t('modHwReprintReceiptBtn')
                  : t('modHwPrintReceiptBtn')
              }
              onPress={() => printReceiptMutation.mutate(lastCommittedReceipt)}
              variant="secondary"
              size="sm"
              disabled={printReceiptMutation.isPending}
            />
            {receiptPrintNote ? <Text style={s.rowMeta}>{receiptPrintNote}</Text> : null}
          </View>
        </ClayCard>
      ) : null}

      {/* 4. Recent Entries & Adjustments */}
      <ClayCard variant="raised" style={s.sectionCard}>
        <View style={s.rowBetween}>
          <Text style={s.sectionTitle}>{t('modMilkRecentEntriesTitle')}</Text>
          <ClayBadge label={t('modShellScopeCenterBound')} variant="sage" />
        </View>
        <Text style={s.hintBody}>{t('modMilkUnitGuardNote')}</Text>
        {!gates.canQueryRecentTransactions ? (
          <Text style={s.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
        ) : transactionsQuery.isLoading ? (
          LoadingView
        ) : transactionsQuery.isError ? (
          ErrorView(() => void transactionsQuery.refetch())
        ) : txns.length === 0 ? (
          <Text style={s.mutedBody}>{t('modMilkNoRecentEntries')}</Text>
        ) : (
          txns.map((item) => (
            <Pressable
              key={item.id}
              onPress={() => {
                if (canAdjust) {
                  setAdjustTxn(item);
                  setAdjustWeightText(item.quantity !== null ? String(item.quantity) : '');
                }
              }}
              style={[s.listRow, adjustTxn?.id === item.id && s.listRowSelected]}
            >
              <View style={s.listRowMain}>
                <Text style={s.rowTitle}>
                  {item.customerName} ({item.farmerCode})
                </Text>
                <Text style={s.rowMeta}>
                  {item.milkCategory} · {item.shiftType}
                  {item.fat !== null ? ` · FAT ${formatLocalizedPercent(item.fat, locale)}` : ''}
                  {item.snf !== null ? ` · SNF ${formatLocalizedPercent(item.snf, locale)}` : ''}
                  {item.clrDensity != null ? ` · CLR ${item.clrDensity}` : ''}
                </Text>
              </View>
              <Text style={s.rowAmount}>{formatTransactionRowQuantity(item)}</Text>
            </Pressable>
          ))
        )}

        {canAdjust && adjustTxn ? (
          <View style={s.previewBox}>
            <Text style={s.subTitle}>
              {t('opsMilkAdjustTitle')} · {adjustTxn.customerName}
            </Text>
            <View style={s.fieldRow}>
              <View style={s.fieldHalf}>
                <ClayInput
                  label={t('opsMilkNewWeightLabel')}
                  value={adjustWeightText}
                  onChangeText={setAdjustWeightText}
                  keyboardType="decimal-pad"
                />
              </View>
              <View style={s.fieldHalf}>
                <ClayInput
                  label={t('opsReasonLabel')}
                  value={adjustReason}
                  onChangeText={setAdjustReason}
                />
              </View>
            </View>
            <View style={s.actionRow}>
              <ClayButton
                title={t('opsMilkAdjustBtn')}
                variant="secondary"
                size="sm"
                disabled={isOffline || adjustMutation.isPending}
                onPress={() => adjustMutation.mutate()}
              />
              <ClayButton
                title={t('opsCancelBtn')}
                variant="outline"
                size="sm"
                onPress={() => setAdjustTxn(null)}
              />
            </View>
          </View>
        ) : null}
      </ClayCard>
    </>
  );
};
