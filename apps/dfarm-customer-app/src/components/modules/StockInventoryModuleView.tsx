import React, { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClayBadge, ClayButton, ClayCard, ClayInput, KpiCard } from '../../design-system';
import { RupeeKpiIcon } from '../../assets/vectors/DashboardIcons';
import {
  OfflineSensitiveNoticeBanner,
  OperationFeedbackBanner,
  useBusinessOnlineStatus,
} from '../BusinessOperationFeedback';
import {
  canManageFeedInventory,
  canReadCustomerDirectory,
  canSellFeed,
} from '../../features/auth/unified/permissions';
import { createOperationIdempotencyKey } from '../../features/business/queryLifecycle';
import {
  formatIndianInteger,
  formatInrCurrency,
} from '../../features/dashboard/useStaffDashboard';
import {
  parseCustomerDirectoryPayload,
  type FeedInventoryReadData,
  type FeedInventorySkuItem,
  type StaffModuleQueryGates,
  type StaffModuleSession,
} from '../../features/dashboard/useStaffModuleData';
import type { FeedFinancialOverview } from '../../features/dashboard/useRoleHomeData';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import { apiClient } from '../../services/api-client';
import { dairyBusinessService } from '../../services/dairy-business.service';
import { moduleSharedStyles as s } from './moduleStyles';

export interface StockInventoryModuleViewProps {
  session: StaffModuleSession;
  gates: StaffModuleQueryGates;
  isWide: boolean;
  feedProductsQuery: {
    data?: FeedInventoryReadData;
    isLoading: boolean;
    isError: boolean;
    refetch: () => Promise<unknown>;
  };
  feedFinancialQuery: {
    data?: FeedFinancialOverview;
    isLoading: boolean;
    isError: boolean;
    refetch: () => Promise<unknown>;
  };
  LoadingView: React.ReactNode;
  ErrorView: (onRetry: () => void) => React.ReactNode;
  ScopeRestrictedView: React.ReactNode;
}

export const StockInventoryModuleView: React.FC<StockInventoryModuleViewProps> = ({
  session,
  gates,
  isWide,
  feedProductsQuery,
  feedFinancialQuery,
  LoadingView,
  ErrorView,
  ScopeRestrictedView,
}) => {
  const { t } = useCustomerTranslation();
  const qc = useQueryClient();
  const { isOffline } = useBusinessOnlineStatus();
  const perms = session?.permissions;

  const canManageStock = canManageFeedInventory(perms);
  const canSell = canSellFeed(perms);
  const canSearchFarmers = canReadCustomerDirectory(perms);
  const scopedCenterId = gates.dataScope.isOrganizationWide
    ? session?.centerId || null
    : gates.dataScope.verifiedCenterId;

  const [selectedSku, setSelectedSku] = useState<FeedInventorySkuItem | null>(null);
  const [activityTab, setActivityTab] = useState<'MOVEMENTS' | 'SALES'>('MOVEMENTS');

  // Add stock state
  const [stockQty, setStockQty] = useState('');
  const [stockUnitCost, setStockUnitCost] = useState('');
  const [stockRef, setStockRef] = useState('');
  const [stockIdempKey, setStockIdempKey] = useState(() => createOperationIdempotencyKey('STK-IN'));

  // Feed sale state
  const [farmerSearch, setFarmerSearch] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<{
    id: string;
    fullName: string;
    farmerCode: string;
  } | null>(null);
  const [saleQty, setSaleQty] = useState('1');
  const [saleMode, setSaleMode] = useState<'CREDIT' | 'CASH' | 'ONLINE'>('CREDIT');
  const [saleRef, setSaleRef] = useState('');
  const [saleIdempKey, setSaleIdempKey] = useState(() => createOperationIdempotencyKey('FEED-SALE'));

  // New feed product state
  const [prodName, setProdName] = useState('');
  const [prodUnit, setProdUnit] = useState<'KG' | 'BAG' | 'UNIT' | 'LITER'>('BAG');
  const [prodSellPrice, setProdSellPrice] = useState('');
  const [prodCostPrice, setProdCostPrice] = useState('');

  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const feedData = feedProductsQuery.data;
  const finData = feedFinancialQuery.data;
  const skus = useMemo(() => feedData?.items || [], [feedData?.items]);
  const effectiveSku = useMemo(
    () => selectedSku || skus[0] || null,
    [selectedSku, skus]
  );

  const movementsQuery = useQuery({
    queryKey: ['phase6-feed-movements', session?.dairyId, scopedCenterId],
    enabled: Boolean(
      session?.token && gates.canQueryFeedProducts && !isOffline && activityTab === 'MOVEMENTS'
    ),
    staleTime: 30_000,
    queryFn: () => dairyBusinessService.listFeedMovements(scopedCenterId),
  });

  const salesQuery = useQuery({
    queryKey: ['phase6-feed-sales', session?.dairyId, scopedCenterId],
    enabled: Boolean(
      session?.token && gates.canQueryFeedProducts && !isOffline && activityTab === 'SALES'
    ),
    staleTime: 30_000,
    queryFn: () => dairyBusinessService.listFeedSales(scopedCenterId),
  });

  const customerSearchQuery = useQuery({
    queryKey: ['phase6-feed-customers', session?.dairyId, scopedCenterId, farmerSearch],
    enabled: Boolean(
      session?.token &&
        canSell &&
        canSearchFarmers &&
        !isOffline &&
        farmerSearch.trim().length >= 2 &&
        (gates.dataScope.isOrganizationWide || Boolean(gates.dataScope.verifiedCenterId))
    ),
    staleTime: 30_000,
    queryFn: async () => {
      const res = await apiClient.get<any>('/customers', {
        params: {
          limit: 8,
          search: farmerSearch.trim(),
          ...(!gates.dataScope.isOrganizationWide && gates.dataScope.verifiedCenterId
            ? { centerId: gates.dataScope.verifiedCenterId }
            : {}),
        },
      });
      return parseCustomerDirectoryPayload(res.data);
    },
  });

  const refreshFeed = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['staff-mod-feed-products'] }),
      qc.invalidateQueries({ queryKey: ['staff-mod-feed-financial'] }),
      qc.invalidateQueries({ queryKey: ['phase6-feed-movements'] }),
      qc.invalidateQueries({ queryKey: ['phase6-feed-sales'] }),
    ]);
  };

  const addStockMutation = useMutation({
    mutationFn: () => {
      if (!effectiveSku) throw new Error(t('opsSelectItemLabel'));
      const qty = Number(stockQty);
      const cost = Number(stockUnitCost);
      if (!Number.isFinite(qty) || qty <= 0) throw new Error(t('opsFeedQtyLabel'));
      if (!Number.isFinite(cost) || cost <= 0) throw new Error(t('opsFeedCostLabel'));
      return dairyBusinessService.addFeedStock({
        productId: effectiveSku.id,
        quantity: qty,
        unitCost: cost,
        centerId: scopedCenterId,
        referenceNumber: stockRef,
        idempotencyKey: stockIdempKey,
      });
    },
    onSuccess: async () => {
      setErrorMsg(null);
      setSuccessMsg(t('opsSuccessTitle'));
      setStockQty('');
      setStockRef('');
      setStockIdempKey(createOperationIdempotencyKey('STK-IN'));
      await refreshFeed();
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.message || err?.message || t('modShellErrorTitle'));
    },
  });

  const feedSaleMutation = useMutation({
    mutationFn: () => {
      if (!effectiveSku) throw new Error(t('opsSelectItemLabel'));
      if (!selectedCustomer) throw new Error(t('opsSelectFarmerLabel'));
      const qty = Number(saleQty);
      if (!Number.isFinite(qty) || qty <= 0) throw new Error(t('opsFeedQtyLabel'));
      return dairyBusinessService.recordFeedSale({
        customerId: selectedCustomer.id,
        productId: effectiveSku.id,
        quantity: qty,
        paymentMode: saleMode,
        paymentReference: saleRef,
        centerId: scopedCenterId,
        idempotencyKey: saleIdempKey,
      });
    },
    onSuccess: async () => {
      setErrorMsg(null);
      setSuccessMsg(t('opsSuccessTitle'));
      setSaleQty('1');
      setSaleRef('');
      setSaleIdempKey(createOperationIdempotencyKey('FEED-SALE'));
      await refreshFeed();
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.message || err?.message || t('modShellErrorTitle'));
    },
  });

  const createProductMutation = useMutation({
    mutationFn: () => {
      if (prodName.trim().length < 2) throw new Error(t('opsFeedProdNameLabel'));
      const sell = Number(prodSellPrice);
      const cost = Number(prodCostPrice || prodSellPrice);
      if (!Number.isFinite(sell) || sell <= 0) throw new Error(t('opsFeedSellPriceLabel'));
      if (!Number.isFinite(cost) || cost <= 0) throw new Error(t('opsFeedCostLabel'));
      return dairyBusinessService.createFeedProduct({
        name: prodName.trim(),
        baseUnit: prodUnit,
        sellingPrice: sell,
        defaultPurchasePrice: cost,
        centerId: scopedCenterId,
      });
    },
    onSuccess: async () => {
      setErrorMsg(null);
      setSuccessMsg(t('opsSuccessTitle'));
      setProdName('');
      setProdSellPrice('');
      setProdCostPrice('');
      await refreshFeed();
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.message || err?.message || t('modShellErrorTitle'));
    },
  });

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

      {/* SKU Inventory List */}
      <ClayCard variant="raised" style={s.sectionCard}>
        <View style={s.rowBetween}>
          <Text style={s.sectionTitle}>{t('modStockOverviewTitle')}</Text>
          <ClayBadge
            label={
              gates.dataScope.isOrganizationWide
                ? t('modShellScopeOrgWide')
                : t('modShellScopeCenterBound')
            }
            variant="sage"
          />
        </View>
        <View style={[s.kpiRow, isWide && s.kpiRowWide]}>
          <View style={s.kpiFlex}>
            <KpiCard
              label={t('modStockTotalSkusLabel')}
              value={formatIndianInteger(feedData?.totalProducts ?? 0)}
              tone="forest"
              layout={isWide ? 'row' : 'compact'}
            />
          </View>
          <View style={s.kpiFlex}>
            <KpiCard
              label={t('roleHomeInventoryKpiLowStock')}
              value={formatIndianInteger(feedData?.lowStockCount ?? 0)}
              tone="brass"
              layout={isWide ? 'row' : 'compact'}
            />
          </View>
        </View>
        <Text style={s.hintBody}>{t('modStockUnitGuardNote')}</Text>

        {feedProductsQuery.isLoading ? (
          LoadingView
        ) : feedProductsQuery.isError ? (
          ErrorView(() => feedProductsQuery.refetch())
        ) : skus.length === 0 ? (
          <Text style={s.mutedBody}>{t('modStockEmptySkus')}</Text>
        ) : (
          skus.map((sku) => {
            const isSelected = effectiveSku?.id === sku.id;
            return (
              <Pressable
                key={sku.id}
                onPress={() => {
                  setSelectedSku(sku);
                  setStockUnitCost(sku.unitPrice > 0 ? String(sku.unitPrice) : '');
                }}
                style={[s.listRow, isSelected && s.listRowSelected]}
              >
                <View style={s.listRowMain}>
                  <Text style={s.rowTitle}>{sku.name}</Text>
                  <Text style={s.rowMeta}>
                    {sku.code ? `${sku.code} · ` : ''}
                    {sku.categoryName || 'FEED'} · {formatInrCurrency(sku.unitPrice)} / {sku.baseUnit}
                  </Text>
                </View>
                <View style={s.rowRightCol}>
                  <Text style={s.rowAmount}>
                    {sku.currentStock} {sku.baseUnit}
                  </Text>
                  {sku.isLowStock ? (
                    <ClayBadge label={t('roleHomeInventoryKpiLowStock')} variant="warning" />
                  ) : (
                    <ClayBadge label={t('modStockCurrentQtyLabel')} variant="success" />
                  )}
                </View>
              </Pressable>
            );
          })
        )}
      </ClayCard>

      {/* Add Stock Inflow */}
      {canManageStock && effectiveSku ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>{t('opsFeedStockInTitle')}</Text>
          <Text style={s.mutedBody}>
            {effectiveSku.name} ({effectiveSku.baseUnit})
          </Text>
          <View style={s.fieldRow}>
            <View style={s.fieldHalf}>
              <ClayInput
                label={`${t('opsFeedQtyLabel')} (${effectiveSku.baseUnit})`}
                value={stockQty}
                onChangeText={setStockQty}
                keyboardType="decimal-pad"
                placeholder="10"
              />
            </View>
            <View style={s.fieldHalf}>
              <ClayInput
                label={t('opsFeedCostLabel')}
                value={stockUnitCost}
                onChangeText={setStockUnitCost}
                keyboardType="decimal-pad"
                placeholder="1200"
              />
            </View>
          </View>
          <ClayInput
            label={t('opsReferenceLabel')}
            value={stockRef}
            onChangeText={setStockRef}
            placeholder="GRN-001"
          />
          <ClayButton
            title={addStockMutation.isPending ? t('opsProcessingLabel') : t('opsFeedAddStockBtn')}
            onPress={() => addStockMutation.mutate()}
            variant="primary"
            size="md"
            disabled={isOffline || addStockMutation.isPending}
          />
        </ClayCard>
      ) : null}

      {/* Record Farmer Feed Sale */}
      {canSell && effectiveSku ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>{t('opsFeedSaleTitle')}</Text>
          <Text style={s.mutedBody}>
            {effectiveSku.name} · {formatInrCurrency(effectiveSku.unitPrice)} / {effectiveSku.baseUnit}
          </Text>
          {canSearchFarmers ? (
            <ClayInput
              label={t('opsSelectFarmerLabel')}
              value={farmerSearch}
              onChangeText={setFarmerSearch}
              placeholder={t('modFarmersSearchPlaceholder')}
            />
          ) : null}
          {(customerSearchQuery.data || []).map((f) => (
            <Pressable
              key={f.id}
              onPress={() => setSelectedCustomer(f)}
              style={[s.listRow, selectedCustomer?.id === f.id && s.listRowSelected]}
            >
              <View style={s.listRowMain}>
                <Text style={s.rowTitle}>{f.fullName}</Text>
                <Text style={s.rowMeta}>{f.farmerCode}</Text>
              </View>
              <ClayBadge label={f.status} variant="sage" />
            </Pressable>
          ))}
          {selectedCustomer ? (
            <View style={s.previewBox}>
              <Text style={s.previewText}>
                {selectedCustomer.fullName} ({selectedCustomer.farmerCode})
              </Text>
            </View>
          ) : null}

          <View style={s.fieldRow}>
            <View style={s.fieldHalf}>
              <ClayInput
                label={`${t('opsFeedQtyLabel')} (${effectiveSku.baseUnit})`}
                value={saleQty}
                onChangeText={setSaleQty}
                keyboardType="decimal-pad"
                placeholder="1"
              />
            </View>
            <View style={s.fieldHalf}>
              <ClayInput
                label={t('opsReferenceLabel')}
                value={saleRef}
                onChangeText={setSaleRef}
                placeholder="REF"
              />
            </View>
          </View>

          <View style={s.chipRow}>
            {(['CREDIT', 'CASH', 'ONLINE'] as const).map((m) => (
              <Pressable
                key={m}
                onPress={() => setSaleMode(m)}
                style={[s.pill, saleMode === m && s.pillActive]}
              >
                <Text style={[s.pillText, saleMode === m && s.pillTextActive]}>
                  {m === 'CREDIT'
                    ? t('opsLedAdjustCredit')
                    : m === 'CASH'
                    ? t('opsPayMethodCash')
                    : t('opsPayMethodUpi')}
                </Text>
              </Pressable>
            ))}
          </View>

          <ClayButton
            title={feedSaleMutation.isPending ? t('opsProcessingLabel') : t('opsFeedSaleBtn')}
            onPress={() => feedSaleMutation.mutate()}
            variant="secondary"
            size="md"
            disabled={isOffline || !selectedCustomer || feedSaleMutation.isPending}
          />
        </ClayCard>
      ) : null}

      {/* Create New Feed Product */}
      {canManageStock ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>{t('opsFeedNewProdTitle')}</Text>
          <ClayInput
            label={t('opsFeedProdNameLabel')}
            value={prodName}
            onChangeText={setProdName}
            placeholder="Sugras Gold 50kg"
          />
          <View style={s.chipRow}>
            {(['KG', 'BAG', 'UNIT', 'LITER'] as const).map((u) => (
              <Pressable
                key={u}
                onPress={() => setProdUnit(u)}
                style={[s.pill, prodUnit === u && s.pillActive]}
              >
                <Text style={[s.pillText, prodUnit === u && s.pillTextActive]}>{u}</Text>
              </Pressable>
            ))}
          </View>
          <View style={s.fieldRow}>
            <View style={s.fieldHalf}>
              <ClayInput
                label={t('opsFeedSellPriceLabel')}
                value={prodSellPrice}
                onChangeText={setProdSellPrice}
                keyboardType="decimal-pad"
                placeholder="1350"
              />
            </View>
            <View style={s.fieldHalf}>
              <ClayInput
                label={t('opsFeedCostLabel')}
                value={prodCostPrice}
                onChangeText={setProdCostPrice}
                keyboardType="decimal-pad"
                placeholder="1220"
              />
            </View>
          </View>
          <ClayButton
            title={createProductMutation.isPending ? t('opsProcessingLabel') : t('opsFeedCreateProdBtn')}
            onPress={() => createProductMutation.mutate()}
            variant="outline"
            size="md"
            disabled={isOffline || createProductMutation.isPending}
          />
        </ClayCard>
      ) : null}

      {/* Recent Feed Movements & Sales */}
      {gates.canQueryFeedProducts ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>{t('opsFeedMovementsTitle')}</Text>
          <View style={s.chipRow}>
            <Pressable
              onPress={() => setActivityTab('MOVEMENTS')}
              style={[s.pill, activityTab === 'MOVEMENTS' && s.pillActive]}
            >
              <Text style={[s.pillText, activityTab === 'MOVEMENTS' && s.pillTextActive]}>
                {t('opsFeedMovementsTitle')}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setActivityTab('SALES')}
              style={[s.pill, activityTab === 'SALES' && s.pillActive]}
            >
              <Text style={[s.pillText, activityTab === 'SALES' && s.pillTextActive]}>
                {t('opsFeedSaleTitle')}
              </Text>
            </Pressable>
          </View>

          {activityTab === 'MOVEMENTS'
            ? (movementsQuery.data || []).map((mv) => (
                <View key={mv.id} style={s.listRow}>
                  <View style={s.listRowMain}>
                    <Text style={s.rowTitle}>{mv.productName}</Text>
                    <Text style={s.rowMeta}>{mv.movementType}</Text>
                  </View>
                  <Text style={s.rowAmount}>
                    {mv.quantity} {mv.baseUnit}
                  </Text>
                </View>
              ))
            : (salesQuery.data || []).map((fs) => (
                <View key={fs.id} style={s.listRow}>
                  <View style={s.listRowMain}>
                    <Text style={s.rowTitle}>
                      {fs.customerName} · {fs.productName}
                    </Text>
                    <Text style={s.rowMeta}>
                      {fs.invoiceNumber} · {fs.paymentMode}
                    </Text>
                  </View>
                  <View style={s.rowRightCol}>
                    <Text style={s.rowAmount}>{formatInrCurrency(fs.totalAmount)}</Text>
                    <Text style={s.rowMeta}>
                      {fs.quantity} {fs.baseUnit}
                    </Text>
                  </View>
                </View>
              ))}
        </ClayCard>
      ) : null}

      {/* Org-Wide Feed Valuation Card */}
      {!gates.dataScope.isOrganizationWide ? (
        ScopeRestrictedView
      ) : gates.canQueryFeedFinancialSummary ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>{t('roleHomeInventoryKpiValue')}</Text>
          {feedFinancialQuery.isLoading ? (
            LoadingView
          ) : (
            <View style={[s.kpiRow, isWide && s.kpiRowWide]}>
              <View style={s.kpiFlex}>
                <KpiCard
                  label={t('roleHomeInventoryKpiValue')}
                  value={formatInrCurrency(finData?.totalInventoryValueAtCost ?? 0)}
                  tone="forest"
                  layout={isWide ? 'row' : 'compact'}
                  icon={<RupeeKpiIcon size={22} />}
                />
              </View>
              <View style={s.kpiFlex}>
                <KpiCard
                  label={t('roleHomeInventorySupplierPayable')}
                  value={formatInrCurrency(finData?.supplierPayableOutstanding ?? 0)}
                  subtitle={`${t('roleHomeInventoryCustomerDue')}: ${formatInrCurrency(
                    finData?.customerFeedOutstandingNet ?? 0
                  )}`}
                  tone="brass"
                  layout={isWide ? 'row' : 'compact'}
                  icon={<RupeeKpiIcon size={22} />}
                />
              </View>
            </View>
          )}
        </ClayCard>
      ) : null}
    </>
  );
};
