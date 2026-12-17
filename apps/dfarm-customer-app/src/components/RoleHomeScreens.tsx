import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  ClayBadge,
  ClayButton,
  ClayCard,
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_SHADOWS,
  DFARM_TYPOGRAPHY,
  HeroBannerCard,
  KpiCard,
} from '../design-system';
import {
  AdvancesTileIcon,
  BillingPaymentsTileIcon,
  ClockOutlineIcon,
  FarmersGroupKpiIcon,
  LedgerTileIcon,
  MilkCanKpiIcon,
  QrScanIcon,
  ReportsTileIcon,
  RupeeKpiIcon,
  SecurityShieldSolidIcon,
  StockInventoryTileIcon,
  TaskDocIcon,
} from '../assets/vectors/DashboardIcons';
import {
  StaffErrorRetryBanner,
  StaffMixedUnitsNoticeBanner,
  StaffQuickModuleGrid,
  StaffSecurityConnectivityStrip,
  StaffUpcomingActivitiesCard,
  buildConnectivitySubtitle,
  resolveDashboardKpiStrings,
  type TranslateFn,
} from './StaffHomeSharedSections';
import type { useAuth } from '../features/auth/useAuth';
import {
  canAccessDashboardMetrics,
  canAccessStaffModule,
  canReadCashBankBook,
  canReadFeedFinancialSummary,
  canReadPaymentBatches,
  canReadPendingCustomers,
  getVisibleOwnerCommandTiles,
  getVisibleRoleQuickTiles,
  hasEffectivePermission,
  type StaffQuickTileDescriptor,
} from '../features/auth/unified/permissions';
import type { StaffDataScope } from '../features/auth/unified/dataScope';
import { evaluateRouteAccess } from '../features/auth/unified/routeGuard';
import {
  buildUpcomingActivities,
  formatIndianInteger,
  formatInrCurrency,
} from '../features/dashboard/useStaffDashboard';
import type { useRoleHomeData } from '../features/dashboard/useRoleHomeData';
import type { StaffConnectivityState } from '../features/realtime/useStaffConnectivity';

export type RoleHomeDataResult = ReturnType<typeof useRoleHomeData>;
export type RoleHomeSession = ReturnType<typeof useAuth>['session'];

export interface RoleHomeLayoutMetrics {
  kpiLayout: 'row' | 'compact';
  kpiGap: number;
  kpiIconSize: number;
  tileWidthPx: number;
  tileGap: number;
  tileIconSize: number;
}

export interface RoleHomeProps {
  variant:
    | 'MANAGER'
    | 'SUPERVISOR'
    | 'ACCOUNTANT'
    | 'OPERATOR'
    | 'INVENTORY'
    | 'REGISTRATION'
    | 'CUSTOM';
  session: RoleHomeSession;
  roleLabel: string;
  dairyScopeSubtitle: string;
  data: RoleHomeDataResult;
  layout: RoleHomeLayoutMetrics;
  connectivityStatus: StaffConnectivityState;
  latencyMs: number | null;
  onRefreshStatus: () => void;
  navigateGuarded: (route: string) => void;
  onHeroRolePress: () => void;
  t: TranslateFn;
}

const MANAGER_TILE_ORDER: readonly StaffQuickTileDescriptor['key'][] = [
  'milk-collection',
  'farmers',
  'stock-inventory',
  'retail-dispatch',
  'advances',
  'reports',
  'billing-payments',
  'ledger',
  'support',
];

const SUPERVISOR_TILE_ORDER: readonly StaffQuickTileDescriptor['key'][] = [
  'milk-collection',
  'farmers',
  'biometrics-rfid',
  'stock-inventory',
  'retail-dispatch',
  'reports',
  'support',
];

const ACCOUNTANT_TILE_ORDER: readonly StaffQuickTileDescriptor['key'][] = [
  'billing-payments',
  'ledger',
  'advances',
  'bonus-incentives',
  'reports',
  'farmers',
  'support',
];

const OPERATOR_TILE_ORDER: readonly StaffQuickTileDescriptor['key'][] = [
  'milk-collection',
  'farmers',
  'biometrics-rfid',
  'retail-dispatch',
  'advances',
  'support',
];

const INVENTORY_TILE_ORDER: readonly StaffQuickTileDescriptor['key'][] = [
  'stock-inventory',
  'retail-dispatch',
  'farmers',
  'reports',
  'support',
];

const REGISTRATION_TILE_ORDER: readonly StaffQuickTileDescriptor['key'][] = [
  'farmers',
  'biometrics-rfid',
  'milk-collection',
  'support',
];

function SectionHeading({ title }: { title: string }) {
  return <Text style={styles.sectionHeading}>{title}</Text>;
}

function PanelSummaryRow({
  label,
  value,
  badge,
  badgeVariant = 'neutral',
}: {
  label: string;
  value: string;
  badge?: string;
  badgeVariant?: 'neutral' | 'success' | 'warning' | 'error' | 'brass';
}) {
  return (
    <View style={styles.summaryRow}>
      <Text style={styles.summaryLabel}>{label}</Text>
      <View style={styles.summaryRight}>
        <Text style={styles.summaryValue}>{value}</Text>
        {badge ? <ClayBadge label={badge} variant={badgeVariant} /> : null}
      </View>
    </View>
  );
}

function formatMaskedOrCode(
  farmerCode: string | null,
  phoneMasked: string | null,
  pendingFallback = 'Pending Review'
): string {
  if (farmerCode && phoneMasked) return `${farmerCode} · ${phoneMasked}`;
  return farmerCode || phoneMasked || pendingFallback;
}

function resolveScopeBlockedLabel(
  dataScope: StaffDataScope,
  hasPermission: boolean,
  t: TranslateFn
): { value: string; subtitle: string } {
  if (dataScope.mode === 'MISSING_CENTER' || dataScope.mode === 'INCONSISTENT') {
    return {
      value: t('dashboardKpiUnavailable'),
      subtitle: t('roleHomeMissingCenterTitle'),
    };
  }
  if (!dataScope.isOrganizationWide && hasPermission) {
    return {
      value: t('roleHomeCenterScopeKpiValue'),
      subtitle: t('roleHomeCenterScopeHint'),
    };
  }
  return {
    value: t('dashboardKpiRestricted'),
    subtitle: t('dashboardKpiRestrictedHint'),
  };
}

const MissingCenterNoticeBanner: React.FC<{ dataScope: StaffDataScope; t: TranslateFn }> = ({
  dataScope,
  t,
}) => {
  if (dataScope.mode !== 'MISSING_CENTER' && dataScope.mode !== 'INCONSISTENT') {
    return null;
  }
  return (
    <View testID="missing-center-scope-banner" style={styles.scopeNoticeBanner}>
      <Text style={styles.scopeNoticeTitle}>{t('roleHomeMissingCenterTitle')}</Text>
      <Text style={styles.scopeNoticeDesc}>{t('roleHomeMissingCenterDesc')}</Text>
    </View>
  );
};

const ManagerHomeView: React.FC<RoleHomeProps> = ({
  session,
  roleLabel,
  dairyScopeSubtitle,
  data,
  layout,
  connectivityStatus,
  latencyMs,
  onRefreshStatus,
  navigateGuarded,
  onHeroRolePress,
  t,
}) => {
  const permissions = session?.permissions || [];
  const hasMetricsPerm = canAccessDashboardMetrics(permissions);
  const kpiStrings = resolveDashboardKpiStrings({
    metricsAllowed: data.metricsAllowed,
    isMetricsError: data.isMetricsError,
    metrics: data.metrics,
    t,
  });
  const scopeMetricsFallback = resolveScopeBlockedLabel(
    data.dataScope,
    hasMetricsPerm,
    t
  );

  const milkKpiValue = !data.metricsAllowed
    ? scopeMetricsFallback.value
    : kpiStrings.milkValue;
  const milkKpiSub = !data.metricsAllowed
    ? scopeMetricsFallback.subtitle
    : kpiStrings.milkSubtitle;
  const collectionKpiValue = !data.metricsAllowed
    ? scopeMetricsFallback.value
    : kpiStrings.collectionValue;
  const collectionKpiSub = !data.metricsAllowed
    ? scopeMetricsFallback.subtitle
    : kpiStrings.collectionSubtitle;

  const canOpenCollection = canAccessStaffModule(permissions, 'milk-collection');
  const canOpenBilling = canAccessStaffModule(permissions, 'billing-payments');
  const canOpenFarmers = canAccessStaffModule(permissions, 'farmers');

  const hasApprovalsPerm =
    canReadPendingCustomers(permissions) || hasMetricsPerm;
  const approvalsAllowed = data.pendingCustomersAllowed || data.metricsAllowed;
  const approvalsLoading =
    (data.pendingCustomersAllowed && data.isLoadingPendingCustomers) ||
    (!data.pendingCustomersAllowed && data.isLoadingMetrics);
  const approvalsError =
    (data.pendingCustomersAllowed && data.isPendingCustomersError) ||
    (!data.pendingCustomersAllowed && data.isMetricsError);
  const pendingCount = data.pendingCustomersAllowed && data.pendingCustomers
    ? data.pendingCustomers.count
    : data.metrics?.pendingApprovals ?? 0;
  const scopeApprovalsFallback = resolveScopeBlockedLabel(
    data.dataScope,
    hasApprovalsPerm,
    t
  );

  const approvalsValue = !approvalsAllowed
    ? scopeApprovalsFallback.value
    : approvalsError
    ? t('dashboardKpiUnavailable')
    : formatIndianInteger(pendingCount);
  const approvalsSub = !approvalsAllowed
    ? scopeApprovalsFallback.subtitle
    : approvalsError
    ? t('dashboardKpiRetryHint')
    : pendingCount > 0
    ? t('dashboardActionTag')
    : t('roleHomeManagerNoPending');

  const activeShiftSession = data.activeSession?.activeSession || null;
  const openShiftsCount = data.sessionsAllowed
    ? data.sessions.filter((s) => s.status === 'OPEN').length
    : activeShiftSession
    ? (data.activeSession?.isCollectionOpen || activeShiftSession.status === 'OPEN' ? 1 : 0)
    : 0;
  const shiftSummaryAllowed = data.sessionsAllowed || data.activeSessionAllowed;
  const managerActivities =
    data.upcomingActivities.length > 0
      ? data.upcomingActivities
      : activeShiftSession
      ? buildUpcomingActivities({
          metrics: null,
          sessions: [activeShiftSession],
          permissions,
        })
      : [];

  const visibleTiles = getVisibleRoleQuickTiles(permissions, MANAGER_TILE_ORDER);
  const connectivitySubtitle = buildConnectivitySubtitle(connectivityStatus, latencyMs, t);

  return (
    <View testID="role-home-manager" style={styles.root}>
      <HeroBannerCard
        testID="role-hero-banner"
        greeting={t('roleHomeManagerGreeting')}
        title={session?.fullName || roleLabel}
        subtitle={dairyScopeSubtitle}
        roleLabel={roleLabel}
        badgeVariant="brass"
        showPastureArtwork
        onRolePress={onHeroRolePress}
      />

      <MissingCenterNoticeBanner dataScope={data.dataScope} t={t} />

      <View testID="manager-kpi-row" style={[styles.kpiRow, { gap: layout.kpiGap }]}>
        <KpiCard
          testID="kpi-todays-milk"
          label={t('dashboardKpiMilkLabel')}
          value={milkKpiValue}
          subtitle={milkKpiSub}
          subtitleNumberOfLines={2}
          tone="blue"
          layout={layout.kpiLayout}
          loading={data.isLoadingMetrics}
          icon={<MilkCanKpiIcon size={layout.kpiIconSize} />}
          onPress={
            canOpenCollection ? () => navigateGuarded('/(staff)/module/milk-collection') : undefined
          }
        />
        <KpiCard
          testID="kpi-collection-value"
          label={t('dashboardKpiValueLabel')}
          value={collectionKpiValue}
          subtitle={collectionKpiSub}
          subtitleNumberOfLines={2}
          tone="green"
          layout={layout.kpiLayout}
          loading={data.isLoadingMetrics}
          icon={<RupeeKpiIcon size={layout.kpiIconSize} />}
          onPress={
            canOpenBilling ? () => navigateGuarded('/(staff)/module/billing-payments') : undefined
          }
        />
        <KpiCard
          testID="kpi-manager-approvals"
          label={t('roleHomeManagerKpiApprovals')}
          value={approvalsValue}
          subtitle={approvalsSub}
          subtitleNumberOfLines={2}
          tone="amber"
          layout={layout.kpiLayout}
          loading={approvalsLoading}
          icon={<FarmersGroupKpiIcon size={layout.kpiIconSize} />}
          onPress={canOpenFarmers ? () => navigateGuarded('/(staff)/module/farmers') : undefined}
        />
      </View>

      {data.metricsAllowed && !data.isMetricsError && data.metrics && !data.metrics.isQuantityAggregateSafe ? (
        <StaffMixedUnitsNoticeBanner t={t} />
      ) : null}

      {data.metricsAllowed && data.isMetricsError ? (
        <StaffErrorRetryBanner
          message={t('dashboardMetricsErrorBanner')}
          retryLabel={t('dashboardRetryBtn')}
          onRetry={onRefreshStatus}
        />
      ) : null}

      <View testID="manager-operations-summary">
        <ClayCard variant="raised" style={styles.summaryCard}>
          <View style={styles.cardHeaderRow}>
            <Text style={styles.cardHeaderTitle}>{t('roleHomeManagerCenterSummaryTitle')}</Text>
            <ClayBadge label={roleLabel} variant="sage" />
          </View>
          <PanelSummaryRow
            label={t('roleHomeManagerKpiOpenShifts')}
            value={
              shiftSummaryAllowed
                ? formatIndianInteger(openShiftsCount)
                : t('dashboardKpiRestricted')
            }
            badge={
              data.activeSessionAllowed && data.activeSession?.isCollectionOpen
                ? t('roleHomeSupervisorStatusOpen')
                : undefined
            }
            badgeVariant="success"
          />
          <PanelSummaryRow
            label={t('dashboardKpiFarmersLabel')}
            value={data.metricsAllowed ? kpiStrings.farmersValue : scopeMetricsFallback.value}
          />
          <PanelSummaryRow
            label={t('dashboardActivityDevicesNotOnline')}
            value={
              data.metricsAllowed && data.metrics
                ? formatIndianInteger(data.metrics.offlineDevicesCount)
                : data.metricsAllowed
                ? t('dashboardKpiUnavailable')
                : scopeMetricsFallback.value
            }
          />
        </ClayCard>
      </View>

      <SectionHeading title={t('roleHomeManagerPriorityModules')} />
      <StaffQuickModuleGrid
        testID="manager-module-grid"
        tiles={visibleTiles}
        tileGap={layout.tileGap}
        tileWidthPx={layout.tileWidthPx}
        tileIconSize={layout.tileIconSize}
        onTilePress={(tile) => navigateGuarded(tile.route)}
        t={t}
      />

      <StaffSecurityConnectivityStrip
        title={t('dashboardSafeSecureTitle')}
        subtitle={connectivitySubtitle}
        checking={connectivityStatus === 'CHECKING' || data.isAnyFetching}
        onSecurityPress={() => navigateGuarded('/(staff)/security')}
        onRefreshStatus={onRefreshStatus}
        t={t}
      />

      <StaffUpcomingActivitiesCard
        metricsAllowed={data.metricsAllowed}
        sessionsAllowed={shiftSummaryAllowed}
        isLoadingMetrics={data.isLoadingMetrics}
        isLoadingSessions={data.isLoadingSessions || data.isLoadingActiveSession}
        isMetricsError={data.isMetricsError}
        isSessionsError={data.isSessionsError || data.isActiveSessionError}
        upcomingActivities={managerActivities}
        onViewAll={() => navigateGuarded('/(staff)/notifications')}
        onRetry={onRefreshStatus}
        onActivityPress={navigateGuarded}
        t={t}
      />
    </View>
  );
};

const SupervisorHomeView: React.FC<RoleHomeProps> = ({
  session,
  roleLabel,
  dairyScopeSubtitle,
  data,
  layout,
  connectivityStatus,
  latencyMs,
  onRefreshStatus,
  navigateGuarded,
  onHeroRolePress,
  t,
}) => {
  const permissions = session?.permissions || [];
  const shiftPermission = data.activeSessionAllowed || data.sessionsAllowed;
  const openSession =
    data.activeSession?.activeSession ||
    data.sessions.find((s) => s.status === 'OPEN') ||
    data.sessions[0] ||
    null;
  const isShiftOpen = Boolean(
    data.activeSession?.isCollectionOpen || openSession?.status === 'OPEN'
  );

  const shiftLoading =
    (data.activeSessionAllowed && data.isLoadingActiveSession) ||
    (data.sessionsAllowed && data.isLoadingSessions);
  const shiftError =
    (data.activeSessionAllowed && data.isActiveSessionError && !openSession) ||
    (data.sessionsAllowed && data.isSessionsError && data.sessions.length === 0 && !openSession);

  const shiftStatusValue = !shiftPermission
    ? t('dashboardKpiRestricted')
    : shiftError
    ? t('dashboardKpiUnavailable')
    : isShiftOpen
    ? t('roleHomeSupervisorStatusOpen')
    : t('roleHomeSupervisorStatusClosed');

  const shiftStatusSub = !shiftPermission
    ? t('dashboardKpiRestrictedHint')
    : shiftError
    ? t('dashboardKpiRetryHint')
    : openSession?.shift || data.activeSession?.nextWindowLabel || undefined;

  const entriesAllowed = shiftPermission || data.metricsAllowed;
  const entriesCount =
    openSession?.transactionCount ?? data.metrics?.todayTransactionCount ?? 0;
  const entriesValue = !entriesAllowed
    ? t('dashboardKpiRestricted')
    : shiftError && !data.metrics
    ? t('dashboardKpiUnavailable')
    : formatIndianInteger(entriesCount);
  const entriesSub = !entriesAllowed
    ? t('dashboardKpiRestrictedHint')
    : openSession?.sessionCode || t('dashboardKpiEntriesSuffix');

  // Gate 4.3.1.2 mixed-unit safety preserved strictly
  const kpiStrings = resolveDashboardKpiStrings({
    metricsAllowed: data.metricsAllowed || shiftPermission,
    isMetricsError: data.isMetricsError && !openSession,
    metrics: data.metrics,
    t,
  });

  const visibleTiles = getVisibleRoleQuickTiles(permissions, SUPERVISOR_TILE_ORDER);
  const connectivitySubtitle = buildConnectivitySubtitle(connectivityStatus, latencyMs, t);

  return (
    <View testID="role-home-supervisor" style={styles.root}>
      <HeroBannerCard
        testID="role-hero-banner"
        greeting={t('roleHomeSupervisorGreeting')}
        title={session?.fullName || roleLabel}
        subtitle={dairyScopeSubtitle}
        roleLabel={roleLabel}
        badgeVariant="brass"
        showPastureArtwork={false}
        onRolePress={onHeroRolePress}
      />

      <View testID="supervisor-kpi-row" style={[styles.kpiRow, { gap: layout.kpiGap }]}>
        <KpiCard
          testID="kpi-supervisor-shift-status"
          label={t('roleHomeSupervisorKpiShiftStatus')}
          value={shiftStatusValue}
          subtitle={shiftStatusSub}
          tone={isShiftOpen ? 'green' : 'amber'}
          layout={layout.kpiLayout}
          loading={shiftLoading}
          icon={<ClockOutlineIcon size={layout.kpiIconSize} color={DFARM_COLORS.forest} />}
          onPress={
            canAccessStaffModule(permissions, 'milk-collection')
              ? () => navigateGuarded('/(staff)/module/milk-collection')
              : undefined
          }
        />
        <KpiCard
          testID="kpi-supervisor-entries"
          label={t('roleHomeSupervisorKpiEntries')}
          value={entriesValue}
          subtitle={entriesSub}
          tone="blue"
          layout={layout.kpiLayout}
          loading={shiftLoading || data.isLoadingMetrics}
          icon={<TaskDocIcon size={layout.kpiIconSize} color="#1E5F8A" />}
        />
        <KpiCard
          testID="kpi-supervisor-milk"
          label={t('dashboardKpiMilkLabel')}
          value={
            !entriesAllowed
              ? t('dashboardKpiRestricted')
              : openSession && !openSession.isQuantityAggregateSafe
              ? t('dashboardKpiMixedUnitsValue')
              : kpiStrings.milkValue
          }
          subtitle={
            !entriesAllowed
              ? t('dashboardKpiRestrictedHint')
              : openSession && !openSession.isQuantityAggregateSafe
              ? t('dashboardKpiMixedUnitsSub')
              : kpiStrings.milkSubtitle
          }
          subtitleNumberOfLines={2}
          tone="forest"
          layout={layout.kpiLayout}
          loading={data.isLoadingMetrics}
          icon={<MilkCanKpiIcon size={layout.kpiIconSize} />}
        />
      </View>

      {entriesAllowed && !shiftError ? <StaffMixedUnitsNoticeBanner t={t} /> : null}

      <View testID="supervisor-shift-panel">
        <ClayCard variant="raised" style={styles.summaryCard}>
          <View style={styles.cardHeaderRow}>
            <Text style={styles.cardHeaderTitle}>{t('roleHomeSupervisorPanelTitle')}</Text>
            <ClayBadge
              label={isShiftOpen ? t('roleHomeSupervisorStatusOpen') : t('roleHomeSupervisorStatusClosed')}
              variant={isShiftOpen ? 'success' : 'neutral'}
            />
          </View>
          {openSession ? (
            <PanelSummaryRow
              label={openSession.shift}
              value={`${formatIndianInteger(openSession.transactionCount)} ${t('dashboardKpiEntriesSuffix')}`}
              badge={openSession.sessionCode || undefined}
            />
          ) : null}
          <Text style={styles.advisoryNote}>{t('roleHomeSupervisorGapNote')}</Text>
        </ClayCard>
      </View>

      <SectionHeading title={t('roleHomeSupervisorQuickOps')} />
      <StaffQuickModuleGrid
        testID="supervisor-module-grid"
        tiles={visibleTiles}
        tileGap={layout.tileGap}
        tileWidthPx={layout.tileWidthPx}
        tileIconSize={layout.tileIconSize}
        onTilePress={(tile) => navigateGuarded(tile.route)}
        t={t}
      />

      <MissingCenterNoticeBanner dataScope={data.dataScope} t={t} />

      <StaffSecurityConnectivityStrip
        title={t('dashboardSafeSecureTitle')}
        subtitle={connectivitySubtitle}
        checking={connectivityStatus === 'CHECKING' || data.isAnyFetching}
        onSecurityPress={() => navigateGuarded('/(staff)/security')}
        onRefreshStatus={onRefreshStatus}
        t={t}
      />

      <StaffUpcomingActivitiesCard
        metricsAllowed={data.metricsAllowed}
        sessionsAllowed={data.sessionsAllowed || data.activeSessionAllowed}
        isLoadingMetrics={data.isLoadingMetrics}
        isLoadingSessions={data.isLoadingSessions || data.isLoadingActiveSession}
        isMetricsError={data.isMetricsError}
        isSessionsError={data.isSessionsError || data.isActiveSessionError}
        upcomingActivities={
          data.upcomingActivities.length > 0
            ? data.upcomingActivities
            : openSession
            ? buildUpcomingActivities({ metrics: null, sessions: [openSession], permissions })
            : []
        }
        onViewAll={() => navigateGuarded('/(staff)/notifications')}
        onRetry={onRefreshStatus}
        onActivityPress={navigateGuarded}
        t={t}
      />
    </View>
  );
};

const AccountantHomeView: React.FC<RoleHomeProps> = ({
  session,
  roleLabel,
  dairyScopeSubtitle,
  data,
  layout,
  connectivityStatus,
  latencyMs,
  onRefreshStatus,
  navigateGuarded,
  onHeroRolePress,
  t,
}) => {
  const permissions = session?.permissions || [];
  const cashBankFallback = resolveScopeBlockedLabel(
    data.dataScope,
    canReadCashBankBook(permissions),
    t
  );
  const payablesFallback = resolveScopeBlockedLabel(
    data.dataScope,
    canAccessDashboardMetrics(permissions),
    t
  );
  const batchesFallback = resolveScopeBlockedLabel(
    data.dataScope,
    canReadPaymentBatches(permissions),
    t
  );

  const cashBankValue = !data.cashBankAllowed
    ? cashBankFallback.value
    : data.isCashBankError
    ? t('dashboardKpiUnavailable')
    : formatInrCurrency(data.cashBank?.netCombinedCashAndBank ?? 0);
  const cashBankSub = !data.cashBankAllowed
    ? cashBankFallback.subtitle
    : data.isCashBankError
    ? t('dashboardKpiRetryHint')
    : data.cashBank
    ? `${t('roleHomeAccountantCashLabel')} ${formatInrCurrency(data.cashBank.netCashBalance)} · ${t('roleHomeAccountantBankLabel')} ${formatInrCurrency(data.cashBank.netBankBalance)}`
    : undefined;

  const payablesValue = !data.metricsAllowed
    ? payablesFallback.value
    : data.isMetricsError
    ? t('dashboardKpiUnavailable')
    : formatInrCurrency(data.metrics?.totalCustomerPayables ?? 0);
  const payablesSub = !data.metricsAllowed
    ? payablesFallback.subtitle
    : data.isMetricsError
    ? t('dashboardKpiRetryHint')
    : data.metrics
    ? `${t('dashboardKpiValueLabel')}: ${formatInrCurrency(data.metrics.todayTotalAmount)}`
    : undefined;

  const batchesValue = !data.paymentBatchesAllowed
    ? batchesFallback.value
    : data.isPaymentBatchesError
    ? t('dashboardKpiUnavailable')
    : formatIndianInteger(data.paymentBatches?.pendingCount ?? 0);
  const batchesSub = !data.paymentBatchesAllowed
    ? batchesFallback.subtitle
    : data.isPaymentBatchesError
    ? t('dashboardKpiRetryHint')
    : data.paymentBatches
    ? data.paymentBatches.pendingCount > 0
      ? formatInrCurrency(data.paymentBatches.pendingTotalAmount)
      : `${t('roleHomeAccountantBatchesSub')}: ${formatIndianInteger(data.paymentBatches.totalBatches)}`
    : undefined;

  const hasAnyError =
    (data.cashBankAllowed && data.isCashBankError) ||
    (data.metricsAllowed && data.isMetricsError) ||
    (data.paymentBatchesAllowed && data.isPaymentBatchesError);

  const visibleTiles = getVisibleRoleQuickTiles(permissions, ACCOUNTANT_TILE_ORDER);
  const connectivitySubtitle = buildConnectivitySubtitle(connectivityStatus, latencyMs, t);

  return (
    <View testID="role-home-accountant" style={styles.root}>
      <HeroBannerCard
        testID="role-hero-banner"
        greeting={t('roleHomeAccountantGreeting')}
        title={session?.fullName || roleLabel}
        subtitle={dairyScopeSubtitle}
        roleLabel={roleLabel}
        badgeVariant="brass"
        showPastureArtwork={false}
        onRolePress={onHeroRolePress}
      />

      <View testID="accountant-kpi-row" style={[styles.kpiRow, { gap: layout.kpiGap }]}>
        <KpiCard
          testID="kpi-accountant-cash-bank"
          label={t('roleHomeAccountantKpiCashBank')}
          value={cashBankValue}
          subtitle={cashBankSub}
          subtitleNumberOfLines={2}
          tone="green"
          layout={layout.kpiLayout}
          loading={data.isLoadingCashBank}
          icon={<LedgerTileIcon size={layout.kpiIconSize} />}
          onPress={
            canAccessStaffModule(permissions, 'ledger')
              ? () => navigateGuarded('/(staff)/module/ledger')
              : undefined
          }
        />
        <KpiCard
          testID="kpi-accountant-payables"
          label={t('roleHomeAccountantKpiPayables')}
          value={payablesValue}
          subtitle={payablesSub}
          subtitleNumberOfLines={2}
          tone="amber"
          layout={layout.kpiLayout}
          loading={data.isLoadingMetrics}
          icon={<RupeeKpiIcon size={layout.kpiIconSize} />}
          onPress={
            canAccessStaffModule(permissions, 'billing-payments')
              ? () => navigateGuarded('/(staff)/module/billing-payments')
              : undefined
          }
        />
        <KpiCard
          testID="kpi-accountant-batches"
          label={t('roleHomeAccountantKpiBatches')}
          value={batchesValue}
          subtitle={batchesSub}
          subtitleNumberOfLines={2}
          tone="blue"
          layout={layout.kpiLayout}
          loading={data.isLoadingPaymentBatches}
          icon={<BillingPaymentsTileIcon size={layout.kpiIconSize} />}
          onPress={
            canAccessStaffModule(permissions, 'billing-payments')
              ? () => navigateGuarded('/(staff)/module/billing-payments')
              : undefined
          }
        />
      </View>

      {hasAnyError ? (
        <StaffErrorRetryBanner
          message={t('dashboardMetricsErrorBanner')}
          retryLabel={t('dashboardRetryBtn')}
          onRetry={onRefreshStatus}
        />
      ) : null}

      <View testID="accountant-finance-summary">
        <ClayCard variant="raised" style={styles.summaryCard}>
          <View style={styles.cardHeaderRow}>
            <Text style={styles.cardHeaderTitle}>{t('roleHomeAccountantPanelTitle')}</Text>
            <ClayBadge label={roleLabel} variant="brass" />
          </View>
          <PanelSummaryRow
            label={t('roleHomeAccountantCashLabel')}
            value={
              !data.cashBankAllowed
                ? t('dashboardKpiRestricted')
                : data.isLoadingCashBank
                ? '—'
                : data.cashBank
                ? formatInrCurrency(data.cashBank.netCashBalance)
                : t('dashboardKpiUnavailable')
            }
          />
          <PanelSummaryRow
            label={t('roleHomeAccountantBankLabel')}
            value={
              !data.cashBankAllowed
                ? t('dashboardKpiRestricted')
                : data.isLoadingCashBank
                ? '—'
                : data.cashBank
                ? formatInrCurrency(data.cashBank.netBankBalance)
                : t('dashboardKpiUnavailable')
            }
          />
          <PanelSummaryRow
            label={t('roleHomeAccountantAdvancesLabel')}
            value={
              !data.advancesReportAllowed
                ? t('dashboardKpiRestricted')
                : data.isLoadingAdvancesReport
                ? '—'
                : data.isAdvancesReportError
                ? t('dashboardKpiUnavailable')
                : data.advancesReport
                ? formatInrCurrency(data.advancesReport.totalActiveOutstanding)
                : formatInrCurrency(0)
            }
            badge={
              data.advancesReportAllowed && data.advancesReport && data.advancesReport.activeCount > 0
                ? `${formatIndianInteger(data.advancesReport.activeCount)} ${t('roleHomeActiveCountLabel')}`
                : undefined
            }
          />
          <Text style={styles.advisoryNote}>{t('roleHomeAccountantSettlementNote')}</Text>
        </ClayCard>
      </View>

      <SectionHeading title={t('roleHomeAccountantQuickModules')} />
      <StaffQuickModuleGrid
        testID="accountant-module-grid"
        tiles={visibleTiles}
        tileGap={layout.tileGap}
        tileWidthPx={layout.tileWidthPx}
        tileIconSize={layout.tileIconSize}
        onTilePress={(tile) => navigateGuarded(tile.route)}
        t={t}
      />

      <StaffSecurityConnectivityStrip
        title={t('dashboardSafeSecureTitle')}
        subtitle={connectivitySubtitle}
        checking={connectivityStatus === 'CHECKING' || data.isAnyFetching}
        onSecurityPress={() => navigateGuarded('/(staff)/security')}
        onRefreshStatus={onRefreshStatus}
        t={t}
      />
    </View>
  );
};

const OperatorHomeView: React.FC<RoleHomeProps> = ({
  session,
  roleLabel,
  dairyScopeSubtitle,
  data,
  layout,
  connectivityStatus,
  latencyMs,
  onRefreshStatus,
  navigateGuarded,
  onHeroRolePress,
  t,
}) => {
  const permissions = session?.permissions || [];
  const shiftAllowed = data.activeSessionAllowed || data.sessionsAllowed;
  const activeShift =
    data.activeSession?.activeSession ||
    data.sessions.find((s) => s.status === 'OPEN') ||
    data.sessions[0] ||
    null;
  const isShiftOpen = Boolean(
    data.activeSession?.isCollectionOpen || activeShift?.status === 'OPEN'
  );
  const shiftError =
    (data.activeSessionAllowed && data.isActiveSessionError && !activeShift) ||
    (data.sessionsAllowed && data.isSessionsError && !activeShift);

  const canOpenScan = evaluateRouteAccess(session, '/(staff)/scan').allowed;
  const canOpenCollection = evaluateRouteAccess(session, '/(staff)/module/milk-collection').allowed;

  const primaryRoute = canOpenCollection
    ? '/(staff)/module/milk-collection'
    : canOpenScan
    ? '/(staff)/scan'
    : null;
  const primaryTitle = canOpenCollection
    ? t('roleHomeOperatorStartBtn')
    : t('roleHomeOperatorScanBtn');

  const visibleTiles = getVisibleRoleQuickTiles(permissions, OPERATOR_TILE_ORDER);
  const connectivitySubtitle = buildConnectivitySubtitle(
    connectivityStatus,
    latencyMs,
    t,
    t('roleHomeOnlineCheckNote')
  );

  return (
    <View testID="role-home-operator" style={styles.root}>
      <HeroBannerCard
        testID="role-hero-banner"
        greeting={t('roleHomeOperatorGreeting')}
        title={session?.fullName || roleLabel}
        subtitle={dairyScopeSubtitle}
        roleLabel={roleLabel}
        badgeVariant="sage"
        showPastureArtwork={false}
        onRolePress={onHeroRolePress}
      />

      <MissingCenterNoticeBanner dataScope={data.dataScope} t={t} />

      <View testID="operator-quick-entry-card">
        <ClayCard variant="raised" style={styles.operatorCard}>
          <View style={styles.cardHeaderRow}>
            <Text style={styles.cardHeaderTitle}>
              {!shiftAllowed
                ? t('dashboardKpiRestricted')
                : isShiftOpen
                ? `${
                    activeShift?.shift === 'EVENING'
                      ? t('farmerHomeEveningLabel')
                      : activeShift?.shift === 'MORNING'
                      ? 'MORNING'
                      : activeShift?.shift || 'MORNING'
                  } · ${t('roleHomeSupervisorStatusOpen')}`
                : t('roleHomeOperatorNoShift')}
            </Text>
            {shiftAllowed ? (
              <ClayBadge
                label={
                  isShiftOpen
                    ? t('roleHomeSupervisorStatusOpen')
                    : t('roleHomeSupervisorStatusClosed')
                }
                variant={isShiftOpen ? 'success' : 'neutral'}
              />
            ) : (
              <ClayBadge label={t('dashboardKpiRestricted')} variant="neutral" />
            )}
          </View>

          {data.activeSession?.nextWindowLabel ? (
            <Text style={styles.operatorWindowText}>
              {t('roleHomeOperatorNextWindow')}: {data.activeSession.nextWindowLabel}
            </Text>
          ) : null}

          {primaryRoute ? (
            <View testID="operator-primary-collect-btn">
              <ClayButton
                title={primaryTitle}
                variant="primary"
                size="lg"
                leftIcon={<QrScanIcon size={20} color="#FFFFFF" />}
                onPress={() => navigateGuarded(primaryRoute)}
              />
            </View>
          ) : null}

          {canOpenScan && canOpenCollection ? (
            <View testID="operator-secondary-scan-btn">
              <ClayButton
                title={t('roleHomeOperatorScanBtn')}
                variant="outline"
                size="md"
                onPress={() => navigateGuarded('/(staff)/scan')}
              />
            </View>
          ) : null}

          <Text style={styles.advisoryNote}>{t('roleHomeOperatorRestrictedNote')}</Text>
        </ClayCard>
      </View>

      <View testID="operator-kpi-row" style={[styles.kpiRow, { gap: layout.kpiGap }]}>
        <KpiCard
          testID="kpi-operator-shift"
          label={t('roleHomeSupervisorKpiShiftStatus')}
          value={
            !shiftAllowed
              ? t('dashboardKpiRestricted')
              : shiftError
              ? t('dashboardKpiUnavailable')
              : isShiftOpen
              ? t('roleHomeSupervisorStatusOpen')
              : t('roleHomeSupervisorStatusClosed')
          }
          subtitle={
            !shiftAllowed
              ? t('dashboardKpiRestrictedHint')
              : activeShift?.shift || data.activeSession?.nextWindowLabel || undefined
          }
          tone={isShiftOpen ? 'green' : 'amber'}
          layout={layout.kpiLayout}
          loading={data.isLoadingActiveSession || data.isLoadingSessions}
          icon={<ClockOutlineIcon size={layout.kpiIconSize} color={DFARM_COLORS.forest} />}
        />
        <KpiCard
          testID="kpi-operator-entries"
          label={t('roleHomeSupervisorKpiEntries')}
          value={
            !shiftAllowed
              ? t('dashboardKpiRestricted')
              : shiftError
              ? t('dashboardKpiUnavailable')
              : formatIndianInteger(activeShift?.transactionCount ?? 0)
          }
          subtitle={
            !shiftAllowed
              ? t('dashboardKpiRestrictedHint')
              : activeShift?.sessionCode || t('dashboardKpiEntriesSuffix')
          }
          tone="blue"
          layout={layout.kpiLayout}
          loading={data.isLoadingActiveSession || data.isLoadingSessions}
          icon={<MilkCanKpiIcon size={layout.kpiIconSize} />}
        />
        <KpiCard
          testID="kpi-operator-restricted"
          label={t('dashboardKpiValueLabel')}
          value={t('dashboardKpiRestricted')}
          subtitle={t('dashboardKpiRestrictedHint')}
          tone="amber"
          layout={layout.kpiLayout}
          icon={<RupeeKpiIcon size={layout.kpiIconSize} />}
        />
      </View>

      <SectionHeading title={t('roleHomeOperatorQuickActions')} />
      <StaffQuickModuleGrid
        testID="operator-module-grid"
        tiles={visibleTiles}
        tileGap={layout.tileGap}
        tileWidthPx={layout.tileWidthPx}
        tileIconSize={layout.tileIconSize}
        onTilePress={(tile) => navigateGuarded(tile.route)}
        t={t}
      />

      <StaffSecurityConnectivityStrip
        title={t('dashboardSafeSecureTitle')}
        subtitle={connectivitySubtitle}
        checking={connectivityStatus === 'CHECKING' || data.isAnyFetching}
        onSecurityPress={() => navigateGuarded('/(staff)/security')}
        onRefreshStatus={onRefreshStatus}
        t={t}
      />
    </View>
  );
};

const InventoryHomeView: React.FC<RoleHomeProps> = ({
  session,
  roleLabel,
  dairyScopeSubtitle,
  data,
  layout,
  connectivityStatus,
  latencyMs,
  onRefreshStatus,
  navigateGuarded,
  onHeroRolePress,
  t,
}) => {
  const permissions = session?.permissions || [];
  const productsPerm = data.feedProductsAllowed || data.feedFinancialAllowed;
  const productsLoading =
    (data.feedFinancialAllowed && data.isLoadingFeedFinancial) ||
    (data.feedProductsAllowed && data.isLoadingFeedProducts);
  const productsError =
    (data.feedFinancialAllowed && data.isFeedFinancialError && !data.feedProducts) ||
    (data.feedProductsAllowed && data.isFeedProductsError && !data.feedFinancial);

  const totalProducts =
    data.feedFinancial?.totalProducts ?? data.feedProducts?.totalProducts ?? 0;
  const lowStockCount =
    data.feedFinancial?.lowStockProductsCount ?? data.feedProducts?.lowStockCount ?? 0;

  const visibleTiles = getVisibleRoleQuickTiles(permissions, INVENTORY_TILE_ORDER);
  const connectivitySubtitle = buildConnectivitySubtitle(connectivityStatus, latencyMs, t);

  return (
    <View testID="role-home-inventory" style={styles.root}>
      <HeroBannerCard
        testID="role-hero-banner"
        greeting={t('roleHomeInventoryGreeting')}
        title={session?.fullName || roleLabel}
        subtitle={dairyScopeSubtitle}
        roleLabel={roleLabel}
        badgeVariant="brass"
        showPastureArtwork={false}
        onRolePress={onHeroRolePress}
      />

      <View testID="inventory-kpi-row" style={[styles.kpiRow, { gap: layout.kpiGap }]}>
        <KpiCard
          testID="kpi-inventory-products"
          label={t('roleHomeInventoryKpiProducts')}
          value={
            !productsPerm
              ? t('dashboardKpiRestricted')
              : productsError
              ? t('dashboardKpiUnavailable')
              : formatIndianInteger(totalProducts)
          }
          subtitle={
            !productsPerm
              ? t('dashboardKpiRestrictedHint')
              : `${t('roleHomeTotalCountLabel')}: ${formatIndianInteger(totalProducts)}`
          }
          tone="blue"
          layout={layout.kpiLayout}
          loading={productsLoading}
          icon={<StockInventoryTileIcon size={layout.kpiIconSize} />}
          onPress={
            canAccessStaffModule(permissions, 'stock-inventory')
              ? () => navigateGuarded('/(staff)/module/stock-inventory')
              : undefined
          }
        />
        <KpiCard
          testID="kpi-inventory-low-stock"
          label={t('roleHomeInventoryKpiLowStock')}
          value={
            !productsPerm
              ? t('dashboardKpiRestricted')
              : productsError
              ? t('dashboardKpiUnavailable')
              : formatIndianInteger(lowStockCount)
          }
          subtitle={
            !productsPerm
              ? t('dashboardKpiRestrictedHint')
              : lowStockCount > 0
              ? t('dashboardActionTag')
              : t('roleHomeManagerNoPending')
          }
          tone="amber"
          layout={layout.kpiLayout}
          loading={productsLoading}
          icon={<TaskDocIcon size={layout.kpiIconSize} color="#B86B2B" />}
        />
        <KpiCard
          testID="kpi-inventory-value"
          label={t('roleHomeInventoryKpiValue')}
          value={
            !data.feedFinancialAllowed
              ? resolveScopeBlockedLabel(
                  data.dataScope,
                  canReadFeedFinancialSummary(permissions),
                  t
                ).value
              : data.isFeedFinancialError
              ? t('dashboardKpiUnavailable')
              : formatInrCurrency(data.feedFinancial?.totalInventoryValueAtCost ?? 0)
          }
          subtitle={
            !data.feedFinancialAllowed
              ? resolveScopeBlockedLabel(
                  data.dataScope,
                  canReadFeedFinancialSummary(permissions),
                  t
                ).subtitle
              : data.isFeedFinancialError
              ? t('dashboardKpiRetryHint')
              : data.feedFinancial
              ? `${t('roleHomeInventorySupplierPayable')}: ${formatInrCurrency(data.feedFinancial.supplierPayableOutstanding)}`
              : undefined
          }
          subtitleNumberOfLines={2}
          tone="green"
          layout={layout.kpiLayout}
          loading={data.isLoadingFeedFinancial}
          icon={<RupeeKpiIcon size={layout.kpiIconSize} />}
        />
      </View>

      {(data.feedProductsAllowed && data.isFeedProductsError) ||
      (data.feedFinancialAllowed && data.isFeedFinancialError) ? (
        <StaffErrorRetryBanner
          message={t('dashboardMetricsErrorBanner')}
          retryLabel={t('dashboardRetryBtn')}
          onRetry={onRefreshStatus}
        />
      ) : null}

      <View testID="inventory-low-stock-card">
        <ClayCard variant="raised" style={styles.summaryCard}>
          <View style={styles.cardHeaderRow}>
            <Text style={styles.cardHeaderTitle}>{t('roleHomeInventoryWatchlistTitle')}</Text>
            <ClayBadge
              label={
                data.feedProductsAllowed
                  ? formatIndianInteger(lowStockCount)
                  : t('dashboardKpiRestricted')
              }
              variant={lowStockCount > 0 ? 'warning' : 'success'}
            />
          </View>

          {!data.feedProductsAllowed ? (
            <Text style={styles.advisoryNote}>{t('dashboardKpiRestrictedHint')}</Text>
          ) : data.isFeedProductsError ? (
            <Text style={styles.advisoryNote}>{t('dashboardActivityErrorDesc')}</Text>
          ) : !data.feedProducts || data.feedProducts.lowStockItems.length === 0 ? (
            <Text style={styles.advisoryNote}>{t('roleHomeInventoryWatchlistEmpty')}</Text>
          ) : (
            data.feedProducts.lowStockItems.slice(0, 4).map((item) => (
              <PanelSummaryRow
                key={item.id}
                label={item.code ? `${item.name} (${item.code})` : item.name}
                value={`${item.currentStock} ${item.baseUnit}`}
                badge={`${t('roleHomeInventoryMinLabel')} ${item.minimumStockLevel}`}
                badgeVariant="warning"
              />
            ))
          )}

          {data.feedFinancialAllowed && data.feedFinancial ? (
            <PanelSummaryRow
              label={t('roleHomeInventoryCustomerDue')}
              value={formatInrCurrency(data.feedFinancial.customerFeedOutstandingNet)}
            />
          ) : null}
        </ClayCard>
      </View>

      <SectionHeading title={t('roleHomeInventoryQuickActions')} />
      <StaffQuickModuleGrid
        testID="inventory-module-grid"
        tiles={visibleTiles}
        tileGap={layout.tileGap}
        tileWidthPx={layout.tileWidthPx}
        tileIconSize={layout.tileIconSize}
        onTilePress={(tile) => navigateGuarded(tile.route)}
        t={t}
      />

      <StaffSecurityConnectivityStrip
        title={t('dashboardSafeSecureTitle')}
        subtitle={connectivitySubtitle}
        checking={connectivityStatus === 'CHECKING' || data.isAnyFetching}
        onSecurityPress={() => navigateGuarded('/(staff)/security')}
        onRefreshStatus={onRefreshStatus}
        t={t}
      />
    </View>
  );
};

const RegistrationHomeView: React.FC<RoleHomeProps> = ({
  session,
  roleLabel,
  dairyScopeSubtitle,
  data,
  layout,
  connectivityStatus,
  latencyMs,
  onRefreshStatus,
  navigateGuarded,
  onHeroRolePress,
  t,
}) => {
  const permissions = session?.permissions || [];
  const hasBiometricsOrRfid = hasEffectivePermission(permissions, [
    'customers:identify_face',
    'customers:identify_rfid',
    'biometrics:manage',
    'rfid:manage',
  ]);
  const hasManualLookup = hasEffectivePermission(permissions, [
    'customers:identify_manual',
    'customers:read',
  ]);
  const identityValue = hasBiometricsOrRfid
    ? t('roleHomeRegFaceRfidReady')
    : hasManualLookup
    ? t('roleHomeRegLookupOnly')
    : t('dashboardKpiRestricted');

  const visibleTiles = getVisibleRoleQuickTiles(permissions, REGISTRATION_TILE_ORDER);
  const connectivitySubtitle = buildConnectivitySubtitle(connectivityStatus, latencyMs, t);

  return (
    <View testID="role-home-registration" style={styles.root}>
      <HeroBannerCard
        testID="role-hero-banner"
        greeting={t('roleHomeRegGreeting')}
        title={session?.fullName || roleLabel}
        subtitle={dairyScopeSubtitle}
        roleLabel={roleLabel}
        badgeVariant="sage"
        showPastureArtwork={false}
        onRolePress={onHeroRolePress}
      />

      <MissingCenterNoticeBanner dataScope={data.dataScope} t={t} />

      <View testID="registration-kpi-row" style={[styles.kpiRow, { gap: layout.kpiGap }]}>
        <KpiCard
          testID="kpi-registration-pending"
          label={t('roleHomeRegKpiPending')}
          value={
            !data.pendingCustomersAllowed
              ? resolveScopeBlockedLabel(
                  data.dataScope,
                  canReadPendingCustomers(permissions),
                  t
                ).value
              : data.isPendingCustomersError
              ? t('dashboardKpiUnavailable')
              : formatIndianInteger(data.pendingCustomers?.count ?? 0)
          }
          subtitle={
            !data.pendingCustomersAllowed
              ? resolveScopeBlockedLabel(
                  data.dataScope,
                  canReadPendingCustomers(permissions),
                  t
                ).subtitle
              : (data.pendingCustomers?.count ?? 0) > 0
              ? t('dashboardActionTag')
              : t('roleHomeManagerNoPending')
          }
          subtitleNumberOfLines={2}
          tone="amber"
          layout={layout.kpiLayout}
          loading={data.isLoadingPendingCustomers}
          icon={<TaskDocIcon size={layout.kpiIconSize} color="#B86B2B" />}
          onPress={
            canAccessStaffModule(permissions, 'farmers')
              ? () => navigateGuarded('/(staff)/module/farmers')
              : undefined
          }
        />
        <KpiCard
          testID="kpi-registration-directory"
          label={t('roleHomeRegKpiDirectory')}
          value={
            !data.directoryCountAllowed
              ? data.dataScope.mode === 'MISSING_CENTER' || data.dataScope.mode === 'INCONSISTENT'
                ? t('dashboardKpiUnavailable')
                : t('dashboardKpiRestricted')
              : data.isDirectoryCountError
              ? t('dashboardKpiUnavailable')
              : formatIndianInteger(data.directoryCount?.totalRegisteredFarmers ?? 0)
          }
          subtitle={
            !data.directoryCountAllowed
              ? data.dataScope.mode === 'MISSING_CENTER' || data.dataScope.mode === 'INCONSISTENT'
                ? t('roleHomeMissingCenterTitle')
                : t('dashboardKpiRestrictedHint')
              : t('dashboardKpiFarmersLabel')
          }
          subtitleNumberOfLines={2}
          tone="green"
          layout={layout.kpiLayout}
          loading={data.isLoadingDirectoryCount}
          icon={<FarmersGroupKpiIcon size={layout.kpiIconSize} />}
        />
        <KpiCard
          testID="kpi-registration-identity"
          label={t('roleHomeRegKpiIdentity')}
          value={identityValue}
          subtitle={
            hasBiometricsOrRfid || hasManualLookup
              ? roleLabel
              : t('dashboardKpiRestrictedHint')
          }
          tone="forest"
          layout={layout.kpiLayout}
          icon={<SecurityShieldSolidIcon size={layout.kpiIconSize} color={DFARM_COLORS.forest} />}
          onPress={
            canAccessStaffModule(permissions, 'biometrics-rfid')
              ? () => navigateGuarded('/(staff)/module/biometrics-rfid')
              : undefined
          }
        />
      </View>

      <View testID="registration-pending-card">
        <ClayCard variant="raised" style={styles.summaryCard}>
          <View style={styles.cardHeaderRow}>
            <Text style={styles.cardHeaderTitle}>{t('roleHomeRegQueueTitle')}</Text>
            <ClayBadge
              label={
                data.pendingCustomersAllowed
                  ? formatIndianInteger(data.pendingCustomers?.count ?? 0)
                  : !data.dataScope.isOrganizationWide && canReadPendingCustomers(permissions)
                  ? t('roleHomeCenterScopeRestricted')
                  : t('dashboardKpiRestricted')
              }
              variant={(data.pendingCustomers?.count ?? 0) > 0 ? 'warning' : 'neutral'}
            />
          </View>

          {!data.pendingCustomersAllowed ? (
            <Text style={styles.advisoryNote}>
              {!data.dataScope.isOrganizationWide && canReadPendingCustomers(permissions)
                ? t('roleHomePendingQueueCenterRestrictedDesc')
                : t('dashboardKpiRestrictedHint')}
            </Text>
          ) : data.isPendingCustomersError ? (
            <View style={styles.inlineRetryRow}>
              <Text style={styles.advisoryNote}>{t('dashboardActivityErrorDesc')}</Text>
              <ClayButton
                title={t('dashboardRetryBtn')}
                variant="outline"
                size="sm"
                onPress={onRefreshStatus}
              />
            </View>
          ) : !data.pendingCustomers || data.pendingCustomers.items.length === 0 ? (
            <Text style={styles.advisoryNote}>{t('roleHomeRegQueueEmpty')}</Text>
          ) : (
            data.pendingCustomers.items.slice(0, 4).map((item) => (
              <PanelSummaryRow
                key={item.id}
                label={item.fullName}
                value={formatMaskedOrCode(
                  item.farmerCode,
                  item.phoneMasked,
                  t('staffPendingReviewBadge')
                )}
                badge={t('dashboardActionTag')}
                badgeVariant="warning"
              />
            ))
          )}
        </ClayCard>
      </View>

      <SectionHeading title={t('roleHomeRegQuickActions')} />
      <StaffQuickModuleGrid
        testID="registration-module-grid"
        tiles={visibleTiles}
        tileGap={layout.tileGap}
        tileWidthPx={layout.tileWidthPx}
        tileIconSize={layout.tileIconSize}
        onTilePress={(tile) => navigateGuarded(tile.route)}
        t={t}
      />

      <StaffSecurityConnectivityStrip
        title={t('dashboardSafeSecureTitle')}
        subtitle={connectivitySubtitle}
        checking={connectivityStatus === 'CHECKING' || data.isAnyFetching}
        onSecurityPress={() => navigateGuarded('/(staff)/security')}
        onRefreshStatus={onRefreshStatus}
        t={t}
      />

      <StaffUpcomingActivitiesCard
        metricsAllowed={data.metricsAllowed}
        sessionsAllowed={data.sessionsAllowed}
        isLoadingMetrics={data.isLoadingMetrics}
        isLoadingSessions={data.isLoadingSessions}
        isMetricsError={data.isMetricsError}
        isSessionsError={data.isSessionsError}
        upcomingActivities={data.upcomingActivities}
        onViewAll={() => navigateGuarded('/(staff)/notifications')}
        onRetry={onRefreshStatus}
        onActivityPress={navigateGuarded}
        t={t}
      />
    </View>
  );
};

const CustomRoleHomeView: React.FC<RoleHomeProps> = ({
  session,
  roleLabel,
  dairyScopeSubtitle,
  data,
  layout,
  connectivityStatus,
  latencyMs,
  onRefreshStatus,
  navigateGuarded,
  onHeroRolePress,
  t,
}) => {
  const permissions = session?.permissions || [];
  const kpiStrings = resolveDashboardKpiStrings({
    metricsAllowed: data.metricsAllowed,
    isMetricsError: data.isMetricsError,
    metrics: data.metrics,
    t,
  });

  const allPermittedTiles = getVisibleOwnerCommandTiles(permissions);
  const biometricTile = getVisibleRoleQuickTiles(permissions, ['biometrics-rfid']);
  const visibleTiles: StaffQuickTileDescriptor[] = [
    ...allPermittedTiles,
    ...biometricTile,
  ];
  const connectivitySubtitle = buildConnectivitySubtitle(connectivityStatus, latencyMs, t);

  const hasAnyAuthorizedDataCard =
    data.metricsAllowed ||
    data.cashBankAllowed ||
    data.feedFinancialAllowed ||
    data.feedProductsAllowed ||
    data.pendingCustomersAllowed ||
    data.activeSessionAllowed ||
    data.sessionsAllowed;

  return (
    <View testID="role-home-custom" style={styles.root}>
      <HeroBannerCard
        testID="role-hero-banner"
        greeting={t('roleHomeCustomGreeting')}
        title={session?.fullName || roleLabel}
        subtitle={dairyScopeSubtitle}
        roleLabel={roleLabel}
        badgeVariant="ivory"
        showPastureArtwork={false}
        onRolePress={onHeroRolePress}
      />

      <MissingCenterNoticeBanner dataScope={data.dataScope} t={t} />

      <View testID="custom-permission-summary">
        <ClayCard variant="inset" style={styles.summaryCard}>
          <View style={styles.cardHeaderRow}>
            <Text style={styles.cardHeaderTitle}>{t('roleHomeCustomGreeting')}</Text>
            <ClayBadge label={roleLabel} variant="neutral" />
          </View>
          <Text style={styles.advisoryNote}>{t('roleHomeCustomPermDesc')}</Text>
        </ClayCard>
      </View>

      {hasAnyAuthorizedDataCard ? (
        <View testID="custom-kpi-row" style={[styles.kpiRow, { gap: layout.kpiGap }]}>
          {data.metricsAllowed ? (
            <>
              <KpiCard
                testID="kpi-custom-milk"
                label={t('dashboardKpiMilkLabel')}
                value={kpiStrings.milkValue}
                subtitle={kpiStrings.milkSubtitle}
                subtitleNumberOfLines={2}
                tone="blue"
                layout={layout.kpiLayout}
                loading={data.isLoadingMetrics}
                icon={<MilkCanKpiIcon size={layout.kpiIconSize} />}
              />
              <KpiCard
                testID="kpi-custom-value"
                label={t('dashboardKpiValueLabel')}
                value={kpiStrings.collectionValue}
                subtitle={kpiStrings.collectionSubtitle}
                tone="green"
                layout={layout.kpiLayout}
                loading={data.isLoadingMetrics}
                icon={<RupeeKpiIcon size={layout.kpiIconSize} />}
              />
            </>
          ) : null}

          {!data.metricsAllowed && data.cashBankAllowed ? (
            <KpiCard
              testID="kpi-custom-cash-bank"
              label={t('roleHomeAccountantKpiCashBank')}
              value={
                data.isCashBankError
                  ? t('dashboardKpiUnavailable')
                  : formatInrCurrency(data.cashBank?.netCombinedCashAndBank ?? 0)
              }
              tone="green"
              layout={layout.kpiLayout}
              loading={data.isLoadingCashBank}
              icon={<AdvancesTileIcon size={layout.kpiIconSize} />}
            />
          ) : null}

          {(data.feedFinancialAllowed || data.feedProductsAllowed) && !data.metricsAllowed ? (
            <KpiCard
              testID="kpi-custom-inventory"
              label={t('roleHomeInventoryKpiProducts')}
              value={formatIndianInteger(
                data.feedFinancial?.totalProducts ?? data.feedProducts?.totalProducts ?? 0
              )}
              tone="amber"
              layout={layout.kpiLayout}
              loading={data.isLoadingFeedFinancial || data.isLoadingFeedProducts}
              icon={<StockInventoryTileIcon size={layout.kpiIconSize} />}
            />
          ) : null}

          {data.pendingCustomersAllowed && !data.metricsAllowed ? (
            <KpiCard
              testID="kpi-custom-pending"
              label={t('roleHomeRegKpiPending')}
              value={formatIndianInteger(data.pendingCustomers?.count ?? 0)}
              tone="amber"
              layout={layout.kpiLayout}
              loading={data.isLoadingPendingCustomers}
              icon={<FarmersGroupKpiIcon size={layout.kpiIconSize} />}
            />
          ) : null}

          {(data.activeSessionAllowed || data.sessionsAllowed) && !data.metricsAllowed ? (
            <KpiCard
              testID="kpi-custom-shift"
              label={t('roleHomeSupervisorKpiShiftStatus')}
              value={
                data.activeSession?.isCollectionOpen ||
                data.sessions.some((s) => s.status === 'OPEN')
                  ? t('roleHomeSupervisorStatusOpen')
                  : t('roleHomeSupervisorStatusClosed')
              }
              tone="forest"
              layout={layout.kpiLayout}
              loading={data.isLoadingActiveSession || data.isLoadingSessions}
              icon={<ReportsTileIcon size={layout.kpiIconSize} />}
            />
          ) : null}
        </View>
      ) : null}

      {data.metricsAllowed && !data.isMetricsError && data.metrics && !data.metrics.isQuantityAggregateSafe ? (
        <StaffMixedUnitsNoticeBanner t={t} />
      ) : null}

      <SectionHeading title={t('dashboardModulesTitle')} />
      <StaffQuickModuleGrid
        testID="custom-module-grid"
        tiles={visibleTiles}
        tileGap={layout.tileGap}
        tileWidthPx={layout.tileWidthPx}
        tileIconSize={layout.tileIconSize}
        onTilePress={(tile) => navigateGuarded(tile.route)}
        t={t}
      />

      <StaffSecurityConnectivityStrip
        title={t('dashboardSafeSecureTitle')}
        subtitle={connectivitySubtitle}
        checking={connectivityStatus === 'CHECKING' || data.isAnyFetching}
        onSecurityPress={() => navigateGuarded('/(staff)/security')}
        onRefreshStatus={onRefreshStatus}
        t={t}
      />
    </View>
  );
};

export const RoleHomeScreenRouter: React.FC<RoleHomeProps> = (props) => {
  switch (props.variant) {
    case 'MANAGER':
      return <ManagerHomeView {...props} />;
    case 'SUPERVISOR':
      return <SupervisorHomeView {...props} />;
    case 'ACCOUNTANT':
      return <AccountantHomeView {...props} />;
    case 'OPERATOR':
      return <OperatorHomeView {...props} />;
    case 'INVENTORY':
      return <InventoryHomeView {...props} />;
    case 'REGISTRATION':
      return <RegistrationHomeView {...props} />;
    case 'CUSTOM':
    default:
      return <CustomRoleHomeView {...props} />;
  }
};

const styles = StyleSheet.create({
  root: {
    gap: 14,
  },
  kpiRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  sectionHeading: {
    ...DFARM_TYPOGRAPHY.h3,
    color: DFARM_COLORS.forest,
    fontWeight: '800',
    paddingHorizontal: 2,
  },
  summaryCard: {
    gap: 8,
    backgroundColor: DFARM_COLORS.paper,
    borderRadius: DFARM_RADIUS.lg,
    borderWidth: 1,
    borderColor: '#DCE5D7',
    ...DFARM_SHADOWS.subtleTile,
  },
  operatorCard: {
    gap: 10,
    backgroundColor: DFARM_COLORS.paper,
    borderRadius: DFARM_RADIUS.lg,
    borderWidth: 1,
    borderColor: '#CBE0C4',
    ...DFARM_SHADOWS.subtleTile,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardHeaderTitle: {
    ...DFARM_TYPOGRAPHY.h3,
    fontSize: 14,
    color: DFARM_COLORS.forest,
    fontWeight: '800',
    flex: 1,
    minWidth: 0,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: DFARM_COLORS.rowDivider,
  },
  summaryLabel: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontSize: 13,
    color: DFARM_COLORS.muted,
    flex: 1,
    minWidth: 0,
  },
  summaryRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  summaryValue: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontSize: 13,
    fontWeight: '700',
    color: DFARM_COLORS.ink,
  },
  advisoryNote: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.muted,
    lineHeight: 17,
  },
  operatorWindowText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.evergreen,
    fontWeight: '700',
  },
  inlineRetryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  scopeNoticeBanner: {
    backgroundColor: '#FAF4E4',
    borderWidth: 1,
    borderColor: '#E5D3A7',
    borderRadius: DFARM_RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 3,
  },
  scopeNoticeTitle: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontSize: 13,
    fontWeight: '800',
    color: DFARM_COLORS.brassInk,
  },
  scopeNoticeDesc: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.brassInk,
    lineHeight: 17,
  },
});
