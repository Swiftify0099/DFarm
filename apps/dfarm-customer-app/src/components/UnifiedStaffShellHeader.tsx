import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import {
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_SHADOWS,
  DFARM_TYPOGRAPHY,
  ClayBadge,
} from '../design-system';
import { DDFarmEmblemIcon } from '../assets/vectors/DFarmBrandMark';
import {
  BellIcon,
  ChevronRightIcon,
  RoleHouseIcon,
  SecurityShieldSolidIcon,
  SyncArrowsIcon,
} from '../assets/vectors/DashboardIcons';
import { useAuth } from '../features/auth/useAuth';
import { useUnifiedAuth } from '../features/auth/unified/useUnifiedAuth';
import { useMobileDevices } from '../features/devices/useMobileDevices';
import {
  useStaffConnectivity,
  type StaffConnectivityState,
} from '../features/realtime/useStaffConnectivity';
import { getRoleDisplayTranslationKey } from '../features/auth/unified/permissions';
import { useCustomerTranslation } from '../features/i18n/useCustomerLanguage';
import { ContextSwitchModal } from './ContextSwitchModal';

export interface UnifiedStaffShellHeaderProps {
  title?: string;
  subtitle?: string;
  fullName?: string | null;
  role?: string | null;
  dairyName?: string | null;
  dairyCode?: string | null;
  centerName?: string | null;
  deviceSlot?: string | null;
  unreadNotifications?: number;
  selectableContextsCount?: number;
  connectivityStatus?: StaffConnectivityState;
  latencyMs?: number | null;
  lastCheckedAt?: string | null;
  showContextStrip?: boolean;
  onRefreshConnectivity?: () => void;
  onPressNotifications?: () => void;
  onPressProfile?: () => void;
  onPressSecurity?: () => void;
  onPressSwitchContext?: () => void;
}

function getUserInitials(name?: string | null): string {
  const clean = String(name || 'DF').trim();
  if (!clean) return 'DF';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] || ''}${parts[parts.length - 1]![0] || ''}`.toUpperCase();
}

function formatCheckedTime(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export const UnifiedStaffShellHeader: React.FC<UnifiedStaffShellHeaderProps> = ({
  title,
  subtitle,
  fullName,
  role,
  dairyName,
  dairyCode,
  centerName,
  deviceSlot,
  unreadNotifications = 0,
  selectableContextsCount = 1,
  connectivityStatus = 'CHECKING',
  latencyMs = null,
  lastCheckedAt = null,
  showContextStrip = true,
  onRefreshConnectivity,
  onPressNotifications,
  onPressProfile,
  onPressSecurity,
  onPressSwitchContext,
}) => {
  const { t } = useCustomerTranslation();
  const roleLabel = t(getRoleDisplayTranslationKey(role));
  const initials = getUserInitials(fullName || roleLabel);
  const checkedClock = formatCheckedTime(lastCheckedAt);

  const syncTone =
    connectivityStatus === 'ONLINE'
      ? {
          bg: DFARM_COLORS.successBg,
          border: DFARM_COLORS.successBorder,
          color: DFARM_COLORS.success,
          label: t('syncStatusOnline'),
        }
      : connectivityStatus === 'OFFLINE'
      ? {
          bg: DFARM_COLORS.errorBg,
          border: DFARM_COLORS.errorBorder,
          color: DFARM_COLORS.error,
          label: t('syncStatusOffline'),
        }
      : {
          bg: DFARM_COLORS.warningBg,
          border: DFARM_COLORS.warningBorder,
          color: DFARM_COLORS.warning,
          label: t('syncStatusChecking'),
        };

  return (
    <View style={styles.wrapper}>
      {/* Brand Bar */}
      <View style={styles.brandRow}>
        <View style={styles.brandLeft}>
          <View style={styles.logoTile}>
            <DDFarmEmblemIcon size={30} />
          </View>
          <View style={styles.brandCopy}>
            <Text style={styles.brandTitle} numberOfLines={2}>
              {title || t('appBrandName')}
            </Text>
            <Text style={styles.brandTagline} numberOfLines={2}>
              {subtitle || t('staffBrandTagline')}
            </Text>
          </View>
        </View>

        <View style={styles.brandActions}>
          <Pressable
            onPress={onPressNotifications}
            accessibilityRole="button"
            accessibilityLabel={t('tabNotifications')}
            style={({ pressed }) => [styles.bellBtn, pressed && styles.pressed]}
          >
            <BellIcon size={21} color={DFARM_COLORS.forest} />
            {unreadNotifications > 0 && (
              <View style={styles.bellBadge}>
                <Text style={styles.bellBadgeText}>
                  {unreadNotifications > 99 ? '99+' : String(unreadNotifications)}
                </Text>
              </View>
            )}
          </Pressable>

          <Pressable
            onPress={onPressProfile}
            accessibilityRole="button"
            accessibilityLabel={t('tabProfile')}
            style={({ pressed }) => [styles.avatarPill, pressed && styles.pressed]}
          >
            <View style={styles.avatarCircle}>
              <Text style={styles.avatarInitials}>{initials}</Text>
            </View>
            <ChevronRightIcon size={14} color={DFARM_COLORS.forest} />
          </Pressable>
        </View>
      </View>

      {/* Authenticated Identity + Authorized Dairy Scope + Connectivity Strip */}
      {showContextStrip && (
        <View style={styles.contextStrip}>
          <View style={styles.identityRow}>
            <View style={styles.identityCopy}>
              <View style={styles.nameRoleRow}>
                <Text style={styles.userName} numberOfLines={1}>
                  {fullName || roleLabel}
                </Text>
                <ClayBadge
                  label={roleLabel}
                  variant="forest"
                  icon={<RoleHouseIcon size={12} color={DFARM_COLORS.brassPale} />}
                />
              </View>
              <Text style={styles.dairyScopeLine} numberOfLines={2}>
                {dairyName || t('ctxModalDairyFallback')}
                {dairyCode ? ` (${dairyCode})` : ''}
                {' · '}
                {centerName || t('staffAllCentersScope')}
              </Text>
            </View>
          </View>

          <View style={styles.metaPillRow}>
            {/* Genuine Connectivity / Sync Health Pill */}
            <Pressable
              onPress={onRefreshConnectivity}
              accessibilityRole="button"
              accessibilityLabel={t('syncStatusTapRefresh')}
              style={({ pressed }) => [
                styles.statusPill,
                { backgroundColor: syncTone.bg, borderColor: syncTone.border },
                pressed && styles.pressed,
              ]}
            >
              <SyncArrowsIcon size={13} color={syncTone.color} />
              <Text style={[styles.statusPillText, { color: syncTone.color }]} numberOfLines={1}>
                {syncTone.label}
                {connectivityStatus === 'ONLINE' && typeof latencyMs === 'number'
                  ? ` · ${latencyMs}ms`
                  : checkedClock
                  ? ` · ${checkedClock}`
                  : ''}
              </Text>
            </Pressable>

            {/* Personal Device Security Entry */}
            <Pressable
              onPress={onPressSecurity}
              accessibilityRole="button"
              accessibilityLabel={t('accountSecurityTitle')}
              style={({ pressed }) => [styles.securityPill, pressed && styles.pressed]}
            >
              <SecurityShieldSolidIcon size={13} color={DFARM_COLORS.forest} />
              <Text style={styles.securityPillText} numberOfLines={1}>
                {deviceSlot === 'SECONDARY'
                  ? t('commonSecondaryBadge')
                  : deviceSlot === 'PRIMARY' || !deviceSlot
                  ? t('commonPrimaryBadge')
                  : deviceSlot}
              </Text>
            </Pressable>

            {/* Multi-Context Switch Trigger (only when user holds >1 authorized context) */}
            {selectableContextsCount > 1 && (
              <Pressable
                onPress={onPressSwitchContext}
                accessibilityRole="button"
                accessibilityLabel={t('switchContextAction')}
                style={({ pressed }) => [styles.switchPill, pressed && styles.pressed]}
              >
                <Text style={styles.switchPillText} numberOfLines={2}>
                  {t('switchContextAction')}
                </Text>
              </Pressable>
            )}
          </View>
        </View>
      )}
    </View>
  );
};

export interface ConnectedStaffShellHeaderProps {
  title?: string;
  subtitle?: string;
  showContextStrip?: boolean;
}

export const ConnectedStaffShellHeader: React.FC<ConnectedStaffShellHeaderProps> = ({
  title,
  subtitle,
  showContextStrip = true,
}) => {
  const router = useRouter();
  const { session } = useAuth();
  const { availableContexts } = useUnifiedAuth({ enableContextsQuery: Boolean(session?.token) });
  const { unreadAlertsCount } = useMobileDevices(Boolean(session?.token));
  const { status, latencyMs, lastCheckedAt, checkConnection } = useStaffConnectivity(
    Boolean(session?.token)
  );
  const [switchModalOpen, setSwitchModalOpen] = useState(false);

  const selectableCount = availableContexts?.selectableContexts?.length ?? 1;

  return (
    <>
      <UnifiedStaffShellHeader
        title={title}
        subtitle={subtitle}
        fullName={session?.fullName}
        role={session?.role}
        dairyName={session?.dairyName}
        dairyCode={session?.dairyCode}
        centerName={session?.centerName}
        deviceSlot={session?.mobileDeviceSlot}
        unreadNotifications={unreadAlertsCount}
        selectableContextsCount={selectableCount}
        connectivityStatus={status}
        latencyMs={latencyMs}
        lastCheckedAt={lastCheckedAt}
        showContextStrip={showContextStrip}
        onRefreshConnectivity={checkConnection}
        onPressNotifications={() => router.push('/(staff)/notifications' as any)}
        onPressProfile={() => router.push('/(staff)/more' as any)}
        onPressSecurity={() => router.push('/(staff)/security' as any)}
        onPressSwitchContext={() => setSwitchModalOpen(true)}
      />

      <ContextSwitchModal
        visible={switchModalOpen}
        onClose={() => setSwitchModalOpen(false)}
      />
    </>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    backgroundColor: DFARM_COLORS.paper,
    borderBottomWidth: 1,
    borderBottomColor: DFARM_COLORS.line,
    ...DFARM_SHADOWS.subtleTile,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    gap: 10,
  },
  brandLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  logoTile: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: DFARM_COLORS.sageSoft,
    borderWidth: 1,
    borderColor: DFARM_COLORS.sage,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandCopy: {
    flex: 1,
    minWidth: 0,
  },
  brandTitle: {
    ...DFARM_TYPOGRAPHY.h2,
    fontSize: 20,
    lineHeight: 23,
    color: DFARM_COLORS.forest,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  brandTagline: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.muted,
    marginTop: 1,
  },
  brandActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  bellBtn: {
    width: 40,
    height: 40,
    borderRadius: DFARM_RADIUS.pill,
    backgroundColor: DFARM_COLORS.ivory,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  bellBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: DFARM_COLORS.error,
    borderWidth: 1.5,
    borderColor: DFARM_COLORS.paper,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  bellBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  avatarPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 4,
    paddingLeft: 4,
    paddingRight: 8,
    borderRadius: DFARM_RADIUS.pill,
    backgroundColor: DFARM_COLORS.ivory,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
  },
  avatarCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: DFARM_COLORS.forest,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    fontSize: 12,
    fontWeight: '800',
    color: DFARM_COLORS.brassPale,
  },
  contextStrip: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 11,
    backgroundColor: DFARM_COLORS.ivory,
    borderTopWidth: 1,
    borderTopColor: DFARM_COLORS.rowDivider,
    gap: 8,
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  identityCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  nameRoleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  userName: {
    ...DFARM_TYPOGRAPHY.h3,
    fontSize: 15,
    lineHeight: 20,
    color: DFARM_COLORS.ink,
    fontWeight: '700',
    flexShrink: 1,
  },
  dairyScopeLine: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontSize: 12,
    color: DFARM_COLORS.muted,
    fontWeight: '500',
  },
  metaPillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  securityPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: DFARM_RADIUS.pill,
    backgroundColor: DFARM_COLORS.sageSoft,
    borderWidth: 1,
    borderColor: DFARM_COLORS.sage,
  },
  securityPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: DFARM_COLORS.forest,
  },
  switchPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: DFARM_RADIUS.pill,
    backgroundColor: DFARM_COLORS.brassPale,
    borderWidth: 1,
    borderColor: DFARM_COLORS.brassBorder,
  },
  switchPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: DFARM_COLORS.brassInk,
  },
  pressed: {
    opacity: 0.78,
  },
});
