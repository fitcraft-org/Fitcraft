import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

import type { MapCommand } from './mapHtml';

export interface MapFrameHandle {
  batch(cmds: MapCommand[]): void;
}

export interface MapFrameProps {
  html: string;
  onMessage: (m: string) => void;
  onFail: (why: string) => void;
  background: string;
  style?: StyleProp<ViewStyle>;
  ref?: Ref<MapFrameHandle>;
}

/** Web: the same map page in an iframe. */
export function MapFrame({ html, onMessage, background, ref }: MapFrameProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  // A blob URL gives the page this site's origin; as srcdoc its origin is null and MapLibre's tile worker stalls.
  const [src] = useState(() => URL.createObjectURL(new Blob([html], { type: 'text/html' })));
  useEffect(() => () => URL.revokeObjectURL(src), [src]);

  const latest = useRef(onMessage);
  useEffect(() => {
    latest.current = onMessage;
  });
  useEffect(() => {
    const listen = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || typeof e.data !== 'string') return;
      latest.current(e.data);
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, []);

  useImperativeHandle(ref, () => ({
    batch: (cmds) => {
      // Parsed inside the page, so MapLibre gets arrays from its own window.
      const w = frame.current?.contentWindow as unknown as { fc?: { batch(c: unknown): void }; JSON: JSON } | null;
      w?.fc?.batch(w.JSON.parse(JSON.stringify(cmds)));
    },
  }));

  return <iframe ref={frame} src={src} title="Map" style={{ border: 0, width: '100%', height: '100%', display: 'block', background }} />;
}
