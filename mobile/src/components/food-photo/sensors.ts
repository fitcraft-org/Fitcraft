import { Accelerometer, LightSensor } from 'expo-sensors';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

/** Within this many degrees of straight down counts as "from above". */
export const TOP_DOWN_DEGREES = 15;

/**
 * How far the phone is from pointing straight down, in degrees (0 = flat over
 * the plate), from the accelerometer. Null on web, while it starts, or when
 * the phone has no accelerometer. Uses only the size of each axis, so it reads
 * the same on iOS and Android.
 */
export function useTopDownAngle(active: boolean): number | null {
  const [angle, setAngle] = useState<number | null>(null);
  useEffect(() => {
    if (!active || Platform.OS === 'web') return;
    let alive = true;
    let sub: { remove: () => void } | null = null;
    Accelerometer.isAvailableAsync()
      .then((ok) => {
        if (!ok || !alive) return;
        Accelerometer.setUpdateInterval(160);
        sub = Accelerometer.addListener(({ x, y, z }) => {
          const g = Math.sqrt(x * x + y * y + z * z) || 1;
          const deg = (Math.acos(Math.min(1, Math.abs(z) / g)) * 180) / Math.PI;
          // Steps of 3° keep the overlay calm (and re-renders rare) while still feeling live.
          setAngle(Math.round(deg / 3) * 3);
        });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      sub?.remove();
    };
  }, [active]);
  return active ? angle : null;
}

/**
 * True when the room looks dark (Android's light sensor; iOS and web have
 * none, so this stays false and the server's photo check covers it).
 */
export function useLowLight(active: boolean): boolean {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    if (!active || Platform.OS !== 'android') return;
    let alive = true;
    let sub: { remove: () => void } | null = null;
    LightSensor.isAvailableAsync()
      .then((ok) => {
        if (!ok || !alive) return;
        LightSensor.setUpdateInterval(800);
        sub = LightSensor.addListener(({ illuminance }) => setDark(illuminance < 25));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      sub?.remove();
    };
  }, [active]);
  return active && dark;
}
