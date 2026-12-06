import { Text as RNText, type TextProps as RNTextProps, type TextStyle } from 'react-native';

import { useTheme, type Theme } from '@/theme';

export type TextVariant =
  /** Huge numerals: live recording, hero stats. */
  | 'hero'
  /** Numerals for stat tiles and rings. */
  | 'metric'
  /** Display headline (welcome, completion). */
  | 'display'
  /** Screen titles. */
  | 'title'
  | 'heading'
  | 'subheading'
  | 'body'
  | 'bodyStrong'
  | 'small'
  | 'smallStrong'
  | 'caption'
  | 'label'
  /** Uppercase, lightly tracked Geist label above sections and stats (a few words only). */
  | 'overline'
  /** Large, tightly tracked statement headline. */
  | 'statement'
  /** Light display weight for a quiet large headline. */
  | 'serif';

export type TextTone =
  | 'default'
  | 'muted'
  | 'subtle'
  | 'primary'
  | 'accent'
  | 'calm'
  | 'danger'
  | 'success'
  | 'warning'
  | 'info'
  | 'onPrimary'
  | 'estimate';

export interface TextProps extends RNTextProps {
  variant?: TextVariant;
  tone?: TextTone;
  align?: TextStyle['textAlign'];
}

function variantStyle(t: Theme, v: TextVariant): TextStyle {
  const { family, size, lineHeight, tracking } = t.font;
  const mk = (fs: number, ff: string, lh: number = lineHeight.normal, extra?: TextStyle): TextStyle => ({
    fontSize: fs,
    fontFamily: ff,
    lineHeight: Math.round(fs * lh),
    ...extra,
  });
  const tabular: TextStyle = { fontVariant: ['tabular-nums'] };
  switch (v) {
    case 'hero':
      return mk(size.hero, family.numeral, 1.0, { ...tabular, letterSpacing: tracking.hero });
    case 'metric':
      return mk(size.metric, family.numeral, 1.05, { ...tabular, letterSpacing: tracking.metric });
    case 'display':
      return mk(size.display, family.display, 1.08, { letterSpacing: -1.2 });
    case 'statement':
      return mk(44, family.displayMedium, 1.04, { letterSpacing: -1.6 });
    case 'serif':
      return mk(size.display, family.serif, 1.08, { letterSpacing: -1.2 });
    case 'title':
      return mk(size['3xl'], family.display, lineHeight.tight, { letterSpacing: tracking.display });
    case 'heading':
      return mk(size.xl, family.display, 1.25, { letterSpacing: -0.3 });
    case 'subheading':
      return mk(size.lg, family.semibold, 1.35, { letterSpacing: -0.1 });
    case 'bodyStrong':
      return mk(size.md, family.semibold, lineHeight.normal);
    case 'small':
      return mk(size.sm, family.regular, 1.45);
    case 'smallStrong':
      return mk(size.sm, family.semibold, 1.4);
    case 'caption':
      return mk(13, family.medium, 1.4);
    case 'label':
      return mk(size.sm, family.semibold);
    case 'overline':
      // Sentence case at a readable size: the app uses no uppercase labels.
      return mk(13.5, family.semibold, 1.35);
    case 'body':
    default:
      return mk(size.md, family.regular, lineHeight.relaxed);
  }
}

export function toneColor(t: Theme, tone: TextTone): string {
  const c = t.colors;
  switch (tone) {
    case 'muted':
      return c.textMuted;
    case 'subtle':
      return c.textSubtle;
    case 'primary':
      return c.primaryText;
    case 'accent':
      return c.accentText;
    case 'calm':
      return c.accentText;
    case 'danger':
      return c.danger;
    case 'success':
      return c.success;
    case 'warning':
      return c.warning;
    case 'info':
      return c.info;
    case 'onPrimary':
      return c.onPrimary;
    case 'estimate':
      return c.estimate;
    default:
      return c.text;
  }
}

export function Text({ variant = 'body', tone = 'default', align, style, ...rest }: TextProps) {
  const t = useTheme();
  const large = variant === 'display' || variant === 'title' || variant === 'hero' || variant === 'metric' || variant === 'statement' || variant === 'serif';
  return (
    <RNText
      maxFontSizeMultiplier={large ? 1.2 : 1.8}
      {...rest}
      style={[variantStyle(t, variant), { color: toneColor(t, tone), textAlign: align }, style]}
    />
  );
}
