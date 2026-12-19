import { NotificationChannel } from '@dfarm/shared-types';
import { config } from '../../../config/env.js';
import { doveSmsService } from '../../../infrastructure/sms/DoveSmsService.js';
import { maskPhoneNumber, normalizeE164Phone } from '../../../shared/utils/phone.js';
import { logger } from '../../../shared/logger/index.js';
export class SmsNotificationProvider {
    channel = NotificationChannel.SMS;
    name = 'DOVE_SMS_GATEWAY';
    async send(record, rendered) {
        const startTime = Date.now();
        let normalizedPhone;
        try {
            if (!record.recipientPhone) {
                throw new Error('Customer phone number is missing');
            }
            normalizedPhone = normalizeE164Phone(record.recipientPhone);
        }
        catch (err) {
            return {
                success: false,
                provider: this.name,
                status: 'FAILED',
                errorCode: 'INVALID_PHONE_NUMBER',
                errorMessage: err.message || 'Invalid recipient phone number',
                latencyMs: Date.now() - startTime,
            };
        }
        const effectiveKey = process.env['DOVE_SMS_AUTHKEY'] || config.DOVE_SMS_AUTHKEY;
        const isTestEnv = process.env['NODE_ENV'] === 'test';
        if (isTestEnv ||
            !effectiveKey ||
            effectiveKey.trim().length === 0 ||
            effectiveKey.toLowerCase().includes('placeholder')) {
            logger.info({ customerId: record.customerId, recipient: maskPhoneNumber(normalizedPhone), isTestEnv }, 'SMS delivery BLOCKED: DOVE_SMS_AUTHKEY is not configured or live send suppressed in test environment');
            return {
                success: false,
                provider: this.name,
                status: 'BLOCKED',
                errorCode: 'SMS_CREDENTIALS_MISSING',
                errorMessage: isTestEnv
                    ? 'Live SMS gateway dispatch is blocked in NODE_ENV=test; register a mock provider for tests.'
                    : 'SMS gateway credentials are not configured.',
                latencyMs: Date.now() - startTime,
            };
        }
        const smsText = `${rendered.title}: ${rendered.body}`.slice(0, 320);
        const res = await doveSmsService.sendTransactionalSms(normalizedPhone, smsText);
        if (!res.success) {
            return {
                success: false,
                provider: this.name,
                status: 'FAILED',
                errorCode: 'SMS_GATEWAY_REJECTED',
                errorMessage: res.response,
                latencyMs: Date.now() - startTime,
            };
        }
        // Provider acceptance maps to SENT; delivery receipts require carrier DLR webhook confirmation.
        return {
            success: true,
            provider: this.name,
            providerMessageId: res.messageId,
            status: 'SENT',
            responseCode: 200,
            latencyMs: Date.now() - startTime,
        };
    }
}
//# sourceMappingURL=sms.provider.js.map