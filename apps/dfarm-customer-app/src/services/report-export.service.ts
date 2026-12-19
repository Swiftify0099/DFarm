import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { apiClient, API_BASE_URL } from './api-client';
import { secureStorage } from './secure-storage';
import {
  translateMessage,
  useCustomerLanguageStore,
  type CustomerLocale,
} from '../features/i18n/useCustomerLanguage';
import { assertOnlineForSensitiveBusinessAction } from '../features/business/queryLifecycle';

export type ExportFileFormat = 'pdf' | 'xlsx' | 'csv';

const MIME_BY_FORMAT: Record<ExportFileFormat, string> = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv;charset=utf-8',
};

export interface ReportDownloadOptions {
  format: ExportFileFormat;
  mode?: 'download' | 'print';
  params?: Record<string, string | undefined | null>;
  filenameBase: string;
  locale?: CustomerLocale;
}

export async function downloadAuthenticatedReportFile(
  endpointPath: string,
  options: ReportDownloadOptions
): Promise<{ success: boolean; message: string; fileUri?: string }> {
  assertOnlineForSensitiveBusinessAction();
  const activeLocale = options.locale ?? useCustomerLanguageStore.getState().locale;
  const queryParams: Record<string, string> = {
    format: options.format,
    locale: activeLocale,
  };
  if (options.params) {
    for (const [k, v] of Object.entries(options.params)) {
      if (v !== undefined && v !== null && String(v).trim() !== '') {
        queryParams[k] = String(v).trim();
      }
    }
  }

  const safeBase = options.filenameBase.replace(/[^a-zA-Z0-9._-]/g, '-');
  const filename = `${safeBase}.${options.format}`;
  const mimeType = MIME_BY_FORMAT[options.format];

  if (Platform.OS === 'web') {
    const res = await apiClient.get(endpointPath, {
      params: queryParams,
      responseType: 'blob',
    });
    const blob =
      res.data instanceof Blob ? res.data : new Blob([res.data], { type: mimeType });
    const blobUrl = URL.createObjectURL(blob);

    if (options.mode === 'print' && options.format === 'pdf' && typeof window !== 'undefined') {
      const printWin = window.open(blobUrl, '_blank');
      try {
        printWin?.addEventListener?.('load', () => {
          try {
            printWin.focus();
            printWin.print();
          } catch {}
        });
      } catch {}
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
      return {
        success: true,
        message: translateMessage('repPrintDoneMsg', activeLocale),
      };
    }

    if (typeof document !== 'undefined') {
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 15_000);
    }

    return {
      success: true,
      message: translateMessage('repExportSuccessFmt', activeLocale, { filename }),
    };
  }

  // Native iOS / Android: ephemeral cache download only (never unencrypted long-term DB cache)
  const token = await secureStorage.getAccessToken();
  const dairyId = await secureStorage.getDairyId();
  if (!token) {
    throw new Error(translateMessage('milkExportSessionExpiredErr', activeLocale));
  }

  const qs = new URLSearchParams(queryParams).toString();
  const url = `${API_BASE_URL}${endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`}?${qs}`;
  const targetFile = new File(Paths.cache, filename);
  const downloaded = await File.downloadFileAsync(url, targetFile, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: mimeType,
      ...(dairyId
        ? {
            'X-Dairy-Id': dairyId,
            'X-Dairy-Tenant-Id': dairyId,
            'X-Organization-Id': dairyId,
          }
        : {}),
    },
    idempotent: true,
  });

  try {
    if (await downloaded.canPreview({ mimeType })) {
      await downloaded.preview({ title: filename, mimeType });
    }
  } catch {
    // Device may not have a previewer installed for XLSX/CSV/PDF; file is already saved in cache.
  }

  return {
    success: true,
    fileUri: downloaded.uri,
    message: translateMessage('repExportSuccessFmt', activeLocale, { filename }),
  };
}

export async function exportFarmerStatementFile(
  docType:
    | 'ACCOUNT_STATEMENT'
    | 'MILK_COLLECTION'
    | 'MONTHLY_BILL'
    | 'PAYMENT_RECEIPT'
    | 'ADVANCE_STATEMENT'
    | 'ADVANCE_RECOVERY'
    | 'ANNUAL_BONUS'
    | 'OUTSTANDING_BALANCE',
  format: ExportFileFormat,
  options?: {
    customerId?: string;
    fromDate?: string;
    toDate?: string;
    recordId?: string;
    mode?: 'download' | 'print';
    locale?: CustomerLocale;
  }
) {
  return downloadAuthenticatedReportFile(`/reports/farmer-documents/${encodeURIComponent(docType)}`, {
    format,
    mode: options?.mode,
    locale: options?.locale,
    filenameBase: `dfarm-${docType.toLowerCase()}-${new Date().toISOString().slice(0, 10)}`,
    params: {
      customerId: options?.customerId,
      fromDate: options?.fromDate,
      toDate: options?.toDate,
      recordId: options?.recordId,
    },
  });
}

export async function exportBillPdfFile(
  billId: string,
  billNumber?: string,
  mode: 'download' | 'print' = 'download',
  locale?: CustomerLocale
) {
  return downloadAuthenticatedReportFile(`/bills/${encodeURIComponent(billId)}/pdf`, {
    format: 'pdf',
    mode,
    locale,
    filenameBase: `dfarm-bill-${billNumber || billId.slice(0, 8)}`,
  });
}
