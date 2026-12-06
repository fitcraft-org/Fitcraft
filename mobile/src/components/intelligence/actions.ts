import type { InsightAction } from '@fitcraft/shared';
import type { useRouter } from 'expo-router';

type Router = ReturnType<typeof useRouter>;

/**
 * Where an Intelligence action leads. Every action opens a real screen or a
 * confirmation step; nothing is changed, posted or spent from here.
 */
export function runIntelAction(
  router: Router,
  action: InsightAction,
  opts: { insightId?: string | null; ruleKey?: string | null; onLogSleep?: () => void; onRecords?: () => void } = {},
) {
  const id = action.targetId;
  switch (action.type) {
    case 'OPEN_PLAN_BUILDER':
      return router.push({ pathname: '/intelligence', params: { plan: '1', ...(opts.insightId ? { insight: opts.insightId } : {}) } });
    case 'OPEN_ACTIVITY_TRACKER':
      return router.push('/progress');
    case 'START_RECORDING':
      return router.push('/record');
    case 'OPEN_CLUB_TODAY':
      return router.push(id ? `/enrolment/${id}` : '/clubs');
    case 'OPEN_GOALS':
    case 'SET_FIRST_GOAL':
      return router.push('/progress');
    case 'LOG_FOOD':
    case 'LOG_WATER':
      return router.push('/track');
    case 'LOG_SLEEP':
      return opts.onLogSleep ? opts.onLogSleep() : router.push({ pathname: '/intelligence', params: { sleep: '1' } });
    case 'OPEN_CHALLENGE':
      // Your own challenge: targetId is your run. A FitCraft challenge: its slug.
      if (id && opts.ruleKey === 'personal_challenge') return router.push(`/challenges/my/${id}`);
      return router.push(id ? `/challenges/${id}` : '/challenges');
    case 'OPEN_RECORDS':
      return opts.onRecords ? opts.onRecords() : router.push('/you');
    case 'OPEN_INTELLIGENCE':
    default:
      return router.push(opts.insightId ? { pathname: '/intelligence', params: { insight: opts.insightId } } : '/intelligence');
  }
}
