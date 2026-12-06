export interface TrackPoint {
  /** Unix epoch milliseconds. */
  t: number;
  lat: number;
  lng: number;
  /** Altitude in metres (GPS, barometric or DEM-corrected). */
  alt?: number | null;
  /** Horizontal accuracy in metres. */
  acc?: number | null;
  /** Heart rate in bpm. */
  hr?: number | null;
}

export interface LatLng {
  lat: number;
  lng: number;
}

export interface PrivacyZone extends LatLng {
  radiusM: number;
}

export interface Split {
  /** 1-based split index. */
  index: number;
  distanceM: number;
  movingSeconds: number;
  /** Seconds per kilometre over this split. */
  paceSecPerKm: number;
  elevationDeltaM: number;
  avgHr: number | null;
}

export interface BestEffort {
  distanceM: number;
  seconds: number;
  /** Index range into the processed track. */
  startIndex: number;
  endIndex: number;
}

export interface TrackSummary {
  distanceM: number;
  elapsedSeconds: number;
  movingSeconds: number;
  elevationGainM: number;
  elevationLossM: number;
  avgSpeedMps: number;
  maxSpeedMps: number;
  avgHr: number | null;
  maxHr: number | null;
  splits: Split[];
  bestEfforts: BestEffort[];
  /** Encoded polyline (precision 5) of the simplified, privacy-trimmed route. */
  polyline: string;
  /** Points kept after quality filtering. */
  pointsKept: number;
  /** Points rejected as inaccurate or physically impossible. */
  pointsRejected: number;
}
