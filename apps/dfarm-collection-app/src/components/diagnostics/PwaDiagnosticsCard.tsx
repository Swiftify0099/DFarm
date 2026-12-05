import React, { useEffect, useState } from 'react'
import { pwaService, type PwaDiagnosticsInfo } from '@/services/pwa-service'
import { ClayCard, ClayBadge, ClayButton } from '@/components/ui'
import { RefreshCw, ShieldCheck, CheckCircle2, Clock } from 'lucide-react'

export const PwaDiagnosticsCard: React.FC = () => {
  const [diag, setDiag] = useState<PwaDiagnosticsInfo>(() => pwaService.getDiagnostics())
  const [isChecking, setIsChecking] = useState(false)

  useEffect(() => {
    const unsub = pwaService.subscribe((info) => {
      setDiag(info.diagnostics)
    })
    return () => {
      unsub()
    }
  }, [])

  const handleCheck = async () => {
    setIsChecking(true)
    try {
      await pwaService.checkForUpdates(true)
      setDiag(pwaService.getDiagnostics())
    } finally {
      setIsChecking(false)
    }
  }

  const formatTimestamp = (iso: string | null) => {
    if (!iso) return 'Not recorded yet'
    try {
      return new Date(iso).toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    } catch {
      return iso
    }
  }

  return (
    <ClayCard className="p-5 bg-cream space-y-4">
      <div className="flex items-center justify-between pb-3 border-b border-border-subtle">
        <div className="flex items-center space-x-2">
          <ShieldCheck className="w-5 h-5 text-primary-orange" />
          <div>
            <h3 className="text-sm font-bold text-text-primary uppercase tracking-wide">
              App Build &amp; PWA Version Diagnostics
            </h3>
            <p className="text-[11px] text-text-muted">
              Safe Service Worker lifecycle, offline data preservation &amp; bundle identity
            </p>
          </div>
        </div>
        <ClayBadge
          variant={diag.isUpdateAvailable ? 'warning' : 'success'}
          size="sm"
        >
          {diag.swStatus}
        </ClayBadge>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
        <div className="p-2.5 rounded-xl bg-peach/20 border border-border-subtle">
          <span className="text-text-muted block text-[10px] uppercase font-bold">Application Version</span>
          <span className="font-mono font-bold text-text-primary">v{diag.appVersion}</span>
        </div>
        <div className="p-2.5 rounded-xl bg-peach/20 border border-border-subtle">
          <span className="text-text-muted block text-[10px] uppercase font-bold">Deployed Build ID</span>
          <span className="font-mono font-bold text-text-primary">{diag.buildVersion}</span>
        </div>
        <div className="p-2.5 rounded-xl bg-peach/20 border border-border-subtle">
          <span className="text-text-muted block text-[10px] uppercase font-bold">Active Service Worker</span>
          <span className="font-mono font-semibold text-text-primary">
            {diag.serviceWorkerVersion || 'Standby / Dev Mode'}
          </span>
        </div>
        <div className="p-2.5 rounded-xl bg-peach/20 border border-border-subtle">
          <span className="text-text-muted block text-[10px] uppercase font-bold">Git Commit / Build Time</span>
          <span className="font-mono text-text-primary">
            {diag.gitSha || 'local'} • {diag.buildTimestamp ? diag.buildTimestamp.slice(0, 19).replace('T', ' ') : 'Runtime'}
          </span>
        </div>
        <div className="p-2.5 rounded-xl bg-peach/20 border border-border-subtle">
          <span className="text-text-muted block text-[10px] uppercase font-bold">IndexedDB Schema &amp; Lifecycle</span>
          <span className="font-mono font-semibold text-text-primary">
            v{diag.indexedDbSchemaVersion} • {diag.updatePhase}
            {diag.verifiedBuildMatch ? ' (Verified)' : ' (Update Pending)'}
          </span>
        </div>
        <div className="p-2.5 rounded-xl bg-peach/20 border border-border-subtle">
          <span className="text-text-muted block text-[10px] uppercase font-bold">Last Successful Update</span>
          <span className="font-medium text-text-primary flex items-center gap-1 mt-0.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            {formatTimestamp(diag.lastSuccessfulUpdateAt)}
          </span>
        </div>
        <div className="p-2.5 rounded-xl bg-peach/20 border border-border-subtle">
          <span className="text-text-muted block text-[10px] uppercase font-bold">Last Version Check</span>
          <span className="font-medium text-text-primary flex items-center gap-1 mt-0.5">
            <Clock className="w-3.5 h-3.5 text-primary-orange shrink-0" />
            {formatTimestamp(diag.lastUpdateCheckAt)}
          </span>
        </div>
      </div>

      {(diag.isUpdatePostponed || diag.otherTabsBusy) && (
        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium">
          Update deferred while active operation completes ({diag.postponedReason || diag.otherTabsBusyReason || 'Busy'}). Will apply automatically once idle; IndexedDB queues remain preserved.
        </div>
      )}

      {diag.lastError && (
        <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
          Update notice: {diag.lastError} (Current stable version preserved)
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <ClayButton
          variant="secondary"
          size="sm"
          onClick={handleCheck}
          disabled={isChecking}
          className="text-xs flex items-center space-x-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} />
          <span>{isChecking ? 'Checking Version...' : 'Check for App Update'}</span>
        </ClayButton>
        <span className="text-[11px] text-text-muted">
          Automatic safe updates enabled (no operator action required)
        </span>
      </div>
    </ClayCard>
  )
}
