import type { Request, Response, NextFunction } from 'express';
import type { AuthContext } from '../../middleware/authenticate.js';
export declare class BiometricController {
    /**
     * Validates and resolves explicit tenant selection headers (`X-Dairy-Tenant-Id`,
     * `X-Dairy-Id`, `X-Organization-Id`) with strict consistency checks and platform
     * authorization verification before forwarding to BiometricService.
     */
    static resolveValidatedTenantOrganizationId(req: Request, authContext: AuthContext): Promise<string | undefined>;
    /**
     * POST /api/v1/customers/:customerId/face-enroll
     */
    static enrollFace(req: Request, res: Response, next: NextFunction): Promise<Response | void>;
    /**
     * GET /api/v1/customers/:customerId/face-status
     */
    static getFaceStatus(req: Request, res: Response, next: NextFunction): Promise<Response | void>;
    /**
     * POST /api/v1/customers/:customerId/face-revoke
     */
    static revokeFace(req: Request, res: Response, next: NextFunction): Promise<Response | void>;
    /**
     * GET /api/v1/identity/face-models
     */
    static listModels(req: Request, res: Response, next: NextFunction): Promise<Response | void>;
}
//# sourceMappingURL=biometric.controller.d.ts.map