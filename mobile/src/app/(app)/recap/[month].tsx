import type { MonthlyRecap } from '@fitcraft/shared';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, Share, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassBackdrop, GlassCard, NeuButton, TONE, type Tone } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { SendSheet } from '@/components/share/Sheets';
import { LiquidButton } from '@/components/frost/Liquid';
import { ErrorState, Skeleton, Text } from '@/components/ui';
import { monthName, useRecap } from '@/features/goals/queries';
import { RECORD_LABEL, spokenRecord } from '@/features/profile/insights';
import { sportLabel } from '@/lib/format';
import { useTheme } from '@/theme';

/** One big number of the story: a small glyph in the metric's tone, what it is, then the number and its unit. */
function Big({
  value,
  unit,
  label,
  icon,
  tone = 'move',
}: {
  value: string;
  unit?: string;
  label: string;
  icon?: IconName;
  tone?: Tone;
}) {
  const t = useTheme();
  return (
    <View accessible accessibilityLabel={`${label}: ${value} ${unit ?? ''}`} style={{ gap: 2 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
        {icon ? <Icon name={icon} size={16} color={TONE[tone].ink} /> : null}
        <Text
          style={{
            flex: 1,
            fontSize: 15,
            lineHeight: 20,
            fontFamily: t.font.family.medium,
            color: '#A9B6C6',
          }}
        >
          {label}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
        <Text
          style={{
            fontFamily: t.font.family.dot,
            fontSize: 52,
            lineHeight: 60,
            letterSpacing: -1.5,
            color: '#F4F8FC',
          }}
        >
          {value}
        </Text>
        {unit ? (
          <Text
            style={{
              fontFamily: t.font.family.meta,
              fontSize: 15,
              lineHeight: 20,
              color: '#A9B6C6',
            }}
          >
            {unit}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** One page of the story. The cover takes apricot (movement) and new bests take sage (wins); the rest stay neutral. */
interface Slide {
  key: string;
  tone?: Tone;
  body: ReactNode;
}

function slides(r: MonthlyRecap, t: ReturnType<typeof useTheme>): Slide[] {
  const month = monthName(r.month);
  const hours = Math.floor(r.minutes / 60);
  const mins = r.minutes % 60;
  const h1 = (s: string) => (
    <Text
      style={{ fontSize: 26, lineHeight: 32, fontFamily: t.font.family.semibold, color: '#F4F8FC' }}
    >
      {s}
    </Text>
  );
  const p = (s: string) => (
    <Text
      style={{ fontSize: 17, lineHeight: 25, fontFamily: t.font.family.regular, color: '#D6DEE8' }}
    >
      {s}
    </Text>
  );
  const out: Slide[] = [
    {
      key: 'cover',
      tone: 'move',
      body: (
        <View style={{ gap: 10 }}>
          <Text
            style={{
              fontFamily: t.font.family.medium,
              fontSize: 15,
              lineHeight: 20,
              color: '#A9B6C6',
            }}
          >
            Your month in movement
          </Text>
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            adjustsFontSizeToFit
            style={{
              fontFamily: t.font.family.semibold,
              fontSize: 52,
              lineHeight: 60,
              letterSpacing: -1.5,
              color: '#F4F8FC',
            }}
          >
            {month}
          </Text>
          {p(`${r.sessions} sessions across ${r.activeDays} days. Tap to see how it went.`)}
        </View>
      ),
    },
    {
      key: 'totals',
      body: (
        <View style={{ gap: 18 }}>
          {h1('What you did')}
          <Big
            icon="timer"
            label="Time moving"
            value={hours ? `${hours}h ${mins}m` : `${mins}`}
            unit={hours ? undefined : 'min'}
          />
          {r.distanceKm > 0 ? (
            <Big icon="navigation" label="Distance" value={r.distanceKm.toFixed(1)} unit="km" />
          ) : null}
          <Big
            icon="calendar"
            label="Active days"
            value={String(r.activeDays)}
            unit={`of ${new Date(Number(r.month.slice(0, 4)), Number(r.month.slice(5, 7)), 0).getDate()}`}
          />
        </View>
      ),
    },
  ];
  if (r.bestDay) {
    const d = new Date(`${r.bestDay.localDate}T12:00:00`).toLocaleDateString('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    });
    out.push({
      key: 'best',
      body: (
        <View style={{ gap: 12 }}>
          {h1('Your biggest day')}
          <Big icon="flame" label={d} value={String(r.bestDay.minutes)} unit="min" />
          {r.topSport ? p(`${sportLabel(r.topSport)} was your sport of the month.`) : null}
        </View>
      ),
    });
  }
  out.push({
    key: 'records',
    tone: r.records.length ? 'reward' : undefined,
    body: (
      <View style={{ gap: 14 }}>
        {h1(r.records.length ? 'New bests' : 'Steady month')}
        {r.records.length
          ? r.records.slice(0, 4).map((rec) => (
              <View key={rec.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                {/* A best is a win: a sage mark beside neutral words. */}
                <Icon name="award" size={17} color={TONE.reward.ink} />
                <Text
                  style={{
                    flex: 1,
                    fontSize: 16,
                    lineHeight: 22,
                    fontFamily: t.font.family.regular,
                    color: '#C8D3E0',
                  }}
                >
                  {RECORD_LABEL[rec.key].charAt(0) + RECORD_LABEL[rec.key].slice(1).toLowerCase()}
                </Text>
                <Text
                  style={{
                    fontSize: 18,
                    lineHeight: 24,
                    fontFamily: t.font.family.metric,
                    color: '#F4F8FC',
                  }}
                >
                  {spokenRecord(rec.key, rec.value)}
                </Text>
              </View>
            ))
          : p('No new records this month. Showing up is the record that counts.')}
      </View>
    ),
  });
  const pct = r.change.minutesPct;
  const days = r.change.activeDaysDiff;
  out.push({
    key: 'change',
    body: (
      <View style={{ gap: 14 }}>
        {h1('Against last month')}
        {pct != null ? (
          <Big icon="trend" label="Moving time" value={`${pct >= 0 ? '+' : ''}${pct}`} unit="%" />
        ) : null}
        {days != null ? (
          <Big
            icon="calendar"
            label="Active days"
            value={`${days >= 0 ? '+' : ''}${days}`}
            unit="days"
          />
        ) : null}
        {pct == null && days == null
          ? p('Your first month on FitCraft. Next month will have something to compare.')
          : null}
      </View>
    ),
  });
  return out;
}

/** A month in review, as a short story you tap through. */
export default function RecapScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { month } = useLocalSearchParams<{ month: string }>();
  const q = useRecap(String(month));
  const [i, setI] = useState(0);
  const [sending, setSending] = useState(false);
  const close = () => (router.canGoBack() ? router.back() : router.replace('/progress'));
  const list = q.data ? slides(q.data, t) : [];
  const at = Math.min(i, Math.max(0, list.length - 1));
  const s = list[at];
  const share = () => {
    if (!q.data) return;
    const r = q.data;
    void Share.share({
      message: `My ${monthName(r.month)} on FitCraft: ${r.sessions} sessions, ${Math.round(r.minutes / 60)} hours${r.distanceKm ? `, ${r.distanceKm.toFixed(0)} km` : ''}.`,
    }).catch(() => undefined);
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#06080D' }}>
      <GlassBackdrop />
      {q.data?.coverUrl ? (
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { opacity: at === 0 ? 0.55 : 0.18 }]}
        >
          <Image
            source={{ uri: q.data.coverUrl }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
          />
          <LinearGradient
            colors={['rgba(6,8,13,0.2)', 'rgba(6,8,13,0.85)']}
            style={StyleSheet.absoluteFill}
          />
        </View>
      ) : null}

      <View style={[styles.top, { top: insets.top + 10 }]}>
        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={list.length ? `Page ${at + 1} of ${list.length}` : 'Loading'}
          style={{ flex: 1, flexDirection: 'row', gap: 4 }}
        >
          {list.map((x, k) => (
            <View
              key={x.key}
              style={[
                styles.seg,
                { backgroundColor: k <= at ? '#F4F8FC' : 'rgba(255,255,255,0.22)' },
              ]}
            />
          ))}
        </View>
        <LiquidButton size={44} icon="close" accessibilityLabel="Close" onPress={close} />
      </View>

      {q.isLoading ? (
        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel="Loading your recap"
          style={{ flex: 1, justifyContent: 'center', padding: 20 }}
        >
          <Skeleton height={280} radius={34} />
        </View>
      ) : q.isError || !s ? (
        <View style={{ flex: 1, justifyContent: 'center', padding: 20 }}>
          <ErrorState
            error={q.error}
            onRetry={() => void q.refetch()}
            title="Couldn't load this recap"
          />
        </View>
      ) : (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous"
            onPress={() => setI(Math.max(0, at - 1))}
            style={[styles.half, { left: 0 }]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next"
            onPress={() => (at < list.length - 1 ? setI(at + 1) : close())}
            style={[styles.half, { right: 0 }]}
          />
          <View
            pointerEvents="box-none"
            style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 20 }}
          >
            <Animated.View key={s.key} entering={FadeIn.duration(320)} pointerEvents="none">
              <GlassCard radius={34} tone={s.tone} style={{ padding: 26 }}>
                {s.body}
              </GlassCard>
            </Animated.View>
          </View>
          <View style={[styles.bottom, { bottom: insets.bottom + 18 }]}>
            {at === list.length - 1 ? (
              <>
                <NeuButton
                  label="Send to a friend"
                  icon="send"
                  wellIcon
                  height={54}
                  onPress={() => setSending(true)}
                  // The main action is wider, so "Send to a friend" is never cut off beside Share.
                  style={{ flex: 1.8 }}
                />
                <NeuButton
                  label="Share"
                  icon="share"
                  height={54}
                  onPress={share}
                  style={{ flex: 1 }}
                />
              </>
            ) : (
              <Text
                style={{
                  flex: 1,
                  textAlign: 'center',
                  fontSize: 15,
                  lineHeight: 20,
                  fontFamily: t.font.family.regular,
                  color: '#A9B6C6',
                }}
              >
                {`Tap to continue · ${at + 1} of ${list.length}`}
              </Text>
            )}
          </View>
        </>
      )}
      <SendSheet
        visible={sending}
        onClose={() => setSending(false)}
        share={q.data ? { type: 'recap', id: q.data.month } : null}
        what="your month"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  top: {
    position: 'absolute',
    left: 20,
    right: 20,
    zIndex: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  seg: { flex: 1, height: 4, borderRadius: 2 },
  half: { position: 'absolute', top: 90, bottom: 110, width: '40%', zIndex: 2 },
  bottom: { position: 'absolute', left: 20, right: 20, zIndex: 3, flexDirection: 'row', gap: 12 },
});
