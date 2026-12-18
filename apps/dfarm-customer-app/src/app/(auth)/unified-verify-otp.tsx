import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
  ClayCard,
  ClayButton,
  ClayOTPInput,
  ClayHeader,
  ClayBadge,
} from '../../design-system';
import {
  useUnifiedAuth,
  useUnifiedLoginDraftStore,
} from '../../features/auth/unified/useUnifiedAuth';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import type { MaskedMobileDevice } from '../../types/unifiedAuth';

export default function UnifiedVerifyOtpScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ mobileNumber?: string }>();
  const draftPhone = useUnifiedLoginDraftStore((s) => s.mobileNumber);
  const mobileNumber = params.mobileNumber || draftPhone || '';

  const { verifyUnifiedOtp, isVerifyingOtp, requestUnifiedOtp } = useUnifiedAuth();
  const { t } = useCustomerTranslation();

  const [otp, setOtp] = useState('');
  const [timer, setTimer] = useState(60);
  const [error, setError] = useState<string | null>(null);
  const [limitDevices, setLimitDevices] = useState<MaskedMobileDevice[] | null>(null);
  const [blockedMembershipNotice, setBlockedMembershipNotice] = useState<string | null>(null);

  useEffect(() => {
    if (timer <= 0) return;
    const interval = setInterval(() => setTimer((prev) => prev - 1), 1000);
    return () => clearInterval(interval);
  }, [timer]);

  const handleResend = async () => {
    if (timer > 0) return;
    setError(null);
    setLimitDevices(null);
    setBlockedMembershipNotice(null);
    setTimer(60);
    try {
      await requestUnifiedOtp({ mobileNumber });
    } catch (err: any) {
      setError(
        err?.response?.data?.error?.message ||
          err?.message ||
          t('authOtpRequestErr')
      );
    }
  };

  const handleVerify = async () => {
    setError(null);
    setLimitDevices(null);
    setBlockedMembershipNotice(null);

    if (otp.trim().length !== 6) {
      setError(t('invalidOtpLengthError'));
      return;
    }

    try {
      const res = await verifyUnifiedOtp({ mobileNumber, otp: otp.trim() });

      switch (res.routingDecision) {
        case 'DIRECT_FARMER_DASHBOARD':
          router.replace('/(main)');
          return;
        case 'DIRECT_STAFF_DASHBOARD':
          router.replace('/(staff)' as any);
          return;
        case 'STAFF_DAIRY_SELECT':
          router.replace('/(auth)/staff-dairy-select' as any);
          return;
        case 'CONTEXT_CHOOSER':
        case 'CUSTOMER_SELECT_DAIRY':
          router.replace('/(auth)/account-context' as any);
          return;
        case 'CUSTOMER_PENDING_APPROVAL': {
          const pend = res.contexts?.[0];
          router.replace({
            pathname: '/(onboarding)/pending-approval',
            params: {
              dairyName: pend?.dairyName || undefined,
              customerId: pend?.tenantCustomerId || undefined,
              farmerCode: pend?.farmerCode || undefined,
            },
          });
          return;
        }
        case 'CUSTOMER_DAIRY_DISCOVERY':
          router.replace({
            pathname: '/(onboarding)/dairy-discovery',
            params: { mobileNumber },
          });
          return;
        case 'CUSTOMER_MEMBERSHIP_BLOCKED':
          setBlockedMembershipNotice(t('errorMembershipBlocked'));
          return;
      }
    } catch (err: any) {
      const code = err?.backendCode || err?.response?.data?.error?.code || err?.code;
      const details = err?.details || err?.response?.data?.error?.details;

      if (code === 'DEVICE_LIMIT_REACHED') {
        const devs = Array.isArray(details?.activeDevices)
          ? (details.activeDevices as MaskedMobileDevice[])
          : [];
        setLimitDevices(devs);
        useUnifiedLoginDraftStore.getState().setDraft({ activeDevicesOnLimit: devs });
        return;
      }

      if (code === 'PORTAL_ROLE_FORBIDDEN') {
        setError(t('errorPortalBlocked'));
        return;
      }

      if (code === 'ACCOUNT_SUSPENDED' || code === 'ORG_SUSPENDED') {
        setError(t('errorAccountSuspended'));
        return;
      }

      setError(
        err?.response?.data?.error?.message ||
          err?.response?.data?.message ||
          err?.message ||
          'OTP verification failed.'
      );
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <ClayHeader
          title={t('verifyTitle')}
          subtitle={mobileNumber ? `+91 ${mobileNumber}` : 'DDFarm'}
          onBack={() => router.back()}
        />

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <ClayCard variant="raised" style={styles.card}>
            <Text style={styles.subtitle}>
              {t('verifySubtitle')} <Text style={styles.boldPhone}>+91 {mobileNumber}</Text>
            </Text>

            <View style={styles.otpContainer}>
              <ClayOTPInput
                length={6}
                value={otp}
                onChange={(val) => {
                  setOtp(val);
                  if (error) setError(null);
                }}
                error={Boolean(error)}
              />
            </View>

            {error && (
              <View style={styles.errorBanner}>
                <Text style={styles.errorText}>{error}</Text>
              </View>
            )}

            {blockedMembershipNotice && (
              <View style={styles.warnBanner}>
                <Text style={styles.warnTitle}>{t('authMembershipStatusTitle')}</Text>
                <Text style={styles.warnText}>{blockedMembershipNotice}</Text>
              </View>
            )}

            {limitDevices && (
              <View style={styles.limitBox}>
                <Text style={styles.limitTitle}>{t('errorDeviceLimitTitle')}</Text>
                <Text style={styles.limitDesc}>{t('errorDeviceLimitDesc')}</Text>

                {limitDevices.map((d) => (
                  <View key={d.id} style={styles.maskedDeviceRow}>
                    <ClayBadge
                      label={d.slot === 'PRIMARY' ? t('commonPrimaryBadge') : t('commonSecondaryBadge')}
                      variant={d.slot === 'PRIMARY' ? 'orange' : 'cow'}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.maskedModel}>{d.deviceName}</Text>
                      <Text style={styles.maskedMeta}>
                        {d.deviceModel} · {d.platform} · {d.maskedInstallationId}
                      </Text>
                    </View>
                  </View>
                ))}

                <ClayButton
                  title={t('recoverPrimaryBtn')}
                  variant="secondary"
                  size="md"
                  onPress={() =>
                    router.push({
                      pathname: '/(auth)/device-recovery' as any,
                      params: { mobileNumber },
                    })
                  }
                  style={{ marginTop: 8 }}
                />
              </View>
            )}

            <ClayButton
              title={t('verifyAndContinueBtn')}
              onPress={handleVerify}
              loading={isVerifyingOtp}
              variant="primary"
              size="lg"
            />

            <View style={styles.resendRow}>
              {timer > 0 ? (
                <Text style={styles.timerText}>
                  {t('authOtpResendWaitFormatted', { seconds: timer })}
                </Text>
              ) : (
                <Pressable onPress={handleResend}>
                  <Text style={styles.resendLink}>{t('resendOtpBtn')}</Text>
                </Pressable>
              )}
            </View>
          </ClayCard>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: DFARM_COLORS.primaryCream },
  content: { padding: 20, gap: 16 },
  card: { gap: 16 },
  subtitle: { ...DFARM_TYPOGRAPHY.bodyLg, color: DFARM_COLORS.secondaryText },
  boldPhone: { fontWeight: '700', color: DFARM_COLORS.primaryText },
  otpContainer: { alignItems: 'center', marginVertical: 4 },
  errorBanner: {
    backgroundColor: DFARM_COLORS.errorBg,
    borderRadius: DFARM_RADIUS.sm,
    padding: 12,
  },
  errorText: { ...DFARM_TYPOGRAPHY.bodyMd, color: DFARM_COLORS.error, fontWeight: '600' },
  warnBanner: {
    backgroundColor: DFARM_COLORS.warningBg,
    borderRadius: DFARM_RADIUS.sm,
    padding: 12,
    gap: 4,
  },
  warnTitle: { ...DFARM_TYPOGRAPHY.bodyMd, fontWeight: '700', color: DFARM_COLORS.warning },
  warnText: { ...DFARM_TYPOGRAPHY.bodyMd, color: DFARM_COLORS.primaryText },
  limitBox: {
    backgroundColor: DFARM_COLORS.warningBg,
    borderRadius: DFARM_RADIUS.md,
    borderWidth: 1,
    borderColor: DFARM_COLORS.warning,
    padding: 12,
    gap: 8,
  },
  limitTitle: { ...DFARM_TYPOGRAPHY.h3, color: DFARM_COLORS.error },
  limitDesc: { ...DFARM_TYPOGRAPHY.bodyMd, color: DFARM_COLORS.primaryText, lineHeight: 18 },
  maskedDeviceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: DFARM_COLORS.surfaceWhite,
    padding: 8,
    borderRadius: DFARM_RADIUS.sm,
  },
  maskedModel: { ...DFARM_TYPOGRAPHY.bodyMd, fontWeight: '700', color: DFARM_COLORS.primaryText },
  maskedMeta: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.secondaryText },
  resendRow: { alignItems: 'center', paddingTop: 4 },
  timerText: { ...DFARM_TYPOGRAPHY.bodyMd, color: DFARM_COLORS.secondaryText },
  resendLink: { ...DFARM_TYPOGRAPHY.bodyMd, fontWeight: '700', color: DFARM_COLORS.primaryOrange },
});
