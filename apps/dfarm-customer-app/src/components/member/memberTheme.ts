import { DFARM_COLORS, DFARM_RADIUS } from '../../design-system/theme';

/**
 * Member Home & Collection visual tokens extracted directly from the approved
 * DFarm reference screens (390x844 dp logical baseline). Extends the canonical
 * Forest Green + Ivory + Brass identity without introducing legacy warm-orange colors.
 */
export const MEMBER_COLORS = {
  // Screen & Card surfaces
  screenCream: '#FCF3E4',
  screenCreamSoft: '#F8EFE0',
  cardSurface: '#FFF9F2',
  cardSurfacePure: '#FFFCF6',
  cardBorder: '#E7DECD',
  cardDivider: '#EAE2D3',
  verticalDivider: '#D4CCB9',

  // Hero & Primary Forest
  heroDeepForest: '#073E27',
  heroMidForest: '#0B4930',
  heroBorderOlive: '#BCC66E',
  heroWaveTintLeft: '#D6DFBE',
  heroWaveTintRight: '#B6C14F',
  totalBarGreen: '#0B432B',
  forestAction: '#0E4D31',
  logoCreamGold: '#E8E3B5',

  // Soft Sage highlights
  sageHeaderStrip: '#EDF2DA',
  sageHeaderBorder: '#DDE5C3',
  sagePillBg: '#EFF4E2',
  sagePillBorder: '#D2DEC1',
  walletBgStart: '#DFE9C4',
  walletBgEnd: '#D4E2B6',
  walletBorder: '#C3D3A3',
  walletIconGreen: '#066229',
  walletBtnBg: '#FFFDF7',
  walletBtnBorder: '#C8D3B2',

  // Shift & Status chips
  morningPillBg: '#D9EED3',
  morningPillText: '#144D23',
  eveningPillBg: '#DEEAF5',
  eveningPillText: '#1F496B',
  dateBadgeBg: '#EFF4E2',
  dateBadgeBorder: '#D6E0C3',
  neutralChipBg: '#F4EFE4',
  neutralChipBorder: '#E2DAC9',

  // Metric Icon accents
  dropletBlue: '#1D74C8',
  dropletBlueLight: '#5DB2F5',
  flaskGreen: '#1E7A38',
  rupeeGreen: '#1B6E30',
  sunAmber: '#F59E0B',
  sunCore: '#FBBF24',
  moonBlue: '#2563EB',
  moonStar: '#60A5FA',
  badgeRed: '#E53935',

  // Ink
  inkDeep: '#14261B',
  inkBody: '#2A382F',
  inkMuted: '#5C6960',
  inkSubtle: '#737E75',

  // Tab bar
  tabBarBg: '#FEFAF2',
  tabBarBorder: '#E6DFCF',
  tabBarActive: '#0B432B',
  tabBarInactive: '#2C3730',

  // Inherited semantic refs
  success: DFARM_COLORS.success,
  error: DFARM_COLORS.error,
  brass: DFARM_COLORS.brass,
  brassPale: DFARM_COLORS.brassPale,
} as const;

export const MEMBER_RADIUS = {
  card: 18,
  cardMd: 14,
  pill: DFARM_RADIUS.pill,
  chip: 10,
  dateBadge: 10,
} as const;

export const MEMBER_SHADOWS = {
  card: {
    shadowColor: '#2B2415',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  cardSoft: {
    shadowColor: '#2B2415',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 2,
  },
  pill: {
    shadowColor: '#2B2415',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 3,
    elevation: 1,
  },
  tabBar: {
    shadowColor: '#193628',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.07,
    shadowRadius: 10,
    elevation: 8,
  },
} as const;

export const MEMBER_ASSETS = {
  heroPasture: require('../../../assets/member/member-hero-pasture.jpg'),
  cowCutout: require('../../../assets/member/member-cow.png'),
  buffaloCutout: require('../../../assets/member/member-buffalo.png'),
  milkCan: require('../../../assets/member/member-milk-can.png'),
} as const;
