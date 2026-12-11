#!/usr/bin/env node
/**
 * Image optimisation (run once after `npm run build-wp`, or whenever images are added):
 *   npm run optimize-images
 *
 * - Every PNG/JPG under public/wp-content/uploads gets a WebP copy next to it,
 *   scaled down to the largest size it is actually displayed at (scripts/image-sizes.json,
 *   measured on desktop and on 2x mobile/tablet screens).
 * - References in src/wp/**, public/wp-css/*.css and src/content/blog/*.md are switched to the WebP
 *   files (srcset width descriptors are updated when an image was scaled down).
 * - Originals are kept, so old image URLs and social-media previews (og:image) still work.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const UPLOADS = path.join(PUBLIC, 'wp-content/uploads');
const sizes = JSON.parse(await fs.readFile(path.join(ROOT, 'scripts/image-sizes.json'), 'utf8')).need;
const MAX_UNMEASURED = 2000; // images we never saw rendered (e.g. inside popups) are capped at this width

async function* walk(dir) {
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p); else yield p;
  }
}
const exists = p => fs.access(p).then(() => true, () => false);

// 1) Convert
const map = new Map(); // "/wp-content/uploads/x.png" -> { url: "/wp-content/uploads/x.webp", width: newW, origWidth }
let before = 0, after = 0, count = 0;
for await (const file of walk(UPLOADS)) {
  if (!/\.(png|jpe?g|webp)$/i.test(file) || /\.(png|jpe?g)\.webp$|\.opt\.webp$|-\d+w\.webp$/i.test(file)) continue; // skip our own outputs and make-variants copies
  const url = '/' + path.relative(PUBLIC, file).split(path.sep).join('/');
  // Generated files get their own names (photo.png -> photo.png.webp, photo.webp -> photo.opt.webp)
  const out = /\.webp$/i.test(file) ? file.replace(/\.webp$/i, '.opt.webp') : `${file}.webp`;
  const outUrl = '/' + path.relative(PUBLIC, out).split(path.sep).join('/');
  const img = sharp(file, { failOn: 'none' });
  const meta = await img.metadata();
  const need = sizes[decodeURIComponent(url)];
  let target = meta.width;
  if (need) {
    const ratio = meta.width / meta.height;
    const forCover = need.kinds.some(k => k.startsWith('bg')) ? Math.ceil(need.h * ratio) : 0;
    target = Math.min(meta.width, Math.max(need.w, forCover, 32));
    target = Math.min(meta.width, Math.ceil(target / 10) * 10);
  } else target = Math.min(meta.width, MAX_UNMEASURED);
  const resized = img.resize({ width: target, withoutEnlargement: true });
  const lossy = await resized.clone().webp({ quality: 80, effort: 5, smartSubsample: true }).toBuffer();
  // Small flat graphics (logos, icons, badges) often compress better losslessly
  let buf = lossy;
  if (meta.format === 'png' && target * (target / (meta.width / meta.height)) < 900 * 900) {
    const lossless = await resized.clone().webp({ lossless: true, effort: 5 }).toBuffer().catch(() => null);
    if (lossless && lossless.length < lossy.length * 1.15) buf = lossless.length < lossy.length ? lossless : lossy;
  }
  const origSize = (await fs.stat(file)).size;
  if (/\.webp$/i.test(file) && buf.length >= origSize) continue; // already-optimal WebP: keep using the original
  await fs.writeFile(out, buf);
  before += origSize; after += buf.length; count++;
  map.set(url, { url: outUrl, width: target, origWidth: meta.width });
}
console.log(`Converted ${count} images: ${(before / 1048576).toFixed(1)} MB -> ${(after / 1048576).toFixed(1)} MB`);

// 2) Rewrite references
const keyOf = u => { try { return decodeURIComponent(u.replace(/^https?:\/\/(www\.)?lukendigital\.com/, '').split(/[?#]/)[0]); } catch { return u; } };
const swap = u => { const m = map.get(keyOf(u)); return m ? m.url : u; };
function rewrite(text, { inHead = false } = {}) {
  if (inHead) return text;
  // srcset / data-srcset (update width descriptors when scaled down)
  text = text.replace(/(srcset=")([^"]+)(")/g, (all, a, list, z) => a + list.split(',').map(part => {
    const [u, d] = part.trim().split(/\s+/);
    const m = map.get(keyOf(u));
    if (!m) return part.trim();
    let desc = d;
    if (d && /w$/.test(d) && m.width < m.origWidth && parseInt(d, 10) === m.origWidth) desc = `${m.width}w`;
    return [m.url, desc].filter(Boolean).join(' ');
  }).join(', ') + z);
  // src, href, data-* and CSS url(...) values pointing at uploads
  text = text.replace(/((?:src|href|data-thumbnail|data-src|data-lazy-src|poster)=")([^"]+)(")/g, (all, a, u, z) => a + swap(u) + z);
  text = text.replace(/url\((&quot;|["']?)([^)"'&]+)(\1)\)/g, (all, q, u) => `url(${q}${swap(u)}${q})`);
  text = text.replace(/(heroImage:\s*")([^"]+)(")/g, (all, a, u, z) => a + swap(u) + z);
  return text;
}
let files = 0;
const targets = [path.join(ROOT, 'src/wp'), path.join(PUBLIC, 'wp-css'), path.join(ROOT, 'src/content/blog')];
for (const dir of targets) {
  if (!(await exists(dir))) continue;
  for await (const f of walk(dir)) {
    if (!/\.(html|css|md)$/.test(f)) continue;
    const src = await fs.readFile(f, 'utf8');
    const out = rewrite(src);
    if (out !== src) { await fs.writeFile(f, out); files++; }
  }
}
// meta.json: page <head> tags keep the original images (social networks prefer PNG/JPG)
console.log(`Updated references in ${files} files`);
await fs.writeFile(path.join(ROOT, 'scripts/image-map.json'), JSON.stringify(Object.fromEntries(map), null, 1));
