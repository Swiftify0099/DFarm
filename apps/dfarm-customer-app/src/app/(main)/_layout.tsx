import React from 'react';
import { Tabs, Redirect } from 'expo-router';
import { View, StyleSheet, Platform, ActivityIndicator } from 'react-native';
import { DFARM_COLORS, DFARM_RADIUS, DFARM_SHADOWS, DFARM_TYPOGRAPHY } from '../../design-system/theme';
import {
  NavHomeIcon,
  NavMilkIcon,
  NavKhataIcon,
  NavBillsIcon,
  NavProfileIcon,
} from '../../assets/vectors/NavAssets';
import { useCustomerRealtimeSync } from '../../features/realtime/useCustomerRealtimeSync';
import { useAuth } from '../../features/auth/useAuth';
import { canAccessRouteGroup, resolveInitialAuthDestination } from '../../features/auth/unified/routeGuard';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';

export default function MainTabsLayout() {
  const { session, isLoadingSession } = useAuth();
  const { t } = useCustomerTranslation();
  useCustomerRealtimeSync();

  if (isLoadingSession) {
    return (
      <View style={styles.loadingWrap}>
        <ActivityIndicator size="large" color={DFARM_COLORS.forest} />
      </View>
    );
  }

  if (!canAccessRouteGroup(session, '(main)')) {
    return <Redirect href={resolveInitialAuthDestination(session) as any} />;
  }

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: styles.tabBar,
        tabBarActiveTintColor: DFARM_COLORS.forest,
        tabBarInactiveTintColor: DFARM_COLORS.secondaryText,
        tabBarLabelStyle: styles.tabLabel,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('farmerTabHome'),
          tabBarIcon: ({ color, focused }) => (
            <TabIconSlot focused={focused}>
              <NavHomeIcon size={22} color={color ? String(color) : DFARM_COLORS.secondaryText} />
            </TabIconSlot>
          ),
        }}
      />
      <Tabs.Screen
        name="collection"
        options={{
          title: t('farmerTabCollection'),
          tabBarIcon: ({ color, focused }) => (
            <TabIconSlot focused={focused}>
              <NavMilkIcon size={22} color={color ? String(color) : DFARM_COLORS.secondaryText} />
            </TabIconSlot>
          ),
        }}
      />
      <Tabs.Screen
        name="ledger"
        options={{
          title: t('farmerTabKhata'),
          tabBarIcon: ({ color, focused }) => (
            <TabIconSlot focused={focused}>
              <NavKhataIcon size={22} color={color ? String(color) : DFARM_COLORS.secondaryText} />
            </TabIconSlot>
          ),
        }}
      />
      <Tabs.Screen
        name="bills"
        options={{
          title: t('farmerTabBills'),
          tabBarIcon: ({ color, focused }) => (
            <TabIconSlot focused={focused}>
              <NavBillsIcon size={22} color={color ? String(color) : DFARM_COLORS.secondaryText} />
            </TabIconSlot>
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: t('farmerTabProfile'),
          tabBarIcon: ({ color, focused }) => (
            <TabIconSlot focused={focused}>
              <NavProfileIcon size={22} color={color ? String(color) : DFARM_COLORS.secondaryText} />
            </TabIconSlot>
          ),
        }}
      />
      <Tabs.Screen
        name="security/devices"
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
    </Tabs>
  );
}

function TabIconSlot({
  children,
  focused,
}: {
  children: React.ReactNode;
  focused: boolean;
}) {
  return (
    <View style={[styles.iconWrapper, focused && styles.iconWrapperFocused]}>
      {children}
    </View>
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
  iconWrapper: {
    width: 40,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: DFARM_RADIUS.pill,
  },
  iconWrapperFocused: {
    backgroundColor: DFARM_COLORS.sageSoft,
  },
});
