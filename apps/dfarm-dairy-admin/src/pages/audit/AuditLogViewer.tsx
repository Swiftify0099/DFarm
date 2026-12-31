import React, { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/api'
import type { AuditLogEntry } from '@/types'
import { useTranslation } from '@/i18n/I18nContext'
import {
  ClayButton,
  ClayCard,
  ClayBadge,
  ClayInput,
  ClaySelect,
  ClayTable,
  Column,
} from '@/components/ui'
import { History, Shield, Search, User, Clock, FileText, FileSpreadsheet, Download, Printer } from 'lucide-react'

export const AuditLogViewer: React.FC = () => {
  const { lang, t } = useTranslation()
  const [searchTerm, setSearchTerm] = useState('')
  const [actionFilter, setActionFilter] = useState('ALL')

  const { data: logs = [], isLoading } = useQuery({
    queryKey: ['auditLogs'],
    queryFn: () => api.audit.getAll(),
  })

  const filteredLogs = (Array.isArray(logs) ? logs : []).filter((log) => {
    const q = searchTerm.toLowerCase()
    const matchesSearch =
      String(log.actorName ?? '').toLowerCase().includes(q) ||
      String(log.details ?? '').toLowerCase().includes(q) ||
      String(log.entityId ?? '').toLowerCase().includes(q) ||
      String(log.action ?? '').toLowerCase().includes(q) ||
      String(log.reason ?? '').toLowerCase().includes(q)

    const matchesAction = actionFilter === 'ALL' || String(log.action ?? '') === actionFilter

    return matchesSearch && matchesAction
  })

  const dynamicActionOptions = Array.from(
    new Set([
      'CUSTOMER_REGISTRATION_APPROVED',
      'CUSTOMER_REGISTRATION_REJECTED',
      'COLLECTION_RECORD_ADJUSTED',
      'RATE_CHART_ACTIVATED',
      'LEDGER_BALANCE_ADJUSTED',
      'BILL_GENERATED',
      'PAYMENT_RECORDED',
      'BUYER_CREATED',
      'BUYER_SUSPENDED',
      'BUYER_REACTIVATED',
      'ADVANCE_APPROVED',
      'BONUS_POSTED',
      'STORE_PRODUCT_CREATED',
      'ORDER_STATUS_CHANGED',
      'STATION_BLOCKED',
      'STATION_UNBLOCKED',
      ...(Array.isArray(logs) ? logs.map((l) => String(l.action ?? '').trim()).filter(Boolean) : []),
    ])
  )

  const columns: Column<AuditLogEntry>[] = [
    {
      key: 'timestamp',
      header: 'Timestamp',
      render: (r) => {
        const ts = r.timestamp ? new Date(r.timestamp) : null
        const valid = ts && !Number.isNaN(ts.getTime())
        return (
          <div className="text-xs">
            <p className="font-semibold text-[#211B18]">{valid ? ts.toLocaleDateString() : '—'}</p>
            <p className="text-[10px] text-[#817A75] font-mono">
              {valid ? ts.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—'}
            </p>
          </div>
        )
      },
    },
    {
      key: 'actor',
      header: 'Operator / Role',
      render: (r) => (
        <div className="text-xs">
          <p className="font-bold text-[#211B18]">{r.actorName || 'System'}</p>
          <p className="text-[10px] text-[#817A75] font-semibold">
            {String(r.actorRole ?? 'SYSTEM').replace(/_/g, ' ')}
          </p>
        </div>
      ),
    },
    {
      key: 'action',
      header: 'Action Taken',
      render: (r) => {
        const act = String(r.action ?? 'UNKNOWN')
        return (
          <ClayBadge
            variant={
              act.includes('APPROVED') || act.includes('ACTIVATED')
                ? 'approved'
                : act.includes('REJECTED') || act.includes('REVOKED') || act.includes('DELETED') || act.includes('BLOCKED')
                ? 'rejected'
                : 'cow'
            }
          >
            {act}
          </ClayBadge>
        )
      },
    },
    {
      key: 'details',
      header: 'Audit Description & Target Entity',
      render: (r) => (
        <div className="max-w-md">
          <p className="text-xs font-semibold text-[#211B18]">{r.details || '—'}</p>
          <div className="flex items-center gap-2 mt-0.5 text-[10px] text-[#817A75]">
            <span className="font-mono bg-[#FFF5EE] px-1.5 py-0.2 rounded border border-[#FFE9DC]">
              {r.targetEntity || 'ENTITY'}: {r.entityId || '—'}
            </span>
            {r.reason && <span className="font-medium text-amber-900">• Reason: {r.reason}</span>}
          </div>
        </div>
      ),
    },
  ]

  return (
    <div className="space-y-6 text-left">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <History size={28} className="text-[#173F33]" />
            <h1 className="text-2xl font-black text-[#1C2C25] tracking-tight">Audit Trail &amp; Governance Log</h1>
          </div>
          <p className="text-xs text-[#4B6358] mt-1 font-medium">
            Immutable audit record of administrative approvals, biometric template revocations, ledger corrections, and financial settlements.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 dfarm-no-print">
          <ClayButton
            size="sm"
            variant="secondary"
            leftIcon={<FileText size={14} />}
            onClick={() => void api.reports.downloadFormattedReport('/reports/audit-history', 'pdf', { locale: lang }, 'dfarm-audit-history')}
          >
            PDF
          </ClayButton>
          <ClayButton
            size="sm"
            variant="secondary"
            leftIcon={<FileSpreadsheet size={14} />}
            onClick={() => void api.reports.downloadFormattedReport('/reports/audit-history', 'xlsx', { locale: lang }, 'dfarm-audit-history')}
          >
            {t('common.exportExcel')}
          </ClayButton>
          <ClayButton
            size="sm"
            variant="secondary"
            leftIcon={<Download size={14} />}
            onClick={() => void api.reports.downloadFormattedReport('/reports/audit-history', 'csv', { locale: lang }, 'dfarm-audit-history')}
          >
            CSV
          </ClayButton>
          <ClayButton
            size="sm"
            variant="secondary"
            leftIcon={<Printer size={14} />}
            onClick={() => window.print()}
          >
            {t('common.printA4')}
          </ClayButton>
        </div>
      </div>

      {/* Security notice */}
      <div className="p-4 bg-white rounded-xl border border-[#F1E7E0] flex items-start gap-3 shadow-xs text-xs text-[#817A75] leading-relaxed">
        <Shield size={18} className="text-[#FF6A00] shrink-0 mt-0.5" />
        <div>
          <span className="font-bold text-[#211B18]">Zero Biometric Leakage in Audit Logs: </span>
          In compliance with biometrics protection standards, audit logs never record raw face images or mathematical
          embeddings. Only action timestamps, operator IDs, entity keys, and authorized reasons are retained.
        </div>
      </div>

      {/* Filter and Search */}
      <ClayCard className="!p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <ClayInput
            placeholder="Search by operator, entity ID, description, or reason..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            leftIcon={<Search size={16} />}
          />

          <ClaySelect
            aria-label="Filter audit action"
            options={[
              { label: 'All Audit Actions', value: 'ALL' },
              ...dynamicActionOptions.map((a) => ({ label: a, value: a })),
            ]}
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
          />
        </div>
      </ClayCard>

      {/* Logs Table */}
      <ClayCard className="!p-0 overflow-hidden">
        <ClayTable
          columns={columns}
          data={filteredLogs}
          keyExtractor={(l) => l.id}
          isLoading={isLoading}
          emptyMessage="No audit logs recorded"
        />
      </ClayCard>
    </div>
  )
}
