import { ProcessMilkIntakeUseCase } from '../collections/MilkIntakeUseCases.js';
export declare class GetDeviceTelemetryUseCase {
    execute(deviceId: string, organizationId?: string): Promise<{
        deviceId: string;
        status: string;
        lastHeartbeat: null;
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
        deviceType?: undefined;
    } | {
        deviceId: any;
        deviceType: any;
        status: any;
        lastHeartbeat: any;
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