import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  RefreshControl,
} from 'react-native';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { DFARM_COLORS, DFARM_RADIUS, ClayBadge } from '../../design-system';
import { useAuth } from '../../features/auth/useAuth';
import { useCollection } from '../../features/collection/useCollection';
import { useLedger } from '../../features/ledger/useLedger';
import { useBills } from '../../features/bills/useBills';
import { useProfile } from '../../features/profile/useProfile';
import { useMobileDevices } from '../../features/devices/useMobileDevices';
import { useRealtimeStatusStore } from '../../features/realtime/useCustomerRealtimeSync';
import { DairySwitchModal } from '../../components/DairySwitchModal';
import { OfflineSensitiveNoticeBanner } from '../../components/BusinessOperationFeedback';
import { MemberHeroHeader } from '../../components/member/MemberHeroHeader';
import { MemberMilkSplitCard } from '../../components/member/MemberMilkSplitCard';
import { MemberSponsoredAdSlot } from '../../components/member/MemberSponsoredAdSlot';
import {
  MemberArrowRightIcon,
  MemberCalendarIcon,
  MemberCameraFaceIcon,
  MemberChevronDownIcon,
  MemberClockIcon,
  MemberDropletFilledIcon,
  MemberLabFlaskIcon,
  MemberRupeeIcon,
  MemberWalletIcon,
} from '../../components/member/MemberIcons';
import { MEMBER_COLORS, MEMBER_RADIUS, MEMBER_SHADOWS } from '../../components/member/memberTheme';
import { NavBillsIcon, NavMilkIcon } from '../../assets/vectors/NavAssets';
import { BiometricSuccessBadge } from '../../assets/vectors/BiometricAssets';
import {
  aggregateMilkRecords,
  filterRecordsByDate,
  format12HourShiftTime,
  formatIsoDateBadgeParts,
  getIndiaBusinessDateIso,
} from '../../features/collection/memberCollectionAggregation';
import {
  formatLocalizedCurrency,
  formatLocalizedMilkQuantity,
  formatLocalizedMonthYear,
  formatLocalizedPercent,
  formatLocalizedUnitLabel,
} from '../../features/i18n/formatters';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';

export default function DashboardScreen() {
  const router = useRouter();
  const { locale, t } = useCustomerTranslation();
  const { session } = useAuth();
  const [switchModalVisible, setSwitchModalVisible] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const { collections, monthlySummary, isErrorCollections, refetchAll: refetchCollections } = useCollection();
  const { summary: khata, isErrorSummary: isErrorLedger, refetch: refetchLedger } = useLedger();
  const { bills, refetch: refetchBills } = useBills();
  const { profile } = useProfile();
  const { unreadAlertsCount } = useMobileDevices(Boolean(session?.token));
  const realtimeState = useRealtimeStatusStore((s) => s.connectionState);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([refetchCollections(), refetchLedger(), refetchBills()]);
    } finally {
      setRefreshing(false);
    }
  }, [refetchCollections, refetchLedger, refetchBills]);

  const latestBill = bills && bills.length > 0 ? bills[0] : null;

  // Authoritative India/dairy business date (Asia/Kolkata) and full-day aggregation
  const todayIso = useMemo(() => getIndiaBusinessDateIso(), []);
  const todayDateParts = useMemo(
    () => formatIsoDateBadgeParts(todayIso, locale),
    [todayIso, locale]
  );
  const todayRecords = useMemo(
    () => filterRecordsByDate(collections, todayIso),
    [collections, todayIso]
  );
  const todayAgg = useMemo(() => aggregateMilkRecords(todayRecords), [todayRecords]);

  // Recent records (exclude fabricated demo entries; keep real backend records chronologically)
  const recentRecords = useMemo(() => {
    const safe = Array.isArray(collections) ? [...collections] : [];
    safe.sort((a, b) => {
      const dateCmp = String(b?.collectionDate || '').localeCompare(String(a?.collectionDate || ''));
      if (dateCmp !== 0) return dateCmp;
      if (a?.shift !== b?.shift) return a?.shift === 'EVENING' ? -1 : 1;
      return String(b?.collectionTime || '').localeCompare(String(a?.collectionTime || ''));
    });
    return safe.slice(0, 3);
  }, [collections]);

  const formatBucketQty = (qty: number | null, unit: 'LITERS' | 'KG' | 'MIXED' | null) => {
    if (qty == null || unit === null || unit === 'MIXED') return '—';
    return formatLocalizedMilkQuantity(qty, unit, locale);
  };

  const todayDisplayUnit =
    todayAgg.totalUnit === 'KG' || todayAgg.totalUnit === 'LITERS'
      ? todayAgg.totalUnit
      : todayAgg.cow.unit === 'KG' || todayAgg.cow.unit === 'LITERS'
      ? todayAgg.cow.unit
      : todayAgg.buffalo.unit === 'KG' || todayAgg.buffalo.unit === 'LITERS'
      ? todayAgg.buffalo.unit
      : 'LITERS';

  const rateUnitShort = formatLocalizedUnitLabel(todayDisplayUnit, locale, 'short');

  const centerSubtitle = (profile as any)?.centerName
    ? `${profile?.dairyName || session?.dairyName || t('farmerHomeDefaultDairy')} · ${(profile as any).centerName}`
    : profile?.dairyName || session?.dairyName || t('farmerHomeDefaultDairy');

  const balanceNum = khata?.currentBalance ?? 0;

  return (
    <View style={styles.container}>
      <StatusBar style="light" />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={MEMBER_COLORS.totalBarGreen}
            colors={[MEMBER_COLORS.totalBarGreen]}
          />
        }
      >
        {/* Curved Forest-Emerald Hero Header */}
        <MemberHeroHeader
          rightVariant="profile"
          unreadAlertsCount={unreadAlertsCount}
          onPressBell={() => router.push('/(main)/security/devices' as any)}
          onPressRightAction={() => router.push('/(main)/profile' as any)}
          testID="member-home-hero"
        />

        <View style={styles.body}>
          {/* Greeting + Full Name + Dairy Selector + Live Sync / Face Shortcut */}
          <View style={styles.greetingSection}>
            <View style={styles.greetingTopRow}>
              <Text style={styles.greetingHeadline} numberOfLines={2}>
                {t('farmerHomeGreetingPrefix')}{' '}
                {profile?.fullName || t('farmerHomeDefaultUser')}
              </Text>
              <View style={styles.liveSyncPill}>
                <View
                  style={[
                    styles.liveSyncDot,
                    realtimeState === 'CONNECTED' ? styles.liveSyncDotOn : styles.liveSyncDotPoll,
                  ]}
                />
                <Text style={styles.liveSyncText}>
                  {realtimeState === 'CONNECTED'
                    ? t('farmerHomeLiveTag')
                    : t('farmerHomeAutoSyncTag')}
                </Text>
              </View>
            </View>

            <View style={styles.dairyMetaRow}>
              <Pressable
                onPress={() => setSwitchModalVisible(true)}
                accessibilityRole="button"
                accessibilityLabel={t('dairySwitchTitle')}
                style={({ pressed }) => [styles.dairySelector, pressed && styles.pressed]}
              >
                <Text style={styles.dairySelectorText} numberOfLines={1}>
                  {centerSubtitle}
                </Text>
                <MemberChevronDownIcon size={15} color={MEMBER_COLORS.inkDeep} />
              </Pressable>
            </View>
          </View>

          <OfflineSensitiveNoticeBanner />

          {(isErrorCollections || isErrorLedger) ? (
            <Pressable
              onPress={handleRefresh}
              accessibilityRole="button"
              style={({ pressed }) => [styles.enrollmentBanner, pressed && styles.pressed]}
            >
              <Text style={styles.enrollmentTitle}>{t('commonLoadErrorMsg')}</Text>
              <Text style={[styles.enrollmentSub, { fontWeight: '700', color: MEMBER_COLORS.totalBarGreen }]}>
                {t('dashboardRetryBtn')}
              </Text>
            </Pressable>
          ) : null}

          {/* Signature Today's Milk Collection Split Card */}
          <MemberMilkSplitCard
            headerVariant="inline"
            headerIcon={<MemberDropletFilledIcon size={20} />}
            title={t('farmerHomeTodayCardTitle')}
            rightBadge={
              <View style={styles.datePill}>
                <MemberCalendarIcon size={13} color={MEMBER_COLORS.inkDeep} />
                <Text style={styles.datePillText}>{todayDateParts.fullShort}</Text>
              </View>
            }
            cowLabel={t('animalCowLabel')}
            cowValueText={
              todayAgg.cow.count > 0
                ? formatBucketQty(todayAgg.cow.quantity, todayAgg.cow.unit)
                : todayAgg.count === 0
                ? '—'
                : formatLocalizedMilkQuantity(0, todayDisplayUnit, locale)
            }
            buffaloLabel={t('animalBuffaloLabel')}
            buffaloValueText={
              todayAgg.buffalo.count > 0
                ? formatBucketQty(todayAgg.buffalo.quantity, todayAgg.buffalo.unit)
                : todayAgg.count === 0
                ? '—'
                : formatLocalizedMilkQuantity(0, todayDisplayUnit, locale)
            }
            totalLabel={t('memberTotalLabel')}
            totalValueText={
              todayAgg.count === 0
                ? '—'
                : todayAgg.hasMixedUnits
                ? '—'
                : formatBucketQty(todayAgg.totalQuantity, todayAgg.totalUnit)
            }
            emptyNotice={
              todayAgg.count === 0
                ? {
                    title: t('farmerHomeNoTodayTitle'),
                    subtitle: t('farmerHomeNoTodaySub'),
                  }
                : null
            }
            mixedUnitNotice={todayAgg.hasMixedUnits ? t('memberMixedUnitsNotice') : null}
            testID="member-home-today-card"
          />

          {/* 3-Column Quality & Rate Metric Row (FAT | SNF | Rate) */}
          <View style={styles.metricRow3}>
            <View style={styles.metricMiniCard}>
              <MemberDropletFilledIcon size={22} />
              <Text style={styles.metricMiniLabel} numberOfLines={1}>
                {t('farmerHomeFatLabel')}
              </Text>
              <Text style={styles.metricMiniValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                {todayAgg.avgFat != null ? formatLocalizedPercent(todayAgg.avgFat, locale) : '—'}
              </Text>
            </View>

            <View style={styles.metricMiniCard}>
              <MemberLabFlaskIcon size={22} />
              <Text style={styles.metricMiniLabel} numberOfLines={1}>
                {t('farmerHomeSnfLabel')}
              </Text>
              <Text style={styles.metricMiniValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                {todayAgg.avgSnf != null ? formatLocalizedPercent(todayAgg.avgSnf, locale) : '—'}
              </Text>
            </View>

            <View style={styles.metricMiniCard}>
              <MemberRupeeIcon size={20} />
              <Text style={styles.metricMiniLabel} numberOfLines={1}>
                {t('memberRatePerUnitLabel', { unit: rateUnitShort })}
              </Text>
              <Text style={styles.metricMiniValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                {todayAgg.avgRate != null
                  ? formatLocalizedCurrency(todayAgg.avgRate, locale, { decimals: 2 })
                  : '—'}
              </Text>
            </View>
          </View>

          {/* Show CLR chip only when present on today's collection records */}
          {todayAgg.avgClr != null ? (
            <View style={styles.clrStrip}>
              <Text style={styles.clrStripLabel}>CLR</Text>
              <Text style={styles.clrStripValue}>
                {todayAgg.avgClr.toFixed(1)}
              </Text>
              {todayAgg.totalAmount > 0 ? (
                <>
                  <View style={styles.clrDot} />
                  <Text style={styles.clrStripLabel}>{t('farmerHomeTodayValueLabel')}:</Text>
                  <Text style={styles.clrStripValue}>
                    {formatLocalizedCurrency(todayAgg.totalAmount, locale, { decimals: 2 })}
                  </Text>
                </>
              ) : null}
            </View>
          ) : null}

          {/* Wallet / Khata Balance Card (Preserves balance, status badge, credits, feed & other debits) */}
          <Pressable
            onPress={() => router.push('/(main)/ledger' as any)}
            accessibilityRole="button"
            style={({ pressed }) => [styles.walletCard, pressed && styles.pressed]}
            testID="member-home-wallet-card"
          >
            <View style={styles.walletTopRow}>
              <MemberWalletIcon size={38} />
              <View style={styles.walletMidCol}>
                <Text style={styles.walletLabel} numberOfLines={1}>
                  {t('farmerHomeKhataCardTitle')}
                </Text>
                <Text style={styles.walletAmount} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>
                  {isErrorLedger ? '—' : formatLocalizedCurrency(balanceNum, locale, { decimals: 2 })}
                </Text>
              </View>
              <View style={styles.walletBtn}>
                <Text style={styles.walletBtnText}>{t('memberViewDetailsBtn')}</Text>
                <MemberArrowRightIcon size={13} color={MEMBER_COLORS.inkDeep} />
              </View>
            </View>

            <View style={styles.walletStatsRow}>
              <View style={styles.walletStatItem}>
                <Text style={styles.walletStatLabel}>{t('farmerHomeMilkCreditsStat')}</Text>
                <Text style={styles.walletStatCredit}>
                  {formatLocalizedCurrency(khata?.totalMilkEarnings ?? 0, locale, {
                    decimals: 2,
                    showPlusSign: true,
                  })}
                </Text>
              </View>
              <View style={styles.walletStatDivider} />
              <View style={styles.walletStatItem}>
                <Text style={styles.walletStatLabel}>{t('farmerHomeFeedDebitsStat')}</Text>
                <Text style={styles.walletStatDebit}>
                  -{formatLocalizedCurrency(Math.abs(khata?.totalFeedDebits ?? 0), locale, { decimals: 2 })}
                </Text>
                {(khata?.totalOtherDeductions ?? 0) > 0 ? (
                  <Text style={styles.walletStatOther} numberOfLines={1}>
                    {t('farmerHomeOtherDebitsStat')}: -
                    {formatLocalizedCurrency(Math.abs(khata?.totalOtherDeductions ?? 0), locale, {
                      decimals: 2,
                    })}
                  </Text>
                ) : null}
              </View>
              <ClayBadge
                label={
                  balanceNum >= 0 ? t('farmerHomePayableToYou') : t('farmerHomeDueToDairy')
                }
                variant={balanceNum >= 0 ? 'success' : 'error'}
              />
            </View>
          </Pressable>

          {/* Recent Entries Section */}
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleGroup}>
                <MemberClockIcon size={19} color={MEMBER_COLORS.inkDeep} />
                <Text style={styles.sectionTitle}>{t('memberRecentEntriesTitle')}</Text>
              </View>
              <Pressable
                onPress={() => router.push('/(main)/collection' as any)}
                accessibilityRole="button"
                hitSlop={8}
                style={({ pressed }) => [styles.seeAllBtn, pressed && styles.pressed]}
              >
                <Text style={styles.seeAllText}>{t('memberSeeAllBtn')}</Text>
                <MemberArrowRightIcon size={14} color={MEMBER_COLORS.forestAction} />
              </Pressable>
            </View>

            <View style={styles.recentCard}>
              {recentRecords.length === 0 ? (
                <View style={styles.recentEmpty}>
                  <Text style={styles.recentEmptyText}>{t('memberNoRecentEntries')}</Text>
                </View>
              ) : (
                recentRecords.map((rec, idx) => {
                  const recDate = formatIsoDateBadgeParts(rec.collectionDate, locale);
                  const recUnit = (rec as any).measurementUnit || 'LITERS';
                  const recQty = Number(
                    rec.quantityLiters ?? (rec as any).weightLiters ?? (rec as any).quantity ?? 0
                  );
                  const recShift = String(rec.shift ?? (rec as any).shiftType ?? 'MORNING').toUpperCase();
                  const isEvening = recShift === 'EVENING';
                  return (
                    <Pressable
                      key={rec.id || `recent-${idx}`}
                      onPress={() => router.push('/(main)/collection' as any)}
                      accessibilityRole="button"
                      style={({ pressed }) => [
                        styles.recentRow,
                        idx > 0 && styles.recentRowBorder,
                        pressed && styles.rowPressed,
                      ]}
                    >
                      <View style={styles.recentCalBox}>
                        <MemberCalendarIcon size={18} color={MEMBER_COLORS.inkDeep} />
                      </View>
                      <View style={styles.recentInfoCol}>
                        <Text style={styles.recentDateLine} numberOfLines={1}>
                          {recDate.fullShort}
                          {rec.collectionTime
                            ? ` • ${format12HourShiftTime(rec.collectionTime)}`
                            : ''}
                        </Text>
                        <Text style={styles.recentMetaLine} numberOfLines={1}>
                          {formatLocalizedMilkQuantity(recQty, recUnit, locale)} •{' '}
                          {formatLocalizedCurrency(rec.totalAmount ?? 0, locale, { decimals: 2 })}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.recentShiftPill,
                          isEvening ? styles.shiftPillEvening : styles.shiftPillMorning,
                        ]}
                      >
                        <Text
                          style={[
                            styles.recentShiftPillText,
                            isEvening ? styles.shiftPillEveningText : styles.shiftPillMorningText,
                          ]}
                        >
                          {isEvening ? t('farmerHomeEveningLabel') : t('farmerHomeMorningLabel')}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })
              )}
            </View>
          </View>

          {/* Clean Integration Boundary for Sponsored Ads (hides completely when no real campaign exists) */}
          <MemberSponsoredAdSlot
            dairyId={session?.dairyId}
            placement="MEMBER_HOME"
            sponsoredLabel={t('memberSponsoredLabel')}
            defaultCtaLabel={t('memberLearnMoreBtn')}
          />

          {/* Monthly Performance Summary (Preserves existing Home feature) */}
          <View style={styles.monthlyCard}>
            <View style={styles.monthlyHeaderRow}>
              <Text style={styles.monthlyTitle} numberOfLines={1}>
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
              <View style={styles.monthlyCell}>
                <Text style={styles.monthlyCellLabel}>{t('farmerHomeTotalVolLabel')}</Text>
                <Text style={styles.monthlyCellValue}>
                  {formatLocalizedMilkQuantity(monthlySummary?.totalLiters ?? 0, 'LITERS', locale)}
                </Text>
              </View>
              <View style={styles.monthlyCell}>
                <Text style={styles.monthlyCellLabel}>{t('farmerHomeAvgFatSnfLabel')}</Text>
                <Text style={styles.monthlyCellValue}>
                  {formatLocalizedPercent(monthlySummary?.avgFat ?? 0, locale)} /{' '}
                  {formatLocalizedPercent(monthlySummary?.avgSnf ?? 0, locale)}
                </Text>
              </View>
              <View style={styles.monthlyCell}>
                <Text style={styles.monthlyCellLabel}>{t('farmerHomeCowVolLabel')}</Text>
                <Text style={styles.monthlyCellValue}>
                  {formatLocalizedMilkQuantity(monthlySummary?.cowLiters ?? 0, 'LITERS', locale)}
                </Text>
              </View>
              <View style={styles.monthlyCell}>
                <Text style={styles.monthlyCellLabel}>{t('farmerHomeBuffaloVolLabel')}</Text>
                <Text style={styles.monthlyCellValue}>
                  {formatLocalizedMilkQuantity(
                    monthlySummary?.buffaloLiters ?? 0,
                    'LITERS',
                    locale
                  )}
                </Text>
              </View>
            </View>
          </View>

          {/* Latest Bill / Payment Status Summary */}
          <Pressable
            onPress={() => router.push('/(main)/bills' as any)}
            accessibilityRole="button"
            style={({ pressed }) => [styles.monthlyCard, pressed && styles.pressed]}
          >
            <View style={styles.monthlyHeaderRow}>
              <Text style={styles.monthlyTitle} numberOfLines={1}>
                {t('farmerHomeLatestBillTitle')}
              </Text>
              {latestBill ? (
                <ClayBadge
                  label={latestBill.paymentStatus || latestBill.billStatus || 'UNPAID'}
                  variant={latestBill.paymentStatus === 'PAID' ? 'success' : 'warning'}
                />
              ) : null}
            </View>
            {latestBill ? (
              <Text style={styles.recentMetaLine} numberOfLines={2}>
                {latestBill.cycleLabel} ·{' '}
                {formatLocalizedCurrency(
                  latestBill.remainingPayable ?? latestBill.netPayableAmount ?? 0,
                  locale,
                  { decimals: 2 }
                )}
              </Text>
            ) : (
              <Text style={styles.recentEmptyText}>{t('farmerHomeNoBillsShort')}</Text>
            )}
          </Pressable>

          {/* Quick Actions */}
          <View style={styles.quickActionsRow}>
            <Pressable
              onPress={() => router.push('/(main)/collection' as any)}
              style={({ pressed }) => [styles.quickActionCard, pressed && styles.pressed]}
            >
              <NavMilkIcon size={24} color={MEMBER_COLORS.totalBarGreen} />
              <Text style={styles.quickActionText} numberOfLines={1}>
                {t('farmerHomeQuickHistory')}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => router.push('/(main)/bills' as any)}
              style={({ pressed }) => [styles.quickActionCard, pressed && styles.pressed]}
            >
              <NavBillsIcon size={24} color={MEMBER_COLORS.totalBarGreen} />
              <Text style={styles.quickActionText} numberOfLines={1}>
                {t('farmerHomeQuickStatements')}
              </Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>

      <DairySwitchModal
        visible={switchModalVisible}
        onClose={() => setSwitchModalVisible(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: MEMBER_COLORS.screenCream,
  },
  scrollContent: {
    paddingBottom: 24,
  },
  body: {
    paddingHorizontal: 14,
    paddingTop: 4,
    gap: 12,
  },
  greetingSection: {
    gap: 4,
    marginBottom: 2,
  },
  greetingTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  greetingHeadline: {
    fontSize: 21,
    lineHeight: 27,
    fontWeight: '800',
    color: MEMBER_COLORS.inkDeep,
    flex: 1,
  },
  liveSyncPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: MEMBER_COLORS.cardSurfacePure,
    borderWidth: 1,
    borderColor: MEMBER_COLORS.cardBorder,
    borderRadius: MEMBER_RADIUS.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
    flexShrink: 0,
  },
  liveSyncDot: {
    width: 6.5,
    height: 6.5,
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
    color: MEMBER_COLORS.inkMuted,
  },
  dairyMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  dairySelector: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flex: 1,
    minWidth: 0,
  },
  dairySelectorText: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
    color: MEMBER_COLORS.inkBody,
    flexShrink: 1,
  },
  testFaceChip: {
    flexShrink: 0,
  },
  enrollmentBanner: {
    backgroundColor: DFARM_COLORS.brassPale,
    borderRadius: MEMBER_RADIUS.cardMd,
    borderWidth: 1.5,
    borderColor: DFARM_COLORS.brass,
    padding: 12,
    gap: 10,
  },
  enrollmentBannerHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  enrollmentIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: MEMBER_COLORS.sagePillBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  enrollmentTextCol: {
    flex: 1,
  },
  enrollmentTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: MEMBER_COLORS.inkDeep,
    marginBottom: 2,
  },
  enrollmentSub: {
    fontSize: 11.5,
    lineHeight: 16,
    color: MEMBER_COLORS.inkMuted,
  },
  enrollmentCta: {
    backgroundColor: MEMBER_COLORS.totalBarGreen,
    borderRadius: MEMBER_RADIUS.pill,
    paddingVertical: 9,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  enrollmentCtaText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  datePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: MEMBER_COLORS.neutralChipBg,
    borderWidth: 1,
    borderColor: MEMBER_COLORS.neutralChipBorder,
    borderRadius: MEMBER_RADIUS.pill,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  datePillText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: MEMBER_COLORS.inkDeep,
  },
  metricRow3: {
    flexDirection: 'row',
    gap: 9,
  },
  metricMiniCard: {
    flex: 1,
    backgroundColor: MEMBER_COLORS.cardSurface,
    borderRadius: MEMBER_RADIUS.cardMd,
    borderWidth: 1,
    borderColor: MEMBER_COLORS.cardBorder,
    paddingVertical: 11,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    ...MEMBER_SHADOWS.cardSoft,
  },
  metricMiniLabel: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: '600',
    color: MEMBER_COLORS.inkBody,
    textAlign: 'center',
  },
  metricMiniValue: {
    fontSize: 18,
    lineHeight: 22,
    fontWeight: '800',
    color: MEMBER_COLORS.inkDeep,
    textAlign: 'center',
  },
  clrStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: MEMBER_COLORS.sagePillBg,
    borderRadius: MEMBER_RADIUS.chip,
    borderWidth: 1,
    borderColor: MEMBER_COLORS.sagePillBorder,
    paddingVertical: 5,
    paddingHorizontal: 10,
  },
  clrStripLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: MEMBER_COLORS.inkMuted,
  },
  clrStripValue: {
    fontSize: 12.5,
    fontWeight: '800',
    color: MEMBER_COLORS.inkDeep,
  },
  clrDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: MEMBER_COLORS.inkMuted,
  },
  walletCard: {
    backgroundColor: MEMBER_COLORS.walletBgStart,
    borderRadius: MEMBER_RADIUS.card,
    borderWidth: 1,
    borderColor: MEMBER_COLORS.walletBorder,
    paddingHorizontal: 14,
    paddingVertical: 13,
    gap: 10,
    ...MEMBER_SHADOWS.cardSoft,
  },
  walletTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  walletMidCol: {
    flex: 1,
    minWidth: 0,
  },
  walletLabel: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '700',
    color: MEMBER_COLORS.inkBody,
  },
  walletAmount: {
    fontSize: 22,
    lineHeight: 27,
    fontWeight: '800',
    color: MEMBER_COLORS.inkDeep,
    marginTop: 1,
  },
  walletBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: MEMBER_COLORS.walletBtnBg,
    borderWidth: 1,
    borderColor: MEMBER_COLORS.walletBtnBorder,
    borderRadius: MEMBER_RADIUS.pill,
    paddingHorizontal: 12,
    paddingVertical: 7,
    flexShrink: 0,
    ...MEMBER_SHADOWS.pill,
  },
  walletBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: MEMBER_COLORS.inkDeep,
  },
  walletStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: 'rgba(20, 38, 27, 0.1)',
    paddingTop: 8,
    gap: 8,
  },
  walletStatItem: {
    flex: 1,
    minWidth: 0,
  },
  walletStatDivider: {
    width: 1,
    height: 26,
    backgroundColor: 'rgba(20, 38, 27, 0.14)',
  },
  walletStatLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: MEMBER_COLORS.inkMuted,
  },
  walletStatCredit: {
    fontSize: 12,
    fontWeight: '800',
    color: DFARM_COLORS.success,
    marginTop: 1,
  },
  walletStatDebit: {
    fontSize: 12,
    fontWeight: '800',
    color: DFARM_COLORS.error,
    marginTop: 1,
  },
  walletStatOther: {
    fontSize: 9.5,
    color: MEMBER_COLORS.inkMuted,
    marginTop: 1,
  },
  sectionBlock: {
    gap: 8,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  sectionTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  sectionTitle: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '800',
    color: MEMBER_COLORS.inkDeep,
  },
  seeAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  seeAllText: {
    fontSize: 13,
    fontWeight: '700',
    color: MEMBER_COLORS.forestAction,
  },
  recentCard: {
    backgroundColor: MEMBER_COLORS.cardSurface,
    borderRadius: MEMBER_RADIUS.card,
    borderWidth: 1,
    borderColor: MEMBER_COLORS.cardBorder,
    overflow: 'hidden',
    ...MEMBER_SHADOWS.cardSoft,
  },
  recentEmpty: {
    paddingVertical: 16,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  recentEmptyText: {
    fontSize: 12.5,
    color: MEMBER_COLORS.inkMuted,
    textAlign: 'center',
  },
  recentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 10,
  },
  recentRowBorder: {
    borderTopWidth: 1,
    borderTopColor: MEMBER_COLORS.cardDivider,
  },
  recentCalBox: {
    width: 34,
    height: 34,
    borderRadius: 9,
    backgroundColor: MEMBER_COLORS.screenCreamSoft,
    borderWidth: 1,
    borderColor: MEMBER_COLORS.cardDivider,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recentInfoCol: {
    flex: 1,
    minWidth: 0,
  },
  recentDateLine: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '700',
    color: MEMBER_COLORS.inkDeep,
  },
  recentMetaLine: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '600',
    color: MEMBER_COLORS.inkBody,
    marginTop: 1,
  },
  recentShiftPill: {
    borderRadius: MEMBER_RADIUS.pill,
    paddingHorizontal: 11,
    paddingVertical: 4,
    flexShrink: 0,
  },
  shiftPillMorning: {
    backgroundColor: MEMBER_COLORS.morningPillBg,
  },
  shiftPillEvening: {
    backgroundColor: MEMBER_COLORS.eveningPillBg,
  },
  recentShiftPillText: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  shiftPillMorningText: {
    color: MEMBER_COLORS.morningPillText,
  },
  shiftPillEveningText: {
    color: MEMBER_COLORS.eveningPillText,
  },
  monthlyCard: {
    backgroundColor: MEMBER_COLORS.cardSurface,
    borderRadius: MEMBER_RADIUS.card,
    borderWidth: 1,
    borderColor: MEMBER_COLORS.cardBorder,
    padding: 14,
    gap: 10,
    ...MEMBER_SHADOWS.cardSoft,
  },
  monthlyHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  monthlyTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    color: MEMBER_COLORS.inkDeep,
    flex: 1,
  },
  monthlyGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  monthlyCell: {
    flexBasis: '48%',
    flexGrow: 1,
    backgroundColor: MEMBER_COLORS.screenCreamSoft,
    borderRadius: DFARM_RADIUS.sm,
    borderWidth: 1,
    borderColor: MEMBER_COLORS.cardDivider,
    paddingVertical: 9,
    paddingHorizontal: 11,
  },
  monthlyCellLabel: {
    fontSize: 10.5,
    color: MEMBER_COLORS.inkMuted,
    marginBottom: 2,
  },
  monthlyCellValue: {
    fontSize: 13.5,
    fontWeight: '800',
    color: MEMBER_COLORS.inkDeep,
  },
  quickActionsRow: {
    flexDirection: 'row',
    gap: 9,
  },
  quickActionCard: {
    flex: 1,
    backgroundColor: MEMBER_COLORS.cardSurface,
    borderRadius: MEMBER_RADIUS.cardMd,
    borderWidth: 1,
    borderColor: MEMBER_COLORS.cardBorder,
    paddingVertical: 12,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    ...MEMBER_SHADOWS.cardSoft,
  },
  quickActionText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: MEMBER_COLORS.inkDeep,
    textAlign: 'center',
  },
  pressed: {
    transform: [{ scale: 0.98 }],
    opacity: 0.88,
  },
  rowPressed: {
    backgroundColor: MEMBER_COLORS.screenCreamSoft,
  },
});
