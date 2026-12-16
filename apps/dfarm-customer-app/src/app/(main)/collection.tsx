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
      weightedSnf += Number(item.snfPercentage ?? 0) * qty;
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
      avgSnf: totalLiters > 0 ? weightedSnf / totalLiters : 0,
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
      Alert.alert('Invalid Date Format', 'Please enter dates in YYYY-MM-DD format (e.g. 2026-12-04).');
      return;
    }
    if (customStartDate.trim() > customEndDate.trim()) {
      Alert.alert('Invalid Date Range', 'From date cannot be after To date.');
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
        mode === 'print' ? 'Print Failed' : 'PDF Export Failed',
        err?.message || 'Unable to generate milk collection PDF right now. Please try again.'
      );
    } finally {
      setExportingMode(null);
    }
  };

  const activeRangeText =
    datePreset === '7d'
      ? 'Last 7 Days'
      : datePreset === '30d'
      ? 'Last 30 Days'
      : datePreset === 'custom' && startDate && endDate
      ? `${startDate} to ${endDate}`
      : 'All Recorded Dates';

  const renderShiftSlot = (shiftType: 'MORNING' | 'EVENING', records: MilkCollectionRecord[]) => {
    const isEvening = shiftType === 'EVENING';
    return (
      <View style={[styles.shiftBlock, isEvening ? styles.eveningBlock : styles.morningBlock]}>
        <View style={styles.shiftBlockHeader}>
          <View style={styles.shiftTitleGroup}>
            {isEvening ? <ShiftMoonIcon size={15} /> : <ShiftSunIcon size={15} />}
            <Text style={styles.shiftBlockTitle}>
              {isEvening ? 'Evening / संध्याकाळ' : 'Morning / सकाळ'}
            </Text>
          </View>
          <Text style={styles.shiftEntryCount}>
            {records.length === 0 ? 'No Entry' : `${records.length} ${records.length === 1 ? 'Pour' : 'Pours'}`}
          </Text>
        </View>

        {records.length === 0 ? (
          <Text style={styles.noShiftText}>—</Text>
        ) : (
          records.map((rec) => (
            <Pressable
              key={rec.id}
              onPress={() => setSelectedRecord(rec)}
              style={({ pressed }) => [styles.shiftPourRow, pressed && styles.pressed]}
            >
              <View style={styles.shiftPourLeft}>
                <ClayBadge
                  label={rec.animalType}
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
                    {Number(rec.quantityLiters ?? 0).toFixed(1)} L
                  </Text>
                  <Text style={styles.pourQualityText}>
                    FAT {Number(rec.fatPercentage ?? 0).toFixed(1)}% • SNF {Number(rec.snfPercentage ?? 0).toFixed(1)}% • ₹{Number(rec.ratePerLiter ?? 0).toFixed(2)}/L
                  </Text>
                </View>
              </View>

              <View style={styles.shiftPourRight}>
                <Text style={styles.pourAmountText}>
                  ₹{Number(rec.totalAmount ?? 0).toFixed(2)}
                </Text>
                <Text style={styles.pourReceiptText}>#{rec.receiptNumber}</Text>
              </View>
            </Pressable>
          ))
        )}
      </View>
    );
  };

  const renderDairyBookHeader = () => (
    <View style={styles.headerControls}>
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
              Dairy Book
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setViewMode('LIST')}
            style={[styles.viewModeBtn, viewMode === 'LIST' && styles.viewModeBtnActive]}
          >
            <Text
              style={[styles.viewModeBtnText, viewMode === 'LIST' && styles.viewModeBtnTextActive]}
            >
              List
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
              <Text style={styles.printBtnText}>Print</Text>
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
              <Text style={styles.exportPdfBtnText}>Export PDF</Text>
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
            { id: '7d', label: '7 Days' },
            { id: '30d', label: '30 Days' },
            { id: 'all', label: 'All Time' },
            { id: 'custom', label: datePreset === 'custom' ? `${appliedCustomStart} → ${appliedCustomEnd}` : 'Custom Dates' },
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
            { id: 'ALL', label: 'All Shifts' },
            { id: 'MORNING', label: 'Morning' },
            { id: 'EVENING', label: 'Evening' },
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
            { id: 'ALL', label: 'All Milk', icon: null },
            { id: 'COW', label: 'Cow', icon: <CowIcon size={15} /> },
            { id: 'BUFFALO', label: 'Buffalo', icon: <BuffaloIcon size={15} /> },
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
            label={`${filteredSummary.count} Pours (M:${filteredSummary.morningCount} / E:${filteredSummary.eveningCount})`}
            variant="neutral"
          />
        </View>
        <View style={styles.summaryStripGrid}>
          <View style={styles.summaryStripCell}>
            <Text style={styles.summaryStripLabel}>Total Liters</Text>
            <Text style={styles.summaryStripVal}>{filteredSummary.totalLiters.toFixed(1)} L</Text>
          </View>
          <View style={styles.summaryStripCell}>
            <Text style={styles.summaryStripLabel}>Avg FAT / SNF</Text>
            <Text style={styles.summaryStripVal}>
              {filteredSummary.avgFat.toFixed(1)}% / {filteredSummary.avgSnf.toFixed(1)}%
            </Text>
          </View>
          <View style={[styles.summaryStripCell, styles.summaryAmountCell]}>
            <Text style={styles.summaryStripLabel}>Filtered Total</Text>
            <Text style={styles.summaryStripAmount}>
              ₹{filteredSummary.totalAmount.toFixed(2)}
            </Text>
          </View>
        </View>
      </ClayCard>
    </View>
  );

  return (
    <SafeAreaView style={styles.container}>
      <ClayHeader
        title="Milk Dairy Book"
        subtitle="दैनिक सकाळ व संध्याकाळ दुग्ध नोंदवही"
        rightElement={
          <ClayBadge
            label={realtimeState === 'CONNECTED' ? 'Live Sync' : 'Auto Sync'}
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
                title="No Records Found"
                description="No milk collection entries match the selected date, shift, or milk category filter."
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
                    Daily Total: {item.totalLiters.toFixed(1)} L
                  </Text>
                </View>
                <View style={styles.dayTotalBadge}>
                  <Text style={styles.dayTotalAmount}>₹{item.totalAmount.toFixed(2)}</Text>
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
                title="No Records Found"
                description="No milk collection transactions match the selected filter."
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
                      {item.shift} • {item.collectionTime}
                    </Text>
                    <Text style={styles.dateText}>({item.collectionDate})</Text>
                  </View>

                  <ClayBadge
                    label={item.animalType}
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
                    <Text style={styles.metricLabel}>Quantity</Text>
                    <Text style={styles.metricValBold}>
                      {Number(item.quantityLiters ?? 0).toFixed(1)} L
                    </Text>
                  </View>
                  <View style={styles.metricCol}>
                    <Text style={styles.metricLabel}>FAT / SNF</Text>
                    <Text style={styles.metricVal}>
                      {Number(item.fatPercentage ?? 0).toFixed(1)}% /{' '}
                      {Number(item.snfPercentage ?? 0).toFixed(1)}%
                    </Text>
                  </View>
                  <View style={styles.metricCol}>
                    <Text style={styles.metricLabel}>Rate</Text>
                    <Text style={styles.metricVal}>
                      ₹{Number(item.ratePerLiter ?? 0).toFixed(2)}/L
                    </Text>
                  </View>
                  <View style={[styles.metricCol, styles.amountCol]}>
                    <Text style={styles.metricLabel}>Total Amount</Text>
                    <Text style={styles.amountBold}>
                      ₹{Number(item.totalAmount ?? 0).toFixed(2)}
                    </Text>
                  </View>
                </View>

                <View style={styles.cardFooter}>
                  <Text style={styles.receiptNo}>Receipt #{item.receiptNumber}</Text>
                  <Text style={styles.operatorText}>Officer: {item.operatorName}</Text>
                </View>
              </ClayCard>
            </Pressable>
          )}
        />
      )}

      {/* Custom Date Range Filter Modal */}
      <ClayModal
        visible={customModalVisible}
        onClose={() => setCustomModalVisible(false)}
        title="Custom Date Filter"
        subtitle="Select date range to filter and export PDF"
      >
        <View style={styles.customModalBody}>
          <ClayInput
            label="From Date (YYYY-MM-DD)"
            value={customStartDate}
            onChangeText={setCustomStartDate}
            placeholder="2026-11-01"
          />
          <ClayInput
            label="To Date (YYYY-MM-DD)"
            value={customEndDate}
            onChangeText={setCustomEndDate}
            placeholder="2026-12-04"
          />
          <View style={styles.customModalActions}>
            <ClayButton
              title="Apply Filter"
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
          title="Digital Collection Receipt"
          subtitle={`Receipt #${selectedRecord.receiptNumber}`}
        >
          <View style={styles.modalContent}>
            <View style={styles.sealRow}>
              <ReceiptSealIcon size={28} />
              <ClayBadge label="Biometrically Authenticated" variant="success" />
              <Text style={styles.timestampModal}>
                {selectedRecord.collectionDate} • {selectedRecord.collectionTime}
              </Text>
            </View>

            <View style={styles.receiptTable}>
              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>Animal Milk Category</Text>
                <Text style={styles.tableVal}>{selectedRecord.animalType}</Text>
              </View>
              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>Collection Shift</Text>
                <Text style={styles.tableVal}>{selectedRecord.shift}</Text>
              </View>
              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>Net Measured Quantity</Text>
                <Text style={styles.tableValBold}>
                  {Number(selectedRecord.quantityLiters ?? 0).toFixed(1)} Liters
                </Text>
              </View>
              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>Fat Percentage (FAT)</Text>
                <Text style={styles.tableVal}>
                  {Number(selectedRecord.fatPercentage ?? 0).toFixed(1)}%
                </Text>
              </View>
              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>Solids-Not-Fat (SNF)</Text>
                <Text style={styles.tableVal}>
                  {Number(selectedRecord.snfPercentage ?? 0).toFixed(1)}%
                </Text>
              </View>
              {selectedRecord.lactometerReading != null && (
                <View style={styles.tableRow}>
                  <Text style={styles.tableLabel}>Lactometer Degree</Text>
                  <Text style={styles.tableVal}>
                    {selectedRecord.lactometerReading} CLR
                  </Text>
                </View>
              )}
              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>Official Applied Rate</Text>
                <Text style={styles.tableVal}>
                  ₹{Number(selectedRecord.ratePerLiter ?? 0).toFixed(2)} / Liter
                </Text>
              </View>
              <View style={[styles.tableRow, styles.totalRow]}>
                <Text style={styles.totalLabel}>Gross Shift Credit</Text>
                <Text style={styles.totalVal}>
                  ₹{Number(selectedRecord.totalAmount ?? 0).toFixed(2)}
                </Text>
              </View>
            </View>

            <View style={styles.operatorSignatureBox}>
              <Text style={styles.opLabel}>Certified Collection Officer:</Text>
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
