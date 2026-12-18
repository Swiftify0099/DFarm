import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '../../services/api-client';
import { buildDeviceInstallationPayload } from './deviceIdentity';
import type {
  DeviceListResponse,
  DeviceRecoveryCompleteResponse,
} from '../../types/unifiedAuth';

export function useMobileDevices(enabled = true) {
  const queryClient = useQueryClient();

  const devicesQuery = useQuery<DeviceListResponse>({
    queryKey: ['auth', 'unified', 'devices'],
    queryFn: async () => {
      const res = await apiClient.get<DeviceListResponse>('/auth/unified/devices');
      return res.data;
    },
    enabled,
    staleTime: 15_000,
  });

  const revokeSecondaryMutation = useMutation({
    mutationFn: async (params: { deviceId: string; reason?: string }) => {
      const res = await apiClient.post(`/auth/unified/devices/${params.deviceId}/revoke`, {
        reason: params.reason || 'Revoked from DDFarm Account Security screen',
      });
      return res.data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['auth', 'unified', 'devices'] });
      await queryClient.invalidateQueries({ queryKey: ['auth', 'unified', 'contexts'] });
    },
  });

  const markAlertReadMutation = useMutation({
    mutationFn: async (alertId: string) => {
      const res = await apiClient.post(`/auth/unified/devices/alerts/${alertId}/read`);
      return res.data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['auth', 'unified', 'devices'] });
    },
  });

  const requestRecoveryOtpMutation = useMutation({
    mutationFn: async (mobileNumber: string) => {
      const res = await apiClient.post<{
        success: boolean;
        message: string;
        cooldownSeconds?: number;
        expiresAt?: string;
        previewOtp?: string;
      }>('/auth/unified/devices/recovery/otp/request', { mobileNumber });
      return res.data;
    },
  });

  const completePrimaryRecoveryMutation = useMutation({
    mutationFn: async (params: {
      mobileNumber: string;
      otp: string;
      reason: string;
      registerCurrentDeviceAsReplacement?: boolean;
    }): Promise<DeviceRecoveryCompleteResponse> => {
      const deviceInstallation = params.registerCurrentDeviceAsReplacement !== false
        ? await buildDeviceInstallationPayload()
        : undefined;
      const res = await apiClient.post<DeviceRecoveryCompleteResponse>(
        '/auth/unified/devices/recovery/complete',
        {
          mobileNumber: params.mobileNumber,
          otp: params.otp,
          reason: params.reason,
          ...(deviceInstallation ? { deviceInstallation } : {}),
        }
      );
      return res.data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['auth', 'unified', 'devices'] });
    },
  });

  return {
    devicesData: devicesQuery.data,
    activeDevices: devicesQuery.data?.activeDevices || [],
    revokedDevices: devicesQuery.data?.revokedDevices || [],
    alerts: devicesQuery.data?.alerts || [],
    unreadAlertsCount: devicesQuery.data?.unreadAlertsCount || 0,
    maxDevices: devicesQuery.data?.maxDevices ?? 2,
    isLoadingDevices: devicesQuery.isLoading,
    devicesError: devicesQuery.error,
    refetchDevices: devicesQuery.refetch,
    revokeSecondary: revokeSecondaryMutation.mutateAsync,
    isRevokingSecondary: revokeSecondaryMutation.isPending,
    markAlertRead: markAlertReadMutation.mutateAsync,
    requestRecoveryOtp: requestRecoveryOtpMutation.mutateAsync,
    isRequestingRecoveryOtp: requestRecoveryOtpMutation.isPending,
    completePrimaryRecovery: completePrimaryRecoveryMutation.mutateAsync,
    isCompletingRecovery: completePrimaryRecoveryMutation.isPending,
  };
}
