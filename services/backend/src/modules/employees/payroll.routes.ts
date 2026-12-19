import { Router } from 'express';
import { PayrollController } from './payroll.controller.js';
import { authenticate } from '../../middleware/authenticate.js';
import { requireRole } from '../../middleware/authorize.js';
import { enforceEmployeeTenantMiddleware } from './employee-tenant-context.js';
import { UserRole } from '@dfarm/shared-types';

const router = Router();

router.use(authenticate);
router.use(enforceEmployeeTenantMiddleware);

// Lifecycle
router.post(
  '/',
  requireRole([UserRole.PRIMARY_DAIRY_ADMIN, UserRole.DAIRY_OWNER, UserRole.DAIRY_ADMIN, UserRole.ACCOUNTANT]),
  PayrollController.initiatePayrollRun
);

router.post(
  '/:id/calculate',
  requireRole([UserRole.PRIMARY_DAIRY_ADMIN, UserRole.DAIRY_OWNER, UserRole.DAIRY_ADMIN, UserRole.ACCOUNTANT]),
  PayrollController.calculatePayrollRun
);

router.post(
  '/:id/approve',
  requireRole([UserRole.PRIMARY_DAIRY_ADMIN, UserRole.DAIRY_OWNER, UserRole.DAIRY_ADMIN]),
  PayrollController.approvePayrollRun
);

router.post(
  '/:id/finalize',
  requireRole([UserRole.PRIMARY_DAIRY_ADMIN, UserRole.DAIRY_OWNER, UserRole.DAIRY_ADMIN]),
  PayrollController.finalizePayrollRun
);

router.post(
  '/payments',
  requireRole([UserRole.PRIMARY_DAIRY_ADMIN, UserRole.DAIRY_OWNER, UserRole.DAIRY_ADMIN, UserRole.ACCOUNTANT]),
  PayrollController.recordSalaryPayment
);

router.get(
  '/payments',
  requireRole([
    UserRole.PRIMARY_DAIRY_ADMIN,
    UserRole.DAIRY_OWNER,
    UserRole.DAIRY_ADMIN,
    UserRole.ACCOUNTANT,
    UserRole.CENTER_MANAGER,
  ]),
  PayrollController.listSalaryPayments
);

router.get(
  '/',
  requireRole([
    UserRole.PRIMARY_DAIRY_ADMIN,
    UserRole.DAIRY_OWNER,
    UserRole.DAIRY_ADMIN,
    UserRole.ACCOUNTANT,
    UserRole.CENTER_MANAGER,
  ]),
  PayrollController.listPayrollRuns
);

// Specific sub-resource routes must precede generic /:id parameter route
router.get(
  '/payslips/:id',
  PayrollController.getPayslip
);

router.get(
  '/:id/audits',
  requireRole([
    UserRole.PRIMARY_DAIRY_ADMIN,
    UserRole.DAIRY_OWNER,
    UserRole.DAIRY_ADMIN,
    UserRole.ACCOUNTANT,
    UserRole.CENTER_MANAGER,
  ]),
  PayrollController.listPayrollAudits
);

router.get(
  '/:id',
  requireRole([
    UserRole.PRIMARY_DAIRY_ADMIN,
    UserRole.DAIRY_OWNER,
    UserRole.DAIRY_ADMIN,
    UserRole.ACCOUNTANT,
    UserRole.CENTER_MANAGER,
  ]),
  PayrollController.getPayrollRun
);

export const payrollRouter = router;
