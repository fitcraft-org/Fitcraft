/** "#RRGGBB" to the [r, g, b, a] floats Skia uniforms expect. */
export function rgba(hex: string, a = 1): [number, number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255, a];
}

/** The assistant's light: the action blue flowing into calm violet, with a soft white. */
export const BLOOM = { c1: '#8DBBFF', c2: '#E4E0FF', c3: '#8C7BFF' } as const;
