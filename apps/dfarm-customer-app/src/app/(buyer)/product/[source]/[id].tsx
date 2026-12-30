import React, { useEffect, useState } from 'react';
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
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import {
  ClayBadge,
  ClayButton,
  ClayCard,
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
} from '../../../../design-system';
import {
  buyerApi,
  resolveBuyerImageUrl,
  type BuyerStoreOwnershipType,
} from '../../../../features/buyer/buyerApi';
import { useBuyerCartStore } from '../../../../features/buyer/buyerCartStore';

export default function BuyerProductDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ source?: string; id?: string }>();
  const source = String(params.source || '').toUpperCase() as BuyerStoreOwnershipType;
  const productId = String(params.id || '');
  const [qty, setQty] = useState(1);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const addItem = useBuyerCartStore((s) => s.addItem);
  const recordRecentlyViewed = useBuyerCartStore((s) => s.recordRecentlyViewed);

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
  const imgUri = resolveBuyerImageUrl(product?.imageUrl);
  const maxStock =
    product?.availableStockQuantity !== null && product?.availableStockQuantity !== undefined
      ? product.availableStockQuantity
      : null;

  const handleAddToCart = () => {
    if (!product) return;
    const outcome = addItem(product, qty);
    if (outcome.ok) {
      setFeedback({ type: 'ok', text: `Added ${qty} × ${product.name} to cart.` });
    } else {
      setFeedback({ type: 'err', text: outcome.message || 'Unable to add item.' });
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Text style={styles.backText}>← Back</Text>
        </Pressable>
        <Pressable onPress={() => router.push('/(buyer)/cart' as any)} style={styles.backBtn}>
          <Text style={styles.backText}>View Cart</Text>
        </Pressable>
      </View>

      {detailQuery.isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={DFARM_COLORS.forest} />
        </View>
      ) : detailQuery.isError || !product ? (
        <View style={styles.center}>
          <Text style={styles.title}>Product unavailable</Text>
          <Text style={styles.muted}>
            {(detailQuery.error as any)?.message || 'This item could not be loaded.'}
          </Text>
          <ClayButton title="Go Back" variant="primary" size="sm" onPress={() => router.back()} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <View style={styles.heroImageWrap}>
            {imgUri ? (
              <Image source={{ uri: imgUri }} style={styles.heroImage} resizeMode="cover" />
            ) : (
              <Text style={styles.heroEmoji}>
                {product.ownershipType === 'DAIRY_MILK'
                  ? '🥛'
                  : product.ownershipType === 'DFARM_STORE'
                    ? '🧺'
                    : '🧀'}
              </Text>
            )}
          </View>

          <ClayCard variant="raised" style={styles.infoCard}>
            <View style={styles.badgeRow}>
              <ClayBadge
                label={product.sellerTypeLabel}
                variant={product.ownershipType === 'DFARM_STORE' ? 'brass' : 'forest'}
              />
              <ClayBadge
                label={
                  product.isAvailable
                    ? product.isLowStock
                      ? 'Low Stock'
                      : 'Available'
                    : 'Out of Stock'
                }
                variant={product.isAvailable ? (product.isLowStock ? 'brass' : 'sage') : 'error'}
              />
            </View>

            <Text style={styles.title}>{product.name}</Text>
            <Text style={styles.sellerLine}>Sold by: {product.sellerName}</Text>
            <Text style={styles.metaLine}>
              {product.packSize ? `${product.packSize} · ` : ''}
              {product.unit} · SKU: {product.sku}
            </Text>

            <Text style={styles.price}>
              {product.sellingPrice !== null ? `₹${product.sellingPrice.toFixed(2)}` : 'Rate not configured'}
            </Text>

            {product.description ? (
              <Text style={styles.desc}>{product.description}</Text>
            ) : null}

            {maxStock !== null ? (
              <Text style={styles.stockLine}>
                Latest known available stock: {maxStock} {product.unit}
              </Text>
            ) : null}

            <View style={styles.deliveryNote}>
              <Text style={styles.deliveryNoteText}>
                Delivery availability will be confirmed at checkout.
              </Text>
            </View>

            {feedback ? (
              <Text style={feedback.type === 'ok' ? styles.okText : styles.errText}>
                {feedback.text}
              </Text>
            ) : null}

            <View style={styles.actionRow}>
              <View style={styles.stepper}>
                <Pressable onPress={() => setQty((q) => Math.max(1, q - 1))} style={styles.stepBtn}>
                  <Text style={styles.stepText}>−</Text>
                </Pressable>
                <Text style={styles.stepCount}>{qty}</Text>
                <Pressable
                  onPress={() =>
                    setQty((q) => (maxStock !== null ? Math.min(Math.max(1, Math.floor(maxStock)), q + 1) : q + 1))
                  }
                  style={styles.stepBtn}
                >
                  <Text style={styles.stepText}>+</Text>
                </Pressable>
              </View>

              <View style={{ flex: 1 }}>
                <ClayButton
                  title={product.isAvailable ? 'Add to Cart' : 'Unavailable'}
                  variant="primary"
                  size="md"
                  disabled={!product.isAvailable || product.sellingPrice === null}
                  onPress={handleAddToCart}
                />
              </View>
            </View>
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
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: DFARM_COLORS.paper,
    borderBottomWidth: 1,
    borderBottomColor: DFARM_COLORS.line,
  },
  backBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    backgroundColor: DFARM_COLORS.ivory,
  },
  backText: { ...DFARM_TYPOGRAPHY.bodySm, fontWeight: '700', color: DFARM_COLORS.forest },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20, gap: 10 },
  content: { padding: 14, paddingBottom: 110, gap: 14 },
  heroImageWrap: {
    height: 220,
    borderRadius: DFARM_RADIUS.lg,
    backgroundColor: DFARM_COLORS.sageSoft,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroImage: { width: '100%', height: '100%' },
  heroEmoji: { fontSize: 64 },
  infoCard: { padding: 16, gap: 10 },
  badgeRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  title: { ...DFARM_TYPOGRAPHY.h2, color: DFARM_COLORS.ink },
  sellerLine: { ...DFARM_TYPOGRAPHY.bodyMd, fontWeight: '700', color: DFARM_COLORS.forest },
  metaLine: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.muted },
  price: { ...DFARM_TYPOGRAPHY.h1, color: DFARM_COLORS.forest },
  desc: { ...DFARM_TYPOGRAPHY.bodyMd, color: DFARM_COLORS.ink, lineHeight: 20 },
  stockLine: { ...DFARM_TYPOGRAPHY.bodySm, fontWeight: '700', color: DFARM_COLORS.muted },
  muted: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.muted, textAlign: 'center' },
  deliveryNote: {
    padding: 10,
    borderRadius: DFARM_RADIUS.md,
    backgroundColor: DFARM_COLORS.brassPale,
    borderWidth: 1,
    borderColor: DFARM_COLORS.brassBorder,
  },
  deliveryNoteText: { fontSize: 12, fontWeight: '600', color: DFARM_COLORS.brassInk },
  okText: { fontSize: 12, fontWeight: '700', color: DFARM_COLORS.forest },
  errText: { fontSize: 12, fontWeight: '700', color: DFARM_COLORS.error },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 6 },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: DFARM_RADIUS.md,
    borderWidth: 1,
    borderColor: DFARM_COLORS.forest,
    backgroundColor: DFARM_COLORS.ivory,
    paddingHorizontal: 6,
    paddingVertical: 6,
    gap: 12,
  },
  stepBtn: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontSize: 18, fontWeight: '800', color: DFARM_COLORS.forest },
  stepCount: { fontSize: 15, fontWeight: '800', color: DFARM_COLORS.ink, minWidth: 18, textAlign: 'center' },
});
