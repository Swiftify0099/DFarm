import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, KeyboardAvoidingView, Platform } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
  ClayCard,
  ClayButton,
  ClayInput,
  ClayOTPInput,
  ClayHeader,
} from '../../design-system';
import { useMobileDevices } from '../../features/devices/useMobileDevices';
import {
  useUnifiedAuth,
  useUnifiedLoginDraftStore,
} from '../../features/auth/unified/useUnifiedAuth';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import { extractApiErrorMessage } from '../../utils/apiError';

export default function DeviceRecoveryScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ mobileNumber?: string }>();
  const { t } = useCustomerTranslation();
  const {
    requestRecoveryOtp,
    isRequestingRecoveryOtp,
    completePrimaryRecovery,
    isCompletingRecovery,
  } = useMobileDevices(false);
  const { selectContext, isSelectingContext } = useUnifiedAuth();

  const [mobileNumber, setMobileNumber] = useState(
    String(params.mobileNumber || '').replace(/\D/g, '').slice(-10)
  );
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState('');
  const [reason, setReason] = useState('Lost or damaged Primary mobile phone');
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleRequestOtp = async () => {
    setError(null);
    const cleaned = mobileNumber.replace(/\D/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(cleaned)) {
      setError(t('invalidMobileError'));
      return;
    }
    try {
      await requestRecoveryOtp(cleaned);
      setOtpSent(true);
    } catch (err: any) {
      setError(extractApiErrorMessage(err, t('authRecoverySendOtpErr')));
    }
  };

  const handleCompleteRecovery = async () => {
    setError(null);
    setSuccessMsg(null);
    const cleaned = mobileNumber.replace(/\D/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(cleaned)) {
      setError(t('invalidMobileError'));
      return;
    }
    if (otp.trim().length !== 6) {
      setError(t('invalidOtpLengthError'));
      return;
    }
    if (reason.trim().length < 3) {
      setError(t('authRecoveryReasonReqErr'));
      return;
    }

    try {
      const recoveryRes = await completePrimaryRecovery({
        mobileNumber: cleaned,
        otp: otp.trim(),
        reason: reason.trim(),
        registerCurrentDeviceAsReplacement: true,
      });

      useUnifiedLoginDraftStore.getState().setDraft({
        mobileNumber: cleaned,
        personId: recoveryRes.recovery.personId,
        proofToken: recoveryRes.proofToken,
        routingDecision: recoveryRes.routingDecision,
        contexts: recoveryRes.contexts,
      });

      setSuccessMsg(recoveryRes.message);

      const selectable = recoveryRes.contexts.filter((c) => c.isSelectable);
      if (selectable.length === 1) {
        const session = await selectContext({
          contextId: selectable[0]!.contextId,
          proofToken: recoveryRes.proofToken,
        });
        if (session.actorType === 'STAFF') {
          router.replace('/(staff)' as any);
        } else if (session.role === 'MILK_BUYER') {
          router.replace('/(buyer)' as any);
        } else {
          router.replace('/(main)');
        }
        return;
      }

      if (selectable.length > 1) {
        router.replace('/(auth)/account-context' as any);
        return;
      }

      router.replace('/(auth)/unified-login' as any);
    } catch (err: any) {
      setError(extractApiErrorMessage(err, t('authRecoveryFailedErr')));
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <ClayHeader
          title={t('recoveryScreenTitle')}
          subtitle={t('authRecoveryHeaderSub')}
          onBack={() => router.back()}
        />

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <ClayCard variant="raised" style={styles.card}>
            <Text style={styles.subtitle}>{t('recoveryScreenSubtitle')}</Text>

            <ClayInput
              label={t('mobileNumberLabel')}
              placeholder="9876543210"
              keyboardType="phone-pad"
              maxLength={10}
              value={mobileNumber}
              onChangeText={(txt) => setMobileNumber(txt.replace(/\D/g, '').slice(0, 10))}
            />

            {!otpSent ? (
              <ClayButton
                title={t('sendOtpBtn')}
                onPress={handleRequestOtp}
                loading={isRequestingRecoveryOtp}
                variant="primary"
                size="lg"
              />
            ) : (
              <View style={{ gap: 14 }}>
                <ClayInput
                  label={t('recoveryReasonLabel')}
                  placeholder={t('authRecoveryReasonPlaceholder')}
                  value={reason}
                  onChangeText={setReason}
                />

                <Text style={styles.otpLabel}>{t('authRecoveryOtpLabel')}</Text>
                <ClayOTPInput length={6} value={otp} onChange={setOtp} />

                <ClayButton
                  title={t('completeRecoveryBtn')}
                  onPress={handleCompleteRecovery}
                  loading={isCompletingRecovery || isSelectingContext}
                  variant="danger"
                  size="lg"
                />
              </View>
            )}

            {error && (
              <View style={styles.errorBanner}>
                <Text style={styles.errorText}>{error}</Text>
              </View>
            )}

            {successMsg && (
              <View style={styles.successBanner}>
                <Text style={styles.successText}>{successMsg}</Text>
              </View>
            )}
          </ClayCard>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: DFARM_COLORS.primaryCream },
  content: { padding: 20, paddingBottom: 40 },
  card: { gap: 14 },
  subtitle: { ...DFARM_TYPOGRAPHY.bodyLg, color: DFARM_COLORS.secondaryText, lineHeight: 20 },
  otpLabel: { ...DFARM_TYPOGRAPHY.bodyMd, fontWeight: '700', color: DFARM_COLORS.primaryText },
  errorBanner: { backgroundColor: DFARM_COLORS.errorBg, borderRadius: DFARM_RADIUS.sm, padding: 12 },
  errorText: { ...DFARM_TYPOGRAPHY.bodyMd, color: DFARM_COLORS.error, fontWeight: '600' },
  successBanner: { backgroundColor: DFARM_COLORS.successBg, borderRadius: DFARM_RADIUS.sm, padding: 12 },
  successText: { ...DFARM_TYPOGRAPHY.bodyMd, color: DFARM_COLORS.success, fontWeight: '600' },
});
