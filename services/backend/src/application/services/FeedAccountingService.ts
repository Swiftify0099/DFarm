import crypto from 'node:crypto';
import { buildBoundedIdempotencyKey } from '../../shared/utils/idempotency.js';

export interface TxQueryClient {
  query: (sql: string, params?: any[]) => Promise<{ rows: any[] }>;
}

export function round2(value: number): number {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

export function round4(value: number): number {
  return Math.round((Number(value || 0) + Number.EPSILON) * 10000) / 10000;
}

export function normalizePaymentChannel(mode: string): 'CASH' | 'ONLINE' | 'BANK' {
  const upper = String(mode || 'CASH').trim().toUpperCase();
  if (upper === 'ONLINE' || upper === 'UPI') return 'ONLINE';
  if (upper === 'BANK' || upper === 'BANK_TRANSFER' || upper === 'CHEQUE' || upper === 'NEFT' || upper === 'RTGS') {
    return 'BANK';
  }
  return 'CASH';
}

export function normalizeSupplierPaymentMode(mode: string): 'CASH' | 'ONLINE' | 'BANK_TRANSFER' | 'UPI' | 'CHEQUE' {
  const upper = String(mode || 'CASH').trim().toUpperCase();
  if (upper === 'ONLINE' || upper === 'UPI' || upper === 'BANK_TRANSFER' || upper === 'CHEQUE' || upper === 'CASH') {
    return upper;
  }
  if (upper === 'BANK') return 'BANK_TRANSFER';
  return 'CASH';
}

export async function postFeedCashLedgerEntry(
  tx: TxQueryClient,
  params: {
    id?: string;
    organizationId: string;
    centerId?: string | null;
    entryType:
      | 'CASH_SALE_RECEIPT'
      | 'ONLINE_SALE_RECEIPT'
      | 'CUSTOMER_FEED_REPAYMENT'
      | 'SUPPLIER_PURCHASE_PAYMENT'
      | 'SUPPLIER_PAYMENT'
      | 'CUSTOMER_CASH_REFUND'
      | 'OPENING_FLOAT'
      | 'EXPENSE'
      | 'BANK_DEPOSIT'
      | 'REVERSAL';
    paymentChannel: 'CASH' | 'ONLINE' | 'BANK';
    direction: 'INFLOW' | 'OUTFLOW';
    amount: number;
    referenceEntity: string;
    referenceId?: string | null;
    customerId?: string | null;
    supplierId?: string | null;
    paymentReference?: string | null;
    description: string;
    idempotencyKey: string;
    actorId: string;
  }
): Promise<{ id: string; runningBalance: number }> {
  const amount = round2(params.amount);
  const idempKey = buildBoundedIdempotencyKey(params.idempotencyKey, 'FEED-CASH');

  const existingRes = await tx.query(
    `SELECT id, running_balance FROM feed_cash_bank_ledger
     WHERE organization_id = $1 AND idempotency_key = $2
     LIMIT 1;`,
    [params.organizationId, idempKey]
  );
  if (existingRes.rows.length > 0) {
    return {
      id: existingRes.rows[0].id,
      runningBalance: Number(existingRes.rows[0].running_balance || 0),
    };
  }

  const latestRes = await tx.query(
    `SELECT running_balance
     FROM feed_cash_bank_ledger
     WHERE organization_id = $1
     ORDER BY occurred_at DESC, created_at DESC
     LIMIT 1;`,
    [params.organizationId]
  );
  const prevBalance = Number(latestRes.rows[0]?.running_balance || 0);
  const nextBalance =
    params.direction === 'INFLOW' ? round2(prevBalance + amount) : round2(prevBalance - amount);
  const id = params.id || crypto.randomUUID();

  await tx.query(
    `INSERT INTO feed_cash_bank_ledger (
       id, organization_id, center_id, entry_type, payment_channel,
       direction, amount, running_balance, reference_entity, reference_id,
       customer_id, supplier_id, payment_reference, description, idempotency_key, actor_id
     ) VALUES (
       $1, $2, $3, $4, $5,
       $6, $7, $8, $9, $10,
       $11, $12, $13, $14, $15, $16
     );`,
    [
      id,
      params.organizationId,
      params.centerId || null,
      params.entryType,
      params.paymentChannel,
      params.direction,
      amount,
      nextBalance,
      params.referenceEntity,
      params.referenceId || null,
      params.customerId || null,
      params.supplierId || null,
      params.paymentReference || null,
      params.description,
      idempKey,
      params.actorId,
    ]
  );

  return { id, runningBalance: nextBalance };
}

/**
 * Recomputes organization-wide Weighted Average Cost (WAC) immediately BEFORE inserting/adding new inward stock,
 * updating feed_products.weighted_avg_cost and feed_products.cost_basis_known = TRUE.
 */
export async function updateProductWacOnReceipt(
  tx: TxQueryClient,
  params: {
    organizationId: string;
    productId: string;
    incomingQty: number;
    incomingUnitCost: number;
  }
): Promise<{ previousStock: number; previousWac: number; newWac: number }> {
  const prodRes = await tx.query(
    `SELECT id, weighted_avg_cost, default_purchase_price, COALESCE(cost_basis_known, TRUE) AS cost_basis_known
     FROM feed_products
     WHERE id = $1 AND organization_id = $2
     FOR UPDATE;`,
    [params.productId, params.organizationId]
  );
  if (prodRes.rows.length === 0) {
    throw Object.assign(new Error('Feed product not found in this dairy.'), { statusCode: 404 });
  }
  const prod = prodRes.rows[0];
  const prevCostKnown = Boolean(prod.cost_basis_known);
  const prevWacRaw = Number(prod.weighted_avg_cost || 0);
  const prevFallback = Number(prod.default_purchase_price || 0);
  const prevWac = prevWacRaw > 0 ? prevWacRaw : prevFallback;

  const stockRes = await tx.query(
    `SELECT COALESCE(SUM(current_stock), 0) AS total_stock
     FROM center_product_inventory
     WHERE product_id = $1 AND organization_id = $2;`,
    [params.productId, params.organizationId]
  );
  const prevStock = Number(stockRes.rows[0]?.total_stock || 0);
  const inQty = Number(params.incomingQty || 0);
  const inCost = Math.max(0, Number(params.incomingUnitCost || 0));

  let newWac: number;
  if (prevCostKnown && prevStock > 0 && inQty > 0) {
    newWac = round4((prevStock * prevWac + inQty * inCost) / (prevStock + inQty));
  } else {
    newWac = round4(inCost);
  }

  await tx.query(
    `UPDATE feed_products
     SET weighted_avg_cost = $1,
         cost_basis_known = TRUE,
         default_purchase_price = $2,
         updated_at = NOW()
     WHERE id = $3 AND organization_id = $4;`,
    [newWac, round2(inCost), params.productId, params.organizationId]
  );

  return { previousStock: prevStock, previousWac: prevWac, newWac };
}

export async function computeFeedFinancialSummary(
  client: TxQueryClient,
  params: {
    organizationId: string;
    centerId?: string | null;
    centerIds?: string[];
    fromDate?: string | null;
    toDate?: string | null;
  }
) {
  const { organizationId, centerId, centerIds, fromDate, toDate } = params;

  // 1. Inventory Valuation at WAC Cost vs Retail
  const invParams: any[] = [organizationId];
  let invCenterClause = '';
  if (Array.isArray(centerIds) && centerIds.length > 0) {
    invParams.push(centerIds);
    invCenterClause = `AND cpi.center_id = ANY($${invParams.length})`;
  } else if (centerId) {
    invParams.push(centerId);
    invCenterClause = `AND cpi.center_id = $${invParams.length}`;
  }

  const invRes = await client.query(
    `SELECT
       fp.id,
       fp.selling_price,
       fp.weighted_avg_cost,
       fp.default_purchase_price,
       COALESCE(fp.cost_basis_known, TRUE) AS cost_basis_known,
       fp.minimum_stock_level,
       COALESCE(SUM(cpi.current_stock), 0) AS total_stock
     FROM feed_products fp
     LEFT JOIN center_product_inventory cpi
       ON cpi.product_id = fp.id
      AND cpi.organization_id = $1
      ${invCenterClause}
     WHERE fp.organization_id = $1
     GROUP BY fp.id, fp.selling_price, fp.weighted_avg_cost, fp.default_purchase_price, fp.cost_basis_known, fp.minimum_stock_level;`,
    invParams
  );

  let totalInventoryValueAtCost = 0;
  let totalInventoryRetailValue = 0;
  let totalStockUnits = 0;
  let lowStockProductsCount = 0;
  let unknownCostProductsCount = 0;

  for (const row of invRes.rows) {
    const qty = Number(row.total_stock || 0);
    const selling = Number(row.selling_price || 0);
    const costKnown = Boolean(row.cost_basis_known);
    const wac = Number(row.weighted_avg_cost || 0) > 0
      ? Number(row.weighted_avg_cost)
      : Number(row.default_purchase_price || 0);

    totalStockUnits += qty;
    totalInventoryRetailValue += qty * selling;
    if (!costKnown) {
      unknownCostProductsCount++;
    } else {
      totalInventoryValueAtCost += qty * wac;
    }
    if (qty <= Number(row.minimum_stock_level || 0)) {
      lowStockProductsCount++;
    }
  }

  // 2. Purchases / Procurement Totals (optionally filtered)
  const purParams: any[] = [organizationId];
  const purFilters: string[] = [];
  if (Array.isArray(centerIds) && centerIds.length > 0) {
    purParams.push(centerIds);
    purFilters.push(`center_id = ANY($${purParams.length})`);
  } else if (centerId) {
    purParams.push(centerId);
    purFilters.push(`center_id = $${purParams.length}`);
  }
  if (fromDate) {
    purParams.push(fromDate);
    purFilters.push(`purchase_date >= $${purParams.length}::date`);
  }
  if (toDate) {
    purParams.push(toDate);
    purFilters.push(`purchase_date <= $${purParams.length}::date`);
  }
  const purRes = await client.query(
    `SELECT
       COUNT(*) AS purchase_count,
       COALESCE(SUM(subtotal), 0) AS subtotal_amount,
       COALESCE(SUM(tax_amount), 0) AS tax_amount,
       COALESCE(SUM(COALESCE(discount_amount, 0)), 0) AS discount_amount,
       COALESCE(SUM(total_amount), 0) AS total_purchases,
       COALESCE(SUM(COALESCE(paid_amount, 0)), 0) AS paid_amount,
       COALESCE(SUM(COALESCE(payable_amount, 0)), 0) AS payable_amount
     FROM feed_purchases
     WHERE organization_id = $1
       AND status <> 'CANCELLED'
       ${purFilters.length > 0 ? `AND ${purFilters.join(' AND ')}` : ''};`,
    purParams
  );
  const pRow = purRes.rows[0] || {};

  // Total outstanding supplier payables across org
  const supPayRes = await client.query(
    `SELECT COALESCE(SUM(outstanding_balance), 0) AS supplier_outstanding
     FROM feed_suppliers
     WHERE organization_id = $1;`,
    [organizationId]
  );

  // 3. Sales, Channel Breakdown, COGS & Gross Profit
  const salesParams: any[] = [organizationId];
  const salesFilters: string[] = [];
  if (Array.isArray(centerIds) && centerIds.length > 0) {
    salesParams.push(centerIds);
    salesFilters.push(`center_id = ANY($${salesParams.length})`);
  } else if (centerId) {
    salesParams.push(centerId);
    salesFilters.push(`center_id = $${salesParams.length}`);
  }
  if (fromDate) {
    salesParams.push(fromDate);
    salesFilters.push(`created_at::date >= $${salesParams.length}::date`);
  }
  if (toDate) {
    salesParams.push(toDate);
    salesFilters.push(`created_at::date <= $${salesParams.length}::date`);
  }

  const salesRes = await client.query(
    `SELECT
       COUNT(*) AS sales_count,
       COALESCE(SUM(total_amount), 0) AS total_sales_revenue,
       COALESCE(SUM(CASE WHEN payment_mode = 'CASH' AND COALESCE(payment_channel, 'CASH') <> 'ONLINE' THEN total_amount ELSE 0 END), 0) AS cash_sales_revenue,
       COALESCE(SUM(CASE WHEN payment_mode = 'ONLINE' OR payment_channel = 'ONLINE' THEN total_amount ELSE 0 END), 0) AS online_sales_revenue,
       COALESCE(SUM(CASE WHEN payment_mode IN ('CREDIT', 'LEDGER_DEBIT') THEN total_amount ELSE 0 END), 0) AS ledger_debit_sales_revenue,
       COALESCE(SUM(COALESCE(total_cogs, 0)), 0) AS total_cogs,
       COALESCE(SUM(COALESCE(gross_profit, 0)), 0) AS gross_profit,
       COALESCE(SUM(CASE WHEN COALESCE(cost_basis_complete, TRUE) = FALSE THEN 1 ELSE 0 END), 0) AS incomplete_cost_count
     FROM feed_sales
     WHERE organization_id = $1
       AND status <> 'CANCELLED'
       ${salesFilters.length > 0 ? `AND ${salesFilters.join(' AND ')}` : ''};`,
    salesParams
  );
  const sRow = salesRes.rows[0] || {};

  // 4. Returns Reversal Summary
  const retParams: any[] = [organizationId];
  const retFilters: string[] = [];
  if (Array.isArray(centerIds) && centerIds.length > 0) {
    retParams.push(centerIds);
    retFilters.push(`center_id = ANY($${retParams.length})`);
  } else if (centerId) {
    retParams.push(centerId);
    retFilters.push(`center_id = $${retParams.length}`);
  }
  if (fromDate) {
    retParams.push(fromDate);
    retFilters.push(`returned_at::date >= $${retParams.length}::date`);
  }
  if (toDate) {
    retParams.push(toDate);
    retFilters.push(`returned_at::date <= $${retParams.length}::date`);
  }

  const retRes = await client.query(
    `SELECT
       COUNT(*) AS returns_count,
       COALESCE(SUM(credit_amount), 0) AS total_returns_amount,
       COALESCE(SUM(COALESCE(cogs_reversed, 0)), 0) AS total_cogs_reversed,
       COALESCE(SUM(CASE WHEN COALESCE(refund_mode, 'LEDGER_CREDIT') = 'LEDGER_CREDIT' THEN credit_amount ELSE 0 END), 0) AS ledger_returns_amount,
       COALESCE(SUM(CASE WHEN COALESCE(refund_mode, 'LEDGER_CREDIT') IN ('CASH_REFUND', 'ONLINE_REFUND') THEN credit_amount ELSE 0 END), 0) AS cash_returns_amount
     FROM feed_returns
     WHERE organization_id = $1
       ${retFilters.length > 0 ? `AND ${retFilters.join(' AND ')}` : ''};`,
    retParams
  );
  const rRow = retRes.rows[0] || {};

  // 5. Feed Cash/Bank Treasury Balance (Isolated from milk payouts)
  const cashParams: any[] = [organizationId];
  const cashFilters: string[] = [];
  if (centerId) {
    cashParams.push(centerId);
    cashFilters.push(`center_id = $${cashParams.length}`);
  }
  const cashRes = await client.query(
    `SELECT
       COALESCE(SUM(CASE WHEN direction = 'INFLOW' THEN amount ELSE 0 END), 0) AS total_inflow,
       COALESCE(SUM(CASE WHEN direction = 'OUTFLOW' THEN amount ELSE 0 END), 0) AS total_outflow,
       COALESCE(SUM(CASE WHEN payment_channel = 'CASH' AND direction = 'INFLOW' THEN amount WHEN payment_channel = 'CASH' AND direction = 'OUTFLOW' THEN -amount ELSE 0 END), 0) AS cash_in_hand_balance,
       COALESCE(SUM(CASE WHEN payment_channel IN ('ONLINE', 'BANK') AND direction = 'INFLOW' THEN amount WHEN payment_channel IN ('ONLINE', 'BANK') AND direction = 'OUTFLOW' THEN -amount ELSE 0 END), 0) AS online_bank_balance
     FROM feed_cash_bank_ledger
     WHERE organization_id = $1
       ${cashFilters.length > 0 ? `AND ${cashFilters.join(' AND ')}` : ''};`,
    cashParams
  );
  const cRow = cashRes.rows[0] || {};

  // 6. Customer Feed Receivables (Credit Feed Sales minus Direct Repayments minus Ledger Feed Returns minus Milk Bill Recoveries? Track net feed ledger exposure!)
  const custFeedRes = await client.query(
    `SELECT
       COALESCE(SUM(CASE WHEN lt.direction = 'DEBIT' AND lt.transaction_type = 'FEED_PURCHASE_DEBIT' THEN lt.amount ELSE 0 END), 0) AS ledger_feed_debits,
       COALESCE(SUM(CASE WHEN lt.direction = 'CREDIT' AND lt.transaction_type IN ('FEED_REPAYMENT_CREDIT', 'FEED_RETURN_CREDIT') THEN lt.amount ELSE 0 END), 0) AS ledger_feed_credits
     FROM ledger_transactions lt
     WHERE lt.organization_id = $1;`,
    [organizationId]
  );
  const cfRow = custFeedRes.rows[0] || {};

  const wasteParams: any[] = [organizationId];
  const wasteFilters: string[] = [`movement_type = 'DAMAGED_WRITE_OFF'`, `direction = 'OUT'`];
  if (Array.isArray(centerIds) && centerIds.length > 0) {
    wasteParams.push(centerIds);
    wasteFilters.push(`center_id = ANY($${wasteParams.length})`);
  } else if (centerId) {
    wasteParams.push(centerId);
    wasteFilters.push(`center_id = $${wasteParams.length}`);
  }
  if (fromDate) {
    wasteParams.push(fromDate);
    wasteFilters.push(`movement_timestamp::date >= $${wasteParams.length}::date`);
  }
  if (toDate) {
    wasteParams.push(toDate);
    wasteFilters.push(`movement_timestamp::date <= $${wasteParams.length}::date`);
  }
  const wasteRes = await client.query(
    `SELECT
       COALESCE(SUM(quantity), 0) AS wastage_units,
       COALESCE(SUM(quantity * COALESCE(unit_cost, 0)), 0) AS wastage_cost,
       COALESCE(SUM(CASE WHEN unit_cost IS NULL OR unit_cost <= 0 THEN 1 ELSE 0 END), 0) AS unknown_wastage_cost_count
     FROM stock_movements
     WHERE organization_id = $1
       AND ${wasteFilters.join(' AND ')};`,
    wasteParams
  );
  const wRow = wasteRes.rows[0] || {};
  const totalWastageUnits = Number(wRow.wastage_units || 0);
  const totalWastageCost = round2(Number(wRow.wastage_cost || 0));
  const unknownWastageCostCount = Number(wRow.unknown_wastage_cost_count || 0);

  const grossRevenue = Number(sRow.total_sales_revenue || 0);
  const returnsAmount = Number(rRow.total_returns_amount || 0);
  const netRevenue = round2(grossRevenue - returnsAmount);
  const netCogs = round2(Math.max(0, Number(sRow.total_cogs || 0) - Number(rRow.total_cogs_reversed || 0)));
  const grossProfit = round2(netRevenue - netCogs);
  const grossMarginPercent = netRevenue > 0 ? round2((grossProfit / netRevenue) * 100) : 0;

  return {
    totalProducts: invRes.rows.length,
    totalStockUnits: Number(totalStockUnits.toFixed(3)),
    lowStockProductsCount,
    unknownCostProductsCount,
    totalWastageUnits: Number(totalWastageUnits.toFixed(3)),
    totalWastageCost,
    unknownWastageCostCount,
    totalInventoryValueAtCost: round2(totalInventoryValueAtCost),
    totalInventoryRetailValue: round2(totalInventoryRetailValue),
    expectedProfitOnCurrentStock: round2(totalInventoryRetailValue - totalInventoryValueAtCost),

    purchaseCount: Number(pRow.purchase_count || 0),
    totalPurchasesAmount: round2(Number(pRow.total_purchases || 0)),
    totalPurchaseTax: round2(Number(pRow.tax_amount || 0)),
    totalPurchaseDiscount: round2(Number(pRow.discount_amount || 0)),
    totalSupplierPaid: round2(Number(pRow.paid_amount || 0)),
    supplierPayableOutstanding: round2(Number(supPayRes.rows[0]?.supplier_outstanding || 0)),

    salesCount: Number(sRow.sales_count || 0),
    grossSalesRevenue: round2(grossRevenue),
    totalReturnsAmount: round2(returnsAmount),
    netSalesRevenue: netRevenue,
    cashSalesRevenue: round2(Number(sRow.cash_sales_revenue || 0)),
    onlineSalesRevenue: round2(Number(sRow.online_sales_revenue || 0)),
    ledgerDebitSalesRevenue: round2(Number(sRow.ledger_debit_sales_revenue || 0)),

    totalCogs: netCogs,
    grossProfit,
    grossMarginPercent,
    costBasisComplete:
      Number(sRow.incomplete_cost_count || 0) === 0 &&
      unknownCostProductsCount === 0 &&
      unknownWastageCostCount === 0,

    feedCashInHandBalance: round2(Number(cRow.cash_in_hand_balance || 0)),
    feedOnlineBankBalance: round2(Number(cRow.online_bank_balance || 0)),
    feedTreasuryTotalInflow: round2(Number(cRow.total_inflow || 0)),
    feedTreasuryTotalOutflow: round2(Number(cRow.total_outflow || 0)),
    feedTreasuryNetBalance: round2(Number(cRow.total_inflow || 0) - Number(cRow.total_outflow || 0)),

    customerFeedReceivablesGross: round2(Number(cfRow.ledger_feed_debits || 0)),
    customerFeedCreditsDirect: round2(Number(cfRow.ledger_feed_credits || 0)),
    customerFeedOutstandingNet: round2(
      Math.max(0, Number(cfRow.ledger_feed_debits || 0) - Number(cfRow.ledger_feed_credits || 0))
    ),
  };
}
