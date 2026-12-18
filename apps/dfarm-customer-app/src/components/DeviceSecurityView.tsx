import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
  ClayCard,
  ClayBadge,
  ClayButton,
  ClayModal,
  ClayInput,
} from '../design-system';
import { useMobileDevices } from '../features/devices/useMobileDevices';
import { formatLocalizedDateTime } from '../features/i18n/formatters';
import { type CustomerLocale, useCustomerTranslation } from '../features/i18n/useCustomerLanguage';
import { useAuth } from '../features/auth/useAuth';
import type { MaskedMobileDevice } from '../types/unifiedAuth';

function formatDeviceTimestamp(iso: string | undefined, locale: CustomerLocale): string {
  return formatLocalizedDateTime(iso, locale);
}

export interface DeviceSecurityViewProps {
  onRecoverPrimaryRoute?: string;
}

export const DeviceSecurityView: React.FC<DeviceSecurityViewProps> = () => {
  const router = useRouter();
  const { session } = useAuth();
  const { locale, t } = useCustomerTranslation();
  const {
    activeDevices,
    revokedDevices,
    alerts,
    unreadAlertsCount,
    maxDevices,
    isLoadingDevices,
    refetchDevices,
    revokeSecondary,
    isRevokingSecondary,
    markAlertRead,
  } = useMobileDevices(Boolean(session?.token));

  const [deviceToRevoke, setDeviceToRevoke] = useState<MaskedMobileDevice | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const primaryDevice = activeDevices.find((d) => d.slot === 'PRIMARY') || null;
  const secondaryDevice = activeDevices.find((d) => d.slot === 'SECONDARY') || null;
  const unreadAlerts = alerts.filter((a) => !a.isRead);

  const handleConfirmRevoke = async () => {
    if (!deviceToRevoke) return;
    setActionError(null);
    setActionSuccess(null);
    try {
      await revokeSecondary({
        deviceId: deviceToRevoke.id,
        reason: revokeReason.trim() || 'Revoked by account holder from Account Security',
      });
      setDeviceToRevoke(null);
      setRevokeReason('');
      setActionSuccess(t('secRevokeSuccessMsg'));
    } catch (err: any) {
      setActionError(err?.message || t('secRevokeFailedMsg'));
    }
  };

  const renderDeviceCard = (
    slotTitle: string,
    device: MaskedMobileDevice | null,
    isPrimarySlot: boolean
  ) => {
    return (
      <ClayCard variant="raised" style={styles.deviceCard}>
        <View style={styles.deviceHeaderRow}>
          <ClayBadge
            label={slotTitle}
            variant={isPrimarySlot ? 'orange' : 'cow'}
          />
          {device?.isCurrentDevice && (
            <ClayBadge label={t('thisDeviceBadge')} variant="success" />
          )}
        </View>

        {device ? (
          <View style={styles.deviceBody}>
            <Text style={styles.deviceModelTitle}>{device.deviceName}</Text>
            <Text style={styles.deviceMeta}>
              {device.deviceModel} · {device.platform}
              {device.osVersion ? ` (OS ${device.osVersion})` : ''} · ID {device.maskedInstallationId}
            </Text>

            <View style={styles.metaGrid}>
              <View style={styles.metaRow}>
                <Text style={styles.metaLabel}>{t('registeredOnLabel')}</Text>
                <Text style={styles.metaValue}>{formatDeviceTimestamp(device.registeredAt, locale)}</Text>
              </View>
              <View style={styles.metaRow}>
                <Text style={styles.metaLabel}>{t('lastActiveLabel')}</Text>
                <Text style={styles.metaValue}>{formatDeviceTimestamp(device.lastSeenAt, locale)}</Text>
              </View>
            </View>

            {isPrimarySlot ? (
              <ClayButton
                title={t('recoverPrimaryBtn')}
                variant="outline"
                size="md"
                onPress={() =>
                  router.push({
                    pathname: '/(auth)/device-recovery' as any,
                    params: { mobileNumber: session?.phoneNumber || '' },
                  })
                }
                style={styles.actionBtn}
              />
            ) : (
              <ClayButton
                title={t('revokeSecondaryBtn')}
                variant="danger"
                size="md"
                onPress={() => {
                  setActionError(null);
                  setDeviceToRevoke(device);
                }}
                style={styles.actionBtn}
              />
            )}
          </View>
        ) : (
          <View style={styles.emptySlotBox}>
            <Text style={styles.emptySlotText}>
              {isPrimarySlot
                ? t('secNoPrimaryBound')
                : t('secSlotOpenDesc')}
            </Text>
          </View>
        )}
      </ClayCard>
    );
  };

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={isLoadingDevices} onRefresh={() => { refetchDevices(); }} />
      }
    >
      {/* Person-wide Max 2 Policy Explanation */}
      <ClayCard variant="orange" style={styles.policyCard}>
        <View style={styles.policyHeader}>
          <Text style={styles.policyTitle}>
            {t('secActiveDevicesHeading')} ({activeDevices.length} / {maxDevices})
          </Text>
          <ClayBadge
            label={activeDevices.length >= maxDevices ? t('secMaxTwoActiveBadge') : t('secSlotAvailableBadge')}
            variant={activeDevices.length >= maxDevices ? 'warning' : 'success'}
          />
        </View>
        <Text style={styles.policyBody}>{t('deviceLimitPolicyExplain')}</Text>
      </ClayCard>

      {actionError && (
        <View style={styles.errorBanner}>
          <Text style={styles.errorBannerText}>{actionError}</Text>
        </View>
      )}
      {actionSuccess && (
        <View style={styles.successBanner}>
          <Text style={styles.successBannerText}>{actionSuccess}</Text>
        </View>
      )}

      {/* Unread New-Device Security Alerts */}
      {unreadAlertsCount > 0 && (
        <ClayCard variant="raised" style={styles.alertsCard}>
          <Text style={styles.sectionTitle}>
            {t('newDeviceAlertsTitle')} ({unreadAlertsCount})
          </Text>
          {unreadAlerts.map((alert) => (
            <View key={alert.id} style={styles.alertRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.alertTitle}>{alert.title}</Text>
                <Text style={styles.alertMessage}>{alert.message}</Text>
                <Text style={styles.alertTime}>{formatDeviceTimestamp(alert.createdAt, locale)}</Text>
              </View>
              <ClayButton
                title={t('dismissAlertBtn')}
                variant="outline"
                size="sm"
                onPress={() => markAlertRead(alert.id)}
              />
            </View>
          ))}
        </ClayCard>
      )}

      {isLoadingDevices && activeDevices.length === 0 ? (
        <ActivityIndicator size="large" color={DFARM_COLORS.primaryOrange} style={{ marginTop: 24 }} />
      ) : (
        <>
          {renderDeviceCard(t('primaryDeviceSlot'), primaryDevice, true)}
          {renderDeviceCard(t('secondaryDeviceSlot'), secondaryDevice, false)}
        </>
      )}

      {/* Lost Primary Device Recovery entry */}
      <ClayButton
        title={t('recoverPrimaryBtn')}
        variant="secondary"
        size="md"
        onPress={() =>
          router.push({
            pathname: '/(auth)/device-recovery' as any,
            params: { mobileNumber: session?.phoneNumber || '' },
          })
        }
        style={styles.recoveryTriggerBtn}
      />

      {/* Revocation Audit Summary */}
      {revokedDevices.length > 0 && (
        <ClayCard variant="inset" style={styles.historyCard}>
          <Text style={styles.historyHeading}>{t('secRecentRevokedTitle')}</Text>
          {revokedDevices.slice(0, 4).map((d) => (
            <View key={d.id} style={styles.historyRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.historyDevice}>
                  {d.deviceName} ({d.slot === 'PRIMARY' ? t('commonPrimaryBadge') : t('commonSecondaryBadge')})
                </Text>
                <Text style={styles.historyReason}>
                  {d.revocationReason || t('commonRevokedBadge')} · {formatDeviceTimestamp(d.revokedAt, locale)}
                </Text>
              </View>
              <ClayBadge label={t('commonRevokedBadge')} variant="neutral" />
            </View>
          ))}
        </ClayCard>
      )}

      <ClayModal
        visible={Boolean(deviceToRevoke)}
        onClose={() => setDeviceToRevoke(null)}
        title={t('revokeSecondaryBtn')}
        subtitle={
          deviceToRevoke
            ? t('secRevokeModalPrompt', {
                deviceName: deviceToRevoke.deviceName,
                maskedId: deviceToRevoke.maskedInstallationId,
              })
            : undefined
        }
      >
        <View style={{ gap: 12 }}>
          <ClayInput
            label={t('secRevokeReasonLabel')}
            placeholder={t('secRevokeReasonPlaceholder')}
            value={revokeReason}
            onChangeText={setRevokeReason}
          />
          <View style={styles.modalBtnRow}>
            <ClayButton
              title={t('commonCancel')}
              variant="outline"
              size="md"
              onPress={() => setDeviceToRevoke(null)}
              style={{ flex: 1 }}
            />
            <ClayButton
              title={t('secRevokeConfirmBtn')}
              variant="danger"
              size="md"
              loading={isRevokingSecondary}
              onPress={handleConfirmRevoke}
              style={{ flex: 1 }}
            />
          </View>
        </View>
      </ClayModal>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { padding: 16, paddingBottom: 36, gap: 14 },
  policyCard: { gap: 8 },
  policyHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  policyTitle: {
    ...DFARM_TYPOGRAPHY.h3,
    color: DFARM_COLORS.primaryText,
    flexShrink: 1,
  },
  policyBody: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.secondaryText,
    lineHeight: 19,
  },
  deviceCard: { gap: 10 },
  deviceHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  deviceBody: { gap: 8 },
  deviceModelTitle: {
    ...DFARM_TYPOGRAPHY.h3,
    color: DFARM_COLORS.primaryText,
  },
  deviceMeta: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.secondaryText,
  },
  metaGrid: {
    backgroundColor: DFARM_COLORS.surfaceInset,
    borderRadius: DFARM_RADIUS.sm,
    padding: 10,
    gap: 6,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  metaLabel: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.secondaryText,
  },
  metaValue: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '600',
    color: DFARM_COLORS.primaryText,
  },
  actionBtn: { marginTop: 4 },
  emptySlotBox: {
    paddingVertical: 14,
    paddingHorizontal: 10,
    backgroundColor: DFARM_COLORS.surfaceInset,
    borderRadius: DFARM_RADIUS.sm,
  },
  emptySlotText: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.secondaryText,
  },
  alertsCard: { gap: 10, borderColor: DFARM_COLORS.warning, borderWidth: 1 },
  sectionTitle: {
    ...DFARM_TYPOGRAPHY.bodyLg,
    fontWeight: '700',
    color: DFARM_COLORS.primaryText,
  },
  alertRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: DFARM_COLORS.border,
  },
  alertTitle: { ...DFARM_TYPOGRAPHY.bodyLg, fontWeight: '700', color: DFARM_COLORS.primaryText },
  alertMessage: { ...DFARM_TYPOGRAPHY.bodyMd, color: DFARM_COLORS.secondaryText, marginTop: 2 },
  alertTime: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.secondaryText, marginTop: 4 },
  recoveryTriggerBtn: { marginTop: 4 },
  historyCard: { gap: 8 },
  historyHeading: { ...DFARM_TYPOGRAPHY.bodyMd, fontWeight: '700', color: DFARM_COLORS.secondaryText },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: DFARM_COLORS.border,
    gap: 8,
  },
  historyDevice: { ...DFARM_TYPOGRAPHY.bodyMd, fontWeight: '700', color: DFARM_COLORS.primaryText },
  historyReason: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.secondaryText },
  errorBanner: {
    backgroundColor: DFARM_COLORS.errorBg,
    borderRadius: DFARM_RADIUS.sm,
    padding: 12,
  },
  errorBannerText: { ...DFARM_TYPOGRAPHY.bodyMd, color: DFARM_COLORS.error, fontWeight: '600' },
  successBanner: {
    backgroundColor: DFARM_COLORS.successBg,
    borderRadius: DFARM_RADIUS.sm,
    padding: 12,
  },
  successBannerText: { ...DFARM_TYPOGRAPHY.bodyMd, color: DFARM_COLORS.success, fontWeight: '600' },
  modalBtnRow: { flexDirection: 'row', gap: 10 },
});
