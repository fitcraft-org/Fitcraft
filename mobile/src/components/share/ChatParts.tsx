import { decodePolyline } from '@fitcraft/geo';
import type { ChatMessage, ChatPresence, SharedCard, UserSummary } from '@fitcraft/shared';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useMemo, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  FadeInDown,
  FadeInLeft,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { ACCENT, GlassCard } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { Avatar, Text } from '@/components/ui';
import { REACTION_META, clockTime } from '@/features/share/format';
import { useTheme } from '@/theme';

/** Colours used across the chat: white and greys for text, and the one blue accent for marks (never text). */
export const CHAT = {
  ink: '#F4F8FC',
  ink2: '#C8D3E0',
  ink3: '#A9B6C6',
  ink4: '#7D8A9C',
  vital: ACCENT.ink,
};

/** Reaction icons are one neutral ink; your own reaction is marked by its chip. */
const REACTION_INK = '#EEF3F9';

// ---------------------------------------------------------------- avatars

/** A photo with what the person is doing: a thin accent ring while they are live. The line beside it says the rest. */
export function PresenceAvatar({
  name,
  url,
  size = 52,
  presence,
  group,
}: {
  name: string;
  url: string | null;
  size?: number;
  presence?: ChatPresence | null;
  group?: UserSummary[];
}) {
  const live = !!presence?.live;

  const face =
    group && group.length > 1 && !url ? (
      <View style={{ width: size, height: size }}>
        <View style={{ position: 'absolute', left: 0, top: 0 }}>
          <Avatar name={group[0]!.displayName} url={group[0]!.avatarUrl} size={size * 0.68} />
        </View>
        <View
          style={{
            position: 'absolute',
            right: 0,
            bottom: 0,
            borderRadius: size,
            borderWidth: 2,
            borderColor: '#0B111B',
          }}
        >
          <Avatar name={group[1]!.displayName} url={group[1]!.avatarUrl} size={size * 0.62} />
        </View>
      </View>
    ) : (
      <Avatar name={name} url={url} size={live ? size - 6 : size} />
    );

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {live ? (
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            { borderRadius: size / 2, borderWidth: 2, borderColor: CHAT.vital },
          ]}
        />
      ) : null}
      {face}
    </View>
  );
}

// ---------------------------------------------------------------- shared cards

const TYPE: Record<SharedCard['type'], { label: string; icon: IconName }> = {
  activity: { label: 'Session', icon: 'run' },
  post: { label: 'Post', icon: 'image' },
  record: { label: 'New best', icon: 'award' },
  goal: { label: 'Goal', icon: 'target' },
  recap: { label: 'Month story', icon: 'calendar' },
  profile: { label: 'Profile', icon: 'user' },
  challenge: { label: 'Challenge', icon: 'swords' },
  club: { label: 'Club', icon: 'users' },
  course: { label: 'Practice', icon: 'play' },
  lesson: { label: 'Practice', icon: 'play' },
  live_class: { label: 'Live class', icon: 'live' },
  routine: { label: 'Routine', icon: 'dumbbell' },
  life_story: { label: 'Real story', icon: 'book' },
};

function RouteSketch({
  polyline,
  width,
  height,
  color,
}: {
  polyline: string;
  width: number;
  height: number;
  color: string;
}) {
  const d = useMemo(() => {
    try {
      const pts = decodePolyline(polyline);
      if (pts.length < 2) return null;
      const lats = pts.map((p) => p.lat);
      const lngs = pts.map((p) => p.lng);
      const [minLat, maxLat, minLng, maxLng] = [
        Math.min(...lats),
        Math.max(...lats),
        Math.min(...lngs),
        Math.max(...lngs),
      ];
      const pad = 18;
      const scale = Math.min(
        (width - pad * 2) / (maxLng - minLng || 1),
        (height - pad * 2) / (maxLat - minLat || 1),
      );
      const ox = (width - (maxLng - minLng) * scale) / 2;
      const oy = (height - (maxLat - minLat) * scale) / 2;
      return pts
        .map(
          (p, i) =>
            `${i ? 'L' : 'M'}${(ox + (p.lng - minLng) * scale).toFixed(1)} ${(oy + (maxLat - p.lat) * scale).toFixed(1)}`,
        )
        .join(' ');
    } catch {
      return null;
    }
  }, [polyline, width, height]);
  if (!d) return null;
  return (
    <Svg width={width} height={height}>
      <Path
        d={d}
        fill="none"
        stroke={color}
        strokeOpacity={0.22}
        strokeWidth={7}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <Path
        d={d}
        fill="none"
        stroke={color}
        strokeWidth={2.4}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </Svg>
  );
}

export const CARD_W = 252;

/** Something shared into a chat: a neutral glass card (a route in the accent) that opens the real screen. */
export function SharedCardView({
  card,
  onPress,
  onLongPress,
}: {
  card: SharedCard;
  onPress: () => void;
  onLongPress?: () => void;
}) {
  const t = useTheme();
  const meta = TYPE[card.type];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${meta.label}: ${card.title}${card.metric ? `, ${card.metric.value} ${card.metric.unit}` : ''}. Opens it.`}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={280}
    >
      <GlassCard radius={22} blur={false} style={{ width: CARD_W, overflow: 'hidden' }}>
        {card.polyline ? (
          <View style={styles.map}>
            <LinearGradient
              colors={['rgba(255,255,255,0.03)', 'rgba(0,0,0,0.25)']}
              style={StyleSheet.absoluteFill}
            />
            <RouteSketch polyline={card.polyline} width={CARD_W - 2} height={112} color={ACCENT.ink} />
          </View>
        ) : card.imageUrl ? (
          <Image
            source={{ uri: card.imageUrl }}
            style={{ width: CARD_W - 2, height: card.type === 'profile' ? 120 : 150 }}
            contentFit="cover"
            accessible={false}
          />
        ) : null}
        <View style={{ padding: 14, gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Icon name={meta.icon} size={13} color="#A3AEBD" />
            <Text
              style={{
                fontFamily: t.font.family.medium,
                fontSize: 13,
                lineHeight: 17,
                color: '#A3AEBD',
              }}
            >
              {meta.label}
            </Text>
          </View>
          <Text
            numberOfLines={2}
            style={{
              fontSize: 15,
              lineHeight: 20,
              fontFamily: t.font.family.medium,
              color: CHAT.ink,
            }}
          >
            {card.title}
          </Text>
          {card.metric ? (
            <Text
              style={{
                fontFamily: t.font.family.dot,
                fontSize: 30,
                lineHeight: 36,
                letterSpacing: -0.8,
                color: CHAT.ink,
              }}
            >
              {card.metric.value}
              <Text style={{ fontFamily: t.font.family.meta, fontSize: 13, color: CHAT.ink3 }}>
                {' '}
                {card.metric.unit}
              </Text>
            </Text>
          ) : null}
          {card.subtitle ? (
            <Text
              numberOfLines={2}
              style={{
                fontSize: 13,
                lineHeight: 18,
                fontFamily: t.font.family.regular,
                color: CHAT.ink3,
              }}
            >
              {card.subtitle}
            </Text>
          ) : null}
        </View>
      </GlassCard>
    </Pressable>
  );
}

// ---------------------------------------------------------------- bubbles

export type SendState = 'sending' | 'failed' | 'sent' | 'seen';

interface BubbleProps {
  m: ChatMessage;
  mine: boolean;
  /** In a group: the sender's photo beside the last bubble of a run, the name above the first. */
  showAvatar: boolean;
  showName: boolean;
  /** Joined to the bubble above / below (same sender, within minutes). */
  joinTop: boolean;
  joinBottom: boolean;
  /** Time and state under the last bubble of a run. */
  showMeta: boolean;
  state?: SendState;
  simple: boolean;
  group: boolean;
  onLongPress: () => void;
  onOpenCard: (url: string) => void;
  onRetry?: () => void;
  onOpenPhoto?: (url: string) => void;
  /** A chat request not yet accepted: photos stay blurred. */
  blurPhotos?: boolean;
  /** Just sent or just arrived: yours rises out of the chat bar, theirs slides in from their side. */
  fresh?: boolean;
}

/**
 * Entrances for new messages. The list is inverted, so "down" inside a row
 * reads as rising on screen. Reduce Motion turns both off (Reanimated's default).
 */
const RISE = FadeInDown.springify().damping(18).stiffness(240).mass(0.7);
const ARRIVE = FadeInLeft.duration(260);

export function MessageBubble({
  m,
  mine,
  showAvatar,
  showName,
  joinTop,
  joinBottom,
  showMeta,
  state,
  simple,
  group,
  onLongPress,
  onOpenCard,
  onRetry,
  onOpenPhoto,
  blurPhotos,
  fresh,
}: BubbleProps) {
  const t = useTheme();
  const size = simple ? 17 : 15.5;
  const line = simple ? 24 : 22;

  if (m.kind === 'system') {
    return (
      <Text
        style={{
          alignSelf: 'center',
          textAlign: 'center',
          marginVertical: 10,
          marginHorizontal: 30,
          fontFamily: t.font.family.regular,
          fontSize: 13,
          lineHeight: 17,
          color: CHAT.ink4,
        }}
      >
        {m.body}
      </Text>
    );
  }

  const r = 22;
  const small = 7;
  const corners = mine
    ? {
        borderTopLeftRadius: r,
        borderBottomLeftRadius: r,
        borderTopRightRadius: joinTop ? small : r,
        borderBottomRightRadius: joinBottom ? small : r,
      }
    : {
        borderTopRightRadius: r,
        borderBottomRightRadius: r,
        borderTopLeftRadius: joinTop ? small : r,
        borderBottomLeftRadius: joinBottom ? small : r,
      };

  const hidden = m.fromBlocked || !!m.deletedAt;
  const hasText = !hidden && m.body.trim().length > 0;

  const textBubble = (body: ReactBody) => (
    <View
      style={[
        styles.bubble,
        corners,
        mine ? styles.mine : styles.theirs,
        hidden ? styles.ghost : null,
      ]}
    >
      {mine && !hidden ? (
        <LinearGradient
          colors={['rgba(141,187,255,0.30)', 'rgba(141,187,255,0.12)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[StyleSheet.absoluteFill, corners]}
        />
      ) : null}
      {body}
    </View>
  );

  const reply =
    m.replyTo && !hidden ? (
      <View style={styles.reply}>
        <Text
          numberOfLines={1}
          style={{
            fontFamily: t.font.family.semibold,
            fontSize: 13,
            lineHeight: 17,
            color: CHAT.ink,
          }}
        >
          {m.replyTo.senderName}
        </Text>
        <Text
          numberOfLines={2}
          style={{
            fontFamily: t.font.family.regular,
            fontSize: 13,
            lineHeight: 17,
            color: CHAT.ink3,
          }}
        >
          {m.replyTo.preview}
        </Text>
      </View>
    ) : null;

  let content: ReactBody;
  if (hidden) {
    content = textBubble(
      <Text
        style={{
          fontFamily: t.font.family.regular,
          fontStyle: 'italic',
          fontSize: 14,
          lineHeight: 19,
          color: CHAT.ink4,
        }}
      >
        {m.deletedAt ? 'Message deleted' : 'Hidden: from someone you blocked'}
      </Text>,
    );
  } else if (m.kind === 'share' && m.share) {
    const card = m.share;
    content = (
      <View style={{ gap: 4, alignItems: mine ? 'flex-end' : 'flex-start' }}>
        {reply ? textBubble(reply) : null}
        <SharedCardView
          card={card}
          onPress={() => onOpenCard(card.url)}
          onLongPress={onLongPress}
        />
        {hasText
          ? textBubble(
              <Text
                style={{
                  fontFamily: t.font.family.regular,
                  fontSize: size,
                  lineHeight: line,
                  color: CHAT.ink,
                }}
              >
                {m.body}
              </Text>,
            )
          : null}
      </View>
    );
  } else if (m.kind === 'photo') {
    const n = m.photoUrls.length;
    const w = n === 1 ? 236 : 116;
    const h = n === 1 ? 290 : 116;
    content = (
      <View style={{ gap: 4, alignItems: mine ? 'flex-end' : 'flex-start' }}>
        <View
          style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, width: n === 1 ? 236 : 236 }}
        >
          {m.photoUrls.map((u) => (
            <Pressable
              key={u}
              accessibilityRole="imagebutton"
              accessibilityLabel="Photo. Opens it larger."
              onPress={() => onOpenPhoto?.(u)}
              onLongPress={onLongPress}
              delayLongPress={280}
            >
              <Image
                source={{ uri: u }}
                style={{
                  width: w,
                  height: h,
                  borderRadius: 18,
                  backgroundColor: 'rgba(255,255,255,0.06)',
                  opacity: state === 'sending' ? 0.6 : 1,
                }}
                blurRadius={blurPhotos ? 40 : 0}
                contentFit="cover"
              />
            </Pressable>
          ))}
        </View>
        {hasText
          ? textBubble(
              <Text
                style={{
                  fontFamily: t.font.family.regular,
                  fontSize: size,
                  lineHeight: line,
                  color: CHAT.ink,
                }}
              >
                {m.body}
              </Text>,
            )
          : null}
      </View>
    );
  } else {
    content = textBubble(
      <>
        {reply}
        <Text
          selectable={false}
          style={{
            fontFamily: t.font.family.regular,
            fontSize: size,
            lineHeight: line,
            color: CHAT.ink,
          }}
        >
          {m.body}
        </Text>
      </>,
    );
  }

  const time = clockTime(m.createdAt);
  const stateText =
    state === 'sending'
      ? 'Sending…'
      : state === 'failed'
        ? 'Not sent. Tap to try again'
        : state === 'seen'
          ? 'Seen'
          : state === 'sent'
            ? 'Sent'
            : null;

  return (
    <Animated.View
      entering={fresh ? (mine ? RISE : ARRIVE) : undefined}
      style={{ marginTop: joinTop ? 2 : 10, paddingHorizontal: 14 }}
    >
      {showName && group && !mine ? (
        <Text
          style={{
            marginLeft: 46,
            marginBottom: 3,
            fontFamily: t.font.family.medium,
            fontSize: 13,
            lineHeight: 17,
            color: CHAT.ink3,
          }}
        >
          {m.sender?.displayName}
        </Text>
      ) : null}
      <View style={{ flexDirection: mine ? 'row-reverse' : 'row', alignItems: 'flex-end', gap: 8 }}>
        {group && !mine ? (
          <View style={{ width: 30 }}>
            {showAvatar && m.sender ? (
              <Avatar name={m.sender.displayName} url={m.sender.avatarUrl} size={30} />
            ) : null}
          </View>
        ) : null}
        <Pressable
          accessibilityRole="text"
          accessibilityLabel={`${mine ? 'You' : (m.sender?.displayName ?? 'FitCraft')}, ${time}: ${hidden ? 'hidden' : m.body || (m.share ? `shared ${m.share.title}` : 'photo')}`}
          accessibilityHint="Long press for reactions and options"
          onLongPress={onLongPress}
          delayLongPress={280}
          style={{ maxWidth: '78%' }}
        >
          {content}
        </Pressable>
      </View>
      {m.reactions.length ? (
        <View
          style={[
            styles.reactions,
            { alignSelf: mine ? 'flex-end' : 'flex-start', marginLeft: group && !mine ? 38 : 0 },
          ]}
        >
          {m.reactions.map((rx) => {
            const meta = REACTION_META[rx.reaction];
            return (
              <View
                key={rx.reaction}
                style={[
                  styles.reactionChip,
                  rx.mine
                    ? {
                        borderColor: 'rgba(141,187,255,0.45)',
                        backgroundColor: 'rgba(141,187,255,0.16)',
                      }
                    : null,
                ]}
              >
                <Icon name={meta.icon} size={13} color={REACTION_INK} filled />
                {rx.count > 1 ? (
                  <Text
                    style={{
                      fontFamily: t.font.family.meta,
                      fontSize: 13,
                      lineHeight: 17,
                      color: CHAT.ink2,
                    }}
                  >
                    {rx.count}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}
      {showMeta ? (
        <Pressable
          disabled={state !== 'failed'}
          onPress={onRetry}
          style={{
            alignSelf: mine ? 'flex-end' : 'flex-start',
            marginTop: 4,
            marginHorizontal: group && !mine ? 40 : 4,
          }}
        >
          <Text
            style={{
              fontFamily: t.font.family.meta,
              fontSize: 13,
              lineHeight: 17,
              color: state === 'failed' ? t.colors.danger : CHAT.ink4,
            }}
          >
            {[time, m.editedAt && !m.deletedAt ? 'Edited' : null, mine ? stateText : null]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </Pressable>
      ) : null}
    </Animated.View>
  );
}

type ReactBody = ReactNode;

/** "Today", "Yesterday" or a date between messages. */
export function DaySeparator({ label }: { label: string }) {
  const t = useTheme();
  return (
    <View style={{ alignItems: 'center', marginTop: 18, marginBottom: 6 }}>
      <Text
        style={{
          fontFamily: t.font.family.meta,
          fontSize: 13,
          lineHeight: 17,
          color: CHAT.ink4,
        }}
      >
        {label}
      </Text>
    </View>
  );
}

/** Three grey dots, rising one after another. */
export function TypingDots({ names }: { names: string[] }) {
  const t = useTheme();
  const reduce = useReducedMotion();
  return (
    <View
      style={{
        paddingHorizontal: 14,
        marginTop: 10,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
      }}
      accessibilityLiveRegion="polite"
      accessibilityLabel={`${names.join(' and ')} ${names.length > 1 ? 'are' : 'is'} typing`}
    >
      <View
        style={[
          styles.bubble,
          styles.theirs,
          { flexDirection: 'row', gap: 5, paddingVertical: 13, borderRadius: 20 },
        ]}
      >
        {[0, 1, 2].map((i) => (
          <Dot key={i} color={CHAT.ink3} delay={i * 160} still={reduce} />
        ))}
      </View>
      {names.length > 1 ? (
        <Text style={{ fontFamily: t.font.family.regular, fontSize: 13, color: CHAT.ink4 }}>
          {names.slice(0, 2).join(', ')}
        </Text>
      ) : null}
    </View>
  );
}

function Dot({ color, delay, still }: { color: string; delay: number; still: boolean }) {
  const y = useSharedValue(0);
  useEffect(() => {
    if (still) return;
    y.set(
      withDelay(
        delay,
        withRepeat(
          withSequence(
            withTiming(-4, { duration: 260 }),
            withTiming(0, { duration: 260 }),
            withTiming(0, { duration: 380 }),
          ),
          -1,
        ),
      ),
    );
  }, [delay, still, y]);
  const s = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));
  return (
    <Animated.View style={[{ width: 7, height: 7, borderRadius: 4, backgroundColor: color }, s]} />
  );
}

const styles = StyleSheet.create({
  map: {
    width: CARD_W - 2,
    height: 112,
    backgroundColor: '#1C1E23',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.06)',
  },
  bubble: { paddingHorizontal: 14, paddingVertical: 9, overflow: 'hidden' },
  // Mine: the one blue, faint, as glass.
  mine: {
    borderWidth: 1,
    borderColor: 'rgba(141,187,255,0.30)',
    backgroundColor: 'rgba(30,52,86,0.72)',
    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.18)',
  },
  // Neutral grey glass, so it sits on the chat's matte grey without a blue cast.
  theirs: {
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.11)',
    backgroundColor: 'rgba(40,42,48,0.9)',
    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.10)',
  },
  ghost: {
    backgroundColor: 'transparent',
    borderStyle: 'dashed',
    borderColor: 'rgba(255,255,255,0.16)',
  },
  reply: {
    borderLeftWidth: 2,
    borderLeftColor: CHAT.vital,
    paddingLeft: 9,
    marginBottom: 6,
    marginTop: 2,
  },
  reactions: { flexDirection: 'row', gap: 4, marginTop: -4, marginHorizontal: 8 },
  reactionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 24,
    paddingHorizontal: 7,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    backgroundColor: 'rgba(18,27,43,0.94)',
  },
});
