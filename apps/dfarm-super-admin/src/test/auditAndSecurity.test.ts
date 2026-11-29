import { describe, it, expect, beforeEach, vi } from 'vitest'
import { apiClient } from '@/api/client'
import { storage } from '@/services/storage'
import {
  TEST_AUDIT_LOGS,
  TEST_SUPER_ADMIN_USER,
  TEST_SUPPORT_SESSION,
  mockJsonResponse,
} from './fixtures/superAdminFixtures'

describe('Platform Audit Integrity & Controlled Support Access (Real apiClient)', () => {
  beforeEach(() => {
    storage.clear()
    vi.restoreAllMocks()
  })

  it('fetches filtered audit records with actor metadata from backend and throws on malformed response', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: TEST_AUDIT_LOGS }))
      .mockResolvedValueOnce(mockJsonResponse({ success: false, error: 'Database unavailable' }, 503))

    const logs = await apiClient.getAuditLogs({
      action: 'auth.login_success',
      dairyId: 'dairy_blr_0042',
      targetType: 'support_session',
    })
    expect(logs).toHaveLength(1)
    expect(logs[0].actorId).toBe(TEST_SUPER_ADMIN_USER.id)
    expect(logs[0].action).toBe('auth.login_success')
    expect(logs[0].ipAddress).toBeDefined()
    expect(logs[0].timestamp).toBeDefined()
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\/super-admin\/audit\?action=auth\.login_success&entityType=support_session&dairyId=dairy_blr_0042$/),
      expect.any(Object)
    )

    await expect(apiClient.getAuditLogs()).rejects.toThrow(/Database unavailable/i)
  })

  it('creates, lists, reads active, and revokes support sessions with audit queries against real backend API', async () => {
    const grantAudit = [
      {
        ...TEST_AUDIT_LOGS[0],
        id: 'audit-sup-grant',
        action: 'support.access_granted',
        dairyId: 'dairy_blr_0042',
      },
    ]
    const revokeAudit = [
      {
        ...TEST_AUDIT_LOGS[0],
        id: 'audit-sup-revoke',
        action: 'support.access_revoked',
        dairyId: 'dairy_blr_0042',
      },
    ]

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: TEST_SUPPORT_SESSION }))
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: TEST_SUPPORT_SESSION }))
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: [TEST_SUPPORT_SESSION] }))
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: grantAudit }))
      .mockResolvedValueOnce(
        mockJsonResponse({
          success: true,
          data: { ...TEST_SUPPORT_SESSION, status: 'revoked', revocationReason: 'Troubleshooting completed.' },
        })
      )
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: null }))
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: revokeAudit }))

    const session = await apiClient.requestSupportSession(
      {
        dairyId: 'dairy_blr_0042',
        justificationReason: 'Customer reported digital weighing scale disconnecting during morning shift.',
        supportTicketRef: 'HD-8841',
        durationMinutes: 30,
        authorizedScope: 'read_only_diagnostics',
      },
      TEST_SUPER_ADMIN_USER
    )
    expect(session.status).toBe('active')
    expect(session.dairyId).toBe('dairy_blr_0042')
    expect(session.expiresAt).toBeDefined()

    const active = await apiClient.getActiveSupportSession()
    expect(active?.id).toBe(TEST_SUPPORT_SESSION.id)

    const allSessions = await apiClient.getAllSupportSessions()
    expect(allSessions).toHaveLength(1)

    const supportAudit = await apiClient.getAuditLogs({ action: 'support.access_granted', dairyId: 'dairy_blr_0042' })
    expect(supportAudit[0].dairyId).toBe('dairy_blr_0042')

    const revoked = await apiClient.revokeSupportSession(
      { sessionId: session.id, reason: 'Troubleshooting completed.' },
      TEST_SUPER_ADMIN_USER
    )
    expect(revoked.status).toBe('revoked')

    expect(await apiClient.getActiveSupportSession()).toBeNull()

    const revokeLogs = await apiClient.getAuditLogs({ action: 'support.access_revoked' })
    expect(revokeLogs[0].action).toBe('support.access_revoked')
  })

  it('propagates backend validation failure on insufficient justification', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      mockJsonResponse({ error: 'Justification must be minimum 15 characters' }, 400)
    )

    await expect(
      apiClient.requestSupportSession(
        {
          dairyId: 'dairy_blr_0042',
          justificationReason: 'Fix error',
          durationMinutes: 15,
          authorizedScope: 'read_only_diagnostics',
        },
        TEST_SUPER_ADMIN_USER
      )
    ).rejects.toThrow(/minimum 15 characters/i)
  })
})
