import { ProcessMilkIntakeUseCase, ProcessMilkIntakeDTO } from '../collections/MilkIntakeUseCases.js';
import { DomainValidationError } from '../../../domain/errors/index.js';
import { tenantDbManager } from '../../../infrastructure/database/TenantDatabaseManager.js';

export class GetDeviceTelemetryUseCase {
  public async execute(deviceId: string, organizationId?: string) {
    if (!organizationId || !organizationId.trim()) {
      throw new DomainValidationError(
        'Authenticated dairy organizationId is required for device telemetry.',
        'MISSING_ORGANIZATION_ID'
      );
    }
    const cleanOrgId = organizationId.trim();
    if (tenantDbManager.isPlatformFederationDairy(cleanOrgId)) {
      throw new DomainValidationError(
        'Operational device telemetry requires a dairy organization context.',
        'CONTROL_PLANE_TARGET_FORBIDDEN'
      );
    }

    const tenantDb = await tenantDbManager.getStrictTenantDb(cleanOrgId);
    const sql = `
      SELECT
        d.id,
        d.center_id,
        d.device_identifier,
        d.device_type,
        d.name,
        d.status,
        d.is_blocked,
        d.revoked_at,
        d.last_seen_at,
        dss.client_app_version,
        dss.pending_queue_count,
        dss.last_sync_error,
        dss.sync_failure_category,
        dss.battery_level,
        dss.network_mode,
        dss.last_heartbeat_at
      FROM devices d
      LEFT JOIN device_sync_state dss ON dss.device_id = d.id
      WHERE (d.id::text = $1 OR d.device_identifier = $1)
        AND d.organization_id = $2
      LIMIT 1;
    `;
    const res = await tenantDb.query(sql, [deviceId, cleanOrgId]);

    if (res.rows.length === 0) {
      return {
        deviceId,
        status: 'NOT_CONNECTED',
        firmwareVersion: null,
        signalStrengthRssi: null,
        batteryLevel: null,
        lastHeartbeat: null,
        lastSuccessfulReadingAt: null,
        weighingScale: { connected: false, status: 'UNKNOWN' },
        milkAnalyzer: { connected: false, status: 'UNKNOWN' },
        thermalPrinter: { connected: false, status: 'UNKNOWN' },
        rfidReader: { connected: false, status: 'UNKNOWN' },
        esp32Bridge: { connected: false, status: 'UNKNOWN' },
      };
    }

    const row = res.rows[0];
    let hwDiag: Record<string, any> | null = null;
    try {
      const diagRes = await tenantDb.query(
        `SELECT new_values
         FROM audit_logs
         WHERE organization_id = $1
           AND entity_type = 'DEVICE_HARDWARE'
           AND entity_id = $2
           AND action = 'DEVICE_HARDWARE_DIAGNOSTICS'
         ORDER BY created_at DESC
         LIMIT 1;`,
        [cleanOrgId, row.id]
      );
      if (diagRes.rows.length > 0 && typeof diagRes.rows[0].new_values === 'object') {
        hwDiag = diagRes.rows[0].new_values;
      }
    } catch {
      // Optional audit diagnostics table query fallback
    }

    const lastSeenIso = row.last_seen_at
      ? (row.last_seen_at instanceof Date ? row.last_seen_at.toISOString() : String(row.last_seen_at))
      : null;
    const isRevoked = row.revoked_at !== null || row.status === 'REVOKED';
    const isBlocked = row.is_blocked === true || row.status === 'BLOCKED';
    const isOnline =
      !isRevoked &&
      !isBlocked &&
      row.status === 'ACTIVE' &&
      lastSeenIso !== null &&
      Date.now() - new Date(lastSeenIso).getTime() < 5 * 60 * 1000;

    const peripherals = hwDiag?.peripherals && typeof hwDiag.peripherals === 'object' ? hwDiag.peripherals : {};

    return {
      deviceId: row.device_identifier,
      centerId: row.center_id || null,
      deviceType: row.device_type,
      deviceName: row.name || row.device_identifier,
      status: isRevoked ? 'REVOKED' : isBlocked ? 'BLOCKED' : isOnline ? 'ONLINE' : (row.status === 'ACTIVE' ? 'OFFLINE' : row.status),
      firmwareVersion: hwDiag?.firmwareVersion ?? row.client_app_version ?? null,
      signalStrengthRssi: typeof hwDiag?.signalStrengthRssi === 'number' ? hwDiag.signalStrengthRssi : null,
      batteryLevel: row.battery_level !== null && row.battery_level !== undefined ? Number(row.battery_level) : null,
      networkMode: row.network_mode || null,
      pendingQueueCount: Number(row.pending_queue_count || 0),
      lastHeartbeat: lastSeenIso,
      lastSuccessfulReadingAt: hwDiag?.lastSuccessfulReadingAt ?? null,
      weighingScale: peripherals.weighingScale || { connected: false, status: 'UNKNOWN' },
      milkAnalyzer: peripherals.milkAnalyzer || { connected: false, status: 'UNKNOWN' },
      thermalPrinter: peripherals.thermalPrinter || { connected: false, status: 'UNKNOWN' },
      rfidReader: peripherals.rfidReader || { connected: false, status: 'UNKNOWN' },
      esp32Bridge: peripherals.esp32Bridge || { connected: false, status: 'UNKNOWN' },
    };
  }
}

export class ProcessOfflineSyncBatchUseCase {
  constructor(private readonly milkIntakeUseCase: ProcessMilkIntakeUseCase) {}

  public async execute(batch: {
    deviceId: string;
    operatorId: string;
    operatorName: string;
    organizationId: string;
    transactions: Array<{
      clientIntakeUuid: string;
      sessionCode?: string;
      customerId: string;
      organizationId?: string;
      dairyId?: string;
      milkCategory: 'COW' | 'BUFFALO';
      weightLiters: number;
      fatPercentage: number;
      snfPercentage: number;
      clrDensity?: number;
      identificationMethod: 'FACE_YUNET_SFACE' | 'RFID_TAG' | 'MANUAL_SEARCH';
      idempotencyKey?: string;
    }>;
  }) {
    if (!batch.organizationId || !batch.organizationId.trim()) {
      throw new DomainValidationError(
        'Authenticated organization ID is strictly required for offline batch sync.',
        'MISSING_ORGANIZATION_ID'
      );
    }
    const batchOrgId = batch.organizationId.trim();

    const results: Array<{
      clientIntakeUuid: string;
      success: boolean;
      errorCode?: string;
      error?: string;
      transactionId?: string;
      receiptNumber?: string;
      isIdempotentReplay?: boolean;
    }> = [];

    for (const item of batch.transactions) {
      try {
        const itemOrgId = (item.organizationId || item.dairyId || '').trim();
        if (itemOrgId && itemOrgId.toLowerCase() !== batchOrgId.toLowerCase()) {
          results.push({
            clientIntakeUuid: item.clientIntakeUuid,
            success: false,
            errorCode: 'CROSS_TENANT_ITEM_BLOCKED',
            error: 'Transaction item organizationId does not match authenticated dairy organization.',
            isIdempotentReplay: false,
          });
          continue;
        }

        const dto: ProcessMilkIntakeDTO = {
          organizationId: batchOrgId,
          sessionCode: item.sessionCode,
          customerId: item.customerId,
          milkCategory: (item as any).milkCategory || (item as any).milkType || 'COW',
          weightLiters: (item as any).weightLiters ?? (item as any).quantityLiters ?? 0,
          fatPercentage: item.fatPercentage,
          snfPercentage: item.snfPercentage,
          clrDensity: item.clrDensity,
          identificationMethod: item.identificationMethod,
          deviceId: batch.deviceId,
          operatorId: batch.operatorId,
          operatorName: batch.operatorName,
          idempotencyKey: item.idempotencyKey || `SYNC-${item.clientIntakeUuid}`,
        };

        const res = await this.milkIntakeUseCase.execute(dto);
        results.push({
          clientIntakeUuid: item.clientIntakeUuid,
          success: true,
          transactionId: res.transaction.id,
          receiptNumber: res.receiptNumber,
          isIdempotentReplay: Boolean(res.isIdempotentReplay),
        });
      } catch (err: any) {
        results.push({
          clientIntakeUuid: item.clientIntakeUuid,
          success: false,
          error: err.message || 'Intake sync failed',
          isIdempotentReplay: false,
        });
      }
    }

    const syncedCount = results.filter((r) => r.success).length;
    const failedCount = results.filter((r) => !r.success).length;

    return {
      syncedCount,
      failedCount,
      totalCount: batch.transactions.length,
      total: batch.transactions.length,
      succeeded: syncedCount,
      failed: failedCount,
      items: results,
      details: results,
    };
  }
}

