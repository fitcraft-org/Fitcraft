import { Stack, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Assistant } from '@/components/assistant/Assistant';
import { IconButton, Text } from '@/components/ui';
import { useMeData } from '@/features/me/queries';
import { useAccountDetailLevel } from '@/features/profile/detail';
import { usePushNotifications } from '@/features/push/register';
import { useChatStream } from '@/features/share/live';
import { useTheme } from '@/theme';

export const unstable_settings = { anchor: '(tabs)' };

/** Round glass back button used in every stack header. */
function HeaderBack({ canGoBack }: { canGoBack?: boolean }) {
  const router = useRouter();
  if (!canGoBack) return null;
  return <IconButton glass icon="chevronLeft" accessibilityLabel="Back" onPress={() => router.back()} />;
}

/** The screen title in a glass pill, as in the header of a running session. */
function HeaderTitle({ children }: { children: string }) {
  const t = useTheme();
  return (
    <View style={[styles.pill, { backgroundColor: t.colors.surface, borderColor: t.colors.hairline }]}>
      <Text variant="smallStrong" numberOfLines={1} accessibilityRole="header">
        {children}
      </Text>
    </View>
  );
}

export default function AppLayout() {
  const t = useTheme();
  const me = useMeData();
  // Notification taps open their screen; the Simple/Detailed choice follows the account.
  usePushNotifications(true);
  useChatStream(true);
  useAccountDetailLevel(me.detailLevel);
  return (
    <View style={{ flex: 1, backgroundColor: t.colors.background }}>
      <Stack
        screenOptions={{
          headerShadowVisible: false,
          headerTitleAlign: 'center',
          headerBackVisible: false,
          headerLeft: (props) => <HeaderBack canGoBack={props.canGoBack} />,
          headerTitle: (props) => <HeaderTitle>{props.children}</HeaderTitle>,
          headerTintColor: t.colors.text,
          headerStyle: { backgroundColor: t.colors.background },
          contentStyle: { backgroundColor: t.colors.background },
          animation: 'slide_from_right',
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        {/* Former tabs, now opened from Home: they draw their own headers with a back button. */}
        <Stack.Screen name="record/index" options={{ headerShown: false }} />
        <Stack.Screen name="track/index" options={{ headerShown: false }} />
        <Stack.Screen name="vault/index" options={{ headerShown: false }} />
        <Stack.Screen name="you" options={{ headerShown: false }} />
        <Stack.Screen name="progress" options={{ headerShown: false }} />
        <Stack.Screen name="connections/[userId]" options={{ headerShown: false }} />
        <Stack.Screen name="follow-requests" options={{ headerShown: false }} />
        <Stack.Screen name="share/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="share/new" options={{ headerShown: false, presentation: 'modal' }} />
        <Stack.Screen name="share/info/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="settings/messages" options={{ headerShown: false }} />
        <Stack.Screen name="recap/[month]" options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'fade', contentStyle: { backgroundColor: '#06080D' } }} />
        <Stack.Screen name="settings/profile-privacy" options={{ headerShown: false }} />
        <Stack.Screen name="news/index" options={{ headerShown: false }} />
        <Stack.Screen name="news/[slug]" options={{ headerShown: false }} />
        <Stack.Screen name="awareness/item/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="awareness/section/[section]" options={{ headerShown: false }} />
        <Stack.Screen name="awareness/topic/[slug]" options={{ headerShown: false }} />
        <Stack.Screen name="vault/projenation" options={{ headerShown: false }} />
        <Stack.Screen name="vault/history" options={{ headerShown: false }} />
        <Stack.Screen name="vault/shop" options={{ headerShown: false }} />
        <Stack.Screen name="vault/market" options={{ headerShown: false }} />
        <Stack.Screen name="vault/craftians" options={{ headerShown: false }} />
        <Stack.Screen name="vault/sneakers/index" options={{ headerShown: false }} />
        <Stack.Screen name="vault/sneakers/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="record/live" options={{ headerShown: false, gestureEnabled: false, animation: 'slide_from_bottom' }} />
        <Stack.Screen name="record/indoor" options={{ headerShown: false, gestureEnabled: false, animation: 'fade_from_bottom' }} />
        <Stack.Screen name="record/save" options={{ headerShown: false, gestureEnabled: false }} />
        <Stack.Screen name="record/manual" options={{ headerShown: false }} />
        <Stack.Screen name="record/permission" options={{ headerShown: false }} />
        {/* Routes: saved routes, the planner, 3D replay and your heatmap (Record). */}
        <Stack.Screen name="routes/index" options={{ headerShown: false }} />
        <Stack.Screen name="routes/plan" options={{ headerShown: false, gestureEnabled: false }} />
        <Stack.Screen name="routes/heatmap" options={{ headerShown: false }} />
        <Stack.Screen name="routes/replay" options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'fade', contentStyle: { backgroundColor: '#141519' } }} />
        <Stack.Screen name="routes/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="move/player" options={{ headerShown: false, gestureEnabled: false, animation: 'fade_from_bottom' }} />
        <Stack.Screen name="move/index" options={{ headerShown: false }} />
        <Stack.Screen name="move/complete" options={{ headerShown: false }} />
        <Stack.Screen name="session/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="post/compose" options={{ headerShown: false, presentation: 'modal' }} />
        <Stack.Screen name="activity/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="activity/route-photo" options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="settings/index" options={{ headerShown: false }} />
        <Stack.Screen name="settings/intelligence" options={{ headerShown: false }} />
        <Stack.Screen name="people" options={{ headerShown: false }} />
        <Stack.Screen name="notifications" options={{ headerShown: false }} />
        <Stack.Screen name="devices" options={{ headerShown: false }} />
        <Stack.Screen name="experts/index" options={{ headerShown: false }} />
        <Stack.Screen name="experts/[userId]" options={{ headerShown: false }} />
        <Stack.Screen name="experts/requests" options={{ headerShown: false }} />
        <Stack.Screen name="experts/request/[userId]" options={{ headerShown: false }} />
        <Stack.Screen name="pacts/index" options={{ headerShown: false }} />
        <Stack.Screen name="pacts/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="post/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="track/add-food" options={{ headerShown: false }} />
        <Stack.Screen name="track/chat" options={{ headerShown: false }} />
        <Stack.Screen name="track/entry/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="track/food/portion" options={{ headerShown: false }} />
        <Stack.Screen name="track/photo" options={{ headerShown: false }} />
        <Stack.Screen name="track/review" options={{ headerShown: false }} />
        <Stack.Screen name="track/scan" options={{ headerShown: false }} />
        <Stack.Screen name="settings/blocked" options={{ headerShown: false }} />
        <Stack.Screen name="settings/body-metrics" options={{ headerShown: false }} />
        <Stack.Screen name="settings/consents" options={{ headerShown: false }} />
        <Stack.Screen name="settings/delete-account" options={{ headerShown: false }} />
        <Stack.Screen name="settings/privacy-zones" options={{ headerShown: false }} />
        <Stack.Screen name="settings/profile" options={{ headerShown: false }} />
        <Stack.Screen name="settings/proof-of-movement" options={{ headerShown: false }} />
        <Stack.Screen name="intelligence/index" options={{ headerShown: false }} />
        <Stack.Screen name="challenges/new" options={{ headerShown: false, presentation: 'modal' }} />
        <Stack.Screen name="challenges/my/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="challenges/join/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="challenges/marathon/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="challenges/wins" options={{ headerShown: false }} />
        <Stack.Screen name="challenges/community" options={{ headerShown: false }} />
        <Stack.Screen name="challenges/[slug]" options={{ headerShown: false }} />
        <Stack.Screen name="clubs/[slug]" options={{ headerShown: false }} />
        <Stack.Screen name="clubs/program/[slug]" options={{ headerShown: false }} />
        <Stack.Screen name="clubs/circle/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="clubs/session/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="clubs/expert/index" options={{ headerShown: false }} />
        <Stack.Screen name="clubs/expert/member/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="clubs/new" options={{ headerShown: false, presentation: 'modal' }} />
        <Stack.Screen name="enrolment/[id]/index" options={{ headerShown: false }} />
        <Stack.Screen name="enrolment/[id]/checkpoint/[day]" options={{ headerShown: false }} />
        <Stack.Screen name="enrolment/[id]/milestones" options={{ headerShown: false }} />
        <Stack.Screen name="crafts/[craft]/schedule" options={{ headerShown: false }} />
        <Stack.Screen name="classes/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="courses/[slug]" options={{ headerShown: false }} />
        <Stack.Screen name="lessons/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="workout/[lessonId]" options={{ headerShown: false, gestureEnabled: false }} />
        <Stack.Screen name="exercises/[slug]" options={{ headerShown: false, presentation: 'modal' }} />
        <Stack.Screen name="activities/index" options={{ headerShown: false }} />
        <Stack.Screen name="routines/[sessionId]" options={{ headerShown: false }} />
        <Stack.Screen name="market/collection" options={{ headerShown: false }} />
        <Stack.Screen name="market/sneakers/[slug]" options={{ headerShown: false }} />
        <Stack.Screen name="market/review" options={{ headerShown: false, presentation: 'modal' }} />
        <Stack.Screen name="market/products/[slug]" options={{ headerShown: false }} />
        <Stack.Screen name="stories/view" options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'fade', contentStyle: { backgroundColor: '#000' } }} />
        <Stack.Screen name="stories/new" options={{ headerShown: false, presentation: 'modal' }} />
        {/* Explore: reels play full screen; real stories read like News; search covers people, stories and reels. */}
        <Stack.Screen name="reels/[id]" options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'fade', contentStyle: { backgroundColor: '#000' } }} />
        <Stack.Screen name="reels/new" options={{ headerShown: false, presentation: 'modal' }} />
        <Stack.Screen name="reels/insights/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="reels/collection/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="real-stories/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="real-stories/write" options={{ headerShown: false, presentation: 'modal' }} />
        <Stack.Screen name="real-stories/mine" options={{ headerShown: false }} />
        <Stack.Screen name="search" options={{ headerShown: false }} />
        {/* Review queue (admins and moderators): stories, updates, reels for Explore and reports. */}
        <Stack.Screen name="admin/review" options={{ headerShown: false }} />
        <Stack.Screen name="admin/held" options={{ headerShown: false }} />
        <Stack.Screen name="admin/story/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="admin/update/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="admin/reel/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="admin/report/[id]" options={{ headerShown: false }} />
      </Stack>
      <Assistant />
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { height: 40, maxWidth: 230, paddingHorizontal: 18, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
});
