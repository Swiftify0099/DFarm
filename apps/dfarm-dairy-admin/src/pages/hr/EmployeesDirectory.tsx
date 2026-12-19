import React, { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  Building2,
  Check,
  Edit3,
  HandCoins,
  IndianRupee,
  RefreshCw,
  Search,
  Shield,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { api } from '@/api'
import { useAuth } from '@/context/AuthContext'
import { formatAdminDate, translateAdminStatus, useTranslation } from '@/i18n/I18nContext'
import type {
  AdminStaffRole,
  HrAdvance,
  HrEmployee,
  HrEmploymentStatus,
  HrEmploymentType,
  HrSalaryBasis,
} from '@/types'
import {
  ClayAlert,
  ClayBadge,
  ClayButton,
  ClayCard,
  ClayInput,
  ClayModal,
  ClaySelect,
  ClayStatCard,
  ClayTable,
  ClayTabs,
  Column,
  ConfirmationModal,
} from '@/components/ui'
import { badgeVariantForHrStatus, extractHrError, formatHrCurrency, sumRupeesViaPaise } from './hrUtils'

const EMPLOYMENT_TYPES: { label: string; value: HrEmploymentType }[] = [
  { label: 'Full Time', value: 'FULL_TIME' },
  { label: 'Daily Wage', value: 'DAILY_WAGE' },
  { label: 'Part Time', value: 'PART_TIME' },
  { label: 'Contract', value: 'CONTRACT' },
  { label: 'Seasonal', value: 'SEASONAL' },
]

const SALARY_BASIS_OPTIONS: { label: string; value: HrSalaryBasis }[] = [
  { label: 'Monthly Fixed', value: 'MONTHLY' },
  { label: 'Daily Wage', value: 'DAILY_WAGE' },
  { label: 'Hourly Rate', value: 'HOURLY' },
]

const DEPARTMENTS = [
  { label: 'Collection', value: 'COLLECTION' },
  { label: 'Operations & Plant', value: 'OPERATIONS' },
  { label: 'Quality Control', value: 'QUALITY' },
  { label: 'Logistics & Dispatch', value: 'LOGISTICS' },
  { label: 'Accounts & Finance', value: 'ACCOUNTS' },
  { label: 'Administration', value: 'ADMIN' },
]

const STAFF_LOGIN_ROLES: { label: string; value: AdminStaffRole }[] = [
  { label: 'Collection Operator', value: 'COLLECTION_OPERATOR' },
  { label: 'Supervisor', value: 'SUPERVISOR' },
  { label: 'Center Manager', value: 'CENTER_MANAGER' },
  { label: 'Accountant', value: 'ACCOUNTANT' },
  { label: 'Dairy Admin', value: 'DAIRY_ADMIN' },
]

export const EmployeesDirectory: React.FC = () => {
  const { user, hasPermission } = useAuth()
  const { t, lang } = useTranslation()
  const queryClient = useQueryClient()

  const userRole = String(user?.role || '')
  const canWriteEmployees =
    ['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'CENTER_MANAGER'].includes(userRole) ||
    hasPermission('dairy:manage_staff' as any)
  const canManageSalary = ['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'ACCOUNTANT'].includes(userRole)
  const canApproveAdvances = ['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN'].includes(userRole)
  const canCreateLogin = ['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN'].includes(userRole)

  const [searchTerm, setSearchTerm] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('')
  const [deptFilter, setDeptFilter] = useState<string>('')
  const [centerFilter, setCenterFilter] = useState<string>('')

  const [bannerError, setBannerError] = useState<string | null>(null)
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null)

  const [isFormOpen, setIsFormOpen] = useState(false)
  const [editingEmployee, setEditingEmployee] = useState<HrEmployee | null>(null)
  const [selectedEmployee, setSelectedEmployee] = useState<HrEmployee | null>(null)
  const [detailTab, setDetailTab] = useState<'profile' | 'salary' | 'advances'>('profile')
  const [archiveTarget, setArchiveTarget] = useState<HrEmployee | null>(null)
  const [archiveReason, setArchiveReason] = useState('Employment concluded / Archived')

  const [empForm, setEmpForm] = useState({
    firstName: '',
    lastName: '',
    employeeCode: '',
    mobileNumber: '',
    email: '',
    designation: '',
    department: 'OPERATIONS',
    employmentType: 'FULL_TIME' as HrEmploymentType,
    employmentStatus: 'ACTIVE' as HrEmploymentStatus,
    joiningDate: new Date().toISOString().split('T')[0] || '',
    primaryCenterId: '',
    nationalIdMask: '',
    bankName: '',
    bankAccountNumberMask: '',
    bankIfsc: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    emergencyContactRelation: '',
    createUserAccount: false,
    role: 'COLLECTION_OPERATOR' as AdminStaffRole,
    username: '',
  })
  const [formValidationError, setFormValidationError] = useState<string | null>(null)

  const [salaryForm, setSalaryForm] = useState({
    calculationBasis: 'MONTHLY' as HrSalaryBasis,
    baseSalary: '',
    hra: '0',
    travelAllowance: '0',
    specialAllowance: '0',
    medicalAllowance: '0',
    providentFundEmployee: '0',
    professionalTax: '0',
    tdsTax: '0',
    otherDeductions: '0',
    overtimeHourlyRate: '0',
    effectiveFrom: new Date().toISOString().split('T')[0] || '',
  })

  const [advanceForm, setAdvanceForm] = useState({
    amount: '',
    reason: '',
    disbursementDate: new Date().toISOString().split('T')[0] || '',
    recoveryMode: 'INSTALLMENTS' as 'ONE_TIME' | 'INSTALLMENTS' | 'MANUAL',
    installmentsCount: '3',
  })

  const [assignCenterId, setAssignCenterId] = useState('')
  const [assignCenterPrimary, setAssignCenterPrimary] = useState(false)

  const centersQuery = useQuery({
    queryKey: ['hrAccessibleCenters'],
    queryFn: () => api.hr.getAccessibleCenters(),
  })

  const employeesQuery = useQuery({
    queryKey: ['hrEmployees', centerFilter, deptFilter, statusFilter, searchTerm],
    queryFn: () =>
      api.hr.listEmployees({
        centerId: centerFilter || undefined,
        department: deptFilter || undefined,
        status: statusFilter || undefined,
        search: searchTerm.trim() || undefined,
        limit: 100,
      }),
  })

  const employeeDetailQuery = useQuery({
    queryKey: ['hrEmployeeDetail', selectedEmployee?.id],
    queryFn: () => api.hr.getEmployee(selectedEmployee!.id),
    enabled: Boolean(selectedEmployee?.id),
  })

  const salaryHistoryQuery = useQuery({
    queryKey: ['hrEmployeeSalaryHistory', selectedEmployee?.id],
    queryFn: () => api.hr.getSalaryHistory(selectedEmployee!.id),
    enabled: Boolean(selectedEmployee?.id) && detailTab === 'salary',
  })

  const advancesQuery = useQuery({
    queryKey: ['hrEmployeeAdvances', selectedEmployee?.id],
    queryFn: () => api.hr.listAdvances({ employeeId: selectedEmployee!.id }),
    enabled: Boolean(selectedEmployee?.id) && detailTab === 'advances',
  })

  const centerMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const c of centersQuery.data || []) {
      map.set(c.id, `${c.name} (${c.code})`)
    }
    return map
  }, [centersQuery.data])

  const employees = employeesQuery.data?.employees || []
  const stats = useMemo(() => {
    const active = employees.filter((e) => e.employmentStatus === 'ACTIVE').length
    const onLeave = employees.filter((e) => e.employmentStatus === 'ON_LEAVE').length
    const inactive = employees.filter((e) => e.employmentStatus === 'INACTIVE' || e.employmentStatus === 'TERMINATED').length
    return { total: employeesQuery.data?.total ?? employees.length, active, onLeave, inactive }
  }, [employees, employeesQuery.data?.total])

  const openCreateModal = () => {
    setEditingEmployee(null)
    setFormValidationError(null)
    setEmpForm({
      firstName: '',
      lastName: '',
      employeeCode: '',
      mobileNumber: '',
      email: '',
      designation: '',
      department: 'OPERATIONS',
      employmentType: 'FULL_TIME',
      employmentStatus: 'ACTIVE',
      joiningDate: new Date().toISOString().split('T')[0] || '',
      primaryCenterId: centersQuery.data?.[0]?.id || '',
      nationalIdMask: '',
      bankName: '',
      bankAccountNumberMask: '',
      bankIfsc: '',
      emergencyContactName: '',
      emergencyContactPhone: '',
      emergencyContactRelation: '',
      createUserAccount: false,
      role: 'COLLECTION_OPERATOR',
      username: '',
    })
    setIsFormOpen(true)
  }

  const openEditModal = (emp: HrEmployee) => {
    setEditingEmployee(emp)
    setFormValidationError(null)
    setEmpForm({
      firstName: emp.firstName,
      lastName: emp.lastName,
      employeeCode: emp.employeeCode,
      mobileNumber: emp.mobileNumber,
      email: emp.email || '',
      designation: emp.designation,
      department: emp.department,
      employmentType: emp.employmentType,
      employmentStatus: emp.employmentStatus,
      joiningDate: emp.joiningDate,
      primaryCenterId: emp.primaryCenterId || '',
      nationalIdMask: emp.nationalIdMask || '',
      bankName: emp.bankName || '',
      bankAccountNumberMask: emp.bankAccountNumberMask || '',
      bankIfsc: emp.bankIfsc || '',
      emergencyContactName: emp.emergencyContactName || '',
      emergencyContactPhone: emp.emergencyContactPhone || '',
      emergencyContactRelation: emp.emergencyContactRelation || '',
      createUserAccount: false,
      role: emp.role || 'COLLECTION_OPERATOR',
      username: '',
    })
    setIsFormOpen(true)
  }

  const saveEmployeeMutation = useMutation({
    mutationFn: async () => {
      if (!empForm.firstName.trim() || !empForm.lastName.trim()) {
        throw new Error('First name and last name are required.')
      }
      if (!/^[+]?[0-9\s-]{8,16}$/.test(empForm.mobileNumber.trim())) {
        throw new Error('Enter a valid employee mobile number (with country code if needed).')
      }
      if (!empForm.designation.trim()) {
        throw new Error('Designation is required.')
      }

      if (editingEmployee) {
        return api.hr.updateEmployee(editingEmployee.id, {
          firstName: empForm.firstName.trim(),
          lastName: empForm.lastName.trim(),
          mobileNumber: empForm.mobileNumber.trim(),
          email: empForm.email.trim() || null,
          designation: empForm.designation.trim(),
          department: empForm.department,
          employmentType: empForm.employmentType,
          employmentStatus: empForm.employmentStatus,
          joiningDate: empForm.joiningDate,
          primaryCenterId: empForm.primaryCenterId || null,
          nationalIdMask: empForm.nationalIdMask.trim() || null,
          bankName: empForm.bankName.trim() || null,
          bankAccountNumberMask: empForm.bankAccountNumberMask.trim() || null,
          bankIfsc: empForm.bankIfsc.trim() || null,
          emergencyContactName: empForm.emergencyContactName.trim() || null,
          emergencyContactPhone: empForm.emergencyContactPhone.trim() || null,
          emergencyContactRelation: empForm.emergencyContactRelation.trim() || null,
          emergencyContactApproved: Boolean(empForm.emergencyContactName.trim()),
        })
      }

      return api.hr.createEmployee({
        firstName: empForm.firstName.trim(),
        lastName: empForm.lastName.trim(),
        employeeCode: empForm.employeeCode.trim() || undefined,
        mobileNumber: empForm.mobileNumber.trim(),
        email: empForm.email.trim() || null,
        designation: empForm.designation.trim(),
        department: empForm.department,
        employmentType: empForm.employmentType,
        employmentStatus: empForm.employmentStatus,
        joiningDate: empForm.joiningDate,
        primaryCenterId: empForm.primaryCenterId || null,
        nationalIdMask: empForm.nationalIdMask.trim() || null,
        bankName: empForm.bankName.trim() || null,
        bankAccountNumberMask: empForm.bankAccountNumberMask.trim() || null,
        bankIfsc: empForm.bankIfsc.trim() || null,
        emergencyContactName: empForm.emergencyContactName.trim() || null,
        emergencyContactPhone: empForm.emergencyContactPhone.trim() || null,
        emergencyContactRelation: empForm.emergencyContactRelation.trim() || null,
        emergencyContactApproved: Boolean(empForm.emergencyContactName.trim()),
        createUserAccount: empForm.createUserAccount,
        role: empForm.createUserAccount ? empForm.role : undefined,
        username: empForm.createUserAccount && empForm.username.trim() ? empForm.username.trim() : undefined,
      })
    },
    onSuccess: (saved) => {
      setBannerError(null)
      setBannerSuccess(
        editingEmployee
          ? `Employee ${saved.fullName} updated successfully.`
          : `Employee ${saved.fullName} (${saved.employeeCode}) registered.`
      )
      setIsFormOpen(false)
      queryClient.invalidateQueries({ queryKey: ['hrEmployees'] })
      if (selectedEmployee?.id === saved.id) {
        queryClient.invalidateQueries({ queryKey: ['hrEmployeeDetail', saved.id] })
      }
    },
    onError: (err) => {
      setFormValidationError(extractHrError(err).message)
    },
  })

  const archiveMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => api.hr.archiveEmployee(id, reason),
    onSuccess: (archived) => {
      setBannerSuccess(`Employee ${archived.fullName} archived as INACTIVE.`)
      setBannerError(null)
      setArchiveTarget(null)
      queryClient.invalidateQueries({ queryKey: ['hrEmployees'] })
      queryClient.invalidateQueries({ queryKey: ['hrEmployeeDetail', archived.id] })
    },
    onError: (err) => {
      setBannerError(extractHrError(err).message)
      setArchiveTarget(null)
    },
  })

  const saveSalaryMutation = useMutation({
    mutationFn: async () => {
      if (!selectedEmployee) throw new Error('No employee selected')
      const baseSalary = Number(salaryForm.baseSalary)
      if (!Number.isFinite(baseSalary) || baseSalary <= 0) {
        throw new Error('Base salary or wage rate must be greater than zero.')
      }
      return api.hr.createSalaryStructure(selectedEmployee.id, {
        calculationBasis: salaryForm.calculationBasis,
        baseSalary,
        hra: Number(salaryForm.hra || 0),
        travelAllowance: Number(salaryForm.travelAllowance || 0),
        specialAllowance: Number(salaryForm.specialAllowance || 0),
        medicalAllowance: Number(salaryForm.medicalAllowance || 0),
        providentFundEmployee: Number(salaryForm.providentFundEmployee || 0),
        professionalTax: Number(salaryForm.professionalTax || 0),
        tdsTax: Number(salaryForm.tdsTax || 0),
        otherDeductions: Number(salaryForm.otherDeductions || 0),
        overtimeHourlyRate: Number(salaryForm.overtimeHourlyRate || 0),
        effectiveFrom: salaryForm.effectiveFrom,
      })
    },
    onSuccess: () => {
      setBannerError(null)
      setBannerSuccess('New active salary structure saved and previous version closed.')
      queryClient.invalidateQueries({ queryKey: ['hrEmployeeDetail', selectedEmployee?.id] })
      queryClient.invalidateQueries({ queryKey: ['hrEmployeeSalaryHistory', selectedEmployee?.id] })
    },
    onError: (err) => setBannerError(extractHrError(err).message),
  })

  const assignCenterMutation = useMutation({
    mutationFn: async () => {
      if (!selectedEmployee || !assignCenterId) throw new Error('Select a collection center first.')
      await api.hr.assignEmployeeCenter(selectedEmployee.id, assignCenterId, assignCenterPrimary)
    },
    onSuccess: () => {
      setBannerSuccess('Employee center assignment updated.')
      setBannerError(null)
      setAssignCenterId('')
      queryClient.invalidateQueries({ queryKey: ['hrEmployees'] })
      queryClient.invalidateQueries({ queryKey: ['hrEmployeeDetail', selectedEmployee?.id] })
    },
    onError: (err) => setBannerError(extractHrError(err).message),
  })

  const requestAdvanceMutation = useMutation({
    mutationFn: async () => {
      if (!selectedEmployee) throw new Error('No employee selected')
      const amount = Number(advanceForm.amount)
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new Error('Advance amount must be greater than zero.')
      }
      if (advanceForm.reason.trim().length < 3) {
        throw new Error('Advance reason must be at least 3 characters.')
      }
      return api.hr.requestAdvance(selectedEmployee.id, {
        amount,
        reason: advanceForm.reason.trim(),
        disbursementDate: advanceForm.disbursementDate,
        recoveryMode: advanceForm.recoveryMode,
        installmentsCount: Math.max(1, Number.parseInt(advanceForm.installmentsCount || '1', 10)),
      })
    },
    onSuccess: () => {
      setBannerSuccess('Employee advance request submitted for approval.')
      setBannerError(null)
      setAdvanceForm((prev) => ({ ...prev, amount: '', reason: '' }))
      queryClient.invalidateQueries({ queryKey: ['hrEmployeeAdvances', selectedEmployee?.id] })
    },
    onError: (err) => setBannerError(extractHrError(err).message),
  })

  const approveAdvanceMutation = useMutation({
    mutationFn: ({ advanceId, action }: { advanceId: string; action: 'APPROVE' | 'REJECT' }) =>
      api.hr.approveAdvance(advanceId, { action }),
    onSuccess: (adv) => {
      setBannerSuccess(`Advance ${adv.advanceReference} updated to ${adv.status}.`)
      setBannerError(null)
      queryClient.invalidateQueries({ queryKey: ['hrEmployeeAdvances', selectedEmployee?.id] })
    },
    onError: (err) => setBannerError(extractHrError(err).message),
  })

  const activeEmployee = employeeDetailQuery.data || selectedEmployee
  const previewGross = sumRupeesViaPaise([
    salaryForm.baseSalary || 0,
    salaryForm.hra || 0,
    salaryForm.travelAllowance || 0,
    salaryForm.specialAllowance || 0,
    salaryForm.medicalAllowance || 0,
  ])
  const previewDeductions = sumRupeesViaPaise([
    salaryForm.providentFundEmployee || 0,
    salaryForm.professionalTax || 0,
    salaryForm.tdsTax || 0,
    salaryForm.otherDeductions || 0,
  ])
  const previewNet = sumRupeesViaPaise([previewGross, -previewDeductions])

  const columns: Column<HrEmployee>[] = [
    {
      key: 'employee',
      header: 'Employee',
      render: (row) => (
        <div>
          <div className="font-bold text-[#173F33]">{row.fullName}</div>
          <div className="text-xs text-[#4B6358]">
            {row.employeeCode} • {row.mobileNumber}
          </div>
        </div>
      ),
    },
    {
      key: 'roleDept',
      header: 'Designation & Dept',
      render: (row) => (
        <div>
          <div className="text-sm font-semibold text-[#1C2C25]">{row.designation}</div>
          <div className="text-xs text-[#4B6358]">
            {row.department} • {row.employmentType.replace('_', ' ')}
          </div>
        </div>
      ),
    },
    {
      key: 'center',
      header: 'Center',
      render: (row) => (
        <span className="text-xs font-medium text-[#1C2C25]">
          {row.primaryCenterId ? centerMap.get(row.primaryCenterId) || row.primaryCenterId.slice(0, 8) : 'All / HQ'}
        </span>
      ),
    },
    {
      key: 'joiningDate',
      header: 'Joining Date',
      render: (row) => <span className="text-xs">{formatAdminDate(row.joiningDate, lang)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <ClayBadge variant={badgeVariantForHrStatus(row.employmentStatus)}>
          {translateAdminStatus(row.employmentStatus, lang)}
        </ClayBadge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
          <ClayButton
            size="sm"
            variant="secondary"
            onClick={() => {
              setSelectedEmployee(row)
              setDetailTab('profile')
            }}
          >
            Profile
          </ClayButton>
          {canWriteEmployees && (
            <ClayButton
              size="sm"
              variant="ghost"
              aria-label={`Edit ${row.fullName}`}
              onClick={() => openEditModal(row)}
            >
              <Edit3 size={14} />
            </ClayButton>
          )}
        </div>
      ),
    },
  ]

  const employeesErr = employeesQuery.error ? extractHrError(employeesQuery.error) : null

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#173F33] tracking-tight">
            {t('nav.employeesHr', 'Employees & Salary')}
          </h1>
          <p className="text-sm text-[#4B6358] mt-1">
            HR employee profiles, center assignments, salary revisions, and staff advances (distinct from app login permissions).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link to="/staff">
            <ClayButton variant="secondary" size="sm" leftIcon={<Shield size={15} />}>
              App Logins & Permissions
            </ClayButton>
          </Link>
          <ClayButton
            variant="secondary"
            size="sm"
            leftIcon={<RefreshCw size={15} />}
            onClick={() => employeesQuery.refetch()}
          >
            Refresh
          </ClayButton>
          {canWriteEmployees && (
            <ClayButton size="sm" leftIcon={<UserPlus size={15} />} onClick={openCreateModal}>
              Add Employee
            </ClayButton>
          )}
        </div>
      </div>

      {bannerError && <ClayAlert type="danger" message={bannerError} />}
      {bannerSuccess && <ClayAlert type="success" message={bannerSuccess} />}

      {employeesErr && (
        <ClayAlert
          type={employeesErr.isForbidden ? 'warning' : 'danger'}
          title={employeesErr.isForbidden ? 'Access Restricted' : 'Unable to Load Employees'}
          message={employeesErr.message}
          action={
            !employeesErr.isForbidden ? (
              <ClayButton size="sm" variant="secondary" onClick={() => employeesQuery.refetch()}>
                Retry
              </ClayButton>
            ) : undefined
          }
        />
      )}

      {/* Summary Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <ClayStatCard title="Total Employees" value={stats.total} icon={<Users size={20} className="text-[#173F33]" />} />
        <ClayStatCard title="Active Roster" value={stats.active} icon={<Check size={20} className="text-[#245844]" />} />
        <ClayStatCard title="On Leave" value={stats.onLeave} icon={<HandCoins size={20} className="text-[#8A6B2F]" />} />
        <ClayStatCard title="Archived / Inactive" value={stats.inactive} icon={<Archive size={20} className="text-[#4B6358]" />} />
      </div>

      {/* Filters */}
      <ClayCard className="!p-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <ClayInput
            placeholder="Search name, code, mobile..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            leftIcon={<Search size={16} />}
          />
          <ClaySelect
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={[
              { label: 'All Statuses', value: '' },
              { label: 'Active', value: 'ACTIVE' },
              { label: 'On Leave', value: 'ON_LEAVE' },
              { label: 'Suspended', value: 'SUSPENDED' },
              { label: 'Inactive / Archived', value: 'INACTIVE' },
            ]}
          />
          <ClaySelect
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            options={[{ label: 'All Departments', value: '' }, ...DEPARTMENTS]}
          />
          <ClaySelect
            value={centerFilter}
            onChange={(e) => setCenterFilter(e.target.value)}
            options={[
              { label: 'All Authorized Centers', value: '' },
              ...(centersQuery.data || []).map((c) => ({ label: `${c.name} (${c.code})`, value: c.id })),
            ]}
          />
        </div>
      </ClayCard>

      {/* Table */}
      <ClayCard className="!p-0 overflow-hidden">
        <ClayTable
          columns={columns}
          data={employees}
          keyExtractor={(item) => item.id}
          isLoading={employeesQuery.isLoading}
          emptyMessage="No HR employee records match the current filters"
          emptySubtext="Create an employee record to manage attendance, salary structures, and monthly payroll."
          onRowClick={(row) => {
            setSelectedEmployee(row)
            setDetailTab('profile')
          }}
        />
      </ClayCard>

      {/* Create / Edit Employee Modal */}
      <ClayModal
        isOpen={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        title={editingEmployee ? `Edit Employee: ${editingEmployee.fullName}` : 'Register New Employee'}
        subtitle="HR identity and center assignment within your authenticated dairy."
        maxWidth="2xl"
      >
        <div className="space-y-4">
          {formValidationError && <ClayAlert type="danger" message={formValidationError} />}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <ClayInput
              label="First Name *"
              value={empForm.firstName}
              onChange={(e) => setEmpForm((p) => ({ ...p, firstName: e.target.value }))}
            />
            <ClayInput
              label="Last Name *"
              value={empForm.lastName}
              onChange={(e) => setEmpForm((p) => ({ ...p, lastName: e.target.value }))}
            />
            <ClayInput
              label="Mobile Number *"
              value={empForm.mobileNumber}
              placeholder="+919822000101"
              onChange={(e) => setEmpForm((p) => ({ ...p, mobileNumber: e.target.value }))}
            />
            <ClayInput
              label="Email"
              type="email"
              value={empForm.email}
              onChange={(e) => setEmpForm((p) => ({ ...p, email: e.target.value }))}
            />
            <ClayInput
              label="Designation *"
              value={empForm.designation}
              placeholder="Milk Tester / Plant Operator"
              onChange={(e) => setEmpForm((p) => ({ ...p, designation: e.target.value }))}
            />
            <ClaySelect
              label="Department *"
              value={empForm.department}
              onChange={(e) => setEmpForm((p) => ({ ...p, department: e.target.value }))}
              options={DEPARTMENTS}
            />
            <ClaySelect
              label="Employment Type"
              value={empForm.employmentType}
              onChange={(e) => setEmpForm((p) => ({ ...p, employmentType: e.target.value as HrEmploymentType }))}
              options={EMPLOYMENT_TYPES}
            />
            <ClayInput
              label="Joining Date *"
              type="date"
              value={empForm.joiningDate}
              onChange={(e) => setEmpForm((p) => ({ ...p, joiningDate: e.target.value }))}
            />
            <ClaySelect
              label="Primary Center"
              value={empForm.primaryCenterId}
              onChange={(e) => setEmpForm((p) => ({ ...p, primaryCenterId: e.target.value }))}
              options={[
                { label: 'Unassigned / Dairy HQ', value: '' },
                ...(centersQuery.data || []).map((c) => ({ label: `${c.name} (${c.code})`, value: c.id })),
              ]}
            />
            {editingEmployee ? (
              <ClaySelect
                label="Employment Status"
                value={empForm.employmentStatus}
                onChange={(e) => setEmpForm((p) => ({ ...p, employmentStatus: e.target.value as HrEmploymentStatus }))}
                options={[
                  { label: 'Active', value: 'ACTIVE' },
                  { label: 'On Leave', value: 'ON_LEAVE' },
                  { label: 'Suspended', value: 'SUSPENDED' },
                  { label: 'Inactive', value: 'INACTIVE' },
                ]}
              />
            ) : (
              <ClayInput
                label="Employee Code (Optional)"
                placeholder="Auto-generated if blank"
                value={empForm.employeeCode}
                onChange={(e) => setEmpForm((p) => ({ ...p, employeeCode: e.target.value }))}
              />
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[#DDE9DC]">
            <ClayInput
              label="Bank Name"
              value={empForm.bankName}
              onChange={(e) => setEmpForm((p) => ({ ...p, bankName: e.target.value }))}
            />
            <ClayInput
              label="Bank Account (Masked)"
              placeholder="XXXX-1234"
              value={empForm.bankAccountNumberMask}
              onChange={(e) => setEmpForm((p) => ({ ...p, bankAccountNumberMask: e.target.value }))}
            />
            <ClayInput
              label="Bank IFSC"
              value={empForm.bankIfsc}
              onChange={(e) => setEmpForm((p) => ({ ...p, bankIfsc: e.target.value }))}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[#DDE9DC]">
            <ClayInput
              label="Emergency Contact Name"
              value={empForm.emergencyContactName}
              onChange={(e) => setEmpForm((p) => ({ ...p, emergencyContactName: e.target.value }))}
            />
            <ClayInput
              label="Emergency Phone"
              value={empForm.emergencyContactPhone}
              onChange={(e) => setEmpForm((p) => ({ ...p, emergencyContactPhone: e.target.value }))}
            />
            <ClayInput
              label="Relation"
              value={empForm.emergencyContactRelation}
              onChange={(e) => setEmpForm((p) => ({ ...p, emergencyContactRelation: e.target.value }))}
            />
          </div>

          {!editingEmployee && canCreateLogin && (
            <div className="p-3 rounded-xl bg-[#F7F5EB] border border-[#DDE9DC] space-y-3">
              <label className="flex items-center gap-2 text-xs font-bold text-[#173F33] cursor-pointer">
                <input
                  type="checkbox"
                  checked={empForm.createUserAccount}
                  onChange={(e) => setEmpForm((p) => ({ ...p, createUserAccount: e.target.checked }))}
                />
                Provision linked DFarm application user account during registration
              </label>
              {empForm.createUserAccount && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <ClaySelect
                    label="App Role"
                    value={empForm.role}
                    onChange={(e) => setEmpForm((p) => ({ ...p, role: e.target.value as AdminStaffRole }))}
                    options={STAFF_LOGIN_ROLES}
                  />
                  <ClayInput
                    label="Username (Optional)"
                    placeholder="Auto-derived from employee code"
                    value={empForm.username}
                    onChange={(e) => setEmpForm((p) => ({ ...p, username: e.target.value }))}
                  />
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-[#DDE9DC]">
            <ClayButton variant="secondary" onClick={() => setIsFormOpen(false)}>
              Cancel
            </ClayButton>
            <ClayButton isLoading={saveEmployeeMutation.isPending} onClick={() => saveEmployeeMutation.mutate()}>
              {editingEmployee ? 'Save Changes' : 'Register Employee'}
            </ClayButton>
          </div>
        </div>
      </ClayModal>

      {/* Employee Profile Drawer / Modal */}
      <ClayModal
        isOpen={Boolean(selectedEmployee)}
        onClose={() => setSelectedEmployee(null)}
        title={activeEmployee ? `${activeEmployee.fullName} (${activeEmployee.employeeCode})` : 'Employee Profile'}
        subtitle={activeEmployee ? `${activeEmployee.designation} • ${activeEmployee.department}` : undefined}
        maxWidth="2xl"
      >
        {activeEmployee && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <ClayTabs
                activeTab={detailTab}
                onChange={(id) => setDetailTab(id as any)}
                tabs={[
                  { id: 'profile', label: 'Profile & Centers' },
                  { id: 'salary', label: 'Salary Structure & History' },
                  { id: 'advances', label: 'Advances & Recovery' },
                ]}
              />
              <ClayBadge variant={badgeVariantForHrStatus(activeEmployee.employmentStatus)}>
                {translateAdminStatus(activeEmployee.employmentStatus, lang)}
              </ClayBadge>
            </div>

            {detailTab === 'profile' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm bg-[#F7F5EB]/70 p-4 rounded-xl border border-[#DDE9DC]">
                  <div>
                    <span className="text-xs font-semibold text-[#4B6358] block">Mobile / Email</span>
                    <span className="font-semibold text-[#1C2C25]">{activeEmployee.mobileNumber}</span>
                    {activeEmployee.email && <span className="block text-xs text-[#4B6358]">{activeEmployee.email}</span>}
                  </div>
                  <div>
                    <span className="text-xs font-semibold text-[#4B6358] block">Joining Date & Type</span>
                    <span className="font-semibold text-[#1C2C25]">
                      {formatAdminDate(activeEmployee.joiningDate, lang)} ({activeEmployee.employmentType})
                    </span>
                  </div>
                  <div>
                    <span className="text-xs font-semibold text-[#4B6358] block">Bank Payout Account</span>
                    <span className="font-semibold text-[#1C2C25]">
                      {activeEmployee.bankName || 'Not set'} {activeEmployee.bankAccountNumberMask || ''}
                    </span>
                    {activeEmployee.bankIfsc && <span className="block text-xs text-[#4B6358]">IFSC: {activeEmployee.bankIfsc}</span>}
                  </div>
                  <div>
                    <span className="text-xs font-semibold text-[#4B6358] block">App Login Link</span>
                    {activeEmployee.userId ? (
                      <Link to="/staff" className="text-xs font-bold text-[#173F33] underline">
                        Linked User ({activeEmployee.role || 'STAFF'}) — Manage in Staff Permissions
                      </Link>
                    ) : (
                      <span className="text-xs text-[#4B6358]">HR-only record (no application login)</span>
                    )}
                  </div>
                </div>

                {canWriteEmployees && (
                  <div className="p-4 rounded-xl border border-[#DDE9DC] space-y-3">
                    <h4 className="text-xs font-bold uppercase text-[#4B6358] flex items-center gap-1.5">
                      <Building2 size={14} /> Center Assignment
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                      <ClaySelect
                        label="Center"
                        value={assignCenterId}
                        onChange={(e) => setAssignCenterId(e.target.value)}
                        options={[
                          { label: 'Select center...', value: '' },
                          ...(centersQuery.data || []).map((c) => ({ label: `${c.name} (${c.code})`, value: c.id })),
                        ]}
                      />
                      <label className="flex items-center gap-2 text-xs font-semibold text-[#1C2C25] pb-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={assignCenterPrimary}
                          onChange={(e) => setAssignCenterPrimary(e.target.checked)}
                        />
                        Set as Primary Center
                      </label>
                      <ClayButton
                        size="sm"
                        disabled={!assignCenterId}
                        isLoading={assignCenterMutation.isPending}
                        onClick={() => assignCenterMutation.mutate()}
                      >
                        Assign Center
                      </ClayButton>
                    </div>
                  </div>
                )}

                {canWriteEmployees && activeEmployee.employmentStatus !== 'INACTIVE' && (
                  <div className="flex items-center justify-between pt-2 border-t border-[#DDE9DC]">
                    <ClayButton size="sm" variant="secondary" onClick={() => openEditModal(activeEmployee)}>
                      Edit Profile
                    </ClayButton>
                    <ClayButton
                      size="sm"
                      variant="danger"
                      leftIcon={<Archive size={14} />}
                      onClick={() => setArchiveTarget(activeEmployee)}
                    >
                      Archive Employee
                    </ClayButton>
                  </div>
                )}
              </div>
            )}

            {detailTab === 'salary' && (
              <div className="space-y-4">
                {activeEmployee.salaryStructure ? (
                  <div className="p-4 rounded-xl bg-[#E6F2EC]/50 border border-[#DDE9DC]">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold uppercase text-[#173F33]">Current Active Structure</span>
                      <ClayBadge variant="active">{activeEmployee.salaryStructure.calculationBasis}</ClayBadge>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      <div>
                        <span className="text-[#4B6358] block">Base Rate</span>
                        <strong className="text-sm">{formatHrCurrency(activeEmployee.salaryStructure.baseSalary, lang)}</strong>
                      </div>
                      <div>
                        <span className="text-[#4B6358] block">Monthly Gross</span>
                        <strong className="text-sm">{formatHrCurrency(activeEmployee.salaryStructure.grossSalary, lang)}</strong>
                      </div>
                      <div>
                        <span className="text-[#4B6358] block">OT Hourly Rate</span>
                        <strong className="text-sm">{formatHrCurrency(activeEmployee.salaryStructure.overtimeHourlyRate, lang)}</strong>
                      </div>
                      <div>
                        <span className="text-[#4B6358] block">Effective From</span>
                        <strong className="text-sm">{formatAdminDate(activeEmployee.salaryStructure.effectiveFrom, lang)}</strong>
                      </div>
                    </div>
                  </div>
                ) : (
                  <ClayAlert type="info" message="No active salary structure configured yet for this employee." />
                )}

                {canManageSalary && (
                  <div className="p-4 rounded-xl border border-[#DDE9DC] space-y-3">
                    <h4 className="text-xs font-bold uppercase text-[#173F33] flex items-center gap-1.5">
                      <IndianRupee size={14} /> Revise / Set New Salary Structure
                    </h4>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      <ClaySelect
                        label="Calculation Basis"
                        value={salaryForm.calculationBasis}
                        onChange={(e) => setSalaryForm((p) => ({ ...p, calculationBasis: e.target.value as HrSalaryBasis }))}
                        options={SALARY_BASIS_OPTIONS}
                      />
                      <ClayInput
                        label="Base Salary / Rate *"
                        type="number"
                        step="0.01"
                        value={salaryForm.baseSalary}
                        onChange={(e) => setSalaryForm((p) => ({ ...p, baseSalary: e.target.value }))}
                      />
                      <ClayInput
                        label="Effective From *"
                        type="date"
                        value={salaryForm.effectiveFrom}
                        onChange={(e) => setSalaryForm((p) => ({ ...p, effectiveFrom: e.target.value }))}
                      />
                      <ClayInput
                        label="HRA"
                        type="number"
                        step="0.01"
                        value={salaryForm.hra}
                        onChange={(e) => setSalaryForm((p) => ({ ...p, hra: e.target.value }))}
                      />
                      <ClayInput
                        label="Travel Allowance"
                        type="number"
                        step="0.01"
                        value={salaryForm.travelAllowance}
                        onChange={(e) => setSalaryForm((p) => ({ ...p, travelAllowance: e.target.value }))}
                      />
                      <ClayInput
                        label="Special Allowance"
                        type="number"
                        step="0.01"
                        value={salaryForm.specialAllowance}
                        onChange={(e) => setSalaryForm((p) => ({ ...p, specialAllowance: e.target.value }))}
                      />
                      <ClayInput
                        label="PF (Employee)"
                        type="number"
                        step="0.01"
                        value={salaryForm.providentFundEmployee}
                        onChange={(e) => setSalaryForm((p) => ({ ...p, providentFundEmployee: e.target.value }))}
                      />
                      <ClayInput
                        label="Professional / TDS Tax"
                        type="number"
                        step="0.01"
                        value={salaryForm.professionalTax}
                        onChange={(e) => setSalaryForm((p) => ({ ...p, professionalTax: e.target.value }))}
                      />
                      <ClayInput
                        label="Overtime Hourly Rate"
                        type="number"
                        step="0.01"
                        value={salaryForm.overtimeHourlyRate}
                        onChange={(e) => setSalaryForm((p) => ({ ...p, overtimeHourlyRate: e.target.value }))}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-[#4B6358]">
                      <span>
                        Exact Preview — Gross: <strong>{formatHrCurrency(previewGross, lang)}</strong> • Deductions:{' '}
                        <strong>{formatHrCurrency(previewDeductions, lang)}</strong> • Est. Net:{' '}
                        <strong className="text-[#173F33]">{formatHrCurrency(previewNet, lang)}</strong>
                      </span>
                      <ClayButton size="sm" isLoading={saveSalaryMutation.isPending} onClick={() => saveSalaryMutation.mutate()}>
                        Save Active Structure
                      </ClayButton>
                    </div>
                  </div>
                )}

                <div>
                  <h4 className="text-xs font-bold uppercase text-[#4B6358] mb-2">Revision History</h4>
                  {salaryHistoryQuery.isLoading ? (
                    <p className="text-xs text-[#4B6358]">Loading salary history...</p>
                  ) : (salaryHistoryQuery.data || []).length === 0 ? (
                    <p className="text-xs text-[#4B6358]">No historical salary structures found.</p>
                  ) : (
                    <div className="space-y-2 max-h-48 overflow-y-auto">
                      {(salaryHistoryQuery.data || []).map((s) => (
                        <div
                          key={s.id}
                          className="flex items-center justify-between p-2.5 rounded-lg border border-[#DDE9DC] text-xs bg-[#FFFEFA]"
                        >
                          <div>
                            <span className="font-bold text-[#173F33]">
                              {s.calculationBasis} — {formatHrCurrency(s.baseSalary, lang)}
                            </span>
                            <span className="text-[#4B6358] ml-2">
                              Effective {formatAdminDate(s.effectiveFrom, lang)}
                              {s.effectiveTo ? ` → ${formatAdminDate(s.effectiveTo, lang)}` : ' (Current)'}
                            </span>
                          </div>
                          <ClayBadge variant={s.isActive ? 'active' : 'inactive'}>
                            {s.isActive ? 'Active' : 'Superseded'}
                          </ClayBadge>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {detailTab === 'advances' && (
              <div className="space-y-4">
                {canWriteEmployees && (
                  <div className="p-4 rounded-xl border border-[#DDE9DC] space-y-3">
                    <h4 className="text-xs font-bold uppercase text-[#173F33]">Request Salary Advance</h4>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <ClayInput
                        label="Amount (₹) *"
                        type="number"
                        step="0.01"
                        value={advanceForm.amount}
                        onChange={(e) => setAdvanceForm((p) => ({ ...p, amount: e.target.value }))}
                      />
                      <ClayInput
                        label="Date *"
                        type="date"
                        value={advanceForm.disbursementDate}
                        onChange={(e) => setAdvanceForm((p) => ({ ...p, disbursementDate: e.target.value }))}
                      />
                      <ClaySelect
                        label="Recovery Mode"
                        value={advanceForm.recoveryMode}
                        onChange={(e) =>
                          setAdvanceForm((p) => ({
                            ...p,
                            recoveryMode: e.target.value as 'ONE_TIME' | 'INSTALLMENTS' | 'MANUAL',
                          }))
                        }
                        options={[
                          { label: 'Installments', value: 'INSTALLMENTS' },
                          { label: 'One Time', value: 'ONE_TIME' },
                          { label: 'Manual', value: 'MANUAL' },
                        ]}
                      />
                      <ClayInput
                        label="Installments"
                        type="number"
                        min={1}
                        value={advanceForm.installmentsCount}
                        onChange={(e) => setAdvanceForm((p) => ({ ...p, installmentsCount: e.target.value }))}
                      />
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2 items-end">
                      <div className="flex-1 w-full">
                        <ClayInput
                          label="Reason *"
                          value={advanceForm.reason}
                          placeholder="Emergency medical or personal requirement"
                          onChange={(e) => setAdvanceForm((p) => ({ ...p, reason: e.target.value }))}
                        />
                      </div>
                      <ClayButton size="sm" isLoading={requestAdvanceMutation.isPending} onClick={() => requestAdvanceMutation.mutate()}>
                        Submit Request
                      </ClayButton>
                    </div>
                  </div>
                )}

                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {(advancesQuery.data || []).length === 0 ? (
                    <p className="text-xs text-[#4B6358]">No advances recorded for this employee.</p>
                  ) : (
                    (advancesQuery.data || []).map((adv: HrAdvance) => (
                      <div
                        key={adv.id}
                        className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-[#DDE9DC] text-xs bg-[#FFFEFA]"
                      >
                        <div>
                          <div className="font-bold text-[#173F33]">
                            {adv.advanceReference} • {formatHrCurrency(adv.amount, lang)}
                          </div>
                          <div className="text-[#4B6358]">
                            Remaining: {formatHrCurrency(adv.remainingBalance, lang)} • Monthly:{' '}
                            {formatHrCurrency(adv.monthlyInstallment, lang)} • {adv.reason}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <ClayBadge variant={badgeVariantForHrStatus(adv.status)}>
                            {translateAdminStatus(adv.status, lang)}
                          </ClayBadge>
                          {canApproveAdvances && adv.status === 'PENDING_APPROVAL' && (
                            <>
                              <ClayButton
                                size="sm"
                                variant="success"
                                onClick={() => approveAdvanceMutation.mutate({ advanceId: adv.id, action: 'APPROVE' })}
                              >
                                Approve
                              </ClayButton>
                              <ClayButton
                                size="sm"
                                variant="danger"
                                onClick={() => approveAdvanceMutation.mutate({ advanceId: adv.id, action: 'REJECT' })}
                              >
                                <X size={13} />
                              </ClayButton>
                            </>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </ClayModal>

      <ConfirmationModal
        isOpen={Boolean(archiveTarget)}
        onClose={() => setArchiveTarget(null)}
        onConfirm={() => {
          if (archiveTarget) {
            archiveMutation.mutate({ id: archiveTarget.id, reason: archiveReason })
          }
        }}
        title="Archive Employee Record"
        message={
          archiveTarget
            ? `Archive ${archiveTarget.fullName} (${archiveTarget.employeeCode}) as INACTIVE? Historical payroll runs, payslips, and attendance audits remain preserved.`
            : ''
        }
        confirmText="Archive Employee"
        variant="danger"
        isLoading={archiveMutation.isPending}
      />
    </div>
  )
}
