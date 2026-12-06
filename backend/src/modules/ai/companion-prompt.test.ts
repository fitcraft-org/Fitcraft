import { KCAL_PER_BURN_CREDIT } from '@fitcraft/shared';
import { describe, expect, it } from 'vitest';
import { COMPANION_SYSTEM_PROMPT } from './companion-tools';
import { checkGrounding } from './grounding';
import { toPlainText } from './plain-text';

/**
 * Regressions from the first live Intelligence eval (2026-11-22): replies
 * reached the member with raw Markdown, and the companion didn't know the
 * FitCraft rules it is asked about (BurnCredits, marathons, the Vault,
 * experts), so it said "I don't have a conversion rate" or "FitCraft is a
 * fitness and food-tracking app".
 */

describe('plain-text replies', () => {
  it('removes Markdown the app would show as symbols, keeping words, numbers and "- " lists', () => {
    expect(toPlainText('You did **4 walks** this week (16–22 Nov):\n\n- 22 Nov — 34 min, 2.8 km (GPS)')).toBe('You did 4 walks this week (16–22 Nov):\n\n- 22 Nov — 34 min, 2.8 km (GPS)');
    expect(toPlainText('**Suggested activity plan (3 sessions):**\n- **Mon 23 Nov:** 35 min')).toBe('Suggested activity plan (3 sessions):\n- Mon 23 Nov: 35 min');
    expect(toPlainText('## This week\n* 4 walks\n* __139__ minutes, `11.6 km`, *about* right')).toBe('This week\n- 4 walks\n- 139 minutes, 11.6 km, about right');
  });

  it('leaves plain text, maths and snake_case alone', () => {
    for (const s of ['2 * 3 = 6', 'Walk 4 days a week.', 'get_day_summary', '5*4 is 20', 'Rate it 1–5 *']) expect(toPlainText(s)).toBe(s);
  });
});

describe('the companion prompt', () => {
  it('states the FitCraft rules it is asked about, from the shared constants', () => {
    expect(COMPANION_SYSTEM_PROMPT).toContain(`1 BurnCredit = ${KCAL_PER_BURN_CREDIT} kcal of verified active energy`);
    expect(COMPANION_SYSTEM_PROMPT).toMatch(/free ones included, need an eligible FitCraft Sneakers NFT/);
    expect(COMPANION_SYSTEM_PROMPT).toMatch(/only in the Vault, where the member chooses the price and confirms/);
    expect(COMPANION_SYSTEM_PROMPT).toMatch(/request to a verified FitCraft expert/);
    expect(COMPANION_SYSTEM_PROMPT).toMatch(/no Markdown/);
    expect(COMPANION_SYSTEM_PROMPT).not.toMatch(/a fitness and food-tracking app/);
  });

  it('lets a correct BurnCredit answer pass the grounding check', () => {
    const reply = `1 BurnCredit is ${KCAL_PER_BURN_CREDIT} kcal of verified active energy, and only the verification decides what is credited.`;
    expect(checkGrounding(reply, [COMPANION_SYSTEM_PROMPT, 'My watch says I burned 900 kcal.']).ok).toBe(true);
  });
});
