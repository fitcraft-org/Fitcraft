import { REEL_CAPTION_MAX, REEL_TOPICS, type ReelTopic, type Visibility } from '@fitcraft/shared';
import { Platform, StyleSheet, TextInput, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { INK } from '@/components/activity/Parts';
import { NeuSegment } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon } from '@/components/Icon';
import { Chip } from '@/components/market/Parts';
import { Text, ToggleRow } from '@/components/ui';
import { VISIBILITY_OPTIONS } from '@/components/VisibilityPicker';
import { topicLabel } from '@/features/reels/format';

const MAX_TOPICS = 3;

/** The caption, up to 300 characters, with a counter. */
export function CaptionField({ value, onChange, placeholder = "What's happening in this reel?" }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  const left = REEL_CAPTION_MAX - value.length;
  return (
    <View style={{ gap: 8 }}>
      <SectionLabel title="Caption" right={`${value.length} / ${REEL_CAPTION_MAX}`} style={{ marginHorizontal: 2 }} />
      <View style={styles.box}>
        <TextInput
          value={value}
          onChangeText={(v) => onChange(v.slice(0, REEL_CAPTION_MAX))}
          placeholder={placeholder}
          placeholderTextColor={INK.faint}
          multiline
          maxLength={REEL_CAPTION_MAX}
          accessibilityLabel={`Caption, ${left} characters left`}
          style={[styles.input, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]}
        />
      </View>
    </View>
  );
}

/** Up to three topics, as chips that wrap. */
export function TopicPicker({ value, onChange }: { value: ReelTopic[]; onChange: (v: ReelTopic[]) => void }) {
  const full = value.length >= MAX_TOPICS;
  return (
    <View style={{ gap: 10 }}>
      <SectionLabel title="Topics" right={`${value.length} / ${MAX_TOPICS}`} style={{ marginHorizontal: 2 }} />
      <View accessibilityRole="radiogroup" accessibilityLabel="Topics, up to three" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {REEL_TOPICS.map((t) => {
          const on = value.includes(t);
          return (
            <Chip
              key={t}
              label={topicLabel(t)}
              on={on}
              hint={!on && full ? 'Three topics already chosen; remove one first' : undefined}
              onPress={() => (on ? onChange(value.filter((x) => x !== t)) : full ? undefined : onChange([...value, t]))}
            />
          );
        })}
      </View>
    </View>
  );
}

const VIS_LINE: Record<Visibility, string> = {
  everyone: 'Everyone: can appear in Explore',
  followers: 'Followers: only people you have accepted',
  only_me: 'Only me: nobody else can see it',
};

/** Who can see it: Everyone (the default, and the only way into Explore), Followers or Only me. */
export function VisibilityChoice({ value, onChange }: { value: Visibility; onChange: (v: Visibility) => void }) {
  const vis = VISIBILITY_OPTIONS.find((o) => o.value === value);
  return (
    <View style={{ gap: 10 }}>
      <SectionLabel title="Who can see it" style={{ marginHorizontal: 2 }} />
      <NeuSegment accessibilityLabel="Who can see it" options={VISIBILITY_OPTIONS.map((o) => ({ key: o.value, label: o.label }))} value={value} onChange={onChange} height={46} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 6 }}>
        {vis ? <Icon name={vis.icon} size={14} color={INK.muted} /> : null}
        <Text style={{ flex: 1, fontFamily: font.family.regular, fontSize: 14, lineHeight: 19, color: INK.muted }}>{VIS_LINE[value]}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', backgroundColor: 'rgba(255,255,255,0.04)', paddingHorizontal: 16, paddingVertical: 10 },
  input: { minHeight: 96, maxHeight: 200, textAlignVertical: 'top', fontFamily: font.family.regular, fontSize: 16, lineHeight: 23, color: '#F4F8FC' },
});

/** "Ask an expert for a form check": verified FitCraft experts can answer with a short video. */
export function FormCheckToggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <ToggleRow
      label="Ask an expert for a form check"
      description="Verified FitCraft experts can reply with a short video about your form. You'll get a notification."
      value={value}
      onChange={onChange}
    />
  );
}
