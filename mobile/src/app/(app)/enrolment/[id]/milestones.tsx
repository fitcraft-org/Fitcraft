import { Redirect, useLocalSearchParams } from 'expo-router';

/** Milestones became the four checkpoints on the program screen. */
export default function Milestones() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Redirect href={{ pathname: '/enrolment/[id]', params: { id } }} />;
}
