import { describe, expect, it } from 'vitest';
import { parseAiLabel, reviewFlags } from './content-check';

describe('the automatic content check', () => {
  it('reads the label from a model reply', () => {
    expect(parseAiLabel('ok')).toBe('ok');
    expect(parseAiLabel('Label: OK.')).toBe('ok');
    expect(parseAiLabel('medical_claim')).toBe('medical_claim');
    expect(parseAiLabel('Medical claim')).toBe('medical_claim');
    expect(parseAiLabel('self-harm')).toBe('self_harm');
    expect(parseAiLabel('EATING DISORDER')).toBe('eating_disorder');
    expect(parseAiLabel('okay then')).toBeNull();
    expect(parseAiLabel('')).toBeNull();
  });

  it('shows flags for the review queue: AI, rules, reports, new creator', () => {
    expect(reviewFlags([])).toEqual([]);
    expect(reviewFlags(['detox', 'ai:dangerous', 'something_new'], { openReports: 3, newMember: true })).toEqual([
      { source: 'ai', label: 'Dangerous activity' },
      { source: 'rules', label: 'Detox' },
      { source: 'rules', label: 'something new' },
      { source: 'reports', label: '3 open reports' },
      { source: 'new_member', label: 'New creator: fewer than 3 reels in Explore' },
    ]);
    expect(reviewFlags(['ai:unknown'], { openReports: 1 })).toEqual([{ source: 'reports', label: '1 open report' }]);
  });
});
