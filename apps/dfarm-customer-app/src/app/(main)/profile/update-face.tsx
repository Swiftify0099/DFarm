import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  Alert,
  ScrollView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import {
  DFARM_COLORS,
  DFARM_TYPOGRAPHY,
  DFARM_RADIUS,
  DFARM_SHADOWS,
  ClayCard,
  ClayBadge,
  ClayButton,
  ClayHeader,
} from '../../../design-system';
import { apiClient } from '../../../services/api-client';
import { useProfile } from '../../../features/profile/useProfile';
import {
  clearFaceUpdateSessionSamples,
  createFaceUpdateSessionState,
  executeFaceBiometricUpdate,
  REQUIRED_FACE_SAMPLES,
  waitForBackendFaceReadiness,
} from '../../../features/registration/faceEnrollmentService';
import {
  FaceOvalGuide,
  BiometricSuccessBadge,
  CameraPermissionIllustration,
} from '../../../assets/vectors/BiometricAssets';
import { useCustomerTranslation } from '../../../features/i18n/useCustomerLanguage';

export default function UpdateFaceScreen() {
  const router = useRouter();
  const { t } = useCustomerTranslation();
  const [permission, requestPermission] = useCameraPermissions();
  const { profile, updateFace, isUpdatingFace } = useProfile();
  const [readinessState, setReadinessState] = useState<'checking' | 'ready' | 'loading' | 'unavailable'>('checking');
  const [verifiedSampleCount, setVerifiedSampleCount] = useState(0);
  const [isCapturing, setIsCapturing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [success, setSuccess] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState(() => t('onbFaceDefaultPrompt'));
  const cameraRef = useRef<any>(null);
  const updateSessionRef = useRef(createFaceUpdateSessionState());
  const isMountedRef = useRef(true);

  // Verify real backend ONNX model readiness cleanly without faking ready state on failure
  useEffect(() => {
    isMountedRef.current = true;
    async function checkReadiness() {
      // Pre-warm backend immediately when opening face update screen
      apiClient.get('/health/live').catch(() => {});
      const result = await waitForBackendFaceReadiness(apiClient, {
        maxAttempts: 2,
        maxWaitMs: 12000,
        baseDelayMs: 1000,
      });
      if (!isMountedRef.current) return;
      if (result.ready) {
        updateSessionRef.current.readinessConfirmed = true;
        setReadinessState('ready');
      } else if (result.code === 'BIOMETRIC_MODEL_LOADING' || result.code === 'SERVER_WARMING_UP') {
        setReadinessState('loading');
      } else {
        setReadinessState('unavailable');
      }
    }
    void checkReadiness();
    return () => {
      isMountedRef.current = false;
      clearFaceUpdateSessionSamples(updateSessionRef.current);
    };
  }, []);

  const handleUpdate = async () => {
    // FIX: If camera permission not yet granted, request it first instead of silently failing.
    if (!permission?.granted) {
      await requestPermission();
      return;
    }

    setErrorMessage(null);
    setIsCapturing(true);
    setProgress(Math.max(5, Math.round((updateSessionRef.current.verifiedSamples.length / REQUIRED_FACE_SAMPLES) * 80)));
    setStatusMessage(t('onbFaceEngineChecking'));

    try {
      await executeFaceBiometricUpdate({
        session: updateSessionRef.current,
        camera: cameraRef.current,
        api: apiClient,
        updateFace,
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
      setSuccess(true);
    } catch (err: any) {
      setVerifiedSampleCount(updateSessionRef.current.verifiedSamples.length);
      if (err?.code === 'BIOMETRIC_MODEL_UNAVAILABLE') {
        setReadinessState('unavailable');
      } else if (err?.code === 'BIOMETRIC_MODEL_LOADING' || err?.code === 'SERVER_WARMING_UP') {
        setReadinessState('loading');
      }

      const backendMsg =
        err?.response?.data?.error?.message ||
        (typeof err?.response?.data?.error === 'string' ? err.response.data.error : null) ||
        err?.response?.data?.message;
      const baseMsg =
        (typeof backendMsg === 'string' && backendMsg.trim()) ||
        err?.message ||
        t('onbFaceFailFallback');
      const refSuffix = err?.correlationId ? ` [Ref: ${err.correlationId}]` : '';
      const msg = `${baseMsg}${refSuffix}`;

      setErrorMessage(msg);
      setStatusMessage(
        updateSessionRef.current.verifiedSamples.length > 0
          ? t('onbFaceResumeStatusMsg', {
              count: updateSessionRef.current.verifiedSamples.length,
              total: REQUIRED_FACE_SAMPLES,
            })
          : msg
      );
      Alert.alert(t('farmerFaceUpdateAlertTitle'), msg, [
        { text: t('commonCancel'), style: 'cancel' },
        { text: t('dashboardRetryBtn'), onPress: () => handleUpdate() },
      ]);
    } finally {
      setIsCapturing(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <ClayHeader
        title={t('farmerFaceUpdateHeader')}
        subtitle={t('farmerFaceUpdateSubHeader')}
        onBack={() => router.back()}
      />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Version Notice Card */}
        <ClayCard variant="highlight" style={styles.versionCard}>
          <View style={styles.versionHeader}>
            <Text style={styles.versionTitle}>{t('farmerFaceVersionTitle')}</Text>
            <ClayBadge
              label={profile?.biometricStatus?.version || 'v1.0 (YuNet + SFace INT8)'}
              variant="sage"
            />
          </View>
          <Text style={styles.versionDesc}>
            {t('farmerFaceVersionDesc')}
          </Text>
        </ClayCard>

        {/* Live Camera Viewport Frame with Tactile Bezel */}
        <View style={styles.cameraFrameBezel}>
          <View style={styles.cameraBox}>
            {permission?.granted ? (
              <CameraView
                ref={cameraRef}
                style={StyleSheet.absoluteFill}
                facing="front"
              />
            ) : (
              <View style={styles.permissionBox}>
                <CameraPermissionIllustration size={72} />
                <Text style={styles.permissionTitle}>{t('onbFaceCamAccessTitle')}</Text>
                <Text style={styles.permissionSubtitle}>
                  {t('farmerFaceCamSubUpdate')}
                </Text>
                <ClayButton
                  title={t('farmerFaceEnableCamBtn')}
                  onPress={requestPermission}
                  variant="primary"
                  size="sm"
                />
              </View>
            )}

            {/* Reticle Overlay */}
            {permission?.granted && (
              <View style={styles.reticleOverlay} pointerEvents="none">
                <FaceOvalGuide width={200} height={250} isAligned={true} />
              </View>
            )}

            <View style={styles.statusToast}>
              <View style={styles.statusToastDot} />
              <Text style={styles.instruction}>{statusMessage}</Text>
            </View>
          </View>
        </View>

        {errorMessage && (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>⚠️ {errorMessage}</Text>
          </View>
        )}

        {/* Action Section */}
        <ClayCard variant="raised" style={styles.actionCard}>
            {success ? (
              <View style={styles.successBox}>
                <BiometricSuccessBadge size={54} />
                <Text style={styles.successTitle}>{t('farmerFaceUpdateSuccessTitle')}</Text>
                <Text style={styles.successDesc}>
                  {t('farmerFaceUpdateSuccessDesc')}
                </Text>
                <ClayButton
                  title={t('farmerFaceReturnProfBtn')}
                  onPress={() => router.back()}
                  variant="primary"
                  style={styles.returnBtn}
                />
              </View>
            ) : (
              <>
                {isCapturing && (
                  <View style={styles.progressContainer}>
                    <View style={styles.progressBarBg}>
                      <View style={[styles.progressBarFill, { width: `${progress}%` }]} />
                    </View>
                    <View style={styles.loadingRow}>
                      <ActivityIndicator size="small" color={DFARM_COLORS.forest} />
                      <Text style={styles.loadingText}>
                        {statusMessage} ({progress}%)
                      </Text>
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
                      ? t('farmerFaceResumeUpdateBtn', {
                          count: verifiedSampleCount,
                          total: REQUIRED_FACE_SAMPLES,
                        })
                      : readinessState === 'checking' || readinessState === 'loading'
                      ? t('farmerFaceWaitEngineUpdateBtn')
                      : t('farmerFaceCaptureUpdateBtn')
                  }
                onPress={handleUpdate}
                loading={isCapturing || isUpdatingFace}
                disabled={isCapturing || isUpdatingFace}
                variant="primary"
              />
            </>
          )}
        </ClayCard>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: DFARM_COLORS.ivory,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    paddingBottom: 28,
    gap: 16,
  },
  versionCard: {
    padding: 16,
  },
  versionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  versionTitle: {
    ...DFARM_TYPOGRAPHY.h3,
    color: DFARM_COLORS.primaryText,
  },
  versionDesc: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.secondaryText,
    lineHeight: 18,
  },
  cameraFrameBezel: {
    borderRadius: DFARM_RADIUS.xl,
    padding: 6,
    backgroundColor: DFARM_COLORS.paper,
    borderWidth: 2,
    borderColor: DFARM_COLORS.line,
    ...DFARM_SHADOWS.clayCard,
  },
  cameraBox: {
    width: '100%',
    height: 300,
    borderRadius: DFARM_RADIUS.lg,
    overflow: 'hidden',
    backgroundColor: DFARM_COLORS.ink,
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
    bottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(33, 27, 24, 0.78)',
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: DFARM_RADIUS.pill,
    gap: 8,
    maxWidth: '90%',
  },
  statusToastDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: DFARM_COLORS.evergreenBright,
  },
  instruction: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: '#FFFFFF',
    fontWeight: '600',
    textAlign: 'center',
  },
  permissionBox: {
    alignItems: 'center',
    padding: 20,
    gap: 8,
    backgroundColor: DFARM_COLORS.surfaceInset,
    width: '100%',
    height: '100%',
    justifyContent: 'center',
  },
  permissionTitle: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.primaryText,
  },
  permissionSubtitle: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.secondaryText,
    textAlign: 'center',
    marginBottom: 6,
  },
  errorBox: {
    backgroundColor: DFARM_COLORS.errorBg,
    borderColor: DFARM_COLORS.errorBorder,
    borderWidth: 1,
    borderRadius: DFARM_RADIUS.sm,
    padding: 12,
  },
  errorText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.error,
    fontWeight: '600',
  },
  actionCard: {
    padding: 16,
  },
  progressContainer: {
    marginBottom: 12,
    gap: 8,
  },
  progressBarBg: {
    width: '100%',
    height: 8,
    backgroundColor: DFARM_COLORS.surfaceInset,
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: DFARM_COLORS.forest,
    borderRadius: 4,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginBottom: 12,
  },
  loadingText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.primaryText,
    fontWeight: '600',
  },
  successBox: {
    alignItems: 'center',
    paddingVertical: 12,
    gap: 8,
  },
  successTitle: {
    ...DFARM_TYPOGRAPHY.h2,
    color: DFARM_COLORS.primaryText,
  },
  successDesc: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.secondaryText,
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 10,
  },
  returnBtn: {
    minWidth: 200,
  },
});
