import type { Food, Meal } from '@fitcraft/shared';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { INK } from '@/components/activity/Parts';
import { Canvas, canvasBase } from '@/components/frost/Canvas';
import { LiquidButton, LiquidGlass } from '@/components/frost/Liquid';
import { ACCENT, NeuButton, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { Button, Enter, InlineMessage, Text, TextField } from '@/components/ui';
import { useTrackDraft } from '@/features/track/draftStore';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

const VALID = /^\d{8,14}$/;

/**
 * Scan a packaged food's barcode (EAN/UPC). Known products open the portion
 * screen; unknown ones say so and offer search. The number can also be typed.
 */
export default function ScanBarcode() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { meal = 'breakfast', date } = useLocalSearchParams<{ meal?: Meal; date?: string }>();
  const selectFood = useTrackDraft((s) => s.selectFood);
  const [permission, requestPermission] = useCameraPermissions();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const last = useRef<string | null>(null);
  const blocked = permission?.canAskAgain === false;

  const lookUp = async (code: string) => {
    if (busy || !VALID.test(code)) return;
    setBusy(true);
    setMessage(null);
    try {
      const food = await api.get<Food>(`/foods/barcode/${code}`);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      selectFood(food, 'barcode');
      router.replace({ pathname: '/track/food/portion', params: { meal, date } });
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      setMessage(e instanceof ApiError && e.status === 404 ? `No product found for ${code}. Try searching by name instead.` : errorMessage(e));
      setBusy(false);
    }
  };

  const onScanned = (r: BarcodeScanningResult) => {
    if (r.data === last.current) return;
    last.current = r.data;
    void lookUp(r.data);
  };

  const meta = { fontFamily: t.font.family.regular, fontSize: 13.5, lineHeight: 19, color: INK.meta } as const;

  return (
    <View style={{ flex: 1, backgroundColor: canvasBase('base') }}>
      <Canvas />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={[styles.camera, { marginTop: insets.top + 66 }]}>
          {permission?.granted ? (
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e'] }}
              onBarcodeScanned={busy ? undefined : onScanned}
            />
          ) : !permission ? (
            // The camera permission is still being read: the dark frame alone, never a flash of the "Allow camera" prompt.
            <View accessible accessibilityRole="progressbar" accessibilityLabel="Starting the camera" style={StyleSheet.absoluteFill} />
          ) : (
            <Enter style={[StyleSheet.absoluteFill, styles.center, { padding: 24, gap: 12 }]}>
              <View style={{ width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.action.soft }}>
                <Icon name="barcode" size={32} color={TONE.action.ink} />
              </View>
              <Text accessibilityRole="header" style={{ textAlign: 'center', fontFamily: t.font.family.semibold, fontSize: 20, lineHeight: 26, color: INK.title }}>
                {blocked ? 'Camera access is off' : 'Point the camera at a barcode'}
              </Text>
              <Text style={{ textAlign: 'center', fontFamily: t.font.family.regular, fontSize: 15, lineHeight: 22, color: INK.body, maxWidth: 300 }}>
                {blocked
                  ? 'Allow the camera for FitCraft in your phone settings, or type the barcode number below.'
                  : 'FitCraft only uses the camera while this screen is open. Nothing is recorded.'}
              </Text>
              <Button label={blocked ? 'Camera blocked in settings' : 'Allow camera'} icon="camera" disabled={blocked} onPress={() => void requestPermission()} />
            </Enter>
          )}
          {permission?.granted ? (
            <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
              <View style={[styles.frame, { borderColor: busy ? ACCENT.ink : 'rgba(255,255,255,0.85)' }]} />
              {busy ? <ActivityIndicator color="#FFFFFF" style={{ position: 'absolute' }} accessibilityLabel="Looking up this barcode" /> : null}
            </View>
          ) : null}
        </View>

        <Enter index={1} style={{ paddingHorizontal: 20, paddingTop: 20, gap: 14, paddingBottom: insets.bottom + 16 }}>
          <Text style={meta}>Works for packaged foods. Products come from FitCraft&apos;s database and Open Food Facts; always check the label.</Text>
          {message ? <InlineMessage tone="warning" text={message} /> : null}
          <TextField
            label="Or type the barcode number"
            value={typed}
            onChangeText={(v) => setTyped(v.replace(/\D/g, '').slice(0, 14))}
            keyboardType="number-pad"
            returnKeyType="search"
            onSubmitEditing={() => void lookUp(typed)}
            right={<Icon name="barcode" size={18} color={INK.meta} />}
          />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button label={busy ? 'Looking up…' : 'Look up'} style={{ flex: 1 }} disabled={!VALID.test(typed)} loading={busy} onPress={() => void lookUp(typed)} />
            <NeuButton label="Search by name" style={{ flex: 1 }} onPress={() => router.back()} />
          </View>
        </Enter>
      </KeyboardAvoidingView>

      <View style={[styles.top, { top: insets.top + 10 }]}>
        <LiquidButton icon="chevronLeft" accessibilityLabel="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/track'))} />
        <View style={{ flex: 1, alignItems: 'center' }} pointerEvents="none">
          <LiquidGlass radius={22} style={styles.pill}>
            <Text accessibilityRole="header" numberOfLines={1} style={{ fontFamily: t.font.family.semibold, fontSize: 15, lineHeight: 20, color: '#F4F8FC' }}>
              Scan barcode
            </Text>
          </LiquidGlass>
        </View>
        <View style={{ width: 44 }} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  camera: { flex: 1, minHeight: 180, marginHorizontal: 20, borderRadius: 28, overflow: 'hidden', backgroundColor: '#0C0E12' },
  center: { alignItems: 'center', justifyContent: 'center' },
  frame: { width: '78%', height: 150, borderRadius: 20, borderWidth: 3 },
  top: { position: 'absolute', left: 14, right: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  pill: { height: 44, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18 },
});
