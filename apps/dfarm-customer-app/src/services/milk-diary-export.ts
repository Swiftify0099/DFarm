import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as LegacyFileSystem from 'expo-file-system/legacy';
import { apiClient, API_BASE_URL } from './api-client';
import { secureStorage } from './secure-storage';
import { MilkCollectionRecord } from '../types/collection';
import {
  formatLocalizedCurrency,
  formatLocalizedMilkQuantity,
  formatLocalizedNumber,
  formatLocalizedPercent,
} from '../features/i18n/formatters';
import {
  translateMessage,
  useCustomerLanguageStore,
  type CustomerLocale,
} from '../features/i18n/useCustomerLanguage';

export type DateRangePreset = '7d' | '30d' | 'all' | 'custom';

export interface MilkDiaryExportOptions {
  preset: DateRangePreset;
  startDate?: string;
  endDate?: string;
  shift: 'ALL' | 'MORNING' | 'EVENING';
  animalType: 'ALL' | 'COW' | 'BUFFALO';
  mode: 'download' | 'print';
  records?: MilkCollectionRecord[];
  dairyName?: string;
  customerName?: string;
  farmerCode?: string;
  locale?: CustomerLocale;
}

export interface MilkDiaryExportResult {
  success: boolean;
  message: string;
  fileUri?: string;
}

function buildExportQueryParams(options: MilkDiaryExportOptions): Record<string, string> {
  const params: Record<string, string> = {};
  if (options.preset && options.preset !== 'all') {
    params.preset = options.preset;
  }
  if (options.startDate) {
    params.startDate = options.startDate;
  }
  if (options.endDate) {
    params.endDate = options.endDate;
  }
  if (options.shift && options.shift !== 'ALL') {
    params.shift = options.shift;
  }
  if (options.animalType && options.animalType !== 'ALL') {
    params.animalType = options.animalType;
    params.milkCategory = options.animalType;
  }
  return params;
}

function buildExportFilename(options: MilkDiaryExportOptions): string {
  const safeCode = (options.farmerCode || 'farmer').replace(/[^a-zA-Z0-9_-]/g, '');
  const rangePart =
    options.preset === '7d'
      ? '7days'
      : options.preset === '30d'
      ? '30days'
      : options.startDate && options.endDate
      ? `${options.startDate}_to_${options.endDate}`
      : 'all';
  return `dfarm-milk-diary-${safeCode}-${rangePart}.pdf`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildPrintableHtmlFallback(
  options: MilkDiaryExportOptions,
  locale: CustomerLocale
): string {
  const records = [...(options.records || [])].sort((a, b) => {
    const dc = String(a.collectionDate || '').localeCompare(String(b.collectionDate || ''));
    if (dc !== 0) return dc;
    if (a.shift !== b.shift) return a.shift === 'MORNING' ? -1 : 1;
    return String(a.collectionTime || '').localeCompare(String(b.collectionTime || ''));
  });

  const totalLiters = records.reduce((s, r) => s + Number(r.quantityLiters || 0), 0);
  const totalAmount = records.reduce((s, r) => s + Number(r.totalAmount || 0), 0);

  const rowsHtml = records
    .map((r) => {
      const shiftDisplay =
        r.shift === 'EVENING'
          ? translateMessage('farmerHomeEveningLabel', locale)
          : translateMessage('farmerHomeMorningLabel', locale);
      const milkDisplay =
        r.animalType === 'BUFFALO'
          ? translateMessage('animalBuffaloLabel', locale)
          : translateMessage('animalCowLabel', locale);
      return `
      <tr>
        <td>${escapeHtml(r.collectionDate)}</td>
        <td>${escapeHtml(shiftDisplay)}</td>
        <td>${escapeHtml(milkDisplay)}</td>
        <td style="text-align:right">${escapeHtml(formatLocalizedNumber(r.quantityLiters || 0, locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }))}</td>
        <td style="text-align:right">${escapeHtml(formatLocalizedPercent(r.fatPercentage || 0, locale))}</td>
        <td style="text-align:right">${escapeHtml(r.snfPercentage != null ? formatLocalizedPercent(r.snfPercentage, locale) : '—')}</td>
        <td style="text-align:right">${escapeHtml(r.lactometerReading != null ? `${r.lactometerReading} CLR` : '—')}</td>
        <td style="text-align:right">${escapeHtml(formatLocalizedCurrency(r.ratePerLiter || 0, locale, { decimals: 2 }))}</td>
        <td style="text-align:right;font-weight:700">${escapeHtml(formatLocalizedCurrency(r.totalAmount || 0, locale, { decimals: 2 }))}</td>
      </tr>`;
    })
    .join('');

  const periodText =
    options.startDate && options.endDate
      ? translateMessage('farmerBillsCycleDatesFmt', locale, {
          start: options.startDate,
          end: options.endDate,
        })
      : options.preset.toUpperCase();
  const shiftMeta =
    options.shift === 'ALL'
      ? translateMessage('commonAll', locale)
      : options.shift === 'EVENING'
      ? translateMessage('farmerHomeEveningLabel', locale)
      : translateMessage('farmerHomeMorningLabel', locale);
  const animalMeta =
    options.animalType === 'ALL'
      ? translateMessage('commonAll', locale)
      : options.animalType === 'BUFFALO'
      ? translateMessage('animalBuffaloLabel', locale)
      : translateMessage('animalCowLabel', locale);

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(translateMessage('milkExportTitle', locale))}</title>
  <style>
    body { font-family: "Noto Sans Devanagari", "Noto Sans Kannada", "Nirmala UI", Arial, sans-serif; color: #1C2C25; margin: 24px; }
    h1 { margin: 0 0 4px; font-size: 18px; color: #173F33; }
    .meta { font-size: 12px; color: #475569; margin-bottom: 14px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th { background: #173F33; color: #fff; padding: 7px 6px; text-align: left; }
    td { border-bottom: 1px solid #e2e8f0; padding: 6px; }
    tfoot td { background: #DDE9DC; font-weight: 700; }
  </style>
</head>
<body>
  <h1>${escapeHtml(translateMessage('milkExportHeaderLine', locale, { dairyName: options.dairyName || 'DDFarm' }))}</h1>
  <div class="meta">
    ${escapeHtml(
      translateMessage('milkExportMetaLine', locale, {
        producer: options.customerName || translateMessage('farmerHomeDefaultUser', locale),
        period: periodText,
        shift: shiftMeta,
        animal: animalMeta,
      })
    )}
  </div>
  <table>
    <thead>
      <tr>
        <th>${escapeHtml(translateMessage('milkExportColDate', locale))}</th>
        <th>${escapeHtml(translateMessage('milkExportColShift', locale))}</th>
        <th>${escapeHtml(translateMessage('milkExportColMilk', locale))}</th>
        <th style="text-align:right">${escapeHtml(translateMessage('milkExportColQty', locale))}</th>
        <th style="text-align:right">${escapeHtml(translateMessage('farmerHomeFatLabel', locale))} %</th>
        <th style="text-align:right">${escapeHtml(translateMessage('farmerHomeSnfLabel', locale))} %</th>
        <th style="text-align:right">CLR</th>
        <th style="text-align:right">${escapeHtml(translateMessage('milkExportColRate', locale))}</th>
        <th style="text-align:right">${escapeHtml(translateMessage('milkExportColAmount', locale))}</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
    <tfoot>
      <tr>
        <td colspan="3">${escapeHtml(translateMessage('milkExportGrandTotal', locale, { count: records.length }))}</td>
        <td style="text-align:right">${escapeHtml(formatLocalizedMilkQuantity(totalLiters, 'LITERS', locale, { decimals: 2 }))}</td>
        <td colspan="4"></td>
        <td style="text-align:right">${escapeHtml(formatLocalizedCurrency(totalAmount, locale, { decimals: 2 }))}</td>
      </tr>
    </tfoot>
  </table>
</body>
</html>`;
}

export async function exportMilkDiaryPdf(
  options: MilkDiaryExportOptions
): Promise<MilkDiaryExportResult> {
  const activeLocale = options.locale ?? useCustomerLanguageStore.getState().locale;
  const params = { ...buildExportQueryParams(options), locale: activeLocale };
  const filename = buildExportFilename(options);

  if (Platform.OS === 'web') {
    const response = await apiClient.get('/collection/export/pdf', {
      params,
      responseType: 'blob',
    });

    const blob =
      response.data instanceof Blob
        ? response.data
        : new Blob([response.data], { type: 'application/pdf' });
    const blobUrl = URL.createObjectURL(blob);

    if (options.mode === 'print') {
      const printWin = typeof window !== 'undefined' ? window.open(blobUrl, '_blank') : null;
      if (printWin) {
        try {
          printWin.addEventListener('load', () => {
            try {
              printWin.focus();
              printWin.print();
            } catch {}
          });
        } catch {}
        setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
        return {
          success: true,
          message: translateMessage('milkExportPrintPreviewMsg', activeLocale),
        };
      }

      // Fallback if browser blocked popup: print HTML view in hidden iframe
      if (typeof document !== 'undefined') {
        const iframe = document.createElement('iframe');
        iframe.style.position = 'fixed';
        iframe.style.right = '0';
        iframe.style.bottom = '0';
        iframe.style.width = '0';
        iframe.style.height = '0';
        iframe.style.border = '0';
        iframe.srcdoc = buildPrintableHtmlFallback(options, activeLocale);
        document.body.appendChild(iframe);
        iframe.onload = () => {
          try {
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
          } catch {}
          setTimeout(() => {
            try {
              document.body.removeChild(iframe);
            } catch {}
          }, 5000);
        };
        URL.revokeObjectURL(blobUrl);
        return {
          success: true,
          message: translateMessage('milkExportPrintDialogMsg', activeLocale),
        };
      }
    }

    if (typeof document !== 'undefined') {
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
    }

    return {
      success: true,
      message: translateMessage('milkExportDownloadedMsg', activeLocale, { filename }),
    };
  }

  // Native Android / iOS: download PDF with authenticated headers into Expo cache
  const token = await secureStorage.getAccessToken();
  const dairyId = await secureStorage.getDairyId();
  if (!token) {
    throw new Error(translateMessage('milkExportSessionExpiredErr', activeLocale));
  }

  const query = new URLSearchParams(params).toString();
  const url = `${API_BASE_URL}/collection/export/pdf${query ? `?${query}` : ''}`;
  const targetFile = new File(Paths.cache, filename);

  const downloadedFile = await File.downloadFileAsync(url, targetFile, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/pdf',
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

  // On Android when user taps Download/Export PDF, offer saving to Downloads via SAF
  if (
    Platform.OS === 'android' &&
    options.mode === 'download' &&
    LegacyFileSystem.StorageAccessFramework
  ) {
    try {
      const permissions =
        await LegacyFileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
      if (permissions.granted && permissions.directoryUri) {
        const base64Pdf = await LegacyFileSystem.readAsStringAsync(downloadedFile.uri, {
          encoding: LegacyFileSystem.EncodingType.Base64,
        });
        const destUri = await LegacyFileSystem.StorageAccessFramework.createFileAsync(
          permissions.directoryUri,
          filename.replace(/\.pdf$/i, ''),
          'application/pdf'
        );
        await LegacyFileSystem.writeAsStringAsync(destUri, base64Pdf, {
          encoding: LegacyFileSystem.EncodingType.Base64,
        });
        return {
          success: true,
          fileUri: destUri,
          message: translateMessage('milkExportSavedFolderMsg', activeLocale, { filename }),
        };
      }
    } catch {
      // Fall through to native preview if user cancelled or SAF failed
    }
  }

  if (await downloadedFile.canPreview({ mimeType: 'application/pdf' })) {
    await downloadedFile.preview({
      title: translateMessage('milkExportTitle', activeLocale),
      mimeType: 'application/pdf',
    });
    return {
      success: true,
      fileUri: downloadedFile.uri,
      message:
        options.mode === 'print'
          ? translateMessage('milkExportViewerPrintMsg', activeLocale)
          : translateMessage('milkExportViewerSaveMsg', activeLocale),
    };
  }

  return {
    success: true,
    fileUri: downloadedFile.uri,
    message: translateMessage('milkExportPdfSavedMsg', activeLocale, { uri: downloadedFile.uri }),
  };
}
