import { View } from 'react-native';

import type { StartRadarProps } from './StartRadarCanvas';
import { skiaWeb } from './web';

export const StartRadar = skiaWeb<StartRadarProps>(
  () => import('./StartRadarCanvas'),
  (p) => <View style={{ width: p.size, height: p.size }} />,
);
export type { StartRadarProps };
