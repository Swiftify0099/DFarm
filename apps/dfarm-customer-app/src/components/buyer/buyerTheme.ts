import { DDFARM_PALETTE } from '../../design-system/theme';

/**
 * Buyer visual refinement tokens extending the canonical DDFarm Forest & Ivory theme.
 * Centralizes Buyer-specific proportions and semantic surfaces without creating a second design system.
 */
export const BUYER_COLORS = {
  // Core brand surfaces (re-exported from canonical theme)
  forest: DDFARM_PALETTE.forest,
  evergreen: DDFARM_PALETTE.evergreen,
  ivory: DDFARM_PALETTE.ivory,
  ivorySoft: '#F8F6EE',
  paper: '#FFFFFF',
  paperWarm: DDFARM_PALETTE.paper,
  ink: DDFARM_PALETTE.ink,
  inkMuted: '#5D6B63',
  muted: DDFARM_PALETTE.muted,
  line: '#E6E4D8',
  lineSoft: '#EFECE2',
  divider: '#EAE8DE',

  // Semantic accents matching the Buyer reference hierarchy
  sagePillBg: '#E6F4E8',
  sagePillText: '#1F6B3B',
  sageSoftBg: '#EBF3E8',
  sageAvatarBg: '#DCE6DE',
  blueBannerBg: '#EBF4FC',
  blueBannerBorder: '#D0E2F3',
  blueStatusBg: '#E6F0FA',
  blueStatusText: '#235A96',
  amberBg: '#FBF1DC',
  amberText: '#8A5B14',
  amberBorder: '#EEDCB3',
  errorBg: '#FDECEB',
  errorText: '#A73A32',
  errorBorder: '#F2C9C6',
  badgeRed: '#D93B2B',
  brass: DDFARM_PALETTE.brass,
  brassInk: DDFARM_PALETTE.brassInk,

  // Category tile pastel backdrops
  catMilkBg: '#EAF3FA',
  catDairyBg: '#F8EFE0',
  catGroceriesBg: '#E8F3E5',
  catOthersBg: '#FAF0DF',
} as const;

export const BUYER_RADIUS = {
  sm: 10,
  md: 14,
  lg: 18,
  xl: 22,
  pill: 9999,
} as const;

export const BUYER_SHADOWS = {
  card: {
    shadowColor: '#173F33',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
  },
  cardRaised: {
    shadowColor: '#173F33',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.09,
    shadowRadius: 14,
    elevation: 4,
  },
  floatingBtn: {
    shadowColor: '#0F2A21',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.14,
    shadowRadius: 8,
    elevation: 4,
  },
  bottomBar: {
    shadowColor: '#173F33',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 10,
  },
} as const;

export const BUYER_SPACING = {
  screenX: 16,
  sectionGap: 18,
  cardPad: 12,
  cardGap: 10,
} as const;
