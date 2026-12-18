import crypto from 'node:crypto';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { realtimePublisher } from '../../infrastructure/realtime/RealtimeEventPublisher.js';
import { checkEffectivePermission } from './PermissionService.js';
import { buildSqlInClause, isValidUuid, parseRequestedCenterParam, verifyCenterBelongsToOrg, } from '../../presentation/middleware/centerScope.js';
import { AppError, BadRequestError, ConflictError, ForbiddenError, NotFoundError, } from '../../shared/errors/app-error.js';
import { DomainError } from '../../domain/errors/index.js';
import { sanitizePostgresLogMessage } from '../../shared/errors/postgres-error.js';
import { logger } from '../../shared/logger/index.js';
import { SupportAttachmentStorage } from './SupportAttachmentStorage.js';
const DEFAULT_SLA_MINUTES = {
    LOW: { response: 480, resolution: 2880, escalation: 1440, warningPct: 80 },
    MEDIUM: { response: 240, resolution: 1440, escalation: 720, warningPct: 80 },
    HIGH: { response: 60, resolution: 480, escalation: 240, warningPct: 80 },
    CRITICAL: { response: 15, resolution: 120, escalation: 60, warningPct: 75 },
};
const BUILTIN_FAQ_ARTICLES = [
    {
        id: 'faq-milk-rate-chart',
        category: 'BILLING_PAYMENTS',
        subcategory: 'RATE_CALCULATION',
        title: 'How is daily milk procurement rate calculated?',
        titleMr: 'दैनिक दूध संकलन दर कसा मोजला जातो?',
        body: 'Rates use the active published FAT / SNF / CLR rate chart version effective for the shift timestamp. Historical bills remain locked to their original rate chart version.',
        bodyMr: 'दैनिक दर संकलनाच्या वेळी सक्रिय असलेल्या प्रकाशित FAT / SNF / CLR दर तक्त्यावरून मोजला जातो. जुन्या बिलांमधील दर बदलत नाहीत.',
        tags: ['rate-chart', 'fat', 'snf'],
    },
    {
        id: 'faq-advance-recovery',
        category: 'ADVANCES_LEDGER',
        subcategory: 'LOAN_DEDUCTION',
        title: 'How are farmer advances recovered?',
        titleMr: 'शेतकरी अ‍ॅडव्हान्स वसुली कशी होते?',
        body: 'Approved and disbursed advances debit the farmer khata once at disbursement and track outstanding balance across monthly bill deductions or direct cash/online repayments without double-deduction.',
        bodyMr: 'मंजूर व वितरित अ‍ॅडव्हान्स एकदाच खात्यात नोंदवला जातो आणि मासिक बिलातून किंवा थेट रोख/ऑनलाईन परतफेडीद्वारे शिल्लक रक्कम कमी केली जाते.',
        tags: ['advance', 'khata', 'recovery'],
    },
    {
        id: 'faq-hardware-rs232',
        category: 'COLLECTION_HARDWARE',
        subcategory: 'ANALYZER_CALIBRATION',
        title: 'Why is Analyzer Calibration separated from Software Adjustment?',
        titleMr: 'अ‍ॅनालायझर कॅलिब्रेशन आणि सॉफ्टवेअर अ‍ॅडजस्टमेंट वेगळे का आहेत?',
        body: 'Software adjustment in the app only offsets imported display numbers cleanly, while hardware analyzer calibration inside the machine EPROM requires verified RS232 write protocol documentation and bench confirmation.',
        bodyMr: 'अ‍ॅपमधील सॉफ्टवेअर अ‍ॅडजस्टमेंट फक्त अ‍ॅपमधील मोजमाप सुधारते; मशीनमधील अंतर्गत कॅलिब्रेशनसाठी सत्यापित RS232 प्रोटोकॉल आवश्यक असतो.',
        tags: ['analyzer', 'ekomilk', 'calibration'],
    },
    {
        id: 'faq-annual-bonus-statement',
        category: 'BONUS_INCENTIVES',
        subcategory: 'ANNUAL_BONUS',
        title: 'When does Annual Bonus credit to my farmer khata?',
        titleMr: 'वार्षिक बोनस शेतकरी खात्यात कधी जमा होतो?',
        body: 'Annual and seasonal bonus schemes appear in your portal once approved by dairy checkers and reflect in your khata after official ledger posting, with complete liter and FAT/SNF formula breakdown.',
        bodyMr: 'डेअरी तपासणीस मंजुरी आणि अधिकृत खाते नोंदणीनंतर वार्षिक बोनस तुमच्या खात्यात जमा होतो व त्याचा पूर्ण तपशील पोर्टलवर दिसतो.',
        tags: ['bonus', 'incentive', 'ledger'],
    },
];
const ALWAYS_DAIRY_WIDE_ROLES = new Set(['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER']);
const UNPINNED_DAIRY_WIDE_ROLES = new Set(['DAIRY_ADMIN']);
const PLATFORM_ROLES = new Set(['SUPER_ADMIN', 'PLATFORM_OPERATOR']);
const ALLOWED_STATUS_TRANSITIONS = {
    OPEN: new Set(['ASSIGNED', 'IN_PROGRESS', 'WAITING_FOR_CUSTOMER', 'ESCALATED', 'RESOLVED', 'REJECTED', 'CLOSED']),
    ASSIGNED: new Set(['IN_PROGRESS', 'WAITING_FOR_CUSTOMER', 'ESCALATED', 'RESOLVED', 'REJECTED', 'CLOSED']),
    IN_PROGRESS: new Set(['IN_PROGRESS', 'ASSIGNED', 'WAITING_FOR_CUSTOMER', 'ESCALATED', 'RESOLVED', 'REJECTED', 'CLOSED']),
    WAITING_FOR_CUSTOMER: new Set(['IN_PROGRESS', 'ESCALATED', 'RESOLVED', 'REJECTED', 'CLOSED']),
    AWAITING_CUSTOMER: new Set(['IN_PROGRESS', 'ESCALATED', 'RESOLVED', 'REJECTED', 'CLOSED']),
    ESCALATED: new Set(['IN_PROGRESS', 'WAITING_FOR_CUSTOMER', 'ESCALATED', 'RESOLVED', 'REJECTED', 'CLOSED']),
    RESOLVED: new Set(['CLOSED']), // Reopening must go through reopenTicket()
    REJECTED: new Set(['CLOSED']),
    CLOSED: new Set(), // Reopening must go through reopenTicket()
};
function toIso(v) {
    if (!v)
        return new Date().toISOString();
    if (v instanceof Date)
        return v.toISOString();
    return String(v);
}
function toNullableIso(v) {
    if (!v)
        return null;
    return toIso(v);
}
export function normalizeTicketStatus(status) {
    const s = String(status || 'OPEN').trim().toUpperCase();
    if (s === 'AWAITING_CUSTOMER')
        return 'WAITING_FOR_CUSTOMER';
    return s;
}
function parseJsonArray(v) {
    if (Array.isArray(v))
        return v.map(String);
    if (typeof v === 'string') {
        try {
            const parsed = JSON.parse(v);
            return Array.isArray(parsed) ? parsed.map(String) : [];
        }
        catch {
            return [];
        }
    }
    return [];
}
function parseJsonObj(v) {
    if (v && typeof v === 'object' && !Array.isArray(v))
        return v;
    if (typeof v === 'string') {
        try {
            const p = JSON.parse(v);
            return p && typeof p === 'object' ? p : {};
        }
        catch {
            return {};
        }
    }
    return {};
}
function mapTicketRow(r) {
    return {
        id: r.id,
        ticketNumber: r.ticket_number,
        organizationId: r.organization_id,
        centerId: r.center_id ?? null,
        centerName: r.center_name ?? null,
        requesterUserId: r.requester_user_id ?? null,
        requesterCustomerId: r.requester_customer_id ?? null,
        requesterActorType: r.requester_actor_type || 'STAFF',
        requesterRoleSnapshot: r.requester_role_snapshot || 'STAFF',
        requesterName: r.requester_name || 'User',
        category: r.category,
        subcategory: r.subcategory ?? null,
        priority: r.priority,
        status: normalizeTicketStatus(r.status),
        subject: r.subject,
        description: r.description,
        attachmentNames: parseJsonArray(r.attachment_names),
        attachmentCount: r.attachment_count != null ? Number(r.attachment_count) : undefined,
        assignedToUserId: r.assigned_to_user_id ?? null,
        assignedToName: r.assigned_to_name ?? null,
        assignedAt: toNullableIso(r.assigned_at),
        escalationLevel: Number(r.escalation_level || 0),
        escalationTarget: (r.escalation_target || 'NONE'),
        escalationReason: r.escalation_reason ?? null,
        escalatedAt: toNullableIso(r.escalated_at),
        escalatedToPlatformAt: toNullableIso(r.escalated_to_platform_at),
        platformQueueStatus: r.platform_queue_status ?? null,
        platformTeam: r.platform_team ?? null,
        platformAssignedName: r.platform_assigned_name ?? null,
        platformResolvedAt: toNullableIso(r.platform_resolved_at),
        platformResolutionNote: r.platform_resolution_note ?? null,
        resolutionSummary: r.resolution_summary ?? null,
        resolvedByName: r.resolved_by_name ?? null,
        closureReason: r.closure_reason ?? null,
        rejectionReason: r.rejection_reason ?? null,
        reopenCount: Number(r.reopen_count ?? 0),
        reopenedAt: toNullableIso(r.reopened_at),
        reopenedByName: r.reopened_by_name ?? null,
        slaResponseDueAt: toNullableIso(r.sla_response_due_at),
        slaResolutionDueAt: toNullableIso(r.sla_resolution_due_at),
        slaEscalationDueAt: toNullableIso(r.sla_escalation_due_at),
        slaPausedAt: toNullableIso(r.sla_paused_at),
        slaPausedReason: r.sla_paused_reason ?? null,
        slaTotalPausedSeconds: Number(r.sla_total_paused_seconds ?? 0),
        slaResponseBreachedAt: toNullableIso(r.sla_response_breached_at),
        slaResolutionBreachedAt: toNullableIso(r.sla_resolution_breached_at),
        slaBreachedFlag: Boolean(r.sla_breached_flag),
        firstRespondedAt: toNullableIso(r.first_responded_at),
        lastPublicReplyAt: toNullableIso(r.last_public_reply_at),
        resolvedAt: toNullableIso(r.resolved_at),
        closedAt: toNullableIso(r.closed_at),
        createdAt: toIso(r.created_at),
        updatedAt: toIso(r.updated_at),
    };
}
function mapCommentRow(r) {
    return {
        id: r.id,
        ticketId: r.ticket_id,
        authorUserId: r.author_user_id ?? null,
        authorCustomerId: r.author_customer_id ?? null,
        senderActorType: r.sender_actor_type || (r.author_customer_id ? 'FARMER' : 'DAIRY_STAFF'),
        senderName: r.author_name,
        authorName: r.author_name,
        authorRole: r.author_role,
        message: r.message,
        isInternalNote: Boolean(r.is_internal_note),
        visibilityScope: r.visibility_scope || (r.is_internal_note ? 'INTERNAL_DAIRY' : 'PUBLIC'),
        requestInfoFlag: Boolean(r.request_info_flag),
        attachmentNames: parseJsonArray(r.attachment_names),
        createdAt: toIso(r.created_at),
    };
}
function mapHistoryRow(r) {
    return {
        id: r.id,
        ticketId: r.ticket_id,
        eventType: r.event_type,
        fromStatus: r.from_status ?? null,
        toStatus: r.to_status ?? null,
        fromPriority: r.from_priority ?? null,
        toPriority: r.to_priority ?? null,
        fromAssigneeId: r.from_assignee_id ?? null,
        fromAssigneeName: r.from_assignee_name ?? null,
        toAssigneeId: r.to_assignee_id ?? null,
        toAssigneeName: r.to_assignee_name ?? null,
        actorActorType: r.actor_actor_type || 'DAIRY_STAFF',
        actorName: r.actor_name,
        actorRole: r.actor_role,
        reason: r.reason ?? null,
        metadataJson: parseJsonObj(r.metadata_json),
        createdAt: toIso(r.created_at),
    };
}
function mapAttachmentRow(r) {
    return {
        id: r.id,
        ticketId: r.ticket_id,
        commentId: r.comment_id ?? null,
        originalFilename: r.original_filename,
        mimeType: r.mime_type,
        byteSize: Number(r.byte_size || 0),
        checksumSha256: r.checksum_sha256 ?? undefined,
        uploaderActorType: r.uploader_actor_type,
        uploaderName: r.uploader_name,
        uploaderRole: r.uploader_role,
        validationState: r.validation_state || 'VALIDATED',
        validationReason: r.validation_reason ?? null,
        isInternalOnly: Boolean(r.is_internal_only),
        downloadUrl: `/api/v1/support/tickets/${r.ticket_id}/attachments/${r.id}/download`,
        createdAt: toIso(r.created_at),
    };
}
export class SupportHelpdeskService {
    rejectPlatformActor(actor) {
        const role = String(actor?.role || '').trim().toUpperCase();
        if (PLATFORM_ROLES.has(role)) {
            throw new ForbiddenError('Platform roles must use the dedicated Platform Support Queue endpoints rather than tenant dairy support endpoints.');
        }
    }
    async resolveCustomerIdInTx(tx, organizationId, customerOrUserId) {
        if (!customerOrUserId)
            return null;
        const res = await tx.query(`SELECT id, full_name, primary_center_id
       FROM customers
       WHERE organization_id = $1 AND (id = $2 OR global_customer_id = $2)
       LIMIT 1;`, [organizationId, customerOrUserId]);
        if (res.rows.length === 0)
            return null;
        return {
            id: res.rows[0].id,
            fullName: res.rows[0].full_name,
            centerId: res.rows[0].primary_center_id ?? null,
        };
    }
    async resolveStaffScopeInTx(tx, organizationId, actor) {
        this.rejectPlatformActor(actor);
        const rawActorRole = String(actor.role || '').trim().toUpperCase();
        if (!actor ||
            actor.actorType !== 'STAFF' ||
            !actor.userId ||
            !String(actor.userId).trim() ||
            rawActorRole === 'FARMER_CUSTOMER' ||
            rawActorRole === 'GUEST_FARMER') {
            throw new ForbiddenError('Staff actor context is required for helpdesk staff operations.');
        }
        let uResRows = [];
        try {
            const uRes = await tx.query(`SELECT id, organization_id, full_name, role, user_role, status
         FROM users
         WHERE id = $1 LIMIT 1;`, [actor.userId]);
            uResRows = uRes.rows;
        }
        catch (err) {
            if (err instanceof AppError || err instanceof DomainError) {
                throw err;
            }
            logger.error({
                organizationId,
                userId: actor.userId,
                err: sanitizePostgresLogMessage(err),
            }, '[SupportHelpdeskService] Authoritative staff identity verification failed (failing closed)');
            throw new AppError('Unable to verify staff identity.', 503, 'STAFF_VERIFICATION_FAILED');
        }
        let effectiveRole = String(actor.role || 'STAFF').trim().toUpperCase();
        let fullName = actor.fullName || 'Dairy Staff';
        if (uResRows.length > 0) {
            const u = uResRows[0];
            effectiveRole = String(u.user_role || u.role || effectiveRole).trim().toUpperCase();
            if (PLATFORM_ROLES.has(effectiveRole)) {
                throw new ForbiddenError('Platform roles cannot access dairy-internal helpdesk endpoints.');
            }
            if (!u.organization_id ||
                String(u.organization_id).toLowerCase() !== organizationId.toLowerCase()) {
                throw new ForbiddenError('Cross-tenant staff actor blocked.');
            }
            if (String(u.status || 'ACTIVE').toUpperCase() !== 'ACTIVE') {
                throw new ForbiddenError('Inactive staff user cannot perform support actions.');
            }
            fullName = u.full_name || fullName;
        }
        // Authoritative database center-assignment query:
        // - Uses INNER JOIN so orphaned/deleted centers are never treated as valid.
        // - Enforces active center status and requested organization ownership.
        // - Fails closed on database/schema errors without unvalidated SQL or JWT fallbacks.
        let cResRows = [];
        try {
            const cRes = await tx.query(`SELECT uca.center_id
         FROM user_center_assignments uca
         INNER JOIN dairy_centers dc ON dc.id = uca.center_id
         WHERE uca.user_id = $1
           AND dc.organization_id = $2
           AND UPPER(COALESCE(dc.status, '')) = 'ACTIVE';`, [actor.userId, organizationId]);
            cResRows = cRes.rows;
        }
        catch (err) {
            if (err instanceof AppError || err instanceof DomainError) {
                throw err;
            }
            logger.error({
                organizationId,
                userId: actor.userId,
                err: sanitizePostgresLogMessage(err),
            }, '[SupportHelpdeskService] Authoritative center-assignment verification failed (failing closed)');
            throw new AppError('Unable to verify collection-center assignment.', 503, 'CENTER_ASSIGNMENT_VERIFICATION_FAILED');
        }
        // Never populate assignedSet from actor.centerIds or actor.centerId.
        const assignedSet = new Set();
        for (const r of cResRows) {
            if (r.center_id !== null && r.center_id !== undefined) {
                const cid = String(r.center_id).trim();
                if (cid) {
                    assignedSet.add(cid);
                }
            }
        }
        const sessionCenterPin = typeof actor.centerId === 'string' && actor.centerId.trim() ? actor.centerId.trim() : null;
        const claimedCenterIds = Array.isArray(actor.centerIds)
            ? actor.centerIds
                .filter((c) => typeof c === 'string' && c.trim().length > 0)
                .map((c) => c.trim())
            : [];
        const isAlwaysOrgWide = ALWAYS_DAIRY_WIDE_ROLES.has(effectiveRole);
        if (!isAlwaysOrgWide && sessionCenterPin) {
            const matchesAssigned = Array.from(assignedSet).some((c) => c.toLowerCase() === sessionCenterPin.toLowerCase());
            if (!matchesAssigned) {
                throw new ForbiddenError('Your collection-center assignment has been revoked or does not match the active center context.');
            }
        }
        // Claimed pins (session centerId / JWT centerIds) can restrict a conditional org-wide role
        // from being treated as unpinned, but can never grant access to any center.
        const hasCenterPin = assignedSet.size > 0 || Boolean(sessionCenterPin) || claimedCenterIds.length > 0;
        const isDairyWide = isAlwaysOrgWide || (UNPINNED_DAIRY_WIDE_ROLES.has(effectiveRole) && !hasCenterPin);
        if (!isDairyWide && assignedSet.size === 0) {
            throw new ForbiddenError('No active collection-center assignment found for this staff account.', 'CENTER_ASSIGNMENT_REQUIRED');
        }
        return {
            userId: actor.userId,
            fullName,
            effectiveRole,
            isDairyWide,
            allowedCenterIds: Array.from(assignedSet),
        };
    }
    assertTicketReadWriteAccess(ticket, scope) {
        if (scope.isFarmer) {
            const owns = (scope.resolvedCustomerId && ticket.requester_customer_id === scope.resolvedCustomerId) ||
                ticket.requester_customer_id === scope.userId ||
                ticket.requester_user_id === scope.userId;
            if (!owns) {
                throw new ForbiddenError('Farmers can only access their own support tickets.');
            }
            return;
        }
        if (scope.isDairyWide)
            return;
        if (ticket.requester_user_id === scope.userId || ticket.assigned_to_user_id === scope.userId)
            return;
        if (ticket.center_id) {
            if (!scope.allowedCenterIds.includes(String(ticket.center_id))) {
                throw new ForbiddenError('Center scope restriction: you do not have access to tickets from another collection center.');
            }
        }
    }
    async getSlaConfigForPriorityInTx(tx, organizationId, priority) {
        const res = await tx.query(`SELECT * FROM dairy_support_sla_configs WHERE organization_id = $1 AND priority = $2 LIMIT 1;`, [organizationId, priority]);
        const def = DEFAULT_SLA_MINUTES[priority] || DEFAULT_SLA_MINUTES.MEDIUM;
        const saved = res.rows[0];
        return {
            priority,
            firstResponseMinutes: Number(saved?.first_response_minutes ?? def.response),
            resolutionMinutes: Number(saved?.resolution_minutes ?? def.resolution),
            escalationMinutes: Number(saved?.escalation_minutes ?? def.escalation),
            autoEscalateEnabled: saved?.auto_escalate_enabled !== false,
            warningThresholdPercent: Number(saved?.warning_threshold_percent ?? def.warningPct),
            pauseOnWaitingCustomer: saved?.pause_on_waiting_customer !== false,
        };
    }
    async recordHistoryInTx(tx, params) {
        await tx.query(`INSERT INTO dairy_support_ticket_history (
        organization_id, ticket_id, event_type,
        from_status, to_status, from_priority, to_priority,
        from_assignee_id, from_assignee_name, to_assignee_id, to_assignee_name,
        actor_user_id, actor_customer_id, actor_actor_type, actor_name, actor_role,
        reason, metadata_json
      ) VALUES (
        $1, $2, $3,
        $4, $5, $6, $7,
        $8, $9, $10, $11,
        $12, $13, $14, $15, $16,
        $17, $18::jsonb
      );`, [
            params.organizationId,
            params.ticketId,
            params.eventType,
            params.fromStatus ?? null,
            params.toStatus ?? null,
            params.fromPriority ?? null,
            params.toPriority ?? null,
            params.fromAssigneeId ?? null,
            params.fromAssigneeName ?? null,
            params.toAssigneeId ?? null,
            params.toAssigneeName ?? null,
            params.actorUserId ?? null,
            params.actorCustomerId ?? null,
            params.actorActorType,
            params.actorName,
            params.actorRole,
            params.reason ?? null,
            JSON.stringify(params.metadataJson || {}),
        ]);
    }
    async dispatchNotificationInTx(tx, params) {
        // Hard privacy guard: farmers must NEVER receive notifications containing internal notes or restricted events
        if (params.recipientActorType === 'FARMER' && params.isInternalOrRestricted) {
            return { delivered: false, deduplicated: false };
        }
        const existing = await tx.query(`SELECT id FROM dairy_support_notifications_log WHERE organization_id = $1 AND dedupe_key = $2 LIMIT 1;`, [params.organizationId, params.dedupeKey]);
        if (existing.rows.length > 0) {
            return { delivered: false, deduplicated: true };
        }
        await tx.query(`INSERT INTO dairy_support_notifications_log (
        organization_id, ticket_id, event_type, dedupe_key,
        recipient_actor_type, recipient_user_id, recipient_customer_id,
        title, body_preview, delivery_status
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'DELIVERED');`, [
            params.organizationId,
            params.ticket.id,
            params.eventType,
            params.dedupeKey,
            params.recipientActorType,
            params.recipientUserId ?? null,
            params.recipientCustomerId ?? null,
            params.title.slice(0, 200),
            params.bodyPreview.slice(0, 600),
        ]);
        if (params.recipientActorType === 'FARMER' && params.recipientCustomerId) {
            const custNotifTypeMap = {
                TICKET_CREATED: 'SUPPORT_TICKET_CREATED',
                PUBLIC_REPLY: 'SUPPORT_TICKET_REPLY',
                ASSIGNED: 'SUPPORT_TICKET_ASSIGNED',
                ESCALATED: 'SUPPORT_TICKET_ESCALATED',
                RESOLVED: 'SUPPORT_TICKET_RESOLVED',
                REOPENED: 'SUPPORT_TICKET_REOPENED',
                CLOSED: 'SUPPORT_TICKET_CLOSED',
                SLA_BREACH_WARNING: 'SUPPORT_TICKET_SLA_BREACH',
                SLA_BREACHED: 'SUPPORT_TICKET_SLA_BREACH',
            };
            const notifType = custNotifTypeMap[params.eventType] || 'GENERAL_ANNOUNCEMENT';
            await tx.query(`INSERT INTO customer_notifications (
          organization_id, customer_id, title, message, notification_type, metadata, is_read
        ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, FALSE);`, [
                params.organizationId,
                params.recipientCustomerId,
                params.title.slice(0, 200),
                params.bodyPreview.slice(0, 600),
                notifType,
                JSON.stringify({
                    ticketId: params.ticket.id,
                    ticketNumber: params.ticket.ticket_number,
                    eventType: params.eventType,
                }),
            ]);
        }
        return { delivered: true, deduplicated: false };
    }
    async pauseSlaInTx(tx, ticket, actor) {
        if (ticket.sla_paused_at) {
            return new Date(ticket.sla_paused_at);
        }
        const slaCfg = await this.getSlaConfigForPriorityInTx(tx, ticket.organization_id, (ticket.priority || 'MEDIUM'));
        if (!slaCfg.pauseOnWaitingCustomer)
            return null;
        const pausedAt = new Date();
        await tx.query(`UPDATE dairy_support_tickets
       SET sla_paused_at = $1, sla_paused_reason = 'WAITING_FOR_CUSTOMER', updated_at = NOW()
       WHERE id = $2;`, [pausedAt.toISOString(), ticket.id]);
        await this.recordHistoryInTx(tx, {
            organizationId: ticket.organization_id,
            ticketId: ticket.id,
            eventType: 'SLA_PAUSED',
            actorUserId: actor.actorUserId ?? null,
            actorActorType: actor.actorActorType,
            actorName: actor.actorName,
            actorRole: actor.actorRole,
            reason: 'SLA timer paused while waiting for customer response',
            metadataJson: { pausedAt: pausedAt.toISOString() },
        });
        return pausedAt;
    }
    async resumeSlaInTx(tx, ticket, actor) {
        if (!ticket.sla_paused_at) {
            return { pausedDeltaSeconds: 0, newTotalPausedSeconds: Number(ticket.sla_total_paused_seconds || 0) };
        }
        const pausedMs = new Date(ticket.sla_paused_at).getTime();
        const deltaSeconds = Math.max(0, Math.round((Date.now() - pausedMs) / 1000));
        const prevTotal = Number(ticket.sla_total_paused_seconds || 0);
        const nextTotal = prevTotal + deltaSeconds;
        const shiftDate = (v) => v ? new Date(new Date(v).getTime() + deltaSeconds * 1000).toISOString() : null;
        const nextRespDue = !ticket.first_responded_at ? shiftDate(ticket.sla_response_due_at) : ticket.sla_response_due_at;
        const nextResDue = shiftDate(ticket.sla_resolution_due_at);
        const nextEscDue = shiftDate(ticket.sla_escalation_due_at);
        await tx.query(`UPDATE dairy_support_tickets
       SET sla_paused_at = NULL,
           sla_paused_reason = NULL,
           sla_total_paused_seconds = $1,
           sla_response_due_at = $2,
           sla_resolution_due_at = $3,
           sla_escalation_due_at = $4,
           updated_at = NOW()
       WHERE id = $5;`, [nextTotal, nextRespDue, nextResDue, nextEscDue, ticket.id]);
        await this.recordHistoryInTx(tx, {
            organizationId: ticket.organization_id,
            ticketId: ticket.id,
            eventType: 'SLA_RESUMED',
            actorUserId: actor.actorUserId ?? null,
            actorCustomerId: actor.actorCustomerId ?? null,
            actorActorType: actor.actorActorType,
            actorName: actor.actorName,
            actorRole: actor.actorRole,
            reason: `SLA timer resumed (+${deltaSeconds}s waiting time excluded)`,
            metadataJson: { pausedDeltaSeconds: deltaSeconds, totalPausedSeconds: nextTotal },
        });
        return { pausedDeltaSeconds: deltaSeconds, newTotalPausedSeconds: nextTotal };
    }
    async getSlaConfigs(organizationId) {
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const res = await db.query(`SELECT * FROM dairy_support_sla_configs WHERE organization_id = $1;`, [organizationId]);
        const byPriority = new Map();
        for (const r of res.rows) {
            byPriority.set(r.priority, r);
        }
        return ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((prio) => {
            const saved = byPriority.get(prio);
            const def = DEFAULT_SLA_MINUTES[prio];
            return {
                priority: prio,
                firstResponseMinutes: Number(saved?.first_response_minutes ?? def.response),
                resolutionMinutes: Number(saved?.resolution_minutes ?? def.resolution),
                escalationMinutes: Number(saved?.escalation_minutes ?? def.escalation),
                autoEscalateEnabled: saved?.auto_escalate_enabled !== false,
                warningThresholdPercent: Number(saved?.warning_threshold_percent ?? def.warningPct),
                pauseOnWaitingCustomer: saved?.pause_on_waiting_customer !== false,
            };
        });
    }
    async upsertSlaConfig(organizationId, actorId, input) {
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        await db.query(`INSERT INTO dairy_support_sla_configs (
        organization_id, priority, first_response_minutes, resolution_minutes, escalation_minutes,
        auto_escalate_enabled, warning_threshold_percent, pause_on_waiting_customer, updated_by, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
      ON CONFLICT (organization_id, priority)
      DO UPDATE SET
        first_response_minutes = EXCLUDED.first_response_minutes,
        resolution_minutes = EXCLUDED.resolution_minutes,
        escalation_minutes = EXCLUDED.escalation_minutes,
        auto_escalate_enabled = EXCLUDED.auto_escalate_enabled,
        warning_threshold_percent = EXCLUDED.warning_threshold_percent,
        pause_on_waiting_customer = EXCLUDED.pause_on_waiting_customer,
        updated_by = EXCLUDED.updated_by,
        updated_at = NOW();`, [
            organizationId,
            input.priority,
            input.firstResponseMinutes,
            input.resolutionMinutes,
            input.escalationMinutes,
            input.autoEscalateEnabled ?? true,
            input.warningThresholdPercent ?? 80,
            input.pauseOnWaitingCustomer ?? true,
            actorId,
        ]);
        return this.getSlaConfigs(organizationId);
    }
    async createTicket(organizationId, actor, input) {
        this.rejectPlatformActor(actor);
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const createdRow = await db.withTransaction(async (tx) => {
            const isFarmer = actor.actorType === 'CUSTOMER' || actor.role === 'FARMER_CUSTOMER';
            let resolvedCustomerId = null;
            let resolvedCenterId = input.centerId ?? actor.centerId ?? null;
            let requesterName = actor.fullName || 'User';
            let requesterRoleSnapshot = String(actor.role || (isFarmer ? 'FARMER_CUSTOMER' : 'STAFF')).toUpperCase();
            if (isFarmer) {
                const cust = await this.resolveCustomerIdInTx(tx, organizationId, actor.customerId || actor.userId);
                if (!cust) {
                    throw new ForbiddenError('Farmer membership not found in active dairy tenant.');
                }
                resolvedCustomerId = cust.id;
                requesterName = cust.fullName || requesterName;
                resolvedCenterId = cust.centerId || resolvedCenterId;
                requesterRoleSnapshot = 'FARMER_CUSTOMER';
            }
            else {
                const staffScope = await this.resolveStaffScopeInTx(tx, organizationId, actor);
                requesterName = staffScope.fullName;
                requesterRoleSnapshot = staffScope.effectiveRole;
                if (resolvedCenterId && !staffScope.isDairyWide && !staffScope.allowedCenterIds.includes(resolvedCenterId)) {
                    throw new ForbiddenError('Cannot create support ticket outside your assigned center.');
                }
                if (!resolvedCenterId && staffScope.allowedCenterIds.length > 0) {
                    resolvedCenterId = staffScope.allowedCenterIds[0] ?? null;
                }
            }
            if (resolvedCenterId) {
                const cCheck = await tx.query(`SELECT id FROM dairy_centers WHERE id = $1 AND organization_id = $2 LIMIT 1;`, [resolvedCenterId, organizationId]);
                if (cCheck.rows.length === 0) {
                    throw new BadRequestError('Specified centerId does not belong to this dairy organization.');
                }
            }
            const priority = String(input.priority || 'MEDIUM').toUpperCase();
            const sla = await this.getSlaConfigForPriorityInTx(tx, organizationId, priority);
            const now = Date.now();
            const responseDue = new Date(now + sla.firstResponseMinutes * 60_000).toISOString();
            const resolutionDue = new Date(now + sla.resolutionMinutes * 60_000).toISOString();
            const escalationDue = new Date(now + sla.escalationMinutes * 60_000).toISOString();
            const ticketNumber = `TKT-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${crypto
                .randomBytes(2)
                .toString('hex')
                .toUpperCase()}`;
            const ins = await tx.query(`INSERT INTO dairy_support_tickets (
          ticket_number, organization_id, center_id,
          requester_user_id, requester_customer_id, requester_actor_type, requester_role_snapshot, requester_name,
          category, subcategory, priority, status, subject, description, attachment_names,
          sla_response_due_at, sla_resolution_due_at, sla_escalation_due_at
        ) VALUES (
          $1, $2, $3,
          $4, $5, $6, $7, $8,
          $9, $10, $11, 'OPEN', $12, $13, $14::jsonb,
          $15, $16, $17
        ) RETURNING *;`, [
                ticketNumber,
                organizationId,
                resolvedCenterId,
                isFarmer ? null : actor.userId,
                resolvedCustomerId,
                isFarmer ? 'FARMER' : 'STAFF',
                requesterRoleSnapshot,
                requesterName,
                input.category,
                input.subcategory?.trim() || null,
                priority,
                input.subject.trim(),
                input.description.trim(),
                JSON.stringify(input.attachmentNames || []),
                responseDue,
                resolutionDue,
                escalationDue,
            ]);
            const tkt = ins.rows[0];
            await this.recordHistoryInTx(tx, {
                organizationId,
                ticketId: tkt.id,
                eventType: 'CREATED',
                fromStatus: null,
                toStatus: 'OPEN',
                fromPriority: null,
                toPriority: priority,
                actorUserId: isFarmer ? null : actor.userId,
                actorCustomerId: resolvedCustomerId,
                actorActorType: isFarmer ? 'FARMER' : 'DAIRY_STAFF',
                actorName: requesterName,
                actorRole: requesterRoleSnapshot,
                reason: `Ticket created (${input.category}${input.subcategory ? ` / ${input.subcategory}` : ''})`,
                metadataJson: { ticketNumber, category: input.category, priority },
            });
            await this.dispatchNotificationInTx(tx, {
                organizationId,
                ticket: tkt,
                eventType: 'TICKET_CREATED',
                dedupeKey: `TICKET_CREATED:${tkt.id}:STAFF`,
                recipientActorType: 'DAIRY_STAFF',
                title: `New Helpdesk Ticket #${ticketNumber}`,
                bodyPreview: `${requesterName} raised a ${priority} ticket: ${tkt.subject}`,
            });
            if (isFarmer && resolvedCustomerId) {
                await this.dispatchNotificationInTx(tx, {
                    organizationId,
                    ticket: tkt,
                    eventType: 'TICKET_CREATED',
                    dedupeKey: `TICKET_CREATED:${tkt.id}:FARMER`,
                    recipientActorType: 'FARMER',
                    recipientCustomerId: resolvedCustomerId,
                    title: `Support Ticket #${ticketNumber} Submitted`,
                    bodyPreview: `Your ${input.category} request "${tkt.subject}" has been logged with your dairy support team.`,
                });
            }
            return tkt;
        });
        try {
            realtimePublisher.broadcast({
                eventId: `EVT-SUP-CREATE-${createdRow.id}`,
                eventType: 'SUPPORT_TICKET_CREATED',
                schemaVersion: 1,
                organizationId,
                entityId: createdRow.id,
                aggregateVersion: 1,
                occurredAt: new Date().toISOString(),
                publishedAt: new Date().toISOString(),
                payload: { ticketId: createdRow.id, ticketNumber: createdRow.ticket_number, category: createdRow.category },
            });
        }
        catch { }
        const dto = mapTicketRow(createdRow);
        if (String(input.subcategory || '').toUpperCase() !== 'ACCOUNT_DELETION_WEB') {
            const { accountDeletionService, isAccountDeletionSupportTicketPayload } = await import('./AccountDeletionService.js');
            if (isAccountDeletionSupportTicketPayload(input)) {
                const isFarmer = actor.actorType === 'CUSTOMER' || actor.role === 'FARMER_CUSTOMER';
                await accountDeletionService.syncFromInAppSupportTicket({
                    organizationId,
                    ticket: dto,
                    actorUserId: actor.userId,
                    actorType: isFarmer ? 'CUSTOMER' : 'STAFF',
                    centerId: createdRow.center_id ? String(createdRow.center_id) : null,
                });
            }
        }
        return dto;
    }
    async listTickets(organizationId, filters) {
        if (filters?.actor)
            this.rejectPlatformActor(filters.actor);
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const isFarmer = Boolean(filters?.restrictToCustomerOrUserId) ||
            filters?.actor?.actorType === 'CUSTOMER' ||
            filters?.actor?.role === 'FARMER_CUSTOMER';
        let resolvedCustomerId = filters?.restrictToCustomerOrUserId || null;
        let staffScope = null;
        await db.withTransaction(async (tx) => {
            if (isFarmer) {
                const cust = await this.resolveCustomerIdInTx(tx, organizationId, filters?.restrictToCustomerOrUserId || filters?.actor?.customerId || filters?.actor?.userId);
                resolvedCustomerId = cust?.id || resolvedCustomerId;
            }
            else if (filters?.actor) {
                staffScope = await this.resolveStaffScopeInTx(tx, organizationId, filters.actor);
            }
        });
        const params = [organizationId];
        const conds = ['t.organization_id = $1'];
        if (isFarmer) {
            params.push(resolvedCustomerId, filters?.actor?.userId || resolvedCustomerId);
            conds.push(`(t.requester_customer_id = $${params.length - 1} OR t.requester_user_id = $${params.length})`);
        }
        else if (staffScope && !staffScope.isDairyWide) {
            const scope = staffScope;
            if (scope.allowedCenterIds.length > 0) {
                params.push(scope.allowedCenterIds, scope.userId);
                conds.push(`(t.center_id = ANY($${params.length - 1}::uuid[]) OR t.requester_user_id = $${params.length} OR t.assigned_to_user_id = $${params.length})`);
            }
            else {
                params.push(scope.userId);
                conds.push(`(t.requester_user_id = $${params.length} OR t.assigned_to_user_id = $${params.length})`);
            }
        }
        if (filters?.status && filters.status !== 'ALL') {
            const norm = normalizeTicketStatus(filters.status);
            if (norm === 'WAITING_FOR_CUSTOMER') {
                conds.push(`t.status IN ('WAITING_FOR_CUSTOMER', 'AWAITING_CUSTOMER')`);
            }
            else {
                params.push(norm);
                conds.push(`t.status = $${params.length}`);
            }
        }
        if (filters?.category && filters.category !== 'ALL') {
            params.push(filters.category);
            conds.push(`t.category = $${params.length}`);
        }
        if (filters?.priority && filters.priority !== 'ALL') {
            params.push(filters.priority);
            conds.push(`t.priority = $${params.length}`);
        }
        if (filters?.centerId && filters.centerId !== 'ALL') {
            if (staffScope && !staffScope.isDairyWide && !staffScope.allowedCenterIds.includes(filters.centerId)) {
                throw new ForbiddenError('Cannot filter helpdesk tickets outside your assigned collection center.');
            }
            params.push(filters.centerId);
            conds.push(`t.center_id = $${params.length}`);
        }
        if (filters?.assignedToMe && filters?.actor?.userId) {
            params.push(filters.actor.userId);
            conds.push(`t.assigned_to_user_id = $${params.length}`);
        }
        if (filters?.unassigned) {
            conds.push(`t.assigned_to_user_id IS NULL AND t.status NOT IN ('RESOLVED', 'CLOSED', 'REJECTED')`);
        }
        if (filters?.escalated) {
            conds.push(`(t.status = 'ESCALATED' OR t.escalation_level > 0 OR t.escalation_target <> 'NONE')`);
        }
        if (filters?.slaBreached) {
            conds.push(`t.sla_breached_flag = TRUE`);
        }
        if (filters?.search && filters.search.trim()) {
            params.push(`%${filters.search.trim().toLowerCase()}%`);
            conds.push(`(LOWER(t.ticket_number) LIKE $${params.length} OR LOWER(t.subject) LIKE $${params.length})`);
        }
        const res = await db.query(`SELECT t.*, dc.name AS center_name
       FROM dairy_support_tickets t
       LEFT JOIN dairy_centers dc ON dc.id = t.center_id
       WHERE ${conds.join(' AND ')}
       ORDER BY t.created_at DESC
       LIMIT 250;`, params);
        return res.rows.map(mapTicketRow);
    }
    async getTicketDetail(organizationId, ticketId, isFarmer, actorId, actorContext) {
        if (actorContext)
            this.rejectPlatformActor(actorContext);
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        return db.withTransaction(async (tx) => {
            const tRes = await tx.query(`SELECT t.*, dc.name AS center_name
         FROM dairy_support_tickets t
         LEFT JOIN dairy_centers dc ON dc.id = t.center_id
         WHERE t.id = $1 AND t.organization_id = $2
         LIMIT 1;`, [ticketId, organizationId]);
            if (tRes.rows.length === 0) {
                throw new NotFoundError('Support ticket not found.');
            }
            const t = tRes.rows[0];
            if (isFarmer) {
                const cust = await this.resolveCustomerIdInTx(tx, organizationId, actorContext?.customerId || actorContext?.userId || actorId);
                this.assertTicketReadWriteAccess(t, {
                    isFarmer: true,
                    userId: actorId || actorContext?.userId || '',
                    resolvedCustomerId: cust?.id || null,
                });
            }
            else if (actorContext) {
                const staffScope = await this.resolveStaffScopeInTx(tx, organizationId, actorContext);
                this.assertTicketReadWriteAccess(t, { isFarmer: false, ...staffScope });
            }
            const commentFilter = isFarmer
                ? `AND is_internal_note = FALSE AND visibility_scope = 'PUBLIC'`
                : '';
            const commentsRes = await tx.query(`SELECT * FROM dairy_support_ticket_comments
         WHERE ticket_id = $1 AND organization_id = $2 ${commentFilter}
         ORDER BY created_at ASC;`, [ticketId, organizationId]);
            const attFilter = isFarmer ? `AND is_internal_only = FALSE` : '';
            const attRes = await tx.query(`SELECT * FROM dairy_support_ticket_attachments
         WHERE ticket_id = $1 AND organization_id = $2 ${attFilter}
         ORDER BY created_at ASC;`, [ticketId, organizationId]);
            // Farmer sees milestone timeline without internal notes/internal escalation reasons
            const histFilter = isFarmer
                ? `AND event_type IN ('CREATED', 'PUBLIC_REPLY', 'STATUS_CHANGED', 'RESOLVED', 'CLOSED', 'REJECTED_DUPLICATE', 'REOPENED', 'ATTACHMENT_ADDED')`
                : '';
            const histRes = await tx.query(`SELECT * FROM dairy_support_ticket_history
         WHERE ticket_id = $1 AND organization_id = $2 ${histFilter}
         ORDER BY created_at ASC;`, [ticketId, organizationId]);
            const comments = commentsRes.rows.map(mapCommentRow);
            const attachments = attRes.rows.map(mapAttachmentRow);
            const history = histRes.rows.map(mapHistoryRow);
            return {
                ticket: { ...mapTicketRow(t), attachmentCount: attachments.length },
                comments,
                messages: comments,
                attachments,
                history,
            };
        });
    }
    async addComment(organizationId, ticketId, actor, input) {
        this.rejectPlatformActor(actor);
        const cleanMsg = String(input.message || '').trim();
        if (!cleanMsg) {
            throw new BadRequestError('Reply message cannot be empty.');
        }
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const isFarmer = actor.actorType === 'CUSTOMER' || actor.role === 'FARMER_CUSTOMER';
        const requestedInternal = Boolean(input.isInternalNote ?? input.isInternal);
        if (isFarmer && (requestedInternal || (input.visibilityScope && input.visibilityScope !== 'PUBLIC'))) {
            throw new ForbiddenError('Farmers cannot post internal staff notes.');
        }
        const visibilityScope = isFarmer
            ? 'PUBLIC'
            : input.visibilityScope || (requestedInternal ? 'INTERNAL_DAIRY' : 'PUBLIC');
        const isInternalNote = visibilityScope !== 'PUBLIC';
        const saved = await db.withTransaction(async (tx) => {
            const tRes = await tx.query(`SELECT * FROM dairy_support_tickets WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [ticketId, organizationId]);
            if (tRes.rows.length === 0)
                throw new NotFoundError('Support ticket not found.');
            const t = tRes.rows[0];
            const curStatus = normalizeTicketStatus(t.status);
            let senderName = actor.fullName || (isFarmer ? 'Farmer Producer' : 'Dairy Staff');
            let senderRole = String(actor.role || (isFarmer ? 'FARMER_CUSTOMER' : 'STAFF')).toUpperCase();
            let resolvedCustomerId = null;
            if (isFarmer) {
                const cust = await this.resolveCustomerIdInTx(tx, organizationId, actor.customerId || actor.userId);
                this.assertTicketReadWriteAccess(t, {
                    isFarmer: true,
                    userId: actor.userId,
                    resolvedCustomerId: cust?.id || null,
                });
                resolvedCustomerId = cust?.id || null;
                senderName = cust?.fullName || senderName;
                senderRole = 'FARMER_CUSTOMER';
            }
            else {
                const staffScope = await this.resolveStaffScopeInTx(tx, organizationId, actor);
                this.assertTicketReadWriteAccess(t, { isFarmer: false, ...staffScope });
                senderName = staffScope.fullName;
                senderRole = staffScope.effectiveRole;
            }
            if (curStatus === 'CLOSED' || curStatus === 'REJECTED') {
                throw new ConflictError(`Cannot post reply to a ${curStatus} ticket. Reopen the ticket first if permitted.`);
            }
            const ins = await tx.query(`INSERT INTO dairy_support_ticket_comments (
          ticket_id, organization_id, author_user_id, author_customer_id,
          sender_actor_type, author_name, author_role, message,
          is_internal_note, visibility_scope, attachment_names
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb) RETURNING *;`, [
                ticketId,
                organizationId,
                isFarmer ? null : actor.userId,
                resolvedCustomerId,
                isFarmer ? 'FARMER' : 'DAIRY_STAFF',
                senderName,
                senderRole,
                cleanMsg,
                isInternalNote,
                visibilityScope,
                JSON.stringify(input.attachmentNames || []),
            ]);
            const comment = ins.rows[0];
            // Update SLA & ticket status timestamps cleanly
            let nextStatus = curStatus;
            const updates = ['updated_at = NOW()', 'last_message_by_actor_type = $1'];
            const vals = [isFarmer ? 'FARMER' : 'DAIRY_STAFF'];
            if (!isFarmer && !isInternalNote) {
                updates.push('last_public_reply_at = NOW()');
                if (!t.first_responded_at) {
                    updates.push('first_responded_at = NOW()', `first_responded_by_user_id = $${vals.length + 1}`);
                    vals.push(actor.userId);
                }
                if (curStatus === 'OPEN' || curStatus === 'ASSIGNED') {
                    nextStatus = 'IN_PROGRESS';
                }
            }
            else if (isFarmer && curStatus === 'WAITING_FOR_CUSTOMER') {
                // Farmer replied -> resume SLA & transition WAITING_FOR_CUSTOMER -> IN_PROGRESS
                await this.resumeSlaInTx(tx, t, {
                    actorActorType: 'FARMER',
                    actorCustomerId: resolvedCustomerId,
                    actorName: senderName,
                    actorRole: senderRole,
                });
                nextStatus = 'IN_PROGRESS';
            }
            if (nextStatus !== curStatus) {
                updates.push(`status = $${vals.length + 1}`);
                vals.push(nextStatus);
                await this.recordHistoryInTx(tx, {
                    organizationId,
                    ticketId,
                    eventType: 'STATUS_CHANGED',
                    fromStatus: curStatus,
                    toStatus: nextStatus,
                    actorUserId: isFarmer ? null : actor.userId,
                    actorCustomerId: resolvedCustomerId,
                    actorActorType: isFarmer ? 'FARMER' : 'DAIRY_STAFF',
                    actorName: senderName,
                    actorRole: senderRole,
                    reason: isFarmer ? 'Customer replied; ticket resumed to IN_PROGRESS' : 'Staff public response initiated active work',
                });
            }
            vals.push(ticketId, organizationId);
            await tx.query(`UPDATE dairy_support_tickets SET ${updates.join(', ')} WHERE id = $${vals.length - 1} AND organization_id = $${vals.length};`, vals);
            await this.recordHistoryInTx(tx, {
                organizationId,
                ticketId,
                eventType: isInternalNote ? 'INTERNAL_NOTE' : 'PUBLIC_REPLY',
                actorUserId: isFarmer ? null : actor.userId,
                actorCustomerId: resolvedCustomerId,
                actorActorType: isFarmer ? 'FARMER' : 'DAIRY_STAFF',
                actorName: senderName,
                actorRole: senderRole,
                reason: isInternalNote ? `Internal note (${visibilityScope}) added` : 'Public reply posted',
                metadataJson: { commentId: comment.id, visibilityScope },
            });
            const dedupeBase = input.idempotencyKey?.trim() || comment.id;
            if (!isFarmer && !isInternalNote && t.requester_customer_id) {
                await this.dispatchNotificationInTx(tx, {
                    organizationId,
                    ticket: t,
                    eventType: 'PUBLIC_REPLY',
                    dedupeKey: `REPLY:${t.id}:${dedupeBase}:FARMER`,
                    recipientActorType: 'FARMER',
                    recipientCustomerId: t.requester_customer_id,
                    title: `New Reply on Ticket #${t.ticket_number}`,
                    bodyPreview: `${senderName}: ${cleanMsg.slice(0, 140)}`,
                    isInternalOrRestricted: false,
                });
            }
            else if (isFarmer) {
                await this.dispatchNotificationInTx(tx, {
                    organizationId,
                    ticket: t,
                    eventType: 'PUBLIC_REPLY',
                    dedupeKey: `REPLY:${t.id}:${dedupeBase}:STAFF`,
                    recipientActorType: 'DAIRY_STAFF',
                    recipientUserId: t.assigned_to_user_id ?? null,
                    title: `Farmer Replied on #${t.ticket_number}`,
                    bodyPreview: `${senderName}: ${cleanMsg.slice(0, 140)}`,
                });
            }
            return comment;
        });
        return mapCommentRow(saved);
    }
    async updateTicketWorkflow(organizationId, ticketId, actorOrId, patch) {
        const actor = typeof actorOrId === 'string'
            ? { userId: actorOrId, actorType: 'STAFF' }
            : actorOrId;
        this.rejectPlatformActor(actor);
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const updatedRow = await db.withTransaction(async (tx) => {
            const staffScope = await this.resolveStaffScopeInTx(tx, organizationId, actor);
            const tRes = await tx.query(`SELECT * FROM dairy_support_tickets WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [ticketId, organizationId]);
            if (tRes.rows.length === 0)
                throw new NotFoundError('Support ticket not found.');
            const cur = tRes.rows[0];
            this.assertTicketReadWriteAccess(cur, { isFarmer: false, ...staffScope });
            const curStatus = normalizeTicketStatus(cur.status);
            let nextStatus = patch.status ? normalizeTicketStatus(patch.status) : curStatus;
            // Reject direct jump out of terminal states via generic PATCH; force dedicated reopen endpoint
            if ((curStatus === 'RESOLVED' || curStatus === 'CLOSED' || curStatus === 'REJECTED') && patch.status) {
                if (nextStatus !== curStatus && !ALLOWED_STATUS_TRANSITIONS[curStatus]?.has(nextStatus)) {
                    throw new ConflictError(`Invalid ticket status transition from ${curStatus} to ${nextStatus}. Use explicit reopen flow when permitted.`);
                }
            }
            // Assignment / reassignment
            let nextAssignedId = cur.assigned_to_user_id ?? null;
            let nextAssignedName = cur.assigned_to_name ?? null;
            let assignedNow = false;
            if (patch.assignedToUserId !== undefined) {
                if (patch.assignedToUserId === null) {
                    nextAssignedId = null;
                    nextAssignedName = null;
                }
                else {
                    const assigneeRes = await tx.query(`SELECT id, organization_id, full_name, role, user_role, status
             FROM users WHERE id = $1 AND organization_id = $2 LIMIT 1;`, [patch.assignedToUserId, organizationId]);
                    if (assigneeRes.rows.length === 0) {
                        throw new BadRequestError('Assigned staff user does not exist in this dairy organization.');
                    }
                    const assignee = assigneeRes.rows[0];
                    const assigneeRole = String(assignee.user_role || assignee.role || '').toUpperCase();
                    if (assigneeRole === 'FARMER_CUSTOMER' || PLATFORM_ROLES.has(assigneeRole)) {
                        throw new ForbiddenError('Tickets cannot be assigned directly to farmers or platform admins via dairy queue.');
                    }
                    if (String(assignee.status || 'ACTIVE').toUpperCase() !== 'ACTIVE') {
                        throw new BadRequestError('Cannot assign ticket to an inactive staff member.');
                    }
                    // Non-owner roles pinned to centers cannot receive assignments outside their assigned center
                    if (cur.center_id && !ALWAYS_DAIRY_WIDE_ROLES.has(assigneeRole)) {
                        const allAssigns = await tx.query(`SELECT center_id FROM user_center_assignments WHERE user_id = $1;`, [assignee.id]);
                        const canCrossCenter = UNPINNED_DAIRY_WIDE_ROLES.has(assigneeRole) && allAssigns.rows.length === 0;
                        const assignedToTicketCenter = allAssigns.rows.some((r) => String(r.center_id).toLowerCase() === String(cur.center_id).toLowerCase());
                        if (!canCrossCenter && !assignedToTicketCenter) {
                            throw new ForbiddenError('Target assignee is not assigned to the ticket collection center.');
                        }
                    }
                    nextAssignedId = assignee.id;
                    nextAssignedName = patch.assignedToName?.trim() || assignee.full_name;
                    assignedNow = true;
                }
            }
            // Priority update
            let nextPriority = cur.priority;
            let priorityChanged = false;
            let nextRespDue = cur.sla_response_due_at;
            let nextResDue = cur.sla_resolution_due_at;
            let nextEscDue = cur.sla_escalation_due_at;
            if (patch.priority && patch.priority !== cur.priority) {
                nextPriority = patch.priority;
                priorityChanged = true;
                const sla = await this.getSlaConfigForPriorityInTx(tx, organizationId, nextPriority);
                const createdMs = new Date(cur.created_at).getTime() + Number(cur.sla_total_paused_seconds || 0) * 1000;
                if (!cur.first_responded_at) {
                    nextRespDue = new Date(createdMs + sla.firstResponseMinutes * 60_000).toISOString();
                }
                nextResDue = new Date(createdMs + sla.resolutionMinutes * 60_000).toISOString();
                nextEscDue = new Date(createdMs + sla.escalationMinutes * 60_000).toISOString();
            }
            // Escalation (Internal OR Platform Queue)
            let escLevel = Number(cur.escalation_level || 0);
            let escalatedAt = cur.escalated_at;
            let escTarget = cur.escalation_target || 'NONE';
            let escalatedToPlatformAt = cur.escalated_to_platform_at;
            let platformQueueStatus = cur.platform_queue_status;
            let escReason = cur.escalation_reason;
            const wantsPlatformEscalation = patch.escalationTarget === 'PLATFORM';
            if (wantsPlatformEscalation &&
                !ALWAYS_DAIRY_WIDE_ROLES.has(staffScope.effectiveRole) &&
                !UNPINNED_DAIRY_WIDE_ROLES.has(staffScope.effectiveRole) &&
                staffScope.effectiveRole !== 'CENTER_MANAGER') {
                throw new ForbiddenError('Only Dairy Owner, Admin, or Center Manager can escalate tickets to Platform Support.');
            }
            if (patch.escalate || wantsPlatformEscalation) {
                if (['RESOLVED', 'CLOSED', 'REJECTED'].includes(curStatus)) {
                    throw new ConflictError(`Cannot escalate ticket in ${curStatus} state.`);
                }
                const reasonText = String(patch.escalationReason || patch.reason || '').trim();
                if (reasonText.length < 3) {
                    throw new BadRequestError('Escalation reason (minimum 3 characters) is required.');
                }
                nextStatus = 'ESCALATED';
                escLevel += 1;
                escalatedAt = new Date().toISOString();
                escReason = reasonText;
                escTarget = wantsPlatformEscalation ? 'PLATFORM' : patch.escalationTarget || 'INTERNAL';
                if (escTarget === 'PLATFORM') {
                    escalatedToPlatformAt = escalatedToPlatformAt || new Date().toISOString();
                    platformQueueStatus = platformQueueStatus || 'PENDING';
                }
            }
            else if (assignedNow && nextStatus === 'OPEN') {
                nextStatus = 'IN_PROGRESS';
            }
            // Validate state machine transition if status changed
            if (nextStatus !== curStatus) {
                const allowed = ALLOWED_STATUS_TRANSITIONS[curStatus];
                if (!allowed || !allowed.has(nextStatus)) {
                    throw new ConflictError(`Transition from ${curStatus} to ${nextStatus} is not permitted.`);
                }
            }
            // Validate mandatory reason for REJECTED or duplicate closure
            if (nextStatus === 'REJECTED') {
                const rejReason = String(patch.reason || patch.resolutionSummary || '').trim();
                if (rejReason.length < 3) {
                    throw new BadRequestError('Rejection or duplicate closure reason (minimum 3 characters) is required.');
                }
            }
            // SLA Pause / Resume transitions
            if (nextStatus === 'WAITING_FOR_CUSTOMER' && curStatus !== 'WAITING_FOR_CUSTOMER') {
                await this.pauseSlaInTx(tx, cur, {
                    actorActorType: 'DAIRY_STAFF',
                    actorUserId: staffScope.userId,
                    actorName: staffScope.fullName,
                    actorRole: staffScope.effectiveRole,
                });
            }
            else if (curStatus === 'WAITING_FOR_CUSTOMER' && nextStatus !== 'WAITING_FOR_CUSTOMER') {
                const resumed = await this.resumeSlaInTx(tx, cur, {
                    actorActorType: 'DAIRY_STAFF',
                    actorUserId: staffScope.userId,
                    actorName: staffScope.fullName,
                    actorRole: staffScope.effectiveRole,
                });
                if (!cur.first_responded_at && nextRespDue) {
                    nextRespDue = new Date(new Date(nextRespDue).getTime() + resumed.pausedDeltaSeconds * 1000).toISOString();
                }
                if (nextResDue) {
                    nextResDue = new Date(new Date(nextResDue).getTime() + resumed.pausedDeltaSeconds * 1000).toISOString();
                }
                if (nextEscDue) {
                    nextEscDue = new Date(new Date(nextEscDue).getTime() + resumed.pausedDeltaSeconds * 1000).toISOString();
                }
            }
            const resolvedAt = nextStatus === 'RESOLVED' ? new Date().toISOString() : cur.resolved_at;
            const closedAt = nextStatus === 'CLOSED' || nextStatus === 'REJECTED' ? new Date().toISOString() : cur.closed_at;
            const resolutionSummary = nextStatus === 'RESOLVED'
                ? patch.resolutionSummary?.trim() || patch.reason?.trim() || cur.resolution_summary || 'Resolved by dairy staff'
                : cur.resolution_summary;
            const closureReason = nextStatus === 'CLOSED' ? patch.reason?.trim() || patch.resolutionSummary?.trim() || cur.closure_reason || null : cur.closure_reason;
            const rejectionReason = nextStatus === 'REJECTED' ? patch.reason?.trim() || patch.resolutionSummary?.trim() || cur.rejection_reason : cur.rejection_reason;
            const upd = await tx.query(`UPDATE dairy_support_tickets
         SET status = $1,
             priority = $2,
             priority_updated_at = CASE WHEN $3 THEN NOW() ELSE priority_updated_at END,
             assigned_to_user_id = $4,
             assigned_to_name = $5,
             assigned_at = CASE WHEN $6 THEN NOW() ELSE assigned_at END,
             assigned_by_user_id = CASE WHEN $6 THEN $7 ELSE assigned_by_user_id END,
             escalation_level = $8,
             escalation_target = $9,
             escalation_reason = $10,
             escalated_at = $11,
             escalated_by_user_id = CASE WHEN $12 THEN $7 ELSE escalated_by_user_id END,
             escalated_to_platform_at = $13,
             platform_queue_status = $14,
             resolved_at = $15,
             resolved_by_user_id = CASE WHEN $16 THEN $7 ELSE resolved_by_user_id END,
             resolved_by_name = CASE WHEN $16 THEN $17 ELSE resolved_by_name END,
             resolution_summary = $18,
             closed_at = $19,
             closed_by_user_id = CASE WHEN $20 THEN $7 ELSE closed_by_user_id END,
             closure_reason = $21,
             rejection_reason = $22,
             duplicate_of_ticket_id = COALESCE($23, duplicate_of_ticket_id),
             sla_response_due_at = $24,
             sla_resolution_due_at = $25,
             sla_escalation_due_at = $26,
             updated_at = NOW()
         WHERE id = $27 AND organization_id = $28
         RETURNING *;`, [
                nextStatus,
                nextPriority,
                priorityChanged,
                nextAssignedId,
                nextAssignedName,
                assignedNow,
                staffScope.userId,
                escLevel,
                escTarget,
                escReason ?? null,
                escalatedAt,
                Boolean(patch.escalate || wantsPlatformEscalation),
                escalatedToPlatformAt,
                platformQueueStatus,
                resolvedAt,
                nextStatus === 'RESOLVED' && curStatus !== 'RESOLVED',
                staffScope.fullName,
                resolutionSummary,
                closedAt,
                (nextStatus === 'CLOSED' || nextStatus === 'REJECTED') && !['CLOSED', 'REJECTED'].includes(curStatus),
                closureReason,
                rejectionReason,
                patch.duplicateOfTicketId ?? null,
                nextRespDue,
                nextResDue,
                nextEscDue,
                ticketId,
                organizationId,
            ]);
            const saved = upd.rows[0];
            if (assignedNow) {
                await this.recordHistoryInTx(tx, {
                    organizationId,
                    ticketId,
                    eventType: cur.assigned_to_user_id ? 'REASSIGNED' : 'ASSIGNED',
                    fromAssigneeId: cur.assigned_to_user_id ?? null,
                    fromAssigneeName: cur.assigned_to_name ?? null,
                    toAssigneeId: nextAssignedId,
                    toAssigneeName: nextAssignedName,
                    actorUserId: staffScope.userId,
                    actorActorType: 'DAIRY_STAFF',
                    actorName: staffScope.fullName,
                    actorRole: staffScope.effectiveRole,
                    reason: patch.reason?.trim() || `Assigned to ${nextAssignedName || 'staff member'}`,
                });
                await this.dispatchNotificationInTx(tx, {
                    organizationId,
                    ticket: saved,
                    eventType: 'ASSIGNED',
                    dedupeKey: `ASSIGNED:${ticketId}:${patch.idempotencyKey || nextAssignedId || 'NONE'}:${saved.updated_at}`,
                    recipientActorType: 'DAIRY_STAFF',
                    recipientUserId: nextAssignedId,
                    title: `Ticket #${saved.ticket_number} Assigned to You`,
                    bodyPreview: `${saved.subject} (${saved.priority})`,
                });
            }
            if (priorityChanged) {
                await this.recordHistoryInTx(tx, {
                    organizationId,
                    ticketId,
                    eventType: 'PRIORITY_CHANGED',
                    fromPriority: cur.priority,
                    toPriority: nextPriority,
                    actorUserId: staffScope.userId,
                    actorActorType: 'DAIRY_STAFF',
                    actorName: staffScope.fullName,
                    actorRole: staffScope.effectiveRole,
                    reason: patch.reason?.trim() || `Priority updated ${cur.priority} -> ${nextPriority}`,
                });
            }
            if (patch.escalate || wantsPlatformEscalation) {
                await this.recordHistoryInTx(tx, {
                    organizationId,
                    ticketId,
                    eventType: escTarget === 'PLATFORM' ? 'ESCALATED_PLATFORM' : 'ESCALATED_INTERNAL',
                    fromStatus: curStatus,
                    toStatus: 'ESCALATED',
                    actorUserId: staffScope.userId,
                    actorActorType: 'DAIRY_STAFF',
                    actorName: staffScope.fullName,
                    actorRole: staffScope.effectiveRole,
                    reason: escReason,
                    metadataJson: { escalationLevel: escLevel, escalationTarget: escTarget },
                });
                // Public safe trace note for visibility
                await tx.query(`INSERT INTO dairy_support_ticket_comments (
            ticket_id, organization_id, author_user_id, sender_actor_type,
            author_name, author_role, message, is_internal_note, visibility_scope
          ) VALUES ($1, $2, $3, 'SYSTEM', 'Escalation Workflow', $4, $5, FALSE, $6);`, [
                    ticketId,
                    organizationId,
                    staffScope.userId,
                    staffScope.effectiveRole,
                    escTarget === 'PLATFORM'
                        ? `Ticket escalated to Platform Support Queue (Level ${escLevel}): ${escReason}`
                        : `Ticket escalated internally (Level ${escLevel}): ${escReason}`,
                    escTarget === 'PLATFORM' ? 'PLATFORM_SHARED' : 'PUBLIC',
                ]);
                await this.dispatchNotificationInTx(tx, {
                    organizationId,
                    ticket: saved,
                    eventType: 'ESCALATED',
                    dedupeKey: `ESCALATED:${ticketId}:L${escLevel}:${escTarget}`,
                    recipientActorType: escTarget === 'PLATFORM' ? 'PLATFORM_SUPPORT' : 'DAIRY_STAFF',
                    title: `Ticket #${saved.ticket_number} Escalated (${escTarget})`,
                    bodyPreview: `${saved.subject} escalated to ${escTarget} support queue.`,
                });
            }
            if (nextStatus !== curStatus && !(patch.escalate || wantsPlatformEscalation)) {
                const histEvent = nextStatus === 'RESOLVED'
                    ? 'RESOLVED'
                    : nextStatus === 'CLOSED'
                        ? 'CLOSED'
                        : nextStatus === 'REJECTED'
                            ? 'REJECTED_DUPLICATE'
                            : 'STATUS_CHANGED';
                await this.recordHistoryInTx(tx, {
                    organizationId,
                    ticketId,
                    eventType: histEvent,
                    fromStatus: curStatus,
                    toStatus: nextStatus,
                    actorUserId: staffScope.userId,
                    actorActorType: 'DAIRY_STAFF',
                    actorName: staffScope.fullName,
                    actorRole: staffScope.effectiveRole,
                    reason: patch.reason?.trim() || patch.resolutionSummary?.trim() || `Status changed ${curStatus} -> ${nextStatus}`,
                });
            }
            if (nextStatus === 'RESOLVED' && curStatus !== 'RESOLVED' && saved.requester_customer_id) {
                await this.dispatchNotificationInTx(tx, {
                    organizationId,
                    ticket: saved,
                    eventType: 'RESOLVED',
                    dedupeKey: `RESOLVED:${ticketId}:R${saved.reopen_count || 0}`,
                    recipientActorType: 'FARMER',
                    recipientCustomerId: saved.requester_customer_id,
                    title: `Ticket #${saved.ticket_number} Resolved`,
                    bodyPreview: resolutionSummary || 'Your dairy support ticket has been marked as resolved.',
                });
            }
            if (nextStatus === 'CLOSED' && curStatus !== 'CLOSED' && saved.requester_customer_id) {
                await this.dispatchNotificationInTx(tx, {
                    organizationId,
                    ticket: saved,
                    eventType: 'CLOSED',
                    dedupeKey: `CLOSED:${ticketId}:R${saved.reopen_count || 0}`,
                    recipientActorType: 'FARMER',
                    recipientCustomerId: saved.requester_customer_id,
                    title: `Ticket #${saved.ticket_number} Closed`,
                    bodyPreview: closureReason || 'Support ticket confirmed closed.',
                });
            }
            return saved;
        });
        return mapTicketRow(updatedRow);
    }
    async closeTicketByActor(organizationId, ticketId, actor, reason) {
        this.rejectPlatformActor(actor);
        const isFarmer = actor.actorType === 'CUSTOMER' || actor.role === 'FARMER_CUSTOMER';
        if (!isFarmer) {
            return this.updateTicketWorkflow(organizationId, ticketId, actor, {
                status: 'CLOSED',
                reason: reason?.trim() || 'Closed by dairy staff',
            });
        }
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const closedRow = await db.withTransaction(async (tx) => {
            const cust = await this.resolveCustomerIdInTx(tx, organizationId, actor.customerId || actor.userId);
            const tRes = await tx.query(`SELECT * FROM dairy_support_tickets WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [ticketId, organizationId]);
            if (tRes.rows.length === 0)
                throw new NotFoundError('Support ticket not found.');
            const cur = tRes.rows[0];
            this.assertTicketReadWriteAccess(cur, {
                isFarmer: true,
                userId: actor.userId,
                resolvedCustomerId: cust?.id || null,
            });
            const curStatus = normalizeTicketStatus(cur.status);
            if (curStatus === 'CLOSED')
                return cur;
            if (curStatus !== 'RESOLVED' && curStatus !== 'OPEN' && curStatus !== 'WAITING_FOR_CUSTOMER') {
                throw new ConflictError(`Farmers can confirm closure on RESOLVED or OPEN tickets (current: ${curStatus}).`);
            }
            if (curStatus === 'WAITING_FOR_CUSTOMER') {
                await this.resumeSlaInTx(tx, cur, {
                    actorActorType: 'FARMER',
                    actorCustomerId: cust?.id || null,
                    actorName: cust?.fullName || actor.fullName || 'Farmer',
                    actorRole: 'FARMER_CUSTOMER',
                });
            }
            const closeReason = reason?.trim() || 'Farmer confirmed resolution and closed ticket';
            const upd = await tx.query(`UPDATE dairy_support_tickets
         SET status = 'CLOSED', closed_at = NOW(), closed_by_customer_id = $1, closure_reason = $2, updated_at = NOW()
         WHERE id = $3 AND organization_id = $4 RETURNING *;`, [cust?.id || null, closeReason, ticketId, organizationId]);
            const saved = upd.rows[0];
            await this.recordHistoryInTx(tx, {
                organizationId,
                ticketId,
                eventType: 'CLOSED',
                fromStatus: curStatus,
                toStatus: 'CLOSED',
                actorCustomerId: cust?.id || null,
                actorActorType: 'FARMER',
                actorName: cust?.fullName || actor.fullName || 'Farmer',
                actorRole: 'FARMER_CUSTOMER',
                reason: closeReason,
            });
            return saved;
        });
        return mapTicketRow(closedRow);
    }
    async reopenTicket(organizationId, ticketId, actor, reason) {
        this.rejectPlatformActor(actor);
        const cleanReason = String(reason || '').trim();
        if (cleanReason.length < 3) {
            throw new BadRequestError('Explicit reopen reason (minimum 3 characters) is required.');
        }
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const isFarmer = actor.actorType === 'CUSTOMER' || actor.role === 'FARMER_CUSTOMER';
        const reopenedRow = await db.withTransaction(async (tx) => {
            const tRes = await tx.query(`SELECT * FROM dairy_support_tickets WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [ticketId, organizationId]);
            if (tRes.rows.length === 0)
                throw new NotFoundError('Support ticket not found.');
            const cur = tRes.rows[0];
            const curStatus = normalizeTicketStatus(cur.status);
            let actorName = actor.fullName || 'User';
            let actorRole = String(actor.role || 'STAFF').toUpperCase();
            let resolvedCustomerId = null;
            if (isFarmer) {
                const cust = await this.resolveCustomerIdInTx(tx, organizationId, actor.customerId || actor.userId);
                this.assertTicketReadWriteAccess(cur, {
                    isFarmer: true,
                    userId: actor.userId,
                    resolvedCustomerId: cust?.id || null,
                });
                resolvedCustomerId = cust?.id || null;
                actorName = cust?.fullName || actorName;
                actorRole = 'FARMER_CUSTOMER';
                // Policy: Farmers cannot reopen REJECTED duplicate tickets, or tickets closed > 30 days ago
                if (curStatus === 'REJECTED') {
                    throw new ForbiddenError('Rejected/duplicate tickets cannot be reopened by farmers.');
                }
                if (!['RESOLVED', 'CLOSED'].includes(curStatus)) {
                    throw new ConflictError(`Ticket is already active (${curStatus}).`);
                }
                if (curStatus === 'CLOSED' && cur.closed_at) {
                    const daysSinceClose = (Date.now() - new Date(cur.closed_at).getTime()) / 86_400_000;
                    if (daysSinceClose > 30) {
                        throw new ForbiddenError('Closed tickets older than 30 days require raising a new follow-up ticket.');
                    }
                }
            }
            else {
                const staffScope = await this.resolveStaffScopeInTx(tx, organizationId, actor);
                this.assertTicketReadWriteAccess(cur, { isFarmer: false, ...staffScope });
                actorName = staffScope.fullName;
                actorRole = staffScope.effectiveRole;
                if (!['RESOLVED', 'CLOSED', 'REJECTED'].includes(curStatus)) {
                    throw new ConflictError(`Only RESOLVED, CLOSED, or REJECTED tickets can be reopened (current: ${curStatus}).`);
                }
            }
            const nextStatus = cur.assigned_to_user_id ? 'IN_PROGRESS' : 'OPEN';
            const nextReopenCount = Number(cur.reopen_count || 0) + 1;
            const upd = await tx.query(`UPDATE dairy_support_tickets
         SET status = $1,
             reopened_at = NOW(),
             reopened_by_user_id = $2,
             reopened_by_customer_id = $3,
             reopened_by_name = $4,
             reopen_count = $5,
             updated_at = NOW()
         WHERE id = $6 AND organization_id = $7 RETURNING *;`, [
                nextStatus,
                isFarmer ? null : actor.userId,
                resolvedCustomerId,
                actorName,
                nextReopenCount,
                ticketId,
                organizationId,
            ]);
            const saved = upd.rows[0];
            await this.recordHistoryInTx(tx, {
                organizationId,
                ticketId,
                eventType: 'REOPENED',
                fromStatus: curStatus,
                toStatus: nextStatus,
                actorUserId: isFarmer ? null : actor.userId,
                actorCustomerId: resolvedCustomerId,
                actorActorType: isFarmer ? 'FARMER' : 'DAIRY_STAFF',
                actorName,
                actorRole,
                reason: cleanReason,
                metadataJson: { reopenCount: nextReopenCount },
            });
            await this.dispatchNotificationInTx(tx, {
                organizationId,
                ticket: saved,
                eventType: 'REOPENED',
                dedupeKey: `REOPENED:${ticketId}:R${nextReopenCount}`,
                recipientActorType: 'DAIRY_STAFF',
                recipientUserId: saved.assigned_to_user_id ?? null,
                title: `Ticket #${saved.ticket_number} Reopened`,
                bodyPreview: `${actorName} reopened #${saved.ticket_number}: ${cleanReason}`,
            });
            return saved;
        });
        return mapTicketRow(reopenedRow);
    }
    async uploadAttachment(organizationId, ticketId, actor, input) {
        this.rejectPlatformActor(actor);
        const isFarmer = actor.actorType === 'CUSTOMER' || actor.role === 'FARMER_CUSTOMER';
        if (isFarmer && input.isInternalOnly) {
            throw new ForbiddenError('Farmers cannot upload internal-only attachments.');
        }
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        // Verify access and store file cleanly before recording metadata inside transaction
        const ticketCheck = await db.withTransaction(async (tx) => {
            const tRes = await tx.query(`SELECT * FROM dairy_support_tickets WHERE id = $1 AND organization_id = $2 LIMIT 1;`, [ticketId, organizationId]);
            if (tRes.rows.length === 0)
                throw new NotFoundError('Support ticket not found.');
            const t = tRes.rows[0];
            let actorName = actor.fullName || 'User';
            let actorRole = String(actor.role || (isFarmer ? 'FARMER_CUSTOMER' : 'STAFF')).toUpperCase();
            let resolvedCustomerId = null;
            if (isFarmer) {
                const cust = await this.resolveCustomerIdInTx(tx, organizationId, actor.customerId || actor.userId);
                this.assertTicketReadWriteAccess(t, {
                    isFarmer: true,
                    userId: actor.userId,
                    resolvedCustomerId: cust?.id || null,
                });
                resolvedCustomerId = cust?.id || null;
                actorName = cust?.fullName || actorName;
                actorRole = 'FARMER_CUSTOMER';
            }
            else {
                const staffScope = await this.resolveStaffScopeInTx(tx, organizationId, actor);
                this.assertTicketReadWriteAccess(t, { isFarmer: false, ...staffScope });
                actorName = staffScope.fullName;
                actorRole = staffScope.effectiveRole;
            }
            return { ticket: t, actorName, actorRole, resolvedCustomerId };
        });
        const stored = await SupportAttachmentStorage.storeAttachment({
            organizationId,
            ticketId,
            filename: input.filename,
            mimeType: input.mimeType,
            contentBase64: input.contentBase64,
        });
        const row = await db.withTransaction(async (tx) => {
            const ins = await tx.query(`INSERT INTO dairy_support_ticket_attachments (
          organization_id, ticket_id, comment_id, storage_key, original_filename,
          mime_type, byte_size, checksum_sha256, uploader_user_id, uploader_customer_id,
          uploader_actor_type, uploader_name, uploader_role, validation_state, validation_reason, is_internal_only
        ) VALUES (
          $1, $2, $3, $4, $5,
          $6, $7, $8, $9, $10,
          $11, $12, $13, $14, $15, $16
        ) RETURNING *;`, [
                organizationId,
                ticketId,
                input.commentId || null,
                stored.storageKey,
                stored.originalFilename,
                stored.mimeType,
                stored.byteSize,
                stored.checksumSha256,
                isFarmer ? null : actor.userId,
                ticketCheck.resolvedCustomerId,
                isFarmer ? 'FARMER' : 'DAIRY_STAFF',
                ticketCheck.actorName,
                ticketCheck.actorRole,
                stored.validationState,
                stored.validationReason,
                Boolean(input.isInternalOnly),
            ]);
            // Also append safe display filename into ticket attachment_names ONLY when NOT internal-only
            if (!input.isInternalOnly) {
                const existingNames = parseJsonArray(ticketCheck.ticket.attachment_names);
                if (!existingNames.includes(stored.originalFilename)) {
                    existingNames.push(stored.originalFilename);
                    await tx.query(`UPDATE dairy_support_tickets SET attachment_names = $1::jsonb, updated_at = NOW() WHERE id = $2;`, [JSON.stringify(existingNames), ticketId]);
                }
            }
            await this.recordHistoryInTx(tx, {
                organizationId,
                ticketId,
                eventType: 'ATTACHMENT_ADDED',
                actorUserId: isFarmer ? null : actor.userId,
                actorCustomerId: ticketCheck.resolvedCustomerId,
                actorActorType: isFarmer ? 'FARMER' : 'DAIRY_STAFF',
                actorName: ticketCheck.actorName,
                actorRole: ticketCheck.actorRole,
                reason: `Uploaded attachment ${stored.originalFilename} (${stored.mimeType}, ${stored.byteSize} bytes)`,
                metadataJson: { attachmentId: ins.rows[0].id, isInternalOnly: Boolean(input.isInternalOnly) },
            });
            return ins.rows[0];
        });
        return mapAttachmentRow(row);
    }
    async getAuthorizedAttachmentDownload(organizationId, ticketId, attachmentId, actor, signedToken) {
        this.rejectPlatformActor(actor);
        const isFarmer = actor.actorType === 'CUSTOMER' || actor.role === 'FARMER_CUSTOMER';
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const att = await db.withTransaction(async (tx) => {
            const tRes = await tx.query(`SELECT * FROM dairy_support_tickets WHERE id = $1 AND organization_id = $2 LIMIT 1;`, [ticketId, organizationId]);
            if (tRes.rows.length === 0)
                throw new NotFoundError('Support ticket not found.');
            const t = tRes.rows[0];
            if (isFarmer) {
                const cust = await this.resolveCustomerIdInTx(tx, organizationId, actor.customerId || actor.userId);
                this.assertTicketReadWriteAccess(t, {
                    isFarmer: true,
                    userId: actor.userId,
                    resolvedCustomerId: cust?.id || null,
                });
            }
            else {
                const staffScope = await this.resolveStaffScopeInTx(tx, organizationId, actor);
                this.assertTicketReadWriteAccess(t, { isFarmer: false, ...staffScope });
            }
            const aRes = await tx.query(`SELECT * FROM dairy_support_ticket_attachments
         WHERE id = $1 AND ticket_id = $2 AND organization_id = $3 LIMIT 1;`, [attachmentId, ticketId, organizationId]);
            if (aRes.rows.length === 0)
                throw new NotFoundError('Attachment not found.');
            const row = aRes.rows[0];
            if (isFarmer && row.is_internal_only) {
                throw new ForbiddenError('Internal staff attachments cannot be accessed by farmers.');
            }
            if (row.validation_state === 'QUARANTINED' || row.validation_state === 'REJECTED') {
                throw new ForbiddenError(`Attachment is ${row.validation_state} and cannot be downloaded.`);
            }
            return row;
        });
        if (signedToken) {
            SupportAttachmentStorage.verifySignedDownloadToken(signedToken, {
                attachmentId,
                organizationId,
                ticketId,
            });
        }
        const buffer = await SupportAttachmentStorage.getAttachmentBuffer(att.storage_key);
        if (!buffer) {
            throw new NotFoundError('Attachment object payload could not be located in storage.');
        }
        const signed = SupportAttachmentStorage.createSignedDownloadToken({
            attachmentId,
            organizationId,
            ticketId,
            actorId: actor.userId,
        });
        const extSignedUrl = await SupportAttachmentStorage.createExternalSignedUrl(att.storage_key);
        return {
            metadata: {
                ...mapAttachmentRow(att),
                signedUrl: extSignedUrl ||
                    `/api/v1/support/tickets/${ticketId}/attachments/${attachmentId}/download?token=${encodeURIComponent(signed.token)}`,
            },
            buffer,
            signedUrl: extSignedUrl ||
                `/api/v1/support/tickets/${ticketId}/attachments/${attachmentId}/download?token=${encodeURIComponent(signed.token)}`,
        };
    }
    async createSignedAttachmentUrl(organizationId, ticketId, attachmentId, actor) {
        this.rejectPlatformActor(actor);
        const isFarmer = actor.actorType === 'CUSTOMER' || actor.role === 'FARMER_CUSTOMER';
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const att = await db.withTransaction(async (tx) => {
            const tRes = await tx.query(`SELECT * FROM dairy_support_tickets WHERE id = $1 AND organization_id = $2 LIMIT 1;`, [ticketId, organizationId]);
            if (tRes.rows.length === 0)
                throw new NotFoundError('Support ticket not found.');
            const t = tRes.rows[0];
            if (isFarmer) {
                const cust = await this.resolveCustomerIdInTx(tx, organizationId, actor.customerId || actor.userId);
                this.assertTicketReadWriteAccess(t, {
                    isFarmer: true,
                    userId: actor.userId,
                    resolvedCustomerId: cust?.id || null,
                });
            }
            else {
                const staffScope = await this.resolveStaffScopeInTx(tx, organizationId, actor);
                this.assertTicketReadWriteAccess(t, { isFarmer: false, ...staffScope });
            }
            const aRes = await tx.query(`SELECT * FROM dairy_support_ticket_attachments
         WHERE id = $1 AND ticket_id = $2 AND organization_id = $3 LIMIT 1;`, [attachmentId, ticketId, organizationId]);
            if (aRes.rows.length === 0)
                throw new NotFoundError('Attachment not found.');
            if (isFarmer && aRes.rows[0].is_internal_only) {
                throw new ForbiddenError('Restricted internal attachment URL cannot be issued to farmers.');
            }
            return aRes.rows[0];
        });
        const signed = SupportAttachmentStorage.createSignedDownloadToken({
            attachmentId,
            organizationId,
            ticketId,
            actorId: actor.userId,
        });
        const ext = await SupportAttachmentStorage.createExternalSignedUrl(att.storage_key);
        return {
            attachmentId,
            signedUrl: ext ||
                `/api/v1/support/tickets/${ticketId}/attachments/${attachmentId}/download?token=${encodeURIComponent(signed.token)}`,
            expiresAt: signed.expiresAt,
        };
    }
    async insertSlaBreachEventIfNewInTx(tx, params) {
        const existing = await tx.query(`SELECT id FROM dairy_support_sla_breach_events
       WHERE organization_id = $1 AND ticket_id = $2 AND breach_type = $3 LIMIT 1;`, [params.organizationId, params.ticketId, params.breachType]);
        if (existing.rows.length > 0) {
            return false;
        }
        const ins = await tx.query(`INSERT INTO dairy_support_sla_breach_events (
        organization_id, ticket_id, breach_type, due_at, detected_at, elapsed_active_minutes, paused_seconds
      ) VALUES ($1, $2, $3, $4, NOW(), $5, $6)
      ON CONFLICT (organization_id, ticket_id, breach_type) DO NOTHING RETURNING id;`, [
            params.organizationId,
            params.ticketId,
            params.breachType,
            params.dueAtIso,
            params.activeElapsedMinutes,
            params.pausedSeconds,
        ]);
        return ins.rows.length > 0;
    }
    async evaluateSlaBreaches(organizationId, nowOverrideMs, options) {
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const nowMs = nowOverrideMs ?? Date.now();
        const slas = await this.getSlaConfigs(organizationId);
        const slaByPrio = new Map(slas.map((s) => [s.priority, s]));
        let warningsRecorded = 0;
        let breachesRecorded = 0;
        await db.withTransaction(async (tx) => {
            const ticketParams = [organizationId];
            let centerClause = '';
            if (options?.actor) {
                const staffScope = await this.resolveStaffScopeInTx(tx, organizationId, options.actor);
                const canEvaluate = checkEffectivePermission(staffScope.effectiveRole, options.actor.permissions ?? undefined, 'helpdesk:manage');
                if (!canEvaluate) {
                    throw new ForbiddenError('Manual SLA evaluation requires helpdesk:manage permission.');
                }
                if (!staffScope.isDairyWide) {
                    throw new ForbiddenError('Organization-wide authorization is required for manual SLA breach evaluation.');
                }
                if (options.centerId) {
                    const parsedCenter = parseRequestedCenterParam(options.centerId, false);
                    if (parsedCenter.requestedCenterId) {
                        if (!isValidUuid(parsedCenter.requestedCenterId)) {
                            throw new BadRequestError('Invalid centerId parameter format.');
                        }
                        const belongs = await verifyCenterBelongsToOrg(parsedCenter.requestedCenterId, organizationId, tx);
                        if (!belongs) {
                            throw new ForbiddenError('Requested collection center does not belong to your dairy organization or is inactive.');
                        }
                        ticketParams.push(parsedCenter.requestedCenterId);
                        centerClause = ` AND center_id = $${ticketParams.length}`;
                    }
                }
            }
            const openTickets = await tx.query(`SELECT * FROM dairy_support_tickets
         WHERE organization_id = $1${centerClause}
           AND status NOT IN ('RESOLVED', 'CLOSED', 'REJECTED', 'WAITING_FOR_CUSTOMER', 'AWAITING_CUSTOMER')
           AND sla_paused_at IS NULL
         FOR UPDATE;`, ticketParams);
            for (const t of openTickets.rows) {
                const cfg = slaByPrio.get(t.priority) || {
                    priority: t.priority,
                    firstResponseMinutes: 240,
                    resolutionMinutes: 1440,
                    escalationMinutes: 720,
                    warningThresholdPercent: 80,
                };
                const createdMs = new Date(t.created_at).getTime() + Number(t.sla_total_paused_seconds || 0) * 1000;
                const respDueMs = t.sla_response_due_at ? new Date(t.sla_response_due_at).getTime() : createdMs + cfg.firstResponseMinutes * 60_000;
                const resDueMs = t.sla_resolution_due_at ? new Date(t.sla_resolution_due_at).getTime() : createdMs + cfg.resolutionMinutes * 60_000;
                const activeElapsedMinutes = Math.max(0, Math.round((nowMs - createdMs) / 60_000));
                const pausedSeconds = Number(t.sla_total_paused_seconds || 0);
                // 1. Response SLA Breach
                if (!t.first_responded_at && nowMs > respDueMs) {
                    const inserted = await this.insertSlaBreachEventIfNewInTx(tx, {
                        organizationId,
                        ticketId: t.id,
                        breachType: 'RESPONSE_BREACHED',
                        dueAtIso: new Date(respDueMs).toISOString(),
                        activeElapsedMinutes,
                        pausedSeconds,
                    });
                    if (inserted) {
                        breachesRecorded += 1;
                        await tx.query(`UPDATE dairy_support_tickets
               SET sla_response_breached_at = COALESCE(sla_response_breached_at, NOW()),
                   sla_breached_flag = TRUE,
                   updated_at = NOW()
               WHERE id = $1;`, [t.id]);
                        await this.recordHistoryInTx(tx, {
                            organizationId,
                            ticketId: t.id,
                            eventType: 'SLA_BREACHED',
                            actorActorType: 'SYSTEM',
                            actorName: 'SLA Monitor',
                            actorRole: 'SYSTEM',
                            reason: `First response SLA breached (${t.priority})`,
                        });
                        await this.dispatchNotificationInTx(tx, {
                            organizationId,
                            ticket: t,
                            eventType: 'SLA_BREACHED',
                            dedupeKey: `SLA_RESPONSE_BREACHED:${t.id}`,
                            recipientActorType: 'DAIRY_STAFF',
                            recipientUserId: t.assigned_to_user_id ?? null,
                            title: `SLA Response Breached: #${t.ticket_number}`,
                            bodyPreview: `First response target exceeded on ${t.priority} ticket "${t.subject}".`,
                        });
                    }
                }
                // 2. Resolution SLA Breach
                if (nowMs > resDueMs) {
                    const inserted = await this.insertSlaBreachEventIfNewInTx(tx, {
                        organizationId,
                        ticketId: t.id,
                        breachType: 'RESOLUTION_BREACHED',
                        dueAtIso: new Date(resDueMs).toISOString(),
                        activeElapsedMinutes,
                        pausedSeconds,
                    });
                    if (inserted) {
                        breachesRecorded += 1;
                        await tx.query(`UPDATE dairy_support_tickets
               SET sla_resolution_breached_at = COALESCE(sla_resolution_breached_at, NOW()),
                   sla_breached_flag = TRUE,
                   updated_at = NOW()
               WHERE id = $1;`, [t.id]);
                        await this.recordHistoryInTx(tx, {
                            organizationId,
                            ticketId: t.id,
                            eventType: 'SLA_BREACHED',
                            actorActorType: 'SYSTEM',
                            actorName: 'SLA Monitor',
                            actorRole: 'SYSTEM',
                            reason: `Resolution SLA breached (${t.priority})`,
                        });
                        await this.dispatchNotificationInTx(tx, {
                            organizationId,
                            ticket: t,
                            eventType: 'SLA_BREACHED',
                            dedupeKey: `SLA_RESOLUTION_BREACHED:${t.id}`,
                            recipientActorType: 'DAIRY_STAFF',
                            recipientUserId: t.assigned_to_user_id ?? null,
                            title: `SLA Resolution Breached: #${t.ticket_number}`,
                            bodyPreview: `Resolution deadline exceeded on "${t.subject}".`,
                        });
                    }
                }
                else {
                    // 3. Resolution SLA Warning threshold (e.g. >= 80% elapsed)
                    const totalWindowMs = Math.max(60_000, resDueMs - createdMs);
                    const pct = Math.floor(((nowMs - createdMs) / totalWindowMs) * 100);
                    if (pct >= Number(cfg.warningThresholdPercent ?? 80)) {
                        const insertedWarn = await this.insertSlaBreachEventIfNewInTx(tx, {
                            organizationId,
                            ticketId: t.id,
                            breachType: 'RESOLUTION_WARNING',
                            dueAtIso: new Date(resDueMs).toISOString(),
                            activeElapsedMinutes,
                            pausedSeconds,
                        });
                        if (insertedWarn) {
                            warningsRecorded += 1;
                            await tx.query(`UPDATE dairy_support_tickets SET sla_breach_warning_sent_at = COALESCE(sla_breach_warning_sent_at, NOW()) WHERE id = $1;`, [t.id]);
                            await this.dispatchNotificationInTx(tx, {
                                organizationId,
                                ticket: t,
                                eventType: 'SLA_BREACH_WARNING',
                                dedupeKey: `SLA_WARNING:${t.id}`,
                                recipientActorType: 'DAIRY_STAFF',
                                recipientUserId: t.assigned_to_user_id ?? null,
                                title: `SLA Breach Warning: #${t.ticket_number}`,
                                bodyPreview: `Ticket "${t.subject}" has consumed >=${cfg.warningThresholdPercent ?? 80}% of its SLA window.`,
                            });
                        }
                    }
                }
            }
        });
        return { warningsRecorded, breachesRecorded };
    }
    async emitNotificationWithDedupe(organizationId, ticketId, params) {
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        return db.withTransaction(async (tx) => {
            const tRes = await tx.query(`SELECT * FROM dairy_support_tickets WHERE id = $1 AND organization_id = $2 LIMIT 1;`, [ticketId, organizationId]);
            if (tRes.rows.length === 0)
                throw new NotFoundError('Support ticket not found.');
            return this.dispatchNotificationInTx(tx, {
                organizationId,
                ticket: tRes.rows[0],
                ...params,
            });
        });
    }
    async listStaffNotifications(organizationId, userId) {
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const params = [organizationId];
        const userFilter = userId ? (params.push(userId), `AND (recipient_user_id IS NULL OR recipient_user_id = $${params.length})`) : '';
        const res = await db.query(`SELECT * FROM dairy_support_notifications_log
       WHERE organization_id = $1
         AND recipient_actor_type = 'DAIRY_STAFF'
         ${userFilter}
       ORDER BY created_at DESC LIMIT 50;`, params);
        return res.rows.map((r) => ({
            id: r.id,
            ticketId: r.ticket_id,
            eventType: r.event_type,
            title: r.title,
            bodyPreview: r.body_preview,
            isRead: Boolean(r.is_read),
            createdAt: toIso(r.created_at),
        }));
    }
    async listKbArticles(organizationId, category, search) {
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const params = [organizationId];
        let catSql = '';
        if (category && category !== 'ALL') {
            params.push(category);
            catSql = ` AND category = $${params.length}`;
        }
        const custom = await db.query(`SELECT * FROM dairy_kb_articles WHERE organization_id = $1 AND is_published = TRUE ${catSql} ORDER BY created_at DESC;`, params);
        const mapped = custom.rows.map((r) => ({
            id: r.id,
            category: r.category,
            subcategory: r.subcategory ?? null,
            title: r.title,
            titleMr: r.title_mr || r.title,
            body: r.body,
            bodyMr: r.body_mr || r.body,
            tags: parseJsonArray(r.tags),
            source: 'DAIRY',
        }));
        const all = [
            ...mapped,
            ...BUILTIN_FAQ_ARTICLES.filter((a) => !category || category === 'ALL' || a.category === category).map((a) => ({
                ...a,
                source: 'BUILT_IN',
            })),
        ];
        if (search && search.trim()) {
            const q = search.trim().toLowerCase();
            return all.filter((a) => a.title.toLowerCase().includes(q) ||
                a.body.toLowerCase().includes(q) ||
                (a.titleMr && a.titleMr.toLowerCase().includes(q)) ||
                a.tags.some((tg) => tg.toLowerCase().includes(q)));
        }
        return all;
    }
    async createKbArticle(organizationId, actorId, input) {
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const res = await db.query(`INSERT INTO dairy_kb_articles (
        organization_id, category, subcategory, title, title_mr, body, body_mr, tags, is_published, created_by
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, TRUE, $9) RETURNING *;`, [
            organizationId,
            input.category,
            input.subcategory?.trim() || null,
            input.title.trim(),
            input.titleMr?.trim() || null,
            input.body.trim(),
            input.bodyMr?.trim() || null,
            JSON.stringify(input.tags || []),
            actorId,
        ]);
        return res.rows[0];
    }
    /**
     * Read-only Support SLA analytics query.
     * Never performs SLA breach writes, ticket mutations, history inserts, or notification dispatches.
     * Always enforces server-side actor and center scope via resolveStaffScopeInTx.
     */
    async getAnalytics(organizationId, filters) {
        if (!filters?.actor) {
            throw new ForbiddenError('Authenticated staff actor context is required for support analytics.');
        }
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const staffScope = await db.withTransaction(async (tx) => this.resolveStaffScopeInTx(tx, organizationId, filters.actor));
        const perms = filters.actor.permissions ?? undefined;
        const hasAnalyticsPermission = checkEffectivePermission(staffScope.effectiveRole, perms, 'helpdesk:manage') ||
            checkEffectivePermission(staffScope.effectiveRole, perms, 'reports:dairy_read');
        if (!hasAnalyticsPermission) {
            throw new ForbiddenError('Missing required server-issued permission for support SLA analytics.');
        }
        const { requestedAll, requestedCenterId } = parseRequestedCenterParam(filters.centerId, Boolean(filters.requestedAll));
        if (requestedAll && !staffScope.isDairyWide) {
            throw new ForbiddenError('Center-scoped staff cannot request organization-wide support analytics.');
        }
        let scopedCenterIds = null;
        if (!staffScope.isDairyWide) {
            if (staffScope.allowedCenterIds.length === 0) {
                throw new ForbiddenError('No active collection-center assignment found for support analytics.');
            }
            if (requestedCenterId) {
                if (!isValidUuid(requestedCenterId)) {
                    throw new BadRequestError('Invalid centerId parameter format.');
                }
                const matchedCenter = staffScope.allowedCenterIds.find((id) => id.toLowerCase() === requestedCenterId.toLowerCase());
                if (!matchedCenter) {
                    throw new ForbiddenError('Access denied: requested collection center is outside your assignment.');
                }
                scopedCenterIds = [matchedCenter];
            }
            else {
                scopedCenterIds = [...staffScope.allowedCenterIds];
            }
        }
        else if (requestedCenterId) {
            if (!isValidUuid(requestedCenterId)) {
                throw new BadRequestError('Invalid centerId parameter format.');
            }
            const belongs = await verifyCenterBelongsToOrg(requestedCenterId, organizationId, db);
            if (!belongs) {
                throw new ForbiddenError('Requested collection center does not belong to your dairy organization or is inactive.');
            }
            scopedCenterIds = [requestedCenterId];
        }
        const params = [organizationId];
        const conds = ['t.organization_id = $1'];
        if (scopedCenterIds !== null) {
            conds.push('t.center_id IS NOT NULL');
            conds.push(buildSqlInClause('t.center_id::text', scopedCenterIds, params));
        }
        if (filters?.fromDate) {
            params.push(filters.fromDate);
            conds.push(`t.created_at::date >= $${params.length}::date`);
        }
        if (filters?.toDate) {
            params.push(filters.toDate);
            conds.push(`t.created_at::date <= $${params.length}::date`);
        }
        const ticketsRes = await db.query(`SELECT t.*, COALESCE(dc.name, 'All / Unassigned Center') AS center_name
       FROM dairy_support_tickets t
       LEFT JOIN dairy_centers dc ON dc.id = t.center_id
       WHERE ${conds.join(' AND ')}
       ORDER BY t.created_at DESC;`, params);
        const byStatus = {};
        const prioMap = new Map();
        const catMap = new Map();
        const centerMap = new Map();
        let slaBreached = 0;
        let respBreached = 0;
        let resBreached = 0;
        let platformEscalated = 0;
        let respMinutesSum = 0;
        let respCount = 0;
        let resMinutesSum = 0;
        let resCount = 0;
        const nowMs = Date.now();
        for (const r of ticketsRes.rows) {
            const status = normalizeTicketStatus(r.status);
            byStatus[status] = (byStatus[status] || 0) + 1;
            if (r.escalation_target === 'PLATFORM')
                platformEscalated += 1;
            const respDueMs = r.sla_response_due_at ? new Date(r.sla_response_due_at).getTime() : 0;
            const resDueMs = r.sla_resolution_due_at ? new Date(r.sla_resolution_due_at).getTime() : 0;
            const doneMs = r.resolved_at ? new Date(r.resolved_at).getTime() : nowMs;
            const isPaused = Boolean(r.sla_paused_at) || status === 'WAITING_FOR_CUSTOMER';
            const isRespBreach = Boolean(r.sla_response_breached_at) ||
                (!r.first_responded_at && !isPaused && respDueMs > 0 && nowMs > respDueMs) ||
                (r.first_responded_at && respDueMs > 0 && new Date(r.first_responded_at).getTime() > respDueMs);
            const isResBreach = Boolean(r.sla_resolution_breached_at) ||
                (!['RESOLVED', 'CLOSED', 'REJECTED'].includes(status) && !isPaused && resDueMs > 0 && nowMs > resDueMs) ||
                (r.resolved_at && resDueMs > 0 && doneMs > resDueMs);
            const isBreached = Boolean(r.sla_breached_flag) || isRespBreach || isResBreach;
            if (isBreached)
                slaBreached += 1;
            if (isRespBreach)
                respBreached += 1;
            if (isResBreach)
                resBreached += 1;
            if (r.first_responded_at) {
                const mins = Math.max(0, (new Date(r.first_responded_at).getTime() - new Date(r.created_at).getTime()) / 60_000);
                respMinutesSum += mins;
                respCount += 1;
            }
            if (r.resolved_at) {
                const pausedMs = Number(r.sla_total_paused_seconds || 0) * 1000;
                const mins = Math.max(0, (new Date(r.resolved_at).getTime() - new Date(r.created_at).getTime() - pausedMs) / 60_000);
                resMinutesSum += mins;
                resCount += 1;
            }
            const pCur = prioMap.get(r.priority) ?? { priority: r.priority, count: 0, breachedCount: 0 };
            pCur.count += 1;
            if (isBreached)
                pCur.breachedCount += 1;
            prioMap.set(r.priority, pCur);
            const cCur = catMap.get(r.category) ?? { category: r.category, count: 0 };
            cCur.count += 1;
            catMap.set(r.category, cCur);
            const ctrKey = r.center_id || 'ALL';
            const ctrCur = centerMap.get(ctrKey) ?? {
                centerId: r.center_id ?? null,
                centerName: r.center_name,
                count: 0,
                breachedCount: 0,
            };
            ctrCur.count += 1;
            if (isBreached)
                ctrCur.breachedCount += 1;
            centerMap.set(ctrKey, ctrCur);
        }
        const breachParams = [organizationId];
        const breachConds = ['b.organization_id = $1', 't.organization_id = $1'];
        if (scopedCenterIds !== null) {
            breachConds.push('t.center_id IS NOT NULL');
            breachConds.push(buildSqlInClause('t.center_id::text', scopedCenterIds, breachParams));
        }
        const breachRes = await db.query(`SELECT b.*, t.ticket_number
       FROM dairy_support_sla_breach_events b
       JOIN dairy_support_tickets t ON t.id = b.ticket_id
       WHERE ${breachConds.join(' AND ')}
       ORDER BY b.detected_at DESC LIMIT 25;`, breachParams);
        return {
            totalTickets: ticketsRes.rows.length,
            openCount: (byStatus['OPEN'] || 0) + (byStatus['ASSIGNED'] || 0) + (byStatus['IN_PROGRESS'] || 0),
            inProgressCount: byStatus['IN_PROGRESS'] || 0,
            waitingForCustomerCount: byStatus['WAITING_FOR_CUSTOMER'] || 0,
            escalatedCount: byStatus['ESCALATED'] || 0,
            platformEscalatedCount: platformEscalated,
            resolvedCount: (byStatus['RESOLVED'] || 0) + (byStatus['CLOSED'] || 0),
            closedCount: byStatus['CLOSED'] || 0,
            rejectedCount: byStatus['REJECTED'] || 0,
            slaBreachedCount: slaBreached,
            responseBreachedCount: respBreached,
            resolutionBreachedCount: resBreached,
            avgFirstResponseMinutes: respCount > 0 ? Math.round((respMinutesSum / respCount) * 100) / 100 : 0,
            avgResolutionMinutes: resCount > 0 ? Math.round((resMinutesSum / resCount) * 100) / 100 : 0,
            byStatus,
            byPriority: Array.from(prioMap.values()),
            byCategory: Array.from(catMap.values()),
            byCenter: Array.from(centerMap.values()),
            recentBreaches: breachRes.rows.map((b) => ({
                id: b.id,
                ticketId: b.ticket_id,
                ticketNumber: b.ticket_number,
                breachType: b.breach_type,
                dueAt: toIso(b.due_at),
                detectedAt: toIso(b.detected_at),
                elapsedActiveMinutes: Number(b.elapsed_active_minutes || 0),
            })),
        };
    }
    // ============================================================================
    // SEPARATE PLATFORM SUPPORT WORKFLOW (ONLY FOR SUPER_ADMIN / PLATFORM_OPERATOR)
    // Strictly isolated: never touches financial ledgers, customer banks, or diagnostics!
    // ============================================================================
    async listActiveDairyDirectoryForPlatform() {
        const cp = tenantDbManager.getControlPlaneDb();
        const res = await cp.query(`SELECT id, name, code FROM organizations WHERE UPPER(COALESCE(status, 'ACTIVE')) IN ('ACTIVE', 'PROVISIONED');`);
        return res.rows.filter((d) => !tenantDbManager.isPlatformFederationDairy(d.id));
    }
    async listPlatformEscalatedTickets(filters) {
        const dairies = await this.listActiveDairyDirectoryForPlatform();
        const targetDairies = filters?.dairyId ? dairies.filter((d) => d.id === filters.dairyId) : dairies;
        const out = [];
        for (const dairy of targetDairies) {
            try {
                const db = await tenantDbManager.getStrictTenantDb(dairy.id);
                const params = [dairy.id];
                const conds = [`organization_id = $1`, `escalation_target = 'PLATFORM'`];
                if (filters?.priority && filters.priority !== 'ALL') {
                    params.push(filters.priority);
                    conds.push(`priority = $${params.length}`);
                }
                if (filters?.platformQueueStatus && filters.platformQueueStatus !== 'ALL') {
                    params.push(filters.platformQueueStatus);
                    conds.push(`platform_queue_status = $${params.length}`);
                }
                const tRes = await db.query(`SELECT id, ticket_number, organization_id, category, subcategory, priority, status,
                  platform_queue_status, platform_team, platform_assigned_user_id, platform_assigned_name,
                  subject, description, requester_actor_type, requester_role_snapshot,
                  escalation_level, escalation_reason, escalated_to_platform_at,
                  platform_resolved_at, platform_resolution_note,
                  sla_response_due_at, sla_resolution_due_at, sla_breached_flag, created_at, updated_at
           FROM dairy_support_tickets
           WHERE ${conds.join(' AND ')}
           ORDER BY escalated_to_platform_at DESC NULLS LAST, created_at DESC;`, params);
                for (const r of tRes.rows) {
                    out.push({
                        id: r.id,
                        ticketNumber: r.ticket_number,
                        organizationId: dairy.id,
                        dairyName: dairy.name,
                        dairyCode: dairy.code ?? null,
                        category: r.category,
                        subcategory: r.subcategory ?? null,
                        priority: r.priority,
                        status: normalizeTicketStatus(r.status),
                        platformQueueStatus: r.platform_queue_status || 'PENDING',
                        platformTeam: r.platform_team ?? null,
                        platformAssignedUserId: r.platform_assigned_user_id ?? null,
                        platformAssignedName: r.platform_assigned_name ?? null,
                        subject: r.subject,
                        description: r.description,
                        requesterActorType: r.requester_actor_type || 'STAFF',
                        requesterRoleSnapshot: r.requester_role_snapshot || 'STAFF',
                        // Masked safe requester label (never exposes farmer phone/bank/Aadhaar/financials)
                        requesterLabel: r.requester_actor_type === 'FARMER' ? 'Dairy Farmer Producer (Redacted)' : `Dairy ${r.requester_role_snapshot || 'Staff'}`,
                        escalationLevel: Number(r.escalation_level || 1),
                        escalationReason: r.escalation_reason ?? null,
                        escalatedToPlatformAt: toNullableIso(r.escalated_to_platform_at),
                        platformResolvedAt: toNullableIso(r.platform_resolved_at),
                        platformResolutionNote: r.platform_resolution_note ?? null,
                        slaResponseDueAt: toNullableIso(r.sla_response_due_at),
                        slaResolutionDueAt: toNullableIso(r.sla_resolution_due_at),
                        slaBreachedFlag: Boolean(r.sla_breached_flag),
                        createdAt: toIso(r.created_at),
                        updatedAt: toIso(r.updated_at),
                    });
                }
            }
            catch {
                // Skip dairies without helpdesk tables or inaccessible isolated nodes safely
            }
        }
        return out.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    }
    async getPlatformTicketDetail(organizationId, ticketId) {
        if (tenantDbManager.isPlatformFederationDairy(organizationId)) {
            throw new NotFoundError('Platform-escalated ticket not found.');
        }
        const dairies = await this.listActiveDairyDirectoryForPlatform();
        const dairy = dairies.find((d) => d.id === organizationId);
        if (!dairy) {
            throw new NotFoundError('Target dairy not found.');
        }
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const tRes = await db.query(`SELECT id, ticket_number, organization_id, category, subcategory, priority, status,
              platform_queue_status, platform_team, platform_assigned_user_id, platform_assigned_name,
              subject, description, requester_actor_type, requester_role_snapshot,
              escalation_level, escalation_reason, escalated_to_platform_at,
              platform_resolved_at, platform_resolution_note,
              sla_response_due_at, sla_resolution_due_at, sla_breached_flag, created_at, updated_at
       FROM dairy_support_tickets
       WHERE id = $1 AND organization_id = $2 AND escalation_target = 'PLATFORM'
       LIMIT 1;`, [ticketId, organizationId]);
        if (tRes.rows.length === 0) {
            throw new NotFoundError('Ticket is not routed to Platform Support queue.');
        }
        const r = tRes.rows[0];
        // Only PUBLIC & PLATFORM_SHARED messages visible (dairy INTERNAL_DAIRY notes stay hidden from platform support!)
        const msgRes = await db.query(`SELECT * FROM dairy_support_ticket_comments
       WHERE ticket_id = $1 AND organization_id = $2
         AND visibility_scope IN ('PUBLIC', 'PLATFORM_SHARED')
       ORDER BY created_at ASC;`, [ticketId, organizationId]);
        const histRes = await db.query(`SELECT * FROM dairy_support_ticket_history
       WHERE ticket_id = $1 AND organization_id = $2
         AND event_type <> 'INTERNAL_NOTE'
       ORDER BY created_at ASC;`, [ticketId, organizationId]);
        const attRes = await db.query(`SELECT * FROM dairy_support_ticket_attachments
       WHERE ticket_id = $1 AND organization_id = $2 AND is_internal_only = FALSE
       ORDER BY created_at ASC;`, [ticketId, organizationId]);
        return {
            ticket: {
                id: r.id,
                ticketNumber: r.ticket_number,
                organizationId: dairy.id,
                dairyName: dairy.name,
                dairyCode: dairy.code ?? null,
                category: r.category,
                subcategory: r.subcategory ?? null,
                priority: r.priority,
                status: normalizeTicketStatus(r.status),
                platformQueueStatus: r.platform_queue_status || 'PENDING',
                platformTeam: r.platform_team ?? null,
                platformAssignedUserId: r.platform_assigned_user_id ?? null,
                platformAssignedName: r.platform_assigned_name ?? null,
                subject: r.subject,
                description: r.description,
                requesterActorType: r.requester_actor_type || 'STAFF',
                requesterRoleSnapshot: r.requester_role_snapshot || 'STAFF',
                requesterLabel: r.requester_actor_type === 'FARMER' ? 'Dairy Farmer Producer (Redacted)' : `Dairy ${r.requester_role_snapshot || 'Staff'}`,
                escalationLevel: Number(r.escalation_level || 1),
                escalationReason: r.escalation_reason ?? null,
                escalatedToPlatformAt: toNullableIso(r.escalated_to_platform_at),
                platformResolvedAt: toNullableIso(r.platform_resolved_at),
                platformResolutionNote: r.platform_resolution_note ?? null,
                slaResponseDueAt: toNullableIso(r.sla_response_due_at),
                slaResolutionDueAt: toNullableIso(r.sla_resolution_due_at),
                slaBreachedFlag: Boolean(r.sla_breached_flag),
                createdAt: toIso(r.created_at),
                updatedAt: toIso(r.updated_at),
            },
            messages: msgRes.rows.map((row) => {
                const mapped = mapCommentRow(row);
                if (mapped.senderActorType === 'FARMER') {
                    return {
                        ...mapped,
                        authorCustomerId: null,
                        senderName: 'Dairy Farmer Producer (Redacted)',
                        authorName: 'Dairy Farmer Producer (Redacted)',
                    };
                }
                return mapped;
            }),
            history: histRes.rows.map((row) => {
                const mapped = mapHistoryRow(row);
                if (mapped.actorActorType === 'FARMER') {
                    return {
                        ...mapped,
                        actorName: 'Dairy Farmer Producer (Redacted)',
                    };
                }
                return mapped;
            }),
            attachments: attRes.rows.map((row) => {
                const mapped = mapAttachmentRow(row);
                if (mapped.uploaderActorType === 'FARMER') {
                    return {
                        ...mapped,
                        uploaderName: 'Dairy Farmer Producer (Redacted)',
                    };
                }
                return mapped;
            }),
        };
    }
    async replyFromPlatformSupport(organizationId, ticketId, platformActor, input) {
        const cleanMsg = String(input.message || '').trim();
        if (!cleanMsg)
            throw new BadRequestError('Platform reply message cannot be empty.');
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const actorName = platformActor.fullName || 'Platform Support Engineer';
        const actorRole = String(platformActor.role || 'SUPER_ADMIN').toUpperCase();
        return db.withTransaction(async (tx) => {
            const tRes = await tx.query(`SELECT * FROM dairy_support_tickets
         WHERE id = $1 AND organization_id = $2 AND escalation_target = 'PLATFORM'
         LIMIT 1 FOR UPDATE;`, [ticketId, organizationId]);
            if (tRes.rows.length === 0) {
                throw new NotFoundError('Ticket is not routed to Platform Support queue.');
            }
            const t = tRes.rows[0];
            const curStatus = normalizeTicketStatus(t.status);
            if (['CLOSED', 'REJECTED'].includes(curStatus)) {
                throw new ConflictError(`Cannot post platform reply to ${curStatus} ticket.`);
            }
            const scope = input.shareWithDairyOnly ? 'PLATFORM_SHARED' : 'PUBLIC';
            const ins = await tx.query(`INSERT INTO dairy_support_ticket_comments (
          ticket_id, organization_id, author_user_id, sender_actor_type,
          author_name, author_role, message, is_internal_note, visibility_scope, request_info_flag
        ) VALUES ($1, $2, NULL, 'PLATFORM_SUPPORT', $3, $4, $5, $6, $7, $8) RETURNING *;`, [
                ticketId,
                organizationId,
                actorName,
                actorRole,
                cleanMsg,
                scope !== 'PUBLIC',
                scope,
                Boolean(input.requestAdditionalInfo),
            ]);
            const nextQueueStatus = input.requestAdditionalInfo ? 'INFO_REQUESTED' : 'ACKNOWLEDGED';
            await tx.query(`UPDATE dairy_support_tickets
         SET platform_queue_status = $1,
             platform_assigned_name = COALESCE(platform_assigned_name, $2),
             first_responded_at = COALESCE(first_responded_at, NOW()),
             last_public_reply_at = CASE WHEN $3 = 'PUBLIC' THEN NOW() ELSE last_public_reply_at END,
             last_message_by_actor_type = 'PLATFORM_SUPPORT',
             updated_at = NOW()
         WHERE id = $4;`, [nextQueueStatus, actorName, scope, ticketId]);
            await this.recordHistoryInTx(tx, {
                organizationId,
                ticketId,
                eventType: input.requestAdditionalInfo ? 'INFO_REQUESTED' : scope === 'PUBLIC' ? 'PUBLIC_REPLY' : 'PLATFORM_ASSIGNED',
                actorActorType: 'PLATFORM_SUPPORT',
                actorName,
                actorRole,
                reason: input.requestAdditionalInfo ? 'Platform Support requested additional details' : 'Platform Support posted reply',
                metadataJson: { commentId: ins.rows[0].id, visibilityScope: scope },
            });
            return mapCommentRow(ins.rows[0]);
        });
    }
    async escalatePlatformTeam(organizationId, ticketId, platformActor, input) {
        const cleanReason = String(input.reason || '').trim();
        if (cleanReason.length < 5)
            throw new BadRequestError('Platform team escalation reason is required.');
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const actorName = platformActor.fullName || 'Platform Support Engineer';
        const actorRole = String(platformActor.role || 'SUPER_ADMIN').toUpperCase();
        await db.withTransaction(async (tx) => {
            const tRes = await tx.query(`SELECT * FROM dairy_support_tickets
         WHERE id = $1 AND organization_id = $2 AND escalation_target = 'PLATFORM'
         LIMIT 1 FOR UPDATE;`, [ticketId, organizationId]);
            if (tRes.rows.length === 0)
                throw new NotFoundError('Ticket is not routed to Platform Support queue.');
            const t = tRes.rows[0];
            const nextLevel = Number(t.escalation_level || 1) + 1;
            await tx.query(`UPDATE dairy_support_tickets
         SET platform_queue_status = 'ESCALATED_TEAM',
             platform_team = $1,
             escalation_level = $2,
             updated_at = NOW()
         WHERE id = $3;`, [input.platformTeam, nextLevel, ticketId]);
            await this.recordHistoryInTx(tx, {
                organizationId,
                ticketId,
                eventType: 'PLATFORM_ESCALATED',
                actorActorType: 'PLATFORM_SUPPORT',
                actorName,
                actorRole,
                reason: `Routed to ${input.platformTeam}: ${cleanReason}`,
                metadataJson: { platformTeam: input.platformTeam, escalationLevel: nextLevel },
            });
        });
        return this.getPlatformTicketDetail(organizationId, ticketId);
    }
    async resolvePlatformTicket(organizationId, ticketId, platformActor, resolutionNote) {
        const cleanNote = String(resolutionNote || '').trim();
        if (cleanNote.length < 5)
            throw new BadRequestError('Resolution note (minimum 5 characters) is required.');
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const actorName = platformActor.fullName || 'Platform Support Engineer';
        const actorRole = String(platformActor.role || 'SUPER_ADMIN').toUpperCase();
        await db.withTransaction(async (tx) => {
            const tRes = await tx.query(`SELECT * FROM dairy_support_tickets
         WHERE id = $1 AND organization_id = $2 AND escalation_target = 'PLATFORM'
         LIMIT 1 FOR UPDATE;`, [ticketId, organizationId]);
            if (tRes.rows.length === 0)
                throw new NotFoundError('Ticket is not routed to Platform Support queue.');
            const t = tRes.rows[0];
            const curStatus = normalizeTicketStatus(t.status);
            await tx.query(`UPDATE dairy_support_tickets
         SET status = 'RESOLVED',
             platform_queue_status = 'RESOLVED',
             platform_resolved_at = NOW(),
             platform_resolution_note = $1,
             resolved_at = COALESCE(resolved_at, NOW()),
             resolved_by_name = $2,
             resolution_summary = $1,
             updated_at = NOW()
         WHERE id = $3;`, [cleanNote, actorName, ticketId]);
            await tx.query(`INSERT INTO dairy_support_ticket_comments (
          ticket_id, organization_id, author_user_id, sender_actor_type,
          author_name, author_role, message, is_internal_note, visibility_scope
        ) VALUES ($1, $2, NULL, 'PLATFORM_SUPPORT', $3, $4, $5, FALSE, 'PUBLIC');`, [ticketId, organizationId, actorName, actorRole, `Platform Support Resolution: ${cleanNote}`]);
            await this.recordHistoryInTx(tx, {
                organizationId,
                ticketId,
                eventType: 'RESOLVED',
                fromStatus: curStatus,
                toStatus: 'RESOLVED',
                actorActorType: 'PLATFORM_SUPPORT',
                actorName,
                actorRole,
                reason: cleanNote,
                metadataJson: { resolvedVia: 'PLATFORM_SUPPORT_QUEUE' },
            });
            if (t.requester_customer_id) {
                await this.dispatchNotificationInTx(tx, {
                    organizationId,
                    ticket: t,
                    eventType: 'RESOLVED',
                    dedupeKey: `PLATFORM_RESOLVED:${ticketId}`,
                    recipientActorType: 'FARMER',
                    recipientCustomerId: t.requester_customer_id,
                    title: `Ticket #${t.ticket_number} Resolved`,
                    bodyPreview: cleanNote,
                });
            }
        });
        return this.getPlatformTicketDetail(organizationId, ticketId);
    }
}
export const supportHelpdeskService = new SupportHelpdeskService();
//# sourceMappingURL=SupportHelpdeskService.js.map