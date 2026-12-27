import React from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  Pressable,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets as _rawUseSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Defs, LinearGradient, Stop } from 'react-native-svg';
import {
  DFarmCowLineLogo,
  MemberBellIcon,
  MemberCalendarIcon,
  MemberProfileCircleIcon,
} from './MemberIcons';
import { MEMBER_ASSETS, MEMBER_COLORS } from './memberTheme';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';

const ZERO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };
const useSafeAreaInsetsCompat: () => { top: number; right: number; bottom: number; left: number } =
  typeof _rawUseSafeAreaInsets === 'function' ? _rawUseSafeAreaInsets : () => ZERO_INSETS;

export interface MemberHeroHeaderProps {
  /** 'profile' matches Home reference; 'calendar' matches Collection reference */
  rightVariant: 'profile' | 'calendar';
  unreadAlertsCount?: number;
  onPressBell?: () => void;
  onPressRightAction?: () => void;
  rightActionAccessibilityLabel?: string;
  testID?: string;
}

/**
 * Curved forest-emerald hero banner matching both approved Member Home and Collection
 * reference screens. Renders real brand photography with an S-curve wave mask + subtle
 * olive-sage ribbon fading cleanly into the warm ivory screen canvas (#FCF3E4).
 */
export const MemberHeroHeader: React.FC<MemberHeroHeaderProps> = ({
  rightVariant,
  unreadAlertsCount = 0,
  onPressBell,
  onPressRightAction,
  rightActionAccessibilityLabel,
  testID,
}) => {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsetsCompat();
  const { t } = useCustomerTranslation();

  // Keep consistent aspect ratio below status bar across small/standard/large phones
  const topInset = Math.max(0, insets.top);
  const contentTopPadding = topInset > 0 ? topInset + 10 : 18;
  const heroHeight = contentTopPadding + 102;
  const svgW = Math.max(320, Math.round(width || 390));
  const waveH = 42;

  return (
    <View testID={testID} style={[styles.root, { height: heroHeight }]}>
      {/* Background Pasture Photography */}
      <Image
        source={MEMBER_ASSETS.heroPasture}
        resizeMode="cover"
        accessible={false}
        style={styles.bgImage}
      />

      {/* Left-edge deep emerald overlay guaranteeing crisp text legibility on any width */}
      <View pointerEvents="none" style={styles.leftScrim} />
      {/* Subtle top-edge emerald scrim keeping white bell/avatar/calendar icons crisp */}
      <View pointerEvents="none" style={styles.topScrim} />

      {/* Header Content Row */}
      <View style={[styles.contentRow, { paddingTop: contentTopPadding }]}>
        {/* Left: Brand Cow Logo + DFarm Wordmark + Tagline */}
        <View style={styles.brandGroup}>
          <DFarmCowLineLogo size={38} />
          <View style={styles.brandTextCol}>
            <View style={styles.wordmarkRow}>
              <Text style={styles.wordmark}>DFarm</Text>
              <Text style={styles.regMark}>®</Text>
            </View>
            <Text style={styles.tagline} numberOfLines={1}>
              {t('memberBrandTagline')}
            </Text>
          </View>
        </View>

        {/* Right: Notification Bell + Profile Circle (Home) OR Divider + Calendar Icon (Collection) */}
        <View style={styles.actionsGroup}>
          <Pressable
            onPress={onPressBell}
            accessibilityRole="button"
            accessibilityLabel={t('notificationsTitle')}
            hitSlop={8}
            style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
          >
            <MemberBellIcon size={25} color="#FFFFFF" />
            {unreadAlertsCount > 0 ? (
              <View style={styles.notifBadge}>
                <Text style={styles.notifBadgeText}>
                  {unreadAlertsCount > 9 ? '9+' : String(unreadAlertsCount)}
                </Text>
              </View>
            ) : null}
          </Pressable>

          {rightVariant === 'calendar' ? (
            <>
              <View style={styles.actionDivider} />
              <Pressable
                onPress={onPressRightAction}
                accessibilityRole="button"
                accessibilityLabel={rightActionAccessibilityLabel || t('farmerColCustomDateModalTitle')}
                hitSlop={8}
                style={({ pressed }) => [styles.calendarIconBtn, pressed && styles.pressed]}
              >
                <MemberCalendarIcon size={21} color="#FFFFFF" />
              </Pressable>
            </>
          ) : (
            <Pressable
              onPress={onPressRightAction}
              accessibilityRole="button"
              accessibilityLabel={rightActionAccessibilityLabel || t('farmerTabProfile')}
              hitSlop={8}
              style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
            >
              <MemberProfileCircleIcon size={34} />
            </Pressable>
          )}
        </View>
      </View>

      {/* Smooth S-Curve Bottom Wave melting straight into warm cream canvas */}
      <View pointerEvents="none" style={[styles.waveOverlay, { height: waveH }]}>
        <Svg
          width={svgW}
          height={waveH}
          viewBox="0 0 390 42"
          preserveAspectRatio="none"
        >
          <Defs>
            <LinearGradient id="memberHeroRibbonGrad" x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0%" stopColor="#CEDAA8" stopOpacity="0.95" />
              <Stop offset="55%" stopColor="#DDE2CE" stopOpacity="0.82" />
              <Stop offset="100%" stopColor="#B3BE3E" stopOpacity="0.98" />
            </LinearGradient>
          </Defs>
          {/* Subtle Olive-Sage Accent Ribbon hugging the underside of the hero wave */}
          <Path
            d="M0 0 C58 24, 128 0, 212 18 C286 34, 342 36, 390 14 L390 42 L0 42 Z"
            fill="url(#memberHeroRibbonGrad)"
          />
          {/* Foreground Ivory Cream Screen Fill */}
          <Path
            d="M0 9 C62 31, 134 9, 218 27 C290 42, 346 42, 390 25 L390 42 L0 42 Z"
            fill={MEMBER_COLORS.screenCream}
          />
        </Svg>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    width: '100%',
    backgroundColor: MEMBER_COLORS.heroDeepForest,
    position: 'relative',
    overflow: 'hidden',
  },
  bgImage: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    height: '100%',
  },
  leftScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    bottom: 0,
    width: '44%',
    backgroundColor: 'rgba(7, 62, 39, 0.36)',
  },
  topScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '44%',
    backgroundColor: 'rgba(7, 62, 39, 0.24)',
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    zIndex: 2,
  },
  brandGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexShrink: 1,
  },
  brandTextCol: {
    justifyContent: 'center',
    flexShrink: 1,
  },
  wordmarkRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  wordmark: {
    fontSize: 22,
    lineHeight: 25,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.3,
  },
  regMark: {
    fontSize: 8.5,
    fontWeight: '700',
    color: 'rgba(255,255,255,0.85)',
    marginLeft: 1,
    marginTop: 2,
  },
  tagline: {
    fontSize: 10.5,
    lineHeight: 13,
    fontWeight: '500',
    color: '#E0EDE4',
    marginTop: 1,
  },
  actionsGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconBtn: {
    position: 'relative',
    padding: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calendarIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1.4,
    borderColor: 'rgba(255, 255, 255, 0.65)',
    backgroundColor: 'rgba(7, 62, 39, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionDivider: {
    width: 1,
    height: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.45)',
  },
  notifBadge: {
    position: 'absolute',
    top: -3,
    right: -4,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    paddingHorizontal: 3,
    backgroundColor: MEMBER_COLORS.badgeRed,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.4,
    borderColor: '#FFFFFF',
  },
  notifBadgeText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '800',
    lineHeight: 11,
  },
  waveOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: -1,
    zIndex: 3,
  },
  pressed: {
    opacity: 0.78,
    transform: [{ scale: 0.95 }],
  },
});
