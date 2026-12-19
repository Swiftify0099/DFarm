import { Router } from 'express';
import { AttendanceController } from './attendance.controller.js';
import { authenticate } from '../../middleware/authenticate.js';
import { requireRole } from '../../middleware/authorize.js';
import { enforceEmployeeTenantMiddleware } from './employee-tenant-context.js';
import { UserRole } from '@dfarm/shared-types';

const router = Router();

router.use(authenticate);
router.use(enforceEmployeeTenantMiddleware);

// Shifts
router.post(
  '/shifts',
  requireRole([UserRole.PRIMARY_DAIRY_ADMIN, UserRole.DAIRY_OWNER, UserRole.DAIRY_ADMIN]),
  AttendanceController.createShift
);

router.get(
  '/shifts',
  requireRole([
    UserRole.PRIMARY_DAIRY_ADMIN,
    UserRole.DAIRY_OWNER,
    UserRole.DAIRY_ADMIN,
    UserRole.CENTER_MANAGER,
    UserRole.SUPERVISOR,
    UserRole.COLLECTION_OPERATOR,
  ]),
  AttendanceController.listShifts
);

// Attendance
router.post(
  '/',
  requireRole([
    UserRole.PRIMARY_DAIRY_ADMIN,
    UserRole.DAIRY_OWNER,
    UserRole.DAIRY_ADMIN,
    UserRole.CENTER_MANAGER,
    UserRole.SUPERVISOR,
  ]),
  AttendanceController.recordAttendance
);

router.put(
  '/:id/correct',
  requireRole([
    UserRole.PRIMARY_DAIRY_ADMIN,
    UserRole.DAIRY_OWNER,
    UserRole.DAIRY_ADMIN,
    UserRole.CENTER_MANAGER,
    UserRole.SUPERVISOR,
  ]),
  AttendanceController.correctAttendance
);

router.get(
  '/:id/audits',
  requireRole([
    UserRole.PRIMARY_DAIRY_ADMIN,
    UserRole.DAIRY_OWNER,
    UserRole.DAIRY_ADMIN,
    UserRole.CENTER_MANAGER,
    UserRole.SUPERVISOR,
    UserRole.ACCOUNTANT,
  ]),
  AttendanceController.listAttendanceAudits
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
  AttendanceController.listAttendance
);

router.get(
  '/reports/summary',
  requireRole([
    UserRole.PRIMARY_DAIRY_ADMIN,
    UserRole.DAIRY_OWNER,
    UserRole.DAIRY_ADMIN,
    UserRole.CENTER_MANAGER,
    UserRole.ACCOUNTANT,
  ]),
  AttendanceController.getAttendanceReport
);

// Leaves
router.post(
  '/leaves',
  requireRole([
    UserRole.PRIMARY_DAIRY_ADMIN,
    UserRole.DAIRY_OWNER,
    UserRole.DAIRY_ADMIN,
    UserRole.CENTER_MANAGER,
    UserRole.SUPERVISOR,
    UserRole.COLLECTION_OPERATOR,
    UserRole.ACCOUNTANT,
  ]),
  AttendanceController.createLeave
);

router.put(
  '/leaves/:id/approve',
  requireRole([UserRole.PRIMARY_DAIRY_ADMIN, UserRole.DAIRY_OWNER, UserRole.DAIRY_ADMIN, UserRole.CENTER_MANAGER]),
  AttendanceController.approveLeave
);

router.get(
  '/leaves',
  requireRole([
    UserRole.PRIMARY_DAIRY_ADMIN,
    UserRole.DAIRY_OWNER,
    UserRole.DAIRY_ADMIN,
    UserRole.CENTER_MANAGER,
    UserRole.SUPERVISOR,
    UserRole.ACCOUNTANT,
  ]),
  AttendanceController.listLeaves
);

export const attendanceRouter = router;
