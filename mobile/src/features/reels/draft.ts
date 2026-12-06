import type { ReelNextStepType, ReelTopic, Visibility } from '@fitcraft/shared';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';

import Storage from '@/lib/kv';
import type { ReelVideoFile } from '@/lib/media';

/**
 * A reel kept as a draft when the composer is closed halfway. It stays on
 * this phone only (the video is the local file), one at a time. The web
 * preview keeps no drafts.
 */
export interface ReelDraft {
  video: ReelVideoFile;
  coverAt: number;
  caption: string;
  topics: ReelTopic[];
  visibility: Visibility;
  activityId: string | null;
  activityTitle: string | null;
  nextStep: { type: ReelNextStepType; id: string; title: string; kindLabel: string } | null;
  showStats: boolean;
  allowComments: boolean;
  /** The soft trim, in seconds of the file (absent in drafts from before trimming). */
  trim?: { start: number; end: number } | null;
  askFormCheck?: boolean;
  /** A form check on this reel (verified experts). */
  replyTo?: string | null;
  savedAt: string;
}

const KEY = 'fitcraft.reelDraft';
const GUIDELINES = 'fitcraft.reelGuidelinesSeen';

export const draftsSupported = Platform.OS !== 'web';

/** The saved draft, when its video file is still on the phone. */
export function readDraft(): ReelDraft | null {
  if (!draftsSupported) return null;
  try {
    const raw = Storage.getItemSync(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as ReelDraft;
    if (!d.video?.uri || !new File(d.video.uri).exists) {
      Storage.removeItemSync(KEY);
      return null;
    }
    return d;
  } catch {
    return null;
  }
}

export function saveDraft(d: Omit<ReelDraft, 'savedAt'>) {
  if (!draftsSupported) return;
  try {
    Storage.setItemSync(KEY, JSON.stringify({ ...d, savedAt: new Date().toISOString() }));
  } catch {
    // Not saved; nothing else to do.
  }
}

export function clearDraft() {
  try {
    Storage.removeItemSync(KEY);
  } catch {
    // Already gone.
  }
}

/** The one-time "Reel guidelines" screen. */
export function guidelinesSeen(): boolean {
  try {
    return Storage.getItemSync(GUIDELINES) === '1';
  } catch {
    return true;
  }
}

export function markGuidelinesSeen() {
  try {
    Storage.setItemSync(GUIDELINES, '1');
  } catch {
    // Shown again next time; harmless.
  }
}
