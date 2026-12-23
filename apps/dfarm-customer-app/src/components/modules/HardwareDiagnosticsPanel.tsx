import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ClayBadge,
  ClayButton,
  ClayCard,
  ClayInput,
  DFARM_COLORS,
  DFARM_RADIUS,
} from '../../design-system';
import { OperationFeedbackBanner, useBusinessOnlineStatus } from '../BusinessOperationFeedback';
import {
  hasEffectivePermission,
  normalizeRoleKey,
} from '../../features/auth/unified/permissions';
import type { StaffModuleSession } from '../../features/dashboard/useStaffModuleData';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import {
  detectExpoHardwareCapabilities,
  sharedCollectionHardwareOrchestrator,
} from '../../hardware/collectionHardwareService';
import { dairyBusinessService } from '../../services/dairy-business.service';
import { extractApiErrorMessage } from '../../utils/apiError';
import { EkomilkCalibrationSection } from './EkomilkCalibrationSection';
import { moduleSharedStyles as s } from './moduleStyles';

export interface HardwareDiagnosticsPanelProps {
  session: StaffModuleSession | null;
  verifiedCenterId?: string | null;
}

export const HardwareDiagnosticsPanel: React.FC<HardwareDiagnosticsPanelProps> = ({
  session,
  verifiedCenterId,
}) => {
  const { t } = useCustomerTranslation();
  const { isOffline } = useBusinessOnlineStatus();
  const queryClient = useQueryClient();

  const perms = session?.permissions || [];
  const normRole = normalizeRoleKey(session?.role);
  const canReadDevices = hasEffectivePermission(perms, [
    'devices:read',
    'devices:manage',
    'hardware:read',
    'hardware:kiosk_read',
  ]);
  const canManageDevices =
    hasEffectivePermission(perms, 'devices:manage') ||
    ['DAIRY_OWNER', 'PRIMARY_DAIRY_ADMIN', 'DAIRY_ADMIN', 'CENTER_MANAGER'].includes(normRole);

  const [revokeReason, setRevokeReason] = useState('Lost or decommissioned hardware bridge');
  const [diagBannerMsg, setDiagBannerMsg] = useState<string | null>(null);
  const [diagErrorMsg, setDiagErrorMsg] = useState<string | null>(null);

  const devicesQuery = useQuery({
    queryKey: ['phase9-registered-devices', session?.dairyId, verifiedCenterId],
    enabled: Boolean(session?.token && session?.dairyId && canReadDevices && !isOffline),
    staleTime: 20_000,
    queryFn: () => dairyBusinessService.listRegisteredKioskDevices(verifiedCenterId),
  });

  const revokeMutation = useMutation({
    mutationFn: (deviceIdentifier: string) =>
      dairyBusinessService.revokeKioskDevice({
        deviceIdentifier,
        reason: revokeReason.trim() || 'Revoked by authorized supervisor',
      }),
    onSuccess: async () => {
      setDiagErrorMsg(null);
      setDiagBannerMsg(t('modHwDiagnosticsSubmittedMsg'));
      await queryClient.invalidateQueries({ queryKey: ['phase9-registered-devices'] });
    },
    onError: (err: any) => {
      setDiagBannerMsg(null);
      setDiagErrorMsg(extractApiErrorMessage(err, t('modShellErrorTitle')));
    },
  });

  const pushDiagnosticsMutation = useMutation({
    mutationFn: (deviceId: string) =>
      dairyBusinessService.reportDeviceHardwareDiagnostics(
        deviceId,
        sharedCollectionHardwareOrchestrator.toSanitizedBackendDiagnosticsPayload()
      ),
    onSuccess: async () => {
      setDiagErrorMsg(null);
      setDiagBannerMsg(t('modHwDiagnosticsSubmittedMsg'));
      await queryClient.invalidateQueries({ queryKey: ['phase9-registered-devices'] });
    },
    onError: (err: any) => {
      setDiagBannerMsg(null);
      setDiagErrorMsg(extractApiErrorMessage(err, t('modShellErrorTitle')));
    },
  });

  if (!canReadDevices) {
    return null;
  }

  const capabilities = detectExpoHardwareCapabilities();
  const localSnap = sharedCollectionHardwareOrchestrator.getDiagnosticsSnapshot();
  const devices = devicesQuery.data || [];

  return (
    <>
    <ClayCard variant="raised" style={s.sectionCard}>
      <View style={s.rowBetween}>
        <Text style={[s.sectionTitle, localStyles.titleFlex]}>{t('modHwTitle')}</Text>
        <ClayBadge
          label={
            localSnap.esp32.connectionState === 'CONNECTED' &&
            localSnap.esp32.trustStatus === 'VERIFIED_REGISTERED'
              ? `BLE: VERIFIED (${localSnap.esp32.bridgeDeviceId || 'ESP32'})`
              : localSnap.esp32.connectionState === 'CONNECTED'
                ? `BLE: ${localSnap.esp32.trustStatus}`
                : t('modHwBridgeTrustUnverified')
          }
          variant={
            localSnap.esp32.connectionState === 'CONNECTED' &&
            localSnap.esp32.trustStatus === 'VERIFIED_REGISTERED'
              ? 'forest'
              : 'brass'
          }
        />
      </View>

      <Text style={s.hintBody}>{t('modHwNoNativeHardwareNote')}</Text>
      <View style={localStyles.metaBox}>
        <Text style={[s.rowMeta, localStyles.metaText]}>{capabilities.architectureChain}</Text>
        <Text style={[s.rowMeta, localStyles.metaText]}>
          BLE: {capabilities.nativeTransportLinked ? `Native Linked (${localSnap.esp32.connectionState})` : capabilities.bleNativeModuleAvailable ? 'Web/API' : t('modHwAnalyzerUnavailableValue')} · USB: {capabilities.usbSerialNativeModuleAvailable ? 'Native Linked' : t('modHwAnalyzerUnavailableValue')} · ESP32 CRC Failures: {localSnap.esp32.crcFailureCount}
        </Text>
      </View>

      <OperationFeedbackBanner
        successMessage={diagBannerMsg}
        errorMessage={diagErrorMsg}
        onDismiss={() => {
          setDiagBannerMsg(null);
          setDiagErrorMsg(null);
        }}
      />

      <View style={s.rowBetween}>
        <Text style={[s.sectionTitle, localStyles.titleFlex]}>
          {t('modHwRegisteredDevicesHeading')}
        </Text>
        <ClayButton
          title={t('modHwRefreshDiagnosticsBtn')}
          onPress={() => devicesQuery.refetch()}
          variant="secondary"
          size="sm"
          disabled={isOffline || devicesQuery.isFetching}
        />
      </View>

      {canManageDevices ? (
        <ClayInput
          label={t('modHwRevokeReasonLabel')}
          value={revokeReason}
          onChangeText={setRevokeReason}
        />
      ) : null}

      {devicesQuery.isLoading ? (
        <Text style={s.mutedBody}>{t('modShellLoadingData')}</Text>
      ) : devicesQuery.isError ? (
        <View style={localStyles.errorBox}>
          <Text style={localStyles.errorTitle}>{t('modShellErrorTitle')}</Text>
          <Text style={[s.rowMeta, localStyles.metaText]}>
            {extractApiErrorMessage(devicesQuery.error, '')}
          </Text>
          <ClayButton
            title={t('modShellRetryBtn')}
            onPress={() => devicesQuery.refetch()}
            variant="outline"
            size="sm"
            disabled={isOffline || devicesQuery.isFetching}
          />
        </View>
      ) : devices.length === 0 ? (
        <Text style={s.mutedBody}>{t('modHwNoDevicesFound')}</Text>
      ) : (
        <View style={localStyles.deviceList}>
          {devices.slice(0, 8).map((dev) => (
            <View key={dev.id || dev.deviceId} style={localStyles.deviceCard}>
              <View style={localStyles.deviceHeader}>
                <View style={localStyles.deviceHeaderMain}>
                  <Text style={s.rowTitle}>
                    {dev.deviceName} ({dev.deviceId})
                  </Text>
                </View>
                <ClayBadge
                  label={String(dev.status || 'UNKNOWN')}
                  variant={
                    dev.status === 'ONLINE'
                      ? 'forest'
                      : dev.status === 'REVOKED' || dev.status === 'BLOCKED'
                        ? 'error'
                        : 'brass'
                  }
                />
              </View>
              <View style={localStyles.deviceMetaGroup}>
                <Text style={[s.rowMeta, localStyles.metaText]}>
                  {t('modHwFirmwareLabel')}: {dev.firmwareVersion || t('modHwAnalyzerUnavailableValue')} · {t('modHwBatteryLabel')}: {dev.batteryLevel !== null && dev.batteryLevel !== undefined ? `${dev.batteryLevel}%` : t('modHwAnalyzerUnavailableValue')}
                </Text>
                <Text style={[s.rowMeta, localStyles.metaText]}>
                  {t('modHwSignalLabel')}: {dev.signalStrengthRssi !== null && dev.signalStrengthRssi !== undefined ? `${dev.signalStrengthRssi} dBm` : t('modHwAnalyzerUnavailableValue')} · {t('modHwLastReadingLabel')}: {dev.lastSuccessfulReadingAt ? dev.lastSuccessfulReadingAt.slice(0, 19).replace('T', ' ') : t('modHwAnalyzerUnavailableValue')}
                </Text>
              </View>
              {dev.status !== 'REVOKED' && dev.status !== 'BLOCKED' ? (
                <View style={s.actionRow}>
                  <ClayButton
                    title={t('modHwRefreshDiagnosticsBtn')}
                    onPress={() => pushDiagnosticsMutation.mutate(dev.deviceId)}
                    variant="secondary"
                    size="sm"
                    disabled={isOffline || pushDiagnosticsMutation.isPending}
                  />
                  {canManageDevices ? (
                    <ClayButton
                      title={t('modHwRevokeBtn')}
                      onPress={() => revokeMutation.mutate(dev.deviceId)}
                      variant="danger"
                      size="sm"
                      disabled={isOffline || revokeMutation.isPending}
                    />
                  ) : null}
                </View>
              ) : null}
            </View>
          ))}
        </View>
      )}
    </ClayCard>
    <EkomilkCalibrationSection session={session} devices={devices} />
    </>
  );
};

const localStyles = StyleSheet.create({
  titleFlex: {
    flexShrink: 1,
  },
  metaBox: {
    backgroundColor: DFARM_COLORS.paperMuted,
    borderRadius: DFARM_RADIUS.sm,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    padding: 10,
    gap: 4,
  },
  metaText: {
    color: DFARM_COLORS.ink,
    lineHeight: 17,
    flexShrink: 1,
  },
  errorBox: {
    padding: 12,
    borderRadius: DFARM_RADIUS.sm,
    backgroundColor: DFARM_COLORS.errorBg,
    borderWidth: 1,
    borderColor: DFARM_COLORS.errorBorder,
    gap: 8,
  },
  errorTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: DFARM_COLORS.error,
  },
  deviceList: {
    gap: 10,
  },
  deviceCard: {
    padding: 12,
    borderRadius: DFARM_RADIUS.md,
    backgroundColor: DFARM_COLORS.paperMuted,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    gap: 8,
  },
  deviceHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  deviceHeaderMain: {
    flex: 1,
    minWidth: 140,
  },
  deviceMetaGroup: {
    gap: 4,
  },
});
