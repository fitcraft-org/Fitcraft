import { REEL_MAX_SECONDS } from '@fitcraft/shared';
import { CameraView, useCameraPermissions, useMicrophonePermissions, type CameraType } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import { font } from '@fitcraft/ui-tokens';

import { INK } from '@/components/activity/Parts';
import { LiquidButton } from '@/components/frost/Liquid';
import { NeuButton, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { Text } from '@/components/ui';
import { reelLength } from '@/features/reels/format';
import { checkReelVideo, VideoRejected, type ReelVideoFile } from '@/lib/media';

const RING = 88;
const R = 40;
const C = 2 * Math.PI * R;

/** The explanation before the camera and microphone prompts, or the way back when they are blocked. */
function Permission({ blocked, onAllow, onChoose, onClose }: { blocked: boolean; onAllow: () => void; onChoose: () => void; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.perm, { paddingTop: insets.top + 72, paddingBottom: insets.bottom + 20 }]}>
      <View style={{ flex: 1, justifyContent: 'center', gap: 16 }}>
        <View style={styles.permWell}>
          <Icon name="video" size={30} color={TONE.move.ink} />
        </View>
        <Text accessibilityRole="header" style={{ fontFamily: font.family.semibold, fontSize: 24, lineHeight: 30, color: INK.title }}>
          {blocked ? 'Camera access is off' : 'Record a reel'}
        </Text>
        <Text style={{ fontFamily: font.family.regular, fontSize: 16, lineHeight: 24, color: INK.body }}>
          {blocked
            ? 'To record in FitCraft, allow the camera and microphone for FitCraft in your phone settings.'
            : 'FitCraft uses the camera and microphone only while you record a reel. Nothing is saved or shared until you post it.'}
        </Text>
        <View style={{ gap: 4, marginTop: 8 }}>
          <Text style={{ fontFamily: font.family.semibold, fontSize: 15, lineHeight: 20, color: INK.title }}>If you say no</Text>
          <Text style={{ fontFamily: font.family.regular, fontSize: 15, lineHeight: 22, color: INK.muted }}>You can still choose a video from your gallery.</Text>
        </View>
      </View>
      <View style={{ gap: 10 }}>
        {blocked ? (
          <NeuButton label="Open settings" icon="settings" wellIcon height={56} onPress={() => void Linking.openSettings()} />
        ) : (
          <NeuButton label="Allow camera and microphone" icon="camera" wellIcon height={56} onPress={onAllow} />
        )}
        <NeuButton label="Choose a video instead" icon="galleryAdd" onPress={onChoose} />
      </View>
      <View style={[styles.close, { top: insets.top + 10 }]}>
        <LiquidButton icon="close" accessibilityLabel="Close" onPress={onClose} />
      </View>
    </View>
  );
}

/**
 * Record a reel in FitCraft: 720p H.264, up to 60 seconds, with a ring that
 * fills as the minute runs and a button to flip the camera. No filters.
 * Recording only exists in the app; the web preview says so.
 */
export function Recorder({ onDone, onChoose, onClose }: { onDone: (v: ReelVideoFile) => void; onChoose: () => void; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [cam, requestCam] = useCameraPermissions();
  const [mic, requestMic] = useMicrophonePermissions();
  const camera = useRef<CameraView>(null);
  const [facing, setFacing] = useState<CameraType>('back');
  const [ready, setReady] = useState(false);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const last = useRef({ duration: 0, size: 0, startedAt: 0 });

  // Leaving the app stops a recording (what was filmed so far is kept).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active' && recording) camera.current?.stopRecording();
    });
    return () => sub.remove();
  }, [recording]);

  if (Platform.OS === 'web') {
    return (
      <View style={[styles.perm, { paddingTop: insets.top + 72, paddingBottom: insets.bottom + 20, justifyContent: 'center', gap: 16 }]}>
        <View style={styles.permWell}>
          <Icon name="video" size={30} color={TONE.move.ink} />
        </View>
        <Text accessibilityRole="header" style={{ fontFamily: font.family.semibold, fontSize: 24, lineHeight: 30, color: INK.title }}>
          Recording works in the FitCraft app
        </Text>
        <Text style={{ fontFamily: font.family.regular, fontSize: 16, lineHeight: 24, color: INK.body }}>Open FitCraft on your phone to record, or choose a video here.</Text>
        <NeuButton label="Choose a video" icon="galleryAdd" onPress={onChoose} />
        <View style={[styles.close, { top: insets.top + 10 }]}>
          <LiquidButton icon="close" accessibilityLabel="Close" onPress={onClose} />
        </View>
      </View>
    );
  }

  if (!cam) return <View style={{ flex: 1, backgroundColor: '#000' }} />;
  const askMic = !mic?.granted && mic?.canAskAgain !== false;
  if (!cam.granted || askMic) {
    const blocked = !cam.granted && !cam.canAskAgain;
    return (
      <Permission
        blocked={blocked}
        onAllow={() =>
          void (async () => {
            const c = cam.granted ? cam : await requestCam();
            if (c.granted && !mic?.granted) await requestMic();
          })()
        }
        onChoose={onChoose}
        onClose={onClose}
      />
    );
  }
  const silent = !mic?.granted;

  const start = async () => {
    if (!camera.current || !ready || recording) return;
    setMessage(null);
    setSeconds(0);
    last.current = { duration: 0, size: 0, startedAt: Date.now() };
    setRecording(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    try {
      const res = await camera.current.recordAsync({ maxDuration: REEL_MAX_SECONDS, progressUpdateInterval: 250, ...(Platform.OS === 'ios' ? { codec: 'avc1' as const } : null) });
      setRecording(false);
      if (!res?.uri) return;
      const duration = last.current.duration || (Date.now() - last.current.startedAt) / 1000;
      if (duration < 1) {
        setMessage('Hold on a little longer: reels are at least one second.');
        return;
      }
      onDone(
        checkReelVideo({
          uri: res.uri,
          durationSeconds: Math.min(REEL_MAX_SECONDS, duration),
          width: 720,
          height: 1280,
          fileSize: last.current.size || null,
          mimeType: Platform.OS === 'ios' ? 'video/quicktime' : 'video/mp4',
          source: 'camera',
        }),
      );
    } catch (e) {
      setRecording(false);
      setMessage(e instanceof VideoRejected ? e.message : "The recording didn't work. Please try again.");
    }
  };
  const stop = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    camera.current?.stopRecording();
  };

  const share = Math.min(1, seconds / REEL_MAX_SECONDS);

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <CameraView
        ref={camera}
        style={StyleSheet.absoluteFill}
        mode="video"
        facing={facing}
        videoQuality="720p"
        mute={silent}
        onCameraReady={() => setReady(true)}
        onMountError={() => setMessage("The camera couldn't start. Close and try again.")}
        onRecordingProgress={({ duration, fileSize }) => {
          last.current.duration = duration;
          last.current.size = fileSize;
          setSeconds(duration);
        }}
      />

      <View style={[styles.topBar, { top: insets.top + 10 }]}>
        <LiquidButton variant="clear" icon="close" accessibilityLabel={recording ? 'Stop and close' : 'Close the camera'} onPress={() => (recording ? stop() : onClose())} />
        <View style={{ flex: 1, alignItems: 'center' }}>
          {recording ? (
            <View style={styles.timer} accessibilityLiveRegion="polite" accessibilityLabel={`Recording, ${Math.floor(seconds)} of 60 seconds`}>
              <Text style={{ fontFamily: font.family.metric, fontSize: 15, lineHeight: 20, color: '#F4F8FC', fontVariant: ['tabular-nums'] }}>
                {reelLength(seconds)} / 1:00
              </Text>
            </View>
          ) : null}
        </View>
        <View style={{ width: 44 }} />
      </View>

      <View style={[styles.bottom, { paddingBottom: insets.bottom + 26 }]}>
        {message ? (
          <View style={styles.note}>
            <Text style={{ textAlign: 'center', fontFamily: font.family.medium, fontSize: 14, lineHeight: 19, color: '#F4F8FC' }}>{message}</Text>
          </View>
        ) : silent ? (
          <View style={styles.note}>
            <Text style={{ textAlign: 'center', fontFamily: font.family.regular, fontSize: 14, lineHeight: 19, color: '#F4F8FC' }}>Recording without sound. Allow the microphone in Settings to add it.</Text>
          </View>
        ) : null}
        <View style={styles.controls}>
          <LiquidButton variant="clear" size={52} icon="galleryAdd" accessibilityLabel="Choose a video instead" disabled={recording} onPress={onChoose} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={recording ? 'Stop recording' : 'Start recording, up to 60 seconds'}
            accessibilityState={{ disabled: !ready, busy: recording }}
            disabled={!ready}
            onPress={() => (recording ? stop() : void start())}
            style={({ pressed }) => [styles.shutter, { opacity: ready ? 1 : 0.5, transform: [{ scale: pressed ? 0.94 : 1 }] }]}
          >
            <Svg width={RING} height={RING} style={StyleSheet.absoluteFill}>
              <Circle cx={RING / 2} cy={RING / 2} r={R} stroke="rgba(255,255,255,0.35)" strokeWidth={4} fill="none" />
              {recording ? (
                <Circle cx={RING / 2} cy={RING / 2} r={R} stroke={TONE.move.ink} strokeWidth={4} fill="none" strokeLinecap="round" strokeDasharray={`${C} ${C}`} strokeDashoffset={C * (1 - share)} transform={`rotate(-90 ${RING / 2} ${RING / 2})`} />
              ) : null}
            </Svg>
            <View style={recording ? styles.stopMark : styles.recMark} />
          </Pressable>
          <LiquidButton variant="clear" size={52} icon="cameraFlip" accessibilityLabel={facing === 'back' ? 'Switch to the front camera' : 'Switch to the back camera'} disabled={recording} onPress={() => setFacing((f) => (f === 'back' ? 'front' : 'back'))} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  perm: { flex: 1, paddingHorizontal: 24, backgroundColor: '#141519' },
  permWell: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.move.soft },
  close: { position: 'absolute', left: 14 },
  topBar: { position: 'absolute', left: 14, right: 14, flexDirection: 'row', alignItems: 'center' },
  timer: { height: 36, paddingHorizontal: 14, borderRadius: 18, justifyContent: 'center', backgroundColor: 'rgba(14,15,18,0.6)' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center', gap: 18 },
  note: { marginHorizontal: 24, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, backgroundColor: 'rgba(14,15,18,0.66)' },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly', alignSelf: 'stretch' },
  shutter: { width: RING, height: RING, alignItems: 'center', justifyContent: 'center' },
  recMark: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#F4F8FC' },
  stopMark: { width: 30, height: 30, borderRadius: 8, backgroundColor: TONE.move.ink },
});
