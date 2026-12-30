import React, { useEffect } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { Redirect, Tabs } from 'expo-router';
import { DFARM_COLORS, DFARM_RADIUS, DFARM_SHADOWS, DFARM_TYPOGRAPHY } from '../../design-system/theme';
import { NavHomeIcon, NavProfileIcon } from '../../assets/vectors/NavAssets';
import { AnalyticsBarIcon, BellIcon, BillingPaymentsTileIcon } from '../../assets/vectors/DashboardIcons';
import { useAuth } from '../../features/auth/useAuth';
import { canAccessRouteGroup, resolveInitialAuthDestination } from '../../features/auth/unified/routeGuard';
import { computeCartItemCount, useBuyerCartStore } from '../../features/buyer/buyerCartStore';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';

export default function BuyerTabsLayout() {
  const { session, isLoadingSession } = useAuth();
  const { t } = useCustomerTranslation();
  const items = useBuyerCartStore((s) => s.items);
  const setScope = useBuyerCartStore((s) => s.setScope);
  const cartCount = computeCartItemCount(items);

  useEffect(() => {
    if (session?.dairyId) {
      setScope(session.dairyId, session.globalCustomerId || session.customerId || null);
    }
  }, [session?.dairyId, session?.globalCustomerId, session?.customerId, setScope]);

  if (isLoadingSession) {
    return (
      <View style={styles.loadingWrap}>
        <ActivityIndicator size="large" color={DFARM_COLORS.forest} />
      </View>
    );
  }

  if (!session?.token || !canAccessRouteGroup(session, '(buyer)')) {
    return <Redirect href={resolveInitialAuthDestination(session) as any} />;
  }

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
          title: t('buyerTabHome'),
          tabBarIcon: ({ color, focused }) => (
            <View style={[styles.iconSlot, focused && styles.iconSlotFocused]}>
              <NavHomeIcon size={20} color={color ? String(color) : DFARM_COLORS.muted} />
            </View>
          ),
        }}
      />

      <Tabs.Screen
        name="explore"
        options={{
          title: t('buyerTabExplore'),
          tabBarIcon: ({ color, focused }) => (
            <View style={[styles.iconSlot, focused && styles.iconSlotFocused]}>
              <AnalyticsBarIcon size={20} color={color ? String(color) : DFARM_COLORS.muted} />
            </View>
          ),
        }}
      />

      <Tabs.Screen
        name="cart"
        options={{
          title: t('buyerTabCart'),
          tabBarBadge: cartCount > 0 ? cartCount : undefined,
          tabBarBadgeStyle: styles.badgeStyle,
          tabBarIcon: ({ focused }) => (
            <View style={[styles.iconSlot, focused && styles.iconSlotFocused]}>
              <BillingPaymentsTileIcon size={20} />
            </View>
          ),
        }}
      />

      <Tabs.Screen
        name="orders"
        options={{
          title: t('buyerTabOrders'),
          tabBarIcon: ({ color, focused }) => (
            <View style={[styles.iconSlot, focused && styles.iconSlotFocused]}>
              <BellIcon size={20} color={color ? String(color) : DFARM_COLORS.muted} />
            </View>
          ),
        }}
      />

      <Tabs.Screen
        name="profile"
        options={{
          title: t('buyerTabProfile'),
          tabBarIcon: ({ color, focused }) => (
            <View style={[styles.iconSlot, focused && styles.iconSlotFocused]}>
              <NavProfileIcon size={20} color={color ? String(color) : DFARM_COLORS.muted} />
            </View>
          ),
        }}
      />

      {/* Stackable guarded destinations inside (buyer), excluded from bottom tab strip */}
      <Tabs.Screen
        name="product/[source]/[id]"
        options={{ tabBarItemStyle: { display: 'none' }, tabBarButton: () => null }}
      />
      <Tabs.Screen
        name="addresses"
        options={{ tabBarItemStyle: { display: 'none' }, tabBarButton: () => null }}
      />
      <Tabs.Screen
        name="checkout"
        options={{ tabBarItemStyle: { display: 'none' }, tabBarButton: () => null }}
      />
      <Tabs.Screen
        name="notifications"
        options={{ tabBarItemStyle: { display: 'none' }, tabBarButton: () => null }}
      />
      <Tabs.Screen
        name="subscriptions"
        options={{ tabBarItemStyle: { display: 'none' }, tabBarButton: () => null }}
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
    height: Platform.OS === 'ios' ? 88 : 74,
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
  },
  iconSlot: {
    width: 36,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: DFARM_RADIUS.pill,
  },
  iconSlotFocused: {
    backgroundColor: DFARM_COLORS.sageSoft,
  },
  badgeStyle: {
    backgroundColor: DFARM_COLORS.forest,
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
});
