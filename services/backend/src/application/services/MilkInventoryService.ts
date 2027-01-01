import crypto from 'node:crypto';
import type pg from 'pg';
import {
  DEFAULT_DAIRY_TIMEZONE,
  formatDateInTimeZone,
  roundHalfUp,
  toScaledInt,
} from '@dfarm/shared-types';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../shared/errors/app-error.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VALID_UNITS = new Set(['LITERS', 'KG']);
const VALID_CATEGORIES = new Set(['COW', 'BUFFALO', 'MIXED']);
const VALID_TANK_TYPES = new Set(['CHILLER_VAT', 'BULK_COOLER', 'SILO', 'CAN_STORAGE', 'TANKER']);
const PLATFORM_PROHIBITED_ROLES = new Set(['SUPER_ADMIN', 'PLATFORM_OPERATOR']);
const DAIRY_WIDE_ROLES = new Set(['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'ACCOUNTANT', 'INVENTORY_MANAGER']);

async function resolveDairyTimezoneInTx(tx: Pick<pg.PoolClient, 'query'>, organizationId: string): Promise<string> {
  try {
    const res = await tx.query(`SELECT timezone FROM organizations WHERE id = $1 LIMIT 1;`, [organizationId]);
    const tz = String(res.rows[0]?.timezone || '').trim();
    return tz || DEFAULT_DAIRY_TIMEZONE;
  } catch {
    return DEFAULT_DAIRY_TIMEZONE;
  }
}

function appendInventoryCenterFilter(
  columnExpr: string,
  centerId: string | undefined,
  allowedCenterIds: string[] | undefined,
  params: any[],
  where: string[]
): void {
  if (centerId) {
    assertUuid(centerId, 'centerId');
    if (allowedCenterIds && allowedCenterIds.length > 0 && !allowedCenterIds.includes(centerId)) {
      throw new ForbiddenError('Unauthorized access to requested collection center.', 'CROSS_CENTER_ACCESS_DENIED');
    }
    params.push(centerId);
    where.push(`${columnExpr} = $${params.length}`);
  } else if (allowedCenterIds && allowedCenterIds.length > 0) {
    const unique = Array.from(new Set(allowedCenterIds.filter(Boolean)));
    const ph = unique.map((id) => {
      assertUuid(id, 'centerId');
      params.push(id);
      return `$${params.length}`;
    });
    where.push(`${columnExpr} IN (${ph.join(', ')})`);
  }
}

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

function toMilli(val: number | string | null | undefined): bigint {
  return toScaledInt(Number(val ?? 0), 3);
}

function fromMilli(scaled: bigint): number {
  const neg = scaled < 0n;
  const abs = neg ? -scaled : scaled;
  const whole = abs / 1000n;
  const frac = (abs % 1000n).toString().padStart(3, '0');
  return Number(`${neg ? '-' : ''}${whole}.${frac}`);
}

function assertUuid(val: string, field: string): string {
  if (!val || !UUID_RE.test(val)) {
    throw new BadRequestError(`Invalid UUID for ${field}.`, 'INVALID_INVENTORY_INPUT');
  }
  return val;
}

function assertValidUnit(unit: string | undefined | null): 'LITERS' | 'KG' {
  const norm = String(unit || '').trim().toUpperCase();
  const mapped = norm === 'L' || norm === 'LTR' || norm === 'LITRE' ? 'LITERS' : norm;
  if (!VALID_UNITS.has(mapped)) {
    throw new BadRequestError(`Unsupported milk measurement unit '${unit}'. Must be LITERS or KG.`, 'INVALID_MEASUREMENT_UNIT');
  }
  return mapped as 'LITERS' | 'KG';
}

function assertValidActor(actor: MilkInventoryActor) {
  const role = String(actor.role || '').toUpperCase();
  if (PLATFORM_PROHIBITED_ROLES.has(role) || String(actor.actorType || '').toUpperCase() === 'CUSTOMER') {
    throw new ForbiddenError('Actor role is prohibited from modifying dairy milk inventory.', 'FORBIDDEN');
  }
  if (!actor.userId || !UUID_RE.test(actor.userId)) {
    throw new ForbiddenError('Valid authenticated staff actor required.', 'FORBIDDEN');
  }
}

async function assertCenterInOrgAndAuthorized(
  tx: pg.PoolClient,
  organizationId: string,
  centerId: string,
  actor: MilkInventoryActor
): Promise<void> {
  assertUuid(centerId, 'centerId');
  const res = await tx.query(
    `SELECT id FROM dairy_centers WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
    [centerId, organizationId]
  );
  if (res.rows.length === 0) {
    throw new NotFoundError(`Dairy center '${centerId}' not found in organization.`, 'CENTER_NOT_FOUND');
  }
  const role = String(actor.role || '').toUpperCase();
  if (!DAIRY_WIDE_ROLES.has(role) && Array.isArray(actor.centerIds) && actor.centerIds.length > 0) {
    if (!actor.centerIds.includes(centerId)) {
      throw new ForbiddenError('Actor does not have access to this dairy center.', 'CENTER_ACCESS_DENIED');
    }
  }
}

function mapTankRow(r: any): MilkTankDTO {
  const current = roundHalfUp(Number(r.current_quantity || 0), 3);
  const held = roundHalfUp(Number(r.held_quantity || 0), 3);
  return {
    id: r.id,
    organizationId: r.organization_id,
    centerId: r.center_id,
    centerName: r.center_name ?? null,
    tankCode: r.tank_code,
    tankName: r.tank_name,
    tankType: r.tank_type,
    milkCategory: r.milk_category,
    measurementUnit: r.measurement_unit,
    capacityQuantity: roundHalfUp(Number(r.capacity_quantity || 0), 3),
    currentQuantity: current,
    heldQuantity: held,
    availableQuantity: roundHalfUp(Math.max(0, current - held), 3),
    weightedAvgCostPerUnit: roundHalfUp(Number(r.weighted_avg_cost_per_unit || 0), 4),
    isActive: Boolean(r.is_active),
    createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
    updatedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : String(r.updated_at),
  };
}

function mapBatchRow(r: any): MilkBatchDTO {
  const avail = roundHalfUp(Number(r.available_quantity || 0), 3);
  const held = roundHalfUp(Number(r.held_quantity || 0), 3);
  return {
    id: r.id,
    organizationId: r.organization_id,
    centerId: r.center_id,
    tankId: r.tank_id,
    tankCode: r.tank_code ?? null,
    tankName: r.tank_name ?? null,
    batchCode: r.batch_code,
    milkCategory: r.milk_category,
    measurementUnit: r.measurement_unit,
    businessDate: r.business_date instanceof Date ? r.business_date.toISOString().slice(0, 10) : String(r.business_date).slice(0, 10),
    shiftType: r.shift_type,
    sourceCollectionId: r.source_collection_id ?? null,
    initialQuantity: roundHalfUp(Number(r.initial_quantity || 0), 3),
    availableQuantity: avail,
    heldQuantity: held,
    usableQuantity: roundHalfUp(Math.max(0, avail - held), 3),
    rejectedQuantity: roundHalfUp(Number(r.rejected_quantity || 0), 3),
    dispatchedQuantity: roundHalfUp(Number(r.dispatched_quantity || 0), 3),
    wastageQuantity: roundHalfUp(Number(r.wastage_quantity || 0), 3),
    unitCost: roundHalfUp(Number(r.unit_cost || 0), 4),
    costBasisKnown: Boolean(r.cost_basis_known),
    qualityStatus: r.quality_status,
    avgFatPercentage: r.avg_fat_percentage != null ? Number(r.avg_fat_percentage) : null,
    avgSnfPercentage: r.avg_snf_percentage != null ? Number(r.avg_snf_percentage) : null,
    temperatureCelsius: r.temperature_celsius != null ? Number(r.temperature_celsius) : null,
    notes: r.notes ?? null,
    createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
    updatedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : String(r.updated_at),
  };
}

function mapMovementRow(r: any): MilkMovementDTO {
  return {
    id: r.id,
    organizationId: r.organization_id,
    centerId: r.center_id,
    tankId: r.tank_id,
    tankCode: r.tank_code ?? null,
    tankName: r.tank_name ?? null,
    batchId: r.batch_id ?? null,
    batchCode: r.batch_code ?? null,
    counterpartyTankId: r.counterparty_tank_id ?? null,
    movementType: r.movement_type,
    direction: r.direction,
    quantity: roundHalfUp(Number(r.quantity || 0), 3),
    measurementUnit: r.measurement_unit,
    balanceAfter: roundHalfUp(Number(r.balance_after || 0), 3),
    unitCost: roundHalfUp(Number(r.unit_cost || 0), 4),
    totalCostValue: roundHalfUp(Number(r.total_cost_value || 0), 2),
    costBasisKnown: Boolean(r.cost_basis_known),
    sourceEntityType: r.source_entity_type ?? null,
    sourceEntityId: r.source_entity_id ?? null,
    physicalObservedQuantity: r.physical_observed_quantity != null ? roundHalfUp(Number(r.physical_observed_quantity), 3) : null,
    bookQuantityBefore: r.book_quantity_before != null ? roundHalfUp(Number(r.book_quantity_before), 3) : null,
    varianceQuantity: r.variance_quantity != null ? roundHalfUp(Number(r.variance_quantity), 3) : null,
    isReversed: Boolean(r.is_reversed),
    reversedByMovementId: r.reversed_by_movement_id ?? null,
    reversalOfMovementId: r.reversal_of_movement_id ?? null,
    reason: r.reason ?? null,
    idempotencyKey: r.idempotency_key,
    createdBy: r.created_by ?? null,
    occurredAt: r.occurred_at instanceof Date ? r.occurred_at.toISOString() : String(r.occurred_at),
  };
}

export class MilkInventoryService {
  public async createTank(
    organizationId: string,
    actor: MilkInventoryActor,
    input: {
      centerId: string;
      tankCode: string;
      tankName: string;
      tankType?: string;
      milkCategory?: string;
      measurementUnit?: string;
      capacityQuantity: number;
    }
  ): Promise<MilkTankDTO> {
    assertValidActor(actor);
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const tankCode = String(input.tankCode || '').trim().toUpperCase();
    const tankName = String(input.tankName || '').trim();
    if (tankCode.length < 2 || tankName.length < 2) {
      throw new BadRequestError('Valid tankCode and tankName are required.', 'INVALID_INVENTORY_INPUT');
    }
    const tankType = String(input.tankType || 'CHILLER_VAT').trim().toUpperCase();
    if (!VALID_TANK_TYPES.has(tankType)) {
      throw new BadRequestError(`Invalid tankType '${tankType}'.`, 'INVALID_INVENTORY_INPUT');
    }
    const milkCategory = String(input.milkCategory || 'MIXED').trim().toUpperCase();
    if (!VALID_CATEGORIES.has(milkCategory)) {
      throw new BadRequestError(`Invalid milkCategory '${milkCategory}'.`, 'INVALID_INVENTORY_INPUT');
    }
    const measurementUnit = assertValidUnit(input.measurementUnit || 'LITERS');
    const capacity = roundHalfUp(Number(input.capacityQuantity), 3);
    if (!Number.isFinite(capacity) || capacity <= 0) {
      throw new BadRequestError('Tank capacityQuantity must be positive.', 'INVALID_INVENTORY_INPUT');
    }

    return db.withTransaction(async (tx) => {
      await assertCenterInOrgAndAuthorized(tx, organizationId, input.centerId, actor);
      const dup = await tx.query(
        `SELECT id FROM milk_tanks WHERE organization_id = $1 AND center_id = $2 AND tank_code = $3 LIMIT 1;`,
        [organizationId, input.centerId, tankCode]
      );
      if (dup.rows.length > 0) {
        throw new ConflictError(`Tank code '${tankCode}' already exists at this center.`, 'DUPLICATE_TANK_CODE');
      }

      const res = await tx.query(
        `INSERT INTO milk_tanks (
           organization_id, center_id, tank_code, tank_name, tank_type,
           milk_category, measurement_unit, capacity_quantity, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING *;`,
        [organizationId, input.centerId, tankCode, tankName, tankType, milkCategory, measurementUnit, capacity, actor.userId]
      );
      return mapTankRow(res.rows[0]);
    });
  }

  public async listTanks(
    organizationId: string,
    filters: { centerId?: string; allowedCenterIds?: string[]; unit?: string; includeInactive?: boolean } = {}
  ): Promise<MilkTankDTO[]> {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const params: any[] = [organizationId];
    const where = ['mt.organization_id = $1'];
    if (!filters.includeInactive) {
      where.push('mt.is_active = TRUE');
    }
    appendInventoryCenterFilter('mt.center_id', filters.centerId, filters.allowedCenterIds, params, where);
    if (filters.unit) {
      const unit = assertValidUnit(filters.unit);
      params.push(unit);
      where.push(`mt.measurement_unit = $${params.length}`);
    }

    const res = await db.query(
      `SELECT mt.*, dc.name AS center_name
       FROM milk_tanks mt
       JOIN dairy_centers dc ON dc.id = mt.center_id
       WHERE ${where.join(' AND ')}
       ORDER BY mt.created_at DESC;`,
      params
    );
    return res.rows.map(mapTankRow);
  }

  /**
   * Receives milk from verified milk_collections into a tank + creates an auditable milk_batch.
   * Uses row locks on milk_collections and milk_collection_batch_allocations to prevent double-receipt.
   */
  public async receiveFromCollections(
    organizationId: string,
    actor: MilkInventoryActor,
    input: {
      idempotencyKey: string;
      tankId: string;
      collectionIds?: string[];
      businessDate?: string;
      shiftType?: 'MORNING' | 'EVENING' | 'GENERAL';
      milkCategory?: 'COW' | 'BUFFALO' | 'MIXED';
      temperatureCelsius?: number | null;
      notes?: string | null;
    }
  ): Promise<{ batch: MilkBatchDTO; movement: MilkMovementDTO; tank: MilkTankDTO; allocatedCount: number; isReplay: boolean }> {
    assertValidActor(actor);
    assertUuid(input.tankId, 'tankId');
    if (!input.idempotencyKey || input.idempotencyKey.trim().length < 4) {
      throw new BadRequestError('Valid idempotencyKey is required.', 'INVALID_INVENTORY_INPUT');
    }

    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const idempKey = input.idempotencyKey.trim().slice(0, 128);

    return db.withTransaction(async (tx) => {
      const existingMov = await tx.query(
        `SELECT m.*, mt.tank_code, mt.tank_name, mb.batch_code
         FROM milk_inventory_movements m
         JOIN milk_tanks mt ON mt.id = m.tank_id
         LEFT JOIN milk_batches mb ON mb.id = m.batch_id
         WHERE m.organization_id = $1 AND m.idempotency_key = $2
         LIMIT 1;`,
        [organizationId, idempKey]
      );
      if (existingMov.rows.length > 0) {
        const mRow = existingMov.rows[0];
        const tRes = await tx.query(`SELECT * FROM milk_tanks WHERE id = $1 AND organization_id = $2;`, [mRow.tank_id, organizationId]);
        const bRes = await tx.query(`SELECT * FROM milk_batches WHERE id = $1 AND organization_id = $2;`, [mRow.batch_id, organizationId]);
        return {
          batch: mapBatchRow(bRes.rows[0]),
          movement: mapMovementRow(mRow),
          tank: mapTankRow(tRes.rows[0]),
          allocatedCount: 0,
          isReplay: true,
        };
      }

      const tankRes = await tx.query(
        `SELECT * FROM milk_tanks WHERE id = $1 AND organization_id = $2 FOR UPDATE;`,
        [input.tankId, organizationId]
      );
      if (tankRes.rows.length === 0) {
        throw new NotFoundError('Milk tank not found in this organization.', 'TANK_NOT_FOUND');
      }
      const tank = tankRes.rows[0];
      if (!tank.is_active) {
        throw new ConflictError('Target milk tank is inactive.', 'TANK_INACTIVE');
      }
      await assertCenterInOrgAndAuthorized(tx, organizationId, tank.center_id, actor);

      const dairyTz = await resolveDairyTimezoneInTx(tx, organizationId);
      const businessDate = input.businessDate || formatDateInTimeZone(new Date(), dairyTz);
      const shiftType = input.shiftType || 'MORNING';

      // Select eligible verified collections in the same center & measurement unit
      let collRows: any[] = [];
      if (Array.isArray(input.collectionIds) && input.collectionIds.length > 0) {
        for (const cid of input.collectionIds) {
          assertUuid(cid, 'collectionId');
        }
        const res = await tx.query(
          `SELECT mc.*
           FROM milk_collections mc
           JOIN dairy_centers dc ON dc.id = mc.center_id
           WHERE mc.id = ANY($1)
             AND dc.organization_id = $2
             AND mc.center_id = $3
             AND COALESCE(mc.transaction_status, 'COMPLETED') NOT IN ('REVERSED', 'CANCELLED')
           ORDER BY mc.created_at ASC
           FOR UPDATE;`,
          [input.collectionIds, organizationId, tank.center_id]
        );
        if (res.rows.length !== input.collectionIds.length) {
          throw new NotFoundError('One or more collection records were not found in this tank center.', 'COLLECTION_NOT_FOUND');
        }
        collRows = res.rows;
      } else {
        const params: any[] = [organizationId, tank.center_id, businessDate, tank.measurement_unit];
        let catFilter = '';
        if (tank.milk_category !== 'MIXED') {
          params.push(tank.milk_category);
          catFilter = `AND mc.milk_category = $${params.length}`;
        }
        const res = await tx.query(
          `SELECT mc.*
           FROM milk_collections mc
           JOIN dairy_centers dc ON dc.id = mc.center_id
           WHERE dc.organization_id = $1
             AND mc.center_id = $2
             AND mc.business_date = $3::date
             AND UPPER(mc.measurement_unit) = $4
             AND COALESCE(mc.transaction_status, 'COMPLETED') NOT IN ('REVERSED', 'CANCELLED')
             ${catFilter}
           ORDER BY mc.created_at ASC
           FOR UPDATE;`,
          params
        );
        collRows = res.rows;
      }

      if (collRows.length === 0) {
        throw new ConflictError('No eligible collections found to transfer into this tank.', 'NO_ELIGIBLE_COLLECTIONS');
      }

      // Compute remaining unallocated quantity per collection (zero double-allocation invariant)
      const allocMap = new Map<string, bigint>();
      const existingAllocRes = await tx.query(
        `SELECT collection_id, COALESCE(SUM(allocated_quantity), 0) AS allocated_qty
         FROM milk_collection_batch_allocations
         WHERE organization_id = $1 AND collection_id = ANY($2)
         GROUP BY collection_id;`,
        [organizationId, collRows.map((c) => c.id)]
      );
      for (const a of existingAllocRes.rows) {
        allocMap.set(a.collection_id, toMilli(a.allocated_qty));
      }

      const toAllocate: Array<{ row: any; qtyMilli: bigint; costPaise: bigint }> = [];
      let totalQtyMilli = 0n;
      let totalCostPaise = 0n;
      let weightedFatNumerator = 0;
      let weightedSnfNumerator = 0;
      let weightSumForQuality = 0;
      const seenCats = new Set<string>();

      for (const mc of collRows) {
        const unit = assertValidUnit(mc.measurement_unit);
        if (unit !== tank.measurement_unit) {
          throw new BadRequestError(
            `Unit mismatch: collection '${mc.id}' is in ${unit}, while tank '${tank.tank_code}' tracks ${tank.measurement_unit}.`,
            'UNIT_MISMATCH'
          );
        }
        const netMilli = toMilli(mc.net_weight);
        const alreadyAllocatedMilli = allocMap.get(mc.id) ?? 0n;
        const remainingMilli = netMilli - alreadyAllocatedMilli;
        if (remainingMilli <= 0n) {
          continue;
        }
        // Proportional procurement cost for remaining quantity
        const fullCostPaise = toScaledInt(Number(mc.total_amount || 0), 2);
        const allocCostPaise = netMilli > 0n ? (fullCostPaise * remainingMilli) / netMilli : 0n;

        toAllocate.push({ row: mc, qtyMilli: remainingMilli, costPaise: allocCostPaise });
        totalQtyMilli += remainingMilli;
        totalCostPaise += allocCostPaise;

        const qNum = fromMilli(remainingMilli);
        if (mc.fat_percentage != null) {
          weightedFatNumerator += Number(mc.fat_percentage) * qNum;
          weightedSnfNumerator += Number(mc.snf_percentage || 0) * qNum;
          weightSumForQuality += qNum;
        }
        seenCats.add(String(mc.milk_category || 'MIXED').toUpperCase());
      }

      if (toAllocate.length === 0 || totalQtyMilli <= 0n) {
        throw new ConflictError(
          'Selected collections have already been completely received into tank inventory.',
          'COLLECTION_ALREADY_ALLOCATED'
        );
      }

      const currentTankMilli = toMilli(tank.current_quantity);
      const capacityTankMilli = toMilli(tank.capacity_quantity);
      const nextTankMilli = currentTankMilli + totalQtyMilli;
      if (nextTankMilli > capacityTankMilli) {
        throw new ConflictError(
          `Tank '${tank.tank_code}' capacity (${fromMilli(capacityTankMilli)} ${tank.measurement_unit}) exceeded by receipt (${fromMilli(nextTankMilli)}).`,
          'TANK_CAPACITY_EXCEEDED'
        );
      }

      const totalQtyNum = fromMilli(totalQtyMilli);
      const batchUnitCost = totalQtyNum > 0 ? roundHalfUp((Number(totalCostPaise) / 100) / totalQtyNum, 4) : 0;
      const batchCategory =
        input.milkCategory || (seenCats.size === 1 ? Array.from(seenCats)[0]! : tank.milk_category || 'MIXED');
      if (tank.milk_category !== 'MIXED' && batchCategory !== tank.milk_category) {
        throw new BadRequestError(
          `Tank '${tank.tank_code}' accepts ${tank.milk_category} milk only (got ${batchCategory}).`,
          'CATEGORY_MISMATCH'
        );
      }

      // Compute new tank WAC
      const prevTankNum = fromMilli(currentTankMilli);
      const prevWac = Number(tank.weighted_avg_cost_per_unit || 0);
      const totalCostNum = Number(totalCostPaise) / 100;
      const nextTankNum = fromMilli(nextTankMilli);
      const nextTankWac =
        nextTankNum > 0
          ? roundHalfUp((prevTankNum * prevWac + totalCostNum) / nextTankNum, 4)
          : 0;

      const batchCode = `BCH-${businessDate.replace(/-/g, '')}-${tank.tank_code}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const avgFat = weightSumForQuality > 0 ? roundHalfUp(weightedFatNumerator / weightSumForQuality, 2) : null;
      const avgSnf = weightSumForQuality > 0 ? roundHalfUp(weightedSnfNumerator / weightSumForQuality, 2) : null;

      const batchIns = await tx.query(
        `INSERT INTO milk_batches (
           organization_id, center_id, tank_id, batch_code, milk_category, measurement_unit,
           business_date, shift_type, source_collection_id, initial_quantity, available_quantity,
           unit_cost, cost_basis_known, quality_status, avg_fat_percentage, avg_snf_percentage,
           temperature_celsius, notes, created_by
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7::date, $8, $9, $10, $10,
           $11, TRUE, 'CLEARED', $12, $13,
           $14, $15, $16
         ) RETURNING *;`,
        [
          organizationId,
          tank.center_id,
          tank.id,
          batchCode,
          batchCategory,
          tank.measurement_unit,
          businessDate,
          shiftType,
          toAllocate.length === 1 ? toAllocate[0]!.row.id : null,
          totalQtyNum,
          batchUnitCost,
          avgFat,
          avgSnf,
          input.temperatureCelsius ?? null,
          input.notes?.trim() || `Received ${toAllocate.length} collection(s)`,
          actor.userId,
        ]
      );
      const batch = batchIns.rows[0];

      const updTankRes = await tx.query(
        `UPDATE milk_tanks
         SET current_quantity = $1,
             weighted_avg_cost_per_unit = $2,
             updated_at = NOW()
         WHERE id = $3 AND organization_id = $4
         RETURNING *;`,
        [nextTankNum, nextTankWac, tank.id, organizationId]
      );

      const movIns = await tx.query(
        `INSERT INTO milk_inventory_movements (
           organization_id, center_id, tank_id, batch_id, movement_type, direction,
           quantity, measurement_unit, balance_after, unit_cost, total_cost_value, cost_basis_known,
           source_entity_type, source_entity_id, reason, idempotency_key, created_by
         ) VALUES (
           $1, $2, $3, $4, 'COLLECTION_RECEIPT', 'IN',
           $5, $6, $7, $8, $9, TRUE,
           'MILK_COLLECTION', $10, $11, $12, $13
         ) RETURNING *;`,
        [
          organizationId,
          tank.center_id,
          tank.id,
          batch.id,
          totalQtyNum,
          tank.measurement_unit,
          nextTankNum,
          batchUnitCost,
          roundHalfUp(totalCostNum, 2),
          toAllocate[0]!.row.id,
          `Received ${toAllocate.length} verified collection(s) into ${tank.tank_code}`,
          idempKey,
          actor.userId,
        ]
      );
      const movement = movIns.rows[0];

      for (const item of toAllocate) {
        await tx.query(
          `INSERT INTO milk_collection_batch_allocations (
             organization_id, collection_id, batch_id, movement_id, allocated_quantity, measurement_unit
           ) VALUES ($1, $2, $3, $4, $5, $6);`,
          [organizationId, item.row.id, batch.id, movement.id, fromMilli(item.qtyMilli), tank.measurement_unit]
        );
      }

      return {
        batch: mapBatchRow(batch),
        movement: mapMovementRow({ ...movement, tank_code: tank.tank_code, tank_name: tank.tank_name, batch_code: batch.batch_code }),
        tank: mapTankRow(updTankRes.rows[0]),
        allocatedCount: toAllocate.length,
        isReplay: false,
      };
    });
  }

  /**
   * Atomically consumes stock from a tank (and optionally specific batch) inside an existing sale/dispatch tx.
   */
  public async consumeMilkStockInTx(
    tx: pg.PoolClient,
    params: {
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
    }
  ): Promise<{ movement: MilkMovementDTO; tankId: string; batchId: string | null }> {
    assertUuid(params.tankId, 'sourceTankId');
    const qtyMilli = toMilli(params.quantity);
    if (qtyMilli <= 0n) {
      throw new BadRequestError('Consumed milk quantity must be positive.', 'INVALID_INVENTORY_INPUT');
    }

    const tankRes = await tx.query(
      `SELECT * FROM milk_tanks WHERE id = $1 AND organization_id = $2 FOR UPDATE;`,
      [params.tankId, params.organizationId]
    );
    if (tankRes.rows.length === 0) {
      throw new NotFoundError('Source milk tank not found in this organization.', 'TANK_NOT_FOUND');
    }
    const tank = tankRes.rows[0];
    if (tank.center_id !== params.centerId) {
      throw new BadRequestError('Source tank does not belong to the transaction dairy center.', 'CENTER_MISMATCH');
    }
    if (params.expectedUnit && tank.measurement_unit !== params.expectedUnit) {
      throw new BadRequestError(
        `Unit mismatch: operation is in ${params.expectedUnit}, but tank tracks ${tank.measurement_unit}.`,
        'UNIT_MISMATCH'
      );
    }

    const currTankMilli = toMilli(tank.current_quantity);
    const heldTankMilli = toMilli(tank.held_quantity);
    const usableTankMilli = currTankMilli - heldTankMilli;
    if (usableTankMilli < qtyMilli) {
      throw new ConflictError(
        `Insufficient usable stock in tank '${tank.tank_code}': available ${fromMilli(usableTankMilli)} ${tank.measurement_unit}, requested ${fromMilli(qtyMilli)}.`,
        'INSUFFICIENT_TANK_STOCK'
      );
    }

    let chosenBatchId: string | null = params.batchId || null;
    let unitCost = Number(tank.weighted_avg_cost_per_unit || 0);
    let costKnown = true;

    if (chosenBatchId) {
      assertUuid(chosenBatchId, 'sourceBatchId');
      const bRes = await tx.query(
        `SELECT * FROM milk_batches WHERE id = $1 AND organization_id = $2 AND tank_id = $3 FOR UPDATE;`,
        [chosenBatchId, params.organizationId, tank.id]
      );
      if (bRes.rows.length === 0) {
        throw new NotFoundError('Specified milk batch not found in source tank.', 'BATCH_NOT_FOUND');
      }
      const b = bRes.rows[0];
      if (b.quality_status !== 'CLEARED') {
        throw new ConflictError(`Batch '${b.batch_code}' cannot be consumed in status '${b.quality_status}'.`, 'BATCH_NOT_CLEARED');
      }
      const usableBatchMilli = toMilli(b.available_quantity) - toMilli(b.held_quantity);
      if (usableBatchMilli < qtyMilli) {
        throw new ConflictError(
          `Insufficient usable quantity in batch '${b.batch_code}': available ${fromMilli(usableBatchMilli)}, requested ${fromMilli(qtyMilli)}.`,
          'INSUFFICIENT_BATCH_STOCK'
        );
      }
      const nextBatchAvail = fromMilli(toMilli(b.available_quantity) - qtyMilli);
      const nextBatchDispatched = fromMilli(toMilli(b.dispatched_quantity) + qtyMilli);
      await tx.query(
        `UPDATE milk_batches
         SET available_quantity = $1,
             dispatched_quantity = $2,
             quality_status = CASE WHEN $1 = 0 AND held_quantity = 0 THEN 'EXHAUSTED' ELSE quality_status END,
             updated_at = NOW()
         WHERE id = $3 AND organization_id = $4;`,
        [nextBatchAvail, nextBatchDispatched, b.id, params.organizationId]
      );
      unitCost = Number(b.unit_cost || unitCost);
      costKnown = Boolean(b.cost_basis_known);
    }

    const nextTankNum = fromMilli(currTankMilli - qtyMilli);
    await tx.query(
      `UPDATE milk_tanks SET current_quantity = $1, updated_at = NOW() WHERE id = $2 AND organization_id = $3;`,
      [nextTankNum, tank.id, params.organizationId]
    );

    const qtyNum = fromMilli(qtyMilli);
    const totalCostValue = roundHalfUp(qtyNum * unitCost, 2);
    const movRes = await tx.query(
      `INSERT INTO milk_inventory_movements (
         organization_id, center_id, tank_id, batch_id, movement_type, direction,
         quantity, measurement_unit, balance_after, unit_cost, total_cost_value, cost_basis_known,
         source_entity_type, source_entity_id, reason, idempotency_key, created_by
       ) VALUES (
         $1, $2, $3, $4, $5, 'OUT',
         $6, $7, $8, $9, $10, $11,
         $12, $13, $14, $15, $16
       ) RETURNING *;`,
      [
        params.organizationId,
        params.centerId,
        tank.id,
        chosenBatchId,
        params.movementType,
        qtyNum,
        tank.measurement_unit,
        nextTankNum,
        unitCost,
        totalCostValue,
        costKnown,
        params.sourceEntityType,
        params.sourceEntityId,
        params.reason || `${params.movementType} consumption`,
        params.idempotencyKey,
        params.actorId,
      ]
    );

    return {
      movement: mapMovementRow({ ...movRes.rows[0], tank_code: tank.tank_code, tank_name: tank.tank_name }),
      tankId: tank.id,
      batchId: chosenBatchId,
    };
  }

  public async transferBetweenTanks(
    organizationId: string,
    actor: MilkInventoryActor,
    input: {
      idempotencyKey: string;
      sourceTankId: string;
      destinationTankId: string;
      sourceBatchId?: string | null;
      quantity: number;
      reason?: string;
    }
  ): Promise<{ outMovement: MilkMovementDTO; inMovement: MilkMovementDTO; destinationBatch: MilkBatchDTO; isReplay: boolean }> {
    assertValidActor(actor);
    assertUuid(input.sourceTankId, 'sourceTankId');
    assertUuid(input.destinationTankId, 'destinationTankId');
    if (input.sourceTankId === input.destinationTankId) {
      throw new BadRequestError('Source and destination tanks must differ.', 'SAME_TANK_TRANSFER');
    }
    const qtyMilli = toMilli(input.quantity);
    if (qtyMilli <= 0n) {
      throw new BadRequestError('Transfer quantity must be positive.', 'INVALID_INVENTORY_INPUT');
    }

    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const idempBase = input.idempotencyKey.trim().slice(0, 110);

    return db.withTransaction(async (tx) => {
      const existing = await tx.query(
        `SELECT * FROM milk_inventory_movements WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`,
        [organizationId, `${idempBase}:OUT`]
      );
      if (existing.rows.length > 0) {
        const inRes = await tx.query(
          `SELECT * FROM milk_inventory_movements WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`,
          [organizationId, `${idempBase}:IN`]
        );
        const destBatchRes = await tx.query(
          `SELECT * FROM milk_batches WHERE id = $1 AND organization_id = $2;`,
          [inRes.rows[0].batch_id, organizationId]
        );
        return {
          outMovement: mapMovementRow(existing.rows[0]),
          inMovement: mapMovementRow(inRes.rows[0]),
          destinationBatch: mapBatchRow(destBatchRes.rows[0]),
          isReplay: true,
        };
      }

      // Deterministic lock order to prevent deadlocks
      const orderedIds = [input.sourceTankId, input.destinationTankId].sort();
      const locked = await tx.query(
        `SELECT * FROM milk_tanks WHERE organization_id = $1 AND id = ANY($2) ORDER BY id ASC FOR UPDATE;`,
        [organizationId, orderedIds]
      );
      const src = locked.rows.find((r) => r.id === input.sourceTankId);
      const dst = locked.rows.find((r) => r.id === input.destinationTankId);
      if (!src || !dst) {
        throw new NotFoundError('Source or destination tank not found in organization.', 'TANK_NOT_FOUND');
      }
      await assertCenterInOrgAndAuthorized(tx, organizationId, src.center_id, actor);
      await assertCenterInOrgAndAuthorized(tx, organizationId, dst.center_id, actor);

      if (src.measurement_unit !== dst.measurement_unit) {
        throw new BadRequestError(
          `Unit mismatch: cannot transfer ${src.measurement_unit} into ${dst.measurement_unit} tank without explicit verified density conversion.`,
          'UNIT_MISMATCH'
        );
      }

      const srcCurr = toMilli(src.current_quantity);
      const srcHeld = toMilli(src.held_quantity);
      if (srcCurr - srcHeld < qtyMilli) {
        throw new ConflictError('Insufficient usable quantity in source tank for transfer.', 'INSUFFICIENT_TANK_STOCK');
      }
      const dstCurr = toMilli(dst.current_quantity);
      const dstCap = toMilli(dst.capacity_quantity);
      if (dstCurr + qtyMilli > dstCap) {
        throw new ConflictError('Destination tank capacity exceeded.', 'TANK_CAPACITY_EXCEEDED');
      }

      let unitCost = Number(src.weighted_avg_cost_per_unit || 0);
      let costKnown = true;
      const dairyTz = await resolveDairyTimezoneInTx(tx, organizationId);
      let businessDate = formatDateInTimeZone(new Date(), dairyTz);
      let shiftType = 'GENERAL';
      let milkCat = src.milk_category;
      let srcBatchId: string | null = input.sourceBatchId || null;

      if (srcBatchId) {
        assertUuid(srcBatchId, 'sourceBatchId');
        const bRes = await tx.query(
          `SELECT * FROM milk_batches WHERE id = $1 AND organization_id = $2 AND tank_id = $3 FOR UPDATE;`,
          [srcBatchId, organizationId, src.id]
        );
        if (bRes.rows.length === 0) throw new NotFoundError('Source batch not found in source tank.', 'BATCH_NOT_FOUND');
        const b = bRes.rows[0];
        if (b.quality_status !== 'CLEARED') {
          throw new ConflictError('Cannot transfer batch that is on QUALITY_HOLD or REJECTED.', 'BATCH_NOT_CLEARED');
        }
        if (toMilli(b.available_quantity) - toMilli(b.held_quantity) < qtyMilli) {
          throw new ConflictError('Insufficient usable quantity in source batch.', 'INSUFFICIENT_BATCH_STOCK');
        }
        const nextBAvail = fromMilli(toMilli(b.available_quantity) - qtyMilli);
        const nextBDisp = fromMilli(toMilli(b.dispatched_quantity) + qtyMilli);
        await tx.query(
          `UPDATE milk_batches
           SET available_quantity = $1, dispatched_quantity = $2,
               quality_status = CASE WHEN $1 = 0 AND held_quantity = 0 THEN 'EXHAUSTED' ELSE quality_status END,
               updated_at = NOW()
           WHERE id = $3 AND organization_id = $4;`,
          [nextBAvail, nextBDisp, b.id, organizationId]
        );
        unitCost = Number(b.unit_cost || unitCost);
        costKnown = Boolean(b.cost_basis_known);
        businessDate = b.business_date instanceof Date ? b.business_date.toISOString().slice(0, 10) : String(b.business_date).slice(0, 10);
        shiftType = b.shift_type;
        milkCat = b.milk_category;
      }

      const qtyNum = fromMilli(qtyMilli);
      const srcNextNum = fromMilli(srcCurr - qtyMilli);
      const dstNextNum = fromMilli(dstCurr + qtyMilli);
      const transferValue = roundHalfUp(qtyNum * unitCost, 2);
      const prevDstNum = fromMilli(dstCurr);
      const nextDstWac = dstNextNum > 0 ? roundHalfUp((prevDstNum * Number(dst.weighted_avg_cost_per_unit || 0) + transferValue) / dstNextNum, 4) : 0;

      await tx.query(
        `UPDATE milk_tanks SET current_quantity = $1, updated_at = NOW() WHERE id = $2 AND organization_id = $3;`,
        [srcNextNum, src.id, organizationId]
      );
      await tx.query(
        `UPDATE milk_tanks SET current_quantity = $1, weighted_avg_cost_per_unit = $2, updated_at = NOW() WHERE id = $3 AND organization_id = $4;`,
        [dstNextNum, nextDstWac, dst.id, organizationId]
      );

      const dstBatchCode = `TRF-${businessDate.replace(/-/g, '')}-${dst.tank_code}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const dstBatchIns = await tx.query(
        `INSERT INTO milk_batches (
           organization_id, center_id, tank_id, batch_code, milk_category, measurement_unit,
           business_date, shift_type, initial_quantity, available_quantity,
           unit_cost, cost_basis_known, quality_status, notes, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8, $9, $9, $10, $11, 'CLEARED', $12, $13)
         RETURNING *;`,
        [
          organizationId,
          dst.center_id,
          dst.id,
          dstBatchCode,
          milkCat,
          dst.measurement_unit,
          businessDate,
          shiftType,
          qtyNum,
          unitCost,
          costKnown,
          `Transferred from tank ${src.tank_code}${input.reason ? `: ${input.reason}` : ''}`,
          actor.userId,
        ]
      );
      const dstBatch = dstBatchIns.rows[0];

      const transferGroupId = crypto.randomUUID();
      const outMov = await tx.query(
        `INSERT INTO milk_inventory_movements (
           organization_id, center_id, tank_id, batch_id, counterparty_tank_id, movement_type, direction,
           quantity, measurement_unit, balance_after, unit_cost, total_cost_value, cost_basis_known,
           source_entity_type, source_entity_id, reason, idempotency_key, created_by
         ) VALUES ($1, $2, $3, $4, $5, 'TANK_TRANSFER_OUT', 'OUT', $6, $7, $8, $9, $10, $11, 'TANK_TRANSFER', $12, $13, $14, $15)
         RETURNING *;`,
        [
          organizationId,
          src.center_id,
          src.id,
          srcBatchId,
          dst.id,
          qtyNum,
          src.measurement_unit,
          srcNextNum,
          unitCost,
          transferValue,
          costKnown,
          transferGroupId,
          input.reason || `Transfer out to ${dst.tank_code}`,
          `${idempBase}:OUT`,
          actor.userId,
        ]
      );

      const inMov = await tx.query(
        `INSERT INTO milk_inventory_movements (
           organization_id, center_id, tank_id, batch_id, counterparty_tank_id, movement_type, direction,
           quantity, measurement_unit, balance_after, unit_cost, total_cost_value, cost_basis_known,
           source_entity_type, source_entity_id, reason, idempotency_key, created_by
         ) VALUES ($1, $2, $3, $4, $5, 'TANK_TRANSFER_IN', 'IN', $6, $7, $8, $9, $10, $11, 'TANK_TRANSFER', $12, $13, $14, $15)
         RETURNING *;`,
        [
          organizationId,
          dst.center_id,
          dst.id,
          dstBatch.id,
          src.id,
          qtyNum,
          dst.measurement_unit,
          dstNextNum,
          unitCost,
          transferValue,
          costKnown,
          transferGroupId,
          input.reason || `Transfer in from ${src.tank_code}`,
          `${idempBase}:IN`,
          actor.userId,
        ]
      );

      return {
        outMovement: mapMovementRow(outMov.rows[0]),
        inMovement: mapMovementRow(inMov.rows[0]),
        destinationBatch: mapBatchRow(dstBatch),
        isReplay: false,
      };
    });
  }

  public async recordWastageOrQualityAction(
    organizationId: string,
    actor: MilkInventoryActor,
    input: {
      idempotencyKey: string;
      tankId: string;
      batchId?: string | null;
      actionType: 'WASTAGE_LOSS' | 'QUALITY_HOLD' | 'QUALITY_RELEASE' | 'QUALITY_REJECT';
      quantity: number;
      reason: string;
    }
  ): Promise<{ movement: MilkMovementDTO; tank: MilkTankDTO; isReplay: boolean }> {
    assertValidActor(actor);
    assertUuid(input.tankId, 'tankId');
    const qtyMilli = toMilli(input.quantity);
    if (qtyMilli <= 0n) throw new BadRequestError('Quantity must be positive.', 'INVALID_INVENTORY_INPUT');
    if (!input.reason || input.reason.trim().length < 4) {
      throw new BadRequestError('Audit reason (min 4 chars) is required.', 'INVALID_INVENTORY_INPUT');
    }

    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const idempKey = input.idempotencyKey.trim().slice(0, 128);

    return db.withTransaction(async (tx) => {
      const existing = await tx.query(
        `SELECT * FROM milk_inventory_movements WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`,
        [organizationId, idempKey]
      );
      if (existing.rows.length > 0) {
        const m = existing.rows[0];
        const t = await tx.query(`SELECT * FROM milk_tanks WHERE id = $1 AND organization_id = $2;`, [m.tank_id, organizationId]);
        return { movement: mapMovementRow(m), tank: mapTankRow(t.rows[0]), isReplay: true };
      }

      const tRes = await tx.query(
        `SELECT * FROM milk_tanks WHERE id = $1 AND organization_id = $2 FOR UPDATE;`,
        [input.tankId, organizationId]
      );
      if (tRes.rows.length === 0) throw new NotFoundError('Milk tank not found.', 'TANK_NOT_FOUND');
      const tank = tRes.rows[0];
      await assertCenterInOrgAndAuthorized(tx, organizationId, tank.center_id, actor);

      const currMilli = toMilli(tank.current_quantity);
      const heldMilli = toMilli(tank.held_quantity);
      let nextCurrMilli = currMilli;
      let nextHeldMilli = heldMilli;
      let direction: 'OUT' | 'HOLD' | 'RELEASE' = 'OUT';

      if (input.actionType === 'QUALITY_HOLD') {
        if (currMilli - heldMilli < qtyMilli) {
          throw new ConflictError('Hold quantity exceeds un-held tank stock.', 'INSUFFICIENT_USABLE_STOCK');
        }
        nextHeldMilli = heldMilli + qtyMilli;
        direction = 'HOLD';
      } else if (input.actionType === 'QUALITY_RELEASE') {
        if (heldMilli < qtyMilli) {
          throw new ConflictError('Release quantity exceeds currently held stock.', 'INSUFFICIENT_HELD_STOCK');
        }
        nextHeldMilli = heldMilli - qtyMilli;
        direction = 'RELEASE';
      } else {
        // WASTAGE_LOSS or QUALITY_REJECT reduces current stock (can consume held stock first if QUALITY_REJECT)
        if (currMilli < qtyMilli) {
          throw new ConflictError('Quantity exceeds current tank balance; negative stock prevented.', 'INSUFFICIENT_TANK_STOCK');
        }
        nextCurrMilli = currMilli - qtyMilli;
        if (nextHeldMilli > nextCurrMilli) {
          nextHeldMilli = nextCurrMilli;
        }
        direction = 'OUT';
      }

      let unitCost = Number(tank.weighted_avg_cost_per_unit || 0);
      let costKnown = unitCost > 0 || currMilli === 0n;

      if (input.batchId) {
        assertUuid(input.batchId, 'batchId');
        const bRes = await tx.query(
          `SELECT * FROM milk_batches WHERE id = $1 AND organization_id = $2 AND tank_id = $3 FOR UPDATE;`,
          [input.batchId, organizationId, tank.id]
        );
        if (bRes.rows.length === 0) throw new NotFoundError('Batch not found in tank.', 'BATCH_NOT_FOUND');
        const b = bRes.rows[0];
        unitCost = Number(b.unit_cost || unitCost);
        costKnown = Boolean(b.cost_basis_known);

        const bAvail = toMilli(b.available_quantity);
        const bHeld = toMilli(b.held_quantity);
        if (input.actionType === 'QUALITY_HOLD') {
          if (bAvail - bHeld < qtyMilli) throw new ConflictError('Insufficient usable quantity in batch to hold.', 'INSUFFICIENT_BATCH_STOCK');
          const nextBHeld = fromMilli(bHeld + qtyMilli);
          await tx.query(
            `UPDATE milk_batches SET held_quantity = $1, quality_status = 'QUALITY_HOLD', updated_at = NOW() WHERE id = $2;`,
            [nextBHeld, b.id]
          );
        } else if (input.actionType === 'QUALITY_RELEASE') {
          if (bHeld < qtyMilli) throw new ConflictError('Release quantity exceeds batch held quantity.', 'INSUFFICIENT_HELD_STOCK');
          const nextBHeld = fromMilli(bHeld - qtyMilli);
          await tx.query(
            `UPDATE milk_batches SET held_quantity = $1, quality_status = CASE WHEN $1 = 0 THEN 'CLEARED' ELSE quality_status END, updated_at = NOW() WHERE id = $2;`,
            [nextBHeld, b.id]
          );
        } else if (input.actionType === 'QUALITY_REJECT') {
          if (bAvail < qtyMilli) throw new ConflictError('Reject quantity exceeds batch available quantity.', 'INSUFFICIENT_BATCH_STOCK');
          const nextBAvail = fromMilli(bAvail - qtyMilli);
          const nextBRej = fromMilli(toMilli(b.rejected_quantity) + qtyMilli);
          const nextBHeld = fromMilli(bHeld > bAvail - qtyMilli ? bAvail - qtyMilli : bHeld);
          await tx.query(
            `UPDATE milk_batches SET available_quantity = $1, rejected_quantity = $2, held_quantity = $3, quality_status = CASE WHEN $1 = 0 THEN 'REJECTED' ELSE quality_status END, updated_at = NOW() WHERE id = $4;`,
            [nextBAvail, nextBRej, nextBHeld, b.id]
          );
        } else {
          if (bAvail < qtyMilli) throw new ConflictError('Wastage quantity exceeds batch available quantity.', 'INSUFFICIENT_BATCH_STOCK');
          const nextBAvail = fromMilli(bAvail - qtyMilli);
          const nextBWaste = fromMilli(toMilli(b.wastage_quantity) + qtyMilli);
          const nextBHeld = fromMilli(bHeld > bAvail - qtyMilli ? bAvail - qtyMilli : bHeld);
          await tx.query(
            `UPDATE milk_batches SET available_quantity = $1, wastage_quantity = $2, held_quantity = $3, quality_status = CASE WHEN $1 = 0 THEN 'EXHAUSTED' ELSE quality_status END, updated_at = NOW() WHERE id = $4;`,
            [nextBAvail, nextBWaste, nextBHeld, b.id]
          );
        }
      }

      const nextCurrNum = fromMilli(nextCurrMilli);
      const nextHeldNum = fromMilli(nextHeldMilli);
      const updTank = await tx.query(
        `UPDATE milk_tanks SET current_quantity = $1, held_quantity = $2, updated_at = NOW() WHERE id = $3 RETURNING *;`,
        [nextCurrNum, nextHeldNum, tank.id]
      );

      const qtyNum = fromMilli(qtyMilli);
      const movRes = await tx.query(
        `INSERT INTO milk_inventory_movements (
           organization_id, center_id, tank_id, batch_id, movement_type, direction,
           quantity, measurement_unit, balance_after, unit_cost, total_cost_value, cost_basis_known,
           source_entity_type, reason, idempotency_key, created_by
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8, $9, $10, $11, $12,
           $13, $14, $15, $16
         ) RETURNING *;`,
        [
          organizationId,
          tank.center_id,
          tank.id,
          input.batchId || null,
          input.actionType,
          direction,
          qtyNum,
          tank.measurement_unit,
          nextCurrNum,
          unitCost,
          roundHalfUp(qtyNum * unitCost, 2),
          costKnown,
          input.actionType === 'WASTAGE_LOSS' ? 'MILK_WASTAGE' : 'QUALITY_ACTION',
          input.reason.trim(),
          idempKey,
          actor.userId,
        ]
      );

      return {
        movement: mapMovementRow({ ...movRes.rows[0], tank_code: tank.tank_code, tank_name: tank.tank_name }),
        tank: mapTankRow(updTank.rows[0]),
        isReplay: false,
      };
    });
  }

  public async recordPhysicalVerification(
    organizationId: string,
    actor: MilkInventoryActor,
    input: {
      idempotencyKey: string;
      tankId: string;
      physicalObservedQuantity: number;
      reason: string;
    }
  ): Promise<{ movement: MilkMovementDTO; tank: MilkTankDTO; varianceQuantity: number; isReplay: boolean }> {
    assertValidActor(actor);
    assertUuid(input.tankId, 'tankId');
    const observedMilli = toMilli(input.physicalObservedQuantity);
    if (observedMilli < 0n) {
      throw new BadRequestError('Physical observed stock cannot be negative.', 'INVALID_INVENTORY_INPUT');
    }
    if (!input.reason || input.reason.trim().length < 4) {
      throw new BadRequestError('Physical verification notes/reason required.', 'INVALID_INVENTORY_INPUT');
    }

    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const idempKey = input.idempotencyKey.trim().slice(0, 128);

    return db.withTransaction(async (tx) => {
      const existing = await tx.query(
        `SELECT * FROM milk_inventory_movements WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`,
        [organizationId, idempKey]
      );
      if (existing.rows.length > 0) {
        const m = existing.rows[0];
        const t = await tx.query(`SELECT * FROM milk_tanks WHERE id = $1 AND organization_id = $2;`, [m.tank_id, organizationId]);
        return {
          movement: mapMovementRow(m),
          tank: mapTankRow(t.rows[0]),
          varianceQuantity: Number(m.variance_quantity || 0),
          isReplay: true,
        };
      }

      const tRes = await tx.query(
        `SELECT * FROM milk_tanks WHERE id = $1 AND organization_id = $2 FOR UPDATE;`,
        [input.tankId, organizationId]
      );
      if (tRes.rows.length === 0) throw new NotFoundError('Milk tank not found.', 'TANK_NOT_FOUND');
      const tank = tRes.rows[0];
      await assertCenterInOrgAndAuthorized(tx, organizationId, tank.center_id, actor);

      const bookMilli = toMilli(tank.current_quantity);
      const heldMilli = toMilli(tank.held_quantity);
      if (observedMilli < heldMilli) {
        throw new ConflictError('Observed physical quantity cannot be less than active quality-held quantity without releasing hold first.', 'HELD_STOCK_CONFLICT');
      }
      if (observedMilli > toMilli(tank.capacity_quantity)) {
        throw new ConflictError('Observed physical quantity exceeds tank rated capacity.', 'TANK_CAPACITY_EXCEEDED');
      }

      const varianceMilli = observedMilli - bookMilli;
      const isSurplus = varianceMilli >= 0n;
      const absVarMilli = isSurplus ? varianceMilli : -varianceMilli;
      const movType = isSurplus ? 'PHYSICAL_VERIFICATION_SURPLUS' : 'PHYSICAL_VERIFICATION_DEFICIT';
      const direction = varianceMilli === 0n ? 'AUDIT' : isSurplus ? 'IN' : 'OUT';
      const observedNum = fromMilli(observedMilli);
      const bookNum = fromMilli(bookMilli);
      const varianceNum = fromMilli(varianceMilli);
      const absVarNum = fromMilli(absVarMilli);
      const unitCost = Number(tank.weighted_avg_cost_per_unit || 0);

      const updTank = await tx.query(
        `UPDATE milk_tanks SET current_quantity = $1, updated_at = NOW() WHERE id = $2 RETURNING *;`,
        [observedNum, tank.id]
      );

      const movRes = await tx.query(
        `INSERT INTO milk_inventory_movements (
           organization_id, center_id, tank_id, movement_type, direction,
           quantity, measurement_unit, balance_after, unit_cost, total_cost_value, cost_basis_known,
           source_entity_type, physical_observed_quantity, book_quantity_before, variance_quantity,
           reason, idempotency_key, created_by
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6, $7, $8, $9, $10, $11,
           'PHYSICAL_AUDIT', $12, $13, $14,
           $15, $16, $17
         ) RETURNING *;`,
        [
          organizationId,
          tank.center_id,
          tank.id,
          movType,
          direction,
          absVarNum,
          tank.measurement_unit,
          observedNum,
          unitCost,
          roundHalfUp(absVarNum * unitCost, 2),
          unitCost > 0 || absVarMilli === 0n,
          observedNum,
          bookNum,
          varianceNum,
          input.reason.trim(),
          idempKey,
          actor.userId,
        ]
      );

      return {
        movement: mapMovementRow({ ...movRes.rows[0], tank_code: tank.tank_code, tank_name: tank.tank_name }),
        tank: mapTankRow(updTank.rows[0]),
        varianceQuantity: varianceNum,
        isReplay: false,
      };
    });
  }

  public async reverseMovementInTx(
    tx: pg.PoolClient,
    organizationId: string,
    actor: MilkInventoryActor,
    input: {
      movementId: string;
      reason: string;
      idempotencyKey?: string;
    }
  ): Promise<{ reversalMovement: MilkMovementDTO; tank: MilkTankDTO; isReplay: boolean }> {
    assertValidActor(actor);
    assertUuid(input.movementId, 'movementId');
    if (!input.reason || input.reason.trim().length < 4) {
      throw new BadRequestError('Reversal reason (min 4 chars) is required.', 'INVALID_INVENTORY_INPUT');
    }

    const idempKey = (input.idempotencyKey || `REV-${input.movementId}`).trim().slice(0, 128);
    const existingRev = await tx.query(
      `SELECT * FROM milk_inventory_movements WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`,
      [organizationId, idempKey]
    );
    if (existingRev.rows.length > 0) {
      const rev = existingRev.rows[0];
      const t = await tx.query(`SELECT * FROM milk_tanks WHERE id = $1 AND organization_id = $2;`, [rev.tank_id, organizationId]);
      return {
        reversalMovement: mapMovementRow({ ...rev, tank_code: t.rows[0]?.tank_code, tank_name: t.rows[0]?.tank_name }),
        tank: mapTankRow(t.rows[0]),
        isReplay: true,
      };
    }

    const mRes = await tx.query(
      `SELECT * FROM milk_inventory_movements WHERE id = $1 AND organization_id = $2 FOR UPDATE;`,
      [input.movementId, organizationId]
    );
    if (mRes.rows.length === 0) throw new NotFoundError('Movement not found.', 'MOVEMENT_NOT_FOUND');
    const orig = mRes.rows[0];
    if (orig.is_reversed || orig.movement_type === 'REVERSAL') {
      throw new ConflictError('Movement has already been reversed or is itself a reversal.', 'ALREADY_REVERSED');
    }

    const tRes = await tx.query(
      `SELECT * FROM milk_tanks WHERE id = $1 AND organization_id = $2 FOR UPDATE;`,
      [orig.tank_id, organizationId]
    );
    const tank = tRes.rows[0];
    await assertCenterInOrgAndAuthorized(tx, organizationId, tank.center_id, actor);

    const qtyMilli = toMilli(orig.quantity);
    const currMilli = toMilli(tank.current_quantity);
    const heldMilli = toMilli(tank.held_quantity);
    let nextCurrMilli = currMilli;
    let nextHeldMilli = heldMilli;
    let revDir: 'IN' | 'OUT' | 'HOLD' | 'RELEASE' = 'OUT';

    if (orig.direction === 'IN') {
      if (currMilli - heldMilli < qtyMilli) {
        throw new ConflictError('Cannot reverse receipt/inflow because portion of stock has already been consumed or held.', 'REVERSAL_WOULD_GO_NEGATIVE');
      }
      nextCurrMilli = currMilli - qtyMilli;
      revDir = 'OUT';
    } else if (orig.direction === 'OUT') {
      nextCurrMilli = currMilli + qtyMilli;
      revDir = 'IN';
    } else if (orig.direction === 'HOLD') {
      if (heldMilli < qtyMilli) throw new ConflictError('Cannot reverse HOLD: held balance already released/rejected.', 'INVALID_REVERSAL');
      nextHeldMilli = heldMilli - qtyMilli;
      revDir = 'RELEASE';
    } else if (orig.direction === 'RELEASE') {
      if (currMilli - heldMilli < qtyMilli) throw new ConflictError('Cannot reverse RELEASE: stock already consumed.', 'REVERSAL_WOULD_GO_NEGATIVE');
      nextHeldMilli = heldMilli + qtyMilli;
      revDir = 'HOLD';
    } else {
      throw new BadRequestError('Zero-variance audit movement requires no quantity reversal.', 'INVALID_REVERSAL');
    }

    if (orig.movement_type === 'COLLECTION_RECEIPT' && orig.batch_id) {
      const bRes = await tx.query(`SELECT * FROM milk_batches WHERE id = $1 FOR UPDATE;`, [orig.batch_id]);
      if (bRes.rows.length > 0) {
        const b = bRes.rows[0];
        if (toMilli(b.available_quantity) < qtyMilli) {
          throw new ConflictError('Cannot reverse receipt batch after milk has already been dispatched/wasted.', 'REVERSAL_WOULD_GO_NEGATIVE');
        }
        await tx.query(
          `UPDATE milk_batches SET available_quantity = 0, quality_status = 'EXHAUSTED', updated_at = NOW() WHERE id = $1;`,
          [b.id]
        );
      }
      await tx.query(
        `DELETE FROM milk_collection_batch_allocations WHERE organization_id = $1 AND movement_id = $2;`,
        [organizationId, orig.id]
      );
    } else if (orig.batch_id) {
      const bRes = await tx.query(`SELECT * FROM milk_batches WHERE id = $1 FOR UPDATE;`, [orig.batch_id]);
      if (bRes.rows.length > 0) {
        const b = bRes.rows[0];
        const bAvail = toMilli(b.available_quantity);
        const bInit = toMilli(b.initial_quantity);
        if (orig.direction === 'OUT') {
          const restoredAvail = bAvail + qtyMilli > bInit ? bInit : bAvail + qtyMilli;
          const bDisp = toMilli(b.dispatched_quantity);
          const bWaste = toMilli(b.wastage_quantity);
          const bRej = toMilli(b.rejected_quantity);
          const nextDisp = orig.movement_type === 'WASTAGE_LOSS' || orig.movement_type === 'QUALITY_REJECT'
            ? bDisp
            : (bDisp > qtyMilli ? bDisp - qtyMilli : 0n);
          const nextWaste = orig.movement_type === 'WASTAGE_LOSS'
            ? (bWaste > qtyMilli ? bWaste - qtyMilli : 0n)
            : bWaste;
          const nextRej = orig.movement_type === 'QUALITY_REJECT'
            ? (bRej > qtyMilli ? bRej - qtyMilli : 0n)
            : bRej;
          await tx.query(
            `UPDATE milk_batches
             SET available_quantity = $1,
                 dispatched_quantity = $2,
                 wastage_quantity = $3,
                 rejected_quantity = $4,
                 quality_status = CASE WHEN $5 > 0 THEN 'QUALITY_HOLD' ELSE 'CLEARED' END,
                 updated_at = NOW()
             WHERE id = $6;`,
            [fromMilli(restoredAvail), fromMilli(nextDisp), fromMilli(nextWaste), fromMilli(nextRej), fromMilli(toMilli(b.held_quantity)), b.id]
          );
        }
      }
    }

    const nextCurrNum = fromMilli(nextCurrMilli);
    const nextHeldNum = fromMilli(nextHeldMilli);
    const updTank = await tx.query(
      `UPDATE milk_tanks SET current_quantity = $1, held_quantity = $2, updated_at = NOW() WHERE id = $3 RETURNING *;`,
      [nextCurrNum, nextHeldNum, tank.id]
    );

    const revRes = await tx.query(
      `INSERT INTO milk_inventory_movements (
         organization_id, center_id, tank_id, batch_id, movement_type, direction,
         quantity, measurement_unit, balance_after, unit_cost, total_cost_value, cost_basis_known,
         source_entity_type, source_entity_id, reversal_of_movement_id, reason, idempotency_key, created_by
       ) VALUES (
         $1, $2, $3, $4, 'REVERSAL', $5,
         $6, $7, $8, $9, $10, $11,
         'MOVEMENT_REVERSAL', $12, $12, $13, $14, $15
       ) RETURNING *;`,
      [
        organizationId,
        orig.center_id,
        orig.tank_id,
        orig.batch_id,
        revDir,
        fromMilli(qtyMilli),
        orig.measurement_unit,
        nextCurrNum,
        orig.unit_cost,
        orig.total_cost_value,
        orig.cost_basis_known,
        orig.id,
        input.reason.trim(),
        idempKey,
        actor.userId,
      ]
    );

    await tx.query(
      `UPDATE milk_inventory_movements SET is_reversed = TRUE, reversed_by_movement_id = $1 WHERE id = $2;`,
      [revRes.rows[0].id, orig.id]
    );

    return {
      reversalMovement: mapMovementRow({ ...revRes.rows[0], tank_code: tank.tank_code, tank_name: tank.tank_name }),
      tank: mapTankRow(updTank.rows[0]),
      isReplay: false,
    };
  }

  public async reverseMovement(
    organizationId: string,
    actor: MilkInventoryActor,
    input: {
      movementId: string;
      reason: string;
      idempotencyKey?: string;
    }
  ): Promise<{ reversalMovement: MilkMovementDTO; tank: MilkTankDTO }> {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const out = await db.withTransaction((tx) => this.reverseMovementInTx(tx, organizationId, actor, input));
    return { reversalMovement: out.reversalMovement, tank: out.tank };
  }

  public async listBatches(
    organizationId: string,
    filters: { tankId?: string; centerId?: string; allowedCenterIds?: string[]; qualityStatus?: string; limit?: number } = {}
  ): Promise<MilkBatchDTO[]> {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const params: any[] = [organizationId];
    const where = ['mb.organization_id = $1'];
    if (filters.tankId) {
      assertUuid(filters.tankId, 'tankId');
      params.push(filters.tankId);
      where.push(`mb.tank_id = $${params.length}`);
    }
    appendInventoryCenterFilter('mb.center_id', filters.centerId, filters.allowedCenterIds, params, where);
    if (filters.qualityStatus) {
      params.push(filters.qualityStatus.trim().toUpperCase());
      where.push(`mb.quality_status = $${params.length}`);
    }
    params.push(Math.min(filters.limit || 100, 250));

    const res = await db.query(
      `SELECT mb.*, mt.tank_code, mt.tank_name
       FROM milk_batches mb
       JOIN milk_tanks mt ON mt.id = mb.tank_id
       WHERE ${where.join(' AND ')}
       ORDER BY mb.created_at DESC
       LIMIT $${params.length};`,
      params
    );
    return res.rows.map(mapBatchRow);
  }

  public async listMovements(
    organizationId: string,
    filters: { tankId?: string; centerId?: string; allowedCenterIds?: string[]; movementType?: string; limit?: number } = {}
  ): Promise<MilkMovementDTO[]> {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const params: any[] = [organizationId];
    const where = ['m.organization_id = $1'];
    if (filters.tankId) {
      assertUuid(filters.tankId, 'tankId');
      params.push(filters.tankId);
      where.push(`m.tank_id = $${params.length}`);
    }
    appendInventoryCenterFilter('m.center_id', filters.centerId, filters.allowedCenterIds, params, where);
    if (filters.movementType) {
      params.push(filters.movementType.trim().toUpperCase());
      where.push(`m.movement_type = $${params.length}`);
    }
    params.push(Math.min(filters.limit || 150, 500));

    const res = await db.query(
      `SELECT m.*, mt.tank_code, mt.tank_name, mb.batch_code
       FROM milk_inventory_movements m
       JOIN milk_tanks mt ON mt.id = m.tank_id
       LEFT JOIN milk_batches mb ON mb.id = m.batch_id
       WHERE ${where.join(' AND ')}
       ORDER BY m.occurred_at DESC, m.created_at DESC
       LIMIT $${params.length};`,
      params
    );
    return res.rows.map(mapMovementRow);
  }

  public async getReconciliationSummary(organizationId: string, centerId?: string, allowedCenterIds?: string[]) {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const params: any[] = [organizationId];
    const where = ['mt.organization_id = $1'];
    appendInventoryCenterFilter('mt.center_id', centerId, allowedCenterIds, params, where);

    const tanksRes = await db.query(
      `SELECT mt.*, dc.name AS center_name
       FROM milk_tanks mt
       JOIN dairy_centers dc ON dc.id = mt.center_id
       WHERE ${where.join(' AND ')}
       ORDER BY mt.tank_code ASC;`,
      params
    );

    const [movRes, batchRes] = await Promise.all([
      db.query(
        `SELECT m.tank_id, m.direction, m.movement_type, m.quantity, m.total_cost_value, m.is_reversed
         FROM milk_inventory_movements m
         WHERE m.organization_id = $1;`,
        [organizationId]
      ),
      db.query(
        `SELECT tank_id, available_quantity
         FROM milk_batches
         WHERE organization_id = $1;`,
        [organizationId]
      ),
    ]);

    const batchByTank = new Map<string, bigint>();
    for (const b of batchRes.rows) {
      batchByTank.set(b.tank_id, (batchByTank.get(b.tank_id) ?? 0n) + toMilli(b.available_quantity));
    }

    const byTank = new Map<
      string,
      { inflowMilli: bigint; outflowMilli: bigint; wastageMilli: bigint; wastageCostPaise: bigint }
    >();
    for (const m of movRes.rows) {
      const entry = byTank.get(m.tank_id) || {
        inflowMilli: 0n,
        outflowMilli: 0n,
        wastageMilli: 0n,
        wastageCostPaise: 0n,
      };
      const qM = toMilli(m.quantity);
      if (m.direction === 'IN') {
        entry.inflowMilli += qM;
      } else if (m.direction === 'OUT') {
        entry.outflowMilli += qM;
      }
      if (m.movement_type === 'WASTAGE_LOSS' && !m.is_reversed) {
        entry.wastageMilli += qM;
        entry.wastageCostPaise += toScaledInt(Number(m.total_cost_value || 0), 2);
      }
      byTank.set(m.tank_id, entry);
    }

    const reconciledTanks = tanksRes.rows.map((t) => {
      const stats = byTank.get(t.id) || {
        inflowMilli: 0n,
        outflowMilli: 0n,
        wastageMilli: 0n,
        wastageCostPaise: 0n,
      };
      const ledgerBookMilli = stats.inflowMilli - stats.outflowMilli;
      const storedCurrMilli = toMilli(t.current_quantity);
      const batchAvailMilli = batchByTank.get(t.id) ?? 0n;
      const isBalanced = ledgerBookMilli === storedCurrMilli;
      const isBatchBalanced = batchAvailMilli === storedCurrMilli;
      return {
        ...mapTankRow(t),
        totalInflow: fromMilli(stats.inflowMilli),
        totalOutflow: fromMilli(stats.outflowMilli),
        ledgerExpectedBalance: fromMilli(ledgerBookMilli),
        batchExpectedBalance: fromMilli(batchAvailMilli),
        tankBatchDiscrepancy: fromMilli(storedCurrMilli - batchAvailMilli),
        isBatchReconciled: isBatchBalanced,
        totalWastageQuantity: fromMilli(stats.wastageMilli),
        totalWastageCost: Number(stats.wastageCostPaise) / 100,
        isReconciled: isBalanced,
        discrepancyQuantity: fromMilli(storedCurrMilli - ledgerBookMilli),
      };
    });

    return {
      tanks: reconciledTanks,
      allReconciled: reconciledTanks.every((t) => t.isReconciled),
      allBatchesReconciled: reconciledTanks.every((t) => t.isBatchReconciled),
    };
  }
}

export const milkInventoryService = new MilkInventoryService();
