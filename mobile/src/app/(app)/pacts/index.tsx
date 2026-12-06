import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { INK, Section } from '@/components/activity/Parts';
import { Choice, Field } from '@/components/clubs/Field';
import { FrostPage } from '@/components/frost/FrostPage';
import { NeuButton } from '@/components/frost/Matte';
import { PactCard } from '@/components/PactCard';
import { Enter, ErrorState, InlineMessage, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useVaultType } from '@/components/vault/VaultUi';
import { useCreatePact, useJoinPact, usePacts } from '@/features/pacts/queries';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

const DAY_OPTIONS = [2, 3, 4, 5, 6].map((n) => ({ key: String(n), label: `${n} days` }));
const MINUTE_OPTIONS = [15, 20, 30, 45].map((n) => ({ key: String(n), label: `${n}+ min` }));

/** Pacts: small groups that keep one weekly streak together. */
export default function Pacts() {
  const t = useTheme();
  const type = useVaultType();
  const router = useRouter();
  const pacts = usePacts();
  const create = useCreatePact();
  const join = useJoinPact();
  const [name, setName] = useState('');
  const [days, setDays] = useState('3');
  const [minutes, setMinutes] = useState('20');
  const [code, setCode] = useState('');
  const canJoin = code.length === 6 && !join.isPending;

  const mine = pacts.data ?? [];

  return (
    <FrostPage scene="challenges" title="Pacts" titleIcon="handshake" fallback="/challenges" keyboard contentStyle={{ gap: 34 }} onRefresh={() => pacts.refetch()}>
      {pacts.isLoading ? (
        <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading your pacts">
          <Skeleton height={190} radius={32} />
        </SkeletonOut>
      ) : pacts.isError ? (
        <ErrorState error={pacts.error} onRetry={() => void pacts.refetch()} title="Couldn't load your pacts" />
      ) : mine.length ? (
        // Your pact comes first: it is why you opened this screen.
        <Section title={mine.length === 1 ? 'Your pact' : 'Your pacts'}>
          {mine.map((p, i) => (
            <Enter key={p.id} index={i}>
              <PactCard p={p} hero={i === 0} />
            </Enter>
          ))}
        </Section>
      ) : (
        <Enter>
          <View style={{ gap: 8, paddingHorizontal: 2 }}>
            <Text accessibilityRole="header" style={{ fontFamily: t.font.family.semibold, fontSize: 28, lineHeight: 34, letterSpacing: -0.5, color: INK.title }}>
              Show up for each other, every week
            </Text>
            <Text style={[type.body, { fontSize: 16, lineHeight: 24 }]}>Two to five friends agree a weekly goal and keep one streak. It only grows when everyone makes it.</Text>
          </View>
        </Enter>
      )}

      <Enter index={2}>
        <Section title={mine.length ? 'Start another pact' : 'Start a pact'}>
          <View style={{ gap: 20 }}>
            <Field label="Name" value={name} onChange={setName} placeholder="e.g. Morning crew" max={60} />
            <Choice label="Each of us is active" options={DAY_OPTIONS} value={days} onChange={setDays} />
            <Choice label="A day counts after" options={MINUTE_OPTIONS} value={minutes} onChange={setMinutes} />
            <Text style={type.meta}>Any sport counts. Weeks run Monday to Sunday. Activities flagged by the movement checks don&apos;t count.</Text>
            {create.isError ? <InlineMessage text={errorMessage(create.error)} /> : null}
            <NeuButton
              label={create.isPending ? 'Creating…' : 'Create and get an invite code'}
              icon="handshake"
              wellIcon
              height={56}
              disabled={name.trim().length < 2 || create.isPending}
              onPress={() => create.mutate({ name: name.trim(), daysPerWeek: Number(days), minMinutes: Number(minutes) }, { onSuccess: (p) => router.push(`/pacts/${p.id}`) })}
            />
          </View>
        </Section>
      </Enter>

      <Enter index={3}>
        <Section title="Join with a code">
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end' }}>
            <View style={{ flex: 1 }}>
              <Field label="Invite code" value={code} onChange={(v) => setCode(v.replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 6))} placeholder="ABC234" max={6} />
            </View>
            <NeuButton round={50} icon="arrowRight" accessibilityLabel={join.isPending ? 'Joining pact' : 'Join pact'} disabled={!canJoin} onPress={() => join.mutate(code, { onSuccess: (p) => router.push(`/pacts/${p.id}`) })} />
          </View>
          {join.isError ? <InlineMessage text={errorMessage(join.error)} /> : <Text style={type.meta}>Ask a friend for the 6-character code from their pact.</Text>}
        </Section>
      </Enter>
    </FrostPage>
  );
}
