import type { IntelDomain } from '@fitcraft/shared';
import { Alert, StyleSheet, Switch, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { FrostPage } from '@/components/frost/FrostPage';
import { ACCENT, NeuButton, TONE } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon, type IconName } from '@/components/Icon';
import { Enter, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useDeleteIntelHistory, useIntelPermissions, useUpdateIntelPermissions } from '@/features/intelligence/queries';
import { useMeData, useSetConsent } from '@/features/me/queries';
import { errorMessage } from '@/lib/api';

const DOMAINS: { key: IntelDomain; title: string; body: string; icon: IconName }[] = [
  { key: 'activity', title: 'Activity', body: 'Sessions, steps, streaks and personal bests.', icon: 'run' },
  { key: 'nutrition', title: 'Food', body: 'What you log in the food diary. Never shown to anyone else.', icon: 'food' },
  { key: 'sleep_water', title: 'Sleep and water', body: 'Nights you log or import, and water against your target.', icon: 'droplet' },
  { key: 'body', title: 'Body', body: 'Weight and body measurements, if you add them.', icon: 'target' },
  { key: 'community', title: 'Clubs and challenges', body: 'Your 40-day clubs, challenges and their progress.', icon: 'users' },
];

const NOTES: { icon: IconName; text: string }[] = [
  { icon: 'list', text: 'Insights come from fixed rules over your own records.' },
  { icon: 'sparkle', text: 'The AI model only explains them, and never sees food, sleep or body data unless you allow it above.' },
  { icon: 'lock', text: 'Nothing here is ever shown on your public profile.' },
];

/** The switches while your choices load (none cached yet): never a switch drawn in a state that may not be yours. */
function RowsSkeleton() {
  return (
    <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading your choices">
      {DOMAINS.map((d, i) => (
        <View key={d.key} style={[styles.row, i === 0 ? null : styles.rule]}>
          <Skeleton width={42} height={42} radius={21} />
          <View style={{ flex: 1, gap: 8 }}>
            <Skeleton width="40%" height={15} />
            <Skeleton width="78%" height={13} />
          </View>
          <Skeleton width={51} height={31} radius={16} />
        </View>
      ))}
    </SkeletonOut>
  );
}

function Row({ icon, title, body, value, onChange, first }: { icon: IconName; title: string; body: string; value: boolean; onChange: (v: boolean) => void; first?: boolean }) {
  return (
    <View style={[styles.row, first ? null : styles.rule]}>
      <View style={styles.well}>
        <Icon name={icon} size={18} color={TONE.calm.ink} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontFamily: font.family.semibold, fontSize: 15.5, lineHeight: 21, color: '#F4F8FC' }}>{title}</Text>
        <Text style={{ fontFamily: font.family.regular, fontSize: 13.5, lineHeight: 19, color: '#A9B6C6' }}>{body}</Text>
      </View>
      <Switch
        accessibilityLabel={title}
        accessibilityHint={body}
        value={value}
        onValueChange={onChange}
        trackColor={{ true: ACCENT.ink, false: '#2A2D33' }}
        thumbColor="#F4F8FC"
        ios_backgroundColor="#2A2D33"
        {...({ activeThumbColor: '#F4F8FC' } as object)}
      />
    </View>
  );
}

/**
 * What Intelligence may read, whether the AI model may see your records in
 * conversation, and clearing what Intelligence has kept.
 */
export default function IntelligenceSettings() {
  const me = useMeData();
  const perms = useIntelPermissions();
  const update = useUpdateIntelPermissions();
  const consent = useSetConsent();
  const clear = useDeleteIntelHistory();
  const domains = perms.data?.domains ?? me.intelligence?.domains;
  const aiContext = perms.data?.aiContext ?? !!me.consents.ai_context?.granted;
  const waiting = perms.isLoading && !domains;

  const set = (key: IntelDomain, on: boolean) => update.mutate({ [key]: on }, { onError: (e) => Alert.alert("Couldn't save", errorMessage(e)) });

  return (
    <FrostPage fallback="/settings" scene="base" contentStyle={{ gap: 34 }} onRefresh={() => perms.refetch()}>
      <Enter style={{ gap: 6, paddingHorizontal: 2 }}>
        <Text accessibilityRole="header" style={{ fontFamily: font.family.semibold, fontSize: 30, lineHeight: 36, letterSpacing: -0.6, color: '#F4F8FC' }}>
          Intelligence
        </Text>
        <Text style={{ fontFamily: font.family.regular, fontSize: 15, lineHeight: 22, color: '#C8D3E0' }}>Choose what it reads. Turning something off removes any insight that used it.</Text>
      </Enter>

      <Enter index={1} style={{ gap: 6 }}>
        <SectionLabel title="What Intelligence reads" style={{ paddingHorizontal: 2 }} />
        {waiting ? (
          <RowsSkeleton />
        ) : (
          <Enter>
            {DOMAINS.map((d, i) => (
              <Row key={d.key} first={i === 0} icon={d.icon} title={d.title} body={d.body} value={domains?.[d.key] ?? true} onChange={(v) => set(d.key, v)} />
            ))}
          </Enter>
        )}
      </Enter>

      <Enter index={2} style={{ gap: 6 }}>
        <SectionLabel title="Conversation" style={{ paddingHorizontal: 2 }} />
        <Row
          first
          icon="sparkle"
          title="Let the AI see my records"
          body="Lets the assistant read your records when you ask it something. Off, it answers in general terms only."
          value={aiContext}
          onChange={(granted) => consent.mutate({ purpose: 'ai_context', granted }, { onSuccess: () => void perms.refetch(), onError: (e) => Alert.alert("Couldn't save", errorMessage(e)) })}
        />
        {/* Three short promises rather than one long paragraph. */}
        <View style={{ gap: 10, marginTop: 10 }}>
          {NOTES.map((n) => (
            <View key={n.text} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
              <View style={{ paddingTop: 2 }}>
                <Icon name={n.icon} size={15} color="#8B97A8" />
              </View>
              <Text style={{ flex: 1, fontFamily: font.family.regular, fontSize: 13.5, lineHeight: 19, color: '#A9B6C6' }}>{n.text}</Text>
            </View>
          ))}
        </View>
      </Enter>

      <Enter index={3}>
        <NeuButton
          label={clear.isPending ? 'Clearing…' : 'Clear Intelligence history'}
          icon="trash"
          height={52}
          disabled={clear.isPending}
          onPress={() =>
            Alert.alert('Clear Intelligence history?', 'This deletes your insights, plan, feedback and AI conversations. Your activities, food logs and sleep logs stay.', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Clear', style: 'destructive', onPress: () => clear.mutate(undefined, { onError: (e) => Alert.alert("Couldn't clear", errorMessage(e)) }) },
            ])
          }
        />
      </Enter>
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 72, paddingVertical: 14 },
  rule: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.06)' },
  well: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.calm.soft },
});
