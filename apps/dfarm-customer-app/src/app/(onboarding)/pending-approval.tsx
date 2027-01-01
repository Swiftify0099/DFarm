import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  DFARM_COLORS,
  DFARM_TYPOGRAPHY,
  DFARM_RADIUS,
  ClayCard,
  ClayButton,
  ClayBadge,
  ClayHeader,
  StatusTimeline,
} from '../../design-system';
import { useRegistration } from '../../features/registration/useRegistration';
import {
  StatusPendingIllustration,
  StatusApprovedIllustration,
  StatusRejectedIllustration,
} from '../../assets/vectors/StatusAssets';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import { PrivacyDeletionModal } from '../../components/LegalPrivacyDeletionViews';

export default function PendingApprovalScreen() {
  const router = useRouter();
  const { t } = useCustomerTranslation();
  const [privacyModalOpen, setPrivacyModalOpen] = useState(false);
  const params = useLocalSearchParams<{
    dairyId?: string;
    dairyName?: string;
    farmerName?: string;
    customerId?: string;
    mobileNumber?: string;
    faceSkipped?: string;
  }>();
  const faceSkipped = params.faceSkipped === 'true';

  const { status, isCheckingStatus, refetchStatus } = useRegistration({ enableStatusPolling: true });

  const isApproved = status?.status === 'APPROVED' || status?.registrationStatus === 'APPROVED';
  const isRejected = status?.status === 'REJECTED' || status?.registrationStatus === 'REJECTED';

  const dairyName =
    status?.assignedDairyName ||
    params.dairyName ||
    t('onbPendingDefaultDairy');
  const farmerName = status?.fullName || params.farmerName || t('onbPendingDefaultFarmer');
  const customerCode = status?.customerCode || status?.farmerCode || t('onbPendingCodePending');
  const rejectionReason = status?.rejectionReason || status?.reason;

  const applicationRef =
    status?.customerCode ||
    status?.farmerCode ||
    (params.customerId
      ? `DFARM-${params.customerId.slice(0, 8).toUpperCase()}`
      : 'DFARM-APPLICATION-ACTIVE');

  const handleManualCheck = async () => {
    const res = await refetchStatus();
    if (res.data?.status === 'APPROVED' || res.data?.registrationStatus === 'APPROVED') {
      router.replace('/(main)');
    }
  };

  const handleProceedToDashboard = () => {
    router.replace('/(main)');
  };

  const handleReapply = () => {
    const resolvedDairyName = status?.assignedDairyName || params.dairyName || '';
    router.replace({
      pathname: '/(onboarding)/register',
      params: {
        ...(params.dairyId ? { dairyId: params.dairyId } : {}),
        ...(resolvedDairyName ? { dairyName: resolvedDairyName } : {}),
        ...(params.mobileNumber ? { mobileNumber: params.mobileNumber } : {}),
      },
    } as any);
  };

  const timelineSteps = isApproved
    ? [
        {
          title: t('onbPendingStep1DoneTitle'),
          subtitle: t('onbPendingStep1DoneSub'),
          status: 'completed' as const,
        },
        {
          title: t('onbPendingStep2DoneTitle'),
          subtitle: t('onbPendingStep2DoneSub', { dairyName }),
          status: 'completed' as const,
        },
        {
          title: t('onbPendingStep3DoneTitle'),
          subtitle: t('onbPendingStep3DoneSub'),
          status: 'completed' as const,
        },
      ]
    : isRejected
    ? [
        {
          title: t('onbPendingStep1SubTitle'),
          subtitle: t('onbPendingStep1DoneSub'),
          status: 'completed' as const,
        },
        {
          title: t('onbPendingStep2RejTitle'),
          subtitle: rejectionReason || t('onbPendingRejectionFallback'),
          status: 'current' as const,
        },
        {
          title: t('onbPendingStep3RejTitle'),
          subtitle: t('onbPendingStep3RejSub'),
          status: 'pending' as const,
        },
      ]
    : [
        {
          title: t('onbPendingStep1SubTitle'),
          subtitle: t('onbPendingStep1WaitSub'),
          status: 'completed' as const,
        },
        {
          title: t('onbPendingStep2WaitTitle'),
          subtitle: t('onbPendingStep2WaitSub', { dairyName }),
          status: 'current' as const,
        },
        {
          title: t('onbPendingStep3WaitTitle'),
          subtitle: t('onbPendingStep3WaitSub'),
          status: 'pending' as const,
        },
      ];

  return (
    <SafeAreaView style={styles.container}>
      <ClayHeader
        title={t('onbPendingNavTitle')}
        subtitle={t('onbPendingNavSub')}
      />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {isApproved ? (
          /* Approved State */
          <>
            <ClayCard variant="raised" style={styles.statusCard}>
              <View style={styles.illustrationWrapper}>
                <StatusApprovedIllustration size={76} />
              </View>

              <ClayBadge label={t('onbPendingApprovedBadge')} variant="success" />

              <Text style={styles.heading}>{t('onbPendingActivatedHeading')}</Text>
              <Text style={styles.description}>
                {t('onbPendingActivatedDesc', { dairyName })}
              </Text>

              <View style={styles.detailsBox}>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>{t('onbPendingApplicantLabel')}</Text>
                  <Text style={styles.detailValue}>{farmerName}</Text>
                </View>
                <View style={styles.divider} />
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>{t('onbPendingCodeLabel')}</Text>
                  <Text
                    style={[
                      styles.detailValue,
                      { color: DFARM_COLORS.primaryOrange, fontWeight: '800' },
                    ]}
                  >
                    {customerCode}
                  </Text>
                </View>
                <View style={styles.divider} />
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>{t('onbPendingEngineLabel')}</Text>
                  <Text style={styles.detailValue}>{t('onbPendingEngineVal')}</Text>
                </View>
                <View style={styles.divider} />
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>{t('onbPendingStatusLabel')}</Text>
                  <Text style={[styles.detailValue, { color: '#2E7D32', fontWeight: '800' }]}>
                    {t('commonActiveBadge')}
                  </Text>
                </View>
              </View>

              {/* Progress Timeline */}
              <StatusTimeline steps={timelineSteps} />
            </ClayCard>

            <View style={styles.actionSection}>
              <ClayButton
                title={t('onbPendingProceedDashBtn')}
                onPress={handleProceedToDashboard}
                variant="primary"
                style={styles.actionBtn}
              />
            </View>
          </>
        ) : isRejected ? (
          /* Rejected State */
          <>
            <ClayCard variant="raised" style={styles.statusCard}>
              <View style={styles.illustrationWrapper}>
                <StatusRejectedIllustration size={76} />
              </View>

              <ClayBadge label={t('onbPendingRejectedBadge')} variant="error" />

              <Text style={styles.heading}>{t('onbPendingRejectedHeading')}</Text>
              <Text style={styles.description}>
                {t('onbPendingRejectedDesc', { dairyName })}
              </Text>

              <View style={[styles.detailsBox, styles.rejectionBox]}>
                <Text style={styles.rejectionTitle}>{t('onbPendingReviewNoteLabel')}</Text>
                <Text style={styles.rejectionText}>
                  "{rejectionReason || t('onbPendingRejectionFallback')}"
                </Text>
              </View>

              {/* Progress Timeline */}
              <StatusTimeline steps={timelineSteps} />
            </ClayCard>

            <View style={styles.actionSection}>
              <ClayButton
                title={t('onbPendingReapplyBtn')}
                onPress={handleReapply}
                variant="primary"
                style={styles.actionBtn}
              />
              <ClayButton
                title={t('onbPendingCheckNowBtn')}
                onPress={handleManualCheck}
                loading={isCheckingStatus}
                variant="outline"
                style={styles.actionBtn}
              />
            </View>
          </>
        ) : (
          /* Pending State */
          <>
            <ClayCard variant="raised" style={styles.statusCard}>
              <View style={styles.illustrationWrapper}>
                <StatusPendingIllustration size={76} />
              </View>

              <ClayBadge label={t('onbPendingUnderReviewBadge')} variant="pending" />

              <Text style={styles.heading}>{t('onbPendingHeading')}</Text>
              <Text style={styles.description}>
                {t('onbPendingDesc', { dairyName })}
              </Text>

              <View style={styles.detailsBox}>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>{t('onbPendingApplicantLabel')}</Text>
                  <Text style={styles.detailValue}>{farmerName}</Text>
                </View>
                <View style={styles.divider} />
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>{t('onbPendingBioStatusLabel')}</Text>
                  <Text style={styles.detailValue}>
                    {faceSkipped ? t('onbPendingBioSkippedVal') : t('onbPendingBioStatusVal')}
                  </Text>
                </View>
                <View style={styles.divider} />
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>{t('onbPendingRefLabel')}</Text>
                  <Text style={[styles.detailValue, styles.monoRef]}>{applicationRef}</Text>
                </View>
              </View>

              {/* Progress Timeline */}
              <StatusTimeline steps={timelineSteps} />
            </ClayCard>

            <View style={styles.actionSection}>
              <ClayButton
                title={t('onbPendingCheckNowBtn')}
                onPress={handleManualCheck}
                loading={isCheckingStatus}
                variant="primary"
                style={styles.actionBtn}
              />
              <ClayButton
                title={t('onbPendingViewAllAccBtn')}
                onPress={() => router.push('/(auth)/select-dairy')}
                variant="secondary"
                style={[styles.actionBtn, { marginTop: 10 }]}
              />
              <ClayButton
                title={t('farmerProfPrivacyPolicyBtn')}
                onPress={() => setPrivacyModalOpen(true)}
                variant="outline"
                style={[styles.actionBtn, { marginTop: 10 }]}
              />
            </View>
          </>
        )}
      </ScrollView>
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
    paddingHorizontal: 16,
    paddingVertical: 18,
    paddingBottom: 28,
  },
  statusCard: {
    alignItems: 'center',
    paddingVertical: 24,
    paddingHorizontal: 18,
    marginBottom: 16,
  },
  illustrationWrapper: {
    marginBottom: 14,
  },
  heading: {
    ...DFARM_TYPOGRAPHY.h1,
    color: DFARM_COLORS.primaryText,
    marginTop: 12,
    marginBottom: 8,
    textAlign: 'center',
  },
  description: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.secondaryText,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 18,
    paddingHorizontal: 8,
  },
  boldText: {
    color: DFARM_COLORS.primaryText,
    fontWeight: '700',
  },
  detailsBox: {
    width: '100%',
    backgroundColor: DFARM_COLORS.surfaceInset,
    borderRadius: DFARM_RADIUS.md,
    borderWidth: 1.5,
    borderColor: DFARM_COLORS.border,
    padding: 14,
    marginBottom: 14,
  },
  rejectionBox: {
    backgroundColor: '#FFF8F8',
    borderColor: '#FFCDD2',
  },
  rejectionTitle: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: DFARM_COLORS.error,
    marginBottom: 4,
  },
  rejectionText: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.primaryText,
    fontStyle: 'italic',
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  detailLabel: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.secondaryText,
  },
  detailValue: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.primaryText,
  },
  monoRef: {
    color: DFARM_COLORS.primaryOrange,
    fontWeight: '700',
  },
  divider: {
    height: 1,
    backgroundColor: DFARM_COLORS.border,
    marginVertical: 6,
  },
  actionSection: {
    gap: 12,
  },
  actionBtn: {
    width: '100%',
  },
});
