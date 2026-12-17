import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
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
} from '../design-system';
import {
  CalendarBadgeIcon,
  ClockOutlineIcon,
  SecurityShieldSolidIcon,
  SyncArrowsIcon,
  TaskDocIcon,
} from '../assets/vectors/DashboardIcons';
import { renderOwnerCommandTileIcon, renderStaffModuleIcon } from './StaffShellViews';
import type {
  OwnerCommandTileKey,
  StaffQuickTileDescriptor,
} from '../features/auth/unified/permissions';
import {
  formatIndianInteger,
  formatInrCurrency,
  formatMilkQuantity,
  type StaffDashboardMetrics,
  type UpcomingActivityItem,
} from '../features/dashboard/useStaffDashboard';
import type { StaffConnectivityState } from '../features/realtime/useStaffConnectivity';
import type { TranslationKey } from '../features/i18n/useCustomerLanguage';

export type TranslateFn = (key: TranslationKey) => string;

export function buildConnectivitySubtitle(
  connectivityStatus: StaffConnectivityState,
  latencyMs: number | null,
  t: TranslateFn,
  extraSuffix?: string
): string {
  const base =
    connectivityStatus === 'ONLINE'
      ? `${t('dashboardSafeSecureSubtitlePrefix')} · ${t('syncStatusOnline')}${
          typeof latencyMs === 'number' ? ` · ${latencyMs}ms` : ''
        }`
      : connectivityStatus === 'OFFLINE'
      ? `${t('dashboardSafeSecureSubtitlePrefix')} · ${t('syncStatusOffline')}`
      : `${t('dashboardSafeSecureSubtitlePrefix')} · ${t('syncStatusChecking')}`;

  return extraSuffix ? `${base} · ${extraSuffix}` : base;
}

export interface DashboardKpiDisplayStrings {
  milkValue: string;
  milkSubtitle?: string;
  collectionValue: string;
  collectionSubtitle?: string;
  farmersValue: string;
  farmersSubtitle?: string;
}

/**
 * Computes fail-closed KPI display strings for authorized dashboard metrics,
 * enforcing the Gate 4.3.1.2 mixed-unit quantity guard consistently across roles.
 */
export function resolveDashboardKpiStrings(params: {
  metricsAllowed: boolean;
  isMetricsError: boolean;
  metrics: StaffDashboardMetrics | null;
  t: TranslateFn;
}): DashboardKpiDisplayStrings {
  const { metricsAllowed, isMetricsError, metrics, t } = params;

  const milkValue = !metricsAllowed
    ? t('dashboardKpiRestricted')
    : isMetricsError
    ? t('dashboardKpiUnavailable')
    : metrics && (!metrics.isQuantityAggregateSafe || metrics.todayTotalQuantity === null)
    ? t('dashboardKpiMixedUnitsValue')
    : metrics && metrics.quantityUnitSuffix && metrics.todayTotalQuantity !== null
    ? `${formatMilkQuantity(metrics.todayTotalQuantity)} ${metrics.quantityUnitSuffix}`
    : formatMilkQuantity(0);

  const milkSubtitle = !metricsAllowed
    ? t('dashboardKpiRestrictedHint')
    : isMetricsError
    ? t('dashboardKpiRetryHint')
    : metrics && (!metrics.isQuantityAggregateSafe || metrics.todayTotalQuantity === null)
    ? t('dashboardKpiMixedUnitsSub')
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
    ? metrics.isQuantityAggregateSafe &&
      metrics.quantityUnitSuffix &&
      metrics.todayCowQuantity !== null &&
      metrics.todayBuffaloQuantity !== null &&
      (metrics.todayCowQuantity > 0 || metrics.todayBuffaloQuantity > 0)
      ? `${t('dashboardKpiCowShort')} ${formatMilkQuantity(metrics.todayCowQuantity)} ${
          metrics.quantityUnitSuffix
        } · ${t('dashboardKpiBuffaloShort')} ${formatMilkQuantity(
          metrics.todayBuffaloQuantity
        )} ${metrics.quantityUnitSuffix}`
      : `${formatIndianInteger(metrics.todayTransactionCount)} ${t('dashboardKpiEntriesSuffix')}`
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

  return {
    milkValue,
    milkSubtitle,
    collectionValue,
    collectionSubtitle,
    farmersValue,
    farmersSubtitle,
  };
}

export function renderQuickTileGraphic(
  tileKey: OwnerCommandTileKey | 'biometrics-rfid',
  size = 28
): React.ReactNode {
  if (tileKey === 'biometrics-rfid') {
    return renderStaffModuleIcon('biometrics-rfid', size);
  }
  return renderOwnerCommandTileIcon(tileKey, size);
}

export const StaffMixedUnitsNoticeBanner: React.FC<{ t: TranslateFn }> = ({ t }) => (
  <View testID="mixed-units-notice-banner" style={styles.mixedUnitsBanner}>
    <Text style={styles.mixedUnitsBannerText}>{t('dashboardMixedUnitsNotice')}</Text>
  </View>
);

export const StaffErrorRetryBanner: React.FC<{
  message: string;
  retryLabel: string;
  onRetry: () => void;
  testID?: string;
}> = ({ message, retryLabel, onRetry, testID = 'dashboard-metrics-error-banner' }) => (
  <View testID={testID} style={styles.errorBanner}>
    <Text style={styles.errorBannerText}>{message}</Text>
    <ClayButton title={retryLabel} variant="outline" size="sm" onPress={onRetry} />
  </View>
);

export interface StaffQuickModuleGridProps {
  tiles: readonly StaffQuickTileDescriptor[];
  tileGap: number;
  tileWidthPx: number;
  tileIconSize: number;
  onTilePress: (tile: StaffQuickTileDescriptor) => void;
  t: TranslateFn;
  testID?: string;
}

export const StaffQuickModuleGrid: React.FC<StaffQuickModuleGridProps> = ({
  tiles,
  tileGap,
  tileWidthPx,
  tileIconSize,
  onTilePress,
  t,
  testID = 'owner-module-grid',
}) => (
  <View testID={testID}>
    {tiles.length === 0 ? (
      <ClayCard variant="inset" style={styles.emptyModulesCard}>
        <Text style={styles.emptyModulesTitle}>{t('shellNoModulesTitle')}</Text>
        <Text style={styles.emptyModulesDesc}>{t('shellNoModulesDesc')}</Text>
      </ClayCard>
    ) : (
      <View style={[styles.tileGrid, { gap: tileGap }]}>
        {tiles.map((tile) => (
          <CommandTile
            key={tile.key}
            testID={`command-tile-${tile.key}`}
            title={t(tile.titleKey)}
            tone={tile.tone}
            icon={renderQuickTileGraphic(tile.key, tileIconSize)}
            onPress={() => onTilePress(tile)}
            style={{ width: tileWidthPx }}
          />
        ))}
      </View>
    )}
  </View>
);

export interface StaffSecurityConnectivityStripProps {
  title: string;
  subtitle: string;
  checking: boolean;
  onSecurityPress: () => void;
  onRefreshStatus: () => void;
  t: TranslateFn;
}

export const StaffSecurityConnectivityStrip: React.FC<StaffSecurityConnectivityStripProps> = ({
  title,
  subtitle,
  checking,
  onSecurityPress,
  onRefreshStatus,
  t,
}) => (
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
      onPress={onSecurityPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      style={({ pressed }) => [styles.secureLeft, pressed && styles.pressed]}
    >
      <View style={styles.shieldWrap}>
        <SecurityShieldSolidIcon size={32} color={DFARM_COLORS.success} />
      </View>
      <View style={styles.secureCopy}>
        <Text style={styles.secureTitle} numberOfLines={2}>
          {title}
        </Text>
        <Text style={styles.secureSubtitle} numberOfLines={2}>
          {subtitle}
        </Text>
      </View>
    </Pressable>

    <Pressable
      testID="refresh-status-button"
      onPress={onRefreshStatus}
      disabled={checking}
      accessibilityRole="button"
      accessibilityLabel={t('dashboardRefreshStatusBtn')}
      style={({ pressed }) => [styles.syncBtn, pressed && styles.pressed]}
    >
      <SyncArrowsIcon size={15} color="#FFFFFF" />
      <Text style={styles.syncBtnText} numberOfLines={2}>
        {checking ? t('dashboardCheckingStatusBtn') : t('dashboardRefreshStatusBtn')}
      </Text>
    </Pressable>
  </View>
);

export interface StaffUpcomingActivitiesCardProps {
  metricsAllowed: boolean;
  sessionsAllowed: boolean;
  isLoadingMetrics: boolean;
  isLoadingSessions: boolean;
  isMetricsError: boolean;
  isSessionsError: boolean;
  upcomingActivities: UpcomingActivityItem[];
  onViewAll: () => void;
  onRetry: () => void;
  onActivityPress: (route: string) => void;
  t: TranslateFn;
}

export const StaffUpcomingActivitiesCard: React.FC<StaffUpcomingActivitiesCardProps> = ({
  metricsAllowed,
  sessionsAllowed,
  isLoadingMetrics,
  isLoadingSessions,
  isMetricsError,
  isSessionsError,
  upcomingActivities,
  onViewAll,
  onRetry,
  onActivityPress,
  t,
}) => {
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
    <View testID="upcoming-activities-card" style={styles.activitiesCard}>
      <View style={styles.activitiesHeader}>
        <View style={styles.activitiesHeaderLeft}>
          <CalendarBadgeIcon size={20} color={DFARM_COLORS.forest} />
          <Text style={styles.activitiesTitle}>{t('dashboardUpcomingTitle')}</Text>
        </View>
        <Pressable
          onPress={onViewAll}
          accessibilityRole="button"
          accessibilityLabel={t('dashboardViewAllLink')}
          style={({ pressed }) => [styles.viewAllBtn, pressed && styles.pressed]}
        >
          <Text style={styles.viewAllText}>{t('dashboardViewAllLink')} →</Text>
        </Pressable>
      </View>

      {isLoadingMetrics || isLoadingSessions ? (
        <View style={styles.activityStateRow}>
          <ActivityIndicator size="small" color={DFARM_COLORS.forest} />
          <Text style={styles.activityStateText}>{t('loading')}</Text>
        </View>
      ) : !metricsAllowed && !sessionsAllowed ? (
        <View testID="activities-restricted-state" style={styles.activityStateRow}>
          <Text style={styles.activityStateText}>{t('dashboardActivityRestrictedDesc')}</Text>
          <ClayBadge label={t('dashboardKpiRestricted')} variant="neutral" />
        </View>
      ) : (isMetricsError || isSessionsError) && upcomingActivities.length === 0 ? (
        <View testID="activities-error-state" style={styles.activityStateRow}>
          <Text style={styles.activityStateText}>{t('dashboardActivityErrorDesc')}</Text>
          <ClayButton title={t('dashboardRetryBtn')} variant="outline" size="sm" onPress={onRetry} />
        </View>
      ) : upcomingActivities.length === 0 ? (
        <View testID="activities-empty-state" style={styles.activityStateRow}>
          <Text style={styles.activityStateText}>{t('dashboardActivityEmptyTitle')}</Text>
        </View>
      ) : (
        upcomingActivities.map((item, idx) => {
          const tag = getActivityTag(item);
          const rowText = item.appendEntriesLabel
            ? `${t(item.titleKey)}: ${item.detail} ${t('dashboardKpiEntriesSuffix')}`
            : `${t(item.titleKey)}: ${item.detail}`;
          return (
            <Pressable
              key={item.id}
              onPress={item.route ? () => onActivityPress(item.route!) : undefined}
              disabled={!item.route}
              style={({ pressed }) => [
                styles.activityRow,
                idx === 0 && styles.activityRowFirst,
                pressed && item.route ? styles.pressed : undefined,
              ]}
            >
              <View style={styles.activityIconSlot}>
                {item.kind === 'clock' ? (
                  <ClockOutlineIcon size={18} color="#B86B2B" />
                ) : (
                  <TaskDocIcon size={18} color={DFARM_COLORS.brassInk} />
                )}
              </View>
              <View style={styles.activityTextCol}>
                <Text style={styles.activityRowTitle} numberOfLines={2}>
                  {rowText}
                </Text>
              </View>
              <ClayBadge label={tag.label} variant={tag.variant} />
            </Pressable>
          );
        })
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: DFARM_COLORS.errorBg,
    borderWidth: 1,
    borderColor: DFARM_COLORS.errorBorder,
    borderRadius: DFARM_RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  errorBannerText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.error,
    fontWeight: '600',
    flex: 1,
  },
  mixedUnitsBanner: {
    backgroundColor: '#FAF4E4',
    borderWidth: 1,
    borderColor: '#E5D3A7',
    borderRadius: DFARM_RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  mixedUnitsBannerText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.brassInk,
    fontWeight: '600',
    lineHeight: 17,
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
    paddingHorizontal: 11,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    flexShrink: 1,
    maxWidth: 152,
    ...DFARM_SHADOWS.claySecondaryButton,
  },
  syncBtnText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#FFFFFF',
    flexShrink: 1,
    textAlign: 'center',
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
