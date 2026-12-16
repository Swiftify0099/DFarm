import React from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
  ClayBadge,
  ClayButton,
  ClayCard,
} from '../../../design-system';
import { ConnectedStaffShellHeader } from '../../../components/UnifiedStaffShellHeader';
import { renderStaffModuleIcon, StaffAccessDeniedView } from '../../../components/StaffShellViews';
import { useAuth } from '../../../features/auth/useAuth';
import {
  canAccessStaffModule,
  getStaffModuleSpec,
  hasEffectivePermission,
} from '../../../features/auth/unified/permissions';
import { useCustomerTranslation } from '../../../features/i18n/useCustomerLanguage';

export default function StaffGuardedModuleShellScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ moduleId?: string | string[] }>();
  const rawModuleId = Array.isArray(params.moduleId) ? params.moduleId[0] : params.moduleId;
  const { session } = useAuth();
  const { t } = useCustomerTranslation();

  const spec = getStaffModuleSpec(rawModuleId);
  const permissions = session?.permissions;
  const isAuthorized = spec ? canAccessStaffModule(permissions, spec.id) : false;

  if (!spec || !isAuthorized) {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
        <StaffAccessDeniedView
          missingContext={spec ? spec.requiredAnyPermissions.slice(0, 3).join(' · ') : String(rawModuleId || 'unknown')}
          onBackHome={() => router.replace('/(staff)' as any)}
        />
      </SafeAreaView>
    );
  }

  const matchedGrants = spec.requiredAnyPermissions.filter((perm) =>
    hasEffectivePermission(permissions, perm)
  );

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <ConnectedStaffShellHeader />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <ClayCard variant="raised" decorativeCorner style={styles.card}>
          <View style={styles.topRow}>
            <View style={styles.iconBox}>{renderStaffModuleIcon(spec.id, 30)}</View>
            <ClayBadge label={t('shellUpcomingGateBadge')} variant="brass" />
          </View>

          <Text style={styles.title}>{t(spec.titleKey)}</Text>
          <Text style={styles.desc}>{t(spec.subtitleKey)}</Text>

          <View style={styles.noticeBox}>
            <Text style={styles.noticeText}>{t('shellTemporaryNotice')}</Text>
          </View>

          <View style={styles.metaBlock}>
            <Text style={styles.metaHeading}>{t('staffScopeLabel')}</Text>
            <Text style={styles.metaValue}>
              {session?.dairyName || 'Dairy Cooperative'}
              {session?.centerName ? ` · ${session.centerName}` : ''}
            </Text>
          </View>

          <View style={styles.metaBlock}>
            <Text style={styles.metaHeading}>{t('staffPermissionsHeading')}</Text>
            <View style={styles.chipWrap}>
              {matchedGrants.map((perm) => (
                <View key={perm} style={styles.permChip}>
                  <Text style={styles.permChipText}>{perm}</Text>
                </View>
              ))}
            </View>
          </View>

          <ClayButton
            title={t('shellBackHomeBtn')}
            variant="primary"
            size="md"
            onPress={() => router.replace('/(staff)' as any)}
          />
        </ClayCard>
      </ScrollView>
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
  card: {
    gap: 12,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  iconBox: {
    width: 50,
    height: 50,
    borderRadius: 14,
    backgroundColor: DFARM_COLORS.sageSoft,
    borderWidth: 1,
    borderColor: DFARM_COLORS.sage,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    ...DFARM_TYPOGRAPHY.h2,
    color: DFARM_COLORS.ink,
  },
  desc: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.muted,
    lineHeight: 20,
  },
  noticeBox: {
    backgroundColor: DFARM_COLORS.ivory,
    borderRadius: DFARM_RADIUS.sm,
    borderWidth: 1,
    borderColor: DFARM_COLORS.brassBorder,
    padding: 12,
  },
  noticeText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.brassInk,
    lineHeight: 18,
    fontWeight: '600',
  },
  metaBlock: {
    gap: 6,
  },
  metaHeading: {
    ...DFARM_TYPOGRAPHY.eyebrow,
  },
  metaValue: {
    ...DFARM_TYPOGRAPHY.bodyLg,
    color: DFARM_COLORS.ink,
    fontWeight: '600',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  permChip: {
    backgroundColor: DFARM_COLORS.successBg,
    borderWidth: 1,
    borderColor: DFARM_COLORS.successBorder,
    borderRadius: DFARM_RADIUS.xs,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  permChipText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.success,
    fontWeight: '700',
  },
});
