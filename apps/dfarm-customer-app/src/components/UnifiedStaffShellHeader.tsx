import React, { useState } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  Pressable,
  useWindowDimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import Svg, {
  Defs,
  LinearGradient,
  Stop,
  Path,
} from 'react-native-svg';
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

const HEADER_SUNRISE_BARN_BG = require('../../assets/branding/header-sunrise-barn-bg.jpg');
const HEADER_CREAM_BASE = '#F8F8EE';
const HEADER_DEEP_FOREST = '#023C1C';
const HEADER_TAGLINE_INK = '#3A5342';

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
  const { width } = useWindowDimensions();
  const isCompact = width > 0 && width < 345;
  const isStandardNarrow = width >= 345 && width < 395;
  const isWide = width >= 620;

  const logoSize = isWide ? 52 : isCompact ? 38 : isStandardNarrow ? 44 : 48;
  const bellSize = isWide ? 42 : isCompact ? 34 : isStandardNarrow ? 38 : 40;
  const bellIconSize = isWide ? 22 : isCompact ? 18 : 20;
  const avatarSize = isWide ? 34 : isCompact ? 26 : isStandardNarrow ? 30 : 32;
  const headerPadH = isWide ? 20 : isCompact ? 10 : isStandardNarrow ? 12 : 14;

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
      {/* Brand Bar with Soft Sunrise Barn Backdrop & Flowing Green Waves */}
      <View style={styles.brandSurface}>
        {/* Faded morning dairy barn background aligned to right side */}
        <Image
          source={HEADER_SUNRISE_BARN_BG}
          resizeMode="cover"
          accessible={false}
          style={styles.brandBgImage}
        />

        {/* Soft airy editorial cream veil + readability wash + flowing green waves */}
        <View pointerEvents="none" style={styles.brandWaveOverlay}>
          <Svg
            width="100%"
            height="100%"
            viewBox="0 0 1000 200"
            preserveAspectRatio="none"
          >
            <Defs>
              <LinearGradient id="headerLeftCreamWash" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0%" stopColor={HEADER_CREAM_BASE} stopOpacity="1" />
                <Stop offset="38%" stopColor={HEADER_CREAM_BASE} stopOpacity="0.98" />
                <Stop offset="54%" stopColor={HEADER_CREAM_BASE} stopOpacity="0.80" />
                <Stop offset="70%" stopColor={HEADER_CREAM_BASE} stopOpacity="0.34" />
                <Stop offset="86%" stopColor="#F5F6EC" stopOpacity="0.22" />
                <Stop offset="100%" stopColor="#F2F4E6" stopOpacity="0.28" />
              </LinearGradient>
              <LinearGradient id="headerSageRibbonGrad" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0%" stopColor="#D3DF9A" />
                <Stop offset="48%" stopColor="#BCD17C" />
                <Stop offset="78%" stopColor="#94BA62" />
                <Stop offset="100%" stopColor="#72A34C" />
              </LinearGradient>
              <LinearGradient id="headerForestWaveGrad" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0%" stopColor="#266435" />
                <Stop offset="32%" stopColor="#1B5627" />
                <Stop offset="72%" stopColor="#2B6A33" />
                <Stop offset="100%" stopColor="#4A8A43" />
              </LinearGradient>
              <LinearGradient id="headerGoldWaveStroke" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0%" stopColor="#E4DA7B" stopOpacity="0" />
                <Stop offset="28%" stopColor="#EAE089" stopOpacity="0.78" />
                <Stop offset="75%" stopColor="#DCE282" stopOpacity="0.92" />
                <Stop offset="100%" stopColor="#C1DA6E" stopOpacity="0.62" />
              </LinearGradient>
            </Defs>

            {/* Left cream atmospheric fade protecting wordmark & tagline legibility */}
            <Path d="M0 0 H1000 V200 H0 Z" fill="url(#headerLeftCreamWash)" />

            {/* Soft top sheen hairline */}
            <Path d="M0 0 H1000 V4 H0 Z" fill="rgba(255, 255, 255, 0.62)" />

            {/* Back sage-lime curved hill ribbon kept low beneath text, sweeping up behind profile pill */}
            <Path
              d="M0 172 C130 165, 255 156, 425 172 C600 189, 745 193, 868 158 C930 140, 970 112, 1000 84 V200 H0 Z"
              fill="url(#headerSageRibbonGrad)"
              opacity="0.94"
            />

            {/* Primary deep forest-green sweeping wave ribbon */}
            <Path
              d="M0 188 C78 160, 180 156, 312 174 C462 195, 628 198, 794 178 C888 166, 950 142, 1000 110 V200 H0 Z"
              fill="url(#headerForestWaveGrad)"
            />

            {/* Champagne-lime highlight curve sweeping up along right edge */}
            <Path
              d="M655 195 C780 187, 898 164, 1000 114"
              stroke="url(#headerGoldWaveStroke)"
              strokeWidth="4"
              fill="none"
            />

            {/* Lower right secondary fresh-green accent wedge */}
            <Path
              d="M726 200 C848 189, 935 164, 1000 130 V200 Z"
              fill="#5D9A49"
              opacity="0.88"
            />
          </Svg>
        </View>

        {/* Foreground Header Content */}
        <View
          style={[
            styles.brandRow,
            {
              paddingHorizontal: headerPadH,
              paddingTop: isCompact ? 7 : 9,
              paddingBottom: isCompact ? 15 : 17,
              gap: isCompact ? 6 : 10,
            },
          ]}
        >
          <View style={[styles.brandLeft, { gap: isCompact ? 6 : 9 }]}>
            <DDFarmEmblemIcon
              testID="ddfarm-header-logo"
              size={logoSize}
            />
            <View
              style={[
                styles.brandDivider,
                { height: Math.round(logoSize * 0.72) },
              ]}
            />
            <View style={styles.brandCopy}>
              <Text
                style={[
                  styles.brandTitle,
                  isWide && styles.brandTitleWide,
                  isCompact && styles.brandTitleCompact,
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.85}
              >
                {title || t('appBrandName')}
              </Text>
              <Text
                style={[
                  styles.brandTagline,
                  isWide && styles.brandTaglineWide,
                  isStandardNarrow && styles.brandTaglineNarrow,
                  isCompact && styles.brandTaglineCompact,
                ]}
                numberOfLines={2}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
              >
                {subtitle || t('staffBrandTagline')}
              </Text>
            </View>
          </View>

          <View style={[styles.brandActions, { gap: isCompact ? 6 : 8 }]}>
            <Pressable
              onPress={onPressNotifications}
              accessibilityRole="button"
              accessibilityLabel={t('tabNotifications')}
              style={({ pressed }) => [
                styles.bellBtn,
                { width: bellSize, height: bellSize },
                pressed && styles.pressed,
              ]}
            >
              <BellIcon size={bellIconSize} color={HEADER_DEEP_FOREST} />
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
              style={({ pressed }) => [
                styles.avatarPill,
                isCompact && styles.avatarPillCompact,
                pressed && styles.pressed,
              ]}
            >
              <View
                style={[
                  styles.avatarCircle,
                  {
                    width: avatarSize,
                    height: avatarSize,
                    borderRadius: avatarSize / 2,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.avatarInitials,
                    isCompact && styles.avatarInitialsCompact,
                  ]}
                >
                  {initials}
                </Text>
              </View>
              <ChevronRightIcon size={isCompact ? 13 : 15} color={HEADER_DEEP_FOREST} />
            </Pressable>
          </View>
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
    backgroundColor: HEADER_CREAM_BASE,
    borderBottomWidth: 1,
    borderBottomColor: '#255E31',
    shadowColor: '#173A22',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.14,
    shadowRadius: 8,
    elevation: 4,
  },
  brandSurface: {
    position: 'relative',
    backgroundColor: HEADER_CREAM_BASE,
    overflow: 'hidden',
  },
  brandBgImage: {
    position: 'absolute',
    top: -10,
    bottom: -6,
    right: -12,
    width: '78%',
    height: '122%',
    opacity: 0.72,
  },
  brandWaveOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  brandRow: {
    position: 'relative',
    zIndex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 15,
    gap: 10,
  },
  brandLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  brandDivider: {
    width: 1,
    height: 34,
    backgroundColor: 'rgba(130, 145, 120, 0.45)',
    flexShrink: 0,
  },
  brandCopy: {
    flex: 1,
    minWidth: 0,
  },
  brandTitle: {
    ...DFARM_TYPOGRAPHY.h2,
    fontSize: 23,
    lineHeight: 25,
    color: HEADER_DEEP_FOREST,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  brandTitleWide: {
    fontSize: 25,
    lineHeight: 27,
  },
  brandTitleCompact: {
    fontSize: 19,
    lineHeight: 21,
  },
  brandTagline: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontSize: 10.5,
    lineHeight: 13,
    fontWeight: '600',
    color: HEADER_TAGLINE_INK,
    marginTop: 1,
  },
  brandTaglineNarrow: {
    fontSize: 9.2,
    lineHeight: 11.5,
  },
  brandTaglineWide: {
    fontSize: 12,
    lineHeight: 15,
  },
  brandTaglineCompact: {
    fontSize: 8.5,
    lineHeight: 10.5,
  },
  brandActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  bellBtn: {
    width: 40,
    height: 40,
    borderRadius: DFARM_RADIUS.pill,
    backgroundColor: 'rgba(239, 246, 223, 0.90)',
    borderWidth: 1.25,
    borderColor: '#CBD8B3',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    shadowColor: '#1B3D24',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 2,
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
    borderColor: '#F8F8EE',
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
    paddingRight: 10,
    borderRadius: DFARM_RADIUS.pill,
    backgroundColor: 'rgba(238, 243, 224, 0.88)',
    borderWidth: 1.25,
    borderColor: '#CEDBB8',
    shadowColor: '#1B3D24',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 2,
  },
  avatarPillCompact: {
    paddingVertical: 3,
    paddingLeft: 3,
    paddingRight: 7,
    gap: 3,
  },
  avatarCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: HEADER_DEEP_FOREST,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    fontSize: 12,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  avatarInitialsCompact: {
    fontSize: 10.5,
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
