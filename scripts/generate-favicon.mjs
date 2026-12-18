import fs from 'node:fs';
import path from 'node:path';

/**
 * Generates a high-DPI multi-size (16, 32, 48, 64, 128, 256) 32-bit RGBA ICO file
 * with tight padding so the VERTEX mark fills the tab slot cleanly.
 * Zero external dependencies required.
 */

const SIZES = [16, 32, 48, 64, 128, 256];

function distToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const c1 = vx * wx + vy * wy;
  if (c1 <= 0) return Math.hypot(px - ax, py - ay);
  const c2 = vx * vx + vy * vy;
  if (c2 <= c1) return Math.hypot(px - bx, py - by);
  const t = c1 / c2;
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

function rrectSdf(px, py, x0, y0, x1, y1, r) {
  const cx = Math.min(Math.max(px, x0 + r), x1 - r);
  const cy = Math.min(Math.max(py, y0 + r), y1 - r);
  return Math.hypot(px - cx, py - cy) - r;
}

function renderRgba(size) {
  const ss = size >= 128 ? 2 : 4;
  const w = size * ss;
  const h = size * ss;
  const bg = [18, 23, 32, 255];
  const border = [36, 45, 61, 255];
  const fg = [238, 242, 247, 255];
  const accent = [24, 165, 189, 255];

  const scale = w / 64;
  const outerStroke = Math.max(1.4, 7.5 * scale);
  const innerStroke = Math.max(1.1, 5.5 * scale);
  const dotR = Math.max(1.2, 4.5 * scale);

  const hi = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const sdf = rrectSdf(px, py, 0.5 * scale, 0.5 * scale, 63.5 * scale, 63.5 * scale, 13 * scale);
      let rgba = [0, 0, 0, 0];
      if (sdf <= 0.5) {
        rgba = Math.abs(sdf) < 1.0 * scale ? border : bg;
        const d1 = distToSegment(px, py, 8 * scale, 11 * scale, 32 * scale, 56 * scale);
        const d2 = distToSegment(px, py, 32 * scale, 56 * scale, 56 * scale, 11 * scale);
        if (Math.min(d1, d2) <= outerStroke * 0.5) {
          rgba = fg;
        }
        const d3 = distToSegment(px, py, 18.5 * scale, 11 * scale, 32 * scale, 36.5 * scale);
        const d4 = distToSegment(px, py, 32 * scale, 36.5 * scale, 45.5 * scale, 11 * scale);
        if (Math.min(d3, d4) <= innerStroke * 0.5) {
          rgba = accent;
        }
        const dDot = Math.hypot(px - 32 * scale, py - 56 * scale);
        if (dDot <= dotR) {
          rgba = accent;
        }
      }
      const idx = (y * w + x) * 4;
      hi[idx] = rgba[0];
      hi[idx + 1] = rgba[1];
      hi[idx + 2] = rgba[2];
      hi[idx + 3] = rgba[3];
    }
  }

  const out = new Uint8Array(size * size * 4);
  const n = ss * ss;
  for (let oy = 0; oy < size; oy++) {
    for (let ox = 0; ox < size; ox++) {
      let sr = 0, sg = 0, sb = 0, sa = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const ix = ((oy * ss + sy) * w + (ox * ss + sx)) * 4;
          sr += hi[ix];
          sg += hi[ix + 1];
          sb += hi[ix + 2];
          sa += hi[ix + 3];
        }
      }
      const oidx = (oy * size + ox) * 4;
      out[oidx] = Math.round(sr / n);
      out[oidx + 1] = Math.round(sg / n);
      out[oidx + 2] = Math.round(sb / n);
      out[oidx + 3] = Math.round(sa / n);
    }
  }
  return out;
}

function buildIco(sizes) {
  const blobs = sizes.map((s) => {
    const rgba = renderRgba(s);
    const headerSize = 40;
    const xorSize = s * s * 4;
    const andRowBytes = Math.ceil(s / 32) * 4;
    const andSize = andRowBytes * s;
    const buf = Buffer.alloc(headerSize + xorSize + andSize);

    buf.writeUInt32LE(headerSize, 0);
    buf.writeInt32LE(s, 4);
    buf.writeInt32LE(s * 2, 8);
    buf.writeUInt16LE(1, 12);
    buf.writeUInt16LE(32, 14);
    buf.writeUInt32LE(0, 16);
    buf.writeUInt32LE(xorSize, 20);

    let cursor = headerSize;
    for (let y = s - 1; y >= 0; y--) {
      for (let x = 0; x < s; x++) {
        const idx = (y * s + x) * 4;
        buf[cursor++] = rgba[idx + 2];
        buf[cursor++] = rgba[idx + 1];
        buf[cursor++] = rgba[idx];
        buf[cursor++] = rgba[idx + 3];
      }
    }
    return { size: s, blob: buf };
  });

  const dirEntrySize = 16;
  const totalSize = 6 + dirEntrySize * blobs.length + blobs.reduce((acc, b) => acc + b.blob.length, 0);
  const ico = Buffer.alloc(totalSize);

  ico.writeUInt16LE(0, 0);
  ico.writeUInt16LE(1, 2);
  ico.writeUInt16LE(blobs.length, 4);

  let dataOffset = 6 + dirEntrySize * blobs.length;
  blobs.forEach((item, i) => {
    const base = 6 + i * dirEntrySize;
    ico[base] = item.size >= 256 ? 0 : item.size;
    ico[base + 1] = item.size >= 256 ? 0 : item.size;
    ico[base + 2] = 0;
    ico[base + 3] = 0;
    ico.writeUInt16LE(1, base + 4);
    ico.writeUInt16LE(32, base + 6);
    ico.writeUInt32LE(item.blob.length, base + 8);
    ico.writeUInt32LE(dataOffset, base + 12);

    item.blob.copy(ico, dataOffset);
    dataOffset += item.blob.length;
  });

  return ico;
}

const svgPath = path.resolve('public/favicon.svg');
const icoPath = path.resolve('public/favicon.ico');
if (!fs.existsSync(svgPath)) {
  console.error('Missing public/favicon.svg');
  process.exit(1);
}
const ico = buildIco(SIZES);
fs.writeFileSync(icoPath, ico);
console.log(`Wrote ${icoPath} (${ico.length} bytes, sizes: ${SIZES.join(', ')})`);