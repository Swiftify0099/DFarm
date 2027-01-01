import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  Alert,
  ScrollView,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import {
  DFARM_COLORS,
  DFARM_TYPOGRAPHY,
  DFARM_RADIUS,
  DFARM_SHADOWS,
  ClayCard,
  ClayButton,
  ClayBadge,
  ClayHeader,
} from '../../design-system';
import { apiClient } from '../../services/api-client';
import { useRegistration } from '../../features/registration/useRegistration';
import {
  clearFaceEnrollmentSessionSamples,
  createFaceEnrollmentSessionState,
  createIdempotencyKey,
  executeFaceEnrollmentRegistration,
  REQUIRED_FACE_SAMPLES,
  waitForBackendFaceReadiness,
} from '../../features/registration/faceEnrollmentService';
import { FaceOvalGuide, CameraPermissionIllustration } from '../../assets/vectors/BiometricAssets';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import { extractApiErrorMessage } from '../../utils/apiError';

export default function FaceEnrollScreen() {
  const router = useRouter();
  const { t } = useCustomerTranslation();
  const params = useLocalSearchParams<{
    dairyId?: string;
    dairyName?: string;
    fullName?: string;
    village?: string;
    milkSupplyType?: 'COW' | 'BUFFALO' | 'BOTH';
    mobileNumber?: string;
    bankName?: string;
    accountNumber?: string;
    confirmAccountNumber?: string;
    ifscCode?: string;
    accountHolderName?: string;
  }>();

  const [permission, requestPermission] = useCameraPermissions();
  const { register, isRegistering } = useRegistration();

  const [readinessState, setReadinessState] = useState<'checking' | 'ready' | 'loading' | 'unavailable'>('checking');
  const [readinessError, setReadinessError] = useState<string | null>(null);
  const [verifiedSampleCount, setVerifiedSampleCount] = useState(0);
  const [isCapturing, setIsCapturing] = useState(false);
  const [isSkipping, setIsSkipping] = useState(false);
  const [progress, setProgress] = useState(0);
  const skipIdempotencyKeyRef = useRef<string>(createIdempotencyKey('REG-SKIP'));
  const [statusMessage, setStatusMessage] = useState(() => t('onbFaceDefaultPrompt'));
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [faceDetected, setFaceDetected] = useState(true);

  const cameraRef = useRef<any>(null);
  const enrollmentSessionRef = useRef(createFaceEnrollmentSessionState());
  const isMountedRef = useRef(true);

  const checkBackendModelReadiness = async () => {
    setReadinessState('checking');
    setReadinessError(null);
    // Light health prewarm while verifying real ONNX readiness on backend
    apiClient.get('/health/live').catch(() => {});

    const result = await waitForBackendFaceReadiness(apiClient, {
      maxAttempts: 2,
      maxWaitMs: 12000,
      baseDelayMs: 1000,
    });

    if (!isMountedRef.current) return;

    if (result.ready) {
      enrollmentSessionRef.current.readinessConfirmed = true;
      setReadinessState('ready');
      setReadinessError(null);
    } else if (result.code === 'BIOMETRIC_MODEL_LOADING' || result.code === 'SERVER_WARMING_UP') {
      enrollmentSessionRef.current.readinessConfirmed = false;
      setReadinessState('loading');
      setReadinessError(result.message);
    } else {
      enrollmentSessionRef.current.readinessConfirmed = false;
      setReadinessState('unavailable');
      setReadinessError(result.message);
    }
  };

  useEffect(() => {
    isMountedRef.current = true;
    void checkBackendModelReadiness();
    return () => {
      isMountedRef.current = false;
      clearFaceEnrollmentSessionSamples(enrollmentSessionRef.current);
    };
  }, []);

  useEffect(() => {
    // Discard partial face samples whenever selected dairy changes
    clearFaceEnrollmentSessionSamples(enrollmentSessionRef.current);
    setVerifiedSampleCount(0);
    setErrorMessage(null);
  }, [params.dairyId]);

  const handleCaptureAndEnroll = async () => {
    setErrorMessage(null);
    setIsCapturing(true);
    setProgress(Math.max(5, Math.round((enrollmentSessionRef.current.verifiedSamples.length / REQUIRED_FACE_SAMPLES) * 80)));

    try {
      const bankDetails =
        params.accountNumber && params.ifscCode
          ? {
              bankName: params.bankName || 'Cooperative Bank',
              accountNumber: params.accountNumber,
              confirmAccountNumber: params.confirmAccountNumber || params.accountNumber,
              ifscCode: params.ifscCode,
              accountHolderName: params.accountHolderName || params.fullName || 'Registered Farmer',
            }
          : undefined;

      const registrationResult = await executeFaceEnrollmentRegistration({
        session: enrollmentSessionRef.current,
        camera: cameraRef.current,
        api: apiClient,
        register,
        registrationInput: {
          selectedDairyId: params.dairyId,
          fullName: params.fullName,
          village: params.village,
          mobileNumber: params.mobileNumber,
          milkSupplyType: params.milkSupplyType,
          bankDetails,
        },
        onProgressDetail: (detail) => {
          setVerifiedSampleCount(detail.verifiedCount);
          if (detail.phase === 'READINESS') {
            setReadinessState('loading');
          } else if (detail.phase !== 'COMPLETED') {
            setReadinessState('ready');
          }
        },
        onStatus: (message, pct) => {
          setStatusMessage(message);
          setProgress(pct);
        },
      });

      setVerifiedSampleCount(REQUIRED_FACE_SAMPLES);

      // Only transition on genuine server-confirmed registration + biometric success
      router.replace({
        pathname: '/(onboarding)/pending-approval',
        params: {
          dairyName: params.dairyName || 'DFarm Cooperative Society',
          farmerName: params.fullName || 'Registered Farmer',
          customerId: registrationResult.customerUuid,
        },
      });
    } catch (err: any) {
      setVerifiedSampleCount(enrollmentSessionRef.current.verifiedSamples.length);
      if (err?.code === 'BIOMETRIC_MODEL_UNAVAILABLE') {
        setReadinessState('unavailable');
      } else if (err?.code === 'BIOMETRIC_MODEL_LOADING' || err?.code === 'SERVER_WARMING_UP') {
        setReadinessState('loading');
      }

      const baseMsg = extractApiErrorMessage(err, t('onbFaceFailFallback'));
      const refSuffix = err?.correlationId ? ` [Ref: ${err.correlationId}]` : '';
      const msg = `${baseMsg}${refSuffix}`;

      setErrorMessage(msg);
      setStatusMessage(
        enrollmentSessionRef.current.verifiedSamples.length > 0
          ? t('onbFaceResumeStatusMsg', {
              count: enrollmentSessionRef.current.verifiedSamples.length,
              total: REQUIRED_FACE_SAMPLES,
            })
          : t('onbFaceCaptureFailShort')
      );
      Alert.alert(t('onbFaceRegErrorAlertTitle'), msg, [
        { text: t('commonCancel'), style: 'cancel' },
        { text: t('dashboardRetryBtn'), onPress: () => handleCaptureAndEnroll() },
      ]);
    } finally {
      setIsCapturing(false);
    }
  };

  const handleSkipFaceEnrollment = async () => {
    if (isSkipping || isCapturing || isRegistering) return;
    setErrorMessage(null);
    setIsSkipping(true);
    try {
      const bankDetails =
        params.accountNumber && params.ifscCode
          ? {
              bankName: params.bankName || 'Cooperative Bank',
              accountNumber: params.accountNumber,
              confirmAccountNumber: params.confirmAccountNumber || params.accountNumber,
              ifscCode: params.ifscCode,
              accountHolderName: params.accountHolderName || params.fullName || 'Registered Farmer',
            }
          : undefined;

      const registrationResult = await register({
        selectedDairyId: params.dairyId || '',
        fullName: params.fullName || '',
        village: params.village || '',
        mobileNumber: params.mobileNumber,
        milkSupplyType: params.milkSupplyType || 'COW',
        biometricConsent: false,
        bankDetails,
        skipFaceEnrollment: true,
        idempotencyKey: skipIdempotencyKeyRef.current,
      });

      router.replace({
        pathname: '/(onboarding)/pending-approval',
        params: {
          dairyId: params.dairyId || '',
          dairyName: params.dairyName || 'DFarm Cooperative Society',
          farmerName: params.fullName || 'Registered Farmer',
          customerId: registrationResult.customerUuid,
          faceSkipped: 'true',
        },
      });
    } catch (err: any) {
      const msg = extractApiErrorMessage(err, t('commonLoadErrorMsg'));
      setErrorMessage(msg);
      Alert.alert(t('onbFaceRegErrorAlertTitle'), msg);
    } finally {
      setIsSkipping(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <ClayHeader
        title={t('onbFaceHeaderTitle')}
        subtitle={t('onbFaceNavSub')}
        onBack={() => router.back()}
      />

      {/* Step Progress Tracker */}
      <View style={styles.progressContainer}>
        <View style={styles.stepTrack}>
          <View style={styles.stepActiveBar} />
        </View>
        <View style={styles.stepLabelsRow}>
          <Text style={styles.stepCompletedLabel}>✓ {t('onbRegStep1Personal')}</Text>
          <Text style={styles.stepActiveLabel}>{t('onbRegStep2Biometric')}</Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Model Status Pill */}
        <View style={styles.modelStatusRow}>
          <ClayBadge
            label={
              readinessState === 'ready'
                ? t('onbFaceEngineActive', {
                    count: verifiedSampleCount,
                    total: REQUIRED_FACE_SAMPLES,
                  })
                : readinessState === 'checking'
                ? t('onbFaceEngineChecking')
                : readinessState === 'loading'
                ? t('onbFaceEngineLoading')
                : t('onbFaceEngineUnavailable')
            }
            variant={
              readinessState === 'ready'
                ? 'success'
                : readinessState === 'unavailable'
                ? 'error'
                : 'pending'
            }
          />
          {readinessState !== 'ready' && readinessState !== 'checking' && !isCapturing && (
            <ClayButton
              title={t('onbFaceRetryEngineBtn')}
              onPress={() => void checkBackendModelReadiness()}
              variant="outline"
              size="sm"
              style={{ marginTop: 8 }}
            />
          )}
        </View>

        {/* Live Camera Viewport Frame with Tactile Clay Bezel */}
        <View style={styles.cameraFrameBezel}>
          <View style={styles.cameraViewport}>
            {permission?.granted ? (
              <CameraView
                ref={cameraRef}
                style={StyleSheet.absoluteFill}
                facing="front"
              />
            ) : (
              <View style={styles.permissionContainer}>
                <CameraPermissionIllustration size={80} />
                <Text style={styles.permissionTitle}>{t('onbFaceCamAccessTitle')}</Text>
                <Text style={styles.permissionSubtitle}>
                  {t('onbFaceCamAccessDesc')}
                </Text>
                <ClayButton
                  title={t('onbFaceGrantPermBtn')}
                  onPress={requestPermission}
                  variant="primary"
                  size="md"
                  style={styles.permissionBtn}
                />
              </View>
            )}

            {/* Tactile Face Scanning Reticle Overlay */}
            {permission?.granted && (
              <View style={styles.reticleOverlay} pointerEvents="none">
                <FaceOvalGuide width={230} height={290} isAligned={faceDetected} />
              </View>
            )}

            {/* Instruction Banner at Viewport Bottom */}
            <View style={styles.statusToast}>
              <View style={styles.statusToastDot} />
              <Text style={styles.statusToastText}>{statusMessage}</Text>
            </View>
          </View>
        </View>

        {/* Error Notification */}
        {(errorMessage || (readinessState === 'unavailable' && readinessError)) && (
          <View style={styles.errorContainer}>
            <Text style={styles.errorText}>
              ⚠️ {errorMessage || readinessError}
            </Text>
            <ClayButton
              title={
                verifiedSampleCount > 0 && verifiedSampleCount < REQUIRED_FACE_SAMPLES
                  ? t('onbFaceResumeBtn', {
                      count: verifiedSampleCount,
                      total: REQUIRED_FACE_SAMPLES,
                    })
                  : t('onbFaceRetryCaptureBtn')
              }
              onPress={handleCaptureAndEnroll}
              variant="outline"
              size="sm"
              style={{ marginTop: 8 }}
            />
          </View>
        )}

        {/* Biometric Guidance & Submission Card */}
        <ClayCard variant="raised" style={styles.guidanceCard}>
          <View style={styles.tipsSection}>
            <View style={styles.tipItem}>
              <Text style={styles.tipBullet}>•</Text>
              <Text style={styles.tipText}>
                {t('onbFaceTipDaylight')}
              </Text>
            </View>
            <View style={styles.tipItem}>
              <Text style={styles.tipBullet}>•</Text>
              <Text style={styles.tipText}>
                {t('onbFaceTipNoMask')}
              </Text>
            </View>
            <View style={styles.tipItem}>
              <Text style={styles.tipBullet}>•</Text>
              <Text style={styles.tipText}>
                {t('onbFaceTipSinglePerson')}
              </Text>
            </View>
          </View>

          {/* Processing Progress Bar */}
          {isCapturing && (
            <View style={styles.progressSection}>
              <View style={styles.progressRow}>
                <ActivityIndicator size="small" color={DFARM_COLORS.primaryOrange} />
                <Text style={styles.progressText}>
                  {statusMessage} ({progress}%)
                </Text>
              </View>
              <View style={styles.progressBarTrack}>
                <View style={[styles.progressBarFill, { width: `${progress}%` }]} />
              </View>
            </View>
          )}

          <ClayButton
            title={
              isCapturing
                ? t('onbFaceProcessingBtn')
                : !permission?.granted
                ? t('onbFaceGrantPermBtn')
                : verifiedSampleCount > 0 && verifiedSampleCount < REQUIRED_FACE_SAMPLES
                ? t('onbFaceResumeBtn', {
                    count: verifiedSampleCount,
                    total: REQUIRED_FACE_SAMPLES,
                  })
                : readinessState === 'checking' || readinessState === 'loading'
                ? t('onbFaceWaitEngineBtn')
                : t('onbFaceCaptureSubmitBtn')
            }
            onPress={
              !permission?.granted
                ? requestPermission
                : handleCaptureAndEnroll
            }
            loading={isCapturing || (isRegistering && !isSkipping)}
            disabled={isCapturing || isSkipping || isRegistering}
            variant="primary"
            style={styles.captureBtn}
          />

          <Text style={styles.skipHintText}>{t('onbFaceSkipHint')}</Text>
          <ClayButton
            title={isSkipping ? t('onbFaceSkipSubmittingBtn') : t('onbFaceSkipBtn')}
            onPress={handleSkipFaceEnrollment}
            loading={isSkipping}
            disabled={isCapturing || isSkipping || isRegistering}
            variant="outline"
            style={styles.skipBtn}
          />
        </ClayCard>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: DFARM_COLORS.primaryCream,
  },
  progressContainer: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 4,
  },
  stepTrack: {
    height: 4,
    backgroundColor: DFARM_COLORS.border,
    borderRadius: 2,
    overflow: 'hidden',
    marginBottom: 6,
  },
  stepActiveBar: {
    width: '100%',
    height: '100%',
    backgroundColor: DFARM_COLORS.primaryOrange,
  },
  stepLabelsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  stepCompletedLabel: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: '#2E7D32',
    fontWeight: '700',
  },
  stepActiveLabel: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: DFARM_COLORS.primaryOrange,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    paddingBottom: 28,
  },
  modelStatusRow: {
    alignItems: 'center',
    marginBottom: 12,
  },
  cameraFrameBezel: {
    borderRadius: DFARM_RADIUS.xl,
    padding: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: DFARM_COLORS.border,
    ...DFARM_SHADOWS.clayCard,
    marginBottom: 16,
  },
  cameraViewport: {
    width: '100%',
    height: 340,
    borderRadius: DFARM_RADIUS.lg,
    overflow: 'hidden',
    backgroundColor: '#1E1A17',
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  reticleOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusToast: {
    position: 'absolute',
    bottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(33, 27, 24, 0.78)',
    paddingVertical: 7,
    paddingHorizontal: 16,
    borderRadius: DFARM_RADIUS.pill,
    gap: 8,
    maxWidth: '90%',
  },
  statusToastDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: DFARM_COLORS.primaryOrange,
  },
  statusToastText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: '#FFFFFF',
    fontWeight: '600',
    textAlign: 'center',
  },
  permissionContainer: {
    alignItems: 'center',
    padding: 24,
    backgroundColor: DFARM_COLORS.surfaceInset,
    width: '100%',
    height: '100%',
    justifyContent: 'center',
  },
  permissionTitle: {
    ...DFARM_TYPOGRAPHY.h2,
    color: DFARM_COLORS.primaryText,
    marginTop: 14,
    marginBottom: 6,
    textAlign: 'center',
  },
  permissionSubtitle: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.secondaryText,
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 18,
  },
  permissionBtn: {
    minWidth: 180,
  },
  errorContainer: {
    backgroundColor: '#FFF8F8',
    borderColor: '#FFCDD2',
    borderWidth: 1,
    borderRadius: DFARM_RADIUS.sm,
    padding: 12,
    marginBottom: 14,
  },
  errorText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.error,
    fontWeight: '600',
  },
  guidanceCard: {
    padding: 18,
  },
  tipsSection: {
    gap: 6,
    marginBottom: 16,
  },
  tipItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  tipBullet: {
    color: DFARM_COLORS.primaryOrange,
    fontSize: 16,
    lineHeight: 18,
    fontWeight: '800',
  },
  tipText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.secondaryText,
    lineHeight: 18,
    flex: 1,
  },
  progressSection: {
    backgroundColor: DFARM_COLORS.surfaceInset,
    padding: 12,
    borderRadius: DFARM_RADIUS.sm,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: DFARM_COLORS.border,
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 8,
  },
  progressText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.primaryText,
    fontWeight: '600',
  },
  progressBarTrack: {
    height: 6,
    backgroundColor: DFARM_COLORS.border,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: DFARM_COLORS.primaryOrange,
  },
  captureBtn: {
    marginTop: 4,
  },
  skipHintText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.secondaryText,
    textAlign: 'center',
    marginTop: 12,
    lineHeight: 17,
  },
  skipBtn: {
    marginTop: 8,
  },
});
