import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, KeyboardAvoidingView, Platform } from 'react-native';
import { useRouter } from 'expo-router';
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
  ClayBadge,
} from '../../design-system';
import { useUnifiedAuth } from '../../features/auth/unified/useUnifiedAuth';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import { extractApiErrorMessage } from '../../utils/apiError';
import type { StaffInvitationDetails } from '../../types/unifiedAuth';

export default function StaffInviteActivateScreen() {
  const router = useRouter();
  const { validateStaffInvite, requestStaffInviteOtp, activateStaffInvite } = useUnifiedAuth();
  const { t } = useCustomerTranslation();

  const [token, setToken] = useState('');
  const [inviteInfo, setInviteInfo] = useState<StaffInvitationDetails | null>(null);
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activatedMessage, setActivatedMessage] = useState<string | null>(null);

  const handleValidate = async () => {
    setError(null);
    if (!token.trim()) {
      setError('Paste the activation token shared by your Dairy Administrator.');
      return;
    }
    setBusy(true);
    try {
      const data = await validateStaffInvite(token.trim());
      setInviteInfo(data);
    } catch (err: any) {
      setError(extractApiErrorMessage(err, 'Invalid invitation token.'));
    } finally {
      setBusy(false);
    }
  };

  const handleSendOtp = async () => {
    if (!inviteInfo) return;
    setError(null);
    setBusy(true);
    try {
      await requestStaffInviteOtp(token.trim());
      setOtpSent(true);
    } catch (err: any) {
      setError(extractApiErrorMessage(err, t('authInviteSendFailed')));
    } finally {
      setBusy(false);
    }
  };

  const handleActivate = async () => {
    if (otp.trim().length !== 6) {
      setError(t('invalidOtpLengthError'));
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await activateStaffInvite({ token: token.trim(), otp: otp.trim() });
      setActivatedMessage(
        typeof res?.message === 'string' && res.message.trim()
          ? res.message
          : t('authInviteActivatedBadge')
      );
    } catch (err: any) {
      setError(extractApiErrorMessage(err, t('authInviteActivateFailed')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <ClayHeader
          title={t('authInviteHeaderTitle')}
          subtitle={t('authInviteHeaderSub')}
          onBack={() => router.back()}
        />

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <ClayCard variant="raised" style={styles.card}>
            {activatedMessage ? (
              <View style={{ gap: 14 }}>
                <ClayBadge label={t('authInviteActivatedBadge')} variant="success" />
                <Text style={styles.title}>{activatedMessage}</Text>
                <ClayButton
                  title={t('authInviteBackLoginBtn')}
                  onPress={() => router.replace('/(auth)/unified-login' as any)}
                  variant="primary"
                />
              </View>
            ) : (
              <>
                <ClayInput
                  label={t('authInviteCodeLabel')}
                  placeholder={t('authInviteTokenPlaceholder')}
                  value={token}
                  onChangeText={setToken}
                  editable={!inviteInfo}
                />

                {!inviteInfo && (
                  <ClayButton
                    title={t('authInviteValidateBtn')}
                    onPress={handleValidate}
                    loading={busy}
                    variant="primary"
                  />
                )}

                {inviteInfo && (
                  <View style={styles.previewBox}>
                    <ClayBadge label={inviteInfo.role} variant="orange" />
                    <Text style={styles.title}>{inviteInfo.fullName}</Text>
                    <Text style={styles.meta}>
                      {inviteInfo.dairyName}
                      {inviteInfo.centerName ? ` · ${inviteInfo.centerName}` : ''}
                    </Text>
                    <Text style={styles.meta}>
                      {t('authInviteBoundMobile', { mobile: inviteInfo.maskedMobile })}
                    </Text>

                    {!otpSent ? (
                      <ClayButton
                        title={t('sendOtpBtn')}
                        onPress={handleSendOtp}
                        loading={busy}
                        variant="primary"
                        style={{ marginTop: 8 }}
                      />
                    ) : (
                      <View style={{ gap: 12, marginTop: 8 }}>
                        <ClayOTPInput length={6} value={otp} onChange={setOtp} />
                        <ClayButton
                          title={t('authInviteActivateBtn')}
                          onPress={handleActivate}
                          loading={busy}
                          variant="primary"
                        />
                      </View>
                    )}
                  </View>
                )}

                {error && (
                  <View style={styles.errorBanner}>
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                )}
              </>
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
  previewBox: {
    backgroundColor: DFARM_COLORS.surfaceInset,
    borderRadius: DFARM_RADIUS.md,
    padding: 12,
    gap: 6,
  },
  title: { ...DFARM_TYPOGRAPHY.h3, color: DFARM_COLORS.primaryText },
  meta: { ...DFARM_TYPOGRAPHY.bodyMd, color: DFARM_COLORS.secondaryText },
  errorBanner: { backgroundColor: DFARM_COLORS.errorBg, borderRadius: DFARM_RADIUS.sm, padding: 12 },
  errorText: { ...DFARM_TYPOGRAPHY.bodyMd, color: DFARM_COLORS.error, fontWeight: '600' },
});
