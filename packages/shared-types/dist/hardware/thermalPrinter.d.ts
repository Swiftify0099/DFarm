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
export type ThermalPaperWidthMm = 58 | 80;
export type PrinterConnectionState = 'DISCONNECTED' | 'DISCOVERING' | 'PAIRING' | 'CONNECTED' | 'PRINTING' | 'PAPER_OUT' | 'ERROR';
export type PrinterUnicodeCapability = 'ASCII_ONLY' | 'VERIFIED_DEVANAGARI_RASTER' | 'VERIFIED_KANNADA_RASTER' | 'VERIFIED_UTF8_MULTILINGUAL';
export interface ThermalPrinterProfile {
    printerId: string;
    displayName: string;
    paperWidthMm: ThermalPaperWidthMm;
    supportsCutter: boolean;
    unicodeCapability: PrinterUnicodeCapability;
    verifiedOnPhysicalPrinter: boolean;
}
export interface AuthoritativeCollectionReceiptPayload {
    collectionId: string;
    receiptNumber: string;
    transactionCode?: string | null;
    dairyName: string;
    centerName: string;
    farmerName: string;
    farmerCode: string;
    milkType: 'COW' | 'BUFFALO' | 'MIXED' | string;
    shift: 'MORNING' | 'EVENING' | string;
    quantity: number;
    measurementUnit: 'KG' | 'LITERS';
    fatPercentage: number;
    snfPercentage: number | null;
    degreeClr: number | null;
    addedWaterPercentage?: number | null;
    ratePerUnit: number;
    totalAmount: number;
    identificationMethod?: string | null;
    collectedAtIso: string;
    locale?: 'en' | 'mr' | 'kn';
}
export interface DiscoveredPrinterDevice {
    printerId: string;
    name: string;
    transport: 'BLUETOOTH_SPP' | 'BLE' | 'USB_OTG' | 'MOCK_PRINTER';
    paperWidthMm: ThermalPaperWidthMm;
    supportsCutter: boolean;
    unicodeCapability: PrinterUnicodeCapability;
}
export interface ThermalPrinterTransport {
    discover(timeoutMs?: number): Promise<DiscoveredPrinterDevice[]>;
    pair?(printerId: string): Promise<boolean>;
    connect(printerId: string): Promise<void>;
    disconnect(printerId: string): Promise<void>;
    writeBytes(printerId: string, bytes: Uint8Array): Promise<void>;
    queryStatus?(printerId: string): Promise<{
        online: boolean;
        paperOut?: boolean;
        error?: string;
    }>;
}
export interface BuiltEscPosReceipt {
    collectionId: string;
    receiptNumber: string;
    bytes: Uint8Array;
    hexPreview: string;
    textPreview: string;
    renderedLocale: 'en' | 'mr' | 'kn';
    usedAsciiFallback: boolean;
    usedCutCommand: boolean;
    isReprint: boolean;
    warning: string | null;
}
export interface PrintExecutionResult {
    success: boolean;
    status: 'PRINTED' | 'PAPER_OUT' | 'PRINTER_DISCONNECTED' | 'INVALID_RECEIPT' | 'TRANSPORT_ERROR';
    collectionId: string;
    receiptNumber: string;
    attemptNumber: number;
    isReprint: boolean;
    usedAsciiFallback: boolean;
    warning: string | null;
    errorDetail: string | null;
    verifiedOnPhysicalHardware: false;
}
export declare function buildEscPosCollectionReceipt(receipt: AuthoritativeCollectionReceiptPayload, profile: ThermalPrinterProfile, options?: {
    isReprint?: boolean;
}): BuiltEscPosReceipt;
export declare class EscPosThermalPrinterAdapter {
    private connectionState;
    private activeProfile;
    private lastError;
    private readonly attemptCountsByCollectionId;
    private readonly successfulReceipts;
    private readonly transport;
    constructor(transport?: ThermalPrinterTransport | null);
    getStatus(): {
        connectionState: PrinterConnectionState;
        activeProfile: ThermalPrinterProfile | null;
        lastError: string | null;
        verifiedOnPhysicalHardware: false;
    };
    discoverPrinters(timeoutMs?: number): Promise<DiscoveredPrinterDevice[]>;
    pairAndConnect(profile: ThermalPrinterProfile): Promise<void>;
    disconnect(): Promise<void>;
    /**
     * Prints or safely reprints an already-committed backend receipt.
     * Never issues or mutates any collection/financial transaction.
     */
    printCommittedReceipt(receipt: AuthoritativeCollectionReceiptPayload): Promise<PrintExecutionResult>;
}
//# sourceMappingURL=thermalPrinter.d.ts.map