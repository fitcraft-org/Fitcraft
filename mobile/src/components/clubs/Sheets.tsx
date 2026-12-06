import type { CohortSummary } from '@fitcraft/shared';
import { CIRCLE_CAPACITY } from '@fitcraft/shared';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { INK } from '@/components/challenges/Parts';
import { NeuButton } from '@/components/frost/Matte';
import { SoftWell } from '@/components/frost/Soft';
import { Icon } from '@/components/Icon';
import { FrostSheet } from '@/components/share/Sheets';
import { Text } from '@/components/ui';
import { useCreateCircle, useEnrolClub } from '@/features/clubs/queries';
import { errorMessage } from '@/lib/api';

import { Choice, Field } from './Field';
import { cohortLine } from './look';
import { Bullet, clubStyles } from './Parts';

/**
 * Enrol in a premium program: which cohort, what the expert will see, and one
 * confirm. Lands on the program, where Day 0 is the first step.
 */
export function EnrolSheet({ visible, onClose, slug, clubName, cohort, expertName }: { visible: boolean; onClose: () => void; slug: string; clubName: string; cohort: CohortSummary | null; expertName: string | null }) {
  const router = useRouter();
  const enrol = useEnrolClub(slug);
  return (
    <FrostSheet
      visible={visible}
      onClose={onClose}
      title="Enrol"
      footer={
        <NeuButton
          label={enrol.isPending ? 'Enrolling…' : cohort ? `Enrol in the ${cohort.label}` : 'Enrol'}
          icon="check"
          wellIcon
          height={54}
          disabled={enrol.isPending}
          onPress={() =>
            enrol.mutate(cohort?.id, {
              onSuccess: (e) => {
                onClose();
                router.push({ pathname: '/enrolment/[id]', params: { id: e.enrolmentId } });
              },
              onError: (e) => Alert.alert('Couldn’t enrol', errorMessage(e)),
            })
          }
        />
      }
    >
      <View style={{ gap: 16, paddingBottom: 6 }}>
        <View style={{ gap: 4 }}>
          <Text style={{ fontFamily: font.family.semibold, fontSize: 20, lineHeight: 26, color: INK.hi }}>{clubName}</Text>
          <Text style={clubStyles.body}>{cohort ? `${cohort.label} · ${cohortLine(cohort)}` : 'Start today and follow the program at your pace.'}</Text>
        </View>
        <View style={{ gap: 10 }}>
          <Bullet icon="flag" text="Day 0: set a baseline. You can do it before the cohort starts." />
          <Bullet icon="calendar" text="Each day: short tasks and a one-tap check-in." />
          <Bullet icon="award" text={`${expertName ?? 'Your expert'} reviews Day 10, 20 and 40 with a note.`} />
        </View>
        <SoftWell radius={18} style={{ flexDirection: 'row', gap: 10, padding: 14 }}>
          <Icon name="shield" size={16} color={INK.muted} />
          <Text style={[clubStyles.small, { flex: 1, color: INK.muted }]}>Your expert sees your check-ins and checkpoint answers. Weight stays private unless you choose to share it.</Text>
        </SoftWell>
      </View>
    </FrostSheet>
  );
}

const SIZES = [10, 12, 15, CIRCLE_CAPACITY.max].map((n) => ({ key: n, label: String(n) }));

/** Create a Circle (slide 1): a name, its purpose and its size. You become its organiser. */
export function CreateCircleSheet({ visible, onClose, slug }: { visible: boolean; onClose: () => void; slug: string }) {
  const router = useRouter();
  const create = useCreateCircle(slug);
  const [name, setName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [capacity, setCapacity] = useState(12);
  const ready = name.trim().length >= 3 && purpose.trim().length >= 10;
  return (
    <FrostSheet
      visible={visible}
      onClose={onClose}
      title="New Circle"
      footer={
        <NeuButton
          label={create.isPending ? 'Creating…' : 'Create Circle'}
          icon="handshake"
          wellIcon
          height={54}
          disabled={!ready || create.isPending}
          onPress={() =>
            create.mutate(
              { name: name.trim(), purpose: purpose.trim(), capacity },
              {
                onSuccess: (c) => {
                  onClose();
                  setName('');
                  setPurpose('');
                  router.push({ pathname: '/clubs/circle/[id]', params: { id: c.id } });
                },
                onError: (e) => Alert.alert('Couldn’t create the Circle', errorMessage(e)),
              },
            )
          }
        />
      }
    >
      <View style={{ gap: 16, paddingBottom: 6 }}>
        <Text style={clubStyles.body}>A small, invite-only group inside this club. People ask to join; you approve or decline each request.</Text>
        <Field label="Name" value={name} onChange={setName} placeholder="Cubbon Park 6 am" max={40} />
        <Field label="Purpose" value={purpose} onChange={setPurpose} placeholder="Walk together before work, three days a week" multiline max={160} />
        <Choice label="Size limit" options={SIZES} value={capacity} onChange={setCapacity} />
        <Text style={clubStyles.small}>Inside: private check-ins, a group chat and cheers. Nothing from a Circle goes on the public feed.</Text>
      </View>
    </FrostSheet>
  );
}
