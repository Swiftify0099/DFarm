import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  RefreshControl,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  DFARM_COLORS,
  DFARM_TYPOGRAPHY,
  DFARM_RADIUS,
  ClayCard,
  ClayBadge,
} from '../../design-system';
import { useAuth } from '../../features/auth/useAuth';
import { useCollection } from '../../features/collection/useCollection';
import { useLedger } from '../../features/ledger/useLedger';
import { useProfile } from '../../features/profile/useProfile';
import { useRealtimeStatusStore } from '../../features/realtime/useCustomerRealtimeSync';
import { ShiftSunIcon, ShiftMoonIcon, NavBillsIcon, NavMilkIcon } from '../../assets/vectors/NavAssets';
import { DairyCenterIcon } from '../../assets/vectors/LocationAssets';
import { CowIcon } from '../../assets/vectors/CowIcon';
import { BuffaloIcon } from '../../assets/vectors/BuffaloIcon';
import { BiometricSuccessBadge } from '../../assets/vectors/BiometricAssets';
import { DairySwitchModal } from '../../components/DairySwitchModal';
import { OfflineSensitiveNoticeBanner } from '../../components/BusinessOperationFeedback';
import {
  formatLocalizedCurrency,
  formatLocalizedMilkQuantity,
  formatLocalizedMonthYear,
  formatLocalizedNumber,
  formatLocalizedPercent,
  formatLocalizedRatePerUnit,
  formatLocalizedUnitLabel,
} from '../../features/i18n/formatters';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';

export default function DashboardScreen() {
  const router = useRouter();
  const { locale, t } = useCustomerTranslation();
  const { session } = useAuth();
  const [switchModalVisible, setSwitchModalVisible] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const { collections, monthlySummary, refetchAll: refetchCollections } = useCollection();
  const { summary: khata, refetch: refetchLedger } = useLedger();
  const { profile } = useProfile();
  const realtimeState = useRealtimeStatusStore((s) => s.connectionState);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([refetchCollections(), refetchLedger()]);
    } finally {
      setRefreshing(false);
    }
  }, [refetchCollections, refetchLedger]);

  useFocusEffect(
    useCallback(() => {
      refetchCollections();
      refetchLedger();
    }, [refetchCollections, refetchLedger])
  );

  const todayIso = new Date().toISOString().split('T')[0];
  const todayRecord = collections.find((c) => c.collectionDate === todayIso) ?? null;
  const todayUnit = (todayRecord as any)?.measurementUnit || 'LITERS';
  const todayQtyNum = Number(
    todayRecord?.quantityLiters ?? (todayRecord as any)?.weightLiters ?? 0
  );
  const todayShiftLabel = todayRecord
    ? todayRecord.shift === 'EVENING'
      ? t('farmerHomeEveningLabel')
      : t('farmerHomeMorningLabel')
    : null;
  const todayAnimalRaw =
    todayRecord?.animalType || (todayRecord as any)?.milkCategory || 'COW';
  const todayAnimalLabel =
    todayAnimalRaw === 'BUFFALO' ? t('animalBuffaloLabel') : t('animalCowLabel');

  return (
    <SafeAreaView style={styles.container}>
      {/* Top App Bar with Farmer Greeting & Biometric Badge */}
      <View style={styles.topBar}>
        <View style={styles.userColumn}>
          <Text style={styles.greetingText}>{t('farmerHomeGreetingPrefix')}</Text>
          <Text style={styles.userName} numberOfLines={2}>
            {profile?.fullName || t('farmerHomeDefaultUser')}
          </Text>
          <Pressable
            onPress={() => setSwitchModalVisible(true)}
            style={({ pressed }) => [styles.dairyTagRow, pressed && styles.pressed]}
          >
            <DairyCenterIcon size={16} />
            <Text style={styles.dairyTag} numberOfLines={2}>
              {profile?.dairyName || session?.dairyName || t('farmerHomeDefaultDairy')}
            </Text>
            <View style={styles.switchPill}>
              <Text style={styles.switchPillText}>{t('farmerHomeSwitchBtn')}</Text>
            </View>
          </Pressable>
        </View>

        <View style={styles.topActionsCol}>
          <View style={styles.liveSyncPill}>
            <View
              style={[
                styles.liveSyncDot,
                realtimeState === 'CONNECTED' ? styles.liveSyncDotOn : styles.liveSyncDotPoll,
              ]}
            />
            <Text style={styles.liveSyncText}>
              {realtimeState === 'CONNECTED' ? t('farmerHomeLiveTag') : t('farmerHomeAutoSyncTag')}
            </Text>
          </View>
          <Pressable
            onPress={() => router.push('/(main)/profile/diagnostics')}
            style={({ pressed }) => [styles.diagBadgeBtn, pressed && styles.pressed]}
          >
            <ClayBadge label={t('farmerHomeTestFaceBtn')} variant="brass" />
          </Pressable>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={DFARM_COLORS.forest}
            colors={[DFARM_COLORS.forest]}
          />
        }
      >
        <OfflineSensitiveNoticeBanner />
        {/* Biometric Enrollment Action Banner (When Approved but not yet enrolled) */}
        {profile && !profile?.biometricStatus?.isEnrolled && (
          <ClayCard variant="highlight" style={styles.enrollmentBanner}>
            <View style={styles.enrollmentBannerHeader}>
              <View style={styles.enrollmentBannerIconBox}>
                <Text style={styles.enrollmentBannerEmoji}>📸</Text>
              </View>
              <View style={styles.enrollmentBannerTextBox}>
                <Text style={styles.enrollmentBannerTitle}>
                  {t('farmerHomeBioAlertTitle')}
                </Text>
                <Text style={styles.enrollmentBannerSubtitle}>
                  {t('farmerHomeBioAlertSub')}
                </Text>
              </View>
            </View>
            <Pressable
              onPress={() => router.push('/(main)/profile/update-face')}
              style={({ pressed }) => [styles.enrollmentActionBtn, pressed && styles.pressed]}
            >
              <Text style={styles.enrollmentActionBtnText}>
                {t('farmerHomeEnrollFaceCta')}
              </Text>
            </Pressable>
          </ClayCard>
        )}

        {/* Today's Milk Collection Card (Hero Clay Surface) */}
        <ClayCard variant="highlight" style={styles.heroCard}>
          <View style={styles.heroHeader}>
            <View style={styles.shiftPill}>
              {todayRecord?.shift === 'EVENING' ? (
                <ShiftMoonIcon size={16} />
              ) : (
                <ShiftSunIcon size={16} />
              )}
              <Text style={styles.shiftPillText}>
                {todayShiftLabel
                  ? t('farmerHomeShiftBadgeFormat', { shift: todayShiftLabel })
                  : t('farmerHomeTodayShiftBadge')}
              </Text>
            </View>

            {todayRecord && (
              <ClayBadge
                label={todayAnimalLabel}
                variant={todayAnimalRaw === 'BUFFALO' ? 'buffalo' : 'cow'}
                icon={
                  todayAnimalRaw === 'BUFFALO' ? (
                    <BuffaloIcon size={14} />
                  ) : (
                    <CowIcon size={14} />
                  )
                }
              />
            )}
          </View>

          {todayRecord ? (
            <>
              <View style={styles.metricRow}>
                <View style={styles.metricItem}>
                  <Text style={styles.metricLabel}>{t('farmerHomeVolumeLabel')}</Text>
                  <Text style={styles.metricValueLarge}>
                    {formatLocalizedNumber(todayQtyNum, locale, {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    })}
                    <Text style={styles.unitText}>
                      {' '}
                      {formatLocalizedUnitLabel(
                        todayUnit === 'KG' ? 'KG' : 'LITERS',
                        locale,
                        'short'
                      )}
                    </Text>
                  </Text>
                </View>

                <View style={styles.metricDivider} />

                <View style={styles.metricItem}>
                  <Text style={styles.metricLabel}>{t('farmerHomeTodayValueLabel')}</Text>
                  <Text style={styles.metricValueLarge}>
                    {formatLocalizedCurrency(todayRecord.totalAmount ?? 0, locale, { decimals: 2 })}
                  </Text>
                </View>
              </View>

              {/* Quality Indicators: FAT & SNF */}
              <View style={styles.qualityContainer}>
                <View style={styles.qualityPill}>
                  <Text style={styles.qualityLabel}>{t('farmerHomeFatLabel')}</Text>
                  <Text style={styles.qualityValue}>
                    {formatLocalizedPercent(todayRecord.fatPercentage ?? (todayRecord as any).fat ?? 0, locale)}
                  </Text>
                </View>
                {(todayRecord.snfPercentage ?? (todayRecord as any).snf) != null ? (
                  <View style={styles.qualityPill}>
                    <Text style={styles.qualityLabel}>{t('farmerHomeSnfLabel')}</Text>
                    <Text style={styles.qualityValue}>
                      {formatLocalizedPercent(todayRecord.snfPercentage ?? (todayRecord as any).snf ?? 0, locale)}
                    </Text>
                  </View>
                ) : null}
                {(todayRecord.lactometerReading ?? (todayRecord as any).clrDensity) != null ? (
                  <View style={styles.qualityPill}>
                    <Text style={styles.qualityLabel}>CLR</Text>
                    <Text style={styles.qualityValue}>
                      {todayRecord.lactometerReading ?? (todayRecord as any).clrDensity}
                    </Text>
                  </View>
                ) : null}
                <View style={styles.qualityPill}>
                  <Text style={styles.qualityLabel}>{t('farmerHomeRateUpperLabel')}</Text>
                  <Text style={styles.qualityValue}>
                    {formatLocalizedRatePerUnit(
                      todayRecord.ratePerLiter ?? (todayRecord as any).appliedRatePerLiter ?? 0,
                      todayUnit,
                      locale
                    )}
                  </Text>
                </View>
              </View>
            </>
          ) : (
            <View style={styles.emptyToday}>
              <Text style={styles.emptyTodayTitle}>{t('farmerHomeNoTodayTitle')}</Text>
              <Text style={styles.emptyTodayText}>
                {t('farmerHomeNoTodaySub')}
              </Text>
            </View>
          )}
        </ClayCard>

        {/* Khata / Financial Summary Card */}
        <Pressable
          onPress={() => router.push('/(main)/ledger')}
          style={({ pressed }) => pressed && styles.pressed}
        >
          <ClayCard variant="raised" style={styles.khataCard}>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.cardSectionTitle}>{t('farmerHomeKhataCardTitle')}</Text>
              <ClayBadge
                label={(khata?.currentBalance ?? 0) >= 0 ? t('farmerHomePayableToYou') : t('farmerHomeDueToDairy')}
                variant={(khata?.currentBalance ?? 0) >= 0 ? 'success' : 'error'}
              />
            </View>

            <Text style={styles.balanceAmount}>
              {formatLocalizedCurrency(khata?.currentBalance ?? 0, locale, { decimals: 2 })}
            </Text>

            <View style={styles.khataStatsRow}>
              <View style={styles.khataStatCol}>
                <Text style={styles.khataSubLabel}>{t('farmerHomeMilkCreditsStat')}</Text>
                <Text style={styles.khataSubValueCredit}>
                  {formatLocalizedCurrency(khata?.totalMilkEarnings ?? 0, locale, {
                    decimals: 2,
                    showPlusSign: true,
                  })}
                </Text>
              </View>
              <View style={styles.metricDivider} />
              <View style={styles.khataStatCol}>
                <Text style={styles.khataSubLabel}>{t('farmerHomeFeedDebitsStat')}</Text>
                <Text style={styles.khataSubValueDebit}>
                  -{formatLocalizedCurrency(Math.abs(khata?.totalFeedDebits ?? 0), locale, { decimals: 2 })}
                </Text>
                {(khata?.totalOtherDeductions ?? 0) > 0 && (
                  <Text style={styles.khataSubLabel}>
                    {t('farmerHomeOtherDebitsStat')}: -
                    {formatLocalizedCurrency(Math.abs(khata?.totalOtherDeductions ?? 0), locale, { decimals: 2 })}
                  </Text>
                )}
              </View>
            </View>
          </ClayCard>
        </Pressable>

        {/* Monthly Performance Summary */}
        <ClayCard variant="raised" style={styles.monthlyCard}>
          <View style={styles.cardHeaderRow}>
            <Text style={styles.cardSectionTitle}>
              {t('farmerHomeMonthlyPerfSuffix', {
                monthYear:
                  monthlySummary?.monthYear || formatLocalizedMonthYear(new Date(), locale),
              })}
            </Text>
            <ClayBadge
              label={t('farmerHomePoursBadge', { count: monthlySummary?.transactionCount ?? 0 })}
              variant="neutral"
            />
          </View>

          <View style={styles.monthlyGrid}>
            <View style={styles.gridCell}>
              <Text style={styles.gridCellLabel}>{t('farmerHomeTotalVolLabel')}</Text>
              <Text style={styles.gridCellValue}>
                {formatLocalizedMilkQuantity(monthlySummary?.totalLiters ?? 0, 'LITERS', locale)}
              </Text>
            </View>
            <View style={styles.gridCell}>
              <Text style={styles.gridCellLabel}>{t('farmerHomeAvgFatSnfLabel')}</Text>
              <Text style={styles.gridCellValue}>
                {formatLocalizedPercent(monthlySummary?.avgFat ?? 0, locale)} /{' '}
                {formatLocalizedPercent(monthlySummary?.avgSnf ?? 0, locale)}
              </Text>
            </View>
            <View style={styles.gridCell}>
              <Text style={styles.gridCellLabel}>{t('farmerHomeCowVolLabel')}</Text>
              <Text style={styles.gridCellValue}>
                {formatLocalizedMilkQuantity(monthlySummary?.cowLiters ?? 0, 'LITERS', locale)}
              </Text>
            </View>
            <View style={styles.gridCell}>
              <Text style={styles.gridCellLabel}>{t('farmerHomeBuffaloVolLabel')}</Text>
              <Text style={styles.gridCellValue}>
                {formatLocalizedMilkQuantity(monthlySummary?.buffaloLiters ?? 0, 'LITERS', locale)}
              </Text>
            </View>
          </View>
        </ClayCard>

        {/* Quick Actions Grid */}
        <View style={styles.quickActionsRow}>
          <Pressable
            onPress={() => router.push('/(main)/collection')}
            style={({ pressed }) => [styles.quickActionBox, pressed && styles.pressed]}
          >
            <ClayCard variant="raised" style={styles.quickActionInner}>
              <NavMilkIcon size={26} color={DFARM_COLORS.forest} />
              <Text style={styles.quickActionTitle}>{t('farmerHomeQuickHistory')}</Text>
            </ClayCard>
          </Pressable>

          <Pressable
            onPress={() => router.push('/(main)/bills')}
            style={({ pressed }) => [styles.quickActionBox, pressed && styles.pressed]}
          >
            <ClayCard variant="raised" style={styles.quickActionInner}>
              <NavBillsIcon size={26} color={DFARM_COLORS.forest} />
              <Text style={styles.quickActionTitle}>{t('farmerHomeQuickStatements')}</Text>
            </ClayCard>
          </Pressable>

          <Pressable
            onPress={() => router.push('/(main)/profile/diagnostics')}
            style={({ pressed }) => [styles.quickActionBox, pressed && styles.pressed]}
          >
            <ClayCard variant="raised" style={styles.quickActionInner}>
              <BiometricSuccessBadge size={26} />
              <Text style={styles.quickActionTitle}>{t('farmerHomeQuickSensor')}</Text>
            </ClayCard>
          </Pressable>
        </View>
      </ScrollView>

      <DairySwitchModal
        visible={switchModalVisible}
        onClose={() => setSwitchModalVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: DFARM_COLORS.ivory,
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: DFARM_COLORS.line,
    backgroundColor: DFARM_COLORS.paper,
  },
  userColumn: {
    flex: 1,
    marginRight: 12,
  },
  greetingText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.muted,
  },
  userName: {
    ...DFARM_TYPOGRAPHY.h2,
    color: DFARM_COLORS.ink,
  },
  dairyTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  dairyTag: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.forest,
    fontWeight: '600',
    flex: 1,
  },
  switchPill: {
    backgroundColor: DFARM_COLORS.sageSoft,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    marginLeft: 6,
  },
  switchPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: DFARM_COLORS.forest,
  },
  diagBadgeBtn: {
    alignSelf: 'center',
  },
  topActionsCol: {
    alignItems: 'flex-end',
    gap: 6,
  },
  liveSyncPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: DFARM_COLORS.paper,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: DFARM_RADIUS.pill,
  },
  liveSyncDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  liveSyncDotOn: {
    backgroundColor: DFARM_COLORS.success,
  },
  liveSyncDotPoll: {
    backgroundColor: DFARM_COLORS.brass,
  },
  liveSyncText: {
    fontSize: 10,
    fontWeight: '700',
    color: DFARM_COLORS.muted,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    paddingBottom: 28,
  },
  enrollmentBanner: {
    marginBottom: 16,
    padding: 16,
    backgroundColor: DFARM_COLORS.brassPale,
    borderWidth: 1.5,
    borderColor: DFARM_COLORS.brass,
  },
  enrollmentBannerHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    marginBottom: 12,
  },
  enrollmentBannerIconBox: {
    width: 38,
    height: 38,
    borderRadius: DFARM_RADIUS.md,
    backgroundColor: DFARM_COLORS.sageSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  enrollmentBannerEmoji: {
    fontSize: 20,
  },
  enrollmentBannerTextBox: {
    flex: 1,
  },
  enrollmentBannerTitle: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.ink,
    marginBottom: 4,
  },
  enrollmentBannerSubtitle: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.muted,
    lineHeight: 16,
  },
  enrollmentActionBtn: {
    backgroundColor: DFARM_COLORS.forest,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: DFARM_RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  enrollmentActionBtnText: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: '#FFFFFF',
    fontWeight: '700',
  },
  heroCard: {
    marginBottom: 16,
    padding: 18,
  },
  heroHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  shiftPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: DFARM_COLORS.sageSoft,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    gap: 6,
  },
  shiftPillText: {
    ...DFARM_TYPOGRAPHY.badge,
    color: DFARM_COLORS.forest,
    fontWeight: '700',
  },
  metricRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginVertical: 4,
  },
  metricItem: {
    flex: 1,
  },
  metricLabel: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.muted,
    marginBottom: 2,
  },
  metricValueLarge: {
    ...DFARM_TYPOGRAPHY.numberDisplay,
    color: DFARM_COLORS.ink,
  },
  unitText: {
    ...DFARM_TYPOGRAPHY.h3,
    color: DFARM_COLORS.muted,
  },
  metricDivider: {
    width: 1.5,
    height: 38,
    backgroundColor: DFARM_COLORS.line,
    marginHorizontal: 14,
  },
  qualityContainer: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: DFARM_COLORS.rowDivider,
  },
  qualityPill: {
    flex: 1,
    backgroundColor: DFARM_COLORS.ivory,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: DFARM_RADIUS.sm,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    alignItems: 'center',
  },
  qualityLabel: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontSize: 10,
    color: DFARM_COLORS.muted,
    marginBottom: 2,
  },
  qualityValue: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '800',
    color: DFARM_COLORS.ink,
  },
  emptyToday: {
    paddingVertical: 14,
    alignItems: 'center',
  },
  emptyTodayTitle: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.ink,
    marginBottom: 4,
  },
  emptyTodayText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.muted,
    textAlign: 'center',
    lineHeight: 18,
  },
  khataCard: {
    marginBottom: 16,
    padding: 18,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  cardSectionTitle: {
    ...DFARM_TYPOGRAPHY.h3,
    color: DFARM_COLORS.ink,
  },
  balanceAmount: {
    ...DFARM_TYPOGRAPHY.numberDisplay,
    color: DFARM_COLORS.forest,
    marginVertical: 4,
  },
  khataStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: DFARM_COLORS.rowDivider,
  },
  khataStatCol: {
    flex: 1,
  },
  khataSubLabel: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.muted,
  },
  khataSubValueCredit: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.success,
    marginTop: 2,
  },
  khataSubValueDebit: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.error,
    marginTop: 2,
  },
  monthlyCard: {
    marginBottom: 16,
    padding: 18,
  },
  monthlyGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 10,
  },
  gridCell: {
    flexBasis: '47%',
    backgroundColor: DFARM_COLORS.surfaceInset,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: DFARM_RADIUS.sm,
    borderWidth: 1,
    borderColor: DFARM_COLORS.border,
  },
  gridCellLabel: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.secondaryText,
    marginBottom: 2,
  },
  gridCellValue: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.primaryText,
  },
  quickActionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  quickActionBox: {
    flex: 1,
  },
  quickActionInner: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    gap: 8,
  },
  quickActionTitle: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: DFARM_COLORS.primaryText,
  },
  pressed: {
    transform: [{ scale: 0.98 }],
    opacity: 0.9,
  },
});
