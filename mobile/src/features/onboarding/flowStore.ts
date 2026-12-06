import type { Href } from 'expo-router';
import { create } from 'zustand';

/**
 * Keeps the onboarding stack mounted after POST /me/onboarding succeeds, so the
 * member still sees the consent and starter steps before the tabs appear.
 */
interface FlowState {
  inProgress: boolean;
  /** Where to go once the tabs are shown (e.g. a chosen starter session). */
  nextHref: Href | null;
  begin: () => void;
  finish: (next?: Href | null) => void;
  consumeNext: () => Href | null;
}

export const useOnboardingFlow = create<FlowState>((set, get) => ({
  inProgress: false,
  nextHref: null,
  begin: () => set({ inProgress: true }),
  finish: (next = null) => set({ inProgress: false, nextHref: next }),
  consumeNext: () => {
    const n = get().nextHref;
    if (n) set({ nextHref: null });
    return n;
  },
}));
