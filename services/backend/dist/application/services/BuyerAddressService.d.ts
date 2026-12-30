import { type BuyerAddressDTO } from '@dfarm/shared-types';
export interface BuyerAddressScope {
    globalCustomerId: string;
    buyerMembershipId: string;
    organizationId: string;
}
export interface SaveBuyerAddressInput {
    label?: string;
    customLabel?: string | null;
    recipientName?: string | null;
    houseBuilding: string;
    streetArea: string;
    landmark?: string | null;
    city: string;
    state?: string | null;
    pinCode: string;
    latitude?: number | null;
    longitude?: number | null;
    coordSource?: string | null;
    isDefault?: boolean;
}
export declare class BuyerAddressService {
    list(scope: BuyerAddressScope): Promise<BuyerAddressDTO[]>;
    create(scope: BuyerAddressScope, input: SaveBuyerAddressInput): Promise<BuyerAddressDTO>;
    update(scope: BuyerAddressScope, addressId: string, input: Partial<SaveBuyerAddressInput>): Promise<BuyerAddressDTO>;
    selectDefault(scope: BuyerAddressScope, addressId: string): Promise<BuyerAddressDTO>;
    remove(scope: BuyerAddressScope, addressId: string): Promise<{
        deletedId: string;
    }>;
}
export declare const buyerAddressService: BuyerAddressService;
//# sourceMappingURL=BuyerAddressService.d.ts.map