import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient, subscribeCustomerAuthExpired } from '../../services/api-client';
import { secureStorage } from '../../services/secure-storage';
import {
  RequestOtpRequest,
  RequestOtpResponse,
  VerifyOtpRequest,
  AuthSessionResponse,
  CustomerMembership,
  SwitchDairyRequest,
  SwitchDairyResponse,
  MembershipsResponse,
} from '../../types/auth';
import {
  decodeJwtIdentityClaimsUnsafe,
  resolveHydratedSessionIdentity,
} from './unified/routeGuard';
import { isFarmerRole, normalizeRoleKey } from './unified/permissions';

export function useAuth() {
  const queryClient = useQueryClient();

  useEffect(() => {
    return subscribeCustomerAuthExpired(() => {
      queryClient.setQueryData(['auth', 'session'], null);
      queryClient.removeQueries({ queryKey: ['customers', 'memberships'] });
    });
  }, [queryClient]);

  const sessionQuery = useQuery({
    queryKey: ['auth', 'session'],
    queryFn: async () => {
      const token = await secureStorage.getAccessToken();
      if (!token) return null;
      const status = await secureStorage.getAuthStatus();
      const customerId = await secureStorage.getCustomerId();
      const globalCustomerId = await secureStorage.getGlobalCustomerId();
      const dairyId = await secureStorage.getDairyId();
      const dairyName = await secureStorage.getDairyName();
      const dairyCode = await secureStorage.getDairyCode();
      const actorType =
        typeof (secureStorage as any).getRawActorType === 'function'
          ? await (secureStorage as any).getRawActorType()
          : await secureStorage.getActorType();
      const role = await secureStorage.getUserRole();
      const personId = await secureStorage.getPersonId();
      const centerId = await secureStorage.getCenterId();
      const centerName = await secureStorage.getCenterName();
      const fullName = await secureStorage.getFullName();
      const permissions = await secureStorage.getPermissions();
      const centerIds = await secureStorage.getCenterIds();
      const mobileDeviceId = await secureStorage.getMobileDeviceId();
      const mobileDeviceSlot = await secureStorage.getMobileDeviceSlot();
      const phoneNumber = await secureStorage.getPhoneNumber();
      const identity = resolveHydratedSessionIdentity({
        token,
        storedActorType: actorType,
        storedRole: role,
      });
      return {
        token,
        status,
        customerId,
        globalCustomerId,
        dairyId,
        dairyName,
        dairyCode,
        actorType: identity.actorType,
        role: identity.role,
        identityEstablished: identity.identityEstablished,
        personId,
        centerId,
        centerName,
        fullName,
        permissions,
        centerIds,
        mobileDeviceId,
        mobileDeviceSlot,
        phoneNumber,
      };
    },
    staleTime: Infinity,
  });

  const membershipsQuery = useQuery<CustomerMembership[]>({
    queryKey: ['customers', 'memberships'],
    queryFn: async () => {
      const token = await secureStorage.getAccessToken();
      if (!token) return [];
      const res = await apiClient.get<MembershipsResponse>('/customers/memberships');
      return res.data.memberships || res.data.data || [];
    },
    enabled: Boolean(sessionQuery.data?.token && sessionQuery.data?.actorType === 'CUSTOMER'),
  });

  const requestOtpMutation = useMutation({
    mutationFn: async (data: RequestOtpRequest): Promise<RequestOtpResponse> => {
      await secureStorage.savePhoneNumber(data.mobileNumber);
      const response = await apiClient.post<RequestOtpResponse>(
        '/auth/request-otp',
        data
      );
      return response.data;
    },
  });

  const verifyOtpMutation = useMutation({
    mutationFn: async (data: VerifyOtpRequest): Promise<AuthSessionResponse> => {
      await secureStorage.savePhoneNumber(data.mobileNumber);
      const response = await apiClient.post<AuthSessionResponse>(
        '/auth/verify-otp',
        data
      );
      const session = response.data;
      const globalCustId = session.globalCustomerId || session.user.globalCustomerId || session.user.id;
      const dairyName = session.user.customerProfile?.dairyName;
      const jwtClaims = decodeJwtIdentityClaimsUnsafe(session.accessToken);
      if (
        (jwtClaims?.actorType && jwtClaims.actorType !== 'CUSTOMER') ||
        (jwtClaims?.role && !isFarmerRole(jwtClaims.role))
      ) {
        await secureStorage.clearSession();
        throw new Error('Rejected non-customer session identity from farmer login endpoint.');
      }
      const customerRole =
        (jwtClaims?.actorType === 'CUSTOMER' && isFarmerRole(jwtClaims.role) ? jwtClaims.role : null) ||
        (session.user.status === 'UNREGISTERED' ? 'GUEST_FARMER' : 'FARMER_CUSTOMER');

      await secureStorage.saveSession({
        accessToken: session.accessToken,
        refreshToken: session.refreshToken,
        customerId: session.user.id,
        globalCustomerId: globalCustId,
        dairyId: session.user.selectedDairyId || undefined,
        dairyName,
        status: session.user.status,
        actorType: 'CUSTOMER',
        role: customerRole,
      });

      queryClient.setQueryData(['auth', 'session'], {
        token: session.accessToken,
        status: session.user.status,
        customerId: session.user.id,
        globalCustomerId: globalCustId,
        dairyId: session.user.selectedDairyId,
        dairyName,
        actorType: 'CUSTOMER',
        role: customerRole,
        identityEstablished: true,
      });

      if (session.memberships && session.memberships.length > 0) {
        queryClient.setQueryData(['customers', 'memberships'], session.memberships);
      }

      return session;
    },
  });

  const switchDairyMutation = useMutation({
    mutationFn: async (data: SwitchDairyRequest): Promise<SwitchDairyResponse> => {
      const response = await apiClient.post<SwitchDairyResponse>(
        '/customers/switch-dairy',
        data
      );
      const res = response.data;

      const resolvedGlobalId =
        res.user.globalCustomerId || (await secureStorage.getGlobalCustomerId()) || '';
      const jwtClaims = decodeJwtIdentityClaimsUnsafe(res.accessToken);
      if (
        (jwtClaims?.actorType && jwtClaims.actorType !== 'CUSTOMER') ||
        (jwtClaims?.role && normalizeRoleKey(jwtClaims.role) !== 'FARMER_CUSTOMER')
      ) {
        await secureStorage.clearSession();
        throw new Error('Rejected inconsistent identity from dairy switch endpoint.');
      }

      await secureStorage.saveSession({
        accessToken: res.accessToken,
        refreshToken: res.refreshToken,
        customerId: res.selectedDairy.tenantCustomerId,
        globalCustomerId: resolvedGlobalId,
        dairyId: res.selectedDairy.dairyId,
        dairyName: res.selectedDairy.dairyName,
        dairyCode: res.selectedDairy.dairyCode,
        centerId: res.selectedDairy.centerId,
        centerName: res.selectedDairy.centerName,
        status: res.selectedDairy.membershipStatus,
        actorType: 'CUSTOMER',
        role: 'FARMER_CUSTOMER',
      });

      queryClient.setQueryData(['auth', 'session'], {
        token: res.accessToken,
        status: res.selectedDairy.membershipStatus,
        customerId: res.selectedDairy.tenantCustomerId,
        globalCustomerId: resolvedGlobalId,
        dairyId: res.selectedDairy.dairyId,
        dairyName: res.selectedDairy.dairyName,
        dairyCode: res.selectedDairy.dairyCode,
        centerId: res.selectedDairy.centerId,
        centerName: res.selectedDairy.centerName,
        actorType: 'CUSTOMER',
        role: 'FARMER_CUSTOMER',
        identityEstablished: true,
      });

      // Clear all tenant-scoped operational query caches
      queryClient.removeQueries({ queryKey: ['customers'] });
      queryClient.removeQueries({ queryKey: ['collection'] });
      queryClient.removeQueries({ queryKey: ['ledger'] });
      queryClient.removeQueries({ queryKey: ['bills'] });
      queryClient.removeQueries({ queryKey: ['profile'] });
      queryClient.invalidateQueries({ queryKey: ['customers', 'memberships'] });

      return res;
    },
  });

  const logoutMutation = useMutation({
    mutationFn: async () => {
      const refreshToken = await secureStorage.getRefreshToken();
      try {
        await apiClient.post('/auth/logout', refreshToken ? { refreshToken } : undefined);
      } catch {
        // Continue clearing client session even if network fails
      }
      await secureStorage.clearSession();
      queryClient.clear();
    },
  });

  return {
    session: sessionQuery.data,
    isLoadingSession: sessionQuery.isLoading,
    memberships: membershipsQuery.data || [],
    isLoadingMemberships: membershipsQuery.isLoading,
    isMembershipsError: membershipsQuery.isError,
    membershipsError: membershipsQuery.error,
    refetchMemberships: membershipsQuery.refetch,
    requestOtp: requestOtpMutation.mutateAsync,
    isRequestingOtp: requestOtpMutation.isPending,
    verifyOtp: verifyOtpMutation.mutateAsync,
    isVerifyingOtp: verifyOtpMutation.isPending,
    switchDairy: switchDairyMutation.mutateAsync,
    isSwitchingDairy: switchDairyMutation.isPending,
    logout: logoutMutation.mutateAsync,
  };
}
