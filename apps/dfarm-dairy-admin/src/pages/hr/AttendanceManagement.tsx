import React, { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarDays, CheckCircle2, Clock, Edit3, History, Plus, RefreshCw, XCircle } from 'lucide-react'
import { api } from '@/api'
import { useAuth } from '@/context/AuthContext'
import { formatAdminDate, formatAdminDateTime, translateAdminStatus, useTranslation } from '@/i18n/I18nContext'
import type {
  HrAttendanceRecord,
  HrAttendanceStatus,
  HrLeaveRequest,
  HrLeaveType,
  HrShiftType,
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
} from '@/components/ui'
import { badgeVariantForHrStatus, extractHrError } from './hrUtils'

const ATTENDANCE_STATUS_OPTIONS: { label: string; value: HrAttendanceStatus }[] = [
  { label: 'Present', value: 'PRESENT' },
  { label: 'Half Day', value: 'HALF_DAY' },
  { label: 'Absent', value: 'ABSENT' },
  { label: 'On Leave', value: 'ON_LEAVE' },
  { label: 'Holiday', value: 'HOLIDAY' },
  { label: 'Week Off', value: 'WEEK_OFF' },
]

const SHIFT_TYPE_OPTIONS: { label: string; value: HrShiftType }[] = [
  { label: 'Morning Shift', value: 'MORNING' },
  { label: 'Evening Shift', value: 'EVENING' },
  { label: 'General Shift', value: 'GENERAL' },
  { label: 'Night Shift', value: 'NIGHT' },
]

const LEAVE_TYPE_OPTIONS: { label: string; value: HrLeaveType }[] = [
  { label: 'Casual Leave', value: 'CASUAL' },
  { label: 'Sick Leave', value: 'SICK' },
  { label: 'Earned Leave', value: 'EARNED' },
  { label: 'Unpaid Leave', value: 'UNPAID' },
  { label: 'Maternity Leave', value: 'MATERNITY' },
  { label: 'Emergency Leave', value: 'EMERGENCY' },
]

function getDefaultDateWindow(): { start: string; end: string } {
  const now = new Date()
  const istEnd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now)
  const monthStart = `${istEnd.slice(0, 7)}-01`
  return { start: monthStart, end: istEnd }
}

export const AttendanceManagement: React.FC = () => {
  const { user } = useAuth()
  const { t, lang } = useTranslation()
  const queryClient = useQueryClient()
  const defaultDates = useMemo(() => getDefaultDateWindow(), [])

  const role = String(user?.role || '')
  const canRecordAttendance = ['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'CENTER_MANAGER', 'SUPERVISOR'].includes(role)
  const canApproveLeaves = ['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'CENTER_MANAGER'].includes(role)
  const canManageShifts = ['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN'].includes(role)

  const [activeTab, setActiveTab] = useState<'register' | 'summary' | 'leaves'>('register')
  const [centerFilter, setCenterFilter] = useState('')
  const [employeeFilter, setEmployeeFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [startDate, setStartDate] = useState(defaultDates.start)
  const [endDate, setEndDate] = useState(defaultDates.end)

  const [bannerError, setBannerError] = useState<string | null>(null)
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null)

  const [isMarkModalOpen, setIsMarkModalOpen] = useState(false)
  const [isShiftModalOpen, setIsShiftModalOpen] = useState(false)
  const [correctingRecord, setCorrectingRecord] = useState<HrAttendanceRecord | null>(null)
  const [auditRecord, setAuditRecord] = useState<HrAttendanceRecord | null>(null)
  const [isLeaveModalOpen, setIsLeaveModalOpen] = useState(false)

  const [markForm, setMarkForm] = useState({
    employeeId: '',
    centerId: '',
    attendanceDate: defaultDates.end,
    shiftId: '',
    shiftType: 'MORNING' as HrShiftType,
    status: 'PRESENT' as HrAttendanceStatus,
    checkInTime: '',
    checkOutTime: '',
    overtimeHours: '0',
    notes: '',
  })

  const [correctionForm, setCorrectionForm] = useState({
    status: 'PRESENT' as HrAttendanceStatus,
    overtimeHours: '0',
    reason: '',
    notes: '',
  })

  const [shiftForm, setShiftForm] = useState({
    code: '',
    name: '',
    startTime: '06:00',
    endTime: '14:00',
    gracePeriodMinutes: '15',
  })

  const [leaveForm, setLeaveForm] = useState({
    employeeId: '',
    leaveType: 'CASUAL' as HrLeaveType,
    startDate: defaultDates.end,
    endDate: defaultDates.end,
    daysCount: '1',
    reason: '',
  })

  const centersQuery = useQuery({
    queryKey: ['hrAccessibleCenters'],
    queryFn: () => api.hr.getAccessibleCenters(),
  })

  const employeesQuery = useQuery({
    queryKey: ['hrEmployeesForAttendance'],
    queryFn: () => api.hr.listEmployees({ status: 'ACTIVE', limit: 100 }),
  })

  const shiftsQuery = useQuery({
    queryKey: ['hrShifts'],
    queryFn: () => api.hr.listShifts(),
  })

  const attendanceQuery = useQuery({
    queryKey: ['hrAttendanceList', centerFilter, employeeFilter, statusFilter, startDate, endDate],
    queryFn: () =>
      api.hr.listAttendance({
        centerId: centerFilter || undefined,
        employeeId: employeeFilter || undefined,
        startDate,
        endDate,
        status: statusFilter || undefined,
        limit: 100,
      }),
  })

  const summaryQuery = useQuery({
    queryKey: ['hrAttendanceSummary', centerFilter, startDate, endDate],
    queryFn: () =>
      api.hr.getAttendanceReport({
        centerId: centerFilter || undefined,
        startDate,
        endDate,
      }),
    enabled: activeTab === 'summary',
  })

  const leavesQuery = useQuery({
    queryKey: ['hrLeavesList', employeeFilter],
    queryFn: () =>
      api.hr.listLeaves({
        employeeId: employeeFilter || undefined,
      }),
    enabled: activeTab === 'leaves',
  })

  const auditsQuery = useQuery({
    queryKey: ['hrAttendanceAudits', auditRecord?.id],
    queryFn: () => api.hr.listAttendanceAudits(auditRecord!.id),
    enabled: Boolean(auditRecord?.id),
  })

  const records = attendanceQuery.data?.records || []
  const employees = employeesQuery.data?.employees || []
  const stats = useMemo(() => {
    const present = records.filter((r) => r.status === 'PRESENT').length
    const halfDay = records.filter((r) => r.status === 'HALF_DAY').length
    const absent = records.filter((r) => r.status === 'ABSENT').length
    return { total: attendanceQuery.data?.total ?? records.length, present, halfDay, absent }
  }, [records, attendanceQuery.data?.total])

  const openMarkModal = () => {
    const firstEmp = employees[0]
    setMarkForm({
      employeeId: employeeFilter || firstEmp?.id || '',
      centerId: centerFilter || firstEmp?.primaryCenterId || centersQuery.data?.[0]?.id || '',
      attendanceDate: defaultDates.end,
      shiftId: shiftsQuery.data?.[0]?.id || '',
      shiftType: 'MORNING',
      status: 'PRESENT',
      checkInTime: '',
      checkOutTime: '',
      overtimeHours: '0',
      notes: '',
    })
    setIsMarkModalOpen(true)
  }

  const recordMutation = useMutation({
    mutationFn: async () => {
      if (!markForm.employeeId || !markForm.centerId) {
        throw new Error('Select both employee and center.')
      }
      const dateStr = markForm.attendanceDate
      const checkInIso = markForm.checkInTime ? `${dateStr}T${markForm.checkInTime}:00+05:30` : null
      const checkOutIso = markForm.checkOutTime ? `${dateStr}T${markForm.checkOutTime}:00+05:30` : null
      return api.hr.recordAttendance({
        employeeId: markForm.employeeId,
        centerId: markForm.centerId,
        attendanceDate: dateStr,
        shiftId: markForm.shiftId || null,
        shiftType: markForm.shiftType,
        status: markForm.status,
        checkInTime: checkInIso,
        checkOutTime: checkOutIso,
        overtimeHours: Number(markForm.overtimeHours || 0),
        notes: markForm.notes.trim() || null,
      })
    },
    onSuccess: (saved) => {
      setBannerError(null)
      setBannerSuccess(`Attendance recorded for ${saved.attendanceDate} (${saved.status}).`)
      setIsMarkModalOpen(false)
      queryClient.invalidateQueries({ queryKey: ['hrAttendanceList'] })
      queryClient.invalidateQueries({ queryKey: ['hrAttendanceSummary'] })
    },
    onError: (err) => {
      setBannerError(extractHrError(err).message)
    },
  })

  const correctionMutation = useMutation({
    mutationFn: async () => {
      if (!correctingRecord) throw new Error('No attendance record selected')
      if (correctionForm.reason.trim().length < 5) {
        throw new Error('Audit correction reason must be at least 5 characters.')
      }
      return api.hr.correctAttendance(correctingRecord.id, {
        status: correctionForm.status,
        overtimeHours: Number(correctionForm.overtimeHours || 0),
        reason: correctionForm.reason.trim(),
        notes: correctionForm.notes.trim() || null,
      })
    },
    onSuccess: () => {
      setBannerError(null)
      setBannerSuccess('Attendance corrected and recorded in audit trail.')
      setCorrectingRecord(null)
      queryClient.invalidateQueries({ queryKey: ['hrAttendanceList'] })
      queryClient.invalidateQueries({ queryKey: ['hrAttendanceSummary'] })
    },
    onError: (err) => setBannerError(extractHrError(err).message),
  })

  const createShiftMutation = useMutation({
    mutationFn: async () => {
      if (!shiftForm.code.trim() || !shiftForm.name.trim()) {
        throw new Error('Shift code and name are required.')
      }
      return api.hr.createShift({
        code: shiftForm.code.trim().toUpperCase(),
        name: shiftForm.name.trim(),
        startTime: shiftForm.startTime,
        endTime: shiftForm.endTime,
        gracePeriodMinutes: Number.parseInt(shiftForm.gracePeriodMinutes || '15', 10),
      })
    },
    onSuccess: (s) => {
      setBannerSuccess(`Shift ${s.name} (${s.code}) created.`)
      setBannerError(null)
      setIsShiftModalOpen(false)
      queryClient.invalidateQueries({ queryKey: ['hrShifts'] })
    },
    onError: (err) => setBannerError(extractHrError(err).message),
  })

  const createLeaveMutation = useMutation({
    mutationFn: async () => {
      if (!leaveForm.employeeId) throw new Error('Select an employee.')
      if (leaveForm.reason.trim().length < 3) throw new Error('Leave reason is required.')
      return api.hr.createLeave({
        employeeId: leaveForm.employeeId,
        leaveType: leaveForm.leaveType,
        startDate: leaveForm.startDate,
        endDate: leaveForm.endDate,
        daysCount: Number(leaveForm.daysCount || 1),
        reason: leaveForm.reason.trim(),
      })
    },
    onSuccess: () => {
      setBannerSuccess('Leave request submitted.')
      setBannerError(null)
      setIsLeaveModalOpen(false)
      queryClient.invalidateQueries({ queryKey: ['hrLeavesList'] })
    },
    onError: (err) => setBannerError(extractHrError(err).message),
  })

  const approveLeaveMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'APPROVED' | 'REJECTED' }) =>
      api.hr.approveLeave(id, {
        status,
        rejectionReason: status === 'REJECTED' ? 'Rejected by supervisor/manager' : undefined,
      }),
    onSuccess: (lv) => {
      setBannerSuccess(`Leave request marked ${lv.status}.`)
      setBannerError(null)
      queryClient.invalidateQueries({ queryKey: ['hrLeavesList'] })
    },
    onError: (err) => setBannerError(extractHrError(err).message),
  })

  const attendanceColumns: Column<HrAttendanceRecord>[] = [
    {
      key: 'employee',
      header: 'Employee',
      render: (row) => (
        <div>
          <div className="font-bold text-[#173F33]">{row.employeeName || row.employeeId.slice(0, 8)}</div>
          <div className="text-xs text-[#4B6358]">
            {row.employeeCode || ''} • {row.shiftType}
          </div>
        </div>
      ),
    },
    {
      key: 'date',
      header: 'Date',
      render: (row) => <span className="text-xs font-medium">{formatAdminDate(row.attendanceDate, lang)}</span>,
    },
    {
      key: 'timings',
      header: 'Hours / OT',
      render: (row) => (
        <div className="text-xs">
          <span className="font-semibold text-[#1C2C25]">{Number(row.totalHours || 0).toFixed(2)} hrs</span>
          {Number(row.overtimeHours || 0) > 0 && (
            <span className="ml-1.5 text-[#245844] font-bold">+{Number(row.overtimeHours).toFixed(1)}h OT</span>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <div className="flex items-center gap-1.5">
          <ClayBadge variant={badgeVariantForHrStatus(row.status)}>
            {translateAdminStatus(row.status, lang)}
          </ClayBadge>
          {row.isManualCorrection && <ClayBadge variant="warning">Corrected</ClayBadge>}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div className="flex items-center justify-end gap-1">
          {canRecordAttendance && (
            <ClayButton
              size="sm"
              variant="secondary"
              leftIcon={<Edit3 size={13} />}
              onClick={() => {
                setCorrectingRecord(row)
                setCorrectionForm({
                  status: row.status,
                  overtimeHours: String(row.overtimeHours || 0),
                  reason: '',
                  notes: row.notes || '',
                })
              }}
            >
              Correct
            </ClayButton>
          )}
          <ClayButton size="sm" variant="ghost" aria-label="View audit trail" onClick={() => setAuditRecord(row)}>
            <History size={14} />
          </ClayButton>
        </div>
      ),
    },
  ]

  const leaveColumns: Column<HrLeaveRequest>[] = [
    {
      key: 'employee',
      header: 'Employee',
      render: (row) => (
        <div>
          <div className="font-bold text-[#173F33]">{row.employeeName || row.employeeId.slice(0, 8)}</div>
          <div className="text-xs text-[#4B6358]">{row.leaveType}</div>
        </div>
      ),
    },
    {
      key: 'dates',
      header: 'Leave Window',
      render: (row) => (
        <span className="text-xs">
          {formatAdminDate(row.startDate, lang)} → {formatAdminDate(row.endDate, lang)} ({row.daysCount}d)
        </span>
      ),
    },
    {
      key: 'reason',
      header: 'Reason',
      render: (row) => <span className="text-xs text-[#4B6358]">{row.reason}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <ClayBadge variant={badgeVariantForHrStatus(row.status)}>
          {translateAdminStatus(row.status, lang)}
        </ClayBadge>
      ),
    },
    {
      key: 'actions',
      header: 'Approval',
      align: 'right',
      render: (row) =>
        canApproveLeaves && row.status === 'PENDING' ? (
          <div className="flex items-center justify-end gap-1.5">
            <ClayButton
              size="sm"
              variant="success"
              onClick={() => approveLeaveMutation.mutate({ id: row.id, status: 'APPROVED' })}
            >
              Approve
            </ClayButton>
            <ClayButton
              size="sm"
              variant="danger"
              onClick={() => approveLeaveMutation.mutate({ id: row.id, status: 'REJECTED' })}
            >
              Reject
            </ClayButton>
          </div>
        ) : null,
    },
  ]

  const attError = attendanceQuery.error ? extractHrError(attendanceQuery.error) : null

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#173F33] tracking-tight">
            {t('nav.attendance', 'Attendance & Leave')}
          </h1>
          <p className="text-sm text-[#4B6358] mt-1">
            Daily shift attendance (Asia/Kolkata dairy calendar), duplicate protection, audited corrections, and leave approvals.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ClayButton
            size="sm"
            variant="secondary"
            leftIcon={<RefreshCw size={15} />}
            onClick={() => {
              attendanceQuery.refetch()
              summaryQuery.refetch()
              leavesQuery.refetch()
            }}
          >
            Refresh
          </ClayButton>
          {canManageShifts && (
            <ClayButton size="sm" variant="secondary" leftIcon={<Clock size={15} />} onClick={() => setIsShiftModalOpen(true)}>
              Add Shift
            </ClayButton>
          )}
          <ClayButton
            size="sm"
            variant="secondary"
            leftIcon={<CalendarDays size={15} />}
            onClick={() => {
              setLeaveForm((p) => ({ ...p, employeeId: employeeFilter || employees[0]?.id || '' }))
              setIsLeaveModalOpen(true)
            }}
          >
            Apply Leave
          </ClayButton>
          {canRecordAttendance && (
            <ClayButton size="sm" leftIcon={<Plus size={15} />} onClick={openMarkModal}>
              Mark Attendance
            </ClayButton>
          )}
        </div>
      </div>

      {bannerError && <ClayAlert type="danger" message={bannerError} />}
      {bannerSuccess && <ClayAlert type="success" message={bannerSuccess} />}
      {attError && (
        <ClayAlert
          type={attError.isForbidden ? 'warning' : 'danger'}
          message={attError.message}
          action={!attError.isForbidden ? <ClayButton size="sm" variant="secondary" onClick={() => attendanceQuery.refetch()}>Retry</ClayButton> : undefined}
        />
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <ClayStatCard title="Records In Window" value={stats.total} icon={<CalendarDays size={20} className="text-[#173F33]" />} />
        <ClayStatCard title="Present" value={stats.present} icon={<CheckCircle2 size={20} className="text-[#245844]" />} />
        <ClayStatCard title="Half Day" value={stats.halfDay} icon={<Clock size={20} className="text-[#8A6B2F]" />} />
        <ClayStatCard title="Absent" value={stats.absent} icon={<XCircle size={20} className="text-red-600" />} />
      </div>

      {/* Filters */}
      <ClayCard className="!p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <ClayInput label="From Date" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          <ClayInput label="To Date" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          <ClaySelect
            label="Employee"
            value={employeeFilter}
            onChange={(e) => setEmployeeFilter(e.target.value)}
            options={[
              { label: 'All Employees', value: '' },
              ...employees.map((e) => ({ label: `${e.fullName} (${e.employeeCode})`, value: e.id })),
            ]}
          />
          <ClaySelect
            label="Center"
            value={centerFilter}
            onChange={(e) => setCenterFilter(e.target.value)}
            options={[
              { label: 'All Authorized Centers', value: '' },
              ...(centersQuery.data || []).map((c) => ({ label: `${c.name} (${c.code})`, value: c.id })),
            ]}
          />
          <ClaySelect
            label="Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={[{ label: 'All Statuses', value: '' }, ...ATTENDANCE_STATUS_OPTIONS]}
          />
        </div>
      </ClayCard>

      <ClayTabs
        activeTab={activeTab}
        onChange={(id) => setActiveTab(id as any)}
        tabs={[
          { id: 'register', label: 'Daily Attendance Register', badge: stats.total },
          { id: 'summary', label: 'Employee Summary Report' },
          { id: 'leaves', label: 'Leave Requests', badge: (leavesQuery.data || []).filter((l) => l.status === 'PENDING').length || undefined },
        ]}
      />

      {activeTab === 'register' && (
        <ClayCard className="!p-0 overflow-hidden">
          <ClayTable
            columns={attendanceColumns}
            data={records}
            keyExtractor={(r) => r.id}
            isLoading={attendanceQuery.isLoading}
            emptyMessage="No attendance records in this date window"
            emptySubtext="Use Mark Attendance to record daily presence or check-in/check-out events."
          />
        </ClayCard>
      )}

      {activeTab === 'summary' && (
        <ClayCard className="!p-0 overflow-hidden">
          <ClayTable
            columns={[
              {
                key: 'name',
                header: 'Employee',
                render: (row: any) => (
                  <div>
                    <div className="font-bold text-[#173F33]">{row.full_name}</div>
                    <div className="text-xs text-[#4B6358]">{row.employee_code}</div>
                  </div>
                ),
              },
              { key: 'present', header: 'Present Days', render: (row: any) => <span>{row.present_days ?? 0}</span> },
              { key: 'half', header: 'Half Days', render: (row: any) => <span>{row.half_days ?? 0}</span> },
              { key: 'absent', header: 'Absent Days', render: (row: any) => <span>{row.absent_days ?? 0}</span> },
              {
                key: 'hours',
                header: 'Total Hours / OT',
                render: (row: any) => (
                  <span className="text-xs font-semibold">
                    {Number(row.total_working_hours || row.total_hours || 0).toFixed(2)}h ({Number(row.total_overtime_hours || 0).toFixed(2)}h OT)
                  </span>
                ),
              },
            ]}
            data={summaryQuery.data || []}
            keyExtractor={(r: any) => r.employee_id || r.id}
            isLoading={summaryQuery.isLoading}
            emptyMessage="No summary data for selected dates"
          />
        </ClayCard>
      )}

      {activeTab === 'leaves' && (
        <ClayCard className="!p-0 overflow-hidden">
          <ClayTable
            columns={leaveColumns}
            data={leavesQuery.data || []}
            keyExtractor={(r) => r.id}
            isLoading={leavesQuery.isLoading}
            emptyMessage="No leave requests found"
          />
        </ClayCard>
      )}

      {/* Mark Attendance Modal */}
      <ClayModal
        isOpen={isMarkModalOpen}
        onClose={() => setIsMarkModalOpen(false)}
        title="Record Daily Attendance"
        subtitle="Duplicate submissions for the same employee, date, and shift are automatically blocked."
        maxWidth="lg"
      >
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <ClaySelect
              label="Employee *"
              value={markForm.employeeId}
              onChange={(e) => {
                const emp = employees.find((x) => x.id === e.target.value)
                setMarkForm((p) => ({
                  ...p,
                  employeeId: e.target.value,
                  centerId: emp?.primaryCenterId || p.centerId,
                }))
              }}
              options={[
                { label: 'Select employee...', value: '' },
                ...employees.map((e) => ({ label: `${e.fullName} (${e.employeeCode})`, value: e.id })),
              ]}
            />
            <ClaySelect
              label="Center *"
              value={markForm.centerId}
              onChange={(e) => setMarkForm((p) => ({ ...p, centerId: e.target.value }))}
              options={[
                { label: 'Select center...', value: '' },
                ...(centersQuery.data || []).map((c) => ({ label: `${c.name} (${c.code})`, value: c.id })),
              ]}
            />
            <ClayInput
              label="Attendance Date *"
              type="date"
              value={markForm.attendanceDate}
              onChange={(e) => setMarkForm((p) => ({ ...p, attendanceDate: e.target.value }))}
            />
            <ClaySelect
              label="Shift Type"
              value={markForm.shiftType}
              onChange={(e) => setMarkForm((p) => ({ ...p, shiftType: e.target.value as HrShiftType }))}
              options={SHIFT_TYPE_OPTIONS}
            />
            <ClaySelect
              label="Configured Shift"
              value={markForm.shiftId}
              onChange={(e) => setMarkForm((p) => ({ ...p, shiftId: e.target.value }))}
              options={[
                { label: 'Default / No Shift Profile', value: '' },
                ...(shiftsQuery.data || []).map((s) => ({ label: `${s.name} (${s.startTime}-${s.endTime})`, value: s.id })),
              ]}
            />
            <ClaySelect
              label="Status *"
              value={markForm.status}
              onChange={(e) => setMarkForm((p) => ({ ...p, status: e.target.value as HrAttendanceStatus }))}
              options={ATTENDANCE_STATUS_OPTIONS}
            />
            <ClayInput
              label="Check-In Time (IST)"
              type="time"
              value={markForm.checkInTime}
              onChange={(e) => setMarkForm((p) => ({ ...p, checkInTime: e.target.value }))}
            />
            <ClayInput
              label="Check-Out Time (IST)"
              type="time"
              value={markForm.checkOutTime}
              onChange={(e) => setMarkForm((p) => ({ ...p, checkOutTime: e.target.value }))}
            />
            <ClayInput
              label="Overtime Hours"
              type="number"
              step="0.25"
              value={markForm.overtimeHours}
              onChange={(e) => setMarkForm((p) => ({ ...p, overtimeHours: e.target.value }))}
            />
            <ClayInput
              label="Notes"
              value={markForm.notes}
              onChange={(e) => setMarkForm((p) => ({ ...p, notes: e.target.value }))}
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-[#DDE9DC]">
            <ClayButton variant="secondary" onClick={() => setIsMarkModalOpen(false)}>
              Cancel
            </ClayButton>
            <ClayButton isLoading={recordMutation.isPending} onClick={() => recordMutation.mutate()}>
              Save Attendance
            </ClayButton>
          </div>
        </div>
      </ClayModal>

      {/* Correction Modal */}
      <ClayModal
        isOpen={Boolean(correctingRecord)}
        onClose={() => setCorrectingRecord(null)}
        title="Authorized Attendance Correction"
        subtitle="Creates an immutable audit trail entry in employee_attendance_audits."
        maxWidth="md"
      >
        <div className="space-y-3">
          <ClaySelect
            label="Corrected Status"
            value={correctionForm.status}
            onChange={(e) => setCorrectionForm((p) => ({ ...p, status: e.target.value as HrAttendanceStatus }))}
            options={ATTENDANCE_STATUS_OPTIONS}
          />
          <ClayInput
            label="Corrected Overtime Hours"
            type="number"
            step="0.25"
            value={correctionForm.overtimeHours}
            onChange={(e) => setCorrectionForm((p) => ({ ...p, overtimeHours: e.target.value }))}
          />
          <ClayInput
            label="Mandatory Correction Reason (Min 5 chars) *"
            value={correctionForm.reason}
            placeholder="Verified biometric log or shift supervisor note"
            onChange={(e) => setCorrectionForm((p) => ({ ...p, reason: e.target.value }))}
          />
          <div className="flex justify-end gap-2 pt-3 border-t border-[#DDE9DC]">
            <ClayButton variant="secondary" onClick={() => setCorrectingRecord(null)}>
              Cancel
            </ClayButton>
            <ClayButton isLoading={correctionMutation.isPending} onClick={() => correctionMutation.mutate()}>
              Apply Correction
            </ClayButton>
          </div>
        </div>
      </ClayModal>

      {/* Audit History Modal */}
      <ClayModal
        isOpen={Boolean(auditRecord)}
        onClose={() => setAuditRecord(null)}
        title="Attendance Audit Trail"
        subtitle={auditRecord ? `${auditRecord.employeeName || ''} • ${formatAdminDate(auditRecord.attendanceDate, lang)}` : undefined}
        maxWidth="lg"
      >
        {auditsQuery.isLoading ? (
          <p className="text-xs text-[#4B6358]">Loading audit entries...</p>
        ) : (auditsQuery.data || []).length === 0 ? (
          <p className="text-xs text-[#4B6358]">No manual corrections recorded on this entry.</p>
        ) : (
          <div className="space-y-2 max-h-72 overflow-y-auto">
            {(auditsQuery.data || []).map((a) => (
              <div key={a.id} className="p-3 rounded-xl border border-[#DDE9DC] text-xs bg-[#FFFEFA]">
                <div className="flex items-center justify-between font-bold text-[#173F33]">
                  <span>{a.action}</span>
                  <span>{formatAdminDateTime(a.timestamp, lang)}</span>
                </div>
                <p className="text-[#1C2C25] mt-1">Reason: {a.reason}</p>
              </div>
            ))}
          </div>
        )}
      </ClayModal>

      {/* Shift Modal */}
      <ClayModal isOpen={isShiftModalOpen} onClose={() => setIsShiftModalOpen(false)} title="Create Work Shift" maxWidth="md">
        <div className="space-y-3">
          <ClayInput
            label="Shift Code *"
            placeholder="MORNING_A"
            value={shiftForm.code}
            onChange={(e) => setShiftForm((p) => ({ ...p, code: e.target.value }))}
          />
          <ClayInput
            label="Shift Name *"
            placeholder="Morning Intake Shift"
            value={shiftForm.name}
            onChange={(e) => setShiftForm((p) => ({ ...p, name: e.target.value }))}
          />
          <div className="grid grid-cols-2 gap-3">
            <ClayInput
              label="Start Time *"
              type="time"
              value={shiftForm.startTime}
              onChange={(e) => setShiftForm((p) => ({ ...p, startTime: e.target.value }))}
            />
            <ClayInput
              label="End Time *"
              type="time"
              value={shiftForm.endTime}
              onChange={(e) => setShiftForm((p) => ({ ...p, endTime: e.target.value }))}
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-[#DDE9DC]">
            <ClayButton variant="secondary" onClick={() => setIsShiftModalOpen(false)}>
              Cancel
            </ClayButton>
            <ClayButton isLoading={createShiftMutation.isPending} onClick={() => createShiftMutation.mutate()}>
              Create Shift
            </ClayButton>
          </div>
        </div>
      </ClayModal>

      {/* Leave Request Modal */}
      <ClayModal isOpen={isLeaveModalOpen} onClose={() => setIsLeaveModalOpen(false)} title="Submit Leave Request" maxWidth="md">
        <div className="space-y-3">
          <ClaySelect
            label="Employee *"
            value={leaveForm.employeeId}
            onChange={(e) => setLeaveForm((p) => ({ ...p, employeeId: e.target.value }))}
            options={[
              { label: 'Select employee...', value: '' },
              ...employees.map((e) => ({ label: `${e.fullName} (${e.employeeCode})`, value: e.id })),
            ]}
          />
          <ClaySelect
            label="Leave Type *"
            value={leaveForm.leaveType}
            onChange={(e) => setLeaveForm((p) => ({ ...p, leaveType: e.target.value as HrLeaveType }))}
            options={LEAVE_TYPE_OPTIONS}
          />
          <div className="grid grid-cols-3 gap-3">
            <ClayInput
              label="Start Date *"
              type="date"
              value={leaveForm.startDate}
              onChange={(e) => setLeaveForm((p) => ({ ...p, startDate: e.target.value }))}
            />
            <ClayInput
              label="End Date *"
              type="date"
              value={leaveForm.endDate}
              onChange={(e) => setLeaveForm((p) => ({ ...p, endDate: e.target.value }))}
            />
            <ClayInput
              label="Days *"
              type="number"
              step="0.5"
              value={leaveForm.daysCount}
              onChange={(e) => setLeaveForm((p) => ({ ...p, daysCount: e.target.value }))}
            />
          </div>
          <ClayInput
            label="Reason *"
            value={leaveForm.reason}
            onChange={(e) => setLeaveForm((p) => ({ ...p, reason: e.target.value }))}
          />
          <div className="flex justify-end gap-2 pt-3 border-t border-[#DDE9DC]">
            <ClayButton variant="secondary" onClick={() => setIsLeaveModalOpen(false)}>
              Cancel
            </ClayButton>
            <ClayButton isLoading={createLeaveMutation.isPending} onClick={() => createLeaveMutation.mutate()}>
              Submit Leave
            </ClayButton>
          </div>
        </div>
      </ClayModal>
    </div>
  )
}
