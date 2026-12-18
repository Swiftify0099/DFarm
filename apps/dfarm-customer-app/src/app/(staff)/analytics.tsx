import React, { useState } from 'react';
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
import { ConnectedStaffShellHeader } from '../../components/UnifiedStaffShellHeader';
import { StaffAccessDeniedView } from '../../components/StaffShellViews';
import {
  ModuleErrorCard,
  ModuleLoadingCard,
  ModuleReadOnlyFooter,
  ModuleScopeRestrictedCard,
} from '../../components/StaffModuleShells';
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
import { dairyBusinessService } from '../../services/dairy-business.service';
import {
  downloadAuthenticatedReportFile,
  type ExportFileFormat,
} from '../../services/report-export.service';

const RESTRICTED_REPORT_TITLE_KEY: Record<
  'milk-sales' | 'farmer-outstanding' | 'staff-activity' | 'device-health',
  TranslationKey
> = {
  'milk-sales': 'modReportsMilkSalesTitle',
  'farmer-outstanding': 'modReportsFarmerOutstandingTitle',
  'staff-activity': 'modReportsStaffActivityTitle',
  'device-health': 'modReportsDeviceHealthTitle',
};

const PHASE8_STAFF_REPORT_EXPORTS: ReadonlyArray<{
  id: string;
  endpoint: string;
  filenameBase: string;
  titleKey: TranslationKey;
  permissions: readonly string[];
  params?: Record<string, string>;
}> = [
  {
    id: 'shift-summary',
    endpoint: '/reports/shift-summary',
    filenameBase: 'dfarm-shift-summary',
    titleKey: 'repShiftSummaryName',
    permissions: ['reports:dairy_read', 'collections:view_all', 'collections:view_session', 'billing:read'],
  },
  {
    id: 'period-collection',
    endpoint: '/reports/period-collection',
    filenameBase: 'dfarm-monthly-collection',
    titleKey: 'repPeriodSummaryName',
    permissions: ['reports:dairy_read', 'collections:view_all', 'collections:view_session', 'billing:read'],
    params: { granularity: 'monthly' },
  },
  {
    id: 'center-performance',
    endpoint: '/reports/center-performance',
    filenameBase: 'dfarm-center-performance',
    titleKey: 'repCenterPerfName',
    permissions: ['reports:dairy_read', 'collections:view_all', 'dairy:read_staff'],
  },
  {
    id: 'farmer-collection',
    endpoint: '/reports/farmer-collection',
    filenameBase: 'dfarm-farmer-collection',
    titleKey: 'repFarmerCollName',
    permissions: ['reports:dairy_read', 'collections:view_all', 'collections:view_session', 'billing:read'],
  },
  {
    id: 'rate-charts',
    endpoint: '/reports/rate-charts',
    filenameBase: 'dfarm-rate-charts',
    titleKey: 'repRateChartsName',
    permissions: [
      'reports:dairy_read',
      'rate_charts:read',
      'VIEW_RATE_CHARTS',
      'rates:view',
      'collections:view_session',
      'collections:view_all',
    ],
  },
  {
    id: 'pending-approvals',
    endpoint: '/reports/pending-approvals',
    filenameBase: 'dfarm-pending-approvals',
    titleKey: 'repPendingApprName',
    permissions: [
      'reports:dairy_read',
      'customers:approve',
      'customers:register',
      'advances:approve',
      'collections:view_all',
    ],
  },
  {
    id: 'registration-directory',
    endpoint: '/reports/registration-directory',
    filenameBase: 'dfarm-farmer-directory',
    titleKey: 'repRegDirName',
    permissions: ['reports:dairy_read', 'customers:read', 'customers:register', 'customers:approve'],
  },
];

export default function StaffAnalyticsScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { session } = useAuth();
  const { locale, t } = useCustomerTranslation();
  const { isOffline } = useBusinessOnlineStatus();
  const [loadedReports, setLoadedReports] = useState<
    Record<string, { summary: string; error?: string }>
  >({});
  const [loadingReportId, setLoadingReportId] = useState<string | null>(null);
  const [exportBusyKey, setExportBusyKey] = useState<string | null>(null);
  const [exportStatusMsg, setExportStatusMsg] = useState<string | null>(null);
  const {
    gates,
    collectionsReportQuery,
    profitLossQuery,
  } = useStaffModuleData('reports');

  const handleLoadReport = async (
    reportId: 'milk-sales' | 'farmer-outstanding' | 'staff-activity' | 'device-health'
  ) => {
    setLoadingReportId(reportId);
    try {
      const centerArg = gates.dataScope.isOrganizationWide
        ? null
        : gates.dataScope.verifiedCenterId;
      const data = await dairyBusinessService.getScopedReport(reportId, centerArg);
      const count = Array.isArray(data?.rows)
        ? data.rows.length
        : Array.isArray(data?.items)
        ? data.items.length
        : Array.isArray(data)
        ? data.length
        : Number(data?.count ?? data?.totalCount ?? 0);
      const summaryParts = [`Rows: ${count}`];
      if (data?.totalRevenue != null) {
        summaryParts.push(formatInrCurrency(Number(data.totalRevenue)));
      } else if (data?.totalOutstanding != null) {
        summaryParts.push(formatInrCurrency(Number(data.totalOutstanding)));
      }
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

  const permissions = session?.permissions;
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
  const dairyTitle = session?.dairyName || 'DFarm Cooperative';
  const scopeSubtitle = session?.centerName
    ? `${dairyTitle} · ${session.centerName}`
    : dairyTitle;

  const navigateGuarded = (route: string) => {
    const decision = evaluateRouteAccess(session, route);
    if (decision.allowed) {
      router.push(route as any);
    }
  };

  const pnl = profitLossQuery.data;
  const collReport = collectionsReportQuery.data;

  const collQtyLabel = !collReport
    ? '—'
    : !collReport.isQuantityAggregateSafe || collReport.totalQuantity === null
    ? t('dashboardKpiMixedUnitsValue')
    : `${formatMilkQuantity(collReport.totalQuantity)} ${
        collReport.quantityUnitSuffix || ''
      }`.trim();

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <ConnectedStaffShellHeader title={t('analyticsTitle')} subtitle={scopeSubtitle} />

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
                gates.dataScope.isOrganizationWide
                  ? t('modShellScopeOrgWide')
                  : t('modShellScopeCenterBound')
              }
              variant={gates.dataScope.isOrganizationWide ? 'forest' : 'sage'}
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

          {!gates.dataScope.isOrganizationWide ? (
            <ModuleScopeRestrictedCard
              title={t('modShellScopeRestrictedTitle')}
              description={t('modShellScopeRestrictedDesc')}
              badgeText={t('roleHomeCenterScopeRestricted')}
            />
          ) : (
            <>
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
                    retryLabel={t('modShellRetryBtn')}
                    onRetry={() => collectionsReportQuery.refetch()}
                  />
                ) : (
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
                )}
              </ClayCard>

              <ClayCard variant="raised" style={styles.card}>
                <Text style={styles.sectionTitle}>{t('modReportsPnlSummary')}</Text>
                {!gates.canQueryProfitLossReport ? (
                  <Text style={styles.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
                ) : profitLossQuery.isLoading ? (
                  <ModuleLoadingCard label={t('modShellLoadingData')} />
                ) : profitLossQuery.isError ? (
                  <ModuleErrorCard
                    title={t('modShellErrorTitle')}
                    retryLabel={t('modShellRetryBtn')}
                    onRetry={() => profitLossQuery.refetch()}
                  />
                ) : (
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
                )}
              </ClayCard>
            </>
          )}

          <ClayCard variant="inset" style={styles.card}>
            <View style={styles.rowBetween}>
              <View style={styles.sectionHeader}>
                <SecurityShieldSolidIcon size={18} color={DFARM_COLORS.brassInk} />
                <Text style={styles.sectionTitle}>{t('modReportsRestrictedSectionTitle')}</Text>
              </View>
              <ClayBadge
                label={
                  gates.dataScope.isOrganizationWide
                    ? t('modShellScopeOrgWide')
                    : t('roleHomeCenterScopeRestricted')
                }
                variant={gates.dataScope.isOrganizationWide ? 'forest' : 'brass'}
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
                  (gates.dataScope.isOrganizationWide || Boolean(gates.dataScope.verifiedCenterId));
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
                      variant={
                        isCenterBlocked || !item.permitted ? 'warning' : 'forest'
                      }
                    />
                  </View>
                );
              })}
            </View>
          </ClayCard>

          <ClayCard variant="raised" style={styles.card}>
            <View style={styles.rowBetween}>
              <View style={styles.sectionHeader}>
                <ReportsTileIcon size={18} color={DFARM_COLORS.forest} />
                <Text style={styles.sectionTitle}>{t('repStaffReportsTitle')}</Text>
              </View>
              <ClayBadge
                label={
                  gates.dataScope.isOrganizationWide
                    ? t('modShellScopeOrgWide')
                    : t('roleHomeCenterScopeRestricted')
                }
                variant={gates.dataScope.isOrganizationWide ? 'forest' : 'brass'}
              />
            </View>
            {exportStatusMsg ? <Text style={styles.endpointMeta}>{exportStatusMsg}</Text> : null}
            {!gates.dataScope.isValid ||
            (!gates.dataScope.isOrganizationWide && !gates.dataScope.verifiedCenterId) ? (
              <Text style={styles.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
            ) : PHASE8_STAFF_REPORT_EXPORTS.filter((rep) =>
                hasEffectivePermission(session?.permissions, rep.permissions)
              ).length === 0 ? (
              <Text style={styles.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
            ) : (
              <View style={styles.grantList}>
                {PHASE8_STAFF_REPORT_EXPORTS.filter((rep) =>
                  hasEffectivePermission(session?.permissions, rep.permissions)
                ).map((rep) => {
                  const runExport = async (
                    format: ExportFileFormat,
                    mode: 'download' | 'print' = 'download'
                  ) => {
                    const key = `${rep.id}-${format}-${mode}`;
                    setExportBusyKey(key);
                    setExportStatusMsg(null);
                    try {
                      const res = await downloadAuthenticatedReportFile(rep.endpoint, {
                        format,
                        mode,
                        locale,
                        filenameBase: rep.filenameBase,
                        params: {
                          ...(rep.params || {}),
                          centerId: gates.dataScope.isOrganizationWide
                            ? undefined
                            : gates.dataScope.verifiedCenterId || undefined,
                        },
                      });
                      setExportStatusMsg(res.message);
                    } catch (err: any) {
                      setExportStatusMsg(err?.message || t('modShellErrorTitle'));
                    } finally {
                      setExportBusyKey(null);
                    }
                  };
                  return (
                    <View key={rep.id} style={styles.grantRow}>
                      <View style={{ flex: 1, gap: 6 }}>
                        <Text style={styles.grantLabel}>{t(rep.titleKey)}</Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                          <ClayButton
                            title={t('repExportPdfBtn')}
                            size="sm"
                            variant="primary"
                            disabled={isOffline || exportBusyKey !== null}
                            onPress={() => runExport('pdf', 'download')}
                          />
                          <ClayButton
                            title={t('repExportExcelBtn')}
                            size="sm"
                            variant="outline"
                            disabled={isOffline || exportBusyKey !== null}
                            onPress={() => runExport('xlsx', 'download')}
                          />
                          <ClayButton
                            title={t('repExportCsvBtn')}
                            size="sm"
                            variant="outline"
                            disabled={isOffline || exportBusyKey !== null}
                            onPress={() => runExport('csv', 'download')}
                          />
                          <ClayButton
                            title={t('repPrintBtn')}
                            size="sm"
                            variant="secondary"
                            disabled={isOffline || exportBusyKey !== null}
                            onPress={() => runExport('pdf', 'print')}
                          />
                        </View>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </ClayCard>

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
