import type { ClubKind } from '@fitcraft/shared';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { INK, ink } from '@/components/challenges/Parts';
import { Choice, Field } from '@/components/clubs/Field';
import { clubStyles } from '@/components/clubs/Parts';
import { KIND_LOOK, dayMonth } from '@/components/clubs/look';
import { FrostPage, FrostTitle } from '@/components/frost/FrostPage';
import { NeuButton } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { SoftRaised, SoftWell } from '@/components/frost/Soft';
import { Icon } from '@/components/Icon';
import { Enter, Text } from '@/components/ui';
import { useCreateClub } from '@/features/clubs/queries';
import { useToday } from '@/features/me/queries';
import { errorMessage } from '@/lib/api';

const TRACKS = ['Daily steps', 'Active minutes', 'How you feel', 'Sleep', 'Weight (private)'];

/** The next four Mondays, as local dates. */
function nextMondays(today: string) {
  const d = new Date(`${today}T12:00:00Z`);
  const add = ((8 - d.getUTCDay()) % 7) || 7;
  return [0, 7, 14, 21].map((k) => {
    const x = new Date(d);
    x.setUTCDate(d.getUTCDate() + add + k);
    return x.toISOString().slice(0, 10);
  });
}

/**
 * Create a club. Only FitCraft and verified experts can: community clubs are
 * free, expert-led clubs are premium, and 40-day clubs pair a free discussion
 * with a premium cohort that starts on a fixed date.
 */
export default function NewClub() {
  const router = useRouter();
  const { today } = useToday();
  const create = useCreateClub();
  const mondays = nextMondays(today);
  const [kind, setKind] = useState<ClubKind>('community');
  const [name, setName] = useState('');
  const [goal, setGoal] = useState('');
  const [description, setDescription] = useState('');
  const [forWho, setForWho] = useState('');
  const [includes, setIncludes] = useState('');
  const [city, setCity] = useState('');
  const [tracks, setTracks] = useState<string[]>(['Daily steps', 'Active minutes', 'How you feel']);
  const [start, setStart] = useState(mondays[1]!);
  const lines = includes.split('\n').map((l) => l.trim()).filter((l) => l.length >= 3).slice(0, 4);
  const ready = name.trim().length >= 3 && goal.trim().length >= 6 && description.trim().length >= 20 && forWho.trim().length >= 10 && lines.length >= 1;

  const submit = () =>
    create.mutate(
      {
        kind,
        name: name.trim(),
        goal: goal.trim(),
        description: description.trim(),
        forWho: forWho.trim(),
        includes: lines,
        city: city.trim() || undefined,
        tracks: kind === 'transformation' ? tracks : undefined,
        cohortStartsOn: kind === 'community' ? undefined : start,
      },
      {
        onSuccess: (c) => router.replace({ pathname: '/clubs/[slug]', params: { slug: c.slug } }),
        onError: (e) => Alert.alert('Couldn’t create the club', errorMessage(e)),
      },
    );

  return (
    <FrostPage
      scene="clubs"
      backIcon="close"
      title="New club"
      titleIcon="users"
      fallback="/clubs"
      keyboard
      footer={<NeuButton label={create.isPending ? 'Creating…' : 'Create club'} icon="check" wellIcon height={56} disabled={!ready || create.isPending} onPress={submit} />}
      footerSpace={72}
      contentStyle={{ gap: 32 }}
    >
      <Enter>
        <FrostTitle title="Create a club" body="Only FitCraft and verified experts create clubs. Members can start Circles inside them." />
      </Enter>

      <Enter index={1} style={{ gap: 14 }}>
        <SectionLabel title="Club type" style={{ marginHorizontal: 2 }} />
        <View style={{ flexDirection: 'row', gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel="Club type">
          {(['community', 'expert', 'transformation'] as const).map((k) => {
            const on = k === kind;
            const inner = (
              <>
                <Icon name={KIND_LOOK[k].icon} size={20} color={on ? ink(KIND_LOOK[k].tone) : INK.subtle} />
                <Text style={{ fontFamily: on ? font.family.semibold : font.family.regular, fontSize: 14.5, lineHeight: 19, color: on ? INK.hi : INK.muted }}>{KIND_LOOK[k].label}</Text>
                <Text style={[clubStyles.small, on ? { color: INK.body } : null]}>{k === 'community' ? 'Free' : k === 'expert' ? 'Premium' : 'Free + cohort'}</Text>
              </>
            );
            return (
              <Pressable key={k} accessibilityRole="radio" accessibilityLabel={`${KIND_LOOK[k].label}, ${k === 'community' ? 'free' : k === 'expert' ? 'Premium' : 'free with a Premium cohort'}`} accessibilityState={{ checked: on }} onPress={() => setKind(k)} style={{ flex: 1 }}>
                {on ? (
                  <SoftRaised radius={20} style={styles.kind}>
                    {inner}
                  </SoftRaised>
                ) : (
                  <SoftWell radius={20} style={styles.kind}>
                    {inner}
                  </SoftWell>
                )}
              </Pressable>
            );
          })}
        </View>
      </Enter>

      <Enter index={2} style={{ gap: 20 }}>
        <SectionLabel title="About the club" style={{ marginHorizontal: 2 }} />
        <Field label="Name" value={name} onChange={setName} placeholder="Bengaluru Morning Walkers" max={60} />
        <Field label="Goal, in one line" value={goal} onChange={setGoal} placeholder="Walk before work, together" max={90} />
        <Field label="About the club" value={description} onChange={setDescription} placeholder="What members do together, and how often" multiline max={600} />
        <Field label="Who it’s for" value={forWho} onChange={setForWho} placeholder="Anyone who wants an easy, regular walk" multiline max={200} />
        <Field label="What’s included" value={includes} onChange={setIncludes} placeholder={'One per line, up to four\nWeekly group walks\nDaily check-ins'} multiline max={330} hint={lines.length ? `${lines.length} of 4` : undefined} />
        <Field label="City (optional)" value={city} onChange={setCity} placeholder="Bengaluru" max={40} />
      </Enter>

      {kind !== 'community' ? (
        <Enter index={3} style={{ gap: 20 }}>
          <SectionLabel title="The program" style={{ marginHorizontal: 2 }} />
          <Choice label="First cohort starts" options={mondays.map((m) => ({ key: m, label: `Mon ${dayMonth(m)}` }))} value={start} onChange={setStart} />
          {kind === 'transformation' ? (
            <View style={{ gap: 10 }}>
              <Text style={clubStyles.field}>What members track</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {TRACKS.map((t) => {
                  const on = tracks.includes(t);
                  const label = <Text style={{ fontFamily: on ? font.family.semibold : font.family.regular, fontSize: 14.5, lineHeight: 19, color: on ? INK.hi : INK.muted }}>{t}</Text>;
                  return (
                    <Pressable key={t} accessibilityRole="checkbox" accessibilityLabel={t} accessibilityState={{ checked: on }} onPress={() => setTracks(on ? tracks.filter((x) => x !== t) : [...tracks, t])}>
                      {on ? (
                        <SoftRaised radius={22} style={styles.chip}>
                          {label}
                        </SoftRaised>
                      ) : (
                        <SoftWell radius={22} style={styles.chip}>
                          {label}
                        </SoftWell>
                      )}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}
          <Text style={clubStyles.note}>The program runs 40 days with checkpoints on Day 0, 10, 20 and 40. You review each member’s checkpoints with a note.</Text>
        </Enter>
      ) : null}
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  kind: { height: 96, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 4 },
  chip: { height: 44, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
});
