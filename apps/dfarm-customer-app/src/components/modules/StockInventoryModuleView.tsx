import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ClayBadge,
  ClayButton,
  ClayCard,
  ClayInput,
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
  KpiCard,
} from '../../design-system';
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
import {
  dairyBusinessService,
  type FeedSaleItem,
} from '../../services/dairy-business.service';
import { moduleSharedStyles as s } from './moduleStyles';

type FeedModuleTab =
  | 'SALE'
  | 'STOCK_IN'
  | 'PRODUCTS'
  | 'PURCHASES'
  | 'SUPPLIERS'
  | 'REPAYMENTS'
  | 'CASH_LEDGER'
  | 'RETURNS';

const FEED_UNITS = ['BAG', 'KG', 'PIECE', 'LITRE'] as const;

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

  // Ordered per requirement: Record Farmer Feed Sale FIRST, then Add Feed Stock Inflow, then Create Feed Product,
  // followed by full Dairy Admin parity tabs.
  const [activeTab, setActiveTab] = useState<FeedModuleTab>('SALE');
  const [selectedSku, setSelectedSku] = useState<FeedInventorySkuItem | null>(null);

  // 1. Feed sale state
  const [farmerSearch, setFarmerSearch] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<{
    id: string;
    fullName: string;
    farmerCode: string;
  } | null>(null);
  const [saleQty, setSaleQty] = useState('1');
  const [saleMode, setSaleMode] = useState<'LEDGER_DEBIT' | 'CASH' | 'ONLINE'>('LEDGER_DEBIT');
  const [saleRef, setSaleRef] = useState('');
  const [saleIdempKey, setSaleIdempKey] = useState(() => createOperationIdempotencyKey('FEED-SALE'));

  // 2. Add stock inflow state
  const [stockQty, setStockQty] = useState('');
  const [stockUnitCost, setStockUnitCost] = useState('');
  const [stockSupplierId, setStockSupplierId] = useState('');
  const [stockRef, setStockRef] = useState('');
  const [stockIdempKey, setStockIdempKey] = useState(() => createOperationIdempotencyKey('STK-IN'));

  // 3. New feed product state
  const [prodName, setProdName] = useState('');
  const [prodCode, setProdCode] = useState('');
  const [prodUnit, setProdUnit] = useState<(typeof FEED_UNITS)[number]>('BAG');
  const [prodSellPrice, setProdSellPrice] = useState('');
  const [prodCostPrice, setProdCostPrice] = useState('');
  const [prodMinStock, setProdMinStock] = useState('10');
  const [prodInitialStock, setProdInitialStock] = useState('0');

  // 4. Purchase invoice state
  const [purSupplierId, setPurSupplierId] = useState('');
  const [purInvoiceNo, setPurInvoiceNo] = useState('');
  const [purQty, setPurQty] = useState('10');
  const [purUnitCost, setPurUnitCost] = useState('');
  const [purTaxPct, setPurTaxPct] = useState('0');
  const [purDiscount, setPurDiscount] = useState('0');
  const [purPaidAmt, setPurPaidAmt] = useState('0');
  const [purPayMode, setPurPayMode] = useState<'CASH' | 'ONLINE' | 'BANK'>('CASH');

  // 5. Supplier & payment state
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supCode, setSupCode] = useState('');
  const [supGst, setSupGst] = useState('');
  const [paySupplierId, setPaySupplierId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState<'CASH' | 'ONLINE' | 'BANK'>('CASH');
  const [payRef, setPayRef] = useState('');

  // 6. Customer repayment state
  const [repCustId, setRepCustId] = useState('');
  const [repAmount, setRepAmount] = useState('');
  const [repChannel, setRepChannel] = useState<'CASH' | 'ONLINE' | 'BANK'>('CASH');
  const [repRef, setRepRef] = useState('');

  // 7. Cash/Bank ledger entry state
  const [cashEntryType, setCashEntryType] = useState<'OPENING_FLOAT' | 'EXPENSE' | 'BANK_DEPOSIT'>('OPENING_FLOAT');
  const [cashEntryChannel, setCashEntryChannel] = useState<'CASH' | 'ONLINE' | 'BANK'>('CASH');
  const [cashEntryAmt, setCashEntryAmt] = useState('');
  const [cashEntryDesc, setCashEntryDesc] = useState('');

  // 8. Return state
  const [selectedSaleForReturn, setSelectedSaleForReturn] = useState<FeedSaleItem | null>(null);
  const [retQty, setRetQty] = useState('1');
  const [retCondition, setRetCondition] = useState<'SALEABLE' | 'DAMAGED'>('SALEABLE');
  const [retRefundMode, setRetRefundMode] = useState<'LEDGER_CREDIT' | 'CASH_REFUND' | 'ONLINE_REFUND'>('LEDGER_CREDIT');
  const [retReason, setRetReason] = useState('Customer feed return');

  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const feedData = feedProductsQuery.data;
  const finData = feedFinancialQuery.data;
  const skus = useMemo(() => feedData?.items || [], [feedData?.items]);
  const effectiveSku = useMemo(
    () => selectedSku || skus[0] || null,
    [selectedSku, skus]
  );

  // Lazy queries per active tab
  const salesQuery = useQuery({
    queryKey: ['phase6-feed-sales', session?.dairyId, scopedCenterId],
    enabled: Boolean(
      session?.token &&
        gates.canQueryFeedProducts &&
        !isOffline &&
        (activeTab === 'SALE' || activeTab === 'RETURNS')
    ),
    staleTime: 30_000,
    queryFn: () => dairyBusinessService.listFeedSales(scopedCenterId),
  });

  const movementsQuery = useQuery({
    queryKey: ['phase6-feed-movements', session?.dairyId, scopedCenterId],
    enabled: Boolean(
      session?.token && gates.canQueryFeedProducts && !isOffline && activeTab === 'STOCK_IN'
    ),
    staleTime: 30_000,
    queryFn: () => dairyBusinessService.listFeedMovements(scopedCenterId),
  });

  const suppliersQuery = useQuery({
    queryKey: ['phase6-feed-suppliers', session?.dairyId],
    enabled: Boolean(
      session?.token &&
        gates.canQueryFeedProducts &&
        !isOffline &&
        (activeTab === 'SUPPLIERS' || activeTab === 'PURCHASES' || activeTab === 'STOCK_IN')
    ),
    staleTime: 30_000,
    queryFn: () => dairyBusinessService.listFeedSuppliers(),
  });

  const purchasesQuery = useQuery({
    queryKey: ['phase6-feed-purchases', session?.dairyId, scopedCenterId],
    enabled: Boolean(
      session?.token && gates.canQueryFeedProducts && !isOffline && activeTab === 'PURCHASES'
    ),
    staleTime: 30_000,
    queryFn: () => dairyBusinessService.listFeedPurchases(scopedCenterId),
  });

  const outstandingQuery = useQuery({
    queryKey: ['phase6-feed-outstanding', session?.dairyId],
    enabled: Boolean(
      session?.token && gates.canQueryFeedProducts && !isOffline && activeTab === 'REPAYMENTS'
    ),
    staleTime: 30_000,
    queryFn: () => dairyBusinessService.listFeedCustomerOutstanding(),
  });

  const cashLedgerQuery = useQuery({
    queryKey: ['phase6-feed-cash-ledger', session?.dairyId, scopedCenterId],
    enabled: Boolean(
      session?.token && gates.canQueryFeedProducts && !isOffline && activeTab === 'CASH_LEDGER'
    ),
    staleTime: 30_000,
    queryFn: () => dairyBusinessService.getFeedCashLedger(scopedCenterId),
  });

  const returnsQuery = useQuery({
    queryKey: ['phase6-feed-returns', session?.dairyId],
    enabled: Boolean(
      session?.token && gates.canQueryFeedProducts && !isOffline && activeTab === 'RETURNS'
    ),
    staleTime: 30_000,
    queryFn: () => dairyBusinessService.listFeedReturns(),
  });

  const customerSearchQuery = useQuery({
    queryKey: ['phase6-feed-customers', session?.dairyId, scopedCenterId, farmerSearch],
    enabled: Boolean(
      session?.token &&
        canSell &&
        canSearchFarmers &&
        !isOffline &&
        activeTab === 'SALE' &&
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
      qc.invalidateQueries({ queryKey: ['phase6-feed-suppliers'] }),
      qc.invalidateQueries({ queryKey: ['phase6-feed-purchases'] }),
      qc.invalidateQueries({ queryKey: ['phase6-feed-outstanding'] }),
      qc.invalidateQueries({ queryKey: ['phase6-feed-cash-ledger'] }),
      qc.invalidateQueries({ queryKey: ['phase6-feed-returns'] }),
    ]);
  };

  const handleErr = (err: any) => {
    setSuccessMsg(null);
    setErrorMsg(
      err?.response?.data?.error ||
        err?.response?.data?.message ||
        err?.message ||
        t('modShellErrorTitle')
    );
  };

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
    onError: handleErr,
  });

  const addStockMutation = useMutation({
    mutationFn: () => {
      if (!effectiveSku) throw new Error(t('opsSelectItemLabel'));
      const qty = Number(stockQty);
      const cost = Number(stockUnitCost || effectiveSku.unitPrice);
      if (!Number.isFinite(qty) || qty <= 0) throw new Error(t('opsFeedQtyLabel'));
      if (!Number.isFinite(cost) || cost <= 0) throw new Error(t('opsFeedCostLabel'));
      return dairyBusinessService.addFeedStock({
        productId: effectiveSku.id,
        quantity: qty,
        unitCost: cost,
        supplierId: stockSupplierId || undefined,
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
    onError: handleErr,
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
        code: prodCode.trim() || undefined,
        baseUnit: prodUnit,
        sellingPrice: sell,
        defaultPurchasePrice: cost,
        minimumStockLevel: Number(prodMinStock) || 10,
        initialStock: Number(prodInitialStock) || 0,
        centerId: scopedCenterId,
      });
    },
    onSuccess: async () => {
      setErrorMsg(null);
      setSuccessMsg(t('opsSuccessTitle'));
      setProdName('');
      setProdCode('');
      setProdSellPrice('');
      setProdCostPrice('');
      setProdInitialStock('0');
      await refreshFeed();
    },
    onError: handleErr,
  });

  const createPurchaseMutation = useMutation({
    mutationFn: () => {
      if (!purSupplierId) throw new Error('Select a supplier.');
      if (!effectiveSku) throw new Error(t('opsSelectItemLabel'));
      if (!purInvoiceNo.trim()) throw new Error('Enter supplier invoice number.');
      const qty = Number(purQty);
      const unitCost = Number(purUnitCost || effectiveSku.unitPrice);
      if (!Number.isFinite(qty) || qty <= 0) throw new Error(t('opsFeedQtyLabel'));
      if (!Number.isFinite(unitCost) || unitCost <= 0) throw new Error(t('opsFeedCostLabel'));
      return dairyBusinessService.createFeedPurchase({
        supplierId: purSupplierId,
        centerId: scopedCenterId,
        supplierInvoiceNumber: purInvoiceNo.trim(),
        purchaseDate: new Date().toISOString().slice(0, 10),
        discountAmount: Number(purDiscount) || 0,
        paidAmount: Number(purPaidAmt) || 0,
        paymentMode: purPayMode,
        items: [
          {
            productId: effectiveSku.id,
            quantity: qty,
            unitCost,
            taxRatePercent: Number(purTaxPct) || 0,
          },
        ],
      });
    },
    onSuccess: async () => {
      setErrorMsg(null);
      setSuccessMsg('Purchase invoice recorded and stock updated.');
      setPurInvoiceNo('');
      setPurPaidAmt('0');
      setPurDiscount('0');
      await refreshFeed();
    },
    onError: handleErr,
  });

  const createSupplierMutation = useMutation({
    mutationFn: () => {
      if (supName.trim().length < 2) throw new Error('Enter supplier name.');
      if (supPhone.trim().length < 8) throw new Error('Enter valid supplier phone.');
      return dairyBusinessService.createFeedSupplier({
        name: supName.trim(),
        phoneNumber: supPhone.trim(),
        supplierCode: supCode.trim() || undefined,
        gstNumber: supGst.trim() || undefined,
      });
    },
    onSuccess: async () => {
      setErrorMsg(null);
      setSuccessMsg('Supplier added.');
      setSupName('');
      setSupPhone('');
      setSupCode('');
      setSupGst('');
      await refreshFeed();
    },
    onError: handleErr,
  });

  const supplierPayMutation = useMutation({
    mutationFn: () => {
      if (!paySupplierId) throw new Error('Select a supplier.');
      const amt = Number(payAmount);
      if (!Number.isFinite(amt) || amt <= 0) throw new Error('Enter positive payment amount.');
      return dairyBusinessService.recordFeedSupplierPayment({
        supplierId: paySupplierId,
        amount: amt,
        paymentMode: payMode,
        paymentReference: payRef,
      });
    },
    onSuccess: async () => {
      setErrorMsg(null);
      setSuccessMsg('Supplier payment recorded.');
      setPayAmount('');
      setPayRef('');
      await refreshFeed();
    },
    onError: handleErr,
  });

  const repaymentMutation = useMutation({
    mutationFn: () => {
      if (!repCustId) throw new Error('Select a farmer with dues.');
      const amt = Number(repAmount);
      if (!Number.isFinite(amt) || amt <= 0) throw new Error('Enter positive repayment amount.');
      return dairyBusinessService.recordFeedRepayment({
        customerId: repCustId,
        amount: amt,
        paymentChannel: repChannel,
        paymentReference: repRef,
      });
    },
    onSuccess: async () => {
      setErrorMsg(null);
      setSuccessMsg('Customer feed repayment recorded.');
      setRepAmount('');
      setRepRef('');
      await refreshFeed();
    },
    onError: handleErr,
  });

  const cashEntryMutation = useMutation({
    mutationFn: () => {
      const amt = Number(cashEntryAmt);
      if (!Number.isFinite(amt) || amt <= 0) throw new Error('Enter positive amount.');
      if (cashEntryDesc.trim().length < 3) throw new Error('Enter description.');
      return dairyBusinessService.recordFeedCashEntry({
        entryType: cashEntryType,
        paymentChannel: cashEntryChannel,
        amount: amt,
        description: cashEntryDesc.trim(),
      });
    },
    onSuccess: async () => {
      setErrorMsg(null);
      setSuccessMsg('Cash/Bank ledger entry posted.');
      setCashEntryAmt('');
      setCashEntryDesc('');
      await refreshFeed();
    },
    onError: handleErr,
  });

  const returnMutation = useMutation({
    mutationFn: () => {
      if (!selectedSaleForReturn) throw new Error('Select a feed sale to return.');
      const qty = Number(retQty);
      if (!Number.isFinite(qty) || qty <= 0) throw new Error('Enter valid return quantity.');
      return dairyBusinessService.processFeedReturn({
        saleId: selectedSaleForReturn.id,
        returnQuantity: qty,
        stockCondition: retCondition,
        refundMode: retRefundMode,
        reason: retReason.trim() || 'Customer feed return',
      });
    },
    onSuccess: async () => {
      setErrorMsg(null);
      setSuccessMsg('Feed return processed.');
      setSelectedSaleForReturn(null);
      setRetQty('1');
      await refreshFeed();
    },
    onError: handleErr,
  });

  const tabs: Array<{ id: FeedModuleTab; label: string }> = [
    { id: 'SALE', label: 'Record Farmer Feed Sale' },
    { id: 'STOCK_IN', label: 'Add Feed Stock Inflow' },
    { id: 'PRODUCTS', label: 'Create Feed Product' },
    { id: 'PURCHASES', label: 'Purchases' },
    { id: 'SUPPLIERS', label: 'Suppliers' },
    { id: 'REPAYMENTS', label: 'Customer Dues' },
    { id: 'CASH_LEDGER', label: 'Cash & Bank' },
    { id: 'RETURNS', label: 'Returns' },
  ];

  const renderProductPicker = () => (
    <View style={{ gap: 6 }}>
      <Text style={s.rowMeta}>Select Feed Product</Text>
      {skus.length === 0 ? (
        <Text style={s.mutedBody}>{t('modStockEmptySkus')}</Text>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {skus.map((sku) => {
            const active = effectiveSku?.id === sku.id;
            return (
              <Pressable
                key={sku.id}
                onPress={() => {
                  setSelectedSku(sku);
                  setStockUnitCost(sku.unitPrice > 0 ? String(sku.unitPrice) : '');
                  setPurUnitCost(sku.unitPrice > 0 ? String(sku.unitPrice) : '');
                }}
                style={[s.pill, active && s.pillActive]}
              >
                <Text style={[s.pillText, active && s.pillTextActive]}>
                  {sku.name} ({sku.currentStock} {sku.baseUnit})
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
  );

  const saleEstTotal = effectiveSku
    ? Math.max(0, Number(saleQty) || 0) * (effectiveSku.unitPrice || 0)
    : 0;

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

      {/* Compact Stock KPI Overview */}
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
      </ClayCard>

      {/* 3-Column Grid Action Buttons — Record Farmer Feed Sale FIRST */}
      <ClayCard variant="raised" style={s.sectionCard}>
        <View style={localStyles.tabGrid} accessibilityRole="tablist">
          {Array.from({ length: Math.ceil(tabs.length / 3) }, (_, rowIdx) => {
            const rowTabs = tabs.slice(rowIdx * 3, rowIdx * 3 + 3);
            const emptyCount = 3 - rowTabs.length;
            return (
              <View key={`row-${rowIdx}`} style={localStyles.tabRow}>
                {rowTabs.map((tab) => {
                  const active = activeTab === tab.id;
                  return (
                    <Pressable
                      key={tab.id}
                      onPress={() => setActiveTab(tab.id)}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: active }}
                      style={({ pressed }) => [
                        localStyles.tabBtn,
                        active && localStyles.tabBtnActive,
                        pressed && localStyles.tabBtnPressed,
                      ]}
                    >
                      <Text
                        style={[
                          localStyles.tabBtnText,
                          active && localStyles.tabBtnTextActive,
                        ]}
                        numberOfLines={3}
                      >
                        {tab.label}
                      </Text>
                    </Pressable>
                  );
                })}
                {Array.from({ length: emptyCount }, (_, spacerIdx) => (
                  <View key={`spacer-${rowIdx}-${spacerIdx}`} style={localStyles.tabSpacer} />
                ))}
              </View>
            );
          })}
        </View>
      </ClayCard>

      {/* TAB 1: Record Farmer Feed Sale (FIRST) */}
      {activeTab === 'SALE' ? (
        <>
          <ClayCard variant="raised" style={s.sectionCard}>
            <Text style={s.sectionTitle}>{t('opsFeedSaleTitle')}</Text>
            {!canSell ? (
              <Text style={s.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
            ) : (
              <>
                {renderProductPicker()}
                {effectiveSku ? (
                  <Text style={s.mutedBody}>
                    {effectiveSku.name} · {formatInrCurrency(effectiveSku.unitPrice)} / {effectiveSku.baseUnit} · Stock: {effectiveSku.currentStock} {effectiveSku.baseUnit}
                  </Text>
                ) : null}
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
                    onPress={() => {
                      setSelectedCustomer(f);
                      setFarmerSearch('');
                    }}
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
                      label={`${t('opsFeedQtyLabel')}${effectiveSku ? ` (${effectiveSku.baseUnit})` : ''}`}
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
                  {(['LEDGER_DEBIT', 'CASH', 'ONLINE'] as const).map((m) => (
                    <Pressable
                      key={m}
                      onPress={() => setSaleMode(m)}
                      style={[s.pill, saleMode === m && s.pillActive]}
                    >
                      <Text style={[s.pillText, saleMode === m && s.pillTextActive]}>
                        {m === 'LEDGER_DEBIT'
                          ? t('opsLedAdjustCredit')
                          : m === 'CASH'
                          ? t('opsPayMethodCash')
                          : t('opsPayMethodUpi')}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                {effectiveSku && saleEstTotal > 0 ? (
                  <View style={s.previewBox}>
                    <Text style={s.previewText}>
                      Estimated Total: {formatInrCurrency(saleEstTotal)}
                    </Text>
                  </View>
                ) : null}

                <ClayButton
                  title={feedSaleMutation.isPending ? t('opsProcessingLabel') : t('opsFeedSaleBtn')}
                  onPress={() => feedSaleMutation.mutate()}
                  variant="primary"
                  size="md"
                  disabled={isOffline || !selectedCustomer || !effectiveSku || feedSaleMutation.isPending}
                />
              </>
            )}
          </ClayCard>

          <ClayCard variant="raised" style={s.sectionCard}>
            <Text style={s.sectionTitle}>Recent Customer Feed Sales</Text>
            {salesQuery.isLoading ? (
              LoadingView
            ) : (salesQuery.data || []).length === 0 ? (
              <Text style={s.mutedBody}>No customer feed sales recorded yet.</Text>
            ) : (
              (salesQuery.data || []).map((fs) => (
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
              ))
            )}
          </ClayCard>
        </>
      ) : null}

      {/* TAB 2: Add Feed Stock Inflow */}
      {activeTab === 'STOCK_IN' ? (
        <>
          <ClayCard variant="raised" style={s.sectionCard}>
            <Text style={s.sectionTitle}>{t('opsFeedStockInTitle')}</Text>
            {!canManageStock ? (
              <Text style={s.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
            ) : (
              <>
                {renderProductPicker()}
                {(suppliersQuery.data || []).length > 0 ? (
                  <View style={{ gap: 6 }}>
                    <Text style={s.rowMeta}>Supplier (Optional)</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                      {(suppliersQuery.data || []).map((sup) => (
                        <Pressable
                          key={sup.id}
                          onPress={() => setStockSupplierId(stockSupplierId === sup.id ? '' : sup.id)}
                          style={[s.pill, stockSupplierId === sup.id && s.pillActive]}
                        >
                          <Text style={[s.pillText, stockSupplierId === sup.id && s.pillTextActive]}>
                            {sup.name}
                          </Text>
                        </Pressable>
                      ))}
                    </ScrollView>
                  </View>
                ) : null}
                <View style={s.fieldRow}>
                  <View style={s.fieldHalf}>
                    <ClayInput
                      label={`${t('opsFeedQtyLabel')}${effectiveSku ? ` (${effectiveSku.baseUnit})` : ''}`}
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
                  disabled={isOffline || !effectiveSku || addStockMutation.isPending}
                />
              </>
            )}
          </ClayCard>

          <ClayCard variant="raised" style={s.sectionCard}>
            <Text style={s.sectionTitle}>{t('opsFeedMovementsTitle')}</Text>
            {movementsQuery.isLoading ? (
              LoadingView
            ) : (movementsQuery.data || []).length === 0 ? (
              <Text style={s.mutedBody}>No inventory movements recorded yet.</Text>
            ) : (
              (movementsQuery.data || []).map((mv) => (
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
            )}
          </ClayCard>
        </>
      ) : null}

      {/* TAB 3: Create Feed Product & Inventory List */}
      {activeTab === 'PRODUCTS' ? (
        <>
          {canManageStock ? (
            <ClayCard variant="raised" style={s.sectionCard}>
              <Text style={s.sectionTitle}>{t('opsFeedNewProdTitle')}</Text>
              <View style={s.fieldRow}>
                <View style={s.fieldHalf}>
                  <ClayInput
                    label={t('opsFeedProdNameLabel')}
                    value={prodName}
                    onChangeText={setProdName}
                    placeholder="Sugras Gold 50kg"
                  />
                </View>
                <View style={s.fieldHalf}>
                  <ClayInput
                    label="Code (Optional)"
                    value={prodCode}
                    onChangeText={setProdCode}
                    placeholder="SG-50"
                  />
                </View>
              </View>
              <View style={s.chipRow}>
                {FEED_UNITS.map((u) => (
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
              <View style={s.fieldRow}>
                <View style={s.fieldHalf}>
                  <ClayInput
                    label="Min Stock Alert"
                    value={prodMinStock}
                    onChangeText={setProdMinStock}
                    keyboardType="decimal-pad"
                    placeholder="10"
                  />
                </View>
                <View style={s.fieldHalf}>
                  <ClayInput
                    label="Opening Stock"
                    value={prodInitialStock}
                    onChangeText={setProdInitialStock}
                    keyboardType="decimal-pad"
                    placeholder="0"
                  />
                </View>
              </View>
              <ClayButton
                title={createProductMutation.isPending ? t('opsProcessingLabel') : t('opsFeedCreateProdBtn')}
                onPress={() => createProductMutation.mutate()}
                variant="primary"
                size="md"
                disabled={isOffline || createProductMutation.isPending}
              />
            </ClayCard>
          ) : null}

          <ClayCard variant="raised" style={s.sectionCard}>
            <Text style={s.sectionTitle}>Feed Products &amp; Stock</Text>
            <Text style={s.hintBody}>{t('modStockUnitGuardNote')}</Text>
            {feedProductsQuery.isLoading ? (
              LoadingView
            ) : feedProductsQuery.isError ? (
              ErrorView(() => feedProductsQuery.refetch())
            ) : skus.length === 0 ? (
              <Text style={s.mutedBody}>{t('modStockEmptySkus')}</Text>
            ) : (
              skus.map((sku) => (
                <View key={sku.id} style={s.listRow}>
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
                </View>
              ))
            )}
          </ClayCard>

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
      ) : null}

      {/* TAB 4: Purchases & Invoices */}
      {activeTab === 'PURCHASES' ? (
        <>
          {canManageStock ? (
            <ClayCard variant="raised" style={s.sectionCard}>
              <Text style={s.sectionTitle}>Record Supplier Purchase Invoice</Text>
              {renderProductPicker()}
              <Text style={s.rowMeta}>Select Supplier</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {(suppliersQuery.data || []).map((sup) => (
                  <Pressable
                    key={sup.id}
                    onPress={() => setPurSupplierId(sup.id)}
                    style={[s.pill, purSupplierId === sup.id && s.pillActive]}
                  >
                    <Text style={[s.pillText, purSupplierId === sup.id && s.pillTextActive]}>
                      {sup.name}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
              <ClayInput label="Supplier Invoice #" value={purInvoiceNo} onChangeText={setPurInvoiceNo} placeholder="INV-101" />
              <View style={s.fieldRow}>
                <View style={s.fieldHalf}>
                  <ClayInput label="Qty" value={purQty} onChangeText={setPurQty} keyboardType="decimal-pad" />
                </View>
                <View style={s.fieldHalf}>
                  <ClayInput label="Unit Cost (₹)" value={purUnitCost} onChangeText={setPurUnitCost} keyboardType="decimal-pad" />
                </View>
              </View>
              <View style={s.fieldRow}>
                <View style={s.fieldHalf}>
                  <ClayInput label="Tax %" value={purTaxPct} onChangeText={setPurTaxPct} keyboardType="decimal-pad" />
                </View>
                <View style={s.fieldHalf}>
                  <ClayInput label="Discount (₹)" value={purDiscount} onChangeText={setPurDiscount} keyboardType="decimal-pad" />
                </View>
                <View style={s.fieldHalf}>
                  <ClayInput label="Paid Now (₹)" value={purPaidAmt} onChangeText={setPurPaidAmt} keyboardType="decimal-pad" />
                </View>
              </View>
              <View style={s.chipRow}>
                {(['CASH', 'ONLINE', 'BANK'] as const).map((m) => (
                  <Pressable key={m} onPress={() => setPurPayMode(m)} style={[s.pill, purPayMode === m && s.pillActive]}>
                    <Text style={[s.pillText, purPayMode === m && s.pillTextActive]}>{m}</Text>
                  </Pressable>
                ))}
              </View>
              <ClayButton
                title={createPurchaseMutation.isPending ? t('opsProcessingLabel') : 'Save Purchase & Receive Stock'}
                variant="primary"
                size="md"
                disabled={isOffline || createPurchaseMutation.isPending}
                onPress={() => createPurchaseMutation.mutate()}
              />
            </ClayCard>
          ) : null}

          <ClayCard variant="raised" style={s.sectionCard}>
            <Text style={s.sectionTitle}>Purchase Invoices</Text>
            {purchasesQuery.isLoading ? (
              LoadingView
            ) : (purchasesQuery.data || []).length === 0 ? (
              <Text style={s.mutedBody}>No purchase invoices recorded yet.</Text>
            ) : (
              (purchasesQuery.data || []).map((p) => (
                <View key={p.id} style={s.listRow}>
                  <View style={s.listRowMain}>
                    <Text style={s.rowTitle}>{p.supplierInvoiceNumber} · {p.supplierName}</Text>
                    <Text style={s.rowMeta}>{p.purchaseDate} · {p.itemsSummary || 'Feed Stock'}</Text>
                  </View>
                  <View style={s.rowRightCol}>
                    <Text style={s.rowAmount}>{formatInrCurrency(p.totalAmount)}</Text>
                    <ClayBadge label={p.paymentStatus} variant={p.paymentStatus === 'PAID' ? 'success' : 'warning'} />
                  </View>
                </View>
              ))
            )}
          </ClayCard>
        </>
      ) : null}

      {/* TAB 5: Suppliers & Payables */}
      {activeTab === 'SUPPLIERS' ? (
        <>
          {canManageStock ? (
            <ClayCard variant="raised" style={s.sectionCard}>
              <Text style={s.sectionTitle}>Add Feed Supplier</Text>
              <View style={s.fieldRow}>
                <View style={s.fieldHalf}>
                  <ClayInput label="Supplier Name" value={supName} onChangeText={setSupName} placeholder="Amul Agro Feeds" />
                </View>
                <View style={s.fieldHalf}>
                  <ClayInput label="Phone" value={supPhone} onChangeText={setSupPhone} keyboardType="phone-pad" />
                </View>
              </View>
              <View style={s.fieldRow}>
                <View style={s.fieldHalf}>
                  <ClayInput label="Code (Optional)" value={supCode} onChangeText={setSupCode} />
                </View>
                <View style={s.fieldHalf}>
                  <ClayInput label="GST (Optional)" value={supGst} onChangeText={setSupGst} />
                </View>
              </View>
              <ClayButton
                title={createSupplierMutation.isPending ? t('opsProcessingLabel') : 'Create Supplier'}
                variant="primary"
                size="md"
                disabled={isOffline || createSupplierMutation.isPending}
                onPress={() => createSupplierMutation.mutate()}
              />
            </ClayCard>
          ) : null}

          <ClayCard variant="raised" style={s.sectionCard}>
            <Text style={s.sectionTitle}>Suppliers &amp; Payables</Text>
            {suppliersQuery.isLoading ? (
              LoadingView
            ) : (suppliersQuery.data || []).length === 0 ? (
              <Text style={s.mutedBody}>No suppliers added yet.</Text>
            ) : (
              (suppliersQuery.data || []).map((sup) => (
                <Pressable
                  key={sup.id}
                  onPress={() => {
                    setPaySupplierId(sup.id);
                    if (sup.payableBalance > 0) setPayAmount(String(sup.payableBalance));
                  }}
                  style={[s.listRow, paySupplierId === sup.id && s.listRowSelected]}
                >
                  <View style={s.listRowMain}>
                    <Text style={s.rowTitle}>{sup.name}</Text>
                    <Text style={s.rowMeta}>{sup.supplierCode} · {sup.phoneNumber}</Text>
                  </View>
                  <Text style={s.rowAmount}>{formatInrCurrency(sup.payableBalance)}</Text>
                </Pressable>
              ))
            )}

            {canManageStock && paySupplierId ? (
              <View style={s.previewBox}>
                <Text style={s.subTitle}>Record Supplier Payment</Text>
                <View style={s.fieldRow}>
                  <View style={s.fieldHalf}>
                    <ClayInput label="Amount (₹)" value={payAmount} onChangeText={setPayAmount} keyboardType="decimal-pad" />
                  </View>
                  <View style={s.fieldHalf}>
                    <ClayInput label="Reference" value={payRef} onChangeText={setPayRef} />
                  </View>
                </View>
                <View style={s.chipRow}>
                  {(['CASH', 'ONLINE', 'BANK'] as const).map((m) => (
                    <Pressable key={m} onPress={() => setPayMode(m)} style={[s.pill, payMode === m && s.pillActive]}>
                      <Text style={[s.pillText, payMode === m && s.pillTextActive]}>{m}</Text>
                    </Pressable>
                  ))}
                </View>
                <ClayButton
                  title={supplierPayMutation.isPending ? t('opsProcessingLabel') : 'Post Supplier Payment'}
                  variant="secondary"
                  size="sm"
                  disabled={isOffline || supplierPayMutation.isPending}
                  onPress={() => supplierPayMutation.mutate()}
                />
              </View>
            ) : null}
          </ClayCard>
        </>
      ) : null}

      {/* TAB 6: Customer Dues & Repayments */}
      {activeTab === 'REPAYMENTS' ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>Customer Feed Dues &amp; Repayments</Text>
          {outstandingQuery.isLoading ? (
            LoadingView
          ) : (outstandingQuery.data || []).length === 0 ? (
            <Text style={s.mutedBody}>No pending customer feed dues.</Text>
          ) : (
            (outstandingQuery.data || []).map((row) => (
              <Pressable
                key={row.customerId}
                onPress={() => {
                  setRepCustId(row.customerId);
                  setRepAmount(String(row.outstandingBalance || ''));
                }}
                style={[s.listRow, repCustId === row.customerId && s.listRowSelected]}
              >
                <View style={s.listRowMain}>
                  <Text style={s.rowTitle}>{row.customerName} ({row.farmerCode})</Text>
                  <Text style={s.rowMeta}>
                    Sales: {formatInrCurrency(row.totalSales)} · Repaid: {formatInrCurrency(row.totalRepaid)}
                  </Text>
                </View>
                <Text style={s.rowAmount}>{formatInrCurrency(row.outstandingBalance)}</Text>
              </Pressable>
            ))
          )}
          {canSell && repCustId ? (
            <View style={s.previewBox}>
              <Text style={s.subTitle}>Record Repayment</Text>
              <View style={s.fieldRow}>
                <View style={s.fieldHalf}>
                  <ClayInput label="Amount (₹)" value={repAmount} onChangeText={setRepAmount} keyboardType="decimal-pad" />
                </View>
                <View style={s.fieldHalf}>
                  <ClayInput label="Ref #" value={repRef} onChangeText={setRepRef} />
                </View>
              </View>
              <View style={s.chipRow}>
                {(['CASH', 'ONLINE', 'BANK'] as const).map((c) => (
                  <Pressable key={c} onPress={() => setRepChannel(c)} style={[s.pill, repChannel === c && s.pillActive]}>
                    <Text style={[s.pillText, repChannel === c && s.pillTextActive]}>{c}</Text>
                  </Pressable>
                ))}
              </View>
              <ClayButton
                title={repaymentMutation.isPending ? t('opsProcessingLabel') : 'Post Repayment'}
                variant="primary"
                size="sm"
                disabled={isOffline || repaymentMutation.isPending}
                onPress={() => repaymentMutation.mutate()}
              />
            </View>
          ) : null}
        </ClayCard>
      ) : null}

      {/* TAB 7: Feed Cash & Bank Ledger */}
      {activeTab === 'CASH_LEDGER' ? (
        <>
          <ClayCard variant="raised" style={s.sectionCard}>
            <Text style={s.sectionTitle}>Feed Cash &amp; Bank Balances</Text>
            {cashLedgerQuery.isLoading ? (
              LoadingView
            ) : (
              <View style={[s.kpiRow, isWide && s.kpiRowWide]}>
                <View style={s.kpiFlex}>
                  <KpiCard
                    label="Cash in Hand"
                    value={formatInrCurrency(cashLedgerQuery.data?.balances.cashInHand ?? 0)}
                    tone="forest"
                    layout={isWide ? 'row' : 'compact'}
                  />
                </View>
                <View style={s.kpiFlex}>
                  <KpiCard
                    label="Online & Bank"
                    value={formatInrCurrency(cashLedgerQuery.data?.balances.onlineBank ?? 0)}
                    tone="brass"
                    layout={isWide ? 'row' : 'compact'}
                  />
                </View>
              </View>
            )}
          </ClayCard>

          {canManageStock ? (
            <ClayCard variant="raised" style={s.sectionCard}>
              <Text style={s.sectionTitle}>Post Feed Cash / Bank Entry</Text>
              <View style={s.chipRow}>
                {(['OPENING_FLOAT', 'EXPENSE', 'BANK_DEPOSIT'] as const).map((et) => (
                  <Pressable key={et} onPress={() => setCashEntryType(et)} style={[s.pill, cashEntryType === et && s.pillActive]}>
                    <Text style={[s.pillText, cashEntryType === et && s.pillTextActive]}>{et.replace(/_/g, ' ')}</Text>
                  </Pressable>
                ))}
              </View>
              <View style={s.chipRow}>
                {(['CASH', 'ONLINE', 'BANK'] as const).map((ch) => (
                  <Pressable key={ch} onPress={() => setCashEntryChannel(ch)} style={[s.pill, cashEntryChannel === ch && s.pillActive]}>
                    <Text style={[s.pillText, cashEntryChannel === ch && s.pillTextActive]}>{ch}</Text>
                  </Pressable>
                ))}
              </View>
              <ClayInput label="Amount (₹)" value={cashEntryAmt} onChangeText={setCashEntryAmt} keyboardType="decimal-pad" />
              <ClayInput label="Description" value={cashEntryDesc} onChangeText={setCashEntryDesc} placeholder="Opening cash float / transport expense" />
              <ClayButton
                title={cashEntryMutation.isPending ? t('opsProcessingLabel') : 'Post Entry'}
                variant="primary"
                size="sm"
                disabled={isOffline || cashEntryMutation.isPending}
                onPress={() => cashEntryMutation.mutate()}
              />
            </ClayCard>
          ) : null}

          <ClayCard variant="raised" style={s.sectionCard}>
            <Text style={s.sectionTitle}>Ledger Entries</Text>
            {(cashLedgerQuery.data?.entries || []).length === 0 ? (
              <Text style={s.mutedBody}>No cash/bank entries yet.</Text>
            ) : (
              (cashLedgerQuery.data?.entries || []).map((e) => (
                <View key={e.id} style={s.listRow}>
                  <View style={s.listRowMain}>
                    <Text style={s.rowTitle}>{e.description || e.entryType}</Text>
                    <Text style={s.rowMeta}>{e.entryDate} · {e.paymentChannel} · {e.entryType}</Text>
                  </View>
                  <Text style={s.rowAmount}>{formatInrCurrency(e.amount)}</Text>
                </View>
              ))
            )}
          </ClayCard>
        </>
      ) : null}

      {/* TAB 8: Returns & Reversals */}
      {activeTab === 'RETURNS' ? (
        <>
          <ClayCard variant="raised" style={s.sectionCard}>
            <Text style={s.sectionTitle}>Process Feed Return / Reversal</Text>
            <Text style={s.mutedBody}>Tap a recent sale below to return stock.</Text>
            {(salesQuery.data || []).slice(0, 10).map((fs) => (
              <Pressable
                key={fs.id}
                onPress={() => {
                  setSelectedSaleForReturn(fs);
                  setRetQty(String(fs.quantity));
                }}
                style={[s.listRow, selectedSaleForReturn?.id === fs.id && s.listRowSelected]}
              >
                <View style={s.listRowMain}>
                  <Text style={s.rowTitle}>{fs.customerName} · {fs.productName}</Text>
                  <Text style={s.rowMeta}>{fs.invoiceNumber} · {fs.quantity} {fs.baseUnit}</Text>
                </View>
                <Text style={s.rowAmount}>{formatInrCurrency(fs.totalAmount)}</Text>
              </Pressable>
            ))}

            {canManageStock && selectedSaleForReturn ? (
              <View style={s.previewBox}>
                <Text style={s.subTitle}>Return: {selectedSaleForReturn.invoiceNumber}</Text>
                <ClayInput label="Return Qty" value={retQty} onChangeText={setRetQty} keyboardType="decimal-pad" />
                <View style={s.chipRow}>
                  {(['SALEABLE', 'DAMAGED'] as const).map((c) => (
                    <Pressable key={c} onPress={() => setRetCondition(c)} style={[s.pill, retCondition === c && s.pillActive]}>
                      <Text style={[s.pillText, retCondition === c && s.pillTextActive]}>{c}</Text>
                    </Pressable>
                  ))}
                </View>
                <View style={s.chipRow}>
                  {(['LEDGER_CREDIT', 'CASH_REFUND', 'ONLINE_REFUND'] as const).map((rm) => (
                    <Pressable key={rm} onPress={() => setRetRefundMode(rm)} style={[s.pill, retRefundMode === rm && s.pillActive]}>
                      <Text style={[s.pillText, retRefundMode === rm && s.pillTextActive]}>{rm.replace(/_/g, ' ')}</Text>
                    </Pressable>
                  ))}
                </View>
                <ClayInput label="Reason" value={retReason} onChangeText={setRetReason} />
                <ClayButton
                  title={returnMutation.isPending ? t('opsProcessingLabel') : 'Submit Return'}
                  variant="danger"
                  size="sm"
                  disabled={isOffline || returnMutation.isPending}
                  onPress={() => returnMutation.mutate()}
                />
              </View>
            ) : null}
          </ClayCard>

          <ClayCard variant="raised" style={s.sectionCard}>
            <Text style={s.sectionTitle}>Returns History</Text>
            {returnsQuery.isLoading ? (
              LoadingView
            ) : (returnsQuery.data || []).length === 0 ? (
              <Text style={s.mutedBody}>No returns recorded yet.</Text>
            ) : (
              (returnsQuery.data || []).map((ret) => (
                <View key={ret.id} style={s.listRow}>
                  <View style={s.listRowMain}>
                    <Text style={s.rowTitle}>{ret.returnNumber} · {ret.productName}</Text>
                    <Text style={s.rowMeta}>{ret.customerName} · {ret.stockCondition} · {ret.refundMode}</Text>
                  </View>
                  <Text style={s.rowAmount}>{formatInrCurrency(ret.refundAmount)}</Text>
                </View>
              ))
            )}
          </ClayCard>
        </>
      ) : null}
    </>
  );
};

const localStyles = StyleSheet.create({
  tabGrid: {
    flexDirection: 'column',
    gap: 8,
  },
  tabRow: {
    flexDirection: 'row',
    gap: 8,
  },
  tabBtn: {
    flex: 1,
    minWidth: 0,
    minHeight: 54,
    paddingHorizontal: 6,
    paddingVertical: 10,
    borderRadius: DFARM_RADIUS.md,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    backgroundColor: DFARM_COLORS.ivory,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBtnActive: {
    backgroundColor: DFARM_COLORS.forest,
    borderColor: DFARM_COLORS.forest,
  },
  tabBtnPressed: {
    opacity: 0.9,
  },
  tabBtnText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontSize: 12,
    lineHeight: 15,
    fontWeight: '700',
    color: DFARM_COLORS.ink,
    textAlign: 'center',
  },
  tabBtnTextActive: {
    color: '#FFFFFF',
  },
  tabSpacer: {
    flex: 1,
    minWidth: 0,
  },
});
