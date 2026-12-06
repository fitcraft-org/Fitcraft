import { View } from 'react-native';

import type { HaloRingProps } from './HaloRingCanvas';
import { skiaWeb } from './web';

export const HaloRing = skiaWeb<HaloRingProps>(
  () => import('./HaloRingCanvas'),
  (p) => <View style={{ width: p.size, height: p.size, borderRadius: p.size / 2, borderWidth: p.stroke ?? 3, borderColor: '#8DBBFF' }} />,
);
export type { HaloRingProps };
