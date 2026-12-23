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
  G,
} from 'react-native-svg';
import { DFARM_COLORS, DFARM_RADIUS, DFARM_SHADOWS } from './theme';
import { ChevronRightIcon, RoleHouseIcon } from '../assets/vectors/DashboardIcons';

const HERO_DAIRY_SQUARE_IMAGE = require('../assets/images/dashboard/dairy-hero-square.jpg');
const HERO_DEEP_FOREST = '#013414';
const HERO_MID_FOREST = '#07451C';
const HERO_RIGHT_EMERALD = '#115625';
const HERO_BORDER_GREEN = '#2A7A2F';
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
  const isCompactCard = cardSize.width < 312;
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
          <Svg width="100%" height="100%" viewBox="0 0 160 40" preserveAspectRatio="none">
            <Defs>
              <LinearGradient id="heroGoldPillGrad" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor="#FCD87A" />
                <Stop offset="50%" stopColor="#F2BD45" />
                <Stop offset="100%" stopColor="#E19F26" />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="160" height="40" fill="url(#heroGoldPillGrad)" />
          </Svg>
          <View style={styles.rolePillTopShine} />
        </View>
      ) : null}
      <View style={[styles.rolePillInner, isCompactCard && styles.rolePillInnerCompact]}>
        {roleIcon ?? <RoleHouseIcon size={isCompactCard ? 13 : 14} color="#073118" />}
        <Text
          style={[styles.rolePillText, isCompactCard && styles.rolePillTextCompact]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.82}
        >
          {roleLabel}
        </Text>
        {onRolePress ? (
          <ChevronRightIcon size={isCompactCard ? 12 : 13} color="#073118" />
        ) : null}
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

  // Dynamic seam coordinates linking the deep forest-green left card seamlessly
  // into the uncropped right dairy photograph without touching the cow's ear or milk can.
  const cw = Math.max(240, cardSize.width || DEFAULT_CARD_WIDTH);
  const ch = Math.max(HERO_MIN_HEIGHT, cardSize.height || HERO_MIN_HEIGHT);
  const artLeft = cw - artworkSize;
  const seamTopX = artLeft + Math.round(artworkSize * 0.14);
  const seamCtrl1X = artLeft - Math.round(artworkSize * 0.03);
  const seamCtrl2X = artLeft - Math.round(artworkSize * 0.07);
  const seamBotX = artLeft + Math.round(artworkSize * 0.06);

  // Subtle barn/silo/rolling-field watermark anchored gracefully left of the seam
  const barnAnchorX = Math.max(108, artLeft - 62);
  const barnAnchorY = ch - 52;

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
      {/* Base Forest-Emerald Backdrop */}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${useSquarePhoto ? cw : 360} ${useSquarePhoto ? ch : 160}`}
          preserveAspectRatio="none"
        >
          <Defs>
            {useSquarePhoto ? (
              <>
                <LinearGradient id="heroBannerPhotoBaseGrad" x1="0" y1="0" x2="1" y2="0.45">
                  <Stop offset="0%" stopColor={HERO_DEEP_FOREST} />
                  <Stop offset="48%" stopColor={HERO_MID_FOREST} />
                  <Stop offset="100%" stopColor={HERO_RIGHT_EMERALD} />
                </LinearGradient>
                <RadialGradient id="heroEmeraldGlow" cx="32%" cy="18%" r="60%">
                  <Stop offset="0%" stopColor="#1E7B37" stopOpacity="0.42" />
                  <Stop offset="55%" stopColor="#0E5322" stopOpacity="0.16" />
                  <Stop offset="100%" stopColor={HERO_DEEP_FOREST} stopOpacity="0" />
                </RadialGradient>
                <RadialGradient id="heroChampagneAmbient" cx="56%" cy="32%" r="36%">
                  <Stop offset="0%" stopColor="#F5DA7F" stopOpacity="0.22" />
                  <Stop offset="55%" stopColor="#C9A243" stopOpacity="0.06" />
                  <Stop offset="100%" stopColor={HERO_RIGHT_EMERALD} stopOpacity="0" />
                </RadialGradient>
                <LinearGradient id="heroTopSpecular" x1="0" y1="0" x2="1" y2="0">
                  <Stop offset="0%" stopColor="#7DC278" stopOpacity="0.18" />
                  <Stop offset="28%" stopColor="#9CE092" stopOpacity="0.42" />
                  <Stop offset="62%" stopColor="#F6DD89" stopOpacity="0.32" />
                  <Stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.08" />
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
            width={useSquarePhoto ? cw : 360}
            height={useSquarePhoto ? ch : 160}
            fill={useSquarePhoto ? 'url(#heroBannerPhotoBaseGrad)' : 'url(#heroBannerForestGrad)'}
          />

          {useSquarePhoto ? (
            <>
              <Rect x="0" y="0" width={cw} height={ch} fill="url(#heroEmeraldGlow)" />
              <Rect x="0" y="0" width={cw} height={ch} fill="url(#heroChampagneAmbient)" />
              <Rect x="0" y="0" width={cw} height="1.5" fill="url(#heroTopSpecular)" />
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

      {/* Right Square Dairy Hero Photo (1:1 crisp, un-stretched, full cow + milk can) */}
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
            {needsVerticalFade ? (
              <Svg
                width={artworkSize}
                height={artworkSize}
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                style={StyleSheet.absoluteFill}
              >
                <Defs>
                  <LinearGradient id="heroArtworkTopFade" x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0%" stopColor={HERO_MID_FOREST} stopOpacity="1" />
                    <Stop offset="42%" stopColor={HERO_RIGHT_EMERALD} stopOpacity="0.62" />
                    <Stop offset="100%" stopColor={HERO_RIGHT_EMERALD} stopOpacity="0" />
                  </LinearGradient>
                  <LinearGradient id="heroArtworkBottomFade" x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0%" stopColor={HERO_RIGHT_EMERALD} stopOpacity="0" />
                    <Stop offset="58%" stopColor={HERO_RIGHT_EMERALD} stopOpacity="0.62" />
                    <Stop offset="100%" stopColor={HERO_MID_FOREST} stopOpacity="1" />
                  </LinearGradient>
                </Defs>
                <Rect x="0" y="0" width="100" height="18" fill="url(#heroArtworkTopFade)" />
                <Rect x="0" y="82" width="100" height="18" fill="url(#heroArtworkBottomFade)" />
              </Svg>
            ) : null}
          </View>
        </View>
      ) : null}

      {/* Full-card curved emerald mask, gleaming champagne-gold crescent, subtle barn watermark & bottom-left leaves */}
      {useSquarePhoto ? (
        <View pointerEvents="none" style={styles.curveOverlayLayer}>
          <Svg width={cw} height={ch} viewBox={`0 0 ${cw} ${ch}`}>
            <Defs>
              <LinearGradient id="heroForegroundCurveGrad" x1="0" y1="0" x2="1" y2="0.45">
                <Stop offset="0%" stopColor={HERO_DEEP_FOREST} />
                <Stop offset="58%" stopColor={HERO_MID_FOREST} />
                <Stop offset="100%" stopColor="#125824" />
              </LinearGradient>
              <LinearGradient id="heroArtworkLeftFade" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0%" stopColor="#125824" stopOpacity="0.9" />
                <Stop offset="45%" stopColor="#145D26" stopOpacity="0.42" />
                <Stop offset="100%" stopColor="#145D26" stopOpacity="0" />
              </LinearGradient>
              <LinearGradient id="heroArtworkGoldArc" x1="0.2" y1="0" x2="0.8" y2="1">
                <Stop offset="0%" stopColor="#FCE797" stopOpacity="0.98" />
                <Stop offset="34%" stopColor="#ECC050" stopOpacity="0.95" />
                <Stop offset="70%" stopColor="#C99832" stopOpacity="0.65" />
                <Stop offset="100%" stopColor="#9A7222" stopOpacity="0.08" />
              </LinearGradient>
              <LinearGradient id="heroEmeraldRibbonGrad" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor="#46A146" stopOpacity="0.65" />
                <Stop offset="55%" stopColor="#26712E" stopOpacity="0.48" />
                <Stop offset="100%" stopColor="#0D4B1D" stopOpacity="0.1" />
              </LinearGradient>
              <LinearGradient id="heroLeafBright" x1="0" y1="1" x2="1" y2="0">
                <Stop offset="0%" stopColor="#2F7317" />
                <Stop offset="55%" stopColor="#5FA320" />
                <Stop offset="100%" stopColor="#95D03A" />
              </LinearGradient>
              <LinearGradient id="heroLeafMid" x1="0" y1="1" x2="1" y2="0">
                <Stop offset="0%" stopColor="#1F5915" />
                <Stop offset="65%" stopColor="#44891C" />
                <Stop offset="100%" stopColor="#72B529" />
              </LinearGradient>
            </Defs>

            {/* Soft feathered emerald mist following the EXACT concave curve (zero straight edge) */}
            <Path
              d={`M${seamTopX - 2} -2 H${seamTopX + 20} C${seamCtrl1X + 20} ${ch * 0.22}, ${seamCtrl2X + 18} ${ch * 0.58}, ${seamBotX + 16} ${ch + 2} H${seamBotX - 2} C${seamCtrl2X - 2} ${ch * 0.58}, ${seamCtrl1X - 2} ${ch * 0.22}, ${seamTopX - 2} -2 Z`}
              fill="url(#heroArtworkLeftFade)"
            />

            {/* Primary deep forest-green concave foreground masking the photo's straight edge */}
            <Path
              d={`M-2 -2 H${seamTopX} C${seamCtrl1X} ${ch * 0.22}, ${seamCtrl2X} ${ch * 0.58}, ${seamBotX} ${ch + 2} H-2 Z`}
              fill="url(#heroForegroundCurveGrad)"
            />

            {/* Subtle heritage dairy barn, silo & contoured field lines inside lower-center emerald zone */}
            <G opacity="0.22" stroke="#53A456" strokeWidth="1.2" fill="none">
              {/* Silo */}
              <Path d={`M${barnAnchorX + 29} ${barnAnchorY + 18} V${barnAnchorY - 6} C${barnAnchorX + 29} ${barnAnchorY - 12}, ${barnAnchorX + 41} ${barnAnchorY - 12}, ${barnAnchorX + 41} ${barnAnchorY - 6} V${barnAnchorY + 18}`} />
              <Path d={`M${barnAnchorX + 29} ${barnAnchorY - 2} H${barnAnchorX + 41} M${barnAnchorX + 29} ${barnAnchorY + 6} H${barnAnchorX + 41}`} opacity="0.65" />
              {/* Barn */}
              <Path d={`M${barnAnchorX} ${barnAnchorY + 20} V${barnAnchorY + 4} L${barnAnchorX + 13} ${barnAnchorY - 4} L${barnAnchorX + 26} ${barnAnchorY + 4} V${barnAnchorY + 20}`} />
              <Rect x={barnAnchorX + 8} y={barnAnchorY + 9} width="10" height="11" strokeWidth="1" />
              <Path d={`M${barnAnchorX + 8} ${barnAnchorY + 9} L${barnAnchorX + 18} ${barnAnchorY + 20} M${barnAnchorX + 18} ${barnAnchorY + 9} L${barnAnchorX + 8} ${barnAnchorY + 20}`} strokeWidth="0.7" />
              {/* Secondary shed */}
              <Path d={`M${barnAnchorX + 43} ${barnAnchorY + 20} V${barnAnchorY + 10} L${barnAnchorX + 51} ${barnAnchorY + 6} L${barnAnchorX + 59} ${barnAnchorY + 10} V${barnAnchorY + 20}`} opacity="0.8" />
            </G>
            {/* Soft rolling contour field hills across lower-center emerald area */}
            <G opacity="0.28">
              <Path
                d={`M${barnAnchorX - 48} ${ch + 2} C${barnAnchorX - 8} ${ch - 32}, ${seamBotX - 18} ${ch - 34}, ${seamBotX + 6} ${ch - 14} V${ch + 2} Z`}
                fill="#1E6B2C"
              />
              <Path
                d={`M${barnAnchorX - 30} ${ch + 2} C${barnAnchorX + 6} ${ch - 26}, ${seamBotX - 12} ${ch - 28}, ${seamBotX + 8} ${ch - 8}`}
                stroke="#439343"
                strokeWidth="1.2"
                fill="none"
              />
              <Path
                d={`M${barnAnchorX - 10} ${ch + 2} C${barnAnchorX + 18} ${ch - 18}, ${seamBotX - 8} ${ch - 18}, ${seamBotX + 10} ${ch - 1}`}
                stroke="#58A84C"
                strokeWidth="1.1"
                fill="none"
                opacity="0.75"
              />
            </G>

            {/* Secondary sleek emerald ribbon sweeping gracefully left of the gold crescent */}
            <Path
              d={`M${seamTopX - 11} -1 C${seamCtrl1X - 14} ${ch * 0.24}, ${seamCtrl2X - 10} ${ch * 0.52}, ${seamBotX - 18} ${ch * 0.80} C${seamCtrl2X - 6} ${ch * 0.50}, ${seamCtrl1X - 9} ${ch * 0.24}, ${seamTopX - 6} -1 Z`}
              fill="url(#heroEmeraldRibbonGrad)"
            />

            {/* Signature gleaming tapered champagne-gold crescent hugging the concave photo seam */}
            <Path
              d={`M${seamTopX - 1} -1 C${seamCtrl1X - 1} ${ch * 0.22}, ${seamCtrl2X} ${ch * 0.52}, ${seamBotX - 12} ${ch * 0.80} C${seamCtrl2X + 3.2} ${ch * 0.50}, ${seamCtrl1X + 3.6} ${ch * 0.22}, ${seamTopX + 5.5} -1 Z`}
              fill="url(#heroArtworkGoldArc)"
            />

            {/* Subtle soft ambient glow rim on the left green inner border */}
            <Path
              d={`M0 ${ch * 0.16} V${ch * 0.84}`}
              stroke="#57A95A"
              strokeOpacity="0.28"
              strokeWidth="1.4"
            />

            {/* Fresh botanical green leaf cluster sprouting from the bottom-left corner */}
            <G opacity="0.96">
              {/* Back tall dark-mid leaf */}
              <Path
                d={`M6 ${ch + 2} C-4 ${ch - 26}, 0 ${ch - 52}, 10 ${ch - 70} C18 ${ch - 48}, 16 ${ch - 22}, 12 ${ch + 2} Z`}
                fill="url(#heroLeafMid)"
                opacity="0.88"
              />
              {/* Bright angled main leaf */}
              <Path
                d={`M10 ${ch + 2} C1 ${ch - 20}, -1 ${ch - 40}, -3 ${ch - 56} C11 ${ch - 46}, 21 ${ch - 26}, 17 ${ch + 2} Z`}
                fill="url(#heroLeafBright)"
              />
              {/* Center leaf peeking right behind lower corner */}
              <Path
                d={`M12 ${ch + 2} C12 ${ch - 18}, 22 ${ch - 32}, 36 ${ch - 38} C34 ${ch - 18}, 26 ${ch - 6}, 16 ${ch + 2} Z`}
                fill="url(#heroLeafBright)"
                opacity="0.94"
              />
              {/* Small low sweeping leaf hugging bottom edge */}
              <Path
                d={`M16 ${ch + 2} C24 ${ch - 10}, 36 ${ch - 13}, 48 ${ch - 9} C38 ${ch - 2}, 28 ${ch + 2}, 18 ${ch + 2} Z`}
                fill="url(#heroLeafMid)"
              />
              {/* Delicate leaf center veins */}
              <Path
                d={`M11 ${ch - 2} C6 ${ch - 22}, 2 ${ch - 38}, -1 ${ch - 52} M13 ${ch - 2} C18 ${ch - 16}, 26 ${ch - 26}, 33 ${ch - 34}`}
                stroke="#C5EE79"
                strokeWidth="0.7"
                strokeOpacity="0.65"
                fill="none"
              />
            </G>
          </Svg>
        </View>
      ) : null}

      {/* Subtle top edge highlight for non-photo banners */}
      {!useSquarePhoto ? <View pointerEvents="none" style={styles.topShine} /> : null}

      {/* Left Content Column */}
      <View
        style={[
          styles.copyColumn,
          useSquarePhoto && [
            styles.copyColumnFlex,
            { paddingRight: Math.max(112, artworkSize + 2) },
          ],
          useSquarePhoto && isCompactCard && [
            styles.copyColumnCompact,
            { paddingRight: Math.max(108, artworkSize) },
          ],
          showPastureArtwork && rightArtwork ? styles.copyColumnWithCustomArt : null,
        ]}
      >
        {greeting ? (
          <Text
            style={[
              styles.greeting,
              useSquarePhoto && styles.greetingPremium,
              useSquarePhoto && isCompactCard && styles.greetingCompact,
            ]}
            numberOfLines={2}
          >
            {greeting}
          </Text>
        ) : null}

        <Text
          style={[
            styles.title,
            useSquarePhoto && styles.titlePremium,
            useSquarePhoto && isCompactCard && styles.titleCompact,
          ]}
          numberOfLines={2}
          adjustsFontSizeToFit
          minimumFontScale={0.82}
        >
          {title}
        </Text>

        {subtitle ? (
          <Text
            style={[
              styles.subtitle,
              useSquarePhoto && styles.subtitlePremium,
              useSquarePhoto && isCompactCard && styles.subtitleCompact,
            ]}
            numberOfLines={2}
          >
            {subtitle}
          </Text>
        ) : null}

        {roleChip}
        {footerContent ? <View style={styles.footerSlot}>{footerContent}</View> : null}
      </View>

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
    backgroundColor: HERO_DEEP_FOREST,
    borderColor: HERO_BORDER_GREEN,
    shadowColor: '#042310',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.22,
    shadowRadius: 16,
    elevation: 6,
  },
  containerRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    justifyContent: 'flex-end',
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
  curveOverlayLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 2,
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
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'flex-end',
    zIndex: 1,
    overflow: 'hidden',
  },
  squareArtworkFrame: {
    position: 'relative',
    overflow: 'hidden',
  },
  copyColumn: {
    position: 'relative',
    zIndex: 3,
    paddingVertical: 16,
    paddingHorizontal: 18,
    alignItems: 'flex-start',
    justifyContent: 'center',
    minWidth: 0,
  },
  copyColumnFlex: {
    flex: 1,
    paddingLeft: 16,
    paddingRight: 158,
    paddingVertical: 14,
  },
  copyColumnCompact: {
    paddingLeft: 12,
    paddingRight: 136,
    paddingVertical: 12,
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
    fontSize: 13.5,
    fontWeight: '700',
    letterSpacing: 0.1,
    color: '#F1F7F1',
    marginBottom: 2,
  },
  greetingCompact: {
    fontSize: 12,
  },
  title: {
    fontSize: 22,
    lineHeight: 27,
    fontWeight: '800',
    letterSpacing: -0.4,
    color: '#FFFFFF',
  },
  titlePremium: {
    fontSize: 22.5,
    lineHeight: 26.5,
    fontWeight: '800',
    letterSpacing: -0.45,
    color: '#FFFFFF',
  },
  titleCompact: {
    fontSize: 19,
    lineHeight: 22.5,
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
    color: '#EAF4EC',
    marginTop: 2,
  },
  subtitlePremium: {
    fontSize: 13.5,
    lineHeight: 17.5,
    fontWeight: '500',
    color: '#E7F1E8',
    marginTop: 2,
  },
  subtitleCompact: {
    fontSize: 12,
    lineHeight: 15.5,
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
    left: 12,
    right: 12,
    height: 1.25,
    backgroundColor: 'rgba(255, 252, 232, 0.72)',
  },
  rolePillInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 7,
    paddingHorizontal: 12,
  },
  rolePillInnerCompact: {
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 9,
  },
  rolePillBrass: {
    backgroundColor: '#F3C14A',
    borderColor: '#C99026',
    shadowColor: '#031E0C',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.28,
    shadowRadius: 5,
    elevation: 4,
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
    color: '#073118',
    flexShrink: 1,
  },
  rolePillTextCompact: {
    fontSize: 11.5,
  },
  footerSlot: {
    marginTop: 12,
    width: '100%',
  },
});
