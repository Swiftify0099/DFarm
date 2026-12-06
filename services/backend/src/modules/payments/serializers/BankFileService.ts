import crypto from 'node:crypto';
import type pg from 'pg';
import { BadRequestError, NotFoundError, ForbiddenError } from '../../../shared/errors/app-error.js';
import type { AuthContext } from '../../../middleware/authenticate.js';
import {
  createLegacyPlaintextTracker,
  decryptStoredBankAccountFailClosed,
} from '../beneficiary-bank-account.js';
import { UnionBankValidator } from '../../../integrations/banking/union-bank/UnionBankValidator.js';
import {
  ensureAuthorizedSuperAdminInTenantDb,
  getStrictPaymentTenantDb,
  resolveOperationalOrganizationId,
} from '../tenant-payment-context.js';
import { StandardNeftSerializer } from './StandardNeftSerializer.js';
import { SbiCmpBankAdapter } from './SbiCmpBankAdapter.js';
import { UnionBankBulkNeftSerializer, UnionBankCapsSerializer } from './UnionBankFileSerializer.js';
import type { IBankFileSerializer, PaymentBatchExportDetail, SerializedBankFile } from './IBankFileSerializer.js';

interface CachedExport {
  file: SerializedBankFile;
  batchId: string;
  token: string;
  expiresAt: number;
}

export class BankFileService {
  private static serializers: Map<string, IBankFileSerializer> = new Map<string, IBankFileSerializer>([
    ['NEFT_STANDARD', new StandardNeftSerializer()],
    ['NEFT', new StandardNeftSerializer()],
    ['SBI_CMP', new SbiCmpBankAdapter()],
    ['UNION_BANK_BULK_NEFT_CSV', new UnionBankBulkNeftSerializer()],
    ['UNION_BANK', new UnionBankBulkNeftSerializer()],
    ['UBI_NEFT', new UnionBankBulkNeftSerializer()],
    ['UBI', new UnionBankBulkNeftSerializer()],
    ['UNION_BANK_CAPS_TXT', new UnionBankCapsSerializer()],
    ['UBI_CAPS', new UnionBankCapsSerializer()],
    ['CAPS', new UnionBankCapsSerializer()],
  ]);

  // In-memory cache for generated export files mapped by download token (15-minute TTL)
  private static exportCache: Map<string, CachedExport> = new Map();

  public static async exportBatch(
    batchId: string,
    format: string,
    auth: AuthContext,
    options?: {
      debitAccountNumber?: string;
      targetOrganizationId?: string;
    }
  ): Promise<{
    batchId: string;
    batchNumber: string;
    format: string;
    fileName: string;
    rowCount: number;
    totalAmount: number;
    checksumSha256: string;
    downloadToken: string;
    fileContent: string;
    expiresInSeconds: number;
  }> {
    const normFormat = (format || 'UNION_BANK_BULK_NEFT_CSV').toUpperCase().trim();
    const serializer = this.serializers.get(normFormat);

    if (!serializer) {
      throw new BadRequestError(
        `Unsupported bank file format '${format}'. Supported formats: UNION_BANK_BULK_NEFT_CSV, UNION_BANK_CAPS_TXT, NEFT_STANDARD, SBI_CMP`,
        'UNSUPPORTED_BANK_FORMAT'
      );
    }

    const organizationId = resolveOperationalOrganizationId(auth, options?.targetOrganizationId);
    const tenantDb = await getStrictPaymentTenantDb(organizationId);

    const txData = await tenantDb.withTransaction(async (client: pg.PoolClient) => {
      await ensureAuthorizedSuperAdminInTenantDb(client, organizationId, auth);

      // 1. Lock & fetch Payment Batch inside tenant DB
      const batchRes = await client.query<any>(
        'SELECT * FROM payment_batches WHERE id = $1 FOR UPDATE;',
        [batchId]
      );
      if (batchRes.rows.length === 0) {
        throw new NotFoundError(`Payment batch '${batchId}' not found`, 'BATCH_NOT_FOUND');
      }
      const batch = batchRes.rows[0];

      // Multi-Tenant Scoping: Cross-Dairy export strictly forbidden
      if (batch.organization_id !== organizationId) {
        throw new ForbiddenError(
          'Cross-organization bank export is strictly prohibited',
          'CROSS_ORG_ACCESS_DENIED'
        );
      }

      // 2. Validate Batch Status
      if (!['APPROVED', 'FILE_READY', 'FILE_EXPORTED', 'SUBMITTED', 'SUBMITTED_TO_BANK'].includes(batch.status)) {
        throw new BadRequestError(
          `Batch must be in APPROVED or SUBMITTED status before bank file export (current status: '${batch.status}')`,
          'BATCH_NOT_APPROVED_FOR_EXPORT'
        );
      }

      // 3. Enforce Maker-Checker Verification
      if (!batch.approved_by) {
        throw new ForbiddenError(
          'Maker-Checker violation: Batch has not been independently approved by an authorized checker.',
          'BATCH_UNAPPROVED'
        );
      }
      if (batch.created_by === batch.approved_by) {
        throw new ForbiddenError(
          'Maker-Checker violation: Self-approved batch detected. Export blocked.',
          'SELF_APPROVAL_VIOLATION'
        );
      }

      // Fetch dairy debit account if stored on organization record
      const orgRes = await client.query<{ name: string; bank_debit_account_encrypted: string | null }>(
        'SELECT name, bank_debit_account_encrypted FROM organizations WHERE id = $1 LIMIT 1;',
        [organizationId]
      );
      let configuredDebitAccount = options?.debitAccountNumber?.trim() || '';
      if (!configuredDebitAccount && orgRes.rows[0]?.bank_debit_account_encrypted) {
        const decryptedDebit = decryptStoredBankAccountFailClosed(
          orgRes.rows[0].bank_debit_account_encrypted,
          {
            contextName: 'Dairy Union Bank Debit Account',
            notConfiguredCode: 'DAIRY_DEBIT_ACCOUNT_NOT_CONFIGURED',
          }
        );
        configuredDebitAccount = decryptedDebit.accountNumber;
      }

      // 4. Fetch Batch Items with Customer Bank Details
      const itemsRes = await client.query<any>(
        `SELECT bi.id as item_id, bi.payout_id, bi.amount, bi.bank_ifsc, bi.beneficiary_reference,
                c.farmer_code, c.full_name, c.bank_account_number, c.bank_account_mask
         FROM payment_batch_items bi
         JOIN customers c ON c.id = bi.customer_id
         WHERE bi.batch_id = $1
         ORDER BY bi.created_at ASC;`,
        [batchId]
      );

      if (itemsRes.rows.length === 0) {
        throw new BadRequestError('Payment batch has no items to export', 'EMPTY_BATCH');
      }

      // 5. Decrypt & Strictly Validate Bank Accounts Server-Side Under Strict Scope
      const legacyTracker = createLegacyPlaintextTracker('BankFileService.exportBatch');
      const exportItems = itemsRes.rows.map((row: any) => {
        const decryptedAccount = decryptStoredBankAccountFailClosed(row.bank_account_number, {
          contextName: `Farmer ${row.farmer_code}`,
          tracker: legacyTracker,
        });
        const validatedIfsc = UnionBankValidator.validateIfsc(
          row.bank_ifsc,
          `Farmer ${row.farmer_code}`
        );

        return {
          payoutId: row.payout_id,
          itemId: row.item_id,
          farmerCode: row.farmer_code,
          customerName: row.full_name,
          bankAccount: decryptedAccount.accountNumber,
          bankIfsc: validatedIfsc,
          amount: Number(row.amount),
          referenceNumber: row.beneficiary_reference || `REF-${batch.batch_number}-${row.farmer_code}`,
          narration: `Milk Settl ${batch.batch_number}`,
        };
      });
      legacyTracker.flushSummary(organizationId);

      const exportDetail: PaymentBatchExportDetail = {
        batchId: batch.id,
        batchNumber: batch.batch_number,
        organizationId: batch.organization_id,
        organizationName: orgRes.rows[0]?.name,
        debitAccountNumber: configuredDebitAccount || undefined,
        totalBeneficiaries: batch.total_beneficiaries,
        totalAmount: Number(batch.total_amount),
        approvedBy: batch.approved_by,
        approvedAt: batch.approved_at,
        items: exportItems,
      };

      // 6. Serialize Bank File (fail-closed inside serialize if debit account invalid/missing)
      const serialized = await serializer.serialize(exportDetail);

      // 7. Update Batch Status to FILE_EXPORTED if currently APPROVED (never claim SUBMITTED_TO_BANK on download)
      if (batch.status === 'APPROVED') {
        await client.query(
          `UPDATE payment_batches
           SET status = 'FILE_EXPORTED', updated_at = NOW()
           WHERE id = $1 AND organization_id = $2;`,
          [batchId, organizationId]
        );
      }

      // 8. Audit Log inside the same tenant DB transaction
      await client.query(
        `INSERT INTO audit_logs (
          organization_id, user_id, action, entity_type, entity_id, new_values
        ) VALUES ($1, $2, 'PAYMENT_BATCH_EXPORTED', 'PAYMENT_BATCH', $3, $4);`,
        [
          batch.organization_id,
          auth.userId,
          batchId,
          JSON.stringify({
            format: normFormat,
            fileName: serialized.fileName,
            rowCount: serialized.rowCount,
            totalAmount: serialized.totalAmount,
            checksumSha256: serialized.checksumSha256,
          }),
        ]
      );

      return {
        batchId: batch.id,
        batchNumber: batch.batch_number,
        serialized,
      };
    });

    // Generate ephemeral download token after commit
    const downloadToken = crypto.randomBytes(32).toString('hex');
    const expiresAt = Date.now() + 15 * 60 * 1000;

    this.exportCache.set(downloadToken, {
      file: txData.serialized,
      batchId: txData.batchId,
      token: downloadToken,
      expiresAt,
    });

    return {
      batchId: txData.batchId,
      batchNumber: txData.batchNumber,
      format: normFormat,
      fileName: txData.serialized.fileName,
      rowCount: txData.serialized.rowCount,
      totalAmount: txData.serialized.totalAmount,
      checksumSha256: txData.serialized.checksumSha256,
      downloadToken,
      fileContent: txData.serialized.content,
      expiresInSeconds: 900,
    };
  }

  public static getExportByToken(token: string): SerializedBankFile {
    const cached = this.exportCache.get(token);
    if (!cached) {
      throw new NotFoundError('Download token is invalid or has expired', 'INVALID_DOWNLOAD_TOKEN');
    }

    if (Date.now() > cached.expiresAt) {
      this.exportCache.delete(token);
      throw new BadRequestError('Download token has expired. Please re-export the batch.', 'EXPIRED_DOWNLOAD_TOKEN');
    }

    return cached.file;
  }
}
