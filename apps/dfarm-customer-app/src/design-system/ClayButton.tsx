import React from 'react';
import {
  Pressable,
  Text,
  StyleSheet,
  ActivityIndicator,
  ViewStyle,
  TextStyle,
  StyleProp,
  View,
} from 'react-native';
import { DFARM_COLORS, DFARM_RADIUS, DFARM_SHADOWS } from './theme';

export type ClayButtonVariant =
  | 'primary'
  | 'secondary'
  | 'outline'
  | 'ghost'
  | 'danger'
  | 'brass'
  | 'sage';

export interface ClayButtonProps {
  title: string;
  onPress: () => void;
  variant?: ClayButtonVariant;
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const ClayButton: React.FC<ClayButtonProps> = ({
  title,
  onPress,
  variant = 'primary',
  size = 'lg',
  loading = false,
  disabled = false,
  style,
  textStyle,
  leftIcon,
  rightIcon,
}) => {
  const isInteractive = !disabled && !loading;

  const getContainerStyle = (): ViewStyle => {
    switch (variant) {
      case 'secondary':
        return styles.secondaryContainer;
      case 'outline':
        return styles.outlineContainer;
      case 'ghost':
        return styles.ghostContainer;
      case 'danger':
        return styles.dangerContainer;
      case 'brass':
        return styles.brassContainer;
      case 'sage':
        return styles.sageContainer;
      case 'primary':
      default:
        return styles.primaryContainer;
    }
  };

  const getTextStyle = (): TextStyle => {
    switch (variant) {
      case 'secondary':
        return styles.secondaryText;
      case 'outline':
        return styles.outlineText;
      case 'ghost':
        return styles.ghostText;
      case 'danger':
        return styles.dangerText;
      case 'brass':
        return styles.brassText;
      case 'sage':
        return styles.sageText;
      case 'primary':
      default:
        return styles.primaryText;
    }
  };

  const getSizeStyle = (): ViewStyle => {
    switch (size) {
      case 'sm':
        return styles.sizeSm;
      case 'md':
        return styles.sizeMd;
      case 'lg':
      default:
        return styles.sizeLg;
    }
  };

  return (
    <Pressable
      onPress={onPress}
      disabled={!isInteractive}
      accessibilityRole="button"
      accessibilityState={{ disabled: !isInteractive, busy: loading }}
      style={({ pressed }) => [
        styles.base,
        getContainerStyle(),
        getSizeStyle(),
        disabled && styles.disabledContainer,
        pressed && isInteractive && styles.pressed,
        style,
      ]}
    >
      <View style={styles.topSpecular} />
      {loading ? (
        <ActivityIndicator
          size="small"
          color={variant === 'primary' || variant === 'danger' ? '#FFFFFF' : DFARM_COLORS.forest}
        />
      ) : (
        <View style={styles.contentRow}>
          {leftIcon && <View style={styles.iconMargin}>{leftIcon}</View>}
          <Text
            style={[
              styles.baseText,
              getTextStyle(),
              disabled && styles.disabledText,
              textStyle,
            ]}
          >
            {title}
          </Text>
          {rightIcon && <View style={styles.iconMargin}>{rightIcon}</View>}
        </View>
      )}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  base: {
    borderRadius: DFARM_RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    overflow: 'hidden',
  },
  sizeSm: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    minHeight: 38,
  },
  sizeMd: {
    paddingVertical: 12,
    paddingHorizontal: 22,
    minHeight: 46,
  },
  sizeLg: {
    paddingVertical: 15,
    paddingHorizontal: 28,
    minHeight: 54,
  },
  primaryContainer: {
    backgroundColor: DFARM_COLORS.forest,
    borderWidth: 1,
    borderColor: DFARM_COLORS.evergreen,
    ...DFARM_SHADOWS.clayButton,
  },
  secondaryContainer: {
    backgroundColor: DFARM_COLORS.paper,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    ...DFARM_SHADOWS.claySecondaryButton,
  },
  outlineContainer: {
    backgroundColor: 'transparent',
    borderWidth: 1.5,
    borderColor: DFARM_COLORS.forest,
  },
  ghostContainer: {
    backgroundColor: 'transparent',
  },
  dangerContainer: {
    backgroundColor: DFARM_COLORS.error,
    borderWidth: 1,
    borderColor: '#8B332A',
    ...DFARM_SHADOWS.clayButton,
  },
  brassContainer: {
    backgroundColor: DFARM_COLORS.brassPale,
    borderWidth: 1,
    borderColor: DFARM_COLORS.brassBorder,
    ...DFARM_SHADOWS.claySecondaryButton,
  },
  sageContainer: {
    backgroundColor: DFARM_COLORS.sageSoft,
    borderWidth: 1,
    borderColor: DFARM_COLORS.sage,
    ...DFARM_SHADOWS.claySecondaryButton,
  },
  disabledContainer: {
    backgroundColor: '#E8ECE4',
    borderColor: '#D8DFD4',
    shadowOpacity: 0,
    elevation: 0,
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    maxWidth: '100%',
  },
  iconMargin: {
    marginHorizontal: 6,
    flexShrink: 0,
  },
  baseText: {
    fontWeight: '700',
    letterSpacing: 0.2,
    flexShrink: 1,
    textAlign: 'center',
  },
  primaryText: {
    color: '#FFFFFF',
    fontSize: 16,
  },
  secondaryText: {
    color: DFARM_COLORS.ink,
    fontSize: 15,
  },
  outlineText: {
    color: DFARM_COLORS.forest,
    fontSize: 15,
  },
  ghostText: {
    color: DFARM_COLORS.evergreen,
    fontSize: 14,
  },
  dangerText: {
    color: '#FFFFFF',
    fontSize: 15,
  },
  brassText: {
    color: DFARM_COLORS.brassInk,
    fontSize: 15,
  },
  sageText: {
    color: DFARM_COLORS.forest,
    fontSize: 15,
  },
  disabledText: {
    color: '#8B968D',
  },
  topSpecular: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 1.5,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
  },
  pressed: {
    transform: [{ scale: 0.975 }],
    opacity: 0.92,
  },
});
