import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '../../services/api-client';
import { secureStorage } from '../../services/secure-storage';
import {
  CustomerRegistrationRequest,
  RegistrationResponse,
} from '../../types/customer';

export interface CustomerRegistrationStatusInfo {
  status: string;
  registrationStatus?: string;
  reason?: string;
  rejectionReason?: string;
  assignedDairyName?: string;
  customerCode?: string;
  farmerCode?: string;
  fullName?: string;
}

export type CustomerRegistrationSubmission = CustomerRegistrationRequest & {
  idempotencyKey?: string;
};

export function useRegistration(options?: { enableStatusPolling?: boolean }) {
  const queryClient = useQueryClient();
  const registerMutation = useMutation({
    mutationFn: async (
      data: CustomerRegistrationSubmission
    ): Promise<RegistrationResponse> => {
      const phone = data.mobileNumber || (await secureStorage.getPhoneNumber()) || undefined;
      const { idempotencyKey, ...registrationData } = data;
      const payload = {
        ...registrationData,
        mobileNumber: phone,
        ...(idempotencyKey ? { idempotencyKey } : {}),
      };

      const response = await apiClient.post<RegistrationResponse>(
        '/customers/register',
        payload,
        idempotencyKey
          ? {
              headers: {
                'X-Idempotency-Key': idempotencyKey,
              },
            }
          : undefined
      );
      const result = response.data;
      if (!result?.success || !result?.customerUuid || result.partialSuccess || result.biometricEnrolled === false) {
        const err: any = new Error(
          result?.biometricError?.message ||
            result?.warning ||
            'Backend did not confirm complete customer and biometric enrollment.'
        );
        err.code = result?.biometricError?.code || result?.code || 'BIOMETRIC_ENROLLMENT_INCOMPLETE';
        throw err;
      }
      const existingGlobalId =
        (result as any).globalCustomerId ||
        (await secureStorage.getGlobalCustomerId()) ||
        undefined;
      await secureStorage.saveSession({
        accessToken: result.accessToken || (await secureStorage.getAccessToken()) || '',
        refreshToken: result.refreshToken || (await secureStorage.getRefreshToken()) || '',
        customerId: result.customerUuid,
        globalCustomerId: existingGlobalId,
        dairyId: data.selectedDairyId,
        status: 'PENDING_APPROVAL',
      });
      queryClient.invalidateQueries({ queryKey: ['customers', 'memberships'] });
      queryClient.invalidateQueries({ queryKey: ['auth', 'session'] });
      return result;
    },
  });

  const checkStatusQuery = useQuery<CustomerRegistrationStatusInfo | null>({
    queryKey: ['customers', 'registration-status'],
    queryFn: async () => {
      const customerId = await secureStorage.getCustomerId();
      if (!customerId) return null;
      const response = await apiClient.get<CustomerRegistrationStatusInfo>(`/customers/${customerId}/status`);
      return response.data;
    },
    enabled: Boolean(options?.enableStatusPolling),
    refetchInterval: options?.enableStatusPolling ? 10000 : false, // Poll every 10 seconds on pending screen
  });

  return {
    register: registerMutation.mutateAsync,
    isRegistering: registerMutation.isPending,
    status: checkStatusQuery.data,
    isCheckingStatus: checkStatusQuery.isLoading,
    refetchStatus: checkStatusQuery.refetch,
  };
}
