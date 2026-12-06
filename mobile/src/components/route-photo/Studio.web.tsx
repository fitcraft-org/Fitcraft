import { View } from 'react-native';

import { SKIA_WEB, WithSkiaWeb } from '@/components/skia/web';

import type { StudioProps } from './types';

/** Web preview: loads Skia (CanvasKit) first, then draws the same photo. */
export function Studio(props: StudioProps) {
  return (
    <WithSkiaWeb
      opts={SKIA_WEB}
      getComponent={() => import('./StudioCanvas')}
      fallback={<View style={{ width: props.width, height: props.width * 1.25, backgroundColor: '#121822' }} />}
      componentProps={props}
    />
  );
}
