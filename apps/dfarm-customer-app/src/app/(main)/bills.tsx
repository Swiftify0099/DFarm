import React, { useState, useCallback } from 'react';
import {
  ActivityIndicator,
  View,
  Text,
  StyleSheet,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
} from 'react-native';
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
import {
  OfflineSensitiveNoticeBanner,
  useBusinessOnlineStatus,
} from '../../components/BusinessOperationFeedback';
import { exportBillPdfFile } from '../../services/report-export.service';
import { useBills } from '../../features/bills/useBills';
import { BillStatement } from '../../types/bills';
import { NavBillsIcon } from '../../assets/vectors/NavAssets';
import {
  formatLocalizedCurrency,
  formatLocalizedMilkQuantity,
  formatLocalizedRatePerUnit,
} from '../../features/i18n/formatters';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';

export default function BillsScreen() {
  const { locale, t } = useCustomerTranslation();
  const { isOffline } = useBusinessOnlineStatus();
  const { bills, isLoadingBills, isError, refetch } = useBills();
  const [selectedBill, setSelectedBill] = useState<BillStatement | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [billExportBusy, setBillExportBusy] = useState(false);
  const [billExportMsg, setBillExportMsg] = useState<string | null>(null);

  const handleBillPdfExport = useCallback(
    async (mode: 'download' | 'print') => {
      if (!selectedBill || isOffline) return;
      setBillExportBusy(true);
      setBillExportMsg(null);
      try {
        const res = await exportBillPdfFile(
          selectedBill.billId,
          selectedBill.billNumber,
          mode,
          locale
        );
        setBillExportMsg(res.message);
      } catch (err: any) {
        setBillExportMsg(err?.message || t('modShellErrorTitle'));
      } finally {
        setBillExportBusy(false);
      }
    },
    [selectedBill, isOffline, locale, t]
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refetch();
    } finally {
      setRefreshing(false);
    }
  }, [refetch]);

  const resolvePaymentLabel = (status?: string) => {
    switch (status) {
      case 'PAID':
        return t('commonPaidBadge');
      case 'PARTIALLY_PAID':
        return t('commonPartialBadge');
      case 'UNPAID':
        return t('commonUnpaidBadge');
      default:
        return status || t('commonUnpaidBadge');
    }
  };

  const resolveBillStatusLabel = (status?: string) => {
    switch (status) {
      case 'DRAFT':
        return t('commonDraftBadge');
      case 'PAID':
        return t('commonPaidBadge');
      case 'APPROVED':
        return t('commonApprovedBadge');
      default:
        return status || t('commonPendingBadge');
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <ClayHeader
        title={t('farmerBillsTitle')}
        subtitle={t('farmerBillsSubtitle')}
      />
      <View style={{ paddingHorizontal: 16 }}>
        <OfflineSensitiveNoticeBanner />
      </View>

      {isLoadingBills ? (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: 8 }}>
          <ActivityIndicator size="large" color={DFARM_COLORS.forest} />
          <Text style={styles.billNo}>{t('commonLoadingText')}</Text>
        </View>
      ) : isError ? (
        <View style={{ padding: 24, alignItems: 'center', gap: 12 }}>
          <Text style={styles.cycleLabel}>{t('commonLoadErrorMsg')}</Text>
          <ClayButton title={t('dashboardRetryBtn')} onPress={handleRefresh} variant="primary" size="sm" />
        </View>
      ) : bills.length === 0 ? (
        <ClayEmptyState
          title={t('farmerBillsEmptyTitle')}
          description={t('farmerBillsEmptySub')}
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
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.cycleLabel}>{item.cycleLabel}</Text>
                      <Text style={styles.billNo}>
                        {t('farmerBillsBillNoPrefix', { number: item.billNumber })}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.badgeCol}>
                    <ClayBadge
                      label={resolveBillStatusLabel(item.billStatus || item.status)}
                      variant="neutral"
                    />
                    <ClayBadge
                      label={resolvePaymentLabel(item.paymentStatus)}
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
                    <Text style={styles.gridLabel}>{t('farmerBillsTotalMilk')}</Text>
                    <Text style={styles.gridVal}>
                      {formatLocalizedMilkQuantity(item.totalLiters ?? 0, 'LITERS', locale)}
                    </Text>
                  </View>
                  <View style={styles.gridItem}>
                    <Text style={styles.gridLabel}>{t('farmerBillsGrossEarnings')}</Text>
                    <Text style={styles.gridVal}>
                      {formatLocalizedCurrency(item.grossMilkAmount ?? 0, locale, { decimals: 2 })}
                    </Text>
                  </View>
                  <View style={styles.gridItem}>
                    <Text style={styles.gridLabel}>{t('farmerBillsDeductions')}</Text>
                    <Text style={styles.gridValDeduct}>
                      -{formatLocalizedCurrency(
                        Math.abs((item.feedDeductions ?? 0) + (item.otherDeductions ?? 0)),
                        locale,
                        { decimals: 2 }
                      )}
                    </Text>
                  </View>
                </View>

                <View style={styles.billFooter}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.netLabel}>
                      {t('farmerBillsNetSummary', {
                        paid: formatLocalizedCurrency(item.amountPaid ?? 0, locale, { decimals: 2 }),
                        due: formatLocalizedCurrency(
                          item.remainingPayable ?? item.netPayableAmount ?? 0,
                          locale,
                          { decimals: 2 }
                        ),
                      })}
                    </Text>
                    <Text style={styles.netAmount}>
                      {formatLocalizedCurrency(item.netPayableAmount ?? 0, locale, { decimals: 2 })}
                    </Text>
                    {(item.isNegativeBalance || (item.amountDueToDairy ?? 0) > 0) && (
                      <Text style={styles.gridValDeduct}>
                        {t('farmerHomeDueToDairy')}:{' '}
                        {formatLocalizedCurrency(
                          item.amountDueToDairy ?? Math.abs(item.closingBalance ?? 0),
                          locale,
                          { decimals: 2 }
                        )}
                      </Text>
                    )}
                  </View>
                  {item.disbursedDate && (
                    <Text style={styles.disbursedText}>
                      ✓ {t('farmerBillsPaidOnPrefix', { date: item.disbursedDate })}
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
          title={t('farmerBillsModalTitle')}
          subtitle={selectedBill.cycleLabel}
        >
          <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalContent}>
            <View style={styles.modalStatusRow}>
              <View style={styles.badgeRow}>
                <ClayBadge
                  label={resolveBillStatusLabel(selectedBill.billStatus || selectedBill.status)}
                  variant="neutral"
                />
                <ClayBadge
                  label={resolvePaymentLabel(selectedBill.paymentStatus)}
                  variant={
                    selectedBill.paymentStatus === 'PAID'
                      ? 'success'
                      : selectedBill.paymentStatus === 'PARTIALLY_PAID'
                      ? 'warning'
                      : 'pending'
                  }
                />
              </View>
              <Text style={styles.billIdText}>
                {t('farmerBillsInvoicePrefix', { number: selectedBill.billNumber })}
              </Text>
            </View>

            <View style={styles.breakdownTable}>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>{t('farmerBillsCycleDuration')}</Text>
                <Text style={styles.rowVal}>
                  {t('farmerBillsCycleDatesFmt', {
                    start: selectedBill.cycleStartDate,
                    end: selectedBill.cycleEndDate,
                  })}
                </Text>
              </View>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>{t('farmerBillsTotalSupplied')}</Text>
                <Text style={styles.rowValBold}>
                  {formatLocalizedMilkQuantity(selectedBill.totalLiters ?? 0, 'LITERS', locale, {
                    style: 'long',
                  })}
                </Text>
              </View>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>{t('farmerBillsOpeningBal')}</Text>
                <Text style={styles.rowVal}>
                  {formatLocalizedCurrency(selectedBill.openingBalance ?? 0, locale, { decimals: 2 })}
                </Text>
              </View>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>{t('farmerBillsGrossValue')}</Text>
                <Text style={styles.rowVal}>
                  {formatLocalizedCurrency(selectedBill.grossMilkAmount ?? 0, locale, { decimals: 2 })}
                </Text>
              </View>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>{t('farmerBillsFeedDed')}</Text>
                <Text style={styles.deductVal}>
                  -{formatLocalizedCurrency(Math.abs(selectedBill.feedNetDebit ?? selectedBill.feedDeductions ?? 0), locale, { decimals: 2 })}
                </Text>
              </View>
              {(selectedBill.feedRepaymentCredits ?? 0) > 0 && (
                <View style={styles.row}>
                  <Text style={styles.rowLabel}>{t('farmerBillsFeedRepayCredit')}</Text>
                  <Text style={styles.paidVal}>
                    +{formatLocalizedCurrency(selectedBill.feedRepaymentCredits ?? 0, locale, { decimals: 2 })}
                  </Text>
                </View>
              )}
              {(selectedBill.feedReturnCredits ?? 0) > 0 && (
                <View style={styles.row}>
                  <Text style={styles.rowLabel}>{t('farmerBillsFeedReturnCredit')}</Text>
                  <Text style={styles.paidVal}>
                    +{formatLocalizedCurrency(selectedBill.feedReturnCredits ?? 0, locale, { decimals: 2 })}
                  </Text>
                </View>
              )}
              {(selectedBill.advanceInstallmentDebit ?? 0) > 0 && (
                <View style={styles.row}>
                  <Text style={styles.rowLabel}>{t('farmerBillsAdvanceInstallment')}</Text>
                  <Text style={styles.deductVal}>
                    -{formatLocalizedCurrency(Math.abs(selectedBill.advanceInstallmentDebit ?? 0), locale, { decimals: 2 })}
                  </Text>
                </View>
              )}
              <View style={styles.row}>
                <Text style={styles.rowLabel}>{t('farmerBillsOtherDed')}</Text>
                <Text style={styles.deductVal}>
                  -{formatLocalizedCurrency(Math.abs(selectedBill.otherDeductions ?? 0), locale, { decimals: 2 })}
                </Text>
              </View>
              {(selectedBill.settledPayoutsAmount ?? 0) > 0 && (
                <View style={styles.row}>
                  <Text style={styles.rowLabel}>{t('farmerBillsPriorPayouts')}</Text>
                  <Text style={styles.deductVal}>
                    -{formatLocalizedCurrency(Math.abs(selectedBill.settledPayoutsAmount ?? 0), locale, { decimals: 2 })}
                  </Text>
                </View>
              )}
              <View style={styles.row}>
                <Text style={styles.rowLabel}>{t('farmerBillsClosingBal')}</Text>
                <Text style={(selectedBill.closingBalance ?? 0) < 0 ? styles.deductVal : styles.rowValBold}>
                  {formatLocalizedCurrency(
                    selectedBill.closingBalance ?? selectedBill.netPayableAmount ?? 0,
                    locale,
                    { decimals: 2 }
                  )}
                </Text>
              </View>
              {(selectedBill.isNegativeBalance || (selectedBill.amountDueToDairy ?? 0) > 0) && (
                <View style={styles.row}>
                  <Text style={styles.deductVal}>{t('farmerHomeDueToDairy')}</Text>
                  <Text style={styles.deductVal}>
                    {formatLocalizedCurrency(
                      selectedBill.amountDueToDairy ?? Math.abs(selectedBill.closingBalance ?? 0),
                      locale,
                      { decimals: 2 }
                    )}
                  </Text>
                </View>
              )}
              <View style={styles.row}>
                <Text style={styles.rowLabel}>{t('farmerBillsPaidToDate')}</Text>
                <Text style={styles.paidVal}>
                  {formatLocalizedCurrency(selectedBill.amountPaid ?? 0, locale, { decimals: 2 })}
                </Text>
              </View>
              <View style={[styles.row, styles.netRow]}>
                <Text style={styles.netRowLabel}>{t('farmerBillsRemainingDue')}</Text>
                <Text style={styles.netRowVal}>
                  {formatLocalizedCurrency(
                    selectedBill.remainingPayable ?? selectedBill.netPayableAmount ?? 0,
                    locale,
                    { decimals: 2 }
                  )}
                </Text>
              </View>
            </View>

            {Array.isArray(selectedBill.items) && selectedBill.items.length > 0 && (
              <View style={styles.itemsSection}>
                <Text style={styles.itemsTitle}>
                  {t('farmerBillsDateWiseHeading', { count: selectedBill.items.length })}
                </Text>
                {selectedBill.items.map((line) => (
                  <View key={line.id} style={styles.lineItemRow}>
                    <View style={styles.lineItemLeft}>
                      <Text style={styles.lineItemDate}>
                        {line.itemDate}
                        {line.shiftType
                          ? ` (${line.shiftType === 'EVENING' ? t('farmerHomeEveningLabel') : t('farmerHomeMorningLabel')})`
                          : ''}
                      </Text>
                      <Text style={styles.lineItemMeta}>
                        {line.itemType === 'MILK_COLLECTION'
                          ? t('farmerBillsStatementLineMeta', {
                              cat:
                                line.milkCategory === 'BUFFALO'
                                  ? t('animalBuffaloLabel')
                                  : line.milkCategory === 'COW'
                                  ? t('animalCowLabel')
                                  : line.milkCategory || 'MILK',
                              qty: formatLocalizedMilkQuantity(
                                line.quantity,
                                line.measurementUnit,
                                locale
                              ),
                              fat: line.fatPercentage ?? '—',
                              snf: line.snfPercentage ?? '—',
                              rate: formatLocalizedRatePerUnit(
                                line.ratePerUnit ?? 0,
                                line.measurementUnit,
                                locale
                              ),
                            }) + (line.clrDensity != null ? ` • CLR ${line.clrDensity}` : '')
                          : line.description || line.itemType.replace(/_/g, ' ')}
                      </Text>
                    </View>
                    <Text style={line.direction === 'DEBIT' ? styles.lineAmtDebit : styles.lineAmtCredit}>
                      {formatLocalizedCurrency(
                        line.direction === 'DEBIT' ? -Math.abs(line.amount) : line.amount,
                        locale,
                        { decimals: 2, showPlusSign: line.direction !== 'DEBIT' }
                      )}
                    </Text>
                  </View>
                ))}
              </View>
            )}

            {selectedBill.disbursedDate && (
              <View style={styles.disbursalBox}>
                <Text style={styles.disbursalTitle}>{t('farmerBillsSettlementHeading')}</Text>
                <Text style={styles.disbursalDate}>
                  {t('farmerBillsSettledViaText', {
                    mode: selectedBill.paymentMode || t('farmerBillsDirectTransferFallback'),
                    date: selectedBill.disbursedDate,
                  })}
                  {selectedBill.lastPaymentReference ? ` (Ref: ${selectedBill.lastPaymentReference})` : ''}
                </Text>
              </View>
            )}

            {billExportMsg ? (
              <Text style={styles.lineItemMeta}>{billExportMsg}</Text>
            ) : null}

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <ClayButton
                  title={billExportBusy ? t('opsProcessingLabel') : t('repExportPdfBtn')}
                  onPress={() => handleBillPdfExport('download')}
                  variant="primary"
                  size="sm"
                  loading={billExportBusy}
                  disabled={billExportBusy || isOffline}
                />
              </View>
              <View style={{ flex: 1 }}>
                <ClayButton
                  title={t('repPrintBtn')}
                  onPress={() => handleBillPdfExport('print')}
                  variant="outline"
                  size="sm"
                  disabled={billExportBusy || isOffline}
                />
              </View>
            </View>

            <ClayButton
              title={t('farmerBillsCloseBtn')}
              onPress={() => {
                setBillExportMsg(null);
                setSelectedBill(null);
              }}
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
