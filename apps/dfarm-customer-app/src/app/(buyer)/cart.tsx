import React, { useState } from 'react';
import {
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  ClayBadge,
  ClayButton,
  ClayCard,
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
} from '../../design-system';
import { buyerApi, resolveBuyerImageUrl } from '../../features/buyer/buyerApi';
import {
  computeCartSubtotal,
  groupCartBySeller,
  useBuyerCartStore,
} from '../../features/buyer/buyerCartStore';

export default function BuyerCartScreen() {
  const router = useRouter();
  const items = useBuyerCartStore((s) => s.items);
  const setQuantity = useBuyerCartStore((s) => s.setQuantity);
  const removeItem = useBuyerCartStore((s) => s.removeItem);
  const clearCart = useBuyerCartStore((s) => s.clearCart);
  const applyRefreshResults = useBuyerCartStore((s) => s.applyRefreshResults);
  const lastRefreshedAt = useBuyerCartStore((s) => s.lastRefreshedAt);

  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const groups = groupCartBySeller(items);
  const itemSubtotal = computeCartSubtotal(items);
  const hasUnavailable = items.some((i) => !i.isAvailable);

  const handleRefreshPrices = async () => {
    if (items.length === 0) return;
    setRefreshing(true);
    setNotice(null);
    try {
      const res = await buyerApi.refreshCart(
        items.map((i) => ({
          ownershipType: i.ownershipType,
          productId: i.productId,
          expectedUnitPrice: i.unitPrice,
        }))
      );
      const outcome = applyRefreshResults(res.results, res.refreshedAt);
      setNotice(
        outcome.hasChanges
          ? `${outcome.changedCount} item(s) updated based on latest price or availability.`
          : 'All cart prices and availability are up to date.'
      );
    } catch (err: any) {
      setNotice(err?.message || 'Unable to refresh catalogue prices right now.');
    } finally {
      setRefreshing(false);
    }
  };

  const confirmClear = () => {
    Alert.alert('Clear Cart', 'Remove all items from your cart?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => clearCart() },
    ]);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <Text style={styles.title}>Your Cart</Text>
        {items.length > 0 ? (
          <View style={styles.headerActions}>
            <Pressable onPress={handleRefreshPrices} disabled={refreshing} style={styles.pillBtn}>
              <Text style={styles.pillText}>{refreshing ? 'Refreshing...' : 'Refresh Prices'}</Text>
            </Pressable>
            <Pressable onPress={confirmClear} style={styles.clearBtn}>
              <Text style={styles.clearText}>Clear</Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      {items.length === 0 ? (
        <View style={styles.emptyWrap}>
          <Text style={styles.emptyEmoji}>🛒</Text>
          <Text style={styles.emptyTitle}>Your cart is empty</Text>
          <Text style={styles.muted}>
            Browse fresh Dairy Milk, Dairy Store items, and DFarm Central Store products.
          </Text>
          <ClayButton
            title="Explore Store"
            variant="primary"
            size="md"
            onPress={() => router.push('/(buyer)/explore' as any)}
          />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <View style={styles.infoBanner}>
            <Text style={styles.infoText}>
              Items are grouped by seller. Delivery availability will be confirmed at checkout.
              Cart operations do not place orders or reserve stock.
            </Text>
          </View>

          {notice ? (
            <ClayCard variant="inset" style={styles.noticeCard}>
              <Text style={styles.noticeText}>{notice}</Text>
            </ClayCard>
          ) : null}

          {lastRefreshedAt ? (
            <Text style={styles.tinyMuted}>
              Last price/stock check: {new Date(lastRefreshedAt).toLocaleTimeString()}
            </Text>
          ) : null}

          {groups.map((group) => (
            <ClayCard key={group.groupKey} variant="raised" style={styles.groupCard}>
              <View style={styles.groupHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sellerTitle}>{group.sellerName}</Text>
                  <Text style={styles.tinyMuted}>{group.sellerTypeLabel}</Text>
                </View>
                <ClayBadge
                  label={`Subtotal ₹${group.subtotal.toFixed(2)}`}
                  variant={group.ownershipType === 'DFARM_STORE' ? 'brass' : 'forest'}
                />
              </View>

              {group.items.map((item) => {
                const imgUri = resolveBuyerImageUrl(item.imageUrl);
                return (
                  <View key={item.key} style={styles.itemRow}>
                    <View style={styles.thumb}>
                      {imgUri ? (
                        <Image source={{ uri: imgUri }} style={styles.thumbImg} resizeMode="cover" />
                      ) : (
                        <Text style={styles.thumbGlyph}>
                          {item.ownershipType === 'DAIRY_MILK'
                            ? '🥛'
                            : item.ownershipType === 'DFARM_STORE'
                              ? '🧺'
                              : '🧀'}
                        </Text>
                      )}
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={styles.itemName}>{item.name}</Text>
                      <Text style={styles.tinyMuted}>
                        {item.packSize || item.unit} · ₹{item.unitPrice.toFixed(2)} each
                      </Text>
                      {item.changeNotice ? (
                        <Text style={styles.warnText}>{item.changeNotice}</Text>
                      ) : null}
                      {!item.isAvailable ? (
                        <Text style={styles.errText}>Unavailable — remove before checkout</Text>
                      ) : null}
                      <Pressable onPress={() => removeItem(item.key)}>
                        <Text style={styles.removeLink}>Remove</Text>
                      </Pressable>
                    </View>

                    <View style={styles.rightCol}>
                      <View style={styles.stepper}>
                        <Pressable
                          onPress={() => setQuantity(item.key, item.quantity - 1)}
                          style={styles.stepBtn}
                        >
                          <Text style={styles.stepText}>−</Text>
                        </Pressable>
                        <Text style={styles.stepCount}>{item.quantity}</Text>
                        <Pressable
                          onPress={() => {
                            const res = setQuantity(item.key, item.quantity + 1);
                            if (!res.ok && res.message) setNotice(res.message);
                          }}
                          style={styles.stepBtn}
                        >
                          <Text style={styles.stepText}>+</Text>
                        </Pressable>
                      </View>
                      <Text style={styles.lineTotal}>
                        ₹{(item.unitPrice * item.quantity).toFixed(2)}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </ClayCard>
          ))}

          {/* Price Summary — NO invented delivery fees, taxes, or discounts */}
          <ClayCard variant="raised" style={styles.summaryCard}>
            <Text style={styles.sellerTitle}>Catalogue Price Summary</Text>
            <View style={styles.sumRow}>
              <Text style={styles.sumLabel}>Item Subtotal ({groups.length} seller group{groups.length > 1 ? 's' : ''})</Text>
              <Text style={styles.sumVal}>₹{itemSubtotal.toFixed(2)}</Text>
            </View>
            <Text style={styles.tinyMuted}>
              Delivery charges, taxes, and final payable amount are not estimated until the order service quotes them at checkout.
            </Text>
            <ClayButton
              title={hasUnavailable ? 'Review Unavailable Items' : 'Review Checkout'}
              variant="primary"
              size="md"
              onPress={() => router.push('/(buyer)/checkout' as any)}
            />
          </ClayCard>
        </ScrollView>
      )}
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
  headerActions: { flexDirection: 'row', gap: 8 },
  pillBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    borderColor: DFARM_COLORS.forest,
  },
  pillText: { fontSize: 11, fontWeight: '800', color: DFARM_COLORS.forest },
  clearBtn: { paddingHorizontal: 10, paddingVertical: 6 },
  clearText: { fontSize: 12, fontWeight: '700', color: DFARM_COLORS.error },
  emptyWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 10 },
  emptyEmoji: { fontSize: 48 },
  emptyTitle: { ...DFARM_TYPOGRAPHY.h2, color: DFARM_COLORS.ink },
  muted: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.muted, textAlign: 'center' },
  tinyMuted: { ...DFARM_TYPOGRAPHY.bodySm, fontSize: 11, color: DFARM_COLORS.muted },
  content: { padding: 14, paddingBottom: 110, gap: 12 },
  infoBanner: {
    padding: 10,
    borderRadius: DFARM_RADIUS.md,
    backgroundColor: DFARM_COLORS.brassPale,
    borderWidth: 1,
    borderColor: DFARM_COLORS.brassBorder,
  },
  infoText: { fontSize: 12, fontWeight: '600', color: DFARM_COLORS.brassInk },
  noticeCard: { padding: 10 },
  noticeText: { fontSize: 12, fontWeight: '700', color: DFARM_COLORS.forest },
  groupCard: { padding: 12, gap: 10 },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: DFARM_COLORS.rowDivider,
    paddingBottom: 8,
  },
  sellerTitle: { ...DFARM_TYPOGRAPHY.h3, color: DFARM_COLORS.ink },
  itemRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: DFARM_COLORS.rowDivider,
  },
  thumb: {
    width: 48,
    height: 48,
    borderRadius: DFARM_RADIUS.md,
    backgroundColor: DFARM_COLORS.sageSoft,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  thumbImg: { width: 48, height: 48 },
  thumbGlyph: { fontSize: 22 },
  itemName: { ...DFARM_TYPOGRAPHY.bodyMd, fontWeight: '800', color: DFARM_COLORS.ink },
  warnText: { fontSize: 11, fontWeight: '700', color: DFARM_COLORS.warning },
  errText: { fontSize: 11, fontWeight: '700', color: DFARM_COLORS.error },
  removeLink: { fontSize: 11, fontWeight: '700', color: DFARM_COLORS.error, marginTop: 2 },
  rightCol: { alignItems: 'flex-end', gap: 6 },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: DFARM_COLORS.forest,
    borderRadius: DFARM_RADIUS.md,
    paddingHorizontal: 4,
    paddingVertical: 2,
    gap: 8,
  },
  stepBtn: { width: 22, height: 22, alignItems: 'center', justifyContent: 'center' },
  stepText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  stepCount: { color: '#FFFFFF', fontSize: 12, fontWeight: '800', minWidth: 14, textAlign: 'center' },
  lineTotal: { ...DFARM_TYPOGRAPHY.bodyMd, fontWeight: '800', color: DFARM_COLORS.forest },
  summaryCard: { padding: 14, gap: 10 },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sumLabel: { ...DFARM_TYPOGRAPHY.bodyMd, color: DFARM_COLORS.ink },
  sumVal: { ...DFARM_TYPOGRAPHY.h2, color: DFARM_COLORS.forest },
});
