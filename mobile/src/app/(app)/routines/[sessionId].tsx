import { Redirect, useLocalSearchParams } from 'expo-router';

/** A shared routine opens its guided session page, where it can be saved or started. */
export default function RoutineLink() {
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();
  return <Redirect href={`/session/${sessionId}`} />;
}
