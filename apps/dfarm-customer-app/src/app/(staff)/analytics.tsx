import React, { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import {
  ClayBadge,
  ClayButton,
  ClayCard,
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
  KpiCard,
} from '../../design-system';
import {
  AnalyticsBarIcon,
  MilkCanKpiIcon,
  ReportsTileIcon,
  RupeeKpiIcon,
  SecurityShieldSolidIcon,
} from '../../assets/vectors/DashboardIcons';
import {
  OfflineSensitiveNoticeBanner,
  useBusinessOnlineStatus,
} from '../../components/BusinessOperationFeedback';
import { StaffAccessDeniedView } from '../../components/StaffShellViews';
import {
  ModuleErrorCard,
  ModuleLoadingCard,
  ModuleReadOnlyFooter,
  ModuleScopeRestrictedCard,
} from '../../components/StaffModuleShells';
import {
  CollectionTrendsBarChart,
  ProfitLossBarChart,
  QualityReadingsLineChart,
  type CollectionTrendPoint,
  type QualityReadingPoint,
} from '../../components/analytics/AnalyticsCharts';
import { useAuth } from '../../features/auth/useAuth';
import {
  ANALYTICS_TAB_PERMISSIONS,
  canAccessStaffTab,
  hasEffectivePermission,
} from '../../features/auth/unified/permissions';
import { canAccessRouteGroup, evaluateRouteAccess } from '../../features/auth/unified/routeGuard';
import { useStaffModuleData } from '../../features/dashboard/useStaffModuleData';
import {
  formatIndianInteger,
  formatInrCurrency,
  formatMilkQuantity,
} from '../../features/dashboard/useStaffDashboard';
import { useCustomerTranslation, type TranslationKey } from '../../features/i18n/useCustomerLanguage';
import { apiClient } from '../../services/api-client';
import { dairyBusinessService } from '../../services/dairy-business.service';
import { extractApiErrorMessage } from '../../utils/apiError';
import {
  ReportsHubView,
  normalizeReportPreviewPayload,
} from '../../components/modules/ReportsHubView';

type AnalyticsPageTab = 'ANALYSIS' | 'REPORTS';

const RESTRICTED_REPORT_TITLE_KEY: Record<
  'milk-sales' | 'farmer-outstanding' | 'staff-activity' | 'device-health',
  TranslationKey
> = {
  'milk-sales': 'modReportsMilkSalesTitle',
  'farmer-outstanding': 'modReportsFarmerOutstandingTitle',
  'staff-activity': 'modReportsStaffActivityTitle',
  'device-health': 'modReportsDeviceHealthTitle',
};

function formatLocalIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function StaffAnalyticsScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { session } = useAuth();
  const { t } = useCustomerTranslation();
  const { isOffline } = useBusinessOnlineStatus();

  const [activeTab, setActiveTab] = useState<AnalyticsPageTab>('ANALYSIS');
  const [trendDays, setTrendDays] = useState<7 | 14 | 30>(14);
  const [loadedReports, setLoadedReports] = useState<
    Record<string, { summary: string; error?: string }>
  >({});
  const [loadingReportId, setLoadingReportId] = useState<string | null>(null);

  const {
    gates,
    collectionsReportQuery,
    profitLossQuery,
  } = useStaffModuleData('reports');

  const permissions = session?.permissions;
  const isOrgWide = gates.dataScope.isOrganizationWide;
  const canQueryQuality = hasEffectivePermission(permissions, [
    'collections:view_all',
    'collections:view_session',
    'hardware:kiosk_read',
  ]);

  const dateRange = useMemo(() => {
    const end = new Date();
    const start = new Date(end);
    start.setDate(start.getDate() - (trendDays - 1));
    return {
      fromDate: formatLocalIsoDate(start),
      toDate: formatLocalIsoDate(end),
    };
  }, [trendDays]);

  const collectionTrendsQuery = useQuery<CollectionTrendPoint[]>({
    queryKey: ['staff-analytics-trends', session?.dairyId, trendDays, dateRange.fromDate, dateRange.toDate],
    enabled: Boolean(
      session?.token &&
        !isOffline &&
        activeTab === 'ANALYSIS' &&
        isOrgWide &&
        gates.canQueryCollectionsReport
    ),
    staleTime: 30_000,
    queryFn: async () => {
      const res = await apiClient.get<any>('/reports/collection-trends', {
        params: {
          days: trendDays,
          fromDate: dateRange.fromDate,
          toDate: dateRange.toDate,
        },
      });
      const rows = Array.isArray(res.data?.data) ? res.data.data : [];
      return rows.map((r: any) => ({
        date: String(r.date || ''),
        cowLiters: Number(r.cowLiters || 0),
        buffaloLiters: Number(r.buffaloLiters || 0),
        totalLiters: Number(r.totalLiters || 0),
        cowKg: Number(r.cowKg || 0),
        buffaloKg: Number(r.buffaloKg || 0),
        totalKg: Number(r.totalKg || 0),
        unknownUnitCount: Number(r.unknownUnitCount || 0),
        totalAmount: Number(r.totalAmount || 0),
        collectionCount: Number(r.collectionCount || 0),
      }));
    },
  });

  const qualityReadingsQuery = useQuery<QualityReadingPoint[]>({
    queryKey: ['staff-analytics-quality', session?.dairyId],
    enabled: Boolean(
      session?.token &&
        !isOffline &&
        activeTab === 'ANALYSIS' &&
        isOrgWide &&
        canQueryQuality
    ),
    staleTime: 30_000,
    queryFn: async () => {
      const res = await apiClient.get<any>('/collections/quality/readings');
      const rows = Array.isArray(res.data?.data) ? res.data.data : [];
      return rows.map((r: any, idx: number) => ({
        id: String(r.id || `q-${idx}`),
        timestamp: String(r.timestamp || new Date().toISOString()),
        customerCode: r.customerId ? String(r.customerId) : null,
        customerName: r.customerName ? String(r.customerName) : null,
        shift: r.shift ? String(r.shift) : null,
        milkCategory: String(r.milkCategory || r.category || 'COW').toUpperCase(),
        fatPercentage: Number(r.fatPercentage ?? r.fat ?? 0),
        snfPercentage:
          r.snfPercentage != null
            ? Number(r.snfPercentage)
            : r.snf != null
            ? Number(r.snf)
            : null,
        clrDensity: r.clrDensity != null ? Number(r.clrDensity) : null,
        weightLiters: r.weightLiters != null ? Number(r.weightLiters) : null,
      }));
    },
  });

  const participationQuery = useQuery<any>({
    queryKey: ['staff-analytics-participation', session?.dairyId, dateRange.toDate],
    enabled: Boolean(
      session?.token &&
        !isOffline &&
        activeTab === 'ANALYSIS' &&
        isOrgWide &&
        gates.canQueryCollectionsReport
    ),
    staleTime: 30_000,
    queryFn: async () => {
      const res = await apiClient.get<any>('/reports/participation', {
        params: {
          businessDate: dateRange.toDate,
          includeCustomers: 'false',
        },
      });
      return res.data?.data ?? res.data ?? null;
    },
  });

  const handleLoadReport = async (
    reportId: 'milk-sales' | 'farmer-outstanding' | 'staff-activity' | 'device-health'
  ) => {
    setLoadingReportId(reportId);
    try {
      const centerArg = isOrgWide ? null : gates.dataScope.verifiedCenterId;
      const data = await dairyBusinessService.getScopedReport(reportId, centerArg);
      const parsed = normalizeReportPreviewPayload(data);
      const summaryParts =
        parsed.kpis.length > 0
          ? parsed.kpis.map((k) => `${k.label}: ${k.value}`)
          : [`Rows: ${parsed.rowCount}`];
      setLoadedReports((prev) => ({
        ...prev,
        [reportId]: { summary: summaryParts.join(' · ') },
      }));
    } catch (err: any) {
      setLoadedReports((prev) => ({
        ...prev,
        [reportId]: {
          summary: '',
          error: err?.response?.data?.message || err?.message || t('modShellErrorTitle'),
        },
      }));
    } finally {
      setLoadingReportId(null);
    }
  };

  const isAuthorized =
    canAccessRouteGroup(session, '(staff)') &&
    canAccessStaffTab(permissions, 'analytics') &&
    gates.dataScope.isValid;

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

  const isWide = width >= 620;
  const maxContainerWidth = 960;
  const chartWidth = Math.min(maxContainerWidth - 80, Math.max(240, width - (isWide ? 140 : 96)));

  const navigateGuarded = (route: string) => {
    const decision = evaluateRouteAccess(session, route);
    if (decision.allowed) {
      router.push(route as any);
    }
  };

  const pnl = profitLossQuery.data;
  const collReport = collectionsReportQuery.data;
  const participation = participationQuery.data;

  const collQtyLabel = !collReport
    ? '—'
    : !collReport.isQuantityAggregateSafe || collReport.totalQuantity === null
    ? t('dashboardKpiMixedUnitsValue')
    : `${formatMilkQuantity(collReport.totalQuantity)} ${
        collReport.quantityUnitSuffix || ''
      }`.trim();

  const trendsData = collectionTrendsQuery.data || [];
  const qualityData = qualityReadingsQuery.data || [];

  const handleRefreshAnalysis = () => {
    void collectionsReportQuery.refetch();
    void profitLossQuery.refetch();
    void collectionTrendsQuery.refetch();
    void qualityReadingsQuery.refetch();
    void participationQuery.refetch();
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <ScrollView
        contentContainerStyle={[styles.content, isWide && styles.contentWide]}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.containerInner, { maxWidth: maxContainerWidth }]}>
          <View style={styles.breadcrumbBar}>
            <Pressable
              onPress={() => navigateGuarded('/(staff)')}
              accessibilityRole="button"
              accessibilityLabel={t('shellBackHomeBtn')}
              style={styles.backPill}
            >
              <Text style={styles.backPillText}>← {t('shellBackHomeBtn')}</Text>
            </Pressable>
            <ClayBadge
              label={
                isOrgWide
                  ? t('modShellScopeOrgWide')
                  : t('modShellScopeCenterBound')
              }
              variant={isOrgWide ? 'forest' : 'sage'}
            />
          </View>

          <ClayCard variant="raised" decorativeCorner style={styles.bannerCard}>
            <View style={styles.rowBetween}>
              <View style={styles.bannerTitleRow}>
                <View style={styles.iconBox}>
                  <ReportsTileIcon size={28} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.title}>{t('analyticsTitle')}</Text>
                  <Text style={styles.subtitle}>{t('modReportsHubSubtitle')}</Text>
                </View>
              </View>
              <ClayBadge label={t('modShellReadOnlyBadge')} variant="brass" />
            </View>
          </ClayCard>

          {/* Two Top Tabs: Analysis & Reports */}
          <View style={styles.tabBar} accessibilityRole="tablist">
            {(
              [
                { id: 'ANALYSIS', label: 'Analysis' },
                { id: 'REPORTS', label: 'Reports' },
              ] as Array<{ id: AnalyticsPageTab; label: string }>
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <Pressable
                  key={tab.id}
                  onPress={() => setActiveTab(tab.id)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  style={[styles.tabBtn, active && styles.tabBtnActive]}
                >
                  {tab.id === 'ANALYSIS' ? (
                    <AnalyticsBarIcon
                      size={16}
                      color={active ? '#FFFFFF' : DFARM_COLORS.forest}
                    />
                  ) : (
                    <ReportsTileIcon size={16} />
                  )}
                  <Text style={[styles.tabBtnText, active && styles.tabBtnTextActive]}>
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {activeTab === 'ANALYSIS' ? (
            !isOrgWide ? (
              <ModuleScopeRestrictedCard
                title={t('modShellScopeRestrictedTitle')}
                description={t('modShellScopeRestrictedDesc')}
                badgeText={t('roleHomeCenterScopeRestricted')}
              />
            ) : (
              <>
                {/* Analysis Filter Bar */}
                <View style={styles.filterBar}>
                  <View style={styles.chipRow}>
                    {([7, 14, 30] as const).map((days) => {
                      const active = trendDays === days;
                      return (
                        <Pressable
                          key={days}
                          onPress={() => setTrendDays(days)}
                          style={[styles.rangePill, active && styles.rangePillActive]}
                        >
                          <Text style={[styles.rangePillText, active && styles.rangePillTextActive]}>
                            Last {days} Days
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <ClayButton
                    title="Refresh"
                    size="sm"
                    variant="outline"
                    disabled={isOffline}
                    onPress={handleRefreshAnalysis}
                  />
                </View>

                {/* 1. Collection Summary KPIs */}
                <ClayCard variant="raised" style={styles.card}>
                  <View style={styles.rowBetween}>
                    <View style={styles.sectionHeader}>
                      <AnalyticsBarIcon size={18} color={DFARM_COLORS.forest} />
                      <Text style={styles.sectionTitle}>{t('modReportsCollectionSummary')}</Text>
                    </View>
                    <ClayBadge label={t('modShellScopeOrgWide')} variant="forest" />
                  </View>
                  {!gates.canQueryCollectionsReport ? (
                    <Text style={styles.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
                  ) : collectionsReportQuery.isLoading ? (
                    <ModuleLoadingCard label={t('modShellLoadingData')} />
                  ) : collectionsReportQuery.isError ? (
                    <ModuleErrorCard
                      title={t('modShellErrorTitle')}
                      detail={extractApiErrorMessage(collectionsReportQuery.error, '') || null}
                      retryLabel={t('modShellRetryBtn')}
                      onRetry={() => collectionsReportQuery.refetch()}
                    />
                  ) : (
                    <>
                      <View style={[styles.kpiRow, isWide && styles.kpiRowWide]}>
                        <View style={styles.kpiFlex}>
                          <KpiCard
                            label={t('dashboardKpiMilkLabel')}
                            value={collQtyLabel}
                            subtitle={`${formatIndianInteger(collReport?.entryCount ?? 0)} ${t(
                              'dashboardKpiEntriesSuffix'
                            )}`}
                            tone="blue"
                            layout={isWide ? 'row' : 'compact'}
                            icon={<MilkCanKpiIcon size={22} />}
                          />
                        </View>
                        <View style={styles.kpiFlex}>
                          <KpiCard
                            label={t('dashboardKpiValueLabel')}
                            value={formatInrCurrency(collReport?.totalAmount ?? 0)}
                            tone="green"
                            layout={isWide ? 'row' : 'compact'}
                            icon={<RupeeKpiIcon size={22} />}
                          />
                        </View>
                      </View>
                      {collReport &&
                      (collReport.totalKg ?? 0) > 0 &&
                      (collReport.totalLiters ?? 0) > 0 ? (
                        <View style={styles.unitSplitRow}>
                          <View style={styles.unitSplitChip}>
                            <Text style={styles.unitSplitLabel}>Total Liters</Text>
                            <Text style={styles.unitSplitValue}>
                              {formatMilkQuantity(collReport.totalLiters ?? 0)} L
                            </Text>
                          </View>
                          <View style={styles.unitSplitChip}>
                            <Text style={styles.unitSplitLabel}>Total KG</Text>
                            <Text style={styles.unitSplitValue}>
                              {formatMilkQuantity(collReport.totalKg ?? 0)} kg
                            </Text>
                          </View>
                        </View>
                      ) : null}
                    </>
                  )}
                </ClayCard>

                {/* 2. Date-Wise Milk Collection Trends Graph (matches Dairy Admin Web App) */}
                <ClayCard variant="raised" style={styles.card}>
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.sectionTitle}>Date-Wise Milk Collection Trends</Text>
                      <Text style={styles.mutedBody}>
                        Cow vs Buffalo intake ({dateRange.fromDate} – {dateRange.toDate})
                      </Text>
                    </View>
                    <ClayBadge label={`Last ${trendDays}D`} variant="sage" />
                  </View>
                  {!gates.canQueryCollectionsReport ? (
                    <Text style={styles.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
                  ) : collectionTrendsQuery.isLoading ? (
                    <ModuleLoadingCard label={t('modShellLoadingData')} />
                  ) : collectionTrendsQuery.isError ? (
                    <ModuleErrorCard
                      title={t('modShellErrorTitle')}
                      detail={extractApiErrorMessage(collectionTrendsQuery.error, '') || null}
                      retryLabel={t('modShellRetryBtn')}
                      onRetry={() => collectionTrendsQuery.refetch()}
                    />
                  ) : (
                    <CollectionTrendsBarChart data={trendsData} width={chartWidth} height={190} />
                  )}
                </ClayCard>

                {/* 3. Milk Quality Analytics Graph (matches Dairy Admin Web App) */}
                <ClayCard variant="raised" style={styles.card}>
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.sectionTitle}>Milk Quality Analytics</Text>
                      <Text style={styles.mutedBody}>
                        FAT % &amp; SNF % trend readings from recent collections
                      </Text>
                    </View>
                    <ClayBadge label={`${qualityData.length} readings`} variant="sage" />
                  </View>
                  {!canQueryQuality ? (
                    <Text style={styles.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
                  ) : qualityReadingsQuery.isLoading ? (
                    <ModuleLoadingCard label={t('modShellLoadingData')} />
                  ) : qualityReadingsQuery.isError ? (
                    <ModuleErrorCard
                      title={t('modShellErrorTitle')}
                      detail={extractApiErrorMessage(qualityReadingsQuery.error, '') || null}
                      retryLabel={t('modShellRetryBtn')}
                      onRetry={() => qualityReadingsQuery.refetch()}
                    />
                  ) : (
                    <QualityReadingsLineChart
                      readings={qualityData}
                      width={chartWidth}
                      height={190}
                    />
                  )}
                </ClayCard>

                {/* 4. Customer Delivery Participation (matches Dairy Admin Web App) */}
                <ClayCard variant="raised" style={styles.card}>
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.sectionTitle}>Customer Delivery Participation</Text>
                      <Text style={styles.mutedBody}>
                        Today ({dateRange.toDate}) active farmer delivery breakdown
                      </Text>
                    </View>
                  </View>
                  {!gates.canQueryCollectionsReport ? (
                    <Text style={styles.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
                  ) : participationQuery.isLoading ? (
                    <ModuleLoadingCard label={t('modShellLoadingData')} />
                  ) : participationQuery.isError ? (
                    <ModuleErrorCard
                      title={t('modShellErrorTitle')}
                      detail={extractApiErrorMessage(participationQuery.error, '') || null}
                      retryLabel={t('modShellRetryBtn')}
                      onRetry={() => participationQuery.refetch()}
                    />
                  ) : !participation ? (
                    <Text style={styles.mutedBody}>No participation data available.</Text>
                  ) : (
                    <View style={styles.partGrid}>
                      <View style={styles.partChip}>
                        <Text style={styles.partLabel}>Approved Active</Text>
                        <Text style={styles.partValue}>
                          {formatIndianInteger(participation.totalApprovedCustomers ?? 0)}
                        </Text>
                      </View>
                      <View style={[styles.partChip, styles.partChipGreen]}>
                        <Text style={[styles.partLabel, { color: '#047857' }]}>Delivered</Text>
                        <Text style={[styles.partValue, { color: '#065F46' }]}>
                          {formatIndianInteger(participation.deliveredCount ?? 0)}
                        </Text>
                      </View>
                      <View style={[styles.partChip, styles.partChipAmber]}>
                        <Text style={[styles.partLabel, { color: '#92400E' }]}>Pending</Text>
                        <Text style={[styles.partValue, { color: '#78350F' }]}>
                          {formatIndianInteger(participation.notDeliveredCount ?? 0)}
                        </Text>
                      </View>
                      <View style={styles.partChip}>
                        <Text style={styles.partLabel}>Cow Farmers</Text>
                        <Text style={styles.partValue}>
                          {formatIndianInteger(participation.cowDeliveringCustomers ?? 0)}
                        </Text>
                      </View>
                      <View style={styles.partChip}>
                        <Text style={styles.partLabel}>Buffalo Farmers</Text>
                        <Text style={styles.partValue}>
                          {formatIndianInteger(participation.buffaloDeliveringCustomers ?? 0)}
                        </Text>
                      </View>
                    </View>
                  )}
                </ClayCard>

                {/* 5. Profit & Loss Summary + Visual Bar Comparison */}
                <ClayCard variant="raised" style={styles.card}>
                  <Text style={styles.sectionTitle}>{t('modReportsPnlSummary')}</Text>
                  {!gates.canQueryProfitLossReport ? (
                    <Text style={styles.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
                  ) : profitLossQuery.isLoading ? (
                    <ModuleLoadingCard label={t('modShellLoadingData')} />
                  ) : profitLossQuery.isError ? (
                    <ModuleErrorCard
                      title={t('modShellErrorTitle')}
                      detail={extractApiErrorMessage(profitLossQuery.error, '') || null}
                      retryLabel={t('modShellRetryBtn')}
                      onRetry={() => profitLossQuery.refetch()}
                    />
                  ) : (
                    <>
                      <View style={[styles.kpiRow, isWide && styles.kpiRowWide]}>
                        <View style={styles.kpiFlex}>
                          <KpiCard
                            label={t('modReportsIncomeLabel')}
                            value={formatInrCurrency(pnl?.totalIncome ?? 0)}
                            subtitle={`${t('modReportsExpenseLabel')}: ${formatInrCurrency(
                              pnl?.totalExpenses ?? 0
                            )}`}
                            tone="forest"
                            layout={isWide ? 'row' : 'compact'}
                            icon={<RupeeKpiIcon size={22} />}
                          />
                        </View>
                        <View style={styles.kpiFlex}>
                          <KpiCard
                            label={t('modReportsSurplusLabel')}
                            value={formatInrCurrency(pnl?.netSurplus ?? 0)}
                            tone="brass"
                            layout={isWide ? 'row' : 'compact'}
                            icon={<RupeeKpiIcon size={22} />}
                          />
                        </View>
                      </View>
                      <ProfitLossBarChart
                        income={pnl?.totalIncome ?? 0}
                        expenses={pnl?.totalExpenses ?? 0}
                        surplus={pnl?.netSurplus ?? 0}
                      />
                    </>
                  )}
                </ClayCard>
              </>
            )
          ) : (
            <>
              {/* REPORTS TAB: Full Reports Hub + Organization-Wide Restricted Reports */}
              <ReportsHubView session={session} gates={gates} />

              <ClayCard variant="inset" style={styles.card}>
                <View style={styles.rowBetween}>
                  <View style={styles.sectionHeader}>
                    <SecurityShieldSolidIcon size={18} color={DFARM_COLORS.brassInk} />
                    <Text style={styles.sectionTitle}>{t('modReportsRestrictedSectionTitle')}</Text>
                  </View>
                  <ClayBadge
                    label={
                      isOrgWide
                        ? t('modShellScopeOrgWide')
                        : t('roleHomeCenterScopeRestricted')
                    }
                    variant={isOrgWide ? 'forest' : 'brass'}
                  />
                </View>
                <Text style={styles.mutedBody}>{t('modReportsRestrictedSectionNote')}</Text>

                <View style={styles.grantList}>
                  {gates.restrictedReports.map((item) => {
                    const labelKey = RESTRICTED_REPORT_TITLE_KEY[item.id];
                    const isCenterBlocked = item.blockedByCenterScope;
                    const canTriggerOnDemand =
                      !isOffline &&
                      gates.dataScope.isValid &&
                      item.permitted &&
                      (isOrgWide || Boolean(gates.dataScope.verifiedCenterId));
                    const reportState = loadedReports[item.id];
                    return (
                      <View key={item.id} style={styles.grantRow}>
                        <View style={{ flex: 1, gap: 4 }}>
                          <Text style={styles.grantLabel}>{t(labelKey)}</Text>
                          <Text style={styles.endpointMeta}>{item.endpoint}</Text>
                          {reportState?.summary ? (
                            <Text style={styles.endpointMeta}>{reportState.summary}</Text>
                          ) : null}
                          {reportState?.error ? (
                            <Text style={styles.endpointMeta}>{reportState.error}</Text>
                          ) : null}
                          {canTriggerOnDemand ? (
                            <View style={{ alignSelf: 'flex-start', marginTop: 2 }}>
                              <ClayButton
                                title={
                                  loadingReportId === item.id
                                    ? t('opsProcessingLabel')
                                    : t('opsRepLoadBtn')
                                }
                                onPress={() => handleLoadReport(item.id)}
                                variant="outline"
                                size="sm"
                                disabled={loadingReportId === item.id}
                              />
                            </View>
                          ) : null}
                        </View>
                        <ClayBadge
                          label={
                            isCenterBlocked || !item.permitted
                              ? t('modReportsStatusRestrictedCenter')
                              : t('modReportsStatusOrgAvailable')
                          }
                          variant={isCenterBlocked || !item.permitted ? 'warning' : 'forest'}
                        />
                      </View>
                    );
                  })}
                </View>
              </ClayCard>
            </>
          )}

          <OfflineSensitiveNoticeBanner />
          <ModuleReadOnlyFooter note={t('modShellOnlineMemoryNote')} />
        </View>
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
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 32,
  },
  contentWide: {
    paddingHorizontal: 24,
  },
  containerInner: {
    width: '100%',
    alignSelf: 'center',
    gap: 12,
  },
  breadcrumbBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  backPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    minHeight: 36,
    borderRadius: DFARM_RADIUS.pill,
    backgroundColor: DFARM_COLORS.paper,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    justifyContent: 'center',
  },
  backPillText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: DFARM_COLORS.forest,
  },
  bannerCard: {
    padding: 14,
    gap: 8,
    backgroundColor: DFARM_COLORS.paper,
  },
  bannerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
    paddingRight: 8,
  },
  iconBox: {
    width: 48,
    height: 48,
    borderRadius: DFARM_RADIUS.md,
    backgroundColor: DFARM_COLORS.sageSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBar: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: DFARM_COLORS.paperMuted,
    padding: 4,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
    borderRadius: DFARM_RADIUS.pill,
  },
  tabBtnActive: {
    backgroundColor: DFARM_COLORS.forest,
  },
  tabBtnText: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '800',
    color: DFARM_COLORS.forest,
  },
  tabBtnTextActive: {
    color: '#FFFFFF',
  },
  filterBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  rangePill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    backgroundColor: DFARM_COLORS.paper,
  },
  rangePillActive: {
    backgroundColor: DFARM_COLORS.forest,
    borderColor: DFARM_COLORS.forest,
  },
  rangePillText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: DFARM_COLORS.ink,
  },
  rangePillTextActive: {
    color: '#FFFFFF',
  },
  card: {
    padding: 14,
    gap: 10,
    backgroundColor: DFARM_COLORS.paper,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    ...DFARM_TYPOGRAPHY.h3,
    fontWeight: '800',
    color: DFARM_COLORS.ink,
  },
  subtitle: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.muted,
    lineHeight: 17,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  sectionTitle: {
    ...DFARM_TYPOGRAPHY.h3,
    fontSize: 15,
    fontWeight: '800',
    color: DFARM_COLORS.ink,
  },
  mutedBody: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.muted,
    lineHeight: 18,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 10,
  },
  kpiRowWide: {
    gap: 12,
  },
  kpiFlex: {
    flex: 1,
  },
  unitSplitRow: {
    flexDirection: 'row',
    gap: 8,
  },
  unitSplitChip: {
    flex: 1,
    backgroundColor: DFARM_COLORS.paperMuted,
    borderRadius: DFARM_RADIUS.sm,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    padding: 8,
  },
  unitSplitLabel: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontSize: 11,
    color: DFARM_COLORS.muted,
    fontWeight: '600',
  },
  unitSplitValue: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '800',
    color: DFARM_COLORS.ink,
  },
  partGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  partChip: {
    minWidth: 100,
    flexGrow: 1,
    backgroundColor: DFARM_COLORS.paperMuted,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    borderRadius: DFARM_RADIUS.sm,
    padding: 10,
    gap: 2,
  },
  partChipGreen: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
  },
  partChipAmber: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  partLabel: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontSize: 11,
    color: DFARM_COLORS.muted,
    fontWeight: '700',
  },
  partValue: {
    ...DFARM_TYPOGRAPHY.h3,
    fontWeight: '800',
    color: DFARM_COLORS.ink,
  },
  grantList: {
    gap: 8,
    marginTop: 2,
  },
  grantRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: DFARM_COLORS.rowDivider,
  },
  grantLabel: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.ink,
    fontWeight: '700',
  },
  endpointMeta: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.muted,
  },
});
