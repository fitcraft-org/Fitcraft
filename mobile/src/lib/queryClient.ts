import { QueryClient, focusManager, onlineManager } from '@tanstack/react-query';
import { AppState, type AppStateStatus } from 'react-native';

import { ApiError } from './api';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 10 * 60_000,
      retry: (failureCount, error) => {
        // Client errors will not fix themselves; retry only transient failures.
        if (error instanceof ApiError && !error.isRetryable) return false;
        return failureCount < 2;
      },
    },
    mutations: {
      retry: false,
    },
  },
});

// Refetch stale queries when the app returns to the foreground.
AppState.addEventListener('change', (status: AppStateStatus) => {
  focusManager.setFocused(status === 'active');
});

// Without a network-state library we assume online; failed requests surface as errors with retry.
onlineManager.setOnline(true);

export const qk = {
  me: ['me'] as const,
  journey: ['me', 'journey'] as const,
  privacyZones: ['me', 'privacy-zones'] as const,
  expertRequests: ['me', 'expert-requests'] as const,
  handleAvailable: (h: string) => ['me', 'handle-available', h] as const,
  feed: ['feed'] as const,
  post: (id: string) => ['post', id] as const,
  comments: (id: string) => ['post', id, 'comments'] as const,
  notifications: ['notifications'] as const,
  activity: (id: string) => ['activity', id] as const,
  myActivities: ['activities', 'mine'] as const,
  userActivities: (userId: string) => ['activities', 'user', userId] as const,
  user: (handle: string) => ['user', handle] as const,
  sessions: (filters: object) => ['sessions', filters] as const,
  session: (id: string) => ['session', id] as const,
  day: (date: string) => ['day', date] as const,
  foodSearch: (q: string) => ['foods', 'search', q] as const,
  recentFoods: ['foods', 'recent'] as const,
  aiStatus: ['ai', 'status'] as const,
  conversation: (id: string) => ['ai', 'conversation', id] as const,
  clubs: ['clubs'] as const,
  club: (slug: string) => ['club', slug] as const,
  clubPosts: (slug: string) => ['club', slug, 'posts'] as const,
  enrolmentToday: (id: string) => ['enrolment', id, 'today'] as const,
  milestones: (id: string) => ['enrolment', id, 'milestones'] as const,
  challenges: ['challenges'] as const,
  challenge: (slug: string) => ['challenge', slug] as const,
  experts: (filters: object) => ['experts', filters] as const,
  expert: (id: string) => ['expert', id] as const,
};
