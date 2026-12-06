import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { INK, IconWell, PageSkeleton } from '@/components/challenges/Parts';
import { Bullet, Group, OrganiserLine, clubStyles } from '@/components/clubs/Parts';
import { PremiumSheet } from '@/components/clubs/PremiumSheet';
import { EnrolSheet } from '@/components/clubs/Sheets';
import { CHECKPOINT_LOOK, KIND_LOOK, cohortLine, dayMonth } from '@/components/clubs/look';
import { CARD_HAIRLINE, CardHeader, StatBlock } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { ACCENT, GlassCard, NeuButton } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { SoftRaised, SoftWell } from '@/components/frost/Soft';
import { Enter, ErrorState, Text } from '@/components/ui';
import { useProgramDetail } from '@/features/clubs/queries';
import { useMe } from '@/features/me/queries';

/**
 * "View 40-day program" (slide 2): the schedule and the premium enrolment
 * details. Cohorts first (when it starts and how many seats are left), then
 * how the 40 days run, the four checkpoints, what you track, and what Premium
 * includes. One button at the bottom.
 */
export default function ProgramScreen() {
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const q = useProgramDetail(slug);
  const premium = !!useMe().data?.premium.active;
  const [picked, setPicked] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'premium' | 'enrol' | null>(null);
  const p = q.data;

  if (!p) {
    return (
      <FrostPage scene="clubs" title="Program" titleIcon="target" fallback="/clubs">
        {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Couldn't open the program" /> : <PageSkeleton hero={220} />}
      </FrostPage>
    );
  }

  const tone = KIND_LOOK[p.club.kind].tone;
  const open = p.cohorts.filter((c) => c.state !== 'closed');
  const cohort = open.find((c) => c.id === picked) ?? open[0] ?? null;

  const footer = p.myEnrolmentId ? (
    <NeuButton label="Open my program" icon="target" wellIcon height={56} onPress={() => router.push({ pathname: '/enrolment/[id]', params: { id: p.myEnrolmentId! } })} />
  ) : (
    <NeuButton
      label={cohort ? `Enrol in the ${cohort.label}` : 'Enrolment opens soon'}
      icon="award"
      wellIcon
      height={56}
      disabled={!cohort && p.cohorts.length > 0}
      onPress={() => setSheet(premium ? 'enrol' : 'premium')}
    />
  );

  return (
    <FrostPage scene="clubs" title={`${p.program.durationDays}-day program`} titleIcon="target" fallback="/clubs" footer={footer} footerSpace={72} contentStyle={{ gap: 32 }} onRefresh={() => q.refetch()}>
      <Enter>
        <GlassCard radius={32} tone="move" level="hero" style={{ padding: 22, gap: 16 }}>
          <CardHeader size="lg" header icon="target" tone="move" title={p.program.title} titleLines={2} meta={`${p.club.sample ? 'Sample · ' : ''}${p.club.name}`} />
          <Text style={[clubStyles.body, { color: INK.body }]}>{p.program.description}</Text>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <StatBlock style={{ flex: 1 }} size={30} value={String(p.program.durationDays)} unit="days" label="In all" icon="calendar" tone="move" />
            <StatBlock style={{ flex: 1 }} size={30} value={String(p.checkpoints.length)} label="Checkpoints" icon="flag" tone="move" />
            {p.tracks.length ? <StatBlock style={{ flex: 1 }} size={30} value={String(p.tracks.length)} label="You track" icon="list" /> : null}
          </View>
          {p.expert ? (
            <View style={{ paddingTop: 16, borderTopWidth: 1, borderTopColor: CARD_HAIRLINE }}>
              <OrganiserLine organiser={p.expert} />
            </View>
          ) : null}
        </GlassCard>
      </Enter>

      {p.cohorts.length ? (
        <Enter index={1}>
          <Group title="Cohorts">
            {p.cohorts.map((c, i) => {
              const on = cohort?.id === c.id;
              const closed = c.state === 'closed';
              return (
                <Pressable
                  key={c.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on, disabled: closed }}
                  accessibilityLabel={`${c.label}. ${cohortLine(c)}. ${c.seatsLeft != null ? `${c.seatsLeft} seats left` : `${c.enrolled} enrolled`}`}
                  disabled={closed || !!p.myEnrolmentId}
                  onPress={() => setPicked(c.id)}
                  style={[clubStyles.row, i ? clubStyles.rule : null, { opacity: closed ? 0.5 : 1 }]}
                >
                  {on && !p.myEnrolmentId ? (
                    <SoftRaised radius={12} style={styles.radio}>
                      <View style={[styles.radioDot, { backgroundColor: ACCENT.ink }]} />
                    </SoftRaised>
                  ) : (
                    <SoftWell radius={12} style={styles.radio} />
                  )}
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={clubStyles.title}>{c.label}</Text>
                    <Text style={[clubStyles.body, { fontSize: 14, lineHeight: 19 }]}>
                      {cohortLine(c)}
                      {c.state !== 'closed' && c.startsInDays <= 0 ? ` · enrol by ${dayMonth(c.enrolBy)}` : ''}
                    </Text>
                  </View>
                  <Text style={[clubStyles.meta, { fontVariant: ['tabular-nums'] }]}>{closed ? 'Closed' : c.seatsLeft != null ? `${c.seatsLeft} seats` : `${c.enrolled} in`}</Text>
                </Pressable>
              );
            })}
          </Group>
        </Enter>
      ) : null}

      <Enter index={2}>
        <Group title="How the days run">
          {p.phases.map((ph, i) => (
            <View key={ph.from} style={[clubStyles.row, { alignItems: 'flex-start' }, i ? clubStyles.rule : null]}>
              <SoftWell radius={14} style={styles.days}>
                <Text style={{ fontFamily: font.family.meta, fontSize: 13, lineHeight: 17, color: INK.body, fontVariant: ['tabular-nums'] }}>
                  {ph.from}–{ph.to}
                </Text>
              </SoftWell>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={clubStyles.title}>{ph.title}</Text>
                <Text style={[clubStyles.body, { fontSize: 14, lineHeight: 20 }]}>{ph.body}</Text>
              </View>
            </View>
          ))}
        </Group>
      </Enter>

      <Enter index={3}>
        <Group title="Checkpoints">
          {p.checkpoints.map((c, i) => (
            <View key={c.day} style={[clubStyles.row, i ? clubStyles.rule : null]}>
              <IconWell icon={CHECKPOINT_LOOK[c.day].icon} tone={tone} size={46} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={clubStyles.title}>
                  Day {c.day} · {c.title}
                </Text>
                <Text style={[clubStyles.body, { fontSize: 14, lineHeight: 20 }]}>{c.body}</Text>
              </View>
            </View>
          ))}
        </Group>
      </Enter>

      {p.tracks.length ? (
        <Enter index={4} style={{ gap: 14 }}>
          <SectionLabel title="What you track" style={{ marginHorizontal: 2 }} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {p.tracks.map((t) => (
              <SoftWell key={t} radius={18} style={styles.track}>
                <Text style={{ fontFamily: font.family.medium, fontSize: 14, lineHeight: 19, color: INK.body }}>{t}</Text>
              </SoftWell>
            ))}
          </View>
        </Enter>
      ) : null}

      <Enter index={5} style={{ gap: 14 }}>
        <SectionLabel title="Included with Premium" style={{ marginHorizontal: 2 }} />
        <View style={{ gap: 12, marginHorizontal: 2 }}>
          {p.premium.included.map((t) => (
            <Bullet key={t} icon="diamond" text={t} />
          ))}
        </View>
        <Text style={clubStyles.note}>{p.premium.note}</Text>
      </Enter>

      <PremiumSheet visible={sheet === 'premium'} onClose={() => setSheet(null)} reason={`Enrol in the ${cohort?.label ?? 'program'}${p.expert ? ` with ${p.expert.user.displayName}` : ''}.`} onActive={() => setSheet('enrol')} />
      <EnrolSheet visible={sheet === 'enrol'} onClose={() => setSheet(null)} slug={p.club.slug} clubName={p.club.name} cohort={cohort} expertName={p.expert?.user.displayName ?? null} />
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  radio: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  days: { minWidth: 58, height: 28, paddingHorizontal: 9, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  track: { height: 36, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
});
