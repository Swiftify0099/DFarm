import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import type { BuyerCatalogItem } from '../../features/buyer/buyerApi';
import { formatPackUnit, formatRupees, getStockBadgeInfo } from '../../features/buyer/buyerFormat';
import { getBuyerProductImageSource } from '../../features/buyer/buyerMedia';
import { BUYER_COLORS, BUYER_RADIUS, BUYER_SHADOWS } from './buyerTheme';

export interface BuyerProductCardProps {
  product: BuyerCatalogItem;
  quantityInCart: number;
  variant?: 'grid' | 'list';
  cardWidth?: number;
  showStockBadge?: boolean;
  showSellerMeta?: boolean;
  onPress: () => void;
  onAdd: () => void;
  onIncrement: () => void;
  onDecrement: () => void;
}

export const BuyerProductCard: React.FC<BuyerProductCardProps> = ({
  product,
  quantityInCart,
  variant = 'grid',
  cardWidth,
  showStockBadge = variant === 'list',
  showSellerMeta = false,
  onPress,
  onAdd,
  onIncrement,
  onDecrement,
}) => {
  const imageSource = getBuyerProductImageSource(product);
  const isMilkPouch = product.ownershipType === 'DAIRY_MILK';
  const stockInfo = getStockBadgeInfo(product);
  const canAdd = product.isAvailable && product.sellingPrice !== null;
  const packLabel = formatPackUnit(product.packSize, product.unit);

  const renderBadge = () => {
    const badgeStyle =
      stockInfo.tone === 'inStock'
        ? styles.badgeInStock
        : stockInfo.tone === 'lowStock'
          ? styles.badgeLowStock
          : styles.badgeOut;
    const textStyle =
      stockInfo.tone === 'inStock'
        ? styles.badgeTextInStock
        : stockInfo.tone === 'lowStock'
          ? styles.badgeTextLowStock
          : styles.badgeTextOut;

    return (
      <View style={[styles.stockBadge, badgeStyle]}>
        <Text style={[styles.stockBadgeText, textStyle]} numberOfLines={1}>
          {stockInfo.label}
        </Text>
      </View>
    );
  };

  const renderAction = (isList: boolean) => {
    if (quantityInCart > 0) {
      return (
        <View style={[styles.stepper, isList && styles.stepperList]}>
          <Pressable
            onPress={(e) => {
              e.stopPropagation();
              onDecrement();
            }}
            hitSlop={6}
            style={styles.stepBtn}
            accessibilityRole="button"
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
            hitSlop={6}
            style={styles.stepBtn}
            accessibilityRole="button"
            accessibilityLabel={`Increase ${product.name}`}
          >
            <Text style={styles.stepBtnText}>+</Text>
          </Pressable>
        </View>
      );
    }

    return (
      <Pressable
        disabled={!canAdd}
        onPress={(e) => {
          e.stopPropagation();
          onAdd();
        }}
        style={[styles.addBtn, isList && styles.addBtnList, !canAdd && styles.addBtnDisabled]}
        accessibilityRole="button"
        accessibilityLabel={`Add ${product.name} to cart`}
      >
        <Text style={[styles.addBtnText, !canAdd && styles.addBtnTextDisabled]}>
          {canAdd ? 'Add +' : 'N/A'}
        </Text>
      </Pressable>
    );
  };

  if (variant === 'list') {
    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`${product.name} from ${product.sellerName}`}
        style={styles.listCard}
      >
        <View style={[styles.listImageWrap, isMilkPouch && styles.milkImageWell]}>
          <Image
            source={imageSource}
            style={styles.listImage}
            resizeMode={isMilkPouch ? 'contain' : 'cover'}
          />
        </View>

        <View style={styles.listBody}>
          <View style={styles.listTopRow}>
            <Text style={styles.listName} numberOfLines={1}>
              {product.name}
            </Text>
            {showStockBadge ? renderBadge() : null}
          </View>

          <Text style={styles.listPack} numberOfLines={1}>
            {packLabel}
            {showSellerMeta ? ` • ${product.sellerName}` : ''}
          </Text>

          <View style={styles.listFooterRow}>
            <Text style={styles.listPrice}>{formatRupees(product.sellingPrice)}</Text>
            {renderAction(true)}
          </View>
        </View>
      </Pressable>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${product.name} from ${product.sellerName}`}
      style={[styles.gridCard, cardWidth ? { width: cardWidth } : undefined]}
    >
      <View style={styles.gridImageWrap}>
        <Image
          source={imageSource}
          style={styles.gridImage}
          resizeMode="cover"
        />
        {!product.isAvailable ? (
          <View style={styles.gridBadgeOverlay}>{renderBadge()}</View>
        ) : null}
      </View>

      <View style={styles.gridBody}>
        <Text style={styles.gridName} numberOfLines={1}>
          {product.name}
        </Text>
        <Text style={styles.gridPack} numberOfLines={1}>
          {packLabel}
          {showSellerMeta ? ` • ${product.sellerName}` : ''}
        </Text>

        <View style={styles.gridFooterRow}>
          <Text style={styles.gridPrice}>{formatRupees(product.sellingPrice)}</Text>
          {renderAction(false)}
        </View>
      </View>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  // Vertical grid card (Buyer Home Milk Products & Central Store)
  gridCard: {
    width: 164,
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: BUYER_RADIUS.lg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    padding: 7,
    gap: 7,
    ...BUYER_SHADOWS.card,
  },
  gridImageWrap: {
    width: '100%',
    height: 112,
    borderRadius: BUYER_RADIUS.md,
    backgroundColor: BUYER_COLORS.ivorySoft,
    overflow: 'hidden',
    position: 'relative',
  },
  milkImageWell: {
    backgroundColor: '#F3F1E8',
    paddingVertical: 2,
  },
  gridImage: {
    width: '100%',
    height: '100%',
  },
  gridBadgeOverlay: {
    position: 'absolute',
    top: 6,
    left: 6,
  },
  gridBody: {
    paddingHorizontal: 2,
    gap: 2,
  },
  gridName: {
    fontSize: 13.5,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
    letterSpacing: -0.2,
  },
  gridPack: {
    fontSize: 11.5,
    fontWeight: '500',
    color: BUYER_COLORS.muted,
  },
  gridFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
    gap: 6,
  },
  gridPrice: {
    fontSize: 15.5,
    fontWeight: '800',
    color: BUYER_COLORS.ink,
  },

  // Horizontal list card (Products / Categories screen)
  listCard: {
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
  listImageWrap: {
    width: 82,
    height: 82,
    borderRadius: BUYER_RADIUS.md,
    backgroundColor: BUYER_COLORS.ivorySoft,
    overflow: 'hidden',
  },
  listImage: {
    width: '100%',
    height: '100%',
  },
  listBody: {
    flex: 1,
    minWidth: 0,
    gap: 3,
    justifyContent: 'space-between',
  },
  listTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  listName: {
    flex: 1,
    fontSize: 15.5,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
    letterSpacing: -0.2,
  },
  listPack: {
    fontSize: 12.5,
    fontWeight: '500',
    color: BUYER_COLORS.muted,
  },
  listFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    gap: 8,
  },
  listPrice: {
    fontSize: 17,
    fontWeight: '800',
    color: BUYER_COLORS.ink,
  },

  // Badges
  stockBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: BUYER_RADIUS.pill,
  },
  badgeInStock: {
    backgroundColor: BUYER_COLORS.sagePillBg,
  },
  badgeLowStock: {
    backgroundColor: BUYER_COLORS.amberBg,
  },
  badgeOut: {
    backgroundColor: BUYER_COLORS.errorBg,
  },
  stockBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  badgeTextInStock: {
    color: BUYER_COLORS.sagePillText,
  },
  badgeTextLowStock: {
    color: BUYER_COLORS.amberText,
  },
  badgeTextOut: {
    color: BUYER_COLORS.errorText,
  },

  // Add + button & stepper
  addBtn: {
    backgroundColor: BUYER_COLORS.forest,
    paddingHorizontal: 13,
    height: 29,
    borderRadius: BUYER_RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addBtnList: {
    paddingHorizontal: 18,
    height: 32,
  },
  addBtnDisabled: {
    backgroundColor: BUYER_COLORS.lineSoft,
  },
  addBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  addBtnTextDisabled: {
    color: BUYER_COLORS.muted,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BUYER_COLORS.forest,
    borderRadius: BUYER_RADIUS.pill,
    height: 29,
    paddingHorizontal: 5,
    gap: 8,
  },
  stepperList: {
    height: 32,
    paddingHorizontal: 8,
    gap: 10,
  },
  stepBtn: {
    width: 20,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 18,
  },
  stepCount: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    minWidth: 14,
    textAlign: 'center',
  },
});
