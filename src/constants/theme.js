/**
 * Clofthel — Obsidian Minimal Dark Theme Configuration
 * All color tokens, spacing, typography, and shadow definitions live here.
 */

export const COLORS = {
  // ── Surfaces (Neutral Deep Obsidian) ─────────────────────
  bgPrimary: '#0A0A0C',
  bgSecondary: '#121216',
  bgCard: '#17171C',
  bgElevated: '#202026',

  // ── Accent (Refined Rose-Crimson) ────────────────────────
  accent: '#F43F5E',
  accentLight: '#FB7185',
  accentDark: '#E11D48',
  accentGlow: 'rgba(244, 63, 94, 0.22)',
  accentGlowSubtle: 'rgba(244, 63, 94, 0.12)',

  // ── Text ─────────────────────────────────────────────────
  textPrimary: '#F5F5F7',
  textSecondary: '#A1A1AA',
  textMuted: '#63636E',

  // ── Borders & Dividers (Hairline Neutral) ────────────────
  border: 'rgba(255, 255, 255, 0.08)',
  borderAccent: 'rgba(244, 63, 94, 0.40)',
  divider: 'rgba(255, 255, 255, 0.06)',

  // ── Gradients ────────────────────────────────────────────
  gradientStart: 'rgba(10, 10, 12, 0)',
  gradientMiddle: 'rgba(10, 10, 12, 0.65)',
  gradientEnd: 'rgba(10, 10, 12, 0.98)',

  // ── Status ───────────────────────────────────────────────
  success: '#22C55E',
  error: '#EF4444',
  warning: '#F59E0B',
};

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
};

export const BORDER_RADIUS = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  pill: 999,
};

export const FONT_SIZES = {
  caption: 11,
  small: 12,
  body: 14,
  subtitle: 16,
  title: 19,
  heading: 24,
  hero: 30,
};

export const FONT_WEIGHTS = {
  regular: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
  heavy: '800',
};

export const SHADOWS = {
  card: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 6,
  },
  glow: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.40,
    shadowRadius: 14,
    elevation: 8,
  },
  subtle: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.28,
    shadowRadius: 6,
    elevation: 3,
  },
};
