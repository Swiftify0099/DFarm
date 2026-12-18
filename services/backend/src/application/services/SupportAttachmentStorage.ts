import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { getAdminSupabaseClient } from '../../config/supabase.js';
import { logger } from '../../shared/logger/index.js';
import { BadRequestError, ForbiddenError } from '../../shared/errors/app-error.js';

export const ALLOWED_SUPPORT_ATTACHMENT_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/json',
]);

const DISALLOWED_EXTENSION_RE = /\.(exe|msi|bat|cmd|sh|ps1|js|mjs|cjs|vbs|html|htm|svg|php|py|rb|dll|so|jar)$/i;

export const MAX_SUPPORT_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB

export interface StoredAttachmentResult {
  storageKey: string;
  originalFilename: string;
  mimeType: string;
  byteSize: number;
  checksumSha256: string;
  validationState: 'VALIDATED' | 'QUARANTINED' | 'REJECTED';
  validationReason: string | null;
}

function getSigningSecret(): string {
  return (
    process.env.OFFLINE_LEASE_SIGNING_KEY ||
    process.env.JWT_SECRET ||
    'dfarm-support-attachment-signing-fallback'
  );
}

export function sanitizeSupportFilename(filename: string): string {
  const base = path.basename(String(filename || 'attachment.bin')).replace(/\0/g, '').trim();
  const safe = base.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 180);
  return safe || 'attachment.bin';
}

function validateMagicSignature(mimeType: string, buf: Buffer): { valid: boolean; reason?: string } {
  if (buf.length === 0) {
    return { valid: false, reason: 'Empty file payload rejected.' };
  }
  if (mimeType === 'application/pdf') {
    if (!buf.subarray(0, 5).toString('latin1').startsWith('%PDF-')) {
      return { valid: false, reason: 'File header does not match %PDF- signature.' };
    }
  } else if (mimeType === 'image/png') {
    const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    if (buf.length < 4 || !buf.subarray(0, 4).equals(sig)) {
      return { valid: false, reason: 'File header does not match PNG signature.' };
    }
  } else if (mimeType === 'image/jpeg') {
    if (buf.length < 3 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
      return { valid: false, reason: 'File header does not match JPEG signature.' };
    }
  } else if (mimeType === 'image/webp') {
    if (
      buf.length < 12 ||
      buf.subarray(0, 4).toString('ascii') !== 'RIFF' ||
      buf.subarray(8, 12).toString('ascii') !== 'WEBP'
    ) {
      return { valid: false, reason: 'File header does not match WEBP signature.' };
    }
  }
  return { valid: true };
}

export class SupportAttachmentStorage {
  private static readonly BUCKET_NAME = 'support_attachments';
  private static readonly LOCAL_ROOT = path.resolve(process.cwd(), 'storage', 'support_attachments');

  public static validateAndDecodeBase64(params: {
    filename: string;
    mimeType: string;
    contentBase64: string;
  }): { safeName: string; cleanMime: string; buffer: Buffer; sha256: string } {
    const cleanMime = (String(params.mimeType || '').trim().toLowerCase().split(';')[0] ?? '').trim();
    if (!ALLOWED_SUPPORT_ATTACHMENT_MIMES.has(cleanMime)) {
      throw new BadRequestError(
        `Unsupported file MIME type '${cleanMime}'. Allowed: JPEG, PNG, WEBP, PDF, TXT, CSV, JSON.`
      );
    }

    const safeName = sanitizeSupportFilename(params.filename);
    if (DISALLOWED_EXTENSION_RE.test(safeName)) {
      throw new BadRequestError(`Executable or active HTML/script extension is blocked: ${safeName}`);
    }

    const rawB64 = String(params.contentBase64 || '').replace(/^data:[^;]+;base64,/i, '').trim();
    const buffer = Buffer.from(rawB64, 'base64');
    if (buffer.length === 0 || buffer.length > MAX_SUPPORT_ATTACHMENT_BYTES) {
      throw new BadRequestError(
        `Attachment size (${buffer.length} bytes) must be between 1 byte and ${MAX_SUPPORT_ATTACHMENT_BYTES} bytes.`
      );
    }

    const magicCheck = validateMagicSignature(cleanMime, buffer);
    if (!magicCheck.valid) {
      throw new BadRequestError(magicCheck.reason || 'Attachment content failed signature validation.');
    }

    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    return { safeName, cleanMime, buffer, sha256 };
  }

  public static async storeAttachment(params: {
    organizationId: string;
    ticketId: string;
    filename: string;
    mimeType: string;
    contentBase64: string;
  }): Promise<StoredAttachmentResult> {
    const { safeName, cleanMime, buffer, sha256 } = this.validateAndDecodeBase64({
      filename: params.filename,
      mimeType: params.mimeType,
      contentBase64: params.contentBase64,
    });

    const objectSubpath = `${params.organizationId}/${params.ticketId}/${crypto.randomUUID()}-${safeName}`;
    const localFile = path.resolve(this.LOCAL_ROOT, objectSubpath);
    if (!localFile.startsWith(this.LOCAL_ROOT)) {
      throw new BadRequestError('Invalid attachment storage path.');
    }

    fs.mkdirSync(path.dirname(localFile), { recursive: true });
    fs.writeFileSync(localFile, buffer);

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
          validationState: 'VALIDATED',
          validationReason: 'Verified MIME type, size limit, and magic header.',
        };
      }
      logger.warn({ error: error.message }, 'Support attachment Supabase upload bypassed; stored locally');
    } catch (err: any) {
      logger.warn({ error: err?.message }, 'Supabase storage unavailable for support attachment; stored locally');
    }

    return {
      storageKey: `local://${objectSubpath}`,
      originalFilename: safeName,
      mimeType: cleanMime,
      byteSize: buffer.length,
      checksumSha256: sha256,
      validationState: 'VALIDATED',
      validationReason: 'Verified MIME type, size limit, and magic header (local durable disk).',
    };
  }

  public static createSignedDownloadToken(params: {
    attachmentId: string;
    organizationId: string;
    ticketId: string;
    actorId: string;
    expiresInSeconds?: number;
  }): { token: string; expiresAt: string } {
    const ttl = Math.min(3600, Math.max(60, Number(params.expiresInSeconds ?? 600)));
    const exp = Math.floor(Date.now() / 1000) + ttl;
    const payload = Buffer.from(
      JSON.stringify({
        aid: params.attachmentId,
        oid: params.organizationId,
        tid: params.ticketId,
        uid: params.actorId,
        exp,
      })
    ).toString('base64url');
    const sig = crypto.createHmac('sha256', getSigningSecret()).update(payload).digest('base64url');
    return {
      token: `${payload}.${sig}`,
      expiresAt: new Date(exp * 1000).toISOString(),
    };
  }

  public static verifySignedDownloadToken(
    token: string,
    expected: { attachmentId: string; organizationId: string; ticketId: string }
  ): void {
    const parts = String(token || '').split('.');
    const payloadB64 = parts[0] ?? '';
    const sigB64 = parts[1] ?? '';
    if (parts.length !== 2 || !payloadB64 || !sigB64) {
      throw new ForbiddenError('Invalid signed attachment download token.');
    }
    const expectedSig = crypto.createHmac('sha256', getSigningSecret()).update(payloadB64).digest('base64url');
    const sigBuf = Buffer.from(sigB64);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      throw new ForbiddenError('Attachment download signature mismatch.');
    }
    let decoded: { aid?: string; oid?: string; tid?: string; exp?: number };
    try {
      decoded = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8'));
    } catch {
      throw new ForbiddenError('Malformed attachment download token payload.');
    }
    if (!decoded.exp || decoded.exp < Math.floor(Date.now() / 1000)) {
      throw new ForbiddenError('Signed attachment download link has expired.');
    }
    if (
      decoded.aid !== expected.attachmentId ||
      decoded.oid !== expected.organizationId ||
      decoded.tid !== expected.ticketId
    ) {
      throw new ForbiddenError('Signed token does not match requested ticket attachment.');
    }
  }

  public static async getAttachmentBuffer(storageKey: string): Promise<Buffer | null> {
    if (storageKey.startsWith(`supabase://${this.BUCKET_NAME}/`)) {
      const objectSubpath = storageKey.replace(`supabase://${this.BUCKET_NAME}/`, '');
      const localFallback = path.resolve(this.LOCAL_ROOT, objectSubpath);
      if (localFallback.startsWith(this.LOCAL_ROOT) && fs.existsSync(localFallback)) {
        return fs.readFileSync(localFallback);
      }
      try {
        const supabase = getAdminSupabaseClient();
        const { data, error } = await supabase.storage.from(this.BUCKET_NAME).download(objectSubpath);
        if (!error && data) {
          const ab = await data.arrayBuffer();
          return Buffer.from(ab);
        }
      } catch (err: any) {
        logger.error({ error: err?.message }, 'Failed to download support attachment from Supabase');
      }
      return null;
    }

    if (storageKey.startsWith('local://')) {
      const rel = storageKey.replace('local://', '');
      const resolved = path.resolve(this.LOCAL_ROOT, rel);
      if (!resolved.startsWith(this.LOCAL_ROOT) || !fs.existsSync(resolved)) {
        return null;
      }
      return fs.readFileSync(resolved);
    }

    return null;
  }

  public static async createExternalSignedUrl(
    storageKey: string,
    expiresInSeconds: number = 600
  ): Promise<string | null> {
    if (!storageKey.startsWith(`supabase://${this.BUCKET_NAME}/`)) return null;
    try {
      const supabase = getAdminSupabaseClient();
      const objectSubpath = storageKey.replace(`supabase://${this.BUCKET_NAME}/`, '');
      const { data, error } = await supabase.storage
        .from(this.BUCKET_NAME)
        .createSignedUrl(objectSubpath, expiresInSeconds);
      if (!error && data?.signedUrl) {
        return data.signedUrl;
      }
    } catch {}
    return null;
  }
}
