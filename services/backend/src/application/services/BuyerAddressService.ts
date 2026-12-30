import {
  BUYER_ADDRESS_LABELS,
  BUYER_COORD_SOURCES,
  DELIVERY_AVAILABILITY_NEUTRAL_NOTICE,
  type BuyerAddressDTO,
  type BuyerAddressLabel,
  type BuyerCoordSource,
} from '@dfarm/shared-types';
import { db } from '../../infrastructure/database/PostgresPool.js';
import { BadRequestError, NotFoundError } from '../../shared/errors/app-error.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PIN_RE = /^[1-9]\d{5}$/;
const LABEL_SET = new Set<string>(BUYER_ADDRESS_LABELS);
const COORD_SRC_SET = new Set<string>(BUYER_COORD_SOURCES);

export interface BuyerAddressScope {
  globalCustomerId: string;
  buyerMembershipId: string;
  organizationId: string;
}

export interface SaveBuyerAddressInput {
  label?: string;
  customLabel?: string | null;
  recipientName?: string | null;
  houseBuilding: string;
  streetArea: string;
  landmark?: string | null;
  city: string;
  state?: string | null;
  pinCode: string;
  latitude?: number | null;
  longitude?: number | null;
  coordSource?: string | null;
  isDefault?: boolean;
}

function toIso(val: unknown): string {
  if (!val) return new Date(0).toISOString();
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

function composeFormattedAddress(input: {
  houseBuilding: string;
  streetArea: string;
  landmark?: string | null;
  city: string;
  state?: string | null;
  pinCode: string;
}): string {
  const parts = [
    input.houseBuilding,
    input.streetArea,
    input.landmark ? `Near ${input.landmark}` : '',
    input.city,
    input.state || '',
  ]
    .map((p) => p.trim())
    .filter(Boolean);
  return `${parts.join(', ')} - ${input.pinCode}`;
}

function mapAddressRow(row: any): BuyerAddressDTO {
  return {
    id: row.id,
    globalCustomerId: row.global_customer_id,
    buyerMembershipId: row.buyer_membership_id,
    organizationId: row.organization_id,
    label: row.label as BuyerAddressLabel,
    customLabel: row.custom_label ?? null,
    recipientName: row.recipient_name ?? null,
    houseBuilding: row.house_building,
    streetArea: row.street_area,
    landmark: row.landmark ?? null,
    city: row.city,
    state: row.state ?? null,
    pinCode: row.pin_code,
    formattedAddress:
      row.formatted_address ||
      composeFormattedAddress({
        houseBuilding: row.house_building,
        streetArea: row.street_area,
        landmark: row.landmark,
        city: row.city,
        state: row.state,
        pinCode: row.pin_code,
      }),
    latitude: row.latitude !== null && row.latitude !== undefined ? Number(row.latitude) : null,
    longitude: row.longitude !== null && row.longitude !== undefined ? Number(row.longitude) : null,
    coordSource: (row.coord_source as BuyerCoordSource) ?? null,
    isDefault: Boolean(row.is_default),
    deliveryEligibilityNote: DELIVERY_AVAILABILITY_NEUTRAL_NOTICE,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function validateCoordinates(lat?: number | null, lng?: number | null, src?: string | null) {
  const hasLat = lat !== null && lat !== undefined;
  const hasLng = lng !== null && lng !== undefined;
  if (hasLat !== hasLng) {
    throw new BadRequestError('Latitude and longitude must both be provided together.', 'INVALID_COORDS');
  }
  if (!hasLat) {
    return { latitude: null, longitude: null, coordSource: null };
  }
  const latNum = Number(lat);
  const lngNum = Number(lng);
  if (!Number.isFinite(latNum) || latNum < -90 || latNum > 90) {
    throw new BadRequestError('Latitude must be between -90 and 90.', 'INVALID_COORDS');
  }
  if (!Number.isFinite(lngNum) || lngNum < -180 || lngNum > 180) {
    throw new BadRequestError('Longitude must be between -180 and 180.', 'INVALID_COORDS');
  }
  const cleanSrc = src ? String(src).toUpperCase() : 'PIN_ADJUST';
  if (!COORD_SRC_SET.has(cleanSrc)) {
    throw new BadRequestError('Invalid coordinate source.', 'INVALID_COORDS');
  }
  return {
    latitude: Number(latNum.toFixed(7)),
    longitude: Number(lngNum.toFixed(7)),
    coordSource: cleanSrc as BuyerCoordSource,
  };
}

export class BuyerAddressService {
  public async list(scope: BuyerAddressScope): Promise<BuyerAddressDTO[]> {
    const res = await db.query(
      `SELECT * FROM buyer_delivery_addresses
       WHERE global_customer_id = $1
         AND buyer_membership_id = $2
         AND organization_id = $3
         AND deleted_at IS NULL
       ORDER BY is_default DESC, updated_at DESC;`,
      [scope.globalCustomerId, scope.buyerMembershipId, scope.organizationId]
    );
    return res.rows.map(mapAddressRow);
  }

  public async create(scope: BuyerAddressScope, input: SaveBuyerAddressInput): Promise<BuyerAddressDTO> {
    const label = String(input.label || 'HOME').toUpperCase();
    if (!LABEL_SET.has(label)) {
      throw new BadRequestError('Address label must be HOME, WORK, or OTHER.', 'INVALID_LABEL');
    }
    const houseBuilding = String(input.houseBuilding || '').trim();
    const streetArea = String(input.streetArea || '').trim();
    const city = String(input.city || '').trim();
    const pinCode = String(input.pinCode || '').replace(/\s+/g, '');

    if (houseBuilding.length < 2) {
      throw new BadRequestError('House/building details are required.', 'INVALID_ADDRESS');
    }
    if (streetArea.length < 2) {
      throw new BadRequestError('Street/area is required.', 'INVALID_ADDRESS');
    }
    if (city.length < 2) {
      throw new BadRequestError('City/town is required.', 'INVALID_ADDRESS');
    }
    if (!PIN_RE.test(pinCode)) {
      throw new BadRequestError('PIN code must be a valid 6-digit Indian PIN code.', 'INVALID_PIN');
    }

    const coords = validateCoordinates(input.latitude, input.longitude, input.coordSource);
    const landmark = input.landmark ? String(input.landmark).trim().slice(0, 160) : null;
    const state = input.state ? String(input.state).trim().slice(0, 100) : null;
    const customLabel =
      label === 'OTHER' && input.customLabel ? String(input.customLabel).trim().slice(0, 40) : null;
    const recipientName = input.recipientName ? String(input.recipientName).trim().slice(0, 120) : null;
    const formatted = composeFormattedAddress({
      houseBuilding,
      streetArea,
      landmark,
      city,
      state,
      pinCode,
    });

    const existing = await this.list(scope);
    const makeDefault = existing.length === 0 || Boolean(input.isDefault);

    if (makeDefault && existing.length > 0) {
      await db.query(
        `UPDATE buyer_delivery_addresses
         SET is_default = FALSE, updated_at = NOW()
         WHERE global_customer_id = $1 AND buyer_membership_id = $2 AND organization_id = $3 AND deleted_at IS NULL;`,
        [scope.globalCustomerId, scope.buyerMembershipId, scope.organizationId]
      );
    }

    const res = await db.query(
      `INSERT INTO buyer_delivery_addresses (
         global_customer_id, buyer_membership_id, organization_id,
         label, custom_label, recipient_name, house_building, street_area,
         landmark, city, state, pin_code, formatted_address,
         latitude, longitude, coord_source, is_default
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
       RETURNING *;`,
      [
        scope.globalCustomerId,
        scope.buyerMembershipId,
        scope.organizationId,
        label,
        customLabel,
        recipientName,
        houseBuilding,
        streetArea,
        landmark,
        city,
        state,
        pinCode,
        formatted,
        coords.latitude,
        coords.longitude,
        coords.coordSource,
        makeDefault,
      ]
    );
    return mapAddressRow(res.rows[0]);
  }

  public async update(
    scope: BuyerAddressScope,
    addressId: string,
    input: Partial<SaveBuyerAddressInput>
  ): Promise<BuyerAddressDTO> {
    if (!UUID_RE.test(addressId)) {
      throw new BadRequestError('Invalid address ID.', 'INVALID_UUID');
    }
    const curRes = await db.query(
      `SELECT * FROM buyer_delivery_addresses
       WHERE id = $1
         AND global_customer_id = $2
         AND buyer_membership_id = $3
         AND organization_id = $4
         AND deleted_at IS NULL
       LIMIT 1;`,
      [addressId, scope.globalCustomerId, scope.buyerMembershipId, scope.organizationId]
    );
    if (curRes.rows.length === 0) {
      throw new NotFoundError('Delivery address not found.', 'ADDRESS_NOT_FOUND');
    }
    const cur = curRes.rows[0];

    const label = input.label !== undefined ? String(input.label).toUpperCase() : cur.label;
    if (!LABEL_SET.has(label)) {
      throw new BadRequestError('Address label must be HOME, WORK, or OTHER.', 'INVALID_LABEL');
    }
    const houseBuilding =
      input.houseBuilding !== undefined ? String(input.houseBuilding).trim() : cur.house_building;
    const streetArea =
      input.streetArea !== undefined ? String(input.streetArea).trim() : cur.street_area;
    const city = input.city !== undefined ? String(input.city).trim() : cur.city;
    const pinCode =
      input.pinCode !== undefined ? String(input.pinCode).replace(/\s+/g, '') : cur.pin_code;

    if (houseBuilding.length < 2 || streetArea.length < 2 || city.length < 2) {
      throw new BadRequestError('House/building, street/area, and city are required.', 'INVALID_ADDRESS');
    }
    if (!PIN_RE.test(pinCode)) {
      throw new BadRequestError('PIN code must be a valid 6-digit Indian PIN code.', 'INVALID_PIN');
    }

    const coords =
      input.latitude !== undefined || input.longitude !== undefined
        ? validateCoordinates(input.latitude, input.longitude, input.coordSource)
        : {
            latitude: cur.latitude !== null ? Number(cur.latitude) : null,
            longitude: cur.longitude !== null ? Number(cur.longitude) : null,
            coordSource: cur.coord_source,
          };

    const landmark =
      input.landmark !== undefined
        ? input.landmark
          ? String(input.landmark).trim().slice(0, 160)
          : null
        : cur.landmark;
    const state =
      input.state !== undefined
        ? input.state
          ? String(input.state).trim().slice(0, 100)
          : null
        : cur.state;
    const customLabel =
      label === 'OTHER'
        ? input.customLabel !== undefined
          ? input.customLabel
            ? String(input.customLabel).trim().slice(0, 40)
            : null
          : cur.custom_label
        : null;
    const recipientName =
      input.recipientName !== undefined
        ? input.recipientName
          ? String(input.recipientName).trim().slice(0, 120)
          : null
        : cur.recipient_name;

    const formatted = composeFormattedAddress({
      houseBuilding,
      streetArea,
      landmark,
      city,
      state,
      pinCode,
    });

    const isDefault = input.isDefault !== undefined ? Boolean(input.isDefault) : Boolean(cur.is_default);
    if (isDefault && !cur.is_default) {
      await db.query(
        `UPDATE buyer_delivery_addresses
         SET is_default = FALSE, updated_at = NOW()
         WHERE global_customer_id = $1 AND buyer_membership_id = $2 AND organization_id = $3 AND deleted_at IS NULL;`,
        [scope.globalCustomerId, scope.buyerMembershipId, scope.organizationId]
      );
    }

    const res = await db.query(
      `UPDATE buyer_delivery_addresses
       SET label = $1,
           custom_label = $2,
           recipient_name = $3,
           house_building = $4,
           street_area = $5,
           landmark = $6,
           city = $7,
           state = $8,
           pin_code = $9,
           formatted_address = $10,
           latitude = $11,
           longitude = $12,
           coord_source = $13,
           is_default = $14,
           updated_at = NOW()
       WHERE id = $15
         AND global_customer_id = $16
         AND buyer_membership_id = $17
         AND organization_id = $18
         AND deleted_at IS NULL
       RETURNING *;`,
      [
        label,
        customLabel,
        recipientName,
        houseBuilding,
        streetArea,
        landmark,
        city,
        state,
        pinCode,
        formatted,
        coords.latitude,
        coords.longitude,
        coords.coordSource,
        isDefault,
        addressId,
        scope.globalCustomerId,
        scope.buyerMembershipId,
        scope.organizationId,
      ]
    );
    return mapAddressRow(res.rows[0]);
  }

  public async selectDefault(scope: BuyerAddressScope, addressId: string): Promise<BuyerAddressDTO> {
    if (!UUID_RE.test(addressId)) {
      throw new BadRequestError('Invalid address ID.', 'INVALID_UUID');
    }
    const existing = await db.query(
      `SELECT id FROM buyer_delivery_addresses
       WHERE id = $1
         AND global_customer_id = $2
         AND buyer_membership_id = $3
         AND organization_id = $4
         AND deleted_at IS NULL
       LIMIT 1;`,
      [addressId, scope.globalCustomerId, scope.buyerMembershipId, scope.organizationId]
    );
    if (existing.rows.length === 0) {
      throw new NotFoundError('Delivery address not found.', 'ADDRESS_NOT_FOUND');
    }
    await db.query(
      `UPDATE buyer_delivery_addresses
       SET is_default = FALSE, updated_at = NOW()
       WHERE global_customer_id = $1 AND buyer_membership_id = $2 AND organization_id = $3 AND deleted_at IS NULL;`,
      [scope.globalCustomerId, scope.buyerMembershipId, scope.organizationId]
    );
    const upd = await db.query(
      `UPDATE buyer_delivery_addresses
       SET is_default = TRUE, updated_at = NOW()
       WHERE id = $1
         AND global_customer_id = $2
         AND buyer_membership_id = $3
         AND organization_id = $4
         AND deleted_at IS NULL
       RETURNING *;`,
      [addressId, scope.globalCustomerId, scope.buyerMembershipId, scope.organizationId]
    );
    return mapAddressRow(upd.rows[0]);
  }

  public async remove(scope: BuyerAddressScope, addressId: string): Promise<{ deletedId: string }> {
    if (!UUID_RE.test(addressId)) {
      throw new BadRequestError('Invalid address ID.', 'INVALID_UUID');
    }
    const res = await db.query(
      `UPDATE buyer_delivery_addresses
       SET deleted_at = NOW(), is_default = FALSE, updated_at = NOW()
       WHERE id = $1
         AND global_customer_id = $2
         AND buyer_membership_id = $3
         AND organization_id = $4
         AND deleted_at IS NULL
       RETURNING id;`,
      [addressId, scope.globalCustomerId, scope.buyerMembershipId, scope.organizationId]
    );
    if (res.rows.length === 0) {
      throw new NotFoundError('Delivery address not found.', 'ADDRESS_NOT_FOUND');
    }
    // Promote latest remaining address to default if none is default
    const remaining = await this.list(scope);
    if (remaining.length > 0 && !remaining.some((a) => a.isDefault)) {
      await this.selectDefault(scope, remaining[0]!.id);
    }
    return { deletedId: addressId };
  }
}

export const buyerAddressService = new BuyerAddressService();
