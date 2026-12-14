import React, { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/api'
import { useAuth } from '@/context/AuthContext'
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
import { AlertTriangle, BookOpen, CheckCircle2, LifeBuoy, PlusCircle, Send } from 'lucide-react'

export const SupportHelpdesk: React.FC = () => {
  const queryClient = useQueryClient()
  const { isFarmer, hasPermission } = useAuth()
  const { lang } = useTranslation()
  const canManage = !isFarmer && (hasPermission('helpdesk:manage' as any) || hasPermission('MANAGE_STAFF' as any))

  const [tab, setTab] = useState<'TICKETS' | 'FAQ' | 'SLA'>('TICKETS')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [category, setCategory] = useState('BILLING_PAYMENTS')
  const [priority, setPriority] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'>('MEDIUM')
  const [subject, setSubject] = useState('')
  const [desc, setDesc] = useState('')
  const [attachmentsText, setAttachmentsText] = useState('')
  const [replyText, setReplyText] = useState('')
  const [isInternal, setIsInternal] = useState(false)
  const [notice, setNotice] = useState<{ type: 'success' | 'danger'; message: string } | null>(null)

  const { data: tickets = [] } = useQuery({
    queryKey: ['supportTickets'],
    queryFn: () => api.support.listTickets(),
  })

  const { data: kbArticles = [] } = useQuery({
    queryKey: ['supportKb'],
    queryFn: () => api.support.listKb(),
  })

  const { data: detail } = useQuery({
    queryKey: ['supportTicketDetail', selectedId],
    queryFn: () => api.support.getTicketDetail(selectedId!),
    enabled: Boolean(selectedId),
  })

  const { data: analytics } = useQuery({
    queryKey: ['supportAnalytics'],
    queryFn: () => api.support.getAnalytics(),
    enabled: !isFarmer,
  })

  const { data: slaConfigs = [] } = useQuery({
    queryKey: ['supportSla'],
    queryFn: () => api.support.getSla(),
    enabled: !isFarmer,
  })

  const createMutation = useMutation({
    mutationFn: () =>
      api.support.createTicket({
        category,
        priority,
        subject: subject.trim(),
        description: desc.trim(),
        attachmentNames: attachmentsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      }),
    onSuccess: (tkt) => {
      queryClient.invalidateQueries({ queryKey: ['supportTickets'] })
      queryClient.invalidateQueries({ queryKey: ['supportAnalytics'] })
      setShowCreateModal(false)
      setSelectedId(tkt?.id || null)
      setSubject('')
      setDesc('')
      setAttachmentsText('')
      setNotice({ type: 'success', message: `Ticket ${tkt?.ticketNumber || ''} submitted.` })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Ticket creation failed.' }),
  })

  const replyMutation = useMutation({
    mutationFn: () =>
      api.support.addComment(selectedId!, {
        message: replyText.trim(),
        isInternalNote: isFarmer ? false : isInternal,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['supportTicketDetail', selectedId] })
      setReplyText('')
      setIsInternal(false)
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Reply failed.' }),
  })

  const workflowMutation = useMutation({
    mutationFn: (payload: { status?: string; escalate?: boolean; escalationReason?: string }) =>
      api.support.updateWorkflow(selectedId!, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['supportTickets'] })
      queryClient.invalidateQueries({ queryKey: ['supportTicketDetail', selectedId] })
      queryClient.invalidateQueries({ queryKey: ['supportAnalytics'] })
    },
  })

  return (
    <div className="space-y-6 text-left">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-[#211B18] tracking-tight flex items-center gap-2">
            <LifeBuoy className="text-[#FF6A00]" /> Dairy Helpdesk &amp; Customer Assistance
          </h1>
          <p className="text-xs text-[#817A75] mt-1">
            Tenant-scoped dairy support tickets, SLA tracking, escalation workflow &amp; bilingual FAQ — isolated from Super Admin diagnostic access
          </p>
        </div>
        <ClayButton variant="primary" size="sm" onClick={() => setShowCreateModal(true)} leftIcon={<PlusCircle size={15} />}>
          Raise Support Ticket
        </ClayButton>
      </div>

      {notice && <ClayAlert type={notice.type} message={notice.message} />}

      {!isFarmer && analytics && (
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <ClayStatCard title="Total Tickets" value={analytics.totalTickets} subtitle="Dairy helpdesk queue" />
          <ClayStatCard title="Open / Active" value={analytics.openCount} subtitle="Awaiting response or in progress" />
          <ClayStatCard title="Escalated" value={analytics.escalatedCount} subtitle="Higher-tier escalation" />
          <ClayStatCard title="Resolved / Closed" value={analytics.resolvedCount} subtitle={`SLA Breached: ${analytics.slaBreachedCount}`} />
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <ClayButton size="sm" variant={tab === 'TICKETS' ? 'primary' : 'ghost'} onClick={() => setTab('TICKETS')}>
          Support Tickets ({tickets.length})
        </ClayButton>
        <ClayButton size="sm" variant={tab === 'FAQ' ? 'primary' : 'ghost'} onClick={() => setTab('FAQ')} leftIcon={<BookOpen size={14} />}>
          Knowledge Base &amp; FAQ ({kbArticles.length})
        </ClayButton>
        {!isFarmer && (
          <ClayButton size="sm" variant={tab === 'SLA' ? 'primary' : 'ghost'} onClick={() => setTab('SLA')}>
            SLA Policies
          </ClayButton>
        )}
      </div>

      {tab === 'TICKETS' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <ClayCard className="p-4 space-y-2">
            <h3 className="font-bold text-sm mb-2">Tickets</h3>
            {tickets.length === 0 ? (
              <p className="text-xs text-[#817A75]">No support tickets raised yet.</p>
            ) : (
              tickets.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedId(t.id)}
                  className={`w-full text-left p-3 rounded-xl border cursor-pointer ${
                    selectedId === t.id ? 'border-[#FF6A00] bg-[#FFF5EE]' : 'border-[#F1E7E0] hover:bg-[#FCF8F5]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] font-bold">{t.ticketNumber}</span>
                    <ClayBadge variant={t.status === 'RESOLVED' || t.status === 'CLOSED' ? 'approved' : t.status === 'ESCALATED' ? 'rejected' : 'warning'}>
                      {t.status}
                    </ClayBadge>
                  </div>
                  <p className="font-bold text-xs text-[#211B18] mt-1">{t.subject}</p>
                  <p className="text-[10px] text-[#817A75] mt-0.5">{t.category} • {t.priority}</p>
                </button>
              ))
            )}
          </ClayCard>

          <ClayCard className="p-4 lg:col-span-2 space-y-4">
            {!detail ? (
              <div className="py-12 text-center text-xs text-[#817A75]">Select a ticket to view conversation, SLA timers &amp; actions.</div>
            ) : (
              <>
                <div className="flex flex-wrap justify-between gap-2 pb-3 border-b border-[#F1E7E0]">
                  <div>
                    <h3 className="font-black text-base text-[#211B18]">{detail.ticket.subject}</h3>
                    <p className="text-xs text-[#817A75]">
                      {detail.ticket.ticketNumber} • By {detail.ticket.requesterName} • Priority {detail.ticket.priority} • Esc Level {detail.ticket.escalationLevel}
                    </p>
                  </div>
                  {canManage && (
                    <div className="flex gap-1.5">
                      <ClayButton
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          const reason = window.prompt('Escalation note:')
                          if (reason) workflowMutation.mutate({ escalate: true, escalationReason: reason })
                        }}
                        leftIcon={<AlertTriangle size={13} />}
                      >
                        Escalate
                      </ClayButton>
                      {detail.ticket.status !== 'RESOLVED' && (
                        <ClayButton size="sm" variant="primary" onClick={() => workflowMutation.mutate({ status: 'RESOLVED' })} leftIcon={<CheckCircle2 size={13} />}>
                          Resolve
                        </ClayButton>
                      )}
                    </div>
                  )}
                </div>

                <div className="p-3 bg-[#FCF8F5] rounded-xl border border-[#F1E7E0] text-xs">
                  <p>{detail.ticket.description}</p>
                  {detail.ticket.attachmentNames?.length > 0 && (
                    <p className="text-[11px] text-[#817A75] mt-2 font-mono">Attachments: {detail.ticket.attachmentNames.join(', ')}</p>
                  )}
                </div>

                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {detail.comments.map((c) => (
                    <div key={c.id} className={`p-3 rounded-xl border text-xs ${c.isInternalNote ? 'bg-amber-50 border-amber-200' : 'bg-white border-[#F1E7E0]'}`}>
                      <div className="flex justify-between">
                        <span className="font-bold">{c.authorName} ({c.authorRole}) {c.isInternalNote ? '• INTERNAL NOTE' : ''}</span>
                        <span className="text-[10px] text-[#817A75]">{new Date(c.createdAt).toLocaleString()}</span>
                      </div>
                      <p className="mt-1">{c.message}</p>
                    </div>
                  ))}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (replyText.trim()) replyMutation.mutate()
                  }}
                  className="space-y-2 pt-2 border-t border-[#F1E7E0]"
                >
                  <ClayInput placeholder="Write reply message..." value={replyText} onChange={(e) => setReplyText(e.target.value)} required />
                  <div className="flex items-center justify-between">
                    {canManage ? (
                      <label className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                        <input type="checkbox" checked={isInternal} onChange={(e) => setIsInternal(e.target.checked)} />
                        <span>Internal Staff Note (hidden from farmer)</span>
                      </label>
                    ) : <span />}
                    <ClayButton size="sm" variant="primary" type="submit" isLoading={replyMutation.isPending} leftIcon={<Send size={13} />}>
                      Send Reply
                    </ClayButton>
                  </div>
                </form>
              </>
            )}
          </ClayCard>
        </div>
      )}

      {tab === 'FAQ' && (
        <div className="space-y-3">
          {kbArticles.map((art) => (
            <ClayCard key={art.id} className="p-4">
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-sm text-[#211B18]">{lang === 'mr' ? art.titleMr || art.title : art.title}</h4>
                <ClayBadge variant="neutral">{art.category}</ClayBadge>
              </div>
              <p className="text-xs text-[#817A75] mt-2 leading-relaxed">{lang === 'mr' ? art.bodyMr || art.body : art.body}</p>
            </ClayCard>
          ))}
        </div>
      )}

      {tab === 'SLA' && !isFarmer && (
        <ClayCard className="p-4 space-y-3">
          <h3 className="font-bold text-sm">Configured Dairy Response &amp; Resolution SLA Targets</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {slaConfigs.map((s) => (
              <div key={s.priority} className="p-3 rounded-xl border border-[#F1E7E0] bg-[#FCF8F5] text-xs">
                <span className="font-black text-[#FF6A00]">{s.priority}</span>
                <p className="mt-1">First Response: <strong>{s.firstResponseMinutes} min</strong></p>
                <p>Resolution Target: <strong>{s.resolutionMinutes} min</strong></p>
                <p>Auto-Escalate: <strong>{s.escalationMinutes} min</strong></p>
              </div>
            ))}
          </div>
          <ClayAlert
            type="info"
            message="Unresolved Specification Notice: Requirement item labeled 'MBER' is intentionally unimplemented pending stakeholder clarification."
          />
        </ClayCard>
      )}

      <ClayModal isOpen={showCreateModal} onClose={() => setShowCreateModal(false)} title="Raise Dairy Support Ticket">
        <form onSubmit={(e) => { e.preventDefault(); createMutation.mutate() }} className="space-y-3 text-left">
          <div className="grid grid-cols-2 gap-2">
            <ClaySelect
              label="Category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              options={[
                { label: 'Billing & Payments', value: 'BILLING_PAYMENTS' },
                { label: 'Advances & Khata', value: 'ADVANCES_LEDGER' },
                { label: 'Collection & Hardware', value: 'COLLECTION_HARDWARE' },
                { label: 'Feed & Stock', value: 'FEED_INVENTORY' },
                { label: 'Offline Sync', value: 'SYNC_OFFLINE' },
                { label: 'Account Access', value: 'ACCOUNT_ACCESS' },
                { label: 'General Inquiry', value: 'GENERAL' },
              ]}
            />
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
          </div>
          <ClayInput label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} required />
          <ClayInput label="Description" value={desc} onChange={(e) => setDesc(e.target.value)} required />
          <ClayInput label="Attachment filenames (comma-separated, optional)" placeholder="scale-error.jpg, slip.pdf" value={attachmentsText} onChange={(e) => setAttachmentsText(e.target.value)} />
          <div className="flex justify-end gap-2 pt-2">
            <ClayButton variant="ghost" type="button" onClick={() => setShowCreateModal(false)}>Cancel</ClayButton>
            <ClayButton variant="primary" type="submit" isLoading={createMutation.isPending}>Submit Ticket</ClayButton>
          </div>
        </form>
      </ClayModal>
    </div>
  )
}
