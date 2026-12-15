import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api, seedIsolatedDairyTenant, seedApprovedFarmer, tokenService } from './test-harness.mjs';
import { supportHelpdeskService } from '../dist/application/services/SupportHelpdeskService.js';

async function seedStaffActor(tenant, role, fullName, centerId = tenant.centerAId) {
  const userId = crypto.randomUUID();
  const uname = `${role.toLowerCase()}-${crypto.randomBytes(2).toString('hex')}`;
  const phone = `+9194${Math.floor(10000000 + Math.random() * 89999999)}`;

  await tenant.controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $7, 'ACTIVE', NOW(), NOW());`,
    [userId, tenant.orgId, uname, fullName, `${uname}@test.local`, phone, role]
  );
  await tenant.controlDb.query(
    `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
     VALUES ($1, $2, $3, TRUE, NOW());`,
    [crypto.randomUUID(), userId, centerId]
  );

  await tenant.tenantDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE', NOW(), NOW())
     ON CONFLICT (id) DO NOTHING;`,
    [userId, tenant.orgId, uname, fullName, `${uname}@test.local`, phone, role]
  );
  await tenant.tenantDb.query(
    `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
     VALUES ($1, $2, $3, TRUE, NOW())
     ON CONFLICT (user_id, center_id) DO NOTHING;`,
    [crypto.randomUUID(), userId, centerId]
  );

  const token = tokenService.signToken({
    userId,
    organizationId: tenant.orgId,
    centerId,
    centerIds: [centerId],
    role,
    actorType: 'STAFF',
    fullName,
    phoneNumber: phone,
  });

  return { userId, role, fullName, phone, centerId, token };
}

async function seedPlatformActor(controlDb, role = 'SUPER_ADMIN', fullName = 'Platform Support Spec') {
  const userId = crypto.randomUUID();
  const uname = `plat-${role.toLowerCase()}-${crypto.randomBytes(2).toString('hex')}`;
  const phone = `+9193${Math.floor(10000000 + Math.random() * 89999999)}`;

  await controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, NULL, $2, $3, $4, $5, $6, $6, 'ACTIVE', NOW(), NOW());`,
    [userId, uname, fullName, `${uname}@platform.local`, phone, role]
  );

  const token = tokenService.signToken({
    userId,
    role,
    actorType: 'STAFF',
    fullName,
    phoneNumber: phone,
  });

  return { userId, role, fullName, phone, token };
}

describe('Phase 2C (Migration 071): Dairy Support Helpdesk End-to-End Security & Workflows', () => {
  let dairyA;
  let dairyB;
  let farmerA1; // Center A
  let farmerA2; // Center A
  let farmerB1; // Center B in dairyA
  let centerMgrA;
  let centerMgrB;
  let ownerA;
  let superAdmin;
  let ticketA1Id;
  let ticketB1Id;
  let publicAttachmentId;
  let internalAttachmentId;

  before(async () => {
    dairyA = await seedIsolatedDairyTenant({
      dairyName: 'Sahyadri Support Dairy',
      adminRole: 'PRIMARY_DAIRY_ADMIN',
    });
    dairyB = await seedIsolatedDairyTenant({
      dairyName: 'Godavari Rival Dairy',
      adminRole: 'PRIMARY_DAIRY_ADMIN',
    });

    ownerA = await seedStaffActor(dairyA, 'DAIRY_OWNER', 'Anil Owner', dairyA.centerAId);
    centerMgrA = await seedStaffActor(dairyA, 'CENTER_MANAGER', 'Mahesh Center A Mgr', dairyA.centerAId);
    centerMgrB = await seedStaffActor(dairyA, 'CENTER_MANAGER', 'Sujata Center B Mgr', dairyA.centerBId);
    superAdmin = await seedPlatformActor(dairyA.controlDb, 'SUPER_ADMIN', 'Platform Helpdesk Lead');

    farmerA1 = await seedApprovedFarmer(dairyA, {
      farmerCode: 'FA-101',
      fullName: 'Raju Shinde',
      centerId: dairyA.centerAId,
    });
    farmerA2 = await seedApprovedFarmer(dairyA, {
      farmerCode: 'FA-102',
      fullName: 'Sunita Pawar',
      centerId: dairyA.centerAId,
    });
    farmerB1 = await seedApprovedFarmer(dairyA, {
      farmerCode: 'FB-201',
      fullName: 'Vijay Kulkarni',
      centerId: dairyA.centerBId,
    });
  });

  it('1. Farmer ticket creation, ownership, cross-farmer & cross-tenant access denial', async () => {
    const createRes = await api
      .post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${farmerA1.customerToken}`)
      .send({
        category: 'BILLING_PAYMENTS',
        subcategory: 'RATE_CALCULATION',
        priority: 'HIGH',
        subject: 'Mismatch in cow morning FAT deduction',
        description: 'Morning slip FAT 4.4 vs bill printed 4.1 on 2026-12-10.',
      });
    assert.equal(createRes.status, 201, JSON.stringify(createRes.body));
    ticketA1Id = createRes.body.data.id;
    assert.equal(createRes.body.data.status, 'OPEN');
    assert.equal(createRes.body.data.subcategory, 'RATE_CALCULATION');
    assert.equal(createRes.body.data.requesterActorType, 'FARMER');
    assert.equal(createRes.body.data.centerId, dairyA.centerAId);

    // Farmer A1 sees own ticket
    const f1List = await api
      .get('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${farmerA1.customerToken}`);
    assert.equal(f1List.status, 200);
    assert.ok(f1List.body.data.some((t) => t.id === ticketA1Id));

    // Cross-farmer ownership check: Farmer A2 cannot list or inspect or reply or close Farmer A1's ticket
    const f2List = await api
      .get('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${farmerA2.customerToken}`);
    assert.equal(f2List.status, 200);
    assert.equal(f2List.body.data.some((t) => t.id === ticketA1Id), false);

    const f2Detail = await api
      .get(`/api/v1/support/tickets/${ticketA1Id}`)
      .set('Authorization', `Bearer ${farmerA2.customerToken}`);
    assert.equal(f2Detail.status, 403);

    const f2Reply = await api
      .post(`/api/v1/support/tickets/${ticketA1Id}/messages`)
      .set('Authorization', `Bearer ${farmerA2.customerToken}`)
      .send({ message: 'Unauthorized hijack reply' });
    assert.equal(f2Reply.status, 403);

    // Cross-tenant isolation: header override rejected 403, direct lookup in wrong tenant returns safe 404 without leaking existence
    const headerOverride = await api
      .get(`/api/v1/support/tickets/${ticketA1Id}`)
      .set('Authorization', `Bearer ${dairyB.adminToken}`)
      .set('x-dairy-tenant-id', dairyA.orgId);
    assert.equal(headerOverride.status, 403);

    const crossTenantDirect = await api
      .get(`/api/v1/support/tickets/${ticketA1Id}`)
      .set('Authorization', `Bearer ${dairyB.adminToken}`);
    assert.equal(crossTenantDirect.status, 404);
  });

  it('2. Cross-center authorization: center-scoped staff restricted strictly to assigned center', async () => {
    const createB = await api
      .post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${farmerB1.customerToken}`)
      .send({
        category: 'COLLECTION_HARDWARE',
        subcategory: 'WEIGH_SCALE',
        priority: 'CRITICAL',
        subject: 'Center B scale rs232 drift',
        description: 'Center B weighing scale shows 200g tare offset.',
      });
    assert.equal(createB.status, 201);
    ticketB1Id = createB.body.data.id;
    assert.equal(createB.body.data.centerId, dairyA.centerBId);

    // Center A manager sees ticketA1 but NEVER ticketB1
    const mgrAList = await api
      .get('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${centerMgrA.token}`);
    assert.equal(mgrAList.status, 200);
    assert.ok(mgrAList.body.data.some((t) => t.id === ticketA1Id));
    assert.equal(mgrAList.body.data.some((t) => t.id === ticketB1Id), false);

    // Direct access from Center A manager to Center B ticket -> 403
    const crossCenterDetail = await api
      .get(`/api/v1/support/tickets/${ticketB1Id}`)
      .set('Authorization', `Bearer ${centerMgrA.token}`);
    assert.equal(crossCenterDetail.status, 403);

    // Direct access from Center B manager to Center A ticket -> 403
    const crossCenterReply = await api
      .post(`/api/v1/support/tickets/${ticketA1Id}/comments`)
      .set('Authorization', `Bearer ${centerMgrB.token}`)
      .send({ message: 'Center B snooping' });
    assert.equal(crossCenterReply.status, 403);

    // Dairy Owner has full dairy-wide visibility across both centers
    const ownerList = await api
      .get('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${ownerA.token}`);
    assert.equal(ownerList.status, 200);
    assert.ok(ownerList.body.data.some((t) => t.id === ticketA1Id));
    assert.ok(ownerList.body.data.some((t) => t.id === ticketB1Id));
  });

  it('3. Public reply vs internal note privacy & farmer internal-note guard', async () => {
    // Farmer cannot post internal note
    const farmerInternalAttempt = await api
      .post(`/api/v1/support/tickets/${ticketA1Id}/comments`)
      .set('Authorization', `Bearer ${farmerA1.customerToken}`)
      .send({ message: 'Trying internal note', isInternalNote: true });
    assert.equal(farmerInternalAttempt.status, 403);

    // Center A manager adds private INTERNAL_DAIRY note + PUBLIC reply
    const internalRes = await api
      .post(`/api/v1/support/tickets/${ticketA1Id}/comments`)
      .set('Authorization', `Bearer ${centerMgrA.token}`)
      .send({
        message: 'INTERNAL CHECK: Analyzer sensor drifted; recalibrate before issuing credit.',
        isInternalNote: true,
        visibilityScope: 'INTERNAL_DAIRY',
      });
    assert.equal(internalRes.status, 201);
    assert.equal(internalRes.body.data.isInternalNote, true);

    const publicRes = await api
      .post(`/api/v1/support/tickets/${ticketA1Id}/comments`)
      .set('Authorization', `Bearer ${centerMgrA.token}`)
      .send({
        message: 'We have queued your slip for verification and will credit the difference if confirmed.',
        isInternalNote: false,
      });
    assert.equal(publicRes.status, 201);

    // Farmer sees ONLY public reply; internal note NEVER leaks
    const farmerView = await api
      .get(`/api/v1/support/tickets/${ticketA1Id}`)
      .set('Authorization', `Bearer ${farmerA1.customerToken}`);
    assert.equal(farmerView.status, 200);
    assert.equal(farmerView.body.data.comments.length, 1);
    assert.equal(farmerView.body.data.comments[0].isInternalNote, false);
    assert.doesNotMatch(JSON.stringify(farmerView.body.data), /INTERNAL CHECK/);

    // Staff sees BOTH public and internal notes
    const staffView = await api
      .get(`/api/v1/support/tickets/${ticketA1Id}`)
      .set('Authorization', `Bearer ${centerMgrA.token}`);
    assert.equal(staffView.status, 200);
    assert.equal(staffView.body.data.comments.length, 2);
  });

  it('4. Attachment validation, signed URL, internal-attachment block & access control', async () => {
    // Disallowed extension / script type blocked
    const badMime = await api
      .post(`/api/v1/support/tickets/${ticketA1Id}/attachments`)
      .set('Authorization', `Bearer ${farmerA1.customerToken}`)
      .send({
        filename: 'payload.html',
        mimeType: 'text/html',
        contentBase64: Buffer.from('<script>alert(1)</script>').toString('base64'),
      });
    assert.equal(badMime.status, 400);

    // Forged PDF header rejected by magic byte validator
    const badPdf = await api
      .post(`/api/v1/support/tickets/${ticketA1Id}/attachments`)
      .set('Authorization', `Bearer ${farmerA1.customerToken}`)
      .send({
        filename: 'fake.pdf',
        mimeType: 'application/pdf',
        contentBase64: Buffer.from('NOT-A-PDF-EXE').toString('base64'),
      });
    assert.equal(badPdf.status, 400);

    // Valid PDF upload by farmer
    const validPdfBytes = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
    const upPublic = await api
      .post(`/api/v1/support/tickets/${ticketA1Id}/attachments`)
      .set('Authorization', `Bearer ${farmerA1.customerToken}`)
      .send({
        filename: '../milk slip 01.pdf',
        mimeType: 'application/pdf',
        contentBase64: validPdfBytes.toString('base64'),
      });
    assert.equal(upPublic.status, 201, JSON.stringify(upPublic.body));
    publicAttachmentId = upPublic.body.data.id;
    assert.equal(upPublic.body.data.validationState, 'VALIDATED');

    // Internal-only attachment uploaded by staff
    const upInternal = await api
      .post(`/api/v1/support/tickets/${ticketA1Id}/attachments`)
      .set('Authorization', `Bearer ${centerMgrA.token}`)
      .send({
        filename: 'audit-internal.txt',
        mimeType: 'text/plain',
        contentBase64: Buffer.from('Confidential center audit log').toString('base64'),
        isInternalOnly: true,
      });
    assert.equal(upInternal.status, 201);
    internalAttachmentId = upInternal.body.data.id;

    // Farmer downloads public attachment via signed URL
    const signRes = await api
      .get(`/api/v1/support/tickets/${ticketA1Id}/attachments/${publicAttachmentId}/signed-url`)
      .set('Authorization', `Bearer ${farmerA1.customerToken}`);
    assert.equal(signRes.status, 200);
    assert.match(signRes.body.data.signedUrl, /token=/);

    const dlRes = await api
      .get(`/api/v1/support/tickets/${ticketA1Id}/attachments/${publicAttachmentId}/download`)
      .set('Authorization', `Bearer ${farmerA1.customerToken}`);
    assert.equal(dlRes.status, 200);
    assert.match(String(dlRes.headers['content-type']), /application\/pdf/);

    // Tampered signed token rejected 403
    const badTokenDl = await api
      .get(`/api/v1/support/tickets/${ticketA1Id}/attachments/${publicAttachmentId}/download?token=bad.sig`)
      .set('Authorization', `Bearer ${farmerA1.customerToken}`);
    assert.equal(badTokenDl.status, 403);

    // Farmer blocked from downloading internal-only staff attachment
    const farmerInternalDl = await api
      .get(`/api/v1/support/tickets/${ticketA1Id}/attachments/${internalAttachmentId}/download`)
      .set('Authorization', `Bearer ${farmerA1.customerToken}`);
    assert.equal(farmerInternalDl.status, 403);

    // Cross-farmer, cross-center, cross-tenant blocked on attachment download
    const f2Dl = await api
      .get(`/api/v1/support/tickets/${ticketA1Id}/attachments/${publicAttachmentId}/download`)
      .set('Authorization', `Bearer ${farmerA2.customerToken}`);
    assert.equal(f2Dl.status, 403);

    const ctrBDl = await api
      .get(`/api/v1/support/tickets/${ticketA1Id}/attachments/${publicAttachmentId}/download`)
      .set('Authorization', `Bearer ${centerMgrB.token}`);
    assert.equal(ctrBDl.status, 403);

    const otherTenantDl = await api
      .get(`/api/v1/support/tickets/${ticketA1Id}/attachments/${publicAttachmentId}/download`)
      .set('Authorization', `Bearer ${dairyB.adminToken}`);
    assert.equal(otherTenantDl.status, 404);
  });

  it('5. State machine, SLA pause/resume, assignment, immutable history, rejection & reopen', async () => {
    // Assign to Center A Manager
    const assignRes = await api
      .post(`/api/v1/support/tickets/${ticketA1Id}/assign`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ assignedToUserId: centerMgrA.userId, reason: 'Route to Center A manager' });
    assert.equal(assignRes.status, 200);
    assert.equal(assignRes.body.data.assignedToUserId, centerMgrA.userId);

    // Move to WAITING_FOR_CUSTOMER -> SLA clock pauses!
    const waitRes = await api
      .patch(`/api/v1/support/tickets/${ticketA1Id}`)
      .set('Authorization', `Bearer ${centerMgrA.token}`)
      .send({ status: 'WAITING_FOR_CUSTOMER' });
    assert.equal(waitRes.status, 200);
    assert.equal(waitRes.body.data.status, 'WAITING_FOR_CUSTOMER');
    assert.ok(waitRes.body.data.slaPausedAt);
    const dueBeforePause = new Date(waitRes.body.data.slaResolutionDueAt).getTime();

    // Backdate sla_paused_at 5 minutes in DB to test real pause extension math on resume
    await dairyA.tenantDb.query(
      `UPDATE dairy_support_tickets SET sla_paused_at = NOW() - INTERVAL '300 seconds' WHERE id = $1;`,
      [ticketA1Id]
    );

    // Farmer replies publicly -> automatically resumes SLA -> IN_PROGRESS and adds ~300s to SLA due!
    const fReply = await api
      .post(`/api/v1/support/tickets/${ticketA1Id}/messages`)
      .set('Authorization', `Bearer ${farmerA1.customerToken}`)
      .send({ message: 'Uploaded clear slip PDF above, please verify.' });
    assert.equal(fReply.status, 201);

    const resumedView = await api
      .get(`/api/v1/support/tickets/${ticketA1Id}`)
      .set('Authorization', `Bearer ${centerMgrA.token}`);
    assert.equal(resumedView.body.data.ticket.status, 'IN_PROGRESS');
    assert.equal(resumedView.body.data.ticket.slaPausedAt, null);
    assert.ok(Number(resumedView.body.data.ticket.slaTotalPausedSeconds) >= 295);
    assert.ok(new Date(resumedView.body.data.ticket.slaResolutionDueAt).getTime() > dueBeforePause + 250_000);

    // Resolve -> Close -> Reopen -> Resolve again
    const resRes = await api
      .post(`/api/v1/support/tickets/${ticketA1Id}/resolve`)
      .set('Authorization', `Bearer ${centerMgrA.token}`)
      .send({ resolutionSummary: 'Credit adjusted in cycle ledger' });
    assert.equal(resRes.status, 200);
    assert.equal(resRes.body.data.status, 'RESOLVED');

    const closeRes = await api
      .post(`/api/v1/support/tickets/${ticketA1Id}/close`)
      .set('Authorization', `Bearer ${farmerA1.customerToken}`)
      .send({ reason: 'Confirmed in ledger' });
    assert.equal(closeRes.status, 200);
    assert.equal(closeRes.body.data.status, 'CLOSED');

    // Arbitrary PATCH CLOSED -> IN_PROGRESS blocked 409; must use /reopen with reason!
    const badJump = await api
      .patch(`/api/v1/support/tickets/${ticketA1Id}`)
      .set('Authorization', `Bearer ${centerMgrA.token}`)
      .send({ status: 'IN_PROGRESS' });
    assert.equal(badJump.status, 409);

    const reopenRes = await api
      .post(`/api/v1/support/tickets/${ticketA1Id}/reopen`)
      .set('Authorization', `Bearer ${farmerA1.customerToken}`)
      .send({ reason: 'Need clarification on bonus calculation line' });
    assert.equal(reopenRes.status, 200);
    assert.equal(reopenRes.body.data.status, 'IN_PROGRESS');
    assert.equal(reopenRes.body.data.reopenCount, 1);

    // Verify immutable history contains complete trail
    const histRes = await api
      .get(`/api/v1/support/tickets/${ticketA1Id}/history`)
      .set('Authorization', `Bearer ${centerMgrA.token}`);
    assert.equal(histRes.status, 200);
    const events = histRes.body.data.map((h) => h.eventType);
    for (const reqEv of ['CREATED', 'ASSIGNED', 'SLA_PAUSED', 'SLA_RESUMED', 'RESOLVED', 'CLOSED', 'REOPENED']) {
      assert.ok(events.includes(reqEv), `Missing expected immutable history event ${reqEv}`);
    }

    // Duplicate/Rejection closure requires reason
    const dupTicket = await api
      .post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${farmerA2.customerToken}`)
      .send({ category: 'GENERAL', priority: 'LOW', subject: 'Duplicate query test', description: 'Same question' });
    assert.equal(dupTicket.status, 201);
    const dupId = dupTicket.body.data.id;

    const noReasonRej = await api
      .patch(`/api/v1/support/tickets/${dupId}`)
      .set('Authorization', `Bearer ${centerMgrA.token}`)
      .send({ status: 'REJECTED' });
    assert.equal(noReasonRej.status, 400);

    const rejOk = await api
      .patch(`/api/v1/support/tickets/${dupId}`)
      .set('Authorization', `Bearer ${centerMgrA.token}`)
      .send({ status: 'REJECTED', reason: 'Duplicate of FA-101 billing query', duplicateOfTicketId: ticketA1Id });
    assert.equal(rejOk.status, 200);
    assert.equal(rejOk.body.data.status, 'REJECTED');

    // Farmer cannot reopen a REJECTED duplicate ticket
    const farmerReopenRej = await api
      .post(`/api/v1/support/tickets/${dupId}/reopen`)
      .set('Authorization', `Bearer ${farmerA2.customerToken}`)
      .send({ reason: 'Try reopening rejected' });
    assert.equal(farmerReopenRej.status, 403);
  });

  it('6. Platform Support separation, redacted ticket-only scope & diagnostic session isolation', async () => {
    // Platform SUPER_ADMIN is blocked (403) on dairy-side /api/v1/support/* AND dairy ledger endpoints!
    const platDairyBlock = await api
      .get('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .set('x-dairy-tenant-id', dairyA.orgId);
    assert.equal(platDairyBlock.status, 403);

    const platLedgerBlock = await api
      .get('/api/v1/reports/farmer-outstanding')
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .set('x-dairy-tenant-id', dairyA.orgId);
    assert.equal(platLedgerBlock.status, 403);

    // Un-escalated ticketA1 is NOT visible to Platform Support Queue (404)
    const platQueueBefore = await api
      .get('/api/v1/super-admin/support-tickets')
      .set('Authorization', `Bearer ${superAdmin.token}`);
    assert.equal(platQueueBefore.status, 200);
    assert.equal(platQueueBefore.body.data.some((t) => t.id === ticketA1Id), false);

    const directHidden = await api
      .get(`/api/v1/super-admin/support-tickets/${dairyA.orgId}/${ticketA1Id}`)
      .set('Authorization', `Bearer ${superAdmin.token}`);
    assert.equal(directHidden.status, 404);

    // Dairy Owner escalates ticketB1 (hardware issue) to PLATFORM support queue
    const escPlat = await api
      .post(`/api/v1/support/tickets/${ticketB1Id}/escalate`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        escalationTarget: 'PLATFORM',
        escalationReason: 'Weigh scale serial driver defect requires vendor L2 engineering support',
      });
    assert.equal(escPlat.status, 200, JSON.stringify(escPlat.body));
    assert.equal(escPlat.body.data.escalationTarget, 'PLATFORM');
    assert.equal(escPlat.body.data.platformQueueStatus, 'PENDING');

    // Add INTERNAL_DAIRY note on ticketB1 -> must NOT appear in platform support view!
    await api
      .post(`/api/v1/support/tickets/${ticketB1Id}/comments`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ message: 'DAIRY INTERNAL ONLY: Center B staff bonus dispute note', isInternalNote: true });

    // Now Platform Support Queue shows ONLY ticketB1 with redacted requesterLabel and zero dairy internal note!
    const platDetail = await api
      .get(`/api/v1/super-admin/support-tickets/${dairyA.orgId}/${ticketB1Id}`)
      .set('Authorization', `Bearer ${superAdmin.token}`);
    assert.equal(platDetail.status, 200);
    assert.match(platDetail.body.data.ticket.requesterLabel, /Redacted/i);
    assert.doesNotMatch(JSON.stringify(platDetail.body.data), /DAIRY INTERNAL ONLY/);
    assert.doesNotMatch(JSON.stringify(platDetail.body.data), /Vijay Kulkarni/);

    // Dairy staff cannot call super-admin support queue endpoints -> 403
    const dairyStaffSuperBlock = await api
      .get('/api/v1/super-admin/support-tickets')
      .set('Authorization', `Bearer ${ownerA.token}`);
    assert.equal(dairyStaffSuperBlock.status, 403);

    // Handling a platform ticket does NOT auto-create a privileged diagnostic session
    const activeDiag = await api
      .get('/api/v1/super-admin/support/active')
      .set('Authorization', `Bearer ${superAdmin.token}`);
    assert.equal(activeDiag.status, 200);
    assert.equal(activeDiag.body.data, null);

    // Platform Support requests additional info -> escalates L2_HARDWARE -> resolves ticket cleanly
    const pReply = await api
      .post(`/api/v1/super-admin/support-tickets/${dairyA.orgId}/${ticketB1Id}/reply`)
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({ message: 'Please capture baud rate setting on analyzer front panel.', requestAdditionalInfo: true });
    assert.equal(pReply.status, 201);

    const pEsc = await api
      .post(`/api/v1/super-admin/support-tickets/${dairyA.orgId}/${ticketB1Id}/escalate`)
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({ platformTeam: 'L2_HARDWARE', reason: 'Assign to RS232 firmware specialist' });
    assert.equal(pEsc.status, 200);
    assert.equal(pEsc.body.data.ticket.platformTeam, 'L2_HARDWARE');

    const pRes = await api
      .post(`/api/v1/super-admin/support-tickets/${dairyA.orgId}/${ticketB1Id}/resolve`)
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({ resolutionNote: 'Released calibrated tare driver v2.4 and verified zero drift.' });
    assert.equal(pRes.status, 200);
    assert.equal(pRes.body.data.ticket.status, 'RESOLVED');
    assert.equal(pRes.body.data.ticket.platformQueueStatus, 'RESOLVED');
  });

  it('7. SLA breach evaluation, Service Reports & duplicate notification suppression', async () => {
    // Evaluate SLA breaches with simulated +48 hour clock to trigger CRITICAL/HIGH breaches deterministically
    const futureIso = new Date(Date.now() + 48 * 3600_000).toISOString();
    const evalRes = await api
      .post('/api/v1/support/sla/evaluate')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ nowIso: futureIso });
    assert.equal(evalRes.status, 200);
    assert.ok(evalRes.body.data.breachesRecorded >= 1);

    // Second identical SLA evaluation should NOT duplicate breach events or duplicate notifications!
    const evalRes2 = await api
      .post('/api/v1/support/sla/evaluate')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ nowIso: futureIso });
    assert.equal(evalRes2.status, 200);
    assert.equal(evalRes2.body.data.breachesRecorded, 0);

    // Direct dedupe test
    const d1 = await supportHelpdeskService.emitNotificationWithDedupe(dairyA.orgId, ticketA1Id, {
      eventType: 'SLA_BREACH_WARNING',
      dedupeKey: `TEST_WARN_${ticketA1Id}`,
      recipientActorType: 'DAIRY_STAFF',
      recipientUserId: centerMgrA.userId,
      title: 'SLA Warning',
      bodyPreview: 'Approaching deadline',
    });
    const d2 = await supportHelpdeskService.emitNotificationWithDedupe(dairyA.orgId, ticketA1Id, {
      eventType: 'SLA_BREACH_WARNING',
      dedupeKey: `TEST_WARN_${ticketA1Id}`,
      recipientActorType: 'DAIRY_STAFF',
      recipientUserId: centerMgrA.userId,
      title: 'SLA Warning',
      bodyPreview: 'Approaching deadline',
    });
    assert.equal(d1.delivered, true);
    assert.equal(d2.delivered, false);
    assert.equal(d2.deduplicated, true);

    // Farmer customer_notifications never contain internal notes or restricted filenames
    const f1Notifs = await api
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${farmerA1.customerToken}`);
    assert.equal(f1Notifs.status, 200);
    assert.ok(f1Notifs.body.data.length >= 1);
    assert.doesNotMatch(JSON.stringify(f1Notifs.body.data), /INTERNAL CHECK|audit-internal\.txt/);

    // Complete SLA & Service Report coverage
    const repRes = await api
      .get('/api/v1/support/reports/sla')
      .set('Authorization', `Bearer ${ownerA.token}`);
    assert.equal(repRes.status, 200);
    const rep = repRes.body.data;
    assert.ok(rep.totalTickets >= 3);
    assert.ok(rep.byPriority.length >= 2);
    assert.ok(rep.byCategory.length >= 2);
    assert.ok(rep.byCenter.length >= 2);
    assert.ok(rep.slaBreachedCount >= 1);
    assert.ok(typeof rep.avgFirstResponseMinutes === 'number');
    assert.ok(typeof rep.avgResolutionMinutes === 'number');
  });
});
