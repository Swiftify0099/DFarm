import { Request, Response, NextFunction } from 'express';
import { type MobileDeviceSlot } from '../../application/services/PersonalDeviceService.js';
export interface AuthenticatedUser {
    userId: string;
    organizationId?: string;
    centerId?: string;
    globalCustomerId?: string;
    buyerMembershipId?: string;
    role: string;
    actorType: 'STAFF' | 'CUSTOMER';
    fullName?: string;
    phoneNumber?: string;
    personId?: string;
    deviceId?: string;
    mobileDeviceId?: string;
    mobileDeviceSlot?: MobileDeviceSlot;
    mobileSessionVersion?: number;
    tokenType?: 'access' | 'refresh';
    jti?: string;
    exp?: number;
    centerIds?: string[];
    permissions?: string[];
    registrationStatus?: string;
}
declare global {
    namespace Express {
        interface Request {
            user?: AuthenticatedUser;
        }
    }
}
export declare function resolveVerifiedPresentationUser(token: string): Promise<AuthenticatedUser>;
export declare function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void>;
export declare function optionalAuthenticate(req: Request, _res: Response, next: NextFunction): Promise<void>;
/**
 * Dedicated authentication middleware for Dairy Admin SSE streaming endpoints (/dairy-admin/events).
 * Rejects raw access tokens in URL query strings (400/401).
 */
export declare function authenticateSseStream(req: Request, res: Response, next: NextFunction): Promise<void>;
/**
 * Dedicated authentication middleware for Super Admin SSE streaming endpoints (/super-admin/events).
 * Rejects raw access tokens in URL query strings and enforces platform staff roles + super-admin-sse audience.
 */
export declare function authenticateSuperAdminSseStream(req: Request, res: Response, next: NextFunction): Promise<void>;
/**
 * Dedicated authentication middleware for Customer App SSE streaming endpoints (/customers/events).
 * Supports short-lived customer-sse tickets (web EventSource) or Bearer token header (React Native XHR/fetch).
 */
export declare function authenticateCustomerSseStream(req: Request, res: Response, next: NextFunction): Promise<void>;
//# sourceMappingURL=authenticate.d.ts.map