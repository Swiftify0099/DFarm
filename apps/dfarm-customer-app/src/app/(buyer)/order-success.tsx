import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import {
  BuyerAlertCircleIcon,
  BuyerArrowRightIcon,
} from '../../components/buyer/BuyerIcons';
import { BuyerSellerEmblem } from '../../components/buyer/BuyerSellerEmblem';
import { OrderSuccessConfetti } from '../../components/buyer/OrderSuccessConfetti';
import {
  BUYER_COLORS,
  BUYER_RADIUS,
  BUYER_SHADOWS,
  BUYER_SPACING,
} from '../../components/buyer/buyerTheme';
import { DDFARM_PALETTE } from '../../design-system/theme';
import { useAuth } from '../../features/auth/useAuth';
import { buyerApi, type BuyerCheckoutRecord } from '../../features/buyer/buyerApi';
import {
  formatOrderDate,
  formatOrderStatusLabel,
  formatPackUnit,
  formatPaymentStatusLabel,
  formatRupees,
} from '../../features/buyer/buyerFormat';
import {
  isConfirmedOrderForCelebration,
  isFailedPaymentCheckout,
  isPendingPaymentCheckout,
  isValidPersistedCheckout,
  usePendingCheckoutStore,
} from '../../features/buyer/checkoutFlow';

export default function BuyerOrderSuccessScreen() {
  const router = useRouter();
  const { session } = useAuth();
  const params = useLocalSearchParams<{ checkoutId?: string; checkoutRef?: string }>();
  const checkoutIdParam = String(params.checkoutId || '').trim();
  const checkoutRefParam = String(params.checkoutRef || '').trim();

  const hasCelebrated = usePendingCheckoutStore((s) => s.hasCelebrated);
  const markCelebrated = usePendingCheckoutStore((s) => s.markCelebrated);
  const [alreadyCelebratedAtMount, setAlreadyCelebratedAtMount] = useState<boolean>(true);

  const checkoutQuery = useQuery<BuyerCheckoutRecord | null>({
    queryKey: ['buyerOrderSuccess', session?.dairyId, session?.customerId, checkoutIdParam, checkoutRefParam],
    queryFn: async () => {
      if (checkoutIdParam) {
        return buyerApi.getCheckoutDetail(checkoutIdParam);
      }
      if (checkoutRefParam) {
        const list = await buyerApi.listCheckouts();
        return list.find((c) => c.checkout.checkoutRef === checkoutRefParam) || null;
      }
      return null;
    },
    enabled: Boolean(session?.token && (checkoutIdParam || checkoutRefParam)),
    retry: 1,
    staleTime: 10000,
  });

  const record = checkoutQuery.data || null;
  const persisted = isValidPersistedCheckout(record);
  const persistedRef = persisted ? record.checkout.checkoutRef : '';

  useEffect(() => {
    if (!persistedRef) return;
    setAlreadyCelebratedAtMount(hasCelebrated(persistedRef));
  }, [persistedRef, hasCelebrated]);

  const handleCelebrationStarted = useCallback(
    (ref: string) => {
      markCelebrated(ref);
    },
    [markCelebrated]
  );

  const isConfirmed = persisted && isConfirmedOrderForCelebration(record);
  const isPendingPay = persisted && isPendingPaymentCheckout(record);
  const isFailedPay = persisted && isFailedPaymentCheckout(record);
  const shouldPlayConfetti = Boolean(isConfirmed && !alreadyCelebratedAtMount);

  const goToOrders = () => {
    router.replace({
      pathname: '/(buyer)/orders' as any,
      params: persistedRef ? { checkoutRef: persistedRef } : undefined,
    });
  };

  const goShopping = () => {
    router.replace('/(buyer)' as any);
  };

  if (checkoutQuery.isLoading) {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'left', 'right', 'bottom']}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={DDFARM_PALETTE.forest} />
          <Text style={styles.loadingText}>Verifying your persisted order…</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (checkoutQuery.isError || !persisted || isFailedPay) {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'left', 'right', 'bottom']}>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <View style={styles.statusHero}>
            <View style={styles.failCircle}>
              <BuyerAlertCircleIcon size={44} color={BUYER_COLORS.errorText} />
            </View>
            <Text style={styles.failTitle}>
              {isFailedPay ? 'Payment Failed' : 'Unable to Confirm Order'}
            </Text>
            <Text style={styles.subtitle}>
              {isFailedPay
                ? 'Your payment was not completed. Please check My Orders before placing a new order.'
                : 'We could not load this confirmed order from the server. Check My Orders to verify its status.'}
            </Text>
            {persistedRef ? (
              <View style={styles.refPill}>
                <Text style={styles.refPillText}>Ref: {persistedRef}</Text>
              </View>
            ) : null}
          </View>

          <View style={styles.actionsWrap}>
            {checkoutIdParam || checkoutRefParam ? (
              <Pressable
                onPress={() => checkoutQuery.refetch()}
                style={styles.secondaryBtn}
                accessibilityRole="button"
              >
                <Text style={styles.secondaryBtnText}>Refresh Order Status</Text>
              </Pressable>
            ) : null}
            <Pressable onPress={goToOrders} style={styles.primaryBtn} accessibilityRole="button">
              <Text style={styles.primaryBtnText}>View My Orders</Text>
            </Pressable>
            <Pressable onPress={goShopping} style={styles.ghostBtn} accessibilityRole="button">
              <Text style={styles.ghostBtnText}>Continue Shopping</Text>
            </Pressable>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const primaryOrderStatus = record.sellerOrders[0]?.orderStatus || record.checkout.checkoutStatus;
  const totalItemCount = record.sellerOrders.reduce(
    (acc, ord) => acc + ord.items.reduce((s, i) => s + Number(i.quantity || 0), 0),
    0
  );

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.statusHero}>
          {isConfirmed ? (
            <OrderSuccessConfetti
              shouldCelebrate={shouldPlayConfetti}
              checkoutRef={record.checkout.checkoutRef}
              onCelebrationStarted={handleCelebrationStarted}
            />
          ) : (
            <View style={styles.pendingCircle}>
              <Text style={styles.pendingGlyph}>◷</Text>
            </View>
          )}

          <View
            style={[
              styles.stateBadge,
              isConfirmed ? styles.stateBadgeOk : styles.stateBadgePending,
            ]}
          >
            <Text
              style={[
                styles.stateBadgeText,
                isConfirmed ? styles.stateBadgeTextOk : styles.stateBadgeTextPending,
              ]}
            >
              {isConfirmed ? 'CONFIRMED' : 'PAYMENT PENDING'}
            </Text>
          </View>

          <Text style={styles.heroTitle}>
            {isConfirmed ? 'Order Placed Successfully' : 'Order Created — Awaiting Payment'}
          </Text>
          <Text style={styles.subtitle}>
            {isConfirmed
              ? `Your order has been saved with ${record.sellerOrders.length} seller${record.sellerOrders.length > 1 ? 's' : ''} and is ready for fulfilment.`
              : 'Your order is reserved while payment verification completes. Celebration plays only after payment is confirmed.'}
          </Text>

          <View style={styles.refCard}>
            <Text style={styles.refLabel}>Checkout Reference</Text>
            <Text style={styles.refValue}>{record.checkout.checkoutRef}</Text>
            <Text style={styles.refDate}>{formatOrderDate(record.checkout.createdAt)}</Text>
          </View>
        </View>

        {/* Key Status Summary */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Order Summary</Text>
          <View style={styles.infoRow}>
            <Text style={styles.infoKey}>Final Payable Amount</Text>
            <Text style={styles.amountVal}>{formatRupees(record.checkout.grandTotal)}</Text>
          </View>
          <View style={styles.infoRow}>
            <Text style={styles.infoKey}>Payment Method</Text>
            <Text style={styles.infoVal}>
              {record.checkout.paymentMethod === 'COD' ? 'Cash on Delivery (COD)' : 'Online Payment'}
            </Text>
          </View>
          <View style={styles.infoRow}>
            <Text style={styles.infoKey}>Payment Status</Text>
            <View
              style={[
                styles.pill,
                record.checkout.paymentStatus === 'PAID' || record.checkout.paymentStatus === 'COD_COLLECTED'
                  ? styles.pillGreen
                  : styles.pillAmber,
              ]}
            >
              <Text
                style={[
                  styles.pillText,
                  record.checkout.paymentStatus === 'PAID' || record.checkout.paymentStatus === 'COD_COLLECTED'
                    ? styles.pillTextGreen
                    : styles.pillTextAmber,
                ]}
              >
                {formatPaymentStatusLabel(record.checkout.paymentStatus)}
              </Text>
            </View>
          </View>
          <View style={styles.infoRow}>
            <Text style={styles.infoKey}>Order Status</Text>
            <View style={[styles.pill, styles.pillForest]}>
              <Text style={styles.pillTextForest}>{formatOrderStatusLabel(primaryOrderStatus)}</Text>
            </View>
          </View>
          <View style={styles.infoRow}>
            <Text style={styles.infoKey}>Total Items</Text>
            <Text style={styles.infoVal}>
              {totalItemCount} {totalItemCount === 1 ? 'item' : 'items'}
            </Text>
          </View>
        </View>

        {/* Seller-wise Product Breakdown */}
        {record.sellerOrders.map((ord) => (
          <View key={ord.id} style={styles.card}>
            <View style={styles.sellerHeader}>
              <BuyerSellerEmblem ownershipType={ord.sellerType} size={26} />
              <View style={{ flex: 1 }}>
                <Text style={styles.sellerName} numberOfLines={1}>
                  {ord.sellerName}
                </Text>
                <Text style={styles.orderNum}>Order #{ord.orderNumber}</Text>
              </View>
              <View style={[styles.pill, styles.pillSage]}>
                <Text style={styles.pillTextGreen}>{formatOrderStatusLabel(ord.orderStatus)}</Text>
              </View>
            </View>

            <View style={styles.divider} />

            {ord.items.map((line) => (
              <View key={line.id} style={styles.lineRow}>
                <Text style={styles.lineName} numberOfLines={2}>
                  {line.quantity} × {line.productName} {formatPackUnit(line.packSize, line.unit)}
                </Text>
                <Text style={styles.linePrice}>{formatRupees(line.lineTotal)}</Text>
              </View>
            ))}

            {ord.deliveryCharge > 0 || ord.taxAmount > 0 ? (
              <View style={styles.metaFoot}>
                {ord.deliveryCharge > 0 ? (
                  <Text style={styles.metaText}>
                    Delivery: {formatRupees(ord.deliveryCharge)}
                  </Text>
                ) : null}
                {ord.taxAmount > 0 ? (
                  <Text style={styles.metaText}>Tax: {formatRupees(ord.taxAmount)}</Text>
                ) : null}
              </View>
            ) : null}

            <View style={styles.infoRow}>
              <Text style={styles.infoKey}>
                {ord.deliverySlotLabel ? `Slot: ${ord.deliverySlotLabel}` : 'Seller Order Total'}
              </Text>
              <Text style={styles.sellerTotal}>{formatRupees(ord.totalAmount)}</Text>
            </View>
          </View>
        ))}

        {/* Honest Note for COD vs Pending Online */}
        <View style={[styles.noteCard, isPendingPay ? styles.noteAmber : styles.noteSage]}>
          <Text style={[styles.noteText, isPendingPay ? styles.noteTextAmber : styles.noteTextSage]}>
            {isPendingPay
              ? 'Your online payment is still awaiting verified gateway confirmation. Stock is held temporarily until confirmation.'
              : record.checkout.paymentMethod === 'COD'
                ? 'Cash on Delivery selected — payment remains COD Pending until collected at delivery.'
                : 'Payment has been verified by the server.'}
          </Text>
        </View>

        <View style={styles.actionsWrap}>
          {isPendingPay ? (
            <Pressable
              onPress={() => checkoutQuery.refetch()}
              style={styles.secondaryBtn}
              accessibilityRole="button"
            >
              <Text style={styles.secondaryBtnText}>Check Payment Status</Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={goToOrders}
            style={styles.primaryBtn}
            accessibilityRole="button"
            accessibilityLabel="View My Orders"
          >
            <Text style={styles.primaryBtnText}>View My Orders</Text>
            <BuyerArrowRightIcon size={17} color="#FFFFFF" />
          </Pressable>
          <Pressable
            onPress={goShopping}
            style={styles.secondaryBtn}
            accessibilityRole="button"
            accessibilityLabel="Continue Shopping"
          >
            <Text style={styles.secondaryBtnText}>Continue Shopping</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: DDFARM_PALETTE.ivory,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: 24,
  },
  loadingText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: DDFARM_PALETTE.forest,
  },
  content: {
    paddingHorizontal: BUYER_SPACING.screenX,
    paddingTop: 18,
    paddingBottom: 32,
    gap: 14,
  },
  statusHero: {
    alignItems: 'center',
    paddingVertical: 10,
    gap: 10,
  },
  failCircle: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: BUYER_COLORS.errorBg,
    borderWidth: 2,
    borderColor: BUYER_COLORS.errorBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pendingCircle: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: BUYER_COLORS.amberBg,
    borderWidth: 2,
    borderColor: BUYER_COLORS.amberBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pendingGlyph: {
    fontSize: 36,
    color: BUYER_COLORS.amberText,
    fontWeight: '700',
  },
  stateBadge: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: BUYER_RADIUS.pill,
    borderWidth: 1,
  },
  stateBadgeOk: {
    backgroundColor: DDFARM_PALETTE.brassPale,
    borderColor: DDFARM_PALETTE.brassBorder,
  },
  stateBadgePending: {
    backgroundColor: BUYER_COLORS.amberBg,
    borderColor: BUYER_COLORS.amberBorder,
  },
  stateBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1,
  },
  stateBadgeTextOk: {
    color: DDFARM_PALETTE.brassInk,
  },
  stateBadgeTextPending: {
    color: BUYER_COLORS.amberText,
  },
  heroTitle: {
    fontSize: 23,
    fontWeight: '800',
    color: DDFARM_PALETTE.forest,
    textAlign: 'center',
    letterSpacing: -0.4,
  },
  failTitle: {
    fontSize: 21,
    fontWeight: '800',
    color: BUYER_COLORS.errorText,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 13,
    color: BUYER_COLORS.inkMuted,
    textAlign: 'center',
    lineHeight: 19,
    paddingHorizontal: 10,
  },
  refCard: {
    marginTop: 4,
    width: '100%',
    backgroundColor: '#FFFEFA',
    borderRadius: BUYER_RADIUS.lg,
    borderWidth: 1.5,
    borderColor: DDFARM_PALETTE.brassBorder,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    gap: 3,
    ...BUYER_SHADOWS.card,
  },
  refLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: DDFARM_PALETTE.brassInk,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  refValue: {
    fontSize: 18,
    fontWeight: '800',
    color: DDFARM_PALETTE.forest,
    letterSpacing: 0.4,
  },
  refDate: {
    fontSize: 11.5,
    color: BUYER_COLORS.muted,
    marginTop: 1,
  },
  refPill: {
    backgroundColor: BUYER_COLORS.paper,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    borderRadius: BUYER_RADIUS.pill,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  refPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
  },
  card: {
    backgroundColor: '#FFFEFA',
    borderRadius: BUYER_RADIUS.lg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    padding: 14,
    gap: 9,
    ...BUYER_SHADOWS.card,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: DDFARM_PALETTE.forest,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  infoKey: {
    fontSize: 12.5,
    color: BUYER_COLORS.inkMuted,
    fontWeight: '500',
    flex: 1,
  },
  infoVal: {
    fontSize: 13,
    color: BUYER_COLORS.ink,
    fontWeight: '700',
  },
  amountVal: {
    fontSize: 18,
    fontWeight: '800',
    color: DDFARM_PALETTE.forest,
  },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: BUYER_RADIUS.pill,
  },
  pillGreen: { backgroundColor: BUYER_COLORS.sagePillBg },
  pillSage: { backgroundColor: DDFARM_PALETTE.sageSoft },
  pillAmber: { backgroundColor: BUYER_COLORS.amberBg },
  pillForest: { backgroundColor: DDFARM_PALETTE.evergreen },
  pillText: { fontSize: 11, fontWeight: '700' },
  pillTextGreen: { color: BUYER_COLORS.sagePillText, fontSize: 11, fontWeight: '700' },
  pillTextAmber: { color: BUYER_COLORS.amberText },
  pillTextForest: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  sellerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  sellerName: {
    fontSize: 14,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
  },
  orderNum: {
    fontSize: 11.5,
    color: BUYER_COLORS.muted,
    fontWeight: '600',
  },
  divider: {
    height: 1,
    backgroundColor: BUYER_COLORS.divider,
  },
  lineRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  lineName: {
    flex: 1,
    fontSize: 12.5,
    color: BUYER_COLORS.ink,
  },
  linePrice: {
    fontSize: 13,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
  },
  metaFoot: {
    flexDirection: 'row',
    gap: 12,
  },
  metaText: {
    fontSize: 11,
    color: BUYER_COLORS.muted,
    fontWeight: '600',
  },
  sellerTotal: {
    fontSize: 14.5,
    fontWeight: '800',
    color: DDFARM_PALETTE.forest,
  },
  noteCard: {
    borderRadius: BUYER_RADIUS.md,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  noteSage: {
    backgroundColor: DDFARM_PALETTE.sageSoft,
    borderColor: DDFARM_PALETTE.successBorder,
  },
  noteAmber: {
    backgroundColor: BUYER_COLORS.amberBg,
    borderColor: BUYER_COLORS.amberBorder,
  },
  noteText: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
    textAlign: 'center',
  },
  noteTextSage: {
    color: DDFARM_PALETTE.forest,
  },
  noteTextAmber: {
    color: BUYER_COLORS.amberText,
  },
  actionsWrap: {
    gap: 10,
    marginTop: 4,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: DDFARM_PALETTE.forest,
    height: 50,
    borderRadius: BUYER_RADIUS.pill,
    ...BUYER_SHADOWS.cardRaised,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFEFA',
    borderWidth: 1.5,
    borderColor: DDFARM_PALETTE.evergreen,
    height: 48,
    borderRadius: BUYER_RADIUS.pill,
  },
  secondaryBtnText: {
    color: DDFARM_PALETTE.evergreen,
    fontSize: 14.5,
    fontWeight: '700',
  },
  ghostBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    height: 42,
  },
  ghostBtnText: {
    color: BUYER_COLORS.inkMuted,
    fontSize: 13.5,
    fontWeight: '700',
  },
});
