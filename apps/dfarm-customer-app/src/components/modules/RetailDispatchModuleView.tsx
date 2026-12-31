import React, { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClayBadge, ClayButton, ClayCard, ClayInput, KpiCard } from '../../design-system';
import { MilkCanKpiIcon, RupeeKpiIcon } from '../../assets/vectors/DashboardIcons';
import {
  OfflineSensitiveNoticeBanner,
  OperationConfirmModal,
  OperationFeedbackBanner,
  useBusinessOnlineStatus,
} from '../BusinessOperationFeedback';
import {
  canManageBulkDispatch,
  canManageRetailSales,
  canRecordRetailPayment,
  canSettleBulkDispatch,
} from '../../features/auth/unified/permissions';
import { createOperationIdempotencyKey } from '../../features/business/queryLifecycle';
import {
  formatInrCurrency,
  formatMilkQuantity,
} from '../../features/dashboard/useStaffDashboard';
import type {
  BulkDispatchSummaryReadData,
  RetailSalesSummaryReadData,
  StaffModuleQueryGates,
  StaffModuleSession,
} from '../../features/dashboard/useStaffModuleData';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import {
  dairyBusinessService,
  type BulkDispatchItem,
  type RetailSaleListItem,
} from '../../services/dairy-business.service';
import { moduleSharedStyles as s } from './moduleStyles';

export interface RetailDispatchModuleViewProps {
  session: StaffModuleSession;
  gates: StaffModuleQueryGates;
  isWide: boolean;
  retailSummaryQuery: {
    data?: RetailSalesSummaryReadData;
    isLoading: boolean;
    isError: boolean;
    refetch: () => Promise<unknown>;
  };
  bulkDispatchSummaryQuery: {
    data?: BulkDispatchSummaryReadData;
    isLoading: boolean;
    isError: boolean;
    refetch: () => Promise<unknown>;
  };
  LoadingView: React.ReactNode;
  ErrorView: (onRetry: () => void) => React.ReactNode;
  ScopeRestrictedView: React.ReactNode;
}

export const RetailDispatchModuleView: React.FC<RetailDispatchModuleViewProps> = ({
  session,
  gates,
  isWide,
  retailSummaryQuery,
  bulkDispatchSummaryQuery,
  LoadingView,
  ErrorView,
  ScopeRestrictedView,
}) => {
  const { t } = useCustomerTranslation();
  const qc = useQueryClient();
  const { isOffline } = useBusinessOnlineStatus();
  const perms = session?.permissions;

  const canRetail = canManageRetailSales(perms);
  const canPayRetail = canRecordRetailPayment(perms);
  const canBulk = canManageBulkDispatch(perms);
  const canSettle = canSettleBulkDispatch(perms);

  // Retail form state
  const [buyerName, setBuyerName] = useState('');
  const [retailCategory, setRetailCategory] = useState<'COW' | 'BUFFALO' | 'MIXED'>('COW');
  const [retailQty, setRetailQty] = useState('');
  const [retailRate, setRetailRate] = useState('');
  const [retailMode, setRetailMode] = useState<'CASH' | 'UPI' | 'ONLINE'>('CASH');
  const [retailRef, setRetailRef] = useState('');
  const [retailIdempKey, setRetailIdempKey] = useState(() =>
    createOperationIdempotencyKey('RET-SALE')
  );
  const [selectedRetail, setSelectedRetail] = useState<RetailSaleListItem | null>(null);
  const [retailSettleAmt, setRetailSettleAmt] = useState('');

  // Bulk dispatch form state
  const [selectedBuyerId, setSelectedBuyerId] = useState('');
  const [bulkCategory, setBulkCategory] = useState<'COW' | 'BUFFALO' | 'MIXED'>('MIXED');
  const [bulkQty, setBulkQty] = useState('');
  const [bulkRate, setBulkRate] = useState('');
  const [tankerNo, setTankerNo] = useState('');
  const [bulkIdempKey, setBulkIdempKey] = useState(() =>
    createOperationIdempotencyKey('BULK-DISP')
  );
  const [selectedDispatch, setSelectedDispatch] = useState<BulkDispatchItem | null>(null);
  const [settleAmt, setSettleAmt] = useState('');
  const [settleRef, setSettleRef] = useState('');
  const [settleChannel, setSettleChannel] = useState<'BANK_TRANSFER' | 'UPI' | 'CASH'>('BANK_TRANSFER');
  const [settleModalOpen, setSettleModalOpen] = useState(false);
  const [settleIdempKey, setSettleIdempKey] = useState(() =>
    createOperationIdempotencyKey('BULK-SET')
  );

  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const ratesQuery = useQuery({
    queryKey: ['phase6-sales-rates', session?.dairyId],
    enabled: Boolean(
      gates.dataScope.isOrganizationWide && session?.token && gates.canQueryRetailSummary && !isOffline
    ),
    staleTime: 30_000,
    queryFn: () => dairyBusinessService.listDairySalesRates(),
  });

  const retailListQuery = useQuery({
    queryKey: ['phase6-retail-list', session?.dairyId],
    enabled: Boolean(
      gates.dataScope.isOrganizationWide && session?.token && gates.canQueryRetailSummary && !isOffline
    ),
    staleTime: 30_000,
    queryFn: () => dairyBusinessService.listRetailSales(),
  });

  const bulkBuyersQuery = useQuery({
    queryKey: ['phase6-bulk-buyers', session?.dairyId],
    enabled: Boolean(
      gates.dataScope.isOrganizationWide &&
        session?.token &&
        gates.canQueryBulkDispatchSummary &&
        !isOffline
    ),
    staleTime: 30_000,
    queryFn: () => dairyBusinessService.listBulkBuyers(),
  });

  const bulkListQuery = useQuery({
    queryKey: ['phase6-bulk-list', session?.dairyId],
    enabled: Boolean(
      gates.dataScope.isOrganizationWide &&
        session?.token &&
        gates.canQueryBulkDispatchSummary &&
        !isOffline
    ),
    staleTime: 30_000,
    queryFn: () => dairyBusinessService.listBulkDispatches(),
  });

  const effectiveBuyerId = useMemo(
    () => selectedBuyerId || bulkBuyersQuery.data?.[0]?.id || '',
    [selectedBuyerId, bulkBuyersQuery.data]
  );

  const refreshSales = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['staff-mod-retail-summary'] }),
      qc.invalidateQueries({ queryKey: ['staff-mod-bulk-dispatch-summary'] }),
      qc.invalidateQueries({ queryKey: ['phase6-retail-list'] }),
      qc.invalidateQueries({ queryKey: ['phase6-bulk-list'] }),
    ]);
  };

  const createRetailMutation = useMutation({
    mutationFn: () => {
      const qty = Number(retailQty);
      if (!Number.isFinite(qty) || qty <= 0) throw new Error(t('opsMilkQuantityLitersLabel'));
      const rate = retailRate.trim() ? Number(retailRate) : undefined;
      return dairyBusinessService.createRetailSale({
        buyerName: buyerName.trim() || undefined,
        milkCategory: retailCategory,
        quantityLiters: qty,
        ratePerLiter: rate,
        paymentMode: retailMode,
        paymentReference: retailRef.trim() || undefined,
        idempotencyKey: retailIdempKey,
      });
    },
    onSuccess: async () => {
      setErrorMsg(null);
      setSuccessMsg(t('opsSuccessTitle'));
      setBuyerName('');
      setRetailQty('');
      setRetailRef('');
      setRetailIdempKey(createOperationIdempotencyKey('RET-SALE'));
      await refreshSales();
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.message || err?.message || t('modShellErrorTitle'));
    },
  });

  const payRetailMutation = useMutation({
    mutationFn: () => {
      if (!selectedRetail) throw new Error(t('opsSelectItemLabel'));
      const amt = Number(retailSettleAmt);
      if (!Number.isFinite(amt) || amt <= 0) throw new Error(t('opsAmountLabel'));
      return dairyBusinessService.recordRetailSalePayment(selectedRetail.id, {
        amount: amt,
        paymentMode: 'CASH',
      });
    },
    onSuccess: async () => {
      setErrorMsg(null);
      setSuccessMsg(t('opsSuccessTitle'));
      setSelectedRetail(null);
      setRetailSettleAmt('');
      await refreshSales();
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.message || err?.message || t('modShellErrorTitle'));
    },
  });

  const createBulkMutation = useMutation({
    mutationFn: () => {
      if (!effectiveBuyerId) throw new Error(t('opsRetBuyerLabel'));
      const qty = Number(bulkQty);
      if (!Number.isFinite(qty) || qty <= 0) throw new Error(t('opsMilkQuantityLitersLabel'));
      const rate = bulkRate.trim() ? Number(bulkRate) : undefined;
      return dairyBusinessService.createBulkDispatch({
        buyerId: effectiveBuyerId,
        milkCategory: bulkCategory,
        dispatchedQuantityLiters: qty,
        ratePerLiter: rate,
        tankerNumber: tankerNo.trim() || undefined,
        idempotencyKey: bulkIdempKey,
      });
    },
    onSuccess: async () => {
      setErrorMsg(null);
      setSuccessMsg(t('opsSuccessTitle'));
      setBulkQty('');
      setTankerNo('');
      setBulkIdempKey(createOperationIdempotencyKey('BULK-DISP'));
      await refreshSales();
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.message || err?.message || t('modShellErrorTitle'));
    },
  });

  const settleBulkMutation = useMutation({
    mutationFn: () => {
      if (!selectedDispatch) throw new Error(t('opsSelectItemLabel'));
      const amt = Number(settleAmt);
      if (!Number.isFinite(amt) || amt <= 0) throw new Error(t('opsAmountLabel'));
      if (settleRef.trim().length < 2) throw new Error(t('opsReferenceLabel'));
      return dairyBusinessService.settleBulkDispatch(selectedDispatch.id, {
        amount: amt,
        paymentChannel: settleChannel,
        paymentReference: settleRef.trim(),
        idempotencyKey: settleIdempKey,
      });
    },
    onSuccess: async () => {
      setSettleModalOpen(false);
      setErrorMsg(null);
      setSuccessMsg(t('opsSuccessTitle'));
      setSelectedDispatch(null);
      setSettleAmt('');
      setSettleRef('');
      setSettleIdempKey(createOperationIdempotencyKey('BULK-SET'));
      await refreshSales();
    },
    onError: (err: any) => {
      setSettleModalOpen(false);
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.message || err?.message || t('modShellErrorTitle'));
    },
  });

  const retail = retailSummaryQuery.data;
  const bulk = bulkDispatchSummaryQuery.data;

  if (!gates.dataScope.isOrganizationWide) {
    return <>{ScopeRestrictedView}</>;
  }

  return (
    <>
      <OfflineSensitiveNoticeBanner />
      <OperationFeedbackBanner
        successMessage={successMsg}
        errorMessage={errorMsg}
        onDismiss={() => {
          setSuccessMsg(null);
          setErrorMsg(null);
        }}
      />

      {/* Retail Summary KPIs & Active Counter Rates */}
      <ClayCard variant="raised" style={s.sectionCard}>
        <View style={s.rowBetween}>
          <Text style={s.sectionTitle}>{t('modDispatchRetailTitle')}</Text>
          <ClayBadge label={t('modShellScopeOrgWide')} variant="forest" />
        </View>
        {!gates.canQueryRetailSummary ? (
          <Text style={s.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
        ) : retailSummaryQuery.isLoading ? (
          LoadingView
        ) : retailSummaryQuery.isError ? (
          ErrorView(() => retailSummaryQuery.refetch())
        ) : (
          <>
            <View style={[s.kpiRow, isWide && s.kpiRowWide]}>
              <View style={s.kpiFlex}>
                <KpiCard
                  label={t('dashboardKpiValueLabel')}
                  value={formatInrCurrency(retail?.totalRevenue ?? 0)}
                  subtitle={`${t('modDispatchOrdersCountLabel')}: ${retail?.totalSalesCount ?? 0}`}
                  tone="forest"
                  layout={isWide ? 'row' : 'compact'}
                  icon={<RupeeKpiIcon size={22} />}
                />
              </View>
              <View style={s.kpiFlex}>
                <KpiCard
                  label={t('dashboardKpiMilkLabel')}
                  value={
                    retail && retail.isQuantityAggregateSafe && retail.totalQuantity !== null
                      ? `${formatMilkQuantity(retail.totalQuantity)} ${
                          retail.quantityUnitSuffix || ''
                        }`.trim()
                      : t('dashboardKpiMixedUnitsValue')
                  }
                  tone="green"
                  layout={isWide ? 'row' : 'compact'}
                  icon={<MilkCanKpiIcon size={22} />}
                />
              </View>
            </View>
            {(ratesQuery.data || []).length > 0 ? (
              <View style={s.chipRow}>
                {(ratesQuery.data || []).map((r) => (
                  <ClayBadge
                    key={r.id}
                    label={`${r.milkCategory}: ${formatInrCurrency(r.ratePerLiter)}/L`}
                    variant="sage"
                  />
                ))}
              </View>
            ) : null}
          </>
        )}
      </ClayCard>

      {/* Create Retail Sale Form */}
      {canRetail ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>{t('opsRetNewSaleTitle')}</Text>
          <ClayInput
            label={t('opsRetBuyerLabel')}
            value={buyerName}
            onChangeText={setBuyerName}
            placeholder="Counter Buyer"
          />
          <View style={s.chipRow}>
            {(['COW', 'BUFFALO', 'MIXED'] as const).map((cat) => (
              <Pressable
                key={cat}
                onPress={() => setRetailCategory(cat)}
                style={[s.pill, retailCategory === cat && s.pillActive]}
              >
                <Text style={[s.pillText, retailCategory === cat && s.pillTextActive]}>
                  {cat === 'COW'
                    ? t('opsMilkCategoryCow')
                    : cat === 'BUFFALO'
                    ? t('opsMilkCategoryBuffalo')
                    : t('opsMilkCategoryMixed')}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={s.fieldRow}>
            <View style={s.fieldHalf}>
              <ClayInput
                label={t('opsMilkQuantityLitersLabel')}
                value={retailQty}
                onChangeText={setRetailQty}
                keyboardType="decimal-pad"
                placeholder="5"
              />
            </View>
            <View style={s.fieldHalf}>
              <ClayInput
                label={t('opsRetRateLabel')}
                value={retailRate}
                onChangeText={setRetailRate}
                keyboardType="decimal-pad"
                placeholder="60"
              />
            </View>
          </View>
          <View style={s.chipRow}>
            {(['CASH', 'UPI', 'ONLINE'] as const).map((m) => (
              <Pressable
                key={m}
                onPress={() => setRetailMode(m)}
                style={[s.pill, retailMode === m && s.pillActive]}
              >
                <Text style={[s.pillText, retailMode === m && s.pillTextActive]}>{m}</Text>
              </Pressable>
            ))}
          </View>
          <ClayInput
            label={t('opsReferenceLabel')}
            value={retailRef}
            onChangeText={setRetailRef}
            placeholder="UPI-REF"
          />
          <ClayButton
            title={createRetailMutation.isPending ? t('opsProcessingLabel') : t('opsRetCreateSaleBtn')}
            onPress={() => createRetailMutation.mutate()}
            variant="primary"
            size="md"
            disabled={isOffline || createRetailMutation.isPending}
          />
        </ClayCard>
      ) : null}

      {/* Recent Retail Sales */}
      {(retailListQuery.data || []).length > 0 ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>{t('opsRetRecentTitle')}</Text>
          {(retailListQuery.data || []).map((sale) => {
            const isSel = selectedRetail?.id === sale.id;
            return (
              <Pressable
                key={sale.id}
                onPress={() => {
                  setSelectedRetail(sale);
                  setRetailSettleAmt(sale.balanceAmount > 0 ? String(sale.balanceAmount) : '');
                }}
                style={[s.listRow, isSel && s.listRowSelected]}
              >
                <View style={s.listRowMain}>
                  <Text style={s.rowTitle}>
                    {sale.saleCode} · {sale.buyerName}
                  </Text>
                  <Text style={s.rowMeta}>
                    {sale.milkCategory} · {sale.quantityLiters} L · {sale.paymentMode}
                  </Text>
                </View>
                <View style={s.rowRightCol}>
                  <Text style={s.rowAmount}>{formatInrCurrency(sale.netAmount)}</Text>
                  <ClayBadge
                    label={sale.balanceAmount > 0 ? `${formatInrCurrency(sale.balanceAmount)}` : sale.status}
                    variant={sale.balanceAmount > 0 ? 'pending' : 'success'}
                  />
                </View>
              </Pressable>
            );
          })}
          {canPayRetail && selectedRetail && selectedRetail.balanceAmount > 0 ? (
            <View style={s.actionRow}>
              <View style={s.fieldHalf}>
                <ClayInput
                  label={t('opsAmountLabel')}
                  value={retailSettleAmt}
                  onChangeText={setRetailSettleAmt}
                  keyboardType="decimal-pad"
                />
              </View>
              <ClayButton
                title={payRetailMutation.isPending ? t('opsProcessingLabel') : t('opsPaySubmitBtn')}
                onPress={() => payRetailMutation.mutate()}
                variant="secondary"
                size="sm"
                disabled={isOffline || payRetailMutation.isPending}
              />
            </View>
          ) : null}
        </ClayCard>
      ) : null}

      {/* Bulk Tanker Dispatch Summary & Workflows */}
      <ClayCard variant="raised" style={s.sectionCard}>
        <Text style={s.sectionTitle}>{t('modDispatchBulkTitle')}</Text>
        {!gates.canQueryBulkDispatchSummary ? (
          <Text style={s.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
        ) : bulkDispatchSummaryQuery.isLoading ? (
          LoadingView
        ) : bulkDispatchSummaryQuery.isError ? (
          ErrorView(() => bulkDispatchSummaryQuery.refetch())
        ) : (
          <View style={[s.kpiRow, isWide && s.kpiRowWide]}>
            <View style={s.kpiFlex}>
              <KpiCard
                label={t('modDispatchSettledLabel')}
                value={formatInrCurrency(bulk?.settledAmount ?? 0)}
                subtitle={`${t('modDispatchOrdersCountLabel')}: ${
                  bulk?.dispatchCount ?? 0
                } · ${formatInrCurrency(bulk?.totalInvoiceAmount ?? 0)}`}
                tone="brass"
                layout={isWide ? 'row' : 'compact'}
                icon={<RupeeKpiIcon size={22} />}
              />
            </View>
          </View>
        )}
      </ClayCard>

      {canBulk ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>{t('opsBulkCreateTitle')}</Text>
          <View style={s.chipRow}>
            {(bulkBuyersQuery.data || []).map((b) => (
              <Pressable
                key={b.id}
                onPress={() => setSelectedBuyerId(b.id)}
                style={[s.pill, effectiveBuyerId === b.id && s.pillActive]}
              >
                <Text style={[s.pillText, effectiveBuyerId === b.id && s.pillTextActive]}>
                  {b.name}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={s.chipRow}>
            {(['MIXED', 'COW', 'BUFFALO'] as const).map((cat) => (
              <Pressable
                key={cat}
                onPress={() => setBulkCategory(cat)}
                style={[s.pill, bulkCategory === cat && s.pillActive]}
              >
                <Text style={[s.pillText, bulkCategory === cat && s.pillTextActive]}>
                  {cat === 'COW'
                    ? t('opsMilkCategoryCow')
                    : cat === 'BUFFALO'
                    ? t('opsMilkCategoryBuffalo')
                    : t('opsMilkCategoryMixed')}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={s.fieldRow}>
            <View style={s.fieldHalf}>
              <ClayInput
                label={t('opsMilkQuantityLitersLabel')}
                value={bulkQty}
                onChangeText={setBulkQty}
                keyboardType="decimal-pad"
                placeholder="1500"
              />
            </View>
            <View style={s.fieldHalf}>
              <ClayInput
                label={t('opsRetRateLabel')}
                value={bulkRate}
                onChangeText={setBulkRate}
                keyboardType="decimal-pad"
                placeholder="52"
              />
            </View>
          </View>
          <ClayInput
            label={t('opsBulkTankerLabel')}
            value={tankerNo}
            onChangeText={setTankerNo}
            placeholder="MH-12-AB-1234"
          />
          <ClayButton
            title={createBulkMutation.isPending ? t('opsProcessingLabel') : t('opsBulkDispatchBtn')}
            onPress={() => createBulkMutation.mutate()}
            variant="primary"
            size="md"
            disabled={isOffline || !effectiveBuyerId || createBulkMutation.isPending}
          />
        </ClayCard>
      ) : null}

      {(bulkListQuery.data || []).length > 0 ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>{t('opsBulkRecentTitle')}</Text>
          {(bulkListQuery.data || []).map((disp) => {
            const isSel = selectedDispatch?.id === disp.id;
            const remaining = Math.max(0, disp.netReceivableAmount - disp.settledAmount);
            return (
              <Pressable
                key={disp.id}
                onPress={() => {
                  setSelectedDispatch(disp);
                  setSettleAmt(remaining > 0 ? String(remaining) : '');
                }}
                style={[s.listRow, isSel && s.listRowSelected]}
              >
                <View style={s.listRowMain}>
                  <Text style={s.rowTitle}>
                    {disp.challanNumber} · {disp.buyerName}
                  </Text>
                  <Text style={s.rowMeta}>
                    {disp.milkCategory} · {disp.dispatchedQuantityLiters} L · {disp.status}
                  </Text>
                </View>
                <View style={s.rowRightCol}>
                  <Text style={s.rowAmount}>{formatInrCurrency(disp.netReceivableAmount)}</Text>
                  <ClayBadge label={disp.status} variant={remaining === 0 ? 'success' : 'pending'} />
                </View>
              </Pressable>
            );
          })}

          {canSettle && selectedDispatch ? (
            <>
              <View style={s.fieldRow}>
                <View style={s.fieldHalf}>
                  <ClayInput
                    label={t('opsAmountLabel')}
                    value={settleAmt}
                    onChangeText={setSettleAmt}
                    keyboardType="decimal-pad"
                  />
                </View>
                <View style={s.fieldHalf}>
                  <ClayInput
                    label={t('opsReferenceLabel')}
                    value={settleRef}
                    onChangeText={setSettleRef}
                    placeholder="UTR123456"
                  />
                </View>
              </View>
              <View style={s.chipRow}>
                {(['BANK_TRANSFER', 'UPI', 'CASH'] as const).map((ch) => (
                  <Pressable
                    key={ch}
                    onPress={() => setSettleChannel(ch)}
                    style={[s.pill, settleChannel === ch && s.pillActive]}
                  >
                    <Text style={[s.pillText, settleChannel === ch && s.pillTextActive]}>
                      {ch === 'BANK_TRANSFER'
                        ? t('opsPayMethodBank')
                        : ch === 'UPI'
                        ? t('opsPayMethodUpi')
                        : t('opsPayMethodCash')}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <ClayButton
                title={t('opsBulkSettleBtn')}
                onPress={() => setSettleModalOpen(true)}
                variant="secondary"
                size="md"
                disabled={isOffline || settleBulkMutation.isPending}
              />
            </>
          ) : null}
        </ClayCard>
      ) : null}

      <OperationConfirmModal
        visible={settleModalOpen}
        title={t('opsBulkSettleBtn')}
        message={
          selectedDispatch
            ? `${selectedDispatch.challanNumber} · ${formatInrCurrency(Number(settleAmt || 0))}`
            : ''
        }
        confirmLabel={t('opsConfirmBtn')}
        confirmVariant="primary"
        loading={settleBulkMutation.isPending}
        onCancel={() => setSettleModalOpen(false)}
        onConfirm={() => settleBulkMutation.mutate()}
      />
    </>
  );
};
