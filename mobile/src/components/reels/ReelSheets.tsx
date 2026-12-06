import type { Reel, ReelTopic, Visibility } from '@fitcraft/shared';
import { useState } from 'react';
import { View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { INK } from '@/components/activity/Parts';
import { NeuButton } from '@/components/frost/Matte';
import { FrostSheet } from '@/components/share/Sheets';
import { InlineMessage, Text, ToggleRow } from '@/components/ui';
import { useUpdateReel } from '@/features/reels/queries';
import { errorMessage } from '@/lib/api';

import { CaptionField, FormCheckToggle, TopicPicker, VisibilityChoice } from './Fields';

/** Edit your own reel: caption, topics, who can see it, stats and comments. The video stays as posted. */
export function EditReelSheet({ reel, onClose }: { reel: Reel; onClose: () => void }) {
  const update = useUpdateReel();
  const [caption, setCaption] = useState(reel.caption);
  const [topics, setTopics] = useState<ReelTopic[]>(reel.topics);
  const [visibility, setVisibility] = useState<Visibility>(reel.visibility);
  const [showStats, setShowStats] = useState(reel.stats != null);
  const [allowComments, setAllowComments] = useState(reel.allowComments);
  const [askFormCheck, setAskFormCheck] = useState(reel.askFormCheck);
  const save = () =>
    update.mutate(
      { id: reel.id, input: { caption: caption.trim(), topics, visibility, showStats, allowComments, ...(reel.replyTo ? null : { askFormCheck }) } },
      { onSuccess: onClose },
    );
  return (
    <FrostSheet
      visible
      onClose={onClose}
      title="Edit reel"
      footer={<NeuButton label={update.isPending ? 'Saving…' : 'Save changes'} icon="check" wellIcon height={56} disabled={update.isPending} onPress={save} />}
    >
      <View style={{ gap: 24, paddingHorizontal: 6, paddingTop: 4 }}>
        <CaptionField value={caption} onChange={setCaption} />
        <TopicPicker value={topics} onChange={setTopics} />
        <VisibilityChoice value={visibility} onChange={setVisibility} />
        <View>
          <ToggleRow label="Show my stats" description="The checked numbers from the linked activity" value={showStats} onChange={setShowStats} />
          <ToggleRow label="Allow comments" value={allowComments} onChange={setAllowComments} />
          {reel.replyTo ? null : <FormCheckToggle value={askFormCheck} onChange={setAskFormCheck} />}
        </View>
        {update.isError ? <InlineMessage text={errorMessage(update.error)} /> : null}
      </View>
    </FrostSheet>
  );
}

/** "Why am I seeing this?": the honest reason the server gave. */
export function WhySheet({ reason, onClose }: { reason: string; onClose: () => void }) {
  return (
    <FrostSheet visible onClose={onClose} title="Why you're seeing this">
      <View style={{ gap: 12, paddingHorizontal: 6, paddingTop: 4, paddingBottom: 8 }}>
        <Text style={{ fontFamily: font.family.semibold, fontSize: 17, lineHeight: 23, color: INK.title }}>{reason}</Text>
        <Text style={{ fontFamily: font.family.regular, fontSize: 14, lineHeight: 20, color: INK.muted }}>
          Explore shows public reels from people beyond your circle, matched to the sports you do. Choose Not interested or Hide this person to see fewer like it.
        </Text>
      </View>
    </FrostSheet>
  );
}
