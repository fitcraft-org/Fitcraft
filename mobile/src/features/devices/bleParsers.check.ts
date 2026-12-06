// Self-check for the Bluetooth decoders: `npx tsx src/features/devices/bleParsers.check.ts`.
import { base64ToBytes, kindFromServices, parseCyclingPower, parseHeartRate, parseIndoorBike, parseRower, parseRsc, parseTreadmill, SERVICES } from './bleParsers';

const assert = {
  equal(a: unknown, b: unknown) {
    if (a !== b) throw new Error(`expected ${String(b)}, got ${String(a)}`);
  },
  deepEqual(a: unknown, b: unknown) {
    if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
  },
  ok(v: unknown) {
    if (!v) throw new Error('expected a truthy value');
  },
};
const u = (...b: number[]) => Uint8Array.from(b);
assert.deepEqual(parseHeartRate(u(0x00, 72)), { heartRate: 72 });
assert.deepEqual(parseHeartRate(u(0x01, 0x96, 0x00)), { heartRate: 150 });
assert.deepEqual(parseHeartRate(base64ToBytes('AEg=')), { heartRate: 72 });
const rsc = parseRsc(u(0x02, 0x00, 0x03, 170, 0x10, 0x27, 0x00, 0x00));
assert.equal(rsc.speed, 3);
assert.equal(rsc.cadence, 170);
assert.equal(rsc.distance, 1000);
const tm = parseTreadmill(u(0x04, 0x00, 0xe8, 0x03, 0xdc, 0x05, 0x00));
assert.ok(Math.abs(tm.speed! - 10 / 3.6) < 1e-9);
assert.equal(tm.distance, 1500);
const bike = parseIndoorBike(u(0x44, 0x00, 0xc4, 0x09, 0xb4, 0x00, 0xc8, 0x00));
assert.ok(Math.abs(bike.speed! - 25 / 3.6) < 1e-9);
assert.equal(bike.cadence, 90);
assert.equal(bike.power, 200);
assert.deepEqual(parseCyclingPower(u(0x00, 0x00, 0xfa, 0x00)), { power: 250 });
const row = parseRower(u(0x24, 0x00, 56, 0x0a, 0x00, 0xf4, 0x01, 0x00, 0x96, 0x00));
assert.equal(row.cadence, 28);
assert.equal(row.distance, 500);
assert.equal(row.power, 150);
assert.equal(kindFromServices([SERVICES.heartRate]), 'heart_rate');
assert.equal(kindFromServices([SERVICES.fitnessMachine, SERVICES.heartRate]), 'fitness_machine');
assert.equal(kindFromServices(['0000feaa-0000-1000-8000-00805f9b34fb']), null);
console.log('bluetooth decoders ok');
