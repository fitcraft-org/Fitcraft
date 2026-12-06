import { LinearGradient } from 'expo-linear-gradient';
import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path, Text as SvgText } from 'react-native-svg';

import { GlassCard, TONE } from '@/components/frost/Matte';
import { Text } from '@/components/ui';
import type { CardViz, InsightCardModel } from '@/features/profile/insights';
import { useTheme } from '@/theme';

export const CARD_W = 316;
export const CARD_H = 198;

/** Movement insights draw in the one warm tone. */
const ink = TONE.move.ink;
/** The donut's parts, strongest first: one tone at three strengths, never a second hue. */
const PART_OPACITY = [1, 0.55, 0.28];

function Bars({ viz }: { viz: Extract<CardViz, { kind: 'bars' }> }) {
  const t = useTheme();
  const max = Math.max(1, ...viz.values);
  const many = viz.values.length > 12;
  return (
    <View style={{ width: 100, gap: 7 }}>
      <View style={{ height: 64, flexDirection: 'row', alignItems: 'flex-end', gap: many ? 1 : 3 }}>
        {viz.values.map((v, i) => {
          const on = viz.single != null ? i === viz.single : i >= viz.highlightFrom;
          const h = Math.max(3, (v / max) * 62);
          return on ? (
            <LinearGradient key={i} colors={[ink, `${ink}99`]} style={{ flex: 1, height: h, borderRadius: 2 }} />
          ) : (
            <View key={i} style={{ flex: 1, height: h, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.12)' }} />
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={[styles.axis, { fontFamily: t.font.family.meta }]}>{viz.axis[0]}</Text>
        <Text style={[styles.axis, { fontFamily: t.font.family.meta }]}>{viz.axis[1]}</Text>
      </View>
    </View>
  );
}

function Step({ viz }: { viz: Extract<CardViz, { kind: 'step' }> }) {
  const t = useTheme();
  return (
    <View style={{ width: 100, height: 100 }}>
      <Text style={[styles.axis, { position: 'absolute', left: 0, top: 2, fontFamily: t.font.family.meta }]}>{viz.from}</Text>
      <View style={{ position: 'absolute', left: 0, top: 16 }}>
        <Svg width={100} height={66}>
          <Path d="M4 8 H30 V22 H52 V36 H74 V58 H94" fill="none" stroke={ink} strokeOpacity={0.85} strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />
          <Circle cx={94} cy={58} r={6} fill={ink} fillOpacity={0.22} />
          <Circle cx={94} cy={58} r={3.4} fill={ink} />
        </Svg>
      </View>
      <Text style={[styles.axis, { position: 'absolute', right: 0, bottom: 0, color: '#EEF3F9', fontFamily: t.font.family.meta }]}>{viz.to}</Text>
    </View>
  );
}

function Donut({ viz }: { viz: Extract<CardViz, { kind: 'donut' }> }) {
  const t = useTheme();
  const r = 37.5;
  const c = 2 * Math.PI * r;
  const segments = viz.parts.reduce<{ len: number; offset: number; start: number }[]>((acc, p) => {
    const start = acc.length ? acc[acc.length - 1]!.start + acc[acc.length - 1]!.len + 3 : 0;
    acc.push({ len: Math.max(0, p.share * c - 3), offset: -start, start });
    return acc;
  }, []);
  // The middle names the biggest part in words, so the ring never relies on colour alone.
  const top = viz.parts.reduce<(typeof viz.parts)[number] | null>((best, p) => (!best || p.share > best.share ? p : best), null);
  return (
    <View style={{ width: 100, height: 100, alignItems: 'center', justifyContent: 'center' }}>
      <View style={StyleSheet.absoluteFill}>
        <Svg width={100} height={100}>
          <Circle cx={50} cy={50} r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={8} />
          {segments.map((s, i) => (
            <Circle key={i} cx={50} cy={50} r={r} fill="none" stroke={ink} strokeOpacity={PART_OPACITY[i] ?? 0.28} strokeWidth={8} strokeLinecap="round" strokeDasharray={`${Math.max(0.1, s.len - 4)} ${c}`} strokeDashoffset={s.offset - 2} transform="rotate(-90 50 50)" />
          ))}
        </Svg>
      </View>
      {top ? (
        <View style={{ alignItems: 'center' }}>
          <Text style={{ fontFamily: t.font.family.metric, fontSize: 17, lineHeight: 21, color: '#F4F8FC' }}>{Math.round(top.share * 100)}%</Text>
          <Text numberOfLines={1} style={{ maxWidth: 56, fontFamily: t.font.family.meta, fontSize: 13, lineHeight: 17, color: '#C8D3E0' }}>
            {top.label}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function Ring({ viz }: { viz: Extract<CardViz, { kind: 'ring' }> }) {
  const t = useTheme();
  const r = 36;
  const c = 2 * Math.PI * r;
  return (
    <View style={{ width: 100, height: 100, alignItems: 'center', justifyContent: 'center' }}>
      <View style={StyleSheet.absoluteFill}>
        <Svg width={100} height={100}>
          <Circle cx={50} cy={50} r={r} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth={6} />
          {viz.share > 0 ? <Circle cx={50} cy={50} r={r} fill="none" stroke={ink} strokeWidth={6} strokeLinecap="round" strokeDasharray={`${Math.min(1, viz.share) * c} ${c}`} transform="rotate(-90 50 50)" /> : null}
        </Svg>
      </View>
      <Text style={{ fontFamily: t.font.family.metric, fontSize: 13, lineHeight: 16, color: '#EEF3F9' }}>{viz.center}</Text>
    </View>
  );
}

function Arc({ viz }: { viz: Extract<CardViz, { kind: 'arc' }> }) {
  const t = useTheme();
  const meta = t.font.family.meta;
  return (
    <View style={{ width: 100, height: 100 }}>
      <View style={{ position: 'absolute', left: 0, top: 6 }}>
        <Svg width={100} height={86}>
          <Path d="M10 64 Q50 -4 90 64" fill="none" stroke="rgba(238,243,249,0.4)" strokeWidth={1.4} strokeDasharray="2 5" strokeLinecap="round" />
          <Circle cx={10} cy={64} r={3} fill="rgba(238,243,249,0.8)" />
          <Circle cx={90} cy={64} r={7} fill={ink} fillOpacity={0.22} />
          <Circle cx={90} cy={64} r={4} fill={ink} />
          <SvgText x={50} y={46} textAnchor="middle" fill="#8B97A8" fontSize={13} fontFamily={meta}>
            {viz.mid}
          </SvgText>
          <SvgText x={2} y={82} textAnchor="start" fill="#A9B6C6" fontSize={13} fontFamily={meta}>
            {viz.from}
          </SvgText>
          <SvgText x={98} y={82} textAnchor="end" fill="#EEF3F9" fontSize={13} fontFamily={meta}>
            {viz.to}
          </SvgText>
        </Svg>
      </View>
    </View>
  );
}

function Versus({ viz }: { viz: Extract<CardViz, { kind: 'versus' }> }) {
  const t = useTheme();
  // Two shades of one scheme: you in the accent, them in soft white.
  const you = ink;
  const them = 'rgba(238,243,249,0.55)';
  return (
    <View style={{ marginTop: 14, gap: 10 }}>
      {viz.rows.map((r) => (
        <View key={r.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text numberOfLines={1} style={{ width: 84, fontSize: 14, lineHeight: 18, fontFamily: t.font.family.regular, color: '#C8D3E0' }}>{r.label}</Text>
          <View style={{ flex: 1, gap: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${Math.round(r.youShare * 100)}%`, backgroundColor: you }]} />
              </View>
              <Text style={[styles.vsNum, { fontFamily: t.font.family.metric, color: '#EEF3F9' }]}>{r.you}</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${Math.round(r.themShare * 100)}%`, backgroundColor: them }]} />
              </View>
              <Text style={[styles.vsNum, { fontFamily: t.font.family.metric, color: '#A9B6C6' }]}>{r.them}</Text>
            </View>
          </View>
        </View>
      ))}
    </View>
  );
}

function describe(card: InsightCardModel): string {
  const viz = card.viz;
  if (viz.kind !== 'versus') return `${card.label}, ${card.range}: ${card.value} ${card.unit}. ${card.text}`;
  const them = viz.them;
  return `You versus ${them}, last 28 days. ${viz.rows.map((r) => `${r.label}: you ${r.you}, ${them} ${r.them}`).join('. ')}`;
}

/** One insight on neutral glass: a short label, a big number, one sentence and one small chart in the accent. */
export const InsightCard = memo(function InsightCard({ card, onExplain, width = CARD_W }: { card: InsightCardModel; onExplain?: (key: string) => void; /** Full width where the card stands alone. */ width?: number | '100%' }) {
  const t = useTheme();
  const label = { fontFamily: t.font.family.label, fontSize: 14, lineHeight: 19, color: '#A9B6C6' } as const;
  const meta = { fontFamily: t.font.family.meta, fontSize: 13, lineHeight: 17, color: '#8B97A8' } as const;

  return (
    <Pressable
      accessibilityRole={onExplain ? 'button' : undefined}
      accessibilityLabel={describe(card)}
      accessibilityHint={onExplain ? 'Explains what this means' : undefined}
      disabled={!onExplain}
      onPress={() => onExplain?.(card.key)}
      style={({ pressed }) => ({ width, height: CARD_H, transform: [{ scale: pressed ? 0.985 : 1 }] })}
    >
      <GlassCard radius={28} style={{ flex: 1, paddingVertical: 18, paddingHorizontal: 18 }}>
        <View style={{ height: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          {card.viz.kind === 'versus' ? (
            <Text numberOfLines={1} style={[label, { flexShrink: 1 }]}>
              <Text style={[label, { color: ink }]}>You</Text> and {card.viz.them}
            </Text>
          ) : (
            <Text numberOfLines={1} style={[label, { flexShrink: 1 }]}>
              {card.label}
            </Text>
          )}
          <Text style={meta}>{card.range}</Text>
        </View>

        {card.viz.kind === 'versus' ? (
          <Versus viz={card.viz} />
        ) : (
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 5 }}>
                <Text style={{ fontFamily: t.font.family.dot, fontSize: 36, lineHeight: 42, letterSpacing: -1, color: '#F4F8FC' }}>{card.value}</Text>
                <Text style={{ fontFamily: t.font.family.meta, fontSize: 13, lineHeight: 17, color: '#A9B6C6' }} numberOfLines={1}>
                  {card.unit}
                </Text>
              </View>
              <Text numberOfLines={4} style={{ marginTop: 4, fontSize: 14, lineHeight: 19, fontFamily: t.font.family.regular, color: '#C8D3E0' }}>
                {card.text}
              </Text>
            </View>
            <View style={{ width: 100, height: 100, alignItems: 'center', justifyContent: 'center' }}>
              {card.viz.kind === 'bars' ? <Bars viz={card.viz} /> : null}
              {card.viz.kind === 'step' ? <Step viz={card.viz} /> : null}
              {card.viz.kind === 'donut' ? <Donut viz={card.viz} /> : null}
              {card.viz.kind === 'ring' ? <Ring viz={card.viz} /> : null}
              {card.viz.kind === 'arc' ? <Arc viz={card.viz} /> : null}
            </View>
          </View>
        )}
      </GlassCard>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  axis: { fontSize: 13, lineHeight: 17, color: '#8B97A8' },
  track: { flex: 1, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.07)', overflow: 'hidden' },
  fill: { height: 5, borderRadius: 3 },
  vsNum: { width: 44, textAlign: 'right', fontSize: 13, lineHeight: 17 },
});
