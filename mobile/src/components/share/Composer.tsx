import type { ChatMessage, ShareType } from '@fitcraft/shared';
import { useEffect, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type TextInputInstance,
} from 'react-native';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeOut,
  FadeOutDown,
  ZoomIn,
  ZoomOut,
} from 'react-native-reanimated';

import { LiquidButton, LiquidGlass, LiquidGroup } from '@/components/frost/Liquid';
import { VitalFill } from '@/components/frost/Materials';
import { Icon, type IconName } from '@/components/Icon';
import { Text } from '@/components/ui';
import { MESSAGE_MAX } from '@fitcraft/shared';
import { useTheme } from '@/theme';

import { CHAT } from './ChatParts';

export type AttachKind = 'library' | 'camera' | ShareType;

const TILES: { key: AttachKind; label: string; icon: IconName }[] = [
  { key: 'library', label: 'Photo', icon: 'image' },
  { key: 'camera', label: 'Camera', icon: 'camera' },
  { key: 'activity', label: 'Session', icon: 'run' },
  { key: 'record', label: 'Best', icon: 'award' },
  { key: 'goal', label: 'Goal', icon: 'target' },
  { key: 'recap', label: 'Month', icon: 'calendar' },
  { key: 'challenge', label: 'Challenge', icon: 'swords' },
  { key: 'profile', label: 'My card', icon: 'user' },
];

interface ComposerProps {
  simple: boolean;
  disabled?: boolean;
  /** Shown instead of the field when sending is not possible (a pending request at its limit). */
  disabledText?: string;
  replyTo: ChatMessage | null;
  editing: ChatMessage | null;
  onCancel: () => void;
  onSend: (text: string) => void;
  onAttach: (kind: AttachKind) => void;
  onTyping: () => void;
  bottomInset: number;
}

/**
 * The chat bar in liquid glass: "+" opens the attach tray, the field grows to
 * five lines, and the send button rises out of the bar once there is text.
 */
export function Composer({
  simple,
  disabled,
  disabledText,
  replyTo,
  editing,
  onCancel,
  onSend,
  onAttach,
  onTyping,
  bottomInset,
}: ComposerProps) {
  const t = useTheme();
  const [text, setText] = useState('');
  const [tray, setTray] = useState(false);
  const input = useRef<TextInputInstance>(null);

  // Starting an edit puts the message's text in the field (state adjusted while rendering, not in an effect).
  const [editId, setEditId] = useState<string | null>(null);
  if ((editing?.id ?? null) !== editId) {
    setEditId(editing?.id ?? null);
    if (editing) setText(editing.body);
  }
  useEffect(() => {
    if (editing) input.current?.focus();
  }, [editing]);
  useEffect(() => {
    if (replyTo) input.current?.focus();
  }, [replyTo]);

  const ready = text.trim().length > 0;
  const send = () => {
    if (!ready) return;
    onSend(text.trim());
    setText('');
  };

  if (disabled) {
    return (
      <View style={{ paddingHorizontal: 14, paddingBottom: bottomInset + 10 }}>
        <LiquidGlass radius={24} style={{ paddingVertical: 14, paddingHorizontal: 18 }}>
          <Text
            style={{
              textAlign: 'center',
              fontFamily: t.font.family.regular,
              fontSize: 14,
              lineHeight: 20,
              color: CHAT.ink3,
            }}
          >
            {disabledText}
          </Text>
        </LiquidGlass>
      </View>
    );
  }

  return (
    <View style={{ paddingHorizontal: 12, paddingBottom: bottomInset + 8, gap: 8 }}>
      {tray ? (
        <Animated.View entering={FadeInDown.duration(220)} exiting={FadeOutDown.duration(160)}>
          <LiquidGlass radius={28} style={styles.tray}>
            {TILES.map((tile) => (
              <Pressable
                key={tile.key}
                accessibilityRole="button"
                accessibilityLabel={`Send ${tile.label.toLowerCase()}`}
                onPress={() => {
                  setTray(false);
                  onAttach(tile.key);
                }}
                style={styles.tile}
              >
                <View style={styles.tileWell}>
                  <Icon name={tile.icon} size={21} color={CHAT.ink2} />
                </View>
                <Text
                  numberOfLines={1}
                  style={{
                    fontFamily: t.font.family.regular,
                    fontSize: 13,
                    lineHeight: 17,
                    color: CHAT.ink2,
                  }}
                >
                  {tile.label}
                </Text>
              </Pressable>
            ))}
          </LiquidGlass>
        </Animated.View>
      ) : null}

      {replyTo || editing ? (
        <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(120)}>
          <LiquidGlass radius={18} style={styles.strip}>
            <Icon name={editing ? 'edit' : 'comment'} size={15} color={CHAT.vital} />
            <View style={{ flex: 1 }}>
              <Text
                numberOfLines={1}
                style={{
                  fontFamily: t.font.family.semibold,
                  fontSize: 13,
                  lineHeight: 17,
                  color: CHAT.ink,
                }}
              >
                {editing
                  ? 'Editing your message'
                  : `Replying to ${replyTo?.sender?.displayName ?? 'message'}`}
              </Text>
              <Text
                numberOfLines={1}
                style={{
                  fontFamily: t.font.family.regular,
                  fontSize: 13,
                  lineHeight: 17,
                  color: CHAT.ink3,
                }}
              >
                {(editing ?? replyTo)?.body || 'Photo'}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={editing ? 'Stop editing' : 'Cancel reply'}
              hitSlop={10}
              onPress={() => {
                if (editing) setText('');
                onCancel();
              }}
            >
              <Icon name="close" size={16} color={CHAT.ink3} />
            </Pressable>
          </LiquidGlass>
        </Animated.View>
      ) : null}

      <LiquidGroup spacing={10} style={styles.row}>
        <LiquidButton
          size={46}
          icon={tray ? 'close' : 'plus'}
          accessibilityLabel={
            tray ? 'Close attachments' : 'Attach a photo, session, record or goal'
          }
          onPress={() => setTray((v) => !v)}
        />
        <LiquidGlass radius={23} style={styles.field}>
          <TextInput
            ref={input}
            value={text}
            onChangeText={(v) => {
              setText(v);
              if (v) onTyping();
            }}
            placeholder="Message"
            placeholderTextColor="#7D8A9C"
            multiline
            {...(Platform.OS === 'web' ? { numberOfLines: 1 } : null)}
            maxLength={MESSAGE_MAX}
            accessibilityLabel="Message"
            style={[
              styles.input,
              { fontFamily: t.font.family.regular, fontSize: simple ? 17 : 16 },
            ]}
          />
          {ready ? (
            <Animated.View
              entering={ZoomIn.springify().damping(14)}
              exiting={ZoomOut.duration(120)}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={editing ? 'Save edit' : 'Send'}
                onPress={send}
                hitSlop={6}
              >
                <VitalFill radius={18} style={styles.send}>
                  <Icon name={editing ? 'check' : 'send'} size={17} color="#06121F" />
                </VitalFill>
              </Pressable>
            </Animated.View>
          ) : (
            <Animated.View entering={ZoomIn.duration(140)} exiting={ZoomOut.duration(100)}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Take a photo"
                onPress={() => onAttach('camera')}
                hitSlop={8}
                style={styles.cam}
              >
                <Icon name="camera" size={20} color={CHAT.ink3} />
              </Pressable>
            </Animated.View>
          )}
        </LiquidGlass>
      </LiquidGroup>
    </View>
  );
}

const styles = StyleSheet.create({
  tray: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingVertical: 14,
    paddingHorizontal: 6,
    rowGap: 12,
  },
  tile: { width: '25%', alignItems: 'center', gap: 6 },
  tileWell: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(5,9,15,0.55)',
    boxShadow: 'inset 3px 3px 8px rgba(0,0,0,0.55), inset -2px -2px 6px rgba(255,255,255,0.035)',
  },
  strip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  field: {
    flex: 1,
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingLeft: 16,
    paddingRight: 4,
    paddingVertical: 4,
  },
  input: {
    flex: 1,
    position: 'relative',
    zIndex: 1,
    minHeight: 38,
    maxHeight: 120,
    paddingTop: 9,
    paddingBottom: 9,
    color: '#F4F8FC',
    lineHeight: 22,
  },
  send: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  cam: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
});
