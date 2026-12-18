export interface EmailProviderStatus {
    activeProvider: 'BREVO_HTTPS' | 'GMAIL_HTTPS_API' | 'RESEND_HTTPS' | 'SMTP' | 'STANDBY_GATEWAY';
    transportType: 'HTTPS' | 'SMTP' | 'STANDBY';
    isConfigured: boolean;
    providerLabel: string;
    hostOrEndpoint: string;
    from: string;
    statusLabel: string;
    details: string;
}
export interface ActivationEmailPayload {
    recipientEmail: string;
    adminName: string;
    dairyName: string;
    dairyCode: string;
    adminMobile: string;
    activationUrl: string;
    expiresInHours?: number;
}
export interface EmailDispatchResult {
    success: boolean;
    provider: string;
    messageId?: string;
    status: 'ACCEPTED' | 'DELIVERED' | 'FAILED' | 'PENDING';
    error?: string;
    timestamp: string;
    recipient: string;
    previewNote?: string;
}
export declare class EmailService {
    private transporter;
    private isConfigured;
    private transporterSignature;
    constructor();
    private getSetting;
    private isRenderRuntime;
    private sanitizeHeaderValue;
    private parseSenderAddress;
    private resolveSenderForResend;
    private getSmtpConfig;
    private initTransporter;
    /**
     * Renders a Claymorphic HTML template for Primary Dairy Admin activation.
     */
    renderClaymorphicActivationTemplate(payload: ActivationEmailPayload): {
        html: string;
        text: string;
    };
    private getPreferredProvider;
    getProviderStatus(): EmailProviderStatus;
    private wrapBase64Lines;
    private buildRawMimeMessage;
    private sendViaBrevoApi;
    private sendViaGmailApi;
    private sendViaResendApi;
    private sendViaSmtp;
    /**
     * Dispatches an activation invitation email to the Primary Dairy Admin.
     */
    sendActivationInvitation(payload: ActivationEmailPayload): Promise<EmailDispatchResult>;
    /**
     * Checks whether a real HTTPS or SMTP mail transport is actually configured (never counts STANDBY_GATEWAY as live).
     */
    isLiveDeliveryConfigured(): boolean;
    /**
     * Attempts compliance/operational email notification without falsely marking unconfigured standby delivery as DELIVERED.
     * Returns an explicit observable & retryable status when no live provider is configured or transport fails.
     */
    sendOperationalComplianceNotification(params: {
        recipientEmail: string;
        subject: string;
        text: string;
        html?: string;
    }): Promise<{
        delivered: boolean;
        status: 'DELIVERED' | 'NOT_SENT_PROVIDER_UNCONFIGURED' | 'FAILED';
        provider: string;
        retryable: boolean;
        timestamp: string;
        messageId?: string;
        error?: string;
    }>;
}
export declare const emailService: EmailService;
//# sourceMappingURL=EmailService.d.ts.map