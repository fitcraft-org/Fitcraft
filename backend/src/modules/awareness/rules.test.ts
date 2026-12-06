import { normaliseConcern } from '@fitcraft/shared';
import { describe, expect, it } from 'vitest';
import { DEMO_AWARENESS_TOPICS } from '../../db/seed/demo-awareness';
import { concernWords, editDistance, featureConference, matchConcern, similarity, stem, suggestTopics, type TopicTerms } from './rules';

/** The demo topics as the database stores them: aliases normalised, all popular, in order. */
const TOPICS: TopicTerms[] = DEMO_AWARENESS_TOPICS.map((t, i) => ({
  slug: t.slug,
  title: t.title,
  aliases: [...new Set(t.aliases.map(normaliseConcern))],
  popular: true,
  position: i + 1,
}));

const match = (q: string) => matchConcern(q, TOPICS)?.slug ?? null;

describe('normalising a concern', () => {
  it('spelling, case, spaces and punctuation all meet the same alias', () => {
    for (const q of ['Hairfall', 'hair fall', 'HAIR-FALL!', '  hair   fall  ', 'Háir fáll']) expect(normaliseConcern(q)).toBe('hairfall');
    expect(normaliseConcern("can't sleep")).toBe(normaliseConcern('cant sleep'));
  });

  it('keeps the words apart for word matching', () => {
    expect(concernWords("My hair is FALLING, can't stop it!")).toEqual(['my', 'hair', 'is', 'falling', 'cant', 'stop', 'it']);
    expect(concernWords('My hair is falling').join('')).toBe(normaliseConcern('My hair is falling'));
  });

  it('stems lightly, enough to meet stored aliases', () => {
    expect(['falling', 'falls', 'bloated', 'bloating', 'thinning', 'baldness', 'pains', 'sleeping', 'stressed'].map(stem)).toEqual([
      'fall',
      'fall',
      'bloat',
      'bloat',
      'thin',
      'bald',
      'pain',
      'sleep',
      'stress',
    ]);
    expect(stem('gut')).toBe('gut');
    expect(stem('loss')).toBe('loss');
  });
});

describe('matching a concern to a topic', () => {
  it('Hairfall, hair fall, HAIR LOSS and "my hair is falling" all reach hair fall', () => {
    for (const q of ['Hairfall', 'hair fall', 'HAIR LOSS', 'my hair is falling', 'losing hair', 'Baldness']) expect(match(q), q).toBe('hair-fall');
  });

  it('accepts an alias inside the query, and the query (4+ letters) inside an alias', () => {
    expect(match('hair fall after covid')).toBe('hair-fall');
    expect(match('sleepless nights')).toBe('sleep');
    expect(match('bloating after dinner')).toBe('gut-health');
    expect(match('lower back pain at work')).toBe('back-pain');
    expect(match('insom')).toBe('sleep');
    expect(match('hairfal')).toBe('hair-fall');
    expect(match('sciat')).toBe('back-pain');
    // The concern mentioned first wins.
    expect(match('hair fall and poor sleep')).toBe('hair-fall');
    expect(match('poor sleep and hair fall')).toBe('sleep');
  });

  it('matches by words: an alias as a word, or two words of one topic', () => {
    expect(match("I can't sleep at night")).toBe('sleep');
    expect(match('my gut feels off')).toBe('gut-health');
    expect(match('feeling bloated')).toBe('gut-health');
    expect(match('my back hurts')).toBe('back-pain');
    expect(match('backaches')).toBe('back-pain');
    expect(match('falling hair')).toBe('hair-fall');
    expect(match('my hair is thinning')).toBe('hair-fall');
    expect(match('bald patches')).toBe('hair-fall');
  });

  it('does not stretch: short aliases must be whole words, and one shared word is not enough', () => {
    expect(match('feedback')).toBeNull();
    expect(match('gutka')).toBeNull();
    expect(match('hair dye')).toBeNull();
    expect(match('diabetes')).toBeNull();
    expect(match('a')).toBeNull();
    expect(match('???')).toBeNull();
  });

  it('breaks ties by popularity, then position', () => {
    const twins: TopicTerms[] = [
      { slug: 'b', title: 'B', aliases: ['knee'], popular: false, position: 1 },
      { slug: 'a', title: 'A', aliases: ['knee'], popular: true, position: 2 },
    ];
    expect(matchConcern('knee', twins)?.slug).toBe('a');
  });
});

describe('suggestions when nothing matches', () => {
  it('ranks by edit distance or a shared start, then fills with popular topics (up to 4)', () => {
    expect(editDistance('hairfall', 'hiarfall')).toBe(2);
    expect(similarity('hiarfal', 'hairfall')).toBeGreaterThan(0.5);
    expect(similarity('hairdye', 'hairfall')).toBeGreaterThan(0.5);
    expect(similarity('diabetes', 'sleep')).toBeLessThan(0.5);

    expect(match('hiar fal')).toBeNull();
    expect(suggestTopics('hiar fal', TOPICS)[0]).toEqual({ slug: 'hair-fall', title: 'Hair fall' });
    expect(suggestTopics('slep', TOPICS)[0]!.slug).toBe('sleep');
    expect(suggestTopics('hair dye', TOPICS)[0]!.slug).toBe('hair-fall');
  });

  it('falls back to the popular topics: the curated four lead', () => {
    const popular = ['hair-fall', 'sleep', 'gut-health', 'back-pain'];
    expect(suggestTopics('diabetes', TOPICS).map((s) => s.slug)).toEqual(popular);
    expect(suggestTopics('!!!', TOPICS).map((s) => s.slug)).toEqual(popular);
    expect(suggestTopics('posturre', TOPICS).map((s) => s.slug)).toEqual(['posture', ...popular.slice(0, 3)]);
    expect(suggestTopics('anything', [])).toEqual([]);
  });
});

describe('recent conferences and podcasts', () => {
  it('keeps newest first, with the newest conference featured in front', () => {
    const rows = [
      { id: 'p1', kind: 'podcast' as const },
      { id: 'c1', kind: 'conference' as const },
      { id: 'p2', kind: 'podcast' as const },
      { id: 'c2', kind: 'conference' as const },
    ];
    expect(featureConference(rows).map((r) => r.id)).toEqual(['c1', 'p1', 'p2', 'c2']);
    expect(featureConference(rows.slice(1)).map((r) => r.id)).toEqual(['c1', 'p2', 'c2']);
    expect(featureConference([{ id: 'p', kind: 'podcast' as const }]).map((r) => r.id)).toEqual(['p']);
  });
});
