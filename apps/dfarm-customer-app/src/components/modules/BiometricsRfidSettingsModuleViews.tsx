import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClayBadge, ClayButton, ClayCard, ClayInput } from '../../design-system';
import { HardwareDiagnosticsPanel } from './HardwareDiagnosticsPanel';
import {
  OfflineSensitiveNoticeBanner,
  OperationFeedbackBanner,
  useBusinessOnlineStatus,
} from '../BusinessOperationFeedback';
import {
  canAccessStaffModule,
  canLookupRfidCards,
  canManageRfidCards,
  canReadDairyStaff,
} from '../../features/auth/unified/permissions';
import {
  parseCustomerDirectoryPayload,
  type FaceReadinessReadData,
  type StaffModuleQueryGates,
  type StaffModuleSession,
} from '../../features/dashboard/useStaffModuleData';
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

export interface SettingsModuleViewProps {
  session: StaffModuleSession;
  gates: StaffModuleQueryGates;
  dairyTitle: string;
  roleLabel: string;
  scopeSubtitle: string;
  navigateGuarded: (route: string) => void;
}

export const SettingsModuleView: React.FC<SettingsModuleViewProps> = ({
  session,
  gates,
  dairyTitle,
  roleLabel,
  scopeSubtitle,
  navigateGuarded,
}) => {
  const { locale, setLocale, t } = useCustomerTranslation();
  const { isOffline } = useBusinessOnlineStatus();
  const permissions = session?.permissions || [];
  const canReadRoster = canReadDairyStaff(permissions);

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

      {/* Live Measurement & Shift Window Config */}
      {cfg ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>{t('opsSettingsMeasurementTitle')}</Text>
          <View style={s.listRow}>
            <Text style={s.rowMeta}>{t('opsMilkConfigLine', { mode: cfg.pricingAxesMode })}</Text>
            <ClayBadge label={cfg.source} variant="sage" />
          </View>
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
