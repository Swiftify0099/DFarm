import zlib from 'node:zlib';
import { formatReportDateTime, tr } from './ReportLocalization.js';
const FORMULA_TRIGGER_REGEX = /^[\s\u0000-\u001F]*[=+\-@\t\r]/;
/**
 * Neutralizes spreadsheet formula injection (CSV/Excel DDE & formula evaluation)
 * on untrusted strings starting with =, +, -, @, tab, or carriage return.
 */
export function sanitizeFormulaString(value) {
    const s = String(value ?? '');
    if (!s)
        return '';
    if (FORMULA_TRIGGER_REGEX.test(s)) {
        return `'${s}`;
    }
    return s;
}
export function escapeCsvCell(value, isNumericLiteral = false) {
    if (value === null || value === undefined || value === '')
        return '""';
    if (isNumericLiteral && typeof value === 'number' && Number.isFinite(value)) {
        return String(value);
    }
    const safe = sanitizeFormulaString(value);
    return `"${safe.replace(/"/g, '""')}"`;
}
export function buildCsvReportBuffer(doc) {
    const lines = [];
    const generatedIst = formatReportDateTime(doc.generatedAtIso, doc.locale);
    lines.push([escapeCsvCell(doc.dairyName), escapeCsvCell(doc.title)].join(','));
    lines.push([escapeCsvCell(tr(doc.locale, 'docRefLabel')), escapeCsvCell(doc.referenceNumber)].join(','));
    lines.push([escapeCsvCell(tr(doc.locale, 'authorizedCenter')), escapeCsvCell(doc.centerLabel)].join(','));
    lines.push([escapeCsvCell(tr(doc.locale, 'periodLabel')), escapeCsvCell(doc.periodLabel)].join(','));
    lines.push([escapeCsvCell(tr(doc.locale, 'generatedAtLabel')), escapeCsvCell(generatedIst)].join(','));
    if (doc.partyInfo && doc.partyInfo.length > 0) {
        for (const item of doc.partyInfo) {
            lines.push([escapeCsvCell(item.label), escapeCsvCell(item.value)].join(','));
        }
    }
    if (doc.kpis && doc.kpis.length > 0) {
        lines.push('');
        lines.push(doc.kpis.map((k) => escapeCsvCell(k.label)).join(','));
        lines.push(doc.kpis.map((k) => escapeCsvCell(k.value)).join(','));
    }
    for (const sheet of doc.sheets) {
        lines.push('');
        lines.push([escapeCsvCell(sheet.title || sheet.name)].join(','));
        lines.push(sheet.columns.map((c) => escapeCsvCell(c.header)).join(','));
        for (const row of sheet.rows) {
            lines.push(sheet.columns
                .map((col) => {
                const raw = row[col.key];
                const isNum = typeof raw === 'number' &&
                    Number.isFinite(raw) &&
                    (col.type === 'number' || col.type === 'currency' || col.type === 'quantity' || col.type === 'percent');
                if (isNum) {
                    const decimals = col.decimals ?? (col.type === 'quantity' ? 3 : 2);
                    return escapeCsvCell(Number(raw.toFixed(decimals)), true);
                }
                return escapeCsvCell(raw);
            })
                .join(','));
        }
        if (sheet.totalsRow) {
            lines.push(sheet.columns
                .map((col) => {
                const raw = sheet.totalsRow?.[col.key];
                const isNum = typeof raw === 'number' &&
                    Number.isFinite(raw) &&
                    (col.type === 'number' || col.type === 'currency' || col.type === 'quantity' || col.type === 'percent');
                if (isNum) {
                    const decimals = col.decimals ?? (col.type === 'quantity' ? 3 : 2);
                    return escapeCsvCell(Number(raw.toFixed(decimals)), true);
                }
                return escapeCsvCell(raw ?? '');
            })
                .join(','));
        }
    }
    if (doc.notes && doc.notes.length > 0) {
        lines.push('');
        for (const note of doc.notes) {
            lines.push(escapeCsvCell(note));
        }
    }
    // UTF-8 BOM ensures Excel opens Marathi Devanagari and Kannada reliably
    return Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf8');
}
// ============================================================================
// Pure-Node Zero-External-Dep OOXML (.xlsx) Generator
// ============================================================================
function xmlEscape(s) {
    return s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;')
        // Strip invalid XML 1.0 control characters except tab, LF, CR
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}
function columnIndexToLetter(zeroBasedIndex) {
    let n = zeroBasedIndex + 1;
    let res = '';
    while (n > 0) {
        const rem = (n - 1) % 26;
        res = String.fromCharCode(65 + rem) + res;
        n = Math.floor((n - 1) / 26);
    }
    return res;
}
function sanitizeSheetName(raw, usedNames) {
    let clean = raw.replace(/[\\/*?:[\]]/g, ' ').trim() || 'Sheet';
    if (clean.length > 31)
        clean = clean.slice(0, 31).trim();
    let candidate = clean;
    let idx = 2;
    while (usedNames.has(candidate.toLowerCase())) {
        const suffix = ` (${idx++})`;
        candidate = clean.slice(0, Math.max(1, 31 - suffix.length)) + suffix;
    }
    usedNames.add(candidate.toLowerCase());
    return candidate;
}
function toExcelDateSerial(raw) {
    let d;
    if (raw instanceof Date) {
        d = raw;
    }
    else {
        const s = String(raw).trim();
        const isoDateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
        if (isoDateOnly) {
            const utcMs = Date.UTC(Number(isoDateOnly[1]), Number(isoDateOnly[2]) - 1, Number(isoDateOnly[3]));
            return (utcMs - Date.UTC(1899, 11, 30)) / 86400000;
        }
        d = new Date(s);
    }
    if (Number.isNaN(d.getTime()))
        return null;
    // Convert timestamp to IST calendar date serial so dates align with Indian business dates
    const ist = new Date(d.getTime() + 5.5 * 3600 * 1000);
    const utcDay = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate());
    return (utcDay - Date.UTC(1899, 11, 30)) / 86400000;
}
function buildWorksheetXml(doc, sheetIndex) {
    const sheet = doc.sheets[sheetIndex];
    if (!sheet) {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData/></worksheet>';
    }
    const cols = sheet.columns;
    const colCount = Math.max(1, cols.length);
    const rowsXml = [];
    let rowNum = 1;
    const makeInlineCell = (colIdx, r, value, styleId = 0) => {
        const ref = `${columnIndexToLetter(colIdx)}${r}`;
        const safeText = xmlEscape(sanitizeFormulaString(value));
        return `<c r="${ref}" t="inlineStr" s="${styleId}"><is><t>${safeText}</t></is></c>`;
    };
    const makeNumericCell = (colIdx, r, num, styleId) => {
        const ref = `${columnIndexToLetter(colIdx)}${r}`;
        return `<c r="${ref}" t="n" s="${styleId}"><v>${num}</v></c>`;
    };
    // Top metadata block (same columns cleanly structured)
    rowsXml.push(`<row r="${rowNum}" ht="22" customHeight="1">${makeInlineCell(0, rowNum, `${doc.dairyName} — ${sheet.title || doc.title}`, 2)}</row>`);
    rowNum++;
    rowsXml.push(`<row r="${rowNum}">${makeInlineCell(0, rowNum, tr(doc.locale, 'docRefLabel'), 10)}${makeInlineCell(1, rowNum, doc.referenceNumber, 0)}${colCount > 3 ? makeInlineCell(2, rowNum, tr(doc.locale, 'authorizedCenter'), 10) + makeInlineCell(3, rowNum, doc.centerLabel, 0) : ''}</row>`);
    rowNum++;
    rowsXml.push(`<row r="${rowNum}">${makeInlineCell(0, rowNum, tr(doc.locale, 'periodLabel'), 10)}${makeInlineCell(1, rowNum, doc.periodLabel, 0)}${colCount > 3 ? makeInlineCell(2, rowNum, tr(doc.locale, 'generatedAtLabel'), 10) + makeInlineCell(3, rowNum, formatReportDateTime(doc.generatedAtIso, doc.locale), 0) : ''}</row>`);
    rowNum++;
    if (sheetIndex === 0 && doc.partyInfo && doc.partyInfo.length > 0) {
        for (const p of doc.partyInfo) {
            rowsXml.push(`<row r="${rowNum}">${makeInlineCell(0, rowNum, p.label, 10)}${makeInlineCell(1, rowNum, p.value, 0)}</row>`);
            rowNum++;
        }
    }
    // Blank separator row before table header
    rowsXml.push(`<row r="${rowNum}"></row>`);
    rowNum++;
    const headerRowNum = rowNum;
    const headerCells = cols.map((col, idx) => makeInlineCell(idx, rowNum, col.header, 1)).join('');
    rowsXml.push(`<row r="${rowNum}" ht="24" customHeight="1">${headerCells}</row>`);
    rowNum++;
    const renderDataRow = (rowObj, colDef, cIdx, rIdx, isTotals) => {
        const raw = rowObj[colDef.key];
        if (raw === null || raw === undefined || raw === '') {
            return makeInlineCell(cIdx, rIdx, '', isTotals ? 7 : 0);
        }
        if (colDef.type === 'date') {
            const serial = typeof raw === 'number' ? raw : toExcelDateSerial(raw);
            if (serial !== null && Number.isFinite(serial)) {
                return makeNumericCell(cIdx, rIdx, serial, isTotals ? 7 : 6);
            }
            return makeInlineCell(cIdx, rIdx, String(raw), isTotals ? 7 : 0);
        }
        if (colDef.type === 'currency' || colDef.type === 'quantity' || colDef.type === 'number' || colDef.type === 'percent') {
            const num = typeof raw === 'number' ? raw : Number(raw);
            if (typeof raw !== 'string' ? Number.isFinite(num) : (/^-?\d+(\.\d+)?$/.test(raw.trim()) && Number.isFinite(num))) {
                const styleId = isTotals
                    ? colDef.type === 'currency'
                        ? 8
                        : colDef.type === 'quantity'
                            ? 9
                            : 11
                    : colDef.type === 'currency'
                        ? 3
                        : colDef.type === 'quantity'
                            ? 4
                            : 5;
                return makeNumericCell(cIdx, rIdx, num, styleId);
            }
        }
        return makeInlineCell(cIdx, rIdx, String(raw), isTotals ? 7 : 0);
    };
    for (const row of sheet.rows) {
        const cellsXml = cols.map((col, idx) => renderDataRow(row, col, idx, rowNum, false)).join('');
        rowsXml.push(`<row r="${rowNum}">${cellsXml}</row>`);
        rowNum++;
    }
    if (sheet.totalsRow) {
        const cellsXml = cols.map((col, idx) => renderDataRow(sheet.totalsRow, col, idx, rowNum, true)).join('');
        rowsXml.push(`<row r="${rowNum}" ht="21" customHeight="1">${cellsXml}</row>`);
        rowNum++;
    }
    // Compute readable column widths
    const colsXml = cols
        .map((col, idx) => {
        let maxLen = Math.max(10, col.header.length + 4);
        for (const row of sheet.rows.slice(0, 150)) {
            const val = row[col.key];
            if (val !== null && val !== undefined) {
                maxLen = Math.max(maxLen, String(val).length + 3);
            }
        }
        if (col.type === 'currency' || col.type === 'date')
            maxLen = Math.max(maxLen, 15);
        const width = Math.min(48, Math.max(12, maxLen));
        return `<col min="${idx + 1}" max="${idx + 1}" width="${width}" customWidth="1"/>`;
    })
        .join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView workbookViewId="0">
      <pane ySplit="${headerRowNum}" topLeftCell="A${headerRowNum + 1}" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="18"/>
  <cols>${colsXml}</cols>
  <sheetData>${rowsXml.join('')}</sheetData>
</worksheet>`;
}
const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) {
            c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        }
        table[i] = c >>> 0;
    }
    return table;
})();
function crc32(buf) {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
        const byte = buf[i] ?? 0;
        crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
}
function buildZipArchive(entries) {
    const localParts = [];
    const centralParts = [];
    let offset = 0;
    for (const entry of entries) {
        const nameBuf = Buffer.from(entry.name, 'utf8');
        const uncompressed = entry.data;
        const compressed = zlib.deflateRawSync(uncompressed);
        const crc = crc32(uncompressed);
        const localHeader = Buffer.alloc(30);
        localHeader.writeUInt32LE(0x04034b50, 0);
        localHeader.writeUInt16LE(20, 4); // version needed
        localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
        localHeader.writeUInt16LE(8, 8); // DEFLATE
        localHeader.writeUInt16LE(0, 10); // mod time
        localHeader.writeUInt16LE(0x5421, 12); // mod date
        localHeader.writeUInt32LE(crc, 14);
        localHeader.writeUInt32LE(compressed.length, 18);
        localHeader.writeUInt32LE(uncompressed.length, 22);
        localHeader.writeUInt16LE(nameBuf.length, 26);
        localHeader.writeUInt16LE(0, 28);
        localParts.push(localHeader, nameBuf, compressed);
        const centralHeader = Buffer.alloc(46);
        centralHeader.writeUInt32LE(0x02014b50, 0);
        centralHeader.writeUInt16LE(20, 4);
        centralHeader.writeUInt16LE(20, 6);
        centralHeader.writeUInt16LE(0x0800, 8);
        centralHeader.writeUInt16LE(8, 10);
        centralHeader.writeUInt16LE(0, 12);
        centralHeader.writeUInt16LE(0x5421, 14);
        centralHeader.writeUInt32LE(crc, 16);
        centralHeader.writeUInt32LE(compressed.length, 20);
        centralHeader.writeUInt32LE(uncompressed.length, 24);
        centralHeader.writeUInt16LE(nameBuf.length, 28);
        centralHeader.writeUInt16LE(0, 30);
        centralHeader.writeUInt16LE(0, 32);
        centralHeader.writeUInt16LE(0, 34);
        centralHeader.writeUInt16LE(0, 36);
        centralHeader.writeUInt32LE(0, 38);
        centralHeader.writeUInt32LE(offset, 42);
        centralParts.push(centralHeader, nameBuf);
        offset += localHeader.length + nameBuf.length + compressed.length;
    }
    const centralDir = Buffer.concat(centralParts);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(entries.length, 8);
    eocd.writeUInt16LE(entries.length, 10);
    eocd.writeUInt32LE(centralDir.length, 12);
    eocd.writeUInt32LE(offset, 16);
    eocd.writeUInt16LE(0, 20);
    return Buffer.concat([...localParts, centralDir, eocd]);
}
export function buildXlsxReportBuffer(doc) {
    const sheets = doc.sheets.length > 0
        ? doc.sheets
        : [{ name: 'Report', columns: [{ key: 'info', header: 'Info', type: 'string' }], rows: [{ info: tr(doc.locale, 'noRecordsFound') }] }];
    const docWithSheets = { ...doc, sheets };
    const usedNames = new Set();
    const sheetNames = sheets.map((s) => sanitizeSheetName(s.name, usedNames));
    const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('\n  ')}
</Types>`;
    const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;
    const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${sheetNames.map((name, i) => `<sheet name="${xmlEscape(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('\n    ')}
  </sheets>
</workbook>`;
    const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('\n  ')}
  <Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;
    // styles:
    // 0: Normal text
    // 1: Header (Forest Green #173F33 fill, Ivory bold text)
    // 2: Title bold (#173F33 text, 13pt)
    // 3: INR currency ([$₹-4009]#,##,##0.00)
    // 4: Quantity 3-decimal (0.000)
    // 5: Number 2-decimal (0.00)
    // 6: Date (yyyy-mm-dd)
    // 7: Totals text (Sage #DDE9DC fill, bold)
    // 8: Totals INR currency (Sage fill, bold)
    // 9: Totals Quantity 3-dec (Sage fill, bold)
    // 10: Metadata label (bold #4B6358)
    // 11: Totals 2-decimal (Sage fill, bold)
    const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="5">
    <numFmt numFmtId="164" formatCode="[$₹-4009]#,##,##0.00;-[$₹-4009]#,##,##0.00"/>
    <numFmt numFmtId="165" formatCode="0.000"/>
    <numFmt numFmtId="166" formatCode="0.00"/>
    <numFmt numFmtId="167" formatCode="yyyy-mm-dd"/>
    <numFmt numFmtId="168" formatCode="#,##0"/>
  </numFmts>
  <fonts count="4">
    <font><sz val="10"/><name val="Segoe UI"/><color rgb="FF1C2C25"/></font>
    <font><b/><sz val="10"/><name val="Segoe UI"/><color rgb="FFF7F5EB"/></font>
    <font><b/><sz val="13"/><name val="Segoe UI"/><color rgb="FF173F33"/></font>
    <font><b/><sz val="10"/><name val="Segoe UI"/><color rgb="FF173F33"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF173F33"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFDDE9DC"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border><left/><right/><top style="thin"><color rgb="FF173F33"/></top><bottom style="double"><color rgb="FF173F33"/></bottom><diagonal/></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="12">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="167" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="164" fontId="3" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="3" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="166" fontId="3" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
  </cellXfs>
</styleSheet>`;
    const entries = [
        { name: '[Content_Types].xml', data: Buffer.from(contentTypesXml, 'utf8') },
        { name: '_rels/.rels', data: Buffer.from(rootRelsXml, 'utf8') },
        { name: 'xl/workbook.xml', data: Buffer.from(workbookXml, 'utf8') },
        { name: 'xl/_rels/workbook.xml.rels', data: Buffer.from(workbookRelsXml, 'utf8') },
        { name: 'xl/styles.xml', data: Buffer.from(stylesXml, 'utf8') },
    ];
    for (let i = 0; i < sheets.length; i++) {
        entries.push({
            name: `xl/worksheets/sheet${i + 1}.xml`,
            data: Buffer.from(buildWorksheetXml(docWithSheets, i), 'utf8'),
        });
    }
    return buildZipArchive(entries);
}
//# sourceMappingURL=ReportSpreadsheetExporter.js.map