/**
 * Renders the home screen icons (NFR-PLAT-003) from src/web/public/icon.svg.
 * Run after changing the icon: node scripts/icons.ts. The PNGs are committed.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const publicDir = join(import.meta.dirname, '..', 'src', 'web', 'public');
const svg = readFileSync(join(publicDir, 'icon.svg'), 'utf8');

/** name, size in pixels, share of the square the drawing may use (maskable icons need a margin). */
const ICONS: [string, number, number][] = [
  ['apple-touch-icon.png', 180, 1],
  ['icon-192.png', 192, 1],
  ['icon-512.png', 512, 1],
  ['icon-maskable-512.png', 512, 0.8],
];

const browser = await chromium.launch();
try {
  for (const [name, size, scale] of ICONS) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    const inner = Math.round(size * scale);
    await page.setContent(
      `<body style="margin:0;background:#fff;display:grid;place-items:center;height:${String(size)}px">` +
        `<img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" width="${String(inner)}" height="${String(inner)}"></body>`,
    );
    await page.screenshot({ path: join(publicDir, name), omitBackground: false });
    await page.close();
    console.log(`Wrote ${name}`);
  }
} finally {
  await browser.close();
}
