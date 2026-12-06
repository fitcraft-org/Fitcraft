/**
 * Elevation gain and loss with hysteresis. Raw altitude noise of a few metres
 * would otherwise accumulate into hundreds of metres of fake climbing.
 *
 * @param thresholdM minimum change before a climb or descent counts (3 m for DEM/barometer, 5–10 m for raw GPS)
 */
export function elevationGainLoss(
  altitudes: readonly (number | null | undefined)[],
  thresholdM = 4,
): { gain: number; loss: number } {
  let gain = 0;
  let loss = 0;
  let ref: number | null = null;

  for (const alt of altitudes) {
    if (alt == null || !Number.isFinite(alt)) continue;
    if (ref === null) {
      ref = alt;
      continue;
    }
    const delta = alt - ref;
    if (delta >= thresholdM) {
      gain += delta;
      ref = alt;
    } else if (delta <= -thresholdM) {
      loss += -delta;
      ref = alt;
    }
  }
  return { gain, loss };
}
