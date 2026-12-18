import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Printer, X, FileSpreadsheet, FileText, Download } from 'lucide-react';
import {
  useTranslation,
  formatAdminCurrency,
  formatAdminDate,
  formatAdminDateTime,
  formatAdminNumber,
} from '@/i18n/I18nContext';

export interface CanonicalReportColumn {
  key: string;
  header: string;
  type: 'string' | 'number' | 'currency' | 'quantity' | 'percent' | 'date';
  decimals?: number;
  align?: 'left' | 'center' | 'right';
}

export interface CanonicalReportSheetView {
  name: string;
  title?: string;
  columns: CanonicalReportColumn[];
  rows: Array<Record<string, string | number | boolean | null | undefined>>;
  totalsRow?: Record<string, string | number | null | undefined>;
}

export interface CanonicalReportDocumentView {
  documentType: string;
  title: string;
  subtitle?: string;
  referenceNumber: string;
  dairyName: string;
  centerLabel: string;
  periodLabel: string;
  generatedAtIso: string;
  locale?: string;
  orientation?: 'portrait' | 'landscape';
  partyInfo?: Array<{ label: string; value: string }>;
  kpis?: Array<{ label: string; value: string; tone?: string }>;
  sheets: CanonicalReportSheetView[];
  notes?: string[];
}

interface DocumentPrintModalProps {
  document: CanonicalReportDocumentView | null;
  onClose: () => void;
  onDownloadPdf?: () => void;
  onDownloadExcel?: () => void;
  onDownloadCsv?: () => void;
  isExporting?: boolean;
}

export const DocumentPrintModal: React.FC<DocumentPrintModalProps> = ({
  document: reportDoc,
  onClose,
  onDownloadPdf,
  onDownloadExcel,
  onDownloadCsv,
  isExporting,
}) => {
  const { lang, t } = useTranslation();

  useEffect(() => {
    if (!reportDoc || typeof window === 'undefined') return;
    window.document.body.classList.add('dfarm-printing-modal');
    return () => {
      window.document.body.classList.remove('dfarm-printing-modal');
    };
  }, [reportDoc]);

  if (!reportDoc || typeof window === 'undefined') return null;

  let portalRoot = window.document.getElementById('dfarm-print-portal');
  if (!portalRoot) {
    portalRoot = window.document.createElement('div');
    portalRoot.id = 'dfarm-print-portal';
    window.document.body.appendChild(portalRoot);
  }

  const formatCell = (raw: unknown, col: CanonicalReportColumn): string => {
    if (raw === null || raw === undefined || raw === '') return '—';
    if (col.type === 'currency') {
      const n = Number(raw);
      return Number.isFinite(n) ? formatAdminCurrency(n, lang) : String(raw);
    }
    if (col.type === 'quantity') {
      const n = Number(raw);
      return Number.isFinite(n) ? formatAdminNumber(n, lang, col.decimals ?? 3) : String(raw);
    }
    if (col.type === 'percent' || col.type === 'number') {
      const n = Number(raw);
      return Number.isFinite(n)
        ? formatAdminNumber(n, lang, col.decimals ?? (col.type === 'number' ? 0 : 2))
        : String(raw);
    }
    if (col.type === 'date') {
      return formatAdminDate(String(raw), lang);
    }
    return String(raw);
  };

  return createPortal(
    <div
      className="dfarm-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={reportDoc.title}
    >
      <div
        className={`dfarm-modal-sheet w-full ${
          reportDoc.orientation === 'landscape' ? 'max-w-5xl dfarm-print-landscape' : 'max-w-4xl'
        } max-h-[92vh] flex flex-col rounded-2xl border border-[#DDE9DC] bg-[#FFFEFA] shadow-2xl overflow-hidden`}
      >
        {/* Top Action Bar (hidden on print) */}
        <div className="dfarm-no-print flex flex-wrap items-center justify-between gap-2 border-b border-[#DDE9DC] bg-[#F7F5EB] px-4 py-3">
          <div>
            <h3 className="text-sm font-bold text-[#173F33]">{reportDoc.title}</h3>
            <p className="text-xs text-[#4B6358]">
              {reportDoc.referenceNumber} • {reportDoc.centerLabel}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onDownloadPdf && (
              <button
                type="button"
                disabled={isExporting}
                onClick={onDownloadPdf}
                className="clay-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-[#173F33]" /> PDF
              </button>
            )}
            {onDownloadExcel && (
              <button
                type="button"
                disabled={isExporting}
                onClick={onDownloadExcel}
                className="clay-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#173F33]" /> {t('common.exportExcel')}
              </button>
            )}
            {onDownloadCsv && (
              <button
                type="button"
                disabled={isExporting}
                onClick={onDownloadCsv}
                className="clay-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#173F33]" /> CSV
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="clay-btn-primary px-3.5 py-1.5 text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> {t('common.printA4')}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close print preview"
              className="rounded-lg border border-[#DDE9DC] bg-[#FFFEFA] p-1.5 text-[#4B6358] hover:text-[#1C2C25] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable A4 Sheet Content */}
        <div className="dfarm-print-sheet overflow-y-auto p-5 sm:p-8 space-y-5 bg-white text-[#1C2C25]">
          {/* Letterhead */}
          <div className="rounded-xl bg-[#173F33] text-[#F7F5EB] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b-4 border-[#C6A66A]">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg border-2 border-[#C6A66A] bg-[#245844] flex items-center justify-center font-extrabold text-sm text-[#F7F5EB] shrink-0">
                DF
              </div>
              <div>
                <h2 className="text-lg font-extrabold tracking-tight">{reportDoc.dairyName}</h2>
                <p className="text-sm font-bold text-[#C6A66A]">{reportDoc.title}</p>
                {reportDoc.subtitle && (
                  <p className="text-xs text-[#DDE9DC] mt-0.5">{reportDoc.subtitle}</p>
                )}
              </div>
            </div>
            <div className="text-xs sm:text-right space-y-0.5 text-[#DDE9DC]">
              <p className="font-bold text-[#C6A66A]">Ref: {reportDoc.referenceNumber}</p>
              <p>{reportDoc.centerLabel}</p>
              <p>{reportDoc.periodLabel}</p>
              <p>{formatAdminDateTime(reportDoc.generatedAtIso, lang)}</p>
            </div>
          </div>

          {/* Party Info (for Farmer Documents) */}
          {reportDoc.partyInfo && reportDoc.partyInfo.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 rounded-xl border border-[#DDE9DC] bg-[#F7F5EB] p-3">
              {reportDoc.partyInfo.map((item, idx) => (
                <div key={idx}>
                  <p className="text-[11px] font-medium text-[#4B6358]">{item.label}</p>
                  <p className="text-xs font-bold text-[#1C2C25]">{item.value}</p>
                </div>
              ))}
            </div>
          )}

          {/* KPIs */}
          {reportDoc.kpis && reportDoc.kpis.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {reportDoc.kpis.map((kpi, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-[#DDE9DC] bg-[#FFFEFA] p-3"
                >
                  <p className="text-[11px] font-medium text-[#4B6358]">{kpi.label}</p>
                  <p className="text-sm font-extrabold text-[#173F33] mt-1">{kpi.value}</p>
                </div>
              ))}
            </div>
          )}

          {/* Tables */}
          {reportDoc.sheets.map((sheet, sIdx) => (
            <div key={sIdx} className="space-y-2">
              {(sheet.title || reportDoc.sheets.length > 1) && (
                <h4 className="text-sm font-bold text-[#173F33] border-b border-[#DDE9DC] pb-1">
                  {sheet.title || sheet.name}
                </h4>
              )}
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse border border-[#DDE9DC]">
                  <thead>
                    <tr className="bg-[#173F33] text-[#F7F5EB]">
                      {sheet.columns.map((col) => {
                        const isRight =
                          col.align === 'right' ||
                          ['currency', 'quantity', 'number', 'percent'].includes(col.type);
                        return (
                          <th
                            key={col.key}
                            className={`px-2.5 py-2 font-bold border border-[#245844] ${
                              isRight ? 'text-right' : 'text-left'
                            }`}
                          >
                            {col.header}
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {sheet.rows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={sheet.columns.length}
                          className="px-3 py-6 text-center text-[#4B6358] bg-[#F7F5EB]"
                        >
                          {t('reports.noRecords')}
                        </td>
                      </tr>
                    ) : (
                      sheet.rows.map((row, rIdx) => (
                        <tr
                          key={rIdx}
                          className={rIdx % 2 === 1 ? 'bg-[#F7F5EB]' : 'bg-white'}
                        >
                          {sheet.columns.map((col) => {
                            const isRight =
                              col.align === 'right' ||
                              ['currency', 'quantity', 'number', 'percent'].includes(col.type);
                            return (
                              <td
                                key={col.key}
                                className={`px-2.5 py-1.5 border border-[#DDE9DC] ${
                                  isRight ? 'text-right font-medium tabular-nums' : 'text-left'
                                }`}
                              >
                                {formatCell(row[col.key], col)}
                              </td>
                            );
                          })}
                        </tr>
                      ))
                    )}
                  </tbody>
                  {sheet.totalsRow && (
                    <tfoot>
                      <tr className="dfarm-print-totals bg-[#DDE9DC] text-[#173F33] font-bold">
                        {sheet.columns.map((col) => {
                          const isRight =
                            col.align === 'right' ||
                            ['currency', 'quantity', 'number', 'percent'].includes(col.type);
                          const val = sheet.totalsRow?.[col.key];
                          return (
                            <td
                              key={col.key}
                              className={`px-2.5 py-2 border border-[#173F33]/30 ${
                                isRight ? 'text-right tabular-nums' : 'text-left'
                              }`}
                            >
                              {val === null || val === undefined || val === ''
                                ? ''
                                : formatCell(val, col)}
                            </td>
                          );
                        })}
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          ))}

          {/* Notes & Verification Footer */}
          {reportDoc.notes && reportDoc.notes.length > 0 && (
            <div className="rounded-xl border border-[#DDE9DC] bg-[#F7F5EB] p-3 text-[11px] text-[#4B6358] space-y-0.5">
              {reportDoc.notes.map((n, i) => (
                <p key={i}>• {n}</p>
              ))}
            </div>
          )}
          <div className="flex items-center justify-between text-[10px] text-[#4B6358] border-t border-[#DDE9DC] pt-2">
            <span>DDFarm Authoritative Server-Verified Document</span>
            <span>{reportDoc.referenceNumber}</span>
          </div>
        </div>
      </div>
    </div>,
    portalRoot
  );
};
