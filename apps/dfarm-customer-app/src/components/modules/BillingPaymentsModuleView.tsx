import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClayBadge, ClayButton, ClayCard, ClayInput, KpiCard } from '../../design-system';
import { FarmersGroupKpiIcon, RupeeKpiIcon } from '../../assets/vectors/DashboardIcons';
import {
  OfflineSensitiveNoticeBanner,
  OperationConfirmModal,
  OperationFeedbackBanner,
  useBusinessOnlineStatus,
} from '../BusinessOperationFeedback';
import {
  canCancelBills,
  canGenerateBills,
  canManagePayments,
  canReadCustomerDirectory,
} from '../../features/auth/unified/permissions';
import { createOperationIdempotencyKey } from '../../features/business/queryLifecycle';
import {
  formatIndianInteger,
  formatInrCurrency,
} from '../../features/dashboard/useStaffDashboard';
import {
  parseCustomerDirectoryPayload,
  type PaymentBatchesReadSummary,
  type StaffBillReadItem,
  type StaffModuleQueryGates,
  type StaffModuleSession,
} from '../../features/dashboard/useStaffModuleData';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import { apiClient } from '../../services/api-client';
import { dairyBusinessService } from '../../services/dairy-business.service';
import { moduleSharedStyles as s } from './moduleStyles';

export interface BillingPaymentsModuleViewProps {
  session: StaffModuleSession;
  gates: StaffModuleQueryGates;
  isWide: boolean;
  paymentBatchesQuery: {
    data?: PaymentBatchesReadSummary;
    isLoading: boolean;
    isError: boolean;
    refetch: () => Promise<unknown>;
  };
  billsQuery: {
    data?: StaffBillReadItem[];
    isLoading: boolean;
    isError: boolean;
    refetch: () => Promise<unknown>;
  };
  LoadingView: React.ReactNode;
  ErrorView: (onRetry: () => void) => React.ReactNode;
  ScopeRestrictedView: React.ReactNode;
}

export const BillingPaymentsModuleView: React.FC<BillingPaymentsModuleViewProps> = ({
  session,
  gates,
  isWide,
  paymentBatchesQuery,
  billsQuery,
  LoadingView,
  ErrorView,
  ScopeRestrictedView,
}) => {
  const { t } = useCustomerTranslation();
  const qc = useQueryClient();
  const { isOffline } = useBusinessOnlineStatus();
  const perms = session?.permissions;

  const canGenerate = canGenerateBills(perms);
  const canCancel = canCancelBills(perms);
  const canPay = canManagePayments(perms);
  const canSearchFarmers = canReadCustomerDirectory(perms);

  const today = new Date().toISOString().slice(0, 10);
  const monthStart = `${today.slice(0, 7)}-01`;

  const [billFarmerSearch, setBillFarmerSearch] = useState('');
  const [billCustomer, setBillCustomer] = useState<{
    id: string;
    fullName: string;
    farmerCode: string;
  } | null>(null);
  const [periodStart, setPeriodStart] = useState(monthStart);
  const [periodEnd, setPeriodEnd] = useState(today);
  const [cycleName, setCycleName] = useState('Monthly Settlement');
  const [applyAdvRecovery, setApplyAdvRecovery] = useState(true);

  const [selectedBill, setSelectedBill] = useState<StaffBillReadItem | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelBillModalOpen, setCancelBillModalOpen] = useState(false);

  const [selectedPayeeId, setSelectedPayeeId] = useState<string>('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'BANK_TRANSFER' | 'CASH' | 'UPI'>('BANK_TRANSFER');
  const [payRef, setPayRef] = useState('');
  const [payIdempKey, setPayIdempKey] = useState<string>(() =>
    createOperationIdempotencyKey('PAY')
  );

  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const payableQuery = useQuery({
    queryKey: ['phase6-payable-customers', session?.dairyId],
    enabled: Boolean(
      gates.dataScope.isOrganizationWide &&
        session?.token &&
        gates.moduleAllowed &&
        gates.canQueryPaymentBatches &&
        !isOffline
    ),
    staleTime: 20_000,
    queryFn: () => dairyBusinessService.listPayableCustomers(),
  });

  const billFarmerQuery = useQuery({
    queryKey: ['phase6-bill-farmers', session?.dairyId, billFarmerSearch],
    enabled: Boolean(
      gates.dataScope.isOrganizationWide &&
        canGenerate &&
        canSearchFarmers &&
        session?.token &&
        !isOffline &&
        billFarmerSearch.trim().length > 0
    ),
    staleTime: 15_000,
    queryFn: async () => {
      const res = await apiClient.get('/customers', {
        params: { limit: 8, search: billFarmerSearch.trim() },
      });
      return parseCustomerDirectoryPayload(res.data);
    },
  });

  const refreshBilling = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['staff-mod-bills'] }),
      qc.invalidateQueries({ queryKey: ['staff-mod-payment-batches'] }),
      qc.invalidateQueries({ queryKey: ['phase6-payable-customers'] }),
      qc.invalidateQueries({ queryKey: ['staff-dashboard-metrics'] }),
    ]);
  };

  const generateBillMutation = useMutation({
    mutationFn: () => {
      if (!billCustomer) throw new Error(t('opsSelectFarmerLabel'));
      return dairyBusinessService.generateCustomerBill({
        customerId: billCustomer.id,
        periodStart: periodStart.trim(),
        periodEnd: periodEnd.trim(),
        cycleName: cycleName.trim() || undefined,
        applyAdvanceRecovery: applyAdvRecovery,
      });
    },
    onSuccess: async (res) => {
      setErrorMsg(null);
      setSuccessMsg(res.message);
      setBillCustomer(null);
      await refreshBilling();
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.message || t('modShellErrorTitle'));
    },
  });

  const cancelBillMutation = useMutation({
    mutationFn: () => {
      if (!selectedBill) throw new Error(t('opsSelectItemLabel'));
      return dairyBusinessService.cancelCustomerBill(
        selectedBill.id,
        cancelReason.trim() || 'Cancelled by admin'
      );
    },
    onSuccess: async (res) => {
      setCancelBillModalOpen(false);
      setSelectedBill(null);
      setCancelReason('');
      setErrorMsg(null);
      setSuccessMsg(res.message);
      await refreshBilling();
    },
    onError: (err: any) => {
      setCancelBillModalOpen(false);
      setSuccessMsg(null);
      setErrorMsg(err?.message || t('modShellErrorTitle'));
    },
  });

  const paymentMutation = useMutation({
    mutationFn: () => {
      const targetId = selectedPayeeId || billCustomer?.id;
      if (!targetId) throw new Error(t('opsSelectFarmerLabel'));
      const amt = Number.parseFloat(payAmount);
      if (!Number.isFinite(amt) || amt <= 0) throw new Error(t('opsAmountLabel'));
      return dairyBusinessService.createCustomerPayment({
        customerId: targetId,
        amount: amt,
        paymentMethod: payMethod,
        transactionReference: payRef.trim() || undefined,
        idempotencyKey: payIdempKey,
      });
    },
    onSuccess: async (res) => {
      setErrorMsg(null);
      setSuccessMsg(res.message);
      setPayAmount('');
      setPayRef('');
      setPayIdempKey(createOperationIdempotencyKey('PAY'));
      await refreshBilling();
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.message || t('modShellErrorTitle'));
    },
  });

  const submitBatchMutation = useMutation({
    mutationFn: (batchId: string) => dairyBusinessService.markPaymentBatchSubmitted(batchId),
    onSuccess: async (res) => {
      setErrorMsg(null);
      setSuccessMsg(res.message);
      await refreshBilling();
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.message || t('modShellErrorTitle'));
    },
  });

  const batchesData = paymentBatchesQuery.data;
  const bills = billsQuery.data || [];
  const payables = payableQuery.data || [];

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

      <ClayCard variant="raised" style={s.sectionCard}>
        <View style={s.rowBetween}>
          <Text style={s.sectionTitle}>{t('modBillingBatchesTitle')}</Text>
          <ClayBadge label={t('modShellScopeOrgWide')} variant="forest" />
        </View>
        {!gates.canQueryPaymentBatches ? (
          <Text style={s.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
        ) : paymentBatchesQuery.isLoading ? (
          LoadingView
        ) : paymentBatchesQuery.isError ? (
          ErrorView(() => void paymentBatchesQuery.refetch())
        ) : (
          <>
            <View style={[s.kpiRow, isWide && s.kpiRowWide]}>
              <View style={s.kpiFlex}>
                <KpiCard
                  label={t('modBillingPendingApprovalLabel')}
                  value={formatIndianInteger(batchesData?.overview.pendingCount ?? 0)}
                  subtitle={formatInrCurrency(batchesData?.overview.pendingTotalAmount ?? 0)}
                  tone="brass"
                  layout={isWide ? 'row' : 'compact'}
                  icon={<RupeeKpiIcon size={22} />}
                />
              </View>
              <View style={s.kpiFlex}>
                <KpiCard
                  label={t('modBillingSettledSubmittedLabel')}
                  value={formatIndianInteger(batchesData?.overview.completedCount ?? 0)}
                  subtitle={`${t('roleHomeTotalCountLabel')}: ${
                    batchesData?.overview.totalBatches ?? 0
                  }`}
                  tone="green"
                  layout={isWide ? 'row' : 'compact'}
                  icon={<FarmersGroupKpiIcon size={22} />}
                />
              </View>
            </View>

            {(batchesData?.items || []).slice(0, 6).map((batch) => (
              <View key={batch.id} style={s.listRow}>
                <View style={s.listRowMain}>
                  <Text style={s.rowTitle}>{batch.batchNumber}</Text>
                  <Text style={s.rowMeta}>
                    {batch.payoutCount} {t('staffModPayoutsSuffix')}
                  </Text>
                </View>
                <View style={s.rowRightCol}>
                  <Text style={s.rowAmount}>{formatInrCurrency(batch.totalAmount)}</Text>
                  <ClayBadge
                    label={batch.status}
                    variant={
                      batch.status.includes('SETTLED') || batch.status.includes('PAID')
                        ? 'success'
                        : batch.status.includes('SUBMITTED')
                        ? 'info'
                        : 'pending'
                    }
                  />
                  {canPay &&
                  !batch.status.includes('SUBMITTED') &&
                  !batch.status.includes('SETTLED') ? (
                    <ClayButton
                      title={t('opsPayMarkBatchSubmitted')}
                      variant="outline"
                      size="sm"
                      disabled={isOffline || submitBatchMutation.isPending}
                      onPress={() => submitBatchMutation.mutate(batch.id)}
                    />
                  ) : null}
                </View>
              </View>
            ))}
          </>
        )}
      </ClayCard>

      {canGenerate ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>{t('opsBillGenerateTitle')}</Text>
          {canSearchFarmers ? (
            <ClayInput
              label={t('opsFarmerNameLabel')}
              value={billFarmerSearch}
              onChangeText={setBillFarmerSearch}
              placeholder={t('modFarmersSearchPlaceholder')}
            />
          ) : null}
          {(billFarmerQuery.data || []).map((f) => (
            <Pressable
              key={f.id}
              onPress={() => {
                setBillCustomer({ id: f.id, fullName: f.fullName, farmerCode: f.farmerCode });
                setBillFarmerSearch('');
              }}
              style={[s.listRow, billCustomer?.id === f.id && s.listRowSelected]}
            >
              <Text style={s.rowTitle}>
                {f.fullName} ({f.farmerCode})
              </Text>
              <ClayBadge label={f.status} variant="sage" />
            </Pressable>
          ))}
          {billCustomer ? (
            <View style={s.previewBox}>
              <Text style={s.previewText}>
                {t('opsSelectFarmerLabel')}: {billCustomer.fullName} ({billCustomer.farmerCode})
              </Text>
            </View>
          ) : null}

          <View style={s.fieldRow}>
            <View style={s.fieldHalf}>
              <ClayInput
                label={t('opsBillStartDateLabel')}
                value={periodStart}
                onChangeText={setPeriodStart}
                placeholder="YYYY-MM-DD"
              />
            </View>
            <View style={s.fieldHalf}>
              <ClayInput
                label={t('opsBillEndDateLabel')}
                value={periodEnd}
                onChangeText={setPeriodEnd}
                placeholder="YYYY-MM-DD"
              />
            </View>
          </View>
          <ClayInput
            label={t('opsBillCycleNameLabel')}
            value={cycleName}
            onChangeText={setCycleName}
          />
          <Pressable
            onPress={() => setApplyAdvRecovery((v) => !v)}
            style={[s.pill, applyAdvRecovery && s.pillActive]}
          >
            <Text style={[s.pillText, applyAdvRecovery && s.pillTextActive]}>
              {t('opsBillRecoverAdvToggle')}
            </Text>
          </Pressable>
          <ClayButton
            title={
              generateBillMutation.isPending
                ? t('opsProcessingLabel')
                : t('opsBillGenerateBtn')
            }
            variant="primary"
            size="md"
            disabled={isOffline || !billCustomer || generateBillMutation.isPending}
            loading={generateBillMutation.isPending}
            onPress={() => generateBillMutation.mutate()}
          />
        </ClayCard>
      ) : null}

      {canPay ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>{t('opsPayPayoutTitle')}</Text>
          {payables.slice(0, 6).map((p) => {
            const selected = selectedPayeeId === p.customerId;
            return (
              <Pressable
                key={p.customerId}
                onPress={() => {
                  setSelectedPayeeId(p.customerId);
                  setPayAmount(String(p.payableBalance));
                  setPayIdempKey(createOperationIdempotencyKey('PAY'));
                }}
                style={[s.listRow, selected && s.listRowSelected]}
              >
                <View style={s.listRowMain}>
                  <Text style={s.rowTitle}>
                    {p.fullName} ({p.farmerCode})
                  </Text>
                  <Text style={s.rowMeta}>
                    {t('opsPayPayableBal', {
                      amount: formatInrCurrency(p.payableBalance),
                    })}
                  </Text>
                </View>
                <ClayBadge label={p.bankVerificationStatus} variant="sage" />
              </Pressable>
            );
          })}

          <Text style={s.rowMeta}>{t('opsPayMethodLabel')}</Text>
          <View style={s.chipRow}>
            {(
              [
                { id: 'BANK_TRANSFER', label: t('opsPayMethodBank') },
                { id: 'CASH', label: t('opsPayMethodCash') },
                { id: 'UPI', label: t('opsPayMethodUpi') },
              ] as const
            ).map((m) => (
              <Pressable
                key={m.id}
                onPress={() => setPayMethod(m.id)}
                style={[s.pill, payMethod === m.id && s.pillActive]}
              >
                <Text style={[s.pillText, payMethod === m.id && s.pillTextActive]}>
                  {m.label}
                </Text>
              </Pressable>
            ))}
          </View>

          <View style={s.fieldRow}>
            <View style={s.fieldHalf}>
              <ClayInput
                label={t('opsAmountLabel')}
                value={payAmount}
                onChangeText={(v) => {
                  setPayAmount(v);
                  setPayIdempKey(createOperationIdempotencyKey('PAY'));
                }}
                keyboardType="decimal-pad"
              />
            </View>
            <View style={s.fieldHalf}>
              <ClayInput
                label={t('opsReferenceLabel')}
                value={payRef}
                onChangeText={setPayRef}
              />
            </View>
          </View>

          <ClayButton
            title={
              paymentMutation.isPending ? t('opsProcessingLabel') : t('opsPaySubmitBtn')
            }
            variant="primary"
            size="md"
            disabled={isOffline || !(selectedPayeeId || billCustomer?.id) || paymentMutation.isPending}
            loading={paymentMutation.isPending}
            onPress={() => paymentMutation.mutate()}
          />
        </ClayCard>
      ) : null}

      <ClayCard variant="raised" style={s.sectionCard}>
        <View style={s.rowBetween}>
          <Text style={s.sectionTitle}>{t('modBillingBillsGenerated')}</Text>
          <ClayBadge label={`${bills.length}`} variant="sage" />
        </View>
        {!gates.canQueryBills ? (
          <Text style={s.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
        ) : billsQuery.isLoading ? (
          LoadingView
        ) : billsQuery.isError ? (
          ErrorView(() => void billsQuery.refetch())
        ) : bills.length === 0 ? (
          <Text style={s.mutedBody}>{t('modBillingEmptyBills')}</Text>
        ) : (
          bills.slice(0, 8).map((bill) => (
            <Pressable
              key={bill.id}
              onPress={() => setSelectedBill(bill)}
              style={[s.listRow, selectedBill?.id === bill.id && s.listRowSelected]}
            >
              <View style={s.listRowMain}>
                <Text style={s.rowTitle}>
                  #{bill.billNumber} ·{' '}
                  {bill.customerName || bill.customerCode || t('staffModFarmerFallback')}
                </Text>
                <Text style={s.rowMeta}>
                  {bill.cycleName} · {bill.billStatus}
                </Text>
              </View>
              <View style={s.rowRightCol}>
                <Text style={s.rowAmount}>{formatInrCurrency(bill.netPayableAmount)}</Text>
                <ClayBadge
                  label={bill.paymentStatus}
                  variant={bill.paymentStatus === 'PAID' ? 'success' : 'warning'}
                />
              </View>
            </Pressable>
          ))
        )}

        {canCancel && selectedBill && selectedBill.billStatus !== 'CANCELLED' ? (
          <View style={s.previewBox}>
            <ClayInput
              label={t('opsReasonLabel')}
              value={cancelReason}
              onChangeText={setCancelReason}
            />
            <ClayButton
              title={t('opsBillCancelBtn')}
              variant="danger"
              size="sm"
              disabled={isOffline || cancelBillMutation.isPending}
              onPress={() => setCancelBillModalOpen(true)}
            />
          </View>
        ) : null}
      </ClayCard>

      <OperationConfirmModal
        visible={cancelBillModalOpen}
        title={t('opsBillCancelBtn')}
        message={`#${selectedBill?.billNumber || ''}`}
        confirmVariant="danger"
        loading={cancelBillMutation.isPending}
        onCancel={() => setCancelBillModalOpen(false)}
        onConfirm={() => cancelBillMutation.mutate()}
      />
    </>
  );
};
