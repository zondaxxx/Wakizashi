'use strict';

const zlib = require('node:zlib');

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.allocUnsafe(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.allocUnsafe(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, crcInput, crcBuf]);
}

function encodePngRgba(width, height, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.allocUnsafe((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function blendPixel(buf, idx, r, g, b, a) {
  const alpha = clamp01(a);
  if (alpha <= 0) return;
  const dstA = buf[idx + 3] / 255;
  const outA = alpha + dstA * (1 - alpha);
  if (outA <= 0) return;
  buf[idx] = Math.round((r * alpha + buf[idx] * dstA * (1 - alpha)) / outA);
  buf[idx + 1] = Math.round((g * alpha + buf[idx + 1] * dstA * (1 - alpha)) / outA);
  buf[idx + 2] = Math.round((b * alpha + buf[idx + 2] * dstA * (1 - alpha)) / outA);
  buf[idx + 3] = Math.round(outA * 255);
}

function roundedBoxSdf(px, py, cx, cy, halfW, halfH, radius) {
  const qx = Math.abs(px - cx) - halfW + radius;
  const qy = Math.abs(py - cy) - halfH + radius;
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - radius;
}

function sakuraPetalRadius(u) {
  const base = 0.24 + 0.76 * Math.pow(Math.max(0, Math.cos(u * 1.48)), 0.75);
  const notch = 0.16 * Math.max(0, 1 - u / 0.24);
  return base - notch;
}

function renderAppIconRgba(size, petalRgb = [249, 180, 203]) {
  const buf = Buffer.alloc(size * size * 4);
  const c = (size - 1) / 2;
  const half = size * 0.44;
  const corner = size * 0.15;
  const aa = Math.max(1.0, size * 0.015);
  const borderWidth = Math.max(1.0, size * 0.022);
  const blossomScale = size * 0.34;
  const sector = (Math.PI * 2) / 5;

  const [pR, pG, pB] = petalRgb;
  const rootR = 212;
  const rootG = 77;
  const rootB = 127;
  const tipR = 255;
  const tipG = 232;
  const tipB = 240;

  const antherCoords = [];
  const antherDist = blossomScale * 0.24;
  for (let k = 0; k < 5; k += 1) {
    const phi = k * sector - Math.PI / 2;
    antherCoords.push([
      c + Math.cos(phi) * antherDist,
      c + Math.sin(phi) * antherDist,
    ]);
  }

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      const sdf = roundedBoxSdf(x, y, c, c, half, half, corner);
      const boxAlpha = 1 - smoothstep(-aa * 0.5, aa * 0.5, sdf);
      if (boxAlpha <= 0) continue;

      // Warm sumi-ink diagonal gradient (#16121a -> #1f1926)
      const gradT = clamp01((x + y) / (2 * size));
      const bgR = Math.round(22 + gradT * 9);
      const bgG = Math.round(18 + gradT * 7);
      const bgB = Math.round(26 + gradT * 12);
      blendPixel(buf, idx, bgR, bgG, bgB, boxAlpha);

      // Subtle rim border (#3b3042)
      if (sdf > -borderWidth - aa && sdf < aa) {
        const rimAlpha =
          (1 - smoothstep(-borderWidth - aa, -borderWidth, sdf)) *
          (1 - smoothstep(-aa * 0.5, aa * 0.5, sdf));
        blendPixel(buf, idx, 59, 48, 66, rimAlpha * 0.95);
      }

      const dx = x - c;
      const dy = y - c;
      const dist = Math.hypot(dx, dy);

      // Soft blossom halo
      if (dist < blossomScale * 1.55) {
        const halo = Math.pow(clamp01(1 - dist / (blossomScale * 1.55)), 2.1) * 0.28 * boxAlpha;
        blendPixel(buf, idx, pR, pG, pB, halo);
      }

      // 5-petal notched sakura blossom geometry with pearlescent shading and central vein
      const theta = Math.atan2(dy, dx) + Math.PI / 2;
      let a = ((theta % sector) + sector) % sector;
      if (a > sector / 2) a -= sector;
      const u = Math.abs(a) / (sector * 0.5);
      const maxR = sakuraPetalRadius(u) * blossomScale;
      const petalAlpha = 1 - smoothstep(maxR - aa * 0.85, maxR + aa * 0.85, dist);

      if (petalAlpha > 0) {
        const radialT = clamp01(dist / blossomScale);
        let r;
        let g;
        let b;
        if (radialT < 0.48) {
          const t = radialT / 0.48;
          r = rootR * (1 - t) + pR * t;
          g = rootG * (1 - t) + pG * t;
          b = rootB * (1 - t) + pB * t;
        } else {
          const t = (radialT - 0.48) / 0.52;
          r = pR * (1 - t) + tipR * t;
          g = pG * (1 - t) + tipG * t;
          b = pB * (1 - t) + tipB * t;
        }
        // Subtle rose petal vein along center midline fading outward
        const vein = Math.exp(-Math.pow(u * 4.4, 2)) * (1 - radialT * 0.65) * 0.26;
        r = Math.round(r * (1 - vein) + rootR * vein);
        g = Math.round(g * (1 - vein) + rootG * vein);
        b = Math.round(b * (1 - vein) + rootB * vein);
        blendPixel(buf, idx, r, g, b, petalAlpha);
      }

      // Warm golden pistil + 5 surrounding anther dots
      const pistilR = blossomScale * 0.11;
      const pistilAlpha = 1 - smoothstep(pistilR - aa * 0.5, pistilR + aa * 0.5, dist);
      if (pistilAlpha > 0) {
        blendPixel(buf, idx, 250, 212, 126, pistilAlpha);
      }

      const antherR = Math.max(0.9, blossomScale * 0.048);
      for (let k = 0; k < antherCoords.length; k += 1) {
        const adx = x - antherCoords[k][0];
        const ady = y - antherCoords[k][1];
        const adist = Math.hypot(adx, ady);
        if (adist < antherR + aa) {
          const antherAlpha = 1 - smoothstep(antherR - aa * 0.5, antherR + aa * 0.5, adist);
          if (antherAlpha > 0) {
            blendPixel(buf, idx, 253, 224, 152, antherAlpha * 0.95);
          }
        }
      }
    }
  }
  return buf;
}

function renderAppIconPng(size = 256, petalRgb = [249, 180, 203]) {
  const rgba = renderAppIconRgba(size, petalRgb);
  return encodePngRgba(size, size, rgba);
}

function renderTrayIconPng(status = 'off', size = 32) {
  let color = [156, 146, 165]; // off: muted plum-silver
  if (status === 'active') color = [249, 180, 203]; // sakura pink
  else if (status === 'paused') color = [152, 168, 245]; // indigo pause accent
  else if (status === 'testing' || status === 'starting' || status === 'restarting') {
    color = [247, 201, 110]; // kintsugi gold
  }
  return renderAppIconPng(size, color);
}

function buildIcoBuffer(sizes = [16, 32, 48, 64, 128, 256], petalRgb = [249, 180, 203]) {
  const pngs = sizes.map((s) => ({
    size: s,
    data: renderAppIconPng(s, petalRgb),
  }));

  const headerSize = 6;
  const dirEntrySize = 16;
  const header = Buffer.alloc(headerSize + dirEntrySize * pngs.length);

  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = ICO
  header.writeUInt16LE(pngs.length, 4);

  let offset = header.length;
  for (let i = 0; i < pngs.length; i += 1) {
    const { size, data } = pngs[i];
    const base = headerSize + i * dirEntrySize;
    header[base] = size >= 256 ? 0 : size;
    header[base + 1] = size >= 256 ? 0 : size;
    header[base + 2] = 0;
    header[base + 3] = 0;
    header.writeUInt16LE(1, base + 4);
    header.writeUInt16LE(32, base + 6);
    header.writeUInt32LE(data.length, base + 8);
    header.writeUInt32LE(offset, base + 12);
    offset += data.length;
  }

  return Buffer.concat([header, ...pngs.map((p) => p.data)]);
}

module.exports = {
  encodePngRgba,
  renderAppIconRgba,
  renderAppIconPng,
  renderTrayIconPng,
  buildIcoBuffer,
};
