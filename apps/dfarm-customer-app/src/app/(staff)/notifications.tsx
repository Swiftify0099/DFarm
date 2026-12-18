import React from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import {
  DFARM_COLORS,
  DFARM_TYPOGRAPHY,
  ClayBadge,
  ClayButton,
  ClayCard,
  ClayEmptyState,
} from '../../design-system';
import { BellIcon, SupportTileIcon } from '../../assets/vectors/DashboardIcons';
import { ConnectedStaffShellHeader } from '../../components/UnifiedStaffShellHeader';
import { useAuth } from '../../features/auth/useAuth';
import { useMobileDevices } from '../../features/devices/useMobileDevices';
import {
  canAccessStaffModule,
  canReadSupportAnalytics,
} from '../../features/auth/unified/permissions';
import { resolveStaffDataScope } from '../../features/auth/unified/dataScope';
import { canAccessRouteGroup } from '../../features/auth/unified/routeGuard';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import { customerOperationsService } from '../../services/operations.service';

export default function StaffNotificationsScreen() {
  const router = useRouter();
  const { session } = useAuth();
  const { t } = useCustomerTranslation();
  const {
    alerts,
    unreadAlertsCount,
    isLoadingDevices,
    refetchDevices,
    markAlertRead,
  } = useMobileDevices(Boolean(session?.token));

  const dataScope = resolveStaffDataScope(session);
  const isAuthorizedStaff = canAccessRouteGroup(session, '(staff)') && dataScope.isValid;
  const hasSupportPermission =
    isAuthorizedStaff && canAccessStaffModule(session?.permissions, 'support');
  const canQuerySupportAnalytics =
    hasSupportPermission && canReadSupportAnalytics(session?.permissions);

  const supportStatsQuery = useQuery({
    queryKey: ['staff-notifications-support-sla', session?.dairyId, session?.centerId ?? null],
    queryFn: () => customerOperationsService.getSupportAnalytics(),
    enabled: Boolean(session?.token) && canQuerySupportAnalytics,
    staleTime: 30_000,
  });

  const handleRefresh = async () => {
    await refetchDevices();
    if (canQuerySupportAnalytics) {
      await supportStatsQuery.refetch();
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <ConnectedStaffShellHeader />

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isLoadingDevices}
            onRefresh={handleRefresh}
            tintColor={DFARM_COLORS.forest}
          />
        }
      >
        <View style={styles.headerBlock}>
          <Text style={styles.title}>{t('notificationsTitle')}</Text>
          <Text style={styles.subtitle}>{t('notificationsSubtitle')}</Text>
        </View>

        {hasSupportPermission && (
          <ClayCard variant="sage" style={styles.supportCard}>
            <View style={styles.rowBetween}>
              <View style={styles.supportRow}>
                <SupportTileIcon size={24} />
                <Text style={styles.sectionTitle}>{t('modSupportTitle')}</Text>
              </View>
              {canQuerySupportAnalytics && (
                <ClayBadge
                  label={`${supportStatsQuery.data?.openCount ?? 0}`}
                  variant="forest"
                />
              )}
            </View>
            <Text style={styles.metaText}>{t('modSupportDesc')}</Text>
            <ClayButton
              title={t('shellOpenSupportBtn')}
              variant="outline"
              size="md"
              onPress={() => router.push('/(staff)/support' as any)}
            />
          </ClayCard>
        )}

        <View style={styles.rowBetween}>
          <Text style={styles.sectionTitle}>{t('newDeviceAlertsTitle')}</Text>
          <ClayBadge
            label={String(unreadAlertsCount)}
            variant={unreadAlertsCount > 0 ? 'warning' : 'success'}
          />
        </View>

        {alerts.length === 0 ? (
          <ClayEmptyState
            icon={<BellIcon size={26} color={DFARM_COLORS.forest} />}
            title={t('notificationsEmptyTitle')}
            description={t('notificationsEmptyDesc')}
            actionTitle={t('shellOpenSecurityBtn')}
            onAction={() => router.push('/(staff)/security' as any)}
          />
        ) : (
          alerts.map((alert) => (
            <ClayCard
              key={alert.id}
              variant={alert.isRead ? 'raised' : 'sage'}
              style={styles.alertCard}
            >
              <View style={styles.rowBetween}>
                <ClayBadge
                  label={alert.alertType}
                  variant={alert.isRead ? 'neutral' : 'warning'}
                />
                {!alert.isRead && (
                  <ClayButton
                    title={t('dismissAlertBtn')}
                    size="sm"
                    variant="outline"
                    onPress={() => markAlertRead(alert.id)}
                  />
                )}
              </View>
              <Text style={styles.alertTitle}>{alert.title}</Text>
              <Text style={styles.metaText}>{alert.message}</Text>
            </ClayCard>
          ))
        )}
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
  headerBlock: {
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
  supportCard: {
    gap: 10,
  },
  supportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitle: {
    ...DFARM_TYPOGRAPHY.h3,
    color: DFARM_COLORS.ink,
  },
  alertCard: {
    gap: 8,
  },
  alertTitle: {
    ...DFARM_TYPOGRAPHY.bodyLg,
    fontWeight: '700',
    color: DFARM_COLORS.ink,
  },
  metaText: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.muted,
    lineHeight: 19,
  },
});
