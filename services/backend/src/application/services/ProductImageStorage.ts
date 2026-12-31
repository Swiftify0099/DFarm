import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { getAdminSupabaseClient } from '../../config/supabase.js';
import { logger } from '../../shared/logger/index.js';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../shared/errors/app-error.js';

export const ALLOWED_PRODUCT_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export const MAX_PRODUCT_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

const DISALLOWED_IMAGE_EXT_RE =
  /\.(svg|svgz|html|htm|js|mjs|cjs|ts|php|py|rb|exe|msi|bat|cmd|sh|ps1|pdf|jar|dll|so|xml)$/i;

export type ProductImageScope = 'DAIRY_STORE' | 'DFARM_STORE' | 'CENTRAL_CATEGORY';

export interface StoredProductImageResult {
  storageKey: string;
  originalFilename: string;
  mimeType: string;
  byteSize: number;
  checksumSha256: string;
  provider: 'supabase' | 'local';
}

function getImageSigningSecret(): string {
  return (
    process.env.PRODUCT_IMAGE_SIGNING_KEY ||
    process.env.OFFLINE_LEASE_SIGNING_KEY ||
    process.env.JWT_SECRET ||
    'dfarm-product-image-signing-fallback'
  );
}

export function sanitizeProductImageFilename(filename: string): string {
  const base = path.basename(String(filename || 'product.jpg')).replace(/\0/g, '').trim();
  const safe = base.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 140);
  return safe || 'product.jpg';
}

function validateImageMagicBytes(mimeType: string, buf: Buffer): { valid: boolean; reason?: string } {
  if (buf.length === 0) {
    return { valid: false, reason: 'Empty image payload rejected.' };
  }
  if (mimeType === 'image/png') {
    const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (buf.length < 8 || !buf.subarray(0, 8).equals(sig)) {
      return { valid: false, reason: 'Image header does not match PNG signature.' };
    }
    return { valid: true };
  }
  if (mimeType === 'image/jpeg') {
    if (buf.length < 3 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
      return { valid: false, reason: 'Image header does not match JPEG signature.' };
    }
    return { valid: true };
  }
  if (mimeType === 'image/webp') {
    if (
      buf.length < 12 ||
      buf.subarray(0, 4).toString('ascii') !== 'RIFF' ||
      buf.subarray(8, 12).toString('ascii') !== 'WEBP'
    ) {
      return { valid: false, reason: 'Image header does not match WEBP signature.' };
    }
    return { valid: true };
  }
  return { valid: false, reason: 'Unsupported image MIME type.' };
}

export class ProductImageStorage {
  private static readonly BUCKET_NAME = process.env.PRODUCT_IMAGES_BUCKET || 'product_images';
  private static readonly LOCAL_ROOT = path.resolve(process.cwd(), 'storage', 'product_images');

  public static validateAndDecodeBase64(params: {
    filename: string;
    mimeType: string;
    contentBase64: string;
  }): { safeName: string; cleanMime: string; buffer: Buffer; sha256: string } {
    const cleanMime = (String(params.mimeType || '').trim().toLowerCase().split(';')[0] ?? '').trim();
    if (!ALLOWED_PRODUCT_IMAGE_MIMES.has(cleanMime)) {
      throw new BadRequestError(
        `Unsupported image MIME type '${cleanMime}'. Allowed: image/jpeg, image/png, image/webp.`,
        'UNSUPPORTED_IMAGE_MIME'
      );
    }

    const safeName = sanitizeProductImageFilename(params.filename);
    if (DISALLOWED_IMAGE_EXT_RE.test(safeName)) {
      throw new BadRequestError(
        `Active/script or unsupported image extension is blocked: ${safeName}`,
        'BLOCKED_IMAGE_EXTENSION'
      );
    }

    const rawB64 = String(params.contentBase64 || '').replace(/^data:[^;]+;base64,/i, '').trim();
    if (!rawB64) {
      throw new BadRequestError('Image payload cannot be empty.', 'EMPTY_IMAGE_PAYLOAD');
    }
    // Reject obvious non-base64 content early
    if (!/^[A-Za-z0-9+/=\s]+$/.test(rawB64)) {
      throw new BadRequestError('Image payload must be valid base64.', 'INVALID_IMAGE_BASE64');
    }

    const buffer = Buffer.from(rawB64, 'base64');
    if (buffer.length === 0 || buffer.length > MAX_PRODUCT_IMAGE_BYTES) {
      throw new BadRequestError(
        `Image size (${buffer.length} bytes) must be between 1 byte and ${MAX_PRODUCT_IMAGE_BYTES} bytes (5 MB).`,
        'IMAGE_SIZE_LIMIT'
      );
    }

    const magic = validateImageMagicBytes(cleanMime, buffer);
    if (!magic.valid) {
      throw new BadRequestError(
        magic.reason || 'Image failed binary signature verification.',
        'INVALID_IMAGE_SIGNATURE'
      );
    }

    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    return { safeName, cleanMime, buffer, sha256 };
  }

  public static async storeProductImage(params: {
    scope: ProductImageScope;
    organizationId?: string | null;
    productId: string;
    filename: string;
    mimeType: string;
    contentBase64: string;
  }): Promise<StoredProductImageResult> {
    const { safeName, cleanMime, buffer, sha256 } = this.validateAndDecodeBase64({
      filename: params.filename,
      mimeType: params.mimeType,
      contentBase64: params.contentBase64,
    });

    const prefix =
      params.scope === 'DAIRY_STORE'
        ? `dairy-store/${String(params.organizationId || 'unknown')}/${params.productId}`
        : params.scope === 'CENTRAL_CATEGORY'
          ? `central-store/categories/${params.productId}`
          : `central-store/${params.productId}`;
    const objectSubpath = `${prefix}/${crypto.randomUUID()}-${safeName}`;

    // Always try Supabase Storage first when configured; fall back safely to durable local disk
    const hasSupabaseUrl = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
    if (hasSupabaseUrl) {
      try {
        const supabase = getAdminSupabaseClient();
        const { error } = await supabase.storage
          .from(this.BUCKET_NAME)
          .upload(objectSubpath, buffer, {
            contentType: cleanMime,
            upsert: false,
          });
        if (!error) {
          return {
            storageKey: `supabase://${this.BUCKET_NAME}/${objectSubpath}`,
            originalFilename: safeName,
            mimeType: cleanMime,
            byteSize: buffer.length,
            checksumSha256: sha256,
            provider: 'supabase',
          };
        }
        logger.warn({ error: error.message }, 'Product image Supabase upload unavailable; using local durable disk');
      } catch (err: any) {
        logger.warn({ error: err?.message }, 'Supabase client error during product image upload; using local durable disk');
      }
    }

    const localFile = path.resolve(this.LOCAL_ROOT, objectSubpath);
    if (!localFile.startsWith(this.LOCAL_ROOT + path.sep)) {
      throw new BadRequestError('Invalid product image storage path.', 'INVALID_STORAGE_PATH');
    }
    fs.mkdirSync(path.dirname(localFile), { recursive: true });
    fs.writeFileSync(localFile, buffer);

    return {
      storageKey: `local://${objectSubpath}`,
      originalFilename: safeName,
      mimeType: cleanMime,
      byteSize: buffer.length,
      checksumSha256: sha256,
      provider: 'local',
    };
  }

  public static async readProductImage(storageKey: string): Promise<Buffer> {
    if (storageKey.startsWith('local://')) {
      const rel = storageKey.slice('local://'.length);
      const localFile = path.resolve(this.LOCAL_ROOT, rel);
      if (!localFile.startsWith(this.LOCAL_ROOT + path.sep)) {
        throw new ForbiddenError('Invalid image storage reference.', 'INVALID_STORAGE_PATH');
      }
      if (!fs.existsSync(localFile)) {
        throw new NotFoundError('Product image binary not found on disk.', 'IMAGE_NOT_FOUND');
      }
      return fs.readFileSync(localFile);
    }

    if (storageKey.startsWith('supabase://')) {
      const rest = storageKey.slice('supabase://'.length);
      const slash = rest.indexOf('/');
      if (slash <= 0) {
        throw new NotFoundError('Malformed image storage key.', 'IMAGE_NOT_FOUND');
      }
      const bucket = rest.slice(0, slash);
      const objectPath = rest.slice(slash + 1);
      const supabase = getAdminSupabaseClient();
      const { data, error } = await supabase.storage.from(bucket).download(objectPath);
      if (error || !data) {
        throw new NotFoundError('Product image could not be loaded from storage.', 'IMAGE_NOT_FOUND');
      }
      const arrayBuffer = await data.arrayBuffer();
      return Buffer.from(arrayBuffer);
    }

    throw new NotFoundError('Unsupported image storage scheme.', 'IMAGE_NOT_FOUND');
  }

  public static createSignedImageToken(params: {
    scope: ProductImageScope;
    productId: string;
    organizationId?: string | null;
    storageKey: string;
    expiresInSeconds?: number;
  }): { token: string; expiresAt: string } {
    const ttl = Math.min(3600, Math.max(60, Number(params.expiresInSeconds ?? 1800)));
    const exp = Math.floor(Date.now() / 1000) + ttl;
    const keyHash = crypto.createHash('sha256').update(params.storageKey).digest('hex').slice(0, 16);
    const payload = Buffer.from(
      JSON.stringify({
        s: params.scope,
        p: params.productId,
        o: params.organizationId || null,
        kh: keyHash,
        exp,
      }),
      'utf8'
    ).toString('base64url');
    const sig = crypto
      .createHmac('sha256', getImageSigningSecret())
      .update(payload)
      .digest('base64url');
    return {
      token: `${payload}.${sig}`,
      expiresAt: new Date(exp * 1000).toISOString(),
    };
  }

  public static verifySignedImageToken(
    token: string,
    expectedScope: ProductImageScope,
    expectedProductId: string,
    currentStorageKey: string,
    expectedOrganizationId?: string | null
  ): boolean {
    if (!token || !token.includes('.')) return false;
    const parts = token.split('.');
    if (parts.length !== 2) return false;
    const [payload, sig] = parts;
    if (!payload || !sig) return false;

    const expectedSig = crypto
      .createHmac('sha256', getImageSigningSecret())
      .update(payload)
      .digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return false;
    }

    try {
      const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      const now = Math.floor(Date.now() / 1000);
      if (!decoded || typeof decoded.exp !== 'number' || decoded.exp < now) return false;
      if (decoded.s !== expectedScope || decoded.p !== expectedProductId) return false;
      if (expectedOrganizationId && decoded.o !== expectedOrganizationId) return false;
      const keyHash = crypto.createHash('sha256').update(currentStorageKey).digest('hex').slice(0, 16);
      if (decoded.kh !== keyHash) return false;
      return true;
    } catch {
      return false;
    }
  }

  public static buildSignedImagePath(params: {
    scope: ProductImageScope;
    productId: string;
    organizationId?: string | null;
    storageKey: string | null | undefined;
  }): string | null {
    if (!params.storageKey) return null;
    const { token } = this.createSignedImageToken({
      scope: params.scope,
      productId: params.productId,
      organizationId: params.organizationId,
      storageKey: params.storageKey,
    });
    if (params.scope === 'DAIRY_STORE') {
      return `/api/v1/dairy-store/images/${encodeURIComponent(params.productId)}?token=${encodeURIComponent(token)}`;
    }
    if (params.scope === 'CENTRAL_CATEGORY') {
      return `/api/v1/platform/central-store/category-images/${encodeURIComponent(params.productId)}?token=${encodeURIComponent(token)}`;
    }
    return `/api/v1/platform/central-store/images/${encodeURIComponent(params.productId)}?token=${encodeURIComponent(token)}`;
  }
}
