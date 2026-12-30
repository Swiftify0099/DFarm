import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ClayBadge,
  ClayButton,
  ClayCard,
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
} from '../../design-system';
import { useAuth } from '../../features/auth/useAuth';
import { buyerApi, type BuyerSellerOrderRecord } from '../../features/buyer/buyerApi';
import { useBuyerCartStore } from '../../features/buyer/buyerCartStore';

const CANCELLABLE_STATUSES = new Set(['PENDING_PAYMENT', 'PLACED', 'ACCEPTED', 'PREPARING']);

function badgeVariantForStatus(status: string): 'forest' | 'sage' | 'brass' | 'error' {
  if (status === 'DELIVERED' || status === 'PAID' || status === 'COD_COLLECTED') return 'forest';
  if (status === 'CANCELLED' || status === 'REJECTED' || status === 'FAILED') return 'error';
  if (status === 'PENDING_PAYMENT' || status === 'PLACED') return 'brass';
  return 'sage';
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

export default function BuyerOrdersScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { checkoutRef } = useLocalSearchParams<{ checkoutRef?: string }>();
  const { session } = useAuth();
  const addItem = useBuyerCartStore((s) => s.addItem);

  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<BuyerSellerOrderRecord | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [banner, setBanner] = useState<string | null>(null);

  const checkoutsQuery = useQuery({
    queryKey: ['buyerCheckouts', session?.dairyId, session?.customerId],
    queryFn: () => buyerApi.listCheckouts(),
    enabled: Boolean(session?.token),
  });

  const cancelMutation = useMutation({
    mutationFn: (v: { orderId: string; reason: string }) =>
      buyerApi.cancelOrder(v.orderId, v.reason),
    onSuccess: (updated) => {
      setCancelTarget(null);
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

  const checkouts = checkoutsQuery.data || [];

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <Text style={styles.title}>My Orders</Text>
        <Pressable onPress={() => router.push('/(buyer)/subscriptions' as any)} style={styles.subBtn}>
          <Text style={styles.subBtnText}>Subscriptions</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {checkoutRef && (
          <ClayCard variant="raised" style={styles.confirmCard}>
            <ClayBadge label="Order Placed" variant="forest" />
            <Text style={styles.bodyBold}>Checkout {checkoutRef} confirmed by server.</Text>
            <Text style={styles.muted}>Each seller fulfils their order independently below.</Text>
          </ClayCard>
        )}

        {banner && (
          <ClayCard variant="inset" style={styles.noticeCard}>
            <Text style={styles.bodySm}>{banner}</Text>
            <Pressable onPress={() => setBanner(null)}>
              <Text style={styles.link}>Dismiss</Text>
            </Pressable>
          </ClayCard>
        )}

        {checkoutsQuery.isLoading ? (
          <ActivityIndicator size="large" color={DFARM_COLORS.forest} />
        ) : checkoutsQuery.isError ? (
          <ClayCard variant="raised" style={styles.emptyCard}>
            <Text style={styles.heading}>Could not load orders</Text>
            <ClayButton title="Retry" variant="secondary" size="sm" onPress={() => checkoutsQuery.refetch()} />
          </ClayCard>
        ) : checkouts.length === 0 ? (
          <ClayCard variant="raised" style={styles.emptyCard}>
            <Text style={styles.emoji}>📦</Text>
            <ClayBadge label="No Orders Yet" variant="brass" />
            <Text style={styles.heading}>No orders placed yet</Text>
            <Text style={styles.muted}>
              Order fresh Dairy Milk, Dairy Store items, or DFarm Central Store products to track each seller’s status timeline here.
            </Text>
            <ClayButton
              title="Browse Products"
              variant="primary"
              size="md"
              onPress={() => router.push('/(buyer)/explore' as any)}
            />
          </ClayCard>
        ) : (
          checkouts.map((group) => (
            <View key={group.checkout.id} style={styles.checkoutWrap}>
              <View style={styles.checkoutHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.checkoutRef}>{group.checkout.checkoutRef}</Text>
                  <Text style={styles.tiny}>
                    {formatDateTime(group.checkout.createdAt)} · ₹{group.checkout.grandTotal.toFixed(2)} ({group.checkout.paymentMethod})
                  </Text>
                </View>
                <ClayBadge
                  label={group.checkout.checkoutStatus}
                  variant={badgeVariantForStatus(group.checkout.checkoutStatus)}
                />
              </View>

              {group.sellerOrders.map((ord) => {
                const expanded = expandedOrderId === ord.id;
                return (
                  <ClayCard key={ord.id} variant="raised" style={styles.orderCard}>
                    <View style={styles.rowBetween}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.bodyBold}>{ord.orderNumber}</Text>
                        <Text style={styles.tiny}>
                          {ord.sellerName} ({ord.sellerType === 'DFARM_STORE' ? 'DFarm Central Store' : 'Dairy'})
                        </Text>
                      </View>
                      <ClayBadge label={ord.orderStatus} variant={badgeVariantForStatus(ord.orderStatus)} />
                    </View>

                    <View style={styles.rowBetween}>
                      <Text style={styles.tiny}>
                        Payment: {ord.paymentMethod} · {ord.paymentStatus}
                      </Text>
                      <Text style={styles.bodyBold}>₹{ord.totalAmount.toFixed(2)}</Text>
                    </View>

                    {ord.deliverySlotLabel && (
                      <Text style={styles.tiny}>Slot: {ord.deliverySlotLabel}</Text>
                    )}

                    {ord.items.map((item) => (
                      <View key={item.id} style={styles.itemRow}>
                        <Text style={styles.bodySm}>
                          {item.quantity} × {item.productName} ({item.packSize || item.unit})
                        </Text>
                        <Text style={styles.bodySmBold}>₹{item.lineTotal.toFixed(2)}</Text>
                      </View>
                    ))}

                    {ord.refunds.length > 0 && (
                      <View style={styles.refundBox}>
                        {ord.refunds.map((r) => (
                          <Text key={r.id} style={styles.tiny}>
                            Refund {r.refundRef}: ₹{r.amount.toFixed(2)} — {r.status}
                          </Text>
                        ))}
                      </View>
                    )}

                    {expanded && (
                      <View style={styles.timelineBox}>
                        <Text style={styles.label}>Fulfilment Status Timeline</Text>
                        {ord.timeline.map((evt) => (
                          <View key={evt.id} style={styles.timelineRow}>
                            <View style={styles.timelineDot} />
                            <View style={{ flex: 1 }}>
                              <Text style={styles.bodySmBold}>{evt.newStatus}</Text>
                              <Text style={styles.tiny}>
                                {formatDateTime(evt.createdAt)} · {evt.actorRole || evt.actorType}
                                {evt.reason ? ` — ${evt.reason}` : ''}
                              </Text>
                            </View>
                          </View>
                        ))}
                      </View>
                    )}

                    <View style={styles.actionsRow}>
                      <ClayButton
                        title={expanded ? 'Hide Timeline' : 'Status Timeline'}
                        variant="secondary"
                        size="sm"
                        onPress={() => setExpandedOrderId(expanded ? null : ord.id)}
                      />
                      <ClayButton
                        title="Reorder"
                        variant="secondary"
                        size="sm"
                        onPress={() => handleReorder(ord)}
                      />
                      {CANCELLABLE_STATUSES.has(ord.orderStatus) && (
                        <ClayButton
                          title="Cancel"
                          variant="danger"
                          size="sm"
                          onPress={() => {
                            setCancelTarget(ord);
                            setCancelReason('');
                          }}
                        />
                      )}
                    </View>
                  </ClayCard>
                );
              })}
            </View>
          ))
        )}
      </ScrollView>

      <Modal visible={Boolean(cancelTarget)} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <ClayCard variant="raised" style={styles.modalCard}>
            <Text style={styles.heading}>Cancel {cancelTarget?.orderNumber}</Text>
            <Text style={styles.muted}>
              Only this seller order will be cancelled. Sibling orders from other sellers stay active.
            </Text>
            <TextInput
              style={styles.input}
              placeholder="Optional reason (e.g., Ordered by mistake)"
              value={cancelReason}
              onChangeText={setCancelReason}
            />
            <View style={styles.actionsRow}>
              <ClayButton title="Keep Order" variant="secondary" size="sm" onPress={() => setCancelTarget(null)} />
              <ClayButton
                title={cancelMutation.isPending ? 'Cancelling…' : 'Confirm Cancel'}
                variant="danger"
                size="sm"
                disabled={cancelMutation.isPending}
                onPress={() =>
                  cancelTarget &&
                  cancelMutation.mutate({
                    orderId: cancelTarget.id,
                    reason: cancelReason.trim() || 'Cancelled by buyer',
                  })
                }
              />
            </View>
          </ClayCard>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: DFARM_COLORS.ivory },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: DFARM_COLORS.paper,
    borderBottomWidth: 1,
    borderBottomColor: DFARM_COLORS.line,
  },
  title: { ...DFARM_TYPOGRAPHY.h2, color: DFARM_COLORS.forest },
  subBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    borderColor: DFARM_COLORS.forest,
    backgroundColor: DFARM_COLORS.ivory,
  },
  subBtnText: { fontSize: 12, fontWeight: '800', color: DFARM_COLORS.forest },
  content: { padding: 14, paddingBottom: 110, gap: 14 },
  confirmCard: { padding: 14, gap: 4, borderColor: DFARM_COLORS.forest },
  noticeCard: { padding: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  emptyCard: { padding: 20, alignItems: 'center', gap: 10 },
  checkoutWrap: { gap: 8 },
  checkoutHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  checkoutRef: { fontSize: 13, fontWeight: '900', color: DFARM_COLORS.forest },
  orderCard: { padding: 14, gap: 8 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  bodyBold: { ...DFARM_TYPOGRAPHY.bodyMd, fontWeight: '700', color: DFARM_COLORS.ink },
  bodySm: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.ink, flex: 1 },
  bodySmBold: { ...DFARM_TYPOGRAPHY.bodySm, fontWeight: '700', color: DFARM_COLORS.forest },
  tiny: { fontSize: 11, color: DFARM_COLORS.muted, lineHeight: 16 },
  label: { ...DFARM_TYPOGRAPHY.bodySm, fontWeight: '800', color: DFARM_COLORS.forest },
  link: { fontSize: 12, fontWeight: '800', color: DFARM_COLORS.evergreen },
  heading: { ...DFARM_TYPOGRAPHY.h3, color: DFARM_COLORS.ink, textAlign: 'center' },
  muted: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.muted, lineHeight: 18 },
  emoji: { fontSize: 40 },
  itemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 3,
    borderBottomWidth: 1,
    borderBottomColor: DFARM_COLORS.rowDivider,
  },
  refundBox: {
    padding: 8,
    borderRadius: DFARM_RADIUS.md,
    backgroundColor: DFARM_COLORS.brassPale,
    borderWidth: 1,
    borderColor: DFARM_COLORS.brassBorder,
  },
  timelineBox: {
    padding: 10,
    borderRadius: DFARM_RADIUS.md,
    backgroundColor: DFARM_COLORS.ivory,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    gap: 6,
  },
  timelineRow: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  timelineDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginTop: 5,
    backgroundColor: DFARM_COLORS.forest,
  },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'flex-end' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: { padding: 16, gap: 10 },
  input: {
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    borderRadius: DFARM_RADIUS.md,
    padding: 10,
    backgroundColor: '#FFFFFF',
    color: DFARM_COLORS.ink,
  },
});
