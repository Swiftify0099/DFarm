import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { validateMeasurementInputsAgainstConfig } from '../../../../../packages/shared-types/src/measurement';
import { ClayBadge, ClayButton, ClayCard, ClayInput, KpiCard } from '../../design-system';
import { MilkCanKpiIcon, RupeeKpiIcon } from '../../assets/vectors/DashboardIcons';
import {
  OfflineSensitiveNoticeBanner,
  OperationFeedbackBanner,
  useBusinessOnlineStatus,
} from '../BusinessOperationFeedback';
import {
  canAccessStaffTab,
  canAdjustMilkCollection,
  canLookupRfidCards,
  canReadCustomerDirectory,
  canReadRateCharts,
  canRecordMilkIntake,
} from '../../features/auth/unified/permissions';
import { createOperationIdempotencyKey } from '../../features/business/queryLifecycle';
import {
  formatIndianInteger,
  formatInrCurrency,
  formatMilkQuantity,
} from '../../features/dashboard/useStaffDashboard';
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
  detectExpoHardwareCapabilities,
  sharedCollectionHardwareOrchestrator,
  type AuthoritativeCollectionReceiptPayload,
} from '../../hardware/collectionHardwareService';
import { apiClient } from '../../services/api-client';
import {
  dairyBusinessService,
  type MilkRatePreviewResult,
} from '../../services/dairy-business.service';
import { moduleSharedStyles as s } from './moduleStyles';

const HARDWARE_READING_MAX_AGE_MS = 60_000;
const noopFocusEffect = (_effect: () => void) => {};
const useSafeFocusEffect =
  typeof useFocusEffect === 'function' ? useFocusEffect : noopFocusEffect;

function formatHourClock(hour?: number | null): string {
  if (typeof hour !== 'number' || !Number.isFinite(hour)) return '--:--';
  const norm = ((Math.floor(hour) % 24) + 24) % 24;
  return `${String(norm).padStart(2, '0')}:00`;
}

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

  // Authoritative realtime subscription for SESSION_OPENED / SESSION_CLOSED / COLLECTION_* events.
  // Never closes a server session locally.
  const { connectionState: realtimeState } = useStaffRealtimeSync({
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
  const [overrideReason, setOverrideReason] = useState('');
  const [previewResult, setPreviewResult] = useState<MilkRatePreviewResult | null>(null);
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
    setOverrideReason('');
    setPreviewResult(null);
    setIntakeAttemptKey(createOperationIdempotencyKey('COLL-IN'));
    sharedCollectionHardwareOrchestrator.clearAttemptReadings();
  };

  const invalidatePreviewAndKey = () => {
    setPreviewResult(null);
    setIntakeAttemptKey(createOperationIdempotencyKey('COLL-IN'));
  };

  const cfg = measurementConfigQuery.data;
  const effectiveUnit: 'KG' | 'LITERS' = cfg?.measurementUnit || 'LITERS';
  const effectiveAxesMode = cfg?.pricingAxesMode || 'FAT_SNF';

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

  const validateAndNormalizeIntake = () => {
    const qty = Number.parseFloat(qtyText);
    const fat = fatText.trim() ? Number.parseFloat(fatText) : null;
    const snf =
      cfg?.snfEnabled === false ? null : snfText.trim() ? Number.parseFloat(snfText) : null;
    const degree =
      cfg?.degreeEnabled ? (degreeText.trim() ? Number.parseFloat(degreeText) : null) : null;

    if (cfg) {
      const check = validateMeasurementInputsAgainstConfig({
        config: {
          fatEnabled: cfg.fatEnabled,
          fatRequired: cfg.fatRequired,
          fatUsedForRate: cfg.fatUsedForRate,
          snfEnabled: cfg.snfEnabled,
          snfRequired: cfg.snfRequired,
          snfUsedForRate: cfg.snfUsedForRate,
          degreeEnabled: cfg.degreeEnabled,
          degreeRequired: cfg.degreeRequired,
          degreeUsedForRate: cfg.degreeUsedForRate,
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
  };

  const applyFreshHardwareReading = () => {
    const freshScale = sharedCollectionHardwareOrchestrator.getFreshScaleReading(
      HARDWARE_READING_MAX_AGE_MS
    );
    const freshAnalyzer = sharedCollectionHardwareOrchestrator.getFreshAnalyzerFrame(
      HARDWARE_READING_MAX_AGE_MS
    );
    if (!freshScale && !freshAnalyzer) {
      setErrorMsg('No fresh hardware reading received in the last 60 seconds.');
      return;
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
    if (freshScale && freshScale.weight !== null && freshScale.weight > 0) {
      setQtyText(String(freshScale.weight));
    }
    if (freshAnalyzer?.channels) {
      if (freshAnalyzer.channels.fat.value !== null) {
        setFatText(String(freshAnalyzer.channels.fat.value));
      }
      if (cfg?.snfEnabled !== false && freshAnalyzer.channels.snf.value !== null) {
        setSnfText(String(freshAnalyzer.channels.snf.value));
      }
      if (cfg?.degreeEnabled && freshAnalyzer.channels.clr.value !== null) {
        setDegreeText(String(freshAnalyzer.channels.clr.value));
      }
    }
    setMeasurementSource('MACHINE');
    setOverrideReason('');
    setErrorMsg(null);
    invalidatePreviewAndKey();
  };

  const previewRateMutation = useMutation({
    mutationFn: () => {
      const { qty, fat, snf, degree } = validateAndNormalizeIntake();
      return dairyBusinessService.previewMilkRate({
        milkCategory,
        weightLiters: qty,
        fatPercentage: fat,
        snfPercentage: snf,
        degreeValue: degree,
        centerId: gates.dataScope.verifiedCenterId,
      });
    },
    onSuccess: (res) => {
      setPreviewResult(res);
      setErrorMsg(null);
    },
    onError: (err: any) => {
      setPreviewResult(null);
      setErrorMsg(err?.message || t('modShellErrorTitle'));
    },
  });

  const intakeMutation = useMutation({
    mutationFn: () => {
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
      return dairyBusinessService.createMilkIntake({
        customerId: selectedFarmer.id,
        sessionId: active.id || undefined,
        sessionCode: active.sessionCode || undefined,
        milkCategory,
        weightLiters: qty,
        fatPercentage: fat,
        snfPercentage: snf,
        degreeValue: degree,
        measurementUnit: effectiveUnit,
        measurementSource,
        overrideReason: measurementSource === 'MANUAL_OVERRIDE' ? overrideReason.trim() : null,
        identificationMethod: selectedFarmer.identMethod,
        idempotencyKey: intakeAttemptKey,
      });
    },
    onSuccess: async (res) => {
      setErrorMsg(null);
      const { qty, fat, snf, degree } = validateAndNormalizeIntake();
      const active = activeData?.activeSession;
      const freshScale = sharedCollectionHardwareOrchestrator.getFreshScaleReading(
        HARDWARE_READING_MAX_AGE_MS
      );
      const freshAnalyzer = sharedCollectionHardwareOrchestrator.getFreshAnalyzerFrame(
        HARDWARE_READING_MAX_AGE_MS
      );
      const pktSignature =
        selectedFarmer && measurementSource === 'MACHINE'
          ? sharedCollectionHardwareOrchestrator.buildCollectionPacketSignature({
              customerId: selectedFarmer.id,
              shift: String(active?.shift || activeData?.scheduledShift || ''),
              scaleSignature: freshScale?.readingSignature ?? null,
              analyzerSignature: freshAnalyzer?.readingSignature ?? null,
            })
          : null;
      sharedCollectionHardwareOrchestrator.markSubmittedPacketSignature(pktSignature);

      setLastCommittedReceipt({
        collectionId: res.collectionId || res.receiptNumber || `COL-${Date.now()}`,
        receiptNumber: res.receiptNumber || 'RCP',
        dairyName: session?.dairyName || 'DDFarm Dairy',
        centerName: session?.centerName || 'Collection Center',
        farmerName: res.farmerName || selectedFarmer?.fullName || 'Farmer',
        farmerCode: res.farmerCode || selectedFarmer?.farmerCode || '',
        milkType: milkCategory,
        shift: String(res.shift || active?.shift || activeData?.scheduledShift || 'SHIFT'),
        quantity: qty,
        measurementUnit: res.measurementUnit || effectiveUnit,
        fatPercentage: fat,
        snfPercentage: snf,
        degreeClr: degree,
        ratePerUnit: res.appliedRatePerLiter,
        totalAmount: res.totalAmount,
        identificationMethod: selectedFarmer?.identMethod || 'MANUAL_SEARCH',
        collectedAtIso: res.collectedAt || new Date().toISOString(),
        locale,
        rateChartVersion: res.rateChartVersion ?? previewResult?.rateChartVersion ?? null,
        axesMode: res.axesMode ?? previewResult?.axesMode ?? effectiveAxesMode,
        measurementSource,
        overrideReason: measurementSource === 'MANUAL_OVERRIDE' ? overrideReason.trim() : null,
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
  const canOpenScan = canAccessStaffTab(perms, 'scan');
  const hwSnap = sharedCollectionHardwareOrchestrator.getDiagnosticsSnapshot();
  const caps = detectExpoHardwareCapabilities();
  const freshScale = sharedCollectionHardwareOrchestrator.getFreshScaleReading(
    HARDWARE_READING_MAX_AGE_MS
  );
  const freshAnalyzer = sharedCollectionHardwareOrchestrator.getFreshAnalyzerFrame(
    HARDWARE_READING_MAX_AGE_MS
  );

  const shiftStatusLabel = activeData?.isCollectionOpen
    ? t('roleHomeSupervisorStatusOpen')
    : t('roleHomeSupervisorStatusClosed');

  const scheduleWindowText =
    activeData?.morningShiftStartHour != null &&
    activeData?.morningShiftEndHour != null &&
    activeData?.eveningShiftStartHour != null &&
    activeData?.eveningShiftEndHour != null
      ? `Morning ${formatHourClock(activeData.morningShiftStartHour)}–${formatHourClock(
          activeData.morningShiftEndHour
        )} · Evening ${formatHourClock(activeData.eveningShiftStartHour)}–${formatHourClock(
          activeData.eveningShiftEndHour
        )} (${activeData.timezone || 'Server TZ'})`
      : null;

  const activeQtyText = useMemo(() => {
    if (!activeData?.activeSession) return '—';
    if (
      !activeData.activeSession.isQuantityAggregateSafe ||
      activeData.activeSession.totalQuantity === null
    ) {
      return t('dashboardKpiMixedUnitsValue');
    }
    return `${formatMilkQuantity(activeData.activeSession.totalQuantity)} ${
      activeData.activeSession.quantityUnitSuffix || ''
    }`.trim();
  }, [activeData, t]);

  const handleManualFieldEdit = (setter: (v: string) => void, value: string) => {
    setter(value);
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

      {/* 1. Authoritative Shift & Session Status (Automated — no routine manual open/close/reopen controls) */}
      <ClayCard variant="raised" style={s.sectionCard}>
        <View style={s.rowBetween}>
          <Text style={s.sectionTitle}>{t('modMilkActiveShiftHeading')}</Text>
          <View style={s.chipRow}>
            <ClayBadge
              label={realtimeState === 'CONNECTED' ? 'LIVE' : 'POLL'}
              variant={realtimeState === 'CONNECTED' ? 'forest' : 'neutral'}
            />
            <ClayBadge
              label={shiftStatusLabel}
              variant={activeData?.isCollectionOpen ? 'success' : 'neutral'}
            />
          </View>
        </View>
        {!gates.canQueryActiveSession ? (
          <Text style={s.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
        ) : activeSessionQuery.isLoading ? (
          LoadingView
        ) : activeSessionQuery.isError ? (
          ErrorView(() => void activeSessionQuery.refetch())
        ) : (
          <>
            <View style={[s.kpiRow, isWide && s.kpiRowWide]}>
              <View style={s.kpiFlex}>
                <KpiCard
                  label={t('roleHomeSupervisorKpiShiftStatus')}
                  value={activeData?.activeSession?.sessionCode || shiftStatusLabel}
                  subtitle={
                    activeData?.activeSession
                      ? `${activeData.activeSession.shift}${
                          activeData.businessDate ? ` · ${activeData.businessDate}` : ''
                        }`
                      : scopeSubtitle
                  }
                  tone="forest"
                  layout={isWide ? 'row' : 'compact'}
                  icon={<MilkCanKpiIcon size={22} />}
                />
              </View>
              <View style={s.kpiFlex}>
                <KpiCard
                  label={t('dashboardKpiMilkLabel')}
                  value={activeQtyText}
                  subtitle={
                    activeData?.activeSession
                      ? `${formatIndianInteger(activeData.activeSession.transactionCount)} ${t(
                          'dashboardKpiEntriesSuffix'
                        )} · ${formatInrCurrency(activeData.activeSessionAmount)}`
                      : undefined
                  }
                  tone="green"
                  layout={isWide ? 'row' : 'compact'}
                  icon={<RupeeKpiIcon size={22} />}
                />
              </View>
            </View>

            {!activeData?.isCollectionOpen ? (
              <View style={s.previewBox}>
                <Text style={s.subTitle}>Collection Closed Outside Shift Hours</Text>
                <Text style={s.rowMeta}>
                  {activeData?.nextWindowLabel ||
                    'Shifts open and close automatically according to the dairy schedule.'}
                </Text>
              </View>
            ) : null}

            {scheduleWindowText ? (
              <Text style={s.rowMeta}>Schedule: {scheduleWindowText}</Text>
            ) : null}
            <Text style={s.hintBody}>
              Automatic shift management is enforced by the server · Last checked:{' '}
              {formatShortTime(activeData?.lastCheckedAtIso)}
            </Text>

            <View style={s.actionRow}>
              <ClayButton
                title="Refresh Shift Status"
                onPress={() => void activeSessionQuery.refetch()}
                variant="outline"
                size="sm"
                disabled={isOffline}
              />
              {canOpenScan ? (
                <ClayButton
                  title={t('modMilkOpenScanWorkspace')}
                  onPress={() => navigateGuarded('/(staff)/scan')}
                  variant="outline"
                  size="sm"
                />
              ) : null}
            </View>
          </>
        )}
      </ClayCard>

      {/* 2. Milk Intake Workflow */}
      {canIntake ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <View style={s.rowBetween}>
            <Text style={s.sectionTitle}>{t('opsMilkIntakeFormTitle')}</Text>
            <ClayBadge
              label={`${effectiveAxesMode} · ${effectiveUnit}`}
              variant="sage"
            />
          </View>
          <Text style={s.mutedBody}>
            {t('opsMilkSearchFarmerHint')} · Face camera model is unavailable in this native build; use manual search or RFID.
          </Text>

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

          <View style={s.rowBetween}>
            <ClayBadge
              label={`Source: ${measurementSource}`}
              variant={measurementSource === 'MACHINE' ? 'success' : measurementSource === 'MANUAL_OVERRIDE' ? 'brass' : 'neutral'}
            />
            {freshScale || freshAnalyzer ? (
              <ClayButton
                title="Use Live Reading"
                variant="outline"
                size="sm"
                disabled={intakeMutation.isPending}
                onPress={applyFreshHardwareReading}
              />
            ) : null}
          </View>

          <View style={s.fieldRow}>
            <View style={s.fieldHalf}>
              <ClayInput
                label={effectiveUnit === 'KG' ? 'Quantity (kg)' : t('opsMilkQuantityLitersLabel')}
                value={qtyText}
                onChangeText={(v) => handleManualFieldEdit(setQtyText, v)}
                keyboardType="decimal-pad"
                placeholder="0.00"
                editable={!intakeMutation.isPending}
              />
            </View>
            {cfg?.fatEnabled !== false ? (
              <View style={s.fieldHalf}>
                <ClayInput
                  label={`${t('opsMilkFatLabel')}${cfg?.fatRequired || cfg?.fatUsedForRate ? ' *' : ''}`}
                  value={fatText}
                  onChangeText={(v) => handleManualFieldEdit(setFatText, v)}
                  keyboardType="decimal-pad"
                  placeholder="4.2"
                  editable={!intakeMutation.isPending}
                />
              </View>
            ) : null}
            {cfg?.snfEnabled !== false ? (
              <View style={s.fieldHalf}>
                <ClayInput
                  label={`${t('opsMilkSnfLabel')}${cfg?.snfRequired || cfg?.snfUsedForRate ? ' *' : ''}`}
                  value={snfText}
                  onChangeText={(v) => handleManualFieldEdit(setSnfText, v)}
                  keyboardType="decimal-pad"
                  placeholder="8.5"
                  editable={!intakeMutation.isPending}
                />
              </View>
            ) : null}
            {cfg?.degreeEnabled ? (
              <View style={s.fieldHalf}>
                <ClayInput
                  label={`${t('opsMilkDegreeLabel')} (CLR)${cfg?.degreeRequired || cfg?.degreeUsedForRate ? ' *' : ''}`}
                  value={degreeText}
                  onChangeText={(v) => handleManualFieldEdit(setDegreeText, v)}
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

          {previewResult ? (
            <View style={s.previewBox}>
              <Text style={s.previewText}>
                {t('opsMilkPreviewBox', {
                  rate: formatLocalizedRatePerUnit(previewResult.ratePerLiter, effectiveUnit, locale),
                  total: formatLocalizedCurrency(previewResult.totalAmount, locale, { decimals: 2 }),
                })}
              </Text>
              <Text style={s.rowMeta}>
                Chart v{previewResult.rateChartVersion ?? '—'} · Mode: {previewResult.axesMode}
                {previewResult.calculationRule ? ` · ${previewResult.calculationRule}` : ''}
              </Text>
            </View>
          ) : null}

          <View style={s.actionRow}>
            {canPreviewRate ? (
              <ClayButton
                title={t('opsMilkPreviewRateBtn')}
                variant="outline"
                size="md"
                disabled={isOffline || previewRateMutation.isPending || intakeMutation.isPending}
                onPress={() => previewRateMutation.mutate()}
              />
            ) : null}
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
                intakeMutation.isPending
              }
              loading={intakeMutation.isPending}
              onPress={() => intakeMutation.mutate()}
            />
          </View>
        </ClayCard>
      ) : null}

      {/* 3. Hardware Status & Last Committed Receipt */}
      <ClayCard variant="inset" style={s.sectionCard}>
        <View style={s.rowBetween}>
          <Text style={s.sectionTitle}>{t('modMilkHardwareStatusTitle')}</Text>
          <ClayBadge
            label={
              hwSnap.esp32.connectionState === 'CONNECTED'
                ? 'CONNECTED'
                : caps.nativeTransportLinked
                ? 'READY'
                : t('modHwBridgeTrustUnverified')
            }
            variant={
              hwSnap.esp32.connectionState === 'CONNECTED'
                ? 'forest'
                : 'brass'
            }
          />
        </View>
        <Text style={s.mutedBody}>{t('modMilkHardwareUnavailable')}</Text>
        <Text style={s.rowMeta}>
          Transport: BLE {caps.bleNativeModuleAvailable ? 'API' : 'N/A'} · USB {caps.usbSerialNativeModuleAvailable ? 'API' : 'N/A'} · Printer {caps.bluetoothPrinterNativeModuleAvailable ? 'API' : 'N/A'} · Physical Verified: No
        </Text>
        <Text style={s.rowMeta}>
          Fresh Scale: {freshScale ? `${freshScale.weight ?? '—'} ${freshScale.unit} (${freshScale.stability})` : 'None'} · Fresh Analyzer:{' '}
          {freshAnalyzer
            ? `FAT ${freshAnalyzer.channels.fat.rawToken ?? '—'} / SNF ${freshAnalyzer.channels.snf.rawToken ?? '—'} / CLR ${freshAnalyzer.channels.clr.rawToken ?? '—'}`
            : 'None'}
        </Text>

        {lastCommittedReceipt ? (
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
              Chart v{lastCommittedReceipt.rateChartVersion ?? '—'} · Source: {lastCommittedReceipt.measurementSource || 'MANUAL'} · Time: {formatShortTime(lastCommittedReceipt.collectedAtIso)}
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
        ) : null}
      </ClayCard>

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
