import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../shared/errors/app-error.js';
interface PostgrestErrorLike {
    code?: string;
    message?: string;
    details?: string;
    detail?: string;
    hint?: string;
    table?: string;
    column?: string;
    constraint?: string;
}
export declare function errorHandler(err: Error | AppError | ZodError | PostgrestErrorLike, req: Request, res: Response, _next: NextFunction): Response | void;
export {};
//# sourceMappingURL=error-handler.d.ts.map