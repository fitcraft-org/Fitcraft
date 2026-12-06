import { useRouter } from 'expo-router';
import { View } from 'react-native';

import { INK, Section } from '@/components/activity/Parts';
import { GlassCard, NeuButton } from '@/components/frost/Matte';
import { OnboardingPage } from '@/components/onboarding/OnboardingPage';
import { Button, Enter, InlineMessage, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { Tag } from '@/components/vault/VaultUi';
import { useClubs, useJoinClub } from '@/features/community/queries';
import { useMeData } from '@/features/me/queries';
import { useSessions } from '@/features/move/queries';
import { useOnboardingFlow } from '@/features/onboarding/flowStore';
import { errorMessage } from '@/lib/api';
import { humanize } from '@/lib/format';
import { useTheme } from '@/theme';

export default function StarterStep() {
  const t = useTheme();
  const router = useRouter();
  const me = useMeData();
  const finish = useOnboardingFlow((s) => s.finish);
  const prefs = me.health.movementPrefs;
  const kind = prefs.includes('yoga') && !prefs.includes('gym') ? 'yoga' : 'gym';
  const sessions = useSessions({
    kind,
    level: me.health.experience ?? 'beginner',
    maxMinutes: me.health.minutesPerDay ?? undefined,
    equipment: prefs.includes('gym') ? undefined : 'none',
  });
  const clubs = useClubs();
  const join = useJoinClub();

  const session = sessions.data?.[0];
  const club = clubs.data?.find((c) => c.accessTier === 'free' && !c.isPreview && !c.myEnrolmentId);
  const rowTitle = { fontFamily: t.font.family.semibold, fontSize: 18, lineHeight: 24, color: INK.title } as const;
  const body = { fontFamily: t.font.family.regular, fontSize: 15, lineHeight: 22, color: INK.body } as const;

  return (
    <OnboardingPage
      step={5}
      title="A gentle start"
      body="Both suggestions are optional. You can find more in Move and Clubs any time."
      onBack={router.canGoBack() ? () => router.back() : undefined}
      footer={<Button label="Go to FitCraft" size="lg" onPress={() => finish()} />}
    >
      <Enter>
        <Section title="Suggested first session">
          {sessions.isLoading ? (
            <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Finding a first session">
              <Skeleton height={190} radius={28} />
            </SkeletonOut>
          ) : session ? (
            <Enter>
              <GlassCard tone="move" style={{ padding: 20, gap: 12 }}>
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  <Tag label={kind === 'yoga' ? 'YogaCraft' : 'GymCraft'} />
                  <Tag label={humanize(session.level)} />
                  <Tag label={`${session.durationMinutes} min`} />
                  {session.isDemo ? <Tag label="Sample" icon="info" /> : null}
                </View>
                <Text style={rowTitle}>{session.title}</Text>
                <Text numberOfLines={3} style={body}>
                  {session.summary}
                </Text>
                <NeuButton label="Start with this session" icon="play" height={52} wellIcon onPress={() => finish(`/session/${session.id}`)} />
              </GlassCard>
            </Enter>
          ) : (
            <Text style={body}>{sessions.isError ? `Couldn't load sessions: ${errorMessage(sessions.error)}` : 'No matching sessions yet. Browse the full library in Move.'}</Text>
          )}
          {sessions.isError ? <NeuButton label="Try again" icon="refresh" onPress={() => void sessions.refetch()} style={{ alignSelf: 'flex-start' }} /> : null}
        </Section>
      </Enter>

      <Enter index={1}>
        <Section title="Free 40-day club" style={{ marginTop: 10 }}>
          {clubs.isLoading ? (
            <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Finding a club">
              <Skeleton height={120} radius={20} />
            </SkeletonOut>
          ) : club ? (
            <Enter style={{ gap: 10 }}>
              <Text style={rowTitle}>{club.name}</Text>
              <Text numberOfLines={3} style={body}>
                {club.description}
              </Text>
              {join.isSuccess ? (
                <InlineMessage tone="success" text={`You joined ${club.name}. Day 1 starts today.`} />
              ) : (
                <NeuButton label={join.isPending ? 'Joining…' : 'Join this club'} icon="users" height={52} disabled={join.isPending} onPress={() => join.mutate(club.slug)} />
              )}
              {join.isError ? <InlineMessage text={errorMessage(join.error)} /> : null}
            </Enter>
          ) : (
            <Text style={body}>{clubs.isError ? `Couldn't load clubs: ${errorMessage(clubs.error)}` : 'No open clubs right now.'}</Text>
          )}
          {clubs.isError ? <NeuButton label="Try again" icon="refresh" onPress={() => void clubs.refetch()} style={{ alignSelf: 'flex-start' }} /> : null}
        </Section>
      </Enter>
    </OnboardingPage>
  );
}
