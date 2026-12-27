import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  Pressable,
  ViewStyle,
  StyleProp,
} from 'react-native';
import { MEMBER_COLORS, MEMBER_RADIUS, MEMBER_SHADOWS } from './memberTheme';
import { MemberArrowRightIcon } from './MemberIcons';

export interface MemberAdCampaign {
  id: string;
  title: string;
  ctaLabel?: string;
  imageUrl?: string;
  targetDairyIds?: string[];
  audience?: 'MEMBER' | 'CUSTOMER' | 'ALL';
  placement?: string;
  active: boolean;
  startsAt?: string;
  endsAt?: string;
}

export interface MemberSponsoredAdSlotProps {
  /** Authoritative campaigns from backend Ads service; undefined/empty hides entire container. */
  campaigns?: MemberAdCampaign[];
  dairyId?: string | null;
  placement?: string;
  onPressCampaign?: (campaign: MemberAdCampaign) => void;
  style?: StyleProp<ViewStyle>;
  sponsoredLabel: string;
  defaultCtaLabel: string;
}

/**
 * Clean integration boundary for sponsored campaigns on Member Home.
 * Per repository safety rules: no backend Ads API currently exists, so when no
 * active eligible campaign is supplied, this slot renders null (no fake/hardcoded ads).
 * When multiple eligible campaigns exist, renders a single slot displaying one ad at a time.
 */
export const MemberSponsoredAdSlot: React.FC<MemberSponsoredAdSlotProps> = ({
  campaigns,
  dairyId,
  placement = 'MEMBER_HOME',
  onPressCampaign,
  style,
  sponsoredLabel,
  defaultCtaLabel,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);

  const eligibleCampaigns = useMemo(() => {
    if (!Array.isArray(campaigns) || campaigns.length === 0) return [];
    const now = Date.now();
    return campaigns.filter((c) => {
      if (!c || !c.active) return false;
      if (c.placement && c.placement !== placement) return false;
      if (c.audience && c.audience !== 'ALL' && c.audience !== 'MEMBER' && c.audience !== 'CUSTOMER') {
        return false;
      }
      if (Array.isArray(c.targetDairyIds) && c.targetDairyIds.length > 0) {
        if (!dairyId || !c.targetDairyIds.includes(dairyId)) return false;
      }
      if (c.startsAt && Number.isFinite(Date.parse(c.startsAt)) && Date.parse(c.startsAt) > now) {
        return false;
      }
      if (c.endsAt && Number.isFinite(Date.parse(c.endsAt)) && Date.parse(c.endsAt) < now) {
        return false;
      }
      return true;
    });
  }, [campaigns, dairyId, placement]);

  if (eligibleCampaigns.length === 0) {
    return null;
  }

  const safeIdx = activeIndex % eligibleCampaigns.length;
  const activeCampaign = eligibleCampaigns[safeIdx];

  return (
    <View testID="member-sponsored-ad-slot" style={[styles.card, style]}>
      <View style={styles.leftCol}>
        <View style={styles.sponsoredPill}>
          <Text style={styles.sponsoredText}>{sponsoredLabel}</Text>
        </View>
        <Text style={styles.title} numberOfLines={2}>
          {activeCampaign.title}
        </Text>
        <Pressable
          onPress={() => onPressCampaign?.(activeCampaign)}
          accessibilityRole="button"
          style={({ pressed }) => [styles.ctaBtn, pressed && styles.pressed]}
        >
          <Text style={styles.ctaText}>{activeCampaign.ctaLabel || defaultCtaLabel}</Text>
          <MemberArrowRightIcon size={13} color="#FFFFFF" />
        </Pressable>
      </View>

      {activeCampaign.imageUrl ? (
        <Image
          source={{ uri: activeCampaign.imageUrl }}
          resizeMode="cover"
          style={styles.media}
        />
      ) : null}

      {eligibleCampaigns.length > 1 ? (
        <View style={styles.dotsRow}>
          {eligibleCampaigns.map((c, idx) => (
            <Pressable
              key={c.id}
              onPress={() => setActiveIndex(idx)}
              accessibilityRole="button"
              style={[styles.dot, idx === safeIdx && styles.dotActive]}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: MEMBER_COLORS.cardSurface,
    borderRadius: MEMBER_RADIUS.card,
    borderWidth: 1,
    borderColor: MEMBER_COLORS.cardBorder,
    padding: 12,
    overflow: 'hidden',
    position: 'relative',
    ...MEMBER_SHADOWS.cardSoft,
  },
  leftCol: {
    flex: 1,
    paddingRight: 10,
    gap: 8,
  },
  sponsoredPill: {
    alignSelf: 'flex-start',
    backgroundColor: '#F6CE46',
    borderRadius: MEMBER_RADIUS.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  sponsoredText: {
    fontSize: 10,
    fontWeight: '800',
    color: MEMBER_COLORS.inkDeep,
  },
  title: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '800',
    color: MEMBER_COLORS.inkDeep,
  },
  ctaBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: MEMBER_COLORS.totalBarGreen,
    borderRadius: MEMBER_RADIUS.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  ctaText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  media: {
    width: 112,
    height: 92,
    borderRadius: 12,
  },
  dotsRow: {
    position: 'absolute',
    bottom: 6,
    right: 12,
    flexDirection: 'row',
    gap: 4,
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: 'rgba(20, 38, 27, 0.25)',
  },
  dotActive: {
    width: 12,
    backgroundColor: MEMBER_COLORS.totalBarGreen,
  },
  pressed: {
    opacity: 0.85,
  },
});
