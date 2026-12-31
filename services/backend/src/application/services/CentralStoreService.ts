import crypto from 'node:crypto';
import {
  CENTRAL_PRODUCT_VISIBILITIES,
  DEFAULT_STORE_CATEGORIES,
  PRODUCT_AVAILABILITY_STATUSES,
  PRODUCT_UNITS,
  roundHalfUp,
  type CentralInventoryLocationDTO,
  type CentralProductVisibility,
  type CentralStoreProductDTO,
  type ProductAvailabilityStatus,
  type ProductUnit,
  type StoreCategoryDTO,
  type StoreInventorySummaryDTO,
  type StoreStockMovementDTO,
  type StoreStockMovementType,
} from '@dfarm/shared-types';
import { db } from '../../infrastructure/database/PostgresPool.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../shared/errors/app-error.js';
import { ProductImageStorage } from './ProductImageStorage.js';
import { logger } from '../../shared/logger/index.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNIT_SET = new Set<string>(PRODUCT_UNITS);
const AVAILABILITY_SET = new Set<string>(PRODUCT_AVAILABILITY_STATUSES);
const VISIBILITY_SET = new Set<string>(CENTRAL_PRODUCT_VISIBILITIES);

function toIso(val: unknown): string {
  if (!val) return new Date(0).toISOString();
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

function assertUuid(val: string, field: string): void {
  if (!UUID_RE.test(String(val || '').trim())) {
    throw new BadRequestError(`Invalid ${field} identifier.`, 'INVALID_UUID');
  }
}

function normalizeSku(raw: string): string {
  const clean = String(raw || '').trim().toUpperCase().replace(/\s+/g, '-');
  if (clean.length < 2 || clean.length > 64 || !/^[A-Z0-9._-]+$/.test(clean)) {
    throw new BadRequestError(
      'SKU must be 2–64 characters containing letters, digits, hyphens, underscores, or dots.',
      'INVALID_SKU'
    );
  }
  return clean;
}

function slugifyCategory(name: string): string {
  const trimmed = String(name || '').trim();
  if (trimmed.length < 2) {
    throw new BadRequestError('Category name must be at least 2 characters.', 'INVALID_CATEGORY');
  }
  const hasNonAscii = /[^\x00-\x7F]/.test(trimmed);
  const ascii = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!hasNonAscii && ascii.length >= 2) {
    return ascii.slice(0, 96);
  }
  const hash = crypto
    .createHash('sha256')
    .update(trimmed.toLowerCase())
    .digest('hex')
    .slice(0, 12);
  if (ascii.length >= 2) {
    return `${ascii.slice(0, 80)}-${hash.slice(0, 8)}`;
  }
  return `cat-${hash}`;
}

async function withControlPlaneTx<T>(fn: (client: any) => Promise<T>): Promise<T> {
  const client = await db.getClient();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {}
    throw err;
  } finally {
    if (typeof client?.release === 'function') {
      client.release();
    }
  }
}

function mapLocationRow(row: any): CentralInventoryLocationDTO {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    locationType: row.location_type,
    isDefault: Boolean(row.is_default),
    isActive: Boolean(row.is_active),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapCategoryRow(row: any): StoreCategoryDTO {
  const storageKey = row.image_storage_key || null;
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description ?? null,
    imageUrl: ProductImageStorage.buildSignedImagePath({
      scope: 'CENTRAL_CATEGORY',
      productId: row.id,
      storageKey,
    }),
    hasImage: Boolean(storageKey),
    imageMimeType: row.image_mime_type ?? null,
    imageOriginalName: row.image_original_name ?? null,
    sortOrder: Number(row.sort_order ?? 0),
    isActive: Boolean(row.is_active),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapProductRow(
  row: any,
  categoryMap?: Map<string, string>,
  locationMap?: Map<string, CentralInventoryLocationDTO>
): CentralStoreProductDTO {
  const stockQty = roundHalfUp(Number(row.stock_quantity ?? 0), 3);
  const lowThreshold = roundHalfUp(Number(row.low_stock_threshold ?? 0), 3);
  const loc = row.location_id && locationMap ? locationMap.get(row.location_id) : undefined;
  const storageKey = row.image_storage_key || null;

  return {
    id: row.id,
    ownershipType: 'DFARM_STORE',
    locationId: row.location_id,
    locationCode: loc?.code ?? null,
    locationName: loc?.name ?? null,
    sku: row.sku,
    name: row.name,
    description: row.description ?? null,
    categoryId: row.category_id ?? null,
    categoryName:
      row.category_id && categoryMap ? categoryMap.get(row.category_id) ?? null : null,
    imageUrl: ProductImageStorage.buildSignedImagePath({
      scope: 'DFARM_STORE',
      productId: row.id,
      storageKey,
    }),
    hasImage: Boolean(storageKey),
    imageMimeType: row.image_mime_type ?? null,
    imageOriginalName: row.image_original_name ?? null,
    sellingPrice: roundHalfUp(Number(row.selling_price ?? 0), 2),
    unit: row.unit as ProductUnit,
    packSize: row.pack_size ?? null,
    stockQuantity: stockQty,
    lowStockThreshold: lowThreshold,
    isLowStock: stockQty > 0 && stockQty <= lowThreshold,
    isOutOfStock: stockQty <= 0,
    availabilityStatus: row.availability_status as ProductAvailabilityStatus,
    visibilityStatus: row.visibility_status as CentralProductVisibility,
    isActive: Boolean(row.is_active),
    version: Number(row.version ?? 1),
    createdBy: row.created_by ?? null,
    updatedBy: row.updated_by ?? null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapMovementRow(row: any): StoreStockMovementDTO {
  return {
    id: row.id,
    productId: row.product_id,
    movementType: row.movement_type as StoreStockMovementType,
    deltaQuantity: roundHalfUp(Number(row.delta_quantity ?? 0), 3),
    balanceBefore: roundHalfUp(Number(row.balance_before ?? 0), 3),
    balanceAfter: roundHalfUp(Number(row.balance_after ?? 0), 3),
    previousVersion: Number(row.previous_version ?? 1),
    newVersion: Number(row.new_version ?? 1),
    reason: row.reason ?? null,
    actorUserId: row.actor_user_id ?? null,
    createdAt: toIso(row.created_at),
  };
}

function computeSummary(products: CentralStoreProductDTO[]): StoreInventorySummaryDTO {
  let activeProducts = 0;
  let inactiveProducts = 0;
  let lowStockProducts = 0;
  let outOfStockProducts = 0;
  for (const p of products) {
    if (p.isActive) activeProducts++;
    else inactiveProducts++;
    if (p.stockQuantity <= 0) outOfStockProducts++;
    else if (p.stockQuantity <= p.lowStockThreshold) lowStockProducts++;
  }
  return {
    totalProducts: products.length,
    activeProducts,
    inactiveProducts,
    lowStockProducts,
    outOfStockProducts,
  };
}

export class CentralStoreService {
  private async ensureSeeds(): Promise<void> {
    await db.query(
      `INSERT INTO central_store_inventory_locations (code, name, location_type, is_default, is_active)
       VALUES ('DFARM_CENTRAL_WAREHOUSE', 'DFarm Central Warehouse', 'WAREHOUSE', TRUE, TRUE)
       ON CONFLICT (code) DO NOTHING;`
    );
    for (const cat of DEFAULT_STORE_CATEGORIES) {
      await db.query(
        `INSERT INTO central_store_categories (slug, name, description, sort_order, is_active)
         VALUES ($1, $2, $3, $4, TRUE)
         ON CONFLICT (slug) DO NOTHING;`,
        [cat.slug, cat.name, cat.description, cat.sortOrder]
      );
    }
  }

  private async recordAudit(
    client: any,
    params: {
      eventType: string;
      productId?: string | null;
      actorUserId?: string | null;
      actorRole?: string | null;
      details?: Record<string, unknown>;
    }
  ): Promise<void> {
    await client.query(
      `INSERT INTO central_store_audit_events (event_type, product_id, actor_user_id, actor_role, details)
       VALUES ($1, $2, $3, $4, $5::jsonb);`,
      [
        params.eventType,
        params.productId || null,
        params.actorUserId || null,
        params.actorRole || null,
        JSON.stringify(params.details || {}),
      ]
    );
  }

  public async listLocations(): Promise<CentralInventoryLocationDTO[]> {
    await this.ensureSeeds();
    const res = await db.query(
      `SELECT * FROM central_store_inventory_locations ORDER BY is_default DESC, name ASC;`
    );
    return res.rows.map(mapLocationRow);
  }

  public async listCategories(): Promise<StoreCategoryDTO[]> {
    await this.ensureSeeds();
    const res = await db.query(
      `SELECT * FROM central_store_categories ORDER BY sort_order ASC, name ASC;`
    );
    return res.rows.map(mapCategoryRow);
  }

  public async createCategory(params: {
    name: string;
    description?: string | null;
    sortOrder?: number;
    actorUserId: string;
    actorRole: string;
  }): Promise<StoreCategoryDTO> {
    const cleanName = String(params.name || '').trim();
    if (cleanName.length < 2 || cleanName.length > 120) {
      throw new BadRequestError('Category name must be between 2 and 120 characters.', 'INVALID_CATEGORY');
    }
    const slug = slugifyCategory(cleanName);
    const existing = await db.query(
      `SELECT id FROM central_store_categories WHERE slug = $1 OR LOWER(name) = LOWER($2) LIMIT 1;`,
      [slug, cleanName]
    );
    if (existing.rows.length > 0) {
      throw new ConflictError(`Central category '${cleanName}' already exists.`, 'DUPLICATE_CATEGORY');
    }
    const res = await db.query(
      `INSERT INTO central_store_categories (slug, name, description, sort_order, is_active)
       VALUES ($1, $2, $3, $4, TRUE)
       RETURNING *;`,
      [
        slug,
        cleanName,
        params.description ? String(params.description).trim() : null,
        Number.isFinite(params.sortOrder) ? Number(params.sortOrder) : 50,
      ]
    );
    await this.recordAudit(db, {
      eventType: 'CENTRAL_CATEGORY_CREATED',
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      details: { slug, name: cleanName },
    });
    return mapCategoryRow(res.rows[0]);
  }

  public async updateCategory(params: {
    categoryId: string;
    name?: string;
    description?: string | null;
    sortOrder?: number;
    isActive?: boolean;
    actorUserId: string;
    actorRole: string;
  }): Promise<StoreCategoryDTO> {
    assertUuid(params.categoryId, 'categoryId');
    const curRes = await db.query(
      `SELECT * FROM central_store_categories WHERE id = $1 LIMIT 1;`,
      [params.categoryId]
    );
    if (curRes.rows.length === 0) {
      throw new NotFoundError('Central Store category not found.', 'CATEGORY_NOT_FOUND');
    }
    const cur = curRes.rows[0];
    const nextName = params.name !== undefined ? String(params.name).trim() : String(cur.name);
    if (nextName.length < 2 || nextName.length > 120) {
      throw new BadRequestError('Category name must be between 2 and 120 characters.', 'INVALID_CATEGORY');
    }
    const nameChanged = nextName.toLowerCase() !== String(cur.name).toLowerCase();
    const nextSlug = nameChanged ? slugifyCategory(nextName) : String(cur.slug);
    if (nameChanged) {
      const dup = await db.query(
        `SELECT id FROM central_store_categories
         WHERE id <> $1 AND (slug = $2 OR LOWER(name) = LOWER($3))
         LIMIT 1;`,
        [params.categoryId, nextSlug, nextName]
      );
      if (dup.rows.length > 0) {
        throw new ConflictError(`Central category '${nextName}' already exists.`, 'DUPLICATE_CATEGORY');
      }
    }
    const nextDescription =
      params.description !== undefined
        ? params.description
          ? String(params.description).trim()
          : null
        : cur.description;
    const nextSortOrder =
      params.sortOrder !== undefined && Number.isFinite(params.sortOrder)
        ? Number(params.sortOrder)
        : Number(cur.sort_order ?? 0);
    const nextIsActive =
      params.isActive !== undefined ? Boolean(params.isActive) : Boolean(cur.is_active);

    const upd = await db.query(
      `UPDATE central_store_categories
       SET slug = $1,
           name = $2,
           description = $3,
           sort_order = $4,
           is_active = $5,
           updated_at = NOW()
       WHERE id = $6
       RETURNING *;`,
      [nextSlug, nextName, nextDescription, nextSortOrder, nextIsActive, params.categoryId]
    );
    await this.recordAudit(db, {
      eventType: 'CENTRAL_CATEGORY_UPDATED',
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      details: { categoryId: params.categoryId, slug: nextSlug, name: nextName, isActive: nextIsActive },
    });
    return mapCategoryRow(upd.rows[0]);
  }

  public async uploadCategoryImage(params: {
    categoryId: string;
    actorUserId: string;
    actorRole: string;
    filename: string;
    mimeType: string;
    contentBase64: string;
  }): Promise<StoreCategoryDTO> {
    assertUuid(params.categoryId, 'categoryId');
    const cur = await db.query(
      `SELECT id FROM central_store_categories WHERE id = $1 LIMIT 1;`,
      [params.categoryId]
    );
    if (cur.rows.length === 0) {
      throw new NotFoundError('Central Store category not found.', 'CATEGORY_NOT_FOUND');
    }

    const stored = await ProductImageStorage.storeProductImage({
      scope: 'CENTRAL_CATEGORY',
      productId: params.categoryId,
      filename: params.filename,
      mimeType: params.mimeType,
      contentBase64: params.contentBase64,
    });

    const upd = await withControlPlaneTx(async (client) => {
      const res = await client.query(
        `UPDATE central_store_categories
         SET image_storage_key = $1,
             image_mime_type = $2,
             image_original_name = $3,
             image_sha256 = $4,
             image_byte_size = $5,
             updated_at = NOW()
         WHERE id = $6
         RETURNING *;`,
        [
          stored.storageKey,
          stored.mimeType,
          stored.originalFilename,
          stored.checksumSha256,
          stored.byteSize,
          params.categoryId,
        ]
      );
      await this.recordAudit(client, {
        eventType: 'CENTRAL_CATEGORY_IMAGE_UPDATED',
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        details: {
          categoryId: params.categoryId,
          mimeType: stored.mimeType,
          byteSize: stored.byteSize,
          provider: stored.provider,
        },
      });
      return res.rows[0];
    });

    logger.info(
      { categoryId: params.categoryId, provider: stored.provider },
      'Central Store category image uploaded'
    );
    return mapCategoryRow(upd);
  }

  public async getSignedCategoryImageBinary(params: {
    categoryId: string;
    token: string;
  }): Promise<{ buffer: Buffer; mimeType: string; filename: string }> {
    assertUuid(params.categoryId, 'categoryId');
    const res = await db.query(
      `SELECT image_storage_key, image_mime_type, image_original_name
       FROM central_store_categories
       WHERE id = $1
       LIMIT 1;`,
      [params.categoryId]
    );
    if (res.rows.length === 0 || !res.rows[0].image_storage_key) {
      throw new NotFoundError('Central Store category image not found.', 'IMAGE_NOT_FOUND');
    }
    const row = res.rows[0];
    const ok = ProductImageStorage.verifySignedImageToken(
      params.token,
      'CENTRAL_CATEGORY',
      params.categoryId,
      row.image_storage_key
    );
    if (!ok) {
      throw new ForbiddenError('Category image link is invalid or expired.', 'INVALID_IMAGE_TOKEN');
    }
    const buffer = await ProductImageStorage.readProductImage(row.image_storage_key);
    return {
      buffer,
      mimeType: row.image_mime_type || 'application/octet-stream',
      filename: row.image_original_name || 'category-image',
    };
  }

  public async listProducts(params: {
    search?: string;
    categoryId?: string;
    availabilityStatus?: string;
    visibilityStatus?: string;
    includeInactive?: boolean;
  }): Promise<{
    products: CentralStoreProductDTO[];
    summary: StoreInventorySummaryDTO;
    categories: StoreCategoryDTO[];
    locations: CentralInventoryLocationDTO[];
  }> {
    const [categories, locations] = await Promise.all([
      this.listCategories(),
      this.listLocations(),
    ]);
    const categoryMap = new Map(categories.map((c) => [c.id, c.name]));
    const locationMap = new Map(locations.map((l) => [l.id, l]));

    const where: string[] = [];
    const args: any[] = [];

    if (params.includeInactive === false) {
      where.push('is_active = TRUE');
    }
    if (params.categoryId) {
      assertUuid(params.categoryId, 'categoryId');
      args.push(params.categoryId);
      where.push(`category_id = $${args.length}`);
    }
    if (params.availabilityStatus && params.availabilityStatus !== 'ALL') {
      const av = String(params.availabilityStatus).toUpperCase();
      if (!AVAILABILITY_SET.has(av)) {
        throw new BadRequestError('Invalid availability status filter.', 'INVALID_AVAILABILITY');
      }
      args.push(av);
      where.push(`availability_status = $${args.length}`);
    }
    if (params.visibilityStatus && params.visibilityStatus !== 'ALL') {
      const vis = String(params.visibilityStatus).toUpperCase();
      if (!VISIBILITY_SET.has(vis)) {
        throw new BadRequestError('Invalid visibility status filter.', 'INVALID_VISIBILITY');
      }
      args.push(vis);
      where.push(`visibility_status = $${args.length}`);
    }

    const sql =
      where.length > 0
        ? `SELECT * FROM central_store_products WHERE ${where.join(' AND ')} ORDER BY created_at DESC;`
        : `SELECT * FROM central_store_products ORDER BY created_at DESC;`;
    const res = await db.query(sql, args);

    const mapped = res.rows.map((r: any) => mapProductRow(r, categoryMap, locationMap));
    const searchClean = String(params.search || '').trim().toLowerCase();
    const products = searchClean
      ? mapped.filter(
          (p) =>
            p.name.toLowerCase().includes(searchClean) ||
            p.sku.toLowerCase().includes(searchClean) ||
            (p.categoryName || '').toLowerCase().includes(searchClean)
        )
      : mapped;

    const allRes = await db.query(`SELECT * FROM central_store_products;`);
    const summary = computeSummary(allRes.rows.map((r: any) => mapProductRow(r, categoryMap, locationMap)));

    return { products, summary, categories, locations };
  }

  public async getProductById(productId: string): Promise<CentralStoreProductDTO> {
    assertUuid(productId, 'productId');
    const res = await db.query(
      `SELECT * FROM central_store_products WHERE id = $1 LIMIT 1;`,
      [productId]
    );
    if (res.rows.length === 0) {
      throw new NotFoundError('Central Store product not found.', 'PRODUCT_NOT_FOUND');
    }
    const [categories, locations] = await Promise.all([
      this.listCategories(),
      this.listLocations(),
    ]);
    return mapProductRow(
      res.rows[0],
      new Map(categories.map((c) => [c.id, c.name])),
      new Map(locations.map((l) => [l.id, l]))
    );
  }

  public async createProduct(params: {
    actorUserId: string;
    actorRole: string;
    name: string;
    sku: string;
    description?: string | null;
    categoryId?: string | null;
    locationId?: string | null;
    sellingPrice: number;
    unit: string;
    packSize?: string | null;
    openingStock?: number;
    lowStockThreshold?: number;
    availabilityStatus?: string;
    visibilityStatus?: string;
    isActive?: boolean;
  }): Promise<CentralStoreProductDTO> {
    await this.ensureSeeds();

    const name = String(params.name || '').trim();
    if (name.length < 2 || name.length > 160) {
      throw new BadRequestError('Product name must be between 2 and 160 characters.', 'INVALID_NAME');
    }
    const sku = normalizeSku(params.sku);
    const price = Number(params.sellingPrice);
    if (!Number.isFinite(price) || price < 0) {
      throw new BadRequestError('Selling price must be a non-negative number.', 'INVALID_PRICE');
    }
    const unit = String(params.unit || '').trim().toUpperCase();
    if (!UNIT_SET.has(unit)) {
      throw new BadRequestError(`Invalid unit '${unit}'. Allowed: ${PRODUCT_UNITS.join(', ')}.`, 'INVALID_UNIT');
    }
    const openingStock = params.openingStock === undefined ? 0 : Number(params.openingStock);
    if (!Number.isFinite(openingStock) || openingStock < 0) {
      throw new BadRequestError('Opening stock cannot be negative.', 'NEGATIVE_STOCK_NOT_ALLOWED');
    }
    const lowStockThreshold =
      params.lowStockThreshold === undefined ? 5 : Number(params.lowStockThreshold);
    if (!Number.isFinite(lowStockThreshold) || lowStockThreshold < 0) {
      throw new BadRequestError('Low stock threshold cannot be negative.', 'INVALID_THRESHOLD');
    }
    const reqAvail = params.availabilityStatus
      ? String(params.availabilityStatus).toUpperCase()
      : openingStock > 0
        ? 'AVAILABLE'
        : 'OUT_OF_STOCK';
    if (!AVAILABILITY_SET.has(reqAvail)) {
      throw new BadRequestError('Invalid availability status.', 'INVALID_AVAILABILITY');
    }
    const effectiveAvail = openingStock <= 0 && reqAvail === 'AVAILABLE' ? 'OUT_OF_STOCK' : reqAvail;

    const visibility = params.visibilityStatus
      ? String(params.visibilityStatus).toUpperCase()
      : 'VISIBLE';
    if (!VISIBILITY_SET.has(visibility)) {
      throw new BadRequestError('Invalid visibility status.', 'INVALID_VISIBILITY');
    }

    const locations = await this.listLocations();
    let targetLocationId = params.locationId ? String(params.locationId).trim() : '';
    if (targetLocationId) {
      assertUuid(targetLocationId, 'locationId');
      if (!locations.some((l) => l.id === targetLocationId && l.isActive)) {
        throw new BadRequestError('Invalid or inactive central inventory location.', 'INVALID_LOCATION');
      }
    } else {
      const def = locations.find((l) => l.isDefault && l.isActive) || locations[0];
      if (!def) {
        throw new BadRequestError('No active central inventory location configured.', 'INVALID_LOCATION');
      }
      targetLocationId = def.id;
    }

    if (params.categoryId) {
      assertUuid(params.categoryId, 'categoryId');
      const catCheck = await db.query(
        `SELECT id FROM central_store_categories WHERE id = $1 LIMIT 1;`,
        [params.categoryId]
      );
      if (catCheck.rows.length === 0) {
        throw new BadRequestError('Selected category does not exist in DFarm Central Store.', 'INVALID_CATEGORY');
      }
    }

    const created = await withControlPlaneTx(async (client) => {
      const dup = await client.query(
        `SELECT id FROM central_store_products WHERE sku = $1 LIMIT 1;`,
        [sku]
      );
      if (dup.rows.length > 0) {
        throw new ConflictError(`Central SKU '${sku}' already exists.`, 'DUPLICATE_SKU');
      }

      const ins = await client.query(
        `INSERT INTO central_store_products (
           ownership_type, location_id, sku, name, description, category_id,
           selling_price, unit, pack_size, stock_quantity, low_stock_threshold,
           availability_status, visibility_status, is_active, version, created_by, updated_by
         )
         VALUES ('DFARM_STORE', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 1, $14, $14)
         RETURNING *;`,
        [
          targetLocationId,
          sku,
          name,
          params.description ? String(params.description).trim() : null,
          params.categoryId || null,
          roundHalfUp(price, 2),
          unit,
          params.packSize ? String(params.packSize).trim().slice(0, 60) : null,
          roundHalfUp(openingStock, 3),
          roundHalfUp(lowStockThreshold, 3),
          effectiveAvail,
          visibility,
          params.isActive !== undefined ? Boolean(params.isActive) : true,
          params.actorUserId || null,
        ]
      );
      const row = ins.rows[0];

      await client.query(
        `INSERT INTO central_store_stock_movements (
           product_id, location_id, movement_type, delta_quantity,
           balance_before, balance_after, previous_version, new_version,
           reason, actor_user_id
         )
         VALUES ($1, $2, 'OPENING_STOCK', $3, 0, $3, 1, 1, $4, $5);`,
        [
          row.id,
          targetLocationId,
          roundHalfUp(openingStock, 3),
          'Initial central warehouse opening stock',
          params.actorUserId || null,
        ]
      );

      await this.recordAudit(client, {
        eventType: 'CENTRAL_PRODUCT_CREATED',
        productId: row.id,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        details: { sku, name, sellingPrice: roundHalfUp(price, 2), locationId: targetLocationId },
      });

      return row;
    });

    const categories = await this.listCategories();
    return mapProductRow(
      created,
      new Map(categories.map((c) => [c.id, c.name])),
      new Map(locations.map((l) => [l.id, l]))
    );
  }

  public async updateProduct(params: {
    productId: string;
    actorUserId: string;
    actorRole: string;
    name?: string;
    description?: string | null;
    categoryId?: string | null;
    unit?: string;
    packSize?: string | null;
    lowStockThreshold?: number;
    expectedVersion?: number;
  }): Promise<CentralStoreProductDTO> {
    assertUuid(params.productId, 'productId');

    if (params.categoryId) {
      assertUuid(params.categoryId, 'categoryId');
      const catCheck = await db.query(
        `SELECT id FROM central_store_categories WHERE id = $1 LIMIT 1;`,
        [params.categoryId]
      );
      if (catCheck.rows.length === 0) {
        throw new BadRequestError('Selected category does not exist.', 'INVALID_CATEGORY');
      }
    }

    const updated = await withControlPlaneTx(async (client) => {
      const curRes = await client.query(
        `SELECT * FROM central_store_products WHERE id = $1 LIMIT 1;`,
        [params.productId]
      );
      if (curRes.rows.length === 0) {
        throw new NotFoundError('Central Store product not found.', 'PRODUCT_NOT_FOUND');
      }
      const cur = curRes.rows[0];
      const expectedVersion = params.expectedVersion ?? Number(cur.version);
      if (Number(cur.version) !== Number(expectedVersion)) {
        throw new ConflictError('Product was modified concurrently. Please refresh.', 'CONCURRENT_UPDATE_CONFLICT');
      }

      const nextName = params.name !== undefined ? String(params.name).trim() : cur.name;
      if (nextName.length < 2 || nextName.length > 160) {
        throw new BadRequestError('Product name must be between 2 and 160 characters.', 'INVALID_NAME');
      }
      const nextUnit = params.unit !== undefined ? String(params.unit).trim().toUpperCase() : cur.unit;
      if (!UNIT_SET.has(nextUnit)) {
        throw new BadRequestError(`Invalid unit '${nextUnit}'.`, 'INVALID_UNIT');
      }
      const nextLow =
        params.lowStockThreshold !== undefined
          ? Number(params.lowStockThreshold)
          : Number(cur.low_stock_threshold);
      if (!Number.isFinite(nextLow) || nextLow < 0) {
        throw new BadRequestError('Low stock threshold cannot be negative.', 'INVALID_THRESHOLD');
      }

      const upd = await client.query(
        `UPDATE central_store_products
         SET name = $1,
             description = $2,
             category_id = $3,
             unit = $4,
             pack_size = $5,
             low_stock_threshold = $6,
             version = version + 1,
             updated_by = $7,
             updated_at = NOW()
         WHERE id = $8 AND version = $9
         RETURNING *;`,
        [
          nextName,
          params.description !== undefined ? (params.description ? String(params.description).trim() : null) : cur.description,
          params.categoryId !== undefined ? (params.categoryId || null) : cur.category_id,
          nextUnit,
          params.packSize !== undefined ? (params.packSize ? String(params.packSize).trim().slice(0, 60) : null) : cur.pack_size,
          roundHalfUp(nextLow, 3),
          params.actorUserId || null,
          params.productId,
          expectedVersion,
        ]
      );
      if (upd.rows.length === 0) {
        throw new ConflictError('Product update conflicted concurrently.', 'CONCURRENT_UPDATE_CONFLICT');
      }
      await this.recordAudit(client, {
        eventType: 'CENTRAL_PRODUCT_UPDATED',
        productId: params.productId,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        details: { name: nextName, unit: nextUnit },
      });
      return upd.rows[0];
    });

    const [categories, locations] = await Promise.all([
      this.listCategories(),
      this.listLocations(),
    ]);
    return mapProductRow(
      updated,
      new Map(categories.map((c) => [c.id, c.name])),
      new Map(locations.map((l) => [l.id, l]))
    );
  }

  public async updatePrice(params: {
    productId: string;
    actorUserId: string;
    actorRole: string;
    sellingPrice: number;
    expectedVersion?: number;
  }): Promise<CentralStoreProductDTO> {
    assertUuid(params.productId, 'productId');
    const price = Number(params.sellingPrice);
    if (!Number.isFinite(price) || price < 0) {
      throw new BadRequestError('Selling price must be a non-negative number.', 'INVALID_PRICE');
    }

    const updated = await withControlPlaneTx(async (client) => {
      const curRes = await client.query(
        `SELECT * FROM central_store_products WHERE id = $1 LIMIT 1;`,
        [params.productId]
      );
      if (curRes.rows.length === 0) {
        throw new NotFoundError('Central Store product not found.', 'PRODUCT_NOT_FOUND');
      }
      const cur = curRes.rows[0];
      const expectedVersion = params.expectedVersion ?? Number(cur.version);
      if (Number(cur.version) !== Number(expectedVersion)) {
        throw new ConflictError('Concurrent price update conflict.', 'CONCURRENT_UPDATE_CONFLICT');
      }
      const upd = await client.query(
        `UPDATE central_store_products
         SET selling_price = $1,
             version = version + 1,
             updated_by = $2,
             updated_at = NOW()
         WHERE id = $3 AND version = $4
         RETURNING *;`,
        [roundHalfUp(price, 2), params.actorUserId || null, params.productId, expectedVersion]
      );
      if (upd.rows.length === 0) {
        throw new ConflictError('Concurrent price update conflict.', 'CONCURRENT_UPDATE_CONFLICT');
      }
      await this.recordAudit(client, {
        eventType: 'CENTRAL_PRODUCT_PRICE_UPDATED',
        productId: params.productId,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        details: { previousPrice: Number(cur.selling_price), newPrice: roundHalfUp(price, 2) },
      });
      return upd.rows[0];
    });

    const [categories, locations] = await Promise.all([
      this.listCategories(),
      this.listLocations(),
    ]);
    return mapProductRow(
      updated,
      new Map(categories.map((c) => [c.id, c.name])),
      new Map(locations.map((l) => [l.id, l]))
    );
  }

  public async adjustStock(params: {
    productId: string;
    actorUserId: string;
    actorRole: string;
    mode: 'SET' | 'DELTA';
    quantity: number;
    expectedVersion: number;
    reason?: string | null;
  }): Promise<CentralStoreProductDTO> {
    assertUuid(params.productId, 'productId');
    const qty = Number(params.quantity);
    if (!Number.isFinite(qty)) {
      throw new BadRequestError('Stock quantity must be a valid number.', 'INVALID_QUANTITY');
    }
    const expectedVersion = Number(params.expectedVersion);
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
      throw new BadRequestError('Valid expectedVersion integer is required.', 'VERSION_REQUIRED');
    }

    const updated = await withControlPlaneTx(async (client) => {
      const curRes = await client.query(
        `SELECT * FROM central_store_products WHERE id = $1 LIMIT 1;`,
        [params.productId]
      );
      if (curRes.rows.length === 0) {
        throw new NotFoundError('Central Store product not found.', 'PRODUCT_NOT_FOUND');
      }
      const cur = curRes.rows[0];
      const currentVersion = Number(cur.version);
      if (currentVersion !== expectedVersion) {
        throw new ConflictError(
          `Central stock version conflict (expected ${expectedVersion}, current ${currentVersion}).`,
          'CONCURRENT_STOCK_CONFLICT'
        );
      }

      const balanceBefore = roundHalfUp(Number(cur.stock_quantity ?? 0), 3);
      const balanceAfter = roundHalfUp(
        params.mode === 'SET' ? qty : balanceBefore + qty,
        3
      );
      if (balanceAfter < 0) {
        throw new BadRequestError(
          `Central stock cannot become negative (current: ${balanceBefore}, requested result: ${balanceAfter}).`,
          'NEGATIVE_STOCK_NOT_ALLOWED'
        );
      }

      const delta = roundHalfUp(balanceAfter - balanceBefore, 3);
      const movementType: StoreStockMovementType =
        params.mode === 'SET'
          ? 'SET_STOCK'
          : delta > 0
            ? 'STOCK_IN'
            : delta < 0
              ? 'STOCK_OUT'
              : 'ADJUSTMENT';

      let nextAvailability = String(cur.availability_status);
      if (balanceAfter <= 0 && nextAvailability === 'AVAILABLE') {
        nextAvailability = 'OUT_OF_STOCK';
      } else if (balanceAfter > 0 && nextAvailability === 'OUT_OF_STOCK') {
        nextAvailability = 'AVAILABLE';
      }

      const upd = await client.query(
        `UPDATE central_store_products
         SET stock_quantity = $1,
             availability_status = $2,
             version = version + 1,
             updated_by = $3,
             updated_at = NOW()
         WHERE id = $4 AND version = $5
         RETURNING *;`,
        [balanceAfter, nextAvailability, params.actorUserId || null, params.productId, expectedVersion]
      );
      if (upd.rows.length === 0) {
        throw new ConflictError('Concurrent central stock modification detected.', 'CONCURRENT_STOCK_CONFLICT');
      }
      const nextRow = upd.rows[0];

      await client.query(
        `INSERT INTO central_store_stock_movements (
           product_id, location_id, movement_type, delta_quantity,
           balance_before, balance_after, previous_version, new_version,
           reason, actor_user_id
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10);`,
        [
          params.productId,
          cur.location_id,
          movementType,
          delta,
          balanceBefore,
          balanceAfter,
          currentVersion,
          Number(nextRow.version),
          params.reason ? String(params.reason).trim().slice(0, 250) : null,
          params.actorUserId || null,
        ]
      );

      await this.recordAudit(client, {
        eventType: 'CENTRAL_PRODUCT_STOCK_ADJUSTED',
        productId: params.productId,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        details: { movementType, delta, balanceBefore, balanceAfter },
      });

      return nextRow;
    });

    const [categories, locations] = await Promise.all([
      this.listCategories(),
      this.listLocations(),
    ]);
    return mapProductRow(
      updated,
      new Map(categories.map((c) => [c.id, c.name])),
      new Map(locations.map((l) => [l.id, l]))
    );
  }

  public async updateAvailability(params: {
    productId: string;
    actorUserId: string;
    actorRole: string;
    availabilityStatus: string;
  }): Promise<CentralStoreProductDTO> {
    assertUuid(params.productId, 'productId');
    const av = String(params.availabilityStatus || '').toUpperCase();
    if (!AVAILABILITY_SET.has(av)) {
      throw new BadRequestError('Invalid availability status.', 'INVALID_AVAILABILITY');
    }
    const upd = await withControlPlaneTx(async (client) => {
      const res = await client.query(
        `UPDATE central_store_products
         SET availability_status = $1,
             version = version + 1,
             updated_by = $2,
             updated_at = NOW()
         WHERE id = $3
         RETURNING *;`,
        [av, params.actorUserId || null, params.productId]
      );
      if (res.rows.length === 0) {
        throw new NotFoundError('Central Store product not found.', 'PRODUCT_NOT_FOUND');
      }
      await this.recordAudit(client, {
        eventType: 'CENTRAL_PRODUCT_AVAILABILITY_UPDATED',
        productId: params.productId,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        details: { availabilityStatus: av },
      });
      return res.rows[0];
    });
    const [categories, locations] = await Promise.all([
      this.listCategories(),
      this.listLocations(),
    ]);
    return mapProductRow(
      upd,
      new Map(categories.map((c) => [c.id, c.name])),
      new Map(locations.map((l) => [l.id, l]))
    );
  }

  public async updateVisibility(params: {
    productId: string;
    actorUserId: string;
    actorRole: string;
    visibilityStatus: string;
  }): Promise<CentralStoreProductDTO> {
    assertUuid(params.productId, 'productId');
    const vis = String(params.visibilityStatus || '').toUpperCase();
    if (!VISIBILITY_SET.has(vis)) {
      throw new BadRequestError('Invalid visibility status. Allowed: VISIBLE, HIDDEN.', 'INVALID_VISIBILITY');
    }
    const upd = await withControlPlaneTx(async (client) => {
      const res = await client.query(
        `UPDATE central_store_products
         SET visibility_status = $1,
             version = version + 1,
             updated_by = $2,
             updated_at = NOW()
         WHERE id = $3
         RETURNING *;`,
        [vis, params.actorUserId || null, params.productId]
      );
      if (res.rows.length === 0) {
        throw new NotFoundError('Central Store product not found.', 'PRODUCT_NOT_FOUND');
      }
      await this.recordAudit(client, {
        eventType: 'CENTRAL_PRODUCT_VISIBILITY_UPDATED',
        productId: params.productId,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        details: { visibilityStatus: vis },
      });
      return res.rows[0];
    });
    const [categories, locations] = await Promise.all([
      this.listCategories(),
      this.listLocations(),
    ]);
    return mapProductRow(
      upd,
      new Map(categories.map((c) => [c.id, c.name])),
      new Map(locations.map((l) => [l.id, l]))
    );
  }

  public async updateActiveStatus(params: {
    productId: string;
    actorUserId: string;
    actorRole: string;
    isActive: boolean;
  }): Promise<CentralStoreProductDTO> {
    assertUuid(params.productId, 'productId');
    const upd = await withControlPlaneTx(async (client) => {
      const res = await client.query(
        `UPDATE central_store_products
         SET is_active = $1,
             version = version + 1,
             updated_by = $2,
             updated_at = NOW()
         WHERE id = $3
         RETURNING *;`,
        [Boolean(params.isActive), params.actorUserId || null, params.productId]
      );
      if (res.rows.length === 0) {
        throw new NotFoundError('Central Store product not found.', 'PRODUCT_NOT_FOUND');
      }
      await this.recordAudit(client, {
        eventType: params.isActive ? 'CENTRAL_PRODUCT_ACTIVATED' : 'CENTRAL_PRODUCT_DEACTIVATED',
        productId: params.productId,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        details: { isActive: Boolean(params.isActive) },
      });
      return res.rows[0];
    });
    const [categories, locations] = await Promise.all([
      this.listCategories(),
      this.listLocations(),
    ]);
    return mapProductRow(
      upd,
      new Map(categories.map((c) => [c.id, c.name])),
      new Map(locations.map((l) => [l.id, l]))
    );
  }

  public async uploadProductImage(params: {
    productId: string;
    actorUserId: string;
    actorRole: string;
    filename: string;
    mimeType: string;
    contentBase64: string;
  }): Promise<CentralStoreProductDTO> {
    assertUuid(params.productId, 'productId');
    const cur = await db.query(
      `SELECT id FROM central_store_products WHERE id = $1 LIMIT 1;`,
      [params.productId]
    );
    if (cur.rows.length === 0) {
      throw new NotFoundError('Central Store product not found.', 'PRODUCT_NOT_FOUND');
    }

    const stored = await ProductImageStorage.storeProductImage({
      scope: 'DFARM_STORE',
      productId: params.productId,
      filename: params.filename,
      mimeType: params.mimeType,
      contentBase64: params.contentBase64,
    });

    const upd = await withControlPlaneTx(async (client) => {
      const res = await client.query(
        `UPDATE central_store_products
         SET image_storage_key = $1,
             image_mime_type = $2,
             image_original_name = $3,
             image_sha256 = $4,
             image_byte_size = $5,
             version = version + 1,
             updated_by = $6,
             updated_at = NOW()
         WHERE id = $7
         RETURNING *;`,
        [
          stored.storageKey,
          stored.mimeType,
          stored.originalFilename,
          stored.checksumSha256,
          stored.byteSize,
          params.actorUserId || null,
          params.productId,
        ]
      );
      await this.recordAudit(client, {
        eventType: 'CENTRAL_PRODUCT_IMAGE_UPDATED',
        productId: params.productId,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        details: { mimeType: stored.mimeType, byteSize: stored.byteSize, provider: stored.provider },
      });
      return res.rows[0];
    });
    logger.info(
      { productId: params.productId, provider: stored.provider },
      'Central Store product image uploaded'
    );
    const [categories, locations] = await Promise.all([
      this.listCategories(),
      this.listLocations(),
    ]);
    return mapProductRow(
      upd,
      new Map(categories.map((c) => [c.id, c.name])),
      new Map(locations.map((l) => [l.id, l]))
    );
  }

  public async getSignedImageBinary(params: {
    productId: string;
    token: string;
  }): Promise<{ buffer: Buffer; mimeType: string; filename: string }> {
    assertUuid(params.productId, 'productId');
    const res = await db.query(
      `SELECT image_storage_key, image_mime_type, image_original_name
       FROM central_store_products
       WHERE id = $1
       LIMIT 1;`,
      [params.productId]
    );
    if (res.rows.length === 0 || !res.rows[0].image_storage_key) {
      throw new NotFoundError('Central Store product image not found.', 'IMAGE_NOT_FOUND');
    }
    const row = res.rows[0];
    const ok = ProductImageStorage.verifySignedImageToken(
      params.token,
      'DFARM_STORE',
      params.productId,
      row.image_storage_key
    );
    if (!ok) {
      throw new ForbiddenError('Image link is invalid or expired.', 'INVALID_IMAGE_TOKEN');
    }
    const buffer = await ProductImageStorage.readProductImage(row.image_storage_key);
    return {
      buffer,
      mimeType: row.image_mime_type || 'application/octet-stream',
      filename: row.image_original_name || 'central-product-image',
    };
  }

  public async listStockMovements(productId: string): Promise<StoreStockMovementDTO[]> {
    assertUuid(productId, 'productId');
    const check = await db.query(
      `SELECT id FROM central_store_products WHERE id = $1 LIMIT 1;`,
      [productId]
    );
    if (check.rows.length === 0) {
      throw new NotFoundError('Central Store product not found.', 'PRODUCT_NOT_FOUND');
    }
    const res = await db.query(
      `SELECT * FROM central_store_stock_movements
       WHERE product_id = $1
       ORDER BY created_at DESC
       LIMIT 100;`,
      [productId]
    );
    return res.rows.map(mapMovementRow);
  }
}

export const centralStoreService = new CentralStoreService();
