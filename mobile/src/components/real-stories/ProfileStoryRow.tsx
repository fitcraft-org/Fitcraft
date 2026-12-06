import { useRouter, type Href } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { GlassCard, TONE } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { PressableScale, Text } from '@/components/ui';
import { useLifeStoriesHome, useMyLifeStory, useUserLifeStory } from '@/features/life-stories/queries';
import { useTheme } from '@/theme';

import { mineLook, readTime } from './Parts';

function Row({ icon, title, body, href, label }: { icon: IconName; title: string; body?: string; href: Href; label: string }) {
  const t = useTheme();
  const router = useRouter();
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={label} onPress={() => router.push(href)} scaleTo={0.985} haptic="light" style={{ marginTop: 14, alignSelf: 'stretch', marginHorizontal: 20 }}>
      <GlassCard radius={22} blur={false} style={styles.row}>
        <View style={styles.well}>
          <Icon name={icon} size={18} color={TONE.social.ink} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text numberOfLines={1} style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.semibold, color: INK.title }}>
            {title}
          </Text>
          {body ? (
            <Text numberOfLines={2} style={{ fontSize: 13, lineHeight: 17, color: INK.meta }}>
              {body}
            </Text>
          ) : null}
        </View>
        <Icon name="chevronRight" size={16} color={INK.faint} />
      </GlassCard>
    </PressableScale>
  );
}

/** Your own profile: your story's status, or "Share your story" once you're invited. */
function SelfRow() {
  const home = useLifeStoriesHome();
  // Cache only: no extra request for the Story of the week mark.
  const cached = useMyLifeStory(false).data;
  const m = home.data?.mine;
  if (!m || (m.state === 'none' && !m.eligible)) return null;
  const look = mineLook(m);
  if (!look) return null;
  const week = m.state === 'published' && !!m.storyId && (home.data?.featured?.id === m.storyId || (cached?.id === m.storyId && !!cached?.featured));
  const title = m.state === 'none' ? 'Share your story' : look.title;
  const plain = m.state === 'none' ? look.body?.replace(' Your story could help someone start.', '') : look.body;
  const body = week ? ['Story of the week', plain].filter(Boolean).join(' · ') : plain;
  return <Row icon={look.icon} title={title} body={body} href={look.href} label={[title, body].filter(Boolean).join('. ')} />;
}

/** Someone else's profile: "Read Asha's story" when they have one you may read. */
function OtherRow({ userId, name }: { userId: string; name: string }) {
  const q = useUserLifeStory(userId);
  const s = q.data;
  if (!s) return null;
  const body = [s.title, readTime(s.readMinutes), s.isDemo ? 'Sample' : null].filter(Boolean).join(' · ');
  return <Row icon="book" title={`Read ${name}'s story`} body={body} href={`/real-stories/${s.id}`} label={`Read ${name}'s story. ${body}`} />;
}

/** The real-story row near the top of a profile. Renders nothing when there is nothing to show. */
export function ProfileStoryRow({ userId, self, name }: { userId: string; self: boolean; name: string }) {
  return self ? <SelfRow /> : <OtherRow userId={userId} name={name} />;
}

const styles = StyleSheet.create({
  row: { minHeight: 64, paddingHorizontal: 14, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 12 },
  well: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.social.soft },
});
