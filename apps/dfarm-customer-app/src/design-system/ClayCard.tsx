import React from 'react';
import { View, StyleSheet, ViewStyle, StyleProp, Pressable } from 'react-native';
import { DFARM_COLORS, DFARM_RADIUS, DFARM_SHADOWS } from './theme';

export type ClayCardVariant =
  | 'raised'
  | 'highlight'
  | 'inset'
  | 'orange'
  | 'forest'
  | 'sage'
  | 'brass';

export interface ClayCardProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  variant?: ClayCardVariant;
  active?: boolean;
  decorativeCorner?: boolean;
  onPress?: () => void;
  disabled?: boolean;
}

export const ClayCard: React.FC<ClayCardProps> = ({
  children,
  style,
  variant = 'raised',
  active = false,
  decorativeCorner = false,
  onPress,
  disabled = false,
}) => {
  const getVariantStyle = (): ViewStyle => {
    switch (variant) {
      case 'highlight':
        return styles.variantHighlight;
      case 'inset':
        return styles.variantInset;
      case 'orange':
        return styles.variantOrange;
      case 'forest':
        return styles.variantForest;
      case 'sage':
        return styles.variantSage;
      case 'brass':
        return styles.variantBrass;
      case 'raised':
      default:
        return styles.variantRaised;
    }
  };

  const innerContent = (
    <>
      <View pointerEvents="none" style={styles.specularHighlight} />
      {decorativeCorner && (
        <View
          pointerEvents="none"
          style={[
            styles.brassCorner,
            variant === 'forest' && styles.brassCornerOnForest,
          ]}
        />
      )}
      {children}
    </>
  );

  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        disabled={disabled}
        accessibilityRole="button"
        style={({ pressed }) => [
          styles.base,
          getVariantStyle(),
          active && styles.active,
          pressed && styles.pressed,
          style,
        ]}
      >
        {innerContent}
      </Pressable>
    );
  }

  return (
    <View style={[styles.base, getVariantStyle(), active && styles.active, style]}>
      {innerContent}
    </View>
  );
};

const styles = StyleSheet.create({
  base: {
    borderRadius: DFARM_RADIUS.lg,
    padding: 16,
    position: 'relative',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
  },
  variantRaised: {
    backgroundColor: DFARM_COLORS.paper,
    ...DFARM_SHADOWS.clayCard,
  },
  variantHighlight: {
    backgroundColor: DFARM_COLORS.sageSoft,
    borderColor: DFARM_COLORS.sage,
    ...DFARM_SHADOWS.clayCard,
  },
  variantInset: {
    backgroundColor: DFARM_COLORS.paperMuted,
    borderColor: DFARM_COLORS.line,
    elevation: 0,
    shadowOpacity: 0,
  },
  // Preserved backward-compatible variant key; uses light Sage surface so existing dark Ink copy stays legible
  variantOrange: {
    backgroundColor: DFARM_COLORS.sageSoft,
    borderColor: DFARM_COLORS.evergreen,
    borderWidth: 1.5,
    ...DFARM_SHADOWS.clayCard,
  },
  variantForest: {
    backgroundColor: DFARM_COLORS.forest,
    borderColor: DFARM_COLORS.evergreen,
    ...DFARM_SHADOWS.heroCard,
  },
  variantSage: {
    backgroundColor: DFARM_COLORS.sage,
    borderColor: '#C9DBC8',
    ...DFARM_SHADOWS.subtleTile,
  },
  variantBrass: {
    backgroundColor: DFARM_COLORS.brassPale,
    borderColor: DFARM_COLORS.brassBorder,
    ...DFARM_SHADOWS.subtleTile,
  },
  active: {
    borderColor: DFARM_COLORS.forest,
    borderWidth: 1.5,
    backgroundColor: DFARM_COLORS.sageSoft,
    ...DFARM_SHADOWS.clayCardActive,
  },
  specularHighlight: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 1.5,
    backgroundColor: 'rgba(255, 255, 255, 0.72)',
  },
  brassCorner: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 34,
    height: 34,
    borderTopWidth: 1.5,
    borderRightWidth: 1.5,
    borderColor: DFARM_COLORS.brass,
    borderTopRightRadius: DFARM_RADIUS.lg - 1,
    opacity: 0.75,
  },
  brassCornerOnForest: {
    borderColor: DFARM_COLORS.brassPale,
    opacity: 0.45,
  },
  pressed: {
    transform: [{ scale: 0.985 }],
    opacity: 0.93,
  },
});
