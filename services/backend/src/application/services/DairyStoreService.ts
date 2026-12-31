import {
  DEFAULT_STORE_CATEGORIES,
  PRODUCT_AVAILABILITY_STATUSES,
  PRODUCT_UNITS,
  roundHalfUp,
  type DairyMilkOfferingDTO,
  type DairyStoreAccessDTO,
  type DairyStoreProductDTO,
  type ProductAvailabilityStatus,
  type ProductUnit,
  type StoreCategoryDTO,
  type StoreInventorySummaryDTO,
  type StoreStockMovementDTO,
  type StoreStockMovementType,
} from '@dfarm/shared-types';
import { db } from '../../infrastructure/database/PostgresPool.js';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../shared/errors/app-error.js';
import { dairyMilkSaleService } from './DairyMilkSaleService.js';
import { milkInventoryService } from './MilkInventoryService.js';
import { ProductImageStorage } from './ProductImageStorage.js';
import { logger } from '../../shared/logger/index.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNIT_SET = new Set<string>(PRODUCT_UNITS);
const AVAILABILITY_SET = new Set<string>(PRODUCT_AVAILABILITY_STATUSES);

function toIso(val: unknown): string {
  if (!val) return new Date(0).toISOString();
  if (val instanceof Date) return val.toISOString();
  return String(val);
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

function assertUuid(val: string, field: string): void {
  if (!UUID_RE.test(String(val || '').trim())) {
    throw new BadRequestError(`Invalid ${field} identifier.`, 'INVALID_UUID');
  }
}

function mapProductRow(row: any, categoryMap?: Map<string, string>): DairyStoreProductDTO {
  const stockQty = roundHalfUp(Number(row.stock_quantity ?? 0), 3);
  const lowThreshold = roundHalfUp(Number(row.low_stock_threshold ?? 0), 3);
  const categoryName =
    row.category_name ?? (row.category_id && categoryMap ? categoryMap.get(row.category_id) ?? null : null);
  const storageKey = row.image_storage_key || null;

  return {
    id: row.id,
    ownershipType: 'DAIRY_STORE',
    organizationId: row.organization_id,
    sku: row.sku,
    name: row.name,
    description: row.description ?? null,
    categoryId: row.category_id ?? null,
    categoryName,
    imageUrl: ProductImageStorage.buildSignedImagePath({
      scope: 'DAIRY_STORE',
      productId: row.id,
      organizationId: row.organization_id,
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

function computeSummary(products: DairyStoreProductDTO[]): StoreInventorySummaryDTO {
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

export class DairyStoreService {
  /**
   * Reads authoritative Dairy status and `has_own_shop` from the control-plane database.
   * Never trusts any client-supplied value.
   */
  public async getDairyShopState(
    organizationId: string
  ): Promise<{ id: string; status: string; hasOwnShop: boolean }> {
    assertUuid(organizationId, 'organizationId');
    const res = await db.query(
      `SELECT id, status, COALESCE(has_own_shop, FALSE) AS has_own_shop
       FROM organizations
       WHERE id = $1
       LIMIT 1;`,
      [organizationId]
    );
    if (res.rows.length === 0) {
      throw new NotFoundError('Dairy organization not found.', 'DAIRY_NOT_FOUND');
    }
    const row = res.rows[0];
    return {
      id: row.id,
      status: String(row.status || '').toUpperCase(),
      hasOwnShop: row.has_own_shop === true,
    };
  }

  public async getAccess(params: {
    organizationId: string;
    canReadPermission: boolean;
    canManagePermission: boolean;
  }): Promise<DairyStoreAccessDTO> {
    const state = await this.getDairyShopState(params.organizationId);
    const isActive = state.status === 'ACTIVE';
    const shopEnabled = isActive && state.hasOwnShop;
    return {
      organizationId: state.id,
      hasOwnShop: state.hasOwnShop,
      canRead: shopEnabled && (params.canReadPermission || params.canManagePermission),
      canManage: shopEnabled && params.canManagePermission,
      dairyStatus: state.status,
    };
  }

  public async requireShopEnabled(organizationId: string): Promise<void> {
    const state = await this.getDairyShopState(organizationId);
    if (state.status !== 'ACTIVE') {
      throw new ForbiddenError(
        `Dairy organization is not active (status: ${state.status}). Dairy Store management is unavailable.`,
        'DAIRY_NOT_ACTIVE'
      );
    }
    if (!state.hasOwnShop) {
      throw new ForbiddenError(
        'This Dairy does not have its own shop enabled. Only milk sales and DFarm Store apply.',
        'DAIRY_SHOP_NOT_ENABLED'
      );
    }
  }

  /**
   * Read-only projection of Dairy Milk offerings (`DAIRY_MILK`).
   * Works identically for BOTH `hasOwnShop = true` and `hasOwnShop = false`.
   * Rates strictly originate from `dairy_sales_rate_configs`; available stock derives from `milk_tanks`.
   */
  public async listMilkOfferings(organizationId: string): Promise<DairyMilkOfferingDTO[]> {
    assertUuid(organizationId, 'organizationId');
    await this.getDairyShopState(organizationId);

    const rates = await dairyMilkSaleService.getActiveSalesRates(organizationId).catch(() => []);
    const tanks = await milkInventoryService.listTanks(organizationId).catch(() => []);

    const rateByCategory = new Map<string, (typeof rates)[number]>();
    for (const r of rates) {
      rateByCategory.set(String(r.milkCategory).toUpperCase(), r);
    }

    const stockByCategory = new Map<string, { qty: number; unit: 'LITERS' | 'KG' }>();
    for (const t of tanks) {
      const cat = String(t.milkCategory || '').toUpperCase();
      const prev = stockByCategory.get(cat);
      stockByCategory.set(cat, {
        qty: roundHalfUp((prev?.qty ?? 0) + Number(t.availableQuantity || 0), 3),
        unit: t.measurementUnit === 'KG' ? 'KG' : 'LITERS',
      });
    }

    const categories: ('COW' | 'BUFFALO' | 'MIXED')[] = ['COW', 'BUFFALO'];
    if (rateByCategory.has('MIXED') || stockByCategory.has('MIXED')) {
      categories.push('MIXED');
    }

    return categories.map((cat) => {
      const rate = rateByCategory.get(cat);
      const stock = stockByCategory.get(cat);
      const displayName =
        cat === 'COW' ? 'Cow Milk' : cat === 'BUFFALO' ? 'Buffalo Milk' : 'Mixed Milk';
      return {
        ownershipType: 'DAIRY_MILK',
        organizationId,
        milkCategory: cat,
        displayName,
        ratePerLiter: rate ? roundHalfUp(Number(rate.ratePerLiter), 2) : null,
        pricingMode: rate ? rate.pricingMode : null,
        rateConfigId: rate ? rate.id : null,
        availableStockQuantity: stock ? stock.qty : 0,
        measurementUnit: stock ? stock.unit : 'LITERS',
        hasActiveRate: Boolean(rate),
        alwaysDairyOffered: true,
        fulfillmentOwner: 'DAIRY',
        note: 'Derived read-only from approved Dairy Sales Rates and Milk Tank Inventory.',
      };
    });
  }

  private async ensureCentralCategorySeeds(): Promise<any[]> {
    let centralRes = await db.query(
      `SELECT * FROM central_store_categories ORDER BY sort_order ASC, name ASC;`
    );
    if (centralRes.rows.length === 0) {
      for (const cat of DEFAULT_STORE_CATEGORIES) {
        await db.query(
          `INSERT INTO central_store_categories (slug, name, description, sort_order, is_active)
           VALUES ($1, $2, $3, $4, TRUE)
           ON CONFLICT (slug) DO NOTHING;`,
          [cat.slug, cat.name, cat.description, cat.sortOrder]
        );
      }
      centralRes = await db.query(
        `SELECT * FROM central_store_categories ORDER BY sort_order ASC, name ASC;`
      );
    }
    return centralRes.rows;
  }

  /**
   * Synchronizes canonical Super Admin-managed categories (`central_store_categories`)
   * into the tenant's `dairy_store_categories` table so foreign keys remain intact while
   * exposing Super Admin's category images and active status as the single source of truth.
   */
  private async syncCentralCategoriesToTenant(organizationId: string): Promise<{
    categories: StoreCategoryDTO[];
    allTenantCategoryNames: Map<string, string>;
    centralIdToTenantId: Map<string, string>;
  }> {
    const centralRows = await this.ensureCentralCategorySeeds();
    const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
    const tenantRes = await tenantDb.query(
      `SELECT * FROM dairy_store_categories
       WHERE organization_id = $1
       ORDER BY sort_order ASC, name ASC;`,
      [organizationId]
    );

    const tenantById = new Map<string, any>();
    const tenantBySlug = new Map<string, any>();
    const allTenantCategoryNames = new Map<string, string>();
    for (const row of tenantRes.rows) {
      tenantById.set(row.id, row);
      tenantBySlug.set(String(row.slug), row);
      allTenantCategoryNames.set(row.id, String(row.name));
    }

    const categories: StoreCategoryDTO[] = [];
    const centralIdToTenantId = new Map<string, string>();

    for (const c of centralRows) {
      const slug = String(c.slug);
      const name = String(c.name);
      const description = c.description ?? null;
      const sortOrder = Number(c.sort_order ?? 0);
      const isActive = Boolean(c.is_active);
      const storageKey = c.image_storage_key || null;

      let matched = tenantById.get(c.id) || tenantBySlug.get(slug);
      let tenantRowId: string;

      if (matched) {
        tenantRowId = String(matched.id);
        const slugOwner = tenantBySlug.get(slug);
        const canUpdateSlug = !slugOwner || String(slugOwner.id) === tenantRowId;
        const nextSlug = canUpdateSlug ? slug : String(matched.slug);
        const changed =
          String(matched.slug) !== nextSlug ||
          String(matched.name) !== name ||
          (matched.description ?? null) !== description ||
          Number(matched.sort_order ?? 0) !== sortOrder ||
          Boolean(matched.is_active) !== isActive;
        if (changed) {
          const oldSlug = String(matched.slug);
          await tenantDb.query(
            `UPDATE dairy_store_categories
             SET slug = $1,
                 name = $2,
                 description = $3,
                 sort_order = $4,
                 is_active = $5,
                 updated_at = NOW()
             WHERE id = $6 AND organization_id = $7;`,
            [nextSlug, name, description, sortOrder, isActive, tenantRowId, organizationId]
          );
          if (oldSlug !== nextSlug) {
            tenantBySlug.delete(oldSlug);
          }
          matched = {
            ...matched,
            slug: nextSlug,
            name,
            description,
            sort_order: sortOrder,
            is_active: isActive,
          };
          tenantById.set(tenantRowId, matched);
          tenantBySlug.set(nextSlug, matched);
        }
        allTenantCategoryNames.set(tenantRowId, name);
      } else {
        const ins = await tenantDb.query(
          `INSERT INTO dairy_store_categories (id, organization_id, slug, name, description, sort_order, is_active)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING *;`,
          [c.id, organizationId, slug, name, description, sortOrder, isActive]
        );
        const inserted = ins.rows[0] || {
          id: c.id,
          slug,
          name,
          description,
          sort_order: sortOrder,
          is_active: isActive,
          created_at: c.created_at,
          updated_at: c.updated_at,
        };
        tenantRowId = String(inserted.id);
        tenantById.set(tenantRowId, inserted);
        tenantBySlug.set(slug, inserted);
        allTenantCategoryNames.set(tenantRowId, name);
      }

      centralIdToTenantId.set(String(c.id), tenantRowId);
      categories.push({
        id: tenantRowId,
        slug,
        name,
        description,
        imageUrl: ProductImageStorage.buildSignedImagePath({
          scope: 'CENTRAL_CATEGORY',
          productId: c.id,
          storageKey,
        }),
        hasImage: Boolean(storageKey),
        imageMimeType: c.image_mime_type ?? null,
        imageOriginalName: c.image_original_name ?? null,
        sortOrder,
        isActive,
        createdAt: toIso(c.created_at),
        updatedAt: toIso(c.updated_at),
      });
    }

    categories.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
    return { categories, allTenantCategoryNames, centralIdToTenantId };
  }

  private async resolveTenantCategoryId(
    organizationId: string,
    rawCategoryId: string
  ): Promise<string> {
    assertUuid(rawCategoryId, 'categoryId');
    const synced = await this.syncCentralCategoriesToTenant(organizationId);
    const fromCentral = synced.centralIdToTenantId.get(rawCategoryId);
    if (fromCentral) return fromCentral;
    if (synced.allTenantCategoryNames.has(rawCategoryId)) {
      return rawCategoryId;
    }
    throw new BadRequestError(
      'Selected category does not exist. Categories are managed by Super Admin.',
      'INVALID_CATEGORY'
    );
  }

  public async ensureDefaultCategories(organizationId: string): Promise<StoreCategoryDTO[]> {
    const synced = await this.syncCentralCategoriesToTenant(organizationId);
    return synced.categories;
  }

  public async listCategories(organizationId: string): Promise<StoreCategoryDTO[]> {
    await this.requireShopEnabled(organizationId);
    const synced = await this.syncCentralCategoriesToTenant(organizationId);
    return synced.categories;
  }

  public async createCategory(_params: {
    organizationId: string;
    name: string;
    description?: string | null;
    sortOrder?: number;
  }): Promise<StoreCategoryDTO> {
    throw new ForbiddenError(
      'Product categories can only be created or managed by Super Admin.',
      'SUPER_ADMIN_CATEGORY_ONLY'
    );
  }

  public async updateCategory(_params: {
    organizationId: string;
    categoryId: string;
    name?: string;
    description?: string | null;
    sortOrder?: number;
    isActive?: boolean;
  }): Promise<StoreCategoryDTO> {
    throw new ForbiddenError(
      'Product categories can only be created or managed by Super Admin.',
      'SUPER_ADMIN_CATEGORY_ONLY'
    );
  }

  public async listProducts(params: {
    organizationId: string;
    search?: string;
    categoryId?: string;
    availabilityStatus?: string;
    includeInactive?: boolean;
  }): Promise<{
    products: DairyStoreProductDTO[];
    summary: StoreInventorySummaryDTO;
    categories: StoreCategoryDTO[];
  }> {
    await this.requireShopEnabled(params.organizationId);
    const { categories, allTenantCategoryNames, centralIdToTenantId } =
      await this.syncCentralCategoriesToTenant(params.organizationId);
    const categoryMap = allTenantCategoryNames;

    const tenantDb = await tenantDbManager.getStrictTenantDb(params.organizationId);
    const where = ['organization_id = $1'];
    const args: any[] = [params.organizationId];

    if (params.includeInactive === false) {
      where.push('is_active = TRUE');
    }
    if (params.categoryId) {
      assertUuid(params.categoryId, 'categoryId');
      const filterCatId = centralIdToTenantId.get(params.categoryId) || params.categoryId;
      args.push(filterCatId);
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

    const res = await tenantDb.query(
      `SELECT * FROM dairy_store_products
       WHERE ${where.join(' AND ')}
       ORDER BY created_at DESC;`,
      args
    );

    const allMapped = res.rows.map((r: any) => mapProductRow(r, categoryMap));
    const searchClean = String(params.search || '').trim().toLowerCase();
    const products = searchClean
      ? allMapped.filter(
          (p) =>
            p.name.toLowerCase().includes(searchClean) ||
            p.sku.toLowerCase().includes(searchClean) ||
            (p.categoryName || '').toLowerCase().includes(searchClean)
        )
      : allMapped;

    // Summary reflects all products for this dairy store (ignoring search)
    const allRes = await tenantDb.query(
      `SELECT * FROM dairy_store_products WHERE organization_id = $1;`,
      [params.organizationId]
    );
    const summary = computeSummary(allRes.rows.map((r: any) => mapProductRow(r, categoryMap)));

    return { products, summary, categories };
  }

  public async getProductById(
    organizationId: string,
    productId: string
  ): Promise<DairyStoreProductDTO> {
    await this.requireShopEnabled(organizationId);
    assertUuid(productId, 'productId');

    const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
    const res = await tenantDb.query(
      `SELECT * FROM dairy_store_products
       WHERE id = $1 AND organization_id = $2
       LIMIT 1;`,
      [productId, organizationId]
    );
    if (res.rows.length === 0) {
      throw new NotFoundError('Dairy Store product not found.', 'PRODUCT_NOT_FOUND');
    }
    const { allTenantCategoryNames } = await this.syncCentralCategoriesToTenant(organizationId);
    return mapProductRow(res.rows[0], allTenantCategoryNames);
  }

  public async createProduct(params: {
    organizationId: string;
    actorUserId: string;
    name: string;
    sku: string;
    description?: string | null;
    categoryId?: string | null;
    sellingPrice: number;
    unit: string;
    packSize?: string | null;
    openingStock?: number;
    lowStockThreshold?: number;
    availabilityStatus?: string;
    isActive?: boolean;
  }): Promise<DairyStoreProductDTO> {
    await this.requireShopEnabled(params.organizationId);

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
      throw new BadRequestError(
        `Invalid unit '${unit}'. Allowed: ${PRODUCT_UNITS.join(', ')}.`,
        'INVALID_UNIT'
      );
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

    const requestedAvail = params.availabilityStatus
      ? String(params.availabilityStatus).toUpperCase()
      : openingStock > 0
        ? 'AVAILABLE'
        : 'OUT_OF_STOCK';
    if (!AVAILABILITY_SET.has(requestedAvail)) {
      throw new BadRequestError('Invalid availability status.', 'INVALID_AVAILABILITY');
    }
    const effectiveAvail = openingStock <= 0 && requestedAvail === 'AVAILABLE' ? 'OUT_OF_STOCK' : requestedAvail;
    const isActive = params.isActive !== undefined ? Boolean(params.isActive) : true;

    const tenantDb = await tenantDbManager.getStrictTenantDb(params.organizationId);
    const resolvedCategoryId = params.categoryId
      ? await this.resolveTenantCategoryId(params.organizationId, params.categoryId)
      : null;

    const created = await tenantDb.withTransaction(async (client: any) => {
      const dupCheck = await client.query(
        `SELECT id FROM dairy_store_products WHERE organization_id = $1 AND sku = $2 LIMIT 1;`,
        [params.organizationId, sku]
      );
      if (dupCheck.rows.length > 0) {
        throw new ConflictError(`SKU '${sku}' already exists in this Dairy Store.`, 'DUPLICATE_SKU');
      }

      const ins = await client.query(
        `INSERT INTO dairy_store_products (
           organization_id, ownership_type, sku, name, description, category_id,
           selling_price, unit, pack_size, stock_quantity, low_stock_threshold,
           availability_status, is_active, version, created_by, updated_by
         )
         VALUES ($1, 'DAIRY_STORE', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 1, $13, $13)
         RETURNING *;`,
        [
          params.organizationId,
          sku,
          name,
          params.description ? String(params.description).trim() : null,
          resolvedCategoryId,
          roundHalfUp(price, 2),
          unit,
          params.packSize ? String(params.packSize).trim().slice(0, 60) : null,
          roundHalfUp(openingStock, 3),
          roundHalfUp(lowStockThreshold, 3),
          effectiveAvail,
          isActive,
          params.actorUserId || null,
        ]
      );
      const row = ins.rows[0];

      await client.query(
        `INSERT INTO dairy_store_stock_movements (
           organization_id, product_id, movement_type, delta_quantity,
           balance_before, balance_after, previous_version, new_version,
           reason, actor_user_id
         )
         VALUES ($1, $2, 'OPENING_STOCK', $3, 0, $3, 1, 1, $4, $5);`,
        [
          params.organizationId,
          row.id,
          roundHalfUp(openingStock, 3),
          'Initial product opening stock',
          params.actorUserId || null,
        ]
      );

      return row;
    });

    const { allTenantCategoryNames } = await this.syncCentralCategoriesToTenant(params.organizationId);
    return mapProductRow(created, allTenantCategoryNames);
  }

  public async updateProduct(params: {
    organizationId: string;
    productId: string;
    actorUserId: string;
    name?: string;
    description?: string | null;
    categoryId?: string | null;
    unit?: string;
    packSize?: string | null;
    lowStockThreshold?: number;
    expectedVersion?: number;
  }): Promise<DairyStoreProductDTO> {
    await this.requireShopEnabled(params.organizationId);
    assertUuid(params.productId, 'productId');

    const tenantDb = await tenantDbManager.getStrictTenantDb(params.organizationId);
    const resolvedCategoryId =
      params.categoryId !== undefined
        ? params.categoryId
          ? await this.resolveTenantCategoryId(params.organizationId, params.categoryId)
          : null
        : undefined;

    const updated = await tenantDb.withTransaction(async (client: any) => {
      const curRes = await client.query(
        `SELECT * FROM dairy_store_products WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
        [params.productId, params.organizationId]
      );
      if (curRes.rows.length === 0) {
        throw new NotFoundError('Dairy Store product not found.', 'PRODUCT_NOT_FOUND');
      }
      const cur = curRes.rows[0];
      const expectedVersion = params.expectedVersion ?? Number(cur.version);
      if (Number(cur.version) !== Number(expectedVersion)) {
        throw new ConflictError(
          'Product was updated by another user. Please refresh and retry.',
          'CONCURRENT_UPDATE_CONFLICT'
        );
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

      const res = await client.query(
        `UPDATE dairy_store_products
         SET name = $1,
             description = $2,
             category_id = $3,
             unit = $4,
             pack_size = $5,
             low_stock_threshold = $6,
             version = version + 1,
             updated_by = $7,
             updated_at = NOW()
         WHERE id = $8 AND organization_id = $9 AND version = $10
         RETURNING *;`,
        [
          nextName,
          params.description !== undefined ? (params.description ? String(params.description).trim() : null) : cur.description,
          resolvedCategoryId !== undefined ? resolvedCategoryId : cur.category_id,
          nextUnit,
          params.packSize !== undefined ? (params.packSize ? String(params.packSize).trim().slice(0, 60) : null) : cur.pack_size,
          roundHalfUp(nextLow, 3),
          params.actorUserId || null,
          params.productId,
          params.organizationId,
          expectedVersion,
        ]
      );
      if (res.rows.length === 0) {
        throw new ConflictError(
          'Product was updated concurrently. Please refresh and retry.',
          'CONCURRENT_UPDATE_CONFLICT'
        );
      }
      return res.rows[0];
    });

    const { allTenantCategoryNames } = await this.syncCentralCategoriesToTenant(params.organizationId);
    return mapProductRow(updated, allTenantCategoryNames);
  }

  public async updatePrice(params: {
    organizationId: string;
    productId: string;
    actorUserId: string;
    sellingPrice: number;
    expectedVersion?: number;
  }): Promise<DairyStoreProductDTO> {
    await this.requireShopEnabled(params.organizationId);
    assertUuid(params.productId, 'productId');

    const price = Number(params.sellingPrice);
    if (!Number.isFinite(price) || price < 0) {
      throw new BadRequestError('Selling price must be a non-negative number.', 'INVALID_PRICE');
    }

    const tenantDb = await tenantDbManager.getStrictTenantDb(params.organizationId);
    const updated = await tenantDb.withTransaction(async (client: any) => {
      const curRes = await client.query(
        `SELECT * FROM dairy_store_products WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
        [params.productId, params.organizationId]
      );
      if (curRes.rows.length === 0) {
        throw new NotFoundError('Dairy Store product not found.', 'PRODUCT_NOT_FOUND');
      }
      const cur = curRes.rows[0];
      const expectedVersion = params.expectedVersion ?? Number(cur.version);
      if (Number(cur.version) !== Number(expectedVersion)) {
        throw new ConflictError(
          'Product price update conflicted with a concurrent update. Please refresh.',
          'CONCURRENT_UPDATE_CONFLICT'
        );
      }

      const res = await client.query(
        `UPDATE dairy_store_products
         SET selling_price = $1,
             version = version + 1,
             updated_by = $2,
             updated_at = NOW()
         WHERE id = $3 AND organization_id = $4 AND version = $5
         RETURNING *;`,
        [roundHalfUp(price, 2), params.actorUserId || null, params.productId, params.organizationId, expectedVersion]
      );
      if (res.rows.length === 0) {
        throw new ConflictError('Product price update conflicted concurrently.', 'CONCURRENT_UPDATE_CONFLICT');
      }
      return res.rows[0];
    });

    const { allTenantCategoryNames } = await this.syncCentralCategoriesToTenant(params.organizationId);
    return mapProductRow(updated, allTenantCategoryNames);
  }

  public async adjustStock(params: {
    organizationId: string;
    productId: string;
    actorUserId: string;
    mode: 'SET' | 'DELTA';
    quantity: number;
    expectedVersion: number;
    reason?: string | null;
  }): Promise<DairyStoreProductDTO> {
    await this.requireShopEnabled(params.organizationId);
    assertUuid(params.productId, 'productId');

    const qty = Number(params.quantity);
    if (!Number.isFinite(qty)) {
      throw new BadRequestError('Stock quantity must be a valid number.', 'INVALID_QUANTITY');
    }
    const expectedVersion = Number(params.expectedVersion);
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
      throw new BadRequestError('Valid expectedVersion integer is required for atomic stock updates.', 'VERSION_REQUIRED');
    }

    const tenantDb = await tenantDbManager.getStrictTenantDb(params.organizationId);
    const updated = await tenantDb.withTransaction(async (client: any) => {
      const curRes = await client.query(
        `SELECT * FROM dairy_store_products WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
        [params.productId, params.organizationId]
      );
      if (curRes.rows.length === 0) {
        throw new NotFoundError('Dairy Store product not found.', 'PRODUCT_NOT_FOUND');
      }
      const cur = curRes.rows[0];
      const currentVersion = Number(cur.version);
      if (currentVersion !== expectedVersion) {
        throw new ConflictError(
          `Stock version conflict (expected ${expectedVersion}, current ${currentVersion}). Refresh and retry.`,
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
          `Stock cannot become negative (current: ${balanceBefore}, requested result: ${balanceAfter}).`,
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

      const updRes = await client.query(
        `UPDATE dairy_store_products
         SET stock_quantity = $1,
             availability_status = $2,
             version = version + 1,
             updated_by = $3,
             updated_at = NOW()
         WHERE id = $4 AND organization_id = $5 AND version = $6
         RETURNING *;`,
        [balanceAfter, nextAvailability, params.actorUserId || null, params.productId, params.organizationId, expectedVersion]
      );
      if (updRes.rows.length === 0) {
        throw new ConflictError(
          'Concurrent stock modification detected. Please refresh and retry.',
          'CONCURRENT_STOCK_CONFLICT'
        );
      }
      const nextRow = updRes.rows[0];

      await client.query(
        `INSERT INTO dairy_store_stock_movements (
           organization_id, product_id, movement_type, delta_quantity,
           balance_before, balance_after, previous_version, new_version,
           reason, actor_user_id
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10);`,
        [
          params.organizationId,
          params.productId,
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

      return nextRow;
    });

    const { allTenantCategoryNames } = await this.syncCentralCategoriesToTenant(params.organizationId);
    return mapProductRow(updated, allTenantCategoryNames);
  }

  public async updateAvailability(params: {
    organizationId: string;
    productId: string;
    actorUserId: string;
    availabilityStatus: string;
  }): Promise<DairyStoreProductDTO> {
    await this.requireShopEnabled(params.organizationId);
    assertUuid(params.productId, 'productId');

    const av = String(params.availabilityStatus || '').toUpperCase();
    if (!AVAILABILITY_SET.has(av)) {
      throw new BadRequestError('Invalid availability status.', 'INVALID_AVAILABILITY');
    }

    const tenantDb = await tenantDbManager.getStrictTenantDb(params.organizationId);
    const res = await tenantDb.query(
      `UPDATE dairy_store_products
       SET availability_status = $1,
           version = version + 1,
           updated_by = $2,
           updated_at = NOW()
       WHERE id = $3 AND organization_id = $4
       RETURNING *;`,
      [av, params.actorUserId || null, params.productId, params.organizationId]
    );
    if (res.rows.length === 0) {
      throw new NotFoundError('Dairy Store product not found.', 'PRODUCT_NOT_FOUND');
    }
    const { allTenantCategoryNames } = await this.syncCentralCategoriesToTenant(params.organizationId);
    return mapProductRow(res.rows[0], allTenantCategoryNames);
  }

  public async updateActiveStatus(params: {
    organizationId: string;
    productId: string;
    actorUserId: string;
    isActive: boolean;
  }): Promise<DairyStoreProductDTO> {
    await this.requireShopEnabled(params.organizationId);
    assertUuid(params.productId, 'productId');

    const tenantDb = await tenantDbManager.getStrictTenantDb(params.organizationId);
    const res = await tenantDb.query(
      `UPDATE dairy_store_products
       SET is_active = $1,
           version = version + 1,
           updated_by = $2,
           updated_at = NOW()
       WHERE id = $3 AND organization_id = $4
       RETURNING *;`,
      [Boolean(params.isActive), params.actorUserId || null, params.productId, params.organizationId]
    );
    if (res.rows.length === 0) {
      throw new NotFoundError('Dairy Store product not found.', 'PRODUCT_NOT_FOUND');
    }
    const { allTenantCategoryNames } = await this.syncCentralCategoriesToTenant(params.organizationId);
    return mapProductRow(res.rows[0], allTenantCategoryNames);
  }

  public async uploadProductImage(params: {
    organizationId: string;
    productId: string;
    actorUserId: string;
    filename: string;
    mimeType: string;
    contentBase64: string;
  }): Promise<DairyStoreProductDTO> {
    await this.requireShopEnabled(params.organizationId);
    assertUuid(params.productId, 'productId');

    const tenantDb = await tenantDbManager.getStrictTenantDb(params.organizationId);
    const cur = await tenantDb.query(
      `SELECT id FROM dairy_store_products WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
      [params.productId, params.organizationId]
    );
    if (cur.rows.length === 0) {
      throw new NotFoundError('Dairy Store product not found.', 'PRODUCT_NOT_FOUND');
    }

    const stored = await ProductImageStorage.storeProductImage({
      scope: 'DAIRY_STORE',
      organizationId: params.organizationId,
      productId: params.productId,
      filename: params.filename,
      mimeType: params.mimeType,
      contentBase64: params.contentBase64,
    });

    const upd = await tenantDb.query(
      `UPDATE dairy_store_products
       SET image_storage_key = $1,
           image_mime_type = $2,
           image_original_name = $3,
           image_sha256 = $4,
           image_byte_size = $5,
           version = version + 1,
           updated_by = $6,
           updated_at = NOW()
       WHERE id = $7 AND organization_id = $8
       RETURNING *;`,
      [
        stored.storageKey,
        stored.mimeType,
        stored.originalFilename,
        stored.checksumSha256,
        stored.byteSize,
        params.actorUserId || null,
        params.productId,
        params.organizationId,
      ]
    );
    logger.info(
      { productId: params.productId, orgId: params.organizationId, provider: stored.provider },
      'Dairy Store product image uploaded'
    );
    const { allTenantCategoryNames } = await this.syncCentralCategoriesToTenant(params.organizationId);
    return mapProductRow(upd.rows[0], allTenantCategoryNames);
  }

  public async getSignedImageBinary(params: {
    productId: string;
    token: string;
  }): Promise<{ buffer: Buffer; mimeType: string; filename: string }> {
    assertUuid(params.productId, 'productId');
    const parts = String(params.token || '').split('.');
    if (parts.length !== 2 || !parts[0]) {
      throw new ForbiddenError('Invalid image token.', 'INVALID_IMAGE_TOKEN');
    }
    let organizationId = '';
    try {
      const payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
      organizationId = String(payload?.o || '');
    } catch {
      throw new ForbiddenError('Malformed image token.', 'INVALID_IMAGE_TOKEN');
    }
    if (!UUID_RE.test(organizationId)) {
      throw new ForbiddenError('Invalid image token organization scope.', 'INVALID_IMAGE_TOKEN');
    }

    const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
    const res = await tenantDb.query(
      `SELECT image_storage_key, image_mime_type, image_original_name
       FROM dairy_store_products
       WHERE id = $1 AND organization_id = $2
       LIMIT 1;`,
      [params.productId, organizationId]
    );
    if (res.rows.length === 0 || !res.rows[0].image_storage_key) {
      throw new NotFoundError('Product image not found.', 'IMAGE_NOT_FOUND');
    }
    const row = res.rows[0];
    const ok = ProductImageStorage.verifySignedImageToken(
      params.token,
      'DAIRY_STORE',
      params.productId,
      row.image_storage_key,
      organizationId
    );
    if (!ok) {
      throw new ForbiddenError('Image link is invalid or expired.', 'INVALID_IMAGE_TOKEN');
    }

    const buffer = await ProductImageStorage.readProductImage(row.image_storage_key);
    return {
      buffer,
      mimeType: row.image_mime_type || 'application/octet-stream',
      filename: row.image_original_name || 'product-image',
    };
  }

  public async listStockMovements(
    organizationId: string,
    productId: string
  ): Promise<StoreStockMovementDTO[]> {
    await this.requireShopEnabled(organizationId);
    assertUuid(productId, 'productId');

    const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
    const check = await tenantDb.query(
      `SELECT id FROM dairy_store_products WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
      [productId, organizationId]
    );
    if (check.rows.length === 0) {
      throw new NotFoundError('Dairy Store product not found.', 'PRODUCT_NOT_FOUND');
    }
    const res = await tenantDb.query(
      `SELECT * FROM dairy_store_stock_movements
       WHERE organization_id = $1 AND product_id = $2
       ORDER BY created_at DESC
       LIMIT 100;`,
      [organizationId, productId]
    );
    return res.rows.map(mapMovementRow);
  }
}

export const dairyStoreService = new DairyStoreService();
