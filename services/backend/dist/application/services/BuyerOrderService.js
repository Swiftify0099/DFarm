import crypto from 'node:crypto';
import { ALLOWED_ORDER_STATUS_TRANSITIONS, DEFAULT_DAIRY_TIMEZONE, formatDateInTimeZone, roundHalfUp, } from '@dfarm/shared-types';
import { resolveDairyTimezone } from './DairyTimeService.js';
import { db } from '../../infrastructure/database/PostgresPool.js';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { AppError, BadRequestError, ConflictError, ForbiddenError, NotFoundError, } from '../../shared/errors/app-error.js';
import { buyerCatalogService } from './BuyerCatalogService.js';
import { buyerDeliveryPolicyService } from './BuyerDeliveryPolicyService.js';
import { buyerNotificationService } from './BuyerNotificationService.js';
import { buyerPaymentService } from './BuyerPaymentService.js';
import { buyerStockCompensationService, fromMilliUnits, toMilliUnits, } from './BuyerStockCompensationService.js';
import { logger } from '../../shared/logger/index.js';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function getQuoteSecret() {
    return process.env.JWT_SECRET || 'dfarm-buyer-quote-signing-fallback';
}
function makeOrderRef(prefix) {
    return `${prefix}-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}
function signQuote(payload) {
    return crypto
        .createHmac('sha256', getQuoteSecret())
        .update(JSON.stringify(payload))
        .digest('hex');
}
function parseJsonObject(raw) {
    if (raw && typeof raw === 'object' && !Array.isArray(raw))
        return raw;
    if (typeof raw === 'string') {
        try {
            const p = JSON.parse(raw);
            return p && typeof p === 'object' ? p : {};
        }
        catch {
            return {};
        }
    }
    return {};
}
function toIso(val) {
    if (!val)
        return null;
    if (val instanceof Date)
        return val.toISOString();
    return String(val);
}
function truncateStr(val, maxLen) {
    if (val === null || val === undefined)
        return null;
    const s = String(val).trim();
    return s.length > 0 ? s.slice(0, maxLen) : null;
}
class DuplicateCheckoutSentinel extends Error {
    existingCheckoutId;
    constructor(existingCheckoutId) {
        super('DUPLICATE_CHECKOUT');
        this.existingCheckoutId = existingCheckoutId;
        this.name = 'DuplicateCheckoutSentinel';
    }
}
function normalizeRequestedItems(items) {
    const merged = new Map();
    for (const raw of items) {
        const qty = roundHalfUp(Number(raw.quantity), 3);
        if (!Number.isFinite(qty) || qty <= 0) {
            throw new BadRequestError(`Invalid quantity for product ${raw.productId}.`, 'INVALID_QUANTITY');
        }
        const sourceType = String(raw.ownershipType || '').toUpperCase();
        if (sourceType !== 'DAIRY_MILK' && sourceType !== 'DAIRY_STORE' && sourceType !== 'DFARM_STORE') {
            throw new BadRequestError(`Invalid product ownership type '${raw.ownershipType}'.`, 'INVALID_OWNERSHIP');
        }
        const cleanProductId = String(raw.productId || '').trim();
        if (!cleanProductId) {
            throw new BadRequestError('Product ID is required for every cart item.', 'INVALID_PRODUCT_ID');
        }
        const expectedPrice = raw.expectedUnitPrice !== undefined && raw.expectedUnitPrice !== null && Number.isFinite(Number(raw.expectedUnitPrice))
            ? roundHalfUp(Number(raw.expectedUnitPrice), 2)
            : null;
        const key = `${sourceType}:${cleanProductId.toLowerCase()}`;
        const existing = merged.get(key);
        if (existing) {
            existing.quantity = roundHalfUp(existing.quantity + qty, 3);
            if (expectedPrice !== null) {
                existing.expectedUnitPrices.push(expectedPrice);
            }
        }
        else {
            merged.set(key, {
                ownershipType: sourceType,
                productId: cleanProductId,
                quantity: qty,
                expectedUnitPrices: expectedPrice !== null ? [expectedPrice] : [],
            });
        }
    }
    return Array.from(merged.values());
}
export class BuyerOrderService {
    /**
     * Computes a fresh, server-authoritative checkout quote with independent
     * seller-wise delivery coverage, pricing validation, slot validation, and
     * honest payment method eligibility. Never trusts client prices or seller IDs.
     */
    async calculateQuote(scope, params) {
        if (!UUID_RE.test(String(params.addressId || ''))) {
            throw new BadRequestError('Valid delivery address ID is required.', 'INVALID_ADDRESS_ID');
        }
        if (!Array.isArray(params.items) || params.items.length === 0) {
            throw new BadRequestError('Cart cannot be empty.', 'EMPTY_CART');
        }
        const addrRes = await db.query(`SELECT * FROM buyer_delivery_addresses
       WHERE id = $1
         AND global_customer_id = $2
         AND buyer_membership_id = $3
         AND organization_id = $4
         AND deleted_at IS NULL
       LIMIT 1;`, [params.addressId, scope.globalCustomerId, scope.buyerMembershipId, scope.organizationId]);
        if (addrRes.rows.length === 0) {
            throw new NotFoundError('Selected delivery address not found.', 'ADDRESS_NOT_FOUND');
        }
        const address = addrRes.rows[0];
        const dairyRes = await db.query(`SELECT id, name, status, COALESCE(has_own_shop, FALSE) AS has_own_shop
       FROM organizations WHERE id = $1 LIMIT 1;`, [scope.organizationId]);
        if (dairyRes.rows.length === 0) {
            throw new NotFoundError('Dairy organization not found.', 'DAIRY_NOT_FOUND');
        }
        const dairy = dairyRes.rows[0];
        const dairyName = String(dairy.name || 'DFarm Dairy');
        // Fetch authoritative live catalogue across all three sources
        const [milkItems, dairyStore, centralStore, dairyPolicy, centralPolicy] = await Promise.all([
            buyerCatalogService.listDairyMilkItems(scope.organizationId, dairyName),
            buyerCatalogService.listDairyStoreSection(scope.organizationId, {
                requireEnabled: false,
                dairyMeta: {
                    id: dairy.id,
                    name: dairyName,
                    hasOwnShop: dairy.has_own_shop === true,
                    status: String(dairy.status || '').toUpperCase(),
                },
            }),
            buyerCatalogService.listCentralStoreSection(),
            buyerDeliveryPolicyService.getPolicy('DAIRY', scope.organizationId, dairyName),
            buyerDeliveryPolicyService.getPolicy('DFARM_STORE', null, 'DFarm Central Store'),
        ]);
        const catalogIndex = new Map();
        for (const item of [...milkItems, ...dairyStore.products, ...centralStore.products]) {
            catalogIndex.set(`${item.ownershipType}:${item.id.toLowerCase()}`, item);
        }
        const blockingReasons = [];
        let hasPriceChanges = false;
        const groupedMap = new Map();
        const normalizedItems = normalizeRequestedItems(params.items);
        for (const reqItem of normalizedItems) {
            const qty = reqItem.quantity;
            const sourceType = reqItem.ownershipType;
            const catalogItem = catalogIndex.get(`${sourceType}:${reqItem.productId.toLowerCase()}`);
            if (!catalogItem) {
                blockingReasons.push(sourceType === 'DAIRY_STORE' && !dairyStore.enabled
                    ? `${dairyName} Store is not enabled for additional shop products.`
                    : `Product '${reqItem.productId}' is inactive or unavailable.`);
                continue;
            }
            const unitPrice = catalogItem.sellingPrice;
            if (unitPrice === null || !Number.isFinite(unitPrice)) {
                blockingReasons.push(`Price is not configured for ${catalogItem.name}.`);
                continue;
            }
            const mismatchedExpected = reqItem.expectedUnitPrices.find((ep) => Math.abs(ep - unitPrice) > 0.009);
            const expectedPrice = mismatchedExpected !== undefined
                ? mismatchedExpected
                : reqItem.expectedUnitPrices.length > 0
                    ? reqItem.expectedUnitPrices[0]
                    : null;
            const priceChanged = mismatchedExpected !== undefined;
            if (priceChanged)
                hasPriceChanges = true;
            const stock = catalogItem.availableStockQuantity;
            let issue = null;
            if (!catalogItem.isAvailable) {
                issue = `${catalogItem.name} is currently out of stock or unavailable.`;
                blockingReasons.push(issue);
            }
            else if (stock !== null && qty > stock + 0.0001) {
                issue = `Only ${stock} ${catalogItem.unit} available for ${catalogItem.name}.`;
                blockingReasons.push(issue);
            }
            const sellerType = sourceType === 'DFARM_STORE' ? 'DFARM_STORE' : 'DAIRY';
            const list = groupedMap.get(sellerType) || [];
            list.push({
                sourceType,
                productId: catalogItem.id,
                sku: catalogItem.sku,
                name: catalogItem.name,
                unit: catalogItem.unit,
                packSize: catalogItem.packSize,
                quantity: qty,
                unitPrice,
                expectedUnitPrice: expectedPrice,
                priceChanged,
                lineTotal: roundHalfUp(unitPrice * qty, 2),
                availableStock: stock,
                isAvailable: catalogItem.isAvailable && (stock === null || qty <= stock + 0.0001),
                issue,
            });
            groupedMap.set(sellerType, list);
        }
        const sellerGroups = [];
        for (const [sellerType, items] of groupedMap.entries()) {
            const policy = sellerType === 'DFARM_STORE' ? centralPolicy : dairyPolicy;
            const sellerName = sellerType === 'DFARM_STORE' ? 'DFarm Central Store' : dairyName;
            const sellerId = sellerType === 'DFARM_STORE' ? 'DFARM_CENTRAL_STORE' : scope.organizationId;
            const isDeliverable = buyerDeliveryPolicyService.isPinServiceable(policy, address.pin_code);
            const undeliverableReason = isDeliverable
                ? null
                : !policy.deliveryEnabled
                    ? `${sellerName} delivery is not currently enabled.`
                    : `${sellerName} does not deliver to PIN code ${address.pin_code}.`;
            if (!isDeliverable && undeliverableReason) {
                blockingReasons.push(undeliverableReason);
            }
            const activeSlots = policy.slots.filter((s) => s.isActive);
            const requestedSlot = params.selectedSlots?.[sellerType] || null;
            let selectedSlotCode = null;
            if (activeSlots.length > 0) {
                if (requestedSlot) {
                    const matched = activeSlots.find((s) => s.code === requestedSlot.toUpperCase());
                    if (!matched) {
                        blockingReasons.push(`Selected delivery slot '${requestedSlot}' is invalid for ${sellerName}.`);
                    }
                    else {
                        selectedSlotCode = matched.code;
                    }
                }
                else {
                    selectedSlotCode = activeSlots[0].code;
                }
            }
            const subtotal = roundHalfUp(items.reduce((sum, i) => sum + i.lineTotal, 0), 2);
            const deliveryCharge = policy.freeDeliveryMinOrder !== null && subtotal >= policy.freeDeliveryMinOrder
                ? 0
                : policy.deliveryCharge;
            const taxAmount = roundHalfUp((subtotal * policy.taxRatePercent) / 100, 2);
            const totalAmount = roundHalfUp(subtotal + deliveryCharge + taxAmount, 2);
            sellerGroups.push({
                sellerType,
                sellerId,
                sellerName,
                isDeliverable,
                undeliverableReason,
                codEligible: policy.codEnabled,
                onlinePaymentEligible: policy.onlinePaymentEnabled,
                availableSlots: activeSlots,
                selectedSlotCode,
                subtotal,
                deliveryCharge,
                taxAmount,
                totalAmount,
                items,
            });
        }
        const allSellersSupportCod = sellerGroups.length > 0 && sellerGroups.every((g) => g.codEligible);
        const allSellersSupportOnline = sellerGroups.length > 0 && sellerGroups.every((g) => g.onlinePaymentEligible);
        const availablePaymentMethods = buyerPaymentService.getAvailablePaymentMethods({
            allSellersSupportCod,
            allSellersSupportOnline,
        });
        const grandSubtotal = roundHalfUp(sellerGroups.reduce((s, g) => s + g.subtotal, 0), 2);
        const grandDeliveryCharge = roundHalfUp(sellerGroups.reduce((s, g) => s + g.deliveryCharge, 0), 2);
        const grandTaxAmount = roundHalfUp(sellerGroups.reduce((s, g) => s + g.taxAmount, 0), 2);
        const grandTotal = roundHalfUp(grandSubtotal + grandDeliveryCharge + grandTaxAmount, 2);
        const quotePayload = {
            addressId: address.id,
            pin: address.pin_code,
            grandTotal,
            groups: sellerGroups.map((g) => ({
                s: g.sellerType,
                t: g.totalAmount,
                i: g.items.map((x) => `${x.sourceType}:${x.productId}:${x.quantity}:${x.unitPrice}`),
            })),
        };
        return {
            addressId: address.id,
            addressPinCode: address.pin_code,
            formattedAddress: address.formatted_address,
            canProceed: blockingReasons.length === 0 && sellerGroups.length > 0,
            blockingReasons,
            hasPriceChanges,
            availablePaymentMethods,
            sellerGroups,
            grandSubtotal,
            grandDeliveryCharge,
            grandTaxAmount,
            grandTotal,
            quoteSignature: signQuote(quotePayload),
            quotedAt: new Date().toISOString(),
        };
    }
    /**
     * Durably stages and executes stock restoration compensation for deductions that
     * committed independently of a failed transaction (e.g. DAIRY_STORE before a
     * control-plane failure) or explicit ownership-routed DFARM_STORE compensation.
     *
     * NEVER silently swallows errors: every intent is persisted to
     * buyer_stock_compensation_jobs with a stable unique idempotency key, errors are
     * classified and logged via logger.error, and transient failures remain PENDING
     * for controlled scheduler recovery.
     */
    async compensateRestoreStock(deductions) {
        const result = {
            attempted: deductions.length,
            completed: 0,
            pending: 0,
            permanentFailure: 0,
            jobIds: [],
        };
        for (const d of deductions) {
            const idempotencyKey = `chk-rb:${d.attemptId}:${d.productId}`;
            let jobId = null;
            try {
                // 1. Validate strict ownership routing BEFORE touching any DB
                if (d.sourceType === 'DAIRY_STORE' && (!d.organizationId || !String(d.organizationId).trim())) {
                    throw new BadRequestError('DAIRY_STORE compensation requires organizationId.', 'MISSING_DAIRY_ORG_ID');
                }
                if (d.sourceType === 'DFARM_STORE' && d.organizationId !== null) {
                    throw new BadRequestError('DFARM_STORE compensation must have organizationId = null.', 'UNEXPECTED_CENTRAL_ORG_ID');
                }
                // 2. Persist durable compensation intent in control-plane DB (via pool query, safe after tx failure)
                const staged = await buyerStockCompensationService.stageCompensationIntent({
                    idempotencyKey,
                    compensationType: 'CHECKOUT_ROLLBACK',
                    sourceType: d.sourceType,
                    organizationId: d.sourceType === 'DFARM_STORE' ? null : d.organizationId,
                    productId: d.productId,
                    quantity: d.quantity,
                    checkoutIdempotencyKey: d.checkoutIdempotencyKey,
                    reason: d.reason,
                });
                jobId = String(staged.job.id);
                result.jobIds.push(jobId);
                // 3. Attempt ownership-routed restoration; failures keep job PENDING with error classification + retry backoff
                const exec = await buyerStockCompensationService.executeCompensationJob(jobId, {
                    ignoreBackoff: true,
                });
                if (exec.status === 'COMPLETED') {
                    result.completed += 1;
                }
                else if (exec.status === 'PERMANENT_FAILURE') {
                    result.permanentFailure += 1;
                }
                else {
                    result.pending += 1;
                }
            }
            catch (err) {
                result.pending += 1;
                logger.error({
                    idempotencyKey,
                    jobId,
                    sourceType: d.sourceType,
                    organizationId: d.organizationId,
                    productId: d.productId,
                    quantity: d.quantity,
                    checkoutIdempotencyKey: d.checkoutIdempotencyKey,
                    errorCode: err?.code || null,
                    errorMessage: String(err?.message || err).slice(0, 500),
                }, 'CRITICAL: Failed to stage or invoke durable buyer stock compensation intent');
            }
        }
        return result;
    }
    /**
     * Atomically places a single Buyer Checkout, splits items into separate seller orders
     * (`DAIRY` vs `DFARM_STORE`), reserves/deducts inventory concurrency-safely, enforces
     * idempotency, validates payment availability, and emits seller-scoped notifications.
     */
    async placeCheckout(scope, params) {
        const cleanIdemp = String(params.idempotencyKey || '').trim();
        if (cleanIdemp.length < 4 || cleanIdemp.length > 128) {
            throw new BadRequestError('Valid idempotencyKey (4–128 chars) is required.', 'INVALID_IDEMPOTENCY_KEY');
        }
        // 1. Idempotency replay check — NEVER creates duplicate orders or double stock deduction
        const existingRes = await db.query(`SELECT id FROM buyer_checkouts
       WHERE buyer_membership_id = $1 AND idempotency_key = $2
       LIMIT 1;`, [scope.buyerMembershipId, cleanIdemp]);
        if (existingRes.rows.length > 0) {
            const existing = await this.getBuyerCheckoutDetail(scope, existingRes.rows[0].id);
            return { ...existing, isDuplicate: true };
        }
        // 2. Recompute authoritative fresh quote
        const quote = await this.calculateQuote(scope, {
            addressId: params.addressId,
            items: params.items,
            selectedSlots: params.selectedSlots,
        });
        if (!quote.canProceed) {
            throw new BadRequestError(quote.blockingReasons.join(' '), 'CHECKOUT_NOT_ELIGIBLE');
        }
        if (quote.hasPriceChanges && !params.confirmPriceChanges) {
            throw new AppError('Product prices changed since items were added to cart. Review the updated quote and confirm to proceed.', 409, 'PRICE_CHANGED_RECONFIRM_REQUIRED', { quote });
        }
        // 3. Validate payment method is truly supported & configured
        const methodOption = quote.availablePaymentMethods.find((m) => m.method === params.paymentMethod);
        if (!methodOption || !methodOption.available) {
            throw new AppError(methodOption?.reason || `Payment method ${params.paymentMethod} is unavailable.`, params.paymentMethod === 'ONLINE' && !buyerPaymentService.isOnlinePaymentConfigured() ? 503 : 400, params.paymentMethod === 'ONLINE' && !buyerPaymentService.isOnlinePaymentConfigured()
                ? 'PAYMENT_PROVIDER_NOT_CONFIGURED'
                : 'PAYMENT_METHOD_UNAVAILABLE');
        }
        const addrRes = await db.query(`SELECT * FROM buyer_delivery_addresses
       WHERE id = $1
         AND global_customer_id = $2
         AND buyer_membership_id = $3
         AND organization_id = $4
         AND deleted_at IS NULL
       LIMIT 1;`, [quote.addressId, scope.globalCustomerId, scope.buyerMembershipId, scope.organizationId]);
        if (addrRes.rows.length === 0) {
            throw new NotFoundError('Selected delivery address is no longer available.', 'ADDRESS_NOT_FOUND');
        }
        const addressSnapshot = {
            id: addrRes.rows[0].id,
            label: addrRes.rows[0].label,
            recipientName: addrRes.rows[0].recipient_name,
            houseBuilding: addrRes.rows[0].house_building,
            streetArea: addrRes.rows[0].street_area,
            landmark: addrRes.rows[0].landmark,
            city: addrRes.rows[0].city,
            state: addrRes.rows[0].state,
            pinCode: addrRes.rows[0].pin_code,
            formattedAddress: addrRes.rows[0].formatted_address,
        };
        // 4. Atomic concurrency-safe stock deduction:
        //    - Tenant DAIRY_STORE deductions execute inside a single tenant transaction with compensating STOCK_IN rollback.
        //    - Control-plane DFARM_STORE deductions + buyer_checkouts + payment_transactions + seller_orders + items
        //      + reservations + allocations + status_history ALL execute inside ONE atomic control-plane transaction.
        //    This prevents orphan buyer_checkouts rows on partial failure and guarantees balanced stock movements.
        const dairyStoreItems = quote.sellerGroups.flatMap((g) => g.items.filter((item) => item.sourceType === 'DAIRY_STORE'));
        const centralStoreItems = quote.sellerGroups.flatMap((g) => g.items.filter((item) => item.sourceType === 'DFARM_STORE'));
        const dairyDeductions = [];
        const attemptId = crypto.randomUUID();
        const pendingNotifications = [];
        let createdCheckoutId = null;
        try {
            if (dairyStoreItems.length > 0) {
                const tdb = await tenantDbManager.getStrictTenantDb(scope.organizationId);
                await tdb.withTransaction(async (tClient) => {
                    for (const item of dairyStoreItems) {
                        const cur = await tClient.query(`SELECT version, stock_quantity FROM dairy_store_products WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [item.productId, scope.organizationId]);
                        if (cur.rows.length === 0) {
                            throw new ConflictError(`Dairy product ${item.name} unavailable.`, 'INSUFFICIENT_STOCK');
                        }
                        const ver = Number(cur.rows[0].version);
                        const qtyMilli = toMilliUnits(item.quantity);
                        const beforeMilli = toMilliUnits(cur.rows[0].stock_quantity);
                        const afterMilli = beforeMilli - qtyMilli;
                        if (afterMilli < 0n) {
                            throw new ConflictError(`Insufficient stock for ${item.name}.`, 'INSUFFICIENT_STOCK');
                        }
                        const qtyStr = fromMilliUnits(qtyMilli);
                        const beforeStr = fromMilliUnits(beforeMilli);
                        const afterStr = fromMilliUnits(afterMilli);
                        const upd = await tClient.query(`UPDATE dairy_store_products
               SET stock_quantity = $1::numeric,
                   availability_status = CASE WHEN $1::numeric <= 0 THEN 'OUT_OF_STOCK' ELSE availability_status END,
                   version = version + 1,
                   updated_at = NOW()
               WHERE id = $2 AND organization_id = $3 AND version = $4 AND stock_quantity >= $5::numeric
               RETURNING id, version;`, [afterStr, item.productId, scope.organizationId, ver, qtyStr]);
                        if (upd.rows.length === 0) {
                            throw new ConflictError(`Concurrent stock conflict for ${item.name}. Please retry.`, 'INSUFFICIENT_STOCK');
                        }
                        await tClient.query(`INSERT INTO dairy_store_stock_movements (
                 organization_id, product_id, movement_type, delta_quantity,
                 balance_before, balance_after, previous_version, new_version,
                 reason, actor_user_id, idempotency_key
               ) VALUES ($1, $2, 'STOCK_OUT', $3::numeric, $4::numeric, $5::numeric, $6, $7, $8, NULL, $9);`, [
                            scope.organizationId,
                            item.productId,
                            fromMilliUnits(-qtyMilli),
                            beforeStr,
                            afterStr,
                            ver,
                            Number(upd.rows[0].version),
                            `Buyer checkout ${cleanIdemp}`,
                            `chk-out:${attemptId}:${item.productId}`,
                        ]);
                    }
                });
                for (const item of dairyStoreItems) {
                    dairyDeductions.push({
                        attemptId,
                        checkoutIdempotencyKey: cleanIdemp,
                        sourceType: 'DAIRY_STORE',
                        organizationId: scope.organizationId,
                        productId: item.productId,
                        quantity: fromMilliUnits(toMilliUnits(item.quantity)),
                        reason: `Rollback compensation for checkout ${cleanIdemp} (attempt ${attemptId})`,
                        actorUserId: scope.globalCustomerId,
                    });
                }
            }
            // 5. Persist central stock deductions + parent checkout + separate seller orders + allocations + history atomically
            const isOnline = params.paymentMethod === 'ONLINE';
            const initialOrderStatus = isOnline ? 'PENDING_PAYMENT' : 'PLACED';
            const initialPaymentStatus = isOnline ? 'PENDING' : 'COD_PENDING';
            const checkoutRef = makeOrderRef('CHK');
            const reservationExpiresAt = isOnline ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null;
            createdCheckoutId = await db.withTransaction(async (client) => {
                // Re-check idempotency inside transaction before mutating central stock
                const raceCheck = await client.query(`SELECT id FROM buyer_checkouts
           WHERE buyer_membership_id = $1 AND idempotency_key = $2
           LIMIT 1;`, [scope.buyerMembershipId, cleanIdemp]);
                if (raceCheck.rows.length > 0) {
                    throw new DuplicateCheckoutSentinel(String(raceCheck.rows[0].id));
                }
                for (const item of centralStoreItems) {
                    const cur = await client.query(`SELECT version, stock_quantity FROM central_store_products WHERE id = $1 LIMIT 1 FOR UPDATE;`, [item.productId]);
                    if (cur.rows.length === 0) {
                        throw new ConflictError(`Central product ${item.name} unavailable.`, 'INSUFFICIENT_STOCK');
                    }
                    const ver = Number(cur.rows[0].version);
                    const qtyMilli = toMilliUnits(item.quantity);
                    const beforeMilli = toMilliUnits(cur.rows[0].stock_quantity);
                    const afterMilli = beforeMilli - qtyMilli;
                    if (afterMilli < 0n) {
                        throw new ConflictError(`Insufficient stock for ${item.name}.`, 'INSUFFICIENT_STOCK');
                    }
                    const qtyStr = fromMilliUnits(qtyMilli);
                    const beforeStr = fromMilliUnits(beforeMilli);
                    const afterStr = fromMilliUnits(afterMilli);
                    const upd = await client.query(`UPDATE central_store_products
             SET stock_quantity = $1::numeric,
                 availability_status = CASE WHEN $1::numeric <= 0 THEN 'OUT_OF_STOCK' ELSE availability_status END,
                 version = version + 1,
                 updated_at = NOW()
             WHERE id = $2 AND version = $3 AND stock_quantity >= $4::numeric
             RETURNING id, location_id, version;`, [afterStr, item.productId, ver, qtyStr]);
                    if (upd.rows.length === 0) {
                        throw new ConflictError(`Concurrent stock conflict for ${item.name}. Please retry.`, 'INSUFFICIENT_STOCK');
                    }
                    await client.query(`INSERT INTO central_store_stock_movements (
               product_id, location_id, movement_type, delta_quantity,
               balance_before, balance_after, previous_version, new_version,
               reason, actor_user_id, idempotency_key
             ) VALUES ($1, $2, 'STOCK_OUT', $3::numeric, $4::numeric, $5::numeric, $6, $7, $8, NULL, $9);`, [
                        item.productId,
                        upd.rows[0].location_id,
                        fromMilliUnits(-qtyMilli),
                        beforeStr,
                        afterStr,
                        ver,
                        Number(upd.rows[0].version),
                        `Buyer checkout ${cleanIdemp}`,
                        `chk-out:${attemptId}:${item.productId}`,
                    ]);
                }
                const chkIns = await client.query(`INSERT INTO buyer_checkouts (
             checkout_ref, global_customer_id, buyer_membership_id, organization_id,
             idempotency_key, address_id, address_snapshot, payment_method,
             payment_status, checkout_status, grand_subtotal, grand_delivery_charge,
             grand_tax_amount, grand_total, currency
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12, $13, $14, 'INR')
           RETURNING *;`, [
                    checkoutRef,
                    scope.globalCustomerId,
                    scope.buyerMembershipId,
                    scope.organizationId,
                    cleanIdemp,
                    quote.addressId,
                    JSON.stringify(addressSnapshot),
                    params.paymentMethod,
                    initialPaymentStatus,
                    initialOrderStatus,
                    quote.grandSubtotal,
                    quote.grandDeliveryCharge,
                    quote.grandTaxAmount,
                    quote.grandTotal,
                ]);
                const checkout = chkIns.rows[0];
                const payTxIns = await client.query(`INSERT INTO buyer_payment_transactions (
             checkout_id, provider, provider_order_ref, payment_method, amount, currency, status, idempotency_key
           )
           VALUES ($1, $2, $3, $4, $5, 'INR', $6, $7)
           RETURNING *;`, [
                    checkout.id,
                    isOnline ? buyerPaymentService.getProviderConfig().provider || 'ONLINE' : 'COD',
                    isOnline ? makeOrderRef('PAYORD') : null,
                    params.paymentMethod,
                    quote.grandTotal,
                    initialPaymentStatus,
                    `pay:${checkout.id}`,
                ]);
                const payTx = payTxIns.rows[0];
                for (const group of quote.sellerGroups) {
                    const orderNumber = makeOrderRef(group.sellerType === 'DAIRY' ? 'DRY' : 'DFC');
                    const matchedSlot = group.availableSlots.find((s) => s.code === group.selectedSlotCode) || null;
                    const orderOrgId = group.sellerType === 'DAIRY' ? scope.organizationId : null;
                    const ordIns = await client.query(`INSERT INTO buyer_seller_orders (
               order_number, checkout_id, global_customer_id, buyer_membership_id,
               seller_type, organization_id, seller_name, order_status, payment_method,
               payment_status, delivery_slot_code, delivery_slot_label, delivery_address_snapshot,
               buyer_name_snapshot, buyer_phone_snapshot, subtotal_amount, delivery_charge,
               tax_amount, total_amount, cod_amount_due, subscription_id
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14, $15, $16, $17, $18, $19, $20, $21)
             RETURNING *;`, [
                        orderNumber,
                        checkout.id,
                        scope.globalCustomerId,
                        scope.buyerMembershipId,
                        group.sellerType,
                        orderOrgId,
                        truncateStr(group.sellerName, 160) || 'Seller',
                        initialOrderStatus,
                        params.paymentMethod,
                        initialPaymentStatus,
                        truncateStr(matchedSlot?.code, 40),
                        truncateStr(matchedSlot?.label, 120),
                        JSON.stringify(addressSnapshot),
                        truncateStr(params.buyerName, 150),
                        truncateStr(params.buyerPhone, 24),
                        group.subtotal,
                        group.deliveryCharge,
                        group.taxAmount,
                        group.totalAmount,
                        isOnline ? 0 : group.totalAmount,
                        params.subscriptionId || null,
                    ]);
                    const order = ordIns.rows[0];
                    for (const item of group.items) {
                        await client.query(`INSERT INTO buyer_order_items (
                 seller_order_id, source_type, source_product_id, sku, product_name,
                 unit, pack_size, quantity, unit_price, line_total
               )
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10);`, [
                            order.id,
                            item.sourceType,
                            truncateStr(item.productId, 100) || item.productId,
                            truncateStr(item.sku, 64) || item.sku,
                            truncateStr(item.name, 160) || item.name,
                            truncateStr(item.unit, 20) || item.unit,
                            truncateStr(item.packSize, 60),
                            item.quantity,
                            item.unitPrice,
                            item.lineTotal,
                        ]);
                        await client.query(`INSERT INTO buyer_inventory_reservations (
                 seller_order_id, source_type, organization_id, source_product_id,
                 reserved_quantity, status, expires_at, committed_at
               )
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
               ON CONFLICT (seller_order_id, source_type, source_product_id) DO NOTHING;`, [
                            order.id,
                            item.sourceType,
                            item.sourceType === 'DFARM_STORE' ? null : scope.organizationId,
                            truncateStr(item.productId, 100) || item.productId,
                            item.quantity,
                            isOnline ? 'RESERVED' : 'COMMITTED',
                            reservationExpiresAt,
                            isOnline ? null : new Date().toISOString(),
                        ]);
                    }
                    await client.query(`INSERT INTO buyer_payment_allocations (
               payment_transaction_id, seller_order_id, seller_type, organization_id,
               allocated_amount, allocation_status, settlement_status
             )
             VALUES ($1, $2, $3, $4, $5, $6, 'UNSETTLED');`, [payTx.id, order.id, group.sellerType, orderOrgId, group.totalAmount, initialPaymentStatus]);
                    await client.query(`INSERT INTO buyer_order_status_history (
               seller_order_id, previous_status, new_status, actor_type, actor_role, actor_user_id, reason
             )
             VALUES ($1, NULL, $2, 'CUSTOMER', 'MILK_BUYER', $3, $4);`, [
                        order.id,
                        initialOrderStatus,
                        scope.globalCustomerId,
                        params.subscriptionId ? 'Subscription scheduled order created' : 'Buyer checkout placed',
                    ]);
                    if (group.sellerType === 'DAIRY') {
                        pendingNotifications.push({
                            dedupeKey: `order-new-dairy:${order.id}`,
                            recipientType: 'DAIRY_ADMIN',
                            recipientOrgId: scope.organizationId,
                            eventType: 'ORDER_PLACED',
                            title: `New Buyer Order ${orderNumber}`,
                            message: `${group.items.length} item(s) · ₹${group.totalAmount.toFixed(2)} (${params.paymentMethod})`,
                            payload: { orderId: order.id, orderNumber },
                        });
                    }
                    else {
                        pendingNotifications.push({
                            dedupeKey: `order-new-central:${order.id}`,
                            recipientType: 'PLATFORM_ADMIN',
                            recipientOrgId: null,
                            eventType: 'ORDER_PLACED',
                            title: `New Central Store Order ${orderNumber}`,
                            message: `${group.items.length} item(s) · ₹${group.totalAmount.toFixed(2)} (${params.paymentMethod})`,
                            payload: { orderId: order.id, orderNumber },
                        });
                    }
                }
                pendingNotifications.push({
                    dedupeKey: `checkout-buyer:${checkout.id}`,
                    recipientType: 'BUYER',
                    recipientBuyerMembershipId: scope.buyerMembershipId,
                    eventType: 'ORDER_PLACED',
                    title: isOnline ? `Order Pending Payment (${checkoutRef})` : `Order Placed (${checkoutRef})`,
                    message: isOnline
                        ? `${quote.sellerGroups.length} seller order(s) awaiting payment verification · Total ₹${quote.grandTotal.toFixed(2)}.`
                        : `${quote.sellerGroups.length} seller order(s) created · Total ₹${quote.grandTotal.toFixed(2)}.`,
                    payload: { checkoutId: checkout.id, checkoutRef },
                });
                return String(checkout.id);
            });
        }
        catch (err) {
            await this.compensateRestoreStock(dairyDeductions);
            if (err instanceof DuplicateCheckoutSentinel) {
                const existing = await this.getBuyerCheckoutDetail(scope, err.existingCheckoutId);
                return { ...existing, isDuplicate: true };
            }
            // Concurrent duplicate idempotency key race (PG 23505 on uq_buyer_checkout_idemp)
            if (err?.code === '23505') {
                const dupRes = await db.query(`SELECT id FROM buyer_checkouts
           WHERE buyer_membership_id = $1 AND idempotency_key = $2
           LIMIT 1;`, [scope.buyerMembershipId, cleanIdemp]);
                if (dupRes.rows.length > 0) {
                    const existing = await this.getBuyerCheckoutDetail(scope, String(dupRes.rows[0].id));
                    return { ...existing, isDuplicate: true };
                }
            }
            throw err;
        }
        // Emit durable notifications ONLY after transaction commit succeeds
        for (const notif of pendingNotifications) {
            await buyerNotificationService.emit(notif);
        }
        const created = await this.getBuyerCheckoutDetail(scope, createdCheckoutId);
        return { ...created, isDuplicate: false };
    }
    buildSellerOrderDto(orderRow, items, history, refunds) {
        return {
            id: orderRow.id,
            orderNumber: orderRow.order_number,
            checkoutId: orderRow.checkout_id,
            buyerMembershipId: orderRow.buyer_membership_id,
            sellerType: orderRow.seller_type,
            organizationId: orderRow.organization_id ?? null,
            sellerName: orderRow.seller_name,
            orderStatus: orderRow.order_status,
            paymentMethod: orderRow.payment_method,
            paymentStatus: orderRow.payment_status,
            deliverySlotCode: orderRow.delivery_slot_code ?? null,
            deliverySlotLabel: orderRow.delivery_slot_label ?? null,
            deliveryAddress: parseJsonObject(orderRow.delivery_address_snapshot),
            buyerName: orderRow.buyer_name_snapshot ?? null,
            buyerPhone: orderRow.buyer_phone_snapshot ?? null,
            subtotalAmount: roundHalfUp(Number(orderRow.subtotal_amount), 2),
            deliveryCharge: roundHalfUp(Number(orderRow.delivery_charge), 2),
            taxAmount: roundHalfUp(Number(orderRow.tax_amount), 2),
            totalAmount: roundHalfUp(Number(orderRow.total_amount), 2),
            codAmountDue: roundHalfUp(Number(orderRow.cod_amount_due || 0), 2),
            codCollectedAt: toIso(orderRow.cod_collected_at),
            deliveryAssigneeName: orderRow.delivery_assignee_name ?? null,
            rejectionReason: orderRow.rejection_reason ?? null,
            cancellationReason: orderRow.cancellation_reason ?? null,
            deliveredAt: toIso(orderRow.delivered_at),
            subscriptionId: orderRow.subscription_id ?? null,
            createdAt: toIso(orderRow.created_at),
            updatedAt: toIso(orderRow.updated_at),
            items: items.map((i) => ({
                id: i.id,
                sourceType: i.source_type,
                productId: i.source_product_id,
                sku: i.sku,
                productName: i.product_name,
                unit: i.unit,
                packSize: i.pack_size ?? null,
                quantity: roundHalfUp(Number(i.quantity), 3),
                unitPrice: roundHalfUp(Number(i.unit_price), 2),
                lineTotal: roundHalfUp(Number(i.line_total), 2),
            })),
            timeline: history.map((h) => ({
                id: h.id,
                previousStatus: h.previous_status ?? null,
                newStatus: h.new_status,
                actorType: h.actor_type,
                actorRole: h.actor_role ?? null,
                reason: h.reason ?? null,
                createdAt: toIso(h.created_at),
            })),
            refunds: refunds.map((r) => ({
                id: r.id,
                refundRef: r.refund_ref,
                amount: roundHalfUp(Number(r.amount), 2),
                reason: r.reason,
                status: r.status,
                createdAt: toIso(r.created_at),
            })),
        };
    }
    buildCheckoutHeaderDto(c) {
        return {
            id: c.id,
            checkoutRef: c.checkout_ref,
            paymentMethod: c.payment_method,
            paymentStatus: c.payment_status,
            checkoutStatus: c.checkout_status,
            address: parseJsonObject(c.address_snapshot),
            grandSubtotal: roundHalfUp(Number(c.grand_subtotal), 2),
            grandDeliveryCharge: roundHalfUp(Number(c.grand_delivery_charge), 2),
            grandTaxAmount: roundHalfUp(Number(c.grand_tax_amount), 2),
            grandTotal: roundHalfUp(Number(c.grand_total), 2),
            createdAt: toIso(c.created_at),
        };
    }
    /**
     * Batch-hydrates seller orders using exactly 3 bounded queries (no N+1, no cartesian join):
     * 1. buyer_order_items WHERE seller_order_id = ANY($1::uuid[])
     * 2. buyer_order_status_history WHERE seller_order_id = ANY($1::uuid[])
     * 3. buyer_refunds WHERE seller_order_id = ANY($1::uuid[])
     */
    async hydrateSellerOrders(orderRows) {
        if (!orderRows || orderRows.length === 0) {
            return [];
        }
        const orderIds = Array.from(new Set(orderRows.map((o) => String(o.id))));
        // Parameterized IN ($1::uuid, ...) uses the exact same B-tree index in PostgreSQL 17
        // (bounded at <=100 seller orders) while avoiding pg-mem's indexed = ANY($1::uuid[]) bug.
        const inPlaceholders = orderIds.map((_, idx) => `$${idx + 1}::uuid`).join(', ');
        const [itemsRes, histRes, refRes] = await Promise.all([
            db.query(`SELECT id, seller_order_id, source_type, source_product_id, sku, product_name,
                unit, pack_size, quantity, unit_price, line_total, created_at
         FROM buyer_order_items
         WHERE seller_order_id IN (${inPlaceholders})
         ORDER BY created_at ASC, id ASC;`, orderIds),
            db.query(`SELECT id, seller_order_id, previous_status, new_status, actor_type, actor_role, reason, created_at
         FROM buyer_order_status_history
         WHERE seller_order_id IN (${inPlaceholders})
         ORDER BY created_at ASC, id ASC;`, orderIds),
            db.query(`SELECT id, seller_order_id, refund_ref, amount, reason, status, created_at
         FROM buyer_refunds
         WHERE seller_order_id IN (${inPlaceholders})
         ORDER BY created_at DESC, id DESC;`, orderIds),
        ]);
        const itemsByOrder = new Map();
        for (const row of itemsRes.rows) {
            const key = String(row.seller_order_id);
            const list = itemsByOrder.get(key);
            if (list)
                list.push(row);
            else
                itemsByOrder.set(key, [row]);
        }
        const historyByOrder = new Map();
        for (const row of histRes.rows) {
            const key = String(row.seller_order_id);
            const list = historyByOrder.get(key);
            if (list)
                list.push(row);
            else
                historyByOrder.set(key, [row]);
        }
        const refundsByOrder = new Map();
        for (const row of refRes.rows) {
            const key = String(row.seller_order_id);
            const list = refundsByOrder.get(key);
            if (list)
                list.push(row);
            else
                refundsByOrder.set(key, [row]);
        }
        return orderRows.map((orderRow) => {
            const key = String(orderRow.id);
            return this.buildSellerOrderDto(orderRow, itemsByOrder.get(key) ?? [], historyByOrder.get(key) ?? [], refundsByOrder.get(key) ?? []);
        });
    }
    async hydrateSellerOrder(orderRow) {
        const [hydrated] = await this.hydrateSellerOrders([orderRow]);
        return hydrated;
    }
    async getBuyerCheckoutDetail(scope, checkoutId) {
        if (!UUID_RE.test(checkoutId))
            throw new BadRequestError('Invalid checkout ID.', 'INVALID_UUID');
        const cRes = await db.query(`SELECT id, checkout_ref, payment_method, payment_status, checkout_status,
              address_snapshot, grand_subtotal, grand_delivery_charge, grand_tax_amount,
              grand_total, created_at
       FROM buyer_checkouts
       WHERE id = $1 AND global_customer_id = $2 AND buyer_membership_id = $3
       LIMIT 1;`, [checkoutId, scope.globalCustomerId, scope.buyerMembershipId]);
        if (cRes.rows.length === 0)
            throw new NotFoundError('Checkout not found.', 'CHECKOUT_NOT_FOUND');
        const c = cRes.rows[0];
        const ordRes = await db.query(`SELECT id, order_number, checkout_id, buyer_membership_id, seller_type, organization_id,
              seller_name, order_status, payment_method, payment_status, delivery_slot_code,
              delivery_slot_label, delivery_address_snapshot, buyer_name_snapshot,
              buyer_phone_snapshot, subtotal_amount, delivery_charge, tax_amount, total_amount,
              cod_amount_due, cod_collected_at, delivery_assignee_name, rejection_reason,
              cancellation_reason, delivered_at, subscription_id, created_at, updated_at
       FROM buyer_seller_orders
       WHERE checkout_id = $1
       ORDER BY created_at ASC, id ASC;`, [checkoutId]);
        const sellerOrders = await this.hydrateSellerOrders(ordRes.rows);
        return {
            checkout: this.buildCheckoutHeaderDto(c),
            sellerOrders,
        };
    }
    async getBuyerCheckoutByIdempotencyKey(scope, idempotencyKey) {
        const cleanKey = String(idempotencyKey || '').trim();
        if (cleanKey.length < 4 || cleanKey.length > 128) {
            throw new BadRequestError('Valid idempotencyKey (4–128 chars) is required.', 'INVALID_IDEMPOTENCY_KEY');
        }
        const res = await db.query(`SELECT id FROM buyer_checkouts
       WHERE global_customer_id = $1 AND buyer_membership_id = $2 AND idempotency_key = $3
       LIMIT 1;`, [scope.globalCustomerId, scope.buyerMembershipId, cleanKey]);
        if (res.rows.length === 0) {
            return null;
        }
        const detail = await this.getBuyerCheckoutDetail(scope, String(res.rows[0].id));
        return { ...detail, isDuplicate: true };
    }
    async listBuyerCheckouts(scope) {
        const cRes = await db.query(`SELECT id, checkout_ref, payment_method, payment_status, checkout_status,
              address_snapshot, grand_subtotal, grand_delivery_charge, grand_tax_amount,
              grand_total, created_at
       FROM buyer_checkouts
       WHERE global_customer_id = $1 AND buyer_membership_id = $2
       ORDER BY created_at DESC, id DESC
       LIMIT 50;`, [scope.globalCustomerId, scope.buyerMembershipId]);
        if (cRes.rows.length === 0) {
            return [];
        }
        const checkoutIds = cRes.rows.map((c) => String(c.id));
        const checkoutPlaceholders = checkoutIds.map((_, idx) => `$${idx + 1}::uuid`).join(', ');
        const ordRes = await db.query(`SELECT id, order_number, checkout_id, buyer_membership_id, seller_type, organization_id,
              seller_name, order_status, payment_method, payment_status, delivery_slot_code,
              delivery_slot_label, delivery_address_snapshot, buyer_name_snapshot,
              buyer_phone_snapshot, subtotal_amount, delivery_charge, tax_amount, total_amount,
              cod_amount_due, cod_collected_at, delivery_assignee_name, rejection_reason,
              cancellation_reason, delivered_at, subscription_id, created_at, updated_at
       FROM buyer_seller_orders
       WHERE checkout_id IN (${checkoutPlaceholders})
       ORDER BY created_at ASC, id ASC;`, checkoutIds);
        const hydratedOrders = await this.hydrateSellerOrders(ordRes.rows);
        const ordersByCheckout = new Map();
        for (const order of hydratedOrders) {
            const key = String(order.checkoutId);
            const list = ordersByCheckout.get(key);
            if (list)
                list.push(order);
            else
                ordersByCheckout.set(key, [order]);
        }
        return cRes.rows.map((c) => ({
            checkout: this.buildCheckoutHeaderDto(c),
            sellerOrders: ordersByCheckout.get(String(c.id)) ?? [],
        }));
    }
    async getBuyerOrderDetail(scope, orderId) {
        if (!UUID_RE.test(orderId))
            throw new BadRequestError('Invalid order ID.', 'INVALID_UUID');
        const res = await db.query(`SELECT id, order_number, checkout_id, buyer_membership_id, seller_type, organization_id,
              seller_name, order_status, payment_method, payment_status, delivery_slot_code,
              delivery_slot_label, delivery_address_snapshot, buyer_name_snapshot,
              buyer_phone_snapshot, subtotal_amount, delivery_charge, tax_amount, total_amount,
              cod_amount_due, cod_collected_at, delivery_assignee_name, rejection_reason,
              cancellation_reason, delivered_at, subscription_id, created_at, updated_at
       FROM buyer_seller_orders
       WHERE id = $1 AND global_customer_id = $2 AND buyer_membership_id = $3
       LIMIT 1;`, [orderId, scope.globalCustomerId, scope.buyerMembershipId]);
        if (res.rows.length === 0)
            throw new NotFoundError('Order not found.', 'ORDER_NOT_FOUND');
        return this.hydrateSellerOrder(res.rows[0]);
    }
    async listDairyOrders(organizationId, statusFilter) {
        const args = [organizationId];
        let sql = `SELECT id, order_number, checkout_id, buyer_membership_id, seller_type, organization_id,
                      seller_name, order_status, payment_method, payment_status, delivery_slot_code,
                      delivery_slot_label, delivery_address_snapshot, buyer_name_snapshot,
                      buyer_phone_snapshot, subtotal_amount, delivery_charge, tax_amount, total_amount,
                      cod_amount_due, cod_collected_at, delivery_assignee_name, rejection_reason,
                      cancellation_reason, delivered_at, subscription_id, created_at, updated_at
               FROM buyer_seller_orders
               WHERE seller_type = 'DAIRY' AND organization_id = $1`;
        if (statusFilter && statusFilter !== 'ALL') {
            args.push(String(statusFilter).toUpperCase());
            sql += ` AND order_status = $${args.length}`;
        }
        sql += ` ORDER BY created_at DESC, id DESC LIMIT 100;`;
        const res = await db.query(sql, args);
        return this.hydrateSellerOrders(res.rows);
    }
    async getDairyOrderDetail(organizationId, orderId) {
        if (!UUID_RE.test(orderId))
            throw new BadRequestError('Invalid order ID.', 'INVALID_UUID');
        const res = await db.query(`SELECT id, order_number, checkout_id, buyer_membership_id, seller_type, organization_id,
              seller_name, order_status, payment_method, payment_status, delivery_slot_code,
              delivery_slot_label, delivery_address_snapshot, buyer_name_snapshot,
              buyer_phone_snapshot, subtotal_amount, delivery_charge, tax_amount, total_amount,
              cod_amount_due, cod_collected_at, delivery_assignee_name, rejection_reason,
              cancellation_reason, delivered_at, subscription_id, created_at, updated_at
       FROM buyer_seller_orders
       WHERE id = $1 AND seller_type = 'DAIRY' AND organization_id = $2
       LIMIT 1;`, [orderId, organizationId]);
        if (res.rows.length === 0)
            throw new NotFoundError('Dairy order not found.', 'ORDER_NOT_FOUND');
        return this.hydrateSellerOrder(res.rows[0]);
    }
    async listCentralOrders(statusFilter) {
        const args = [];
        let sql = `SELECT id, order_number, checkout_id, buyer_membership_id, seller_type, organization_id,
                      seller_name, order_status, payment_method, payment_status, delivery_slot_code,
                      delivery_slot_label, delivery_address_snapshot, buyer_name_snapshot,
                      buyer_phone_snapshot, subtotal_amount, delivery_charge, tax_amount, total_amount,
                      cod_amount_due, cod_collected_at, delivery_assignee_name, rejection_reason,
                      cancellation_reason, delivered_at, subscription_id, created_at, updated_at
               FROM buyer_seller_orders
               WHERE seller_type = 'DFARM_STORE' AND organization_id IS NULL`;
        if (statusFilter && statusFilter !== 'ALL') {
            args.push(String(statusFilter).toUpperCase());
            sql += ` AND order_status = $${args.length}`;
        }
        sql += ` ORDER BY created_at DESC, id DESC LIMIT 100;`;
        const res = await db.query(sql, args);
        return this.hydrateSellerOrders(res.rows);
    }
    async getCentralOrderDetail(orderId) {
        if (!UUID_RE.test(orderId))
            throw new BadRequestError('Invalid order ID.', 'INVALID_UUID');
        const res = await db.query(`SELECT id, order_number, checkout_id, buyer_membership_id, seller_type, organization_id,
              seller_name, order_status, payment_method, payment_status, delivery_slot_code,
              delivery_slot_label, delivery_address_snapshot, buyer_name_snapshot,
              buyer_phone_snapshot, subtotal_amount, delivery_charge, tax_amount, total_amount,
              cod_amount_due, cod_collected_at, delivery_assignee_name, rejection_reason,
              cancellation_reason, delivered_at, subscription_id, created_at, updated_at
       FROM buyer_seller_orders
       WHERE id = $1 AND seller_type = 'DFARM_STORE' AND organization_id IS NULL
       LIMIT 1;`, [orderId]);
        if (res.rows.length === 0)
            throw new NotFoundError('Central Store order not found.', 'ORDER_NOT_FOUND');
        return this.hydrateSellerOrder(res.rows[0]);
    }
    computeCheckoutStatusFromOrders(statuses, fallback = 'PLACED') {
        if (statuses.length === 0)
            return fallback;
        if (statuses.every((s) => s === 'CANCELLED' || s === 'REJECTED')) {
            return 'CANCELLED';
        }
        if (statuses.every((s) => s === 'DELIVERED')) {
            return 'COMPLETED';
        }
        if (statuses.some((s) => s === 'CANCELLED' || s === 'REJECTED')) {
            return 'PARTIALLY_CANCELLED';
        }
        if (statuses.every((s) => s === 'PENDING_PAYMENT')) {
            return 'PENDING_PAYMENT';
        }
        return 'PLACED';
    }
    /**
     * Executes reservation claim + durable compensation intent staging inside the caller's
     * open control-plane transaction (holding canonical locks: checkout -> payment_tx -> orders -> reservations).
     *
     * - DFARM_STORE restorations execute atomically INSIDE the same transaction alongside the claim.
     * - DAIRY_STORE restorations stage a durable PENDING buyer_stock_compensation_jobs intent inside
     *   this transaction and return its jobId for immediate post-commit execution (+ scheduler retry on failure).
     */
    async claimAndStageOrderReservationReleasesTx(client, params) {
        const orderStatus = String(params.lockedOrder.order_status).toUpperCase();
        const orderPayStatus = String(params.lockedOrder.payment_status).toUpperCase();
        const checkoutPayStatus = String(params.lockedCheckout.payment_status).toUpperCase();
        const hasPaidTx = params.lockedPaymentTxs.some((t) => String(t.status).toUpperCase() === 'PAID');
        const paidStates = new Set(['PAID', 'COD_COLLECTED', 'REFUND_PENDING', 'PARTIALLY_REFUNDED', 'REFUNDED']);
        if (params.requireUnpaidPendingOrder) {
            if (orderStatus !== 'PENDING_PAYMENT' || paidStates.has(orderPayStatus) || checkoutPayStatus === 'PAID' || hasPaidTx) {
                return { claimedCount: 0, pendingTenantJobIds: [], centralRestoredCount: 0 };
            }
        }
        const resvRows = (await client.query(`SELECT * FROM buyer_inventory_reservations
         WHERE seller_order_id = $1
         ORDER BY id ASC
         FOR UPDATE;`, [params.sellerOrderId])).rows;
        const allowCommittedByLifecycle = !params.requireExpired &&
            params.allowedStatuses.includes('COMMITTED') &&
            (orderStatus === 'CANCELLED' || orderStatus === 'REJECTED');
        const nowMs = Date.now();
        let claimedCount = 0;
        let centralRestoredCount = 0;
        const pendingTenantJobIds = [];
        for (const r of resvRows) {
            const rStatus = String(r.status).toUpperCase();
            if (rStatus === 'RESERVED') {
                if (!params.allowedStatuses.includes('RESERVED'))
                    continue;
                if (params.requireExpired) {
                    if (!r.expires_at)
                        continue;
                    const expMs = new Date(r.expires_at).getTime();
                    if (Number.isNaN(expMs) || expMs > nowMs)
                        continue;
                }
            }
            else if (rStatus === 'COMMITTED') {
                // COMMITTED reservations may NEVER be released by the expiry scheduler or on active/paid orders.
                if (!allowCommittedByLifecycle)
                    continue;
            }
            else {
                continue; // Already RELEASED or EXPIRED
            }
            const claimSql = params.requireExpired
                ? `UPDATE buyer_inventory_reservations
           SET status = 'RELEASED', released_at = NOW(), updated_at = NOW()
           WHERE id = $1
             AND status = 'RESERVED'
             AND expires_at IS NOT NULL
             AND expires_at <= NOW()
           RETURNING *;`
                : `UPDATE buyer_inventory_reservations
           SET status = 'RELEASED', released_at = NOW(), updated_at = NOW()
           WHERE id = $1 AND status = $2
           RETURNING *;`;
            const claimArgs = params.requireExpired ? [r.id] : [r.id, rStatus];
            const claim = await client.query(claimSql, claimArgs);
            if (claim.rows.length === 0)
                continue;
            const claimed = claim.rows[0];
            claimedCount += 1;
            if (claimed.source_type === 'DFARM_STORE') {
                const compKey = `resv-release:${claimed.id}`;
                const staged = await buyerStockCompensationService.stageCompensationIntent({
                    idempotencyKey: compKey,
                    compensationType: 'RESERVATION_RELEASE',
                    sourceType: 'DFARM_STORE',
                    organizationId: null,
                    productId: String(claimed.source_product_id),
                    quantity: String(claimed.reserved_quantity),
                    sellerOrderId: params.sellerOrderId,
                    reservationId: String(claimed.id),
                    reason: params.reason,
                }, client);
                const restored = await buyerStockCompensationService.restoreCentralStoreStockWithClient(client, {
                    idempotencyKey: compKey,
                    productId: String(claimed.source_product_id),
                    quantity: String(claimed.reserved_quantity),
                    reason: params.reason,
                });
                await buyerStockCompensationService.markJobCompletedWithClient(client, {
                    jobId: String(staged.job.id),
                    idempotencyKey: compKey,
                    movementId: restored.movementId,
                    alreadyApplied: restored.alreadyApplied,
                    versionConflicts: restored.versionConflicts,
                    attemptNumber: 1,
                });
                centralRestoredCount += 1;
            }
            else if (claimed.source_type === 'DAIRY_STORE' && claimed.organization_id) {
                const compKey = `resv-release:${claimed.id}`;
                const staged = await buyerStockCompensationService.stageCompensationIntent({
                    idempotencyKey: compKey,
                    compensationType: 'RESERVATION_RELEASE',
                    sourceType: 'DAIRY_STORE',
                    organizationId: String(claimed.organization_id),
                    productId: String(claimed.source_product_id),
                    quantity: String(claimed.reserved_quantity),
                    sellerOrderId: params.sellerOrderId,
                    reservationId: String(claimed.id),
                    reason: params.reason,
                }, client);
                pendingTenantJobIds.push(String(staged.job.id));
            }
        }
        return { claimedCount, pendingTenantJobIds, centralRestoredCount };
    }
    /**
     * Idempotent, transaction-safe stock restoration for cancelled / rejected / expired seller orders.
     * Ensures:
     *  - Canonical lock ordering across checkout -> payment_tx -> orders -> reservations.
     *  - COMMITTED reservations are NEVER released unless the order is CANCELLED/REJECTED (never on expiry).
     *  - Claim + durable compensation intent commit atomically (no orphaned claims on crash).
     *  - Repeated or concurrent calls NEVER restore stock twice.
     */
    async releaseOrderReservationsIdempotent(sellerOrderId, reason, options) {
        if (!UUID_RE.test(String(sellerOrderId || '')))
            return 0;
        const allowedStatuses = options?.requireExpired
            ? ['RESERVED']
            : (options?.allowedStatuses ?? ['RESERVED', 'COMMITTED']);
        const requireExpired = options?.requireExpired === true;
        const requireUnpaidPendingOrder = options?.requireUnpaidPendingOrder ?? requireExpired;
        const orderMeta = await db.query(`SELECT checkout_id FROM buyer_seller_orders WHERE id = $1 LIMIT 1;`, [sellerOrderId]);
        if (orderMeta.rows.length === 0)
            return 0;
        const checkoutId = String(orderMeta.rows[0].checkout_id);
        const txOutcome = await db.withTransaction(async (client) => {
            const chkRes = await client.query(`SELECT * FROM buyer_checkouts WHERE id = $1 LIMIT 1 FOR UPDATE;`, [checkoutId]);
            if (chkRes.rows.length === 0) {
                return { claimedCount: 0, pendingTenantJobIds: [] };
            }
            const payTxRes = await client.query(`SELECT * FROM buyer_payment_transactions WHERE checkout_id = $1 ORDER BY id ASC FOR UPDATE;`, [checkoutId]);
            const ordRes = await client.query(`SELECT * FROM buyer_seller_orders WHERE checkout_id = $1 ORDER BY id ASC FOR UPDATE;`, [checkoutId]);
            const targetOrder = ordRes.rows.find((o) => String(o.id) === String(sellerOrderId));
            if (!targetOrder) {
                return { claimedCount: 0, pendingTenantJobIds: [] };
            }
            return this.claimAndStageOrderReservationReleasesTx(client, {
                sellerOrderId,
                lockedCheckout: chkRes.rows[0],
                lockedPaymentTxs: payTxRes.rows,
                lockedOrder: targetOrder,
                reason,
                allowedStatuses,
                requireExpired,
                requireUnpaidPendingOrder,
            });
        });
        // Execute staged cross-DB DAIRY_STORE compensations strictly after control-plane commit.
        // Any failure remains durably PENDING in buyer_stock_compensation_jobs for retry.
        for (const jobId of txOutcome.pendingTenantJobIds) {
            await buyerStockCompensationService.executeCompensationJob(jobId, { ignoreBackoff: true });
        }
        return txOutcome.claimedCount;
    }
    async transitionOrderStatus(params) {
        if (!UUID_RE.test(params.orderId))
            throw new BadRequestError('Invalid order ID.', 'INVALID_UUID');
        const lookupRes = await db.query(`SELECT checkout_id FROM buyer_seller_orders WHERE id = $1 LIMIT 1;`, [params.orderId]);
        if (lookupRes.rows.length === 0)
            throw new NotFoundError('Order not found.', 'ORDER_NOT_FOUND');
        const checkoutId = String(lookupRes.rows[0].checkout_id);
        const txOutcome = await db.withTransaction(async (client) => {
            // Canonical lock order: checkout -> payment_tx -> orders -> reservations
            const chkRes = await client.query(`SELECT * FROM buyer_checkouts WHERE id = $1 LIMIT 1 FOR UPDATE;`, [checkoutId]);
            if (chkRes.rows.length === 0)
                throw new NotFoundError('Order not found.', 'ORDER_NOT_FOUND');
            const checkout = chkRes.rows[0];
            const payTxRes = await client.query(`SELECT * FROM buyer_payment_transactions WHERE checkout_id = $1 ORDER BY id ASC FOR UPDATE;`, [checkoutId]);
            const ordRes = await client.query(`SELECT * FROM buyer_seller_orders WHERE checkout_id = $1 ORDER BY id ASC FOR UPDATE;`, [checkoutId]);
            const order = ordRes.rows.find((o) => String(o.id) === String(params.orderId));
            if (!order)
                throw new NotFoundError('Order not found.', 'ORDER_NOT_FOUND');
            // Strict ownership / seller scope enforcement
            if (params.sellerScope === 'BUYER') {
                if (String(order.buyer_membership_id) !== String(params.buyerMembershipId || '')) {
                    throw new NotFoundError('Order not found.', 'ORDER_NOT_FOUND');
                }
                if (params.targetStatus !== 'CANCELLED') {
                    throw new ForbiddenError('Buyers may only request order cancellation.', 'BUYER_CANCEL_ONLY');
                }
            }
            else if (params.sellerScope === 'DAIRY') {
                if (order.seller_type !== 'DAIRY' || String(order.organization_id || '') !== String(params.organizationId || '')) {
                    throw new NotFoundError('Dairy order not found.', 'ORDER_NOT_FOUND');
                }
            }
            else if (params.sellerScope === 'DFARM_STORE') {
                if (order.seller_type !== 'DFARM_STORE' || order.organization_id !== null) {
                    throw new NotFoundError('Central Store order not found.', 'ORDER_NOT_FOUND');
                }
            }
            const currentStatus = order.order_status;
            const allowed = ALLOWED_ORDER_STATUS_TRANSITIONS[currentStatus] || [];
            if (!allowed.includes(params.targetStatus)) {
                throw new ConflictError(`Invalid order transition from ${currentStatus} to ${params.targetStatus}.`, 'INVALID_ORDER_TRANSITION');
            }
            if ((params.targetStatus === 'REJECTED' || params.targetStatus === 'CANCELLED') && params.actorType === 'STAFF') {
                if (!params.reason || String(params.reason).trim().length < 3) {
                    throw new BadRequestError('A reason is required when rejecting or cancelling an order.', 'REASON_REQUIRED');
                }
            }
            const upd = await client.query(`UPDATE buyer_seller_orders
         SET order_status = $1::varchar,
             rejection_reason = CASE WHEN $1::varchar = 'REJECTED' THEN $2 ELSE rejection_reason END,
             cancellation_reason = CASE WHEN $1::varchar = 'CANCELLED' THEN $2 ELSE cancellation_reason END,
             cancelled_by_actor_type = CASE WHEN $1::varchar IN ('CANCELLED','REJECTED') THEN $3 ELSE cancelled_by_actor_type END,
             cancelled_by_user_id = CASE WHEN $1::varchar IN ('CANCELLED','REJECTED') THEN $4::uuid ELSE cancelled_by_user_id END,
             delivery_assignee_name = COALESCE($5, delivery_assignee_name),
             delivered_at = CASE WHEN $1::varchar = 'DELIVERED' THEN NOW() ELSE delivered_at END,
             updated_at = NOW()
         WHERE id = $6 AND order_status = $7
         RETURNING *;`, [
                params.targetStatus,
                params.reason ? String(params.reason).trim() : null,
                params.actorType,
                params.actorUserId || null,
                params.deliveryAssigneeName ? String(params.deliveryAssigneeName).trim().slice(0, 120) : null,
                params.orderId,
                currentStatus,
            ]);
            if (upd.rows.length === 0) {
                throw new ConflictError('Order status changed concurrently. Please retry.', 'INVALID_ORDER_TRANSITION');
            }
            const updatedOrder = upd.rows[0];
            await client.query(`INSERT INTO buyer_order_status_history (
           seller_order_id, previous_status, new_status, actor_type, actor_role, actor_user_id, reason
         ) VALUES ($1, $2, $3, $4, $5, $6, $7);`, [
                params.orderId,
                currentStatus,
                params.targetStatus,
                params.actorType,
                params.actorRole,
                params.actorUserId || null,
                params.reason ? String(params.reason).trim() : null,
            ]);
            let pendingTenantJobIds = [];
            if (params.targetStatus === 'CANCELLED' || params.targetStatus === 'REJECTED') {
                const rel = await this.claimAndStageOrderReservationReleasesTx(client, {
                    sellerOrderId: params.orderId,
                    lockedCheckout: checkout,
                    lockedPaymentTxs: payTxRes.rows,
                    lockedOrder: updatedOrder,
                    reason: `Order ${order.order_number} ${params.targetStatus}: ${params.reason || ''}`,
                    allowedStatuses: ['RESERVED', 'COMMITTED'],
                    requireExpired: false,
                    requireUnpaidPendingOrder: false,
                });
                pendingTenantJobIds = rel.pendingTenantJobIds;
            }
            // Recompute parent checkout summary status from locked sibling orders
            const nextStatuses = ordRes.rows.map((r) => String(r.id) === String(params.orderId) ? String(params.targetStatus) : String(r.order_status));
            const nextCheckoutStatus = this.computeCheckoutStatusFromOrders(nextStatuses, 'PLACED');
            await client.query(`UPDATE buyer_checkouts SET checkout_status = $1, updated_at = NOW() WHERE id = $2;`, [nextCheckoutStatus, checkoutId]);
            return { updatedOrder, originalOrder: order, pendingTenantJobIds };
        });
        // Strictly post-commit: execute staged DAIRY_STORE compensations, COD reversal mirror, and notifications
        for (const jobId of txOutcome.pendingTenantJobIds) {
            await buyerStockCompensationService.executeCompensationJob(jobId, { ignoreBackoff: true });
        }
        const { updatedOrder, originalOrder } = txOutcome;
        if ((params.targetStatus === 'CANCELLED' || params.targetStatus === 'REJECTED') &&
            originalOrder.seller_type === 'DAIRY' &&
            originalOrder.organization_id &&
            originalOrder.payment_status === 'COD_COLLECTED') {
            await this.mirrorDairyOrderCodReversalToTenantCashBook({
                orderId: originalOrder.id,
                orderNumber: originalOrder.order_number,
                organizationId: String(originalOrder.organization_id),
                amount: roundHalfUp(Number(originalOrder.total_amount), 2),
                buyerName: originalOrder.buyer_name_snapshot || null,
                reason: `Order ${params.targetStatus}: ${params.reason || 'Cancelled after COD collection'}`,
                actorUserId: params.actorUserId || null,
                entryType: 'BUYER_ORDER_COD_REVERSAL',
                idempotencyKey: `BUYER-ORDER-COD-REV-${originalOrder.id}`,
            });
        }
        await buyerNotificationService.emit({
            dedupeKey: `order-status:${params.orderId}:${params.targetStatus}`,
            recipientType: 'BUYER',
            recipientBuyerMembershipId: originalOrder.buyer_membership_id,
            eventType: `ORDER_${params.targetStatus}`,
            title: `Order ${originalOrder.order_number}: ${params.targetStatus.replace(/_/g, ' ')}`,
            message: params.reason
                ? `${originalOrder.seller_name} updated your order (${params.reason}).`
                : `${originalOrder.seller_name} updated your order status to ${params.targetStatus.replace(/_/g, ' ')}.`,
            payload: { orderId: originalOrder.id, status: params.targetStatus },
        });
        return this.hydrateSellerOrder(updatedOrder);
    }
    /**
     * Idempotently mirrors a Dairy buyer order COD cash inflow into the tenant's
     * dairy_cash_bank_entries register with durable central outbox tracking so
     * cross-DB transient failures are safely retried without duplicate entries.
     */
    async mirrorDairyOrderCodToTenantCashBook(params) {
        const cleanAmount = roundHalfUp(Number(params.amount), 2);
        const dedupeKey = `cod-cashbook-sync:${params.orderId}`;
        const idempotencyKey = `BUYER-ORDER-COD-${params.orderId}`;
        const occurredDate = params.occurredAt instanceof Date ? params.occurredAt : new Date(params.occurredAt);
        const safeOccurredIso = Number.isNaN(occurredDate.getTime()) ? new Date().toISOString() : occurredDate.toISOString();
        if (!(cleanAmount > 0)) {
            return { mirrored: false, cashBookEntryId: null, syncStatus: 'SYNCED' };
        }
        try {
            const dairyTz = await resolveDairyTimezone(params.organizationId, null).catch(() => DEFAULT_DAIRY_TIMEZONE);
            const entryDate = formatDateInTimeZone(safeOccurredIso, dairyTz);
            const tenantDb = await tenantDbManager.getStrictTenantDb(params.organizationId);
            // Avoid cross-DB FK error if actor user is not mirrored in tenant users table
            let tenantActorId = null;
            if (params.actorUserId && UUID_RE.test(params.actorUserId)) {
                const actorRes = await tenantDb
                    .query(`SELECT id FROM users WHERE id = $1 LIMIT 1;`, [params.actorUserId])
                    .catch(() => ({ rows: [] }));
                tenantActorId = actorRes.rows.length > 0 ? String(actorRes.rows[0].id) : null;
            }
            // Check existing entry first so pg-mem and Postgres both skip duplicate audit logs on idempotent retry
            const preExisting = await tenantDb.query(`SELECT id FROM dairy_cash_bank_entries
         WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`, [params.organizationId, idempotencyKey]);
            let entryId = preExisting.rows[0]?.id ? String(preExisting.rows[0].id) : null;
            let newlyCreated = false;
            if (!entryId) {
                const insRes = await tenantDb.query(`INSERT INTO dairy_cash_bank_entries (
             organization_id, center_id, entry_date, entry_type, payment_channel, direction,
             amount, reference_entity, reference_id, payment_reference, counterparty_name,
             description, idempotency_key, actor_id, occurred_at
           ) VALUES (
             $1, NULL, $2::date, 'BUYER_ORDER_COD_COLLECTION', 'CASH', 'INFLOW',
             $3, 'BUYER_ORDER', $4, $5, $6,
             $7, $8, $9, $10::timestamptz
           )
           ON CONFLICT (organization_id, idempotency_key) DO NOTHING
           RETURNING id;`, [
                    params.organizationId,
                    entryDate,
                    cleanAmount,
                    params.orderId,
                    params.orderNumber,
                    params.buyerName || null,
                    `Buyer order COD collected (${params.orderNumber})`,
                    idempotencyKey,
                    tenantActorId,
                    safeOccurredIso,
                ]);
                entryId = insRes.rows[0]?.id ? String(insRes.rows[0].id) : null;
                newlyCreated = Boolean(entryId);
                if (!entryId) {
                    const existingRes = await tenantDb.query(`SELECT id FROM dairy_cash_bank_entries
             WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`, [params.organizationId, idempotencyKey]);
                    entryId = existingRes.rows[0]?.id ? String(existingRes.rows[0].id) : null;
                }
            }
            if (newlyCreated) {
                await tenantDb
                    .query(`INSERT INTO audit_logs (organization_id, user_id, action, entity_type, entity_id, new_values)
             VALUES ($1, $2, 'BUYER_ORDER_COD_MIRRORED', 'BUYER_ORDER', $3, $4::jsonb);`, [
                    params.organizationId,
                    tenantActorId,
                    params.orderId,
                    JSON.stringify({
                        orderNumber: params.orderNumber,
                        cashBookEntryId: entryId,
                        amount: cleanAmount,
                        entryDate,
                        paymentChannel: 'CASH',
                        direction: 'INFLOW',
                        idempotencyKey,
                    }),
                ])
                    .catch(() => { });
            }
            // Record durable outbox row marked SYNCED in Central DB
            await db
                .query(`INSERT INTO buyer_notification_outbox (
             dedupe_key, recipient_type, recipient_org_id, event_type,
             title, message, payload_json, delivery_status
           ) VALUES ($1, 'DAIRY_ADMIN', $2, 'COD_CASHBOOK_SYNC', $3, $4, $5::jsonb, 'SYNCED')
           ON CONFLICT (dedupe_key) DO UPDATE
             SET delivery_status = 'SYNCED',
                 payload_json = EXCLUDED.payload_json;`, [
                dedupeKey,
                params.organizationId,
                `COD synced: ${params.orderNumber}`,
                `COD collection of ₹${cleanAmount.toFixed(2)} mirrored to Dairy Cash & Bank Book.`,
                JSON.stringify({
                    orderId: params.orderId,
                    orderNumber: params.orderNumber,
                    organizationId: params.organizationId,
                    amount: cleanAmount,
                    buyerName: params.buyerName || null,
                    actorUserId: params.actorUserId || null,
                    occurredAt: safeOccurredIso,
                    cashBookEntryId: entryId,
                    idempotencyKey,
                }),
            ])
                .catch(() => { });
            return { mirrored: true, cashBookEntryId: entryId, syncStatus: 'SYNCED' };
        }
        catch (syncErr) {
            // Durable retry outbox entry so scheduler/retry heals the mirror without losing accounting state
            await db
                .query(`INSERT INTO buyer_notification_outbox (
             dedupe_key, recipient_type, recipient_org_id, event_type,
             title, message, payload_json, delivery_status
           ) VALUES ($1, 'DAIRY_ADMIN', $2, 'COD_CASHBOOK_SYNC', $3, $4, $5::jsonb, 'PENDING')
           ON CONFLICT (dedupe_key) DO UPDATE
             SET delivery_status = 'PENDING',
                 payload_json = EXCLUDED.payload_json;`, [
                dedupeKey,
                params.organizationId,
                `COD mirror pending: ${params.orderNumber}`,
                `COD collection of ₹${cleanAmount.toFixed(2)} awaiting Cash Book sync retry.`,
                JSON.stringify({
                    orderId: params.orderId,
                    orderNumber: params.orderNumber,
                    organizationId: params.organizationId,
                    amount: cleanAmount,
                    buyerName: params.buyerName || null,
                    actorUserId: params.actorUserId || null,
                    occurredAt: safeOccurredIso,
                    lastError: String(syncErr?.message || 'Tenant Cash Book sync failed').slice(0, 240),
                    idempotencyKey,
                }),
            ])
                .catch(() => { });
            return { mirrored: false, cashBookEntryId: null, syncStatus: 'PENDING' };
        }
    }
    /**
     * Idempotently mirrors a compensating OUTFLOW entry into the tenant's Cash & Bank Book
     * when a previously COD-collected Dairy buyer order is cancelled, rejected, or refunded.
     */
    async mirrorDairyOrderCodReversalToTenantCashBook(params) {
        const cleanAmount = roundHalfUp(Number(params.amount), 2);
        if (!(cleanAmount > 0))
            return { mirrored: false, cashBookEntryId: null };
        const occurredIso = new Date().toISOString();
        const dedupeKey = `cod-cashbook-rev:${params.idempotencyKey}`;
        try {
            const dairyTz = await resolveDairyTimezone(params.organizationId, null).catch(() => DEFAULT_DAIRY_TIMEZONE);
            const entryDate = formatDateInTimeZone(occurredIso, dairyTz);
            const tenantDb = await tenantDbManager.getStrictTenantDb(params.organizationId);
            let tenantActorId = null;
            if (params.actorUserId && UUID_RE.test(params.actorUserId)) {
                const actorRes = await tenantDb
                    .query(`SELECT id FROM users WHERE id = $1 LIMIT 1;`, [params.actorUserId])
                    .catch(() => ({ rows: [] }));
                tenantActorId = actorRes.rows.length > 0 ? String(actorRes.rows[0].id) : null;
            }
            const preExisting = await tenantDb.query(`SELECT id FROM dairy_cash_bank_entries
         WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`, [params.organizationId, params.idempotencyKey]);
            let entryId = preExisting.rows[0]?.id ? String(preExisting.rows[0].id) : null;
            let newlyCreated = false;
            if (!entryId) {
                const insRes = await tenantDb.query(`INSERT INTO dairy_cash_bank_entries (
             organization_id, center_id, entry_date, entry_type, payment_channel, direction,
             amount, reference_entity, reference_id, payment_reference, counterparty_name,
             description, idempotency_key, actor_id, occurred_at
           ) VALUES (
             $1, NULL, $2::date, $3, 'CASH', 'OUTFLOW',
             $4, 'BUYER_ORDER', $5, $6, $7,
             $8, $9, $10, $11::timestamptz
           )
           ON CONFLICT (organization_id, idempotency_key) DO NOTHING
           RETURNING id;`, [
                    params.organizationId,
                    entryDate,
                    params.entryType,
                    cleanAmount,
                    params.orderId,
                    params.orderNumber,
                    params.buyerName || null,
                    `Buyer order COD reversal (${params.orderNumber}): ${params.reason}`.slice(0, 500),
                    params.idempotencyKey,
                    tenantActorId,
                    occurredIso,
                ]);
                entryId = insRes.rows[0]?.id ? String(insRes.rows[0].id) : null;
                newlyCreated = Boolean(entryId);
                if (!entryId) {
                    const existingRes = await tenantDb.query(`SELECT id FROM dairy_cash_bank_entries
             WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`, [params.organizationId, params.idempotencyKey]);
                    entryId = existingRes.rows[0]?.id ? String(existingRes.rows[0].id) : null;
                }
            }
            if (newlyCreated) {
                await tenantDb
                    .query(`INSERT INTO audit_logs (organization_id, user_id, action, entity_type, entity_id, new_values)
             VALUES ($1, $2, 'BUYER_ORDER_COD_REVERSED', 'BUYER_ORDER', $3, $4::jsonb);`, [
                    params.organizationId,
                    tenantActorId,
                    params.orderId,
                    JSON.stringify({
                        orderNumber: params.orderNumber,
                        cashBookEntryId: entryId,
                        amount: cleanAmount,
                        entryDate,
                        entryType: params.entryType,
                        reason: params.reason,
                        idempotencyKey: params.idempotencyKey,
                    }),
                ])
                    .catch(() => { });
            }
            await db
                .query(`INSERT INTO buyer_notification_outbox (
             dedupe_key, recipient_type, recipient_org_id, event_type,
             title, message, payload_json, delivery_status
           ) VALUES ($1, 'DAIRY_ADMIN', $2, 'COD_CASHBOOK_REVERSAL_SYNC', $3, $4, $5::jsonb, 'SYNCED')
           ON CONFLICT (dedupe_key) DO UPDATE SET delivery_status = 'SYNCED';`, [
                dedupeKey,
                params.organizationId,
                `COD reversal synced: ${params.orderNumber}`,
                `Reversal of ₹${cleanAmount.toFixed(2)} mirrored to Dairy Cash & Bank Book.`,
                JSON.stringify({ ...params, cashBookEntryId: entryId, occurredAt: occurredIso }),
            ])
                .catch(() => { });
            return { mirrored: true, cashBookEntryId: entryId };
        }
        catch (err) {
            await db
                .query(`INSERT INTO buyer_notification_outbox (
             dedupe_key, recipient_type, recipient_org_id, event_type,
             title, message, payload_json, delivery_status
           ) VALUES ($1, 'DAIRY_ADMIN', $2, 'COD_CASHBOOK_REVERSAL_SYNC', $3, $4, $5::jsonb, 'PENDING')
           ON CONFLICT (dedupe_key) DO UPDATE SET delivery_status = 'PENDING', payload_json = EXCLUDED.payload_json;`, [
                dedupeKey,
                params.organizationId,
                `COD reversal mirror pending: ${params.orderNumber}`,
                `Reversal of ₹${cleanAmount.toFixed(2)} awaiting Cash Book sync retry.`,
                JSON.stringify({ ...params, occurredAt: occurredIso, lastError: String(err?.message || '').slice(0, 240) }),
            ])
                .catch(() => { });
            return { mirrored: false, cashBookEntryId: null };
        }
    }
    /**
     * Replays any PENDING cross-DB COD Cash Book sync outbox records idempotently.
     */
    async reconcilePendingCodCashBookMirrors() {
        const res = await db.query(`SELECT payload_json, event_type
       FROM buyer_notification_outbox
       WHERE event_type IN ('COD_CASHBOOK_SYNC', 'COD_CASHBOOK_REVERSAL_SYNC')
         AND delivery_status = 'PENDING'
       ORDER BY created_at ASC
       LIMIT 50;`);
        let synced = 0;
        for (const row of res.rows) {
            const p = parseJsonObject(row.payload_json);
            if (row.event_type === 'COD_CASHBOOK_SYNC' && p.orderId && p.organizationId) {
                const out = await this.mirrorDairyOrderCodToTenantCashBook({
                    orderId: String(p.orderId),
                    orderNumber: String(p.orderNumber || ''),
                    organizationId: String(p.organizationId),
                    amount: Number(p.amount || 0),
                    buyerName: p.buyerName ? String(p.buyerName) : null,
                    actorUserId: p.actorUserId ? String(p.actorUserId) : null,
                    occurredAt: p.occurredAt ? String(p.occurredAt) : new Date().toISOString(),
                });
                if (out.mirrored)
                    synced += 1;
            }
            else if (row.event_type === 'COD_CASHBOOK_REVERSAL_SYNC' && p.orderId && p.organizationId && p.idempotencyKey) {
                const out = await this.mirrorDairyOrderCodReversalToTenantCashBook({
                    orderId: String(p.orderId),
                    orderNumber: String(p.orderNumber || ''),
                    organizationId: String(p.organizationId),
                    amount: Number(p.amount || 0),
                    buyerName: p.buyerName ? String(p.buyerName) : null,
                    reason: String(p.reason || 'COD reversal'),
                    actorUserId: p.actorUserId ? String(p.actorUserId) : null,
                    entryType: p.entryType === 'BUYER_ORDER_REFUND' ? 'BUYER_ORDER_REFUND' : 'BUYER_ORDER_COD_REVERSAL',
                    idempotencyKey: String(p.idempotencyKey),
                });
                if (out.mirrored)
                    synced += 1;
            }
        }
        return { attempted: res.rows.length, synced };
    }
    async confirmCodCollection(params) {
        const res = await db.query(`SELECT * FROM buyer_seller_orders WHERE id = $1 LIMIT 1;`, [params.orderId]);
        if (res.rows.length === 0)
            throw new NotFoundError('Order not found.', 'ORDER_NOT_FOUND');
        const order = res.rows[0];
        if (order.seller_type !== params.sellerScope)
            throw new NotFoundError('Order not found.', 'ORDER_NOT_FOUND');
        if (params.sellerScope === 'DAIRY' && String(order.organization_id || '') !== String(params.organizationId || '')) {
            throw new NotFoundError('Dairy order not found.', 'ORDER_NOT_FOUND');
        }
        if (order.payment_method !== 'COD') {
            throw new BadRequestError('Order payment method is not COD.', 'NOT_COD_ORDER');
        }
        if (order.payment_status === 'COD_COLLECTED') {
            // Idempotent retry heals any pending cross-DB Cash Book mirror without duplicating entries (DA-BUG-015)
            if (params.sellerScope === 'DAIRY' && order.organization_id) {
                await this.mirrorDairyOrderCodToTenantCashBook({
                    orderId: order.id,
                    orderNumber: order.order_number,
                    organizationId: String(order.organization_id),
                    amount: roundHalfUp(Number(order.total_amount), 2),
                    buyerName: order.buyer_name_snapshot || null,
                    actorUserId: params.actorUserId || null,
                    occurredAt: order.cod_collected_at || new Date(),
                });
            }
            return this.hydrateSellerOrder(order);
        }
        const upd = await db.query(`UPDATE buyer_seller_orders
       SET payment_status = 'COD_COLLECTED', cod_collected_at = NOW(), cod_collected_by = $1, updated_at = NOW()
       WHERE id = $2
       RETURNING *;`, [params.actorUserId || null, params.orderId]);
        const updatedOrder = upd.rows[0];
        await db.query(`UPDATE buyer_payment_allocations SET allocation_status = 'PAID', updated_at = NOW() WHERE seller_order_id = $1;`, [params.orderId]);
        let mirrorOutcome = null;
        if (params.sellerScope === 'DAIRY' && updatedOrder.organization_id) {
            mirrorOutcome = await this.mirrorDairyOrderCodToTenantCashBook({
                orderId: updatedOrder.id,
                orderNumber: updatedOrder.order_number,
                organizationId: String(updatedOrder.organization_id),
                amount: roundHalfUp(Number(updatedOrder.total_amount), 2),
                buyerName: updatedOrder.buyer_name_snapshot || null,
                actorUserId: params.actorUserId || null,
                occurredAt: updatedOrder.cod_collected_at || new Date(),
            });
        }
        await db.query(`INSERT INTO buyer_order_status_history (
         seller_order_id, previous_status, new_status, actor_type, actor_role, actor_user_id, reason, metadata
       ) VALUES ($1, $2, $2, 'STAFF', $3, $4, 'COD payment collection confirmed', $5::jsonb);`, [
            params.orderId,
            order.order_status,
            params.actorRole,
            params.actorUserId || null,
            JSON.stringify(mirrorOutcome
                ? {
                    cashBookMirrored: mirrorOutcome.mirrored,
                    cashBookSyncStatus: mirrorOutcome.syncStatus,
                    cashBookEntryId: mirrorOutcome.cashBookEntryId,
                }
                : {}),
        ]);
        return this.hydrateSellerOrder(updatedOrder);
    }
    async releaseExpiredReservationsOnce() {
        // Candidate discovery ONLY — never authoritative! Every candidate is locked and
        // re-verified inside its own atomic control-plane transaction below (R1 + R4 fix).
        const res = await db.query(`SELECT DISTINCT seller_order_id
       FROM buyer_inventory_reservations
       WHERE status = 'RESERVED' AND expires_at IS NOT NULL AND expires_at <= NOW();`);
        let expiredOrders = 0;
        let skippedOrders = 0;
        let compensatedCount = 0;
        let pendingCompensationCount = 0;
        for (const row of res.rows) {
            const sellerOrderId = String(row.seller_order_id);
            const metaRes = await db.query(`SELECT checkout_id FROM buyer_seller_orders WHERE id = $1 LIMIT 1;`, [sellerOrderId]);
            if (metaRes.rows.length === 0) {
                skippedOrders += 1;
                continue;
            }
            const checkoutId = String(metaRes.rows[0].checkout_id);
            const txOutcome = await db.withTransaction(async (client) => {
                // Canonical lock order matching BuyerPaymentService & transitionOrderStatus:
                // buyer_checkouts -> buyer_payment_transactions -> buyer_seller_orders -> buyer_inventory_reservations
                const chkRes = await client.query(`SELECT * FROM buyer_checkouts WHERE id = $1 LIMIT 1 FOR UPDATE;`, [checkoutId]);
                if (chkRes.rows.length === 0) {
                    return { expired: false, centralRestoredCount: 0, pendingTenantJobIds: [] };
                }
                const checkout = chkRes.rows[0];
                const payTxRes = await client.query(`SELECT * FROM buyer_payment_transactions WHERE checkout_id = $1 ORDER BY id ASC FOR UPDATE;`, [checkoutId]);
                const ordRes = await client.query(`SELECT * FROM buyer_seller_orders WHERE checkout_id = $1 ORDER BY id ASC FOR UPDATE;`, [checkoutId]);
                const targetOrder = ordRes.rows.find((o) => String(o.id) === sellerOrderId);
                if (!targetOrder) {
                    return { expired: false, centralRestoredCount: 0, pendingTenantJobIds: [] };
                }
                // Strict re-check under lock: NEVER release a PAID/PLACED order or a COMMITTED reservation!
                const rel = await this.claimAndStageOrderReservationReleasesTx(client, {
                    sellerOrderId,
                    lockedCheckout: checkout,
                    lockedPaymentTxs: payTxRes.rows,
                    lockedOrder: targetOrder,
                    reason: 'Reservation expired prior to payment',
                    allowedStatuses: ['RESERVED'],
                    requireExpired: true,
                    requireUnpaidPendingOrder: true,
                });
                if (rel.claimedCount === 0) {
                    return { expired: false, centralRestoredCount: 0, pendingTenantJobIds: [] };
                }
                const upd = await client.query(`UPDATE buyer_seller_orders
           SET order_status = 'CANCELLED',
               cancellation_reason = 'Payment reservation expired',
               updated_at = NOW()
           WHERE id = $1 AND order_status = 'PENDING_PAYMENT' AND payment_status <> 'PAID'
           RETURNING id, checkout_id;`, [sellerOrderId]);
                if (upd.rows.length > 0) {
                    await client.query(`INSERT INTO buyer_order_status_history (
               seller_order_id, previous_status, new_status, actor_type, actor_role, actor_user_id, reason
             ) VALUES ($1, 'PENDING_PAYMENT', 'CANCELLED', 'SYSTEM', 'SCHEDULER', NULL, 'Payment reservation expired');`, [sellerOrderId]);
                    const nextStatuses = ordRes.rows.map((r) => String(r.id) === sellerOrderId ? 'CANCELLED' : String(r.order_status));
                    const nextCheckoutStatus = this.computeCheckoutStatusFromOrders(nextStatuses, 'PENDING_PAYMENT');
                    await client.query(`UPDATE buyer_checkouts SET checkout_status = $1, updated_at = NOW() WHERE id = $2 AND payment_status <> 'PAID';`, [nextCheckoutStatus, checkoutId]);
                }
                return {
                    expired: true,
                    centralRestoredCount: rel.centralRestoredCount,
                    pendingTenantJobIds: rel.pendingTenantJobIds,
                };
            });
            if (!txOutcome.expired) {
                skippedOrders += 1;
                continue;
            }
            expiredOrders += 1;
            compensatedCount += txOutcome.centralRestoredCount;
            // Execute staged cross-DB DAIRY_STORE compensations strictly after control-plane commit
            for (const jobId of txOutcome.pendingTenantJobIds) {
                const exec = await buyerStockCompensationService.executeCompensationJob(jobId, {
                    ignoreBackoff: true,
                });
                if (exec.status === 'COMPLETED') {
                    compensatedCount += 1;
                }
                else {
                    pendingCompensationCount += 1;
                }
            }
        }
        return { expiredOrders, skippedOrders, compensatedCount, pendingCompensationCount };
    }
}
export const buyerOrderService = new BuyerOrderService();
//# sourceMappingURL=BuyerOrderService.js.map