import type { MarathonProgress, Win } from '@fitcraft/shared';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { font } from '@fitcraft/ui-tokens';

import { METRIC, TONE, type MetricTone, type Tone } from '@/components/frost/Matte';
import { SoftWell } from '@/components/frost/Soft';
import { Icon, type IconName } from '@/components/Icon';
import { Skeleton, SkeletonOut, Text } from '@/components/ui';

import { shortDate } from './look';

/**
 * Challenges building blocks. Surfaces and text stay neutral; a meaning colour
 * (apricot for effort, sage for wins, sky for people) marks progress (lines,
 * rings) and the glyph in an icon well.
 */
export const INK = { hi: '#F4F8FC', body: '#C8D3E0', muted: '#A9B6C6', subtle: '#7D8A9C' };

/** Small text, both in sentence case: a short label above a value, and a quiet meta line. */
export const LABEL = { fontFamily: font.family.medium, fontSize: 14, lineHeight: 19, color: '#A9B6C6' } as const;
export const META = { fontFamily: font.family.meta, fontSize: 13, lineHeight: 18, color: '#8B97A8' } as const;

/** The hairline between rows of an open list. */
export const HAIRLINE = 'rgba(255,255,255,0.06)';

/** A mark's meaning: a metric name ("streak", "body") or a tone of the palette ("move", "reward", "social"). */
export type MarkTone = MetricTone | Tone;

interface Mark {
  ink: string;
  soft: string;
  /** The faint rim of a well in this tone. */
  wash?: string;
}
const NEUTRAL: Mark = { ink: '#C8D3E0', soft: 'rgba(255,255,255,0.06)', wash: 'rgba(255,255,255,0.07)' };

/** The colours of a mark: its ink and the soft fill of its well. */
export function mark(tone: MarkTone): Mark {
  if (tone === 'neutral') return NEUTRAL;
  return (TONE as Record<string, Mark>)[tone] ?? (METRIC as Record<string, Mark>)[tone] ?? NEUTRAL;
}

/** The palette tone behind a mark ("body" is lavender, "streak" is apricot), for the shared card parts; undefined for neutral. */
export function paletteTone(tone: MarkTone): Tone | undefined {
  if (tone === 'neutral') return undefined;
  const m = mark(tone);
  return (Object.keys(TONE) as Tone[]).find((k) => TONE[k].ink === m.ink);
}

/** The colour of a mark (progress, ring, glyph), or a quiet grey for `neutral`. Never for text. */
export const ink = (tone: MarkTone) => mark(tone).ink;

/** A thin progress line cut into the surface. */
export function Bar({ share, tone, height = 6 }: { share: number; tone: MarkTone; height?: number }) {
  return (
    <SoftWell radius={height / 2} style={{ height, overflow: 'hidden' }}>
      <View style={{ width: `${Math.max(2, Math.min(100, share * 100))}%`, height: '100%', borderRadius: height / 2, backgroundColor: ink(tone) }} />
    </SoftWell>
  );
}

/** An icon in a round well, tinted softly in the colour of what it stands for. */
export function IconWell({ icon, tone, size = 44 }: { icon: IconName; tone: MarkTone; size?: number }) {
  const c = mark(tone);
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: c.soft, borderWidth: 1, borderColor: c.wash ?? 'rgba(255,255,255,0.07)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.10)' }}>
      <Icon name={icon} size={Math.round(size * 0.44)} color={c.ink} />
    </View>
  );
}

/** A screen still loading: the hero card, a section title and a few rows, in their own shapes. */
export function PageSkeleton({ hero = 200, rows = 3, style }: { hero?: number; rows?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading" style={[{ gap: 32 }, style]}>
      {hero ? <Skeleton height={hero} radius={28} /> : null}
      <View style={{ gap: 18 }}>
        <Skeleton width="42%" height={20} radius={8} />
        {Array.from({ length: rows }, (_, i) => (
          <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <Skeleton width={44} height={44} radius={22} />
            <View style={{ flex: 1, gap: 8 }}>
              <Skeleton width={i % 2 ? '58%' : '72%'} height={15} radius={6} />
              <Skeleton width="40%" height={13} radius={6} />
            </View>
          </View>
        ))}
      </View>
    </SkeletonOut>
  );
}

/** A thin progress ring with the main number inside. */
export function Ring({ share, tone, size = 92, stroke = 5, children }: { share: number; tone: MarkTone; size?: number; stroke?: number; children?: ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const s = Math.max(0, Math.min(1, share));
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(255,255,255,0.08)" strokeWidth={stroke} fill="none" />
        {s > 0 ? (
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={ink(tone)} strokeWidth={stroke} strokeLinecap="round" fill="none" strokeDasharray={`${c * s} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        ) : null}
      </Svg>
      {children}
    </View>
  );
}

/** "Closes Fri 23:59" in the member's own time zone. */
export function closesText(iso: string, timeZone: string) {
  const d = new Date(iso);
  const day = d.toLocaleDateString('en-GB', { weekday: 'short', timeZone });
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone });
  return `Closes ${day} ${time}`;
}

/** TGIF: "3.2 km accepted · 1.8 km remaining". Mandala: "Day 8 of the cycle · 6 qualifying days of 16". */
export function marathonProgressLine(p: MarathonProgress) {
  if (p.kind === 'tgif') {
    const u = p.unit === 'km' ? 'km' : 'min';
    const f = (n: number) => (p.unit === 'km' ? (Math.round(n * 10) / 10).toFixed(1) : String(Math.round(n)));
    return p.remaining > 0 ? `${f(p.accepted)} ${u} accepted · ${f(p.remaining)} ${u} remaining` : `${f(p.accepted)} ${u} accepted · target met`;
  }
  return `Day ${p.cycleDay} of the cycle · ${p.qualifyingDays} qualifying ${p.qualifyingDays === 1 ? 'day' : 'days'} of ${p.requiredDays}`;
}

export function marathonShare(p: MarathonProgress) {
  return p.kind === 'tgif' ? p.accepted / Math.max(0.01, p.target) : p.qualifyingDays / Math.max(1, p.requiredDays);
}

/** A Challenge Winner badge: a trophy in the reward colour, the title, the result and the date. */
export function WinBadge({ win, compact }: { win: Win; compact?: boolean }) {
  return (
    <View style={{ flexDirection: compact ? 'column' : 'row', alignItems: 'center', gap: compact ? 8 : 14, width: compact ? 128 : undefined }}>
      <View style={[styles.ring, { width: compact ? 56 : 60, height: compact ? 56 : 60, borderRadius: 30 }]}>
        <Icon name="trophy" size={compact ? 24 : 26} color={TONE.reward.ink} />
      </View>
      <View style={{ flex: compact ? undefined : 1, gap: 2, alignItems: compact ? 'center' : 'flex-start' }}>
        <Text numberOfLines={compact ? 2 : undefined} style={{ textAlign: compact ? 'center' : 'left', fontFamily: font.family.semibold, fontSize: compact ? 13 : 16, lineHeight: compact ? 17 : 22, color: INK.hi }}>
          {win.title}
        </Text>
        {!compact ? <Text style={{ fontFamily: font.family.regular, fontSize: 14, lineHeight: 20, color: INK.muted }}>{win.result}</Text> : null}
        <Text style={styles.meta}>
          {shortDate(win.completedOn)}
          {win.marathon?.rank ? ` · Rank ${win.marathon.rank}` : ''}
        </Text>
      </View>
    </View>
  );
}

export const styles = StyleSheet.create({
  label: LABEL,
  meta: META,
  ring: { alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.reward.soft },
});

export type { IconName };
