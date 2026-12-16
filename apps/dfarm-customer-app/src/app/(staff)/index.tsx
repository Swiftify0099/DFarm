import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  DFARM_COLORS,
  DFARM_TYPOGRAPHY,
  ClayBadge,
  ClayButton,
  ClayCard,
  CommandTile,
} from '../../design-system';
import { ConnectedStaffShellHeader } from '../../components/UnifiedStaffShellHeader';
import { renderStaffModuleIcon } from '../../components/StaffShellViews';
import { LanguageSelectorBar } from '../../components/LanguageSelectorBar';
import { ContextSwitchModal } from '../../components/ContextSwitchModal';
import { useAuth } from '../../features/auth/useAuth';
import { useUnifiedAuth } from '../../features/auth/unified/useUnifiedAuth';
import {
  canAccessStaffModule,
  getVisibleStaffModules,
  normalizeRoleKey,
} from '../../features/auth/unified/permissions';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';

export default function StaffHomeScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { session } = useAuth();
  const { availableContexts, logout } = useUnifiedAuth({
    enableContextsQuery: Boolean(session?.token),
  });
  const { t } = useCustomerTranslation();
  const [switchModalOpen, setSwitchModalOpen] = useState(false);

  const permissions = session?.permissions || [];
  const visibleModules = getVisibleStaffModules(permissions);
  const canOpenSupport = canAccessStaffModule(permissions, 'support');
  const normRole = normalizeRoleKey(session?.role);
  const isOwnerRole = normRole === 'PRIMARY_DAIRY_ADMIN' || normRole === 'DAIRY_OWNER';
  const selectableCount = availableContexts?.selectableContexts?.length ?? 1;
  const tileColumns = width >= 620 ? 4 : width >= 430 ? 3 : 2;
  const tileWidthPercent = `${Math.floor((100 - (tileColumns - 1) * 3) / tileColumns)}%` as any;

  const handleLogout = async () => {
    await logout();
    router.replace('/(auth)/unified-login' as any);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <ConnectedStaffShellHeader />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.sectionBanner}>
          <ClayBadge label={t('shellWorkspaceEyebrow')} variant="sage" />
        </View>

        {isOwnerRole && (
          <ClayCard variant="brass" decorativeCorner style={styles.ownerNoteCard}>
            <Text style={styles.ownerNoteText}>{t('shellOwnerGate43Note')}</Text>
          </ClayCard>
        )}

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>{t('shellAuthorizedNavTitle')}</Text>
          <Text style={styles.sectionSubtitle}>{t('shellAuthorizedNavSubtitle')}</Text>
        </View>

        {visibleModules.length === 0 ? (
          <ClayCard variant="inset" style={styles.card}>
            <Text style={styles.emptyTitle}>{t('shellNoModulesTitle')}</Text>
            <Text style={styles.metaText}>{t('shellNoModulesDesc')}</Text>
          </ClayCard>
        ) : (
          <View style={styles.grid}>
            {visibleModules.map((mod) => (
              <CommandTile
                key={mod.id}
                title={t(mod.titleKey)}
                tone={mod.tone}
                icon={renderStaffModuleIcon(mod.id, 28)}
                onPress={() => router.push(mod.route as any)}
                style={{ width: tileWidthPercent }}
              />
            ))}
          </View>
        )}

        <ClayCard variant="raised" style={styles.card}>
          <Text style={styles.cardTitle}>{t('accountSecurityTitle')}</Text>
          <Text style={styles.metaText}>{t('accountSecuritySubtitle')}</Text>
          <View style={styles.buttonGroup}>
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
          </View>
        </ClayCard>

        <ClayCard variant="raised" style={styles.card}>
          <Text style={styles.cardTitle}>{t('languageLabel')}</Text>
          <LanguageSelectorBar compact />
          <ClayButton
            title={t('logoutBtnLabel')}
            variant="danger"
            size="md"
            onPress={handleLogout}
            style={{ marginTop: 6 }}
          />
        </ClayCard>
      </ScrollView>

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
    paddingBottom: 32,
  },
  sectionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  ownerNoteCard: {
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  ownerNoteText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontSize: 12,
    color: DFARM_COLORS.brassInk,
    fontWeight: '600',
    lineHeight: 18,
  },
  sectionHeader: {
    gap: 2,
  },
  sectionTitle: {
    ...DFARM_TYPOGRAPHY.h2,
    color: DFARM_COLORS.ink,
  },
  sectionSubtitle: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.muted,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    justifyContent: 'flex-start',
  },
  card: {
    gap: 10,
  },
  cardTitle: {
    ...DFARM_TYPOGRAPHY.h3,
    color: DFARM_COLORS.ink,
  },
  emptyTitle: {
    ...DFARM_TYPOGRAPHY.h3,
    color: DFARM_COLORS.ink,
  },
  metaText: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.muted,
    lineHeight: 19,
  },
  buttonGroup: {
    gap: 8,
  },
});
