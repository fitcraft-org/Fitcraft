import { useRouter } from 'expo-router';
import { Pressable, ScrollView, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { ACCENT } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Text } from '@/components/ui';
import { useUserWins } from '@/features/challenges/queries';

import { WinBadge } from './Parts';

/**
 * Wins on a profile's Records tab: Challenge Winner badges the viewer may see.
 * Body-goal wins appear only once their owner shares them.
 */
export function ProfileWins({ handle, self }: { handle: string; self: boolean }) {
  const router = useRouter();
  const q = useUserWins(handle);
  const wins = q.data ?? [];
  if (!wins.length) return null;
  return (
    <View style={{ gap: 12, marginHorizontal: 16, marginBottom: 18 }}>
      <SectionLabel
        title="Wins"
        right={
          self ? (
            <Pressable accessibilityRole="button" accessibilityLabel="All wins and marathon history" hitSlop={14} onPress={() => router.push('/challenges/wins')}>
              <Text style={{ fontFamily: font.family.medium, fontSize: 14, lineHeight: 18, color: ACCENT.ink }}>See all</Text>
            </Pressable>
          ) : (
            `${wins.length}`
          )
        }
        style={{ paddingHorizontal: 6 }}
      />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14, paddingHorizontal: 4 }}>
        {wins.slice(0, 10).map((w) => (
          <WinBadge key={w.id} win={w} compact />
        ))}
      </ScrollView>
    </View>
  );
}
