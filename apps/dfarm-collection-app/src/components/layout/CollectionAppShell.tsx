import React, { useState, useEffect, createContext, useContext } from 'react'
import { Outlet, Navigate } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { useHardware } from '@/context/HardwareContext'
import { pwaService, type PwaUpdatePhase } from '@/services/pwa-service'
import { collectionStateMachine } from '@/services/CollectionStateMachine'
import type { CollectionWorkflowState } from '@/types'
import { CollectionHeader } from './CollectionHeader'
import { MachineHealthBar } from './MachineHealthBar'
import { MobileBottomNav } from './MobileBottomNav'
import { CustomerLookup } from '@/pages/customers/CustomerLookup'
import { SessionManagement } from '@/pages/sessions/SessionManagement'
import { DeviceDiagnostics } from '@/pages/devices/DeviceDiagnostics'
import { OfflineQueueView } from '@/pages/sync/OfflineQueueView'
import { SettingsView } from '@/pages/settings/SettingsView'
import { X, Users, Clock, Cpu, RefreshCw, Settings } from 'lucide-react'
import { ClayButton } from '@/components/ui'

export type KioskOverlayType = 'CUSTOMERS' | 'SESSIONS' | 'DEVICES' | 'SYNC' | 'SETTINGS' | null

interface KioskOverlayContextType {
  activeOverlay: KioskOverlayType
  openOverlay: (overlay: KioskOverlayType) => void
  closeOverlay: () => void
}

const KioskOverlayContext = createContext<KioskOverlayContextType>({
  activeOverlay: null,
  openOverlay: () => {},
  closeOverlay: () => {},
})

export const useKioskOverlay = () => useContext(KioskOverlayContext)

export const CollectionAppShell: React.FC = () => {
  const { isAuthenticated, isLoading } = useAuth()
  const { setManualCustomer, activeAttempt } = useHardware()
  const [activeOverlay, setActiveOverlay] = useState<KioskOverlayType>(null)
  const [isUpdateAvailable, setIsUpdateAvailable] = useState(false)
  const [isUpdatePostponed, setIsUpdatePostponed] = useState(false)
  const [postponedReason, setPostponedReason] = useState<string | null>(null)
  const [updatePhase, setUpdatePhase] = useState<PwaUpdatePhase>('IDLE')
  const [updateError, setUpdateError] = useState<string | null>(null)
  const [workflowState, setWorkflowState] = useState<CollectionWorkflowState>(() => collectionStateMachine.getState())

  useEffect(() => {
    const unsubPwa = pwaService.subscribe((info) => {
      setIsUpdateAvailable(info.isUpdateAvailable)
      setIsUpdatePostponed(info.isUpdatePostponed)
      setPostponedReason(info.postponedReason)
      setUpdatePhase(info.updatePhase)
      setUpdateError(info.lastError)
    })
    const unsubState = collectionStateMachine.subscribe((nextState) => {
      setWorkflowState(nextState)
    })
    return () => {
      unsubPwa()
      unsubState()
    }
  }, [])

  useEffect(() => {
    const unregister = pwaService.registerSafetyPredicate(
      'collection-shell-state',
      () => {
        const currentState = collectionStateMachine.getState()
        return !activeAttempt && (currentState === 'IDLE' || currentState === 'SCANNING')
      },
      'Active milk collection in progress'
    )
    return unregister
  }, [activeAttempt])

  useEffect(() => {
    pwaService.notifySafetyChanged()
    const idleNow = !activeAttempt && (workflowState === 'IDLE' || workflowState === 'SCANNING')
    if (idleNow && (isUpdatePostponed || isUpdateAvailable)) {
      void pwaService.tryApplyPendingUpdate()
    }
  }, [activeAttempt, workflowState, isUpdatePostponed, isUpdateAvailable])

  const openOverlay = (overlay: KioskOverlayType) => {
    setActiveOverlay(overlay)
  }

  const closeOverlay = () => {
    setActiveOverlay(null)
  }

  // Keyboard navigation for Function keys (F1-F6) and Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Escape key closes any active overlay
      if (e.key === 'Escape') {
        if (activeOverlay !== null) {
          e.preventDefault()
          closeOverlay()
          // Return focus to counter farmer input
          const farmerInput = document.getElementById('farmer-code-input')
          farmerInput?.focus()
          return
        }
      }

      // Intercept F1-F6
      if (['F1', 'F2', 'F3', 'F4', 'F5', 'F6'].includes(e.key)) {
        e.preventDefault()
        switch (e.key) {
          case 'F1': {
            closeOverlay()
            const farmerInput = document.getElementById('farmer-code-input')
            farmerInput?.focus()
            break
          }
          case 'F2':
            setActiveOverlay((prev) => (prev === 'CUSTOMERS' ? null : 'CUSTOMERS'))
            break
          case 'F3':
            setActiveOverlay((prev) => (prev === 'SESSIONS' ? null : 'SESSIONS'))
            break
          case 'F4':
            setActiveOverlay((prev) => (prev === 'DEVICES' ? null : 'DEVICES'))
            break
          case 'F5':
            setActiveOverlay((prev) => (prev === 'SYNC' ? null : 'SYNC'))
            break
          case 'F6':
            setActiveOverlay((prev) => (prev === 'SETTINGS' ? null : 'SETTINGS'))
            break
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [activeOverlay])

  if (isLoading) {
    return (
      <div className="min-h-[100dvh] bg-dfarm-cream flex flex-col items-center justify-center space-y-4">
        <div className="w-12 h-12 rounded-full border-4 border-dfarm-peach border-t-dfarm-orange animate-spin" />
        <p className="text-sm font-semibold text-dfarm-text-muted tracking-wide">
          Initializing DFarm Collection Terminal...
        </p>
      </div>
    )
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />
  }

  return (
    <KioskOverlayContext.Provider value={{ activeOverlay, openOverlay, closeOverlay }}>
      <div className="min-h-[100dvh] lg:h-[100dvh] bg-dfarm-cream flex flex-col text-dfarm-text antialiased font-sans lg:overflow-hidden">
        {/* 1. Responsive Sticky / Kiosk Top Header */}
        <CollectionHeader />

        {/* PWA Automatic Safe Update Status Indicator (non-intrusive, zero operator action needed) */}
        {(updatePhase === 'DOWNLOADING' ||
          updatePhase === 'WAITING_FOR_IDLE' ||
          updatePhase === 'APPLYING' ||
          updatePhase === 'FAILED' ||
          (isUpdateAvailable && isUpdatePostponed)) && (
          <div
            role="status"
            aria-live="polite"
            className={`${
              updatePhase === 'FAILED'
                ? 'bg-amber-50 text-amber-900 border-b border-amber-200'
                : 'bg-dfarm-orange text-white shadow-sm'
            } text-xs font-semibold px-4 py-1.5 flex items-center justify-between gap-2 z-30 shrink-0`}
          >
            <div className="flex items-center space-x-2">
              <RefreshCw
                className={`w-3.5 h-3.5 shrink-0 ${
                  updatePhase === 'DOWNLOADING' || updatePhase === 'APPLYING' ? 'animate-spin' : ''
                }`}
              />
              <span>
                {updatePhase === 'DOWNLOADING' && 'Downloading DFarm update in background...'}
                {updatePhase === 'APPLYING' && 'Applying DFarm update safely...'}
                {(updatePhase === 'WAITING_FOR_IDLE' || (isUpdateAvailable && isUpdatePostponed)) &&
                  updatePhase !== 'APPLYING' &&
                  updatePhase !== 'FAILED' &&
                  `Update ready (${postponedReason || 'collection active'}) — will apply automatically once idle.`}
                {updatePhase === 'FAILED' &&
                  `Background update deferred (${updateError || 'network unavailable'}) — keeping current stable version.`}
              </span>
            </div>
            <span className="text-[10px] font-mono opacity-85 shrink-0 hidden sm:inline">
              {updatePhase === 'FAILED' ? 'SAFE MODE' : 'AUTO UPDATE'}
            </span>
          </div>
        )}

        {/* 2. Main Workstation Scrollable Container + Telemetry Strip */}
        <div className="flex-1 flex flex-col lg:overflow-hidden w-full">
          <main className="flex-1 lg:overflow-y-auto bg-dfarm-cream px-2.5 py-2.5 sm:px-4 sm:py-3.5 lg:px-5 lg:py-3.5 w-full">
            <Outlet />
          </main>

          {/* 3. Live Hardware Telemetry Strip (compact horizontal strip on mobile above bottom nav; footer on desktop) */}
          <MachineHealthBar />
        </div>

        {/* 4. Fixed Mobile Bottom Navigation (< lg only) */}
        <MobileBottomNav />

        {/* 5. Non-Destructive Secondary Module Overlays (F2-F6) */}
        {activeOverlay && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-[#211B18]/55 backdrop-blur-xs"
            onClick={closeOverlay}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-6xl max-h-[calc(100dvh-1rem)] sm:max-h-[90dvh] bg-dfarm-cream rounded-2xl shadow-2xl border border-dfarm-border flex flex-col overflow-hidden"
            >
              {/* Overlay Modal Header */}
              <div className="px-4 py-3 sm:px-6 sm:py-4 bg-dfarm-surface border-b border-dfarm-border flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center space-x-2.5 sm:space-x-3 min-w-0">
                  {activeOverlay === 'CUSTOMERS' && <Users className="w-5 h-5 sm:w-6 sm:h-6 text-dfarm-orange shrink-0" />}
                  {activeOverlay === 'SESSIONS' && <Clock className="w-5 h-5 sm:w-6 sm:h-6 text-dfarm-orange shrink-0" />}
                  {activeOverlay === 'DEVICES' && <Cpu className="w-5 h-5 sm:w-6 sm:h-6 text-dfarm-orange shrink-0" />}
                  {activeOverlay === 'SYNC' && <RefreshCw className="w-5 h-5 sm:w-6 sm:h-6 text-dfarm-orange shrink-0" />}
                  {activeOverlay === 'SETTINGS' && <Settings className="w-5 h-5 sm:w-6 sm:h-6 text-dfarm-orange shrink-0" />}
                  <div className="min-w-0">
                    <h2 className="text-sm sm:text-lg font-bold text-dfarm-text truncate">
                      {activeOverlay === 'CUSTOMERS' && 'Customer Directory (F2)'}
                      {activeOverlay === 'SESSIONS' && 'Shift Sessions (F3)'}
                      {activeOverlay === 'DEVICES' && 'Hardware Telemetry & Diagnostics (F4)'}
                      {activeOverlay === 'SYNC' && 'Offline Queue & Batch Sync (F5)'}
                      {activeOverlay === 'SETTINGS' && 'Kiosk Terminal Settings (F6)'}
                    </h2>
                    <p className="text-[11px] sm:text-xs text-dfarm-text-muted truncate hidden sm:block">
                      {activeOverlay === 'CUSTOMERS' && 'Search and select patrons to load them directly into the collection counter.'}
                      {activeOverlay === 'SESSIONS' && 'Manage shift sessions, monitor throughput, and reconcile intakes.'}
                      {activeOverlay === 'DEVICES' && 'Real-time port polling, camera configuration, and hardware reconnect.'}
                      {activeOverlay === 'SYNC' && 'Inspect pending offline intakes, trigger cloud sync, and resolve conflicts.'}
                      {activeOverlay === 'SETTINGS' && 'Configure peripheral options, test voice announcer, and manage storage.'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center space-x-2 shrink-0">
                  <span className="hidden sm:inline-block text-[11px] font-mono font-semibold px-2 py-1 rounded bg-dfarm-surface-alt text-dfarm-text-muted border border-dfarm-border">
                    ESC to close
                  </span>
                  <ClayButton
                    variant="ghost"
                    size="sm"
                    onClick={closeOverlay}
                    className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] p-1.5 text-dfarm-text-muted hover:text-rose-600 rounded-xl"
                    title="Close Overlay (Esc)"
                  >
                    <X className="w-5 h-5" />
                  </ClayButton>
                </div>
              </div>

              {/* Overlay Content Body */}
              <div className="flex-1 overflow-y-auto p-3 sm:p-6 bg-dfarm-cream">
                {activeOverlay === 'CUSTOMERS' && (
                  <CustomerLookup
                    onSelectCustomer={(cust) => {
                      setManualCustomer(cust)
                      closeOverlay()
                      const farmerInput = document.getElementById('farmer-code-input')
                      farmerInput?.focus()
                    }}
                  />
                )}
                {activeOverlay === 'SESSIONS' && <SessionManagement />}
                {activeOverlay === 'DEVICES' && <DeviceDiagnostics />}
                {activeOverlay === 'SYNC' && <OfflineQueueView />}
                {activeOverlay === 'SETTINGS' && <SettingsView />}
              </div>
            </div>
          </div>
        )}
      </div>
    </KioskOverlayContext.Provider>
  )
}
