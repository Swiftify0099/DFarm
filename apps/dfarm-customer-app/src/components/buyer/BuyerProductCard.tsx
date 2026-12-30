import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { DFARM_COLORS, DFARM_RADIUS, DFARM_SHADOWS, DFARM_TYPOGRAPHY } from '../../design-system/theme';
import { resolveBuyerImageUrl, type BuyerCatalogItem } from '../../features/buyer/buyerApi';

export interface BuyerProductCardProps {
  product: BuyerCatalogItem;
  quantityInCart: number;
  compact?: boolean;
  onPress: () => void;
  onAdd: () => void;
  onIncrement: () => void;
  onDecrement: () => void;
}

export const BuyerProductCard: React.FC<BuyerProductCardProps> = ({
  product,
  quantityInCart,
  compact = false,
  onPress,
  onAdd,
  onIncrement,
  onDecrement,
}) => {
  const imageUri = resolveBuyerImageUrl(product.imageUrl);
  const badgeColor =
    product.ownershipType === 'DFARM_STORE'
      ? { bg: '#FBF0DA', fg: '#634E27' }
      : product.ownershipType === 'DAIRY_MILK'
        ? { bg: '#E6F2EC', fg: '#173F33' }
        : { bg: '#EEF3EA', fg: '#245844' };

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${product.name} from ${product.sellerName}`}
      style={[styles.card, compact && styles.cardCompact]}
    >
      <View style={[styles.imageWrap, compact && styles.imageWrapCompact]}>
        {imageUri ? (
          <Image source={{ uri: imageUri }} style={styles.image} resizeMode="cover" />
        ) : (
          <View style={styles.imagePlaceholder}>
            <Text style={styles.placeholderGlyph}>
              {product.ownershipType === 'DAIRY_MILK'
                ? '🥛'
                : product.ownershipType === 'DFARM_STORE'
                  ? '🧺'
                  : '🧀'}
            </Text>
          </View>
        )}
        <View style={[styles.sellerChip, { backgroundColor: badgeColor.bg }]}>
          <Text style={[styles.sellerChipText, { color: badgeColor.fg }]} numberOfLines={1}>
            {product.sellerTypeLabel}
          </Text>
        </View>
      </View>

      <View style={styles.body}>
        <Text style={styles.name} numberOfLines={2}>
          {product.name}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {product.packSize || product.unit} · {product.sellerName}
        </Text>

        {!product.isAvailable ? (
          <Text style={styles.outText}>
            {product.availabilityStatus === 'OUT_OF_STOCK' ? 'Out of stock' : 'Unavailable'}
          </Text>
        ) : product.isLowStock ? (
          <Text style={styles.lowText}>Low stock</Text>
        ) : null}

        <View style={styles.footerRow}>
          <Text style={styles.price}>
            {product.sellingPrice !== null ? `₹${product.sellingPrice.toFixed(2)}` : 'Rate N/A'}
          </Text>

          {quantityInCart > 0 ? (
            <View style={styles.stepper}>
              <Pressable
                onPress={(e) => {
                  e.stopPropagation();
                  onDecrement();
                }}
                style={styles.stepBtn}
                accessibilityLabel={`Decrease ${product.name}`}
              >
                <Text style={styles.stepBtnText}>−</Text>
              </Pressable>
              <Text style={styles.stepCount}>{quantityInCart}</Text>
              <Pressable
                onPress={(e) => {
                  e.stopPropagation();
                  onIncrement();
                }}
                style={styles.stepBtn}
                accessibilityLabel={`Increase ${product.name}`}
              >
                <Text style={styles.stepBtnText}>+</Text>
              </Pressable>
            </View>
          ) : (
            <Pressable
              disabled={!product.isAvailable || product.sellingPrice === null}
              onPress={(e) => {
                e.stopPropagation();
                onAdd();
              }}
              style={[
                styles.addBtn,
                (!product.isAvailable || product.sellingPrice === null) && styles.addBtnDisabled,
              ]}
              accessibilityLabel={`Add ${product.name} to cart`}
            >
              <Text style={styles.addBtnText}>ADD</Text>
            </Pressable>
          )}
        </View>
      </View>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: DFARM_COLORS.paper,
    borderRadius: DFARM_RADIUS.lg,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    overflow: 'hidden',
    ...DFARM_SHADOWS.clayCard,
  },
  cardCompact: {
    width: 172,
  },
  imageWrap: {
    height: 118,
    backgroundColor: DFARM_COLORS.sageSoft,
    position: 'relative',
  },
  imageWrapCompact: {
    height: 102,
  },
  image: {
    width: '100%',
    height: '100%',
  },
  imagePlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholderGlyph: {
    fontSize: 32,
  },
  sellerChip: {
    position: 'absolute',
    top: 8,
    left: 8,
    maxWidth: '88%',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: DFARM_RADIUS.pill,
  },
  sellerChipText: {
    fontSize: 10,
    fontWeight: '800',
  },
  body: {
    padding: 10,
    gap: 4,
  },
  name: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '800',
    color: DFARM_COLORS.ink,
    minHeight: 34,
  },
  meta: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontSize: 11,
    color: DFARM_COLORS.muted,
  },
  outText: {
    fontSize: 11,
    fontWeight: '700',
    color: DFARM_COLORS.error,
  },
  lowText: {
    fontSize: 11,
    fontWeight: '700',
    color: DFARM_COLORS.warning,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  price: {
    ...DFARM_TYPOGRAPHY.h3,
    fontSize: 15,
    color: DFARM_COLORS.forest,
    fontWeight: '800',
  },
  addBtn: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: DFARM_RADIUS.md,
    backgroundColor: DFARM_COLORS.forest,
  },
  addBtnDisabled: {
    backgroundColor: DFARM_COLORS.line,
  },
  addBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: DFARM_COLORS.forest,
    borderRadius: DFARM_RADIUS.md,
    paddingHorizontal: 4,
    paddingVertical: 2,
    gap: 8,
  },
  stepBtn: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  stepCount: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    minWidth: 14,
    textAlign: 'center',
  },
});
