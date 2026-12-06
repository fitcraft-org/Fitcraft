import { CLASS_LANGUAGES, CRAFT_EQUIPMENT, EQUIPMENT_LABEL, LANGUAGE_NAME, PLACE_LABEL, PRACTICE_MINUTES, PRACTICE_PLACES, type ClassLanguage, type Craft, type PracticePlace } from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';

import { ACCENT, NeuButton } from '@/components/frost/Matte';
import { FrostSheet } from '@/components/share/Sheets';
import { Text } from '@/components/ui';
import { usePracticeMatch, type MatchChoice } from '@/features/crafts/queries';
import { useTheme } from '@/theme';

import { Cover, Facts, INK } from './Parts';

/** One row of choices: neutral chips, the chosen one raised and white. */
function Chips<T extends string | number>({ label, options, value, onChange, multi }: { label: string; options: { key: T; label: string }[]; value: T[]; onChange: (v: T[]) => void; multi?: boolean }) {
  const t = useTheme();
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.semibold, color: INK.title }}>{label}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 8 }}>
        {options.map((o) => {
          const on = value.includes(o.key);
          return (
            <Pressable
              key={String(o.key)}
              accessibilityRole={multi ? 'checkbox' : 'radio'}
              accessibilityState={multi ? { checked: on } : { selected: on }}
              accessibilityLabel={o.label}
              onPress={() => {
                void Haptics.selectionAsync().catch(() => undefined);
                if (!multi) return onChange([o.key]);
                onChange(on ? value.filter((v) => v !== o.key) : [...value, o.key]);
              }}
              hitSlop={{ top: 4, bottom: 4 }}
              style={{
                height: 40,
                paddingHorizontal: 16,
                borderRadius: 20,
                justifyContent: 'center',
                borderWidth: 1,
                borderColor: on ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.14)',
                backgroundColor: on ? INK.title : 'rgba(255,255,255,0.04)',
              }}
            >
              <Text style={{ fontSize: 14, lineHeight: 18, fontFamily: on ? t.font.family.semibold : t.font.family.regular, color: on ? '#06121F' : INK.body }}>{o.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const LANG_CHOICES: ClassLanguage[] = ['en', 'hi', 'kn', 'ta', 'te', 'ml', 'mr', 'bn'];

/** "Time · place · equipment" for the card on the tab. */
export function choiceSummary(c: MatchChoice) {
  const eq = c.equipment.filter((e) => e !== 'none');
  return [`${c.minutes} min`, PLACE_LABEL[c.place], eq.length ? eq.map((e) => EQUIPMENT_LABEL[e as keyof typeof EQUIPMENT_LABEL]).join(', ') : 'No equipment', c.language ? LANGUAGE_NAME[c.language as ClassLanguage] : null].filter(Boolean).join(' · ');
}

/**
 * Adjust today's practice: time, place, equipment and language in, one
 * teacher-made session out. A shorter practice keeps the course position.
 */
export function AdjustSheet({ craft, visible, onClose, choice, onChoice }: { craft: Craft; visible: boolean; onClose: () => void; choice: MatchChoice; onChoice: (c: MatchChoice) => void }) {
  const t = useTheme();
  const router = useRouter();
  const [asked, setAsked] = useState<MatchChoice | null>(null);
  const match = usePracticeMatch(craft, asked);
  const m = match.data;

  const set = (patch: Partial<MatchChoice>) => {
    onChoice({ ...choice, ...patch });
    setAsked(null);
  };

  return (
    <FrostSheet
      visible={visible}
      onClose={onClose}
      title="Adjust today's practice"
      footer={
        m ? (
          <NeuButton
            label={m.locked ? 'Premium practice' : 'Start this practice'}
            icon="play"
            wellIcon
            height={54}
            disabled={m.locked}
            onPress={() => {
              onClose();
              router.push({ pathname: '/lessons/[id]', params: { id: m.lessonId, adjusted: '1' } });
            }}
          />
        ) : (
          <NeuButton
            label={match.isFetching ? 'Finding…' : 'Find a practice'}
            icon="sparkle"
            wellIcon
            height={54}
            disabled={match.isFetching}
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
              setAsked({ ...choice });
            }}
          />
        )
      }
    >
      <View style={{ gap: 22 }}>
        <Text style={{ fontSize: 15, lineHeight: 22, fontFamily: t.font.family.regular, color: INK.muted }}>
          FitCraft Intelligence picks a teacher-made session that fits today. It doesn&apos;t move your course: your place in it stays the same.
        </Text>
        <Chips label="Time" options={PRACTICE_MINUTES.map((n) => ({ key: n as number, label: `${n} min` }))} value={[choice.minutes]} onChange={([v]) => set({ minutes: v ?? choice.minutes })} />
        <Chips label="Place" options={PRACTICE_PLACES.filter((p) => craft === 'gym' || p !== 'gym').map((p) => ({ key: p, label: PLACE_LABEL[p] }))} value={[choice.place]} onChange={([v]) => set({ place: (v ?? choice.place) as PracticePlace })} />
        <Chips
          label="Equipment"
          multi
          options={CRAFT_EQUIPMENT[craft].map((e) => ({ key: e as string, label: EQUIPMENT_LABEL[e] }))}
          value={choice.equipment.length ? choice.equipment : ['none']}
          onChange={(v) => {
            const last = v[v.length - 1];
            set({ equipment: last === 'none' ? ['none'] : v.filter((e) => e !== 'none') });
          }}
        />
        <Chips label="Language" options={[{ key: '' as string, label: 'Any' }, ...LANG_CHOICES.filter((l) => CLASS_LANGUAGES.includes(l)).map((l) => ({ key: l as string, label: LANGUAGE_NAME[l] }))]} value={[choice.language ?? '']} onChange={([v]) => set({ language: v || undefined })} />

        {match.isFetching ? <ActivityIndicator accessibilityLabel="Finding a practice" color={ACCENT.ink} style={{ marginTop: 6 }} /> : null}
        {asked && !match.isFetching && match.isError ? (
          <Text accessibilityLiveRegion="polite" style={{ fontSize: 15, lineHeight: 21, color: INK.body }}>
            Couldn&apos;t look for a practice just now. Check your connection and tap Find a practice again.
          </Text>
        ) : null}
        {asked && !match.isFetching && !match.isError && m === null ? (
          <Text accessibilityLiveRegion="polite" style={{ fontSize: 15, lineHeight: 21, color: INK.muted }}>Nothing fits all of that yet. Try a little more time or fewer limits.</Text>
        ) : null}
        {m ? (
          <View style={{ gap: 10 }}>
            <Cover uri={m.posterUrl} height={150} radius={20}>
              <View style={{ position: 'absolute', left: 14, right: 14, bottom: 12, gap: 3 }}>
                <Text numberOfLines={1} style={{ fontSize: 17, lineHeight: 22, fontFamily: t.font.family.semibold, color: INK.title }}>
                  {m.title}
                </Text>
                <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.meta, color: INK.body }}>
                  {m.courseTitle} · with {m.teacher.user.displayName}
                </Text>
              </View>
            </Cover>
            <Facts items={m.why} lines={2} style={{ marginHorizontal: 4 }} />
          </View>
        ) : null}
      </View>
    </FrostSheet>
  );
}
