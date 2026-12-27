import React from 'react';
import { Tabs, Redirect } from 'expo-router';
import { View, StyleSheet, Platform, ActivityIndicator } from 'react-native';
import { DFARM_COLORS } from '../../design-system/theme';
import {
  MemberTabHomeIcon,
  MemberTabDropIcon,
  MemberTabBookIcon,
  MemberTabBillIcon,
  MemberTabUserIcon,
} from '../../components/member/MemberIcons';
import { MEMBER_COLORS, MEMBER_SHADOWS } from '../../components/member/memberTheme';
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
        tabBarActiveTintColor: MEMBER_COLORS.tabBarActive,
        tabBarInactiveTintColor: MEMBER_COLORS.tabBarInactive,
        tabBarLabelStyle: styles.tabLabel,
        tabBarItemStyle: styles.tabItem,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('farmerTabHome'),
          tabBarIcon: ({ focused }) => (
            <TabIconSlot focused={focused}>
              <MemberTabHomeIcon
                size={23}
                focused={focused}
                color={focused ? MEMBER_COLORS.tabBarActive : MEMBER_COLORS.tabBarInactive}
              />
            </TabIconSlot>
          ),
        }}
      />
      <Tabs.Screen
        name="collection"
        options={{
          title: t('farmerTabCollection'),
          tabBarIcon: ({ focused }) => (
            <TabIconSlot focused={focused}>
              <MemberTabDropIcon
                size={23}
                focused={focused}
                color={focused ? MEMBER_COLORS.tabBarActive : MEMBER_COLORS.tabBarInactive}
              />
            </TabIconSlot>
          ),
        }}
      />
      <Tabs.Screen
        name="ledger"
        options={{
          title: t('farmerTabKhata'),
          tabBarIcon: ({ focused }) => (
            <TabIconSlot focused={focused}>
              <MemberTabBookIcon
                size={23}
                focused={focused}
                color={focused ? MEMBER_COLORS.tabBarActive : MEMBER_COLORS.tabBarInactive}
              />
            </TabIconSlot>
          ),
        }}
      />
      <Tabs.Screen
        name="bills"
        options={{
          title: t('farmerTabBills'),
          tabBarIcon: ({ focused }) => (
            <TabIconSlot focused={focused}>
              <MemberTabBillIcon
                size={23}
                focused={focused}
                color={focused ? MEMBER_COLORS.tabBarActive : MEMBER_COLORS.tabBarInactive}
              />
            </TabIconSlot>
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: t('farmerTabProfile'),
          tabBarIcon: ({ focused }) => (
            <TabIconSlot focused={focused}>
              <MemberTabUserIcon
                size={23}
                focused={focused}
                color={focused ? MEMBER_COLORS.tabBarActive : MEMBER_COLORS.tabBarInactive}
              />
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
    <View style={styles.iconSlot}>
      {focused ? <View style={styles.activeTopIndicator} /> : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  loadingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: MEMBER_COLORS.screenCream,
  },
  tabBar: {
    backgroundColor: MEMBER_COLORS.tabBarBg,
    borderTopWidth: 1,
    borderTopColor: MEMBER_COLORS.tabBarBorder,
    height: Platform.OS === 'ios' ? 88 : 72,
    paddingTop: 5,
    paddingBottom: Platform.OS === 'ios' ? 22 : 11,
    ...MEMBER_SHADOWS.tabBar,
  },
  tabItem: {
    paddingTop: 2,
  },
  tabLabel: {
    fontSize: 11,
    lineHeight: 17,
    fontWeight: '700',
    marginTop: 2,
  },
  iconSlot: {
    width: 48,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  activeTopIndicator: {
    position: 'absolute',
    bottom: -27,
    width: 44,
    height: 3,
    borderRadius: 2,
    backgroundColor: MEMBER_COLORS.tabBarActive,
  },
});
