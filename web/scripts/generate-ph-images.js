#!/usr/bin/env node
/**
 * DukiNews — Product Hunt image generator
 * Renders the 3 HTML mockups at exactly 1270×760 and saves them as PNGs.
 *
 * Usage:
 *   cd web
 *   npm install --save-dev puppeteer   (one-time)
 *   node scripts/generate-ph-images.js
 */

import puppeteer from 'puppeteer';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);

const WIDTH  = 1270;
const HEIGHT = 760;
const IMAGES_DIR = path.join(__dirname, '..', 'public', 'images');

const targets = [
  { html: 'ph-intro.html',  out: 'ph-intro.png'  },
  { html: 'ph-feed.html',   out: 'ph-feed.png'   },
  { html: 'ph-agent.html',  out: 'ph-agent.png'  },
];

(async () => {
  const browser = await puppeteer.launch({
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  for (const { html, out } of targets) {
    const htmlPath = path.join(IMAGES_DIR, html);
    const outPath  = path.join(IMAGES_DIR, out);

    if (!fs.existsSync(htmlPath)) {
      console.warn(`Skipping ${html} — file not found`);
      continue;
    }

    const page = await browser.newPage();
    await page.setViewport({ width: WIDTH, height: HEIGHT, deviceScaleFactor: 2 });
    await page.goto(`file://${htmlPath}`, { waitUntil: 'networkidle0' });

    // Ensure body is exactly the right dimensions
    await page.evaluate((w, h) => {
      document.body.style.width  = `${w}px`;
      document.body.style.height = `${h}px`;
      document.body.style.overflow = 'hidden';
    }, WIDTH, HEIGHT);

    await page.screenshot({
      path: outPath,
      clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT },
    });

    await page.close();
    console.log(`✓ ${out} saved (${WIDTH}×${HEIGHT} @2x)`);
  }

  await browser.close();
  console.log('\nAll images saved to web/public/images/');
})();
