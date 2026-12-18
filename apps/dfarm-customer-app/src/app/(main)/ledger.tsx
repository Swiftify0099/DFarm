import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  Pressable,
  ScrollView,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  DFARM_COLORS,
  DFARM_TYPOGRAPHY,
  DFARM_RADIUS,
  ClayCard,
  ClayBadge,
  ClayHeader,
  ClayEmptyState,
  ClayButton,
  ClayModal,
  ClayInput,
} from '../../design-system';
import {
  OfflineSensitiveNoticeBanner,
  useBusinessOnlineStatus,
} from '../../components/BusinessOperationFeedback';
import { useLedger } from '../../features/ledger/useLedger';
import { useAuth } from '../../features/auth/useAuth';
import {
  formatLocalizedCurrency,
  formatLocalizedMilkQuantity,
} from '../../features/i18n/formatters';
import {
  useCustomerTranslation,
  type TranslationKey,
} from '../../features/i18n/useCustomerLanguage';
import {
  exportFarmerStatementFile,
  type ExportFileFormat,
} from '../../services/report-export.service';
import {
  customerOperationsService,
  type FarmerBonusStatementItem,
} from '../../services/operations.service';
import { useRealtimeStatusStore } from '../../features/realtime/useCustomerRealtimeSync';

type KhataSectionTab = 'ENTRIES' | 'ADVANCES' | 'BONUS';

const FARMER_STATEMENT_DOCS: ReadonlyArray<{
  docType:
    | 'ACCOUNT_STATEMENT'
    | 'MILK_COLLECTION'
    | 'MONTHLY_BILL'
    | 'PAYMENT_RECEIPT'
    | 'ADVANCE_STATEMENT'
    | 'ADVANCE_RECOVERY'
    | 'ANNUAL_BONUS'
    | 'OUTSTANDING_BALANCE';
  titleKey: TranslationKey;
}> = [
  { docType: 'ACCOUNT_STATEMENT', titleKey: 'repDocAccount' },
  { docType: 'MILK_COLLECTION', titleKey: 'repDocCollections' },
  { docType: 'MONTHLY_BILL', titleKey: 'repDocBills' },
  { docType: 'PAYMENT_RECEIPT', titleKey: 'repDocReceipts' },
  { docType: 'ADVANCE_STATEMENT', titleKey: 'repDocAdvances' },
  { docType: 'ADVANCE_RECOVERY', titleKey: 'repDocAdvRecovery' },
  { docType: 'ANNUAL_BONUS', titleKey: 'repDocBonus' },
  { docType: 'OUTSTANDING_BALANCE', titleKey: 'repDocOutstanding' },
];

export default function LedgerScreen() {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const { locale, t } = useCustomerTranslation();
  const { isOffline } = useBusinessOnlineStatus();
  const { entries, summary, refetch } = useLedger();
  const [activeTab, setActiveTab] = useState<KhataSectionTab>('ENTRIES');
  const [refreshing, setRefreshing] = useState(false);
  const [advanceModalOpen, setAdvanceModalOpen] = useState(false);
  const [statementsModalOpen, setStatementsModalOpen] = useState(false);
  const [stmtBusyKey, setStmtBusyKey] = useState<string | null>(null);
  const [stmtStatus, setStmtStatus] = useState<string | null>(null);
  const [reqAmount, setReqAmount] = useState('');
  const [reqReason, setReqReason] = useState('');
  const [reqRecoveryType, setReqRecoveryType] = useState<'MONTHLY_BILL_DEDUCTION' | 'INSTALLMENTS'>('MONTHLY_BILL_DEDUCTION');
  const [reqError, setReqError] = useState<string | null>(null);
  const [selectedBonus, setSelectedBonus] = useState<FarmerBonusStatementItem | null>(null);
  const [bonusActionStatus, setBonusActionStatus] = useState<string | null>(null);
  const [bonusExportBusy, setBonusExportBusy] = useState(false);
  const realtimeState = useRealtimeStatusStore((s) => s.connectionState);

  const advancesQuery = useQuery({
    queryKey: ['customer-advances', session?.dairyId, session?.customerId],
    queryFn: () => customerOperationsService.listMyAdvances(session?.customerId || undefined),
    enabled: Boolean(session?.token),
  });

  const bonusQuery = useQuery({
    queryKey: ['customer-bonuses', session?.dairyId, session?.customerId],
    queryFn: () => customerOperationsService.listMyBonuses(),
    enabled: Boolean(session?.token),
  });

  const requestAdvanceMutation = useMutation({
    mutationFn: async () => {
      const custId = session?.customerId;
      if (!custId) throw new Error(t('farmerLedgerIdentityErr'));
      const amt = Number.parseFloat(reqAmount);
      if (!Number.isFinite(amt) || amt <= 0) {
        throw new Error(t('farmerLedgerAdvanceAmtErr'));
      }
      if (!reqReason || reqReason.trim().length < 3) {
        throw new Error(t('farmerLedgerAdvanceReasonErr'));
      }
      return customerOperationsService.requestAdvance({
        customerId: custId,
        requestedAmount: amt,
        recoveryType: reqRecoveryType,
        installmentCount: 1,
        reason: reqReason,
      });
    },
    onSuccess: async () => {
      setAdvanceModalOpen(false);
      setReqAmount('');
      setReqReason('');
      setReqError(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['customer-advances'] }),
        refetch(),
      ]);
    },
    onError: (err: any) => {
      setReqError(err?.message || 'Unable to submit advance request.');
    },
  });

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([refetch(), advancesQuery.refetch(), bonusQuery.refetch()]);
    } finally {
      setRefreshing(false);
    }
  }, [refetch, advancesQuery, bonusQuery]);

  useFocusEffect(
    useCallback(() => {
      refetch();
      advancesQuery.refetch();
      bonusQuery.refetch();
    }, [refetch])
  );

  const currentBalance = summary?.currentBalance ?? 0;
  const totalCredits = summary?.totalMilkEarnings ?? 0;
  const totalFeedDebits = summary?.totalFeedDebits ?? 0;
  const totalDebits = summary?.totalDeductions ?? 0;
  const advances = advancesQuery.data || [];
  const totalOutstandingAdvance = advances
    .filter((a) => ['DISBURSED', 'PARTIALLY_RECOVERED', 'APPROVED'].includes(a.status))
    .reduce((acc, a) => acc + Number(a.outstandingAmount || 0), 0);
  const bonuses = bonusQuery.data || [];

  return (
    <SafeAreaView style={styles.container}>
      <ClayHeader
        title={t('khataTitle')}
        subtitle={t('khataSubtitle')}
        rightElement={
          <ClayBadge
            label={realtimeState === 'CONNECTED' ? t('farmerHomeLiveTag') : t('farmerHomeAutoSyncTag')}
            variant={realtimeState === 'CONNECTED' ? 'success' : 'pending'}
          />
        }
      />

      {/* Section Segmented Pills */}
      <View style={{ paddingHorizontal: 16 }}>
        <OfflineSensitiveNoticeBanner />
      </View>
      <View style={styles.segmentRow}>
        {(
          [
            { key: 'ENTRIES', label: t('tabEntries') },
            { key: 'ADVANCES', label: `${t('tabAdvances')} (${advances.length})` },
            { key: 'BONUS', label: `${t('tabBonus')} (${bonuses.length})` },
          ] as Array<{ key: KhataSectionTab; label: string }>
        ).map((tab) => {
          const active = activeTab === tab.key;
          return (
            <Pressable
              key={tab.key}
              onPress={() => setActiveTab(tab.key)}
              style={[styles.segmentPill, active && styles.segmentPillActive]}
            >
              <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Top Ledger Summary Card */}
      <View style={styles.summarySection}>
        <ClayCard variant="highlight" style={styles.summaryCard}>
          <View style={styles.summaryTopRow}>
            <Text style={styles.summaryTitle}>{t('farmerLedgerCurrentBal')}</Text>
            <ClayBadge
              label={currentBalance >= 0 ? t('farmerHomePayableToYou') : t('farmerHomeDueToDairy')}
              variant={currentBalance >= 0 ? 'success' : 'error'}
            />
          </View>

          <Text style={styles.balanceBig}>
            {formatLocalizedCurrency(currentBalance, locale, { decimals: 2 })}
          </Text>

          <View style={styles.summaryBreakdown}>
            <View style={styles.breakdownItem}>
              <Text style={styles.breakdownLabel}>{t('farmerLedgerTotalCredits')}</Text>
              <Text style={styles.creditValue}>
                {formatLocalizedCurrency(totalCredits, locale, { decimals: 2, showPlusSign: true })}
              </Text>
            </View>
            <View style={styles.verticalDivider} />
            <View style={styles.breakdownItem}>
              <Text style={styles.breakdownLabel}>{t('farmerLedgerFeedDebits')}</Text>
              <Text style={styles.debitValue}>
                -{formatLocalizedCurrency(Math.abs(totalFeedDebits), locale, { decimals: 2 })}
                {totalDebits > totalFeedDebits
                  ? ` (-${formatLocalizedCurrency(Math.abs(totalDebits), locale, { decimals: 2 })} ${t('farmerLedgerAllLabel')})`
                  : ''}
              </Text>
            </View>
          </View>
        </ClayCard>

        {/* Audit Guarantee Note & Official Farmer Statements */}
        <View style={styles.auditNotice}>
          <View style={styles.auditDot} />
          <Text style={styles.auditNoticeText}>
            {t('farmerLedgerAuditNote')}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
          <View style={{ flex: 1 }}>
            <ClayButton
              title={t('repStatementsTitle')}
              variant="outline"
              size="sm"
              disabled={isOffline}
              onPress={() => {
                setStmtStatus(null);
                setStatementsModalOpen(true);
              }}
            />
          </View>
          <ClayButton
            title={stmtBusyKey === 'QUICK-PDF' ? t('opsProcessingLabel') : t('repExportPdfBtn')}
            variant="primary"
            size="sm"
            loading={stmtBusyKey === 'QUICK-PDF'}
            disabled={isOffline || stmtBusyKey !== null}
            onPress={async () => {
              setStmtBusyKey('QUICK-PDF');
              setStmtStatus(null);
              try {
                const res = await exportFarmerStatementFile('ACCOUNT_STATEMENT', 'pdf', {
                  customerId: session?.customerId || undefined,
                  locale,
                });
                setStmtStatus(res.message);
                setStatementsModalOpen(true);
              } catch (err: any) {
                setStmtStatus(err?.message || t('modShellErrorTitle'));
                setStatementsModalOpen(true);
              } finally {
                setStmtBusyKey(null);
              }
            }}
          />
        </View>
      </View>

      {/* Section Content */}
      {activeTab === 'ENTRIES' && (
        entries.length === 0 ? (
          <ClayEmptyState
            title={t('farmerLedgerNoEntriesTitle')}
            description={t('farmerLedgerNoEntriesDesc')}
          />
        ) : (
          <FlatList
            data={entries}
            keyExtractor={(item) => item.id}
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
            renderItem={({ item }) => {
              const isCredit =
                item.type === 'MILK_CREDIT' ||
                (item.creditAmount ?? 0) > (item.debitAmount ?? 0);
              const categoryLabel =
                item.type === 'MILK_CREDIT'
                  ? t('farmerLedgerMilkCreditItem')
                  : item.type === 'FEED_DEBIT'
                  ? t('farmerLedgerFeedDebitItem')
                  : item.type === 'FEED_RETURN_CREDIT'
                  ? t('farmerLedgerFeedReturnCredit')
                  : item.type === 'DAIRY_MILK_DEBIT'
                  ? t('farmerLedgerDairyMilkDebit')
                  : item.type === 'CASH_ADVANCE_DEBIT'
                  ? t('farmerLedgerAdvanceDebitItem')
                  : item.type === 'BANK_PAYOUT'
                  ? t('farmerLedgerPaymentItem')
                  : isCredit
                  ? t('farmerLedgerCreditItem')
                  : t('farmerLedgerAdjustmentItem');

              return (
                <ClayCard variant="raised" style={styles.entryCard}>
                  <View style={styles.entryHeader}>
                    <View style={styles.entryLeft}>
                      <ClayBadge
                        label={categoryLabel}
                        variant={isCredit ? 'cow' : 'neutral'}
                      />
                      <Text style={styles.entryDesc}>
                        {!item.description || item.description === 'Milk Collection Credit'
                          ? t('farmerLedgerMilkCreditItem')
                          : item.description === 'Deduction / Payment'
                          ? t('farmerLedgerDeductionPaymentDesc')
                          : item.description}
                      </Text>
                    </View>

                    <View style={styles.entryAmountCol}>
                      <Text
                        style={[
                          styles.entryAmount,
                          isCredit ? styles.creditAmount : styles.debitAmount,
                        ]}
                      >
                        {isCredit
                          ? formatLocalizedCurrency(item.creditAmount ?? 0, locale, { decimals: 2, showPlusSign: true })
                          : `-${formatLocalizedCurrency(Math.abs(item.debitAmount ?? 0), locale, { decimals: 2 })}`}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.entryFooter}>
                    <Text style={styles.footerRef}>
                      {t('farmerLedgerRefPrefix')}{item.referenceId || item.id}
                    </Text>
                    <Text style={styles.runningBalance}>
                      {t('farmerLedgerRunningBalanceLabel')}:{' '}
                      {formatLocalizedCurrency(item.runningBalance ?? 0, locale, { decimals: 2 })}
                    </Text>
                  </View>
                </ClayCard>
              );
            }}
          />
        )
      )}

      {activeTab === 'ADVANCES' && (
        <View style={{ flex: 1 }}>
          <View style={styles.actionBanner}>
            <View>
              <Text style={styles.breakdownLabel}>{t('farmerLedgerOutstandingAdvTitle')}</Text>
              <Text style={styles.debitValue}>
                {formatLocalizedCurrency(totalOutstandingAdvance, locale, { decimals: 2 })}
              </Text>
            </View>
            <ClayButton
              title={t('requestAdvance')}
              size="sm"
              onPress={() => {
                setReqError(null);
                setAdvanceModalOpen(true);
              }}
            />
          </View>
          {advances.length === 0 ? (
            <ClayEmptyState title={t('noAdvancesTitle')} description={t('noAdvancesDesc')} />
          ) : (
            <FlatList
              data={advances}
              keyExtractor={(item) => item.id}
              contentContainerStyle={styles.listContent}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={handleRefresh}
                  tintColor={DFARM_COLORS.forest}
                />
              }
              renderItem={({ item }) => (
                <ClayCard variant="raised" style={styles.entryCard}>
                  <View style={styles.entryHeader}>
                    <View style={styles.entryLeft}>
                      <ClayBadge
                        label={
                          item.status === 'RECOVERED'
                            ? t('commonSettledBadge')
                            : item.status === 'APPROVED'
                            ? t('commonApprovedBadge')
                            : item.status === 'REJECTED'
                            ? t('commonRejectedBadge')
                            : t('commonPendingBadge')
                        }
                        variant={
                          item.status === 'RECOVERED'
                            ? 'success'
                            : item.status === 'REJECTED'
                            ? 'error'
                            : 'pending'
                        }
                      />
                      <Text style={styles.entryDesc}>
                        #{item.advanceNumber} — {item.reason}
                      </Text>
                    </View>
                    <View style={styles.entryAmountCol}>
                      <Text style={styles.debitValue}>
                        {formatLocalizedCurrency(item.outstandingAmount, locale, { decimals: 2 })}
                      </Text>
                      <Text style={styles.footerRef}>{t('farmerLedgerOutstandingLabel')}</Text>
                    </View>
                  </View>
                  <View style={styles.entryFooter}>
                    <Text style={styles.footerRef}>
                      {t('farmerLedgerPrincipalPrefix')}{' '}
                      {formatLocalizedCurrency(item.principalAmount, locale, { decimals: 2 })} |{' '}
                      {t('farmerLedgerRecoveredPrefix')}{' '}
                      {formatLocalizedCurrency(item.totalRecoveredAmount, locale, { decimals: 2 })}
                    </Text>
                    <Text style={styles.footerRef}>
                      {item.recoveryType === 'INSTALLMENTS'
                        ? t('farmerLedgerInstallmentTag')
                        : t('farmerLedgerMonthlyRecoveryTag')}
                    </Text>
                  </View>
                </ClayCard>
              )}
            />
          )}
        </View>
      )}

      {activeTab === 'BONUS' && (
        bonuses.length === 0 ? (
          <ClayEmptyState title={t('noBonusTitle')} description={t('noBonusDesc')} />
        ) : (
          <FlatList
            data={bonuses}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.listContent}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={handleRefresh}
                tintColor={DFARM_COLORS.forest}
              />
            }
            ListHeaderComponent={
              <ClayCard variant="raised" style={styles.bonusSummaryCard}>
                <Text style={styles.summaryTitle}>{t('bonusSummaryTitle')}</Text>
                <View style={styles.summaryBreakdown}>
                  <View style={styles.breakdownItem}>
                    <Text style={styles.breakdownLabel}>{t('currentCycleBonus')}</Text>
                    <Text style={styles.creditValue}>
                      {formatLocalizedCurrency(bonuses[0]?.finalBonusAmount || 0, locale, { decimals: 2 })} ({bonuses[0]?.financialYear || '—'})
                    </Text>
                  </View>
                  <View style={styles.verticalDivider} />
                  <View style={styles.breakdownItem}>
                    <Text style={styles.breakdownLabel}>{t('totalEarnedBonus')}</Text>
                    <Text style={styles.creditValue}>
                      {formatLocalizedCurrency(
                        bonuses
                          .filter((b) => b.payoutStatus === 'POSTED' || b.payoutStatus === 'APPROVED')
                          .reduce((acc, b) => acc + Number(b.finalBonusAmount || 0), 0),
                        locale,
                        { decimals: 2 }
                      )}
                    </Text>
                  </View>
                </View>
                {bonusActionStatus && <Text style={styles.bonusStatusMsg}>{bonusActionStatus}</Text>}
              </ClayCard>
            }
            renderItem={({ item, index }) => (
              <View>
                {index === 1 && (
                  <Text style={styles.bonusSectionHeader}>{t('bonusHistoryHeading')}</Text>
                )}
                <ClayCard variant="raised" style={styles.entryCard}>
                  <View style={styles.entryHeader}>
                    <View style={styles.entryLeft}>
                      <View style={styles.bonusBadgeRow}>
                        <ClayBadge
                          label={item.payoutStatus}
                          variant={
                            item.payoutStatus === 'POSTED'
                              ? 'success'
                              : item.payoutStatus === 'REVERSED'
                              ? 'error'
                              : 'brass'
                          }
                        />
                        <ClayBadge label={item.financialYear} variant="neutral" />
                      </View>
                      <Text style={styles.entryDesc}>
                        {item.schemeName} ({item.schemeCode})
                      </Text>
                      <Text style={styles.footerRef}>
                        {item.startDate} → {item.endDate} • {item.calculationModel || 'BONUS'}
                      </Text>
                    </View>
                    <View style={styles.entryAmountCol}>
                      <Text
                        style={[
                          styles.entryAmount,
                          item.payoutStatus === 'REVERSED' ? styles.debitAmount : styles.creditAmount,
                        ]}
                      >
                        {formatLocalizedCurrency(item.finalBonusAmount || 0, locale, {
                          decimals: 2,
                          showPlusSign: true,
                        })}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.bonusBasisBox}>
                    <Text style={styles.bonusBasisLabel}>{t('quantityQualityBasis')}</Text>
                    <Text style={styles.bonusBasisValue}>
                      {t('farmerLedgerCowBuffBasis', {
                        total: formatLocalizedMilkQuantity(item.totalLiters || 0, 'LITERS', locale, { decimals: 2 }),
                        cowLabel: t('animalCowLabel'),
                        cow: formatLocalizedMilkQuantity(item.cowLiters || 0, 'LITERS', locale, { decimals: 1 }),
                        buffLabel: t('animalBuffaloLabel'),
                        buff: formatLocalizedMilkQuantity(item.buffaloLiters || 0, 'LITERS', locale, { decimals: 1 }),
                        days: t('farmerLedgerBonusDays', { count: item.activeDays }),
                        quality: item.qualityBasis || `FAT ${item.avgFat ?? '—'}% / SNF ${item.avgSnf ?? '—'}%`,
                      })}
                    </Text>
                    <Text style={[styles.bonusBasisLabel, { marginTop: 6 }]}>
                      {t('calculationExplanation')}
                    </Text>
                    <Text style={styles.bonusBasisValue}>
                      {item.explanationText || item.formulaSummary || t('farmerLedgerBonusExplanationFallback')}
                    </Text>
                  </View>

                  <View style={styles.entryFooter}>
                    <Text style={styles.footerRef}>
                      {item.ledgerTransactionId
                        ? `${t('ledgerCreditRef')}: ${item.ledgerTransactionId.slice(0, 10)}`
                        : item.payoutStatus}
                    </Text>
                    <View style={styles.bonusActionRow}>
                      <ClayButton
                        size="sm"
                        variant="outline"
                        title={t('farmerLedgerDetailsBtn')}
                        onPress={async () => {
                          setSelectedBonus(item);
                          try {
                            const fresh = await customerOperationsService.getMyBonusDetail(item.id);
                            if (fresh) setSelectedBonus(fresh);
                          } catch {}
                        }}
                      />
                      <ClayButton
                        size="sm"
                        title={t('downloadBonusPdf')}
                        loading={bonusExportBusy}
                        onPress={async () => {
                          setBonusExportBusy(true);
                          try {
                            const res = await customerOperationsService.exportBonusStatementPdf({
                              item,
                              mode: 'download',
                              dairyName: session?.dairyName ?? undefined,
                              customerName: session?.fullName ?? undefined,
                              farmerCode: session?.customerId ?? undefined,
                            });
                            setBonusActionStatus(res.message);
                          } catch (err: any) {
                            setBonusActionStatus(err?.message || t('farmerLedgerBonusPdfFailed'));
                          } finally {
                            setBonusExportBusy(false);
                          }
                        }}
                      />
                    </View>
                  </View>
                </ClayCard>
              </View>
            )}
          />
        )
      )}

      <ClayModal
        visible={Boolean(selectedBonus)}
        onClose={() => setSelectedBonus(null)}
        title={t('bonusDetailTitle')}
        subtitle={selectedBonus ? `${selectedBonus.schemeName} (${selectedBonus.financialYear})` : ''}
      >
        {selectedBonus && (
          <View style={{ gap: 10 }}>
            <Text style={styles.bonusBasisLabel}>
              {t('farmerBillsCycleDatesFmt', {
                start: selectedBonus.startDate,
                end: selectedBonus.endDate,
              })}{' '}
              • {selectedBonus.calculationModel}
            </Text>
            <Text style={styles.bonusBasisValue}>
              {selectedBonus.explanationText || selectedBonus.formulaSummary}
            </Text>
            <Text style={styles.bonusBasisLabel}>
              {t('farmerLedgerBonusFixed')}{' '}
              {formatLocalizedCurrency(selectedBonus.fixedComponent || 0, locale, { decimals: 2 })} •{' '}
              {t('farmerLedgerBonusVolume')}{' '}
              {formatLocalizedCurrency(selectedBonus.volumeComponent || 0, locale, { decimals: 2 })} •{' '}
              {t('farmerLedgerBonusQuality')}{' '}
              {formatLocalizedCurrency(selectedBonus.qualityComponent || 0, locale, { decimals: 2 })}
              {Number(selectedBonus.percentageComponent || 0) > 0
                ? ` • ${t('farmerLedgerBonusValuePct')} ${formatLocalizedCurrency(selectedBonus.percentageComponent || 0, locale, { decimals: 2 })}`
                : ''}
              {Number(selectedBonus.adjustedAmount || 0) !== 0
                ? ` • ${t('farmerLedgerBonusOverride')} ${formatLocalizedCurrency(selectedBonus.adjustedAmount || 0, locale, { decimals: 2 })}`
                : ''}
            </Text>
            {selectedBonus.ledgerTransactionId && (
              <Text style={styles.footerRef}>
                {t('ledgerCreditRef')}: #{selectedBonus.ledgerTransactionId}
              </Text>
            )}
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
              <ClayButton
                title={t('farmerLedgerPdfDownloadBtn')}
                loading={bonusExportBusy}
                onPress={async () => {
                  setBonusExportBusy(true);
                  try {
                    const r = await customerOperationsService.exportBonusStatementPdf({
                      item: selectedBonus,
                      mode: 'download',
                      dairyName: session?.dairyName ?? undefined,
                      customerName: session?.fullName ?? undefined,
                      farmerCode: session?.customerId ?? undefined,
                    });
                    setBonusActionStatus(r.message);
                  } catch (err: any) {
                    setBonusActionStatus(err?.message || t('farmerLedgerBonusPdfFailed'));
                  } finally {
                    setBonusExportBusy(false);
                  }
                }}
              />
              <ClayButton
                variant="outline"
                title={t('farmerColPrintBtn')}
                loading={bonusExportBusy}
                onPress={async () => {
                  setBonusExportBusy(true);
                  try {
                    const r = await customerOperationsService.exportBonusStatementPdf({
                      item: selectedBonus,
                      mode: 'print',
                      dairyName: session?.dairyName ?? undefined,
                      customerName: session?.fullName ?? undefined,
                      farmerCode: session?.customerId ?? undefined,
                    });
                    setBonusActionStatus(r.message);
                  } catch (err: any) {
                    setBonusActionStatus(err?.message || t('farmerLedgerBonusPdfFailed'));
                  } finally {
                    setBonusExportBusy(false);
                  }
                }}
              />
            </View>
          </View>
        )}
      </ClayModal>

      <ClayModal
        visible={advanceModalOpen}
        onClose={() => setAdvanceModalOpen(false)}
        title={t('requestAdvance')}
        subtitle={t('farmerLedgerAdvanceSubtitle')}
      >
        <View style={{ gap: 12 }}>
          <ClayInput
            label={t('farmerLedgerAdvanceAmtLabel')}
            keyboardType="numeric"
            placeholder="e.g. 2500"
            value={reqAmount}
            onChangeText={setReqAmount}
          />
          <View style={styles.segmentRow}>
            {(['MONTHLY_BILL_DEDUCTION', 'INSTALLMENTS'] as const).map((mode) => (
              <Pressable
                key={mode}
                onPress={() => setReqRecoveryType(mode)}
                style={[styles.segmentPill, reqRecoveryType === mode && styles.segmentPillActive]}
              >
                <Text style={[styles.segmentText, reqRecoveryType === mode && styles.segmentTextActive]}>
                  {mode === 'MONTHLY_BILL_DEDUCTION'
                    ? t('farmerLedgerMonthlyRecoveryTag')
                    : t('farmerLedgerInstallmentTag')}
                </Text>
              </Pressable>
            ))}
          </View>
          <ClayInput
            label={t('farmerLedgerAdvanceReasonLabel')}
            placeholder={t('farmerLedgerAdvanceReasonPlaceholder')}
            value={reqReason}
            onChangeText={setReqReason}
            multiline
          />
          {reqError && <Text style={styles.errorText}>{reqError}</Text>}
          <ClayButton
            title={requestAdvanceMutation.isPending ? t('commonSubmitting') : t('farmerLedgerAdvanceSubmitBtn')}
            loading={requestAdvanceMutation.isPending}
            onPress={() => requestAdvanceMutation.mutate()}
          />
        </View>
      </ClayModal>

      <ClayModal
        visible={statementsModalOpen}
        onClose={() => setStatementsModalOpen(false)}
        title={t('repStatementsTitle')}
        subtitle={t('khataSubtitle')}
      >
        <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 10 }}>
          {stmtStatus ? <Text style={styles.bonusStatusMsg}>{stmtStatus}</Text> : null}
          {FARMER_STATEMENT_DOCS.map((doc) => {
            const runDoc = async (format: ExportFileFormat, mode: 'download' | 'print' = 'download') => {
              const busyId = `${doc.docType}-${format}-${mode}`;
              setStmtBusyKey(busyId);
              setStmtStatus(null);
              try {
                const res = await exportFarmerStatementFile(doc.docType, format, {
                  customerId: session?.customerId || undefined,
                  mode,
                  locale,
                });
                setStmtStatus(res.message);
              } catch (err: any) {
                setStmtStatus(err?.message || t('modShellErrorTitle'));
              } finally {
                setStmtBusyKey(null);
              }
            };
            return (
              <ClayCard key={doc.docType} variant="inset" style={{ padding: 10, gap: 8 }}>
                <Text style={styles.summaryTitle}>{t(doc.titleKey)}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  <ClayButton
                    title={t('repExportPdfBtn')}
                    size="sm"
                    variant="primary"
                    disabled={isOffline || stmtBusyKey !== null}
                    onPress={() => runDoc('pdf', 'download')}
                  />
                  <ClayButton
                    title={t('repExportExcelBtn')}
                    size="sm"
                    variant="outline"
                    disabled={isOffline || stmtBusyKey !== null}
                    onPress={() => runDoc('xlsx', 'download')}
                  />
                  <ClayButton
                    title={t('repExportCsvBtn')}
                    size="sm"
                    variant="outline"
                    disabled={isOffline || stmtBusyKey !== null}
                    onPress={() => runDoc('csv', 'download')}
                  />
                  <ClayButton
                    title={t('repPrintBtn')}
                    size="sm"
                    variant="secondary"
                    disabled={isOffline || stmtBusyKey !== null}
                    onPress={() => runDoc('pdf', 'print')}
                  />
                </View>
              </ClayCard>
            );
          })}
        </ScrollView>
      </ClayModal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: DFARM_COLORS.ivory,
  },
  summarySection: {
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  summaryCard: {
    padding: 18,
  },
  summaryTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  summaryTitle: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.muted,
  },
  balanceBig: {
    ...DFARM_TYPOGRAPHY.numberDisplay,
    fontSize: 32,
    color: DFARM_COLORS.forest,
    marginVertical: 6,
  },
  summaryBreakdown: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: DFARM_COLORS.rowDivider,
  },
  breakdownItem: {
    flex: 1,
  },
  breakdownLabel: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.muted,
  },
  creditValue: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.success,
    marginTop: 2,
  },
  debitValue: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.error,
    marginTop: 2,
  },
  verticalDivider: {
    width: 1.5,
    height: 32,
    backgroundColor: DFARM_COLORS.line,
    marginHorizontal: 14,
  },
  auditNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: DFARM_COLORS.sageSoft,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    borderRadius: DFARM_RADIUS.sm,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginTop: 8,
    marginBottom: 4,
    gap: 8,
  },
  auditDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: DFARM_COLORS.success,
  },
  auditNoticeText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.secondaryText,
    flex: 1,
    lineHeight: 16,
  },
  listContent: {
    padding: 16,
    gap: 12,
    paddingBottom: 24,
  },
  entryCard: {
    padding: 14,
  },
  entryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  entryLeft: {
    flex: 1,
    marginRight: 10,
    gap: 4,
  },
  entryDesc: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '600',
    color: DFARM_COLORS.primaryText,
    marginTop: 2,
  },
  entryAmountCol: {
    alignItems: 'flex-end',
  },
  entryAmount: {
    ...DFARM_TYPOGRAPHY.h3,
    fontWeight: '800',
  },
  creditAmount: {
    color: DFARM_COLORS.success,
  },
  debitAmount: {
    color: DFARM_COLORS.error,
  },
  entryFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: DFARM_COLORS.border,
    paddingTop: 8,
  },
  footerRef: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.secondaryText,
  },
  runningBalance: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: DFARM_COLORS.primaryText,
  },
  segmentRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  segmentPill: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: DFARM_RADIUS.sm,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    backgroundColor: DFARM_COLORS.paper,
    alignItems: 'center',
  },
  segmentPillActive: {
    backgroundColor: DFARM_COLORS.forest,
    borderColor: DFARM_COLORS.forest,
  },
  segmentText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: DFARM_COLORS.muted,
    textAlign: 'center',
  },
  segmentTextActive: {
    color: '#FFFFFF',
  },
  actionBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  errorText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.error,
    fontWeight: '600',
  },
  bonusSummaryCard: {
    padding: 16,
    marginBottom: 8,
  },
  bonusStatusMsg: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.success,
    fontWeight: '600',
    marginTop: 8,
  },
  bonusSectionHeader: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: DFARM_COLORS.muted,
    textTransform: 'uppercase',
    marginVertical: 6,
  },
  bonusBadgeRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 4,
  },
  bonusBasisBox: {
    backgroundColor: DFARM_COLORS.sageSoft,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    borderRadius: DFARM_RADIUS.sm,
    padding: 10,
    marginBottom: 8,
  },
  bonusBasisLabel: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: DFARM_COLORS.secondaryText,
  },
  bonusBasisValue: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.primaryText,
    marginTop: 2,
  },
  bonusActionRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
});
