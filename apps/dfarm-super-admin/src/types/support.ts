export type SupportScope = 'read_only_diagnostics' | 'sync_repair' | 'config_audit'
export type SupportSessionStatus = 'active' | 'expired' | 'revoked'

export interface SupportSession {
  id: string
  dairyId: string
  dairyName: string
  dairyCode: string
  requestedBy: string
  requestedByMobile: string
  justificationReason: string
  supportTicketRef?: string
  authorizedScope: SupportScope
  startedAt: string
  expiresAt: string
  status: SupportSessionStatus
  revokedAt?: string
  revokedBy?: string
  revocationReason?: string
}

export interface RequestSupportSessionPayload {
  dairyId: string
  justificationReason: string
  supportTicketRef?: string
  durationMinutes: 15 | 30 | 60
  authorizedScope: SupportScope
}

export interface RevokeSupportSessionPayload {
  sessionId: string
  reason: string
}

export interface PlatformSupportTicketItem {
  id: string
  ticketNumber: string
  organizationId: string
  dairyName: string
  dairyCode?: string | null
  category: string
  subcategory?: string | null
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' | string
  status: string
  platformQueueStatus: string
  platformTeam?: string | null
  platformAssignedName?: string | null
  subject: string
  description: string
  requesterActorType: 'STAFF' | 'FARMER'
  requesterRoleSnapshot?: string
  requesterLabel: string
  escalationLevel: number
  escalationReason?: string | null
  escalatedToPlatformAt?: string | null
  platformResolvedAt?: string | null
  platformResolutionNote?: string | null
  slaResponseDueAt?: string | null
  slaResolutionDueAt?: string | null
  slaBreachedFlag: boolean
  createdAt: string
  updatedAt: string
}

export interface PlatformSupportTicketDetail {
  ticket: PlatformSupportTicketItem
  messages: Array<{
    id: string
    authorName: string
    authorRole: string
    senderActorType?: string
    visibilityScope?: string
    requestInfoFlag?: boolean
    message: string
    createdAt: string
  }>
  history: Array<{
    id: string
    eventType: string
    fromStatus?: string | null
    toStatus?: string | null
    actorName: string
    actorRole: string
    reason?: string | null
    createdAt: string
  }>
  attachments: Array<{
    id: string
    originalFilename: string
    mimeType: string
    byteSize: number
    validationState: string
  }>
}
