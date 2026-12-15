import React, { useState, useEffect } from 'react'
import { useHardware } from '@/context/HardwareContext'
import { sessionsApi } from '@/api/client'
import type { ActiveCollectionSession } from '@/types'
import { ClayCard, ClayButton, ClayBadge } from '@/components/ui'
import { RecentIntakeTable } from '@/components/workspace/RecentIntakeTable'
import { SessionSummaryModal } from './SessionSummaryModal'
import { Clock, Milk, Wallet, Activity, Users, Printer, RefreshCw, Calendar } from 'lucide-react'

function formatHour(hour?: number): string {
  const h = Number(hour ?? 0)
  return `${String(((h % 24) + 24) % 24).padStart(2, '0')}:00`
}

export const SessionManagement: React.FC = () => {
  const { activeSession, serverTimeContext, refreshSession } = useHardware()
  const [isSummaryModalOpen, setIsSummaryModalOpen] = useState(false)
  const [sessionHistory, setSessionHistory] = useState<ActiveCollectionSession[]>([])
  const [isLoadingHistory, setIsLoadingHistory] = useState(false)

  useEffect(() => {
    void refreshSession().catch(() => {})
    let cancelled = false
    setIsLoadingHistory(true)
    sessionsApi
      .getAll()
      .then((list) => {
        if (!cancelled) setSessionHistory(Array.isArray(list) ? list : [])
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsLoadingHistory(false)
      })
    return () => {
      cancelled = true
    }
  }, [refreshSession])

  const morningStart = serverTimeContext?.morningShiftStartHour ?? 5
  const morningEnd = serverTimeContext?.morningShiftEndHour ?? 12
  const eveningStart = serverTimeContext?.eveningShiftStartHour ?? 16
  const eveningEnd = serverTimeContext?.eveningShiftEndHour ?? 23
  const nextWindowNotice =
    serverTimeContext?.nextWindowLabel ||
    (serverTimeContext?.nextShift === 'EVENING'
      ? `Evening shift opens at ${formatHour(eveningStart)}`
      : `Morning shift opens at ${formatHour(morningStart)}`)

  const handleRefresh = async () => {
    setIsLoadingHistory(true)
    try {
      await refreshSession()
      const list = await sessionsApi.getAll()
      setSessionHistory(Array.isArray(list) ? list : [])
    } finally {
      setIsLoadingHistory(false)
    }
  }

  if (!activeSession) {
    return (
      <div className="max-w-7xl mx-auto py-4 space-y-6">
        <ClayCard className="p-6 sm:p-8 text-center space-y-4 max-w-xl mx-auto bg-cream">
          <div className="w-14 h-14 rounded-full bg-peach flex items-center justify-center text-primary-orange mx-auto">
            <Clock className="w-7 h-7" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-text-primary">
              {serverTimeContext?.isCollectionOpen
                ? 'Waiting for Active Shift Session'
                : 'Collection Closed Outside Shift Hours'}
            </h3>
            <p className="text-xs sm:text-sm text-text-secondary mt-1.5">
              {serverTimeContext?.isCollectionOpen
                ? `Active ${serverTimeContext.shift} shift (${serverTimeContext.businessDate}) opens automatically when connected.`
                : `${nextWindowNotice}.`}
            </p>
            <p className="text-[11px] font-mono text-text-muted mt-2">
              Schedule ({serverTimeContext?.timezone || 'Asia/Kolkata'}): Morning {formatHour(morningStart)}–
              {formatHour(morningEnd)} • Evening {formatHour(eveningStart)}–{formatHour(eveningEnd)}
            </p>
          </div>
          <div className="flex items-center justify-center">
            <ClayButton
              variant="secondary"
              size="sm"
              onClick={handleRefresh}
              disabled={isLoadingHistory}
              className="flex items-center gap-1.5 text-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingHistory ? 'animate-spin' : ''}`} />
              <span>Refresh Shift Status</span>
            </ClayButton>
          </div>
        </ClayCard>

        {sessionHistory.length > 0 && (
          <ClayCard className="p-5 bg-cream space-y-3">
            <div className="flex items-center justify-between border-b border-border-subtle pb-2.5">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-primary-orange" />
                <h4 className="text-sm font-bold text-text-primary uppercase tracking-wide">
                  Recent Shift History
                </h4>
              </div>
              <span className="text-xs text-text-muted">{sessionHistory.length} records</span>
            </div>
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {sessionHistory.slice(0, 15).map((s) => (
                <div
                  key={s.id}
                  className="p-3 rounded-xl bg-white border border-border-subtle flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-text-primary">{s.sessionCode}</span>
                    <ClayBadge variant={s.status === 'OPEN' ? 'success' : 'secondary'} size="sm">
                      {s.status}
                    </ClayBadge>
                    <ClayBadge variant={s.shift === 'MORNING' ? 'warning' : 'primary'} size="sm">
                      {s.shift}
                    </ClayBadge>
                  </div>
                  <div className="font-mono text-text-secondary flex items-center gap-3">
                    <span>{s.businessDate || s.date}</span>
                    <span>{Number(s.totals?.totalLiters || 0).toFixed(2)} L</span>
                    <span className="font-bold text-text-primary">
                      ₹{Number(s.totals?.totalAmount || 0).toFixed(2)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </ClayCard>
        )}

        <RecentIntakeTable />
      </div>
    )
  }

  const isOpen = activeSession.status === 'OPEN'

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Session Title & Monitoring Bar (Automatic Shift Schedule) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2">
            <Clock className="w-5 h-5 text-primary-orange" />
            <h2 className="text-xl font-bold text-text-primary">Shift Sessions (F3)</h2>
          </div>
          <p className="text-xs text-text-muted mt-1">
            Automatic shift schedule: Morning {formatHour(morningStart)}–{formatHour(morningEnd)} • Evening{' '}
            {formatHour(eveningStart)}–{formatHour(eveningEnd)} ({serverTimeContext?.timezone || 'Asia/Kolkata'}).
          </p>
        </div>

        <div className="flex items-center space-x-2">
          <ClayButton
            variant="secondary"
            size="sm"
            onClick={handleRefresh}
            disabled={isLoadingHistory}
            className="flex items-center space-x-1.5 text-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingHistory ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </ClayButton>

          <ClayButton
            variant="outline"
            size="sm"
            onClick={() => setIsSummaryModalOpen(true)}
            className="flex items-center space-x-1.5 text-xs"
          >
            <Printer className="w-4 h-4" />
            <span>Shift Summary</span>
          </ClayButton>
        </div>
      </div>

      {/* Active Session Status Card */}
      <ClayCard
        className={`p-5 bg-cream border-l-4 ${
          isOpen ? 'border-l-primary-orange' : 'border-l-stone-400'
        }`}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center space-x-2">
              <span className="font-mono font-bold text-sm text-text-primary">
                {activeSession.sessionCode}
              </span>
              <ClayBadge variant={isOpen ? 'success' : 'secondary'} size="sm">
                {activeSession.status}
              </ClayBadge>
              <ClayBadge variant={activeSession.shift === 'MORNING' ? 'warning' : 'primary'} size="sm">
                {activeSession.shift} SHIFT
              </ClayBadge>
            </div>
            <p className="text-xs text-text-secondary">
              Opened by <strong>{activeSession.openingOperatorName}</strong> at{' '}
              {new Date(activeSession.openedAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
              {activeSession.closedAt && (
                <span>
                  {' '}
                  • Closed at{' '}
                  {new Date(activeSession.closedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              )}
            </p>
          </div>

          <div className="text-right text-xs text-text-muted font-mono flex items-center md:flex-col md:items-end justify-between">
            <p>Terminal: {activeSession.deviceName}</p>
            <p>Date: {activeSession.date}</p>
          </div>
        </div>
      </ClayCard>

      {/* Aggregates Cards Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {/* Total Liters */}
        <ClayCard className="p-4 bg-cream flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-text-secondary uppercase">Total Milk Intake</span>
            <div className="w-7 h-7 rounded-lg bg-peach flex items-center justify-center text-primary-orange">
              <Milk className="w-4 h-4" />
            </div>
          </div>
          <div className="my-3">
            <span className="text-2xl font-mono font-bold text-text-primary">
              {activeSession.totals.totalLiters.toFixed(2)}
            </span>
            <span className="text-xs text-text-muted ml-1">Liters</span>
          </div>
          <div className="text-[11px] text-text-muted flex justify-between pt-2 border-t border-border-subtle">
            <span>Cow: {activeSession.totals.cowLiters.toFixed(1)} L</span>
            <span>Buf: {activeSession.totals.buffaloLiters.toFixed(1)} L</span>
          </div>
        </ClayCard>

        {/* Total Financial Value */}
        <ClayCard className="p-4 bg-cream flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-text-secondary uppercase">Gross Payout</span>
            <div className="w-7 h-7 rounded-lg bg-peach flex items-center justify-center text-primary-orange">
              <Wallet className="w-4 h-4" />
            </div>
          </div>
          <div className="my-3">
            <span className="text-2xl font-mono font-bold text-primary-orange">
              ₹ {activeSession.totals.totalAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
            </span>
          </div>
          <div className="text-[11px] text-text-muted pt-2 border-t border-border-subtle">
            <span>Calculated via Rate Chart Matrix</span>
          </div>
        </ClayCard>

        {/* Weighted Quality (Fat / SNF) */}
        <ClayCard className="p-4 bg-cream flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-text-secondary uppercase">Weighted Quality</span>
            <div className="w-7 h-7 rounded-lg bg-peach flex items-center justify-center text-primary-orange">
              <Activity className="w-4 h-4" />
            </div>
          </div>
          <div className="my-3">
            <span className="text-2xl font-mono font-bold text-text-primary">
              {activeSession.totals.averageFat.toFixed(2)}%
            </span>
            <span className="text-xs text-text-muted ml-1">Fat</span>
          </div>
          <div className="text-[11px] text-text-muted flex justify-between pt-2 border-t border-border-subtle">
            <span>Average SNF:</span>
            <span className="font-semibold text-text-primary">
              {activeSession.totals.averageSnf.toFixed(2)}%
            </span>
          </div>
        </ClayCard>

        {/* Total Transactions */}
        <ClayCard className="p-4 bg-cream flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-text-secondary uppercase">Patron Deliveries</span>
            <div className="w-7 h-7 rounded-lg bg-peach flex items-center justify-center text-primary-orange">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="my-3">
            <span className="text-2xl font-mono font-bold text-text-primary">
              {activeSession.totals.transactionCount}
            </span>
            <span className="text-xs text-text-muted ml-1">Intakes</span>
          </div>
          <div className="text-[11px] text-text-muted pt-2 border-t border-border-subtle">
            <span>100% verified identities</span>
          </div>
        </ClayCard>
      </div>

      {/* Shift History Table (Read-Only Monitoring) */}
      {sessionHistory.length > 0 && (
        <ClayCard className="p-5 bg-cream space-y-3">
          <div className="flex items-center justify-between border-b border-border-subtle pb-2.5">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-primary-orange" />
              <h4 className="text-sm font-bold text-text-primary uppercase tracking-wide">
                Recent Shift History
              </h4>
            </div>
            <span className="text-xs text-text-muted">{sessionHistory.length} records</span>
          </div>
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {sessionHistory.slice(0, 15).map((s) => (
              <div
                key={s.id}
                className="p-3 rounded-xl bg-white border border-border-subtle flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-text-primary">{s.sessionCode}</span>
                  <ClayBadge variant={s.status === 'OPEN' ? 'success' : 'secondary'} size="sm">
                    {s.status}
                  </ClayBadge>
                  <ClayBadge variant={s.shift === 'MORNING' ? 'warning' : 'primary'} size="sm">
                    {s.shift}
                  </ClayBadge>
                </div>
                <div className="font-mono text-text-secondary flex items-center gap-3">
                  <span>{s.businessDate || s.date}</span>
                  <span>{Number(s.totals?.totalLiters || 0).toFixed(2)} L</span>
                  <span className="font-bold text-text-primary">
                    ₹{Number(s.totals?.totalAmount || 0).toFixed(2)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </ClayCard>
      )}

      <RecentIntakeTable />

      <SessionSummaryModal
        session={activeSession}
        isOpen={isSummaryModalOpen}
        onClose={() => setIsSummaryModalOpen(false)}
      />
    </div>
  )
}
