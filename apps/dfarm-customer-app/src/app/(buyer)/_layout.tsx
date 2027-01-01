import React, { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Redirect, Tabs } from 'expo-router';
import { BUYER_COLORS } from '../../components/buyer/buyerTheme';
import { BuyerTabBar } from '../../components/buyer/BuyerTabBar';
import { useAuth } from '../../features/auth/useAuth';
import { canAccessRouteGroup, resolveInitialAuthDestination } from '../../features/auth/unified/routeGuard';
import { useBuyerCartStore } from '../../features/buyer/buyerCartStore';

export default function BuyerTabsLayout() {
  const { session, isLoadingSession } = useAuth();
  const setScope = useBuyerCartStore((s) => s.setScope);

  useEffect(() => {
    if (session?.dairyId) {
      setScope(session.dairyId, session.globalCustomerId || session.customerId || null);
    }
  }, [session?.dairyId, session?.globalCustomerId, session?.customerId, setScope]);

  if (isLoadingSession) {
    return (
      <View style={styles.loadingWrap}>
        <ActivityIndicator size="large" color={BUYER_COLORS.forest} />
      </View>
    );
  }

  if (!session?.token || !canAccessRouteGroup(session, '(buyer)')) {
    return <Redirect href={resolveInitialAuthDestination(session) as any} />;
  }

  return (
    <Tabs
      tabBar={(props) => <BuyerTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: BUYER_COLORS.ivory },
      }}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="explore" />
      <Tabs.Screen name="cart" />
      <Tabs.Screen name="orders" />
      <Tabs.Screen name="profile" />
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
        name="order-success"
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
    backgroundColor: BUYER_COLORS.ivory,
  },
});
