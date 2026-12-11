#!/usr/bin/env node
/**
 * Measures every built page in a real browser and writes scripts/page-hints.json, which
 * scripts/postbuild.mjs uses to:
 *   - lazy-load images that are not in the first screen (desktop, tablet or phone)
 *   - give every responsive image an accurate `sizes` attribute (so phones download the small file)
 *   - preload the web fonts the first screen needs (prevents text jumping when fonts arrive)
 *
 * Run only when the page layout changes (needs Playwright + Chrome):
 *   npm run build && node scripts/collect-hints.mjs
 * The result is committed, so normal builds (e.g. on Netlify) don't need a browser.
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(process.env.PLAYWRIGHT_PATH || '/opt/npm-tools/node_modules/playwright')); }

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(ROOT, 'scripts/page-hints.json');
const VIEWPORTS = {
  mobile: { width: 412, height: 823, deviceScaleFactor: 1.75, isMobile: true, hasTouch: true },
  tablet: { width: 820, height: 1180, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  desktop: { width: 1440, height: 900, deviceScaleFactor: 1 },
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.woff': 'font/woff', '.gif': 'image/gif' };

// Tag each <img> with its position in the built HTML, so measurements map back to the file.
const tagImgs = html => { let n = 0; return html.replace(/<img\b/gi, () => `<img data-ldi="${n++}"`); };

const pages = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!['wp-content', 'wp-css', '_astro', 'wp-includes'].includes(e.name)) walk(p); }
    else if (e.name === 'index.html' && !/http-equiv="refresh"/i.test(fs.readFileSync(p, 'utf8').slice(0, 2000))) pages.push('/' + path.relative(DIST, path.dirname(p)).split(path.sep).join('/') + (dir === DIST ? '' : '/'));
  }
})(DIST);

const server = http.createServer((req, res) => {
  let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0]));
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.statusCode = 404; return res.end(); }
  res.setHeader('content-type', TYPES[path.extname(f)] || 'application/octet-stream');
  const body = fs.readFileSync(f);
  res.end(f.endsWith('.html') ? tagImgs(body.toString()) : body);
}).listen(0);
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({ executablePath: fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined });
const hints = {};
for (const url of pages.sort()) {
  const page = { imgs: {}, fonts: new Set() };
  for (const [vp, opts] of Object.entries(VIEWPORTS)) {
    const ctx = await browser.newContext({ viewport: { width: opts.width, height: opts.height }, deviceScaleFactor: opts.deviceScaleFactor, isMobile: !!opts.isMobile, hasTouch: !!opts.hasTouch });
    const tab = await ctx.newPage();
    // third-party hosts are irrelevant for layout; don't wait for them
    await tab.route(u => !u.href.startsWith(base), r => r.abort());
    await tab.goto(base + url, { waitUntil: 'load' });
    await tab.evaluate(() => document.fonts.ready);
    await tab.waitForTimeout(300);
    const r = await tab.evaluate(() => {
      const vh = innerHeight;
      const imgs = {};
      for (const img of document.querySelectorAll('img[data-ldi]')) {
        const b = img.getBoundingClientRect();
        const shown = b.width > 0 && b.height > 0 && getComputedStyle(img).display !== 'none';
        const prev = imgs[img.dataset.ldi];
        const cur = { w: Math.round(b.width), fold: shown && b.top < vh && b.bottom > 0, src: img.getAttribute('src'), nw: img.naturalWidth, nh: img.naturalHeight };
        // carousels may clone slides: keep the widest / any in-fold copy
        imgs[img.dataset.ldi] = prev ? { ...prev, w: Math.max(prev.w, cur.w), fold: prev.fold || cur.fold } : cur;
      }
      // web fonts used by text in the first screen
      const faces = [];
      for (const sh of document.styleSheets) {
        let rules; try { rules = sh.cssRules; } catch { continue; }
        for (const rule of rules) if (rule instanceof CSSFontFaceRule) {
          const m = rule.style.getPropertyValue('src').match(/url\(["']?([^"')]+\.woff2)["']?\)/);
          if (!m) continue;
          faces.push({ family: rule.style.getPropertyValue('font-family').replace(/["']/g, '').trim().toLowerCase(), weight: rule.style.getPropertyValue('font-weight') || '400', style: rule.style.getPropertyValue('font-style') || 'normal', range: rule.style.getPropertyValue('unicode-range'), url: new URL(m[1], sh.href || location.href).pathname });
        }
      }
      const used = new Set();
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let t; (t = walker.nextNode());) {
        if (!t.data.trim()) continue;
        const el = t.parentElement; const b = el.getBoundingClientRect();
        if (!(b.top < vh && b.bottom > 0 && b.width > 0)) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' && !el.closest('.lk-invisible')) continue;
        used.add(JSON.stringify([cs.fontFamily.split(',')[0].replace(/["']/g, '').trim().toLowerCase(), cs.fontWeight, cs.fontStyle, /[^\u0000-ÿ]/.test(t.data)]));
      }
      const fonts = new Set();
      const wNum = w => (w === 'bold' ? 700 : w === 'normal' ? 400 : +w);
      for (const u of used) {
        const [family, weight, style] = JSON.parse(u);
        const cands = faces.filter(f => f.family === family && f.style === style);
        if (!cands.length) continue;
        // nearest weight (CSS matching is close enough for preloading purposes)
        const best = cands.reduce((a, f) => Math.abs(wNum(f.weight.split(' ')[0]) - wNum(weight)) < Math.abs(wNum(a.weight.split(' ')[0]) - wNum(weight)) ? f : a);
        // only the basic-latin subset (the file whose unicode-range covers "A" or that has no range)
        for (const f of cands.filter(f => f.weight === best.weight)) if (!f.range || /U\+0000-00FF|U\+0-FF/i.test(f.range)) fonts.add(f.url);
      }
      return { imgs, fonts: [...fonts] };
    });
    for (const [i, m] of Object.entries(r.imgs)) {
      const e = (page.imgs[i] ||= { src: m.src, fold: false });
      if (m.nw && !e.nw) { e.nw = m.nw; e.nh = m.nh; }
      e[vp] = m.w; e.fold = e.fold || m.fold;
    }
    r.fonts.forEach(f => page.fonts.add(f));
    await ctx.close();
  }
  hints[url] = { fonts: [...page.fonts].sort(), imgs: page.imgs };
  process.stdout.write(`${url}  imgs:${Object.keys(page.imgs).length} fonts:${page.fonts.size}\n`);
}
await browser.close();
server.close();
fs.writeFileSync(OUT, JSON.stringify(hints));
console.log(`wrote ${path.relative(ROOT, OUT)} for ${pages.length} pages`);
