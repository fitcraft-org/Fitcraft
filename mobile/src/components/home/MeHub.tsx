import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { TONE } from '@/components/frost/Matte';
import { SoftRaised } from '@/components/frost/Soft';
import { Avatar, Text } from '@/components/ui';
import { useJourney, useMeData } from '@/features/me/queries';
import { useTheme } from '@/theme';

/** The raised disc round your photo. */
const HUB = 76;
/** The move ring sits just inside the disc's edge. */
const RING = HUB;
const RING_R = HUB / 2 - 4;
const RING_C = 2 * Math.PI * RING_R;
const PHOTO = 58;

/**
 * You, centred under the four page icons at the top of the Feed: your photo
 * on a raised disc, wrapped by a thin apricot ring that fills with today's
 * move goal, and your first name. Opens your profile.
 */
export function MeHub() {
  const t = useTheme();
  const router = useRouter();
  const me = useMeData();
  const journey = useJourney();
  const today = journey.data?.days.at(-1)?.minutes ?? 0;
  const goal = me.health?.minutesPerDay || 30;
  const done = Math.min(1, today / goal);
  const left = Math.max(0, Math.round(goal - today));
  const first = (me.displayName ?? '').trim().split(/\s+/)[0] || 'You';
  return (
    <View style={styles.wrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Your profile, ${first}. ${done >= 1 ? 'Today’s move goal done' : `${Math.round(done * 100)} percent of today’s move goal, ${left} ${left === 1 ? 'minute' : 'minutes'} to go`}`}
        onPress={() => router.push('/you')}
        style={({ pressed }) => ({ alignItems: 'center', gap: 8, transform: [{ scale: pressed ? 0.96 : 1 }] })}
      >
        <SoftRaised radius={HUB / 2} style={styles.disc}>
          <Svg width={RING} height={RING} style={StyleSheet.absoluteFill}>
            <Circle cx={RING / 2} cy={RING / 2} r={RING_R} stroke="rgba(255,255,255,0.08)" strokeWidth={2.5} fill="none" />
            {done > 0 ? (
              <Circle
                cx={RING / 2}
                cy={RING / 2}
                r={RING_R}
                stroke={TONE.move.ink}
                strokeWidth={2.5}
                strokeLinecap="round"
                fill="none"
                strokeDasharray={`${RING_C * done} ${RING_C}`}
                transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
              />
            ) : null}
          </Svg>
          <View style={styles.photo}>
            <Avatar name={me.displayName} url={me.avatarUrl} size={PHOTO} />
          </View>
        </SoftRaised>
        <Text numberOfLines={1} style={{ maxWidth: 200, fontSize: 15, lineHeight: 20, fontFamily: t.font.family.semibold, color: '#E6ECF4' }}>
          {first}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', paddingTop: 2 },
  disc: { width: HUB, height: HUB, alignItems: 'center', justifyContent: 'center' },
  photo: { width: PHOTO, height: PHOTO, borderRadius: PHOTO / 2, overflow: 'hidden' },
});
