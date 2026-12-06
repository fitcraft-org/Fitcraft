import { CameraView } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LiquidButton, LiquidGlass } from '@/components/frost/Liquid';
import { TONE } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { Text } from '@/components/ui';
import { compressMealPhoto, type PreparedPhoto } from '@/features/track/photo';
import { useTheme } from '@/theme';

import { TOP_DOWN_DEGREES, useLowLight, useTopDownAngle } from './sensors';

/** A label that stays readable over the live camera. */
function Hint({ icon, text, tone }: { icon: IconName; text: string; tone?: 'good' | 'warn' }) {
  const t = useTheme();
  const color = tone === 'good' ? TONE.reward.ink : tone === 'warn' ? t.colors.warning : '#F4F8FC';
  return (
    <View style={styles.hint} accessibilityLiveRegion="polite" accessible accessibilityLabel={text}>
      <Icon name={icon} size={15} color={color} />
      <Text numberOfLines={2} style={{ flexShrink: 1, fontFamily: t.font.family.medium, fontSize: 14, lineHeight: 19, color: '#F4F8FC' }}>
        {text}
      </Text>
    </View>
  );
}

/**
 * The guided meal camera: a plate guide, a "from above" hint from the
 * accelerometer (sage when the phone is within ~15° of straight down), a light
 * hint where the phone can tell, the shutter and the gallery. Step `side` is
 * the optional second photo from the side, which helps with bowls and glasses.
 * Works in Expo Go (expo-camera + expo-sensors); the screen keeps web on the
 * gallery instead.
 */
export function MealCamera({
  angle,
  topUri,
  onShot,
  onGallery,
  onDescribe,
  onSkip,
  onClose,
}: {
  angle: 'top' | 'side';
  /** The top-down photo already taken (shown small on the side step). */
  topUri?: string | null;
  onShot: (photo: PreparedPhoto) => void;
  onGallery: () => void;
  onDescribe?: () => void;
  onSkip?: () => void;
  onClose: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const camera = useRef<CameraView>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [torch, setTorch] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [mountError, setMountError] = useState(false);
  const top = angle === 'top';
  const tilt = useTopDownAngle(top && ready);
  const dark = useLowLight(ready);
  const level = tilt != null && tilt <= TOP_DOWN_DEGREES;
  const guide = Math.min(width * 0.78, 340);

  const shoot = async () => {
    if (!ready || busy || !camera.current) return;
    setBusy(true);
    setFailed(null);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    try {
      const pic = await camera.current.takePictureAsync({ quality: 0.85, exif: false });
      if (!pic?.uri) throw new Error('No photo');
      const photo = await compressMealPhoto({ uri: pic.uri, width: pic.width, height: pic.height });
      onShot(photo);
    } catch {
      setFailed("Couldn't take the photo. Try again, or choose one from your gallery.");
    } finally {
      setBusy(false);
    }
  };

  const tiltHint: { icon: IconName; text: string; tone?: 'good' | 'warn' } = !top
    ? { icon: 'camera', text: 'Hold the phone a little above the table, facing the food' }
    : tilt == null
      ? { icon: 'camera', text: 'Hold the phone flat over the plate, from above' }
      : level
        ? { icon: 'check', text: 'From above. Hold still', tone: 'good' }
        : { icon: 'info', text: `Tilt the phone flatter · ${tilt}° off` };

  return (
    <View style={styles.root}>
      {mountError ? (
        <View style={[StyleSheet.absoluteFill, styles.center, { padding: 32, gap: 12 }]}>
          <Icon name="camera" size={32} color="#A9B6C6" />
          <Text style={{ textAlign: 'center', fontFamily: t.font.family.semibold, fontSize: 18, lineHeight: 24, color: '#EEF3F9' }}>The camera couldn&apos;t start</Text>
          <Text style={{ textAlign: 'center', fontFamily: t.font.family.regular, fontSize: 15, lineHeight: 22, color: '#C8D3E0' }}>Choose a photo from your gallery instead.</Text>
        </View>
      ) : (
        <CameraView
          ref={camera}
          style={StyleSheet.absoluteFill}
          facing="back"
          mode="picture"
          enableTorch={torch}
          animateShutter
          onCameraReady={() => setReady(true)}
          onMountError={() => setMountError(true)}
        />
      )}

      {/* Shades so the controls read on any plate. */}
      <LinearGradient pointerEvents="none" colors={['rgba(12,14,18,0.78)', 'rgba(12,14,18,0)']} style={[styles.shade, { top: 0, height: insets.top + 160 }]} />
      <LinearGradient pointerEvents="none" colors={['rgba(12,14,18,0)', 'rgba(12,14,18,0.86)']} style={[styles.shade, { bottom: 0, height: insets.bottom + 240 }]} />

      {/* The guide: a plate circle from above, a wide frame from the side. */}
      {!mountError ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={
              top
                ? { width: guide, height: guide, borderRadius: guide / 2, borderWidth: level ? 3 : 2, borderColor: level ? TONE.reward.ink : 'rgba(255,255,255,0.78)' }
                : { width: width * 0.86, height: width * 0.52, borderRadius: 28, borderWidth: 2, borderColor: 'rgba(255,255,255,0.78)' }
            }
          />
          <Text style={{ marginTop: 16, fontFamily: t.font.family.medium, fontSize: 14, lineHeight: 19, color: 'rgba(244,248,252,0.92)', textAlign: 'center', paddingHorizontal: 32 }}>
            {top ? 'Fit the whole plate inside the circle' : 'Show how deep the bowls and glasses are'}
          </Text>
        </View>
      ) : null}

      {/* Top bar: close, which photo this is, the light. */}
      <View style={[styles.top, { top: insets.top + 10 }]}>
        <LiquidButton icon="close" variant="clear" accessibilityLabel="Close the camera" onPress={onClose} />
        <View style={{ flex: 1, alignItems: 'center' }} pointerEvents="none">
          <LiquidGlass radius={22} variant="clear" style={styles.pill}>
            <Text accessibilityRole="header" numberOfLines={1} style={{ fontFamily: t.font.family.semibold, fontSize: 15, lineHeight: 20, color: '#F4F8FC' }}>
              {top ? 'From above' : 'From the side · optional'}
            </Text>
          </LiquidGlass>
        </View>
        {!mountError ? (
          <LiquidButton
            icon="zap"
            variant="clear"
            tone={torch ? 'water' : undefined}
            accessibilityLabel={torch ? 'Turn the light off' : 'Turn the light on'}
            onPress={() => setTorch((v) => !v)}
          />
        ) : (
          <View style={{ width: 44 }} />
        )}
      </View>

      <View style={[styles.hints, { top: insets.top + 68 }]} pointerEvents="none">
        {!mountError ? <Hint icon={tiltHint.icon} text={tiltHint.text} tone={tiltHint.tone} /> : null}
        {dark && !torch ? <Hint icon="info" text="It's dark here. Find more light, or turn on the light" tone="warn" /> : null}
        {failed ? <Hint icon="alert" text={failed} tone="warn" /> : null}
      </View>

      {/* Bottom: gallery, shutter, then describe (top) or skip (side). */}
      <View style={[styles.bottom, { paddingBottom: insets.bottom + 18 }]}>
        <Text style={{ textAlign: 'center', fontFamily: t.font.family.regular, fontSize: 14, lineHeight: 19, color: 'rgba(244,248,252,0.86)', paddingHorizontal: 24 }}>
          {top ? 'Photo 1 of 2 · a side photo next is optional' : 'Photo 2 of 2 · helps with bowls, curries and glasses'}
        </Text>
        <View style={styles.controls}>
          <View style={styles.side}>
            {!top && topUri ? (
              <Image source={{ uri: topUri }} style={styles.thumb} contentFit="cover" accessibilityLabel="Your photo from above" />
            ) : (
              <LiquidButton icon="image" size={52} variant="clear" accessibilityLabel="Choose a photo from your gallery" onPress={onGallery} />
            )}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={top ? 'Take the photo from above' : 'Take the side photo'}
            accessibilityState={{ disabled: !ready || busy || mountError }}
            disabled={!ready || busy || mountError}
            onPress={() => void shoot()}
            style={({ pressed }) => [styles.shutter, { opacity: !ready || mountError ? 0.45 : 1, transform: [{ scale: pressed ? 0.94 : 1 }] }]}
          >
            <View style={styles.shutterCore}>{busy ? <ActivityIndicator color="#141519" accessibilityLabel="Preparing the photo" /> : null}</View>
          </Pressable>
          <View style={styles.side}>
            {top ? (
              onDescribe ? (
                <LiquidButton icon="edit" size={52} variant="clear" accessibilityLabel="Describe the meal in words instead" onPress={onDescribe} />
              ) : null
            ) : (
              <LiquidButton label="Skip" variant="clear" accessibilityLabel="Skip the side photo" onPress={() => onSkip?.()} />
            )}
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0C0E12' },
  center: { alignItems: 'center', justifyContent: 'center' },
  shade: { position: 'absolute', left: 0, right: 0 },
  top: { position: 'absolute', left: 14, right: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  pill: { height: 44, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18 },
  hints: { position: 'absolute', left: 20, right: 20, alignItems: 'center', gap: 8 },
  hint: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 18, backgroundColor: 'rgba(14,15,18,0.66)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', maxWidth: 360 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, gap: 18 },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 28 },
  side: { width: 88, alignItems: 'center' },
  thumb: { width: 52, height: 52, borderRadius: 14, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.7)' },
  shutter: { width: 80, height: 80, borderRadius: 40, borderWidth: 4, borderColor: 'rgba(255,255,255,0.92)', alignItems: 'center', justifyContent: 'center' },
  shutterCore: { width: 62, height: 62, borderRadius: 31, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
});
