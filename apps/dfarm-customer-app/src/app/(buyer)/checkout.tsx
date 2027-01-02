import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BuyerAlertCircleIcon,
  BuyerCheckCircleIcon,
  BuyerLocationPinIcon,
} from '../../components/buyer/BuyerIcons';
import { BuyerScreenHeader } from '../../components/buyer/BuyerScreenHeader';
import { BuyerSellerEmblem } from '../../components/buyer/BuyerSellerEmblem';
import {
  BUYER_COLORS,
  BUYER_RADIUS,
  BUYER_SHADOWS,
  BUYER_SPACING,
} from '../../components/buyer/buyerTheme';
import { useAuth } from '../../features/auth/useAuth';
import {
  buyerApi,
  type BuyerCheckoutRecord,
  type BuyerCheckoutSellerQuote,
  type BuyerPaymentMethod,
} from '../../features/buyer/buyerApi';
import { useBuyerCartStore } from '../../features/buyer/buyerCartStore';
import { formatPackUnit, formatRupees } from '../../features/buyer/buyerFormat';
import { getBuyerProductImageSource } from '../../features/buyer/buyerMedia';
import { createOperationIdempotencyKey } from '../../features/business/queryLifecycle';
import {
  buildCheckoutFingerprint,
  buildCheckoutScopeKey,
  buildReconciliationUnavailableError,
  classifyCheckoutError,
  evaluatePendingAttemptForCart,
  isValidPersistedCheckout,
  reconcilePendingCheckout,
  shouldKeepReconciliationLockAfterError,
  usePendingCheckoutStore,
  type ClassifiedCheckoutError,
  type PendingCheckoutAttempt,
} from '../../features/buyer/checkoutFlow';

function buildIdempotencyKey(): string {
  return createOperationIdempotencyKey('chk');
}

function getApiErrorMessage(err: any, fallback: string): string {
  const classified = classifyCheckoutError(err);
  return classified.message || fallback;
}

export default function BuyerCheckoutScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { session } = useAuth();
  const items = useBuyerCartStore((s) => s.items);
  const removeItem = useBuyerCartStore((s) => s.removeItem);
  const clearCart = useBuyerCartStore((s) => s.clearCart);
  const pruneExpiredItems = useBuyerCartStore((s) => s.pruneExpiredItems);
  const expiredNotice = useBuyerCartStore((s) => s.expiredNotice);
  const clearExpiredNotice = useBuyerCartStore((s) => s.clearExpiredNotice);
  const syncPricesFromQuote = useBuyerCartStore((s) => s.syncPricesFromQuote);

  const scopeKey = useMemo(
    () => buildCheckoutScopeKey(session?.dairyId, session?.globalCustomerId || session?.customerId),
    [session?.dairyId, session?.globalCustomerId, session?.customerId]
  );

  const [selectedSlots, setSelectedSlots] = useState<Record<string, string>>({});
  const [paymentMethod, setPaymentMethod] = useState<BuyerPaymentMethod | null>(null);
  const [priceConfirmed, setPriceConfirmed] = useState(false);
  const [actionError, setActionError] = useState<ClassifiedCheckoutError | null>(null);
  const [stalePendingAttempt, setStalePendingAttempt] = useState<PendingCheckoutAttempt | null>(null);
  const [isReconciling, setIsReconciling] = useState(false);
  const [checkedOrdersForUnavailable, setCheckedOrdersForUnavailable] = useState(false);
  const [lastPlaceFailure, setLastPlaceFailure] = useState<{
    statusCode?: number;
    requestId?: string;
    code?: string;
  } | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => buildIdempotencyKey());

  // Synchronous double-tap locks preventing duplicate requests within the same render frame
  const isSubmittingRef = useRef(false);
  const isReconcilingRef = useRef(false);
  const lastFingerprintRef = useRef<string | null>(null);

  const loadPendingScope = usePendingCheckoutStore((s) => s.loadScope);
  const setPendingAttempt = usePendingCheckoutStore((s) => s.setPendingAttempt);
  const markAttemptState = usePendingCheckoutStore((s) => s.markAttemptState);
  const clearPendingAttempt = usePendingCheckoutStore((s) => s.clearPendingAttempt);

  const addressesQuery = useQuery({
    queryKey: ['buyerAddresses', session?.dairyId, session?.customerId],
    queryFn: () => buyerApi.listAddresses(),
    enabled: Boolean(session?.token),
  });

  const activeAddress =
    addressesQuery.isSuccess && !addressesQuery.isError
      ? addressesQuery.data?.find((a) => a.isDefault) || addressesQuery.data?.[0] || null
      : null;

  const addressesError = addressesQuery.isError
    ? classifyCheckoutError(addressesQuery.error)
    : null;

  const quoteItems = useMemo(
    () =>
      items.map((item) => ({
        ownershipType: item.ownershipType,
        productId: item.productId,
        quantity: item.quantity,
        expectedUnitPrice: item.unitPrice,
      })),
    [items]
  );

  const inputFingerprint = useMemo(
    () =>
      buildCheckoutFingerprint({
        addressId: activeAddress?.id || null,
        items: quoteItems,
        selectedSlots,
      }),
    [activeAddress?.id, quoteItems, selectedSlots]
  );

  const completePersistedCheckout = useCallback(
    (created: BuyerCheckoutRecord) => {
      if (!isValidPersistedCheckout(created)) {
        setActionError({
          code: 'INVALID_ORDER_RESPONSE',
          title: 'Order status unclear',
          message:
            'The server returned an incomplete order response. Tap "Check Order Status" before retrying.',
          canRetrySafely: false,
          needsReconciliation: true,
          shouldRefetchQuote: false,
          requiresReauth: false,
        });
        markAttemptState(scopeKey, 'UNCERTAIN');
        return;
      }

      setActionError(null);
      setLastPlaceFailure(null);
      setCheckedOrdersForUnavailable(false);
      clearPendingAttempt(scopeKey);
      clearCart();
      qc.setQueryData(
        ['buyerOrderSuccess', session?.dairyId, session?.customerId, created.checkout.id, created.checkout.checkoutRef],
        created
      );
      qc.invalidateQueries({ queryKey: ['buyerCheckouts'] });
      qc.invalidateQueries({ queryKey: ['buyerNotifications'] });
      qc.invalidateQueries({ queryKey: ['buyerCatalogHome'] });
      setIdempotencyKey(buildIdempotencyKey());
      try {
        router.replace({
          pathname: '/(buyer)/order-success' as any,
          params: {
            checkoutId: created.checkout.id,
            checkoutRef: created.checkout.checkoutRef,
          },
        });
      } catch {
        // Order is already persisted; recover cleanly to My Orders
        router.replace({
          pathname: '/(buyer)/orders' as any,
          params: { checkoutRef: created.checkout.checkoutRef },
        });
      }
    },
    [
      clearCart,
      clearPendingAttempt,
      markAttemptState,
      qc,
      router,
      scopeKey,
      session?.customerId,
      session?.dairyId,
    ]
  );

  const handleReconcile = useCallback(
    async (explicitKey?: string): Promise<boolean> => {
      const pending = loadPendingScope(scopeKey);
      const keyToCheck = explicitKey || pending?.idempotencyKey || idempotencyKey;
      if (!keyToCheck || isReconciling || isReconcilingRef.current) return false;
      isReconcilingRef.current = true;
      setIsReconciling(true);
      try {
        const result = await reconcilePendingCheckout({
          idempotencyKey: keyToCheck,
          getByIdempotencyKey: (k) => buyerApi.getCheckoutByIdempotencyKey(k),
        });
        if (result.found) {
          completePersistedCheckout(result.record);
          return true;
        }
        if (result.routeUnavailable) {
          markAttemptState(scopeKey, 'UNCERTAIN');
          setActionError(buildReconciliationUnavailableError(lastPlaceFailure));
          return false;
        }
        markAttemptState(scopeKey, 'IN_FLIGHT');
        clearPendingAttempt(scopeKey);
        setLastPlaceFailure(null);
        setCheckedOrdersForUnavailable(false);
        setActionError({
          code: 'NO_ORDER_FOUND',
          title: 'No order created yet',
          message: 'No existing order was found for this attempt. You can safely tap Place Order again.',
          canRetrySafely: true,
          needsReconciliation: false,
          shouldRefetchQuote: false,
          requiresReauth: false,
        });
        return false;
      } catch (err: any) {
        const classified = classifyCheckoutError(err);
        const keepLock = shouldKeepReconciliationLockAfterError(classified);
        setActionError({
          ...classified,
          needsReconciliation: keepLock,
          canRetrySafely: false,
        });
        return false;
      } finally {
        isReconcilingRef.current = false;
        setIsReconciling(false);
      }
    },
    [
      clearPendingAttempt,
      completePersistedCheckout,
      idempotencyKey,
      isReconciling,
      lastPlaceFailure,
      loadPendingScope,
      markAttemptState,
      scopeKey,
    ]
  );

  const handleCheckStaleAttempt = useCallback(async () => {
    if (!stalePendingAttempt || isReconciling || isReconcilingRef.current) return;
    isReconcilingRef.current = true;
    setIsReconciling(true);
    try {
      const result = await reconcilePendingCheckout({
        idempotencyKey: stalePendingAttempt.idempotencyKey,
        getByIdempotencyKey: (k) => buyerApi.getCheckoutByIdempotencyKey(k),
      });
      if (result.found) {
        clearPendingAttempt(scopeKey);
        setStalePendingAttempt(null);
        // Preserve the customer's current (different) cart; open the earlier order separately
        qc.setQueryData(
          [
            'buyerOrderSuccess',
            session?.dairyId,
            session?.customerId,
            result.record.checkout.id,
            result.record.checkout.checkoutRef,
          ],
          result.record
        );
        qc.invalidateQueries({ queryKey: ['buyerCheckouts'] });
        router.push({
          pathname: '/(buyer)/order-success' as any,
          params: {
            checkoutId: result.record.checkout.id,
            checkoutRef: result.record.checkout.checkoutRef,
          },
        });
        return;
      }
      if (result.routeUnavailable) {
        setActionError({
          code: 'RECONCILIATION_ROUTE_UNAVAILABLE',
          title: 'Order status check unavailable',
          message:
            'Automatic verification of your earlier order is unavailable right now. Please check My Orders before placing this cart.',
          canRetrySafely: true,
          needsReconciliation: false,
          reconciliationUnavailable: true,
          shouldRefetchQuote: false,
          requiresReauth: false,
        });
        return;
      }
      clearPendingAttempt(scopeKey);
      setStalePendingAttempt(null);
      setActionError({
        code: 'NO_ORDER_FOUND',
        title: 'No earlier order found',
        message: 'No order was created for your previous cart attempt. Your current cart is ready to place.',
        canRetrySafely: true,
        needsReconciliation: false,
        shouldRefetchQuote: false,
        requiresReauth: false,
      });
    } catch (err: any) {
      const classified = classifyCheckoutError(err);
      setActionError({
        ...classified,
        needsReconciliation: false,
        canRetrySafely: false,
      });
    } finally {
      isReconcilingRef.current = false;
      setIsReconciling(false);
    }
  }, [
    clearPendingAttempt,
    isReconciling,
    qc,
    router,
    scopeKey,
    session?.customerId,
    session?.dairyId,
    stalePendingAttempt,
  ]);

  useEffect(() => {
    const pending = loadPendingScope(scopeKey);
    const evaluation = evaluatePendingAttemptForCart(pending, inputFingerprint);

    // Only reuse an existing idempotencyKey when it belongs to this exact cart fingerprint.
    // Never reuse an earlier cart's key or clear a new cart if an earlier attempt resolves.
    if (evaluation.kind === 'MATCHES_CURRENT') {
      setStalePendingAttempt(null);
      setIdempotencyKey(evaluation.attempt.idempotencyKey);
      if (evaluation.attempt.state === 'UNCERTAIN') {
        setActionError({
          code: 'PENDING_RECONCILIATION',
          title: 'Previous order attempt needs verification',
          message:
            'Your previous order attempt did not confirm cleanly. Tap "Check Order Status" before placing a new order.',
          canRetrySafely: false,
          needsReconciliation: true,
          shouldRefetchQuote: false,
          requiresReauth: false,
        });
      }
      lastFingerprintRef.current = inputFingerprint;
      return;
    }

    if (evaluation.kind === 'STALE_OTHER_CART') {
      setStalePendingAttempt(evaluation.attempt);
      if (lastFingerprintRef.current !== inputFingerprint) {
        setIdempotencyKey(buildIdempotencyKey());
        setPriceConfirmed(false);
        setActionError((prev) =>
          prev?.code === 'PENDING_RECONCILIATION' ? null : prev
        );
      }
      lastFingerprintRef.current = inputFingerprint;
      return;
    }

    setStalePendingAttempt(null);
    if (lastFingerprintRef.current !== null && lastFingerprintRef.current !== inputFingerprint) {
      setIdempotencyKey(buildIdempotencyKey());
      setPriceConfirmed(false);
      setActionError(null);
      setLastPlaceFailure(null);
      setCheckedOrdersForUnavailable(false);
    }
    lastFingerprintRef.current = inputFingerprint;
  }, [inputFingerprint, loadPendingScope, scopeKey]);

  const quoteQuery = useQuery({
    queryKey: ['buyerCheckoutQuote', session?.dairyId, inputFingerprint],
    queryFn: () =>
      buyerApi.getCheckoutQuote({
        addressId: activeAddress!.id,
        items: quoteItems,
        selectedSlots: Object.keys(selectedSlots).length > 0 ? selectedSlots : undefined,
      }),
    enabled: Boolean(
      session?.token &&
        addressesQuery.isSuccess &&
        !addressesQuery.isError &&
        !addressesQuery.isFetching &&
        activeAddress?.id &&
        quoteItems.length > 0
    ),
    retry: false,
  });

  const quote = quoteQuery.data || null;
  const latestQuoteRef = useRef(quote);
  latestQuoteRef.current = quote;

  useEffect(() => {
    pruneExpiredItems();
  }, [pruneExpiredItems]);

  // Sync updated server prices back to the cart when leaving Checkout (keeps Checkout confirmation intact while reviewing)
  useEffect(() => {
    return () => {
      const lastQuote = latestQuoteRef.current;
      if (lastQuote?.hasPriceChanges) {
        syncPricesFromQuote(lastQuote.sellerGroups);
      }
    };
  }, [syncPricesFromQuote]);

  useEffect(() => {
    if (!quote) return;
    const options = quote.availablePaymentMethods || [];
    const currentValid =
      paymentMethod && options.some((o) => o.method === paymentMethod && o.available);
    if (!currentValid) {
      const firstAvail = options.find((o) => o.available)?.method || null;
      setPaymentMethod(firstAvail);
    }
  }, [quote, paymentMethod]);

  const placeMutation = useMutation({
    mutationFn: () => {
      if (pruneExpiredItems() > 0 && useBuyerCartStore.getState().items.length === 0) {
        throw new Error('Your cart items expired before the order was placed.');
      }
      if (!activeAddress) throw new Error('Select a delivery address first.');
      if (!paymentMethod) throw new Error('No supported payment method is selected.');
      if (useBuyerCartStore.getState().items.length === 0) throw new Error('Your cart is empty.');
      setPendingAttempt({
        scopeKey,
        idempotencyKey,
        fingerprint: inputFingerprint,
        submittedAt: new Date().toISOString(),
        state: 'IN_FLIGHT',
      });
      return buyerApi.placeCheckout({
        idempotencyKey,
        addressId: activeAddress.id,
        items: quoteItems,
        paymentMethod,
        selectedSlots: Object.keys(selectedSlots).length > 0 ? selectedSlots : undefined,
        confirmPriceChanges: Boolean(quote?.hasPriceChanges && priceConfirmed),
      });
    },
    onSuccess: (created) => {
      isSubmittingRef.current = false;
      completePersistedCheckout(created);
    },
    onError: (err: any) => {
      isSubmittingRef.current = false;
      const classified = classifyCheckoutError(err);
      setActionError(classified);
      setLastPlaceFailure({
        statusCode: classified.statusCode,
        requestId: classified.requestId,
        code: classified.code,
      });
      setCheckedOrdersForUnavailable(false);
      if (classified.needsReconciliation) {
        markAttemptState(scopeKey, 'UNCERTAIN');
      } else {
        clearPendingAttempt(scopeKey);
      }
      if (classified.shouldRefetchQuote) {
        quoteQuery.refetch();
      }
    },
    onSettled: () => {
      isSubmittingRef.current = false;
    },
  });

  const handleRetrySameKey = () => {
    if (isSubmittingRef.current || placeMutation.isPending || isReconciling) return;
    if (actionError?.reconciliationUnavailable && !checkedOrdersForUnavailable) return;
    if (!canPlace) return;
    isSubmittingRef.current = true;
    setActionError(null);
    placeMutation.mutate();
  };

  const handlePlaceOrder = () => {
    if (isSubmittingRef.current || placeMutation.isPending || isReconciling) return;
    if (actionError?.reconciliationUnavailable) {
      setCheckedOrdersForUnavailable(true);
      router.push('/(buyer)/orders' as any);
      return;
    }
    if (actionError?.needsReconciliation) {
      void handleReconcile();
      return;
    }
    if (pruneExpiredItems() > 0) {
      void quoteQuery.refetch();
      return;
    }
    if (!canPlace) return;
    isSubmittingRef.current = true;
    setActionError(null);
    placeMutation.mutate();
  };

  const removeUndeliverableSellerItems = (group: BuyerCheckoutSellerQuote) => {
    const productKeys = new Set(
      group.items.map(
        (x) => `${String(x.sourceType).toUpperCase()}:${String(x.productId).toLowerCase()}`
      )
    );
    for (const cartItem of items) {
      if (productKeys.has(cartItem.key)) {
        removeItem(cartItem.key);
      }
    }
  };

  const canPlace = Boolean(
    addressesQuery.isSuccess &&
      !addressesQuery.isError &&
      !addressesQuery.isFetching &&
      activeAddress &&
      quote &&
      quote.addressId === activeAddress.id &&
      quote.canProceed &&
      paymentMethod &&
      quote.availablePaymentMethods.some((m) => m.method === paymentMethod && m.available) &&
      (!quote.hasPriceChanges || priceConfirmed) &&
      !placeMutation.isPending &&
      !isReconciling &&
      !quoteQuery.isFetching
  );

  const imageLookupByKey = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const item of items) {
      map.set(item.key, item.imageUrl);
    }
    return map;
  }, [items]);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right', 'bottom']}>
      <BuyerScreenHeader
        title="Checkout Review"
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/(buyer)/cart' as any))}
        rightElement={
          quote ? (
            <Pressable
              onPress={() => quoteQuery.refetch()}
              style={styles.refreshBtn}
              hitSlop={8}
            >
              <Text style={styles.refreshText}>Refresh</Text>
            </Pressable>
          ) : null
        }
      />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* Delivery Address Card */}
        <View style={styles.addressCard}>
          <View style={styles.addressLeft}>
            <View style={styles.pinWrap}>
              <BuyerLocationPinIcon size={20} color={BUYER_COLORS.forest} focused />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.addressHeading}>Delivery Address</Text>
              <Text style={styles.addressBody} numberOfLines={2}>
                {addressesQuery.isLoading
                  ? 'Loading saved delivery address…'
                  : addressesQuery.isError
                    ? 'Unable to load saved delivery addresses. Retry below.'
                    : activeAddress
                      ? activeAddress.formattedAddress
                      : 'Add or select a delivery address to confirm coverage.'}
              </Text>
            </View>
          </View>
          <Pressable
            onPress={() => router.push('/(buyer)/addresses' as any)}
            hitSlop={8}
            accessibilityRole="button"
          >
            <Text style={styles.changeLink}>
              {addressesQuery.isError ? 'Manage' : activeAddress ? 'Change' : 'Add'}
            </Text>
          </Pressable>
        </View>

        {expiredNotice ? (
          <View style={styles.warnCard}>
            <Text style={styles.warnTitle}>Cart items expired</Text>
            <Text style={styles.warnDesc}>{expiredNotice}</Text>
            <Pressable onPress={clearExpiredNotice} hitSlop={8} style={styles.recoveryOutlineBtn}>
              <Text style={styles.recoveryOutlineBtnText}>Dismiss</Text>
            </Pressable>
          </View>
        ) : null}

        {items.length === 0 ? (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Your cart is empty</Text>
            <Text style={styles.muted}>Add milk or store products before checking out.</Text>
            <Pressable
              onPress={() => router.replace('/(buyer)/explore' as any)}
              style={styles.secondaryCta}
            >
              <Text style={styles.secondaryCtaText}>Browse Products</Text>
            </Pressable>
          </View>
        ) : addressesQuery.isLoading || (addressesQuery.isFetching && !addressesQuery.isError) ? (
          <View style={styles.loadingCard}>
            <ActivityIndicator size="small" color={BUYER_COLORS.forest} />
            <Text style={styles.muted}>Loading saved delivery addresses…</Text>
          </View>
        ) : addressesQuery.isError && addressesError ? (
          <View style={styles.errorCard}>
            <Text style={styles.errorTitle}>
              {addressesError.requiresReauth
                ? addressesError.title
                : addressesError.code === 'FORBIDDEN' ||
                    addressesError.code === 'CROSS_DAIRY_FORBIDDEN' ||
                    addressesError.code === 'BUYER_INACTIVE' ||
                    addressesError.code === 'BUYER_CONTEXT_REQUIRED'
                  ? 'Access Denied'
                  : 'Unable to load delivery addresses'}
            </Text>
            <Text style={styles.errorText}>{addressesError.message}</Text>
            <View style={styles.recoveryActionsRow}>
              {addressesError.requiresReauth ? (
                <Pressable
                  onPress={() => router.replace('/(auth)/unified-login' as any)}
                  style={styles.retryBtn}
                  accessibilityRole="button"
                >
                  <Text style={styles.retryBtnText}>Sign In Again</Text>
                </Pressable>
              ) : (
                <Pressable
                  onPress={() => addressesQuery.refetch()}
                  style={styles.retryBtn}
                  accessibilityRole="button"
                >
                  <Text style={styles.retryBtnText}>Retry Addresses</Text>
                </Pressable>
              )}
              <Pressable
                onPress={() => router.push('/(buyer)/addresses' as any)}
                style={styles.recoveryOutlineBtn}
                accessibilityRole="button"
              >
                <Text style={styles.recoveryOutlineBtnText}>Open Addresses</Text>
              </Pressable>
            </View>
          </View>
        ) : !activeAddress ? (
          <View style={styles.warnCard}>
            <Text style={styles.warnTitle}>Delivery address required</Text>
            <Text style={styles.warnDesc}>
              Add or select a delivery address so DFarm can verify seller delivery coverage and calculate your final total.
            </Text>
            <Pressable
              onPress={() => router.push('/(buyer)/addresses' as any)}
              style={styles.secondaryCta}
              accessibilityRole="button"
            >
              <Text style={styles.secondaryCtaText}>Add Delivery Address</Text>
            </Pressable>
          </View>
        ) : quoteQuery.isLoading ? (
          <View style={styles.loadingCard}>
            <ActivityIndicator size="small" color={BUYER_COLORS.forest} />
            <Text style={styles.muted}>
              Calculating authoritative quote and checking PIN delivery coverage…
            </Text>
          </View>
        ) : quoteQuery.isError ? (
          (() => {
            const quoteErr = classifyCheckoutError(quoteQuery.error);
            return (
              <View style={styles.errorCard}>
                <Text style={styles.errorTitle}>{quoteErr.requiresReauth ? quoteErr.title : 'Unable to calculate quote'}</Text>
                <Text style={styles.errorText}>
                  {quoteErr.message || getApiErrorMessage(quoteQuery.error, 'Could not fetch checkout quote from server.')}
                </Text>
                {quoteErr.requiresReauth ? (
                  <Pressable
                    onPress={() => router.replace('/(auth)/unified-login' as any)}
                    style={styles.retryBtn}
                    accessibilityRole="button"
                  >
                    <Text style={styles.retryBtnText}>Sign In Again</Text>
                  </Pressable>
                ) : (
                  <Pressable onPress={() => quoteQuery.refetch()} style={styles.retryBtn}>
                    <Text style={styles.retryBtnText}>Retry Quote</Text>
                  </Pressable>
                )}
              </View>
            );
          })()
        ) : quote ? (
          <>
            {stalePendingAttempt ? (
              <View style={styles.warnCard}>
                <Text style={styles.warnTitle}>Earlier order attempt found (different cart)</Text>
                <Text style={styles.warnDesc}>
                  A previous checkout attempt for a different cart did not confirm cleanly. Check it before placing this order — checking will keep your current cart intact.
                </Text>
                <View style={styles.recoveryActionsRow}>
                  <Pressable
                    disabled={isReconciling}
                    onPress={() => void handleCheckStaleAttempt()}
                    style={styles.retryBtn}
                    accessibilityRole="button"
                  >
                    <Text style={styles.retryBtnText}>
                      {isReconciling ? 'Checking…' : 'Check Previous Order'}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      clearPendingAttempt(scopeKey);
                      setStalePendingAttempt(null);
                    }}
                    style={styles.recoveryOutlineBtn}
                    accessibilityRole="button"
                  >
                    <Text style={styles.recoveryOutlineBtnText}>Dismiss</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
            {!quote.canProceed && quote.blockingReasons.length > 0 ? (
              <View style={styles.errorCard}>
                <Text style={styles.errorTitle}>Action required</Text>
                {quote.blockingReasons.map((reason, idx) => (
                  <Text key={idx} style={styles.errorText}>
                    • {reason}
                  </Text>
                ))}
              </View>
            ) : null}

            {/* Items from N Sellers */}
            <Text style={styles.sectionHeading}>
              Items from {quote.sellerGroups.length} Seller{quote.sellerGroups.length > 1 ? 's' : ''}
            </Text>

            <View style={styles.groupsCard}>
              {quote.sellerGroups.map((group, groupIdx) => {
                const activeSlot = selectedSlots[group.sellerType] || group.selectedSlotCode;
                return (
                  <View
                    key={`${group.sellerType}:${group.sellerId}`}
                    style={[
                      styles.sellerBlock,
                      groupIdx > 0 && styles.sellerBlockDivider,
                    ]}
                  >
                    <View style={styles.sellerTopRow}>
                      {group.isDeliverable ? (
                        <BuyerCheckCircleIcon size={20} color={BUYER_COLORS.forest} />
                      ) : (
                        <BuyerAlertCircleIcon size={20} color={BUYER_COLORS.errorText} />
                      )}
                      <BuyerSellerEmblem ownershipType={group.sellerType} size={24} />
                      <Text style={styles.sellerTitle} numberOfLines={1}>
                        {group.sellerName}
                      </Text>
                    </View>

                    {!group.isDeliverable ? (
                      <View style={styles.undeliverableBox}>
                        <Text style={styles.errorText}>
                          {group.undeliverableReason ||
                            `Delivery unavailable to PIN ${quote.addressPinCode}.`}
                        </Text>
                        <Pressable
                          onPress={() => removeUndeliverableSellerItems(group)}
                          style={styles.removeSellerBtn}
                        >
                          <Text style={styles.removeSellerText}>
                            Remove {group.sellerName} Items
                          </Text>
                        </Pressable>
                      </View>
                    ) : null}

                    <View style={styles.lineItemsWrap}>
                      {group.items.map((item) => {
                        const key = `${String(item.sourceType).toUpperCase()}:${String(item.productId).toLowerCase()}`;
                        return (
                          <View key={key} style={styles.lineItemRow}>
                            <Image
                              source={getBuyerProductImageSource({
                                imageUrl: imageLookupByKey.get(key) || null,
                                name: item.name,
                                ownershipType: item.sourceType,
                              })}
                              style={styles.lineThumb}
                              resizeMode={item.sourceType === 'DAIRY_MILK' ? 'contain' : 'cover'}
                            />
                            <View style={{ flex: 1 }}>
                              <Text style={styles.lineItemName} numberOfLines={1}>
                                {item.name} {formatPackUnit(item.packSize, item.unit)}
                                {item.quantity > 1 ? ` × ${item.quantity}` : ''}
                              </Text>
                              {item.priceChanged && item.expectedUnitPrice !== null ? (
                                <Text style={styles.warnText}>
                                  Updated: {formatRupees(item.expectedUnitPrice)} →{' '}
                                  {formatRupees(item.unitPrice)}
                                </Text>
                              ) : null}
                              {item.issue ? <Text style={styles.errorText}>{item.issue}</Text> : null}
                            </View>
                            <Text style={styles.lineItemPrice}>{formatRupees(item.lineTotal)}</Text>
                          </View>
                        );
                      })}
                    </View>

                    {group.availableSlots.length > 0 ? (
                      <View style={styles.slotSection}>
                        <Text style={styles.slotLabel}>Delivery Slot</Text>
                        <View style={styles.slotRow}>
                          {group.availableSlots.map((slot) => {
                            const selected = activeSlot === slot.code;
                            return (
                              <Pressable
                                key={slot.code}
                                onPress={() =>
                                  setSelectedSlots((prev) => ({
                                    ...prev,
                                    [group.sellerType]: slot.code,
                                  }))
                                }
                                style={[styles.slotChip, selected && styles.slotChipSelected]}
                              >
                                <Text
                                  style={[
                                    styles.slotChipText,
                                    selected && styles.slotChipTextSelected,
                                  ]}
                                >
                                  {slot.label}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>

            {/* Price-Change Reconfirmation */}
            {quote.hasPriceChanges ? (
              <View style={styles.warnCard}>
                <Text style={styles.warnTitle}>Price Updated</Text>
                <Text style={styles.warnDesc}>
                  One or more items have an updated server price. Confirm to proceed with the refreshed total.
                </Text>
                <Pressable
                  onPress={() => setPriceConfirmed((v) => !v)}
                  style={styles.confirmRow}
                >
                  <View style={[styles.checkbox, priceConfirmed && styles.checkboxChecked]}>
                    {priceConfirmed ? <Text style={styles.checkMark}>✓</Text> : null}
                  </View>
                  <Text style={styles.confirmText}>I accept the updated prices</Text>
                </Pressable>
              </View>
            ) : null}

            {/* Payment Options */}
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Payment Options</Text>
              {quote.availablePaymentMethods.map((opt) => {
                const selected = paymentMethod === opt.method && opt.available;
                return (
                  <Pressable
                    key={opt.method}
                    disabled={!opt.available}
                    onPress={() => opt.available && setPaymentMethod(opt.method)}
                    style={[
                      styles.payRow,
                      selected && styles.payRowSelected,
                      !opt.available && styles.payRowDisabled,
                    ]}
                  >
                    <View style={[styles.radioOuter, selected && styles.radioOuterSelected]}>
                      {selected ? <View style={styles.radioInner} /> : null}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.payTitle}>
                        {opt.method === 'COD' ? 'Cash on Delivery (COD)' : 'Online Payment'}
                      </Text>
                      <Text style={styles.paySub}>
                        {opt.available
                          ? opt.method === 'COD'
                            ? 'Pay each seller directly on delivery confirmation.'
                            : 'Complete payment securely via configured gateway.'
                          : opt.reason || 'Not configured right now.'}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.payPill,
                        opt.available
                          ? selected
                            ? styles.payPillActive
                            : styles.payPillAvail
                          : styles.payPillOff,
                      ]}
                    >
                      <Text
                        style={[
                          styles.payPillText,
                          opt.available
                            ? selected
                              ? styles.payPillTextActive
                              : styles.payPillTextAvail
                            : styles.payPillTextOff,
                        ]}
                      >
                        {opt.available ? (selected ? 'Selected' : 'Available') : 'Unavailable'}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>

            {/* Price Summary */}
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Price Summary</Text>
              <View style={styles.sumRow}>
                <Text style={styles.sumLabel}>Items Total</Text>
                <Text style={styles.sumVal}>{formatRupees(quote.grandSubtotal)}</Text>
              </View>
              <View style={styles.sumRow}>
                <Text style={styles.sumLabel}>Delivery Charges</Text>
                <Text style={styles.sumVal}>{formatRupees(quote.grandDeliveryCharge)}</Text>
              </View>
              {quote.grandTaxAmount > 0 ? (
                <View style={styles.sumRow}>
                  <Text style={styles.sumLabel}>Taxes</Text>
                  <Text style={styles.sumVal}>{formatRupees(quote.grandTaxAmount)}</Text>
                </View>
              ) : null}
              <View style={styles.divider} />
              <View style={styles.sumRow}>
                <Text style={styles.totalLabel}>Total Amount</Text>
                <Text style={styles.totalVal}>{formatRupees(quote.grandTotal)}</Text>
              </View>
            </View>

            {actionError ? (
              <View style={styles.errorCard}>
                <Text style={styles.errorTitle}>{actionError.title}</Text>
                <Text style={styles.errorText}>{actionError.message}</Text>
                {actionError.requestId ? (
                  <Text style={styles.errorRefText}>Ref: {actionError.requestId}</Text>
                ) : null}
                {actionError.reconciliationUnavailable ? (
                  <>
                    {!checkedOrdersForUnavailable ? (
                      <Text style={styles.errorRefText}>
                        Open View My Orders first to verify no order was created before retrying.
                      </Text>
                    ) : null}
                    <View style={styles.recoveryActionsRow}>
                      <Pressable
                        onPress={() => {
                          setCheckedOrdersForUnavailable(true);
                          router.push('/(buyer)/orders' as any);
                        }}
                        style={styles.retryBtn}
                        accessibilityRole="button"
                      >
                        <Text style={styles.retryBtnText}>View My Orders</Text>
                      </Pressable>
                      <Pressable
                        disabled={isReconciling}
                        onPress={() => void handleReconcile()}
                        style={styles.recoveryOutlineBtn}
                        accessibilityRole="button"
                      >
                        <Text style={styles.recoveryOutlineBtnText}>
                          {isReconciling ? 'Checking…' : 'Check Status Again'}
                        </Text>
                      </Pressable>
                      <Pressable
                        disabled={
                          !checkedOrdersForUnavailable ||
                          !canPlace ||
                          placeMutation.isPending ||
                          isReconciling
                        }
                        onPress={handleRetrySameKey}
                        style={[
                          styles.recoveryOutlineBtn,
                          (!checkedOrdersForUnavailable ||
                            !canPlace ||
                            placeMutation.isPending ||
                            isReconciling) &&
                            styles.recoveryOutlineBtnDisabled,
                        ]}
                        accessibilityRole="button"
                      >
                        <Text style={styles.recoveryOutlineBtnText}>
                          Retry With Same Key
                        </Text>
                      </Pressable>
                    </View>
                  </>
                ) : actionError.needsReconciliation ? (
                  <Pressable
                    disabled={isReconciling}
                    onPress={() => void handleReconcile()}
                    style={styles.retryBtn}
                    accessibilityRole="button"
                  >
                    <Text style={styles.retryBtnText}>
                      {isReconciling ? 'Checking Order Status…' : 'Check Order Status'}
                    </Text>
                  </Pressable>
                ) : actionError.requiresReauth ? (
                  <Pressable
                    onPress={() => router.replace('/(auth)/unified-login' as any)}
                    style={styles.retryBtn}
                    accessibilityRole="button"
                  >
                    <Text style={styles.retryBtnText}>Sign In Again</Text>
                  </Pressable>
                ) : actionError.shouldRefetchQuote ? (
                  <Pressable
                    onPress={() => quoteQuery.refetch()}
                    style={styles.retryBtn}
                    accessibilityRole="button"
                  >
                    <Text style={styles.retryBtnText}>Refresh Quote</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
          </>
        ) : null}
      </ScrollView>

      {quote && !addressesQuery.isError && !addressesQuery.isFetching && activeAddress && quote.addressId === activeAddress.id ? (
        <View style={styles.bottomBar}>
          <Pressable
            disabled={
              placeMutation.isPending ||
              isReconciling ||
              (!actionError?.needsReconciliation && !canPlace)
            }
            onPress={handlePlaceOrder}
            style={[
              styles.placeBtn,
              (placeMutation.isPending ||
                isReconciling ||
                (!actionError?.needsReconciliation && !canPlace)) &&
                styles.placeBtnDisabled,
            ]}
            accessibilityRole="button"
            accessibilityLabel={
              actionError?.reconciliationUnavailable
                ? 'View My Orders'
                : actionError?.needsReconciliation
                  ? 'Check Order Status'
                  : 'Place Order'
            }
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {placeMutation.isPending || isReconciling ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : null}
              <Text style={styles.placeBtnText}>
                {isReconciling
                  ? 'Checking Order Status…'
                  : placeMutation.isPending
                    ? 'Placing Order…'
                    : actionError?.reconciliationUnavailable
                      ? 'View My Orders'
                      : actionError?.needsReconciliation
                        ? 'Check Order Status'
                      : !quote.canProceed
                        ? 'Resolve Issues to Continue'
                        : quote.hasPriceChanges && !priceConfirmed
                          ? 'Confirm Updated Price'
                          : paymentMethod
                            ? `Place Order · ${formatRupees(quote.grandTotal)}`
                            : 'Select Payment Method'}
              </Text>
            </View>
          </Pressable>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: BUYER_COLORS.ivory,
  },
  refreshBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: BUYER_RADIUS.pill,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    backgroundColor: BUYER_COLORS.paper,
  },
  refreshText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: BUYER_COLORS.forest,
  },
  content: {
    paddingHorizontal: BUYER_SPACING.screenX,
    paddingTop: 4,
    paddingBottom: 20,
    gap: 10,
  },
  addressCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: BUYER_RADIUS.lg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    padding: 14,
    gap: 10,
    ...BUYER_SHADOWS.card,
  },
  addressLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  pinWrap: {
    marginTop: 2,
  },
  addressHeading: {
    fontSize: 14.5,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
  },
  addressBody: {
    fontSize: 12.5,
    color: BUYER_COLORS.inkMuted,
    lineHeight: 17,
  },
  changeLink: {
    fontSize: 13,
    fontWeight: '700',
    color: BUYER_COLORS.forest,
  },
  sectionHeading: {
    fontSize: 15.5,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
    marginTop: 2,
    paddingHorizontal: 2,
  },
  groupsCard: {
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: BUYER_RADIUS.lg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    padding: 14,
    gap: 12,
    ...BUYER_SHADOWS.card,
  },
  sellerBlock: {
    gap: 10,
  },
  sellerBlockDivider: {
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: BUYER_COLORS.divider,
  },
  sellerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sellerTitle: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
  },
  lineItemsWrap: {
    paddingLeft: 28,
    gap: 8,
  },
  lineItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  lineThumb: {
    width: 32,
    height: 32,
    borderRadius: 7,
    backgroundColor: BUYER_COLORS.ivorySoft,
  },
  lineItemName: {
    fontSize: 13,
    color: BUYER_COLORS.ink,
    fontWeight: '500',
  },
  lineItemPrice: {
    fontSize: 13.5,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
  },
  slotSection: {
    paddingLeft: 28,
    gap: 6,
  },
  slotLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: BUYER_COLORS.forest,
  },
  slotRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  slotChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: BUYER_RADIUS.pill,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    backgroundColor: BUYER_COLORS.ivory,
  },
  slotChipSelected: {
    backgroundColor: BUYER_COLORS.forest,
    borderColor: BUYER_COLORS.forest,
  },
  slotChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: BUYER_COLORS.ink,
  },
  slotChipTextSelected: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  undeliverableBox: {
    marginLeft: 28,
    padding: 10,
    borderRadius: BUYER_RADIUS.sm,
    backgroundColor: BUYER_COLORS.errorBg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.errorBorder,
    gap: 8,
  },
  removeSellerBtn: {
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: BUYER_RADIUS.pill,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: BUYER_COLORS.errorBorder,
  },
  removeSellerText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: BUYER_COLORS.errorText,
  },
  card: {
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: BUYER_RADIUS.lg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    padding: 12,
    gap: 9,
    ...BUYER_SHADOWS.card,
  },
  cardTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
  },
  loadingCard: {
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: BUYER_RADIUS.lg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    padding: 20,
    alignItems: 'center',
    gap: 10,
  },
  errorCard: {
    backgroundColor: BUYER_COLORS.errorBg,
    borderRadius: BUYER_RADIUS.lg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.errorBorder,
    padding: 14,
    gap: 6,
  },
  errorTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: BUYER_COLORS.errorText,
  },
  errorText: {
    fontSize: 12,
    color: BUYER_COLORS.errorText,
    lineHeight: 17,
  },
  errorRefText: {
    fontSize: 11,
    color: BUYER_COLORS.errorText,
    opacity: 0.85,
  },
  retryBtn: {
    alignSelf: 'flex-start',
    marginTop: 4,
    backgroundColor: BUYER_COLORS.forest,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: BUYER_RADIUS.pill,
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  recoveryActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  recoveryOutlineBtn: {
    alignSelf: 'flex-start',
    marginTop: 4,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: BUYER_COLORS.forest,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: BUYER_RADIUS.pill,
  },
  recoveryOutlineBtnDisabled: {
    opacity: 0.5,
  },
  recoveryOutlineBtnText: {
    color: BUYER_COLORS.forest,
    fontSize: 12,
    fontWeight: '700',
  },
  warnCard: {
    backgroundColor: BUYER_COLORS.amberBg,
    borderRadius: BUYER_RADIUS.lg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.amberBorder,
    padding: 14,
    gap: 6,
  },
  warnTitle: { fontSize: 14, fontWeight: '700', color: BUYER_COLORS.amberText },
  warnDesc: { fontSize: 12, color: BUYER_COLORS.amberText, lineHeight: 17 },
  warnText: { fontSize: 11, fontWeight: '600', color: BUYER_COLORS.amberText },
  confirmRow: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingTop: 4 },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: BUYER_COLORS.forest,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: { backgroundColor: BUYER_COLORS.forest },
  checkMark: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  confirmText: { fontSize: 13, fontWeight: '700', color: BUYER_COLORS.ink },
  payRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderRadius: BUYER_RADIUS.md,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    backgroundColor: BUYER_COLORS.ivorySoft,
  },
  payRowSelected: {
    borderColor: BUYER_COLORS.forest,
    backgroundColor: BUYER_COLORS.sageSoftBg,
  },
  payRowDisabled: {
    opacity: 0.65,
  },
  radioOuter: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: '#AEB6B0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOuterSelected: { borderColor: BUYER_COLORS.forest },
  radioInner: { width: 8, height: 8, borderRadius: 4, backgroundColor: BUYER_COLORS.forest },
  payTitle: { fontSize: 13.5, fontWeight: '700', color: BUYER_COLORS.ink },
  paySub: { fontSize: 11, color: BUYER_COLORS.muted, marginTop: 1 },
  payPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: BUYER_RADIUS.pill },
  payPillActive: { backgroundColor: BUYER_COLORS.forest },
  payPillAvail: { backgroundColor: BUYER_COLORS.sagePillBg },
  payPillOff: { backgroundColor: BUYER_COLORS.amberBg },
  payPillText: { fontSize: 10, fontWeight: '700' },
  payPillTextActive: { color: '#FFFFFF' },
  payPillTextAvail: { color: BUYER_COLORS.sagePillText },
  payPillTextOff: { color: BUYER_COLORS.amberText },
  sumRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sumLabel: {
    fontSize: 13.5,
    color: BUYER_COLORS.inkMuted,
  },
  sumVal: {
    fontSize: 13.5,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
  },
  divider: {
    height: 1,
    backgroundColor: BUYER_COLORS.divider,
  },
  totalLabel: {
    fontSize: 16,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
  },
  totalVal: {
    fontSize: 18,
    fontWeight: '800',
    color: BUYER_COLORS.forest,
  },
  actionErr: {
    fontSize: 12.5,
    fontWeight: '700',
    color: BUYER_COLORS.errorText,
    textAlign: 'center',
  },
  secondaryCta: {
    alignSelf: 'flex-start',
    backgroundColor: BUYER_COLORS.forest,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: BUYER_RADIUS.pill,
  },
  secondaryCtaText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  muted: {
    fontSize: 12.5,
    color: BUYER_COLORS.muted,
    textAlign: 'center',
  },
  bottomBar: {
    paddingHorizontal: BUYER_SPACING.screenX,
    paddingTop: 10,
    paddingBottom: 14,
    backgroundColor: BUYER_COLORS.ivory,
    borderTopWidth: 1,
    borderTopColor: BUYER_COLORS.lineSoft,
  },
  placeBtn: {
    backgroundColor: BUYER_COLORS.forest,
    height: 50,
    borderRadius: BUYER_RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
    ...BUYER_SHADOWS.cardRaised,
  },
  placeBtnDisabled: {
    backgroundColor: '#98A49D',
  },
  placeBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
});
