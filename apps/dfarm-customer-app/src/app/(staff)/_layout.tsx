import React from 'react';
import { Tabs, Redirect } from 'expo-router';
import { View, StyleSheet, ActivityIndicator, Platform } from 'react-native';
import { DFARM_COLORS, DFARM_RADIUS, DFARM_SHADOWS, DFARM_TYPOGRAPHY } from '../../design-system/theme';
import { NavHomeIcon, NavProfileIcon } from '../../assets/vectors/NavAssets';
import {
  AnalyticsBarIcon,
  BellIcon,
  QrScanIcon,
} from '../../assets/vectors/DashboardIcons';
import { useAuth } from '../../features/auth/useAuth';
import { useMobileDevices } from '../../features/devices/useMobileDevices';
import { canAccessStaffTab } from '../../features/auth/unified/permissions';
import { canAccessRouteGroup, resolveInitialAuthDestination } from '../../features/auth/unified/routeGuard';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';

export default function StaffTabsLayout() {
  const { session, isLoadingSession } = useAuth();
  const { t } = useCustomerTranslation();
  const isStaffAuthorized = !isLoadingSession && canAccessRouteGroup(session, '(staff)');
  const { unreadAlertsCount } = useMobileDevices(isStaffAuthorized);

  if (isLoadingSession) {
    return (
      <View style={styles.loadingWrap}>
        <ActivityIndicator size="large" color={DFARM_COLORS.forest} />
      </View>
    );
  }

  if (!session?.token || !canAccessRouteGroup(session, '(staff)')) {
    return <Redirect href={resolveInitialAuthDestination(session) as any} />;
  }

  const permissions = session.permissions;
  const canViewAnalytics = canAccessStaffTab(permissions, 'analytics');
  const canUseScanAction = canAccessStaffTab(permissions, 'scan');

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: styles.tabBar,
        tabBarActiveTintColor: DFARM_COLORS.forest,
        tabBarInactiveTintColor: DFARM_COLORS.muted,
        tabBarLabelStyle: styles.tabLabel,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('tabHome'),
          tabBarIcon: ({ color, focused }) => (
            <View style={[styles.iconSlot, focused && styles.iconSlotFocused]}>
              <NavHomeIcon size={21} color={color ? String(color) : DFARM_COLORS.muted} />
            </View>
          ),
        }}
      />

      <Tabs.Screen
        name="analytics"
        options={{
          title: t('tabAnalytics'),
          href: canViewAnalytics ? ('/(staff)/analytics' as any) : null,
          tabBarIcon: ({ color, focused }) => (
            <View style={[styles.iconSlot, focused && styles.iconSlotFocused]}>
              <AnalyticsBarIcon size={21} color={color ? String(color) : DFARM_COLORS.muted} />
            </View>
          ),
        }}
      />

      <Tabs.Screen
        name="scan"
        options={{
          title: t('tabScan'),
          href: canUseScanAction ? ('/(staff)/scan' as any) : null,
          tabBarLabel: () => null,
          tabBarIcon: ({ focused }) => (
            <View style={[styles.scanOrb, focused && styles.scanOrbFocused]}>
              <QrScanIcon size={25} color="#FFFFFF" />
            </View>
          ),
        }}
      />

      <Tabs.Screen
        name="notifications"
        options={{
          title: t('tabNotifications'),
          tabBarBadge: unreadAlertsCount > 0 ? unreadAlertsCount : undefined,
          tabBarBadgeStyle: styles.badgeStyle,
          tabBarIcon: ({ color, focused }) => (
            <View style={[styles.iconSlot, focused && styles.iconSlotFocused]}>
              <BellIcon size={21} color={color ? String(color) : DFARM_COLORS.muted} />
            </View>
          ),
        }}
      />

      <Tabs.Screen
        name="more"
        options={{
          title: t('tabProfile'),
          tabBarIcon: ({ color, focused }) => (
            <View style={[styles.iconSlot, focused && styles.iconSlotFocused]}>
              <NavProfileIcon size={21} color={color ? String(color) : DFARM_COLORS.muted} />
            </View>
          ),
        }}
      />

      {/* Stackable guarded destinations inside (staff), excluded from bottom tab strip without hidden:true redirect */}
      <Tabs.Screen
        name="security"
        options={{
          tabBarItemStyle: { display: 'none' },
          tabBarButton: () => null,
        }}
      />
      <Tabs.Screen
        name="support"
        options={{
          tabBarItemStyle: { display: 'none' },
          tabBarButton: () => null,
        }}
      />
      <Tabs.Screen
        name="module/[moduleId]"
        options={{
          tabBarItemStyle: { display: 'none' },
          tabBarButton: () => null,
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  loadingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: DFARM_COLORS.ivory,
  },
  tabBar: {
    backgroundColor: DFARM_COLORS.paper,
    borderTopWidth: 1.5,
    borderTopColor: DFARM_COLORS.line,
    height: Platform.OS === 'ios' ? 88 : 76,
    paddingTop: 6,
    paddingBottom: Platform.OS === 'ios' ? 24 : 10,
    ...DFARM_SHADOWS.clayTabBar,
  },
  tabLabel: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '700',
    marginTop: 2,
    marginBottom: 2,
  },
  iconSlot: {
    width: 38,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: DFARM_RADIUS.pill,
  },
  iconSlotFocused: {
    backgroundColor: DFARM_COLORS.sageSoft,
  },
  scanOrb: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: DFARM_COLORS.forest,
    borderWidth: 3,
    borderColor: DFARM_COLORS.paper,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -12,
    ...DFARM_SHADOWS.clayButton,
  },
  scanOrbFocused: {
    backgroundColor: DFARM_COLORS.evergreen,
    borderColor: DFARM_COLORS.brassPale,
  },
  badgeStyle: {
    backgroundColor: DFARM_COLORS.error,
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
});
