import { View } from 'react-native';

import type { BloomRingsProps } from './BloomRingsCanvas';
import { skiaWeb } from './web';

export const BloomRings = skiaWeb<BloomRingsProps>(
  () => import('./BloomRingsCanvas'),
  (p) => <View style={{ width: p.size, height: p.size }} />,
);
export type { BloomRing, BloomRingsProps } from './BloomRingsCanvas';
