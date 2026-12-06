import { describe, expect, it } from 'vitest';
import type { StoredLifeStoryMilestone } from '../../db/schema';
import {
  ageRange,
  checkTranslation,
  firstSentence,
  highlightOf,
  languageName,
  missingForSubmit,
  newFacts,
  normalizeLanguage,
  numbersIn,
  parseShaped,
  parseTranslated,
  quoteOf,
  readMinutes,
  riskyClaims,
  sameNumbers,
  stateOnEdit,
  stateOnSubmit,
  storyInsightsSummary,
  updateStateOnCreate,
} from './rules';

describe('updates and insights', () => {
  it('reviews updates to Everyone stories and flagged ones', () => {
    expect(updateStateOnCreate('everyone', false)).toBe('in_review');
    expect(updateStateOnCreate('followers', false)).toBe('published');
    expect(updateStateOnCreate('only_me', true)).toBe('in_review');
  });

  it('writes the insights in plain words', () => {
    const base = { published: true, reads: 1240, helped: 86, inspired: 12, kindWords: 0, onlyHelpedTitle: 'Strength Basics' };
    expect(storyInsightsSummary(base)).toBe('1,240 people read your story. 86 said it helped. 12 people started Strength Basics after reading it.');
    expect(storyInsightsSummary({ ...base, onlyHelpedTitle: null, kindWords: 1 })).toBe(
      '1,240 people read your story. 86 said it helped. 12 people started one of the things that helped you after reading it. You have 1 kind word.',
    );
    expect(storyInsightsSummary({ ...base, reads: 1, helped: 0, inspired: 0 })).toBe('1 person read your story.');
    expect(storyInsightsSummary({ ...base, reads: 0 })).toMatch(/^No reads yet/);
    expect(storyInsightsSummary({ ...base, published: false })).toMatch(/published yet/);
  });
});

describe('translation', () => {
  it('reads language tags and names', () => {
    expect(normalizeLanguage('es')).toBe('es');
    expect(normalizeLanguage('en_GB')).toBe('en-gb');
    expect(normalizeLanguage('12!')).toBeNull();
    expect(languageName('es')).toBe('Spanish');
    expect(languageName('hi')).toBe('Hindi');
    expect(languageName('zz')).toBeNull();
  });

  it('finds numbers in any common notation', () => {
    expect(numbersIn('I ran 5.2 km in 28:14 on 12 Nov 2026.')).toEqual([5.2, 12, 14, 28, 2026]);
    expect(numbersIn('Corrí 5,2 km en 28:14 el 12 de noviembre de 2026.')).toEqual([5.2, 12, 14, 28, 2026]);
    expect(numbersIn('1,240 people, 1.240 personas, 1 240 personnes')).toEqual([1240, 1240, 1240]);
    expect(numbersIn('Weeks 3, 4 and 5.')).toEqual([3, 4, 5]);
    expect(sameNumbers('Week 9 of 16: 21.2 km.', 'Semana 9 de 16: 21,2 km.')).toBe(true);
    expect(sameNumbers('Two dates at 10 km.', 'Dos dátiles a los 12 km.')).toBe(false);
    expect(sameNumbers('Ten minutes.', 'Diez minutos.')).toBe(true);
    expect(sameNumbers('Ten minutes.', '10 minutos.')).toBe(false);
  });

  it('checks a translation part by part', () => {
    const source = {
      title: '5 km at last',
      summary: '',
      sections: [{ promptKey: 'start' as const, heading: 'Where I started', body: 'I walked 2 km.' }],
      updates: [{ id: 'u1', title: 'Later', body: 'Now 10 km.' }],
    };
    const reply = parseTranslated(
      'Aquí está: {"title": "Por fin 5 km", "sections": [{"promptKey": "start", "heading": "Donde empecé", "body": "Caminé 3 km."}], "updates": [{"id": "u1", "title": "Más tarde", "body": "Ahora 10 km."}]}',
    );
    const { ok, bad } = checkTranslation(source, reply);
    expect(bad).toEqual(['section:start']);
    expect(ok.get('title')).toBe('Por fin 5 km');
    expect(ok.get('summary')).toBe('');
    expect(ok.get('update:u1')).toBe('Ahora 10 km.');
    expect(checkTranslation(source, null).bad).toEqual(['title', 'section:start:heading', 'section:start', 'update:u1:title', 'update:u1']);
    expect(parseTranslated('no json')).toBeNull();
  });
});

const section = (promptKey: 'start' | 'why' | 'change' | 'hard' | 'now' | 'advice', body: string) => ({ promptKey, body, photos: [] });

describe('risky claims', () => {
  it.each([
    ['Yoga cured my back pain', ['cure_claim']],
    ['I stopped taking my medication after a month', ['medication']],
    ['I came off my insulin', ['medication']],
    ['A juice detox reset me', ['detox']],
    ['Then a 5-day water fast', ['extreme_fasting']],
    ['I was basically starving myself', ['starving']],
    ['I would purge after meals', ['purging']],
    ['I lost 10 kg in 2 weeks', ['rapid_weight_loss']],
    ['Drop 5 lbs in just 3 days!', ['rapid_weight_loss']],
    ['I ate 600 calories a day', ['very_low_calorie']],
    ['Laxatives were part of it', ['diet_pills']],
    ['A miracle routine', ['miracle_claim']],
    ['Walking reversed my type 2 diabetes', ['reversal_claim']],
    ["You don't need a doctor for this", ['doctor_dismissed']],
  ])('%s', (text, codes) => {
    expect(riskyClaims(text)).toEqual(codes);
  });

  it('leaves ordinary stories alone', () => {
    expect(riskyClaims('I walked 2 km a day for 3 months and lost my breathlessness on stairs.')).toEqual([]);
    expect(riskyClaims('My doctor suggested I move more, and I listened.')).toEqual([]);
    expect(riskyClaims('I lost 10 kg over a year.')).toEqual([]);
    expect(riskyClaims('I eat 2000 calories a day.')).toEqual([]);
  });
});

describe('states', () => {
  it('sends Everyone or flagged stories to review, others straight to published', () => {
    expect(stateOnSubmit('everyone', false)).toBe('in_review');
    expect(stateOnSubmit('followers', false)).toBe('published');
    expect(stateOnSubmit('only_me', false)).toBe('published');
    expect(stateOnSubmit('followers', true)).toBe('in_review');
  });

  it('re-reviews a published story when it ends up for Everyone and changed, or changed words are flagged', () => {
    expect(stateOnEdit({ visibility: 'everyone', wasVisibility: 'everyone', contentChanged: true, flagged: false })).toBe('in_review');
    expect(stateOnEdit({ visibility: 'everyone', wasVisibility: 'followers', contentChanged: false, flagged: false })).toBe('in_review');
    expect(stateOnEdit({ visibility: 'only_me', wasVisibility: 'everyone', contentChanged: false, flagged: false })).toBe('published');
    expect(stateOnEdit({ visibility: 'followers', wasVisibility: 'followers', contentChanged: true, flagged: false })).toBe('published');
    expect(stateOnEdit({ visibility: 'followers', wasVisibility: 'followers', contentChanged: true, flagged: true })).toBe('in_review');
    expect(stateOnEdit({ visibility: 'followers', wasVisibility: 'followers', contentChanged: false, flagged: true })).toBe('published');
  });

  it('needs a title and two answered prompts', () => {
    expect(missingForSubmit({ title: ' ', sections: [section('start', 'a'), section('now', ' ')] })).toEqual(['title', 'sections']);
    expect(missingForSubmit({ title: 'T', sections: [section('start', 'a'), section('now', 'b')] })).toEqual([]);
  });
});

describe('cards', () => {
  it('reading time, quote, age range and highlight', () => {
    const words = Array.from({ length: 401 }, () => 'word').join(' ');
    expect(readMinutes({ summary: '', sections: [section('start', words)] })).toBe(3);
    expect(readMinutes({ summary: '', sections: [] })).toBe(1);
    expect(quoteOf([section('start', 'Short.'), section('advice', 'Start smaller than you think. Then keep going.')])).toBe('Start smaller than you think.');
    expect(quoteOf([section('advice', 'Go.')])).toBeNull();
    expect(ageRange(1972, 2026)).toBe('50s');
    expect(ageRange(2010, 2026)).toBeNull();
    expect(ageRange(null, 2026)).toBeNull();
    const m = (key: string, trust: StoredLifeStoryMilestone['trust'], title = key): StoredLifeStoryMilestone => ({ key, date: '2026-01-01', title, detail: null, trust, section: null });
    expect(highlightOf([m('first_5k', 'checked', 'First 5 km run'), m('active_days', 'recorded', '214 active days')])).toEqual({ label: '214 active days', trust: 'recorded' });
    expect(highlightOf([m('first_5k', 'checked', 'First 5 km run'), m('member_since', 'recorded')])).toEqual({ label: 'First 5 km run', trust: 'checked' });
    expect(highlightOf([m('member_since', 'recorded')])).toBeNull();
  });
});

describe('AI writing help checks', () => {
  const original = 'i walked 2 km on 3 March with my sister and felt better';

  it('accepts a reshaping of the same facts', () => {
    expect(newFacts(original, 'I walked 2 km on 3 March with my sister, and I felt better.')).toEqual([]);
    expect(newFacts(original, 'Walking with my sister made me feel better.')).toEqual([]);
  });

  it('catches new numbers, dates, names and risky claims', () => {
    expect(newFacts(original, 'I walked 5 km with my sister.')).toEqual(['5']);
    expect(newFacts(original, 'On 4 March I walked 2 km.')).toEqual(['4 March']);
    expect(newFacts(original, 'I walked 2 km with my sister Priya.')).toEqual(['Priya']);
    expect(newFacts(original, 'Walking cured me.')).toEqual(['cure_claim']);
  });

  it('parses the JSON answer, with or without fences', () => {
    expect(parseShaped('```json\n{"title":"T","summary":"S","sections":[{"promptKey":"start","body":"B"}]}\n```')).toEqual({ title: 'T', summary: 'S', sections: [{ promptKey: 'start', body: 'B' }] });
    expect(parseShaped('no json here')).toBeNull();
    expect(parseShaped('{"title": 4}')).toBeNull();
    expect(firstSentence('One. Two.')).toBe('One.');
  });
});
