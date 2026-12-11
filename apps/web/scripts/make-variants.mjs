#!/usr/bin/env node
/**
 * Creates smaller copies of large images that are shown much smaller than their file size
 * (e.g. blog cards), using the rendered sizes in scripts/page-hints.json.
 * Writes  <image>-<width>w.webp  next to the original in public/ and records them in
 * scripts/image-variants.json; scripts/postbuild.mjs then adds srcset/sizes so phones
 * download the small copy. Run after collect-hints:  node scripts/make-variants.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUB = path.join(ROOT, 'public');
const hints = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/page-hints.json'), 'utf8'));
const OUT = path.join(ROOT, 'scripts/image-variants.json');

// widest rendered size of each image, per device class, across all pages
const need = {};
for (const page of Object.values(hints)) for (const h of Object.values(page.imgs)) {
  if (!h.src?.startsWith('/wp-content/') || !/\.(webp|png|jpe?g)$/i.test(h.src)) continue;
  const n = (need[h.src] ||= { mobile: 0, tablet: 0, desktop: 0 });
  for (const k of ['mobile', 'tablet', 'desktop']) n[k] = Math.max(n[k], h[k] || 0);
}

const up50 = x => Math.ceil(x / 50) * 50;
const result = {};
let made = 0, saved = 0;
for (const [src, n] of Object.entries(need)) {
  const file = path.join(PUB, decodeURIComponent(src));
  if (!fs.existsSync(file) || fs.statSync(file).size < 20_000) continue;
  const meta = await sharp(file).metadata();
  const targets = [up50(n.mobile * 2), up50(n.tablet * 2), up50(n.desktop)]
    .filter(w => w >= 100 && w < meta.width * 0.8)
    .sort((a, b) => a - b)
    .filter((w, i, a) => i === 0 || w > a[i - 1] * 1.15);
  if (!targets.length) continue;
  const variants = [];
  for (const w of targets) {
    const rel = src.replace(/\.(webp|png|jpe?g)$/i, m => `-${w}w.webp`);
    const out = path.join(PUB, decodeURIComponent(rel));
    if (!fs.existsSync(out)) {
      await sharp(file).resize({ width: w }).webp({ quality: 80, effort: 5 }).toFile(out);
      made++;
    }
    const size = fs.statSync(out).size;
    if (size < fs.statSync(file).size * 0.9) { variants.push([w, rel]); saved += fs.statSync(file).size - size; }
    else fs.rmSync(out);
  }
  if (variants.length) result[src] = { w: meta.width, h: meta.height, variants };
}
fs.writeFileSync(OUT, JSON.stringify(result, null, 1));
console.log(`variants: ${Object.keys(result).length} images, ${made} files made (phones save up to ${(saved / 1024 / 1024).toFixed(1)} MB in total)`);
