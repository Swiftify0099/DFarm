import { type BuyerOrderSellerType, type DeliverySlotDTO, type SellerDeliveryPolicyDTO } from '@dfarm/shared-types';
export declare class BuyerDeliveryPolicyService {
    /**
     * Reads authoritative seller delivery coverage, COD policy, tax/charge config, and slots.
     * Defaults FAIL-CLOSED (`deliveryEnabled: false`, empty PIN codes, zero invented fees/taxes).
     * Never reuses Dairy discovery radius as delivery eligibility.
     */
    getPolicy(sellerType: BuyerOrderSellerType, organizationId: string | null, sellerName: string): Promise<SellerDeliveryPolicyDTO>;
    isPinServiceable(policy: SellerDeliveryPolicyDTO, pinCode: string): boolean;
    upsertPolicy(params: {
        sellerType: BuyerOrderSellerType;
        organizationId: string | null;
        sellerName: string;
        actorUserId: string;
        deliveryEnabled: boolean;
        serviceablePinCodes: string[];
        codEnabled: boolean;
        onlinePaymentEnabled: boolean;
        deliveryCharge?: number;
        freeDeliveryMinOrder?: number | null;
        taxRatePercent?: number;
        slots?: DeliverySlotDTO[];
        subscriptionsEnabled?: boolean;
        cartExpiryMinutes?: number | null;
    }): Promise<SellerDeliveryPolicyDTO>;
}
export declare const buyerDeliveryPolicyService: BuyerDeliveryPolicyService;
//# sourceMappingURL=BuyerDeliveryPolicyService.d.ts.map