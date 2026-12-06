import * as Haptics from 'expo-haptics';
import { usePathname, useRouter, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { Keyboard, Modal, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { FadeIn, FadeOut, SlideInDown, SlideOutDown, ZoomIn, ZoomOut, runOnJS, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TONE } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { AnimatedIcon } from '@/components/motion';
import { PressableScale, Text } from '@/components/ui';
import { useMeData, useToday } from '@/features/me/queries';
import { useAiStatus, useLogWater } from '@/features/track/queries';
import { newIdempotencyKey } from '@/lib/idempotency';
import { useTheme } from '@/theme';

import { AssistantOrb } from './AssistantOrb';

const SIZE = 56;
const GLASS_ML = 250;

/** Screens where the assistant would get in the way. */
const HIDDEN = ['/record/live', '/move/player', '/track/chat', '/track/photo', '/track/review', '/track/scan', '/post/compose', '/onboarding', '/settings', '/news/', '/you', '/users/', '/progress', '/recap/', '/share', '/intelligence', '/stories/', '/reels/', '/real-stories/', '/search', '/admin/', '/routes', '/record/save', '/activity/route-photo'];

type Side = 'left' | 'right';

/** Where the orb sits survives screen changes (but not app restarts). */
const saved: { side: Side; y: number | null } = { side: 'right', y: null };
function remember(side: Side, y: number) {
  saved.side = side;
  saved.y = y;
}

interface Context {
  title: string;
  prompts: string[];
}

/** Suggestions for the screen the member is looking at. */
function contextFor(path: string): Context {
  if (path.startsWith('/activity')) return { title: 'About this activity', prompts: ['Explain this activity in plain words', 'How does this compare with my last one?', 'What should I do next time?'] };
  if (path.startsWith('/clubs')) return { title: 'About this club', prompts: ["Summarise this club's week", 'Which club session suits me?', 'How is my program going?'] };
  if (path.startsWith('/challenges')) return { title: 'About this challenge', prompts: ['How many days do I still need?', 'Plan my week to finish this challenge'] };
  if (path.startsWith('/track') || path === '/track') return { title: 'For your food and water', prompts: ['Help me log lunch: dal, rice and two rotis', 'How am I doing on protein today?', 'Which days did I forget to log food?'] };
  if (path.startsWith('/explore')) return { title: 'Get inspired', prompts: ['Plan a gentle first week for me', 'Suggest a club that fits my routine', 'What could change for me in 40 days?'] };
  if (path.startsWith('/post') || path.startsWith('/people')) return { title: 'For your circle', prompts: ['Summarise what my circle did this week', 'Suggest a club that fits my routine'] };
  if (path.startsWith('/vault')) return { title: 'About your Vault', prompts: ['How much did I earn this week?', 'Which sneaker should I equip for yoga?', 'How do I finish the TGIF Mission?'] };
  if (path.startsWith('/record') || path.startsWith('/move') || path.startsWith('/session')) return { title: 'Before you move', prompts: ['I have 20 minutes and no equipment. Which session fits?', 'Plan an easy recovery day'] };
  if (path.startsWith('/you') || path.startsWith('/users')) return { title: 'About your progress', prompts: ['Explain my progress this month', 'Where am I most consistent?'] };
  return { title: 'For today', prompts: ['What should I do today to keep my streak?', 'Plan my week: short sessions that fit 30 minutes a day', 'Explain my week in plain words'] };
}

interface QuickAction {
  key: string;
  icon: IconName;
  label: string;
  run: () => void;
}

/**
 * The floating AI assistant: an animated orb that rests fully on screen, just
 * above the tab bar. Drag it to either edge to move it. Tap opens a sheet with suggestions for the current screen; long
 * press fans out quick actions that work even while AI is switched off.
 */
export function Assistant() {
  const path = usePathname();
  // Always within reach, Home included; only screens it would get in the way of hide it.
  const hidden = HIDDEN.some((p) => path.startsWith(p));
  const [keyboard, setKeyboard] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboard(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboard(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  if (hidden || keyboard) return null;
  return <AssistantBubble path={path} />;
}

function AssistantBubble({ path }: { path: string }) {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { today } = useToday();
  const logWater = useLogWater();
  const [sheet, setSheet] = useState(false);
  const [fan, setFan] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);

  const minY = insets.top + 72;
  const maxY = height - insets.bottom - 170;
  const clampY = (v: number) => Math.min(maxY, Math.max(minY, v));
  const restX = (s: Side) => (s === 'right' ? width - SIZE - 12 : 12);

  const [side, setSide] = useState<Side>(saved.side);
  const [restY, setRestY] = useState(() => clampY(saved.y ?? maxY));
  const [tucked, setTucked] = useState(false);
  const x = useSharedValue(restX(side));
  const y = useSharedValue(restY);
  const sx = useSharedValue(0);
  const sy = useSharedValue(0);

  const untuck = () => {
    setTucked(false);
    x.set(withSpring(restX(side), t.springs.bouncy));
  };

  // The "+250 ml" confirmation fades after a moment.
  useEffect(() => {
    if (!flash) return;
    const id = setTimeout(() => setFlash(null), 1800);
    return () => clearTimeout(id);
  }, [flash]);

  const settle = (endX: number, endY: number) => {
    const s: Side = endX + SIZE / 2 < width / 2 ? 'left' : 'right';
    const ny = clampY(endY);
    remember(s, ny);
    setSide(s);
    setRestY(ny);
    x.set(withSpring(restX(s), t.springs.bouncy));
    y.set(withSpring(ny, t.springs.bouncy));
    setTucked(false);
  };

  const actions: QuickAction[] = [
    {
      key: 'water',
      icon: 'droplet',
      label: `Add ${GLASS_ML} ml water`,
      run: () => {
        logWater.mutate({ ml: GLASS_ML, localDate: today, idempotencyKey: newIdempotencyKey() });
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setFlash(`+${GLASS_ML} ml water`);
      },
    },
    { key: 'meal', icon: 'food', label: 'Log a meal', run: () => router.push({ pathname: '/track/add-food', params: { date: today } } as Href) },
    { key: 'move', icon: 'run', label: 'Start a workout', run: () => router.navigate('/record') },
    { key: 'ask', icon: 'chat', label: 'Ask a question', run: () => router.push('/track/chat') },
  ];

  function onTap() {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (tucked) untuck();
    setSheet(true);
  }
  function onHold() {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    untuck();
    setFan(true);
  }

  const pan = Gesture.Pan()
    .minDistance(6)
    .onStart(() => {
      sx.set(x.get());
      sy.set(y.get());
    })
    .onUpdate((e) => {
      x.set(sx.get() + e.translationX);
      y.set(sy.get() + e.translationY);
    })
    .onEnd((e) => {
      runOnJS(settle)(x.get() + e.velocityX * 0.05, y.get() + e.velocityY * 0.05);
    });
  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd(() => onTap());
  const hold = Gesture.LongPress()
    .minDuration(320)
    .runOnJS(true)
    .onStart(() => onHold());

  const bubble = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }, { translateY: y.get() }] }));

  // The fan opens toward the middle of the screen.
  const dir = side === 'right' ? -1 : 1;
  const fanSpots = actions.map((_, i) => {
    const angle = (-70 + i * (140 / (actions.length - 1))) * (Math.PI / 180);
    return { dx: dir * Math.cos(angle) * 96, dy: Math.sin(angle) * 96 };
  });

  return (
    <>
      <GestureDetector gesture={Gesture.Race(pan, Gesture.Exclusive(hold, tap))}>
        <Animated.View
          accessible
          accessibilityRole="button"
          accessibilityLabel="FitCraft AI assistant"
          accessibilityHint="Opens suggestions for this screen. Long press for quick actions."
          accessibilityActions={[{ name: 'activate' }, { name: 'longpress' }]}
          onAccessibilityAction={(e) => (e.nativeEvent.actionName === 'longpress' ? onHold() : onTap())}
          style={[styles.bubble, t.elevation.floating, bubble]}
        >
          <AssistantOrb size={SIZE} />
        </Animated.View>
      </GestureDetector>

      {flash ? (
        <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(220)} pointerEvents="none" style={[styles.flash, { top: restY - 40, backgroundColor: t.colors.inverse, [side]: 16 }]}>
          <Text variant="smallStrong" style={{ color: t.colors.onInverse }}>
            {flash}
          </Text>
        </Animated.View>
      ) : null}

      <Modal visible={fan} transparent animationType="none" onRequestClose={() => setFan(false)} statusBarTranslucent>
        <Pressable accessibilityRole="button" accessibilityLabel="Close quick actions" style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.scrim }]} onPress={() => setFan(false)} />
        <View pointerEvents="box-none" style={[styles.fanOrigin, { left: restX(side), top: restY }]}>
          <AssistantOrb size={SIZE} ring />
          {actions.map((a, i) => (
            <Animated.View key={a.key} entering={ZoomIn.springify().damping(15).delay(i * 35)} exiting={ZoomOut.duration(120)} style={[styles.fanItem, { transform: [{ translateX: fanSpots[i]!.dx }, { translateY: fanSpots[i]!.dy }] }]}>
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={a.label}
                haptic="light"
                onPress={() => {
                  setFan(false);
                  a.run();
                }}
                style={[styles.fanDisc, { backgroundColor: t.colors.sheet, borderColor: t.colors.border }]}
              >
                <Icon name={a.icon} size={22} color={t.colors.text} />
              </PressableScale>
              <Text variant="caption" numberOfLines={1} style={[styles.fanLabel, { color: '#FFFFFF' }, side === 'right' ? { right: 58 } : { left: 58 }]}>
                {a.label}
              </Text>
            </Animated.View>
          ))}
        </View>
      </Modal>

      <AssistantSheet visible={sheet} onClose={() => setSheet(false)} path={path} actions={actions} />
    </>
  );
}

function AssistantSheet({ visible, onClose, path, actions }: { visible: boolean; onClose: () => void; path: string; actions: QuickAction[] }) {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const me = useMeData();
  const ai = useAiStatus();
  const enabled = !!ai.data?.enabled;
  const first = me.displayName.split(' ')[0] ?? me.displayName;
  const ctx = contextFor(path);
  const ask = (prompt?: string) => {
    onClose();
    router.push(prompt ? { pathname: '/track/chat', params: { prompt } } : '/track/chat');
  };

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      {visible ? (
        <>
          <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(200)} style={StyleSheet.absoluteFill}>
            <Pressable accessibilityRole="button" accessibilityLabel="Close assistant" style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.scrim }]} onPress={onClose} />
          </Animated.View>
          <Animated.View
            entering={SlideInDown.springify().damping(22).stiffness(190)}
            exiting={SlideOutDown.duration(220)}
            style={[styles.sheet, { backgroundColor: t.colors.sheet, paddingBottom: insets.bottom + 16 }]}
          >
            <View style={[styles.handle, { backgroundColor: t.colors.borderStrong }]} />
            <View style={styles.header}>
              <AssistantOrb size={44} energy={enabled ? 0.3 : 0} />
              <View style={{ flex: 1 }}>
                <Text variant="heading">FitCraft AI</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  {/* While FitCraft AI is being reached, its sparkles twinkle. */}
                  {ai.isLoading ? <AnimatedIcon preset="thinking" active size={14} color={TONE.calm.ink} /> : null}
                  <Text variant="caption" tone="subtle">
                    {ai.isLoading ? 'Checking…' : enabled ? 'Online' : 'Not switched on yet'}
                  </Text>
                </View>
              </View>
              <PressableScale accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={8} style={[styles.close, { backgroundColor: t.colors.surface, borderColor: t.colors.border }]}>
                <Icon name="close" size={18} />
              </PressableScale>
            </View>

            <Text variant="title" style={{ fontSize: 26, lineHeight: 31 }}>
              Hi {first}, how can I help?
            </Text>
            {!enabled && !ai.isLoading ? (
              <Text variant="small" tone="muted">
                The assistant is built but not switched on yet. Quick actions below work now; questions will open the chat, which says when it is ready.
              </Text>
            ) : null}

            <View style={{ gap: 8 }}>
              <Text accessibilityRole="header" style={[styles.heading, { fontFamily: t.font.family.label }]}>
                {ctx.title}
              </Text>
              {ctx.prompts.map((p) => (
                <PressableScale key={p} accessibilityRole="button" accessibilityLabel={`Ask: ${p}`} haptic="selection" scaleTo={0.98} onPress={() => ask(p)} style={[styles.prompt, { backgroundColor: t.colors.surface, borderColor: t.colors.border }]}>
                  <Icon name="sparkle" size={16} color={t.colors.textMuted} />
                  <Text variant="small" style={{ flex: 1 }}>
                    {p}
                  </Text>
                  <Icon name="arrowRight" size={16} color={t.colors.textSubtle} />
                </PressableScale>
              ))}
            </View>

            <View style={{ gap: 8 }}>
              <Text accessibilityRole="header" style={[styles.heading, { fontFamily: t.font.family.label }]}>
                Quick actions
              </Text>
              <View style={styles.grid}>
                {actions.slice(0, 3).map((a) => (
                  <PressableScale
                    key={a.key}
                    accessibilityRole="button"
                    accessibilityLabel={a.label}
                    haptic="light"
                    onPress={() => {
                      if (a.key !== 'water') onClose();
                      a.run();
                    }}
                    style={[styles.action, { backgroundColor: t.colors.surface, borderColor: t.colors.border }]}
                  >
                    <View style={[styles.actionIcon, { backgroundColor: t.colors.surfaceRaised }]}>
                      <Icon name={a.icon} size={20} color={t.colors.text} />
                    </View>
                    <Text variant="smallStrong" numberOfLines={2}>
                      {a.label}
                    </Text>
                  </PressableScale>
                ))}
              </View>
            </View>

            <PressableScale accessibilityRole="button" accessibilityLabel="Ask anything" haptic="light" onPress={() => ask()} style={[styles.askBar, { backgroundColor: t.colors.surface, borderColor: t.colors.border }]}>
              <Text variant="body" tone="subtle" style={{ flex: 1 }}>
                Ask anything…
              </Text>
              <View style={[styles.send, { backgroundColor: t.colors.primary }]}>
                <Icon name="arrowRight" size={18} color={t.colors.onPrimary} strokeWidth={2.4} />
              </View>
            </PressableScale>
          </Animated.View>
        </>
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  bubble: { position: 'absolute', left: 0, top: 0, zIndex: 50, width: SIZE, height: SIZE, borderRadius: SIZE / 2 },
  flash: { position: 'absolute', zIndex: 51, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999 },
  fanOrigin: { position: 'absolute', width: SIZE, height: SIZE },
  fanItem: { position: 'absolute', left: 3, top: 3, width: 50, height: 50, justifyContent: 'center' },
  fanDisc: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  fanLabel: { position: 'absolute', fontWeight: '600', width: 140, textAlign: 'right' },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: 32, borderTopRightRadius: 32, paddingHorizontal: 20, paddingTop: 10, gap: 18 },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heading: { fontSize: 13, lineHeight: 17, color: '#A3AEBD' },
  close: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  prompt: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth },
  grid: { flexDirection: 'row', gap: 10 },
  action: { flex: 1, minHeight: 104, padding: 14, gap: 10, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth },
  actionIcon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  askBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 18, paddingRight: 6, height: 56, borderRadius: 28, borderWidth: StyleSheet.hairlineWidth },
  send: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
