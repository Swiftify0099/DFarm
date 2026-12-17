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

export interface KpiCardProps {
  label: string;
  value: string | number;
  subtitle?: string;
  trendText?: string;
  trendDirection?: 'up' | 'down' | 'neutral';
  icon?: React.ReactNode;
  tone?: DDFarmAccentTone;
  layout?: 'row' | 'compact';
  loading?: boolean;
  subtitleNumberOfLines?: number;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export const KpiCard: React.FC<KpiCardProps> = ({
  label,
  value,
  subtitle,
  trendText,
  trendDirection = 'up',
  icon,
  tone = 'forest',
  layout = 'row',
  loading = false,
  subtitleNumberOfLines = 2,
  onPress,
  style,
  testID,
}) => {
  const palette = DFARM_TILE_TINTS[tone] || DFARM_TILE_TINTS.forest;
  const trendColor =
    trendDirection === 'down'
      ? DFARM_COLORS.error
      : trendDirection === 'neutral'
      ? DFARM_COLORS.muted
      : DFARM_COLORS.success;

  const displayValue = loading ? '—' : String(value);

  const content =
    layout === 'compact' ? (
      <View style={styles.compactWrap}>
        <View style={styles.compactTopRow}>
          {icon ? (
            <View
              style={[
                styles.iconBoxCompact,
                { backgroundColor: palette.softBg, borderColor: palette.border },
              ]}
            >
              {icon}
            </View>
          ) : null}
          {trendText && !loading ? (
            <Text style={[styles.trendTextCompact, { color: trendColor }]} numberOfLines={1}>
              {trendText}
            </Text>
          ) : null}
        </View>
        <Text style={styles.labelCompact} numberOfLines={2}>
          {label}
        </Text>
        <Text style={styles.valueCompact} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
          {displayValue}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitleText} numberOfLines={subtitleNumberOfLines}>
            {subtitle}
          </Text>
        ) : null}
      </View>
    ) : (
      <View style={styles.rowWrap}>
        {icon ? (
          <View
            style={[
              styles.iconBoxRow,
              { backgroundColor: palette.softBg, borderColor: palette.border },
            ]}
          >
            {icon}
          </View>
        ) : null}
        <View style={styles.copyCol}>
          <Text style={styles.labelRow} numberOfLines={2}>
            {label}
          </Text>
          <View style={styles.valueLine}>
            <Text style={styles.valueRow} numberOfLines={1}>
              {displayValue}
            </Text>
            {trendText && !loading ? (
              <Text style={[styles.trendTextRow, { color: trendColor }]} numberOfLines={1}>
                {trendText}
              </Text>
            ) : null}
          </View>
          {subtitle ? (
            <Text style={styles.subtitleText} numberOfLines={subtitleNumberOfLines}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>
    );

  if (onPress) {
    return (
      <Pressable
        testID={testID}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${displayValue}`}
        style={({ pressed }) => [
          styles.card,
          layout === 'compact' ? styles.cardCompact : styles.cardRow,
          pressed && styles.pressed,
          style,
        ]}
      >
        <View pointerEvents="none" style={styles.topSpecular} />
        {content}
      </Pressable>
    );
  }

  return (
    <View
      testID={testID}
      style={[
        styles.card,
        layout === 'compact' ? styles.cardCompact : styles.cardRow,
        style,
      ]}
    >
      <View pointerEvents="none" style={styles.topSpecular} />
      {content}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: DFARM_COLORS.paper,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    overflow: 'hidden',
    position: 'relative',
    ...DFARM_SHADOWS.subtleTile,
  },
  cardRow: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 74,
    justifyContent: 'center',
  },
  cardCompact: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 9,
    paddingVertical: 10,
    minHeight: 96,
  },
  topSpecular: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 1.2,
    backgroundColor: 'rgba(255, 255, 255, 0.85)',
  },
  pressed: {
    transform: [{ scale: 0.98 }],
    opacity: 0.92,
  },
  rowWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  iconBoxRow: {
    width: 44,
    height: 44,
    borderRadius: DFARM_RADIUS.sm + 2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  copyCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  labelRow: {
    fontSize: 12,
    fontWeight: '600',
    color: DFARM_COLORS.muted,
  },
  valueLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: 6,
  },
  valueRow: {
    fontSize: 20,
    lineHeight: 24,
    fontWeight: '800',
    letterSpacing: -0.4,
    color: DFARM_COLORS.ink,
    flexShrink: 1,
  },
  trendTextRow: {
    fontSize: 12,
    fontWeight: '800',
  },
  compactWrap: {
    gap: 4,
    minWidth: 0,
  },
  compactTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  iconBoxCompact: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trendTextCompact: {
    fontSize: 11,
    fontWeight: '800',
  },
  labelCompact: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
    color: DFARM_COLORS.muted,
    marginTop: 2,
  },
  valueCompact: {
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
    color: DFARM_COLORS.ink,
  },
  subtitleText: {
    fontSize: 10,
    color: DFARM_COLORS.muted,
  },
});
