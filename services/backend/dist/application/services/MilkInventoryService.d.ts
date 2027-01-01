import type pg from 'pg';
export interface MilkInventoryActor {
    userId: string;
    role?: string | null;
    actorType?: string | null;
    centerId?: string | null;
    centerIds?: string[];
}
export interface MilkTankDTO {
    id: string;
    organizationId: string;
    centerId: string;
    centerName?: string | null;
    tankCode: string;
    tankName: string;
    tankType: string;
    milkCategory: string;
    measurementUnit: 'LITERS' | 'KG';
    capacityQuantity: number;
    currentQuantity: number;
    heldQuantity: number;
    availableQuantity: number;
    weightedAvgCostPerUnit: number;
    isActive: boolean;
    createdAt: string;
    updatedAt: string;
}
export interface MilkBatchDTO {
    id: string;
    organizationId: string;
    centerId: string;
    tankId: string;
    tankCode?: string | null;
    tankName?: string | null;
    batchCode: string;
    milkCategory: string;
    measurementUnit: 'LITERS' | 'KG';
    businessDate: string;
    shiftType: string;
    sourceCollectionId?: string | null;
    initialQuantity: number;
    availableQuantity: number;
    heldQuantity: number;
    usableQuantity: number;
    rejectedQuantity: number;
    dispatchedQuantity: number;
    wastageQuantity: number;
    unitCost: number;
    costBasisKnown: boolean;
    qualityStatus: string;
    avgFatPercentage?: number | null;
    avgSnfPercentage?: number | null;
    temperatureCelsius?: number | null;
    notes?: string | null;
    createdAt: string;
    updatedAt: string;
}
export interface MilkMovementDTO {
    id: string;
    organizationId: string;
    centerId: string;
    tankId: string;
    tankCode?: string | null;
    tankName?: string | null;
    batchId?: string | null;
    batchCode?: string | null;
    counterpartyTankId?: string | null;
    movementType: string;
    direction: string;
    quantity: number;
    measurementUnit: 'LITERS' | 'KG';
    balanceAfter: number;
    unitCost: number;
    totalCostValue: number;
    costBasisKnown: boolean;
    sourceEntityType?: string | null;
    sourceEntityId?: string | null;
    physicalObservedQuantity?: number | null;
    bookQuantityBefore?: number | null;
    varianceQuantity?: number | null;
    isReversed: boolean;
    reversedByMovementId?: string | null;
    reversalOfMovementId?: string | null;
    reason?: string | null;
    idempotencyKey: string;
    createdBy?: string | null;
    occurredAt: string;
}
export declare class MilkInventoryService {
    createTank(organizationId: string, actor: MilkInventoryActor, input: {
        centerId: string;
        tankCode: string;
        tankName: string;
        tankType?: string;
        milkCategory?: string;
        measurementUnit?: string;
        capacityQuantity: number;
    }): Promise<MilkTankDTO>;
    listTanks(organizationId: string, filters?: {
        centerId?: string;
        allowedCenterIds?: string[];
        unit?: string;
        includeInactive?: boolean;
    }): Promise<MilkTankDTO[]>;
    /**
     * Receives milk from verified milk_collections into a tank + creates an auditable milk_batch.
     * Uses row locks on milk_collections and milk_collection_batch_allocations to prevent double-receipt.
     */
    receiveFromCollections(organizationId: string, actor: MilkInventoryActor, input: {
        idempotencyKey: string;
        tankId: string;
        collectionIds?: string[];
        businessDate?: string;
        shiftType?: 'MORNING' | 'EVENING' | 'GENERAL';
        milkCategory?: 'COW' | 'BUFFALO' | 'MIXED';
        temperatureCelsius?: number | null;
        notes?: string | null;
    }): Promise<{
        batch: MilkBatchDTO;
        movement: MilkMovementDTO;
        tank: MilkTankDTO;
        allocatedCount: number;
        isReplay: boolean;
    }>;
    /**
     * Atomically consumes stock from a tank (and optionally specific batch) inside an existing sale/dispatch tx.
     */
    consumeMilkStockInTx(tx: pg.PoolClient, params: {
        organizationId: string;
        centerId: string;
        tankId: string;
        batchId?: string | null;
        quantity: number;
        expectedUnit?: 'LITERS' | 'KG';
        movementType: 'RETAIL_SALE_OUT' | 'BULK_DISPATCH_OUT';
        sourceEntityType: 'RETAIL_SALE' | 'BULK_DISPATCH';
        sourceEntityId: string;
        idempotencyKey: string;
        actorId: string;
        reason?: string;
    }): Promise<{
        movement: MilkMovementDTO;
        tankId: string;
        batchId: string | null;
    }>;
    transferBetweenTanks(organizationId: string, actor: MilkInventoryActor, input: {
        idempotencyKey: string;
        sourceTankId: string;
        destinationTankId: string;
        sourceBatchId?: string | null;
        quantity: number;
        reason?: string;
    }): Promise<{
        outMovement: MilkMovementDTO;
        inMovement: MilkMovementDTO;
        destinationBatch: MilkBatchDTO;
        isReplay: boolean;
    }>;
    recordWastageOrQualityAction(organizationId: string, actor: MilkInventoryActor, input: {
        idempotencyKey: string;
        tankId: string;
        batchId?: string | null;
        actionType: 'WASTAGE_LOSS' | 'QUALITY_HOLD' | 'QUALITY_RELEASE' | 'QUALITY_REJECT';
        quantity: number;
        reason: string;
    }): Promise<{
        movement: MilkMovementDTO;
        tank: MilkTankDTO;
        isReplay: boolean;
    }>;
    recordPhysicalVerification(organizationId: string, actor: MilkInventoryActor, input: {
        idempotencyKey: string;
        tankId: string;
        physicalObservedQuantity: number;
        reason: string;
    }): Promise<{
        movement: MilkMovementDTO;
        tank: MilkTankDTO;
        varianceQuantity: number;
        isReplay: boolean;
    }>;
    reverseMovementInTx(tx: pg.PoolClient, organizationId: string, actor: MilkInventoryActor, input: {
        movementId: string;
        reason: string;
        idempotencyKey?: string;
    }): Promise<{
        reversalMovement: MilkMovementDTO;
        tank: MilkTankDTO;
        isReplay: boolean;
    }>;
    reverseMovement(organizationId: string, actor: MilkInventoryActor, input: {
        movementId: string;
        reason: string;
        idempotencyKey?: string;
    }): Promise<{
        reversalMovement: MilkMovementDTO;
        tank: MilkTankDTO;
    }>;
    listBatches(organizationId: string, filters?: {
        tankId?: string;
        centerId?: string;
        allowedCenterIds?: string[];
        qualityStatus?: string;
        limit?: number;
    }): Promise<MilkBatchDTO[]>;
    listMovements(organizationId: string, filters?: {
        tankId?: string;
        centerId?: string;
        allowedCenterIds?: string[];
        movementType?: string;
        limit?: number;
    }): Promise<MilkMovementDTO[]>;
    getReconciliationSummary(organizationId: string, centerId?: string, allowedCenterIds?: string[]): Promise<{
        tanks: {
            totalInflow: number;
            totalOutflow: number;
            ledgerExpectedBalance: number;
            batchExpectedBalance: number;
            tankBatchDiscrepancy: number;
            isBatchReconciled: boolean;
            totalWastageQuantity: number;
            totalWastageCost: number;
            isReconciled: boolean;
            discrepancyQuantity: number;
            id: string;
            organizationId: string;
            centerId: string;
            centerName?: string | null;
            tankCode: string;
            tankName: string;
            tankType: string;
            milkCategory: string;
            measurementUnit: "LITERS" | "KG";
            capacityQuantity: number;
            currentQuantity: number;
            heldQuantity: number;
            availableQuantity: number;
            weightedAvgCostPerUnit: number;
            isActive: boolean;
            createdAt: string;
            updatedAt: string;
        }[];
        allReconciled: boolean;
        allBatchesReconciled: boolean;
    }>;
}
export declare const milkInventoryService: MilkInventoryService;
//# sourceMappingURL=MilkInventoryService.d.ts.map