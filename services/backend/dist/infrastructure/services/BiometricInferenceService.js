import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
// @ts-ignore
import Jimp from 'jimp-compact';
import { DomainError, DomainValidationError } from '../../domain/errors/index.js';
export const EXPECTED_ONNX_CHECKSUMS = {
    yunet: '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4',
    sface: '2b0e941e6f16cc048c20aee0c8e31f569118f65d702914540f7bfdc14048d78a',
};
export function evaluateNearestAndSingleFacePolicy(faces, options = {}) {
    if (!faces || faces.length === 0) {
        return {
            status: 'NO_FACE_DETECTED',
            selectedFace: null,
            rankedByArea: [],
            backgroundFacesIgnored: 0,
            nearestFaceAreaPx: 0,
            nearestFaceWidthPx: 0,
            reason: 'No face detected in camera frame.',
        };
    }
    const rankedByArea = [...faces].sort((a, b) => {
        const areaA = a.boundingBox.width * a.boundingBox.height;
        const areaB = b.boundingBox.width * b.boundingBox.height;
        if (areaB !== areaA)
            return areaB - areaA;
        return b.confidence - a.confidence;
    });
    const nearest = rankedByArea[0];
    const nearestFaceAreaPx = Math.round(nearest.boundingBox.width * nearest.boundingBox.height);
    const nearestFaceWidthPx = Math.round(nearest.boundingBox.width);
    const minWidth = options.minForegroundWidthPx ?? 48;
    if (nearest.boundingBox.width < minWidth) {
        return {
            status: 'BACKGROUND_OR_DISTANT_FACE_REJECTED',
            selectedFace: null,
            rankedByArea,
            backgroundFacesIgnored: faces.length,
            nearestFaceAreaPx,
            nearestFaceWidthPx,
            reason: `Nearest detected face (${nearestFaceWidthPx}px wide) is too small/distant (background face rejected; move closer to kiosk camera).`,
        };
    }
    if (rankedByArea.length === 1) {
        return {
            status: 'SINGLE_TARGET_OK',
            selectedFace: nearest,
            rankedByArea,
            backgroundFacesIgnored: 0,
            nearestFaceAreaPx,
            nearestFaceWidthPx,
        };
    }
    const selectionMode = options.selectionMode ?? 'STRICT_SINGLE_TARGET';
    if (selectionMode === 'NEAREST_FOREGROUND_ONLY') {
        const maxBgRatio = options.maxBackgroundAreaRatio ?? 0.2;
        const minDominantWidth = options.minDominantWidthPx ?? 72;
        const competingForegroundFaces = rankedByArea.slice(1).filter((candidate) => {
            const candidateArea = candidate.boundingBox.width * candidate.boundingBox.height;
            return candidateArea > nearestFaceAreaPx * maxBgRatio;
        });
        if (nearest.boundingBox.width >= minDominantWidth && competingForegroundFaces.length === 0) {
            return {
                status: 'NEAREST_FOREGROUND_SELECTED',
                selectedFace: nearest,
                rankedByArea,
                backgroundFacesIgnored: rankedByArea.length - 1,
                nearestFaceAreaPx,
                nearestFaceWidthPx,
                reason: `Selected nearest foreground face (${nearestFaceWidthPx}px) and ignored ${rankedByArea.length - 1} distant background face(s).`,
            };
        }
    }
    return {
        status: 'MULTIPLE_FACES_DETECTED',
        selectedFace: null,
        rankedByArea,
        backgroundFacesIgnored: 0,
        nearestFaceAreaPx,
        nearestFaceWidthPx,
        reason: `Multiple faces (${rankedByArea.length}) detected in foreground. Ask others to step back or use RFID/manual supervisor fallback.`,
    };
}
function computeIoU(b1, b2) {
    const x1 = Math.max(b1.x, b2.x);
    const y1 = Math.max(b1.y, b2.y);
    const x2 = Math.min(b1.x + b1.w, b2.x + b2.w);
    const y2 = Math.min(b1.y + b1.h, b2.y + b2.h);
    const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
    const union = b1.w * b1.h + b2.w * b2.h - inter;
    return union > 0 ? inter / union : 0;
}
function nonMaxSuppression(boxes, iouThreshold = 0.4) {
    boxes.sort((a, b) => b.score - a.score);
    const selected = [];
    const active = new Array(boxes.length).fill(true);
    for (let i = 0; i < boxes.length; i++) {
        if (!active[i])
            continue;
        selected.push(boxes[i]);
        for (let j = i + 1; j < boxes.length; j++) {
            if (!active[j])
                continue;
            if (computeIoU(boxes[i], boxes[j]) > iouThreshold) {
                active[j] = false;
            }
        }
    }
    return selected;
}
export function checkAlignmentQuality(landmarks) {
    const { rightEye, leftEye, noseTip, rightMouthCorner, leftMouthCorner } = landmarks;
    const dy = leftEye.y - rightEye.y;
    const dx = leftEye.x - rightEye.x;
    const eyeDist = Math.hypot(dx, dy);
    if (eyeDist < 20) {
        return {
            isAligned: false,
            rollDegrees: 0,
            yawRatio: 0,
            reason: 'Face is too far from camera or resolution is too low.',
        };
    }
    const rollDegrees = Math.abs(Math.atan2(dy, dx) * (180 / Math.PI));
    if (rollDegrees > 18) {
        return {
            isAligned: false,
            rollDegrees,
            yawRatio: 0,
            reason: `Head tilt detected (${rollDegrees.toFixed(1)}°). Please hold head upright.`,
        };
    }
    const eyeMidX = (rightEye.x + leftEye.x) / 2;
    const yawOffset = Math.abs(noseTip.x - eyeMidX);
    const yawRatio = yawOffset / eyeDist;
    if (yawRatio > 0.45) {
        return {
            isAligned: false,
            rollDegrees,
            yawRatio,
            reason: 'Head turned sideways. Please look directly at the camera.',
        };
    }
    const mouthMidY = (rightMouthCorner.y + leftMouthCorner.y) / 2;
    if (mouthMidY <= noseTip.y) {
        return {
            isAligned: false,
            rollDegrees,
            yawRatio,
            reason: 'Vertical face misalignment detected. Please position face straight.',
        };
    }
    return {
        isAligned: true,
        rollDegrees,
        yawRatio,
    };
}
export class BiometricInferenceService {
    static instance = null;
    ort = null;
    yunetSession = null;
    sfaceSession = null;
    isLoaded = false;
    isInitializing = false;
    initPromise = null;
    loadError = null;
    publicLoadError = null;
    initializedAt = null;
    customModelDirs;
    expectedChecksums;
    constructor(options) {
        this.customModelDirs = options?.modelDirs;
        this.expectedChecksums = options?.expectedChecksums ?? EXPECTED_ONNX_CHECKSUMS;
    }
    static getInstance() {
        if (!BiometricInferenceService.instance) {
            BiometricInferenceService.instance = new BiometricInferenceService();
        }
        return BiometricInferenceService.instance;
    }
    async releaseSessionSafely(session) {
        if (!session || typeof session.release !== 'function')
            return;
        try {
            await session.release();
        }
        catch {
            // Ignore cleanup errors on partially initialized ONNX sessions
        }
    }
    disposeTensorSafely(tensor) {
        if (!tensor || typeof tensor.dispose !== 'function')
            return;
        try {
            tensor.dispose();
        }
        catch {
            // Ignore already-disposed tensor handles
        }
    }
    disposeOutputTensorsSafely(outputs) {
        if (!outputs || typeof outputs !== 'object')
            return;
        for (const value of Object.values(outputs)) {
            this.disposeTensorSafely(value);
        }
    }
    async initialize() {
        if (this.isReady())
            return true;
        if (this.initPromise) {
            return this.initPromise;
        }
        this.isInitializing = true;
        this.initPromise = (async () => {
            try {
                await this.releaseSessionSafely(this.yunetSession);
                await this.releaseSessionSafely(this.sfaceSession);
                this.yunetSession = null;
                this.sfaceSession = null;
                this.isLoaded = false;
                this.ort = await import('onnxruntime-node');
                if (this.ort.env) {
                    this.ort.env.logLevel = 'error';
                }
                const cwd = process.cwd();
                let moduleDir = '';
                try {
                    const { fileURLToPath } = await import('node:url');
                    moduleDir = path.dirname(fileURLToPath(import.meta.url));
                }
                catch { }
                const possibleDirs = this.customModelDirs ?? [
                    path.resolve(cwd, 'services/backend/assets/models'),
                    path.resolve(cwd, 'assets/models'),
                    path.resolve(cwd, 'apps/dfarm-customer-app/assets/models'),
                    path.resolve(cwd, '../dfarm-customer-app/assets/models'),
                    path.resolve(cwd, 'apps/dfarm-collection-app/public/models'),
                    path.resolve(cwd, '../assets/models'),
                    path.resolve(cwd, '../../assets/models'),
                    ...(moduleDir
                        ? [
                            path.resolve(moduleDir, '../../../assets/models'),
                            path.resolve(moduleDir, '../../../../assets/models'),
                            path.resolve(moduleDir, '../../../../apps/dfarm-customer-app/assets/models'),
                            path.resolve(moduleDir, '../../../../apps/dfarm-collection-app/public/models'),
                        ]
                        : []),
                ];
                let yunetPath = '';
                let sfacePath = '';
                for (const d of possibleDirs) {
                    const y = path.join(d, 'face_detection_yunet_2023mar.onnx');
                    const s = path.join(d, 'face_recognition_sface_2021dec_int8.onnx');
                    if (fs.existsSync(y) && fs.existsSync(s)) {
                        yunetPath = y;
                        sfacePath = s;
                        break;
                    }
                }
                if (!yunetPath || !sfacePath) {
                    this.loadError = `ONNX model binaries not found in asset locations (checked: ${possibleDirs.join(', ')}).`;
                    this.publicLoadError = 'Face biometric ONNX models are missing or not deployed on the server.';
                    console.warn(`[BiometricInferenceService] ${this.loadError}`);
                    this.isLoaded = false;
                    return false;
                }
                const verifySha256 = (filePath, expectedSha256, label) => {
                    const digest = crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex').toLowerCase();
                    if (digest !== expectedSha256.toLowerCase()) {
                        throw new Error(`${label} ONNX integrity verification failed.`);
                    }
                };
                verifySha256(yunetPath, this.expectedChecksums.yunet, 'YuNet');
                verifySha256(sfacePath, this.expectedChecksums.sface, 'SFace');
                const yunetSession = await this.ort.InferenceSession.create(yunetPath, { logSeverityLevel: 3 });
                try {
                    const sfaceSession = await this.ort.InferenceSession.create(sfacePath, { logSeverityLevel: 3 });
                    this.yunetSession = yunetSession;
                    this.sfaceSession = sfaceSession;
                }
                catch (sfaceErr) {
                    await this.releaseSessionSafely(yunetSession);
                    throw sfaceErr;
                }
                this.loadError = null;
                this.publicLoadError = null;
                this.initializedAt = new Date().toISOString();
                this.isLoaded = true;
                return true;
            }
            catch (err) {
                await this.releaseSessionSafely(this.yunetSession);
                await this.releaseSessionSafely(this.sfaceSession);
                this.yunetSession = null;
                this.sfaceSession = null;
                this.initializedAt = null;
                this.isLoaded = false;
                this.loadError = err?.message || 'Failed to initialize ONNX Runtime inference sessions.';
                this.publicLoadError = err?.message?.includes('integrity verification')
                    ? 'Face biometric model integrity check failed on the server.'
                    : 'Face biometric inference service failed to initialize. Please retry.';
                console.warn(`[BiometricInferenceService] ONNX session initialization notice: ${this.loadError}`);
                return false;
            }
            finally {
                this.isInitializing = false;
                this.initPromise = null;
            }
        })();
        return this.initPromise;
    }
    async waitForReadiness(maxWaitMs = 5000) {
        if (this.isReady()) {
            return this.getReadinessSnapshot();
        }
        const activeInit = this.initialize();
        if (maxWaitMs > 0) {
            let timer = null;
            await Promise.race([
                activeInit,
                new Promise((resolve) => {
                    timer = setTimeout(resolve, maxWaitMs);
                }),
            ]);
            if (timer)
                clearTimeout(timer);
        }
        else {
            await activeInit;
        }
        return this.getReadinessSnapshot();
    }
    getReadinessSnapshot() {
        if (this.isReady()) {
            return {
                ready: true,
                state: 'READY',
                statusCode: 200,
                code: 'BIOMETRIC_READY',
                message: 'Biometric face detection and embedding models are ready.',
                models: ['YuNet-2023mar', 'SFace-2021dec-INT8'],
                initializedAt: this.initializedAt,
            };
        }
        if (this.isInitializing) {
            return {
                ready: false,
                state: 'LOADING',
                statusCode: 503,
                code: 'BIOMETRIC_MODEL_LOADING',
                message: 'Face biometric ONNX models are loading. Please wait and retry shortly.',
                models: ['YuNet-2023mar', 'SFace-2021dec-INT8'],
                initializedAt: null,
            };
        }
        return {
            ready: false,
            state: 'UNAVAILABLE',
            statusCode: 503,
            code: 'BIOMETRIC_MODEL_UNAVAILABLE',
            message: this.publicLoadError ||
                'Face biometric ONNX models are currently unavailable. Please retry shortly.',
            models: ['YuNet-2023mar', 'SFace-2021dec-INT8'],
            initializedAt: null,
        };
    }
    isReady() {
        return this.isLoaded && this.yunetSession !== null && this.sfaceSession !== null;
    }
    getLoadError() {
        return this.publicLoadError || this.loadError;
    }
    async ensureReady(unavailableMessage) {
        if (!this.isReady()) {
            await this.initialize();
        }
        if (!this.isReady()) {
            throw new DomainError(this.publicLoadError || unavailableMessage, 'BIOMETRIC_MODEL_UNAVAILABLE', 503);
        }
    }
    async decodeAndNormalizeImage(buffer) {
        if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
            throw new DomainValidationError('Invalid image buffer for biometric detection: empty or non-buffer payload.');
        }
        let img;
        try {
            img = await Jimp.read(buffer);
        }
        catch (imgErr) {
            throw new DomainValidationError(`Invalid image buffer for biometric detection: ${imgErr?.message || 'unreadable image'}`);
        }
        const origW = img?.bitmap?.width;
        const origH = img?.bitmap?.height;
        if (!Number.isFinite(origW) || !Number.isFinite(origH) || origW <= 0 || origH <= 0) {
            throw new DomainValidationError('Invalid image dimensions for biometric detection.');
        }
        // Downscale oversized captures (>1024px) to protect memory/CPU while preserving >640px YuNet and >112px SFace fidelity.
        if (origW > 1024 || origH > 1024) {
            const maxDim = Math.max(origW, origH);
            const scale = 1024 / maxDim;
            img.resize(Math.max(1, Math.round(origW * scale)), Math.max(1, Math.round(origH * scale)));
        }
        return img;
    }
    /**
     * Run YuNet face detection on a pre-decoded Jimp image. Fails closed when ONNX runtime/models are unavailable.
     */
    async detectFacesFromImage(img) {
        await this.ensureReady('Biometric ONNX face detection models are unavailable.');
        const origW = img?.bitmap?.width;
        const origH = img?.bitmap?.height;
        if (!Number.isFinite(origW) || !Number.isFinite(origH) || origW <= 0 || origH <= 0) {
            throw new DomainValidationError('Invalid image provided for biometric face detection.');
        }
        if (origW < 40 || origH < 40) {
            return [];
        }
        try {
            // Rescale to 640x640 planar BGR Float32
            const resized = img.clone().resize(640, 640);
            const w = 640;
            const h = 640;
            const tensorData = new Float32Array(3 * w * h);
            const rOffset = 2 * w * h;
            const gOffset = 1 * w * h;
            const bOffset = 0 * w * h;
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    const idx = (y * w + x) * 4;
                    const r = resized.bitmap.data[idx];
                    const g = resized.bitmap.data[idx + 1];
                    const b = resized.bitmap.data[idx + 2];
                    const pixelIdx = y * w + x;
                    tensorData[bOffset + pixelIdx] = b;
                    tensorData[gOffset + pixelIdx] = g;
                    tensorData[rOffset + pixelIdx] = r;
                }
            }
            const tensor = new this.ort.Tensor('float32', tensorData, [1, 3, 640, 640]);
            let results;
            const candidates = [];
            try {
                results = await this.yunetSession.run({ [this.yunetSession.inputNames[0]]: tensor });
                const scaleX = origW / 640;
                const scaleY = origH / 640;
                for (const s of [8, 16, 32]) {
                    const cls = results?.[`cls_${s}`]?.data;
                    const obj = results?.[`obj_${s}`]?.data;
                    const bbox = results?.[`bbox_${s}`]?.data;
                    const kps = results?.[`kps_${s}`]?.data;
                    if (!cls || !obj || !bbox || !kps)
                        continue;
                    const cols = 640 / s;
                    for (let i = 0; i < cls.length; i++) {
                        const score = Math.sqrt(Math.max(0, cls[i]) * Math.max(0, obj[i]));
                        if (score >= 0.6) {
                            const row = Math.floor(i / cols);
                            const col = i % cols;
                            const px = col * s;
                            const py = row * s;
                            const cx = px + bbox[i * 4] * s;
                            const cy = py + bbox[i * 4 + 1] * s;
                            const bw = Math.exp(bbox[i * 4 + 2]) * s;
                            const bh = Math.exp(bbox[i * 4 + 3]) * s;
                            const left = (cx - bw / 2) * scaleX;
                            const top = (cy - bh / 2) * scaleY;
                            const width = bw * scaleX;
                            const height = bh * scaleY;
                            const landmarks = {
                                rightEye: { x: (px + kps[i * 10] * s) * scaleX, y: (py + kps[i * 10 + 1] * s) * scaleY },
                                leftEye: { x: (px + kps[i * 10 + 2] * s) * scaleX, y: (py + kps[i * 10 + 3] * s) * scaleY },
                                noseTip: { x: (px + kps[i * 10 + 4] * s) * scaleX, y: (py + kps[i * 10 + 5] * s) * scaleY },
                                rightMouthCorner: { x: (px + kps[i * 10 + 6] * s) * scaleX, y: (py + kps[i * 10 + 7] * s) * scaleY },
                                leftMouthCorner: { x: (px + kps[i * 10 + 8] * s) * scaleX, y: (py + kps[i * 10 + 9] * s) * scaleY },
                            };
                            candidates.push({ x: left, y: top, w: width, h: height, score, landmarks });
                        }
                    }
                }
            }
            finally {
                this.disposeTensorSafely(tensor);
                this.disposeOutputTensorsSafely(results);
            }
            const nmsResults = nonMaxSuppression(candidates, 0.4);
            return nmsResults.map((c) => ({
                boundingBox: {
                    x: Math.round(c.x),
                    y: Math.round(c.y),
                    width: Math.round(c.w),
                    height: Math.round(c.h),
                    confidence: Number(c.score.toFixed(4)),
                },
                landmarks: {
                    rightEye: { x: Math.round(c.landmarks.rightEye.x), y: Math.round(c.landmarks.rightEye.y) },
                    leftEye: { x: Math.round(c.landmarks.leftEye.x), y: Math.round(c.landmarks.leftEye.y) },
                    noseTip: { x: Math.round(c.landmarks.noseTip.x), y: Math.round(c.landmarks.noseTip.y) },
                    rightMouthCorner: { x: Math.round(c.landmarks.rightMouthCorner.x), y: Math.round(c.landmarks.rightMouthCorner.y) },
                    leftMouthCorner: { x: Math.round(c.landmarks.leftMouthCorner.x), y: Math.round(c.landmarks.leftMouthCorner.y) },
                },
                confidence: Number(c.score.toFixed(4)),
            }));
        }
        catch (err) {
            if (err instanceof DomainError)
                throw err;
            throw new DomainError(`YuNet ONNX inference failed: ${err?.message || 'runtime error'}`, 'BIOMETRIC_MODEL_UNAVAILABLE', 503);
        }
    }
    /**
     * Run YuNet face detection on an image buffer (JPEG/PNG). Fails closed when ONNX runtime/models are unavailable.
     */
    async detectFacesFromBuffer(buffer) {
        await this.ensureReady('Biometric ONNX face detection models are unavailable.');
        const img = await this.decodeAndNormalizeImage(buffer);
        return this.detectFacesFromImage(img);
    }
    /**
     * Extract 128-D L2-normalized SFace embedding from detected face crop.
     * Fails closed if ONNX session or inference fails.
     */
    async extractEmbedding(buffer, face, preloadedImg) {
        await this.ensureReady('Biometric ONNX SFace embedding model is unavailable.');
        const img = preloadedImg || (await this.decodeAndNormalizeImage(buffer));
        try {
            const origW = img.bitmap.width;
            const origH = img.bitmap.height;
            const box = face.boundingBox;
            const margin = 0.15;
            const cropX = Math.max(0, Math.floor(box.x - box.width * margin));
            const cropY = Math.max(0, Math.floor(box.y - box.height * margin));
            const cropW = Math.min(origW - cropX, Math.ceil(box.width * (1 + 2 * margin)));
            const cropH = Math.min(origH - cropY, Math.ceil(box.height * (1 + 2 * margin)));
            const faceCrop = img.clone().crop(cropX, cropY, Math.max(16, cropW), Math.max(16, cropH)).resize(112, 112);
            const sfaceTensorData = new Float32Array(3 * 112 * 112);
            const srOff = 2 * 112 * 112;
            const sgOff = 1 * 112 * 112;
            const sbOff = 0 * 112 * 112;
            for (let y = 0; y < 112; y++) {
                for (let x = 0; x < 112; x++) {
                    const idx = (y * 112 + x) * 4;
                    const r = faceCrop.bitmap.data[idx];
                    const g = faceCrop.bitmap.data[idx + 1];
                    const b = faceCrop.bitmap.data[idx + 2];
                    const pIdx = y * 112 + x;
                    sfaceTensorData[sbOff + pIdx] = b;
                    sfaceTensorData[sgOff + pIdx] = g;
                    sfaceTensorData[srOff + pIdx] = r;
                }
            }
            const sfaceTensor = new this.ort.Tensor('float32', sfaceTensorData, [1, 3, 112, 112]);
            let sfaceRes;
            let rawVec;
            try {
                sfaceRes = await this.sfaceSession.run({ [this.sfaceSession.inputNames[0]]: sfaceTensor });
                rawVec = Array.from(sfaceRes[this.sfaceSession.outputNames[0]].data);
            }
            finally {
                this.disposeTensorSafely(sfaceTensor);
                this.disposeOutputTensorsSafely(sfaceRes);
            }
            if (rawVec.length !== 128) {
                throw new DomainError(`SFace ONNX produced unexpected embedding length ${rawVec.length} (expected 128).`, 'BIOMETRIC_MODEL_UNAVAILABLE', 503);
            }
            let sumSq = 0;
            for (const v of rawVec) {
                sumSq += v * v;
            }
            const norm = Math.sqrt(sumSq);
            if (norm <= 0 || !Number.isFinite(norm)) {
                throw new DomainError('SFace ONNX produced degenerate zero-norm embedding.', 'BIOMETRIC_MODEL_UNAVAILABLE', 503);
            }
            return rawVec.map((v) => v / norm);
        }
        catch (err) {
            if (err instanceof DomainError)
                throw err;
            throw new DomainError(`SFace ONNX embedding extraction failed: ${err?.message || 'runtime error'}`, 'BIOMETRIC_MODEL_UNAVAILABLE', 503);
        }
    }
    /**
     * End-to-end detection, nearest/single-target face selection, alignment verification,
     * and 128-D embedding extraction using single-pass Jimp image decoding.
     */
    async processImage(buffer, options = {}) {
        const startTime = Date.now();
        await this.ensureReady('Biometric ONNX face detection models are unavailable.');
        const img = await this.decodeAndNormalizeImage(buffer);
        const detectedFaces = await this.detectFacesFromImage(img);
        const selectionEvaluation = evaluateNearestAndSingleFacePolicy(detectedFaces, {
            selectionMode: options.selectionMode ?? 'STRICT_SINGLE_TARGET',
        });
        if (!selectionEvaluation.selectedFace) {
            return {
                faces: selectionEvaluation.rankedByArea,
                faceCount: detectedFaces.length,
                topFace: selectionEvaluation.rankedByArea[0],
                selectionEvaluation,
                latencyMs: Date.now() - startTime,
                modelVersion: 'YuNet-2023mar + SFace-2021dec-INT8',
            };
        }
        const topFace = selectionEvaluation.selectedFace;
        const alignment = checkAlignmentQuality(topFace.landmarks);
        let embedding;
        if (alignment.isAligned) {
            embedding = await this.extractEmbedding(buffer, topFace, img);
        }
        return {
            faces: selectionEvaluation.rankedByArea,
            faceCount: selectionEvaluation.status === 'NEAREST_FOREGROUND_SELECTED' ? 1 : detectedFaces.length,
            topFace,
            alignment,
            selectionEvaluation,
            embedding,
            latencyMs: Date.now() - startTime,
            modelVersion: 'YuNet-2023mar + SFace-2021dec-INT8',
        };
    }
}
export const biometricInferenceService = BiometricInferenceService.getInstance();
//# sourceMappingURL=BiometricInferenceService.js.map