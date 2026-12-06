// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import AmcManagementPage from '@/features/amc/AmcManagementPage'
import { apiClient } from '@/api/client'

function renderAmcPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <AmcManagementPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('Super Admin AMC Plan Creation Duplicate & Double-Submit Guard', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(apiClient, 'getAmcPlans').mockResolvedValue([
      {
        id: 'plan-1',
        name: 'Year Mantanence',
        durationMonths: 12,
        priceInr: 4999,
        description: 'Annual plan',
        isActive: true,
        createdAt: new Date().toISOString(),
      },
    ])
    vi.spyOn(apiClient, 'getAmcSubscriptions').mockResolvedValue([])
    vi.spyOn(apiClient, 'getDairies').mockResolvedValue([])
  })

  afterEach(() => {
    cleanup()
  })

  it('displays inline duplicate-name error with active/inactive status, avoids alert(), and preserves form values', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {})
    const err: any = new Error(
      'An AMC plan with this name already exists. Choose another name or inspect the existing plan.',
    )
    err.code = 'AMC_PLAN_NAME_EXISTS'
    err.status = 409
    err.details = {
      existingPlanId: 'c2959f23-64d5-4ea7-b450-7be53aa7a50c',
      existingPlanName: 'Year Mantanence',
      isActive: false,
      status: 'INACTIVE',
    }
    vi.spyOn(apiClient, 'createAmcPlan').mockRejectedValue(err)

    renderAmcPage()

    fireEvent.click(await screen.findByRole('button', { name: /New Plan/i }))

    const nameInput = screen.getByPlaceholderText(/Enterprise Platinum AMC/i) as HTMLInputElement
    const descInput = screen.getByPlaceholderText(/sensor recalibration/i) as HTMLTextAreaElement
    fireEvent.change(nameInput, { target: { value: '  Year Mantanence  ' } })
    fireEvent.change(descInput, { target: { value: 'Preserved description text' } })

    fireEvent.click(screen.getByRole('button', { name: /Save Plan/i }))

    const banner = await screen.findByTestId('create-plan-error-banner')
    expect(banner.textContent).toContain('An AMC plan with this name already exists')
    expect(banner.textContent).toContain('Status: Inactive')
    expect(banner.textContent).toContain('c2959f23-64d5-4ea7-b450-7be53aa7a50c')
    expect(alertSpy).not.toHaveBeenCalled()

    // Entered form values remain intact
    expect(nameInput.value).toBe('  Year Mantanence  ')
    expect(descInput.value).toBe('Preserved description text')
  })

  it('guards against same-tick double clicks so only one POST request is launched', async () => {
    let resolveCreate!: (val: any) => void
    const createSpy = vi.spyOn(apiClient, 'createAmcPlan').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve
        }),
    )

    renderAmcPage()
    fireEvent.click(await screen.findByRole('button', { name: /New Plan/i }))

    const nameInput = screen.getByPlaceholderText(/Enterprise Platinum AMC/i)
    fireEvent.change(nameInput, { target: { value: 'Unique Gold Plan' } })

    const saveBtn = screen.getByRole('button', { name: /Save Plan/i })
    fireEvent.click(saveBtn)
    fireEvent.click(saveBtn)

    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1))
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Unique Gold Plan',
      }),
    )

    resolveCreate({
      id: 'new-plan-1',
      name: 'Unique Gold Plan',
      durationMonths: 12,
      priceInr: 49999,
      isActive: true,
    })

    await waitFor(() => {
      expect(screen.queryByPlaceholderText(/Enterprise Platinum AMC/i)).toBeNull()
    })
  })
})
