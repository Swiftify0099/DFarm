import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '../../services/api-client';
import { secureStorage } from '../../services/secure-storage';
import {
  decodeJwtIdentityClaimsUnsafe,
  resolveHydratedSessionIdentity,
} from '../auth/unified/routeGuard';
import { isFarmerRole } from '../auth/unified/permissions';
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
  skipFaceEnrollment?: boolean;
};

export function useRegistration(options?: { enableStatusPolling?: boolean }) {
  const queryClient = useQueryClient();
  const registerMutation = useMutation({
    mutationFn: async (
      data: CustomerRegistrationSubmission
    ): Promise<RegistrationResponse> => {
      const phone = data.mobileNumber || (await secureStorage.getPhoneNumber()) || undefined;
      const { idempotencyKey, skipFaceEnrollment, ...registrationData } = data;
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
      const requiresBiometrics = !skipFaceEnrollment && Boolean(data.faceTemplate);
      if (
        !result?.success ||
        !result?.customerUuid ||
        result.partialSuccess ||
        (requiresBiometrics && result.biometricEnrolled === false)
      ) {
        const err: any = new Error(
          result?.biometricError?.message ||
            result?.warning ||
            'Backend did not confirm complete customer registration.'
        );
        err.code = result?.biometricError?.code || result?.code || 'BIOMETRIC_ENROLLMENT_INCOMPLETE';
        throw err;
      }

      const resolvedAccessToken = result.accessToken || (await secureStorage.getAccessToken()) || '';
      const resolvedRefreshToken = result.refreshToken || (await secureStorage.getRefreshToken()) || '';
      const jwtClaims = decodeJwtIdentityClaimsUnsafe(resolvedAccessToken);
      if (
        (jwtClaims?.actorType && jwtClaims.actorType !== 'CUSTOMER') ||
        (jwtClaims?.role && !isFarmerRole(jwtClaims.role))
      ) {
        throw new Error('Rejected registration session with non-customer or inconsistent identity claims.');
      }

      // Backend POST /customers/register issues CUSTOMER + FARMER_CUSTOMER JWTs for customer applicants.
      // Preserve verified JWT Farmer role if reconciling with an existing CUSTOMER token.
      const persistedRole =
        jwtClaims?.actorType === 'CUSTOMER' && isFarmerRole(jwtClaims.role)
          ? jwtClaims.role!
          : 'FARMER_CUSTOMER';

      const rawStatus = String(
        result.status || result.data?.registrationStatus || 'PENDING_APPROVAL'
      )
        .trim()
        .toUpperCase();
      const persistedStatus = rawStatus || 'PENDING_APPROVAL';

      const existingGlobalId =
        result.data?.globalCustomerId ||
        result.globalCustomerId ||
        (await secureStorage.getGlobalCustomerId()) ||
        undefined;
      const resolvedFullName = result.data?.fullName || data.fullName || undefined;
      const resolvedCenterId = result.data?.centerId || undefined;

      await secureStorage.saveSession({
        accessToken: resolvedAccessToken,
        refreshToken: resolvedRefreshToken,
        customerId: result.customerUuid,
        globalCustomerId: existingGlobalId,
        dairyId: data.selectedDairyId,
        centerId: resolvedCenterId,
        fullName: resolvedFullName,
        status: persistedStatus,
        actorType: 'CUSTOMER',
        role: persistedRole,
      });

      if (resolvedAccessToken) {
        const [
          dairyName,
          dairyCode,
          centerId,
          centerName,
          personId,
          centerIds,
          mobileDeviceId,
          mobileDeviceSlot,
          storedPhone,
        ] = await Promise.all([
          secureStorage.getDairyName(),
          secureStorage.getDairyCode(),
          secureStorage.getCenterId(),
          secureStorage.getCenterName(),
          secureStorage.getPersonId(),
          secureStorage.getCenterIds(),
          secureStorage.getMobileDeviceId(),
          secureStorage.getMobileDeviceSlot(),
          secureStorage.getPhoneNumber(),
        ]);

        queryClient.setQueryData(['auth', 'session'], {
          token: resolvedAccessToken,
          status: persistedStatus,
          customerId: result.customerUuid,
          globalCustomerId: existingGlobalId || null,
          dairyId: data.selectedDairyId,
          dairyName,
          dairyCode,
          actorType: 'CUSTOMER',
          role: persistedRole,
          identityEstablished: true,
          personId,
          centerId: resolvedCenterId || centerId,
          centerName,
          fullName: resolvedFullName || null,
          permissions: [],
          centerIds,
          mobileDeviceId,
          mobileDeviceSlot,
          phoneNumber: phone || storedPhone,
        });
      } else {
        queryClient.setQueryData(['auth', 'session'], null);
      }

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

      const nextStatus = String(
        response.data?.registrationStatus || response.data?.status || ''
      )
        .trim()
        .toUpperCase();
      if (
        nextStatus === 'PENDING_APPROVAL' ||
        nextStatus === 'APPROVED' ||
        nextStatus === 'REJECTED' ||
        nextStatus === 'SUSPENDED'
      ) {
        const [token, currentStatus, storedActor, storedRole] = await Promise.all([
          secureStorage.getAccessToken(),
          secureStorage.getAuthStatus(),
          typeof (secureStorage as any).getRawActorType === 'function'
            ? (secureStorage as any).getRawActorType()
            : secureStorage.getActorType(),
          secureStorage.getUserRole(),
        ]);
        const identity = resolveHydratedSessionIdentity({
          token,
          storedActorType: storedActor,
          storedRole,
        });
        if (
          token &&
          identity.identityEstablished &&
          identity.actorType === 'CUSTOMER' &&
          currentStatus !== nextStatus
        ) {
          const refreshToken = (await secureStorage.getRefreshToken()) || '';
          await secureStorage.saveSession({
            accessToken: token,
            refreshToken,
            status: nextStatus,
            dairyName: response.data?.assignedDairyName || undefined,
            fullName: response.data?.fullName || undefined,
          });
          queryClient.setQueryData(['auth', 'session'], (prev: any) =>
            prev
              ? {
                  ...prev,
                  status: nextStatus,
                  ...(response.data?.assignedDairyName
                    ? { dairyName: response.data.assignedDairyName }
                    : {}),
                  ...(response.data?.fullName ? { fullName: response.data.fullName } : {}),
                }
              : prev
          );
          queryClient.invalidateQueries({ queryKey: ['auth', 'session'] });
          queryClient.invalidateQueries({ queryKey: ['customers', 'memberships'] });
        }
      }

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
