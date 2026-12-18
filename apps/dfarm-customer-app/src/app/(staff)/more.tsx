import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
  ClayBadge,
  ClayButton,
  ClayCard,
  ClayInput,
  ClayModal,
} from '../../design-system';
import { ChevronRightIcon } from '../../assets/vectors/DashboardIcons';
import { ConnectedStaffShellHeader } from '../../components/UnifiedStaffShellHeader';
import { renderStaffModuleIcon } from '../../components/StaffShellViews';
import { ContextSwitchModal } from '../../components/ContextSwitchModal';
import { LanguageSelectorBar } from '../../components/LanguageSelectorBar';
import { PrivacyDeletionModal } from '../../components/LegalPrivacyDeletionViews';
import { useAuth } from '../../features/auth/useAuth';
import { useUnifiedAuth } from '../../features/auth/unified/useUnifiedAuth';
import {
  canAccessStaffModule,
  getVisibleStaffModules,
  hasEffectivePermission,
} from '../../features/auth/unified/permissions';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import { customerOperationsService } from '../../services/operations.service';

export default function StaffMoreScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const { availableContexts, logout } = useUnifiedAuth({
    enableContextsQuery: Boolean(session?.token),
  });
  const { t } = useCustomerTranslation();
  const [switchModalOpen, setSwitchModalOpen] = useState(false);
  const [privacyModalOpen, setPrivacyModalOpen] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteSubject, setDeleteSubject] = useState('');
  const [deleteDesc, setDeleteDesc] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteSuccess, setDeleteSuccess] = useState<string | null>(null);

  const permissions = session?.permissions || [];
  const visibleModules = getVisibleStaffModules(permissions);
  const canOpenSupport = canAccessStaffModule(permissions, 'support');
  const canCreateDeletionTicket = hasEffectivePermission(permissions, [
    'helpdesk:create',
    'helpdesk:manage',
    'ledger:read',
  ]);
  const selectableCount = availableContexts?.selectableContexts?.length ?? 1;

  const deletionTicketMutation = useMutation({
    mutationFn: async () => {
      if (deleteSubject.trim().length < 3) {
        throw new Error(t('supportCreateSubjectLabel') + ': min 3');
      }
      if (deleteDesc.trim().length < 5) {
        throw new Error(t('supportCreateDescLabel') + ': min 5');
      }
      return customerOperationsService.createSupportTicket({
        category: 'ACCOUNT_ACCESS',
        priority: 'HIGH',
        subject: deleteSubject.trim(),
        description: deleteDesc.trim(),
      });
    },
    onSuccess: async (tkt) => {
      setDeleteModalOpen(false);
      setDeleteError(null);
      setDeleteSuccess(`#${tkt.ticketNumber}`);
      await queryClient.invalidateQueries({ queryKey: ['staff-support-inbox'] });
    },
    onError: (err: any) => {
      setDeleteError(err?.message || 'Failed to submit deletion request.');
    },
  });

  const openDeletionRequest = () => {
    setDeleteSubject(t('farmerProfDeletePrefillSubject'));
    setDeleteDesc(t('farmerProfDeletePrefillDesc'));
    setDeleteError(null);
    setDeleteModalOpen(true);
  };

  const handleLogout = async () => {
    await logout();
    router.replace('/(auth)/unified-login' as any);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <ConnectedStaffShellHeader />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.headingBlock}>
          <Text style={styles.title}>{t('moreTitle')}</Text>
          <Text style={styles.subtitle}>{t('moreSubtitle')}</Text>
        </View>

        <ClayCard variant="raised" style={styles.card}>
          <Text style={styles.sectionTitle}>{t('languageLabel')}</Text>
          <LanguageSelectorBar />
        </ClayCard>

        <ClayCard variant="raised" style={styles.card}>
          <Text style={styles.sectionTitle}>{t('accountSecurityTitle')}</Text>
          <Text style={styles.metaText}>{t('accountSecuritySubtitle')}</Text>
          <ClayButton
            title={t('shellOpenSecurityBtn')}
            variant="outline"
            size="md"
            onPress={() => router.push('/(staff)/security' as any)}
          />
          {canOpenSupport && (
            <ClayButton
              title={t('shellOpenSupportBtn')}
              variant="secondary"
              size="md"
              onPress={() => router.push('/(staff)/support' as any)}
            />
          )}
          {selectableCount > 1 && (
            <ClayButton
              title={t('switchContextAction')}
              variant="brass"
              size="md"
              onPress={() => setSwitchModalOpen(true)}
            />
          )}
        </ClayCard>

        <ClayCard variant="raised" style={styles.card}>
          <Text style={styles.sectionTitle}>{t('shellAuthorizedNavTitle')}</Text>
          <Text style={styles.metaText}>{t('shellAuthorizedNavSubtitle')}</Text>

          {visibleModules.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>{t('shellNoModulesTitle')}</Text>
              <Text style={styles.metaText}>{t('shellNoModulesDesc')}</Text>
            </View>
          ) : (
            <View style={styles.moduleList}>
              {visibleModules.map((mod) => (
                <Pressable
                  key={mod.id}
                  onPress={() => router.push(mod.route as any)}
                  style={({ pressed }) => [styles.moduleRow, pressed && styles.moduleRowPressed]}
                >
                  <View style={styles.moduleIcon}>{renderStaffModuleIcon(mod.id, 22)}</View>
                  <View style={styles.moduleCopy}>
                    <Text style={styles.moduleTitle}>{t(mod.titleKey)}</Text>
                    <Text style={styles.moduleSub} numberOfLines={2}>
                      {t(mod.subtitleKey)}
                    </Text>
                  </View>
                  {mod.phaseStatus === 'GATE_4_5_SHELL' && (
                    <ClayBadge label="4.5" variant="sage" />
                  )}
                  <ChevronRightIcon size={16} color={DFARM_COLORS.muted} />
                </Pressable>
              ))}
            </View>
          )}
        </ClayCard>

        <ClayCard variant="raised" style={styles.card}>
          <Text style={styles.sectionTitle}>{t('staffPermissionsHeading')}</Text>
          <View style={styles.permWrap}>
            {permissions.length > 0 ? (
              permissions.map((perm) => (
                <View key={perm} style={styles.permChip}>
                  <Text style={styles.permText}>{perm}</Text>
                </View>
              ))
            ) : (
              <Text style={styles.metaText}>{t('shellNoModulesDesc')}</Text>
            )}
          </View>
        </ClayCard>

        <ClayCard variant="raised" style={styles.card}>
          <Text style={styles.sectionTitle}>{t('farmerProfPrivacySectionTitle')}</Text>
          <Text style={styles.metaText}>{t('farmerProfPrivacySummaryBody')}</Text>
          {deleteSuccess ? (
            <ClayBadge label={deleteSuccess} variant="success" />
          ) : null}
          <ClayButton
            title={t('farmerProfPrivacyPolicyBtn')}
            variant="outline"
            size="md"
            onPress={() => setPrivacyModalOpen(true)}
          />
          {canCreateDeletionTicket ? (
            <ClayButton
              title={t('farmerProfDeleteAccountBtn')}
              variant="secondary"
              size="md"
              onPress={openDeletionRequest}
            />
          ) : null}
        </ClayCard>

        <ClayButton
          title={t('logoutBtnLabel')}
          variant="danger"
          size="lg"
          onPress={handleLogout}
        />
      </ScrollView>

      <PrivacyDeletionModal
        visible={privacyModalOpen}
        onClose={() => setPrivacyModalOpen(false)}
        onRequestInAppDeletion={canCreateDeletionTicket ? openDeletionRequest : undefined}
      />

      <ClayModal
        visible={deleteModalOpen}
        onClose={() => setDeleteModalOpen(false)}
        title={t('farmerProfDeleteAccountBtn')}
        subtitle={t('supportCreateSubtitle')}
      >
        <View style={{ gap: 12 }}>
          <ClayInput
            label={t('supportCreateSubjectLabel')}
            value={deleteSubject}
            onChangeText={setDeleteSubject}
          />
          <ClayInput
            label={t('supportCreateDescLabel')}
            value={deleteDesc}
            onChangeText={setDeleteDesc}
            multiline
          />
          {deleteError ? <Text style={styles.metaText}>{deleteError}</Text> : null}
          <ClayButton
            title={deletionTicketMutation.isPending ? t('commonSubmitting') : t('supportCreateSubmitBtn')}
            loading={deletionTicketMutation.isPending}
            onPress={() => deletionTicketMutation.mutate()}
          />
        </View>
      </ClayModal>

      <ContextSwitchModal
        visible={switchModalOpen}
        onClose={() => setSwitchModalOpen(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: DFARM_COLORS.ivory,
  },
  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 36,
  },
  headingBlock: {
    gap: 2,
  },
  title: {
    ...DFARM_TYPOGRAPHY.h2,
    color: DFARM_COLORS.ink,
  },
  subtitle: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.muted,
  },
  card: {
    gap: 10,
  },
  sectionTitle: {
    ...DFARM_TYPOGRAPHY.h3,
    color: DFARM_COLORS.ink,
  },
  metaText: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.muted,
    lineHeight: 19,
  },
  emptyBox: {
    padding: 12,
    borderRadius: DFARM_RADIUS.sm,
    backgroundColor: DFARM_COLORS.paperMuted,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    gap: 4,
  },
  emptyTitle: {
    ...DFARM_TYPOGRAPHY.bodyLg,
    fontWeight: '700',
    color: DFARM_COLORS.ink,
  },
  moduleList: {
    gap: 4,
  },
  moduleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: DFARM_RADIUS.sm,
    borderBottomWidth: 1,
    borderBottomColor: DFARM_COLORS.rowDivider,
  },
  moduleRowPressed: {
    backgroundColor: DFARM_COLORS.sageSoft,
  },
  moduleIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: DFARM_COLORS.ivory,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moduleCopy: {
    flex: 1,
    minWidth: 0,
  },
  moduleTitle: {
    ...DFARM_TYPOGRAPHY.bodyLg,
    fontWeight: '700',
    color: DFARM_COLORS.ink,
  },
  moduleSub: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.muted,
  },
  permWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  permChip: {
    backgroundColor: DFARM_COLORS.paperMuted,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    borderRadius: DFARM_RADIUS.xs,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  permText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.ink,
    fontWeight: '600',
  },
});
