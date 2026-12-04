import { Router } from 'express';
import crypto from 'node:crypto';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';
import { ensureAuthorizedSuperAdminInTenantDb, getStrictPaymentTenantDb, } from '../../modules/payments/tenant-payment-context.js';
import { realtimePublisher } from '../../infrastructure/realtime/RealtimeEventPublisher.js';
import { buildBoundedIdempotencyKey } from '../../shared/utils/idempotency.js';
const router = Router();
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function isValidUuid(value) {
    return typeof value === 'string' && UUID_REGEX.test(value.trim());
}
function resolveStrictFeedOrgId(req, res, bodyOrgId) {
    const requestedOrgId = req.headers['x-dairy-tenant-id'] ||
        req.headers['x-dairy-id'] ||
        req.headers['x-organization-id'] ||
        bodyOrgId ||
        req.query['organizationId'];
    if (requestedOrgId &&
        req.user?.organizationId &&
        requestedOrgId !== req.user.organizationId &&
        req.user?.role !== 'SUPER_ADMIN') {
        res.status(403).json({ success: false, error: 'Cross-dairy feed operation blocked.' });
        return null;
    }
    const organizationId = req.user?.role === 'SUPER_ADMIN'
        ? (requestedOrgId || req.user?.organizationId)
        : req.user?.organizationId;
    if (!organizationId || !req.user?.userId) {
        res.status(400).json({ success: false, error: 'Dairy context (organizationId) is required' });
        return null;
    }
    if (tenantDbManager.isPlatformFederationDairy(organizationId)) {
        res.status(403).json({
            success: false,
            error: 'Operational feed inventory is strictly isolated to individual dairy tenant databases.',
        });
        return null;
    }
    return organizationId;
}
const ALLOWED_BASE_UNITS = new Set(['KG', 'BAG', 'PIECE', 'LITRE']);
function normalizeBaseUnit(raw) {
    if (!raw || typeof raw !== 'string')
        return null;
    const upper = raw.trim().toUpperCase();
    if (upper === 'LITER' || upper === 'LITERS' || upper === 'L' || upper === 'CAN_5L')
        return 'LITRE';
    if (upper.startsWith('BAG'))
        return 'BAG';
    if (upper === 'PACKET' || upper === 'PCS' || upper === 'PC')
        return 'PIECE';
    if (ALLOWED_BASE_UNITS.has(upper)) {
        return upper;
    }
    return null;
}
function mapProductRow(p, organizationId) {
    const sellingPrice = Number(p.selling_price || 0);
    const purchasePrice = Number(p.default_purchase_price || 0);
    const currentStock = Number(p.current_stock || 0);
    const minAlert = Number(p.minimum_stock_level || 0);
    const unit = p.base_unit || 'BAG';
    return {
        id: p.id,
        dairyId: p.organization_id || organizationId,
        organizationId: p.organization_id || organizationId,
        categoryId: p.category_id || null,
        category: p.category_name || p.category_code || 'General Cattle Feed',
        categoryName: p.category_name || 'General Cattle Feed',
        code: p.code,
        sku: p.code,
        name: p.name,
        description: p.description || '',
        unit,
        baseUnit: unit,
        packSize: Number(p.pack_size || 1),
        packUnit: p.pack_unit || unit,
        pricePerUnit: sellingPrice,
        sellingPrice,
        sellingRate: sellingPrice,
        defaultPurchasePrice: purchasePrice,
        purchaseRate: purchasePrice,
        status: p.status || 'ACTIVE',
        currentStock,
        availableStock: currentStock,
        minimumStockAlert: minAlert,
        minimumStockLevel: minAlert,
        minStockAlertLevel: minAlert,
        updatedAt: p.updated_at ? new Date(p.updated_at).toISOString() : new Date().toISOString(),
    };
}
// 0. Get or Create Feed Categories in Associated Dairy Tenant DB
router.get('/categories', authenticate, authorizePermission('feed:read', 'feed:manage', 'feed:sell', 'feed:sale', 'feed:view_own'), async (req, res, next) => {
    try {
        const organizationId = resolveStrictFeedOrgId(req, res);
        if (!organizationId)
            return;
        const tenantDb = await getStrictPaymentTenantDb(organizationId);
        let result = await tenantDb.query(`SELECT id, organization_id, code, name, description, is_active, created_at, updated_at
       FROM feed_categories
       WHERE organization_id = $1 AND is_active = TRUE
       ORDER BY name ASC;`, [organizationId]);
        if (result.rows.length === 0) {
            await tenantDb.query(`INSERT INTO feed_categories (organization_id, code, name, description)
         VALUES ($1, 'GENERAL', 'General Cattle Feed', 'Default cattle feed and nutrition category')
         ON CONFLICT (organization_id, code) DO NOTHING;`, [organizationId]);
            result = await tenantDb.query(`SELECT id, organization_id, code, name, description, is_active, created_at, updated_at
         FROM feed_categories
         WHERE organization_id = $1 AND is_active = TRUE
         ORDER BY name ASC;`, [organizationId]);
        }
        const categories = result.rows.map((c) => ({
            id: c.id,
            organizationId: c.organization_id,
            code: c.code,
            name: c.name,
            description: c.description || '',
            isActive: Boolean(c.is_active),
        }));
        res.json({ success: true, count: categories.length, data: categories });
    }
    catch (err) {
        next(err);
    }
});
router.post('/categories', authenticate, authorizePermission('feed:manage'), async (req, res, next) => {
    try {
        const { code, name, description, organizationId: bodyOrganizationId } = req.body || {};
        const organizationId = resolveStrictFeedOrgId(req, res, bodyOrganizationId);
        if (!organizationId)
            return;
        if (!name || typeof name !== 'string' || name.trim().length < 2) {
            res.status(400).json({ success: false, error: 'Category name (min 2 chars) is required.' });
            return;
        }
        const cleanCode = (typeof code === 'string' && code.trim() ? code.trim() : name.trim().replace(/[^a-zA-Z0-9]+/g, '_')).toUpperCase().slice(0, 50);
        const tenantDb = await getStrictPaymentTenantDb(organizationId);
        const inserted = await tenantDb.query(`INSERT INTO feed_categories (organization_id, code, name, description)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (organization_id, code) DO UPDATE SET name = EXCLUDED.name, description = COALESCE(EXCLUDED.description, feed_categories.description), is_active = TRUE
       RETURNING id, organization_id, code, name, description, is_active;`, [organizationId, cleanCode, name.trim(), description || null]);
        const cat = inserted.rows[0];
        res.status(201).json({
            success: true,
            data: {
                id: cat.id,
                organizationId: cat.organization_id,
                code: cat.code,
                name: cat.name,
                description: cat.description || '',
                isActive: Boolean(cat.is_active),
            },
        });
    }
    catch (err) {
        next(err);
    }
});
// 1. Get Feed Products Catalog with Genuine Stock from Inventory
router.get('/products', authenticate, authorizePermission('feed:read', 'feed:manage', 'feed:sell', 'feed:sale', 'feed:view_own'), async (req, res, next) => {
    try {
        const organizationId = resolveStrictFeedOrgId(req, res);
        if (!organizationId)
            return;
        const centerId = typeof req.query['centerId'] === 'string' && req.query['centerId'].trim()
            ? req.query['centerId'].trim()
            : null;
        if (centerId && !isValidUuid(centerId)) {
            res.status(400).json({ success: false, error: 'Invalid centerId format.' });
            return;
        }
        const client = await getStrictPaymentTenantDb(organizationId);
        if (centerId) {
            const centerCheck = await client.query(`SELECT id FROM dairy_centers WHERE id = $1 AND organization_id = $2 LIMIT 1;`, [centerId, organizationId]);
            if (centerCheck.rows.length === 0) {
                res.status(403).json({ success: false, error: 'Center does not belong to this dairy organization.' });
                return;
            }
        }
        const result = await client.query(`SELECT 
         fp.id,
         fp.organization_id,
         fp.category_id,
         fc.code AS category_code,
         fc.name AS category_name,
         fp.code,
         fp.name,
         fp.description,
         fp.base_unit,
         fp.pack_size,
         fp.pack_unit,
         fp.default_purchase_price,
         fp.selling_price,
         fp.status,
         fp.minimum_stock_level,
         fp.updated_at,
         COALESCE(SUM(cpi.current_stock), 0) AS current_stock
       FROM feed_products fp
       LEFT JOIN feed_categories fc ON fc.id = fp.category_id
       LEFT JOIN center_product_inventory cpi
         ON cpi.product_id = fp.id
        AND cpi.organization_id = $1
        AND ($2::uuid IS NULL OR cpi.center_id = $2)
       WHERE fp.organization_id = $1
       GROUP BY fp.id, fp.organization_id, fp.category_id, fc.code, fc.name, fp.code, fp.name, fp.description,
                fp.base_unit, fp.pack_size, fp.pack_unit, fp.default_purchase_price, fp.selling_price,
                fp.status, fp.minimum_stock_level, fp.updated_at
       ORDER BY fp.name ASC;`, [organizationId, centerId]);
        const products = result.rows.map((p) => mapProductRow(p, organizationId));
        res.json({ success: true, count: products.length, data: products });
    }
    catch (err) {
        next(err);
    }
});
// 2. Create New Feed Product (with optional initial opening stock in associated dairy tenant DB)
router.post('/products', authenticate, authorizePermission('feed:manage'), async (req, res, next) => {
    try {
        const { code, sku, name, description, baseUnit, unit, packSize, packUnit, sellingPrice, sellingRate, defaultPurchasePrice, purchaseRate, minimumStockLevel, minStockAlertLevel, initialStock, availableStock, centerId, categoryId, categoryName, organizationId: bodyOrganizationId, } = req.body || {};
        const organizationId = resolveStrictFeedOrgId(req, res, bodyOrganizationId);
        if (!organizationId)
            return;
        const cleanName = typeof name === 'string' ? name.trim() : '';
        const parsedSellingPrice = Number(sellingPrice ?? sellingRate);
        if (!cleanName || cleanName.length < 2 || !Number.isFinite(parsedSellingPrice) || parsedSellingPrice <= 0) {
            res.status(400).json({ success: false, error: 'Product name (min 2 chars) and positive selling price are required.' });
            return;
        }
        if (cleanName.length > 150) {
            res.status(400).json({ success: false, error: 'Product name must be 150 characters or fewer.' });
            return;
        }
        const rawPurchasePrice = defaultPurchasePrice ?? purchaseRate;
        const parsedPurchasePrice = rawPurchasePrice !== undefined && rawPurchasePrice !== null && rawPurchasePrice !== ''
            ? Number(rawPurchasePrice)
            : Math.round((parsedSellingPrice * 0.85 + Number.EPSILON) * 100) / 100;
        if (!Number.isFinite(parsedPurchasePrice) || parsedPurchasePrice < 0) {
            res.status(400).json({ success: false, error: 'Purchase price must be zero or positive.' });
            return;
        }
        const resolvedBaseUnit = normalizeBaseUnit(baseUnit ?? unit) ?? 'BAG';
        const resolvedPackUnit = typeof packUnit === 'string' && packUnit.trim()
            ? packUnit.trim().toUpperCase().slice(0, 20)
            : resolvedBaseUnit;
        const parsedPackSize = packSize !== undefined && packSize !== null && packSize !== '' ? Number(packSize) : 1;
        if (!Number.isFinite(parsedPackSize) || parsedPackSize <= 0) {
            res.status(400).json({ success: false, error: 'Pack size must be greater than zero.' });
            return;
        }
        const parsedMinStock = minimumStockLevel ?? minStockAlertLevel;
        const resolvedMinStock = parsedMinStock !== undefined && parsedMinStock !== null && parsedMinStock !== ''
            ? Number(parsedMinStock)
            : 10;
        if (!Number.isFinite(resolvedMinStock) || resolvedMinStock < 0) {
            res.status(400).json({ success: false, error: 'Minimum stock alert level cannot be negative.' });
            return;
        }
        const rawInitialStock = initialStock ?? availableStock ?? 0;
        const parsedInitialStock = Number(rawInitialStock || 0);
        if (!Number.isFinite(parsedInitialStock) || parsedInitialStock < 0) {
            res.status(400).json({ success: false, error: 'Initial stock cannot be negative.' });
            return;
        }
        const cleanCategoryId = typeof categoryId === 'string' && categoryId.trim() ? categoryId.trim() : undefined;
        if (cleanCategoryId && !isValidUuid(cleanCategoryId)) {
            res.status(400).json({ success: false, error: 'Invalid categoryId format.' });
            return;
        }
        const cleanCenterId = typeof centerId === 'string' && centerId.trim() ? centerId.trim() : undefined;
        if (cleanCenterId && !isValidUuid(cleanCenterId)) {
            res.status(400).json({ success: false, error: 'Invalid centerId format.' });
            return;
        }
        const rawCode = typeof (code ?? sku) === 'string' ? String(code ?? sku).trim() : '';
        const prodCode = (rawCode || `FEED-${Date.now().toString().slice(-6)}`).toUpperCase();
        if (prodCode.length > 50) {
            res.status(400).json({ success: false, error: 'Product code/SKU must be 50 characters or fewer.' });
            return;
        }
        const tenantDb = await getStrictPaymentTenantDb(organizationId);
        const product = await tenantDb.withTransaction(async (tx) => {
            await ensureAuthorizedSuperAdminInTenantDb(tx, organizationId, req.user);
            let catId = cleanCategoryId;
            let resolvedCategoryName = 'General Cattle Feed';
            if (catId) {
                const catCheck = await tx.query(`SELECT id, name FROM feed_categories WHERE id = $1 AND organization_id = $2 LIMIT 1;`, [catId, organizationId]);
                if (catCheck.rows.length === 0) {
                    throw Object.assign(new Error('Selected feed category does not belong to this dairy.'), { statusCode: 400 });
                }
                resolvedCategoryName = catCheck.rows[0].name;
            }
            else {
                const rawCatCode = categoryName
                    ? String(categoryName).trim().replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').toUpperCase().slice(0, 50)
                    : '';
                const catCode = rawCatCode || 'GENERAL';
                const catLabel = typeof categoryName === 'string' && categoryName.trim()
                    ? categoryName.trim().slice(0, 150)
                    : 'General Cattle Feed';
                const catRes = await tx.query(`SELECT id, name FROM feed_categories WHERE organization_id = $1 AND code = $2 LIMIT 1;`, [organizationId, catCode]);
                if (catRes.rows.length > 0) {
                    catId = catRes.rows[0].id;
                    resolvedCategoryName = catRes.rows[0].name;
                }
                else {
                    const newCat = await tx.query(`INSERT INTO feed_categories (organization_id, code, name)
             VALUES ($1, $2, $3)
             ON CONFLICT (organization_id, code) DO UPDATE SET name = EXCLUDED.name
             RETURNING id, name;`, [organizationId, catCode, catLabel]);
                    catId = newCat.rows[0].id;
                    resolvedCategoryName = newCat.rows[0].name;
                }
            }
            const insertRes = await tx.query(`INSERT INTO feed_products (
           organization_id, category_id, code, name, description, base_unit, pack_size, pack_unit,
           default_purchase_price, selling_price, minimum_stock_level, weighted_avg_cost, status
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'ACTIVE')
         RETURNING id, organization_id, category_id, code, name, description, base_unit, pack_size, pack_unit,
                   default_purchase_price, selling_price, minimum_stock_level, status, updated_at;`, [
                organizationId,
                catId,
                prodCode,
                cleanName,
                typeof description === 'string' ? description.trim() : '',
                resolvedBaseUnit,
                parsedPackSize,
                resolvedPackUnit,
                parsedPurchasePrice,
                parsedSellingPrice,
                resolvedMinStock,
                parsedPurchasePrice,
            ]);
            const created = insertRes.rows[0];
            // Initialize center inventory in the associated dairy tenant DB
            let effectiveCenterId = cleanCenterId;
            if (effectiveCenterId) {
                const centerCheck = await tx.query(`SELECT id FROM dairy_centers WHERE id = $1 AND organization_id = $2 LIMIT 1;`, [effectiveCenterId, organizationId]);
                if (centerCheck.rows.length === 0) {
                    throw Object.assign(new Error('Center does not belong to this dairy organization.'), { statusCode: 403 });
                }
            }
            else {
                const centerRes = await tx.query(`SELECT id FROM dairy_centers WHERE organization_id = $1 ORDER BY created_at ASC LIMIT 1;`, [organizationId]);
                effectiveCenterId = centerRes.rows[0]?.id;
            }
            if (effectiveCenterId) {
                const initialMovementAt = parsedInitialStock > 0 ? new Date().toISOString() : null;
                const invRes = await tx.query(`INSERT INTO center_product_inventory (organization_id, center_id, product_id, current_stock, reorder_threshold, last_movement_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6::timestamptz, NOW())
           RETURNING id, current_stock;`, [organizationId, effectiveCenterId, created.id, parsedInitialStock, resolvedMinStock, initialMovementAt]);
                if (parsedInitialStock > 0) {
                    await tx.query(`INSERT INTO stock_movements (
               organization_id, center_id, product_id, movement_type, direction,
               quantity, quantity_delta, base_unit, balance_after, unit_cost,
               reference_transaction_type, reference_id, actor_id, idempotency_key, notes
             ) VALUES (
               $1, $2, $3, 'PURCHASE_RECEIPT', 'IN',
               $4, $5, $6, $7, $8,
               'INVENTORY_ADJUSTMENT', $9, $10, $11, $12
             );`, [
                        organizationId,
                        effectiveCenterId,
                        created.id,
                        parsedInitialStock,
                        parsedInitialStock,
                        resolvedBaseUnit,
                        parsedInitialStock,
                        parsedPurchasePrice,
                        invRes.rows[0].id,
                        req.user.userId,
                        `INIT-STK-${created.id}`,
                        `Initial opening stock on product creation`,
                    ]);
                }
            }
            return mapProductRow({
                ...created,
                category_name: resolvedCategoryName,
                current_stock: parsedInitialStock,
            }, organizationId);
        });
        res.status(201).json({
            success: true,
            message: `Feed product '${cleanName}' added successfully.`,
            data: product,
        });
    }
    catch (err) {
        if (err?.code === '23505') {
            res.status(409).json({
                success: false,
                error: `A feed product with code '${req.body?.code || req.body?.sku || ''}' already exists in this dairy.`,
            });
            return;
        }
        if (err?.statusCode) {
            res.status(err.statusCode).json({ success: false, error: err.message });
            return;
        }
        next(err);
    }
});
// 2b. Update Feed Product (edit rates, name, status, alert level)
router.patch('/products/:productId', authenticate, authorizePermission('feed:manage'), async (req, res, next) => {
    try {
        const productId = req.params['productId'];
        if (!isValidUuid(productId)) {
            res.status(400).json({ success: false, error: 'Invalid productId format.' });
            return;
        }
        const organizationId = resolveStrictFeedOrgId(req, res, req.body?.organizationId);
        if (!organizationId)
            return;
        const { name, description, baseUnit, unit, sellingPrice, sellingRate, defaultPurchasePrice, purchaseRate, minimumStockLevel, minStockAlertLevel, status, } = req.body || {};
        const sets = [];
        const values = [productId, organizationId];
        let idx = 3;
        if (typeof name === 'string' && name.trim().length >= 2) {
            sets.push(`name = $${idx++}`);
            values.push(name.trim());
        }
        if (typeof description === 'string') {
            sets.push(`description = $${idx++}`);
            values.push(description.trim());
        }
        if (baseUnit !== undefined || unit !== undefined) {
            const normUnit = normalizeBaseUnit(baseUnit ?? unit);
            if (!normUnit) {
                res.status(400).json({ success: false, error: 'Unit must be one of KG, BAG, PIECE, or LITRE.' });
                return;
            }
            sets.push(`base_unit = $${idx++}`);
            values.push(normUnit);
        }
        if (sellingPrice !== undefined || sellingRate !== undefined) {
            const val = Number(sellingPrice ?? sellingRate);
            if (!Number.isFinite(val) || val <= 0) {
                res.status(400).json({ success: false, error: 'Selling price must be positive.' });
                return;
            }
            sets.push(`selling_price = $${idx++}`);
            values.push(val);
        }
        if (defaultPurchasePrice !== undefined || purchaseRate !== undefined) {
            const val = Number(defaultPurchasePrice ?? purchaseRate);
            if (!Number.isFinite(val) || val < 0) {
                res.status(400).json({ success: false, error: 'Purchase price cannot be negative.' });
                return;
            }
            sets.push(`default_purchase_price = $${idx++}`);
            values.push(val);
        }
        if (minimumStockLevel !== undefined || minStockAlertLevel !== undefined) {
            const val = Number(minimumStockLevel ?? minStockAlertLevel);
            if (!Number.isFinite(val) || val < 0) {
                res.status(400).json({ success: false, error: 'Minimum stock alert level cannot be negative.' });
                return;
            }
            sets.push(`minimum_stock_level = $${idx++}`);
            values.push(val);
        }
        if (status === 'ACTIVE' || status === 'INACTIVE' || status === 'DISCONTINUED') {
            sets.push(`status = $${idx++}`);
            values.push(status);
        }
        if (sets.length === 0) {
            res.status(400).json({ success: false, error: 'No valid fields provided for update.' });
            return;
        }
        const tenantDb = await getStrictPaymentTenantDb(organizationId);
        const updatedRes = await tenantDb.query(`UPDATE feed_products
       SET ${sets.join(', ')}, updated_at = NOW()
       WHERE id = $1 AND organization_id = $2
       RETURNING id;`, values);
        if (updatedRes.rows.length === 0) {
            res.status(404).json({ success: false, error: 'Feed product not found in this dairy.' });
            return;
        }
        const fullRes = await tenantDb.query(`SELECT 
         fp.id, fp.organization_id, fp.category_id, fc.code AS category_code, fc.name AS category_name,
         fp.code, fp.name, fp.description, fp.base_unit, fp.pack_size, fp.pack_unit,
         fp.default_purchase_price, fp.selling_price, fp.status, fp.minimum_stock_level, fp.updated_at,
         COALESCE(SUM(cpi.current_stock), 0) AS current_stock
       FROM feed_products fp
       LEFT JOIN feed_categories fc ON fc.id = fp.category_id
       LEFT JOIN center_product_inventory cpi ON cpi.product_id = fp.id AND cpi.organization_id = $2
       WHERE fp.id = $1 AND fp.organization_id = $2
       GROUP BY fp.id, fp.organization_id, fp.category_id, fc.code, fc.name, fp.code, fp.name, fp.description,
                fp.base_unit, fp.pack_size, fp.pack_unit, fp.default_purchase_price, fp.selling_price,
                fp.status, fp.minimum_stock_level, fp.updated_at;`, [productId, organizationId]);
        res.json({
            success: true,
            data: mapProductRow(fullRes.rows[0], organizationId),
        });
    }
    catch (err) {
        next(err);
    }
});
// 3. Add Feed Stock / Receive Inventory
router.post('/stock', authenticate, authorizePermission('feed:manage'), async (req, res, next) => {
    try {
        const { productId, quantity, centerId, unitCost, referenceNumber, notes, reason, idempotencyKey: bodyIdempotencyKey, organizationId: bodyOrganizationId, } = req.body || {};
        const organizationId = resolveStrictFeedOrgId(req, res, bodyOrganizationId);
        if (!organizationId)
            return;
        const qty = Number(quantity);
        if (!isValidUuid(productId) || !Number.isFinite(qty) || qty <= 0) {
            res.status(400).json({ success: false, error: 'Valid productId and positive quantity are required.' });
            return;
        }
        if (centerId && !isValidUuid(centerId)) {
            res.status(400).json({ success: false, error: 'Invalid centerId format.' });
            return;
        }
        const tenantDb = await getStrictPaymentTenantDb(organizationId);
        const effectiveIdempKey = typeof bodyIdempotencyKey === 'string' && bodyIdempotencyKey.trim().length > 0
            ? buildBoundedIdempotencyKey(bodyIdempotencyKey.trim(), 'STK-IN')
            : `STK-IN-${crypto.randomUUID()}`;
        const outcome = await tenantDb.withTransaction(async (tx) => {
            await ensureAuthorizedSuperAdminInTenantDb(tx, organizationId, req.user);
            const prodRes = await tx.query(`SELECT id, code, name, base_unit, default_purchase_price, selling_price, minimum_stock_level, status
         FROM feed_products
         WHERE id = $1 AND organization_id = $2;`, [productId, organizationId]);
            if (prodRes.rows.length === 0) {
                return { ok: false, errorStatus: 404, error: 'Feed product not found in this dairy.' };
            }
            const product = prodRes.rows[0];
            let effectiveCenterId = centerId;
            if (effectiveCenterId) {
                const centerCheck = await tx.query(`SELECT id FROM dairy_centers WHERE id = $1 AND organization_id = $2 LIMIT 1;`, [effectiveCenterId, organizationId]);
                if (centerCheck.rows.length === 0) {
                    return { ok: false, errorStatus: 403, error: 'Center does not belong to this dairy organization.' };
                }
            }
            else {
                const centerRes = await tx.query(`SELECT id FROM dairy_centers WHERE organization_id = $1 ORDER BY created_at ASC LIMIT 1;`, [organizationId]);
                effectiveCenterId = centerRes.rows[0]?.id;
            }
            if (!effectiveCenterId) {
                return { ok: false, errorStatus: 400, error: 'A valid dairy centerId is required for stock receipt.' };
            }
            const invRes = await tx.query(`SELECT id, current_stock
         FROM center_product_inventory
         WHERE product_id = $1 AND center_id = $2 AND organization_id = $3
         FOR UPDATE;`, [productId, effectiveCenterId, organizationId]);
            let inventoryId;
            let newStock;
            if (invRes.rows.length > 0) {
                inventoryId = invRes.rows[0].id;
                const updated = await tx.query(`UPDATE center_product_inventory
           SET current_stock = current_stock + $1, last_movement_at = NOW(), updated_at = NOW()
           WHERE id = $2
           RETURNING current_stock;`, [qty, inventoryId]);
                newStock = Number(updated.rows[0].current_stock);
            }
            else {
                const inserted = await tx.query(`INSERT INTO center_product_inventory (organization_id, center_id, product_id, current_stock, last_movement_at, updated_at)
           VALUES ($1, $2, $3, $4, NOW(), NOW())
           RETURNING id, current_stock;`, [organizationId, effectiveCenterId, productId, qty]);
                inventoryId = inserted.rows[0].id;
                newStock = Number(inserted.rows[0].current_stock);
            }
            // Compute total product stock across centers in this dairy for consistent UI display
            const totalStockRes = await tx.query(`SELECT COALESCE(SUM(current_stock), 0) AS total_stock
         FROM center_product_inventory
         WHERE product_id = $1 AND organization_id = $2;`, [productId, organizationId]);
            const totalStock = Number(totalStockRes.rows[0]?.total_stock ?? newStock);
            const cost = Number(unitCost ?? product.default_purchase_price ?? product.selling_price ?? 0);
            const noteText = (typeof notes === 'string' && notes.trim()) ||
                (typeof reason === 'string' && reason.trim()) ||
                (referenceNumber ? `Stock receipt Ref ${referenceNumber}` : 'Stock receipt by Dairy Admin');
            await tx.query(`INSERT INTO stock_movements (
           organization_id, center_id, product_id, movement_type, direction,
           quantity, quantity_delta, base_unit, balance_after, unit_cost,
           reference_transaction_type, reference_id, actor_id, idempotency_key, notes
         ) VALUES (
           $1, $2, $3, 'PURCHASE_RECEIPT', 'IN',
           $4, $4, $5, $6, $7,
           'INVENTORY_ADJUSTMENT', $8, $9, $10, $11
         );`, [
                organizationId,
                effectiveCenterId,
                productId,
                qty,
                product.base_unit || 'BAG',
                newStock,
                cost,
                inventoryId,
                req.user.userId,
                effectiveIdempKey,
                noteText,
            ]);
            return { ok: true, newStock: totalStock, centerStock: newStock, centerId: effectiveCenterId, product };
        });
        if (!outcome.ok) {
            res.status(outcome.errorStatus).json({ success: false, error: outcome.error });
            return;
        }
        res.json({
            success: true,
            message: `Stock added successfully: +${qty} units. Current stock: ${outcome.newStock}.`,
            data: {
                id: productId,
                productId,
                dairyId: organizationId,
                sku: outcome.product.code,
                code: outcome.product.code,
                name: outcome.product.name,
                unit: outcome.product.base_unit || 'BAG',
                purchaseRate: Number(outcome.product.default_purchase_price || 0),
                sellingRate: Number(outcome.product.selling_price || 0),
                minStockAlertLevel: Number(outcome.product.minimum_stock_level || 0),
                status: outcome.product.status || 'ACTIVE',
                quantityAdded: qty,
                currentStock: outcome.newStock,
                availableStock: outcome.newStock,
                centerStock: outcome.centerStock,
                centerId: outcome.centerId,
                updatedAt: new Date().toISOString(),
            },
        });
    }
    catch (err) {
        next(err);
    }
});
// 4. Record Farmer Feed Sale with Atomic Stock Decrement & Balanced Double-Entry Ledger Posting
router.post('/sales', authenticate, authorizePermission('feed:sell', 'feed:sale', 'feed:manage'), async (req, res, next) => {
    try {
        const { customerId, productId, quantity, centerId, paymentMode = 'CREDIT', notes, idempotencyKey: bodyIdempotencyKey, organizationId: bodyOrganizationId, } = req.body || {};
        const organizationId = resolveStrictFeedOrgId(req, res, bodyOrganizationId);
        if (!organizationId)
            return;
        const qty = Number(quantity);
        if (!isValidUuid(customerId) || !isValidUuid(productId) || !Number.isFinite(qty) || qty <= 0) {
            res.status(400).json({ success: false, error: 'Valid customerId, productId, and positive quantity are required.' });
            return;
        }
        if (centerId && !isValidUuid(centerId)) {
            res.status(400).json({ success: false, error: 'Invalid centerId format.' });
            return;
        }
        const rawMode = String(paymentMode || 'CREDIT').trim().toUpperCase();
        const isImmediateSettlement = rawMode === 'CASH' || rawMode === 'ONLINE';
        const normalizedMode = isImmediateSettlement ? 'CASH' : 'CREDIT';
        const paymentChannel = rawMode === 'ONLINE' ? 'ONLINE' : rawMode === 'CASH' ? 'CASH' : 'LEDGER_DEBIT';
        const tenantDb = await getStrictPaymentTenantDb(organizationId);
        const rawCallerIdempKey = typeof bodyIdempotencyKey === 'string' && bodyIdempotencyKey.trim().length > 0
            ? bodyIdempotencyKey.trim()
            : null;
        const callerIdempKey = rawCallerIdempKey
            ? buildBoundedIdempotencyKey(rawCallerIdempKey, 'FEED-SALE')
            : null;
        const effectiveIdempKey = callerIdempKey || `FEED-SALE-${crypto.randomUUID()}`;
        const ledgerIdempKey = buildBoundedIdempotencyKey(`FEED-TXN-${effectiveIdempKey}`, 'FEED-TXN');
        const stockMovementIdempKey = buildBoundedIdempotencyKey(`SM-${effectiveIdempKey}`, 'SM');
        const saleNumber = `FS-${Date.now().toString().slice(-6)}`;
        const outcome = await tenantDb.withTransaction(async (tx) => {
            await ensureAuthorizedSuperAdminInTenantDb(tx, organizationId, req.user);
            if (callerIdempKey) {
                const existingSaleRes = await tx.query(`SELECT fs.id, fs.invoice_number, fs.customer_id, c.full_name AS customer_name, c.farmer_code,
                  fs.total_amount, fs.payment_mode, fs.ledger_transaction_id, fs.created_at,
                  fsi.product_id, fp.name AS product_name, fp.base_unit, fsi.quantity, fsi.unit_price
           FROM feed_sales fs
           JOIN customers c ON c.id = fs.customer_id
           LEFT JOIN feed_sale_items fsi ON fsi.sale_id = fs.id
           LEFT JOIN feed_products fp ON fp.id = fsi.product_id
           WHERE fs.idempotency_key = $1 AND fs.organization_id = $2
           LIMIT 1;`, [callerIdempKey, organizationId]);
                if (existingSaleRes.rows.length > 0) {
                    const existing = existingSaleRes.rows[0];
                    const purchaseDate = existing.created_at ? new Date(existing.created_at).toISOString().split('T')[0] : new Date().toISOString().split('T')[0];
                    return {
                        ok: true,
                        isReplay: true,
                        id: existing.id,
                        dairyId: organizationId,
                        saleId: existing.invoice_number,
                        saleNumber: existing.invoice_number,
                        customerId: existing.customer_id,
                        customerName: existing.customer_name,
                        customerCode: existing.farmer_code,
                        farmerCode: existing.farmer_code,
                        productId: existing.product_id || productId,
                        productName: existing.product_name || 'Feed Product',
                        unit: existing.base_unit || 'BAG',
                        quantity: Number(existing.quantity || qty),
                        unitPrice: Number(existing.unit_price || existing.total_amount),
                        totalAmount: Number(existing.total_amount),
                        paymentMode: existing.payment_mode === 'CREDIT' ? 'LEDGER_DEBIT' : existing.payment_mode,
                        purchaseDate,
                        ledgerReference: existing.ledger_transaction_id,
                    };
                }
            }
            // 1. Verify Customer exists and belongs to this dairy
            const custRes = await tx.query(`SELECT id, farmer_code, full_name, status, is_deleted, primary_center_id
         FROM customers
         WHERE id = $1 AND organization_id = $2
         FOR UPDATE;`, [customerId, organizationId]);
            if (custRes.rows.length === 0) {
                return { ok: false, errorStatus: 404, error: 'Customer not found in this dairy.' };
            }
            const customer = custRes.rows[0];
            if (customer.status === 'SUSPENDED' || customer.is_deleted) {
                return { ok: false, errorStatus: 400, error: `Customer ${customer.full_name} is suspended or inactive.` };
            }
            // 2. Verify Product exists and is active
            const prodRes = await tx.query(`SELECT id, name, base_unit, selling_price, status
         FROM feed_products
         WHERE id = $1 AND organization_id = $2;`, [productId, organizationId]);
            if (prodRes.rows.length === 0) {
                return { ok: false, errorStatus: 404, error: 'Feed product not found.' };
            }
            const product = prodRes.rows[0];
            if (product.status !== 'ACTIVE') {
                return { ok: false, errorStatus: 400, error: `Product '${product.name}' is inactive or discontinued.` };
            }
            // 3. Resolve & validate Center inside dairy + lock inventory
            let effectiveCenterId = (centerId || customer.primary_center_id || req.user?.centerId);
            if (centerId) {
                const centerCheck = await tx.query(`SELECT id FROM dairy_centers WHERE id = $1 AND organization_id = $2 LIMIT 1;`, [centerId, organizationId]);
                if (centerCheck.rows.length === 0) {
                    return { ok: false, errorStatus: 403, error: 'Center does not belong to this dairy organization.' };
                }
            }
            else if (!effectiveCenterId) {
                const centerRes = await tx.query(`SELECT id FROM dairy_centers WHERE organization_id = $1 ORDER BY created_at ASC LIMIT 1;`, [organizationId]);
                effectiveCenterId = centerRes.rows[0]?.id;
            }
            if (!effectiveCenterId) {
                return { ok: false, errorStatus: 400, error: 'Dairy center could not be resolved for feed sale.' };
            }
            // 4. Lock & Decrement Stock Atomically (Prevent Negative Stock)
            let invRes = await tx.query(`SELECT id, center_id, current_stock
         FROM center_product_inventory
         WHERE product_id = $1 AND center_id = $2 AND organization_id = $3
         FOR UPDATE;`, [productId, effectiveCenterId, organizationId]);
            // If caller did not force a specific centerId and primary center has insufficient stock,
            // check if another center in the SAME dairy organization holds sufficient stock.
            if (!centerId && (invRes.rows.length === 0 || Number(invRes.rows[0].current_stock) < qty)) {
                const altInvRes = await tx.query(`SELECT id, center_id, current_stock
           FROM center_product_inventory
           WHERE product_id = $1 AND organization_id = $2 AND current_stock >= $3
           ORDER BY current_stock DESC
           LIMIT 1
           FOR UPDATE;`, [productId, organizationId, qty]);
                if (altInvRes.rows.length > 0) {
                    invRes = altInvRes;
                    effectiveCenterId = altInvRes.rows[0].center_id;
                }
            }
            if (invRes.rows.length === 0) {
                return {
                    ok: false,
                    errorStatus: 400,
                    error: `Product '${product.name}' has no available stock inventory. Please restock this product first.`,
                };
            }
            const currentStockBefore = Number(invRes.rows[0].current_stock);
            if (currentStockBefore < qty) {
                return {
                    ok: false,
                    errorStatus: 400,
                    error: `Insufficient stock for product '${product.name}'. Available: ${currentStockBefore}, Requested: ${qty}.`,
                };
            }
            const decrementRes = await tx.query(`UPDATE center_product_inventory
         SET current_stock = current_stock - $1, last_movement_at = NOW(), updated_at = NOW()
         WHERE id = $2 AND current_stock >= $1
         RETURNING current_stock;`, [qty, invRes.rows[0].id]);
            if (decrementRes.rows.length === 0) {
                return {
                    ok: false,
                    errorStatus: 409,
                    error: 'Concurrent transaction conflict: Insufficient stock at checkout time.',
                };
            }
            const totalRemainingRes = await tx.query(`SELECT COALESCE(SUM(current_stock), 0) AS total_stock
         FROM center_product_inventory
         WHERE product_id = $1 AND organization_id = $2;`, [productId, organizationId]);
            const centerRemainingStock = Number(decrementRes.rows[0].current_stock);
            const remainingStock = Number(totalRemainingRes.rows[0]?.total_stock ?? centerRemainingStock);
            // 5. Calculate Financials in Integer Paise
            const unitPrice = Number(product.selling_price);
            const totalPaise = Math.round((qty * unitPrice + Number.EPSILON) * 100);
            const totalAmount = totalPaise / 100;
            // 6. Post Ledger First (if CREDIT / LEDGER_DEBIT) so feed_sales.ledger_transaction_id references the committed journal
            let ledgerReference = null;
            let balanceAfter = null;
            const saleId = crypto.randomUUID();
            if (normalizedMode === 'CREDIT' && totalAmount > 0) {
                let accRes = await tx.query(`SELECT id, current_balance
           FROM customer_ledger_accounts
           WHERE customer_id = $1 AND organization_id = $2
           FOR UPDATE;`, [customerId, organizationId]);
                if (accRes.rows.length === 0) {
                    accRes = await tx.query(`INSERT INTO customer_ledger_accounts (id, customer_id, organization_id, current_balance)
             VALUES (gen_random_uuid(), $1, $2, 0.00)
             ON CONFLICT (customer_id) DO UPDATE SET updated_at = NOW()
             RETURNING id, current_balance;`, [customerId, organizationId]);
                }
                const accountId = accRes.rows[0].id;
                const oldBalancePaise = Math.round((Number(accRes.rows[0].current_balance || 0) + Number.EPSILON) * 100);
                balanceAfter = (oldBalancePaise - totalPaise) / 100;
                ledgerReference = crypto.randomUUID();
                await tx.query(`INSERT INTO ledger_transactions (
             id, organization_id, center_id, customer_id, transaction_type,
             direction, amount, balance_after, reference_entity, reference_id,
             description, idempotency_key, created_by
           ) VALUES (
             $1, $2, $3, $4, 'FEED_PURCHASE_DEBIT',
             'DEBIT', $5, $6, 'FEED_SALE', $7,
             $8, $9, $10
           );`, [
                    ledgerReference,
                    organizationId,
                    effectiveCenterId,
                    customerId,
                    totalAmount,
                    balanceAfter,
                    saleId,
                    `Feed purchase: ${qty}x ${product.name} (${saleNumber})`,
                    ledgerIdempKey,
                    req.user.userId,
                ]);
                await tx.query(`INSERT INTO ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
           VALUES ($1, $2, 'CUSTOMER_PAYABLE', 'DEBIT', $4),
                  ($1, $3, 'FEED_INVENTORY', 'CREDIT', $4);`, [ledgerReference, accountId, effectiveCenterId, totalAmount]);
                await tx.query(`UPDATE customer_ledger_accounts
           SET current_balance = $1, last_transaction_at = NOW(), updated_at = NOW()
           WHERE id = $2 AND organization_id = $3;`, [balanceAfter, accountId, organizationId]);
            }
            // 7. Record Feed Sale & Sale Items atomically in the same transaction
            await tx.query(`INSERT INTO feed_sales (
           id, organization_id, center_id, customer_id, invoice_number, receipt_number,
           subtotal, tax_amount, total_amount, payment_mode, status,
           idempotency_key, ledger_transaction_id, created_by
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, 0.00, $7, $8, 'COMPLETED',
           $9, $10, $11
         );`, [
                saleId,
                organizationId,
                effectiveCenterId,
                customerId,
                saleNumber,
                `REC-${saleNumber}`,
                totalAmount,
                normalizedMode,
                effectiveIdempKey,
                ledgerReference,
                req.user.userId,
            ]);
            await tx.query(`INSERT INTO feed_sale_items (sale_id, product_id, quantity, unit, base_quantity, unit_price, total_amount)
         VALUES ($1, $2, $3, $4, $3, $5, $6);`, [saleId, productId, qty, product.base_unit || 'BAG', unitPrice, totalAmount]);
            // 8. Record Append-Only Stock Movement (CUSTOMER_SALE) using canonical schema columns
            const channelNote = paymentChannel === 'ONLINE' ? ' [ONLINE_UPI]' : '';
            const movementNote = (typeof notes === 'string' && notes.trim() ? `${notes.trim()}${channelNote}` : `Feed sale to ${customer.full_name}${channelNote}`);
            await tx.query(`INSERT INTO stock_movements (
           organization_id, center_id, product_id, movement_type, direction,
           quantity, quantity_delta, base_unit, balance_after, unit_cost,
           reference_transaction_type, reference_id, actor_id, idempotency_key, notes
         ) VALUES (
           $1, $2, $3, 'CUSTOMER_SALE', 'OUT',
           $4, $5, $6, $7, $8,
           'FEED_SALE', $9, $10, $11, $12
         );`, [
                organizationId,
                effectiveCenterId,
                productId,
                qty,
                -qty,
                product.base_unit || 'BAG',
                centerRemainingStock,
                unitPrice,
                saleId,
                req.user.userId,
                stockMovementIdempKey,
                movementNote,
            ]);
            return {
                ok: true,
                isReplay: false,
                id: saleId,
                dairyId: organizationId,
                centerId: effectiveCenterId,
                saleId: saleNumber,
                saleNumber,
                customerId,
                customerName: customer.full_name,
                customerCode: customer.farmer_code,
                farmerCode: customer.farmer_code,
                productId,
                productName: product.name,
                unit: product.base_unit || 'BAG',
                quantity: qty,
                unitPrice,
                totalAmount,
                paymentMode: paymentChannel,
                backendPaymentMode: normalizedMode,
                purchaseDate: new Date().toISOString().split('T')[0],
                remainingStock,
                ledgerReference,
                ledgerReferenceId: ledgerReference,
                balanceAfter,
                recordedBy: req.user?.fullName || 'Dairy Admin',
                notes: typeof notes === 'string' ? notes.trim() : '',
            };
        });
        if (!outcome.ok) {
            res.status(outcome.errorStatus).json({ success: false, error: outcome.error });
            return;
        }
        const { ok: _ok, ...saleData } = outcome;
        if (!outcome.isReplay) {
            try {
                realtimePublisher.broadcast({
                    eventId: `EVT-FEED-${outcome.id}`,
                    eventType: 'FEED_SALE_RECORDED',
                    schemaVersion: 1,
                    organizationId,
                    centerId: outcome.centerId || null,
                    entityId: outcome.id,
                    aggregateVersion: 1,
                    occurredAt: new Date().toISOString(),
                    publishedAt: new Date().toISOString(),
                    payload: {
                        saleId: outcome.id,
                        saleNumber: outcome.saleNumber,
                        customerId: outcome.customerId,
                        productName: outcome.productName,
                        quantity: outcome.quantity,
                        totalAmount: outcome.totalAmount,
                        paymentMode: outcome.paymentMode,
                        ledgerReference: outcome.ledgerReference,
                        balanceAfter: outcome.balanceAfter ?? null,
                    },
                });
            }
            catch { }
        }
        res.status(outcome.isReplay ? 200 : 201).json({
            success: true,
            message: outcome.isReplay
                ? `Feed sale ${outcome.saleNumber} already recorded (idempotent replay).`
                : `Feed sale recorded successfully for ${outcome.customerName} (${qty}x ${outcome.productName} = ₹${outcome.totalAmount}).`,
            data: saleData,
        });
    }
    catch (err) {
        next(err);
    }
});
// 5. Get Feed Sales (Filtered by Dairy or Specific Customer)
router.get('/sales', authenticate, authorizePermission('feed:read', 'feed:manage', 'feed:sell', 'feed:sale', 'feed:view_own'), async (req, res, next) => {
    try {
        let customerId = req.query['customerId'];
        if (customerId && !isValidUuid(customerId)) {
            res.status(400).json({ success: false, error: 'Invalid customerId format.' });
            return;
        }
        if (req.user?.role === 'FARMER_CUSTOMER') {
            if (customerId && customerId !== req.user.userId) {
                res.status(403).json({
                    success: false,
                    error: 'Cross-customer query blocked: customer can only view their own feed purchases.',
                });
                return;
            }
            customerId = req.user.userId;
        }
        const organizationId = resolveStrictFeedOrgId(req, res);
        if (!organizationId)
            return;
        const client = await getStrictPaymentTenantDb(organizationId);
        const query = `
      SELECT 
        fs.id,
        fs.organization_id,
        fs.invoice_number AS sale_number,
        fs.customer_id,
        c.full_name AS customer_name,
        c.farmer_code,
        fs.total_amount,
        fs.payment_mode,
        fs.status AS payment_status,
        fs.ledger_transaction_id,
        fs.sale_date,
        fs.created_at,
        fsi.product_id,
        COALESCE(fp.name, 'Feed Product') AS product_name,
        COALESCE(fsi.unit, fp.base_unit, 'BAG') AS unit,
        COALESCE(fsi.quantity, 1) AS quantity,
        COALESCE(fsi.unit_price, fs.total_amount) AS unit_price,
        u.full_name AS recorded_by,
        sm.notes
      FROM feed_sales fs
      JOIN customers c ON c.id = fs.customer_id
      LEFT JOIN feed_sale_items fsi ON fsi.sale_id = fs.id
      LEFT JOIN feed_products fp ON fp.id = fsi.product_id
      LEFT JOIN users u ON u.id = fs.created_by
      LEFT JOIN stock_movements sm ON sm.reference_id = fs.id AND sm.reference_transaction_type = 'FEED_SALE'
      WHERE fs.organization_id = $1
        AND ($2::uuid IS NULL OR fs.customer_id = $2)
      ORDER BY fs.created_at DESC LIMIT 100;
    `;
        const result = await client.query(query, [organizationId, customerId || null]);
        const sales = result.rows.map((r) => {
            const isoDate = r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString();
            const notesStr = String(r.notes || '');
            const displayPaymentMode = r.payment_mode === 'CREDIT'
                ? 'LEDGER_DEBIT'
                : notesStr.includes('[ONLINE_UPI]')
                    ? 'ONLINE'
                    : (r.payment_mode || 'CASH');
            return {
                id: r.id,
                dairyId: r.organization_id || organizationId,
                saleId: r.sale_number,
                saleNumber: r.sale_number,
                customerId: r.customer_id,
                customerName: r.customer_name,
                customerCode: r.farmer_code,
                productId: r.product_id || '',
                productName: r.product_name,
                unit: r.unit || 'BAG',
                quantity: Number(r.quantity),
                unitPrice: Number(r.unit_price),
                amount: Number(r.total_amount),
                totalAmount: Number(r.total_amount),
                paymentMode: displayPaymentMode,
                status: r.payment_status,
                ledgerReferenceId: r.ledger_transaction_id || undefined,
                recordedBy: r.recorded_by || 'Dairy Admin',
                notes: notesStr.replace(/\s*\[ONLINE_UPI\]$/, ''),
                purchaseDate: isoDate.split('T')[0],
                date: isoDate,
            };
        });
        res.json({ success: true, count: sales.length, data: sales });
    }
    catch (err) {
        next(err);
    }
});
// 6. Get Feed Stock Movements
router.get('/movements', authenticate, authorizePermission('feed:read', 'feed:manage', 'feed:sale', 'feed:sell'), async (req, res, next) => {
    try {
        const organizationId = resolveStrictFeedOrgId(req, res);
        if (!organizationId)
            return;
        const client = await getStrictPaymentTenantDb(organizationId);
        const result = await client.query(`SELECT 
         sm.id,
         sm.organization_id,
         sm.product_id,
         fp.name AS product_name,
         sm.movement_type,
         sm.direction,
         sm.quantity,
         sm.quantity_delta,
         sm.balance_after,
         sm.unit_cost,
         (sm.quantity * COALESCE(sm.unit_cost, 0)) AS total_cost,
         COALESCE(sm.idempotency_key, sm.reference_id::text) AS reference_number,
         sm.reference_id,
         sm.notes,
         u.full_name AS actor_name,
         sm.movement_timestamp AS created_at
       FROM stock_movements sm
       JOIN feed_products fp ON fp.id = sm.product_id
       LEFT JOIN users u ON u.id = sm.actor_id
       WHERE sm.organization_id = $1
       ORDER BY sm.movement_timestamp DESC LIMIT 100;`, [organizationId]);
        const movements = result.rows.map((m) => {
            const signedQty = m.quantity_delta !== undefined && m.quantity_delta !== null
                ? Number(m.quantity_delta)
                : m.direction === 'OUT'
                    ? -Math.abs(Number(m.quantity))
                    : Math.abs(Number(m.quantity));
            const resultingStock = Number(m.balance_after ?? 0);
            const previousStock = Math.max(0, resultingStock - signedQty);
            const timestamp = m.created_at ? new Date(m.created_at).toISOString() : new Date().toISOString();
            return {
                id: m.id,
                dairyId: m.organization_id || organizationId,
                productId: m.product_id,
                productName: m.product_name,
                movementType: m.movement_type,
                direction: m.direction,
                quantity: signedQty,
                previousStock,
                resultingStock,
                unitCost: Number(m.unit_cost),
                totalCost: Number(m.total_cost),
                referenceId: m.reference_number || m.reference_id,
                referenceNumber: m.reference_number,
                reason: m.notes || m.movement_type,
                notes: m.notes,
                performedBy: m.actor_name || 'Dairy Staff',
                timestamp,
                createdAt: timestamp,
            };
        });
        res.json({ success: true, count: movements.length, data: movements });
    }
    catch (err) {
        next(err);
    }
});
export const feedRoutes = router;
//# sourceMappingURL=feed.routes.js.map