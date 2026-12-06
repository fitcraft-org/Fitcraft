import type { TrackPoint } from './types';

/**
 * Constant-velocity Kalman filter with a Rauch–Tung–Striebel backward pass.
 *
 * Positions are projected to a local tangent plane in metres; each axis keeps a
 * [position, velocity] state. Fixes are weighted by their reported accuracy and
 * the model allows accelerations of about `accelStdMps2`. The backward pass uses
 * future fixes too, which is right for a finished track (live display can use
 * the forward pass only).
 *
 * This removes GPS jitter, which otherwise inflates distance — badly so at walking pace.
 */
export function kalmanSmooth(points: readonly TrackPoint[], accelStdMps2: number): TrackPoint[] {
  const n = points.length;
  if (n < 3) return points.map((p) => ({ ...p }));

  const lat0 = points[0]!.lat;
  const lng0 = points[0]!.lng;
  const mPerDegLat = 111_320;
  const mPerDegLng = 111_320 * Math.cos((lat0 * Math.PI) / 180);

  const xs = points.map((p) => (p.lng - lng0) * mPerDegLng);
  const ys = points.map((p) => (p.lat - lat0) * mPerDegLat);
  const variances = points.map((p) => Math.max(p.acc ?? 10, 1) ** 2);
  const times = points.map((p) => p.t / 1000);
  const q = accelStdMps2 ** 2;

  const sx = smoothAxis(xs, variances, times, q);
  const sy = smoothAxis(ys, variances, times, q);

  return points.map((p, i) => ({
    ...p,
    lat: lat0 + sy[i]! / mPerDegLat,
    lng: lng0 + sx[i]! / mPerDegLng,
  }));
}

/** 2×2 symmetric covariance stored as [a, b, d] for [[a, b], [b, d]]. */
type Cov = [number, number, number];

function smoothAxis(z: number[], r: number[], t: number[], q: number): number[] {
  const n = z.length;
  const xf: [number, number][] = new Array(n); // filtered state
  const pf: Cov[] = new Array(n); // filtered covariance
  const xp: [number, number][] = new Array(n); // predicted state
  const pp: Cov[] = new Array(n); // predicted covariance

  xf[0] = [z[0]!, 0];
  pf[0] = [r[0]!, 0, 25]; // velocity unknown: ±5 m/s
  xp[0] = xf[0];
  pp[0] = pf[0];

  for (let k = 1; k < n; k++) {
    const dt = Math.max(t[k]! - t[k - 1]!, 1e-3);
    const [x, v] = xf[k - 1]!;
    const [a, b, d] = pf[k - 1]!;

    // Predict: F = [[1, dt], [0, 1]], Q from white-noise acceleration.
    const px: [number, number] = [x + v * dt, v];
    const pa = a + 2 * dt * b + dt * dt * d + (q * dt ** 4) / 4;
    const pb = b + dt * d + (q * dt ** 3) / 2;
    const pd = d + q * dt * dt;
    xp[k] = px;
    pp[k] = [pa, pb, pd];

    // Update with H = [1, 0].
    const s = pa + r[k]!;
    const k0 = pa / s;
    const k1 = pb / s;
    const innov = z[k]! - px[0];
    xf[k] = [px[0] + k0 * innov, px[1] + k1 * innov];
    pf[k] = [(1 - k0) * pa, (1 - k0) * pb, pd - k1 * pb];
  }

  // RTS backward pass.
  const xs: [number, number][] = new Array(n);
  xs[n - 1] = xf[n - 1]!;

  for (let k = n - 2; k >= 0; k--) {
    const dt = Math.max(t[k + 1]! - t[k]!, 1e-3);
    const [a, b, d] = pf[k]!;
    const [pa, pb, pd] = pp[k + 1]!;

    // C = P_f · Fᵀ · P_p⁻¹
    const det = pa * pd - pb * pb;
    if (Math.abs(det) < 1e-12) {
      xs[k] = xf[k]!;
      continue;
    }
    const inv: Cov = [pd / det, -pb / det, pa / det];
    // P_f · Fᵀ = [[a + b·dt, b], [b + d·dt, d]]
    const m00 = a + b * dt;
    const m01 = b;
    const m10 = b + d * dt;
    const m11 = d;
    const c00 = m00 * inv[0] + m01 * inv[1];
    const c01 = m00 * inv[1] + m01 * inv[2];
    const c10 = m10 * inv[0] + m11 * inv[1];
    const c11 = m10 * inv[1] + m11 * inv[2];

    const dx0 = xs[k + 1]![0] - xp[k + 1]![0];
    const dx1 = xs[k + 1]![1] - xp[k + 1]![1];
    xs[k] = [xf[k]![0] + c00 * dx0 + c01 * dx1, xf[k]![1] + c10 * dx0 + c11 * dx1];
  }

  return xs.map((s) => s[0]);
}
