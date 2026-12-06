import { PermissionsAndroid, Platform } from 'react-native';
import { create } from 'zustand';

import { recordingDb } from '@/features/record/recordingDb';

import {
  base64ToBytes,
  CHARACTERISTICS,
  kindFromServices,
  parseCyclingPower,
  parseHeartRate,
  parseIndoorBike,
  parseRower,
  parseRsc,
  parseTreadmill,
  SERVICES,
  type Reading,
  type SensorKind,
} from './bleParsers';
import { inExpoGo, type Availability } from './types';

type BlePlx = typeof import('react-native-ble-plx');
type Manager = InstanceType<BlePlx['BleManager']>;

export interface FoundDevice {
  id: string;
  name: string;
  kind: SensorKind;
  /** Signal strength in dBm (closer is higher). */
  rssi: number | null;
}

interface BleState {
  scanning: boolean;
  found: Record<string, FoundDevice>;
  connecting: string | null;
  connected: FoundDevice | null;
  reading: Reading & { at: number };
  /** True when no reading has arrived for 5 seconds. */
  stale: boolean;
  error: string | null;
}

/** Bluetooth state shared by the devices screen and live recording. */
export const useBle = create<BleState>(() => ({ scanning: false, found: {}, connecting: null, connected: null, reading: { at: 0 }, stale: true, error: null }));

let manager: Manager | null = null;
let subscriptions: { remove(): void }[] = [];
let scanTimer: ReturnType<typeof setTimeout> | null = null;
let staleTimer: ReturnType<typeof setTimeout> | null = null;

function plx(): BlePlx | null {
  if (inExpoGo || Platform.OS === 'web') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('react-native-ble-plx') as BlePlx;
  } catch {
    return null;
  }
}

function getManager(): Manager | null {
  if (manager) return manager;
  const mod = plx();
  if (!mod) return null;
  manager = new mod.BleManager();
  return manager;
}

export function bleAvailability(): Availability {
  if (Platform.OS === 'web') return 'unsupported';
  if (inExpoGo || !plx()) return 'needs_dev_build';
  return 'available';
}

/** Android 12+ asks for "Nearby devices"; older Android needs location to scan. */
async function permissionsOk(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  if (Number(Platform.Version) >= 31) {
    const r = await PermissionsAndroid.requestMultiple([PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN, PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT]);
    return Object.values(r).every((v) => v === PermissionsAndroid.RESULTS.GRANTED);
  }
  const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION);
  return r === PermissionsAndroid.RESULTS.GRANTED;
}

const ALL_SERVICES = Object.values(SERVICES);

/** Looks for nearby fitness devices for 15 seconds. */
export async function startScan() {
  const m = getManager();
  if (!m) return;
  useBle.setState({ error: null });
  if (!(await permissionsOk())) {
    useBle.setState({ error: 'Allow "Nearby devices" for FitCraft to find your device.' });
    return;
  }
  const state = await m.state();
  if (state !== 'PoweredOn') {
    useBle.setState({ error: 'Turn on Bluetooth to find your device.' });
    return;
  }
  useBle.setState({ scanning: true, found: {} });
  void m.startDeviceScan(ALL_SERVICES, { allowDuplicates: false }, (error, device) => {
    if (error) {
      useBle.setState({ scanning: false, error: error.message });
      return;
    }
    if (!device) return;
    const kind = kindFromServices(device.serviceUUIDs);
    if (!kind) return;
    const found: FoundDevice = { id: device.id, name: device.localName ?? device.name ?? 'Fitness device', kind, rssi: device.rssi };
    useBle.setState((s) => ({ found: { ...s.found, [device.id]: found } }));
  });
  if (scanTimer) clearTimeout(scanTimer);
  scanTimer = setTimeout(stopScan, 15_000);
}

export function stopScan() {
  if (scanTimer) clearTimeout(scanTimer);
  scanTimer = null;
  void manager?.stopDeviceScan();
  useBle.setState({ scanning: false });
}

const DECODERS: { service: string; characteristic: string; parse: (b: Uint8Array) => Reading }[] = [
  { service: SERVICES.heartRate, characteristic: CHARACTERISTICS.heartRateMeasurement, parse: parseHeartRate },
  { service: SERVICES.runningSpeedCadence, characteristic: CHARACTERISTICS.rscMeasurement, parse: parseRsc },
  { service: SERVICES.cyclingPower, characteristic: CHARACTERISTICS.cyclingPowerMeasurement, parse: parseCyclingPower },
  { service: SERVICES.fitnessMachine, characteristic: CHARACTERISTICS.treadmillData, parse: parseTreadmill },
  { service: SERVICES.fitnessMachine, characteristic: CHARACTERISTICS.indoorBikeData, parse: parseIndoorBike },
  { service: SERVICES.fitnessMachine, characteristic: CHARACTERISTICS.rowerData, parse: parseRower },
];

/** Connects and streams readings. Heart rate is also saved into an active recording. */
export async function connect(device: FoundDevice) {
  const m = getManager();
  if (!m) return;
  stopScan();
  await disconnect();
  useBle.setState({ connecting: device.id, error: null });
  try {
    const d = await m.connectToDevice(device.id, { autoConnect: false });
    await d.discoverAllServicesAndCharacteristics();
    const services = new Set((await d.services()).map((s) => s.uuid.toLowerCase()));
    for (const dec of DECODERS) {
      if (!services.has(dec.service)) continue;
      const chars = new Set((await d.characteristicsForService(dec.service)).map((c) => c.uuid.toLowerCase()));
      if (!chars.has(dec.characteristic)) continue;
      subscriptions.push(
        d.monitorCharacteristicForService(dec.service, dec.characteristic, (err, c) => {
          if (err || !c?.value) return;
          const r = dec.parse(base64ToBytes(c.value));
          useBle.setState((s) => ({ reading: { ...s.reading, ...r, at: Date.now() }, stale: false }));
          if (staleTimer) clearTimeout(staleTimer);
          staleTimer = setTimeout(() => useBle.setState({ stale: true }), 5000);
          if (r.heartRate) recordingDb.addHeartRate(r.heartRate, device.name);
          recordingDb.addSample(r);
        }),
      );
    }
    subscriptions.push(
      m.onDeviceDisconnected(device.id, () => {
        subscriptions.forEach((s) => s.remove());
        subscriptions = [];
        useBle.setState({ connected: null, reading: { at: 0 } });
      }),
    );
    useBle.setState({ connected: device, connecting: null });
  } catch (e) {
    useBle.setState({ connecting: null, error: e instanceof Error ? e.message : 'Could not connect to the device.' });
  }
}

export async function disconnect() {
  const current = useBle.getState().connected;
  subscriptions.forEach((s) => s.remove());
  subscriptions = [];
  if (current && manager) await manager.cancelDeviceConnection(current.id).catch(() => undefined);
  useBle.setState({ connected: null, reading: { at: 0 } });
}

export const SENSOR_LABEL: Record<SensorKind, string> = {
  heart_rate: 'Heart-rate monitor',
  foot_pod: 'Running sensor',
  bike_sensor: 'Speed & cadence sensor',
  power_meter: 'Power meter',
  treadmill: 'Treadmill',
  bike_trainer: 'Smart bike',
  rower: 'Rower',
  cross_trainer: 'Cross-trainer',
  fitness_machine: 'Gym machine',
};
