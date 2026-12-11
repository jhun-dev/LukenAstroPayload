#!/usr/bin/env node
/**
 * Runs after `astro build` (see package.json "build"). For every built page:
 *   1. Inlines the page's stylesheet (/wp-css/<hash>.css) into <head>: no render-blocking
 *      CSS request, and the browser computes styles once (no second pass when a late
 *      stylesheet arrives).
 *   2. Uses scripts/page-hints.json (made by scripts/collect-hints.mjs) to
 *      - preload the web fonts the first screen needs (no text jump when fonts arrive),
 *      - lazy-load images that are not visible in the first screen,
 *      - set accurate `sizes` on responsive images, so phones pick the small files.
 * Nothing here changes how the page looks.
 */
import fs from 'node:fs/promises';
import fss from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const HINTS_FILE = path.join(ROOT, 'scripts/page-hints.json');
const hints = fss.existsSync(HINTS_FILE) ? JSON.parse(fss.readFileSync(HINTS_FILE, 'utf8')) : {};
const VARIANTS_FILE = path.join(ROOT, 'scripts/image-variants.json');
const variants = fss.existsSync(VARIANTS_FILE) ? JSON.parse(fss.readFileSync(VARIANTS_FILE, 'utf8')) : {};
const BP = { mobile: [412, 767], tablet: [820, 1024], desktop: [1440] };

async function* walk(dir) {
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!['wp-content', 'wp-css', '_astro', 'wp-includes'].includes(e.name)) yield* walk(p); }
    else if (e.name.endsWith('.html')) yield p;
  }
}

// Icon fonts: the few glyphs the site uses come from a tiny subset file; the full font stays
// available (complementary unicode-range) and only downloads if another icon is ever used.
const ICONS_FILE = path.join(ROOT, 'scripts/icon-subsets.json');
const iconSubsets = fss.existsSync(ICONS_FILE) ? JSON.parse(fss.readFileSync(ICONS_FILE, 'utf8')) : {};
function complement(cps) {
  const n = cps.map(c => parseInt(c, 16)).sort((a, b) => a - b);
  const out = []; let start = 0;
  for (const c of n) { if (c > start) out.push([start, c - 1]); start = c + 1; }
  out.push([start, 0x10ffff]);
  return out.map(([a, b]) => (a === b ? `U+${a.toString(16)}` : `U+${a.toString(16)}-${b.toString(16)}`)).join(',');
}
function splitIconFonts(css) {
  return css.replace(/@font-face\s*\{[^}]*\}/g, block => {
    for (const [base, cps] of Object.entries(iconSubsets)) {
      if (base.startsWith('_') || !block.includes(base + '.')) continue;
      if (!fss.existsSync(path.join(DIST, base + '.subset.woff2'))) continue;
      const head = block.replace(/src\s*:[^;}]*;?/g, '').replace(/\}\s*$/, '');
      const subset = `${head};src:url("${base}.subset.woff2") format("woff2");unicode-range:${cps.map(c => 'U+' + c).join(',')}}`.replace(/;;+/g, ';').replace(/\{;/, '{');
      const full = block.replace(/\}\s*$/, `;unicode-range:${complement(cps)}}`).replace(/;;+/g, ';');
      return subset + full;
    }
    return block;
  });
}

const cssCache = new Map();
async function readCss(href) {
  if (!cssCache.has(href)) {
    let css = await fs.readFile(path.join(DIST, href), 'utf8');
    css = splitIconFonts(css).replace(/<\/style/gi, '<\\/style').replace(/\/\*# sourceMappingURL=[^*]*\*\//g, '');
    cssCache.set(href, css);
  }
  return cssCache.get(href);
}

function sizesFor(h) {
  const parts = [];
  if (h.mobile) parts.push(`(max-width: ${BP.mobile[1]}px) ${Math.ceil((h.mobile / BP.mobile[0]) * 100)}vw`);
  if (h.tablet) parts.push(`(max-width: ${BP.tablet[1]}px) ${Math.ceil((h.tablet / BP.tablet[0]) * 100)}vw`);
  if (h.desktop) parts.push(h.desktop / BP.desktop[0] > 0.6 ? `${Math.ceil((h.desktop / BP.desktop[0]) * 100)}vw` : `${h.desktop}px`);
  return parts.join(', ');
}

const stats = { pages: 0, css: 0, lazy: 0, sizes: 0, fonts: 0, variants: 0 };
const t = Date.now();
for await (const file of walk(DIST)) {
  let html = await fs.readFile(file, 'utf8');
  const rel = path.relative(DIST, path.dirname(file)).split(path.sep).join('/');
  const hint = hints[rel ? `/${rel}/` : '/'];

  if (hint) {
    // images: index = position of the <img> in the HTML Astro produced
    let n = 0;
    html = html.replace(/<img\b[^>]*>/gi, tag => {
      const h = hint.imgs[n++];
      if (!h) return tag;
      const src = tag.match(/\ssrc=["']([^"']+)/i)?.[1];
      if (src !== h.src) return tag; // layout changed since the hints were collected
      // lazy-load below the first screen; images without width/height get their natural size
      // as attributes so the space is reserved before they load (same final layout)
      const sized = /\swidth=/i.test(tag) && /\sheight=/i.test(tag);
      const v0 = variants[src];
      if (!h.fold && !/\sloading=/i.test(tag) && (sized || v0 || (h.nw && h.nh && !/\swidth=|\sheight=|\ssrcset=/i.test(tag)))) {
        let add = ' loading="lazy"' + (/\sdecoding=/i.test(tag) ? '' : ' decoding="async"');
        if (!sized && !v0) add += ` width="${h.nw}" height="${h.nh}"`;
        tag = tag.replace(/^<img\b/i, '<img' + add);
        stats.lazy++;
      }
      // smaller copies (scripts/make-variants.mjs) for images that had a single size;
      // width/height keep the image's natural size, so the layout is unchanged
      const v = variants[src];
      if (v && !/\ssrcset=/i.test(tag)) {
        const set = [...v.variants.map(([w, u]) => `${u} ${w}w`), `${src} ${v.w}w`].join(', ');
        let add = ` srcset="${set}"`;
        if (!/\swidth=/i.test(tag) && !/\sheight=/i.test(tag)) add += ` width="${v.w}" height="${v.h}"`;
        tag = tag.replace(/^<img\b/i, `<img${add}`);
        stats.variants++;
      }
      if (/\ssrcset=/i.test(tag) && (h.mobile || h.tablet || h.desktop)) {
        const s = sizesFor(h);
        tag = /\ssizes=/i.test(tag) ? tag.replace(/\ssizes=(["'])[^"']*\1/i, ` sizes="${s}"`) : tag.replace(/^<img\b/i, `<img sizes="${s}"`);
        stats.sizes++;
      }
      return tag;
    });
    // font preloads, right after <meta charset>
    if (hint.fonts?.length) {
      const links = hint.fonts.map(f => `<link rel="preload" href="${f}" as="font" type="font/woff2" crossorigin>`).join('');
      html = html.replace(/(<meta charset[^>]*>)/i, `$1${links}`);
      stats.fonts += hint.fonts.length;
    }
  }

  // inline the page stylesheet(s)
  for (const m of [...html.matchAll(/<link\b[^>]*\bhref=["'](\/wp-css\/[^"']+\.css)["'][^>]*>/gi)]) {
    if (!/rel=["']?stylesheet/i.test(m[0])) continue;
    const css = await readCss(m[1]);
    html = html.replace(m[0], () => `<style data-src="${m[1]}">${css}</style>`);
    stats.css++;
  }
  await fs.writeFile(file, html);
  stats.pages++;
}
console.log(`postbuild: ${stats.pages} pages, ${stats.css} stylesheets inlined, ${stats.fonts} font preloads, ${stats.lazy} images lazy, ${stats.variants} given smaller copies, ${stats.sizes} sizes fixed (${Date.now() - t}ms)`);
