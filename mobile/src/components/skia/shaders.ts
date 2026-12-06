/**
 * Skia runtime shaders (SkSL) for FitCraft's living graphics. Colours arrive
 * as uniforms so the palette lives in the design tokens, not here.
 */

/** Shared value-noise and fractal noise helpers. */
const NOISE = `
float hash(float2 p) {
  p = fract(p * float2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(float2 p) {
  float2 i = floor(p);
  float2 f = fract(p);
  float2 u = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + float2(1.0, 0.0));
  float c = hash(i + float2(0.0, 1.0));
  float d = hash(i + float2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(float2 p) {
  float v = 0.0;
  float amp = 0.5;
  for (int k = 0; k < 4; k++) {
    v += amp * noise(p);
    p = p * 2.03 + float2(1.7, 9.2);
    amp *= 0.5;
  }
  return v;
}
`;

/**
 * The AI orb: a glass sphere of flowing colour. `energy` (0–1) speeds the
 * swirl while the assistant is thinking; `pulse` (0–1) brightens it briefly
 * as each word arrives.
 */
export const ORB_SKSL = `
uniform float2 size;
uniform float time;
uniform float energy;
uniform float pulse;
uniform half4 c1;
uniform half4 c2;
uniform half4 c3;
${NOISE}
half4 main(float2 xy) {
  float2 uv = (xy - 0.5 * size) / (0.5 * min(size.x, size.y));
  float r = length(uv);
  if (r > 1.0) { return half4(0.0); }
  float z = sqrt(max(0.0, 1.0 - r * r));
  float t = time * (0.22 + 0.9 * energy);

  // Look "into" the sphere: bend the coordinates with depth, then swirl.
  float2 p = uv * (1.25 + 0.35 * z);
  float ang = 0.6 * t + 1.4 * (1.0 - r);
  p = float2(p.x * cos(ang) - p.y * sin(ang), p.x * sin(ang) + p.y * cos(ang));
  p += 0.3 * float2(sin(t + p.y * 2.3), cos(1.3 * t + p.x * 1.9));
  float n1 = fbm(p * 1.6 + float2(0.4 * t, -0.3 * t));
  float n2 = fbm(p * 2.2 - float2(0.2 * t, 0.5 * t) + n1);

  // Deep graphite in the troughs gives the colour somewhere to flow from.
  half3 deep = half3(0.06, 0.07, 0.10);
  half3 col = mix(c1.rgb, c2.rgb, half(smoothstep(0.3, 0.8, n1)));
  col = mix(col, c3.rgb, half(0.8 * smoothstep(0.5, 0.9, n2)));
  col = mix(deep, col, half(smoothstep(0.18, 0.62, n1 * 0.6 + n2 * 0.6)));
  col *= half(0.28 + 0.78 * z);
  col += half(0.25 * pulse) * c2.rgb;

  // Glass: a thin rim of light and a small specular highlight up-left.
  float rim = smoothstep(0.82, 1.0, r);
  col += half(0.45 * rim) * mix(c1.rgb, c3.rgb, half(0.5 + 0.5 * sin(t)));
  float hl = smoothstep(0.26, 0.0, length(uv - float2(-0.36, -0.44)));
  col += half(0.42 * hl);

  float a = 1.0 - smoothstep(0.975, 1.0, r);
  return half4(col * half(a), half(a));
}
`;

/**
 * Aurora: slow, very faint ribbons of light across the top of a screen,
 * fading into the background colour towards the bottom.
 */
export const AURORA_SKSL = `
uniform float2 size;
uniform float time;
uniform half4 bg;
uniform half4 c1;
uniform half4 c2;
uniform half4 c3;
${NOISE}
half4 main(float2 xy) {
  float2 uv = xy / size;
  float aspect = size.x / size.y;
  float2 p = float2(uv.x * aspect, uv.y);
  float t = time * 0.06;

  float n = fbm(p * 1.4 + float2(t, -0.6 * t));
  float band1 = smoothstep(0.22, 0.0, abs(uv.y - (0.20 + 0.10 * sin(2.6 * uv.x + 3.0 * n + t * 4.0))));
  float band2 = smoothstep(0.16, 0.0, abs(uv.y - (0.08 + 0.08 * sin(3.4 * uv.x - 2.0 * n - t * 3.0))));
  float band3 = smoothstep(0.14, 0.0, abs(uv.y - (0.32 + 0.08 * cos(2.0 * uv.x + 2.5 * n + t * 2.0))));

  // Barely there: one colour family (accent, soft white, deeper accent), felt more than seen.
  half3 col = bg.rgb;
  col = mix(col, c1.rgb, half(0.12 * band1));
  col = mix(col, c2.rgb, half(0.06 * band2));
  col = mix(col, c3.rgb, half(0.08 * band3));
  // Fine grain keeps the gradient from banding.
  col += half((hash(xy + time) - 0.5) * 0.02);

  // Fade fully to the background well before the bottom.
  float fade = smoothstep(0.75, 0.1, uv.y);
  return half4(mix(bg.rgb, col, half(fade)), 1.0);
}
`;
