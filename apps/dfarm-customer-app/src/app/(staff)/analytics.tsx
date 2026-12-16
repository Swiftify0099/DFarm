import React from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
  ClayBadge,
  ClayCard,
} from '../../design-system';
import { AnalyticsBarIcon, ReportsTileIcon } from '../../assets/vectors/DashboardIcons';
import { ConnectedStaffShellHeader } from '../../components/UnifiedStaffShellHeader';
import { StaffAccessDeniedView } from '../../components/StaffShellViews';
import { useAuth } from '../../features/auth/useAuth';
import {
  ANALYTICS_TAB_PERMISSIONS,
  canAccessStaffTab,
  hasEffectivePermission,
} from '../../features/auth/unified/permissions';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';

export default function StaffAnalyticsScreen() {
  const router = useRouter();
  const { session } = useAuth();
  const { t } = useCustomerTranslation();

  const permissions = session?.permissions;
  const isAuthorized = canAccessStaffTab(permissions, 'analytics');

  if (!isAuthorized) {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
        <StaffAccessDeniedView
          missingContext={ANALYTICS_TAB_PERMISSIONS.join(' · ')}
          onBackHome={() => router.replace('/(staff)' as any)}
        />
      </SafeAreaView>
    );
  }

  const canAudit = hasEffectivePermission(permissions, 'audit:read');
  const canDairyReports = hasEffectivePermission(permissions, ['reports:dairy_read', 'reports:read']);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <ConnectedStaffShellHeader />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <ClayCard variant="sage" decorativeCorner style={styles.bannerCard}>
          <View style={styles.rowBetween}>
            <ClayBadge label={t('shellUpcomingGateBadge')} variant="forest" />
            <ReportsTileIcon size={28} />
          </View>
          <Text style={styles.title}>{t('analyticsTitle')}</Text>
          <Text style={styles.subtitle}>{t('analyticsSubtitle')}</Text>
          <Text style={styles.notice}>{t('shellTemporaryNotice')}</Text>
        </ClayCard>

        <ClayCard variant="raised" style={styles.card}>
          <View style={styles.sectionHeader}>
            <AnalyticsBarIcon size={18} color={DFARM_COLORS.forest} />
            <Text style={styles.sectionTitle}>{t('staffPermissionsHeading')}</Text>
          </View>
          <View style={styles.grantList}>
            <View style={styles.grantRow}>
              <Text style={styles.grantLabel}>reports:dairy_read / reports:read</Text>
              <ClayBadge
                label={canDairyReports ? 'GRANTED' : 'DENIED'}
                variant={canDairyReports ? 'success' : 'neutral'}
              />
            </View>
            <View style={styles.grantRow}>
              <Text style={styles.grantLabel}>audit:read</Text>
              <ClayBadge
                label={canAudit ? 'GRANTED' : 'DENIED'}
                variant={canAudit ? 'success' : 'neutral'}
              />
            </View>
          </View>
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
  bannerCard: {
    gap: 8,
  },
  card: {
    gap: 10,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: {
    ...DFARM_TYPOGRAPHY.h2,
    color: DFARM_COLORS.ink,
    marginTop: 4,
  },
  subtitle: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.muted,
    lineHeight: 19,
  },
  notice: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.forest,
    backgroundColor: DFARM_COLORS.paper,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    borderRadius: DFARM_RADIUS.sm,
    padding: 10,
    lineHeight: 17,
    marginTop: 4,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitle: {
    ...DFARM_TYPOGRAPHY.h3,
    color: DFARM_COLORS.ink,
  },
  grantList: {
    gap: 8,
  },
  grantRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: DFARM_COLORS.rowDivider,
  },
  grantLabel: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.ink,
    fontWeight: '600',
  },
});
