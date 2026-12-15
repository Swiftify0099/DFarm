import crypto from 'node:crypto';
import type {
  SupportTicketCategory,
  SupportTicketCommentDTO,
  SupportTicketDTO,
  SupportTicketPriority,
  SupportTicketStatus,
} from '@dfarm/shared-types';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../shared/errors/app-error.js';

const DEFAULT_SLA_MINUTES: Record<SupportTicketPriority, { response: number; resolution: number; escalation: number }> = {
  LOW: { response: 480, resolution: 2880, escalation: 1440 },
  MEDIUM: { response: 240, resolution: 1440, escalation: 720 },
  HIGH: { response: 60, resolution: 480, escalation: 240 },
  CRITICAL: { response: 15, resolution: 120, escalation: 60 },
};

const BUILTIN_FAQ_ARTICLES = [
  {
    id: 'faq-milk-rate-chart',
    category: 'BILLING_PAYMENTS',
    title: 'How is daily milk procurement rate calculated?',
    titleMr: 'दैनिक दूध संकलन दर कसा मोजला जातो?',
    body: 'Rates use the active published FAT / SNF / CLR rate chart version effective for the shift timestamp. Historical bills remain locked to their original rate chart version.',
    bodyMr: 'दैनिक दर संकलनाच्या वेळी सक्रिय असलेल्या प्रकाशित FAT / SNF / CLR दर तक्त्यावरून मोजला जातो. जुन्या बिलांमधील दर बदलत नाहीत.',
    tags: ['rate-chart', 'fat', 'snf'],
  },
  {
    id: 'faq-advance-recovery',
    category: 'ADVANCES_LEDGER',
    title: 'How are farmer advances recovered?',
    titleMr: 'शेतकरी अ‍ॅडव्हान्स वसुली कशी होते?',
    body: 'Approved and disbursed advances debit the farmer khata once at disbursement and track outstanding balance across monthly bill deductions or direct cash/online repayments without double-deduction.',
    bodyMr: 'मंजूर व वितरित अ‍ॅडव्हान्स एकदाच खात्यात नोंदवला जातो आणि मासिक बिलातून किंवा थेट रोख/ऑनलाईन परतफेडीद्वारे शिल्लक रक्कम कमी केली जाते.',
    tags: ['advance', 'khata', 'recovery'],
  },
  {
    id: 'faq-hardware-rs232',
    category: 'COLLECTION_HARDWARE',
    title: 'Why is Analyzer Calibration separated from Software Adjustment?',
    titleMr: 'अ‍ॅनालायझर कॅलिब्रेशन आणि सॉफ्टवेअर अ‍ॅडजस्टमेंट वेगळे का आहेत?',
    body: 'Software adjustment in the app only offsets imported display numbers cleanly, while hardware analyzer calibration inside the machine EPROM requires verified RS232 write protocol documentation and bench confirmation.',
    bodyMr: 'अ‍ॅपमधील सॉफ्टवेअर अ‍ॅडजस्टमेंट फक्त अ‍ॅपमधील मोजमाप सुधारते; मशीनमधील अंतर्गत कॅलिब्रेशनसाठी सत्यापित RS232 प्रोटोकॉल आवश्यक असतो.',
    tags: ['analyzer', 'ekomilk', 'calibration'],
  },
];

function toIso(v: unknown): string {
  if (!v) return new Date().toISOString();
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

function mapTicketRow(r: any): SupportTicketDTO {
  return {
    id: r.id,
    ticketNumber: r.ticket_number,
    organizationId: r.organization_id,
    centerId: r.center_id ?? null,
    requesterUserId: r.requester_user_id ?? null,
    requesterCustomerId: r.requester_customer_id ?? null,
    requesterActorType: r.requester_actor_type || 'STAFF',
    requesterName: r.requester_name || 'User',
    category: r.category as SupportTicketCategory,
    priority: r.priority as SupportTicketPriority,
    status: r.status as SupportTicketStatus,
    subject: r.subject,
    description: r.description,
    attachmentNames: Array.isArray(r.attachment_names) ? r.attachment_names : [],
    assignedToUserId: r.assigned_to_user_id ?? null,
    assignedToName: r.assigned_to_name ?? null,
    escalationLevel: Number(r.escalation_level || 0),
    escalatedAt: r.escalated_at ? toIso(r.escalated_at) : null,
    slaResponseDueAt: r.sla_response_due_at ? toIso(r.sla_response_due_at) : null,
    slaResolutionDueAt: r.sla_resolution_due_at ? toIso(r.sla_resolution_due_at) : null,
    firstRespondedAt: r.first_responded_at ? toIso(r.first_responded_at) : null,
    resolvedAt: r.resolved_at ? toIso(r.resolved_at) : null,
    closedAt: r.closed_at ? toIso(r.closed_at) : null,
    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
  };
}

function mapCommentRow(r: any): SupportTicketCommentDTO {
  return {
    id: r.id,
    ticketId: r.ticket_id,
    authorUserId: r.author_user_id ?? null,
    authorCustomerId: r.author_customer_id ?? null,
    authorName: r.author_name,
    authorRole: r.author_role,
    message: r.message,
    isInternalNote: Boolean(r.is_internal_note),
    attachmentNames: Array.isArray(r.attachment_names) ? r.attachment_names : [],
    createdAt: toIso(r.created_at),
  };
}

export class SupportHelpdeskService {
  public async getSlaConfigs(organizationId: string) {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const res = await db.query(
      `SELECT * FROM dairy_support_sla_configs WHERE organization_id = $1;`,
      [organizationId]
    );
    const byPriority = new Map<string, any>();
    for (const r of res.rows) {
      byPriority.set(r.priority, r);
    }
    return (['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as SupportTicketPriority[]).map((prio) => {
      const saved = byPriority.get(prio);
      const def = DEFAULT_SLA_MINUTES[prio];
      return {
        priority: prio,
        firstResponseMinutes: Number(saved?.first_response_minutes ?? def.response),
        resolutionMinutes: Number(saved?.resolution_minutes ?? def.resolution),
        escalationMinutes: Number(saved?.escalation_minutes ?? def.escalation),
      };
    });
  }

  public async upsertSlaConfig(
    organizationId: string,
    actorId: string,
    input: {
      priority: SupportTicketPriority;
      firstResponseMinutes: number;
      resolutionMinutes: number;
      escalationMinutes: number;
    }
  ) {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    await db.query(
      `INSERT INTO dairy_support_sla_configs (
        organization_id, priority, first_response_minutes, resolution_minutes, escalation_minutes, updated_by, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, NOW())
      ON CONFLICT (organization_id, priority)
      DO UPDATE SET
        first_response_minutes = EXCLUDED.first_response_minutes,
        resolution_minutes = EXCLUDED.resolution_minutes,
        escalation_minutes = EXCLUDED.escalation_minutes,
        updated_by = EXCLUDED.updated_by,
        updated_at = NOW();`,
      [
        organizationId,
        input.priority,
        input.firstResponseMinutes,
        input.resolutionMinutes,
        input.escalationMinutes,
        actorId,
      ]
    );
    return this.getSlaConfigs(organizationId);
  }

  public async createTicket(
    organizationId: string,
    actor: {
      userId: string;
      customerId?: string | null;
      actorType: 'STAFF' | 'CUSTOMER';
      fullName?: string;
      centerId?: string | null;
    },
    input: {
      centerId?: string | null;
      category: SupportTicketCategory;
      priority: SupportTicketPriority;
      subject: string;
      description: string;
      attachmentNames?: string[];
    }
  ): Promise<SupportTicketDTO> {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const slaConfigs = await this.getSlaConfigs(organizationId);
    const sla = slaConfigs.find((s) => s.priority === input.priority) || {
      firstResponseMinutes: DEFAULT_SLA_MINUTES[input.priority].response,
      resolutionMinutes: DEFAULT_SLA_MINUTES[input.priority].resolution,
    };

    const now = Date.now();
    const responseDue = new Date(now + sla.firstResponseMinutes * 60_000).toISOString();
    const resolutionDue = new Date(now + sla.resolutionMinutes * 60_000).toISOString();
    const ticketNumber = `TKT-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;

    const isFarmer = actor.actorType === 'CUSTOMER';
    let resolvedCustomerId: string | null = null;
    if (isFarmer) {
      const custRes = await db.query(
        `SELECT id FROM customers WHERE (id = $1 OR global_customer_id = $1) AND organization_id = $2 LIMIT 1;`,
        [actor.customerId || actor.userId, organizationId]
      );
      resolvedCustomerId = custRes.rows[0]?.id || null;
    }

    const ins = await db.query(
      `INSERT INTO dairy_support_tickets (
        ticket_number, organization_id, center_id,
        requester_user_id, requester_customer_id, requester_actor_type, requester_name,
        category, priority, status, subject, description, attachment_names,
        sla_response_due_at, sla_resolution_due_at
      ) VALUES (
        $1, $2, $3,
        $4, $5, $6, $7,
        $8, $9, 'OPEN', $10, $11, $12::jsonb,
        $13, $14
      ) RETURNING *;`,
      [
        ticketNumber,
        organizationId,
        input.centerId || actor.centerId || null,
        isFarmer ? null : actor.userId,
        resolvedCustomerId,
        isFarmer ? 'FARMER' : 'STAFF',
        actor.fullName || (isFarmer ? 'Farmer' : 'Dairy Staff'),
        input.category,
        input.priority,
        input.subject.trim(),
        input.description.trim(),
        JSON.stringify(input.attachmentNames || []),
        responseDue,
        resolutionDue,
      ]
    );
    return mapTicketRow(ins.rows[0]);
  }

  public async listTickets(
    organizationId: string,
    filters: { status?: string; category?: string; priority?: string; restrictToCustomerOrUserId?: string }
  ): Promise<SupportTicketDTO[]> {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const params: any[] = [organizationId];
    const where: string[] = ['organization_id = $1'];
    if (filters.restrictToCustomerOrUserId) {
      params.push(filters.restrictToCustomerOrUserId);
      where.push(`(requester_customer_id = $${params.length} OR requester_user_id = $${params.length})`);
    }
    if (filters.status) {
      params.push(filters.status.toUpperCase());
      where.push(`status = $${params.length}`);
    }
    if (filters.category) {
      params.push(filters.category.toUpperCase());
      where.push(`category = $${params.length}`);
    }
    if (filters.priority) {
      params.push(filters.priority.toUpperCase());
      where.push(`priority = $${params.length}`);
    }

    const res = await db.query(
      `SELECT * FROM dairy_support_tickets
       WHERE ${where.join(' AND ')}
       ORDER BY created_at DESC LIMIT 200;`,
      params
    );
    return res.rows.map(mapTicketRow);
  }

  public async getTicketDetail(
    organizationId: string,
    ticketId: string,
    isFarmer: boolean,
    farmerId?: string
  ) {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const tRes = await db.query(
      `SELECT * FROM dairy_support_tickets WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
      [ticketId, organizationId]
    );
    if (tRes.rows.length === 0) {
      throw new NotFoundError('Support ticket not found.', 'SUPPORT_TICKET_NOT_FOUND');
    }
    const ticket = mapTicketRow(tRes.rows[0]);
    if (isFarmer && ticket.requesterCustomerId !== farmerId && ticket.requesterUserId !== farmerId) {
      throw new ForbiddenError('Farmers can only view their own support tickets.');
    }

    const cRes = await db.query(
      `SELECT * FROM dairy_support_ticket_comments
       WHERE ticket_id = $1 AND organization_id = $2
         ${isFarmer ? 'AND is_internal_note = FALSE' : ''}
       ORDER BY created_at ASC;`,
      [ticketId, organizationId]
    );
    return { ticket, comments: cRes.rows.map(mapCommentRow) };
  }

  public async addComment(
    organizationId: string,
    ticketId: string,
    actor: {
      userId: string;
      customerId?: string | null;
      role: string;
      actorType: 'STAFF' | 'CUSTOMER';
      fullName?: string;
    },
    input: { message: string; isInternalNote?: boolean; attachmentNames?: string[] }
  ) {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const isFarmer = actor.actorType === 'CUSTOMER';
    const detail = await this.getTicketDetail(
      organizationId,
      ticketId,
      isFarmer,
      actor.customerId || actor.userId
    );
    if (!input.message || input.message.trim().length < 2) {
      throw new BadRequestError('Comment message cannot be empty.');
    }

    const ins = await db.query(
      `INSERT INTO dairy_support_ticket_comments (
        ticket_id, organization_id, author_user_id, author_customer_id,
        author_name, author_role, message, is_internal_note, attachment_names
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb) RETURNING *;`,
      [
        ticketId,
        organizationId,
        isFarmer ? null : actor.userId,
        isFarmer ? detail.ticket.requesterCustomerId : null,
        actor.fullName || actor.role,
        actor.role,
        input.message.trim(),
        isFarmer ? false : Boolean(input.isInternalNote),
        JSON.stringify(input.attachmentNames || []),
      ]
    );

    if (!isFarmer && !detail.ticket.firstRespondedAt) {
      await db.query(
        `UPDATE dairy_support_tickets
         SET first_responded_at = NOW(),
             status = CASE WHEN status = 'OPEN' THEN 'IN_PROGRESS' ELSE status END,
             updated_at = NOW()
         WHERE id = $1;`,
        [ticketId]
      );
    }

    return mapCommentRow(ins.rows[0]);
  }

  public async updateTicketWorkflow(
    organizationId: string,
    ticketId: string,
    actorId: string,
    patch: {
      status?: SupportTicketStatus;
      assignedToUserId?: string | null;
      assignedToName?: string | null;
      escalate?: boolean;
      escalationReason?: string;
    }
  ) {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const tRes = await db.query(
      `SELECT * FROM dairy_support_tickets WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
      [ticketId, organizationId]
    );
    if (tRes.rows.length === 0) throw new NotFoundError('Support ticket not found.');
    const cur = tRes.rows[0];

    let nextStatus = patch.status || cur.status;
    let escLevel = Number(cur.escalation_level || 0);
    let escalatedAt = cur.escalated_at;
    if (patch.escalate) {
      nextStatus = 'ESCALATED';
      escLevel += 1;
      escalatedAt = new Date().toISOString();
    } else if (patch.assignedToUserId && nextStatus === 'OPEN') {
      nextStatus = 'ASSIGNED';
    }

    const resolvedAt = nextStatus === 'RESOLVED' ? new Date().toISOString() : cur.resolved_at;
    const closedAt = nextStatus === 'CLOSED' ? new Date().toISOString() : cur.closed_at;

    const upd = await db.query(
      `UPDATE dairy_support_tickets
       SET status = $1,
           assigned_to_user_id = COALESCE($2, assigned_to_user_id),
           assigned_to_name = COALESCE($3, assigned_to_name),
           escalation_level = $4,
           escalated_at = $5,
           resolved_at = $6,
           closed_at = $7,
           updated_at = NOW()
       WHERE id = $8 RETURNING *;`,
      [
        nextStatus,
        patch.assignedToUserId ?? null,
        patch.assignedToName ?? null,
        escLevel,
        escalatedAt,
        resolvedAt,
        closedAt,
        ticketId,
      ]
    );

    if (patch.escalate && patch.escalationReason) {
      await db.query(
        `INSERT INTO dairy_support_ticket_comments (
          ticket_id, organization_id, author_user_id, author_name, author_role, message, is_internal_note
        ) VALUES ($1, $2, $3, 'Escalation Workflow', 'STAFF', $4, FALSE);`,
        [ticketId, organizationId, actorId, `Ticket escalated (Level ${escLevel}): ${patch.escalationReason}`]
      );
    }

    return mapTicketRow(upd.rows[0]);
  }

  public async listKbArticles(organizationId: string) {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const custom = await db.query(
      `SELECT * FROM dairy_kb_articles WHERE organization_id = $1 AND is_published = TRUE ORDER BY created_at DESC;`,
      [organizationId]
    );
    const mapped = custom.rows.map((r: any) => ({
      id: r.id,
      category: r.category,
      title: r.title,
      titleMr: r.title_mr || r.title,
      body: r.body,
      bodyMr: r.body_mr || r.body,
      tags: Array.isArray(r.tags) ? r.tags : [],
      source: 'DAIRY',
    }));
    return [...mapped, ...BUILTIN_FAQ_ARTICLES.map((a) => ({ ...a, source: 'BUILT_IN' }))];
  }

  public async createKbArticle(
    organizationId: string,
    actorId: string,
    input: { category: string; title: string; titleMr?: string; body: string; bodyMr?: string; tags?: string[] }
  ) {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const res = await db.query(
      `INSERT INTO dairy_kb_articles (
        organization_id, category, title, title_mr, body, body_mr, tags, is_published, created_by
      ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, TRUE, $8) RETURNING *;`,
      [
        organizationId,
        input.category,
        input.title.trim(),
        input.titleMr?.trim() || null,
        input.body.trim(),
        input.bodyMr?.trim() || null,
        JSON.stringify(input.tags || []),
        actorId,
      ]
    );
    return res.rows[0];
  }

  public async getAnalytics(organizationId: string) {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const tickets = await db.query(
      `SELECT status, priority, category, sla_resolution_due_at, resolved_at
       FROM dairy_support_tickets WHERE organization_id = $1;`,
      [organizationId]
    );

    const byStatus: Record<string, number> = {};
    const byPriority: Record<string, number> = {};
    const byCategory: Record<string, number> = {};
    let slaBreached = 0;
    const nowMs = Date.now();

    for (const r of tickets.rows) {
      byStatus[r.status] = (byStatus[r.status] || 0) + 1;
      byPriority[r.priority] = (byPriority[r.priority] || 0) + 1;
      byCategory[r.category] = (byCategory[r.category] || 0) + 1;
      const dueMs = r.sla_resolution_due_at ? new Date(r.sla_resolution_due_at).getTime() : 0;
      const doneMs = r.resolved_at ? new Date(r.resolved_at).getTime() : nowMs;
      if (dueMs > 0 && doneMs > dueMs && !['RESOLVED', 'CLOSED'].includes(r.status)) {
        slaBreached += 1;
      } else if (dueMs > 0 && r.resolved_at && doneMs > dueMs) {
        slaBreached += 1;
      }
    }

    return {
      totalTickets: tickets.rows.length,
      openCount: (byStatus['OPEN'] || 0) + (byStatus['ASSIGNED'] || 0) + (byStatus['IN_PROGRESS'] || 0),
      escalatedCount: byStatus['ESCALATED'] || 0,
      resolvedCount: (byStatus['RESOLVED'] || 0) + (byStatus['CLOSED'] || 0),
      slaBreachedCount: slaBreached,
      byStatus,
      byPriority,
      byCategory,
    };
  }
}

export const supportHelpdeskService = new SupportHelpdeskService();
