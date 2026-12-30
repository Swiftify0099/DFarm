import { ITokenService, JwtTokenType, TokenPayloadInput, VerifiedTokenClaims } from '../../application/ports/index.js';
export interface TokenClaims {
    userId: string;
    organizationId?: string;
    centerId?: string;
    globalCustomerId?: string;
    buyerMembershipId?: string;
    personId?: string;
    mobileDeviceId?: string;
    mobileDeviceSlot?: 'PRIMARY' | 'SECONDARY';
    mobileSessionVersion?: number;
    purpose?: string;
    role: string;
    actorType: 'STAFF' | 'CUSTOMER';
    fullName?: string;
    phoneNumber?: string;
    deviceId?: string;
    tokenType?: JwtTokenType;
    jti?: string;
    iss?: string;
    aud?: string;
    iat?: number;
    exp?: number;
}
export declare class HmacJwtTokenService implements ITokenService {
    private readonly explicitSecret?;
    constructor(secret?: string);
    private getSecret;
    signToken(payload: TokenPayloadInput, expiresInSeconds?: number): string;
    verifyToken(token: string): VerifiedTokenClaims;
}
//# sourceMappingURL=HmacJwtTokenService.d.ts.map