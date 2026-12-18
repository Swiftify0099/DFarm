import fs from 'node:fs';
import PDFDocument from 'pdfkit';
import { formatReportCurrency, formatReportDate, formatReportDateTime, formatReportNumber, tr, } from './ReportLocalization.js';
const COLORS = {
    forest: '#173F33',
    evergreen: '#245844',
    brass: '#C6A66A',
    ivory: '#F7F5EB',
    paper: '#FFFEFA',
    sage: '#DDE9DC',
    ink: '#1C2C25',
    muted: '#4B6358',
    border: '#C9D8CB',
    warnBg: '#FEF3C7',
    warnInk: '#92400E',
    badBg: '#FEE2E2',
    badInk: '#991B1B',
    white: '#FFFFFF',
};
let cachedFontSpec = null;
export function resolveIndicPdfFontSpec(locale) {
    const customPath = process.env['DFARM_PDF_FONT_PATH']?.trim();
    if (customPath && fs.existsSync(customPath)) {
        return {
            regularPath: customPath,
            boldPath: customPath,
            familyName: customPath,
        };
    }
    if (cachedFontSpec && !locale)
        return cachedFontSpec;
    const winNirmala = 'C:\\Windows\\Fonts\\Nirmala.ttc';
    if (fs.existsSync(winNirmala)) {
        const spec = {
            regularPath: winNirmala,
            regularFamily: 'NirmalaUI',
            boldPath: winNirmala,
            boldFamily: 'NirmalaUI-Bold',
            familyName: 'Nirmala.ttc (NirmalaUI)',
        };
        cachedFontSpec = spec;
        return spec;
    }
    const macKohinoor = '/System/Library/Fonts/Kohinoor.ttc';
    if (fs.existsSync(macKohinoor)) {
        const spec = {
            regularPath: macKohinoor,
            boldPath: macKohinoor,
            familyName: 'Kohinoor.ttc',
        };
        cachedFontSpec = spec;
        return spec;
    }
    const linuxCandidates = [
        {
            reg: '/usr/share/fonts/truetype/noto/NotoSansKannada-Regular.ttf',
            bold: '/usr/share/fonts/truetype/noto/NotoSansKannada-Bold.ttf',
            tag: 'NotoSansKannada',
            locales: ['kn'],
        },
        {
            reg: '/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf',
            bold: '/usr/share/fonts/truetype/noto/NotoSansDevanagari-Bold.ttf',
            tag: 'NotoSansDevanagari',
            locales: ['mr'],
        },
        {
            reg: '/usr/share/fonts/truetype/freefont/FreeSans.ttf',
            bold: '/usr/share/fonts/truetype/freefont/FreeSansBold.ttf',
            tag: 'FreeSans',
        },
    ];
    if (locale) {
        for (const c of linuxCandidates) {
            if (c.locales?.includes(locale) && fs.existsSync(c.reg)) {
                return {
                    regularPath: c.reg,
                    boldPath: c.bold && fs.existsSync(c.bold) ? c.bold : c.reg,
                    familyName: c.tag,
                };
            }
        }
    }
    for (const c of linuxCandidates) {
        if (fs.existsSync(c.reg)) {
            const spec = {
                regularPath: c.reg,
                boldPath: c.bold && fs.existsSync(c.bold) ? c.bold : c.reg,
                familyName: c.tag,
            };
            cachedFontSpec = spec;
            return spec;
        }
    }
    return {
        regularPath: null,
        boldPath: null,
        familyName: 'Helvetica',
    };
}
function formatCellValueForPdf(raw, col, locale) {
    if (raw === null || raw === undefined || raw === '')
        return '—';
    if (col.type === 'currency') {
        const n = Number(raw);
        return Number.isFinite(n) ? formatReportCurrency(n, locale) : String(raw);
    }
    if (col.type === 'quantity') {
        const n = Number(raw);
        return Number.isFinite(n) ? formatReportNumber(n, locale, col.decimals ?? 3) : String(raw);
    }
    if (col.type === 'percent' || col.type === 'number') {
        const n = Number(raw);
        return Number.isFinite(n)
            ? formatReportNumber(n, locale, col.decimals ?? (col.type === 'number' ? 0 : 2))
            : String(raw);
    }
    if (col.type === 'date') {
        return formatReportDate(String(raw), locale);
    }
    return String(raw);
}
function computeColumnWidths(columns, totalWidth) {
    const weights = columns.map((col) => {
        if (col.widthRatio && col.widthRatio > 0)
            return col.widthRatio;
        switch (col.type) {
            case 'date':
                return 1.2;
            case 'currency':
                return 1.25;
            case 'quantity':
                return 1.1;
            case 'percent':
            case 'number':
                return 0.85;
            default:
                return Math.max(1.1, Math.min(2.4, col.header.length / 8));
        }
    });
    const sum = weights.reduce((a, b) => a + b, 0) || 1;
    return weights.map((w) => (w / sum) * totalWidth);
}
function drawDairyLogoMark(doc, x, y, size) {
    doc.save();
    doc.roundedRect(x, y, size, size, 6).fill(COLORS.brass);
    doc.roundedRect(x + 2, y + 2, size - 4, size - 4, 5).fill(COLORS.forest);
    doc
        .font('DFBold')
        .fontSize(Math.round(size * 0.42))
        .fillColor(COLORS.ivory)
        .text('DF', x, y + size * 0.25, {
        width: size,
        align: 'center',
        lineBreak: false,
    });
    doc.restore();
}
export async function buildPdfReportBuffer(inputDoc) {
    const maxCols = inputDoc.sheets.reduce((m, s) => Math.max(m, s.columns.length), 0);
    const orientation = inputDoc.orientation || (maxCols > 7 ? 'landscape' : 'portrait');
    const margin = 34;
    const footerReserve = 36;
    const pdf = new PDFDocument({
        size: 'A4',
        layout: orientation,
        margin,
        bufferPages: true,
        info: {
            Title: inputDoc.title,
            Author: inputDoc.dairyName || 'DDFarm',
            Subject: inputDoc.documentType,
            Creator: 'DDFarm Reporting Engine',
        },
    });
    const fontSpec = resolveIndicPdfFontSpec(inputDoc.locale);
    if (fontSpec.regularPath) {
        pdf.registerFont('DFRegular', fontSpec.regularPath, fontSpec.regularFamily);
        pdf.registerFont('DFBold', fontSpec.boldPath || fontSpec.regularPath, fontSpec.boldFamily || fontSpec.regularFamily);
    }
    else {
        pdf.registerFont('DFRegular', 'Helvetica');
        pdf.registerFont('DFBold', 'Helvetica-Bold');
    }
    const chunks = [];
    pdf.on('data', (c) => chunks.push(c));
    const donePromise = new Promise((resolve, reject) => {
        pdf.on('end', () => resolve(Buffer.concat(chunks)));
        pdf.on('error', reject);
    });
    const pageWidth = pdf.page.width;
    const pageHeight = pdf.page.height;
    const contentWidth = pageWidth - margin * 2;
    const maxContentY = pageHeight - margin - footerReserve;
    const drawMainHeader = () => {
        const textX = margin + 62;
        const rightColW = 190;
        const titleW = contentWidth - 62 - rightColW - 14;
        pdf.font('DFBold').fontSize(11);
        const titleH = pdf.heightOfString(inputDoc.title, { width: titleW });
        pdf.font('DFRegular').fontSize(8.5);
        const subH = inputDoc.subtitle ? pdf.heightOfString(inputDoc.subtitle, { width: titleW }) : 0;
        const leftNeedH = 34 + titleH + (subH > 0 ? 4 + subH + 12 : 12);
        const headerH = Math.max(76, Math.ceil(leftNeedH));
        pdf.save();
        pdf.roundedRect(margin, margin, contentWidth, headerH, 8).fill(COLORS.forest);
        pdf.rect(margin, margin + headerH - 4, contentWidth, 4).fill(COLORS.brass);
        drawDairyLogoMark(pdf, margin + 14, margin + 15, 38);
        pdf
            .font('DFBold')
            .fontSize(14)
            .fillColor(COLORS.ivory)
            .text(inputDoc.dairyName || 'DDFarm Dairy', textX, margin + 13, {
            width: titleW,
            lineBreak: false,
        });
        pdf
            .font('DFBold')
            .fontSize(11)
            .fillColor(COLORS.brass)
            .text(inputDoc.title, textX, margin + 32, {
            width: titleW,
        });
        if (inputDoc.subtitle) {
            pdf
                .font('DFRegular')
                .fontSize(8.5)
                .fillColor(COLORS.sage)
                .text(inputDoc.subtitle, textX, margin + 34 + titleH + 2, {
                width: titleW,
            });
        }
        // Right metadata column inside banner
        const rx = margin + contentWidth - rightColW - 12;
        pdf
            .font('DFBold')
            .fontSize(8)
            .fillColor(COLORS.brass)
            .text(`${tr(inputDoc.locale, 'docRefLabel')}: ${inputDoc.referenceNumber}`, rx, margin + 14, {
            width: rightColW,
            align: 'right',
            lineBreak: false,
        });
        pdf
            .font('DFRegular')
            .fontSize(8)
            .fillColor(COLORS.ivory)
            .text(`${tr(inputDoc.locale, 'authorizedCenter')}: ${inputDoc.centerLabel}`, rx, margin + 28, {
            width: rightColW,
            align: 'right',
        });
        pdf
            .font('DFRegular')
            .fontSize(8)
            .fillColor(COLORS.sage)
            .text(`${tr(inputDoc.locale, 'periodLabel')}: ${inputDoc.periodLabel}`, rx, margin + 41, {
            width: rightColW,
            align: 'right',
        });
        pdf
            .font('DFRegular')
            .fontSize(7.5)
            .fillColor(COLORS.sage)
            .text(`${tr(inputDoc.locale, 'generatedAtLabel')}: ${formatReportDateTime(inputDoc.generatedAtIso, inputDoc.locale)}`, rx, margin + 54, { width: rightColW, align: 'right', lineBreak: false });
        pdf.restore();
        return margin + headerH + 10;
    };
    const drawContinuationHeader = () => {
        pdf.save();
        pdf.rect(margin, margin, contentWidth, 24).fill(COLORS.forest);
        pdf
            .font('DFBold')
            .fontSize(9.5)
            .fillColor(COLORS.ivory)
            .text(`${inputDoc.dairyName} — ${inputDoc.title}`, margin + 10, margin + 7, {
            width: contentWidth * 0.65,
            lineBreak: false,
        });
        pdf
            .font('DFRegular')
            .fontSize(8)
            .fillColor(COLORS.brass)
            .text(`${inputDoc.referenceNumber} • ${inputDoc.centerLabel}`, margin + contentWidth * 0.65, margin + 7.5, {
            width: contentWidth * 0.35 - 10,
            align: 'right',
            lineBreak: false,
        });
        pdf.restore();
        return margin + 32;
    };
    let cursorY = drawMainHeader();
    // Optional Party Info strip (used on Farmer Statements & 8 Documents)
    if (inputDoc.partyInfo && inputDoc.partyInfo.length > 0) {
        const colsPerRow = orientation === 'landscape' ? 3 : 2;
        const rowsCount = Math.ceil(inputDoc.partyInfo.length / colsPerRow);
        const boxH = rowsCount * 22 + 12;
        pdf.save();
        pdf
            .roundedRect(margin, cursorY, contentWidth, boxH, 6)
            .fillAndStroke(COLORS.ivory, COLORS.border);
        const cellW = contentWidth / colsPerRow;
        inputDoc.partyInfo.forEach((item, idx) => {
            const colIdx = idx % colsPerRow;
            const rowIdx = Math.floor(idx / colsPerRow);
            const px = margin + colIdx * cellW + 10;
            const py = cursorY + 7 + rowIdx * 22;
            pdf.font('DFRegular').fontSize(7.5).fillColor(COLORS.muted).text(item.label, px, py, {
                width: cellW - 18,
                lineBreak: false,
            });
            pdf.font('DFBold').fontSize(9).fillColor(COLORS.ink).text(item.value || '—', px, py + 9, {
                width: cellW - 18,
                lineBreak: false,
            });
        });
        pdf.restore();
        cursorY += boxH + 10;
    }
    // Optional KPI strip
    if (inputDoc.kpis && inputDoc.kpis.length > 0) {
        const perRow = Math.min(4, inputDoc.kpis.length);
        const gap = 8;
        const cardW = (contentWidth - gap * (perRow - 1)) / perRow;
        const cardH = 38;
        for (let start = 0; start < inputDoc.kpis.length; start += perRow) {
            const slice = inputDoc.kpis.slice(start, start + perRow);
            if (cursorY + cardH > maxContentY) {
                pdf.addPage();
                cursorY = drawContinuationHeader();
            }
            slice.forEach((kpi, idx) => {
                const kx = margin + idx * (cardW + gap);
                const bg = kpi.tone === 'bad'
                    ? COLORS.badBg
                    : kpi.tone === 'warn'
                        ? COLORS.warnBg
                        : COLORS.paper;
                const valColor = kpi.tone === 'bad'
                    ? COLORS.badInk
                    : kpi.tone === 'warn'
                        ? COLORS.warnInk
                        : COLORS.forest;
                pdf.save();
                pdf.roundedRect(kx, cursorY, cardW, cardH, 5).fillAndStroke(bg, COLORS.border);
                pdf.font('DFRegular').fontSize(7.5).fillColor(COLORS.muted).text(kpi.label, kx + 8, cursorY + 6, {
                    width: cardW - 16,
                    lineBreak: false,
                });
                pdf.font('DFBold').fontSize(10.5).fillColor(valColor).text(kpi.value, kx + 8, cursorY + 18, {
                    width: cardW - 16,
                    lineBreak: false,
                });
                pdf.restore();
            });
            cursorY += cardH + 8;
        }
        cursorY += 2;
    }
    const drawTableHeaders = (sheet, colWidths, y) => {
        pdf.font('DFBold').fontSize(8);
        let maxHeaderH = 14;
        sheet.columns.forEach((col, i) => {
            const colW = colWidths[i] ?? 60;
            const h = pdf.heightOfString(col.header, { width: Math.max(20, colW - 8) });
            if (h > maxHeaderH)
                maxHeaderH = h;
        });
        const rowH = Math.ceil(maxHeaderH) + 10;
        pdf.save();
        pdf.rect(margin, y, contentWidth, rowH).fill(COLORS.forest);
        let x = margin;
        sheet.columns.forEach((col, i) => {
            const colW = colWidths[i] ?? 60;
            const align = col.align ||
                (col.type === 'currency' || col.type === 'quantity' || col.type === 'number' || col.type === 'percent'
                    ? 'right'
                    : 'left');
            pdf
                .font('DFBold')
                .fontSize(8)
                .fillColor(COLORS.ivory)
                .text(col.header, x + 4, y + 5, {
                width: Math.max(16, colW - 8),
                align,
            });
            x += colW;
        });
        pdf.restore();
        return y + rowH;
    };
    const MAX_PDF_ROWS_PER_SHEET = 3000;
    for (const sheet of inputDoc.sheets) {
        const colWidths = computeColumnWidths(sheet.columns, contentWidth);
        if (cursorY + 56 > maxContentY) {
            pdf.addPage();
            cursorY = drawContinuationHeader();
        }
        if (sheet.title || inputDoc.sheets.length > 1) {
            pdf
                .font('DFBold')
                .fontSize(10.5)
                .fillColor(COLORS.forest)
                .text(sheet.title || sheet.name, margin, cursorY);
            cursorY += 16;
        }
        cursorY = drawTableHeaders(sheet, colWidths, cursorY);
        if (sheet.rows.length === 0) {
            const emptyH = 26;
            pdf.save();
            pdf.rect(margin, cursorY, contentWidth, emptyH).fillAndStroke(COLORS.ivory, COLORS.border);
            pdf
                .font('DFRegular')
                .fontSize(8.5)
                .fillColor(COLORS.muted)
                .text(tr(inputDoc.locale, 'noRecordsFound'), margin + 10, cursorY + 8, {
                width: contentWidth - 20,
                align: 'center',
            });
            pdf.restore();
            cursorY += emptyH + 10;
            continue;
        }
        const boundedRows = sheet.rows.slice(0, MAX_PDF_ROWS_PER_SHEET);
        for (let rIdx = 0; rIdx < boundedRows.length; rIdx++) {
            const row = boundedRows[rIdx] || {};
            const formattedCells = sheet.columns.map((col) => formatCellValueForPdf(row[col.key], col, inputDoc.locale));
            pdf.font('DFRegular').fontSize(8);
            let rowH = 18;
            sheet.columns.forEach((_col, i) => {
                const colW = colWidths[i] ?? 60;
                const h = pdf.heightOfString(formattedCells[i] ?? '', { width: Math.max(16, colW - 8) });
                if (h + 8 > rowH)
                    rowH = Math.ceil(h) + 8;
            });
            if (cursorY + rowH > maxContentY) {
                pdf.addPage();
                cursorY = drawContinuationHeader();
                cursorY = drawTableHeaders(sheet, colWidths, cursorY);
            }
            const bg = rIdx % 2 === 1 ? COLORS.ivory : COLORS.white;
            pdf.save();
            pdf.rect(margin, cursorY, contentWidth, rowH).fill(bg);
            pdf.moveTo(margin, cursorY + rowH).lineTo(margin + contentWidth, cursorY + rowH).lineWidth(0.5).stroke(COLORS.sage);
            let x = margin;
            sheet.columns.forEach((col, i) => {
                const colW = colWidths[i] ?? 60;
                const align = col.align ||
                    (col.type === 'currency' || col.type === 'quantity' || col.type === 'number' || col.type === 'percent'
                        ? 'right'
                        : 'left');
                pdf
                    .font(col.type === 'currency' ? 'DFBold' : 'DFRegular')
                    .fontSize(8)
                    .fillColor(COLORS.ink)
                    .text(formattedCells[i] ?? '', x + 4, cursorY + 4, {
                    width: Math.max(16, colW - 8),
                    align,
                });
                x += colW;
            });
            pdf.restore();
            cursorY += rowH;
        }
        if (sheet.totalsRow) {
            const formattedTotals = sheet.columns.map((col) => {
                const v = sheet.totalsRow[col.key];
                return v === null || v === undefined || v === '' ? '' : formatCellValueForPdf(v, col, inputDoc.locale);
            });
            pdf.font('DFBold').fontSize(8.5);
            let rowH = 22;
            sheet.columns.forEach((_col, i) => {
                const cellText = formattedTotals[i] ?? '';
                if (!cellText)
                    return;
                const colW = colWidths[i] ?? 60;
                const h = pdf.heightOfString(cellText, { width: Math.max(16, colW - 8) });
                if (h + 10 > rowH)
                    rowH = Math.ceil(h) + 10;
            });
            if (cursorY + rowH > maxContentY) {
                pdf.addPage();
                cursorY = drawContinuationHeader();
                cursorY = drawTableHeaders(sheet, colWidths, cursorY);
            }
            pdf.save();
            pdf.rect(margin, cursorY, contentWidth, rowH).fill(COLORS.sage);
            pdf.moveTo(margin, cursorY).lineTo(margin + contentWidth, cursorY).lineWidth(1.2).stroke(COLORS.forest);
            pdf.moveTo(margin, cursorY + rowH).lineTo(margin + contentWidth, cursorY + rowH).lineWidth(1.2).stroke(COLORS.forest);
            let x = margin;
            sheet.columns.forEach((col, i) => {
                const colW = colWidths[i] ?? 60;
                const cellText = formattedTotals[i] ?? '';
                if (!cellText) {
                    x += colW;
                    return;
                }
                const align = col.align ||
                    (col.type === 'currency' || col.type === 'quantity' || col.type === 'number' || col.type === 'percent'
                        ? 'right'
                        : 'left');
                pdf
                    .font('DFBold')
                    .fontSize(8.5)
                    .fillColor(COLORS.forest)
                    .text(cellText, x + 4, cursorY + 5, {
                    width: Math.max(16, colW - 8),
                    align,
                });
                x += colW;
            });
            pdf.restore();
            cursorY += rowH;
        }
        if (sheet.rows.length > MAX_PDF_ROWS_PER_SHEET) {
            pdf
                .font('DFRegular')
                .fontSize(7.5)
                .fillColor(COLORS.warnInk)
                .text(`Showing first ${MAX_PDF_ROWS_PER_SHEET} of ${sheet.rows.length} rows in PDF; export Excel (.xlsx) or CSV for the full dataset.`, margin, cursorY + 4);
            cursorY += 16;
        }
        cursorY += 12;
    }
    // Notes & Disclaimers
    const notes = inputDoc.notes || [];
    if (notes.length > 0) {
        pdf.font('DFRegular').fontSize(7.5);
        const notesText = notes.map((n) => `• ${n}`).join('\n');
        const notesH = Math.ceil(pdf.heightOfString(notesText, { width: contentWidth - 16 })) + 14;
        if (cursorY + notesH > maxContentY) {
            pdf.addPage();
            cursorY = drawContinuationHeader();
        }
        pdf.save();
        pdf.roundedRect(margin, cursorY, contentWidth, notesH, 5).fillAndStroke(COLORS.ivory, COLORS.border);
        pdf.font('DFRegular').fontSize(7.5).fillColor(COLORS.muted).text(notesText, margin + 8, cursorY + 7, {
            width: contentWidth - 16,
        });
        pdf.restore();
    }
    // Render Page X of Y + compliance footer on every page without creating extra blank pages
    const range = pdf.bufferedPageRange();
    const totalPages = range.count;
    for (let i = 0; i < totalPages; i++) {
        pdf.switchToPage(i);
        const prevBottomMargin = pdf.page.margins.bottom;
        pdf.page.margins.bottom = 0;
        const footerY = pdf.page.height - margin - 14;
        pdf.save();
        pdf.moveTo(margin, footerY - 5).lineTo(pdf.page.width - margin, footerY - 5).lineWidth(0.6).stroke(COLORS.border);
        pdf
            .font('DFRegular')
            .fontSize(7.5)
            .fillColor(COLORS.muted)
            .text(tr(inputDoc.locale, 'computerGeneratedFooter'), margin, footerY, {
            width: contentWidth * 0.72,
            lineBreak: false,
        });
        pdf
            .font('DFBold')
            .fontSize(7.5)
            .fillColor(COLORS.forest)
            .text(tr(inputDoc.locale, 'pageOf', { page: i + 1, total: totalPages }), margin + contentWidth * 0.72, footerY, {
            width: contentWidth * 0.28,
            align: 'right',
            lineBreak: false,
        });
        pdf.restore();
        pdf.page.margins.bottom = prevBottomMargin;
    }
    pdf.end();
    return donePromise;
}
//# sourceMappingURL=ReportPdfGenerator.js.map