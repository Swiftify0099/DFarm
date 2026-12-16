import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import {
  ClayBadge,
  ClayButton,
  ClayCard,
  CommandTile,
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_SHADOWS,
  DFARM_TYPOGRAPHY,
  HeroBannerCard,
  KpiCard,
} from '../../design-system';
import {
  CalendarBadgeIcon,
  ClockOutlineIcon,
  FarmersGroupKpiIcon,
  MilkCanKpiIcon,
  RupeeKpiIcon,
  SecurityShieldSolidIcon,
  SyncArrowsIcon,
  TaskDocIcon,
} from '../../assets/vectors/DashboardIcons';
import { ConnectedStaffShellHeader } from '../../components/UnifiedStaffShellHeader';
import { renderOwnerCommandTileIcon } from '../../components/StaffShellViews';
import { ContextSwitchModal } from '../../components/ContextSwitchModal';
import { useAuth } from '../../features/auth/useAuth';
import { useUnifiedAuth } from '../../features/auth/unified/useUnifiedAuth';
import {
  canAccessStaffModule,
  getRoleDisplayTranslationKey,
  getVisibleOwnerCommandTiles,
  type OwnerCommandTileSpec,
} from '../../features/auth/unified/permissions';
import { evaluateRouteAccess } from '../../features/auth/unified/routeGuard';
import {
  formatIndianInteger,
  formatInrCurrency,
  formatMilkLiters,
  useStaffDashboard,
  type UpcomingActivityItem,
} from '../../features/dashboard/useStaffDashboard';
import { useStaffConnectivity } from '../../features/realtime/useStaffConnectivity';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';

export default function StaffHomeScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { session } = useAuth();
  const { availableContexts } = useUnifiedAuth({
    enableContextsQuery: Boolean(session?.token),
  });
  const { t } = useCustomerTranslation();
  const {
    status: connectivityStatus,
    latencyMs,
    checkConnection,
  } = useStaffConnectivity(Boolean(session?.token));
  const {
    metrics,
    upcomingActivities,
    metricsAllowed,
    sessionsAllowed,
    isLoadingMetrics,
    isFetchingMetrics,
    isMetricsError,
    isLoadingSessions,
    isSessionsError,
    refetchAll,
  } = useStaffDashboard(Boolean(session?.token));

  const [switchModalOpen, setSwitchModalOpen] = useState(false);

  const permissions = session?.permissions || [];
  const visibleTiles = getVisibleOwnerCommandTiles(permissions);
  const roleLabel = t(getRoleDisplayTranslationKey(session?.role));
  const selectableCount = availableContexts?.selectableContexts?.length ?? 1;

  const isWide = width >= 620;
  const maxContainerWidth = 960;
  const effectiveWidth = Math.min(width || 390, maxContainerWidth);
  const horizontalPad = isWide ? 24 : 14;
  const innerWidth = Math.max(280, effectiveWidth - horizontalPad * 2);
  const kpiGap = isWide ? 12 : 8;
  const tileCols = isWide ? 4 : width >= 340 ? 3 : 2;
  const tileGap = isWide ? 12 : 9;
  const tileWidthPx = Math.floor((innerWidth - tileGap * (tileCols - 1)) / tileCols);
  const kpiIconSize = isWide ? 28 : 22;
  const tileIconSize = isWide ? 32 : 28;

  const dairyTitle =
    metrics?.dairyName || session?.dairyName || 'DFarm Cooperative';
  const dairyScopeSubtitle = session?.centerName
    ? `${dairyTitle} · ${session.centerName}`
    : dairyTitle;

  const navigateGuarded = (route: string) => {
    const decision = evaluateRouteAccess(session, route);
    if (decision.allowed) {
      router.push(route as any);
    }
  };

  const handleTilePress = (tile: OwnerCommandTileSpec) => {
    navigateGuarded(tile.route);
  };

  const handleSyncNow = async () => {
    await Promise.all([checkConnection(), refetchAll()]);
  };

  const connectivitySubtitle =
    connectivityStatus === 'ONLINE'
      ? `${t('dashboardSafeSecureSubtitlePrefix')} · ${t('syncStatusOnline')}${
          typeof latencyMs === 'number' ? ` · ${latencyMs}ms` : ''
        }`
      : connectivityStatus === 'OFFLINE'
      ? `${t('dashboardSafeSecureSubtitlePrefix')} · ${t('syncStatusOffline')}`
      : `${t('dashboardSafeSecureSubtitlePrefix')} · ${t('syncStatusChecking')}`;

  // Build KPI card display states strictly from permitted backend response
  const canOpenCollection = canAccessStaffModule(permissions, 'milk-collection');
  const canOpenBilling = canAccessStaffModule(permissions, 'billing-payments');
  const canOpenReports = canAccessStaffModule(permissions, 'reports');
  const canOpenFarmers = canAccessStaffModule(permissions, 'farmers');

  const milkValue = !metricsAllowed
    ? t('dashboardKpiRestricted')
    : isMetricsError
    ? t('dashboardKpiUnavailable')
    : formatMilkLiters(metrics?.todayTotalLiters ?? 0);

  const milkSubtitle = !metricsAllowed
    ? t('dashboardKpiRestrictedHint')
    : isMetricsError
    ? t('dashboardKpiRetryHint')
    : metrics
    ? `${formatIndianInteger(metrics.todayTransactionCount)} ${t('dashboardKpiEntriesSuffix')}`
    : undefined;

  const collectionValue = !metricsAllowed
    ? t('dashboardKpiRestricted')
    : isMetricsError
    ? t('dashboardKpiUnavailable')
    : formatInrCurrency(metrics?.todayTotalAmount ?? 0);

  const collectionSubtitle = !metricsAllowed
    ? t('dashboardKpiRestrictedHint')
    : isMetricsError
    ? t('dashboardKpiRetryHint')
    : metrics
    ? metrics.todayCowLiters > 0 || metrics.todayBuffaloLiters > 0
      ? `${formatMilkLiters(metrics.todayCowLiters)} ${t('dashboardKpiCowShort')} · ${formatMilkLiters(
          metrics.todayBuffaloLiters
        )} ${t('dashboardKpiBuffaloShort')}`
      : metrics.businessDate || undefined
    : undefined;

  const farmersValue = !metricsAllowed
    ? t('dashboardKpiRestricted')
    : isMetricsError
    ? t('dashboardKpiUnavailable')
    : formatIndianInteger(metrics?.activeFarmersCount ?? 0);

  const farmersSubtitle = !metricsAllowed
    ? t('dashboardKpiRestrictedHint')
    : isMetricsError
    ? t('dashboardKpiRetryHint')
    : metrics
    ? `${formatIndianInteger(metrics.deliveredCount)}/${formatIndianInteger(
        metrics.totalApprovedCustomers
      )} ${t('dashboardKpiDeliveredLabel')}`
    : undefined;

  const kpiLayout = isWide ? 'row' : 'compact';

  const getActivityTag = (item: UpcomingActivityItem) => {
    if (item.badgeType === 'open') {
      return { label: t('dashboardActiveTag'), variant: 'success' as const };
    }
    if (item.badgeType === 'review') {
      return { label: t('dashboardActionTag'), variant: 'warning' as const };
    }
    return { label: t('dashboardTodayTag'), variant: 'neutral' as const };
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      {/* 1. DDFarm Brand Header with Notifications & Profile Controls */}
      <ConnectedStaffShellHeader showContextStrip={false} />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingHorizontal: horizontalPad,
            maxWidth: maxContainerWidth,
            width: '100%',
            alignSelf: 'center',
          },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isFetchingMetrics}
            onRefresh={handleSyncNow}
            tintColor={DFARM_COLORS.forest}
          />
        }
      >
        {/* 2. Welcome Hero Banner with Pasture & Cow/Milk Can Artwork */}
        <HeroBannerCard
          testID="owner-hero-banner"
          greeting={t('dashboardWelcomeBack')}
          title={session?.fullName || roleLabel}
          subtitle={dairyScopeSubtitle}
          roleLabel={roleLabel}
          badgeVariant="brass"
          showPastureArtwork
          onRolePress={() => {
            if (selectableCount > 1) {
              setSwitchModalOpen(true);
            } else {
              navigateGuarded('/(staff)/more');
            }
          }}
        />

        {/* 3. Three KPI Cards Row */}
        <View
          testID="owner-kpi-row"
          style={[styles.kpiRow, { gap: kpiGap }]}
        >
          <KpiCard
            testID="kpi-todays-milk"
            label={t('dashboardKpiMilkLabel')}
            value={milkValue}
            subtitle={milkSubtitle}
            tone="blue"
            layout={kpiLayout}
            loading={isLoadingMetrics}
            icon={<MilkCanKpiIcon size={kpiIconSize} />}
            onPress={
              canOpenCollection
                ? () => navigateGuarded('/(staff)/module/milk-collection')
                : undefined
            }
          />
          <KpiCard
            testID="kpi-collection-value"
            label={t('dashboardKpiValueLabel')}
            value={collectionValue}
            subtitle={collectionSubtitle}
            tone="green"
            layout={kpiLayout}
            loading={isLoadingMetrics}
            icon={<RupeeKpiIcon size={kpiIconSize} />}
            onPress={
              canOpenBilling
                ? () => navigateGuarded('/(staff)/module/billing-payments')
                : canOpenReports
                ? () => navigateGuarded('/(staff)/analytics')
                : undefined
            }
          />
          <KpiCard
            testID="kpi-active-farmers"
            label={t('dashboardKpiFarmersLabel')}
            value={farmersValue}
            subtitle={farmersSubtitle}
            tone="forest"
            layout={kpiLayout}
            loading={isLoadingMetrics}
            icon={<FarmersGroupKpiIcon size={kpiIconSize} />}
            onPress={
              canOpenFarmers
                ? () => navigateGuarded('/(staff)/module/farmers')
                : undefined
            }
          />
        </View>

        {metricsAllowed && isMetricsError && (
          <View testID="dashboard-metrics-error-banner" style={styles.errorBanner}>
            <Text style={styles.errorBannerText}>{t('dashboardMetricsErrorBanner')}</Text>
            <ClayButton
              title={t('dashboardRetryBtn')}
              variant="outline"
              size="sm"
              onPress={handleSyncNow}
            />
          </View>
        )}

        {/* 4. Twelve Prototype Command Tiles (Permission-Gated) */}
        <View testID="owner-module-grid">
          {visibleTiles.length === 0 ? (
            <ClayCard variant="inset" style={styles.emptyModulesCard}>
              <Text style={styles.emptyModulesTitle}>{t('shellNoModulesTitle')}</Text>
              <Text style={styles.emptyModulesDesc}>{t('shellNoModulesDesc')}</Text>
            </ClayCard>
          ) : (
            <View style={[styles.tileGrid, { gap: tileGap }]}>
              {visibleTiles.map((tile) => (
                <CommandTile
                  key={tile.key}
                  testID={`command-tile-${tile.key}`}
                  title={t(tile.titleKey)}
                  tone={tile.tone}
                  icon={renderOwnerCommandTileIcon(tile.key, tileIconSize)}
                  onPress={() => handleTilePress(tile)}
                  style={{ width: tileWidthPx }}
                />
              ))}
            </View>
          )}
        </View>

        {/* 5. Security & Connectivity Strip */}
        <View testID="security-connectivity-strip" style={styles.secureStrip}>
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <Svg width="100%" height="100%" viewBox="0 0 360 96" preserveAspectRatio="none">
              <Defs>
                <LinearGradient id="secureStripGrad" x1="0" y1="0" x2="1" y2="0.4">
                  <Stop offset="0%" stopColor="#E9F4D8" />
                  <Stop offset="58%" stopColor="#E6F1D8" />
                  <Stop offset="100%" stopColor="#CFE6B5" />
                </LinearGradient>
              </Defs>
              <Rect x="0" y="0" width="360" height="96" fill="url(#secureStripGrad)" />
              <Circle cx="275" cy="96" r="54" fill="rgba(166, 213, 112, 0.25)" />
            </Svg>
          </View>

          <Pressable
            onPress={() => navigateGuarded('/(staff)/security')}
            accessibilityRole="button"
            accessibilityLabel={t('dashboardSafeSecureTitle')}
            style={({ pressed }) => [styles.secureLeft, pressed && styles.pressed]}
          >
            <View style={styles.shieldWrap}>
              <SecurityShieldSolidIcon size={32} color={DFARM_COLORS.success} />
            </View>
            <View style={styles.secureCopy}>
              <Text style={styles.secureTitle} numberOfLines={2}>
                {t('dashboardSafeSecureTitle')}
              </Text>
              <Text style={styles.secureSubtitle} numberOfLines={2}>
                {connectivitySubtitle}
              </Text>
            </View>
          </Pressable>

          <Pressable
            testID="sync-now-button"
            onPress={handleSyncNow}
            disabled={connectivityStatus === 'CHECKING' || isFetchingMetrics}
            accessibilityRole="button"
            accessibilityLabel={t('dashboardSyncNowBtn')}
            style={({ pressed }) => [styles.syncBtn, pressed && styles.pressed]}
          >
            <SyncArrowsIcon size={15} color="#FFFFFF" />
            <Text style={styles.syncBtnText} numberOfLines={1}>
              {connectivityStatus === 'CHECKING' || isFetchingMetrics
                ? t('dashboardSyncingBtn')
                : t('dashboardSyncNowBtn')}
            </Text>
          </Pressable>
        </View>

        {/* 6. Upcoming Activities Section */}
        <View testID="upcoming-activities-card" style={styles.activitiesCard}>
          <View style={styles.activitiesHeader}>
            <View style={styles.activitiesHeaderLeft}>
              <CalendarBadgeIcon size={20} color={DFARM_COLORS.forest} />
              <Text style={styles.activitiesTitle}>{t('dashboardUpcomingTitle')}</Text>
            </View>
            <Pressable
              onPress={() => navigateGuarded('/(staff)/notifications')}
              accessibilityRole="button"
              accessibilityLabel={t('dashboardViewAllLink')}
              style={({ pressed }) => [styles.viewAllBtn, pressed && styles.pressed]}
            >
              <Text style={styles.viewAllText}>{t('dashboardViewAllLink')} →</Text>
            </Pressable>
          </View>

          {!metricsAllowed && !sessionsAllowed ? (
            <View style={styles.activityStateRow}>
              <Text style={styles.activityStateText}>
                {t('dashboardActivityRestrictedDesc')}
              </Text>
            </View>
          ) : isLoadingMetrics || isLoadingSessions ? (
            <View style={styles.activityStateRow}>
              <ActivityIndicator size="small" color={DFARM_COLORS.forest} />
              <Text style={styles.activityStateText}>{t('syncStatusChecking')}</Text>
            </View>
          ) : (isMetricsError && !metrics) && (!sessionsAllowed || isSessionsError) ? (
            <View style={styles.activityStateRow}>
              <Text style={styles.activityStateText}>{t('dashboardActivityErrorDesc')}</Text>
              <ClayButton
                title={t('dashboardRetryBtn')}
                variant="outline"
                size="sm"
                onPress={handleSyncNow}
              />
            </View>
          ) : upcomingActivities.length === 0 ? (
            <View style={styles.activityStateRow}>
              <Text style={styles.activityStateText}>
                {t('dashboardActivityEmptyTitle')}
              </Text>
            </View>
          ) : (
            upcomingActivities.map((item, idx) => {
              const tag = getActivityTag(item);
              const rowContent = (
                <View style={[styles.activityRow, idx === 0 && styles.activityRowFirst]}>
                  <View style={styles.activityIconSlot}>
                    {item.kind === 'clock' ? (
                      <ClockOutlineIcon size={18} color={DFARM_COLORS.warning} />
                    ) : (
                      <TaskDocIcon size={18} color={DFARM_COLORS.brassInk} />
                    )}
                  </View>
                  <View style={styles.activityTextCol}>
                    <Text style={styles.activityRowTitle} numberOfLines={1}>
                      {t(item.titleKey)}: {item.detail}
                    </Text>
                  </View>
                  <ClayBadge label={tag.label} variant={tag.variant} />
                </View>
              );

              if (item.route) {
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => navigateGuarded(item.route!)}
                    style={({ pressed }) => [pressed && styles.pressed]}
                  >
                    {rowContent}
                  </Pressable>
                );
              }
              return <View key={item.id}>{rowContent}</View>;
            })
          )}
        </View>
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
  scrollContent: {
    paddingTop: 12,
    paddingBottom: 28,
    gap: 14,
  },
  kpiRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    justifyContent: 'space-between',
  },
  errorBanner: {
    backgroundColor: DFARM_COLORS.errorBg,
    borderWidth: 1,
    borderColor: DFARM_COLORS.errorBorder,
    borderRadius: DFARM_RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  errorBannerText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.error,
    fontWeight: '600',
    flex: 1,
  },
  tileGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-start',
  },
  emptyModulesCard: {
    gap: 6,
  },
  emptyModulesTitle: {
    ...DFARM_TYPOGRAPHY.h3,
    color: DFARM_COLORS.ink,
  },
  emptyModulesDesc: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.muted,
    lineHeight: 19,
  },
  secureStrip: {
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#C5DBAE',
    overflow: 'hidden',
    paddingHorizontal: 12,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    position: 'relative',
    ...DFARM_SHADOWS.subtleTile,
  },
  secureLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  shieldWrap: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  secureCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  secureTitle: {
    fontSize: 13.5,
    lineHeight: 17,
    fontWeight: '800',
    color: '#173A27',
    letterSpacing: -0.2,
  },
  secureSubtitle: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '600',
    color: '#2A4F3A',
  },
  syncBtn: {
    backgroundColor: DFARM_COLORS.forest,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    borderColor: '#2B5B46',
    paddingHorizontal: 12,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 0,
    ...DFARM_SHADOWS.claySecondaryButton,
  },
  syncBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  activitiesCard: {
    backgroundColor: DFARM_COLORS.paper,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#DCE5D7',
    overflow: 'hidden',
    ...DFARM_SHADOWS.subtleTile,
  },
  activitiesHeader: {
    backgroundColor: '#E9F4DF',
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  activitiesHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  activitiesTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: DFARM_COLORS.forest,
  },
  viewAllBtn: {
    paddingVertical: 2,
    paddingHorizontal: 4,
  },
  viewAllText: {
    fontSize: 12,
    fontWeight: '800',
    color: DFARM_COLORS.evergreen,
  },
  activityStateRow: {
    paddingHorizontal: 14,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  activityStateText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.muted,
    flex: 1,
    lineHeight: 18,
  },
  activityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderTopWidth: 1,
    borderTopColor: DFARM_COLORS.rowDivider,
  },
  activityRowFirst: {
    borderTopWidth: 0,
  },
  activityIconSlot: {
    width: 24,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  activityTextCol: {
    flex: 1,
    minWidth: 0,
  },
  activityRowTitle: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontSize: 13,
    fontWeight: '600',
    color: DFARM_COLORS.ink,
  },
  pressed: {
    opacity: 0.85,
  },
});
