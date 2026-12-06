import type { ReportInput } from '@fitcraft/shared';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { useReport } from '@/features/social/queries';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

import { Button, ChipGroup, InlineMessage, Sheet, Text, TextField } from './ui';

/** Every reason, most common first; labels say what was seen, in plain words. */
const REASONS: { value: ReportInput['reason']; label: string }[] = [
  { value: 'spam', label: 'Spam' },
  { value: 'harassment', label: 'Harassment' },
  { value: 'hate', label: 'Hate' },
  { value: 'nudity', label: 'Nudity' },
  { value: 'self_harm', label: 'Self-harm' },
  { value: 'eating_disorder', label: 'Eating disorder content' },
  { value: 'dangerous', label: 'Dangerous activity' },
  { value: 'misinformation', label: 'Misinformation' },
  { value: 'privacy', label: 'Filmed or shared without agreeing' },
  { value: 'copyright', label: 'Copyright or music' },
  { value: 'child_safety', label: 'A child at risk' },
  { value: 'other', label: 'Something else' },
];

/** What the sheet calls each kind of thing. A reel is a post: pass noun="reel". */
const NOUN: Record<ReportInput['targetType'], string> = {
  post: 'post',
  comment: 'comment',
  user: 'account',
  activity: 'activity',
  story: 'story',
  life_story: 'story',
  kind_word: 'message',
};

export function ReportSheet({
  visible,
  onClose,
  targetType,
  targetId,
  noun,
}: {
  visible: boolean;
  onClose: () => void;
  targetType: ReportInput['targetType'];
  targetId: string;
  /** Overrides the name in the title, e.g. "reel" for a reel (a post). */
  noun?: string;
}) {
  const t = useTheme();
  const report = useReport();
  const [reason, setReason] = useState<ReportInput['reason'] | null>(null);
  const [details, setDetails] = useState('');

  const close = () => {
    onClose();
    setReason(null);
    setDetails('');
    report.reset();
  };

  return (
    <Sheet visible={visible} onClose={close} title={`Report this ${noun ?? NOUN[targetType]}`}>
      {report.isSuccess ? (
        <View style={{ gap: t.space[3] }}>
          <InlineMessage tone="success" text="Thanks — our moderators will review this. The author is not told who reported it." />
          <Button label="Done" onPress={close} />
        </View>
      ) : (
        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: t.space[3], paddingBottom: t.space[2] }}>
          <Text variant="small" tone="subtle">
            Reports are reviewed by people on the FitCraft team.
          </Text>
          <ChipGroup label="Reason" options={REASONS} value={reason} onChange={setReason} />
          {reason === 'child_safety' ? <InlineMessage tone="warning" text="If a child is in danger right now, call your local emergency number first." /> : null}
          <TextField label="Details (optional)" value={details} onChangeText={setDetails} maxLength={1000} multiline />
          {report.isError ? <InlineMessage text={errorMessage(report.error)} /> : null}
          <Button
            label="Send report"
            disabled={!reason}
            loading={report.isPending}
            onPress={() => reason && report.mutate({ targetType, targetId, reason, details: details.trim() || undefined })}
          />
        </ScrollView>
      )}
    </Sheet>
  );
}
