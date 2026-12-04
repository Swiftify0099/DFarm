import { describe, it, expect, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { normalizeDairyBill, formatFixed, getBillBadgeVariant } from './billing'
import { BillingManagement } from '@/pages/billing/BillingManagement'
import { api } from '@/api'

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', fullName: 'Dairy Admin', dairyId: 'd1', role: 'DAIRY_ADMIN', permissions: [] },
  }),
}))

describe('billing utils and BillingManagement resilience', () => {
  it('normalizes legacy backend /bills payload fields into DairyBill', () => {
    const bill = normalizeDairyBill({
      id: 'bill-1',
      billNumber: 'BILL-001',
      status: 'GENERATED',
      customerId: 'cust-1',
      customerCode: 'C-101',
      customerName: 'Ramesh Patil',
      totalMilkWeight: 42.5,
      grossMilkAmount: 2125.75,
      feedPurchasesDebit: 350,
      netPayableAmount: 1775.75,
      generatedAt: '2026-11-15T10:00:00.000Z',
    })

    expect(bill.totalMilkVolumeLiters).toBe(42.5)
    expect(bill.totalMilkAmount).toBe(2125.75)
    expect(bill.totalFeedDeduction).toBe(350)
    expect(bill.netPayableAmount).toBe(1775.75)
    expect(bill.cycleName).toBe('Settlement Cycle')
  })

  it('formatFixed never throws on undefined, null, or NaN', () => {
    expect(formatFixed(undefined, 1)).toBe('0.0')
    expect(formatFixed(null, 2)).toBe('0.00')
    expect(formatFixed('not-a-number', 2)).toBe('0.00')
    expect(formatFixed(12.345, 2)).toBe('12.35')
  })

  it('maps bill statuses to badge variants consistently', () => {
    expect(getBillBadgeVariant('SETTLED')).toBe('approved')
    expect(getBillBadgeVariant('APPROVED')).toBe('approved')
    expect(getBillBadgeVariant('FINALIZED')).toBe('approved')
    expect(getBillBadgeVariant('GENERATED')).toBe('pending')
    expect(getBillBadgeVariant('CANCELLED')).toBe('rejected')
  })

  it('renders BillingManagement table without crashing when bill numeric fields are undefined', () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    // Seed cache with a partial/legacy bill object missing totalMilkVolumeLiters, totalMilkAmount, totalFeedDeduction
    queryClient.setQueryData(['dairyBills'], [
      {
        id: 'bill-legacy',
        billNumber: 'BILL-999',
        status: 'GENERATED',
        customerId: 'c1',
        customerCode: 'C-101',
        customerName: 'Suresh',
        netPayableAmount: 500,
        generatedAt: '2026-11-15T00:00:00.000Z',
      },
    ])
    queryClient.setQueryData(['customers'], [])

    vi.spyOn(api.billing, 'getBills').mockResolvedValue([])
    vi.spyOn(api.customers, 'getAll').mockResolvedValue([])

    const html = renderToStaticMarkup(
      React.createElement(
        QueryClientProvider,
        { client: queryClient },
        React.createElement(BillingManagement),
      ),
    )

    expect(html).toContain('BILL-999')
    expect(html).toContain('0.0 L')
    expect(html).toContain('Gross: ₹0.00')
  })
})
