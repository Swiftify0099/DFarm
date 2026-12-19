import { Router } from 'express';
import crypto from 'node:crypto';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';
import { buildSqlInClause, resolveStaffCenterScope } from '../middleware/centerScope.js';
import { ensureAuthorizedSuperAdminInTenantDb, getStrictPaymentTenantDb, } from '../../modules/payments/tenant-payment-context.js';
import { realtimePublisher } from '../../infrastructure/realtime/RealtimeEventPublisher.js';
import { buildBoundedIdempotencyKey } from '../../shared/utils/idempotency.js';
import { computeFeedFinancialSummary, normalizePaymentChannel, normalizeSupplierPaymentMode, postFeedCashLedgerEntry, round2, round4, updateProductWacOnReceipt, } from '../../application/services/FeedAccountingService.js';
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
    const weightedAvgCost = p.weighted_avg_cost !== undefined && p.weighted_avg_cost !== null && Number(p.weighted_avg_cost) > 0
        ? Number(p.weighted_avg_cost)
        : purchasePrice;
    const costBasisKnown = p.cost_basis_known !== false && (purchasePrice > 0 || Number(p.weighted_avg_cost || 0) > 0);
    const currentStock = Number(p.current_stock || 0);
    const minAlert = Number(p.minimum_stock_level || 0);
    const unit = p.base_unit || 'BAG';
    const stockValueAtCost = costBasisKnown ? round2(currentStock * weightedAvgCost) : null;
    const stockRetailValue = round2(currentStock * sellingPrice);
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
        weightedAvgCost: round4(weightedAvgCost),
        costBasisKnown,
        taxRatePercent: Number(p.tax_rate_percent || 0),
        hsnCode: p.hsn_code || null,
        stockValueAtCost,
        stockRetailValue,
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
        const client = await getStrictPaymentTenantDb(organizationId);
        const requestedAll = String(req.query['allCenters'] || '').toLowerCase() === 'true' ||
            String(req.query['scope'] || '').toUpperCase() === 'ALL';
        const centerScope = await resolveStaffCenterScope(req, {
            organizationId,
            db: client,
            requestedCenterId: req.query['centerId'],
            requestedAll,
            allowSuperAdmin: true,
            allowCustomerSelfCenter: true,
            requiredOrgPermissions: ['feed:read', 'feed:manage', 'feed:sell', 'feed:sale'],
            requiredCenterPermissions: ['feed:read', 'feed:manage', 'feed:sell', 'feed:sale'],
        });
        const categoryId = typeof req.query['categoryId'] === 'string' && req.query['categoryId'].trim()
            ? req.query['categoryId'].trim()
            : null;
        const search = typeof req.query['search'] === 'string' ? req.query['search'].trim().toLowerCase() : '';
        const lowStockOnly = req.query['lowStockOnly'] === 'true';
        const queryParams = [organizationId];
        let invCenterJoinClause = '';
        if (!centerScope.isOrganizationWide) {
            invCenterJoinClause = `AND ${buildSqlInClause('cpi.center_id', centerScope.allowedCenterIds, queryParams)}`;
        }
        else if (centerScope.effectiveCenterId) {
            queryParams.push(centerScope.effectiveCenterId);
            invCenterJoinClause = `AND cpi.center_id = $${queryParams.length}`;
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
         fp.weighted_avg_cost,
         COALESCE(fp.cost_basis_known, TRUE) AS cost_basis_known,
         fp.tax_rate_percent,
         fp.hsn_code,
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
        ${invCenterJoinClause}
       WHERE fp.organization_id = $1
       GROUP BY fp.id, fp.organization_id, fp.category_id, fc.code, fc.name, fp.code, fp.name, fp.description,
                fp.base_unit, fp.pack_size, fp.pack_unit, fp.default_purchase_price, fp.weighted_avg_cost,
                fp.cost_basis_known, fp.tax_rate_percent, fp.hsn_code, fp.selling_price,
                fp.status, fp.minimum_stock_level, fp.updated_at
       ORDER BY fp.name ASC;`, queryParams);
        let products = result.rows.map((p) => mapProductRow(p, organizationId));
        if (categoryId) {
            products = products.filter((p) => p.categoryId === categoryId);
        }
        if (search) {
            products = products.filter((p) => p.name.toLowerCase().includes(search) ||
                p.code.toLowerCase().includes(search) ||
                p.categoryName.toLowerCase().includes(search));
        }
        if (lowStockOnly) {
            products = products.filter((p) => p.currentStock <= p.minimumStockLevel);
        }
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
        const hasExplicitPurchasePrice = rawPurchasePrice !== undefined &&
            rawPurchasePrice !== null &&
            String(rawPurchasePrice).trim() !== '';
        const parsedPurchasePrice = hasExplicitPurchasePrice ? Number(rawPurchasePrice) : 0;
        if (!Number.isFinite(parsedPurchasePrice) || parsedPurchasePrice < 0) {
            res.status(400).json({ success: false, error: 'Purchase price must be zero or positive.' });
            return;
        }
        const costBasisKnown = hasExplicitPurchasePrice && parsedPurchasePrice > 0;
        const taxRatePercent = req.body?.taxRatePercent !== undefined ? Number(req.body.taxRatePercent) : 0;
        const hsnCode = typeof req.body?.hsnCode === 'string' && req.body.hsnCode.trim()
            ? req.body.hsnCode.trim().slice(0, 20)
            : null;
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
           default_purchase_price, selling_price, tax_rate_percent, hsn_code,
           minimum_stock_level, weighted_avg_cost, cost_basis_known, status
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, 'ACTIVE')
         RETURNING id, organization_id, category_id, code, name, description, base_unit, pack_size, pack_unit,
                   default_purchase_price, selling_price, tax_rate_percent, hsn_code,
                   minimum_stock_level, weighted_avg_cost, cost_basis_known, status, updated_at;`, [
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
                Number.isFinite(taxRatePercent) && taxRatePercent >= 0 ? taxRatePercent : 0,
                hsnCode,
                resolvedMinStock,
                parsedPurchasePrice,
                costBasisKnown,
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
               quantity, quantity_delta, base_unit, balance_after, unit_cost, cost_basis_known,
               reference_transaction_type, reference_id, actor_id, idempotency_key, notes
             ) VALUES (
               $1, $2, $3, 'PURCHASE_RECEIPT', 'IN',
               $4, $5, $6, $7, $8, $9,
               'INVENTORY_ADJUSTMENT', $10, $11, $12, $13
             );`, [
                        organizationId,
                        effectiveCenterId,
                        created.id,
                        parsedInitialStock,
                        parsedInitialStock,
                        resolvedBaseUnit,
                        parsedInitialStock,
                        parsedPurchasePrice,
                        costBasisKnown,
                        invRes.rows[0].id,
                        req.user.userId,
                        `INIT-STK-${created.id}`,
                        costBasisKnown
                            ? 'Initial opening stock on product creation'
                            : 'Initial opening stock (purchase cost basis not provided)',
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
            if (val > 0) {
                sets.push(`cost_basis_known = TRUE`);
                sets.push(`weighted_avg_cost = CASE WHEN COALESCE(weighted_avg_cost, 0) = 0 OR COALESCE(cost_basis_known, FALSE) = FALSE THEN $${idx++} ELSE weighted_avg_cost END`);
                values.push(val);
            }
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
         fp.default_purchase_price, fp.weighted_avg_cost, COALESCE(fp.cost_basis_known, TRUE) AS cost_basis_known,
         fp.tax_rate_percent, fp.hsn_code,
         fp.selling_price, fp.status, fp.minimum_stock_level, fp.updated_at,
         COALESCE(SUM(cpi.current_stock), 0) AS current_stock
       FROM feed_products fp
       LEFT JOIN feed_categories fc ON fc.id = fp.category_id
       LEFT JOIN center_product_inventory cpi ON cpi.product_id = fp.id AND cpi.organization_id = $2
       WHERE fp.id = $1 AND fp.organization_id = $2
       GROUP BY fp.id, fp.organization_id, fp.category_id, fc.code, fc.name, fp.code, fp.name, fp.description,
                fp.base_unit, fp.pack_size, fp.pack_unit, fp.default_purchase_price, fp.weighted_avg_cost,
                fp.cost_basis_known, fp.tax_rate_percent, fp.hsn_code,
                fp.selling_price, fp.status, fp.minimum_stock_level, fp.updated_at;`, [productId, organizationId]);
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
        const { productId, quantity, centerId, unitCost, purchaseRate, supplierId, referenceNumber, notes, reason, idempotencyKey: bodyIdempotencyKey, organizationId: bodyOrganizationId, } = req.body || {};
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
        if (supplierId && !isValidUuid(supplierId)) {
            res.status(400).json({ success: false, error: 'Invalid supplierId format.' });
            return;
        }
        const rawUnitCost = unitCost ?? purchaseRate;
        const hasExplicitUnitCost = rawUnitCost !== undefined && rawUnitCost !== null && String(rawUnitCost).trim() !== '';
        const parsedExplicitUnitCost = hasExplicitUnitCost ? Number(rawUnitCost) : null;
        if (hasExplicitUnitCost && (!Number.isFinite(parsedExplicitUnitCost) || (parsedExplicitUnitCost ?? -1) < 0)) {
            res.status(400).json({ success: false, error: 'Unit purchase cost must be zero or positive.' });
            return;
        }
        const tenantDb = await getStrictPaymentTenantDb(organizationId);
        const effectiveIdempKey = typeof bodyIdempotencyKey === 'string' && bodyIdempotencyKey.trim().length > 0
            ? buildBoundedIdempotencyKey(bodyIdempotencyKey.trim(), 'STK-IN')
            : `STK-IN-${crypto.randomUUID()}`;
        const outcome = await tenantDb.withTransaction(async (tx) => {
            await ensureAuthorizedSuperAdminInTenantDb(tx, organizationId, req.user);
            const prodRes = await tx.query(`SELECT id, code, name, base_unit, default_purchase_price, weighted_avg_cost,
                COALESCE(cost_basis_known, TRUE) AS cost_basis_known,
                selling_price, minimum_stock_level, status
         FROM feed_products
         WHERE id = $1 AND organization_id = $2
         FOR UPDATE;`, [productId, organizationId]);
            if (prodRes.rows.length === 0) {
                return { ok: false, errorStatus: 404, error: 'Feed product not found in this dairy.' };
            }
            const product = prodRes.rows[0];
            const effectiveCost = parsedExplicitUnitCost !== null
                ? parsedExplicitUnitCost
                : product.cost_basis_known
                    ? Number(product.weighted_avg_cost || product.default_purchase_price || 0)
                    : null;
            if (effectiveCost === null || effectiveCost <= 0) {
                return {
                    ok: false,
                    errorStatus: 400,
                    error: 'Explicit positive purchase unit cost is required (never fabricated from selling price).',
                };
            }
            if (supplierId) {
                const supRes = await tx.query(`SELECT id FROM feed_suppliers WHERE id = $1 AND organization_id = $2 LIMIT 1;`, [supplierId, organizationId]);
                if (supRes.rows.length === 0) {
                    return { ok: false, errorStatus: 404, error: 'Supplier not found in this dairy.' };
                }
            }
            let effectiveCenterId;
            try {
                const stockScope = await resolveStaffCenterScope(req, {
                    organizationId,
                    db: tx,
                    requestedCenterId: centerId,
                    allowSuperAdmin: true,
                    requiredOrgPermissions: ['feed:manage'],
                    requiredCenterPermissions: ['feed:manage'],
                });
                if (!stockScope.isOrganizationWide) {
                    if (!stockScope.effectiveCenterId) {
                        return {
                            ok: false,
                            errorStatus: 403,
                            error: 'Explicit authorized centerId is required for multi-center stock receipt.',
                        };
                    }
                    effectiveCenterId = stockScope.effectiveCenterId;
                }
                else if (stockScope.effectiveCenterId) {
                    effectiveCenterId = stockScope.effectiveCenterId;
                }
                else {
                    const centerRes = await tx.query(`SELECT id FROM dairy_centers WHERE organization_id = $1 ORDER BY created_at ASC LIMIT 1;`, [organizationId]);
                    effectiveCenterId = centerRes.rows[0]?.id;
                }
            }
            catch (scopeErr) {
                return {
                    ok: false,
                    errorStatus: typeof scopeErr?.statusCode === 'number' ? scopeErr.statusCode : 403,
                    error: scopeErr?.message || 'Unauthorized collection center for stock receipt.',
                };
            }
            if (!effectiveCenterId) {
                return { ok: false, errorStatus: 400, error: 'A valid dairy centerId is required for stock receipt.' };
            }
            // Compute org-wide WAC BEFORE mutating stock balance
            const wacInfo = await updateProductWacOnReceipt(tx, {
                organizationId,
                productId,
                incomingQty: qty,
                incomingUnitCost: effectiveCost,
            });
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
            const noteText = (typeof notes === 'string' && notes.trim()) ||
                (typeof reason === 'string' && reason.trim()) ||
                (referenceNumber ? `Stock receipt Ref ${referenceNumber}` : 'Stock receipt by Dairy Admin');
            await tx.query(`INSERT INTO stock_movements (
           organization_id, center_id, product_id, movement_type, direction,
           quantity, quantity_delta, base_unit, balance_after, unit_cost, cost_basis_known,
           supplier_id, reference_transaction_type, reference_id, actor_id, idempotency_key, notes
         ) VALUES (
           $1, $2, $3, 'PURCHASE_RECEIPT', 'IN',
           $4, $4, $5, $6, $7, TRUE,
           $8, 'INVENTORY_ADJUSTMENT', $9, $10, $11, $12
         );`, [
                organizationId,
                effectiveCenterId,
                productId,
                qty,
                product.base_unit || 'BAG',
                newStock,
                round4(effectiveCost),
                supplierId || null,
                inventoryId,
                req.user.userId,
                effectiveIdempKey,
                noteText,
            ]);
            return {
                ok: true,
                newStock: totalStock,
                centerStock: newStock,
                centerId: effectiveCenterId,
                unitCost: round4(effectiveCost),
                weightedAvgCost: wacInfo.newWac,
                product,
            };
        });
        if (!outcome.ok) {
            res.status(outcome.errorStatus).json({ success: false, error: outcome.error });
            return;
        }
        res.json({
            success: true,
            message: `Stock added successfully: +${qty} units @ ₹${outcome.unitCost}. New WAC: ₹${outcome.weightedAvgCost.toFixed(2)}.`,
            data: {
                id: productId,
                productId,
                dairyId: organizationId,
                sku: outcome.product.code,
                code: outcome.product.code,
                name: outcome.product.name,
                unit: outcome.product.base_unit || 'BAG',
                purchaseRate: outcome.unitCost,
                weightedAvgCost: outcome.weightedAvgCost,
                costBasisKnown: true,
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
        const { customerId, productId, quantity, centerId, paymentMode = 'CREDIT', paymentReference, notes, idempotencyKey: bodyIdempotencyKey, organizationId: bodyOrganizationId, } = req.body || {};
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
        const paymentChannel = rawMode === 'ONLINE' || rawMode === 'UPI'
            ? 'ONLINE'
            : rawMode === 'CASH'
                ? 'CASH'
                : 'LEDGER_DEBIT';
        const storedPaymentMode = paymentChannel === 'LEDGER_DEBIT' ? 'CREDIT' : paymentChannel;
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
        const saleNumber = `FS-${Date.now().toString().slice(-6)}-${Math.floor(10 + Math.random() * 89)}`;
        const outcome = await tenantDb.withTransaction(async (tx) => {
            await ensureAuthorizedSuperAdminInTenantDb(tx, organizationId, req.user);
            if (callerIdempKey) {
                const existingSaleRes = await tx.query(`SELECT fs.id, fs.invoice_number, fs.customer_id, c.full_name AS customer_name, c.farmer_code,
                  fs.center_id, fs.total_amount, fs.payment_mode, COALESCE(fs.payment_channel, fs.payment_mode) AS payment_channel,
                  fs.payment_reference, fs.ledger_transaction_id, fs.cash_ledger_entry_id,
                  COALESCE(fs.total_cogs, 0) AS total_cogs, COALESCE(fs.gross_profit, 0) AS gross_profit,
                  COALESCE(fs.cost_basis_complete, TRUE) AS cost_basis_complete, fs.notes, fs.created_at,
                  fsi.product_id, fp.name AS product_name, fp.base_unit, fsi.quantity, fsi.unit_price,
                  COALESCE(fsi.unit_cost_wac, 0) AS unit_cost_wac
           FROM feed_sales fs
           JOIN customers c ON c.id = fs.customer_id
           LEFT JOIN feed_sale_items fsi ON fsi.sale_id = fs.id
           LEFT JOIN feed_products fp ON fp.id = fsi.product_id
           WHERE fs.idempotency_key = $1 AND fs.organization_id = $2
           LIMIT 1;`, [callerIdempKey, organizationId]);
                if (existingSaleRes.rows.length > 0) {
                    const existing = existingSaleRes.rows[0];
                    const replayMode = existing.payment_mode === 'CREDIT' || existing.payment_mode === 'LEDGER_DEBIT'
                        ? 'LEDGER_DEBIT'
                        : existing.payment_channel === 'ONLINE' || existing.payment_mode === 'ONLINE'
                            ? 'ONLINE'
                            : 'CASH';
                    const existingQty = Number(existing.quantity || qty);
                    if (String(existing.customer_id) !== customerId ||
                        String(existing.product_id || productId) !== productId ||
                        Math.abs(existingQty - qty) > 0.0001 ||
                        replayMode !== paymentChannel) {
                        return {
                            ok: false,
                            errorStatus: 409,
                            error: 'IDEMPOTENCY_PAYLOAD_MISMATCH: Idempotency key was already used for a different feed sale.',
                        };
                    }
                    const purchaseDate = existing.created_at ? new Date(existing.created_at).toISOString().split('T')[0] : new Date().toISOString().split('T')[0];
                    return {
                        ok: true,
                        isReplay: true,
                        id: existing.id,
                        dairyId: organizationId,
                        centerId: existing.center_id,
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
                        unitCostWac: Number(existing.unit_cost_wac || 0),
                        totalCogs: Number(existing.total_cogs || 0),
                        grossProfit: Number(existing.gross_profit || 0),
                        costBasisComplete: Boolean(existing.cost_basis_complete),
                        paymentMode: replayMode,
                        paymentChannel: replayMode,
                        paymentReference: existing.payment_reference || null,
                        cashLedgerEntryId: existing.cash_ledger_entry_id || null,
                        notes: existing.notes || '',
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
            // 2. Verify Product exists and is active (including WAC & cost_basis_known for genuine COGS)
            const prodRes = await tx.query(`SELECT id, name, base_unit, selling_price, weighted_avg_cost, default_purchase_price,
                COALESCE(cost_basis_known, TRUE) AS cost_basis_known, status
         FROM feed_products
         WHERE id = $1 AND organization_id = $2;`, [productId, organizationId]);
            if (prodRes.rows.length === 0) {
                return { ok: false, errorStatus: 404, error: 'Feed product not found.' };
            }
            const product = prodRes.rows[0];
            if (product.status !== 'ACTIVE') {
                return { ok: false, errorStatus: 400, error: `Product '${product.name}' is inactive or discontinued.` };
            }
            // 3. Resolve & validate Center inside dairy + enforce center-scoped operator restrictions + lock inventory
            let isCenterRestrictedCaller = false;
            let effectiveCenterId;
            try {
                const saleScope = await resolveStaffCenterScope(req, {
                    organizationId,
                    db: tx,
                    requestedCenterId: centerId,
                    allowSuperAdmin: true,
                });
                isCenterRestrictedCaller = !saleScope.isOrganizationWide;
                if (!saleScope.isOrganizationWide) {
                    if (customer.primary_center_id &&
                        !saleScope.allowedCenterIds.some((id) => id.toLowerCase() === String(customer.primary_center_id).toLowerCase())) {
                        return {
                            ok: false,
                            errorStatus: 403,
                            error: 'Cross-center feed sale blocked: customer belongs to a different collection center.',
                        };
                    }
                    effectiveCenterId =
                        saleScope.effectiveCenterId ||
                            (customer.primary_center_id &&
                                saleScope.allowedCenterIds.some((id) => id.toLowerCase() === String(customer.primary_center_id).toLowerCase())
                                ? customer.primary_center_id
                                : undefined);
                    if (!effectiveCenterId) {
                        return {
                            ok: false,
                            errorStatus: 403,
                            error: 'Explicit authorized centerId is required for multi-center feed sale.',
                        };
                    }
                }
                else {
                    effectiveCenterId = (saleScope.effectiveCenterId || customer.primary_center_id || req.user?.centerId);
                    if (!effectiveCenterId) {
                        const centerRes = await tx.query(`SELECT id FROM dairy_centers WHERE organization_id = $1 ORDER BY created_at ASC LIMIT 1;`, [organizationId]);
                        effectiveCenterId = centerRes.rows[0]?.id;
                    }
                }
            }
            catch (scopeErr) {
                return {
                    ok: false,
                    errorStatus: typeof scopeErr?.statusCode === 'number' ? scopeErr.statusCode : 403,
                    error: scopeErr?.message || 'Cross-center feed sale blocked: unauthorized center.',
                };
            }
            if (!effectiveCenterId) {
                return { ok: false, errorStatus: 400, error: 'Dairy center could not be resolved for feed sale.' };
            }
            // 4. Lock & Decrement Stock Atomically (Prevent Negative Stock)
            let invRes = await tx.query(`SELECT id, center_id, current_stock
         FROM center_product_inventory
         WHERE product_id = $1 AND center_id = $2 AND organization_id = $3
         FOR UPDATE;`, [productId, effectiveCenterId, organizationId]);
            // If caller is dairy-wide (not center-restricted) and did not force a specific centerId,
            // check if another center in the SAME dairy organization holds sufficient stock.
            if (!centerId && !isCenterRestrictedCaller && (invRes.rows.length === 0 || Number(invRes.rows[0].current_stock) < qty)) {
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
            // 5. Calculate Revenue, Realized WAC Cost (COGS), and Gross Profit in Integer Paise
            const unitPrice = Number(product.selling_price);
            const totalPaise = Math.round((qty * unitPrice + Number.EPSILON) * 100);
            const totalAmount = totalPaise / 100;
            const rawWac = Number(product.weighted_avg_cost || 0) > 0
                ? Number(product.weighted_avg_cost)
                : Number(product.default_purchase_price || 0);
            const costBasisKnown = Boolean(product.cost_basis_known) && rawWac > 0;
            const unitCostWac = costBasisKnown ? round4(rawWac) : 0;
            const totalCogs = costBasisKnown ? round2(qty * unitCostWac) : 0;
            const grossProfit = costBasisKnown ? round2(totalAmount - totalCogs) : 0;
            // 6. Post Customer Ledger Debit ONLY for CREDIT / LEDGER_DEBIT sales,
            //    and post isolated Feed Cash/Bank Treasury INFLOW for CASH / ONLINE sales (zero customer debt!).
            let ledgerReference = null;
            let balanceAfter = null;
            let cashLedgerEntryId = null;
            const saleId = crypto.randomUUID();
            const cleanNotes = typeof notes === 'string' ? notes.trim() : '';
            const cleanPaymentRef = typeof paymentReference === 'string' && paymentReference.trim()
                ? paymentReference.trim().slice(0, 120)
                : null;
            if (paymentChannel === 'LEDGER_DEBIT' && totalAmount > 0) {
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
            else if ((paymentChannel === 'CASH' || paymentChannel === 'ONLINE') && totalAmount > 0) {
                const cashEntry = await postFeedCashLedgerEntry(tx, {
                    organizationId,
                    centerId: effectiveCenterId,
                    entryType: paymentChannel === 'ONLINE' ? 'ONLINE_SALE_RECEIPT' : 'CASH_SALE_RECEIPT',
                    paymentChannel: paymentChannel === 'ONLINE' ? 'ONLINE' : 'CASH',
                    direction: 'INFLOW',
                    amount: totalAmount,
                    referenceEntity: 'FEED_SALE',
                    referenceId: saleId,
                    customerId,
                    paymentReference: cleanPaymentRef,
                    description: `${paymentChannel} feed sale receipt: ${qty}x ${product.name} (${saleNumber})`,
                    idempotencyKey: `SALE-CASH-${effectiveIdempKey}`,
                    actorId: req.user.userId,
                });
                cashLedgerEntryId = cashEntry.id;
            }
            // 7. Record Feed Sale & Sale Items atomically in the same transaction
            await tx.query(`INSERT INTO feed_sales (
           id, organization_id, center_id, customer_id, invoice_number, receipt_number,
           subtotal, tax_amount, total_amount, payment_mode, payment_channel, payment_reference,
           total_cogs, gross_profit, cost_basis_complete, cash_ledger_entry_id, notes,
           status, idempotency_key, ledger_transaction_id, created_by
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, 0.00, $7, $8, $9, $10,
           $11, $12, $13, $14, $15,
           'COMPLETED', $16, $17, $18
         );`, [
                saleId,
                organizationId,
                effectiveCenterId,
                customerId,
                saleNumber,
                `REC-${saleNumber}`,
                totalAmount,
                storedPaymentMode,
                paymentChannel,
                cleanPaymentRef,
                totalCogs,
                grossProfit,
                costBasisKnown,
                cashLedgerEntryId,
                cleanNotes || null,
                effectiveIdempKey,
                ledgerReference,
                req.user.userId,
            ]);
            await tx.query(`INSERT INTO feed_sale_items (
           sale_id, product_id, quantity, unit, base_quantity, unit_price,
           unit_cost_wac, cogs_amount, cost_basis_known, total_amount
         ) VALUES ($1, $2, $3, $4, $3, $5, $6, $7, $8, $9);`, [
                saleId,
                productId,
                qty,
                product.base_unit || 'BAG',
                unitPrice,
                unitCostWac,
                totalCogs,
                costBasisKnown,
                totalAmount,
            ]);
            // 8. Record Append-Only Stock Movement (CUSTOMER_SALE) using realized WAC cost (NEVER selling price!)
            const movementNote = cleanNotes || `Feed sale to ${customer.full_name} (${paymentChannel})`;
            await tx.query(`INSERT INTO stock_movements (
           organization_id, center_id, product_id, movement_type, direction,
           quantity, quantity_delta, base_unit, balance_after, unit_cost, cost_basis_known,
           reference_transaction_type, reference_id, actor_id, idempotency_key, notes
         ) VALUES (
           $1, $2, $3, 'CUSTOMER_SALE', 'OUT',
           $4, $5, $6, $7, $8, $9,
           'FEED_SALE', $10, $11, $12, $13
         );`, [
                organizationId,
                effectiveCenterId,
                productId,
                qty,
                -qty,
                product.base_unit || 'BAG',
                centerRemainingStock,
                unitCostWac,
                costBasisKnown,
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
                unitCostWac,
                totalCogs,
                grossProfit,
                costBasisComplete: costBasisKnown,
                paymentMode: paymentChannel,
                paymentChannel,
                paymentReference: cleanPaymentRef,
                cashLedgerEntryId,
                backendPaymentMode: storedPaymentMode,
                purchaseDate: new Date().toISOString().split('T')[0],
                remainingStock,
                ledgerReference,
                ledgerReferenceId: ledgerReference,
                balanceAfter,
                recordedBy: req.user?.fullName || 'Dairy Admin',
                notes: cleanNotes,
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
// 5. Get Feed Sales (Filtered by Dairy, Customer, Center, PaymentMode, Category, Date Range & Search)
router.get('/sales', authenticate, authorizePermission('feed:read', 'feed:manage', 'feed:sell', 'feed:sale', 'feed:view_own'), async (req, res, next) => {
    try {
        let customerId = req.query['customerId'];
        if (customerId && !isValidUuid(customerId)) {
            res.status(400).json({ success: false, error: 'Invalid customerId format.' });
            return;
        }
        const isCustomerCaller = req.user?.actorType === 'CUSTOMER' ||
            req.user?.role === 'FARMER_CUSTOMER' ||
            req.user?.role === 'GUEST_FARMER';
        if (isCustomerCaller) {
            if (customerId && customerId !== req.user?.userId) {
                res.status(403).json({
                    success: false,
                    error: 'Cross-customer query blocked: customer can only view their own feed purchases.',
                });
                return;
            }
            customerId = req.user?.userId;
        }
        const organizationId = resolveStrictFeedOrgId(req, res);
        if (!organizationId)
            return;
        const client = await getStrictPaymentTenantDb(organizationId);
        const requestedAll = String(req.query['allCenters'] || '').toLowerCase() === 'true' ||
            String(req.query['scope'] || '').toUpperCase() === 'ALL';
        const rawCenterQuery = typeof req.query['centerId'] === 'string' ? req.query['centerId'].trim() : '';
        let centerScope = null;
        if (isCustomerCaller) {
            if (rawCenterQuery &&
                req.user?.centerId &&
                rawCenterQuery.toLowerCase() !== req.user.centerId.toLowerCase()) {
                res.status(403).json({
                    success: false,
                    error: 'Cross-center feed sales query blocked for farmer account.',
                });
                return;
            }
        }
        else {
            centerScope = await resolveStaffCenterScope(req, {
                organizationId,
                db: client,
                requestedCenterId: req.query['centerId'],
                requestedAll,
                allowSuperAdmin: true,
                requiredOrgPermissions: ['feed:read', 'feed:manage', 'feed:sell', 'feed:sale'],
                requiredCenterPermissions: ['feed:read', 'feed:manage', 'feed:sell', 'feed:sale'],
            });
        }
        const categoryId = typeof req.query['categoryId'] === 'string' && req.query['categoryId'].trim()
            ? req.query['categoryId'].trim()
            : null;
        const rawPaymentMode = typeof req.query['paymentMode'] === 'string' && req.query['paymentMode'].trim() && req.query['paymentMode'] !== 'ALL'
            ? req.query['paymentMode'].trim().toUpperCase()
            : null;
        const fromDate = typeof req.query['fromDate'] === 'string' && req.query['fromDate'].trim()
            ? req.query['fromDate'].trim().slice(0, 10)
            : null;
        const toDate = typeof req.query['toDate'] === 'string' && req.query['toDate'].trim()
            ? req.query['toDate'].trim().slice(0, 10)
            : null;
        const search = typeof req.query['search'] === 'string' ? req.query['search'].trim().toLowerCase() : '';
        const limit = Math.min(500, Math.max(1, Number(req.query['limit'] || 200)));
        const params = [organizationId];
        const clauses = [];
        if (customerId) {
            params.push(customerId);
            clauses.push(`fs.customer_id = $${params.length}`);
        }
        if (centerScope && !centerScope.isOrganizationWide) {
            clauses.push(buildSqlInClause('fs.center_id', centerScope.allowedCenterIds, params));
        }
        else if (centerScope?.effectiveCenterId) {
            params.push(centerScope.effectiveCenterId);
            clauses.push(`fs.center_id = $${params.length}`);
        }
        if (categoryId) {
            params.push(categoryId);
            clauses.push(`fp.category_id = $${params.length}`);
        }
        if (fromDate) {
            params.push(fromDate);
            clauses.push(`fs.created_at::date >= $${params.length}::date`);
        }
        if (toDate) {
            params.push(toDate);
            clauses.push(`fs.created_at::date <= $${params.length}::date`);
        }
        if (rawPaymentMode) {
            if (rawPaymentMode === 'LEDGER_DEBIT' || rawPaymentMode === 'CREDIT') {
                clauses.push(`fs.payment_mode IN ('CREDIT', 'LEDGER_DEBIT')`);
            }
            else if (rawPaymentMode === 'ONLINE') {
                clauses.push(`(fs.payment_mode = 'ONLINE' OR fs.payment_channel = 'ONLINE' OR sm.notes LIKE '%[ONLINE_UPI]%')`);
            }
            else if (rawPaymentMode === 'CASH') {
                clauses.push(`fs.payment_mode = 'CASH' AND COALESCE(fs.payment_channel, 'CASH') <> 'ONLINE' AND COALESCE(sm.notes, '') NOT LIKE '%[ONLINE_UPI]%'`);
            }
        }
        if (search) {
            params.push(`%${search}%`);
            clauses.push(`(LOWER(c.full_name) LIKE $${params.length} OR LOWER(c.farmer_code) LIKE $${params.length} OR LOWER(fs.invoice_number) LIKE $${params.length} OR LOWER(COALESCE(fp.name, '')) LIKE $${params.length})`);
        }
        params.push(limit);
        const query = `
      SELECT 
        fs.id,
        fs.organization_id,
        fs.center_id,
        dc.name AS center_name,
        fs.invoice_number AS sale_number,
        fs.customer_id,
        c.full_name AS customer_name,
        c.farmer_code,
        fs.total_amount,
        COALESCE(fs.total_cogs, 0) AS total_cogs,
        COALESCE(fs.gross_profit, 0) AS gross_profit,
        COALESCE(fs.cost_basis_complete, TRUE) AS cost_basis_complete,
        fs.payment_mode,
        fs.payment_channel,
        fs.payment_reference,
        fs.cash_ledger_entry_id,
        fs.status AS payment_status,
        fs.ledger_transaction_id,
        fs.sale_date,
        fs.created_at,
        COALESCE(fs.notes, sm.notes) AS sale_notes,
        fsi.id AS sale_item_id,
        fsi.product_id,
        COALESCE(fp.name, 'Feed Product') AS product_name,
        COALESCE(fsi.unit, fp.base_unit, 'BAG') AS unit,
        COALESCE(fsi.quantity, 1) AS quantity,
        COALESCE(fsi.unit_price, fs.total_amount) AS unit_price,
        COALESCE(fsi.unit_cost_wac, 0) AS unit_cost_wac,
        u.full_name AS recorded_by
      FROM feed_sales fs
      JOIN customers c ON c.id = fs.customer_id
      LEFT JOIN dairy_centers dc ON dc.id = fs.center_id
      LEFT JOIN feed_sale_items fsi ON fsi.sale_id = fs.id
      LEFT JOIN feed_products fp ON fp.id = fsi.product_id
      LEFT JOIN users u ON u.id = fs.created_by
      LEFT JOIN stock_movements sm ON sm.reference_id = fs.id AND sm.reference_transaction_type = 'FEED_SALE'
      WHERE fs.organization_id = $1
        ${clauses.length > 0 ? `AND ${clauses.join(' AND ')}` : ''}
      ORDER BY fs.created_at DESC
      LIMIT $${params.length};
    `;
        const result = await client.query(query, params);
        const saleIds = Array.from(new Set(result.rows.map((r) => String(r.id))));
        const returnedBySaleId = new Map();
        if (saleIds.length > 0) {
            const retRes = await client.query(`SELECT sale_id, COALESCE(SUM(return_quantity), 0) AS ret_qty,
                COALESCE(SUM(credit_amount), 0) AS ret_amt,
                COALESCE(SUM(COALESCE(cogs_reversed, 0)), 0) AS ret_cogs
         FROM feed_returns
         WHERE organization_id = $1
         GROUP BY sale_id;`, [organizationId]);
            for (const rr of retRes.rows) {
                returnedBySaleId.set(String(rr.sale_id), {
                    qty: Number(rr.ret_qty || 0),
                    amount: Number(rr.ret_amt || 0),
                    cogs: Number(rr.ret_cogs || 0),
                });
            }
        }
        const sales = result.rows.map((r) => {
            const isoDate = r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString();
            const notesStr = String(r.sale_notes || '');
            const displayPaymentMode = r.payment_mode === 'CREDIT' || r.payment_mode === 'LEDGER_DEBIT'
                ? 'LEDGER_DEBIT'
                : r.payment_mode === 'ONLINE' || r.payment_channel === 'ONLINE' || notesStr.includes('[ONLINE_UPI]')
                    ? 'ONLINE'
                    : (r.payment_mode || 'CASH');
            const soldQty = Number(r.quantity || 0);
            const retInfo = returnedBySaleId.get(String(r.id)) || { qty: 0, amount: 0, cogs: 0 };
            const returnableQuantity = Math.max(0, Number((soldQty - retInfo.qty).toFixed(3)));
            return {
                id: r.id,
                saleItemId: r.sale_item_id || null,
                dairyId: r.organization_id || organizationId,
                centerId: r.center_id || null,
                centerName: r.center_name || 'Main Center',
                saleId: r.sale_number,
                saleNumber: r.sale_number,
                customerId: r.customer_id,
                customerName: r.customer_name,
                customerCode: r.farmer_code,
                productId: r.product_id || '',
                productName: r.product_name,
                unit: r.unit || 'BAG',
                quantity: soldQty,
                returnedQuantity: retInfo.qty,
                returnableQuantity,
                returnedAmount: retInfo.amount,
                unitPrice: Number(r.unit_price),
                unitCostWac: Number(r.unit_cost_wac || 0),
                amount: Number(r.total_amount),
                totalAmount: Number(r.total_amount),
                totalCogs: Number(r.total_cogs || 0),
                grossProfit: Number(r.gross_profit || 0),
                costBasisComplete: Boolean(r.cost_basis_complete),
                paymentMode: displayPaymentMode,
                paymentReference: r.payment_reference || null,
                cashLedgerEntryId: r.cash_ledger_entry_id || null,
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
// 6. Get Feed Stock Movements (Filtered)
router.get('/movements', authenticate, authorizePermission('feed:read', 'feed:manage', 'feed:sale', 'feed:sell'), async (req, res, next) => {
    try {
        const organizationId = resolveStrictFeedOrgId(req, res);
        if (!organizationId)
            return;
        const client = await getStrictPaymentTenantDb(organizationId);
        const requestedAll = String(req.query['allCenters'] || '').toLowerCase() === 'true' ||
            String(req.query['scope'] || '').toUpperCase() === 'ALL';
        const movScope = await resolveStaffCenterScope(req, {
            organizationId,
            db: client,
            requestedCenterId: req.query['centerId'],
            requestedAll,
            allowSuperAdmin: true,
            requiredOrgPermissions: ['feed:read', 'feed:manage', 'feed:sale', 'feed:sell'],
            requiredCenterPermissions: ['feed:read', 'feed:manage', 'feed:sale', 'feed:sell'],
        });
        const productId = typeof req.query['productId'] === 'string' && req.query['productId'].trim()
            ? req.query['productId'].trim()
            : null;
        const movementType = typeof req.query['movementType'] === 'string' && req.query['movementType'].trim() && req.query['movementType'] !== 'ALL'
            ? req.query['movementType'].trim().toUpperCase()
            : null;
        const fromDate = typeof req.query['fromDate'] === 'string' && req.query['fromDate'].trim()
            ? req.query['fromDate'].trim().slice(0, 10)
            : null;
        const toDate = typeof req.query['toDate'] === 'string' && req.query['toDate'].trim()
            ? req.query['toDate'].trim().slice(0, 10)
            : null;
        const search = typeof req.query['search'] === 'string' ? req.query['search'].trim().toLowerCase() : '';
        const limit = Math.min(500, Math.max(1, Number(req.query['limit'] || 200)));
        const params = [organizationId];
        const clauses = [];
        if (!movScope.isOrganizationWide) {
            clauses.push(buildSqlInClause('sm.center_id', movScope.allowedCenterIds, params));
        }
        else if (movScope.effectiveCenterId) {
            params.push(movScope.effectiveCenterId);
            clauses.push(`sm.center_id = $${params.length}`);
        }
        if (productId) {
            params.push(productId);
            clauses.push(`sm.product_id = $${params.length}`);
        }
        if (movementType) {
            params.push(movementType);
            clauses.push(`sm.movement_type = $${params.length}`);
        }
        if (fromDate) {
            params.push(fromDate);
            clauses.push(`sm.movement_timestamp::date >= $${params.length}::date`);
        }
        if (toDate) {
            params.push(toDate);
            clauses.push(`sm.movement_timestamp::date <= $${params.length}::date`);
        }
        if (search) {
            params.push(`%${search}%`);
            clauses.push(`(LOWER(fp.name) LIKE $${params.length} OR LOWER(COALESCE(sm.notes, '')) LIKE $${params.length})`);
        }
        params.push(limit);
        const result = await client.query(`SELECT 
         sm.id,
         sm.organization_id,
         sm.center_id,
         dc.name AS center_name,
         sm.product_id,
         fp.name AS product_name,
         sm.movement_type,
         sm.direction,
         sm.quantity,
         sm.quantity_delta,
         sm.balance_after,
         sm.unit_cost,
         COALESCE(sm.cost_basis_known, TRUE) AS cost_basis_known,
         sm.supplier_id,
         sm.purchase_id,
         (sm.quantity * COALESCE(sm.unit_cost, 0)) AS total_cost,
         COALESCE(sm.idempotency_key, sm.reference_id::text) AS reference_number,
         sm.reference_id,
         sm.notes,
         u.full_name AS actor_name,
         sm.movement_timestamp AS created_at
       FROM stock_movements sm
       JOIN feed_products fp ON fp.id = sm.product_id
       LEFT JOIN dairy_centers dc ON dc.id = sm.center_id
       LEFT JOIN users u ON u.id = sm.actor_id
       WHERE sm.organization_id = $1
         ${clauses.length > 0 ? `AND ${clauses.join(' AND ')}` : ''}
       ORDER BY sm.movement_timestamp DESC
       LIMIT $${params.length};`, params);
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
                centerId: m.center_id || null,
                centerName: m.center_name || 'Main Center',
                productId: m.product_id,
                productName: m.product_name,
                movementType: m.movement_type,
                direction: m.direction,
                quantity: signedQty,
                previousStock,
                resultingStock,
                unitCost: Number(m.unit_cost || 0),
                costBasisKnown: Boolean(m.cost_basis_known),
                totalCost: round2(Number(m.total_cost || 0)),
                supplierId: m.supplier_id || null,
                purchaseId: m.purchase_id || null,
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
// ============================================================================
// 7. FEED SUPPLIERS & PAYABLES MANAGEMENT
// ============================================================================
router.get('/suppliers', authenticate, authorizePermission('feed:read', 'feed:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveStrictFeedOrgId(req, res);
        if (!organizationId)
            return;
        const client = await getStrictPaymentTenantDb(organizationId);
        const resRows = await client.query(`SELECT fs.id, fs.organization_id, fs.supplier_code, fs.name, fs.contact_person,
              fs.phone_number, fs.email, fs.address, fs.gst_number, fs.pan_number,
              fs.outstanding_balance, fs.status, fs.created_at, fs.updated_at
       FROM feed_suppliers fs
       WHERE fs.organization_id = $1
       ORDER BY fs.name ASC;`, [organizationId]);
        const purAggRes = await client.query(`SELECT supplier_id,
              COUNT(*) AS purchase_count,
              COALESCE(SUM(total_amount), 0) AS total_purchased,
              COALESCE(SUM(COALESCE(paid_amount, 0)), 0) AS total_paid
       FROM feed_purchases
       WHERE organization_id = $1 AND status <> 'CANCELLED'
       GROUP BY supplier_id;`, [organizationId]);
        const aggMap = new Map();
        for (const r of purAggRes.rows) {
            aggMap.set(String(r.supplier_id), r);
        }
        const suppliers = resRows.rows.map((s) => {
            const agg = aggMap.get(String(s.id));
            return {
                id: s.id,
                organizationId: s.organization_id,
                supplierCode: s.supplier_code,
                name: s.name,
                contactPerson: s.contact_person || null,
                phoneNumber: s.phone_number,
                email: s.email || null,
                address: s.address || null,
                gstNumber: s.gst_number || null,
                panNumber: s.pan_number || null,
                outstandingBalance: round2(Number(s.outstanding_balance || 0)),
                purchaseCount: Number(agg?.purchase_count || 0),
                totalPurchased: round2(Number(agg?.total_purchased || 0)),
                totalPaid: round2(Number(agg?.total_paid || 0)),
                status: s.status || 'ACTIVE',
                createdAt: s.created_at ? new Date(s.created_at).toISOString() : new Date().toISOString(),
            };
        });
        res.json({ success: true, count: suppliers.length, data: suppliers });
    }
    catch (err) {
        next(err);
    }
});
router.post('/suppliers', authenticate, authorizePermission('feed:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveStrictFeedOrgId(req, res, req.body?.organizationId);
        if (!organizationId)
            return;
        const { supplierCode, name, contactPerson, phoneNumber, email, address, gstNumber, panNumber, } = req.body || {};
        if (!name || typeof name !== 'string' || name.trim().length < 2) {
            res.status(400).json({ success: false, error: 'Supplier name (min 2 chars) is required.' });
            return;
        }
        if (!phoneNumber || typeof phoneNumber !== 'string' || phoneNumber.trim().length < 8) {
            res.status(400).json({ success: false, error: 'Valid supplier phoneNumber is required.' });
            return;
        }
        const cleanCode = (typeof supplierCode === 'string' && supplierCode.trim()
            ? supplierCode.trim()
            : `SUP-${Date.now().toString().slice(-6)}`).toUpperCase().slice(0, 50);
        const client = await getStrictPaymentTenantDb(organizationId);
        const id = crypto.randomUUID();
        const ins = await client.query(`INSERT INTO feed_suppliers (
         id, organization_id, supplier_code, name, contact_person, phone_number,
         email, address, gst_number, pan_number, outstanding_balance, status
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0.00, 'ACTIVE')
       RETURNING *;`, [
            id,
            organizationId,
            cleanCode,
            name.trim().slice(0, 150),
            contactPerson ? String(contactPerson).trim().slice(0, 100) : null,
            phoneNumber.trim().slice(0, 20),
            email ? String(email).trim().slice(0, 150) : null,
            address ? String(address).trim() : null,
            gstNumber ? String(gstNumber).trim().toUpperCase().slice(0, 30) : null,
            panNumber ? String(panNumber).trim().toUpperCase().slice(0, 30) : null,
        ]);
        const s = ins.rows[0];
        res.status(201).json({
            success: true,
            data: {
                id: s.id,
                organizationId: s.organization_id,
                supplierCode: s.supplier_code,
                name: s.name,
                contactPerson: s.contact_person || null,
                phoneNumber: s.phone_number,
                email: s.email || null,
                address: s.address || null,
                gstNumber: s.gst_number || null,
                panNumber: s.pan_number || null,
                outstandingBalance: 0,
                purchaseCount: 0,
                totalPurchased: 0,
                totalPaid: 0,
                status: s.status,
            },
        });
    }
    catch (err) {
        if (err?.code === '23505') {
            res.status(409).json({ success: false, error: 'A supplier with this code already exists.' });
            return;
        }
        next(err);
    }
});
// ============================================================================
// 8. FEED PROCUREMENT PURCHASES (WITH WAC, TAX, DISCOUNT, PAYABLE & CASH LEDGER)
// ============================================================================
router.get('/purchases', authenticate, authorizePermission('feed:read', 'feed:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveStrictFeedOrgId(req, res);
        if (!organizationId)
            return;
        const client = await getStrictPaymentTenantDb(organizationId);
        const requestedAll = String(req.query['allCenters'] || '').toLowerCase() === 'true' ||
            String(req.query['scope'] || '').toUpperCase() === 'ALL';
        const purScope = await resolveStaffCenterScope(req, {
            organizationId,
            db: client,
            requestedCenterId: req.query['centerId'],
            requestedAll,
            allowSuperAdmin: true,
            requiredOrgPermissions: ['feed:read', 'feed:manage'],
            requiredCenterPermissions: ['feed:read', 'feed:manage'],
        });
        const supplierId = typeof req.query['supplierId'] === 'string' && req.query['supplierId'].trim() && req.query['supplierId'] !== 'ALL'
            ? req.query['supplierId'].trim()
            : null;
        const statusFilter = typeof req.query['status'] === 'string' && req.query['status'].trim() && req.query['status'] !== 'ALL'
            ? req.query['status'].trim().toUpperCase()
            : null;
        const paymentStatusFilter = typeof req.query['paymentStatus'] === 'string' && req.query['paymentStatus'].trim() && req.query['paymentStatus'] !== 'ALL'
            ? req.query['paymentStatus'].trim().toUpperCase()
            : null;
        const fromDate = typeof req.query['fromDate'] === 'string' && req.query['fromDate'].trim()
            ? req.query['fromDate'].trim().slice(0, 10)
            : null;
        const toDate = typeof req.query['toDate'] === 'string' && req.query['toDate'].trim()
            ? req.query['toDate'].trim().slice(0, 10)
            : null;
        const search = typeof req.query['search'] === 'string' ? req.query['search'].trim().toLowerCase() : '';
        const params = [organizationId];
        const clauses = [];
        if (!purScope.isOrganizationWide) {
            clauses.push(buildSqlInClause('fp.center_id', purScope.allowedCenterIds, params));
        }
        else if (purScope.effectiveCenterId) {
            params.push(purScope.effectiveCenterId);
            clauses.push(`fp.center_id = $${params.length}`);
        }
        if (supplierId) {
            params.push(supplierId);
            clauses.push(`fp.supplier_id = $${params.length}`);
        }
        if (statusFilter) {
            params.push(statusFilter);
            clauses.push(`fp.status = $${params.length}`);
        }
        if (paymentStatusFilter) {
            params.push(paymentStatusFilter);
            clauses.push(`COALESCE(fp.payment_status, 'UNPAID') = $${params.length}`);
        }
        if (fromDate) {
            params.push(fromDate);
            clauses.push(`fp.purchase_date >= $${params.length}::date`);
        }
        if (toDate) {
            params.push(toDate);
            clauses.push(`fp.purchase_date <= $${params.length}::date`);
        }
        if (search) {
            params.push(`%${search}%`);
            clauses.push(`(LOWER(fp.supplier_invoice_number) LIKE $${params.length} OR LOWER(COALESCE(fp.purchase_order_number, '')) LIKE $${params.length} OR LOWER(fs.name) LIKE $${params.length})`);
        }
        const resPurchases = await client.query(`SELECT fp.*, fs.name AS supplier_name, fs.supplier_code, dc.name AS center_name
       FROM feed_purchases fp
       JOIN feed_suppliers fs ON fs.id = fp.supplier_id
       LEFT JOIN dairy_centers dc ON dc.id = fp.center_id
       WHERE fp.organization_id = $1
         ${clauses.length > 0 ? `AND ${clauses.join(' AND ')}` : ''}
       ORDER BY fp.purchase_date DESC, fp.created_at DESC
       LIMIT 200;`, params);
        const itemsRes = await client.query(`SELECT fpi.*, pr.name AS product_name, pr.code AS product_code
       FROM feed_purchase_items fpi
       JOIN feed_purchases fp ON fp.id = fpi.purchase_id
       JOIN feed_products pr ON pr.id = fpi.product_id
       WHERE fp.organization_id = $1;`, [organizationId]);
        const itemsByPurchase = new Map();
        for (const item of itemsRes.rows) {
            const list = itemsByPurchase.get(String(item.purchase_id)) || [];
            list.push({
                id: item.id,
                productId: item.product_id,
                productName: item.product_name,
                productCode: item.product_code,
                quantity: Number(item.quantity),
                unit: item.unit,
                unitCost: Number(item.unit_cost),
                taxRatePercent: Number(item.tax_rate_percent || 0),
                taxAmount: Number(item.tax_amount || 0),
                totalCost: Number(item.total_cost),
                batchNumber: item.batch_number || null,
                expiryDate: item.expiry_date ? String(item.expiry_date).slice(0, 10) : null,
            });
            itemsByPurchase.set(String(item.purchase_id), list);
        }
        const purchases = resPurchases.rows.map((p) => ({
            id: p.id,
            organizationId: p.organization_id,
            centerId: p.center_id,
            centerName: p.center_name || 'Main Center',
            supplierId: p.supplier_id,
            supplierName: p.supplier_name,
            supplierCode: p.supplier_code,
            purchaseOrderNumber: p.purchase_order_number || null,
            supplierInvoiceNumber: p.supplier_invoice_number,
            purchaseDate: p.purchase_date instanceof Date ? p.purchase_date.toISOString().split('T')[0] : String(p.purchase_date).slice(0, 10),
            status: p.status,
            subtotal: round2(Number(p.subtotal || 0)),
            taxAmount: round2(Number(p.tax_amount || 0)),
            discountAmount: round2(Number(p.discount_amount || 0)),
            totalAmount: round2(Number(p.total_amount || 0)),
            paidAmount: round2(Number(p.paid_amount || 0)),
            payableAmount: round2(Number(p.payable_amount ?? p.total_amount ?? 0)),
            paymentStatus: p.payment_status || 'UNPAID',
            paymentMode: p.payment_mode || null,
            paymentReference: p.payment_reference || null,
            notes: p.notes || '',
            receivedAt: p.received_at ? new Date(p.received_at).toISOString() : null,
            items: itemsByPurchase.get(String(p.id)) || [],
        }));
        res.json({ success: true, count: purchases.length, data: purchases });
    }
    catch (err) {
        next(err);
    }
});
async function receivePurchaseInTransaction(tx, params) {
    const purRes = await tx.query(`SELECT * FROM feed_purchases WHERE id = $1 AND organization_id = $2 FOR UPDATE;`, [params.purchaseId, params.organizationId]);
    if (purRes.rows.length === 0) {
        throw Object.assign(new Error('Feed purchase not found in this dairy.'), { statusCode: 404 });
    }
    const purchase = purRes.rows[0];
    if (purchase.status === 'CANCELLED') {
        throw Object.assign(new Error('Cannot receive a cancelled feed purchase.'), { statusCode: 400 });
    }
    if (purchase.status === 'RECEIVED') {
        return { alreadyReceived: true, purchaseId: purchase.id };
    }
    const itemsRes = await tx.query(`SELECT fpi.*, fp.base_unit
     FROM feed_purchase_items fpi
     JOIN feed_products fp ON fp.id = fpi.product_id
     WHERE fpi.purchase_id = $1;`, [purchase.id]);
    if (itemsRes.rows.length === 0) {
        throw Object.assign(new Error('Purchase has no line items to receive.'), { statusCode: 400 });
    }
    const grossLineSum = itemsRes.rows.reduce((s, it) => s + Number(it.total_cost || 0), 0);
    const headerDiscount = Math.max(0, Number(purchase.discount_amount || 0));
    for (const item of itemsRes.rows) {
        const qty = Number(item.base_quantity || item.quantity || 0);
        const lineCost = Number(item.total_cost || 0);
        const allocDiscount = grossLineSum > 0 ? headerDiscount * (lineCost / grossLineSum) : 0;
        const netLandedLineCost = Math.max(0, lineCost - allocDiscount);
        const landedUnitCost = qty > 0 ? round4(netLandedLineCost / qty) : round4(Number(item.unit_cost || 0));
        await updateProductWacOnReceipt(tx, {
            organizationId: params.organizationId,
            productId: item.product_id,
            incomingQty: qty,
            incomingUnitCost: landedUnitCost,
        });
        const invRes = await tx.query(`SELECT id, current_stock FROM center_product_inventory
       WHERE organization_id = $1 AND center_id = $2 AND product_id = $3
       FOR UPDATE;`, [params.organizationId, purchase.center_id, item.product_id]);
        let newStock;
        if (invRes.rows.length > 0) {
            const upd = await tx.query(`UPDATE center_product_inventory
         SET current_stock = current_stock + $1, last_movement_at = NOW(), updated_at = NOW()
         WHERE id = $2
         RETURNING current_stock;`, [qty, invRes.rows[0].id]);
            newStock = Number(upd.rows[0].current_stock);
        }
        else {
            const insInv = await tx.query(`INSERT INTO center_product_inventory (organization_id, center_id, product_id, current_stock, last_movement_at, updated_at)
         VALUES ($1, $2, $3, $4, NOW(), NOW())
         RETURNING current_stock;`, [params.organizationId, purchase.center_id, item.product_id, qty]);
            newStock = Number(insInv.rows[0].current_stock);
        }
        const moveKey = buildBoundedIdempotencyKey(`PUR-REC-${params.idempotencyKey}-${item.id}`, 'PUR-REC');
        await tx.query(`INSERT INTO stock_movements (
         organization_id, center_id, product_id, movement_type, direction,
         quantity, quantity_delta, base_unit, balance_after, unit_cost, cost_basis_known,
         supplier_id, purchase_id, batch_number,
         reference_transaction_type, reference_id, actor_id, idempotency_key, notes
       ) VALUES (
         $1, $2, $3, 'PURCHASE_RECEIPT', 'IN',
         $4, $4, $5, $6, $7, TRUE,
         $8, $9, $10,
         'FEED_PURCHASE', $9, $11, $12, $13
       );`, [
            params.organizationId,
            purchase.center_id,
            item.product_id,
            qty,
            item.base_unit || item.unit || 'BAG',
            newStock,
            landedUnitCost,
            purchase.supplier_id,
            purchase.id,
            item.batch_number || null,
            params.actorId,
            moveKey,
            `Purchase invoice ${purchase.supplier_invoice_number}`,
        ]);
    }
    const paidAmt = round2(Number(purchase.paid_amount || 0));
    const totalAmt = round2(Number(purchase.total_amount || 0));
    const payableAmt = round2(Math.max(0, totalAmt - paidAmt));
    const payStatus = payableAmt <= 0.005 ? 'PAID' : paidAmt > 0 ? 'PARTIALLY_PAID' : 'UNPAID';
    await tx.query(`UPDATE feed_purchases
     SET status = 'RECEIVED',
         received_by = $1,
         received_at = NOW(),
         payable_amount = $2,
         payment_status = $3,
         stock_receipt_idempotency_key = $4,
         updated_at = NOW()
     WHERE id = $5 AND organization_id = $6;`, [params.actorId, payableAmt, payStatus, params.idempotencyKey, purchase.id, params.organizationId]);
    // Increase supplier accounts payable ONLY by net unpaid portion when purchase is received
    if (payableAmt > 0) {
        await tx.query(`UPDATE feed_suppliers
       SET outstanding_balance = outstanding_balance + $1, updated_at = NOW()
       WHERE id = $2 AND organization_id = $3;`, [payableAmt, purchase.supplier_id, params.organizationId]);
    }
    // Record immediate payment (if paidAmount > 0) in feed_supplier_payments + feed_cash_bank_ledger
    if (paidAmt > 0) {
        const channel = normalizePaymentChannel(purchase.payment_mode || 'CASH');
        const mode = normalizeSupplierPaymentMode(purchase.payment_mode || 'CASH');
        const cashEntry = await postFeedCashLedgerEntry(tx, {
            organizationId: params.organizationId,
            centerId: purchase.center_id,
            entryType: 'SUPPLIER_PURCHASE_PAYMENT',
            paymentChannel: channel,
            direction: 'OUTFLOW',
            amount: paidAmt,
            referenceEntity: 'FEED_PURCHASE',
            referenceId: purchase.id,
            supplierId: purchase.supplier_id,
            paymentReference: purchase.payment_reference || null,
            description: `Supplier payment on purchase ${purchase.supplier_invoice_number}`,
            idempotencyKey: `SUP-PUR-CASH-${purchase.id}`,
            actorId: params.actorId,
        });
        const supPayKey = buildBoundedIdempotencyKey(`SUP-PUR-PAY-${purchase.id}`, 'SUP-PAY');
        await tx.query(`INSERT INTO feed_supplier_payments (
         id, organization_id, center_id, supplier_id, purchase_id, amount,
         payment_mode, payment_reference, cash_ledger_entry_id, idempotency_key, actor_id, notes
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (idempotency_key) DO NOTHING;`, [
            crypto.randomUUID(),
            params.organizationId,
            purchase.center_id,
            purchase.supplier_id,
            purchase.id,
            paidAmt,
            mode,
            purchase.payment_reference || null,
            cashEntry.id,
            supPayKey,
            params.actorId,
            `Initial settlement for invoice ${purchase.supplier_invoice_number}`,
        ]);
    }
    return { alreadyReceived: false, purchaseId: purchase.id };
}
router.post('/purchases', authenticate, authorizePermission('feed:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveStrictFeedOrgId(req, res, req.body?.organizationId);
        if (!organizationId)
            return;
        const { supplierId, centerId, supplierInvoiceNumber, purchaseOrderNumber, purchaseDate, discountAmount = 0, paidAmount = 0, paymentMode = 'CASH', paymentReference, receiveImmediately = true, items, notes, idempotencyKey: bodyIdemp, } = req.body || {};
        if (!isValidUuid(supplierId)) {
            res.status(400).json({ success: false, error: 'Valid supplierId is required.' });
            return;
        }
        if (!supplierInvoiceNumber || typeof supplierInvoiceNumber !== 'string' || !supplierInvoiceNumber.trim()) {
            res.status(400).json({ success: false, error: 'supplierInvoiceNumber is required.' });
            return;
        }
        if (!Array.isArray(items) || items.length === 0) {
            res.status(400).json({ success: false, error: 'At least one purchase item is required.' });
            return;
        }
        const effectiveDiscount = round2(Math.max(0, Number(discountAmount || 0)));
        const effectivePaid = round2(Math.max(0, Number(paidAmount || 0)));
        const effectiveDate = typeof purchaseDate === 'string' && purchaseDate.trim()
            ? purchaseDate.trim().slice(0, 10)
            : new Date().toISOString().split('T')[0];
        const client = await getStrictPaymentTenantDb(organizationId);
        const idempKey = typeof bodyIdemp === 'string' && bodyIdemp.trim()
            ? buildBoundedIdempotencyKey(bodyIdemp.trim(), 'FEED-PUR')
            : `FEED-PUR-${crypto.randomUUID()}`;
        const result = await client.withTransaction(async (tx) => {
            await ensureAuthorizedSuperAdminInTenantDb(tx, organizationId, req.user);
            const existing = await tx.query(`SELECT id FROM feed_purchases WHERE idempotency_key = $1 AND organization_id = $2 LIMIT 1;`, [idempKey, organizationId]);
            if (existing.rows.length > 0) {
                return { id: existing.rows[0].id, isReplay: true };
            }
            const supRes = await tx.query(`SELECT id, name FROM feed_suppliers WHERE id = $1 AND organization_id = $2 LIMIT 1;`, [supplierId, organizationId]);
            if (supRes.rows.length === 0) {
                throw Object.assign(new Error('Supplier not found in this dairy.'), { statusCode: 404 });
            }
            let effectiveCenterId = centerId;
            if (effectiveCenterId) {
                const cCheck = await tx.query(`SELECT id FROM dairy_centers WHERE id = $1 AND organization_id = $2 LIMIT 1;`, [effectiveCenterId, organizationId]);
                if (cCheck.rows.length === 0) {
                    throw Object.assign(new Error('Center does not belong to this dairy.'), { statusCode: 403 });
                }
            }
            else {
                const cRes = await tx.query(`SELECT id FROM dairy_centers WHERE organization_id = $1 ORDER BY created_at ASC LIMIT 1;`, [organizationId]);
                effectiveCenterId = cRes.rows[0]?.id;
            }
            if (!effectiveCenterId) {
                throw Object.assign(new Error('A valid centerId is required for procurement.'), { statusCode: 400 });
            }
            let subtotal = 0;
            let totalTax = 0;
            const computedItems = [];
            for (const rawItem of items) {
                const qty = Number(rawItem?.quantity);
                const unitCost = Number(rawItem?.unitCost);
                const taxPct = Math.max(0, Number(rawItem?.taxRatePercent || 0));
                if (!isValidUuid(rawItem?.productId) || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(unitCost) || unitCost < 0) {
                    throw Object.assign(new Error('Each purchase item requires valid productId, positive quantity, and non-negative unitCost.'), { statusCode: 400 });
                }
                const prodRes = await tx.query(`SELECT id, base_unit FROM feed_products WHERE id = $1 AND organization_id = $2 LIMIT 1;`, [rawItem.productId, organizationId]);
                if (prodRes.rows.length === 0) {
                    throw Object.assign(new Error(`Product ${rawItem.productId} not found in this dairy.`), { statusCode: 404 });
                }
                const itemSub = round2(qty * unitCost);
                const itemTax = round2(itemSub * (taxPct / 100));
                const itemTot = round2(itemSub + itemTax);
                subtotal = round2(subtotal + itemSub);
                totalTax = round2(totalTax + itemTax);
                computedItems.push({
                    productId: rawItem.productId,
                    quantity: qty,
                    unit: rawItem.unit || prodRes.rows[0].base_unit || 'BAG',
                    unitCost,
                    taxRatePercent: taxPct,
                    taxAmount: itemTax,
                    totalCost: itemTot,
                    batchNumber: rawItem.batchNumber || null,
                    expiryDate: rawItem.expiryDate || null,
                });
            }
            const netTotal = round2(Math.max(0, subtotal + totalTax - effectiveDiscount));
            const boundedPaid = Math.min(netTotal, effectivePaid);
            const payableAmt = round2(Math.max(0, netTotal - boundedPaid));
            const payStatus = payableAmt <= 0.005 ? 'PAID' : boundedPaid > 0 ? 'PARTIALLY_PAID' : 'UNPAID';
            const purchaseId = crypto.randomUUID();
            await tx.query(`INSERT INTO feed_purchases (
           id, organization_id, center_id, supplier_id, purchase_order_number,
           supplier_invoice_number, purchase_date, status, subtotal, tax_amount, discount_amount,
           total_amount, paid_amount, payable_amount, payment_status, payment_mode, payment_reference,
           idempotency_key, created_by, notes
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6, $7::date, 'ORDERED', $8, $9, $10,
           $11, $12, $13, $14, $15, $16,
           $17, $18, $19
         );`, [
                purchaseId,
                organizationId,
                effectiveCenterId,
                supplierId,
                purchaseOrderNumber || null,
                supplierInvoiceNumber.trim().slice(0, 100),
                effectiveDate,
                subtotal,
                totalTax,
                effectiveDiscount,
                netTotal,
                boundedPaid,
                payableAmt,
                payStatus,
                boundedPaid > 0 ? normalizeSupplierPaymentMode(paymentMode) : null,
                paymentReference ? String(paymentReference).trim().slice(0, 120) : null,
                idempKey,
                req.user.userId,
                notes ? String(notes).trim() : null,
            ]);
            for (const item of computedItems) {
                await tx.query(`INSERT INTO feed_purchase_items (
             id, purchase_id, product_id, quantity, unit, base_quantity,
             unit_cost, tax_rate_percent, tax_amount, total_cost, batch_number, expiry_date
           ) VALUES ($1, $2, $3, $4, $5, $4, $6, $7, $8, $9, $10, $11);`, [
                    crypto.randomUUID(),
                    purchaseId,
                    item.productId,
                    item.quantity,
                    item.unit,
                    item.unitCost,
                    item.taxRatePercent,
                    item.taxAmount,
                    item.totalCost,
                    item.batchNumber,
                    item.expiryDate,
                ]);
            }
            if (receiveImmediately !== false) {
                await receivePurchaseInTransaction(tx, {
                    organizationId,
                    purchaseId,
                    actorId: req.user.userId,
                    idempotencyKey: `REC-${idempKey}`,
                });
            }
            return { id: purchaseId, isReplay: false, totalAmount: netTotal, paidAmount: boundedPaid, payableAmount: payableAmt };
        });
        res.status(result.isReplay ? 200 : 201).json({
            success: true,
            message: result.isReplay ? 'Feed purchase already recorded (replay).' : 'Feed purchase recorded successfully.',
            data: result,
        });
    }
    catch (err) {
        if (err?.statusCode) {
            res.status(err.statusCode).json({ success: false, error: err.message });
            return;
        }
        next(err);
    }
});
router.post('/purchases/:purchaseId/receive', authenticate, authorizePermission('feed:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveStrictFeedOrgId(req, res, req.body?.organizationId);
        if (!organizationId)
            return;
        const purchaseId = req.params['purchaseId'];
        if (!isValidUuid(purchaseId)) {
            res.status(400).json({ success: false, error: 'Invalid purchaseId format.' });
            return;
        }
        const idempKey = typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
            ? buildBoundedIdempotencyKey(req.body.idempotencyKey.trim(), 'PUR-REC')
            : `PUR-REC-${purchaseId}`;
        const client = await getStrictPaymentTenantDb(organizationId);
        const out = await client.withTransaction(async (tx) => {
            await ensureAuthorizedSuperAdminInTenantDb(tx, organizationId, req.user);
            return receivePurchaseInTransaction(tx, {
                organizationId,
                purchaseId,
                actorId: req.user.userId,
                idempotencyKey: idempKey,
            });
        });
        res.json({ success: true, message: out.alreadyReceived ? 'Purchase already received.' : 'Purchase received and WAC updated.', data: out });
    }
    catch (err) {
        if (err?.statusCode) {
            res.status(err.statusCode).json({ success: false, error: err.message });
            return;
        }
        next(err);
    }
});
// ============================================================================
// 9. SUPPLIER PAYMENTS (SETTLE PAYABLES + POST SEPARATE FEED CASH OUTFLOW)
// ============================================================================
router.get('/supplier-payments', authenticate, authorizePermission('feed:read', 'feed:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveStrictFeedOrgId(req, res);
        if (!organizationId)
            return;
        const supplierId = typeof req.query['supplierId'] === 'string' && req.query['supplierId'].trim()
            ? req.query['supplierId'].trim()
            : null;
        const client = await getStrictPaymentTenantDb(organizationId);
        const params = [organizationId];
        const extra = supplierId ? (params.push(supplierId), `AND sp.supplier_id = $${params.length}`) : '';
        const rowsRes = await client.query(`SELECT sp.*, fs.name AS supplier_name, fs.supplier_code, fp.supplier_invoice_number, u.full_name AS actor_name
       FROM feed_supplier_payments sp
       JOIN feed_suppliers fs ON fs.id = sp.supplier_id
       LEFT JOIN feed_purchases fp ON fp.id = sp.purchase_id
       LEFT JOIN users u ON u.id = sp.actor_id
       WHERE sp.organization_id = $1 ${extra}
       ORDER BY sp.paid_at DESC
       LIMIT 200;`, params);
        const payments = rowsRes.rows.map((r) => ({
            id: r.id,
            supplierId: r.supplier_id,
            supplierName: r.supplier_name,
            supplierCode: r.supplier_code,
            purchaseId: r.purchase_id || null,
            invoiceNumber: r.supplier_invoice_number || null,
            amount: round2(Number(r.amount || 0)),
            paymentMode: r.payment_mode,
            paymentReference: r.payment_reference || null,
            cashLedgerEntryId: r.cash_ledger_entry_id || null,
            paidAt: r.paid_at ? new Date(r.paid_at).toISOString() : new Date().toISOString(),
            recordedBy: r.actor_name || 'Dairy Admin',
            notes: r.notes || '',
        }));
        res.json({ success: true, count: payments.length, data: payments });
    }
    catch (err) {
        next(err);
    }
});
router.post('/supplier-payments', authenticate, authorizePermission('feed:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveStrictFeedOrgId(req, res, req.body?.organizationId);
        if (!organizationId)
            return;
        const { supplierId, purchaseId, centerId, amount, paymentMode = 'CASH', paymentReference, notes, idempotencyKey: bodyIdemp, } = req.body || {};
        const parsedAmt = round2(Number(amount));
        if (!isValidUuid(supplierId) || !Number.isFinite(parsedAmt) || parsedAmt <= 0) {
            res.status(400).json({ success: false, error: 'Valid supplierId and positive amount are required.' });
            return;
        }
        const client = await getStrictPaymentTenantDb(organizationId);
        const idempKey = typeof bodyIdemp === 'string' && bodyIdemp.trim()
            ? buildBoundedIdempotencyKey(bodyIdemp.trim(), 'SUP-PAY')
            : `SUP-PAY-${crypto.randomUUID()}`;
        const out = await client.withTransaction(async (tx) => {
            await ensureAuthorizedSuperAdminInTenantDb(tx, organizationId, req.user);
            const existing = await tx.query(`SELECT id, amount, cash_ledger_entry_id FROM feed_supplier_payments WHERE idempotency_key = $1 AND organization_id = $2 LIMIT 1;`, [idempKey, organizationId]);
            if (existing.rows.length > 0) {
                return {
                    isReplay: true,
                    id: existing.rows[0].id,
                    amount: Number(existing.rows[0].amount),
                    cashLedgerEntryId: existing.rows[0].cash_ledger_entry_id,
                };
            }
            const supRes = await tx.query(`SELECT id, name, outstanding_balance FROM feed_suppliers WHERE id = $1 AND organization_id = $2 FOR UPDATE;`, [supplierId, organizationId]);
            if (supRes.rows.length === 0) {
                throw Object.assign(new Error('Supplier not found in this dairy.'), { statusCode: 404 });
            }
            const sup = supRes.rows[0];
            const outstanding = round2(Number(sup.outstanding_balance || 0));
            if (parsedAmt > outstanding + 0.01) {
                throw Object.assign(new Error(`Payment ₹${parsedAmt} exceeds supplier outstanding balance ₹${outstanding}.`), { statusCode: 400 });
            }
            let effectiveCenterId = centerId || null;
            if (purchaseId) {
                if (!isValidUuid(purchaseId)) {
                    throw Object.assign(new Error('Invalid purchaseId format.'), { statusCode: 400 });
                }
                const purRes = await tx.query(`SELECT id, center_id, total_amount, COALESCE(paid_amount, 0) AS paid_amount, COALESCE(payable_amount, total_amount) AS payable_amount
           FROM feed_purchases
           WHERE id = $1 AND organization_id = $2 AND supplier_id = $3
           FOR UPDATE;`, [purchaseId, organizationId, supplierId]);
                if (purRes.rows.length === 0) {
                    throw Object.assign(new Error('Referenced feed purchase not found for this supplier.'), { statusCode: 404 });
                }
                const pur = purRes.rows[0];
                const purPayable = round2(Number(pur.payable_amount || 0));
                if (parsedAmt > purPayable + 0.01) {
                    throw Object.assign(new Error(`Payment ₹${parsedAmt} exceeds purchase invoice payable ₹${purPayable}.`), { statusCode: 400 });
                }
                effectiveCenterId = effectiveCenterId || pur.center_id;
                const nextPaid = round2(Number(pur.paid_amount || 0) + parsedAmt);
                const nextPayable = round2(Math.max(0, purPayable - parsedAmt));
                const nextStatus = nextPayable <= 0.005 ? 'PAID' : 'PARTIALLY_PAID';
                await tx.query(`UPDATE feed_purchases
           SET paid_amount = $1, payable_amount = $2, payment_status = $3, updated_at = NOW()
           WHERE id = $4 AND organization_id = $5;`, [nextPaid, nextPayable, nextStatus, pur.id, organizationId]);
            }
            await tx.query(`UPDATE feed_suppliers
         SET outstanding_balance = GREATEST(0, outstanding_balance - $1), updated_at = NOW()
         WHERE id = $2 AND organization_id = $3;`, [parsedAmt, supplierId, organizationId]);
            const channel = normalizePaymentChannel(paymentMode);
            const normMode = normalizeSupplierPaymentMode(paymentMode);
            const cashEntry = await postFeedCashLedgerEntry(tx, {
                organizationId,
                centerId: effectiveCenterId,
                entryType: 'SUPPLIER_PAYMENT',
                paymentChannel: channel,
                direction: 'OUTFLOW',
                amount: parsedAmt,
                referenceEntity: 'FEED_SUPPLIER_PAYMENT',
                referenceId: purchaseId || supplierId,
                supplierId,
                paymentReference: paymentReference ? String(paymentReference).trim().slice(0, 120) : null,
                description: `Supplier payment to ${sup.name}${purchaseId ? ' against invoice' : ''}`,
                idempotencyKey: `CASH-${idempKey}`,
                actorId: req.user.userId,
            });
            const paymentId = crypto.randomUUID();
            await tx.query(`INSERT INTO feed_supplier_payments (
           id, organization_id, center_id, supplier_id, purchase_id, amount,
           payment_mode, payment_reference, cash_ledger_entry_id, idempotency_key, actor_id, notes
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12);`, [
                paymentId,
                organizationId,
                effectiveCenterId,
                supplierId,
                purchaseId || null,
                parsedAmt,
                normMode,
                paymentReference ? String(paymentReference).trim().slice(0, 120) : null,
                cashEntry.id,
                idempKey,
                req.user.userId,
                notes ? String(notes).trim() : null,
            ]);
            return {
                isReplay: false,
                id: paymentId,
                amount: parsedAmt,
                cashLedgerEntryId: cashEntry.id,
                supplierOutstandingAfter: round2(Math.max(0, outstanding - parsedAmt)),
            };
        });
        res.status(out.isReplay ? 200 : 201).json({
            success: true,
            message: out.isReplay ? 'Supplier payment already recorded (replay).' : `Recorded supplier payment ₹${out.amount}.`,
            data: out,
        });
    }
    catch (err) {
        if (err?.statusCode) {
            res.status(err.statusCode).json({ success: false, error: err.message });
            return;
        }
        next(err);
    }
});
// ============================================================================
// 10. DIRECT CUSTOMER FEED CREDIT REPAYMENTS (CASH / ONLINE / BANK)
// ============================================================================
router.get('/repayments', authenticate, authorizePermission('feed:read', 'feed:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveStrictFeedOrgId(req, res);
        if (!organizationId)
            return;
        const customerId = typeof req.query['customerId'] === 'string' && req.query['customerId'].trim()
            ? req.query['customerId'].trim()
            : null;
        const client = await getStrictPaymentTenantDb(organizationId);
        const params = [organizationId];
        const extra = customerId ? (params.push(customerId), `AND r.customer_id = $${params.length}`) : '';
        const rowsRes = await client.query(`SELECT r.*, c.farmer_code, c.full_name AS customer_name, u.full_name AS actor_name
       FROM feed_customer_repayments r
       JOIN customers c ON c.id = r.customer_id
       LEFT JOIN users u ON u.id = r.actor_id
       WHERE r.organization_id = $1 ${extra}
       ORDER BY r.repaid_at DESC
       LIMIT 200;`, params);
        res.json({
            success: true,
            count: rowsRes.rows.length,
            data: rowsRes.rows.map((r) => ({
                id: r.id,
                customerId: r.customer_id,
                customerCode: r.farmer_code,
                customerName: r.customer_name,
                saleId: r.sale_id || null,
                amount: round2(Number(r.amount || 0)),
                paymentChannel: r.payment_channel,
                paymentReference: r.payment_reference || null,
                ledgerTransactionId: r.ledger_transaction_id || null,
                cashLedgerEntryId: r.cash_ledger_entry_id || null,
                repaidAt: r.repaid_at ? new Date(r.repaid_at).toISOString() : new Date().toISOString(),
                recordedBy: r.actor_name || 'Dairy Admin',
                notes: r.notes || '',
            })),
        });
    }
    catch (err) {
        next(err);
    }
});
router.post('/repayments', authenticate, authorizePermission('feed:manage', 'feed:sell', 'feed:sale'), async (req, res, next) => {
    try {
        const organizationId = resolveStrictFeedOrgId(req, res, req.body?.organizationId);
        if (!organizationId)
            return;
        const { customerId, saleId, centerId, amount, paymentChannel = 'CASH', paymentReference, notes, idempotencyKey: bodyIdemp, } = req.body || {};
        const parsedAmt = round2(Number(amount));
        if (!isValidUuid(customerId) || !Number.isFinite(parsedAmt) || parsedAmt <= 0) {
            res.status(400).json({ success: false, error: 'Valid customerId and positive amount are required.' });
            return;
        }
        const channel = normalizePaymentChannel(paymentChannel);
        const idempKey = typeof bodyIdemp === 'string' && bodyIdemp.trim()
            ? buildBoundedIdempotencyKey(bodyIdemp.trim(), 'FEED-REP')
            : `FEED-REP-${crypto.randomUUID()}`;
        const client = await getStrictPaymentTenantDb(organizationId);
        const out = await client.withTransaction(async (tx) => {
            await ensureAuthorizedSuperAdminInTenantDb(tx, organizationId, req.user);
            const existing = await tx.query(`SELECT id, amount, ledger_transaction_id, cash_ledger_entry_id
         FROM feed_customer_repayments
         WHERE idempotency_key = $1 AND organization_id = $2
         LIMIT 1;`, [idempKey, organizationId]);
            if (existing.rows.length > 0) {
                return {
                    isReplay: true,
                    id: existing.rows[0].id,
                    amount: Number(existing.rows[0].amount),
                    ledgerTransactionId: existing.rows[0].ledger_transaction_id,
                    cashLedgerEntryId: existing.rows[0].cash_ledger_entry_id,
                };
            }
            const custRes = await tx.query(`SELECT id, farmer_code, full_name, primary_center_id, is_deleted
         FROM customers
         WHERE id = $1 AND organization_id = $2
         FOR UPDATE;`, [customerId, organizationId]);
            if (custRes.rows.length === 0 || custRes.rows[0].is_deleted) {
                throw Object.assign(new Error('Customer not found in this dairy.'), { statusCode: 404 });
            }
            const customer = custRes.rows[0];
            const effectiveCenterId = centerId || customer.primary_center_id || null;
            let accRes = await tx.query(`SELECT id, current_balance FROM customer_ledger_accounts WHERE customer_id = $1 AND organization_id = $2 FOR UPDATE;`, [customerId, organizationId]);
            if (accRes.rows.length === 0) {
                accRes = await tx.query(`INSERT INTO customer_ledger_accounts (id, customer_id, organization_id, current_balance)
           VALUES (gen_random_uuid(), $1, $2, 0.00)
           ON CONFLICT (customer_id) DO UPDATE SET updated_at = NOW()
           RETURNING id, current_balance;`, [customerId, organizationId]);
            }
            const accountId = accRes.rows[0].id;
            const newBalance = round2(Number(accRes.rows[0].current_balance || 0) + parsedAmt);
            const repaymentId = crypto.randomUUID();
            const ledgerTxnId = crypto.randomUUID();
            await tx.query(`INSERT INTO ledger_transactions (
           id, organization_id, center_id, customer_id, transaction_type,
           direction, amount, balance_after, reference_entity, reference_id,
           description, idempotency_key, created_by
         ) VALUES (
           $1, $2, $3, $4, 'FEED_REPAYMENT_CREDIT',
           'CREDIT', $5, $6, 'FEED_REPAYMENT', $7,
           $8, $9, $10
         );`, [
                ledgerTxnId,
                organizationId,
                effectiveCenterId,
                customerId,
                parsedAmt,
                newBalance,
                repaymentId,
                `Direct feed repayment (${channel}) by ${customer.full_name}`,
                buildBoundedIdempotencyKey(`LTX-${idempKey}`, 'LTX'),
                req.user.userId,
            ]);
            await tx.query(`INSERT INTO ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
         VALUES ($1, $2, 'CASH_BANK', 'DEBIT', $4),
                ($1, $3, 'CUSTOMER_PAYABLE', 'CREDIT', $4);`, [ledgerTxnId, effectiveCenterId || accountId, accountId, parsedAmt]);
            await tx.query(`UPDATE customer_ledger_accounts
         SET current_balance = $1, last_transaction_at = NOW(), updated_at = NOW()
         WHERE id = $2 AND organization_id = $3;`, [newBalance, accountId, organizationId]);
            const cashEntry = await postFeedCashLedgerEntry(tx, {
                organizationId,
                centerId: effectiveCenterId,
                entryType: 'CUSTOMER_FEED_REPAYMENT',
                paymentChannel: channel,
                direction: 'INFLOW',
                amount: parsedAmt,
                referenceEntity: 'FEED_REPAYMENT',
                referenceId: repaymentId,
                customerId,
                paymentReference: paymentReference ? String(paymentReference).trim().slice(0, 120) : null,
                description: `Farmer feed credit repayment (${channel}) from ${customer.full_name}`,
                idempotencyKey: `CASH-${idempKey}`,
                actorId: req.user.userId,
            });
            await tx.query(`INSERT INTO feed_customer_repayments (
           id, organization_id, center_id, customer_id, sale_id, amount,
           payment_channel, payment_reference, ledger_transaction_id, cash_ledger_entry_id,
           idempotency_key, actor_id, notes
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13);`, [
                repaymentId,
                organizationId,
                effectiveCenterId,
                customerId,
                saleId || null,
                parsedAmt,
                channel,
                paymentReference ? String(paymentReference).trim().slice(0, 120) : null,
                ledgerTxnId,
                cashEntry.id,
                idempKey,
                req.user.userId,
                notes ? String(notes).trim() : null,
            ]);
            return {
                isReplay: false,
                id: repaymentId,
                amount: parsedAmt,
                balanceAfter: newBalance,
                ledgerTransactionId: ledgerTxnId,
                cashLedgerEntryId: cashEntry.id,
            };
        });
        res.status(out.isReplay ? 200 : 201).json({
            success: true,
            message: out.isReplay ? 'Feed repayment already recorded (replay).' : `Recorded feed repayment ₹${out.amount}.`,
            data: out,
        });
    }
    catch (err) {
        if (err?.statusCode) {
            res.status(err.statusCode).json({ success: false, error: err.message });
            return;
        }
        next(err);
    }
});
// ============================================================================
// 11. FEED RETURNS & REVERSALS (PARTIAL / FULL, SALEABLE vs DAMAGED)
// ============================================================================
router.get('/returns', authenticate, authorizePermission('feed:read', 'feed:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveStrictFeedOrgId(req, res);
        if (!organizationId)
            return;
        const client = await getStrictPaymentTenantDb(organizationId);
        const resRows = await client.query(`SELECT fr.*, fs.invoice_number, c.farmer_code, c.full_name AS customer_name,
              fp.name AS product_name, u.full_name AS approved_by_name
       FROM feed_returns fr
       JOIN feed_sales fs ON fs.id = fr.sale_id
       JOIN customers c ON c.id = fr.customer_id
       JOIN feed_products fp ON fp.id = fr.product_id
       LEFT JOIN users u ON u.id = fr.approved_by
       WHERE fr.organization_id = $1
       ORDER BY fr.returned_at DESC
       LIMIT 200;`, [organizationId]);
        res.json({
            success: true,
            count: resRows.rows.length,
            data: resRows.rows.map((r) => ({
                id: r.id,
                saleId: r.sale_id,
                invoiceNumber: r.invoice_number,
                customerId: r.customer_id,
                customerCode: r.farmer_code,
                customerName: r.customer_name,
                productId: r.product_id,
                productName: r.product_name,
                returnQuantity: Number(r.return_quantity),
                unit: r.unit,
                creditAmount: round2(Number(r.credit_amount || 0)),
                cogsReversed: round2(Number(r.cogs_reversed || 0)),
                stockCondition: r.stock_condition,
                refundMode: r.refund_mode || 'LEDGER_CREDIT',
                reason: r.reason,
                approvedByName: r.approved_by_name || 'Dairy Admin',
                returnedAt: r.returned_at ? new Date(r.returned_at).toISOString() : new Date().toISOString(),
            })),
        });
    }
    catch (err) {
        next(err);
    }
});
async function handleProcessFeedReturn(req, res, next) {
    try {
        const organizationId = resolveStrictFeedOrgId(req, res, req.body?.organizationId);
        if (!organizationId)
            return;
        const saleId = req.params['saleId'] || req.body?.saleId;
        const { returnQuantity, stockCondition = 'SALEABLE', refundMode, reason = 'Customer feed return', idempotencyKey: bodyIdemp, } = req.body || {};
        const retQty = Number(returnQuantity);
        if (!isValidUuid(saleId) || !Number.isFinite(retQty) || retQty <= 0) {
            res.status(400).json({ success: false, error: 'Valid saleId and positive returnQuantity are required.' });
            return;
        }
        const condition = String(stockCondition).trim().toUpperCase() === 'DAMAGED' ? 'DAMAGED' : 'SALEABLE';
        const idempKey = typeof bodyIdemp === 'string' && bodyIdemp.trim()
            ? buildBoundedIdempotencyKey(bodyIdemp.trim(), 'FEED-RET')
            : `FEED-RET-${crypto.randomUUID()}`;
        const client = await getStrictPaymentTenantDb(organizationId);
        const out = await client.withTransaction(async (tx) => {
            await ensureAuthorizedSuperAdminInTenantDb(tx, organizationId, req.user);
            const existing = await tx.query(`SELECT id, credit_amount, cogs_reversed, stock_condition, refund_mode
         FROM feed_returns
         WHERE idempotency_key = $1 AND organization_id = $2
         LIMIT 1;`, [idempKey, organizationId]);
            if (existing.rows.length > 0) {
                return {
                    isReplay: true,
                    id: existing.rows[0].id,
                    creditAmount: Number(existing.rows[0].credit_amount),
                    cogsReversed: Number(existing.rows[0].cogs_reversed || 0),
                    stockCondition: existing.rows[0].stock_condition,
                    refundMode: existing.rows[0].refund_mode,
                };
            }
            const saleRes = await tx.query(`SELECT fs.*, c.full_name AS customer_name
         FROM feed_sales fs
         JOIN customers c ON c.id = fs.customer_id
         WHERE fs.id = $1 AND fs.organization_id = $2
         FOR UPDATE OF fs;`, [saleId, organizationId]);
            if (saleRes.rows.length === 0) {
                throw Object.assign(new Error('Feed sale not found in this dairy.'), { statusCode: 404 });
            }
            const sale = saleRes.rows[0];
            if (sale.status === 'CANCELLED') {
                throw Object.assign(new Error('Cannot return a cancelled sale.'), { statusCode: 400 });
            }
            const itemRes = await tx.query(`SELECT fsi.*, fp.weighted_avg_cost, COALESCE(fp.cost_basis_known, TRUE) AS prod_cost_known
         FROM feed_sale_items fsi
         JOIN feed_products fp ON fp.id = fsi.product_id
         WHERE fsi.sale_id = $1
         LIMIT 1;`, [sale.id]);
            if (itemRes.rows.length === 0) {
                throw Object.assign(new Error('Sale item record missing.'), { statusCode: 400 });
            }
            const item = itemRes.rows[0];
            const retSumRes = await tx.query(`SELECT COALESCE(SUM(return_quantity), 0) AS already_returned
         FROM feed_returns
         WHERE sale_item_id = $1 AND organization_id = $2;`, [item.id, organizationId]);
            const alreadyReturned = Number(retSumRes.rows[0]?.already_returned || 0);
            const soldQty = Number(item.quantity);
            const remainingReturnable = soldQty - alreadyReturned;
            if (retQty > remainingReturnable + 0.0001) {
                throw Object.assign(new Error(`Return quantity ${retQty} exceeds remaining returnable quantity (${remainingReturnable}).`), { statusCode: 400 });
            }
            const refundAmt = round2((retQty / soldQty) * Number(item.total_amount));
            const unitWac = item.unit_cost_wac !== null && item.unit_cost_wac !== undefined && Number(item.unit_cost_wac) > 0
                ? Number(item.unit_cost_wac)
                : Number(item.weighted_avg_cost || 0);
            const costKnown = item.cost_basis_known !== false && unitWac > 0;
            const cogsReversed = costKnown ? round2(retQty * unitWac) : 0;
            const resolvedRefundMode = (() => {
                const reqMode = String(refundMode || '').trim().toUpperCase();
                if (reqMode === 'CASH_REFUND' || reqMode === 'CASH')
                    return 'CASH_REFUND';
                if (reqMode === 'ONLINE_REFUND' || reqMode === 'ONLINE')
                    return 'ONLINE_REFUND';
                if (reqMode === 'LEDGER_CREDIT')
                    return 'LEDGER_CREDIT';
                return sale.payment_mode === 'CREDIT' || sale.payment_mode === 'LEDGER_DEBIT'
                    ? 'LEDGER_CREDIT'
                    : sale.payment_mode === 'ONLINE' || sale.payment_channel === 'ONLINE'
                        ? 'ONLINE_REFUND'
                        : 'CASH_REFUND';
            })();
            const returnId = crypto.randomUUID();
            let stockMovementId = null;
            if (condition === 'SALEABLE') {
                const invRes = await tx.query(`SELECT id, current_stock FROM center_product_inventory
           WHERE organization_id = $1 AND center_id = $2 AND product_id = $3
           FOR UPDATE;`, [organizationId, sale.center_id, item.product_id]);
                let newStock;
                if (invRes.rows.length > 0) {
                    const upd = await tx.query(`UPDATE center_product_inventory
             SET current_stock = current_stock + $1, last_movement_at = NOW(), updated_at = NOW()
             WHERE id = $2
             RETURNING current_stock;`, [retQty, invRes.rows[0].id]);
                    newStock = Number(upd.rows[0].current_stock);
                }
                else {
                    const ins = await tx.query(`INSERT INTO center_product_inventory (organization_id, center_id, product_id, current_stock, last_movement_at, updated_at)
             VALUES ($1, $2, $3, $4, NOW(), NOW())
             RETURNING current_stock;`, [organizationId, sale.center_id, item.product_id, retQty]);
                    newStock = Number(ins.rows[0].current_stock);
                }
                stockMovementId = crypto.randomUUID();
                await tx.query(`INSERT INTO stock_movements (
             id, organization_id, center_id, product_id, movement_type, direction,
             quantity, quantity_delta, base_unit, balance_after, unit_cost, cost_basis_known,
             reference_transaction_type, reference_id, actor_id, idempotency_key, notes
           ) VALUES (
             $1, $2, $3, $4, 'CUSTOMER_RETURN', 'IN',
             $5, $5, $6, $7, $8, $9,
             'FEED_RETURN', $10, $11, $12, $13
           );`, [
                    stockMovementId,
                    organizationId,
                    sale.center_id,
                    item.product_id,
                    retQty,
                    item.unit || 'BAG',
                    newStock,
                    unitWac,
                    costKnown,
                    returnId,
                    req.user.userId,
                    buildBoundedIdempotencyKey(`SM-RET-${idempKey}`, 'SM-RET'),
                    `Saleable return for ${sale.invoice_number}: ${String(reason)}`,
                ]);
            }
            let ledgerTxnId = null;
            let cashLedgerId = null;
            let balanceAfter = null;
            if (resolvedRefundMode === 'LEDGER_CREDIT') {
                let accRes = await tx.query(`SELECT id, current_balance FROM customer_ledger_accounts WHERE customer_id = $1 AND organization_id = $2 FOR UPDATE;`, [sale.customer_id, organizationId]);
                if (accRes.rows.length === 0) {
                    accRes = await tx.query(`INSERT INTO customer_ledger_accounts (id, customer_id, organization_id, current_balance)
             VALUES (gen_random_uuid(), $1, $2, 0.00)
             ON CONFLICT (customer_id) DO UPDATE SET updated_at = NOW()
             RETURNING id, current_balance;`, [sale.customer_id, organizationId]);
                }
                const acctId = accRes.rows[0].id;
                balanceAfter = round2(Number(accRes.rows[0].current_balance || 0) + refundAmt);
                ledgerTxnId = crypto.randomUUID();
                await tx.query(`INSERT INTO ledger_transactions (
             id, organization_id, center_id, customer_id, transaction_type,
             direction, amount, balance_after, reference_entity, reference_id,
             description, idempotency_key, created_by
           ) VALUES (
             $1, $2, $3, $4, 'FEED_RETURN_CREDIT',
             'CREDIT', $5, $6, 'FEED_RETURN', $7,
             $8, $9, $10
           );`, [
                    ledgerTxnId,
                    organizationId,
                    sale.center_id,
                    sale.customer_id,
                    refundAmt,
                    balanceAfter,
                    returnId,
                    `Feed return credit (${sale.invoice_number}): ${String(reason)}`,
                    buildBoundedIdempotencyKey(`LTX-RET-${idempKey}`, 'LTX-RET'),
                    req.user.userId,
                ]);
                await tx.query(`INSERT INTO ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
           VALUES ($1, $2, 'FEED_INVENTORY', 'DEBIT', $4),
                  ($1, $3, 'CUSTOMER_PAYABLE', 'CREDIT', $4);`, [ledgerTxnId, sale.center_id, acctId, refundAmt]);
                await tx.query(`UPDATE customer_ledger_accounts
           SET current_balance = $1, last_transaction_at = NOW(), updated_at = NOW()
           WHERE id = $2 AND organization_id = $3;`, [balanceAfter, acctId, organizationId]);
            }
            else {
                const cashEntry = await postFeedCashLedgerEntry(tx, {
                    organizationId,
                    centerId: sale.center_id,
                    entryType: 'CUSTOMER_CASH_REFUND',
                    paymentChannel: resolvedRefundMode === 'ONLINE_REFUND' ? 'ONLINE' : 'CASH',
                    direction: 'OUTFLOW',
                    amount: refundAmt,
                    referenceEntity: 'FEED_RETURN',
                    referenceId: returnId,
                    customerId: sale.customer_id,
                    description: `Feed cash refund (${sale.invoice_number}) to ${sale.customer_name}`,
                    idempotencyKey: `CASH-RET-${idempKey}`,
                    actorId: req.user.userId,
                });
                cashLedgerId = cashEntry.id;
            }
            await tx.query(`INSERT INTO feed_returns (
           id, organization_id, center_id, sale_id, sale_item_id, customer_id, product_id,
           return_quantity, base_quantity, unit, credit_amount, stock_condition,
           refund_mode, unit_cost_wac, cogs_reversed, cash_ledger_entry_id,
           reason, approved_by, stock_movement_id, ledger_transaction_id, idempotency_key
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7,
           $8, $8, $9, $10, $11,
           $12, $13, $14, $15,
           $16, $17, $18, $19, $20
         );`, [
                returnId,
                organizationId,
                sale.center_id,
                sale.id,
                item.id,
                sale.customer_id,
                item.product_id,
                retQty,
                item.unit || 'BAG',
                refundAmt,
                condition,
                resolvedRefundMode,
                unitWac,
                cogsReversed,
                cashLedgerId,
                String(reason || 'Customer feed return').trim(),
                req.user.userId,
                stockMovementId,
                ledgerTxnId,
                idempKey,
            ]);
            const newSaleStatus = alreadyReturned + retQty >= soldQty - 0.0001 ? 'RETURNED' : 'PARTIALLY_RETURNED';
            await tx.query(`UPDATE feed_sales SET status = $1, updated_at = NOW() WHERE id = $2 AND organization_id = $3;`, [newSaleStatus, sale.id, organizationId]);
            return {
                isReplay: false,
                id: returnId,
                saleId: sale.id,
                returnQuantity: retQty,
                creditAmount: refundAmt,
                cogsReversed,
                stockCondition: condition,
                refundMode: resolvedRefundMode,
                saleStatus: newSaleStatus,
                balanceAfter,
                cashLedgerEntryId: cashLedgerId,
                ledgerTransactionId: ledgerTxnId,
            };
        });
        res.status(out.isReplay ? 200 : 201).json({
            success: true,
            message: out.isReplay
                ? 'Feed return already recorded (replay).'
                : `Feed return processed (${out.returnQuantity} units, ₹${out.creditAmount}, ${out.refundMode}).`,
            data: out,
        });
    }
    catch (err) {
        if (err?.statusCode) {
            res.status(err.statusCode).json({ success: false, error: err.message });
            return;
        }
        next(err);
    }
}
router.post('/returns', authenticate, authorizePermission('feed:manage'), handleProcessFeedReturn);
router.post('/sales/:saleId/return', authenticate, authorizePermission('feed:manage'), handleProcessFeedReturn);
// ============================================================================
// 12. SEPARATE FEED CASH & BANK TREASURY SUBLEDGER
// ============================================================================
router.get('/cash-ledger', authenticate, authorizePermission('feed:read', 'feed:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveStrictFeedOrgId(req, res);
        if (!organizationId)
            return;
        const client = await getStrictPaymentTenantDb(organizationId);
        const requestedAll = String(req.query['allCenters'] || '').toLowerCase() === 'true' ||
            String(req.query['scope'] || '').toUpperCase() === 'ALL';
        const cashScope = await resolveStaffCenterScope(req, {
            organizationId,
            db: client,
            requestedCenterId: req.query['centerId'],
            requestedAll,
            allowSuperAdmin: true,
            requiredOrgPermissions: ['feed:read', 'feed:manage'],
            requiredCenterPermissions: ['feed:read', 'feed:manage'],
        });
        const channel = typeof req.query['paymentChannel'] === 'string' && req.query['paymentChannel'].trim() && req.query['paymentChannel'] !== 'ALL'
            ? req.query['paymentChannel'].trim().toUpperCase()
            : null;
        const fromDate = typeof req.query['fromDate'] === 'string' && req.query['fromDate'].trim()
            ? req.query['fromDate'].trim().slice(0, 10)
            : null;
        const toDate = typeof req.query['toDate'] === 'string' && req.query['toDate'].trim()
            ? req.query['toDate'].trim().slice(0, 10)
            : null;
        const params = [organizationId];
        const clauses = [];
        if (!cashScope.isOrganizationWide) {
            clauses.push(buildSqlInClause('fcl.center_id', cashScope.allowedCenterIds, params));
        }
        else if (cashScope.effectiveCenterId) {
            params.push(cashScope.effectiveCenterId);
            clauses.push(`fcl.center_id = $${params.length}`);
        }
        if (channel) {
            params.push(channel);
            clauses.push(`fcl.payment_channel = $${params.length}`);
        }
        if (fromDate) {
            params.push(fromDate);
            clauses.push(`fcl.occurred_at::date >= $${params.length}::date`);
        }
        if (toDate) {
            params.push(toDate);
            clauses.push(`fcl.occurred_at::date <= $${params.length}::date`);
        }
        const resRows = await client.query(`SELECT fcl.*, c.full_name AS customer_name, fs.name AS supplier_name, u.full_name AS actor_name
       FROM feed_cash_bank_ledger fcl
       LEFT JOIN customers c ON c.id = fcl.customer_id
       LEFT JOIN feed_suppliers fs ON fs.id = fcl.supplier_id
       LEFT JOIN users u ON u.id = fcl.actor_id
       WHERE fcl.organization_id = $1
         ${clauses.length > 0 ? `AND ${clauses.join(' AND ')}` : ''}
       ORDER BY fcl.occurred_at DESC, fcl.created_at DESC
       LIMIT 300;`, params);
        const summary = await computeFeedFinancialSummary(client, {
            organizationId,
            centerId: cashScope.effectiveCenterId,
            fromDate,
            toDate,
        });
        res.json({
            success: true,
            count: resRows.rows.length,
            balances: {
                cashInHand: summary.feedCashInHandBalance,
                onlineBank: summary.feedOnlineBankBalance,
                netBalance: summary.feedTreasuryNetBalance,
                totalInflow: summary.feedTreasuryTotalInflow,
                totalOutflow: summary.feedTreasuryTotalOutflow,
            },
            data: resRows.rows.map((r) => ({
                id: r.id,
                entryType: r.entry_type,
                paymentChannel: r.payment_channel,
                direction: r.direction,
                amount: round2(Number(r.amount || 0)),
                runningBalance: round2(Number(r.running_balance || 0)),
                referenceEntity: r.reference_entity,
                referenceId: r.reference_id,
                customerName: r.customer_name || null,
                supplierName: r.supplier_name || null,
                paymentReference: r.payment_reference || null,
                description: r.description,
                actorName: r.actor_name || 'Dairy Staff',
                occurredAt: r.occurred_at ? new Date(r.occurred_at).toISOString() : new Date().toISOString(),
            })),
        });
    }
    catch (err) {
        next(err);
    }
});
router.post('/cash-ledger/entry', authenticate, authorizePermission('feed:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveStrictFeedOrgId(req, res, req.body?.organizationId);
        if (!organizationId)
            return;
        const { entryType = 'OPENING_FLOAT', paymentChannel = 'CASH', amount, description, centerId, paymentReference, idempotencyKey: bodyIdemp, } = req.body || {};
        const parsedAmt = round2(Number(amount));
        if (!Number.isFinite(parsedAmt) || parsedAmt <= 0 || !description || typeof description !== 'string') {
            res.status(400).json({ success: false, error: 'Positive amount and description are required.' });
            return;
        }
        const allowedManual = new Set(['OPENING_FLOAT', 'EXPENSE', 'BANK_DEPOSIT']);
        const normType = String(entryType).trim().toUpperCase();
        if (!allowedManual.has(normType)) {
            res.status(400).json({ success: false, error: 'entryType must be OPENING_FLOAT, EXPENSE, or BANK_DEPOSIT.' });
            return;
        }
        const direction = normType === 'OPENING_FLOAT' ? 'INFLOW' : 'OUTFLOW';
        const client = await getStrictPaymentTenantDb(organizationId);
        const idempKey = typeof bodyIdemp === 'string' && bodyIdemp.trim()
            ? buildBoundedIdempotencyKey(bodyIdemp.trim(), 'CASH-MAN')
            : `CASH-MAN-${crypto.randomUUID()}`;
        const entry = await client.withTransaction(async (tx) => {
            await ensureAuthorizedSuperAdminInTenantDb(tx, organizationId, req.user);
            return postFeedCashLedgerEntry(tx, {
                organizationId,
                centerId: centerId || null,
                entryType: normType,
                paymentChannel: normalizePaymentChannel(paymentChannel),
                direction,
                amount: parsedAmt,
                referenceEntity: 'FEED_TREASURY_MANUAL',
                paymentReference: paymentReference ? String(paymentReference).trim() : null,
                description: description.trim(),
                idempotencyKey: idempKey,
                actorId: req.user.userId,
            });
        });
        res.status(201).json({ success: true, data: entry });
    }
    catch (err) {
        next(err);
    }
});
// ============================================================================
// 13. CUSTOMER FEED OUTSTANDING & FINANCIAL SUMMARY
// ============================================================================
router.get('/customer-outstanding', authenticate, authorizePermission('feed:read', 'feed:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveStrictFeedOrgId(req, res);
        if (!organizationId)
            return;
        const client = await getStrictPaymentTenantDb(organizationId);
        const requestedAll = String(req.query['allCenters'] || '').toLowerCase() === 'true' ||
            String(req.query['scope'] || '').toUpperCase() === 'ALL';
        const outScope = await resolveStaffCenterScope(req, {
            organizationId,
            db: client,
            requestedCenterId: req.query['centerId'],
            requestedAll,
            allowSuperAdmin: true,
            requiredOrgPermissions: ['feed:read', 'feed:manage'],
            requiredCenterPermissions: ['feed:read', 'feed:manage'],
        });
        const custParams = [organizationId];
        let custCenterClause = '';
        if (!outScope.isOrganizationWide) {
            custCenterClause = ` AND ${buildSqlInClause('c.primary_center_id', outScope.allowedCenterIds, custParams)}`;
        }
        else if (outScope.effectiveCenterId) {
            custParams.push(outScope.effectiveCenterId);
            custCenterClause = ` AND c.primary_center_id = $${custParams.length}`;
        }
        const custRes = await client.query(`SELECT c.id, c.farmer_code, c.full_name, COALESCE(ca.village, '') AS village, COALESCE(cla.current_balance, 0) AS khata_balance
       FROM customers c
       LEFT JOIN customer_addresses ca ON ca.customer_id = c.id
       LEFT JOIN customer_ledger_accounts cla ON cla.customer_id = c.id AND cla.organization_id = c.organization_id
       WHERE c.organization_id = $1 AND c.is_deleted = FALSE${custCenterClause}
       ORDER BY c.farmer_code ASC;`, custParams);
        const ltParams = [organizationId];
        let ltCenterClause = '';
        if (!outScope.isOrganizationWide) {
            ltCenterClause = ` AND ${buildSqlInClause('lt.center_id', outScope.allowedCenterIds, ltParams)}`;
        }
        else if (outScope.effectiveCenterId) {
            ltParams.push(outScope.effectiveCenterId);
            ltCenterClause = ` AND lt.center_id = $${ltParams.length}`;
        }
        const ltRes = await client.query(`SELECT
         lt.customer_id,
         COALESCE(SUM(CASE WHEN lt.direction = 'DEBIT' AND lt.transaction_type = 'FEED_PURCHASE_DEBIT' THEN lt.amount ELSE 0 END), 0) AS feed_debits,
         COALESCE(SUM(CASE WHEN lt.direction = 'CREDIT' AND lt.transaction_type = 'FEED_REPAYMENT_CREDIT' THEN lt.amount ELSE 0 END), 0) AS feed_repayments,
         COALESCE(SUM(CASE WHEN lt.direction = 'CREDIT' AND lt.transaction_type = 'FEED_RETURN_CREDIT' THEN lt.amount ELSE 0 END), 0) AS feed_returns
       FROM ledger_transactions lt
       WHERE lt.organization_id = $1${ltCenterClause}
       GROUP BY lt.customer_id;`, ltParams);
        const byCust = new Map();
        for (const r of ltRes.rows) {
            byCust.set(String(r.customer_id), r);
        }
        const items = custRes.rows
            .map((c) => {
            const stats = byCust.get(String(c.id));
            const feedPurchasedOnCredit = round2(Number(stats?.feed_debits || 0));
            const feedRepaidDirect = round2(Number(stats?.feed_repayments || 0));
            const feedReturnedCredit = round2(Number(stats?.feed_returns || 0));
            const netFeedExposure = round2(Math.max(0, feedPurchasedOnCredit - feedRepaidDirect - feedReturnedCredit));
            return {
                customerId: c.id,
                farmerCode: c.farmer_code,
                fullName: c.full_name,
                village: c.village || '',
                feedPurchasedOnCredit,
                feedRepaidDirect,
                feedReturnedCredit,
                netFeedExposure,
                khataBalance: round2(Number(c.khata_balance || 0)),
            };
        })
            .filter((row) => row.feedPurchasedOnCredit > 0 || row.feedRepaidDirect > 0 || row.feedReturnedCredit > 0);
        res.json({ success: true, count: items.length, data: items });
    }
    catch (err) {
        next(err);
    }
});
router.get('/financial-summary', authenticate, authorizePermission('feed:read', 'feed:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveStrictFeedOrgId(req, res);
        if (!organizationId)
            return;
        const client = await getStrictPaymentTenantDb(organizationId);
        const summaryScope = await resolveStaffCenterScope(req, {
            organizationId,
            db: client,
            requestedCenterId: req.query['centerId'],
            requestedAll: String(req.query['allCenters'] || '').toLowerCase() === 'true' ||
                String(req.query['scope'] || '').toUpperCase() === 'ALL',
            requireOrganizationWide: true,
            allowSuperAdmin: true,
            requiredOrgPermissions: ['feed:read', 'feed:manage'],
        });
        const centerId = summaryScope.effectiveCenterId;
        const fromDate = typeof req.query['fromDate'] === 'string' && req.query['fromDate'].trim()
            ? req.query['fromDate'].trim().slice(0, 10)
            : null;
        const toDate = typeof req.query['toDate'] === 'string' && req.query['toDate'].trim()
            ? req.query['toDate'].trim().slice(0, 10)
            : null;
        const summary = await computeFeedFinancialSummary(client, {
            organizationId,
            centerId,
            fromDate,
            toDate,
        });
        res.json({ success: true, data: summary });
    }
    catch (err) {
        next(err);
    }
});
// 14. D3.3 Feed Wastage, Write-offs & Physical Stock Reconciliation
router.post('/adjustments', authenticate, authorizePermission('feed:manage'), async (req, res, next) => {
    try {
        const { productId, centerId, adjustmentType, quantity, reason, idempotencyKey: bodyIdempotencyKey, organizationId: bodyOrganizationId, } = req.body || {};
        const organizationId = resolveStrictFeedOrgId(req, res, bodyOrganizationId);
        if (!organizationId)
            return;
        const cleanType = String(adjustmentType || '').trim().toUpperCase();
        const allowedTypes = new Set([
            'DAMAGED_WRITE_OFF',
            'STOCK_CORRECTION',
            'PHYSICAL_AUDIT_SURPLUS',
            'PHYSICAL_AUDIT_DEFICIT',
        ]);
        if (!isValidUuid(productId) || !isValidUuid(centerId) || !allowedTypes.has(cleanType)) {
            res.status(400).json({
                success: false,
                error: 'Valid productId, centerId, and adjustmentType are required.',
            });
            return;
        }
        const qty = Number(quantity);
        if (!Number.isFinite(qty) || qty <= 0) {
            res.status(400).json({ success: false, error: 'Adjustment quantity must be greater than 0.' });
            return;
        }
        const cleanReason = typeof reason === 'string' ? reason.trim() : '';
        if (cleanReason.length < 4) {
            res.status(400).json({ success: false, error: 'Audit adjustment reason (min 4 chars) is required.' });
            return;
        }
        const tenantDb = await getStrictPaymentTenantDb(organizationId);
        const effectiveIdempKey = typeof bodyIdempotencyKey === 'string' && bodyIdempotencyKey.trim().length > 0
            ? buildBoundedIdempotencyKey(bodyIdempotencyKey.trim(), 'FEED-ADJ')
            : `FEED-ADJ-${crypto.randomUUID()}`;
        const direction = cleanType === 'PHYSICAL_AUDIT_SURPLUS' || cleanType === 'STOCK_CORRECTION'
            ? (req.body?.direction === 'OUT' ? 'OUT' : cleanType === 'PHYSICAL_AUDIT_SURPLUS' ? 'IN' : 'IN')
            : 'OUT';
        const outcome = await tenantDb.withTransaction(async (tx) => {
            await ensureAuthorizedSuperAdminInTenantDb(tx, organizationId, req.user);
            const existing = await tx.query(`SELECT * FROM inventory_adjustments WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`, [organizationId, effectiveIdempKey]);
            if (existing.rows.length > 0) {
                return { ok: true, isReplay: true, adjustment: existing.rows[0] };
            }
            const prodRes = await tx.query(`SELECT id, code, name, base_unit, weighted_avg_cost, default_purchase_price,
                COALESCE(cost_basis_known, TRUE) AS cost_basis_known
         FROM feed_products
         WHERE id = $1 AND organization_id = $2
         FOR UPDATE;`, [productId, organizationId]);
            if (prodRes.rows.length === 0) {
                return { ok: false, errorStatus: 404, error: 'Feed product not found.' };
            }
            const product = prodRes.rows[0];
            const invRes = await tx.query(`SELECT id, current_stock
         FROM center_product_inventory
         WHERE organization_id = $1 AND center_id = $2 AND product_id = $3
         FOR UPDATE;`, [organizationId, centerId, productId]);
            const currStock = Number(invRes.rows[0]?.current_stock || 0);
            if (direction === 'OUT' && currStock < qty) {
                return {
                    ok: false,
                    errorStatus: 409,
                    error: `Insufficient feed stock (${currStock}) for ${cleanType} of ${qty}; negative stock blocked.`,
                };
            }
            const nextStock = direction === 'IN' ? currStock + qty : currStock - qty;
            if (invRes.rows.length > 0) {
                await tx.query(`UPDATE center_product_inventory
           SET current_stock = $1, last_movement_at = NOW(), updated_at = NOW()
           WHERE id = $2;`, [nextStock, invRes.rows[0].id]);
            }
            else {
                await tx.query(`INSERT INTO center_product_inventory (organization_id, center_id, product_id, current_stock, last_movement_at, updated_at)
           VALUES ($1, $2, $3, $4, NOW(), NOW());`, [organizationId, centerId, productId, nextStock]);
            }
            const unitCost = product.cost_basis_known
                ? round4(Number(product.weighted_avg_cost || product.default_purchase_price || 0))
                : null;
            const adjId = crypto.randomUUID();
            const movType = cleanType === 'DAMAGED_WRITE_OFF' ? 'DAMAGED_WRITE_OFF' : 'STOCK_CORRECTION';
            const qtyDelta = direction === 'IN' ? qty : -qty;
            const movRes = await tx.query(`INSERT INTO stock_movements (
           organization_id, center_id, product_id, movement_type, direction,
           quantity, quantity_delta, base_unit, balance_after, unit_cost,
           reference_transaction_type, reference_id, actor_id, idempotency_key, notes
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6, $7, $8, $9, $10,
           'INVENTORY_ADJUSTMENT', $11, $12, $13, $14
         ) RETURNING id;`, [
                organizationId,
                centerId,
                productId,
                movType,
                direction,
                qty,
                qtyDelta,
                product.base_unit || 'BAG',
                nextStock,
                unitCost,
                adjId,
                req.user.userId,
                `${effectiveIdempKey}:MOV`,
                cleanReason,
            ]);
            const adjRes = await tx.query(`INSERT INTO inventory_adjustments (
           id, organization_id, center_id, product_id, adjustment_type,
           quantity, direction, reason, approved_by, stock_movement_id, idempotency_key
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING *;`, [
                adjId,
                organizationId,
                centerId,
                productId,
                cleanType,
                qty,
                direction,
                cleanReason,
                req.user.userId,
                movRes.rows[0].id,
                effectiveIdempKey,
            ]);
            return {
                ok: true,
                isReplay: false,
                adjustment: adjRes.rows[0],
                newStock: nextStock,
                unitCost,
            };
        });
        if (!outcome.ok) {
            res.status(outcome.errorStatus).json({ success: false, error: outcome.error });
            return;
        }
        res.status(outcome.isReplay ? 200 : 201).json({
            success: true,
            isIdempotentReplay: outcome.isReplay,
            data: outcome,
        });
    }
    catch (err) {
        next(err);
    }
});
router.get('/reconciliation', authenticate, authorizePermission('feed:read', 'feed:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveStrictFeedOrgId(req, res);
        if (!organizationId)
            return;
        const centerId = req.query['centerId'];
        const client = await getStrictPaymentTenantDb(organizationId);
        const params = [organizationId];
        let centerFilter = '';
        if (centerId && isValidUuid(centerId)) {
            params.push(centerId);
            centerFilter = `AND cpi.center_id = $${params.length}`;
        }
        const invRes = await client.query(`SELECT cpi.center_id, cpi.product_id, cpi.current_stock, fp.code, fp.name, fp.base_unit,
              fp.weighted_avg_cost, COALESCE(fp.cost_basis_known, TRUE) AS cost_basis_known
       FROM center_product_inventory cpi
       JOIN feed_products fp ON fp.id = cpi.product_id AND fp.organization_id = cpi.organization_id
       WHERE cpi.organization_id = $1 ${centerFilter}
       ORDER BY fp.name ASC;`, params);
        const movRes = await client.query(`SELECT center_id, product_id, movement_type, direction, quantity, quantity_delta
       FROM stock_movements
       WHERE organization_id = $1;`, [organizationId]);
        const movTotals = new Map();
        for (const m of movRes.rows) {
            const key = `${m.center_id}:${m.product_id}`;
            const agg = movTotals.get(key) || {
                receipts: 0,
                sold: 0,
                returnsIn: 0,
                writeOffs: 0,
                correctionsNet: 0,
                ledgerNet: 0,
            };
            const q = Number(m.quantity || 0);
            const delta = Number(m.quantity_delta ?? (m.direction === 'IN' ? q : -q));
            agg.ledgerNet += delta;
            if (m.movement_type === 'PURCHASE_RECEIPT')
                agg.receipts += q;
            else if (m.movement_type === 'CUSTOMER_SALE')
                agg.sold += q;
            else if (m.movement_type === 'CUSTOMER_RETURN' && m.direction === 'IN')
                agg.returnsIn += q;
            else if (m.movement_type === 'DAMAGED_WRITE_OFF')
                agg.writeOffs += q;
            else
                agg.correctionsNet += delta;
            movTotals.set(key, agg);
        }
        const items = invRes.rows.map((row) => {
            const agg = movTotals.get(`${row.center_id}:${row.product_id}`) || {
                receipts: 0,
                sold: 0,
                returnsIn: 0,
                writeOffs: 0,
                correctionsNet: 0,
                ledgerNet: 0,
            };
            const currentStock = Number(row.current_stock || 0);
            const ledgerStock = Number(agg.ledgerNet.toFixed(3));
            const variance = Number((currentStock - ledgerStock).toFixed(3));
            return {
                centerId: row.center_id,
                productId: row.product_id,
                productCode: row.code,
                productName: row.name,
                baseUnit: row.base_unit,
                weightedAvgCost: Number(row.weighted_avg_cost || 0),
                costBasisKnown: Boolean(row.cost_basis_known),
                receipts: Number(agg.receipts.toFixed(3)),
                sold: Number(agg.sold.toFixed(3)),
                returnsIn: Number(agg.returnsIn.toFixed(3)),
                writeOffs: Number(agg.writeOffs.toFixed(3)),
                correctionsNet: Number(agg.correctionsNet.toFixed(3)),
                ledgerExpectedStock: ledgerStock,
                currentStock,
                variance,
                isReconciled: Math.abs(variance) < 0.001,
            };
        });
        res.json({
            success: true,
            data: {
                items,
                allReconciled: items.every((i) => i.isReconciled),
            },
        });
    }
    catch (err) {
        next(err);
    }
});
export const feedRoutes = router;
//# sourceMappingURL=feed.routes.js.map