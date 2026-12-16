import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  Pressable,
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
import { useLedger } from '../../features/ledger/useLedger';
import { useAuth } from '../../features/auth/useAuth';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import {
  customerOperationsService,
  type FarmerBonusStatementItem,
} from '../../services/operations.service';
import { useRealtimeStatusStore } from '../../features/realtime/useCustomerRealtimeSync';

type KhataSectionTab = 'ENTRIES' | 'ADVANCES' | 'BONUS';

export default function LedgerScreen() {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const { t } = useCustomerTranslation();
  const { entries, summary, refetch } = useLedger();
  const [activeTab, setActiveTab] = useState<KhataSectionTab>('ENTRIES');
  const [refreshing, setRefreshing] = useState(false);
  const [advanceModalOpen, setAdvanceModalOpen] = useState(false);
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
      if (!custId) throw new Error('Customer identity not loaded.');
      const amt = Number.parseFloat(reqAmount);
      if (!Number.isFinite(amt) || amt <= 0) {
        throw new Error('Please enter a valid positive advance amount.');
      }
      if (!reqReason || reqReason.trim().length < 3) {
        throw new Error('Please provide a clear reason (at least 3 characters).');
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
            label={realtimeState === 'CONNECTED' ? 'Live Sync' : 'Auto Sync'}
            variant={realtimeState === 'CONNECTED' ? 'success' : 'pending'}
          />
        }
      />

      {/* Section Segmented Pills */}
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
            <Text style={styles.summaryTitle}>Current Account Balance</Text>
            <ClayBadge
              label={currentBalance >= 0 ? 'Payable to You' : 'Due to Dairy'}
              variant={currentBalance >= 0 ? 'success' : 'error'}
            />
          </View>

          <Text style={styles.balanceBig}>
            ₹{currentBalance.toLocaleString('en-IN', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </Text>

          <View style={styles.summaryBreakdown}>
            <View style={styles.breakdownItem}>
              <Text style={styles.breakdownLabel}>Total Milk Credits</Text>
              <Text style={styles.creditValue}>
                +₹{totalCredits.toLocaleString('en-IN', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </Text>
            </View>
            <View style={styles.verticalDivider} />
            <View style={styles.breakdownItem}>
              <Text style={styles.breakdownLabel}>Feed Debits / Total Debits</Text>
              <Text style={styles.debitValue}>
                -₹{totalFeedDebits.toLocaleString('en-IN', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}{totalDebits > totalFeedDebits ? ` (-₹${totalDebits.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} all)` : ''}
              </Text>
            </View>
          </View>
        </ClayCard>

        {/* Audit Guarantee Note */}
        <View style={styles.auditNotice}>
          <View style={styles.auditDot} />
          <Text style={styles.auditNoticeText}>
            Official Dairy Khata: Double-entry audit trail certified by dairy administration.
          </Text>
        </View>
      </View>

      {/* Section Content */}
      {activeTab === 'ENTRIES' && (
        entries.length === 0 ? (
          <ClayEmptyState
            title="No Ledger Entries"
            description="Your Khata ledger does not have any recorded transactions yet."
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
                  ? 'Milk Intake Credit'
                  : item.type === 'FEED_DEBIT'
                  ? 'Cattle Feed Debit'
                  : item.type === 'FEED_RETURN_CREDIT'
                  ? 'Feed Return / Repayment'
                  : item.type === 'DAIRY_MILK_DEBIT'
                  ? 'Dairy Milk Purchase'
                  : item.type === 'CASH_ADVANCE_DEBIT'
                  ? 'Advance Debit'
                  : item.type === 'BANK_PAYOUT'
                  ? 'Bank Disbursal'
                  : isCredit
                  ? 'Ledger Credit'
                  : 'Ledger Adjustment';

              return (
                <ClayCard variant="raised" style={styles.entryCard}>
                  <View style={styles.entryHeader}>
                    <View style={styles.entryLeft}>
                      <ClayBadge
                        label={categoryLabel}
                        variant={isCredit ? 'cow' : 'neutral'}
                      />
                      <Text style={styles.entryDesc}>{item.description}</Text>
                    </View>

                    <View style={styles.entryAmountCol}>
                      <Text
                        style={[
                          styles.entryAmount,
                          isCredit ? styles.creditAmount : styles.debitAmount,
                        ]}
                      >
                        {isCredit
                          ? `+₹${((item.creditAmount ?? 0)).toFixed(2)}`
                          : `-₹${((item.debitAmount ?? 0)).toFixed(2)}`}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.entryFooter}>
                    <Text style={styles.footerRef}>Ref: #{item.referenceId || item.id}</Text>
                    <Text style={styles.runningBalance}>
                      Balance: ₹{((item.runningBalance ?? 0)).toFixed(2)}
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
              <Text style={styles.breakdownLabel}>Outstanding Advance Balance</Text>
              <Text style={styles.debitValue}>₹{totalOutstandingAdvance.toFixed(2)}</Text>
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
                        label={item.status}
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
                        ₹{item.outstandingAmount.toFixed(2)}
                      </Text>
                      <Text style={styles.footerRef}>Outstanding</Text>
                    </View>
                  </View>
                  <View style={styles.entryFooter}>
                    <Text style={styles.footerRef}>
                      Principal: ₹{item.principalAmount.toFixed(2)} | Recovered: ₹
                      {item.totalRecoveredAmount.toFixed(2)}
                    </Text>
                    <Text style={styles.footerRef}>{item.recoveryType}</Text>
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
                      ₹{Number(bonuses[0]?.finalBonusAmount || 0).toFixed(2)} ({bonuses[0]?.financialYear || '—'})
                    </Text>
                  </View>
                  <View style={styles.verticalDivider} />
                  <View style={styles.breakdownItem}>
                    <Text style={styles.breakdownLabel}>{t('totalEarnedBonus')}</Text>
                    <Text style={styles.creditValue}>
                      ₹
                      {bonuses
                        .filter((b) => b.payoutStatus === 'POSTED' || b.payoutStatus === 'APPROVED')
                        .reduce((acc, b) => acc + Number(b.finalBonusAmount || 0), 0)
                        .toFixed(2)}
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
                              : 'orange'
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
                        +₹{Number(item.finalBonusAmount || 0).toFixed(2)}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.bonusBasisBox}>
                    <Text style={styles.bonusBasisLabel}>{t('quantityQualityBasis')}</Text>
                    <Text style={styles.bonusBasisValue}>
                      {Number(item.totalLiters || 0).toFixed(2)} L (Cow {Number(item.cowLiters || 0).toFixed(1)}L / Buff{' '}
                      {Number(item.buffaloLiters || 0).toFixed(1)}L) • {item.activeDays} days •{' '}
                      {item.qualityBasis || `FAT ${item.avgFat ?? '—'}% / SNF ${item.avgSnf ?? '—'}%`}
                    </Text>
                    <Text style={[styles.bonusBasisLabel, { marginTop: 6 }]}>
                      {t('calculationExplanation')}
                    </Text>
                    <Text style={styles.bonusBasisValue}>
                      {item.explanationText || item.formulaSummary || 'Computed on verified dairy milk receipts.'}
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
                        title="Details"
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
                            setBonusActionStatus(err?.message || 'Unable to export bonus statement PDF.');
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
              {selectedBonus.startDate} to {selectedBonus.endDate} • {selectedBonus.calculationModel}
            </Text>
            <Text style={styles.bonusBasisValue}>
              {selectedBonus.explanationText || selectedBonus.formulaSummary}
            </Text>
            <Text style={styles.bonusBasisLabel}>
              Fixed ₹{Number(selectedBonus.fixedComponent || 0).toFixed(2)} • Volume ₹
              {Number(selectedBonus.volumeComponent || 0).toFixed(2)} • Quality ₹
              {Number(selectedBonus.qualityComponent || 0).toFixed(2)}
              {Number(selectedBonus.percentageComponent || 0) > 0
                ? ` • Value % ₹${Number(selectedBonus.percentageComponent || 0).toFixed(2)}`
                : ''}
              {Number(selectedBonus.adjustedAmount || 0) !== 0
                ? ` • Manual Override ₹${Number(selectedBonus.adjustedAmount || 0).toFixed(2)}`
                : ''}
            </Text>
            {selectedBonus.ledgerTransactionId && (
              <Text style={styles.footerRef}>
                {t('ledgerCreditRef')}: #{selectedBonus.ledgerTransactionId}
              </Text>
            )}
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
              <ClayButton
                title="Download PDF"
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
                    setBonusActionStatus(err?.message || 'PDF download failed.');
                  } finally {
                    setBonusExportBusy(false);
                  }
                }}
              />
              <ClayButton
                variant="outline"
                title="Print"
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
                    setBonusActionStatus(err?.message || 'Print preview failed.');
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
        subtitle="Submitted to Dairy Supervisor/Admin for approval before disbursement"
      >
        <View style={{ gap: 12 }}>
          <ClayInput
            label="Requested Amount (₹)"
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
                  {mode === 'MONTHLY_BILL_DEDUCTION' ? 'Monthly Bill Recovery' : 'Installment Plan'}
                </Text>
              </Pressable>
            ))}
          </View>
          <ClayInput
            label="Reason (Mandatory)"
            placeholder="e.g. Cattle feed / veterinary emergency"
            value={reqReason}
            onChangeText={setReqReason}
            multiline
          />
          {reqError && <Text style={styles.errorText}>{reqError}</Text>}
          <ClayButton
            title={requestAdvanceMutation.isPending ? 'Submitting...' : 'Submit Advance Request'}
            loading={requestAdvanceMutation.isPending}
            onPress={() => requestAdvanceMutation.mutate()}
          />
        </View>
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
