import React, { useCallback, useRef, useState } from 'react';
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
import { useFocusEffect, useRouter } from 'expo-router';
import {
  BuyerArrowRightIcon,
  BuyerCartOutlineIcon,
  BuyerMoreDotsIcon,
  BuyerTrashIcon,
} from '../../components/buyer/BuyerIcons';
import { BuyerScreenHeader } from '../../components/buyer/BuyerScreenHeader';
import { BuyerSellerEmblem } from '../../components/buyer/BuyerSellerEmblem';
import {
  BUYER_COLORS,
  BUYER_RADIUS,
  BUYER_SHADOWS,
  BUYER_SPACING,
} from '../../components/buyer/buyerTheme';
import { buyerApi } from '../../features/buyer/buyerApi';
import {
  computeCartSubtotal,
  expiryScopeForOwnership,
  groupCartBySeller,
  useBuyerCartStore,
} from '../../features/buyer/buyerCartStore';
import { formatPackUnit, formatRupees } from '../../features/buyer/buyerFormat';
import { getBuyerProductImageSource } from '../../features/buyer/buyerMedia';

export default function BuyerCartScreen() {
  const router = useRouter();
  const items = useBuyerCartStore((s) => s.items);
  const setQuantity = useBuyerCartStore((s) => s.setQuantity);
  const removeItem = useBuyerCartStore((s) => s.removeItem);
  const clearCart = useBuyerCartStore((s) => s.clearCart);
  const applyRefreshResults = useBuyerCartStore((s) => s.applyRefreshResults);
  const pruneExpiredItems = useBuyerCartStore((s) => s.pruneExpiredItems);
  const expiredNotice = useBuyerCartStore((s) => s.expiredNotice);
  const clearExpiredNotice = useBuyerCartStore((s) => s.clearExpiredNotice);
  const sellerCartExpiryMinutes = useBuyerCartStore((s) => s.sellerCartExpiryMinutes);
  const lastRefreshedAt = useBuyerCartStore((s) => s.lastRefreshedAt);

  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const autoRefreshingRef = useRef(false);

  const groups = groupCartBySeller(items);
  const itemSubtotal = computeCartSubtotal(items);
  const hasUnavailable = items.some((i) => !i.isAvailable);

  const runPriceRefresh = useCallback(
    async (opts: { silentIfUnchanged?: boolean } = {}) => {
      pruneExpiredItems();
      const currentItems = useBuyerCartStore.getState().items;
      if (currentItems.length === 0 || autoRefreshingRef.current) return;
      autoRefreshingRef.current = true;
      setRefreshing(true);
      if (!opts.silentIfUnchanged) setNotice(null);
      try {
        const res = await buyerApi.refreshCart(
          currentItems.map((i) => ({
            ownershipType: i.ownershipType,
            productId: i.productId,
            expectedUnitPrice: i.unitPrice,
          }))
        );
        const outcome = applyRefreshResults(
          res.results,
          res.refreshedAt,
          res.sellerCartExpiryMinutes
        );
        if (outcome.changedCount > 0) {
          setNotice(`${outcome.changedCount} item(s) updated based on latest price or availability.`);
        } else if (!opts.silentIfUnchanged && outcome.expiredCount === 0) {
          setNotice('All cart prices and availability are up to date.');
        }
      } catch (err: any) {
        if (!opts.silentIfUnchanged) {
          setNotice(err?.message || 'Unable to refresh catalogue prices right now.');
        }
      } finally {
        autoRefreshingRef.current = false;
        setRefreshing(false);
      }
    },
    [applyRefreshResults, pruneExpiredItems]
  );

  useFocusEffect(
    useCallback(() => {
      void runPriceRefresh({ silentIfUnchanged: true });
    }, [runPriceRefresh])
  );

  const handleRefreshPrices = () => {
    void runPriceRefresh({ silentIfUnchanged: false });
  };

  const confirmClear = () => {
    Alert.alert('Clear Cart', 'Remove all items from your cart?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => clearCart() },
    ]);
  };

  const confirmRemoveItem = (key: string, name: string) => {
    Alert.alert('Remove Item', `Remove ${name} from your cart?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => removeItem(key) },
    ]);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right', 'bottom']}>
      <BuyerScreenHeader
        title="My Cart"
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/(buyer)' as any))}
        rightElement={
          items.length > 0 ? (
            <>
              <Pressable
                onPress={handleRefreshPrices}
                disabled={refreshing}
                hitSlop={8}
                style={styles.refreshBtn}
                accessibilityRole="button"
                accessibilityLabel="Refresh prices"
              >
                <Text style={styles.refreshText}>{refreshing ? '…' : 'Refresh'}</Text>
              </Pressable>
              <Pressable
                onPress={confirmClear}
                hitSlop={8}
                style={styles.trashBtn}
                accessibilityRole="button"
                accessibilityLabel="Clear cart"
              >
                <BuyerTrashIcon size={20} color={BUYER_COLORS.ink} />
              </Pressable>
            </>
          ) : null
        }
      />

      {items.length === 0 ? (
        <View style={styles.emptyWrap}>
          {expiredNotice ? (
            <View style={[styles.noticeBanner, { alignSelf: 'stretch', marginBottom: 8 }]}>
              <Text style={styles.noticeText}>{expiredNotice}</Text>
              <Pressable onPress={clearExpiredNotice} hitSlop={8}>
                <Text style={styles.noticeDismiss}>OK</Text>
              </Pressable>
            </View>
          ) : null}
          <View style={styles.emptyIconCircle}>
            <BuyerCartOutlineIcon size={34} color={BUYER_COLORS.forest} />
          </View>
          <Text style={styles.emptyTitle}>Your cart is empty</Text>
          <Text style={styles.emptyDesc}>
            Browse fresh Dairy Milk, Dairy Store items, and DFarm Central Store products.
          </Text>
          <Pressable
            onPress={() => router.push('/(buyer)/explore' as any)}
            style={styles.exploreBtn}
            accessibilityRole="button"
          >
            <Text style={styles.exploreBtnText}>Browse Products</Text>
            <BuyerArrowRightIcon size={16} color="#FFFFFF" />
          </Pressable>
        </View>
      ) : (
        <>
          <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
            {expiredNotice ? (
              <View style={styles.noticeBanner}>
                <Text style={styles.noticeText}>{expiredNotice}</Text>
                <Pressable onPress={clearExpiredNotice} hitSlop={8}>
                  <Text style={styles.noticeDismiss}>OK</Text>
                </Pressable>
              </View>
            ) : null}
            {notice ? (
              <View style={styles.noticeBanner}>
                <Text style={styles.noticeText}>{notice}</Text>
                <Pressable onPress={() => setNotice(null)} hitSlop={8}>
                  <Text style={styles.noticeDismiss}>OK</Text>
                </Pressable>
              </View>
            ) : null}

            {groups.map((group) => {
              const sellerExpiryMin =
                sellerCartExpiryMinutes[expiryScopeForOwnership(group.ownershipType)];
              return (
              <View key={group.groupKey} style={styles.sellerSection}>
                <View style={styles.sellerHeader}>
                  <BuyerSellerEmblem ownershipType={group.ownershipType} size={28} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.sellerName} numberOfLines={1}>
                      {group.sellerName}
                    </Text>
                    <Text style={styles.sellerType}>
                      {group.sellerTypeLabel}
                      {sellerExpiryMin ? ` · Auto-clears after ${sellerExpiryMin} min` : ''}
                    </Text>
                  </View>
                  <Text style={styles.sellerSubtotal}>{formatRupees(group.subtotal)}</Text>
                </View>

                <View style={styles.groupItems}>
                  {group.items.map((item) => (
                    <View key={item.key} style={styles.itemCard}>
                      <View style={[styles.thumbWrap, item.ownershipType === 'DAIRY_MILK' && styles.milkThumbWell]}>
                        <Image
                          source={getBuyerProductImageSource({
                            imageUrl: item.imageUrl,
                            name: item.name,
                            ownershipType: item.ownershipType,
                          })}
                          style={styles.thumbImg}
                          resizeMode={item.ownershipType === 'DAIRY_MILK' ? 'contain' : 'cover'}
                        />
                      </View>

                      <View style={styles.itemInfo}>
                        <View style={styles.itemTopRow}>
                          <Text style={styles.itemName} numberOfLines={1}>
                            {item.name}
                          </Text>
                          <Pressable
                            onPress={() => confirmRemoveItem(item.key, item.name)}
                            hitSlop={10}
                            accessibilityRole="button"
                            accessibilityLabel={`Remove ${item.name}`}
                          >
                            <BuyerMoreDotsIcon size={17} color={BUYER_COLORS.inkMuted} />
                          </Pressable>
                        </View>

                        <Text style={styles.itemPack}>
                          {formatPackUnit(item.packSize, item.unit)}
                        </Text>

                        {item.changeNotice ? (
                          <Text style={styles.warnText}>{item.changeNotice}</Text>
                        ) : null}
                        {!item.isAvailable ? (
                          <Text style={styles.errText}>Unavailable — remove before checkout</Text>
                        ) : null}

                        <View style={styles.itemBottomRow}>
                          <Text style={styles.itemPrice}>
                            {formatRupees(item.unitPrice * item.quantity)}
                          </Text>

                          <View style={styles.stepper}>
                            <Pressable
                              onPress={() => setQuantity(item.key, item.quantity - 1)}
                              style={styles.stepBtn}
                              accessibilityRole="button"
                              accessibilityLabel={`Decrease ${item.name}`}
                            >
                              <Text style={styles.stepGlyph}>−</Text>
                            </Pressable>
                            <Text style={styles.stepCount}>{item.quantity}</Text>
                            <Pressable
                              onPress={() => {
                                const res = setQuantity(item.key, item.quantity + 1);
                                if (!res.ok && res.message) setNotice(res.message);
                              }}
                              style={styles.stepBtn}
                              accessibilityRole="button"
                              accessibilityLabel={`Increase ${item.name}`}
                            >
                              <Text style={styles.stepGlyph}>+</Text>
                            </Pressable>
                          </View>
                        </View>
                      </View>
                    </View>
                  ))}
                </View>
              </View>
              );
            })}

            {lastRefreshedAt ? (
              <Text style={styles.syncHint}>
                Last price & stock check: {new Date(lastRefreshedAt).toLocaleTimeString()}
              </Text>
            ) : null}
          </ScrollView>

          {/* Bottom Sticky Summary & Checkout CTA */}
          <View style={styles.footer}>
            <View style={styles.summaryRows}>
              <View style={styles.sumRow}>
                <Text style={styles.sumLabel}>Items Total</Text>
                <Text style={styles.sumValue}>{formatRupees(itemSubtotal)}</Text>
              </View>
              <View style={styles.sumRow}>
                <Text style={styles.sumLabel}>Delivery Charges</Text>
                <Text style={styles.sumLabelMuted}>At checkout</Text>
              </View>
            </View>

            <View style={styles.divider} />

            <View style={styles.sumRow}>
              <Text style={styles.totalLabel}>Total Amount</Text>
              <Text style={styles.totalValue}>{formatRupees(itemSubtotal)}</Text>
            </View>

            <Text style={styles.checkoutFootnote}>
              Mixed-seller orders split automatically per seller. Delivery charges & taxes are confirmed at checkout.
            </Text>

            <Pressable
              onPress={() => {
                pruneExpiredItems();
                const latestItems = useBuyerCartStore.getState().items;
                if (latestItems.length === 0) {
                  setNotice('Add items to your cart before proceeding to checkout.');
                  return;
                }
                const invalidQty = latestItems.find((i) => !Number.isFinite(i.quantity) || i.quantity <= 0);
                if (invalidQty) {
                  setNotice(`Invalid quantity for ${invalidQty.name}. Remove or update it before continuing.`);
                  return;
                }
                router.push('/(buyer)/checkout' as any);
              }}
              style={styles.checkoutBtn}
              accessibilityRole="button"
              accessibilityLabel="Proceed to Checkout"
            >
              <Text style={styles.checkoutBtnText}>
                {hasUnavailable ? 'Review Unavailable Items' : 'Proceed to Checkout'}
              </Text>
              <BuyerArrowRightIcon size={17} color="#FFFFFF" />
            </Pressable>
          </View>
        </>
      )}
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
  trashBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 12,
  },
  emptyIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: BUYER_COLORS.sageSoftBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
  },
  emptyDesc: {
    fontSize: 13.5,
    color: BUYER_COLORS.muted,
    textAlign: 'center',
    lineHeight: 19,
  },
  exploreBtn: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: BUYER_COLORS.forest,
    paddingHorizontal: 24,
    height: 46,
    borderRadius: BUYER_RADIUS.pill,
  },
  exploreBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  content: {
    paddingHorizontal: BUYER_SPACING.screenX,
    paddingTop: 4,
    paddingBottom: 20,
    gap: 16,
  },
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
  noticeText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: BUYER_COLORS.forest,
  },
  noticeDismiss: {
    fontSize: 12,
    fontWeight: '800',
    color: BUYER_COLORS.forest,
  },
  sellerSection: {
    gap: 8,
  },
  sellerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 2,
  },
  sellerName: {
    fontSize: 15,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
  },
  sellerType: {
    fontSize: 11,
    color: BUYER_COLORS.muted,
  },
  sellerSubtotal: {
    fontSize: 13,
    fontWeight: '700',
    color: BUYER_COLORS.forest,
  },
  groupItems: {
    gap: 9,
  },
  itemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: BUYER_RADIUS.lg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    padding: 10,
    gap: 12,
    ...BUYER_SHADOWS.card,
  },
  thumbWrap: {
    width: 68,
    height: 68,
    borderRadius: 12,
    backgroundColor: BUYER_COLORS.ivorySoft,
    overflow: 'hidden',
  },
  milkThumbWell: {
    backgroundColor: '#F3F1E8',
    padding: 2,
  },
  thumbImg: {
    width: '100%',
    height: '100%',
  },
  itemInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  itemTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  itemName: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
  },
  itemPack: {
    fontSize: 12,
    color: BUYER_COLORS.muted,
  },
  warnText: {
    fontSize: 11,
    fontWeight: '600',
    color: BUYER_COLORS.amberText,
  },
  errText: {
    fontSize: 11,
    fontWeight: '600',
    color: BUYER_COLORS.errorText,
  },
  itemBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  itemPrice: {
    fontSize: 15.5,
    fontWeight: '800',
    color: BUYER_COLORS.ink,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BUYER_COLORS.ivorySoft,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    borderRadius: 9,
    height: 30,
    paddingHorizontal: 3,
    gap: 6,
  },
  stepBtn: {
    width: 24,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepGlyph: {
    fontSize: 16,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
    lineHeight: 18,
  },
  stepCount: {
    fontSize: 13,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
    minWidth: 14,
    textAlign: 'center',
  },
  syncHint: {
    fontSize: 11,
    color: BUYER_COLORS.muted,
    textAlign: 'center',
  },
  footer: {
    backgroundColor: '#FFFEFA',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    borderTopColor: BUYER_COLORS.line,
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 14,
    gap: 10,
    ...BUYER_SHADOWS.bottomBar,
  },
  summaryRows: {
    gap: 6,
  },
  sumRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sumLabel: {
    fontSize: 13.5,
    color: BUYER_COLORS.inkMuted,
    fontWeight: '500',
  },
  sumValue: {
    fontSize: 14,
    color: BUYER_COLORS.ink,
    fontWeight: '700',
  },
  sumLabelMuted: {
    fontSize: 12.5,
    color: BUYER_COLORS.muted,
    fontWeight: '600',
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
  totalValue: {
    fontSize: 18.5,
    fontWeight: '800',
    color: BUYER_COLORS.forest,
  },
  checkoutFootnote: {
    fontSize: 10.5,
    color: BUYER_COLORS.muted,
    lineHeight: 14,
    marginTop: -2,
  },
  checkoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: BUYER_COLORS.forest,
    height: 50,
    borderRadius: BUYER_RADIUS.pill,
    marginTop: 2,
    ...BUYER_SHADOWS.cardRaised,
  },
  checkoutBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
});
