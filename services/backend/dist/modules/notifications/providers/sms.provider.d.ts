import { NotificationChannel, NotificationRecord } from '@dfarm/shared-types';
import { NotificationProvider, ProviderSendResult } from './provider.interface.js';
export declare class SmsNotificationProvider implements NotificationProvider {
    readonly channel = NotificationChannel.SMS;
    readonly name = "DOVE_SMS_GATEWAY";
    send(record: NotificationRecord, rendered: {
        title: string;
        body: string;
        language: 'mr' | 'en';
    }): Promise<ProviderSendResult>;
}
//# sourceMappingURL=sms.provider.d.ts.map