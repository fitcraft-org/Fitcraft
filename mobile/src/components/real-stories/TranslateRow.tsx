import { Pressable, View } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { ACCENT, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { AnimatedIcon } from '@/components/motion';
import { Text } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { useTheme } from '@/theme';

export type TranslateState = { kind: 'offer' } | { kind: 'loading' } | { kind: 'shown'; note: string } | { kind: 'error'; error: unknown };

/** A quiet link in the action colour, at least 44 pt tall. */
function Link({ label, a11y, onPress }: { label: string; a11y?: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={a11y ?? label} onPress={onPress} hitSlop={{ top: 6, bottom: 6 }} style={{ minHeight: 44, justifyContent: 'center' }}>
      <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.semibold, color: ACCENT.ink }}>{label}</Text>
    </Pressable>
  );
}

/**
 * Under a story's summary: "Read in Spanish", then "Translating…", then
 * "Translated from English with AI · Show original". AI is lavender; the
 * links are the action colour. Errors say so plainly and keep the original.
 */
export function TranslateRow({ state, language, onTranslate, onOriginal, onDismiss }: { state: TranslateState; language: string; onTranslate: () => void; onOriginal: () => void; onDismiss: () => void }) {
  const t = useTheme();

  if (state.kind === 'offer') {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Read in ${language}`}
        accessibilityHint="Translates this story with AI"
        onPress={onTranslate}
        style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start' }}
      >
        <Icon name="globe" size={17} color={ACCENT.ink} />
        <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.semibold, color: ACCENT.ink }}>Read in {language}</Text>
      </Pressable>
    );
  }

  if (state.kind === 'loading') {
    return (
      <View accessible accessibilityRole="progressbar" accessibilityLabel={`Translating into ${language}`} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        {/* The AI is translating: its sparkles twinkle in turn (still with Reduce Motion). */}
        <AnimatedIcon preset="thinking" active size={20} color={TONE.calm.ink} />
        <Text style={{ fontSize: 15, lineHeight: 20, color: INK.muted }}>Translating into {language}…</Text>
      </View>
    );
  }

  if (state.kind === 'shown') {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 8 }}>
        <View accessible accessibilityLabel={state.note} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 }}>
          <Icon name="sparkle" size={15} color={TONE.calm.ink} />
          <Text style={{ flexShrink: 1, fontSize: 14, lineHeight: 19, color: INK.muted }}>{state.note} ·</Text>
        </View>
        <Link label="Show original" onPress={onOriginal} />
      </View>
    );
  }

  const off = state.error instanceof ApiError && (state.error.status === 503 || state.error.code === 'ai_unavailable');
  const offline = state.error instanceof ApiError && state.error.isNetwork;
  const words = off ? "Translation isn't available right now." : offline ? 'Translation needs a connection.' : "Couldn't translate this story.";
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 10 }}>
      <View accessible accessibilityLiveRegion="polite" accessibilityLabel={words} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 }}>
        <Icon name="info" size={15} color={INK.muted} />
        <Text style={{ flexShrink: 1, fontSize: 14, lineHeight: 19, color: INK.muted }}>{words}</Text>
      </View>
      {off ? <Link label="OK" a11y="Hide this message" onPress={onDismiss} /> : <Link label="Try again" a11y={`Try translating into ${language} again`} onPress={onTranslate} />}
    </View>
  );
}
