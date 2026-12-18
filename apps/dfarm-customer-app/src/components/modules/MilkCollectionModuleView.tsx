import React, { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClayBadge, ClayButton, ClayCard, ClayInput, KpiCard } from '../../design-system';
import { MilkCanKpiIcon, RupeeKpiIcon } from '../../assets/vectors/DashboardIcons';
import {
  OfflineSensitiveNoticeBanner,
  OperationConfirmModal,
  OperationFeedbackBanner,
  useBusinessOnlineStatus,
} from '../BusinessOperationFeedback';
import {
  canAccessStaffTab,
  canAdjustMilkCollection,
  canCloseShiftSession,
  canLookupRfidCards,
  canOpenShiftSession,
  canReadCustomerDirectory,
  canReadRateCharts,
  canRecordMilkIntake,
  canReopenShiftSession,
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
import { formatLocalizedCurrency, formatLocalizedPercent, formatLocalizedRatePerUnit } from '../../features/i18n/formatters';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import {
  detectExpoHardwareCapabilities,
  sharedCollectionHardwareOrchestrator,
  type AuthoritativeCollectionReceiptPayload,
} from '../../hardware/collectionHardwareService';
import { apiClient } from '../../services/api-client';
import { dairyBusinessService, type MilkRatePreviewResult } from '../../services/dairy-business.service';
import { moduleSharedStyles as s } from './moduleStyles';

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

  const canOpenShift = canOpenShiftSession(perms);
  const canCloseShift = canCloseShiftSession(perms);
  const canReopenShift = canReopenShiftSession(perms);
  const canIntake = canRecordMilkIntake(perms);
  const canAdjust = canAdjustMilkCollection(perms);
  const canLookupRfid = canLookupRfidCards(perms);
  const canSearchFarmers = canReadCustomerDirectory(perms);
  const canPreviewRate = canReadRateCharts(perms) || canIntake;

  const [shiftChoice, setShiftChoice] = useState<'MORNING' | 'EVENING'>('MORNING');
  const [reopenCode, setReopenCode] = useState('');
  const [closeModalOpen, setCloseModalOpen] = useState(false);

  const [farmerSearchText, setFarmerSearchText] = useState('');
  const [rfidUid, setRfidUid] = useState('');
  const [selectedFarmer, setSelectedFarmer] = useState<{
    id: string;
    fullName: string;
    farmerCode: string;
    identMethod: 'MANUAL_SEARCH' | 'RFID_CARD';
  } | null>(null);
  const [milkCategory, setMilkCategory] = useState<'COW' | 'BUFFALO'>('COW');
  const [qtyText, setQtyText] = useState('10');
  const [fatText, setFatText] = useState('4.2');
  const [snfText, setSnfText] = useState('8.5');
  const [degreeText, setDegreeText] = useState('28.0');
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
    useState<AuthoritativeCollectionReceiptPayload | null>(null);
  const [receiptPrintedOnce, setReceiptPrintedOnce] = useState(false);
  const [receiptPrintNote, setReceiptPrintNote] = useState<string | null>(null);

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
      qc.invalidateQueries({ queryKey: ['staff-role-home-active-session'] }),
      qc.invalidateQueries({ queryKey: ['staff-dashboard-metrics'] }),
    ]);
  };

  const openShiftMutation = useMutation({
    mutationFn: () =>
      dairyBusinessService.openShiftSession({
        centerId: gates.dataScope.verifiedCenterId,
        shift: shiftChoice,
      }),
    onSuccess: async (res) => {
      setErrorMsg(null);
      setSuccessMsg(res.message);
      await refreshCollectionData();
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.message || t('modShellErrorTitle'));
    },
  });

  const closeShiftMutation = useMutation({
    mutationFn: () => {
      const code =
        activeSessionQuery.data?.activeSession?.sessionCode ||
        activeSessionQuery.data?.activeSession?.id ||
        '';
      if (!code) throw new Error('Active session identifier missing.');
      return dairyBusinessService.closeShiftSession(code);
    },
    onSuccess: async (res) => {
      setCloseModalOpen(false);
      setErrorMsg(null);
      setSuccessMsg(res.message);
      await refreshCollectionData();
    },
    onError: (err: any) => {
      setCloseModalOpen(false);
      setSuccessMsg(null);
      setErrorMsg(err?.message || t('modShellErrorTitle'));
    },
  });

  const reopenShiftMutation = useMutation({
    mutationFn: () => dairyBusinessService.reopenShiftSession(reopenCode.trim()),
    onSuccess: async (res) => {
      setReopenCode('');
      setErrorMsg(null);
      setSuccessMsg(res.message);
      await refreshCollectionData();
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.message || t('modShellErrorTitle'));
    },
  });

  const rfidLookupMutation = useMutation({
    mutationFn: () => dairyBusinessService.lookupRfidCard(rfidUid),
    onSuccess: (res) => {
      const cust = res?.customer || res;
      if (cust?.id || cust?.customerId) {
        setSelectedFarmer({
          id: String(cust.id || cust.customerId),
          fullName: String(cust.fullName || cust.customerName || 'Farmer'),
          farmerCode: String(cust.farmerCode || cust.customerCode || '—'),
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

  const parseIntakeNumbers = () => {
    const qty = Number.parseFloat(qtyText);
    const fat = Number.parseFloat(fatText);
    const cfg = measurementConfigQuery.data;
    const snf = cfg?.snfEnabled === false ? null : Number.parseFloat(snfText);
    const degree = cfg?.degreeEnabled ? Number.parseFloat(degreeText) : null;
    if (!Number.isFinite(qty) || qty <= 0) throw new Error(t('opsMilkQuantityLitersLabel'));
    if (!Number.isFinite(fat) || fat < 1 || fat > 15) throw new Error(t('opsMilkFatLabel'));
    if (snf !== null && (!Number.isFinite(snf) || snf < 4 || snf > 15)) {
      throw new Error(t('opsMilkSnfLabel'));
    }
    if (degree !== null && (!Number.isFinite(degree) || degree < 10 || degree > 50)) {
      throw new Error(t('opsMilkDegreeLabel'));
    }
    return { qty, fat, snf, degree };
  };

  const previewRateMutation = useMutation({
    mutationFn: () => {
      const { qty, fat, snf, degree } = parseIntakeNumbers();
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
      const { qty, fat, snf, degree } = parseIntakeNumbers();
      const active = activeSessionQuery.data?.activeSession;
      const hwSnap = sharedCollectionHardwareOrchestrator.getDiagnosticsSnapshot();
      const expectedUnit = 'LITERS' as const;
      if (
        hwSnap.latestScaleReading &&
        hwSnap.latestScaleReading.unit !== 'UNKNOWN' &&
        hwSnap.latestScaleReading.unit !== expectedUnit
      ) {
        throw new Error(t('modHwUnitMismatchBlocked'));
      }
      const pktSignature =
        sharedCollectionHardwareOrchestrator.buildCollectionPacketSignature({
          customerId: selectedFarmer.id,
          shift: String(active?.shift || shiftChoice),
          scaleSignature: hwSnap.latestScaleReading?.readingSignature ?? null,
          analyzerSignature: hwSnap.latestAnalyzerFrame?.readingSignature ?? null,
        });
      if (sharedCollectionHardwareOrchestrator.hasSubmittedPacketSignature(pktSignature)) {
        throw new Error(t('modHwDuplicatePacketBlocked'));
      }
      return dairyBusinessService.createMilkIntake({
        customerId: selectedFarmer.id,
        sessionId: active?.id || undefined,
        sessionCode: active?.sessionCode || undefined,
        milkCategory,
        weightLiters: qty,
        fatPercentage: fat,
        snfPercentage: snf,
        degreeValue: degree,
        identificationMethod: selectedFarmer.identMethod,
        idempotencyKey: intakeAttemptKey,
      });
    },
    onSuccess: async (res) => {
      setErrorMsg(null);
      const { qty, fat, snf, degree } = parseIntakeNumbers();
      const active = activeSessionQuery.data?.activeSession;
      const hwSnap = sharedCollectionHardwareOrchestrator.getDiagnosticsSnapshot();
      const pktSignature = selectedFarmer
        ? sharedCollectionHardwareOrchestrator.buildCollectionPacketSignature({
            customerId: selectedFarmer.id,
            shift: String(active?.shift || shiftChoice),
            scaleSignature: hwSnap.latestScaleReading?.readingSignature ?? null,
            analyzerSignature: hwSnap.latestAnalyzerFrame?.readingSignature ?? null,
          })
        : null;
      sharedCollectionHardwareOrchestrator.markSubmittedPacketSignature(pktSignature);

      const expectedUnit = 'LITERS' as const;
      setLastCommittedReceipt({
        collectionId: res.collectionId || res.receiptNumber || `COL-${Date.now()}`,
        receiptNumber: res.receiptNumber || 'RCP',
        dairyName: session?.dairyName || 'DDFarm Dairy',
        centerName: session?.centerName || 'Collection Center',
        farmerName: res.farmerName || selectedFarmer?.fullName || 'Farmer',
        farmerCode: res.farmerCode || selectedFarmer?.farmerCode || '',
        milkType: milkCategory,
        shift: String(active?.shift || shiftChoice),
        quantity: qty,
        measurementUnit: expectedUnit,
        fatPercentage: fat,
        snfPercentage: snf,
        degreeClr: degree,
        ratePerUnit: res.appliedRatePerLiter,
        totalAmount: res.totalAmount,
        identificationMethod: selectedFarmer?.identMethod || 'MANUAL_SEARCH',
        collectedAtIso: new Date().toISOString(),
        locale,
      });
      setReceiptPrintedOnce(false);
      setReceiptPrintNote(null);

      setSuccessMsg(
        t('opsMilkReceiptSuccess', {
          receipt: res.receiptNumber || 'RCP',
          total: formatLocalizedCurrency(res.totalAmount, locale, { decimals: 2 }),
        })
      );
      setPreviewResult(null);
      setIntakeAttemptKey(createOperationIdempotencyKey('COLL-IN'));
      await refreshCollectionData();
    },
    onError: (err: any) => {
      setSuccessMsg(null);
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
          // Use committed collection response snapshot cleanly if read-only endpoint is offline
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

  const activeData = activeSessionQuery.data;
  const txns = transactionsQuery.data || [];
  const cfg = measurementConfigQuery.data;
  const canOpenScan = canAccessStaffTab(perms, 'scan');
  const shiftStatusLabel = activeData?.isCollectionOpen
    ? t('roleHomeSupervisorStatusOpen')
    : t('roleHomeSupervisorStatusClosed');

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

  const invalidatePreviewAndKey = () => {
    setPreviewResult(null);
    setIntakeAttemptKey(createOperationIdempotencyKey('COLL-IN'));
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

      <ClayCard variant="raised" style={s.sectionCard}>
        <View style={s.rowBetween}>
          <Text style={s.sectionTitle}>{t('modMilkActiveShiftHeading')}</Text>
          <ClayBadge
            label={shiftStatusLabel}
            variant={activeData?.isCollectionOpen ? 'success' : 'neutral'}
          />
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
                  subtitle={activeData?.activeSession?.shift || scopeSubtitle}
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

            {canOpenShift || canCloseShift ? (
              <View style={s.actionRow}>
                {!activeData?.activeSession && canOpenShift ? (
                  <>
                    <View style={s.chipRow}>
                      {(['MORNING', 'EVENING'] as const).map((sh) => (
                        <Pressable
                          key={sh}
                          onPress={() => setShiftChoice(sh)}
                          style={[s.pill, shiftChoice === sh && s.pillActive]}
                        >
                          <Text style={[s.pillText, shiftChoice === sh && s.pillTextActive]}>
                            {sh === 'MORNING'
                              ? t('farmerHomeMorningLabel')
                              : t('farmerHomeEveningLabel')}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                    <ClayButton
                      title={t('opsMilkOpenShiftBtn')}
                      onPress={() => openShiftMutation.mutate()}
                      variant="primary"
                      size="sm"
                      disabled={isOffline || openShiftMutation.isPending}
                      loading={openShiftMutation.isPending}
                    />
                  </>
                ) : null}

                {activeData?.activeSession && canCloseShift ? (
                  <ClayButton
                    title={t('opsMilkCloseShiftBtn')}
                    onPress={() => setCloseModalOpen(true)}
                    variant="secondary"
                    size="sm"
                    disabled={isOffline || closeShiftMutation.isPending}
                  />
                ) : null}

                {canOpenScan ? (
                  <ClayButton
                    title={t('modMilkOpenScanWorkspace')}
                    onPress={() => navigateGuarded('/(staff)/scan')}
                    variant="outline"
                    size="sm"
                  />
                ) : null}
              </View>
            ) : canOpenScan ? (
              <ClayButton
                title={t('modMilkOpenScanWorkspace')}
                onPress={() => navigateGuarded('/(staff)/scan')}
                variant="outline"
                size="md"
              />
            ) : null}

            {canReopenShift ? (
              <View style={s.fieldRow}>
                <View style={s.fieldHalf}>
                  <ClayInput
                    value={reopenCode}
                    onChangeText={setReopenCode}
                    placeholder="S-001"
                  />
                </View>
                <ClayButton
                  title={t('opsMilkReopenShiftBtn')}
                  variant="outline"
                  size="sm"
                  disabled={isOffline || !reopenCode.trim() || reopenShiftMutation.isPending}
                  onPress={() => reopenShiftMutation.mutate()}
                />
              </View>
            ) : null}
          </>
        )}
      </ClayCard>

      {canIntake ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <View style={s.rowBetween}>
            <Text style={s.sectionTitle}>{t('opsMilkIntakeFormTitle')}</Text>
            <ClayBadge
              label={t('opsMilkConfigLine', { mode: cfg?.pricingAxesMode || 'FAT_SNF' })}
              variant="sage"
            />
          </View>
          <Text style={s.mutedBody}>{t('opsMilkSearchFarmerHint')}</Text>

          <View style={s.fieldRow}>
            {canSearchFarmers ? (
              <View style={s.fieldHalf}>
                <ClayInput
                  label={t('opsFarmerNameLabel')}
                  value={farmerSearchText}
                  onChangeText={setFarmerSearchText}
                  placeholder={t('modFarmersSearchPlaceholder')}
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
                />
              </View>
            ) : null}
          </View>

          {canLookupRfid && rfidUid.trim().length > 0 ? (
            <ClayButton
              title={t('opsMilkLookupRfidBtn')}
              variant="outline"
              size="sm"
              disabled={isOffline || rfidLookupMutation.isPending}
              onPress={() => rfidLookupMutation.mutate()}
            />
          ) : null}

          {(farmerPickerQuery.data || []).map((f) => (
            <Pressable
              key={f.id}
              onPress={() => {
                setSelectedFarmer({
                  id: f.id,
                  fullName: f.fullName,
                  farmerCode: f.farmerCode,
                  identMethod: 'MANUAL_SEARCH',
                });
                setFarmerSearchText('');
              }}
              style={[s.listRow, selectedFarmer?.id === f.id && s.listRowSelected]}
            >
              <Text style={s.rowTitle}>
                {f.fullName} ({f.farmerCode})
              </Text>
              <ClayBadge label={f.status} variant="sage" />
            </Pressable>
          ))}

          {selectedFarmer ? (
            <View style={s.previewBox}>
              <Text style={s.previewText}>
                {t('opsSelectFarmerLabel')}: {selectedFarmer.fullName} ({selectedFarmer.farmerCode})
              </Text>
            </View>
          ) : null}

          <Text style={s.rowMeta}>{t('opsMilkCategoryLabel')}</Text>
          <View style={s.chipRow}>
            {(['COW', 'BUFFALO'] as const).map((cat) => (
              <Pressable
                key={cat}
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

          <View style={s.fieldRow}>
            <View style={s.fieldHalf}>
              <ClayInput
                label={t('opsMilkQuantityLitersLabel')}
                value={qtyText}
                onChangeText={(v) => {
                  setQtyText(v);
                  invalidatePreviewAndKey();
                }}
                keyboardType="decimal-pad"
              />
            </View>
            <View style={s.fieldHalf}>
              <ClayInput
                label={t('opsMilkFatLabel')}
                value={fatText}
                onChangeText={(v) => {
                  setFatText(v);
                  invalidatePreviewAndKey();
                }}
                keyboardType="decimal-pad"
              />
            </View>
            {cfg?.snfEnabled !== false ? (
              <View style={s.fieldHalf}>
                <ClayInput
                  label={t('opsMilkSnfLabel')}
                  value={snfText}
                  onChangeText={(v) => {
                    setSnfText(v);
                    invalidatePreviewAndKey();
                  }}
                  keyboardType="decimal-pad"
                />
              </View>
            ) : null}
            {cfg?.degreeEnabled ? (
              <View style={s.fieldHalf}>
                <ClayInput
                  label={t('opsMilkDegreeLabel')}
                  value={degreeText}
                  onChangeText={(v) => {
                    setDegreeText(v);
                    invalidatePreviewAndKey();
                  }}
                  keyboardType="decimal-pad"
                />
              </View>
            ) : null}
          </View>

          {previewResult ? (
            <View style={s.previewBox}>
              <Text style={s.previewText}>
                {t('opsMilkPreviewBox', {
                  rate: formatLocalizedRatePerUnit(previewResult.ratePerLiter, 'LITERS', locale),
                  total: formatLocalizedCurrency(previewResult.totalAmount, locale, { decimals: 2 }),
                })}
              </Text>
            </View>
          ) : null}

          <View style={s.actionRow}>
            {canPreviewRate ? (
              <ClayButton
                title={t('opsMilkPreviewRateBtn')}
                variant="outline"
                size="md"
                disabled={isOffline || previewRateMutation.isPending}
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
              disabled={isOffline || !selectedFarmer || intakeMutation.isPending}
              loading={intakeMutation.isPending}
              onPress={() => intakeMutation.mutate()}
            />
          </View>
        </ClayCard>
      ) : null}

      <ClayCard variant="inset" style={s.sectionCard}>
        <View style={s.rowBetween}>
          <Text style={s.sectionTitle}>{t('modMilkHardwareStatusTitle')}</Text>
          <ClayBadge
            label={
              sharedCollectionHardwareOrchestrator.getDiagnosticsSnapshot().esp32
                .connectionState === 'CONNECTED'
                ? t('modShellPhase6ActiveBadge')
                : t('modHwBridgeTrustUnverified')
            }
            variant={
              sharedCollectionHardwareOrchestrator.getDiagnosticsSnapshot().esp32
                .connectionState === 'CONNECTED'
                ? 'forest'
                : 'brass'
            }
          />
        </View>
        <Text style={s.mutedBody}>{t('modMilkHardwareUnavailable')}</Text>
        <Text style={s.rowMeta}>
          {t('modHwAnalyzerChannelsLabel')}:{' '}
          {(() => {
            const snap = sharedCollectionHardwareOrchestrator.getDiagnosticsSnapshot();
            const ch = snap.latestAnalyzerFrame?.channels;
            const caps = detectExpoHardwareCapabilities();
            if (!ch) {
              return `BLE:${caps.bleNativeModuleAvailable ? 'API' : t('modHwAnalyzerUnavailableValue')} · FAT:${t('modHwAnalyzerUnavailableValue')} · SNF:${t('modHwAnalyzerUnavailableValue')} · WATER:${t('modHwAnalyzerUnavailableValue')}`;
            }
            return `FAT:${ch.fat.rawToken ?? t('modHwAnalyzerUnavailableValue')} · SNF:${ch.snf.rawToken ?? t('modHwAnalyzerUnavailableValue')} · CLR:${ch.clr.rawToken ?? t('modHwAnalyzerUnavailableValue')} · H2O:${ch.addedWater.rawToken ?? t('modHwAnalyzerUnavailableValue')}`;
          })()}
        </Text>
        {lastCommittedReceipt ? (
          <View style={s.previewBox}>
            <Text style={s.rowMeta}>
              {t('modHwReprintSafeNote', { receipt: lastCommittedReceipt.receiptNumber })}
            </Text>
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

      <OperationConfirmModal
        visible={closeModalOpen}
        title={t('opsMilkCloseShiftBtn')}
        message={t('opsMilkCloseShiftConfirm', {
          code: activeData?.activeSession?.sessionCode || '',
        })}
        confirmVariant="danger"
        loading={closeShiftMutation.isPending}
        onCancel={() => setCloseModalOpen(false)}
        onConfirm={() => closeShiftMutation.mutate()}
      />
    </>
  );
};
