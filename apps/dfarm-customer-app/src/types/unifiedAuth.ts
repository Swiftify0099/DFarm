export type UnifiedActorType = 'CUSTOMER' | 'STAFF';
export type MobileDeviceSlot = 'PRIMARY' | 'SECONDARY';
export type MobileDeviceStatus = 'ACTIVE' | 'REVOKED';

export type UnifiedRoutingDecision =
  | 'DIRECT_FARMER_DASHBOARD'
  | 'DIRECT_BUYER_DASHBOARD'
  | 'CUSTOMER_SELECT_DAIRY'
  | 'CUSTOMER_PENDING_APPROVAL'
  | 'CUSTOMER_MEMBERSHIP_BLOCKED'
  | 'CUSTOMER_DAIRY_DISCOVERY'
  | 'DIRECT_STAFF_DASHBOARD'
  | 'STAFF_DAIRY_SELECT'
  | 'CONTEXT_CHOOSER';

export interface DeviceInstallationPayload {
  installationId: string;
  deviceCredential: string;
  deviceName?: string;
  deviceModel?: string;
  platform: 'ANDROID' | 'IOS' | 'WEB';
  osVersion?: string;
  appVersion?: string;
}

export interface MaskedMobileDevice {
  id: string;
  slot: MobileDeviceSlot;
  status: MobileDeviceStatus;
  platform: 'ANDROID' | 'IOS' | 'WEB';
  deviceName: string;
  deviceModel: string;
  osVersion?: string;
  appVersion?: string;
  maskedInstallationId: string;
  registeredAt: string;
  lastSeenAt: string;
  revokedAt?: string;
  revocationReason?: string;
  isCurrentDevice: boolean;
}

export interface MobileSecurityAlert {
  id: string;
  alertType: string;
  title: string;
  message: string;
  isRead: boolean;
  sourceMobileDeviceId?: string;
  targetMobileDeviceId?: string;
  createdAt: string;
  metadata?: Record<string, unknown>;
}

export interface UnifiedAccountContext {
  contextId: string;
  contextType: 'FARMER' | 'STAFF' | 'BUYER';
  actorType: UnifiedActorType;
  role: string;
  displayName: string;
  organizationId: string | null;
  dairyName: string | null;
  dairyCode: string | null;
  dairyAddress?: string | null;
  centerId: string | null;
  centerName: string | null;
  centerCode?: string | null;
  centerIds?: string[];
  tenantCustomerId?: string;
  buyerMembershipId?: string;
  globalCustomerId?: string;
  farmerCode?: string | null;
  staffUserId?: string;
  membershipStatus?: string;
  isSelectable: boolean;
  permissions?: string[];
}

export interface UnifiedSessionPayload {
  accessToken: string;
  refreshToken: string;
  token?: string;
  expiresIn: number;
  actorType: UnifiedActorType;
  role: string;
  isRegistered: boolean;
  personId: string;
  globalCustomerId?: string | null;
  buyerMembershipId?: string | null;
  mobileDeviceId: string;
  mobileDeviceSlot: MobileDeviceSlot;
  selectedContext: UnifiedAccountContext;
  memberships?: any[];
  user: Record<string, any>;
  customer?: Record<string, any>;
  buyer?: Record<string, any>;
  staff?: Record<string, any>;
  device?: MaskedMobileDevice;
  activeDevices?: MaskedMobileDevice[];
  unreadAlertsCount?: number;
  serverTime?: string;
  timezone?: string;
  businessDate?: string;
  shift?: string | null;
  isCollectionOpen?: boolean;
  amcEntitlement?: any;
}

export interface UnifiedOtpVerifyResponse extends Partial<UnifiedSessionPayload> {
  success: boolean;
  routingDecision: UnifiedRoutingDecision;
  requiresContextSelection: boolean;
  requiresDeviceRegistration: boolean;
  personId: string;
  globalCustomerId?: string | null;
  phoneNumber?: string;
  proofToken: string;
  contexts: UnifiedAccountContext[];
  memberships?: any[];
  membershipStatus?: string;
  blockedFarmerContexts?: UnifiedAccountContext[];
  blockedBuyerContexts?: UnifiedAccountContext[];
  device?: MaskedMobileDevice;
  activeDevices?: MaskedMobileDevice[];
  unreadAlertsCount?: number;
}

export interface DeviceListResponse {
  success: boolean;
  personId: string;
  maxDevices: number;
  activeDevices: MaskedMobileDevice[];
  revokedDevices: MaskedMobileDevice[];
  alerts: MobileSecurityAlert[];
  unreadAlertsCount: number;
}

export interface DeviceRecoveryCompleteResponse {
  success: boolean;
  message: string;
  recovery: {
    personId: string;
    revokedPrimaryDevice: MaskedMobileDevice | null;
    promotedDevice: MaskedMobileDevice | null;
    registeredPrimaryDevice: MaskedMobileDevice | null;
    activeDevices: MaskedMobileDevice[];
  };
  routingDecision: UnifiedRoutingDecision;
  contexts: UnifiedAccountContext[];
  memberships?: any[];
  proofToken: string;
}

export interface StaffInvitationDetails {
  invitationId: string;
  organizationId: string;
  dairyName: string;
  dairyCode?: string;
  centerId?: string | null;
  centerName?: string | null;
  fullName: string;
  role: string;
  maskedMobile: string;
  expiresAt: string;
  status: string;
}
