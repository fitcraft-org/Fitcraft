import type { Sport } from '@fitcraft/shared';
import { useRouter } from 'expo-router';
import { useCallback } from 'react';
import { Alert } from 'react-native';

import { useToday } from '@/features/me/queries';
import { recordingProfile } from '@/lib/recordingProfiles';
import { rememberSport } from '@/lib/sports';

import { beginIndoorRecording } from './engine';
import { recordingDb } from './recordingDb';

/**
 * Starts a session the same way from anywhere (Record, Home's Activity page).
 * GPS sports go through location permission; indoor and timed sports start
 * straight away; pool swims are recorded on a watch. If a recording is already
 * open, Record is shown instead so it can be resumed or saved.
 */
export function useStartSession() {
  const router = useRouter();
  const { timeZone } = useToday();
  return useCallback(
    (sport: Sport) => {
      if (recordingDb.getActive()) {
        router.push('/record');
        return;
      }
      const profile = recordingProfile(sport);
      if (profile.mode === 'gps') {
        router.push({ pathname: '/record/permission', params: { sport } });
      } else if (profile.mode === 'watch') {
        Alert.alert('Record pool swims on your watch', "Phones can't record in water. Start a pool swim on your watch and FitCraft imports it from Apple Health or Health Connect.", [
          { text: 'Watches & sensors', onPress: () => router.push('/devices') },
          { text: 'Log manually', onPress: () => router.push('/record/manual') },
          { text: 'OK', style: 'cancel' },
        ]);
      } else {
        rememberSport(sport);
        beginIndoorRecording(sport, timeZone);
        router.push('/record/indoor');
      }
    },
    [router, timeZone],
  );
}
