import { PNG } from 'pngjs';

/**
 * Reduce WXML to a structural skeleton so snapshots can be compared across runs:
 * comments and WXS blocks are removed, dynamic attribute values ({{...}}) become "*",
 * static attribute values are kept, and text nodes are dropped.
 */
export function normalizeWxmlStructure(wxml: string): string {
  let text = wxml;
  text = text.replace(/<!--[\s\S]*?-->/g, '');
  text = text.replace(/<wxs[\s\S]*?<\/wxs>/g, '');
  text = text.replace(/="([^"]*)"/g, (_match, value: string) => (value.includes('{{') ? '="*"' : `="${value}"`));
  text = text.replace(/>([^<]*)</g, (_match, inner: string) => (inner.trim() ? '><' : `>${inner}<`));
  text = text.replace(/\s+/g, ' ').replace(/>\s+</g, '><');
  return text.trim();
}

export interface PngDiffResult {
  width: number;
  height: number;
  totalPixels: number;
  diffPixels: number;
  ratio: number;
  sizeMismatch: boolean;
  diff?: Buffer;
}

export interface PngDiffOptions {
  /** Per-channel tolerance (0-255) before a pixel is counted as different. Default 8. */
  tolerance?: number;
  /** Emit a diff image with differing pixels highlighted. Default true. */
  writeDiff?: boolean;
}

export function diffPng(left: Buffer, right: Buffer, options: PngDiffOptions = {}): PngDiffResult {
  const tolerance = options.tolerance ?? 8;
  const writeDiff = options.writeDiff !== false;
  let a: PNG;
  let b: PNG;
  try {
    a = PNG.sync.read(left);
    b = PNG.sync.read(right);
  } catch (error) {
    throw new Error(`PNG could not be decoded for visual comparison: ${(error as Error).message}`);
  }
  if (a.width !== b.width || a.height !== b.height) {
    return {
      width: a.width,
      height: a.height,
      totalPixels: a.width * a.height,
      diffPixels: a.width * a.height,
      ratio: 1,
      sizeMismatch: true,
    };
  }
  const totalPixels = a.width * a.height;
  let diffPixels = 0;
  const diff = writeDiff ? new PNG({ width: a.width, height: a.height }) : null;
  const leftData = a.data;
  const rightData = b.data;
  const diffData = diff?.data;
  for (let i = 0; i < leftData.length; i += 4) {
    const lr = leftData[i] ?? 0;
    const lg = leftData[i + 1] ?? 0;
    const lb = leftData[i + 2] ?? 0;
    const la = leftData[i + 3] ?? 0;
    const rr = rightData[i] ?? 0;
    const rg = rightData[i + 1] ?? 0;
    const rb = rightData[i + 2] ?? 0;
    const ra = rightData[i + 3] ?? 0;
    const differs =
      Math.abs(lr - rr) > tolerance
      || Math.abs(lg - rg) > tolerance
      || Math.abs(lb - rb) > tolerance
      || Math.abs(la - ra) > tolerance;
    if (differs) diffPixels += 1;
    if (diffData) {
      if (differs) {
        diffData[i] = 255;
        diffData[i + 1] = 0;
        diffData[i + 2] = 0;
        diffData[i + 3] = 255;
      } else {
        // Faded copy of the baseline so the layout stays visible behind the red marks.
        diffData[i] = Math.round(rr * 0.35 + 255 * 0.65);
        diffData[i + 1] = Math.round(rg * 0.35 + 255 * 0.65);
        diffData[i + 2] = Math.round(rb * 0.35 + 255 * 0.65);
        diffData[i + 3] = 255;
      }
    }
  }
  return {
    width: a.width,
    height: a.height,
    totalPixels,
    diffPixels,
    ratio: totalPixels === 0 ? 0 : diffPixels / totalPixels,
    sizeMismatch: false,
    ...(diff ? { diff: PNG.sync.write(diff) } : {}),
  };
}
