import { Router } from 'express';
import { GetFaceTemplatesUseCase } from '../../application/use-cases/index.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission, isMilkBuyerActor } from '../middleware/authorize.js';
import { Aes256GcmBiometricEncryptor } from '../../infrastructure/security/Aes256GcmBiometricEncryptor.js';
import { PostgresCustomerRepository } from '../../infrastructure/repositories/PostgresCustomerRepository.js';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { biometricInferenceService } from '../../infrastructure/services/BiometricInferenceService.js';
import { DomainError } from '../../domain/errors/index.js';
import { logger } from '../../shared/logger/index.js';
import { accountDeletionService } from '../../application/services/AccountDeletionService.js';
import { resolveStaffCenterScope } from '../middleware/centerScope.js';
const router = Router();
const getFaceTemplates = new GetFaceTemplatesUseCase();
const encryptor = new Aes256GcmBiometricEncryptor();
const customerRepo = new PostgresCustomerRepository();
function computeCosineSimilarity(vecA, vecB) {
    if (vecA.length !== vecB.length || vecA.length === 0)
        return 0;
    let dotProduct = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < vecA.length; i++) {
        dotProduct += vecA[i] * vecB[i];
        normA += vecA[i] * vecA[i];
        normB += vecB[i] * vecB[i];
    }
    const denom = Math.sqrt(normA) * Math.sqrt(normB);
    return denom === 0 || !Number.isFinite(denom) ? 0 : dotProduct / denom;
}
// 1. Get Dairy-Scoped Face Templates (Encrypted + Decrypted for Authorized Terminals)
router.get('/face/templates', authenticate, authorizePermission('customers:read', 'customers:identify_face', 'biometrics:manage'), async (req, res, next) => {
    try {
        const headerOrgId = req.headers['x-dairy-tenant-id'] ||
            req.headers['x-dairy-id'] ||
            req.headers['x-organization-id'];
        const queryOrgId = req.query['organizationId'] || req.query['dairyId'];
        const requestedOrgId = queryOrgId || headerOrgId;
        if (requestedOrgId && req.user?.organizationId && requestedOrgId !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({
                success: false,
                error: 'Cross-dairy template query blocked.',
            });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrgId || req.user?.organizationId)
            : req.user?.organizationId;
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'Dairy context (organizationId) is required.' });
            return;
        }
        // Only filter by centerId if explicitly provided in query parameters!
        // Kiosks serve all patrons belonging to the dairy tenant.
        const centerId = req.query['centerId'];
        const templates = await getFaceTemplates.execute({ organizationId, centerId });
        // Decrypt embeddings for authorized terminal local matching cache
        const formatted = templates.map((t) => {
            let embedding = null;
            if (!t.modelVersionId) {
                logger.warn({ customerId: t.customerId }, '[identity.routes] Skipping template lacking authoritative modelVersionId.');
            }
            else {
                try {
                    embedding = encryptor.decrypt128DimEmbedding(t.encryptedPayload.encryptedData, t.encryptedPayload.iv, t.encryptedPayload.authTag, t.customerId, t.modelVersionId);
                }
                catch (decErr) {
                    logger.warn({ customerId: t.customerId, err: decErr?.message }, '[identity.routes] Template decryption failed.');
                }
            }
            return {
                templateId: t.templateId,
                customerId: t.customerId,
                globalCustomerId: t.globalCustomerId,
                organizationId,
                dairyId: organizationId,
                centerId: t.centerId || null,
                customerCode: t.farmerCode,
                farmerCode: t.farmerCode,
                fullName: t.fullName,
                modelVersionId: t.modelVersionId,
                modelName: t.modelName,
                modelVersion: t.modelVersion,
                dimension: t.dimension,
                metric: t.metric,
                threshold: t.threshold,
                enrollmentStatus: t.enrollmentStatus || 'ACTIVE',
                templateVersion: 1,
                revocationVersion: t.updatedAt ? new Date(t.updatedAt).getTime() : 1,
                updatedAt: t.updatedAt || new Date().toISOString(),
                embedding,
                status: 'ACTIVE',
            };
        });
        res.json({ success: true, count: formatted.length, data: formatted });
    }
    catch (err) {
        next(err);
    }
});
// 1b. Biometric ONNX Model Readiness Endpoint (YuNet + SFace Warmup & Health)
router.get('/face/readiness', authenticate, async (_req, res) => {
    if (biometricInferenceService.isReady()) {
        const snap = biometricInferenceService.getReadinessSnapshot();
        res.status(200).json({
            success: true,
            ready: true,
            status: snap.code,
            code: snap.code,
            models: snap.models,
            initializedAt: snap.initializedAt,
            message: snap.message,
        });
        return;
    }
    const snap = await biometricInferenceService.waitForReadiness(5000);
    if (snap.ready) {
        res.status(200).json({
            success: true,
            ready: true,
            status: snap.code,
            code: snap.code,
            models: snap.models,
            initializedAt: snap.initializedAt,
            message: snap.message,
        });
        return;
    }
    res.status(503).json({
        success: false,
        ready: false,
        status: snap.code,
        code: snap.code,
        retryable: true,
        models: snap.models,
        error: snap.message,
    });
});
// 2. Real Neural Inference Endpoint for Mobile & Kiosk (OpenCV YuNet + SFace INT8)
router.post('/face/detect-and-embed', authenticate, async (req, res, _next) => {
    try {
        if (isMilkBuyerActor(req.user)) {
            res.status(403).json({
                success: false,
                code: 'BIOMETRIC_FORBIDDEN',
                error: 'Milk Buyer accounts cannot access face biometric endpoints.',
            });
            return;
        }
        const { imageBase64 } = req.body;
        if (!imageBase64 || typeof imageBase64 !== 'string') {
            res.status(400).json({
                success: false,
                error: 'A valid base64 image string is required.',
            });
            return;
        }
        const cleanBase64 = imageBase64.replace(/^data:image\/[a-z]+;base64,/, '');
        const buffer = Buffer.from(cleanBase64, 'base64');
        const result = await biometricInferenceService.processImage(buffer);
        if (result.faceCount === 0) {
            res.json({
                success: true,
                faceCount: 0,
                status: 'NO_FACE_DETECTED',
                discreteStatus: 'NO_FACE_DETECTED',
                isAligned: false,
                message: 'No face detected in camera viewport.',
                fallbackMethods: ['RFID_CARD', 'MANUAL_SUPERVISOR_LOOKUP'],
                latencyMs: result.latencyMs,
            });
            return;
        }
        if (result.selectionEvaluation?.status === 'BACKGROUND_OR_DISTANT_FACE_REJECTED') {
            res.json({
                success: true,
                faceCount: result.faceCount,
                status: 'BACKGROUND_FACE_REJECTED',
                discreteStatus: 'BACKGROUND_FACE_REJECTED',
                rejectionReason: 'BACKGROUND_FACE_TOO_SMALL',
                isAligned: false,
                message: result.selectionEvaluation.reason ||
                    'Detected face is too small/distant (background face rejected).',
                fallbackMethods: ['RFID_CARD', 'MANUAL_SUPERVISOR_LOOKUP'],
                latencyMs: result.latencyMs,
            });
            return;
        }
        if (result.faceCount > 1 || result.selectionEvaluation?.status === 'MULTIPLE_FACES_DETECTED') {
            res.json({
                success: true,
                faceCount: result.faceCount,
                status: 'MULTIPLE_FACES_DETECTED',
                discreteStatus: 'MULTIPLE_FACES',
                isAligned: false,
                message: `Multiple faces (${result.faceCount}) detected. Only 1 person permitted.`,
                fallbackMethods: ['RFID_CARD', 'MANUAL_SUPERVISOR_LOOKUP'],
                latencyMs: result.latencyMs,
            });
            return;
        }
        const topFace = result.topFace;
        const alignment = result.alignment;
        if (!alignment?.isAligned) {
            res.json({
                success: true,
                faceCount: 1,
                status: 'FACE_MISALIGNED',
                discreteStatus: 'FACE_MISALIGNED',
                isAligned: false,
                reason: alignment?.reason || 'Face is tilted or misaligned.',
                boundingBox: topFace.boundingBox,
                landmarks: topFace.landmarks,
                latencyMs: result.latencyMs,
            });
            return;
        }
        res.json({
            success: true,
            faceCount: 1,
            status: 'FACE_DETECTED',
            discreteStatus: 'FACE_DETECTED',
            isAligned: true,
            boundingBox: topFace.boundingBox,
            landmarks: topFace.landmarks,
            confidence: topFace.confidence,
            embedding: result.embedding,
            modelVersion: result.modelVersion,
            latencyMs: result.latencyMs,
        });
    }
    catch (err) {
        logger.error({ err }, '[identity.routes] /face/detect-and-embed error');
        if (err instanceof DomainError) {
            _next(err);
            return;
        }
        res.status(400).json({
            success: false,
            faceCount: 0,
            isAligned: false,
            error: err?.message || 'Face biometric processing failed. Please ensure good lighting and face the camera directly.',
        });
    }
});
// 3. Online Dairy-Scoped Face Matching Endpoint
router.post('/face/match', authenticate, authorizePermission('customers:identify_face', 'biometrics:manage', 'customers:read', 'profile:view_own'), async (req, res, next) => {
    try {
        let { embedding, imageBase64, customerId: targetCustomerId } = req.body;
        // If imageBase64 is provided instead of pre-computed embedding, run inference
        if ((!embedding || !Array.isArray(embedding)) && imageBase64) {
            const cleanBase64 = imageBase64.replace(/^data:image\/[a-z]+;base64,/, '');
            const buffer = Buffer.from(cleanBase64, 'base64');
            const selectionMode = req.body?.selectionMode === 'NEAREST_FOREGROUND_ONLY'
                ? 'NEAREST_FOREGROUND_ONLY'
                : 'STRICT_SINGLE_TARGET';
            const infRes = await biometricInferenceService.processImage(buffer, { selectionMode });
            if (infRes.faceCount === 0) {
                res.json({
                    success: true,
                    isMatch: false,
                    matched: false,
                    status: 'NO_FACE_DETECTED',
                    matchStatus: 'NO_FACE_DETECTED',
                    rejectionReason: 'NO_FACE_IN_FRAME',
                    message: 'No face detected in submitted image.',
                    fallbackMethods: ['RFID_CARD', 'MANUAL_SUPERVISOR_LOOKUP'],
                });
                return;
            }
            if (infRes.selectionEvaluation?.status === 'BACKGROUND_OR_DISTANT_FACE_REJECTED') {
                res.json({
                    success: true,
                    isMatch: false,
                    matched: false,
                    status: 'BACKGROUND_FACE_REJECTED',
                    matchStatus: 'BACKGROUND_FACE_REJECTED',
                    rejectionReason: 'BACKGROUND_FACE_TOO_SMALL',
                    message: infRes.selectionEvaluation.reason ||
                        'Detected face is too small/distant (background face rejected).',
                    fallbackMethods: ['RFID_CARD', 'MANUAL_SUPERVISOR_LOOKUP'],
                });
                return;
            }
            if (infRes.selectionEvaluation?.status === 'MULTIPLE_FACES_DETECTED' ||
                (infRes.faceCount > 1 && infRes.selectionEvaluation?.status !== 'NEAREST_FOREGROUND_SELECTED')) {
                res.json({
                    success: true,
                    isMatch: false,
                    matched: false,
                    status: 'MULTIPLE_FACES_DETECTED',
                    matchStatus: 'MULTIPLE_FACES_DETECTED',
                    rejectionReason: 'MULTIPLE_FACES_IN_FRAME',
                    message: infRes.selectionEvaluation?.reason ||
                        'Multiple foreground faces detected.',
                    fallbackMethods: ['RFID_CARD', 'MANUAL_SUPERVISOR_LOOKUP'],
                });
                return;
            }
            if (!infRes.embedding) {
                res.json({
                    success: true,
                    isMatch: false,
                    matched: false,
                    status: 'FACE_MISALIGNED',
                    matchStatus: 'FACE_MISALIGNED',
                    rejectionReason: infRes.alignment?.reason || 'FACE_MISALIGNED',
                    fallbackMethods: ['RFID_CARD', 'MANUAL_SUPERVISOR_LOOKUP'],
                });
                return;
            }
            embedding = infRes.embedding;
        }
        if (!Array.isArray(embedding) || embedding.length !== 128 || !embedding.every((v) => typeof v === 'number' && Number.isFinite(v))) {
            res.status(400).json({
                success: false,
                code: 'INVALID_BIOMETRIC_EMBEDDING',
                error: 'A valid 128-dimensional Float32 embedding vector or imageBase64 is required for OpenCV SFace matching.',
            });
            return;
        }
        const headerOrgId = req.headers['x-dairy-tenant-id'] ||
            req.headers['x-dairy-id'] ||
            req.headers['x-organization-id'];
        const requestedOrgId = req.body.organizationId ||
            req.body.dairyId ||
            req.query['organizationId'] ||
            headerOrgId;
        if (requestedOrgId && req.user?.organizationId && requestedOrgId !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy face matching blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrgId || req.user?.organizationId)
            : req.user?.organizationId;
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'Dairy context (organizationId) is required.' });
            return;
        }
        // Do NOT restrict face matching across the dairy by operator centerId!
        // Milk collection kiosks accept any approved farmer of the dairy.
        const centerId = req.body.centerId || req.query['centerId'];
        const templates = await getFaceTemplates.execute({ organizationId, centerId });
        // Resolve authoritative recognition threshold from tenant DB model registry (no hardcoded magic number)
        let threshold = Number(templates[0]?.threshold);
        if (!Number.isFinite(threshold) || threshold <= 0 || threshold > 1) {
            const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
            const modelRes = await tenantDb.query(`SELECT recommended_threshold FROM face_model_versions WHERE model_version = 'sface_int8_2021dec' AND is_active = TRUE LIMIT 1;`);
            if (modelRes.rows.length === 0) {
                res.status(503).json({
                    success: false,
                    code: 'BIOMETRIC_MODEL_NOT_CONFIGURED',
                    error: 'No active SFace biometric model threshold is configured in tenant database.',
                });
                return;
            }
            threshold = Number(modelRes.rows[0].recommended_threshold);
        }
        // Resolve target customer if provided (e.g. from Customer App "Test Face" diagnostics)
        let resolvedTargetCustomerId = null;
        let resolvedTargetCustomer = null;
        let effectiveTargetId = targetCustomerId;
        if (isMilkBuyerActor(req.user)) {
            res.status(403).json({
                success: false,
                code: 'BIOMETRIC_FORBIDDEN',
                error: 'Milk Buyer accounts cannot access face verification endpoints.',
            });
            return;
        }
        if (req.user?.actorType === 'CUSTOMER' || req.user?.role === 'FARMER_CUSTOMER') {
            if (targetCustomerId &&
                targetCustomerId !== 'me' &&
                targetCustomerId !== req.user.userId &&
                targetCustomerId !== req.user.globalCustomerId) {
                res.status(403).json({ success: false, error: 'Cross-customer face verification blocked.' });
                return;
            }
            effectiveTargetId = req.user.userId || req.user.globalCustomerId;
        }
        if (effectiveTargetId) {
            const rawTargetId = effectiveTargetId === 'me'
                ? req.user?.userId || req.user?.globalCustomerId
                : effectiveTargetId;
            if (rawTargetId) {
                resolvedTargetCustomer = await customerRepo.findById(rawTargetId, organizationId);
                if (!resolvedTargetCustomer && req.user?.globalCustomerId && req.user.globalCustomerId !== rawTargetId) {
                    resolvedTargetCustomer = await customerRepo.findById(req.user.globalCustomerId, organizationId);
                }
                resolvedTargetCustomerId = resolvedTargetCustomer ? resolvedTargetCustomer.id : rawTargetId;
            }
        }
        if (resolvedTargetCustomerId) {
            // Check if target customer has an enrolled template
            const targetTemplate = templates.find((t) => t.customerId === resolvedTargetCustomerId ||
                t.globalCustomerId === targetCustomerId ||
                t.customerId === targetCustomerId);
            if (!targetTemplate) {
                res.json({
                    success: true,
                    matched: false,
                    isMatch: false,
                    status: 'ENROLLMENT_NOT_FOUND',
                    matchStatus: 'ENROLLMENT_NOT_FOUND',
                    matchResult: 'ENROLLMENT_NOT_FOUND',
                    rejectionReason: 'ENROLLMENT_NOT_FOUND',
                    message: 'No active face template enrolled for this customer in this dairy tenant database.',
                    threshold,
                });
                return;
            }
            // Decrypt and compare strictly against target customer's template (1:1 Verification)
            let sim = -1;
            if (targetTemplate.modelVersionId) {
                try {
                    const decrypted = encryptor.decrypt128DimEmbedding(targetTemplate.encryptedPayload.encryptedData, targetTemplate.encryptedPayload.iv, targetTemplate.encryptedPayload.authTag, targetTemplate.customerId, targetTemplate.modelVersionId);
                    sim = computeCosineSimilarity(embedding, decrypted);
                }
                catch (err) {
                    logger.warn({ customerId: targetTemplate.customerId, err: err?.message }, '[identity.routes] Decryption error for target template.');
                }
            }
            const isMatch = sim >= threshold;
            const confidenceScore = isMatch
                ? Math.min(99.9, Number((((sim - threshold) / (1.0 - threshold)) * 30 + 70).toFixed(1)))
                : Math.max(0, Number((sim * 50).toFixed(1)));
            if (isMatch) {
                const customer = resolvedTargetCustomer || await customerRepo.findById(targetTemplate.customerId, organizationId);
                res.json({
                    success: true,
                    isMatch: true,
                    matched: true,
                    status: 'FACE_MATCHED',
                    matchStatus: 'FACE_MATCHED',
                    matchResult: 'FACE_MATCHED',
                    farmerId: customer?.id || targetTemplate.customerId,
                    farmerCode: customer?.farmerCode || targetTemplate.farmerCode,
                    farmerName: customer?.fullName || targetTemplate.fullName,
                    matchedCustomer: customer ? customer.toJSON() : null,
                    similarity: Number(sim.toFixed(4)),
                    similarityScore: Number(sim.toFixed(4)),
                    confidenceScore,
                    threshold,
                });
                return;
            }
            else {
                res.json({
                    success: true,
                    isMatch: false,
                    matched: false,
                    status: 'FACE_NOT_MATCHED',
                    matchStatus: 'FACE_NOT_MATCHED',
                    matchResult: 'FACE_NOT_MATCHED',
                    rejectionReason: 'NO_MATCH_BELOW_THRESHOLD',
                    similarity: Number(sim.toFixed(4)),
                    similarityScore: Number(sim.toFixed(4)),
                    confidenceScore,
                    threshold,
                });
                return;
            }
        }
        // 1:N Recognition across all enrolled templates of the Dairy
        let bestScore = -1;
        let bestCustomerId = null;
        let secondBestScore = -1;
        let secondBestCustomerId = null;
        for (const t of templates) {
            if (!t.modelVersionId)
                continue;
            try {
                const decrypted = encryptor.decrypt128DimEmbedding(t.encryptedPayload.encryptedData, t.encryptedPayload.iv, t.encryptedPayload.authTag, t.customerId, t.modelVersionId);
                const sim = computeCosineSimilarity(embedding, decrypted);
                if (sim > bestScore) {
                    secondBestScore = bestScore;
                    secondBestCustomerId = bestCustomerId;
                    bestScore = sim;
                    bestCustomerId = t.customerId;
                }
                else if (sim > secondBestScore) {
                    secondBestScore = sim;
                    secondBestCustomerId = t.customerId;
                }
            }
            catch {
                // Continue
            }
        }
        // Candidate separation check (Ambiguity prevention):
        // If top two candidates both pass threshold and difference is less than 0.05, require supervisor review
        if (bestCustomerId && bestScore >= threshold) {
            if (secondBestCustomerId && secondBestScore >= threshold && (bestScore - secondBestScore) < 0.05) {
                res.json({
                    success: true,
                    isMatch: false,
                    matched: false,
                    status: 'AMBIGUOUS_MATCH',
                    matchStatus: 'AMBIGUOUS_MATCH',
                    matchResult: 'REVIEW_REQUIRED',
                    rejectionReason: 'AMBIGUOUS_SEPARATION_BELOW_MARGIN',
                    similarity: Number(bestScore.toFixed(4)),
                    secondBestSimilarity: Number(secondBestScore.toFixed(4)),
                    confidenceScore: Math.min(99.9, Number((((bestScore - threshold) / (1.0 - threshold)) * 30 + 70).toFixed(1))),
                    threshold,
                    message: 'Multiple matching candidate profiles detected with narrow separation margin. Operator review or RFID required.',
                });
                return;
            }
            const customer = await customerRepo.findById(bestCustomerId, organizationId);
            if (customer && customer.organizationId === organizationId) {
                const confidenceScore = Math.min(99.9, Number((((bestScore - threshold) / (1.0 - threshold)) * 30 + 70).toFixed(1)));
                res.json({
                    success: true,
                    isMatch: true,
                    matched: true,
                    status: 'FACE_MATCHED',
                    matchStatus: 'FACE_MATCHED',
                    matchResult: 'FACE_MATCHED',
                    farmerId: customer.id,
                    farmerCode: customer.farmerCode,
                    farmerName: customer.fullName,
                    matchedCustomer: customer.toJSON(),
                    similarity: Number(bestScore.toFixed(4)),
                    similarityScore: Number(bestScore.toFixed(4)),
                    confidenceScore,
                    threshold,
                });
                return;
            }
        }
        const matchStatus = targetCustomerId && targetCustomerId !== 'me' ? 'FACE_NOT_MATCHED' : 'UNKNOWN_PERSON';
        res.json({
            success: true,
            isMatch: false,
            matched: false,
            status: matchStatus,
            matchStatus,
            matchResult: matchStatus,
            matchedCustomer: null,
            similarity: Number(bestScore.toFixed(4)),
            similarityScore: Number(bestScore.toFixed(4)),
            confidenceScore: Math.max(0, Number((bestScore * 50).toFixed(1))),
            threshold,
            rejectionReason: templates.length === 0 ? 'NO_TEMPLATES' : 'NO_MATCH_BELOW_THRESHOLD',
            fallbackMethods: ['RFID_CARD', 'MANUAL_SUPERVISOR_LOOKUP'],
        });
    }
    catch (err) {
        next(err);
    }
});
// 4. Dairy Admin Biometric Lifecycle - Real Database Query (Metadata Only, ZERO Raw Vectors)
router.get('/face/enrollments', authenticate, authorizePermission('customers:read', 'biometrics:manage'), async (req, res, next) => {
    try {
        let organizationId = req.user.organizationId;
        const queryOrgId = req.query['organizationId'];
        const headerOrgId = req.headers['x-dairy-tenant-id'] || req.headers['x-dairy-id'];
        if (req.user?.role !== 'SUPER_ADMIN') {
            if ((queryOrgId && queryOrgId !== organizationId) || (headerOrgId && headerOrgId !== organizationId)) {
                res.status(403).json({
                    success: false,
                    error: 'Cross-dairy query blocked: Cannot access face enrollments of another dairy.',
                });
                return;
            }
        }
        else {
            organizationId = queryOrgId || headerOrgId || organizationId;
        }
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'Dairy context (organizationId) is required' });
            return;
        }
        const client = await tenantDbManager.getStrictTenantDb(organizationId);
        const query = `
      SELECT 
        fe.id,
        fe.customer_id,
        fe.quality_score,
        fe.status,
        fe.enrolled_at,
        fe.enrolled_by,
        fe.device_id,
        fe.erased_at,
        fe.erasure_reason,
        c.farmer_code,
        c.full_name,
        c.organization_id,
        fmv.model_name,
        fmv.model_version,
        u.full_name AS enrolled_by_name
      FROM face_enrollments fe
      JOIN customers c ON c.id = fe.customer_id
      LEFT JOIN face_model_versions fmv ON fmv.id = fe.model_version_id
      LEFT JOIN users u ON u.id = fe.enrolled_by
      WHERE c.organization_id = $1
      ORDER BY fe.enrolled_at DESC;
    `;
        const result = await client.query(query, [organizationId]);
        const consentByCustomer = new Map();
        if (result.rows.length > 0) {
            const custIds = Array.from(new Set(result.rows.map((r) => r.customer_id)));
            const placeholders = custIds.map((_, idx) => `$${idx + 1}`).join(', ');
            const consentRes = await client.query(`SELECT DISTINCT ON (customer_id)
           customer_id,
           consent_granted,
           recorded_at,
           revoked_at
         FROM customer_consent_records
         WHERE customer_id IN (${placeholders})
           AND consent_type = 'BIOMETRIC_FACE_ENROLLMENT'
         ORDER BY customer_id, recorded_at DESC;`, custIds);
            for (const cr of consentRes.rows) {
                const isActiveConsent = Boolean(cr.consent_granted) && !cr.revoked_at;
                consentByCustomer.set(cr.customer_id, {
                    agreed: isActiveConsent,
                    timestamp: cr.recorded_at ? new Date(cr.recorded_at).toISOString() : null,
                });
            }
        }
        // Note: ZERO raw vectors (Float32/INT8 embeddings) are included here
        const records = result.rows.map((row) => {
            let uiStatus = 'APPROVED';
            if (row.status === 'REVOKED' || row.status === 'PERMANENTLY_ERASED') {
                uiStatus = 'REVOKED';
            }
            else if (row.status === 'SUPERSEDED') {
                uiStatus = 'RE_ENROLL_REQUESTED';
            }
            const rawQuality = row.quality_score !== null && row.quality_score !== undefined ? Number(row.quality_score) : null;
            const quality = rawQuality !== null && Number.isFinite(rawQuality)
                ? Math.min(100, Math.round(rawQuality <= 1 ? rawQuality * 100 : rawQuality))
                : null;
            const enrolledAtIso = row.enrolled_at ? new Date(row.enrolled_at).toISOString() : null;
            const modelLabel = row.model_name && row.model_version
                ? `${row.model_name} (${row.model_version})`
                : (row.model_version || row.model_name || null);
            const operatorLabel = row.enrolled_by_name || row.enrolled_by || null;
            const consentInfo = consentByCustomer.get(row.customer_id);
            return {
                id: row.id,
                customerId: row.customer_id,
                customerCode: row.farmer_code || null,
                customerName: row.full_name || null,
                dairyId: row.organization_id,
                status: uiStatus,
                modelName: row.model_name || null,
                modelVersion: modelLabel,
                templateVersion: row.model_version || null,
                consentGiven: consentInfo ? consentInfo.agreed : false,
                consentTimestamp: consentInfo?.timestamp || enrolledAtIso,
                qualityScore: quality,
                deviceId: row.device_id || null,
                enrolledAt: enrolledAtIso,
                approvedAt: enrolledAtIso,
                approvedBy: operatorLabel,
                revokedAt: row.erased_at ? new Date(row.erased_at).toISOString() : undefined,
                revocationReason: row.erasure_reason || undefined,
                auditLogs: enrolledAtIso
                    ? [
                        {
                            timestamp: enrolledAtIso,
                            action: uiStatus === 'REVOKED' ? 'ENROLLMENT_REVOKED' : 'ENROLLMENT_RECORDED',
                            operator: operatorLabel,
                            note: quality !== null ? `Quality score ${quality}%, encrypted with AES-256-GCM` : 'Encrypted with AES-256-GCM',
                        },
                    ]
                    : [],
            };
        });
        res.json({ success: true, count: records.length, data: records });
    }
    catch (err) {
        next(err);
    }
});
// 4. Request Face Re-enrollment
router.post('/face/enrollments/:id/re-enroll', authenticate, authorizePermission('biometrics:manage', 'customers:update'), async (req, res, next) => {
    try {
        const { id } = req.params;
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (req.user?.organizationId || req.headers['x-dairy-id'])
            : req.user?.organizationId;
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'Dairy context (organizationId) is required' });
            return;
        }
        const client = await tenantDbManager.getStrictTenantDb(organizationId);
        const updRes = await client.query(`UPDATE face_enrollments
         SET status = 'SUPERSEDED'
         WHERE id = $1
           AND customer_id IN (SELECT id FROM customers WHERE organization_id = $2)
         RETURNING id;`, [id, organizationId]);
        if (updRes.rows.length === 0) {
            res.status(404).json({ success: false, error: 'Face enrollment not found in authorized dairy' });
            return;
        }
        res.json({ success: true, message: 'Re-enrollment requested successfully' });
    }
    catch (err) {
        next(err);
    }
});
// 5. Revoke Face Biometric Template
router.post('/face/enrollments/:id/revoke', authenticate, authorizePermission('biometrics:manage', 'customers:update'), async (req, res, next) => {
    try {
        const { id } = req.params;
        const enrollmentId = Array.isArray(id) ? id[0] : id;
        const { reason } = req.body;
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (req.user?.organizationId || req.headers['x-dairy-id'])
            : req.user?.organizationId;
        if (!enrollmentId || !organizationId) {
            res.status(400).json({ success: false, error: 'Dairy context (organizationId) is required' });
            return;
        }
        const centerScope = req.user?.actorType === 'STAFF'
            ? await resolveStaffCenterScope(req, {
                organizationId,
                allowSuperAdmin: true,
            })
            : { isOrganizationWide: true, allowedCenterIds: [] };
        await accountDeletionService.revokeFaceEnrollmentHardened({
            enrollmentId,
            organizationId,
            actorUserId: req.user.userId,
            actorRole: req.user.role,
            actorCenterIds: centerScope.allowedCenterIds,
            isOrgWideActor: centerScope.isOrganizationWide,
            reason,
            ipAddress: req.ip,
        });
        res.json({ success: true, message: 'Face enrollment revoked and biometric templates purged from active terminals' });
    }
    catch (err) {
        next(err);
    }
});
export const identityRoutes = router;
//# sourceMappingURL=identity.routes.js.map