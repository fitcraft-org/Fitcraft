import type { MutableRefObject } from 'react';

import type { OverlayPlace, PhotoStat, TemplateKey } from './model';
import type { Pt } from './geometry';

/** Draws the photo at full size (1080 x 1350) and returns it as JPEG bytes. */
export type Exporter = () => Promise<Uint8Array | null>;

export interface StudioProps {
  /** Preview width in points; the height follows at 4:5. */
  width: number;
  /** The background photo (a local file), or null for the dark card. */
  photoUri: string | null;
  template: TemplateKey;
  place: OverlayPlace;
  route: Pt[];
  stats: PhotoStat[];
  title: string;
  subtitle: string;
  /** Filled with the export function once fonts and the photo have loaded. */
  exporterRef: MutableRefObject<Exporter | null>;
  /** True once the preview can draw (fonts and photo loaded). */
  onReady?: (ready: boolean) => void;
  /** The photo could not be opened. */
  onPhotoError?: () => void;
  accessibilityLabel: string;
}
