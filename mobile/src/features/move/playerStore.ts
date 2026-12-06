import type { SessionDetail } from '@fitcraft/shared';
import { create } from 'zustand';

import { newIdempotencyKey } from '@/lib/idempotency';

export interface LoggedSet {
  exercise: string;
  setNo: number;
  reps?: number;
  weightKg?: number;
  durationSeconds?: number;
}

/**
 * Guided-player session state. Lives in a store so the completion screen can
 * read it and so a retry of the completion reuses the same idempotency key.
 */
interface PlayerState {
  sessionId: string | null;
  session: SessionDetail | null;
  startedAt: Date | null;
  /** Accumulated active time (excludes pauses). */
  activeMs: number;
  runningSince: number | null;
  stepIndex: number;
  sets: LoggedSet[];
  idempotencyKey: string | null;
  completedActivityId: string | null;

  start: (s: SessionDetail) => void;
  pause: () => void;
  resume: () => void;
  goTo: (i: number) => void;
  logSet: (s: LoggedSet) => void;
  removeSet: (exercise: string, setNo: number) => void;
  markCompleted: (activityId: string) => void;
  reset: () => void;
}

export const usePlayer = create<PlayerState>((set, get) => ({
  sessionId: null,
  session: null,
  startedAt: null,
  activeMs: 0,
  runningSince: null,
  stepIndex: 0,
  sets: [],
  idempotencyKey: null,
  completedActivityId: null,

  start: (s) => {
    if (get().sessionId === s.id && !get().completedActivityId) return; // resume the same session
    set({
      sessionId: s.id,
      session: s,
      startedAt: new Date(),
      activeMs: 0,
      runningSince: Date.now(),
      stepIndex: 0,
      sets: [],
      idempotencyKey: newIdempotencyKey(),
      completedActivityId: null,
    });
  },
  pause: () => {
    const { runningSince, activeMs } = get();
    if (runningSince == null) return;
    set({ activeMs: activeMs + (Date.now() - runningSince), runningSince: null });
  },
  resume: () => {
    if (get().runningSince != null) return;
    set({ runningSince: Date.now() });
  },
  goTo: (i) => set({ stepIndex: i }),
  logSet: (s) =>
    set((st) => ({
      sets: [...st.sets.filter((x) => !(x.exercise === s.exercise && x.setNo === s.setNo)), s].sort(
        (a, b) => a.exercise.localeCompare(b.exercise) || a.setNo - b.setNo,
      ),
    })),
  removeSet: (exercise, setNo) => set((st) => ({ sets: st.sets.filter((x) => !(x.exercise === exercise && x.setNo === setNo)) })),
  markCompleted: (activityId) => set({ completedActivityId: activityId }),
  reset: () =>
    set({
      sessionId: null,
      session: null,
      startedAt: null,
      activeMs: 0,
      runningSince: null,
      stepIndex: 0,
      sets: [],
      idempotencyKey: null,
      completedActivityId: null,
    }),
}));

export function playerElapsedMs(s: Pick<PlayerState, 'activeMs' | 'runningSince'>, now = Date.now()): number {
  return s.activeMs + (s.runningSince != null ? now - s.runningSince : 0);
}
