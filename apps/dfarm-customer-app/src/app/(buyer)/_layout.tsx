import React, { useCallback, useEffect, useRef } from 'react';
import { ActivityIndicator, AppState, StyleSheet, View } from 'react-native';
import { Redirect, Tabs } from 'expo-router';
import { BUYER_COLORS } from '../../components/buyer/buyerTheme';
import { BuyerTabBar } from '../../components/buyer/BuyerTabBar';
import { useAuth } from '../../features/auth/useAuth';
import { canAccessRouteGroup, resolveInitialAuthDestination } from '../../features/auth/unified/routeGuard';
import { buyerApi } from '../../features/buyer/buyerApi';
import { useBuyerCartStore } from '../../features/buyer/buyerCartStore';

export default function BuyerTabsLayout() {
  const { session, isLoadingSession } = useAuth();
  const setScope = useBuyerCartStore((s) => s.setScope);
  const isHydrated = useBuyerCartStore((s) => s.isHydrated);
  const scopeKey = useBuyerCartStore((s) => s.scopeKey);
  const pruneExpiredItems = useBuyerCartStore((s) => s.pruneExpiredItems);

  const refreshInFlightRef = useRef(false);
  const hydratedRefreshedScopeRef = useRef<string | null>(null);

  useEffect(() => {
    if (session?.dairyId) {
      setScope(session.dairyId, session.globalCustomerId || session.customerId || null);
    }
  }, [session?.dairyId, session?.globalCustomerId, session?.customerId, setScope]);

  const syncCartWithServer = useCallback(async () => {
    if (!session?.token || refreshInFlightRef.current) return;
    const state = useBuyerCartStore.getState();
    state.pruneExpiredItems();
    const currentItems = useBuyerCartStore.getState().items;
    if (currentItems.length === 0) return;

    refreshInFlightRef.current = true;
    try {
      const res = await buyerApi.refreshCart(
        currentItems.map((i) => ({
          ownershipType: i.ownershipType,
          productId: i.productId,
          expectedUnitPrice: i.unitPrice,
        }))
      );
      useBuyerCartStore
        .getState()
        .applyRefreshResults(res.results, res.refreshedAt, res.sellerCartExpiryMinutes);
    } catch {
      // Keep persisted cart intact when offline/temporarily unreachable
    } finally {
      refreshInFlightRef.current = false;
    }
  }, [session?.token]);

  // Auto-refresh cart prices & seller expiry timers once after scope hydration
  useEffect(() => {
    if (!isHydrated || !session?.token || scopeKey === 'default') return;
    if (hydratedRefreshedScopeRef.current === scopeKey) return;
    hydratedRefreshedScopeRef.current = scopeKey;
    void syncCartWithServer();
  }, [isHydrated, session?.token, scopeKey, syncCartWithServer]);

  // Re-sync prices & prune expired items on app foreground resume + lightweight 30s expiry tick
  useEffect(() => {
    if (!isHydrated || !session?.token) return;
    const timer = setInterval(() => {
      pruneExpiredItems();
    }, 30_000);
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void syncCartWithServer();
      }
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [isHydrated, session?.token, pruneExpiredItems, syncCartWithServer]);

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
