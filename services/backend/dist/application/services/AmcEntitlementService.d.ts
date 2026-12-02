import type { DairyEntitlementStatusDTO } from '@dfarm/shared-types';
export declare class AmcEntitlementService {
    /**
     * Computes authoritative AMC lifecycle status & access entitlements for a dairy organization.
     * Separated strictly from manual/platform SUSPENDED state:
     * - Normal expiry enters GRACE_PERIOD (within gracePeriodDays) then EXPIRED.
     * - Normal expiry warns clearly without unexpected operational shutdown unless policy is READ_ONLY or BLOCK.
     */
    computeEntitlementFromRow(params: {
        dairyId: string;
        orgStatus?: string | null;
        orgSuspensionReason?: string | null;
        timezone?: string | null;
        subscriptionRow?: any | null;
        now?: Date;
    }): DairyEntitlementStatusDTO;
    getDairyEntitlement(dairyId?: string | null): Promise<DairyEntitlementStatusDTO>;
}
export declare const amcEntitlementService: AmcEntitlementService;
//# sourceMappingURL=AmcEntitlementService.d.ts.map