import { queryEmployeeTenant, withEmployeeTenantTransaction } from './employee-tenant-context.js';
import {
  type Employee,
  EmploymentStatus,
  EmploymentType,
  UserRole,
} from '@dfarm/shared-types';
import {
  BadRequestError,
  NotFoundError,
  ForbiddenError,
  ConflictError,
} from '../../shared/errors/app-error.js';
import type { AuthContext } from '../../middleware/authenticate.js';

export class EmployeeService {
  /**
   * Register a new employee
   */
  public static async createEmployee(
    data: {
      employeeCode?: string;
      firstName: string;
      lastName: string;
      mobileNumber: string;
      email?: string | null;
      nationalIdMask?: string | null;
      addressLine1?: string | null;
      addressLine2?: string | null;
      city?: string | null;
      state?: string | null;
      postalCode?: string | null;
      joiningDate: string;
      employmentStatus?: EmploymentStatus;
      employmentType?: EmploymentType;
      designation: string;
      department: string;
      primaryCenterId?: string | null;
      emergencyContactName?: string | null;
      emergencyContactPhone?: string | null;
      emergencyContactRelation?: string | null;
      emergencyContactApproved?: boolean;
      bankName?: string | null;
      bankAccountNumberMask?: string | null;
      bankIfsc?: string | null;
      role?: UserRole;
      createUserAccount?: boolean;
      username?: string;
    },
    auth: AuthContext
  ): Promise<Employee> {
    return withEmployeeTenantTransaction(auth, async (client, organizationId) => {

      // 1. Center verification if provided
      if (data.primaryCenterId) {
        const centerRes = await client.query(
          'SELECT id FROM dairy_centers WHERE id = $1 AND organization_id = $2',
          [data.primaryCenterId, organizationId]
        );
        if (centerRes.rows.length === 0) {
          throw new NotFoundError(`Center '${data.primaryCenterId}' not found in organization`, 'CENTER_NOT_FOUND');
        }
      }

      // 2. Generate or validate employee code
      let employeeCode = data.employeeCode?.trim();
      if (!employeeCode) {
        const countRes = await client.query(
          'SELECT COUNT(*)::int AS count FROM employees WHERE organization_id = $1',
          [organizationId]
        );
        const seq = (countRes.rows[0].count + 1).toString().padStart(4, '0');
        employeeCode = `EMP-${seq}`;
      }

      // Check unique employee code in org
      const existingCode = await client.query(
        'SELECT id FROM employees WHERE organization_id = $1 AND employee_code = $2',
        [organizationId, employeeCode]
      );
      if (existingCode.rows.length > 0) {
        throw new ConflictError(
          `Employee code '${employeeCode}' already exists in this organization`,
          'DUPLICATE_EMPLOYEE_CODE'
        );
      }

      const fullName = `${data.firstName.trim()} ${data.lastName.trim()}`;

      // Emergency contact policy: only approved if explicitly flagged
      const emergencyApproved = Boolean(data.emergencyContactApproved);

      // Mask sensitive fields if raw passed
      const nationalIdMask = data.nationalIdMask
        ? (data.nationalIdMask.length > 4 ? `XXXX-XXXX-${data.nationalIdMask.slice(-4)}` : data.nationalIdMask)
        : null;

      const bankMask = data.bankAccountNumberMask
        ? (data.bankAccountNumberMask.length > 4 ? `XXXXXX${data.bankAccountNumberMask.slice(-4)}` : data.bankAccountNumberMask)
        : null;

      // 3. Insert Employee
      const empInsert = await client.query(
        `INSERT INTO employees (
          organization_id, primary_center_id, employee_code, first_name, last_name, full_name,
          mobile_number, email, national_id_mask, address_line1, address_line2, city, state, postal_code,
          joining_date, employment_status, employment_type, designation, department,
          emergency_contact_name, emergency_contact_phone, emergency_contact_relation, emergency_contact_approved,
          bank_name, bank_account_number_mask, bank_ifsc, created_by
        ) VALUES (
          $1, $2, $3, $4, $5, $6,
          $7, $8, $9, $10, $11, $12, $13, $14,
          $15, $16, $17, $18, $19,
          $20, $21, $22, $23,
          $24, $25, $26, $27
        ) RETURNING *`,
        [
          organizationId,
          data.primaryCenterId || null,
          employeeCode,
          data.firstName.trim(),
          data.lastName.trim(),
          fullName,
          data.mobileNumber.trim(),
          data.email?.trim() || null,
          nationalIdMask,
          data.addressLine1 || null,
          data.addressLine2 || null,
          data.city || null,
          data.state || null,
          data.postalCode || null,
          data.joiningDate,
          data.employmentStatus || EmploymentStatus.ACTIVE,
          data.employmentType || EmploymentType.FULL_TIME,
          data.designation.trim(),
          data.department.trim(),
          emergencyApproved ? (data.emergencyContactName || null) : null,
          emergencyApproved ? (data.emergencyContactPhone || null) : null,
          emergencyApproved ? (data.emergencyContactRelation || null) : null,
          emergencyApproved,
          data.bankName || null,
          bankMask,
          data.bankIfsc || null,
          auth.userId,
        ]
      );

      const employee = empInsert.rows[0];

      // 4. Primary Center Assignment
      if (data.primaryCenterId) {
        await client.query(
          `INSERT INTO employee_center_assignments (employee_id, center_id, is_primary)
           VALUES ($1, $2, TRUE)
           ON CONFLICT (employee_id, center_id) DO NOTHING`,
          [employee.id, data.primaryCenterId]
        );
      }

      // 5. Optional Staff User Creation
      if (data.createUserAccount && data.role) {
        // Enforce admin permission for user creation
        if (
          auth.role !== UserRole.SUPER_ADMIN &&
          auth.role !== UserRole.PRIMARY_DAIRY_ADMIN &&
          auth.role !== UserRole.DAIRY_OWNER &&
          auth.role !== UserRole.DAIRY_ADMIN
        ) {
          throw new ForbiddenError(
            'Only Dairy Owner or Dairy Admin can create staff logins for employees',
            'STAFF_CREATION_FORBIDDEN'
          );
        }

        const username = data.username?.trim() || employeeCode.toLowerCase().replace(/[^a-z0-9]/g, '_');
        const userInsert = await client.query(
          `INSERT INTO users (organization_id, username, full_name, email, phone_number, role, status)
           VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE')
           RETURNING id`,
          [
            organizationId,
            username,
            fullName,
            data.email || `${username}@dfarm.local`,
            data.mobileNumber.trim(),
            data.role,
          ]
        );

        const newUserId = userInsert.rows[0].id;
        await client.query('UPDATE employees SET user_id = $1 WHERE id = $2 AND organization_id = $3', [
          newUserId,
          employee.id,
          organizationId,
        ]);
        employee.user_id = newUserId;

        if (data.primaryCenterId) {
          await client.query(
            `INSERT INTO user_center_assignments (user_id, center_id, is_primary)
             VALUES ($1, $2, TRUE)
             ON CONFLICT (user_id, center_id) DO NOTHING`,
            [newUserId, data.primaryCenterId]
          );
        }
      }

      return this.formatEmployee(employee, data.primaryCenterId ? [data.primaryCenterId] : []);
    });
  }

  /**
   * List employees with filtering and center scoping
   */
  public static async listEmployees(
    filters: {
      centerId?: string;
      department?: string;
      status?: EmploymentStatus;
      search?: string;
      limit?: number;
      offset?: number;
    },
    auth: AuthContext
  ): Promise<{ employees: Employee[]; total: number }> {
    return withEmployeeTenantTransaction(auth, async (client, organizationId) => {
      const params: unknown[] = [organizationId];
      let whereSql = ` WHERE e.organization_id = $1`;

      // Center restriction for center-scoped actors
      if (
        auth.role !== UserRole.SUPER_ADMIN &&
        auth.role !== UserRole.PRIMARY_DAIRY_ADMIN &&
        auth.role !== UserRole.DAIRY_OWNER &&
        auth.role !== UserRole.DAIRY_ADMIN
      ) {
        params.push(auth.centerIds);
        whereSql += ` AND (e.primary_center_id = ANY($${params.length}) OR EXISTS (
          SELECT 1 FROM employee_center_assignments eca
          WHERE eca.employee_id = e.id AND eca.center_id = ANY($${params.length})
        ))`;
      } else if (filters.centerId) {
        params.push(filters.centerId);
        whereSql += ` AND (e.primary_center_id = $${params.length} OR EXISTS (
          SELECT 1 FROM employee_center_assignments eca
          WHERE eca.employee_id = e.id AND eca.center_id = $${params.length}
        ))`;
      }

      if (filters.department) {
        params.push(filters.department);
        whereSql += ` AND e.department = $${params.length}`;
      }

      if (filters.status) {
        params.push(filters.status);
        whereSql += ` AND e.employment_status = $${params.length}`;
      }

      if (filters.search) {
        params.push(`%${filters.search}%`);
        whereSql += ` AND (e.full_name ILIKE $${params.length} OR e.employee_code ILIKE $${params.length} OR e.mobile_number ILIKE $${params.length})`;
      }

      const countRes = await client.query(
        `SELECT COUNT(*)::int AS total FROM employees e${whereSql}`,
        params
      );
      const total = countRes.rows[0]?.total || 0;

      const limit = Math.min(filters.limit || 50, 100);
      const offset = filters.offset || 0;
      const dataParams = [...params, limit, offset];

      const res = await client.query(
        `SELECT e.*, u.role AS user_role
         FROM employees e
         LEFT JOIN users u ON e.user_id = u.id
         ${whereSql}
         ORDER BY e.created_at DESC
         LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
        dataParams
      );

      const employeeIds = res.rows.map((r) => r.id);
      const centersByEmployee = new Map<string, string[]>();
      if (employeeIds.length > 0) {
        const centerAssignRes = await client.query(
          `SELECT eca.employee_id, eca.center_id
           FROM employee_center_assignments eca
           JOIN employees emp ON emp.id = eca.employee_id
           WHERE emp.organization_id = $1 AND eca.employee_id = ANY($2)`,
          [organizationId, employeeIds]
        );
        for (const row of centerAssignRes.rows) {
          const list = centersByEmployee.get(row.employee_id) || [];
          if (!list.includes(row.center_id)) {
            list.push(row.center_id);
          }
          centersByEmployee.set(row.employee_id, list);
        }
      }

      const employees = res.rows.map((row) =>
        this.formatEmployee(row, centersByEmployee.get(row.id) || [])
      );

      return { employees, total };
    });
  }

  /**
   * Get employee by ID
   */
  public static async getEmployeeById(id: string, auth: AuthContext): Promise<Employee> {
    return withEmployeeTenantTransaction(auth, async (client, organizationId) => {
      const res = await client.query(
        `SELECT e.*, u.role AS user_role
         FROM employees e
         LEFT JOIN users u ON e.user_id = u.id
         WHERE e.id = $1 AND e.organization_id = $2
         LIMIT 1`,
        [id, organizationId]
      );

      if (res.rows.length === 0) {
        throw new NotFoundError(`Employee '${id}' not found`, 'EMPLOYEE_NOT_FOUND');
      }

      const row = res.rows[0];
      const assignRes = await client.query(
        `SELECT center_id FROM employee_center_assignments WHERE employee_id = $1`,
        [id]
      );
      const assignedCenters: string[] = assignRes.rows.map((r) => r.center_id);

      // Center isolation check
      if (
        auth.role !== UserRole.SUPER_ADMIN &&
        auth.role !== UserRole.PRIMARY_DAIRY_ADMIN &&
        auth.role !== UserRole.DAIRY_OWNER &&
        auth.role !== UserRole.DAIRY_ADMIN
      ) {
        const hasAccess =
          (row.primary_center_id && auth.centerIds.includes(row.primary_center_id)) ||
          assignedCenters.some((c) => auth.centerIds.includes(c));

        if (!hasAccess) {
          throw new ForbiddenError('Actor does not have access to this employee center', 'CENTER_ACCESS_DENIED');
        }
      }

      // Load active salary structure if actor is authorized
      let salaryStructure;
      if (
        auth.role === UserRole.SUPER_ADMIN ||
        auth.role === UserRole.PRIMARY_DAIRY_ADMIN ||
        auth.role === UserRole.DAIRY_OWNER ||
        auth.role === UserRole.DAIRY_ADMIN ||
        auth.role === UserRole.ACCOUNTANT ||
        row.user_id === auth.userId
      ) {
        const salRes = await client.query(
          `SELECT * FROM employee_salary_structures WHERE employee_id = $1 AND organization_id = $2 AND is_active = TRUE LIMIT 1`,
          [id, organizationId]
        );
        if (salRes.rows.length > 0) {
          const s = salRes.rows[0];
          salaryStructure = {
            id: s.id,
            organizationId: s.organization_id,
            employeeId: s.employee_id,
            calculationBasis: s.calculation_basis,
            baseSalary: parseFloat(s.base_salary),
            hra: parseFloat(s.hra),
            travelAllowance: parseFloat(s.travel_allowance),
            specialAllowance: parseFloat(s.special_allowance),
            medicalAllowance: parseFloat(s.medical_allowance),
            grossSalary: parseFloat(s.gross_salary),
            providentFundEmployee: parseFloat(s.provident_fund_employee),
            professionalTax: parseFloat(s.professional_tax),
            tdsTax: parseFloat(s.tds_tax),
            otherDeductions: parseFloat(s.other_deductions),
            overtimeHourlyRate: parseFloat(s.overtime_hourly_rate),
            effectiveFrom: s.effective_from,
            effectiveTo: s.effective_to,
            isActive: s.is_active,
            createdBy: s.created_by,
            createdAt: s.created_at.toISOString(),
            updatedAt: s.updated_at.toISOString(),
          };
        }
      }

      const employee = this.formatEmployee(row, assignedCenters);
      employee.salaryStructure = salaryStructure;
      return employee;
    });
  }

  /**
   * Update employee details
   */
  public static async updateEmployee(
    id: string,
    updates: Partial<{
      firstName: string;
      lastName: string;
      mobileNumber: string;
      email: string | null;
      nationalIdMask: string | null;
      addressLine1: string | null;
      addressLine2: string | null;
      city: string | null;
      state: string | null;
      postalCode: string | null;
      joiningDate: string;
      terminationDate: string | null;
      employmentStatus: EmploymentStatus;
      employmentType: EmploymentType;
      designation: string;
      department: string;
      primaryCenterId: string | null;
      emergencyContactName: string | null;
      emergencyContactPhone: string | null;
      emergencyContactRelation: string | null;
      emergencyContactApproved: boolean;
      bankName: string | null;
      bankAccountNumberMask: string | null;
      bankIfsc: string | null;
    }>,
    auth: AuthContext
  ): Promise<Employee> {
    const existing = await this.getEmployeeById(id, auth);

    const ALLOWED_EMPLOYEE_UPDATE_COLUMNS = new Set([
      'updated_by',
      'first_name',
      'last_name',
      'full_name',
      'mobile_number',
      'email',
      'national_id_mask',
      'address_line1',
      'address_line2',
      'city',
      'state',
      'postal_code',
      'joining_date',
      'termination_date',
      'employment_status',
      'employment_type',
      'designation',
      'department',
      'primary_center_id',
      'emergency_contact_approved',
      'emergency_contact_name',
      'emergency_contact_phone',
      'emergency_contact_relation',
      'bank_name',
      'bank_account_number_mask',
      'bank_ifsc',
    ]);

    await withEmployeeTenantTransaction(auth, async (client, organizationId) => {
      const setClauses: string[] = ['updated_at = NOW()'];
      const values: unknown[] = [id, auth.userId];
      let paramIdx = 3;

      const pushAllowedColumn = (column: string, value: unknown): void => {
        if (!ALLOWED_EMPLOYEE_UPDATE_COLUMNS.has(column)) {
          throw new BadRequestError(`Column '${column}' cannot be updated`, 'INVALID_UPDATE_COLUMN');
        }
        setClauses.push(`${column} = $${paramIdx++}`);
        values.push(value);
      };

      setClauses.unshift('updated_by = $2');

      if (updates.firstName !== undefined || updates.lastName !== undefined) {
        const fn = updates.firstName ?? existing.firstName;
        const ln = updates.lastName ?? existing.lastName;
        pushAllowedColumn('first_name', fn);
        pushAllowedColumn('last_name', ln);
        pushAllowedColumn('full_name', `${fn} ${ln}`);
      }

      if (updates.mobileNumber !== undefined) {
        pushAllowedColumn('mobile_number', updates.mobileNumber);
      }

      if (updates.email !== undefined) {
        pushAllowedColumn('email', updates.email);
      }

      if (updates.nationalIdMask !== undefined) {
        const mask = updates.nationalIdMask && updates.nationalIdMask.length > 4
          ? `XXXX-XXXX-${updates.nationalIdMask.slice(-4)}`
          : updates.nationalIdMask;
        pushAllowedColumn('national_id_mask', mask);
      }

      if (updates.addressLine1 !== undefined) {
        pushAllowedColumn('address_line1', updates.addressLine1);
      }

      if (updates.addressLine2 !== undefined) {
        pushAllowedColumn('address_line2', updates.addressLine2);
      }

      if (updates.city !== undefined) {
        pushAllowedColumn('city', updates.city);
      }

      if (updates.state !== undefined) {
        pushAllowedColumn('state', updates.state);
      }

      if (updates.postalCode !== undefined) {
        pushAllowedColumn('postal_code', updates.postalCode);
      }

      if (updates.joiningDate !== undefined) {
        pushAllowedColumn('joining_date', updates.joiningDate);
      }

      if (updates.terminationDate !== undefined) {
        pushAllowedColumn('termination_date', updates.terminationDate);
      }

      if (updates.employmentStatus !== undefined) {
        pushAllowedColumn('employment_status', updates.employmentStatus);
      }

      if (updates.employmentType !== undefined) {
        pushAllowedColumn('employment_type', updates.employmentType);
      }

      if (updates.designation !== undefined) {
        pushAllowedColumn('designation', updates.designation);
      }

      if (updates.department !== undefined) {
        pushAllowedColumn('department', updates.department);
      }

      if (updates.primaryCenterId !== undefined) {
        if (updates.primaryCenterId) {
          const cCheck = await client.query(
            'SELECT id FROM dairy_centers WHERE id = $1 AND organization_id = $2',
            [updates.primaryCenterId, organizationId]
          );
          if (cCheck.rows.length === 0) {
            throw new NotFoundError('Center not found in organization', 'CENTER_NOT_FOUND');
          }
        }
        pushAllowedColumn('primary_center_id', updates.primaryCenterId);
      }

      if (updates.emergencyContactApproved !== undefined) {
        pushAllowedColumn('emergency_contact_approved', updates.emergencyContactApproved);
      }

      if (updates.emergencyContactName !== undefined) {
        pushAllowedColumn('emergency_contact_name', updates.emergencyContactName);
      }

      if (updates.emergencyContactPhone !== undefined) {
        pushAllowedColumn('emergency_contact_phone', updates.emergencyContactPhone);
      }

      if (updates.emergencyContactRelation !== undefined) {
        pushAllowedColumn('emergency_contact_relation', updates.emergencyContactRelation);
      }

      if (updates.bankName !== undefined) {
        pushAllowedColumn('bank_name', updates.bankName);
      }

      if (updates.bankAccountNumberMask !== undefined) {
        const mask = updates.bankAccountNumberMask && updates.bankAccountNumberMask.length > 4
          ? `XXXXXX${updates.bankAccountNumberMask.slice(-4)}`
          : updates.bankAccountNumberMask;
        pushAllowedColumn('bank_account_number_mask', mask);
      }

      if (updates.bankIfsc !== undefined) {
        pushAllowedColumn('bank_ifsc', updates.bankIfsc);
      }

      const orgParamIdx = paramIdx++;
      values.push(organizationId);

      await client.query(
        `UPDATE employees SET ${setClauses.join(', ')} WHERE id = $1 AND organization_id = $${orgParamIdx}`,
        values
      );
    });

    return this.getEmployeeById(id, auth);
  }

  /**
   * Assign or update employee roles
   * CRITICAL SECURITY RULE:
   * - Only authorized administrators (SUPER_ADMIN, DAIRY_OWNER, DAIRY_ADMIN) can assign roles.
   * - Users CANNOT promote themselves or modify their own role.
   */
  public static async assignRole(
    employeeId: string,
    roleData: {
      role: UserRole;
      centerIds?: string[];
      primaryCenterId?: string;
    },
    auth: AuthContext
  ): Promise<Employee> {
    // 1. Check actor authorization
    if (
      auth.role !== UserRole.SUPER_ADMIN &&
      auth.role !== UserRole.PRIMARY_DAIRY_ADMIN &&
      auth.role !== UserRole.DAIRY_OWNER &&
      auth.role !== UserRole.DAIRY_ADMIN
    ) {
      throw new ForbiddenError(
        'Only Dairy Owner or Dairy Admin are authorized to assign staff roles',
        'INSUFFICIENT_PRIVILEGES'
      );
    }

    const employee = await this.getEmployeeById(employeeId, auth);

    // 2. SELF-PROMOTION PREVENTION CHECK
    if (employee.userId && employee.userId === auth.userId) {
      throw new ForbiddenError(
        'Self-promotion is strictly prohibited. Users cannot modify their own administrative role.',
        'CANNOT_PROMOTE_SELF'
      );
    }

    await withEmployeeTenantTransaction(auth, async (client, organizationId) => {
      let userId = employee.userId;

      if (!userId) {
        // Create user identity for the employee inside tenant scope
        const username = employee.employeeCode.toLowerCase().replace(/[^a-z0-9]/g, '_');
        const userInsert = await client.query(
          `INSERT INTO users (organization_id, username, full_name, email, phone_number, role, status)
           VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE')
           RETURNING id`,
          [
            organizationId,
            username,
            employee.fullName,
            employee.email || `${username}@dfarm.local`,
            employee.mobileNumber,
            roleData.role,
          ]
        );
        userId = userInsert.rows[0].id;
        await client.query(
          'UPDATE employees SET user_id = $1 WHERE id = $2 AND organization_id = $3',
          [userId, employeeId, organizationId]
        );
      } else {
        // Update existing user role
        await client.query(
          `UPDATE users SET role = $1, updated_at = NOW() WHERE id = $2 AND organization_id = $3`,
          [roleData.role, userId, organizationId]
        );
      }

      // Assign centers to user if specified
      if (roleData.centerIds && roleData.centerIds.length > 0) {
        for (const cId of roleData.centerIds) {
          const isPrimary = cId === (roleData.primaryCenterId || employee.primaryCenterId);
          await client.query(
            `INSERT INTO user_center_assignments (user_id, center_id, is_primary)
             VALUES ($1, $2, $3)
             ON CONFLICT (user_id, center_id) DO UPDATE SET is_primary = $3`,
            [userId, cId, isPrimary]
          );
          await client.query(
            `INSERT INTO employee_center_assignments (employee_id, center_id, is_primary)
             VALUES ($1, $2, $3)
             ON CONFLICT (employee_id, center_id) DO UPDATE SET is_primary = $3`,
            [employeeId, cId, isPrimary]
          );
        }
      }
    });

    return this.getEmployeeById(employeeId, auth);
  }

  /**
   * Assign centers to an employee
   */
  public static async assignCenter(
    employeeId: string,
    centerId: string,
    isPrimary: boolean,
    auth: AuthContext
  ): Promise<void> {
    const employee = await this.getEmployeeById(employeeId, auth);

    // Verify center belongs to organization
    const centerRes = await queryEmployeeTenant(
      auth,
      'SELECT id FROM dairy_centers WHERE id = $1 AND organization_id = $2',
      [centerId, auth.organizationId]
    );
    if (centerRes.rows.length === 0) {
      throw new NotFoundError('Center not found in organization', 'CENTER_NOT_FOUND');
    }

    await withEmployeeTenantTransaction(auth, async (client, organizationId) => {
      if (isPrimary) {
        await client.query(
          'UPDATE employee_center_assignments SET is_primary = FALSE WHERE employee_id = $1',
          [employeeId]
        );
        await client.query(
          'UPDATE employees SET primary_center_id = $1 WHERE id = $2 AND organization_id = $3',
          [centerId, employeeId, organizationId]
        );
      }

      await client.query(
        `INSERT INTO employee_center_assignments (employee_id, center_id, is_primary)
         VALUES ($1, $2, $3)
         ON CONFLICT (employee_id, center_id) DO UPDATE SET is_primary = $3`,
        [employeeId, centerId, isPrimary]
      );

      if (employee.userId) {
        if (isPrimary) {
          await client.query(
            'UPDATE user_center_assignments SET is_primary = FALSE WHERE user_id = $1',
            [employee.userId]
          );
        }
        await client.query(
          `INSERT INTO user_center_assignments (user_id, center_id, is_primary)
           VALUES ($1, $2, $3)
           ON CONFLICT (user_id, center_id) DO UPDATE SET is_primary = $3`,
          [employee.userId, centerId, isPrimary]
        );
      }
    });
  }

  /**
   * Safe employee archival (preserves historical payroll & attendance references).
   */
  public static async archiveEmployee(
    id: string,
    reason: string | undefined,
    auth: AuthContext
  ): Promise<Employee> {
    if (
      auth.role !== UserRole.SUPER_ADMIN &&
      auth.role !== UserRole.PRIMARY_DAIRY_ADMIN &&
      auth.role !== UserRole.DAIRY_OWNER &&
      auth.role !== UserRole.DAIRY_ADMIN &&
      auth.role !== UserRole.CENTER_MANAGER
    ) {
      throw new ForbiddenError('Insufficient privileges to archive employee records', 'INSUFFICIENT_PRIVILEGES');
    }

    const existing = await this.getEmployeeById(id, auth);

    await withEmployeeTenantTransaction(auth, async (client, organizationId) => {
      await client.query(
        `UPDATE employees
         SET employment_status = 'INACTIVE',
             termination_date = COALESCE(termination_date, CURRENT_DATE),
             updated_by = $2,
             updated_at = NOW()
         WHERE id = $1 AND organization_id = $3`,
        [id, auth.userId, organizationId]
      );

      await client.query(
        `INSERT INTO payroll_audit_logs (
          organization_id, entity_type, entity_id, action, actor_id, previous_state, new_state, metadata
        ) VALUES ($1, 'EMPLOYEE', $2, 'ARCHIVED', $3, $4, 'INACTIVE', $5)`,
        [
          organizationId,
          id,
          auth.userId,
          existing.employmentStatus,
          JSON.stringify({ reason: reason?.trim() || 'Archived via HR directory' }),
        ]
      );
    });

    return this.getEmployeeById(id, auth);
  }

  private static formatEmployee(row: any, assignedCenters: string[] = []): Employee {
    return {
      id: row.id,
      organizationId: row.organization_id,
      primaryCenterId: row.primary_center_id,
      userId: row.user_id,
      employeeCode: row.employee_code,
      firstName: row.first_name,
      lastName: row.last_name,
      fullName: row.full_name,
      mobileNumber: row.mobile_number,
      email: row.email,
      nationalIdMask: row.national_id_mask,
      addressLine1: row.address_line1,
      addressLine2: row.address_line2,
      city: row.city,
      state: row.state,
      postalCode: row.postal_code,
      joiningDate: row.joining_date instanceof Date ? row.joining_date.toISOString().split('T')[0] : row.joining_date,
      terminationDate: row.termination_date instanceof Date ? row.termination_date.toISOString().split('T')[0] : row.termination_date,
      employmentStatus: row.employment_status,
      employmentType: row.employment_type,
      designation: row.designation,
      department: row.department,
      emergencyContactName: row.emergency_contact_approved ? row.emergency_contact_name : null,
      emergencyContactPhone: row.emergency_contact_approved ? row.emergency_contact_phone : null,
      emergencyContactRelation: row.emergency_contact_approved ? row.emergency_contact_relation : null,
      emergencyContactApproved: row.emergency_contact_approved,
      bankName: row.bank_name,
      bankAccountNumberMask: row.bank_account_number_mask,
      bankIfsc: row.bank_ifsc,
      createdBy: row.created_by,
      updatedBy: row.updated_by,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
      assignedCenterIds: Array.isArray(assignedCenters) ? assignedCenters : [],
      role: row.user_role || undefined,
    };
  }
}
