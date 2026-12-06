import { WithSkiaWeb } from '@shopify/react-native-skia/lib/module/web';
import type { ComponentType, ReactElement } from 'react';

/** CanvasKit (Skia for the browser) is served from public/, copied from canvaskit-wasm by `pnpm skia:web`. */
export const SKIA_WEB = { locateFile: (file: string) => `/${file}` };

export { WithSkiaWeb };

/** Web wrapper for a Skia component: loads CanvasKit first, showing `fallback` meanwhile. */
export function skiaWeb<P extends object>(load: () => Promise<{ default: ComponentType<P> }>, fallback: (props: P) => ReactElement) {
  return function SkiaWebComponent(props: P) {
    return <WithSkiaWeb opts={SKIA_WEB} getComponent={load} fallback={fallback(props)} componentProps={props} />;
  };
}
