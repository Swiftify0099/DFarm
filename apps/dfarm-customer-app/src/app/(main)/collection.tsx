import React, { useState, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  Pressable,
  ScrollView,
  RefreshControl,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  DFARM_COLORS,
  DFARM_TYPOGRAPHY,
  DFARM_RADIUS,
  ClayCard,
  ClayBadge,
  ClayHeader,
  ClayModal,
  ClayButton,
  ClayInput,
  ClayEmptyState,
} from '../../design-system';
import { useCollection } from '../../features/collection/useCollection';
import { useProfile } from '../../features/profile/useProfile';
import { useRealtimeStatusStore } from '../../features/realtime/useCustomerRealtimeSync';
import { MilkCollectionRecord } from '../../types/collection';
import { CowIcon } from '../../assets/vectors/CowIcon';
import { BuffaloIcon } from '../../assets/vectors/BuffaloIcon';
import { ShiftSunIcon, ShiftMoonIcon, ReceiptSealIcon } from '../../assets/vectors/NavAssets';
import { DateRangePreset, exportMilkDiaryPdf } from '../../services/milk-diary-export';
import { OfflineSensitiveNoticeBanner } from '../../components/BusinessOperationFeedback';
import {
  formatLocalizedCurrency,
  formatLocalizedMilkQuantity,
  formatLocalizedPercent,
  formatLocalizedRatePerUnit,
  formatLocalizedUnitLabel,
} from '../../features/i18n/formatters';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';

interface DairyBookDayGroup {
  date: string;
  morningRecords: MilkCollectionRecord[];
  eveningRecords: MilkCollectionRecord[];
  totalLiters: number;
  totalAmount: number;
}

function toIsoLocalDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function computeDateRange(
  preset: DateRangePreset,
  customStart: string,
  customEnd: string
): { startDate?: string; endDate?: string } {
  const today = new Date();
  const todayIso = toIsoLocalDate(today);

  if (preset === '7d') {
    const start = new Date(today);
    start.setDate(start.getDate() - 6);
    return { startDate: toIsoLocalDate(start), endDate: todayIso };
  }
  if (preset === '30d') {
    const start = new Date(today);
    start.setDate(start.getDate() - 29);
    return { startDate: toIsoLocalDate(start), endDate: todayIso };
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
  const { locale, t } = useCustomerTranslation();
  const [datePreset, setDatePreset] = useState<DateRangePreset>('7d');
  const [customStartDate, setCustomStartDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 6);
    return toIsoLocalDate(d);
  });
  const [customEndDate, setCustomEndDate] = useState<string>(() => toIsoLocalDate(new Date()));
  const [appliedCustomStart, setAppliedCustomStart] = useState<string>(customStartDate);
  const [appliedCustomEnd, setAppliedCustomEnd] = useState<string>(customEndDate);
  const [customModalVisible, setCustomModalVisible] = useState(false);

  const [shiftFilter, setShiftFilter] = useState<'ALL' | 'MORNING' | 'EVENING'>('ALL');
  const [animalFilter, setAnimalFilter] = useState<'ALL' | 'COW' | 'BUFFALO'>('ALL');
  const [viewMode, setViewMode] = useState<'DAIRY_BOOK' | 'LIST'>('DAIRY_BOOK');
  const [selectedRecord, setSelectedRecord] = useState<MilkCollectionRecord | null>(null);
  const [exportingMode, setExportingMode] = useState<'download' | 'print' | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const { startDate, endDate } = useMemo(
    () => computeDateRange(datePreset, appliedCustomStart, appliedCustomEnd),
    [datePreset, appliedCustomStart, appliedCustomEnd]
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
  const realtimeState = useRealtimeStatusStore((s) => s.connectionState);

  useFocusEffect(
    useCallback(() => {
      refetchAll();
    }, [refetchAll])
  );

  // Compute filtered summary
  const filteredSummary = useMemo(() => {
    let totalLiters = 0;
    let cowLiters = 0;
    let buffaloLiters = 0;
    let weightedFat = 0;
    let weightedSnf = 0;
    let snfWeightedLiters = 0;
    let totalAmount = 0;
    let morningCount = 0;
    let eveningCount = 0;

    for (const item of collections) {
      const qty = Number(item.quantityLiters ?? 0);
      totalLiters += qty;
      if (item.animalType === 'BUFFALO') {
        buffaloLiters += qty;
      } else {
        cowLiters += qty;
      }
      if (item.shift === 'EVENING') {
        eveningCount += 1;
      } else {
        morningCount += 1;
      }
      weightedFat += Number(item.fatPercentage ?? 0) * qty;
      if (item.snfPercentage != null && item.snfPercentage > 0) {
        weightedSnf += Number(item.snfPercentage) * qty;
        snfWeightedLiters += qty;
      }
      totalAmount += Number(item.totalAmount ?? 0);
    }

    return {
      count: collections.length,
      morningCount,
      eveningCount,
      totalLiters,
      cowLiters,
      buffaloLiters,
      avgFat: totalLiters > 0 ? weightedFat / totalLiters : 0,
      avgSnf: snfWeightedLiters > 0 ? weightedSnf / snfWeightedLiters : null,
      totalAmount,
    };
  }, [collections]);

  // Group records by date for Dairy Book view (Morning & Evening per day)
  const dairyBookDays = useMemo<DairyBookDayGroup[]>(() => {
    const grouped = new Map<string, DairyBookDayGroup>();
    for (const rec of collections) {
      const dateKey = rec.collectionDate || 'Unknown';
      let group = grouped.get(dateKey);
      if (!group) {
        group = {
          date: dateKey,
          morningRecords: [],
          eveningRecords: [],
          totalLiters: 0,
          totalAmount: 0,
        };
        grouped.set(dateKey, group);
      }
      if (rec.shift === 'EVENING') {
        group.eveningRecords.push(rec);
      } else {
        group.morningRecords.push(rec);
      }
      group.totalLiters += Number(rec.quantityLiters ?? 0);
      group.totalAmount += Number(rec.totalAmount ?? 0);
    }
    return Array.from(grouped.values()).sort((a, b) => b.date.localeCompare(a.date));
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
      const result = await exportMilkDiaryPdf({
        preset: datePreset,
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

  const activeRangeText =
    datePreset === '7d'
      ? t('farmerColDate7d')
      : datePreset === '30d'
      ? t('farmerColDate30d')
      : datePreset === 'custom' && startDate && endDate
      ? `${startDate} → ${endDate}`
      : t('farmerColRangeSummaryLabel');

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
              : `${records.length} ${records.length === 1 ? t('farmerColPourSingular') : t('farmerColPourPlural')}`}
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
                      FAT {formatLocalizedPercent(rec.fatPercentage ?? 0, locale)}
                      {rec.snfPercentage != null
                        ? ` • SNF ${formatLocalizedPercent(rec.snfPercentage, locale)}`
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

  const renderDairyBookHeader = () => (
    <View style={styles.headerControls}>
      <OfflineSensitiveNoticeBanner />
      {/* Action Bar: View Toggle + Export PDF / Print */}
      <View style={styles.actionRow}>
        <View style={styles.viewModeSwitch}>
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
        </View>

        <View style={styles.pdfActions}>
          <Pressable
            onPress={() => handleExportOrPrint('print')}
            disabled={!!exportingMode}
            style={({ pressed }) => [styles.printBtn, pressed && styles.pressed]}
          >
            {exportingMode === 'print' ? (
              <ActivityIndicator size="small" color={DFARM_COLORS.forest} />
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

      {statusBanner && (
        <View style={styles.statusBanner}>
          <Text style={styles.statusBannerText}>{statusBanner}</Text>
        </View>
      )}

      {/* Date Range Filters */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterScrollRow}
      >
        {(
          [
            { id: '7d', label: t('farmerColDate7d') },
            { id: '30d', label: t('farmerColDate30d') },
            { id: 'all', label: t('farmerColDateAll') },
            { id: 'custom', label: datePreset === 'custom' ? `${appliedCustomStart} → ${appliedCustomEnd}` : t('farmerColDateCustom') },
          ] as const
        ).map((item) => {
          const isSelected = datePreset === item.id;
          return (
            <Pressable
              key={item.id}
              onPress={() => {
                if (item.id === 'custom') {
                  setCustomModalVisible(true);
                } else {
                  setDatePreset(item.id);
                }
              }}
              style={({ pressed }) => [
                styles.filterPill,
                isSelected && styles.filterPillActive,
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.filterPillText, isSelected && styles.filterPillTextActive]}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Shift + Animal Filters */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterScrollRow}
      >
        {(
          [
            { id: 'ALL', label: t('farmerColAllShiftsOption') },
            { id: 'MORNING', label: t('farmerHomeMorningLabel') },
            { id: 'EVENING', label: t('farmerHomeEveningLabel') },
          ] as const
        ).map((item) => {
          const isSelected = shiftFilter === item.id;
          return (
            <Pressable
              key={`shift-${item.id}`}
              onPress={() => setShiftFilter(item.id)}
              style={({ pressed }) => [
                styles.filterPillSub,
                isSelected && styles.filterPillSubActive,
                pressed && styles.pressed,
              ]}
            >
              <Text
                style={[styles.filterPillSubText, isSelected && styles.filterPillSubTextActive]}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}

        <View style={styles.filterDivider} />

        {(
          [
            { id: 'ALL', label: t('farmerColAllMilkOption'), icon: null },
            { id: 'COW', label: t('animalCowLabel'), icon: <CowIcon size={15} /> },
            { id: 'BUFFALO', label: t('animalBuffaloLabel'), icon: <BuffaloIcon size={15} /> },
          ] as const
        ).map((item) => {
          const isSelected = animalFilter === item.id;
          return (
            <Pressable
              key={`animal-${item.id}`}
              onPress={() => setAnimalFilter(item.id)}
              style={({ pressed }) => [
                styles.filterPillSub,
                isSelected && styles.filterPillActive,
                pressed && styles.pressed,
              ]}
            >
              {item.icon && <View style={styles.filterIconSlot}>{item.icon}</View>}
              <Text style={[styles.filterPillSubText, isSelected && styles.filterPillTextActive]}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Filtered Period Summary Card */}
      <ClayCard variant="highlight" style={styles.summaryStrip}>
        <View style={styles.summaryStripTop}>
          <Text style={styles.summaryPeriodTitle}>{activeRangeText}</Text>
          <ClayBadge
            label={t('farmerColPoursSummary', {
              count: filteredSummary.count,
              morning: filteredSummary.morningCount,
              evening: filteredSummary.eveningCount,
            })}
            variant="neutral"
          />
        </View>
        <View style={styles.summaryStripGrid}>
          <View style={styles.summaryStripCell}>
            <Text style={styles.summaryStripLabel}>{t('farmerHomeTotalVolLabel')}</Text>
            <Text style={styles.summaryStripVal}>
              {formatLocalizedMilkQuantity(filteredSummary.totalLiters, 'LITERS', locale)}
            </Text>
          </View>
          <View style={styles.summaryStripCell}>
            <Text style={styles.summaryStripLabel}>{t('farmerHomeAvgFatSnfLabel')}</Text>
            <Text style={styles.summaryStripVal}>
              {formatLocalizedPercent(filteredSummary.avgFat, locale)} /{' '}
              {filteredSummary.avgSnf != null
                ? formatLocalizedPercent(filteredSummary.avgSnf, locale)
                : '—'}
            </Text>
          </View>
          <View style={[styles.summaryStripCell, styles.summaryAmountCell]}>
            <Text style={styles.summaryStripLabel}>{t('farmerColFilteredTotalLabel')}</Text>
            <Text style={styles.summaryStripAmount}>
              {formatLocalizedCurrency(filteredSummary.totalAmount, locale, { decimals: 2 })}
            </Text>
          </View>
        </View>
      </ClayCard>
    </View>
  );

  return (
    <SafeAreaView style={styles.container}>
      <ClayHeader
        title={t('farmerColHeaderTitle')}
        subtitle={t('farmerColHeaderSubtitle')}
        rightElement={
          <ClayBadge
            label={realtimeState === 'CONNECTED' ? t('farmerHomeLiveTag') : t('farmerHomeAutoSyncTag')}
            variant={realtimeState === 'CONNECTED' ? 'success' : 'pending'}
          />
        }
      />

      {viewMode === 'DAIRY_BOOK' ? (
        <FlatList
          data={dairyBookDays}
          keyExtractor={(item) => item.date}
          ListHeaderComponent={renderDairyBookHeader}
          ListEmptyComponent={
            isLoadingCollections ? undefined : (
              <ClayEmptyState
                title={t('farmerColNoEntriesTitle')}
                description={t('farmerColNoEntriesSub')}
              />
            )
          }
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={isRefetchingCollections}
              onRefresh={refetchAll}
              tintColor={DFARM_COLORS.forest}
              colors={[DFARM_COLORS.forest]}
            />
          }
          renderItem={({ item }) => (
            <ClayCard variant="raised" style={styles.dayCard}>
              <View style={styles.dayCardHeader}>
                <View>
                  <Text style={styles.dayDateTitle}>{item.date}</Text>
                  <Text style={styles.daySubMeta}>
                    {t('farmerColDailyTotalLabel')}{' '}
                    {formatLocalizedMilkQuantity(item.totalLiters, 'LITERS', locale)}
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
            </ClayCard>
          )}
        />
      ) : (
        <FlatList
          data={collections}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={renderDairyBookHeader}
          ListEmptyComponent={
            isLoadingCollections ? undefined : (
              <ClayEmptyState
                title={t('farmerColNoEntriesTitle')}
                description={t('farmerColNoMatchListSub')}
              />
            )
          }
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={isRefetchingCollections}
              onRefresh={refetchAll}
              tintColor={DFARM_COLORS.forest}
              colors={[DFARM_COLORS.forest]}
            />
          }
          renderItem={({ item }) => {
            const unit = (item as any).measurementUnit || 'LITERS';
            return (
              <Pressable
                onPress={() => setSelectedRecord(item)}
                style={({ pressed }) => pressed && styles.pressed}
              >
                <ClayCard variant="raised" style={styles.recordCard}>
                  <View style={styles.cardTopRow}>
                    <View style={styles.shiftBadgeRow}>
                      {item.shift === 'EVENING' ? (
                        <ShiftMoonIcon size={16} />
                      ) : (
                        <ShiftSunIcon size={16} />
                      )}
                      <Text style={styles.shiftText}>
                        {formatShiftLabel(item.shift)} • {item.collectionTime}
                      </Text>
                      <Text style={styles.dateText}>({item.collectionDate})</Text>
                    </View>

                    <ClayBadge
                      label={formatAnimalLabel(item.animalType)}
                      variant={item.animalType === 'BUFFALO' ? 'buffalo' : 'cow'}
                      icon={
                        item.animalType === 'BUFFALO' ? (
                          <BuffaloIcon size={12} />
                        ) : (
                          <CowIcon size={12} />
                        )
                      }
                    />
                  </View>

                  <View style={styles.metricsGrid}>
                    <View style={styles.metricCol}>
                      <Text style={styles.metricLabel}>{t('farmerColQuantityCol')}</Text>
                      <Text style={styles.metricValBold}>
                        {formatLocalizedMilkQuantity(item.quantityLiters ?? 0, unit, locale)}
                      </Text>
                    </View>
                    <View style={styles.metricCol}>
                      <Text style={styles.metricLabel}>
                        {item.snfPercentage != null ? t('farmerColFatSnfCol') : t('farmerHomeFatLabel')}
                      </Text>
                      <Text style={styles.metricVal}>
                        {formatLocalizedPercent(item.fatPercentage ?? 0, locale)}
                        {item.snfPercentage != null
                          ? ` / ${formatLocalizedPercent(item.snfPercentage, locale)}`
                          : ''}
                        {item.lactometerReading != null ? ` · CLR ${item.lactometerReading}` : ''}
                      </Text>
                    </View>
                    <View style={styles.metricCol}>
                      <Text style={styles.metricLabel}>{t('farmerHomeRatePerUnitLabel')}</Text>
                      <Text style={styles.metricVal}>
                        {formatLocalizedRatePerUnit(item.ratePerLiter ?? 0, unit, locale)}
                      </Text>
                    </View>
                    <View style={[styles.metricCol, styles.amountCol]}>
                      <Text style={styles.metricLabel}>{t('farmerColTotalAmtCol')}</Text>
                      <Text style={styles.amountBold}>
                        {formatLocalizedCurrency(item.totalAmount ?? 0, locale, { decimals: 2 })}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.cardFooter}>
                    <Text style={styles.receiptNo}>
                      {t('farmerColReceiptSubtitle', { num: item.receiptNumber })}
                      {item.rateChartVersion != null ? ` · Chart v${item.rateChartVersion}` : ''}
                    </Text>
                    <Text style={styles.operatorText}>
                      {t('farmerColOfficerPrefix')} {item.operatorName}
                    </Text>
                  </View>
                </ClayCard>
              </Pressable>
            );
          }}
        />
      )}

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
            placeholder="2026-12-04"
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

      {/* Detailed Digital Receipt Modal */}
      {selectedRecord && (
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
                {selectedRecord.collectionDate} • {selectedRecord.collectionTime}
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
                  {formatLocalizedCurrency(selectedRecord.ratePerLiter ?? 0, locale, { decimals: 2 })} /{' '}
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
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: DFARM_COLORS.ivory,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 28,
    gap: 12,
  },
  headerControls: {
    gap: 10,
    marginBottom: 4,
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  viewModeSwitch: {
    flexDirection: 'row',
    backgroundColor: DFARM_COLORS.paper,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1.5,
    borderColor: DFARM_COLORS.line,
    padding: 3,
  },
  viewModeBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: DFARM_RADIUS.pill,
  },
  viewModeBtnActive: {
    backgroundColor: DFARM_COLORS.forest,
  },
  viewModeBtnText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: DFARM_COLORS.muted,
  },
  viewModeBtnTextActive: {
    color: '#FFFFFF',
  },
  pdfActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  printBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: DFARM_RADIUS.pill,
    backgroundColor: DFARM_COLORS.paper,
    borderWidth: 1.5,
    borderColor: DFARM_COLORS.forest,
    minWidth: 64,
    alignItems: 'center',
    justifyContent: 'center',
  },
  printBtnText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: DFARM_COLORS.forest,
  },
  exportPdfBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: DFARM_RADIUS.pill,
    backgroundColor: DFARM_COLORS.forest,
    minWidth: 96,
    alignItems: 'center',
    justifyContent: 'center',
  },
  exportPdfBtnText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  statusBanner: {
    backgroundColor: DFARM_COLORS.successBg,
    borderColor: DFARM_COLORS.successBorder,
    borderWidth: 1,
    borderRadius: DFARM_RADIUS.sm,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  statusBannerText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.success,
    fontWeight: '600',
  },
  filterScrollRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 2,
  },
  filterPill: {
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: DFARM_RADIUS.pill,
    backgroundColor: DFARM_COLORS.paper,
    borderWidth: 1.5,
    borderColor: DFARM_COLORS.line,
  },
  filterPillActive: {
    backgroundColor: DFARM_COLORS.forest,
    borderColor: DFARM_COLORS.forest,
  },
  filterPillText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: DFARM_COLORS.ink,
  },
  filterPillTextActive: {
    color: '#FFFFFF',
  },
  filterPillSub: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: DFARM_RADIUS.pill,
    backgroundColor: DFARM_COLORS.paper,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
  },
  filterPillSubActive: {
    backgroundColor: DFARM_COLORS.evergreen,
    borderColor: DFARM_COLORS.evergreen,
  },
  filterPillSubText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '600',
    color: DFARM_COLORS.primaryText,
  },
  filterPillSubTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  filterDivider: {
    width: 1,
    height: 18,
    backgroundColor: DFARM_COLORS.border,
    marginHorizontal: 2,
  },
  filterIconSlot: {
    marginRight: 5,
  },
  summaryStrip: {
    padding: 14,
  },
  summaryStripTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    gap: 8,
    flexWrap: 'wrap',
  },
  summaryPeriodTitle: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '800',
    color: DFARM_COLORS.primaryText,
  },
  summaryStripGrid: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: DFARM_COLORS.ivory,
    borderRadius: DFARM_RADIUS.sm,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    padding: 10,
  },
  summaryStripCell: {
    flex: 1,
  },
  summaryAmountCell: {
    alignItems: 'flex-end',
  },
  summaryStripLabel: {
    fontSize: 10,
    color: DFARM_COLORS.muted,
    marginBottom: 2,
  },
  summaryStripVal: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '800',
    color: DFARM_COLORS.ink,
  },
  summaryStripAmount: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '800',
    color: DFARM_COLORS.forest,
  },
  dayCard: {
    padding: 14,
    gap: 10,
  },
  dayCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: DFARM_COLORS.border,
    paddingBottom: 8,
  },
  dayDateTitle: {
    ...DFARM_TYPOGRAPHY.h3,
    fontWeight: '800',
    color: DFARM_COLORS.primaryText,
  },
  daySubMeta: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.secondaryText,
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
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '800',
    color: DFARM_COLORS.forest,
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
    color: DFARM_COLORS.ink,
  },
  shiftEntryCount: {
    fontSize: 11,
    fontWeight: '700',
    color: DFARM_COLORS.muted,
  },
  noShiftText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.muted,
    paddingLeft: 4,
  },
  shiftPourRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: DFARM_COLORS.paper,
    padding: 8,
    borderRadius: DFARM_RADIUS.sm,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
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
    color: DFARM_COLORS.ink,
  },
  pourQualityText: {
    fontSize: 11,
    color: DFARM_COLORS.muted,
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
    color: DFARM_COLORS.forest,
  },
  pourReceiptText: {
    fontSize: 10,
    color: DFARM_COLORS.secondaryText,
  },
  recordCard: {
    padding: 16,
  },
  cardTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  shiftBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  shiftText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: DFARM_COLORS.primaryText,
  },
  dateText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.secondaryText,
  },
  metricsGrid: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: DFARM_COLORS.surfaceInset,
    padding: 10,
    borderRadius: DFARM_RADIUS.sm,
    borderWidth: 1,
    borderColor: DFARM_COLORS.border,
    marginBottom: 10,
  },
  metricCol: {
    flex: 1,
  },
  amountCol: {
    flex: 1.2,
    alignItems: 'flex-end',
  },
  metricLabel: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontSize: 10,
    color: DFARM_COLORS.secondaryText,
    marginBottom: 2,
  },
  metricValBold: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '800',
    color: DFARM_COLORS.primaryText,
  },
  metricVal: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: DFARM_COLORS.primaryText,
  },
  amountBold: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '800',
    color: DFARM_COLORS.forest,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: DFARM_COLORS.border,
    paddingTop: 8,
  },
  receiptNo: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.secondaryText,
  },
  operatorText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.secondaryText,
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
    color: DFARM_COLORS.secondaryText,
    marginLeft: 'auto',
  },
  receiptTable: {
    backgroundColor: DFARM_COLORS.surfaceInset,
    padding: 14,
    borderRadius: DFARM_RADIUS.md,
    borderWidth: 1.5,
    borderColor: DFARM_COLORS.border,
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
    color: DFARM_COLORS.secondaryText,
  },
  tableVal: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '600',
    color: DFARM_COLORS.primaryText,
  },
  tableValBold: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '800',
    color: DFARM_COLORS.primaryText,
  },
  totalRow: {
    borderTopWidth: 1.5,
    borderTopColor: DFARM_COLORS.border,
    paddingTop: 8,
    marginTop: 4,
  },
  totalLabel: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.primaryText,
  },
  totalVal: {
    ...DFARM_TYPOGRAPHY.h3,
    fontWeight: '800',
    color: DFARM_COLORS.forest,
  },
  operatorSignatureBox: {
    backgroundColor: DFARM_COLORS.paper,
    padding: 10,
    borderRadius: DFARM_RADIUS.sm,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
  },
  opLabel: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.secondaryText,
  },
  opName: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: DFARM_COLORS.primaryText,
    marginTop: 2,
  },
  pressed: {
    transform: [{ scale: 0.985 }],
    opacity: 0.9,
  },
});
