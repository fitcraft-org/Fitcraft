import { Stack, useLocalSearchParams } from 'expo-router';

import { ProfileView } from '@/components/profile/ProfileView';

export default function PublicProfileScreen() {
  const { handle } = useLocalSearchParams<{ handle: string }>();
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <ProfileView handle={String(handle)} />
    </>
  );
}
