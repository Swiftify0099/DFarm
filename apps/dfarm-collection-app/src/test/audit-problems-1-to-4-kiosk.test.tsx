// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'

const hardwareMockState = {
  measurementConfig: {
    id: 'mc-1',
    organizationId: 'dairy-1',
    centerId: null,
    versionNumber: 1,
    isActive: true,
    fatEnabled: true,
    fatRequired: true,
    fatUsedForRate: true,
    snfEnabled: false,
    snfRequired: false,
    snfUsedForRate: false,
    degreeEnabled: false,
    degreeRequired: false,
    degreeUsedForRate: false,
    degreeFieldMeaning: 'CLR_LACTOMETER_DEGREE' as const,
    degreeUnit: 'CLR' as const,
    pricingAxesMode: 'FAT_ONLY' as const,
    morningShiftStartHour: 4,
    morningShiftEndHour: 15,
    fatMin: 2,
    fatMax: 15,
    snfMin: 6,
    snfMax: 12,
    degreeMin: 15,
    degreeMax: 45,
  },
}

vi.mock('@/context/HardwareContext', () => ({
  useHardware: () => ({
    measurements: {
      weightLiters: 10,
      fat: 4.0,
      snf: null,
      clrDensity: null,
      temperature: 26,
      scaleConnected: false,
      scaleStable: true,
      analyzerConnected: false,
      opticalLactometerOk: false,
      readingsValid: true,
      validationErrors: [],
    },
    measurementProvenance: {
      weightSource: 'MANUAL',
      fatSource: 'MANUAL',
      snfSource: 'MANUAL',
      clrSource: 'MANUAL',
      manualOverride: false,
    },
    setMeasurementProvenance: vi.fn(),
    updateMeasurements: vi.fn(),
    tareScale: vi.fn(),
    snfFormula: {
      version: 1,
      name: 'Standard',
      expression: 'CLR/4 + 0.21*FAT + 0.36',
      clrDivisor: 4,
      fatMultiplier: 0.21,
      constantTerm: 0.36,
      minValidClr: 15,
      maxValidClr: 45,
      isDefault: true,
    },
    measurementConfig: hardwareMockState.measurementConfig,
    collectionWorkflowState: 'IDENTIFIED',
    activeAttempt: null,
  }),
}))

import { MeasurementPanel } from '@/components/workspace/MeasurementPanel'
import { ratesApi } from '@/api/client'
import { calculateAuthoritativeMilkPrice } from '@dfarm/shared-types'

describe('Collection App Problems 2 & 3: Measurement Gating & Online/Offline Pricing Parity', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it('P2: MeasurementPanel hides SNF & Degree inputs in FAT_ONLY mode, and renders them only when configured', () => {
    // 1. FAT_ONLY: only Weight + Fat visible; SNF and Degree disabled & hidden
    hardwareMockState.measurementConfig = {
      ...hardwareMockState.measurementConfig,
      snfEnabled: false,
      snfRequired: false,
      snfUsedForRate: false,
      degreeEnabled: false,
      degreeRequired: false,
      degreeUsedForRate: false,
      pricingAxesMode: 'FAT_ONLY',
    }
    const view1 = render(<MeasurementPanel />)
    expect(screen.getByText('FAT')).toBeTruthy()
    expect(screen.queryByText('SNF')).toBeNull()
    expect(screen.queryByText('Degree (CLR)')).toBeNull()
    view1.unmount()

    // 2. FAT_SNF_DEGREE: Weight + Fat + SNF + Degree (CLR) rendered
    hardwareMockState.measurementConfig = {
      ...hardwareMockState.measurementConfig,
      snfEnabled: true,
      snfRequired: true,
      snfUsedForRate: true,
      degreeEnabled: true,
      degreeRequired: true,
      degreeUsedForRate: false,
      pricingAxesMode: 'FAT_SNF',
    }
    render(<MeasurementPanel />)
    expect(screen.getByText('FAT')).toBeTruthy()
    expect(screen.getByText('SNF')).toBeTruthy()
    expect(screen.getByText('Degree (CLR)')).toBeTruthy()
  })

  it('P3: ratesApi.calculateRate uses shared ROUND_HALF_UP engine matching backend identically & rejects missing cells', () => {
    const chart: any = {
      id: 'rc-1',
      versionId: 'rcv-1',
      dairyId: 'dairy-1',
      milkCategory: 'COW',
      pricingType: 'GRID',
      axesMode: 'FAT_SNF',
      version: 2,
      baseFat: 4.0,
      baseSnf: 8.5,
      baseRatePerLiter: 40,
      effectiveFrom: '2026-01-01',
      isActive: true,
      cells: [
        { fat: 4.0, snf: 8.5, ratePerLiter: 45.5 },
        { fat: 4.5, snf: 8.5, ratePerLiter: 48.0 },
      ],
    }

    const clientRes = ratesApi.calculateRate('COW', 4.0, 8.5, chart, { weightLiters: 10.55 })
    const sharedRes = calculateAuthoritativeMilkPrice({
      chart: {
        chartId: chart.id,
        versionId: chart.versionId,
        versionNumber: chart.version,
        milkCategory: 'COW',
        pricingType: 'GRID',
        axesMode: 'FAT_SNF',
        cells: [{ fat: 4.0, snf: 8.5, ratePerLiter: 45.5 }, { fat: 4.5, snf: 8.5, ratePerLiter: 48.0 }],
      },
      milkCategory: 'COW',
      weightLiters: 10.55,
      fatPercentage: 4.0,
      snfPercentage: 8.5,
    })

    expect(clientRes.isValid).toBe(true)
    expect(clientRes.ratePerLiter).toBe(sharedRes.ratePerLiter)
    expect(clientRes.totalAmount).toBe(sharedRes.totalAmount)
    expect(clientRes.totalAmount).toBe(480.03) // Exact ROUND_HALF_UP paise

    // Missing cell 4.2% fat must fail (zero silent interpolation)
    const missingRes = ratesApi.calculateRate('COW', 4.2, 8.5, chart, { weightLiters: 10 })
    expect(missingRes.isValid).toBe(false)
    expect(missingRes.ratePerLiter).toBe(0)
  })
})
