import { SECTION_AUDIENCE, type ProfileInsights, type ProfilePrivacy, type SectionAudience } from '@fitcraft/shared';

/**
 * Section privacy for the profile (orbit, insights, records). Pure: the
 * services pass in the stored setting and the viewer's relationship.
 * A private account's own rule (approved followers only) is checked before
 * this and still applies on top.
 */

export const DEFAULT_PROFILE_PRIVACY: ProfilePrivacy = { orbit: 'everyone', insights: 'everyone', records: 'everyone' };

const isAudience = (v: unknown): v is SectionAudience => typeof v === 'string' && (SECTION_AUDIENCE as readonly string[]).includes(v);

/** The stored jsonb, read defensively: unknown or missing values fall back to `everyone`. */
export function normalizePrivacy(raw: unknown): ProfilePrivacy {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    orbit: isAudience(o.orbit) ? o.orbit : DEFAULT_PROFILE_PRIVACY.orbit,
    insights: isAudience(o.insights) ? o.insights : DEFAULT_PROFILE_PRIVACY.insights,
    records: isAudience(o.records) ? o.records : DEFAULT_PROFILE_PRIVACY.records,
  };
}

/** Whether a viewer may see a section: the owner always; others by its audience (`followers` = accepted followers). */
export function sectionVisible(audience: SectionAudience, viewer: { self: boolean; following: boolean }): boolean {
  if (viewer.self) return true;
  if (audience === 'everyone') return true;
  if (audience === 'followers') return viewer.following;
  return false;
}

export function hiddenSections(privacy: ProfilePrivacy, viewer: { self: boolean; following: boolean }): ProfileInsights['hidden'] {
  return {
    orbit: !sectionVisible(privacy.orbit, viewer),
    insights: !sectionVisible(privacy.insights, viewer),
    records: !sectionVisible(privacy.records, viewer),
  };
}

/**
 * Empties the hidden sections, never partly: orbit → all days false and a zero
 * streak; insights → zero momentum and lifetime, no rhythm, sport mix, top
 * sports, daily goal or versus; records → no records and every achievement unearned at 0.
 */
export function maskInsights(insights: ProfileInsights, hidden: ProfileInsights['hidden']): ProfileInsights {
  const out: ProfileInsights = { ...insights, hidden: { ...hidden } };
  if (hidden.orbit) {
    out.orbit = insights.orbit.map(() => false);
    out.streak = { current: 0, best: 0 };
  }
  if (hidden.insights) {
    out.momentum = { weekly: insights.momentum.weekly.map(() => 0), last28: 0, prev28: 0 };
    out.rhythm = null;
    out.sportMix = [];
    out.lifetime = { sessions: 0, minutes: 0, distanceKm: 0, firstOn: null };
    out.versus = null;
    out.topSports = [];
    out.goal = null;
  }
  if (hidden.records) {
    out.records = [];
    out.achievements = insights.achievements.map((a) => ({ ...a, earned: false, earnedOn: null, current: 0 }));
  }
  return out;
}
