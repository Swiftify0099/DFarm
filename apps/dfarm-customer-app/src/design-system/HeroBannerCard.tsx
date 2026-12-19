import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  Pressable,
  ViewStyle,
  StyleProp,
  LayoutChangeEvent,
} from 'react-native';
import Svg, {
  Defs,
  LinearGradient,
  RadialGradient,
  Stop,
  Rect,
  Circle,
  Path,
} from 'react-native-svg';
import { DFARM_COLORS, DFARM_RADIUS, DFARM_SHADOWS } from './theme';
import { RoleHouseIcon } from '../assets/vectors/DashboardIcons';

const HERO_DAIRY_SQUARE_IMAGE = require('../assets/images/dashboard/dairy-hero-square.jpg');
const HERO_BASE_FOREST = '#0F382A';
const HERO_MID_EMERALD = '#17523B';
const HERO_ARTWORK_BLEND_COLOR = '#1D5F44';
const HERO_MIN_HEIGHT = 158;
const DEFAULT_CARD_WIDTH = 329;
const MIN_TEXT_COLUMN_WIDTH = 156;
const MAX_ARTWORK_SIZE = 188;
const MAX_ARTWORK_WIDTH_RATIO = 0.48;
const MIN_ARTWORK_SIZE = 108;

/**
 * Computes an explicit 1:1 square size for the dashboard hero image so the full
 * cow (head, body, legs) and milk can stay visible without overlapping the text
 * column across narrow phones (320dp), standard phones (360-400dp), and tablets.
 */
export function computeHeroArtworkSize(cardWidth: number, cardHeight: number): number {
  const safeWidth = Math.max(240, cardWidth || DEFAULT_CARD_WIDTH);
  const safeHeight = Math.max(HERO_MIN_HEIGHT, cardHeight || HERO_MIN_HEIGHT);
  const maxByWidth = Math.floor(safeWidth * MAX_ARTWORK_WIDTH_RATIO);
  const maxLeavingText = Math.max(MIN_ARTWORK_SIZE, Math.floor(safeWidth - MIN_TEXT_COLUMN_WIDTH));
  return Math.max(
    MIN_ARTWORK_SIZE,
    Math.min(safeHeight, maxByWidth, maxLeavingText, MAX_ARTWORK_SIZE)
  );
}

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
  const [cardSize, setCardSize] = useState({
    width: DEFAULT_CARD_WIDTH,
    height: HERO_MIN_HEIGHT,
  });

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const nextWidth = Math.round(event.nativeEvent.layout.width);
    const nextHeight = Math.round(event.nativeEvent.layout.height);
    if (nextWidth <= 0 || nextHeight <= 0) return;
    setCardSize((prev) =>
      Math.abs(prev.width - nextWidth) < 1 && Math.abs(prev.height - nextHeight) < 1
        ? prev
        : { width: nextWidth, height: nextHeight }
    );
  }, []);

  const isBrassPill = badgeVariant === 'brass';
  const pillStyle =
    badgeVariant === 'sage'
      ? styles.rolePillSage
      : badgeVariant === 'ivory'
      ? styles.rolePillIvory
      : styles.rolePillBrass;

  const pillContent = (
    <>
      {isBrassPill ? (
        <View pointerEvents="none" style={styles.rolePillMetallicBg}>
          <Svg width="100%" height="100%" viewBox="0 0 140 36" preserveAspectRatio="none">
            <Defs>
              <LinearGradient id="heroGoldPillGrad" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor="#FBF0C7" />
                <Stop offset="52%" stopColor="#F0D889" />
                <Stop offset="100%" stopColor="#DFBE64" />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="140" height="36" fill="url(#heroGoldPillGrad)" />
          </Svg>
          <View style={styles.rolePillTopShine} />
        </View>
      ) : null}
      <View style={styles.rolePillInner}>
        {roleIcon ?? <RoleHouseIcon size={14} color="#143A2C" />}
        <Text style={styles.rolePillText} numberOfLines={2}>
          {roleLabel}
        </Text>
        {onRolePress ? <Text style={styles.roleChevron}>›</Text> : null}
      </View>
    </>
  );

  const roleChip = roleLabel ? (
    onRolePress ? (
      <Pressable
        onPress={onRolePress}
        accessibilityRole="button"
        accessibilityLabel={`${roleLabel} context`}
        style={({ pressed }) => [styles.rolePill, pillStyle, pressed && styles.rolePillPressed]}
      >
        {pillContent}
      </Pressable>
    ) : (
      <View style={[styles.rolePill, pillStyle]}>{pillContent}</View>
    )
  ) : null;

  const useSquarePhoto = showPastureArtwork && !rightArtwork;
  const artworkSize = computeHeroArtworkSize(cardSize.width, cardSize.height);
  const needsVerticalFade = useSquarePhoto && cardSize.height - artworkSize > 4;

  return (
    <View
      testID={testID}
      onLayout={useSquarePhoto ? handleLayout : undefined}
      style={[
        styles.container,
        useSquarePhoto && styles.containerPremiumPhoto,
        useSquarePhoto && styles.containerRow,
        style,
      ]}
    >
      {/* Layered Forest-Emerald Backdrop, Radial Glow, Botanical Shapes & Gold Hairlines */}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg width="100%" height="100%" viewBox="0 0 360 160" preserveAspectRatio="none">
          <Defs>
            {useSquarePhoto ? (
              <>
                <LinearGradient id="heroBannerPhotoBaseGrad" x1="0" y1="0" x2="1" y2="0.6">
                  <Stop offset="0%" stopColor={HERO_BASE_FOREST} />
                  <Stop offset="44%" stopColor={HERO_MID_EMERALD} />
                  <Stop offset="100%" stopColor={HERO_ARTWORK_BLEND_COLOR} />
                </LinearGradient>
                <RadialGradient id="heroEmeraldGlow" cx="30%" cy="22%" r="58%">
                  <Stop offset="0%" stopColor="#348D62" stopOpacity="0.52" />
                  <Stop offset="52%" stopColor="#236B4A" stopOpacity="0.22" />
                  <Stop offset="100%" stopColor={HERO_MID_EMERALD} stopOpacity="0" />
                </RadialGradient>
                <RadialGradient id="heroChampagneAmbient" cx="56%" cy="48%" r="44%">
                  <Stop offset="0%" stopColor="#EAD08A" stopOpacity="0.16" />
                  <Stop offset="58%" stopColor="#D7B56A" stopOpacity="0.05" />
                  <Stop offset="100%" stopColor={HERO_ARTWORK_BLEND_COLOR} stopOpacity="0" />
                </RadialGradient>
                <LinearGradient id="heroTopSpecular" x1="0" y1="0" x2="1" y2="0">
                  <Stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.06" />
                  <Stop offset="26%" stopColor="#FFFFFF" stopOpacity="0.28" />
                  <Stop offset="66%" stopColor="#EED89A" stopOpacity="0.18" />
                  <Stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.04" />
                </LinearGradient>
              </>
            ) : (
              <LinearGradient id="heroBannerForestGrad" x1="0" y1="0" x2="1" y2="0.8">
                <Stop offset="0%" stopColor={DFARM_COLORS.forest} />
                <Stop offset="55%" stopColor="#13533B" />
                <Stop offset="100%" stopColor={DFARM_COLORS.evergreen} />
              </LinearGradient>
            )}
          </Defs>

          <Rect
            x="0"
            y="0"
            width="360"
            height="160"
            fill={useSquarePhoto ? 'url(#heroBannerPhotoBaseGrad)' : 'url(#heroBannerForestGrad)'}
          />

          {useSquarePhoto ? (
            <>
              {/* Gentle layered emerald & champagne lighting */}
              <Rect x="0" y="0" width="360" height="160" fill="url(#heroEmeraldGlow)" />
              <Rect x="0" y="0" width="360" height="160" fill="url(#heroChampagneAmbient)" />

              {/* Soft translucent botanical leaf-inspired shapes */}
              <Path
                d="M-8 16 C18 -10, 62 -4, 88 26 C56 30, 22 40, -8 16 Z"
                fill="#B5E0C2"
                opacity={0.07}
              />
              <Path
                d="M8 -8 C34 8, 52 38, 42 74 C18 54, 4 26, 8 -8 Z"
                fill="#8CC59F"
                opacity={0.05}
              />
              <Path
                d="M-12 162 C26 116, 78 106, 134 128 C96 156, 46 172, -12 162 Z"
                fill="#9ED1AF"
                opacity={0.06}
              />

              {/* Subtle sweeping champagne-gold hairline accents */}
              <Path
                d="M128 -8 C166 42, 168 116, 132 168"
                stroke="#E8CC86"
                strokeOpacity="0.2"
                strokeWidth="1"
                fill="none"
              />
              <Path
                d="M114 -12 C154 44, 156 120, 118 172"
                stroke="#E8CC86"
                strokeOpacity="0.09"
                strokeWidth="0.85"
                fill="none"
              />

              {/* Refined glass-lit top edge highlight */}
              <Rect x="0" y="0" width="360" height="1.5" fill="url(#heroTopSpecular)" />
            </>
          ) : (
            <>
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
            </>
          )}
        </Svg>
      </View>

      {/* Subtle top edge highlight for non-photo banners */}
      {!useSquarePhoto ? <View pointerEvents="none" style={styles.topShine} /> : null}
      {/* Delicate warm-gold inner rim on left edge for photo hero */}
      {useSquarePhoto ? <View pointerEvents="none" style={styles.leftRimHighlight} /> : null}

      {/* Left Content Column */}
      <View
        style={[
          styles.copyColumn,
          useSquarePhoto && styles.copyColumnFlex,
          showPastureArtwork && rightArtwork ? styles.copyColumnWithCustomArt : null,
        ]}
      >
        {greeting ? (
          <Text style={[styles.greeting, useSquarePhoto && styles.greetingPremium]} numberOfLines={2}>
            {greeting}
          </Text>
        ) : null}

        <Text style={[styles.title, useSquarePhoto && styles.titlePremium]} numberOfLines={2}>
          {title}
        </Text>

        {subtitle ? (
          <Text style={[styles.subtitle, useSquarePhoto && styles.subtitlePremium]} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}

        {roleChip}
        {footerContent ? <View style={styles.footerSlot}>{footerContent}</View> : null}
      </View>

      {/* Right Square Dairy Hero Photo with Curved Organic Blend & Gold Accent Rim */}
      {useSquarePhoto ? (
        <View
          pointerEvents="none"
          testID={testID ? `${testID}-artwork-slot` : undefined}
          style={[styles.squareArtworkSlot, { width: artworkSize }]}
        >
          <View style={[styles.squareArtworkFrame, { width: artworkSize, height: artworkSize }]}>
            <Image
              testID={testID ? `${testID}-image` : undefined}
              source={HERO_DAIRY_SQUARE_IMAGE}
              resizeMode="cover"
              accessible={false}
              style={{ width: artworkSize, height: artworkSize }}
            />
            <Svg
              width={artworkSize}
              height={artworkSize}
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              style={StyleSheet.absoluteFill}
            >
              <Defs>
                {/* objectBoundingBox: offsets are relative to each shape's own bounds */}
                <LinearGradient id="heroArtworkLeftFade" x1="0" y1="0" x2="1" y2="0">
                  <Stop offset="0%" stopColor={HERO_ARTWORK_BLEND_COLOR} stopOpacity="1" />
                  <Stop offset="34%" stopColor={HERO_ARTWORK_BLEND_COLOR} stopOpacity="0.82" />
                  <Stop offset="68%" stopColor={HERO_ARTWORK_BLEND_COLOR} stopOpacity="0.3" />
                  <Stop offset="100%" stopColor={HERO_ARTWORK_BLEND_COLOR} stopOpacity="0" />
                </LinearGradient>
                <LinearGradient id="heroArtworkGoldArc" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0%" stopColor="#EED693" stopOpacity="0.18" />
                  <Stop offset="50%" stopColor="#F4DFA3" stopOpacity="0.52" />
                  <Stop offset="100%" stopColor="#E4C578" stopOpacity="0.22" />
                </LinearGradient>
                {needsVerticalFade ? (
                  <>
                    <LinearGradient id="heroArtworkTopFade" x1="0" y1="0" x2="0" y2="1">
                      <Stop offset="0%" stopColor={HERO_ARTWORK_BLEND_COLOR} stopOpacity="0.96" />
                      <Stop offset="48%" stopColor={HERO_ARTWORK_BLEND_COLOR} stopOpacity="0.4" />
                      <Stop offset="100%" stopColor={HERO_ARTWORK_BLEND_COLOR} stopOpacity="0" />
                    </LinearGradient>
                    <LinearGradient id="heroArtworkBottomFade" x1="0" y1="0" x2="0" y2="1">
                      <Stop offset="0%" stopColor={HERO_ARTWORK_BLEND_COLOR} stopOpacity="0" />
                      <Stop offset="52%" stopColor={HERO_ARTWORK_BLEND_COLOR} stopOpacity="0.4" />
                      <Stop offset="100%" stopColor={HERO_ARTWORK_BLEND_COLOR} stopOpacity="0.96" />
                    </LinearGradient>
                  </>
                ) : null}
              </Defs>

              {/* Soft feathered asymmetric veil blending sky/grass smoothly into emerald base */}
              <Path
                d="M-1 -1 H23 C15 24, 13 62, 20 101 H-1 Z"
                fill="url(#heroArtworkLeftFade)"
              />
              {/* Seamless asymmetric emerald curve mask hugging the left edge */}
              <Path
                d="M-1 -1 H13 C5 28, 3 64, 11 101 H-1 Z"
                fill={HERO_ARTWORK_BLEND_COLOR}
              />
              {/* Whisper-thin champagne-gold arc rim where emerald meets golden sunlight */}
              <Path
                d="M13 -1 C5 28, 3 64, 11 101"
                stroke="url(#heroArtworkGoldArc)"
                strokeWidth="0.95"
                fill="none"
              />
              {needsVerticalFade ? (
                <>
                  <Rect x="0" y="0" width="100" height="10" fill="url(#heroArtworkTopFade)" />
                  <Rect x="0" y="90" width="100" height="10" fill="url(#heroArtworkBottomFade)" />
                </>
              ) : null}
            </Svg>
          </View>
        </View>
      ) : null}

      {/* Optional Custom Right Artwork */}
      {showPastureArtwork && rightArtwork ? (
        <View pointerEvents="none" style={styles.artworkSlot}>
          {rightArtwork}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    borderRadius: 24,
    minHeight: HERO_MIN_HEIGHT,
    borderWidth: 1.5,
    borderColor: '#1E6447',
    backgroundColor: DFARM_COLORS.forest,
    overflow: 'hidden',
    position: 'relative',
    justifyContent: 'center',
    ...DFARM_SHADOWS.heroCard,
  },
  containerPremiumPhoto: {
    backgroundColor: HERO_BASE_FOREST,
    borderColor: '#2E7656',
  },
  containerRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    justifyContent: 'space-between',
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
  leftRimHighlight: {
    position: 'absolute',
    top: 22,
    bottom: 22,
    left: 0,
    width: 1.5,
    backgroundColor: 'rgba(232, 204, 134, 0.2)',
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
  squareArtworkSlot: {
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'flex-end',
    flexShrink: 0,
    zIndex: 1,
    overflow: 'hidden',
  },
  squareArtworkFrame: {
    position: 'relative',
    overflow: 'hidden',
  },
  copyColumn: {
    position: 'relative',
    zIndex: 2,
    paddingVertical: 16,
    paddingHorizontal: 18,
    alignItems: 'flex-start',
    justifyContent: 'center',
    minWidth: 0,
  },
  copyColumnFlex: {
    flex: 1,
    paddingLeft: 14,
    paddingRight: 4,
  },
  copyColumnWithCustomArt: {
    width: '61%',
    paddingRight: 8,
  },
  greeting: {
    fontSize: 13,
    fontWeight: '600',
    color: '#D7E7DB',
    marginBottom: 2,
  },
  greetingPremium: {
    fontSize: 12.5,
    letterSpacing: 0.2,
    color: '#CDE3D5',
    marginBottom: 3,
  },
  title: {
    fontSize: 22,
    lineHeight: 27,
    fontWeight: '800',
    letterSpacing: -0.4,
    color: '#FFFFFF',
  },
  titlePremium: {
    fontSize: 22,
    lineHeight: 26,
    letterSpacing: -0.45,
    color: '#FFFFFF',
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
    color: '#EAF4EC',
    marginTop: 2,
  },
  subtitlePremium: {
    fontSize: 12.5,
    lineHeight: 17,
    color: '#E2F1E7',
    marginTop: 3,
  },
  rolePill: {
    marginTop: 12,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    maxWidth: '100%',
    overflow: 'hidden',
    position: 'relative',
  },
  rolePillMetallicBg: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  rolePillTopShine: {
    position: 'absolute',
    top: 0,
    left: 10,
    right: 10,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.62)',
  },
  rolePillInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6,
    paddingHorizontal: 11,
  },
  rolePillBrass: {
    backgroundColor: '#F3DF8E',
    borderColor: '#E8CE7A',
    shadowColor: '#0A2219',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 5,
    elevation: 3,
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
    color: '#143A2C',
    flexShrink: 1,
  },
  roleChevron: {
    fontSize: 17,
    lineHeight: 17,
    fontWeight: '700',
    color: '#143A2C',
    marginLeft: 1,
  },
  footerSlot: {
    marginTop: 12,
    width: '100%',
  },
});
