import {
  roundHalfUp,
  type BuyerOrderSellerType,
  type DeliverySlotDTO,
  type SellerDeliveryPolicyDTO,
} from '@dfarm/shared-types';
import { db } from '../../infrastructure/database/PostgresPool.js';
import { BadRequestError } from '../../shared/errors/app-error.js';

const PIN_RE = /^[1-9]\d{5}$/;

function policyKeyFor(sellerType: BuyerOrderSellerType, organizationId: string | null): string {
  return sellerType === 'DFARM_STORE' ? 'DFARM_STORE' : `DAIRY:${organizationId}`;
}

function parseArray<T>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export class BuyerDeliveryPolicyService {
  /**
   * Reads authoritative seller delivery coverage, COD policy, tax/charge config, and slots.
   * Defaults FAIL-CLOSED (`deliveryEnabled: false`, empty PIN codes, zero invented fees/taxes).
   * Never reuses Dairy discovery radius as delivery eligibility.
   */
  public async getPolicy(
    sellerType: BuyerOrderSellerType,
    organizationId: string | null,
    sellerName: string
  ): Promise<SellerDeliveryPolicyDTO> {
    const key = policyKeyFor(sellerType, organizationId);
    const res = await db.query(
      `SELECT * FROM buyer_seller_delivery_policies WHERE policy_key = $1 LIMIT 1;`,
      [key]
    );
    if (res.rows.length === 0) {
      return {
        sellerType,
        organizationId: sellerType === 'DFARM_STORE' ? null : organizationId,
        sellerName,
        deliveryEnabled: false,
        serviceablePinCodes: [],
        codEnabled: false,
        onlinePaymentEnabled: false,
        deliveryCharge: 0,
        freeDeliveryMinOrder: null,
        taxRatePercent: 0,
        slots: [],
        subscriptionsEnabled: false,
        cartExpiryMinutes: null,
        updatedAt: null,
      };
    }
    const r = res.rows[0];
    return {
      sellerType,
      organizationId: r.organization_id ?? null,
      sellerName,
      deliveryEnabled: Boolean(r.delivery_enabled),
      serviceablePinCodes: parseArray<string>(r.serviceable_pin_codes),
      codEnabled: Boolean(r.cod_enabled),
      onlinePaymentEnabled: Boolean(r.online_payment_enabled),
      deliveryCharge: roundHalfUp(Number(r.delivery_charge || 0), 2),
      freeDeliveryMinOrder:
        r.free_delivery_min_order !== null && r.free_delivery_min_order !== undefined
          ? roundHalfUp(Number(r.free_delivery_min_order), 2)
          : null,
      taxRatePercent: roundHalfUp(Number(r.tax_rate_percent || 0), 2),
      slots: parseArray<DeliverySlotDTO>(r.slots_json),
      subscriptionsEnabled: Boolean(r.subscriptions_enabled),
      cartExpiryMinutes:
        r.cart_expiry_minutes !== null && r.cart_expiry_minutes !== undefined
          ? Number(r.cart_expiry_minutes)
          : null,
      updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null,
    };
  }

  public isPinServiceable(policy: SellerDeliveryPolicyDTO, pinCode: string): boolean {
    if (!policy.deliveryEnabled) return false;
    const cleanPin = String(pinCode || '').replace(/\s+/g, '');
    return policy.serviceablePinCodes.includes(cleanPin);
  }

  public async upsertPolicy(params: {
    sellerType: BuyerOrderSellerType;
    organizationId: string | null;
    sellerName: string;
    actorUserId: string;
    deliveryEnabled: boolean;
    serviceablePinCodes: string[];
    codEnabled: boolean;
    onlinePaymentEnabled: boolean;
    deliveryCharge?: number;
    freeDeliveryMinOrder?: number | null;
    taxRatePercent?: number;
    slots?: DeliverySlotDTO[];
    subscriptionsEnabled?: boolean;
    cartExpiryMinutes?: number | null;
  }): Promise<SellerDeliveryPolicyDTO> {
    const cleanPins = Array.from(
      new Set(
        (params.serviceablePinCodes || []).map((p) => String(p || '').replace(/\s+/g, '')).filter(Boolean)
      )
    );
    for (const pin of cleanPins) {
      if (!PIN_RE.test(pin)) {
        throw new BadRequestError(`Invalid PIN code '${pin}'. Must be a 6-digit Indian PIN code.`, 'INVALID_PIN');
      }
    }

    const charge = roundHalfUp(Number(params.deliveryCharge ?? 0), 2);
    if (!Number.isFinite(charge) || charge < 0) {
      throw new BadRequestError('Delivery charge cannot be negative.', 'INVALID_CHARGE');
    }
    const taxRate = roundHalfUp(Number(params.taxRatePercent ?? 0), 2);
    if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
      throw new BadRequestError('Tax rate percent must be between 0 and 100.', 'INVALID_TAX_RATE');
    }
    const freeMin =
      params.freeDeliveryMinOrder !== null && params.freeDeliveryMinOrder !== undefined
        ? roundHalfUp(Number(params.freeDeliveryMinOrder), 2)
        : null;
    if (freeMin !== null && (!Number.isFinite(freeMin) || freeMin < 0)) {
      throw new BadRequestError('Free delivery minimum cannot be negative.', 'INVALID_CHARGE');
    }

    const updateCartExpiry = params.cartExpiryMinutes !== undefined;
    const cartExpiryMinutes =
      params.cartExpiryMinutes === null || params.cartExpiryMinutes === undefined
        ? null
        : Number(params.cartExpiryMinutes);
    if (
      cartExpiryMinutes !== null &&
      (!Number.isInteger(cartExpiryMinutes) || cartExpiryMinutes < 1 || cartExpiryMinutes > 43200)
    ) {
      throw new BadRequestError(
        'Cart expiry time must be a whole number of minutes between 1 and 43200 (30 days), or empty to disable.',
        'INVALID_CART_EXPIRY'
      );
    }

    const cleanSlots: DeliverySlotDTO[] = (params.slots || []).map((s) => ({
      code: String(s.code || '').trim().toUpperCase().slice(0, 40),
      label: String(s.label || '').trim().slice(0, 120),
      startTime: String(s.startTime || '').trim().slice(0, 16),
      endTime: String(s.endTime || '').trim().slice(0, 16),
      isActive: s.isActive !== false,
    })).filter((s) => s.code && s.label);

    const key = policyKeyFor(params.sellerType, params.organizationId);
    const orgId = params.sellerType === 'DFARM_STORE' ? null : params.organizationId;

    await db.query(
      `INSERT INTO buyer_seller_delivery_policies (
         seller_type, organization_id, policy_key, delivery_enabled, serviceable_pin_codes,
         cod_enabled, online_payment_enabled, delivery_charge, free_delivery_min_order,
         tax_rate_percent, slots_json, subscriptions_enabled, cart_expiry_minutes, updated_by
       )
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11::jsonb, $12, $13, $14)
       ON CONFLICT (policy_key) DO UPDATE SET
         delivery_enabled = EXCLUDED.delivery_enabled,
         serviceable_pin_codes = EXCLUDED.serviceable_pin_codes,
         cod_enabled = EXCLUDED.cod_enabled,
         online_payment_enabled = EXCLUDED.online_payment_enabled,
         delivery_charge = EXCLUDED.delivery_charge,
         free_delivery_min_order = EXCLUDED.free_delivery_min_order,
         tax_rate_percent = EXCLUDED.tax_rate_percent,
         slots_json = EXCLUDED.slots_json,
         subscriptions_enabled = EXCLUDED.subscriptions_enabled,
         cart_expiry_minutes = CASE
           WHEN $15::boolean THEN EXCLUDED.cart_expiry_minutes
           ELSE buyer_seller_delivery_policies.cart_expiry_minutes
         END,
         updated_by = EXCLUDED.updated_by,
         updated_at = NOW();`,
      [
        params.sellerType,
        orgId,
        key,
        Boolean(params.deliveryEnabled),
        JSON.stringify(cleanPins),
        Boolean(params.codEnabled),
        Boolean(params.onlinePaymentEnabled),
        charge,
        freeMin,
        taxRate,
        JSON.stringify(cleanSlots),
        Boolean(params.subscriptionsEnabled),
        cartExpiryMinutes,
        params.actorUserId || null,
        updateCartExpiry,
      ]
    );

    return this.getPolicy(params.sellerType, orgId, params.sellerName);
  }
}

export const buyerDeliveryPolicyService = new BuyerDeliveryPolicyService();
