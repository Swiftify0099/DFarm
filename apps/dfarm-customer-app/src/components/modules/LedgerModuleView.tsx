import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClayBadge, ClayButton, ClayCard, ClayInput, KpiCard } from '../../design-system';
import { RupeeKpiIcon } from '../../assets/vectors/DashboardIcons';
import {
  OfflineSensitiveNoticeBanner,
  OperationConfirmModal,
  OperationFeedbackBanner,
  useBusinessOnlineStatus,
} from '../BusinessOperationFeedback';
import {
  canManageCashBankBook,
  canPostManualLedgerAdjustment,
  canReadCustomerDirectory,
} from '../../features/auth/unified/permissions';
import { createOperationIdempotencyKey } from '../../features/business/queryLifecycle';
import { formatInrCurrency } from '../../features/dashboard/useStaffDashboard';
import {
  parseCustomerDirectoryPayload,
  type StaffModuleQueryGates,
  type StaffModuleSession,
} from '../../features/dashboard/useStaffModuleData';
import type { CashBankBookOverview } from '../../features/dashboard/useRoleHomeData';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import { apiClient } from '../../services/api-client';
import { dairyBusinessService } from '../../services/dairy-business.service';
import { moduleSharedStyles as s } from './moduleStyles';

export interface LedgerModuleViewProps {
  session: StaffModuleSession;
  gates: StaffModuleQueryGates;
  isWide: boolean;
  cashBankBookQuery: {
    data?: CashBankBookOverview;
    isLoading: boolean;
    isError: boolean;
    refetch: () => Promise<unknown>;
  };
  LoadingView: React.ReactNode;
  ErrorView: (onRetry: () => void) => React.ReactNode;
  ScopeRestrictedView: React.ReactNode;
}

export const LedgerModuleView: React.FC<LedgerModuleViewProps> = ({
  session,
  gates,
  isWide,
  cashBankBookQuery,
  LoadingView,
  ErrorView,
  ScopeRestrictedView,
}) => {
  const { t } = useCustomerTranslation();
  const qc = useQueryClient();
  const { isOffline } = useBusinessOnlineStatus();
  const perms = session?.permissions;

  const canManageCash = canManageCashBankBook(perms);
  const canAdjustLedger = canPostManualLedgerAdjustment(perms);
  const canSearchFarmers = canReadCustomerDirectory(perms);

  const [direction, setDirection] = useState<'INFLOW' | 'OUTFLOW'>('INFLOW');
  const [channel, setChannel] = useState<'CASH' | 'BANK_TRANSFER' | 'UPI'>('CASH');
  const [cbAmount, setCbAmount] = useState('');
  const [cbDesc, setCbDesc] = useState('');
  const [cbRef, setCbRef] = useState('');
  const [cbIdempKey, setCbIdempKey] = useState<string>(() =>
    createOperationIdempotencyKey('CBK')
  );

  const [farmerSearch, setFarmerSearch] = useState('');
  const [selectedFarmer, setSelectedFarmer] = useState<{
    id: string;
    fullName: string;
    farmerCode: string;
  } | null>(null);
  const [adjType, setAdjType] = useState<'CREDIT_ADJUSTMENT' | 'DEBIT_ADJUSTMENT'>(
    'CREDIT_ADJUSTMENT'
  );
  const [adjAmount, setAdjAmount] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [confirmAdjOpen, setConfirmAdjOpen] = useState(false);

  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const farmerPickerQuery = useQuery({
    queryKey: ['phase6-led-farmers', session?.dairyId, farmerSearch],
    enabled: Boolean(
      gates.dataScope.isOrganizationWide &&
        canSearchFarmers &&
        session?.token &&
        !isOffline &&
        farmerSearch.trim().length > 0
    ),
    staleTime: 15_000,
    queryFn: async () => {
      const res = await apiClient.get('/customers', {
        params: { limit: 8, search: farmerSearch.trim() },
      });
      return parseCustomerDirectoryPayload(res.data);
    },
  });

  const farmerSnapshotQuery = useQuery({
    queryKey: ['phase6-led-snapshot', session?.dairyId, selectedFarmer?.id],
    enabled: Boolean(
      gates.dataScope.isOrganizationWide && selectedFarmer?.id && session?.token && !isOffline
    ),
    staleTime: 15_000,
    queryFn: () => dairyBusinessService.getCustomerLedgerSnapshot(selectedFarmer!.id),
  });

  const cashEntryMutation = useMutation({
    mutationFn: () => {
      const amt = Number.parseFloat(cbAmount);
      if (!Number.isFinite(amt) || amt <= 0) throw new Error(t('opsAmountLabel'));
      if (cbDesc.trim().length < 3) throw new Error(t('opsReasonLabel'));
      return dairyBusinessService.recordCashBankEntry({
        direction,
        paymentChannel: channel,
        amount: amt,
        description: cbDesc.trim(),
        paymentReference: cbRef.trim() || undefined,
        idempotencyKey: cbIdempKey,
      });
    },
    onSuccess: async (res) => {
      setErrorMsg(null);
      setSuccessMsg(res.message);
      setCbAmount('');
      setCbDesc('');
      setCbRef('');
      setCbIdempKey(createOperationIdempotencyKey('CBK'));
      await qc.invalidateQueries({ queryKey: ['staff-mod-cash-bank-book'] });
      await qc.invalidateQueries({ queryKey: ['staff-role-home-cashbank'] });
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.message || t('modShellErrorTitle'));
    },
  });

  const adjMutation = useMutation({
    mutationFn: () => {
      if (!selectedFarmer) throw new Error(t('opsSelectFarmerLabel'));
      const amt = Number.parseFloat(adjAmount);
      if (!Number.isFinite(amt) || amt <= 0) throw new Error(t('opsAmountLabel'));
      if (adjReason.trim().length < 3) throw new Error(t('opsReasonLabel'));
      return dairyBusinessService.createManualLedgerAdjustment({
        customerId: selectedFarmer.id,
        type: adjType,
        amount: amt,
        reason: adjReason.trim(),
      });
    },
    onSuccess: async (res) => {
      setConfirmAdjOpen(false);
      setAdjAmount('');
      setAdjReason('');
      setErrorMsg(null);
      setSuccessMsg(res.message);
      await qc.invalidateQueries({
        queryKey: ['phase6-led-snapshot', session?.dairyId, selectedFarmer?.id],
      });
    },
    onError: (err: any) => {
      setConfirmAdjOpen(false);
      setSuccessMsg(null);
      setErrorMsg(err?.message || t('modShellErrorTitle'));
    },
  });

  const cb = cashBankBookQuery.data;
  const snap = farmerSnapshotQuery.data;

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
          <Text style={s.sectionTitle}>{t('modLedgerCashBookTitle')}</Text>
          <ClayBadge label={t('modShellScopeOrgWide')} variant="forest" />
        </View>
        {!gates.canQueryCashBankBook ? (
          <Text style={s.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
        ) : cashBankBookQuery.isLoading ? (
          LoadingView
        ) : cashBankBookQuery.isError ? (
          ErrorView(() => void cashBankBookQuery.refetch())
        ) : (
          <View style={[s.kpiRow, isWide && s.kpiRowWide]}>
            <View style={s.kpiFlex}>
              <KpiCard
                label={t('modLedgerCashBalanceLabel')}
                value={formatInrCurrency(cb?.netCashBalance ?? 0)}
                subtitle={`+${formatInrCurrency(cb?.totalCashIn ?? 0)} / -${formatInrCurrency(
                  cb?.totalCashOut ?? 0
                )}`}
                tone="forest"
                layout={isWide ? 'row' : 'compact'}
                icon={<RupeeKpiIcon size={22} />}
              />
            </View>
            <View style={s.kpiFlex}>
              <KpiCard
                label={t('modLedgerBankBalanceLabel')}
                value={formatInrCurrency(cb?.netBankBalance ?? 0)}
                subtitle={`+${formatInrCurrency(cb?.totalBankIn ?? 0)} / -${formatInrCurrency(
                  cb?.totalBankOut ?? 0
                )}`}
                tone="green"
                layout={isWide ? 'row' : 'compact'}
                icon={<RupeeKpiIcon size={22} />}
              />
            </View>
          </View>
        )}
      </ClayCard>

      {canManageCash ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>{t('opsLedCashEntryTitle')}</Text>
          <View style={s.chipRow}>
            {(
              [
                { id: 'INFLOW', label: t('opsLedDirectionIn') },
                { id: 'OUTFLOW', label: t('opsLedDirectionOut') },
              ] as const
            ).map((d) => (
              <Pressable
                key={d.id}
                onPress={() => setDirection(d.id)}
                style={[s.pill, direction === d.id && s.pillActive]}
              >
                <Text style={[s.pillText, direction === d.id && s.pillTextActive]}>
                  {d.label}
                </Text>
              </Pressable>
            ))}
            {(
              [
                { id: 'CASH', label: t('opsPayMethodCash') },
                { id: 'BANK_TRANSFER', label: t('opsPayMethodBank') },
                { id: 'UPI', label: t('opsPayMethodUpi') },
              ] as const
            ).map((c) => (
              <Pressable
                key={c.id}
                onPress={() => setChannel(c.id)}
                style={[s.pill, channel === c.id && s.pillActive]}
              >
                <Text style={[s.pillText, channel === c.id && s.pillTextActive]}>
                  {c.label}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={s.fieldRow}>
            <View style={s.fieldHalf}>
              <ClayInput
                label={t('opsAmountLabel')}
                value={cbAmount}
                onChangeText={(v) => {
                  setCbAmount(v);
                  setCbIdempKey(createOperationIdempotencyKey('CBK'));
                }}
                keyboardType="decimal-pad"
              />
            </View>
            <View style={s.fieldHalf}>
              <ClayInput
                label={t('opsReferenceLabel')}
                value={cbRef}
                onChangeText={setCbRef}
              />
            </View>
          </View>
          <ClayInput label={t('opsReasonLabel')} value={cbDesc} onChangeText={setCbDesc} />
          <ClayButton
            title={cashEntryMutation.isPending ? t('opsProcessingLabel') : t('opsSubmitBtn')}
            variant="primary"
            size="md"
            disabled={isOffline || cashEntryMutation.isPending}
            loading={cashEntryMutation.isPending}
            onPress={() => cashEntryMutation.mutate()}
          />
        </ClayCard>
      ) : null}

      {canSearchFarmers ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>{t('opsLedLookupCustomerTitle')}</Text>
          <ClayInput
            value={farmerSearch}
            onChangeText={setFarmerSearch}
            placeholder={t('modFarmersSearchPlaceholder')}
          />
          {(farmerPickerQuery.data || []).map((f) => (
            <Pressable
              key={f.id}
              onPress={() => {
                setSelectedFarmer({ id: f.id, fullName: f.fullName, farmerCode: f.farmerCode });
                setFarmerSearch('');
              }}
              style={[s.listRow, selectedFarmer?.id === f.id && s.listRowSelected]}
            >
              <Text style={s.rowTitle}>
                {f.fullName} ({f.farmerCode})
              </Text>
              <ClayBadge label={f.status} variant="sage" />
            </Pressable>
          ))}

          {selectedFarmer ? (
            <View style={s.previewBox}>
              <Text style={s.previewText}>
                {selectedFarmer.fullName} ({selectedFarmer.farmerCode})
              </Text>
              {farmerSnapshotQuery.isLoading ? (
                LoadingView
              ) : snap ? (
                <Text style={s.rowMeta}>
                  {t('opsPayPayableBal', {
                    amount: formatInrCurrency(snap.currentBalance),
                  })}
                </Text>
              ) : null}
              {canAdjustLedger ? (
                <>
                  <Text style={s.subTitle}>{t('opsLedAdjustTitle')}</Text>
                  <View style={s.chipRow}>
                    <Pressable
                      onPress={() => setAdjType('CREDIT_ADJUSTMENT')}
                      style={[s.pill, adjType === 'CREDIT_ADJUSTMENT' && s.pillActive]}
                    >
                      <Text
                        style={[
                          s.pillText,
                          adjType === 'CREDIT_ADJUSTMENT' && s.pillTextActive,
                        ]}
                      >
                        {t('opsLedAdjustCredit')}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setAdjType('DEBIT_ADJUSTMENT')}
                      style={[s.pill, adjType === 'DEBIT_ADJUSTMENT' && s.pillActive]}
                    >
                      <Text
                        style={[
                          s.pillText,
                          adjType === 'DEBIT_ADJUSTMENT' && s.pillTextActive,
                        ]}
                      >
                        {t('opsLedAdjustDebit')}
                      </Text>
                    </Pressable>
                  </View>
                  <View style={s.fieldRow}>
                    <View style={s.fieldHalf}>
                      <ClayInput
                        label={t('opsAmountLabel')}
                        value={adjAmount}
                        onChangeText={setAdjAmount}
                        keyboardType="decimal-pad"
                      />
                    </View>
                    <View style={s.fieldHalf}>
                      <ClayInput
                        label={t('opsReasonLabel')}
                        value={adjReason}
                        onChangeText={setAdjReason}
                      />
                    </View>
                  </View>
                  <ClayButton
                    title={t('opsLedPostAdjustBtn')}
                    variant="secondary"
                    size="sm"
                    disabled={isOffline || adjMutation.isPending}
                    onPress={() => setConfirmAdjOpen(true)}
                  />
                </>
              ) : null}
            </View>
          ) : null}
        </ClayCard>
      ) : null}

      <OperationConfirmModal
        visible={confirmAdjOpen}
        title={t('opsLedAdjustTitle')}
        message={`${selectedFarmer?.fullName || ''} · ${adjType} · ${adjAmount}`}
        confirmVariant="secondary"
        loading={adjMutation.isPending}
        onCancel={() => setConfirmAdjOpen(false)}
        onConfirm={() => adjMutation.mutate()}
      />
    </>
  );
};
