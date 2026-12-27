import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  resolveCategoryMeasurementRequirements,
  selectActiveRateChartForCategory,
  validateMeasurementInputsAgainstConfig,
  type DairyMeasurementConfigDTO,
  type PricingAxesMode,
} from '../../../../../packages/shared-types/src/measurement';
import { ClayBadge, ClayButton, ClayCard, ClayInput } from '../../design-system';
import {
  OfflineSensitiveNoticeBanner,
  OperationFeedbackBanner,
  useBusinessOnlineStatus,
} from '../BusinessOperationFeedback';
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
const noopFocusEffect = (_effect: () => void) => {};
const useSafeFocusEffect =
  typeof useFocusEffect === 'function' ? useFocusEffect : noopFocusEffect;

function formatShortTime(iso?: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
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

  // Authoritative realtime subscription for SESSION_OPENED / SESSION_CLOSED / COLLECTION_* events.
  // Never closes a server session locally.
  useStaffRealtimeSync({
    enabled: Boolean(session?.token && gates.moduleAllowed && !isOffline),
    centerId: gates.dataScope.verifiedCenterId,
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
  const prevScopeRef = useRef<string>(`${session?.dairyId || ''}|${gates.dataScope.verifiedCenterId || ''}`);
  const lastAutoAppliedFrameKeyRef = useRef<string | null>(null);

  // Subscribe to live ESP32 BLE / EKOMILK hardware updates with strict cleanup.
  useEffect(() => {
    const syncSnap = () => setHwSnapshot(sharedCollectionHardwareOrchestrator.getDiagnosticsSnapshot());
    syncSnap();
    return sharedCollectionHardwareOrchestrator.subscribe(syncSnap);
  }, []);

  // Keep orchestrator tenant/center scope aligned and never carry readings across centers/dairies.
  const registeredDevicesQuery = useQuery({
    queryKey: ['phase9-registered-devices', session?.dairyId, gates.dataScope.verifiedCenterId],
    enabled: Boolean(session?.token && session?.dairyId && gates.moduleAllowed && !isOffline),
    staleTime: 30_000,
    retry: false,
    queryFn: () =>
      dairyBusinessService
        .listRegisteredKioskDevices(gates.dataScope.verifiedCenterId)
        .catch(() => []),
  });

  useEffect(() => {
    const nextScope = `${session?.dairyId || ''}|${gates.dataScope.verifiedCenterId || ''}`;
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
      centerId: gates.dataScope.verifiedCenterId || null,
      ...(registeredDevicesQuery.data ? { registeredBridges } : {}),
    });
    if (prevScopeRef.current !== nextScope) {
      prevScopeRef.current = nextScope;
      lastAutoAppliedFrameKeyRef.current = null;
      setAppliedRawProvenance(null);
      setSelectedFarmer(null);
      setQtyText('');
      setFatText('');
      setSnfText('');
      setDegreeText('');
      setMeasurementSource('MANUAL');
      setOverrideReason('');
      setPreviewResult(null);
    }
  }, [session?.dairyId, gates.dataScope.verifiedCenterId, registeredDevicesQuery.data]);

  // Refresh authoritative session state on screen focus
  useSafeFocusEffect(
    useCallback(() => {
      if (gates.canQueryActiveSession && !isOffline) {
        void activeSessionQuery.refetch();
      }
      if (gates.canQueryRecentTransactions && !isOffline) {
        void transactionsQuery.refetch();
      }
    }, [gates.canQueryActiveSession, gates.canQueryRecentTransactions, isOffline, activeSessionQuery, transactionsQuery])
  );

  // Refresh when returning from background to foreground
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && gates.canQueryActiveSession && !isOffline) {
        void activeSessionQuery.refetch();
      }
    });
    return () => sub.remove();
  }, [gates.canQueryActiveSession, isOffline, activeSessionQuery]);

  // Refresh immediately when connectivity is restored
  useEffect(() => {
    const wasOffline = prevIsOfflineRef.current;
    prevIsOfflineRef.current = isOffline;
    if (wasOffline && !isOffline && gates.canQueryActiveSession) {
      void activeSessionQuery.refetch();
      if (gates.canQueryRecentTransactions) {
        void transactionsQuery.refetch();
      }
    }
  }, [isOffline, gates.canQueryActiveSession, gates.canQueryRecentTransactions, activeSessionQuery, transactionsQuery]);

  // Surface auto-close / auto-transition feedback from backend payload or SSE
  const activeData = activeSessionQuery.data;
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

  // Bounded refresh timer aligned to next scheduled window start (never closes sessions locally)
  useEffect(() => {
    if (!gates.canQueryActiveSession || isOffline || !activeData?.nextWindowStartIso) return;
    const targetMs = Date.parse(activeData.nextWindowStartIso);
    if (!Number.isFinite(targetMs)) return;
    const delayMs = targetMs - Date.now() + 2_000;
    if (delayMs <= 0 || delayMs > 12 * 3600 * 1000) return;
    const timer = setTimeout(() => {
      void activeSessionQuery.refetch();
    }, delayMs);
    return () => clearTimeout(timer);
  }, [activeData?.nextWindowStartIso, gates.canQueryActiveSession, isOffline, activeSessionQuery]);

  const measurementConfigQuery = useQuery({
    queryKey: ['phase6-measurement-config', session?.dairyId, gates.dataScope.verifiedCenterId],
    enabled: Boolean(session?.token && session?.dairyId && gates.moduleAllowed && !isOffline),
    staleTime: 60_000,
    queryFn: () =>
      dairyBusinessService.getDairyMeasurementConfig(
        session!.dairyId!,
        gates.dataScope.verifiedCenterId
      ),
  });

  const activeRateChartsQuery = useQuery({
    queryKey: ['phase6-intake-active-charts', session?.dairyId, gates.dataScope.verifiedCenterId],
    enabled: Boolean(
      session?.token &&
        session?.dairyId &&
        gates.moduleAllowed &&
        gates.canQueryRateCharts &&
        !isOffline
    ),
    staleTime: 60_000,
    queryFn: async () => {
      const res = await dairyBusinessService.listRateChartsWithMeta();
      return Array.isArray(res.charts) ? res.charts : [];
    },
  });

  const farmerPickerQuery = useQuery({
    queryKey: [
      'phase6-intake-farmers',
      session?.dairyId,
      gates.dataScope.verifiedCenterId,
      farmerSearchText,
    ],
    enabled: Boolean(
      canIntake &&
        canSearchFarmers &&
        session?.token &&
        !isOffline &&
        farmerSearchText.trim().length >= 1
    ),
    staleTime: 15_000,
    queryFn: async () => {
      const params: Record<string, string | number> = {
        limit: 8,
        search: farmerSearchText.trim(),
      };
      if (gates.dataScope.verifiedCenterId) {
        params.centerId = gates.dataScope.verifiedCenterId;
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
  const effectiveUnit: 'KG' | 'LITERS' = cfg?.measurementUnit || 'LITERS';
  // Never derive or display cfg.pricingAxesMode as the active category's pricing mode.
  const activePreviewResult =
    previewResult && previewResult.milkCategory === milkCategory ? previewResult : null;

  const chartSelection = useMemo(() => {
    const list = activeRateChartsQuery.data || [];
    return selectActiveRateChartForCategory(list, {
      milkCategory,
      centerId: gates.dataScope.verifiedCenterId || cfg?.centerId || null,
      referenceDate: activeData?.businessDate || undefined,
    });
  }, [
    activeData?.businessDate,
    activeRateChartsQuery.data,
    cfg?.centerId,
    gates.dataScope.verifiedCenterId,
    milkCategory,
  ]);

  const activeChartForCategory = chartSelection.chart;
  const activeChartScope = chartSelection.scopeUsed;

  const categoryRequirements = useMemo(() => {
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
    > = cfg
      ? {
          fatEnabled: true,
          fatRequired: true,
          fatUsedForRate: true,
          snfEnabled: Boolean(cfg.snfEnabled),
          snfRequired: Boolean(cfg.snfEnabled && cfg.snfRequired),
          snfUsedForRate: false,
          degreeEnabled: Boolean(cfg.degreeEnabled),
          degreeRequired: Boolean(cfg.degreeEnabled && cfg.degreeRequired),
          degreeUsedForRate: false,
        }
      : {
          fatEnabled: true,
          fatRequired: true,
          fatUsedForRate: true,
          snfEnabled: true,
          snfRequired: false,
          snfUsedForRate: false,
          degreeEnabled: false,
          degreeRequired: false,
          degreeUsedForRate: false,
        };
    return resolveCategoryMeasurementRequirements({
      config: captureConfig,
      chart: activeChartForCategory,
      milkCategory,
      referenceDate: activeData?.businessDate || undefined,
    });
  }, [activeChartForCategory, activeData?.businessDate, cfg, milkCategory]);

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
    previewAxesMode || categoryRequirements.chartAxesMode || undefined;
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
          gates.dataScope.verifiedCenterId &&
          custCenter &&
          custCenter.toLowerCase() !== gates.dataScope.verifiedCenterId.toLowerCase()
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
    if (gates.canQueryRateCharts && categoryRequirements.isCollectionBlocked) {
      throw new Error(
        categoryRequirements.blockReason ||
          `Cannot record collection for ${milkCategory}: active rate chart or measurement configuration is incompatible or unavailable.`
      );
    }

    const qty = Number.parseFloat(qtyText);
    const fat = fatText.trim() ? Number.parseFloat(fatText) : null;
    const snf =
      cfg?.snfEnabled === false ? null : snfText.trim() ? Number.parseFloat(snfText) : null;
    const degree =
      cfg?.degreeEnabled ? (degreeText.trim() ? Number.parseFloat(degreeText) : null) : null;

    if (cfg) {
      // Validate global capture availability/permissions independently of selected chart pricing axes.
      // Fat is always enabled, required, and used for rate.
      // Global snfUsedForRate / degreeUsedForRate never force pricing axes across both categories.
      const check = validateMeasurementInputsAgainstConfig({
        config: {
          fatEnabled: true,
          fatRequired: true,
          fatUsedForRate: true,
          snfEnabled: Boolean(cfg.snfEnabled),
          snfRequired: Boolean(cfg.snfEnabled && cfg.snfRequired),
          snfUsedForRate: false,
          degreeEnabled: Boolean(cfg.degreeEnabled),
          degreeRequired: Boolean(cfg.degreeEnabled && cfg.degreeRequired),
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
    }

    if (!Number.isFinite(qty) || qty <= 0) throw new Error(t('opsMilkQuantityLitersLabel'));
    if (fat === null || !Number.isFinite(fat) || fat < 1 || fat > 15) {
      throw new Error(t('opsMilkFatLabel'));
    }
    if (snf !== null && (!Number.isFinite(snf) || snf < 4 || snf > 15)) {
      throw new Error(t('opsMilkSnfLabel'));
    }
    if (degree !== null && (!Number.isFinite(degree) || degree < 10 || degree > 50)) {
      throw new Error(t('opsMilkDegreeLabel'));
    }
    return { qty, fat, snf, degree };
  }, [activeChartAxesModeForCategory, cfg, degreeText, fatText, milkCategory, qtyText, snfText, t]);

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
      if (cfg?.snfEnabled !== false) {
        if (freshAnalyzer.channels.snf.status === 'MEASURED' && freshAnalyzer.channels.snf.value !== null) {
          setSnfText(String(freshAnalyzer.channels.snf.value));
          nextFieldSources.snf = 'ANALYZER';
        } else {
          setSnfText('');
          nextFieldSources.snf = 'MANUAL';
        }
      }
      if (cfg?.degreeEnabled) {
        if (freshAnalyzer.channels.clr.status === 'MEASURED' && freshAnalyzer.channels.clr.value !== null) {
          setDegreeText(String(freshAnalyzer.channels.clr.value));
          nextFieldSources.clr = 'ANALYZER';
        } else {
          setDegreeText('');
          nextFieldSources.clr = 'MANUAL';
        }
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

  const registerBridgeMutation = useMutation({
    mutationFn: (params: { bridgeDeviceId: string; firmwareVersion?: string | null }) => {
      if (!gates.dataScope.verifiedCenterId) {
        throw new Error(
          'Select a specific center or register this bridge inside Profile -> Hardware Diagnostics.'
        );
      }
      return dairyBusinessService.registerKioskDevice({
        centerId: gates.dataScope.verifiedCenterId,
        deviceIdentifier: params.bridgeDeviceId,
        deviceType: 'COUNTER_TERMINAL',
        appVersion: params.firmwareVersion || 'dfarm-ekomilk-kam98-ble-1.0.0',
      });
    },
    onSuccess: async (res) => {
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

    if (measurementConfigQuery.isLoading || activeRateChartsQuery.isLoading) {
      cancelInFlight();
      setIsAutoCalculatingRate(false);
      setAutoRateError(null);
      setPreviewResult(null);
      return;
    }

    if (gates.canQueryRateCharts && categoryRequirements.isCollectionBlocked) {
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
            snfPercentage: normalized.snf,
            degreeValue: normalized.degree,
            centerId: gates.dataScope.verifiedCenterId,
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
    activeChartForCategory?.versionId,
    activeChartForCategory?.versionNumber,
    activeRateChartsQuery.isLoading,
    canPreviewRate,
    categoryRequirements.blockReason,
    categoryRequirements.chartAxesMode,
    categoryRequirements.isCollectionBlocked,
    cfg?.degreeEnabled,
    cfg?.degreeRequired,
    cfg?.snfEnabled,
    cfg?.snfRequired,
    cfg?.versionNumber,
    degreeText,
    fatText,
    gates.canQueryRateCharts,
    gates.dataScope.verifiedCenterId,
    isOffline,
    measurementConfigQuery.isLoading,
    milkCategory,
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
        snfSource: snf !== null ? fieldSources.snf : 'MANUAL',
        clrSource: degree !== null ? fieldSources.clr : 'MANUAL',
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
        centerName: session?.centerName || 'Collection Center',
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
  useEffect(() => {
    if (intakeMutation.isPending) return;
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
    if (cfg?.snfEnabled !== false) {
      if (liveAnalyzer.channels.snf.status === 'MEASURED' && liveAnalyzer.channels.snf.value !== null) {
        setSnfText(String(liveAnalyzer.channels.snf.value));
        updatedSources.snf = 'ANALYZER';
      } else {
        setSnfText('');
        updatedSources.snf = 'MANUAL';
      }
    }
    if (cfg?.degreeEnabled) {
      if (liveAnalyzer.channels.clr.status === 'MEASURED' && liveAnalyzer.channels.clr.value !== null) {
        setDegreeText(String(liveAnalyzer.channels.clr.value));
        updatedSources.clr = 'ANALYZER';
      } else {
        setDegreeText('');
        updatedSources.clr = 'MANUAL';
      }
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
                activeChartAxesModeForCategory
                  ? `${milkCategory} · ${activeChartAxesModeForCategory} · v${displayedChartVersion ?? '—'} · ${effectiveUnit}`
                  : measurementConfigQuery.isLoading || activeRateChartsQuery.isLoading
                  ? `LOADING · ${effectiveUnit}`
                  : measurementConfigQuery.isError || activeRateChartsQuery.isError
                  ? `FETCH ERROR · ${effectiveUnit}`
                  : `${milkCategory} · NO ACTIVE CHART · ${effectiveUnit}`
              }
              variant={
                (activePreviewResult || categoryRequirements.hasActiveChart) &&
                categoryRequirements.compatibility.isCompatible
                  ? 'sage'
                  : 'brass'
              }
            />
          </View>

          {measurementConfigQuery.isLoading || activeRateChartsQuery.isLoading ? (
            <View style={s.previewBox}>
              <Text style={s.rowMeta}>
                Loading dairy measurement settings and active approved {milkCategory} rate chart...
              </Text>
            </View>
          ) : measurementConfigQuery.isError || activeRateChartsQuery.isError ? (
            <View style={s.previewBox}>
              <Text style={s.subTitle}>Unable to Load Measurement Config or Rate Charts</Text>
              <Text style={s.rowMeta}>
                Collection is blocked until active configuration and category rate chart metadata load safely.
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
          ) : (
            <View style={s.previewBox}>
              <View style={s.rowBetween}>
                <Text style={s.subTitle}>
                  Active Chart ({milkCategory}):{' '}
                  {activeChartAxesModeForCategory && (activePreviewResult || categoryRequirements.hasActiveChart)
                    ? `${activeChartForCategory?.name || milkCategory} · ${activeChartAxesModeForCategory}`
                    : chartSelection.availabilityState}
                </Text>
                <ClayBadge
                  label={
                    activeChartAxesModeForCategory && (activePreviewResult || categoryRequirements.hasActiveChart)
                      ? `v${displayedChartVersion ?? 1} · ${
                          activeChartScope === 'CENTER_SPECIFIC' ? 'CENTER' : 'ORG'
                        }`
                      : categoryRequirements.chartStatus
                  }
                  variant={
                    (activePreviewResult || categoryRequirements.hasActiveChart) &&
                    categoryRequirements.compatibility.isCompatible
                      ? 'forest'
                      : 'error'
                  }
                />
              </View>
              <Text style={s.rowMeta}>
                {cfg
                  ? `Global Capture (v${cfg.versionNumber ?? 1} · ${cfg.centerId ? 'Center' : 'Org'}): FAT On (Always Required)${
                      cfg.snfEnabled
                        ? ` · SNF On${cfg.snfRequired ? ' (Global Req)' : ''}`
                        : ''
                    }${
                      cfg.degreeEnabled
                        ? ` · Degree (CLR) On${cfg.degreeRequired ? ' (Global Req)' : ''}`
                        : ''
                    }`
                  : 'Global Capture: FAT On (Always Required) · Loading capture settings...'}
              </Text>
              {(measurementConfigQuery.isRefetchError || activeRateChartsQuery.isRefetchError) && !isOffline ? (
                <Text style={s.rowMeta}>
                  Stale cache notice: Last refresh failed. Verify live rules or retry before submitting.
                </Text>
              ) : null}
              {gates.canQueryRateCharts && categoryRequirements.isCollectionBlocked && categoryRequirements.blockReason ? (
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
                    gates.dataScope.verifiedCenterId &&
                    f.centerId &&
                    f.centerId.toLowerCase() !== gates.dataScope.verifiedCenterId.toLowerCase()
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
              {hwSnapshot.esp32.firmwareVersion
                ? ` · FW: ${hwSnapshot.esp32.firmwareVersion}`
                : ''}
              {hwSnapshot.esp32.rssiDbm !== null
                ? ` · Signal: ${hwSnapshot.esp32.rssiDbm} dBm`
                : ''}
            </Text>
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
                gates.dataScope.verifiedCenterId &&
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
                  {cfg?.snfEnabled !== false
                    ? ` · SNF: ${
                        displayAnalyzerFrame.channels.snf.rawToken ??
                        t('modHwAnalyzerUnavailableValue')
                      }%`
                    : ''}
                  {cfg?.degreeEnabled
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
            {cfg?.snfEnabled !== false ? (
              <View style={s.fieldHalf}>
                <ClayInput
                  label={`${t('opsMilkSnfLabel')}${
                    categoryRequirements.snfUsedForRate
                      ? ' * (Required for Rate)'
                      : categoryRequirements.snfRequiredByGlobal
                      ? ' * (Global Required)'
                      : ' (Optional / Info Only)'
                  }`}
                  value={snfText}
                  onChangeText={(v) => handleManualFieldEdit('snf', setSnfText, v)}
                  keyboardType="decimal-pad"
                  placeholder="8.5"
                  editable={!intakeMutation.isPending}
                />
              </View>
            ) : null}
            {cfg?.degreeEnabled ? (
              <View style={s.fieldHalf}>
                <ClayInput
                  label={`${t('opsMilkDegreeLabel')} (CLR)${
                    categoryRequirements.degreeUsedForRate
                      ? ' * (Required for Rate)'
                      : categoryRequirements.degreeRequiredByGlobal
                      ? ' * (Global Required)'
                      : ' (Optional / Info Only)'
                  }`}
                  value={degreeText}
                  onChangeText={(v) => handleManualFieldEdit('clr', setDegreeText, v)}
                  keyboardType="decimal-pad"
                  placeholder="28.0"
                  editable={!intakeMutation.isPending}
                />
              </View>
            ) : null}
          </View>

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
          ) : autoRateError && !(gates.canQueryRateCharts && categoryRequirements.isCollectionBlocked) ? (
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
                measurementConfigQuery.isLoading ||
                activeRateChartsQuery.isLoading ||
                measurementConfigQuery.isError ||
                activeRateChartsQuery.isError ||
                (gates.canQueryRateCharts && categoryRequirements.isCollectionBlocked) ||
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
