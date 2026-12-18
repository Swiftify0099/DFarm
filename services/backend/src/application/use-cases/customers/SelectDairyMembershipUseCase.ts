import { ICustomerMembershipRepository, ITokenService, ICustomerRepository } from '../../ports/index.js';
import { DomainValidationError, CustomerNotFoundError } from '../../../domain/errors/index.js';
import { personalDeviceService, type MobileDeviceSlot } from '../../services/PersonalDeviceService.js';
import { getDefaultPermissionsForRole } from '@dfarm/shared-types';

export interface SelectDairyMembershipParams {
  globalCustomerId?: string;
  dairyId: string;
  phone?: string;
  tenantCustomerId?: string;
  personId?: string;
  mobileDeviceId?: string;
  mobileDeviceSlot?: MobileDeviceSlot;
  mobileSessionVersion?: number;
}

export class SelectDairyMembershipUseCase {
  constructor(
    private readonly membershipRepo: ICustomerMembershipRepository,
    private readonly tokenService: ITokenService,
    private readonly customerRepo?: ICustomerRepository
  ) {}

  public async execute(params: SelectDairyMembershipParams): Promise<{
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
    selectedDairy: {
      dairyId: string;
      dairyName: string | null;
      dairyCode?: string | null;
      farmerCode?: string | null;
      tenantCustomerId: string;
      membershipStatus: string;
      centerId?: string | null;
      centerName?: string | null;
      permissions?: string[];
    };
    permissions?: string[];
    user: {
      id: string;
      globalCustomerId?: string;
      selectedDairyId: string;
      status: string;
      actorType?: 'CUSTOMER';
      role?: 'FARMER_CUSTOMER';
      permissions?: string[];
      farmerCode?: string | null;
      customerProfile: {
        name: string;
        dairyName: string | null;
        village?: string;
      };
    };
  }> {
    let globalCustomerId = params.globalCustomerId;

    if (!globalCustomerId && params.phone) {
      const identity = await this.membershipRepo.findGlobalIdentityByPhone(params.phone);
      if (identity) {
        globalCustomerId = identity.id;
      }
    }

    if (!globalCustomerId && params.tenantCustomerId && this.customerRepo) {
      const customer = await this.customerRepo.findById(params.tenantCustomerId, params.dairyId);
      if (customer?.globalCustomerId) {
        globalCustomerId = customer.globalCustomerId;
      } else if (customer?.mobileNumber) {
        const identity = await this.membershipRepo.findGlobalIdentityByPhone(customer.mobileNumber);
        if (identity) globalCustomerId = identity.id;
      }
    }

    if (!globalCustomerId) {
      throw new DomainValidationError('Global customer identity could not be resolved.');
    }

    const membership = await this.membershipRepo.findMembership(globalCustomerId, params.dairyId);
    if (!membership) {
      throw new CustomerNotFoundError(`Membership for dairy ${params.dairyId}`);
    }

    if (membership.membershipStatus !== 'APPROVED') {
      throw new DomainValidationError(
        `Cannot switch to ${membership.dairyName}: registration status is ${membership.membershipStatus}. Only approved memberships can be selected.`
      );
    }

    // Sign new tenant-scoped access token (preserving personal mobile device binding if present)
    const deviceClaims =
      params.personId && params.mobileDeviceId
        ? {
            personId: params.personId,
            phoneNumber: params.phone,
            mobileDeviceId: params.mobileDeviceId,
            mobileDeviceSlot: params.mobileDeviceSlot,
            mobileSessionVersion: params.mobileSessionVersion,
          }
        : {};

    const accessToken = this.tokenService.signToken({
      userId: membership.tenantCustomerId,
      organizationId: membership.organizationId,
      centerId: membership.centerId || undefined,
      globalCustomerId: membership.globalCustomerId,
      role: 'FARMER_CUSTOMER',
      actorType: 'CUSTOMER',
      tokenType: 'access',
      ...deviceClaims,
    }, 86400);

    const refreshToken = this.tokenService.signToken({
      userId: membership.tenantCustomerId,
      organizationId: membership.organizationId,
      centerId: membership.centerId || undefined,
      globalCustomerId: membership.globalCustomerId,
      role: 'FARMER_CUSTOMER',
      actorType: 'CUSTOMER',
      tokenType: 'refresh',
      ...deviceClaims,
    }, 30 * 86400);

    if (params.personId && params.mobileDeviceId) {
      const accessClaims = this.tokenService.verifyToken(accessToken);
      const refreshClaims = this.tokenService.verifyToken(refreshToken);
      await personalDeviceService.recordIssuedMobileSessionTokens({
        personId: params.personId,
        mobileDeviceId: params.mobileDeviceId,
        actorType: 'CUSTOMER',
        organizationId: membership.organizationId,
        role: 'FARMER_CUSTOMER',
        tokens: [
          { jti: accessClaims.jti, tokenType: 'access', exp: accessClaims.exp },
          { jti: refreshClaims.jti, tokenType: 'refresh', exp: refreshClaims.exp },
        ],
      });
    }

    let resolvedCustomerName = membership.customerName;
    if (!resolvedCustomerName && this.customerRepo) {
      const cust = await this.customerRepo.findById(membership.tenantCustomerId, membership.organizationId);
      if (cust?.fullName) {
        resolvedCustomerName = cust.fullName;
      }
    }
    const finalCustomerName = resolvedCustomerName || membership.farmerCode || '';
    const farmerPermissions =
      membership.membershipStatus === 'APPROVED' ? getDefaultPermissionsForRole('FARMER_CUSTOMER') : [];

    return {
      accessToken,
      refreshToken,
      expiresIn: 86400,
      permissions: farmerPermissions,
      selectedDairy: {
        dairyId: membership.organizationId,
        dairyName: membership.dairyName,
        dairyCode: membership.dairyCode,
        farmerCode: membership.farmerCode,
        tenantCustomerId: membership.tenantCustomerId,
        membershipStatus: membership.membershipStatus,
        centerId: membership.centerId,
        centerName: membership.centerName,
        permissions: farmerPermissions,
      },
      user: {
        id: membership.tenantCustomerId,
        globalCustomerId: membership.globalCustomerId,
        selectedDairyId: membership.organizationId,
        status: membership.membershipStatus,
        actorType: 'CUSTOMER',
        role: 'FARMER_CUSTOMER',
        permissions: farmerPermissions,
        farmerCode: membership.farmerCode,
        customerProfile: {
          name: finalCustomerName,
          dairyName: membership.dairyName,
        },
      },
    };
  }
}
