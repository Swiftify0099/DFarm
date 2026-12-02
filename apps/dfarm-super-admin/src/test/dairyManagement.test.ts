import { describe, it, expect, beforeEach, vi } from 'vitest'
import { apiClient } from '@/api/client'
import { storage } from '@/services/storage'
import { TEST_ADMINS, TEST_DAIRIES, TEST_SUPER_ADMIN_USER, mockJsonResponse } from './fixtures/superAdminFixtures'

describe('Dairy Business & Tenant Lifecycle Management (Real apiClient)', () => {
  beforeEach(() => {
    storage.clear()
    vi.restoreAllMocks()
  })

  it('creates multi-tenant dairy via backend API and retrieves detail by ID', async () => {
    const createdDairy = TEST_DAIRIES[0]
    const createdAdmin = TEST_ADMINS[0]

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        mockJsonResponse({
          success: true,
          data: {
            dairy: createdDairy,
            admin: createdAdmin,
            activationLink: 'https://super.dfarm.test/activate?token=real-invite-token&dairyCode=DF-BLR-0042',
          },
        })
      )
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: createdDairy }))

    const result = await apiClient.createDairy(
      {
        name: createdDairy.name,
        businessPhone: createdDairy.contact.businessPhone,
        businessEmail: createdDairy.contact.businessEmail || '',
        addressLine1: createdDairy.location.addressLine1,
        district: createdDairy.location.district,
        state: createdDairy.location.state,
        pincode: createdDairy.location.pincode,
        latitude: createdDairy.location.latitude,
        longitude: createdDairy.location.longitude,
        primaryAdminName: createdDairy.primaryAdminName,
        primaryAdminMobile: createdDairy.primaryAdminMobile,
      },
      TEST_SUPER_ADMIN_USER
    )

    expect(result.dairy.id).toBe('dairy_blr_0042')
    expect(result.inviteLink).toContain('/activate?token=')

    const fetched = await apiClient.getDairyById('dairy_blr_0042')
    expect(fetched.name).toBe('Amrith Milk Producer Co-op')
    expect(fetched.location.latitude).toBe(13.2473)
  })

  it('propagates backend duplicate dairy / existing mobile conflict errors cleanly', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      mockJsonResponse(
        {
          success: false,
          error: 'Dairy name already exists',
          data: { existingDairyId: 'dairy_blr_0042', existingDairyCode: 'DF-BLR-0042' },
        },
        409
      )
    )

    await expect(
      apiClient.createDairy(
        {
          name: 'Amrith Milk Producer Co-op',
          businessPhone: '08027622345',
          businessEmail: 'contact@amrithdairy.org',
          addressLine1: 'Main Road',
          district: 'Bangalore Rural',
          state: 'Karnataka',
          pincode: '561203',
          primaryAdminName: 'Ramesh Gowda',
          primaryAdminMobile: '9845012345',
        },
        TEST_SUPER_ADMIN_USER
      )
    ).rejects.toMatchObject({
      message: 'Dairy name already exists',
      existingDairyId: 'dairy_blr_0042',
    })
  })

  it('suspends and reactivates a dairy tenant via backend endpoints', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        mockJsonResponse({
          success: true,
          data: { ...TEST_DAIRIES[0], status: 'suspended', suspensionReason: 'Compliance expired' },
        })
      )
      .mockResolvedValueOnce(
        mockJsonResponse({
          success: true,
          data: { ...TEST_DAIRIES[0], status: 'active', suspensionReason: undefined },
        })
      )

    const suspended = await apiClient.suspendDairy(
      { dairyId: 'dairy_blr_0042', reason: 'Mandatory safety certification expired.' },
      TEST_SUPER_ADMIN_USER
    )
    expect(suspended.status).toBe('suspended')

    const reactivated = await apiClient.reactivateDairy(
      { dairyId: 'dairy_blr_0042', reason: 'Certification renewed.' },
      TEST_SUPER_ADMIN_USER
    )
    expect(reactivated.status).toBe('active')
  })

  it('preserves geographical coordinates, pin metadata, and reverse geocoded address across create and location update', async () => {
    const geoDairy = {
      ...TEST_DAIRIES[0],
      id: 'dairy_geo_9001',
      code: 'DF-KRD-9001',
      name: 'Krishna River Valley Dairy Federation',
      status: 'draft_onboarding' as const,
      location: {
        addressLine1: 'Belanki Cross Road, Miraj Rural',
        district: 'Sangli',
        state: 'Maharashtra',
        pincode: '416410',
        latitude: 16.8456721,
        longitude: 74.6478912,
        formattedAddress: 'Belanki Cross Road, Miraj Rural, Sangli, Maharashtra 416410, India',
        placeId: 'ChIJMirajRuralSahyadri001',
        villageLocality: 'Miraj Rural',
      },
    }

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        mockJsonResponse({
          success: true,
          data: {
            dairy: geoDairy,
            admin: { ...TEST_ADMINS[0], dairyId: geoDairy.id, status: 'pending_verification', verificationStatus: 'unverified' },
            activationLink: 'https://super.dfarm.test/activate?token=geo-invite-tok&dairyCode=DF-KRD-9001',
          },
        })
      )
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: geoDairy }))
      .mockResolvedValueOnce(
        mockJsonResponse({
          success: true,
          dairy: { ...geoDairy, location: { ...geoDairy.location, latitude: 16.9, longitude: 74.65 } },
        })
      )

    const result = await apiClient.createDairy(
      {
        name: geoDairy.name,
        businessPhone: '08332244556',
        businessEmail: 'info@krishnadairy.org',
        addressLine1: geoDairy.location.addressLine1,
        district: geoDairy.location.district,
        state: geoDairy.location.state,
        pincode: geoDairy.location.pincode,
        latitude: 16.8456721,
        longitude: 74.6478912,
        formattedAddress: geoDairy.location.formattedAddress,
        placeId: 'ChIJMirajRuralSahyadri001',
        villageLocality: 'Miraj Rural',
        primaryAdminName: 'Santosh Anna Patil',
        primaryAdminMobile: '9822334499',
      },
      TEST_SUPER_ADMIN_USER
    )
    expect(result.dairy.location.latitude).toBe(16.8456721)
    expect(result.dairy.location.placeId).toBe('ChIJMirajRuralSahyadri001')
    expect(result.dairy.location.villageLocality).toBe('Miraj Rural')

    const stored = await apiClient.getDairyById(geoDairy.id)
    expect(stored.location.formattedAddress).toContain('Belanki Cross Road')

    const patched = await apiClient.updateDairyLocation(geoDairy.id, {
      latitude: 16.9,
      longitude: 74.65,
      villageLocality: 'Miraj Rural',
    })
    expect(patched.location.latitude).toBe(16.9)
    expect(fetchSpy).toHaveBeenLastCalledWith(
      expect.stringMatching(/\/dairies\/dairy_geo_9001\/location$/),
      expect.objectContaining({ method: 'PATCH' })
    )
  })

  it('rejects short suspension and reactivation reasons and executes verified deprovision cleanup', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse({ error: 'Suspension reason must be minimum 10 characters' }, 400))
      .mockResolvedValueOnce(mockJsonResponse({ error: 'Reactivation reason must be minimum 10 characters' }, 400))
      .mockResolvedValueOnce(mockJsonResponse({ error: 'Confirmation dairy code mismatch' }, 400))
      .mockResolvedValueOnce(mockJsonResponse({ success: true, message: 'Dairy tenant permanently deprovisioned' }))

    await expect(
      apiClient.suspendDairy({ dairyId: 'dairy_blr_0042', reason: 'Short' }, TEST_SUPER_ADMIN_USER)
    ).rejects.toThrow(/minimum 10 characters/i)

    await expect(
      apiClient.reactivateDairy({ dairyId: 'dairy_blr_0042', reason: 'Short' }, TEST_SUPER_ADMIN_USER)
    ).rejects.toThrow(/minimum 10 characters/i)

    await expect(
      apiClient.deprovisionDairy(
        { dairyId: 'dairy_blr_0042', confirmDairyCode: 'WRONG', reason: 'Cleanup requested' },
        TEST_SUPER_ADMIN_USER
      )
    ).rejects.toThrow(/code mismatch/i)

    const delRes = await apiClient.deprovisionDairy(
      { dairyId: 'dairy_blr_0042', confirmDairyCode: 'DF-BLR-0042', reason: 'Duplicate onboarding removed' },
      TEST_SUPER_ADMIN_USER
    )
    expect(delRes.success).toBe(true)
  })

  it('completes two-factor primary admin activation only with valid token/OTP and rejects static OTP bypasses', async () => {
    const onboardingDairy = {
      ...TEST_DAIRIES[0],
      id: 'dairy_vja_0312',
      code: 'DF-VJA-0312',
      name: 'Krishna Valley Milk Producers',
      status: 'active' as const,
      operationalReadiness: {
        ...TEST_DAIRIES[0].operationalReadiness,
        primaryAdminActivated: true,
        readinessScore: 50,
      },
    }

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        mockJsonResponse({
          success: true,
          data: {
            inviteLink: 'https://super.dfarm.test/activate?token=tok-vja-live&dairyCode=DF-VJA-0312',
            activationToken: 'tok-vja-live',
            dairyCode: 'DF-VJA-0312',
          },
        })
      )
      .mockResolvedValueOnce(
        mockJsonResponse({
          success: true,
          code: 'VALID',
          data: { dairyCode: 'DF-VJA-0312', dairyName: 'Krishna Valley Milk Producers' },
        })
      )
      .mockResolvedValueOnce(mockJsonResponse({ success: true, message: 'Activation OTP dispatched' }))
      .mockResolvedValueOnce(mockJsonResponse({ error: 'Invalid or expired OTP' }, 401))
      .mockResolvedValueOnce(mockJsonResponse({ error: 'Invalid or expired OTP' }, 401))
      .mockResolvedValueOnce(
        mockJsonResponse({ success: true, data: { dairyCode: 'DF-VJA-0312', activated: true } })
      )
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: onboardingDairy }))

    const resent = await apiClient.resendInvitation({ adminId: 'adm-vja-0312' }, TEST_SUPER_ADMIN_USER)
    expect(resent.inviteLink).toContain('/activate?token=')

    const val = await apiClient.validateActivationToken(resent.activationToken, 'DF-VJA-0312')
    expect(val.code).toBe('VALID')
    expect(val.data?.dairyName).toBe('Krishna Valley Milk Producers')

    const otpRes = await apiClient.requestActivationOtp(resent.activationToken, 'DF-VJA-0312')
    expect(otpRes.success).toBe(true)

    await expect(
      apiClient.activatePrimaryAdmin(resent.activationToken, '123456', 'DF-VJA-0312')
    ).rejects.toThrow(/Invalid or expired OTP/i)
    await expect(
      apiClient.activatePrimaryAdmin(resent.activationToken, '555555', 'DF-VJA-0312')
    ).rejects.toThrow(/Invalid or expired OTP/i)

    const activated = await apiClient.activatePrimaryAdmin(resent.activationToken, '849201', 'DF-VJA-0312')
    expect(activated.success).toBe(true)
    expect(activated.dairyCode).toBe('DF-VJA-0312')

    const refreshed = await apiClient.getDairyById('dairy_vja_0312')
    expect(refreshed.status).toBe('active')
    expect(refreshed.operationalReadiness.primaryAdminActivated).toBe(true)
    expect(refreshed.operationalReadiness.readinessScore).toBe(50)
  })

  it('persists dairy configuration via PATCH /dairies/:id/config and fails closed on missing resources', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse({ error: 'Dairy not found' }, 404))
      .mockResolvedValueOnce(mockJsonResponse({ error: 'Not Found' }, 404))
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: { ...TEST_DAIRIES[0], configuration: { ...TEST_DAIRIES[0].configuration, timezone: 'Asia/Kolkata' } } }, 200))

    await expect(apiClient.getDairyById('nonexistent')).rejects.toThrow(/Dairy not found/i)
    await expect(apiClient.validateActivationToken('dead-token', 'DF-SAN-2813')).rejects.toThrow(
      /Not Found|Failed to validate/i
    )
    const updated = await apiClient.updateDairyConfig(
      {
        dairyId: 'dairy_blr_0042',
        configuration: {
          timezone: 'Asia/Kolkata',
          locale: 'en-IN',
          allowSelfRegistration: false,
          offlineSyncGracePeriodHours: 12,
          featureFlags: {
            automaticFatTestingIntegration: true,
            smsAlertsEnabled: true,
            chillingCenterSync: false,
          },
        },
      },
      TEST_SUPER_ADMIN_USER
    )
    expect(updated.configuration.timezone).toBe('Asia/Kolkata')
  })
})
