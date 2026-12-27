import React from 'react';
import { View, Text, Image, StyleSheet, ViewStyle, StyleProp } from 'react-native';
import { MEMBER_ASSETS, MEMBER_COLORS, MEMBER_RADIUS, MEMBER_SHADOWS } from './memberTheme';

export interface MemberMilkSplitCardProps {
  /** 'inline' matches Home card header; 'band' matches Collection sage top strip */
  headerVariant: 'inline' | 'band';
  headerIcon: React.ReactNode;
  title: string;
  rightBadge?: React.ReactNode;
  cowLabel: string;
  cowValueText: string;
  buffaloLabel: string;
  buffaloValueText: string;
  totalLabel: string;
  totalValueText: string;
  emptyNotice?: { title: string; subtitle: string } | null;
  mixedUnitNotice?: string | null;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Shared signature Cow / Buffalo / Total milk summary card used on both Member Home
 * and Member Collection screens. Uses clean transparent dairy cutouts and a flush
 * dark forest-green total footer strip with stainless milk can artwork.
 */
export const MemberMilkSplitCard: React.FC<MemberMilkSplitCardProps> = ({
  headerVariant,
  headerIcon,
  title,
  rightBadge,
  cowLabel,
  cowValueText,
  buffaloLabel,
  buffaloValueText,
  totalLabel,
  totalValueText,
  emptyNotice,
  mixedUnitNotice,
  style,
  testID,
}) => {
  return (
    <View testID={testID} style={[styles.card, style]}>
      {/* Card Header */}
      <View
        style={[
          styles.headerRow,
          headerVariant === 'band' ? styles.headerBand : styles.headerInline,
        ]}
      >
        <View style={styles.headerLeft}>
          {headerIcon}
          <Text
            style={styles.headerTitle}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            {title}
          </Text>
        </View>
        {rightBadge ? <View style={styles.headerRight}>{rightBadge}</View> : null}
      </View>

      {/* Cow | Buffalo Split Body */}
      <View style={styles.splitRow}>
        {/* Cow Half */}
        <View style={styles.animalHalf}>
          <Image
            source={MEMBER_ASSETS.cowCutout}
            resizeMode="contain"
            accessible={false}
            style={styles.cowImg}
          />
          <View style={styles.animalMetricCol}>
            <Text style={styles.animalLabel} numberOfLines={1}>
              {cowLabel}
            </Text>
            <Text style={styles.animalValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>
              {cowValueText}
            </Text>
          </View>
        </View>

        <View style={styles.splitDivider} />

        {/* Buffalo Half */}
        <View style={styles.animalHalf}>
          <Image
            source={MEMBER_ASSETS.buffaloCutout}
            resizeMode="contain"
            accessible={false}
            style={styles.buffaloImg}
          />
          <View style={styles.animalMetricCol}>
            <Text style={styles.animalLabel} numberOfLines={1}>
              {buffaloLabel}
            </Text>
            <Text style={styles.animalValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>
              {buffaloValueText}
            </Text>
          </View>
        </View>
      </View>

      {/* Honest Empty / Mixed-Unit Sub-Notice */}
      {emptyNotice ? (
        <View style={styles.emptyNoticeBox}>
          <Text style={styles.emptyNoticeTitle}>{emptyNotice.title}</Text>
          <Text style={styles.emptyNoticeSub}>{emptyNotice.subtitle}</Text>
        </View>
      ) : mixedUnitNotice ? (
        <View style={styles.mixedNoticeBox}>
          <Text style={styles.mixedNoticeText}>{mixedUnitNotice}</Text>
        </View>
      ) : null}

      {/* Forest Green Total Footer Bar */}
      <View style={styles.totalBar}>
        <Image
          source={MEMBER_ASSETS.milkCan}
          resizeMode="contain"
          accessible={false}
          style={styles.milkCanImg}
        />
        <Text style={styles.totalText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>
          {totalLabel} : {totalValueText}
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: MEMBER_COLORS.cardSurface,
    borderRadius: MEMBER_RADIUS.card,
    borderWidth: 1,
    borderColor: MEMBER_COLORS.cardBorder,
    overflow: 'hidden',
    ...MEMBER_SHADOWS.card,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerInline: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 4,
  },
  headerBand: {
    backgroundColor: MEMBER_COLORS.sageHeaderStrip,
    borderBottomWidth: 1,
    borderBottomColor: MEMBER_COLORS.sageHeaderBorder,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  headerTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
    color: MEMBER_COLORS.inkDeep,
    flexShrink: 1,
  },
  headerRight: {
    flexShrink: 0,
  },
  splitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingTop: 6,
    paddingBottom: 8,
    minHeight: 82,
  },
  animalHalf: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minWidth: 0,
  },
  cowImg: {
    width: 62,
    height: 68,
    flexShrink: 0,
  },
  buffaloImg: {
    width: 72,
    height: 58,
    flexShrink: 0,
  },
  animalMetricCol: {
    justifyContent: 'center',
    minWidth: 0,
    flexShrink: 1,
  },
  animalLabel: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '700',
    color: MEMBER_COLORS.inkBody,
  },
  animalValue: {
    fontSize: 22,
    lineHeight: 26,
    fontWeight: '800',
    color: MEMBER_COLORS.inkDeep,
    marginTop: 1,
  },
  splitDivider: {
    width: 1,
    height: 52,
    backgroundColor: MEMBER_COLORS.verticalDivider,
    marginHorizontal: 6,
  },
  emptyNoticeBox: {
    marginHorizontal: 12,
    marginBottom: 8,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: MEMBER_COLORS.screenCreamSoft,
    borderWidth: 1,
    borderColor: MEMBER_COLORS.cardDivider,
    alignItems: 'center',
  },
  emptyNoticeTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: MEMBER_COLORS.inkDeep,
    textAlign: 'center',
  },
  emptyNoticeSub: {
    fontSize: 10.5,
    lineHeight: 14,
    color: MEMBER_COLORS.inkMuted,
    textAlign: 'center',
    marginTop: 2,
  },
  mixedNoticeBox: {
    marginHorizontal: 12,
    marginBottom: 8,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: MEMBER_COLORS.brassPale,
    borderWidth: 1,
    borderColor: MEMBER_COLORS.brass,
  },
  mixedNoticeText: {
    fontSize: 11,
    fontWeight: '600',
    color: MEMBER_COLORS.inkDeep,
    textAlign: 'center',
  },
  totalBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: MEMBER_COLORS.totalBarGreen,
    minHeight: 46,
    paddingVertical: 6,
    paddingHorizontal: 14,
    gap: 10,
  },
  milkCanImg: {
    width: 24,
    height: 32,
  },
  totalText: {
    fontSize: 20,
    lineHeight: 24,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.2,
  },
});
