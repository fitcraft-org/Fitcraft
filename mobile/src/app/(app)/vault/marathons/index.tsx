import { Redirect } from 'expo-router';

/** Marathons now live in Challenges; old Vault links land there. */
export default function VaultMarathons() {
  return <Redirect href="/challenges" />;
}
