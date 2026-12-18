import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import {
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
  ClayCard,
  ClayButton,
} from '../../design-system';
import { DFarmSproutBrandMark, ShieldCheckIcon } from '../../assets/vectors';
import { useUnifiedAuth } from '../../features/auth/unified/useUnifiedAuth';
import { hydrateCustomerLocale, useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import { LanguageSelectorBar } from '../../components/LanguageSelectorBar';
import { PrivacyDeletionModal } from '../../components/LegalPrivacyDeletionViews';

export default function UnifiedLoginScreen() {
  const router = useRouter();
  const { requestUnifiedOtp, isRequestingOtp } = useUnifiedAuth();
  const { t } = useCustomerTranslation();

  const [mobileNumber, setMobileNumber] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [privacyModalOpen, setPrivacyModalOpen] = useState(false);

  useEffect(() => {
    void hydrateCustomerLocale();
  }, []);

  const handleSendOtp = async () => {
    setError(null);
    const cleaned = mobileNumber.replace(/\D/g, '');
    if (cleaned.length !== 10 || !/^[6-9]\d{9}$/.test(cleaned)) {
      setError(t('invalidMobileError'));
      return;
    }

    try {
      await requestUnifiedOtp({ mobileNumber: cleaned });
      router.push({
        pathname: '/(auth)/unified-verify-otp' as any,
        params: { mobileNumber: cleaned },
      });
    } catch (err: any) {
      setError(
        err?.response?.data?.error?.message ||
          err?.response?.data?.message ||
          err?.message ||
          t('authOtpRequestErr')
      );
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Language Switcher (Marathi / English / Kannada) */}
          <LanguageSelectorBar />

          {/* Unified DDFarm Brand Header */}
          <View style={styles.brandHeader}>
            <DFarmSproutBrandMark size={42} />
            <Text style={styles.brandTitle}>{t('appBrandName')}</Text>
            <Text style={styles.brandTagline}>{t('unifiedBrandTagline')}</Text>
          </View>

          {/* Single Mobile Number Login Card (No Farmer/Staff Toggle) */}
          <ClayCard variant="raised" style={styles.loginCard}>
            <View style={styles.securityPill}>
              <ShieldCheckIcon size={16} color={DFARM_COLORS.primaryOrange} />
              <Text style={styles.securityPillText}>{t('authOtpTitleBar')}</Text>
            </View>

            <Text style={styles.heroTitle}>{t('loginHeroTitle')}</Text>
            <Text style={styles.heroSubtitle}>{t('loginHeroSubtitle')}</Text>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>{t('mobileNumberLabel')}</Text>
              <View style={[styles.phoneBox, error ? styles.phoneBoxError : null]}>
                <Text style={styles.prefix}>+91</Text>
                <View style={styles.divider} />
                <TextInput
                  style={styles.phoneInput}
                  placeholder="9876543210"
                  placeholderTextColor="#B0A8A3"
                  keyboardType="phone-pad"
                  maxLength={10}
                  value={mobileNumber}
                  onChangeText={(txt) => {
                    setMobileNumber(txt.replace(/\D/g, '').slice(0, 10));
                    if (error) setError(null);
                  }}
                  returnKeyType="done"
                  onSubmitEditing={handleSendOtp}
                />
              </View>
              <Text style={styles.inputHint}>{t('mobileNumberHint')}</Text>
            </View>

            {error && (
              <View style={styles.errorBanner}>
                <Text style={styles.errorText}>{error}</Text>
              </View>
            )}

            <ClayButton
              title={t('sendOtpBtn')}
              onPress={handleSendOtp}
              loading={isRequestingOtp}
              variant="primary"
              size="lg"
              style={styles.submitBtn}
            />

            <View style={styles.linksSection}>
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: '/(auth)/device-recovery' as any,
                    params: { mobileNumber },
                  })
                }
                style={styles.textLinkBtn}
              >
                <Text style={styles.textLink}>{t('lostPrimaryLink')}</Text>
              </Pressable>

              <Pressable
                onPress={() => router.push('/(auth)/staff-invite-activate' as any)}
                style={styles.textLinkBtn}
              >
                <Text style={styles.secondaryLink}>{t('staffInviteLink')}</Text>
              </Pressable>
            </View>
          </ClayCard>

          <Text style={styles.privacyFooter}>{t('privacyDisclaimer')}</Text>
          <Pressable onPress={() => setPrivacyModalOpen(true)} style={styles.textLinkBtn}>
            <Text style={styles.secondaryLink}>{t('farmerProfPrivacyPolicyBtn')}</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
      <PrivacyDeletionModal
        visible={privacyModalOpen}
        onClose={() => setPrivacyModalOpen(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: DFARM_COLORS.primaryCream,
  },
  scrollContent: {
    flexGrow: 1,
    padding: 20,
    gap: 18,
  },
  brandHeader: {
    alignItems: 'center',
    paddingVertical: 10,
    gap: 6,
  },
  brandTitle: {
    fontSize: 30,
    fontWeight: '800',
    color: DFARM_COLORS.primaryText,
    letterSpacing: -0.5,
  },
  brandTagline: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.secondaryText,
    textAlign: 'center',
  },
  loginCard: {
    gap: 14,
  },
  securityPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: DFARM_COLORS.peach,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: DFARM_RADIUS.pill,
  },
  securityPillText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.primaryOrange,
    fontWeight: '700',
  },
  heroTitle: {
    ...DFARM_TYPOGRAPHY.h2,
    color: DFARM_COLORS.primaryText,
  },
  heroSubtitle: {
    ...DFARM_TYPOGRAPHY.bodyLg,
    color: DFARM_COLORS.secondaryText,
  },
  inputGroup: {
    gap: 6,
  },
  inputLabel: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.primaryText,
  },
  phoneBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: DFARM_COLORS.surfaceInset,
    borderRadius: DFARM_RADIUS.md,
    borderWidth: 1.5,
    borderColor: DFARM_COLORS.border,
    paddingHorizontal: 14,
    height: 54,
  },
  phoneBoxError: {
    borderColor: DFARM_COLORS.error,
  },
  prefix: {
    ...DFARM_TYPOGRAPHY.h3,
    color: DFARM_COLORS.primaryText,
    fontWeight: '700',
  },
  divider: {
    width: 1,
    height: 24,
    backgroundColor: DFARM_COLORS.border,
    marginHorizontal: 12,
  },
  phoneInput: {
    flex: 1,
    fontSize: 18,
    fontWeight: '700',
    color: DFARM_COLORS.primaryText,
    letterSpacing: 1,
  },
  inputHint: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.secondaryText,
  },
  errorBanner: {
    backgroundColor: DFARM_COLORS.errorBg,
    borderRadius: DFARM_RADIUS.sm,
    padding: 12,
  },
  errorText: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.error,
    fontWeight: '600',
  },
  submitBtn: {
    marginTop: 4,
  },
  linksSection: {
    paddingTop: 6,
    gap: 10,
    alignItems: 'center',
  },
  textLinkBtn: {
    paddingVertical: 4,
  },
  textLink: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.primaryOrange,
    textDecorationLine: 'underline',
    textAlign: 'center',
  },
  secondaryLink: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.secondaryText,
    textAlign: 'center',
  },
  privacyFooter: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.secondaryText,
    textAlign: 'center',
    paddingHorizontal: 12,
    marginTop: 'auto',
    paddingBottom: 12,
  },
});
