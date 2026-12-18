import { ProcessMilkIntakeUseCase } from '../collections/MilkIntakeUseCases.js';
export declare class GetDeviceTelemetryUseCase {
    execute(deviceId: string, organizationId?: string): Promise<{
        deviceId: string;
        status: string;
        firmwareVersion: null;
        signalStrengthRssi: null;
        batteryLevel: null;
        lastHeartbeat: null;
        lastSuccessfulReadingAt: null;
        weighingScale: {
            connected: boolean;
            status: string;
        };
        milkAnalyzer: {
            connected: boolean;
            status: string;
        };
        thermalPrinter: {
            connected: boolean;
            status: string;
        };
        rfidReader: {
            connected: boolean;
            status: string;
        };
        esp32Bridge: {
            connected: boolean;
            status: string;
        };
        centerId?: undefined;
        deviceType?: undefined;
        deviceName?: undefined;
        networkMode?: undefined;
        pendingQueueCount?: undefined;
    } | {
        deviceId: any;
        centerId: any;
        deviceType: any;
        deviceName: any;
        status: any;
        firmwareVersion: any;
        signalStrengthRssi: number | null;
        batteryLevel: number | null;
        networkMode: any;
        pendingQueueCount: number;
        lastHeartbeat: any;
        lastSuccessfulReadingAt: any;
        weighingScale: any;
        milkAnalyzer: any;
        thermalPrinter: any;
        rfidReader: any;
        esp32Bridge: any;
    }>;
}
export declare class ProcessOfflineSyncBatchUseCase {
    private readonly milkIntakeUseCase;
    constructor(milkIntakeUseCase: ProcessMilkIntakeUseCase);
    execute(batch: {
        deviceId: string;
        operatorId: string;
        operatorName: string;
        organizationId: string;
        transactions: Array<{
            clientIntakeUuid: string;
            sessionCode?: string;
            customerId: string;
            organizationId?: string;
            dairyId?: string;
            milkCategory: 'COW' | 'BUFFALO';
            weightLiters: number;
            fatPercentage: number;
            snfPercentage: number;
            clrDensity?: number;
            identificationMethod: 'FACE_YUNET_SFACE' | 'RFID_TAG' | 'MANUAL_SEARCH';
            idempotencyKey?: string;
        }>;
    }): Promise<{
        syncedCount: number;
        failedCount: number;
        totalCount: number;
        total: number;
        succeeded: number;
        failed: number;
        items: {
            clientIntakeUuid: string;
            success: boolean;
            errorCode?: string;
            error?: string;
            transactionId?: string;
            receiptNumber?: string;
            isIdempotentReplay?: boolean;
        }[];
        details: {
            clientIntakeUuid: string;
            success: boolean;
            errorCode?: string;
            error?: string;
            transactionId?: string;
            receiptNumber?: string;
            isIdempotentReplay?: boolean;
        }[];
    }>;
}
//# sourceMappingURL=TelemetryAndSyncUseCases.d.ts.map