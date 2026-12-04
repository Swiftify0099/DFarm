import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as LegacyFileSystem from 'expo-file-system/legacy';
import { apiClient, API_BASE_URL } from './api-client';
import { secureStorage } from './secure-storage';
import { MilkCollectionRecord } from '../types/collection';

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

function buildPrintableHtmlFallback(options: MilkDiaryExportOptions): string {
  const records = [...(options.records || [])].sort((a, b) => {
    const dc = String(a.collectionDate || '').localeCompare(String(b.collectionDate || ''));
    if (dc !== 0) return dc;
    if (a.shift !== b.shift) return a.shift === 'MORNING' ? -1 : 1;
    return String(a.collectionTime || '').localeCompare(String(b.collectionTime || ''));
  });

  const totalLiters = records.reduce((s, r) => s + Number(r.quantityLiters || 0), 0);
  const totalAmount = records.reduce((s, r) => s + Number(r.totalAmount || 0), 0);

  const rowsHtml = records
    .map(
      (r) => `
      <tr>
        <td>${escapeHtml(r.collectionDate)}</td>
        <td>${escapeHtml(r.shift)}</td>
        <td>${escapeHtml(r.animalType)}</td>
        <td style="text-align:right">${Number(r.quantityLiters || 0).toFixed(2)}</td>
        <td style="text-align:right">${Number(r.fatPercentage || 0).toFixed(1)}</td>
        <td style="text-align:right">${Number(r.snfPercentage || 0).toFixed(1)}</td>
        <td style="text-align:right">₹${Number(r.ratePerLiter || 0).toFixed(2)}</td>
        <td style="text-align:right;font-weight:700">₹${Number(r.totalAmount || 0).toFixed(2)}</td>
      </tr>`
    )
    .join('');

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>DFarm Milk Collection Dairy Book</title>
  <style>
    body { font-family: Arial, sans-serif; color: #0f172a; margin: 24px; }
    h1 { margin: 0 0 4px; font-size: 18px; color: #9a3412; }
    .meta { font-size: 12px; color: #475569; margin-bottom: 14px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th { background: #1e293b; color: #fff; padding: 7px 6px; text-align: left; }
    td { border-bottom: 1px solid #e2e8f0; padding: 6px; }
    tfoot td { background: #ffedd5; font-weight: 700; }
  </style>
</head>
<body>
  <h1>${escapeHtml(options.dairyName || 'DFarm Dairy')} - Milk Collection Dairy Book</h1>
  <div class="meta">
    Producer: ${escapeHtml(options.customerName || 'DFarm Producer')} |
    Period: ${escapeHtml(options.startDate && options.endDate ? `${options.startDate} to ${options.endDate}` : options.preset.toUpperCase())} |
    Shift: ${escapeHtml(options.shift)} | Type: ${escapeHtml(options.animalType)}
  </div>
  <table>
    <thead>
      <tr>
        <th>Date</th><th>Shift</th><th>Milk</th>
        <th style="text-align:right">Qty (L)</th>
        <th style="text-align:right">FAT %</th>
        <th style="text-align:right">SNF %</th>
        <th style="text-align:right">Rate</th>
        <th style="text-align:right">Amount</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
    <tfoot>
      <tr>
        <td colspan="3">Grand Total (${records.length} Pours)</td>
        <td style="text-align:right">${totalLiters.toFixed(2)} L</td>
        <td colspan="3"></td>
        <td style="text-align:right">₹${totalAmount.toFixed(2)}</td>
      </tr>
    </tfoot>
  </table>
</body>
</html>`;
}

export async function exportMilkDiaryPdf(
  options: MilkDiaryExportOptions
): Promise<MilkDiaryExportResult> {
  const params = buildExportQueryParams(options);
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
          message: 'Print preview opened for your filtered milk collection dairy book.',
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
        iframe.srcdoc = buildPrintableHtmlFallback(options);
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
          message: 'Print dialog opened for your filtered milk collection dairy book.',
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
      message: `Downloaded ${filename}`,
    };
  }

  // Native Android / iOS: download PDF with authenticated headers into Expo cache
  const token = await secureStorage.getAccessToken();
  const dairyId = await secureStorage.getDairyId();
  if (!token) {
    throw new Error('Authentication session expired. Please sign in again to export PDF.');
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
          message: `Saved ${filename} to your selected folder.`,
        };
      }
    } catch {
      // Fall through to native preview if user cancelled or SAF failed
    }
  }

  if (await downloadedFile.canPreview({ mimeType: 'application/pdf' })) {
    await downloadedFile.preview({
      title: 'DFarm Milk Collection Dairy Book',
      mimeType: 'application/pdf',
    });
    return {
      success: true,
      fileUri: downloadedFile.uri,
      message:
        options.mode === 'print'
          ? 'Opened PDF viewer. Tap Print or Share in the viewer.'
          : 'Opened PDF diary book. You can save, print, or share it.',
    };
  }

  return {
    success: true,
    fileUri: downloadedFile.uri,
    message: `PDF saved at ${downloadedFile.uri}`,
  };
}
