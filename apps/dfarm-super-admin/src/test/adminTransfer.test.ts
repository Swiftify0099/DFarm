import { describe, it, expect, beforeEach, vi } from 'vitest'
import { apiClient } from '@/api/client'
import { storage } from '@/services/storage'
import { TEST_ADMINS, TEST_SUPER_ADMIN_USER, mockJsonResponse } from './fixtures/superAdminFixtures'

describe('Primary Dairy Admin Management & Fail-Closed Guardrails (Real apiClient)', () => {
  beforeEach(() => {
    storage.clear()
    vi.restoreAllMocks()
  })

  it('lists primary dairy administrators from backend with optional dairyId, search, and status filters', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: TEST_ADMINS }))
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: TEST_ADMINS }))

    const admins = await apiClient.getAdmins({ dairyId: 'dairy_blr_0042' })
    expect(admins).toHaveLength(1)
    expect(admins[0].dairyId).toBe('dairy_blr_0042')
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\/super-admin\/admins\?dairyId=dairy_blr_0042$/),
      expect.any(Object)
    )

    const filtered = await apiClient.getAdmins({ search: 'Ramesh', status: 'active' })
    expect(filtered[0].status).toBe('active')
    expect(fetchSpy).toHaveBeenLastCalledWith(
      expect.stringMatching(/\/super-admin\/admins\?search=Ramesh&status=active$/),
      expect.any(Object)
    )
  })

  it('resends single-use invitation link via backend API and propagates backend errors', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        mockJsonResponse({
          success: true,
          data: {
            inviteLink: 'https://super.dfarm.test/activate?token=fresh-single-use-token',
            dairyCode: 'DF-BLR-0042',
          },
        })
      )
      .mockResolvedValueOnce(mockJsonResponse({ error: 'Administrator account not found' }, 404))

    const res = await apiClient.resendInvitation({ adminId: 'adm-blr-0042' }, TEST_SUPER_ADMIN_USER)
    expect(res.inviteLink).toContain('/activate?token=')
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\/dairies\/invitations\/resend$/),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ adminId: 'adm-blr-0042' }),
      })
    )

    await expect(
      apiClient.resendInvitation({ adminId: 'missing-admin' }, TEST_SUPER_ADMIN_USER)
    ).rejects.toThrow(/Administrator account not found/i)
  })

  it('fails closed on primary admin transfer attempts without mutating admins or sending partial requests', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')

    await expect(
      apiClient.transferPrimaryAdmin(
        {
          dairyId: 'dairy_blr_0042',
          currentAdminId: 'adm-blr-0042',
          newAdminName: 'Anil Deshmukh',
          newAdminMobile: '9765012345',
          newAdminEmail: 'anil.deshmukh@amrithdairy.org',
          transferReason: 'Committee approved primary admin transition.',
          confirmationText: 'CONFIRM TRANSFER',
        },
        TEST_SUPER_ADMIN_USER
      )
    ).rejects.toThrow(/transfer endpoint is not enabled/i)

    await expect(
      apiClient.transferPrimaryAdmin(
        {
          dairyId: 'dairy_blr_0042',
          currentAdminId: 'adm-blr-0042',
          newAdminName: 'Anil Deshmukh',
          newAdminMobile: '9765012345',
          transferReason: 'Invalid confirmation test reason.',
          confirmationText: 'WRONG_CONFIRM',
        },
        TEST_SUPER_ADMIN_USER
      )
    ).rejects.toThrow(/transfer endpoint is not enabled/i)

    await expect(
      apiClient.transferPrimaryAdmin(
        {
          dairyId: 'dairy_bmt_0001',
          currentAdminId: 'adm-bmt-0001',
          newAdminName: 'Ramesh Gowda',
          newAdminMobile: '9845012345',
          transferReason: 'Conflict mobile test reason.',
          confirmationText: 'CONFIRM TRANSFER',
        },
        TEST_SUPER_ADMIN_USER
      )
    ).rejects.toThrow(/transfer endpoint is not enabled/i)

    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('never retrieves stored raw activation tokens (hashes are irreversible at rest)', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    await expect(apiClient.getActivationLink('dairy_blr_0042')).rejects.toThrow(
      /hashed at rest and cannot be retrieved/i
    )
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
