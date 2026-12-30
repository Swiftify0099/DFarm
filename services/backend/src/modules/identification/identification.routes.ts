import { Router } from 'express';
import { IdentificationController } from './identification.controller.js';
import { authenticate } from '../../middleware/authenticate.js';
import { createStrictTenantMiddleware } from '../shared/strict-tenant-context.js';
import { validateRequest } from '../../middleware/validate-request.js';
import {
  StartIdentificationSessionSchema,
  FaceIdentificationInputSchema,
  RfidIdentificationInputSchema,
  SupervisorVerificationInputSchema,
} from '@dfarm/shared-validation';
import { z } from 'zod';
import { UserRole } from '@dfarm/shared-types';
import { ForbiddenError } from '../../shared/errors/app-error.js';

const SessionIdParamSchema = z.object({
  sessionId: z.string().uuid('Session ID must be a valid UUID'),
});

export const identificationRouter = Router();
identificationRouter.use(authenticate);
identificationRouter.use((req, _res, next) => {
  if (req.auth?.role === UserRole.MILK_BUYER) {
    return next(
      new ForbiddenError('Milk Buyer accounts cannot access kiosk identification endpoints.', 'STAFF_ROLE_REQUIRED')
    );
  }
  next();
});
identificationRouter.use(createStrictTenantMiddleware({ rejectPlatformRoles: true }));

// 1. Start Session
identificationRouter.post(
  '/session',
  validateRequest({ body: StartIdentificationSessionSchema }),
  IdentificationController.startSession
);

// 2. Query Session State
identificationRouter.get(
  '/session/:sessionId',
  validateRequest({ params: SessionIdParamSchema }),
  IdentificationController.getSession
);

// 3. Method 1: Face Recognition
identificationRouter.post(
  '/face',
  validateRequest({ body: FaceIdentificationInputSchema }),
  IdentificationController.identifyByFace
);

// 4. Method 2: RFID Card Tap
identificationRouter.post(
  '/rfid',
  validateRequest({ body: RfidIdentificationInputSchema }),
  IdentificationController.identifyByRfid
);

// 5. Method 3: Supervisor Manual Verification
identificationRouter.post(
  '/supervisor-verify',
  validateRequest({ body: SupervisorVerificationInputSchema }),
  IdentificationController.verifyBySupervisor
);

// 6. Identification Audit Telemetry
identificationRouter.get(
  '/audit',
  IdentificationController.getAuditLogs
);

