import { Router } from 'express';
import { EmployeeController } from './employee.controller.js';
import { authenticate } from '../../middleware/authenticate.js';
import { requireRole } from '../../middleware/authorize.js';
import { enforceEmployeeTenantMiddleware } from './employee-tenant-context.js';
import { UserRole } from '@dfarm/shared-types';

const router = Router();

// All employee routes require authentication & strict non-platform tenant context
router.use(authenticate);
router.use(enforceEmployeeTenantMiddleware);

// Employee CRUD
router.post(
  '/',
  requireRole([UserRole.PRIMARY_DAIRY_ADMIN, UserRole.DAIRY_OWNER, UserRole.DAIRY_ADMIN, UserRole.CENTER_MANAGER]),
  EmployeeController.createEmployee
);

router.get(
  '/',
  requireRole([
    UserRole.PRIMARY_DAIRY_ADMIN,
    UserRole.DAIRY_OWNER,
    UserRole.DAIRY_ADMIN,
    UserRole.CENTER_MANAGER,
    UserRole.SUPERVISOR,
    UserRole.ACCOUNTANT,
  ]),
  EmployeeController.listEmployees
);

// Advances (registered before /:id to prevent route shadowing)
router.get(
  '/advances',
  requireRole([
    UserRole.PRIMARY_DAIRY_ADMIN,
    UserRole.DAIRY_OWNER,
    UserRole.DAIRY_ADMIN,
    UserRole.CENTER_MANAGER,
    UserRole.ACCOUNTANT,
  ]),
  EmployeeController.listAdvances
);

router.post(
  '/advances/:advanceId/approve',
  requireRole([UserRole.PRIMARY_DAIRY_ADMIN, UserRole.DAIRY_OWNER, UserRole.DAIRY_ADMIN]),
  EmployeeController.approveAdvance
);

router.get(
  '/:id',
  requireRole([
    UserRole.PRIMARY_DAIRY_ADMIN,
    UserRole.DAIRY_OWNER,
    UserRole.DAIRY_ADMIN,
    UserRole.CENTER_MANAGER,
    UserRole.SUPERVISOR,
    UserRole.ACCOUNTANT,
  ]),
  EmployeeController.getEmployee
);

router.put(
  '/:id',
  requireRole([UserRole.PRIMARY_DAIRY_ADMIN, UserRole.DAIRY_OWNER, UserRole.DAIRY_ADMIN, UserRole.CENTER_MANAGER]),
  EmployeeController.updateEmployee
);

router.delete(
  '/:id',
  requireRole([UserRole.PRIMARY_DAIRY_ADMIN, UserRole.DAIRY_OWNER, UserRole.DAIRY_ADMIN, UserRole.CENTER_MANAGER]),
  EmployeeController.archiveEmployee
);

// Role Assignment (Only Dairy Owner / Dairy Admin)
router.post(
  '/:id/role',
  requireRole([UserRole.PRIMARY_DAIRY_ADMIN, UserRole.DAIRY_OWNER, UserRole.DAIRY_ADMIN]),
  EmployeeController.assignRole
);

// Center Assignment
router.post(
  '/:id/centers',
  requireRole([UserRole.PRIMARY_DAIRY_ADMIN, UserRole.DAIRY_OWNER, UserRole.DAIRY_ADMIN, UserRole.CENTER_MANAGER]),
  EmployeeController.assignCenter
);

// Salary Structures
router.post(
  '/:id/salary-structure',
  requireRole([UserRole.PRIMARY_DAIRY_ADMIN, UserRole.DAIRY_OWNER, UserRole.DAIRY_ADMIN, UserRole.ACCOUNTANT]),
  EmployeeController.createSalaryStructure
);

router.get(
  '/:id/salary-structure',
  requireRole([
    UserRole.PRIMARY_DAIRY_ADMIN,
    UserRole.DAIRY_OWNER,
    UserRole.DAIRY_ADMIN,
    UserRole.ACCOUNTANT,
    UserRole.CENTER_MANAGER,
    UserRole.SUPERVISOR,
  ]),
  EmployeeController.getSalaryStructure
);

router.get(
  '/:id/salary-history',
  requireRole([
    UserRole.PRIMARY_DAIRY_ADMIN,
    UserRole.DAIRY_OWNER,
    UserRole.DAIRY_ADMIN,
    UserRole.ACCOUNTANT,
    UserRole.CENTER_MANAGER,
  ]),
  EmployeeController.getSalaryHistory
);

// Employee Advance Request (per employee)
router.post(
  '/:id/advances',
  requireRole([
    UserRole.PRIMARY_DAIRY_ADMIN,
    UserRole.DAIRY_OWNER,
    UserRole.DAIRY_ADMIN,
    UserRole.CENTER_MANAGER,
    UserRole.ACCOUNTANT,
  ]),
  EmployeeController.requestAdvance
);

export const employeeRouter = router;
