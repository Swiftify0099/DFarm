// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'

const authState = {
  user: {
    id: 'staff-1',
    mobileNumber: '+919999999999',
    fullName: 'Mahesh Patil',
    dairyId: 'dairy-1',
    dairyName: 'Sahyadri Cooperative Dairy',
    dairyCode: 'SAHY-01',
    isPrimaryAdmin: true,
    role: 'DAIRY_OWNER' as string,
    permissions: ['helpdesk:read', 'helpdesk:create', 'helpdesk:manage', 'reports:dairy_read'],
    lastLoginAt: new Date().toISOString(),
    sessionToken: 'tok-staff',
  },
  isAuthenticated: true,
  isFarmer: false,
  timezone: 'Asia/Kolkata',
  serverBusinessDate: '2026-12-15',
  hasPermission: (perm: string) => authState.user.permissions.includes(perm),
}

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => authState,
  formatDateInTz: (v: string) => v || '2026-12-15',
}))

import { I18nProvider } from '@/i18n/I18nContext'
import { SupportHelpdesk } from '@/pages/support/SupportHelpdesk'
import { api } from '@/api'

function renderPage(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <MemoryRouter>{ui}</MemoryRouter>
      </QueryClientProvider>
    </I18nProvider>
  )
}

describe('Phase 2C Support Helpdesk UI Tests (Farmer & Dairy Staff Workflows)', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    authState.isFarmer = false
    authState.user.role = 'DAIRY_OWNER'
    authState.user.permissions = ['helpdesk:read', 'helpdesk:create', 'helpdesk:manage', 'reports:dairy_read']
  })

  afterEach(() => {
    cleanup()
  })

  it('renders Dairy Staff Inbox, SLA stats, ticket details, public vs internal note reply & workflow actions', async () => {
    const sampleTicket = {
      id: 'tkt-1',
      ticketNumber: 'TKT-261215-ABCD',
      organizationId: 'dairy-1',
      centerId: 'ctr-1',
      centerName: 'Main Center',
      requesterActorType: 'FARMER',
      requesterRoleSnapshot: 'FARMER_CUSTOMER',
      requesterName: 'Ramesh Shinde',
      category: 'BILLING_PAYMENTS',
      subcategory: 'RATE_CALCULATION',
      priority: 'HIGH',
      status: 'OPEN',
      subject: 'Cow FAT rate check for Dec 10',
      description: 'Slip shows 4.5% FAT vs 4.1% in summary.',
      attachmentNames: [],
      escalationLevel: 0,
      escalationTarget: 'NONE',
      slaResponseDueAt: new Date(Date.now() + 3600000).toISOString(),
      slaResolutionDueAt: new Date(Date.now() + 14400000).toISOString(),
      slaBreachedFlag: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }

    vi.spyOn(api.support, 'listTickets').mockResolvedValue([sampleTicket])
    vi.spyOn(api.support, 'listKb').mockResolvedValue([
      {
        id: 'faq-1',
        category: 'BILLING_PAYMENTS',
        title: 'How daily milk rate works',
        body: 'Rates lock to published charts.',
      },
    ])
    vi.spyOn(api.support, 'getAnalytics').mockResolvedValue({
      totalTickets: 1,
      openCount: 1,
      waitingForCustomerCount: 0,
      escalatedCount: 0,
      platformEscalatedCount: 0,
      resolvedCount: 0,
      slaBreachedCount: 0,
      responseBreachedCount: 0,
      resolutionBreachedCount: 0,
      avgFirstResponseMinutes: 12,
      avgResolutionMinutes: 45,
      byCenter: [{ centerId: 'ctr-1', centerName: 'Main Center', count: 1, breachedCount: 0 }],
      byCategory: [{ category: 'BILLING_PAYMENTS', count: 1 }],
    })
    vi.spyOn(api.support, 'getSla').mockResolvedValue([
      { priority: 'HIGH', firstResponseMinutes: 60, resolutionMinutes: 480, escalationMinutes: 240 },
    ])
    vi.spyOn(api.staff, 'getCenters').mockResolvedValue([{ id: 'ctr-1', code: 'CTR-A', name: 'Main Center' }])
    vi.spyOn(api.staff, 'getAll').mockResolvedValue([
      { id: 'staff-1', fullName: 'Mahesh Patil', role: 'DAIRY_OWNER', status: 'ACTIVE' } as any,
    ])
    vi.spyOn(api.support, 'getTicketDetail').mockResolvedValue({
      ticket: sampleTicket,
      comments: [
        {
          id: 'msg-1',
          ticketId: 'tkt-1',
          authorName: 'Mahesh Patil',
          authorRole: 'DAIRY_OWNER',
          message: 'Internal analyzer audit started.',
          isInternalNote: true,
          visibilityScope: 'INTERNAL_DAIRY',
          attachmentNames: [],
          createdAt: new Date().toISOString(),
        },
      ],
      messages: [],
      attachments: [],
      history: [
        {
          id: 'hist-1',
          eventType: 'CREATED',
          actorName: 'Ramesh Shinde',
          actorRole: 'FARMER_CUSTOMER',
          createdAt: new Date().toISOString(),
        },
      ],
    })
    const addCommentSpy = vi.spyOn(api.support, 'addComment').mockResolvedValue({ id: 'msg-2' })

    renderPage(<SupportHelpdesk />)

    await waitFor(() => expect(screen.getByText('Cow FAT rate check for Dec 10')).toBeInTheDocument())
    fireEvent.click(screen.getByText('Cow FAT rate check for Dec 10'))

    await waitFor(() => expect(screen.getByText('Internal analyzer audit started.')).toBeInTheDocument())
    expect(screen.getByText('Wait Customer')).toBeInTheDocument()
    expect(screen.getByText('Escalate')).toBeInTheDocument()

    const replyInput = screen.getByPlaceholderText('Write response message...')
    fireEvent.change(replyInput, { target: { value: 'Checking your Dec 10 pour slip now.' } })
    fireEvent.click(screen.getByText('Send Reply'))

    await waitFor(() =>
      expect(addCommentSpy).toHaveBeenCalledWith('tkt-1', {
        message: 'Checking your Dec 10 pour slip now.',
        isInternalNote: false,
        visibilityScope: 'PUBLIC',
      })
    )
  })

  it('hides staff analytics, SLA policies & internal note controls in Farmer Portal view and allows reopen', async () => {
    authState.isFarmer = true
    authState.user.role = 'FARMER_CUSTOMER'
    authState.user.permissions = ['helpdesk:read', 'helpdesk:create']

    const resolvedTicket = {
      id: 'tkt-f1',
      ticketNumber: 'TKT-261215-FARM',
      organizationId: 'dairy-1',
      requesterActorType: 'FARMER',
      requesterName: 'Ramesh Shinde',
      category: 'BONUS_INCENTIVES',
      priority: 'MEDIUM',
      status: 'RESOLVED',
      subject: 'Diwali Bonus calculation query',
      description: 'Check eligibility liters.',
      attachmentNames: [],
      escalationLevel: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }

    vi.spyOn(api.support, 'listTickets').mockResolvedValue([resolvedTicket])
    vi.spyOn(api.support, 'listKb').mockResolvedValue([])
    vi.spyOn(api.support, 'getTicketDetail').mockResolvedValue({
      ticket: resolvedTicket,
      comments: [],
      messages: [],
      attachments: [],
      history: [],
    })
    const reopenSpy = vi.spyOn(api.support, 'reopenTicket').mockResolvedValue({ ...resolvedTicket, status: 'IN_PROGRESS' })

    renderPage(<SupportHelpdesk />)

    await waitFor(() => expect(screen.getByText('Farmer Help & Support Portal')).toBeInTheDocument())
    const ticketCard = await screen.findByText('Diwali Bonus calculation query')
    expect(screen.queryByText('SLA Policies & Reports')).not.toBeInTheDocument()
    expect(screen.queryByText('Internal Dairy Note (hidden from farmer)')).not.toBeInTheDocument()

    fireEvent.click(ticketCard)
    await waitFor(() => expect(screen.getByText('Reopen Issue')).toBeInTheDocument())
    fireEvent.click(screen.getByText('Reopen Issue'))

    const reasonInput = screen.getByPlaceholderText('Provide clear context for audit log...')
    fireEvent.change(reasonInput, { target: { value: 'Total liters missing afternoon pour' } })
    fireEvent.click(screen.getByText('Confirm'))

    await waitFor(() =>
      expect(reopenSpy).toHaveBeenCalledWith('tkt-f1', 'Total liters missing afternoon pour')
    )
  })
})
