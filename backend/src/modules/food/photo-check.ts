import type { PhotoCheck, PhotoIssue } from '@fitcraft/shared';

/**
 * Simple server checks on a meal photo (no image library): the pixel size
 * read from the JPEG, PNG or WebP header, a very small photo and an extreme
 * aspect ratio. Combined with what the model reports (dark, blurry, angled…).
 */

/** Width and height from the file header, or null when it can't be read. */
export function imageSize(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 30) return null;
  // PNG: IHDR right after the signature.
  if (buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG') return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  // WebP: RIFF....WEBP then VP8 / VP8L / VP8X.
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') {
    const chunk = buf.toString('latin1', 12, 16);
    if (chunk === 'VP8 ' && buf.length >= 30) return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    if (chunk === 'VP8L' && buf.length >= 25) {
      const b = buf.readUInt32LE(21);
      return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
    }
    if (chunk === 'VP8X' && buf.length >= 30) return { width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1 };
    return null;
  }
  // JPEG: walk the markers to the first start-of-frame.
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = buf[i + 1]!;
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      const len = buf.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
      }
      i += 2 + len;
    }
  }
  return null;
}

const MIN_SIDE = 320;
const MAX_ASPECT = 2.5;

/** Issues the server can see on its own. */
export function serverIssues(base64: string): PhotoIssue[] {
  let buf: Buffer;
  try {
    buf = Buffer.from(base64.slice(0, 200_000), 'base64');
  } catch {
    return [];
  }
  const size = imageSize(buf);
  if (!size || !size.width || !size.height) return [];
  const issues: PhotoIssue[] = [];
  if (Math.min(size.width, size.height) < MIN_SIDE) issues.push('blurry');
  if (Math.max(size.width, size.height) / Math.min(size.width, size.height) > MAX_ASPECT) issues.push('cut_off');
  return issues;
}

const TIPS: Record<PhotoIssue, string> = {
  not_food: "We couldn't see any food in this photo.",
  dark: "It's a little dark. Try again near a window or a light.",
  blurry: 'The photo is blurry or very small. Hold still, move a little closer and tap to focus.',
  too_far: 'Move closer so the plate fills most of the photo.',
  cut_off: 'Part of the meal is cut off. Fit the whole plate in the frame.',
  angled: 'Take it from above for the best portion sizes.',
  no_reference: 'Keep the plate or katori edge in the photo so we can judge the size.',
};
const ORDER: PhotoIssue[] = ['not_food', 'dark', 'blurry', 'too_far', 'cut_off', 'angled', 'no_reference'];

/** One check from the model's issues and the server's, with the most useful tip. */
export function photoCheck(issues: PhotoIssue[]): PhotoCheck {
  const unique = ORDER.filter((i) => issues.includes(i));
  return { ok: unique.length === 0, issues: unique, tip: unique.length ? TIPS[unique[0]!] : null };
}
