import React, { useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  DFARM_COLORS,
  HeroBannerCard,
  KpiCard,
} from '../../design-system';
import {
  FarmersGroupKpiIcon,
  MilkCanKpiIcon,
  RupeeKpiIcon,
} from '../../assets/vectors/DashboardIcons';
import { ConnectedStaffShellHeader } from '../../components/UnifiedStaffShellHeader';
import {
  StaffErrorRetryBanner,
  StaffMixedUnitsNoticeBanner,
  StaffQuickModuleGrid,
  StaffSecurityConnectivityStrip,
  StaffUpcomingActivitiesCard,
  buildConnectivitySubtitle,
  resolveDashboardKpiStrings,
} from '../../components/StaffHomeSharedSections';
import { RoleHomeScreenRouter } from '../../components/RoleHomeScreens';
import { ContextSwitchModal } from '../../components/ContextSwitchModal';
import { useAuth } from '../../features/auth/useAuth';
import { useUnifiedAuth } from '../../features/auth/unified/useUnifiedAuth';
import {
  canAccessStaffModule,
  getRoleDisplayTranslationKey,
  getVisibleOwnerCommandTiles,
  resolveStaffHomeVariant,
} from '../../features/auth/unified/permissions';
import { evaluateRouteAccess } from '../../features/auth/unified/routeGuard';
import { useRoleHomeData } from '../../features/dashboard/useRoleHomeData';
import { useStaffConnectivity } from '../../features/realtime/useStaffConnectivity';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '../../services/api-client';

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

  const homeVariant = resolveStaffHomeVariant(session?.role);
  const roleData = useRoleHomeData(homeVariant, Boolean(session?.token));
  const canQueryDairyStore =
    Boolean(session?.token) && canAccessStaffModule(session?.permissions, 'dairy-store');
  const dairyStoreAccessQuery = useQuery({
    queryKey: ['dairyStoreAccess', session?.dairyId],
    queryFn: async () => {
      const res = await apiClient.get('/dairy-store/access');
      return res.data?.data as { hasOwnShop?: boolean; dairyStatus?: string; canRead?: boolean; canManage?: boolean };
    },
    enabled: canQueryDairyStore,
    staleTime: 60000,
  });

  const [switchModalOpen, setSwitchModalOpen] = useState(false);

  const permissions = session?.permissions || [];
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
  const kpiLayout = isWide ? 'row' : 'compact';

  const dairyTitle =
    roleData.metrics?.dairyName || session?.dairyName || 'DFarm Cooperative';
  const dairyScopeSubtitle = session?.centerName
    ? `${dairyTitle} · ${session.centerName}`
    : dairyTitle;

  const navigateGuarded = (route: string) => {
    const decision = evaluateRouteAccess(session, route);
    if (decision.allowed) {
      router.push(route as any);
    }
  };

  const handleHeroRolePress = () => {
    if (selectableCount > 1) {
      setSwitchModalOpen(true);
    } else {
      navigateGuarded('/(staff)/more');
    }
  };

  const handleRefreshStatus = async () => {
    await Promise.all([checkConnection(), roleData.refetchRoleHome()]);
  };

  const renderOwnerCommandCenter = () => {
    const baseTiles = getVisibleOwnerCommandTiles(permissions);
    const visibleTiles =
      canQueryDairyStore &&
      dairyStoreAccessQuery.data?.hasOwnShop === true &&
      dairyStoreAccessQuery.data?.dairyStatus === 'ACTIVE'
        ? [
            ...baseTiles,
            {
              key: 'dairy-store' as const,
              permissionModuleId: 'dairy-store' as const,
              titleKey: 'modDairyStoreTitle' as const,
              route: '/(staff)/module/dairy-store',
              tone: 'forest' as const,
            },
          ]
        : baseTiles;
    const connectivitySubtitle = buildConnectivitySubtitle(connectivityStatus, latencyMs, t);
    const kpiStrings = resolveDashboardKpiStrings({
      metricsAllowed: roleData.metricsAllowed,
      isMetricsError: roleData.isMetricsError,
      metrics: roleData.metrics,
      t,
    });

    const canOpenCollection = canAccessStaffModule(permissions, 'milk-collection');
    const canOpenBilling = canAccessStaffModule(permissions, 'billing-payments');
    const canOpenReports = canAccessStaffModule(permissions, 'reports');
    const canOpenFarmers = canAccessStaffModule(permissions, 'farmers');

    return (
      <>
        {/* 2. Welcome Hero Banner with Pasture & Cow/Milk Can Artwork */}
        <HeroBannerCard
          testID="owner-hero-banner"
          greeting={t('dashboardWelcomeBack')}
          title={session?.fullName || roleLabel}
          subtitle={dairyScopeSubtitle}
          roleLabel={roleLabel}
          badgeVariant="brass"
          showPastureArtwork
          onRolePress={handleHeroRolePress}
        />

        {/* 3. Three KPI Cards Row */}
        <View testID="owner-kpi-row" style={[styles.kpiRow, { gap: kpiGap }]}>
          <KpiCard
            testID="kpi-todays-milk"
            label={t('dashboardKpiMilkLabel')}
            value={kpiStrings.milkValue}
            subtitle={kpiStrings.milkSubtitle}
            subtitleNumberOfLines={2}
            tone="blue"
            layout={kpiLayout}
            loading={roleData.isLoadingMetrics}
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
            value={kpiStrings.collectionValue}
            subtitle={kpiStrings.collectionSubtitle}
            tone="green"
            layout={kpiLayout}
            loading={roleData.isLoadingMetrics}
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
            value={kpiStrings.farmersValue}
            subtitle={kpiStrings.farmersSubtitle}
            tone="forest"
            layout={kpiLayout}
            loading={roleData.isLoadingMetrics}
            icon={<FarmersGroupKpiIcon size={kpiIconSize} />}
            onPress={
              canOpenFarmers
                ? () => navigateGuarded('/(staff)/module/farmers')
                : undefined
            }
          />
        </View>

        {roleData.metricsAllowed &&
        !roleData.isMetricsError &&
        roleData.metrics &&
        !roleData.metrics.isQuantityAggregateSafe ? (
          <StaffMixedUnitsNoticeBanner t={t} />
        ) : null}

        {roleData.metricsAllowed && roleData.isMetricsError ? (
          <StaffErrorRetryBanner
            message={t('dashboardMetricsErrorBanner')}
            retryLabel={t('dashboardRetryBtn')}
            onRetry={handleRefreshStatus}
          />
        ) : null}

        {/* 4. Twelve Prototype Command Tiles (Permission-Gated) */}
        <StaffQuickModuleGrid
          testID="owner-module-grid"
          tiles={visibleTiles}
          tileGap={tileGap}
          tileWidthPx={tileWidthPx}
          tileIconSize={tileIconSize}
          onTilePress={(tile) => navigateGuarded(tile.route)}
          t={t}
        />

        {/* 5. Security & Connectivity Strip */}
        <StaffSecurityConnectivityStrip
          title={t('dashboardSafeSecureTitle')}
          subtitle={connectivitySubtitle}
          checking={connectivityStatus === 'CHECKING' || roleData.isFetchingMetrics}
          onSecurityPress={() => navigateGuarded('/(staff)/security')}
          onRefreshStatus={handleRefreshStatus}
          t={t}
        />

        {/* 6. Upcoming Activities Section */}
        <StaffUpcomingActivitiesCard
          metricsAllowed={roleData.metricsAllowed}
          sessionsAllowed={roleData.sessionsAllowed}
          isLoadingMetrics={roleData.isLoadingMetrics}
          isLoadingSessions={roleData.isLoadingSessions}
          isMetricsError={roleData.isMetricsError}
          isSessionsError={roleData.isSessionsError}
          upcomingActivities={roleData.upcomingActivities}
          onViewAll={() => navigateGuarded('/(staff)/notifications')}
          onRetry={handleRefreshStatus}
          onActivityPress={navigateGuarded}
          t={t}
        />
      </>
    );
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
            refreshing={roleData.isAnyFetching}
            onRefresh={handleRefreshStatus}
            tintColor={DFARM_COLORS.forest}
          />
        }
      >
        {homeVariant === 'OWNER' ? (
          renderOwnerCommandCenter()
        ) : (
          <RoleHomeScreenRouter
            variant={homeVariant}
            session={session}
            roleLabel={roleLabel}
            dairyScopeSubtitle={dairyScopeSubtitle}
            data={roleData}
            layout={{
              kpiLayout,
              kpiGap,
              kpiIconSize,
              tileWidthPx,
              tileGap,
              tileIconSize,
            }}
            connectivityStatus={connectivityStatus}
            latencyMs={latencyMs}
            onRefreshStatus={handleRefreshStatus}
            navigateGuarded={navigateGuarded}
            onHeroRolePress={handleHeroRolePress}
            t={t}
          />
        )}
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
    paddingTop: 6,
    paddingBottom: 110,
    gap: 14,
  },
  kpiRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
});
