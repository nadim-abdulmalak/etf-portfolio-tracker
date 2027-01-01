// Renders every icon size from public/favicon.svg: node scripts/gen-icons.mjs
import sharp from 'sharp';
import { mkdir, readFile } from 'node:fs/promises';

const OUT_DIR = 'public/icons';
const BACKGROUND = '#0d1b2a'; // same as the <rect> in favicon.svg, or a box shows around the art

const svg = await readFile('public/favicon.svg');
await mkdir(OUT_DIR, { recursive: true });

// `bleed` fills the corners, for systems that cut the icon to their own shape.
const targets = [
  { name: 'favicon-16.png', size: 16 },
  { name: 'favicon-32.png', size: 32 },
  { name: 'icon-192.png', size: 192 },
  { name: 'icon-512.png', size: 512 },
  { name: 'icon-maskable-512.png', size: 512, padding: 0.12, bleed: true },
  { name: 'apple-touch-icon-180.png', size: 180, bleed: true },
];

for (const { name, size, padding = 0, bleed = false } of targets) {
  const pad = Math.round(size * padding);
  const inner = size - pad * 2;
  // Density makes sharp draw the SVG at the final size instead of enlarging a 64px one.
  const art = await sharp(svg, { density: (72 * inner) / 64 }).resize(inner, inner).png().toBuffer();

  await sharp({
    create: { width: size, height: size, channels: 4, background: bleed ? BACKGROUND : '#00000000' },
  })
    .composite([{ input: art, top: pad, left: pad }])
    .png()
    .toFile(`${OUT_DIR}/${name}`);

  console.log(`wrote ${OUT_DIR}/${name}`);
}
