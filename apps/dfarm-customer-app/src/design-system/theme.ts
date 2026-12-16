/**
 * DDFarm Design System - Forest Green & Ivory Theme Tokens
 * Preserves legacy DFARM_COLORS / DFARM_SHADOWS / DFARM_TYPOGRAPHY keys for
 * backward compatibility across existing Farmer & Auth screens while introducing
 * canonical Forest + Ivory + Brass tokens from the Phase 3/4 design system.
 */

export const DDFARM_PALETTE = {
  forest: '#173F33',
  evergreen: '#245844',
  evergreenBright: '#326D52',
  ivory: '#F7F5EB',
  paper: '#FFFEFA',
  paperMuted: '#F1F0E6',
  sage: '#DDE9DC',
  sageSoft: '#EEF3EA',
  brass: '#C6A66A',
  brassPale: '#F2E8D3',
  brassInk: '#634E27',
  brassBorder: '#DFC99B',
  ink: '#1C2C25',
  muted: '#6C7A70',
  line: '#E1E6DC',
  rowDivider: '#EDF0E9',

  // Semantic status tokens (high-contrast on Paper / Ivory)
  success: '#24754D',
  successBg: '#E7F2E9',
  successBorder: '#CBE3CF',
  warning: '#A86A18',
  warningBg: '#FBF0DA',
  warningBorder: '#EFDFB9',
  error: '#A74339',
  errorBg: '#F9E9E6',
  errorBorder: '#EFCAC4',
  info: '#386B88',
  infoBg: '#E8F0F4',
  infoBorder: '#C9DDE8',
} as const;

export const DFARM_TILE_TINTS = {
  forest: { color: '#173F33', softBg: '#EEF3EA', border: '#D3E1D1' },
  blue: { color: '#1688D6', softBg: '#E7F4FD', border: '#C7E6FA' },
  green: { color: '#087B5A', softBg: '#E5F4EC', border: '#C6E5D4' },
  violet: { color: '#7143C9', softBg: '#F1EBFC', border: '#DDD1F8' },
  amber: { color: '#B86A11', softBg: '#FDF2E2', border: '#F3DFBE' },
  teal: { color: '#098082', softBg: '#E4F5F3', border: '#C3E7E3' },
  rose: { color: '#C23D7A', softBg: '#FCEBF3', border: '#F4CEE0' },
  orange: { color: '#C96310', softBg: '#FDF0E2', border: '#F4D8B9' },
  brass: { color: '#8A6B32', softBg: '#F2E8D3', border: '#E4D6B6' },
} as const;

export type DDFarmAccentTone = keyof typeof DFARM_TILE_TINTS;

export const DFARM_COLORS = {
  // Canonical Forest + Ivory Tokens
  forest: DDFARM_PALETTE.forest,
  evergreen: DDFARM_PALETTE.evergreen,
  evergreenBright: DDFARM_PALETTE.evergreenBright,
  ivory: DDFARM_PALETTE.ivory,
  paper: DDFARM_PALETTE.paper,
  paperMuted: DDFARM_PALETTE.paperMuted,
  sage: DDFARM_PALETTE.sage,
  sageSoft: DDFARM_PALETTE.sageSoft,
  brass: DDFARM_PALETTE.brass,
  brassPale: DDFARM_PALETTE.brassPale,
  brassInk: DDFARM_PALETTE.brassInk,
  brassBorder: DDFARM_PALETTE.brassBorder,
  ink: DDFARM_PALETTE.ink,
  muted: DDFARM_PALETTE.muted,
  line: DDFARM_PALETTE.line,
  rowDivider: DDFARM_PALETTE.rowDivider,

  // Legacy Brand Keys (mapped cleanly to Forest Green + Ivory)
  primaryCream: DDFARM_PALETTE.ivory,
  primaryOrange: DDFARM_PALETTE.forest,
  secondaryOrange: DDFARM_PALETTE.evergreen,
  peach: DDFARM_PALETTE.sageSoft,
  primaryText: DDFARM_PALETTE.ink,
  secondaryText: DDFARM_PALETTE.muted,
  border: DDFARM_PALETTE.line,

  // Surface Tokens
  surfaceWhite: DDFARM_PALETTE.paper,
  surfaceCard: DDFARM_PALETTE.paper,
  surfaceInset: DDFARM_PALETTE.paperMuted,
  surfaceHighlight: DDFARM_PALETTE.paper,

  // Dairy Sector Specific Tokens (kept distinct for Cow vs Buffalo clarity)
  cowTag: DDFARM_PALETTE.warning,
  cowTagBg: DDFARM_PALETTE.warningBg,
  buffaloTag: DDFARM_PALETTE.info,
  buffaloTagBg: DDFARM_PALETTE.infoBg,

  // Status & Feedback Semantics
  success: DDFARM_PALETTE.success,
  successBg: DDFARM_PALETTE.successBg,
  successBorder: DDFARM_PALETTE.successBorder,
  warning: DDFARM_PALETTE.warning,
  warningBg: DDFARM_PALETTE.warningBg,
  warningBorder: DDFARM_PALETTE.warningBorder,
  error: DDFARM_PALETTE.error,
  errorBg: DDFARM_PALETTE.errorBg,
  errorBorder: DDFARM_PALETTE.errorBorder,
  info: DDFARM_PALETTE.info,
  infoBg: DDFARM_PALETTE.infoBg,
  infoBorder: DDFARM_PALETTE.infoBorder,
} as const;

export const DFARM_SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  huge: 48,
} as const;

export const DFARM_RADIUS = {
  xs: 6,
  sm: 10,
  md: 16,
  lg: 22,
  xl: 28,
  pill: 9999,
} as const;

export const DFARM_SHADOWS = {
  // Subtle Forest-ink elevation matching Phase 3/4 design direction
  clayCard: {
    shadowColor: '#193628',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
    elevation: 4,
  },
  clayCardActive: {
    shadowColor: '#173F33',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.14,
    shadowRadius: 16,
    elevation: 6,
  },
  clayButton: {
    shadowColor: '#173F33',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
    elevation: 4,
  },
  claySecondaryButton: {
    shadowColor: '#193628',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  clayTabBar: {
    shadowColor: '#193628',
    shadowOffset: { width: 0, height: -5 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
    elevation: 8,
  },
  heroCard: {
    shadowColor: '#0E2E24',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.18,
    shadowRadius: 18,
    elevation: 6,
  },
  subtleTile: {
    shadowColor: '#193628',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 3,
  },
} as const;

export const DFARM_TYPOGRAPHY = {
  h1: {
    fontSize: 26,
    fontWeight: '700' as const,
    lineHeight: 32,
    color: DDFARM_PALETTE.ink,
  },
  h2: {
    fontSize: 20,
    fontWeight: '700' as const,
    lineHeight: 26,
    color: DDFARM_PALETTE.ink,
  },
  h3: {
    fontSize: 17,
    fontWeight: '600' as const,
    lineHeight: 22,
    color: DDFARM_PALETTE.ink,
  },
  bodyLg: {
    fontSize: 15,
    fontWeight: '500' as const,
    lineHeight: 21,
    color: DDFARM_PALETTE.ink,
  },
  bodyMd: {
    fontSize: 13,
    fontWeight: '400' as const,
    lineHeight: 18,
    color: DDFARM_PALETTE.muted,
  },
  bodySm: {
    fontSize: 11,
    fontWeight: '400' as const,
    lineHeight: 15,
    color: DDFARM_PALETTE.muted,
  },
  numberDisplay: {
    fontSize: 30,
    fontWeight: '800' as const,
    lineHeight: 36,
    color: DDFARM_PALETTE.forest,
  },
  numberSub: {
    fontSize: 18,
    fontWeight: '700' as const,
    lineHeight: 22,
    color: DDFARM_PALETTE.ink,
  },
  badge: {
    fontSize: 11,
    fontWeight: '600' as const,
    lineHeight: 14,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '700' as const,
    lineHeight: 14,
    letterSpacing: 0.9,
    textTransform: 'uppercase' as const,
    color: DDFARM_PALETTE.muted,
  },
  heroTitle: {
    fontSize: 23,
    fontWeight: '800' as const,
    lineHeight: 28,
    letterSpacing: -0.4,
    color: '#FFFFFF',
  },
  kpiNumber: {
    fontSize: 20,
    fontWeight: '800' as const,
    lineHeight: 24,
    letterSpacing: -0.4,
    color: DDFARM_PALETTE.ink,
  },
  tileTitle: {
    fontSize: 13,
    fontWeight: '600' as const,
    lineHeight: 17,
    color: DDFARM_PALETTE.ink,
  },
} as const;
