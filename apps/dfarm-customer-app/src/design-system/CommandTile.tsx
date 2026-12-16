import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ViewStyle,
  StyleProp,
} from 'react-native';
import {
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_SHADOWS,
  DFARM_TILE_TINTS,
  type DDFarmAccentTone,
} from './theme';
import { ChevronRightIcon } from '../assets/vectors/DashboardIcons';

export interface CommandTileProps {
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  tone?: DDFarmAccentTone;
  badgeText?: string;
  onPress?: () => void;
  disabled?: boolean;
  showArrow?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export const CommandTile: React.FC<CommandTileProps> = ({
  title,
  subtitle,
  icon,
  tone = 'forest',
  badgeText,
  onPress,
  disabled = false,
  showArrow = true,
  style,
  testID,
}) => {
  const palette = DFARM_TILE_TINTS[tone] || DFARM_TILE_TINTS.forest;

  const inner = (
    <>
      <View pointerEvents="none" style={styles.topSpecular} />
      {/* Subtle top-left corner tint aura matching Owner Dashboard reference without reducing Ink contrast */}
      <View
        pointerEvents="none"
        style={[styles.cornerAura, { backgroundColor: palette.softBg }]}
      />

      {badgeText ? (
        <View
          style={[
            styles.badgePill,
            { backgroundColor: palette.softBg, borderColor: palette.border },
          ]}
        >
          <Text style={[styles.badgeText, { color: palette.color }]} numberOfLines={1}>
            {badgeText}
          </Text>
        </View>
      ) : null}

      <View
        style={[
          styles.iconSlot,
          { backgroundColor: palette.softBg, borderColor: palette.border },
        ]}
      >
        {icon}
      </View>

      <Text style={styles.title} numberOfLines={2}>
        {title}
      </Text>

      {subtitle ? (
        <Text style={styles.subtitle} numberOfLines={1}>
          {subtitle}
        </Text>
      ) : null}

      {showArrow ? (
        <View
          pointerEvents="none"
          style={[
            styles.arrowBadge,
            { borderColor: palette.border },
          ]}
        >
          <ChevronRightIcon size={13} color={palette.color} />
        </View>
      ) : null}
    </>
  );

  if (onPress) {
    return (
      <Pressable
        testID={testID}
        onPress={onPress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ disabled }}
        style={({ pressed }) => [
          styles.tile,
          disabled && styles.tileDisabled,
          pressed && !disabled && styles.tilePressed,
          style,
        ]}
      >
        {inner}
      </Pressable>
    );
  }

  return (
    <View testID={testID} style={[styles.tile, disabled && styles.tileDisabled, style]}>
      {inner}
    </View>
  );
};

const styles = StyleSheet.create({
  tile: {
    backgroundColor: DFARM_COLORS.paper,
    borderRadius: DFARM_RADIUS.lg,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    paddingHorizontal: 8,
    paddingTop: 14,
    paddingBottom: 32,
    minHeight: 130,
    alignItems: 'center',
    justifyContent: 'flex-start',
    position: 'relative',
    overflow: 'hidden',
    ...DFARM_SHADOWS.subtleTile,
  },
  tilePressed: {
    transform: [{ scale: 0.975 }],
    opacity: 0.92,
  },
  tileDisabled: {
    opacity: 0.55,
  },
  topSpecular: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 1.5,
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
  },
  cornerAura: {
    position: 'absolute',
    top: -28,
    left: -28,
    width: 78,
    height: 78,
    borderRadius: 39,
    opacity: 0.55,
  },
  badgePill: {
    position: 'absolute',
    top: 8,
    right: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    maxWidth: 72,
    zIndex: 2,
  },
  badgeText: {
    fontSize: 9,
    fontWeight: '800',
  },
  iconSlot: {
    width: 46,
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 7,
    zIndex: 1,
  },
  title: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '700',
    color: DFARM_COLORS.ink,
    textAlign: 'center',
    letterSpacing: -0.2,
    paddingHorizontal: 3,
    zIndex: 1,
  },
  subtitle: {
    fontSize: 10,
    lineHeight: 13,
    color: DFARM_COLORS.muted,
    textAlign: 'center',
    marginTop: 2,
    paddingHorizontal: 4,
    zIndex: 1,
  },
  arrowBadge: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1,
    backgroundColor: 'rgba(255, 254, 250, 0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
});
