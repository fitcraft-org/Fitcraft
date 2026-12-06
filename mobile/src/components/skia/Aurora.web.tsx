import { View } from 'react-native';

import type { AuroraProps } from './AuroraCanvas';
import { SKIA_WEB, WithSkiaWeb } from './web';

/** Web preview: loads Skia in the browser first, then draws the same aurora. */
export function Aurora(props: AuroraProps) {
  return <WithSkiaWeb opts={SKIA_WEB} getComponent={() => import('./AuroraCanvas')} fallback={<View style={{ width: props.width, height: props.height, backgroundColor: props.background }} />} componentProps={props} />;
}
export type { AuroraProps };
