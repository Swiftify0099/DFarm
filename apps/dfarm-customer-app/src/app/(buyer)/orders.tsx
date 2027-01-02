import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BuyerArrowRightIcon,
  BuyerOrdersDocIcon,
  BuyerSettingsIcon,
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
  type BuyerSellerOrderRecord,
} from '../../features/buyer/buyerApi';
import { useBuyerCartStore } from '../../features/buyer/buyerCartStore';
import {
  ONGOING_ORDER_STATUSES,
  countOrderItems,
  formatOrderDate,
  formatOrderStatusLabel,
  formatPackUnit,
  formatPaymentStatusLabel,
  formatRupees,
  hasRealTrackingData,
  matchesOrderFilter,
  type BuyerOrderFilterTab,
} from '../../features/buyer/buyerFormat';
import { getBuyerProductImageSource } from '../../features/buyer/buyerMedia';

const CANCELLABLE_STATUSES = new Set(['PENDING_PAYMENT', 'PLACED', 'ACCEPTED', 'PREPARING']);

const FILTER_TABS: { key: BuyerOrderFilterTab; label: string }[] = [
  { key: 'ALL', label: 'All' },
  { key: 'ONGOING', label: 'Ongoing' },
  { key: 'DELIVERED', label: 'Delivered' },
  { key: 'CANCELLED', label: 'Cancelled' },
];

function statusStyle(status: string): { bg: string; fg: string } {
  const s = String(status || '').toUpperCase();
  if (s === 'DELIVERED') return { bg: BUYER_COLORS.sagePillBg, fg: BUYER_COLORS.sagePillText };
  if (s === 'CANCELLED' || s === 'REJECTED' || s === 'FAILED') {
    return { bg: BUYER_COLORS.errorBg, fg: BUYER_COLORS.errorText };
  }
  if (s === 'PENDING_PAYMENT') return { bg: BUYER_COLORS.amberBg, fg: BUYER_COLORS.amberText };
  return { bg: BUYER_COLORS.blueStatusBg, fg: BUYER_COLORS.blueStatusText };
}

export default function BuyerOrdersScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { checkoutRef } = useLocalSearchParams<{ checkoutRef?: string }>();
  const { session } = useAuth();
  const addItem = useBuyerCartStore((s) => s.addItem);

  const [filterTab, setFilterTab] = useState<BuyerOrderFilterTab>('ALL');
  const [selectedOrder, setSelectedOrder] = useState<BuyerSellerOrderRecord | null>(null);
  const [cancelTarget, setCancelTarget] = useState<BuyerSellerOrderRecord | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [banner, setBanner] = useState<string | null>(null);

  const checkoutsQuery = useQuery<BuyerCheckoutRecord[]>({
    queryKey: ['buyerCheckouts', session?.dairyId, session?.customerId],
    queryFn: () => buyerApi.listCheckouts(),
    enabled: Boolean(session?.token),
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!Array.isArray(data)) return false;
      const hasOngoing = data.some((group) =>
        (group.sellerOrders || []).some((ord) =>
          ONGOING_ORDER_STATUSES.has(String(ord.orderStatus || '').toUpperCase())
        )
      );
      return hasOngoing ? 15_000 : false;
    },
  });

  const refetchCheckouts = checkoutsQuery.refetch;
  useFocusEffect(
    useCallback(() => {
      if (session?.token) {
        void refetchCheckouts();
      }
    }, [session?.token, refetchCheckouts])
  );

  // Keep open order detail modal synchronized when background/manual refresh delivers status updates (e.g. DELIVERED)
  const checkoutsData = checkoutsQuery.data;
  useEffect(() => {
    if (!selectedOrder || !checkoutsData) return;
    for (const group of checkoutsData) {
      const updated: BuyerSellerOrderRecord | undefined = (group.sellerOrders || []).find(
        (ord: BuyerSellerOrderRecord) => ord.id === selectedOrder.id
      );
      if (updated && updated !== selectedOrder) {
        if (
          updated.orderStatus !== selectedOrder.orderStatus ||
          updated.paymentStatus !== selectedOrder.paymentStatus ||
          updated.timeline.length !== selectedOrder.timeline.length ||
          updated.deliveryAssigneeName !== selectedOrder.deliveryAssigneeName
        ) {
          setSelectedOrder(updated);
        }
        return;
      }
    }
  }, [checkoutsData, selectedOrder]);

  const cancelMutation = useMutation({
    mutationFn: (v: { orderId: string; reason: string }) =>
      buyerApi.cancelOrder(v.orderId, v.reason),
    onSuccess: (updated) => {
      setCancelTarget(null);
      setSelectedOrder(null);
      setCancelReason('');
      setBanner(`Order ${updated.orderNumber} cancelled. Tracked stock has been restored.`);
      qc.invalidateQueries({ queryKey: ['buyerCheckouts'] });
      qc.invalidateQueries({ queryKey: ['buyerNotifications'] });
    },
    onError: (err: any) => {
      setBanner(err?.response?.data?.error?.message || err?.message || 'Unable to cancel order.');
    },
  });

  const handleReorder = async (order: BuyerSellerOrderRecord) => {
    let added = 0;
    let skipped = 0;
    for (const line of order.items) {
      try {
        const live = await buyerApi.getProductDetail(line.sourceType, line.productId);
        const res = addItem(live, Math.max(1, Math.floor(line.quantity)));
        if (res.ok) added++;
        else skipped++;
      } catch {
        skipped++;
      }
    }
    setSelectedOrder(null);
    if (added > 0) {
      setBanner(
        skipped > 0
          ? `Added ${added} item(s) to cart (${skipped} currently unavailable).`
          : `Added ${added} item(s) to cart with latest prices.`
      );
      router.push('/(buyer)/cart' as any);
    } else {
      setBanner('None of the items in this order are currently available to reorder.');
    }
  };

  const filteredGroups = useMemo<
    { checkout: BuyerCheckoutRecord['checkout']; orders: BuyerSellerOrderRecord[]; totalSplit: number }[]
  >(() => {
    const raw = checkoutsQuery.data || [];
    const results: {
      checkout: BuyerCheckoutRecord['checkout'];
      orders: BuyerSellerOrderRecord[];
      totalSplit: number;
    }[] = [];
    for (const group of raw) {
      const matching = (group.sellerOrders || []).filter((ord) =>
        matchesOrderFilter(ord.orderStatus, filterTab)
      );
      if (matching.length > 0) {
        results.push({
          checkout: group.checkout,
          orders: matching,
          totalSplit: group.sellerOrders.length,
        });
      }
    }
    return results;
  }, [checkoutsQuery.data, filterTab]);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <BuyerScreenHeader
        title="My Orders"
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/(buyer)' as any))}
        rightElement={
          <Pressable
            onPress={() => router.push('/(buyer)/subscriptions' as any)}
            hitSlop={8}
            style={styles.headerAction}
            accessibilityRole="button"
            accessibilityLabel="Subscriptions"
          >
            <BuyerSettingsIcon size={21} color={BUYER_COLORS.ink} />
          </Pressable>
        }
      />

      {/* Filter Tabs */}
      <View style={styles.tabsWrap}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsRow}
        >
          {FILTER_TABS.map((tab) => {
            const active = filterTab === tab.key;
            return (
              <Pressable
                key={tab.key}
                onPress={() => setFilterTab(tab.key)}
                style={[styles.tabPill, active && styles.tabPillActive]}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
              >
                <Text style={[styles.tabText, active && styles.tabTextActive]}>{tab.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={checkoutsQuery.isRefetching && !checkoutsQuery.isLoading}
            onRefresh={() => {
              void checkoutsQuery.refetch();
            }}
            tintColor={BUYER_COLORS.forest}
            colors={[BUYER_COLORS.forest]}
          />
        }
      >
        {checkoutRef ? (
          (() => {
            const matched = (checkoutsQuery.data || []).find(
              (g) => g.checkout.checkoutRef === checkoutRef
            );
            const cs = String(matched?.checkout.checkoutStatus || '').toUpperCase();
            const isPendingPay = cs === 'PENDING_PAYMENT';
            const isFailedPay = cs === 'PAYMENT_FAILED';
            return (
              <View
                style={[
                  styles.confirmBanner,
                  isPendingPay && {
                    backgroundColor: BUYER_COLORS.amberBg,
                    borderColor: BUYER_COLORS.amberBorder,
                  },
                  isFailedPay && {
                    backgroundColor: BUYER_COLORS.errorBg,
                    borderColor: BUYER_COLORS.errorBorder,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.confirmTitle,
                    isPendingPay && { color: BUYER_COLORS.amberText },
                    isFailedPay && { color: BUYER_COLORS.errorText },
                  ]}
                >
                  {isPendingPay
                    ? `Checkout ${checkoutRef} awaiting payment`
                    : isFailedPay
                      ? `Checkout ${checkoutRef} payment failed`
                      : `Checkout ${checkoutRef} placed`}
                </Text>
                <Text
                  style={[
                    styles.confirmSub,
                    isPendingPay && { color: BUYER_COLORS.amberText },
                    isFailedPay && { color: BUYER_COLORS.errorText },
                  ]}
                >
                  {isPendingPay
                    ? 'Order fulfilment starts after payment verification.'
                    : isFailedPay
                      ? 'Payment was not completed. Review details below before retrying.'
                      : 'Each seller fulfils their order independently below.'}
                </Text>
              </View>
            );
          })()
        ) : null}

        {banner ? (
          <View style={styles.noticeBanner}>
            <Text style={styles.noticeText}>{banner}</Text>
            <Pressable onPress={() => setBanner(null)} hitSlop={8}>
              <Text style={styles.noticeDismiss}>OK</Text>
            </Pressable>
          </View>
        ) : null}

        {checkoutsQuery.isLoading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={BUYER_COLORS.forest} />
          </View>
        ) : checkoutsQuery.isError ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>Could not load orders</Text>
            <Text style={styles.emptyDesc}>Please check your connection and try again.</Text>
            <Pressable onPress={() => checkoutsQuery.refetch()} style={styles.primaryBtn}>
              <Text style={styles.primaryBtnText}>Retry</Text>
            </Pressable>
          </View>
        ) : filteredGroups.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconCircle}>
              <BuyerOrdersDocIcon size={28} color={BUYER_COLORS.forest} />
            </View>
            <Text style={styles.emptyTitle}>
              {filterTab === 'ALL'
                ? 'No orders placed yet'
                : `No ${filterTab.toLowerCase()} orders`}
            </Text>
            <Text style={styles.emptyDesc}>
              {filterTab === 'ALL'
                ? 'Order fresh Dairy Milk, Dairy Store items, or DFarm Central Store products to track status updates here.'
                : 'Switch tabs to view your other DFarm orders.'}
            </Text>
            {filterTab === 'ALL' ? (
              <Pressable
                onPress={() => router.push('/(buyer)/explore' as any)}
                style={styles.primaryBtn}
              >
                <Text style={styles.primaryBtnText}>Browse Products</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          filteredGroups.map((group) => (
            <View key={group.checkout.id} style={styles.checkoutGroup}>
              {group.totalSplit > 1 ? (
                <View style={styles.splitNotice}>
                  <Text style={styles.splitNoticeText}>
                    Checkout {group.checkout.checkoutRef} • Split into {group.totalSplit} seller orders
                  </Text>
                </View>
              ) : null}

              {group.orders.map((ord) => {
                const pill = statusStyle(ord.orderStatus);
                const itemCount = countOrderItems(ord);
                const canTrack = hasRealTrackingData(ord);
                const visibleItems = (ord.items || []).slice(0, 4);
                const extraCount = Math.max(0, (ord.items || []).length - 4);

                return (
                  <View key={ord.id} style={styles.orderCard}>
                    <View style={styles.orderTopRow}>
                      <Text style={styles.orderId} numberOfLines={1}>
                        Order #{ord.orderNumber}
                      </Text>
                      <View style={[styles.statusPill, { backgroundColor: pill.bg }]}>
                        <Text style={[styles.statusPillText, { color: pill.fg }]}>
                          {formatOrderStatusLabel(ord.orderStatus)}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.metaRow}>
                      <Text style={styles.orderDate}>{formatOrderDate(ord.createdAt)}</Text>
                      <View style={styles.sellerMini}>
                        <BuyerSellerEmblem ownershipType={ord.sellerType} size={16} />
                        <Text style={styles.sellerMiniText} numberOfLines={1}>
                          {ord.sellerName}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.thumbStrip}>
                      {visibleItems.map((line) => (
                        <View
                          key={line.id}
                          style={[
                            styles.thumbBox,
                            line.sourceType === 'DAIRY_MILK' && styles.milkThumbBox,
                          ]}
                        >
                          <Image
                            source={getBuyerProductImageSource({
                              name: line.productName,
                              ownershipType: line.sourceType,
                            })}
                            style={styles.thumbImg}
                            resizeMode={line.sourceType === 'DAIRY_MILK' ? 'contain' : 'cover'}
                          />
                        </View>
                      ))}
                      {extraCount > 0 ? (
                        <View style={styles.thumbMore}>
                          <Text style={styles.thumbMoreText}>+{extraCount}</Text>
                        </View>
                      ) : null}
                    </View>

                    <View style={styles.orderFooterRow}>
                      <Text style={styles.orderSummary}>
                        {itemCount} {itemCount === 1 ? 'item' : 'items'} •{' '}
                        {formatRupees(ord.totalAmount)}
                      </Text>
                      <Pressable
                        onPress={() => setSelectedOrder(ord)}
                        style={styles.actionLinkRow}
                        hitSlop={8}
                        accessibilityRole="button"
                      >
                        <Text style={styles.actionLinkText}>
                          {canTrack ? 'Track Order' : 'View Details'}
                        </Text>
                        <BuyerArrowRightIcon size={14} color={BUYER_COLORS.forest} />
                      </Pressable>
                    </View>
                  </View>
                );
              })}
            </View>
          ))
        )}
      </ScrollView>

      {/* Order Details / Tracking Timeline Modal */}
      <Modal
        visible={Boolean(selectedOrder)}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedOrder(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            {selectedOrder ? (
              <>
                <View style={styles.modalHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.modalTitle}>Order #{selectedOrder.orderNumber}</Text>
                    <Text style={styles.modalSub}>{selectedOrder.sellerName}</Text>
                  </View>
                  <View
                    style={[
                      styles.statusPill,
                      { backgroundColor: statusStyle(selectedOrder.orderStatus).bg },
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusPillText,
                        { color: statusStyle(selectedOrder.orderStatus).fg },
                      ]}
                    >
                      {formatOrderStatusLabel(selectedOrder.orderStatus)}
                    </Text>
                  </View>
                </View>

                <ScrollView
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={styles.modalBody}
                >
                  <View style={styles.detailCard}>
                    <Text style={styles.detailLabel}>Order Info</Text>
                    <Text style={styles.detailText}>
                      Placed: {formatOrderDate(selectedOrder.createdAt)}
                    </Text>
                    <Text style={styles.detailText}>
                      Payment: {selectedOrder.paymentMethod} • {formatPaymentStatusLabel(selectedOrder.paymentStatus)}
                    </Text>
                    {selectedOrder.deliverySlotLabel ? (
                      <Text style={styles.detailText}>Slot: {selectedOrder.deliverySlotLabel}</Text>
                    ) : null}
                    {selectedOrder.deliveryAssigneeName ? (
                      <Text style={styles.detailText}>
                        Assigned Delivery: {selectedOrder.deliveryAssigneeName}
                      </Text>
                    ) : null}
                  </View>

                  <View style={styles.detailCard}>
                    <Text style={styles.detailLabel}>Items</Text>
                    {selectedOrder.items.map((line) => (
                      <View key={line.id} style={styles.modalLine}>
                        <Text style={styles.modalLineName}>
                          {line.quantity} × {line.productName}{' '}
                          {formatPackUnit(line.packSize, line.unit)}
                        </Text>
                        <Text style={styles.modalLinePrice}>{formatRupees(line.lineTotal)}</Text>
                      </View>
                    ))}
                    <View style={styles.modalDivider} />
                    <View style={styles.modalLine}>
                      <Text style={styles.modalTotalLabel}>Order Total</Text>
                      <Text style={styles.modalTotalVal}>
                        {formatRupees(selectedOrder.totalAmount)}
                      </Text>
                    </View>
                  </View>

                  {selectedOrder.refunds.length > 0 ? (
                    <View style={styles.refundBox}>
                      {selectedOrder.refunds.map((r) => (
                        <Text key={r.id} style={styles.refundText}>
                          Refund {r.refundRef}: {formatRupees(r.amount)} — {r.status}
                        </Text>
                      ))}
                    </View>
                  ) : null}

                  {selectedOrder.timeline.length > 0 ? (
                    <View style={styles.detailCard}>
                      <Text style={styles.detailLabel}>Status Timeline</Text>
                      {selectedOrder.timeline.map((evt) => (
                        <View key={evt.id} style={styles.timelineRow}>
                          <View style={styles.timelineDot} />
                          <View style={{ flex: 1 }}>
                            <Text style={styles.timelineStatus}>
                              {formatOrderStatusLabel(evt.newStatus)}
                            </Text>
                            <Text style={styles.timelineMeta}>
                              {formatOrderDate(evt.createdAt)} • {evt.actorRole || evt.actorType}
                              {evt.reason ? ` — ${evt.reason}` : ''}
                            </Text>
                          </View>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </ScrollView>

                <View style={styles.modalActions}>
                  <Pressable
                    onPress={() => setSelectedOrder(null)}
                    style={styles.outlineBtn}
                  >
                    <Text style={styles.outlineBtnText}>Close</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => handleReorder(selectedOrder)}
                    style={styles.primaryModalBtn}
                  >
                    <Text style={styles.primaryBtnText}>Reorder</Text>
                  </Pressable>
                  {CANCELLABLE_STATUSES.has(selectedOrder.orderStatus) ? (
                    <Pressable
                      onPress={() => {
                        setCancelTarget(selectedOrder);
                        setCancelReason('');
                      }}
                      style={styles.dangerBtn}
                    >
                      <Text style={styles.dangerBtnText}>Cancel</Text>
                    </Pressable>
                  ) : null}
                </View>
              </>
            ) : null}
          </View>
        </View>
      </Modal>

      {/* Cancel Order Modal */}
      <Modal
        visible={Boolean(cancelTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setCancelTarget(null)}
      >
        <View style={styles.cancelBackdrop}>
          <View style={styles.cancelCard}>
            <Text style={styles.modalTitle}>Cancel #{cancelTarget?.orderNumber}</Text>
            <Text style={styles.emptyDesc}>
              Only this seller order will be cancelled. Sibling orders from other sellers stay active.
            </Text>
            <TextInput
              style={styles.input}
              placeholder="Optional reason (e.g., Ordered by mistake)"
              placeholderTextColor={BUYER_COLORS.muted}
              value={cancelReason}
              onChangeText={setCancelReason}
            />
            <View style={styles.modalActions}>
              <Pressable onPress={() => setCancelTarget(null)} style={styles.outlineBtn}>
                <Text style={styles.outlineBtnText}>Keep Order</Text>
              </Pressable>
              <Pressable
                disabled={cancelMutation.isPending}
                onPress={() =>
                  cancelTarget &&
                  cancelMutation.mutate({
                    orderId: cancelTarget.id,
                    reason: cancelReason.trim() || 'Cancelled by buyer',
                  })
                }
                style={styles.dangerBtn}
              >
                <Text style={styles.dangerBtnText}>
                  {cancelMutation.isPending ? 'Cancelling…' : 'Confirm Cancel'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: BUYER_COLORS.ivory,
  },
  headerAction: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabsWrap: {
    paddingBottom: 10,
  },
  tabsRow: {
    paddingHorizontal: BUYER_SPACING.screenX,
    gap: 8,
  },
  tabPill: {
    paddingHorizontal: 15,
    height: 34,
    borderRadius: BUYER_RADIUS.pill,
    backgroundColor: BUYER_COLORS.paper,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabPillActive: {
    backgroundColor: BUYER_COLORS.forest,
    borderColor: BUYER_COLORS.forest,
  },
  tabText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: BUYER_COLORS.ink,
  },
  tabTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  content: {
    paddingHorizontal: BUYER_SPACING.screenX,
    paddingBottom: 24,
    gap: 12,
  },
  confirmBanner: {
    backgroundColor: BUYER_COLORS.sagePillBg,
    borderWidth: 1,
    borderColor: '#C5E0C9',
    borderRadius: BUYER_RADIUS.md,
    padding: 12,
    gap: 2,
  },
  confirmTitle: { fontSize: 13.5, fontWeight: '700', color: BUYER_COLORS.forest },
  confirmSub: { fontSize: 12, color: BUYER_COLORS.sagePillText },
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: BUYER_COLORS.sageSoftBg,
    borderRadius: BUYER_RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 8,
  },
  noticeText: { flex: 1, fontSize: 12, fontWeight: '600', color: BUYER_COLORS.forest },
  noticeDismiss: { fontSize: 12, fontWeight: '800', color: BUYER_COLORS.forest },
  center: { paddingVertical: 60, alignItems: 'center' },
  emptyCard: {
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: BUYER_RADIUS.lg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    padding: 26,
    alignItems: 'center',
    gap: 10,
    ...BUYER_SHADOWS.card,
  },
  emptyIconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: BUYER_COLORS.sageSoftBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { fontSize: 16.5, fontWeight: '700', color: BUYER_COLORS.ink },
  emptyDesc: { fontSize: 12.5, color: BUYER_COLORS.muted, textAlign: 'center', lineHeight: 18 },
  primaryBtn: {
    marginTop: 4,
    backgroundColor: BUYER_COLORS.forest,
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: BUYER_RADIUS.pill,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  checkoutGroup: {
    gap: 8,
  },
  splitNotice: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: BUYER_RADIUS.sm,
    backgroundColor: BUYER_COLORS.amberBg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.amberBorder,
    alignSelf: 'flex-start',
  },
  splitNoticeText: {
    fontSize: 11,
    fontWeight: '700',
    color: BUYER_COLORS.amberText,
  },
  orderCard: {
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: BUYER_RADIUS.lg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    padding: 14,
    gap: 10,
    ...BUYER_SHADOWS.card,
  },
  orderTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  orderId: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '800',
    color: BUYER_COLORS.ink,
    letterSpacing: -0.2,
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: BUYER_RADIUS.pill,
  },
  statusPillText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: -4,
  },
  orderDate: {
    fontSize: 11.5,
    color: BUYER_COLORS.muted,
    fontWeight: '500',
  },
  sellerMini: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    maxWidth: '48%',
  },
  sellerMiniText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: BUYER_COLORS.inkMuted,
  },
  thumbStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  thumbBox: {
    width: 56,
    height: 56,
    borderRadius: 11,
    backgroundColor: BUYER_COLORS.ivorySoft,
    borderWidth: 1,
    borderColor: BUYER_COLORS.lineSoft,
    overflow: 'hidden',
  },
  milkThumbBox: {
    backgroundColor: '#F3F1E8',
    padding: 2,
  },
  thumbImg: {
    width: '100%',
    height: '100%',
  },
  thumbMore: {
    width: 44,
    height: 56,
    borderRadius: 11,
    backgroundColor: BUYER_COLORS.sageSoftBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbMoreText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: BUYER_COLORS.forest,
  },
  orderFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  orderSummary: {
    fontSize: 13,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
  },
  actionLinkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  actionLinkText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: BUYER_COLORS.forest,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(20, 35, 29, 0.48)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    maxHeight: '84%',
    backgroundColor: BUYER_COLORS.paper,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 18,
    paddingBottom: 24,
    gap: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  modalTitle: { fontSize: 17, fontWeight: '800', color: BUYER_COLORS.ink },
  modalSub: { fontSize: 12.5, color: BUYER_COLORS.muted },
  modalBody: { gap: 10 },
  detailCard: {
    backgroundColor: BUYER_COLORS.ivorySoft,
    borderRadius: BUYER_RADIUS.md,
    borderWidth: 1,
    borderColor: BUYER_COLORS.lineSoft,
    padding: 12,
    gap: 5,
  },
  detailLabel: { fontSize: 12, fontWeight: '700', color: BUYER_COLORS.forest, marginBottom: 2 },
  detailText: { fontSize: 12.5, color: BUYER_COLORS.ink },
  modalLine: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  modalLineName: { flex: 1, fontSize: 12.5, color: BUYER_COLORS.ink },
  modalLinePrice: { fontSize: 12.5, fontWeight: '700', color: BUYER_COLORS.ink },
  modalDivider: { height: 1, backgroundColor: BUYER_COLORS.divider, marginVertical: 4 },
  modalTotalLabel: { fontSize: 13.5, fontWeight: '700', color: BUYER_COLORS.ink },
  modalTotalVal: { fontSize: 14.5, fontWeight: '800', color: BUYER_COLORS.forest },
  refundBox: {
    backgroundColor: BUYER_COLORS.amberBg,
    borderRadius: BUYER_RADIUS.sm,
    padding: 10,
  },
  refundText: { fontSize: 12, fontWeight: '600', color: BUYER_COLORS.amberText },
  timelineRow: { flexDirection: 'row', gap: 9, alignItems: 'flex-start', paddingVertical: 2 },
  timelineDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: BUYER_COLORS.forest,
    marginTop: 5,
  },
  timelineStatus: { fontSize: 12.5, fontWeight: '700', color: BUYER_COLORS.ink },
  timelineMeta: { fontSize: 11, color: BUYER_COLORS.muted },
  modalActions: {
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'flex-end',
  },
  outlineBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: BUYER_RADIUS.pill,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    backgroundColor: BUYER_COLORS.ivory,
  },
  outlineBtnText: { fontSize: 12.5, fontWeight: '700', color: BUYER_COLORS.ink },
  primaryModalBtn: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: BUYER_RADIUS.pill,
    backgroundColor: BUYER_COLORS.forest,
  },
  dangerBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: BUYER_RADIUS.pill,
    backgroundColor: BUYER_COLORS.errorBg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.errorBorder,
  },
  dangerBtnText: { fontSize: 12.5, fontWeight: '700', color: BUYER_COLORS.errorText },
  cancelBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(20, 35, 29, 0.48)',
    justifyContent: 'center',
    padding: 20,
  },
  cancelCard: {
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: BUYER_RADIUS.lg,
    padding: 18,
    gap: 10,
  },
  input: {
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    borderRadius: BUYER_RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: BUYER_COLORS.ivorySoft,
    color: BUYER_COLORS.ink,
    fontSize: 13.5,
  },
});
