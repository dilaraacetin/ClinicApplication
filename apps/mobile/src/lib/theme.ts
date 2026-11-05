/**
 * Design tokens — the single source of truth. Screens never hardcode hex or
 * spacing values; they always read them from here (see docs/00-PROJE-GENEL.md § 4).
 */

export const colors = {
  /** Teal — primary colour: active states and badges */
  primary: '#2A9D8F',
  /** Light teal — badge backgrounds and selected cards */
  primarySoft: '#E6F2F0',
  /** Coral — reserved for exactly ONE primary CTA per screen */
  accent: '#E76F51',
  /** Amber — non-negative states that still need attention (+2h overtime, package running out) */
  warning: '#E9B44C',
  warningSoft: '#FCF3E3',
  /** Text on an amber background — raw amber fails AA contrast */
  warningText: '#A9752A',
  /** Red — debt and cancellation ONLY */
  danger: '#D64545',
  dangerSoft: '#FCEAEA',
  /** Off-white page background */
  bg: '#FAFAF8',
  /** Card background */
  surface: '#FFFFFF',
  /** Dark anthracite */
  text: '#2B2B28',
  textMuted: '#8A8A85',
  /** Dividers and dashed borders */
  border: '#EAEAE5',
  /** Neutral badge background */
  neutralSoft: '#F1F1EE',
  /** Background of loading-skeleton blocks */
  skeleton: '#EFEFEC',
  /**
   * The "planned" reference bar in the weekly chart. Deliberately a light
   * track rather than a competing series colour: against teal, the muted text
   * grey scores ΔE 10 in normal vision, which is too close to read apart.
   */
  chartTrack: '#CFCFC8',
  /** Text drawn on coral/teal buttons */
  onAccent: '#FFFFFF',
  /** Secondary text on a dark teal surface — the notification preview's footer */
  onAccentMuted: '#B7D2CD',
  /**
   * Deep teal, used only where the app imitates something outside itself: the
   * lock screen in the notification preview. Not a UI surface.
   */
  primaryDark: '#1E3B37',
} as const;

export type ColorName = keyof typeof colors;

/** 4px-based scale */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const radius = {
  sm: 6,
  md: 10,
  /** Card standard */
  lg: 16,
  /** Pill / badge */
  pill: 999,
} as const;

export const typography = {
  /** Screen title */
  h1: { fontSize: 24, lineHeight: 30, fontWeight: '600' },
  /** Section heading */
  h2: { fontSize: 18, lineHeight: 24, fontWeight: '600' },
  /** Card heading */
  h3: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
  body: { fontSize: 15, lineHeight: 21, fontWeight: '400' },
  bodyStrong: { fontSize: 15, lineHeight: 21, fontWeight: '500' },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: '400' },
  /** Badges and small labels */
  label: { fontSize: 11, lineHeight: 15, fontWeight: '600' },
  /** The large figure in a StatCard */
  stat: { fontSize: 30, lineHeight: 36, fontWeight: '600' },
} as const;

/** Very light card shadow — shared across iOS and Android */
export const shadow = {
  card: {
    shadowColor: '#2B2B28',
    shadowOpacity: 0.05,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
} as const;

/** Accessibility: minimum touch-target size */
export const minTouchTarget = 44;

/** Bottom-navigation height — screens leave this much room below their content. */
export const tabBarHeight = 68;

/** Tablet: content is centred and capped at this width */
export const maxContentWidth = 720;

export const theme = {
  colors,
  spacing,
  radius,
  typography,
  shadow,
  minTouchTarget,
  tabBarHeight,
  maxContentWidth,
} as const;

export type Theme = typeof theme;
