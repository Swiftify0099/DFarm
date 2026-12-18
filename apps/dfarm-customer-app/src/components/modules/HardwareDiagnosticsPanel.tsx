import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClayBadge, ClayButton, ClayCard, ClayInput } from '../../design-system';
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
      setDiagErrorMsg(err?.message || t('modShellErrorTitle'));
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
      setDiagErrorMsg(err?.message || t('modShellErrorTitle'));
    },
  });

  if (!canReadDevices) {
    return null;
  }

  const capabilities = detectExpoHardwareCapabilities();
  const localSnap = sharedCollectionHardwareOrchestrator.getDiagnosticsSnapshot();
  const devices = devicesQuery.data || [];

  return (
    <ClayCard variant="raised" style={s.sectionCard}>
      <View style={s.rowBetween}>
        <Text style={s.sectionTitle}>{t('modHwTitle')}</Text>
        <ClayBadge label={t('modHwBridgeTrustUnverified')} variant="brass" />
      </View>

      <Text style={s.hintBody}>{t('modHwNoNativeHardwareNote')}</Text>
      <Text style={s.rowMeta}>{capabilities.architectureChain}</Text>
      <Text style={s.rowMeta}>
        BLE: {capabilities.bleNativeModuleAvailable ? 'Web/API' : t('modHwAnalyzerUnavailableValue')} · USB: {t('modHwAnalyzerUnavailableValue')} · ESP32 CRC: {localSnap.esp32.crcFailureCount}
      </Text>

      <OperationFeedbackBanner
        successMessage={diagBannerMsg}
        errorMessage={diagErrorMsg}
        onDismiss={() => {
          setDiagBannerMsg(null);
          setDiagErrorMsg(null);
        }}
      />

      <View style={s.rowBetween}>
        <Text style={s.sectionTitle}>{t('modHwRegisteredDevicesHeading')}</Text>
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

      {devices.length === 0 ? (
        <Text style={s.mutedBody}>{t('modHwNoDevicesFound')}</Text>
      ) : (
        devices.slice(0, 8).map((dev) => (
          <View key={dev.id || dev.deviceId} style={s.listRow}>
            <View style={s.listRowMain}>
              <Text style={s.rowTitle}>{dev.deviceName} ({dev.deviceId})</Text>
              <Text style={s.rowMeta}>
                {t('modHwFirmwareLabel')}: {dev.firmwareVersion || t('modHwAnalyzerUnavailableValue')} · {t('modHwBatteryLabel')}: {dev.batteryLevel !== null && dev.batteryLevel !== undefined ? `${dev.batteryLevel}%` : t('modHwAnalyzerUnavailableValue')}
              </Text>
              <Text style={s.rowMeta}>
                {t('modHwSignalLabel')}: {dev.signalStrengthRssi !== null && dev.signalStrengthRssi !== undefined ? `${dev.signalStrengthRssi} dBm` : t('modHwAnalyzerUnavailableValue')} · {t('modHwLastReadingLabel')}: {dev.lastSuccessfulReadingAt ? dev.lastSuccessfulReadingAt.slice(0, 19).replace('T', ' ') : t('modHwAnalyzerUnavailableValue')}
              </Text>
            </View>
            <View style={s.chipRow}>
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
              {dev.status !== 'REVOKED' && dev.status !== 'BLOCKED' ? (
                <ClayButton
                  title={t('modHwRefreshDiagnosticsBtn')}
                  onPress={() => pushDiagnosticsMutation.mutate(dev.deviceId)}
                  variant="secondary"
                  size="sm"
                  disabled={isOffline || pushDiagnosticsMutation.isPending}
                />
              ) : null}
              {canManageDevices && dev.status !== 'REVOKED' && dev.status !== 'BLOCKED' ? (
                <ClayButton
                  title={t('modHwRevokeBtn')}
                  onPress={() => revokeMutation.mutate(dev.deviceId)}
                  variant="danger"
                  size="sm"
                  disabled={isOffline || revokeMutation.isPending}
                />
              ) : null}
            </View>
          </View>
        ))
      )}
    </ClayCard>
  );
};
