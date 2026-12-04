import React from 'react'
import type { MilkCategory } from '@/types'
import { useHardware } from '@/context/HardwareContext'

interface MilkCategoryToggleProps {
  selectedCategory: MilkCategory
  onSelectCategory: (category: MilkCategory) => void
}

export const MilkCategoryToggle: React.FC<MilkCategoryToggleProps> = ({
  selectedCategory,
  onSelectCategory,
}) => {
  const { rateCharts, dairySalesRates, activeDairyDebitCard } = useHardware()

  const formatRateSubtext = (cat: MilkCategory): string => {
    if (activeDairyDebitCard) {
      const salesCfg = dairySalesRates[cat]
      if (!salesCfg) return 'Sales rate not configured'
      return `Sale Rate: ₹${Number(salesCfg.ratePerLiter).toFixed(2)}/L (${
        salesCfg.pricingMode === 'FLAT_PER_LITER' ? 'Flat' : 'Formula'
      })`
    }
    const chart = rateCharts[cat]
    if (!chart) return 'Rate chart not synced'
    const baseRate = Number(chart.baseRate || 0)
    return baseRate > 0
      ? `Base: ₹${baseRate.toFixed(2)}/L · v${chart.versionNumber || chart.version || 1}`
      : `Matrix Active · v${chart.versionNumber || chart.version || 1}`
  }

  return (
    <div
      className="grid grid-cols-2 sm:inline-grid sm:grid-cols-2 gap-1.5 sm:gap-2 p-1 rounded-xl bg-dfarm-surface-alt border border-dfarm-border"
      role="radiogroup"
      aria-label="Milk Category"
    >
      <button
        type="button"
        role="radio"
        aria-checked={selectedCategory === 'COW'}
        onClick={() => onSelectCategory('COW')}
        title={formatRateSubtext('COW')}
        className={`min-h-[42px] sm:min-h-[34px] px-3 sm:px-4 py-1.5 rounded-lg text-xs font-extrabold uppercase tracking-wide transition-all cursor-pointer whitespace-nowrap ${
          selectedCategory === 'COW'
            ? 'bg-gradient-to-r from-dfarm-orange to-dfarm-secondary text-white shadow-sm'
            : 'bg-dfarm-surface text-dfarm-text hover:bg-dfarm-peach/40 border border-dfarm-border/70'
        }`}
      >
        Cow Milk
      </button>

      <button
        type="button"
        role="radio"
        aria-checked={selectedCategory === 'BUFFALO'}
        onClick={() => onSelectCategory('BUFFALO')}
        title={formatRateSubtext('BUFFALO')}
        className={`min-h-[42px] sm:min-h-[34px] px-3 sm:px-4 py-1.5 rounded-lg text-xs font-extrabold uppercase tracking-wide transition-all cursor-pointer whitespace-nowrap ${
          selectedCategory === 'BUFFALO'
            ? 'bg-gradient-to-r from-dfarm-orange to-dfarm-secondary text-white shadow-sm'
            : 'bg-dfarm-surface text-dfarm-text hover:bg-dfarm-peach/40 border border-dfarm-border/70'
        }`}
      >
        Buffalo Milk
      </button>
    </div>
  )
}
