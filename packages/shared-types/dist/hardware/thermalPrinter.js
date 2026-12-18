/**
 * DDFarm Phase 9 (Gate 9.6) — Modular ESC/POS Thermal Receipt Printer Adapter
 *
 * CRITICAL INVARIANTS:
 * - Prints ONLY authoritative backend-committed receipt/collection data.
 * - Print failure or print retry MUST NEVER create a duplicate collection or payout transaction.
 * - Reprints carry an explicit REPRINT marker and the existing collectionId/receiptNumber.
 * - Devanagari (mr) and Kannada (kn) scripts are sent to thermal hardware ONLY when the printer's
 *   rendering/codepage capability is explicitly verified; otherwise safe ASCII receipt lines or
 *   OS PDF/Print fallback must be used so printers never emit garbled mojibake.
 */
function encodeUtf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') {
        return new TextEncoder().encode(str);
    }
    const bytes = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) {
        bytes[i] = str.charCodeAt(i) & 0xff;
    }
    return bytes;
}
function stripNonAsciiSafe(str) {
    // Replace non-printable/non-ASCII script chars with safe '?' only after checking capability.
    return str.replace(/[^\x20-\x7E]/g, ' ').replace(/\s{2,}/g, ' ').trim();
}
function formatAmountInrAscii(amount) {
    return `Rs.${amount.toFixed(2)}`;
}
function padRow(left, right, width) {
    const cleanLeft = left.slice(0, Math.max(1, width - right.length - 1));
    const spaces = Math.max(1, width - cleanLeft.length - right.length);
    return `${cleanLeft}${' '.repeat(spaces)}${right}`;
}
function supportsScriptForLocale(capability, locale) {
    if (locale === 'en')
        return true;
    if (capability === 'VERIFIED_UTF8_MULTILINGUAL')
        return true;
    if (locale === 'mr' && capability === 'VERIFIED_DEVANAGARI_RASTER')
        return true;
    if (locale === 'kn' && capability === 'VERIFIED_KANNADA_RASTER')
        return true;
    return false;
}
export function buildEscPosCollectionReceipt(receipt, profile, options = {}) {
    if (!receipt.collectionId?.trim() || !receipt.receiptNumber?.trim()) {
        throw new Error('Cannot print collection receipt without committed backend collectionId and receiptNumber.');
    }
    const requestedLocale = receipt.locale ?? 'en';
    const scriptSupported = supportsScriptForLocale(profile.unicodeCapability, requestedLocale);
    const usedAsciiFallback = requestedLocale !== 'en' && !scriptSupported;
    const effectiveLocale = usedAsciiFallback ? 'en' : requestedLocale;
    const warning = usedAsciiFallback
        ? `Printer "${profile.displayName}" does not verify ${requestedLocale.toUpperCase()} raster/codepage output; used safe ASCII thermal receipt fallback. Use PDF export for localized ${requestedLocale.toUpperCase()} script.`
        : null;
    const colWidth = profile.paperWidthMm >= 80 ? 48 : 32;
    const divider = '-'.repeat(colWidth);
    const isReprint = Boolean(options.isReprint);
    const safeText = (text) => scriptSupported ? text : stripNonAsciiSafe(text) || 'N/A';
    const qtyUnitLabel = receipt.measurementUnit === 'KG' ? 'KG' : 'LITERS';
    const labels = effectiveLocale === 'mr'
        ? {
            header: 'दूध संकलन पावती',
            reprint: '*** दुय्यम प्रत (REPRINT) ***',
            receiptNo: 'पावती क्र.',
            farmer: 'शेतकरी',
            milk: 'दूध / सत्र',
            qty: 'प्रमाण',
            fatSnf: 'FAT / SNF',
            clrWater: 'CLR / पाणी',
            rate: 'दर',
            total: 'एकूण रक्कम',
            footer: 'DDFarm सत्यापित पावती',
        }
        : effectiveLocale === 'kn'
            ? {
                header: 'ಹಾಲು ಸಂಗ್ರಹ ರಶೀದಿ',
                reprint: '*** ಮರುಮುದ್ರಣ (REPRINT) ***',
                receiptNo: 'ರಶೀದಿ ಸಂಖ್ಯೆ',
                farmer: 'ರೈತರು',
                milk: 'ಹಾಲು / ಪಾಳಿ',
                qty: 'ಪ್ರಮಾಣ',
                fatSnf: 'FAT / SNF',
                clrWater: 'CLR / ನೀರು',
                rate: 'ದರ',
                total: 'ಒಟ್ಟು ಮೊತ್ತ',
                footer: 'DDFarm ದೃಢೀಕೃತ ರಶೀದಿ',
            }
            : {
                header: 'MILK COLLECTION RECEIPT',
                reprint: '*** REPRINT COPY ***',
                receiptNo: 'Receipt',
                farmer: 'Farmer',
                milk: 'Milk / Shift',
                qty: 'Quantity',
                fatSnf: 'FAT / SNF',
                clrWater: 'CLR / Water',
                rate: 'Rate/Unit',
                total: 'TOTAL PAYABLE',
                footer: 'DDFarm Verified Receipt',
            };
    const snfPart = receipt.snfPercentage !== null && receipt.snfPercentage !== undefined
        ? `${receipt.snfPercentage.toFixed(2)}%`
        : 'N/A';
    const clrPart = receipt.degreeClr !== null && receipt.degreeClr !== undefined
        ? `${receipt.degreeClr.toFixed(1)}`
        : 'N/A';
    const waterPart = receipt.addedWaterPercentage !== null && receipt.addedWaterPercentage !== undefined
        ? `${receipt.addedWaterPercentage.toFixed(1)}%`
        : 'N/A';
    const bodyLines = [
        safeText(receipt.dairyName),
        safeText(receipt.centerName),
        labels.header,
        ...(isReprint ? [labels.reprint] : []),
        divider,
        padRow(labels.receiptNo, safeText(receipt.receiptNumber), colWidth),
        ...(receipt.transactionCode
            ? [padRow('Txn Code', safeText(receipt.transactionCode), colWidth)]
            : []),
        padRow('Date', receipt.collectedAtIso.slice(0, 19).replace('T', ' '), colWidth),
        padRow(labels.farmer, safeText(`${receipt.farmerCode} ${receipt.farmerName}`), colWidth),
        padRow(labels.milk, `${receipt.milkType} / ${receipt.shift}`, colWidth),
        padRow(labels.qty, `${receipt.quantity.toFixed(2)} ${qtyUnitLabel}`, colWidth),
        padRow(labels.fatSnf, `${receipt.fatPercentage.toFixed(2)}% / ${snfPart}`, colWidth),
        padRow(labels.clrWater, `${clrPart} / ${waterPart}`, colWidth),
        padRow(labels.rate, formatAmountInrAscii(receipt.ratePerUnit), colWidth),
        divider,
        padRow(labels.total, formatAmountInrAscii(receipt.totalAmount), colWidth),
        divider,
        labels.footer,
        `Ref: ${receipt.collectionId.slice(0, 18)}`,
    ];
    const chunks = [];
    // ESC @ (Initialize printer)
    chunks.push(Uint8Array.from([0x1b, 0x40]));
    // Align center for top 4 header lines: ESC a 1
    chunks.push(Uint8Array.from([0x1b, 0x61, 0x01]));
    const headerCount = isReprint ? 4 : 3;
    for (let i = 0; i < headerCount && i < bodyLines.length; i++) {
        chunks.push(encodeUtf8Bytes(`${bodyLines[i]}\n`));
    }
    // Align left: ESC a 0
    chunks.push(Uint8Array.from([0x1b, 0x61, 0x00]));
    for (let i = headerCount; i < bodyLines.length; i++) {
        chunks.push(encodeUtf8Bytes(`${bodyLines[i]}\n`));
    }
    // Feed 3 lines before finish/cut
    chunks.push(Uint8Array.from([0x1b, 0x64, 0x03]));
    let usedCutCommand = false;
    if (profile.supportsCutter) {
        // GS V 66 0 (Partial cut if hardware supports cutter)
        chunks.push(Uint8Array.from([0x1d, 0x56, 0x42, 0x00]));
        usedCutCommand = true;
    }
    const totalLen = chunks.reduce((acc, item) => acc + item.length, 0);
    const combined = new Uint8Array(totalLen);
    let offset = 0;
    for (const part of chunks) {
        combined.set(part, offset);
        offset += part.length;
    }
    const hexParts = [];
    for (let i = 0; i < Math.min(combined.length, 96); i++) {
        hexParts.push((combined[i] ?? 0).toString(16).toUpperCase().padStart(2, '0'));
    }
    return {
        collectionId: receipt.collectionId,
        receiptNumber: receipt.receiptNumber,
        bytes: combined,
        hexPreview: hexParts.join(' '),
        textPreview: bodyLines.join('\n'),
        renderedLocale: effectiveLocale,
        usedAsciiFallback,
        usedCutCommand,
        isReprint,
        warning,
    };
}
export class EscPosThermalPrinterAdapter {
    connectionState = 'DISCONNECTED';
    activeProfile = null;
    lastError = null;
    attemptCountsByCollectionId = new Map();
    successfulReceipts = new Set();
    transport;
    constructor(transport = null) {
        this.transport = transport;
    }
    getStatus() {
        return {
            connectionState: this.connectionState,
            activeProfile: this.activeProfile,
            lastError: this.lastError,
            verifiedOnPhysicalHardware: false,
        };
    }
    async discoverPrinters(timeoutMs) {
        if (!this.transport) {
            return [];
        }
        this.connectionState = 'DISCOVERING';
        try {
            const devices = await this.transport.discover(timeoutMs);
            this.connectionState = this.activeProfile ? 'CONNECTED' : 'DISCONNECTED';
            return devices;
        }
        catch (err) {
            this.connectionState = 'ERROR';
            this.lastError = err instanceof Error ? err.message : 'Printer discovery failed.';
            throw err;
        }
    }
    async pairAndConnect(profile) {
        if (!this.transport) {
            this.connectionState = 'ERROR';
            this.lastError = 'No physical Bluetooth/USB ESC/POS printer transport is installed.';
            throw new Error(this.lastError);
        }
        if (this.transport.pair) {
            this.connectionState = 'PAIRING';
            const paired = await this.transport.pair(profile.printerId);
            if (!paired) {
                this.connectionState = 'ERROR';
                this.lastError = `Pairing rejected for printer ${profile.displayName}.`;
                throw new Error(this.lastError);
            }
        }
        await this.transport.connect(profile.printerId);
        this.activeProfile = profile;
        this.connectionState = 'CONNECTED';
        this.lastError = null;
    }
    async disconnect() {
        if (this.transport && this.activeProfile) {
            await this.transport.disconnect(this.activeProfile.printerId);
        }
        this.activeProfile = null;
        this.connectionState = 'DISCONNECTED';
    }
    /**
     * Prints or safely reprints an already-committed backend receipt.
     * Never issues or mutates any collection/financial transaction.
     */
    async printCommittedReceipt(receipt) {
        const key = receipt.collectionId;
        const prevAttempts = this.attemptCountsByCollectionId.get(key) ?? 0;
        const attemptNumber = prevAttempts + 1;
        this.attemptCountsByCollectionId.set(key, attemptNumber);
        const isReprint = this.successfulReceipts.has(key);
        if (!receipt.collectionId?.trim() || !receipt.receiptNumber?.trim()) {
            return {
                success: false,
                status: 'INVALID_RECEIPT',
                collectionId: receipt.collectionId ?? '',
                receiptNumber: receipt.receiptNumber ?? '',
                attemptNumber,
                isReprint,
                usedAsciiFallback: false,
                warning: null,
                errorDetail: 'Receipt requires committed collectionId and receiptNumber.',
                verifiedOnPhysicalHardware: false,
            };
        }
        if (!this.transport || !this.activeProfile || this.connectionState === 'DISCONNECTED') {
            return {
                success: false,
                status: 'PRINTER_DISCONNECTED',
                collectionId: receipt.collectionId,
                receiptNumber: receipt.receiptNumber,
                attemptNumber,
                isReprint,
                usedAsciiFallback: false,
                warning: null,
                errorDetail: 'Thermal printer is not connected.',
                verifiedOnPhysicalHardware: false,
            };
        }
        const built = buildEscPosCollectionReceipt(receipt, this.activeProfile, {
            isReprint,
        });
        if (this.transport.queryStatus) {
            const hwStatus = await this.transport.queryStatus(this.activeProfile.printerId);
            if (hwStatus.paperOut) {
                this.connectionState = 'PAPER_OUT';
                this.lastError = hwStatus.error ?? 'Printer paper out';
                return {
                    success: false,
                    status: 'PAPER_OUT',
                    collectionId: receipt.collectionId,
                    receiptNumber: receipt.receiptNumber,
                    attemptNumber,
                    isReprint,
                    usedAsciiFallback: built.usedAsciiFallback,
                    warning: built.warning,
                    errorDetail: this.lastError,
                    verifiedOnPhysicalHardware: false,
                };
            }
            if (!hwStatus.online) {
                this.connectionState = 'ERROR';
                this.lastError = hwStatus.error ?? 'Printer offline';
                return {
                    success: false,
                    status: 'PRINTER_DISCONNECTED',
                    collectionId: receipt.collectionId,
                    receiptNumber: receipt.receiptNumber,
                    attemptNumber,
                    isReprint,
                    usedAsciiFallback: built.usedAsciiFallback,
                    warning: built.warning,
                    errorDetail: this.lastError,
                    verifiedOnPhysicalHardware: false,
                };
            }
        }
        this.connectionState = 'PRINTING';
        try {
            await this.transport.writeBytes(this.activeProfile.printerId, built.bytes);
            this.connectionState = 'CONNECTED';
            this.lastError = null;
            this.successfulReceipts.add(key);
            return {
                success: true,
                status: 'PRINTED',
                collectionId: receipt.collectionId,
                receiptNumber: receipt.receiptNumber,
                attemptNumber,
                isReprint,
                usedAsciiFallback: built.usedAsciiFallback,
                warning: built.warning,
                errorDetail: null,
                verifiedOnPhysicalHardware: false,
            };
        }
        catch (err) {
            this.connectionState = 'ERROR';
            this.lastError = err instanceof Error ? err.message : 'ESC/POS write failure';
            return {
                success: false,
                status: 'TRANSPORT_ERROR',
                collectionId: receipt.collectionId,
                receiptNumber: receipt.receiptNumber,
                attemptNumber,
                isReprint,
                usedAsciiFallback: built.usedAsciiFallback,
                warning: built.warning,
                errorDetail: this.lastError,
                verifiedOnPhysicalHardware: false,
            };
        }
    }
}
//# sourceMappingURL=thermalPrinter.js.map