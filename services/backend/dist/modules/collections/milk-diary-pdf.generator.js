import { buildPdfReportBuffer } from '../../application/services/reporting/ReportPdfGenerator.js';
import { formatReportCurrency, formatReportNumber, normalizeReportLocale, tr, trStatus, } from '../../application/services/reporting/ReportLocalization.js';
export class MilkDiaryPdfGenerator {
    /**
     * Generates a multi-page A4 Customer Milk Collection Dairy Book PDF
     * using Unicode Indic fonts (EN/MR/KN), strict KG/LITERS separation, and Forest Green branding.
     */
    static async generate(params) {
        const locale = normalizeReportLocale(params.locale);
        const sortedEntries = [...params.entries].sort((a, b) => {
            const dateCmp = String(a.collectionDate || '').localeCompare(String(b.collectionDate || ''));
            if (dateCmp !== 0)
                return dateCmp;
            if (a.shift !== b.shift)
                return a.shift === 'MORNING' ? -1 : 1;
            return String(a.collectionTime || '').localeCompare(String(b.collectionTime || ''));
        });
        let totalLiters = 0;
        let totalKg = 0;
        let weightedFatSum = 0;
        let weightedSnfSum = 0;
        let totalWeight = 0;
        let totalPaise = 0;
        const rows = sortedEntries.map((item) => {
            const unit = String(item.measurementUnit || 'LITERS').toUpperCase();
            const qty = Number(item.quantityLiters || 0);
            if (unit === 'KG')
                totalKg += qty;
            else
                totalLiters += qty;
            totalWeight += qty;
            weightedFatSum += Number(item.fatPercentage || 0) * qty;
            weightedSnfSum += Number(item.snfPercentage || 0) * qty;
            totalPaise += Math.round((Number(item.totalAmount || 0) + Number.EPSILON) * 100);
            return {
                date: item.collectionDate,
                shift: trStatus(locale, item.shift),
                animal: trStatus(locale, item.animalType),
                qtyLiters: unit === 'KG' ? null : qty,
                qtyKg: unit === 'KG' ? qty : null,
                fat: Number(item.fatPercentage || 0),
                snf: Number(item.snfPercentage || 0),
                rate: Number(item.ratePerLiter || 0),
                amount: Number(item.totalAmount || 0),
                receipt: item.receiptNumber,
            };
        });
        const totalAmount = totalPaise / 100;
        const avgFat = totalWeight > 0 ? weightedFatSum / totalWeight : 0;
        const avgSnf = totalWeight > 0 ? weightedSnfSum / totalWeight : 0;
        return buildPdfReportBuffer({
            documentType: 'MILK_COLLECTION',
            title: tr(locale, 'doc_MILK_COLLECTION'),
            subtitle: `${params.filterSummary.rangeLabel} • ${tr(locale, 'colShift')}: ${params.filterSummary.shift}`,
            referenceNumber: `DAIRYBOOK-${(params.farmerCode || 'FRM').slice(0, 8)}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
            dairyName: params.dairyName,
            centerLabel: params.centerName || tr(locale, 'authorizedCenter'),
            periodLabel: params.filterSummary.startDate && params.filterSummary.endDate
                ? `${params.filterSummary.startDate} – ${params.filterSummary.endDate}`
                : params.filterSummary.rangeLabel,
            generatedAtIso: new Date().toISOString(),
            locale,
            orientation: 'landscape',
            partyInfo: [
                {
                    label: tr(locale, 'farmerLabel'),
                    value: `${params.customerName}${params.maskedMobile ? ` (${params.maskedMobile})` : ''}`,
                },
                { label: tr(locale, 'farmerCodeLabel'), value: String(params.farmerCode || '—') },
                { label: tr(locale, 'colCategory'), value: params.filterSummary.animalType },
                { label: tr(locale, 'colShift'), value: params.filterSummary.shift },
            ],
            kpis: [
                {
                    label: tr(locale, 'colQuantityLiters'),
                    value: `${formatReportNumber(totalLiters, locale, 3)} ${tr(locale, 'unitLiters')}`,
                },
                {
                    label: tr(locale, 'colQuantityKg'),
                    value: `${formatReportNumber(totalKg, locale, 3)} ${tr(locale, 'unitKg')}`,
                },
                {
                    label: `${tr(locale, 'colFat')} / ${tr(locale, 'colSnf')}`,
                    value: `${avgFat.toFixed(2)}% / ${avgSnf.toFixed(2)}%`,
                },
                {
                    label: tr(locale, 'colAmount'),
                    value: formatReportCurrency(totalAmount, locale),
                    tone: 'good',
                },
            ],
            sheets: [
                {
                    name: 'Milk Collection Diary',
                    title: tr(locale, 'doc_MILK_COLLECTION'),
                    columns: [
                        { key: 'date', header: tr(locale, 'colDate'), type: 'date', widthRatio: 0.9 },
                        { key: 'shift', header: tr(locale, 'colShift'), type: 'string', widthRatio: 0.8 },
                        { key: 'animal', header: tr(locale, 'colCategory'), type: 'string', widthRatio: 0.8 },
                        { key: 'qtyLiters', header: tr(locale, 'colQuantityLiters'), type: 'quantity', decimals: 3, widthRatio: 1.0 },
                        { key: 'qtyKg', header: tr(locale, 'colQuantityKg'), type: 'quantity', decimals: 3, widthRatio: 1.0 },
                        { key: 'fat', header: tr(locale, 'colFat'), type: 'percent', decimals: 1, widthRatio: 0.7 },
                        { key: 'snf', header: tr(locale, 'colSnf'), type: 'percent', decimals: 1, widthRatio: 0.7 },
                        { key: 'rate', header: tr(locale, 'colRate'), type: 'currency', widthRatio: 0.9 },
                        { key: 'amount', header: tr(locale, 'colAmount'), type: 'currency', widthRatio: 1.1 },
                        { key: 'receipt', header: tr(locale, 'colReference'), type: 'string', widthRatio: 1.1 },
                    ],
                    rows,
                    totalsRow: {
                        date: '',
                        shift: tr(locale, 'totalsRowLabel'),
                        animal: `${rows.length}`,
                        qtyLiters: Number(totalLiters.toFixed(3)),
                        qtyKg: Number(totalKg.toFixed(3)),
                        fat: Number(avgFat.toFixed(2)),
                        snf: Number(avgSnf.toFixed(2)),
                        rate: '',
                        amount: Number(totalAmount.toFixed(2)),
                        receipt: '',
                    },
                },
            ],
            notes: [tr(locale, 'mixedUnitNote'), tr(locale, 'privacyNote')],
        });
    }
}
//# sourceMappingURL=milk-diary-pdf.generator.js.map