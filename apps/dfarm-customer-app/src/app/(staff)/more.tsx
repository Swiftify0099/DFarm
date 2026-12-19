import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
  ClayBadge,
  ClayButton,
  ClayCard,
  ClayInput,
  ClayModal,
} from '../../design-system';
import {
  ChevronRightIcon,
  RoleHouseIcon,
  SecurityShieldSolidIcon,
  SyncArrowsIcon,
} from '../../assets/vectors/DashboardIcons';
import { renderStaffModuleIcon } from '../../components/StaffShellViews';
import { ContextSwitchModal } from '../../components/ContextSwitchModal';
import { LanguageSelectorBar } from '../../components/LanguageSelectorBar';
import { PrivacyDeletionModal } from '../../components/LegalPrivacyDeletionViews';
import { useAuth } from '../../features/auth/useAuth';
import { useUnifiedAuth } from '../../features/auth/unified/useUnifiedAuth';
import { useMobileDevices } from '../../features/devices/useMobileDevices';
import { useStaffConnectivity } from '../../features/realtime/useStaffConnectivity';
import { resolveStaffDataScope } from '../../features/auth/unified/dataScope';
import {
  canAccessStaffModule,
  canReadActiveSession,
  getRoleDisplayTranslationKey,
  getVisibleStaffModules,
  hasEffectivePermission,
} from '../../features/auth/unified/permissions';
import {
  parseActiveSessionPayload,
  type ActiveSessionOverview,
} from '../../features/dashboard/useRoleHomeData';
import { apiClient } from '../../services/api-client';
import {
  detectExpoHardwareCapabilities,
  sharedCollectionHardwareOrchestrator,
} from '../../hardware/collectionHardwareService';
import {
  formatLocalizedDateTime,
  formatLocalizedTime,
} from '../../features/i18n/formatters';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import { customerOperationsService } from '../../services/operations.service';

function getUserInitials(name?: string | null): string {
  const clean = String(name || 'DF').trim();
  if (!clean) return 'DF';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] || ''}${parts[parts.length - 1]![0] || ''}`.toUpperCase();
}

function maskPhoneNumber(phone?: string | null): string | null {
  if (!phone) return null;
  const digits = String(phone).replace(/\D/g, '');
  if (digits.length < 4) return null;
  return `••••••${digits.slice(-4)}`;
}

function maskDeviceIdSafe(raw?: string | null): string {
  const clean = String(raw || '').trim();
  if (!clean) return '—';
  if (/[•*]/.test(clean) || clean.includes('...')) {
    return clean;
  }
  if (clean.length <= 4) {
    return `••••${clean}`;
  }
  return `••••${clean.slice(-4)}`;
}

export default function StaffMoreScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const { availableContexts, logout } = useUnifiedAuth({
    enableContextsQuery: Boolean(session?.token),
  });
  const {
    devicesData,
    activeDevices,
    revokedDevices,
    isLoadingDevices,
    devicesError,
    refetchDevices,
  } = useMobileDevices(Boolean(session?.token));
  const {
    status: connectivityStatus,
    latencyMs,
    lastCheckedAt,
    checkConnection,
  } = useStaffConnectivity(Boolean(session?.token));
  const { locale, t } = useCustomerTranslation();

  const [switchModalOpen, setSwitchModalOpen] = useState(false);
  const [privacyModalOpen, setPrivacyModalOpen] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteSubject, setDeleteSubject] = useState('');
  const [deleteDesc, setDeleteDesc] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteSuccess, setDeleteSuccess] = useState<string | null>(null);

  const permissions = session?.permissions || [];
  const visibleModules = getVisibleStaffModules(permissions);
  const canOpenSupport = canAccessStaffModule(permissions, 'support');
  const canOpenSettings = canAccessStaffModule(permissions, 'settings');
  const canQueryShiftStatus =
    Boolean(session?.token) &&
    canReadActiveSession(permissions) &&
    connectivityStatus !== 'OFFLINE';
  const canCreateDeletionTicket = hasEffectivePermission(permissions, [
    'helpdesk:create',
    'helpdesk:manage',
    'ledger:read',
  ]);

  const roleLabel = t(getRoleDisplayTranslationKey(session?.role));
  const displayName = session?.fullName?.trim() || roleLabel;
  const initials = getUserInitials(displayName);
  const maskedMobile = maskPhoneNumber(session?.phoneNumber);
  const dataScope = resolveStaffDataScope(session);

  const activeShiftQuery = useQuery<ActiveSessionOverview>({
    queryKey: ['staff-profile-active-session', session?.dairyId, dataScope.verifiedCenterId],
    enabled: Boolean(
      canQueryShiftStatus &&
        dataScope.isValid &&
        (dataScope.isOrganizationWide || dataScope.verifiedCenterId)
    ),
    staleTime: 30_000,
    queryFn: async () => {
      const url = dataScope.verifiedCenterId
        ? `/collections/sessions/active?centerId=${encodeURIComponent(dataScope.verifiedCenterId)}`
        : '/collections/sessions/active';
      const res = await apiClient.get(url);
      return parseActiveSessionPayload(res.data);
    },
  });
  const activeShiftData = activeShiftQuery.data;
  const hwSnap = sharedCollectionHardwareOrchestrator.getDiagnosticsSnapshot();
  const hwCaps = detectExpoHardwareCapabilities();

  const selectableContexts = availableContexts?.selectableContexts || [];
  const selectableCount = selectableContexts.length;
  const activeContext =
    selectableContexts.find(
      (ctx) =>
        ctx.actorType === session?.actorType &&
        ctx.organizationId === session?.dairyId &&
        ctx.role === session?.role &&
        (ctx.centerId ?? null) === (session?.centerId ?? null)
    ) ||
    selectableContexts.find(
      (ctx) =>
        ctx.actorType === session?.actorType &&
        ctx.organizationId === session?.dairyId &&
        ctx.role === session?.role
    ) ||
    null;

  const activeDairyName =
    session?.dairyName || activeContext?.dairyName || t('ctxModalDairyFallback');
  const activeDairyCode = session?.dairyCode || activeContext?.dairyCode || null;
  const activeCenterName =
    session?.centerName || activeContext?.centerName || t('staffAllCentersScope');

  const currentDevice = activeDevices.find((d) => d.isCurrentDevice) || null;
  const revokedCurrentDevice = revokedDevices.find((d) => d.isCurrentDevice) || null;
  const currentDeviceSlotLabel =
    currentDevice?.slot === 'SECONDARY'
      ? t('commonSecondaryBadge')
      : currentDevice?.slot === 'PRIMARY'
      ? t('commonPrimaryBadge')
      : revokedCurrentDevice?.slot === 'SECONDARY'
      ? t('commonSecondaryBadge')
      : revokedCurrentDevice?.slot === 'PRIMARY'
      ? t('commonPrimaryBadge')
      : t('staffProfNotAvailable');

  const connectivityBadge =
    connectivityStatus === 'ONLINE'
      ? { label: t('syncStatusOnline'), variant: 'success' as const, color: DFARM_COLORS.success }
      : connectivityStatus === 'OFFLINE'
      ? { label: t('syncStatusOffline'), variant: 'error' as const, color: DFARM_COLORS.error }
      : { label: t('syncStatusChecking'), variant: 'warning' as const, color: DFARM_COLORS.warning };

  const deletionTicketMutation = useMutation({
    mutationFn: async () => {
      if (deleteSubject.trim().length < 3) {
        throw new Error(t('supportCreateSubjectLabel') + ': min 3');
      }
      if (deleteDesc.trim().length < 5) {
        throw new Error(t('supportCreateDescLabel') + ': min 5');
      }
      return customerOperationsService.createSupportTicket({
        category: 'ACCOUNT_ACCESS',
        priority: 'HIGH',
        subject: deleteSubject.trim(),
        description: deleteDesc.trim(),
      });
    },
    onSuccess: async (tkt) => {
      setDeleteModalOpen(false);
      setDeleteError(null);
      setDeleteSuccess(`#${tkt.ticketNumber}`);
      await queryClient.invalidateQueries({ queryKey: ['staff-support-inbox'] });
    },
    onError: (err: any) => {
      setDeleteError(err?.message || 'Failed to submit deletion request.');
    },
  });

  const openDeletionRequest = () => {
    setDeleteSubject(t('farmerProfDeletePrefillSubject'));
    setDeleteDesc(t('farmerProfDeletePrefillDesc'));
    setDeleteError(null);
    setDeleteModalOpen(true);
  };

  const handleLogout = async () => {
    await logout();
    router.replace('/(auth)/unified-login' as any);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.inner}>
          <View style={styles.headingBlock}>
            <Text style={styles.title}>{t('staffProfTitle')}</Text>
            <Text style={styles.subtitle}>{t('staffProfSubtitle')}</Text>
          </View>

          {/* 1. Profile Identity */}
          <ClayCard variant="raised" style={styles.card}>
            <Text style={styles.sectionTitle}>{t('staffProfIdentityTitle')}</Text>
            <View style={styles.identityHeader}>
              <View style={styles.avatarCircle}>
                <Text style={styles.avatarInitials}>{initials}</Text>
              </View>
              <View style={styles.identityCopy}>
                <Text style={styles.identityName} numberOfLines={2}>
                  {displayName}
                </Text>
                <View style={styles.badgeRow}>
                  <ClayBadge
                    label={roleLabel}
                    variant="forest"
                    icon={<RoleHouseIcon size={12} color={DFARM_COLORS.brassPale} />}
                  />
                  <ClayBadge label={t('staffContextBadge')} variant="sage" />
                </View>
              </View>
            </View>
            <View style={styles.infoGrid}>
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>{t('staffProfFullNameLabel')}</Text>
                <Text style={styles.infoValue}>
                  {session?.fullName?.trim() || t('staffProfNotAvailable')}
                </Text>
              </View>
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>{t('staffProfRoleLabel')}</Text>
                <Text style={styles.infoValue}>{roleLabel}</Text>
              </View>
              {maskedMobile ? (
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>{t('staffProfMobileLabel')}</Text>
                  <Text style={styles.infoValue}>{maskedMobile}</Text>
                </View>
              ) : null}
            </View>
          </ClayCard>

          {/* 2. Current Dairy Account */}
          <ClayCard variant="raised" style={styles.card}>
            <View style={styles.rowBetween}>
              <Text style={styles.sectionTitle}>{t('staffProfDairyCardTitle')}</Text>
              <ClayBadge label={t('commonActiveBadge')} variant="success" />
            </View>
            <View style={styles.infoGrid}>
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>{t('staffProfDairyLabel')}</Text>
                <Text style={styles.infoValue}>
                  {activeDairyName}
                  {activeDairyCode ? ` (${activeDairyCode})` : ''}
                </Text>
              </View>
              {activeDairyCode ? (
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>{t('ctxModalCodePrefix')}</Text>
                  <Text style={styles.infoValue}>{activeDairyCode}</Text>
                </View>
              ) : null}
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>{t('staffProfCenterLabel')}</Text>
                <Text style={styles.infoValue}>{activeCenterName}</Text>
              </View>
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>{t('staffProfAccountScopeLabel')}</Text>
                <ClayBadge
                  label={
                    dataScope.isOrganizationWide
                      ? t('modShellScopeOrgWide')
                      : t('modShellScopeCenterBound')
                  }
                  variant={dataScope.isOrganizationWide ? 'forest' : 'sage'}
                />
              </View>
            </View>
          </ClayCard>

          {/* 3. Switch Account (only when >1 authorized selectable context exists) */}
          {selectableCount > 1 ? (
            <ClayCard variant="raised" style={styles.card}>
              <Text style={styles.sectionTitle}>{t('staffProfSwitchTitle')}</Text>
              <Text style={styles.metaText}>
                {t('staffProfSwitchDesc', { count: selectableCount })}
              </Text>
              <ClayButton
                title={t('switchContextAction')}
                variant="brass"
                size="md"
                onPress={() => setSwitchModalOpen(true)}
              />
            </ClayCard>
          ) : null}

          {/* 4. Current Device and Security */}
          <ClayCard variant="raised" style={styles.card}>
            <View style={styles.rowBetween}>
              <View style={styles.titleWithIcon}>
                <SecurityShieldSolidIcon size={18} color={DFARM_COLORS.forest} />
                <Text style={styles.sectionTitle}>{t('staffProfDeviceTitle')}</Text>
              </View>
              {currentDevice ? (
                <ClayBadge label={t('thisDeviceBadge')} variant="success" />
              ) : revokedCurrentDevice ? (
                <ClayBadge label={t('commonRevokedBadge')} variant="error" />
              ) : null}
            </View>

            {isLoadingDevices && !devicesData ? (
              <View style={styles.stateBox}>
                <ActivityIndicator size="small" color={DFARM_COLORS.forest} />
                <Text style={styles.metaText}>{t('staffProfDeviceLoading')}</Text>
              </View>
            ) : devicesError ? (
              <View style={[styles.stateBox, styles.errorBox]}>
                <Text style={styles.errorText}>{t('staffProfDeviceError')}</Text>
                <ClayButton
                  title={t('modShellRetryBtn')}
                  variant="outline"
                  size="sm"
                  onPress={() => {
                    refetchDevices();
                  }}
                />
              </View>
            ) : revokedCurrentDevice ? (
              <View style={[styles.stateBox, styles.errorBox]}>
                <Text style={styles.errorText}>{t('staffProfDeviceRevoked')}</Text>
                <View style={styles.infoGrid}>
                  <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>{t('staffProfDeviceSlotLabel')}</Text>
                    <Text style={styles.infoValue}>{currentDeviceSlotLabel}</Text>
                  </View>
                  <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>{t('staffProfDeviceIdLabel')}</Text>
                    <Text style={styles.infoValue}>
                      {maskDeviceIdSafe(revokedCurrentDevice.maskedInstallationId)}
                    </Text>
                  </View>
                </View>
              </View>
            ) : activeDevices.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.metaText}>{t('staffProfDeviceEmpty')}</Text>
              </View>
            ) : !currentDevice ? (
              <View style={styles.emptyBox}>
                <Text style={styles.metaText}>{t('staffProfDeviceNotCurrent')}</Text>
              </View>
            ) : (
              <View style={styles.infoGrid}>
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>{t('staffProfDeviceSlotLabel')}</Text>
                  <ClayBadge
                    label={currentDeviceSlotLabel}
                    variant={currentDevice.slot === 'PRIMARY' ? 'forest' : 'sage'}
                  />
                </View>
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>{t('staffProfDeviceModelLabel')}</Text>
                  <Text style={styles.infoValue}>
                    {currentDevice.deviceName}
                    {currentDevice.deviceModel && currentDevice.deviceModel !== currentDevice.deviceName
                      ? ` · ${currentDevice.deviceModel}`
                      : ''}
                  </Text>
                </View>
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>{t('staffProfDevicePlatformLabel')}</Text>
                  <Text style={styles.infoValue}>{currentDevice.platform}</Text>
                </View>
                {currentDevice.osVersion ? (
                  <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>{t('staffProfDeviceOsLabel')}</Text>
                    <Text style={styles.infoValue}>{currentDevice.osVersion}</Text>
                  </View>
                ) : null}
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>{t('staffProfDeviceIdLabel')}</Text>
                  <Text style={styles.infoValue}>
                    {maskDeviceIdSafe(currentDevice.maskedInstallationId)}
                  </Text>
                </View>
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>{t('registeredOnLabel')}</Text>
                  <Text style={styles.infoValue}>
                    {formatLocalizedDateTime(currentDevice.registeredAt, locale)}
                  </Text>
                </View>
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>{t('lastActiveLabel')}</Text>
                  <Text style={styles.infoValue}>
                    {formatLocalizedDateTime(currentDevice.lastSeenAt, locale)}
                  </Text>
                </View>
              </View>
            )}

            <ClayButton
              title={t('shellOpenSecurityBtn')}
              variant="outline"
              size="md"
              onPress={() => router.push('/(staff)/security' as any)}
            />
          </ClayCard>

          {/* 5. Connectivity and Sync */}
          <ClayCard variant="raised" style={styles.card}>
            <View style={styles.rowBetween}>
              <View style={styles.titleWithIcon}>
                <SyncArrowsIcon size={18} color={connectivityBadge.color} />
                <Text style={styles.sectionTitle}>{t('staffProfConnectivityTitle')}</Text>
              </View>
              <ClayBadge
                label={connectivityBadge.label}
                variant={connectivityBadge.variant}
              />
            </View>
            <View style={styles.infoGrid}>
              {connectivityStatus === 'ONLINE' && typeof latencyMs === 'number' ? (
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>{t('staffProfLatencyLabel')}</Text>
                  <Text style={styles.infoValue}>{`${latencyMs} ms`}</Text>
                </View>
              ) : null}
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>{t('syncCheckedPrefix')}</Text>
                <Text style={styles.infoValue}>
                  {lastCheckedAt ? formatLocalizedTime(lastCheckedAt, locale) : '—'}
                </Text>
              </View>
            </View>
            <ClayButton
              title={t('staffProfRefreshStatusBtn')}
              variant="outline"
              size="sm"
              loading={connectivityStatus === 'CHECKING'}
              onPress={() => {
                checkConnection();
              }}
            />
          </ClayCard>

          {/* 5b. Configuration (Active Shift Status & Hardware Summary) */}
          <ClayCard variant="raised" style={styles.card}>
            <View style={styles.rowBetween}>
              <Text style={styles.sectionTitle}>Configuration</Text>
              <ClayBadge
                label={
                  activeShiftData?.isCollectionOpen
                    ? t('roleHomeSupervisorStatusOpen')
                    : t('roleHomeSupervisorStatusClosed')
                }
                variant={activeShiftData?.isCollectionOpen ? 'success' : 'neutral'}
              />
            </View>
            <View style={styles.infoGrid}>
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>{t('modMilkActiveShiftHeading')}</Text>
                <Text style={styles.infoValue}>
                  {activeShiftQuery.isLoading
                    ? t('modShellLoadingData')
                    : activeShiftData?.activeSession?.sessionCode ||
                      (activeShiftData?.isCollectionOpen
                        ? t('roleHomeSupervisorStatusOpen')
                        : t('roleHomeSupervisorStatusClosed'))}
                </Text>
              </View>
              {activeShiftData?.activeSession ? (
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>{t('roleHomeSupervisorKpiShiftStatus')}</Text>
                  <Text style={styles.infoValue}>
                    {activeShiftData.activeSession.shift}
                    {activeShiftData.businessDate ? ` · ${activeShiftData.businessDate}` : ''}
                  </Text>
                </View>
              ) : activeShiftData?.nextWindowLabel ? (
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>Next Shift</Text>
                  <Text style={styles.infoValue}>{activeShiftData.nextWindowLabel}</Text>
                </View>
              ) : null}
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>{t('modMilkHardwareStatusTitle')}</Text>
                <ClayBadge
                  label={
                    hwSnap.esp32.connectionState === 'CONNECTED'
                      ? 'CONNECTED'
                      : hwCaps.nativeTransportLinked
                      ? 'READY'
                      : t('modHwBridgeTrustUnverified')
                  }
                  variant={hwSnap.esp32.connectionState === 'CONNECTED' ? 'forest' : 'brass'}
                />
              </View>
            </View>
            <View style={styles.badgeRow}>
              {canReadActiveSession(permissions) ? (
                <ClayButton
                  title="Refresh Shift Status"
                  variant="outline"
                  size="sm"
                  disabled={connectivityStatus === 'OFFLINE' || activeShiftQuery.isFetching}
                  onPress={() => void activeShiftQuery.refetch()}
                />
              ) : null}
              {canOpenSettings ? (
                <ClayButton
                  title="Open Configuration & Hardware"
                  variant="secondary"
                  size="sm"
                  onPress={() => router.push('/(staff)/module/settings' as any)}
                />
              ) : null}
            </View>
          </ClayCard>

          {/* 6. Language */}
          <ClayCard variant="raised" style={styles.card}>
            <Text style={styles.sectionTitle}>{t('languageLabel')}</Text>
            <LanguageSelectorBar />
          </ClayCard>

          {/* 7. Authorized Modules and Permissions */}
          <ClayCard variant="raised" style={styles.card}>
            <Text style={styles.sectionTitle}>{t('shellAuthorizedNavTitle')}</Text>
            <Text style={styles.metaText}>{t('shellAuthorizedNavSubtitle')}</Text>

            {canOpenSupport ? (
              <ClayButton
                title={t('shellOpenSupportBtn')}
                variant="secondary"
                size="md"
                onPress={() => router.push('/(staff)/support' as any)}
              />
            ) : null}

            {visibleModules.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyTitle}>{t('shellNoModulesTitle')}</Text>
                <Text style={styles.metaText}>{t('shellNoModulesDesc')}</Text>
              </View>
            ) : (
              <View style={styles.moduleList}>
                {visibleModules.map((mod) => (
                  <Pressable
                    key={mod.id}
                    onPress={() => router.push(mod.route as any)}
                    accessibilityRole="button"
                    accessibilityLabel={t(mod.titleKey)}
                    style={({ pressed }) => [styles.moduleRow, pressed && styles.moduleRowPressed]}
                  >
                    <View style={styles.moduleIcon}>{renderStaffModuleIcon(mod.id, 22)}</View>
                    <View style={styles.moduleCopy}>
                      <Text style={styles.moduleTitle}>{t(mod.titleKey)}</Text>
                      <Text style={styles.moduleSub} numberOfLines={2}>
                        {t(mod.subtitleKey)}
                      </Text>
                    </View>
                    {mod.phaseStatus === 'GATE_4_5_SHELL' && (
                      <ClayBadge label="4.5" variant="sage" />
                    )}
                    <ChevronRightIcon size={16} color={DFARM_COLORS.muted} />
                  </Pressable>
                ))}
              </View>
            )}
          </ClayCard>

          <ClayCard variant="raised" style={styles.card}>
            <Text style={styles.sectionTitle}>{t('staffPermissionsHeading')}</Text>
            <View style={styles.permWrap}>
              {permissions.length > 0 ? (
                permissions.map((perm) => (
                  <View key={perm} style={styles.permChip}>
                    <Text style={styles.permText}>{perm}</Text>
                  </View>
                ))
              ) : (
                <Text style={styles.metaText}>{t('shellNoModulesDesc')}</Text>
              )}
            </View>
          </ClayCard>

          {/* 8. Privacy and Account */}
          <ClayCard variant="raised" style={styles.card}>
            <Text style={styles.sectionTitle}>{t('farmerProfPrivacySectionTitle')}</Text>
            <Text style={styles.metaText}>{t('farmerProfPrivacySummaryBody')}</Text>
            {deleteSuccess ? (
              <ClayBadge label={deleteSuccess} variant="success" />
            ) : null}
            <ClayButton
              title={t('farmerProfPrivacyPolicyBtn')}
              variant="outline"
              size="md"
              onPress={() => setPrivacyModalOpen(true)}
            />
            {canCreateDeletionTicket ? (
              <ClayButton
                title={t('farmerProfDeleteAccountBtn')}
                variant="secondary"
                size="md"
                onPress={openDeletionRequest}
              />
            ) : null}
          </ClayCard>

          {/* 9. Logout */}
          <ClayButton
            title={t('logoutBtnLabel')}
            variant="danger"
            size="lg"
            onPress={handleLogout}
          />
        </View>
      </ScrollView>

      <PrivacyDeletionModal
        visible={privacyModalOpen}
        onClose={() => setPrivacyModalOpen(false)}
        onRequestInAppDeletion={canCreateDeletionTicket ? openDeletionRequest : undefined}
      />

      <ClayModal
        visible={deleteModalOpen}
        onClose={() => setDeleteModalOpen(false)}
        title={t('farmerProfDeleteAccountBtn')}
        subtitle={t('supportCreateSubtitle')}
      >
        <View style={{ gap: 12 }}>
          <ClayInput
            label={t('supportCreateSubjectLabel')}
            value={deleteSubject}
            onChangeText={setDeleteSubject}
          />
          <ClayInput
            label={t('supportCreateDescLabel')}
            value={deleteDesc}
            onChangeText={setDeleteDesc}
            multiline
          />
          {deleteError ? <Text style={styles.metaText}>{deleteError}</Text> : null}
          <ClayButton
            title={
              deletionTicketMutation.isPending
                ? t('commonSubmitting')
                : t('supportCreateSubmitBtn')
            }
            loading={deletionTicketMutation.isPending}
            onPress={() => deletionTicketMutation.mutate()}
          />
        </View>
      </ClayModal>

      <ContextSwitchModal
        visible={switchModalOpen}
        onClose={() => setSwitchModalOpen(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: DFARM_COLORS.ivory,
  },
  content: {
    padding: 16,
    paddingBottom: 36,
  },
  inner: {
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
    gap: 14,
  },
  headingBlock: {
    gap: 2,
  },
  title: {
    ...DFARM_TYPOGRAPHY.h2,
    color: DFARM_COLORS.ink,
  },
  subtitle: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.muted,
  },
  card: {
    gap: 10,
  },
  rowBetween: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleWithIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  sectionTitle: {
    ...DFARM_TYPOGRAPHY.h3,
    color: DFARM_COLORS.ink,
    flexShrink: 1,
  },
  identityHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatarCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: DFARM_COLORS.forest,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    fontSize: 18,
    fontWeight: '800',
    color: DFARM_COLORS.brassPale,
  },
  identityCopy: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  identityName: {
    ...DFARM_TYPOGRAPHY.h3,
    color: DFARM_COLORS.ink,
    fontWeight: '800',
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  infoGrid: {
    backgroundColor: DFARM_COLORS.paperMuted,
    borderRadius: DFARM_RADIUS.sm,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    padding: 10,
    gap: 8,
  },
  infoRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  infoLabel: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.muted,
    fontWeight: '600',
  },
  infoValue: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.ink,
    fontWeight: '700',
    flexShrink: 1,
    textAlign: 'right',
  },
  metaText: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.muted,
    lineHeight: 19,
  },
  stateBox: {
    padding: 12,
    borderRadius: DFARM_RADIUS.sm,
    backgroundColor: DFARM_COLORS.paperMuted,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    gap: 8,
  },
  errorBox: {
    backgroundColor: DFARM_COLORS.errorBg,
    borderColor: DFARM_COLORS.errorBorder,
  },
  errorText: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.error,
    fontWeight: '600',
    lineHeight: 19,
  },
  emptyBox: {
    padding: 12,
    borderRadius: DFARM_RADIUS.sm,
    backgroundColor: DFARM_COLORS.paperMuted,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    gap: 4,
  },
  emptyTitle: {
    ...DFARM_TYPOGRAPHY.bodyLg,
    fontWeight: '700',
    color: DFARM_COLORS.ink,
  },
  moduleList: {
    gap: 4,
  },
  moduleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: DFARM_RADIUS.sm,
    borderBottomWidth: 1,
    borderBottomColor: DFARM_COLORS.rowDivider,
  },
  moduleRowPressed: {
    backgroundColor: DFARM_COLORS.sageSoft,
  },
  moduleIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: DFARM_COLORS.ivory,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moduleCopy: {
    flex: 1,
    minWidth: 0,
  },
  moduleTitle: {
    ...DFARM_TYPOGRAPHY.bodyLg,
    fontWeight: '700',
    color: DFARM_COLORS.ink,
  },
  moduleSub: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.muted,
  },
  permWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  permChip: {
    backgroundColor: DFARM_COLORS.paperMuted,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    borderRadius: DFARM_RADIUS.xs,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  permText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.ink,
    fontWeight: '600',
  },
});
