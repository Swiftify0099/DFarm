import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@/api'
import { useAuth } from '@/context/AuthContext'
import type { StaffMember, StaffPermissionOverride } from '@/types'
import {
  ClayCard,
  ClayBadge,
  ClayTable,
  ClayButton,
  ClayModal,
  ClayInput,
  ClaySelect,
  ClayAlert,
  Column,
} from '@/components/ui'
import {
  ShieldCheck,
  Shield,
  Smartphone,
  UserPlus,
  Building2,
  CheckCircle2,
  AlertCircle,
  Power,
  RotateCcw,
  KeyRound,
  History,
} from 'lucide-react'

export const StaffManagement: React.FC = () => {
  const queryClient = useQueryClient()
  const { hasPermission } = useAuth()
  const canManageStaff = hasPermission('MANAGE_STAFF')
  const canManagePerms = hasPermission('MANAGE_RATE_CHART_PERMISSIONS') || canManageStaff

  // 1. Fetch Staff List
  const { data: staffList = [], isLoading, refetch } = useQuery({
    queryKey: ['staffMembers'],
    queryFn: () => api.staff.getAll(),
  })

  // 2. Fetch Centers & Permission Catalog
  const { data: centerList = [] } = useQuery({
    queryKey: ['staffCenters'],
    queryFn: () => api.staff.getCenters(),
  })

  const { data: permCatalog = [] } = useQuery({
    queryKey: ['permissionCatalog'],
    queryFn: () => api.staff.getPermissionCatalog(),
  })

  // 3. Modals & State
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [permModalUser, setPermModalUser] = useState<StaffMember | null>(null)
  const [showAuditModal, setShowAuditModal] = useState(false)
  const [selectedPermKey, setSelectedPermKey] = useState('')
  const [permGrantType, setPermGrantType] = useState<'GRANT' | 'REVOKE'>('GRANT')
  const [permReason, setPermReason] = useState('')
  const [permExpiresAt, setPermExpiresAt] = useState('')
  const [permError, setPermError] = useState<string | null>(null)

  const [formData, setFormData] = useState({
    fullName: '',
    mobileNumber: '',
    role: 'COLLECTION_OPERATOR',
    centerId: '',
    counterName: 'Counter 1',
    email: '',
  })
  const [formError, setFormError] = useState<string | null>(null)
  const [successBanner, setSuccessBanner] = useState<string | null>(null)

  const { data: userPermDetails, refetch: refetchUserPerms } = useQuery({
    queryKey: ['staffUserPermissions', permModalUser?.id],
    queryFn: () => api.staff.getUserPermissions(permModalUser!.id),
    enabled: Boolean(permModalUser?.id),
  })

  const { data: permAuditLogs = [], isLoading: isAuditLoading } = useQuery({
    queryKey: ['staffPermissionAudit'],
    queryFn: () => api.staff.getPermissionAudit(),
    enabled: showAuditModal,
  })

  const permMutation = useMutation({
    mutationFn: (payload: {
      userId: string
      permissionKey: string
      grantType: 'GRANT' | 'REVOKE'
      reason: string
      expiresAt?: string | null
    }) =>
      api.staff.updateUserPermission(payload.userId, {
        permissionKey: payload.permissionKey,
        grantType: payload.grantType,
        reason: payload.reason,
        expiresAt: payload.expiresAt || null,
      }),
    onSuccess: (res) => {
      setPermError(null)
      setPermReason('')
      setPermExpiresAt('')
      refetchUserPerms()
      queryClient.invalidateQueries({ queryKey: ['staffMembers'] })
      queryClient.invalidateQueries({ queryKey: ['staffPermissionAudit'] })
      setSuccessBanner(res?.message || 'Staff permission updated with audit log.')
    },
    onError: (err: any) => {
      setPermError(err.message || 'Failed updating staff permission')
    },
  })

  // 4. Onboard Staff Mutation
  const createMutation = useMutation({
    mutationFn: (data: typeof formData) => api.staff.create(data),
    onSuccess: (res) => {
      if (res && res.success) {
        queryClient.invalidateQueries({ queryKey: ['staffMembers'] })
        setIsModalOpen(false)
        setSuccessBanner(
          `Successfully onboarded ${formData.fullName} as ${formData.role.replace(/_/g, ' ')}!`
        )
        setFormData({
          fullName: '',
          mobileNumber: '',
          role: 'COLLECTION_OPERATOR',
          centerId: '',
          counterName: 'Counter 1',
          email: '',
        })
        setFormError(null)
      } else {
        setFormError(res?.error || 'Failed to onboard operator')
      }
    },
    onError: (err: any) => {
      setFormError(err.message || 'Error onboarding operator')
    },
  })

  // 5. Toggle Status Mutation
  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'ACTIVE' | 'SUSPENDED' }) =>
      api.staff.updateStatus(id, status),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['staffMembers'] })
    },
  })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)
    if (!formData.fullName.trim() || formData.fullName.trim().length < 2) {
      setFormError('Please enter a valid full name.')
      return
    }
    const cleanDigits = formData.mobileNumber.replace(/\D/g, '')
    if (cleanDigits.length !== 10) {
      setFormError('Please enter a valid 10-digit mobile number.')
      return
    }

    createMutation.mutate({
      ...formData,
      mobileNumber: cleanDigits,
      centerId: formData.centerId || (centerList[0]?.id || ''),
    })
  }

  const columns: Column<StaffMember>[] = [
    {
      key: 'fullName',
      header: 'Staff Member / Phone',
      render: (r) => (
        <div>
          <span className="font-bold text-sm text-[#211B18]">{r.fullName}</span>
          <p className="text-xs text-[#817A75] flex items-center gap-1 mt-0.5 font-mono">
            <Smartphone size={12} className="text-[#FF6A00]" /> +91 {r.mobileNumber}
          </p>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Assigned Role',
      render: (r) => (
        <ClayBadge
          variant={
            r.role === 'PRIMARY_DAIRY_ADMIN'
              ? 'approved'
              : r.role === 'COLLECTION_OPERATOR'
              ? 'pending'
              : 'neutral'
          }
        >
          {r.role.replace(/_/g, ' ')}
        </ClayBadge>
      ),
    },
    {
      key: 'center',
      header: 'Assigned Center',
      render: (r) => (
        <div className="flex items-center gap-1.5 text-xs text-[#211B18]">
          <Building2 size={13} className="text-[#817A75] shrink-0" />
          <span className="font-medium">{r.centerName || 'Main Center'}</span>
          {r.counterName && (
            <span className="text-[10px] bg-peach/40 text-primary-orange px-1.5 py-0.5 rounded font-mono font-semibold">
              {r.counterName}
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'permissions',
      header: 'Permissions',
      render: (r) => (
        <div className="flex flex-wrap gap-1 max-w-xs">
          {(r.permissions || []).slice(0, 3).map((p) => (
            <span
              key={p}
              className="text-[10px] font-mono font-bold bg-[#FFF5EE] border border-[#FFE9DC] text-[#FF6A00] px-1.5 py-0.5 rounded"
            >
              {p}
            </span>
          ))}
          {(r.permissions || []).length > 3 && (
            <span className="text-[10px] text-[#817A75] font-semibold">
              +{r.permissions.length - 3} more
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <ClayBadge variant={r.isActive ? 'approved' : 'rejected'}>
          {r.isActive ? 'Active Operator' : 'Suspended'}
        </ClayBadge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => {
        if (r.role === 'PRIMARY_DAIRY_ADMIN') {
          return <span className="text-[11px] text-[#817A75] italic">Primary Admin</span>
        }
        return (
          <div className="flex items-center gap-1.5">
            {canManagePerms && (
              <button
                onClick={() => {
                  setPermModalUser(r)
                  setSelectedPermKey(permCatalog[0]?.key || 'VIEW_RATE_CHARTS')
                  setPermError(null)
                }}
                className="text-xs font-semibold px-2.5 py-1 rounded-lg border border-[#FFE9DC] text-[#FF6A00] hover:bg-[#FFF5EE] transition-colors flex items-center gap-1"
                title="Manage Granular Permissions"
              >
                <KeyRound size={11} />
                Permissions
              </button>
            )}
            {canManageStaff && (
              <button
                onClick={() =>
                  statusMutation.mutate({
                    id: r.id,
                    status: r.isActive ? 'SUSPENDED' : 'ACTIVE',
                  })
                }
                disabled={statusMutation.isPending}
                className={`text-xs font-semibold px-2.5 py-1 rounded-lg border transition-colors flex items-center gap-1 ${
                  r.isActive
                    ? 'border-rose-200 text-rose-600 hover:bg-rose-50'
                    : 'border-emerald-200 text-emerald-600 hover:bg-emerald-50'
                }`}
                title={r.isActive ? 'Suspend Operator Access' : 'Reactivate Operator Access'}
              >
                <Power size={11} />
                {r.isActive ? 'Suspend' : 'Activate'}
              </button>
            )}
          </div>
        )
      },
    },
  ]

  return (
    <div className="space-y-6 text-left">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck size={28} className="text-[#FF6A00]" />
            <h1 className="text-2xl font-black text-[#211B18] tracking-tight">
              Staff & Operator Access
            </h1>
          </div>
          <p className="text-xs text-[#817A75] mt-1 font-medium">
            Authorized Dairy Operators, Kiosk Attendants, and Shift Supervisors with role-based access.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <ClayButton
            variant="secondary"
            size="sm"
            onClick={() => setShowAuditModal(true)}
            className="flex items-center gap-1.5"
          >
            <History size={14} /> Permission Audit
          </ClayButton>
          <ClayButton
            variant="secondary"
            size="sm"
            onClick={() => refetch()}
            className="flex items-center gap-1.5"
          >
            <RotateCcw size={14} /> Refresh
          </ClayButton>
          {canManageStaff && (
            <ClayButton
              variant="primary"
              size="sm"
              onClick={() => setIsModalOpen(true)}
              className="flex items-center gap-1.5"
            >
              <UserPlus size={16} /> Onboard Operator
            </ClayButton>
          )}
        </div>
      </div>

      {/* Success Banner */}
      {successBanner && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between text-xs text-emerald-800">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
            <span className="font-semibold">{successBanner}</span>
          </div>
          <button
            onClick={() => setSuccessBanner(null)}
            className="text-emerald-600 font-bold hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Principle of Least Privilege Notice */}
      <div className="p-4 bg-white rounded-xl border border-[#F1E7E0] flex items-start gap-3 shadow-xs text-xs text-[#817A75] leading-relaxed">
        <Shield size={18} className="text-[#FF6A00] shrink-0 mt-0.5" />
        <div>
          <span className="font-bold text-[#211B18]">Least-Privilege Security Architecture: </span>
          The primary Dairy Admin account is provisioned by Super Admin. Collection operators onboarded here
          receive authentic login authority for the <strong>DFarm Collection App</strong> terminal, bound
          strictly to their assigned Dairy and collection center.
        </div>
      </div>

      {/* Table */}
      <ClayCard className="!p-0 overflow-hidden">
        <ClayTable
          columns={columns}
          data={staffList}
          keyExtractor={(s) => s.id}
          isLoading={isLoading}
          emptyMessage="No staff members registered for this Dairy."
        />
      </ClayCard>

      {/* Onboard Operator Modal */}
      <ClayModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Onboard Collection Operator"
        subtitle="Register an authorized operator for kiosk milk intake and shift sessions."
        maxWidth="md"
      >
        <form onSubmit={handleSubmit} className="space-y-4 text-left">
          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle size={15} className="shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#817A75] uppercase tracking-wider mb-1">
              Operator Full Name *
            </label>
            <ClayInput
              type="text"
              placeholder="e.g. Suresh Ananda Patil"
              value={formData.fullName}
              onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#817A75] uppercase tracking-wider mb-1">
              Mobile Number (10 digits) *
            </label>
            <div className="relative flex items-center">
              <span className="absolute left-3 text-xs font-bold text-[#817A75] pointer-events-none">
                +91
              </span>
              <ClayInput
                type="tel"
                placeholder="9876543210"
                value={formData.mobileNumber}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    mobileNumber: e.target.value.replace(/\D/g, '').slice(0, 10),
                  })
                }
                className="pl-12 font-mono"
                required
              />
            </div>
            <p className="text-[11px] text-[#817A75] mt-1">
              This mobile number will be used to log in via SMS OTP in the Collection App.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <ClaySelect
                label="Role Assignment *"
                value={formData.role}
                onChange={(e) => setFormData({ ...formData, role: e.target.value })}
                options={[
                  { label: 'Collection Operator (Kiosk)', value: 'COLLECTION_OPERATOR' },
                  { label: 'Supervisor', value: 'SUPERVISOR' },
                  { label: 'Center Manager', value: 'CENTER_MANAGER' },
                  { label: 'Registration Officer', value: 'REGISTRATION_OFFICER' },
                  { label: 'Accountant', value: 'ACCOUNTANT' },
                  { label: 'Inventory Manager', value: 'INVENTORY_MANAGER' },
                  { label: 'Dairy Admin (Delegated)', value: 'DAIRY_ADMIN' },
                ]}
              />
            </div>

            <div>
              <ClaySelect
                label="Assigned Center *"
                value={formData.centerId}
                onChange={(e) => setFormData({ ...formData, centerId: e.target.value })}
                options={
                  centerList.length > 0
                    ? centerList.map((c) => ({
                        label: `${c.name} (${c.code})`,
                        value: c.id,
                      }))
                    : [{ label: 'Main Collection Center', value: '' }]
                }
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#817A75] uppercase tracking-wider mb-1">
                Counter / Terminal Name
              </label>
              <ClayInput
                type="text"
                placeholder="Counter 1"
                value={formData.counterName}
                onChange={(e) => setFormData({ ...formData, counterName: e.target.value })}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#817A75] uppercase tracking-wider mb-1">
                Email Address (Optional)
              </label>
              <ClayInput
                type="email"
                placeholder="operator@dairy.org"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              />
            </div>
          </div>

          <div className="pt-3 flex items-center justify-end gap-2 border-t border-[#F1E7E0]">
            <ClayButton
              type="button"
              variant="secondary"
              onClick={() => setIsModalOpen(false)}
              disabled={createMutation.isPending}
            >
              Cancel
            </ClayButton>
            <ClayButton
              type="submit"
              variant="primary"
              disabled={
                createMutation.isPending ||
                !formData.fullName.trim() ||
                formData.mobileNumber.length !== 10
              }
            >
              {createMutation.isPending ? 'Onboarding...' : 'Confirm & Onboard'}
            </ClayButton>
          </div>
        </form>
      </ClayModal>

      {/* Granular Permission Override Modal */}
      {permModalUser && (
        <ClayModal
          isOpen={Boolean(permModalUser)}
          onClose={() => setPermModalUser(null)}
          title={`Manage Permissions: ${permModalUser.fullName}`}
          subtitle={`Role: ${permModalUser.role} • Grant or revoke individual operational capabilities with audit rationale`}
          maxWidth="lg"
        >
          <div className="space-y-4 text-left">
            {permError && <ClayAlert type="danger" message={permError} />}

            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (!selectedPermKey) {
                  setPermError('Select a permission key from catalog.')
                  return
                }
                if (permReason.trim().length < 5) {
                  setPermError('Audit reason must be at least 5 characters.')
                  return
                }
                permMutation.mutate({
                  userId: permModalUser.id,
                  permissionKey: selectedPermKey,
                  grantType: permGrantType,
                  reason: permReason.trim(),
                  expiresAt: permExpiresAt ? new Date(permExpiresAt).toISOString() : null,
                })
              }}
              className="p-3.5 bg-[#FFF5EE] border border-[#FFE9DC] rounded-xl space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <ClaySelect
                  label="Permission Capability"
                  value={selectedPermKey}
                  onChange={(e) => setSelectedPermKey(e.target.value)}
                  options={
                    permCatalog.length > 0
                      ? permCatalog.map((c) => ({
                          label: `[${c.category}] ${c.label} (${c.key})`,
                          value: c.key,
                        }))
                      : [
                          { label: 'VIEW_RATE_CHARTS', value: 'VIEW_RATE_CHARTS' },
                          { label: 'CREATE_RATE_CHART', value: 'CREATE_RATE_CHART' },
                          { label: 'EDIT_RATE_CHART', value: 'EDIT_RATE_CHART' },
                          { label: 'SUBMIT_RATE_CHART', value: 'SUBMIT_RATE_CHART' },
                          { label: 'APPROVE_RATE_CHART', value: 'APPROVE_RATE_CHART' },
                          { label: 'PUBLISH_RATE_CHART', value: 'PUBLISH_RATE_CHART' },
                        ]
                  }
                />
                <ClaySelect
                  label="Action Type"
                  value={permGrantType}
                  onChange={(e) => setPermGrantType(e.target.value as 'GRANT' | 'REVOKE')}
                  options={[
                    { label: 'GRANT Permission Override', value: 'GRANT' },
                    { label: 'REVOKE Permission Override', value: 'REVOKE' },
                  ]}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <ClayInput
                  label="Mandatory Audit Reason *"
                  placeholder="e.g. Authorized to approve seasonal rate charts"
                  value={permReason}
                  onChange={(e) => setPermReason(e.target.value)}
                  required
                />
                <ClayInput
                  label="Optional Expiry (Local Time)"
                  type="datetime-local"
                  value={permExpiresAt}
                  onChange={(e) => setPermExpiresAt(e.target.value)}
                />
              </div>

              <div className="flex justify-end">
                <ClayButton type="submit" variant="primary" size="sm" isLoading={permMutation.isPending}>
                  Apply Permission Override
                </ClayButton>
              </div>
            </form>

            {/* Effective Permissions & Active Overrides */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="p-3 bg-white border border-[#F1E7E0] rounded-xl space-y-2">
                <h4 className="font-bold text-[#211B18]">Effective Active Permissions</h4>
                <div className="flex flex-wrap gap-1 max-h-40 overflow-y-auto">
                  {(userPermDetails?.effectivePermissions || permModalUser.permissions || []).map((p) => (
                    <span
                      key={p}
                      className="text-[10px] font-mono bg-emerald-50 border border-emerald-200 text-emerald-800 px-1.5 py-0.5 rounded"
                    >
                      {p}
                    </span>
                  ))}
                </div>
              </div>

              <div className="p-3 bg-white border border-[#F1E7E0] rounded-xl space-y-2">
                <h4 className="font-bold text-[#211B18]">Staff-Specific Overrides</h4>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {((userPermDetails?.overrides || permModalUser.permissionOverrides || []) as StaffPermissionOverride[]).length === 0 ? (
                    <p className="text-[#817A75] italic">Using role default permissions only.</p>
                  ) : (
                    ((userPermDetails?.overrides || permModalUser.permissionOverrides || []) as StaffPermissionOverride[]).map((ov, idx) => (
                      <div key={idx} className="p-1.5 rounded bg-[#FCF8F5] border border-[#F1E7E0] flex justify-between items-center">
                        <div>
                          <span className="font-mono font-bold text-[10px] text-[#211B18]">{ov.permissionKey}</span>
                          {ov.reason && <p className="text-[10px] text-[#817A75]">{ov.reason}</p>}
                        </div>
                        <ClayBadge variant={ov.grantType === 'GRANT' ? 'approved' : 'rejected'}>
                          {ov.grantType}
                        </ClayBadge>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </ClayModal>
      )}

      {/* Permission Audit Log Modal */}
      {showAuditModal && (
        <ClayModal
          isOpen={showAuditModal}
          onClose={() => setShowAuditModal(false)}
          title="Staff Permission Audit Trail"
          subtitle="Immutable record of all granular permission grants and revocations"
          maxWidth="lg"
        >
          <div className="space-y-2 max-h-96 overflow-y-auto text-xs text-left">
            {isAuditLoading ? (
              <p className="text-[#817A75]">Loading permission audit entries...</p>
            ) : permAuditLogs.length === 0 ? (
              <p className="text-[#817A75]">No permission override changes recorded yet.</p>
            ) : (
              permAuditLogs.map((log) => (
                <div key={log.id} className="p-3 bg-white border border-[#F1E7E0] rounded-xl flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <ClayBadge variant={log.grant_type === 'GRANT' ? 'approved' : 'rejected'}>
                        {log.grant_type}
                      </ClayBadge>
                      <span className="font-mono font-bold text-[#211B18]">{log.permission_key}</span>
                    </div>
                    <p className="text-[#817A75] mt-1">
                      Target: <strong className="text-[#211B18]">{log.target_user_name || log.target_user_id}</strong> • By:{' '}
                      <strong className="text-[#211B18]">{log.actor_user_name || log.actor_user_id}</strong>
                    </p>
                    {log.reason && <p className="text-[#211B18] mt-0.5">Reason: {log.reason}</p>}
                  </div>
                  <span className="font-mono text-[10px] text-[#817A75] shrink-0">
                    {new Date(log.created_at).toLocaleString()}
                  </span>
                </div>
              ))
            )}
          </div>
        </ClayModal>
      )}
    </div>
  )
}
