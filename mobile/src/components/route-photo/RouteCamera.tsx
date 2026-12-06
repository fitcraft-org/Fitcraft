import { CameraView } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LiquidButton, LiquidGlass } from '@/components/frost/Liquid';
import { Icon } from '@/components/Icon';
import { AnimatedIcon } from '@/components/motion';
import { Text } from '@/components/ui';
import { useTheme } from '@/theme';

import type { BackgroundPhoto } from './actions';

const BAR = 56;
const CONTROLS = 168;

/**
 * A full-screen camera for the route photo. The live view is the camera's own
 * 3:4 frame, and the 4:5 window inside it is exactly what the photo keeps, so
 * you can frame the shot before your route and numbers go on top.
 */
export function RouteCamera({ visible, onClose, onShot, onGallery }: { visible: boolean; onClose: () => void; onShot: (photo: BackgroundPhoto) => void; onGallery: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const camera = useRef<CameraView>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [facing, setFacing] = useState<'back' | 'front'>('back');
  const [shots, setShots] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  const [mountError, setMountError] = useState(false);

  // The 3:4 live view, as large as fits between the top bar and the controls.
  const room = height - insets.top - insets.bottom - BAR - CONTROLS;
  const boxW = Math.min(width, room * 0.75);
  const boxH = boxW * (4 / 3);
  // The 4:5 window the photo keeps (cover crop of a 3:4 picture).
  const keepH = boxW * 1.25;
  const sliver = (boxH - keepH) / 2;

  const shoot = async () => {
    if (!ready || busy || !camera.current) return;
    setBusy(true);
    setFailed(null);
    setShots((n) => n + 1);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    try {
      const pic = await camera.current.takePictureAsync({ quality: 0.92, exif: false });
      if (!pic?.uri) throw new Error('No photo');
      onShot({ uri: pic.uri, width: pic.width, height: pic.height });
    } catch {
      setFailed("Couldn't take the photo. Try again, or choose one from your gallery.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.root}>
        <View style={{ height: insets.top + BAR, paddingTop: insets.top, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <LiquidButton icon="close" variant="clear" accessibilityLabel="Close the camera" onPress={onClose} />
          <View style={{ flex: 1, alignItems: 'center' }} pointerEvents="none">
            <LiquidGlass radius={22} variant="clear" style={styles.pill}>
              <Text accessibilityRole="header" numberOfLines={1} style={{ fontFamily: t.font.family.semibold, fontSize: 15, lineHeight: 20, color: '#F4F8FC' }}>
                Photo with route
              </Text>
            </LiquidGlass>
          </View>
          <View style={{ width: 44 }} />
        </View>

        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: boxW, height: boxH, overflow: 'hidden', borderRadius: 4, backgroundColor: '#0C0E12' }}>
            {mountError ? (
              <View style={[StyleSheet.absoluteFill, styles.center, { padding: 28, gap: 10 }]}>
                <Icon name="camera" size={30} color="#A9B6C6" />
                <Text style={{ textAlign: 'center', fontFamily: t.font.family.semibold, fontSize: 17, lineHeight: 23, color: '#EEF3F9' }}>The camera couldn&apos;t start</Text>
                <Text style={{ textAlign: 'center', fontFamily: t.font.family.regular, fontSize: 15, lineHeight: 22, color: '#C8D3E0' }}>Choose a photo from your gallery instead.</Text>
              </View>
            ) : visible ? (
              <CameraView
                ref={camera}
                style={StyleSheet.absoluteFill}
                facing={facing}
                mode="picture"
                ratio="4:3"
                animateShutter
                onCameraReady={() => setReady(true)}
                onMountError={() => setMountError(true)}
              />
            ) : null}
            {/* What the photo leaves out: dimmed above and below the 4:5 window. */}
            {!mountError ? (
              <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                <View style={[styles.dim, { height: sliver }]} />
                <View style={{ height: keepH, borderTopWidth: 1, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.4)' }} />
                <View style={[styles.dim, { height: sliver }]} />
              </View>
            ) : null}
          </View>
        </View>

        <View style={{ height: CONTROLS + insets.bottom, paddingBottom: insets.bottom, justifyContent: 'center', gap: 16 }}>
          <Text accessibilityLiveRegion="polite" style={{ textAlign: 'center', paddingHorizontal: 28, fontFamily: t.font.family.regular, fontSize: 14, lineHeight: 19, color: failed ? t.colors.warning : 'rgba(244,248,252,0.86)' }}>
            {failed ?? 'Your route and numbers go on top. You can move them after.'}
          </Text>
          <View style={styles.controls}>
            <View style={styles.side}>
              <LiquidButton icon="image" size={52} variant="clear" accessibilityLabel="Choose a photo from your gallery" onPress={onGallery} />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Take the photo"
              accessibilityState={{ disabled: !ready || busy || mountError, busy }}
              disabled={!ready || busy || mountError}
              onPress={() => void shoot()}
              style={({ pressed }) => [styles.shutter, { opacity: !ready || mountError ? 0.45 : 1, transform: [{ scale: pressed ? 0.94 : 1 }] }]}
            >
              <View style={styles.shutterCore}>{busy ? <ActivityIndicator color="#141519" /> : <AnimatedIcon preset="shutter" size={28} color="#141519" playKey={shots} />}</View>
            </Pressable>
            <View style={styles.side}>
              {!mountError ? (
                <LiquidButton
                  icon="cameraFlip"
                  size={52}
                  variant="clear"
                  accessibilityLabel={facing === 'back' ? 'Switch to the front camera' : 'Switch to the back camera'}
                  onPress={() => setFacing((f) => (f === 'back' ? 'front' : 'back'))}
                />
              ) : null}
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#07090C' },
  center: { alignItems: 'center', justifyContent: 'center' },
  pill: { height: 44, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18 },
  dim: { backgroundColor: 'rgba(7,9,12,0.55)' },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 32 },
  side: { width: 72, alignItems: 'center' },
  shutter: { width: 80, height: 80, borderRadius: 40, borderWidth: 4, borderColor: 'rgba(255,255,255,0.92)', alignItems: 'center', justifyContent: 'center' },
  shutterCore: { width: 62, height: 62, borderRadius: 31, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
});
