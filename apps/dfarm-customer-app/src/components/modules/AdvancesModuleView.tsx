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
  canApproveAdvances,
  canDisburseAdvances,
  canReadCustomerDirectory,
  canRecoverAdvances,
  canRequestAdvance,
} from '../../features/auth/unified/permissions';
import { formatInrCurrency } from '../../features/dashboard/useStaffDashboard';
import {
  parseCustomerDirectoryPayload,
  type AdvanceRecordReadItem,
  type StaffModuleQueryGates,
  type StaffModuleSession,
} from '../../features/dashboard/useStaffModuleData';
import type { AdvancesReportOverview } from '../../features/dashboard/useRoleHomeData';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import { apiClient } from '../../services/api-client';
import { dairyBusinessService } from '../../services/dairy-business.service';
import { moduleSharedStyles as s } from './moduleStyles';

export interface AdvancesModuleViewProps {
  session: StaffModuleSession;
  gates: StaffModuleQueryGates;
  isWide: boolean;
  advancesReportQuery: {
    data?: AdvancesReportOverview;
    isLoading: boolean;
    isError: boolean;
    refetch: () => Promise<unknown>;
  };
  advancesListQuery: {
    data?: AdvanceRecordReadItem[];
    isLoading: boolean;
    isError: boolean;
    refetch: () => Promise<unknown>;
  };
  LoadingView: React.ReactNode;
  ErrorView: (onRetry: () => void) => React.ReactNode;
  ScopeRestrictedView: React.ReactNode;
}

export const AdvancesModuleView: React.FC<AdvancesModuleViewProps> = ({
  session,
  gates,
  isWide,
  advancesReportQuery,
  advancesListQuery,
  LoadingView,
  ErrorView,
  ScopeRestrictedView,
}) => {
  const { t } = useCustomerTranslation();
  const qc = useQueryClient();
  const { isOffline } = useBusinessOnlineStatus();
  const perms = session?.permissions;

  const canRequest = canRequestAdvance(perms);
  const canApprove = canApproveAdvances(perms);
  const canDisburse = canDisburseAdvances(perms);
  const canRecover = canRecoverAdvances(perms);
  const canSearchFarmers = canReadCustomerDirectory(perms);

  const [farmerSearch, setFarmerSearch] = useState('');
  const [selectedFarmer, setSelectedFarmer] = useState<{
    id: string;
    fullName: string;
    farmerCode: string;
  } | null>(null);
  const [reqAmount, setReqAmount] = useState('');
  const [reqReason, setReqReason] = useState('');

  const [selectedAdvance, setSelectedAdvance] = useState<AdvanceRecordReadItem | null>(null);
  const [actionAmount, setActionAmount] = useState('');
  const [actionReason, setActionReason] = useState('');
  const [actionRef, setActionRef] = useState('');
  const [confirmOp, setConfirmOp] = useState<null | 'APPROVE' | 'REJECT'>(null);

  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const farmerPickerQuery = useQuery({
    queryKey: ['phase6-adv-farmers', session?.dairyId, farmerSearch],
    enabled: Boolean(
      gates.dataScope.isOrganizationWide &&
        canRequest &&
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

  const refreshAdvances = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['staff-mod-advances-report'] }),
      qc.invalidateQueries({ queryKey: ['staff-mod-advances-list'] }),
      qc.invalidateQueries({ queryKey: ['staff-role-home-advances'] }),
    ]);
  };

  const requestMutation = useMutation({
    mutationFn: () => {
      if (!selectedFarmer) throw new Error(t('opsSelectFarmerLabel'));
      const amt = Number.parseFloat(reqAmount);
      if (!Number.isFinite(amt) || amt <= 0) throw new Error(t('opsAmountLabel'));
      if (reqReason.trim().length < 3) throw new Error(t('opsReasonLabel'));
      return dairyBusinessService.requestCustomerAdvance({
        customerId: selectedFarmer.id,
        requestedAmount: amt,
        recoveryType: 'MONTHLY_BILL_DEDUCTION',
        reason: reqReason.trim(),
      });
    },
    onSuccess: async () => {
      setErrorMsg(null);
      setSuccessMsg(t('opsSuccessTitle'));
      setSelectedFarmer(null);
      setReqAmount('');
      setReqReason('');
      await refreshAdvances();
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.message || t('modShellErrorTitle'));
    },
  });

  const workflowMutation = useMutation({
    mutationFn: async (kind: 'APPROVE' | 'REJECT' | 'DISBURSE' | 'RECOVER') => {
      if (!selectedAdvance) throw new Error(t('opsSelectItemLabel'));
      if (kind === 'APPROVE') {
        const amt = Number.parseFloat(actionAmount);
        await dairyBusinessService.approveCustomerAdvance(selectedAdvance.id, {
          approvedAmount: Number.isFinite(amt) && amt > 0 ? amt : undefined,
          ...(actionReason.trim().length >= 5
            ? { makerCheckerOverrideReason: actionReason.trim() }
            : {}),
        });
        return;
      }
      if (kind === 'REJECT') {
        await dairyBusinessService.rejectCustomerAdvance(
          selectedAdvance.id,
          actionReason.trim() || 'Rejected by staff'
        );
        return;
      }
      if (kind === 'DISBURSE') {
        await dairyBusinessService.disburseCustomerAdvance(selectedAdvance.id, {
          disbursementChannel: 'CASH',
          disbursementReference: actionRef.trim() || undefined,
        });
        return;
      }
      const recAmt = Number.parseFloat(actionAmount);
      if (!Number.isFinite(recAmt) || recAmt <= 0) throw new Error(t('opsAmountLabel'));
      await dairyBusinessService.recoverCustomerAdvance(selectedAdvance.id, {
        amount: recAmt,
        recoveryMode: 'MANUAL_CASH',
      });
    },
    onSuccess: async () => {
      setConfirmOp(null);
      setSelectedAdvance(null);
      setActionAmount('');
      setActionReason('');
      setActionRef('');
      setErrorMsg(null);
      setSuccessMsg(t('opsSuccessTitle'));
      await refreshAdvances();
    },
    onError: (err: any) => {
      setConfirmOp(null);
      setSuccessMsg(null);
      setErrorMsg(err?.message || t('modShellErrorTitle'));
    },
  });

  const summary = advancesReportQuery.data;
  const records = advancesListQuery.data || [];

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
          <Text style={s.sectionTitle}>{t('modAdvancesSummaryTitle')}</Text>
          <ClayBadge label={t('modShellScopeOrgWide')} variant="forest" />
        </View>
        {!gates.canQueryAdvancesReport ? (
          <Text style={s.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
        ) : advancesReportQuery.isLoading ? (
          LoadingView
        ) : advancesReportQuery.isError ? (
          ErrorView(() => void advancesReportQuery.refetch())
        ) : (
          <View style={[s.kpiRow, isWide && s.kpiRowWide]}>
            <View style={s.kpiFlex}>
              <KpiCard
                label={t('modAdvancesDisbursedLabel')}
                value={formatInrCurrency(summary?.totalDisbursedPrincipal ?? 0)}
                subtitle={`${t('roleHomeActiveCountLabel')}: ${summary?.activeCount ?? 0}`}
                tone="forest"
                layout={isWide ? 'row' : 'compact'}
                icon={<RupeeKpiIcon size={22} />}
              />
            </View>
            <View style={s.kpiFlex}>
              <KpiCard
                label={t('modAdvancesRecoveredLabel')}
                value={formatInrCurrency(summary?.totalRecovered ?? 0)}
                subtitle={`${t('roleHomeAccountantAdvancesLabel')}: ${formatInrCurrency(
                  summary?.totalActiveOutstanding ?? 0
                )}`}
                tone="brass"
                layout={isWide ? 'row' : 'compact'}
                icon={<RupeeKpiIcon size={22} />}
              />
            </View>
          </View>
        )}
      </ClayCard>

      {canRequest ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>{t('opsAdvRequestTitle')}</Text>
          {canSearchFarmers ? (
            <ClayInput
              label={t('opsFarmerNameLabel')}
              value={farmerSearch}
              onChangeText={setFarmerSearch}
              placeholder={t('modFarmersSearchPlaceholder')}
            />
          ) : null}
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
                {t('opsSelectFarmerLabel')}: {selectedFarmer.fullName} ({selectedFarmer.farmerCode})
              </Text>
            </View>
          ) : null}
          <View style={s.fieldRow}>
            <View style={s.fieldHalf}>
              <ClayInput
                label={t('opsAmountLabel')}
                value={reqAmount}
                onChangeText={setReqAmount}
                keyboardType="decimal-pad"
              />
            </View>
            <View style={s.fieldHalf}>
              <ClayInput
                label={t('opsReasonLabel')}
                value={reqReason}
                onChangeText={setReqReason}
              />
            </View>
          </View>
          <ClayButton
            title={
              requestMutation.isPending ? t('opsProcessingLabel') : t('opsAdvRequestBtn')
            }
            variant="primary"
            size="md"
            disabled={isOffline || !selectedFarmer || requestMutation.isPending}
            loading={requestMutation.isPending}
            onPress={() => requestMutation.mutate()}
          />
        </ClayCard>
      ) : null}

      <ClayCard variant="raised" style={s.sectionCard}>
        <Text style={s.sectionTitle}>{t('modAdvancesActiveLoansTitle')}</Text>
        <Text style={s.hintBody}>
          Tap any advance row below to Approve, Reject, Disburse, or Record Recovery. For solo-owner self-approval, enter an override reason (min 5 chars) before tapping Approve.
        </Text>
        {!gates.canQueryAdvancesList ? (
          <Text style={s.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
        ) : advancesListQuery.isLoading ? (
          LoadingView
        ) : advancesListQuery.isError ? (
          ErrorView(() => void advancesListQuery.refetch())
        ) : records.length === 0 ? (
          <Text style={s.mutedBody}>{t('modAdvancesEmptyList')}</Text>
        ) : (
          records.slice(0, 10).map((adv) => (
            <Pressable
              key={adv.id}
              onPress={() => {
                setSelectedAdvance(adv);
                setActionAmount(String(adv.remainingAmount));
              }}
              style={[s.listRow, selectedAdvance?.id === adv.id && s.listRowSelected]}
            >
              <View style={s.listRowMain}>
                <Text style={s.rowTitle}>
                  {adv.customerName}
                  {adv.farmerCode ? ` (${adv.farmerCode})` : ''}
                </Text>
                <Text style={s.rowMeta}>
                  {t('modAdvancesDisbursedLabel')}: {formatInrCurrency(adv.amount)}
                </Text>
              </View>
              <View style={s.rowRightCol}>
                <Text style={s.rowAmount}>{formatInrCurrency(adv.remainingAmount)}</Text>
                <ClayBadge
                  label={adv.status}
                  variant={adv.status === 'RECOVERED' ? 'success' : 'pending'}
                />
              </View>
            </Pressable>
          ))
        )}

        {selectedAdvance ? (
          <View style={s.previewBox}>
            <Text style={s.subTitle}>
              {selectedAdvance.customerName} · {selectedAdvance.status}
            </Text>
            <View style={s.fieldRow}>
              <View style={s.fieldHalf}>
                <ClayInput
                  label={t('opsAmountLabel')}
                  value={actionAmount}
                  onChangeText={setActionAmount}
                  keyboardType="decimal-pad"
                />
              </View>
              <View style={s.fieldHalf}>
                <ClayInput
                  label={t('opsReasonLabel')}
                  value={actionReason}
                  onChangeText={setActionReason}
                />
              </View>
            </View>
            <ClayInput
              label={t('opsReferenceLabel')}
              value={actionRef}
              onChangeText={setActionRef}
            />
            <View style={s.actionRow}>
              {canApprove && selectedAdvance.status.includes('PENDING') ? (
                <>
                  <ClayButton
                    title={t('opsAdvApproveBtn')}
                    variant="primary"
                    size="sm"
                    disabled={isOffline || workflowMutation.isPending}
                    onPress={() => setConfirmOp('APPROVE')}
                  />
                  <ClayButton
                    title={t('opsAdvRejectBtn')}
                    variant="danger"
                    size="sm"
                    disabled={isOffline || workflowMutation.isPending}
                    onPress={() => setConfirmOp('REJECT')}
                  />
                </>
              ) : null}
              {canDisburse && selectedAdvance.status === 'APPROVED' ? (
                <ClayButton
                  title={t('opsAdvDisburseBtn')}
                  variant="secondary"
                  size="sm"
                  disabled={isOffline || workflowMutation.isPending}
                  onPress={() => workflowMutation.mutate('DISBURSE')}
                />
              ) : null}
              {canRecover &&
              (selectedAdvance.status === 'ACTIVE' ||
                selectedAdvance.status === 'DISBURSED' ||
                selectedAdvance.status === 'PARTIALLY_RECOVERED') ? (
                <ClayButton
                  title={t('opsAdvRecoverBtn')}
                  variant="primary"
                  size="sm"
                  disabled={isOffline || workflowMutation.isPending}
                  onPress={() => workflowMutation.mutate('RECOVER')}
                />
              ) : null}
            </View>
          </View>
        ) : null}
      </ClayCard>

      <OperationConfirmModal
        visible={confirmOp !== null}
        title={confirmOp === 'APPROVE' ? t('opsAdvApproveBtn') : t('opsAdvRejectBtn')}
        message={`${selectedAdvance?.customerName || ''} · ${formatInrCurrency(
          selectedAdvance?.amount ?? 0
        )}`}
        confirmVariant={confirmOp === 'REJECT' ? 'danger' : 'primary'}
        loading={workflowMutation.isPending}
        onCancel={() => setConfirmOp(null)}
        onConfirm={() => {
          if (confirmOp) workflowMutation.mutate(confirmOp);
        }}
      />
    </>
  );
};
