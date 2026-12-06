import { View } from 'react-native';

import type { LiquidOrbProps } from './LiquidOrbCanvas';
import { SKIA_WEB, WithSkiaWeb } from './web';

/** Web preview: loads Skia in the browser first, then draws the same orb. */
export function LiquidOrb(props: LiquidOrbProps) {
  return (
    <WithSkiaWeb
      opts={SKIA_WEB}
      getComponent={() => import('./LiquidOrbCanvas')}
      fallback={<View style={{ width: props.size, height: props.size, borderRadius: props.size / 2, backgroundColor: '#5C80B8' }} />}
      componentProps={props}
    />
  );
}
export type { LiquidOrbProps };
