// ==============================================================================
// DFARM - SMART DAIRY MANAGEMENT SYSTEM
// BIOMETRICS REST API ROUTER
// ==============================================================================

import { Router } from 'express';
import { BiometricController } from './biometric.controller.js';
import { authenticate } from '../../middleware/authenticate.js';
import { requireOrganizationAccess, requireRole } from '../../middleware/authorize.js';
import { validateRequest } from '../../middleware/validate-request.js';
import { UserRole } from '@dfarm/shared-types';
import { ForbiddenError } from '../../shared/errors/app-error.js';
import {
  FaceEnrollmentInputSchema,
  FaceRevocationInputSchema,
} from '@dfarm/shared-validation';
import { z } from 'zod';

const CustomerIdParamSchema = z.object({
  customerId: z.string().uuid('Valid customer UUID parameter is required'),
});

// Router for customer-specific biometric actions (/api/v1/customers/:customerId/...)
export const customerBiometricRouter = Router({ mergeParams: true });

const requireCustomerBiometricOrgAccess = requireOrganizationAccess(
  (req) =>
    (req.headers['x-dairy-tenant-id'] as string) ||
    (req.headers['x-dairy-id'] as string) ||
    (req.headers['x-organization-id'] as string) ||
    (req.body?.organizationId as string) ||
    (req.query?.['organizationId'] as string)
);

// 1. Face Enrollment
customerBiometricRouter.post(
  '/:customerId/face-enroll',
  authenticate,
  requireCustomerBiometricOrgAccess,
  requireRole([
    UserRole.SUPER_ADMIN,
    UserRole.DAIRY_OWNER,
    UserRole.DAIRY_ADMIN,
    UserRole.CENTER_MANAGER,
    UserRole.REGISTRATION_OFFICER,
  ]),
  validateRequest({
    params: CustomerIdParamSchema,
    body: FaceEnrollmentInputSchema,
  }),
  BiometricController.enrollFace
);

// 2. Face Enrollment Status (Ordinary profile endpoints must never return templates)
customerBiometricRouter.get(
  '/:customerId/face-status',
  authenticate,
  (req, _res, next) => {
    if (req.auth?.role === UserRole.MILK_BUYER) {
      return next(
        new ForbiddenError('Milk Buyer accounts cannot access biometric endpoints.', 'BIOMETRIC_FORBIDDEN')
      );
    }
    next();
  },
  requireCustomerBiometricOrgAccess,
  validateRequest({
    params: CustomerIdParamSchema,
  }),
  BiometricController.getFaceStatus
);

// 3. Face Revocation / Erasure
customerBiometricRouter.post(
  '/:customerId/face-revoke',
  authenticate,
  requireCustomerBiometricOrgAccess,
  requireRole([
    UserRole.SUPER_ADMIN,
    UserRole.DAIRY_OWNER,
    UserRole.DAIRY_ADMIN,
    UserRole.CENTER_MANAGER,
    UserRole.REGISTRATION_OFFICER,
  ]),
  validateRequest({
    params: CustomerIdParamSchema,
    body: FaceRevocationInputSchema,
  }),
  BiometricController.revokeFace
);

// Router for global identity endpoints (/api/v1/identity/...)
export const identityBiometricRouter = Router();

// List active face models and calibration thresholds
identityBiometricRouter.get(
  '/face-models',
  authenticate,
  (req, _res, next) => {
    if (req.auth?.role === UserRole.MILK_BUYER) {
      return next(
        new ForbiddenError('Milk Buyer accounts cannot access biometric model endpoints.', 'BIOMETRIC_FORBIDDEN')
      );
    }
    next();
  },
  BiometricController.listModels
);
