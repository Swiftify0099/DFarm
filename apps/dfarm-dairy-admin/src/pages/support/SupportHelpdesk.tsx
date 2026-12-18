import React, { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/api'
import { useAuth } from '@/context/AuthContext'
import { resolveWebStaffDataScope } from '@/utils/permissions'
import { useTranslation } from '@/i18n/I18nContext'
import {
  ClayAlert,
  ClayBadge,
  ClayButton,
  ClayCard,
  ClayInput,
  ClayModal,
  ClaySelect,
  ClayStatCard,
} from '@/components/ui'
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clock,
  Download,
  History,
  LifeBuoy,
  Paperclip,
  PauseCircle,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  UserCheck,
  XCircle,
} from 'lucide-react'

const CATEGORY_OPTIONS = [
  { label: 'Billing & Payments', value: 'BILLING_PAYMENTS' },
  { label: 'Advances & Khata', value: 'ADVANCES_LEDGER' },
  { label: 'Annual Bonus & Incentives', value: 'BONUS_INCENTIVES' },
  { label: 'Quality / FAT-SNF Testing', value: 'QUALITY_TESTING' },
  { label: 'Collection & Hardware', value: 'COLLECTION_HARDWARE' },
  { label: 'Feed & Stock', value: 'FEED_INVENTORY' },
  { label: 'Offline Sync', value: 'SYNC_OFFLINE' },
  { label: 'Mobile App & Login', value: 'MOBILE_APP' },
  { label: 'Account Access', value: 'ACCOUNT_ACCESS' },
  { label: 'General Inquiry', value: 'GENERAL' },
]

const SUBCATEGORY_MAP: Record<string, string[]> = {
  BILLING_PAYMENTS: ['RATE_CALCULATION', 'BILL_DEDUCTION', 'BANK_PAYOUT_DELAY', 'STATEMENT_MISMATCH'],
  ADVANCES_LEDGER: ['ADVANCE_REQUEST', 'RECOVERY_SCHEDULE', 'LEDGER_DISCREPANCY'],
  BONUS_INCENTIVES: ['ELIGIBILITY_CRITERIA', 'PAYOUT_MISSING', 'FORMULA_QUERY'],
  QUALITY_TESTING: ['FAT_READING', 'SNF_READING', 'SAMPLE_DISPUTE'],
  COLLECTION_HARDWARE: ['ANALYZER_CALIBRATION', 'WEIGH_SCALE', 'PRINTER_RECEIPT'],
  FEED_INVENTORY: ['FEED_STOCK_ORDER', 'FEED_RETURN'],
  SYNC_OFFLINE: ['OFFLINE_POUR_SYNC', 'KIOSK_SESSION_LOCK'],
  MOBILE_APP: ['OTP_LOGIN', 'DEVICE_SLOT_LIMIT', 'BIOMETRIC_FACE'],
  ACCOUNT_ACCESS: ['ROLE_PERMISSION', 'CENTER_ASSIGNMENT'],
  GENERAL: ['OTHER_SUPPORT'],
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result || '')
      const comma = result.indexOf(',')
      resolve(comma >= 0 ? result.slice(comma + 1) : result)
    }
    reader.onerror = () => reject(new Error(`Unable to read ${file.name}`))
    reader.readAsDataURL(file)
  })
}

export const SupportHelpdesk: React.FC = () => {
  const queryClient = useQueryClient()
  const { user, isFarmer, dataScope, hasPermission } = useAuth()
  const { lang } = useTranslation()
  const scope = useMemo(() => dataScope ?? resolveWebStaffDataScope(user), [dataScope, user])
  const canManage = !isFarmer && (hasPermission('helpdesk:manage' as any) || hasPermission('MANAGE_STAFF' as any))
  const canViewStaff = !isFarmer && (hasPermission('dairy:read_staff' as any) || hasPermission('dairy:manage_staff' as any) || hasPermission('MANAGE_STAFF' as any))
  const isDairyAdminOrOwner =
    !isFarmer &&
    ['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'CENTER_MANAGER'].includes(
      String(user?.role || '').toUpperCase()
    )

  const [tab, setTab] = useState<'TICKETS' | 'FAQ' | 'SLA'>('TICKETS')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detailTab, setDetailTab] = useState<'CONVERSATION' | 'HISTORY'>('CONVERSATION')
  const [notice, setNotice] = useState<{ type: 'success' | 'danger'; message: string } | null>(null)

  // Staff Inbox Filters
  const [inboxQuickFilter, setInboxQuickFilter] = useState<'ALL' | 'ASSIGNED_TO_ME' | 'UNASSIGNED' | 'ESCALATED' | 'SLA_BREACHED'>('ALL')
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [categoryFilter, setCategoryFilter] = useState('ALL')
  const [priorityFilter, setPriorityFilter] = useState('ALL')
  const [centerFilter, setCenterFilter] = useState('ALL')
  const [searchText, setSearchText] = useState('')

  // Create Ticket Modal
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [category, setCategory] = useState('BILLING_PAYMENTS')
  const [subcategory, setSubcategory] = useState('RATE_CALCULATION')
  const [priority, setPriority] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'>('MEDIUM')
  const [subject, setSubject] = useState('')
  const [desc, setDesc] = useState('')
  const [pendingFiles, setPendingFiles] = useState<File[]>([])

  // Reply & Attachment Upload
  const [replyText, setReplyText] = useState('')
  const [isInternal, setIsInternal] = useState(false)
  const [replyUploadInternal, setReplyUploadInternal] = useState(false)

  // Action Modals (Escalate / Reject / Reopen / KB / SLA Edit)
  const [actionModal, setActionModal] = useState<null | 'ESCALATE' | 'REJECT' | 'RESOLVE' | 'REOPEN'>(null)
  const [actionReason, setActionReason] = useState('')
  const [escalationTarget, setEscalationTarget] = useState<'INTERNAL' | 'PLATFORM'>('INTERNAL')

  const [showKbModal, setShowKbModal] = useState(false)
  const [kbCategory, setKbCategory] = useState('BILLING_PAYMENTS')
  const [kbTitle, setKbTitle] = useState('')
  const [kbBody, setKbBody] = useState('')
  const [kbSearch, setKbSearch] = useState('')

  const [slaEdit, setSlaEdit] = useState<{
    priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'
    firstResponseMinutes: string
    resolutionMinutes: string
    escalationMinutes: string
    pauseOnWaitingCustomer: boolean
  } | null>(null)

  const effectiveCenterFilter = useMemo(() => {
    if (isFarmer || scope.isOrganizationWide) return centerFilter
    if (centerFilter !== 'ALL' && scope.assignedCenterIds.includes(centerFilter)) return centerFilter
    return scope.effectiveCenterId || scope.assignedCenterIds[0] || ''
  }, [centerFilter, isFarmer, scope.assignedCenterIds, scope.effectiveCenterId, scope.isOrganizationWide])

  const { data: tickets = [], isFetching: ticketsLoading } = useQuery({
    queryKey: [
      'supportTickets',
      inboxQuickFilter,
      statusFilter,
      categoryFilter,
      priorityFilter,
      effectiveCenterFilter,
      searchText,
    ],
    queryFn: () =>
      api.support.listTickets({
        status: statusFilter,
        category: categoryFilter,
        priority: priorityFilter,
        centerId: effectiveCenterFilter || 'ALL',
        assignedToMe: inboxQuickFilter === 'ASSIGNED_TO_ME',
        unassigned: inboxQuickFilter === 'UNASSIGNED',
        escalated: inboxQuickFilter === 'ESCALATED',
        slaBreached: inboxQuickFilter === 'SLA_BREACHED',
        search: searchText.trim() || undefined,
      }),
  })

  const { data: centers = [] } = useQuery({
    queryKey: ['dairyCentersForSupport'],
    queryFn: () => api.staff.getCenters(),
    enabled: !isFarmer,
  })

  const { data: staffMembers = [] } = useQuery({
    queryKey: ['staffListForSupport'],
    queryFn: () => api.staff.getAll(),
    enabled: !isFarmer && canManage && canViewStaff,
  })

  const { data: kbArticles = [] } = useQuery({
    queryKey: ['supportKb', kbSearch],
    queryFn: () => api.support.listKb({ search: kbSearch.trim() || undefined }),
  })

  const { data: detail } = useQuery({
    queryKey: ['supportTicketDetail', selectedId],
    queryFn: () => api.support.getTicketDetail(selectedId!),
    enabled: Boolean(selectedId),
  })

  const { data: analytics } = useQuery({
    queryKey: ['supportAnalytics', effectiveCenterFilter],
    queryFn: () => api.support.getAnalytics({ centerId: effectiveCenterFilter || 'ALL' }),
    enabled: !isFarmer,
  })

  const { data: slaConfigs = [] } = useQuery({
    queryKey: ['supportSla'],
    queryFn: () => api.support.getSla(),
    enabled: !isFarmer,
  })

  const refreshSupport = () => {
    queryClient.invalidateQueries({ queryKey: ['supportTickets'] })
    queryClient.invalidateQueries({ queryKey: ['supportTicketDetail'] })
    queryClient.invalidateQueries({ queryKey: ['supportAnalytics'] })
  }

  const createMutation = useMutation({
    mutationFn: async () => {
      const created = await api.support.createTicket({
        category,
        subcategory,
        priority,
        subject: subject.trim(),
        description: desc.trim(),
        attachmentNames: pendingFiles.map((f) => f.name),
      })
      for (const file of pendingFiles) {
        const contentBase64 = await fileToBase64(file)
        await api.support.uploadAttachment(created.id, {
          filename: file.name,
          mimeType: file.type || 'application/octet-stream',
          contentBase64,
          isInternalOnly: false,
        })
      }
      return created
    },
    onSuccess: (tkt) => {
      refreshSupport()
      setShowCreateModal(false)
      setSelectedId(tkt?.id || null)
      setSubject('')
      setDesc('')
      setPendingFiles([])
      setNotice({ type: 'success', message: `Ticket ${tkt?.ticketNumber || ''} created and routed cleanly.` })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Ticket creation failed.' }),
  })

  const replyMutation = useMutation({
    mutationFn: () =>
      api.support.addComment(selectedId!, {
        message: replyText.trim(),
        isInternalNote: isFarmer ? false : isInternal,
        visibilityScope: isFarmer ? 'PUBLIC' : isInternal ? 'INTERNAL_DAIRY' : 'PUBLIC',
      }),
    onSuccess: () => {
      refreshSupport()
      setReplyText('')
      setIsInternal(false)
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Failed to send reply.' }),
  })

  const attachMutation = useMutation({
    mutationFn: async (file: File) => {
      const contentBase64 = await fileToBase64(file)
      return api.support.uploadAttachment(selectedId!, {
        filename: file.name,
        mimeType: file.type || 'application/octet-stream',
        contentBase64,
        isInternalOnly: !isFarmer && replyUploadInternal,
      })
    },
    onSuccess: (att) => {
      refreshSupport()
      setNotice({ type: 'success', message: `Uploaded validated attachment ${att.originalFilename}.` })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Attachment upload rejected.' }),
  })

  const workflowMutation = useMutation({
    mutationFn: async (payload: any) => {
      if (!selectedId) return null
      if (payload.__mode === 'REOPEN') return api.support.reopenTicket(selectedId, payload.reason)
      if (payload.__mode === 'CLOSE') return api.support.closeTicket(selectedId, payload.reason)
      return api.support.updateWorkflow(selectedId, payload)
    },
    onSuccess: () => {
      refreshSupport()
      setActionModal(null)
      setActionReason('')
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Workflow action failed.' }),
  })

  const createKbMutation = useMutation({
    mutationFn: () =>
      api.support.createKb({
        category: kbCategory,
        title: kbTitle.trim(),
        body: kbBody.trim(),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['supportKb'] })
      setShowKbModal(false)
      setKbTitle('')
      setKbBody('')
      setNotice({ type: 'success', message: 'Knowledge base article published.' })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Failed to publish KB article.' }),
  })

  const slaSaveMutation = useMutation({
    mutationFn: () => {
      if (!slaEdit) throw new Error('No SLA target selected')
      return api.support.updateSla({
        priority: slaEdit.priority,
        firstResponseMinutes: Number(slaEdit.firstResponseMinutes),
        resolutionMinutes: Number(slaEdit.resolutionMinutes),
        escalationMinutes: Number(slaEdit.escalationMinutes),
        pauseOnWaitingCustomer: slaEdit.pauseOnWaitingCustomer,
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['supportSla'] })
      setSlaEdit(null)
      setNotice({ type: 'success', message: 'SLA policy target saved.' })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Failed to update SLA policy.' }),
  })

  const evaluateSlaMutation = useMutation({
    mutationFn: () => api.support.evaluateSla(),
    onSuccess: (res) => {
      refreshSupport()
      setNotice({
        type: 'success',
        message: `SLA scan completed (${res.warningsRecorded} warning(s), ${res.breachesRecorded} breach(es) logged).`,
      })
    },
  })

  const activeTicket = detail?.ticket
  const subcategoryOptions = useMemo(
    () => (SUBCATEGORY_MAP[category] || ['GENERAL_ISSUE']).map((s) => ({ label: s.replace(/_/g, ' '), value: s })),
    [category]
  )

  return (
    <div className="space-y-6 text-left">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-[#211B18] tracking-tight flex items-center gap-2">
            <LifeBuoy className="text-[#FF6A00]" />
            {isFarmer ? 'Farmer Help & Support Portal' : 'Dairy Support Inbox & Helpdesk'}
          </h1>
          <p className="text-xs text-[#817A75] mt-1">
            {isFarmer
              ? 'Create tickets, upload photos/receipts, track latest responses, confirm closure, or reopen issues.'
              : 'Tenant-scoped dairy ticket inbox with SLA pause/resume tracking, center isolation, internal notes & platform escalation routing.'}
          </p>
        </div>
        <ClayButton variant="primary" size="sm" onClick={() => setShowCreateModal(true)} leftIcon={<PlusCircle size={15} />}>
          Raise Support Ticket
        </ClayButton>
      </div>

      {notice && <ClayAlert type={notice.type} message={notice.message} />}

      {!isFarmer && analytics && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <ClayStatCard
            title="Active / Open Queue"
            value={analytics.openCount}
            subtitle={`Waiting customer: ${analytics.waitingForCustomerCount ?? 0}`}
          />
          <ClayStatCard
            title="Escalated / Platform"
            value={analytics.escalatedCount}
            subtitle={`Platform routed: ${analytics.platformEscalatedCount ?? 0}`}
          />
          <ClayStatCard
            title="Resolved / Closed"
            value={analytics.resolvedCount}
            subtitle={`Avg Resp: ${analytics.avgFirstResponseMinutes ?? 0}m • Res: ${analytics.avgResolutionMinutes ?? 0}m`}
          />
          <ClayStatCard
            title="SLA Breaches"
            value={analytics.slaBreachedCount}
            subtitle={`Resp: ${analytics.responseBreachedCount ?? 0} • Resol: ${analytics.resolutionBreachedCount ?? 0}`}
          />
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <ClayButton size="sm" variant={tab === 'TICKETS' ? 'primary' : 'ghost'} onClick={() => setTab('TICKETS')}>
          {isFarmer ? `My Tickets (${tickets.length})` : `Support Inbox (${tickets.length})`}
        </ClayButton>
        <ClayButton size="sm" variant={tab === 'FAQ' ? 'primary' : 'ghost'} onClick={() => setTab('FAQ')} leftIcon={<BookOpen size={14} />}>
          Knowledge Base &amp; FAQ ({kbArticles.length})
        </ClayButton>
        {!isFarmer && (
          <ClayButton size="sm" variant={tab === 'SLA' ? 'primary' : 'ghost'} onClick={() => setTab('SLA')} leftIcon={<Clock size={14} />}>
            SLA Policies &amp; Reports
          </ClayButton>
        )}
      </div>

      {tab === 'TICKETS' && (
        <div className="space-y-4">
          {/* Inbox Filters Bar */}
          <ClayCard className="p-3 space-y-3">
            {!isFarmer && (
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['ALL', 'All Inbox'],
                    ['ASSIGNED_TO_ME', 'Assigned to Me'],
                    ['UNASSIGNED', 'Unassigned'],
                    ['ESCALATED', 'Escalated'],
                    ['SLA_BREACHED', 'SLA Breached'],
                  ] as const
                ).map(([key, label]) => (
                  <ClayButton
                    key={key}
                    size="sm"
                    variant={inboxQuickFilter === key ? 'primary' : 'ghost'}
                    onClick={() => setInboxQuickFilter(key)}
                  >
                    {label}
                  </ClayButton>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              <ClayInput placeholder="Search ticket # or subject..." value={searchText} onChange={(e) => setSearchText(e.target.value)} />
              <ClaySelect
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                options={[
                  { label: 'All Statuses', value: 'ALL' },
                  { label: 'Open', value: 'OPEN' },
                  { label: 'In Progress', value: 'IN_PROGRESS' },
                  { label: 'Waiting for Customer', value: 'WAITING_FOR_CUSTOMER' },
                  { label: 'Escalated', value: 'ESCALATED' },
                  { label: 'Resolved', value: 'RESOLVED' },
                  { label: 'Rejected / Duplicate', value: 'REJECTED' },
                  { label: 'Closed', value: 'CLOSED' },
                ]}
              />
              <ClaySelect
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                options={[{ label: 'All Categories', value: 'ALL' }, ...CATEGORY_OPTIONS]}
              />
              <ClaySelect
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                options={[
                  { label: 'All Priorities', value: 'ALL' },
                  { label: 'Critical', value: 'CRITICAL' },
                  { label: 'High', value: 'HIGH' },
                  { label: 'Medium', value: 'MEDIUM' },
                  { label: 'Low', value: 'LOW' },
                ]}
              />
              {!isFarmer && (
                <ClaySelect
                  value={effectiveCenterFilter}
                  disabled={!scope.isOrganizationWide && scope.assignedCenterIds.length <= 1}
                  onChange={(e) => setCenterFilter(e.target.value)}
                  options={
                    scope.isOrganizationWide
                      ? [
                          { label: 'All Authorized Centers', value: 'ALL' },
                          ...centers.map((c: any) => ({ label: `${c.name} (${c.code})`, value: c.id })),
                        ]
                      : centers
                          .filter((c: any) => scope.assignedCenterIds.includes(c.id))
                          .map((c: any) => ({ label: `${c.name} (${c.code})`, value: c.id }))
                  }
                />
              )}
            </div>
          </ClayCard>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Ticket List */}
            <ClayCard className="p-4 space-y-2 max-h-[680px] overflow-y-auto">
              <div className="flex items-center justify-between mb-1">
                <h3 className="font-bold text-sm">Tickets</h3>
                {ticketsLoading && <RefreshCw size={13} className="animate-spin text-[#817A75]" />}
              </div>
              {tickets.length === 0 ? (
                <p className="text-xs text-[#817A75] py-6 text-center">No support tickets match the selected filters.</p>
              ) : (
                tickets.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(t.id)
                      setDetailTab('CONVERSATION')
                    }}
                    className={`w-full text-left p-3 rounded-xl border cursor-pointer transition-colors ${
                      selectedId === t.id ? 'border-[#FF6A00] bg-[#FFF5EE]' : 'border-[#F1E7E0] hover:bg-[#FCF8F5]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono text-[11px] font-bold">{t.ticketNumber}</span>
                      <ClayBadge
                        variant={
                          t.status === 'RESOLVED' || t.status === 'CLOSED'
                            ? 'approved'
                            : t.status === 'ESCALATED' || t.status === 'REJECTED' || t.slaBreachedFlag
                            ? 'rejected'
                            : 'warning'
                        }
                      >
                        {t.status}
                      </ClayBadge>
                    </div>
                    <p className="font-bold text-xs text-[#211B18] mt-1">{t.subject}</p>
                    <p className="text-[10px] text-[#817A75] mt-0.5">
                      {t.category} • {t.priority}
                      {t.centerName ? ` • ${t.centerName}` : ''}
                    </p>
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {t.slaPausedAt && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 font-bold">SLA PAUSED</span>
                      )}
                      {t.slaBreachedFlag && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-red-100 text-red-700 font-bold">SLA BREACHED</span>
                      )}
                      {t.escalationTarget === 'PLATFORM' && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 font-bold">
                          PLATFORM QUEUE ({t.platformQueueStatus || 'PENDING'})
                        </span>
                      )}
                    </div>
                  </button>
                ))
              )}
            </ClayCard>

            {/* Ticket Detail & Conversation */}
            <ClayCard className="p-4 lg:col-span-2 space-y-4">
              {!activeTicket || !detail ? (
                <div className="py-16 text-center text-xs text-[#817A75]">
                  Select a ticket from the list to inspect details, conversation, attachments, SLA status, and history.
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap justify-between gap-3 pb-3 border-b border-[#F1E7E0]">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-black text-[#FF6A00]">{activeTicket.ticketNumber}</span>
                        <ClayBadge variant={activeTicket.status === 'RESOLVED' || activeTicket.status === 'CLOSED' ? 'approved' : activeTicket.status === 'ESCALATED' || activeTicket.status === 'REJECTED' ? 'rejected' : 'warning'}>
                          {activeTicket.status}
                        </ClayBadge>
                        {activeTicket.slaPausedAt && (
                          <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-sky-800 font-bold">
                            <PauseCircle size={11} /> SLA Paused
                          </span>
                        )}
                        {activeTicket.slaBreachedFlag && (
                          <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-red-50 border border-red-200 text-red-700 font-bold">
                            <AlertTriangle size={11} /> SLA Breached
                          </span>
                        )}
                      </div>
                      <h3 className="font-black text-base text-[#211B18] mt-1">{activeTicket.subject}</h3>
                      <p className="text-xs text-[#817A75]">
                        By {activeTicket.requesterName} ({activeTicket.requesterRoleSnapshot || activeTicket.requesterActorType})
                        {activeTicket.centerName ? ` • ${activeTicket.centerName}` : ''} • Assignee:{' '}
                        <strong>{activeTicket.assignedToName || 'Unassigned'}</strong> • Reopens: {activeTicket.reopenCount || 0}
                      </p>
                      {activeTicket.slaResolutionDueAt && (
                        <p className="text-[11px] text-[#817A75] mt-0.5 font-mono">
                          Resp Due: {activeTicket.firstRespondedAt ? `Done (${new Date(activeTicket.firstRespondedAt).toLocaleString()})` : new Date(activeTicket.slaResponseDueAt!).toLocaleString()}
                          {' • '}Resolution Due: {new Date(activeTicket.slaResolutionDueAt).toLocaleString()}
                          {Number(activeTicket.slaTotalPausedSeconds || 0) > 0 ? ` (Paused +${Math.round(Number(activeTicket.slaTotalPausedSeconds) / 60)}m)` : ''}
                        </p>
                      )}
                    </div>

                    {/* Role-Authorized Workflow Action Buttons */}
                    <div className="flex flex-wrap gap-1.5 items-start">
                      {!isFarmer && canManage && (
                        <>
                          {activeTicket.assignedToUserId !== user?.id && !['CLOSED', 'REJECTED'].includes(activeTicket.status) && (
                            <ClayButton
                              size="sm"
                              variant="secondary"
                              onClick={() => workflowMutation.mutate({ assignedToUserId: user?.id, assignedToName: user?.fullName })}
                              leftIcon={<UserCheck size={13} />}
                            >
                              Assign to Me
                            </ClayButton>
                          )}
                          {['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ESCALATED'].includes(activeTicket.status) && (
                            <ClayButton
                              size="sm"
                              variant="secondary"
                              onClick={() => workflowMutation.mutate({ status: 'WAITING_FOR_CUSTOMER' })}
                              leftIcon={<PauseCircle size={13} />}
                            >
                              Wait Customer
                            </ClayButton>
                          )}
                          {activeTicket.status === 'WAITING_FOR_CUSTOMER' && (
                            <ClayButton
                              size="sm"
                              variant="secondary"
                              onClick={() => workflowMutation.mutate({ status: 'IN_PROGRESS' })}
                            >
                              Resume Work
                            </ClayButton>
                          )}
                          {!['RESOLVED', 'CLOSED', 'REJECTED'].includes(activeTicket.status) && (
                            <>
                              <ClayButton
                                size="sm"
                                variant="secondary"
                                onClick={() => {
                                  setEscalationTarget(isDairyAdminOrOwner ? 'PLATFORM' : 'INTERNAL')
                                  setActionModal('ESCALATE')
                                }}
                                leftIcon={<ShieldAlert size={13} />}
                              >
                                Escalate
                              </ClayButton>
                              <ClayButton size="sm" variant="primary" onClick={() => setActionModal('RESOLVE')} leftIcon={<CheckCircle2 size={13} />}>
                                Resolve
                              </ClayButton>
                              <ClayButton size="sm" variant="ghost" onClick={() => setActionModal('REJECT')} leftIcon={<XCircle size={13} className="text-red-600" />}>
                                <span className="text-red-600">Reject</span>
                              </ClayButton>
                            </>
                          )}
                          {activeTicket.status === 'RESOLVED' && (
                            <ClayButton
                              size="sm"
                              variant="primary"
                              onClick={() => workflowMutation.mutate({ __mode: 'CLOSE', reason: 'Staff confirmed final closure' })}
                            >
                              Close Ticket
                            </ClayButton>
                          )}
                          {['RESOLVED', 'CLOSED', 'REJECTED'].includes(activeTicket.status) && (
                            <ClayButton size="sm" variant="secondary" onClick={() => setActionModal('REOPEN')} leftIcon={<RotateCcw size={13} />}>
                              Reopen
                            </ClayButton>
                          )}
                        </>
                      )}

                      {isFarmer && (
                        <>
                          {['RESOLVED', 'OPEN', 'WAITING_FOR_CUSTOMER'].includes(activeTicket.status) && (
                            <ClayButton
                              size="sm"
                              variant="primary"
                              onClick={() => workflowMutation.mutate({ __mode: 'CLOSE', reason: 'Farmer confirmed resolution' })}
                              leftIcon={<CheckCircle2 size={13} />}
                            >
                              Confirm &amp; Close
                            </ClayButton>
                          )}
                          {['RESOLVED', 'CLOSED'].includes(activeTicket.status) && (
                            <ClayButton size="sm" variant="secondary" onClick={() => setActionModal('REOPEN')} leftIcon={<RotateCcw size={13} />}>
                              Reopen Issue
                            </ClayButton>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {/* Staff Priority / Assignment Selectors */}
                  {!isFarmer && canManage && !['CLOSED', 'REJECTED'].includes(activeTicket.status) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-2.5 rounded-xl bg-[#FCF8F5] border border-[#F1E7E0]">
                      <ClaySelect
                        label="Assigned Staff"
                        value={activeTicket.assignedToUserId || ''}
                        onChange={(e) => {
                          const staffId = e.target.value
                          if (!staffId) return
                          const st = staffMembers.find((m: any) => m.id === staffId)
                          workflowMutation.mutate({
                            assignedToUserId: staffId,
                            assignedToName: st?.fullName || undefined,
                          })
                        }}
                        options={[
                          { label: '— Unassigned —', value: '' },
                          ...staffMembers
                            .filter((m: any) => String(m.status || 'ACTIVE').toUpperCase() === 'ACTIVE')
                            .map((m: any) => ({ label: `${m.fullName} (${m.role})`, value: m.id })),
                        ]}
                      />
                      <ClaySelect
                        label="Priority"
                        value={activeTicket.priority}
                        onChange={(e) => workflowMutation.mutate({ priority: e.target.value })}
                        options={[
                          { label: 'Low', value: 'LOW' },
                          { label: 'Medium', value: 'MEDIUM' },
                          { label: 'High', value: 'HIGH' },
                          { label: 'Critical', value: 'CRITICAL' },
                        ]}
                      />
                    </div>
                  )}

                  {/* Description & Validated Attachments */}
                  <div className="p-3 bg-[#FCF8F5] rounded-xl border border-[#F1E7E0] text-xs space-y-2">
                    <p className="leading-relaxed">{activeTicket.description}</p>
                    {activeTicket.resolutionSummary && (
                      <p className="text-emerald-800 font-semibold">Resolution: {activeTicket.resolutionSummary}</p>
                    )}
                    {activeTicket.rejectionReason && (
                      <p className="text-red-700 font-semibold">Rejection Reason: {activeTicket.rejectionReason}</p>
                    )}
                    {detail.attachments && detail.attachments.length > 0 && (
                      <div className="pt-2 border-t border-[#F1E7E0] space-y-1">
                        <p className="font-bold text-[11px] text-[#211B18] flex items-center gap-1">
                          <Paperclip size={12} /> Attachments ({detail.attachments.length})
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {detail.attachments.map((att: any) => (
                            <ClayButton
                              key={att.id}
                              size="sm"
                              variant="ghost"
                              leftIcon={<Download size={12} />}
                              onClick={() => api.support.downloadAttachment(activeTicket.id, att.id, att.originalFilename)}
                            >
                              {att.originalFilename} ({Math.max(1, Math.round(att.byteSize / 1024))} KB)
                              {att.isInternalOnly ? ' [INTERNAL]' : ''}
                            </ClayButton>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Conversation vs History Tabs */}
                  <div className="flex gap-2">
                    <ClayButton size="sm" variant={detailTab === 'CONVERSATION' ? 'primary' : 'ghost'} onClick={() => setDetailTab('CONVERSATION')}>
                      Conversation ({detail.comments.length})
                    </ClayButton>
                    <ClayButton size="sm" variant={detailTab === 'HISTORY' ? 'primary' : 'ghost'} onClick={() => setDetailTab('HISTORY')} leftIcon={<History size={13} />}>
                      Immutable Audit History ({detail.history?.length || 0})
                    </ClayButton>
                  </div>

                  {detailTab === 'CONVERSATION' && (
                    <>
                      <div className="space-y-2 max-h-64 overflow-y-auto">
                        {detail.comments.length === 0 ? (
                          <p className="text-xs text-[#817A75]">No messages posted yet.</p>
                        ) : (
                          detail.comments.map((c: any) => (
                            <div
                              key={c.id}
                              className={`p-3 rounded-xl border text-xs ${
                                c.isInternalNote
                                  ? 'bg-amber-50 border-amber-200'
                                  : c.senderActorType === 'PLATFORM_SUPPORT'
                                  ? 'bg-purple-50 border-purple-200'
                                  : 'bg-white border-[#F1E7E0]'
                              }`}
                            >
                              <div className="flex justify-between gap-2">
                                <span className="font-bold">
                                  {c.authorName} ({c.authorRole})
                                  {c.isInternalNote ? ` • ${c.visibilityScope || 'INTERNAL NOTE'}` : ''}
                                  {c.senderActorType === 'PLATFORM_SUPPORT' ? ' • PLATFORM SUPPORT' : ''}
                                </span>
                                <span className="text-[10px] text-[#817A75]">{new Date(c.createdAt).toLocaleString()}</span>
                              </div>
                              <p className="mt-1 whitespace-pre-wrap">{c.message}</p>
                            </div>
                          ))
                        )}
                      </div>

                      {!['CLOSED', 'REJECTED'].includes(activeTicket.status) && (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault()
                            if (replyText.trim()) replyMutation.mutate()
                          }}
                          className="space-y-2 pt-2 border-t border-[#F1E7E0]"
                        >
                          <ClayInput placeholder="Write response message..." value={replyText} onChange={(e) => setReplyText(e.target.value)} required />
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-3">
                              {canManage && !isFarmer && (
                                <label className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                                  <input type="checkbox" checked={isInternal} onChange={(e) => setIsInternal(e.target.checked)} />
                                  <span>Internal Dairy Note (hidden from farmer)</span>
                                </label>
                              )}
                              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FF6A00] cursor-pointer">
                                <Paperclip size={13} />
                                <span>{attachMutation.isPending ? 'Uploading...' : 'Attach File'}</span>
                                <input
                                  type="file"
                                  className="hidden"
                                  accept=".jpg,.jpeg,.png,.webp,.pdf,.txt,.csv,.json"
                                  onChange={(e) => {
                                    const file = e.target.files?.[0]
                                    if (file) attachMutation.mutate(file)
                                    e.target.value = ''
                                  }}
                                />
                              </label>
                              {!isFarmer && (
                                <label className="flex items-center gap-1 text-[11px] text-[#817A75] cursor-pointer">
                                  <input type="checkbox" checked={replyUploadInternal} onChange={(e) => setReplyUploadInternal(e.target.checked)} />
                                  <span>Internal attachment</span>
                                </label>
                              )}
                            </div>
                            <ClayButton size="sm" variant="primary" type="submit" isLoading={replyMutation.isPending} leftIcon={<Send size={13} />}>
                              Send Reply
                            </ClayButton>
                          </div>
                        </form>
                      )}
                    </>
                  )}

                  {detailTab === 'HISTORY' && (
                    <div className="space-y-2 max-h-72 overflow-y-auto">
                      {(detail.history || []).map((h: any) => (
                        <div key={h.id} className="p-2.5 rounded-xl bg-[#FCF8F5] border border-[#F1E7E0] text-xs flex justify-between gap-2">
                          <div>
                            <span className="font-bold text-[#211B18]">{h.eventType}</span>
                            {h.fromStatus || h.toStatus ? (
                              <span className="ml-2 font-mono text-[11px] text-[#FF6A00]">
                                {h.fromStatus || '—'} → {h.toStatus || '—'}
                              </span>
                            ) : null}
                            <p className="text-[11px] text-[#817A75] mt-0.5">
                              By {h.actorName} ({h.actorRole}) {h.reason ? `• ${h.reason}` : ''}
                            </p>
                          </div>
                          <span className="text-[10px] text-[#817A75] shrink-0">{new Date(h.createdAt).toLocaleString()}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </ClayCard>
          </div>
        </div>
      )}

      {tab === 'FAQ' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="w-full sm:w-80">
              <ClayInput placeholder="Search knowledge base..." value={kbSearch} onChange={(e) => setKbSearch(e.target.value)} />
            </div>
            {canManage && !isFarmer && (
              <ClayButton size="sm" variant="primary" onClick={() => setShowKbModal(true)} leftIcon={<PlusCircle size={14} />}>
                Publish KB Article
              </ClayButton>
            )}
          </div>
          <div className="space-y-3">
            {kbArticles.map((art) => (
              <ClayCard key={art.id} className="p-4">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="font-bold text-sm text-[#211B18]">{lang === 'mr' ? art.titleMr || art.title : art.title}</h4>
                  <ClayBadge variant="neutral">{art.category}</ClayBadge>
                </div>
                <p className="text-xs text-[#817A75] mt-2 leading-relaxed">{lang === 'mr' ? art.bodyMr || art.body : art.body}</p>
              </ClayCard>
            ))}
          </div>
        </div>
      )}

      {tab === 'SLA' && !isFarmer && (
        <div className="space-y-4">
          <ClayCard className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-bold text-sm">Configured Dairy Response &amp; Resolution SLA Targets</h3>
                <p className="text-xs text-[#817A75]">Automatically pauses SLA clock when status is WAITING_FOR_CUSTOMER.</p>
              </div>
              {canManage && (
                <ClayButton size="sm" variant="secondary" isLoading={evaluateSlaMutation.isPending} onClick={() => evaluateSlaMutation.mutate()} leftIcon={<Clock size={14} />}>
                  Scan SLA Breaches Now
                </ClayButton>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {slaConfigs.map((s: any) => (
                <div key={s.priority} className="p-3 rounded-xl border border-[#F1E7E0] bg-[#FCF8F5] text-xs space-y-1">
                  <div className="flex justify-between items-center">
                    <span className="font-black text-[#FF6A00]">{s.priority}</span>
                    {canManage && (
                      <button
                        type="button"
                        className="text-[11px] font-bold text-[#FF6A00] underline cursor-pointer"
                        onClick={() =>
                          setSlaEdit({
                            priority: s.priority,
                            firstResponseMinutes: String(s.firstResponseMinutes),
                            resolutionMinutes: String(s.resolutionMinutes),
                            escalationMinutes: String(s.escalationMinutes),
                            pauseOnWaitingCustomer: s.pauseOnWaitingCustomer !== false,
                          })
                        }
                      >
                        Edit
                      </button>
                    )}
                  </div>
                  <p>First Response: <strong>{s.firstResponseMinutes} min</strong></p>
                  <p>Resolution Target: <strong>{s.resolutionMinutes} min</strong></p>
                  <p>Auto-Escalate: <strong>{s.escalationMinutes} min</strong></p>
                  <p className="text-[10px] text-[#817A75]">Pause on Customer Wait: {s.pauseOnWaitingCustomer !== false ? 'Yes' : 'No'}</p>
                </div>
              ))}
            </div>
          </ClayCard>

          {analytics && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <ClayCard className="p-4 space-y-2 text-xs">
                <h3 className="font-bold text-sm">Center-Wise Ticket Volume</h3>
                {(analytics.byCenter || []).map((c: any) => (
                  <div key={c.centerId || c.centerName} className="flex justify-between p-2 rounded-lg bg-[#FCF8F5] border border-[#F1E7E0]">
                    <span className="font-semibold">{c.centerName}</span>
                    <span>Total: <strong>{c.count}</strong> • Breached: <strong className="text-red-700">{c.breachedCount}</strong></span>
                  </div>
                ))}
              </ClayCard>
              <ClayCard className="p-4 space-y-2 text-xs">
                <h3 className="font-bold text-sm">Category &amp; Recent SLA Breach Events</h3>
                {(analytics.byCategory || []).map((c: any) => (
                  <div key={c.category} className="flex justify-between p-2 rounded-lg bg-[#FCF8F5] border border-[#F1E7E0]">
                    <span className="font-semibold">{c.category}</span>
                    <strong>{c.count}</strong>
                  </div>
                ))}
              </ClayCard>
            </div>
          )}
        </div>
      )}

      {/* Create Ticket Modal */}
      <ClayModal isOpen={showCreateModal} onClose={() => setShowCreateModal(false)} title="Raise Dairy Support Ticket">
        <form onSubmit={(e) => { e.preventDefault(); createMutation.mutate() }} className="space-y-3 text-left">
          <div className="grid grid-cols-2 gap-2">
            <ClaySelect
              label="Category"
              value={category}
              onChange={(e) => {
                const next = e.target.value
                setCategory(next)
                setSubcategory((SUBCATEGORY_MAP[next] || ['OTHER'])[0])
              }}
              options={CATEGORY_OPTIONS}
            />
            <ClaySelect label="Issue Subcategory" value={subcategory} onChange={(e) => setSubcategory(e.target.value)} options={subcategoryOptions} />
          </div>
          <ClaySelect
            label="Priority"
            value={priority}
            onChange={(e) => setPriority(e.target.value as any)}
            options={[
              { label: 'Low', value: 'LOW' },
              { label: 'Medium', value: 'MEDIUM' },
              { label: 'High', value: 'HIGH' },
              { label: 'Critical', value: 'CRITICAL' },
            ]}
          />
          <ClayInput label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} required />
          <ClayInput label="Description" value={desc} onChange={(e) => setDesc(e.target.value)} required />
          <div className="text-xs">
            <label className="font-bold block mb-1 text-[#211B18]">Attach Evidence / Photos / PDFs (max 10MB each)</label>
            <input
              type="file"
              multiple
              accept=".jpg,.jpeg,.png,.webp,.pdf,.txt,.csv,.json"
              onChange={(e) => setPendingFiles(Array.from(e.target.files || []))}
              className="block w-full text-xs text-[#817A75]"
            />
            {pendingFiles.length > 0 && (
              <p className="text-[11px] text-emerald-700 mt-1">{pendingFiles.map((f) => f.name).join(', ')}</p>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <ClayButton variant="ghost" type="button" onClick={() => setShowCreateModal(false)}>Cancel</ClayButton>
            <ClayButton variant="primary" type="submit" isLoading={createMutation.isPending}>Submit Ticket</ClayButton>
          </div>
        </form>
      </ClayModal>

      {/* Workflow Reason Modal (Escalate / Reject / Resolve / Reopen) */}
      <ClayModal
        isOpen={Boolean(actionModal)}
        onClose={() => {
          setActionModal(null)
          setActionReason('')
        }}
        title={
          actionModal === 'ESCALATE'
            ? 'Escalate Support Ticket'
            : actionModal === 'REJECT'
            ? 'Reject / Mark Duplicate Ticket'
            : actionModal === 'REOPEN'
            ? 'Reopen Ticket'
            : 'Resolve Support Ticket'
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (actionModal === 'ESCALATE') {
              workflowMutation.mutate({ escalate: true, escalationTarget, escalationReason: actionReason.trim() })
            } else if (actionModal === 'REJECT') {
              workflowMutation.mutate({ status: 'REJECTED', reason: actionReason.trim() })
            } else if (actionModal === 'REOPEN') {
              workflowMutation.mutate({ __mode: 'REOPEN', reason: actionReason.trim() })
            } else if (actionModal === 'RESOLVE') {
              workflowMutation.mutate({ status: 'RESOLVED', resolutionSummary: actionReason.trim() })
            }
          }}
          className="space-y-3 text-left"
        >
          {actionModal === 'ESCALATE' && (
            <ClaySelect
              label="Escalation Destination"
              value={escalationTarget}
              onChange={(e) => setEscalationTarget(e.target.value as any)}
              options={[
                { label: 'Internal Dairy Senior Escalation', value: 'INTERNAL' },
                ...(isDairyAdminOrOwner ? [{ label: 'Platform Support Queue (Separate Vendor Queue)', value: 'PLATFORM' }] : []),
              ]}
            />
          )}
          <ClayInput
            label={actionModal === 'RESOLVE' ? 'Resolution Summary' : 'Reason / Details (Required)'}
            placeholder="Provide clear context for audit log..."
            value={actionReason}
            onChange={(e) => setActionReason(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2 pt-2">
            <ClayButton variant="ghost" type="button" onClick={() => setActionModal(null)}>Cancel</ClayButton>
            <ClayButton variant="primary" type="submit" isLoading={workflowMutation.isPending}>Confirm</ClayButton>
          </div>
        </form>
      </ClayModal>

      {/* Publish KB Article Modal */}
      <ClayModal isOpen={showKbModal} onClose={() => setShowKbModal(false)} title="Publish Knowledge Base Article">
        <form onSubmit={(e) => { e.preventDefault(); createKbMutation.mutate() }} className="space-y-3 text-left">
          <ClaySelect label="Category" value={kbCategory} onChange={(e) => setKbCategory(e.target.value)} options={CATEGORY_OPTIONS} />
          <ClayInput label="Article Title" value={kbTitle} onChange={(e) => setKbTitle(e.target.value)} required />
          <ClayInput label="Article Content" value={kbBody} onChange={(e) => setKbBody(e.target.value)} required />
          <div className="flex justify-end gap-2 pt-2">
            <ClayButton variant="ghost" type="button" onClick={() => setShowKbModal(false)}>Cancel</ClayButton>
            <ClayButton variant="primary" type="submit" isLoading={createKbMutation.isPending}>Publish</ClayButton>
          </div>
        </form>
      </ClayModal>

      {/* Edit SLA Target Modal */}
      <ClayModal isOpen={Boolean(slaEdit)} onClose={() => setSlaEdit(null)} title={`Edit SLA Policy (${slaEdit?.priority || ''})`}>
        {slaEdit && (
          <form onSubmit={(e) => { e.preventDefault(); slaSaveMutation.mutate() }} className="space-y-3 text-left">
            <ClayInput label="First Response Target (Minutes)" type="number" min="1" value={slaEdit.firstResponseMinutes} onChange={(e) => setSlaEdit({ ...slaEdit, firstResponseMinutes: e.target.value })} required />
            <ClayInput label="Resolution Target (Minutes)" type="number" min="5" value={slaEdit.resolutionMinutes} onChange={(e) => setSlaEdit({ ...slaEdit, resolutionMinutes: e.target.value })} required />
            <ClayInput label="Auto-Escalation Threshold (Minutes)" type="number" min="5" value={slaEdit.escalationMinutes} onChange={(e) => setSlaEdit({ ...slaEdit, escalationMinutes: e.target.value })} required />
            <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={slaEdit.pauseOnWaitingCustomer}
                onChange={(e) => setSlaEdit({ ...slaEdit, pauseOnWaitingCustomer: e.target.checked })}
              />
              <span>Pause SLA clock when waiting for customer response</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <ClayButton variant="ghost" type="button" onClick={() => setSlaEdit(null)}>Cancel</ClayButton>
              <ClayButton variant="primary" type="submit" isLoading={slaSaveMutation.isPending}>Save SLA Policy</ClayButton>
            </div>
          </form>
        )}
      </ClayModal>
    </div>
  )
}
