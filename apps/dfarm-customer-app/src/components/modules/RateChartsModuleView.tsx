import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClayBadge, ClayButton, ClayCard, ClayInput } from '../../design-system';
import {
  OfflineSensitiveNoticeBanner,
  OperationConfirmModal,
  OperationFeedbackBanner,
  useBusinessOnlineStatus,
} from '../BusinessOperationFeedback';
import {
  canApproveRateChart,
  canCreateRateChart,
  canPublishRateChart,
  canSubmitRateChart,
} from '../../features/auth/unified/permissions';
import type {
  RateChartReadItem,
  StaffModuleQueryGates,
  StaffModuleSession,
} from '../../features/dashboard/useStaffModuleData';
import {
  formatLocalizedCurrency,
  formatLocalizedRatePerUnit,
} from '../../features/i18n/formatters';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import {
  dairyBusinessService,
  type MilkRatePreviewResult,
} from '../../services/dairy-business.service';
import { extractApiErrorMessage } from '../../utils/apiError';
import { moduleSharedStyles as s } from './moduleStyles';

export interface RateChartsModuleViewProps {
  session: StaffModuleSession;
  gates: StaffModuleQueryGates;
  rateChartsQuery: {
    data?: RateChartReadItem[];
    isLoading: boolean;
    isError: boolean;
    refetch: () => Promise<unknown>;
  };
  LoadingView: React.ReactNode;
  ErrorView: (onRetry: () => void) => React.ReactNode;
}

export const RateChartsModuleView: React.FC<RateChartsModuleViewProps> = ({
  session,
  gates,
  rateChartsQuery,
  LoadingView,
  ErrorView,
}) => {
  const { locale, t } = useCustomerTranslation();
  const qc = useQueryClient();
  const { isOffline } = useBusinessOnlineStatus();
  const perms = session?.permissions;

  const canCreate = canCreateRateChart(perms);
  const canSubmit = canSubmitRateChart(perms);
  const canApprove = canApproveRateChart(perms);
  const canPublish = canPublishRateChart(perms);
  const scopedCenterId = gates.dataScope.isOrganizationWide
    ? session?.centerId || null
    : gates.dataScope.verifiedCenterId;

  const [selectedChart, setSelectedChart] = useState<RateChartReadItem | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    type: 'APPROVE' | 'ACTIVATE';
    versionOrChartId: string;
    label: string;
  } | null>(null);

  // Rate Calculator Preview state
  const [calcCategory, setCalcCategory] = useState<'COW' | 'BUFFALO'>('COW');
  const [calcFat, setCalcFat] = useState('4.5');
  const [calcSnf, setCalcSnf] = useState('8.5');
  const [calcQty, setCalcQty] = useState('10');
  const [calcPreview, setCalcPreview] = useState<MilkRatePreviewResult | null>(null);

  // New Draft state
  const [draftTitle, setDraftTitle] = useState('');
  const [draftCat, setDraftCat] = useState<'COW' | 'BUFFALO'>('COW');
  const [draftBaseRate, setDraftBaseRate] = useState('42');

  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedVersionId = selectedChart?.versionId || null;

  const mcQuery = useQuery({
    queryKey: ['staff-mod-measurement-config', session?.dairyId, scopedCenterId || 'ORG_WIDE'],
    enabled: Boolean(session?.token && session?.dairyId && !isOffline),
    staleTime: 60_000,
    queryFn: () => dairyBusinessService.getDairyMeasurementConfig(session!.dairyId!, scopedCenterId),
  });
  const effectiveAxesMode = mcQuery.data?.pricingAxesMode || 'FAT_SNF';

  const cellsQuery = useQuery({
    queryKey: ['phase6-rate-cells', session?.dairyId, selectedVersionId],
    enabled: Boolean(
      session?.token && gates.canQueryRateCharts && selectedVersionId && !isOffline
    ),
    staleTime: 60_000,
    queryFn: () => dairyBusinessService.getRateChartVersionCells(selectedVersionId as string),
  });

  const refreshCharts = async () => {
    await qc.invalidateQueries({ queryKey: ['staff-mod-rate-charts'] });
  };

  const previewMutation = useMutation({
    mutationFn: () => {
      const fat = Number(calcFat);
      const snf = calcSnf.trim() ? Number(calcSnf) : null;
      const qty = Number(calcQty);
      if (!Number.isFinite(fat) || fat <= 0) throw new Error(t('opsMilkFatLabel'));
      if (!Number.isFinite(qty) || qty <= 0) throw new Error(t('opsMilkQuantityLitersLabel'));
      return dairyBusinessService.previewMilkRate({
        milkCategory: calcCategory,
        fatPercentage: fat,
        snfPercentage: effectiveAxesMode === 'FAT_ONLY' ? null : snf,
        weightLiters: qty,
        centerId: scopedCenterId,
      });
    },
    onSuccess: (res) => {
      setErrorMsg(null);
      setCalcPreview(res);
    },
    onError: (err: any) => {
      setErrorMsg(extractApiErrorMessage(err, t('modShellErrorTitle')));
    },
  });

  const createDraftMutation = useMutation({
    mutationFn: () => {
      const base = Number(draftBaseRate);
      if (draftTitle.trim().length < 3) throw new Error(t('opsRateChartNameLabel'));
      if (!Number.isFinite(base) || base <= 0) throw new Error(t('opsRateBaseRateLabel'));
      const isFatOnly = effectiveAxesMode === 'FAT_ONLY';
      return dairyBusinessService.createRateChartDraft({
        title: draftTitle.trim(),
        milkCategory: draftCat,
        axesMode: effectiveAxesMode,
        baseRatePerLiter: base,
        baseFat: draftCat === 'BUFFALO' ? 6.0 : 3.5,
        baseSnf: isFatOnly ? null : draftCat === 'BUFFALO' ? 9.0 : 8.5,
        fatFactor: draftCat === 'BUFFALO' ? 5.5 : 4.2,
        snfFactor: isFatOnly ? 0 : draftCat === 'BUFFALO' ? 2.1 : 1.8,
        centerId: scopedCenterId,
      });
    },
    onSuccess: async (res) => {
      setErrorMsg(null);
      setSuccessMsg(res.message);
      setDraftTitle('');
      await refreshCharts();
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(extractApiErrorMessage(err, t('modShellErrorTitle')));
    },
  });

  const submitMutation = useMutation({
    mutationFn: (versionId: string) => dairyBusinessService.submitRateChartVersion(versionId),
    onSuccess: async (res) => {
      setErrorMsg(null);
      setSuccessMsg(res.message);
      await refreshCharts();
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(extractApiErrorMessage(err, t('modShellErrorTitle')));
    },
  });

  const approveOrActivateMutation = useMutation({
    mutationFn: async () => {
      if (!confirmAction) return;
      if (confirmAction.type === 'APPROVE') {
        return dairyBusinessService.approveRateChartVersion(confirmAction.versionOrChartId);
      }
      return dairyBusinessService.activateRateChart(confirmAction.versionOrChartId);
    },
    onSuccess: async (res) => {
      setConfirmAction(null);
      setErrorMsg(null);
      if (res?.message) setSuccessMsg(res.message);
      await refreshCharts();
    },
    onError: (err: any) => {
      setConfirmAction(null);
      setSuccessMsg(null);
      setErrorMsg(extractApiErrorMessage(err, t('modShellErrorTitle')));
    },
  });

  const charts = rateChartsQuery.data || [];
  const mismatchedCharts = charts.filter((c) => {
    const status = String(c.versionStatus || '').toUpperCase();
    return (c.isActive || status === 'ACTIVE' || status === 'PUBLISHED') && c.axesMode && c.axesMode !== effectiveAxesMode;
  });

  return (
    <>
      <OfflineSensitiveNoticeBanner />
      <OperationFeedbackBanner
        successMessage={successMsg}
        errorMessage={
          errorMsg ||
          (mismatchedCharts.length > 0
            ? `Active ${mismatchedCharts[0].milkCategory} rate chart uses '${mismatchedCharts[0].axesMode}' axes, which mismatches dairy rate-matching configuration '${effectiveAxesMode}'.`
            : null)
        }
        onDismiss={() => {
          setSuccessMsg(null);
          setErrorMsg(null);
        }}
      />

      {/* Active Rate Charts List & Governance Actions */}
      <ClayCard variant="raised" style={s.sectionCard}>
        <View style={s.rowBetween}>
          <Text style={s.sectionTitle}>{t('modRatesOverviewTitle')}</Text>
          <ClayBadge
            label={
              gates.dataScope.isOrganizationWide
                ? t('modShellScopeOrgWide')
                : t('modShellScopeCenterBound')
            }
            variant="forest"
          />
        </View>
        {!gates.canQueryRateCharts ? (
          <Text style={s.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
        ) : rateChartsQuery.isLoading ? (
          LoadingView
        ) : rateChartsQuery.isError ? (
          ErrorView(() => rateChartsQuery.refetch())
        ) : charts.length === 0 ? (
          <Text style={s.mutedBody}>{t('modRatesEmptyCharts')}</Text>
        ) : (
          charts.map((chart) => {
            const targetId = chart.versionId || chart.chartId;
            const isSel =
              selectedChart?.chartId === chart.chartId &&
              selectedChart?.versionNumber === chart.versionNumber;
            return (
              <Pressable
                key={`${chart.chartId}-${chart.versionId ?? chart.versionNumber ?? 0}`}
                onPress={() => setSelectedChart(chart)}
                style={[s.listRow, isSel && s.listRowSelected]}
              >
                <View style={s.listRowMain}>
                  <Text style={s.rowTitle}>{chart.name}</Text>
                  <Text style={s.rowMeta}>
                    {chart.milkCategory} · {chart.pricingType}
                    {chart.versionNumber !== null ? ` · v${chart.versionNumber}` : ''}
                    {chart.baseRate !== null
                      ? ` · ${t('modRatesBaseRateLabel')}: ${formatLocalizedCurrency(
                          chart.baseRate,
                          locale,
                          { decimals: 2 }
                        )}`
                      : ''}
                  </Text>
                </View>
                <View style={s.rowRightCol}>
                  <ClayBadge
                    label={chart.isActive ? 'ACTIVE' : chart.versionStatus}
                    variant={
                      chart.versionStatus === 'APPROVED' || chart.isActive ? 'success' : 'pending'
                    }
                  />
                  {canSubmit && chart.versionStatus === 'DRAFT' && chart.versionId ? (
                    <ClayButton
                      title={t('opsRateSubmitBtn')}
                      onPress={() => submitMutation.mutate(targetId)}
                      variant="outline"
                      size="sm"
                      disabled={isOffline || submitMutation.isPending}
                    />
                  ) : null}
                  {canApprove && chart.versionStatus === 'SUBMITTED' && chart.versionId ? (
                    <ClayButton
                      title={t('opsRateApproveBtn')}
                      onPress={() =>
                        setConfirmAction({
                          type: 'APPROVE',
                          versionOrChartId: targetId,
                          label: chart.name,
                        })
                      }
                      variant="secondary"
                      size="sm"
                      disabled={isOffline}
                    />
                  ) : null}
                  {canPublish && chart.versionStatus === 'APPROVED' && !chart.isActive ? (
                    <ClayButton
                      title={t('opsRateActivateBtn')}
                      onPress={() =>
                        setConfirmAction({
                          type: 'ACTIVATE',
                          versionOrChartId: targetId,
                          label: chart.name,
                        })
                      }
                      variant="primary"
                      size="sm"
                      disabled={isOffline}
                    />
                  ) : null}
                </View>
              </Pressable>
            );
          })
        )}
      </ClayCard>

      {/* Matrix Rate Cells Preview */}
      {selectedChart && (cellsQuery.data || []).length > 0 ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>
            {t('opsRateCellsTitle')} · {selectedChart.name}
          </Text>
          {(cellsQuery.data || []).slice(0, 12).map((cell, idx) => (
            <View key={`cell-${idx}`} style={s.listRow}>
              <Text style={s.rowMeta}>
                FAT {cell.fatPercentage}%
                {cell.snfPercentage !== null ? ` · SNF ${cell.snfPercentage}%` : ''}
                {cell.degreeValue !== null ? ` · CLR ${cell.degreeValue}` : ''}
              </Text>
              <Text style={s.rowAmount}>
                {formatLocalizedRatePerUnit(cell.ratePerLiter, 'LITER', locale)}
              </Text>
            </View>
          ))}
        </ClayCard>
      ) : null}

      {/* Live Rate Calculator Preview */}
      {gates.canQueryRateCharts ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>{t('opsRatePreviewTitle')}</Text>
          <View style={s.chipRow}>
            {(['COW', 'BUFFALO'] as const).map((cat) => (
              <Pressable
                key={cat}
                onPress={() => setCalcCategory(cat)}
                style={[s.pill, calcCategory === cat && s.pillActive]}
              >
                <Text style={[s.pillText, calcCategory === cat && s.pillTextActive]}>
                  {cat === 'COW' ? t('opsMilkCategoryCow') : t('opsMilkCategoryBuffalo')}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={s.fieldRow}>
            <View style={s.fieldHalf}>
              <ClayInput
                label={t('opsMilkFatLabel')}
                value={calcFat}
                onChangeText={setCalcFat}
                keyboardType="decimal-pad"
              />
            </View>
            {effectiveAxesMode !== 'FAT_ONLY' ? (
              <View style={s.fieldHalf}>
                <ClayInput
                  label={t('opsMilkSnfLabel')}
                  value={calcSnf}
                  onChangeText={setCalcSnf}
                  keyboardType="decimal-pad"
                />
              </View>
            ) : null}
            <View style={s.fieldHalf}>
              <ClayInput
                label={t('opsMilkQuantityLitersLabel')}
                value={calcQty}
                onChangeText={setCalcQty}
                keyboardType="decimal-pad"
              />
            </View>
          </View>
          {calcPreview ? (
            <View style={s.previewBox}>
              <Text style={s.previewText}>
                {t('opsMilkPreviewBox', {
                  rate: formatLocalizedRatePerUnit(calcPreview.ratePerLiter, 'LITER', locale),
                  total: formatLocalizedCurrency(calcPreview.totalAmount, locale, { decimals: 2 }),
                })}
              </Text>
            </View>
          ) : null}
          <ClayButton
            title={previewMutation.isPending ? t('opsProcessingLabel') : t('opsMilkPreviewRateBtn')}
            onPress={() => previewMutation.mutate()}
            variant="outline"
            size="md"
            disabled={isOffline || previewMutation.isPending}
          />
        </ClayCard>
      ) : null}

      {/* Create Draft Rate Chart */}
      {canCreate ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>{t('opsRateDraftTitle')}</Text>
          <ClayInput
            label={t('opsRateChartNameLabel')}
            value={draftTitle}
            onChangeText={setDraftTitle}
            placeholder="Monsoon Cow Matrix 2026"
          />
          <View style={s.chipRow}>
            {(['COW', 'BUFFALO'] as const).map((cat) => (
              <Pressable
                key={cat}
                onPress={() => setDraftCat(cat)}
                style={[s.pill, draftCat === cat && s.pillActive]}
              >
                <Text style={[s.pillText, draftCat === cat && s.pillTextActive]}>
                  {cat === 'COW' ? t('opsMilkCategoryCow') : t('opsMilkCategoryBuffalo')}
                </Text>
              </Pressable>
            ))}
          </View>
          <ClayInput
            label={t('opsRateBaseRateLabel')}
            value={draftBaseRate}
            onChangeText={setDraftBaseRate}
            keyboardType="decimal-pad"
            placeholder="42"
          />
          <ClayButton
            title={createDraftMutation.isPending ? t('opsProcessingLabel') : t('opsRateCreateDraftBtn')}
            onPress={() => createDraftMutation.mutate()}
            variant="primary"
            size="md"
            disabled={isOffline || createDraftMutation.isPending}
          />
        </ClayCard>
      ) : null}

      <OperationConfirmModal
        visible={Boolean(confirmAction)}
        title={
          confirmAction?.type === 'APPROVE'
            ? t('opsRateApproveBtn')
            : t('opsRateActivateBtn')
        }
        message={confirmAction?.label || ''}
        confirmLabel={t('opsConfirmBtn')}
        confirmVariant="primary"
        loading={approveOrActivateMutation.isPending}
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => approveOrActivateMutation.mutate()}
      />
    </>
  );
};
