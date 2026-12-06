import { ProfileView } from '@/components/profile/ProfileView';
import { useMeData } from '@/features/me/queries';

/** Me: your own profile and progress, opened from the "Me" ring on Home. */
export default function You() {
  const me = useMeData();
  return <ProfileView handle={me.handle} />;
}
