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
  canApproveBonus,
  canManageBonus,
  canPostBonus,
} from '../../features/auth/unified/permissions';
import { formatInrCurrency } from '../../features/dashboard/useStaffDashboard';
import type {
  BonusPeriodReadItem,
  BonusSummaryReadData,
  StaffModuleQueryGates,
  StaffModuleSession,
} from '../../features/dashboard/useStaffModuleData';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import { dairyBusinessService, type BonusSchemeItem } from '../../services/dairy-business.service';
import { moduleSharedStyles as s } from './moduleStyles';

export interface BonusModuleViewProps {
  session: StaffModuleSession;
  gates: StaffModuleQueryGates;
  isWide: boolean;
  bonusSummaryQuery: {
    data?: BonusSummaryReadData;
    isLoading: boolean;
    isError: boolean;
    refetch: () => Promise<unknown>;
  };
  bonusPeriodsQuery: {
    data?: BonusPeriodReadItem[];
    isLoading: boolean;
    isError: boolean;
    refetch: () => Promise<unknown>;
  };
  LoadingView: React.ReactNode;
  ErrorView: (onRetry: () => void) => React.ReactNode;
  ScopeRestrictedView: React.ReactNode;
}

export const BonusModuleView: React.FC<BonusModuleViewProps> = ({
  session,
  gates,
  isWide,
  bonusSummaryQuery,
  bonusPeriodsQuery,
  LoadingView,
  ErrorView,
  ScopeRestrictedView,
}) => {
  const { t } = useCustomerTranslation();
  const qc = useQueryClient();
  const { isOffline } = useBusinessOnlineStatus();
  const perms = session?.permissions;

  const canManage = canManageBonus(perms);
  const canApprove = canApproveBonus(perms);
  const canPost = canPostBonus(perms);

  const [periodName, setPeriodName] = useState('');
  const [financialYear, setFinancialYear] = useState('2025-26');
  const [startDate, setStartDate] = useState('2025-04-01');
  const [endDate, setEndDate] = useState('2026-03-31');
  const [selectedScheme, setSelectedScheme] = useState<BonusSchemeItem | null>(null);
  const [postModalOpen, setPostModalOpen] = useState(false);

  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const schemesQuery = useQuery({
    queryKey: ['phase6-bonus-schemes', session?.dairyId],
    enabled: Boolean(
      gates.dataScope.isOrganizationWide &&
        session?.token &&
        gates.canQueryBonusSummary &&
        !isOffline
    ),
    staleTime: 30_000,
    queryFn: () => dairyBusinessService.listBonusSchemes(),
  });

  const refreshBonus = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['staff-mod-bonus-periods'] }),
      qc.invalidateQueries({ queryKey: ['staff-mod-bonus-summary'] }),
      qc.invalidateQueries({ queryKey: ['phase6-bonus-schemes'] }),
    ]);
  };

  const createPeriodMutation = useMutation({
    mutationFn: () => {
      if (periodName.trim().length < 3) throw new Error(t('opsBonPeriodNameLabel'));
      return dairyBusinessService.createBonusPeriod({
        name: periodName,
        financialYear,
        startDate,
        endDate,
      });
    },
    onSuccess: async () => {
      setPeriodName('');
      setErrorMsg(null);
      setSuccessMsg(t('opsSuccessTitle'));
      await refreshBonus();
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.message || t('modShellErrorTitle'));
    },
  });

  const schemeMutation = useMutation({
    mutationFn: async (action: 'CALC' | 'SUBMIT' | 'APPROVE' | 'POST') => {
      if (!selectedScheme) throw new Error(t('opsSelectItemLabel'));
      if (action === 'CALC') return dairyBusinessService.calculateBonusScheme(selectedScheme.id);
      if (action === 'SUBMIT') return dairyBusinessService.submitBonusScheme(selectedScheme.id);
      if (action === 'APPROVE') return dairyBusinessService.approveBonusScheme(selectedScheme.id);
      return dairyBusinessService.postBonusSchemeToLedger(selectedScheme.id);
    },
    onSuccess: async () => {
      setPostModalOpen(false);
      setErrorMsg(null);
      setSuccessMsg(t('opsSuccessTitle'));
      await refreshBonus();
    },
    onError: (err: any) => {
      setPostModalOpen(false);
      setSuccessMsg(null);
      setErrorMsg(err?.message || t('modShellErrorTitle'));
    },
  });

  const summary = bonusSummaryQuery.data;
  const periods = bonusPeriodsQuery.data || [];
  const schemes = schemesQuery.data || [];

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
          <Text style={s.sectionTitle}>{t('modBonusOverviewTitle')}</Text>
          <ClayBadge label={t('modShellScopeOrgWide')} variant="forest" />
        </View>
        {!gates.canQueryBonusSummary ? (
          <Text style={s.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
        ) : bonusSummaryQuery.isLoading ? (
          LoadingView
        ) : bonusSummaryQuery.isError ? (
          ErrorView(() => void bonusSummaryQuery.refetch())
        ) : (
          <View style={[s.kpiRow, isWide && s.kpiRowWide]}>
            <View style={s.kpiFlex}>
              <KpiCard
                label={t('modBonusTotalAllocatedLabel')}
                value={formatInrCurrency(summary?.totalAllocatedAmount ?? 0)}
                subtitle={`${t('modBonusPeriodsCountLabel')}: ${
                  summary?.totalPeriodsCount ?? periods.length
                }`}
                tone="brass"
                layout={isWide ? 'row' : 'compact'}
                icon={<RupeeKpiIcon size={22} />}
              />
            </View>
            <View style={s.kpiFlex}>
              <KpiCard
                label={t('modBonusCreditedLabel')}
                value={formatInrCurrency(summary?.postedAmount ?? 0)}
                tone="forest"
                layout={isWide ? 'row' : 'compact'}
                icon={<RupeeKpiIcon size={22} />}
              />
            </View>
          </View>
        )}
      </ClayCard>

      {canManage ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>{t('opsBonNewPeriodTitle')}</Text>
          <View style={s.fieldRow}>
            <View style={s.fieldHalf}>
              <ClayInput
                label={t('opsBonPeriodNameLabel')}
                value={periodName}
                onChangeText={setPeriodName}
                placeholder="FY 2025-26 Annual Bonus"
              />
            </View>
            <View style={s.fieldHalf}>
              <ClayInput
                label={t('opsBonFyLabel')}
                value={financialYear}
                onChangeText={setFinancialYear}
              />
            </View>
            <View style={s.fieldHalf}>
              <ClayInput
                label={t('opsBillStartDateLabel')}
                value={startDate}
                onChangeText={setStartDate}
              />
            </View>
            <View style={s.fieldHalf}>
              <ClayInput
                label={t('opsBillEndDateLabel')}
                value={endDate}
                onChangeText={setEndDate}
              />
            </View>
          </View>
          <ClayButton
            title={
              createPeriodMutation.isPending
                ? t('opsProcessingLabel')
                : t('opsBonCreatePeriodBtn')
            }
            variant="primary"
            size="md"
            disabled={isOffline || createPeriodMutation.isPending}
            loading={createPeriodMutation.isPending}
            onPress={() => createPeriodMutation.mutate()}
          />
        </ClayCard>
      ) : null}

      <ClayCard variant="raised" style={s.sectionCard}>
        <Text style={s.sectionTitle}>{t('opsBonSchemesTitle')}</Text>
        {schemesQuery.isLoading ? (
          LoadingView
        ) : schemes.length === 0 ? (
          <Text style={s.mutedBody}>{t('modBonusEmptyPeriods')}</Text>
        ) : (
          schemes.map((sc) => (
            <Pressable
              key={sc.id}
              onPress={() => setSelectedScheme(sc)}
              style={[s.listRow, selectedScheme?.id === sc.id && s.listRowSelected]}
            >
              <View style={s.listRowMain}>
                <Text style={s.rowTitle}>{sc.name}</Text>
                <Text style={s.rowMeta}>
                  {sc.financialYear} · {sc.calculationModel}
                </Text>
              </View>
              <View style={s.rowRightCol}>
                <Text style={s.rowAmount}>{formatInrCurrency(sc.totalAllocatedAmount)}</Text>
                <ClayBadge
                  label={sc.status}
                  variant={
                    sc.status === 'POSTED' || sc.status === 'APPROVED' ? 'success' : 'brass'
                  }
                />
              </View>
            </Pressable>
          ))
        )}

        {selectedScheme ? (
          <View style={s.previewBox}>
            <Text style={s.subTitle}>
              {selectedScheme.name} · {selectedScheme.status}
            </Text>
            <View style={s.actionRow}>
              {canManage ? (
                <>
                  <ClayButton
                    title={t('opsBonCalcBtn')}
                    variant="outline"
                    size="sm"
                    disabled={isOffline || schemeMutation.isPending}
                    onPress={() => schemeMutation.mutate('CALC')}
                  />
                  <ClayButton
                    title={t('opsBonSubmitBtn')}
                    variant="secondary"
                    size="sm"
                    disabled={isOffline || schemeMutation.isPending}
                    onPress={() => schemeMutation.mutate('SUBMIT')}
                  />
                </>
              ) : null}
              {canApprove && selectedScheme.status === 'SUBMITTED' ? (
                <ClayButton
                  title={t('opsBonApproveBtn')}
                  variant="primary"
                  size="sm"
                  disabled={isOffline || schemeMutation.isPending}
                  onPress={() => schemeMutation.mutate('APPROVE')}
                />
              ) : null}
              {canPost && selectedScheme.status === 'APPROVED' ? (
                <ClayButton
                  title={t('opsBonPostBtn')}
                  variant="primary"
                  size="sm"
                  disabled={isOffline || schemeMutation.isPending}
                  onPress={() => setPostModalOpen(true)}
                />
              ) : null}
            </View>
          </View>
        ) : null}
      </ClayCard>

      <ClayCard variant="raised" style={s.sectionCard}>
        <Text style={s.sectionTitle}>{t('modBonusPeriodsListTitle')}</Text>
        {bonusPeriodsQuery.isLoading ? (
          LoadingView
        ) : periods.length === 0 ? (
          <Text style={s.mutedBody}>{t('modBonusEmptyPeriods')}</Text>
        ) : (
          periods.slice(0, 8).map((p) => (
            <View key={p.id} style={s.listRow}>
              <View style={s.listRowMain}>
                <Text style={s.rowTitle}>{p.name}</Text>
                <Text style={s.rowMeta}>{p.financialYear}</Text>
              </View>
              <View style={s.rowRightCol}>
                <Text style={s.rowAmount}>{formatInrCurrency(p.totalAllocatedAmount)}</Text>
                <ClayBadge label={p.status} variant={p.status === 'CLOSED' ? 'success' : 'brass'} />
              </View>
            </View>
          ))
        )}
      </ClayCard>

      <OperationConfirmModal
        visible={postModalOpen}
        title={t('opsBonPostBtn')}
        message={`${selectedScheme?.name || ''} · ${formatInrCurrency(
          selectedScheme?.totalAllocatedAmount ?? 0
        )}`}
        confirmVariant="primary"
        loading={schemeMutation.isPending}
        onCancel={() => setPostModalOpen(false)}
        onConfirm={() => schemeMutation.mutate('POST')}
      />
    </>
  );
};
