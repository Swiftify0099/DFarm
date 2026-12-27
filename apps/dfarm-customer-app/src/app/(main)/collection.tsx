import React, { useState, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  FlatList,
  Pressable,
  ScrollView,
  RefreshControl,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import {
  DFARM_COLORS,
  DFARM_TYPOGRAPHY,
  DFARM_RADIUS,
  ClayBadge,
  ClayModal,
  ClayButton,
  ClayInput,
  ClayEmptyState,
} from '../../design-system';
import { useAuth } from '../../features/auth/useAuth';
import { useCollection } from '../../features/collection/useCollection';
import { useProfile } from '../../features/profile/useProfile';
import { useMobileDevices } from '../../features/devices/useMobileDevices';
import { useRealtimeStatusStore } from '../../features/realtime/useCustomerRealtimeSync';
import { MilkCollectionRecord } from '../../types/collection';
import { CowIcon } from '../../assets/vectors/CowIcon';
import { BuffaloIcon } from '../../assets/vectors/BuffaloIcon';
import { ShiftSunIcon, ShiftMoonIcon, ReceiptSealIcon } from '../../assets/vectors/NavAssets';
import { DateRangePreset, exportMilkDiaryPdf } from '../../services/milk-diary-export';
import { OfflineSensitiveNoticeBanner } from '../../components/BusinessOperationFeedback';
import { DairySwitchModal } from '../../components/DairySwitchModal';
import { MemberHeroHeader } from '../../components/member/MemberHeroHeader';
import { MemberMilkSplitCard } from '../../components/member/MemberMilkSplitCard';
import {
  MemberArrowRightIcon,
  MemberBackArrowIcon,
  MemberBarChartIcon,
  MemberCalendarIcon,
  MemberChevronDownIcon,
  MemberChevronRightIcon,
  MemberClockIcon,
  MemberDairyBuildingIcon,
  MemberEveningMoonIcon,
  MemberMorningSunIcon,
} from '../../components/member/MemberIcons';
import {
  MEMBER_ASSETS,
  MEMBER_COLORS,
  MEMBER_RADIUS,
  MEMBER_SHADOWS,
} from '../../components/member/memberTheme';
import {
  aggregateMilkRecords,
  format12HourShiftTime,
  formatIsoDateBadgeParts,
  getIndiaBusinessDateIso,
  shiftIsoDate,
} from '../../features/collection/memberCollectionAggregation';
import {
  formatLocalizedCurrency,
  formatLocalizedMilkQuantity,
  formatLocalizedPercent,
  formatLocalizedRatePerUnit,
  formatLocalizedUnitLabel,
} from '../../features/i18n/formatters';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';

type CollectionDatePreset = 'today' | DateRangePreset;

interface DairyBookDayGroup {
  date: string;
  morningRecords: MilkCollectionRecord[];
  eveningRecords: MilkCollectionRecord[];
  totalLiters: number | null;
  unit: 'LITERS' | 'KG' | 'MIXED' | null;
  totalAmount: number;
}

function computeCollectionDateRange(
  preset: CollectionDatePreset,
  todayIso: string,
  customStart: string,
  customEnd: string
): { startDate?: string; endDate?: string } {
  if (preset === 'today') {
    return { startDate: todayIso, endDate: todayIso };
  }
  if (preset === '7d') {
    return { startDate: shiftIsoDate(todayIso, -6), endDate: todayIso };
  }
  if (preset === '30d') {
    return { startDate: shiftIsoDate(todayIso, -29), endDate: todayIso };
  }
  if (preset === 'custom') {
    return {
      startDate: /^\d{4}-\d{2}-\d{2}$/.test(customStart) ? customStart : undefined,
      endDate: /^\d{4}-\d{2}-\d{2}$/.test(customEnd) ? customEnd : undefined,
    };
  }
  return {};
}

export default function CollectionHistoryScreen() {
  const router = useRouter();
  const { locale, t } = useCustomerTranslation();
  const { session } = useAuth();
  const todayIso = useMemo(() => getIndiaBusinessDateIso(), []);

  const [datePreset, setDatePreset] = useState<CollectionDatePreset>('7d');
  const [customStartDate, setCustomStartDate] = useState<string>(() => shiftIsoDate(todayIso, -6));
  const [customEndDate, setCustomEndDate] = useState<string>(todayIso);
  const [appliedCustomStart, setAppliedCustomStart] = useState<string>(() =>
    shiftIsoDate(todayIso, -6)
  );
  const [appliedCustomEnd, setAppliedCustomEnd] = useState<string>(todayIso);
  const [datePickerModalVisible, setDatePickerModalVisible] = useState(false);
  const [customModalVisible, setCustomModalVisible] = useState(false);
  const [switchModalVisible, setSwitchModalVisible] = useState(false);

  const [shiftFilter, setShiftFilter] = useState<'ALL' | 'MORNING' | 'EVENING'>('ALL');
  const [animalFilter, setAnimalFilter] = useState<'ALL' | 'COW' | 'BUFFALO'>('ALL');
  const [viewMode, setViewMode] = useState<'LIST' | 'DAIRY_BOOK'>('LIST');
  const [selectedRecord, setSelectedRecord] = useState<MilkCollectionRecord | null>(null);
  const [exportingMode, setExportingMode] = useState<'download' | 'print' | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const { startDate, endDate } = useMemo(
    () => computeCollectionDateRange(datePreset, todayIso, appliedCustomStart, appliedCustomEnd),
    [datePreset, todayIso, appliedCustomStart, appliedCustomEnd]
  );

  const {
    collections,
    isLoadingCollections,
    isRefetchingCollections,
    refetchAll,
  } = useCollection({
    startDate,
    endDate,
    shift: shiftFilter,
    animalType: animalFilter,
    pageSize: datePreset === 'all' ? 500 : 250,
  });

  const { profile } = useProfile();
  const { unreadAlertsCount } = useMobileDevices(Boolean(session?.token));
  const realtimeState = useRealtimeStatusStore((s) => s.connectionState);

  useFocusEffect(
    useCallback(() => {
      refetchAll();
    }, [refetchAll])
  );

  // Authoritative aggregation (Cow/Buffalo & Morning/Evening separated, mixed units never summed)
  const filteredAgg = useMemo(() => aggregateMilkRecords(collections), [collections]);

  // Group records by date for Dairy Book view
  const dairyBookDays = useMemo<DairyBookDayGroup[]>(() => {
    const grouped = new Map<string, MilkCollectionRecord[]>();
    for (const rec of collections) {
      const dateKey = rec.collectionDate || 'Unknown';
      const bucket = grouped.get(dateKey);
      if (bucket) bucket.push(rec);
      else grouped.set(dateKey, [rec]);
    }
    return Array.from(grouped.entries())
      .map(([date, list]) => {
        const dayAgg = aggregateMilkRecords(list);
        const morningRecords = list.filter((r) => r.shift !== 'EVENING');
        const eveningRecords = list.filter((r) => r.shift === 'EVENING');
        return {
          date,
          morningRecords,
          eveningRecords,
          totalLiters: dayAgg.totalQuantity,
          unit: dayAgg.totalUnit,
          totalAmount: dayAgg.totalAmount,
        };
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [collections]);

  const sortedHistoryRecords = useMemo(() => {
    return [...collections].sort((a, b) => {
      const dc = String(b.collectionDate || '').localeCompare(String(a.collectionDate || ''));
      if (dc !== 0) return dc;
      if (a.shift !== b.shift) return a.shift === 'EVENING' ? -1 : 1;
      return String(b.collectionTime || '').localeCompare(String(a.collectionTime || ''));
    });
  }, [collections]);

  const handleApplyCustomRange = () => {
    const isoRe = /^\d{4}-\d{2}-\d{2}$/;
    if (!isoRe.test(customStartDate.trim()) || !isoRe.test(customEndDate.trim())) {
      Alert.alert(t('farmerColInvalidDateTitle'), t('farmerColInvalidDateMsg'));
      return;
    }
    if (customStartDate.trim() > customEndDate.trim()) {
      Alert.alert(t('farmerColInvalidRangeTitle'), t('farmerColInvalidRangeMsg'));
      return;
    }
    setAppliedCustomStart(customStartDate.trim());
    setAppliedCustomEnd(customEndDate.trim());
    setDatePreset('custom');
    setCustomModalVisible(false);
  };

  const handleExportOrPrint = async (mode: 'download' | 'print') => {
    if (exportingMode) return;
    setExportingMode(mode);
    setStatusBanner(null);
    try {
      const exportPreset: DateRangePreset = datePreset === 'today' ? 'custom' : datePreset;
      const result = await exportMilkDiaryPdf({
        preset: exportPreset,
        startDate,
        endDate,
        shift: shiftFilter,
        animalType: animalFilter,
        mode,
        records: collections,
        dairyName: profile?.dairyName,
        customerName: profile?.fullName,
        farmerCode: profile?.farmerCode,
      });
      setStatusBanner(result.message);
    } catch (err: any) {
      Alert.alert(
        mode === 'print' ? t('farmerColPrintFailedTitle') : t('farmerColPdfFailedTitle'),
        err?.message || t('milkExportPdfFailedMsg')
      );
    } finally {
      setExportingMode(null);
    }
  };

  const formatBucketQty = (qty: number | null, unit: 'LITERS' | 'KG' | 'MIXED' | null) => {
    if (qty == null || unit === null || unit === 'MIXED') return '—';
    return formatLocalizedMilkQuantity(qty, unit, locale);
  };

  const dateRangePillShort =
    datePreset === 'today'
      ? t('commonToday')
      : datePreset === '7d'
      ? t('memberDate7dShort')
      : datePreset === '30d'
      ? t('memberDate30dShort')
      : datePreset === 'custom'
      ? t('farmerColDateCustom')
      : t('memberFilterAllShort');

  const activeRangeBadgeLabel =
    datePreset === 'today'
      ? formatIsoDateBadgeParts(todayIso, locale).fullShort
      : datePreset === 'custom' && startDate && endDate
      ? startDate === endDate
        ? formatIsoDateBadgeParts(startDate, locale).fullShort
        : `${startDate} → ${endDate}`
      : formatIsoDateBadgeParts(todayIso, locale).fullShort;

  const summaryCardTitle =
    datePreset === 'today'
      ? t('memberTodaySummaryTitle')
      : t('memberPeriodSummaryTitle');

  const fallbackUnit: 'LITERS' | 'KG' =
    filteredAgg.totalUnit === 'KG' || filteredAgg.cow.unit === 'KG' || filteredAgg.buffalo.unit === 'KG'
      ? 'KG'
      : 'LITERS';

  const formatAnimalLabel = (animal?: string) =>
    animal === 'BUFFALO' ? t('animalBuffaloLabel') : t('animalCowLabel');

  const formatShiftLabel = (shift?: string) =>
    shift === 'EVENING' ? t('farmerHomeEveningLabel') : t('farmerHomeMorningLabel');

  const renderShiftSlot = (shiftType: 'MORNING' | 'EVENING', records: MilkCollectionRecord[]) => {
    const isEvening = shiftType === 'EVENING';
    return (
      <View style={[styles.shiftBlock, isEvening ? styles.eveningBlock : styles.morningBlock]}>
        <View style={styles.shiftBlockHeader}>
          <View style={styles.shiftTitleGroup}>
            {isEvening ? <ShiftMoonIcon size={15} /> : <ShiftSunIcon size={15} />}
            <Text style={styles.shiftBlockTitle}>
              {isEvening ? t('farmerHomeEveningLabel') : t('farmerHomeMorningLabel')}
            </Text>
          </View>
          <Text style={styles.shiftEntryCount}>
            {records.length === 0
              ? t('farmerColNoEntryShort')
              : `${records.length} ${
                  records.length === 1 ? t('farmerColPourSingular') : t('farmerColPourPlural')
                }`}
          </Text>
        </View>

        {records.length === 0 ? (
          <Text style={styles.noShiftText}>—</Text>
        ) : (
          records.map((rec) => {
            const unit = (rec as any).measurementUnit || 'LITERS';
            return (
              <Pressable
                key={rec.id}
                onPress={() => setSelectedRecord(rec)}
                style={({ pressed }) => [styles.shiftPourRow, pressed && styles.pressed]}
              >
                <View style={styles.shiftPourLeft}>
                  <ClayBadge
                    label={formatAnimalLabel(rec.animalType)}
                    variant={rec.animalType === 'BUFFALO' ? 'buffalo' : 'cow'}
                    icon={
                      rec.animalType === 'BUFFALO' ? (
                        <BuffaloIcon size={11} />
                      ) : (
                        <CowIcon size={11} />
                      )
                    }
                  />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.pourQtyText}>
                      {formatLocalizedMilkQuantity(rec.quantityLiters ?? 0, unit, locale)}
                    </Text>
                    <Text style={styles.pourQualityText}>
                      {t('farmerHomeFatLabel')} {formatLocalizedPercent(rec.fatPercentage ?? 0, locale)}
                      {rec.snfPercentage != null
                        ? ` • ${t('farmerHomeSnfLabel')} ${formatLocalizedPercent(
                            rec.snfPercentage,
                            locale
                          )}`
                        : ''}
                      {rec.lactometerReading != null ? ` • CLR ${rec.lactometerReading}` : ''} •{' '}
                      {formatLocalizedRatePerUnit(rec.ratePerLiter ?? 0, unit, locale)}
                    </Text>
                  </View>
                </View>

                <View style={styles.shiftPourRight}>
                  <Text style={styles.pourAmountText}>
                    {formatLocalizedCurrency(rec.totalAmount ?? 0, locale, { decimals: 2 })}
                  </Text>
                  <Text style={styles.pourReceiptText}>#{rec.receiptNumber}</Text>
                </View>
              </Pressable>
            );
          })
        )}
      </View>
    );
  };

  const renderTopSection = () => (
    <View style={styles.topSectionWrap}>
      {/* Curved Forest-Emerald Hero Banner */}
      <MemberHeroHeader
        rightVariant="calendar"
        unreadAlertsCount={unreadAlertsCount}
        onPressBell={() => router.push('/(main)/security/devices' as any)}
        onPressRightAction={() => setCustomModalVisible(true)}
        rightActionAccessibilityLabel={t('farmerColCustomDateModalTitle')}
        testID="member-collection-hero"
      />

      <View style={styles.controlsInner}>
        {/* Back Arrow + Collection Title + Live Sync Pill */}
        <View style={styles.pageTitleRow}>
          <Pressable
            onPress={() => router.push('/(main)' as any)}
            accessibilityRole="button"
            accessibilityLabel={t('navGoBackA11y')}
            hitSlop={8}
            style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}
          >
            <MemberBackArrowIcon size={23} color={MEMBER_COLORS.inkDeep} />
          </Pressable>
          <Text style={styles.pageTitle} numberOfLines={1}>
            {t('farmerTabCollection')}
          </Text>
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
        </View>

        {/* Dairy Selector + Active Date Pill Row */}
        <View style={styles.dairyAndDateRow}>
          <Pressable
            onPress={() => setSwitchModalVisible(true)}
            accessibilityRole="button"
            accessibilityLabel={t('dairySwitchTitle')}
            style={({ pressed }) => [styles.dairySelector, pressed && styles.pressed]}
          >
            <MemberDairyBuildingIcon size={19} color={MEMBER_COLORS.inkDeep} />
            <Text style={styles.dairyNameText} numberOfLines={1}>
              {profile?.dairyName || session?.dairyName || t('farmerHomeDefaultDairy')}
            </Text>
            <MemberChevronDownIcon size={15} color={MEMBER_COLORS.inkDeep} />
          </Pressable>

          <Pressable
            onPress={() => setCustomModalVisible(true)}
            accessibilityRole="button"
            style={({ pressed }) => [styles.dateHeaderPill, pressed && styles.pressed]}
          >
            <MemberCalendarIcon size={14} color={MEMBER_COLORS.totalBarGreen} />
            <Text style={styles.dateHeaderPillText} numberOfLines={1}>
              {activeRangeBadgeLabel}
            </Text>
            <MemberChevronDownIcon size={13} color={MEMBER_COLORS.inkDeep} />
          </Pressable>
        </View>

        <OfflineSensitiveNoticeBanner />

        {/* 3-Column Inline Filter Bar (Date Range | Milk Type | Shift) */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterBarRow}
        >
          {/* Date Range Dropdown */}
          <View style={styles.filterGroup}>
            <Text style={styles.filterGroupLabel}>{t('memberFilterDateRangeLabel')}</Text>
            <Pressable
              onPress={() => setDatePickerModalVisible(true)}
              accessibilityRole="button"
              style={({ pressed }) => [styles.dateDropdownBtn, pressed && styles.pressed]}
            >
              <MemberCalendarIcon size={13} color={MEMBER_COLORS.inkDeep} />
              <Text style={styles.dateDropdownText}>{dateRangePillShort}</Text>
              <MemberChevronDownIcon size={13} color={MEMBER_COLORS.inkDeep} />
            </Pressable>
          </View>

          <View style={styles.filterVertDivider} />

          {/* Milk Type Segmented Pills */}
          <View style={styles.filterGroup}>
            <Text style={styles.filterGroupLabel}>{t('memberFilterMilkTypeLabel')}</Text>
            <View style={styles.segmentedRow}>
              {(
                [
                  { id: 'ALL', label: t('memberFilterAllShort') },
                  { id: 'COW', label: t('animalCowLabel') },
                  { id: 'BUFFALO', label: t('animalBuffaloLabel') },
                ] as const
              ).map((item) => {
                const active = animalFilter === item.id;
                return (
                  <Pressable
                    key={`animal-${item.id}`}
                    onPress={() => setAnimalFilter(item.id)}
                    style={({ pressed }) => [
                      styles.segPill,
                      active && styles.segPillActive,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={[styles.segPillText, active && styles.segPillTextActive]}>
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.filterVertDivider} />

          {/* Shift Segmented Pills */}
          <View style={styles.filterGroup}>
            <Text style={styles.filterGroupLabel}>{t('memberFilterShiftLabel')}</Text>
            <View style={styles.segmentedRow}>
              {(
                [
                  { id: 'ALL', label: t('memberFilterAllShort') },
                  { id: 'MORNING', label: t('farmerHomeMorningLabel') },
                  { id: 'EVENING', label: t('farmerHomeEveningLabel') },
                ] as const
              ).map((item) => {
                const active = shiftFilter === item.id;
                return (
                  <Pressable
                    key={`shift-${item.id}`}
                    onPress={() => setShiftFilter(item.id)}
                    style={({ pressed }) => [
                      styles.segPill,
                      active && styles.segPillActive,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={[styles.segPillText, active && styles.segPillTextActive]}>
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </ScrollView>

        {/* Signature Summary Card (Sage Top Strip + Cow/Buffalo + Dark Green Total Bar) */}
        <MemberMilkSplitCard
          headerVariant="band"
          headerIcon={<MemberBarChartIcon size={18} color={MEMBER_COLORS.totalBarGreen} />}
          title={summaryCardTitle}
          rightBadge={
            <Text style={styles.summaryPoursMeta}>
              {t('farmerColPoursSummary', {
                count: filteredAgg.count,
                morning: filteredAgg.morning.count,
                evening: filteredAgg.evening.count,
              })}
            </Text>
          }
          cowLabel={t('animalCowLabel')}
          cowValueText={
            filteredAgg.cow.count > 0
              ? formatBucketQty(filteredAgg.cow.quantity, filteredAgg.cow.unit)
              : filteredAgg.count === 0
              ? '—'
              : formatLocalizedMilkQuantity(0, fallbackUnit, locale)
          }
          buffaloLabel={t('animalBuffaloLabel')}
          buffaloValueText={
            filteredAgg.buffalo.count > 0
              ? formatBucketQty(filteredAgg.buffalo.quantity, filteredAgg.buffalo.unit)
              : filteredAgg.count === 0
              ? '—'
              : formatLocalizedMilkQuantity(0, fallbackUnit, locale)
          }
          totalLabel={t('memberTotalLabel')}
          totalValueText={
            filteredAgg.count === 0
              ? '—'
              : filteredAgg.hasMixedUnits
              ? '—'
              : formatBucketQty(filteredAgg.totalQuantity, filteredAgg.totalUnit)
          }
          mixedUnitNotice={filteredAgg.hasMixedUnits ? t('memberMixedUnitsNotice') : null}
          testID="member-collection-summary-card"
        />

        {/* Period Amount + Weighted Avg Summary Strip (Preserves every filtered summary metric) */}
        <View style={styles.periodTotalsBar}>
          <Text style={styles.periodTotalsMeta} numberOfLines={1}>
            {t('farmerHomeFatLabel')}:{' '}
            <Text style={styles.periodTotalsBold}>
              {filteredAgg.avgFat != null ? formatLocalizedPercent(filteredAgg.avgFat, locale) : '—'}
            </Text>
            {'  |  '}
            {t('farmerHomeSnfLabel')}:{' '}
            <Text style={styles.periodTotalsBold}>
              {filteredAgg.avgSnf != null ? formatLocalizedPercent(filteredAgg.avgSnf, locale) : '—'}
            </Text>
          </Text>
          <Text style={styles.periodTotalsAmount}>
            {formatLocalizedCurrency(filteredAgg.totalAmount, locale, { decimals: 2 })}
          </Text>
        </View>

        {/* Side-by-Side Morning Shift & Evening Shift Cards */}
        <View style={styles.shiftCardsRow}>
          <Pressable
            onPress={() => setShiftFilter((prev) => (prev === 'MORNING' ? 'ALL' : 'MORNING'))}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.shiftCard,
              shiftFilter === 'MORNING' && styles.shiftCardSelected,
              pressed && styles.pressed,
            ]}
          >
            <View style={styles.shiftCardHeader}>
              <MemberMorningSunIcon size={18} />
              <Text style={styles.shiftCardTitle} numberOfLines={1}>
                {t('memberMorningShiftTitle')}
              </Text>
            </View>
            <View style={styles.shiftCardBody}>
              <View style={styles.shiftMetricLine}>
                <Text style={styles.shiftQtyValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>
                  {filteredAgg.morning.count > 0
                    ? formatBucketQty(filteredAgg.morning.quantity, filteredAgg.morning.unit)
                    : '—'}
                </Text>
                <Text style={styles.shiftTimeText} numberOfLines={1}>
                  {filteredAgg.morning.latestTime
                    ? format12HourShiftTime(filteredAgg.morning.latestTime)
                    : t('farmerColNoEntryShort')}
                </Text>
              </View>
              <View style={styles.shiftCardDivider} />
              <Text style={styles.shiftQualityLine} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                FAT:{' '}
                {filteredAgg.morning.avgFat != null
                  ? formatLocalizedPercent(filteredAgg.morning.avgFat, locale)
                  : '—'}
                {'  |  '}
                SNF:{' '}
                {filteredAgg.morning.avgSnf != null
                  ? formatLocalizedPercent(filteredAgg.morning.avgSnf, locale)
                  : '—'}
              </Text>
            </View>
          </Pressable>

          <Pressable
            onPress={() => setShiftFilter((prev) => (prev === 'EVENING' ? 'ALL' : 'EVENING'))}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.shiftCard,
              shiftFilter === 'EVENING' && styles.shiftCardSelected,
              pressed && styles.pressed,
            ]}
          >
            <View style={styles.shiftCardHeader}>
              <MemberEveningMoonIcon size={18} />
              <Text style={styles.shiftCardTitle} numberOfLines={1}>
                {t('memberEveningShiftTitle')}
              </Text>
            </View>
            <View style={styles.shiftCardBody}>
              <View style={styles.shiftMetricLine}>
                <Text style={styles.shiftQtyValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>
                  {filteredAgg.evening.count > 0
                    ? formatBucketQty(filteredAgg.evening.quantity, filteredAgg.evening.unit)
                    : '—'}
                </Text>
                <Text style={styles.shiftTimeText} numberOfLines={1}>
                  {filteredAgg.evening.latestTime
                    ? format12HourShiftTime(filteredAgg.evening.latestTime)
                    : t('farmerColNoEntryShort')}
                </Text>
              </View>
              <View style={styles.shiftCardDivider} />
              <Text style={styles.shiftQualityLine} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                FAT:{' '}
                {filteredAgg.evening.avgFat != null
                  ? formatLocalizedPercent(filteredAgg.evening.avgFat, locale)
                  : '—'}
                {'  |  '}
                SNF:{' '}
                {filteredAgg.evening.avgSnf != null
                  ? formatLocalizedPercent(filteredAgg.evening.avgSnf, locale)
                  : '—'}
              </Text>
            </View>
          </Pressable>
        </View>

        {/* Compact Toolbar: View Mode Toggle (List / Dairy Book) + Print / Export PDF */}
        <View style={styles.toolbarRow}>
          <View style={styles.viewModeSwitch}>
            <Pressable
              onPress={() => setViewMode('LIST')}
              style={[styles.viewModeBtn, viewMode === 'LIST' && styles.viewModeBtnActive]}
            >
              <Text
                style={[styles.viewModeBtnText, viewMode === 'LIST' && styles.viewModeBtnTextActive]}
              >
                {t('farmerColModeList')}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setViewMode('DAIRY_BOOK')}
              style={[styles.viewModeBtn, viewMode === 'DAIRY_BOOK' && styles.viewModeBtnActive]}
            >
              <Text
                style={[
                  styles.viewModeBtnText,
                  viewMode === 'DAIRY_BOOK' && styles.viewModeBtnTextActive,
                ]}
              >
                {t('farmerColModeBook')}
              </Text>
            </Pressable>
          </View>

          <View style={styles.pdfActions}>
            <Pressable
              onPress={() => handleExportOrPrint('print')}
              disabled={!!exportingMode}
              style={({ pressed }) => [styles.printBtn, pressed && styles.pressed]}
            >
              {exportingMode === 'print' ? (
                <ActivityIndicator size="small" color={MEMBER_COLORS.totalBarGreen} />
              ) : (
                <Text style={styles.printBtnText}>{t('farmerColPrintBtn')}</Text>
              )}
            </Pressable>
            <Pressable
              onPress={() => handleExportOrPrint('download')}
              disabled={!!exportingMode}
              style={({ pressed }) => [styles.exportPdfBtn, pressed && styles.pressed]}
            >
              {exportingMode === 'download' ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.exportPdfBtnText}>{t('farmerColExportPdfShort')}</Text>
              )}
            </Pressable>
          </View>
        </View>

        {statusBanner ? (
          <View style={styles.statusBanner}>
            <Text style={styles.statusBannerText}>{statusBanner}</Text>
          </View>
        ) : null}

        {/* Section Header: Collection History + See All */}
        <View style={styles.historyHeaderRow}>
          <View style={styles.historyTitleGroup}>
            <MemberClockIcon size={19} color={MEMBER_COLORS.inkDeep} />
            <Text style={styles.historySectionTitle}>{t('memberCollectionHistoryTitle')}</Text>
          </View>
          <Pressable
            onPress={() => setDatePreset('all')}
            accessibilityRole="button"
            hitSlop={8}
            style={({ pressed }) => [styles.seeAllBtn, pressed && styles.pressed]}
          >
            <Text style={styles.seeAllText}>{t('memberSeeAllBtn')}</Text>
            <MemberArrowRightIcon size={14} color={MEMBER_COLORS.forestAction} />
          </Pressable>
        </View>
      </View>
    </View>
  );

  const renderHistoryRow = ({ item }: { item: MilkCollectionRecord }) => {
    const unit = (item as any).measurementUnit || 'LITERS';
    const isBuffalo = item.animalType === 'BUFFALO';
    const isEvening = item.shift === 'EVENING';
    const dateParts = formatIsoDateBadgeParts(item.collectionDate, locale);

    return (
      <View style={styles.listRowPad}>
        <Pressable
          onPress={() => setSelectedRecord(item)}
          accessibilityRole="button"
          style={({ pressed }) => [styles.historyCard, pressed && styles.pressed]}
        >
          {/* Green-tinted Date Pill */}
          <View style={styles.dateBadgeBox}>
            <Text style={styles.dateBadgeDay}>{dateParts.day}</Text>
            <Text style={styles.dateBadgeMonthYear} numberOfLines={2}>
              {dateParts.month}
              {'\n'}
              {dateParts.year}
            </Text>
          </View>

          {/* Animal Cutout Image */}
          <Image
            source={isBuffalo ? MEMBER_ASSETS.buffaloCutout : MEMBER_ASSETS.cowCutout}
            resizeMode="contain"
            accessible={false}
            style={isBuffalo ? styles.rowBuffaloImg : styles.rowCowImg}
          />

          {/* Shift Pill + Category & Qty + Quality Meta */}
          <View style={styles.rowCenterCol}>
            <View
              style={[
                styles.rowShiftBadge,
                isEvening ? styles.shiftPillEvening : styles.shiftPillMorning,
              ]}
            >
              <Text
                style={[
                  styles.rowShiftBadgeText,
                  isEvening ? styles.shiftPillEveningText : styles.shiftPillMorningText,
                ]}
              >
                {formatShiftLabel(item.shift)}
              </Text>
            </View>
            <Text style={styles.rowAnimalQtyText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {formatAnimalLabel(item.animalType)} •{' '}
              {formatLocalizedMilkQuantity(item.quantityLiters ?? 0, unit, locale)}
            </Text>
            <Text style={styles.rowQualitySub} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              FAT {formatLocalizedPercent(item.fatPercentage ?? 0, locale)}
              {item.snfPercentage != null
                ? ` · SNF ${formatLocalizedPercent(item.snfPercentage, locale)}`
                : ''}
              {item.lactometerReading != null ? ` · CLR ${item.lactometerReading}` : ''}
            </Text>
          </View>

          <View style={styles.rowVertDivider} />

          {/* Rate Column */}
          <View style={styles.rowRateCol}>
            <Text style={styles.rowColLabel}>{t('farmerHomeRatePerUnitLabel')}</Text>
            <Text style={styles.rowRateVal} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {formatLocalizedCurrency(item.ratePerLiter ?? 0, locale, { decimals: 2 })}
            </Text>
          </View>

          <View style={styles.rowVertDivider} />

          {/* Amount Column */}
          <View style={styles.rowAmountCol}>
            <Text style={styles.rowColLabel}>{t('farmerHomeValueLabel')}</Text>
            <Text style={styles.rowAmountVal} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {formatLocalizedCurrency(item.totalAmount ?? 0, locale, { decimals: 2 })}
            </Text>
          </View>

          <MemberChevronRightIcon size={16} color={MEMBER_COLORS.totalBarGreen} />
        </Pressable>
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar style="light" />

      {viewMode === 'DAIRY_BOOK' ? (
        <FlatList
          data={dairyBookDays}
          keyExtractor={(item) => item.date}
          ListHeaderComponent={renderTopSection()}
          ListEmptyComponent={
            isLoadingCollections ? undefined : (
              <View style={styles.emptyPad}>
                <ClayEmptyState
                  title={t('farmerColNoEntriesTitle')}
                  description={t('farmerColNoEntriesSub')}
                />
              </View>
            )
          }
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={isRefetchingCollections}
              onRefresh={refetchAll}
              tintColor={MEMBER_COLORS.totalBarGreen}
              colors={[MEMBER_COLORS.totalBarGreen]}
            />
          }
          renderItem={({ item }) => (
            <View style={styles.listRowPad}>
              <View style={styles.dayCard}>
                <View style={styles.dayCardHeader}>
                  <View>
                    <Text style={styles.dayDateTitle}>
                      {formatIsoDateBadgeParts(item.date, locale).fullShort}
                    </Text>
                    <Text style={styles.daySubMeta}>
                      {t('farmerColDailyTotalLabel')}{' '}
                      {item.totalLiters != null &&
                      (item.unit === 'LITERS' || item.unit === 'KG')
                        ? formatLocalizedMilkQuantity(item.totalLiters, item.unit, locale)
                        : '—'}
                    </Text>
                  </View>
                  <View style={styles.dayTotalBadge}>
                    <Text style={styles.dayTotalAmount}>
                      {formatLocalizedCurrency(item.totalAmount, locale, { decimals: 2 })}
                    </Text>
                  </View>
                </View>

                {(shiftFilter === 'ALL' || shiftFilter === 'MORNING') &&
                  renderShiftSlot('MORNING', item.morningRecords)}
                {(shiftFilter === 'ALL' || shiftFilter === 'EVENING') &&
                  renderShiftSlot('EVENING', item.eveningRecords)}
              </View>
            </View>
          )}
        />
      ) : (
        <FlatList
          data={sortedHistoryRecords}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={renderTopSection()}
          ListEmptyComponent={
            isLoadingCollections ? undefined : (
              <View style={styles.emptyPad}>
                <ClayEmptyState
                  title={t('farmerColNoEntriesTitle')}
                  description={t('farmerColNoMatchListSub')}
                />
              </View>
            )
          }
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={isRefetchingCollections}
              onRefresh={refetchAll}
              tintColor={MEMBER_COLORS.totalBarGreen}
              colors={[MEMBER_COLORS.totalBarGreen]}
            />
          }
          renderItem={renderHistoryRow}
        />
      )}

      {/* Date Range Preset Picker Modal */}
      <ClayModal
        visible={datePickerModalVisible}
        onClose={() => setDatePickerModalVisible(false)}
        title={t('memberFilterDateModalTitle')}
      >
        <View style={styles.presetModalBody}>
          {(
            [
              { id: 'today', label: t('commonToday') },
              { id: '7d', label: t('farmerColDate7d') },
              { id: '30d', label: t('farmerColDate30d') },
              { id: 'all', label: t('farmerColDateAll') },
              { id: 'custom', label: t('farmerColDateCustom') },
            ] as const
          ).map((opt) => {
            const isSelected = datePreset === opt.id;
            return (
              <Pressable
                key={opt.id}
                onPress={() => {
                  setDatePickerModalVisible(false);
                  if (opt.id === 'custom') {
                    setCustomModalVisible(true);
                  } else {
                    setDatePreset(opt.id);
                  }
                }}
                style={({ pressed }) => [
                  styles.presetOption,
                  isSelected && styles.presetOptionActive,
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  style={[
                    styles.presetOptionText,
                    isSelected && styles.presetOptionTextActive,
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </ClayModal>

      {/* Custom Date Range Filter Modal */}
      <ClayModal
        visible={customModalVisible}
        onClose={() => setCustomModalVisible(false)}
        title={t('farmerColCustomDateModalTitle')}
      >
        <View style={styles.customModalBody}>
          <ClayInput
            label={t('farmerColStartDateLabel')}
            value={customStartDate}
            onChangeText={setCustomStartDate}
            placeholder="2026-11-01"
          />
          <ClayInput
            label={t('farmerColEndDateLabel')}
            value={customEndDate}
            onChangeText={setCustomEndDate}
            placeholder="2026-12-27"
          />
          <View style={styles.customModalActions}>
            <ClayButton
              title={t('farmerColApplyFilterBtn')}
              onPress={handleApplyCustomRange}
              variant="primary"
              size="md"
            />
          </View>
        </View>
      </ClayModal>

      {/* Detailed Digital Receipt Modal (Preserves every field) */}
      {selectedRecord ? (
        <ClayModal
          visible={!!selectedRecord}
          onClose={() => setSelectedRecord(null)}
          title={t('farmerColReceiptModalTitle')}
          subtitle={t('farmerColReceiptSubtitle', { num: selectedRecord.receiptNumber })}
        >
          <View style={styles.modalContent}>
            <View style={styles.sealRow}>
              <ReceiptSealIcon size={28} />
              <ClayBadge label={t('farmerColBioAuthBadge')} variant="success" />
              <Text style={styles.timestampModal}>
                {selectedRecord.collectionDate} •{' '}
                {format12HourShiftTime(selectedRecord.collectionTime)}
              </Text>
            </View>

            <View style={styles.receiptTable}>
              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>{t('farmerColReceiptAnimal')}</Text>
                <Text style={styles.tableVal}>{formatAnimalLabel(selectedRecord.animalType)}</Text>
              </View>
              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>{t('farmerColReceiptShift')}</Text>
                <Text style={styles.tableVal}>{formatShiftLabel(selectedRecord.shift)}</Text>
              </View>
              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>{t('farmerColReceiptNetQty')}</Text>
                <Text style={styles.tableValBold}>
                  {formatLocalizedMilkQuantity(
                    selectedRecord.quantityLiters ?? 0,
                    (selectedRecord as any).measurementUnit || 'LITERS',
                    locale,
                    { style: 'long' }
                  )}
                </Text>
              </View>
              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>{t('farmerColReceiptFatFull')}</Text>
                <Text style={styles.tableVal}>
                  {formatLocalizedPercent(selectedRecord.fatPercentage ?? 0, locale)}
                </Text>
              </View>
              {selectedRecord.snfPercentage != null ? (
                <View style={styles.tableRow}>
                  <Text style={styles.tableLabel}>{t('farmerColReceiptSnfFull')}</Text>
                  <Text style={styles.tableVal}>
                    {formatLocalizedPercent(selectedRecord.snfPercentage, locale)}
                  </Text>
                </View>
              ) : null}
              {selectedRecord.lactometerReading != null ? (
                <View style={styles.tableRow}>
                  <Text style={styles.tableLabel}>{t('farmerColReceiptLactoFull')}</Text>
                  <Text style={styles.tableVal}>{selectedRecord.lactometerReading} CLR</Text>
                </View>
              ) : null}
              {selectedRecord.rateChartVersion != null ? (
                <View style={styles.tableRow}>
                  <Text style={styles.tableLabel}>Rate Chart</Text>
                  <Text style={styles.tableVal}>
                    v{selectedRecord.rateChartVersion}
                    {selectedRecord.axesMode ? ` · ${selectedRecord.axesMode}` : ''}
                  </Text>
                </View>
              ) : null}
              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>{t('farmerColReceiptOfficialRate')}</Text>
                <Text style={styles.tableVal}>
                  {formatLocalizedCurrency(selectedRecord.ratePerLiter ?? 0, locale, { decimals: 2 })}{' '}
                  /{' '}
                  {formatLocalizedUnitLabel(
                    (selectedRecord as any).measurementUnit === 'KG' ? 'KG' : 'LITERS',
                    locale,
                    'long'
                  )}
                </Text>
              </View>
              <View style={[styles.tableRow, styles.totalRow]}>
                <Text style={styles.totalLabel}>{t('farmerColReceiptGrossCredit')}</Text>
                <Text style={styles.totalVal}>
                  {formatLocalizedCurrency(selectedRecord.totalAmount ?? 0, locale, { decimals: 2 })}
                </Text>
              </View>
            </View>

            <View style={styles.operatorSignatureBox}>
              <Text style={styles.opLabel}>{t('farmerColReceiptCertifiedBy')}</Text>
              <Text style={styles.opName}>
                {selectedRecord.operatorName} ({selectedRecord.operatorId})
              </Text>
            </View>
          </View>
        </ClayModal>
      ) : null}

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
  listContent: {
    paddingBottom: 24,
    gap: 9,
  },
  topSectionWrap: {
    gap: 0,
  },
  controlsInner: {
    paddingHorizontal: 14,
    paddingTop: 2,
    gap: 10,
  },
  pageTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  backBtn: {
    paddingVertical: 4,
    paddingRight: 4,
  },
  pageTitle: {
    fontSize: 22,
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
  dairyAndDateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  dairySelector: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  dairyNameText: {
    fontSize: 14,
    fontWeight: '700',
    color: MEMBER_COLORS.inkDeep,
    flexShrink: 1,
  },
  dateHeaderPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: MEMBER_COLORS.sagePillBg,
    borderWidth: 1,
    borderColor: MEMBER_COLORS.sagePillBorder,
    borderRadius: 9,
    paddingHorizontal: 9,
    paddingVertical: 5,
    flexShrink: 0,
  },
  dateHeaderPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: MEMBER_COLORS.inkDeep,
  },
  filterBarRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 5,
    paddingVertical: 2,
  },
  filterGroup: {
    gap: 4,
  },
  filterGroupLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: MEMBER_COLORS.inkBody,
  },
  filterVertDivider: {
    width: 1,
    height: 32,
    backgroundColor: MEMBER_COLORS.verticalDivider,
    opacity: 0.7,
    marginBottom: 2,
  },
  dateDropdownBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: MEMBER_COLORS.cardSurfacePure,
    borderWidth: 1,
    borderColor: MEMBER_COLORS.cardBorder,
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 4.5,
    ...MEMBER_SHADOWS.pill,
  },
  dateDropdownText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: MEMBER_COLORS.inkDeep,
  },
  segmentedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  segPill: {
    backgroundColor: MEMBER_COLORS.neutralChipBg,
    borderWidth: 1,
    borderColor: MEMBER_COLORS.neutralChipBorder,
    borderRadius: MEMBER_RADIUS.pill,
    paddingHorizontal: 6.5,
    paddingVertical: 4.5,
  },
  segPillActive: {
    backgroundColor: MEMBER_COLORS.totalBarGreen,
    borderColor: MEMBER_COLORS.totalBarGreen,
  },
  segPillText: {
    fontSize: 10,
    fontWeight: '700',
    color: MEMBER_COLORS.inkDeep,
  },
  segPillTextActive: {
    color: '#FFFFFF',
  },
  summaryPoursMeta: {
    fontSize: 10.5,
    fontWeight: '700',
    color: MEMBER_COLORS.inkMuted,
  },
  periodTotalsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: MEMBER_COLORS.sagePillBg,
    borderWidth: 1,
    borderColor: MEMBER_COLORS.sagePillBorder,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
    gap: 8,
  },
  periodTotalsMeta: {
    fontSize: 11.5,
    color: MEMBER_COLORS.inkBody,
    flex: 1,
  },
  periodTotalsBold: {
    fontWeight: '800',
    color: MEMBER_COLORS.inkDeep,
  },
  periodTotalsAmount: {
    fontSize: 13.5,
    fontWeight: '800',
    color: MEMBER_COLORS.totalBarGreen,
  },
  shiftCardsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  shiftCard: {
    flex: 1,
    backgroundColor: MEMBER_COLORS.cardSurface,
    borderRadius: MEMBER_RADIUS.cardMd,
    borderWidth: 1,
    borderColor: MEMBER_COLORS.cardBorder,
    overflow: 'hidden',
    ...MEMBER_SHADOWS.cardSoft,
  },
  shiftCardSelected: {
    borderColor: MEMBER_COLORS.totalBarGreen,
    borderWidth: 1.5,
  },
  shiftCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: MEMBER_COLORS.sageHeaderStrip,
    borderBottomWidth: 1,
    borderBottomColor: MEMBER_COLORS.sageHeaderBorder,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  shiftCardTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: MEMBER_COLORS.inkDeep,
    flexShrink: 1,
  },
  shiftCardBody: {
    paddingHorizontal: 10,
    paddingVertical: 9,
    gap: 6,
  },
  shiftMetricLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 4,
  },
  shiftQtyValue: {
    fontSize: 19,
    lineHeight: 23,
    fontWeight: '800',
    color: MEMBER_COLORS.inkDeep,
    flexShrink: 1,
  },
  shiftTimeText: {
    fontSize: 11,
    fontWeight: '600',
    color: MEMBER_COLORS.inkBody,
    flexShrink: 0,
  },
  shiftCardDivider: {
    height: 1,
    backgroundColor: MEMBER_COLORS.cardDivider,
  },
  shiftQualityLine: {
    fontSize: 11,
    fontWeight: '600',
    color: MEMBER_COLORS.inkBody,
  },
  toolbarRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  viewModeSwitch: {
    flexDirection: 'row',
    backgroundColor: MEMBER_COLORS.cardSurfacePure,
    borderRadius: MEMBER_RADIUS.pill,
    borderWidth: 1,
    borderColor: MEMBER_COLORS.cardBorder,
    padding: 2,
  },
  viewModeBtn: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: MEMBER_RADIUS.pill,
  },
  viewModeBtnActive: {
    backgroundColor: MEMBER_COLORS.totalBarGreen,
  },
  viewModeBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: MEMBER_COLORS.inkMuted,
  },
  viewModeBtnTextActive: {
    color: '#FFFFFF',
  },
  pdfActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  printBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: MEMBER_RADIUS.pill,
    backgroundColor: MEMBER_COLORS.cardSurfacePure,
    borderWidth: 1.2,
    borderColor: MEMBER_COLORS.totalBarGreen,
    minWidth: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  printBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: MEMBER_COLORS.totalBarGreen,
  },
  exportPdfBtn: {
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: MEMBER_RADIUS.pill,
    backgroundColor: MEMBER_COLORS.totalBarGreen,
    minWidth: 88,
    alignItems: 'center',
    justifyContent: 'center',
  },
  exportPdfBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  statusBanner: {
    backgroundColor: DFARM_COLORS.successBg,
    borderColor: DFARM_COLORS.successBorder,
    borderWidth: 1,
    borderRadius: DFARM_RADIUS.sm,
    paddingVertical: 7,
    paddingHorizontal: 10,
  },
  statusBannerText: {
    fontSize: 11.5,
    color: DFARM_COLORS.success,
    fontWeight: '600',
  },
  historyHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  historyTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  historySectionTitle: {
    fontSize: 16,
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
  listRowPad: {
    paddingHorizontal: 14,
  },
  emptyPad: {
    paddingHorizontal: 14,
    paddingTop: 8,
  },
  historyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: MEMBER_COLORS.cardSurface,
    borderRadius: MEMBER_RADIUS.cardMd,
    borderWidth: 1,
    borderColor: MEMBER_COLORS.cardBorder,
    paddingHorizontal: 7,
    paddingVertical: 8,
    gap: 5,
    ...MEMBER_SHADOWS.cardSoft,
  },
  dateBadgeBox: {
    width: 36,
    paddingVertical: 4,
    borderRadius: MEMBER_RADIUS.dateBadge,
    backgroundColor: MEMBER_COLORS.dateBadgeBg,
    borderWidth: 1,
    borderColor: MEMBER_COLORS.dateBadgeBorder,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  dateBadgeDay: {
    fontSize: 12.5,
    lineHeight: 14,
    fontWeight: '800',
    color: MEMBER_COLORS.inkDeep,
  },
  dateBadgeMonthYear: {
    fontSize: 8.5,
    lineHeight: 10,
    fontWeight: '700',
    color: MEMBER_COLORS.inkBody,
    textAlign: 'center',
  },
  rowCowImg: {
    width: 34,
    height: 38,
    flexShrink: 0,
  },
  rowBuffaloImg: {
    width: 40,
    height: 32,
    flexShrink: 0,
  },
  rowCenterCol: {
    flex: 1.4,
    minWidth: 0,
    gap: 2,
  },
  rowShiftBadge: {
    alignSelf: 'flex-start',
    borderRadius: MEMBER_RADIUS.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  shiftPillMorning: {
    backgroundColor: MEMBER_COLORS.morningPillBg,
  },
  shiftPillEvening: {
    backgroundColor: MEMBER_COLORS.eveningPillBg,
  },
  rowShiftBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
  },
  shiftPillMorningText: {
    color: MEMBER_COLORS.morningPillText,
  },
  shiftPillEveningText: {
    color: MEMBER_COLORS.eveningPillText,
  },
  rowAnimalQtyText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: MEMBER_COLORS.inkDeep,
  },
  rowQualitySub: {
    fontSize: 9,
    fontWeight: '600',
    color: MEMBER_COLORS.inkMuted,
  },
  rowVertDivider: {
    width: 1,
    height: 32,
    backgroundColor: MEMBER_COLORS.cardDivider,
  },
  rowRateCol: {
    minWidth: 46,
    alignItems: 'flex-start',
  },
  rowAmountCol: {
    minWidth: 54,
    alignItems: 'flex-start',
  },
  rowColLabel: {
    fontSize: 9,
    fontWeight: '600',
    color: MEMBER_COLORS.inkMuted,
  },
  rowRateVal: {
    fontSize: 11.5,
    fontWeight: '800',
    color: MEMBER_COLORS.inkDeep,
    marginTop: 1,
  },
  rowAmountVal: {
    fontSize: 12,
    fontWeight: '800',
    color: MEMBER_COLORS.inkDeep,
    marginTop: 1,
  },
  dayCard: {
    backgroundColor: MEMBER_COLORS.cardSurface,
    borderRadius: MEMBER_RADIUS.cardMd,
    borderWidth: 1,
    borderColor: MEMBER_COLORS.cardBorder,
    padding: 13,
    gap: 10,
    ...MEMBER_SHADOWS.cardSoft,
  },
  dayCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: MEMBER_COLORS.cardDivider,
    paddingBottom: 8,
  },
  dayDateTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: MEMBER_COLORS.inkDeep,
  },
  daySubMeta: {
    fontSize: 11.5,
    color: MEMBER_COLORS.inkMuted,
    marginTop: 1,
  },
  dayTotalBadge: {
    backgroundColor: DFARM_COLORS.brassPale,
    borderWidth: 1,
    borderColor: DFARM_COLORS.brassBorder,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: DFARM_RADIUS.sm,
  },
  dayTotalAmount: {
    fontSize: 13.5,
    fontWeight: '800',
    color: MEMBER_COLORS.totalBarGreen,
  },
  shiftBlock: {
    borderRadius: DFARM_RADIUS.sm,
    padding: 10,
    borderWidth: 1,
    gap: 6,
  },
  morningBlock: {
    backgroundColor: DFARM_COLORS.warningBg,
    borderColor: DFARM_COLORS.warningBorder,
  },
  eveningBlock: {
    backgroundColor: DFARM_COLORS.infoBg,
    borderColor: DFARM_COLORS.infoBorder,
  },
  shiftBlockHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  shiftTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  shiftBlockTitle: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '800',
    color: MEMBER_COLORS.inkDeep,
  },
  shiftEntryCount: {
    fontSize: 11,
    fontWeight: '700',
    color: MEMBER_COLORS.inkMuted,
  },
  noShiftText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: MEMBER_COLORS.inkMuted,
    paddingLeft: 4,
  },
  shiftPourRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: MEMBER_COLORS.cardSurfacePure,
    padding: 8,
    borderRadius: DFARM_RADIUS.sm,
    borderWidth: 1,
    borderColor: MEMBER_COLORS.cardBorder,
  },
  shiftPourLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  pourQtyText: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '800',
    color: MEMBER_COLORS.inkDeep,
  },
  pourQualityText: {
    fontSize: 10.5,
    color: MEMBER_COLORS.inkMuted,
    marginTop: 1,
  },
  shiftPourRight: {
    alignItems: 'flex-end',
    marginLeft: 8,
    flexShrink: 0,
  },
  pourAmountText: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '800',
    color: MEMBER_COLORS.totalBarGreen,
  },
  pourReceiptText: {
    fontSize: 10,
    color: MEMBER_COLORS.inkSubtle,
  },
  presetModalBody: {
    gap: 8,
    paddingTop: 4,
  },
  presetOption: {
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: DFARM_RADIUS.sm,
    backgroundColor: MEMBER_COLORS.screenCreamSoft,
    borderWidth: 1,
    borderColor: MEMBER_COLORS.cardBorder,
  },
  presetOptionActive: {
    backgroundColor: MEMBER_COLORS.totalBarGreen,
    borderColor: MEMBER_COLORS.totalBarGreen,
  },
  presetOptionText: {
    fontSize: 14,
    fontWeight: '700',
    color: MEMBER_COLORS.inkDeep,
  },
  presetOptionTextActive: {
    color: '#FFFFFF',
  },
  customModalBody: {
    gap: 12,
    paddingTop: 4,
  },
  customModalActions: {
    marginTop: 4,
  },
  modalContent: {
    paddingTop: 4,
    gap: 14,
  },
  sealRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  timestampModal: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: MEMBER_COLORS.inkMuted,
    marginLeft: 'auto',
  },
  receiptTable: {
    backgroundColor: MEMBER_COLORS.screenCreamSoft,
    padding: 14,
    borderRadius: DFARM_RADIUS.md,
    borderWidth: 1.5,
    borderColor: MEMBER_COLORS.cardBorder,
    gap: 8,
  },
  tableRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 2,
  },
  tableLabel: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: MEMBER_COLORS.inkMuted,
  },
  tableVal: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '600',
    color: MEMBER_COLORS.inkDeep,
  },
  tableValBold: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '800',
    color: MEMBER_COLORS.inkDeep,
  },
  totalRow: {
    borderTopWidth: 1.5,
    borderTopColor: MEMBER_COLORS.cardBorder,
    paddingTop: 8,
    marginTop: 4,
  },
  totalLabel: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: MEMBER_COLORS.inkDeep,
  },
  totalVal: {
    ...DFARM_TYPOGRAPHY.h3,
    fontWeight: '800',
    color: MEMBER_COLORS.totalBarGreen,
  },
  operatorSignatureBox: {
    backgroundColor: MEMBER_COLORS.cardSurfacePure,
    padding: 10,
    borderRadius: DFARM_RADIUS.sm,
    borderWidth: 1,
    borderColor: MEMBER_COLORS.cardBorder,
  },
  opLabel: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: MEMBER_COLORS.inkMuted,
  },
  opName: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: MEMBER_COLORS.inkDeep,
    marginTop: 2,
  },
  pressed: {
    transform: [{ scale: 0.985 }],
    opacity: 0.9,
  },
});
