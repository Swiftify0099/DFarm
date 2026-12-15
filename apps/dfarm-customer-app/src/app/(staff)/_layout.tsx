import React from 'react';
import { Tabs, Redirect } from 'expo-router';
import { View, StyleSheet, ActivityIndicator } from 'react-native';
import { DFARM_COLORS, DFARM_TYPOGRAPHY } from '../../design-system/theme';
import { NavHomeIcon, NavProfileIcon } from '../../assets/vectors/NavAssets';
import { useAuth } from '../../features/auth/useAuth';
import { canAccessRouteGroup } from '../../features/auth/unified/routeGuard';

export default function StaffTabsLayout() {
  const { session, isLoadingSession } = useAuth();

  if (isLoadingSession) {
    return (
      <View style={styles.loadingWrap}>
        <ActivityIndicator size="large" color={DFARM_COLORS.primaryOrange} />
      </View>
    );
  }

  if (!session?.token) {
    return <Redirect href={'/(auth)/unified-login' as any} />;
  }

  // Strictly prevent Farmer/Customer sessions or Super Admin tokens from entering Staff navigation tree
  if (!canAccessRouteGroup(session, '(staff)')) {
    return <Redirect href="/(main)" />;
  }

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: styles.tabBar,
        tabBarActiveTintColor: DFARM_COLORS.primaryOrange,
        tabBarInactiveTintColor: DFARM_COLORS.secondaryText,
        tabBarLabelStyle: styles.tabLabel,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Operations',
          tabBarIcon: ({ color }) => (
            <NavHomeIcon size={22} color={color ? String(color) : DFARM_COLORS.secondaryText} />
          ),
        }}
      />
      <Tabs.Screen
        name="support"
        options={{
          title: 'Support Inbox',
          tabBarIcon: ({ color }) => (
            <NavProfileIcon size={22} color={color ? String(color) : DFARM_COLORS.secondaryText} />
          ),
        }}
      />
      <Tabs.Screen
        name="security"
        options={{
          title: 'Security',
          tabBarIcon: ({ color }) => (
            <NavProfileIcon size={22} color={color ? String(color) : DFARM_COLORS.secondaryText} />
          ),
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
    backgroundColor: DFARM_COLORS.primaryCream,
  },
  tabBar: {
    backgroundColor: DFARM_COLORS.surfaceWhite,
    borderTopColor: DFARM_COLORS.border,
    height: 64,
    paddingBottom: 8,
  },
  tabLabel: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
  },
});
