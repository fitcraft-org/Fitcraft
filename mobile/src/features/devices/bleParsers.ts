/**
 * Decoders for the standard Bluetooth fitness profiles (Bluetooth SIG GATT
 * specifications). Pure functions over raw bytes, so they can be tested
 * without a device. Values a packet doesn't carry come back undefined.
 */

/** 16-bit service UUIDs FitCraft looks for, in full 128-bit form. */
const uuid16 = (short: string) => `0000${short}-0000-1000-8000-00805f9b34fb`;

export const SERVICES = {
  heartRate: uuid16('180d'),
  runningSpeedCadence: uuid16('1814'),
  cyclingSpeedCadence: uuid16('1816'),
  cyclingPower: uuid16('1818'),
  fitnessMachine: uuid16('1826'),
} as const;

export const CHARACTERISTICS = {
  heartRateMeasurement: uuid16('2a37'),
  rscMeasurement: uuid16('2a53'),
  cscMeasurement: uuid16('2a5b'),
  cyclingPowerMeasurement: uuid16('2a63'),
  treadmillData: uuid16('2acd'),
  rowerData: uuid16('2ad1'),
  indoorBikeData: uuid16('2ad2'),
  crossTrainerData: uuid16('2ace'),
} as const;

export type SensorKind = 'heart_rate' | 'foot_pod' | 'bike_sensor' | 'power_meter' | 'treadmill' | 'bike_trainer' | 'rower' | 'cross_trainer' | 'fitness_machine';

/** What a device is, from the services it advertises. */
export function kindFromServices(serviceUuids: readonly string[] | null | undefined): SensorKind | null {
  const s = new Set((serviceUuids ?? []).map((u) => u.toLowerCase()));
  if (s.has(SERVICES.fitnessMachine)) return 'fitness_machine';
  if (s.has(SERVICES.cyclingPower)) return 'power_meter';
  if (s.has(SERVICES.cyclingSpeedCadence)) return 'bike_sensor';
  if (s.has(SERVICES.runningSpeedCadence)) return 'foot_pod';
  if (s.has(SERVICES.heartRate)) return 'heart_rate';
  return null;
}

export interface Reading {
  heartRate?: number;
  /** m/s */
  speed?: number;
  /** steps or revolutions per minute */
  cadence?: number;
  /** watts */
  power?: number;
  /** metres since the device started counting */
  distance?: number;
  /** kcal reported by a machine */
  energy?: number;
}

class Bytes {
  private o = 0;
  constructor(private readonly b: Uint8Array) {}
  get remaining() {
    return this.b.length - this.o;
  }
  u8() {
    return this.b[this.o++] ?? 0;
  }
  u16() {
    const v = (this.b[this.o] ?? 0) | ((this.b[this.o + 1] ?? 0) << 8);
    this.o += 2;
    return v;
  }
  s16() {
    const v = this.u16();
    return v & 0x8000 ? v - 0x10000 : v;
  }
  u24() {
    const v = (this.b[this.o] ?? 0) | ((this.b[this.o + 1] ?? 0) << 8) | ((this.b[this.o + 2] ?? 0) << 16);
    this.o += 3;
    return v;
  }
  u32() {
    const v = this.u16() + this.u16() * 0x10000;
    return v;
  }
  skip(n: number) {
    this.o += n;
  }
}

/** Heart Rate Measurement (0x2A37). */
export function parseHeartRate(b: Uint8Array): Reading {
  const r = new Bytes(b);
  const flags = r.u8();
  const bpm = flags & 0x01 ? r.u16() : r.u8();
  return bpm > 0 ? { heartRate: bpm } : {};
}

/** RSC Measurement (0x2A53): speed in 1/256 m/s, cadence in steps/min. */
export function parseRsc(b: Uint8Array): Reading {
  const r = new Bytes(b);
  const flags = r.u8();
  const out: Reading = { speed: r.u16() / 256, cadence: r.u8() };
  if (flags & 0x01) r.skip(2); // stride length
  if (flags & 0x02 && r.remaining >= 4) out.distance = r.u32() / 10;
  return out;
}

/** Cycling Power Measurement (0x2A63): instantaneous power is always present. */
export function parseCyclingPower(b: Uint8Array): Reading {
  const r = new Bytes(b);
  r.u16(); // flags
  return { power: r.s16() };
}

/** Treadmill Data (0x2ACD), Fitness Machine Service. */
export function parseTreadmill(b: Uint8Array): Reading {
  const r = new Bytes(b);
  const flags = r.u16();
  const out: Reading = {};
  if (!(flags & 0x0001)) out.speed = r.u16() / 100 / 3.6; // km/h × 100
  if (flags & 0x0002) r.skip(2); // average speed
  if (flags & 0x0004) out.distance = r.u24();
  if (flags & 0x0008) r.skip(4); // inclination + ramp angle
  if (flags & 0x0010) r.skip(4); // elevation gain
  if (flags & 0x0020) r.skip(1); // instantaneous pace
  if (flags & 0x0040) r.skip(1); // average pace
  if (flags & 0x0080) {
    out.energy = r.u16();
    r.skip(3);
  }
  if (flags & 0x0100) out.heartRate = r.u8() || undefined;
  return out;
}

/** Indoor Bike Data (0x2AD2), Fitness Machine Service. */
export function parseIndoorBike(b: Uint8Array): Reading {
  const r = new Bytes(b);
  const flags = r.u16();
  const out: Reading = {};
  if (!(flags & 0x0001)) out.speed = r.u16() / 100 / 3.6;
  if (flags & 0x0002) r.skip(2); // average speed
  if (flags & 0x0004) out.cadence = r.u16() / 2;
  if (flags & 0x0008) r.skip(2); // average cadence
  if (flags & 0x0010) out.distance = r.u24();
  if (flags & 0x0020) r.skip(2); // resistance
  if (flags & 0x0040) out.power = r.s16();
  if (flags & 0x0080) r.skip(2); // average power
  if (flags & 0x0100) {
    out.energy = r.u16();
    r.skip(3);
  }
  if (flags & 0x0200) out.heartRate = r.u8() || undefined;
  return out;
}

/** Rower Data (0x2AD1), Fitness Machine Service. */
export function parseRower(b: Uint8Array): Reading {
  const r = new Bytes(b);
  const flags = r.u16();
  const out: Reading = {};
  if (!(flags & 0x0001)) {
    out.cadence = r.u8() / 2; // strokes/min
    r.skip(2); // stroke count
  }
  if (flags & 0x0002) r.skip(1); // average stroke rate
  if (flags & 0x0004) out.distance = r.u24();
  if (flags & 0x0008) r.skip(2); // instantaneous pace
  if (flags & 0x0010) r.skip(2); // average pace
  if (flags & 0x0020) out.power = r.s16();
  if (flags & 0x0040) r.skip(2); // average power
  if (flags & 0x0080) r.skip(2); // resistance
  if (flags & 0x0100) {
    out.energy = r.u16();
    r.skip(3);
  }
  if (flags & 0x0200) out.heartRate = r.u8() || undefined;
  return out;
}

/** Base64 (as ble-plx delivers values) to bytes, without a Buffer polyfill. */
export function base64ToBytes(b64: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, '');
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of clean) {
    buffer = (buffer << 6) | alphabet.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  return Uint8Array.from(out);
}
