import {
  LIFE_STORY_PROMPTS,
  LIFE_STORY_THEME_LABEL,
  LIFE_STORY_THEMES,
  MILESTONE_TRUST_LABEL,
  type LifeStoryCandidates,
  type LifeStoryHelped,
  type LifeStoryMilestone,
  type LifeStoryPromptKey,
  type LifeStoryTheme,
  type ShapedLifeStory,
  type Visibility,
} from '@fitcraft/shared';
import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Switch, TextInput, View, type TextStyle } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { ACCENT, GlassCard, NeuButton, NeuSegment, TONE } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon, type IconName } from '@/components/Icon';
import { InlineMessage, PressableScale, Skeleton, Text } from '@/components/ui';
import { PHOTOS_MAX, type Draft, type DraftPhoto } from '@/features/life-stories/draft';
import { useTheme } from '@/theme';

import { HairlineList, milestoneDate, TILE, TrustLegend, TrustMark } from './Parts';

const noWebOutline: TextStyle | undefined = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as TextStyle) : undefined;

// ---------------------------------------------------------------- small pieces

export type SaveState = 'idle' | 'saving' | 'saved' | 'offline' | 'error';

const SAVE_ICON: Record<SaveState, IconName> = { idle: 'clock', saving: 'clock', saved: 'check', offline: 'info', error: 'refresh' };

/** "Step 2 of 6", the progress line and how saving is going. */
export function StepHeader({ step, of, save, autosave, onRetry }: { step: number; of: number; save: SaveState; autosave: boolean; onRetry: () => void }) {
  const t = useTheme();
  const words =
    save === 'saving'
      ? 'Saving…'
      : save === 'saved'
        ? 'Saved'
        : save === 'offline'
          ? "We'll save when you're back"
          : save === 'error'
            ? "Couldn't save. Try again"
            : autosave
              ? 'Saves as you write'
              : 'Kept here until you save';
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 24 }}>
        <Text style={{ flex: 1, fontSize: 14, lineHeight: 19, fontFamily: t.font.family.medium, color: INK.body }}>
          Step {step} of {of}
        </Text>
        <Pressable
          accessibilityRole={save === 'error' ? 'button' : 'text'}
          accessibilityLabel={words}
          accessibilityLiveRegion="polite"
          disabled={save !== 'error'}
          onPress={onRetry}
          hitSlop={10}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32 }}
        >
          {save === 'saving' ? <ActivityIndicator size="small" color={INK.meta} /> : <Icon name={SAVE_ICON[save]} size={13} color={save === 'error' ? t.colors.danger : INK.meta} />}
          <Text style={{ fontSize: 13, lineHeight: 17, color: save === 'error' ? t.colors.danger : INK.meta }}>{words}</Text>
        </Pressable>
      </View>
      <View style={{ height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
        <View style={{ height: 4, width: `${Math.round((step / of) * 100)}%`, borderRadius: 2, backgroundColor: ACCENT.ink }} />
      </View>
    </View>
  );
}

/** A screen title in the composer. */
export function StepTitle({ title, body }: { title: string; body?: string }) {
  const t = useTheme();
  return (
    <View style={{ gap: 8 }}>
      <Text accessibilityRole="header" style={{ fontSize: 28, lineHeight: 34, letterSpacing: -0.5, fontFamily: t.font.family.semibold, color: INK.title }}>
        {title}
      </Text>
      {body ? <Text style={{ fontSize: 16, lineHeight: 24, color: INK.body }}>{body}</Text> : null}
    </View>
  );
}

/** A tick box: white with a dark tick when chosen, an outline when not. */
function Tick({ on, disabled }: { on: boolean; disabled?: boolean }) {
  return (
    <View style={[styles.tick, on ? { backgroundColor: INK.title, borderColor: INK.title } : null, disabled ? { opacity: 0.4 } : null]}>
      {on ? <Icon name="check" size={14} color="#06121F" /> : null}
    </View>
  );
}

/** One row of a checklist. */
function CheckRow({ on, disabled, label, onPress, children }: { on: boolean; disabled?: boolean; label: string; onPress: () => void; children: ReactNode }) {
  return (
    <PressableScale accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: !!disabled }} accessibilityLabel={label} disabled={disabled} onPress={onPress} haptic="selection" scaleTo={0.985} style={{ minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 }}>
      <Tick on={on} disabled={disabled} />
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>{children}</View>
    </PressableScale>
  );
}

/** A labelled text field cut into the page, with a counter near the limit. */
export function Field({
  label,
  value,
  onChange,
  max,
  placeholder,
  multiline,
  error,
  hint,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  max: number;
  placeholder?: string;
  multiline?: boolean;
  error?: string | null;
  hint?: string;
  autoFocus?: boolean;
}) {
  const t = useTheme();
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={{ flex: 1, fontSize: 15, lineHeight: 20, fontFamily: t.font.family.medium, color: INK.title }}>{label}</Text>
        <Text style={{ fontSize: 13, lineHeight: 17, color: value.length > max * 0.9 ? INK.body : INK.meta, fontVariant: ['tabular-nums'] }}>
          {value.length}/{max}
        </Text>
      </View>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={INK.faint}
        maxLength={max}
        multiline={multiline}
        autoFocus={autoFocus}
        accessibilityLabel={label}
        accessibilityHint={error ?? hint}
        style={[styles.input, multiline ? { minHeight: 96, textAlignVertical: 'top', paddingTop: 14 } : null, error ? { borderColor: t.colors.danger } : null, { fontFamily: t.font.family.regular }, noWebOutline]}
      />
      {error ? (
        <Text accessibilityLiveRegion="polite" style={{ fontSize: 13, lineHeight: 18, color: t.colors.danger }}>
          {error}
        </Text>
      ) : hint ? (
        <Text style={{ fontSize: 13, lineHeight: 18, color: INK.meta }}>{hint}</Text>
      ) : null}
    </View>
  );
}

/** A switch row: words first, the switch on the right. */
export function SwitchRow({ label, body, value, onChange, disabled }: { label: string; body?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 56, opacity: disabled ? 0.55 : 1 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.title }}>{label}</Text>
        {body ? <Text style={{ fontSize: 13, lineHeight: 18, color: INK.meta }}>{body}</Text> : null}
      </View>
      <Switch
        accessibilityLabel={label}
        accessibilityHint={body}
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ false: 'rgba(255,255,255,0.16)', true: ACCENT.ink }}
        thumbColor="#F4F8FC"
        ios_backgroundColor="rgba(255,255,255,0.16)"
        {...(Platform.OS === 'web' ? { activeThumbColor: '#FFFFFF' } : null)}
      />
    </View>
  );
}

// ---------------------------------------------------------------- 1. intro

export function IntroStep() {
  const t = useTheme();
  const rows: { icon: IconName; text: string }[] = [
    { icon: 'lock', text: 'Nothing is published until you say so' },
    { icon: 'shield', text: 'Our team reads every story before it appears in Explore' },
    { icon: 'edit', text: 'You can edit or delete it any time' },
  ];
  return (
    <View style={{ gap: 28 }}>
      <StepTitle title="Tell your story" body="A real story is how moving changed something for you: where you started, what you changed, the hard days and where you are now. Your words, with the milestones FitCraft has recorded beside them." />
      <View style={{ gap: 6 }}>
        <SectionLabel title="What makes a good story" style={{ marginHorizontal: 2 }} />
        <Text style={{ fontSize: 15, lineHeight: 22, color: INK.body, marginHorizontal: 2 }}>
          Honest beats polished. Small changes count. Share what happened to you, not advice for others' health, and leave out numbers you'd rather keep private.
        </Text>
      </View>
      <HairlineList>
        {rows.map((r) => (
          <View key={r.text} style={{ minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10 }}>
            <View style={[styles.well, { backgroundColor: TONE.social.soft }]}>
              <Icon name={r.icon} size={18} color={TONE.social.ink} />
            </View>
            <Text style={{ flex: 1, fontSize: 16, lineHeight: 22, fontFamily: t.font.family.medium, color: INK.title }}>{r.text}</Text>
          </View>
        ))}
      </HairlineList>
    </View>
  );
}

// ---------------------------------------------------------------- 2. history

const HELPED_ICON: Record<LifeStoryHelped['type'], IconName> = { club: 'users', challenge: 'swords', personal_challenge: 'target', course: 'play', pact: 'handshake', marathon: 'trophy' };

export function HistoryStep({
  q,
  name,
  milestoneKeys,
  helpedKeys,
  onToggleMilestone,
  onToggleHelped,
  maxMilestones,
  maxHelped,
}: {
  q: { data: LifeStoryCandidates | undefined; isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown };
  name: string;
  milestoneKeys: string[];
  helpedKeys: string[];
  onToggleMilestone: (m: LifeStoryMilestone) => void;
  onToggleHelped: (key: string) => void;
  maxMilestones: number;
  maxHelped: number;
}) {
  const t = useTheme();
  const c = q.data;
  return (
    <View style={{ gap: 28 }}>
      <StepTitle title="We found these in your FitCraft history" body="Tick the ones that belong in your story. Each one says how it is known, so readers can trust it." />
      {q.isLoading ? (
        <View accessible accessibilityRole="progressbar" accessibilityLabel="Looking through your history" style={{ gap: 20 }}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <Skeleton width={24} height={24} radius={7} />
              <View style={{ flex: 1, gap: 8 }}>
                <Skeleton width="40%" height={13} />
                <Skeleton width="70%" height={16} />
              </View>
            </View>
          ))}
        </View>
      ) : q.isError || !c ? (
        <View style={{ gap: 12 }}>
          <InlineMessage tone="warning" text="Couldn't look through your history right now. You can still write your story and add milestones later." />
          <NeuButton label="Try again" icon="refresh" height={44} onPress={() => void q.refetch()} style={{ alignSelf: 'flex-start' }} />
        </View>
      ) : (
        <>
          <View style={{ gap: 6 }}>
            <SectionLabel title="Milestones" right={c.milestones.length ? `${milestoneKeys.length} of ${Math.min(maxMilestones, c.milestones.length)}` : undefined} style={{ marginHorizontal: 2 }} />
            {c.milestones.length ? (
              <>
                <HairlineList>
                  {c.milestones.map((m) => {
                    const on = milestoneKeys.includes(m.key);
                    const full = !on && milestoneKeys.length >= maxMilestones;
                    return (
                      <CheckRow key={m.key} on={on} disabled={full} label={`${milestoneDate(m.date)}. ${m.title}${m.detail ? `. ${m.detail}` : ''}. ${MILESTONE_TRUST_LABEL[m.trust]}`} onPress={() => onToggleMilestone(m)}>
                        <Text style={{ fontSize: 13, lineHeight: 17, color: INK.meta, fontVariant: ['tabular-nums'] }}>{milestoneDate(m.date)}</Text>
                        <Text style={{ fontSize: 16, lineHeight: 22, fontFamily: t.font.family.medium, color: INK.title }}>{m.title}</Text>
                        {m.detail ? <Text style={{ fontSize: 14, lineHeight: 19, color: INK.muted }}>{m.detail}</Text> : null}
                        <TrustMark trust={m.trust} />
                      </CheckRow>
                    );
                  })}
                </HairlineList>
                {milestoneKeys.length >= maxMilestones ? <Text style={{ fontSize: 13, lineHeight: 18, color: INK.meta }}>Up to {maxMilestones} milestones. Untick one to choose another.</Text> : null}
                <TrustLegend name={name} />
              </>
            ) : (
              <Text style={{ fontSize: 15, lineHeight: 22, color: INK.body, marginHorizontal: 2 }}>No milestones yet. They appear as you move with FitCraft. Your story can still be told in your words.</Text>
            )}
          </View>

          {c.helped.length ? (
            <View style={{ gap: 6 }}>
              <SectionLabel title="What helped you" right={`${helpedKeys.length} of ${Math.min(maxHelped, c.helped.length)}`} style={{ marginHorizontal: 2 }} />
              <Text style={{ fontSize: 14, lineHeight: 20, color: INK.muted, marginHorizontal: 2 }}>Readers can join these from your story.</Text>
              <HairlineList>
                {c.helped.map((h) => {
                  const on = helpedKeys.includes(h.key);
                  const full = !on && helpedKeys.length >= maxHelped;
                  return (
                    <CheckRow key={h.key} on={on} disabled={full} label={`${h.title}${h.subtitle ? `. ${h.subtitle}` : ''}${h.finished ? '. Finished' : ''}`} onPress={() => onToggleHelped(h.key)}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <Icon name={HELPED_ICON[h.type]} size={15} color={INK.muted} />
                        <Text numberOfLines={2} style={{ flex: 1, fontSize: 16, lineHeight: 22, fontFamily: t.font.family.medium, color: INK.title }}>
                          {h.title}
                        </Text>
                      </View>
                      {h.subtitle ? <Text style={{ fontSize: 13, lineHeight: 17, color: INK.meta }}>{h.subtitle}</Text> : null}
                      {h.finished ? (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                          <Icon name="check" size={13} color={TONE.reward.ink} />
                          <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.medium, color: TONE.reward.ink }}>Finished</Text>
                        </View>
                      ) : null}
                    </CheckRow>
                  );
                })}
              </HairlineList>
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}

// ---------------------------------------------------------------- 3. the prompts

export function PromptStep({ index, value, onChange, answered, min }: { index: number; value: string; onChange: (v: string) => void; answered: number; min: number }) {
  const t = useTheme();
  const p = LIFE_STORY_PROMPTS[index]!;
  return (
    <View style={{ gap: 18 }}>
      <View style={{ gap: 8 }}>
        <Text style={{ fontSize: 14, lineHeight: 19, fontFamily: t.font.family.medium, color: INK.meta }}>
          Question {index + 1} of {LIFE_STORY_PROMPTS.length}
        </Text>
        <Text accessibilityRole="header" style={{ fontSize: 26, lineHeight: 32, letterSpacing: -0.4, fontFamily: t.font.family.semibold, color: INK.title }}>
          {p.prompt}
        </Text>
        <Text style={{ fontSize: 14, lineHeight: 20, color: INK.muted }}>It appears in your story as "{p.heading}".</Text>
      </View>
      <GlassCard radius={26} style={{ padding: 14 }}>
        <TextInput
          key={p.key}
          value={value}
          onChangeText={onChange}
          placeholder="Write it the way you'd tell a friend."
          placeholderTextColor={INK.faint}
          multiline
          maxLength={4000}
          autoFocus={!value}
          accessibilityLabel={p.prompt}
          accessibilityHint={answered < min ? `Answer at least ${min} questions. You've answered ${answered}.` : undefined}
          style={[styles.prompt, { fontFamily: t.font.family.regular }, noWebOutline]}
        />
      </GlassCard>
      <View style={{ flexDirection: 'row', gap: 12, marginHorizontal: 2 }}>
        <Text style={{ flex: 1, fontSize: 13, lineHeight: 18, color: INK.meta }}>
          {answered < min ? `Answer at least ${min} questions; skip the rest if you like. You've answered ${answered}.` : 'Skip any question you would rather leave out.'}
        </Text>
        {value.length > 3600 ? <Text style={{ fontSize: 13, lineHeight: 18, color: INK.body, fontVariant: ['tabular-nums'] }}>{4000 - value.length} left</Text> : null}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- 3b. your words and "Help me shape this"

export type Choice = 'mine' | 'theirs';

export interface ShapeView {
  result: ShapedLifeStory;
  /** What was there before each suggestion, so Keep mine can put it back. */
  original: { title: string; summary: string; sections: Partial<Record<LifeStoryPromptKey, string>> };
  choices: Record<string, Choice | undefined>;
}

/** Keep mine / Use this: a pair of choices; nothing is applied until one is tapped. */
function ChoicePair({ value, onChange, what }: { value: Choice | undefined; onChange: (c: Choice) => void; what: string }) {
  const t = useTheme();
  const opt = (c: Choice, label: string) => {
    const on = value === c;
    return (
      <PressableScale
        accessibilityRole="radio"
        accessibilityState={{ checked: on }}
        accessibilityLabel={`${label}: ${what}`}
        onPress={() => onChange(c)}
        haptic="selection"
        scaleTo={0.97}
        style={[styles.choice, on ? { backgroundColor: c === 'theirs' ? TONE.calm.soft : 'rgba(255,255,255,0.1)', borderColor: c === 'theirs' ? 'rgba(185,171,255,0.5)' : 'rgba(255,255,255,0.4)' } : null]}
      >
        {on ? <Icon name="check" size={14} color={c === 'theirs' ? TONE.calm.ink : INK.title} /> : null}
        <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: on ? t.font.family.semibold : t.font.family.medium, color: on && c === 'theirs' ? TONE.calm.ink : INK.title }}>{label}</Text>
      </PressableScale>
    );
  };
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={what} style={{ flexDirection: 'row', gap: 10 }}>
      {opt('mine', 'Keep mine')}
      {opt('theirs', 'Use this')}
    </View>
  );
}

function Suggestion({ heading, mine, theirs, choice, onChoose }: { heading: string; mine: string; theirs: string; choice: Choice | undefined; onChoose: (c: Choice) => void }) {
  const t = useTheme();
  return (
    <View style={{ gap: 10, paddingVertical: 16 }}>
      <Text style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.semibold, color: INK.title }}>{heading}</Text>
      <View style={{ gap: 4 }}>
        <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.medium, color: TONE.calm.ink }}>Suggested</Text>
        <Text style={{ fontSize: 15, lineHeight: 23, color: INK.body }}>{theirs}</Text>
      </View>
      <View style={{ gap: 4 }}>
        <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.medium, color: INK.meta }}>Yours</Text>
        <Text numberOfLines={4} style={{ fontSize: 14, lineHeight: 21, color: INK.muted }}>
          {mine || 'Nothing yet'}
        </Text>
      </View>
      <ChoicePair value={choice} onChange={onChoose} what={heading} />
    </View>
  );
}

export function WordsReview({
  draft,
  min,
  onEdit,
  shape,
  shaping,
  shapeError,
  onShape,
  onChoose,
}: {
  draft: Draft;
  min: number;
  onEdit: (index: number) => void;
  shape: ShapeView | null;
  shaping: boolean;
  shapeError: string | null;
  onShape: () => void;
  onChoose: (item: string, c: Choice) => void;
}) {
  const t = useTheme();
  const answered = LIFE_STORY_PROMPTS.filter((p) => draft.answers[p.key].trim()).length;
  const changed = shape ? shape.result.sections.filter((s) => s.body.trim() && s.body.trim() !== (shape.original.sections[s.promptKey] ?? '').trim()) : [];
  return (
    <View style={{ gap: 28 }}>
      <StepTitle title="Your words" body="Tap a part to change it." />
      <HairlineList>
        {LIFE_STORY_PROMPTS.map((p, i) => {
          const body = draft.answers[p.key].trim();
          return (
            <PressableScale key={p.key} accessibilityRole="button" accessibilityLabel={`${p.heading}. ${body ? body.slice(0, 120) : 'Skipped'}. Edit`} onPress={() => onEdit(i)} scaleTo={0.985} haptic="light" style={{ minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 }}>
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Text style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.medium, color: body ? INK.title : INK.muted }}>{p.heading}</Text>
                <Text numberOfLines={2} style={{ fontSize: 14, lineHeight: 20, color: body ? INK.body : INK.meta }}>
                  {body || 'Skipped · tap to add'}
                </Text>
              </View>
              <Icon name="edit" size={16} color={INK.faint} />
            </PressableScale>
          );
        })}
      </HairlineList>
      {answered < min ? <InlineMessage tone="warning" text={`Answer at least ${min} questions to go on. You've answered ${answered}.`} /> : null}

      {answered ? (
        <GlassCard radius={28} tone="calm" style={{ padding: 20, gap: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={[styles.well, { backgroundColor: TONE.calm.soft }]}>
              <Icon name="sparkle" size={18} color={TONE.calm.ink} />
            </View>
            <Text accessibilityRole="header" style={{ flex: 1, fontSize: 18, lineHeight: 23, fontFamily: t.font.family.semibold, color: INK.title }}>
              Help me shape this
            </Text>
          </View>
          <Text style={{ fontSize: 15, lineHeight: 22, color: INK.body }}>Optional. Tidies your words and suggests a title and summary. It never adds facts, and nothing changes unless you choose it.</Text>
          {shapeError ? <InlineMessage tone="info" icon="info" text={shapeError} /> : null}
          <NeuButton label={shaping ? 'Shaping your words…' : shape ? 'Suggest again' : 'Help me shape this'} icon="sparkle" height={50} disabled={shaping} onPress={onShape} />
        </GlassCard>
      ) : null}

      {shape ? (
        <View style={{ gap: 4 }}>
          <SectionLabel title="Suggestions" style={{ marginHorizontal: 2 }} />
          <Text style={{ fontSize: 14, lineHeight: 20, color: INK.muted, marginHorizontal: 2 }}>Choose for each one. Your words stay until you pick Use this.</Text>
          <HairlineList>
            {[
              shape.result.title.trim() ? (
                <Suggestion key="title" heading="Title" mine={shape.original.title} theirs={shape.result.title} choice={shape.choices.title} onChoose={(c) => onChoose('title', c)} />
              ) : null,
              shape.result.summary.trim() ? (
                <Suggestion key="summary" heading="Summary" mine={shape.original.summary} theirs={shape.result.summary} choice={shape.choices.summary} onChoose={(c) => onChoose('summary', c)} />
              ) : null,
              ...changed.map((s) => (
                <Suggestion
                  key={s.promptKey}
                  heading={LIFE_STORY_PROMPTS.find((p) => p.key === s.promptKey)?.heading ?? s.promptKey}
                  mine={shape.original.sections[s.promptKey] ?? ''}
                  theirs={s.body}
                  choice={shape.choices[s.promptKey]}
                  onChoose={(c) => onChoose(s.promptKey, c)}
                />
              )),
            ]}
          </HairlineList>
          {!changed.length ? <Text style={{ fontSize: 14, lineHeight: 20, color: INK.muted, marginHorizontal: 2 }}>Your sections read well as they are.</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- 4. photos

/** A photo while it uploads, failed, or ready. */
function PhotoThumb({ uri, status, width, height, label }: { uri: string; status: DraftPhoto['status']; width: number | `${number}%`; height: number; label: string }) {
  const t = useTheme();
  return (
    <View style={{ width, height, borderRadius: 18, overflow: 'hidden', backgroundColor: TILE }}>
      <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" accessible accessibilityLabel={label} accessibilityIgnoresInvertColors />
      {status !== 'ready' ? (
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: 'rgba(14,15,18,0.6)' }]}>
          {status === 'uploading' ? <ActivityIndicator color={INK.title} /> : <Icon name="alert" size={18} color={t.colors.danger} />}
          <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.medium, color: INK.title }}>{status === 'uploading' ? 'Uploading…' : "Couldn't upload"}</Text>
        </View>
      ) : null}
    </View>
  );
}

export function PhotosStep({
  draft,
  onCover,
  onRemoveCover,
  onAdd,
  onPhoto,
  onRemove,
  onRetry,
}: {
  draft: Draft;
  onCover: (source: 'library' | 'camera') => void;
  onRemoveCover: () => void;
  onAdd: (source: 'library' | 'camera') => void;
  onPhoto: (id: string, patch: Partial<DraftPhoto>) => void;
  onRemove: (id: string) => void;
  onRetry: (id: string) => void;
}) {
  const t = useTheme();
  const answered = LIFE_STORY_PROMPTS.filter((p) => draft.answers[p.key].trim());
  return (
    <View style={{ gap: 32 }}>
      <StepTitle title="Photos" body="Optional. A cover for your story and up to six photos inside it. Photos are re-saved without location data." />

      <View style={{ gap: 14 }}>
        <SectionLabel title="Cover photo" style={{ marginHorizontal: 2 }} />
        {draft.cover ? (
          <View style={{ gap: 12 }}>
            <PhotoThumb uri={draft.cover.uri} status={draft.cover.status} width="100%" height={220} label="Cover photo" />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <NeuButton label="Change" icon="image" height={44} onPress={() => onCover('library')} style={{ flex: 1 }} />
              <NeuButton label="Remove" icon="trash" height={44} onPress={onRemoveCover} style={{ flex: 1 }} />
            </View>
          </View>
        ) : (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <NeuButton label="Choose a cover" icon="galleryAdd" height={50} onPress={() => onCover('library')} style={{ flex: 1 }} />
            <NeuButton round={50} icon="camera" accessibilityLabel="Take a cover photo" onPress={() => onCover('camera')} />
          </View>
        )}
      </View>

      <View style={{ gap: 6 }}>
        <SectionLabel title="Photos in your story" right={`${draft.photos.length} of ${PHOTOS_MAX}`} style={{ marginHorizontal: 2 }} />
        <HairlineList>
          {draft.photos.map((p, i) => (
            <View key={p.id} style={{ gap: 14, paddingVertical: 18 }}>
              <View style={{ flexDirection: 'row', gap: 14 }}>
                <PhotoThumb uri={p.uri} status={p.status} width={88} height={110} label={p.alt || `Photo ${i + 1}`} />
                <View style={{ flex: 1, gap: 10 }}>
                  <TextInput
                    value={p.caption}
                    onChangeText={(v) => onPhoto(p.id, { caption: v })}
                    placeholder="Caption (optional)"
                    placeholderTextColor={INK.faint}
                    maxLength={200}
                    accessibilityLabel={`Caption for photo ${i + 1}`}
                    style={[styles.small, { fontFamily: t.font.family.regular }, noWebOutline]}
                  />
                  <TextInput
                    value={p.alt}
                    onChangeText={(v) => onPhoto(p.id, { alt: v })}
                    placeholder="Describe it for people who can't see it"
                    placeholderTextColor={INK.faint}
                    maxLength={200}
                    accessibilityLabel={`Description for photo ${i + 1}, read aloud by screen readers`}
                    style={[styles.small, { fontFamily: t.font.family.regular }, noWebOutline]}
                  />
                </View>
              </View>
              {p.status === 'failed' ? (
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <NeuButton label="Try again" icon="refresh" height={44} onPress={() => onRetry(p.id)} style={{ flex: 1 }} />
                  <NeuButton label="Remove" icon="trash" height={44} onPress={() => onRemove(p.id)} style={{ flex: 1 }} />
                </View>
              ) : null}
              <SwitchRow label="Before and after" body="Labelled for readers. Anyone who turns these off sees it only if they tap." value={p.beforeAfter} onChange={(v) => onPhoto(p.id, { beforeAfter: v })} />
              {answered.length > 1 ? (
                <View style={{ gap: 8 }}>
                  <Text style={{ fontSize: 13, lineHeight: 17, color: INK.meta }}>Goes with</Text>
                  <View accessibilityRole="radiogroup" accessibilityLabel={`Which part photo ${i + 1} goes with`} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {answered.map((s) => {
                      const on = (p.section && answered.some((a) => a.key === p.section) ? p.section : answered[0]!.key) === s.key;
                      return (
                        <Pressable key={s.key} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={s.heading} onPress={() => onPhoto(p.id, { section: s.key })} hitSlop={{ top: 4, bottom: 4 }} style={[styles.part, on ? { backgroundColor: ACCENT.soft, borderColor: ACCENT.ink } : null]}>
                          <Text style={{ fontSize: 14, lineHeight: 18, fontFamily: on ? t.font.family.semibold : t.font.family.regular, color: on ? INK.title : INK.body }}>{s.heading}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}
              {p.status !== 'failed' ? (
                <Pressable accessibilityRole="button" accessibilityLabel={`Remove photo ${i + 1}`} onPress={() => onRemove(p.id)} hitSlop={6} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' }}>
                  <Icon name="trash" size={15} color={INK.muted} />
                  <Text style={{ fontSize: 14, lineHeight: 19, fontFamily: t.font.family.medium, color: INK.muted }}>Remove</Text>
                </Pressable>
              ) : null}
            </View>
          ))}
        </HairlineList>
        {draft.photos.length < PHOTOS_MAX ? (
          <View style={{ flexDirection: 'row', gap: 10, marginTop: draft.photos.length ? 4 : 8 }}>
            <NeuButton label="Add photos" icon="galleryAdd" height={50} onPress={() => onAdd('library')} style={{ flex: 1 }} />
            <NeuButton round={50} icon="camera" accessibilityLabel="Take a photo" onPress={() => onAdd('camera')} />
          </View>
        ) : null}
        <Text style={{ marginTop: 10, fontSize: 13, lineHeight: 19, color: INK.meta, marginHorizontal: 2 }}>Only add photos of other people with their permission.</Text>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- 5. details

const NOTE_EXAMPLES = ['This story talks about an eating disorder', 'This story talks about depression', 'This story talks about grief', 'This story talks about a serious injury'];

const VISIBILITY_LINE: Record<Visibility, string> = {
  everyone: 'Everyone: appears in Explore after review.',
  followers: 'Your followers can read it on your profile. It does not appear in Explore.',
  only_me: 'Only you can see it.',
};

export function DetailsStep({
  draft,
  errors,
  set,
  canShowAge,
}: {
  draft: Draft;
  errors: Record<string, string>;
  set: (patch: Partial<Draft>) => void;
  canShowAge: boolean;
}) {
  const t = useTheme();
  return (
    <View style={{ gap: 32 }}>
      <StepTitle title="Details" />
      <View style={{ gap: 20 }}>
        <Field label="Title" value={draft.title} onChange={(v) => set({ title: v })} max={120} placeholder="e.g. From the sofa to my first 10K" error={errors.title} />
        <Field label="Summary" value={draft.summary} onChange={(v) => set({ summary: v })} max={240} multiline placeholder="One or two sentences readers see in the list." error={errors.summary} />
      </View>

      <View style={{ gap: 12 }}>
        <SectionLabel title="Theme" style={{ marginHorizontal: 2 }} />
        <View accessibilityRole="radiogroup" accessibilityLabel="Theme" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {LIFE_STORY_THEMES.map((k: LifeStoryTheme) => {
            const on = draft.theme === k;
            return (
              <Pressable key={k} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={LIFE_STORY_THEME_LABEL[k]} onPress={() => set({ theme: k })} hitSlop={{ top: 4, bottom: 4 }} style={[styles.part, on ? { backgroundColor: ACCENT.soft, borderColor: ACCENT.ink } : null]}>
                {on ? <Icon name="check" size={14} color={ACCENT.ink} /> : null}
                <Text style={{ fontSize: 14.5, lineHeight: 19, fontFamily: on ? t.font.family.semibold : t.font.family.regular, color: on ? INK.title : INK.body }}>{LIFE_STORY_THEME_LABEL[k]}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={{ gap: 12 }}>
        <SectionLabel title="Who can read it" style={{ marginHorizontal: 2 }} />
        <NeuSegment
          accessibilityLabel="Who can read it"
          options={[
            { key: 'everyone', label: 'Everyone' },
            { key: 'followers', label: 'Followers' },
            { key: 'only_me', label: 'Only me' },
          ]}
          value={draft.visibility}
          onChange={(v) => set({ visibility: v })}
          height={46}
        />
        <Text style={{ fontSize: 14, lineHeight: 20, color: INK.muted, marginHorizontal: 2 }}>{VISIBILITY_LINE[draft.visibility]}</Text>
      </View>

      <View style={{ gap: 4 }}>
        <SectionLabel title="About you" style={{ marginHorizontal: 2 }} />
        <SwitchRow label="Show my place" body="A city or region, never an address." value={draft.showPlace} onChange={(v) => set({ showPlace: v })} />
        {draft.showPlace ? <Field label="Place" value={draft.place} onChange={(v) => set({ place: v })} max={60} placeholder="e.g. Pune, or the Lake District" /> : null}
        <SwitchRow
          label="Show my age range"
          body={canShowAge ? 'Shown as a decade, like 40s, from your birth year.' : 'Add your birth year in your health details to show it.'}
          value={draft.showAgeRange && canShowAge}
          onChange={(v) => set({ showAgeRange: v })}
          disabled={!canShowAge}
        />
      </View>

      <View style={{ gap: 12 }}>
        <Field
          label="Content note (optional)"
          value={draft.contentNote}
          onChange={(v) => set({ contentNote: v })}
          max={120}
          placeholder="Shown before your story"
          hint="If your story touches on something hard, a short note lets readers choose when to read it."
        />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {NOTE_EXAMPLES.map((n) => (
            <Pressable key={n} accessibilityRole="button" accessibilityLabel={`Use: ${n}`} onPress={() => set({ contentNote: n })} hitSlop={{ top: 4, bottom: 4 }} style={styles.part}>
              <Text style={{ fontSize: 14, lineHeight: 18, color: INK.body }}>{n.replace('This story talks about ', 'About ')}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- done

export function DoneView({ title, body, note }: { title: string; body: string; note?: string }) {
  const t = useTheme();
  return (
    <View style={{ gap: 20, paddingTop: 24 }}>
      <View style={{ width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.reward.soft }}>
        <Icon name="check" size={32} color={TONE.reward.ink} />
      </View>
      <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={{ fontSize: 30, lineHeight: 36, letterSpacing: -0.6, fontFamily: t.font.family.semibold, color: INK.title }}>
        {title}
      </Text>
      <Text style={{ fontSize: 17, lineHeight: 26, color: INK.body }}>{body}</Text>
      {note ? <Text style={{ fontSize: 14, lineHeight: 21, color: INK.muted }}>{note}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tick: { width: 24, height: 24, borderRadius: 7, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.35)', alignItems: 'center', justifyContent: 'center' },
  well: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  input: { position: 'relative', zIndex: 1, minHeight: 52, paddingHorizontal: 16, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', backgroundColor: 'rgba(255,255,255,0.04)', fontSize: 16, lineHeight: 22, color: INK.title },
  prompt: { position: 'relative', zIndex: 1, minHeight: 180, maxHeight: 360, paddingHorizontal: 4, paddingTop: 4, paddingBottom: 6, textAlignVertical: 'top', fontSize: 17, lineHeight: 26, color: '#F4F8FC' },
  small: { minHeight: 44, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', backgroundColor: 'rgba(255,255,255,0.03)', fontSize: 15, color: INK.title },
  choice: { flex: 1, height: 44, borderRadius: 22, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', backgroundColor: 'rgba(255,255,255,0.03)' },
  part: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', backgroundColor: 'rgba(255,255,255,0.03)' },
});
