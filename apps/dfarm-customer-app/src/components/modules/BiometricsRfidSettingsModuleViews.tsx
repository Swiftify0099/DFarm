import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClayBadge, ClayButton, ClayCard, ClayInput, KpiCard } from '../../design-system';
import { MilkCanKpiIcon, RupeeKpiIcon } from '../../assets/vectors/DashboardIcons';
import { HardwareDiagnosticsPanel } from './HardwareDiagnosticsPanel';
import {
  OfflineSensitiveNoticeBanner,
  OperationFeedbackBanner,
  useBusinessOnlineStatus,
} from '../BusinessOperationFeedback';
import {
  canAccessStaffModule,
  canAccessStaffTab,
  canLookupRfidCards,
  canManageRfidCards,
  canReadDairyStaff,
} from '../../features/auth/unified/permissions';
import {
  formatIndianInteger,
  formatInrCurrency,
  formatMilkQuantity,
} from '../../features/dashboard/useStaffDashboard';
import type { ActiveSessionOverview } from '../../features/dashboard/useRoleHomeData';
import {
  parseCustomerDirectoryPayload,
  type FaceReadinessReadData,
  type StaffModuleQueryGates,
  type StaffModuleSession,
} from '../../features/dashboard/useStaffModuleData';
import {
  detectExpoHardwareCapabilities,
  sharedCollectionHardwareOrchestrator,
} from '../../hardware/collectionHardwareService';
import {
  type CustomerLocale,
  useCustomerTranslation,
} from '../../features/i18n/useCustomerLanguage';
import { OfflineDatabase } from '../../offline/OfflineDatabase';
import type { AtRestEncryptionStatus } from '../../offline/types';
import { apiClient } from '../../services/api-client';
import {
  dairyBusinessService,
  type RfidCardItem,
} from '../../services/dairy-business.service';
import { moduleSharedStyles as s } from './moduleStyles';

// =============================================================================
// Biometrics & RFID Module View
// =============================================================================

export interface BiometricsRfidModuleViewProps {
  session: StaffModuleSession;
  gates: StaffModuleQueryGates;
  faceReadinessQuery: {
    data?: FaceReadinessReadData;
  };
  navigateGuarded: (route: string) => void;
}

export const BiometricsRfidModuleView: React.FC<BiometricsRfidModuleViewProps> = ({
  session,
  gates,
  faceReadinessQuery,
  navigateGuarded,
}) => {
  const { t } = useCustomerTranslation();
  const qc = useQueryClient();
  const { isOffline } = useBusinessOnlineStatus();
  const perms = session?.permissions;

  const canManageRfid = canManageRfidCards(perms);
  const canLookupRfid = canLookupRfidCards(perms);
  const canFarmers = canAccessStaffModule(perms, 'farmers');

  const [cardUid, setCardUid] = useState('');
  const [lookupResult, setLookupResult] = useState<string | null>(null);
  const [farmerSearch, setFarmerSearch] = useState('');
  const [selectedFarmer, setSelectedFarmer] = useState<{
    id: string;
    fullName: string;
    farmerCode: string;
  } | null>(null);
  const [selectedCard, setSelectedCard] = useState<RfidCardItem | null>(null);
  const [cardActionReason, setCardActionReason] = useState('');

  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const cardsQuery = useQuery({
    queryKey: ['phase6-rfid-cards', session?.dairyId, gates.dataScope.verifiedCenterId],
    enabled: Boolean(session?.token && gates.canQueryFaceReadiness && canLookupRfid && !isOffline),
    staleTime: 30_000,
    queryFn: () => dairyBusinessService.listRfidCards(),
  });

  const farmerQuery = useQuery({
    queryKey: ['phase6-rfid-farmer-search', session?.dairyId, farmerSearch],
    enabled: Boolean(
      session?.token &&
        canManageRfid &&
        canFarmers &&
        !isOffline &&
        farmerSearch.trim().length >= 2 &&
        (gates.dataScope.isOrganizationWide || Boolean(gates.dataScope.verifiedCenterId))
    ),
    staleTime: 30_000,
    queryFn: async () => {
      const res = await apiClient.get<any>('/customers', {
        params: {
          limit: 8,
          search: farmerSearch.trim(),
          ...(!gates.dataScope.isOrganizationWide && gates.dataScope.verifiedCenterId
            ? { centerId: gates.dataScope.verifiedCenterId }
            : {}),
        },
      });
      return parseCustomerDirectoryPayload(res.data);
    },
  });

  const refreshRfid = async () => {
    await qc.invalidateQueries({ queryKey: ['phase6-rfid-cards'] });
  };

  const lookupMutation = useMutation({
    mutationFn: () => {
      if (cardUid.trim().length < 2) throw new Error(t('opsMilkRfidUidLabel'));
      return dairyBusinessService.lookupRfidCard(cardUid.trim());
    },
    onSuccess: (res) => {
      setErrorMsg(null);
      const name = res?.fullName || res?.customerName || 'Available / Assigned';
      const code = res?.farmerCode || res?.customerCode || '';
      setLookupResult(`${name}${code ? ` (${code})` : ''}`);
    },
    onError: (err: any) => {
      setLookupResult(null);
      setErrorMsg(err?.response?.data?.message || err?.message || t('modShellErrorTitle'));
    },
  });

  const assignMutation = useMutation({
    mutationFn: () => {
      if (cardUid.trim().length < 2) throw new Error(t('opsMilkRfidUidLabel'));
      if (!selectedFarmer) throw new Error(t('opsSelectFarmerLabel'));
      return dairyBusinessService.assignRfidCard({
        cardUid: cardUid.trim(),
        customerId: selectedFarmer.id,
      });
    },
    onSuccess: async () => {
      setErrorMsg(null);
      setSuccessMsg(t('opsSuccessTitle'));
      setCardUid('');
      await refreshRfid();
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.message || err?.message || t('modShellErrorTitle'));
    },
  });

  const markLostMutation = useMutation({
    mutationFn: () => {
      if (!selectedCard) throw new Error(t('opsSelectItemLabel'));
      if (cardActionReason.trim().length < 3) throw new Error(t('opsReasonLabel'));
      return dairyBusinessService.markRfidCardLost(selectedCard.id, cardActionReason.trim());
    },
    onSuccess: async () => {
      setErrorMsg(null);
      setSuccessMsg(t('opsSuccessTitle'));
      setCardActionReason('');
      setSelectedCard(null);
      await refreshRfid();
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.message || err?.message || t('modShellErrorTitle'));
    },
  });

  const unassignMutation = useMutation({
    mutationFn: () => {
      if (!selectedCard) throw new Error(t('opsSelectItemLabel'));
      if (cardActionReason.trim().length < 3) throw new Error(t('opsReasonLabel'));
      return dairyBusinessService.unassignRfidCard(selectedCard.id, cardActionReason.trim());
    },
    onSuccess: async () => {
      setErrorMsg(null);
      setSuccessMsg(t('opsSuccessTitle'));
      setCardActionReason('');
      setSelectedCard(null);
      await refreshRfid();
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.message || err?.message || t('modShellErrorTitle'));
    },
  });

  const readiness = faceReadinessQuery.data;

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

      {/* Face Biometric Readiness */}
      <ClayCard variant="raised" style={s.sectionCard}>
        <View style={s.rowBetween}>
          <Text style={s.sectionTitle}>{t('modIdentityReadinessTitle')}</Text>
          <ClayBadge
            label={readiness?.ready ? t('modIdentityReadyBadge') : t('modIdentityPendingBadge')}
            variant={readiness?.ready ? 'success' : 'brass'}
          />
        </View>
        <Text style={s.mutedBody}>
          {readiness?.provider || 'ON_DEVICE_EMBEDDING'}
          {readiness?.modelName ? ` · ${readiness.modelName}` : ''}
        </Text>
      </ClayCard>

      {/* RFID Lookup & Assignment */}
      {canLookupRfid || canManageRfid ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>{t('opsRfidAssignTitle')}</Text>
          <ClayInput
            label={t('opsMilkRfidUidLabel')}
            value={cardUid}
            onChangeText={setCardUid}
            placeholder="RFID-00412"
          />
          {lookupResult ? (
            <View style={s.previewBox}>
              <Text style={s.previewText}>{lookupResult}</Text>
            </View>
          ) : null}
          {canLookupRfid ? (
            <ClayButton
              title={lookupMutation.isPending ? t('opsProcessingLabel') : t('opsMilkLookupRfidBtn')}
              onPress={() => lookupMutation.mutate()}
              variant="outline"
              size="sm"
              disabled={isOffline || lookupMutation.isPending}
            />
          ) : null}

          {canManageRfid ? (
            <>
              <ClayInput
                label={t('opsSelectFarmerLabel')}
                value={farmerSearch}
                onChangeText={setFarmerSearch}
                placeholder={t('modFarmersSearchPlaceholder')}
              />
              {(farmerQuery.data || []).map((f) => (
                <Pressable
                  key={f.id}
                  onPress={() => setSelectedFarmer(f)}
                  style={[s.listRow, selectedFarmer?.id === f.id && s.listRowSelected]}
                >
                  <View style={s.listRowMain}>
                    <Text style={s.rowTitle}>{f.fullName}</Text>
                    <Text style={s.rowMeta}>{f.farmerCode}</Text>
                  </View>
                  <ClayBadge label={f.status} variant="sage" />
                </Pressable>
              ))}
              {selectedFarmer ? (
                <View style={s.previewBox}>
                  <Text style={s.previewText}>
                    {selectedFarmer.fullName} ({selectedFarmer.farmerCode})
                  </Text>
                </View>
              ) : null}
              <ClayButton
                title={assignMutation.isPending ? t('opsProcessingLabel') : t('opsRfidAssignBtn')}
                onPress={() => assignMutation.mutate()}
                variant="primary"
                size="md"
                disabled={isOffline || !selectedFarmer || assignMutation.isPending}
              />
            </>
          ) : null}
        </ClayCard>
      ) : null}

      {/* Registered RFID Cards & Lost / Unassign */}
      {(cardsQuery.data || []).length > 0 ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          {(cardsQuery.data || []).map((card) => {
            const isSel = selectedCard?.id === card.id;
            return (
              <Pressable
                key={card.id}
                onPress={() => setSelectedCard(card)}
                style={[s.listRow, isSel && s.listRowSelected]}
              >
                <View style={s.listRowMain}>
                  <Text style={s.rowTitle}>{card.cardUid}</Text>
                  <Text style={s.rowMeta}>
                    {card.customerName || 'Unassigned'}
                    {card.customerCode ? ` (${card.customerCode})` : ''}
                  </Text>
                </View>
                <ClayBadge
                  label={card.status}
                  variant={card.status === 'ACTIVE' ? 'success' : 'pending'}
                />
              </Pressable>
            );
          })}

          {canManageRfid && selectedCard ? (
            <>
              <ClayInput
                label={t('opsReasonLabel')}
                value={cardActionReason}
                onChangeText={setCardActionReason}
                placeholder="Reason"
              />
              <View style={s.actionRow}>
                <ClayButton
                  title={t('opsRfidMarkLostBtn')}
                  onPress={() => markLostMutation.mutate()}
                  variant="secondary"
                  size="sm"
                  disabled={isOffline || markLostMutation.isPending}
                />
                <ClayButton
                  title={t('opsRfidUnassignBtn')}
                  onPress={() => unassignMutation.mutate()}
                  variant="outline"
                  size="sm"
                  disabled={isOffline || unassignMutation.isPending}
                />
              </View>
            </>
          ) : null}
        </ClayCard>
      ) : null}

      {/* Direct Farmer Directory Link */}
      <ClayCard variant="raised" style={s.sectionCard}>
        <Text style={s.sectionTitle}>{t('modIdentityEnrollmentEntryTitle')}</Text>
        {canFarmers ? (
          <ClayButton
            title={t('modIdentityOpenFarmersDir')}
            onPress={() => navigateGuarded('/(staff)/module/farmers')}
            variant="outline"
            size="md"
          />
        ) : (
          <Text style={s.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
        )}
      </ClayCard>
    </>
  );
};

// =============================================================================
// Settings Module View
// =============================================================================

const HARDWARE_READING_MAX_AGE_MS = 60_000;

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

export interface SettingsModuleViewProps {
  session: StaffModuleSession;
  gates: StaffModuleQueryGates;
  isWide?: boolean;
  dairyTitle: string;
  roleLabel: string;
  scopeSubtitle: string;
  activeSessionQuery?: {
    data?: ActiveSessionOverview;
    isLoading: boolean;
    isError: boolean;
    refetch: () => Promise<unknown>;
  };
  navigateGuarded: (route: string) => void;
}

export const SettingsModuleView: React.FC<SettingsModuleViewProps> = ({
  session,
  gates,
  isWide = false,
  dairyTitle,
  roleLabel,
  scopeSubtitle,
  activeSessionQuery,
  navigateGuarded,
}) => {
  const { locale, setLocale, t } = useCustomerTranslation();
  const { isOffline } = useBusinessOnlineStatus();
  const permissions = session?.permissions || [];
  const canReadRoster = canReadDairyStaff(permissions);
  const canOpenScan = canAccessStaffTab(permissions, 'scan');
  const activeData = activeSessionQuery?.data;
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
  const activeQtyText = !activeData?.activeSession
    ? '—'
    : !activeData.activeSession.isQuantityAggregateSafe ||
      activeData.activeSession.totalQuantity === null
    ? t('dashboardKpiMixedUnitsValue')
    : `${formatMilkQuantity(activeData.activeSession.totalQuantity)} ${
        activeData.activeSession.quantityUnitSuffix || ''
      }`.trim();

  const [encryptionStatus, setEncryptionStatus] = useState<AtRestEncryptionStatus | null>(null);

  useEffect(() => {
    try {
      const db = new OfflineDatabase();
      setEncryptionStatus(db.getEncryptionStatus());
    } catch {
      setEncryptionStatus(null);
    }
  }, []);

  const measurementQuery = useQuery({
    queryKey: ['phase6-settings-measurement', session?.dairyId, gates.dataScope.verifiedCenterId],
    enabled: Boolean(session?.token && session?.dairyId && !isOffline),
    staleTime: 60_000,
    queryFn: () =>
      dairyBusinessService.getDairyMeasurementConfig(
        session?.dairyId as string,
        gates.dataScope.isOrganizationWide ? null : gates.dataScope.verifiedCenterId
      ),
  });

  const staffRosterQuery = useQuery({
    queryKey: ['phase6-settings-staff-roster', session?.dairyId],
    enabled: Boolean(
      session?.token && gates.dataScope.isOrganizationWide && canReadRoster && !isOffline
    ),
    staleTime: 60_000,
    queryFn: () => dairyBusinessService.listDairyStaff(),
  });

  const localeChoices: { code: CustomerLocale; label: string }[] = [
    { code: 'en', label: 'English' },
    { code: 'mr', label: 'मराठी' },
    { code: 'kn', label: 'ಕನ್ನಡ' },
  ];

  const cfg = measurementQuery.data;

  return (
    <>
      <OfflineSensitiveNoticeBanner />

      <ClayCard variant="raised" style={s.sectionCard}>
        <Text style={s.sectionTitle}>{t('modSettingsWorkspaceTitle')}</Text>
        <View style={s.listRow}>
          <Text style={s.rowMeta}>{t('staffModuleDairyLabel')}</Text>
          <Text style={s.rowTitle}>{dairyTitle}</Text>
        </View>
        <View style={s.listRow}>
          <Text style={s.rowMeta}>{t('staffModuleRoleLabel')}</Text>
          <ClayBadge label={roleLabel} variant="forest" />
        </View>
        <View style={s.listRow}>
          <Text style={s.rowMeta}>{t('staffModuleScopeLabel')}</Text>
          <Text style={s.rowTitle}>
            {gates.dataScope.isOrganizationWide ? t('modShellScopeOrgWide') : scopeSubtitle}
          </Text>
        </View>
      </ClayCard>

      <ClayCard variant="raised" style={s.sectionCard}>
        <Text style={s.sectionTitle}>{t('modSettingsLanguageTitle')}</Text>
        <View style={s.chipRow}>
          {localeChoices.map((choice) => {
            const active = locale === choice.code;
            return (
              <Pressable
                key={choice.code}
                onPress={() => setLocale(choice.code)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={t('brandSwitchLanguageA11y', { language: choice.label })}
                style={[s.pill, active && s.pillActive]}
              >
                <Text style={[s.pillText, active && s.pillTextActive]}>{choice.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </ClayCard>

      {/* Live Global Capture & Shift Window Config */}
      {cfg ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>{t('opsSettingsMeasurementTitle')}</Text>
          <View style={s.listRow}>
            <Text style={s.rowMeta}>
              Global Capture v{cfg.versionNumber ?? 1} · FAT {cfg.fatEnabled ? 'On' : 'Off'} · SNF {cfg.snfEnabled ? 'On' : 'Off'} · CLR {cfg.degreeEnabled ? 'On' : 'Off'} ({cfg.measurementUnit || 'LITERS'})
            </Text>
            <ClayBadge label={cfg.source} variant="sage" />
          </View>
          <Text style={s.rowMeta}>
            Pricing Axes: Governed independently per milk category (COW / BUFFALO) by each active approved Rate Chart
          </Text>
          <Text style={s.rowMeta}>
            MORNING {cfg.morningShiftStartHour}:00–{cfg.morningShiftEndHour}:00 · EVENING{' '}
            {cfg.eveningShiftStartHour}:00–{cfg.eveningShiftEndHour}:00
          </Text>
        </ClayCard>
      ) : null}

      {/* Dairy Staff Roster (Org-Wide Permitted Only) */}
      {gates.dataScope.isOrganizationWide && canReadRoster && (staffRosterQuery.data || []).length > 0 ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>{t('opsSettingsStaffRosterTitle')}</Text>
          {(staffRosterQuery.data || []).slice(0, 10).map((st) => (
            <View key={st.id} style={s.listRow}>
              <View style={s.listRowMain}>
                <Text style={s.rowTitle}>{st.fullName}</Text>
                <Text style={s.rowMeta}>
                  {st.role}
                  {st.centerName ? ` · ${st.centerName}` : ''}
                </Text>
              </View>
              <ClayBadge
                label={st.status}
                variant={st.status === 'ACTIVE' ? 'success' : 'pending'}
              />
            </View>
          ))}
        </ClayCard>
      ) : null}

      {/* Honest Offline Storage Security Capability (Phase 5.7) */}
      {encryptionStatus ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>{t('opsSettingsOfflineSecTitle')}</Text>
          <Text style={s.rowMeta}>
            {encryptionStatus.encryptionAlgorithm || 'NONE'} · {encryptionStatus.keyManagementProvider}
          </Text>
          <ClayBadge
            label={
              encryptionStatus.strictNonSensitiveAllowlistEnforced
                ? 'STRICT ALLOWLIST ENFORCED'
                : 'ENCRYPTED'
            }
            variant="brass"
          />
          {!encryptionStatus.isHardwareBackedEncryption ? (
            <Text style={s.hintBody}>{t('opsSettingsWebXssDisclaimer')}</Text>
          ) : null}
        </ClayCard>
      ) : null}

      {/* Active Shift Status (moved from Collection tab to Configuration) */}
      <ClayCard variant="raised" style={s.sectionCard}>
        <View style={s.rowBetween}>
          <Text style={s.sectionTitle}>{t('modMilkActiveShiftHeading')}</Text>
          <ClayBadge
            label={shiftStatusLabel}
            variant={activeData?.isCollectionOpen ? 'success' : 'neutral'}
          />
        </View>
        {!gates.canQueryActiveSession || !activeSessionQuery ? (
          <Text style={s.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
        ) : activeSessionQuery.isLoading ? (
          <Text style={s.mutedBody}>{t('modShellLoadingData')}</Text>
        ) : activeSessionQuery.isError ? (
          <View style={s.actionRow}>
            <Text style={s.mutedBody}>{t('modShellErrorTitle')}</Text>
            <ClayButton
              title={t('modShellRetryBtn')}
              onPress={() => void activeSessionQuery.refetch()}
              variant="outline"
              size="sm"
              disabled={isOffline}
            />
          </View>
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

      {/* Analyzer, Scale & Printer Status (moved from Collection tab to Configuration) */}
      <ClayCard variant="raised" style={s.sectionCard}>
        <View style={s.rowBetween}>
          <Text style={[s.sectionTitle, { flexShrink: 1 }]}>
            {t('modMilkHardwareStatusTitle')}
          </Text>
          <ClayBadge
            label={
              hwSnap.esp32.connectionState === 'CONNECTED'
                ? 'CONNECTED'
                : caps.nativeTransportLinked
                ? 'READY'
                : t('modHwBridgeTrustUnverified')
            }
            variant={hwSnap.esp32.connectionState === 'CONNECTED' ? 'forest' : 'brass'}
          />
        </View>
        <Text style={s.mutedBody}>{t('modMilkHardwareUnavailable')}</Text>
        <Text style={[s.rowMeta, { lineHeight: 17 }]}>
          Transport: BLE {caps.bleNativeModuleAvailable ? 'API' : 'N/A'} · USB{' '}
          {caps.usbSerialNativeModuleAvailable ? 'API' : 'N/A'} · Printer{' '}
          {caps.bluetoothPrinterNativeModuleAvailable ? 'API' : 'N/A'} · Physical Verified: No
        </Text>
        <Text style={[s.rowMeta, { lineHeight: 17 }]}>
          Fresh Scale:{' '}
          {freshScale
            ? `${freshScale.weight ?? '—'} ${freshScale.unit} (${freshScale.stability})`
            : 'None'}{' '}
          · Fresh Analyzer:{' '}
          {freshAnalyzer
            ? `FAT ${freshAnalyzer.channels.fat.rawToken ?? '—'} / SNF ${
                freshAnalyzer.channels.snf.rawToken ?? '—'
              } / CLR ${freshAnalyzer.channels.clr.rawToken ?? '—'}`
            : 'None'}
        </Text>
      </ClayCard>

      <HardwareDiagnosticsPanel
        session={session}
        verifiedCenterId={gates.dataScope.verifiedCenterId}
      />

      <ClayCard variant="raised" style={s.sectionCard}>
        <Text style={s.sectionTitle}>{t('modSettingsPermissionsTitle')}</Text>
        <View style={s.chipRow}>
          {permissions.slice(0, 12).map((p) => (
            <ClayBadge key={p} label={p} variant="sage" />
          ))}
        </View>
        <ClayButton
          title={t('modSettingsSecurityEntry')}
          onPress={() => navigateGuarded('/(staff)/security')}
          variant="primary"
          size="md"
        />
        <Text style={s.hintBody}>{t('modSettingsHardwarePreview')}</Text>
      </ClayCard>
    </>
  );
};
