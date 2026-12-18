import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { accountDeletionService, DDFARM_INTERNAL_SLA_NOTE, GOOGLE_PLAY_DELETION_POLICY_NOTE, } from '../../application/services/AccountDeletionService.js';
const router = Router();
const publicDeletionLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: () => (process.env['NODE_ENV'] === 'test' ? 500 : 12),
    message: {
        success: false,
        errorCode: 'TOO_MANY_REQUESTS',
        error: 'Too many account deletion requests from this IP. Please try again in a minute.',
    },
    standardHeaders: true,
    legacyHeaders: false,
});
// 1. Policy metadata (non-sensitive compliance disclosures)
router.get('/policy', (_req, res) => {
    res.json({
        success: true,
        data: {
            appName: 'DDFarm',
            externalWebDeletionSupported: true,
            reinstallRequired: false,
            verificationMethod: 'OTP_VERIFIED',
            googlePlayPolicyNote: GOOGLE_PLAY_DELETION_POLICY_NOTE,
            slaTargetNote: DDFARM_INTERNAL_SLA_NOTE,
            internalSlaTargetDays: 30,
            supportContactEmail: 'd.farm.expart@gmail.com',
        },
    });
});
// 2. Request OTP for external web deletion or status lookup (strictly anti-enumeration, zero OTP/PII leak)
router.post('/otp/request', publicDeletionLimiter, async (req, res, next) => {
    try {
        const mobileNumber = String(req.body?.mobileNumber || '').trim();
        const action = String(req.body?.action || 'SUBMIT').trim().toUpperCase() === 'STATUS' ? 'STATUS' : 'SUBMIT';
        const result = await accountDeletionService.requestPublicDeletionOtp({
            mobileNumber,
            action,
            ipAddress: req.ip,
        });
        res.status(200).json(result);
    }
    catch (err) {
        next(err);
    }
});
// 3. Submit OTP-verified external deletion request (no app reinstall required, duplicate-idempotent, sanitized output)
router.post('/requests', publicDeletionLimiter, async (req, res, next) => {
    try {
        const mobileNumber = String(req.body?.mobileNumber || '').trim();
        const otp = String(req.body?.otp || '').trim();
        const scope = typeof req.body?.scope === 'string' ? req.body.scope : 'FULL_ACCOUNT';
        const dairyHint = typeof req.body?.dairyHint === 'string' ? req.body.dairyHint : undefined;
        const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
        const data = await accountDeletionService.submitPublicVerifiedDeletionRequest({
            mobileNumber,
            otp,
            scope,
            dairyHint,
            reason,
            ipAddress: req.ip,
        });
        res.status(data.isDuplicate ? 200 : 201).json({
            success: true,
            data,
        });
    }
    catch (err) {
        next(err);
    }
});
// 4. Verify & check deletion request status without leaking other users or PII
router.post('/status', publicDeletionLimiter, async (req, res, next) => {
    try {
        const referenceCode = String(req.body?.referenceCode || '').trim();
        const mobileNumber = String(req.body?.mobileNumber || '').trim();
        const otp = String(req.body?.otp || '').trim();
        const data = await accountDeletionService.lookupPublicDeletionStatus({
            referenceCode,
            mobileNumber,
            otp,
        });
        res.status(200).json({
            success: true,
            data,
        });
    }
    catch (err) {
        next(err);
    }
});
export const publicDeletionRoutes = router;
//# sourceMappingURL=publicDeletion.routes.js.map