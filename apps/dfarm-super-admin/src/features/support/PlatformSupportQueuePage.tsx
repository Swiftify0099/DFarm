import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiClient } from '@/api/client'
import type { PlatformSupportTicketDetail, PlatformSupportTicketItem } from '@/types/support'
import { ClayCard } from '@/components/ui/ClayCard'
import { ClayButton } from '@/components/ui/ClayButton'
import { ClayBadge } from '@/components/ui/ClayBadge'
import { ClaySelect } from '@/components/ui/ClaySelect'
import { ClayTextarea } from '@/components/ui/ClayTextarea'
import { ClayInput } from '@/components/ui/ClayInput'
import { CheckCircle2, LifeBuoy, Lock, Send, ShieldAlert } from 'lucide-react'

export const PlatformSupportQueuePage: React.FC = () => {
  const queryClient = useQueryClient()
  const [selected, setSelected] = useState<{ organizationId: string; id: string } | null>(null)
  const [priorityFilter, setPriorityFilter] = useState('ALL')
  const [queueFilter, setQueueFilter] = useState('ALL')
  const [replyMessage, setReplyMessage] = useState('')
  const [shareWithDairyOnly, setShareWithDairyOnly] = useState(false)
  const [requestAdditionalInfo, setRequestAdditionalInfo] = useState(false)
  const [platformTeam, setPlatformTeam] = useState<'L1_SUPPORT' | 'L2_HARDWARE' | 'L2_BILLING_SYNC' | 'L3_ENGINEERING'>('L2_HARDWARE')
  const [escalationReason, setEscalationReason] = useState('')
  const [resolutionNote, setResolutionNote] = useState('')
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const { data: tickets = [], isLoading } = useQuery<PlatformSupportTicketItem[]>({
    queryKey: ['platformSupportQueue', priorityFilter, queueFilter],
    queryFn: () =>
      apiClient.listEscalatedSupportTickets({
        priority: priorityFilter,
        platformQueueStatus: queueFilter,
      }),
  })

  const { data: detail } = useQuery<PlatformSupportTicketDetail>({
    queryKey: ['platformSupportTicketDetail', selected?.organizationId, selected?.id],
    queryFn: () => apiClient.getEscalatedSupportTicketDetail(selected!.organizationId, selected!.id),
    enabled: Boolean(selected?.organizationId && selected?.id),
  })

  const refreshQueue = () => {
    queryClient.invalidateQueries({ queryKey: ['platformSupportQueue'] })
    queryClient.invalidateQueries({ queryKey: ['platformSupportTicketDetail'] })
  }

  const replyMutation = useMutation({
    mutationFn: () =>
      apiClient.replyEscalatedSupportTicket(selected!.organizationId, selected!.id, {
        message: replyMessage.trim(),
        shareWithDairyOnly,
        requestAdditionalInfo,
      }),
    onSuccess: () => {
      setReplyMessage('')
      setRequestAdditionalInfo(false)
      refreshQueue()
      setFeedback({ type: 'ok', text: 'Reply recorded on ticket.' })
    },
    onError: (err: unknown) => setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Reply failed' }),
  })

  const escalateMutation = useMutation({
    mutationFn: () =>
      apiClient.escalatePlatformTicketTeam(selected!.organizationId, selected!.id, {
        platformTeam,
        reason: escalationReason.trim(),
      }),
    onSuccess: () => {
      setEscalationReason('')
      refreshQueue()
      setFeedback({ type: 'ok', text: `Ticket routed to ${platformTeam}.` })
    },
    onError: (err: unknown) => setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Escalation failed' }),
  })

  const resolveMutation = useMutation({
    mutationFn: () =>
      apiClient.resolvePlatformSupportTicket(selected!.organizationId, selected!.id, resolutionNote.trim()),
    onSuccess: () => {
      setResolutionNote('')
      refreshQueue()
      setFeedback({ type: 'ok', text: 'Platform support resolution recorded.' })
    },
    onError: (err: unknown) => setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Resolve failed' }),
  })

  const active = detail?.ticket

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-[#211B18] tracking-tight flex items-center gap-2">
            <LifeBuoy className="w-6 h-6 text-[#FF6A00]" />
            Platform Escalated Support Queue
          </h1>
          <p className="text-xs text-[#817A75] mt-0.5">
            Dedicated platform vendor helpdesk for tickets explicitly escalated by cooperative dairies.
          </p>
        </div>
        <Link
          to="/support-access"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#F1E7E0] bg-white text-xs font-bold text-[#211B18] hover:bg-[#FFF5EE]"
        >
          <ShieldAlert className="w-4 h-4 text-[#FF6A00]" />
          Separate Diagnostic Sessions (033)
        </Link>
      </div>

      <div className="p-4 rounded-2xl bg-[#FAF2EC] border border-[#F1E7E0] text-xs text-[#817A75] space-y-1">
        <div className="flex items-center gap-2 font-bold text-[#211B18]">
          <Lock className="w-4 h-4 text-[#FF6A00]" />
          <span>Ticket-Scoped Data Isolation Guarantee</span>
        </div>
        <p>
          Platform Support only accesses tickets explicitly routed to the platform queue with redacted requester metadata. Handling a ticket never grants access to dairy financial ledgers, farmer bank accounts, or tenant diagnostic sessions.
        </p>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl text-xs font-semibold border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <ClayCard className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <ClaySelect
              label="Priority"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
            >
              <option value="ALL">All</option>
              <option value="CRITICAL">CRITICAL</option>
              <option value="HIGH">HIGH</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="LOW">LOW</option>
            </ClaySelect>
            <ClaySelect
              label="Queue Status"
              value={queueFilter}
              onChange={(e) => setQueueFilter(e.target.value)}
            >
              <option value="ALL">All</option>
              <option value="PENDING">PENDING</option>
              <option value="ACKNOWLEDGED">ACKNOWLEDGED</option>
              <option value="INFO_REQUESTED">INFO_REQUESTED</option>
              <option value="ESCALATED_TEAM">ESCALATED_TEAM</option>
              <option value="RESOLVED">RESOLVED</option>
            </ClaySelect>
          </div>

          <div className="space-y-2 max-h-[540px] overflow-y-auto">
            {isLoading ? (
              <p className="text-xs text-[#817A75] py-4 text-center">Loading escalated tickets...</p>
            ) : tickets.length === 0 ? (
              <p className="text-xs text-[#817A75] py-4 text-center">No tickets currently routed to Platform Support.</p>
            ) : (
              tickets.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelected({ organizationId: t.organizationId, id: t.id })}
                  className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                    selected?.id === t.id ? 'border-[#FF6A00] bg-[#FFF5EE]' : 'border-[#F1E7E0] bg-white hover:bg-[#FAF6F3]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold text-[#FF6A00]">{t.ticketNumber}</span>
                    <ClayBadge
                      variant={t.platformQueueStatus === 'RESOLVED' ? 'resolved' : t.priority === 'CRITICAL' ? 'suspended' : 'open'}
                      label={t.platformQueueStatus}
                    />
                  </div>
                  <p className="text-xs font-bold text-[#211B18] mt-1">{t.subject}</p>
                  <p className="text-[11px] text-[#817A75] mt-0.5">
                    {t.dairyName} • {t.category} • {t.priority}
                  </p>
                </button>
              ))
            )}
          </div>
        </ClayCard>

        <ClayCard className="lg:col-span-2 space-y-4">
          {!active || !detail ? (
            <p className="text-xs text-[#817A75] py-16 text-center">
              Select an escalated ticket on the left to inspect safe details and collaborate.
            </p>
          ) : (
            <>
              <div className="border-b border-[#F1E7E0] pb-3 flex flex-wrap justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs font-bold text-[#FF6A00]">{active.ticketNumber}</span>
                    <ClayBadge variant="open" label={active.status} />
                    <ClayBadge variant="neutral" label={`Queue: ${active.platformQueueStatus}`} />
                    {active.platformTeam && <ClayBadge variant="neutral" label={active.platformTeam} />}
                  </div>
                  <h2 className="text-base font-black text-[#211B18] mt-1">{active.subject}</h2>
                  <p className="text-xs text-[#817A75]">
                    Tenant: <strong>{active.dairyName}</strong> ({active.dairyCode || active.organizationId.slice(0, 8)}) • Requester:{' '}
                    {active.requesterLabel}
                  </p>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[#FAF6F3] border border-[#F1E7E0] text-xs space-y-1">
                <p className="text-[#211B18]">{active.description}</p>
                {active.escalationReason && (
                  <p className="text-[#817A75] pt-1">
                    <strong>Escalation Justification:</strong> {active.escalationReason}
                  </p>
                )}
              </div>

              <div className="space-y-2 max-h-56 overflow-y-auto">
                {detail.messages.map((m) => (
                  <div
                    key={m.id}
                    className={`p-3 rounded-xl border text-xs ${
                      m.senderActorType === 'PLATFORM_SUPPORT'
                        ? 'bg-purple-50 border-purple-200'
                        : 'bg-white border-[#F1E7E0]'
                    }`}
                  >
                    <div className="flex justify-between">
                      <strong>
                        {m.authorName} ({m.authorRole}){m.requestInfoFlag ? ' • INFO REQUESTED' : ''}
                      </strong>
                      <span className="text-[10px] text-[#817A75]">{new Date(m.createdAt).toLocaleString()}</span>
                    </div>
                    <p className="mt-1">{m.message}</p>
                  </div>
                ))}
              </div>

              {active.platformQueueStatus !== 'RESOLVED' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[#F1E7E0]">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      if (replyMessage.trim()) replyMutation.mutate()
                    }}
                    className="space-y-2"
                  >
                    <ClayTextarea
                      label="Reply / Request Information"
                      placeholder="Respond to ticket or ask dairy team for details..."
                      rows={3}
                      value={replyMessage}
                      onChange={(e) => setReplyMessage(e.target.value)}
                      required
                    />
                    <div className="flex flex-col gap-1 text-xs">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={shareWithDairyOnly}
                          onChange={(e) => setShareWithDairyOnly(e.target.checked)}
                        />
                        <span>Dairy Staff Coordination Only (hide from farmer)</span>
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={requestAdditionalInfo}
                          onChange={(e) => setRequestAdditionalInfo(e.target.checked)}
                        />
                        <span>Flag as Request Additional Information</span>
                      </label>
                    </div>
                    <ClayButton type="submit" size="sm" variant="primary" isLoading={replyMutation.isPending} leftIcon={<Send className="w-3.5 h-3.5" />}>
                      Send Platform Response
                    </ClayButton>
                  </form>

                  <div className="space-y-3">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        if (escalationReason.trim().length >= 5) escalateMutation.mutate()
                      }}
                      className="space-y-2 p-3 rounded-xl bg-[#FAF6F3] border border-[#F1E7E0]"
                    >
                      <ClaySelect
                        label="Escalate Within Platform Team"
                        value={platformTeam}
                        onChange={(e) => setPlatformTeam(e.target.value as any)}
                      >
                        <option value="L1_SUPPORT">L1 Platform Support</option>
                        <option value="L2_HARDWARE">L2 Hardware / Analyzer Team</option>
                        <option value="L2_BILLING_SYNC">L2 Billing &amp; Sync Engineering</option>
                        <option value="L3_ENGINEERING">L3 Core Platform Engineering</option>
                      </ClaySelect>
                      <ClayInput
                        label="Escalation Note (min 5 chars)"
                        value={escalationReason}
                        onChange={(e) => setEscalationReason(e.target.value)}
                        required
                      />
                      <ClayButton type="submit" size="sm" variant="secondary" isLoading={escalateMutation.isPending}>
                        Route to Platform Team
                      </ClayButton>
                    </form>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        if (resolutionNote.trim().length >= 5) resolveMutation.mutate()
                      }}
                      className="space-y-2 p-3 rounded-xl bg-emerald-50/70 border border-emerald-200"
                    >
                      <ClayInput
                        label="Platform Resolution Note (min 5 chars)"
                        value={resolutionNote}
                        onChange={(e) => setResolutionNote(e.target.value)}
                        required
                      />
                      <ClayButton type="submit" size="sm" variant="primary" isLoading={resolveMutation.isPending} leftIcon={<CheckCircle2 className="w-3.5 h-3.5" />}>
                        Mark Platform Ticket Resolved
                      </ClayButton>
                    </form>
                  </div>
                </div>
              )}
            </>
          )}
        </ClayCard>
      </div>
    </div>
  )
}
