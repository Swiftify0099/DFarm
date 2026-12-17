import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ViewStyle,
  StyleProp,
} from 'react-native';
import Svg, { Defs, LinearGradient, Stop, Rect, Circle } from 'react-native-svg';
import { DFARM_COLORS, DFARM_RADIUS, DFARM_SHADOWS } from './theme';
import { HeroPastureIllustration, RoleHouseIcon } from '../assets/vectors/DashboardIcons';

export interface HeroBannerCardProps {
  greeting?: string;
  title: string;
  subtitle?: string;
  roleLabel?: string;
  onRolePress?: () => void;
  roleIcon?: React.ReactNode;
  rightArtwork?: React.ReactNode;
  showPastureArtwork?: boolean;
  badgeVariant?: 'brass' | 'sage' | 'ivory';
  footerContent?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export const HeroBannerCard: React.FC<HeroBannerCardProps> = ({
  greeting,
  title,
  subtitle,
  roleLabel,
  onRolePress,
  roleIcon,
  rightArtwork,
  showPastureArtwork = true,
  badgeVariant = 'brass',
  footerContent,
  style,
  testID,
}) => {
  const pillStyle =
    badgeVariant === 'sage'
      ? styles.rolePillSage
      : badgeVariant === 'ivory'
      ? styles.rolePillIvory
      : styles.rolePillBrass;

  const roleChip = roleLabel ? (
    onRolePress ? (
      <Pressable
        onPress={onRolePress}
        accessibilityRole="button"
        accessibilityLabel={`${roleLabel} context`}
        style={({ pressed }) => [styles.rolePill, pillStyle, pressed && styles.rolePillPressed]}
      >
        {roleIcon ?? <RoleHouseIcon size={15} color={DFARM_COLORS.forest} />}
        <Text style={styles.rolePillText} numberOfLines={2}>
          {roleLabel}
        </Text>
        <Text style={styles.roleChevron}>›</Text>
      </Pressable>
    ) : (
      <View style={[styles.rolePill, pillStyle]}>
        {roleIcon ?? <RoleHouseIcon size={15} color={DFARM_COLORS.forest} />}
        <Text style={styles.rolePillText} numberOfLines={2}>
          {roleLabel}
        </Text>
      </View>
    )
  ) : null;

  return (
    <View testID={testID} style={[styles.container, style]}>
      {/* Forest-to-Evergreen Backdrop with Subtle Brass Ring Accents */}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg width="100%" height="100%" viewBox="0 0 360 176" preserveAspectRatio="none">
          <Defs>
            <LinearGradient id="heroBannerForestGrad" x1="0" y1="0" x2="1" y2="0.8">
              <Stop offset="0%" stopColor={DFARM_COLORS.forest} />
              <Stop offset="55%" stopColor="#13533B" />
              <Stop offset="100%" stopColor={DFARM_COLORS.evergreen} />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="360" height="176" fill="url(#heroBannerForestGrad)" />
          <Circle
            cx="332"
            cy="12"
            r="74"
            stroke="rgba(216, 194, 143, 0.35)"
            strokeWidth="1"
            fill="none"
          />
          <Circle
            cx="332"
            cy="12"
            r="52"
            stroke="rgba(216, 194, 143, 0.25)"
            strokeWidth="1"
            fill="none"
          />
        </Svg>
      </View>

      {/* Top Specular Edge */}
      <View pointerEvents="none" style={styles.topShine} />

      {/* Right Pasture Artwork */}
      {showPastureArtwork && (
        <View pointerEvents="none" style={styles.artworkSlot}>
          {rightArtwork ?? <HeroPastureIllustration width={174} height={184} />}
        </View>
      )}

      {/* Left Content Column */}
      <View style={[styles.copyColumn, showPastureArtwork && styles.copyColumnWithArt]}>
        {greeting ? (
          <Text style={styles.greeting} numberOfLines={2}>
            {greeting}
          </Text>
        ) : null}

        <Text style={styles.title} numberOfLines={2}>
          {title}
        </Text>

        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}

        {roleChip}
        {footerContent ? <View style={styles.footerSlot}>{footerContent}</View> : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    borderRadius: 24,
    minHeight: 156,
    borderWidth: 1.5,
    borderColor: '#1E6447',
    backgroundColor: DFARM_COLORS.forest,
    overflow: 'hidden',
    position: 'relative',
    justifyContent: 'center',
    ...DFARM_SHADOWS.heroCard,
  },
  topShine: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 1.5,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    zIndex: 3,
  },
  artworkSlot: {
    position: 'absolute',
    right: -2,
    top: -6,
    bottom: -6,
    justifyContent: 'center',
    alignItems: 'flex-end',
    zIndex: 1,
  },
  copyColumn: {
    position: 'relative',
    zIndex: 2,
    paddingVertical: 18,
    paddingHorizontal: 18,
    alignItems: 'flex-start',
    minWidth: 0,
  },
  copyColumnWithArt: {
    width: '61%',
    paddingRight: 8,
  },
  greeting: {
    fontSize: 13,
    fontWeight: '600',
    color: '#D7E7DB',
    marginBottom: 2,
  },
  title: {
    fontSize: 22,
    lineHeight: 27,
    fontWeight: '800',
    letterSpacing: -0.4,
    color: '#FFFFFF',
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
    color: '#EAF4EC',
    marginTop: 2,
  },
  rolePill: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    maxWidth: '100%',
  },
  rolePillBrass: {
    backgroundColor: '#F3DF8E',
    borderColor: '#E1C464',
  },
  rolePillSage: {
    backgroundColor: DFARM_COLORS.sage,
    borderColor: '#C5D8C4',
  },
  rolePillIvory: {
    backgroundColor: DFARM_COLORS.ivory,
    borderColor: DFARM_COLORS.line,
  },
  rolePillPressed: {
    opacity: 0.88,
    transform: [{ scale: 0.97 }],
  },
  rolePillText: {
    fontSize: 13,
    fontWeight: '800',
    color: DFARM_COLORS.forest,
    flexShrink: 1,
  },
  roleChevron: {
    fontSize: 17,
    lineHeight: 17,
    fontWeight: '700',
    color: DFARM_COLORS.forest,
    marginLeft: 1,
  },
  footerSlot: {
    marginTop: 12,
    width: '100%',
  },
});
