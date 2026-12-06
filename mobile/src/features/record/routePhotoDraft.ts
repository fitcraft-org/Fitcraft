import type { Sport } from '@fitcraft/shared';
import { Platform } from 'react-native';
import { create } from 'zustand';

import { deleteRoutePhoto, routePhotoExists, sweepRoutePhotos, type BackgroundPhoto } from '@/components/route-photo/actions';
import type { OverlayPlace, PhotoInput, TemplateKey } from '@/components/route-photo/model';
import Storage from '@/lib/kv';
import { outbox } from '@/lib/outbox';

/**
 * The route photo made on the save screen, before the activity exists on the
 * server. The save screen hands the creator the recording as it will be
 * saved (privacy-trimmed, the same numbers it shows); the creator hands back
 * a photo kept on the phone, which the outbox posts with the activity.
 */
export interface RoutePhotoDraft {
  recordingId: string;
  sport: Sport;
  title: string;
  /** ISO start time. */
  startedAt: string;
  timeZone: string;
  distanceM: number;
  movingSeconds: number;
  elapsedSeconds: number;
  avgSpeedMps: number | null;
  maxSpeedMps: number | null;
  elevationGainM: number | null;
  /** The phone's estimate, when there is one. */
  kcal: number | null;
  avgHr: number | null;
  /** Trimmed inside the member's privacy zones, as everyone else will see it. */
  polyline: string | null;
  hideMap: boolean;
}

/** What a photo shows, to tell when the activity has changed since it was made (null: that look doesn't draw it). */
export interface PhotoBasis {
  title: string | null;
  sport: Sport | null;
  distanceM: number;
  movingSeconds: number;
}

export interface AttachedRoutePhoto {
  /** A durable file (the app's documents), or the in-memory picture on the web. */
  uri: string;
  /** The post's words; the activity's title when left out. */
  caption?: string;
  /** The chosen look draws the route, so Hide map can't be on while it is attached. */
  showsRoute: boolean;
  basis: PhotoBasis;
}

/** The creator's choices, so Change opens on the same photo and look. */
export interface StudioChoices {
  photo: BackgroundPhoto | null;
  source: 'camera' | 'gallery' | 'none';
  template: TemplateKey;
  place: OverlayPlace;
  placeChosen: boolean;
}

/** The photo attached to the open recording, kept across a restart (one recording is open at a time). */
const KV_KEY = 'fitcraft.routePhoto.attached';
const persist = Platform.OS !== 'web';

function writeKv(recordingId: string, photo: AttachedRoutePhoto | null) {
  if (!persist) return;
  try {
    if (photo) Storage.setItemSync(KV_KEY, JSON.stringify({ recordingId, photo }));
    else Storage.removeItemSync(KV_KEY);
  } catch {
    // The photo still works for this session.
  }
}

function readKv(recordingId: string): AttachedRoutePhoto | null {
  if (!persist) return null;
  try {
    const raw = Storage.getItemSync(KV_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { recordingId?: string; photo?: AttachedRoutePhoto };
    return v.recordingId === recordingId && v.photo?.uri && routePhotoExists(v.photo.uri) ? v.photo : null;
  } catch {
    return null;
  }
}

interface DraftState {
  draft: RoutePhotoDraft | null;
  attached: Record<string, AttachedRoutePhoto>;
  studio: Record<string, StudioChoices>;
  /** Called by the save screen just before it opens the creator. */
  open: (d: RoutePhotoDraft) => void;
  /** "Use with this activity": replaces (and deletes) any earlier photo. */
  attach: (recordingId: string, photo: AttachedRoutePhoto) => void;
  /** Remove: the file goes too. */
  remove: (recordingId: string) => void;
  /** Saved: the outbox owns the file now, so it is forgotten here without deleting it. */
  handOver: (recordingId: string) => void;
  remember: (recordingId: string, choices: StudioChoices) => void;
  /** The save screen opened (again, perhaps after a restart): pick up the photo kept for this recording and tidy any others. */
  hydrate: (recordingId: string) => void;
}

export const useRoutePhotoDraft = create<DraftState>((set, get) => ({
  draft: null,
  attached: {},
  studio: {},
  open: (d) => set({ draft: d }),
  attach: (recordingId, photo) => {
    const before = get().attached[recordingId];
    if (before && before.uri !== photo.uri) deleteRoutePhoto(before.uri);
    writeKv(recordingId, photo);
    set((s) => ({ attached: { ...s.attached, [recordingId]: photo } }));
  },
  remove: (recordingId) => {
    deleteRoutePhoto(get().attached[recordingId]?.uri);
    writeKv(recordingId, null);
    set((s) => {
      const { [recordingId]: _gone, ...rest } = s.attached;
      const { [recordingId]: _choices, ...studio } = s.studio;
      return { attached: rest, studio };
    });
  },
  handOver: (recordingId) => {
    writeKv(recordingId, null);
    set((s) => {
      const { [recordingId]: _gone, ...rest } = s.attached;
      const { [recordingId]: _choices, ...studio } = s.studio;
      return { attached: rest, studio, draft: s.draft?.recordingId === recordingId ? null : s.draft };
    });
  },
  remember: (recordingId, choices) => set((s) => ({ studio: { ...s.studio, [recordingId]: choices } })),
  hydrate: (recordingId) => {
    const here = get().attached[recordingId] ?? readKv(recordingId);
    if (here && !get().attached[recordingId]) set((s) => ({ attached: { ...s.attached, [recordingId]: here } }));
    // Photos nothing points at any more (a recording discarded elsewhere, the app closed at the wrong moment).
    sweepRoutePhotos([...outbox.routePhotoUris(), ...(here ? [here.uri] : [])]);
  },
}));

/** The draft as photo input: the same shape an uploaded activity maps into. */
export function draftPhotoInput(d: RoutePhotoDraft): PhotoInput {
  return {
    title: d.title,
    sport: d.sport,
    startedAt: d.startedAt,
    timeZone: d.timeZone,
    distanceM: d.distanceM,
    movingSeconds: d.movingSeconds,
    elapsedSeconds: d.elapsedSeconds,
    avgSpeedMps: d.avgSpeedMps,
    elevationGainM: d.elevationGainM,
    avgHr: d.avgHr,
    kcal: d.kcal,
    kcalMeasured: false,
    polyline: d.polyline,
    hideMap: d.hideMap,
    gps: true,
  };
}

/**
 * What a look draws: only Big stats writes the title (and the sport under
 * it); Route only draws no numbers, so the sport's pace or speed doesn't
 * show. Every look draws the route or the numbers, which grow with more
 * recording. Without a look: everything, to compare against.
 */
export function photoBasis(d: Pick<RoutePhotoDraft, 'title' | 'sport' | 'distanceM' | 'movingSeconds'>, look?: TemplateKey): PhotoBasis {
  return { title: !look || look === 'stats' ? d.title : null, sport: look === 'route' ? null : d.sport, distanceM: d.distanceM, movingSeconds: d.movingSeconds };
}

/**
 * Why an attached photo no longer matches the activity, in plain words; null
 * when it still does. Only what the photo draws counts.
 */
export function staleReason(made: PhotoBasis, now: PhotoBasis): string | null {
  if (Math.abs(made.distanceM - now.distanceM) >= 10 || Math.abs(made.movingSeconds - now.movingSeconds) >= 5) return 'You recorded more after making this photo, so its numbers are out of date.';
  if (made.sport != null && made.sport !== now.sport) return 'You changed the sport after making this photo.';
  if (made.title != null && made.title.trim() !== (now.title ?? '').trim()) return 'You renamed the activity after making this photo, so it shows the old name.';
  return null;
}
