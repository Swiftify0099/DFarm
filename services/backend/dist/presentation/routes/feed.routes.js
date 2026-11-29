import { Router } from 'express';
import crypto from 'node:crypto';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';
import { ensureAuthorizedSuperAdminInTenantDb, getStrictPaymentTenantDb, } from '../../modules/payments/tenant-payment-context.js';
const router = Router();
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
// 1. Get Feed Products Catalog with Genuine Stock from Inventory
router.get('/products', authenticate, authorizePermission('feed:read', 'feed:manage', 'feed:sell', 'feed:view_own'), async (req, res, next) => {
    try {
        const organizationId = resolveStrictFeedOrgId(req, res);
        if (!organizationId)
            return;
        const client = await getStrictPaymentTenantDb(organizationId);
        const result = await client.query(`SELECT 
         fp.id,
         fp.code,
         fp.name,
         fp.description,
         fp.base_unit,
         fp.pack_size,
         fp.selling_price,
         fp.status,
         fp.minimum_stock_level,
         COALESCE(SUM(cpi.current_stock), 0) AS current_stock
       FROM feed_products fp
       LEFT JOIN center_product_inventory cpi ON cpi.product_id = fp.id AND cpi.organization_id = $1
       WHERE fp.organization_id = $1
       GROUP BY fp.id, fp.code, fp.name, fp.description, fp.base_unit, fp.pack_size, fp.selling_price, fp.status, fp.minimum_stock_level
       ORDER BY fp.name ASC;`, [organizationId]);
        const products = result.rows.map((p) => ({
            id: p.id,
            code: p.code,
            name: p.name,
            description: p.description || '',
            unit: p.base_unit || 'KG',
            packSize: Number(p.pack_size || 1),
            pricePerUnit: Number(p.selling_price || 0),
            status: p.status || 'ACTIVE',
            currentStock: Number(p.current_stock || 0),
            minimumStockAlert: Number(p.minimum_stock_level || 0),
        }));
        res.json({ success: true, count: products.length, data: products });
    }
    catch (err) {
        next(err);
    }
});
// 2. Create New Feed Product
router.post('/products', authenticate, authorizePermission('feed:manage'), async (req, res, next) => {
    try {
        const { code, name, description, baseUnit, packSize, sellingPrice, defaultPurchasePrice, minimumStockLevel, categoryId, organizationId: bodyOrganizationId, } = req.body;
        const organizationId = resolveStrictFeedOrgId(req, res, bodyOrganizationId);
        if (!organizationId)
            return;
        const parsedSellingPrice = Number(sellingPrice);
        if (!name || !Number.isFinite(parsedSellingPrice) || parsedSellingPrice <= 0) {
            res.status(400).json({ success: false, error: 'Product name and positive sellingPrice are required.' });
            return;
        }
        const tenantDb = await getStrictPaymentTenantDb(organizationId);
        const prodCode = code || `FEED-${Date.now().toString().slice(-4)}`;
        const product = await tenantDb.withTransaction(async (tx) => {
            let catId = categoryId;
            if (!catId) {
                const catRes = await tx.query(`SELECT id FROM feed_categories WHERE organization_id = $1 LIMIT 1;`, [organizationId]);
                if (catRes.rows.length > 0) {
                    catId = catRes.rows[0].id;
                }
                else {
                    const newCat = await tx.query(`INSERT INTO feed_categories (organization_id, code, name)
             VALUES ($1, 'GENERAL', 'General Cattle Feed')
             ON CONFLICT (organization_id, code) DO UPDATE SET name = EXCLUDED.name
             RETURNING id;`, [organizationId]);
                    catId = newCat.rows[0].id;
                }
            }
            const insertRes = await tx.query(`INSERT INTO feed_products (
           organization_id, category_id, code, name, description, base_unit, pack_size,
           default_purchase_price, selling_price, minimum_stock_level, status
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'ACTIVE')
         RETURNING id, code, name, selling_price, status;`, [
                organizationId,
                catId,
                prodCode,
                name,
                description || '',
                baseUnit || 'BAG',
                packSize || 50,
                defaultPurchasePrice || Math.round((parsedSellingPrice * 0.85 + Number.EPSILON) * 100) / 100,
                parsedSellingPrice,
                minimumStockLevel || 10,
            ]);
            return insertRes.rows[0];
        });
        res.status(201).json({
            success: true,
            message: `Feed product '${name}' created successfully.`,
            data: product,
        });
    }
    catch (err) {
        next(err);
    }
});
// 3. Add Feed Stock / Receive Inventory
router.post('/stock', authenticate, authorizePermission('feed:manage'), async (req, res, next) => {
    try {
        const { productId, quantity, centerId, unitCost, referenceNumber, notes, idempotencyKey: bodyIdempotencyKey, organizationId: bodyOrganizationId, } = req.body;
        const organizationId = resolveStrictFeedOrgId(req, res, bodyOrganizationId);
        if (!organizationId)
            return;
        const qty = Number(quantity);
        if (!productId || !Number.isFinite(qty) || qty <= 0) {
            res.status(400).json({ success: false, error: 'Valid productId and positive quantity are required.' });
            return;
        }
        const tenantDb = await getStrictPaymentTenantDb(organizationId);
        const effectiveIdempKey = typeof bodyIdempotencyKey === 'string' && bodyIdempotencyKey.trim().length > 0
            ? bodyIdempotencyKey.trim()
            : `STK-IN-${crypto.randomUUID()}`;
        const outcome = await tenantDb.withTransaction(async (tx) => {
            await ensureAuthorizedSuperAdminInTenantDb(tx, organizationId, req.user);
            const prodRes = await tx.query(`SELECT id, name, base_unit, selling_price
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
            const cost = Number(unitCost ?? product.selling_price ?? 0);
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
                notes || (referenceNumber ? `Stock receipt Ref ${referenceNumber}` : 'Stock receipt by Dairy Admin'),
            ]);
            return { ok: true, newStock, centerId: effectiveCenterId };
        });
        if (!outcome.ok) {
            res.status(outcome.errorStatus).json({ success: false, error: outcome.error });
            return;
        }
        res.json({
            success: true,
            message: `Stock added successfully: +${qty} units. Current stock: ${outcome.newStock}.`,
            data: {
                productId,
                quantityAdded: qty,
                currentStock: outcome.newStock,
                centerId: outcome.centerId,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
// 4. Record Farmer Feed Sale with Atomic Stock Decrement & Balanced Double-Entry Ledger Posting
router.post('/sales', authenticate, authorizePermission('feed:sell'), async (req, res, next) => {
    try {
        const { customerId, productId, quantity, centerId, paymentMode = 'CREDIT', notes, idempotencyKey: bodyIdempotencyKey, organizationId: bodyOrganizationId, } = req.body;
        const organizationId = resolveStrictFeedOrgId(req, res, bodyOrganizationId);
        if (!organizationId)
            return;
        const qty = Number(quantity);
        if (!customerId || !productId || !Number.isFinite(qty) || qty <= 0) {
            res.status(400).json({ success: false, error: 'customerId, productId, and positive quantity are required.' });
            return;
        }
        const normalizedMode = paymentMode === 'CASH' ? 'CASH' : 'CREDIT';
        const tenantDb = await getStrictPaymentTenantDb(organizationId);
        const callerIdempKey = typeof bodyIdempotencyKey === 'string' && bodyIdempotencyKey.trim().length > 0
            ? bodyIdempotencyKey.trim()
            : null;
        const effectiveIdempKey = callerIdempKey || `FEED-SALE-${crypto.randomUUID()}`;
        const saleNumber = `FS-${Date.now().toString().slice(-6)}`;
        const outcome = await tenantDb.withTransaction(async (tx) => {
            await ensureAuthorizedSuperAdminInTenantDb(tx, organizationId, req.user);
            if (callerIdempKey) {
                const existingSaleRes = await tx.query(`SELECT id, invoice_number, customer_id, total_amount, payment_mode, ledger_transaction_id
           FROM feed_sales
           WHERE idempotency_key = $1 AND organization_id = $2
           LIMIT 1;`, [callerIdempKey, organizationId]);
                if (existingSaleRes.rows.length > 0) {
                    const existing = existingSaleRes.rows[0];
                    return {
                        ok: true,
                        isReplay: true,
                        id: existing.id,
                        saleNumber: existing.invoice_number,
                        customerId: existing.customer_id,
                        totalAmount: Number(existing.total_amount),
                        paymentMode: existing.payment_mode,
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
            // 3. Resolve & validate Center inside dairy
            let effectiveCenterId = (centerId || customer.primary_center_id || req.user?.centerId);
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
                return { ok: false, errorStatus: 400, error: 'Dairy center could not be resolved for feed sale.' };
            }
            // 4. Lock & Decrement Stock Atomically (Prevent Negative Stock)
            const invRes = await tx.query(`SELECT id, current_stock
         FROM center_product_inventory
         WHERE product_id = $1 AND center_id = $2 AND organization_id = $3
         FOR UPDATE;`, [productId, effectiveCenterId, organizationId]);
            if (invRes.rows.length === 0) {
                return {
                    ok: false,
                    errorStatus: 400,
                    error: `Product '${product.name}' has no available stock inventory recorded in this center.`,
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
            const remainingStock = Number(decrementRes.rows[0].current_stock);
            // 5. Calculate Financials in Integer Paise
            const unitPrice = Number(product.selling_price);
            const totalPaise = Math.round((qty * unitPrice + Number.EPSILON) * 100);
            const totalAmount = totalPaise / 100;
            // 6. Post Ledger First (if CREDIT) so feed_sales.ledger_transaction_id references the committed journal
            let ledgerReference = null;
            let balanceAfter = null;
            const saleId = crypto.randomUUID();
            if (normalizedMode === 'CREDIT') {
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
                    `FEED-TXN-${effectiveIdempKey}`,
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
                remainingStock,
                unitPrice,
                saleId,
                req.user.userId,
                `SM-${effectiveIdempKey}`,
                notes || `Feed sale to ${customer.full_name}`,
            ]);
            return {
                ok: true,
                isReplay: false,
                id: saleId,
                saleNumber,
                customerId,
                customerName: customer.full_name,
                farmerCode: customer.farmer_code,
                productId,
                productName: product.name,
                quantity: qty,
                unitPrice,
                totalAmount,
                paymentMode: normalizedMode,
                remainingStock,
                ledgerReference,
                balanceAfter,
            };
        });
        if (!outcome.ok) {
            res.status(outcome.errorStatus).json({ success: false, error: outcome.error });
            return;
        }
        const { ok: _ok, ...saleData } = outcome;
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
router.get('/sales', authenticate, authorizePermission('feed:read', 'feed:manage', 'feed:sell', 'feed:view_own'), async (req, res, next) => {
    try {
        let customerId = req.query['customerId'];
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
        fs.invoice_number AS sale_number,
        fs.customer_id,
        c.full_name AS customer_name,
        c.farmer_code,
        fs.total_amount,
        fs.payment_mode,
        fs.status AS payment_status,
        fs.created_at,
        COALESCE(fp.name, 'Feed Product') AS product_name,
        COALESCE(fsi.quantity, 1) AS quantity,
        COALESCE(fsi.unit_price, fs.total_amount) AS unit_price
      FROM feed_sales fs
      JOIN customers c ON c.id = fs.customer_id
      LEFT JOIN feed_sale_items fsi ON fsi.sale_id = fs.id
      LEFT JOIN feed_products fp ON fp.id = fsi.product_id
      WHERE fs.organization_id = $1
        AND ($2::uuid IS NULL OR fs.customer_id = $2)
      ORDER BY fs.created_at DESC LIMIT 100;
    `;
        const result = await client.query(query, [organizationId, customerId || null]);
        const sales = result.rows.map((r) => ({
            id: r.id,
            saleNumber: r.sale_number,
            customerId: r.customer_id,
            customerName: r.customer_name,
            customerCode: r.farmer_code,
            productName: r.product_name,
            quantity: Number(r.quantity),
            unitPrice: Number(r.unit_price),
            amount: Number(r.total_amount),
            totalAmount: Number(r.total_amount),
            paymentMode: r.payment_mode,
            status: r.payment_status,
            date: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
        }));
        res.json({ success: true, count: sales.length, data: sales });
    }
    catch (err) {
        next(err);
    }
});
// 6. Get Feed Stock Movements
router.get('/movements', authenticate, authorizePermission('feed:read', 'feed:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveStrictFeedOrgId(req, res);
        if (!organizationId)
            return;
        const client = await getStrictPaymentTenantDb(organizationId);
        const result = await client.query(`SELECT 
         sm.id,
         sm.product_id,
         fp.name AS product_name,
         sm.movement_type,
         sm.quantity,
         sm.unit_cost,
         (sm.quantity * COALESCE(sm.unit_cost, 0)) AS total_cost,
         COALESCE(sm.idempotency_key, sm.reference_id::text) AS reference_number,
         sm.notes,
         sm.movement_timestamp AS created_at
       FROM stock_movements sm
       JOIN feed_products fp ON fp.id = sm.product_id
       WHERE sm.organization_id = $1
       ORDER BY sm.movement_timestamp DESC LIMIT 50;`, [organizationId]);
        const movements = result.rows.map((m) => ({
            id: m.id,
            productId: m.product_id,
            productName: m.product_name,
            movementType: m.movement_type,
            quantity: Number(m.quantity),
            unitCost: Number(m.unit_cost),
            totalCost: Number(m.total_cost),
            referenceNumber: m.reference_number,
            notes: m.notes,
            createdAt: m.created_at ? new Date(m.created_at).toISOString() : new Date().toISOString(),
        }));
        res.json({ success: true, count: movements.length, data: movements });
    }
    catch (err) {
        next(err);
    }
});
export const feedRoutes = router;
//# sourceMappingURL=feed.routes.js.map