import type { DeviceKind, Sport } from '@fitcraft/shared';
import Constants, { ExecutionEnvironment } from 'expo-constants';

/** A workout read from Apple Health or Health Connect, ready to import. */
export interface ImportedWorkout {
  /** The record's id in the health platform; imports are deduplicated by it. */
  externalId: string;
  sport: Sport;
  /** What the platform called it, when it isn't a plain sport name. */
  title?: string;
  startedAt: Date;
  elapsedSeconds: number;
  distanceM?: number;
  avgHr?: number;
  maxHr?: number;
  kcal?: number;
  device: { name: string; manufacturer?: string; model?: string; kind?: DeviceKind };
}

/** A night read from Health Connect: dated by the local morning you woke up. */
export interface ImportedSleep {
  localDate: string;
  minutes: number;
  /** "23:10" local. */
  bedtime: string;
  wakeTime: string;
}

export type Availability = 'available' | 'needs_dev_build' | 'not_installed' | 'unsupported';

/** Apple Health on iPhone, Health Connect on Android; nothing on web. */
export interface HealthPlatform {
  id: 'apple_health' | 'health_connect' | 'none';
  name: string;
  source: 'healthkit' | 'health_connect' | null;
  availability(): Promise<Availability>;
  /** Asks the member which data to share. Resolves true when the prompt completed. */
  connect(): Promise<boolean>;
  workouts(since: Date): Promise<ImportedWorkout[]>;
  /** Steps since local midnight, or null when not shared. */
  stepsToday(): Promise<number | null>;
  /** Nights of sleep since a date, dated by the morning you woke up. Only where the platform shares sleep. */
  sleep?(since: Date): Promise<ImportedSleep[]>;
  /** Where the member can change what is shared. */
  openSettings?(): void;
}

/** Native fitness modules only exist in FitCraft's own build, not in Expo Go. */
export const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

export function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}
