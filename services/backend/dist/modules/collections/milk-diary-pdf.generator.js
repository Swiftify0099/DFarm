import PDFDocument from 'pdfkit';
export class MilkDiaryPdfGenerator {
    /**
     * Generates a multi-page A4 Customer Milk Collection Dairy Book PDF
     * with Morning/Evening chronological entries, summary totals, and filter metadata.
     */
    static async generate(params) {
        const { dairyName, dairyCode, centerName, customerName, farmerCode, maskedMobile, filterSummary, entries, } = params;
        // Sort chronologically (oldest date first, Morning before Evening) like a physical dairy book
        const sortedEntries = [...entries].sort((a, b) => {
            const dateCmp = String(a.collectionDate || '').localeCompare(String(b.collectionDate || ''));
            if (dateCmp !== 0)
                return dateCmp;
            if (a.shift !== b.shift)
                return a.shift === 'MORNING' ? -1 : 1;
            return String(a.collectionTime || '').localeCompare(String(b.collectionTime || ''));
        });
        // Compute accurate weighted averages and totals in paise/liters
        let totalLiters = 0;
        let cowLiters = 0;
        let buffaloLiters = 0;
        let morningCount = 0;
        let eveningCount = 0;
        let weightedFatSum = 0;
        let weightedSnfSum = 0;
        let totalPaise = 0;
        const distinctDates = new Set();
        for (const item of sortedEntries) {
            const qty = Number(item.quantityLiters || 0);
            const fat = Number(item.fatPercentage || 0);
            const snf = Number(item.snfPercentage || 0);
            const amtPaise = Math.round((Number(item.totalAmount || 0) + Number.EPSILON) * 100);
            totalLiters += qty;
            if (item.animalType === 'BUFFALO') {
                buffaloLiters += qty;
            }
            else {
                cowLiters += qty;
            }
            if (item.shift === 'EVENING') {
                eveningCount += 1;
            }
            else {
                morningCount += 1;
            }
            weightedFatSum += fat * qty;
            weightedSnfSum += snf * qty;
            totalPaise += amtPaise;
            if (item.collectionDate)
                distinctDates.add(item.collectionDate);
        }
        const avgFat = totalLiters > 0 ? weightedFatSum / totalLiters : 0;
        const avgSnf = totalLiters > 0 ? weightedSnfSum / totalLiters : 0;
        const totalAmount = totalPaise / 100;
        return new Promise((resolve, reject) => {
            try {
                const doc = new PDFDocument({
                    size: 'A4',
                    margin: 36,
                    bufferPages: true,
                    info: {
                        Title: `Milk Collection Dairy Book - ${customerName}`,
                        Author: dairyName,
                        Subject: `Filtered Milk Collection Dairy Book (${filterSummary.rangeLabel})`,
                        Keywords: 'dfarm, milk collection, dairy book, farmer passbook',
                        CreationDate: new Date(),
                    },
                });
                const chunks = [];
                doc.on('data', (chunk) => chunks.push(chunk));
                doc.on('error', (err) => reject(err));
                doc.on('end', () => resolve(Buffer.concat(chunks)));
                const pageWidth = 523;
                const leftX = 36;
                const generatedAtStr = new Date().toLocaleString('en-IN', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                });
                const drawTableHeader = (yPos) => {
                    doc.rect(leftX, yPos, pageWidth, 20).fill('#1e293b');
                    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7.5);
                    doc.text('DATE', leftX + 6, yPos + 6, { width: 58 });
                    doc.text('SHIFT', leftX + 66, yPos + 6, { width: 48 });
                    doc.text('MILK', leftX + 116, yPos + 6, { width: 46 });
                    doc.text('QTY (L)', leftX + 164, yPos + 6, { width: 48, align: 'right' });
                    doc.text('FAT %', leftX + 216, yPos + 6, { width: 42, align: 'right' });
                    doc.text('SNF %', leftX + 262, yPos + 6, { width: 42, align: 'right' });
                    doc.text('RATE (Rs/L)', leftX + 308, yPos + 6, { width: 58, align: 'right' });
                    doc.text('AMOUNT (Rs)', leftX + 370, yPos + 6, { width: 70, align: 'right' });
                    doc.text('RECEIPT', leftX + 446, yPos + 6, { width: 72, align: 'right' });
                    return yPos + 20;
                };
                // ----------------------------------------------------
                // 1. HEADER BANNER
                // ----------------------------------------------------
                doc.rect(leftX, 36, pageWidth, 68).fill('#9a3412');
                doc.rect(leftX, 98, pageWidth, 6).fill('#f97316');
                doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(15);
                doc.text((dairyName || 'DFarm Dairy Society').toUpperCase(), leftX + 12, 46, { width: 290 });
                doc.font('Helvetica').fontSize(9).fillColor('#ffedd5');
                const subLine = [
                    dairyCode ? `Code: ${dairyCode}` : null,
                    centerName ? `Center: ${centerName}` : null,
                ]
                    .filter(Boolean)
                    .join('  |  ');
                doc.text(subLine || 'DFarm Smart Dairy Collection Center', leftX + 12, 66, { width: 290 });
                doc.text(`Generated: ${generatedAtStr}`, leftX + 12, 80, { width: 290 });
                doc.fillColor('#fef08a').font('Helvetica-Bold').fontSize(12);
                doc.text('MILK COLLECTION DAIRY BOOK', leftX + 295, 48, { width: 216, align: 'right' });
                doc.fillColor('#FFFFFF').font('Helvetica').fontSize(8.5);
                doc.text(`Period: ${filterSummary.rangeLabel}`, leftX + 295, 66, { width: 216, align: 'right' });
                doc.text(`Shift: ${filterSummary.shift}  |  Type: ${filterSummary.animalType}`, leftX + 295, 80, { width: 216, align: 'right' });
                // ----------------------------------------------------
                // 2. PRODUCER & FILTER METADATA BOX
                // ----------------------------------------------------
                const infoTop = 114;
                doc.rect(leftX, infoTop, pageWidth, 58).fillAndStroke('#fff7ed', '#fed7aa');
                doc.fillColor('#7c2d12').font('Helvetica-Bold').fontSize(9);
                doc.text('PRODUCER / FARMER DETAILS', leftX + 12, infoTop + 8);
                doc.text('APPLIED FILTER CRITERIA', leftX + 280, infoTop + 8);
                doc.fillColor('#1e293b').font('Helvetica').fontSize(8.5);
                doc.text(`Name: ${customerName || 'DFarm Farmer'}`, leftX + 12, infoTop + 23);
                doc.text(`Farmer Code: ${farmerCode || '-'}   |   Mobile: ${maskedMobile || '-'}`, leftX + 12, infoTop + 37);
                const dateRangeText = filterSummary.startDate && filterSummary.endDate
                    ? `${filterSummary.startDate} to ${filterSummary.endDate}`
                    : filterSummary.rangeLabel;
                doc.text(`Date Range: ${dateRangeText}`, leftX + 280, infoTop + 23);
                doc.text(`Shifts: ${filterSummary.shift}   |   Milk Category: ${filterSummary.animalType}`, leftX + 280, infoTop + 37);
                // ----------------------------------------------------
                // 3. SUMMARY METRICS STRIP
                // ----------------------------------------------------
                const summaryTop = 182;
                const boxW = (pageWidth - 18) / 4;
                const cards = [
                    {
                        label: 'TOTAL POURS',
                        value: `${sortedEntries.length} (${distinctDates.size}d)`,
                        sub: `M: ${morningCount}  |  E: ${eveningCount}`,
                    },
                    {
                        label: 'TOTAL QUANTITY',
                        value: `${totalLiters.toFixed(2)} L`,
                        sub: `Cow: ${cowLiters.toFixed(1)}L | Buf: ${buffaloLiters.toFixed(1)}L`,
                    },
                    {
                        label: 'AVG QUALITY',
                        value: `${avgFat.toFixed(1)}% / ${avgSnf.toFixed(1)}%`,
                        sub: 'Weighted Avg FAT / SNF',
                    },
                    {
                        label: 'TOTAL AMOUNT',
                        value: `Rs. ${totalAmount.toFixed(2)}`,
                        sub: 'Filtered Gross Value',
                    },
                ];
                cards.forEach((card, idx) => {
                    const cardX = leftX + idx * (boxW + 6);
                    doc.rect(cardX, summaryTop, boxW, 48).fillAndStroke('#f8fafc', '#cbd5e1');
                    doc.fillColor('#64748b').font('Helvetica-Bold').fontSize(7);
                    doc.text(card.label, cardX + 8, summaryTop + 7, { width: boxW - 16 });
                    doc.fillColor(idx === 3 ? '#c2410c' : '#0f172a').font('Helvetica-Bold').fontSize(11);
                    doc.text(card.value, cardX + 8, summaryTop + 18, { width: boxW - 16 });
                    doc.fillColor('#475569').font('Helvetica').fontSize(7);
                    doc.text(card.sub, cardX + 8, summaryTop + 34, { width: boxW - 16 });
                });
                // ----------------------------------------------------
                // 4. DAIRY BOOK TABLE (MULTI-PAGE PAGINATED)
                // ----------------------------------------------------
                let currentY = 242;
                doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(10);
                doc.text('MORNING & EVENING COLLECTION REGISTER', leftX, currentY);
                currentY += 15;
                currentY = drawTableHeader(currentY);
                if (sortedEntries.length === 0) {
                    doc.rect(leftX, currentY, pageWidth, 34).fillAndStroke('#f8fafc', '#e2e8f0');
                    doc.fillColor('#64748b').font('Helvetica').fontSize(9);
                    doc.text('No milk collection records match the selected date, shift, or milk category filter.', leftX, currentY + 12, {
                        width: pageWidth,
                        align: 'center',
                    });
                    currentY += 38;
                }
                else {
                    sortedEntries.forEach((row, index) => {
                        if (currentY > 755) {
                            doc.addPage();
                            doc.fillColor('#475569').font('Helvetica-Bold').fontSize(8.5);
                            doc.text(`${dairyName} - Milk Collection Dairy Book (${customerName}${farmerCode ? ` / ${farmerCode}` : ''})`, leftX, 36);
                            currentY = drawTableHeader(52);
                        }
                        const bgColor = index % 2 === 0 ? '#ffffff' : '#f8fafc';
                        doc.rect(leftX, currentY, pageWidth, 16).fill(bgColor);
                        doc.moveTo(leftX, currentY + 16).lineTo(leftX + pageWidth, currentY + 16).strokeColor('#e2e8f0').lineWidth(0.5).stroke();
                        doc.fillColor('#1e293b').font('Helvetica').fontSize(7.5);
                        doc.text(row.collectionDate || '-', leftX + 6, currentY + 4, { width: 58 });
                        doc.fillColor(row.shift === 'EVENING' ? '#4338ca' : '#b45309').font('Helvetica-Bold');
                        doc.text(row.shift === 'EVENING' ? 'EVENING' : 'MORNING', leftX + 66, currentY + 4, { width: 48 });
                        doc.fillColor('#1e293b').font('Helvetica');
                        doc.text(row.animalType || '-', leftX + 116, currentY + 4, { width: 46 });
                        doc.text(Number(row.quantityLiters || 0).toFixed(2), leftX + 164, currentY + 4, { width: 48, align: 'right' });
                        doc.text(Number(row.fatPercentage || 0).toFixed(1), leftX + 216, currentY + 4, { width: 42, align: 'right' });
                        doc.text(Number(row.snfPercentage || 0).toFixed(1), leftX + 262, currentY + 4, { width: 42, align: 'right' });
                        doc.text(Number(row.ratePerLiter || 0).toFixed(2), leftX + 308, currentY + 4, { width: 58, align: 'right' });
                        doc.font('Helvetica-Bold').text(Number(row.totalAmount || 0).toFixed(2), leftX + 370, currentY + 4, { width: 70, align: 'right' });
                        doc.font('Helvetica').fillColor('#64748b').text(row.receiptNumber || '-', leftX + 446, currentY + 4, { width: 72, align: 'right' });
                        currentY += 16;
                    });
                    // Grand total row
                    if (currentY > 750) {
                        doc.addPage();
                        currentY = 48;
                    }
                    doc.rect(leftX, currentY, pageWidth, 20).fill('#ffedd5');
                    doc.fillColor('#7c2d12').font('Helvetica-Bold').fontSize(8);
                    doc.text(`GRAND TOTAL (${sortedEntries.length} Pours)`, leftX + 6, currentY + 6, { width: 150 });
                    doc.text(`${totalLiters.toFixed(2)} L`, leftX + 164, currentY + 6, { width: 48, align: 'right' });
                    doc.text(avgFat.toFixed(1), leftX + 216, currentY + 6, { width: 42, align: 'right' });
                    doc.text(avgSnf.toFixed(1), leftX + 262, currentY + 6, { width: 42, align: 'right' });
                    doc.text('-', leftX + 308, currentY + 6, { width: 58, align: 'right' });
                    doc.text(`Rs. ${totalAmount.toFixed(2)}`, leftX + 370, currentY + 6, { width: 70, align: 'right' });
                }
                // ----------------------------------------------------
                // 5. PAGE FOOTERS
                // ----------------------------------------------------
                const range = doc.bufferedPageRange();
                for (let i = range.start; i < range.start + range.count; i++) {
                    doc.switchToPage(i);
                    doc.fillColor('#64748b').font('Helvetica').fontSize(7);
                    doc.text(`DFarm Smart Dairy Collection Dairy Book  |  Official Digital Record  |  Page ${i + 1} of ${range.count}`, leftX, 792, { width: pageWidth, align: 'center' });
                }
                doc.end();
            }
            catch (err) {
                reject(err);
            }
        });
    }
}
//# sourceMappingURL=milk-diary-pdf.generator.js.map