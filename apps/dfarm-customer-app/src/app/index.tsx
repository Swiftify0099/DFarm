import React, { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'expo-router';
import { useAuth } from '../features/auth/useAuth';
import { DFarmSplashScreen } from '../components/splash/DFarmSplashScreen';
import { resolveInitialAuthDestination } from '../features/auth/unified/routeGuard';
import { useCustomerLanguageStore } from '../features/i18n/useCustomerLanguage';
import { secureStorage } from '../services/secure-storage';

export default function Index() {
  const router = useRouter();
  const { session, isLoadingSession } = useAuth();
  const [animationFinished, setAnimationFinished] = useState(false);
  const [hasNavigated, setHasNavigated] = useState(false);

  useEffect(() => {
    secureStorage.getPreferredLocale().then((saved) => {
      if (saved) useCustomerLanguageStore.getState().setLocale(saved);
    }).catch(() => {});
  }, []);

  const navigateToDestination = useCallback(() => {
    if (hasNavigated) return;
    setHasNavigated(true);
    const dest = resolveInitialAuthDestination(session);
    router.replace(dest as any);
  }, [hasNavigated, session, router]);

  const handleAnimationFinish = useCallback(() => {
    setAnimationFinished(true);
  }, []);

  // When animation has completed and session loading is resolved, perform transition
  useEffect(() => {
    if (animationFinished && !isLoadingSession && !hasNavigated) {
      navigateToDestination();
    }
  }, [animationFinished, isLoadingSession, hasNavigated, navigateToDestination]);

  return (
    <DFarmSplashScreen
      isLoading={isLoadingSession}
      minDurationMs={1800}
      onFinish={handleAnimationFinish}
    />
  );
}
