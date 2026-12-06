import { LANGUAGE_NAME, LEVEL_LABEL, type LiveClass } from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, View } from 'react-native';

import { PremiumSheet } from '@/components/clubs/PremiumSheet';
import { CardFooter } from '@/components/frost/CardParts';
import { NeuButton } from '@/components/frost/Matte';
import { Avatar, Text } from '@/components/ui';
import { useClassReminder, useSeriesReminder } from '@/features/crafts/queries';
import { cancelClassReminder, scheduleClassReminder } from '@/features/crafts/reminders';
import { useFollow } from '@/features/social/queries';
import { errorMessage } from '@/lib/api';
import { useNow } from '@/lib/useNow';
import { useTheme } from '@/theme';

import { Facts, INK, LiveMark, Pill, PressCard } from './Parts';
import { minutesLine, startsLine } from './format';

/** One line on where the class stands: Live now, Opens in 6 min, Today 18:30, Ended. */
export function ClassState({ c, now }: { c: LiveClass; now: number }) {
  const t = useTheme();
  if (c.state === 'live') return <LiveMark />;
  const text =
    c.state === 'open'
      ? `${startsLine(c.startsAt, now).replace(/^In /, 'Starts in ')} · join now`
      : c.state === 'upcoming'
        ? startsLine(c.startsAt, now)
        : c.state === 'cancelled'
          ? 'Cancelled'
          : 'Ended';
  return <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.medium, color: c.state === 'open' ? INK.title : INK.muted }}>{text}</Text>;
}

/**
 * Join, remind, replay or unlock: the one button a class needs right now, at
 * full width so its label is never cut. Smaller choices (a weekly reminder,
 * following the coach) are quiet rows under it.
 */
export function ClassActions({ c, onSchedule, full }: { c: LiveClass; onSchedule?: () => void; full?: boolean }) {
  const remind = useClassReminder(c.id);
  const series = useSeriesReminder(c.series?.id ?? '');
  const follow = useFollow(c.teacher.user.handle);
  const [premium, setPremium] = useState(false);
  const fail = (e: unknown) => Alert.alert("Couldn't save that", errorMessage(e));

  const join = (url: string) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    void Linking.openURL(url);
  };
  const toggleRemind = () =>
    remind.mutate(!c.reminded, {
      onSuccess: (next) => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        if (next.reminded) void scheduleClassReminder(next);
        else void cancelClassReminder(next.id);
      },
      onError: fail,
    });

  const buttons: React.ReactNode[] = [];
  const rows: React.ReactNode[] = [];
  if (!c.eligible && c.state !== 'ended' && c.state !== 'cancelled') {
    buttons.push(<NeuButton key="premium" label="See Premium" icon="lock" height={48} onPress={() => setPremium(true)} style={{ flex: 1 }} />);
  } else if ((c.state === 'live' || c.state === 'open') && c.joinUrl) {
    const url = c.joinUrl;
    buttons.push(<NeuButton key="join" label="Join live" icon="live" wellIcon height={48} onPress={() => join(url)} style={{ flex: 1 }} />);
  } else if (c.state === 'upcoming') {
    buttons.push(<NeuButton key="remind" label={remind.isPending ? 'Saving…' : c.reminded ? 'Reminder on' : 'Remind me'} icon={c.reminded ? 'check' : 'bell'} height={48} onPress={toggleRemind} disabled={remind.isPending} style={{ flex: 1 }} />);
    if (c.series) {
      const on = c.series.reminded;
      rows.push(
        <CardFooter
          key="series"
          label={series.isPending ? 'Saving…' : 'Remind me every week'}
          value={on ? 'On' : 'Off'}
          icon={on ? 'check' : 'calendar'}
          tone={on ? 'reward' : 'action'}
          accessibilityLabel={`Remind me every week, ${on ? 'on' : 'off'}`}
          onPress={() => {
            if (series.isPending) return;
            series.mutate(!on, { onSuccess: () => void Haptics.selectionAsync().catch(() => undefined), onError: fail });
          }}
        />,
      );
    }
  } else if (c.state === 'ended' && c.replayUrl) {
    const url = c.replayUrl;
    buttons.push(<NeuButton key="replay" label="Watch replay" icon="play" height={48} onPress={() => void Linking.openURL(url)} style={{ flex: 1 }} />);
  } else if (onSchedule) {
    buttons.push(<NeuButton key="next" label="See the next class" icon="calendar" height={48} onPress={onSchedule} style={{ flex: 1 }} />);
  }
  if (full && c.craft === 'gym' && !c.teacher.following) {
    rows.push(
      <CardFooter
        key="follow"
        label={follow.isPending ? 'Following…' : 'Follow the coach'}
        icon="userPlus"
        onPress={() => {
          if (follow.isPending) return;
          follow.mutate({ userId: c.teacher.user.id, follow: true }, { onSuccess: () => void Haptics.selectionAsync().catch(() => undefined), onError: fail });
        }}
      />,
    );
  }

  return (
    <>
      {buttons.length ? <View style={{ flexDirection: 'row', gap: 10 }}>{buttons}</View> : null}
      {rows.length ? <View>{rows}</View> : null}
      <PremiumSheet visible={premium} onClose={() => setPremium(false)} reason="This class is for Premium members." onActive={() => setPremium(false)} />
    </>
  );
}

/** The live class card at the top of YogaCraft and GymCraft. */
export function LiveClassCard({ c, laterToday, onSchedule }: { c: LiveClass; laterToday?: number; onSchedule: () => void }) {
  const t = useTheme();
  const router = useRouter();
  const now = useNow(30_000);
  return (
    <PressCard onPress={() => router.push(`/classes/${c.id}`)} label={`${c.title} with ${c.teacher.user.displayName}`} hint="Opens the class" style={{ padding: 18, gap: 16 }}>
      <View style={{ flexDirection: 'row', gap: 14 }}>
        <Avatar name={c.teacher.user.displayName} url={c.teacher.user.avatarUrl} size={64} />
        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
          <Text numberOfLines={2} style={{ fontSize: 17, lineHeight: 22, fontFamily: t.font.family.semibold, color: INK.title }}>
            {c.title}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <ClassState c={c} now={now} />
            {c.sample ? <Pill label="Sample" /> : null}
          </View>
          <Facts items={[minutesLine(c.durationMin), LANGUAGE_NAME[c.language], LEVEL_LABEL[c.level], c.access === 'free' ? 'Free' : 'Premium']} />
        </View>
      </View>
      <ClassActions c={c} onSchedule={onSchedule} />
      {laterToday ? <CardFooter quiet label={laterToday === 1 ? '1 more class later today' : `${laterToday} more classes later today`} onPress={onSchedule} accessibilityLabel={`${laterToday === 1 ? '1 more class' : `${laterToday} more classes`} later today. View schedule`} /> : null}
    </PressCard>
  );
}
