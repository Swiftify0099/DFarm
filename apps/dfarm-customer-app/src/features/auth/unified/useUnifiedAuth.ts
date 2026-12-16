import { create } from 'zustand';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { apiClient } from '../../../services/api-client';
import { secureStorage } from '../../../services/secure-storage';
import { buildDeviceInstallationPayload } from '../../devices/deviceIdentity';
import {
  hasConsistentActorAndRole,
  normalizeActorType,
} from './routeGuard';
import { normalizeRoleKey } from './permissions';
import type {
  MaskedMobileDevice,
  StaffInvitationDetails,
  UnifiedAccountContext,
  UnifiedOtpVerifyResponse,
  UnifiedRoutingDecision,
  UnifiedSessionPayload,
} from '../../../types/unifiedAuth';

interface UnifiedLoginDraftState {
  mobileNumber: string;
  proofToken: string | null;
  personId: string | null;
  routingDecision: UnifiedRoutingDecision | null;
  contexts: UnifiedAccountContext[];
  blockedFarmerContexts: UnifiedAccountContext[];
  membershipStatus: string | null;
  activeDevicesOnLimit: MaskedMobileDevice[];
  setDraft: (patch: Partial<UnifiedLoginDraftState>) => void;
  clearDraft: () => void;
}

export const useUnifiedLoginDraftStore = create<UnifiedLoginDraftState>((set) => ({
  mobileNumber: '',
  proofToken: null,
  personId: null,
  routingDecision: null,
  contexts: [],
  blockedFarmerContexts: [],
  membershipStatus: null,
  activeDevicesOnLimit: [],
  setDraft: (patch) => set((state) => ({ ...state, ...patch })),
  clearDraft: () =>
    set({
      mobileNumber: '',
      proofToken: null,
      personId: null,
      routingDecision: null,
      contexts: [],
      blockedFarmerContexts: [],
      membershipStatus: null,
      activeDevicesOnLimit: [],
    }),
}));

export async function persistUnifiedSession(
  queryClient: QueryClient,
  session: UnifiedSessionPayload | UnifiedOtpVerifyResponse
): Promise<void> {
  if (!session.accessToken || !session.refreshToken || !session.user) {
    return;
  }

  const rawActor =
    session.actorType ?? session.user.actorType ?? session.selectedContext?.actorType;
  const actorType = normalizeActorType(rawActor);
  const rawRole =
    session.role || session.user.role || session.selectedContext?.role || '';
  const resolvedRole = normalizeRoleKey(rawRole);

  if (
    !actorType ||
    actorType === 'INVALID' ||
    !resolvedRole ||
    !hasConsistentActorAndRole(actorType, resolvedRole)
  ) {
    await secureStorage.clearSession();
    queryClient.setQueryData(['auth', 'session'], null);
    throw new Error('Rejected unified session with missing, unknown, or inconsistent actor/role.');
  }

  const dairyId = session.selectedContext?.organizationId || session.user.selectedDairyId || session.user.dairyId || null;
  const dairyName =
    session.selectedContext?.dairyName ||
    session.user.selectedDairyName ||
    session.user.dairyName ||
    session.user.customerProfile?.dairyName ||
    null;
  const dairyCode = session.selectedContext?.dairyCode || session.user.dairyCode || null;
  const centerId = session.selectedContext?.centerId || session.user.centerId || null;
  const centerName = session.selectedContext?.centerName || session.user.centerName || null;
  const fullName =
    session.user.fullName ||
    session.user.name ||
    session.selectedContext?.displayName ||
    session.user.customerProfile?.name ||
    null;
  const authStatus = String(session.user.status || (actorType === 'STAFF' ? 'APPROVED' : 'UNREGISTERED'));
  const globalCustId = session.globalCustomerId || session.user.globalCustomerId || null;
  const permissions = session.user.permissions || session.selectedContext?.permissions || [];
  const centerIds = session.user.centerIds || session.selectedContext?.centerIds || [];

  await secureStorage.saveSession({
    accessToken: session.accessToken,
    refreshToken: session.refreshToken,
    customerId: String(session.user.id),
    globalCustomerId: globalCustId,
    dairyId,
    dairyName,
    dairyCode,
    status: authStatus,
    actorType,
    role: resolvedRole,
    personId: session.personId,
    centerId,
    centerName,
    fullName,
    permissions,
    centerIds,
    mobileDeviceId: session.mobileDeviceId,
    mobileDeviceSlot: session.mobileDeviceSlot,
  });

  if (session.user.mobileNumber || session.user.phone) {
    await secureStorage.savePhoneNumber(String(session.user.mobileNumber || session.user.phone));
  }

  queryClient.setQueryData(['auth', 'session'], {
    token: session.accessToken,
    status: authStatus,
    customerId: String(session.user.id),
    globalCustomerId: globalCustId,
    dairyId,
    dairyName,
    dairyCode,
    actorType,
    role: resolvedRole,
    identityEstablished: true,
    personId: session.personId,
    centerId,
    centerName,
    fullName,
    permissions,
    centerIds,
    mobileDeviceId: session.mobileDeviceId,
    mobileDeviceSlot: session.mobileDeviceSlot,
    phoneNumber: session.user.mobileNumber || session.user.phone,
  });

  if (Array.isArray(session.memberships)) {
    queryClient.setQueryData(['customers', 'memberships'], session.memberships);
  }
}

export function useUnifiedAuth(options?: { enableContextsQuery?: boolean }) {
  const queryClient = useQueryClient();

  const availableContextsQuery = useQuery({
    queryKey: ['auth', 'unified', 'contexts'],
    queryFn: async () => {
      const res = await apiClient.get<{
        success: boolean;
        personId: string;
        routingDecision: UnifiedRoutingDecision;
        contexts: UnifiedAccountContext[];
        selectableContexts: UnifiedAccountContext[];
        activeDevicesCount: number;
        maxDevices: number;
        unreadAlertsCount: number;
      }>('/auth/unified/contexts');
      return res.data;
    },
    enabled: Boolean(options?.enableContextsQuery),
    staleTime: 20_000,
  });

  const requestUnifiedOtpMutation = useMutation({
    mutationFn: async (params: { mobileNumber: string }) => {
      const cleanMobile = params.mobileNumber.replace(/\D/g, '').slice(-10);
      await secureStorage.savePhoneNumber(cleanMobile);
      useUnifiedLoginDraftStore.getState().setDraft({
        mobileNumber: cleanMobile,
        activeDevicesOnLimit: [],
        blockedFarmerContexts: [],
        membershipStatus: null,
      });
      const res = await apiClient.post<{
        success: boolean;
        message: string;
        cooldownSeconds?: number;
        expiresAt?: string;
        previewOtp?: string;
      }>('/auth/unified/otp/request', { mobileNumber: cleanMobile });
      return res.data;
    },
  });

  const verifyUnifiedOtpMutation = useMutation({
    mutationFn: async (params: { mobileNumber: string; otp: string }): Promise<UnifiedOtpVerifyResponse> => {
      const cleanMobile = params.mobileNumber.replace(/\D/g, '').slice(-10);
      const deviceInstallation = await buildDeviceInstallationPayload();

      const res = await apiClient.post<UnifiedOtpVerifyResponse>('/auth/unified/otp/verify', {
        mobileNumber: cleanMobile,
        otp: params.otp.trim(),
        deviceInstallation,
      });
      const data = res.data;

      useUnifiedLoginDraftStore.getState().setDraft({
        mobileNumber: cleanMobile,
        proofToken: data.proofToken || null,
        personId: data.personId || null,
        routingDecision: data.routingDecision,
        contexts: data.contexts || [],
        blockedFarmerContexts: data.blockedFarmerContexts || [],
        membershipStatus: data.membershipStatus || null,
        activeDevicesOnLimit: [],
      });

      if (data.accessToken && data.refreshToken && data.user) {
        await persistUnifiedSession(queryClient, data);
      }

      return data;
    },
  });

  const selectContextMutation = useMutation({
    mutationFn: async (params: {
      contextId: string;
      proofToken?: string | null;
    }): Promise<UnifiedSessionPayload> => {
      const payload: Record<string, unknown> = {
        contextId: params.contextId,
      };
      if (params.proofToken) {
        payload.proofToken = params.proofToken;
        payload.deviceInstallation = await buildDeviceInstallationPayload();
      }

      const res = await apiClient.post<UnifiedSessionPayload & { success: boolean }>(
        '/auth/unified/context/select',
        payload
      );
      const data = res.data;

      await persistUnifiedSession(queryClient, data);

      // Clear tenant-scoped and actor-scoped operational caches cleanly on context switch
      queryClient.removeQueries({ queryKey: ['customers'] });
      queryClient.removeQueries({ queryKey: ['collection'] });
      queryClient.removeQueries({ queryKey: ['ledger'] });
      queryClient.removeQueries({ queryKey: ['bills'] });
      queryClient.removeQueries({ queryKey: ['profile'] });
      queryClient.removeQueries({ queryKey: ['staff'] });
      queryClient.invalidateQueries({ queryKey: ['auth', 'unified', 'contexts'] });
      queryClient.invalidateQueries({ queryKey: ['auth', 'unified', 'devices'] });

      return data;
    },
  });

  const validateStaffInviteMutation = useMutation({
    mutationFn: async (token: string) => {
      const res = await apiClient.get<{ success: boolean; data: StaffInvitationDetails }>(
        '/staff/invitations/validate',
        { params: { token } }
      );
      return res.data.data;
    },
  });

  const requestStaffInviteOtpMutation = useMutation({
    mutationFn: async (token: string) => {
      const res = await apiClient.post<{
        success: boolean;
        message: string;
        cooldownSeconds?: number;
        previewOtp?: string;
      }>('/staff/invitations/otp/request', { token });
      return res.data;
    },
  });

  const activateStaffInviteMutation = useMutation({
    mutationFn: async (params: { token: string; otp: string }) => {
      const deviceInstallation = await buildDeviceInstallationPayload();
      const res = await apiClient.post<{
        success: boolean;
        message: string;
        data: {
          userId: string;
          organizationId: string;
          dairyName: string;
          role: string;
          mobileNumber: string;
          personId: string;
          proofToken: string;
        };
      }>('/staff/invitations/activate', {
        token: params.token,
        otp: params.otp,
        deviceInstallation,
      });
      return res.data;
    },
  });

  const logoutUnifiedMutation = useMutation({
    mutationFn: async () => {
      const refreshToken = await secureStorage.getRefreshToken();
      try {
        await apiClient.post('/auth/logout', refreshToken ? { refreshToken } : undefined);
      } catch {
        // Proceed clearing local tokens even offline
      }
      await secureStorage.clearSession();
      useUnifiedLoginDraftStore.getState().clearDraft();
      queryClient.clear();
    },
  });

  return {
    availableContexts: availableContextsQuery.data,
    isLoadingContexts: availableContextsQuery.isLoading,
    refetchContexts: availableContextsQuery.refetch,
    requestUnifiedOtp: requestUnifiedOtpMutation.mutateAsync,
    isRequestingOtp: requestUnifiedOtpMutation.isPending,
    verifyUnifiedOtp: verifyUnifiedOtpMutation.mutateAsync,
    isVerifyingOtp: verifyUnifiedOtpMutation.isPending,
    selectContext: selectContextMutation.mutateAsync,
    isSelectingContext: selectContextMutation.isPending,
    validateStaffInvite: validateStaffInviteMutation.mutateAsync,
    requestStaffInviteOtp: requestStaffInviteOtpMutation.mutateAsync,
    activateStaffInvite: activateStaffInviteMutation.mutateAsync,
    logout: logoutUnifiedMutation.mutateAsync,
  };
}
