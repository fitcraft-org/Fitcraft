import { Redirect, useLocalSearchParams } from 'expo-router';

/** Marathons now live in Challenges; old Vault links open the same edition there. */
export default function VaultMarathon() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Redirect href={{ pathname: '/challenges/marathon/[id]', params: { id } }} />;
}
