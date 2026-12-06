import type { Activity, ActivitySource, FoodEntrySource, TrustLevel } from '@fitcraft/shared';
import { View } from 'react-native';

import { Badge } from './ui/Badge';

const ACTIVITY_SOURCE_LABEL: Record<ActivitySource, string> = {
  recorded: 'Recorded with GPS',
  manual: 'Manual entry — self-reported',
  session: 'Guided session — completed in app',
  healthkit: 'Imported from Apple Health',
  health_connect: 'Imported from Health Connect',
  garmin: 'Imported from Garmin',
  ble_device: 'Recorded with a connected device',
  fitbit: 'Imported from Fitbit',
  polar: 'Imported from Polar',
  strava: 'Imported from Strava',
  timer: 'Timed live in FitCraft (no sensor)',
};

export function activitySourceLabel(source: ActivitySource | string): string {
  return (ACTIVITY_SOURCE_LABEL as Record<string, string>)[source] ?? source;
}

/** Where an activity came from — always shown, never upgraded. */
export function ActivitySourceBadge({ source }: { source: ActivitySource | string }) {
  const icon = source === 'recorded' ? 'navigation' : source === 'manual' ? 'edit' : source === 'ble_device' ? 'bluetoothOn' : source === 'session' ? undefined : 'watch';
  return <Badge label={activitySourceLabel(source)} icon={icon} />;
}

const FOOD_SOURCE_LABEL: Record<FoodEntrySource, string> = {
  search: 'From food database',
  photo_ai: 'AI photo estimate',
  text_ai: 'AI text estimate',
  barcode: 'Barcode',
  manual: 'Entered manually',
};

export function foodSourceLabel(s: FoodEntrySource | string): string {
  return (FOOD_SOURCE_LABEL as Record<string, string>)[s] ?? s;
}

export const TRUST_LABEL: Record<TrustLevel, string> = {
  device: 'Device-measured',
  gps: 'GPS-recorded',
  in_app: 'Completed in app',
  self_reported: 'Self-reported',
};

export const FLAG_LABEL: Record<string, string> = {
  speed_implausible: 'Speed is beyond what is possible for this sport',
  heart_rate_implausible: 'Heart rate is outside human limits',
  heart_rate_inconsistent: 'Maximum heart rate is below the average',
  heart_rate_pace_mismatch: 'Heart rate is too low for this pace',
  overlaps_other_activity: 'Overlaps another activity from a different source',
  no_device_signal: 'The device sent no distance or heart rate',
  sensor_gaps: 'Heart rate covered too little of the workout',
};

/**
 * Proof of movement for one activity, alongside its source badge: the device
 * that measured it, and (for the owner) whether its checks passed.
 */
export function ProofSummary({ proof, showFlags }: { proof: Activity['proof']; showFlags: boolean }) {
  const passed = showFlags && proof.flags.length === 0 && proof.rewardEligible;
  if (!proof.device && !passed && !(showFlags && proof.flags.length)) return null;
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {proof.device ? <Badge label={proof.device.model && !proof.device.name.includes(proof.device.model) ? `${proof.device.name} · ${proof.device.model}` : proof.device.name} icon="watch" /> : null}
        {passed ? <Badge label={`${TRUST_LABEL[proof.trust]} · checks passed`} icon="check" /> : null}
      </View>
      {showFlags
        ? proof.flags.map((f) => (
            <Badge key={f} label={FLAG_LABEL[f] ?? f} icon="alert" />
          ))
        : null}
    </View>
  );
}
