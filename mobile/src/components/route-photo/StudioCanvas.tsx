import { Geist_500Medium } from '@expo-google-fonts/geist/500Medium';
import { Geist_600SemiBold } from '@expo-google-fonts/geist/600SemiBold';
import { Sora_300Light } from '@expo-google-fonts/sora/300Light';
import { Sora_400Regular } from '@expo-google-fonts/sora/400Regular';
import { Canvas, Group, ImageFormat, drawAsImage, useImage, useTypeface } from '@shopify/react-native-skia';
import { useEffect, useMemo } from 'react';

import { PHOTO_H, PHOTO_W } from './model';
import { RoutePhotoScene, type SceneProps } from './scene';
import type { StudioProps } from './types';

const GRAIN = require('../../../assets/textures/grain.png');

/**
 * The live preview of the route photo (Skia), and its export: the same scene
 * drawn off screen at 1080 x 1350 and encoded as JPEG.
 */
export default function StudioCanvas({ width, photoUri, template, place, route, stats, title, subtitle, exporterRef, onReady, onPhotoError, accessibilityLabel }: StudioProps) {
  const label = useTypeface(Geist_500Medium);
  const strong = useTypeface(Geist_600SemiBold);
  const number = useTypeface(Sora_300Light);
  const numberSmall = useTypeface(Sora_400Regular);
  const grain = useImage(GRAIN);
  const photo = useImage(photoUri ?? null, () => onPhotoError?.());

  const fonts = useMemo(() => (label && strong && number && numberSmall ? { label, strong, number, numberSmall } : null), [label, strong, number, numberSmall]);
  // While a new photo loads, keep drawing nothing rather than the wrong background.
  const photoReady = !photoUri || !!photo;
  const scene: SceneProps | null = fonts && photoReady ? { fonts, photo: photoUri ? photo : null, grain, template, place, route, stats, title, subtitle } : null;
  const ready = !!scene;

  useEffect(() => {
    exporterRef.current = scene
      ? async () => {
          const image = await drawAsImage(<RoutePhotoScene {...scene} />, { width: PHOTO_W, height: PHOTO_H });
          if (!image) return null;
          try {
            return image.encodeToBytes(ImageFormat.JPEG, 92);
          } finally {
            image.dispose?.();
          }
        }
      : null;
  });

  useEffect(() => {
    onReady?.(ready);
  }, [ready, onReady]);

  return (
    <Canvas style={{ width, height: width * (PHOTO_H / PHOTO_W) }} accessibilityRole="image" accessibilityLabel={accessibilityLabel}>
      {scene ? (
        <Group transform={[{ scale: width / PHOTO_W }]}>
          <RoutePhotoScene {...scene} />
        </Group>
      ) : null}
    </Canvas>
  );
}
