import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ClayBadge,
  ClayButton,
  ClayCard,
  ClayHeader,
  ClayInput,
  ClayModal,
  DFARM_COLORS,
  DFARM_TYPOGRAPHY,
} from '../design-system';
import { useCustomerTranslation } from '../features/i18n/useCustomerLanguage';
import { API_BASE_URL } from '../services/api-client';
import { LanguageSelectorBar } from './LanguageSelectorBar';

export const DFARM_SUPPORT_EMAIL = 'd.farm.expart@gmail.com';
export const DFARM_PRIVACY_PATH = '/privacy';
export const DFARM_ACCOUNT_DELETION_PATH = '/account-deletion';

export interface PrivacyDeletionModalProps {
  visible: boolean;
  onClose: () => void;
  onRequestInAppDeletion?: () => void;
}

export const PrivacyDeletionModal: React.FC<PrivacyDeletionModalProps> = ({
  visible,
  onClose,
  onRequestInAppDeletion,
}) => {
  const { t } = useCustomerTranslation();

  return (
    <ClayModal
      visible={visible}
      onClose={onClose}
      title={t('farmerProfPrivacySectionTitle')}
      subtitle={t('farmerProfPrivacyModalSub')}
    >
      <View style={styles.modalBody}>
        <Text style={styles.bodyText}>{t('farmerProfPrivacySummaryBody')}</Text>
        <View style={styles.sectionBlock}>
          <Text style={styles.blockTitle}>{t('legalDataDeletedHeading')}</Text>
          <Text style={styles.bodyText}>{t('legalDataDeletedBody')}</Text>
        </View>
        <View style={styles.sectionBlock}>
          <Text style={styles.blockTitle}>{t('legalDataRetainedHeading')}</Text>
          <Text style={styles.bodyText}>{t('legalDataRetainedBody')}</Text>
        </View>
        <Text style={styles.metaText}>
          {t('farmerProfPrivacyPathsNote', {
            privacyPath: DFARM_PRIVACY_PATH,
            deletionPath: DFARM_ACCOUNT_DELETION_PATH,
            supportEmail: DFARM_SUPPORT_EMAIL,
          })}
        </Text>
        {!onRequestInAppDeletion ? (
          <Text style={styles.metaText}>
            {t('legalPublicUnauthDeleteNote', {
              deletionPath: DFARM_ACCOUNT_DELETION_PATH,
              supportEmail: DFARM_SUPPORT_EMAIL,
            })}
          </Text>
        ) : null}
        {onRequestInAppDeletion ? (
          <ClayButton
            title={t('farmerProfDeleteAccountBtn')}
            onPress={() => {
              onClose();
              onRequestInAppDeletion();
            }}
            variant="primary"
          />
        ) : null}
        <ClayButton title={t('farmerProfCloseBtn')} onPress={onClose} variant="outline" />
      </View>
    </ClayModal>
  );
};

export const PublicPrivacyPageView: React.FC = () => {
  const router = useRouter();
  const { t } = useCustomerTranslation();

  return (
    <SafeAreaView style={styles.screenContainer}>
      <ClayHeader
        title={t('legalViewPolicyScreenTitle')}
        subtitle={t('farmerProfPrivacyModalSub')}
        onBack={() => router.replace('/(auth)/unified-login' as any)}
      />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <LanguageSelectorBar />
        <ClayCard variant="raised" style={styles.card}>
          <View style={styles.badgeRow}>
            <ClayBadge label={t('farmerProfPrivacySectionTitle')} variant="forest" />
          </View>
          <Text style={styles.bodyText}>{t('farmerProfPrivacySummaryBody')}</Text>
          <Text style={styles.metaText}>
            {t('farmerProfPrivacyPathsNote', {
              privacyPath: DFARM_PRIVACY_PATH,
              deletionPath: DFARM_ACCOUNT_DELETION_PATH,
              supportEmail: DFARM_SUPPORT_EMAIL,
            })}
          </Text>
          <ClayButton
            title={t('legalOpenDeletionAction')}
            onPress={() => router.push('/account-deletion' as any)}
            variant="secondary"
          />
          <ClayButton
            title={t('legalBackToLoginBtn')}
            onPress={() => router.replace('/(auth)/unified-login' as any)}
            variant="outline"
          />
        </ClayCard>
      </ScrollView>
    </SafeAreaView>
  );
};

export const PublicAccountDeletionPageView: React.FC = () => {
  const router = useRouter();
  const { t } = useCustomerTranslation();

  const [mobileNumber, setMobileNumber] = useState('');
  const [otp, setOtp] = useState('');
  const [scope, setScope] = useState<'FULL_ACCOUNT' | 'BIOMETRIC_ONLY'>('FULL_ACCOUNT');
  const [reason, setReason] = useState('');
  const [submitBusy, setSubmitBusy] = useState(false);
  const [submitFeedback, setSubmitFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [statusRefCode, setStatusRefCode] = useState('');
  const [statusMobile, setStatusMobile] = useState('');
  const [statusOtp, setStatusOtp] = useState('');
  const [statusBusy, setStatusBusy] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const handleRequestOtp = async (action: 'SUBMIT' | 'STATUS') => {
    const phone = (action === 'SUBMIT' ? mobileNumber : statusMobile).trim();
    const setBusy = action === 'SUBMIT' ? setSubmitBusy : setStatusBusy;
    const setFeedback = action === 'SUBMIT' ? setSubmitFeedback : setStatusFeedback;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`${API_BASE_URL}/public/account-deletion/otp/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobileNumber: phone, action }),
      });
      const json = await res.json().catch(() => ({}));
      const msg =
        json?.message || json?.error?.message || json?.error || 'Verification code status updated.';
      setFeedback({ ok: res.ok, text: String(msg) });
    } catch (err: any) {
      setFeedback({ ok: false, text: err?.message || 'Network error requesting verification OTP.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitDeletion = async () => {
    setSubmitBusy(true);
    setSubmitFeedback(null);
    try {
      const res = await fetch(`${API_BASE_URL}/public/account-deletion/requests`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mobileNumber: mobileNumber.trim(),
          otp: otp.trim(),
          scope,
          reason: reason.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.data?.referenceCode) {
        const ref = String(json.data.referenceCode);
        setStatusRefCode(ref);
        setStatusMobile(mobileNumber.trim());
        setSubmitFeedback({
          ok: true,
          text: `${ref} (${String(json.data.status || 'VERIFIED_PENDING_REVIEW')})`,
        });
      } else {
        setSubmitFeedback({
          ok: false,
          text: String(json?.error?.message || json?.error || json?.message || 'Submission failed.'),
        });
      }
    } catch (err: any) {
      setSubmitFeedback({ ok: false, text: err?.message || 'Network error submitting deletion request.' });
    } finally {
      setSubmitBusy(false);
    }
  };

  const handleCheckStatus = async () => {
    setStatusBusy(true);
    setStatusFeedback(null);
    try {
      const res = await fetch(`${API_BASE_URL}/public/account-deletion/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          referenceCode: statusRefCode.trim(),
          mobileNumber: statusMobile.trim(),
          otp: statusOtp.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.data?.referenceCode) {
        setStatusFeedback({
          ok: true,
          text: `${String(json.data.referenceCode)} · ${String(json.data.status)} · ${String(
            json.data.completedAt || json.data.slaDueAt || ''
          )}`,
        });
      } else {
        setStatusFeedback({
          ok: false,
          text: String(json?.error?.message || json?.error || json?.message || 'Status check failed.'),
        });
      }
    } catch (err: any) {
      setStatusFeedback({ ok: false, text: err?.message || 'Network error checking deletion status.' });
    } finally {
      setStatusBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.screenContainer}>
      <ClayHeader
        title={t('legalAccountDeletionScreenTitle')}
        subtitle={t('farmerProfPrivacyModalSub')}
        onBack={() => router.replace('/(auth)/unified-login' as any)}
      />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <LanguageSelectorBar />
        <ClayCard variant="raised" style={styles.card}>
          <View style={styles.badgeRow}>
            <ClayBadge label={t('farmerProfDeleteAccountBtn')} variant="brass" />
          </View>
          <Text style={styles.blockTitle}>{t('legalWebRequestHeading')}</Text>
          <Text style={styles.bodyText}>{t('farmerProfDeletePrefillDesc')}</Text>
          <Text style={styles.metaText}>
            {t('legalPublicUnauthDeleteNote', {
              deletionPath: DFARM_ACCOUNT_DELETION_PATH,
              supportEmail: DFARM_SUPPORT_EMAIL,
            })}
          </Text>

          <ClayInput
            label={t('legalMobileInputLabel')}
            value={mobileNumber}
            onChangeText={setMobileNumber}
            keyboardType="phone-pad"
            placeholder="+9198XXXXXXXX"
          />
          <ClayButton
            title={t('legalSendOtpBtn')}
            onPress={() => handleRequestOtp('SUBMIT')}
            variant="secondary"
            loading={submitBusy}
          />
          <View style={styles.scopeRow}>
            {(['FULL_ACCOUNT', 'BIOMETRIC_ONLY'] as const).map((item) => (
              <Pressable
                key={item}
                onPress={() => setScope(item)}
                style={[styles.scopeChip, scope === item && styles.scopeChipActive]}
              >
                <Text style={[styles.scopeChipText, scope === item && styles.scopeChipTextActive]}>
                  {item === 'FULL_ACCOUNT' ? t('legalScopeFullAccount') : t('legalScopeBiometricOnly')}
                </Text>
              </Pressable>
            ))}
          </View>
          <ClayInput
            label={t('legalOtpInputLabel')}
            value={otp}
            onChangeText={setOtp}
            keyboardType="number-pad"
            maxLength={6}
            placeholder="123456"
          />
          <ClayInput
            label={t('legalReasonInputLabel')}
            value={reason}
            onChangeText={setReason}
            placeholder={t('farmerProfDeletePrefillSubject')}
          />
          <ClayButton
            title={t('legalSubmitDeletionBtn')}
            onPress={handleSubmitDeletion}
            variant="primary"
            loading={submitBusy}
          />
          {submitFeedback ? (
            <View style={[styles.feedbackBox, submitFeedback.ok ? styles.feedbackOk : styles.feedbackErr]}>
              <Text style={submitFeedback.ok ? styles.feedbackOkText : styles.feedbackErrText}>
                {submitFeedback.text}
              </Text>
            </View>
          ) : null}
        </ClayCard>

        <ClayCard variant="raised" style={styles.card}>
          <Text style={styles.blockTitle}>{t('legalCheckStatusHeading')}</Text>
          <ClayInput
            label={t('legalReferenceCodeLabel')}
            value={statusRefCode}
            onChangeText={setStatusRefCode}
            placeholder="DEL-YYYYMMDD-XXXXXX"
          />
          <ClayInput
            label={t('legalMobileInputLabel')}
            value={statusMobile}
            onChangeText={setStatusMobile}
            keyboardType="phone-pad"
            placeholder="+9198XXXXXXXX"
          />
          <ClayButton
            title={t('legalSendOtpBtn')}
            onPress={() => handleRequestOtp('STATUS')}
            variant="secondary"
            loading={statusBusy}
          />
          <ClayInput
            label={t('legalOtpInputLabel')}
            value={statusOtp}
            onChangeText={setStatusOtp}
            keyboardType="number-pad"
            maxLength={6}
            placeholder="123456"
          />
          <ClayButton
            title={t('legalCheckStatusBtn')}
            onPress={handleCheckStatus}
            variant="primary"
            loading={statusBusy}
          />
          {statusFeedback ? (
            <View style={[styles.feedbackBox, statusFeedback.ok ? styles.feedbackOk : styles.feedbackErr]}>
              <Text style={statusFeedback.ok ? styles.feedbackOkText : styles.feedbackErrText}>
                {statusFeedback.text}
              </Text>
            </View>
          ) : null}
        </ClayCard>

        <ClayCard variant="raised" style={styles.card}>
          <View style={styles.sectionBlock}>
            <Text style={styles.blockTitle}>{t('legalDataDeletedHeading')}</Text>
            <Text style={styles.bodyText}>{t('legalDataDeletedBody')}</Text>
          </View>
          <View style={styles.sectionBlock}>
            <Text style={styles.blockTitle}>{t('legalDataRetainedHeading')}</Text>
            <Text style={styles.bodyText}>{t('legalDataRetainedBody')}</Text>
          </View>
          <ClayButton
            title={t('legalOpenPrivacyAction')}
            onPress={() => router.push('/privacy' as any)}
            variant="secondary"
          />
          <ClayButton
            title={t('legalBackToLoginBtn')}
            onPress={() => router.replace('/(auth)/unified-login' as any)}
            variant="outline"
          />
        </ClayCard>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  screenContainer: {
    flex: 1,
    backgroundColor: DFARM_COLORS.ivory,
  },
  scrollContent: {
    padding: 16,
    gap: 14,
    paddingBottom: 28,
  },
  card: {
    gap: 12,
  },
  badgeRow: {
    flexDirection: 'row',
  },
  modalBody: {
    gap: 12,
  },
  sectionBlock: {
    gap: 4,
  },
  blockTitle: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.ink,
  },
  bodyText: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.secondaryText,
    lineHeight: 20,
  },
  metaText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.muted,
    lineHeight: 18,
  },
  scopeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  scopeChip: {
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    backgroundColor: DFARM_COLORS.ivory,
  },
  scopeChipActive: {
    borderColor: DFARM_COLORS.brass,
    backgroundColor: '#FFF0E5',
  },
  scopeChipText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.secondaryText,
    fontWeight: '600',
  },
  scopeChipTextActive: {
    color: DFARM_COLORS.ink,
  },
  feedbackBox: {
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  feedbackOk: {
    backgroundColor: '#ECFDF5',
    borderColor: '#6EE7B7',
  },
  feedbackErr: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FCA5A5',
  },
  feedbackOkText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: '#065F46',
    fontWeight: '600',
  },
  feedbackErrText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: '#991B1B',
    fontWeight: '600',
  },
});
