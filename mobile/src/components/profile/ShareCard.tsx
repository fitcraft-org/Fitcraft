import type { ProfileInsights } from '@fitcraft/shared';
import { ambiance } from '@fitcraft/ui-tokens';
import { useRef, useState } from 'react';
import { Modal, Pressable, Share, StyleSheet, View, type ViewInstance } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

import { GlassCard, NeuButton } from '@/components/frost/Matte';
import { Text } from '@/components/ui';
import { useTheme } from '@/theme';

import { SendSheet } from '@/components/share/Sheets';
import { useMeData } from '@/features/me/queries';

import { Orbit } from './Orbit';

const W = 320;
const H = 540;

/** The deep link a QR code carries: opens this profile in the FitCraft app. */
export const profileLink = (handle: string) => `fitcraft://users/${encodeURIComponent(handle)}`;

function Stat({ value, unit, label }: { value: string; unit: string; label: string }) {
  const t = useTheme();
  return (
    <View style={{ flex: 1, alignItems: 'center', gap: 2 }}>
      <Text
        style={{ fontFamily: t.font.family.dot, fontSize: 24, lineHeight: 30, color: '#F4F8FC' }}
      >
        {value}
        <Text style={{ fontFamily: t.font.family.meta, fontSize: 13, color: '#A9B6C6' }}>
          {' '}
          {unit}
        </Text>
      </Text>
      <Text
        style={{
          fontFamily: t.font.family.label,
          fontSize: 13,
          lineHeight: 17,
          color: '#A9B6C6',
        }}
      >
        {label}
      </Text>
    </View>
  );
}

/** The card itself: the matte canvas, the Orbit, three numbers and a QR code. Drawn at a fixed size so the image is crisp. */
function Card({
  name,
  handle,
  photoUrl,
  insights,
}: {
  name: string;
  handle: string;
  photoUrl: string | null;
  insights: ProfileInsights | undefined;
}) {
  const t = useTheme();
  const active = (insights?.orbit ?? []).filter(Boolean).length;
  return (
    <View style={styles.card} collapsable={false}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: ambiance.matte.graphite }]} />
      <View style={StyleSheet.absoluteFill}>
        <Svg width={W} height={H}>
          <Defs>
            {ambiance.orbs.map((o, i) => (
              <RadialGradient key={i} id={`share-${i}`} cx={o.cx} cy={o.cy} r={o.r}>
                <Stop offset="0" stopColor={o.color} stopOpacity={o.opacity + 0.08} />
                <Stop offset="1" stopColor={o.color} stopOpacity={0} />
              </RadialGradient>
            ))}
          </Defs>
          {ambiance.orbs.map((_, i) => (
            <Rect key={i} x={0} y={0} width={W} height={H} fill={`url(#share-${i})`} />
          ))}
        </Svg>
      </View>

      <View style={{ alignItems: 'center', paddingTop: 22 }}>
        <Orbit days={insights?.orbit ?? []} photoUrl={photoUrl} name={name} goal={null} />
        <Text
          numberOfLines={1}
          style={{
            marginTop: 6,
            fontSize: 26,
            lineHeight: 32,
            letterSpacing: -0.5,
            fontFamily: t.font.family.semibold,
            color: '#F4F8FC',
          }}
        >
          {name}
        </Text>
        <Text
          style={{
            fontFamily: t.font.family.meta,
            fontSize: 13,
            lineHeight: 16,
            color: '#A9B6C6',
          }}
        >
          @{handle}
        </Text>
      </View>

      <GlassCard
        radius={22}
        blur={false}
        style={{ marginTop: 16, marginHorizontal: 16, paddingVertical: 14, flexDirection: 'row' }}
      >
        <Stat value={String(active)} unit="/84" label="Active days" />
        <Stat
          value={String(Math.round(insights?.lifetime.distanceKm ?? 0))}
          unit="km"
          label="Lifetime"
        />
        <Stat value={String(insights?.streak.best ?? 0)} unit="days" label="Best streak" />
      </GlassCard>

      <View
        style={{
          marginTop: 16,
          marginHorizontal: 16,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 14,
        }}
      >
        <View style={styles.qr}>
          <QRCode value={profileLink(handle)} size={76} color="#06121F" backgroundColor="#EEF3F9" />
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Text
            style={{
              fontSize: 15,
              lineHeight: 20,
              fontFamily: t.font.family.semibold,
              color: '#F4F8FC',
            }}
          >
            Move with me on FitCraft
          </Text>
          <Text
            style={{
              fontSize: 13,
              lineHeight: 17,
              fontFamily: t.font.family.regular,
              color: '#A9B6C6',
            }}
          >
            Scan with the FitCraft app to see my profile and follow.
          </Text>
        </View>
      </View>
    </View>
  );
}

/**
 * Share your profile as an image: a preview of the card, then the phone's
 * share sheet (WhatsApp Status, Instagram Stories). Falls back to a text
 * share on builds without the image tools.
 */
export function ShareCardSheet({
  visible,
  onClose,
  name,
  handle,
  photoUrl,
  insights,
}: {
  visible: boolean;
  onClose: () => void;
  name: string;
  handle: string;
  photoUrl: string | null;
  insights: ProfileInsights | undefined;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const ref = useRef<ViewInstance>(null);
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const me = useMeData();

  const shareText = () =>
    void Share.share({ message: `${name} (@${handle}) on FitCraft: ${profileLink(handle)}` }).catch(
      () => undefined,
    );

  const shareImage = async () => {
    setBusy(true);
    try {
      const shot = await import('react-native-view-shot');
      const sharing = await import('expo-sharing');
      const uri = await shot.captureRef(ref, { format: 'png', quality: 1, result: 'tmpfile' });
      if (await sharing.isAvailableAsync())
        await sharing.shareAsync(uri, {
          mimeType: 'image/png',
          dialogTitle: 'Share your FitCraft card',
        });
      else shareText();
    } catch {
      // This build has no image capture yet: share the link instead.
      shareText();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close" onPress={onClose} style={styles.scrim} />
      <View
        pointerEvents="box-none"
        style={[styles.wrap, { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 18 }]}
      >
        <View ref={ref} collapsable={false} style={styles.shadow}>
          <Card name={name} handle={handle} photoUrl={photoUrl} insights={insights} />
        </View>
        <Text
          style={{
            marginTop: 14,
            fontSize: 13,
            lineHeight: 18,
            fontFamily: t.font.family.regular,
            color: '#A9B6C6',
            textAlign: 'center',
          }}
        >
          Only your name, Orbit and these three numbers are shared.
        </Text>
        <View style={{ marginTop: 14, alignSelf: 'stretch', flexDirection: 'row', gap: 12 }}>
          <NeuButton
            label="Send in chat"
            icon="send"
            onPress={() => setSending(true)}
            style={{ flex: 1 }}
          />
          <NeuButton
            label={busy ? 'Preparing…' : 'Share image'}
            icon="share"
            disabled={busy}
            onPress={() => void shareImage()}
            style={{ flex: 1 }}
          />
        </View>
      </View>
      <SendSheet
        visible={sending}
        onClose={() => setSending(false)}
        share={{ type: 'profile', id: me.id }}
        what="your profile"
        outsideText={`${name} (@${handle}) on FitCraft: ${profileLink(handle)}`}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(3,6,10,0.82)',
  },
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  shadow: { borderRadius: 34, boxShadow: '0 30px 60px rgba(0,0,0,0.55)' },
  card: {
    width: W,
    height: H,
    borderRadius: 34,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  qr: { padding: 8, borderRadius: 18, backgroundColor: '#EEF3F9' },
});
