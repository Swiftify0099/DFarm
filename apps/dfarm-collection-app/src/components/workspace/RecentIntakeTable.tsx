import React, { useEffect, useMemo, useState } from 'react'
import type { CollectionTransaction } from '@/types'
import { localDB } from '@/services/local-storage'
import { getStoredOperatorAuth, SYNTHETIC_FALLBACK_CENTER_ID } from '@/api/client'
import { useAuth } from '@/context/AuthContext'
import { useHardware } from '@/context/HardwareContext'
import { ClayCard, ClayBadge, ClayTable } from '@/components/ui'
import { BookOpen, CheckCircle2, CloudOff, AlertTriangle, RefreshCw, XCircle } from 'lucide-react'

interface RecentIntakeTableProps {
  refreshTrigger?: number
}

type JournalTab = 'SHIFT' | 'GENERAL'

export const RecentIntakeTable: React.FC<RecentIntakeTableProps> = ({ refreshTrigger = 0 }) => {
  const { dairyId: authDairyId, operator } = useAuth()
  const { activeSession } = useHardware()
  const [transactions, setTransactions] = useState<CollectionTransaction[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [activeTab, setActiveTab] = useState<JournalTab>('SHIFT')
  const [showAll, setShowAll] = useState(false)

  const { dairyId: storedDairyId, centerId: storedCenterId } = getStoredOperatorAuth()
  const scopedDairyId = (authDairyId || storedDairyId || activeSession?.dairyId || '').trim().toLowerCase()
  const rawCenterId = (operator?.centerId || storedCenterId || activeSession?.centerId || '').trim()
  const scopedCenterId =
    rawCenterId && rawCenterId !== SYNTHETIC_FALLBACK_CENTER_ID ? rawCenterId.toLowerCase() : null

  useEffect(() => {
    let active = true
    const loadTxns = async () => {
      setIsLoading(true)
      try {
        if (!scopedDairyId) {
          if (active) setTransactions([])
          return
        }
        const list = await localDB.getRecentTransactions(500)
        // Strict fail-closed dairy & center scoping over read-only IndexedDB records
        const scoped = list.filter((txn) => {
          const txnDairy = (txn.dairyId || '').trim().toLowerCase()
          if (!txnDairy || txnDairy !== scopedDairyId) return false
          if (scopedCenterId) {
            return Boolean(txn.centerId && txn.centerId.trim().toLowerCase() === scopedCenterId)
          }
          return !txn.centerId
        })
        if (active) setTransactions(scoped)
      } catch (err) {
        console.error('Failed to load recent transactions:', err)
      } finally {
        if (active) setIsLoading(false)
      }
    }
    loadTxns()
    return () => {
      active = false
    }
  }, [refreshTrigger, scopedDairyId, scopedCenterId, activeSession?.id])

  const filteredTransactions = useMemo(() => {
    if (activeTab === 'SHIFT') {
      if (!activeSession?.id) return []
      return transactions.filter((txn) => txn.sessionId === activeSession.id)
    }
    return transactions
  }, [activeTab, transactions, activeSession?.id])

  const visibleTransactions = useMemo(() => {
    return showAll ? filteredTransactions : filteredTransactions.slice(0, 5)
  }, [filteredTransactions, showAll])

  const renderSyncStatus = (txn: CollectionTransaction) => {
    if (txn.syncStatus === 'SYNCED_CLOUD') {
      return (
        <div className="inline-flex flex-col items-start">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
            <CheckCircle2 className="w-3 h-3 shrink-0" />
            <span>Synced</span>
          </span>
          {(txn.receiptNumber || txn.serverTransactionId) && (
            <span className="font-mono text-[9px] text-emerald-700 mt-0.5 pl-1">
              {txn.receiptNumber || txn.serverTransactionId?.slice(0, 8)}
            </span>
          )}
        </div>
      )
    }
    if (txn.syncStatus === 'SYNCING') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200 text-[10px] font-bold">
          <RefreshCw className="w-3 h-3 animate-spin shrink-0" />
          <span>Syncing</span>
        </span>
      )
    }
    if (txn.syncStatus === 'DEVICE_AUTH_REQUIRED' || txn.syncStatus === 'AUTH_REQUIRED') {
      return (
        <span
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-300 text-[10px] font-bold"
          title={txn.syncErrorMessage || 'Station authentication required'}
        >
          <AlertTriangle className="w-3 h-3 shrink-0" />
          <span>{txn.syncStatus}</span>
        </span>
      )
    }
    if (
      txn.syncStatus === 'REJECTED' ||
      txn.syncStatus === 'MANUAL_REVIEW' ||
      txn.syncStatus === 'DEVICE_BLOCKED'
    ) {
      return (
        <div
          className="inline-flex flex-col items-start"
          title={txn.syncErrorMessage || txn.syncErrorCode || ''}
        >
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">
            <XCircle className="w-3 h-3 shrink-0" />
            <span>{txn.syncStatus}</span>
          </span>
          {txn.syncErrorCode && (
            <span className="font-mono text-[9px] text-rose-700 mt-0.5 pl-1">{txn.syncErrorCode}</span>
          )}
        </div>
      )
    }
    if (txn.syncStatus === 'RETRYABLE') {
      return (
        <span
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold"
          title={txn.syncErrorMessage || undefined}
        >
          <RefreshCw className="w-3 h-3 shrink-0" />
          <span>Retryable</span>
        </span>
      )
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold">
        <CloudOff className="w-3 h-3 shrink-0" />
        <span>Queued</span>
      </span>
    )
  }

  const columns = [
    {
      key: 'time',
      header: 'Time',
      render: (txn: CollectionTransaction) => (
        <span className="font-mono text-xs text-dfarm-text-secondary">
          {new Date(txn.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </span>
      ),
    },
    {
      key: 'transactionCode',
      header: 'Txn ID',
      render: (txn: CollectionTransaction) => (
        <span className="font-mono text-xs font-semibold text-dfarm-text">{txn.transactionCode}</span>
      ),
    },
    {
      key: 'customer',
      header: 'Farmer Code / Name',
      render: (txn: CollectionTransaction) => (
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs font-bold text-dfarm-text-secondary">
            {txn.customerCode}
          </span>
          <span className="font-semibold text-dfarm-text text-xs">{txn.customerName}</span>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Milk Type',
      render: (txn: CollectionTransaction) => (
        <ClayBadge variant={txn.milkCategory === 'COW' ? 'cow' : 'buffalo'} size="sm">
          {txn.milkCategory === 'COW' ? 'Cow Milk' : 'Buffalo Milk'}
        </ClayBadge>
      ),
    },
    {
      key: 'weight',
      header: 'Volume',
      render: (txn: CollectionTransaction) => (
        <span className="font-mono font-bold text-xs text-dfarm-text tabular-nums">
          {txn.weightLiters.toFixed(2)} L
        </span>
      ),
    },
    {
      key: 'quality',
      header: 'Fat / SNF',
      render: (txn: CollectionTransaction) => (
        <span className="font-mono text-xs text-dfarm-text-secondary tabular-nums">
          {txn.fatPercentage.toFixed(1)}% / {txn.snfPercentage !== null && txn.snfPercentage !== undefined ? `${txn.snfPercentage.toFixed(1)}%` : '—'}
        </span>
      ),
    },
    {
      key: 'rate',
      header: 'Rate',
      render: (txn: CollectionTransaction) => (
        <span className="font-mono text-xs text-dfarm-text tabular-nums">
          ₹{txn.appliedRatePerLiter.toFixed(2)}
        </span>
      ),
    },
    {
      key: 'amount',
      header: 'Net Total',
      render: (txn: CollectionTransaction) => (
        <span className="font-mono font-extrabold text-xs text-dfarm-text tabular-nums">
          ₹{txn.totalAmount.toFixed(2)}
        </span>
      ),
    },
    {
      key: 'sync',
      header: 'Status',
      render: (txn: CollectionTransaction) => renderSyncStatus(txn),
    },
  ]

  const emptyMessage =
    activeTab === 'SHIFT' && !activeSession
      ? 'No active shift session open.'
      : activeTab === 'SHIFT'
      ? 'No milk intakes recorded in this active shift session yet.'
      : 'No local intake records found for this dairy center.'

  const emptySubtext =
    activeTab === 'SHIFT' && !activeSession
      ? 'Shifts open and close automatically during scheduled hours (05:00–12:00 & 16:00–23:00). Switch to General to view previous records.'
      : 'Collections recorded on this terminal will appear here immediately.'

  return (
    <ClayCard className="p-3.5 sm:p-4 lg:p-5 bg-dfarm-surface flex flex-col space-y-3">
      {/* Header Row: Title + Tabs + Latest 5 / View All */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-dfarm-peach/70 flex items-center justify-center text-dfarm-orange shrink-0">
              <BookOpen className="w-4 h-4" />
            </div>
            <h3 className="text-sm sm:text-[15px] font-extrabold text-dfarm-text uppercase tracking-wide">
              Recent Intake Journal
            </h3>
          </div>

          {/* Shift Intake / General Tabs */}
          <div
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-dfarm-surface-alt border border-dfarm-border"
            role="tablist"
            aria-label="Journal scope"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'SHIFT'}
              onClick={() => setActiveTab('SHIFT')}
              className={`min-h-[34px] px-3 py-1 rounded-lg text-[11px] font-extrabold uppercase tracking-wide transition-all cursor-pointer ${
                activeTab === 'SHIFT'
                  ? 'bg-dfarm-orange text-white shadow-sm'
                  : 'text-dfarm-text-muted hover:text-dfarm-text'
              }`}
            >
              Shift Intake
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'GENERAL'}
              onClick={() => setActiveTab('GENERAL')}
              className={`min-h-[34px] px-3 py-1 rounded-lg text-[11px] font-extrabold uppercase tracking-wide transition-all cursor-pointer ${
                activeTab === 'GENERAL'
                  ? 'bg-dfarm-orange text-white shadow-sm'
                  : 'text-dfarm-text-muted hover:text-dfarm-text'
              }`}
            >
              General
            </button>
          </div>
        </div>

        {/* Latest 5 · View All Control */}
        <div className="flex items-center gap-2 text-xs">
          {filteredTransactions.length > 5 ? (
            <button
              type="button"
              onClick={() => setShowAll((prev) => !prev)}
              className="min-h-[34px] px-2.5 py-1 rounded-lg font-bold text-dfarm-text hover:text-dfarm-orange hover:bg-dfarm-peach/40 transition-colors cursor-pointer flex items-center gap-1.5"
            >
              {showAll ? (
                <>
                  <span className="text-dfarm-text-muted">Showing {filteredTransactions.length}</span>
                  <span>·</span>
                  <span className="text-dfarm-orange">Show Latest 5</span>
                </>
              ) : (
                <>
                  <span className="text-dfarm-text-muted">Latest 5</span>
                  <span>·</span>
                  <span className="text-dfarm-orange">View All ({filteredTransactions.length}) →</span>
                </>
              )}
            </button>
          ) : (
            <span className="text-xs font-semibold text-dfarm-text-muted">
              Latest 5 · {filteredTransactions.length}{' '}
              {filteredTransactions.length === 1 ? 'Record' : 'Records'}
            </span>
          )}
        </div>
      </div>

      {/* Desktop Table Presentation (>= md) */}
      <div className="hidden md:block">
        <ClayTable
          columns={columns}
          data={visibleTransactions}
          keyExtractor={(item) => item.clientIntakeUuid || item.id}
          isLoading={isLoading}
          emptyMessage={emptyMessage}
          emptySubtext={emptySubtext}
          className={showAll ? 'max-h-96 overflow-y-auto' : ''}
        />
      </div>

      {/* Mobile Record Cards Presentation (< md) */}
      <div className="md:hidden">
        {isLoading ? (
          <div className="py-6 text-center text-xs text-dfarm-text-muted font-semibold">
            Loading local intake journal...
          </div>
        ) : visibleTransactions.length === 0 ? (
          <div className="py-6 px-3 text-center rounded-xl bg-dfarm-surface-alt border border-dashed border-dfarm-border space-y-1">
            <p className="text-xs font-bold text-dfarm-text">{emptyMessage}</p>
            <p className="text-[11px] text-dfarm-text-muted">{emptySubtext}</p>
          </div>
        ) : (
          <div className={`space-y-2 ${showAll ? 'max-h-[420px] overflow-y-auto pr-0.5' : ''}`}>
            {visibleTransactions.map((txn) => (
              <div
                key={txn.clientIntakeUuid || txn.id}
                className="rounded-xl bg-dfarm-surface-alt/80 border border-dfarm-border p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[11px] font-mono text-dfarm-text-muted min-w-0">
                    <span>
                      {new Date(txn.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    <span>•</span>
                    <span className="font-semibold text-dfarm-text-secondary truncate">
                      {txn.transactionCode}
                    </span>
                  </div>
                  <div className="shrink-0">{renderSyncStatus(txn)}</div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-dfarm-text truncate">
                      <span className="font-mono text-dfarm-orange mr-1.5">{txn.customerCode}</span>
                      <span>{txn.customerName}</span>
                    </p>
                  </div>
                  <ClayBadge
                    variant={txn.milkCategory === 'COW' ? 'cow' : 'buffalo'}
                    size="sm"
                    className="shrink-0"
                  >
                    {txn.milkCategory === 'COW' ? 'Cow' : 'Buffalo'}
                  </ClayBadge>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-dfarm-border/60 text-xs">
                  <span className="font-mono text-[11px] text-dfarm-text-secondary tabular-nums">
                    {txn.weightLiters.toFixed(2)} L • {txn.fatPercentage.toFixed(1)}% /{' '}
                    {txn.snfPercentage !== null && txn.snfPercentage !== undefined ? `${txn.snfPercentage.toFixed(1)}%` : '—'} • ₹{txn.appliedRatePerLiter.toFixed(2)}/L
                  </span>
                  <span className="font-mono font-extrabold text-sm text-dfarm-text tabular-nums shrink-0">
                    ₹{txn.totalAmount.toFixed(2)}
                  </span>
                </div>

                {txn.syncErrorMessage && (
                  <p className="text-[10px] text-rose-700 font-medium leading-snug">
                    {txn.syncErrorMessage}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </ClayCard>
  )
}
