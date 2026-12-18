export declare const EXPECTED_ONNX_CHECKSUMS: {
    readonly yunet: "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4";
    readonly sface: "2b0e941e6f16cc048c20aee0c8e31f569118f65d702914540f7bfdc14048d78a";
};
export interface BiometricInferenceServiceOptions {
    modelDirs?: string[];
    expectedChecksums?: {
        yunet: string;
        sface: string;
    };
}
export interface FaceBoundingBox {
    x: number;
    y: number;
    width: number;
    height: number;
    confidence: number;
}
export interface FaceLandmarks {
    rightEye: {
        x: number;
        y: number;
    };
    leftEye: {
        x: number;
        y: number;
    };
    noseTip: {
        x: number;
        y: number;
    };
    rightMouthCorner: {
        x: number;
        y: number;
    };
    leftMouthCorner: {
        x: number;
        y: number;
    };
}
export interface DetectedFace {
    boundingBox: FaceBoundingBox;
    landmarks: FaceLandmarks;
    confidence: number;
}
export interface AlignmentQuality {
    isAligned: boolean;
    rollDegrees: number;
    yawRatio: number;
    reason?: string;
}
export type FaceSelectionMode = 'STRICT_SINGLE_TARGET' | 'NEAREST_FOREGROUND_ONLY';
export interface NearestFaceEvaluation {
    status: 'SINGLE_TARGET_OK' | 'NEAREST_FOREGROUND_SELECTED' | 'NO_FACE_DETECTED' | 'MULTIPLE_FACES_DETECTED' | 'BACKGROUND_OR_DISTANT_FACE_REJECTED';
    selectedFace: DetectedFace | null;
    rankedByArea: DetectedFace[];
    backgroundFacesIgnored: number;
    nearestFaceAreaPx: number;
    nearestFaceWidthPx: number;
    reason?: string;
}
export declare function evaluateNearestAndSingleFacePolicy(faces: DetectedFace[], options?: {
    selectionMode?: FaceSelectionMode;
    minForegroundWidthPx?: number;
    maxBackgroundAreaRatio?: number;
    minDominantWidthPx?: number;
}): NearestFaceEvaluation;
export interface BiometricDetectionResult {
    faces: DetectedFace[];
    faceCount: number;
    topFace?: DetectedFace;
    alignment?: AlignmentQuality;
    selectionEvaluation?: NearestFaceEvaluation;
    embedding?: number[];
    latencyMs: number;
    modelVersion: string;
}
export declare function checkAlignmentQuality(landmarks: FaceLandmarks): AlignmentQuality;
export interface BiometricReadinessSnapshot {
    ready: boolean;
    state: 'READY' | 'LOADING' | 'UNAVAILABLE';
    statusCode: 200 | 503;
    code: 'BIOMETRIC_READY' | 'BIOMETRIC_MODEL_LOADING' | 'BIOMETRIC_MODEL_UNAVAILABLE';
    message: string;
    models: string[];
    initializedAt: string | null;
}
export declare class BiometricInferenceService {
    private static instance;
    private ort;
    private yunetSession;
    private sfaceSession;
    private isLoaded;
    private isInitializing;
    private initPromise;
    private loadError;
    private publicLoadError;
    private initializedAt;
    private readonly customModelDirs?;
    private readonly expectedChecksums;
    constructor(options?: BiometricInferenceServiceOptions);
    static getInstance(): BiometricInferenceService;
    private releaseSessionSafely;
    private disposeTensorSafely;
    private disposeOutputTensorsSafely;
    initialize(): Promise<boolean>;
    waitForReadiness(maxWaitMs?: number): Promise<BiometricReadinessSnapshot>;
    getReadinessSnapshot(): BiometricReadinessSnapshot;
    isReady(): boolean;
    getLoadError(): string | null;
    private ensureReady;
    private decodeAndNormalizeImage;
    /**
     * Run YuNet face detection on a pre-decoded Jimp image. Fails closed when ONNX runtime/models are unavailable.
     */
    detectFacesFromImage(img: any): Promise<DetectedFace[]>;
    /**
     * Run YuNet face detection on an image buffer (JPEG/PNG). Fails closed when ONNX runtime/models are unavailable.
     */
    detectFacesFromBuffer(buffer: Buffer): Promise<DetectedFace[]>;
    /**
     * Extract 128-D L2-normalized SFace embedding from detected face crop.
     * Fails closed if ONNX session or inference fails.
     */
    extractEmbedding(buffer: Buffer, face: DetectedFace, preloadedImg?: any): Promise<number[]>;
    /**
     * End-to-end detection, nearest/single-target face selection, alignment verification,
     * and 128-D embedding extraction using single-pass Jimp image decoding.
     */
    processImage(buffer: Buffer, options?: {
        selectionMode?: FaceSelectionMode;
    }): Promise<BiometricDetectionResult>;
}
export declare const biometricInferenceService: BiometricInferenceService;
//# sourceMappingURL=BiometricInferenceService.d.ts.map