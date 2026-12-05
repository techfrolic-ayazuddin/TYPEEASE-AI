/**
 * TypeEase AI - icon generator (no dependencies).
 *
 * Rasterises the brand mark (accent rounded square, "T" caret glyph, small sparkle)
 * into PNG and ICO files using supersampled shape tests.
 *
 *   node scripts/generate-icons.mjs
 *
 * Outputs:
 *   resources/icon.png                      256px window icon
 *   resources/tray-icon(.png|@1.5x|@2x)     16/24/32px tray icons (active)
 *   resources/tray-icon-paused(...)         grey variant for Paused / Disabled
 *   build/icon.png, build/icon.ico          installer / executable icons
 */
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const ACCENT = [124, 92, 255];
/** Paused / disabled tray state: tertiary grey from the design tokens. */
const PAUSED = [107, 107, 123];
let background = ACCENT;
const WHITE = [255, 255, 255];

function roundedRect(x, y, x0, y0, x1, y1, r) {
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r && x >= x0 && x <= x1 && y >= y0 && y <= y1;
}

function sparkle(x, y, cx, cy, a, b) {
  const dx = Math.abs(x - cx);
  const dy = Math.abs(y - cy);
  return dx / a + dy / b <= 1 || dx / b + dy / a <= 1;
}

/** Returns [r,g,b,a] for unit coordinates. */
function sample(x, y, size) {
  const inBg = roundedRect(x, y, 0, 0, 1, 1, 0.24);
  if (!inBg) return null;
  const small = size < 24;
  // "T" caret glyph - centred for tiny sizes, shifted left when the sparkle is drawn.
  const shift = small ? 0 : -0.06;
  const bar = roundedRect(x, y, 0.24 + shift, 0.24, 0.76 + shift, 0.37, 0.045);
  const stem = roundedRect(x, y, 0.435 + shift, 0.24, 0.565 + shift, 0.78, 0.045);
  const spark = !small && sparkle(x, y, 0.75, 0.7, 0.15, 0.04);
  return bar || stem || spark ? WHITE : background;
}

function render(size) {
  const ss = 8;
  const px = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let pxi = 0; pxi < size; pxi++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const c = sample((pxi + (sx + 0.5) / ss) / size, (py + (sy + 0.5) / ss) / size, size);
          if (c) {
            r += c[0];
            g += c[1];
            b += c[2];
            a += 1;
          }
        }
      }
      const i = (py * size + pxi) * 4;
      if (a > 0) {
        px[i] = Math.round(r / a);
        px[i + 1] = Math.round(g / a);
        px[i + 2] = Math.round(b / a);
        px[i + 3] = Math.round((a / (ss * ss)) * 255);
      }
    }
  }
  return px;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function png(size) {
  const pixels = render(size);
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    pixels.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function ico(sizes) {
  const images = sizes.map((s) => png(s));
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = 6 + 16 * sizes.length;
  const entries = sizes.map((s, i) => {
    const e = Buffer.alloc(16);
    e[0] = s >= 256 ? 0 : s;
    e[1] = s >= 256 ? 0 : s;
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(images[i].length, 8);
    e.writeUInt32LE(offset, 12);
    offset += images[i].length;
    return e;
  });
  return Buffer.concat([header, ...entries, ...images]);
}

function write(rel, data) {
  const file = join(root, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, data);
  console.log(`wrote ${rel} (${data.length} bytes)`);
}

write("resources/icon.png", png(256));
write("resources/tray-icon.png", png(16));
write("resources/tray-icon@1.5x.png", png(24));
write("resources/tray-icon@2x.png", png(32));
write("build/icon.png", png(512));
write("build/icon.ico", ico([16, 24, 32, 48, 64, 128, 256]));

background = PAUSED;
write("resources/tray-icon-paused.png", png(16));
write("resources/tray-icon-paused@1.5x.png", png(24));
write("resources/tray-icon-paused@2x.png", png(32));
