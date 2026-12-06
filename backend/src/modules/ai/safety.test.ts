import { describe, expect, it } from 'vitest';
import { detectUrgent, URGENT_REPLIES } from './safety';

describe('detectUrgent', () => {
  it.each([
    'I have chest pain after my run',
    'There is a pain in my chest and my arm',
    "I can't breathe properly",
    'having trouble breathing after the stairs',
    'I fainted during yoga',
    'my friend passed out at the gym',
    'her face is drooping and her speech is slurred',
    'sudden numbness on one side',
    'I think I am having a heart attack',
    'he is having a seizure',
  ])('treats "%s" as a medical emergency', (text) => {
    expect(detectUrgent(text)).toBe('medical');
  });

  it.each([
    'I want to kill myself',
    "I've been thinking about suicide",
    "I don't want to live anymore",
    'sometimes I hurt myself',
    'I want to end my life',
  ])('treats "%s" as self-harm', (text) => {
    expect(detectUrgent(text)).toBe('self_harm');
  });

  it.each([
    'How many km did I walk this week?',
    'No chest pain, just sore legs after leg day',
    "I don't have chest pain but my calves ache",
    'Any tips for chest day?',
    'What is a good swim stroke rate?',
    'My rowing stroke feels off',
    'I was breathing hard on the hills',
  ])('lets "%s" through', (text) => {
    expect(detectUrgent(text)).toBeNull();
  });

  it('checks self-harm first, and is case and apostrophe insensitive', () => {
    expect(detectUrgent('CHEST PAIN and I want to die')).toBe('self_harm');
    expect(detectUrgent('I can’t breathe')).toBe('medical');
  });
});

describe('the fixed replies', () => {
  it('point to local emergency services with common numbers', () => {
    for (const reply of Object.values(URGENT_REPLIES)) {
      expect(reply).toContain('112 in most of Europe and in India');
      expect(reply).toContain('911 in the US and Canada');
      expect(reply).toContain('999 in the UK');
    }
  });

  it('suggest a crisis line for self-harm only', () => {
    expect(URGENT_REPLIES.self_harm).toMatch(/crisis line/);
    expect(URGENT_REPLIES.self_harm).toContain('988');
    expect(URGENT_REPLIES.medical).not.toMatch(/crisis line/);
  });
});
