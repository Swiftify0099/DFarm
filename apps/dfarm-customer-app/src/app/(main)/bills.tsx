import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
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
  ClayEmptyState,
} from '../../design-system';
import { useBills } from '../../features/bills/useBills';
import { BillStatement } from '../../types/bills';
import { NavBillsIcon } from '../../assets/vectors/NavAssets';

export default function BillsScreen() {
  const { bills, refetch } = useBills();
  const [selectedBill, setSelectedBill] = useState<BillStatement | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refetch();
    } finally {
      setRefreshing(false);
    }
  }, [refetch]);

  useFocusEffect(
    useCallback(() => {
      refetch();
    }, [refetch])
  );

  return (
    <SafeAreaView style={styles.container}>
      <ClayHeader
        title="Bills & Statements"
        subtitle="१०-दिवसीय देयक चक्र व बँक जमा"
      />

      {bills.length === 0 ? (
        <ClayEmptyState
          title="No Bills Generated"
          description="Billing statements are generated at the end of every 10-day cycle by your dairy administration."
        />
      ) : (
        <FlatList
          data={bills}
          keyExtractor={(item) => item.billId}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={DFARM_COLORS.forest}
              colors={[DFARM_COLORS.forest]}
            />
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() => setSelectedBill(item)}
              style={({ pressed }) => pressed && styles.pressed}
            >
              <ClayCard variant="raised" style={styles.billCard}>
                <View style={styles.billHeader}>
                  <View style={styles.billHeaderLeft}>
                    <NavBillsIcon size={20} color={DFARM_COLORS.forest} />
                    <View>
                      <Text style={styles.cycleLabel}>{item.cycleLabel}</Text>
                      <Text style={styles.billNo}>Bill #{item.billNumber}</Text>
                    </View>
                  </View>
                  <View style={styles.badgeCol}>
                    <ClayBadge
                      label={item.billStatus || item.status}
                      variant="neutral"
                    />
                    <ClayBadge
                      label={item.paymentStatus}
                      variant={
                        item.paymentStatus === 'PAID'
                          ? 'success'
                          : item.paymentStatus === 'PARTIALLY_PAID'
                          ? 'warning'
                          : 'pending'
                      }
                    />
                  </View>
                </View>

                <View style={styles.billGrid}>
                  <View style={styles.gridItem}>
                    <Text style={styles.gridLabel}>Total Milk</Text>
                    <Text style={styles.gridVal}>{item.totalLiters} L</Text>
                  </View>
                  <View style={styles.gridItem}>
                    <Text style={styles.gridLabel}>Gross Earnings</Text>
                    <Text style={styles.gridVal}>
                      ₹{((item.grossMilkAmount ?? 0)).toFixed(2)}
                    </Text>
                  </View>
                  <View style={styles.gridItem}>
                    <Text style={styles.gridLabel}>Deductions</Text>
                    <Text style={styles.gridValDeduct}>
                      -₹{(((item.feedDeductions ?? 0) + (item.otherDeductions ?? 0))).toFixed(2)}
                    </Text>
                  </View>
                </View>

                <View style={styles.billFooter}>
                  <View>
                    <Text style={styles.netLabel}>
                      Net Payable (Paid ₹{(item.amountPaid ?? 0).toFixed(2)} • Due ₹{(item.remainingPayable ?? item.netPayableAmount ?? 0).toFixed(2)})
                    </Text>
                    <Text style={styles.netAmount}>
                      ₹{((item.netPayableAmount ?? 0)).toFixed(2)}
                    </Text>
                  </View>
                  {item.disbursedDate && (
                    <Text style={styles.disbursedText}>
                      ✓ Paid on {item.disbursedDate}
                    </Text>
                  )}
                </View>
              </ClayCard>
            </Pressable>
          )}
        />
      )}

      {/* Detailed Bill Breakdown Modal */}
      {selectedBill && (
        <ClayModal
          visible={!!selectedBill}
          onClose={() => setSelectedBill(null)}
          title="Billing Statement"
          subtitle={selectedBill.cycleLabel}
        >
          <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalContent}>
            <View style={styles.modalStatusRow}>
              <View style={styles.badgeRow}>
                <ClayBadge label={selectedBill.billStatus || selectedBill.status} variant="neutral" />
                <ClayBadge
                  label={selectedBill.paymentStatus}
                  variant={
                    selectedBill.paymentStatus === 'PAID'
                      ? 'success'
                      : selectedBill.paymentStatus === 'PARTIALLY_PAID'
                      ? 'warning'
                      : 'pending'
                  }
                />
              </View>
              <Text style={styles.billIdText}>Invoice #{selectedBill.billNumber}</Text>
            </View>

            <View style={styles.breakdownTable}>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>Cycle Duration</Text>
                <Text style={styles.rowVal}>
                  {selectedBill.cycleStartDate} to {selectedBill.cycleEndDate}
                </Text>
              </View>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>Total Milk Supplied</Text>
                <Text style={styles.rowValBold}>
                  {selectedBill.totalLiters} Liters
                </Text>
              </View>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>Gross Milk Value</Text>
                <Text style={styles.rowVal}>
                  ₹{((selectedBill.grossMilkAmount ?? 0)).toFixed(2)}
                </Text>
              </View>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>Cattle Feed Deductions</Text>
                <Text style={styles.deductVal}>
                  -₹{((selectedBill.feedDeductions ?? 0)).toFixed(2)}
                </Text>
              </View>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>Other Deductions / Advances</Text>
                <Text style={styles.deductVal}>
                  -₹{((selectedBill.otherDeductions ?? 0)).toFixed(2)}
                </Text>
              </View>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>Amount Paid to Date</Text>
                <Text style={styles.paidVal}>
                  ₹{((selectedBill.amountPaid ?? 0)).toFixed(2)}
                </Text>
              </View>
              <View style={[styles.row, styles.netRow]}>
                <Text style={styles.netRowLabel}>Remaining Payable Balance</Text>
                <Text style={styles.netRowVal}>
                  ₹{((selectedBill.remainingPayable ?? selectedBill.netPayableAmount ?? 0)).toFixed(2)}
                </Text>
              </View>
            </View>

            {Array.isArray(selectedBill.items) && selectedBill.items.length > 0 && (
              <View style={styles.itemsSection}>
                <Text style={styles.itemsTitle}>
                  Date-Wise Statement ({selectedBill.items.length} entries)
                </Text>
                {selectedBill.items.map((line) => (
                  <View key={line.id} style={styles.lineItemRow}>
                    <View style={styles.lineItemLeft}>
                      <Text style={styles.lineItemDate}>
                        {line.itemDate}{line.shiftType ? ` (${line.shiftType.slice(0, 1)})` : ''}
                      </Text>
                      <Text style={styles.lineItemMeta}>
                        {line.itemType === 'MILK_COLLECTION'
                          ? `${line.milkCategory || 'MILK'} • ${line.quantity.toFixed(1)} ${line.measurementUnit} • Fat ${line.fatPercentage ?? '—'}% / SNF ${line.snfPercentage ?? '—'}% @ ₹${(line.ratePerUnit ?? 0).toFixed(2)}`
                          : line.description || line.itemType.replace(/_/g, ' ')}
                      </Text>
                    </View>
                    <Text style={line.direction === 'DEBIT' ? styles.lineAmtDebit : styles.lineAmtCredit}>
                      {line.direction === 'DEBIT' ? '-' : '+'}₹{line.amount.toFixed(2)}
                    </Text>
                  </View>
                ))}
              </View>
            )}

            {selectedBill.disbursedDate && (
              <View style={styles.disbursalBox}>
                <Text style={styles.disbursalTitle}>Bank Settlement Details:</Text>
                <Text style={styles.disbursalDate}>
                  Paid via {selectedBill.paymentMode || 'NEFT/UPI'} on {selectedBill.disbursedDate}
                  {selectedBill.lastPaymentReference ? ` (Ref: ${selectedBill.lastPaymentReference})` : ''}
                </Text>
              </View>
            )}

            <ClayButton
              title="Close Statement"
              onPress={() => setSelectedBill(null)}
              variant="secondary"
              size="md"
              style={styles.closeBtn}
            />
          </ScrollView>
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
    padding: 16,
    gap: 12,
    paddingBottom: 24,
  },
  billCard: {
    padding: 16,
  },
  billHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  billHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cycleLabel: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.ink,
  },
  billNo: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.muted,
  },
  billGrid: {
    flexDirection: 'row',
    backgroundColor: DFARM_COLORS.surfaceInset,
    padding: 10,
    borderRadius: DFARM_RADIUS.sm,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    marginBottom: 12,
  },
  gridItem: {
    flex: 1,
  },
  gridLabel: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontSize: 10,
    color: DFARM_COLORS.muted,
    marginBottom: 2,
  },
  gridVal: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.ink,
  },
  gridValDeduct: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.error,
  },
  billFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    borderTopWidth: 1,
    borderTopColor: DFARM_COLORS.rowDivider,
    paddingTop: 8,
  },
  netLabel: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.muted,
  },
  netAmount: {
    ...DFARM_TYPOGRAPHY.h2,
    fontWeight: '800',
    color: DFARM_COLORS.forest,
    marginTop: 2,
  },
  disbursedText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.success,
    fontWeight: '700',
  },
  modalScroll: {
    maxHeight: 520,
  },
  modalContent: {
    paddingTop: 4,
    gap: 14,
  },
  badgeCol: {
    alignItems: 'flex-end',
    gap: 4,
  },
  badgeRow: {
    flexDirection: 'row',
    gap: 6,
  },
  paidVal: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.success,
  },
  itemsSection: {
    backgroundColor: DFARM_COLORS.paper,
    borderRadius: DFARM_RADIUS.md,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    padding: 12,
    gap: 8,
  },
  itemsTitle: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '800',
    color: DFARM_COLORS.primaryText,
  },
  lineItemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: DFARM_COLORS.border,
    paddingTop: 6,
    gap: 8,
  },
  lineItemLeft: {
    flex: 1,
  },
  lineItemDate: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: DFARM_COLORS.primaryText,
  },
  lineItemMeta: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontSize: 11,
    color: DFARM_COLORS.secondaryText,
  },
  lineAmtCredit: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: DFARM_COLORS.success,
  },
  lineAmtDebit: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: DFARM_COLORS.error,
  },
  modalStatusRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  billIdText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: DFARM_COLORS.secondaryText,
  },
  breakdownTable: {
    backgroundColor: DFARM_COLORS.surfaceInset,
    padding: 14,
    borderRadius: DFARM_RADIUS.md,
    borderWidth: 1.5,
    borderColor: DFARM_COLORS.border,
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 2,
  },
  rowLabel: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.secondaryText,
  },
  rowVal: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '600',
    color: DFARM_COLORS.primaryText,
  },
  rowValBold: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '800',
    color: DFARM_COLORS.primaryText,
  },
  deductVal: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.error,
  },
  netRow: {
    borderTopWidth: 1.5,
    borderTopColor: DFARM_COLORS.line,
    paddingTop: 10,
    marginTop: 4,
  },
  netRowLabel: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.ink,
  },
  netRowVal: {
    ...DFARM_TYPOGRAPHY.h2,
    fontWeight: '800',
    color: DFARM_COLORS.forest,
  },
  disbursalBox: {
    backgroundColor: DFARM_COLORS.successBg,
    borderColor: DFARM_COLORS.successBorder,
    borderWidth: 1,
    padding: 12,
    borderRadius: DFARM_RADIUS.sm,
  },
  disbursalTitle: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: DFARM_COLORS.success,
    marginBottom: 2,
  },
  disbursalDate: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.success,
  },
  closeBtn: {
    marginTop: 6,
  },
  pressed: {
    transform: [{ scale: 0.985 }],
    opacity: 0.9,
  },
});
