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
  canAccessStaffModule,
  canApproveCustomers,
  canRejectCustomers,
  canUpdateCustomers,
} from '../../features/auth/unified/permissions';
import type { StaffModuleQueryGates, StaffModuleSession } from '../../features/dashboard/useStaffModuleData';
import type { PendingCustomersOverview } from '../../features/dashboard/useRoleHomeData';
import { dairyBusinessService } from '../../services/dairy-business.service';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import { moduleSharedStyles as s } from './moduleStyles';

export interface FarmersModuleViewProps {
  session: StaffModuleSession;
  gates: StaffModuleQueryGates;
  scopeSubtitle: string;
  farmerSearch: string;
  onChangeFarmerSearch: (val: string) => void;
  directoryQuery: {
    data?: Array<{
      id: string;
      farmerCode: string;
      fullName: string;
      maskedPhone: string | null;
      status: string;
      centerId: string | null;
      centerName: string | null;
    }>;
    isLoading: boolean;
    isError: boolean;
    refetch: () => Promise<unknown>;
  };
  pendingQuery: {
    data?: PendingCustomersOverview;
    isLoading: boolean;
    isError: boolean;
    refetch: () => Promise<unknown>;
  };
  navigateGuarded: (route: string) => void;
  LoadingView: React.ReactNode;
  ErrorView: (onRetry: () => void) => React.ReactNode;
  ScopeRestrictedPendingView: React.ReactNode;
  PermRestrictedPendingView: React.ReactNode;
}

export const FarmersModuleView: React.FC<FarmersModuleViewProps> = ({
  session,
  gates,
  scopeSubtitle,
  farmerSearch,
  onChangeFarmerSearch,
  directoryQuery,
  pendingQuery,
  navigateGuarded,
  LoadingView,
  ErrorView,
  ScopeRestrictedPendingView,
  PermRestrictedPendingView,
}) => {
  const { t } = useCustomerTranslation();
  const qc = useQueryClient();
  const { isOffline } = useBusinessOnlineStatus();
  const perms = session?.permissions;

  const canApprove = canApproveCustomers(perms);
  const canReject = canRejectCustomers(perms);
  const canUpdate = canUpdateCustomers(perms);
  const canReadDetail = gates.canQueryCustomerDirectory && !isOffline;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedSource, setSelectedSource] = useState<'DIR' | 'PENDING'>('DIR');
  const [customCode, setCustomCode] = useState('');
  const [actionReason, setActionReason] = useState('');
  const [editName, setEditName] = useState('');
  const [editVillage, setEditVillage] = useState('');
  const [editCow, setEditCow] = useState(true);
  const [editBuffalo, setEditBuffalo] = useState(false);
  const [feedbackSuccess, setFeedbackSuccess] = useState<string | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<
    null | 'APPROVE' | 'REJECT' | 'SUSPEND' | 'REACTIVATE'
  >(null);

  const detailQuery = useQuery({
    queryKey: ['phase6-farmer-detail', session?.dairyId, selectedId],
    enabled: Boolean(selectedId && canReadDetail),
    staleTime: 15_000,
    queryFn: async () => {
      const detail = await dairyBusinessService.getCustomerDetail(selectedId!);
      setEditName(detail.fullName);
      setEditVillage(detail.village || '');
      setEditCow(detail.categories.includes('COW'));
      setEditBuffalo(detail.categories.includes('BUFFALO'));
      return detail;
    },
  });

  const invalidateFarmers = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['staff-mod-customers'] }),
      qc.invalidateQueries({ queryKey: ['staff-mod-pending-customers'] }),
      qc.invalidateQueries({ queryKey: ['phase6-farmer-detail', session?.dairyId, selectedId] }),
      qc.invalidateQueries({ queryKey: ['staff-dashboard-metrics'] }),
    ]);
  };

  const lifecycleMutation = useMutation({
    mutationFn: async (
      op:
        | { kind: 'APPROVE' }
        | { kind: 'REJECT' }
        | { kind: 'SUSPEND' }
        | { kind: 'REACTIVATE' }
        | { kind: 'UPDATE' }
    ) => {
      if (!selectedId) throw new Error(t('opsSelectItemLabel'));
      if (op.kind === 'APPROVE') {
        return dairyBusinessService.approveCustomer(selectedId, {
          farmerCode: customCode.trim() || undefined,
        });
      }
      if (op.kind === 'REJECT') {
        if (actionReason.trim().length < 3) throw new Error(t('opsReasonLabel'));
        return dairyBusinessService.rejectCustomer(selectedId, actionReason.trim());
      }
      if (op.kind === 'SUSPEND') {
        return dairyBusinessService.suspendCustomer(
          selectedId,
          actionReason.trim() || 'Suspended by dairy staff'
        );
      }
      if (op.kind === 'REACTIVATE') {
        return dairyBusinessService.reactivateCustomer(selectedId);
      }
      const cats: Array<'COW' | 'BUFFALO'> = [];
      if (editCow) cats.push('COW');
      if (editBuffalo) cats.push('BUFFALO');
      if (cats.length === 0) cats.push('COW');
      return dairyBusinessService.updateCustomerProfile(selectedId, {
        fullName: editName.trim() || undefined,
        village: editVillage.trim() || undefined,
        permittedCategories: cats,
      });
    },
    onSuccess: async (res) => {
      setConfirmAction(null);
      setActionReason('');
      setCustomCode('');
      setFeedbackError(null);
      setFeedbackSuccess(res.message);
      await invalidateFarmers();
    },
    onError: (err: any) => {
      setConfirmAction(null);
      setFeedbackSuccess(null);
      setFeedbackError(err?.message || t('modShellErrorTitle'));
    },
  });

  const directory = directoryQuery.data || [];
  const pendingData = pendingQuery.data;
  const detail = detailQuery.data;

  const isPendingTarget =
    selectedSource === 'PENDING' ||
    detail?.registrationStatus === 'PENDING_APPROVAL' ||
    detail?.status === 'PENDING_APPROVAL' ||
    detail?.status === 'PENDING';

  return (
    <>
      <OfflineSensitiveNoticeBanner />
      <OperationFeedbackBanner
        successMessage={feedbackSuccess}
        errorMessage={feedbackError}
        onDismiss={() => {
          setFeedbackSuccess(null);
          setFeedbackError(null);
        }}
      />

      <ClayCard variant="raised" style={s.sectionCard}>
        <View style={s.rowBetween}>
          <Text style={s.sectionTitle}>{t('modFarmersDirectoryTitle')}</Text>
          <ClayBadge label={`${directory.length}`} variant="forest" />
        </View>
        <ClayInput
          value={farmerSearch}
          onChangeText={onChangeFarmerSearch}
          placeholder={t('modFarmersSearchPlaceholder')}
          accessibilityLabel={t('modFarmersSearchPlaceholder')}
        />

        {!gates.canQueryCustomerDirectory ? (
          <Text style={s.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
        ) : directoryQuery.isLoading ? (
          LoadingView
        ) : directoryQuery.isError ? (
          ErrorView(() => void directoryQuery.refetch())
        ) : directory.length === 0 ? (
          <Text style={s.mutedBody}>{t('modFarmersEmptyDirectory')}</Text>
        ) : (
          directory.map((farmer) => {
            const selected = selectedId === farmer.id;
            return (
              <Pressable
                key={farmer.id}
                onPress={() => {
                  setSelectedId(farmer.id);
                  setSelectedSource('DIR');
                  setFeedbackError(null);
                }}
                style={[s.listRow, selected && s.listRowSelected]}
              >
                <View style={s.listRowMain}>
                  <Text style={s.rowTitle}>
                    {farmer.fullName} ({farmer.farmerCode})
                  </Text>
                  <Text style={s.rowMeta}>
                    {farmer.maskedPhone
                      ? `${t('modFarmersMaskedPhoneLabel')}: ${farmer.maskedPhone}`
                      : scopeSubtitle}
                    {farmer.centerName ? ` · ${farmer.centerName}` : ''}
                  </Text>
                </View>
                <ClayBadge
                  label={farmer.status}
                  variant={
                    farmer.status === 'APPROVED' || farmer.status === 'ACTIVE'
                      ? 'success'
                      : 'pending'
                  }
                />
              </Pressable>
            );
          })
        )}
      </ClayCard>

      {selectedId ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <View style={s.rowBetween}>
            <Text style={s.sectionTitle}>{t('opsFarmerSelectedTitle')}</Text>
            <ClayButton
              title={t('opsCloseBtn')}
              variant="outline"
              size="sm"
              onPress={() => setSelectedId(null)}
            />
          </View>
          {detailQuery.isLoading ? (
            LoadingView
          ) : detailQuery.isError ? (
            ErrorView(() => void detailQuery.refetch())
          ) : detail ? (
            <>
              <Text style={s.rowTitle}>
                {detail.fullName} ({detail.farmerCode})
              </Text>
              <Text style={s.rowMeta}>
                {t('opsFarmerCenterLabel', {
                  center: detail.centerName || scopeSubtitle,
                })}
                {detail.maskedPhone ? ` · ${detail.maskedPhone}` : ''}
              </Text>
              <View style={s.chipRow}>
                <ClayBadge
                  label={t('opsFarmerBiometricTag', {
                    status: detail.isBiometricEnrolled
                      ? t('modIdentityReadyBadge')
                      : t('modIdentityPendingBadge'),
                  })}
                  variant={detail.isBiometricEnrolled ? 'success' : 'brass'}
                />
                <ClayBadge label={detail.status} variant="sage" />
              </View>

              {canApprove && isPendingTarget ? (
                <>
                  <ClayInput
                    label={t('opsFarmerCodeOptLabel')}
                    value={customCode}
                    onChangeText={setCustomCode}
                    placeholder="F-1042"
                  />
                  <ClayInput
                    label={t('opsReasonLabel')}
                    value={actionReason}
                    onChangeText={setActionReason}
                    placeholder={t('opsReasonLabel')}
                  />
                  <View style={s.actionRow}>
                    <ClayButton
                      title={t('opsFarmerApproveBtn')}
                      variant="primary"
                      size="sm"
                      disabled={isOffline || lifecycleMutation.isPending}
                      onPress={() => setConfirmAction('APPROVE')}
                    />
                    {canReject ? (
                      <ClayButton
                        title={t('opsFarmerRejectBtn')}
                        variant="danger"
                        size="sm"
                        disabled={isOffline || lifecycleMutation.isPending}
                        onPress={() => setConfirmAction('REJECT')}
                      />
                    ) : null}
                  </View>
                </>
              ) : null}

              {canUpdate && !isPendingTarget ? (
                <>
                  <View style={s.fieldRow}>
                    <View style={s.fieldHalf}>
                      <ClayInput
                        label={t('opsFarmerNameLabel')}
                        value={editName}
                        onChangeText={setEditName}
                      />
                    </View>
                    <View style={s.fieldHalf}>
                      <ClayInput
                        label={t('opsFarmerVillageLabel')}
                        value={editVillage}
                        onChangeText={setEditVillage}
                      />
                    </View>
                  </View>
                  <Text style={s.rowMeta}>{t('opsFarmerCategoriesLabel')}</Text>
                  <View style={s.chipRow}>
                    <Pressable
                      onPress={() => setEditCow((v) => !v)}
                      style={[s.pill, editCow && s.pillActive]}
                    >
                      <Text style={[s.pillText, editCow && s.pillTextActive]}>
                        {t('opsMilkCategoryCow')}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setEditBuffalo((v) => !v)}
                      style={[s.pill, editBuffalo && s.pillActive]}
                    >
                      <Text style={[s.pillText, editBuffalo && s.pillTextActive]}>
                        {t('opsMilkCategoryBuffalo')}
                      </Text>
                    </Pressable>
                  </View>
                  <ClayInput
                    label={t('opsReasonLabel')}
                    value={actionReason}
                    onChangeText={setActionReason}
                  />
                  <View style={s.actionRow}>
                    <ClayButton
                      title={t('opsFarmerSaveEditBtn')}
                      variant="primary"
                      size="sm"
                      disabled={isOffline || lifecycleMutation.isPending}
                      onPress={() => lifecycleMutation.mutate({ kind: 'UPDATE' })}
                    />
                    {detail.status === 'SUSPENDED' ? (
                      <ClayButton
                        title={t('opsFarmerReactivateBtn')}
                        variant="secondary"
                        size="sm"
                        disabled={isOffline || lifecycleMutation.isPending}
                        onPress={() => setConfirmAction('REACTIVATE')}
                      />
                    ) : (
                      <ClayButton
                        title={t('opsFarmerSuspendBtn')}
                        variant="danger"
                        size="sm"
                        disabled={isOffline || lifecycleMutation.isPending}
                        onPress={() => setConfirmAction('SUSPEND')}
                      />
                    )}
                  </View>
                </>
              ) : null}
            </>
          ) : null}
        </ClayCard>
      ) : null}

      {!gates.dataScope.isOrganizationWide ? (
        ScopeRestrictedPendingView
      ) : !gates.canQueryPendingCustomers ? (
        PermRestrictedPendingView
      ) : (
        <ClayCard variant="raised" style={s.sectionCard}>
          <View style={s.rowBetween}>
            <Text style={s.sectionTitle}>{t('modFarmersPendingSectionTitle')}</Text>
            <ClayBadge label={`${pendingData?.count ?? 0}`} variant="brass" />
          </View>
          {pendingQuery.isLoading ? (
            LoadingView
          ) : pendingQuery.isError ? (
            ErrorView(() => void pendingQuery.refetch())
          ) : !pendingData || pendingData.items.length === 0 ? (
            <Text style={s.mutedBody}>{t('roleHomeRegQueueEmpty')}</Text>
          ) : (
            pendingData.items.map((item) => {
              const selected = selectedId === item.id;
              return (
                <Pressable
                  key={item.id}
                  onPress={() => {
                    setSelectedId(item.id);
                    setSelectedSource('PENDING');
                    setFeedbackError(null);
                  }}
                  style={[s.listRow, selected && s.listRowSelected]}
                >
                  <View style={s.listRowMain}>
                    <Text style={s.rowTitle}>{item.fullName}</Text>
                    <Text style={s.rowMeta}>
                      {item.farmerCode || 'PENDING'}
                      {item.phoneMasked ? ` · ${item.phoneMasked}` : ''}
                      {item.centerName ? ` · ${item.centerName}` : ''}
                    </Text>
                  </View>
                  <ClayBadge label={item.status} variant="pending" />
                </Pressable>
              );
            })
          )}
        </ClayCard>
      )}

      {canAccessStaffModule(perms, 'biometrics-rfid') ? (
        <ClayButton
          title={t('modFarmersOpenBiometrics')}
          onPress={() => navigateGuarded('/(staff)/module/biometrics-rfid')}
          variant="outline"
          size="md"
        />
      ) : null}

      <OperationConfirmModal
        visible={confirmAction !== null}
        title={
          confirmAction === 'APPROVE'
            ? t('opsFarmerApproveBtn')
            : confirmAction === 'REJECT'
            ? t('opsFarmerRejectBtn')
            : confirmAction === 'SUSPEND'
            ? t('opsFarmerSuspendBtn')
            : t('opsFarmerReactivateBtn')
        }
        message={`${detail?.fullName || ''} (${detail?.farmerCode || ''})`}
        confirmVariant={
          confirmAction === 'REJECT' || confirmAction === 'SUSPEND' ? 'danger' : 'primary'
        }
        loading={lifecycleMutation.isPending}
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => {
          if (confirmAction) {
            lifecycleMutation.mutate({ kind: confirmAction });
          }
        }}
      />
    </>
  );
};
