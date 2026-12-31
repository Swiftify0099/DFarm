import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import {
  BuyerBackIcon,
  BuyerCartOutlineIcon,
  BuyerFreshIcon,
  BuyerHeartIcon,
  BuyerLeafBadgeIcon,
  BuyerShareIcon,
  BuyerShieldIcon,
} from '../../../../components/buyer/BuyerIcons';
import { BuyerSellerEmblem } from '../../../../components/buyer/BuyerSellerEmblem';
import {
  BUYER_COLORS,
  BUYER_RADIUS,
  BUYER_SHADOWS,
} from '../../../../components/buyer/buyerTheme';
import {
  buyerApi,
  type BuyerStoreOwnershipType,
} from '../../../../features/buyer/buyerApi';
import { useBuyerCartStore } from '../../../../features/buyer/buyerCartStore';
import { useBuyerFavoritesStore } from '../../../../features/buyer/buyerFavoritesStore';
import {
  formatPackUnit,
  formatRupees,
  getStockBadgeInfo,
} from '../../../../features/buyer/buyerFormat';
import { getBuyerProductImageSource } from '../../../../features/buyer/buyerMedia';

export default function BuyerProductDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ source?: string; id?: string }>();
  const source = String(params.source || '').toUpperCase() as BuyerStoreOwnershipType;
  const productId = String(params.id || '');
  const favKey = `${source}:${productId.toLowerCase()}`;

  const [qty, setQty] = useState(1);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const addItem = useBuyerCartStore((s) => s.addItem);
  const recordRecentlyViewed = useBuyerCartStore((s) => s.recordRecentlyViewed);
  const isFavorite = useBuyerFavoritesStore((s) => Boolean(s.keys[favKey]));
  const toggleFavorite = useBuyerFavoritesStore((s) => s.toggleFavorite);

  const detailQuery = useQuery({
    queryKey: ['buyerProductDetail', source, productId],
    queryFn: () => buyerApi.getProductDetail(source, productId),
    enabled: Boolean(source && productId),
  });

  useEffect(() => {
    if (detailQuery.data) {
      recordRecentlyViewed(detailQuery.data);
    }
  }, [detailQuery.data, recordRecentlyViewed]);

  const product = detailQuery.data;
  const stockInfo = product ? getStockBadgeInfo(product) : null;
  const maxStock =
    product?.availableStockQuantity !== null && product?.availableStockQuantity !== undefined
      ? product.availableStockQuantity
      : null;

  const handleAddToCart = () => {
    if (!product) return;
    const outcome = addItem(product, qty);
    if (outcome.ok) {
      setFeedback({ type: 'ok', text: `Added ${qty} × ${product.name} to your cart.` });
    } else {
      setFeedback({ type: 'err', text: outcome.message || 'Unable to add item.' });
    }
  };

  const handleShare = async () => {
    if (!product) return;
    try {
      await Share.share({
        message: `${product.name} (${formatPackUnit(product.packSize, product.unit)}) — ${formatRupees(product.sellingPrice)} from ${product.sellerName} on DFarm`,
      });
    } catch {}
  };

  const attributeChips = product
    ? [
        {
          key: 'seller',
          icon: <BuyerLeafBadgeIcon size={15} color={BUYER_COLORS.forest} />,
          label:
            product.ownershipType === 'DAIRY_MILK'
              ? 'Direct Dairy Milk'
              : product.ownershipType === 'DFARM_STORE'
                ? 'DFarm Central Store'
                : 'Dairy Store',
        },
        ...(product.milkCategory
          ? [
              {
                key: 'milkCat',
                icon: <BuyerShieldIcon size={15} color={BUYER_COLORS.forest} />,
                label: `${product.milkCategory.charAt(0) + product.milkCategory.slice(1).toLowerCase()} Milk`,
              },
            ]
          : []),
        ...(product.categoryName
          ? [
              {
                key: 'cat',
                icon: <BuyerFreshIcon size={15} color={BUYER_COLORS.forest} />,
                label: product.categoryName,
              },
            ]
          : []),
      ]
    : [];

  return (
    <SafeAreaView style={styles.container} edges={['bottom', 'left', 'right']}>
      {detailQuery.isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={BUYER_COLORS.forest} />
        </View>
      ) : detailQuery.isError || !product ? (
        <SafeAreaView style={styles.container} edges={['top']}>
          <View style={styles.errorCenter}>
            <Text style={styles.productName}>Product unavailable</Text>
            <Text style={styles.muted}>
              {(detailQuery.error as any)?.message || 'This item could not be loaded.'}
            </Text>
            <Pressable
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/(buyer)' as any))}
              style={styles.primaryCta}
            >
              <Text style={styles.primaryCtaText}>Go Back</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      ) : (
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          {/* Hero Image + Floating Controls */}
          <View style={styles.heroWrap}>
            <Image
              source={getBuyerProductImageSource(product)}
              style={styles.heroImage}
              resizeMode="cover"
            />
            <SafeAreaView edges={['top']} style={styles.floatingBar}>
              <Pressable
                onPress={() => (router.canGoBack() ? router.back() : router.replace('/(buyer)' as any))}
                style={styles.floatCircle}
                accessibilityRole="button"
                accessibilityLabel="Go back"
              >
                <BuyerBackIcon size={20} color={BUYER_COLORS.ink} />
              </Pressable>

              <View style={styles.floatRight}>
                <Pressable
                  onPress={handleShare}
                  style={styles.floatCircle}
                  accessibilityRole="button"
                  accessibilityLabel="Share product"
                >
                  <BuyerShareIcon size={18} color={BUYER_COLORS.ink} />
                </Pressable>
                <Pressable
                  onPress={() => toggleFavorite(favKey)}
                  style={styles.floatCircle}
                  accessibilityRole="button"
                  accessibilityLabel={isFavorite ? 'Remove favorite' : 'Save favorite'}
                >
                  <BuyerHeartIcon size={18} color={BUYER_COLORS.ink} focused={isFavorite} />
                </Pressable>
              </View>
            </SafeAreaView>
          </View>

          {/* Main Info Surface */}
          <View style={styles.bodySheet}>
            <View style={styles.titleRow}>
              <Text style={styles.productName}>{product.name}</Text>
              {stockInfo ? (
                <View
                  style={[
                    styles.stockPill,
                    stockInfo.tone === 'inStock'
                      ? styles.stockIn
                      : stockInfo.tone === 'lowStock'
                        ? styles.stockLow
                        : styles.stockOut,
                  ]}
                >
                  <Text
                    style={[
                      styles.stockPillText,
                      stockInfo.tone === 'inStock'
                        ? styles.stockTextIn
                        : stockInfo.tone === 'lowStock'
                          ? styles.stockTextLow
                          : styles.stockTextOut,
                    ]}
                  >
                    {stockInfo.label}
                  </Text>
                </View>
              ) : null}
            </View>

            <Text style={styles.shortDesc}>
              {product.description || `${product.name} sold directly by ${product.sellerName}.`}
            </Text>

            <View style={styles.priceRow}>
              <Text style={styles.price}>{formatRupees(product.sellingPrice)}</Text>
              <Text style={styles.packSize}>{formatPackUnit(product.packSize, product.unit)}</Text>
            </View>

            {/* Seller Identity Card */}
            <View style={styles.sellerCard}>
              <BuyerSellerEmblem ownershipType={product.ownershipType} size={34} />
              <View style={styles.sellerTextCol}>
                <Text style={styles.sellerName}>{product.sellerName}</Text>
                <Text style={styles.sellerRole}>
                  {product.ownershipType === 'DFARM_STORE' ? 'Fulfilled by DFarm' : 'Your Dairy'}
                </Text>
              </View>
            </View>

            {/* Quantity Stepper */}
            <View style={styles.stepper}>
              <Pressable
                onPress={() => setQty((q) => Math.max(1, q - 1))}
                style={styles.stepTouch}
                accessibilityRole="button"
                accessibilityLabel="Decrease quantity"
              >
                <Text style={styles.stepGlyph}>−</Text>
              </Pressable>
              <Text style={styles.stepCount}>{qty}</Text>
              <Pressable
                onPress={() =>
                  setQty((q) =>
                    maxStock !== null ? Math.min(Math.max(1, Math.floor(maxStock)), q + 1) : q + 1
                  )
                }
                style={styles.stepTouch}
                accessibilityRole="button"
                accessibilityLabel="Increase quantity"
              >
                <Text style={styles.stepGlyph}>+</Text>
              </Pressable>
            </View>

            {/* Add to Cart Button */}
            <Pressable
              disabled={!product.isAvailable || product.sellingPrice === null}
              onPress={handleAddToCart}
              style={[
                styles.primaryCta,
                (!product.isAvailable || product.sellingPrice === null) && styles.primaryCtaDisabled,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Add to Cart"
            >
              <BuyerCartOutlineIcon size={20} color="#FFFFFF" />
              <Text style={styles.primaryCtaText}>
                {product.isAvailable && product.sellingPrice !== null
                  ? 'Add to Cart'
                  : 'Currently Unavailable'}
              </Text>
            </Pressable>

            {feedback ? (
              <View
                style={[
                  styles.feedbackRow,
                  feedback.type === 'ok' ? styles.feedbackOk : styles.feedbackErr,
                ]}
              >
                <Text
                  style={[
                    styles.feedbackText,
                    feedback.type === 'ok' ? styles.feedbackOkText : styles.feedbackErrText,
                  ]}
                >
                  {feedback.text}
                </Text>
                {feedback.type === 'ok' ? (
                  <Pressable onPress={() => router.push('/(buyer)/cart' as any)} hitSlop={8}>
                    <Text style={styles.viewCartLink}>View Cart →</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            <View style={styles.divider} />

            {/* Product Details Section */}
            <View style={styles.detailsSection}>
              <Text style={styles.detailsTitle}>Product Details</Text>
              <Text style={styles.detailsBody}>
                {product.description ||
                  `Offered by ${product.sellerName} (${product.sellerTypeLabel}). Final delivery availability and charges are confirmed at checkout.`}
              </Text>

              <View style={styles.attrWrap}>
                {attributeChips.map((chip) => (
                  <View key={chip.key} style={styles.attrChip}>
                    {chip.icon}
                    <Text style={styles.attrChipText}>{chip.label}</Text>
                  </View>
                ))}
              </View>

              <View style={styles.metaGrid}>
                <View style={styles.metaRow}>
                  <Text style={styles.metaKey}>SKU</Text>
                  <Text style={styles.metaVal}>{product.sku}</Text>
                </View>
                <View style={styles.metaRow}>
                  <Text style={styles.metaKey}>Fulfillment</Text>
                  <Text style={styles.metaVal}>
                    {product.fulfillmentOwner === 'DFARM' ? 'DFarm Central Store' : product.sellerName}
                  </Text>
                </View>
                {maxStock !== null ? (
                  <View style={styles.metaRow}>
                    <Text style={styles.metaKey}>Available Stock</Text>
                    <Text style={styles.metaVal}>
                      {product.packSize && ['GRAM', 'ML', 'PACK', 'JAR'].includes(product.unit.toUpperCase())
                        ? `${maxStock} packs (${formatPackUnit(product.packSize, product.unit)})`
                        : `${maxStock} ${formatPackUnit(null, product.unit)}`}
                    </Text>
                  </View>
                ) : null}
                {product.pricingMode ? (
                  <View style={styles.metaRow}>
                    <Text style={styles.metaKey}>Pricing Basis</Text>
                    <Text style={styles.metaVal}>
                      {product.pricingMode === 'FLAT_PER_LITER'
                        ? 'Flat rate per liter'
                        : 'Quality formula'}
                    </Text>
                  </View>
                ) : null}
              </View>

              <View style={styles.deliveryNote}>
                <Text style={styles.deliveryNoteText}>
                  Delivery availability will be confirmed at checkout.
                </Text>
              </View>
            </View>
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: BUYER_COLORS.ivory,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 12,
  },
  scrollContent: {
    paddingBottom: 32,
  },
  heroWrap: {
    width: '100%',
    height: 270,
    backgroundColor: BUYER_COLORS.ivorySoft,
    position: 'relative',
  },
  heroImage: {
    width: '100%',
    height: '100%',
  },
  floatingBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 8,
  },
  floatRight: {
    flexDirection: 'row',
    gap: 8,
  },
  floatCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255, 255, 250, 0.94)',
    alignItems: 'center',
    justifyContent: 'center',
    ...BUYER_SHADOWS.floatingBtn,
  },
  bodySheet: {
    marginTop: -22,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    backgroundColor: BUYER_COLORS.ivory,
    paddingHorizontal: 18,
    paddingTop: 16,
    gap: 11,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  productName: {
    flex: 1,
    fontSize: 24,
    fontWeight: '800',
    color: BUYER_COLORS.ink,
    letterSpacing: -0.4,
  },
  stockPill: {
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: BUYER_RADIUS.pill,
  },
  stockIn: { backgroundColor: BUYER_COLORS.sagePillBg },
  stockLow: { backgroundColor: BUYER_COLORS.amberBg },
  stockOut: { backgroundColor: BUYER_COLORS.errorBg },
  stockPillText: { fontSize: 11.5, fontWeight: '700' },
  stockTextIn: { color: BUYER_COLORS.sagePillText },
  stockTextLow: { color: BUYER_COLORS.amberText },
  stockTextOut: { color: BUYER_COLORS.errorText },
  shortDesc: {
    fontSize: 13.5,
    color: BUYER_COLORS.inkMuted,
    lineHeight: 19,
    marginTop: -4,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  price: {
    fontSize: 26,
    fontWeight: '800',
    color: BUYER_COLORS.ink,
    letterSpacing: -0.5,
  },
  packSize: {
    fontSize: 15.5,
    fontWeight: '600',
    color: BUYER_COLORS.inkMuted,
  },
  sellerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: BUYER_RADIUS.md,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    paddingHorizontal: 14,
    paddingVertical: 11,
    ...BUYER_SHADOWS.card,
  },
  sellerTextCol: {
    flex: 1,
    gap: 1,
  },
  sellerName: {
    fontSize: 14.5,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
  },
  sellerRole: {
    fontSize: 11.5,
    color: BUYER_COLORS.muted,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: BUYER_RADIUS.md,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    height: 46,
    paddingHorizontal: 12,
  },
  stepTouch: {
    width: 48,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepGlyph: {
    fontSize: 22,
    fontWeight: '600',
    color: BUYER_COLORS.ink,
  },
  stepCount: {
    fontSize: 17,
    fontWeight: '800',
    color: BUYER_COLORS.ink,
  },
  primaryCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    backgroundColor: BUYER_COLORS.forest,
    height: 50,
    borderRadius: BUYER_RADIUS.md,
    ...BUYER_SHADOWS.cardRaised,
  },
  primaryCtaDisabled: {
    backgroundColor: BUYER_COLORS.muted,
  },
  primaryCtaText: {
    color: '#FFFFFF',
    fontSize: 15.5,
    fontWeight: '700',
  },
  feedbackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: BUYER_RADIUS.sm,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 8,
  },
  feedbackOk: {
    backgroundColor: BUYER_COLORS.sagePillBg,
  },
  feedbackErr: {
    backgroundColor: BUYER_COLORS.errorBg,
  },
  feedbackText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
  },
  feedbackOkText: { color: BUYER_COLORS.sagePillText },
  feedbackErrText: { color: BUYER_COLORS.errorText },
  viewCartLink: {
    fontSize: 12,
    fontWeight: '800',
    color: BUYER_COLORS.forest,
  },
  divider: {
    height: 1,
    backgroundColor: BUYER_COLORS.divider,
    marginVertical: 4,
  },
  detailsSection: {
    gap: 10,
  },
  detailsTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
  },
  detailsBody: {
    fontSize: 13.5,
    color: BUYER_COLORS.inkMuted,
    lineHeight: 19,
  },
  attrWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  attrChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: BUYER_COLORS.sageSoftBg,
    borderRadius: BUYER_RADIUS.pill,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  attrChipText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: BUYER_COLORS.forest,
  },
  metaGrid: {
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: BUYER_RADIUS.md,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 2,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: BUYER_COLORS.lineSoft,
  },
  metaKey: {
    fontSize: 12,
    color: BUYER_COLORS.muted,
    fontWeight: '500',
  },
  metaVal: {
    fontSize: 12,
    color: BUYER_COLORS.ink,
    fontWeight: '700',
  },
  deliveryNote: {
    backgroundColor: BUYER_COLORS.amberBg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.amberBorder,
    borderRadius: BUYER_RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  deliveryNoteText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: BUYER_COLORS.amberText,
    textAlign: 'center',
  },
  muted: {
    fontSize: 12.5,
    color: BUYER_COLORS.muted,
    textAlign: 'center',
  },
});
