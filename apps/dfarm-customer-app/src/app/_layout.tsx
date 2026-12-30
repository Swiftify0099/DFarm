import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import {
  Stack,
  useGlobalSearchParams,
  usePathname,
  useRouter,
  useSegments,
} from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import * as SplashScreen from 'expo-splash-screen';
import { DFARM_COLORS } from '../design-system/theme';
import { useOfflineSyncLifecycle } from '../offline/useOfflineSyncCoordinator';
import { useAuth } from '../features/auth/useAuth';
import { evaluateRouteAccess } from '../features/auth/unified/routeGuard';
import { hydrateCustomerLocale } from '../features/i18n/useCustomerLanguage';
import {
  buildSessionIdentitySignature,
  clearSensitiveBusinessQueries,
  shouldRetrySafeOnlineQuery,
} from '../features/business/queryLifecycle';

// Prevent native splash screen from auto-hiding before React is ready
SplashScreen.preventAutoHideAsync().catch(() => {
  // Ignore in web or environments where splash screen auto-hide is unhandled
});

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: shouldRetrySafeOnlineQuery,
      gcTime: 1000 * 60 * 5,
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
    },
    mutations: {
      retry: false,
    },
  },
});

function RouteAuthGate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const qc = useQueryClient();
  const segments = useSegments();
  useOfflineSyncLifecycle();
  const pathname = usePathname();
  const params = useGlobalSearchParams();
  const { session, isLoadingSession } = useAuth();
  const prevIdentityRef = useRef<string>('INIT');

  useEffect(() => {
    if (isLoadingSession) return;
    const nextSig = buildSessionIdentitySignature(session);
    if (prevIdentityRef.current !== 'INIT' && prevIdentityRef.current !== nextSig) {
      clearSensitiveBusinessQueries(qc);
    }
    prevIdentityRef.current = nextSig;
  }, [isLoadingSession, session, qc]);

  const target = segments && segments.length > 0 ? segments : pathname;
  const resolvedParams: Record<string, string | string[] | undefined> = {
    ...((params || {}) as Record<string, string | string[] | undefined>),
  };
  if (!resolvedParams.moduleId && typeof pathname === 'string') {
    const modMatch = pathname.match(/\/module\/([^/?#]+)/);
    if (modMatch?.[1] && modMatch[1] !== '[moduleId]') {
      resolvedParams.moduleId = modMatch[1];
    }
  }
  const decision = evaluateRouteAccess(session, target, {
    isLoadingSession,
    params: resolvedParams,
  });

  useEffect(() => {
    if (!isLoadingSession && !decision.allowed && decision.redirectTo) {
      router.replace(decision.redirectTo as any);
    }
  }, [isLoadingSession, decision.allowed, decision.redirectTo, router]);

  const shouldConceal = decision.status === 'LOADING' || !decision.allowed;

  return (
    <View style={styles.rootContainer}>
      {children}
      {shouldConceal && (
        <View style={styles.guardOverlay} pointerEvents="auto">
          <ActivityIndicator size="large" color={DFARM_COLORS.forest} />
        </View>
      )}
    </View>
  );
}

export default function RootLayout() {
  useEffect(() => {
    void hydrateCustomerLocale();
  }, []);

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <StatusBar style="dark" />
        <RouteAuthGate>
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: DFARM_COLORS.primaryCream },
              animation: 'slide_from_right',
            }}
          >
            <Stack.Screen
              name="index"
              options={{
                animation: 'fade',
                contentStyle: { backgroundColor: '#0E3327' },
              }}
            />
            <Stack.Screen name="(auth)/unified-login" />
            <Stack.Screen name="(auth)/unified-verify-otp" />
            <Stack.Screen name="(auth)/account-context" />
            <Stack.Screen name="(auth)/staff-dairy-select" />
            <Stack.Screen name="(auth)/device-recovery" />
            <Stack.Screen name="(auth)/staff-invite-activate" />
            <Stack.Screen name="(auth)/login" />
            <Stack.Screen name="(auth)/verify-otp" />
            <Stack.Screen name="(auth)/select-dairy" />
            <Stack.Screen name="(onboarding)/dairy-discovery" />
            <Stack.Screen name="(onboarding)/register" />
            <Stack.Screen name="(onboarding)/face-enroll" />
            <Stack.Screen name="(onboarding)/pending-approval" />
            <Stack.Screen name="(main)" />
            <Stack.Screen name="(staff)" />
            <Stack.Screen name="(buyer)" />
            <Stack.Screen name="privacy" />
            <Stack.Screen name="privacy-policy" />
            <Stack.Screen name="account-deletion" />
            <Stack.Screen name="delete-account" />
          </Stack>
        </RouteAuthGate>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  rootContainer: {
    flex: 1,
  },
  guardOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: DFARM_COLORS.ivory,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 999,
  },
});
