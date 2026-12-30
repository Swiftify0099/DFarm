import crypto from 'node:crypto';
import {
  BUYER_SUBSCRIPTION_FREQUENCIES,
  roundHalfUp,
  type BuyerSubscriptionFrequency,
} from '@dfarm/shared-types';
import { db } from '../../infrastructure/database/PostgresPool.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../shared/errors/app-error.js';
import { buyerCatalogService } from './BuyerCatalogService.js';
import { buyerDeliveryPolicyService } from './BuyerDeliveryPolicyService.js';
import { buyerOrderService } from './BuyerOrderService.js';
import { buyerNotificationService } from './BuyerNotificationService.js';
import type { BuyerAddressScope } from './BuyerAddressService.js';

const FREQ_SET = new Set<string>(BUYER_SUBSCRIPTION_FREQUENCIES);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function addDaysIso(dateIso: string, days: number): string {
  const dt = new Date(`${dateIso}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function nextDateForFrequency(currentIso: string, freq: BuyerSubscriptionFrequency): string {
  if (freq === 'DAILY') return addDaysIso(currentIso, 1);
  if (freq === 'ALTERNATE_DAYS') return addDaysIso(currentIso, 2);
  return addDaysIso(currentIso, 7);
}

function parseArray<T>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  if (typeof raw === 'string') {
    try {
      const p = JSON.parse(raw);
      return Array.isArray(p) ? (p as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function toIsoDate(val: unknown): string {
  if (!val) return '';
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  return String(val).slice(0, 10);
}

export class BuyerSubscriptionService {
  private mapRow(row: any, executions: any[] = []) {
    return {
      id: row.id,
      subscriptionRef: row.subscription_ref,
      sellerType: row.seller_type,
      organizationId: row.organization_id ?? null,
      sellerName: row.seller_name,
      sourceType: row.source_type,
      productId: row.source_product_id,
      sku: row.sku,
      productName: row.product_name,
      unit: row.unit,
      quantity: roundHalfUp(Number(row.quantity), 3),
      frequency: row.frequency,
      deliverySlotCode: row.delivery_slot_code ?? null,
      deliverySlotLabel: row.delivery_slot_label ?? null,
      addressId: row.address_id,
      paymentMethod: row.payment_method,
      status: row.status,
      startDate: toIsoDate(row.start_date),
      nextRunDate: toIsoDate(row.next_run_date),
      skippedDates: parseArray<string>(row.skipped_dates),
      createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
      executions: executions.map((e: any) => ({
        id: e.id,
        scheduledDate: toIsoDate(e.scheduled_date),
        executionStatus: e.execution_status,
        sellerOrderId: e.seller_order_id ?? null,
        failureReason: e.failure_reason ?? null,
        executedAt: e.executed_at ? new Date(e.executed_at).toISOString() : null,
      })),
    };
  }

  public async createSubscription(
    scope: BuyerAddressScope,
    params: {
      sourceType: 'DAIRY_MILK' | 'DAIRY_STORE' | 'DFARM_STORE';
      productId: string;
      quantity: number;
      frequency: string;
      addressId: string;
      startDate: string;
      deliverySlotCode?: string | null;
      paymentMethod?: 'COD';
    }
  ) {
    const freq = String(params.frequency || '').toUpperCase() as BuyerSubscriptionFrequency;
    if (!FREQ_SET.has(freq)) throw new BadRequestError('Invalid subscription frequency.', 'INVALID_FREQUENCY');
    const qty = roundHalfUp(Number(params.quantity), 3);
    if (!Number.isFinite(qty) || qty <= 0) throw new BadRequestError('Quantity must be positive.', 'INVALID_QUANTITY');
    if (!DATE_RE.test(String(params.startDate || ''))) throw new BadRequestError('startDate must be YYYY-MM-DD.', 'INVALID_DATE');
    if (!UUID_RE.test(String(params.addressId || ''))) throw new BadRequestError('Invalid addressId.', 'INVALID_UUID');

    const addrRes = await db.query(
      `SELECT * FROM buyer_delivery_addresses
       WHERE id = $1 AND global_customer_id = $2 AND buyer_membership_id = $3 AND organization_id = $4 AND deleted_at IS NULL
       LIMIT 1;`,
      [params.addressId, scope.globalCustomerId, scope.buyerMembershipId, scope.organizationId]
    );
    if (addrRes.rows.length === 0) throw new NotFoundError('Delivery address not found.', 'ADDRESS_NOT_FOUND');

    const product = await buyerCatalogService.getProductDetail({
      organizationId: scope.organizationId,
      ownershipType: params.sourceType,
      productId: params.productId,
    });
    if (!product.isAvailable) {
      throw new BadRequestError('Product is currently unavailable for subscription.', 'PRODUCT_UNAVAILABLE');
    }

    const sellerType = params.sourceType === 'DFARM_STORE' ? 'DFARM_STORE' : 'DAIRY';
    const sellerOrgId = sellerType === 'DFARM_STORE' ? null : scope.organizationId;
    const policy = await buyerDeliveryPolicyService.getPolicy(sellerType, sellerOrgId, product.sellerName);
    if (!policy.subscriptionsEnabled) {
      throw new BadRequestError(`${product.sellerName} does not have subscriptions enabled.`, 'SUBSCRIPTIONS_DISABLED');
    }
    if (!buyerDeliveryPolicyService.isPinServiceable(policy, addrRes.rows[0].pin_code)) {
      throw new BadRequestError(
        `${product.sellerName} does not deliver to PIN code ${addrRes.rows[0].pin_code}.`,
        'DELIVERY_NOT_COVERED'
      );
    }
    // Never fake recurring card/auto-debit mandates; only per-delivery COD is permitted without gateway mandate support.
    if (!policy.codEnabled) {
      throw new BadRequestError(
        'Recurring online mandates are not configured and COD is not enabled for this seller.',
        'SUBSCRIPTION_PAYMENT_UNAVAILABLE'
      );
    }

    const activeSlots = policy.slots.filter((s) => s.isActive);
    const matchedSlot = params.deliverySlotCode
      ? activeSlots.find((s) => s.code === params.deliverySlotCode?.toUpperCase())
      : activeSlots[0] || null;

    const subRef = `SUB-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const ins = await db.query(
      `INSERT INTO buyer_subscriptions (
         subscription_ref, global_customer_id, buyer_membership_id, seller_type,
         organization_id, seller_name, source_type, source_product_id, sku,
         product_name, unit, quantity, frequency, delivery_slot_code,
         delivery_slot_label, address_id, payment_method, status, start_date, next_run_date
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'COD','ACTIVE',$17,$17)
       RETURNING *;`,
      [
        subRef,
        scope.globalCustomerId,
        scope.buyerMembershipId,
        sellerType,
        sellerOrgId,
        product.sellerName,
        params.sourceType,
        product.id,
        product.sku,
        product.name,
        product.unit,
        qty,
        freq,
        matchedSlot?.code || null,
        matchedSlot?.label || null,
        params.addressId,
        params.startDate,
      ]
    );

    await buyerNotificationService.emit({
      dedupeKey: `sub-created:${ins.rows[0].id}`,
      recipientType: 'BUYER',
      recipientBuyerMembershipId: scope.buyerMembershipId,
      eventType: 'SUBSCRIPTION_CREATED',
      title: `Subscription Active (${subRef})`,
      message: `${product.name} (${freq.replace(/_/g, ' ')}) starting ${params.startDate}. Payment: COD per delivery.`,
    });

    return this.mapRow(ins.rows[0], []);
  }

  public async listForBuyer(scope: BuyerAddressScope) {
    const res = await db.query(
      `SELECT * FROM buyer_subscriptions
       WHERE global_customer_id = $1 AND buyer_membership_id = $2
       ORDER BY created_at DESC;`,
      [scope.globalCustomerId, scope.buyerMembershipId]
    );
    const results = [];
    for (const row of res.rows) {
      const execs = await db.query(
        `SELECT * FROM buyer_subscription_executions WHERE subscription_id = $1 ORDER BY scheduled_date DESC LIMIT 30;`,
        [row.id]
      );
      results.push(this.mapRow(row, execs.rows));
    }
    return results;
  }

  private async getOwned(scope: BuyerAddressScope, id: string) {
    if (!UUID_RE.test(id)) throw new BadRequestError('Invalid subscription ID.', 'INVALID_UUID');
    const res = await db.query(
      `SELECT * FROM buyer_subscriptions
       WHERE id = $1 AND global_customer_id = $2 AND buyer_membership_id = $3
       LIMIT 1;`,
      [id, scope.globalCustomerId, scope.buyerMembershipId]
    );
    if (res.rows.length === 0) throw new NotFoundError('Subscription not found.', 'SUBSCRIPTION_NOT_FOUND');
    return res.rows[0];
  }

  public async updateStatus(scope: BuyerAddressScope, id: string, status: 'ACTIVE' | 'PAUSED' | 'CANCELLED') {
    const cur = await this.getOwned(scope, id);
    if (cur.status === 'CANCELLED') {
      throw new ConflictError('Cancelled subscriptions cannot be modified.', 'SUBSCRIPTION_CANCELLED');
    }
    const upd = await db.query(
      `UPDATE buyer_subscriptions SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *;`,
      [status, id]
    );
    await buyerNotificationService.emit({
      dedupeKey: `sub-status:${id}:${status}:${Date.now()}`,
      recipientType: 'BUYER',
      recipientBuyerMembershipId: scope.buyerMembershipId,
      eventType: status === 'PAUSED' ? 'SUBSCRIPTION_PAUSED' : status === 'ACTIVE' ? 'SUBSCRIPTION_RESUMED' : 'SUBSCRIPTION_CANCELLED',
      title: `Subscription ${status === 'ACTIVE' ? 'Resumed' : status}`,
      message: `${cur.product_name} (${cur.subscription_ref}) is now ${status}.`,
    });
    return this.mapRow(upd.rows[0], []);
  }

  public async skipDate(scope: BuyerAddressScope, id: string, isoDate: string) {
    if (!DATE_RE.test(isoDate)) throw new BadRequestError('Date must be YYYY-MM-DD.', 'INVALID_DATE');
    const cur = await this.getOwned(scope, id);
    if (cur.status === 'CANCELLED') throw new ConflictError('Subscription is cancelled.', 'SUBSCRIPTION_CANCELLED');
    const dates = Array.from(new Set([...parseArray<string>(cur.skipped_dates), isoDate])).sort();
    const upd = await db.query(
      `UPDATE buyer_subscriptions SET skipped_dates = $1::jsonb, updated_at = NOW() WHERE id = $2 RETURNING *;`,
      [JSON.stringify(dates), id]
    );
    return this.mapRow(upd.rows[0], []);
  }

  /**
   * Idempotent scheduled runner compatible with cron/external triggers & serverless runtimes.
   * Safe against duplicate/concurrent runs via UNIQUE (subscription_id, scheduled_date).
   */
  public async runDueSubscriptionsOnce(targetDateIso?: string): Promise<{
    processed: number;
    ordersCreated: number;
    skipped: number;
    failed: number;
  }> {
    const runDate = targetDateIso || new Date().toISOString().slice(0, 10);
    const dueRes = await db.query(
      `SELECT * FROM buyer_subscriptions WHERE status = 'ACTIVE' AND next_run_date <= $1;`,
      [runDate]
    );

    let ordersCreated = 0;
    let skipped = 0;
    let failed = 0;

    for (const sub of dueRes.rows) {
      const schedDate = toIsoDate(sub.next_run_date);
      const already = await db.query(
        `SELECT id FROM buyer_subscription_executions WHERE subscription_id = $1 AND scheduled_date = $2 LIMIT 1;`,
        [sub.id, schedDate]
      );
      if (already.rows.length > 0) continue;

      const skippedDates = parseArray<string>(sub.skipped_dates);
      const nextDate = nextDateForFrequency(schedDate, sub.frequency as BuyerSubscriptionFrequency);

      if (skippedDates.includes(schedDate)) {
        await db.query(
          `INSERT INTO buyer_subscription_executions (subscription_id, scheduled_date, execution_status)
           VALUES ($1, $2, 'SKIPPED') ON CONFLICT (subscription_id, scheduled_date) DO NOTHING;`,
          [sub.id, schedDate]
        );
        await db.query(
          `UPDATE buyer_subscriptions SET next_run_date = $1, updated_at = NOW() WHERE id = $2;`,
          [nextDate, sub.id]
        );
        skipped++;
        continue;
      }

      try {
        // Resolve the Buyer's membership orgId for checkout scope
        const memRes = await db.query(`SELECT organization_id FROM customer_buyer_memberships WHERE id = $1 LIMIT 1;`, [
          sub.buyer_membership_id,
        ]);
        const orgId = memRes.rows[0]?.organization_id || sub.organization_id;
        const created = await buyerOrderService.placeCheckout(
          {
            globalCustomerId: sub.global_customer_id,
            buyerMembershipId: sub.buyer_membership_id,
            organizationId: orgId,
          },
          {
            idempotencyKey: `sub:${sub.id}:${schedDate}`,
            addressId: sub.address_id,
            items: [
              {
                ownershipType: sub.source_type,
                productId: sub.source_product_id,
                quantity: Number(sub.quantity),
              },
            ],
            paymentMethod: 'COD',
            selectedSlots: sub.delivery_slot_code
              ? { [sub.seller_type]: sub.delivery_slot_code }
              : undefined,
            confirmPriceChanges: true,
            subscriptionId: sub.id,
          }
        );

        const orderId = created.sellerOrders?.[0]?.id || null;
        await db.query(
          `INSERT INTO buyer_subscription_executions (subscription_id, scheduled_date, execution_status, seller_order_id)
           VALUES ($1, $2, 'ORDER_CREATED', $3) ON CONFLICT (subscription_id, scheduled_date) DO NOTHING;`,
          [sub.id, schedDate, orderId]
        );
        await db.query(
          `UPDATE buyer_subscriptions SET next_run_date = $1, updated_at = NOW() WHERE id = $2;`,
          [nextDate, sub.id]
        );
        ordersCreated++;
      } catch (err: any) {
        await db.query(
          `INSERT INTO buyer_subscription_executions (subscription_id, scheduled_date, execution_status, failure_reason)
           VALUES ($1, $2, 'FAILED', $3) ON CONFLICT (subscription_id, scheduled_date) DO NOTHING;`,
          [sub.id, schedDate, String(err?.message || 'Execution failed').slice(0, 250)]
        );
        await db.query(
          `UPDATE buyer_subscriptions SET next_run_date = $1, updated_at = NOW() WHERE id = $2;`,
          [nextDate, sub.id]
        );
        failed++;
      }
    }

    return { processed: dueRes.rows.length, ordersCreated, skipped, failed };
  }
}

export const buyerSubscriptionService = new BuyerSubscriptionService();
